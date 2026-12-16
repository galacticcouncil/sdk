import { toHex } from '@polkadot-api/utils';

import { sendEvm } from '../../signers';
import { openWalletPicker } from '../../shared/shell';
import { activity, badge, busy, button, el, line, row } from '../../shared/ui';
import {
  networkName,
  Session,
  shortAddress,
  wallet,
} from '../../shared/wallet';
import { describe, DISPATCH, hydration } from '../dispatch/dispatch';
import {
  buildClose,
  buildVote,
  committeeSize,
  currentBlock,
  Gas,
  loadProposals,
  Member,
  memberOf,
  Proposal,
  voteOf,
} from './tc-voting';

const refreshBtn = document.getElementById('refresh') as HTMLButtonElement;
const walletEl = document.getElementById('wallet') as HTMLElement;
const proposalsEl = document.getElementById('proposals') as HTMLElement;
const countEl = document.getElementById('proposals-count') as HTMLElement;

const log = activity();

let member: Member | undefined;
let proposals: Proposal[] = [];
let block = 0;
let size: number | undefined;
let loaded = false;
/** Hash of the proposal a write is in flight for */
let pending: string | undefined;

const events = {
  onSubmit: (hash: string) =>
    log.set('Submitting…', 'Tx: ' + hydration.explorer + '/tx/' + hash),
  onConfirmed: (info: string) => log.set('Confirmed', info),
};

const fmt = (n: number) => n.toLocaleString('en-US');

const isEvm = (s: Session) => s.status === 'connected' && s.kind === 'evm';

const closable = (p: Proposal) => p.ayes.length >= p.threshold || block > p.end;

/** Sign a call after decoding it back and showing what it is. */
async function dispatch(
  bytes: Uint8Array,
  gas: bigint,
  expected?: 'vote' | 'close'
) {
  if (!member) {
    throw new Error('Connect the wallet first.');
  }
  const decoded = await describe(
    bytes,
    expected && 'TechnicalCommittee.' + expected
  );
  log.set('Signing…', decoded.label + ' ' + decoded.args);
  await sendEvm(
    hydration,
    { from: member.address, to: DISPATCH, data: toHex(bytes), gas },
    events
  );
}

/**
 * Re-read seat and proposal, re-check eligibility, then sign.
 *
 * - A wallet change during the reads aborts the write
 */
async function act(hash: string, action: 'aye' | 'nay' | 'close') {
  const s = wallet.snapshot();
  if (!isEvm(s))
    throw new Error('Connect the EVM account that holds your seat.');
  const [fresh, open, now] = await Promise.all([
    memberOf(s.address!),
    loadProposals(),
    currentBlock(),
  ]);
  if (wallet.snapshot().revision !== s.revision) {
    throw new Error('The wallet changed - check the proposal again.');
  }
  member = fresh;
  proposals = open;
  block = now;
  const p = proposals.find((x) => x.hash === hash);
  if (!p) throw new Error('The proposal is no longer open.');

  if (action === 'close') {
    if (!closable(p)) {
      throw new Error(
        'Threshold not reached and the voting period is still open.'
      );
    }
    await dispatch(buildClose(p), Gas.close, 'close');
  } else {
    if (!fresh.isMember)
      throw new Error('This account holds no committee seat.');
    if (voteOf(p, fresh) === action) {
      throw new Error(
        'You already voted ' + (action === 'aye' ? 'Aye.' : 'Nay.')
      );
    }
    await dispatch(buildVote(p, action === 'aye'), Gas.vote, 'vote');
  }
  await refresh();
}

function run(hash: string, action: 'aye' | 'nay' | 'close') {
  pending = hash;
  renderProposals();
  busy([refreshBtn], () => act(hash, action), {
    onError: log.error,
    done: () => {
      pending = undefined;
      renderProposals();
    },
  });
}

function renderWallet() {
  const s = wallet.snapshot();
  if (isEvm(s)) {
    const seat = !member
      ? badge('Checking…')
      : member.isMember
        ? badge('Member', 'ok')
        : badge('Not a member', 'bad');
    walletEl.replaceChildren(
      line('Account', shortAddress(s.address!), s.address),
      line('Acts as', shortAddress(s.account!), s.account),
      row('Seat', seat),
      line('Network', networkName(s))
    );
    return;
  }
  if (s.status === 'restoring') {
    walletEl.replaceChildren(el('p', 'hint', 'Restoring your wallet…'));
    return;
  }
  const substrate = s.status === 'connected';
  const connect = button(
    substrate ? 'Switch to an EVM wallet' : 'Connect wallet',
    'btn-ghost btn-block',
    'arrow-right'
  );
  connect.style.marginTop = '14px';
  connect.addEventListener('click', () => openWalletPicker({ kind: 'evm' }));
  walletEl.replaceChildren(
    el(
      'p',
      'hint',
      substrate
        ? 'The selected account is a Substrate account. Committee seats vote here through an EVM account.'
        : 'Proposals are readable without a wallet. Connect the EVM account that holds your seat to vote.'
    ),
    connect
  );
}

