/**
 * [feat-resource-deposits-oil] The Oil Derrick pumps, and oil sells for gold. Every macro tick the derrick adds its load to
 * the civ's oil stockpile and takes the same tons out of its field; then a quarter of the stock (all of it once nearly
 * gone) is sold at a fixed price and the gold goes in with the rest of the income. Nothing needs oil to keep working.
 *
 * Small hand-made arenas on a `living_pantheon` world with no rivals. The gold a sale pays is read as the difference
 * between two identical worlds (same seed, same buildings), one a legacy city that sells nothing: everything else in the
 * income step is the same in both, so what is left is the oil. A world step costs ~150 ms, so the runs are short.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, createEmptyCounts, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  OIL_DERRICK_DRAIN_PER_TICK,
  OIL_DERRICK_YIELD_PER_TICK,
  OIL_PRICE_GOLD,
  OIL_REFINED_PRICE_GOLD,
  OIL_SALE_FRACTION,
  oilPriceGold,
  oilSale,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const LOAD = OIL_DERRICK_YIELD_PER_TICK;

/** A flat, empty, owned arena for the player, with a finished town hall in the middle so the income step runs. */
function arena(rivals = false): { w: WorldState; me: Civilization } {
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
  me.oil = 0;
  return { w, me };
}

/** The player's arena with one finished Oil Derrick on a field of `fieldTons` and `oil` tons held (undefined = legacy). */
function pumperWorld(oil: number | undefined, fieldTons = 150): { w: WorldState; me: Civilization; field: Tile } {
  const { w, me } = arena();
  Object.assign(w.tiles[40][40], { terrain: 'grass', elevation: 1, resourceNode: 'oil', resourceAmount: fieldTons });
  expect(w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  const field = w.tiles[40][40];
  field.buildProgress = 100;
  me.oil = oil;
  return { w, me, field };
}

const oilOf = (me: Civilization): number => me.oil ?? Number.NaN;
const round1 = (v: number): number => Math.round(v * 10) / 10;

describe('oilSale: the rule for what sells', () => {
  it('oilSale sells a quarter of the stock, all of a tiny stock, never more than is held, nothing for 0 or NaN', () => {
    expect(OIL_SALE_FRACTION).toBe(0.25);
    expect(OIL_PRICE_GOLD).toBe(0.3);
    expect(OIL_REFINED_PRICE_GOLD).toBe(0.6);
    expect(oilPriceGold(false)).toBe(0.3);
    expect(oilPriceGold(true)).toBe(0.6);

    expect(oilSale(10, false).tons).toBe(2.5);
    expect(oilSale(10, false).gold).toBe(2.5 * 0.3);
    expect(oilSale(10, true).tons).toBe(2.5);
    expect(oilSale(10, true).gold).toBe(2.5 * 0.6);

    // Under 0.05 tons the whole stock goes, so the stockpile ends at exactly 0 instead of shrinking by a quarter forever.
    for (const tiny of [0.049999, 0.04, 0.01, 1e-9]) {
      const sold = oilSale(tiny, false);
      expect(sold.tons).toBe(tiny);
      expect(sold.gold).toBeCloseTo(tiny * OIL_PRICE_GOLD, 12);
    }
    // At 0.05 the quarter rule still applies; it is only "under" that sells everything.
    expect(oilSale(0.05, false).tons).toBeCloseTo(0.05 * OIL_SALE_FRACTION, 12);

    for (const none of [0, -0, -3, -0.001, Number.NaN]) {
      expect(oilSale(none, false)).toEqual({ tons: 0, gold: 0 });
      expect(oilSale(none, true)).toEqual({ tons: 0, gold: 0 });
    }

    for (const refined of [false, true]) {
      for (const stock of [0.0001, 0.049, 0.05, 0.3, 1, 3, 12, 50, 1234.5, 1e6]) {
        const sold = oilSale(stock, refined);
        expect(sold.tons).toBeGreaterThan(0);
        expect(sold.tons).toBeLessThanOrEqual(stock);
        expect(sold.gold).toBeCloseTo(sold.tons * oilPriceGold(refined), 12);
      }
    }

    // Selling again and again empties the stockpile to exactly 0 in a finite number of ticks.
    let stock = 5;
    let ticks = 0;
    while (stock > 0 && ticks < 200) {
      stock -= oilSale(stock, false).tons;
      ticks++;
    }
    expect(stock).toBe(0);
    expect(ticks).toBeLessThan(40);
  });
});

describe('one income step with an Oil Derrick and 10 tons in the stockpile', () => {
  let paid: ReturnType<typeof pumperWorld>;
  let legacy: ReturnType<typeof pumperWorld>;
  let fieldBefore = 0;
  let paidGoldBefore = 0;
  let legacyGoldBefore = 0;
  let preview: ReturnType<typeof computeEconomyBreakdown>;
  let previewAgain: ReturnType<typeof computeEconomyBreakdown>;
  let viaCensus: ReturnType<typeof computeEconomyBreakdown>;
  let legacyPreview: ReturnType<typeof computeEconomyBreakdown>;
  let stockAfterReads = Number.NaN;
  let fieldAfterReads = Number.NaN;

  beforeAll(() => {
    paid = pumperWorld(10);
    legacy = pumperWorld(undefined); // the same city from before oil existed: it sells nothing
    fieldBefore = paid.field.resourceAmount;
    paidGoldBefore = paid.me.gold;
    legacyGoldBefore = legacy.me.gold;

    // The HUD rate preview, asked several ways, and the city evaluation twice, before anything has happened.
    preview = computeEconomyBreakdown(paid.w, paid.me);
    previewAgain = computeEconomyBreakdown(paid.w, paid.me);
    const stat = createEmptyCounts();
    stat.oilFields.push(paid.field);
    viaCensus = computeEconomyBreakdown(paid.w, paid.me, undefined, { stat, wonderPresent: false });
    legacyPreview = computeEconomyBreakdown(legacy.w, legacy.me);
    evaluateCitySystems(paid.w);
    evaluateCitySystems(paid.w);
    stockAfterReads = oilOf(paid.me);
    fieldAfterReads = paid.field.resourceAmount;

    paid.w.stepWorldTick();
    legacy.w.stepWorldTick();
  });

  it('the rate preview and the city evaluation never pump: only the income step does', () => {
    expect(stockAfterReads).toBe(10);
    expect(fieldAfterReads).toBe(fieldBefore);
    expect(paid.field.resourceNode).toBe('oil');
    expect(preview.oilPerTick).toBe(round1(LOAD));
    expect(previewAgain.oilPerTick).toBe(preview.oilPerTick);
    expect(previewAgain.oilSalesGoldPerTick).toBe(preview.oilSalesGoldPerTick);
    expect(viaCensus.oilSalesGoldPerTick).toBe(preview.oilSalesGoldPerTick);
  });

  it('one macro tick adds 3 tons and takes 3 tons out of the field, then sells a quarter of the new stock', () => {
    expect(OIL_DERRICK_YIELD_PER_TICK).toBe(3);
    expect(OIL_DERRICK_DRAIN_PER_TICK).toBe(3);
    const newStock = 10 + LOAD; // this tick's pumping is in the stock before anything sells
    const sale = oilSale(newStock, false);
    expect(sale.tons).toBeCloseTo(newStock * OIL_SALE_FRACTION, 12);
    expect(oilOf(paid.me)).toBeCloseTo(newStock - sale.tons, 9);
    expect(fieldBefore - paid.field.resourceAmount).toBeCloseTo(LOAD, 9);
    // Gold rose by tons x price on top of what the identical legacy city earned.
    const extraGold = paid.me.gold - paidGoldBefore - (legacy.me.gold - legacyGoldBefore);
    expect(extraGold).toBeCloseTo(sale.tons * OIL_PRICE_GOLD, 9);
    expect(extraGold).toBeGreaterThan(0);
  });

  it('the HUD preview matches the real sale and changes nothing', () => {
    // No gas plants in this world, so nothing else touches the oil.
    const sale = oilSale(10 + LOAD, false);
    expect(preview.oilSalesGoldPerTick).toBe(round1(sale.gold));
    expect(preview.oilSalesGoldPerTick).toBeGreaterThan(0);
    const extraGold = paid.me.gold - paidGoldBefore - (legacy.me.gold - legacyGoldBefore);
    expect(round1(extraGold)).toBe(preview.oilSalesGoldPerTick);
    expect(10 + LOAD - oilOf(paid.me)).toBeCloseTo(sale.tons, 9);
  });

  it('a legacy civ (oil undefined) pumps and sells nothing', () => {
    expect(legacyPreview.oilSalesGoldPerTick).toBe(0);
    expect(legacyPreview.oilPerTick).toBe(0);
    expect(legacy.me.oil).toBeUndefined(); // still no stockpile: not 0, not NaN
    expect(legacy.field.resourceNode).toBe('oil'); // and the derrick did not touch its field
    expect(legacy.field.resourceAmount).toBe(fieldBefore);
    const paidGain = paid.me.gold - paidGoldBefore;
    const legacyGain = legacy.me.gold - legacyGoldBefore;
    expect(legacyGain).toBeGreaterThan(0);
    expect(paidGain - legacyGain).toBeCloseTo(oilSale(10 + LOAD, false).gold, 9);
  });
});

describe('a derrick at work over several ticks', () => {
  it('a steady derrick settles near four ticks of output (about 12 tons) and pays about 0.9 gold a tick', () => {
    const paid = pumperWorld(0, 299);
    const control = pumperWorld(undefined, 299); // only its first ticks are needed, to read the sale as a gold difference
    let held = 0;
    let workedOn = 0;
    for (let i = 0; i < 10; i++) {
      workedOn = held + LOAD;
      const sale = oilSale(workedOn, false);
      held = workedOn - sale.tons;
      const goldBefore = paid.me.gold;
      const controlBefore = control.me.gold;
      stepCivilizationsTick(paid.w);
      expect(oilOf(paid.me), `tick ${i + 1} stock`).toBeCloseTo(held, 9);
      expect(sale.tons, `tick ${i + 1} sells oil`).toBeGreaterThan(0);
      if (i < 3) {
        stepCivilizationsTick(control.w);
        const extra = paid.me.gold - goldBefore - (control.me.gold - controlBefore);
        expect(extra, `tick ${i + 1} pays gold`).toBeCloseTo(sale.tons * OIL_PRICE_GOLD, 9);
        expect(extra).toBeGreaterThan(0);
      }
    }
    // It climbs toward four loads (about 12 tons) without ever passing them, and sells about one load a tick.
    expect(workedOn).toBeGreaterThan(3.7 * LOAD);
    expect(workedOn).toBeLessThanOrEqual(12);
    const steadyGold = oilSale(workedOn, false).gold;
    expect(steadyGold).toBeGreaterThan(0.8);
    expect(steadyGold).toBeLessThanOrEqual(0.9 + 1e-9);
    expect(LOAD * OIL_PRICE_GOLD).toBeLessThan(1);
    expect(paid.field.resourceAmount).toBeCloseTo(299 - 10 * LOAD, 6);
  });

  it('a field pumped dry pays exactly what was left, empties the node, and the derrick idles without error', () => {
    const { w, me, field } = pumperWorld(0, 4);
    stepCivilizationsTick(w); // pumps 3, 1 ton left
    expect(field.resourceNode).toBe('oil');
    expect(field.resourceAmount).toBeCloseTo(1, 9);
    expect(oilOf(me)).toBeCloseTo(3 * 0.75, 9);
    const before = oilOf(me);
    stepCivilizationsTick(w); // pumps the last ton
    expect(field.resourceAmount).toBe(0);
    expect(field.resourceNode).toBe('none');
    expect(field.structure).toBe('oil_derrick'); // the derrick stays and idles
    expect(oilOf(me)).toBeCloseTo((before + 1) * 0.75, 9);
    // From here it pumps nothing: the leftover stock sells down to exactly zero.
    const stocks: number[] = [];
    for (let i = 0; i < 40; i++) {
      expect(() => stepCivilizationsTick(w)).not.toThrow();
      stocks.push(oilOf(me));
    }
    expect(stocks[stocks.length - 1]).toBe(0);
    for (const s of stocks) expect(s).toBeGreaterThanOrEqual(0);
    expect(field.resourceNode).toBe('none');
    expect(field.resourceAmount).toBe(0);
    // The total pumped is exactly the 4 tons the field held.
    expect(me.oil).toBe(0);
  });

  it('a field erased under a standing derrick pays nothing', () => {
    const paid = pumperWorld(0, 150);
    const control = pumperWorld(undefined, 150);
    paid.field.resourceNode = 'none'; // terraformed or built over since the derrick was placed
    paid.field.resourceAmount = 0;
    control.field.resourceNode = 'none';
    control.field.resourceAmount = 0;
    const goldBefore = paid.me.gold;
    const controlBefore = control.me.gold;
    stepCivilizationsTick(paid.w);
    stepCivilizationsTick(control.w);
    expect(oilOf(paid.me)).toBe(0);
    expect(paid.me.gold - goldBefore).toBeCloseTo(control.me.gold - controlBefore, 9);
    expect(computeEconomyBreakdown(paid.w, paid.me).oilPerTick).toBe(0);
  });
});

describe('who pumps and sells oil', () => {
  it('a new game starts with oil 0, and nobody has any a tick later', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    expect(w.civs.length).toBeGreaterThan(1);
    for (const civ of w.civs) expect(civ.oil).toBe(0);
    expect(computeEconomyBreakdown(w, w.getChosenCiv()).oilSalesGoldPerTick).toBe(0);
    w.stepWorldTick();
    for (const civ of w.civs) expect(civ.oil).toBe(0);
  });

  it('a computer civ holding a derrick on a field pumps and sells nothing, and the field is untouched', () => {
    const { w } = arena(true);
    const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
    civ.era = 2;
    civ.population = 20;
    civ.capital = { x: HALL, y: HALL };
    civ.cities = [{ x: HALL, y: HALL }];
    civ.oil = 0;
    for (let y = A0; y < A1; y++) for (let x = A0; x < A1; x++) w.tiles[y][x].ownerCivId = civ.id;
    const hall = w.tiles[HALL][HALL];
    hall.structure = 'town_hall';
    hall.hp = hall.maxHp = 500;
    const f = w.tiles[40][40];
    Object.assign(f, {
      structure: 'oil_derrick',
      resourceNode: 'oil',
      resourceAmount: 150,
      buildProgress: 100,
      hp: 150,
      maxHp: 150,
      ownerCivId: civ.id,
    });
    expect(computeEconomyBreakdown(w, civ).oilPerTick).toBe(OIL_DERRICK_YIELD_PER_TICK);
    expect(computeEconomyBreakdown(w, civ).oilSalesGoldPerTick).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) w.stepWorldTick();
    expect(f.structure).toBe('oil_derrick');
    expect(f.resourceNode).toBe('oil');
    expect(f.resourceAmount).toBeLessThan(150);
    expect(civ.oil).toBeGreaterThan(0);
    // The player's own stock is not fed by a derrick owned by a rival.
    expect(oilOf(w.getChosenCiv())).toBe(0);

    // Dead rivals stop pumping immediately.
    civ.isAlive = false;
    expect(computeEconomyBreakdown(w, civ).oilPerTick).toBe(0);
  });
});
