import {
  AnyChain,
  AnyEvmChain,
  CallType,
  EvmParachain,
  SolanaChain,
  SuiChain,
} from '@galacticcouncil/xc-core';
import { Call, EvmCall } from '@galacticcouncil/xc-sdk';
import { h160 } from '@galacticcouncil/common';

import {
  sendForced,
  signEvm,
  signSolanaAll,
  signSubstrate,
  signSui,
} from '../../signers';
import { icon } from '../../shared/icons';
import { openWalletPicker } from '../../shared/shell';
import {
  activity,
  badge,
  busy,
  button,
  el,
  errorText,
  line,
  notice,
  review,
} from '../../shared/ui';
import { sameAccount, shortAddress, wallet } from '../../shared/wallet';
import { buildClaim, isValidPayer, NttClaim, readVaa, simulate } from './claim';

const { isEvmAddress } = h160;

const form = document.getElementById('claim-form') as HTMLFormElement;
const vaaEl = document.getElementById('vaa') as HTMLTextAreaElement;
const readBtn = document.getElementById('submit') as HTMLButtonElement;
const resultEl = document.getElementById('result') as HTMLElement;

const log = activity();

const events = {
  onSubmit: (hash: string) => log.set('Submitting…', 'Tx: ' + hash),
  onConfirmed: (info: string) => log.set('Confirmed', info),
};

type PayerKind = 'evm' | 'substrate' | 'solana' | 'sui';

type Phantom = {
  solana?: { connect(): Promise<{ publicKey: { toString(): string } }> };
  sui?: unknown;
};

const phantom = () => (window as unknown as { phantom?: Phantom }).phantom;

/** Which platform signs for `payer` on `chain`. */
function payerKind(chain: AnyChain, payer: string): PayerKind {
  if (chain instanceof SolanaChain) return 'solana';
  if (chain instanceof SuiChain) return 'sui';
  if (chain instanceof EvmParachain && !isEvmAddress(payer)) return 'substrate';
  return 'evm';
}

/** Session account that can pay on `chain`, if the session has one. */
function sessionPayer(chain: AnyChain): string | undefined {
  const s = wallet.snapshot();
  if (s.status !== 'connected' || !s.address) return undefined;
  if (chain instanceof EvmParachain) return s.address;
  if ((chain.isEvmChain() || chain.isEvmParachain()) && s.kind === 'evm') {
    return s.address;
  }
  return undefined;
}

/** Why `payer` cannot sign on `chain` right now, if it cannot. */
function signerBlocker(chain: AnyChain, payer: string): string | undefined {
  if (!payer) return 'Enter the account that pays the gas.';
  if (!isValidPayer(chain, payer)) {
    return 'Not a valid payer address for ' + chain.name + '.';
  }
  const kind = payerKind(chain, payer);
  if (kind === 'solana') {
    return phantom()?.solana ? undefined : 'Install Phantom to pay on Solana.';
  }
  if (kind === 'sui') {
    return phantom()?.sui ? undefined : 'Install Phantom to pay on Sui.';
  }
  const s = wallet.snapshot();
  if (
    s.status !== 'connected' ||
    s.kind !== kind ||
    !sameAccount(s.address, payer)
  ) {
    return (
      `Select ${shortAddress(payer)} as a${kind === 'evm' ? 'n EVM' : ' Substrate'} ` +
      'account to sign.'
    );
  }
  return undefined;
}

type Explained = {
  title: string;
  health: 'warn' | 'bad' | 'info';
  limits?: boolean;
};

/** Name a read error or a simulated revert so each case reads apart. */
function explain(message: string, simulated: boolean): Explained {
  if (/has no signed vaa yet/i.test(message)) {
    return { title: 'Guardians have not signed yet', health: 'warn' };
  }
  if (
    /not configured here|No ntt deployment|not supported here/i.test(message)
  ) {
    return { title: 'Unsupported destination', health: 'bad' };
  }
  if (/Not a signed ntt transfer/i.test(message)) {
    return { title: 'Not an NTT transfer', health: 'bad' };
  }
  if (/already delivered/i.test(message)) {
    return { title: 'Already delivered', health: 'info' };
  }
  if (/NotEnoughCapacity/.test(message)) {
    return { title: 'Temporary capacity limit', health: 'warn', limits: true };
  }
  if (/MintLimitReached/.test(message)) {
    return { title: 'Hydration limit reached', health: 'warn', limits: true };
  }
  return {
    title: simulated ? 'Simulation reverted' : 'Could not read the transfer',
    health: 'bad',
  };
}

function explained(message: string, simulated: boolean) {
  const info = explain(message, simulated);
  const box = notice(info.health, info.title, message);
  if (info.limits) {
    const link = el('a', 'arrow-link');
    link.href = '/apps/breakers/';
    link.textContent = 'Check bridge limits';
    link.style.marginTop = '8px';
    box.lastElementChild!.append(link);
  }
  return box;
}

