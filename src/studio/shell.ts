import { h } from '../ui/dom';

export interface NavItemSpec {
  id: string;
  label: string;
  href: string;
  badge?: string;
}

export interface NavGroupSpec {
  title: string;
  scope?: 'project' | 'global';
  accent?: 'primary' | 'craft' | 'publish' | 'global';
  items: NavItemSpec[];
}

export interface CrumbSpec {
  label: string;
  href?: string;
}

export interface StudioShellHandle {
  viewEl: HTMLElement;
  panelEl: HTMLElement;
  setCrumbs: (crumbs: Array<string | CrumbSpec>) => void;
  setActiveRoute: (routeId: string) => void;
  setNavGroups: (groups: NavGroupSpec[], projectScopeLabel?: string) => void;
  toggleNav: () => void;
  togglePanel: () => void;
}

const STORE_NAV_OFF = 'bf.studio.nav.off';
const STORE_PANEL_OFF = 'bf.studio.panel.off';
const STORE_NAV_W = 'bf.studio.nav.w';
const STORE_PANEL_W = 'bf.studio.panel.w';

function readStoredWidth(key: string, min: number, max: number): number | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n)));
  } catch {
    return null;
  }
}

function attachSplitter(
  splitter: HTMLElement,
  target: HTMLElement,
  side: 'left' | 'right',
  minW: number,
  maxW: number,
  storeKey: string,
): void {
  splitter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    splitter.setPointerCapture(e.pointerId);
    splitter.classList.add('is-dragging');
    const startX = e.clientX;
    const startW = target.getBoundingClientRect().width;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const next = Math.max(minW, Math.min(maxW, Math.round(side === 'left' ? startW + dx : startW - dx)));
      target.style.width = `${next}px`;
    };
    const onUp = () => {
      splitter.classList.remove('is-dragging');
      splitter.removeEventListener('pointermove', onMove);
      splitter.removeEventListener('pointerup', onUp);
      splitter.removeEventListener('pointercancel', onUp);
      try {
        localStorage.setItem(storeKey, String(Math.round(target.getBoundingClientRect().width)));
      } catch {
        // ignore
      }
    };
    splitter.addEventListener('pointermove', onMove);
    splitter.addEventListener('pointerup', onUp);
    splitter.addEventListener('pointercancel', onUp);
  });
}

