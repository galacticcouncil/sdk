import {
  Batch,
  Change,
  decodeCall,
  phase,
  RevertedError,
  Trace,
  Tx,
  WalletTx,
} from '@galacticcouncil/sdk-eez';
import {
  Address,
  formatEther,
  formatUnits,
  Hash,
  isAddressEqual,
  isHash,
} from 'viem';

import { openWalletPicker } from '../../shared/shell';
import { button, el, line, notice, row, setLabel } from '../../shared/ui';
import { wallet } from '../../shared/wallet';
import {
  ago,
  every,
  loopTabs,
  money,
  number,
  onChain,
  plural,
  redraw,
  shortClock,
  stat,
  words,
} from './dom';
import {
  closeTx,
  explainRevert,
  findLoopContracts,
  loadLoop,
  loadLoopContract,
  LoopContract,
  LOOPS,
  LoopState,
  openTx,
  planLoop,
  Position,
  refreshTx,
} from './loops';
import { pendingKey } from './log';
import { namesFor } from './names';
import { hydrationx } from './networks';
import { send, signerOf } from './send';
import { load, save } from './storage';
import {
  describe,
  renderTrace as traceView,
  renderTx,
  stateBadge,
  titleOf,
} from './view';

const byId = (id: string) => document.getElementById(id) as HTMLElement;

const titleEl = byId('title');
const troubleEl = byId('trouble');
const networkEl = byId('network');
const loopTitleEl = byId('loop-title');
const loopsFieldEl = byId('loops-field');
const loopPills = [
  ...document.querySelectorAll<HTMLButtonElement>('[data-loops]'),
];
const goBtn = byId('go') as HTMLButtonElement;
const goHint = byId('go-hint');
const extraEl = byId('extra');
const messageEl = byId('message');
const sendsEl = byId('sends');
const planEl = byId('plan');
const positionEl = byId('position');
const sentEl = byId('sent');
const traceHead = byId('trace-head');
const traceTitle = byId('trace-title');
const traceState = byId('trace-state');
const traceEl = byId('trace');
const batchesEl = byId('batches');

/** Buttons for earlier transactions */
const SHOWN = 12;

const query = new URLSearchParams(location.search);
const loop = LOOPS.find(({ id }) => id === query.get('loop')) ?? LOOPS[0];

/** A transaction this page sent and has not seen finished. */
type Pending = { hash: Hash; label: string; deploys: boolean };

const contractKey = (owner: Address) => `contract:${loop.id}:${owner}`;

let loops = 3;
let account: Address | undefined;
let balance: bigint | undefined;
let contract: LoopContract | undefined;
let state: LoopState | undefined;
/** What the wallet sent to its loop contract, oldest first */
let sent: WalletTx[] = [];
/** Set while the wallet's contract and position are being read */
let loading = false;
/** The last attempt to read the chains did not finish. */
let failed = false;
/** Set from the click until the wallet has answered */
let asking = false;
let pending: Pending | undefined;
/** The last one this page sent */
let lastSent: Hash | undefined;
/** Loan to value at which the market liquidates */
let limit: number | undefined;

const percent = (value: number) => (value * 100).toFixed(1) + '%';

const complain = (title?: string, text?: string) =>
  messageEl.replaceChildren(...(title ? [notice('bad', title, text)] : []));

/* Network */

let batches: Batch[] = [];
let network: Awaited<ReturnType<typeof hydrationx.getStatus>> | undefined;

function renderNetwork() {
  if (!network) return;
  const { queue } = network;
  networkEl.replaceChildren(
    stat('HydrationX block', number(network.head)),
    stat('Settled up to', number(network.safe)),
    stat('Last batch', batches[0] ? ago(batches[0].time) : '…'),
    stat('Waiting to cross', String(queue.queued + queue.inFlight)),
    ...(balance === undefined
      ? []
      : [
          stat(
            'Your ETH on HydrationX',
            Number(formatEther(balance)).toFixed(4)
          ),
        ])
  );
}

