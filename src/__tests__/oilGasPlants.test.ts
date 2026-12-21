/**
 * [feat-resource-deposits-oil] Gas-fired power plants pay their fuel from the oil stock before gold. Oil can only lower a
 * plant's gold cost: it never removes MW, never adds a brownout, and a civ with no oil bills exactly as before. A legacy
 * city (oil undefined) and a computer civ are not touched at all.
 *
 * Small hand-made arena on the default world (as utilPower.test.ts). Gas plants are billed with `tickPowerSources`, the
 * same call `evaluateCitySystems` makes through `runUtilityHooks`.
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { GAS_FUEL_GOLD } from '../sim/utilities/power.ts';
import { OIL_PRICE_GOLD, OIL_REFINED_PRICE_GOLD } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { gasPlantsFueled, payGasFuel, powerSourceCapacityMw, tickPowerSources } from '../sim/utilities/power.ts';
import type { Civilization, StructureType, Tile, ToolId } from '../types.ts';

const FUEL_II = GAS_FUEL_GOLD[2]; // 0.6
const FUEL_III = GAS_FUEL_GOLD[3]; // 1.2
const MW_II = 360;

/** A flat, owned 30x30 arena at (30..59, 30..59), Age III, AI auto-build off. */
function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.waterPipe = false;
    }
  }
  return w;
}

const TOOL: Partial<Record<StructureType, ToolId>> = {
  gas_plant: 'civ_gas_plant',
  refinery: 'civ_refinery',
};

/** Place a finished structure with its decree (the tool pays for it, so set gold after). */
function place(w: WorldState, st: StructureType, x: number, y: number): Tile {
  const res = w.applyToolToTiles(TOOL[st]!, [{ x, y }]);
  expect(res.appliedCount, st).toBe(1);
  const t = w.tiles[y][x];
  for (let yy = y; yy < y + 3; yy++) for (let xx = x; xx < x + 3; xx++) {
    if (w.tiles[yy][xx].structure === st) w.tiles[yy][xx].buildProgress = 100;
  }
  return t;
}

/** `n` finished gas plants set straight onto spaced tiles (billing only reads structure and buildProgress). */
function gasTiles(w: WorldState, owner: Civilization, n: number): Tile[] {
  const out: Tile[] = [];
  for (let i = 0; i < n; i++) {
    const t = w.tiles[34 + i * 4][34];
    t.structure = 'gas_plant';
    t.buildProgress = 100;
    t.ownerCivId = owner.id;
    out.push(t);
  }
  return out;
}

/** Forget the last bill so the next `tickPowerSources` call at a new tick bills fresh. */
function resetBill(civ: Civilization): void {
  civ.powerBilledTick = undefined;
  civ.gasPlantsFueled = undefined;
  civ.gasOilBurnedTons = undefined;
}

/** MW the sources make before this tick's bill (what the tile loop tallies), by site order. */
function mwBefore(w: WorldState, civ: Civilization, sites: Tile[]): number {
  let mw = 0;
  let rank = 0;
  for (const t of sites) mw += powerSourceCapacityMw(w, civ, t, rank++);
  return mw;
}

describe('payGasFuel', () => {
  it('pays from oil first, then gold; null when both together fall short', () => {
    expect(payGasFuel(0.6, 10, 0, 0.3)).toEqual({ gold: 0.6, oilTons: 0 });
    expect(payGasFuel(0.6, 10, 5, 0.3)).toEqual({ gold: 0, oilTons: 2 });
    const part = payGasFuel(0.6, 10, 1, 0.3)!;
    expect(part.gold).toBeCloseTo(0.3, 9);
    expect(part.oilTons).toBe(1);
    expect(payGasFuel(0.6, 0.2, 1, 0.3)).toBeNull();
    expect(payGasFuel(1.2, 0, 2, 0.6)).toEqual({ gold: 0, oilTons: 2 });
  });

  it('oil alone can pay, and a zero or negative stock changes nothing', () => {
    expect(payGasFuel(0.6, 0, 2, 0.3)).toEqual({ gold: 0, oilTons: 2 });
    expect(payGasFuel(0.6, 5, -3, 0.3)).toEqual({ gold: 0.6, oilTons: 0 });
    expect(payGasFuel(0.6, 0.6, 0, 0.3)).toEqual({ gold: 0.6, oilTons: 0 });
    expect(payGasFuel(0.6, 0.59, 0, 0.3)).toBeNull();
  });
});