/** Sign whatever the claim built, on the chain it targets. */
async function send(claim: NttClaim, calls: Call | Call[], force: boolean) {
  const { chain } = claim;

  // Solana posts the vaa to the core bridge before the manager can release,
  // so it is several transactions - bundled, since a partial run leaves the
  // claim half done.
  if (chain instanceof SolanaChain) {
    const bundle = Array.isArray(calls) ? calls : [calls];
    log.set('Signing…', bundle.length + ' txs as one bundle');
    return signSolanaAll(bundle, chain, events);
  }

  const call = Array.isArray(calls) ? calls[0] : calls;
  if (call.type === CallType.Sui) {
    log.set('Signing…', '1 ptb');
    return signSui(call, chain, events);
  }
  if (call.type === CallType.Substrate) {
    log.set('Signing…', 'EVM.call dispatch');
    return signSubstrate(call, chain as EvmParachain, events);
  }

  const evm = call as EvmCall;
  if (force) {
    log.set('Forcing…', 'Sending anyway - spends gas, mints nothing.');
    return sendForced(evm, chain as AnyEvmChain, events);
  }
  log.set('Signing…', 'receiveMessage on ' + evm.to);
  return signEvm(evm, chain as AnyEvmChain, events);
}

function methodLabel(claim: NttClaim, calls: Call | Call[]) {
  if (claim.chain instanceof SolanaChain) {
    const n = Array.isArray(calls) ? calls.length : 1;
    return `Solana bundle · ${n} transaction${n === 1 ? '' : 's'}`;
  }
  const call = Array.isArray(calls) ? calls[0] : calls;
  if (call.type === CallType.Sui) return 'Sui programmable transaction';
  if (call.type === CallType.Substrate) return 'EVM.call · receiveMessage';
  return 'receiveMessage · ' + (call as EvmCall).to;
}

