import type { Hash } from 'viem';

import type { Queue, RollupContext, Submission } from './types';

const composer = <T>(
  ctx: RollupContext,
  method: string,
  params: unknown[] = []
) => ctx.composer.request({ method, params } as any) as Promise<T>;

/** What the Composer says about a transaction that crosses, sent on either chain. Forgotten when it restarts. */
export const submission = (ctx: RollupContext, hash: Hash) =>
  composer<Submission | null>(ctx, 'eez_getCrossChainTransaction', [hash]);

/** The L2's newest block, the last one Ethereum has settled, and the Composer's queue. */
export async function loadStatus(ctx: RollupContext) {
  const [head, safe, queue] = await Promise.all([
    ctx.client.l2.getBlock(),
    ctx.client.l2.getBlock({ blockTag: 'safe' }),
    composer<Queue>(ctx, 'eez_getCrossChainQueueStatus'),
  ]);
  return { head: head.number, safe: safe.number, queue };
}
