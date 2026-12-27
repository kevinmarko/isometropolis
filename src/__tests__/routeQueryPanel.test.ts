/**
 * Route Query rows: one button per route, chips to switch kinds off, hover or focus to show one arc alone, a click to
 * fly to the other end. The rows live outside the inspector (rewritten every sim tick) and are only rebuilt when what
 * they show changes. No DOM library here, so the panel is driven with a small hand-made element tree.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearRouteQueryCache,
  computeRouteQueryLinks,
  drawRouteQueryOverlay,
  type RouteQueryCategory,
  type RouteQueryLink,
  type RouteQueryView,
} from '../render/routeQuery.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { Coord, StructureType } from '../types.ts';
import { HudView } from '../ui/hud.ts';
import {
  ROUTE_HOVER_REST_MS,
  RouteHover,
  RouteQueryPanel,
  filterRouteLinks,
  flyAlongRoute,
  routeLinkKey,
  routePlaceName,
} from '../ui/routeQueryPanel.ts';

// Node's fs, without the Node types in the app's tsconfig.
const { readFileSync } = (await import('node:fs' as string)) as { readFileSync(path: URL, encoding: string): string };

// --- a minimal element tree --------------------------------------------------------------------------------------

const unescape = (s: string): string =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const camel = (s: string): string => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

class FakeEl {
  nodes: Array<FakeEl | string> = [];
  parent: FakeEl | null = null;
  attrs = new Map<string, string>();
  constructor(
    readonly tag: string,
    readonly doc: { activeElement: FakeEl | null }
  ) {}

  get dataset(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.attrs) if (k.startsWith('data-')) out[camel(k.slice(5))] = v;
    return out;
  }
  get textContent(): string {
    return this.nodes.map((n) => (typeof n === 'string' ? n : n.textContent)).join('');
  }
  set textContent(v: string) {
    this.nodes = [v];
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  get elements(): FakeEl[] {
    return this.nodes.flatMap((n) => (typeof n === 'string' ? [] : [n, ...n.elements]));
  }
  private matches(selector: string): boolean {
    const m = /^\[([a-z-]+)\]$/.exec(selector);
    if (!m) throw new Error(`fake DOM: unsupported selector ${selector}`);
    return this.attrs.has(m[1]);
  }
  querySelectorAll(selector: string): FakeEl[] {
    return this.elements.filter((e) => e.matches(selector));
  }
  closest(selector: string): FakeEl | null {
    for (let e: FakeEl | null = this; e; e = e.parent) if (e.matches(selector)) return e;
    return null;
  }
  contains(other: FakeEl | null): boolean {
    for (let e = other; e; e = e.parent) if (e === this) return true;
    return false;
  }
  private root(): FakeRoot | null {
    let e: FakeEl = this;
    while (e.parent) e = e.parent;
    return e instanceof FakeRoot ? e : null;
  }
  focus(): void {
    if (this.doc.activeElement === this) return;
    this.doc.activeElement = this;
    this.root()?.fire('focusin', { target: this });
  }
  blur(): void {
    if (this.doc.activeElement !== this) return;
    this.doc.activeElement = null;
    this.root()?.fire('focusout', { target: this });
  }
}

class FakeRoot extends FakeEl {
  hidden = true;
  writes = 0;
  private html = '';
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  readonly ownerDocument: { activeElement: FakeEl | null };

  constructor() {
    const doc = { activeElement: null as FakeEl | null };
    super('div', doc);
    this.ownerDocument = doc;
  }
  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(v: string) {
    // Like Chrome: removing the focused element drops focus and says so.
    const active = this.doc.activeElement;
    if (active && active !== this && this.contains(active)) active.blur();
    this.html = v;
    this.writes++;
    this.nodes = [];
    const stack: FakeEl[] = [this];
    for (const m of v.matchAll(/<(\/?)([a-z0-9]+)((?:\s+[a-zA-Z-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
      const [, closing, tag, rawAttrs, text] = m;
      const top = stack[stack.length - 1];
      if (text !== undefined) top.nodes.push(unescape(text));
      else if (closing) stack.pop();
      else {
        const el = new FakeEl(tag, this.doc);
        for (const a of rawAttrs.matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) el.attrs.set(a[1], unescape(a[2] ?? ''));
        el.parent = top;
        top.nodes.push(el);
        stack.push(el);
      }
    }
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string, e: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}

// --- rig ---------------------------------------------------------------------------------------------------------

const ORIGIN: Coord = { x: 10, y: 10 };
const link = (category: RouteQueryCategory, x: number, y: number, label: string): RouteQueryLink => ({
  from: ORIGIN,
  to: { x, y },
  category,
  label,
  color: '#fbbf24',
});
const SAMPLE = (): RouteQueryLink[] => [
  link('commute', 20, 10, '🚗 drive · 34 trips · 5m'),
  link('commute', 10, 20, '💼 Work · Office Tower'),
  link('retail', 14, 14, '🛍️ Shop · Market'),
  link('transit', 30, 10, '🚌 Bus Route (12)'),
];

function rig() {
  const root = new FakeRoot();
  const calls = {
    hover: [] as Array<string | null>,
    fly: [] as Array<[Coord, Coord]>,
    inspect: [] as Coord[],
    filter: [] as RouteQueryCategory[][],
  };
  const panel = new RouteQueryPanel(root as unknown as HTMLElement, {
    onHover: (k) => calls.hover.push(k),
    onFly: (to, origin) => calls.fly.push([to, origin]),
    onInspect: (c) => calls.inspect.push(c),
    onFilter: (cats) => calls.filter.push([...cats].sort()),
    placeName: (c) => (c.x === 10 && c.y === 10 ? 'House' : c.y === 20 ? 'Office Tower' : 'Lot'),
  });
  const rows = () => root.querySelectorAll('[data-rq-key]');
  const rowWords = () => root.querySelectorAll('[data-rq-label]').map((e) => e.textContent);
  const chips = () => root.querySelectorAll('[data-rq-chip]');
  const chip = (cat: RouteQueryCategory) => chips().find((c) => c.dataset.rqChip === cat)!;
  const inspectButtons = () => root.querySelectorAll('[data-rq-inspect]');
  const click = (el: FakeEl, detail = 1) => root.fire('click', { target: el, detail });
  const over = (el: FakeEl) => root.fire('pointerover', { target: el });
  const leave = () => root.fire('pointerleave', { target: root });
  const shown = () => calls.hover[calls.hover.length - 1] ?? null;
  return { root, panel, calls, rows, rowWords, chips, chip, inspectButtons, click, over, leave, shown };
}

// --- the rows ----------------------------------------------------------------------------------------------------

describe('Route Query rows', () => {
  it('one button per link', () => {
    const r = rig();
    const links = SAMPLE();
    r.panel.update(ORIGIN, links);
    expect(r.root.hidden).toBe(false);
    expect(r.rows()).toHaveLength(4);
    expect(r.rows().every((b) => b.tag === 'button' && b.getAttribute('type') === 'button')).toBe(true);
    expect(r.rowWords()).toEqual(links.map((l) => l.label));
    expect(r.inspectButtons()).toHaveLength(4);
    expect(r.inspectButtons().every((b) => b.tag === 'button')).toBe(true);
    expect(r.root.textContent).toContain('from House (10, 10)');
  });

  it('says where each route goes, without repeating a name the label already has', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    expect(r.rows()[0].textContent).toContain('Lot (20, 10)');
    expect(r.rows()[1].textContent.match(/Office Tower/g)).toHaveLength(1);
    expect(r.rows()[1].textContent).toContain('(10, 20)');
    expect(r.inspectButtons()[1].getAttribute('aria-label')).toBe('Inspect Office Tower (10, 20)');
  });

  it('chips count and filter', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    expect(r.chips().map((c) => c.textContent)).toEqual(['🚶 Commute 2', '🛍️ Shops 1', '🚌 Transit 1']);
    expect(r.chips().map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true']);

    r.click(r.chip('commute'));
    expect(r.chip('commute').getAttribute('aria-pressed')).toBe('false');
    expect(r.chip('commute').textContent).toBe('🚶 Commute 2');
    expect(r.rowWords()).toEqual(['🛍️ Shop · Market', '🚌 Bus Route (12)']);
    expect(r.calls.filter.at(-1)).toEqual(['civic', 'freight', 'retail', 'transit']);

    r.click(r.chip('commute'));
    expect(r.rows()).toHaveLength(4);
    expect(r.calls.filter.at(-1)).toEqual(['civic', 'commute', 'freight', 'retail', 'transit']);
  });

  it('says so when every kind is switched off', () => {
    const r = rig();
    r.panel.update(ORIGIN, [link('civic', 12, 12, '🏘️ Serves · House')]);
    r.click(r.chip('civic'));
    expect(r.rows()).toHaveLength(0);
    expect(r.root.textContent).toContain('switched off');
    expect(r.chips()).toHaveLength(1);
  });

  it('filterRouteLinks keeps only the chosen kinds', () => {
    expect(filterRouteLinks(SAMPLE(), new Set(['transit', 'retail'])).map((l) => l.category)).toEqual([
      'retail',
      'transit',
    ]);
    expect(filterRouteLinks(SAMPLE(), new Set())).toEqual([]);
  });

  it('routeLinkKey names a route the same way when its numbers change', () => {
    const a = link('commute', 20, 10, '🚗 drive · 34 trips · 5m');
    expect(routeLinkKey({ ...a, label: '🚗 drive · 41 trips · 7m' })).toBe(routeLinkKey(a));
    expect(routeLinkKey({ ...a, to: { x: 21, y: 10 } })).not.toBe(routeLinkKey(a));
    const sea = link('freight', 0, 4, '🌐 West Border · SEA');
    const road = link('freight', 0, 4, '🌐 West Border · HIGHWAY');
    expect(routeLinkKey(sea)).not.toBe(routeLinkKey(road));
  });

  it('the same links on the next tick do not rewrite the panel', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    const writes = r.root.writes;
    const first = r.rows()[0];
    r.panel.update(ORIGIN, SAMPLE());
    r.panel.update({ ...ORIGIN }, SAMPLE());
    expect(r.root.writes).toBe(writes);
    expect(r.rows()[0]).toBe(first);
  });

  it('a new trip count changes the words and leaves the buttons and the focus alone', () => {
    const r = rig();
    const links = SAMPLE();
    r.panel.update(ORIGIN, links);
    const button = r.rows()[0];
    button.focus();
    const writes = r.root.writes;

    r.panel.update(ORIGIN, [{ ...links[0], label: '🚗 drive · 41 trips · 6m' }, ...links.slice(1)]);

    expect(r.root.writes).toBe(writes);
    expect(r.rowWords()[0]).toBe('🚗 drive · 41 trips · 6m');
    expect(r.root.ownerDocument.activeElement).toBe(button);
  });

  it('rows keep their places when the busiest route changes; new routes go to the end', () => {
    const r = rig();
    const [a, b, c, d] = SAMPLE();
    r.panel.update(ORIGIN, [a, b, c]);
    const writes = r.root.writes;
    r.panel.update(ORIGIN, [b, c, a]);
    expect(r.root.writes).toBe(writes);
    r.panel.update(ORIGIN, [d, c, a]);
    expect(r.rowWords()).toEqual([a.label, c.label, d.label]);
  });

  it('keyboard focus stays on the same route when the list changes', () => {
    const r = rig();
    const links = SAMPLE();
    r.panel.update(ORIGIN, links);
    r.rows()[2].focus();

    r.panel.update(ORIGIN, links.slice(1));

    const active = r.root.ownerDocument.activeElement!;
    expect(active.dataset.rqKey).toBe(routeLinkKey(links[2]));
    expect(r.rows()).toContain(active);
    expect(r.shown()).toBe(routeLinkKey(links[2]));
  });

  it('keyboard focus moves to a neighbouring row when its route goes away', () => {
    const r = rig();
    const links = SAMPLE();
    r.panel.update(ORIGIN, links);
    r.rows()[3].focus();
    r.panel.update(ORIGIN, links.slice(0, 3));
    expect(r.root.ownerDocument.activeElement).toBe(r.rows()[2]);
    expect(r.shown()).toBe(routeLinkKey(links[2]));
  });

  it('a change elsewhere in the city does not pull focus into the panel', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    r.panel.update(ORIGIN, SAMPLE().slice(1));
    expect(r.root.ownerDocument.activeElement).toBeNull();
  });

  it('hover or keyboard focus on a row shows its arc alone', () => {
    const r = rig();
    const links = SAMPLE();
    r.panel.update(ORIGIN, links);
    const [k0, k1] = links.map(routeLinkKey);

    r.over(r.rows()[1]);
    expect(r.shown()).toBe(k1);
    r.leave();
    expect(r.shown()).toBeNull();

    r.rows()[0].focus();
    expect(r.shown()).toBe(k0);
    r.over(r.inspectButtons()[1]);
    expect(r.shown()).toBe(k1); // the pointer wins while it is on a row
    r.leave();
    expect(r.shown()).toBe(k0);
    r.rows()[0].blur();
    expect(r.shown()).toBeNull();
  });

  it('stops isolating a route that is no longer listed', () => {
    const r = rig();
    const links = SAMPLE();
    r.panel.update(ORIGIN, links);
    r.over(r.rows()[0]);
    r.panel.update(ORIGIN, links.slice(1));
    expect(r.shown()).toBeNull();
    r.over(r.rows()[0]);
    r.panel.update(null, []);
    expect(r.shown()).toBeNull();
    expect(r.root.hidden).toBe(true);
  });

  it('click flies to the far end and keeps the origin selected', () => {
    let selected: Coord | null = null;
    const flown: Coord[] = [];
    const view = {
      selected: () => selected,
      select: (c: Coord) => {
        selected = c;
      },
      flyTo: (c: Coord) => flown.push(c),
    };
    const root = new FakeRoot();
    const panel = new RouteQueryPanel(root as unknown as HTMLElement, {
      onHover: () => {},
      onFly: (to, origin) => flyAlongRoute(to, origin, view),
      onInspect: () => {},
      onFilter: () => {},
    });
    panel.update(ORIGIN, SAMPLE());
    const row = root.querySelectorAll('[data-rq-key]')[1];
    root.fire('click', { target: row.elements[0], detail: 1 }); // a click lands on a span inside the button

    expect(flown).toEqual([{ x: 10, y: 20 }]);
    expect(selected).toEqual(ORIGIN); // a hovered lot is pinned, so its arcs stay

    // An existing selection (any tile of the same building) is left as it is.
    selected = { x: 11, y: 10 };
    flyAlongRoute({ x: 30, y: 10 }, ORIGIN, view);
    expect(selected).toEqual({ x: 11, y: 10 });
  });

  it('the Inspect button inspects the far end and does not fly the row', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    r.click(r.inspectButtons()[3]);
    expect(r.calls.inspect).toEqual([{ x: 30, y: 10 }]);
    expect(r.calls.fly).toEqual([]);
  });

  it('a mouse click gives the keys back to the map; a keyboard press keeps focus', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    r.rows()[0].focus();
    r.click(r.rows()[0], 1);
    expect(r.root.ownerDocument.activeElement).toBeNull();

    r.rows()[0].focus();
    r.click(r.rows()[0], 0);
    expect(r.root.ownerDocument.activeElement).toBe(r.rows()[0]);

    r.chip('commute').focus();
    r.click(r.chip('commute'), 0);
    expect(r.root.ownerDocument.activeElement).toBe(r.chip('commute'));
  });

  it('says the arcs show above ground while in the X-Ray view', () => {
    const r = rig();
    r.panel.update(ORIGIN, SAMPLE());
    expect(r.root.textContent).not.toContain('above ground');
    r.panel.setUnderground(true);
    expect(r.root.textContent).toContain('above ground');
    r.panel.setUnderground(false);
    expect(r.root.textContent).not.toContain('above ground');
  });

  it('says what to build when nothing is connected', () => {
    const r = rig();
    r.panel.update(ORIGIN, []);
    expect(r.root.hidden).toBe(false);
    expect(r.rows()).toHaveLength(0);
    expect(r.chips()).toHaveLength(0);
    expect(r.root.textContent).toMatch(/No routes from here yet\. Build .* road/);
  });

  it('escapes labels', () => {
    const r = rig();
    r.panel.update(ORIGIN, [link('transit', 12, 12, '🚌 <b>"Loop" & back</b>')]);
    expect(r.rowWords()).toEqual(['🚌 <b>"Loop" & back</b>']);
    expect(r.root.innerHTML).not.toContain('<b>');
  });
});

// --- the arcs and the inspector ----------------------------------------------------------------------------------

/** A house with work, shops and a school around it, on cleared ground. */
function town(): { w: WorldState; at: Coord } {
  const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
  const me = w.getChosenCiv();
  const at = { x: 120, y: 120 };
  for (let y = at.y - 30; y <= at.y + 30; y++) {
    for (let x = at.x - 30; x <= at.x + 30; x++) {
      Object.assign(w.tiles[y][x], {
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        multiTileOrigin: null,
        multiTileSize: null,
      });
    }
  }
  const put = (dx: number, dy: number, structure: StructureType) =>
    Object.assign(w.tiles[at.y + dy][at.x + dx], { structure, buildProgress: 100, ownerCivId: me.id });
  put(0, 0, 'house');
  put(4, 0, 'office_tower');
  put(0, 4, 'market');
  put(-4, 0, 'school');
  w.transitLines = [];
  return { w, at };
}

