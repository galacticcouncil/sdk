import { type Address, formatEther } from 'viem';

import { escrow } from './state';
import type { Change, Read, RollupContext, Side, Trace } from './types';
import { other } from './utils';

const eth = (wei: bigint) => Number(formatEther(wei)).toFixed(6) + ' ETH';

const ethOf = (ctx: RollupContext, on: Side, wallet: Address): Read => ({
  on,
  what: 'ETH of the wallet',
  read: async (blockNumber) =>
    eth(await ctx.client[on].getBalance({ address: wallet, blockNumber })),
});

const codeAt = (ctx: RollupContext, on: Side, address: Address): Read => ({
  on,
  what: 'The new contract',
  read: async (blockNumber) =>
    (await ctx.client[on].getCode({ address, blockNumber }))
      ? 'deployed'
      : 'not there',
});

const escrowed = (ctx: RollupContext): Read => ({
  on: 'l1',
  what: `ETH the EEZ contract holds for ${ctx.chain.l2.evmChain.name}`,
  read: async (blockNumber) => eth(await escrow(ctx, blockNumber)),
});

/**
 * What a transaction changed. Leaves out a chain whose part is not known. Undefined before it is in a block, or when a chain no longer keeps the values.
 *
 * @param more - values of the contracts it is about, for one that ran on both chains
 */
export async function loadChanges(
  ctx: RollupContext,
  trace: Trace,
  more: Read[] = [],
  tries = 3
): Promise<Change[] | undefined> {
  const { from, sent, receipt } = trace;
  if (!sent || !receipt) return undefined;
  const crossed = trace[other(from)];
  const created = receipt.contractAddress;
  const reads = [
    ...(created ? [codeAt(ctx, from, created)] : []),
    ...(crossed ? more : []),
    ...(crossed && sent.value ? [escrowed(ctx)] : []),
    ethOf(ctx, 'l1', sent.from),
    ethOf(ctx, 'l2', sent.from),
  ].filter(({ on }) => trace[on]);
  try {
    return await Promise.all(
      reads.map(async ({ on, what, read }) => {
        const { block } = trace[on]!;
        const [before, after] = await Promise.all([
          read(block - 1n),
          read(block),
        ]);
        return { on, what, before, after };
      })
    );
  } catch {
    // The public RPC does not always know a block that is seconds old.
    const fresh = trace[from] && Date.now() / 1000 - trace[from].time < 120;
    if (!fresh || tries === 1) return undefined;
    await new Promise((done) => setTimeout(done, 2_500));
    return loadChanges(ctx, trace, more, tries - 1);
  }
}
