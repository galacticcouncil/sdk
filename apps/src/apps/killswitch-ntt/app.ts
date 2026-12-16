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
  substrateCall,
  switchLink,
} from '../../shared/committee';
import {
  activity,
  addressValue,
  badge,
  busy,
  button,
  el,
  errorText,
  line,
  notice,
  review,
  row,
} from '../../shared/ui';
import { shortAddress, wallet } from '../../shared/wallet';
import { sendEvm, signSubstrate } from '../../signers';
import { hydration, wrap } from '../dispatch/dispatch';
import type { Address } from 'viem';
import {
  buildResume,
  buildSeatPause,
  checkResume,
  checkSeatPause,
  drift,
  evmSender,
  loadState,
  Manager,
  memberOf,
  NTT_PAUSER,
  pauseData,
  pauseGas,
  registry,
  ResumeMotion,
  State,
  threshold,
} from './ntt';

const refreshBtn = document.getElementById('refresh') as HTMLButtonElement;
const nttEl = document.getElementById('ntt') as HTMLElement;
const managersEl = document.getElementById('managers') as HTMLElement;
const managersCount = document.getElementById('managers-count') as HTMLElement;
const walletEl = document.getElementById('wallet') as HTMLElement;
const callsEl = document.getElementById('calls') as HTMLElement;
const signerEl = document.getElementById('signer') as HTMLElement;
const ackEl = document.getElementById('ack') as HTMLInputElement;
const ackText = document.getElementById('ack-text') as HTMLElement;
const whyEl = document.getElementById('pause-why') as HTMLElement;
const pauseBtn = document.getElementById('pause') as HTMLButtonElement;
const pauseTitle = document.getElementById('pause-title') as HTMLElement;
const scopeAll = document.getElementById('scope-all') as HTMLButtonElement;
const scopeOne = document.getElementById('scope-one') as HTMLButtonElement;
const scopeSelect = document.getElementById(
  'scope-manager'
) as HTMLSelectElement;
const scopeHint = document.getElementById('scope-hint') as HTMLElement;
const motionsEl = document.getElementById('motions') as HTMLElement;
const motionsDesc = document.getElementById('motions-desc') as HTMLElement;

const log = activity();

let state: State | undefined;
/** Last refresh failed; any state shown is from before it */
let stateError: unknown;
let signer: Seat | undefined;
/** A write is between review and settle */
let pending = false;
/** Drops a refresh that a newer one has overtaken */
let loadSeq = 0;
/** Pause every live manager, or the one picked */
let scope: 'all' | 'one' = 'all';
/** Manager picked for a single pause */
let picked: Address | undefined;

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

const symbols = (managers: Manager[]) =>
  managers.map((m) => m.symbol).join(', ');

const live = (s: State) => s.managers.filter((m) => !m.paused);

const managerIn = (s: State, address: Address) =>
  s.managers.find((m) => m.address === address);

/** Live managers the chosen scope pauses. */
function targets(s: State): Manager[] {
  if (scope === 'all') return live(s);
  const m = picked && managerIn(s, picked);
  return m && !m.paused ? [m] : [];
}

const isSeatNow = () =>
  !!signer && !!state && !stateError && isSeat(state, signer.account);

/** Fresh state, kept as the current one. */
async function reload() {
  state = await loadState(signer ? [evmSender(signer.address)] : []);
  stateError = undefined;
  return state;
}

/**
 * The same seat, on fresh state, as when the review opened.
 *
 * - A changed session, a lost seat or a changed manager state aborts
 */
async function revalidate(seat: Seat, applies: (s: State) => boolean) {
  assertSession(seat);
  const fresh = await reload();
  if (!isSeat(fresh, seat.account)) {
    throw new Error('This account no longer holds a seat. Nothing was signed.');
  }
  if (!applies(fresh)) {
    throw new Error(
      'The chain state changed during review. Nothing was signed.'
    );
  }
}

/**
 * Pause the managers in scope as the connected seat.
 *
 * - Evm seats call the NttPauser directly; substrate seats sign `EVM.call`
 * - Best effort per manager: the outcome is read back from each manager
 */