function arcs(w: WorldState, at: Coord, view?: RouteQueryView): string[] {
  const strokes: string[] = [];
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'quadraticCurveTo') return () => strokes.push(String(t.strokeStyle));
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  clearRouteQueryCache();
  drawRouteQueryOverlay(ctx, w, { x: 0, y: 0, zoom: 1, rotation: 0 }, 1280, 720, at, 1, view);
  return strokes;
}

describe('Route Query arcs', () => {
  let w: WorldState;
  let at: Coord;
  let links: RouteQueryLink[];
  beforeEach(() => {
    ({ w, at } = town());
    links = computeRouteQueryLinks(w, w.tiles[at.y][at.x]);
  });

  it('with a focus key only that arc is drawn', () => {
    expect(links.length).toBeGreaterThanOrEqual(3);
    expect(arcs(w, at)).toEqual(links.map((l) => l.color));
    for (const l of links) expect(arcs(w, at, { focusKey: routeLinkKey(l) })).toEqual([l.color]);
  });

  it('draws only the kinds that are switched on', () => {
    const shown = links.filter((l) => l.category !== 'commute');
    expect(shown.length).toBeLessThan(links.length);
    expect(arcs(w, at, { categories: new Set(['retail', 'freight', 'transit', 'civic']) })).toEqual(
      shown.map((l) => l.color)
    );
  });

  it('ignores a focus key that matches no arc', () => {
    expect(arcs(w, at, { focusKey: 'gone' })).toHaveLength(links.length);
  });

  it('names what stands at the far end', () => {
    expect(routePlaceName(w.tiles, { x: at.x + 4, y: at.y })).toBe(STRUCTURE_DEFS.office_tower.label);
    expect(routePlaceName(w.tiles, { x: at.x + 9, y: at.y + 9 })).toBe('Open ground');
    w.tiles[0][7].structure = 'none';
    expect(routePlaceName(w.tiles, { x: 7, y: 0 })).toBe('Edge of the map');
  });
});

