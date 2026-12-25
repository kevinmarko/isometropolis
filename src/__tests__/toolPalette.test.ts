/**
 * The Quick Tool Finder (Ctrl/⌘+K): arrow keys, where it refuses to open, and that picking a tool never leaves the keys
 * dead. The pure rules are tested directly; the panel itself runs against small stand-in elements (no DOM here).
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../sim/constants.ts';
import { searchTools } from '../sim/smartTools.ts';
import { toolCost } from '../ui/toolCost.ts';
import { ToolPalette, movePaletteSelection, shouldOpenPalette } from '../ui/toolPalette.ts';
import type { EraId, ToolId } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);

let readFileSync: (filePath: string, encoding: string) => string;
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  readFileSync = fsMod.readFileSync;
});

class FakeEl {
  value = '';
  innerHTML = '';
  textContent = '';
  title = '';
  isContentEditable = false;
  type = '';
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  listeners = new Map<string, Array<(e: unknown) => void>>();
  tagName: string;
  constructor(tagName = 'DIV') {
    this.tagName = tagName;
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  dispatch(type: string, extra: Record<string, unknown> = {}): { prevented: boolean } {
    const state = { prevented: false };
    for (const fn of this.listeners.get(type) ?? []) {
      fn({ target: this, preventDefault: () => (state.prevented = true), ...extra });
    }
    return state;
  }
  querySelector(_sel: string): FakeEl | null {
    return null;
  }
  closest(_sel: string): FakeEl | null {
    return null;
  }
  focus(): void {
    fakeDoc.activeElement = this;
  }
  blur(): void {
    if (fakeDoc.activeElement === this) fakeDoc.activeElement = fakeDoc.body;
  }
}

const fakeDoc = {
  body: { classList: { contains: (c: string) => fakeDoc.bodyClasses.has(c) } } as unknown as FakeEl,
  bodyClasses: new Set<string>(),
  activeElement: null as unknown,
  dialogOpen: false,
  byId: new Map<string, FakeEl>(),
  getElementById: (id: string): FakeEl | null => fakeDoc.byId.get(id) ?? null,
  querySelector: (sel: string): object | null =>
    sel === 'dialog[open]:not([popover])' && fakeDoc.dialogOpen ? {} : null,
};

interface Rig {
  palette: ToolPalette;
  input: FakeEl;
  results: FakeEl;
  railBtn: FakeEl;
  label: FakeEl;
  armed: ToolId[];
  /** Tools the palette offers as recent, newest first. */
  recent: ToolId[];
  isOpen: () => boolean;
  key: (e: Record<string, unknown>) => boolean;
  type: (q: string) => void;
  press: (key: string) => void;
  highlighted: () => string | undefined;
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

/**
 * The palette over stand-in elements. Like the browser, hiding the popover hands focus back to whatever had it before
 * (here the Find button). `armedAlready` mimics picking the tool that is already armed: nothing else moves focus.
 */
