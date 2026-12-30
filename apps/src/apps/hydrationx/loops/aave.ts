import { amount, Read, Unit } from '@galacticcouncil/sdk-eez';
import { Address, erc20Abi, parseAbi } from 'viem';

import { WBTC } from '../known';
import { hydrationx } from '../networks';
import source from '../solidity/L2AaveLoop.sol';
import { L2_AAVE_LOOP } from './bytecode';
import { fixed, LOOP_ABI, NOT_OWNER } from './contract';
import { Loop, Position } from './types';

const POOL = '0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951';
const A_WBTC = '0x1804Bf30507dc2EB3bDEbbbdd859991EAeF6EefF';
const DEBT_WBTC = '0xEB016dFd303F19fbDdFb6300eB4AeB2DA7Ceac37';

const wbtc: Unit = ['WBTC', 8, 8];
const usd: Unit = ['$', 8, 2];
const percent: Unit = ['%', 2, 2];
const plain18: Unit = ['', 18, 4];

const POOL_ABI = parseAbi([
  'function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)',
  'function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf)',
  'function repayWithATokens(address asset, uint256 amount, uint256 interestRateMode) returns (uint256 amount)',
  'function withdraw(address asset, uint256 amount, address to) returns (uint256 amount)',
  'function getConfiguration(address asset) view returns (uint256)',
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

const CONTRACT_ABI = parseAbi([
  'function collateral() view returns (uint256)',
  'function debt() view returns (uint256)',
  'function open(uint256 amount, uint256 loops, uint256 ratioBps, uint256 minHealth)',
  'event Position(uint256 collateral, uint256 debt, uint256 health)',
  'error HealthTooLow(uint256 health, uint256 minHealth)',
]);

const l1 = hydrationx.getProvider('l1');
const l2 = hydrationx.getProvider('l2');

const positionOf = (collateral: bigint, debt: bigint): Position | undefined =>
  collateral
    ? {
        collateral,
        debt,
        symbol: '$',
        decimals: 8,
        leverage: Number(collateral) / Number(collateral - debt),
        ltv: Number(debt) / Number(collateral),
      }
    : undefined;

const held = (what: string, token: Address, account: Address): Read => ({
  on: 'l1',
  what,
  read: async (blockNumber) =>
    amount(
      await l1.readContract({
        address: token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account],
        blockNumber,
      }),
      wbtc
    ),
});

const kept = (functionName: 'collateral' | 'debt', address: Address): Read => ({
  on: 'l2',
  what: `L2AaveLoop.${functionName}`,
  read: async (blockNumber) =>
    amount(
      await l2.readContract({
        address,
        abi: CONTRACT_ABI,
        functionName,
        blockNumber,
      }),
      ['$', 8, 8]
    ),
});

export const aave: Loop = {
  id: 'aave',
  title: 'Aave loop',
  market: 'Aave · WBTC',
  about: '1 WBTC on Aave, then up to 4 times: borrow 60%, supply it again.',
  runs: {
    l2: 'One transaction calls L2AaveLoop.open. Its code calls Aave line by line. The last call reads the position, and the same transaction checks its health and stores it.',
    l1: 'The calls run in the batch, from the contract’s own account on Ethereum. That account holds the position.',
  },
  note: 'No flash loan: every round borrows against what the rounds before it supplied.',
  contract: {
    name: 'L2AaveLoop',
    abi: [...LOOP_ABI, ...CONTRACT_ABI],
    code: L2_AAVE_LOOP,
    units: {
      amount: wbtc,
      ratioBps: percent,
      minHealth: plain18,
      collateral: usd,
      debt: usd,
      health: plain18,
    },
  },
  source,
  fields: { Faucet: 'faucet', Aave: 'pool', WBTC: 'wbtc' },
  known: [
    {
      name: 'Aave',
      at: POOL,
      abi: POOL_ABI,
      units: {
        amount: 'token',
        totalCollateralBase: usd,
        totalDebtBase: usd,
        availableBorrowsBase: usd,
        currentLiquidationThreshold: percent,
        ltv: percent,
        healthFactor: plain18,
      },
    },
  ],
  asset: 'WBTC',
  start: 10n ** 8n,
  decimals: 8,
  digits: 3,
  ratioBps: 6_000n,
  limit: 1_300_000_000_000_000_000n,
  calls: (loops) => ({ writes: 3 + 2 * loops, reads: 1 }),
  deploy: { data: L2_AAVE_LOOP },
  is: (address) =>
    l2
      .readContract({
        address,
        abi: CONTRACT_ABI,
        functionName: 'collateral',
      })
      .then(() => true),
  position: async (account) => {
    const [collateral, debt] = await l1.readContract({
      address: POOL,
      abi: POOL_ABI,
      functionName: 'getUserAccountData',
      args: [account],
    });
    return positionOf(collateral, debt);
  },
  stored: ({ collateral, debt }) => positionOf(collateral, debt),
  liquidation: async () => {
    const config = await l1.readContract({
      address: POOL,
      abi: POOL_ABI,
      functionName: 'getConfiguration',
      args: [WBTC],
    });
    return Number((config >> 16n) & 0xffffn) / 10_000;
  },
  errors: {
    NotOwner: NOT_OWNER,
    HealthTooLow: (health, least) =>
      `The loop would end at health ${fixed(health, 18, 3)}, below the limit of ${fixed(least, 18, 3)}.`,
  },
  reads: ({ address, account }) => [
    held('Supplied to Aave', A_WBTC, account),
    held('Owed to Aave', DEBT_WBTC, account),
    kept('collateral', address),
    kept('debt', address),
  ],
};
