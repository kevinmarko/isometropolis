import { describe, expect, it } from 'vitest';
import { chooseAiBuild, createEmptyCounts, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems, type CitySystemsReport } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { isUpgradeableWasteFacility } from '../sim/serviceCapacity.ts';
import { emptyUtilityLedger } from '../sim/utilities/ledger.ts';
import { aiWasteBuildWanted, disposalCapacityPerTick } from '../sim/utilities/waste.ts';
import type { StructureType } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

function cleanWorld(seed = 4242): WorldState {
  const w = new WorldState('living_pantheon', seed);
  w.infiniteMana = true;
  for (const c of w.civs) {
    c.autoBuild = false;
    if (c.id !== w.chosenCivId) c.isAlive = false;
  }
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 200_000;
  civ.wood = 200_000;
  civ.stone = 200_000;
  civ.food = 200_000;
  civ.health = 95;
  civ.autoBuild = false;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = w.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 50;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.powered = true;
      t.watered = true;
      t.roadConnected = false;
      t.waterPipe = true;
      t.wasteLoad = 0;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.plagueTimer = 0;
      t.landfillFill = undefined;
      t.sanitationCoverage = false;
      t.recycleCoverage = false;
      t.ownerCivId = null;
    }
  }
  return w;
}

function claim(w: WorldState, x0: number, y0: number, x1: number, y1: number, civId: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      w.tiles[y][x].ownerCivId = civId;
    }
  }
}

function stamp(w: WorldState, x: number, y: number, st: StructureType, civId: number, level: 1 | 2 | 3 | 4 = 1) {
  const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const c = w.tiles[y + dy][x + dx];
      c.ownerCivId = civId;
      c.structure = st;
      c.structureEra = 3;
      c.level = level;
      c.maxHp = STRUCTURE_DEFS[st].maxHp;
      c.hp = c.maxHp;
      c.buildProgress = 100;
      c.waterPipe = true;
      c.multiTileOrigin = dims.w > 1 || dims.h > 1 ? { x, y } : null;
      c.multiTileSize = dims.w > 1 || dims.h > 1 ? { w: dims.w, h: dims.h } : null;
    }
  }
  return w.tiles[y][x];
}

const QUIET_SYS = {
  waterStageActive: false,
  wateredPct: 100,
  avgPollution: 0,
  poweredPct: 100,
} as CitySystemsReport;

