import {
  Batch,
  Change,
  decodeError,
  Names,
  other,
  phase,
  RevertedError,
  Side,
  Trace,
  Tx,
  WalletState,
  WalletTx,
} from '@galacticcouncil/sdk-eez';
import {
  Address,
  BaseError,
  formatEther,
  Hash,
  Hex,
  isAddressEqual,
} from 'viem';

import { icon } from '../../shared/icons';
import { openWalletPicker } from '../../shared/shell';
import {
  badge,
  button,
  el,
  errorText,
  notice,
  setLabel,
} from '../../shared/ui';
import { wallet } from '../../shared/wallet';
import { callOf, ethOf, Example, examples } from './calls';
import {
  ago,
  every,
  fill,
  loopTabs,
  loopUrl,
  money,
  number,
  onChain,
  redraw,
  shortClock,
  stat,
  tag,
  words,
} from './dom';
import { Entry, loadLog, saveLog } from './log';
import {
  findLoopContracts,
  Loop,
  LoopContract,
  LOOPS,
  Position,
} from './loops';
import { namesFor, typed } from './names';
import { hydrationx, NAME, TITLE } from './networks';
import { callRow, field, Look, Row } from './rows';
import { send, signerOf } from './send';
import {
  failed,
  fact,
  renderTrace,
  renderTx,
  stateBadge,
  titleOf,
} from './view';

const { chain } = hydrationx;
const SIDES: Side[] = ['l1', 'l2'];
/** Transactions in the list */
const SHOWN = 25;
/** Rows that are read right away */
const FIRST = 8;

const troubleEl = document.getElementById('trouble') as HTMLElement;
const networkEl = document.getElementById('network') as HTMLElement;
const chainsEl = document.getElementById('chains') as HTMLElement;
const messageEl = document.getElementById('message') as HTMLElement;
const logEl = document.getElementById('log') as HTMLElement;
const emptyEl = document.getElementById('log-empty') as HTMLElement;

const custom = {
  from: document.getElementById('call-from') as HTMLSelectElement,
  address: field('call-address'),
  fn: field('call-fn'),
  values: field('call-values'),
  eth: field('call-eth'),
};
const examplesEl = document.getElementById('call-examples') as HTMLElement;

const ethRow = (side: Side) =>
  callRow(
    side,
    'Review transfer',
    () => side,
    (wallet) => ({
      address: wallet,
      value: ethOf(field(`value-${side}`).value),
    })
  );

const customRow = callRow(
  'call',
  'Review call',
  () => custom.from.value as Side,
  () =>
    callOf({
      address: custom.address.value,
      fn: custom.fn.value,
      values: custom.values.value,
      eth: custom.eth.value,
    })
);

const rows = [...SIDES.map(ethRow), customRow];

let account: Address | undefined;
let state: WalletState | undefined;
let batch: Batch | undefined;
/** The wallet's loops by their id. Undefined until they are read, null when the explorer or an RPC does not answer. */
let loops:
  | Map<string, { contract: LoopContract; position?: Position }>
  | null
  | undefined;
let contracts: LoopContract[] = [];
/** What stands for the wallet on each chain */
let callers: Partial<Record<Side, Address>> = {};
/** The row whose button was pressed, until the wallet has answered */
let asking: Row | undefined;

/* Transactions */

/** Refused at the estimate, so it has no hash. Not kept after a reload. */
type Revert = Pick<Entry, 'label' | 'from' | 'wallet' | 'local' | 'typed'> & {
  at: number;
  data: Hex;
  /** Who the contract saw as the caller */
  caller?: Address;
};

let log = loadLog();
/** What the chains know of the wallet, whichever browser sent it */
let history: Entry[] = [];
const reverts: Revert[] = [];
const traces = new Map<Hash, Trace>();
const changes = new Map<Hash, Change[]>();
const opened = new Set<string>();

const sentHere = () => log.filter((e) => e.wallet === account);

/** The wallet's transactions, newest first. */
function entries(): Entry[] {
  const mine = sentHere();
  const known = new Set(mine.map((e) => e.hash));
  return [...mine, ...history.filter((e) => !known.has(e.hash))]
    .sort((a, b) => b.sentAt - a.sentAt)
    .filter((e, i) => i < SHOWN || e === pendingOn(e.from));
}

