import {
  Change,
  decodeCall,
  decodeCreation,
  Decoded,
  decodeError,
  decodeLog,
  decodeResult,
  nameOf,
  Names,
  other,
  Phase,
  phase,
  short,
  Side,
  Target,
  Trace,
  Tx,
  Word,
} from '@galacticcouncil/sdk-eez';
import {
  Address,
  erc20Abi,
  formatEther,
  Hash,
  Hex,
  isAddressEqual,
  Log,
  size,
} from 'viem';

import { badge, copyButton, el, notice } from '../../shared/ui';
import { clock, number, onChain, tag } from './dom';
import { LoopContract } from './loops';
import { hydrationx, NAME, PLACE, TITLE } from './networks';
import { sourceOf } from './source';

const { chain } = hydrationx;

const STAGES = [
  'Sent',
  'Waiting for a batch',
  'Going to Ethereum',
  'Confirmed on both',
];
const STAGE: Partial<Record<Phase, number>> = {
  sent: 0,
  waiting: 1,
  posting: 2,
  landed: 3,
};

/** Why the Composer keeps a transaction back, when it is not only its turn. */
const BLOCKED: Record<string, string> = {
  nonce: 'It waits for an earlier transaction of this wallet.',
  fee: "The base fee rose above this transaction's limit. It waits until the fee falls, or you speed it up in your wallet.",
  balance:
    'It waits because the wallet cannot pay for the amount and the gas right now.',
  escrow:
    'It waits because HydrationX holds too little ETH on Ethereum to pay this out. ETH sent to HydrationX adds to it.',
};

/** It is in a block, and failed there. The Composer can know it when the RPC does not serve the receipt. */
export const failed = ({ receipt, submission }: Trace) =>
  receipt?.status === 'reverted' ||
  submission?.ownership?.reason === 'SourceReverted';

export function stateBadge(t: Trace) {
  const now = phase(t);
  if (now === 'refused')
    return badge(failed(t) ? 'Failed' : 'Did not run', 'bad');
  if (now === 'alone') return badge(`Done on ${NAME[t.from]}`, 'ok');
  if (now === 'done') return badge('Done on both', 'ok');
  const blocked = t.submission?.blocking?.condition?.reason;
  return badge(blocked ? `Blocked: ${blocked}` : STAGES[STAGE[now]!], 'warn');
}

function nothingKept(t: Trace) {
  if (failed(t))
    return `It ran on ${PLACE[t.from]} and failed, so neither chain kept anything from it. The gas is spent.`;
  const reason = t.submission?.ownership?.reason;
  const named = reason && reason !== 'Committed' ? ` (${reason})` : '';
  return `Neither chain kept anything from it${named}, and it cost no gas. You can send it again. If your wallet still lists it as pending, clear the wallet's activity data first.`;
}

/* Calls and their bytes */

const eth = (wei: bigint) => `${formatEther(wei)} ETH`;

/** `Aave.supply(asset: WBTC, amount: 1 WBTC, …)` */
const callText = ({ name, args }: Pick<Decoded, 'name' | 'args'>, value = 0n) =>
  el(
    'code',
    undefined,
    name + (value ? `{value: ${eth(value)}}` : '') + '(',
    ...args.flatMap(([key, text], i) => [
      i ? ', ' : '',
      key ? el('i', undefined, `${key}: `) : '',
      text,
    ]),
    ')'
  );

/** One line per 32 bytes: the bytes, with the leading zeros dimmed, and what they mean. */
const wordLines = (words: Word[]) =>
  el(
    'div',
    'words',
    ...words.map(({ hex, name, type, text }) => {
      const digits = hex.slice(2);
      const zeros = digits.length === 64 ? digits.search(/[^0]|$/) : 0;
      return el(
        'div',
        'word',
        el(
          'code',
          undefined,
          el('i', undefined, digits.slice(0, zeros)),
          digits.slice(zeros)
        ),
        el(
          'span',
          undefined,
          el('b', undefined, name || type),
          text && text !== name ? ` ${text}` : ''
        )
      );
    })
  );

