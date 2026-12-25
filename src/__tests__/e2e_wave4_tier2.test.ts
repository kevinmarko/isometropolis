/**
 * Wave 4 Opaque-Box E2E Test Suite — Tier 2: Boundary Value & Negative/Corner Cases (52 Tests)
 *
 * Strictly opaque-box: imports ONLY public simulation/UI entry points and
 * `src/__tests__/support/e2eWave4Harness.ts`.
 * Never accesses `.year` or `.month` on world/sim state (`paceYear`/`paceMonth`/`totalTicks` only).
 */
import { describe, expect, it } from 'vitest';
import { CALENDAR_DEFAULTS, PACE_YEAR_TICKS } from '../sim/calendar.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { computeRegionalCompetition } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { isTransientKind, resetEventsRuntime } from '../sim/events.ts';
import { excavateRuinsTile } from '../sim/tourism.ts';
import { applyFlatTaxRate } from '../sim/macroFinance.ts';
import { withCanonicalTileShape } from '../sim/tileShape.ts';
import { MAP_SIZE, type ArchaeologicalArtifact, type Civilization, type EraId, type Tile, type WorldSnapshot } from '../types.ts';
import {
  assertDemographicsInvariants,
  assertTourismInvariants,
  assertWorkforceInvariants,
  boreTunnelSegment,
  clearRectArena,
  createIsolatedWorld,
  readArchaeology,
  readMigration,
  readTourism,
  roundTripSnapshot,
  seedCompletedLot,
  slotArtifactViaApi,
  stepTicks,
  unslotArtifactViaApi,
  withUiHarness,
} from './support/e2eWave4Harness.ts';

// ---------------------------------------------------------------------------
// Clean Arena Helpers
// ---------------------------------------------------------------------------

const CLEAN_WORLD_CACHE = new Map<string, WorldSnapshot>();
const REUSABLE_ARENA_PRIMARY = new Map<string, WorldState>();
const REUSABLE_ARENA_SECONDARY = new Map<string, WorldState>();

function resetTileFields(t: Tile): void {
  t.elevation = 1;
  t.terrain = 'grass';
  t.ownerCivId = null;
  t.zone = 'none';
  t.zoneDensity = 1;
  t.structure = 'none';
  t.structureEra = 1;
  t.level = 1;
  t.hp = 0;
  t.maxHp = 0;
  t.buildProgress = 100;
  t.roadStyle = undefined;
  t.waterPipe = false;
  t.subwayTunnel = false;
  t.hasSubwayStation = false;
  t.hasRailCrossing = false;
  t.hasOverpass = false;
  t.isTunnel = false;
  t.tunnelTube = undefined;
  t.historic = false;
  t.blockaded = false;
  t.drawbridgeOpen = false;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.roadConnected = false;
  t.powered = false;
  t.watered = false;
  t.missingUtility = 'none';
  t.builtYear = undefined;
  t.districtId = null;
  t.pollution = 0;
  t.crimeRisk = 0;
  t.blightLevel = 0;
  t.wasteLoad = 0;
  t.plagueTimer = 0;
  t.onFire = 0;
  t.transitCoverage = 0;
  t.hasBusStop = false;
  t.manualStopKind = undefined;
  t.transferHub = false;
  t.ruinArtifactSeed = undefined;
  t.excavated = undefined;
  t.eventSurgeLoad = undefined;
}

function resetWorldMetadata(world: WorldState): void {
  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];
  world.weather = [];
  world.invasions = [];
  world.events = [];
  world.chronicle = [];
  world.effects = [];
  resetEventsRuntime(world);
  world.activeDilemma = null;
  world.pendingPetition = null;
  world.paceYear = 1;
  world.paceMonth = 1;
  world.paceYearTicks = CALENDAR_DEFAULTS.paceYearTicks;
  world.totalTicks = 0;
  world.dayTime = 0.35;
  world.autoCycleDay = true;
  world.season = 'Spring';
  world.infiniteMana = false;
  world.setChosenCiv(1);
  for (const civ of world.civs) {
    civ.isAlive = false;
    civ.autoBuild = false;
    civ.era = 1;
    civ.population = 0;
    civ.residents = 0;
    civ.housingCap = 0;
    civ.capital = null;
    civ.cities = [];
    civ.food = 1000;
    civ.wood = 1000;
    civ.stone = 1000;
    civ.gold = 1000;
    civ.knowledge = 800;
    civ.educationLevel = 0;
    civ.health = 85;
    applyFlatTaxRate(civ, 9);
    civ.activeDeals = [];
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
    civ.workforce = undefined;
    civ.demographics = undefined;
    civ.migration = undefined;
    civ.archaeology = undefined;
    civ.tourism = undefined;
    for (const k of Object.keys(civ.relations)) {
      civ.relations[Number(k)] = 'neutral';
    }
  }
}

function clearAllStructuresAndEntities(world: WorldState): void {
  for (const row of world.tiles) {
    for (const t of row) {
      resetTileFields(t);
    }
  }
  resetWorldMetadata(world);
}

function resetArenaSlice(world: WorldState): void {
  for (let y = 10; y <= 105; y++) {
    const row = world.tiles[y];
    for (let x = 10; x <= 140; x++) {
      resetTileFields(row[x]);
    }
  }
  for (const row of world.tiles) {
    for (const t of row) {
      if (t.eventSurgeLoad !== undefined) t.eventSurgeLoad = undefined;
    }
  }
  resetWorldMetadata(world);
}

function createCleanWorld(opts: { rivals?: boolean; seed?: number; fresh?: boolean } = {}): WorldState {
  const rivals = opts.rivals ?? false;
  const seed = opts.seed ?? 2026;
  if (opts.fresh) {
    const key = `clean2:${seed}:${rivals ? 'rivals' : 'solo'}`;
    let snap = CLEAN_WORLD_CACHE.get(key);
    if (!snap) {
      const base = createIsolatedWorld('living_pantheon', seed, { rivals, autoBuild: false });
      clearAllStructuresAndEntities(base);
      snap = base.toSnapshot();
      CLEAN_WORLD_CACHE.set(key, snap);
    }
    const world = new WorldState('living_pantheon', seed, true, { rivals });
    world.restoreFromSnapshot(snap, true);
    world.civs[0].isAlive = true;
    return world;
  }
  const poolKey = `pool2:${seed}`;
  let cached = REUSABLE_ARENA_PRIMARY.get(poolKey);
  if (!cached) {
    cached = createIsolatedWorld('living_pantheon', seed, { rivals: true, autoBuild: false });
    clearAllStructuresAndEntities(cached);
    REUSABLE_ARENA_PRIMARY.set(poolKey, cached);
  } else {
    resetArenaSlice(cached);
  }
  cached.civs[0].isAlive = true;
  return cached;
}

function createCleanPair(opts: { rivals?: boolean; seed?: number; fresh?: boolean } = {}): [WorldState, WorldState] {
  if (opts.fresh) {
    return [createCleanWorld(opts), createCleanWorld(opts)];
  }
  const seed = opts.seed ?? 2026;
  const poolKey = `pool2:${seed}`;
  const first = createCleanWorld(opts);
  let second = REUSABLE_ARENA_SECONDARY.get(poolKey);
  if (!second) {
    second = createIsolatedWorld('living_pantheon', seed, { rivals: true, autoBuild: false });
    clearAllStructuresAndEntities(second);
    REUSABLE_ARENA_SECONDARY.set(poolKey, second);
  } else {
    resetArenaSlice(second);
  }
  second.civs[0].isAlive = true;
  return [first, second];
}

interface CitySetupOptions {
  civId?: number;
  ox?: number;
  oy?: number;
  era?: EraId;
  pop?: number;
  apartments?: number;
  houses?: number;
  taxRate?: number;
  powered?: boolean;
  districtId?: number | null;
  capToHousing?: boolean;
  builtYear?: number;
}

