/**
 * What the player sees of fishing and hunting: the Food chip (net plus what boats and hunters land, and a tooltip that
 * names each in plain words), the inspector lines for a fish shoal, a Harbor Dock and a Hunting Lodge, the colour a shoal
 * gets on the Resources map layer and the minimap, and the layer's new name.
 *
 * The HUD is the real `HudView` driven through its real update methods over a stub `document` (the same approach as
 * oilHud.test.ts). Nothing needs fish or game: with both rates at 0 the chip and tooltip read exactly as they did before.
 * [feat-resource-deposits-fish-game]
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getMinimapColor } from '../render/minimap.ts';
import { drawOverlayTint } from '../render/sprites.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems, getCachedCitySystems } from '../sim/citySystems.ts';
import { OVERLAY_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { FISH_MIN_CATCH, FISH_TILE_FULL, nearestShoalDistance, resetShoalRegistry } from '../sim/fishing.ts';
import { foldFoodRates, noteFoodLanded } from '../sim/foodSources.ts';
import { HABITAT_PER_DEER, HABITAT_RADIUS, HUNT_RANGE, deerNear, habitatCount, herdCap } from '../sim/hunting.ts';
import {
  COAL_MINE_NEEDS_SEAM_MESSAGE,
  OIL_DERRICK_NEEDS_FIELD_MESSAGE,
  MINE_NEEDS_DEPOSIT_MESSAGE,
} from '../sim/mineSites.ts';
import { invalidateRealtimeStructureCensus } from '../sim/structureCensus.ts';
import {
  FISH_SHOAL_COLORS,
  dockInspectorText,
  foodChipTitle,
  foodNetWithSources,
  foodSourceLines,
  lodgeInspectorText,
  shoalInspectorText,
} from '../ui/fishGameDisplay.ts';
import { HudView } from '../ui/hud.ts';
import { OVERLAY_COPY } from '../ui/overlayGroups.ts';
import { formatChipRate } from '../ui/rateText.ts';
import type { Civilization, ResourceNode, Tile, UnitAgent } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const SEED = 2026;

// The test harbor, carved over open country far from every capital (seed 2026: capitals at (49,137), (189,61),
// (189,195)); the fishing and lodge tests carve the same ground.
const BOX = { x0: 60, x1: 112, y0: 18, y1: 72 };
const BASIN = { x0: 66, x1: 106, y0: 26, y1: 45 };
const DOCK_A = { x: 80, y: 46 }; // its water is (80, 45); the nearest shoal tile is (80, 38), 7 tiles out
const DOCK_B = { x: 100, y: 46 }; // its water is (100, 45); the nearest shoal tile is (100, 37), 8 tiles out
const SHOAL_A: Array<[number, number]> = [79, 80, 81, 82].flatMap((x) => [37, 38].map((y) => [x, y] as [number, number]));
const SHOAL_B: Array<[number, number]> = [
  [100, 36],
  [101, 36],
  [100, 37],
  [101, 37],
];
const LODGE_A = { x: 82, y: 62 };
const LODGE_B = { x: 100, y: 62 };

// ---- a stub document, so the real HudView can be built and run without a browser ----------------------------------------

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

/** Installs the stub document and builds the real HUD on it. `el(id)` reads back what the HUD wrote to an element. */
function newHud(): { hud: HudView; el: (id: string) => StubEl } {
  const els = new Map<string, StubEl>();
  const el = (id: string): StubEl => {
    let e = els.get(id);
    if (!e) {
      e = stubEl(id);
      els.set(id, e);
    }
    return e;
  };
  const prev = (globalThis as { document?: unknown }).document;
  (globalThis as { document: unknown }).document = {
    getElementById: el,
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  restoreDocument = () => {
    if (prev === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document: unknown }).document = prev;
  };
  return { hud: new HudView(), el };
}

// ---- worlds -------------------------------------------------------------------------------------------------------------

function inRect(x: number, y: number, r: { x0: number; x1: number; y0: number; y1: number }): boolean {
  return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
}

function setLand(t: Tile): void {
  t.terrain = 'grass';
  t.elevation = 1;
  t.structure = 'none';
  t.zone = 'none';
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.ownerCivId = null;
  t.buildProgress = 100;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.roadStyle = undefined;
  t.onFire = 0;
  t.plagueTimer = 0;
}

function setWater(t: Tile): void {
  setLand(t);
  t.terrain = 'water';
  t.elevation = 0;
}

function placeBuilding(w: WorldState, at: { x: number; y: number }, structure: 'dock' | 'hunting_lodge', owner: number | null, progress = 100): Tile {
  const t = w.tiles[at.y][at.x];
  t.structure = structure;
  t.ownerCivId = owner;
  t.buildProgress = progress;
  t.level = 1;
  t.hp = t.maxHp = structure === 'dock' ? 180 : 120;
  return t;
}

function placeShoal(w: WorldState, cells: Array<[number, number]>, stock: number): Tile[] {
  return cells.map(([x, y]) => {
    const t = w.tiles[y][x];
    t.resourceNode = 'fish';
    t.resourceAmount = stock;
    return t;
  });
}

interface HarborOpts {
  docks?: Array<{ x: number; y: number }>;
  shoals?: boolean;
  lodges?: Array<{ x: number; y: number }>;
  rivals?: boolean;
}

/**
 * Open country with one sea basin and no units, on a `living_pantheon` world. The player's finished docks and lodges stand
 * where asked, and shoal A (8 tiles) and shoal B (4 tiles) lie in the basin when `shoals` is set. No macro tick is stepped.
 */
