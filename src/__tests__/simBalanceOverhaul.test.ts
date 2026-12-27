import { describe, expect, it } from 'vitest';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { evaluateCitySystems, jobsProvidedBy, type CitySystemsReport } from '../sim/citySystems.ts';
import {
  computeEconomyBreakdown,
  isArchetypeValidForZoneTier,
  pickArchetypeForZone,
  processZonesForCiv,
} from '../sim/civAi.ts';
import {
  STRUCTURE_DEFS,
  getFixedMultiTileDims,
  getLandmarkUnlockStatus,
  getStructureDensityTier,
  lotAreaRatio,
  lotCapacityMult,
} from '../sim/constants.ts';
import { computeDesirability, housingAround, readDesirabilityInputs, type Desirability } from '../sim/desirability.ts';
import { WorldState } from '../sim/engine.ts';
import { isEventVenue } from '../sim/events.ts';
import { evaluateUtilityPeakCrises } from '../sim/gridCrises.ts';
import { NIGHTLIFE_VENUE_DEFS } from '../sim/nightlife.ts';
import { countsTowardHousing, tileHousingCapacity } from '../sim/serviceCapacity.ts';
import { THEME_PARK_TIER_EFFECTS, evaluateThemeParkSynergy, type ThemeParkLotInfo } from '../sim/themeParkSynergy.ts';
import {
  CURATION_SLOTS_PER_LANDMARK,
  ensureCivArchaeology,
  evaluateCivTourism,
  isCuratableMuseum,
  prepareEventSurgesForCitySystems,
  slotArtifactInWorld,
} from '../sim/tourism.ts';
import {
  powerPlantLotUnits,
  powerSourceCapacityMw,
  powerWirelessRadius,
  substationLotUnits,
} from '../sim/utilities/power.ts';
import { isClosableBusiness } from '../sim/vacancy.ts';
import { HIGH_ERA_STAFFING_STRUCTURES, evaluateCivWorkforceAndDemographics } from '../sim/workforce.ts';
import {
  MAP_SIZE,
  type ArchaeologicalArtifact,
  type CityDistrict,
  type Civilization,
  type EraId,
  type StructureType,
  type ThemeParkMiniGameData,
  type Tile,
} from '../types.ts';

function clearArena(world: WorldState, civId: number | null = null): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 40;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 1;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.waterPipe = false;
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.missingUtility = 'none';
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.isTunnel = false;
      t.historic = false;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.districtId = null;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
      t.onFire = 0;
      t.transitCoverage = 0;
      t.landValue = 50;
      t.builtYear = world.paceYear;
      t.vacantSince = undefined;
      t.ruinArtifactSeed = undefined;
      t.excavated = undefined;
      t.eventSurgeLoad = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.blightLevel = 0;
    }
  }
  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];
  world.events = [];
}

let sharedWorld: WorldState | null = null;
let tickCursor = 100;

function makeSoloWorld(era: EraId = 3): { world: WorldState; civ: Civilization } {
  if (!sharedWorld) {
    sharedWorld = new WorldState('living_pantheon', 4242);
  }
  const world = sharedWorld;
  tickCursor += 10;
  world.totalTicks = tickCursor;
  world.infiniteMana = false;
  world.dayTime = 0.4;
  world.season = 'Spring';
  clearArena(world, null);
  for (const c of world.civs) {
    if (c.id !== world.chosenCivId) {
      c.isAlive = false;
      c.tourism = undefined;
      c.archaeology = undefined;
    }
  }
  const civ = world.getChosenCiv();
  civ.isAlive = true;
  civ.era = era;
  civ.autoBuild = false;
  civ.gold = 500;
  civ.wood = 500;
  civ.stone = 500;
  civ.food = 500;
  civ.knowledge = 500;
  civ.population = 40;
  civ.residents = 40;
  civ.educationLevel = 25;
  civ.ordinances = {
    transit_subsidy: false,
    clean_air: false,
    night_markets: false,
    free_clinics: false,
    zero_waste: false,
    congestion_pricing: false,
    green_roof_mandate: false,
    nightlife_24h: false,
    historic_zone: false,
    seismic_code: false,
  };
  civ.capital = { x: 60, y: 60 };
  civ.cities = [{ x: 60, y: 60 }];
  civ.tourism = undefined;
  civ.archaeology = undefined;
  civ.themeParkSynergy = undefined;
  civ.themeParkMiniGame = undefined;
  civ.campusSynergy = undefined;
  civ.businessEcosystem = undefined;
  civ.neighborhoodReport = undefined;
  civ.regionalCompetition = undefined;
  civ.commuteStats = undefined;
  civ.workforce = undefined;
  civ.demographics = undefined;
  civ.utilityPeakReport = undefined;
  civ.utilityLedger = undefined;
  civ.powerBilledTick = undefined;
  civ.gasPlantsFueled = undefined;
  return { world, civ };
}

function placeLot(
  world: WorldState,
  civId: number,
  ox: number,
  oy: number,
  st: StructureType,
  opts?: {
    w?: number;
    h?: number;
    era?: EraId;
    level?: 1 | 2 | 3 | 4;
    buildProgress?: number;
    districtId?: number | null;
    powered?: boolean;
    watered?: boolean;
    roadConnected?: boolean;
    waterPipe?: boolean;
  }
): Tile {
  const fixed = getFixedMultiTileDims(st);
  const w = opts?.w ?? fixed?.w ?? 1;
  const h = opts?.h ?? fixed?.h ?? 1;
  const def = STRUCTURE_DEFS[st];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = opts?.era ?? 3;
      t.level = opts?.level ?? 1;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = opts?.buildProgress ?? 100;
      t.powered = opts?.powered ?? true;
      t.watered = opts?.watered ?? true;
      t.roadConnected = opts?.roadConnected ?? true;
      t.missingUtility = 'none';
      t.vacantSince = undefined;
      t.builtYear = world.paceYear;
      if (opts?.waterPipe !== undefined) t.waterPipe = opts.waterPipe;
      if (opts?.districtId !== undefined) t.districtId = opts.districtId;
      if (w > 1 || h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w, h };
      } else {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  return world.tiles[oy][ox];
}

function clearRect(world: WorldState, ox: number, oy: number, w: number, h: number, civId: number | null): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = 'none';
      t.zone = 'none';
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.districtId = null;
      t.vacantSince = undefined;
    }
  }
}

