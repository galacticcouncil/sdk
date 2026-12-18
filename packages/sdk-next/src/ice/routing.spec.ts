import { Hop, PoolType } from '../pool/types';

import { isIceRoutable, SolverRoutingEntry } from './routing';

const hop = (
  pool: PoolType,
  assetIn: number,
  assetOut: number,
  extra: Partial<Hop> = {}
): Hop => ({ pool, poolAddress: '', assetIn, assetOut, ...extra });

const entry = (
  type: string,
  value: unknown,
  state = 'Included'
): SolverRoutingEntry =>
  ({
    keyArgs: [{ type, value }],
    value: { type: state },
  }) as unknown as SolverRoutingEntry;

const V3_POOL = '0x5c6208a3c316a801f8996750aa7b6f45fc988548';
const V3_POOL_CHECKSUM = '0x5C6208A3c316A801f8996750aA7b6f45Fc988548';

describe('isIceRoutable', () => {
  it('omnipool and stableswap are open by default', () => {
    const route = [
      hop(PoolType.Omni, 0, 5),
      hop(PoolType.Stable, 5, 10, { poolId: 100 }),
    ];
    expect(isIceRoutable(route, [])).toBe(true);
  });

  it('an excluded omnipool asset closes the hop on either side', () => {
    const routing = [entry('OmnipoolAsset', 5, 'Excluded')];
    expect(isIceRoutable([hop(PoolType.Omni, 0, 5)], routing)).toBe(false);
    expect(isIceRoutable([hop(PoolType.Omni, 5, 0)], routing)).toBe(false);
    expect(isIceRoutable([hop(PoolType.Omni, 0, 10)], routing)).toBe(true);
  });

  it('an excluded stableswap pool closes its hops only', () => {
    const routing = [entry('StableswapPool', 100, 'Excluded')];
    const route = [hop(PoolType.Stable, 5, 10, { poolId: 100 })];
    expect(isIceRoutable(route, routing)).toBe(false);
    expect(
      isIceRoutable([hop(PoolType.Stable, 5, 10, { poolId: 102 })], routing)
    ).toBe(true);
    expect(isIceRoutable([hop(PoolType.Omni, 0, 100)], routing)).toBe(true);
  });

  it('xyk needs its pair included, single or batched, either order', () => {
    const route = [hop(PoolType.Omni, 10, 5), hop(PoolType.XYK, 5, 1000085)];
    const reversed = [hop(PoolType.XYK, 1000085, 5)];
    const single = [entry('XykPool', [5, 1000085])];
    expect(isIceRoutable(route, [])).toBe(false);
    expect(isIceRoutable(route, [entry('XykPool', [1000085, 5])])).toBe(true);
    expect(isIceRoutable(route, [entry('XykPools', [[5, 1000085]])])).toBe(
      true
    );
    expect(isIceRoutable(reversed, single)).toBe(true);
  });

  it('an aave wrap is open in both directions once included', () => {
    const batch = [entry('AaveWraps', [[5, 1001]])];
    const single = [entry('AaveWrap', [5, 1001])];
    expect(isIceRoutable([hop(PoolType.Aave, 5, 1001)], [])).toBe(false);
    expect(isIceRoutable([hop(PoolType.Aave, 5, 1001)], batch)).toBe(true);
    expect(isIceRoutable([hop(PoolType.Aave, 1001, 5)], batch)).toBe(true);
    expect(isIceRoutable([hop(PoolType.Aave, 5, 1001)], single)).toBe(true);
  });

  it('an included pair opens its own venue only', () => {
    const routing = [entry('AaveWraps', [[5, 1001]])];
    expect(isIceRoutable([hop(PoolType.XYK, 5, 1001)], routing)).toBe(false);
  });

  it('a v3 pool matches its registered address in any case', () => {
    const upper = [
      hop(PoolType.V3, 222, 10, { poolAddress: V3_POOL.toUpperCase() }),
    ];
    const lower = [hop(PoolType.V3, 222, 10, { poolAddress: V3_POOL })];
    expect(isIceRoutable(upper, [])).toBe(false);
    expect(isIceRoutable(upper, [entry('UniswapV3Pool', V3_POOL)])).toBe(true);
    expect(isIceRoutable(upper, [entry('UniswapV3Pools', [V3_POOL])])).toBe(
      true
    );
    expect(
      isIceRoutable(lower, [entry('UniswapV3Pool', V3_POOL_CHECKSUM)])
    ).toBe(true);
    expect(
      isIceRoutable(lower, [entry('UniswapV3Pools', [V3_POOL_CHECKSUM])])
    ).toBe(true);
  });

  it('exclusion wins over inclusion, single or batched, in any order', () => {
    const route = [hop(PoolType.XYK, 5, 1000085)];
    expect(
      isIceRoutable(route, [
        entry('XykPools', [[5, 1000085]]),
        entry('XykPool', [5, 1000085], 'Excluded'),
      ])
    ).toBe(false);
    expect(
      isIceRoutable(route, [
        entry('XykPools', [[5, 1000085]], 'Excluded'),
        entry('XykPool', [5, 1000085]),
      ])
    ).toBe(false);
  });

  it('an unknown excluded target closes every route', () => {
    const route = [hop(PoolType.Omni, 0, 5)];
    expect(isIceRoutable(route, [entry('HsmPool', 5)])).toBe(true);
    expect(isIceRoutable(route, [entry('HsmPool', 5, 'Excluded')])).toBe(false);
  });

  it('an unknown state neither includes nor excludes', () => {
    const state = 'Preferred';
    expect(
      isIceRoutable(
        [hop(PoolType.XYK, 5, 1000085)],
        [entry('XykPool', [5, 1000085], state)]
      )
    ).toBe(false);
    expect(
      isIceRoutable(
        [hop(PoolType.Omni, 0, 5)],
        [entry('OmnipoolAsset', 5, state)]
      )
    ).toBe(true);
  });

  it('an empty route or a stableswap hop without a pool id is closed', () => {
    expect(isIceRoutable([], [])).toBe(false);
    expect(isIceRoutable([hop(PoolType.Stable, 5, 10)], [])).toBe(false);
  });

  it('lbp and hsm are never routable', () => {
    expect(isIceRoutable([hop(PoolType.LBP, 1, 2)], [])).toBe(false);
    expect(isIceRoutable([hop(PoolType.HSM, 1, 2)], [])).toBe(false);
  });
});
