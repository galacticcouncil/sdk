import {
  type Address,
  concat,
  decodeFunctionData,
  getAbiItem,
  type Hash,
  isAddressEqual,
  keccak256,
  type Log,
  numberToHex,
  parseEventLogs,
  type TransactionReceipt,
  zeroHash,
} from 'viem';

import { EEZL2_ABI, REGISTRY_ABI } from '../protocol/abi';
import { batchesIn } from './batches';
import { submission } from './composer';
import { callHash, callsOn, sentIn, stepsOn } from './crossings';
import type { RollupContext, Side, Trace } from './types';
import { L1_BLOCKS, slotTime } from './utils';

/** Who paid for transactions, and how much. A batch pays for its blobs too. */
const cost = (receipts: TransactionReceipt[]) => ({
  by: receipts[0].from,
  gas: receipts.reduce((sum, r) => sum + r.gasUsed, 0n),
  fee: receipts.reduce(
    (sum, r) =>
      sum +
      r.gasUsed * r.effectiveGasPrice +
      (r.blobGasUsed ?? 0n) * (r.blobGasPrice ?? 0n),
    0n
  ),
});

/** In any order, and however often each. */
const sameHashes = (a: Hash[], b: Hash[]) =>
  a.every((hash) => b.includes(hash)) && b.every((hash) => a.includes(hash));

/** The tables of answers the L2 loaded, one right before each transaction that crosses. */
const tablesIn = (ctx: RollupContext, logs: Log[]) =>
  parseEventLogs({
    abi: EEZL2_ABI,
    logs: logs.filter((l) => isAddressEqual(l.address, ctx.chain.l2.manager)),
    eventName: 'ExecutionTableLoaded',
  });

/** Tells an L2 transaction that crosses from the others in a post. Undefined for one that does not. */
async function tableOf(
  ctx: RollupContext,
  { blockHash, transactionIndex }: TransactionReceipt
) {
  const logs = await ctx.client.l2.getLogs({
    address: ctx.chain.l2.manager,
    blockHash,
  });
  // The delivery of a call from Ethereum loads one too, for itself.
  const deliveries = parseEventLogs({
    abi: EEZL2_ABI,
    logs,
    eventName: 'IncomingCrossChainCallExecuted',
  }).map((log) => log.transactionIndex);
  const tables = tablesIn(ctx, logs)
    .filter((log) => !deliveries.includes(log.transactionIndex))
    .map((log) => ({
      index: log.transactionIndex,
      asks: [...log.args.entries, ...log.args.staticEntries].map(
        (entry) => entry.proxyEntryHash
      ),
    }));
  const own = tables.findIndex((table) => table.index === transactionIndex - 1);
  if (own < 0) return undefined;
  const { asks } = tables[own];
  return {
    blockHash,
    /** The calls it makes on Ethereum */
    asks,
    /** How many transactions after it in the block make the same calls */
    later: tables.slice(own + 1).filter((table) => sameHashes(table.asks, asks))
      .length,
  };
}

/**
 * The calls one L2 transaction made on Ethereum, taken from a post.
 *
 * - A post can carry other people's transactions too, and logs every one of
 *   them as entry 0, so its calldata says whose calls are whose
 * - Undefined when the post does not contain the transaction
 */