const bytesBox = (title: string, data: Hex, words: Word[]) => [
  el(
    'div',
    'bytes-head',
    el('span', undefined, `${title}, ${number(BigInt(size(data)))} bytes`),
    copyButton(() => data, `Copy ${title.toLowerCase()}`)
  ),
  wordLines(words),
];

export const fact = (term: string, ...value: (Node | string)[]) =>
  el(
    'div',
    'fact',
    el('span', undefined, term),
    el('span', undefined, ...value)
  );

/* Steps */

/** What a title needs to know of a transaction. */
export type Titled = Pick<Trace, 'from' | 'sent' | 'calls' | 'receipt'>;

type Step = {
  on: Side;
  /** The call or the event in one line */
  text: (Node | string)[];
  /** What it returned, on the same line */
  back?: string;
  more: Node[];
  state?: Node;
  nested?: boolean;
  /** Its name, to find it in the contract's code */
  name?: string;
  /** Repays what is left, by shares: a line of its own in the code */
  rest?: boolean;
};

const listed = (args: Decoded['args']) =>
  args.map(([key, text]) => (key ? `${key}: ${text}` : text)).join(', ');

/** The call to the other chain that is all the wallet signed. */
const straight = ({ sent, calls: [first] }: Titled) =>
  sent?.to &&
  first &&
  !isAddressEqual(first.target, sent.to) &&
  first.data === sent.data &&
  first.value === sent.value
    ? first
    : undefined;

const calledName = (names: Names, address: Address) => {
  const name = nameOf(names, address);
  return name === 'wallet' ? 'the wallet' : name;
};

/**
 * What the wallet signed. A call straight to the other chain goes to an address
 * that stands there for its target, so it is shown as the call it makes.
 */
function signed(t: Titled, names: Names): Step {
  const { from, sent, receipt } = t;
  const { to, value, data } = sent!;
  if (!to) {
    const made = decodeCreation(names, data);
    const address = receipt?.contractAddress;
    return {
      on: from,
      text: ['wallet signs ', callText(made)],
      back: address ? 'the contract' : undefined,
      more: [
        ...(address
          ? [fact('Contract', onChain(from, 'address', address, address))]
          : []),
        ...bytesBox('Creation code', data, made.words),
      ],
    };
  }
  const direct = straight(t);
  const call = decodeCall(names, direct ? direct.target : to, data);
  const there = NAME[other(from)];
  return {
    on: from,
    name: call.name,
    text:
      direct && !size(data)
        ? [
            `wallet signs a transfer of ${eth(value)} to ${call.name === 'wallet' ? 'its own address' : call.name} on ${there}`,
          ]
        : [
            'wallet signs ',
            callText(call, value),
            direct ? ` on ${there}` : '',
          ],
    more: [
      fact(
        'To',
        onChain(from, 'address', to, to),
        direct
          ? `, which stands on ${NAME[from]} for ${calledName(names, direct.target)} on ${there}`
          : ''
      ),
      fact('Value', value ? `${value} wei = ${eth(value)}` : '0'),
      ...(size(data)
        ? bytesBox('Calldata', data, call.words)
        : [fact('Calldata', 'none')]),
    ],
  };
}

/** Sepolia logs every move of ETH as an event of this address. */
const ETH_MOVES: Address = '0xfffffffffffffffffffffffffffffffffffffffe';

/** An event of a contract nobody named: as one of a token, or else its bytes. */
function eventOf(names: Names, on: Side, log: Log): Step {
  const { address, topics, data } = log;
  const token = { name: short(address), at: address, abi: erc20Abi };
  const event = decodeLog([...names, token], log);
  return {
    on,
    text: event
      ? [callText(event)]
      : [`${nameOf(names, address)} emits an event`],
    more: [
      fact('Emitted by', onChain(on, 'address', address, address)),
      ...(event
        ? []
        : [
            ...topics.map((topic, i) => fact(`Topic ${i}`, topic)),
            fact('Data', data),
          ]),
    ],
  };
}

