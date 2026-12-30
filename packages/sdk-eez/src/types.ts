import type { Address, Chain, Hex, PublicClient } from 'viem';

/** One chain of a network: Ethereum, or a rollup on top of it. */
export type EezChain<Key extends string = string> = {
  /** Its name in calls and traces, and in what is stored of them */
  key: Key;
  /** Read through its RPC */
  evmChain: Chain;
  /** 0 for Ethereum */
  rollupId: bigint;
  /** The EEZ contract: the registry on Ethereum, EEZL2 on a rollup */
  manager: Address;
  /** RPC of the Composer. It takes transactions that cross to another chain. */
  front: string;
  /** Contracts without code, which the chain itself runs */
  precompiles?: Address[];
  /** In wei per gas. Without `max` there is room for the base fee to double. */
  fee: { tip: bigint; max?: bigint };
};

/** Chains that can call each other. */
export type EezNetwork<Key extends string = string> = {
  chains: EezChain<Key>[];
};

/** What every read needs. */
export type EezContext<Key extends string = string> = {
  chain: Record<Key, EezChain<Key>>;
  client: Record<Key, PublicClient>;
  /** What a proxy stands for, by its chain and address */
  proxies: Map<string, Promise<ChainAddress<Key> | undefined>>;
};

/** An address on one chain. */
export type ChainAddress<Key extends string = string> = {
  on: Key;
  address: Address;
};

/** Without `to` it creates a contract, on its own chain only. */
export type Tx = {
  to?: Address;
  data?: Hex;
  value?: bigint;
  /**
   * Makes no call to another chain. On Ethereum any RPC can then take it, and
   * from a rollup it does not wait for the next batch.
   */
  local?: boolean;
};
