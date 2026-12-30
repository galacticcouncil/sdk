import { amount, Unit } from '@galacticcouncil/sdk-eez';
import {
  Address,
  encodeAbiParameters,
  encodeDeployData,
  encodeFunctionData,
  isAddressEqual,
  keccak256,
  parseAbi,
  parseAbiParameters,
} from 'viem';

import { TOKEN_ABI, USDC } from '../known';
import { hydrationx } from '../networks';
import source from '../solidity/L2PrimeLoop.sol';
import { L2_PRIME_LOOP } from './bytecode';
import { fixed, LOOP_ABI, NOT_OWNER } from './contract';
import { Loop, Position } from './types';

const MORPHO = '0xd011EE229E7459ba1ddd22631eF7bF528d424A14';
/** Our stand-in for PRIME: a vault token over test USDC, and its own price oracle. */
const PRIME = '0x1f0971aa950bE7e12B76d8607b812d8F1fCd889b';
const IRM = '0x8C5dDCD3F601c91D1BF51c8ec26066010ACAbA7c';
const LLTV = 860_000_000_000_000_000n;

/** Of our market on Morpho: the hash of its parameters. */
const MARKET_ID = keccak256(
  encodeAbiParameters(
    parseAbiParameters('address, address, address, address, uint256'),
    [USDC, PRIME, PRIME, IRM, LLTV]
  )
);

const usdc: Unit = ['USDC', 6, 6];
const tprime: Unit = ['tPRIME', 6, 6];
const percent: Unit = ['%', 2, 2];
const plain18: Unit = ['', 18, 4];

const PRIME_ABI = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function deposit(uint256 assets, address receiver) returns (uint256 shares)',
  'function redeem(uint256 shares, address receiver, address owner) returns (uint256 assets)',
  'function price() view returns (uint256 price)',
]);

const MORPHO_ABI = parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'function createMarket(MarketParams marketParams)',
  'function supply(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256 assetsSupplied, uint256 sharesSupplied)',
  'function borrow(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256 assetsBorrowed, uint256 sharesBorrowed)',
  'function repay(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256 assetsRepaid, uint256 sharesRepaid)',
  'function supplyCollateral(MarketParams marketParams, uint256 assets, address onBehalf, bytes data)',
  'function withdrawCollateral(MarketParams marketParams, uint256 assets, address onBehalf, address receiver)',
  'function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)',
]);

const CONTRACT_ABI = parseAbi([
  'constructor(address prime)',
  'function PRIME() view returns (address)',
  'function marketId() view returns (bytes32)',
  'function setup(bool newMarket)',
  'function open(uint256 amount, uint256 loops, uint256 ratioBps, uint256 maxLtv)',
  'event Position(uint256 collateral, uint256 borrowShares, uint256 debt, uint256 price, uint256 ltv)',
  'error AlreadyOpen()',
  'error LtvTooHigh(uint256 ltv, uint256 maxLtv)',
]);

const l1 = hydrationx.getProvider('l1');
const l2 = hydrationx.getProvider('l2');

function positionOf(
  collateral: bigint,
  debt: bigint,
  price: bigint
): Position | undefined {
  if (!collateral) return undefined;
  const value = (collateral * price) / 10n ** 36n;
  return {
    collateral: value,
    debt,
    symbol: 'USDC',
    decimals: 6,
    leverage: Number(value) / Number(value - debt),
    ltv: Number(debt) / Number(value),
  };
}

/** What the market has lent, and what an account has there. */
async function morpho(account: Address, blockNumber?: bigint) {
  const market = { address: MORPHO, abi: MORPHO_ABI, blockNumber } as const;
  const [[, shares, collateral], [lent, , borrowed, borrowShares]] =
    await Promise.all([
      l1.readContract({
        ...market,
        functionName: 'position',
        args: [MARKET_ID, account],
      }),
      l1.readContract({
        ...market,
        functionName: 'market',
        args: [MARKET_ID],
      }),
    ]);
  // Morpho's own rounding: up, with 1 virtual asset and 1e6 virtual shares.
  const total = borrowShares + 1_000_000n;
  const debt = (shares * (borrowed + 1n) + total - 1n) / total;
  return { lent, collateral, debt };
}

