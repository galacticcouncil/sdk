import { icon, IconName } from './icons';
import { shortAddress, wallet } from './wallet';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: (Node | string | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter((child) => child !== undefined));
  return node;
}

export function row(term: string, value: Node) {
  const node = el('div', 'kv');
  node.append(el('span', 'kv-term', term), value);
  return node;
}

/** Key/value row; the value is set as text, never markup. */
export const line = (term: string, value: string, title?: string) => {
  const code = el('code', 'kv-value', value);
  if (title) code.title = title;
  return row(term, code);
};

export type Health = 'ok' | 'warn' | 'bad' | 'info' | 'none';

export const badge = (text: string, health: Health = 'none') =>
  el('span', 'badge is-' + health, text);

export function button(
  label: string,
  className = 'btn-primary',
  trailing?: IconName
) {
  const node = el('button', className);
  node.type = 'button';
  node.append(el('span', 'btn-label', label));
  if (trailing) node.append(icon(trailing));
  node.append(el('span', 'btn-spinner'));
  return node;
}

export function setLabel(btn: HTMLButtonElement, label: string) {
  const slot = btn.querySelector('.btn-label');
  if (slot) slot.textContent = label;
  else btn.textContent = label;
}

export function notice(
  health: 'warn' | 'bad' | 'info',
  title: string,
  text?: string
) {
  const node = el('div', 'notice is-' + health);
  node.setAttribute('role', health === 'info' ? 'status' : 'alert');
  node.append(icon('warning'));
  const body = el('div');
  body.append(el('strong', undefined, title));
  if (text) body.append(el('p', undefined, text));
  node.append(body);
  return node;
}

/**
 * Wire a search input to the page's keyboard conventions.
 *
 * - "/" focuses it unless the user is already typing somewhere
 * - Escape clears it and calls `onChange`
 *
 * @param input - the search field
 * @param onChange - re-applies the filter after a clear
 */
export function bindSearch(input: HTMLInputElement, onChange: () => void) {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && input.value) {
      input.value = '';
      onChange();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) {
      return;
    }
    e.preventDefault();
    input.focus();
  });
}

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

/**
 * Activity log bound to the page's `#status` card.
 *
 * - The card is a polite live region
 * - Lines are appended as text
 */
export function activity() {
  const card = document.getElementById('status') as HTMLElement;
  const title = document.getElementById('status-title') as HTMLElement;
  const log = document.getElementById('status-log') as HTMLElement;
  card.setAttribute('aria-live', 'polite');
  const set = (heading: string, text?: string) => {
    card.hidden = false;
    title.textContent = heading;
    if (text !== undefined) log.textContent += text + '\n';
  };
  return {
    set: set,
    clear() {
      card.hidden = true;
      log.textContent = '';
    },
    error: (e: unknown) => set('Failed', errorText(e)),
  };
}

/**
 * Run `job` with only `controls` disabled.
 *
 * - Leaves header, navigation and unrelated actions usable
 * - `done` recomputes each control's business eligibility afterwards
 */
export async function busy(
  controls: (
    | HTMLButtonElement
    | HTMLInputElement
    | HTMLSelectElement
    | HTMLTextAreaElement
  )[],
  job: () => Promise<void>,
  options: { onError?: (e: unknown) => void; done?: () => void } = {}
) {
  controls.forEach((c) => {
    c.disabled = true;
    c.classList.add('is-busy');
  });
  try {
    await job();
  } catch (e) {
    options.onError?.(e);
  } finally {
    controls.forEach((c) => {
      c.disabled = false;
      c.classList.remove('is-busy');
    });
    options.done?.();
  }
}

/**
 * Column labels of a table, for its stacked layout on narrow screens.
 *
 * - A header's `data-label` stands in for a header too long to repeat
 */
export function columnLabels(table: HTMLTableElement): string[] {
  return [...table.querySelectorAll('thead th')].map(
    (th) => (th as HTMLElement).dataset.label ?? th.textContent!.trim()
  );
}

/**
 * Label each cell of `row` with its column.
 *
 * - The stacked layout shows the label beside the value
 * - A spanning cell takes the label of its first column
 */
export function labelCells(row: HTMLTableRowElement, labels: string[]) {
  let i = 0;
  for (const td of row.cells) {
    td.dataset.label = labels[i] ?? '';
    i += td.colSpan;
  }
  return row;
}

