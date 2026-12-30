import type { Address, Chain, PublicClient, WalletClient } from 'viem';

import { loadTarget, type Route, type Target } from './call';
import { connect } from './connect';
import { type Names, namesFor } from './decode';
import { proxyAddress } from './protocol';
import { type Estimate, estimate, frontChain, isFront } from './submit';
import type {
  ChainAddress,
  EezChain,
  EezContext,
  EezNetwork,
  Tx,
} from './types';

/**
 * What every EEZ client does, whichever chains it is for.
 *
 * - Reads each chain, and what stands on one for an address of another
 * - Estimates transactions. Their builders are plain functions, and signing is
 *   left to the caller's wallet
 */
export class EezClient<Key extends string = string> {
  readonly network: EezNetwork<Key>;
  /** The chains of the network, by key */
  readonly chain: Record<Key, EezChain<Key>>;
  protected readonly eez: EezContext<Key>;

  constructor(network: EezNetwork<Key>) {
    const byKey = <T>(of: (chain: (typeof network.chains)[0]) => T) =>
      Object.fromEntries(
        network.chains.map((chain) => [chain.key, of(chain)])
      ) as Record<Key, T>;
    this.network = network;
    this.chain = byKey((chain) => chain);
    this.eez = {
      chain: this.chain,
      client: byKey((chain) => connect(chain.evmChain)),
      proxies: new Map(),
    };
  }

  /** Client that reads a chain. */
  getProvider(on: Key): PublicClient {
    return this.eez.client[on];
  }

  /** The account that stands on chain `on` for an address of another chain. */
  getProxyAddress(on: Key, of: ChainAddress<Key>): Promise<Address> {
    return proxyAddress(this.eez, on, of);
  }

  /** What stands between a wallet and an address of another chain. Read it before `callTx`. */
  getTarget(wallet: Address, route: Route<Key>): Promise<Target<Key>> {
    return loadTarget(this.eez, wallet, route);
  }

  /** Names to decode a wallet's transactions with. Add rows for the contracts they call. */
  getNames(wallet?: Address): Names {
    return namesFor(this.network, wallet);
  }

  /**
   * Gas limit and fees to send a transaction with.
   *
   * - The Composer runs it on every chain it reaches to answer, which costs nothing
   * - Throws `RevertedError` when the call would fail
   *
   * @param on - the chain it is sent on
   */
  estimate(on: Key, wallet: Address, tx: Tx): Promise<Estimate> {
    return estimate(this.eez.chain[on], this.eez.client[on], wallet, tx);
  }

  /** A chain as a wallet should know it: reached through the Composer. */
  getWalletChain(on: Key): Chain {
    return frontChain(this.eez.chain[on]);
  }

  /** Whether a wallet reaches a chain through the Composer. Check it before a crossing transaction is sent on Ethereum. */
  isFront(on: Key, wallet: WalletClient): Promise<boolean> {
    return isFront(this.network, this.eez.chain[on], wallet);
  }
}
