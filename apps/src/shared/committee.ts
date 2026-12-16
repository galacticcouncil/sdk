import { CallType } from '@galacticcouncil/xc-core';
import { SubstrateCall } from '@galacticcouncil/xc-sdk';

import { AccountId } from 'polkadot-api';
import { toHex } from '@polkadot-api/utils';

import { sendEvm, signSubstrate, SignEvents } from '../signers';
import {
  DISPATCH,
  DISPATCH_GAS,
  hydration,
  wrap,
} from '../apps/dispatch/dispatch';
import { openWalletPicker } from './shell';
import { addressValue, avatar, badge, button, el, line, row } from './ui';
import { networkName, shortAddress, wallet } from './wallet';

/** A connected wallet account, as a committee seat would sign. */
export type Seat = {
  /** Signs through the dispatch precompile */
  evm: boolean;
  /** Address the wallet holds */
  address: string;
  /** Account it acts as on chain */
  account: string;
  /** Session revision the seat was read at */
  revision: number;
};

export const pubkey = (address: string) => toHex(AccountId().enc(address));

/** Whether `address` holds one of `seats` - matched on public keys. */
export function isSeat(state: { seats: string[] }, address: string): boolean {
  try {
    return state.seats.includes(pubkey(address));
  } catch {
    // Not a substrate address, e.g. an ethereum account in the extension.
    return false;
  }
}

/** The seat is whatever the header session selected. */
export function seatFromSession(): Seat | undefined {
  const s = wallet.snapshot();
  if (s.status !== 'connected' || !s.address) return undefined;
  return {
    evm: s.kind === 'evm',
    address: s.address,
    account: s.kind === 'evm' ? s.account! : s.address,
    revision: s.revision,
  };
}

/** Whether the session moved on from `seat` - another account or wallet. */
export const seatChanged = (seat: Seat | undefined, next: Seat | undefined) =>
  next?.address !== seat?.address || next?.revision !== seat?.revision;

/**
 * Throws unless the session still holds `seat`.
 *
 * - Run after a review closes, before anything is signed
 */
export function assertSession(seat: Seat) {
  const now = wallet.snapshot();
  if (now.status !== 'connected' || now.revision !== seat.revision) {
    throw new Error('The wallet changed during review. Nothing was signed.');
  }
}

export const substrateCall = (
  from: string,
  bytes: Uint8Array
): SubstrateCall => ({
  from: from,
  data: toHex(bytes),
  type: CallType.Substrate,
  txOptions: undefined,
  dryRun: async () => undefined,
});

/**
 * Sign a substrate call as the seat.
 *
 * - Evm seats go through the dispatch precompile, wrapped: the precompile
 *   admits only normal calls
 * - Substrate seats sign with their extension
 */
export async function signAsSeat(
  seat: Seat,
  bytes: Uint8Array,
  events: SignEvents
) {
  if (seat.evm) {
    await sendEvm(
      hydration,
      {
        from: seat.address,
        to: DISPATCH,
        data: toHex(wrap(bytes)),
        gas: DISPATCH_GAS,
      },
      events
    );
  } else {
    await signSubstrate(substrateCall(seat.address, bytes), hydration, events);
  }
}

/** Signing path, network and signer rows of a committee review. */
export function seatRows(seat: Seat, path?: string): [string, string][] {
  return [
    ['Network', 'Hydration'],
    ['Signer', seat.address],
    ...(seat.evm ? [['Acts as', seat.account] as [string, string]] : []),
    [
      'Path',
      path ??
        (seat.evm
          ? 'EVM transaction to the dispatch precompile, wrapped'
          : 'Substrate extrinsic from the extension'),
    ],
  ];
}

/**
 * Re-read the chain until `done` holds.
 *
 * - The state is the proof: a substrate tx reports included even when its
 *   call failed
 * - An evm receipt can land before this client sees its block
 *
 * @param read - fresh state; the caller keeps it
 * @param done - whether the write shows on chain
 */
export async function settle<S>(
  read: () => Promise<S>,
  done: (s: S) => boolean
): Promise<S> {
  for (let attempt = 1; ; attempt++) {
    const state = await read();
    if (done(state)) return state;
    if (attempt === 5) {
      throw new Error(
        'Not applied - the chain still shows the old state. Check the transaction above, then refresh.'
      );
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

export type SeatCardOptions = {
  seat?: Seat;
  /** Seat verdict shown beside the name */
  verdict: HTMLElement;
  /** Shown above Connect when no wallet is connected */
  idle: string;
  /** Rows after the account, e.g. the address it acts as */
  rows?: HTMLElement[];
};

/**
 * The connected seat: identity, verdict and account rows.
 *
 * - Without a wallet: why to connect, and a Connect button
 */
export function seatCard(options: SeatCardOptions): HTMLElement[] {
  const s = wallet.snapshot();
  const { seat } = options;
  if (s.status === 'restoring') {
    return [el('p', 'hint', 'Restoring your wallet…')];
  }
  if (!seat) {
    const connect = button(
      'Connect wallet',
      'btn-ghost btn-block',
      'arrow-right'
    );
    connect.addEventListener('click', () => openWalletPicker());
    return [
      el(
        'p',
        'hint',
        s.status === 'reconnect'
          ? 'Your wallet needs to reconnect before it can sign.'
          : options.idle
      ),
      connect,
    ];
  }

  const head = el('div', 'seat-head');
  const name = el('div', 'seat-name');
  name.append(
    el('strong', undefined, s.name || shortAddress(seat.address)),
    el(
      'span',
      undefined,
      (s.providerName ?? 'Wallet') + (seat.evm ? ' · EVM' : ' · Substrate')
    )
  );
  head.append(avatar(seat.address, true), name, options.verdict);

  const actions = el('div', 'seat-actions');
  const change = button('Switch account or wallet', 'btn-ghost btn-sm');
  change.addEventListener('click', () => openWalletPicker());
  actions.append(change);

  return [
    head,
    row('Account', addressValue(seat.address)),
    ...(options.rows ?? []),
    line('Network', networkName(s)),
    actions,
  ];
}

/** Link-styled button that reopens the wallet picker. */
export function switchLink() {
  const change = el('button', 'link-btn', 'Switch account or wallet');
  change.type = 'button';
  change.addEventListener('click', () => openWalletPicker());
  return change;
}

export type MotionRowOptions = {
  label: string;
  /** The call the motion carries */
  code: string;
  note?: string;
  /** Unknown until state loads; open when its hash is already proposed */
  status: 'unknown' | 'open' | 'not-needed' | 'propose';
  /** Why Propose is disabled, or nothing when it is enabled */
  blocked?: string;
  onPropose: (control: HTMLButtonElement) => void;
};

/** A switch only a motion may throw: propose it, or show it is open. */
export function motionRow(options: MotionRowOptions) {
  const item = el('div', 'motion');
  const text = el('div', 'motion-text');
  text.append(
    el('strong', undefined, options.label),
    el('code', undefined, options.code)
  );
  if (options.note) text.append(el('span', 'hint', options.note));
  item.append(text);

  switch (options.status) {
    case 'unknown':
      item.append(badge('Unknown'));
      break;
    case 'open':
      item.append(badge('Motion open', 'info'));
      break;
    case 'not-needed':
      item.append(badge('Not needed'));
      break;
    case 'propose': {
      const proposeBtn = button('Propose', 'btn-ghost btn-sm');
      proposeBtn.disabled = options.blocked !== undefined;
      proposeBtn.title = options.blocked ?? '';
      proposeBtn.addEventListener('click', () => options.onPropose(proposeBtn));
      item.append(proposeBtn);
    }
  }
  return item;
}
