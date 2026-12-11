import { jest } from '@jest/globals';
import { PolkadotClient } from 'polkadot-api';
import { EMPTY } from 'rxjs';

import { AaveUtils } from '../aave';
import { EvmClient } from '../evm';
import { TradeOrder, TradeOrderType } from '../sor';
import { IntentOrderTxBuilder } from './IntentOrderTxBuilder';

describe('IntentOrderTxBuilder', () => {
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
  const order = {
    type: TradeOrderType.TwapSell,
    assetIn: 1,
    assetOut: 2,
    assetOutEd: 100n,
    amountIn: 1_000n,
    tradeAmountIn: 100n,
    tradeAmountOut: 200n,
    tradePeriod: 10,
  } as TradeOrder;

  it.each([
    [undefined, 198n],
    [50n, 100n],
    [100n, 100n],
    [150n, 150n],
  ])('floors TWAP output for override %s', async (override, expected) => {
    const builder = new IntentOrderTxBuilder(client, evm, undefined, aave)
      .setOrder(order)
      .withBeneficiary('beneficiary');
    if (override !== undefined) builder.withMinAmountOut(override);

    const tx = await builder.build();
    expect(tx.get()).toMatchObject({
      intent: { data: { type: 'Dca', value: { amount_out: expected } } },
    });
  });

  it('ignores the override for DCA orders', async () => {
    const tx = await new IntentOrderTxBuilder(client, evm, undefined, aave)
      .setOrder({ ...order, type: TradeOrderType.Dca })
      .withBeneficiary('beneficiary')
      .withMinAmountOut(150n)
      .build();

    expect(tx.get()).toMatchObject({
      intent: { data: { type: 'Dca', value: { amount_out: 100n } } },
    });
  });
});
