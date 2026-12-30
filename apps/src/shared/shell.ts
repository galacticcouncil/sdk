import { hydrateIcons, icon, mark } from './icons';
import {
  avatar,
  bindPaste,
  button,
  copyButton,
  el,
  errorText,
  line,
  badge,
  notice,
  popover,
} from './ui';
import {
  AccountOption,
  isRejection,
  networkName,
  ProviderOption,
  Session,
  shortAddress,
  wallet,
  WalletKind,
} from './wallet';

export type Section = 'recovery' | 'monitoring' | 'operations';

export type Route = {
  id: string;
  name: string;
  section: Section;
  href: string;
  description: string;
};

export const SECTIONS: Record<Section, string> = {
  recovery: 'Recovery',
  monitoring: 'Monitoring',
  operations: 'Operations',
};

export const ROUTES: Route[] = [
  {
    id: 'rescue',
    name: 'Rescue',
    section: 'recovery',
    href: '/apps/rescue/',
    description: 'Recover a bridge deposit held in a phantom account.',
  },
  {
    id: 'claim',
    name: 'Claim',
    section: 'recovery',
    href: '/apps/claim/',
    description: 'Redeem a Wormhole NTT transfer that never arrived.',
  },
  {
    id: 'breakers',
    name: 'Circuit Breakers',
    section: 'monitoring',
    href: '/apps/breakers/',
    description: 'Check bridge limits and remaining transfer capacity.',
  },
  {
    id: 'amm',
    name: 'AMM Monitor',
    section: 'monitoring',
    href: '/apps/amm/',
    description: 'Track liquidity pool changes block by block.',
  },
  {
    id: 'tc-voting',
    name: 'TC Voting',
    section: 'operations',
    href: '/apps/tc-voting/',
    description: 'Vote on or close Technical Committee proposals.',
  },
  {
    id: 'dispatch',
    name: 'Dispatch',
    section: 'operations',
    href: '/apps/dispatch/',
    description: 'Run a Substrate call from an EVM account.',
  },
  {
    id: 'killswitch-xcm',
    name: 'XCM Kill Switch',
    section: 'operations',
    href: '/apps/killswitch-xcm/',
    description: 'Suspend cross-chain messages from a committee seat.',
  },
  {
    id: 'killswitch-ntt',
    name: 'NTT Kill Switch',
    section: 'operations',
    href: '/apps/killswitch-ntt/',
    description: 'Pause Wormhole NTT bridges from a committee seat.',
  },
  {
    id: 'hydrationx',
    name: 'HydrationX',
    section: 'operations',
    href: '/apps/hydrationx/',
    description: 'Send transactions that run on Ethereum and the L2 at once.',
  },
];

const EXTERNAL = [
  { name: 'Scan', href: 'https://scan.play.hydration.cloud/' },
  { name: 'Explorer', href: 'https://hydration-explorer.neckwork.net/' },
];

const SOURCE = 'https://github.com/galacticcouncil/sdk';
const THEME_KEY = 'hydration-utilities:theme';

// --- theme ---

const currentTheme = () =>
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

function setTheme(theme: 'light' | 'dark') {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage off: the choice lasts for this page.
  }
  document
    .querySelectorAll<HTMLElement>('[data-theme-toggle]')
    .forEach(paintThemeToggle);
}

function paintThemeToggle(btn: HTMLElement) {
  const light = currentTheme() === 'light';
  const label = light ? 'Switch to dark theme' : 'Switch to light theme';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  const glyph = icon(light ? 'moon' : 'sun');
  const text = btn.querySelector('.row-label');
  if (text) {
    text.textContent = light ? 'Dark theme' : 'Light theme';
    btn.querySelector('svg')?.replaceWith(glyph);
  } else {
    btn.replaceChildren(glyph);
  }
}

function themeToggle(asRow = false) {
  const btn = el('button', asRow ? 'row' : 'icon-btn theme-toggle');
  btn.type = 'button';
  btn.dataset.themeToggle = '';
  if (asRow) btn.append(el('span', 'row-label'), icon('sun'));
  paintThemeToggle(btn);
  btn.addEventListener('click', () =>
    setTheme(currentTheme() === 'light' ? 'dark' : 'light')
  );
  return btn;
}

// --- picker ---

type Step =
  | { name: 'kinds' }
  | { name: 'providers'; kind: WalletKind }
  | { name: 'pending'; option: ProviderOption }
  | { name: 'accounts'; option: ProviderOption; accounts: AccountOption[] };

let picker: HTMLDialogElement | undefined;

/**
 * Open the shared connect picker.
 *
 * - The only place a wallet permission request starts
 * - `kind` skips the first step; `providerId` asks that wallet directly
 */