function renderBatches() {
  const none = el('td', 'hint', 'No batch in the last hour.');
  none.colSpan = 5;
  batchesEl.replaceChildren(
    ...batches
      .slice(0, 6)
      .map((b) =>
        el(
          'tr',
          undefined,
          el('td', undefined, ago(b.time)),
          el('td', undefined, onChain('l1', 'tx', b.hash)),
          el('td', 'num', number(b.block)),
          el('td', 'num', number(b.upTo)),
          el('td', 'num', String(b.calls))
        )
      ),
    ...(batches.length ? [] : [el('tr', undefined, none)])
  );
}

/* Plan */

/** An amount of a plan, in the loop's start asset. */
const planned = (value: bigint) =>
  Number(formatUnits(value, loop.decimals)).toLocaleString('en-US', {
    minimumFractionDigits: loop.digits,
    maximumFractionDigits: loop.digits,
  });

function renderPlan() {
  const p = planLoop(loop, loops);
  const { asset, ratioBps, note } = loop;
  const bar = el('div', 'amounts');
  bar.setAttribute('aria-hidden', 'true');
  p.rounds.forEach((value) => {
    const part = el('div');
    part.style.flex = `${value} 1 0`;
    bar.append(part);
  });
  planEl.replaceChildren(
    bar,
    el(
      'div',
      'legend',
      el('span', undefined, `${planned(p.rounds[0])} ${asset} to start`),
      el(
        'span',
        undefined,
        `${planned(p.debt)} ${asset} borrowed in ${plural(loops, 'loop')}`
      )
    ),
    line('Leverage', p.leverage.toFixed(2) + 'x'),
    line('Borrowed each time', `${Number(ratioBps) / 100}% of the last amount`),
    line(
      'Loan to value',
      percent(p.ltv) + (limit ? `, liquidated at ${percent(limit)}` : '')
    ),
    line(
      'On Ethereum',
      `${plural(p.writes, 'call')}, ${plural(p.reads, 'read')}`
    ),
    line('On HydrationX', '1 transaction'),
    el('p', 'hint note', note)
  );
  loopPills.forEach((pill) =>
    pill.setAttribute(
      'aria-pressed',
      String(Number(pill.dataset.loops) === loops)
    )
  );
}

/* Loop card */

type Step = { label: string; hint: string; tx?: Tx };

/** The one thing to do next. No `tx` means there is nothing to send. */
function nextStep(): Step {
  if (!account) {
    return {
      label: 'Connect wallet',
      hint: 'An EVM wallet, such as Rabby or MetaMask. It adds the testnet when it does not know it.',
    };
  }
  if (loading) return { label: 'Reading both chains', hint: '' };
  if (pending) {
    return {
      label: pending.deploys
        ? 'Waiting for HydrationX'
        : 'Waiting for both chains',
      hint: 'You can follow it below. Closing this page does not stop it.',
    };
  }
  if (failed) return { label: 'Try again', hint: '' };
  if (!balance) {
    return {
      label: 'Check again',
      hint: 'This wallet has no ETH on HydrationX, and needs a little to pay for gas. The Console sends some over from Sepolia.',
    };
  }
  if (!contract) {
    return {
      label: 'Create your loop contract',
      hint: 'A plain HydrationX transaction. The contract gets its own account on Ethereum, and only your wallet can use it.',
      tx: loop.deploy,
    };
  }
  if (!state) return { label: 'Try again', hint: '' };
  if (!state.ready) {
    const { label, hint, data } = loop.setup!;
    return { label, hint, tx: { to: contract.address, data } };
  }
  if (state.onL1) {
    return {
      label: 'Close the position',
      hint: "Repays everything and withdraws to the contract's own account on Ethereum, in one HydrationX transaction. The test tokens stay there.",
      tx: closeTx(contract),
    };
  }
  return {
    label: `Open with ${plural(loops, 'loop')}`,
    hint: 'It lands with the next batch to Ethereum.',
    tx: openTx(contract, loops),
  };
}