function stepsOf(t: Trace, names: Names): Step[] {
  if (!t.sent) return [];
  const landed = !!t[other(t.from)];
  const steps = [signed(t, names)];
  for (const {
    on,
    target,
    data,
    value,
    read,
    nested,
    ran,
    result,
  } of t.calls) {
    const call = decodeCall(names, target, data);
    const back =
      ran === false || !result
        ? undefined
        : decodeResult(names, target, data, result);
    steps.push({
      on,
      nested,
      name: call.name,
      rest:
        call.name === 'Morpho.repay' &&
        call.args.some(([key, text]) => key === 'assets' && text === '0 USDC'),
      text: size(data)
        ? [callText(call, value), read ? ' read only' : '']
        : [`${call.name} receives ${eth(value)}`],
      back: back && listed(back.args),
      state:
        ran === false
          ? // It ran, and the code that called it failed afterwards.
            badge(result === undefined ? 'Undone' : 'Reverted', 'bad')
          : !landed
            ? badge(t.gone ? 'Settled' : 'Waiting')
            : ran === undefined
              ? badge('Unknown')
              : undefined,
      more: [
        fact('To', onChain(on, 'address', target, target)),
        ...(value ? [fact('Value', `${value} wei = ${eth(value)}`)] : []),
        ...(size(data)
          ? bytesBox('Calldata', data, call.words)
          : [fact('Calldata', 'none')]),
        ...(ran === false && result && size(result)
          ? [fact('Reverted with', decodeError(result, names))]
          : back
            ? bytesBox('Returned', result!, back.words)
            : landed && ran && result
              ? [fact('Returned', 'nothing')]
              : []),
      ],
    });
  }
  if (straight(t)) {
    for (const on of [other(t.from), t.from])
      for (const log of t[on]?.logs ?? [])
        if (
          ![chain[on].manager, ETH_MOVES].some((a) =>
            isAddressEqual(a, log.address)
          )
        )
          steps.push(eventOf(names, on, log));
    return steps;
  }
  for (const log of t.l2?.logs ?? []) {
    const event = decodeLog(names, log);
    if (event)
      steps.push({
        on: 'l2',
        name: event.name,
        text: [callText(event)],
        more: [
          fact(
            'Emitted by',
            onChain('l2', 'address', log.address, log.address)
          ),
        ],
      });
  }
  return steps;
}

/** What a transaction is, in one line. */
export const titleOf = (t: Titled, names: Names): (Node | string)[] =>
  !t.sent
    ? ['One transaction']
    : t.sent.to && !size(t.sent.data) && t.calls.length
      ? [
          `${eth(t.sent.value)} to ${calledName(names, t.calls[0].target)} on ${NAME[other(t.from)]}`,
        ]
      : signed(t, names).text.slice(1);

const stepList = (hash: Hash, steps: Step[]) =>
  el(
    'div',
    'trace-steps',
    ...steps.map(({ on, text, back, more, state, nested }, i) => {
      const node = el(
        'details',
        nested ? 'step is-nested' : 'step',
        el(
          'summary',
          undefined,
          el('span', 'step-no', String(i + 1)),
          tag(on),
          el(
            'span',
            'step-text',
            ...text,
            ...(back ? [el('span', 'step-back', ` → ${back}`)] : [])
          ),
          ...(state ? [state] : [])
        ),
        el('div', 'step-more', ...more)
      );
      node.id = `step-${hash}-${i + 1}`;
      node.dataset.steps = String(i + 1);
      return node;
    })
  );