const pendingOn = (side: Side) =>
  sentHere().find((e) => !e.over && e.from === side);

function update(hash: Hash, change: Partial<Entry>) {
  // Another tab may have added some.
  log = loadLog().map((e) => (e.hash === hash ? { ...e, ...change } : e));
  saveLog(log);
}

/** Public Ethereum RPCs drop receipts after a day or two. */
const isDropped = ({ receipt }: Trace, { from, sentAt }: Entry) =>
  from === 'l1' && !receipt && Date.now() - sentAt > 36 * 3_600_000;

/** Nobody knows it any more. */
const isLost = (trace: Trace, entry: Entry) =>
  phase(trace) === 'sent' &&
  !trace.receipt &&
  (!!entry.over || isDropped(trace, entry));

/** Whether the wallet can send its next one. */
const isOver = (trace: Trace, entry: Entry) => {
  const now = phase(trace);
  return (
    isLost(trace, entry) ||
    (entry.local && !!trace.receipt) ||
    now === 'refused' ||
    now === 'done' ||
    (now === 'alone' && trace.settled)
  );
};

/** Whether both chains have said all they will. The public RPC can be a moment behind the Composer. */
function isRead(trace: Trace, entry: Entry) {
  if (!isOver(trace, entry)) return false;
  if (isLost(trace, entry)) return true;
  const served = !!trace.receipt || trace.gone || isDropped(trace, entry);
  return phase(trace) === 'refused'
    ? served || !failed(trace)
    : served && trace.settled;
}

const names = (fn?: Entry['typed']): Names => [
  ...namesFor(account, contracts),
  ...SIDES.flatMap((side) =>
    callers[side] ? { name: `wallet@${NAME[side]}`, at: callers[side] } : []
  ),
  ...(fn ? typed(fn) : []),
];

/** The wallet's loop contract that a transaction called or created. */
function loopOf({ sent, receipt }: Trace): LoopContract | undefined {
  const address = sent?.to ?? receipt?.contractAddress;
  return address
    ? contracts.find((c) => isAddressEqual(c.address, address))
    : undefined;
}

async function follow(entry: Entry) {
  const trace = await hydrationx.getTrace(entry.from, entry.hash);
  traces.set(entry.hash, trace);
  const there = trace[entry.local ? entry.from : other(entry.from)];
  if (pendingOn(entry.from)?.hash === entry.hash) {
    const replacement = trace.submission?.ownership?.replacementHash;
    if (replacement) {
      if (opened.delete(entry.hash)) opened.add(replacement);
      return update(entry.hash, { hash: replacement });
    }
    // A page that was hidden or closed comes too late to tell.
    const seen = there && Date.now() / 1000 - there.time < 60;
    const took = entry.took ?? (seen ? Date.now() - entry.sentAt : undefined);
    const over = isOver(trace, entry);
    if (over || took !== entry.took) update(entry.hash, { took, over });
    if (over || took !== entry.took) void read();
  }
  if (there && !changes.has(entry.hash)) {
    const loop = loopOf(trace);
    const found = await hydrationx.getChanges(trace, loop?.loop.reads(loop));
    if (found) changes.set(entry.hash, found);
  }
}

/**
 * A transaction in one line, before both chains are read.
 *
 * @param target - the address of the other chain that it calls
 */
function lineOf(
  from: Side,
  owner: Address,
  { to, value = 0n, data = '0x' }: Omit<Tx, 'to'> & { to?: Address | null },
  target?: Address,
  fn?: Entry['typed']
) {
  const call = { on: other(from), data, value, read: false, nested: false };
  const title = titleOf(
    {
      from,
      sent: { from: owner, to: to ?? null, value, data },
      calls: target ? [{ ...call, target }] : [],
    },
    names(fn)
  );
  return el('code', undefined, ...title).textContent!;
}

const entryOf = (from: Side, tx: WalletTx, owner: Address): Entry => ({
  hash: tx.hash,
  from,
  wallet: owner,
  label: lineOf(from, owner, tx, tx.target),
  local: !tx.to || isAddressEqual(tx.to, chain[from].manager),
  sentAt: tx.time * 1000,
});

