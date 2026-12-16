import { h160 } from '@galacticcouncil/common';

import { signSubstrate } from '../../signers';
import { openWalletPicker } from '../../shared/shell';
import {
  activity,
  badge,
  busy,
  button,
  el,
  line,
  notice,
  review,
} from '../../shared/ui';
import { sameAccount, shortAddress, wallet } from '../../shared/wallet';
import {
  fmt,
  fundGas,
  hydration,
  meta,
  scan,
  Scan,
  stranded,
  sweep,
} from './rescue';

const { isEvmAddress } = h160;

const form = document.getElementById('scan-form') as HTMLFormElement;
const addressEl = document.getElementById('address') as HTMLInputElement;
const scanBtn = document.getElementById('submit') as HTMLButtonElement;
const resultEl = document.getElementById('result') as HTMLElement;

const log = activity();

/** Last scan, re-rendered when the wallet changes. */
let current: { owner: string; state: Scan } | undefined;
/** Bumped per scan; older answers are dropped. */
let scanId = 0;
let writing = false;

const events = {
  onSubmit: (hash: string) =>
    log.set('Submitting…', 'Tx: ' + hydration.explorer + '/extrinsic/' + hash),
  onConfirmed: (info: string) => log.set('Confirmed', info),
  onInfo: (text: string) => log.set('Retrying…', text),
};

/** Why the session cannot sign for `owner`, if it cannot. */
function signerBlocker(owner: string): string | undefined {
  const s = wallet.snapshot();
  if (s.status !== 'connected') {
    return `Connect ${shortAddress(owner)} with a Substrate wallet to recover.`;
  }
  if (s.kind !== 'substrate' || !sameAccount(s.address, owner)) {
    return `Recovery needs the original owner ${shortAddress(owner)}. The selected account is ${shortAddress(s.address!)}.`;
  }
  return undefined;
}

function signerRow(owner: string) {
  const blocked = signerBlocker(owner);
  const box = el('div', 'signer-row');
  if (!blocked) {
    box.append(
      notice(
        'info',
        'Signing as the owner',
        'The selected Substrate account matches the scanned address.'
      )
    );
    return box;
  }
  const s = wallet.snapshot();
  box.append(notice('warn', 'Owner signature required', blocked));
  const actions = el('div', 'actions');
  const pick = button(
    s.status === 'connected' ? 'Switch account' : 'Connect wallet',
    'btn-ghost btn-sm',
    'arrow-right'
  );
  pick.addEventListener('click', () => openWalletPicker({ kind: 'substrate' }));
  actions.append(pick);
  box.append(actions);
  return box;
}

function statusBadge(owner: string, state: Scan) {
  if (state.bound) return badge('Bound', 'bad');
  if (isEvmAddress(owner)) return badge('EVM-controlled', 'info');
  if (!state.held.length) return badge('Nothing found');
  if (state.held.every((h) => !h.ok)) return badge('Sweep blocked', 'warn');
  return badge('Funds found', 'ok');
}

function summaryCard(owner: string, state: Scan) {
  const card = el('section', 'card');
  const head = el('div', 'card-head');
  head.append(
    el('h2', undefined, 'Phantom account'),
    statusBadge(owner, state)
  );
  card.append(
    head,
    line('EVM address', state.h160),
    line('Phantom address', state.account),
    line('Binding', state.bound ? 'Bound' : 'Unbound'),
    line('Gas paid in', meta(state.feeAsset).symbol)
  );
  if (!state.held.length) {
    card.append(
      el('p', 'card-desc', 'Holds nothing - there is nothing to rescue here.')
    );
    return card;
  }
  state.held.forEach(({ id, free }) => {
    const { symbol, decimals } = meta(id);
    card.append(
      line('Available ' + symbol, fmt(free, decimals) + ' ' + symbol)
    );
  });
  return card;
}

function renderGas(owner: string, state: Scan, card: HTMLElement) {
  const failing = state.held.filter((h) => !h.ok);
  if (!failing.length) {
    return;
  }

  const { symbol, decimals } = meta(state.feeAsset);
  const box = notice(
    'warn',
    `${failing.length} of ${state.held.length} sweeps would fail right now`,
    `The phantom account pays its own gas in ${symbol} - most often it ` +
      `cannot cover it. Top it up, then scan again.`
  );
  const body = box.lastElementChild!;
  failing.forEach(({ id, reason }) =>
    body.append(el('p', 'hint', `${meta(id).symbol}: ${reason}`))
  );

  const row = el('div', 'topup');
  const input = el('input');
  input.type = 'text';
  input.inputMode = 'decimal';
  input.placeholder = `${symbol} amount`;
  input.setAttribute(
    'aria-label',
    `${symbol} amount to send to the phantom account`
  );
  const send = button(`Send ${symbol}`, 'btn-ghost');
  send.disabled = writing || !!signerBlocker(owner);
  send.addEventListener('click', () =>
    write([send], async () => {
      const amount = BigInt(Math.round(Number(input.value) * 10 ** decimals));
      if (amount <= 0n) {
        throw new Error('Enter an amount.');
      }
      requireOwner(owner);
      log.set('Funding…', `${input.value} ${symbol}`);
      await signSubstrate(
        await fundGas(owner, state.feeAsset, amount),
        hydration,
        events
      );
      await refresh(owner);
    })
  );
  row.append(input, send);
  body.append(row);
  card.append(box);
}