/** The contract's own code, with the number of each step beside the line that made it. */
function codeBox(steps: Step[], { loop }: LoopContract) {
  const { name } = loop.contract;
  const [contract, fn] = steps[0]?.name?.split('.') ?? [];
  const blocks =
    contract === name &&
    sourceOf(
      loop,
      fn,
      steps.flatMap(({ name, rest }, i) =>
        name ? [{ name, rest, step: i + 1 }] : []
      )
    );
  if (!blocks) return undefined;
  return el(
    'div',
    'trace-code',
    el('h3', undefined, `${name}.sol, with the step each line made`),
    el(
      'div',
      'code',
      ...blocks.map((lines) =>
        el(
          'div',
          'code-block',
          ...lines.map(({ number, text, steps }) => {
            const line = el(
              'div',
              steps.length ? 'code-line is-step' : 'code-line',
              el('span', 'code-steps', steps.join(' ')),
              el('span', 'code-no', String(number)),
              el('code', undefined, text)
            );
            if (steps.length) line.dataset.steps = steps.join(' ');
            return line;
          })
        )
      )
    )
  );
}

/** Pointing at a step marks its line in the code, and the other way round. */
function linked(node: HTMLElement) {
  const parts = [...node.querySelectorAll<HTMLElement>('[data-steps]')];
  const of = (part?: HTMLElement | null) =>
    part?.dataset.steps!.split(' ') ?? [];
  const mark = (at: string[]) =>
    parts.forEach((part) =>
      part.classList.toggle(
        'is-lit',
        of(part).some((n) => at.includes(n))
      )
    );
  node.addEventListener('mouseover', (e) =>
    mark(of((e.target as HTMLElement).closest<HTMLElement>('[data-steps]')))
  );
  node.addEventListener('mouseleave', () => mark([]));
  return node;
}

/* Chains */

function payer(t: Trace, side: Side) {
  const { by, gas, fee } = t[side]!;
  const used = `${number(gas)} gas`;
  if (side === t.from) return [`${used}, ${eth(fee)} paid by the wallet`];
  return side === 'l1'
    ? [
        `${used} for the whole batch, ${eth(fee)} paid by the Composer `,
        onChain(side, 'address', by),
      ]
    : [`${used}, free. HydrationX delivers it with a system transaction`];
}

/** One chain's part of a transaction. */
function chainBox(t: Trace, side: Side) {
  const part = t[side];
  const lines: Node[] = [];
  if (part) {
    lines.push(
      fact('Block', `${number(part.block)}, ${clock(part.time)}`),
      fact(
        side === t.from
          ? 'Transaction'
          : side === 'l1'
            ? 'In batch'
            : 'Delivered in',
        ...[part.hash, ...(part.more ?? [])].flatMap((hash, i) => [
          i ? ', ' : '',
          onChain(side, 'tx', hash),
        ])
      ),
      fact('Gas', ...payer(t, side))
    );
  } else {
    if (side === t.from)
      lines.push(fact('Transaction', onChain(side, 'tx', t.hash)));
    lines.push(
      el(
        'p',
        undefined,
        t.gone
          ? `Settled. The public ${chain.l1.evmChain.name} RPC keeps the details for about a day and a half.`
          : phase(t) === 'refused'
            ? side === t.from
              ? failed(t)
                ? 'In a block, and failed there'
                : 'In no block'
              : 'Nothing ran here'
            : t.onlyRead && side !== t.from
              ? 'No transaction here. The calls to HydrationX only read, or failed.'
              : side === t.from && ['done', 'alone'].includes(phase(t))
                ? `In a block. The public ${chain.l1.evmChain.name} RPC does not serve it.`
                : 'Not in a block yet'
      )
    );
  }
  return el(
    'div',
    `chain is-${side}`,
    el('h3', undefined, tag(side), TITLE[side]),
    ...lines
  );
}

/* Before and after */