export function mountStudioShell(opts: {
  root: HTMLElement;
  navHead?: HTMLElement;
  navGroups: NavGroupSpec[];
  navFoot?: HTMLElement;
  topRight?: HTMLElement;
}): StudioShellHandle {
  const storedNav = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_NAV_OFF) : null;
  const storedPanel = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_PANEL_OFF) : null;
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1920;
  // First visit (no saved choice): give the editing area room. The task panel starts closed
  // below 1600px, and the side nav starts closed on phones where it would cover the page.
  const navOff = storedNav === null ? viewportW <= 720 : storedNav === '1';
  const panelOff = storedPanel === null ? viewportW < 1600 : storedPanel === '1';

  const navW = readStoredWidth(STORE_NAV_W, 180, 360);
  const panelW = readStoredWidth(STORE_PANEL_W, 240, 480);

  const crumbsEl = h('nav', { className: 'shell-crumbs', 'aria-label': '目前位置' });
  const viewEl = h('div', { id: 'view' });
  const mainEl = h('main', { className: 'shell-main' }, viewEl);
  const panelEl = h('aside', {
    className: `shell-panel ${panelOff ? 'is-hidden' : ''}`,
    'aria-label': '任務與驗證面板',
    style: panelW ? { width: `${panelW}px` } : undefined,
  });

  let lastActiveRouteId = '';
  const navLinkMap = new Map<string, HTMLAnchorElement>();
  const navList = h('nav', { className: 'nav', 'aria-label': '工坊導覽' });

  const renderGroupInto = (target: HTMLElement, group: NavGroupSpec) => {
    const accent = group.accent ?? (group.scope === 'global' ? 'global' : 'primary');
    target.appendChild(
      h(
        'div',
        { className: 'nav-group', 'data-accent': accent },
        h('span', { className: 'nav-dot', 'aria-hidden': 'true' }),
        h('span', null, group.title),
      ),
    );
    for (const item of group.items) {
      const link = h(
        'a',
        { className: 'nav-item', href: item.href, 'data-accent': accent },
        h('span', null, item.label),
        item.badge ? h('span', { className: 'chip' }, item.badge) : null,
      ) as HTMLAnchorElement;
      navLinkMap.set(item.id, link);
      target.appendChild(link);
    }
  };

  const renderNavGroups = (groups: NavGroupSpec[], projectScopeLabel = '📁 目前專案專屬') => {
    navLinkMap.clear();
    navList.replaceChildren();
    const projectGroups = groups.filter((g) => g.scope !== 'global');
    const globalGroups = groups.filter((g) => g.scope === 'global');

    if (projectGroups.length > 0) {
      const projBox = h(
        'div',
        { className: 'nav-scope-box is-project' },
        h('div', { className: 'nav-scope-label' }, projectScopeLabel),
      );
      for (const g of projectGroups) renderGroupInto(projBox, g);
      navList.appendChild(projBox);
    }

    if (globalGroups.length > 0) {
      const globalBox = h(
        'div',
        { className: 'nav-scope-box is-global' },
        h('div', { className: 'nav-scope-label' }, '🌐 全區共用・跨專案不變'),
      );
      for (const g of globalGroups) renderGroupInto(globalBox, g);
      navList.appendChild(globalBox);
    }

    if (lastActiveRouteId) {
      for (const [id, el] of navLinkMap) {
        el.classList.toggle('active', id === lastActiveRouteId);
      }
    }
  };

  renderNavGroups(opts.navGroups);

  const navAside = h(
    'aside',
    {
      className: `shell-nav ${navOff ? 'is-hidden' : ''}`,
      'aria-label': '側邊導覽',
      style: navW ? { width: `${navW}px` } : undefined,
    },
    opts.navHead ? h('div', { className: 'shell-nav-head' }, opts.navHead) : null,
    navList,
    opts.navFoot ? h('div', { className: 'shell-nav-foot' }, opts.navFoot) : null,
  );

  const leftSplitter = h('div', {
    className: `shell-splitter ${navOff ? 'is-hidden' : ''}`,
    role: 'separator',
    'aria-orientation': 'vertical',
    title: '拖曳調整左側欄寬度',
  });
  const rightSplitter = h('div', {
    className: `shell-splitter ${panelOff ? 'is-hidden' : ''}`,
    role: 'separator',
    'aria-orientation': 'vertical',
    title: '拖曳調整右側欄寬度',
  });
  attachSplitter(leftSplitter, navAside, 'left', 180, 360, STORE_NAV_W);
  attachSplitter(rightSplitter, panelEl, 'right', 240, 480, STORE_PANEL_W);

  navList.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest('a');
    if (link && typeof window !== 'undefined' && window.innerWidth <= 720 && !navAside.classList.contains('is-hidden')) {
      navAside.classList.add('is-hidden');
      leftSplitter.classList.add('is-hidden');
    }
  });

  const toggleNav = () => {
    const hidden = navAside.classList.toggle('is-hidden');
    leftSplitter.classList.toggle('is-hidden', hidden);
    try {
      localStorage.setItem(STORE_NAV_OFF, hidden ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const togglePanel = () => {
    const hidden = panelEl.classList.toggle('is-hidden');
    rightSplitter.classList.toggle('is-hidden', hidden);
    try {
      localStorage.setItem(STORE_PANEL_OFF, hidden ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const topBar = h(
    'header',
    { className: 'shell-top' },
    h('button', { className: 'btn btn-ghost btn-sm', title: '顯示／隱藏側邊導覽', 'aria-label': '顯示或隱藏側邊導覽', onClick: toggleNav }, '☰'),
    h(
      'a',
      { className: 'shell-brand', href: '#/' },
      h('span', { className: 'shell-seal', 'aria-hidden': 'true' }, '鍛'),
      h('span', { className: 'shell-brand-text' }, 'Battle-Forge Studio'),
    ),
    crumbsEl,
    h('div', { className: 'grow' }),
    opts.topRight ?? null,
    h(
      'button',
      { className: 'btn btn-ghost btn-sm shell-panel-toggle', title: '顯示／隱藏任務、驗證與匯出面板', onClick: togglePanel },
      '任務面板',
    ),
  );

  const shellEl = h(
    'div',
    { className: 'shell' },
    topBar,
    h('div', { className: 'shell-body' }, navAside, leftSplitter, mainEl, rightSplitter, panelEl),
  );
  opts.root.appendChild(shellEl);

  return {
    viewEl,
    panelEl,
    setCrumbs(crumbs) {
      const nodes: Array<HTMLElement | string> = [];
      crumbs.forEach((raw, i) => {
        const c: CrumbSpec = typeof raw === 'string' ? { label: raw } : raw;
        if (i > 0) {
          nodes.push(h('span', { className: 'crumb-sep', 'aria-hidden': 'true' }, '›'));
        }
        const isLast = i === crumbs.length - 1;
        if (c.href && !isLast) {
          nodes.push(h('a', { className: 'crumb-link', href: c.href }, c.label));
        } else {
          nodes.push(h('span', { className: isLast ? 'crumb-current' : 'crumb-text' }, c.label));
        }
      });
      crumbsEl.replaceChildren(...nodes);
    },
    setActiveRoute(routeId) {
      lastActiveRouteId = routeId;
      for (const [id, el] of navLinkMap) {
        el.classList.toggle('active', id === routeId);
      }
    },
    setNavGroups(groups, projectScopeLabel) {
      renderNavGroups(groups, projectScopeLabel);
    },
    toggleNav,
    togglePanel,
  };
}
