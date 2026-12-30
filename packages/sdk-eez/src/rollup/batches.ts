import { type Hash, type Hex, parseEventLogs } from 'viem';

import { REGISTRY_ABI } from '../protocol/abi';
import type { Batch, RollupContext } from './types';
import { slotTime } from './utils';

/** Batches posted in a range of Ethereum blocks, oldest first. */
export async function batchesIn(
  ctx: RollupContext,
  fromBlock: bigint,
  toBlock?: bigint
) {
  const logs = parseEventLogs({
    abi: REGISTRY_ABI,
    logs: await ctx.client.l1.getLogs({
      address: ctx.chain.l1.manager,
      fromBlock,
      toBlock,
    }),
  });
  // The last root written in an Ethereum block is the hash of the L2 block it settles to.
  // It can come from a user's call to the L2, which runs right after the post.
  const roots = new Map<bigint, Hash>();
  const calls = new Map<Hash, number>();
  for (const log of logs) {
    if (log.eventName === 'CallResult') {
      calls.set(log.transactionHash, (calls.get(log.transactionHash) ?? 0) + 1);
    } else if (
      log.eventName === 'L2ExecutionPerformed' &&
      log.args.rollupId === ctx.chain.l2.rollupId
    ) {
      roots.set(log.blockNumber, log.args.newRoot);
    }
  }
  const found = await Promise.all(
    logs
      .filter(
        (log) =>
          log.eventName === 'BatchPosted' &&
          // The registry serves other rollups too.
          log.args.rollupIds.includes(ctx.chain.l2.rollupId) &&
          roots.has(log.blockNumber)
      )
      .map(async (log): Promise<Batch | undefined> => {
        const blockHash = roots.get(log.blockNumber)!;
        const block = await ctx.client.l2.getBlock({ blockHash }).catch((e) => {
          if (e.name === 'BlockNotFoundError') return undefined;
          throw e;
        });
        return (
          block && {
            hash: log.transactionHash,
            block: log.blockNumber,
            time: Number((log as { blockTimestamp?: Hex }).blockTimestamp ?? 0),
            upTo: block.number,
            calls: calls.get(log.transactionHash) ?? 0,
          }
        );
      })
  );
  return found.filter((batch) => batch !== undefined);
}

/** The last hour or so of batches, newest first. */
export async function loadBatches(ctx: RollupContext) {
  const head = await ctx.client.l1.getBlockNumber();
  const hour = BigInt(Math.ceil(3_600 / slotTime(ctx)));
  return (await batchesIn(ctx, head > hour ? head - hour : 0n)).reverse();
}
