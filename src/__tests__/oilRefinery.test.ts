/**
 * [feat-resource-deposits-oil] The Oil Refinery doubles the oil price. While one finished refinery stands, oil sells at
 * 0.6 gold a ton instead of 0.3. A second adds nothing, a half-built one adds nothing, and the price drops back the tick
 * the last one is gone. A city with no oil is not changed by one, and nothing ever needs oil to keep working.
 *
 * Small hand-made arenas on a `living_pantheon` world, as in oilSales.test.ts. Gold paid by a sale is read as the
 * difference between two worlds that differ only in the refinery's price, so the rest of the income cancels out.
 */
// @ts-ignore vite ?raw imports (no vite/client types in this tsconfig)
import civAiSrc from '../sim/civAi.ts?raw';
// @ts-ignore vite ?raw imports
import hudSrc from '../ui/hud.ts?raw';
// @ts-ignore vite ?raw imports
import indexHtml from '../../index.html?raw';
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, stepCivilizationsTick } from '../sim/civAi.ts';
import {
  OIL_DERRICK_YIELD_PER_TICK,
  OIL_PRICE_GOLD,
  OIL_REFINED_PRICE_GOLD,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getStructureZoneCategory,
  oilSale,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  REFINERY_ON_COAL_SEAM_MESSAGE,
  REFINERY_ON_OIL_FIELD_MESSAGE,
  isOilToolVisible,
  isWorkingRefinery,
} from '../sim/mineSites.ts';
import { ALL_SMART_TOOLS, getToolMinEra } from '../sim/smartTools.ts';
import type { Civilization, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const LOAD = OIL_DERRICK_YIELD_PER_TICK;

/** A flat, empty, owned arena for the player in Age III, with a finished town hall so the income step runs. */
function arena(era = 3, rivals = false): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey(`lp:${SEED}:r=${rivals}`, () => new WorldState('living_pantheon', SEED, false, { rivals }));
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = me.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  const hall = w.tiles[HALL][HALL];
  hall.structure = 'town_hall';
  hall.hp = hall.maxHp = 500;
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.era = era as Civilization['era'];
  me.oil = 0;
  return { w, me };
}

/** Place a finished refinery with the decree at (x, y). */
function refinery(w: WorldState, x: number, y: number): Tile {
  expect(w.applyToolToTiles('civ_refinery', [{ x, y }]).appliedCount).toBe(1);
  const t = w.tiles[y][x];
  expect(t.structure).toBe('refinery');
  t.buildProgress = 100;
  return t;
}

/** An arena holding `oil` tons with no derrick, and optionally `n` finished refineries. */
function stockWorld(oil: number | undefined, refineries: number): { w: WorldState; me: Civilization; sites: Tile[] } {
  const { w, me } = arena();
  me.oil = oil;
  const sites: Tile[] = [];
  for (let i = 0; i < refineries; i++) sites.push(refinery(w, 40 + i * 3, 40));
  return { w, me, sites };
}

const oilOf = (me: Civilization): number => me.oil ?? Number.NaN;
const round1 = (v: number): number => Math.round(v * 10) / 10;

/** Run one macro tick and return the gold the civ gained in it. */
function stepGain(a: { w: WorldState; me: Civilization }): number {
  const before = a.me.gold;
  stepCivilizationsTick(a.w);
  return a.me.gold - before;
}

