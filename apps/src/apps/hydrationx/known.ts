import { Known, Names, Unit } from '@galacticcouncil/sdk-eez';
import { parseAbi } from 'viem';

export const FAUCET = '0xC959483DBa39aa9E78757139af0e9a2EDEb3f42D';
export const WBTC = '0x29f2D40B0605204364af54EC677bD022dA425d03';
export const USDC = '0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8';

export const TOKEN_ABI = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
]);

const token = (at: Known['at'], unit: Unit): Known => ({
  name: unit[0],
  at,
  abi: TOKEN_ABI,
  units: { amount: unit, value: unit },
});

/** Contracts the console can name and decode, besides the ones of the loops. A new one is one more row. */
export const KNOWN: Names = [
  {
    name: 'Faucet',
    at: FAUCET,
    abi: parseAbi([
      'function mint(address token, address to, uint256 amount) returns (uint256 amount)',
    ]),
    units: { amount: 'token' },
  },
  token(WBTC, ['WBTC', 8, 8]),
  token(USDC, ['USDC', 6, 6]),
];