/* What can be sent */

function loopCard({ id, title, about, runs, note }: Loop) {
  const open = el('a', 'btn-secondary', el('span', 'btn-label', 'Open'));
  open.id = `open-${id}`;
  open.href = loopUrl(id);
  open.append(icon('arrow-right'));
  const now = el('div', 'call-loop');
  now.id = `loop-${id}`;
  const on = (side: Side) =>
    el('p', 'on', tag(side), el('span', undefined, runs[side]));
  return el(
    'section',
    'card call',
    el('div', 'card-head', el('h2', undefined, title), way('l2', false)),
    el('p', 'card-desc', about),
    now,
    el('div', 'card-foot', el('span'), open),
    el(
      'details',
      'disclosure',
      el('summary', undefined, 'Details', icon('chevron-down')),
      el('div', undefined, on('l2'), on('l1'), el('p', undefined, note))
    )
  );
}

/** What this wallet has in each loop. */
function renderLoops() {
  for (const { id, contract: known } of LOOPS) {
    const { contract, position } = loops?.get(id) ?? {};
    const open = document.querySelector(`#open-${id} .btn-label`)!;
    open.textContent = position ? 'View position' : 'Open';
    redraw(
      document.getElementById(`loop-${id}`) as HTMLElement,
      ...(!account
        ? []
        : contract
          ? [
              el(
                'strong',
                undefined,
                position
                  ? `${money(position.collateral, position)} supplied, ${money(position.debt, position)} owed, ${position.leverage.toFixed(2)}x`
                  : 'No position open'
              ),
              el(
                'span',
                undefined,
                `${known.name} `,
                onChain('l2', 'address', contract.address)
              ),
              el(
                'span',
                undefined,
                'Its account on L1 ',
                onChain('l1', 'address', contract.account)
              ),
            ]
          : [
              el(
                'span',
                undefined,
                loops
                  ? 'You have none'
                  : loops === null
                    ? 'The explorer or an RPC does not answer'
                    : 'Looking for yours…'
              ),
            ])
    );
  }
}

/** What a row would do now. */
function look(row: Row): Look {
  if (!account) return { text: 'Connect wallet' };
  if (!state) return { why: '' };
  const from = row.from();
  let now: Look;
  try {
    now = row.look(account, state);
  } catch (e) {
    // Not `words`: a function called `cancel` is no refusal of the wallet.
    now = { why: e instanceof BaseError ? e.shortMessage : errorText(e) };
  }
  const pending = pendingOn(from);
  if (pending) {
    const trace = traces.get(pending.hash);
    const unknown =
      trace &&
      phase(trace) === 'sent' &&
      !trace.receipt &&
      Date.now() - pending.sentAt > 180_000;
    return {
      ...now,
      why: unknown
        ? 'One is pending. If your wallet no longer has it, open it in the list and remove it.'
        : 'One is pending.',
    };
  }
  if (state[from].eth === 0n)
    return { ...now, why: `No ETH on ${NAME[from]}.` };
  return now;
}

function renderButtons() {
  for (const row of rows) {
    const { go, why, sends } = row;
    const now = look(row);
    const { text = row.text } = now;
    go.disabled = !!asking || now.why !== undefined;
    go.classList.toggle('is-busy', asking === row);
    // Replacing the text between press and release would swallow the click.
    if (go.textContent!.trim() !== text) setLabel(go, text);
    if (why.textContent !== (now.why ?? '')) why.textContent = now.why ?? '';
    redraw(sends, ...sendsNow(row.from(), now));
  }
}

const sendsNow = (from: Side, { why, tx, target, typed }: Look): Node[] =>
  tx
    ? renderTx(from, names(typed), tx, target)
    : [
        el(
          'p',
          undefined,
          account ? why || 'Reading the chains…' : 'Connect a wallet to see it.'
        ),
      ];

/** Set once a field was typed in. Until then a new wallet gets its own example. */
let edited = false;

