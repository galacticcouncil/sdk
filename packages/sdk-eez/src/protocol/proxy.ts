import type { Address } from 'viem';

import type { ChainAddress, EezContext } from '../types';
import { PROXY_ABI } from './abi';

/** The account that stands on chain `on` for an address of another chain. */
export const proxyAddress = <Key extends string>(
  { chain, client }: EezContext<Key>,
  on: Key,
  of: ChainAddress<Key>
) =>
  client[on].readContract({
    address: chain[on].manager,
    abi: PROXY_ABI,
    functionName: 'computeCrossChainProxyAddress',
    args: [of.address, chain[of.on].rollupId],
  });

/** What a proxy stands for. Undefined for anything else, and for an address of a chain outside the network. */
export function targetOf<Key extends string>(
  { chain, client, proxies }: EezContext<Key>,
  on: Key,
  proxy: Address
) {
  const key = `${on}:${proxy}`;
  let target = proxies.get(key);
  if (!target) {
    target = client[on]
      .readContract({
        address: chain[on].manager,
        abi: PROXY_ABI,
        functionName: 'authorizedProxies',
        args: [proxy],
      })
      .then(([isProxy, address, rollupId]) => {
        // It can still be created there.
        if (!isProxy) proxies.delete(key);
        const there = Object.values<EezContext<Key>['chain'][Key]>(chain).find(
          (c) => c.rollupId === rollupId
        );
        return isProxy && there ? { on: there.key, address } : undefined;
      });
    target.catch(() => proxies.delete(key));
    proxies.set(key, target);
  }
  return target;
}
