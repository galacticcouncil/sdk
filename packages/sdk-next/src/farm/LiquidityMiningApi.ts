import { AccountId, SS58String } from 'polkadot-api';

import Big from 'big.js';

import {
  HYDRATION_SS58_PREFIX,
  RUNTIME_DECIMALS,
} from '@galacticcouncil/common';
import { HydrationQueries } from '@galacticcouncil/descriptors';
import { fixed_from_rational } from '@galacticcouncil/math-liquidity-mining';

import { SYSTEM_ASSET_ID } from '../consts';
import { BalanceClient } from '../client';
import { Balance } from '../types';
import { fmt } from '../utils';

import { LiquidityMiningClient } from './LiquidityMiningClient';
import { MultiCurrencyContainer } from './MultiCurrencyContainer';
import { RewardClaimSimulator } from './RewardClaimSimulator';

import { DEFAULT_ORACLE_PRICE, RELAY_BLOCK_TIME } from './const';
import { Farm, OmnipoolFarm, YieldFarmEntry } from './types';

type OmnipoolActiveYieldFarm =
  HydrationQueries['OmnipoolWarehouseLM']['ActiveYieldFarm'];
type IsolatedActiveYieldFarm =
  HydrationQueries['XYKWarehouseLM']['ActiveYieldFarm'];
type ActiveYieldFarmEntry =
  | { keyArgs: OmnipoolActiveYieldFarm['KeyArgsOut']; value: number }
  | { keyArgs: IsolatedActiveYieldFarm['KeyArgsOut']; value: number };

type FarmIds = Pick<YieldFarmEntry, 'global_farm_id' | 'yield_farm_id'>;

const secondsInYear = Big(365.2425).times(24).times(60).times(60);

export class LiquidityMiningApi {
  private readonly balance: BalanceClient;
  private readonly client: LiquidityMiningClient;

  constructor(client: LiquidityMiningClient, balanceClient: BalanceClient) {
    this.client = client;
    this.balance = balanceClient;
  }

  async getOraclePrice(
    rewardCurrency: number,
    incentivizedAsset: number
  ): Promise<bigint | undefined> {
    const orderedAssets = [rewardCurrency, incentivizedAsset].sort(
      (a, b) => a - b
    ) as [number, number];

    if (rewardCurrency === incentivizedAsset) return DEFAULT_ORACLE_PRICE;

    const res = await this.client.getOraclePrice(orderedAssets);

    if (res) {
      const { n, d } = res[0].price;

      let oraclePrice;
      if (rewardCurrency < incentivizedAsset) {
        oraclePrice = fixed_from_rational(n.toString(), d.toString());
      } else {
        oraclePrice = fixed_from_rational(d.toString(), n.toString());
      }

      return BigInt(oraclePrice);
    }

    return undefined;
  }

  private getFarmAddress = (
    globalFarmId: number,
    isXyk?: boolean
  ): SS58String => {
    const TYPE_ID = Buffer.from('modl', 'utf-8');
    const PALLET_ID = Buffer.from(
      isXyk ? '78796b4c4d704944' : '4f6d6e6957684c4d',
      'hex'
    );

    const FARM_ID = Buffer.from([globalFarmId]);
    const full = Buffer.concat([TYPE_ID, PALLET_ID, FARM_ID]);
    const padded = Buffer.concat([full, Buffer.alloc(32 - full.length)]);

    const nameHex = '0x' + padded.toString('hex');

    return AccountId(HYDRATION_SS58_PREFIX).dec(nameHex);
  };

  private getGlobalRewardPerPeriod(
    totalSharesZ: bigint,
    yieldPerPeriod: bigint,
    maxRewardPerPeriod: bigint,
    priceAdjustemnt: string
  ) {
    const globalRewardPerPeriod = Big(priceAdjustemnt)
      .times(totalSharesZ.toString())
      .times(yieldPerPeriod.toString())
      .div(Math.pow(10, RUNTIME_DECIMALS));

    return globalRewardPerPeriod.gte(maxRewardPerPeriod.toString())
      ? maxRewardPerPeriod.toString()
      : globalRewardPerPeriod.toString();
  }

