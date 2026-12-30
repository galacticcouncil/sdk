import { h160 } from '@galacticcouncil/common';

import type { PolkadotSigner } from 'polkadot-api';
import {
  connectInjectedExtension,
  getInjectedExtensions,
  InjectedExtension,
} from 'polkadot-api/pjs-signer';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { toHex } from '@polkadot-api/utils';
import type { Chain, WalletClient } from 'viem';

const { H160 } = h160;

const DAPP = 'Hydration Utilities';
const STORE_KEY = 'hydration-utilities:wallet';
const HYDRATION_EVM_ID = 222222;

export type WalletKind = 'evm' | 'substrate';

/**
 * - `disconnected`: no preference
 * - `restoring`: confirming a saved preference without prompting
 * - `connected`: a signer is held
 * - `reconnect`: a preference exists but the wallet must be asked again
 */
export type WalletStatus =
  | 'disconnected'
  | 'restoring'
  | 'connected'
  | 'reconnect';

export type Session = Readonly<{
  status: WalletStatus;
  /** Bumped on every change of identity, network or status */
  revision: number;
  kind?: WalletKind;
  providerId?: string;
  providerName?: string;
  providerIcon?: string;
  /** Address the wallet holds */
  address?: string;
  /** Account name the wallet shares, if any */
  name?: string;
  /** Hydration account the address acts as */
  account?: string;
  chainId?: number;
}>;

export type ProviderOption = {
  kind: WalletKind;
  id: string;
  name: string;
  icon?: string;
};

export type AccountOption = { address: string; name?: string };

type Eip1193 = {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on?(event: string, fn: (...args: any[]) => void): void;
  removeListener?(event: string, fn: (...args: any[]) => void): void;
};

type Announced = {
  info: { uuid: string; name: string; icon?: string; rdns?: string };
  provider: Eip1193;
};

type Preference = { kind: WalletKind; providerId: string; address: string };

type Held =
  | { kind: 'evm'; id: string; provider: Eip1193; off: () => void }
  | {
      kind: 'substrate';
      id: string;
      extension: InjectedExtension;
      off: () => void;
    };

type Candidate =
  | { kind: 'evm'; id: string; provider: Eip1193; chainId?: number }
  | { kind: 'substrate'; id: string; extension: InjectedExtension };

const EXTENSION_NAMES: Record<string, string> = {
  'polkadot-js': 'Polkadot.js',
  talisman: 'Talisman',
  'subwallet-js': 'SubWallet',
  enkrypt: 'Enkrypt',
  'fearless-wallet': 'Fearless',
  polkagate: 'PolkaGate',
  'aleph-zero': 'Aleph Zero Signer',
  'manta-wallet-js': 'Manta Wallet',
  nova: 'Nova',
};

/** Logos for extensions that announce none, served from `/assets/wallets` */
const EXTENSION_LOGOS = new Set([
  'polkadot-js',
  'talisman',
  'subwallet-js',
  'enkrypt',
  'fearless-wallet',
  'polkagate',
  'aleph-zero',
  'manta-wallet-js',
]);

const NETWORKS: Record<number, string> = {
  [HYDRATION_EVM_ID]: 'Hydration',
  11155111: 'Sepolia',
  426942: 'HydrationX testnet',
};

// --- helpers ---

export const shortAddress = (address: string, head = 6, tail = 4) =>
  address.length > head + tail + 1
    ? address.slice(0, head) + '…' + address.slice(-tail)
    : address;

/** Same account across ss58 prefixes, or the same h160 in any case. */
export function sameAccount(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  if (a.toLowerCase() === b.toLowerCase()) return true;
  try {
    const enc = AccountId().enc;
    return toHex(enc(a)) === toHex(enc(b));
  } catch {
    return false;
  }
}

export const networkName = (s: Session) =>
  s.kind === 'substrate'
    ? 'Hydration'
    : s.chainId
      ? (NETWORKS[s.chainId] ?? 'Chain ' + s.chainId)
      : '—';