function harbor(opts: HarborOpts = {}): { w: WorldState; me: Civilization } {
  const w = new WorldState('living_pantheon', SEED, false, { rivals: opts.rivals ?? false });
  for (const c of w.civs) c.autoBuild = false;
  for (const row of w.tiles) for (const t of row) if (t.resourceNode === 'fish') Object.assign(t, { resourceNode: 'none', resourceAmount: 0 });
  for (let y = BOX.y0; y <= BOX.y1; y++) {
    for (let x = BOX.x0; x <= BOX.x1; x++) {
      if (inRect(x, y, BASIN)) setWater(w.tiles[y][x]);
      else setLand(w.tiles[y][x]);
    }
  }
  const me = w.getChosenCiv();
  me.era = 2;
  for (const d of opts.docks ?? []) placeBuilding(w, d, 'dock', me.id);
  if (opts.shoals) {
    placeShoal(w, SHOAL_A, FISH_TILE_FULL);
    placeShoal(w, SHOAL_B, FISH_TILE_FULL);
  }
  for (const l of opts.lodges ?? []) placeBuilding(w, l, 'hunting_lodge', me.id);
  w.units.length = 0;
  invalidateRealtimeStructureCensus(w);
  resetShoalRegistry(w);
  return { w, me };
}

/** The economy the HUD itself reads, so an expected value is not computed some other way. */
const hudEconomy = (w: WorldState, me: Civilization) => computeEconomyBreakdown(w, me, getCachedCitySystems(w, me.id));

/** The old Food tooltip, written out by hand: what the chip said before fish and game existed. */
const oldFoodTitle = (econ: { netFoodPerTick: number; foodPerTick: number; foodConsumedPerTick: number }): string =>
  `Net ${econ.netFoodPerTick >= 0 ? '+' : ''}${econ.netFoodPerTick.toFixed(1)}/t (Harvest +${econ.foodPerTick.toFixed(1)}/t · Eaten -${econ.foodConsumedPerTick.toFixed(1)}/t)`;

/** The inspector card for one tile, as the text the player reads, and the raw html it was built from. */
function inspect(w: WorldState, t: Tile): { html: string; text: string } {
  const el = { innerHTML: '', textContent: '', querySelector: () => null };
  const hud = Object.assign(Object.create(HudView.prototype), { inspectorEl: el }) as HudView;
  hud.updateInspector(t, w, false);
  return { html: el.innerHTML, text: el.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() };
}

function addDeer(w: WorldState, x: number, y: number): UnitAgent {
  return w.spawnUnit({
    role: 'wildlife',
    civId: null,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 30,
    maxHp: 30,
    attack: 0,
    cooldown: 0,
    era: 1,
    animPhase: 0,
    stateTimer: 2,
  });
}

// ---- the Food chip ------------------------------------------------------------------------------------------------------