export const prime: Loop = {
  id: 'prime',
  title: 'PRIME loop',
  market: 'Morpho · PRIME',
  about:
    '2,000 USDC into tPRIME on Morpho, then up to 4 times: borrow 70%, buy more.',
  runs: {
    l2: 'One transaction calls L2PrimeLoop.open. The number of tPRIME each purchase returns on Ethereum is the amount the next line supplies.',
    l1: 'The calls run in the batch, from the contract’s own account on Ethereum. That account holds the position.',
  },
  note: 'tPRIME is our stand-in for PRIME: a vault token over test USDC. The market on Morpho is ours too. It adds interest only when somebody uses it, so the debt shown can be a little low.',
  contract: {
    name: 'L2PrimeLoop',
    abi: [...LOOP_ABI, ...CONTRACT_ABI],
    code: L2_PRIME_LOOP,
    units: {
      amount: usdc,
      ratioBps: percent,
      maxLtv: plain18,
      collateral: tprime,
      debt: usdc,
      price: ['', 36, 6],
      ltv: plain18,
    },
  },
  source,
  fields: {
    Faucet: 'faucet',
    USDC: 'usdc',
    tPRIME: 'prime',
    Morpho: 'morpho',
  },
  known: [
    {
      name: 'tPRIME',
      at: PRIME,
      abi: PRIME_ABI,
      units: {
        amount: tprime,
        shares: tprime,
        assets: usdc,
        price: ['', 36, 6],
      },
    },
    {
      name: 'Morpho',
      at: MORPHO,
      abi: MORPHO_ABI,
      units: {
        'supplyCollateral.assets': tprime,
        'withdrawCollateral.assets': tprime,
        assets: usdc,
        assetsSupplied: usdc,
        assetsBorrowed: usdc,
        assetsRepaid: usdc,
        totalSupplyAssets: usdc,
        totalBorrowAssets: usdc,
        collateral: tprime,
        lltv: plain18,
      },
    },
  ],
  asset: 'USDC',
  start: 2_000n * 10n ** 6n,
  decimals: 6,
  digits: 0,
  ratioBps: 7_000n,
  limit: 650_000_000_000_000_000n,
  calls: (loops) => ({ writes: 3 + 3 * loops, reads: 3 }),
  deploy: {
    data: encodeDeployData({
      abi: CONTRACT_ABI,
      bytecode: L2_PRIME_LOOP,
      args: [PRIME],
    }),
  },
  // One made for other tPRIME code would trade a token that is not known here.
  is: (address) =>
    l2
      .readContract({ address, abi: CONTRACT_ABI, functionName: 'PRIME' })
      .then((token) => isAddressEqual(token, PRIME)),
  setup: {
    label: 'Set up the market',
    hint: 'Lends 9,000 test USDC to the tPRIME market on Morpho, so that there is something to borrow.',
    // The market itself exists already, for everyone.
    data: encodeFunctionData({
      abi: CONTRACT_ABI,
      functionName: 'setup',
      args: [false],
    }),
    // `setup` is what gives Morpho this account's approval.
    done: async (account) =>
      (await l1.readContract({
        address: USDC,
        abi: TOKEN_ABI,
        functionName: 'allowance',
        args: [account, MORPHO],
      })) > 0n,
  },
  position: async (account) => {
    const { collateral, debt } = await morpho(account);
    if (!collateral) return undefined;
    const price = await l1.readContract({
      address: PRIME,
      abi: PRIME_ABI,
      functionName: 'price',
    });
    return positionOf(collateral, debt, price);
  },
  stored: ({ collateral, debt, price }) => positionOf(collateral, debt, price),
  liquidation: async () => Number(LLTV) / 1e18,
  errors: {
    NotOwner: NOT_OWNER,
    AlreadyOpen: () => 'A position is already open. Close it first.',
    LtvTooHigh: (ltv, most) =>
      `The loop would end at a loan to value of ${fixed(ltv, 16, 1)}%, above the limit of ${fixed(most, 16, 1)}%.`,
  },
  reads: ({ account }) => [
    {
      on: 'l1',
      what: 'Lent to the Morpho market',
      read: async (block) =>
        amount((await morpho(account, block)).lent, ['USDC', 6, 2]),
    },
    {
      on: 'l1',
      what: 'Collateral on Morpho',
      read: async (block) =>
        amount((await morpho(account, block)).collateral, tprime),
    },
    {
      on: 'l1',
      what: 'Owed to Morpho',
      read: async (block) => amount((await morpho(account, block)).debt, usdc),
    },
  ],
};
