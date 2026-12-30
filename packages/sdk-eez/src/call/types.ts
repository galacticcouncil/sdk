import type { Address } from 'viem';

/** From one chain to an address of another. */
export type Route<Key extends string = string> = {
  /** The chain the call is sent on */
  from: Key;
  /** The chain it runs on */
  to: Key;
  address: Address;
};

/** What stands between a wallet and an address of another chain. */
export type Target<Key extends string = string> = Route<Key> & {
  /** Stands for it on the wallet's chain. A call to it runs at `address`. */
  proxy: Address;
  /** Before this, ETH sent to `proxy` is lost */
  created: boolean;
  /** Anything but a contract ignores calldata, and keeps ETH */
  contract: boolean;
  /** Part of the chain itself: ETH that a call brings stays there for good */
  precompile: boolean;
  /** Not a contract of its own: whoever has the key to it there gets the ETH */
  keyed: boolean;
  /** A contract on the wallet's chain, and nothing on the other: nobody has a key to it there, so ETH is lost */
  misplaced: boolean;
  /** Who it sees as the caller: what stands for the wallet on its own chain */
  caller: Address;
};
