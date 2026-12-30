import type {
  Address,
  Hash,
  Hex,
  Log,
  PublicClient,
  TransactionReceipt,
} from 'viem';

import type { RollupConfig } from '../chains';
import type { EezContext } from '../types';

/** Ethereum, or the rollup on top of it. */
export type Side = 'l1' | 'l2';

/**
 * Keeps what was found of finished transactions.
 *
 * - The Composer forgets them when it restarts, and public RPCs drop receipts
 *   after a day or two
 * - Values survive JSON
 */
export type EezStore = {
  load<T>(key: string): T | undefined;
  save(key: string, value: unknown): void;
};

export type RollupOpts = {
  /** One of `rollups`, or your own */
  rollup: RollupConfig;
  /** Default lasts as long as the client */
  store?: EezStore;
};

export type RollupContext = EezContext<Side> & {
  /** Answers `eez_*`. An ordinary node of the L2 does not. */
  composer: PublicClient;
  store: EezStore;
};
export type Queue = { queued: number; inFlight: number; blocked: number };

export type Submission = {
  lifecycle: string;
  /** Why it waits, when it is not only its turn */
  blocking?: { condition?: { reason?: string } } | null;
  ownership?: {
    reason?: string;
    /** Its last run, when that failed */
    rejection?: { source?: { output?: Hex } } | null;
    /** The transaction that took its nonce, such as a wallet's "speed up" */
    replacementHash?: Hash;
  } | null;
  transactions?: {
    postBatch?: { hash: Hash } | null;
    /** The delivery of each call, for a transaction sent on Ethereum */
    l2?: { hash: Hash }[];
  } | null;
};

export type Batch = {
  hash: Hash;
  block: bigint;
  time: number;
  /** Last L2 block it settles */
  upTo: bigint;
  /** L2 calls it ran on Ethereum, reads included */
  calls: number;
};

export type CrossCall = {
  /** The chain it ran on */
  on: Side;
  target: Address;
  data: Hex;
  value: bigint;
  read: boolean;
  /** Made back into the chain that was waiting for another call */
  nested: boolean;
  /** Outcome. Unset while the other chain's side is not known, or does not tell. */
  ran?: boolean;
  /** What it returned or reverted with. Set together with `ran`, unless it was undone after it ran. */
  result?: Hex;
};

/** What one transaction did on one chain. `logs` leaves out other people's. */
export type ChainPart = {
  hash: Hash;
  /** The L2 takes each call of a transaction sent on Ethereum as one of its own */
  more?: Hash[];
  block: bigint;
  time: number;
  /** Who sent it, or the batch it is part of, and paid for it */
  by: Address;
  gas: bigint;
  fee: bigint;
  logs: Log[];
};

export type Trace = {
  hash: Hash;
  /** The chain it was sent on */
  from: Side;
  /** Null when the Composer has no record of it: it does not cross, has not arrived, or the Composer restarted */
  submission: Submission | null;
  /** What was signed. Set once it is in a block. */
  sent?: { from: Address; to: Address | null; value: bigint; data: Hex };
  /** Of the transaction itself */
  receipt?: TransactionReceipt;
  /**
   * Its part on each chain. The hash on the other one is of the batch on
   * Ethereum, or of the delivery on the L2.
   */
  l1?: ChainPart;
  l2?: ChainPart;
  calls: CrossCall[];
  /**
   * Set when the Composer dropped it: the revert data of its last run, such as
   * when someone else's transaction changed something first. It is in no block
   * and cost nothing.
   */
  dropped?: Hex;
  /** Sent on Ethereum and left no transaction on the L2: its calls there only read, or failed */
  onlyRead: boolean;
  settled: boolean;
  /** Settled, and too long ago for the public RPC to serve its Ethereum side */
  gone: boolean;
};

export type Phase =
  /** The Composer has no record of it, and its other side is not found */
  | 'sent'
  /** The Composer has it and waits for a batch */
  | 'waiting'
  /** In a batch on its way to Ethereum */
  | 'posting'
  /** On both chains, not final yet */
  | 'landed'
  | 'done'
  /** Done, and the other chain has no part in it */
  | 'alone'
  | 'refused';

/** Without a wallet, only the block. */
export type ChainState = { block: bigint; eth?: bigint; nonce?: number };

/** Both chains, and what a wallet has on them. */
export type WalletState = Record<Side, ChainState> & {
  /** ETH the registry holds for the L2 */
  held: bigint;
  safe: bigint;
  queue: Queue;
};

/** A transaction a wallet sent, on either chain. */
export type WalletTx = {
  hash: Hash;
  to: Address | null;
  /** The address of the other chain that `to` stands for */
  target?: Address;
  value: bigint;
  data: Hex;
  /** Seconds since 1970 */
  time: number;
  created?: Address;
};

/** One value on one chain, at the block before a transaction and at its own block. */
export type Change = { on: Side; what: string; before: string; after: string };

/** A value that a transaction may change. */
export type Read = {
  on: Side;
  what: string;
  read: (blockNumber: bigint) => Promise<string>;
};