function renderLoop() {
  const step = nextStep();
  const busy = asking || loading || !!pending;
  setLabel(goBtn, asking ? 'Check your wallet' : step.label);
  goHint.textContent = step.hint;
  goBtn.classList.toggle('is-busy', busy);
  goBtn.disabled = busy;
  loopPills.forEach((pill) => (pill.disabled = busy));
  // The plan is for a loop that is not open yet.
  const unknown = loading || failed;
  loopsFieldEl.hidden = planEl.hidden = unknown || !!state?.onL1;
  loopTitleEl.textContent = unknown
    ? 'Your loop'
    : state?.onL1
      ? 'Your position'
      : 'Open a loop';

  extraEl.replaceChildren();
  if (contract && state?.ready && !busy && balance) {
    const again = button('Read the position again', 'btn-ghost btn-sm');
    const tx = refreshTx(contract);
    again.addEventListener('click', () =>
      submit('Read the position again', tx)
    );
    extraEl.append(again);
  }
  extraEl.hidden = !extraEl.children.length;

  redraw(
    sendsEl,
    ...(step.tx
      ? renderTx('l2', names(), step.tx)
      : [
          el(
            'p',
            undefined,
            account ? 'Nothing to send now.' : 'Connect a wallet to see it.'
          ),
        ])
  );
  renderPosition();
  renderNetwork();
}

function renderPosition() {
  positionEl.hidden = !contract || !state;
  if (!contract || !state) return;
  const { onL1: there, onL2: here } = state;
  const cells = (name: string, value: (p: Position) => string) =>
    el(
      'tr',
      undefined,
      el('td', undefined, name),
      el('td', 'num', here ? value(here) : 'None'),
      el('td', 'num', there ? value(there) : 'None')
    );
  const table = el(
    'table',
    'table',
    el(
      'thead',
      undefined,
      el(
        'tr',
        undefined,
        el('th', undefined, loop.market),
        el('th', 'num', 'Last read by HydrationX'),
        el('th', 'num', 'On Ethereum now')
      )
    ),
    el(
      'tbody',
      undefined,
      cells('Collateral', (p) => money(p.collateral, p)),
      cells('Debt', (p) => money(p.debt, p)),
      cells('Loan to value', (p) => percent(p.ltv)),
      cells('Leverage', (p) => p.leverage.toFixed(2) + 'x')
    )
  );
  positionEl.replaceChildren(
    ...(here || there
      ? [
          el('div', 'table-wrap', table),
          el(
            'p',
            'hint note',
            'HydrationX has the values from the last transaction. Ethereum moves on with interest and prices until the next one. ' +
              loop.note
          ),
        ]
      : []),
    row(
      'Your contract on HydrationX',
      onChain('l2', 'address', contract.address)
    ),
    row('Its account on Ethereum', onChain('l1', 'address', contract.account))
  );
}

/* Transactions */

/**
 * @param more - the contract of the transaction, as a link can lead to someone else's
 * @param wallet - who sent it
 */
const names = (more?: LoopContract, wallet = account) =>
  namesFor(
    wallet,
    [contract, more].filter((c) => c !== undefined)
  );

type Shown = {
  hash: Hash;
  /** What the button said, for one sent from this page */
  label?: string;
  trace?: Trace;
  /** The loop contract it is about */
  about?: LoopContract;
  changes?: Change[];
};

let shown: Shown | undefined;
/** One named in the link, or picked from the list */
let chosen: string | undefined = query.get('tx') ?? undefined;

/** `open`, for a call of the wallet's loop contract. */
const nameOf = ({ created, to, data }: WalletTx) =>
  created ? 'create' : decodeCall(names(), to!, data).name.split('.')[1];

/** The wallet's newest one. The explorer lists it a moment after the chain has it. */
const latest = (): Hash | undefined =>
  lastSent ?? state?.last ?? sent.at(-1)?.hash;

function renderSent() {
  const pick = (hash: Hash, name: string, time?: number) => {
    const node = el(
      'button',
      'pill',
      time ? shortClock(time) + ' ' : '',
      el('code', undefined, name)
    );
    node.type = 'button';
    node.id = `sent-${hash}`;
    // The one being sent stays on screen until it has finished.
    node.disabled = !!pending;
    node.setAttribute('aria-pressed', String(shown?.hash === hash));
    node.addEventListener('click', () => {
      chosen = hash;
      history.replaceState(null, '', `?loop=${loop.id}&tx=${hash}`);
      void pickTrace();
    });
    return node;
  };
  const last = latest();
  const listed = sent.slice(-SHOWN);
  redraw(
    sentEl,
    ...listed.map((tx) => pick(tx.hash, nameOf(tx), tx.time)),
    ...(last && !sent.some((tx) => tx.hash === last)
      ? [pick(last, 'the last one')]
      : [])
  );
  sentEl.hidden = !sentEl.children.length;
}