function addDistrict(
  world: WorldState,
  civId: number,
  id: number,
  specialization: CityDistrict['specialization']
): CityDistrict {
  const district: CityDistrict = {
    id,
    civId,
    name: `District ${id}`,
    color: '#38bdf8',
    specialization,
    policies: {
      highRiseBan: false,
      ecoDistrict: false,
      freeTransitPass: false,
      taxRelief: false,
    },
  };
  world.districts.push(district);
  return district;
}

function makeStubSys(civId: number): CitySystemsReport {
  return {
    civId,
    workforce: 100,
    jobsAvailable: 100,
    comJobs: 40,
    indJobs: 40,
    employmentPct: 100,
    staffingMult: 1,
    goodsProduced: 100,
    goodsDemanded: 50,
    supplyChainPct: 100,
    retailMult: 1,
    roadTiles: 10,
    connectedRoadPct: 100,
    avgTraffic: 10,
    congestedRoads: 0,
    poweredPct: 100,
    wateredPct: 100,
    unroadedBuildings: 0,
    unwateredBuildings: 0,
    unpoweredBuildings: 0,
    waterStageActive: false,
    powerStageActive: false,
    avgLandValue: 50,
    avgPollution: 0,
    transitPct: 0,
    transitLinesCount: 0,
    servicePct: 100,
    avgWaste: 0,
    recyclingPct: 0,
    fireRiskBuildings: 0,
    avgCrime: 0,
    taxGoldPerTick: 0,
    ordinanceUpkeepPerTick: 0,
    civicServices: {
      fire: 100,
      police: 100,
      health: 100,
      education: 100,
      overall: 100,
    },
  } as unknown as CitySystemsReport;
}

function makeTpLot(x: number, y: number, st: StructureType, customArchetype?: string): ThemeParkLotInfo {
  const dims = getFixedMultiTileDims(st) ?? { w: 3, h: 3 };
  const tile = {
    x,
    y,
    structure: st,
    ...(customArchetype ? { customCoaster: { archetype: customArchetype } } : {}),
  } as unknown as Tile;
  return { t: tile, x0: x, y0: y, x1: x + dims.w - 1, y1: y + dims.h - 1, st };
}

function makeArtifact(id: string, theme: ArchaeologicalArtifact['theme']): ArchaeologicalArtifact {
  return {
    id,
    name: `Relic ${id}`,
    theme,
    source: 'ruins',
    discoveredTick: 1,
    originTile: { x: 10, y: 10 },
  };
}

