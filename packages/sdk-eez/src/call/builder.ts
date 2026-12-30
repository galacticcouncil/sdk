import { encodeFunctionData } from 'viem';

import { PROXY_ABI } from '../protocol/abi';
import type { EezNetwork, Tx } from '../types';
import { chainOf } from '../utils';
import type { Route, Target } from './types';

/** Creates the address on `from` that stands for `address` on `to`. Needed once, whoever sends it. */
export const createProxyTx = (
  network: EezNetwork,
  { from, to, address }: Route
): Tx => ({
  to: chainOf(network, from).manager,
  data: encodeFunctionData({
    abi: PROXY_ABI,
    functionName: 'getOrCreateCrossChainProxy',
    args: [address, chainOf(network, to).rollupId],
  }),
  local: true,
});

/**
 * Calls an address of another chain. Without calldata it sends ETH there.
 *
 * - Throws while the target's proxy is missing, and for a contract that is on
 *   the wrong chain, as the ETH would be lost
 * - Throws for calldata to anything but a contract, which would ignore it and
 *   keep the ETH
 */
export function callTx(
  { proxy, created, contract, misplaced }: Target,
  call: Pick<Tx, 'data' | 'value'>
): Tx {
  if (!created) throw new Error("The target's proxy is not created.");
  if (misplaced || (call.data && !contract))
    throw new Error('The target is not a contract on that chain.');
  return { to: proxy, ...call };
}
