import type { RollupContext, Side } from './types';

export const other = (side: Side): Side => (side === 'l1' ? 'l2' : 'l1');

/** Seconds between the blocks of Ethereum, or of the chain in its place. */
export const slotTime = ({ chain }: RollupContext) =>
  (chain.l1.evmChain.blockTime ?? 12_000) / 1_000;

/** About 30 hours. The public RPC has dropped the logs of older blocks. */
export const L1_BLOCKS = 9_000n;
