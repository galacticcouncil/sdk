import { HydrationQueries } from '@galacticcouncil/descriptors';

import { Hop, PoolType } from '../pool/types';

type SolverRouting = HydrationQueries['ICE']['SolverRouting'];

export type SolverRoutingEntry = {
  keyArgs: SolverRouting['KeyArgsOut'];
  value: SolverRouting['Value'];
};

type RoutingTarget = SolverRoutingEntry['keyArgs'][0];

const pairKey = (venue: string, assets: readonly number[]) =>
  `${venue}:${[...assets].sort((a, b) => a - b).join('-')}`;

const poolKey = (address: string) => `UniswapV3Pool:${address.toLowerCase()}`;

/**
 * Venue keys named by one routing target.
 *
 * - A batch yields one key per member
 * - Pairs are order-free, so a hop matches its pool in either direction
 * - A target this build doesn't know yields `undefined`
 *
 * @param target - `ICE.SolverRouting` key
 */
const targetKeys = (target: RoutingTarget): string[] | undefined => {
  switch (target.type) {
    case 'OmnipoolAsset':
    case 'StableswapPool':
      return [`${target.type}:${target.value}`];
    case 'XykPool':
    case 'AaveWrap':
      return [pairKey(target.type, target.value)];
    case 'XykPools':
      return target.value.map((pair) => pairKey('XykPool', pair));
    case 'AaveWraps':
      return target.value.map((pair) => pairKey('AaveWrap', pair));
    case 'UniswapV3Pool':
      return [poolKey(target.value)];
    case 'UniswapV3Pools':
      return target.value.map(poolKey);
    default:
      return undefined;
  }
};

/**
 * Whether every venue on a route is open to the ICE solver, per `ICE.SolverRouting`.
 *
 * - Omnipool and stableswap are open unless `Excluded`
 * - XYK, Aave wraps and Uniswap v3 pools need an `Included` entry
 * - `Excluded` overrides any inclusion, single or batched
 * - LBP and HSM are never solver venues
 * - Fails closed on an unknown `Excluded` target, an empty route or a stableswap hop without a pool id
 * - Throws when a known target's shape changes
 * - Judges this route only; the solver picks its own
 * - Chain state (frozen reserves, tradability, liquidity) can still leave a `true` route unsolved
 *
 * @param swaps - route hops, as a router quote returns them
 * @param routing - `ICE.SolverRouting` entries
 */
export const isIceRoutable = (
  swaps: Hop[],
  routing: SolverRoutingEntry[]
): boolean => {
  const included = new Set<string>();
  const excluded = new Set<string>();
  for (const { keyArgs, value } of routing) {
    const keys = targetKeys(keyArgs[0]);
    if (!keys) {
      if (value.type === 'Excluded') return false;
      continue;
    }
    if (value.type === 'Included') keys.forEach((key) => included.add(key));
    if (value.type === 'Excluded') keys.forEach((key) => excluded.add(key));
  }

  const isOpen = (key: string) => !excluded.has(key);
  const isIncluded = (key: string) => included.has(key) && isOpen(key);

  if (swaps.length === 0) return false;

  return swaps.every(({ pool, poolId, poolAddress, assetIn, assetOut }) => {
    switch (pool) {
      case PoolType.Omni:
        return (
          isOpen(`OmnipoolAsset:${assetIn}`) &&
          isOpen(`OmnipoolAsset:${assetOut}`)
        );
      case PoolType.Stable:
        return poolId !== undefined && isOpen(`StableswapPool:${poolId}`);
      case PoolType.XYK:
        return isIncluded(pairKey('XykPool', [assetIn, assetOut]));
      case PoolType.Aave:
        return isIncluded(pairKey('AaveWrap', [assetIn, assetOut]));
      case PoolType.V3:
        return isIncluded(poolKey(poolAddress));
      default:
        return false;
    }
  });
};