// ---------------------------------------------------------------------------
// 1. Fixed multi-tile scaling (lotAreaRatio) & tpAttendanceMult isolation
// ---------------------------------------------------------------------------
describe('1. Fixed multi-tile scaling (lotAreaRatio) & tpAttendanceMult isolation', () => {
  const FIXED_ATTRACTION_CASES: ReadonlyArray<{
    st: StructureType;
    w: number;
    h: number;
    expectedGoodsDemand: number;
    maxGoldDelta: number;
  }> = [
    { st: 'beach_resort', w: 3, h: 3, expectedGoodsDemand: 5, maxGoldDelta: 12 },
    { st: 'zoo', w: 4, h: 4, expectedGoodsDemand: 5, maxGoldDelta: 12 },
    { st: 'theme_park_gate', w: 3, h: 3, expectedGoodsDemand: 5, maxGoldDelta: 12 },
    { st: 'roller_coaster', w: 4, h: 4, expectedGoodsDemand: 0, maxGoldDelta: 14 },
    { st: 'neon_casino', w: 3, h: 3, expectedGoodsDemand: 6, maxGoldDelta: 12 }, // earns by kind (NIGHTLIFE_VENUE_DEFS), about 10; area scaling would give ~60
  ];

  it('lotAreaRatio and lotCapacityMult equal 1 for native fixed multi-tile footprints', () => {
    for (const { st, w, h } of FIXED_ATTRACTION_CASES) {
      expect(getFixedMultiTileDims(st), st).toEqual({ w, h });
      expect(lotAreaRatio(st, w, h), st).toBe(1);
      expect(lotCapacityMult(st, w, h), st).toBe(1);
    }
  });

  it('does not inflate jobs, goods, or desirability jobAccess by raw footprint area', () => {
    const { world, civ } = makeSoloWorld(3);
    for (let y = 56; y <= 68; y++) {
      for (let x = 56; x <= 72; x++) {
        world.tiles[y][x].ownerCivId = civ.id;
      }
    }
    placeLot(world, civ.id, 58, 59, 'town_hall', { waterPipe: true });
    placeLot(world, civ.id, 59, 59, 'aqueduct', { waterPipe: true });
    placeLot(world, civ.id, 60, 59, 'power_plant', { waterPipe: true });
    for (let x = 57; x <= 68; x++) {
      placeLot(world, civ.id, x, 60, 'road', { waterPipe: true });
    }
    placeLot(world, civ.id, 57, 61, 'house', { waterPipe: true });

    const baseRep = evaluateCitySystems(world).get(civ.id)!;

    for (const { st, w, h, expectedGoodsDemand } of FIXED_ATTRACTION_CASES) {
      placeLot(world, civ.id, 61, 61, st, { w, h, waterPipe: true });
      const rep = evaluateCitySystems(world).get(civ.id)!;
      expect(rep.jobsAvailable - baseRep.jobsAvailable, `${st} jobs`).toBe(jobsProvidedBy(st, 1));
      expect(rep.goodsDemanded - baseRep.goodsDemanded, `${st} goodsDemanded`).toBe(expectedGoodsDemand);
      clearRect(world, 61, 61, w, h, civ.id);
    }

    // Native 2x2 cargo_seaport also gets 1x goods production (not 4.4x raw-area multiplier)
    placeLot(world, civ.id, 61, 61, 'cargo_seaport', { w: 2, h: 2, waterPipe: true });
    const portRep = evaluateCitySystems(world).get(civ.id)!;
    const goodsDelta = portRep.goodsProduced - baseRep.goodsProduced;
    expect(goodsDelta).toBeCloseTo(7 * 1.18, 1);
    expect(goodsDelta).toBeLessThan(15);
    clearRect(world, 61, 61, 2, 2, civ.id);

    // Desirability jobAccess uses lotAreaRatio (4x4 zoo = 10 jobs, matching two 1x1 Lv2 markets = 10 jobs, not 200)
    const probe = world.tiles[61][66];
    world.totalTicks = 10;
    placeLot(world, civ.id, 61, 61, 'zoo', { w: 4, h: 4 });
    const zooJobAccess = readDesirabilityInputs(world, probe, 'residential').jobAccess;
    clearRect(world, 61, 61, 4, 4, civ.id);

    world.totalTicks = 11;
    placeLot(world, civ.id, 61, 61, 'market', { level: 2 }); // 5 jobs
    placeLot(world, civ.id, 62, 61, 'market', { level: 2 }); // 5 jobs (total 10)
    const tenJobsAccess = readDesirabilityInputs(world, probe, 'residential').jobAccess;
    expect(zooJobAccess).toBe(tenJobsAccess);
  });

  it('uses 1x lotAreaRatio on tourism leisureVenuePower inside a tourism_leisure district', () => {
    const { world, civ } = makeSoloWorld(3);
    const dist = addDistrict(world, civ.id, 1, 'tourism_leisure');

    const expectedLeisureGold: ReadonlyArray<[StructureType, number]> = [
      ['beach_resort', Number(((1.5 * 1.05 + 1.8) * 1.1).toFixed(2))], // 3.71 (Spring beach wave ×1.05; 1x lotAreaRatio)
      ['zoo', Number(((2.0 + 1.8) * 1.1).toFixed(2))], // 4.18 (buggy 4x4 raw area gave 17.55)
      ['theme_park_gate', Number((1.8 * 1.1).toFixed(2))], // 1.98 (buggy 3x3 gave 9.11)
      ['roller_coaster', Number((1.8 * 1.1).toFixed(2))], // 1.98 (buggy 4x4 gave 15.35)
      ['neon_casino', Number((NIGHTLIFE_VENUE_DEFS.neon_casino.nightlifeGold * 0.45 * 1.1).toFixed(2))],
    ];

    for (const [st, expectedGold] of expectedLeisureGold) {
      const dims = getFixedMultiTileDims(st)!;
      const primary = placeLot(world, civ.id, 30, 30, st, { w: dims.w, h: dims.h, districtId: dist.id });
      const owned: Tile[] = [];
      for (let dy = 0; dy < dims.h; dy++) {
        for (let dx = 0; dx < dims.w; dx++) owned.push(world.tiles[30 + dy][30 + dx]);
      }
      const report = evaluateCivTourism(world, civ, {
        ownedTiles: owned,
        borderConnections: [],
        transitLines: [],
        ferryLinesCount: 0,
        avgCrime: 0,
      });
      expect(report.leisureDistrictGold, `${st} leisureDistrictGold`).toBeCloseTo(expectedGold, 2);
      expect(primary.structure).toBe(st);
      clearRect(world, 30, 30, dims.w, dims.h, null);
    }
  });

  it('does not apply 6.76x/11.8x raw-area multipliers to gold yields, and tpAttendanceMult skips campsite/beach_resort/zoo', () => {
    const { world, civ } = makeSoloWorld(3);
    const sys = makeStubSys(civ.id);
    const baseGold = computeEconomyBreakdown(world, civ, sys).goldPerTick;

    for (const { st, w, h, maxGoldDelta } of FIXED_ATTRACTION_CASES) {
      placeLot(world, civ.id, 40, 40, st, { w, h });
      const withGold = computeEconomyBreakdown(world, civ, sys).goldPerTick;
      const delta = withGold - baseGold;
      expect(delta, `${st} gold delta should be positive`).toBeGreaterThan(0);
      expect(delta, `${st} gold delta should reflect 1x not 6.76x/11.8x`).toBeLessThan(maxGoldDelta);
      clearRect(world, 40, 40, w, h, null);
    }

    // Place ONLY campsite + beach_resort + zoo (non-theme-park leisure)
    placeLot(world, civ.id, 30, 30, 'campsite');
    placeLot(world, civ.id, 35, 30, 'beach_resort', { w: 3, h: 3 });
    placeLot(world, civ.id, 42, 30, 'zoo', { w: 4, h: 4 });

    const makeSynergy = (attendanceMult: number) => ({
      tier: 3 as const,
      tierLabel: 'Grand Resort Kingdom',
      attractionsCount: 0,
      distinctKinds: 0,
      clustersCount: 0,
      attendanceMult,
      tourismGoldBonus: 0,
      landValueBonus: 0,
      happinessBonus: 0,
      transitRidershipPct: 0,
      commercialSpilloverPct: 0,
    });

    civ.themeParkSynergy = makeSynergy(1.0);
    const nonTpAt1 = computeEconomyBreakdown(world, civ, sys).goldPerTick;
    civ.themeParkSynergy = makeSynergy(2.0);
    const nonTpAt2 = computeEconomyBreakdown(world, civ, sys).goldPerTick;
    expect(nonTpAt2).toBe(nonTpAt1);

    // Add a real theme park attraction: now tpAttendanceMult scales theme park gold (and clamps at 2.0)
    placeLot(world, civ.id, 50, 30, 'roller_coaster', { w: 4, h: 4 });
    civ.themeParkSynergy = makeSynergy(1.0);
    const withRideAt1 = computeEconomyBreakdown(world, civ, sys).goldPerTick;
    civ.themeParkSynergy = makeSynergy(2.0);
    const withRideAt2 = computeEconomyBreakdown(world, civ, sys).goldPerTick;
    civ.themeParkSynergy = makeSynergy(3.5);
    const withRideAt35 = computeEconomyBreakdown(world, civ, sys).goldPerTick;

    expect(withRideAt2).toBeGreaterThan(withRideAt1 + 6);
    expect(withRideAt35).toBe(withRideAt2);
  });
});