  private getPoolYieldPerPeriod(
    globalRewardPerPeriod: string,
    multiplier: string,
    totalSharesZ: bigint,
    priceAdjustment: string
  ) {
    const numerator = Big(globalRewardPerPeriod.toString()).times(multiplier);
    const denominator = Big(totalSharesZ.toString()).times(priceAdjustment);

    return numerator.div(denominator.toString()).toString();
  }

  private farmData(
    farm: OmnipoolFarm,
    relayBlockNumber: number,
    isXyk?: boolean
  ): Farm {
    const { yieldFarm, globalFarm, priceAdjustment, balance, id } = farm;
    const { multiplier, loyalty_curve: loyaltyCurve } = yieldFarm;
    const {
      blocks_per_period,
      yield_per_period,
      total_shares_z,
      max_reward_per_period,
      pending_rewards,
      accumulated_paid_rewards,
      planned_yielding_periods,
      updated_at,
      incentivized_asset: incentivizedAsset,
      reward_currency: rewardCurrency,
      price_adjustment,
      min_deposit,
    } = globalFarm;

    const priceAdjustmentShifted = fmt.shiftNeg(
      priceAdjustment ?? price_adjustment,
      RUNTIME_DECIMALS
    );
    const multiplierShifted = fmt.shiftNeg(multiplier, RUNTIME_DECIMALS);
    const loyaltyFactorShifted = fmt.shiftNeg(
      loyaltyCurve?.initial_reward_percentage ?? 0,
      RUNTIME_DECIMALS
    );

    const periodsPerYear = secondsInYear
      .div(Big(RELAY_BLOCK_TIME).div(1000).times(blocks_per_period))
      .toString();

    let apr: string;

    if (total_shares_z <= 0) {
      apr = Big(multiplierShifted)
        .times(yield_per_period.toString())
        .times(periodsPerYear)
        .div(Math.pow(10, RUNTIME_DECIMALS))
        .toString();
    } else {
      const globalRewardPerPeriod = this.getGlobalRewardPerPeriod(
        total_shares_z,
        yield_per_period,
        max_reward_per_period,
        priceAdjustmentShifted
      );

      const poolYieldPerPeriod = this.getPoolYieldPerPeriod(
        globalRewardPerPeriod,
        multiplierShifted,
        total_shares_z,
        priceAdjustmentShifted
      );

      apr = Big(poolYieldPerPeriod).times(periodsPerYear).toString();
    }

    const distributedRewards = pending_rewards + accumulated_paid_rewards;
    const maxRewards = max_reward_per_period * BigInt(planned_yielding_periods);
    const potMaxRewards = balance.transferable + distributedRewards;
    const leftToDistribute = potMaxRewards - distributedRewards;

    const periodsLeft = Big(leftToDistribute.toString()).div(
      max_reward_per_period.toString()
    );

    const currentPeriod = Big(relayBlockNumber)
      .div(blocks_per_period.toString())
      .toString();

    const estimatedEndPeriod = (
      total_shares_z >= 0
        ? periodsLeft.plus(updated_at)
        : periodsLeft.plus(currentPeriod)
    ).toString();

    const estimatedEndBlock = Big(estimatedEndPeriod)
      .times(blocks_per_period)
      .toString();

    const fullness = Big(total_shares_z.toString())
      .div(
        Big(max_reward_per_period.toString()).div(yield_per_period.toString())
      )
      .div(Math.pow(10, RUNTIME_DECIMALS))
      .times(100)
      .times(priceAdjustmentShifted)
      .toFixed(2);

    const isDistributed = Big(distributedRewards.toString())
      .div(potMaxRewards.toString())
      .gte(0.999);

    apr = isDistributed
      ? '0'
      : Big(apr)
          .div(isXyk ? 2 : 1)
          .times(100)
          .toString();

    const minApr = loyaltyFactorShifted
      ? Big(apr).times(loyaltyFactorShifted).toString()
      : undefined;

    return {
      apr,
      minApr,
      isDistributed,
      estimatedEndPeriod,
      estimatedEndBlock,
      maxRewards,
      incentivizedAsset,
      rewardCurrency,
      loyaltyCurve,
      currentPeriod,
      potMaxRewards,
      fullness,
      yieldFarmId: yieldFarm.id,
      globalFarmId: globalFarm.id,
      poolId: id,
      distributedRewards,
      plannedYieldingPeriods: planned_yielding_periods,
      minDeposit: min_deposit,
      blocksPerPeriod: blocks_per_period,
    };
  }

