import { h160 } from '@galacticcouncil/common';
import { Wormhole } from '@galacticcouncil/xc-core';

import { Blake2256 } from '@polkadot-api/substrate-bindings';
import { toHex } from '@polkadot-api/utils';
import {
  Address,
  encodeFunctionData,
  getAddress,
  Hex,
  hexToBytes,
  isAddressEqual,
  parseAbi,
} from 'viem';

import { config } from '../../setup';
import { pubkey } from '../../shared/committee';
import {
  api,
  callLabel,
  decodeCall,
  hydration,
  unwrap,
} from '../dispatch/dispatch';

const { H160 } = h160;

/** NttPauser proxy - the pauser of every Hydration manager. */
export const NTT_PAUSER = getAddress(
  '0xa49c12f22383ba1b5b17c3e55e65e71aa485ad40'
);

/** EmergencyAdmin's EVM address - owner of the managers and the pauser. */
export const EMERGENCY_ADMIN = getAddress(
  '0xaa7e0000000000000000000000000000000aa7e1'
);

/** `max_fee_per_gas` of each emergency admin `EVM.call` in a motion. */
const MOTION_MAX_FEE = 10_000_000_000n;
/** Gas of one manager `unpause()` in a motion. */
const UNPAUSE_GAS = 100_000n;

export const PAUSER_ABI = parseAbi([
  'function pause(address[] managers) returns (uint256 paused, uint256 skipped, uint256 failed)',
  'function isMember(address) view returns (bool)',
  'error ZeroAddress()',
  'error EmptyList()',
  'error NotOwner(address caller)',
  'error NotMember(address caller)',
]);

export const MANAGER_ABI = parseAbi([
  'function isPaused() view returns (bool)',
  'function pauser() view returns (address)',
  'function unpause()',
]);

const UNPAUSE = encodeFunctionData({
  abi: MANAGER_ABI,
  functionName: 'unpause',
});

export type Manager = {
  /** Asset key in the ntt registry */
  key: string;
  symbol: string;
  address: Address;
  paused: boolean;
  /** NttPauser holds the pauser role; a pause fails on it otherwise */
  handedOver: boolean;
};

export type ResumeMotion = {
  label: string;
  /** Paused managers it unpauses */
  managers: Manager[];
  /** The proposal the committee votes on */
  proposal: Uint8Array;
  /** Hash the proposal is voted under */
  hash: string;
};

export type State = {
  managers: Manager[];
  /** Committee seats, as public keys */
  seats: string[];
  /** EVM sender of each seat, in seat order */
  senders: Address[];
  /** Pauser membership, by lowercase EVM sender */
  members: Record<string, boolean>;
  /** Resume motions that apply now: all paused, then each paused manager */
  resume: ResumeMotion[];
  /** Open committee motions, by proposal hash */
  motions: string[];
  block: number;
};

/**
 * Hydration's NTT managers, from the xc-cfg ntt registry.
 *
 * - Every Hydration leg registers its manager there, so a new token shows up
 *   without a change here
 */