function use({ from, address, fn, values, eth }: Example) {
  custom.from.value = from;
  custom.address.value = address;
  custom.fn.value = fn;
  custom.values.value = values;
  custom.eth.value = eth;
  edited = false;
  changed(customRow);
}

function renderExamples() {
  redraw(
    examplesEl,
    ...(account ? examples(account, contracts) : []).map(({ name }, i) => {
      const node = button(name, 'pill');
      node.addEventListener('click', () =>
        use(examples(account!, contracts)[i])
      );
      return node;
    })
  );
}

function changed(row: Row) {
  // Calldata has its values in it.
  custom.values.disabled = custom.fn.value.trim().startsWith('0x');
  renderButtons();
  if (account) void row.read(account).then(renderButtons, () => {});
}

/* Chains */

function renderChains() {
  chainsEl.replaceChildren(
    ...SIDES.map((side) => {
      const s = state?.[side];
      return el(
        'tr',
        undefined,
        el('td', 'kind', tag(side), TITLE[side]),
        el('td', undefined, String(chain[side].evmChain.id)),
        el('td', undefined, s ? number(s.block) : '…'),
        el('td', undefined, onChain(side, 'address', chain[side].manager)),
        el(
          'td',
          'num',
          s?.eth === undefined ? '' : Number(formatEther(s.eth)).toFixed(4)
        ),
        el('td', 'num', s?.nonce === undefined ? '' : String(s.nonce))
      );
    })
  );
  if (!state) return;
  const { safe, held, queue } = state;
  redraw(
    networkEl,
    stat('Settled up to block', number(safe)),
    stat(
      'Last batch',
      batch ? onChain('l1', 'tx', batch.hash, ago(batch.time)) : '…'
    ),
    stat('Queued', String(queue.queued)),
    stat('In flight', String(queue.inFlight)),
    stat('Blocked', String(queue.blocked)),
    stat(
      'ETH held on Ethereum',
      String(Number(Number(formatEther(held)).toFixed(6)))
    )
  );
}

/* The list */

const way = (from: Side, local: boolean) =>
  el('span', 'way', tag(from), ...(local ? [] : ['→', tag(other(from))]));

function part(trace: Trace | undefined, side: Side, sent: Entry) {
  const found = trace?.[side];
  const hash = found?.hash ?? (side === sent.from ? sent.hash : undefined);
  if (!hash) {
    const none =
      sent.local ||
      (trace && (phase(trace) === 'alone' || isRead(trace, sent)));
    return el('span', 'none', none ? '' : '…');
  }
  const more = found?.more?.length ? ` +${found.more.length}` : '';
  return el(
    'span',
    undefined,
    onChain(side, 'tx', hash),
    el('small', undefined, found ? ` #${found.block}${more}` : '')
  );
}

type Item = { at: number; key: string; row: () => Node[]; more: () => Node[] };

function itemOf(entry: Entry): Item {
  const trace = traces.get(entry.hash);
  const known = names(entry.typed);
  const lost = !!trace && isLost(trace, entry);
  return {
    at: entry.sentAt,
    key: entry.hash,
    row: () => [
      el(
        'code',
        undefined,
        ...(trace?.sent ? titleOf(trace, known) : [entry.label])
      ),
      way(entry.from, entry.local || (!!trace && phase(trace) === 'alone')),
      el(
        'span',
        undefined,
        lost ? badge('No details') : trace ? stateBadge(trace) : badge('…'),
        el(
          'small',
          undefined,
          entry.took ? ` ${(entry.took / 1000).toFixed(1)} s` : ''
        )
      ),
      part(trace, 'l1', entry),
      part(trace, 'l2', entry),
    ],
    more: () => [
      ...(lost
        ? [
            el(
              'p',
              'hint about',
              `Neither the Composer nor the ${chain[entry.from].evmChain.name} RPC knows it any more. ` +
                (entry.from === 'l1'
                  ? 'That RPC drops transactions after about a day and a half. The explorer says how it ended.'
                  : 'It is in no block, and not on its way.')
            ),
          ]
        : trace && (trace.receipt || !entry.local)
          ? renderTrace(
              trace,
              known,
              changes.get(entry.hash),
              loopOf(trace),
              callers[other(entry.from)]
            )
          : [
              el(
                'p',
                'hint',
                trace ? 'Not in a block yet.' : 'Reading both chains…'
              ),
            ]),
      ...(trace && !trace.receipt ? [forget(entry.hash)] : []),
    ],
  };
}

