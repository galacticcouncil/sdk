import { RUNTIME_DECIMALS } from '@galacticcouncil/common';

/**
 * Multiply two fixed-point bigint values and rescale the result
 * to the desired target decimals.
 *
 * This helper is fully generic and supports both scaling down
 * (division) and scaling up (adding trailing zeroes).
 *
 * @param value - base value (native bigint)
 * @param multiplier - multiplier value (native bigint)
 * @param valueDecimals - decimals of the base value
 * @param multiplierDecimals - decimals of the multiplier
 * @param targetDecimals - desired decimals of the result
 * @returns scaled multiplication result
 */
export function mulScaled(
  value: bigint,
  multiplier: bigint,
  valueDecimals: number,
  multiplierDecimals: number,
  targetDecimals: number
): bigint {
  const exp = valueDecimals + multiplierDecimals - targetDecimals;

  const amount = value * multiplier;

  if (exp > 0) {
    return amount / BigInt(10) ** BigInt(exp);
  }

  if (exp < 0) {
    return amount * BigInt(10) ** BigInt(-exp);
  }

  return amount;
}

/**
 * Multiply a value by a spot price and rescale the result
 * to the desired target decimals.
 *
 * Spot price is assumed to be scaled by `RUNTIME_DECIMALS`
 * (currently 18).
 *
 * @param value - base value (native bigint)
 * @param spot - spot price (scaled by RUNTIME_DECIMALS)
 * @param valueDecimals - decimals of the base value
 * @param targetDecimals - desired decimals of the result
 * @returns scaled spot multiplication result
 */
export function mulSpot(
  value: bigint,
  spot: bigint,
  valueDecimals: number,
  targetDecimals: number
): bigint {
  return mulScaled(
    value,
    spot,
    valueDecimals,
    RUNTIME_DECIMALS,
    targetDecimals
  );
}

/**
 * Divide a value by a spot price and rescale the result
 * to the desired target decimals.
 *
 * Inverse of `mulSpot` — equivalent to multiplying
 * by the reciprocal (1 / spot).
 *
 * @param value - base value (native bigint)
 * @param spot - spot price (scaled by RUNTIME_DECIMALS)
 * @param valueDecimals - decimals of the base value
 * @param targetDecimals - desired decimals of the result
 * @returns scaled division result
 */
export function divSpot(
  value: bigint,
  spot: bigint,
  valueDecimals: number,
  targetDecimals: number
): bigint {
  if (spot === 0n) return 0n;
  const scale = BigInt(10) ** BigInt(RUNTIME_DECIMALS + targetDecimals - valueDecimals);
  return (value * scale) / spot;
}

/**
 * Get % fraction from native value
 *
 * - Takes the percentage as written, to its last decimal
 * - Rounds half up to the smallest unit
 *
 * @param value - native amount
 * @param pct - percentage value (e.g. 0.5 = 0.5%)
 * @returns fraction of given amount
 */
export function getFraction(value: bigint, pct: number): bigint {
  if (pct < 0.01 || pct > 100) {
    throw new Error('Supported range is from 0.01% - 100%');
  }

  const [whole, decimals = ''] = pct.toString().split('.');
  const denom = BigInt(100) * BigInt(10) ** BigInt(decimals.length);
  const pctScaled = BigInt(whole + decimals);

  return (value * pctScaled + denom / 2n) / denom;
}