function renderTrace() {
  renderSent();
  traceHead.hidden = !shown;
  if (!shown) {
    const text = !account
      ? 'Connect a wallet to see what it sent to its loop.'
      : loading
        ? 'Reading both chains…'
        : failed
          ? 'The chains did not answer.'
          : 'Nothing yet. What you send appears here, with every call it made on both chains.';
    redraw(traceEl, el('p', 'hint', text));
    return;
  }
  const { trace: t, label, about, changes } = shown;
  if (!t) {
    traceTitle.textContent = label ?? 'One transaction';
    traceState.replaceChildren();
    redraw(traceEl, el('p', 'hint', 'Loading…'));
    return;
  }
  const known = names(about, t.sent?.from);
  traceTitle.replaceChildren(...(label ? [label] : titleOf(t, known)));
  traceState.replaceChildren(stateBadge(t));
  const parts = traceView(t, known, changes, about);

  if (pending?.hash === t.hash && !t.receipt && !t.submission) {
    const forget = button('Stop following it', 'btn-ghost btn-sm');
    forget.addEventListener('click', () => {
      setPending(undefined);
      chosen = lastSent = undefined;
      renderLoop();
      void pickTrace();
    });
    parts.push(
      el(
        'p',
        'hint note',
        'The network does not know this transaction yet. If this stays so for a few minutes, it never arrived: check your wallet, then stop following it.'
      ),
      el('div', 'actions', forget)
    );
  }
  redraw(traceEl, ...parts);
}

/** The loop contract a transaction is about. */
async function loopOf({ receipt }: Trace) {
  const address = receipt?.to ?? receipt?.contractAddress;
  return (address && (await loadLoopContract(LOOPS, address))) || contract;
}

async function followTrace() {
  const current = shown;
  if (!current) return;
  const before = current.trace;
  if (before) {
    const now = phase(before);
    if (now === 'refused' || before.gone || (before.settled && before.l1))
      return;
    if (now === 'alone' && pending?.hash !== before.hash) return;
  }

  const trace = await hydrationx.getTrace('l2', current.hash);
  const about = current.about ?? (trace.receipt && (await loopOf(trace)));
  if (shown !== current) return;
  Object.assign(current, { trace, about });
  if (pending?.hash === trace.hash) await finishPending(trace);
  renderTrace();
  if (current.changes || !(trace.l1 || phase(trace) === 'alone')) return;
  current.changes = await hydrationx.getChanges(
    trace,
    about?.loop.reads(about)
  );
  if (shown === current) renderTrace();
}

/** Chooses what to show: the one being sent, the one asked for, or the wallet's last. */
async function pickTrace() {
  const hash =
    pending?.hash ??
    (chosen && isHash(chosen) ? chosen : undefined) ??
    latest();
  if (shown?.hash !== hash)
    shown = hash && { hash: hash, label: pending?.label };
  renderTrace();
  await followTrace();
}

/* Sending */

function setPending(value: Pending | undefined) {
  pending = value;
  if (value) lastSent = value.hash;
  save(pendingKey(loop.id, account!), value);
}

async function finishPending(trace: Trace) {
  const { deploys, label } = pending!;
  const replacement = trace.submission?.ownership?.replacementHash;
  if (replacement) {
    setPending({ ...pending!, hash: replacement });
    chosen = replacement;
    shown = { hash: replacement, label };
    return;
  }
  const now = phase(trace);
  if (now === 'refused') {
    setPending(undefined);
    renderLoop();
    return;
  }
  if (deploys) {
    const address = trace.receipt?.contractAddress;
    if (!address) return;
    // The explorer needs a moment to list it, so remember it here.
    save(contractKey(account!), address);
  } else if (now !== 'done' && !(now === 'alone' && trace.settled)) {
    // Until its post is found, Ethereum may still show the position from before it.
    return;
  }
  setPending(undefined);
  await loadWallet();
}

