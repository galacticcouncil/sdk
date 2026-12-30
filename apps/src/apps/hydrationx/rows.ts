import { other, Side, Target, Tx, WalletState } from '@galacticcouncil/sdk-eez';
import { Address } from 'viem';

import { blocked, Call, nextTx } from './calls';
import { Entry } from './log';
import { hydrationx } from './networks';

export const field = (id: string) =>
  document.getElementById(id) as HTMLInputElement;

/** What a card's button would do now. */
export type Look = {
  /** On the button, instead of the row's own */
  text?: string;
  /** Why it cannot be used. An empty string while the chains are being read. */
  why?: string;
  tx?: Tx;
  /** What `tx` calls on the other chain, when it goes straight there */
  target?: Target<Side>;
  typed?: Entry['typed'];
};

/** A card that sends a transaction. */
export type Row = {
  text: string;
  from: () => Side;
  /** Throws what is wrong with its fields. */
  look: (wallet: Address, state: WalletState) => Look;
  /** Reads what `look` needs. */
  read: (wallet: Address, again?: boolean) => Promise<void>;
  go: HTMLButtonElement;
  why: HTMLElement;
  sends: HTMLElement;
};

export const partsOf = (id: string) => ({
  go: document.getElementById(`send-${id}`) as HTMLButtonElement,
  why: document.getElementById(`why-${id}`) as HTMLElement,
  sends: document.getElementById(`sends-${id}`) as HTMLElement,
});

/** A card that calls an address of the other chain. */
export function callRow(
  id: string,
  text: string,
  from: () => Side,
  call: (wallet: Address) => Call
): Row {
  const targets = new Map<string, Target<Side>>();
  const keyOf = (wallet: Address, address: Address) =>
    [from(), wallet, address].join().toLowerCase();
  return {
    ...partsOf(id),
    text,
    from,
    look: (wallet, state) => {
      const asked = call(wallet);
      const { address, fn } = asked;
      const target = targets.get(keyOf(wallet, address));
      if (!target) return { why: '' };
      const why = blocked(state, target, asked);
      if (why) return { why };
      const tx = nextTx(target, asked);
      const typed = fn ? { address, fn } : undefined;
      return tx.local ? { text: 'Create address', tx } : { tx, target, typed };
    },
    read: async (wallet, again) => {
      let address;
      try {
        ({ address } = call(wallet));
      } catch {
        return;
      }
      const key = keyOf(wallet, address);
      if (targets.has(key) && !again) return;
      const route = { from: from(), to: other(from()), address };
      targets.set(key, await hydrationx.getTarget(wallet, route));
    },
  };
}
