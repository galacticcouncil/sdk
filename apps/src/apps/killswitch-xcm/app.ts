import { toHex } from '@polkadot-api/utils';

import {
  assertSession,
  isSeat,
  motionRow,
  Seat,
  seatCard,
  seatChanged,
  seatFromSession,
  seatRows,
  settle,
  signAsSeat,
  switchLink,
} from '../../shared/committee';
import {
  activity,
  badge,
  busy,
  errorText,
  line,
  notice,
  review,
  row,
} from '../../shared/ui';
import { shortAddress, wallet } from '../../shared/wallet';
import { DISPATCH, DISPATCH_GAS, hydration, wrap } from '../dispatch/dispatch';
import {
  buildMotion,
  buildSuspend,
  check,
  loadState,
  Motion,
  motionHash,
  MOTIONS,
  State,
  XcmCall,
} from './xcm';

const refreshBtn = document.getElementById('refresh') as HTMLButtonElement;
const xcmEl = document.getElementById('xcm') as HTMLElement;
const walletEl = document.getElementById('wallet') as HTMLElement;
const callsEl = document.getElementById('calls') as HTMLElement;
const signerEl = document.getElementById('signer') as HTMLElement;
const ackEl = document.getElementById('ack') as HTMLInputElement;
const whyEl = document.getElementById('suspend-why') as HTMLElement;
const suspendBtn = document.getElementById('suspend') as HTMLButtonElement;
const motionsEl = document.getElementById('motions') as HTMLElement;

const log = activity();

let state: State | undefined;
/** Last refresh failed; any state shown is from before it */
let stateError: unknown;
let signer: Seat | undefined;
/** A write is between review and settle */
let pending = false;
/** Drops a refresh that a newer one has overtaken */
let loadSeq = 0;

const events = {
  onSubmit: (hash: string) =>
    log.set(
      'Submitting…',
      hydration.explorer + (signer?.evm ? '/tx/' : '/extrinsic/') + hash
    ),
  onConfirmed: (info: string) => log.set('Included', info),
  onError: (e: unknown) => log.error(e),
  onInfo: (text: string) => log.set('Retrying…', text),
};

const side = (suspended: boolean) =>
  suspended ? badge('Suspended', 'bad') : badge('Active', 'ok');

const isSeatNow = () =>
  !!signer && !!state && !stateError && isSeat(state, signer.account);

/**
 * Sign as the connected seat.
 *
 * - Decoded back and shown before the wallet is asked
 */
async function sign(
  seat: Seat,
  bytes: Uint8Array,
  call: XcmCall,
  motion: boolean
) {
  const decoded = await check(seat.evm ? wrap(bytes) : bytes, call, motion);
  log.set('Signing…', [decoded.label, decoded.args].join(' '));
  await signAsSeat(seat, bytes, events);
}

/** Fresh state, kept as the current one. */
async function reload() {
  state = await loadState();
  stateError = undefined;
  return state;
}

/**
 * The same seat, on fresh state, as when the review opened.
 *
 * - A changed session, a lost seat or a switch already thrown aborts
 */
async function revalidate(seat: Seat, applies: (s: State) => boolean) {
  assertSession(seat);
  const state = await reload();
  if (!isSeat(state, seat.account)) {
    throw new Error('This account no longer holds a seat. Nothing was signed.');
  }
  if (!applies(state)) {
    throw new Error(
      'The chain state changed during review. Nothing was signed.'
    );
  }
}

const suspendApplies = (s: State) => !(s.sendSuspended && s.executionSuspended);

async function suspend() {
  const seat = signer!;
  const before = await reload();
  render();
  if (!isSeat(before, seat.account) || !suspendApplies(before)) return;

  const payload = seat.evm ? wrap(buildSuspend()) : buildSuspend();
  const decoded = await check(payload, 'suspend_xcm', false);
  const after = (suspended: boolean) =>
    suspended ? 'Suspended (unchanged)' : 'Active → Suspended';

  const ok = await review({
    title: 'Suspend all XCM?',
    lede: 'Review the call before your wallet is asked to sign it.',
    rows: [
      ...seatRows(seat),
      ['Method', [decoded.label, decoded.args].filter(Boolean).join(' ')],
      ['Outbound', after(before.sendSuspended)],
      ['Inbound', after(before.executionSuspended)],
      ['At block', '#' + before.block],
      ['To resume', 'A committee motion passed with 4 of 7 ayes'],
    ],
    warning: {
      title: 'Takes effect in the block it lands in',
      text: 'Outbound transfers fail and roll back; inbound messages queue until execution resumes. One seat cannot undo it.',
    },
    confirm: 'Suspend all XCM',
    danger: true,
  });
  ackEl.checked = false;
  if (!ok) {
    render();
    return;
  }

  await revalidate(seat, suspendApplies);
  await sign(seat, buildSuspend(), 'suspend_xcm', false);
  await settle(reload, (s) => s.sendSuspended && s.executionSuspended);
  log.set('XCM suspended', 'Outbound and inbound XCM are suspended.');
}

async function propose({ call, label, applies }: Motion) {
  const seat = signer!;
  const hash = motionHash(call);
  const payload = seat.evm ? wrap(buildMotion(call)) : buildMotion(call);
  await check(payload, call, true);

  const ok = await review({
    title: label + '?',
    lede: 'This opens a committee motion. Nothing switches until it passes and is closed.',
    rows: [
      ...seatRows(seat),
      ['Method', 'TechnicalCommittee.propose'],
      ['Proposal', 'Parameters.' + call],
      ['Threshold', '4 of 7 ayes'],
      ['Motion hash', hash],
    ],
    confirm: 'Propose motion',
  });
  if (!ok) return;

  await revalidate(seat, (s) => applies(s) && !s.motions.includes(hash));
  await sign(seat, buildMotion(call), call, true);
  await settle(reload, (s) => s.motions.includes(hash));
  log.set(
    'Motion open',
    `Parameters.${call} is open as ${hash} - vote (the proposer too) and close it in TC Voting.`
  );
}