// ---------------------------------------------------------------------------
// 2. Multi-tile campus_dorm primary-only housing
// ---------------------------------------------------------------------------
describe('2. Multi-tile campus_dorm primary-only housing', () => {
  it.each([
    { label: '2x2', w: 2, h: 2, mult: 1 + 3 * 0.45 },
    { label: '3x3', w: 3, h: 3, mult: 1 + 8 * 0.45 },
  ])('$label campus_dorm counts housing only on primary cell with full capacity', ({ w, h, mult }) => {
    const { world, civ } = makeSoloWorld(3);
    const ox = 40;
    const oy = 40;
    const primary = placeLot(world, civ.id, ox, oy, 'campus_dorm', { w, h });
    const expectedCap = Math.round(STRUCTURE_DEFS.campus_dorm.housing * mult);

    expect(countsTowardHousing(primary)).toBe(true);
    expect(tileHousingCapacity(primary)).toBe(expectedCap);

    let secondaryCount = 0;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (dx === 0 && dy === 0) continue;
        secondaryCount++;
        const sec = world.tiles[oy + dy][ox + dx];
        expect(countsTowardHousing(sec), `secondary (${dx},${dy})`).toBe(false);
        expect(tileHousingCapacity(sec), `secondary cap (${dx},${dy})`).toBe(0);
      }
    }
    expect(secondaryCount).toBe(w * h - 1);

    // Desirability housing grid & world pop cap both see primary-only capacity (no extra area multiplier)
    world.totalTicks = 20 + w;
    expect(housingAround(world, ox, oy, 3)).toBe(expectedCap);

    world.recalculatePopAndCap();
    const capWithDorm = civ.housingCap;
    clearRect(world, ox, oy, w, h, civ.id);
    world.recalculatePopAndCap();
    expect(capWithDorm - civ.housingCap).toBe(expectedCap);
  });
});