function renderClaim(claim: NttClaim) {
  const { chain } = claim;
  const isEvm = chain.isEvmChain() || chain.isEvmParachain();

  const card = el('section', 'card');
  const head = el('div', 'card-head');
  head.append(
    el('h2', undefined, 'Transfer details'),
    badge('Message signed', 'ok')
  );
  card.append(
    head,
    line('Destination', chain.name),
    line('Recipient', claim.recipient),
    line('Amount', claim.amount)
  );
  const more = el('details', 'disclosure');
  const summary = el('summary', undefined, 'Message and manager');
  summary.append(icon('chevron-down'));
  more.append(summary);
  const moreRows = el('div');
  moreRows.append(
    line('Message', claim.id),
    line('Manager', claim.ntt.manager)
  );
  more.append(moreRows);
  card.append(more);

  // Payer
  const field = el('div', 'field');
  field.style.marginTop = '6px';
  const fieldHead = el('div', 'field-head');
  const label = el('label', 'label', 'Gas payer');
  label.htmlFor = 'payer';
  const fill = el('button', 'link-btn');
  fill.type = 'button';
  fieldHead.append(label, fill);
  const payerEl = el('input', 'mono-input');
  payerEl.id = 'payer';
  payerEl.type = 'text';
  payerEl.autocomplete = 'off';
  payerEl.spellcheck = false;
  payerEl.placeholder =
    chain instanceof EvmParachain
      ? '0x… (EVM) or 7… / 5… (Substrate)'
      : 'Address on ' + chain.name;
  payerEl.setAttribute('aria-describedby', 'payer-hint');
  const hint = el(
    'p',
    'hint',
    `Sign with this account on ${chain.name}. The recipient stays the same.`
  );
  hint.id = 'payer-hint';
  field.append(fieldHead, payerEl, hint);
  card.append(field);

  // Expert override - evm destinations only
  let overrideEl: HTMLInputElement | undefined;
  if (isEvm) {
    const override = el('label', 'check');
    override.style.marginTop = '4px';
    overrideEl = el('input');
    overrideEl.type = 'checkbox';
    override.append(
      overrideEl,
      el(
        'span',
        'hint',
        'Expert: send even if the simulation reverts. I accept that this spends gas, mints nothing, and leaves the message replayable.'
      )
    );
    card.append(override);
  }

  const simEl = el('div');
  const signerEl = el('div', 'signer-row');
  card.append(simEl, signerEl);

  const foot = el('div', 'card-foot');
  const go = button('Review claim', 'btn-primary', 'arrow-right');
  foot.append(
    el(
      'span',
      'assure',
      isEvm ? 'Simulation before signing' : 'Review before signing'
    ),
    go
  );
  foot.firstElementChild!.prepend(icon('shield'));
  card.append(foot);
  resultEl.replaceChildren(card);

  /** Set while the payer field mirrors the session account. */
  let fromSession = false;

  const update = () => {
    const s = wallet.snapshot();
    const candidate = sessionPayer(chain);
    if (fromSession || !payerEl.value) {
      payerEl.value = candidate ?? '';
      fromSession = !!candidate;
    }
    if (chain instanceof SolanaChain) {
      fill.textContent = 'Use Phantom';
      fill.hidden = !phantom()?.solana;
    } else if (chain instanceof SuiChain) {
      fill.hidden = true;
    } else {
      fill.textContent = candidate
        ? 'Use connected account'
        : s.status === 'connected'
          ? 'Switch wallet'
          : 'Connect wallet';
      fill.hidden = false;
    }
    const blocked = signerBlocker(chain, payerEl.value.trim());
    signerEl.replaceChildren();
    if (blocked && payerEl.value.trim()) {
      signerEl.append(notice('warn', 'Signer needed', blocked));
    }
    go.disabled = !!blocked;
    payerEl.removeAttribute('aria-invalid');
  };

  fill.addEventListener('click', async () => {
    if (chain instanceof SolanaChain) {
      try {
        const { publicKey } = await phantom()!.solana!.connect();
        payerEl.value = publicKey.toString();
        fromSession = false;
      } catch (e) {
        log.error(e);
      }
      update();
      return;
    }
    const candidate = sessionPayer(chain);
    if (candidate) {
      payerEl.value = candidate;
      fromSession = true;
      update();
      return;
    }
    openWalletPicker(chain instanceof EvmParachain ? {} : { kind: 'evm' });
  });
  payerEl.addEventListener('input', () => {
    fromSession = false;
    simEl.replaceChildren();
    update();
  });
  overrideEl?.addEventListener('change', () => simEl.replaceChildren());

  const unsubscribe = wallet.subscribe(() => {
    if (!card.isConnected) {
      unsubscribe();
      return;
    }
    update();
  });

  go.addEventListener('click', () =>
    busy(
      [go, readBtn],
      async () => {
        const payer = payerEl.value.trim();
        if (!isValidPayer(chain, payer)) {
          payerEl.setAttribute('aria-invalid', 'true');
          throw new Error('Not a valid payer address for ' + chain.name + '.');
        }
        const blocked = signerBlocker(chain, payer);
        if (blocked) throw new Error(blocked);
        const revision = wallet.snapshot().revision;

        log.set('Building…', claim.amount + ' → ' + claim.recipient);
        const calls = await buildClaim(claim, payer);

        // A revert blocks the ordinary path; only the acknowledged override
        // sends it anyway.
        let reason: string | undefined;
        const call = Array.isArray(calls) ? calls[0] : calls;
        const evmPath = isEvm && call.type !== CallType.Substrate;
        if (evmPath) {
          reason = await simulate(call as EvmCall, chain as AnyEvmChain);
          simEl.replaceChildren();
          if (reason) {
            simEl.append(explained(reason, true));
            if (!overrideEl?.checked) return;
          }
        }

        const ok = await review({
          title: 'Complete this claim?',
          lede: 'Your wallet will ask you to sign. The signed message fixes the recipient and amount.',
          rows: [
            ['Network', chain.name],
            [
              'Payer',
              payerKind(chain, payer).toUpperCase() +
                ' · ' +
                shortAddress(payer, 8, 6),
            ],
            ['Recipient', claim.recipient],
            ['Amount', claim.amount],
            ['Message', claim.id],
            ['Method', methodLabel(claim, calls)],
            [
              'Simulation',
              !evmPath
                ? 'Not available for this path'
                : reason
                  ? 'Reverts'
                  : 'Passed',
            ],
          ],
          warning: reason
            ? {
                title: 'Sending a reverting claim',
                text: 'It spends gas, mints nothing, and the message stays replayable.',
              }
            : undefined,
          confirm: reason ? 'Send anyway' : 'Sign claim',
          danger: !!reason,
        });
        if (!ok) return;
        if (
          wallet.snapshot().revision !== revision ||
          payerEl.value.trim() !== payer
        ) {
          throw new Error(
            'The wallet or payer changed during review - review the claim again.'
          );
        }
        await send(claim, calls, !!reason);
        log.set('Claimed', claim.id);
      },
      { onError: log.error, done: update }
    )
  );

  update();
}

async function run(input: string) {
  resultEl.replaceChildren();
  log.clear();
  try {
    renderClaim(await readVaa(input));
  } catch (e) {
    const card = el('section', 'card');
    card.append(explained(errorText(e), false));
    resultEl.replaceChildren(card);
    throw e;
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = vaaEl.value.trim();
  if (!input) {
    vaaEl.setAttribute('aria-invalid', 'true');
    vaaEl.focus();
    return;
  }
  vaaEl.removeAttribute('aria-invalid');
  busy([readBtn], () => run(input), { onError: log.error });
});
