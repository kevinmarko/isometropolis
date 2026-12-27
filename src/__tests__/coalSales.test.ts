/**
 * Coal sells for gold: every macro tick, after the Coal Mines have added their load to the stockpile, a quarter of the
 * stock (all of it once it is nearly gone) is sold at a fixed price and the gold goes in with the rest of the income.
 * Power plants are never fuelled, so a civ with no coal keeps its full output.
 *
 * Small hand-made arenas on a `living_pantheon` world with no rivals. The gold a sale pays is read as the difference
 * between two identical worlds (same seed, same buildings), one a legacy city that sells nothing: everything else in the
 * income step is the same in both, so what is left is the coal. A world step costs ~150 ms, so the runs are short.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, createEmptyCounts, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  COAL_MINE_YIELD_PER_TICK,
  COAL_PRICE_GOLD,
  COAL_SALE_FRACTION,
  coalSale,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { powerPlantCapacityMw } from '../sim/gridCrises.ts';
import type { Civilization, StructureType, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const LOAD = COAL_MINE_YIELD_PER_TICK;

/** A flat, empty, owned arena for the player, with a finished town hall in the middle so the income step runs. */
function arena(): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey(`lp:${SEED}:r=false`, () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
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
  me.coal = 0;
  return { w, me };
}

