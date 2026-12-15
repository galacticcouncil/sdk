import { calc } from '../utils';

import { Trade, TradeType } from './types';

/**
 * Amounts a trade signs at a slippage.
 *
 * - A sell keeps `amountIn` and lowers `amountOut` by the slippage
 * - A buy keeps `amountOut` and raises `amountIn` by the slippage
 * - The router signs them as limits; an ICE swap spends `amountIn` in full
 *
 * @param trade - quoted trade
 * @param slippagePct - tolerance in percent, 0.01 to 100
 */
export function getTradeLimits(
  trade: Pick<Trade, 'type' | 'amountIn' | 'amountOut'>,
  slippagePct: number
): { amountIn: bigint; amountOut: bigint } {
  const { type, amountIn, amountOut } = trade;
  if (type === TradeType.Buy) {
    return {
      amountIn: amountIn + calc.getFraction(amountIn, slippagePct),
      amountOut,
    };
  }
  return {
    amountIn,
    amountOut: amountOut - calc.getFraction(amountOut, slippagePct),
  };
}
