import {
  type Address,
  concat,
  encodeAbiParameters,
  type Hash,
  type Hex,
  isAddressEqual,
  keccak256,
  type Log,
  parseAbiParameters,
  parseEventLogs,
} from 'viem';

import { EEZL2_ABI, REGISTRY_ABI } from '../protocol/abi';
import { targetOf } from '../protocol/proxy';
import type { CrossCall, RollupContext, Side } from './types';
import { other } from './utils';

/** A call as both EEZ contracts list it for the chain it runs on. */
type Listed = {
  /** It and the calls after it, this many in all, are undone once they ran */
  revertNextNCalls: number;
  isStatic: boolean;
  sourceAddress: Address;
  sourceRollupId: bigint;
  targetAddress: Address;
  value: bigint;
  data: Hex;
};

/** What one chain had to do for calls from the other, and the hash of all it did. */
export type Entry = {
  start: Hash;
  calls: readonly Listed[];
  /** The answers to calls it makes back, each with the calls it has to run meanwhile */
  back: readonly {
    key: Hash;
    calls: readonly Listed[];
    rollingHash: Hash;
    success: boolean;
    returnData: Hex;
  }[];
  rollingHash: Hash;
};

const HASHED = parseAbiParameters(
  'bool, address, uint64, address, uint64, uint256, uint64, bytes'
);

/** `computeCrossChainCallHash` of both contracts. RollupX leaves the gas at 0. */
export const callHash = (ctx: RollupContext, on: Side, call: Listed) =>
  keccak256(
    encodeAbiParameters(HASHED, [
      call.isStatic,
      call.sourceAddress,
      call.sourceRollupId,
      call.targetAddress,
      ctx.chain[on].rollupId,
      call.value,
      0n,
      call.data,
    ])
  );

/** A call that left a chain. Logged only when it succeeded. */
type Sent = {
  hash: Hash;
  /** Unset for a call to another rollup, which the registry serves too */
  call?: CrossCall;
};
/** How a call ended, logged by the chain it ran on. */
type Ended = { ran: boolean; result: Hex };
type Step = Sent | Ended;

/** What a chain's EEZ contract logged of calls in either direction, in order. */
export function stepsOn(
  ctx: RollupContext,
  on: Side,
  all: Log[]
): Promise<Step[]> {
  const logs = all.filter((l) =>
    isAddressEqual(l.address, ctx.chain[on].manager)
  );
  const steps: (Step | Promise<Step>)[] = [];
  let inside = false;
  for (const log of on === 'l1'
    ? parseEventLogs({ abi: REGISTRY_ABI, logs })
    : parseEventLogs({ abi: EEZL2_ABI, logs })) {
    if (log.eventName === 'EntryExecuted') inside = false;
    if (log.eventName === 'CallResult')
      steps.push({ ran: log.args.success, result: log.args.returnData });
    if (log.eventName !== 'CrossChainCallExecuted') continue;
    const { crossChainCallHash: hash, proxy, callData: data, value } = log.args;
    const nested = inside;
    inside = true;
    steps.push(
      targetOf(ctx, on, proxy).then((to) => ({
        hash,
        call:
          to?.on === other(on)
            ? {
                on: to.on,
                target: to.address,
                data,
                value,
                read: false,
                nested,
              }
            : undefined,
      }))
    );
  }
  return Promise.all(steps);
}

/** The calls that left a chain, in order. */
export const sentIn = (steps: Step[]) =>
  steps.flatMap((step) =>
    'hash' in step && step.call ? [{ ...step.call, hash: step.hash }] : []
  );

/** Which calls of a list are undone once they ran. */
function undoneIn(list: readonly Listed[]) {
  let left = 0;
  return list.map(({ revertNextNCalls }) => {
    left ||= revertNextNCalls;
    return left > 0 && left-- > 0;
  });
}

/**
 * Every call one chain ran for a transaction sent on the other, and those it
 * made back, in the order they were made.
 *
 * - The log says how each call ended, and the entry which calls there were. An
 *   answer in `back` belongs where its key says: at the hash of all calls so far
 * - A call back that failed or only read leaves no log, so it is not among them
 * - When log and entry do not match, only the entry's calls, and of outcomes
 *   only which were undone
 */
export function callsOn(
  ctx: RollupContext,
  on: Side,
  entry: Entry,
  steps: Step[]
): CrossCall[] {
  type Place = { hash?: Hash; next: number };
  const shown = (call: Listed, nested: boolean): CrossCall => ({
    on,
    target: call.targetAddress,
    data: call.data,
    value: call.value,
    read: call.isStatic,
    nested,
  });

  /** Follows a list of calls through the log. Undefined when they do not match. */
  const run = (list: readonly Listed[], from: Place, nested: boolean) => {
    let { hash, next } = from;
    const calls: CrossCall[] = [];
    const undone = undoneIn(list);
    for (const [i, call] of list.entries()) {
      if (undone[i]) {
        // Its log is undone too, so nothing says what it did to the hash.
        hash = undefined;
        calls.push({ ...shown(call, nested), ran: false });
        continue;
      }
      hash &&= keccak256(concat([hash, '0x01', callHash(ctx, on, call)]));
      const during: CrossCall[] = [];
      let step = steps[next++];
      while (step && 'hash' in step) {
        const back = answer(step, { hash, next });
        if (!back) return undefined;
        during.push(...back.calls);
        ({ hash, next } = back);
        step = steps[next++];
      }
      if (!step) return undefined;
      const { ran, result } = step;
      hash &&= keccak256(concat([hash, '0x02', ran ? '0x01' : '0x00', result]));
      calls.push({ ...shown(call, nested), ran, result }, ...during);
    }
    return { hash, next, calls };
  };

  /** Follows a call back, and the calls made during it. */
  const answer = (sent: Sent, { hash, next }: Place) => {
    if (!hash) return undefined;
    const key = keccak256(concat([sent.hash, hash]));
    const start = keccak256(concat([hash, '0x03', sent.hash]));
    for (const back of entry.back) {
      if (back.key !== key || !back.success) continue;
      const end = run(back.calls, { hash: start, next }, true);
      // Several can have the same key. The contract takes the first that turns out right.
      if (!end || (end.hash && end.hash !== back.rollingHash)) continue;
      const { call } = sent;
      return {
        hash: keccak256(concat([back.rollingHash, '0x04'])),
        next: end.next,
        calls: [
          ...(call
            ? [{ ...call, nested: true, ran: true, result: back.returnData }]
            : []),
          ...end.calls,
        ],
      };
    }
    return undefined;
  };

  const end = run(entry.calls, { hash: entry.start, next: 0 }, false);
  if (
    end &&
    end.next === steps.length &&
    (!end.hash || end.hash === entry.rollingHash)
  )
    return end.calls;
  const undone = undoneIn(entry.calls);
  return entry.calls.map((call, i) => ({
    ...shown(call, false),
    ...(undone[i] && { ran: false }),
  }));
}