function buildBaseCity(world: WorldState, opts: CitySetupOptions = {}): Civilization {
  const civId = opts.civId ?? world.chosenCivId;
  const civ = world.getCiv(civId)!;
  civ.isAlive = true;
  const ox = opts.ox ?? 20;
  const oy = opts.oy ?? 20;
  const era = opts.era ?? 3;
  const pop = opts.pop ?? 72;
  const apartments = opts.apartments ?? 5;
  const houses = opts.houses ?? 0;

  clearRectArena(world, ox, oy, 30, 18, {
    ownerCivId: civId,
    elevation: 1,
    terrain: 'grass',
    roadSpineY: oy + 5,
    waterPipe: true,
  });

  civ.era = era;
  civ.food = 1200;
  civ.wood = 1200;
  civ.stone = 1200;
  civ.gold = 1200;
  civ.knowledge = 900;
  civ.health = 85;
  if (opts.taxRate !== undefined) applyFlatTaxRate(civ, opts.taxRate);

  const capX = ox + 1;
  const capY = oy + 4;
  civ.capital = { x: capX, y: capY };
  civ.cities = [{ x: capX, y: capY }];

  seedCompletedLot(world, civId, capX, capY, 'town_hall', { era, districtId: opts.districtId, builtYear: opts.builtYear });
  if (opts.powered !== false) {
    seedCompletedLot(world, civId, ox + 2, oy + 4, 'power_plant', { era, districtId: opts.districtId, builtYear: opts.builtYear });
  }
  seedCompletedLot(world, civId, ox + 3, oy + 4, 'aqueduct', { era, districtId: opts.districtId, builtYear: opts.builtYear });

  for (let i = 0; i < apartments; i++) {
    seedCompletedLot(world, civId, ox + 1 + i, oy + 6, 'apartment', {
      era,
      districtId: opts.districtId,
      builtYear: opts.builtYear,
    });
  }
  for (let i = 0; i < houses; i++) {
    seedCompletedLot(world, civId, ox + 1 + apartments + i, oy + 6, 'house', {
      era,
      districtId: opts.districtId,
      builtYear: opts.builtYear,
    });
  }

  world.recalculatePopAndCap();
  if (opts.capToHousing) {
    civ.residents = civ.housingCap;
    civ.population = civ.housingCap;
  } else {
    civ.residents = pop;
    civ.population = Math.floor(pop);
  }
  world.recalculatePopAndCap();
  return civ;
}

function uncoverTunnelArtifactsBatch(
  world: WorldState,
  civId: number,
  minCount: number,
  startY = 52
): ArchaeologicalArtifact[] {
  let row = 0;
  while ((world.getCiv(civId)?.archaeology?.artifacts.length ?? 0) < minCount && row < 20) {
    const y = startY + row * 2;
    for (let x = 60; x <= 95; x++) {
      const t = world.tiles[y][x];
      t.elevation = x > 62 && x < 93 ? 3 : 1;
      t.terrain = x > 62 && x < 93 ? 'hill' : 'grass';
      t.ownerCivId = civId;
      t.structure = 'none';
    }
    boreTunnelSegment(world, civId, { x: 60, y }, { x: 95, y }, 'road', 'street');
    row++;
  }
  return world.getCiv(civId)?.archaeology?.artifacts ?? [];
}

function findDistinctThemeArtifacts(
  artifacts: readonly ArchaeologicalArtifact[]
): [ArchaeologicalArtifact, ArchaeologicalArtifact] | null {
  if (artifacts.length < 2) return null;
  const first = artifacts[0];
  const second = artifacts.find((a) => a.theme !== first.theme);
  return second ? [first, second] : null;
}

// ---------------------------------------------------------------------------
// Tier 2: Boundary Value & Negative/Corner Cases (52 Tests)
// ---------------------------------------------------------------------------