/** Deterministic two-hue gradient for an address. */
export function avatar(address: string, large = false) {
  let h = 0;
  for (const ch of address.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a = h % 360;
  const b = (a + 60 + ((h >> 9) % 120)) % 360;
  const node = el('span', large ? 'avatar lg' : 'avatar');
  node.style.background = `linear-gradient(135deg, hsl(${a} 85% 72%), hsl(${b} 80% 62%))`;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

export function copyButton(value: () => string, label = 'Copy address') {
  const node = el('button', 'modal-close');
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  node.append(icon('copy'));
  node.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value());
      node.replaceChildren(icon('check'));
      setTimeout(() => node.replaceChildren(icon('copy')), 1200);
    } catch {
      // Clipboard blocked - the value stays selectable on screen.
    }
  });
  return node;
}

/** Wire every `[data-paste="<id>"]` button to paste into that field. */
/**
 * Shortened address as a key/value value, with an inline copy control.
 *
 * - Hover shows the full address; copy copies it in full
 * - The copy glyph lines up with the right edge of the other values
 *
 * @param address - the full address
 */
export function addressValue(address: string) {
  const node = el('span', 'kv-value kv-copy');
  node.title = address;
  const copy = copyButton(() => address);
  copy.classList.add('is-inline');
  node.append(el('span', undefined, shortAddress(address)), copy);
  return node;
}

export function bindPaste(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>('[data-paste]').forEach((btn) => {
    const target = document.getElementById(btn.dataset.paste!) as
      | HTMLInputElement
      | HTMLTextAreaElement
      | null;
    if (!target) return;
    if (!navigator.clipboard?.readText) {
      btn.hidden = true;
      return;
    }
    btn.addEventListener('click', async () => {
      try {
        target.value = (await navigator.clipboard.readText()).trim();
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.focus();
      } catch {
        target.focus();
      }
    });
  });
}

/**
 * Open/close a popover anchored to `trigger`.
 *
 * - Escape and outside clicks close it; focus returns to the trigger
 */
export function popover(trigger: HTMLElement, panel: HTMLElement) {
  const close = () => {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside);
    document.removeEventListener('keydown', escape);
  };
  const outside = (e: Event) => {
    const target = e.target as Node;
    if (!trigger.contains(target) && !panel.contains(target)) close();
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      close();
      trigger.focus();
    }
  };
  const open = () => {
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
  };
  panel.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', () => (panel.hidden ? open() : close()));
  return { open: open, close: close };
}

export type ReviewOptions = {
  title: string;
  lede: string;
  rows: [term: string, value: string][];
  warning?: { title: string; text: string };
  confirm: string;
  danger?: boolean;
};

/**
 * Accessible review dialog before a wallet request.
 *
 * - Focus starts on Cancel; Escape, close and Cancel resolve `false`
 * - Resolves `false` as well when the wallet session changes while open
 * - Only the explicit confirm resolves `true`
 */
export function review(options: ReviewOptions): Promise<boolean> {
  const opener = document.activeElement as HTMLElement | null;
  const dialog = el('dialog', 'modal');
  const titleId = 'review-' + Math.random().toString(36).slice(2);
  dialog.setAttribute('aria-labelledby', titleId);

  const head = el('div', 'modal-head');
  const h2 = el('h2', undefined, options.title);
  h2.id = titleId;
  const close = el('button', 'modal-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.append(icon('x'));
  head.append(h2, close);

  const rows = el('div', 'modal-rows');
  rows.append(...options.rows.map(([term, value]) => line(term, value)));

  const cancel = button('Cancel', 'btn-ghost');
  const confirm = button(
    options.confirm,
    options.danger ? 'btn-danger' : 'btn-primary',
    'arrow-right'
  );
  const actions = el('div', 'modal-actions');
  actions.append(cancel, confirm);

  dialog.append(head, el('p', 'modal-lede', options.lede), rows);
  if (options.warning) {
    const warn = notice('bad', options.warning.title, options.warning.text);
    warn.style.marginTop = '18px';
    dialog.append(warn);
  }
  dialog.append(actions);
  document.body.append(dialog);

  return new Promise((resolve) => {
    const revision = wallet.snapshot().revision;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      dialog.close();
      dialog.remove();
      opener?.focus?.();
      resolve(ok);
    };
    const unsubscribe = wallet.subscribe((s) => {
      if (s.revision !== revision) finish(false);
    });
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(false);
    });
    close.addEventListener('click', () => finish(false));
    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(true));
    dialog.showModal();
    cancel.focus();
  });
}
