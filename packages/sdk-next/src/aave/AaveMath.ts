import Big from 'big.js';

import { big } from '@galacticcouncil/common';

import { AaveReserveData, AaveSummary } from './types';

import { Amount } from '../types';

/** Health factor reported when the user has no debt */
export const INVALID_HF = -1;

/** Health factor a max withdraw or transfer leaves behind */
export const TARGET_WITHDRAW_HF = 1.01;

/** Decimals of an Aave liquidation threshold (bps) */
export const LTV_PRECISION = 4;

/**
 * Health factor from a user's aggregate position.
 *
 * - `INVALID_HF` without debt
 * - Truncated to the liquidation threshold precision
 *
 * @see https://github.com/aave/aave-utilities/blob/432e283b2e76d9793b20d37bd4cb94aca97ed20e/packages/math-utils/src/pool-math.ts#L139
 *
 * @param totalDebt - the user's debt in the reference currency
 * @param totalCollateral - the user's collateral in the reference currency
 * @param currentLiquidationThreshold - weighted liquidation threshold (bps)
 */
export function healthFactorFromBalances(
  totalDebt: bigint,
  totalCollateral: bigint,
  currentLiquidationThreshold: bigint
): number {
  if (totalDebt === 0n) return INVALID_HF;
  const hf = (totalCollateral * currentLiquidationThreshold) / totalDebt;
  return Number(big.toDecimal(hf, LTV_PRECISION));
}

const RAY = 10n ** 27n;
const SECONDS_PER_YEAR = 31536000n;

/** Every borrowing bit of an Aave user configuration (bits 2i) */
const BORROWING_MASK = BigInt(
  '0x5555555555555555555555555555555555555555555555555555555555555555'
);

/** A signed change of one reserve's aToken balance, in native units */
export type AaveBalanceDelta = {
  reserve: AaveReserveData;
  amount: bigint;
};

/** A per-reserve aToken limit: `maxTransfer` or `maxWithdraw` */
export type AaveLimit = (
  summary: AaveSummary,
  reserve: AaveReserveData,
  freeBalance?: bigint
) => Amount;

/**
 * Whether the user borrows any reserve of the market.
 *
 * @param config - user configuration bitmap
 */
export function isBorrowingAny(config: bigint): boolean {
  return (config & BORROWING_MASK) !== 0n;
}

/**
 * Whether the user uses a reserve as collateral.
 *
 * @param config - user configuration bitmap
 * @param index - reserve index in its pool
 */
export function isUsingAsCollateral(config: bigint, index: number): boolean {
  return ((config >> BigInt(index * 2 + 1)) & 1n) === 1n;
}

/**
 * Projected aToken balance at a timestamp.
 *
 * - Supply interest accrues linearly between index updates
 *
 * @param scaled - scaled aToken balance
 * @param liquidityIndex - reserve's last liquidity index (ray)
 * @param liquidityRate - reserve's current liquidity rate (ray)
 * @param lastUpdate - timestamp of the last index update
 * @param at - timestamp to project to
 */
export function accrueBalance(
  scaled: bigint,
  liquidityIndex: bigint,
  liquidityRate: bigint,
  lastUpdate: number,
  at: number
): bigint {
  const delta = at - lastUpdate;
  const interest =
    delta > 0 ? RAY + (liquidityRate * BigInt(delta)) / SECONDS_PER_YEAR : RAY;
  const index = (liquidityIndex * interest) / RAY;
  return (scaled * index) / RAY;
}

/**
 * Value of a native amount in the market's reference currency.
 *
 * @param amount - native amount
 * @param price - price in reference currency
 * @param decimals - asset decimals
 */
export function toRef(amount: bigint, price: bigint, decimals: number): bigint {
  return (amount * price) / 10n ** BigInt(decimals);
}

