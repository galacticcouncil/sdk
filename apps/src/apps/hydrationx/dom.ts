import { short, Side } from '@galacticcouncil/sdk-eez';
import { BaseError, formatUnits } from 'viem';

import { el, errorText } from '../../shared/ui';
import { isRejection } from '../../shared/wallet';
import { Loop, LOOPS, Position } from './loops';
import { explorer, NAME } from './networks';

export const loopUrl = (id: string) => `/apps/hydrationx/loop/?loop=${id}`;

/** Adds the tab of each loop. */
export function loopTabs(current?: Loop) {
  const tabs = LOOPS.map((loop) => {
    const tab = el('a', 'pill', loop.title);
    tab.href = loopUrl(loop.id);
    if (loop === current) tab.setAttribute('aria-current', 'page');
    return tab;
  });
  document.querySelector('.tabs')!.append(...tabs);
}

/** The mark of a chain. */
export const tag = (side: Side) => el('span', `side is-${side}`, NAME[side]);

/** A transaction or an address, linked to the explorer of its chain. */
export function onChain(
  side: Side,
  kind: 'tx' | 'address',
  id: string,
  text = short(id)
) {
  const a = el('a', `mono on-${side}`, text);
  a.href = explorer(side, kind, id);
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

export const stat = (label: string, value: Node | string) =>
  el(
    'div',
    'stat',
    el('span', 'stat-label', label),
    el('span', 'stat-value', value)
  );

export const number = (value: bigint) => value.toLocaleString('en-US');

/** `$138,336.00` or `5,066.00 USDC` */
export function money(
  value: bigint,
  { symbol, decimals }: Pick<Position, 'symbol' | 'decimals'>
) {
  const text = Number(formatUnits(value, decimals)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return symbol === '$' ? symbol + text : `${text} ${symbol}`;
}

export const plural = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? '' : 's'}`;

export function ago(time: number) {
  const seconds = Math.max(0, Math.round(Date.now() / 1000 - time));
  if (seconds < 60) return seconds + ' s ago';
  if (seconds < 3_600) return Math.floor(seconds / 60) + ' min ago';
  return Math.floor(seconds / 3_600) + ' h ago';
}

/** `28 Dec 2026, 13:46:48 UTC`, from seconds. */
export const clock = (time: number) =>
  new Date(time * 1000).toLocaleString('en-GB', {
    timeZone: 'UTC',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }) + ' UTC';

/** `28 Dec, 13:46`, in UTC, from seconds. */
export const shortClock = (time: number) =>
  new Date(time * 1000).toLocaleString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export const words = (e: unknown) => {
  if (isRejection(e)) return 'You declined the request in the wallet.';
  return e instanceof BaseError ? e.shortMessage : errorText(e);
};

/** Replaces the contents of a node. A child with an id keeps the focus it had. */
export function fill(target: HTMLElement, ...children: (Node | string)[]) {
  const focused = target.contains(document.activeElement)
    ? document.activeElement!.id
    : '';
  target.replaceChildren(...children);
  if (focused) document.getElementById(focused)?.focus();
}

const drawn = new WeakMap<HTMLElement, string>();

/**
 * Like `fill`, but only when the contents differ from the last time, so that a
 * selection stays. Opened details with an id stay open.
 */
export function redraw(target: HTMLElement, ...children: (Node | string)[]) {
  const next = el('div', undefined, ...children);
  if (drawn.get(target) === next.innerHTML) return;
  drawn.set(target, next.innerHTML);
  const open = [...target.querySelectorAll('details[open][id]')];
  for (const { id } of open) {
    next.querySelector('#' + id)?.setAttribute('open', '');
  }
  fill(target, ...next.childNodes);
}

/** Runs a job now and again after each `ms`, while the page is visible. */
export function every(ms: number, job: () => Promise<void>) {
  const run = async () => {
    if (!document.hidden) await job().catch(() => {});
    setTimeout(run, ms);
  };
  void run();
}