describe('gas plants burn oil before gold', () => {
  it('two Age II gas plants with 10 tons of oil burn 4 tons and no gold for fuel; a twin with no oil pays 1.2 gold', () => {
    const run = (oil: number) => {
      const w = arena();
      const civ = w.getChosenCiv();
      civ.era = 2;
      const sites = gasTiles(w, civ, 2);
      civ.gold = 100;
      civ.oil = oil;
      w.totalTicks = 5;
      const mw = mwBefore(w, civ, sites);
      tickPowerSources(w, civ, sites);
      return { civ, mw };
    };
    const withOil = run(10);
    const twin = run(0);
    expect(withOil.civ.gold).toBe(100);
    expect(withOil.civ.oil).toBeCloseTo(10 - 2 * (FUEL_II / OIL_PRICE_GOLD), 9); // 6
    expect(withOil.civ.gasOilBurnedTons).toBeCloseTo(4, 9);
    expect(withOil.civ.gasPlantsFueled).toBe(2);
    expect(twin.civ.gold).toBeCloseTo(100 - 2 * FUEL_II, 9);
    expect(twin.civ.oil).toBe(0);
    expect(twin.civ.gasOilBurnedTons).toBe(0);
    expect(twin.civ.gasPlantsFueled).toBe(2);
    expect(withOil.mw).toBe(2 * MW_II);
    expect(withOil.mw).toBe(twin.mw);
  });

  it('with no gold and 10 tons of oil both plants still run (today they sit cold)', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.era = 2;
    const sites = gasTiles(w, civ, 2);
    civ.gold = 0;
    civ.oil = 10;
    w.totalTicks = 5;
    expect(gasPlantsFueled(w, civ)).toBeGreaterThanOrEqual(2); // what the oil could pay, capped by the 2 plants that stand
    expect(mwBefore(w, civ, sites)).toBe(2 * MW_II);
    tickPowerSources(w, civ, sites);
    expect(civ.gasPlantsFueled).toBe(2);
    expect(civ.gold).toBe(0);
    expect(civ.oil).toBeCloseTo(6, 9);

    const cold = arena();
    const cc = cold.getChosenCiv();
    cc.era = 2;
    const coldSites = gasTiles(cold, cc, 2);
    cc.gold = 0;
    cc.oil = 0;
    cold.totalTicks = 5;
    expect(mwBefore(cold, cc, coldSites)).toBe(0);
  });

  it('with a finished refinery a ton covers 0.6 gold of fuel; a half-built one changes nothing', () => {
    const run = (refineryProgress: number | null) => {
      const w = arena();
      const civ = w.getChosenCiv();
      civ.gold = 5000;
      let r: Tile | null = null;
      if (refineryProgress !== null) {
        r = place(w, 'refinery', 50, 50);
        r.buildProgress = refineryProgress;
      }
      const plant = place(w, 'gas_plant', 40, 40);
      civ.gold = 100;
      civ.oil = 2;
      w.totalTicks = 7;
      resetBill(civ);
      evaluateCitySystems(w);
      return { civ, plant, r };
    };
    const refined = run(100);
    const crude = run(null);
    const half = run(50);
    // Age III fuel is 1.2: two tons at 0.6 pay all of it; at 0.3 they pay only 0.6 of it.
    expect(refined.civ.oil).toBe(0);
    expect(refined.civ.gasOilBurnedTons).toBeCloseTo(2, 9);
    expect(crude.civ.oil).toBe(0);
    expect(crude.civ.gasOilBurnedTons).toBeCloseTo(2, 9);
    const goldGap = crude.civ.gold - refined.civ.gold;
    // The refined world is richer by 0.6 gold (the crude one paid 0.6 of the bill in gold).
    expect(-goldGap).toBeCloseTo(FUEL_III - 2 * OIL_PRICE_GOLD - (FUEL_III - 2 * OIL_REFINED_PRICE_GOLD), 6);
    expect(half.civ.gold).toBeCloseTo(crude.civ.gold, 6);
    expect(refined.civ.gasPlantsFueled).toBe(1);
  });

  it('the refined price is lost the tick the refinery goes', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const r = place(w, 'refinery', 50, 50);
    place(w, 'gas_plant', 40, 40);
    civ.gold = 100;
    civ.oil = 1;
    w.totalTicks = 7;
    resetBill(civ);
    evaluateCitySystems(w);
    // One ton at 0.6 gold, rest 0.6 in gold.
    expect(civ.gold).toBeCloseTo(100 - (FUEL_III - OIL_REFINED_PRICE_GOLD), 6);
    expect(civ.oil).toBe(0);
    r.structure = 'none';
    civ.gold = 100;
    civ.oil = 1;
    w.totalTicks = 8;
    evaluateCitySystems(w);
    expect(civ.gold).toBeCloseTo(100 - (FUEL_III - OIL_PRICE_GOLD), 6);
  });

  it('billing twice in one tick, or after a save and load in the same tick, burns oil once', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.era = 2;
    place(w, 'gas_plant', 40, 40);
    civ.era = 2;
    civ.gold = 100;
    civ.oil = 10;
    w.totalTicks = 9;
    resetBill(civ);
    evaluateCitySystems(w);
    const goldAfter = civ.gold;
    const oilAfter = civ.oil!;
    expect(oilAfter).toBeCloseTo(10 - FUEL_II / OIL_PRICE_GOLD, 9);
    expect(goldAfter).toBe(100);
    evaluateCitySystems(w);
    evaluateCitySystems(w);
    expect(civ.oil).toBe(oilAfter);
    expect(civ.gold).toBe(goldAfter);

    const loaded = WorldState.deserialize(w.serialize());
    const lc = loaded.getChosenCiv();
    expect(lc.powerBilledTick).toBe(9);
    expect(lc.oil).toBe(oilAfter);
    loaded.totalTicks = 9;
    evaluateCitySystems(loaded);
    expect(lc.oil).toBe(oilAfter);
    expect(lc.gold).toBe(goldAfter);
    // The next tick burns again.
    loaded.totalTicks = 10;
    evaluateCitySystems(loaded);
    expect(lc.oil).toBeCloseTo(oilAfter - FUEL_II / OIL_PRICE_GOLD, 9);
  });
});

