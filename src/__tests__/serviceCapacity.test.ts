import { describe, expect, it } from 'vitest';
import { aiUpgradeOverloadedService } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getStructureServiceRadius } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  SERVICE_PHASE_IN_PACE_YEARS,
  computeServiceCapacity,
  countsTowardHousing,
  fillOccupancy,
  getHealthCoverage,
  getServiceStrength,
  getStationLoad,
  serviceCapacityOf,
  serviceRulesBlend,
  tileHousingCapacity,
  type HousingEntry,
  type ServiceStation,
} from '../sim/serviceCapacity.ts';
import { MAP_SIZE } from '../types.ts';

const idx = (x: number, y: number): number => y * MAP_SIZE + x;

/** A world whose chosen civ has exactly `residents` residents, for the module-level tests. */
function worldWith(residents: number): WorldState {
  const world = new WorldState();
  world.getChosenCiv().residents = residents;
  return world;
}

function station(world: WorldState, x: number, y: number, kind: ServiceStation['kind'], capacity: number): ServiceStation {
  const tile = world.tiles[y][x];
  tile.ownerCivId = world.chosenCivId;
  return { tile, civId: world.chosenCivId, kind, radius: 12, capacity };
}

/** Housing entries (and owned tiles) along row y, `count` tiles from x0, each of capacity `cap`. */
function housingRow(world: WorldState, x0: number, y: number, count: number, cap: number): HousingEntry[] {
  const out: HousingEntry[] = [];
  for (let i = 0; i < count; i++) {
    world.tiles[y][x0 + i].ownerCivId = world.chosenCivId;
    out.push({ idx: idx(x0 + i, y), cap });
  }
  return out;
}

