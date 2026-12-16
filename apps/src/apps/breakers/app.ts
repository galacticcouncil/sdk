import {
  ASSET_PERIOD,
  AssetRow,
  currentBlock,
  GlobalState,
  loadAssets,
  loadGlobal,
  loadNtt,
  Meter,
  NttRow,
} from './breakers';
import {
  badge,
  bindSearch,
  busy,
  columnLabels,
  el,
  errorText,
  Health,
  labelCells,
  line,
  notice,
} from '../../shared/ui';

const refreshBtn = document.getElementById('refresh') as HTMLButtonElement;
const filterEl = document.getElementById('filter') as HTMLInputElement;
const summaryEl = document.getElementById('summary') as HTMLElement;
const globalEl = document.getElementById('global') as HTMLElement;
const assetsEl = document.getElementById('assets') as HTMLElement;
const nttEl = document.getElementById('ntt') as HTMLElement;
const assetLabels = columnLabels(
  document.getElementById('assets-table') as HTMLTableElement
);
const nttLabels = columnLabels(
  document.getElementById('ntt-table') as HTMLTableElement
);
const assetsSubEl = document.getElementById('assets-sub') as HTMLElement;
const assetsNoteEl = document.getElementById('assets-note') as HTMLElement;
const nttNoteEl = document.getElementById('ntt-note') as HTMLElement;

assetsSubEl.textContent =
  `Fixed ${ASSET_PERIOD.label} window (${ASSET_PERIOD.blocks.toLocaleString('en-US')} blocks), ` +
  'resets on the next mint after expiry';

/**
 * Last good read of one section.
 *
 * - `at` is when the rows were loaded; null until the first success
 * - A failed refresh keeps the rows and only marks them stale
 */
type Section<T> = { rows: T; at: Date | null; error: unknown };

const assets: Section<AssetRow[]> = { rows: [], at: null, error: null };
const ntt: Section<NttRow[]> = { rows: [], at: null, error: null };
const global: Section<GlobalState | null> = {
  rows: null,
  at: null,
  error: null,
};
const block: Section<number | null> = { rows: null, at: null, error: null };

function cell(className?: string, ...children: (Node | string)[]) {
  const td = el('td', className);
  td.append(...children);
  return td;
}

/** Bar plus its numbers, the colour carried by the health class. */
function meter(m: Meter, name: string) {
  const wrap = el('div', 'meter is-' + m.health);
  const bar = el('div', 'meter-bar');
  bar.setAttribute('role', 'meter');
  bar.setAttribute('aria-label', name);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', String(Math.round(m.fill * 100)));
  bar.setAttribute('aria-valuetext', m.label);
  const fill = el('div', 'meter-fill');
  fill.style.width = Math.round(m.fill * 100) + '%';
  bar.append(fill);
  wrap.append(bar, el('span', 'meter-label', m.label));
  return wrap;
}

function stat(label: string, value: string, health: Health = 'none') {
  const node = el('div', 'stat is-' + health);
  node.append(el('span', 'stat-label', label), el('span', 'stat-value', value));
  return node;
}

function messageRow(colspan: number, message: string) {
  const row = el('tr');
  const td = cell('hint', message);
  td.setAttribute('colspan', String(colspan));
  row.append(td);
  return row;
}

const time = (d: Date) =>
  d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

/**
 * Error notice for one section.
 *
 * - With earlier rows, says they are stale and from when
 * - Without, the table stays empty and the notice says why
 */
function sectionNotice(section: Section<unknown>, what: string) {
  if (!section.error) return [];
  const node = section.at
    ? notice(
        'warn',
        `Showing ${what} from ${time(section.at)}`,
        `Refresh failed: ${errorText(section.error)}`
      )
    : notice('bad', `Could not load ${what}`, errorText(section.error));
  node.classList.add('section-error');
  return [node];
}

function matches(row: object, needle: string) {
  if (!needle) return true;
  return Object.values(row)
    .filter((v): v is string => typeof v === 'string')
    .some((v) => v.toLowerCase().includes(needle));
}

function renderSummary() {
  if (block.rows === null) {
    summaryEl.replaceChildren(
      block.error
        ? stat('Block', 'Unavailable', 'bad')
        : stat('Block', 'Loading…')
    );
    return;
  }
  const locked = assets.rows.filter((r) => r.locked).length;
  const tight = ntt.rows.filter((r) => !r.error && r.headroom < 0.2).length;
  summaryEl.replaceChildren(
    stat('Block', '#' + block.rows.toLocaleString('en-US')),
    assets.at
      ? stat('Locked assets', String(locked), locked ? 'bad' : 'ok')
      : stat('Locked assets', '–'),
    ntt.at
      ? stat('Legs under 20% headroom', String(tight), tight ? 'warn' : 'ok')
      : stat('Legs under 20% headroom', '–')
  );
}