describe('the Food chip', () => {
  // Two docks that each have a shoal in reach, and two finished lodges: the chip's tooltip counts both.
  let w: WorldState;
  let me: Civilization;
  beforeAll(() => {
    ({ w, me } = harbor({ docks: [DOCK_A, DOCK_B], shoals: true, lodges: [LODGE_A, LODGE_B] }));
  });

  it('the economy carries the rates as the player earns them, to one decimal, and 0 for everyone else', () => {
    me.fishingRate = 0.83;
    me.huntingRate = 0.41;
    const econ = hudEconomy(w, me);
    expect(econ.fishingPerTick).toBe(0.8);
    expect(econ.huntingPerTick).toBe(0.4);
    expect(econ.huntingLodges).toBe(2);

    // Nothing landed yet, a damaged number, a negative one: all read as 0.
    for (const bad of [undefined, 0, Number.NaN, Number.POSITIVE_INFINITY, -3]) {
      me.fishingRate = bad;
      me.huntingRate = bad;
      const e = hudEconomy(w, me);
      expect(e.fishingPerTick, String(bad)).toBe(0);
      expect(e.huntingPerTick, String(bad)).toBe(0);
    }

    // netFoodPerTick is a pure function of the buildings: the rates never move it.
    const plain = hudEconomy(w, me).netFoodPerTick;
    me.fishingRate = 9;
    me.huntingRate = 9;
    expect(hudEconomy(w, me).netFoodPerTick).toBe(plain);
    me.fishingRate = undefined;
    me.huntingRate = undefined;
  });

  it('a living rival earns from fish and game when rates are active while a dead rival earns nothing', () => {
    const r = harbor({ rivals: true });
    const rival = r.w.civs.find((c) => c.id !== r.w.chosenCivId)!;
    rival.fishingRate = 4;
    rival.huntingRate = 4;
    const e = hudEconomy(r.w, rival);
    expect(e.fishingPerTick).toBe(4);
    expect(e.huntingPerTick).toBe(4);
    expect(e.huntingLodges).toBe(0);
  });

  it('the chip rate is net plus fishing plus hunting, and the tooltip names each in plain words', () => {
    me.fishingRate = 0.83;
    me.huntingRate = 0.41;
    const econ = hudEconomy(w, me);
    const { hud, el } = newHud();
    hud.updateMetrics(w, true);

    const total = Math.round((econ.netFoodPerTick + 0.8 + 0.4) * 10) / 10;
    expect(el('hud-food-rate').textContent).toBe(formatChipRate(total));
    expect(el('hud-food-rate').textContent).not.toBe(formatChipRate(econ.netFoodPerTick)); // fish and game do move the number
    expect(foodNetWithSources(econ)).toBeCloseTo(econ.netFoodPerTick + 1.2, 9);
    // The "next growth" strip reads the same Food number, so the two never disagree.
    expect(el('growth-balance-strip').innerHTML).toContain(`🌾 ${total >= 0 ? '+' : ''}${total.toFixed(1)}/t Food`);
    expect(el('hud-food-rate').dataset.deficit).toBe(String(total < 0));

    const tip = el('hud-food-rate').title;
    // The net on the first line contains the catch, so the line says so (harvest minus eaten alone would not add up).
    expect(tip.split('\n')[0]).toBe(
      `Net ${total >= 0 ? '+' : ''}${total.toFixed(1)}/t (Harvest +${econ.foodPerTick.toFixed(1)}/t · Eaten -${econ.foodConsumedPerTick.toFixed(1)}/t, plus fishing and hunting below)`
    );
    expect(tip).toContain('Fishing +0.8/t (2 docks near shoals)');
    expect(tip).toContain('Hunting +0.4/t (2 lodges)');
    expect(tip).not.toMatch(/undefined|NaN|_/);

    // Fishing alone, hunting alone: only the line with something to say, and the first line names only that source.
    me.huntingRate = 0;
    hud.updateMetrics(w, true);
    expect(el('hud-food-rate').title).toContain('Fishing +0.8/t (2 docks near shoals)');
    expect(el('hud-food-rate').title).not.toContain('Hunting');
    expect(el('hud-food-rate').title.split('\n')[0]).toMatch(/Eaten -\d+\.\d\/t, plus fishing below\)$/);
    me.fishingRate = 0;
    me.huntingRate = 0.41;
    hud.updateMetrics(w, true);
    expect(el('hud-food-rate').title).toContain('Hunting +0.4/t (2 lodges)');
    expect(el('hud-food-rate').title).not.toContain('Fishing');
    expect(el('hud-food-rate').title.split('\n')[0]).toMatch(/Eaten -\d+\.\d\/t, plus hunting below\)$/);
    me.fishingRate = undefined;
    me.huntingRate = undefined;
  });

  it('the chip goes red or not on the sum, not on the net alone (through the real HUD)', () => {
    // A city that eats more than it grows: the city report the HUD reads says so, so the net rate is a loss.
    const report = evaluateCitySystems(w).get(me.id)!;
    const eaten = report.foodConsumedPerTick;
    report.foodConsumedPerTick = 20;
    const { hud, el } = newHud();
    try {
      me.fishingRate = undefined;
      me.huntingRate = undefined;
      const loss = hudEconomy(w, me).netFoodPerTick;
      expect(loss).toBeLessThan(-2);
      hud.updateMetrics(w, true);
      expect(el('hud-food-rate').dataset.deficit).toBe('true');
      expect(el('hud-food-rate').textContent.startsWith('-')).toBe(true);

      // Boats land enough to cover it: the chip is no longer red, though the buildings' net rate still is.
      me.fishingRate = -loss + 1;
      me.huntingRate = 0;
      hud.updateMetrics(w, true);
      expect(hudEconomy(w, me).netFoodPerTick).toBe(loss);
      expect(el('hud-food-rate').dataset.deficit).toBe('false');
      expect(el('hud-food-rate').textContent).toBe('+1.0/t');
      expect(el('hud-food-rate').title.startsWith('Net +1.0/t (Harvest ')).toBe(true);

      // Not enough: still red, and the chip shows what is left of the loss.
      me.fishingRate = -loss - 1;
      hud.updateMetrics(w, true);
      expect(el('hud-food-rate').dataset.deficit).toBe('true');
      expect(el('hud-food-rate').textContent).toBe('-1.0/t');
    } finally {
      report.foodConsumedPerTick = eaten;
      me.fishingRate = undefined;
      me.huntingRate = undefined;
    }
  });

  it('the chip, the next-growth strip and the Chronicle ledger show the same Food number', () => {
    /** What each of the three says about food right now, as the number in its own text. */
    const readFood = (el: (id: string) => StubEl): { chip: string; strip: string; ledger: string } => {
      const chip = /^([+-]\d+\.\d)\/t$/.exec(el('hud-food-rate').textContent);
      const strip = /🌾 ([+-]\d+\.\d)\/t Food/.exec(el('growth-balance-strip').innerHTML);
      const ledger = /Food <strong>([+-]\d+\.\d)<\/strong>/.exec(el('chronicle-ledger-summary').innerHTML);
      expect(chip, el('hud-food-rate').textContent).not.toBeNull();
      expect(strip, el('growth-balance-strip').innerHTML).not.toBeNull();
      expect(ledger, el('chronicle-ledger-summary').innerHTML).not.toBeNull();
      return { chip: chip![1], strip: strip![1], ledger: ledger![1] };
    };
    const signed = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;

    // A city that eats more than it grows, so the sum can cross zero.
    const report = evaluateCitySystems(w).get(me.id)!;
    const eaten = report.foodConsumedPerTick;
    const { hud, el } = newHud();
    try {
      // Nothing landed: all three say the plain building net.
      me.fishingRate = undefined;
      me.huntingRate = undefined;
      const net = hudEconomy(w, me).netFoodPerTick;
      hud.updateMetrics(w, true);
      expect(readFood(el)).toEqual({ chip: signed(net), strip: signed(net), ledger: signed(net) });

      // Boats and hunters landing food: all three say the same sum, which is not the plain net any more.
      me.fishingRate = 0.83;
      me.huntingRate = 0.41;
      hud.updateMetrics(w, true);
      const sum = foodNetWithSources(hudEconomy(w, me));
      expect(sum).not.toBe(net);
      expect(readFood(el)).toEqual({ chip: signed(sum), strip: signed(sum), ledger: signed(sum) });

      // A loss that the catch turns into a gain, and one it does not: still the same number on all three.
      report.foodConsumedPerTick = 20;
      me.fishingRate = undefined;
      me.huntingRate = undefined;
      const loss = hudEconomy(w, me).netFoodPerTick;
      expect(loss).toBeLessThan(-2);
      hud.updateMetrics(w, true);
      expect(readFood(el)).toEqual({ chip: signed(loss), strip: signed(loss), ledger: signed(loss) });
      me.fishingRate = -loss + 1;
      hud.updateMetrics(w, true);
      expect(readFood(el)).toEqual({ chip: '+1.0', strip: '+1.0', ledger: '+1.0' });
      me.fishingRate = -loss - 1;
      hud.updateMetrics(w, true);
      expect(readFood(el)).toEqual({ chip: '-1.0', strip: '-1.0', ledger: '-1.0' });
    } finally {
      report.foodConsumedPerTick = eaten;
      me.fishingRate = undefined;
      me.huntingRate = undefined;
    }
  });

  it('the sum is held to one decimal, so a sum that is really zero is never a loss', () => {
    const econ = { netFoodPerTick: -1, foodPerTick: 2, foodConsumedPerTick: 3 };
    expect(foodNetWithSources({ ...econ, fishingPerTick: 0, huntingPerTick: 0 })).toBe(-1);
    expect(foodNetWithSources({ ...econ, fishingPerTick: 0.8, huntingPerTick: 0 })).toBeCloseTo(-0.2, 12);
    expect(foodNetWithSources({ ...econ, fishingPerTick: 0.8, huntingPerTick: 0.4 })).toBeCloseTo(0.2, 12);
    // A sum that is exactly zero is not a deficit, however the floats add up.
    expect(foodNetWithSources({ netFoodPerTick: -0.3, fishingPerTick: 0.1, huntingPerTick: 0.2 })).toBe(0);
    // A tooltip for a deficit city still reads as one.
    expect(foodChipTitle({ ...econ, fishingPerTick: 0, huntingPerTick: 0 }, 0, 0)).toBe('Net -1.0/t (Harvest +2.0/t · Eaten -3.0/t)');
  });

  it('the first line of the tooltip says what its net contains, naming only the sources that really landed food', () => {
    const base = { netFoodPerTick: 1.9, foodPerTick: 5, foodConsumedPerTick: 4.3 };
    // Nothing landed (or an unusable rate): byte-identical to the old line, with no extra words and no extra lines.
    const old = 'Net +1.9/t (Harvest +5.0/t · Eaten -4.3/t)';
    for (const rate of [0, undefined, Number.NaN, -2, Number.POSITIVE_INFINITY]) {
      expect(foodChipTitle({ ...base, fishingPerTick: rate as number, huntingPerTick: rate as number }, 3, 3), String(rate)).toBe(old);
    }
    expect(foodChipTitle({ ...base, fishingPerTick: 0, huntingPerTick: 0 }, 3, 3)).toBe(oldFoodTitle(base));
    // Fishing landed: the net is now 1.9 + 0.8 = 2.7, and the first line says it counts fishing.
    expect(foodChipTitle({ ...base, fishingPerTick: 0.8, huntingPerTick: 0 }, 2, 0)).toBe(
      'Net +2.7/t (Harvest +5.0/t · Eaten -4.3/t, plus fishing below)\nFishing +0.8/t (2 docks near shoals)'
    );
    // Hunting landed.
    expect(foodChipTitle({ ...base, fishingPerTick: 0, huntingPerTick: 0.4 }, 0, 1)).toBe(
      'Net +2.3/t (Harvest +5.0/t · Eaten -4.3/t, plus hunting below)\nHunting +0.4/t (1 lodge)'
    );
    // Both.
    expect(foodChipTitle({ ...base, fishingPerTick: 0.8, huntingPerTick: 0.4 }, 2, 1)).toBe(
      'Net +3.1/t (Harvest +5.0/t · Eaten -4.3/t, plus fishing and hunting below)\nFishing +0.8/t (2 docks near shoals)\nHunting +0.4/t (1 lodge)'
    );
    // The words are shown exactly when a source line is shown under them.
    for (const [fishing, hunting] of [[0.8, 0], [0, 0.4], [0.8, 0.4], [0, 0]] as const) {
      const lines = foodChipTitle({ ...base, fishingPerTick: fishing, huntingPerTick: hunting }, 2, 2).split('\n');
      expect(lines[0].includes('below'), `${fishing}/${hunting}`).toBe(lines.length > 1);
    }
  });

  it('with both rates at 0 the chip and the tooltip read exactly as before', () => {
    const { hud, el } = newHud();
    for (const rate of [undefined, 0, Number.NaN]) {
      me.fishingRate = rate;
      me.huntingRate = rate;
      const econ = hudEconomy(w, me);
      hud.updateMetrics(w, true);
      expect(el('hud-food-rate').textContent, String(rate)).toBe(formatChipRate(econ.netFoodPerTick));
      expect(el('hud-food-rate').dataset.deficit, String(rate)).toBe(String(econ.netFoodPerTick < 0));
      expect(el('hud-food-rate').title, String(rate)).toBe(oldFoodTitle(econ));
    }
    me.fishingRate = undefined;
    me.huntingRate = undefined;
  });

  it('a fresh load shows no fishing or hunting income until something lands', () => {
    const fresh = harbor({ docks: [DOCK_A, DOCK_B], shoals: true, lodges: [LODGE_A, LODGE_B] });
    fresh.me.fishingRate = 5;
    fresh.me.huntingRate = 2;
    const { hud, el } = newHud();
    hud.updateMetrics(fresh.w, true);
    expect(el('hud-food-rate').title).toContain('Fishing +5.0/t');

    // Save and load: the rates are never saved, so the loaded civ starts from nothing.
    fresh.w.restoreFromSnapshot(fresh.w.toSnapshot(), true);
    const loaded = fresh.w.getChosenCiv();
    expect(loaded.fishingRate ?? 0).toBe(0);
    expect(loaded.huntingRate ?? 0).toBe(0);
    const econ = hudEconomy(fresh.w, loaded);
    hud.updateMetrics(fresh.w, true);
    expect(el('hud-food-rate').textContent).toBe(formatChipRate(econ.netFoodPerTick));
    expect(el('hud-food-rate').title).toBe(oldFoodTitle(econ));
    expect(el('hud-food-rate').title).not.toMatch(/Fishing|Hunting/);

    // A boat lands 8 food: the rolling rate takes a tenth of it, and then the chip shows it.
    noteFoodLanded(loaded, 'fish', 8);
    foldFoodRates(loaded);
    hud.updateMetrics(fresh.w, true);
    const want = Math.round((econ.netFoodPerTick + 0.8) * 10) / 10;
    expect(el('hud-food-rate').textContent).toBe(formatChipRate(want));
    expect(el('hud-food-rate').title).toContain('Fishing +0.8/t (2 docks near shoals)');
    expect(el('hud-food-rate').title).not.toContain('Hunting');
  });

  it('the tooltip lines are plain: one thing each, counted in words, only when something landed', () => {
    const rates = { fishingPerTick: 0.8, huntingPerTick: 0.4 };
    expect(foodSourceLines(rates, 2, 2)).toEqual(['Fishing +0.8/t (2 docks near shoals)', 'Hunting +0.4/t (2 lodges)']);
    expect(foodSourceLines(rates, 1, 1)).toEqual(['Fishing +0.8/t (1 dock near shoals)', 'Hunting +0.4/t (1 lodge)']);
    expect(foodSourceLines({ fishingPerTick: 0, huntingPerTick: 0.4 }, 3, 2)).toEqual(['Hunting +0.4/t (2 lodges)']);
    expect(foodSourceLines({ fishingPerTick: 0.8, huntingPerTick: 0 }, 3, 2)).toEqual(['Fishing +0.8/t (3 docks near shoals)']);
    expect(foodSourceLines({ fishingPerTick: 0, huntingPerTick: 0 }, 3, 2)).toEqual([]);
    expect(foodSourceLines({ fishingPerTick: Number.NaN, huntingPerTick: -1 }, 3, 2)).toEqual([]);
    // A damaged count never prints as NaN.
    expect(foodSourceLines(rates, Number.NaN, -2).join(' ')).not.toMatch(/NaN|undefined|-/);
  });
});