export function openWalletPicker(
  start: { kind?: WalletKind; providerId?: string } = {}
) {
  if (picker?.open) return;
  const opener = document.activeElement as HTMLElement | null;
  const dialog = el('dialog', 'modal is-narrow');
  dialog.setAttribute('aria-labelledby', 'picker-title');
  picker = dialog;
  let error: string | undefined;
  let chosen = false;

  const close = () => {
    if (!chosen) wallet.cancel();
    offProviders();
    dialog.close();
    dialog.remove();
    picker = undefined;
    opener?.focus?.();
  };

  const head = (title: string) => {
    const node = el('div', 'modal-head');
    const h2 = el('h2', undefined, title);
    h2.id = 'picker-title';
    const x = el('button', 'modal-close');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.append(icon('x'));
    x.addEventListener('click', close);
    node.append(h2, x);
    return node;
  };

  const back = (to: Step) => {
    const node = el('button', 'link-btn picker-back');
    node.type = 'button';
    node.append(icon('arrow-left'), document.createTextNode('Back'));
    node.addEventListener('click', () => {
      error = undefined;
      wallet.cancel();
      render(to);
    });
    return node;
  };

  const option = (
    title: string,
    sub: string | undefined,
    lead: Node,
    onClick: () => void,
    current = false
  ) => {
    const node = el('button', 'option');
    node.type = 'button';
    const text = el('div');
    text.append(el('strong', undefined, title));
    if (sub) text.append(el('span', undefined, sub));
    node.append(
      lead,
      text,
      current ? badge('Selected', 'ok') : icon('chevron-right')
    );
    node.addEventListener('click', onClick);
    return node;
  };

  const tile = (name: 'ethereum' | 'polkadot', violet = false) => {
    const node = el('span', violet ? 'tile-icon is-violet' : 'tile-icon');
    node.append(icon(name));
    return node;
  };

  const providerLead = (p: ProviderOption) => {
    if (p.icon) {
      const img = el('img');
      img.src = p.icon;
      img.alt = '';
      return img;
    }
    return tile(
      p.kind === 'evm' ? 'ethereum' : 'polkadot',
      p.kind === 'substrate'
    );
  };

  const ask = async (option: ProviderOption) => {
    error = undefined;
    render({ name: 'pending', option: option });
    try {
      const accounts = await wallet.request(option.kind, option.id);
      if (!dialog.isConnected) return;
      if (accounts.length === 1) {
        chosen = true;
        wallet.select(accounts[0].address);
        close();
        return;
      }
      render({ name: 'accounts', option: option, accounts: accounts });
    } catch (e) {
      if (!dialog.isConnected) return;
      error = isRejection(e)
        ? 'The request was rejected in ' + option.name + '.'
        : errorText(e);
      render({ name: 'providers', kind: option.kind });
    }
  };

  let step: Step = { name: 'kinds' };

  function render(next: Step) {
    step = next;
    const body: Node[] = [];
    if (next.name === 'kinds') {
      body.push(
        head('Connect wallet'),
        el(
          'p',
          'modal-lede',
          'Use your account across all Hydration utilities. You’ll review each transaction before signing.'
        )
      );
      const list = el('div', 'option-list');
      list.append(
        option(
          'EVM',
          'Rabby, MetaMask or another EVM wallet',
          tile('ethereum'),
          () => render({ name: 'providers', kind: 'evm' })
        ),
        option(
          'Substrate',
          'Choose a Polkadot extension and account',
          tile('polkadot', true),
          () => render({ name: 'providers', kind: 'substrate' })
        )
      );
      body.push(
        list,
        el(
          'p',
          'picker-note',
          'Claim also supports Solana and Sui wallets for transfers to those networks.'
        )
      );
    } else if (next.name === 'providers') {
      const evm = next.kind === 'evm';
      body.push(
        back({ name: 'kinds' }),
        head(evm ? 'EVM wallet' : 'Polkadot extension'),
        el(
          'p',
          'modal-lede',
          evm
            ? 'Choose the wallet that holds your account. Only this wallet is asked for permission.'
            : 'Choose the extension that holds your account. Only this extension is asked for permission.'
        )
      );
      const options = wallet.options(next.kind);
      if (!options.length) {
        body.push(
          notice(
            'warn',
            evm ? 'No EVM wallet found' : 'No Polkadot extension found',
            evm
              ? 'Install Rabby or MetaMask, then reload this page.'
              : 'Install Talisman, SubWallet or Polkadot.js, then reload this page.'
          )
        );
      } else {
        const list = el('div', 'option-list');
        list.append(
          ...options.map((p) =>
            option(p.name, undefined, providerLead(p), () => ask(p))
          )
        );
        body.push(list);
      }
      if (error) {
        const n = notice('bad', 'Not connected', error);
        n.classList.add('picker-error');
        body.push(n);
      }
    } else if (next.name === 'pending') {
      body.push(
        head('Connect wallet'),
        el(
          'p',
          'modal-lede',
          'Approve the request in ' + next.option.name + ' to share an account.'
        )
      );
      const cancel = button('Cancel', 'btn-ghost');
      cancel.addEventListener('click', () => {
        wallet.cancel();
        render({ name: 'providers', kind: next.option.kind });
      });
      const actions = el('div', 'modal-actions');
      actions.append(cancel);
      body.push(actions);
    } else {
      const current = wallet.snapshot();
      body.push(
        back({ name: 'providers', kind: next.option.kind }),
        head('Choose account'),
        el(
          'p',
          'modal-lede',
          next.option.name +
            ' shares these accounts. Pick the one to use across all utilities.'
        )
      );
      const list = el('div', 'option-list');
      list.append(
        ...next.accounts.map((a) =>
          option(
            a.name ?? shortAddress(a.address),
            a.address,
            avatar(a.address, true),
            () => {
              try {
                chosen = true;
                wallet.select(a.address);
                close();
              } catch (e) {
                chosen = false;
                error = errorText(e);
                render(step);
              }
            },
            current.status === 'connected' && current.address === a.address
          )
        )
      );
      body.push(list);
    }
    dialog.replaceChildren(...body);
    (
      dialog.querySelector(
        '.option, .btn-ghost, .modal-close'
      ) as HTMLElement | null
    )?.focus();
  }

  const offProviders = wallet.onProviders(() => {
    if (step.name === 'providers') render(step);
  });

  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();

  if (start.kind && start.providerId) {
    const match = wallet
      .options(start.kind)
      .find((p) => p.id === start.providerId);
    if (match) {
      ask(match);
      return;
    }
  }
  render(
    start.kind ? { name: 'providers', kind: start.kind } : { name: 'kinds' }
  );
}