describe('sanitation, trash collection, and recycling rebalance', () => {
  it('cleans a sprawling 90-tile road-connected city with 1 recycling center + 1 landfill, while unroaded remote homes still pile trash', () => {
    const w = cleanWorld(1001);
    const civ = w.getChosenCiv();
    claim(w, 20, 40, 125, 65, civ.id);
    civ.capital = { x: 25, y: 50 };
    civ.cities = [{ x: 25, y: 50 }];

    // Connected road spine stretching 90 tiles east from Town Hall
    for (let x = 25; x <= 115; x++) {
      const r = stamp(w, x, 50, 'road', civ.id);
      r.roadConnected = true;
    }
    stamp(w, 25, 49, 'town_hall', civ.id);

    // One Recycling Works near the west end and one Landfill nearby
    stamp(w, 28, 49, 'recycling_center', civ.id);
    stamp(w, 30, 51, 'landfill', civ.id);

    // Near houses (inside direct radius) and far road-connected houses (~85 tiles east, outside direct radius)
    const nearHouse = stamp(w, 35, 49, 'house', civ.id);
    const farHouse = stamp(w, 114, 49, 'house', civ.id);
    nearHouse.wasteLoad = 60;
    farHouse.wasteLoad = 60;

    // Isolated remote house with no road link, far outside direct site radius
    const unroadedHouse = stamp(w, 114, 62, 'house', civ.id);
    unroadedHouse.wasteLoad = 20;

    evaluateCitySystems(w);
    expect(nearHouse.sanitationCoverage).toBe(true);
    expect(farHouse.sanitationCoverage ?? false).toBe(false);
    expect(farHouse.roadConnected).toBe(true);
    expect(unroadedHouse.sanitationCoverage ?? false).toBe(false);
    expect(unroadedHouse.roadConnected ?? false).toBe(false);

    for (let i = 0; i < 16; i++) {
      civ.population = 500;
      civ.residents = 500;
      stepCivilizationsTick(w);
    }

    expect(nearHouse.wasteLoad ?? 0).toBe(0);
    expect(farHouse.wasteLoad ?? 0).toBe(0);
    expect(unroadedHouse.wasteLoad ?? 0).toBeGreaterThan(50);
  });

  it('still builds a backlog on road-connected tiles when total demand exceeds disposal capacity, then clears it once expanded', () => {
    const w = cleanWorld(1002);
    const civ = w.getChosenCiv();
    claim(w, 20, 35, 115, 70, civ.id);
    civ.capital = { x: 25, y: 50 };
    civ.cities = [{ x: 25, y: 50 }];

    for (let x = 25; x <= 110; x++) {
      stamp(w, x, 50, 'road', civ.id).roadConnected = true;
    }
    stamp(w, 25, 49, 'town_hall', civ.id);
    // Single 1x1 compost yard (400 t/tick) serves a heavy district of 240 factories (~1,200 t/tick, dr ~ 0.33)
    stamp(w, 27, 49, 'compost_yard', civ.id);

    const factories = [];
    for (const y of [46, 48, 49, 51, 52, 54]) {
      for (let dx = 0; dx < 40; dx++) {
        const f = stamp(w, 70 + dx, y, 'factory', civ.id);
        f.wasteLoad = 10;
        factories.push(f);
      }
    }
    // Road spine at y=50, connector at x=69, and service lanes at y=47,53 so every factory row touches a connected road
    for (let x = 69; x <= 109; x++) {
      stamp(w, x, 47, 'road', civ.id).roadConnected = true;
      stamp(w, x, 53, 'road', civ.id).roadConnected = true;
    }
    for (let y = 47; y <= 53; y++) {
      stamp(w, 69, y, 'road', civ.id).roadConnected = true;
    }

    evaluateCitySystems(w);
    const startAvg = factories.reduce((s, t) => s + (t.wasteLoad ?? 0), 0) / factories.length;
    for (let i = 0; i < 12; i++) {
      civ.population = 1200;
      civ.residents = 1200;
      stepCivilizationsTick(w);
    }
    expect(civ.wasteDisposalRatio ?? 1).toBeLessThan(0.4);
    const shortAvg = factories.reduce((s, t) => s + (t.wasteLoad ?? 0), 0) / factories.length;
    expect(shortAvg).toBeGreaterThan(startAvg + 2);

    // Add one incinerator (1,500 t/tick) -> 1,900 t/tick comfortably exceeds ~1,220 t/tick demand
    stamp(w, 29, 51, 'incinerator', civ.id);
    for (let i = 0; i < 18; i++) {
      civ.population = 1200;
      civ.residents = 1200;
      stepCivilizationsTick(w);
    }
    expect(civ.wasteDisposalRatio ?? 0).toBe(1);
    const clearedAvg = factories.reduce((s, t) => s + (t.wasteLoad ?? 0), 0) / factories.length;
    expect(clearedAvg).toBe(0);
  });

  it('prevents redundant AI landfills and recycling spam while capacity has surplus', () => {
    const w = cleanWorld(1003);
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 1200;
    const L = (civ.utilityLedger = emptyUtilityLedger());
    L.waste.sources = [{ structure: 'recycling_center', count: 1, output: 650 }];
    L.waste.generatedPerTick = 300;
    L.waste.disposalCapPerTick = 650;
    L.waste.backlog = 0;
    civ.wasteDemandPerTick = 300;

    // 1 Recycling Works already exceeds demand -> no forced landfill or extra site
    expect(aiWasteBuildWanted(civ, () => 0)).toBeNull();

    // At 30k pop with 0 disposal capacity, total AI waste sites stay bounded instead of exploding
    civ.era = 3;
    civ.population = 30_000;
    L.waste.sources = [];
    L.waste.landfills = [];
    L.waste.disposalCapPerTick = 0;
    L.waste.generatedPerTick = 30_000;
    civ.wasteDemandPerTick = 30_000;
    const built: Partial<Record<StructureType, number>> = {};
    for (let i = 0; i < 30; i++) {
      const next = aiWasteBuildWanted(civ, () => 0);
      if (!next) break;
      built[next] = (built[next] ?? 0) + 1;
      L.waste.sources.push({ structure: next, count: 1, output: 1500 });
      if (next === 'landfill') L.waste.landfills.push({ x: 40 + i, y: 40, fillPct: 10 });
      L.waste.disposalCapPerTick += 1500;
    }
    const total = Object.values(built).reduce((a, b) => a + (b ?? 0), 0);
    expect(total).toBeGreaterThanOrEqual(4);
    expect(total).toBeLessThanOrEqual(12);
    expect(built.landfill ?? 0).toBeLessThanOrEqual(4);
    expect(built.incinerator ?? 0).toBeLessThanOrEqual(4);
    expect(built.compost_yard ?? 0).toBeLessThanOrEqual(2);
    expect(built.plasma_gasifier ?? 0).toBeLessThanOrEqual(3);

    // chooseAiBuild requests 1 Recycling Works in Era 2+ (pop >= 60), not a 2nd while capacity has surplus
    civ.era = 2;
    civ.population = 200;
    civ.housingCap = 500;
    civ.food = 10_000;
    civ.utilityLedger = emptyUtilityLedger();
    civ.utilityLedger.waste.generatedPerTick = 120;
    civ.utilityLedger.waste.disposalCapPerTick = 0;
    const stat = createEmptyCounts();
    stat.farms = 10;
    stat.aqueducts = 2;
    stat.powerPlants = 1;
    stat.halls = 2;
    stat.parks = 99;
    stat.schools = 5;
    stat.highSchools = 5;
    stat.hospitals = 5;
    stat.fireStations = 5;
    stat.policeStations = 5;
    stat.transitDepots = 5;
    stat.postOffices = 5;
    stat.courthouses = 5;
    stat.universities = 5;
    stat.libraries = 5;
    stat.markets = 10;
    stat.taverns = 5;
    stat.warehouses = 5;
    stat.banks = 5;
    stat.mills = 5;
    stat.workshops = 5;
    stat.granaries = 5;
    stat.shrines = 5;
    stat.academies = 5;
    stat.docks = 2;
    stat.mines = 5;
    stat.cemeteries = 5;
    stat.openCemeteries = 5;
    const skip = new Set<StructureType>([
      'dock',
      'mine',
      'lighthouse',
      'service_plaza',
      'coal_mine',
      'oil_derrick',
      'refinery',
      'hunting_lodge',
      'fishing_wharf',
      'fishery_cannery',
      'town_hall',
      'sewage_outfall',
      'sewage_plant',
      'water_pump',
      'water_well',
      'water_tower',
      'campus_quad',
      'campus_dorm',
      'campus_field',
      'campus_chapel',
    ]);
    const firstPick = chooseAiBuild(w, civ, stat, QUIET_SYS, 100, { computer: true, skip, tick: 1 });
    expect(firstPick).toBe('recycling_center');

    // Now pop is 7,000 (target = 2), but 1 Recycling Works already has generous surplus -> skip building a 2nd
    civ.population = 7000;
    civ.housingCap = 8000;
    stat.recyclingCenters = 1;
    civ.utilityLedger.waste.sources = [{ structure: 'recycling_center', count: 1, output: 650 }];
    civ.utilityLedger.waste.generatedPerTick = 200;
    civ.utilityLedger.waste.disposalCapPerTick = 650;
    const secondPick = chooseAiBuild(w, civ, stat, QUIET_SYS, 100, { computer: true, skip, tick: 1 });
    expect(secondPick).not.toBe('recycling_center');
  });

  it('allows upgrading incinerators Lv 1 -> 2 to raise capacity from 1,500 to 1,875 t/tick', () => {
    expect(isUpgradeableWasteFacility('incinerator')).toBe(true);
    const w = cleanWorld(1004);
    const civ = w.getChosenCiv();
    claim(w, 30, 30, 45, 45, civ.id);
    const inc = stamp(w, 35, 35, 'incinerator', civ.id, 1);
    expect(disposalCapacityPerTick(inc)).toBe(1500);

    const res = w.upgradeServiceBuilding(35, 35);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.level).toBe(2);
    expect(disposalCapacityPerTick(inc)).toBe(1875);
  });

  it('falls back to compost_yard / incinerator when no 3x3 landfill site exists and avoids duplicate unfinished recycling_center', () => {
    const w = cleanWorld(1005);
    const civ = w.getChosenCiv();
    civ.population = 1200;
    const L = (civ.utilityLedger = emptyUtilityLedger());
    L.waste.generatedPerTick = 300;
    L.waste.disposalCapPerTick = 0;
    L.waste.backlog = 400;
    civ.wasteDemandPerTick = 0;

    // Age I with no 3x3 landfill space -> falls back to 1x1 compost_yard
    civ.era = 1;
    expect(aiWasteBuildWanted(civ, () => 0, false, (st) => st !== 'landfill')).toBe('compost_yard');

    // Age II with no 3x3 landfill space -> falls back to 2x2 incinerator
    civ.era = 2;
    expect(aiWasteBuildWanted(civ, () => 0, false, (st) => st !== 'landfill')).toBe('incinerator');

    // Unfinished recycling_center prevents queuing a duplicate copy while under construction
    civ.population = 7000;
    civ.housingCap = 8000;
    civ.food = 10_000;
    const stat = createEmptyCounts();
    stat.farms = 20;
    stat.aqueducts = 4;
    stat.powerPlants = 2;
    stat.halls = 3;
    stat.parks = 99;
    stat.unfinished.recycling_center = 1;
    stat.recyclingCenters = 0;
    const skip = new Set<StructureType>([
      'town_hall',
      'landfill',
      'incinerator',
      'compost_yard',
      'plasma_gasifier',
      'sewage_outfall',
      'sewage_plant',
      'water_pump',
      'water_well',
      'water_tower',
    ]);
    const pick = chooseAiBuild(w, civ, stat, QUIET_SYS, 100, { computer: true, skip, tick: 1 });
    expect(pick).not.toBe('recycling_center');
  });
});