const errorCode = (e: unknown) => (e as { code?: number })?.code;

/** Wallet rejection (EIP-1193 4001, or an extension's "Rejected"). */
export const isRejection = (e: unknown) =>
  errorCode(e) === 4001 ||
  /reject|denied|cancel/i.test(e instanceof Error ? e.message : String(e));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(probe: () => T | undefined, ms: number) {
  for (let t = 0; ; t += 100) {
    const value = probe();
    if (value || t >= ms) return value;
    await wait(100);
  }
}

// --- discovery ---

const announced = new Map<string, Announced>();
const providerListeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e: Event) => {
    const detail = (e as CustomEvent<Announced>).detail;
    if (!detail?.info || !detail.provider) return;
    announced.set(detail.info.rdns || detail.info.uuid, detail);
    providerListeners.forEach((fn) => fn());
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

const legacyEthereum = () =>
  (window as unknown as { ethereum?: Eip1193 }).ethereum;

function evmOptions(): ProviderOption[] {
  const list: ProviderOption[] = [...announced.entries()].map(
    ([id, { info }]) => ({
      kind: 'evm',
      id: id,
      name: info.name,
      icon: providerIcon('evm', id),
    })
  );
  if (!list.length && legacyEthereum()) {
    list.push({
      kind: 'evm',
      id: 'injected',
      name: 'Browser wallet',
      icon: providerIcon('evm', 'injected'),
    });
  }
  return list;
}

function evmProvider(id: string): Eip1193 | undefined {
  return id === 'injected' ? legacyEthereum() : announced.get(id)?.provider;
}

function substrateOptions(): ProviderOption[] {
  return getInjectedExtensions().map((id) => ({
    kind: 'substrate',
    id: id,
    name: EXTENSION_NAMES[id] ?? id,
    icon: providerIcon('substrate', id),
  }));
}

const providerName = (kind: WalletKind, id: string) =>
  kind === 'evm'
    ? (announced.get(id)?.info.name ?? 'Browser wallet')
    : (EXTENSION_NAMES[id] ?? id);

/**
 * Logo for a provider.
 *
 * - EIP-6963 wallets announce their own; a bare `window.ethereum` gets a
 *   generic Ethereum wallet logo
 * - Polkadot extensions announce none, so known ones map to a bundled file
 */
const providerIcon = (kind: WalletKind, id: string) => {
  if (kind === 'evm') {
    return announced.get(id)?.info.icon ?? '/assets/wallets/ethereum.svg';
  }
  return EXTENSION_LOGOS.has(id) ? `/assets/wallets/${id}.svg` : undefined;
};

// --- state ---

let session: Session = Object.freeze({ status: 'disconnected', revision: 0 });
let held: Held | undefined;
let candidate: Candidate | undefined;
let inflight: Promise<AccountOption[]> | undefined;
const listeners = new Set<(s: Session) => void>();

const IDENTITY = [
  'status',
  'kind',
  'providerId',
  'address',
  'chainId',
] as const;

function update(next: Omit<Session, 'revision'>) {
  const changed = IDENTITY.some((k) => next[k] !== session[k]);
  session = Object.freeze({
    ...next,
    revision: changed ? session.revision + 1 : session.revision,
  });
  listeners.forEach((fn) => fn(session));
}

function readPref(): Preference | undefined {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Preference) : undefined;
  } catch {
    return undefined;
  }
}

function writePref(pref: Preference | undefined) {
  try {
    if (pref) localStorage.setItem(STORE_KEY, JSON.stringify(pref));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    // Storage off: the session lasts for this page only.
  }
}

function release() {
  held?.off();
  held = undefined;
}

function dropCandidate() {
  if (
    candidate?.kind === 'substrate' &&
    candidate.extension !== heldExtension()
  ) {
    candidate.extension.disconnect();
  }
  candidate = undefined;
}