describe('oil is never worse than none', () => {
  it('fuels at least as many plants, never pays a plant more gold than its fuel, and equal counts cost no more gold', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.era = 2;
    const sites = gasTiles(w, civ, 4);
    let tick = 100;
    const bill = (gold: number, oil: number, n: number) => {
      const s = sites.slice(0, n);
      civ.gold = gold;
      civ.oil = oil;
      resetBill(civ);
      w.totalTicks = ++tick;
      const mw = mwBefore(w, civ, s);
      tickPowerSources(w, civ, s);
      return { gold: gold - civ.gold, fueled: civ.gasPlantsFueled!, mw, oilLeft: civ.oil! };
    };
    for (const gold of [0, 0.5, 1, 5]) {
      for (const oil of [0, 1, 10]) {
        for (let n = 1; n <= 4; n++) {
          const none = bill(gold, 0, n);
          const withOil = bill(gold, oil, n);
          const label = `gold ${gold} oil ${oil} plants ${n}`;
          expect(withOil.fueled, label).toBeGreaterThanOrEqual(none.fueled);
          expect(withOil.mw, label).toBeGreaterThanOrEqual(none.mw);
          // Oil only ever lowers a plant's gold cost.
          expect(withOil.gold, label).toBeLessThanOrEqual(withOil.fueled * FUEL_II + 1e-9);
          // Fuelling the same plants never costs more gold.
          if (withOil.fueled === none.fueled) expect(withOil.gold, label).toBeLessThanOrEqual(none.gold + 1e-9);
          // Oil + gold paid equals the fuel of the plants that ran.
          const oilValue = (oil - withOil.oilLeft) * OIL_PRICE_GOLD;
          expect(withOil.gold + oilValue, label).toBeCloseTo(withOil.fueled * FUEL_II, 6);
          // With oil 0 nothing moves.
          expect(none.gold, label).toBeCloseTo(none.fueled * FUEL_II, 9);
          expect(none.oilLeft).toBe(0);
        }
      }
    }
  });
});

