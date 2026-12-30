import { Side } from '@galacticcouncil/sdk-eez';
import { Address, Hash } from 'viem';

import { LOOPS } from './loops';
import { load, save } from './storage';

/** A transaction sent from the console. */
export type Entry = {
  hash: Hash;
  from: Side;
  wallet: Address;
  label: string;
  /** The function that was typed for its target, to decode it with */
  typed?: { address: Address; fn: string };
  /** Known to touch only its own chain */
  local: boolean;
  /** Milliseconds since 1970 */
  sentAt: number;
  /** From sending until every chain it touches had its part, in milliseconds. Unset when the page was not there to see it. */
  took?: number;
  /** The wallet can send its next one */
  over?: boolean;
};

const LOG = 'log';

/** Newest first. */
export const loadLog = () => load<Entry[]>(LOG) ?? [];
export const saveLog = (log: Entry[]) => save(LOG, log.slice(0, 40));

/** Where the page of a loop keeps the transaction it has not seen finished. */
export const pendingKey = (loop: string, wallet: Address) =>
  `pending:${loop}:${wallet}`;

/** What a wallet sent from any of the pages and none has seen finished. */
export const unfinished = (side: Side, wallet: Address): Hash[] => [
  ...loadLog()
    .filter((e) => e.from === side && e.wallet === wallet && !e.over)
    .map((e) => e.hash),
  ...LOOPS.flatMap(({ id }) =>
    side === 'l2'
      ? (load<{ hash: Hash }>(pendingKey(id, wallet))?.hash ?? [])
      : []
  ),
];