function changeTable(changes: Change[]) {
  const changed = changes.filter((c) => c.before !== c.after);
  const same = changes.filter((c) => c.before === c.after);
  const cell = (...children: (Node | string)[]) =>
    el('td', undefined, ...children);
  return [
    el('h3', undefined, 'Before and after'),
    el(
      'div',
      'table-wrap',
      el(
        'table',
        'table changes',
        el(
          'thead',
          undefined,
          el(
            'tr',
            undefined,
            ...['', 'Value', 'One block before', 'In its block'].map((text) =>
              el('th', undefined, text)
            )
          )
        ),
        el(
          'tbody',
          undefined,
          ...changed.map(({ on, what, before, after }) =>
            el(
              'tr',
              undefined,
              cell(tag(on)),
              cell(what),
              cell(before),
              cell(after)
            )
          )
        )
      )
    ),
    ...(same.length
      ? [
          el(
            'p',
            'hint',
            `Not changed: ${same.map(({ on, what, after }) => `${what} on ${NAME[on]} (${after})`).join(', ')}.`
          ),
        ]
      : []),
  ];
}

/* The whole */

/** Where the calls ran and how the two chains stay together, for this kind of transaction. */
function explain(
  t: Trace,
  names: Names,
  loop?: LoopContract,
  caller?: Address
): (Node | string)[] | undefined {
  if (!t.sent) return undefined;
  const here = NAME[t.from];
  const there = NAME[other(t.from)];
  // A transaction that only reads names no calls until its batch is found.
  if (
    !t.calls.length &&
    t.sent.to &&
    !isAddressEqual(t.sent.to, chain[t.from].manager)
  )
    return undefined;
  if (!t.calls.length)
    return t.sent.to
      ? [
          `Runs on ${here} only. It creates the address that stands here for ${decodeCall(names, t.sent.to, t.sent.data).args[0]?.[1] ?? 'an address'} on ${there}. From then on, calls and ETH sent to it arrive there. Needed once, whoever sends it.`,
        ]
      : [
          `Runs on ${here} only.`,
          loop
            ? " The constructor also works out the contract's account on Ethereum."
            : '',
        ];
  const direct = straight(t);
  if (direct && size(direct.data)) {
    const name = nameOf(names, direct.target);
    return [
      'The wallet calls ',
      onChain(t.from, 'address', t.sent.to!),
      `, which stands on ${here} for ${name} on ${there}. The EEZ contract passes the call on, and ${name} runs it on ${there}. `,
      ...(caller
        ? [
            'It sees ',
            onChain(other(t.from), 'address', caller),
            ` as the caller, which stands on ${there} for the wallet, and not the wallet itself. `,
          ]
        : []),
      ...(t.sent.value ? [`${eth(t.sent.value)} goes with it. `] : []),
      'The Composer ran it first to learn the answer. Both chains keep it with that answer, or neither keeps anything.',
    ];
  }
  if (direct && t.from === 'l1')
    return [
      'The EEZ contract on L1 keeps the ETH, and HydrationX pays the same amount out. The transaction works only in the block that also has the batch with its delivery.',
    ];
  if (direct)
    return [
      'The ETH leaves HydrationX, and the EEZ contract on L1 pays the same amount out of what it holds. Both happen or neither does.',
    ];
  if (t.from === 'l1') return undefined;
  return [
    'The wallet signs step 1 and nothing else. The Composer runs it first to learn every call and every answer, and puts them in a batch. In that batch Ethereum runs the same calls for real. If one of them gives another answer, neither chain keeps anything from this transaction, and the Composer tries again.',
    ...(loop
      ? [
          ' On L1 the calls come from ',
          el('code', undefined, 'loop@L1'),
          ' (',
          onChain('l1', 'address', loop.account),
          `), the account of ${loop.loop.contract.name} there. It holds the position.`,
        ]
      : []),
  ];
}

/**
 * One transaction on both chains: how far it is, its part on each, every call
 * with its bytes, what changed, and the code that made the calls.
 *
 * @param caller - stands for the wallet on the other chain
 */
