import { bindSearch } from './shared/ui';

const search = document.getElementById('search') as HTMLInputElement;
const empty = document.getElementById('empty') as HTMLElement;
const emptyTerm = document.getElementById('empty-term') as HTMLElement;
const clear = document.getElementById('clear-search') as HTMLButtonElement;
const listHead = document.querySelector('.list-head') as HTMLElement;
const tools = [...document.querySelectorAll<HTMLElement>('[data-tool]')];
const pills = [
  ...document.querySelectorAll<HTMLButtonElement>('[data-filter]'),
];

let filter = 'all';

/**
 * Show the tools matching the search and the section filter.
 *
 * - Search covers all seven by name, task and category
 * - The section filter applies to the lower list only
 */
function apply() {
  const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const tool of tools) {
    const hay = tool.dataset.search ?? '';
    const matches = terms.every((t) => hay.includes(t));
    const inList = tool.tagName === 'LI';
    const passes =
      !inList || filter === 'all' || tool.dataset.section === filter;
    tool.hidden = !(matches && passes);
    if (!tool.hidden) shown++;
  }
  const listShown = tools.some((t) => t.tagName === 'LI' && !t.hidden);
  listHead.hidden = !listShown && terms.length > 0;
  empty.hidden = shown > 0;
  emptyTerm.textContent = search.value.trim();
}

pills.forEach((pill) =>
  pill.addEventListener('click', () => {
    filter = pill.dataset.filter!;
    pills.forEach((p) => p.setAttribute('aria-pressed', String(p === pill)));
    apply();
  })
);

search.addEventListener('input', apply);
bindSearch(search, apply);
clear.addEventListener('click', () => {
  search.value = '';
  apply();
  search.focus();
});