function tally(p: Proposal, seats: number) {
  const box = el('div', 'tally');
  const head = el('div', 'tally-head');
  const missing = Math.max(0, p.threshold - p.ayes.length);
  head.append(
    el('span', undefined, 'Committee votes'),
    el(
      'span',
      undefined,
      missing ? `${missing} more Aye needed` : 'Threshold reached'
    )
  );
  const bar = el('div', 'tally-bar');
  bar.setAttribute('role', 'img');
  const waiting = Math.max(0, seats - p.ayes.length - p.nays.length);
  bar.setAttribute(
    'aria-label',
    `${p.ayes.length} Aye, ${p.nays.length} Nay, ${waiting} pending of ${seats} seats`
  );
  for (let i = 0; i < seats; i++) {
    const cls =
      i < p.ayes.length
        ? 'is-aye'
        : i < p.ayes.length + p.nays.length
          ? 'is-nay'
          : '';
    bar.append(el('i', cls));
  }
  const legend = el('div', 'tally-legend');
  legend.append(
    el('span', 'is-aye', `${p.ayes.length} Aye`),
    el('span', 'is-nay', `${p.nays.length} Nay`),
    el('span', undefined, `${waiting} pending`)
  );
  box.append(head, bar, legend);
  return box;
}

function proposalCard(p: Proposal) {
  const s = wallet.snapshot();
  const card = el('article', 'proposal');
  card.append(
    el('p', 'overline', 'Proposal #' + p.index),
    el('h3', undefined, p.label)
  );

  const ended = block > p.end;
  card.append(
    line('Threshold', size ? `${p.threshold} of ${size}` : String(p.threshold)),
    line('Voting ends', 'Block ' + fmt(p.end) + (ended ? ' · ended' : '')),
    line('Hash', p.hash)
  );
  const mine = member && voteOf(p, member);
  if (member?.isMember) {
    card.append(
      row(
        'Your vote',
        mine === 'aye'
          ? badge('Aye', 'ok')
          : mine === 'nay'
            ? badge('Nay', 'bad')
            : badge('Not voted')
      )
    );
  }
  if (size && size >= p.ayes.length + p.nays.length) {
    card.append(tally(p, size));
  } else {
    card.append(line('Votes', `Aye ${p.ayes.length} · Nay ${p.nays.length}`));
  }

  const canClose = closable(p);
  card.append(
    el(
      'p',
      'proposal-note',
      p.ayes.length >= p.threshold
        ? 'The threshold is met - closing executes the call.'
        : canClose
          ? 'Voting ended below the threshold - closing rejects the proposal.'
          : 'Closing executes the proposal once it meets the threshold. It is still open for votes.'
    )
  );

  const evm = isEvm(s);
  const seat = evm && !!member?.isMember;
  const busyNow = pending !== undefined;
  const actions = el('div', 'actions');
  const close = button('Close proposal', 'btn-ghost btn-sm');
  close.disabled = busyNow || !evm || !canClose;
  close.title = !evm
    ? 'Connect an EVM wallet to close'
    : canClose
      ? 'Execute or reject now that the vote is decided'
      : 'Threshold not reached and the voting period is still open';
  const nay = button('Vote Nay', 'btn-ghost');
  const aye = button('Vote Aye', 'btn-primary');
  nay.disabled = busyNow || !seat || mine === 'nay';
  aye.disabled = busyNow || !seat || mine === 'aye';
  if (!seat) {
    nay.title = aye.title = evm
      ? 'This account holds no committee seat'
      : 'Connect the EVM account that holds your seat';
  }
  if (pending === p.hash) card.classList.add('is-pending');
  close.addEventListener('click', () => run(p.hash, 'close'));
  nay.addEventListener('click', () => run(p.hash, 'nay'));
  aye.addEventListener('click', () => run(p.hash, 'aye'));
  actions.append(close, el('span', 'spacer'), nay, aye);
  card.append(actions);
  return card;
}

function renderProposals() {
  if (!loaded) return;
  countEl.replaceChildren(
    badge(proposals.length ? proposals.length + ' active' : 'None open')
  );
  if (!proposals.length) {
    proposalsEl.replaceChildren(el('p', 'hint', 'No open proposals.'));
    return;
  }
  proposalsEl.replaceChildren(...proposals.map(proposalCard));
}

async function refresh() {
  if (!loaded) proposalsEl.replaceChildren(el('p', 'hint', 'Loading…'));
  [proposals, block, size] = await Promise.all([
    loadProposals(),
    currentBlock(),
    committeeSize().catch(() => undefined),
  ]);
  loaded = true;
  await loadMember();
  renderProposals();
}

/** Seat of the selected account; ignores answers for a stale session. */
async function loadMember() {
  const s = wallet.snapshot();
  if (!isEvm(s)) {
    member = undefined;
    renderWallet();
    return;
  }
  if (member?.address !== s.address) {
    member = undefined;
    renderWallet();
  }
  const fresh = await memberOf(s.address!);
  if (wallet.snapshot().revision !== s.revision) return;
  member = fresh;
  renderWallet();
}

wallet.subscribe(() => {
  renderWallet();
  renderProposals();
  loadMember().then(renderProposals).catch(log.error);
});
refreshBtn.addEventListener('click', () =>
  busy([refreshBtn], refresh, { onError: log.error })
);

renderWallet();
busy([refreshBtn], refresh, { onError: log.error });
