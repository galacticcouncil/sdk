import { getTradeLimits } from './limits';
import { TradeType } from './types';

describe('getTradeLimits', () => {
  it('a sell keeps its input and floors the output', () => {
    expect(
      getTradeLimits(
        { type: TradeType.Sell, amountIn: 500n, amountOut: 1_999n },
        1
      )
    ).toEqual({ amountIn: 500n, amountOut: 1_979n });
  });

  it('a buy keeps its output and raises the input', () => {
    expect(
      getTradeLimits(
        { type: TradeType.Buy, amountIn: 1_999n, amountOut: 500n },
        1
      )
    ).toEqual({ amountIn: 2_019n, amountOut: 500n });
  });

  it('takes the percentage as written and rounds half up', () => {
    expect(
      getTradeLimits(
        { type: TradeType.Sell, amountIn: 1n, amountOut: 1_200n },
        0.125
      ).amountOut
    ).toBe(1_198n);
  });

  it('refuses slippage under 0.01%', () => {
    expect(() =>
      getTradeLimits({ type: TradeType.Sell, amountIn: 1n, amountOut: 1n }, 0)
    ).toThrow();
  });
});