// ---------------------------------------------------------------------------
// 3. Tier-2 zoning stability
// ---------------------------------------------------------------------------
describe('3. Tier-2 zoning stability', () => {
  const TIER3_FORBIDDEN: ReadonlySet<StructureType> = new Set([
    'office_tower',
    'data_center',
    'emporium',
    'factory',
    'auto_plant',
    'electronics_plant',
  ]);

  it('pickArchetypeForZone at tier 2 never spawns Tier-3 structures across eras 1..5 in standard or tech_office districts', () => {
    const { world, civ } = makeSoloWorld(3);
    const techDist = addDistrict(world, civ.id, 1, 'tech_office');
    const tourismDist = addDistrict(world, civ.id, 2, 'tourism_leisure');
    const nightlifeDist = addDistrict(world, civ.id, 3, 'nightlife_quarter');
    civ.educationLevel = 95;
    civ.ordinances = { ...civ.ordinances, night_markets: true };

    const t = world.tiles[40][40];
    t.ownerCivId = civ.id;
    t.powered = true;
    t.watered = true;
    t.roadConnected = true;
    t.landValue = 85;

    const zones: ReadonlyArray<'commercial' | 'industrial'> = ['commercial', 'industrial'];
    const eras: ReadonlyArray<number> = [1, 2, 3, 4, 5];
    const districtIds: ReadonlyArray<number | null> = [null, techDist.id, tourismDist.id, nightlifeDist.id];

    for (const era of eras) {
      civ.era = era as EraId;
      for (const zone of zones) {
        const highDes: Desirability = {
          zone,
          score: 92,
          tier: 3,
          factors: [],
          inputs: {
            landValue: 88,
            pollution: 0,
            noise: 0,
            crime: 0,
            blight: 0,
            transit: 90,
            education: 90,
            health: 90,
            police: 90,
            fire: 90,
            jobAccess: 90,
            customerAccess: 90,
            workerAccess: 90,
            freightAccess: 90,
            demand: 90,
            mood: 80,
            traffic: 10,
            amenity: 80,
          },
        };
        const lowDes: Desirability = {
          ...highDes,
          score: 25,
          tier: 1,
          inputs: {
            ...highDes.inputs,
            landValue: 30,
            transit: 10,
            customerAccess: 10,
            freightAccess: 10,
            workerAccess: 10,
          },
        };
        for (const des of [highDes, lowDes]) {
          for (const districtId of districtIds) {
            t.zone = zone;
            t.zoneDensity = 2;
            t.districtId = districtId;
            for (let step = 0; step < 100; step++) {
              const roll = step / 100;
              const picked = pickArchetypeForZone(world, t, zone, 2, des, undefined, () => roll);
              const where = `era=${era} zone=${zone} district=${districtId} des=${des.score} roll=${roll}`;
              expect(TIER3_FORBIDDEN.has(picked), `${where} spawned ${picked}`).toBe(false);
              expect(getStructureDensityTier(picked), `${where} picked=${picked} density tier`).toBeLessThanOrEqual(2);
              // The picker's pool and the redevelopment validator must agree, or the lot churns.
              expect(
                isArchetypeValidForZoneTier(world, t, picked, zone, 2),
                `${where} picked ${picked} but the validator rejects it at tier 2`
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('isArchetypeValidForZoneTier agrees with Tier-2 pools during processZonesForCiv redevelopment', () => {
    const { world, civ } = makeSoloWorld(3);
    const techDist = addDistrict(world, civ.id, 1, 'tech_office');
    civ.educationLevel = 95;
    civ.population = 120;

    // Powered, watered road spine with freight & workforce so Tier-2 desirability is strong
    placeLot(world, civ.id, 40, 40, 'town_hall', { waterPipe: true });
    placeLot(world, civ.id, 41, 40, 'aqueduct', { waterPipe: true });
    placeLot(world, civ.id, 42, 40, 'power_plant', { waterPipe: true });
    placeLot(world, civ.id, 43, 40, 'freight_depot', { w: 2, h: 1, waterPipe: true });
    placeLot(world, civ.id, 45, 40, 'warehouse', { waterPipe: true });
    placeLot(world, civ.id, 46, 40, 'apartment', { waterPipe: true });
    placeLot(world, civ.id, 47, 40, 'apartment', { waterPipe: true });
    placeLot(world, civ.id, 48, 40, 'apartment', { waterPipe: true });
    placeLot(world, civ.id, 49, 40, 'apartment', { waterPipe: true });
    for (let x = 40; x <= 56; x++) {
      placeLot(world, civ.id, x, 41, 'road', { waterPipe: true });
    }

    const setupZoneLot = (
      x: number,
      y: number,
      zone: 'commercial' | 'industrial',
      st: StructureType,
      districtId: number | null,
      zoneDensity: 1 | 2 | 3 = 2
    ): Tile => {
      const lot = placeLot(world, civ.id, x, y, st, { districtId, waterPipe: true });
      lot.zone = zone;
      lot.zoneDensity = zoneDensity;
      lot.landValue = zone === 'industrial' ? 58 : 78;
      lot.transitCoverage = 80;
      lot.builtYear = world.paceYear; // within decline grace so only redevelopment / validity acts
      return lot;
    };

    // Saturate Tier-1 industrial share in cityMix so lotTierDemand strongly selects Tier-2 for industrial lots
    const tier1Fillers: Tile[] = [];
    for (let i = 0; i < 10; i++) {
      tier1Fillers.push(setupZoneLot(70 + i, 42, 'industrial', 'workshop', null, 1));
    }

    // In a Tier-2 tech_office industrial district:
    // - business_park IS valid (preserved despite cross-zone commercial category)
    // - office_tower and data_center are NO LONGER valid at Tier 2 (redeveloped to Tier-2 structures)
    const techBp = setupZoneLot(42, 42, 'industrial', 'business_park', techDist.id);
    const techOffice = setupZoneLot(44, 42, 'industrial', 'office_tower', techDist.id);
    const techDc = setupZoneLot(46, 42, 'industrial', 'data_center', techDist.id);

    // Tier-2 standard industrial & commercial lots with valid Tier-2 buildings stay stable,
    // while a Tier-1 farm on a Tier-2 industrial lot promotes into a Tier-2 (never Tier-3) structure.
    const stdComValid = setupZoneLot(48, 42, 'commercial', 'showroom', null);
    const stdIndValid = setupZoneLot(50, 42, 'industrial', 'logistics_hub', null);
    const stdIndUpgrade = setupZoneLot(52, 42, 'industrial', 'farm', null);

    world.totalTicks = 50;
    const demand = { residential: 90, commercial: 90, industrial: 90 };
    expect(computeDesirability(world, techBp, 'industrial', demand).tier).toBeGreaterThanOrEqual(2);

    const zonedLots = [...tier1Fillers, techBp, techOffice, techDc, stdComValid, stdIndValid, stdIndUpgrade];
    const habitTiles: Tile[] = [...zonedLots];
    for (let x = 40; x <= 56; x++) habitTiles.push(world.tiles[41][x]);

    processZonesForCiv(world, civ, demand, habitTiles, zonedLots);

    // Valid Tier-2 archetypes remain intact
    expect(techBp.structure).toBe('business_park');
    expect(stdComValid.structure).toBe('showroom');
    expect(stdIndValid.structure).toBe('logistics_hub');

    // Tier-3 structures on Tier-2 tech_office industrial lots were rejected & replaced by Tier-2 structures
    expect(TIER3_FORBIDDEN.has(techOffice.structure)).toBe(false);
    expect(getStructureDensityTier(techOffice.structure)).toBeLessThanOrEqual(2);
    expect(TIER3_FORBIDDEN.has(techDc.structure)).toBe(false);
    expect(getStructureDensityTier(techDc.structure)).toBeLessThanOrEqual(2);

    // Tier-1 farm promoted to Tier 2 never spawns Tier-3 factory/auto_plant/electronics_plant
    expect(stdIndUpgrade.structure).not.toBe('farm');
    expect(TIER3_FORBIDDEN.has(stdIndUpgrade.structure)).toBe(false);
    expect(getStructureDensityTier(stdIndUpgrade.structure)).toBeLessThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// 4. Drag-sized power_plant and substation
// ---------------------------------------------------------------------------
describe('4. Drag-sized power_plant and substation', () => {
  it('2x2 power_plant produces >3x MW of 1x1 and radiates wirelessly farther than 4 tiles', () => {
    const { world, civ } = makeSoloWorld(3);

    for (let y = 30; y <= 52; y++) {
      for (let x = 30; x <= 52; x++) {
        world.tiles[y][x].ownerCivId = civ.id;
      }
    }

    // 1x1 power_plant baseline
    const p1 = placeLot(world, civ.id, 40, 40, 'power_plant', { w: 1, h: 1 });
    const units1 = powerPlantLotUnits(p1);
    const mw1 = powerSourceCapacityMw(world, civ, p1);
    expect(powerWirelessRadius(p1)).toBe(4);

    evaluateCitySystems(world);
    const cap1 = civ.utilityPeakReport!.effectivePowerCap;
    // Measure westward from origin x=40 so footprint width doesn't mask wireless radius
    expect(world.tiles[40][36].powered).toBe(true); // 4 tiles west: in range of 1x1
    expect(world.tiles[40][35].powered).toBe(false); // 5 tiles west: out of range of 1x1

    // Replace with 2x2 power_plant at the same origin
    clearRect(world, 40, 40, 1, 1, civ.id);
    const p2 = placeLot(world, civ.id, 40, 40, 'power_plant', { w: 2, h: 2 });
    expect(powerPlantLotUnits(p2)).toBeGreaterThan(3 * units1);
    expect(powerSourceCapacityMw(world, civ, p2)).toBeGreaterThan(3 * mw1);
    expect(powerWirelessRadius(p2)).toBeGreaterThan(4);

    world.totalTicks++;
    evaluateCitySystems(world);
    const cap2 = civ.utilityPeakReport!.effectivePowerCap;
    expect(cap2).toBeGreaterThan(3 * cap1);
    expect(world.tiles[40][35].powered).toBe(true); // 5 tiles west: powered by 2x2 wireless radius!
  });

  it('2x2 substation gives >12% surge buffer (capped at 48%) with substationCount=1 and radiates >6 tiles', () => {
    const { world, civ } = makeSoloWorld(3);

    for (let y = 25; y <= 55; y++) {
      for (let x = 25; x <= 55; x++) {
        world.tiles[y][x].ownerCivId = civ.id;
      }
    }

    // Power plant at (30, 40) feeds a road line to (39, 40), energizing substation at (40, 40)
    placeLot(world, civ.id, 30, 40, 'power_plant', { w: 1, h: 1 });
    for (let x = 31; x <= 39; x++) {
      placeLot(world, civ.id, x, 40, 'road');
    }

    // 1x1 substation baseline
    const s1 = placeLot(world, civ.id, 40, 40, 'substation', { w: 1, h: 1 });
    expect(substationLotUnits(s1)).toBe(1);
    expect(powerWirelessRadius(s1)).toBe(6);

    const peak1 = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 1000,
      powerDemand: 500,
      powerPlants: 1,
      buildingsTotal: 10,
      powerStageActive: true,
    });
    expect(peak1.substationCount).toBe(1);
    expect(peak1.substationBufferBonusPct).toBe(12);

    evaluateCitySystems(world);
    // Measure northward from north edge y=40 (road at x=39 only radiates to y=37)
    expect(world.tiles[34][40].powered).toBe(true); // 6 tiles north: in range of 1x1 substation
    expect(world.tiles[33][40].powered).toBe(false); // 7 tiles north: out of range of 1x1 substation

    // Replace with 2x2 substation at the same origin
    clearRect(world, 40, 40, 1, 1, civ.id);
    const s2 = placeLot(world, civ.id, 40, 40, 'substation', { w: 2, h: 2 });
    expect(substationLotUnits(s2)).toBeGreaterThan(3);
    expect(powerWirelessRadius(s2)).toBeGreaterThan(6);

    const peak2 = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 1000,
      powerDemand: 500,
      powerPlants: 1,
      buildingsTotal: 10,
      powerStageActive: true,
    });
    expect(peak2.substationCount).toBe(1);
    expect(peak2.substationBufferBonusPct).toBeGreaterThan(12);
    expect(peak2.substationBufferBonusPct).toBeLessThanOrEqual(48);

    world.totalTicks++;
    evaluateCitySystems(world);
    expect(civ.utilityPeakReport!.substationCount).toBe(1);
    expect(civ.utilityPeakReport!.substationBufferBonusPct).toBeGreaterThan(12);
    expect(civ.utilityPeakReport!.substationBufferBonusPct).toBeLessThanOrEqual(48);
    expect(world.tiles[33][40].powered).toBe(true); // 7 tiles north: powered by 2x2 substation!

    // A 3x3 substation hits the 48% cap while remaining a single substation building
    clearRect(world, 40, 40, 2, 2, civ.id);
    placeLot(world, civ.id, 40, 40, 'substation', { w: 3, h: 3 });
    const peak3 = evaluateUtilityPeakCrises(world, civ, {
      basePowerCapacity: 1000,
      powerDemand: 500,
      powerPlants: 1,
      buildingsTotal: 10,
      powerStageActive: true,
    });
    expect(peak3.substationCount).toBe(1);
    expect(peak3.substationBufferBonusPct).toBe(48);
  });
});

// ---------------------------------------------------------------------------
// 5. Ecosystem, closure, workforce & tourism wiring
// ---------------------------------------------------------------------------
describe('5. Ecosystem, closure, workforce & tourism wiring', () => {
  it('isClosableBusiness returns true for all 7 specialty industrial processors and false for logistics_hub/warehouse/farm', () => {
    const closableProcessors: readonly StructureType[] = [
      'food_plant',
      'brewery',
      'furniture_mill',
      'textile_plant',
      'electronics_plant',
      'pharma_lab',
      'auto_plant',
    ];
    for (const st of closableProcessors) {
      expect(isClosableBusiness(st), `${st} should be closable`).toBe(true);
    }

    const nonClosable: readonly StructureType[] = ['logistics_hub', 'warehouse', 'farm'];
    for (const st of nonClosable) {
      expect(isClosableBusiness(st), `${st} should NOT be closable`).toBe(false);
    }
  });

  it('logistics_hub enables hasLogisticsHub in evaluateBusinessEcosystem, and business_park/data_center act as office anchors & stock_exchange unlock', () => {
    const { world, civ } = makeSoloWorld(3);

    // Long-distance farm -> food_plant B2B link (Manhattan distance 35 > 24)
    placeLot(world, civ.id, 10, 20, 'farm');
    placeLot(world, civ.id, 44, 20, 'road');
    const foodPlant = placeLot(world, civ.id, 45, 20, 'food_plant');
    // A street joins them, with a side street to where the hub goes: goods only travel where freight can go
    for (let x = 10; x <= 45; x++) placeLot(world, civ.id, x, 21, 'road');
    for (let y = 22; y <= 24; y++) placeLot(world, civ.id, 20, y, 'road');

    const ecoNoHub = evaluateBusinessEcosystem(world.tiles, civ);
    expect(ecoNoHub.report.b2bMatchedProcessors).toBe(0);
    expect(ecoNoHub.tileBonuses.get(foodPlant)!.outputMult).toBe(1);

    placeLot(world, civ.id, 20, 25, 'logistics_hub');
    const ecoWithHub = evaluateBusinessEcosystem(world.tiles, civ);
    expect(ecoWithHub.report.b2bMatchedProcessors).toBeGreaterThanOrEqual(1);
    expect(ecoWithHub.tileBonuses.get(foodPlant)!.outputMult).toBeGreaterThan(1.0);
    expect(ecoWithHub.tileBonuses.get(foodPlant)!.note).toContain('B2B Linked');

    // Office anchor footfall for nearby hospitality (bistro at (70, 70))
    placeLot(world, civ.id, 69, 70, 'road');
    const bistro = placeLot(world, civ.id, 70, 70, 'bistro');
    const ecoBeforeOffice = evaluateBusinessEcosystem(world.tiles, civ);
    expect(ecoBeforeOffice.report.hospitalityFootfallBonusPct).toBe(0);

    placeLot(world, civ.id, 72, 70, 'business_park');
    const ecoWithBp = evaluateBusinessEcosystem(world.tiles, civ);
    expect(ecoWithBp.report.hospitalityFootfallBonusPct).toBe(10);
    expect(ecoWithBp.tileBonuses.get(bistro)!.note).toContain('Offices');

    clearRect(world, 72, 70, 1, 1, null);
    placeLot(world, civ.id, 72, 70, 'data_center');
    const ecoWithDc = evaluateBusinessEcosystem(world.tiles, civ);
    expect(ecoWithDc.report.hospitalityFootfallBonusPct).toBe(10);
    expect(ecoWithDc.tileBonuses.get(bistro)!.note).toContain('Offices');

    // Stock Exchange unlock counts business_park and data_center toward the 4-building financial threshold
    civ.era = 3;
    civ.gold = 50; // below 220 treasury shortcut
    world.infiniteMana = false;
    // Currently 1 data_center at (72, 70) -> locked (1/4)
    expect(getLandmarkUnlockStatus(world, civ, 'stock_exchange').unlocked).toBe(false);

    placeLot(world, civ.id, 73, 70, 'business_park');
    placeLot(world, civ.id, 74, 70, 'business_park');
    expect(getLandmarkUnlockStatus(world, civ, 'stock_exchange').unlocked).toBe(false); // 3/4

    placeLot(world, civ.id, 75, 70, 'data_center');
    expect(getLandmarkUnlockStatus(world, civ, 'stock_exchange').unlocked).toBe(true); // 4/4
  });

  it('data_center, pharma_lab, and electronics_plant are in HIGH_ERA_STAFFING_STRUCTURES and bottleneck without scholars/artisans', () => {
    expect(HIGH_ERA_STAFFING_STRUCTURES).toContain('data_center');
    expect(HIGH_ERA_STAFFING_STRUCTURES).toContain('pharma_lab');
    expect(HIGH_ERA_STAFFING_STRUCTURES).toContain('electronics_plant');

    const { world, civ } = makeSoloWorld(3);
    civ.population = 60;
    const dc = placeLot(world, civ.id, 40, 40, 'data_center');
    const pharma = placeLot(world, civ.id, 42, 40, 'pharma_lab');
    const elec = placeLot(world, civ.id, 44, 40, 'electronics_plant');
    const owned = [dc, pharma, elec];

    // No schools/universities/workshops -> 0 scholars & 0 artisans -> all 3 trigger bottlenecks
    const starved = evaluateCivWorkforceAndDemographics(
      world,
      civ,
      {
        schools: 0,
        workshops: 0,
        academies: 0,
        universities: 0,
        domes: 0,
        spaceports: 0,
        officeCount: 0,
        mageTowers: 0,
        dataCenters: 1,
        pharmaLabs: 1,
        electronicsPlants: 1,
        avgLandValue: 50,
        avgPollution: 0,
        avgCrime: 0,
        transitPct: 0,
        effHealth: 80,
      },
      owned
    );

    for (const st of ['data_center', 'pharma_lab', 'electronics_plant'] as const) {
      const entry = starved.workforceTiers.staffingBottlenecks.find((e) => e.structure === st);
      expect(entry, st).toBeDefined();
      expect(entry!.buildingCount).toBe(1);
      expect(entry!.requiredScholars).toBeGreaterThan(0);
      expect(entry!.requiredArtisans).toBeGreaterThan(0);
      expect(entry!.bottlenecked, `${st} should bottleneck when untrained`).toBe(true);
      expect(entry!.staffingRatio, `${st} staffingRatio`).toBeLessThan(1);
    }

    // End-to-end check via evaluateCitySystems picks up all 3 structures too
    const rep = evaluateCitySystems(world).get(civ.id)!;
    for (const st of ['data_center', 'pharma_lab', 'electronics_plant'] as const) {
      const entry = rep.workforceTiers!.staffingBottlenecks.find((e) => e.structure === st)!;
      expect(entry.buildingCount).toBe(1);
      expect(entry.bottlenecked).toBe(true);
    }

    // Adding ample schools + universities clears all 3 bottlenecks
    civ.population = 200;
    const staffed = evaluateCivWorkforceAndDemographics(
      world,
      civ,
      {
        schools: 4,
        workshops: 2,
        academies: 2,
        universities: 3,
        domes: 0,
        spaceports: 0,
        officeCount: 0,
        mageTowers: 0,
        dataCenters: 1,
        pharmaLabs: 1,
        electronicsPlants: 1,
        avgLandValue: 60,
        avgPollution: 0,
        avgCrime: 0,
        transitPct: 0,
        effHealth: 85,
      },
      owned
    );
    for (const st of ['data_center', 'pharma_lab', 'electronics_plant'] as const) {
      const entry = staffed.workforceTiers.staffingBottlenecks.find((e) => e.structure === st)!;
      expect(entry.bottlenecked, `${st} should clear once trained`).toBe(false);
      expect(entry.staffingRatio).toBe(1);
    }
  });

  it('art_museum and natural_history_museum curate up to 3 artifacts & boost appeal, and arena drives event & tourism appeal', () => {
    expect(isCuratableMuseum('art_museum')).toBe(true);
    expect(isCuratableMuseum('natural_history_museum')).toBe(true);
    expect(CURATION_SLOTS_PER_LANDMARK).toBe(3);
    expect(isEventVenue('arena')).toBe(true);

    const { world, civ } = makeSoloWorld(3);
    const baseAppeal = evaluateCivTourism(world, civ, {
      ownedTiles: [],
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    }).culturalAppealScore;
    expect(baseAppeal).toBe(0);

    // Place 2x2 art_museum and 2x2 natural_history_museum
    placeLot(world, civ.id, 30, 30, 'art_museum', { w: 2, h: 2 });
    placeLot(world, civ.id, 35, 30, 'natural_history_museum', { w: 2, h: 2 });

    const arch = ensureCivArchaeology(civ);
    arch.artifacts = [
      makeArtifact('a1', 'imperial_civic'),
      makeArtifact('a2', 'imperial_civic'),
      makeArtifact('a3', 'imperial_civic'),
      makeArtifact('a4', 'sunken_maritime'),
      makeArtifact('n1', 'ancient_solar'),
      makeArtifact('n2', 'ancient_solar'),
      makeArtifact('n3', 'ancient_solar'),
      makeArtifact('n4', 'arcane_astral'),
    ];

    // Art museum accepts 3 artifacts, rejects the 4th
    expect(slotArtifactInWorld(world, civ.id, 'a1', 30, 30)).toBe(true);
    expect(slotArtifactInWorld(world, civ.id, 'a2', 31, 30)).toBe(true); // secondary cell resolves to anchor
    expect(slotArtifactInWorld(world, civ.id, 'a3', 30, 31)).toBe(true);
    expect(slotArtifactInWorld(world, civ.id, 'a4', 30, 30)).toBe(false);

    // Natural history museum accepts 3 artifacts, rejects the 4th
    expect(slotArtifactInWorld(world, civ.id, 'n1', 35, 30)).toBe(true);
    expect(slotArtifactInWorld(world, civ.id, 'n2', 36, 31)).toBe(true);
    expect(slotArtifactInWorld(world, civ.id, 'n3', 35, 31)).toBe(true);
    expect(slotArtifactInWorld(world, civ.id, 'n4', 35, 30)).toBe(false);

    const artSlot = civ.archaeology!.slots.find((s) => s.structure === 'art_museum');
    const natSlot = civ.archaeology!.slots.find((s) => s.structure === 'natural_history_museum');
    expect(artSlot?.capacity).toBe(3);
    expect(artSlot?.slottedArtifactIds).toHaveLength(3);
    expect(natSlot?.capacity).toBe(3);
    expect(natSlot?.slottedArtifactIds).toHaveLength(3);
    expect(civ.archaeology!.totalLoreBonus).toBeGreaterThan(0);

    const museumTiles: Tile[] = [
      world.tiles[30][30],
      world.tiles[30][31],
      world.tiles[31][30],
      world.tiles[31][31],
      world.tiles[30][35],
      world.tiles[30][36],
      world.tiles[31][35],
      world.tiles[31][36],
    ];
    const museumTourism = evaluateCivTourism(world, civ, {
      ownedTiles: museumTiles,
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    // Both museums (+19 each) + curated artifacts & themed sets boost appeal significantly
    expect(museumTourism.culturalAppealScore).toBeGreaterThan(baseAppeal + 50);

    // Arena boosts tourism appeal, nightlife gold, and registers as an event venue in prepareEventSurgesForCitySystems
    const { world: arenaWorld, civ: arenaCiv } = makeSoloWorld(3);
    arenaWorld.dayTime = 0.0; // night so nightlifeGold > 0
    arenaWorld.totalTicks = 12;
    const arenaTile = placeLot(arenaWorld, arenaCiv.id, 40, 40, 'arena');
    placeLot(arenaWorld, arenaCiv.id, 39, 40, 'road');

    const arenaTourism = evaluateCivTourism(arenaWorld, arenaCiv, {
      ownedTiles: [arenaTile],
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 0,
    });
    expect(arenaTourism.culturalAppealScore).toBeGreaterThanOrEqual(16);
    expect(arenaTourism.nightlifeGold).toBeGreaterThan(0);

    prepareEventSurgesForCitySystems(arenaWorld, arenaWorld.tiles, [], [arenaTile]);
    expect(arenaCiv.tourism!.activeEventSurges.some((v) => v.structure === 'arena')).toBe(true);

    // Also verify rival civ path in prepareEventSurgesForCitySystems accepts arena
    const rival = arenaWorld.civs.find((c) => c.id !== arenaWorld.chosenCivId)!;
    rival.isAlive = true;
    const rivalArena = placeLot(arenaWorld, rival.id, 50, 50, 'arena');
    prepareEventSurgesForCitySystems(arenaWorld, arenaWorld.tiles, [], [arenaTile, rivalArena]);
    expect(rival.tourism!.activeEventSurges.some((v) => v.structure === 'arena')).toBe(true);
  });

  it('multi-cluster evaluateThemeParkSynergy applies 35% secondary diminishing returns, 36 G/t cap, and <=2.0 attendanceMult', () => {
    const buildCluster = (baseX: number, baseY: number, coasterArchetype?: string): ThemeParkLotInfo[] => [
      makeTpLot(baseX, baseY, 'theme_park_gate'),
      makeTpLot(baseX + 4, baseY, 'roller_coaster', coasterArchetype),
      makeTpLot(baseX, baseY + 4, 'ferris_wheel'),
      makeTpLot(baseX + 4, baseY + 4, 'water_park'),
    ];

    // Single Tier-3 cluster yields exact 20 tourism gold bonus and 1.75 attendanceMult
    const single = evaluateThemeParkSynergy(buildCluster(10, 10));
    expect(single.summary.tier).toBe(3);
    expect(single.summary.clustersCount).toBe(1);
    expect(single.summary.tourismGoldBonus).toBe(THEME_PARK_TIER_EFFECTS[3].tourismGoldBonus);
    expect(single.summary.tourismGoldBonus).toBe(20);
    expect(single.summary.attendanceMult).toBe(1.75);

    // Two separated Tier-3 clusters: 20 + round(20 * 0.35) = 27
    const two = evaluateThemeParkSynergy([...buildCluster(10, 10), ...buildCluster(40, 10)]);
    expect(two.summary.clustersCount).toBe(2);
    expect(two.summary.tourismGoldBonus).toBe(27);

    // Four separated Tier-3 clusters: 20 + 7 + 7 + 7 = 41 -> capped at 36
    const four = evaluateThemeParkSynergy([
      ...buildCluster(10, 10),
      ...buildCluster(40, 10),
      ...buildCluster(70, 10),
      ...buildCluster(100, 10),
    ]);
    expect(four.summary.clustersCount).toBe(4);
    expect(four.summary.tourismGoldBonus).toBe(36);

    // Stacked Tier-3 (1.75) + 5-star studio (+0.25) + 3 custom coaster archetypes (+0.12) = 2.12 -> capped at 2.0
    const mini5: ThemeParkMiniGameData = {
      stars: 5,
      rating: 95,
      coasterClosed: true,
    } as unknown as ThemeParkMiniGameData;
    const stacked = evaluateThemeParkSynergy(
      [
        ...buildCluster(10, 10, 'hyper'),
        makeTpLot(20, 10, 'roller_coaster', 'wooden'),
        makeTpLot(26, 10, 'roller_coaster', 'inverted'),
      ],
      mini5
    );
    expect(stacked.summary.attendanceMult).toBe(2.0);
    expect(stacked.summary.attendanceMult).toBeLessThanOrEqual(2.0);
  });

  it('NON_JOB_STRUCTS yields 0 jobs for ruins, campus non-work buildings, and passive utility structures', () => {
    const zeroJobStructs: readonly StructureType[] = [
      'ruins',
      'campus_dorm',
      'campus_quad',
      'campus_field',
      'water_tower',
      'substation',
      'wind_turbine',
      'solar_farm',
    ];
    for (const st of zeroJobStructs) {
      for (const level of [1, 2, 3]) {
        expect(jobsProvidedBy(st, level), `${st} lv${level}`).toBe(0);
      }
    }
    // Sanity check: staffed power plant still provides jobs
    expect(jobsProvidedBy('power_plant', 1)).toBeGreaterThan(0);
  });
});