// --- wallet chip + account panel ---

function accountPanel(s: Session, closePanel: () => void) {
  const panel = el('div', 'account-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Wallet');

  const head = el('div', 'panel-head');
  head.append(el('h2', undefined, 'Wallet'), badge('Connected', 'ok'));

  const id = el('div', 'account-id');
  const text = el('div');
  text.append(
    el(
      'strong',
      undefined,
      s.name ? s.providerName + ' · ' + s.name : (s.providerName ?? 'Wallet')
    ),
    el('code', undefined, s.address!)
  );
  id.append(
    avatar(s.address!, true),
    text,
    copyButton(() => s.address!)
  );

  const rows = el('div');
  rows.append(
    line('Network', networkName(s)),
    line('Account type', s.kind === 'evm' ? 'EVM' : 'Substrate')
  );
  if (s.kind === 'evm' && s.account) {
    rows.append(line('Acts as', shortAddress(s.account), s.account));
  }

  const swap = button(
    'Switch account or wallet',
    'btn-ghost btn-block',
    'arrow-right'
  );
  swap.addEventListener('click', () => {
    closePanel();
    openWalletPicker();
  });

  const foot = el('div', 'panel-foot');
  const disconnect = el('button', 'link-btn', 'Disconnect');
  disconnect.type = 'button';
  disconnect.style.color = 'var(--red)';
  disconnect.addEventListener('click', () => {
    closePanel();
    wallet.disconnect();
  });
  foot.append(el('span', undefined, 'Wallet session'), disconnect);

  panel.append(
    head,
    id,
    rows,
    el(
      'p',
      'note',
      'This account is selected across all utilities. Switching clears pending reviews.'
    ),
    swap,
    foot,
    el(
      'p',
      'hint',
      'Disconnect forgets the wallet on this site. To revoke its access, remove the site in the wallet itself.'
    )
  );
  return panel;
}

function walletSlot() {
  const slot = el('div', 'nav-group');
  let panelCtl: { close: () => void } | undefined;

  const render = (s: Session) => {
    panelCtl?.close();
    panelCtl = undefined;
    if (s.status === 'connected' && s.address) {
      const chip = el('button', 'wallet-btn is-connected');
      chip.type = 'button';
      chip.setAttribute('aria-haspopup', 'dialog');
      chip.setAttribute('aria-label', 'Wallet ' + s.address);
      chip.append(
        avatar(s.address),
        document.createTextNode(shortAddress(s.address)),
        icon('chevron-down')
      );
      const panel = accountPanel(s, () => panelCtl?.close());
      slot.replaceChildren(chip, panel);
      panelCtl = popover(chip, panel);
      return;
    }
    const btn = el('button', 'wallet-btn');
    btn.type = 'button';
    if (s.status === 'restoring') {
      btn.classList.add('is-pending');
      btn.disabled = true;
      btn.textContent = 'Connecting…';
    } else if (s.status === 'reconnect') {
      btn.textContent = 'Reconnect wallet';
      btn.title = 'Reconnect ' + (s.providerName ?? 'your wallet');
      btn.addEventListener('click', () =>
        openWalletPicker({ kind: s.kind, providerId: s.providerId })
      );
    } else {
      btn.textContent = 'Connect wallet';
      btn.addEventListener('click', () => openWalletPicker());
    }
    slot.replaceChildren(btn);
  };

  render(wallet.snapshot());
  wallet.subscribe(render);
  return slot;
}