export function renderTrace(
  t: Trace,
  names: Names,
  changes?: Change[],
  loop?: LoopContract,
  caller?: Address
): Node[] {
  const now = phase(t);
  const parts: Node[] = [];
  const at = STAGE[now];
  if (at !== undefined) {
    parts.push(
      el(
        'ol',
        'stages',
        ...STAGES.map((label, i) =>
          el('li', i < at ? 'is-done' : i === at ? 'is-now' : '', label)
        )
      )
    );
    const reason = t.submission?.blocking?.condition?.reason;
    if (reason)
      parts.push(
        notice(
          'warn',
          'The Composer holds it back',
          BLOCKED[reason] ?? `Its reason: ${reason}.`
        )
      );
  }
  if (now === 'refused') {
    parts.push(
      notice(
        'bad',
        'Nothing was kept',
        nothingKept(t) +
          (t.dropped ? ` It ended with ${decodeError(t.dropped, names)}.` : '')
      )
    );
  }
  const text = now !== 'refused' && explain(t, names, loop, caller);
  if (text) parts.push(el('p', 'hint about', ...text));
  const sides: Side[] = now === 'alone' ? [t.from] : [t.from, other(t.from)];
  parts.push(
    el(
      'div',
      'chains',
      ...sides.map((side) => chainBox(t, side)),
      ...(t.l1 && t.l2 && t.l1.time === t.l2.time
        ? [
            el(
              'p',
              'together',
              'Both blocks have the same timestamp: they are one step for both chains.'
            ),
          ]
        : [])
    )
  );

  const steps = stepsOf(t, names);
  const code = loop && codeBox(steps, loop);
  const side = [
    ...(changes?.some((c) => c.before !== c.after) ? changeTable(changes) : []),
    ...(code ? [code] : []),
  ];
  if (steps.length)
    parts.push(
      linked(
        el(
          'div',
          side.length ? 'trace-body has-side' : 'trace-body',
          el(
            'div',
            undefined,
            el('h3', undefined, 'What ran, in order'),
            stepList(t.hash, steps)
          ),
          ...(side.length ? [el('div', 'trace-side', ...side)] : [])
        )
      )
    );
  return parts;
}

const decodeTx = (names: Names, { to, data = '0x' }: Tx, target?: Target) =>
  to
    ? decodeCall(names, target?.address ?? to, data)
    : decodeCreation(names, data);

/** The call a transaction makes, in one line. */
export const describe = (names: Names, tx: Tx) =>
  callText(decodeTx(names, tx), tx.value).textContent!;

/**
 * What a button will ask the wallet to sign.
 *
 * @param target - what it calls on the other chain, when it goes straight there
 */
export function renderTx(
  side: Side,
  names: Names,
  tx: Tx,
  target?: Target
): Node[] {
  const { to, value = 0n, data = '0x' } = tx;
  const call = decodeTx(names, tx, target);
  const there = other(side);
  return [
    ...(size(data) ? [el('p', undefined, callText(call, value))] : []),
    fact('Chain', `${chain[side].evmChain.name}, ${chain[side].evmChain.id}`),
    fact(
      'RPC',
      tx.local && side === 'l1'
        ? "the wallet's own for Sepolia"
        : chain[side].front
    ),
    fact(
      'To',
      ...(to
        ? [
            onChain(side, 'address', to, to),
            target
              ? `, which stands on ${NAME[side]} for ${calledName(names, target.address)} on ${NAME[there]}`
              : '',
          ]
        : ['empty, so it creates a contract'])
    ),
    ...(target
      ? [
          fact(
            'Runs at',
            onChain(there, 'address', target.address, target.address),
            ` on ${NAME[there]}`
          ),
          fact(
            'Caller there',
            onChain(there, 'address', target.caller, target.caller),
            `, which stands on ${NAME[there]} for the wallet`
          ),
        ]
      : []),
    fact('Value', value ? `${value} wei = ${eth(value)}` : '0'),
    ...(size(data)
      ? bytesBox(to ? 'Calldata' : 'Creation code', data, call.words)
      : [fact('Calldata', 'none')]),
  ];
}