const heldExtension = () =>
  held?.kind === 'substrate' ? held.extension : undefined;

/** Keep the preference, drop the signer: the user reconnects on purpose. */
function needsReconnect(kind: WalletKind, id: string) {
  release();
  update({
    status: 'reconnect',
    kind: kind,
    providerId: id,
    providerName: providerName(kind, id),
    providerIcon: providerIcon(kind, id),
  });
}

function connected(
  kind: WalletKind,
  id: string,
  address: string,
  extra: Partial<Session>
) {
  update({
    status: 'connected',
    kind: kind,
    providerId: id,
    providerName: providerName(kind, id),
    providerIcon: providerIcon(kind, id),
    address: address,
    account: kind === 'evm' ? H160.toAccount(address) : address,
    ...extra,
  });
  writePref({ kind: kind, providerId: id, address: address });
}

function attachEvm(id: string, provider: Eip1193): Held {
  const onAccounts = (accounts: string[]) => {
    if (!accounts?.length) {
      needsReconnect('evm', id);
      return;
    }
    const current = session.address;
    const address =
      accounts.find((a) => sameAccount(a, current)) ?? accounts[0];
    connected('evm', id, address, { chainId: session.chainId });
  };
  const onChain = (hex: string) => {
    if (session.status !== 'connected') return;
    update({ ...session, chainId: parseInt(hex, 16) });
  };
  const onDisconnect = () => needsReconnect('evm', id);
  provider.on?.('accountsChanged', onAccounts);
  provider.on?.('chainChanged', onChain);
  provider.on?.('disconnect', onDisconnect);
  return {
    kind: 'evm',
    id: id,
    provider: provider,
    off: () => {
      provider.removeListener?.('accountsChanged', onAccounts);
      provider.removeListener?.('chainChanged', onChain);
      provider.removeListener?.('disconnect', onDisconnect);
    },
  };
}

function attachSubstrate(id: string, extension: InjectedExtension): Held {
  const unsubscribe = extension.subscribe((accounts) => {
    const match = accounts.find((a) => sameAccount(a.address, session.address));
    if (!match) {
      needsReconnect('substrate', id);
      return;
    }
    if (match.name !== session.name) update({ ...session, name: match.name });
  });
  return {
    kind: 'substrate',
    id: id,
    extension: extension,
    off: () => {
      unsubscribe();
      extension.disconnect();
    },
  };
}

// --- connect ---

/**
 * Ask one wallet for its accounts.
 *
 * - The only call that may prompt: run it from a user gesture
 * - Concurrent requests share the pending one
 */
function request(kind: WalletKind, id: string): Promise<AccountOption[]> {
  if (inflight) return inflight;
  inflight = (async () => {
    dropCandidate();
    if (kind === 'evm') {
      const provider = evmProvider(id);
      if (!provider) throw new Error('This wallet is no longer available.');
      const accounts = (await provider.request({
        method: 'eth_requestAccounts',
      })) as string[];
      if (!accounts?.length) throw new Error('The wallet shared no account.');
      const chainId = parseInt(
        (await provider.request({ method: 'eth_chainId' })) as string,
        16
      );
      candidate = { kind: 'evm', id: id, provider: provider, chainId: chainId };
      return accounts.map((address) => ({ address: address }));
    }
    const extension = await connectInjectedExtension(id, DAPP);
    candidate = { kind: 'substrate', id: id, extension: extension };
    const accounts = extension.getAccounts();
    if (!accounts.length) {
      throw new Error('The extension shares no account with this page.');
    }
    return accounts.map((a) => ({ address: a.address, name: a.name }));
  })().finally(() => {
    inflight = undefined;
  });
  return inflight;
}