/** The player's arena with one finished Coal Mine on a seam of `seamTons` and `coal` tons held (undefined = legacy). */
function minerWorld(coal: number | undefined, seamTons = 150): { w: WorldState; me: Civilization; seam: Tile } {
  const { w, me } = arena();
  Object.assign(w.tiles[40][40], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: seamTons });
  expect(w.applyToolToTiles('civ_coal_mine', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  const seam = w.tiles[40][40];
  seam.buildProgress = 100;
  me.coal = coal;
  return { w, me, seam };
}

const coalOf = (me: Civilization): number => me.coal ?? Number.NaN;
const round1 = (v: number): number => Math.round(v * 10) / 10;

describe('coalSale: the rule for what sells', () => {
  it('coalSale sells a quarter of the stock, all of a tiny stock, and never more than is held', () => {
    expect(COAL_SALE_FRACTION).toBe(0.25);

    const quarter = coalSale(100);
    expect(quarter.tons).toBe(25);
    expect(quarter.gold).toBeCloseTo(25 * COAL_PRICE_GOLD, 12);

    // Under 0.05 tons the whole stock goes, so the stockpile ends at exactly 0 instead of shrinking by a quarter forever.
    for (const tiny of [0.049999, 0.04, 0.01, 1e-9]) {
      const sold = coalSale(tiny);
      expect(sold.tons).toBe(tiny);
      expect(sold.gold).toBeCloseTo(tiny * COAL_PRICE_GOLD, 12);
    }
    // At 0.05 the quarter rule still applies; it is only "under" that sells everything.
    expect(coalSale(0.05).tons).toBeCloseTo(0.05 * COAL_SALE_FRACTION, 12);

    // Nothing to sell: nothing sold, and never a negative sale.
    for (const none of [0, -0, -3, -0.001, Number.NaN]) {
      expect(coalSale(none)).toEqual({ tons: 0, gold: 0 });
    }

    // Never more than is held, never negative, and gold is tons times the price.
    for (const stock of [0.0001, 0.049, 0.05, 0.3, 1, 2.4, 9.6, 12.4, 50, 1234.5, 1e6]) {
      const sold = coalSale(stock);
      expect(sold.tons).toBeGreaterThan(0);
      expect(sold.tons).toBeLessThanOrEqual(stock);
      expect(stock - sold.tons).toBeGreaterThanOrEqual(0);
      expect(sold.gold).toBeCloseTo(sold.tons * COAL_PRICE_GOLD, 12);
    }

    // Selling again and again empties the stockpile to exactly 0 in a finite number of ticks.
    let stock = 5;
    let ticks = 0;
    while (stock > 0 && ticks < 200) {
      stock -= coalSale(stock).tons;
      ticks++;
    }
    expect(stock).toBe(0);
    expect(ticks).toBeLessThan(40);
  });

  it('a steady Coal Mine earns under 1 gold a tick, and the price is at most half a gold a ton', () => {
    // A steady Coal Mine sells exactly what it digs, so its gold per tick is its load times the price. The load is 2.4
    // tons: 0.4 gold a ton is 0.96 gold a tick, under one, which is small next to the ~25 gold a tick of a starting city.
    // `loadAtOneGoldATon` is what that same load would pay at a price of 1 gold a ton, so "at most half of it" is
    // "a price of at most 0.5 gold a ton".
    const loadAtOneGoldATon = LOAD;
    const coalMineGoldPerTick = LOAD * COAL_PRICE_GOLD;
    expect(COAL_PRICE_GOLD).toBeGreaterThan(0);
    expect(coalMineGoldPerTick).toBeGreaterThan(0);
    expect(coalMineGoldPerTick).toBeLessThan(1);
    expect(coalMineGoldPerTick).toBeLessThanOrEqual(0.5 * loadAtOneGoldATon);

    // The steady state of the sale rule (run on the bare function): the stock it works on is four loads, a quarter of
    // that (one load) sells, which is exactly what the mine digs, and three loads are left on hand after the sale.
    let held = 0;
    let soldLast = coalSale(0);
    let workedOn = 0;
    for (let i = 0; i < 300; i++) {
      workedOn = held + LOAD;
      soldLast = coalSale(workedOn);
      held = workedOn - soldLast.tons;
    }
    expect(workedOn).toBeCloseTo(4 * LOAD, 9);
    expect(held).toBeCloseTo(3 * LOAD, 9);
    expect(soldLast.tons).toBeCloseTo(LOAD, 9);
    expect(soldLast.gold).toBeCloseTo(coalMineGoldPerTick, 9);
  });
});

describe('one income step with a Coal Mine and 10 tons in the stockpile', () => {
  let paid: ReturnType<typeof minerWorld>;
  let legacy: ReturnType<typeof minerWorld>;
  let seamBefore = 0;
  let paidGoldBefore = 0;
  let legacyGoldBefore = 0;
  let preview: ReturnType<typeof computeEconomyBreakdown>;
  let previewAgain: ReturnType<typeof computeEconomyBreakdown>;
  let viaCensus: ReturnType<typeof computeEconomyBreakdown>;
  let legacyPreview: ReturnType<typeof computeEconomyBreakdown>;
  let stockAfterPreviews = Number.NaN;
  let seamAfterPreviews = Number.NaN;

  beforeAll(() => {
    paid = minerWorld(10);
    legacy = minerWorld(undefined); // the same city from before coal existed: it sells nothing
    seamBefore = paid.seam.resourceAmount;
    paidGoldBefore = paid.me.gold;
    legacyGoldBefore = legacy.me.gold;

    // The HUD rate preview, asked several ways, before anything has happened.
    preview = computeEconomyBreakdown(paid.w, paid.me);
    previewAgain = computeEconomyBreakdown(paid.w, paid.me);
    const stat = createEmptyCounts();
    stat.coalSeams.push(paid.seam);
    viaCensus = computeEconomyBreakdown(paid.w, paid.me, undefined, { stat, wonderPresent: false });
    legacyPreview = computeEconomyBreakdown(legacy.w, legacy.me);
    stockAfterPreviews = coalOf(paid.me);
    seamAfterPreviews = paid.seam.resourceAmount;

    paid.w.stepWorldTick();
    legacy.w.stepWorldTick();
  });

  it("each tick the mine's coal is added, then a quarter of the stock sells for gold", () => {
    const newStock = 10 + LOAD; // this tick's digging is in the stock before anything sells
    const sale = coalSale(newStock);
    expect(sale.tons).toBeCloseTo(newStock * COAL_SALE_FRACTION, 12);
    expect(coalOf(paid.me)).toBeCloseTo(newStock - sale.tons, 9);
    // Gold rose by tons x price on top of what the identical legacy city earned.
    const extraGold = paid.me.gold - paidGoldBefore - (legacy.me.gold - legacyGoldBefore);
    expect(extraGold).toBeCloseTo(sale.tons * COAL_PRICE_GOLD, 9);
    expect(extraGold).toBeGreaterThan(0);
    expect(seamBefore - paid.seam.resourceAmount).toBeCloseTo(LOAD, 9);
  });

  it('the HUD preview matches the real sale and does not change the stock', () => {
    // Nothing moved while the rates were being looked at.
    expect(stockAfterPreviews).toBe(10);
    expect(seamAfterPreviews).toBe(seamBefore);
    expect(preview.coalPerTick).toBeCloseTo(LOAD, 9);
    expect(previewAgain.coalSalesGoldPerTick).toBe(preview.coalSalesGoldPerTick);
    expect(viaCensus.coalSalesGoldPerTick).toBe(preview.coalSalesGoldPerTick);

    // It shows one decimal of exactly the sale the tick then makes.
    const sale = coalSale(10 + LOAD);
    expect(preview.coalSalesGoldPerTick).toBe(round1(sale.gold));
    expect(preview.coalSalesGoldPerTick).toBeGreaterThan(0);
    const extraGold = paid.me.gold - paidGoldBefore - (legacy.me.gold - legacyGoldBefore);
    expect(round1(extraGold)).toBe(preview.coalSalesGoldPerTick);
    expect(10 + LOAD - coalOf(paid.me)).toBeCloseTo(sale.tons, 9);
  });

  it('a legacy civ (coal undefined) sells nothing and earns nothing from coal', () => {
    expect(legacyPreview.coalSalesGoldPerTick).toBe(0);
    expect(legacyPreview.coalPerTick).toBe(0);
    expect(legacy.me.coal).toBeUndefined(); // still no stockpile: not 0, not NaN
    expect(legacy.seam.resourceNode).toBe('coal'); // and the mine did not touch its seam
    expect(legacy.seam.resourceAmount).toBe(seamBefore);
    // Its gold is the plain city income: the identical city that does sell coal earned exactly the sale on top of it.
    const paidGain = paid.me.gold - paidGoldBefore;
    const legacyGain = legacy.me.gold - legacyGoldBefore;
    expect(legacyGain).toBeGreaterThan(0);
    expect(paidGain - legacyGain).toBeCloseTo(coalSale(10 + LOAD).gold, 9);
  });
});

describe('a mine at work over several ticks', () => {
  it('a steady mine settles near four ticks of output and pays gold every tick', () => {
    const paid = minerWorld(0, 239);
    const control = minerWorld(undefined, 239); // only its first ticks are needed, to read the sale as a gold difference
    let held = 0;
    let workedOn = 0;
    for (let i = 0; i < 10; i++) {
      workedOn = held + LOAD;
      const sale = coalSale(workedOn);
      held = workedOn - sale.tons;
      const goldBefore = paid.me.gold;
      const controlBefore = control.me.gold;
      stepCivilizationsTick(paid.w);
      // Every tick: the stock is what the rule leaves after this tick's digging was added.
      expect(coalOf(paid.me), `tick ${i + 1} stock`).toBeCloseTo(held, 9);
      expect(sale.tons, `tick ${i + 1} sells coal`).toBeGreaterThan(0);
      if (i < 3) {
        stepCivilizationsTick(control.w);
        const extra = paid.me.gold - goldBefore - (control.me.gold - controlBefore);
        expect(extra, `tick ${i + 1} pays gold`).toBeCloseTo(sale.tons * COAL_PRICE_GOLD, 9);
        expect(extra).toBeGreaterThan(0);
      }
    }
    // It climbs toward four loads (what the sale works on) without ever passing them, and sells about one load a tick.
    expect(workedOn / LOAD).toBeGreaterThan(3.7);
    expect(workedOn / LOAD).toBeLessThanOrEqual(4);
    expect(coalSale(workedOn).tons / LOAD).toBeGreaterThan(0.9);
    expect(paid.seam.resourceAmount).toBeCloseTo(239 - 10 * LOAD, 6);
  });

  it('after the seam runs dry the leftover stock still sells, down to exactly zero', () => {
    const { w, me, seam } = minerWorld(0.12, 150);
    seam.resourceNode = 'none'; // dug out: the mine stands and idles
    seam.resourceAmount = 0;
    const stocks: number[] = [];
    for (let i = 0; i < 6; i++) {
      stepCivilizationsTick(w);
      stocks.push(coalOf(me));
    }
    // A quarter a tick while it is 0.05 tons or more, then the last of it in one go, and it stays at exactly 0.
    expect(stocks[0]).toBeCloseTo(0.12 * 0.75, 12);
    expect(stocks[3]).toBeCloseTo(0.12 * 0.75 ** 4, 12); // 0.038: a quarter sold again at 0.0506, now under the clear-out line
    expect(stocks[4]).toBe(0);
    for (const s of stocks.slice(4)) expect(s).toBe(0);
    for (const s of stocks) expect(s).toBeGreaterThanOrEqual(0);
    expect(seam.resourceNode).toBe('none');
  });
});

describe('who sells coal', () => {
  it('a new game starts with coal 0', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    expect(w.civs.length).toBeGreaterThan(1);
    for (const civ of w.civs) expect(civ.coal).toBe(0);
    expect(computeEconomyBreakdown(w, w.getChosenCiv()).coalSalesGoldPerTick).toBe(0);
    // A tick later nobody has coal: no mine yet, and AI civs never dig any.
    w.stepWorldTick();
    for (const civ of w.civs) expect(civ.coal).toBe(0);
  });
});

