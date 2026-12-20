import { describe, expect, it } from 'vitest';
import {
  aiUpgradeOverloadedService,
  computeCityAttractiveness,
  computeDetailedRciDemand,
  computeEconomyBreakdown,
} from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getStructureServiceRadius } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  SERVICE_FAR_EDGE,
  SERVICE_FAR_FLOOR,
  SERVICE_FAR_SPAN,
  SERVICE_LV_DEBT_PER_KIND,
  SERVICE_PHASE_IN_PACE_YEARS,
  addFarEducation,
  farStrengthAt,
  getServiceLandValueDebtGrid,
  getServiceReach,
  computeServiceCapacity,
  countsTowardHousing,
  findServiceGap,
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

  it('fills the same whether entries carry their build year (the seed pass) or the sort reads it from the tile', () => {
    const world = worldWith(55);
    const civId = world.chosenCivId;
    // Mixed ages, a tie (two homes built in year 2 fall back to row-major order) and one with no builtYear at all.
    const spots: Array<[number, number | undefined]> = [[50, 7], [51, 2], [52, 1], [53, 2], [54, undefined], [55, 5]];
    for (const [x, year] of spots) world.tiles[50][x].builtYear = year as number;
    const bare = spots.map(([x]) => ({ idx: idx(x, 50), cap: 20 }));
    const withYear = bare.map((e) => ({ ...e, builtAt: world.tiles[50][e.idx % MAP_SIZE].builtYear ?? 0 }));
    const fromTiles = new Float32Array(MAP_SIZE * MAP_SIZE);
    const fromEntries = new Float32Array(MAP_SIZE * MAP_SIZE);
    fillOccupancy(world, new Map([[civId, bare]]), fromTiles);
    fillOccupancy(world, new Map([[civId, withYear]]), fromEntries);
    expect(Array.from(fromEntries)).toEqual(Array.from(fromTiles));
    // 55 residents, 20 a home, oldest first: year 0 (x 54) and year 1 (x 52) fill, then year 2 (x 51) takes the last 15.
    expect(fromEntries[idx(54, 50)]).toBe(20);
    expect(fromEntries[idx(52, 50)]).toBe(20);
    expect(fromEntries[idx(51, 50)]).toBe(15);
    expect(fromEntries[idx(53, 50)]).toBe(0);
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

  it('hospital coverage is the residents-weighted strength; far from any hospital counts at the far floor', () => {
    const world = worldWith(2000);
    const civId = world.chosenCivId;
    const near = housingRow(world, 40, 60, 5, 200); // 1,000 residents in range
    const far = housingRow(world, 150, 150, 5, 200); // 1,000 out of range, past the far span: the 10% floor
    computeServiceCapacity(world, [station(world, 42, 61, 'health', 1000)], new Map([[civId, [...near, ...far]]]));
    expect(getHealthCoverage(world, civId)).toBeCloseTo(0.5 + 0.5 * SERVICE_FAR_FLOOR);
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
    expect(world.upgradeServiceBuilding(70, 70).ok).toBe(true);
    expect(t.level).toBe(4);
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
      const r4 = getStructureServiceRadius(st, undefined, 4)!;
      expect(r2).toBeGreaterThan(r1);
      expect(r3).toBeGreaterThan(r2);
      expect(r4).toBeGreaterThan(r3);
      expect(r3).toBe(Math.round(r1 * 1.5));
      expect(r4).toBe(Math.round(r1 * 1.75));
      // Past the top level stays at the top radius.
      expect(getStructureServiceRadius(st, undefined, 7)).toBe(r4);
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

  it('finds the worst-served block of housing for each service', () => {
    const world = worldWith(2000);
    const civId = world.chosenCivId;
    const near = housingRow(world, 40, 60, 5, 200); // 1,000 covered by the hospital
    const far = housingRow(world, 150, 150, 5, 200); // 1,000 with no hospital near (the 10% far floor)
    computeServiceCapacity(world, [station(world, 42, 61, 'health', 1000)], new Map([[civId, [...near, ...far]]]));
    const gap = findServiceGap(world, civId, 'health')!;
    expect(gap.underserved).toBe(900);
    expect(gap.focus).toEqual({ x: 152, y: 150 });
    expect(gap.upgradable).toBeNull();
    // No school anywhere: everyone is underserved, and the worst block is still a real place in the city.
    const edu = findServiceGap(world, civId, 'education')!;
    expect(edu.underserved).toBe(2000);
    expect(edu.blockUnderserved).toBe(1000);
    expect([edu.focus, gap.focus]).toContainEqual({ x: 152, y: 150 });
  });

  it('points at an overloaded station that can still be Upgraded', () => {
    const world = worldWith(2400);
    const civId = world.chosenCivId;
    const housing = housingRow(world, 40, 60, 10, 240);
    const st = station(world, 45, 62, 'health', 1200);
    st.tile.structure = 'hospital';
    st.tile.buildProgress = 100;
    st.tile.level = 1;
    computeServiceCapacity(world, [st], new Map([[civId, housing]]));
    const gap = findServiceGap(world, civId, 'health')!;
    expect(gap.upgradable).toMatchObject({ x: 45, y: 62, level: 1, structure: 'hospital' });
    st.tile.level = 4; // at the top level there is nothing to upgrade (cache is per pass, so recompute)
    computeServiceCapacity(world, [st], new Map([[civId, housing]]));
    expect(findServiceGap(world, civId, 'health')!.upgradable).toBeNull();
  });

  it('the build advisor recommends schools, hospitals and fire stations with a place to jump to', () => {
    const world = worldWith(2000);
    const civ = world.getChosenCiv();
    civ.residents = 2000;
    // The economy pass re-runs the city's own capacity pass, so take it first, then install the test housing.
    const econ = computeEconomyBreakdown(world, civ);
    const rci = computeDetailedRciDemand(world, civ, econ.systems);
    const housing = housingRow(world, 150, 150, 10, 200);
    computeServiceCapacity(world, [], new Map([[civ.id, housing]]));
    const stats = { plaguedTiles: 0, potentialUtilityBeds: 0 };
    const plain = computeCityAttractiveness(world, civ, econ, rci, stats);
    expect(plain.recommendations.some((r) => r.id.startsWith('service-'))).toBe(false);
    const recs = computeCityAttractiveness(world, civ, econ, rci, stats, { serviceGaps: true }).recommendations;
    for (const tool of ['civ_school', 'civ_fire'] as const) {
      const rec = recs.find((r) => r.toolId === tool && r.id.startsWith('service-'));
      expect(rec, tool).toBeDefined();
      expect(rec!.focus).toEqual({ x: 155, y: 150 }); // centre of the 10-tile row 150..159
    }
    expect(recs.some((r) => r.toolId === 'civ_hospital' && r.focus)).toBe(true);
    // Most urgent first.
    const rank = { critical: 0, high: 1, opportunity: 2 } as const;
    for (let i = 1; i < recs.length; i++) expect(rank[recs[i].priority]).toBeGreaterThanOrEqual(rank[recs[i - 1].priority]);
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
  it("the owner grid evaluateCitySystems passes in gives exactly the strengths and loads of reading the tiles", () => {
    const world = worldWith(5000);
    const civId = world.chosenCivId;
    const other = world.civs.find((c) => c.id !== civId)!.id;
    const housing = [...housingRow(world, 40, 60, 10, 240), ...housingRow(world, 40, 64, 10, 260)];
    // A strip of another civ's land inside every station's radius: no station may cover it.
    for (let x = 38; x <= 52; x++) world.tiles[66][x].ownerCivId = other;
    const stations = (): ServiceStation[] => [
      station(world, 45, 62, 'police', 1200),
      station(world, 47, 62, 'police', 900),
      station(world, 44, 61, 'fire', 3000),
      station(world, 46, 63, 'education', 800),
      station(world, 43, 62, 'health', 1500),
    ];
    const kinds = ['police', 'fire', 'education', 'health'] as const;
    const snapshot = () => {
      const strengths = kinds.map((k) => {
        const out: number[] = [];
        for (let y = 45; y <= 80; y++) for (let x = 28; x <= 62; x++) out.push(getServiceStrength(world, k, x, y));
        return out;
      });
      const loads = stations().map((st) => getStationLoad(world, st.tile.x, st.tile.y));
      return { strengths, loads, health: getHealthCoverage(world, civId) };
    };
    computeServiceCapacity(world, stations(), new Map([[civId, housing]]));
    const fromTiles = snapshot();
    const grid = new Int16Array(MAP_SIZE * MAP_SIZE);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) grid[idx(x, y)] = world.tiles[y][x].ownerCivId ?? -1;
    }
    computeServiceCapacity(world, stations(), new Map([[civId, housing]]), grid);
    expect(snapshot()).toEqual(fromTiles);
    expect(getServiceStrength(world, 'police', 45, 66)).toBe(0);
    expect(getServiceStrength(world, 'police', 45, 65)).toBeGreaterThan(0);
  });

  describe('far access', () => {
    it('residents past the radius still get a reduced strength that falls with distance to a floor', () => {
      const world = worldWith(100);
      const civId = world.chosenCivId;
      const homes = [...housingRow(world, 70, 60, 1, 100)];
      // Own a strip east of the station so far access reaches it (far access is own-territory only).
      housingRow(world, 46, 60, 80, 0);
      computeServiceCapacity(world, [station(world, 45, 60, 'police', 1200)], new Map([[civId, homes]]));
      expect(getServiceReach(world, 'police', 50, 60)).toBe('near');
      expect(getServiceStrength(world, 'police', 50, 60)).toBe(100);
      // Just past r = 12: half strength, then fading.
      expect(getServiceReach(world, 'police', 58, 60)).toBe('far');
      expect(getServiceStrength(world, 'police', 58, 60)).toBe(farStrengthAt(1, 1));
      expect(farStrengthAt(0, 1)).toBe(SERVICE_FAR_EDGE * 100);
      const mid = getServiceStrength(world, 'police', 69, 60);
      expect(mid).toBeLessThan(SERVICE_FAR_EDGE * 100);
      expect(mid).toBeGreaterThan(SERVICE_FAR_FLOOR * 100);
      // Past the span: the floor, anywhere in the civ's own territory.
      expect(getServiceStrength(world, 'police', 45 + 12 + SERVICE_FAR_SPAN + 5, 60)).toBe(SERVICE_FAR_FLOOR * 100);
      // Unowned land gets nothing, and a kind with no station anywhere is a real gap.
      expect(getServiceReach(world, 'police', 200, 200)).toBe('none');
      expect(getServiceReach(world, 'fire', 58, 60)).toBe('none');
      expect(getServiceStrength(world, 'fire', 58, 60)).toBe(0);
    });

    it('far strength scales with how well the station keeps up, and far users add no load', () => {
      const world = worldWith(2400 + 500);
      const civId = world.chosenCivId;
      const near = housingRow(world, 40, 60, 10, 240); // 2,400 in range on 1,200 capacity: ratio 0.5
      const far = housingRow(world, 58, 61, 1, 500); // 500 just past the radius
      computeServiceCapacity(world, [station(world, 45, 61, 'health', 1200)], new Map([[civId, [...near, ...far]]]));
      expect(getStationLoad(world, 45, 61)!.load).toBeCloseTo(2400);
      expect(getServiceReach(world, 'health', 58, 61)).toBe('far');
      expect(getServiceStrength(world, 'health', 58, 61)).toBe(farStrengthAt(1, 0.5));
    });

    it('a far school gives a little education access', () => {
      const world = worldWith(100);
      const civId = world.chosenCivId;
      housingRow(world, 46, 60, 40, 0);
      computeServiceCapacity(world, [station(world, 45, 60, 'education', 900)], new Map([[civId, housingRow(world, 70, 60, 1, 100)]]));
      const grid = new Float32Array(MAP_SIZE * MAP_SIZE);
      addFarEducation(world, grid);
      expect(grid[idx(50, 60)]).toBe(0); // in radius: the station's own stamp handles it
      expect(grid[idx(58, 60)]).toBeGreaterThan(15);
      expect(grid[idx(58, 60)]).toBeLessThanOrEqual(20);
    });

    it('homes pay a land-value debt per service they get at under full strength', () => {
      const world = worldWith(200);
      const civId = world.chosenCivId;
      housingRow(world, 46, 60, 40, 0);
      const inRange = housingRow(world, 47, 60, 1, 100);
      const farHome = housingRow(world, 80, 60, 1, 100);
      const st = (kind: ServiceStation['kind']): ServiceStation => station(world, 45, 60, kind, 5000);
      computeServiceCapacity(world, [st('police'), st('fire'), st('education'), st('health')], new Map([[civId, [...inRange, ...farHome]]]));
      const debt = getServiceLandValueDebtGrid(world)!;
      expect(debt[idx(47, 60)]).toBe(0); // all four in range and keeping up
      expect(debt[idx(80, 60)]).toBeGreaterThan(0);
      expect(debt[idx(80, 60)]).toBeLessThan(4 * SERVICE_LV_DEBT_PER_KIND);
      // No services at all: the full debt.
      computeServiceCapacity(world, [], new Map([[civId, [...inRange, ...farHome]]]));
      expect(getServiceLandValueDebtGrid(world)![idx(47, 60)]).toBe(4 * SERVICE_LV_DEBT_PER_KIND);
      expect(getServiceLandValueDebtGrid(world)![idx(150, 150)]).toBe(0); // nobody lives there
    });

    it('far police give a partial strength (the crime formula blends by it), never full', () => {
      const world = worldWith(100);
      const civId = world.chosenCivId;
      housingRow(world, 46, 60, 40, 0);
      computeServiceCapacity(world, [station(world, 45, 60, 'police', 1200)], new Map([[civId, housingRow(world, 80, 60, 1, 100)]]));
      const q = getServiceStrength(world, 'police', 80, 60) / 100;
      expect(q).toBeGreaterThan(0);
      expect(q).toBeLessThan(SERVICE_FAR_EDGE);
    });
  });
});