/** Use `address` from the wallet `request` just authorized. */
function select(address: string) {
  const c = candidate;
  if (!c) throw new Error('Choose a wallet first.');
  candidate = undefined;
  if (
    held &&
    !(
      held.kind === 'substrate' &&
      c.kind === 'substrate' &&
      held.extension === c.extension
    )
  ) {
    release();
  }
  if (c.kind === 'evm') {
    held = attachEvm(c.id, c.provider);
    connected('evm', c.id, address, { chainId: c.chainId });
  } else {
    const account = c.extension
      .getAccounts()
      .find((a) => sameAccount(a.address, address));
    if (!account)
      throw new Error('The extension no longer shares this account.');
    held =
      held?.kind === 'substrate' && held.extension === c.extension
        ? held
        : attachSubstrate(c.id, c.extension);
    connected('substrate', c.id, account.address, { name: account.name });
  }
}

function disconnect() {
  dropCandidate();
  release();
  writePref(undefined);
  update({ status: 'disconnected' });
}

/**
 * Confirm the saved preference without prompting.
 *
 * - Evm: `eth_accounts` / `eth_chainId` on the remembered provider
 * - Substrate: enable the remembered extension only - silent for an
 *   origin it already authorized
 * - Anything else ends in `reconnect`, never a prompt
 */
async function restore() {
  const pref = readPref();
  if (!pref) {
    if (session.status !== 'disconnected') disconnect();
    return;
  }
  update({
    status: 'restoring',
    kind: pref.kind,
    providerId: pref.providerId,
    providerName: providerName(pref.kind, pref.providerId),
    providerIcon: providerIcon(pref.kind, pref.providerId),
  });
  try {
    if (pref.kind === 'evm') {
      const provider = await waitFor(() => evmProvider(pref.providerId), 800);
      if (!provider) return needsReconnect('evm', pref.providerId);
      const accounts = (await provider.request({
        method: 'eth_accounts',
      })) as string[];
      if (!accounts?.length) return needsReconnect('evm', pref.providerId);
      const chainId = parseInt(
        (await provider.request({ method: 'eth_chainId' })) as string,
        16
      );
      const address =
        accounts.find((a) => sameAccount(a, pref.address)) ?? accounts[0];
      release();
      held = attachEvm(pref.providerId, provider);
      connected('evm', pref.providerId, address, { chainId: chainId });
      return;
    }
    const present = await waitFor(
      () => getInjectedExtensions().includes(pref.providerId) || undefined,
      1000
    );
    if (!present) return needsReconnect('substrate', pref.providerId);
    const extension = await connectInjectedExtension(pref.providerId, DAPP);
    const account = extension
      .getAccounts()
      .find((a) => sameAccount(a.address, pref.address));
    if (!account) {
      extension.disconnect();
      return needsReconnect('substrate', pref.providerId);
    }
    release();
    held = attachSubstrate(pref.providerId, extension);
    connected('substrate', pref.providerId, account.address, {
      name: account.name,
    });
  } catch {
    needsReconnect(pref.kind, pref.providerId);
  }
}

/** Re-check the held signer still authorizes the account. */
async function revalidate() {
  if (session.status !== 'connected' || !held) return;
  if (held.kind === 'evm') {
    try {
      const accounts = (await held.provider.request({
        method: 'eth_accounts',
      })) as string[];
      if (!accounts?.length) return needsReconnect('evm', held.id);
      if (!accounts.some((a) => sameAccount(a, session.address))) {
        connected('evm', held.id, accounts[0], { chainId: session.chainId });
      }
    } catch {
      needsReconnect('evm', held.id);
    }
    return;
  }
  const present = held.extension
    .getAccounts()
    .some((a) => sameAccount(a.address, session.address));
  if (!present) needsReconnect('substrate', held.id);
}

if (typeof window !== 'undefined') {
  // Another tab disconnected or switched: follow without prompting.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORE_KEY) return;
    if (!e.newValue) {
      release();
      update({ status: 'disconnected' });
      return;
    }
    const pref = readPref();
    if (
      pref &&
      (pref.providerId !== session.providerId ||
        !sameAccount(pref.address, session.address))
    ) {
      restore();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') revalidate();
  });
}