function rig(era: EraId = 3): Rig {
  const winListeners: Array<(e: unknown) => void> = [];
  const g = globalThis as { document?: unknown; window?: unknown };
  const prev = { document: g.document, window: g.window };
  g.document = fakeDoc;
  g.window = { addEventListener: (_t: string, fn: (e: unknown) => void) => winListeners.push(fn) };
  restore = () => {
    for (const k of ['document', 'window'] as const) {
      if (prev[k] === undefined) delete g[k];
      else g[k] = prev[k];
    }
  };
  fakeDoc.bodyClasses.clear();
  fakeDoc.dialogOpen = false;
  fakeDoc.activeElement = fakeDoc.body;

  const railBtn = new FakeEl('BUTTON');
  const label = new FakeEl('LABEL');
  fakeDoc.byId = new Map([['rail-btn-search', railBtn]]);
  const pop = new FakeEl();
  let open = false;
  let before: unknown = null;
  Object.assign(pop, {
    showPopover: () => {
      if (open) throw new Error('already open');
      before = fakeDoc.activeElement;
      open = true;
    },
    hidePopover: () => {
      if (!open) return;
      open = false;
      if (before && before !== fakeDoc.body) fakeDoc.activeElement = before;
    },
    querySelector: (sel: string) => (sel === 'label[for="tool-quick-search"]' ? label : null),
  });
  const input = new FakeEl('INPUT');
  input.type = 'search';
  const results = new FakeEl();
  const armed: ToolId[] = [];
  const recent: ToolId[] = [];
  const palette = new ToolPalette(
    pop as unknown as HTMLElement,
    input as unknown as HTMLInputElement,
    results as unknown as HTMLElement,
    {
      era: () => era,
      activate: (t) => armed.push(t),
      isBlocked: () => fakeDoc.dialogOpen || fakeDoc.bodyClasses.has('photo-mode'),
      cost: (t) => toolCost(t, 'street'),
      recent: () => recent,
    }
  );
  return {
    palette,
    input,
    results,
    railBtn,
    label,
    armed,
    recent,
    isOpen: () => open,
    key: (e) => {
      let prevented = false;
      const ev = { ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => (prevented = true), ...e };
      for (const fn of winListeners) fn(ev);
      return prevented;
    },
    type: (q) => {
      input.value = q;
      input.dispatch('input');
    },
    press: (key) => void input.dispatch('keydown', { key }),
    highlighted: () => /aria-selected="true"[^>]*data-search-tool="([^"]+)"/.exec(results.innerHTML)?.[1],
  };
}

const ctrlK = { key: 'k', ctrlKey: true, metaKey: false, altKey: false };
const free = { modalOpen: false, photoMode: false, typingElsewhere: false };

describe('movePaletteSelection', () => {
  it('arrows wrap and skip locked rows', () => {
    const locked = [false, true, false, true];
    expect(movePaletteSelection(0, 1, locked)).toBe(2);
    expect(movePaletteSelection(2, 1, locked)).toBe(0);
    expect(movePaletteSelection(0, -1, locked)).toBe(2);
    expect(movePaletteSelection(-1, 1, locked)).toBe(0);
    expect(movePaletteSelection(-1, -1, locked)).toBe(2);
  });

  it('has nothing to select when every row is locked or there are none', () => {
    expect(movePaletteSelection(-1, 1, [true, true])).toBe(-1);
    expect(movePaletteSelection(0, -1, [])).toBe(-1);
  });
});

describe('shouldOpenPalette', () => {
  it('Ctrl+K is refused in photo mode, over a dialog and while typing', () => {
    expect(shouldOpenPalette(ctrlK, free)).toBe(true);
    expect(shouldOpenPalette({ ...ctrlK, ctrlKey: false, metaKey: true, key: 'K' }, free)).toBe(true);
    expect(shouldOpenPalette(ctrlK, { ...free, photoMode: true })).toBe(false);
    expect(shouldOpenPalette(ctrlK, { ...free, modalOpen: true })).toBe(false);
    expect(shouldOpenPalette(ctrlK, { ...free, typingElsewhere: true })).toBe(false);
    expect(shouldOpenPalette({ ...ctrlK, ctrlKey: false }, free)).toBe(false);
    expect(shouldOpenPalette({ ...ctrlK, altKey: true }, free)).toBe(false);
    expect(shouldOpenPalette({ ...ctrlK, key: 'j' }, free)).toBe(false);
  });

  it('the live Ctrl+K handler reads Photo Mode, dialogs and the focused text box from the page', () => {
    const r = rig();
    fakeDoc.bodyClasses.add('photo-mode');
    expect(r.key(ctrlK)).toBe(false);
    fakeDoc.bodyClasses.clear();
    fakeDoc.dialogOpen = true;
    expect(r.key(ctrlK)).toBe(false);
    fakeDoc.dialogOpen = false;
    const nameBox = new FakeEl('INPUT');
    nameBox.type = 'text';
    nameBox.focus();
    expect(r.key(ctrlK)).toBe(false);
    expect(r.isOpen()).toBe(false);

    const toggle = new FakeEl('INPUT');
    toggle.type = 'checkbox';
    toggle.focus();
    expect(r.key(ctrlK)).toBe(true);
    expect(r.isOpen()).toBe(true);
    expect(fakeDoc.activeElement).toBe(r.input);
  });
});