function renderSweeps(owner: string, state: Scan, card: HTMLElement) {
  card.append(
    notice(
      'warn',
      'Sweeping is irreversible',
      'After a sweep, you can never bind this Substrate account to its EVM ' +
        'address. Future deposits to the phantom account will need another sweep.'
    )
  );

  // The fee asset goes last: every other sweep is paid out of it, and its
  // own sweep leaves only the gas refund behind.
  const ordered = [...state.held].sort(
    (a, b) => Number(a.id === state.feeAsset) - Number(b.id === state.feeAsset)
  );

  const list = el('div');
  list.style.marginTop = '8px';
  const blocked = signerBlocker(owner);
  ordered.forEach(({ id, free, ok, reason }) => {
    const { symbol, decimals } = meta(id);
    const isFeeAsset = id === state.feeAsset;
    const item = el('div', 'sweep');
    const text = el('div');
    // `transfer_all` moves whatever is free once gas is withdrawn, so the
    // fee asset lands short of `free` by the charge - the label says so.
    text.append(
      el('strong', undefined, `${fmt(free, decimals)} ${symbol}`),
      el(
        'span',
        'hint',
        !ok
          ? 'Unavailable: ' + (reason ?? 'the dry run failed')
          : isFeeAsset
            ? 'Fee asset - sweep it last. Gas reduces the amount received.'
            : 'Ready to sweep to the owner.'
      )
    );
    const go = button('Review sweep', 'btn-primary', 'arrow-right');
    go.disabled = writing || !ok || !!blocked;
    go.addEventListener('click', () =>
      write([go], () => reviewSweep(owner, state, id))
    );
    item.append(text, go);
    list.append(item);
  });
  card.append(list, signerRow(owner));
  const foot = el('div', 'card-foot');
  foot.append(el('span', 'hint', 'Gas is deducted from the balance.'));
  card.append(foot);
}

function requireOwner(owner: string) {
  const blocked = signerBlocker(owner);
  if (blocked) throw new Error(blocked);
}

/**
 * Review one sweep, then sign it as the owner.
 *
 * - A wallet change during the review aborts the signature
 */
async function reviewSweep(owner: string, state: Scan, id: number) {
  requireOwner(owner);
  const { symbol, decimals } = meta(id);
  const held = state.held.find((h) => h.id === id)!;
  const isFeeAsset = id === state.feeAsset;
  const revision = wallet.snapshot().revision;
  const ok = await review({
    title: `Sweep ${symbol}?`,
    lede: 'Your wallet will ask you to sign one transaction as the original owner.',
    rows: [
      ['Network', 'Hydration'],
      ['Signer', 'Substrate · ' + shortAddress(owner, 8, 8)],
      ['From', state.account],
      ['To', owner],
      [
        'Amount',
        `${fmt(held.free, decimals)} ${symbol}` +
          (isFeeAsset ? ' less gas' : ''),
      ],
    ],
    warning: {
      title: 'Sweeping is irreversible',
      text: 'This account can never be bound to its EVM address afterwards. Later phantom deposits may need another sweep.',
    },
    confirm: 'Sign sweep',
  });
  if (!ok) return;
  if (wallet.snapshot().revision !== revision) {
    throw new Error(
      'The wallet changed during review - review the sweep again.'
    );
  }
  requireOwner(owner);
  log.set('Sweeping…', `${symbol} → ${owner}`);
  await signSubstrate(await sweep(owner, id), hydration, events);
  await refresh(owner);
}

function renderEvmOwner(card: HTMLElement) {
  card.append(
    notice(
      'info',
      'Nothing is stranded',
      'This is an evm address. Its account above is the one it already ' +
        'controls - anything sent to the address is spendable from the ' +
        'evm wallet directly, nothing is stranded. Phantom rescue is for a ' +
        'substrate account whose deposits landed on its truncated address: ' +
        'scan with that substrate address instead.'
    )
  );
}

function renderBound(card: HTMLElement) {
  card.append(
    notice(
      'bad',
      'Unrecoverable',
      'This address is bound, so it resolves to itself rather than to the ' +
        'phantom account. Nothing can address the phantom any more and its ' +
        'account id has no key to sign with - whatever it holds is ' +
        'unrecoverable. Sweeping is disabled: it would move this account’s ' +
        'own balance instead.'
    )
  );
}

function render() {
  if (!current) {
    resultEl.replaceChildren();
    return;
  }
  const { owner, state } = current;
  const card = summaryCard(owner, state);
  if (state.held.length) {
    if (state.bound) {
      renderBound(card);
    } else if (isEvmAddress(owner)) {
      renderEvmOwner(card);
    } else {
      renderGas(owner, state, card);
      renderSweeps(owner, state, card);
    }
  }
  resultEl.replaceChildren(card);
}

function write(controls: HTMLButtonElement[], job: () => Promise<void>) {
  writing = true;
  render();
  return busy(controls, job, {
    onError: log.error,
    done: () => {
      writing = false;
      render();
    },
  });
}

async function load(owner: string) {
  const id = ++scanId;
  const state = await scan(owner);
  if (id !== scanId) return;
  current = { owner, state };
  render();
}

/**
 * Re-scan after a confirmed transaction, keeping the status log.
 *
 * Verdicts are per scan: sweeping the fee asset clears the phantom's fee
 * currency, so what the other buttons promised may no longer hold.
 */
async function refresh(owner: string) {
  log.set('Rescanning…');
  await load(owner);
}

async function run(owner: string) {
  current = undefined;
  resultEl.replaceChildren();
  log.clear();
  await load(owner);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const owner = addressEl.value.trim();
  if (!owner) {
    addressEl.setAttribute('aria-invalid', 'true');
    addressEl.focus();
    return;
  }

  // Reject anything that isn't an address before touching the chain.
  try {
    stranded(owner);
  } catch {
    addressEl.setAttribute('aria-invalid', 'true');
    log.set('Failed', 'Not a valid substrate or evm address.');
    return;
  }
  addressEl.removeAttribute('aria-invalid');

  busy([scanBtn], () => run(owner), { onError: log.error });
});

wallet.subscribe(render);