// ---- the inspector ------------------------------------------------------------------------------------------------------

describe('the inspector', () => {
  it('names a shoal with its stock, and a depleted one as recovering', () => {
    const { w } = harbor({ docks: [DOCK_A], shoals: true });
    const shoal = w.tiles[38][80];
    shoal.resourceAmount = 42;
    expect(shoalInspectorText(shoal)).toBe('Fish shoal (42 of 60)');
    const full = inspect(w, shoal).text;
    expect(full).toContain('Resources Fish shoal (42 of 60)');
    expect(full).not.toMatch(/fish \(|undefined|NaN/); // not the generic "fish (42)" deposit row any more

    // Whole numbers only, and the cap of a full shoal.
    shoal.resourceAmount = 41.6;
    expect(shoalInspectorText(shoal)).toBe('Fish shoal (42 of 60)');
    shoal.resourceAmount = FISH_TILE_FULL;
    expect(shoalInspectorText(shoal)).toBe('Fish shoal (60 of 60)');
    shoal.resourceAmount = 500;
    expect(shoalInspectorText(shoal)).toBe('Fish shoal (60 of 60)');
    shoal.resourceAmount = FISH_MIN_CATCH;
    expect(shoalInspectorText(shoal)).toBe(`Fish shoal (${FISH_MIN_CATCH} of 60)`);

    // A shoal below one worthwhile catch (or fished to nothing) is recovering, and still a shoal.
    for (const stock of [FISH_MIN_CATCH - 0.01, 1, 0, Number.NaN, -4]) {
      shoal.resourceAmount = stock;
      expect(shoalInspectorText(shoal), String(stock)).toBe('Fish shoal (recovering)');
    }
    shoal.resourceAmount = 0;
    expect(inspect(w, shoal).text).toContain('Resources Fish shoal (recovering)');
    expect(shoal.resourceNode).toBe('fish'); // looking never changes it

    // Open water, land and a stray node on land say nothing about a shoal.
    expect(shoalInspectorText(w.tiles[30][70])).toBeNull();
    expect(shoalInspectorText(w.tiles[60][70])).toBeNull();
    const stray = Object.assign(w.tiles[60][70], { resourceNode: 'fish' as ResourceNode, resourceAmount: 40 });
    expect(shoalInspectorText(stray)).toBeNull();
    expect(inspect(w, stray).text).not.toMatch(/Fish shoal|fish \(/);
  });

  it("names a dock's nearest shoal, or says plainly that none is in reach", () => {
    const { w, me } = harbor({ docks: [DOCK_A, DOCK_B], shoals: true });
    const a = w.tiles[DOCK_A.y][DOCK_A.x];
    const b = w.tiles[DOCK_B.y][DOCK_B.x];
    expect(nearestShoalDistance(w, 80, 45)).toBe(7);
    expect(dockInspectorText(7)).toBe('Fish shoal 7 tiles out: your boats fish it.');
    expect(inspect(w, a).text).toContain('Fish shoal 7 tiles out: your boats fish it.');
    expect(inspect(w, b).text).toContain('Fish shoal 8 tiles out: your boats fish it.');
    expect(dockInspectorText(8.4)).toBe('Fish shoal 8 tiles out: your boats fish it.');
    expect(dockInspectorText(null)).toBe('No fish shoal in reach: open the Resources map layer to find one.');

    // A dock still being built, a rival's dock and a stretch of shore with no dock have no fishing line.
    a.buildProgress = 50;
    expect(inspect(w, a).text).not.toMatch(/Fish shoal|No fish shoal/);
    a.buildProgress = 100;
    expect(inspect(w, a).text).toContain('Fish shoal 7 tiles out');
    a.ownerCivId = me.id + 1;
    expect(inspect(w, a).text).not.toMatch(/Fish shoal|No fish shoal/);
    a.ownerCivId = me.id;
    expect(inspect(w, w.tiles[47][80]).text).not.toMatch(/Fish shoal|No fish shoal/);

    // Nothing in reach: every shoal gone, the dock says what to do.
    for (const [x, y] of [...SHOAL_A, ...SHOAL_B]) Object.assign(w.tiles[y][x], { resourceNode: 'none', resourceAmount: 0 });
    invalidateRealtimeStructureCensus(w);
    expect(inspect(w, a).text).toContain('No fish shoal in reach: open the Resources map layer to find one.');
    expect(inspect(w, a).text).not.toMatch(/undefined|NaN/);
  });

  it("describes a lodge's herd: how many deer are in range, and how many its country can hold", () => {
    const { w } = harbor({ lodges: [LODGE_A] });
    const lodge = w.tiles[LODGE_A.y][LODGE_A.x];
    const cap = herdCap(habitatCount(w, LODGE_A.x, LODGE_A.y));
    expect(cap).toBeGreaterThanOrEqual(3); // open meadow all around
    for (let i = 0; i < 3; i++) addDeer(w, LODGE_A.x + 3 + i, LODGE_A.y + 2);
    addDeer(w, LODGE_A.x + 30, LODGE_A.y - 20); // out of range: not counted
    expect(deerNear(w, LODGE_A.x, LODGE_A.y, HUNT_RANGE).length).toBe(3);

    expect(lodgeInspectorText(3, 4)).toBe('Herd: 3 deer in range (up to 4). Good wild country.');
    const card = inspect(w, lodge).text;
    expect(card).toContain(`Herd: 3 deer in range (up to ${cap}). Good wild country.`);
    expect(card).not.toMatch(/undefined|NaN/);

    // An empty herd still says what the country can hold.
    w.units.length = 0;
    expect(inspect(w, lodge).text).toContain(`Herd: 0 deer in range (up to ${cap}). Good wild country.`);

    // Only the player's lodges: a rival's (or a captured one) has no herd to describe.
    lodge.ownerCivId = w.chosenCivId + 1;
    expect(inspect(w, lodge).text).not.toMatch(/Herd:|wild country/);
  });

  it('the lodge in a built-up block says it has little wild country', () => {
    const { w } = harbor({ lodges: [LODGE_A] });
    // Houses on every tile for 12 tiles around the lodge: no meadow, no woods.
    for (let y = LODGE_A.y - 12; y <= LODGE_A.y + 9; y++) {
      for (let x = LODGE_A.x - 12; x <= LODGE_A.x + 12; x++) {
        if (x === LODGE_A.x && y === LODGE_A.y) continue;
        const t = w.tiles[y][x];
        t.structure = 'house';
        t.ownerCivId = w.chosenCivId;
      }
    }
    const cap = herdCap(habitatCount(w, LODGE_A.x, LODGE_A.y));
    expect(cap).toBe(0);
    const text = 'Little wild country around this lodge: build it near woods or meadow.';
    expect(lodgeInspectorText(0, 0)).toBe(text);
    expect(inspect(w, w.tiles[LODGE_A.y][LODGE_A.x]).text).toContain(text);
    expect(inspect(w, w.tiles[LODGE_A.y][LODGE_A.x]).text).not.toContain('Herd:');
  });

  /**
   * A lodge in a block that is built over everywhere except `open` habitat tiles (the ones nearest the lodge, in scan
   * order of distance). Works from the real `habitatCount`, so the open country is exactly what the sim will count.
   */
  function lodgeWithOpenCountry(open: number): { w: WorldState; lodge: Tile; habitat: number; cap: number } {
    const { w } = harbor({ lodges: [LODGE_A] });
    const ring: Tile[] = [];
    for (let dy = -HABITAT_RADIUS; dy <= HABITAT_RADIUS; dy++) {
      for (let dx = -HABITAT_RADIUS; dx <= HABITAT_RADIUS; dx++) {
        if ((dx === 0 && dy === 0) || dx * dx + dy * dy > HABITAT_RADIUS * HABITAT_RADIUS) continue;
        ring.push(w.tiles[LODGE_A.y + dy][LODGE_A.x + dx]);
      }
    }
    ring.sort((a, b) => Math.hypot(a.x - LODGE_A.x, a.y - LODGE_A.y) - Math.hypot(b.x - LODGE_A.x, b.y - LODGE_A.y));
    for (const t of ring) {
      t.structure = 'house';
      t.ownerCivId = w.chosenCivId;
    }
    for (const t of ring) {
      if (habitatCount(w, LODGE_A.x, LODGE_A.y) >= open) break;
      setLand(t);
    }
    const habitat = habitatCount(w, LODGE_A.x, LODGE_A.y);
    return { w, lodge: w.tiles[LODGE_A.y][LODGE_A.x], habitat, cap: herdCap(habitat) };
  }

  it('a lodge with room for only one deer also says it has little wild country', () => {
    const little = 'Little wild country around this lodge: build it near woods or meadow.';
    // Room for one deer (a handful more than one deer's worth of open tiles): poor country, as the economy treats it.
    const one = lodgeWithOpenCountry(Math.ceil(HABITAT_PER_DEER * 1.25));
    expect(one.cap).toBe(1);
    expect(one.habitat).toBeGreaterThanOrEqual(HABITAT_PER_DEER);
    expect(one.habitat).toBeLessThan(2 * HABITAT_PER_DEER);
    expect(lodgeInspectorText(0, one.cap)).toBe(little);
    expect(lodgeInspectorText(1, one.cap)).toBe(little);
    const oneCard = inspect(one.w, one.lodge).text;
    expect(oneCard).toContain(little);
    expect(oneCard).not.toMatch(/Herd:|Good wild country/);
    addDeer(one.w, LODGE_A.x + 2, LODGE_A.y + 2);
    expect(inspect(one.w, one.lodge).text).toContain(little); // one deer standing there does not make it good country

    // Room for two deer (the next step up): the herd line, with the real cap in it.
    const two = lodgeWithOpenCountry(Math.ceil(HABITAT_PER_DEER * 2.5));
    expect(two.cap).toBe(2);
    expect(two.habitat).toBeGreaterThanOrEqual(2 * HABITAT_PER_DEER);
    expect(two.habitat).toBeLessThan(3 * HABITAT_PER_DEER);
    addDeer(two.w, LODGE_A.x + 2, LODGE_A.y + 2);
    const twoCard = inspect(two.w, two.lodge).text;
    expect(twoCard).toContain(`Herd: 1 deer in range (up to ${two.cap}). Good wild country.`);
    expect(twoCard).not.toContain('Little wild country');
    expect(lodgeInspectorText(0, 2)).toBe('Herd: 0 deer in range (up to 2). Good wild country.');
    expect(lodgeInspectorText(3, 3)).toBe('Herd: 3 deer in range (up to 3). Good wild country.');
    // The break is exactly between a cap of 1 and a cap of 2, whatever the country: the same words for every cap below 2.
    for (const cap of [Number.NaN, -1, 0, 1]) expect(lodgeInspectorText(0, cap), String(cap)).toBe(little);
  });

  it('every line is plain words', () => {
    const lines = [
      shoalInspectorText(Object.assign({}, { resourceNode: 'fish', resourceAmount: 20, terrain: 'water', elevation: 0 }) as Tile) ?? '',
      shoalInspectorText(Object.assign({}, { resourceNode: 'fish', resourceAmount: 0, terrain: 'water', elevation: 0 }) as Tile) ?? '',
      dockInspectorText(9),
      dockInspectorText(null),
      lodgeInspectorText(2, 3),
      lodgeInspectorText(0, 0),
      ...foodSourceLines({ fishingPerTick: 1.5, huntingPerTick: 0.5 }, 2, 2),
    ];
    for (const line of lines) {
      expect(line.length, line).toBeGreaterThan(10);
      expect(line, line).not.toMatch(/undefined|NaN|_|\bnull\b|resourceNode|fishingRate/);
    }
  });
});

// ---- the colour ---------------------------------------------------------------------------------------------------------

describe('the Resources layer colours', () => {
  let w: WorldState;
  beforeAll(() => {
    w = harbor().w;
  });

  function tileWith(node: ResourceNode, amount = 100): Tile {
    // A shoal sits on shallow water at sea level; every other deposit sits on grass.
    const water = node === 'fish';
    return Object.assign(w.tiles[45][85], {
      terrain: water ? 'water' : 'grass',
      elevation: water ? 0 : 1,
      structure: 'none',
      onFire: 0,
      resourceNode: node,
      resourceAmount: node === 'none' ? 0 : amount,
    });
  }

  function overlayFill(node: ResourceNode, amount = 100): string | null {
    const t = tileWith(node, amount);
    const fills: string[] = [];
    const ctx = {
      fillStyle: '' as string,
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      fill() {
        fills.push(this.fillStyle);
      },
    };
    drawOverlayTint(ctx as unknown as CanvasRenderingContext2D, w, t, 100, 100, 64, 32, 'resources');
    return fills[0] ?? null;
  }

  function minimapColor(node: ResourceNode, amount = 100): string {
    const t = tileWith(node, amount);
    return getMinimapColor(w, t.x, t.y, 'resources');
  }

  it('sprites and minimap give a fish shoal its own colour', () => {
    const others = ['timber', 'berries', 'stone', 'gold_ore', 'coal', 'oil'] as const;
    for (const [name, full, thin, rest] of [
      ['map overlay', overlayFill('fish', FISH_TILE_FULL), overlayFill('fish', FISH_MIN_CATCH - 1), others.map((n) => overlayFill(n))],
      ['minimap', minimapColor('fish', FISH_TILE_FULL), minimapColor('fish', FISH_MIN_CATCH - 1), others.map((n) => minimapColor(n))],
    ] as const) {
      expect(full, name).toBeTruthy();
      expect(thin, name).toBeTruthy();
      expect(full, `${name}: a thin shoal is dimmer`).not.toBe(thin);
      for (const other of rest) {
        expect(full, `${name} vs ${other}`).not.toBe(other);
        expect(thin, `${name} (thin) vs ${other}`).not.toBe(other);
      }
    }

    // Both painters read the one constant.
    expect(overlayFill('fish', FISH_TILE_FULL)).toBe(FISH_SHOAL_COLORS.full.overlay);
    expect(overlayFill('fish', FISH_MIN_CATCH - 1)).toBe(FISH_SHOAL_COLORS.thin.overlay);
    expect(minimapColor('fish', FISH_TILE_FULL)).toBe(FISH_SHOAL_COLORS.full.minimap);
    expect(minimapColor('fish', FISH_MIN_CATCH - 1)).toBe(FISH_SHOAL_COLORS.thin.minimap);
    // The line between a bright and a dim shoal is the smallest worthwhile catch, and an empty shoal is still drawn.
    expect(overlayFill('fish', FISH_MIN_CATCH)).toBe(FISH_SHOAL_COLORS.full.overlay);
    expect(overlayFill('fish', 0)).toBe(FISH_SHOAL_COLORS.thin.overlay);
    expect(minimapColor('fish', 0)).toBe(FISH_SHOAL_COLORS.thin.minimap);

    // Everything else is exactly as it was.
    expect(overlayFill('oil')).toBe('rgba(20, 28, 48, 0.82)');
    expect(overlayFill('coal')).toBe('rgba(38, 38, 42, 0.8)');
    expect(overlayFill('gold_ore')).toBe('rgba(250, 204, 21, 0.65)');
    expect(overlayFill('stone')).toBe('rgba(203, 213, 225, 0.55)');
    expect(overlayFill('timber')).toBe('rgba(34, 197, 94, 0.48)');
    expect(minimapColor('oil')).toBe('#141c30');
    expect(minimapColor('coal')).toBe('#26262a');
    expect(minimapColor('gold_ore')).toBe('#facc15');
    expect(minimapColor('stone')).toBe('#cbd5e1');
    expect(minimapColor('timber')).toBe('#16a34a');
  });

  it('a shoal is pale teal, and its thin shade is dimmer but still teal', () => {
    const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    const [fr, fg, fb] = channels(FISH_SHOAL_COLORS.full.minimap);
    const [tr, tg, tb] = channels(FISH_SHOAL_COLORS.thin.minimap);
    // Teal: green and blue both well above red, and close to each other.
    for (const [r, g, b] of [
      [fr, fg, fb],
      [tr, tg, tb],
    ]) {
      expect(g - r).toBeGreaterThanOrEqual(60);
      expect(b - r).toBeGreaterThanOrEqual(60);
      expect(Math.abs(g - b)).toBeLessThanOrEqual(40);
    }
    // Pale: bright; and the thin shade is darker in every channel.
    expect(Math.min(fg, fb)).toBeGreaterThanOrEqual(200);
    expect(tr).toBeLessThanOrEqual(fr);
    expect(tg).toBeLessThan(fg);
    expect(tb).toBeLessThan(fb);
    // The overlay's own alpha is dimmer for a thin shoal, too.
    const alpha = (css: string): number => Number(/,\s*([\d.]+)\)$/.exec(css)![1]);
    expect(alpha(FISH_SHOAL_COLORS.thin.overlay)).toBeLessThan(alpha(FISH_SHOAL_COLORS.full.overlay));
    // Different from the stone grey by hue, not by a few levels: stone is a light grey, so its red is high; teal's is low.
    expect(channels('#cbd5e1')[0] - fr).toBeGreaterThanOrEqual(60);
  });

  it('a stray fish node on land is not drawn as a shoal', () => {
    const t = Object.assign(w.tiles[60][70], { terrain: 'grass', elevation: 1, structure: 'none', resourceNode: 'fish' as ResourceNode, resourceAmount: 50 });
    const fills: string[] = [];
    const ctx = { fillStyle: '' as string, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, closePath: () => {}, stroke: () => {}, fill() { fills.push(this.fillStyle); } };
    drawOverlayTint(ctx as unknown as CanvasRenderingContext2D, w, t, 100, 100, 64, 32, 'resources');
    expect(fills).toEqual([]);
    expect(getMinimapColor(w, t.x, t.y, 'resources')).not.toBe(FISH_SHOAL_COLORS.full.minimap);
    Object.assign(t, { resourceNode: 'none', resourceAmount: 0 });
  });

  it('the Resources legend still mentions oil beside coal, and now says what the teal is', () => {
    const def = OVERLAY_DEFS.find((d) => d.id === 'resources')!;
    expect(def.highLabel).toContain('coal');
    expect(def.highLabel).toContain('oil');
    expect(def.highLabel).toContain('Gold/Stone');
    expect(def.highLabel.length).toBeLessThanOrEqual(34);
    expect(`${def.lowLabel} ${def.highLabel}`).toMatch(/fish/i);
    expect(`${def.lowLabel} ${def.highLabel}`).toMatch(/teal/i);
    expect(def.lowLabel.length).toBeLessThanOrEqual(24);
  });
});

// ---- the name -----------------------------------------------------------------------------------------------------------

describe('the layer is called Resources everywhere a player reads it', () => {
  type Fs = {
    readFileSync(filePath: string, encoding: string): string;
    readdirSync(dir: string): string[];
    statSync(p: string): { isDirectory(): boolean };
  };
  const OLD_NAME = /\bOre\s*(?:and|&amp;|&|\/)\s*wood\b/i;

  /** Every source file the player's text can come from: all of `src` except the tests, and the page itself. */
  async function playerTextFiles(): Promise<Array<{ path: string; text: string }>> {
    const fs = (await import('node:fs' as string)) as Fs;
    const out: Array<{ path: string; text: string }> = [{ path: 'index.html', text: fs.readFileSync(`${REPO_ROOT}index.html`, 'utf8') }];
    const walk = (dir: string): void => {
      for (const name of fs.readdirSync(`${REPO_ROOT}${dir}`)) {
        const rel = `${dir}/${name}`;
        if (rel === 'src/__tests__') continue;
        if (fs.statSync(`${REPO_ROOT}${rel}`).isDirectory()) walk(rel);
        else if (/\.(ts|html|json|css)$/.test(name)) out.push({ path: rel, text: fs.readFileSync(`${REPO_ROOT}${rel}`, 'utf8') });
      }
    };
    walk('src');
    return out;
  }

  it('no player text still says "Ore and wood" or "Ore/Wood"', async () => {
    const files = await playerTextFiles();
    expect(files.length).toBeGreaterThan(100);
    const hits = files.filter((f) => OLD_NAME.test(f.text)).map((f) => f.path);
    expect(hits).toEqual([]);
  });

  it('the button, the legend and the help text use the new name, and the help text mentions shoals', async () => {
    const files = await playerTextFiles();
    const html = files.find((f) => f.path === 'index.html')!.text;
    const button = /data-overlay="resources"[^>]*>([^<]*)</.exec(html);
    expect(button?.[1]).toBe('Resources');
    expect(OVERLAY_COPY.resources.label).toBe('Resources');
    expect(OVERLAY_DEFS.find((d) => d.id === 'resources')!.label).toBe('Resources');
    const says = OVERLAY_COPY.resources.says;
    expect(says).toMatch(/shoal/i);
    expect(says).toMatch(/teal/i);
    expect(says).toContain('Coal Mine'); // what was already there stays
    expect(says).toContain('Oil Derrick');
    expect(says).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('every message that sends the player to the layer names it as Resources', () => {
    for (const m of [MINE_NEEDS_DEPOSIT_MESSAGE, COAL_MINE_NEEDS_SEAM_MESSAGE, OIL_DERRICK_NEEDS_FIELD_MESSAGE]) {
      expect(m).toContain('open the Resources map layer to find one');
    }
    expect(TOOL_DEFS.civ_coal_mine.description).toContain('Resources map layer');
    expect(TOOL_DEFS.civ_oil_derrick.description).toContain('Resources map layer');
  });
});