describe('the Oil Refinery building', () => {
  it('is an Age III industrial building that needs no deposit', () => {
    const def = STRUCTURE_DEFS.refinery;
    expect(def.label).toBe('Oil Refinery');
    expect([def.woodCost, def.stoneCost, def.goldCost, def.maxHp, def.housing]).toEqual([20, 40, 80, 220, 0]);
    expect(def.minEra).toBe(3);
    expect(def.territoryRadius).toBe(2);
    expect(def.summary).toBe(
      'Refines your oil: while one stands, oil sells for 0.6 gold a ton instead of 0.3. One is enough.'
    );
    expect(getStructureZoneCategory('refinery')).toBe('industrial');
    expect(TOOL_DEFS.civ_refinery.category).toBe('decree');
    expect(TOOL_DEFS.civ_refinery.label).toBe('Decree: Oil Refinery');
    expect([TOOL_DEFS.civ_refinery.woodCost, TOOL_DEFS.civ_refinery.stoneCost, TOOL_DEFS.civ_refinery.goldCost]).toEqual([
      20, 40, 80,
    ]);
    expect(getToolMinEra('civ_refinery')).toBe(3);
    expect(ALL_SMART_TOOLS).toContain('civ_refinery');

    // On bare grass (no field, no seam, no ore) in Age III it stands, and costs what the definition says.
    const { w, me } = arena(3);
    w.infiniteMana = false;
    me.wood = 100;
    me.stone = 100;
    me.gold = 200;
    const out = w.applyToolToTiles('civ_refinery', [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('refinery');
    expect(w.tiles[40][40].resourceNode).toBe('none');
    expect(100 - me.wood).toBe(20);
    expect(100 - me.stone).toBe(40);
    expect(200 - me.gold).toBe(80);

    // Refused in Age II, with the era named.
    const early = arena(2);
    early.w.infiniteMana = false;
    early.me.wood = 100;
    early.me.stone = 100;
    early.me.gold = 200;
    const refused = early.w.applyToolToTiles('civ_refinery', [{ x: 40, y: 40 }]);
    expect(refused.appliedCount).toBe(0);
    expect(refused.reason).toMatch(/Reach/);
    expect(early.w.tiles[40][40].structure).toBe('none');
  });

  it('only a finished refinery counts as working', () => {
    expect(isWorkingRefinery({ structure: 'refinery', buildProgress: 100 })).toBe(true);
    expect(isWorkingRefinery({ structure: 'refinery', buildProgress: 99 })).toBe(false);
    expect(isWorkingRefinery({ structure: 'factory', buildProgress: 100 })).toBe(false);
    expect(isWorkingRefinery({ structure: 'none', buildProgress: 100 })).toBe(false);
  });

  it('a refinery is saved and loaded as a refinery', () => {
    const { w } = stockWorld(5, 1);
    const copy = cachedWorldFromKey(`lp:${SEED}:r=false`, () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
    copy.restoreFromSnapshot(w.toSnapshot());
    expect(copy.tiles[40][40].structure).toBe('refinery');
  });
});

describe('what a finished refinery does to a sale', () => {
  it('with a finished refinery a quarter of the stock sells at 0.6 gold a ton', () => {
    const refined = stockWorld(10, 1);
    const crude = stockWorld(10, 0);
    stepGain(refined);
    stepGain(crude);
    const tons = 10 * 0.25;
    expect(oilOf(refined.me)).toBeCloseTo(10 - tons, 9);
    expect(oilOf(crude.me)).toBeCloseTo(10 - tons, 9); // the same tons leave the stock; only the price differs
    expect(oilSale(10, true).gold).toBe(2.5 * 0.6);
    expect(oilSale(10, false).gold).toBe(2.5 * 0.3);
    expect(computeEconomyBreakdown(refined.w, refined.me).oilSalesGoldPerTick).toBe(round1(oilSale(7.5, true).gold));
  });

  it('the sale gold is exactly tons x 0.6, read against a twin whose only difference is the price', () => {
    // Two worlds with the same refinery standing; one is a legacy civ (oil undefined), which sells nothing.
    const refined = stockWorld(10, 1);
    const legacy = stockWorld(undefined, 1);
    const g1 = stepGain(refined);
    const g2 = stepGain(legacy);
    expect(g1 - g2).toBeCloseTo(2.5 * OIL_REFINED_PRICE_GOLD, 9);
  });

  it('a second refinery adds nothing', () => {
    const one = stockWorld(10, 1);
    const two = stockWorld(10, 2);
    const noOilOne = stockWorld(undefined, 1);
    const noOilTwo = stockWorld(undefined, 2);
    const sold1 = stepGain(one) - stepGain(noOilOne);
    const sold2 = stepGain(two) - stepGain(noOilTwo);
    expect(sold1).toBeCloseTo(2.5 * OIL_REFINED_PRICE_GOLD, 9);
    expect(sold2).toBeCloseTo(2.5 * OIL_REFINED_PRICE_GOLD, 9); // not 2.5 x 1.2
    expect(oilOf(two.me)).toBeCloseTo(oilOf(one.me), 9);
    expect(computeEconomyBreakdown(two.w, two.me).oilSalesGoldPerTick).toBe(
      computeEconomyBreakdown(one.w, one.me).oilSalesGoldPerTick
    );
  });

  it('a half-built refinery gives no premium; finishing it does', () => {
    const half = stockWorld(10, 1);
    half.sites[0].buildProgress = 40;
    const none = stockWorld(undefined, 1);
    none.sites[0].buildProgress = 40;
    expect(computeEconomyBreakdown(half.w, half.me).oilRefined).toBe(false);
    const gap = stepGain(half) - stepGain(none);
    expect(gap).toBeCloseTo(2.5 * OIL_PRICE_GOLD, 9);
    half.sites[0].buildProgress = 100;
    expect(computeEconomyBreakdown(half.w, half.me).oilRefined).toBe(true);
  });

  it('demolishing the only refinery drops the price back to 0.3 the next tick', () => {
    const a = stockWorld(40, 1);
    const b = stockWorld(undefined, 1);
    // Tick 1: refined.
    const tonsFirst = oilSale(40, true).tons;
    const first = stepGain(a) - stepGain(b);
    expect(first).toBeCloseTo(tonsFirst * OIL_REFINED_PRICE_GOLD, 9);
    // The refinery goes in both worlds, so the rest of the income stays equal.
    for (const world of [a, b]) {
      const t = world.sites[0];
      t.structure = 'none';
      t.buildProgress = 100;
      t.hp = 0;
    }
    expect(computeEconomyBreakdown(a.w, a.me).oilRefined).toBe(false);
    const stock = oilOf(a.me);
    const second = stepGain(a) - stepGain(b);
    expect(second).toBeCloseTo(oilSale(stock, false).gold, 9);
    expect(second / oilSale(stock, false).tons).toBeCloseTo(OIL_PRICE_GOLD, 9);
  });

  it('the preview shows the refined sale and oilRefined true, and changes nothing', () => {
    const refined = stockWorld(10, 1);
    const crude = stockWorld(10, 0);
    const p = computeEconomyBreakdown(refined.w, refined.me);
    const p2 = computeEconomyBreakdown(refined.w, refined.me);
    const c = computeEconomyBreakdown(crude.w, crude.me);
    expect(p.oilRefined).toBe(true);
    expect(c.oilRefined).toBe(false);
    expect(p.oilSalesGoldPerTick).toBe(round1(oilSale(10, true).gold));
    expect(c.oilSalesGoldPerTick).toBe(round1(oilSale(10, false).gold));
    expect(p.oilSalesGoldPerTick).toBeGreaterThan(c.oilSalesGoldPerTick);
    expect(p2.oilSalesGoldPerTick).toBe(p.oilSalesGoldPerTick);
    expect(oilOf(refined.me)).toBe(10);
  });

  it('a derrick and a refinery together: the pumped load sells at the refined price', () => {
    const { w, me } = arena();
    Object.assign(w.tiles[44][44], { resourceNode: 'oil', resourceAmount: 150 });
    expect(w.applyToolToTiles('civ_oil_derrick', [{ x: 44, y: 44 }]).appliedCount).toBe(1);
    w.tiles[44][44].buildProgress = 100;
    refinery(w, 40, 40);
    const stock = LOAD; // empty stock plus this tick's pumping
    expect(computeEconomyBreakdown(w, me).oilSalesGoldPerTick).toBe(round1(oilSale(stock, true).gold));
    stepCivilizationsTick(w);
    expect(oilOf(me)).toBeCloseTo(stock - oilSale(stock, true).tons, 9);
  });

  it('a refinery with no oil changes nothing: no stock, no sale, no oil appears', () => {
    const withRefinery = stockWorld(0, 1);
    const without = stockWorld(0, 0);
    const p = computeEconomyBreakdown(withRefinery.w, withRefinery.me);
    expect(p.oilSalesGoldPerTick).toBe(0);
    expect(p.oilPerTick).toBe(0);
    for (let i = 0; i < 3; i++) {
      stepCivilizationsTick(withRefinery.w);
      stepCivilizationsTick(without.w);
    }
    expect(oilOf(withRefinery.me)).toBe(0);
    expect(oilOf(without.me)).toBe(0);
  });
});

describe('who sees and builds a refinery', () => {
  it('a legacy civ (oil undefined) has no Refinery button and sells no oil even with one standing', () => {
    expect(isOilToolVisible({ oil: undefined })).toBe(false);
    expect(isOilToolVisible({ oil: 0 })).toBe(true);
    // The button is in the toolbar markup and the HUD hides it exactly as it hides the Derrick one.
    expect(indexHtml).toMatch(/data-tool="civ_refinery"/);
    expect(hudSrc).toMatch(/getBuildToolbarBtn\('civ_refinery'\)[\s\S]{0,120}isOilToolVisible\(chosen\)/);
    expect(hudSrc).toMatch(/'civ_oil_derrick', 'civ_refinery'\]/); // era-lock styling, like the derrick
    const legacy = stockWorld(undefined, 1);
    const p = computeEconomyBreakdown(legacy.w, legacy.me);
    expect(p.oilRefined).toBe(false);
    expect(p.oilSalesGoldPerTick).toBe(0);
    stepCivilizationsTick(legacy.w);
    expect(legacy.me.oil).toBeUndefined();
  });

  it('AI civs never build a refinery: no AI list holds it, and a rival in Age III with plenty builds none', () => {
    expect(civAiSrc).not.toMatch(/civ_refinery/);
    // The only mentions in the AI file are the census (finished refineries) and the sale price.
    const mentions = (civAiSrc as string).split('\n').filter((l) => /'refinery'|refineries/.test(l));
    expect(mentions.length).toBeGreaterThan(0);
    for (const l of mentions) expect(l).not.toMatch(/push\(|ToolId|placeAiStructure|wishlist/i);

    const w = cachedWorldFromKey(`lp:${SEED}:r=true`, () => new WorldState('living_pantheon', SEED, false, { rivals: true }));
    const rivals = w.civs.filter((c) => c.id !== w.chosenCivId);
    expect(rivals.length).toBeGreaterThan(0);
    for (const c of rivals) {
      c.era = 3;
      c.gold = 5000;
      c.wood = 5000;
      c.stone = 5000;
    }
    for (let i = 0; i < 12; i++) stepCivilizationsTick(w);
    let found = 0;
    for (const row of w.tiles) for (const t of row) if (t.structure === 'refinery') found++;
    expect(found).toBe(0);
  });

  it('a living computer civ holding a refinery refines and sells oil, while a legacy save without oil stock does not', () => {
    const { w } = arena(3, true);
    const rival = w.civs.find((c) => c.id !== w.chosenCivId);
    expect(rival).toBeDefined();
    if (!rival) return;
    rival.oil = 25;
    const t = w.tiles[40][40];
    Object.assign(t, { structure: 'refinery', buildProgress: 100, ownerCivId: rival.id, hp: 220, maxHp: 220 });
    const p = computeEconomyBreakdown(w, rival);
    expect(p.oilRefined).toBe(true);
    expect(p.oilSalesGoldPerTick).toBeGreaterThan(0);
    stepCivilizationsTick(w);
    expect(rival.oil).toBeLessThan(25);

    rival.isAlive = false;
    const deadP = computeEconomyBreakdown(w, rival);
    expect(deadP.oilRefined).toBe(false);
    expect(deadP.oilSalesGoldPerTick).toBe(0);
  });
});

describe('the refinery never erases a deposit', () => {
  const FIELD_TONS = 500;

  /** Lay a deposit on the bare arena tile at (x, y). */
  function deposit(w: WorldState, x: number, y: number, node: 'oil' | 'coal'): Tile {
    const t = w.tiles[y][x];
    t.resourceNode = node;
    t.resourceAmount = FIELD_TONS;
    return t;
  }

  it('is refused on an oil field: the message names what to do, the field stays and nothing is spent', () => {
    const { w, me } = arena();
    const f = deposit(w, 40, 40, 'oil');
    const before = { gold: me.gold, wood: me.wood, stone: me.stone };
    const out = w.applyToolToTiles('civ_refinery', [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toBe(REFINERY_ON_OIL_FIELD_MESSAGE);
    expect(out.reason).toContain('beside it');
    expect(f.structure).toBe('none');
    expect(f.resourceNode).toBe('oil');
    expect(f.resourceAmount).toBe(FIELD_TONS);
    expect({ gold: me.gold, wood: me.wood, stone: me.stone }).toEqual(before);
    // The preview says the same, so the player is told before clicking
    const preview = w.previewToolDetails('civ_refinery', [{ x: 40, y: 40 }]);
    expect(preview.validTiles).toBe(0);
    expect(preview.label).toBe(REFINERY_ON_OIL_FIELD_MESSAGE);
  });

  it('is refused on a coal seam, with the seam left as it was', () => {
    const { w, me } = arena();
    const seam = deposit(w, 40, 40, 'coal');
    const before = { gold: me.gold, wood: me.wood, stone: me.stone };
    const out = w.applyToolToTiles('civ_refinery', [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toBe(REFINERY_ON_COAL_SEAM_MESSAGE);
    expect(seam.structure).toBe('none');
    expect(seam.resourceNode).toBe('coal');
    expect(seam.resourceAmount).toBe(FIELD_TONS);
    expect({ gold: me.gold, wood: me.wood, stone: me.stone }).toEqual(before);
  });

  it('a drag over a field builds nothing at all, not even on the bare tiles of the drag', () => {
    const { w } = arena();
    const f = deposit(w, 40, 40, 'oil');
    const out = w.applyToolToTiles('civ_refinery', [{ x: 41, y: 40 }, { x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toBe(REFINERY_ON_OIL_FIELD_MESSAGE);
    expect(w.tiles[40][41].structure).toBe('none');
    expect(f.resourceNode).toBe('oil');
  });

  it('still builds on bare ground beside the field in Age III, and the field stays', () => {
    const { w } = arena();
    const f = deposit(w, 40, 40, 'oil');
    const t = refinery(w, 41, 40);
    expect(t.resourceNode).toBe('none');
    expect(f.structure).toBe('none');
    expect(f.resourceNode).toBe('oil');
    expect(f.resourceAmount).toBe(FIELD_TONS);
    // the field can still be pumped afterwards
    expect(w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  });
});
