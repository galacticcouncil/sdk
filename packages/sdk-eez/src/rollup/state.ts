import type { Address } from 'viem';

import { REGISTRY_ABI } from '../protocol/abi';
import { loadStatus } from './composer';
import type { ChainState, RollupContext, Side, WalletState } from './types';

/** ETH the L2 holds on Ethereum: the most that calls from the L2 can pay out there. */
export async function escrow(ctx: RollupContext, blockNumber?: bigint) {
  const [, , etherBalance] = await ctx.client.l1.readContract({
    address: ctx.chain.l1.manager,
    abi: REGISTRY_ABI,
    functionName: 'rollups',
    args: [ctx.chain.l2.rollupId],
    blockNumber,
  });
  return etherBalance;
}

/**
 * Both chains now.
 *
 * @param wallet - without it, only the chains
 */
export async function loadWalletState(
  ctx: RollupContext,
  wallet?: Address
): Promise<WalletState> {
  const chain = async (side: Side): Promise<ChainState> => {
    const client = ctx.client[side];
    const [block, eth, nonce] = await Promise.all([
      client.getBlockNumber({ cacheTime: 0 }),
      wallet && client.getBalance({ address: wallet }),
      wallet && client.getTransactionCount({ address: wallet }),
    ]);
    return { block, eth, nonce };
  };
  const [l1, l2, held, { safe, queue }] = await Promise.all([
    chain('l1'),
    chain('l2'),
    escrow(ctx),
    loadStatus(ctx),
  ]);
  return { l1, l2, held, safe, queue };
}

/** Whether the L2 holds too little ETH on Ethereum to pay this out there. */
export const exceedsEscrow = (state: WalletState, from: Side, value: bigint) =>
  from === 'l2' && value > state.held;