// --- signers ---

function requireEvm(from: string) {
  if (session.status !== 'connected' || held?.kind !== 'evm') {
    throw new Error('Connect an EVM wallet from the header first.');
  }
  if (!sameAccount(session.address, from)) {
    throw new Error(
      `The selected account ${shortAddress(session.address!)} is not the ` +
        `sender ${shortAddress(from)}. Switch account from the wallet menu.`
    );
  }
  return held;
}

/**
 * Wallet client for `from` on `chain`, ready to sign.
 *
 * - Confirms the wallet still authorizes `from` (no prompt)
 * - Switches network only when needed; adds it when the wallet lacks it
 * - A rejected switch is reported, not retried
 */
async function evmClient(from: string, chain: Chain): Promise<WalletClient> {
  const { provider } = requireEvm(from);
  const accounts = (await provider.request({
    method: 'eth_accounts',
  })) as string[];
  if (!accounts?.some((a) => sameAccount(a, from))) {
    throw new Error(
      'The wallet no longer authorizes ' + shortAddress(from) + '.'
    );
  }
  // Loaded on demand: pages that never sign skip viem entirely.
  const { createWalletClient, custom } = await import('viem');
  const client = createWalletClient({
    account: from as `0x${string}`,
    chain: chain,
    transport: custom(provider),
  });
  const current = parseInt(
    (await provider.request({ method: 'eth_chainId' })) as string,
    16
  );
  if (current !== chain.id) {
    try {
      await client.switchChain({ id: chain.id });
    } catch (e) {
      if (
        errorCode(e) === 4902 ||
        /unrecognized|unknown chain|not added/i.test(
          String((e as Error)?.message)
        )
      ) {
        await client.addChain({ chain: chain });
      } else if (isRejection(e)) {
        throw new Error('Network switch to ' + chain.name + ' was rejected.');
      } else {
        throw e;
      }
    }
  }
  return client;
}

function requireSubstrate(address: string) {
  if (session.status !== 'connected' || held?.kind !== 'substrate') {
    throw new Error('Connect a Substrate wallet from the header first.');
  }
  if (!sameAccount(session.address, address)) {
    throw new Error(
      `The selected account ${shortAddress(session.address!)} is not ` +
        `${shortAddress(address)}. Switch account from the wallet menu.`
    );
  }
  return held;
}

/** Signer of the selected extension for `address`. */
function substrateSigner(address: string): PolkadotSigner {
  const { extension } = requireSubstrate(address);
  const account = extension
    .getAccounts()
    .find((a) => sameAccount(a.address, address));
  if (!account) throw new Error('The extension no longer shares this account.');
  return account.polkadotSigner;
}

/** Raw pjs interface of the selected extension, for dapp-built signing. */
async function substrateInjected(address: string) {
  const { id } = requireSubstrate(address);
  const web3 = (window as any).injectedWeb3?.[id];
  const injected = await web3?.enable?.(DAPP);
  if (!injected?.signer?.signPayload) {
    throw new Error(providerName('substrate', id) + ' cannot sign payloads.');
  }
  return injected as {
    signer: {
      signPayload: (p: any) => Promise<{ signature: string }>;
      signRaw: (p: any) => Promise<{ id: number; signature: string }>;
    };
  };
}

export const wallet = {
  snapshot: () => session,
  subscribe(fn: (s: Session) => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  onProviders(fn: () => void) {
    providerListeners.add(fn);
    return () => {
      providerListeners.delete(fn);
    };
  },
  options: (kind: WalletKind) =>
    kind === 'evm' ? evmOptions() : substrateOptions(),
  request: request,
  select: select,
  cancel: dropCandidate,
  disconnect: disconnect,
  restore: restore,
  evmClient: evmClient,
  substrateSigner: substrateSigner,
  substrateInjected: substrateInjected,
};
