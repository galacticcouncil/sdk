import { toHex } from '@polkadot-api/utils';

import { sendEvm } from '../../signers';
import { openWalletPicker } from '../../shared/shell';
import {
  activity,
  badge,
  busy,
  button,
  el,
  errorText,
  line,
  review,
} from '../../shared/ui';
import {
  networkName,
  Session,
  shortAddress,
  wallet,
} from '../../shared/wallet';
import {
  buildCall,
  describe,
  DISPATCH,
  DISPATCH_GAS,
  hydration,
  previewCall,
} from './dispatch';

const form = document.getElementById('dispatch-form') as HTMLFormElement;
const calldataEl = document.getElementById('calldata') as HTMLTextAreaElement;
const gasEl = document.getElementById('gas') as HTMLInputElement;
const wrapEl = document.getElementById('wrap') as HTMLInputElement;
const decodeBtn = document.getElementById('decode') as HTMLButtonElement;
const dispatchBtn = document.getElementById('dispatch') as HTMLButtonElement;
const decodedEl = document.getElementById('decoded') as HTMLElement;
const decodedBadge = document.getElementById('decoded-badge') as HTMLElement;
const previewEl = document.getElementById('preview') as HTMLElement;
const hintEl = document.getElementById('dispatch-hint') as HTMLElement;
const walletEl = document.getElementById('wallet') as HTMLElement;

const log = activity();

gasEl.value = DISPATCH_GAS.toString();

/** Inputs the shown decode belongs to; any edit invalidates it. */
let decodedFor: string | undefined;

const inputsKey = () =>
  [calldataEl.value.trim(), gasEl.value, wrapEl.checked].join('|');

const events = {
  onSubmit: (hash: string) =>
    log.set('Submitting…', 'Tx: ' + hydration.explorer + '/tx/' + hash),
  onConfirmed: (info: string) => log.set('Confirmed', info),
};

/** Why the session cannot sign a dispatch, if it cannot. */
function blocker(s: Session): string | undefined {
  if (s.status !== 'connected') return 'Connect an EVM wallet to sign.';
  if (s.kind !== 'evm') {
    return 'Dispatch signs with an EVM account. Switch to an EVM wallet.';
  }
  return undefined;
}

function renderWallet(s: Session) {
  if (s.status === 'connected' && s.kind === 'evm') {
    walletEl.replaceChildren(
      line('Wallet', s.providerName ?? '—'),
      line('Account', shortAddress(s.address!), s.address),
      line('Acts as', shortAddress(s.account!), s.account),
      line('Network', networkName(s))
    );
  } else if (s.status === 'restoring') {
    walletEl.replaceChildren(el('p', 'hint', 'Restoring your wallet…'));
  } else {
    const substrate = s.status === 'connected';
    const connect = button(
      substrate ? 'Switch to an EVM wallet' : 'Connect wallet',
      'btn-ghost btn-block',
      'arrow-right'
    );
    connect.addEventListener('click', () => openWalletPicker({ kind: 'evm' }));
    walletEl.replaceChildren(
      el(
        'p',
        'hint',
        substrate
          ? 'The selected account is a Substrate account. Dispatch needs an EVM wallet.'
          : 'No EVM wallet connected. Decoding works without one.'
      ),
      connect
    );
    connect.style.marginTop = '14px';
  }
  renderAction(s);
}

function renderAction(s = wallet.snapshot()) {
  const fresh = decodedFor !== undefined && decodedFor === inputsKey();
  const blocked = blocker(s);
  dispatchBtn.disabled = !fresh || !!blocked;
  hintEl.textContent = blocked ?? 'Check all arguments before signing.';
}

function invalidate() {
  if (decodedFor === undefined || decodedFor === inputsKey()) return;
  decodedFor = undefined;
  decodedEl.hidden = true;
  previewEl.replaceChildren();
  renderAction();
}

async function decode() {
  const calldata = calldataEl.value.trim();
  if (!calldata) {
    calldataEl.setAttribute('aria-invalid', 'true');
    calldataEl.focus();
    return;
  }
  calldataEl.removeAttribute('aria-invalid');
  const key = inputsKey();
  decodedFor = undefined;
  decodedEl.hidden = false;
  decodedBadge.replaceChildren(badge('Decoding…'));
  previewEl.replaceChildren();
  renderAction();
  try {
    const d = await previewCall(calldata);
    if (key !== inputsKey()) return;
    const rows = [line('Method', d.label), line('Arguments', d.args)];
    if (d.propose) {
      rows.push(
        line('Threshold', String(d.propose.threshold)),
        line('Length bound', String(d.propose.lengthBound)),
        line(
          'Proposal',
          d.propose.proposal +
            (d.propose.calls !== null ? ` (${d.propose.calls} calls)` : '')
        ),
        line('Proposal hash', d.propose.proposalHash)
      );
    }
    previewEl.replaceChildren(...rows);
    decodedBadge.replaceChildren(badge('Decoded', 'ok'));
    decodedFor = key;
  } catch (e) {
    if (key !== inputsKey()) return;
    decodedBadge.replaceChildren(badge('Failed', 'bad'));
    previewEl.replaceChildren(el('p', 'hint', errorText(e)));
  }
  renderAction();
}

/**
 * Review, then sign the pasted call.
 *
 * - The final bytes (wrapped or not) are decoded back before the review
 * - Wallet or input changes during the review abort the signature
 */
async function dispatch() {
  const s = wallet.snapshot();
  const blocked = blocker(s);
  if (blocked) throw new Error(blocked);
  const key = inputsKey();
  const bytes = buildCall(calldataEl.value, wrapEl.checked);
  const gas = BigInt(gasEl.value || DISPATCH_GAS.toString());
  const decoded = await describe(bytes);

  const ok = await review({
    title: 'Dispatch this call?',
    lede: 'Your wallet will ask you to sign one transaction to the dispatch precompile.',
    rows: [
      ['Network', 'Hydration'],
      ['Signer', 'EVM · ' + shortAddress(s.address!)],
      ['Acts as', shortAddress(s.account!)],
      ['Method', decoded.label],
      ['Arguments', decoded.args],
      [
        'Wrapper',
        wrapEl.checked ? 'Dispatcher.dispatch_with_extra_gas' : 'None',
      ],
      ['Gas limit', gas.toString()],
      ['Target', DISPATCH],
      ['Call data', toHex(bytes)],
    ],
    confirm: 'Sign dispatch',
  });
  if (!ok) return;

  if (wallet.snapshot().revision !== s.revision || key !== inputsKey()) {
    throw new Error(
      'The wallet or the call changed during review - review it again.'
    );
  }
  log.set('Signing…', decoded.label + ' ' + decoded.args);
  await sendEvm(
    hydration,
    { from: s.address!, to: DISPATCH, data: toHex(bytes), gas: gas },
    events
  );
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  busy([decodeBtn], decode, { onError: log.error });
});
dispatchBtn.addEventListener('click', () =>
  busy([dispatchBtn], dispatch, { onError: log.error, done: renderAction })
);
[calldataEl, gasEl].forEach((input) =>
  input.addEventListener('input', invalidate)
);
wrapEl.addEventListener('change', invalidate);

wallet.subscribe(renderWallet);
renderWallet(wallet.snapshot());