/**
 * Health factor after changing aToken balances within one market.
 *
 * - Anchored on the current health factor
 * - A zero change returns it unchanged
 * - A decrease counts only when the reserve is collateral now
 * - An increase counts only when the reserve would be collateral once received
 * - `INVALID_HF` when the user has no debt, `0` once collateral is gone
 *
 * @param summary - the user's position in the market
 * @param deltas - signed balance changes, native units
 */
export function projectHealthFactor(
  summary: AaveSummary,
  deltas: AaveBalanceDelta[]
): number {
  const { healthFactor, totalDebt } = summary;
  if (totalDebt === 0n) return INVALID_HF;

  const weightedDelta = deltas.reduce((acc, { reserve, amount }) => {
    const counts =
      amount < 0n ? reserve.isCollateral : reserve.isCollateralOnSupply;
    if (!counts || amount === 0n) return acc;
    const valueRef = toRef(amount, reserve.priceInRef, reserve.decimals);
    return acc.plus(
      Big(valueRef.toString()).mul(reserve.reserveLiquidationThreshold)
    );
  }, Big(0));

  const projected = Big(healthFactor).plus(
    weightedDelta.div(totalDebt.toString())
  );
  return projected.lte(0) ? 0 : Number(projected.toFixed(6, Big.roundDown));
}

/**
 * Largest aToken amount a user can move out of the account, still wrapped.
 *
 * - Covers transfers, pool deposits and swaps that keep the aToken wrapped
 * - Nothing while the reserve is paused
 * - Collateral with debt is capped so the health factor stays at
 *   `TARGET_WITHDRAW_HF`: `(HF - 1.01) x totalDebt / reserveLT`
 * - Capped by the free balance when the aToken locks part of it
 * - Not capped by the reserve's available liquidity
 *
 * @param summary - the user's position in the market
 * @param reserve - the reserve the aToken belongs to
 * @param freeBalance - unlocked balance, when the aToken is lockable
 */
export function maxTransfer(
  summary: AaveSummary,
  reserve: AaveReserveData,
  freeBalance?: bigint
): Amount {
  const { healthFactor, totalDebt } = summary;
  const {
    aTokenBalance,
    decimals,
    priceInRef,
    reserveLiquidationThreshold,
    isCollateral,
    isPaused,
  } = reserve;

  if (isPaused) return { amount: 0n, decimals } as Amount;

  let max = aTokenBalance;

  if (isCollateral && totalDebt > 0n) {
    const excessHF = Big(healthFactor).minus(TARGET_WITHDRAW_HF);
    if (excessHF.gt(0)) {
      const maxRef = excessHF
        .mul(totalDebt.toString())
        .div(reserveLiquidationThreshold)
        .toFixed(0, Big.roundDown);

      const hfCapped = BigInt(
        Big(maxRef)
          .div(priceInRef.toString())
          .mul(10 ** decimals)
          .toFixed(0, Big.roundDown)
      );
      max = aTokenBalance < hfCapped ? aTokenBalance : hfCapped;
    } else {
      max = 0n;
    }
  }

  if (freeBalance !== undefined && freeBalance < max) max = freeBalance;

  return { amount: max, decimals } as Amount;
}

/**
 * Largest aToken amount a user can withdraw from a reserve.
 *
 * - The `maxTransfer` amount, capped by the reserve's available liquidity
 * - Nothing while the reserve is inactive
 *
 * @param summary - the user's position in the market
 * @param reserve - the reserve to withdraw from
 * @param freeBalance - unlocked balance, when the aToken is lockable
 */
export function maxWithdraw(
  summary: AaveSummary,
  reserve: AaveReserveData,
  freeBalance?: bigint
): Amount {
  const max = maxTransfer(summary, reserve, freeBalance);
  const { availableLiquidity, isActive } = reserve;
  if (!isActive) return { ...max, amount: 0n };

  return availableLiquidity < max.amount
    ? { ...max, amount: availableLiquidity }
    : max;
}
