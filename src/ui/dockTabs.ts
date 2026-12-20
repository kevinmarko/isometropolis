/**
 * The right dock's three tabs (Problems, Layers, Inspect): which tab a key moves to, which tab the player left
 * selected last time, and the small DOM mounter that wires the markup to both.
 *
 * Nothing here touches `document`, `window` or `localStorage` at import time; `mountDockTabs` takes its root and
 * storage as arguments so the tests (no DOM) and the stub-document HUD tests can call it safely.
 *
 * Markup it expects: `[role=tablist] > button[role=tab]#dock-tab-{tab}[aria-controls=dock-pane-{tab}]` and
 * `#dock-pane-{tab}[role=tabpanel]`. Keyboard follows the WAI-ARIA tabs pattern with automatic activation: Left,
 * Right, Home and End on a focused tab select that tab and move focus to it.
 */

export type DockTab = 'problems' | 'layers' | 'inspect';

export const DOCK_TABS: readonly DockTab[] = ['problems', 'layers', 'inspect'];

export const DOCK_TAB_STORAGE_KEY = 'isometropolis.dock.tab';

const DEFAULT_TAB: DockTab = 'problems';

export function isDockTab(v: unknown): v is DockTab {
  return typeof v === 'string' && (DOCK_TABS as readonly string[]).includes(v);
}

/** The tab a navigation key selects from `current`; any other key leaves `current` as it is. */
export function tabAfterKey(current: DockTab, key: string): DockTab {
  const last = DOCK_TABS.length - 1;
  const at = DOCK_TABS.indexOf(current);
  switch (key) {
    case 'ArrowRight':
      return DOCK_TABS[at >= last ? 0 : at + 1];
    case 'ArrowLeft':
      return DOCK_TABS[at <= 0 ? last : at - 1];
    case 'Home':
      return DOCK_TABS[0];
    case 'End':
      return DOCK_TABS[last];
    default:
      return current;
  }
}

/** The tab saved last time; Problems when nothing valid is stored or storage is unavailable. */
export function readStoredTab(storage: Pick<Storage, 'getItem'> | null): DockTab {
  try {
    const stored = storage?.getItem(DOCK_TAB_STORAGE_KEY);
    return isDockTab(stored) ? stored : DEFAULT_TAB;
  } catch {
    return DEFAULT_TAB;
  }
}

const NAV_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * Wire the dock's tablist to its three panes. Returns null when `root` is missing or has no tablist, so a page (or a
 * test's stub document) without the new dock is left alone.
 */
export function mountDockTabs(
  root: ParentNode | null,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null,
): { select(tab: DockTab, opts?: { persist?: boolean }): void; current(): DockTab } | null {
  if (!root) return null;
  const tablist = root.querySelector?.('[role="tablist"]');
  if (!tablist) return null;

  const tabEls = new Map<DockTab, HTMLElement | null>();
  const paneEls = new Map<DockTab, HTMLElement | null>();
  for (const tab of DOCK_TABS) {
    tabEls.set(tab, root.querySelector?.<HTMLElement>(`#dock-tab-${tab}`) ?? null);
    paneEls.set(tab, root.querySelector?.<HTMLElement>(`#dock-pane-${tab}`) ?? null);
  }

  let current = readStoredTab(storage);

  /** Show `tab`: one tab is selected and in the Tab-key order, the rest are not; only its pane is visible. */
  const show = (tab: DockTab, focus: boolean): void => {
    current = tab;
    for (const t of DOCK_TABS) {
      const on = t === tab;
      const tabEl = tabEls.get(t);
      tabEl?.setAttribute?.('aria-selected', on ? 'true' : 'false');
      tabEl?.setAttribute?.('tabindex', on ? '0' : '-1');
      const pane = paneEls.get(t);
      if (pane) pane.hidden = !on;
      if (on && focus) tabEl?.focus?.();
    }
  };

  const select = (tab: DockTab, focus = false, persist = true): void => {
    show(tab, focus);
    if (!persist) return;
    try {
      storage?.setItem(DOCK_TAB_STORAGE_KEY, tab);
    } catch {
      // Private mode or a full quota: the tab still switches, it just is not remembered.
    }
  };

  for (const tab of DOCK_TABS) {
    const tabEl = tabEls.get(tab);
    tabEl?.addEventListener?.('click', () => select(tab));
    tabEl?.addEventListener?.('keydown', (e: KeyboardEvent) => {
      if (!NAV_KEYS.has(e.key)) return;
      e.preventDefault?.();
      select(tabAfterKey(tab, e.key), true);
    });
  }

  show(current, false);
  return { select: (tab, opts) => select(tab, false, opts?.persist !== false), current: () => current };
}