async function callsInPost(
  ctx: RollupContext,
  hash: Hash,
  { blockHash, asks, later }: NonNullable<Awaited<ReturnType<typeof tableOf>>>
) {
  const [tx, receipt] = await Promise.all([
    ctx.client.l1.getTransaction({ hash }),
    ctx.client.l1.getTransactionReceipt({ hash }),
  ]);
  if (
    receipt.status !== 'success' ||
    !tx.to ||
    !isAddressEqual(tx.to, ctx.chain.l1.manager)
  )
    return;
  const { args } = decodeFunctionData({ abi: REGISTRY_ABI, data: tx.input });
  const batch = args[0] as Exclude<
    (typeof args)[0],
    Address | bigint | undefined
  >;

  // One part of the log per entry, in the order the entries ran.
  const parts = [{ from: 0, to: 0 }];
  const skipped = new Set<number>();
  let root: Hash | undefined;
  for (const log of parseEventLogs({
    abi: REGISTRY_ABI,
    logs: receipt.logs,
    eventName: ['L2TxSkipped', 'EntryExecuted', 'L2ExecutionPerformed'],
  })) {
    if (!isAddressEqual(log.address, ctx.chain.l1.manager)) continue;
    if (log.eventName === 'L2ExecutionPerformed') {
      if (log.args.rollupId === ctx.chain.l2.rollupId) root = log.args.newRoot;
      continue;
    }
    if (log.eventName === 'L2TxSkipped') skipped.add(parts.length - 1);
    const at = receipt.logs.findIndex((l) => l.logIndex === log.logIndex) + 1;
    parts.at(-1)!.to = at;
    parts.push({ from: at, to: at });
  }

  // Two people's calls can be the same to the byte. Both chains run them in the same order, and
  // a post can lack the first ones when an earlier post had them. When Ethereum skips the last
  // ones, the L2 makes its block again without them.
  const remade = root === blockHash;
  const hashOf = (call: Parameters<typeof callHash>[2]) =>
    callHash(ctx, 'l1', call);
  const index = [...batch.entries.keys()]
    .filter((i) => {
      if (remade && skipped.has(i)) return false;
      const { proxyEntryHash, l2ToL1Calls, expectedL1ToL2Calls } =
        batch.entries[i];
      if (proxyEntryHash !== zeroHash) return false;
      const made = l2ToL1Calls.map(hashOf);
      // The table of one that only reads also has the reads made to answer them.
      if (l2ToL1Calls.every((call) => call.isStatic))
        made.push(
          ...expectedL1ToL2Calls.flatMap((back) => back.l2ToL1Calls.map(hashOf))
        );
      return sameHashes(made, asks);
    })
    .at(-1 - later);
  if (index === undefined || skipped.has(index)) return;
  const entry = batch.entries[index];
  const logs = receipt.logs.slice(parts[index].from, parts[index].to);
  const roots = entry.rollupUpdates.reduce<Hash>(
    (hash, { rollupId, currentRoot }) =>
      keccak256(
        concat([hash, numberToHex(rollupId, { size: 8 }), currentRoot])
      ),
    zeroHash
  );
  return {
    block: receipt.blockNumber,
    ...cost([receipt]),
    logs,
    calls: callsOn(
      ctx,
      'l1',
      {
        start: keccak256(concat([roots, entry.proxyEntryHash])),
        calls: entry.l2ToL1Calls,
        back: entry.expectedL1ToL2Calls.map((call) => ({
          ...call,
          key: call.expectedL1toL2Hash,
          calls: call.l2ToL1Calls,
        })),
        rollingHash: entry.rollingHash,
      },
      await stepsOn(ctx, 'l1', logs)
    ),
  };
}

/** The call one L2 transaction delivers, and all it did. */
async function callsDelivered(ctx: RollupContext, logs: Log[]) {
  const [entry] = tablesIn(ctx, logs)[0].args.entries;
  return callsOn(
    ctx,
    'l2',
    {
      start: keccak256(concat([zeroHash, entry.proxyEntryHash])),
      calls: entry.incomingCalls,
      back: entry.expectedOutgoingCalls.map((call) => ({
        ...call,
        key: call.expectedOutgoingHash,
        calls: call.incomingCalls,
      })),
      rollingHash: entry.rollingHash,
    },
    await stepsOn(ctx, 'l2', logs)
  );
}

/** Other sides found before. The Composer forgets finished transactions when it restarts. */
const POSTS = 'posts';
const DELIVERIES = 'deliveries';
const recall = <T>({ store }: RollupContext, key: string) =>
  store.load<Record<Hash, T>>(key) ?? {};
const remember = <T>(ctx: RollupContext, key: string, hash: Hash, value: T) =>
  ctx.store.save(key, { ...recall<T>(ctx, key), [hash]: value });

/** Finds the first batch that covers an L2 block, from Ethereum's logs alone. */
async function postCovering(ctx: RollupContext, block: bigint, time: number) {
  const head = await ctx.client.l1.getBlock();
  const age = Math.max(0, Number(head.timestamp) - time);
  const slots = age / slotTime(ctx);
  const start = head.number - BigInt(Math.ceil(slots)) - 5n;
  const from = start > 0n ? start : 0n;
  // Empty slots make this start too early, the more so the further back it is.
  const to = from + 600n + BigInt(Math.ceil(slots / 10));
  const posts = await batchesIn(ctx, from, to < head.number ? to : undefined);
  return posts.find((post) => post.upTo >= block)?.hash;
}