async function pause() {
  const seat = signer!;
  const before = await reload();
  render();
  const chosen = targets(before);
  if (
    !chosen.length ||
    !isSeat(before, seat.account) ||
    !memberOf(before, seat.address)
  ) {
    return;
  }

  const sender = evmSender(seat.address);
  const managers = chosen.map((m) => m.address);
  const gas = await pauseGas(sender, managers);
  const built = seat.evm
    ? undefined
    : await buildSeatPause(sender, managers, gas);
  if (built) await checkSeatPause(built.bytes, sender, managers);

  const committee = before.seats.length;
  const unheld = chosen.filter((m) => !m.handedOver);
  const ok = await review({
    title:
      chosen.length === 1
        ? `Pause ${chosen[0].symbol}?`
        : `Pause ${chosen.length} NTT bridges?`,
    lede: 'Review the call before your wallet is asked to sign it.',
    rows: [
      ['Network', 'Hydration'],
      ['Signer', seat.address],
      ['EVM sender', sender],
      [
        'Path',
        seat.evm
          ? 'EVM transaction to the NttPauser'
          : built!.feePayer
            ? 'EVM.call in Dispatcher.dispatch_with_fee_payer - your account pays the gas'
            : 'EVM.call from the extension',
      ],
      ['Contract', NTT_PAUSER + ' (NttPauser)'],
      ['Method', `pause(address[${managers.length}])`],
      ['Managers', symbols(chosen)],
      ['Gas limit', gas.toLocaleString('en-US')],
      ['At block', '#' + before.block],
      [
        'To resume',
        `A committee motion passed with ${threshold(committee)} of ${committee} ayes`,
      ],
      ...(unheld.length
        ? [
            [
              'Will fail',
              symbols(unheld) + ' - the NttPauser is not their pauser',
            ] as [string, string],
          ]
        : []),
    ],
    warning: {
      title: 'Takes effect in the block it lands in',
      text: 'Outbound transfers revert; inbound VAAs stay unconsumed until a committee motion resumes the manager. One seat cannot undo it.',
    },
    confirm: chosen.length === 1 ? `Pause ${chosen[0].symbol}` : 'Pause all',
    danger: true,
  });
  ackEl.checked = false;
  if (!ok) {
    render();
    return;
  }

  await revalidate(
    seat,
    (s) =>
      !!memberOf(s, seat.address) &&
      managers.every((a) => managerIn(s, a)?.paused === false)
  );
  log.set('Signing…', `NttPauser.pause(${symbols(chosen)})`);
  if (built) {
    await signSubstrate(
      substrateCall(seat.address, built.bytes),
      hydration,
      events
    );
  } else {
    await sendEvm(
      hydration,
      {
        from: seat.address,
        to: NTT_PAUSER,
        data: pauseData(managers),
        gas: gas,
      },
      events
    );
  }

  const after = await settle(reload, (s) =>
    managers.some((a) => managerIn(s, a)?.paused)
  );
  const stillLive = chosen.filter((m) => !managerIn(after, m.address)?.paused);
  log.set(
    stillLive.length ? 'Partly paused' : 'Paused',
    `Paused ${chosen.length - stillLive.length} of ${chosen.length}.` +
      (stillLive.length ? ' Still live: ' + symbols(stillLive) + '.' : '')
  );
}

