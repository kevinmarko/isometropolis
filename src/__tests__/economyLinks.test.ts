import { describe, expect, it } from 'vitest';
import { accumulateStructureCount, computeEconomyBreakdown, createEmptyCounts } from '../sim/civAi.ts';
import { STRUCTURE_DEFS, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { isBuildingOnFire, startIncident } from '../sim/incidents.ts';
import { eventShopSpending, isVisitorShop } from '../sim/events.ts';
import { NIGHTLIFE_VENUES } from '../sim/nightlife.ts';
import { addTileRunningCost, baseRunningCost, emptyRunningCostTally } from '../sim/runningCosts.ts';
import { stampStructure } from '../sim/stampStructure.ts';
import type { Civilization, StructureType, Tile } from '../types.ts';

/** An otherwise empty flat city, so one building's effect on income can be read off. */
function emptyCity(): { w: WorldState; civ: Civilization } {
  const w = new WorldState('living_pantheon', 7, false, { rivals: false });
  w.infiniteMana = false;
  const civ = w.getChosenCiv();
  civ.autoBuild = false;
  for (let y = 40; y < 90; y++) {
    for (let x = 40; x < 90; x++) {
      Object.assign(w.tiles[y][x], { structure: 'none', terrain: 'grass', elevation: 1, ownerCivId: civ.id, onFire: 0, resourceNode: 'none' });
    }
  }
  return { w, civ };
}

/** Income before running costs. */
function gross(w: WorldState, civ: Civilization): number {
  const e = computeEconomyBreakdown(w, civ);
  return e.goldPerTick + e.runningCostsPerTick;
}

describe('every building is linked to the economy', () => {
  it('charges a landmark for its price, not again for the ground it covers', () => {
    const { w } = emptyCity();
    for (const st of ['stadium', 'zoo', 'eco_arcology', 'neon_casino'] as StructureType[]) {
      stampStructure(w, st, 50, 50);
      const tally = emptyRunningCostTally();
      addTileRunningCost(tally, undefined, w.tiles[50][50]);
      expect(tally.buildings, st).toBeCloseTo(baseRunningCost(st));
    }
  });

  it('charges a building at its smallest or usual size the base rate, and more only when it is bigger', () => {
    const cost = (st: StructureType, n: number): number => {
      const tally = emptyRunningCostTally();
      addTileRunningCost(tally, undefined, { structure: st, level: 1, buildProgress: 100, x: 0, y: 0, multiTileOrigin: { x: 0, y: 0 }, multiTileSize: { w: n, h: n } } as Tile);
      return tally.buildings;
    };
    for (const st of ['stadium', 'arena', 'opera_house', 'botanical_dome', 'grand_central'] as StructureType[]) {
      expect(cost(st, 2), st).toBeCloseTo(baseRunningCost(st));
      expect(cost(st, 3), st).toBeGreaterThan(baseRunningCost(st));
    }
    for (const st of ['landfill', 'highway_interchange'] as StructureType[]) expect(cost(st, 3), st).toBeCloseTo(baseRunningCost(st));
    expect(cost('highway_interchange', 4)).toBeGreaterThan(baseRunningCost('highway_interchange'));
  });

  it('charges long lines (rail, canal, quay, seawall) the road rate per tile', () => {
    for (const st of ['rail_track', 'canal', 'quay', 'seawall', 'bridge', 'aqueduct', 'flood_dam', 'roundabout'] as StructureType[]) {
      const tally = emptyRunningCostTally();
      addTileRunningCost(tally, undefined, { structure: st, level: 1, buildProgress: 100 } as Tile);
      expect(tally.buildings, st).toBe(0);
      expect(tally.roads, st).toBeGreaterThan(0);
      expect(tally.roads, st).toBeLessThan(0.5);
    }
  });

  it('never asks any single building for more than a few gold a tick', () => {
    for (const st of Object.keys(STRUCTURE_DEFS) as StructureType[]) expect(baseRunningCost(st), st).toBeLessThan(10);
  });

  it('pays night venues by what each kind earns', () => {
    const { w, civ } = emptyCity();
    const before = gross(w, civ);
    const earns = (st: StructureType): number => {
      stampStructure(w, st, 60, 60);
      const g = gross(w, civ) - before;
      for (let y = 60; y < 66; y++) for (let x = 60; x < 66; x++) Object.assign(w.tiles[y][x], { structure: 'none', multiTileOrigin: null, multiTileSize: null });
      return g;
    };
    expect(NIGHTLIFE_VENUES).toContain('cabaret_theater');
    expect(earns('cabaret_theater')).toBeGreaterThan(earns('pool_hall'));
  });

  it('a shop on fire earns nothing until the fire is out, and still costs money', () => {
    const { w, civ } = emptyCity();
    const before = gross(w, civ);
    stampStructure(w, 'emporium', 60, 60);
    expect(getStructureZoneCategory('emporium')).toBe('commercial');
    const open = gross(w, civ);
    expect(open).toBeGreaterThan(before + 1);
    w.tiles[60][60].onFire = 40;
    expect(gross(w, civ)).toBeLessThan(open - 1);
    const tally = emptyRunningCostTally();
    addTileRunningCost(tally, civ, w.tiles[60][60]);
    expect(tally.buildings).toBeGreaterThan(0);
    w.tiles[60][60].onFire = 0;
    expect(gross(w, civ)).toBeCloseTo(open);
  });
});

describe('an ordinary fire, the kind a fire engine answers', () => {
  it('closes the shop too, and does not hide it from the build planner', () => {
    const { w, civ } = emptyCity();
    stampStructure(w, 'emporium', 60, 60);
    const open = gross(w, civ);
    const inc = startIncident(w, 'fire', w.tiles[60][60], 1);
    expect(inc).toBeTruthy();
    expect(w.tiles[60][60].onFire).toBe(0); // the flag the first version relied on is never set by these
    expect(isBuildingOnFire(w, w.tiles[60][60])).toBe(true);
    expect(gross(w, civ)).toBeLessThan(open - 1);
    const c = createEmptyCounts();
    accumulateStructureCount(w, c, w.tiles[60][60]);
    expect(c.emporiums).toBe(0);
    expect(c.burning.emporium).toBe(1);
    inc!.phase = 'resolved';
    expect(gross(w, civ)).toBeCloseTo(open);
  });

  it('leaves homes counted, so nobody loses their home while the fire is fought', () => {
    const { w } = emptyCity();
    stampStructure(w, 'house', 60, 60);
    w.tiles[60][60].onFire = 40;
    const c = createEmptyCounts();
    accumulateStructureCount(w, c, w.tiles[60][60]);
    expect(c.houses).toBe(1);
  });
});

describe('events are linked to the economy', () => {
  it('counts shops, bars and hotels as places to spend, not offices', () => {
    for (const st of ['market', 'emporium', 'cocktail_bar', 'grand_hotel', 'cabaret_theater'] as StructureType[]) expect(isVisitorShop(st), st).toBe(true);
    for (const st of ['office_tower', 'data_center', 'business_park', 'bank', 'factory', 'house'] as StructureType[]) expect(isVisitorShop(st), st).toBe(false);
  });

  it('crowds spend in the shops nearby: more shops and better service, more gold', () => {
    expect(eventShopSpending(5000, 0, 1)).toBe(0);
    expect(eventShopSpending(5000, 10, 1)).toBeGreaterThan(eventShopSpending(5000, 2, 1));
    expect(eventShopSpending(5000, 10, 1)).toBeGreaterThan(eventShopSpending(5000, 10, 0));
  });
});
