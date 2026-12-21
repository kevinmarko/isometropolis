import { describe, expect, it, vi } from 'vitest';
import {
  DOCK_TAB_STORAGE_KEY,
  DOCK_TABS,
  isDockTab,
  mountDockTabs,
  readStoredTab,
  tabAfterKey,
  type DockTab,
} from '../ui/dockTabs.ts';

describe('dock tab keys', () => {
  it('moves right and left, wrapping at the ends', () => {
    expect(tabAfterKey('problems', 'ArrowRight')).toBe('layers');
    expect(tabAfterKey('layers', 'ArrowRight')).toBe('inspect');
    expect(tabAfterKey('inspect', 'ArrowRight')).toBe('problems');
    expect(tabAfterKey('problems', 'ArrowLeft')).toBe('inspect');
    expect(tabAfterKey('inspect', 'ArrowLeft')).toBe('layers');
  });

  it('jumps to the first and last tab with Home and End', () => {
    expect(tabAfterKey('layers', 'Home')).toBe('problems');
    expect(tabAfterKey('layers', 'End')).toBe('inspect');
  });

  it('keeps the current tab for any other key', () => {
    expect(tabAfterKey('layers', 'a')).toBe('layers');
    expect(tabAfterKey('inspect', 'Enter')).toBe('inspect');
  });

  it('lists the three tabs in order', () => {
    expect([...DOCK_TABS]).toEqual(['problems', 'layers', 'inspect']);
  });
});

describe('remembered tab', () => {
  it('defaults to Problems with no storage', () => {
    expect(readStoredTab(null)).toBe('problems');
  });

  it('reads a stored tab under the dock key', () => {
    const getItem = vi.fn(() => 'layers');
    expect(readStoredTab({ getItem })).toBe('layers');
    expect(getItem).toHaveBeenCalledWith(DOCK_TAB_STORAGE_KEY);
    expect(DOCK_TAB_STORAGE_KEY).toBe('isometropolis.dock.tab');
  });

  it('falls back to Problems for a stored value that is not a tab', () => {
    expect(readStoredTab({ getItem: () => 'bogus' })).toBe('problems');
    expect(readStoredTab({ getItem: () => null })).toBe('problems');
  });

  it('falls back to Problems when reading storage throws', () => {
    const getItem = (): string => {
      throw new Error('storage is blocked');
    };
    expect(readStoredTab({ getItem })).toBe('problems');
  });

  it('recognises only the three tab names', () => {
    expect(isDockTab('layers')).toBe(true);
    expect(isDockTab('problems')).toBe(true);
    expect(isDockTab('inspect')).toBe(true);
    expect(isDockTab(3)).toBe(false);
    expect(isDockTab('Layers')).toBe(false);
    expect(isDockTab(null)).toBe(false);
  });
});

// A tiny stand-in for the dock: just the calls mountDockTabs makes. The test environment has no DOM.
interface FakeEl {
  attrs: Record<string, string>;
  hidden: boolean;
  focus: ReturnType<typeof vi.fn>;
  handlers: Record<string, Array<(e: unknown) => void>>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  addEventListener(type: string, fn: (e: unknown) => void): void;
}

function fakeEl(attrs: Record<string, string> = {}): FakeEl {
  const el: FakeEl = {
    attrs: { ...attrs },
    hidden: false,
    focus: vi.fn(),
    handlers: {},
    setAttribute(name, value) {
      el.attrs[name] = value;
    },
    getAttribute(name) {
      return el.attrs[name] ?? null;
    },
    addEventListener(type, fn) {
      (el.handlers[type] ??= []).push(fn);
    },
  };
  return el;
}

function fire(el: FakeEl, type: string, event: Record<string, unknown> = {}): void {
  for (const fn of el.handlers[type] ?? []) fn(event);
}

function fakeDock(withTablist = true) {
  const tablist = fakeEl({ role: 'tablist' });
  const tabs = {} as Record<DockTab, FakeEl>;
  const panes = {} as Record<DockTab, FakeEl>;
  const byId = new Map<string, FakeEl>();
  for (const t of DOCK_TABS) {
    tabs[t] = fakeEl({ role: 'tab', id: `dock-tab-${t}`, 'aria-controls': `dock-pane-${t}` });
    panes[t] = fakeEl({ role: 'tabpanel', id: `dock-pane-${t}` });
    byId.set(`dock-tab-${t}`, tabs[t]);
    byId.set(`dock-pane-${t}`, panes[t]);
  }
  const root = {
    querySelector(selector: string): FakeEl | null {
      if (selector.includes('tablist')) return withTablist ? tablist : null;
      if (selector.startsWith('#')) return byId.get(selector.slice(1)) ?? null;
      return null;
    },
    querySelectorAll(selector: string): FakeEl[] {
      return selector.includes('[role="tab"]') || selector.includes('[role=tab]') ? DOCK_TABS.map((t) => tabs[t]) : [];
    },
  };
  return { root: root as unknown as ParentNode, tablist, tabs, panes };
}

function memoryStorage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, v: string) => {
      value = v;
    }),
  };
}