describe('a civ with no oil bills exactly as before', () => {
  it('oil 0 and a legacy civ (oil undefined) match the unchanged all-gold rule', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    for (const era of [2, 3] as const) {
      civ.era = era;
      const fuel = GAS_FUEL_GOLD[era];
      const sites = gasTiles(w, civ, 4);
      let tick = 200 + era * 50;
      for (const gold of [0, 0.3, 0.6, 1.19, 1.2, 1.8, 3, 7.7, 100]) {
        for (const oil of [undefined, 0] as const) {
          // Baseline: the unchanged rule, computed by hand.
          const expectPaid = Math.min(4, Math.max(0, Math.floor(gold / fuel)));
          const expectGold = Math.max(0, gold - expectPaid * fuel);
          civ.gold = gold;
          civ.oil = oil;
          resetBill(civ);
          w.totalTicks = ++tick;
          const mw = mwBefore(w, civ, sites);
          tickPowerSources(w, civ, sites);
          const label = `era ${era} gold ${gold} oil ${String(oil)}`;
          expect(civ.gold, label).toBeCloseTo(expectGold, 9);
          expect(civ.gasPlantsFueled, label).toBe(expectPaid);
          expect(mw, label).toBe(expectPaid * (era === 2 ? MW_II : 1000));
          expect(civ.oil, label).toBe(oil);
          if (oil === undefined) expect(civ.gasOilBurnedTons, label).toBeUndefined();
          else expect(civ.gasOilBurnedTons, label).toBe(0);
        }
      }
    }
  });

  it('a legacy civ with plenty of gold burns no oil and never gains an oil stock', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.era = 2;
    place(w, 'gas_plant', 40, 40);
    civ.era = 2;
    civ.gold = 100;
    civ.oil = undefined;
    w.totalTicks = 11;
    resetBill(civ);
    evaluateCitySystems(w);
    expect(civ.oil).toBeUndefined();
    expect(civ.gasOilBurnedTons).toBeUndefined();
    expect(civ.gold).toBeCloseTo(100 - FUEL_II, 9);
  });

  it("a computer civ's gas bill is unchanged, even if it somehow held oil", () => {
    const w = arena();
    const ai = w.civs.find((c) => c.id !== w.chosenCivId)!;
    expect(ai).toBeDefined();
    ai.era = 2;
    const sites = gasTiles(w, ai, 2);
    let tick = 300;
    for (const oil of [undefined, 0, 50] as const) {
      ai.gold = 0.9; // pays for one plant only
      ai.oil = oil;
      resetBill(ai);
      w.totalTicks = ++tick;
      expect(gasPlantsFueled(w, ai)).toBe(1);
      expect(mwBefore(w, ai, sites)).toBe(MW_II);
      tickPowerSources(w, ai, sites);
      expect(ai.gold).toBeCloseTo(0.9 - FUEL_II, 9);
      expect(ai.gasPlantsFueled).toBe(1);
      expect(ai.oil).toBe(oil);
    }
  });
});