const HOUR = 3_600;
/** How long the public RPCs of Ethereum keep receipts, about. */
const RECEIPTS_KEPT = 36 * HOUR;
const ago = (time: number) => Date.now() / 1000 - time;

const orUndefined = (names: RegExp) => (e: Error) => {
  if (names.test(e.name)) return undefined;
  throw e;
};

/** Everything both chains say about one transaction. */
export async function loadTrace(
  ctx: RollupContext,
  from: Side,
  hash: Hash
): Promise<Trace> {
  const client = ctx.client[from];
  const [state, receipt] = await Promise.all([
    submission(ctx, hash),
    client
      .getTransactionReceipt({ hash })
      .catch(orUndefined(/^TransactionReceiptNotFoundError$/)),
  ]);
  const trace: Trace = {
    hash,
    from,
    submission: state,
    receipt,
    calls: [],
    dropped: state?.ownership?.rejection?.source?.output,
    onlyRead: false,
    settled: false,
    gone: false,
  };
  if (receipt) {
    const [block, tx] = await Promise.all([
      client.getBlock({ blockNumber: receipt.blockNumber }),
      client.getTransaction({ hash }),
    ]);
    trace.sent = { from: tx.from, to: tx.to, value: tx.value, data: tx.input };
    trace[from] = {
      hash,
      block: receipt.blockNumber,
      time: Number(block.timestamp),
      ...cost([receipt]),
      logs: receipt.logs,
    };
  }
  await (from === 'l2' ? addPost(ctx, trace) : addDelivery(ctx, trace));
  return trace;
}

/**
 * How many earlier Ethereum transactions of the same block made the same call.
 * Two people's calls can be the same to the byte, and both chains run them in
 * the same order.
 */
async function sameBefore(
  ctx: RollupContext,
  { blockHash, transactionIndex }: TransactionReceipt,
  call: Hash
) {
  const logs = await ctx.client.l1.getLogs({
    address: ctx.chain.l1.manager,
    blockHash,
  });
  const events = parseEventLogs({
    abi: REGISTRY_ABI,
    logs,
    eventName: ['CrossChainCallExecuted', 'BatchPosted'],
  });
  // What a post calls on the L2 is part of an answer, and not delivered.
  const posts = events
    .filter((log) => log.eventName === 'BatchPosted')
    .map((log) => log.transactionIndex);
  return events.filter(
    (log) =>
      log.eventName === 'CrossChainCallExecuted' &&
      log.transactionIndex < transactionIndex &&
      !posts.includes(log.transactionIndex) &&
      log.args.crossChainCallHash === call
  ).length;
}

/** Ethereum's side of a transaction sent on the L2. */
async function addPost(ctx: RollupContext, trace: Trace) {
  const { hash, submission: state, receipt } = trace;
  if (!receipt) return;
  const { time } = trace.l2!;
  const safe = await ctx.client.l2.getBlock({ blockTag: 'safe' });
  trace.settled = safe.number >= receipt.blockNumber;
  if (receipt.status !== 'success') return;
  trace.calls = sentIn(await stepsOn(ctx, 'l2', receipt.logs));
  const table = await tableOf(ctx, receipt);
  if (!table) return;

  trace.gone = trace.settled && ago(time) > HOUR;
  const post =
    state?.transactions?.postBatch?.hash ??
    recall<Hash>(ctx, POSTS)[hash] ??
    (trace.settled
      ? await postCovering(ctx, receipt.blockNumber, time).catch((e) => {
          if (ago(time) > Number(L1_BLOCKS) * slotTime(ctx)) return undefined;
          throw e;
        })
      : undefined);
  if (!post) return;
  // The Composer names its post before Ethereum has included it.
  const found = await callsInPost(ctx, post, table).catch(
    orUndefined(/^Transaction(Receipt)?NotFoundError$/)
  );
  if (!found) return;
  const { calls, ...part } = found;
  const block = await ctx.client.l1.getBlock({ blockNumber: part.block });
  trace.l1 = { hash: post, time: Number(block.timestamp), ...part };
  trace.calls = calls;
  trace.gone = false;
  remember(ctx, POSTS, hash, post);
}