function expectSelected(dock: ReturnType<typeof fakeDock>, selected: DockTab): void {
  for (const t of DOCK_TABS) {
    const on = t === selected;
    expect(dock.tabs[t].getAttribute('aria-selected')).toBe(on ? 'true' : 'false');
    expect(dock.tabs[t].getAttribute('tabindex')).toBe(on ? '0' : '-1');
    expect(dock.panes[t].hidden).toBe(!on);
  }
}

describe('mountDockTabs', () => {
  it('returns null when there is no root', () => {
    expect(mountDockTabs(null, memoryStorage())).toBeNull();
  });

  it('returns null when the root has no tablist', () => {
    expect(mountDockTabs(fakeDock(false).root, memoryStorage())).toBeNull();
    // A stub document whose querySelector is missing or finds nothing must not throw.
    expect(mountDockTabs({} as unknown as ParentNode, null)).toBeNull();
    expect(mountDockTabs({ querySelector: () => null } as unknown as ParentNode, null)).toBeNull();
  });

  it('starts on the stored tab', () => {
    const dock = fakeDock();
    const tabs = mountDockTabs(dock.root, memoryStorage('inspect'));
    expect(tabs?.current()).toBe('inspect');
    expectSelected(dock, 'inspect');
  });

  it('starts on Problems with nothing stored, and works with no storage at all', () => {
    const dock = fakeDock();
    const tabs = mountDockTabs(dock.root, null);
    expect(tabs?.current()).toBe('problems');
    expectSelected(dock, 'problems');
  });

  it('select() marks the tab, shows its pane, and remembers it', () => {
    const dock = fakeDock();
    const storage = memoryStorage();
    const tabs = mountDockTabs(dock.root, storage);
    tabs?.select('layers');
    expect(tabs?.current()).toBe('layers');
    expectSelected(dock, 'layers');
    expect(storage.setItem).toHaveBeenCalledWith(DOCK_TAB_STORAGE_KEY, 'layers');
  });

  it('does not steal focus when selected from code', () => {
    const dock = fakeDock();
    const tabs = mountDockTabs(dock.root, memoryStorage());
    tabs?.select('layers');
    for (const t of DOCK_TABS) expect(dock.tabs[t].focus).not.toHaveBeenCalled();
  });

  it('selects a tab when it is clicked', () => {
    const dock = fakeDock();
    const storage = memoryStorage();
    const tabs = mountDockTabs(dock.root, storage);
    fire(dock.tabs.inspect, 'click');
    expect(tabs?.current()).toBe('inspect');
    expectSelected(dock, 'inspect');
    expect(storage.setItem).toHaveBeenLastCalledWith(DOCK_TAB_STORAGE_KEY, 'inspect');
  });

  it('moves selection and focus with the arrow keys, wrapping around', () => {
    const dock = fakeDock();
    const tabs = mountDockTabs(dock.root, memoryStorage());
    const preventDefault = vi.fn();
    fire(dock.tabs.problems, 'keydown', { key: 'ArrowRight', preventDefault });
    expect(tabs?.current()).toBe('layers');
    expectSelected(dock, 'layers');
    expect(dock.tabs.layers.focus).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalled();

    fire(dock.tabs.layers, 'keydown', { key: 'End', preventDefault });
    expect(tabs?.current()).toBe('inspect');
    expect(dock.tabs.inspect.focus).toHaveBeenCalledTimes(1);

    fire(dock.tabs.inspect, 'keydown', { key: 'ArrowRight', preventDefault });
    expect(tabs?.current()).toBe('problems');
    expect(dock.tabs.problems.focus).toHaveBeenCalledTimes(1);

    fire(dock.tabs.problems, 'keydown', { key: 'ArrowLeft', preventDefault });
    expect(tabs?.current()).toBe('inspect');

    fire(dock.tabs.inspect, 'keydown', { key: 'Home', preventDefault });
    expect(tabs?.current()).toBe('problems');
    expectSelected(dock, 'problems');
  });

  it('leaves other keys alone so Tab and Enter keep their normal job', () => {
    const dock = fakeDock();
    const tabs = mountDockTabs(dock.root, memoryStorage());
    const preventDefault = vi.fn();
    fire(dock.tabs.problems, 'keydown', { key: 'Tab', preventDefault });
    fire(dock.tabs.problems, 'keydown', { key: 'Enter', preventDefault });
    expect(tabs?.current()).toBe('problems');
    expect(preventDefault).not.toHaveBeenCalled();
    for (const t of DOCK_TABS) expect(dock.tabs[t].focus).not.toHaveBeenCalled();
  });

  it('still switches tabs when storage refuses to save', () => {
    const dock = fakeDock();
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('private mode');
      },
    };
    const tabs = mountDockTabs(dock.root, storage);
    expect(() => tabs?.select('layers')).not.toThrow();
    expect(tabs?.current()).toBe('layers');
    expectSelected(dock, 'layers');
  });

  it('select with persist:false switches the tab without remembering it', () => {
    const dock = fakeDock();
    const storage = memoryStorage();
    const tabs = mountDockTabs(dock.root, storage);
    tabs?.select('layers', { persist: false });
    expectSelected(dock, 'layers');
    expect(tabs?.current()).toBe('layers');
    expect(storage.setItem).not.toHaveBeenCalled();
    tabs?.select('inspect');
    expect(storage.setItem).toHaveBeenCalledWith(DOCK_TAB_STORAGE_KEY, 'inspect');
  });
});