describe('the palette panel', () => {
  it('Enter arms the highlighted row', () => {
    const r = rig();
    r.palette.open();
    r.type('road');
    const hits = searchTools('road', 3);
    expect(r.highlighted()).toBe(hits[0].tool);
    expect(r.input.getAttribute('aria-activedescendant')).toBe('tool-search-opt-0');
    r.press('ArrowDown');
    r.press('ArrowDown');
    r.press('ArrowUp');
    expect(r.highlighted()).toBe(hits[1].tool);
    expect(r.input.getAttribute('aria-activedescendant')).toBe('tool-search-opt-1');
    r.press('Enter');
    expect(r.armed).toEqual([hits[1].tool]);
    expect(r.isOpen()).toBe(false);
  });

  it('typing again puts the highlight back on the first hit, and no hit clears it', () => {
    const r = rig();
    r.palette.open();
    r.type('road');
    r.press('ArrowDown');
    r.type('power');
    expect(r.highlighted()).toBe(searchTools('power', 3)[0].tool);
    r.type('zzzz-nothing');
    expect(r.input.getAttribute('aria-activedescendant')).toBeNull();
    r.press('ArrowDown');
    r.press('Enter');
    expect(r.armed).toEqual([]);
    expect(r.isOpen()).toBe(true);
  });

  it('choosing the armed tool leaves no button focused', () => {
    const r = rig();
    r.railBtn.focus(); // opened from the Find button
    r.palette.open();
    r.type('road');
    r.press('Enter');
    expect(fakeDoc.activeElement).toBe(fakeDoc.body);

    r.railBtn.focus();
    r.palette.open();
    r.type('road');
    const btn = new FakeEl('BUTTON');
    btn.dataset.searchTool = 'civ_road';
    r.results.dispatch('click', { target: btn });
    expect(r.armed.at(-1)).toBe('civ_road');
    expect(fakeDoc.activeElement).toBe(fakeDoc.body);
  });

  it('a locked row names its age, is skipped by the arrows and does not arm', () => {
    const r = rig(1);
    r.palette.open();
    r.type('subway');
    expect(r.results.innerHTML).toContain('Needs Age III');
    expect(r.results.innerHTML).toContain('data-era-locked="true"');
    r.press('Enter');
    expect(r.armed).toEqual([]);

    const btn = new FakeEl('BUTTON');
    btn.dataset.searchTool = 'civ_subway';
    btn.dataset.eraLocked = 'true';
    r.results.dispatch('click', { target: btn });
    expect(r.armed).toEqual([]);
    expect(r.isOpen()).toBe(true);
  });

  it('pressing a row leaves the focus in the search box', () => {
    const r = rig(1);
    r.palette.open();
    r.type('subway');
    const btn = new FakeEl('BUTTON');
    btn.dataset.searchTool = 'civ_subway';
    btn.dataset.eraLocked = 'true';
    // A browser focuses a pressed button unless mousedown is prevented; then arrows and typing go nowhere.
    expect(r.results.dispatch('mousedown', { target: btn }).prevented).toBe(true);
    // Pressing the list itself (its scrollbar) is left alone.
    expect(r.results.dispatch('mousedown', { target: r.results }).prevented).toBe(false);
  });

  it('a dialog or Photo Mode that appeared while it was open stops the choice', () => {
    const r = rig();
    r.palette.open();
    r.type('road');
    fakeDoc.bodyClasses.add('photo-mode');
    r.press('Enter');
    expect(r.armed).toEqual([]);
    expect(r.isOpen()).toBe(false);
    r.palette.open();
    expect(r.isOpen()).toBe(false);
  });

  it('the label states the real tool count', () => {
    const r = rig();
    const total = Object.keys(TOOL_DEFS).length;
    expect(r.label.textContent).toBe(`Search all ${total} tools`);
    expect(r.railBtn.title).toBe(`Quick Tool Finder — Search all ${total} tools (Ctrl/⌘+K)`);
    const html = readFileSync(`${REPO_ROOT}index.html`, 'utf8');
    expect(html).not.toMatch(/all \d+ tools/);
    expect(html).toMatch(/id="tool-search-results"[^>]*role="listbox"/);
    expect(html).toMatch(/id="tool-quick-search"[\s\S]{0,300}?role="combobox"/);
  });

  it('a tool row shows its key and what one click costs', () => {
    const r = rig();
    r.palette.open();
    r.type('house');
    const row = r.results.innerHTML.split('</button>').find((b) => b.includes('data-search-tool="civ_house"'))!;
    expect(row).toContain(`<kbd class="tool-search-key">${TOOL_DEFS.civ_house.shortcut}</kbd>`);
    expect(row).toContain('<span class="tool-search-cost">10🪵 2🪨</span>');
    r.type('road');
    expect(r.results.innerHTML).toMatch(/tool-search-cost">[^<]*\/tile</);
    r.type('highway ramp');
    expect(r.results.innerHTML).toMatch(/tool-search-cost">[^<]*\/ramp</);
    r.type('volcano');
    expect(r.results.innerHTML).toContain('<kbd class="tool-search-key">⇧6</kbd>');
  });

  it('an empty box lists recent tools, and Enter arms the newest', () => {
    const r = rig();
    r.palette.open();
    expect(r.results.innerHTML).not.toContain('Recent tools');
    r.recent.push('civ_farm', 'civ_house');
    r.palette.open();
    expect(r.results.innerHTML).toContain('Recent tools');
    expect(r.highlighted()).toBe('civ_farm');
    r.press('ArrowDown');
    r.press('Enter');
    expect(r.armed).toEqual(['civ_house']);
  });

  it('a pick clears the box, so the next Ctrl+K shows Recent Tools; closing without a pick keeps the words', () => {
    const r = rig();
    r.recent.push('civ_farm');
    r.palette.open();
    r.type('road');
    r.press('Enter');
    r.palette.open();
    expect(r.results.innerHTML).toContain('Recent tools');
    expect(r.highlighted()).toBe('civ_farm');

    r.type('bridge'); // looked, then closed the box with Escape
    r.palette.open();
    expect(r.results.innerHTML).not.toContain('Recent tools');

    const photo = new FakeEl('BUTTON');
    Object.assign(photo, { click: () => {} });
    fakeDoc.byId.set('btn-photo-mode', photo);
    r.type('photo mode');
    r.press('Enter');
    r.palette.open();
    expect(r.results.innerHTML).toContain('Recent tools');
  });

  it('an action row clicks the button for it and arms nothing', () => {
    const r = rig();
    const photo = new FakeEl('BUTTON');
    let clicks = 0;
    Object.assign(photo, { click: () => clicks++ });
    fakeDoc.byId.set('btn-photo-mode', photo);
    r.railBtn.focus();
    r.palette.open();
    r.type('photo mode');
    expect(r.results.innerHTML).toContain('data-search-action="photo"');
    expect(r.results.innerHTML).toContain('<kbd class="tool-search-key">⇧C</kbd>');
    r.press('Enter');
    expect(clicks).toBe(1);
    expect(r.armed).toEqual([]);
    expect(r.isOpen()).toBe(false);
    expect(fakeDoc.activeElement).toBe(fakeDoc.body);

    r.palette.open();
    r.type('photo mode');
    const row = new FakeEl('BUTTON');
    row.dataset.searchAction = 'photo';
    r.results.dispatch('click', { target: row });
    expect(clicks).toBe(2);
  });
});