function renderGlobal() {
  const state = global.rows;
  const errors = sectionNotice(global, 'global limits');
  if (!state) {
    globalEl.replaceChildren(
      ...errors,
      ...(errors.length ? [] : [el('p', 'hint', 'Loading…')])
    );
    return;
  }
  if (!state.configured) {
    globalEl.replaceChildren(...errors, el('p', 'hint', 'Not configured.'));
    return;
  }
  const head = el('div', 'global-head');
  head.append(
    badge(state.lockdown ? 'Lockdown' : 'Active', state.meter.health),
    meter(state.meter, 'Global withdrawal usage')
  );
  const rows = el('div', 'global-rows');
  rows.append(...state.rows.map((r) => line(r.term, r.value)));
  globalEl.replaceChildren(...errors, head, rows);
}

function renderAssets() {
  assetsNoteEl.replaceChildren(...sectionNotice(assets, 'asset limits'));
  if (!assets.at) {
    assetsEl.replaceChildren(
      messageRow(7, assets.error ? 'No data.' : 'Loading…')
    );
    return;
  }
  const needle = filterEl.value.trim().toLowerCase();
  const rows = assets.rows.filter((r) => matches(r, needle));
  if (!rows.length) {
    assetsEl.replaceChildren(
      messageRow(7, needle ? 'Nothing matches.' : 'No assets.')
    );
    return;
  }
  assetsEl.replaceChildren(
    ...rows.map((r) => {
      const tr = el('tr', r.locked ? 'is-locked' : undefined);
      const name = cell('kind', el('strong', undefined, r.asset));
      name.append(el('span', 'soft', ' #' + r.assetId));
      tr.append(
        name,
        cell(undefined, badge(r.status, r.health)),
        cell('soft', r.category),
        cell('num delta', r.netChange),
        cell('num', r.limit),
        cell('wide', meter(r.usage, r.asset + ' usage')),
        cell('wide', meter(r.window, r.asset + ' window'))
      );
      return labelCells(tr, assetLabels);
    })
  );
}

function renderNtt() {
  nttNoteEl.replaceChildren(...sectionNotice(ntt, 'NTT limits'));
  if (!ntt.at) {
    nttEl.replaceChildren(messageRow(5, ntt.error ? 'No data.' : 'Loading…'));
    return;
  }
  const needle = filterEl.value.trim().toLowerCase();
  const rows = ntt.rows.filter((r) => matches(r, needle));
  if (!rows.length) {
    nttEl.replaceChildren(
      messageRow(5, needle ? 'Nothing matches.' : 'No legs.')
    );
    return;
  }
  nttEl.replaceChildren(
    ...rows.map((r) => {
      const tr = el('tr');
      tr.append(cell('kind', r.leg), cell(undefined, badge(r.asset, 'none')));
      if (r.error) {
        const td = cell('msg', r.error);
        td.setAttribute('colspan', '3');
        tr.append(td);
        return labelCells(tr, nttLabels);
      }
      tr.append(
        cell(
          'wide',
          meter(r.send, r.leg + ' send'),
          el('span', 'last', r.sendLast)
        ),
        cell(
          'wide',
          meter(r.receive, r.leg + ' receive'),
          el('span', 'last', r.receiveLast)
        ),
        cell('soft', r.window)
      );
      return labelCells(tr, nttLabels);
    })
  );
}

/** Store a read into its section; a failure keeps the previous rows. */
async function load<T>(
  section: Section<T>,
  read: () => Promise<T>,
  paint: () => void
) {
  try {
    section.rows = await read();
    section.at = new Date();
    section.error = null;
  } catch (e) {
    section.error = e;
  }
  paint();
}

async function refresh() {
  await load(block, currentBlock, renderSummary);
  const height = block.rows;
  // Independent reads - one failing rpc must not blank the others.
  await Promise.all([
    load(global, loadGlobal, renderGlobal),
    height === null
      ? load(assets, () => Promise.reject(block.error), renderAssets)
      : load(assets, () => loadAssets(height), renderAssets),
    load(ntt, loadNtt, renderNtt),
  ]);
  renderSummary();
}

filterEl.addEventListener('input', () => {
  renderAssets();
  renderNtt();
});
bindSearch(filterEl, () => {
  renderAssets();
  renderNtt();
});
refreshBtn.addEventListener('click', () => busy([refreshBtn], refresh));

renderSummary();
renderGlobal();
renderAssets();
renderNtt();
busy([refreshBtn], refresh);