describe('power plants stay free', () => {
  /** A small Age II grid: a Coal Power Plant, one road spine, and a few apartments and factories on it. */
  function gridWorld(coal: number | undefined): { w: WorldState; me: Civilization } {
    const { w, me } = arena();
    me.era = 2;
    me.population = 56;
    me.residents = 56;
    me.housingCap = 120;
    me.food = 240;
    me.gold = 350;
    me.coal = coal;
    const put = (x: number, y: number, st: StructureType): void => {
      const t = w.tiles[y][x];
      t.ownerCivId = me.id;
      t.structure = st;
      t.structureEra = 2;
      t.level = 1;
      t.hp = t.maxHp = 100;
      t.buildProgress = 100;
      if (st === 'road') t.roadCondition = 100;
    };
    for (let x = 44; x <= 58; x++) if (x !== HALL) put(x, HALL, 'road');
    put(47, HALL - 1, 'power_plant');
    for (let x = 51; x <= 56; x++) put(x, HALL - 1, x % 2 === 0 ? 'factory' : 'apartment');
    return { w, me };
  }

  function powerOf(w: WorldState, me: Civilization) {
    const sys = evaluateCitySystems(w).get(me.id)!;
    const peak = me.utilityPeakReport!;
    return {
      poweredPct: sys.poweredPct,
      unpowered: sys.unpoweredBuildings,
      stageActive: sys.powerStageActive,
      gridStatus: peak.gridStatus,
      cap: peak.effectivePowerCap,
      load: peak.powerLoadPct,
      brownouts: peak.brownoutBuildingCount,
      industrialOutputMult: peak.industrialOutputMult,
    };
  }

  it('power plants stay free: a civ with coal 0 and a Coal Power Plant keeps full output and has no brownout', () => {
    const empty = gridWorld(0);
    const stocked = gridWorld(30);
    const legacy = gridWorld(undefined);

    const withNone = powerOf(empty.w, empty.me);
    // The plant really is carrying the grid: powered, a real capacity, no brownout.
    expect(withNone.stageActive).toBe(true);
    expect(withNone.cap).toBeGreaterThanOrEqual(powerPlantCapacityMw(2));
    expect(withNone.poweredPct).toBeGreaterThan(0);
    expect(withNone.brownouts).toBe(0);
    expect(withNone.gridStatus).toBe('nominal');
    expect(withNone.industrialOutputMult).toBe(1);

    // Whether the stockpile holds nothing, something, or the city is a legacy one, the power report is identical.
    expect(powerOf(stocked.w, stocked.me)).toEqual(withNone);
    expect(powerOf(legacy.w, legacy.me)).toEqual(withNone);

    // And it stays that way across macro ticks with no coal anywhere: the same as the legacy city that never had coal.
    empty.w.stepWorldTick();
    legacy.w.stepWorldTick();
    expect(empty.me.coal).toBe(0);
    const later = powerOf(empty.w, empty.me);
    expect(later.brownouts).toBe(0);
    expect(later.cap).toBe(withNone.cap);
    expect(later).toEqual(powerOf(legacy.w, legacy.me));
  });
});