async function submit(label: string, tx: Tx) {
  if (asking || pending || !account) return;
  const owner = account;
  const deploys = !tx.to;
  complain();
  asking = true;
  renderLoop();
  try {
    const call = describe(names(), tx);
    const hash = await send('l2', owner, tx, call);
    if (!hash) return;
    if (owner !== account) {
      save(pendingKey(loop.id, owner), {
        hash,
        label,
        deploys,
      } satisfies Pending);
      return;
    }
    setPending({ hash, label, deploys });
    chosen = hash;
    history.replaceState(null, '', `?loop=${loop.id}`);
    shown = { hash, label };
  } catch (e) {
    complain(
      'Not sent',
      e instanceof RevertedError ? explainRevert(loop, e.data) : words(e)
    );
  } finally {
    asking = false;
    renderLoop();
    renderTrace();
  }
  await followTrace().catch(() => {});
}

/* Wallet */

let round = 0;

/** Reads the wallet's contract, its position and what it sent there. */
async function loadWallet() {
  if (!account) return;
  const owner = account;
  const mine = ++round;
  if (failed) complain();
  loading = true;
  failed = false;
  state = undefined;
  renderLoop();
  try {
    const remembered = load<Address>(contractKey(owner));
    let unlisted: unknown;
    const [wei, all, known] = await Promise.all([
      hydrationx.getProvider('l2').getBalance({ address: owner }),
      hydrationx.getSentOnL2(owner).catch((e): WalletTx[] => {
        unlisted = e;
        return [];
      }),
      remembered && loadLoopContract(LOOPS, remembered),
    ]);
    const found = [
      ...(await findLoopContracts(LOOPS, all)),
      ...(known ? [known] : []),
    ];
    const next = found.find(
      (c) => c.loop === loop && isAddressEqual(c.owner, owner)
    );
    if (!next && unlisted) throw unlisted;
    const read = next && (await loadLoop(next));
    if (mine !== round) return;
    balance = wei;
    contract = next;
    state = read;
    sent = all
      .filter((tx) => {
        const at = tx.created ?? tx.to;
        return !!next && !!at && isAddressEqual(at, next.address);
      })
      .reverse();
  } catch (e) {
    if (mine !== round) return;
    failed = true;
    complain('Could not read the chains', words(e));
  }
  loading = false;
  renderLoop();
  void pickTrace().catch(() => {});
}

function connect(next: Address | undefined) {
  round++;
  // The one that was picked belongs to the wallet before.
  if (account) {
    chosen = undefined;
    history.replaceState(null, '', `?loop=${loop.id}`);
  }
  account = next;
  contract = undefined;
  state = undefined;
  balance = undefined;
  sent = [];
  loading = false;
  failed = false;
  pending = next && load<Pending>(pendingKey(loop.id, next));
  lastSent = pending?.hash;
  complain();
  renderLoop();
  if (next) void loadWallet();
  void pickTrace().catch(() => {});
}

goBtn.addEventListener('click', () => {
  if (!account) return openWalletPicker({ kind: 'evm' });
  const { label, tx } = nextStep();
  if (tx) return void submit(label, tx);
  complain();
  void loadWallet();
});

loopPills.forEach((pill) =>
  pill.addEventListener('click', () => {
    loops = Number(pill.dataset.loops);
    renderPlan();
    renderLoop();
  })
);

wallet.subscribe((session) => {
  const next = signerOf(session);
  if (next !== account) connect(next);
});

/* Refresh */

every(4_000, async () => {
  try {
    network = await hydrationx.getStatus();
    troubleEl.replaceChildren();
  } catch {
    troubleEl.replaceChildren(
      notice('warn', 'HydrationX does not answer', 'Trying again.')
    );
  }
  renderNetwork();
});

every(4_000, () => (shown ? followTrace() : pickTrace()));

every(30_000, async () => {
  batches = await hydrationx.getBatches();
  renderBatches();
  renderNetwork();
});

titleEl.textContent = loop.title;
document.title = `Hydration · HydrationX ${titleEl.textContent}`;
loopTabs(loop);

loop
  .liquidation()
  .then((ltv) => {
    limit = ltv;
    renderPlan();
  })
  .catch(() => {});

renderPlan();
connect(signerOf(wallet.snapshot()));