describe('Service capacity', () => {
  it('housing helper matches the population tally exactly', () => {
    const world = new WorldState();
    evaluateCitySystems(world);
    world.recalculatePopAndCap();
    const chosen = world.getChosenCiv();
    let sum = 0;
    for (const row of world.tiles) {
      for (const t of row) if (t.ownerCivId === chosen.id && countsTowardHousing(t)) sum += tileHousingCapacity(t);
    }
    expect(sum).toBe(chosen.housingCap);
  });

  it('spreads residents over housing oldest first, so new empty blocks carry no load', () => {
    const world = worldWith(30);
    const civId = world.chosenCivId;
    const old = world.tiles[50][50];
    const mid = world.tiles[50][51];
    const fresh = world.tiles[50][52];
    old.builtYear = 1;
    mid.builtYear = 2;
    fresh.builtYear = 9;
    const occ = new Float32Array(MAP_SIZE * MAP_SIZE);
    // Listed newest first on purpose: the fill must sort by age, not trust the list order.
    fillOccupancy(world, new Map([[civId, [{ idx: idx(52, 50), cap: 20 }, { idx: idx(51, 50), cap: 20 }, { idx: idx(50, 50), cap: 20 }]]]), occ);
    expect(occ[idx(50, 50)]).toBe(20);
    expect(occ[idx(51, 50)]).toBe(10);
    expect(occ[idx(52, 50)]).toBe(0);
    expect(fresh.builtYear).toBe(9);
  });

  it('strength is capacity / load, and overlapping stations share the load', () => {
    const world = worldWith(2400);
    const civId = world.chosenCivId;
    const housing = housingRow(world, 40, 60, 10, 240); // 2,400 residents in a row
    computeServiceCapacity(world, [station(world, 45, 62, 'police', 1200)], new Map([[civId, housing]]));
    expect(getStationLoad(world, 45, 62)?.load).toBeCloseTo(2400);
    expect(getServiceStrength(world, 'police', 45, 60)).toBe(50);

    // A second station covering the same homes halves each one's share: both back to full strength.
    computeServiceCapacity(
      world,
      [station(world, 45, 62, 'police', 1200), station(world, 44, 62, 'police', 1200)],
      new Map([[civId, housing]])
    );
    expect(getStationLoad(world, 45, 62)?.load).toBeCloseTo(1200);
    expect(getServiceStrength(world, 'police', 45, 60)).toBe(100);
  });

  it('a station whose district keeps up is at full strength (the old covered value)', () => {
    const world = worldWith(900);
    const civId = world.chosenCivId;
    computeServiceCapacity(world, [station(world, 45, 62, 'police', 1200)], new Map([[civId, housingRow(world, 40, 60, 9, 100)]]));
    expect(getServiceStrength(world, 'police', 45, 60)).toBe(100);
    expect(getStationLoad(world, 45, 62)?.ratio).toBe(1);
  });

  it('hospital coverage is the residents-weighted strength, and outside any hospital counts as unserved', () => {
    const world = worldWith(2000);
    const civId = world.chosenCivId;
    const near = housingRow(world, 40, 60, 5, 200); // 1,000 residents in range
    const far = housingRow(world, 150, 150, 5, 200); // 1,000 out of range
    computeServiceCapacity(world, [station(world, 42, 61, 'health', 1000)], new Map([[civId, [...near, ...far]]]));
    expect(getHealthCoverage(world, civId)).toBeCloseTo(0.5);
  });

  it('level multiplies capacity, budget scales it', () => {
    const hospital = { structure: 'hospital' as const, level: 1 as const };
    expect(serviceCapacityOf(hospital, 1)).toBe(1000);
    expect(serviceCapacityOf({ ...hospital, level: 3 as const }, 1)).toBe(3000);
    expect(serviceCapacityOf(hospital, 0.5)).toBe(500);
  });

  it('old saves phase the rules in; new worlds and saves made with the feature do not', () => {
    const fresh = new WorldState();
    expect(serviceRulesBlend(fresh)).toBe(1);

    const snap = fresh.toSnapshot() as unknown as Record<string, unknown>;
    // A save from before the feature has no marker.
    delete snap.serviceCapacityRules;
    delete snap.serviceCapacityPhaseInStartTick;
    const loaded = new WorldState();
    loaded.restoreFromSnapshot(snap as never);
    expect(serviceRulesBlend(loaded)).toBe(0);
    loaded.totalTicks += (SERVICE_PHASE_IN_PACE_YEARS * loaded.paceYearTicks) / 2;
    expect(serviceRulesBlend(loaded)).toBeCloseTo(0.5);
    loaded.totalTicks += SERVICE_PHASE_IN_PACE_YEARS * loaded.paceYearTicks;
    expect(serviceRulesBlend(loaded)).toBe(1);

    // During the phase-in an overloaded station still reads as covered at load...
    const civId = loaded.chosenCivId;
    loaded.totalTicks = loaded.serviceCapacityPhaseInStartTick ?? 0;
    loaded.getChosenCiv().residents = 2400;
    computeServiceCapacity(loaded, [station(loaded, 45, 62, 'police', 1200)], new Map([[civId, housingRow(loaded, 40, 60, 10, 240)]]));
    expect(getServiceStrength(loaded, 'police', 45, 60)).toBe(100);

    // ...and a save made with the feature keeps the full rules.
    const again = new WorldState();
    again.restoreFromSnapshot(new WorldState().toSnapshot());
    expect(serviceRulesBlend(again)).toBe(1);
  });

  it('the paid Upgrade raises the level for gold and refuses past the top level', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    const t = world.tiles[70][70];
    t.ownerCivId = civ.id;
    t.structure = 'police_station';
    t.buildProgress = 100;
    t.level = 1;
    civ.gold = 10_000;
    const first = world.upgradeServiceBuilding(70, 70);
    expect(first.ok).toBe(true);
    expect(t.level).toBe(2);
    expect(civ.gold).toBe(10_000 - (first.ok ? first.cost : 0));
    expect(world.upgradeServiceBuilding(70, 70).ok).toBe(true);
    expect(t.level).toBe(3);
    expect(world.upgradeServiceBuilding(70, 70).ok).toBe(false);

    civ.gold = 0;
    t.level = 1;
    const broke = world.upgradeServiceBuilding(70, 70);
    expect(broke.ok).toBe(false);
    expect(t.level).toBe(1);
  });

  it('each Upgrade level widens the service area, for every civic service', () => {
    for (const st of ['hospital', 'school', 'academy', 'university', 'police_station', 'fire_station'] as const) {
      const r1 = getStructureServiceRadius(st)!;
      const r2 = getStructureServiceRadius(st, undefined, 2)!;
      const r3 = getStructureServiceRadius(st, undefined, 3)!;
      expect(r2).toBeGreaterThan(r1);
      expect(r3).toBeGreaterThan(r2);
      expect(r3).toBe(Math.round(r1 * 1.5));
      // Past the top level stays at the top radius.
      expect(getStructureServiceRadius(st, undefined, 7)).toBe(r3);
    }
    // Non-service buildings ignore the level.
    expect(getStructureServiceRadius('park', undefined, 3)).toBe(3);
  });

  it('an upgraded police station covers tiles beyond its level-1 reach', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    const t = world.tiles[70][70];
    t.ownerCivId = civ.id;
    t.structure = 'police_station';
    t.buildProgress = 100;
    t.level = 1;
    civ.gold = 100_000;
    const far = world.tiles[70][86]; // 16 tiles east: outside r=12, inside r=18
    far.ownerCivId = civ.id;
    evaluateCitySystems(world);
    expect(far.safetyCoverage).toBe(false);
    expect(world.upgradeServiceBuilding(70, 70).ok).toBe(true);
    expect(world.upgradeServiceBuilding(70, 70).ok).toBe(true);
    expect(far.safetyCoverage).toBe(true);
  });

  it('the AI upgrades its most overloaded station with spare gold instead of spending a build turn', () => {
    const world = worldWith(2400);
    const civ = world.getChosenCiv();
    const civId = civ.id;
    const st = station(world, 45, 62, 'police', 1200);
    st.tile.structure = 'police_station';
    st.tile.buildProgress = 100;
    st.tile.level = 1;
    computeServiceCapacity(world, [st], new Map([[civId, housingRow(world, 40, 60, 10, 240)]]));
    expect(getStationLoad(world, 45, 62)?.ratio).toBeCloseTo(0.5);

    civ.gold = 100; // below the reserve: keeps its gold for building
    expect(aiUpgradeOverloadedService(world, civ, 1500)).toBe(false);
    expect(st.tile.level).toBe(1);

    civ.gold = 5000;
    expect(aiUpgradeOverloadedService(world, civ, 1500)).toBe(true);
    expect(st.tile.level).toBe(2);
    expect(civ.gold).toBeLessThan(5000);
  });
});