  /**
   * Map an active yield farm entry to its farm ids.
   *
   * @param entry - `ActiveYieldFarm` entry keyed by (pool, global farm)
   */
  private toFarmIds({ keyArgs, value }: ActiveYieldFarmEntry): FarmIds {
    return { global_farm_id: keyArgs[1], yield_farm_id: value };
  }

  /**
   * Group active yield farm entries by pool.
   *
   * @param entries - `ActiveYieldFarm` entries keyed by (pool, global farm)
   */
  private groupByPool(entries: ActiveYieldFarmEntry[]) {
    const pools = new Map<string, FarmIds[]>();
    for (const entry of entries) {
      const poolId = entry.keyArgs[0] + '';
      const farms = pools.get(poolId) ?? [];
      farms.push(this.toFarmIds(entry));
      pools.set(poolId, farms);
    }
    return pools;
  }

  /**
   * Read a global farm and its yield farm in parallel.
   *
   * @param poolId - omnipool asset id or isolated pool address
   * @param ids - global and yield farm ids
   * @param isXyk - isolated (XYK) pool farms
   */
  private getFarmPair(
    poolId: string,
    { global_farm_id: globalFarmId, yield_farm_id: yieldFarmId }: FarmIds,
    isXyk: boolean
  ) {
    return Promise.all([
      isXyk
        ? this.client.getIsolatedGlobalFarm(globalFarmId)
        : this.client.getOmnipoolGlobalFarm(globalFarmId),
      isXyk
        ? this.client.getIsolatedYieldFarm(poolId, globalFarmId, yieldFarmId)
        : this.client.getOmnipoolYieldFarm(
            Number(poolId),
            globalFarmId,
            yieldFarmId
          ),
    ]);
  }

  /**
   * Load and derive one pool's farms.
   *
   * - Farms load in parallel
   * - Reads within a farm run in parallel where independent
   * - Returns `[]` when the relay block number is unavailable
   * - Leaves out farms whose global or yield farm is missing
   *
   * @param poolId - omnipool asset id or isolated pool address
   * @param farms - the pool's active (global farm, yield farm) pairs
   * @param relayBlockNumber - relay parent block the figures are derived at
   * @param isXyk - isolated (XYK) pool farms
   */
  private async loadFarms(
    poolId: string,
    farms: FarmIds[],
    relayBlockNumber: number | undefined,
    isXyk: boolean
  ): Promise<Farm[]> {
    if (!relayBlockNumber) return [];

    const loaded = await Promise.all(
      farms.map(async (ids) => {
        const [globalFarm, yieldFarm] = await this.getFarmPair(
          poolId,
          ids,
          isXyk
        );

        if (!globalFarm || !yieldFarm) return undefined;

        const rewardCurrency = globalFarm.reward_currency;
        const farmAddress = this.getFarmAddress(ids.global_farm_id, isXyk);

        const [priceAdjustment, balance] = await Promise.all([
          this.getOraclePrice(rewardCurrency, globalFarm.incentivized_asset),
          this.balance.getBalance(farmAddress, rewardCurrency),
        ]);

        return this.farmData(
          { id: poolId, globalFarm, yieldFarm, priceAdjustment, balance },
          relayBlockNumber,
          isXyk
        );
      })
    );
    return loaded.filter((farm): farm is Farm => !!farm);
  }

  /**
   * Load every pool's farms from one set of active entries.
   *
   * @param entries - all `ActiveYieldFarm` entries of one pallet
   * @param isXyk - isolated (XYK) pool farms
   */
  private async loadAllFarms(
    entries: Promise<ActiveYieldFarmEntry[]>,
    isXyk: boolean
  ) {
    const [pools, relayBlockNumber] = await Promise.all([
      entries.then((e) => this.groupByPool(e)),
      this.client.getRelayBlockNumber(),
    ]);

    const farmEntries = await Promise.all(
      [...pools].map(
        async ([poolId, farms]) =>
          [
            poolId,
            await this.loadFarms(poolId, farms, relayBlockNumber, isXyk),
          ] as [string, Farm[]]
      )
    );

    return Object.fromEntries(farmEntries);
  }