async function propose(motion: ResumeMotion) {
  const seat = signer!;
  const managers = motion.managers.map((m) => m.address);
  const committee = state!.seats.length;
  const bytes = await buildResume(managers, committee);
  await checkResume(seat.evm ? wrap(bytes) : bytes, managers);

  const ok = await review({
    title: motion.label + '?',
    lede: 'This opens a committee motion. Nothing resumes until it passes and is closed.',
    rows: [
      ...seatRows(seat),
      ['Method', 'TechnicalCommittee.propose'],
      ['Proposal', 'Dispatcher.dispatch_as_emergency_admin'],
      ['Runs', `unpause() on ${symbols(motion.managers)}`],
      ['Threshold', `${threshold(committee)} of ${committee} ayes`],
      ['Motion hash', motion.hash],
    ],
    confirm: 'Propose motion',
  });
  if (!ok) return;

  await revalidate(
    seat,
    (s) =>
      s.seats.length === committee &&
      !s.motions.includes(motion.hash) &&
      managers.every((a) => managerIn(s, a)?.paused)
  );
  log.set('Signing…', `TechnicalCommittee.propose(${motion.label})`);
  await signAsSeat(seat, bytes, events);
  await settle(reload, (s) => s.motions.includes(motion.hash));
  log.set(
    'Motion open',
    `${motion.label} is open as ${motion.hash} - vote (the proposer too) and close it in TC Voting.`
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

function pick(address: Address) {
  scope = 'one';
  picked = address;
  ackEl.checked = false;
  render();
  scopeSelect.focus();
}

function renderManagers() {
  const list: (Pick<Manager, 'symbol' | 'address'> & Partial<Manager>)[] =
    state?.managers ?? registry();
  const selected = state ? targets(state).map((m) => m.address) : [];
  const paused = state?.managers.filter((m) => m.paused).length ?? 0;
  managersCount.textContent = state
    ? paused
      ? `${paused} of ${list.length} paused`
      : `${list.length} live`
    : `${list.length} managers`;
  managersCount.className = !state
    ? 'badge'
    : paused
      ? 'badge is-bad'
      : 'badge is-ok';
  managersEl.replaceChildren(
    ...list.map((m) => {
      const item = el('div', 'manager');
      item.classList.toggle(
        'is-selected',
        scope === 'one' && selected.includes(m.address)
      );
      const id = el('div', 'manager-id');
      id.append(el('strong', undefined, m.symbol), addressValue(m.address));
      item.append(id);
      if (m.paused === undefined) {
        item.append(badge('Unknown'));
        return item;
      }
      if (!m.handedOver) item.append(badge('Not held', 'warn'));
      item.append(m.paused ? badge('Paused', 'bad') : badge('Live', 'ok'));
      if (!m.paused) {
        const choose = button('Pause…', 'btn-ghost btn-sm');
        choose.title = 'Choose ' + m.symbol + ' for a single pause';
        choose.setAttribute('aria-label', 'Choose ' + m.symbol + ' to pause');
        choose.disabled = pending;
        choose.addEventListener('click', () => pick(m.address));
        item.append(choose);
      }
      return item;
    })
  );
}

function renderStatus() {
  const errors = stateError
    ? [
        notice(
          state ? 'warn' : 'bad',
          state ? 'Showing the last known state' : 'NTT state unknown',
          errorText(stateError)
        ),
      ]
    : [];
  if (!state) {
    nttEl.replaceChildren(...errors, row('Bridges', badge('Unknown')));
    return;
  }
  const paused = state.managers.filter((m) => m.paused).length;
  const total = state.managers.length;
  const unheld = state.managers.filter((m) => !m.handedOver);
  const missing = drift(state);
  nttEl.replaceChildren(
    ...errors,
    row(
      'Bridges',
      paused === 0
        ? badge(`All ${total} live`, 'ok')
        : badge(`${paused} of ${total} paused`, 'bad')
    ),
    line('At block', '#' + state.block.toLocaleString('en-US')),
    line('Open motions', String(state.motions.length)),
    ...(unheld.length
      ? [
          notice(
            'warn',
            'Pauser not handed over',
            `The NttPauser is not the pauser of ${symbols(unheld)}; a pause fails on them.`
          ),
        ]
      : []),
    ...(missing.length
      ? [
          notice(
            'warn',
            'Seats missing from the pauser',
            `${missing.map((a) => shortAddress(a)).join(', ')} hold a seat but cannot pause. A setMember motion adds them.`
          ),
        ]
      : [])
  );
}

function renderWallet() {
  const member = signer && state ? memberOf(state, signer.address) : undefined;
  const verdict = !signer
    ? badge('')
    : !state
      ? badge(stateError ? 'Unverified' : 'Checking…')
      : isSeat(state, signer.account)
        ? badge('Committee seat', 'ok')
        : badge('Not a seat', 'bad');
  const rows: HTMLElement[] = [];
  if (signer) {
    const sender = evmSender(signer.address);
    if (signer.evm) {
      rows.push(line('Acts as', shortAddress(signer.account), signer.account));
    } else {
      rows.push(line('EVM sender', shortAddress(sender), sender));
    }
    rows.push(
      row(
        'Pauser',
        member === undefined
          ? badge(state ? 'Checking…' : 'Unknown')
          : member
            ? badge('Member', 'ok')
            : badge('Not a member', 'bad')
      )
    );
  }
  walletEl.replaceChildren(
    ...seatCard({
      seat: signer,
      verdict: verdict,
      idle: 'Status and motions are readable without a wallet. Connect the EVM or Substrate account that holds a seat to act.',
      rows: rows,
    })
  );
}

/** Why Review pause is unavailable, or nothing when it is ready. */
function pauseBlocker(): string | undefined {
  if (pending) return 'A transaction is in progress.';
  if (!state)
    return stateError
      ? 'NTT state could not be read. Refresh first.'
      : 'Reading NTT state…';
  if (stateError) return 'The last refresh failed. Refresh before pausing.';
  if (!targets(state).length) {
    if (scope === 'all') return 'Every manager is already paused.';
    return picked
      ? managerIn(state, picked)?.symbol + ' is already paused.'
      : 'Choose a manager to pause.';
  }
  if (!signer) return 'Connect a committee seat to continue.';
  if (!isSeat(state, signer.account))
    return 'The connected account does not hold a committee seat.';
  const member = memberOf(state, signer.address);
  if (member === undefined) return 'Checking pauser membership…';
  if (!member) return 'This seat is not a pauser member - it cannot pause.';
  if (!ackEl.checked) return 'Confirm you understand the consequences.';
  return undefined;
}

function renderSigner() {
  if (!signer || !state) {
    signerEl.replaceChildren();
    return;
  }
  const seat = isSeat(state, signer.account);
  const member = memberOf(state, signer.address);
  const sender = evmSender(signer.address);
  if (seat && member) {
    signerEl.replaceChildren(
      notice(
        'info',
        'Signing as a verified seat',
        `${shortAddress(signer.address)} holds a seat and may pause as ${shortAddress(sender)} at block #${state.block.toLocaleString('en-US')}.`
      )
    );
    return;
  }
  if (member === undefined && seat) {
    signerEl.replaceChildren();
    return;
  }
  const warn = !seat
    ? notice(
        'warn',
        'Not a committee seat',
        signer.evm
          ? `${shortAddress(signer.address)} acts as ${shortAddress(signer.account)}, which holds no seat.`
          : `${shortAddress(signer.address)} holds no seat.`
      )
    : notice(
        'warn',
        'Not a pauser member',
        `${shortAddress(signer.address)} holds a seat, but its EVM sender ${shortAddress(sender)} is not on the NttPauser. A setMember motion adds it.`
      );
  warn.querySelector('div')?.append(switchLink());
  signerEl.replaceChildren(warn);
}

function renderScope() {
  scopeAll.setAttribute('aria-pressed', String(scope === 'all'));
  scopeOne.setAttribute('aria-pressed', String(scope === 'one'));
  scopeAll.disabled = scopeOne.disabled = pending;
  scopeSelect.hidden = scope !== 'one';
  scopeSelect.disabled = pending;

  const options = (state?.managers ?? []).filter((m) => !m.paused);
  if (scope === 'one') {
    if (!picked || !options.some((m) => m.address === picked)) {
      picked = options[0]?.address;
    }
    scopeSelect.replaceChildren(
      ...options.map((m) => {
        const o = el('option', undefined, `${m.symbol} - ${m.address}`);
        o.value = m.address;
        o.selected = m.address === picked;
        return o;
      })
    );
  }

  const chosen = state ? targets(state) : [];
  const total = state?.managers.length ?? registry().length;
  if (scope === 'one') {
    const symbol = chosen[0]?.symbol;
    pauseTitle.textContent = symbol
      ? `Pause ${symbol} bridge`
      : 'Pause one bridge';
    scopeHint.textContent = options.length
      ? 'A drill or a single compromised leg: only this manager is paused.'
      : 'Every manager is already paused.';
    ackText.textContent = `I understand this pauses ${symbol ?? 'this'} NTT bridge on Hydration and only a committee motion can resume it.`;
  } else {
    pauseTitle.textContent = 'Pause all NTT bridges';
    scopeHint.textContent = state
      ? `${chosen.length} of ${total} managers are live and would be paused.`
      : `All ${total} Hydration managers.`;
    ackText.textContent =
      'I understand this pauses every NTT bridge on Hydration and only a committee motion can resume them.';
  }

  const managers = chosen.length
    ? chosen
    : scope === 'all'
      ? (state?.managers ?? [])
      : [];
  callsEl.replaceChildren(
    line('Contract', NTT_PAUSER + ' (NttPauser)'),
    line('Method', `pause(address[${managers.length}])`),
    line('Managers', managers.length ? symbols(managers) : '-'),
    line(
      'EVM calldata',
      managers.length ? pauseData(managers.map((m) => m.address)) : '-'
    ),
    line(
      'Substrate seat',
      "EVM.call from the seat's EVM sender, in Dispatcher.dispatch_with_fee_payer when that address is not bound"
    )
  );
}

function renderMotions() {
  const committee = state?.seats.length;
  if (committee) {
    motionsDesc.replaceChildren(
      'Proposing opens a ',
      el('code', undefined, 'TechnicalCommittee.propose'),
      ` that passes with ${threshold(committee)} of ${committee} ayes and unpauses as the EmergencyAdmin.`
    );
  }
  const blocked = pending
    ? 'A transaction is in progress.'
    : isSeatNow()
      ? undefined
      : 'Connect a committee seat to propose.';
  if (!state || !state.resume.length) {
    motionsEl.replaceChildren(
      motionRow({
        label: 'Resume paused bridges',
        code: 'dispatch_as_emergency_admin → unpause()',
        note: state ? 'Nothing is paused.' : undefined,
        status: state ? 'not-needed' : 'unknown',
        onPropose: () => undefined,
      })
    );
    return;
  }
  motionsEl.replaceChildren(
    ...state.resume.map((motion) =>
      motionRow({
        label: motion.label,
        code: `unpause() × ${motion.managers.length} as EmergencyAdmin`,
        note:
          motion.managers.length > 1
            ? symbols(motion.managers)
            : motion.managers[0].address,
        status: state!.motions.includes(motion.hash) ? 'open' : 'propose',
        blocked: blocked,
        onPropose: (control) => write(control, () => propose(motion)),
      })
    )
  );
}

function render() {
  renderStatus();
  renderScope();
  renderManagers();
  renderWallet();
  renderSigner();
  renderMotions();
  const blocker = pauseBlocker();
  pauseBtn.disabled = blocker !== undefined;
  whyEl.textContent = blocker ?? 'Opens a review. Nothing is signed yet.';
  ackEl.disabled = pending;
  refreshBtn.disabled = pending;
}

async function refresh() {
  const seq = ++loadSeq;
  try {
    const next = await loadState(signer ? [evmSender(signer.address)] : []);
    if (seq !== loadSeq) return;
    const changed = state?.managers.some(
      (m) => managerIn(next, m.address)?.paused !== m.paused
    );
    if (changed) ackEl.checked = false;
    state = next;
    stateError = undefined;
  } catch (e) {
    if (seq === loadSeq) stateError = e;
  }
  render();
}

function setScope(next: 'all' | 'one') {
  if (scope === next) return;
  scope = next;
  ackEl.checked = false;
  render();
}

scopeAll.addEventListener('click', () => setScope('all'));
scopeOne.addEventListener('click', () => setScope('one'));
scopeSelect.addEventListener('change', () => {
  picked = scopeSelect.value as Address;
  ackEl.checked = false;
  render();
});
refreshBtn.addEventListener('click', () => busy([refreshBtn], refresh));
ackEl.addEventListener('change', render);
pauseBtn.addEventListener('click', () => write(pauseBtn, pause));
wallet.subscribe(() => {
  const next = seatFromSession();
  const changed = seatChanged(signer, next);
  if (changed) ackEl.checked = false;
  signer = next;
  render();
  // Membership is read per sender: a new account needs its own read.
  if (
    changed &&
    signer &&
    state &&
    memberOf(state, signer.address) === undefined &&
    !pending
  ) {
    busy([refreshBtn], refresh);
  }
});

signer = seatFromSession();
render();
busy([refreshBtn], refresh);