function forget(hash: Hash) {
  const node = button('Remove from the list', 'btn-ghost btn-sm');
  node.addEventListener('click', () => {
    saveLog(loadLog().filter((e) => e.hash !== hash));
    log = loadLog();
    renderLog();
    renderButtons();
  });
  return el('div', 'actions', node);
}

const refusedItem = (r: Revert): Item => ({
  at: r.at,
  key: String(r.at),
  row: () => [
    el('code', undefined, r.label),
    way(r.from, r.local),
    badge('Not sent', 'bad'),
    el('span', 'error', decodeError(r.data, names(r.typed))),
  ],
  more: () => [
    el(
      'p',
      'hint about',
      'The Composer runs a transaction on both chains to answer eth_estimateGas, and this one failed there. The wallet was not asked, nothing changed on either chain and it cost nothing.'
    ),
    ...(r.caller
      ? [
          fact(
            'Caller there',
            onChain(other(r.from), 'address', r.caller, r.caller),
            ', not the wallet. A contract that knows the wallet does not know this address.'
          ),
        ]
      : []),
    fact('Revert data', el('code', undefined, r.data)),
  ],
});

const items = new Map<string, HTMLDetailsElement>();

function renderLog() {
  const list = [
    ...entries().map(itemOf),
    ...reverts.filter((r) => r.wallet === account).map(refusedItem),
  ].sort((a, b) => b.at - a.at);
  const nodes = list.map(({ at, key, row, more }) => {
    let node = items.get(key);
    if (!node) {
      const made = el(
        'details',
        'entry',
        el('summary'),
        el('div', 'entry-more')
      );
      made.addEventListener('toggle', () => {
        if (made.open) opened.add(key);
        else opened.delete(key);
        renderLog();
      });
      items.set(key, (node = made));
    }
    const [summary, body] = node.children as unknown as HTMLElement[];
    redraw(summary, el('time', undefined, shortClock(at / 1000)), ...row());
    if (opened.has(key)) {
      redraw(body, ...more());
      if (!node.open) node.open = true;
    }
    return node;
  });
  const now = [...logEl.children];
  if (now.length !== nodes.length || nodes.some((node, i) => node !== now[i]))
    fill(logEl, ...nodes);
  emptyEl.hidden = nodes.length > 0;
  emptyEl.textContent = !account
    ? 'Connect a wallet to see what it sent.'
    : loops === undefined
      ? 'Reading both chains…'
      : loops === null
        ? 'The explorer or an RPC does not answer. Trying again.'
        : 'No transactions found. What you send appears here.';
}

/* Sending */

const complain = (e?: unknown) =>
  messageEl.replaceChildren(
    ...(e ? [notice('bad', 'Not sent', words(e))] : [])
  );

async function fire(row: Row) {
  if (asking) return;
  if (!account) return openWalletPicker({ kind: 'evm' });
  const owner = account;
  const pressed = row.go.textContent!.trim();
  complain();
  let entry: Omit<Entry, 'hash' | 'sentAt'> | undefined;
  let caller: Address | undefined;
  try {
    asking = row;
    renderButtons();
    log = loadLog();
    const [next] = await Promise.all([
      hydrationx.getWalletState(owner),
      row.read(owner, true),
    ]);
    if (owner !== account) return;
    state = next;
    const from = row.from();
    const { text = row.text, why, tx, target, typed } = look(row);
    if (!tx || why !== undefined)
      throw new Error(why || 'The fields changed. Try again.');
    if (text !== pressed) throw new Error(`The button is now "${text}".`);
    const label = lineOf(from, owner, tx, target?.address, typed);
    entry = { from, wallet: owner, label, local: !!tx.local, typed };
    caller = target?.caller;
    const hash = await send(from, owner, tx, label, target);
    if (!hash) return;
    log = [
      { ...entry, hash, sentAt: Date.now() },
      // One that was dropped can be sent again with the same hash.
      ...loadLog().filter((e) => e.hash !== hash),
    ];
    saveLog(log);
    opened.add(hash);
  } catch (e) {
    if (e instanceof RevertedError && entry) {
      const at = Date.now();
      reverts.push({ ...entry, at, data: e.data, caller });
      opened.add(String(at));
    } else complain(e);
  } finally {
    asking = undefined;
    renderAll();
  }
}