  /**
   * Load one pool's farms from its active entries.
   *
   * - Entries are scoped to the pool and need no grouping
   *
   * @param poolId - omnipool asset id or isolated pool address
   * @param entries - the pool's `ActiveYieldFarm` entries
   * @param isXyk - isolated (XYK) pool farms
   */
  private async loadPoolFarms(
    poolId: string,
    entries: Promise<ActiveYieldFarmEntry[]>,
    isXyk: boolean
  ) {
    const [farms, relayBlockNumber] = await Promise.all([
      entries.then((e) => e.map((entry) => this.toFarmIds(entry))),
      this.client.getRelayBlockNumber(),
    ]);
    return this.loadFarms(poolId, farms, relayBlockNumber, isXyk);
  }

  async getAllOmnipoolFarms() {
    return this.loadAllFarms(this.client.getAllOmnipooFarms(), false);
  }

  async getOmnipoolFarms(id: string) {
    return this.loadPoolFarms(
      id,
      this.client.getOmnipooFarms(Number(id)),
      false
    );
  }

  async getAllIsolatedFarms() {
    return this.loadAllFarms(this.client.getAllIsolatedFarms(), true);
  }

  async getIsolatedFarms(id: string) {
    return this.loadPoolFarms(id, this.client.getIsolatedFarms(id), true);
  }

  async getDepositReward(
    poolId: string,
    farmEntry: YieldFarmEntry,
    isXyk: boolean,
    relayChainBlockNumber: number
  ) {
    const [globalFarm, yieldFarm] = await this.getFarmPair(
      poolId,
      farmEntry,
      isXyk
    );

    if (!globalFarm || !yieldFarm) return undefined;

    const rewardCurrency = globalFarm.reward_currency;
    const incentivizedAsset = globalFarm.incentivized_asset;

    const accountAddresses: Array<[address: string, assetId: number]> = [
      [this.getFarmAddress(0, isXyk), globalFarm.reward_currency],
      [this.getFarmAddress(globalFarm.id, isXyk), globalFarm.reward_currency],
    ];

    const [balances, oracles, meta] = await Promise.all([
      this.getAccountAssetBalances(accountAddresses),
      this.getOraclePrice(rewardCurrency, incentivizedAsset),
      this.client.getAsset(rewardCurrency),
    ]);

    const multiCurrency = new MultiCurrencyContainer(
      accountAddresses,
      balances
    );

    const simulator = new RewardClaimSimulator(
      (sub) => this.getFarmAddress(sub),
      async (id) =>
        id === rewardCurrency ? meta : await this.client.getAsset(id),
      multiCurrency
    );

    const reward = await simulator.claimRewards(
      globalFarm,
      yieldFarm,
      farmEntry,
      relayChainBlockNumber,
      oracles ?? globalFarm.price_adjustment
    );

    if (!reward || !meta) {
      return undefined;
    }

    if (reward.reward <= meta.existential_deposit) {
      return undefined;
    }

    return reward;
  }

  async getAccountAssetBalances(
    pairs: Array<[address: string, assetId: number]>
  ) {
    const [tokens, natives] = await Promise.all([
      Promise.all(
        pairs
          .filter(([_, assetId]) => assetId !== SYSTEM_ASSET_ID)
          .map(([account, assetId]) =>
            this.balance.getTokenBalance(account, assetId)
          )
      ),
      Promise.all(
        pairs
          .filter(([_, assetId]) => assetId === SYSTEM_ASSET_ID)
          .map(([account]) => this.balance.getSystemBalance(account))
      ),
    ]);

    const values: Array<Balance> = [];
    for (
      let tokenIdx = 0, nativeIdx = 0;
      tokenIdx + nativeIdx < pairs.length;
    ) {
      const idx = tokenIdx + nativeIdx;
      const [, assetId] = pairs[idx];

      if (assetId === SYSTEM_ASSET_ID) {
        values.push(natives[nativeIdx]);

        nativeIdx += 1;
      } else {
        values.push(tokens[tokenIdx]);

        tokenIdx += 1;
      }
    }

    return values;
  }
}