/** Run a write with every write control held until it settles. */
function write(control: HTMLButtonElement, job: () => Promise<void>) {
  pending = true;
  render();
  busy([control, refreshBtn], job, {
    onError: log.error,
    done: () => {
      pending = false;
      render();
    },
  });
}

function renderMotion(s: State | undefined, motion: Motion) {
  const { call, label, applies, note } = motion;
  return motionRow({
    label: label,
    code: 'Parameters.' + call,
    note: note,
    status: !s
      ? 'unknown'
      : s.motions.includes(motionHash(call))
        ? 'open'
        : applies(s)
          ? 'propose'
          : 'not-needed',
    blocked: pending
      ? 'A transaction is in progress.'
      : isSeatNow()
        ? undefined
        : 'Connect a committee seat to propose.',
    onPropose: (control) => write(control, () => propose(motion)),
  });
}

function renderXcm() {
  const errors = stateError
    ? [
        notice(
          state ? 'warn' : 'bad',
          state ? 'Showing the last known state' : 'XCM state unknown',
          errorText(stateError)
        ),
      ]
    : [];
  if (!state) {
    xcmEl.replaceChildren(
      ...errors,
      row('Outbound', badge('Unknown')),
      row('Inbound', badge('Unknown'))
    );
    return;
  }
  xcmEl.replaceChildren(
    ...errors,
    row('Outbound', side(state.sendSuspended)),
    row('Inbound', side(state.executionSuspended)),
    line('At block', '#' + state.block.toLocaleString('en-US')),
    line('Open motions', String(state.motions.length))
  );
}

function renderWallet() {
  const verdict = !signer
    ? badge('')
    : !state
      ? badge(stateError ? 'Unverified' : 'Checking…')
      : isSeat(state, signer.account)
        ? badge('Committee seat', 'ok')
        : badge('Not a seat', 'bad');
  walletEl.replaceChildren(
    ...seatCard({
      seat: signer,
      verdict: verdict,
      idle: 'Status and motions are readable without a wallet. Connect the EVM or Substrate account that holds a seat to act.',
      rows: signer?.evm
        ? [line('Acts as', shortAddress(signer.account), signer.account)]
        : [],
    })
  );
}

/** Why Review suspension is unavailable, or nothing when it is ready. */
function suspendBlocker(): string | undefined {
  if (pending) return 'A transaction is in progress.';
  if (!state)
    return stateError
      ? 'XCM state could not be read. Refresh first.'
      : 'Reading XCM state…';
  if (stateError) return 'The last refresh failed. Refresh before suspending.';
  if (!suspendApplies(state)) return 'Both directions are already suspended.';
  if (!signer) return 'Connect a committee seat to continue.';
  if (!isSeat(state, signer.account))
    return 'The connected account does not hold a committee seat.';
  if (!ackEl.checked) return 'Confirm you understand the consequences.';
  return undefined;
}

function renderSigner() {
  if (!signer || !state) {
    signerEl.replaceChildren();
    return;
  }
  if (isSeat(state, signer.account)) {
    signerEl.replaceChildren(
      notice(
        'info',
        'Signing as a verified seat',
        `${shortAddress(signer.address)} holds a seat at block #${state.block.toLocaleString('en-US')}.`
      )
    );
    return;
  }
  const warn = notice(
    'warn',
    'Not a committee seat',
    signer.evm
      ? `${shortAddress(signer.address)} acts as ${shortAddress(signer.account)}, which holds no seat.`
      : `${shortAddress(signer.address)} holds no seat.`
  );
  warn.querySelector('div')?.append(switchLink());
  signerEl.replaceChildren(warn);
}

function render() {
  renderXcm();
  renderWallet();
  renderSigner();
  const blocker = suspendBlocker();
  suspendBtn.disabled = blocker !== undefined;
  whyEl.textContent = blocker ?? 'Opens a review. Nothing is signed yet.';
  ackEl.disabled = pending;
  refreshBtn.disabled = pending;
  motionsEl.replaceChildren(...MOTIONS.map((m) => renderMotion(state, m)));
}

async function refresh() {
  const seq = ++loadSeq;
  try {
    const next = await loadState();
    if (seq !== loadSeq) return;
    if (
      state &&
      (state.sendSuspended !== next.sendSuspended ||
        state.executionSuspended !== next.executionSuspended)
    ) {
      ackEl.checked = false;
    }
    state = next;
    stateError = undefined;
  } catch (e) {
    if (seq === loadSeq) stateError = e;
  }
  render();
}

const suspendCall = buildSuspend();
callsEl.replaceChildren(
  line('Method', 'Parameters.suspend_xcm'),
  line('Substrate call', toHex(suspendCall)),
  line('EVM calldata', toHex(wrap(suspendCall))),
  line('EVM target', DISPATCH + ' (dispatch precompile)'),
  line('EVM gas', String(DISPATCH_GAS))
);

refreshBtn.addEventListener('click', () => busy([refreshBtn], refresh));
ackEl.addEventListener('change', render);
suspendBtn.addEventListener('click', () => write(suspendBtn, suspend));
wallet.subscribe(() => {
  const next = seatFromSession();
  if (seatChanged(signer, next)) {
    ackEl.checked = false;
  }
  signer = next;
  render();
});

signer = seatFromSession();
render();
busy([refreshBtn], refresh);