/* Reading */

function renderAll() {
  renderChains();
  renderLoops();
  renderExamples();
  renderButtons();
  renderLog();
}

let round = 0;

async function refresh() {
  const mine = ++round;
  const [next] = await Promise.all([
    hydrationx.getWalletState(account),
    ...(account ? rows.map((row) => row.read(account!, true)) : []),
  ]);
  if (mine !== round || asking) return;
  state = next;
  troubleEl.replaceChildren();
  renderAll();
}

const read = () =>
  refresh().catch((e) =>
    troubleEl.replaceChildren(
      notice('warn', 'The chains do not answer', words(e))
    )
  );

/** The wallet's transactions and loops, as both chains have them. */
async function readHistory() {
  if (!account) return;
  const owner = account;
  try {
    const sent = await hydrationx.getSentOnL2(owner);
    const found = await findLoopContracts(LOOPS, sent);
    const newest = LOOPS.flatMap(
      (loop) => found.find((c) => c.loop === loop) ?? []
    );
    const [open, onL1, onL2, crossed] = await Promise.all([
      Promise.all(
        newest.map(async (contract) => {
          const { loop, account } = contract;
          const position = await loop.position(account);
          return [loop.id, { contract, position }] as const;
        })
      ),
      hydrationx.getProxyAddress('l1', { on: 'l2', address: owner }),
      hydrationx.getProxyAddress('l2', { on: 'l1', address: owner }),
      hydrationx.getSentOnL1(owner).catch(() => undefined),
    ]);
    if (owner !== account) return;
    contracts = found;
    loops = new Map(open);
    callers = { l1: onL1, l2: onL2 };
    history = [
      ...sent.map((tx) => entryOf('l2', tx, owner)),
      ...(crossed?.map((tx) => entryOf('l1', tx, owner)) ??
        history.filter((e) => e.from === 'l1')),
    ];
  } catch {
    // One failed round does not take away what is known.
    if (owner === account) loops ??= null;
  }
  renderLoops();
  renderExamples();
  renderLog();
}

async function connect(next: Address | undefined) {
  account = next;
  state = undefined;
  loops = undefined;
  contracts = [];
  callers = {};
  history = [];
  complain();
  if (next && !edited) use(examples(next, [])[0]);
  renderAll();
  await Promise.all([read(), readHistory()]);
}

loopTabs();
customRow.go.closest('.card')!.before(...LOOPS.map(loopCard));

for (const row of rows) {
  row.go.addEventListener('click', () => void fire(row));
  row.go.closest('.card')!.addEventListener('input', () => {
    if (row === customRow) edited = true;
    changed(row);
  });
}

wallet.subscribe((session) => {
  const next = signerOf(session);
  if (next !== account) void connect(next);
});

void connect(signerOf(wallet.snapshot()));
setTimeout(() => every(5_000, read), 5_000);
setTimeout(() => every(30_000, readHistory), 30_000);
every(20_000, async () => {
  [batch] = await hydrationx.getBatches();
  renderChains();
});
let turn = 0;
every(1_500, async () => {
  const unread: Entry[] = [];
  const older: Entry[] = [];
  for (const [i, e] of entries().entries()) {
    const trace = traces.get(e.hash);
    const pending = pendingOn(e.from)?.hash === e.hash;
    if (!pending && trace && isRead(trace, e)) continue;
    (pending || i < FIRST || opened.has(e.hash) ? unread : older).push(e);
  }
  // The older ones in turn, one each time, so that the RPCs keep up.
  if (older.length) unread.push(older[turn++ % older.length]);
  await Promise.all(unread.map((e) => follow(e).catch(() => {})));
  renderLog();
  renderButtons();
});