describe('Wave 4 E2E Tier 2: Boundary Value & Negative/Corner Cases (52 tests)', () => {
  // =========================================================================
  // Area 1: Workforce Pipeline Boundaries (5 Tests)
  // =========================================================================
  describe('Area 1: Workforce Pipeline Boundaries', () => {
    it('T2-A1-01: zero population empty city yields zero workforce tiers and no NaN/Infinity', () => {
      const world = createCleanWorld();
      const civ = world.getChosenCiv();
      civ.population = 0;
      civ.residents = 0;

      const sys = evaluateCitySystems(world).get(civ.id);
      const wf = assertWorkforceInvariants(civ, sys);

      expect(wf.laborers).toBe(0);
      expect(wf.artisans).toBe(0);
      expect(wf.scholarsEngineers).toBe(0);
      expect(wf.artisanSharePct).toBe(0);
      expect(wf.scholarSharePct).toBe(0);
    });

    it('T2-A1-02: incomplete school/university grants zero capacity and zero graduation', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4, powered: false });
      const schoolTile = seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      schoolTile.buildProgress = 50;
      const uniTile = seedCompletedLot(world, civ.id, 27, 24, 'university', { era: 3 });
      uniTile.buildProgress = 50;

      const wf = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(wf.artisanCapacity).toBe(0);
      expect(wf.scholarCapacity).toBe(0);
      expect(wf.artisans).toBe(0);
      expect(wf.scholarsEngineers).toBe(0);
    });

    it('T2-A1-03: demolishing active school/university drops capacity to 0 cleanly without crash', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 24, 'university', { era: 3 });

      expect(assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id)).artisanCapacity).toBeGreaterThan(0);

      world.destroyStructureAt(26, 24, false);
      world.destroyStructureAt(27, 24, false);
      world.destroyStructureAt(28, 24, false);

      const wfAfter = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(wfAfter.artisanCapacity).toBe(0);
      expect(wfAfter.scholarCapacity).toBe(0);
    });

    it('T2-A1-04: extreme over-capacity education never exceeds civ.population or 100%', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 16, apartments: 0, houses: 3 });

      for (let i = 0; i < 10; i++) {
        seedCompletedLot(world, civ.id, 21 + i, 24, 'school', { era: 3 });
        seedCompletedLot(world, civ.id, 21 + i, 27, 'university', { era: 3 });
      }

      const wf = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(wf.artisans + wf.scholarsEngineers).toBeLessThanOrEqual(civ.population);
      expect(wf.artisanSharePct + wf.scholarSharePct).toBeLessThanOrEqual(100.01);
    });

    it('T2-A1-05: university without school/workshop feeder constrains scholar growth vs full 3-tier pipeline', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 90, apartments: 6 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 90, apartments: 6 });

      seedCompletedLot(worldA, civA.id, 26, 24, 'university', { era: 3 });

      seedCompletedLot(worldB, civB.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(worldB, civB.id, 28, 24, 'university', { era: 3 });

      const wfA = assertWorkforceInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const wfB = assertWorkforceInvariants(civB, evaluateCitySystems(worldB).get(civB.id));

      expect(wfA.artisanCapacity).toBe(0);
      expect(wfA.scholarsEngineers).toBeLessThan(wfB.scholarsEngineers);
    });
  });

  // =========================================================================
  // Area 2: High-Era Bottleneck Boundaries (5 Tests)
  // =========================================================================
  describe('Area 2: High-Era Bottleneck Boundaries', () => {
    it('T2-A2-01: zero high-era buildings yields highEraStaffingMult === 1.0 and zero bottlenecks', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });

      const wf = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(wf.highEraStaffingMult).toBe(1.0);
      expect(wf.staffingBottlenecks.every((b) => !b.bottlenecked)).toBe(true);
    });

    it('T2-A2-02: zero-scholar extreme demand clamps highEraStaffingMult at >= 0.25 without NaN', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });

      for (let i = 0; i < 5; i++) {
        seedCompletedLot(world, civ.id, 26 + i, 24, 'spaceport', { era: 3 });
        seedCompletedLot(world, civ.id, 26 + i, 26, 'office_tower', { era: 3 });
      }

      const wf = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(wf.academiesCount).toBe(0);
      expect(wf.universitiesCount).toBe(0);
      expect(wf.scholarsEngineers).toBeLessThanOrEqual(8);
      expect(wf.highEraStaffingMult).toBeGreaterThanOrEqual(0.25);
      expect(wf.highEraStaffingMult).toBeLessThan(1.0);
      expect(wf.staffingBottlenecks.some((b) => b.bottlenecked)).toBe(true);
    });

    it('T2-A2-03: under-construction spaceport (buildProgress = 40) is excluded from bottleneck demand', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 5 });
      const sp = seedCompletedLot(world, civ.id, 26, 24, 'spaceport', { era: 3 });
      sp.buildProgress = 40;

      const sys = evaluateCitySystems(world).get(civ.id);
      const wf = assertWorkforceInvariants(civ, sys);
      const entry = wf.staffingBottlenecks.find((b) => b.structure === 'spaceport');
      expect(entry === undefined || entry.buildingCount === 0).toBe(true);
      expect(wf.highEraStaffingMult).toBe(1.0);
    });

    it('T2-A2-04: demolishing bottlenecked buildings reduces requiredScholars and recovers highEraStaffingMult', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'university', { era: 3 });
      for (let i = 0; i < 4; i++) {
        seedCompletedLot(world, civ.id, 28 + i, 24, 'spaceport', { era: 3 });
      }

      const wfBefore = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      const reqBefore = wfBefore.staffingBottlenecks.find((b) => b.structure === 'spaceport')!.requiredScholars;
      const multBefore = wfBefore.highEraStaffingMult;
      expect(multBefore).toBeLessThan(1.0);

      for (let i = 0; i < 3; i++) {
        world.destroyStructureAt(29 + i, 24, false);
      }
      const wfAfter = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      const reqAfter = wfAfter.staffingBottlenecks.find((b) => b.structure === 'spaceport')!.requiredScholars;
      expect(reqAfter).toBeLessThan(reqBefore);
      expect(wfAfter.highEraStaffingMult).toBeGreaterThan(multBefore);
    });

    it('T2-A2-05: extreme scholar surplus caps highEraStaffingMult at 1.0 ceiling', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 240, apartments: 14 });
      seedCompletedLot(world, civ.id, 26, 24, 'office_tower', { era: 3 });

      for (let i = 0; i < 6; i++) {
        seedCompletedLot(world, civ.id, 28 + i, 24, 'school', { era: 3 });
        seedCompletedLot(world, civ.id, 28 + i, 26, 'workshop', { era: 3 });
        seedCompletedLot(world, civ.id, 35 + i, 24, 'university', { era: 3 });
      }

      const wf = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));
      const office = wf.staffingBottlenecks.find((b) => b.structure === 'office_tower')!;
      expect(wf.highEraStaffingMult).toBe(1.0);
      expect(office.staffingRatio).toBeLessThanOrEqual(1.0);
      expect(office.bottlenecked).toBe(false);
    });
  });

  // =========================================================================
  // Area 3: Migration Boundaries (5 Tests)
  // =========================================================================
  describe('Area 3: Migration Boundaries', () => {
    it('T2-A3-01: extreme push with zero skilled workers produces zero brainDrainOut and non-negative tiers', async () => {
      const world = createCleanWorld({ rivals: true });
      const civ = buildBaseCity(world, { era: 1, pop: 8, apartments: 0, houses: 1, taxRate: 16 });
      for (let i = 0; i < 4; i++) seedCompletedLot(world, civ.id, 21 + i, 27, 'factory', { era: 1 });

      evaluateCitySystems(world);
      await stepTicks(world, 1);
      const wf = assertWorkforceInvariants(civ);
      const mig = readMigration(civ)!;
      expect(wf.artisans).toBe(0);
      expect(wf.scholarsEngineers).toBe(0);
      expect(mig.brainDrainOut).toBe(0);
      expect(civ.population).toBeGreaterThanOrEqual(0);
    });

    it('T2-A3-02: combined maximum tax, smog, and housing squeeze keeps migration and workforce finite and bounded', async () => {
      const world = createCleanWorld({ rivals: true });
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 2, houses: 1, taxRate: 16 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 24, 'university', { era: 3 });
      for (let i = 0; i < 6; i++) seedCompletedLot(world, civ.id, 21 + i, 27, 'factory', { era: 3 });
      civ.residents = civ.housingCap + 30;
      civ.population = Math.floor(civ.residents);

      await stepTicks(world, 1);
      assertWorkforceInvariants(civ);
      const mig = readMigration(civ)!;
      expect(Number.isFinite(mig.pushScore)).toBe(true);
      expect(mig.pushScore).toBeGreaterThan(0);
      expect(civ.population).toBeGreaterThanOrEqual(0);
    });

    it('T2-A3-03: single-civ world produces zero phantom poaching from nonexistent rivals', async () => {
      const world = createCleanWorld({ rivals: false });
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 8, taxRate: 5 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'university', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 24, 'park', { era: 3 });

      await stepTicks(world, 1);
      assertWorkforceInvariants(civ);
      const comp = computeRegionalCompetition(world).get(civ.id)!;
      expect(comp.poachedWorkersDelta).toBe(0);
    });

    it('T2-A3-04: defeated rival civ (isAlive = false) receives zero migration and does not distort poaching', async () => {
      const world = createCleanWorld({ rivals: true });
      const civ1 = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 90, apartments: 8, taxRate: 5 });
      seedCompletedLot(world, civ1.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ1.id, 27, 24, 'university', { era: 3 });

      for (const c of world.civs) {
        if (c.id !== civ1.id) c.isAlive = false;
      }

      await stepTicks(world, 1);
      assertWorkforceInvariants(civ1);
      const deadRival = world.civs.find((c) => c.id !== civ1.id)!;
      expect(readMigration(deadRival)?.talentInflow ?? 0).toBe(0);
      expect(readMigration(deadRival)?.brainDrainOut ?? 0).toBe(0);
      expect(computeRegionalCompetition(world).get(civ1.id)!.poachedWorkersDelta).toBe(0);
    });

    it('T2-A3-05: push-to-pull policy reversal reduces pushScore/brainDrainOut and recovers netSkilledDelta', async () => {
      const world = createCleanWorld({ rivals: true });
      const civ = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 100, apartments: 4, taxRate: 16 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 24, 'university', { era: 3 });
      for (let i = 0; i < 5; i++) seedCompletedLot(world, civ.id, 21 + i, 27, 'factory', { era: 3 });

      const rival = buildBaseCity(world, { civId: 2, ox: 80, oy: 80, era: 3, pop: 90, apartments: 7, taxRate: 12 });
      seedCompletedLot(world, rival.id, 86, 84, 'school', { era: 3 });
      seedCompletedLot(world, rival.id, 87, 84, 'university', { era: 3 });

      await stepTicks(world, 2);
      const migPush = { ...readMigration(civ)! };
      expect(migPush.brainDrainOut).toBeGreaterThan(0);

      world.setTaxRate(civ.id, 4);
      for (let i = 0; i < 5; i++) world.destroyStructureAt(21 + i, 27, false);
      for (let i = 0; i < 4; i++) seedCompletedLot(world, civ.id, 21 + i, 27, 'apartment', { era: 3 });
      seedCompletedLot(world, civ.id, 29, 24, 'university', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 24, 'park', { era: 3 });
      seedCompletedLot(world, civ.id, 31, 24, 'park', { era: 3 });
      seedCompletedLot(world, civ.id, 32, 24, 'hospital', { era: 3 });

      await stepTicks(world, 2);
      const migPull = readMigration(civ)!;
      expect(migPull.pushScore).toBeLessThan(migPush.pushScore);
      expect(migPull.pullScore).toBeGreaterThan(migPush.pullScore);
      expect(migPull.brainDrainOut).toBeLessThanOrEqual(migPush.brainDrainOut);
      expect(migPull.netSkilledDelta).toBeGreaterThan(migPush.netSkilledDelta);
    });
  });

  // =========================================================================
  // Area 4: Cohort & Pension Boundaries (5 Tests)
  // =========================================================================
  describe('Area 4: Cohort & Pension Boundaries', () => {
    it('T2-A4-01: zero population city produces zero cohorts, zero pension cost, and finite age', () => {
      const world = createCleanWorld();
      const civ = world.getChosenCiv();
      civ.population = 0;
      civ.residents = 0;

      const sys = evaluateCitySystems(world).get(civ.id);
      const demo = assertDemographicsInvariants(civ, sys);
      expect(demo.youth).toBe(0);
      expect(demo.workingAge).toBe(0);
      expect(demo.seniors).toBe(0);
      expect(demo.pensionCostGold).toBe(0);
      expect(demo.youthSharePct + demo.workingSharePct + demo.seniorSharePct).toBe(0);
      expect(Number.isFinite(demo.avgCohortAgeYears)).toBe(true);
    });

    it('T2-A4-02: extreme senior saturation rises meaningfully above young baseline while keeping shares <= 100 and cohort conservation exact', async () => {
      const world = createCleanWorld();
      world.paceYear = 120;
      const civ = buildBaseCity(world, { era: 3, apartments: 2, houses: 1, capToHousing: true, builtYear: 1 });
      evaluateCitySystems(world);
      world.recalculatePopAndCap();
      civ.residents = civ.housingCap;
      civ.population = civ.housingCap;
      world.recalculatePopAndCap();
      await stepTicks(world, 36);

      const demo = assertDemographicsInvariants(civ);
      expect(demo.seniors).toBeGreaterThan(0);
      expect(demo.seniorSharePct).toBeGreaterThan(20);
      expect(demo.seniorSharePct).toBeLessThanOrEqual(100);
      expect(demo.youth).toBeGreaterThanOrEqual(0);
      expect(demo.workingAge).toBeGreaterThanOrEqual(0);
      expect(demo.schoolDemandFactor).toBeGreaterThanOrEqual(0);
      expect(demo.youth + demo.workingAge + demo.seniors).toBe(civ.population);
    });

    it('T2-A4-03: treasury insolvency (gold = 0) under heavy pensions stays finite and never crashes', async () => {
      const world = createCleanWorld();
      world.paceYear = 40;
      const civ = buildBaseCity(world, { era: 3, apartments: 4, capToHousing: true, builtYear: 10 });
      await stepTicks(world, 6);

      civ.gold = 0;
      await stepTicks(world, 2);
      const demo = assertDemographicsInvariants(civ);
      expect(demo.pensionCostGold).toBeGreaterThan(0);
      expect(Number.isFinite(demo.netPensionBalanceGold)).toBe(true);
      expect(Number.isFinite(civ.gold)).toBe(true);
    });

    it('T2-A4-04: paceYearTicks = 96 vs 12 clock parity scales cohort aging by paceYear', async () => {
      try {
        CALENDAR_DEFAULTS.paceYearTicks = PACE_YEAR_TICKS; // 96 ticks per paceYear
        const world96 = createCleanWorld({ seed: 2026, fresh: true });
        world96.paceYear = 40;
        const civ96 = buildBaseCity(world96, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
        evaluateCitySystems(world96);
        world96.recalculatePopAndCap();
        civ96.residents = civ96.housingCap;
        civ96.population = civ96.housingCap;
        world96.recalculatePopAndCap();
        await stepTicks(world96, 13);
        const d96 = assertDemographicsInvariants(civ96);

        CALENDAR_DEFAULTS.paceYearTicks = 12; // 12 ticks per paceYear
        const world12 = createCleanWorld({ seed: 2026, fresh: true });
        world12.paceYear = 40;
        const civ12 = buildBaseCity(world12, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
        evaluateCitySystems(world12);
        world12.recalculatePopAndCap();
        civ12.residents = civ12.housingCap;
        civ12.population = civ12.housingCap;
        world12.recalculatePopAndCap();
        await stepTicks(world12, 13);
        const d12 = assertDemographicsInvariants(civ12);

        expect(world96.paceYear).toBeLessThan(world12.paceYear);
        expect(d12.avgCohortAgeYears).toBeGreaterThan(d96.avgCohortAgeYears);
        expect(d12.seniorSharePct).toBeGreaterThan(d96.seniorSharePct);
      } finally {
        CALENDAR_DEFAULTS.paceYearTicks = 12;
      }
    });

    it('T2-A4-05: districtCohorts reflects heterogeneous aging between young and old districts', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 0, houses: 0 });
      world.paceYear = 50;

      const youngDist = world.createDistrict(civ.id, 'New Heights');
      const oldDist = world.createDistrict(civ.id, 'Elder Ward');

      for (let i = 0; i < 4; i++) {
        seedCompletedLot(world, civ.id, 21 + i, 26, 'house', {
          era: 3,
          districtId: youngDist.id,
          builtYear: 50,
        });
      }
      seedCompletedLot(world, civ.id, 25, 26, 'school', { era: 3, districtId: youngDist.id });

      for (let i = 0; i < 4; i++) {
        seedCompletedLot(world, civ.id, 27 + i, 26, 'house', {
          era: 3,
          districtId: oldDist.id,
          builtYear: 1,
        });
      }
      seedCompletedLot(world, civ.id, 31, 26, 'hospital', { era: 3, districtId: oldDist.id });
      seedCompletedLot(world, civ.id, 32, 26, 'park', { era: 3, districtId: oldDist.id });

      const demo = assertDemographicsInvariants(civ, evaluateCitySystems(world).get(civ.id));
      const dYoung = demo.districtCohorts?.find((d) => d.districtId === youngDist.id);
      const dOld = demo.districtCohorts?.find((d) => d.districtId === oldDist.id);

      expect(dYoung).toBeDefined();
      expect(dOld).toBeDefined();
      expect(dOld!.avgCohortAgeYears).toBeGreaterThan(dYoung!.avgCohortAgeYears);
      expect(dOld!.seniorSharePct).toBeGreaterThan(dYoung!.seniorSharePct);
      expect(dOld!.seniorCareDemandFactor).toBeGreaterThan(dYoung!.seniorCareDemandFactor);
    });
  });

  // =========================================================================
  // Area 5: Archaeology Boundaries (5 Tests)
  // =========================================================================
  describe('Area 5: Archaeology Boundaries', () => {
    it('T2-A5-01: re-excavating an already excavated ruins or subway tile produces zero duplicate artifacts', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      world.infiniteMana = true;

      const t = world.tiles[70][70];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = civ.id;
      t.structure = 'ruins';
      t.buildProgress = 100;
      t.ruinArtifactSeed = 123;
      t.excavated = false;

      expect(excavateRuinsTile(world, civ, t)).not.toBeNull();
      world.applyToolToTiles('smite_clear', [{ x: 70, y: 70 }]);
      const afterFirst = readArchaeology(civ)!.artifacts.length;
      expect(afterFirst).toBe(1);
      expect(t.excavated).toBe(true);

      // Re-place ruins on already-excavated tile
      t.structure = 'ruins';
      expect(excavateRuinsTile(world, civ, t)).toBeNull();
      world.applyToolToTiles('smite_clear', [{ x: 70, y: 70 }]);
      expect(readArchaeology(civ)!.artifacts.length).toBe(afterFirst);

      // Also re-calling civ_subway on already-bored tile yields 0 applied & 0 new artifacts
      world.tiles[72][72].ownerCivId = civ.id;
      world.tiles[72][72].elevation = 1;
      world.tiles[72][72].terrain = 'grass';
      world.applyToolToTiles('civ_subway', [{ x: 72, y: 72 }]);
      const beforeRebore = readArchaeology(civ)!.artifacts.length;
      const rebore = world.applyToolToTiles('civ_subway', [{ x: 72, y: 72 }]);
      expect(rebore.appliedCount).toBe(0);
      expect(readArchaeology(civ)!.artifacts.length).toBe(beforeRebore);
    });

    it('T2-A5-02: clearing rival-owned ruins does not award artifacts to player civ', () => {
      const world = createCleanWorld({ rivals: true });
      const player = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 60, apartments: 4 });
      const rival = buildBaseCity(world, { civId: 2, ox: 80, oy: 80, era: 3, pop: 60, apartments: 4 });

      const rivalRuins = world.tiles[95][95];
      rivalRuins.elevation = 1;
      rivalRuins.terrain = 'grass';
      rivalRuins.ownerCivId = rival.id;
      rivalRuins.structure = 'ruins';
      rivalRuins.ruinArtifactSeed = 444;
      rivalRuins.excavated = false;

      const beforePlayerCount = readArchaeology(player)?.artifacts.length ?? 0;
      world.applyToolToTiles('smite_clear', [{ x: 95, y: 95 }]);
      expect(readArchaeology(player)?.artifacts.length ?? 0).toBe(beforePlayerCount);
    });

    it('T2-A5-03: out-of-bounds and deep-water tunnel bores fail safely without corrupting tiles', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      world.infiniteMana = true;

      const oobLaid = world.applyTunnelBore(
        {
          entry: { x: -1, y: -1 },
          exit: { x: MAP_SIZE, y: MAP_SIZE },
          interior: [{ x: -2, y: 0 }, { x: MAP_SIZE + 1, y: 5 }],
          axis: 'EW',
        },
        'road',
        'street',
        civ.id
      );
      expect(oobLaid).toBe(0);

      const oobSubway = world.applyToolToTiles('civ_subway', [
        { x: -1, y: -1 },
        { x: MAP_SIZE, y: MAP_SIZE },
      ]);
      expect(oobSubway.appliedCount).toBe(0);

      // Deep water corridor check
      for (let x = 70; x <= 75; x++) {
        world.tiles[70][x].elevation = 0;
        world.tiles[70][x].terrain = 'deep_water';
      }
      const plan = world.planCorridor({ start: { x: 70, y: 70 }, end: { x: 75, y: 70 }, tool: 'civ_road' });
      expect(plan.tunnelBores.length).toBe(0);
      expect(readArchaeology(civ)?.artifacts.length ?? 0).toBe(0);
    });

    it('T2-A5-04: clearing barren grass without ruinArtifactSeed uncovers zero ruins artifacts', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });

      for (let x = 60; x < 68; x++) {
        const t = world.tiles[60][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.ruinArtifactSeed = undefined;
      }

      world.applyToolToTiles('smite_clear', [{ x: 60, y: 60 }, { x: 61, y: 60 }]);
      world.applyToolToTiles('civ_road', [{ x: 62, y: 60 }, { x: 63, y: 60 }]);

      const ruinsArts = (readArchaeology(civ)?.artifacts ?? []).filter((a) => a.source === 'ruins');
      expect(ruinsArts.length).toBe(0);
    });

    it('T2-A5-05: invalid or dead civId tunnel excavation is a safe no-op', () => {
      const world = createCleanWorld({ rivals: true });
      buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 60, apartments: 4 });
      const rival = world.civs.find((c) => c.id !== 1)!;
      rival.isAlive = false;

      expect(() =>
        boreTunnelSegment(world, 9999, { x: 60, y: 60 }, { x: 70, y: 60 }, 'road', 'street')
      ).not.toThrow();
      expect(() =>
        boreTunnelSegment(world, rival.id, { x: 60, y: 62 }, { x: 70, y: 62 }, 'road', 'street')
      ).not.toThrow();
      expect(readArchaeology(rival)?.artifacts.length ?? 0).toBe(0);
    });
  });

  // =========================================================================
  // Area 6: Curation Boundaries (6 Tests)
  // =========================================================================
  describe('Area 6: Curation Boundaries', () => {
    it('T2-A6-01: slotArtifact rejects invalid artifactId, invalid civId, and non-museum tile', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 2);

      expect(slotArtifactViaApi(world, civ.id, 'nonexistent-artifact', 26, 23)).toBe(false);
      expect(slotArtifactViaApi(world, 9999, arts[0].id, 26, 23)).toBe(false);
      expect(slotArtifactViaApi(world, civ.id, arts[0].id, 21, 26)).toBe(false); // apartment tile
      expect(civ.archaeology!.artifacts.every((a) => !a.slottedAt)).toBe(true);
    });

    it('T2-A6-02: slotArtifact rejects under-construction or rival-owned museum', () => {
      const world = createCleanWorld({ rivals: true });
      const civ1 = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 60, apartments: 4 });
      const civ2 = buildBaseCity(world, { civId: 2, ox: 80, oy: 80, era: 3, pop: 60, apartments: 4 });

      const incompleteMuseum = seedCompletedLot(world, civ1.id, 26, 23, 'museum', { era: 3 });
      incompleteMuseum.buildProgress = 30;
      seedCompletedLot(world, civ2.id, 86, 83, 'museum', { era: 3 });

      const arts = uncoverTunnelArtifactsBatch(world, civ1.id, 2);
      expect(slotArtifactViaApi(world, civ1.id, arts[0].id, 26, 23)).toBe(false);
      expect(slotArtifactViaApi(world, civ1.id, arts[0].id, 86, 83)).toBe(false);
      expect(civ1.archaeology!.artifacts.every((a) => !a.slottedAt)).toBe(true);
    });

    it('T2-A6-03: slot capacity overflow returns false and preserves existing slotted artifacts', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      evaluateCitySystems(world);

      const capacity = civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!.capacity;
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, capacity + 2);

      for (let i = 0; i < capacity; i++) {
        expect(slotArtifactViaApi(world, civ.id, arts[i].id, 26, 23)).toBe(true);
      }
      expect(slotArtifactViaApi(world, civ.id, arts[capacity].id, 26, 23)).toBe(false);

      const slot = civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!;
      expect(slot.slottedArtifactIds.length).toBe(capacity);
      expect(civ.archaeology!.artifacts.find((a) => a.id === arts[capacity].id)!.slottedAt).toBeUndefined();
    });

    it('T2-A6-04: double-slotting never duplicates and unslotting an unslotted artifact returns false', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 3);

      expect(unslotArtifactViaApi(world, civ.id, arts[1].id)).toBe(false);
      expect(slotArtifactViaApi(world, civ.id, arts[0].id, 26, 23)).toBe(true);

      // Re-slot same artifact at same museum: must not duplicate in slottedArtifactIds
      slotArtifactViaApi(world, civ.id, arts[0].id, 26, 23);
      const slot = civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!;
      expect(slot.slottedArtifactIds.filter((id) => id === arts[0].id).length).toBe(1);
    });

    it('T2-A6-05: demolishing slotted museum safely unslots artifacts without deleting them', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 3);

      slotArtifactViaApi(world, civ.id, arts[0].id, 26, 23);
      slotArtifactViaApi(world, civ.id, arts[1].id, 26, 23);
      const totalBefore = civ.archaeology!.artifacts.length;

      world.destroyStructureAt(26, 23, false);
      evaluateCitySystems(world);

      expect(civ.archaeology!.artifacts.length).toBe(totalBefore);
      expect(civ.archaeology!.artifacts.every((a) => a.slottedAt === undefined)).toBe(true);
      expect(readTourism(civ)!.curationSetCount).toBe(0);
    });

    it('T2-A6-06: mixed-theme slots yield zero set bonus', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 10);
      const pair = findDistinctThemeArtifacts(arts)!;
      expect(pair).not.toBeNull();

      expect(slotArtifactViaApi(world, civ.id, pair[0].id, 26, 23)).toBe(true);
      expect(slotArtifactViaApi(world, civ.id, pair[1].id, 26, 23)).toBe(true);
      evaluateCitySystems(world);

      const slot = civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!;
      expect(slot.setBonusActive).toBe(false);
      expect(slot.activeThemeSet).toBeNull();
      expect(readTourism(civ)!.curationSetCount).toBe(0);
    });
  });

  // =========================================================================
  // Area 7: Multi-Gateway Arrivals Boundaries (5 Tests)
  // =========================================================================
  describe('Area 7: Multi-Gateway Arrivals Boundaries', () => {
    it('T2-A7-01: zero gateways yields zero arrivals across all 4 channels even with landmarks', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'cathedral', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 23, 'stadium', { era: 3 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(tm.arrivalsByGateway).toEqual({ ferry: 0, grandCentral: 0, highway: 0, airdock: 0 });
      expect(tm.visitorsTotal).toBe(0);
    });

    it('T2-A7-02: gateways with zero cultural appeal yield 0 culturalAppealScore and strictly fewer visitors than cultural control', () => {
      const [world, worldCult] = createCleanPair();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      const civCult = buildBaseCity(worldCult, { era: 3, pop: 80, apartments: 5 });
      for (const [w, c] of [
        [world, civ],
        [worldCult, civCult],
      ] as const) {
        for (let x = 26; x <= 29; x++) {
          w.tiles[22][x].elevation = 0;
          w.tiles[22][x].terrain = 'water';
          w.tiles[22][x].ownerCivId = c.id;
        }
        seedCompletedLot(w, c.id, 26, 23, 'ferry_terminal', { era: 3 });
        seedCompletedLot(w, c.id, 27, 24, 'airdock', { era: 3 });
      }
      seedCompletedLot(worldCult, civCult.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(worldCult, civCult.id, 30, 23, 'cathedral', { era: 3 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      const tmCult = assertTourismInvariants(civCult, evaluateCitySystems(worldCult).get(civCult.id));
      expect(tm.culturalAppealScore).toBe(0);
      expect(tm.visitorsTotal).toBeLessThan(tmCult.visitorsTotal);
    });

    it('T2-A7-03: incomplete or unpowered gateway produces 0 arrivals for that gateway', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5, powered: false });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const ad = seedCompletedLot(world, civ.id, 28, 24, 'airdock', { era: 3 });
      ad.buildProgress = 40;
      const gc = seedCompletedLot(world, civ.id, 29, 24, 'grand_central', { era: 3 });
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          world.tiles[24 + dy][29 + dx].buildProgress = 40;
        }
      }
      expect(gc.buildProgress).toBe(40);

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(tm.arrivalsByGateway.airdock).toBe(0);
      expect(tm.arrivalsByGateway.grandCentral).toBe(0);
    });

    it('T2-A7-04: blockaded ferry_terminal drops ferry arrivals below unblocked control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        for (let x = 26; x <= 29; x++) {
          w.tiles[22][x].elevation = 0;
          w.tiles[22][x].terrain = 'water';
          w.tiles[22][x].ownerCivId = c.id;
        }
        seedCompletedLot(w, c.id, 26, 23, 'ferry_terminal', { era: 3 });
        seedCompletedLot(w, c.id, 28, 23, 'museum', { era: 3 });
      }
      worldB.tiles[23][26].blockaded = true;
      worldB.tiles[22][26].blockaded = true;

      const tmA = assertTourismInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const tmB = assertTourismInvariants(civB, evaluateCitySystems(worldB).get(civB.id));
      expect(tmA.arrivalsByGateway.ferry).toBeGreaterThan(0);
      expect(tmB.arrivalsByGateway.ferry).toBeLessThan(tmA.arrivalsByGateway.ferry);
    });

    it('T2-A7-05: multi-civ tourismSharePct remains bounded in [0, 100], reflects attraction order, and sums to 100', () => {
      const world = createCleanWorld({ rivals: true });
      const civ1 = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 80, apartments: 5 });
      const civ2 = buildBaseCity(world, { civId: 2, ox: 70, oy: 20, era: 3, pop: 80, apartments: 5 });
      const civ3 = buildBaseCity(world, { civId: 3, ox: 70, oy: 70, era: 3, pop: 80, apartments: 5 });

      seedCompletedLot(world, civ1.id, 26, 24, 'airdock', { era: 3 });
      seedCompletedLot(world, civ1.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ2.id, 76, 24, 'airdock', { era: 3 });
      seedCompletedLot(world, civ2.id, 78, 23, 'museum', { era: 3 });

      evaluateCitySystems(world);
      const comp = computeRegionalCompetition(world);
      let sum = 0;
      for (const civ of world.civs) {
        if (!civ.isAlive) continue;
        const pct = comp.get(civ.id)!.tourismSharePct;
        expect(pct).toBeGreaterThanOrEqual(0);
        expect(pct).toBeLessThanOrEqual(100);
        sum += pct;
      }
      expect(comp.get(civ3.id)!.tourismSharePct).toBeLessThan(comp.get(civ1.id)!.tourismSharePct);
      expect(sum).toBe(100);
    });
  });

  // =========================================================================
  // Area 8: Leisure & Nightlife Boundaries (5 Tests)
  // =========================================================================
  describe('Area 8: Leisure & Nightlife Boundaries', () => {
    it('T2-A8-01: zero visitors produces strictly lower leisure/nightlife gold than visitor city and 0 when empty', () => {
      const [world, worldWithVis] = createCleanPair();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      const civVis = buildBaseCity(worldWithVis, { era: 3, pop: 70, apartments: 4 });
      for (const [w, c] of [
        [world, civ],
        [worldWithVis, civVis],
      ] as const) {
        const dist = w.createDistrict(c.id, 'Night Strip');
        dist.specialization = 'tourism_leisure';
        c.ordinances.night_markets = true;
        seedCompletedLot(w, c.id, 26, 24, 'tavern', { era: 3, districtId: dist.id });
        w.autoCycleDay = false;
        w.dayTime = 0.92;
      }
      seedCompletedLot(worldWithVis, civVis.id, 28, 24, 'airdock', { era: 3 });
      seedCompletedLot(worldWithVis, civVis.id, 30, 23, 'museum', { era: 3 });

      const tmNoVisitors = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      const tmWithVisitors = assertTourismInvariants(civVis, evaluateCitySystems(worldWithVis).get(civVis.id));
      expect(tmNoVisitors.visitorsTotal).toBe(0);
      expect(tmNoVisitors.leisureDistrictGold).toBeLessThan(tmWithVisitors.leisureDistrictGold);
      expect(tmNoVisitors.totalTourismGold).toBeLessThan(tmWithVisitors.totalTourismGold);

      // With zero population, zero visitors, no ordinances, and no leisure venue, all totals are 0
      civ.population = 0;
      civ.residents = 0;
      civ.ordinances.night_markets = false;
      world.destroyStructureAt(26, 24, false);
      const tmEmpty = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(tmEmpty.leisureDistrictGold).toBe(0);
      expect(tmEmpty.nightlifeGold).toBe(0);
      expect(tmEmpty.totalTourismGold).toBe(0);
    });

    it('T2-A8-02: daytime quiet check keeps isNightlifeActive false without night_markets', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      const dist = world.createDistrict(civ.id, 'Day Plaza');
      dist.specialization = 'tourism_leisure';
      seedCompletedLot(world, civ.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3, districtId: dist.id });
      world.autoCycleDay = false;
      world.dayTime = 0.35;

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(tm.isNightlifeActive).toBe(false);
      expect(tm.nightlifeGold).toBe(0);
    });

    it('T2-A8-03: organic crime and blight strictly damp nightlifeGold and totalTourismGold vs policed control', async () => {
      const [worldClean, worldDamped] = createCleanPair();
      const civClean = buildBaseCity(worldClean, { era: 3, pop: 90, apartments: 6 });
      const civDamped = buildBaseCity(worldDamped, { era: 3, pop: 90, apartments: 6 });

      for (const [w, c] of [
        [worldClean, civClean],
        [worldDamped, civDamped],
      ] as const) {
        w.autoCycleDay = false;
        w.dayTime = 0.92;
        const dist = w.createDistrict(c.id, 'Entertainment');
        dist.specialization = 'tourism_leisure';
        seedCompletedLot(w, c.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 28, 24, 'emporium', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 29, 23, 'opera_house', { era: 3, districtId: dist.id });
      }

      worldClean.setDepartmentBudget(civClean.id, 'firePolice', 120);
      seedCompletedLot(worldClean, civClean.id, 26, 26, 'police_station', { era: 3 });
      seedCompletedLot(worldClean, civClean.id, 27, 26, 'police_station', { era: 3 });
      seedCompletedLot(worldClean, civClean.id, 28, 26, 'park', { era: 3 });

      worldDamped.setDepartmentBudget(civDamped.id, 'firePolice', 0);
      for (let i = 0; i < 4; i++) {
        seedCompletedLot(worldDamped, civDamped.id, 26 + i, 26, 'factory', { era: 3 });
      }

      await stepTicks(worldClean, 10, { dayTime: 0.92 });
      await stepTicks(worldDamped, 10, { dayTime: 0.92 });

      const tmClean = assertTourismInvariants(civClean);
      const tmDamped = assertTourismInvariants(civDamped);

      expect(tmDamped.crimeNightlifeDamping).toBeLessThan(tmClean.crimeNightlifeDamping);
      expect(tmDamped.nightlifeGold).toBeLessThan(tmClean.nightlifeGold);
      expect(tmDamped.totalTourismGold).toBeLessThan(tmClean.totalTourismGold);
    });

    it('T2-A8-04: adding police_station and cleaning blight organically recovers crimeNightlifeDamping and nightlifeGold', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6 });
      world.autoCycleDay = false;
      world.dayTime = 0.92;
      const dist = world.createDistrict(civ.id, 'Dockside');
      dist.specialization = 'tourism_leisure';
      seedCompletedLot(world, civ.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 28, 24, 'emporium', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 29, 23, 'opera_house', { era: 3, districtId: dist.id });
      world.setDepartmentBudget(civ.id, 'firePolice', 0);
      for (let i = 0; i < 4; i++) {
        seedCompletedLot(world, civ.id, 26 + i, 26, 'factory', { era: 3 });
      }

      await stepTicks(world, 10, { dayTime: 0.92 });
      const dampedTm = { ...assertTourismInvariants(civ) };
      expect(dampedTm.crimeNightlifeDamping).toBeLessThan(1);

      for (let i = 0; i < 4; i++) {
        world.destroyStructureAt(26 + i, 26, false);
      }
      civ.ordinances.clean_air = true;
      world.setDepartmentBudget(civ.id, 'firePolice', 120);
      seedCompletedLot(world, civ.id, 26, 26, 'police_station', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 27, 26, 'police_station', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 28, 26, 'park', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 29, 26, 'park', { era: 3, districtId: dist.id });

      await stepTicks(world, 10, { dayTime: 0.92 });
      const recoveredTm = assertTourismInvariants(civ);
      expect(recoveredTm.crimeNightlifeDamping).toBeGreaterThan(dampedTm.crimeNightlifeDamping);
      expect(recoveredTm.nightlifeGold).toBeGreaterThan(dampedTm.nightlifeGold);
    });

    it('T2-A8-05: non-negative revenue accounting invariant holds across day/night transitions', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      const dist = world.createDistrict(civ.id, 'Loop');
      dist.specialization = 'tourism_leisure';
      seedCompletedLot(world, civ.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3, districtId: dist.id });

      for (const dt of [0.1, 0.35, 0.72, 0.92]) {
        world.dayTime = dt;
        const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
        expect(tm.leisureDistrictGold).toBeGreaterThanOrEqual(0);
        expect(tm.nightlifeGold).toBeGreaterThanOrEqual(0);
        expect(tm.totalTourismGold).toBeGreaterThanOrEqual(0);
      }
    });
  });

  // =========================================================================
  // Area 9: Stadium & Opera House Event Surge Boundaries (5 Tests)
  // =========================================================================
  describe('Area 9: Stadium & Opera House Event Surge Boundaries', () => {
    it('T2-A9-01: zero venues yields empty activeEventSurges and zero surge metrics', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));
      expect(tm.activeEventSurges.length).toBe(0);
      expect(tm.eventTransitRidershipBoost).toBe(0);
      expect(tm.eventSurgeCongestionTiles).toBe(0);
    });

    it('T2-A9-02: unpowered or road-disconnected stadium never enters event or post_event_surge', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5, powered: false });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });
      seedCompletedLot(world, civ.id, 45, 45, 'stadium', { era: 3 });

      await stepTicks(world, 6);
      const tm = assertTourismInvariants(civ);
      expect(tm.activeEventSurges.every((v) => v.phase === 'idle')).toBe(true);
      expect(tm.eventTransitRidershipBoost).toBe(0);
    });

    it('T2-A9-03: under-construction opera_house (buildProgress < 80) emits zero event surges', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      const op = seedCompletedLot(world, civ.id, 26, 23, 'opera_house', { era: 3 });
      const holdIncomplete = (): void => {
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const cell = world.tiles[23 + dy][26 + dx];
            cell.buildProgress = 10;
            cell.powered = false;
            cell.watered = false;
            cell.roadConnected = false;
          }
        }
      };
      holdIncomplete();
      expect(op.buildProgress).toBe(10);

      for (let i = 0; i < 3; i++) {
        holdIncomplete();
        await stepTicks(world, 1);
        expect(op.buildProgress).toBeLessThan(80);
      }
      const tm = assertTourismInvariants(civ);
      expect(tm.activeEventSurges.every((v) => v.phase === 'idle' && v.roadSurgeLoad === 0)).toBe(true);
      expect(tm.eventTransitRidershipBoost).toBe(0);
    });

    it('T2-A9-04: demolishing stadium mid-post_event_surge removes surge entry and clears eventSurgeLoad', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });

      let inSurge = false;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const v = readTourism(civ)?.activeEventSurges.find((s) => s.structure === 'stadium');
        if (v?.phase === 'post_event_surge') {
          inSurge = true;
          break;
        }
      }
      expect(inSurge).toBe(true);

      world.events = (world.events ?? []).filter((e) => !isTransientKind(e.kind));
      resetEventsRuntime(world);
      world.destroyStructureAt(26, 23, false);
      await stepTicks(world, 1);
      const tmAfter = assertTourismInvariants(civ);
      expect(tmAfter.activeEventSurges.some((s) => s.structure === 'stadium')).toBe(false);
      expect(world.tiles[25][26].eventSurgeLoad ?? 0).toBe(0);
    }, 45_000);

    it('T2-A9-05: post_event_surge with zero transit lines yields 0 transit boost while keeping road surge', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });
      world.transitLines = [];

      let sawRoadSurge = false;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const tm = assertTourismInvariants(civ);
        const v = tm.activeEventSurges.find((s) => s.structure === 'stadium');
        if (v?.phase === 'post_event_surge') {
          expect(tm.eventTransitRidershipBoost).toBe(0);
          expect(v.roadSurgeLoad).toBeGreaterThan(0);
          sawRoadSurge = true;
          break;
        }
      }
      expect(sawRoadSurge).toBe(true);
    }, 45_000);
  });

  // =========================================================================
  // Area 10: Persistence, UI & Contract Guards Boundaries (6 Tests)
  // =========================================================================
  describe('Area 10: Persistence, UI & Contract Guards Boundaries', () => {
    it('T2-A10-01: legacy pre-Wave-4 snapshot missing R1/R2 and Tile Wave 4 fields hydrates cleanly', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 64, apartments: 4 });
      evaluateCitySystems(world);

      const snap = world.toSnapshot();
      for (const c of snap.civs) {
        delete c.workforce;
        delete c.demographics;
        delete c.migration;
        delete c.archaeology;
        delete c.tourism;
      }
      for (const row of snap.tiles) {
        for (const t of row) {
          delete t.ruinArtifactSeed;
          delete t.excavated;
          delete t.eventSurgeLoad;
        }
      }

      const restored = createCleanWorld();
      expect(() => restored.restoreFromSnapshot(snap, false)).not.toThrow();
      const rCiv = restored.getCiv(civ.id)!;
      const sys = evaluateCitySystems(restored).get(civ.id);

      assertWorkforceInvariants(rCiv, sys);
      const dm = assertDemographicsInvariants(rCiv, sys);
      assertTourismInvariants(rCiv, sys);
      expect(rCiv.population).toBe(Math.floor(rCiv.residents));
      expect(rCiv.population).toBe(dm.youth + dm.workingAge + dm.seniors);
    });

    it('T2-A10-02: withCanonicalTileShape preserves all Wave 4 Tile fields across serialize/snapshot', () => {
      const world = createCleanWorld({ fresh: true });
      const tile = world.tiles[30][30];
      tile.ruinArtifactSeed = 777;
      tile.excavated = true;
      tile.eventSurgeLoad = 38;

      const canonical = withCanonicalTileShape(tile);
      expect(canonical.ruinArtifactSeed).toBe(777);
      expect(canonical.excavated).toBe(true);
      expect(canonical.eventSurgeLoad).toBe(38);
      expect('ruinArtifactSeed' in canonical).toBe(true);
      expect('excavated' in canonical).toBe(true);
      expect('eventSurgeLoad' in canonical).toBe(true);

      const packedJson = world.serialize();
      const parsed = JSON.parse(packedJson) as { tileExtras: Array<[number, Record<string, unknown>]> };
      const extraEntry = parsed.tileExtras.find(([idx]) => idx === 30 * MAP_SIZE + 30);
      expect(extraEntry?.[1].ras).toBe(777);
      expect(extraEntry?.[1].exv).toBe(1);
      expect(extraEntry?.[1].esl).toBe(38);

      const restoredSnap = roundTripSnapshot(world, 'snapshot', true);
      expect(restoredSnap.tiles[30][30].ruinArtifactSeed).toBe(777);
      expect(restoredSnap.tiles[30][30].excavated).toBe(true);
      expect(restoredSnap.tiles[30][30].eventSurgeLoad).toBe(38);

      const restoredPacked = WorldState.deserialize(packedJson);
      expect(restoredPacked.tiles[30][30].ruinArtifactSeed).toBe(777);
      expect(restoredPacked.tiles[30][30].excavated).toBe(true);
    });

    it('T2-A10-03: corrupted slottedAt pointer in snapshot is sanitized safely without throwing', () => {
      const world = createCleanWorld({ fresh: true });
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 2);

      const snap = world.toSnapshot();
      const snapCiv = snap.civs.find((c) => c.id === civ.id)!;
      snapCiv.archaeology!.artifacts[0].slottedAt = { x: 0, y: 0, structure: 'museum' };

      const restored = createCleanWorld({ fresh: true });
      expect(() => restored.restoreFromSnapshot(snap, false)).not.toThrow();
      evaluateCitySystems(restored);

      const rArt = readArchaeology(restored.getCiv(civ.id))!.artifacts.find((a) => a.id === arts[0].id)!;
      expect(rArt.slottedAt).toBeUndefined();
    });

    it('T2-A10-04: determinism and parity across two identical multi-tick Wave 4 runs', async () => {
      const [worldA, worldB] = createCleanPair({ seed: 2026, fresh: true });
      for (const w of [worldA, worldB]) {
        const civ = buildBaseCity(w, { era: 3, pop: 80, apartments: 5 });
        seedCompletedLot(w, civ.id, 26, 24, 'school', { era: 3 });
        seedCompletedLot(w, civ.id, 27, 24, 'university', { era: 3 });
        seedCompletedLot(w, civ.id, 28, 23, 'museum', { era: 3 });
        seedCompletedLot(w, civ.id, 30, 23, 'stadium', { era: 3 });
        seedCompletedLot(w, civ.id, 32, 24, 'airdock', { era: 3 });
        const arts = uncoverTunnelArtifactsBatch(w, civ.id, 4);
        slotArtifactViaApi(w, civ.id, arts[0].id, 28, 23);
      }

      await stepTicks(worldA, 4);
      await stepTicks(worldB, 4);

      const civA = worldA.getChosenCiv();
      const civB = worldB.getChosenCiv();
      expect(civA.workforce).toEqual(civB.workforce);
      expect(civA.demographics).toEqual(civB.demographics);
      expect(civA.migration).toEqual(civB.migration);
      expect(civA.archaeology).toEqual(civB.archaeology);
      expect(civA.tourism).toEqual(civB.tourism);
      expect(worldA.tiles[25][30].eventSurgeLoad).toBe(worldB.tiles[25][30].eventSurgeLoad);
    });

    it('T2-A10-05: UI zero/empty-state renders cleanly without NaN, undefined, or uncaught errors', async () => {
      const world = createCleanWorld();
      const civ = world.getChosenCiv();
      civ.population = 0;
      civ.residents = 0;
      evaluateCitySystems(world);

      await withUiHarness(world, (ctx) => {
        expect(() => ctx.hud.updateMetrics(world)).not.toThrow();
        expect(() => ctx.hud.updateInspector(null, world, false)).not.toThrow();
        expect(() => ctx.modals.openCityHall()).not.toThrow();
        expect(() => ctx.modals.openOracles()).not.toThrow();
        expect(() => ctx.modals.openPantheon()).not.toThrow();

        const census = ctx.getEl('city-census-panel').innerHTML;
        const wfBody = ctx.getEl('city-workforce-body').innerHTML;
        const tmBody = ctx.getEl('city-tourism-curation-body').innerHTML;

        for (const html of [census, wfBody, tmBody]) {
          expect(html).not.toContain('NaN');
          expect(html).not.toContain('undefined');
        }
        expect(census).toContain('0L/0A/0S');
        expect(census).toContain('0 (0 sets)');

        const autoBtn = ctx.getEl('city-tourism-curation-body').querySelector('button[data-curation-auto="1"]');
        expect(autoBtn).not.toBeNull();
        expect(autoBtn!.disabled).toBe(true);
      });
    });

    it('T2-A10-06: static/contract guard parity (withCanonicalTileShape keys, CALENDAR_DEFAULTS, Oracles, evaluateCitySystems)', () => {
      // 1) Verify withCanonicalTileShape preserves every Tile key including Wave 4 fields
      const world = createCleanWorld();
      const sampleTile: Tile = {
        ...world.tiles[10][10],
        ruinArtifactSeed: 42,
        excavated: false,
        eventSurgeLoad: 15,
      };
      const canonical = withCanonicalTileShape(sampleTile);
      expect(Object.keys(canonical)).toContain('ruinArtifactSeed');
      expect(Object.keys(canonical)).toContain('excavated');
      expect(Object.keys(canonical)).toContain('eventSurgeLoad');

      // 2) Verify CALENDAR_DEFAULTS paceYearTicks parity (12 in test setup, 96 production constant)
      expect(CALENDAR_DEFAULTS.paceYearTicks).toBe(12);
      expect(PACE_YEAR_TICKS).toBe(96);
      expect(world.paceYearTicks).toBe(12);

      // 3) Verify evaluateCitySystems() & world.getOracles() run cleanly without spawning child processes
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      const reports = evaluateCitySystems(world);
      const sys = reports.get(civ.id);
      expect(sys).toBeDefined();
      assertWorkforceInvariants(civ, sys);
      assertDemographicsInvariants(civ, sys);
      assertTourismInvariants(civ, sys);

      const oracles = world.getOracles();
      expect(oracles.some((r) => r.id === 'demographics')).toBe(true);
      expect(oracles.some((r) => r.id === 'tourism')).toBe(true);
    });
  });
});
