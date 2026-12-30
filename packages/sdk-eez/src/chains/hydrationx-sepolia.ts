import { defineChain } from 'viem';

import { sepolia } from './sepolia';
import type { RollupConfig } from './types';

/** HydrationX testnet on Sepolia. */
export const hydrationxSepolia: RollupConfig = {
  key: 'hydrationx-sepolia',
  evmChain: defineChain({
    id: 426942,
    name: 'HydrationX testnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: {
      default: { http: ['https://testnet-rpc.x.hydration.cloud'] },
    },
    blockExplorers: {
      default: {
        name: 'Blockscout',
        url: 'https://testnet-explorer.x.hydration.cloud',
      },
    },
    testnet: true,
  }),
  rollupId: 1n,
  manager: '0x4B2760F84B83d6b3829E30A7573B0172B6d6402C',
  // Hydration's counter.
  precompiles: ['0x0000000000000000000000000000000000000800'],
  fee: { tip: 30_000_000n, max: 100_000_000n },
  l1: sepolia,
  composer: {
    l1: 'https://testnet-rpc-l1.x.hydration.cloud',
    l2: 'https://testnet-rpc.x.hydration.cloud',
  },
};