function stubDocument(): Map<string, Record<string, unknown>> {
  const els = new Map<string, Record<string, unknown>>();
  const stubEl = (): Record<string, unknown> => {
    const store: Record<string, unknown> = {
      textContent: '',
      innerHTML: '',
      value: '',
      open: false,
      dataset: {},
      style: { setProperty: () => {}, removeProperty: () => {} },
    };
    return new Proxy(store, {
      get(t, p: string) {
        if (p in t) return t[p];
        if (p === 'classList') return { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false };
        if (p === 'querySelectorAll') return () => [];
        if (p === 'querySelector' || p === 'closest' || p === 'getAttribute') return () => null;
        return () => undefined;
      },
    });
  };
  const get = (id: string) => els.get(id) ?? els.set(id, stubEl()).get(id)!;
  vi.stubGlobal('document', {
    getElementById: get,
    createElement: () => stubEl(),
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  return els;
}

describe('the inspector', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('hands the routes to the panel instead of listing them in the rewritten inspector', () => {
    const { w, at } = town();
    const els = stubDocument();
    const hud = new HudView();
    const update = vi.fn();
    hud.routePanel = { update };
    const tile = w.tiles[at.y][at.x];

    hud.updateInspector(tile, w, true);
    expect(update).toHaveBeenLastCalledWith(at, computeRouteQueryLinks(w, tile));
    const html = String(els.get('tile-inspector')?.innerHTML);
    expect(html).not.toContain('Active Flows');
    expect(html).not.toContain(STRUCTURE_DEFS.office_tower.label);
    expect(html).toContain('data-route-view="flows"');

    hud.updateInspector(tile, w, false);
    expect(update).toHaveBeenLastCalledWith(null, []);
    hud.updateInspector(w.tiles[at.y + 9][at.x + 9], w, true); // bare ground has no routes
    expect(update).toHaveBeenLastCalledWith(null, []);
    hud.updateInspector(null, w, true);
    expect(update).toHaveBeenLastCalledWith(null, []);
  });
});

describe('a lot that is only hovered keeps its rows while the pointer goes to them', () => {
  afterEach(() => vi.unstubAllGlobals());

  const REST = ROUTE_HOVER_REST_MS;
  // The town along its main row: house (dx 0), office (dx 4), bare ground between and beyond.
  function row() {
    const { w, at } = town();
    const tile = (dx: number) => w.tiles[at.y][at.x + dx];
    const lot = (dx: number): Coord => ({ x: at.x + dx, y: at.y });
    return { w, at, tile, lot, hover: new RouteHover() };
  }

  it('is still in the panel after the pointer has left the map', () => {
    const { w, at, tile, hover } = row();
    stubDocument();
    const hud = new HudView();
    const update = vi.fn();
    hud.routePanel = { update };
    // What main does: hover, leave, then the per-tick refresh of the inspector.
    hover.over(tile(0), 1000);
    hover.leave(true, 1000 + REST);
    const focus = hover.focus(null, null, true);
    hud.updateInspector(focus ? w.tiles[focus.y][focus.x] : null, w, true);
    expect(update).toHaveBeenLastCalledWith(at, computeRouteQueryLinks(w, tile(0)));
  });

  it('is the lot that was rested on, not one crossed on the way to the dock', () => {
    const { tile, lot, hover } = row();
    hover.over(tile(0), 1000);
    hover.over(tile(2), 2000); // bare ground
    hover.over(tile(4), 2030); // the office, swept over
    hover.over(tile(6), 2060);
    hover.leave(true, 2090);
    expect(hover.focus(null, null, true)).toEqual(lot(0));
    expect(hover.keptLot).toEqual(lot(0));
  });

  it('counts the time on a lot, however many tiles of it the pointer moved over', () => {
    const { w, at, tile, lot, hover } = row();
    w.tiles[at.y][at.x + 5].structure = 'office_tower';
    w.tiles[at.y][at.x + 5].multiTileOrigin = lot(4);
    hover.over(tile(0), 0);
    hover.over(tile(5), 1000); // second tile of the office
    hover.over(tile(4), 1000 + REST * 0.7);
    hover.over(tile(6), 1000 + REST * 1.4);
    hover.leave(true, 1000 + REST * 1.5);
    expect(hover.keptLot).toEqual(lot(4));
  });

  it('is the last lot passed when the pointer never stopped anywhere', () => {
    const { tile, lot, hover } = row();
    hover.over(tile(0), 1000);
    hover.over(tile(4), 1030);
    hover.over(tile(6), 1060);
    hover.leave(true, 1090);
    expect(hover.keptLot).toEqual(lot(4));
  });

  it('survives a brief stray back onto the map, and gives way to a lot rested on', () => {
    const { tile, lot, hover } = row();
    hover.over(tile(0), 1000);
    hover.leave(true, 2000);
    hover.over(tile(4), 3000); // strayed back, and straight out again
    hover.leave(true, 3030);
    expect(hover.keptLot).toEqual(lot(0));
    hover.over(tile(4), 4000);
    hover.leave(true, 4000 + REST);
    expect(hover.keptLot).toEqual(lot(4));
    // Leaving the map's edge and then the canvas is two calls for one departure.
    hover.leave(true, 9000);
    expect(hover.keptLot).toEqual(lot(4));
  });

  it('gives way to the pointer, and is not kept with Route Query off or a lot selected', () => {
    const { tile, lot, hover } = row();
    hover.over(tile(0), 1000);
    hover.leave(true, 2000);
    expect(hover.focus(null, null, false)).toBeNull(); // switched off while the pointer is in the dock
    expect(hover.focus(lot(4), null, true)).toEqual(lot(4));
    expect(hover.focus(null, lot(2), true)).toEqual(lot(2));
    hover.over(tile(2), 3000);
    expect(hover.keptLot).toBeNull();
    hover.leave(false, 4000);
    expect(hover.focus(null, null, true)).toBeNull();
  });

  it('is forgotten with the world it was in', () => {
    const { tile, hover } = row();
    hover.over(tile(0), 1000);
    hover.leave(true, 2000);
    hover.clear();
    expect(hover.keptLot).toBeNull();
    hover.leave(true, 3000);
    expect(hover.keptLot).toBeNull();
  });

  it('does not count a lot the pointer crossed slowly without stopping', () => {
    const { tile, lot, hover } = row();
    hover.over(tile(0), 1000, { x: 100, y: 100 });
    hover.over(tile(4), 2000, { x: 200, y: 100 });
    // Still moving for longer than the rest time while over the office: a slow crossing, not a read.
    for (let i = 1; i <= 8; i++) hover.over(tile(4), 2000 + i * 40, { x: 200 + i * 12, y: 100 });
    hover.leave(true, 2360);
    expect(hover.keptLot).toEqual(lot(0));
  });

  it('counts a lot the pointer stopped on, with the small shake of a hand', () => {
    const { tile, lot, hover } = row();
    hover.over(tile(0), 1000, { x: 100, y: 100 });
    hover.over(tile(4), 2000, { x: 200, y: 100 });
    hover.over(tile(4), 2000 + REST, { x: 202, y: 101 });
    hover.over(tile(6), 2000 + REST + 30, { x: 260, y: 100 });
    hover.leave(true, 2000 + REST + 60);
    expect(hover.keptLot).toEqual(lot(4));
  });

  it('forgets a kept lot that no longer has routes, such as a demolished one', () => {
    const { tile, hover } = row();
    hover.over(tile(0), 1000);
    hover.leave(true, 2000);
    expect(hover.focus(null, null, true, () => false)).toBeNull();
    expect(hover.keptLot).toBeNull();
  });

  it('is dropped by Escape and by turning Route Query off', () => {
    const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
    const escape = main.slice(main.indexOf("case 'clear-selection':"), main.indexOf("case 'none':", main.indexOf("case 'clear-selection':")));
    expect(escape).toContain('routeHover.clear()');
    const toggle = main.slice(main.indexOf('function setRouteQuery'), main.indexOf('\n}', main.indexOf('function setRouteQuery')));
    expect(toggle).toContain('if (!on) routeHover.clear()');
  });

  it('is wired to the map, the inspector and the arcs', () => {
    const main =
      readFileSync(new URL('../main.ts', import.meta.url), 'utf8') +
      '\n' +
      readFileSync(new URL('../app/canvasPointerController.ts', import.meta.url), 'utf8');
    const block = (start: string) => main.slice(main.indexOf(start), main.indexOf('\n}', main.indexOf(start)));
    expect(block("deps.canvas.addEventListener('pointermove'")).toContain('routeHover.over(');
    expect(block("deps.canvas.addEventListener('pointermove'")).toContain('routeHover.leave(');
    expect(block("deps.canvas.addEventListener('pointerleave'")).toContain('routeHover.leave(');
    expect(block('function refreshInspector')).toContain('routeHover.focus(selectedTile, hoverTile, routeQueryActive,');
    expect(block('function resetUiForNewWorld')).toContain('routeHover.clear()');
    expect(main).toContain('routeKeptLot: isPhotoMode ? null : routeHover.keptLot');
    const sprites = readFileSync(new URL('../render/sprites.ts', import.meta.url), 'utf8');
    expect(sprites).toContain('interaction.selectedTile ?? interaction.hoverTile ?? interaction.routeKeptLot');
  });
});