/** The L2's side of a transaction sent on Ethereum. */
async function addDelivery(ctx: RollupContext, trace: Trace) {
  const { hash, submission: state, receipt } = trace;
  const l2 = ctx.client.l2;
  const ended =
    state?.lifecycle === 'terminal' ? state.ownership?.reason : undefined;
  let found: Hash[] | undefined;
  if (receipt) {
    if (receipt.status !== 'success') return;
    const sent = sentIn(await stepsOn(ctx, 'l1', receipt.logs));
    const direct = sent.filter((c) => !c.nested);
    if (!direct.length) {
      // Ethereum logs nothing of a call that only read or failed. The Composer knows once it is through.
      trace.settled = !state || !!ended;
      trace.onlyRead = ended === 'SourceCompleted';
      return;
    }
    trace.settled = true;
    trace.calls = sent;
    const batches = parseEventLogs({
      abi: REGISTRY_ABI,
      logs: await ctx.client.l1.getLogs({
        address: ctx.chain.l1.manager,
        fromBlock: receipt.blockNumber,
        toBlock: receipt.blockNumber,
      }),
      eventName: 'L2ExecutionPerformed',
    });
    // Ethereum takes such a transaction only next to the batch that delivers it, and the last
    // root of that Ethereum block is the hash of the L2 block with the delivery.
    const blockHash = batches
      .filter((log) => log.args.rollupId === ctx.chain.l2.rollupId)
      .at(-1)?.args.newRoot;
    if (!blockHash) return;
    const arrived = await l2
      .getLogs({
        address: ctx.chain.l2.manager,
        event: getAbiItem({
          abi: EEZL2_ABI,
          name: 'IncomingCrossChainCallExecuted',
        }),
        args: { crossChainCallHash: direct.map((c) => c.hash) },
        blockHash,
      })
      // The L2 RPC may be a moment behind Ethereum.
      .catch(() => []);
    if (arrived.length < direct.length) return;
    // The Composer knows which of them are this one's, until it restarts.
    const named = arrived.filter((log) =>
      state?.transactions?.l2?.some(({ hash }) => hash === log.transactionHash)
    );
    let own = named;
    if (named.length !== direct.length) {
      const same = [...arrived.keys()].filter(
        (i) => arrived[i].args.crossChainCallHash === direct[0].hash
      );
      const first = same[await sameBefore(ctx, receipt, direct[0].hash)] ?? 0;
      own = arrived.slice(first, first + direct.length);
    }
    found = [...new Set(own.map((log) => log.transactionHash))];
  } else {
    // Public RPCs drop receipts after a day or two. The L2 keeps its own.
    // While the Composer still works on it, an earlier delivery was undone with its Ethereum block.
    if (state && state.lifecycle !== 'terminal') return;
    found =
      recall<Hash[]>(ctx, DELIVERIES)[hash] ??
      (ended === 'Committed'
        ? state?.transactions?.l2?.map((tx) => tx.hash)
        : undefined);
    if (!found?.length) {
      trace.settled = !!ended?.startsWith('SourceCompleted');
      trace.onlyRead = ended === 'SourceCompleted';
      return;
    }
  }

  const receipts = await Promise.all(
    found.map((h) =>
      l2
        .getTransactionReceipt({ hash: h })
        .catch(orUndefined(/^TransactionReceiptNotFoundError$/))
    )
  ).then((all) => all.filter((r) => r !== undefined));
  if (receipts.length < found.length) return;
  const block = await l2.getBlock({ blockNumber: receipts[0].blockNumber });
  if (!receipt) {
    trace.settled = true;
    trace.gone = ago(Number(block.timestamp)) > RECEIPTS_KEPT;
  }
  trace.l2 = {
    hash: found[0],
    more: found.slice(1),
    block: block.number,
    time: Number(block.timestamp),
    ...cost(receipts),
    logs: receipts.flatMap((r) => r.logs),
  };
  trace.calls = (
    await Promise.all(receipts.map((r) => callsDelivered(ctx, r.logs)))
  ).flat();
  remember(ctx, DELIVERIES, hash, found);
}