// --- header / footer ---

function navGroup(section: Section, page?: string) {
  const group = el('div', 'nav-group');
  const trigger = el('button', 'nav-link');
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'true');
  const active = ROUTES.some((r) => r.id === page && r.section === section);
  if (active) trigger.classList.add('is-active');
  trigger.append(
    document.createTextNode(SECTIONS[section]),
    icon('chevron-down')
  );
  const menu = el('div', 'menu');
  menu.append(
    ...ROUTES.filter((r) => r.section === section).map((r) => {
      const a = el('a');
      a.href = r.href;
      if (r.id === page) a.setAttribute('aria-current', 'page');
      a.append(
        document.createTextNode(r.name),
        el('small', undefined, r.description)
      );
      return a;
    })
  );
  group.append(trigger, menu);
  popover(trigger, menu);
  return group;
}

function externalLink(name: string, href: string, className: string) {
  const a = el('a', className);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.append(document.createTextNode(name), icon('arrow-up-right'));
  return a;
}

function header(page?: string) {
  const bar = el('header', 'site-header');
  const wrap = el('div', 'wrap');

  const brand = el('a', 'brand');
  brand.href = '/';
  brand.setAttribute('aria-label', 'Hydration utilities - overview');
  brand.append(
    mark(),
    el('span', 'brand-name', 'Hydration'),
    el('span', 'brand-tag', 'utilities')
  );

  const nav = el('nav', 'nav');
  nav.setAttribute('aria-label', 'Utilities');
  const overview = el('a', 'nav-link', 'Overview');
  overview.href = '/';
  if (!page) {
    overview.classList.add('is-active');
    overview.setAttribute('aria-current', 'page');
  }
  nav.append(
    overview,
    navGroup('recovery', page),
    navGroup('monitoring', page),
    navGroup('operations', page)
  );

  const right = el('div', 'nav-right');
  right.append(
    ...EXTERNAL.map((x) => externalLink(x.name, x.href, 'nav-link nav-ext')),
    themeToggle(),
    walletSlot()
  );

  const toggle = el('button', 'icon-btn menu-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', 'Menu');
  toggle.setAttribute('aria-controls', 'mobile-menu');
  toggle.append(icon('menu'));
  right.append(toggle);

  wrap.append(brand, nav, right);
  bar.append(wrap, mobileMenu(toggle, page));
  return bar;
}

function mobileMenu(toggle: HTMLButtonElement, page?: string) {
  const menu = el('div', 'mobile-menu');
  menu.id = 'mobile-menu';
  const overview = el('a', undefined, 'Overview');
  overview.href = '/';
  if (!page) overview.setAttribute('aria-current', 'page');
  menu.append(overview);
  (Object.keys(SECTIONS) as Section[]).forEach((section) => {
    menu.append(el('h3', undefined, SECTIONS[section]));
    ROUTES.filter((r) => r.section === section).forEach((r) => {
      const a = el('a', undefined, r.name);
      a.href = r.href;
      if (r.id === page) a.setAttribute('aria-current', 'page');
      menu.append(a);
    });
  });
  menu.append(el('h3', undefined, 'More'));
  EXTERNAL.forEach((x) => menu.append(externalLink(x.name, x.href, '')));
  menu.append(themeToggle(true));

  const ctl = popover(toggle, menu);
  new MutationObserver(() =>
    toggle.replaceChildren(icon(menu.hidden ? 'menu' : 'x'))
  ).observe(menu, { attributes: true, attributeFilter: ['hidden'] });
  menu.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) ctl.close();
  });
  return menu;
}

function footer() {
  const foot = el('footer', 'site-footer');
  const wrap = el('div', 'wrap');
  wrap.append(
    externalLink('@galacticcouncil/sdk', SOURCE, ''),
    el('span', undefined, 'Hydration SDK Utilities')
  );
  foot.append(wrap);
  return foot;
}

/**
 * Mount the shared header and footer, then restore the wallet silently.
 *
 * - `page` is the route id; omitted on the overview
 * - Static `[data-icon]` and `[data-paste]` markup in the page is wired up
 */
export function mountShell(page?: string) {
  document.body.prepend(header(page));
  document.body.append(footer());
  hydrateIcons(document);
  bindPaste(document);
  wallet.restore();
}
