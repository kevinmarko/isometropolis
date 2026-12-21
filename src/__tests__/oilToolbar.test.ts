/**
 * The Oil Derrick toolbar button as the real `HudView` drives it over a stub `document` (the same approach as
 * coalHud.test.ts): hidden for a city from before oil existed, shown for one with an oil stock, and locked until Age II.
 * No macro tick is ever stepped.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { HudView } from '../ui/hud.ts';

interface StubEl {
  textContent: string;
  innerHTML: string;
  hidden: boolean;
  title: string;
  dataset: Record<string, string>;
  [k: string]: unknown;
}

/** An element that holds the plain properties the HUD writes and swallows every method it calls. */
function stubEl(id: string): StubEl {
  const attrs = new Map<string, string>();
  const store: Record<string, unknown> = {
    id,
    textContent: '',
    innerHTML: '',
    hidden: false,
    title: '',
    className: '',
    value: '',
    checked: false,
    disabled: false,
    open: false,
    childElementCount: 0,
    children: [],
    dataset: {},
    style: { setProperty: () => {}, removeProperty: () => {} },
  };
  const noop = (): undefined => undefined;
  return new Proxy(store, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'getAttribute') return (k: string) => attrs.get(k) ?? null;
      if (p === 'setAttribute') return (k: string, v: string) => attrs.set(k, v);
      if (p === 'hasAttribute') return (k: string) => attrs.has(k);
      if (p === 'removeAttribute') return (k: string) => attrs.delete(k);
      if (p === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (p === 'querySelectorAll') return () => [];
      if (p === 'querySelector') return () => null;
      if (p === 'closest') return () => null;
      return noop;
    },
    set(t, p: string, v) {
      t[p] = v;
      return true;
    },
  }) as unknown as StubEl;
}

let restoreDocument: (() => void) | null = null;
afterEach(() => {
  restoreDocument?.();
  restoreDocument = null;
});

/** Installs a stub document whose toolbar holds `civ_coal_mine` and `civ_oil_derrick` buttons, and builds the real HUD. */
function newHud(): { hud: HudView; button: (tool: string) => StubEl } {
  const els = new Map<string, StubEl>();
  const el = (id: string): StubEl => {
    let e = els.get(id);
    if (!e) {
      e = stubEl(id);
      els.set(id, e);
    }
    return e;
  };
  const button = (tool: string): StubEl => el(`button:${tool}`);
  const prev = (globalThis as { document?: unknown }).document;
  (globalThis as { document: unknown }).document = {
    getElementById: el,
    querySelectorAll: () => [],
    querySelector: (sel: string) => {
      const m = /^#build-toolbar button\[data-tool="([^"]+)"\]$/.exec(sel);
      return m ? button(m[1]) : null;
    },
  };
  restoreDocument = () => {
    if (prev === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document: unknown }).document = prev;
  };
  return { hud: new HudView(), button };
}

function world(): WorldState {
  return new WorldState('living_pantheon', 2026, false, { rivals: false });
}

describe('the Oil Derrick button', () => {
  it('is hidden for a city from before oil existed and shown for one with an oil stock, even an empty one', () => {
    const w = world();
    const me = w.getChosenCiv();
    const { hud, button } = newHud();

    me.oil = undefined; // a legacy save
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').hidden).toBe(true);

    me.oil = 0;
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').hidden).toBe(false);

    me.oil = 25;
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').hidden).toBe(false);

    me.oil = undefined;
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').hidden).toBe(true);
  });

  it('follows the oil stock on its own: the Coal Mine button is decided by the coal stock', () => {
    const w = world();
    const me = w.getChosenCiv();
    const { hud, button } = newHud();
    me.coal = 0;
    me.oil = undefined;
    hud.updateMetrics(w, true);
    expect(button('civ_coal_mine').hidden).toBe(false);
    expect(button('civ_oil_derrick').hidden).toBe(true);
  });

  it('is locked until Age II, with the age named in its title, and unlocked by Inf. Mana', () => {
    const w = world();
    const me = w.getChosenCiv();
    const { hud, button } = newHud();
    me.oil = 0;
    w.infiniteMana = false;

    me.era = 1;
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').dataset.eraLocked).toBe('true');
    expect(button('civ_oil_derrick').title).toMatch(/Requires/);

    me.era = 2;
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').dataset.eraLocked).toBe('false');

    me.era = 1;
    w.infiniteMana = true;
    hud.updateMetrics(w, true);
    expect(button('civ_oil_derrick').dataset.eraLocked).toBe('false');
  });
});
