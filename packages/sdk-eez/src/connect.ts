import { type Chain, createPublicClient, http, type PublicClient } from 'viem';

/** Calls made together go out as one request: the L2 refuses bursts from one address. */
export const connect = (chain: Chain): PublicClient =>
  createPublicClient({
    chain: chain,
    transport: http(undefined, {
      batch: true,
      timeout: 30_000,
      retryCount: 3,
    }),
  });