export function registry(): Pick<Manager, 'key' | 'symbol' | 'address'>[] {
  const { ntt } = Wormhole.fromChain(hydration);
  return Object.entries(ntt)
    .map(([key, def]) => ({
      key: key,
      symbol: symbolOf(key),
      address: getAddress(def.manager),
    }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

function symbolOf(key: string) {
  try {
    return config.getAsset(key).originSymbol;
  } catch {
    return key.toUpperCase();
  }
}

/**
 * The EVM `msg.sender` of a wallet account.
 *
 * - Itself for an EVM address, bytes 4..24 of an `ETH\0` account, the first
 *   20 bytes of any other
 */
export const evmSender = (address: string): Address =>
  getAddress(H160.fromAny(address));

const provider = () => hydration.evmClient.getProvider();

const isMember = (who: Address) =>
  provider().readContract({
    address: NTT_PAUSER,
    abi: PAUSER_ABI,
    functionName: 'isMember',
    args: [who],
  });

/**
 * Pause state of every manager, the committee, and pauser membership.
 *
 * - Membership is read for every seat, and for `extra` - the connected
 *   account, seat or not
 *
 * @param extra - EVM senders to read membership for besides the seats
 */
export async function loadState(extra: Address[] = []): Promise<State> {
  const at = { at: 'best' } as const;
  const client = provider();
  const list = registry();
  const [members, proposals, block, managers] = await Promise.all([
    api.query.TechnicalCommittee.Members.getValue(at) as Promise<string[]>,
    api.query.TechnicalCommittee.Proposals.getValue(at) as Promise<string[]>,
    api.query.System.Number.getValue(at),
    Promise.all(
      list.map(async (m): Promise<Manager> => {
        const [paused, pauser] = await Promise.all([
          client.readContract({
            address: m.address,
            abi: MANAGER_ABI,
            functionName: 'isPaused',
          }),
          client.readContract({
            address: m.address,
            abi: MANAGER_ABI,
            functionName: 'pauser',
          }),
        ]);
        return {
          ...m,
          paused: paused,
          handedOver: isAddressEqual(pauser, NTT_PAUSER),
        };
      })
    ),
  ]);

  const seatSenders = members.map(evmSender);
  const senders = [...new Set([...seatSenders, ...extra])];
  const flags = await Promise.all(senders.map(isMember));
  return {
    managers: managers,
    seats: members.map(pubkey),
    senders: seatSenders,
    members: Object.fromEntries(
      senders.map((s, i) => [s.toLowerCase(), flags[i]])
    ),
    resume: await resumeMotions(managers),
    motions: proposals,
    block: Number(block),
  };
}

/** Whether `address` is a pauser member, when it was read. */
export const memberOf = (state: State, address: string) =>
  state.members[evmSender(address).toLowerCase()];

/** Seats whose EVM sender the pauser does not admit. */
export function drift(state: State): Address[] {
  return state.senders.filter(
    (sender) => state.members[sender.toLowerCase()] === false
  );
}

/** U256 as papi encodes it: four little-endian u64 limbs. */
function u256(value: bigint): [bigint, bigint, bigint, bigint] {
  const mask = (1n << 64n) - 1n;
  return [
    value & mask,
    (value >> 64n) & mask,
    (value >> 128n) & mask,
    (value >> 192n) & mask,
  ];
}

function evmCall(
  source: Address,
  target: Address,
  input: Hex,
  gas: bigint,
  maxFee: bigint
) {
  return api.tx.EVM.call({
    source: source,
    target: target,
    input: hexToBytes(input),
    value: u256(0n),
    gas_limit: gas,
    max_fee_per_gas: u256(maxFee),
    max_priority_fee_per_gas: undefined,
    nonce: undefined,
    access_list: [],
    authorization_list: [],
  });
}

/** `NttPauser.pause(managers)` calldata. */
export const pauseData = (managers: Address[]) =>
  encodeFunctionData({
    abi: PAUSER_ABI,
    functionName: 'pause',
    args: [managers],
  });

/** Gas of `pause(managers)` from `sender`, with 30% headroom. */
export async function pauseGas(sender: Address, managers: Address[]) {
  const gas = await provider().estimateGas({
    account: sender,
    to: NTT_PAUSER,
    data: pauseData(managers),
  });
  return gas + (gas * 3n) / 10n;
}

export type SeatPause = {
  /** The substrate call the seat signs */
  bytes: Uint8Array;
  /** Wrapped in `dispatch_with_fee_payer`: the sender is not bound */
  feePayer: boolean;
  gas: bigint;
};

/**
 * `EVM.call` of `pause(managers)` from a substrate seat's sender.
 *
 * - An unbound sender is charged to its `ETH\0` account, which the seat
 *   never funded: the call is wrapped in `dispatch_with_fee_payer`, so the
 *   signer pays from its own balance
 * - Priced at twice the current gas price; the unused hold is refunded
 *
 * @param sender - the seat's EVM sender, see {@link evmSender}
 */
export async function buildSeatPause(
  sender: Address,
  managers: Address[],
  gas: bigint
): Promise<SeatPause> {
  const [bound, gasPrice] = await Promise.all([
    api.query.EVMAccounts.AccountExtension.getValue(sender, { at: 'best' }),
    provider().getGasPrice(),
  ]);
  const call = evmCall(
    sender,
    NTT_PAUSER,
    pauseData(managers),
    gas,
    gasPrice * 2n
  );
  const feePayer = bound === undefined;
  const tx = feePayer
    ? api.tx.Dispatcher.dispatch_with_fee_payer({ call: call.decodedCall })
    : call;
  return { bytes: await tx.getEncodedData(), feePayer: feePayer, gas: gas };
}

/**
 * The proposal that unpauses `managers` as the EmergencyAdmin.
 *
 * - `dispatch_as_emergency_admin(batch_all([dispatch_evm_call(EVM.call)…]))`
 * - `dispatch_evm_call` turns a revert into an error, so the batch rolls
 *   back as a whole: pass paused managers only
 */
export async function buildResumeProposal(managers: Address[]) {
  const calls = managers.map(
    (m) =>
      api.tx.Dispatcher.dispatch_evm_call({
        call: evmCall(EMERGENCY_ADMIN, m, UNPAUSE, UNPAUSE_GAS, MOTION_MAX_FEE)
          .decodedCall,
      }).decodedCall
  );
  const tx = api.tx.Dispatcher.dispatch_as_emergency_admin({
    call: api.tx.Utility.batch_all({ calls: calls }).decodedCall,
  });
  return { tx: tx, bytes: await tx.getEncodedData() };
}

/** Majority the emergency admin origin needs: at least half the seats. */
export const threshold = (committee: number) => Math.ceil(committee / 2);

/** `TechnicalCommittee.propose` of resuming `managers`. */
export async function buildResume(managers: Address[], committee: number) {
  const proposal = await buildResumeProposal(managers);
  return api.tx.TechnicalCommittee.propose({
    threshold: threshold(committee),
    proposal: proposal.tx.decodedCall,
    length_bound: proposal.bytes.length,
  }).getEncodedData();
}

async function resumeMotions(managers: Manager[]): Promise<ResumeMotion[]> {
  const paused = managers.filter((m) => m.paused);
  const sets = [
    ...(paused.length > 1
      ? [{ label: `Resume all paused (${paused.length})`, managers: paused }]
      : []),
    ...paused.map((m) => ({ label: 'Resume ' + m.symbol, managers: [m] })),
  ];
  return Promise.all(
    sets.map(async (set) => {
      const { bytes } = await buildResumeProposal(
        set.managers.map((m) => m.address)
      );
      return { ...set, proposal: bytes, hash: toHex(Blake2256(bytes)) };
    })
  );
}

type Decoded = { type: string; value: { type: string; value: any } };

const hex = (v: unknown) =>
  (typeof v === 'string' ? v : toHex(v as Uint8Array)).toLowerCase();

/** Throws unless `call` is `EVM.call` from `source` to `target` with `input`. */
function expectEvmCall(
  call: Decoded,
  source: Address,
  target: Address,
  input: Hex
) {
  const v = call.value.value;
  if (
    callLabel(call) !== 'EVM.call' ||
    hex(v.source) !== source.toLowerCase() ||
    hex(v.target) !== target.toLowerCase() ||
    hex(v.input) !== input.toLowerCase()
  ) {
    throw new Error('Call does not decode as the expected EVM call, refusing.');
  }
}

/**
 * Decode a seat's pause back against the live metadata.
 *
 * - Must be `EVM.call` of `pause(managers)` from `sender` to the pauser,
 *   bare or inside `dispatch_with_fee_payer`
 */
export async function checkSeatPause(
  bytes: Uint8Array,
  sender: Address,
  managers: Address[]
) {
  let call = (await decodeCall(bytes)) as Decoded;
  if (callLabel(call) === 'Dispatcher.dispatch_with_fee_payer') {
    call = call.value.value.call;
  }
  expectEvmCall(call, sender, NTT_PAUSER, pauseData(managers));
}

/**
 * Decode a resume motion back against the live metadata.
 *
 * - The propose must carry the emergency admin batch, one unpause per
 *   manager, in order
 * - Accepts bytes wrapped for the dispatch precompile
 */
export async function checkResume(bytes: Uint8Array, managers: Address[]) {
  const propose = unwrap(await decodeCall(bytes)) as Decoded;
  if (callLabel(propose) !== 'TechnicalCommittee.propose') {
    throw new Error('Call is not a committee motion, refusing.');
  }
  const admin = propose.value.value.proposal as Decoded;
  const batch = admin?.value?.value?.call as Decoded | undefined;
  const calls = (batch?.value?.value?.calls ?? []) as Decoded[];
  if (
    callLabel(admin) !== 'Dispatcher.dispatch_as_emergency_admin' ||
    !batch ||
    callLabel(batch) !== 'Utility.batch_all' ||
    calls.length !== managers.length
  ) {
    throw new Error('Motion does not carry the expected batch, refusing.');
  }
  calls.forEach((call, i) => {
    if (callLabel(call) !== 'Dispatcher.dispatch_evm_call') {
      throw new Error('Motion carries an unchecked call, refusing.');
    }
    expectEvmCall(call.value.value.call, EMERGENCY_ADMIN, managers[i], UNPAUSE);
  });
}
