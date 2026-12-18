import { jest } from '@jest/globals';
import { PolkadotClient } from 'polkadot-api';
import { EMPTY } from 'rxjs';

import { AaveUtils } from '../aave';
import { EvmClient } from '../evm';
import { PoolType } from '../pool';
import { Trade, TradeType } from '../sor';
import { IntentMarketTxBuilder } from './IntentMarketTxBuilder';

describe('IntentMarketTxBuilder', () => {
  const submit = jest.fn((args: unknown) => args);
  const api = { tx: { Intent: { submit_intent: submit } } };
  const client = {
    getTypedApi: () => api,
    getUnsafeApi: () => ({
      query: { System: { Number: { watchValue: () => EMPTY } } },
    }),
    finalizedBlock$: EMPTY,
  } as unknown as PolkadotClient;
  const evm = { getWsProvider: () => ({}) } as unknown as EvmClient;
  const aave = {
    requiresExtraGas: async () => false,
  } as unknown as AaveUtils;
  const swaps = [
    { pool: PoolType.Omni, poolAddress: '', assetIn: 0, assetOut: 5 },
  ];

  const build = (trade: Partial<Trade>, minAmountOut?: bigint) => {
    const builder = new IntentMarketTxBuilder(client, evm, undefined, aave)
      .setTrade({ swaps, ...trade } as Trade)
      .withBeneficiary('beneficiary')
      .withSlippage(1);
    if (minAmountOut !== undefined) builder.withMinAmountOut(minAmountOut);
    return builder.build().then((tx) => tx.get());
  };

  it.each([
    [TradeType.Sell, 1_000n, 2_000n, 1_000n, 1_980n],
    [TradeType.Buy, 1_000n, 2_000n, 1_010n, 2_000n],
  ])(
    '%s spends and floors per the trade type',
    async (type, amountIn, amountOut, expectedIn, expectedOut) => {
      expect(await build({ type, amountIn, amountOut })).toMatchObject({
        intent: {
          data: {
            type: 'Swap',
            value: {
              asset_in: 0,
              asset_out: 5,
              amount_in: expectedIn,
              amount_out: expectedOut,
              partial: false,
            },
          },
        },
      });
    }
  );

  it.each([
    [TradeType.Sell, 1_000n],
    [TradeType.Buy, 1_010n],
  ])(
    '%s floor yields to the override, the input does not',
    async (type, expectedIn) => {
      const tx = await build(
        { type, amountIn: 1_000n, amountOut: 2_000n },
        1_500n
      );
      expect(tx).toMatchObject({
        intent: {
          data: { value: { amount_in: expectedIn, amount_out: 1_500n } },
        },
      });
    }
  );
});
