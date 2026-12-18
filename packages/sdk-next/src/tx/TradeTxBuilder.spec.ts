import { jest } from '@jest/globals';
import { PolkadotClient } from 'polkadot-api';
import { EMPTY } from 'rxjs';

import { AaveUtils } from '../aave';
import { BalanceClient } from '../client';
import { EvmClient } from '../evm';
import { PoolType } from '../pool';
import { Trade, TradeType } from '../sor';
import { TradeTxBuilder } from './TradeTxBuilder';

describe('TradeTxBuilder', () => {
  const call = (name: string) => jest.fn((args: object) => ({ name, args }));
  const api = {
    tx: {
      Router: {
        buy: call('Router.buy'),
        sell: call('Router.sell'),
        sell_all: call('Router.sell_all'),
      },
    },
  };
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
    {
      pool: PoolType.Stable,
      poolAddress: '',
      poolId: 102,
      assetIn: 5,
      assetOut: 10,
    },
  ];

  const build = (trade: Partial<Trade>, transferable: bigint) => {
    jest
      .spyOn(BalanceClient.prototype, 'getBalance')
      .mockResolvedValue({ transferable } as never);
    return new TradeTxBuilder(client, evm, undefined, aave)
      .setTrade({ swaps, ...trade } as Trade)
      .withBeneficiary('beneficiary')
      .withSlippage(1)
      .build()
      .then((tx) => tx.get());
  };

  it('a buy caps the input at the slippage', async () => {
    const tx = await build(
      { type: TradeType.Buy, amountIn: 1_999n, amountOut: 500n },
      10_000n
    );
    expect(tx).toMatchObject({
      name: 'Router.buy',
      args: { amount_out: 500n, max_amount_in: 2_019n },
    });
  });

  it('a sell floors the output at the slippage', async () => {
    const tx = await build(
      { type: TradeType.Sell, amountIn: 500n, amountOut: 1_999n },
      10_000n
    );
    expect(tx).toMatchObject({
      name: 'Router.sell',
      args: { amount_in: 500n, min_amount_out: 1_979n },
    });
  });

  it('a sell of the whole balance floors the output alike', async () => {
    const tx = await build(
      { type: TradeType.Sell, amountIn: 500n, amountOut: 1_999n },
      500n
    );
    expect(tx).toMatchObject({
      name: 'Router.sell_all',
      args: { min_amount_out: 1_979n },
    });
  });
});
