import { defineChain } from 'viem';
import { sepolia as evmChain } from 'viem/chains';

import type { EthereumConfig } from './types';

export const sepolia: EthereumConfig = {
  key: 'sepolia',
  evmChain: defineChain({
    ...evmChain,
    // Not a Composer, so what it says about Ethereum is an independent check.
    rpcUrls: {
      default: { http: ['https://ethereum-sepolia-rpc.publicnode.com'] },
    },
  }),
  manager: '0x4Cb384E37d38A4B14ff3D2C294E43f17a8c1A626',
  fee: { tip: 100_000_000n },
};
