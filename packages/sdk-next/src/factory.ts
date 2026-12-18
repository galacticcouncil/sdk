import { PolkadotClient } from 'polkadot-api';

import { BlockAt } from './api';
import { AaveUtils } from './aave';
import { AssetClient, BalanceClient, ChainParams } from './client';
import { EvmClient } from './evm';
import { LiquidityMiningApi, LiquidityMiningClient } from './farm';
import { IceApi, IceClient } from './ice';
import { PoolContextProvider } from './pool';
import { TradeRouter, TradeScheduler } from './sor';
import { StakingApi, StakingClient } from './staking';

import { TxBuilderFactory } from './tx';

export type SdkOptions = {
  at?: BlockAt;
};

export type SdkCtx = {
  api: {
    aave: AaveUtils;
    router: TradeRouter;
    scheduler: TradeScheduler;
    staking: StakingApi;
    farm: LiquidityMiningApi;
    ice: IceApi;
  };
  client: {
    asset: AssetClient;
    balance: BalanceClient;
    evm: EvmClient;
    params: ChainParams;
  };
  ctx: {
    pool: PoolContextProvider;
  };
  tx: TxBuilderFactory;
  destroy: () => void;
};

export async function createSdkContext(
  client: PolkadotClient,
  options?: SdkOptions
): Promise<SdkCtx> {
  const { at } = options ?? {};

  const params = new ChainParams(client);
  const evm = new EvmClient(client, at);

  const minimalPeriod = await params.getMinimalPeriod();

  // Initialize pool context
  const poolCtx = new PoolContextProvider(client, evm, at)
    .withAave()
    .withOmnipool()
    .withStableswap()
    .withXyk()
    .withV3();

  // Initialize clients
  const balance = new BalanceClient(client, at);
  const stakingClient = new StakingClient(client);
  const farmClient = new LiquidityMiningClient(client);
  const iceClient = new IceClient(client, at);

  // Initialize APIs
  const aave = new AaveUtils(evm, balance.erc20);
  const router = new TradeRouter(poolCtx);
  const scheduler = new TradeScheduler(poolCtx, {
    minimalPeriod: minimalPeriod,
  });

  const staking = new StakingApi(stakingClient, balance);
  const farm = new LiquidityMiningApi(farmClient, balance);
  const ice = new IceApi(iceClient);

  return {
    api: {
      aave,
      router,
      scheduler,
      staking,
      farm,
      ice,
    },
    client: {
      asset: new AssetClient(client),
      balance: balance,
      evm: evm,
      params: params,
    },
    ctx: {
      pool: poolCtx,
    },
    tx: new TxBuilderFactory(client, evm, at, aave),
    destroy: () => {
      poolCtx.destroy();
    },
  } as SdkCtx;
}
