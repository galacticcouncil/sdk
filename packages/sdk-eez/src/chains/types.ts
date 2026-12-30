import type { EezChain } from '../types';

/** Ethereum, as every rollup on top of it shares it. */
export type EthereumConfig = Omit<EezChain, 'rollupId' | 'front'>;

/** A rollup, and the Ethereum under it. `getSentOnL2` needs its explorer to be a Blockscout. */
export type RollupConfig = Omit<EezChain, 'front'> & {
  l1: EthereumConfig;
  /** RPCs of the rollup's Composer, one for each of the two chains */
  composer: { l1: string; l2: string };
};
