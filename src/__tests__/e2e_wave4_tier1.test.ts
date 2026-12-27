/**
 * Wave 4 Opaque-Box E2E Test Suite — Tier 1: Category-Partition Happy Paths (52 Tests)
 *
 * Strictly opaque-box: imports ONLY public simulation/UI entry points and
 * `src/__tests__/support/e2eWave4Harness.ts`.
 * Never accesses `.year` or `.month` on world/sim state (`paceYear`/`paceMonth`/`totalTicks` only).
 */
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { describe, expect, it } from 'vitest';
import { CALENDAR_DEFAULTS } from '../sim/calendar.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { computeRegionalCompetition } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { isTransientKind, resetEventsRuntime } from '../sim/events.ts';
import { excavateRuinsTile } from '../sim/tourism.ts';
import { applyFlatTaxRate } from '../sim/macroFinance.ts';
import { getNightModifiers } from '../sim/seasons.ts';
import type { ArchaeologicalArtifact, Civilization, EraId, Tile, WorldSnapshot } from '../types.ts';
import {
  ARTIFACT_THEMES,
  assertDemographicsInvariants,
  assertTourismInvariants,
  assertWorkforceInvariants,
  autoCurateArtifactsViaApi,
  boreTunnelSegment,
  clearRectArena,
  createIsolatedWorld,
  placeTool,
  readArchaeology,
  readDemographics,
  readMigration,
  readTourism,
  readWorkforce,
  requireWave4R2,
  roundTripSnapshot,
  seedCompletedLot,
  slotArtifactViaApi,
  stepTicks,
  unslotArtifactViaApi,
  withUiHarness,
} from './support/e2eWave4Harness.ts';

// ---------------------------------------------------------------------------
// Clean Arena Helpers (using only public APIs + harness builders)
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
    const key = `clean:${seed}:${rivals ? 'rivals' : 'solo'}`;
    let snap = CLEAN_WORLD_CACHE.get(key);
    if (!snap) {
      const base = createIsolatedWorld('living_pantheon', seed, { rivals, autoBuild: false });
      clearAllStructuresAndEntities(base);
      snap = base.toSnapshot();
      CLEAN_WORLD_CACHE.set(key, snap);
    }
    const world = cachedWorldFromKey(`lp:${seed}:flat:r=${rivals}`, () => new WorldState('living_pantheon', seed, true, { rivals }));
    world.restoreFromSnapshot(snap, true);
    world.civs[0].isAlive = true;
    return world;
  }
  const poolKey = `pool:${seed}`;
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
  const poolKey = `pool:${seed}`;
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
  withFarms?: boolean;
  withMines?: boolean;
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
  seedCompletedLot(world, civId, ox + 2, oy + 4, 'power_plant', { era, districtId: opts.districtId, builtYear: opts.builtYear });
  seedCompletedLot(world, civId, ox + 3, oy + 4, 'aqueduct', { era, districtId: opts.districtId, builtYear: opts.builtYear });
  if (opts.withFarms !== false) {
    seedCompletedLot(world, civId, ox + 4, oy + 4, 'farm', { era, districtId: opts.districtId, builtYear: opts.builtYear });
  }
  if (opts.withMines) {
    seedCompletedLot(world, civId, ox + 5, oy + 4, 'mine', { era, districtId: opts.districtId, builtYear: opts.builtYear });
  }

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

  // Ensure vertical feeder road at ox + 12 for extra lots
  for (let dy = 1; dy <= 10; dy++) {
    const rt = seedCompletedLot(world, civId, ox + 12, oy + dy, 'road', { era, builtYear: opts.builtYear });
    rt.waterPipe = true;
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

function seedAndExcavateRuinsBatch(
  world: WorldState,
  civId: number,
  startX: number,
  startY: number,
  count: number,
  seedStart = 100
): ArchaeologicalArtifact[] {
  const prevChoice = world.chosenCivId;
  world.setChosenCiv(civId);
  try {
    const coords: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < count; i++) {
      const x = startX + (i % 10);
      const y = startY + Math.floor(i / 10);
      const tile = world.tiles[y][x];
      tile.elevation = 1;
      tile.terrain = 'grass';
      tile.ownerCivId = civId;
      tile.structure = 'ruins';
      tile.buildProgress = 100;
      tile.ruinArtifactSeed = seedStart + i * 7;
      tile.excavated = false;
      coords.push({ x, y });
    }
    // Only a dig brings a relic up; clearing the site afterwards leaves it with the museum.
    for (const c of coords) excavateRuinsTile(world, world.getCiv(civId)!, world.tiles[c.y][c.x]);
    world.applyToolToTiles('smite_clear', coords);
  } finally {
    world.setChosenCiv(prevChoice);
  }
  return world.getCiv(civId)?.archaeology?.artifacts ?? [];
}

function findMatchingThemeArtifacts(
  artifacts: readonly ArchaeologicalArtifact[],
  minCount: number
): ArchaeologicalArtifact[] {
  for (const theme of ARTIFACT_THEMES) {
    const matching = artifacts.filter((a) => a.theme === theme);
    if (matching.length >= minCount) return matching.slice(0, minCount);
  }
  return [];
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
// Tier 1: Category-Partition Happy Paths (52 Tests)
// ---------------------------------------------------------------------------

describe('Wave 4 E2E Tier 1: Category-Partition Happy Paths (52 tests)', () => {
  // =========================================================================
  // Area 1: 3-Tier Workforce Pipeline (5 Tests)
  // =========================================================================
  describe('Area 1: 3-Tier Workforce Pipeline', () => {
    it('T1-A1-01: Uneducated baseline laborer workforce with zero education buildings', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, {
        era: 2,
        pop: 40,
        apartments: 0,
        houses: 7,
        withFarms: true,
        withMines: true,
      });

      const sys = evaluateCitySystems(world).get(civ.id);
      const wf = assertWorkforceInvariants(civ, sys);
      assertDemographicsInvariants(civ, sys);

      expect(wf.artisanCapacity).toBe(0);
      expect(wf.scholarCapacity).toBe(0);
      expect(wf.artisans).toBe(0);
      expect(wf.scholarsEngineers).toBe(0);
      expect(wf.laborers).toBeGreaterThan(0);
      expect(wf.laborers).toBe(readDemographics(civ, sys)!.workingAge);
    });

    it('T1-A1-02: school + workshop artisan graduation vs uneducated control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 2, pop: 60, apartments: 4 });
      const civB = buildBaseCity(worldB, { era: 2, pop: 60, apartments: 4 });

      seedCompletedLot(worldB, civB.id, 26, 24, 'school', { era: 2 });
      seedCompletedLot(worldB, civB.id, 27, 24, 'workshop', { era: 2 });

      const sysA = evaluateCitySystems(worldA).get(civA.id);
      const sysB = evaluateCitySystems(worldB).get(civB.id);
      const wfA = assertWorkforceInvariants(civA, sysA);
      const wfB = assertWorkforceInvariants(civB, sysB);

      expect(wfB.artisanCapacity).toBeGreaterThan(0);
      expect(wfB.artisans).toBeGreaterThan(0);
      expect(wfB.artisanSharePct).toBeGreaterThan(wfA.artisanSharePct);
      expect(readWorkforce(civB, sysB)).toEqual(civB.workforce);
    });

    it('T1-A1-03: academy + university scholar/engineer graduation vs artisan-only control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 90, apartments: 6 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 90, apartments: 6 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        seedCompletedLot(w, c.id, 26, 24, 'school', { era: 3 });
        seedCompletedLot(w, c.id, 27, 24, 'workshop', { era: 3 });
      }
      seedCompletedLot(worldB, civB.id, 28, 24, 'academy', { era: 3 });
      seedCompletedLot(worldB, civB.id, 29, 24, 'university', { era: 3 });

      const sysA = evaluateCitySystems(worldA).get(civA.id);
      const sysB = evaluateCitySystems(worldB).get(civB.id);
      const wfA = assertWorkforceInvariants(civA, sysA);
      const wfB = assertWorkforceInvariants(civB, sysB);

      expect(wfB.scholarCapacity).toBeGreaterThan(0);
      expect(wfB.scholarsEngineers).toBeGreaterThan(0);
      expect(wfB.scholarSharePct).toBeGreaterThan(wfA.scholarSharePct);
    });

    it('T1-A1-04: sequential 3-tier pipeline progression and educationLevel synchronization', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6 });

      const sys10 = evaluateCitySystems(world).get(civ.id);
      const wf10 = assertWorkforceInvariants(civ, sys10);
      const edu10 = civ.educationLevel;

      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'workshop', { era: 3 });
      const sys30 = evaluateCitySystems(world).get(civ.id);
      const wf30 = assertWorkforceInvariants(civ, sys30);
      const edu30 = civ.educationLevel;

      seedCompletedLot(world, civ.id, 28, 24, 'academy', { era: 3 });
      seedCompletedLot(world, civ.id, 29, 24, 'university', { era: 3 });
      const sys60 = evaluateCitySystems(world).get(civ.id);
      const wf60 = assertWorkforceInvariants(civ, sys60);
      const edu60 = civ.educationLevel;

      expect(wf30.artisanSharePct).toBeGreaterThan(wf10.artisanSharePct);
      expect(wf60.scholarSharePct).toBeGreaterThan(wf30.scholarSharePct);
      expect(edu30).toBeGreaterThan(edu10);
      expect(edu60).toBeGreaterThan(edu30);
    });

    it('T1-A1-05: multi-facility capacity scaling produces more artisans and scholars', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 140, apartments: 9 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 140, apartments: 9 });

      seedCompletedLot(worldA, civA.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(worldA, civA.id, 27, 24, 'academy', { era: 3 });

      seedCompletedLot(worldB, civB.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 28, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(worldB, civB.id, 29, 24, 'workshop', { era: 3 });
      seedCompletedLot(worldB, civB.id, 30, 24, 'university', { era: 3 });
      seedCompletedLot(worldB, civB.id, 31, 24, 'university', { era: 3 });

      const sysA = evaluateCitySystems(worldA).get(civA.id);
      const sysB = evaluateCitySystems(worldB).get(civB.id);
      const wfA = assertWorkforceInvariants(civA, sysA);
      const wfB = assertWorkforceInvariants(civB, sysB);

      expect(wfB.artisanCapacity).toBeGreaterThan(wfA.artisanCapacity);
      expect(wfB.scholarCapacity).toBeGreaterThan(wfA.scholarCapacity);
      expect(wfB.artisans + wfB.scholarsEngineers).toBeGreaterThan(wfA.artisans + wfA.scholarsEngineers);
    });
  });

  // =========================================================================
  // Area 2: High-Era Skilled Staffing Bottlenecks (5 Tests)
  // =========================================================================
  describe('Area 2: High-Era Skilled Staffing Bottlenecks', () => {
    it('T1-A2-01: office_tower staffing bottleneck and revenue impact vs staffed control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 110, apartments: 7 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 110, apartments: 7 });

      seedCompletedLot(worldA, civA.id, 26, 24, 'office_tower', { era: 3 });
      seedCompletedLot(worldA, civA.id, 27, 24, 'office_tower', { era: 3 });

      seedCompletedLot(worldB, civB.id, 26, 24, 'office_tower', { era: 3 });
      seedCompletedLot(worldB, civB.id, 27, 24, 'office_tower', { era: 3 });
      seedCompletedLot(worldB, civB.id, 28, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 29, 24, 'workshop', { era: 3 });
      seedCompletedLot(worldB, civB.id, 30, 24, 'university', { era: 3 });
      seedCompletedLot(worldB, civB.id, 31, 24, 'university', { era: 3 });

      const sysA = evaluateCitySystems(worldA).get(civA.id)!;
      const sysB = evaluateCitySystems(worldB).get(civB.id)!;
      const wfA = assertWorkforceInvariants(civA, sysA);
      const wfB = assertWorkforceInvariants(civB, sysB);
      const entryA = wfA.staffingBottlenecks.find((b) => b.structure === 'office_tower');
      const entryB = wfB.staffingBottlenecks.find((b) => b.structure === 'office_tower');

      expect(entryA).toBeDefined();
      expect(entryA!.buildingCount).toBeGreaterThanOrEqual(2);
      expect(entryA!.bottlenecked).toBe(true);
      expect(entryA!.staffingRatio).toBeLessThan(1);
      expect(wfA.highEraStaffingMult).toBeLessThan(1.0);

      expect(entryB).toBeDefined();
      expect(entryB!.staffingRatio).toBeGreaterThan(entryA!.staffingRatio);
      expect(wfB.highEraStaffingMult).toBeGreaterThan(wfA.highEraStaffingMult);
      expect(sysB.taxGoldPerTick).toBeGreaterThan(sysA.taxGoldPerTick);
    });

    it('T1-A2-02: mage_tower skilled staffing bottleneck and recovery after building academy/university', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 100, apartments: 7 });
      seedCompletedLot(world, civ.id, 26, 24, 'mage_tower', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'mage_tower', { era: 3 });

      const sysBefore = evaluateCitySystems(world).get(civ.id);
      const wfBefore = assertWorkforceInvariants(civ, sysBefore);
      const mageBefore = wfBefore.staffingBottlenecks.find((b) => b.structure === 'mage_tower')!;
      expect(mageBefore.bottlenecked).toBe(true);
      expect(mageBefore.assignedScholars).toBeLessThan(mageBefore.requiredScholars);

      seedCompletedLot(world, civ.id, 28, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 29, 24, 'workshop', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 24, 'academy', { era: 3 });
      seedCompletedLot(world, civ.id, 31, 24, 'university', { era: 3 });

      const sysAfter = evaluateCitySystems(world).get(civ.id);
      const wfAfter = assertWorkforceInvariants(civ, sysAfter);
      const mageAfter = wfAfter.staffingBottlenecks.find((b) => b.structure === 'mage_tower')!;
      expect(mageAfter.assignedScholars).toBeGreaterThan(mageBefore.assignedScholars);
      expect(mageAfter.staffingRatio).toBeGreaterThan(mageBefore.staffingRatio);
      expect(wfAfter.highEraStaffingMult).toBeGreaterThan(wfBefore.highEraStaffingMult);
    });

    it('T1-A2-03: botanical_dome skilled staffing bottleneck vs educated control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 100, apartments: 7 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 100, apartments: 7 });

      seedCompletedLot(worldA, civA.id, 26, 23, 'botanical_dome', { era: 3 });
      seedCompletedLot(worldB, civB.id, 26, 23, 'botanical_dome', { era: 3 });
      seedCompletedLot(worldB, civB.id, 28, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 29, 24, 'workshop', { era: 3 });
      seedCompletedLot(worldB, civB.id, 30, 24, 'academy', { era: 3 });
      seedCompletedLot(worldB, civB.id, 31, 24, 'university', { era: 3 });

      const wfA = assertWorkforceInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const wfB = assertWorkforceInvariants(civB, evaluateCitySystems(worldB).get(civB.id));
      const domeA = wfA.staffingBottlenecks.find((b) => b.structure === 'botanical_dome')!;
      const domeB = wfB.staffingBottlenecks.find((b) => b.structure === 'botanical_dome')!;

      expect(domeA.bottlenecked).toBe(true);
      expect(wfA.highEraStaffingMult).toBeLessThan(1.0);
      expect(domeB.staffingRatio).toBeGreaterThan(domeA.staffingRatio);
      expect(wfB.highEraStaffingMult).toBeGreaterThan(wfA.highEraStaffingMult);
    });

    it('T1-A2-04: spaceport high-era staffing bottleneck vs university-staffed control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 120, apartments: 8 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 120, apartments: 8 });

      seedCompletedLot(worldA, civA.id, 26, 24, 'spaceport', { era: 3 });
      seedCompletedLot(worldB, civB.id, 26, 24, 'spaceport', { era: 3 });
      seedCompletedLot(worldB, civB.id, 28, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 29, 24, 'workshop', { era: 3 });
      seedCompletedLot(worldB, civB.id, 30, 24, 'university', { era: 3 });
      seedCompletedLot(worldB, civB.id, 31, 24, 'university', { era: 3 });

      const wfA = assertWorkforceInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const wfB = assertWorkforceInvariants(civB, evaluateCitySystems(worldB).get(civB.id));
      const portA = wfA.staffingBottlenecks.find((b) => b.structure === 'spaceport')!;
      const portB = wfB.staffingBottlenecks.find((b) => b.structure === 'spaceport')!;

      expect(portA.bottlenecked).toBe(true);
      expect(portA.requiredScholars).toBeGreaterThan(portA.assignedScholars);
      expect(wfA.highEraStaffingMult).toBeGreaterThanOrEqual(0.25);
      expect(wfA.highEraStaffingMult).toBeLessThan(1.0);
      expect(portB.staffingRatio).toBeGreaterThan(portA.staffingRatio);
      expect(wfB.highEraStaffingMult).toBeGreaterThan(wfA.highEraStaffingMult);
    });

    it('T1-A2-05: full high-era portfolio fully staffed yields highEraStaffingMult === 1.0', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 220, apartments: 12 });

      seedCompletedLot(world, civ.id, 26, 24, 'office_tower', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'mage_tower', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'botanical_dome', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 24, 'spaceport', { era: 3 });

      for (let i = 0; i < 4; i++) {
        seedCompletedLot(world, civ.id, 33 + i, 24, 'school', { era: 3 });
        seedCompletedLot(world, civ.id, 33 + i, 26, 'workshop', { era: 3 });
        seedCompletedLot(world, civ.id, 38 + i, 24, 'academy', { era: 3 });
        seedCompletedLot(world, civ.id, 38 + i, 26, 'university', { era: 3 });
      }

      const wf = assertWorkforceInvariants(civ, evaluateCitySystems(world).get(civ.id));

      for (const structure of ['office_tower', 'mage_tower', 'botanical_dome', 'spaceport'] as const) {
        const entry = wf.staffingBottlenecks.find((b) => b.structure === structure);
        expect(entry, `missing ${structure}`).toBeDefined();
        expect(entry!.buildingCount).toBeGreaterThanOrEqual(1);
        expect(entry!.bottlenecked).toBe(false);
        expect(entry!.staffingRatio).toBeGreaterThanOrEqual(1);
      }
      expect(wf.highEraStaffingMult).toBe(1.0);
    });
  });

  // =========================================================================
  // Area 3: Brain Drain & Talent Migration (5 Tests)
  // =========================================================================
  describe('Area 3: Brain Drain & Talent Migration', () => {
    it('T1-A3-01: high-tax push driver triggers brain drain vs low-tax control', async () => {
      const [worldA, worldB] = createCleanPair({ rivals: true });
      const civA = buildBaseCity(worldA, { era: 3, pop: 100, apartments: 7, taxRate: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 100, apartments: 7, taxRate: 21 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        seedCompletedLot(w, c.id, 26, 24, 'school', { era: 3 });
        seedCompletedLot(w, c.id, 27, 24, 'workshop', { era: 3 });
        seedCompletedLot(w, c.id, 28, 24, 'university', { era: 3 });
        const rival = w.civs.find((r) => r.id !== c.id)!;
        buildBaseCity(w, { civId: rival.id, ox: 70, oy: 70, era: 3, pop: 80, apartments: 6, taxRate: 6 });
        seedCompletedLot(w, rival.id, 76, 74, 'university', { era: 3 });
        seedCompletedLot(w, rival.id, 77, 74, 'park', { era: 3 });
      }

      await stepTicks(worldA, 1);
      await stepTicks(worldB, 1);

      const migA = readMigration(civA, evaluateCitySystems(worldA).get(civA.id))!;
      const migB = readMigration(civB, evaluateCitySystems(worldB).get(civB.id))!;

      expect(migB.pushScore).toBeGreaterThan(migA.pushScore);
      expect(migB.drivers).toContain('high_tax');
      expect(migB.brainDrainOut).toBeGreaterThan(migA.brainDrainOut);
      expect(migB.netSkilledDelta).toBeLessThan(migA.netSkilledDelta);
    });

    it('T1-A3-02: industrial smog push driver triggers brain drain', async () => {
      const [worldA, worldB] = createCleanPair({ rivals: true });
      const civA = buildBaseCity(worldA, { era: 3, pop: 100, apartments: 7, taxRate: 8 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 100, apartments: 7, taxRate: 8 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        seedCompletedLot(w, c.id, 26, 24, 'school', { era: 3 });
        seedCompletedLot(w, c.id, 27, 24, 'workshop', { era: 3 });
        seedCompletedLot(w, c.id, 28, 24, 'academy', { era: 3 });
        const rival = w.civs.find((r) => r.id !== c.id)!;
        buildBaseCity(w, { civId: rival.id, ox: 70, oy: 70, era: 3, pop: 80, apartments: 7, taxRate: 5 });
        seedCompletedLot(w, rival.id, 76, 74, 'university', { era: 3 });
        seedCompletedLot(w, rival.id, 77, 74, 'park', { era: 3 });
        seedCompletedLot(w, rival.id, 78, 74, 'hospital', { era: 3 });
      }

      seedCompletedLot(worldB, civB.id, 25, 24, 'power_plant', { era: 3 });
      seedCompletedLot(worldB, civB.id, 25, 23, 'power_plant', { era: 3 });
      for (let i = 0; i < 10; i++) {
        seedCompletedLot(worldB, civB.id, 21 + i, 27, 'factory', { era: 3 });
        seedCompletedLot(worldB, civB.id, 21 + i, 28, 'factory', { era: 3 });
        seedCompletedLot(worldB, civB.id, 21 + i, 22, 'factory', { era: 3 });
        seedCompletedLot(worldB, civB.id, 21 + i, 21, 'factory', { era: 3 });
      }

      await stepTicks(worldA, 2);
      await stepTicks(worldB, 2);

      const migA = readMigration(civA)!;
      const migB = readMigration(civB)!;

      expect(migB.pushScore).toBeGreaterThan(migA.pushScore);
      expect(migB.drivers).toContain('smog');
      expect(migB.brainDrainOut).toBeGreaterThan(0);
    });

    it('T1-A3-03: housing squeeze push driver drives educated outflow', async () => {
      const [worldA, worldB] = createCleanPair({ rivals: true });
      const civA = buildBaseCity(worldA, { era: 3, pop: 90, apartments: 9, taxRate: 11 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 90, apartments: 2, houses: 1, taxRate: 11 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        seedCompletedLot(w, c.id, 26, 24, 'school', { era: 3 });
        seedCompletedLot(w, c.id, 27, 24, 'workshop', { era: 3 });
        seedCompletedLot(w, c.id, 28, 24, 'academy', { era: 3 });
        const rival = w.civs.find((r) => r.id !== c.id)!;
        buildBaseCity(w, { civId: rival.id, ox: 70, oy: 70, era: 3, pop: 80, apartments: 8, taxRate: 5 });
        seedCompletedLot(w, rival.id, 76, 74, 'university', { era: 3 });
        seedCompletedLot(w, rival.id, 77, 74, 'park', { era: 3 });
        seedCompletedLot(w, rival.id, 78, 74, 'hospital', { era: 3 });
      }
      civB.residents = civB.housingCap + 18;
      civB.population = Math.floor(civB.residents);

      await stepTicks(worldA, 1);
      await stepTicks(worldB, 1);

      const migA = readMigration(civA)!;
      const migB = readMigration(civB)!;

      expect(migB.pushScore).toBeGreaterThan(migA.pushScore);
      expect(migB.drivers).toContain('housing_squeeze');
      expect(migB.brainDrainOut).toBeGreaterThan(migA.brainDrainOut);
    });

    it('T1-A3-04: university magnet and high livability pull educated talent', async () => {
      const world = createCleanWorld({ rivals: true });
      const magnet = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 100, apartments: 10, taxRate: 5 });
      seedCompletedLot(world, magnet.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, magnet.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(world, magnet.id, 28, 24, 'university', { era: 3 });
      seedCompletedLot(world, magnet.id, 29, 24, 'university', { era: 3 });
      seedCompletedLot(world, magnet.id, 30, 24, 'park', { era: 3 });
      seedCompletedLot(world, magnet.id, 31, 24, 'park', { era: 3 });
      seedCompletedLot(world, magnet.id, 26, 26, 'hospital', { era: 3 });

      const donor = buildBaseCity(world, { civId: 2, ox: 80, oy: 80, era: 3, pop: 100, apartments: 5, taxRate: 20 });
      seedCompletedLot(world, donor.id, 86, 84, 'school', { era: 3 });
      seedCompletedLot(world, donor.id, 87, 84, 'workshop', { era: 3 });
      seedCompletedLot(world, donor.id, 88, 84, 'university', { era: 3 });
      seedCompletedLot(world, donor.id, 81, 87, 'factory', { era: 3 });
      seedCompletedLot(world, donor.id, 82, 87, 'factory', { era: 3 });

      await stepTicks(world, 1);
      const mig = readMigration(magnet)!;

      expect(mig.pullScore).toBeGreaterThan(mig.pushScore);
      expect(
        mig.drivers.includes('university_magnet') || mig.drivers.includes('high_livability')
      ).toBe(true);
      expect(mig.talentInflow).toBeGreaterThan(0);
      expect(mig.netSkilledDelta).toBeGreaterThan(0);
    });

    it('T1-A3-05: multi-civ poachedWorkersDelta competition reflects net talent poaching', async () => {
      const world = createCleanWorld({ rivals: true });
      const civ1 = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 100, apartments: 10, taxRate: 5 });
      seedCompletedLot(world, civ1.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ1.id, 27, 24, 'workshop', { era: 3 });
      seedCompletedLot(world, civ1.id, 28, 24, 'university', { era: 3 });
      seedCompletedLot(world, civ1.id, 29, 24, 'university', { era: 3 });
      seedCompletedLot(world, civ1.id, 30, 24, 'park', { era: 3 });
      seedCompletedLot(world, civ1.id, 31, 24, 'hospital', { era: 3 });

      const civ2 = buildBaseCity(world, { civId: 2, ox: 80, oy: 80, era: 3, pop: 100, apartments: 4, taxRate: 21 });
      seedCompletedLot(world, civ2.id, 86, 84, 'school', { era: 3 });
      seedCompletedLot(world, civ2.id, 87, 84, 'workshop', { era: 3 });
      seedCompletedLot(world, civ2.id, 88, 84, 'university', { era: 3 });
      for (let i = 0; i < 4; i++) {
        seedCompletedLot(world, civ2.id, 81 + i, 87, 'factory', { era: 3 });
      }

      await stepTicks(world, 1);
      const comp = computeRegionalCompetition(world);
      const c1Comp = comp.get(civ1.id)!;
      const c2Comp = comp.get(civ2.id)!;

      expect(c1Comp.poachedWorkersDelta).toBeGreaterThan(0);
      expect(c2Comp.poachedWorkersDelta).toBeLessThan(0);
      expect(readMigration(civ1)!.netSkilledDelta).toBeGreaterThan(readMigration(civ2)!.netSkilledDelta);
    });
  });

  // =========================================================================
  // Area 4: Generational Cohorts & Pensions (5 Tests)
  // =========================================================================
  describe('Area 4: Generational Cohorts & Pensions', () => {
    it('T1-A4-01: cohort partition invariant and young baseline', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 2, pop: 60, apartments: 4 });

      const sys = evaluateCitySystems(world).get(civ.id);
      const demo = assertDemographicsInvariants(civ, sys);

      expect(demo.youth + demo.workingAge + demo.seniors).toBe(civ.population);
      expect(Math.abs(demo.youthSharePct + demo.workingSharePct + demo.seniorSharePct - 100)).toBeLessThanOrEqual(1);
      expect(demo.schoolDemandFactor).toBeGreaterThan(0);
    });

    it('T1-A4-02: cohort aging progresses monotonically over elapsed paceYears', async () => {
      const world = createCleanWorld();
      world.paceYearTicks = 12;
      world.paceYear = 40;
      const civ = buildBaseCity(world, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
      evaluateCitySystems(world);
      world.recalculatePopAndCap();
      civ.residents = civ.housingCap;
      civ.population = civ.housingCap;
      world.recalculatePopAndCap();

      const d0 = { ...assertDemographicsInvariants(civ, evaluateCitySystems(world).get(civ.id)) };

      await stepTicks(world, 6);
      const d1 = { ...assertDemographicsInvariants(civ) };

      await stepTicks(world, 6);
      const d2 = assertDemographicsInvariants(civ);

      expect(d1.avgCohortAgeYears).toBeGreaterThan(d0.avgCohortAgeYears);
      expect(d2.avgCohortAgeYears).toBeGreaterThan(d1.avgCohortAgeYears);
      expect(d2.seniorSharePct).toBeGreaterThan(d0.seniorSharePct);
      expect(d2.seniors).toBeGreaterThanOrEqual(d0.seniors);
    });

    it('T1-A4-03: aging demand shifts down from schools and up toward senior care', async () => {
      const [worldYoung, worldAged] = createCleanPair();
      worldYoung.paceYear = 40;
      worldAged.paceYearTicks = 12;
      worldAged.paceYear = 40;
      const youngCiv = buildBaseCity(worldYoung, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
      const agedCiv = buildBaseCity(worldAged, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
      for (const [w, c] of [[worldYoung, youngCiv], [worldAged, agedCiv]] as const) {
        evaluateCitySystems(w);
        w.recalculatePopAndCap();
        c.residents = c.housingCap;
        c.population = c.housingCap;
        w.recalculatePopAndCap();
      }

      const youngDemo = assertDemographicsInvariants(
        youngCiv,
        evaluateCitySystems(worldYoung).get(youngCiv.id)
      );
      await stepTicks(worldAged, 12);
      const agedDemo = assertDemographicsInvariants(agedCiv);

      expect(agedDemo.avgCohortAgeYears).toBeGreaterThan(youngDemo.avgCohortAgeYears);
      expect(agedDemo.schoolDemandFactor).toBeLessThan(youngDemo.schoolDemandFactor);
      expect(agedDemo.seniorCareDemandFactor).toBeGreaterThan(youngDemo.seniorCareDemandFactor);
    });

    it('T1-A4-04: hospital, park, and transit investments raise senior care accessibility metrics', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 70, apartments: 4 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 70, apartments: 4 });

      seedCompletedLot(worldB, civB.id, 22, 24, 'hospital', { era: 3 });
      seedCompletedLot(worldB, civB.id, 23, 24, 'park', { era: 3 });
      seedCompletedLot(worldB, civB.id, 24, 24, 'park', { era: 3 });
      seedCompletedLot(worldB, civB.id, 26, 24, 'transit_depot', { era: 3 });
      for (let x = 21; x <= 28; x++) {
        worldB.tiles[25][x].hasBusStop = true;
      }
      worldB.createTransitLine({
        civId: civB.id,
        mode: 'bus',
        from: { x: 21, y: 25 },
        to: { x: 28, y: 25 },
      });

      const dA = assertDemographicsInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const dB = assertDemographicsInvariants(civB, evaluateCitySystems(worldB).get(civB.id));

      expect(dB.hospitalAccessPct).toBeGreaterThan(dA.hospitalAccessPct);
      expect(dB.parkAccessPct).toBeGreaterThan(dA.parkAccessPct);
      expect(dB.transitAccessPct).toBeGreaterThan(dA.transitAccessPct);
    });

    it('T1-A4-05: aged city incurs higher pensionCostGold and lower netPensionBalanceGold than young city', async () => {
      const [worldYoung, worldAged] = createCleanPair();
      worldYoung.paceYearTicks = 96;
      worldYoung.paceYear = 40;
      worldAged.paceYearTicks = 12;
      worldAged.paceYear = 40;
      const youngCiv = buildBaseCity(worldYoung, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
      const agedCiv = buildBaseCity(worldAged, { era: 3, apartments: 4, houses: 1, capToHousing: true, builtYear: 10 });
      for (const [w, c] of [[worldYoung, youngCiv], [worldAged, agedCiv]] as const) {
        evaluateCitySystems(w);
        w.recalculatePopAndCap();
        c.residents = c.housingCap;
        c.population = c.housingCap;
        w.recalculatePopAndCap();
      }

      await stepTicks(worldYoung, 1);
      await stepTicks(worldAged, 12);

      youngCiv.residents = agedCiv.residents;
      youngCiv.population = agedCiv.population;
      const sysYoung = evaluateCitySystems(worldYoung).get(youngCiv.id);
      const sysAged = evaluateCitySystems(worldAged).get(agedCiv.id);

      const dYoung = assertDemographicsInvariants(youngCiv, sysYoung);
      const dAged = assertDemographicsInvariants(agedCiv, sysAged);

      expect(dAged.pensionCostGold).toBeGreaterThan(0);
      expect(dAged.pensionCostGold).toBeGreaterThan(dYoung.pensionCostGold);
      expect(dAged.netPensionBalanceGold).toBeLessThan(dYoung.netPensionBalanceGold);
    });
  });

  // =========================================================================
  // Area 5: Archaeology via Ruins & Tunnel Excavation (5 Tests)
  // =========================================================================
  describe('Area 5: Archaeology via Ruins & Tunnel Excavation', () => {
    it('T1-A5-01: mapGen seeds deterministic ruins coordinates and ruinArtifactSeeds per worldSeed', () => {
      const w1 = cachedWorldFromKey('lp:4242:norivals', () => new WorldState('living_pantheon', 4242, false, { rivals: false }));
      const w2 = cachedWorldFromKey('lp:4242:norivals', () => new WorldState('living_pantheon', 4242, false, { rivals: false }));

      const collectRuins = (w: WorldState): Array<{ x: number; y: number; seed: number | undefined }> => {
        const list: Array<{ x: number; y: number; seed: number | undefined }> = [];
        for (const row of w.tiles) {
          for (const t of row) {
            if (t.structure === 'ruins') {
              list.push({ x: t.x, y: t.y, seed: t.ruinArtifactSeed });
            }
          }
        }
        return list;
      };

      const r1 = collectRuins(w1);
      const r2 = collectRuins(w2);
      expect(r1.length).toBeGreaterThanOrEqual(1);
      expect(r1).toEqual(r2);
    });

    it('T1-A5-02: funding a dig on ruins uncovers an artifact and marks excavated', async () => {
      const world = createIsolatedWorld('living_pantheon', 2026, { rivals: false });
      const civ = world.getChosenCiv();

      let ruinsTile: Tile | undefined;
      for (const row of world.tiles) {
        for (const t of row) {
          if (t.structure === 'ruins' && !t.excavated) {
            ruinsTile = t;
            break;
          }
        }
        if (ruinsTile) break;
      }
      expect(ruinsTile).toBeDefined();
      ruinsTile!.ownerCivId = civ.id;
      const beforeCount = readArchaeology(civ)?.artifacts.length ?? 0;

      civ.gold = Math.max(civ.gold, 100);
      expect(world.fundRuinsDig(ruinsTile!.x, ruinsTile!.y).ok).toBe(true);
      await stepTicks(world, 1);

      const arch = requireWave4R2(civ).archaeology;
      expect(arch.artifacts.length).toBeGreaterThanOrEqual(beforeCount + 1);
      const found = arch.artifacts[arch.artifacts.length - 1];
      expect(found.source).toBe('ruins');
      expect(ARTIFACT_THEMES).toContain(found.theme);
      expect(found.discoveredTick).toBeGreaterThanOrEqual(0);
      expect(ruinsTile!.excavated).toBe(true);
    });

    it('T1-A5-03: boring subway tunnels (civ_subway) uncovers tunnel artifacts', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      world.infiniteMana = true;

      const span = Array.from({ length: 30 }, (_, i) => ({ x: 60 + i, y: 40 }));
      for (const c of span) {
        const t = world.tiles[c.y][c.x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.ownerCivId = civ.id;
        t.structure = 'none';
      }

      const outcome = placeTool(world, 'civ_subway', span);
      expect(outcome.appliedCount).toBe(30);
      for (const c of span) {
        expect(world.tiles[c.y][c.x].subwayTunnel).toBe(true);
      }

      const arch = requireWave4R2(civ).archaeology;
      const tunnelArtifacts = arch.artifacts.filter((a) => a.source === 'tunnel');
      expect(tunnelArtifacts.length).toBeGreaterThanOrEqual(1);
      expect(ARTIFACT_THEMES).toContain(tunnelArtifacts[0].theme);
    });

    it('T1-A5-04: boring mountain/road tunnel (applyTunnelBore) sets isTunnel and uncovers artifact', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });

      for (let x = 60; x <= 90; x++) {
        const t = world.tiles[50][x];
        t.elevation = x > 62 && x < 88 ? 3 : 1;
        t.terrain = x > 62 && x < 88 ? 'hill' : 'grass';
        t.ownerCivId = civ.id;
        t.structure = 'none';
      }

      const laid = boreTunnelSegment(world, civ.id, { x: 60, y: 50 }, { x: 90, y: 50 }, 'road', 'street');
      expect(laid).toBe(31);
      expect(world.tiles[50][75].isTunnel).toBe(true);
      evaluateCitySystems(world);

      const arch = requireWave4R2(civ).archaeology;
      const tunnelArtifacts = arch.artifacts.filter((a) => a.source === 'tunnel');
      expect(tunnelArtifacts.length).toBeGreaterThanOrEqual(1);
    });

    it('T1-A5-05: uncovered artifacts have unique non-empty IDs, names, and valid theme domains', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 60, apartments: 4 });
      world.infiniteMana = true;

      seedAndExcavateRuinsBatch(world, civ.id, 60, 60, 6, 300);
      const span = Array.from({ length: 24 }, (_, i) => ({ x: 60 + i, y: 65 }));
      for (const c of span) {
        world.tiles[c.y][c.x].elevation = 1;
        world.tiles[c.y][c.x].terrain = 'grass';
        world.tiles[c.y][c.x].ownerCivId = civ.id;
      }
      placeTool(world, 'civ_subway', span);

      const arch = requireWave4R2(civ).archaeology;
      expect(arch.artifacts.length).toBeGreaterThanOrEqual(7);
      const ids = new Set<string>();
      for (const art of arch.artifacts) {
        expect(typeof art.id).toBe('string');
        expect(art.id.length).toBeGreaterThan(0);
        expect(ids.has(art.id)).toBe(false);
        ids.add(art.id);
        expect(art.name.trim().length).toBeGreaterThan(0);
        expect(ARTIFACT_THEMES).toContain(art.theme);
      }
    });
  });

  // =========================================================================
  // Area 6: Museum & Cathedral Curations and Set Bonuses (6 Tests)
  // =========================================================================
  describe('Area 6: Museum & Cathedral Curations & Set Bonuses', () => {
    it('T1-A6-01: slotArtifact places uncovered artifact into museum and grants tourism/lore/lv bonuses', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 2);
      expect(arts.length).toBeGreaterThanOrEqual(1);

      const ok = slotArtifactViaApi(world, civ.id, arts[0].id, 26, 23);
      expect(ok).toBe(true);
      evaluateCitySystems(world);

      const arch = civ.archaeology!;
      const updated = arch.artifacts.find((a) => a.id === arts[0].id)!;
      expect(updated.slottedAt).toEqual({ x: 26, y: 23, structure: 'museum' });
      const slot = arch.slots.find((s) => s.x === 26 && s.y === 23)!;
      expect(slot.slottedArtifactIds).toContain(arts[0].id);
      expect(slot.tourismBonus).toBeGreaterThan(0);
      expect(slot.loreBonus).toBeGreaterThan(0);
      expect(slot.lvBonus).toBeGreaterThan(0);
    });

    it('T1-A6-02: slotArtifact places uncovered artifact into cathedral and grants faith/tourism/lv bonuses', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      seedCompletedLot(world, civ.id, 26, 23, 'cathedral', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 2);

      const ok = slotArtifactViaApi(world, civ.id, arts[0].id, 26, 23);
      expect(ok).toBe(true);
      evaluateCitySystems(world);

      const arch = civ.archaeology!;
      const updated = arch.artifacts.find((a) => a.id === arts[0].id)!;
      expect(updated.slottedAt).toEqual({ x: 26, y: 23, structure: 'cathedral' });
      const slot = arch.slots.find((s) => s.x === 26 && s.y === 23)!;
      expect(slot.faithBonus).toBeGreaterThan(0);
      expect(slot.tourismBonus).toBeGreaterThan(0);
      expect(slot.lvBonus).toBeGreaterThan(0);
    });

    it('T1-A6-03: slotting matching-theme artifacts activates themed set bonus over mixed-theme control', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      seedCompletedLot(worldA, civA.id, 26, 23, 'museum', { era: 3 });
      seedCompletedLot(worldB, civB.id, 26, 23, 'museum', { era: 3 });

      const artsA = uncoverTunnelArtifactsBatch(worldA, civA.id, 12);
      const artsB = uncoverTunnelArtifactsBatch(worldB, civB.id, 12);

      const mixed = findDistinctThemeArtifacts(artsA)!;
      const matched = findMatchingThemeArtifacts(artsB, 2);
      expect(mixed).not.toBeNull();
      expect(matched.length).toBe(2);

      expect(slotArtifactViaApi(worldA, civA.id, mixed[0].id, 26, 23)).toBe(true);
      expect(slotArtifactViaApi(worldA, civA.id, mixed[1].id, 26, 23)).toBe(true);

      expect(slotArtifactViaApi(worldB, civB.id, matched[0].id, 26, 23)).toBe(true);
      expect(slotArtifactViaApi(worldB, civB.id, matched[1].id, 26, 23)).toBe(true);

      evaluateCitySystems(worldA);
      evaluateCitySystems(worldB);

      const slotA = civA.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!;
      const slotB = civB.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!;

      expect(slotA.setBonusActive).toBe(false);
      expect(slotB.setBonusActive).toBe(true);
      expect(slotB.activeThemeSet).toBe(matched[0].theme);
      expect(civB.archaeology!.activeSetCount).toBeGreaterThanOrEqual(1);
      expect(readTourism(civB)!.curationSetCount).toBeGreaterThanOrEqual(1);
      expect(slotB.tourismBonus).toBeGreaterThan(slotA.tourismBonus);
      expect(slotB.lvBonus).toBeGreaterThan(slotA.lvBonus);
    });

    it('T1-A6-04: unslotArtifact clears slot and permits re-slotting into cathedral', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 29, 23, 'cathedral', { era: 3 });

      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 12);
      const matched = findMatchingThemeArtifacts(arts, 2);
      expect(matched.length).toBe(2);

      expect(slotArtifactViaApi(world, civ.id, matched[0].id, 26, 23)).toBe(true);
      expect(slotArtifactViaApi(world, civ.id, matched[1].id, 26, 23)).toBe(true);
      expect(civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!.setBonusActive).toBe(true);

      expect(unslotArtifactViaApi(world, civ.id, matched[0].id)).toBe(true);
      expect(civ.archaeology!.artifacts.find((a) => a.id === matched[0].id)!.slottedAt).toBeUndefined();
      expect(civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!.setBonusActive).toBe(false);

      expect(slotArtifactViaApi(world, civ.id, matched[0].id, 29, 23)).toBe(true);
      expect(civ.archaeology!.artifacts.find((a) => a.id === matched[0].id)!.slottedAt).toEqual({
        x: 29,
        y: 23,
        structure: 'cathedral',
      });
    });

    it('T1-A6-05: deterministic auto-curation fallback populates slots and raises culturalAppealScore', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      seedCompletedLot(worldA, civA.id, 26, 23, 'museum', { era: 3 });
      seedCompletedLot(worldB, civB.id, 26, 23, 'museum', { era: 3 });
      uncoverTunnelArtifactsBatch(worldA, civA.id, 6);
      uncoverTunnelArtifactsBatch(worldB, civB.id, 6);

      evaluateCitySystems(worldA);
      const appealBefore = readTourism(civA)!.culturalAppealScore;

      const slottedCountA = autoCurateArtifactsViaApi(worldA, civA.id);
      const slottedCountB = autoCurateArtifactsViaApi(worldB, civB.id);
      evaluateCitySystems(worldA);
      evaluateCitySystems(worldB);

      expect(slottedCountA).toBeGreaterThan(0);
      expect(slottedCountB).toBe(slottedCountA);
      expect(civA.archaeology!.slots[0].slottedArtifactIds).toEqual(
        civB.archaeology!.slots[0].slottedArtifactIds
      );
      expect(readTourism(civA)!.culturalAppealScore).toBeGreaterThan(appealBefore);
    });

    it('T1-A6-06: Wave 3 heritage_quarter synergy amplifies curated museum appeal and heritageBoostMult', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      const distA = worldA.createDistrict(civA.id, 'Standard Ward');
      const distB = worldB.createDistrict(civB.id, 'Old Quarter');
      distB.policies.historicPreservation = true;

      for (const [w, c, d, hist] of [
        [worldA, civA, distA, false],
        [worldB, civB, distB, true],
      ] as const) {
        for (let x = 21; x <= 25; x++) {
          const tile = w.tiles[26][x];
          tile.districtId = d.id;
          tile.historic = hist;
          tile.builtYear = hist ? 1 : w.paceYear;
        }
        seedCompletedLot(w, c.id, 26, 23, 'museum', { era: 3, districtId: d.id, historic: hist });
        seedCompletedLot(w, c.id, 30, 24, 'airdock', { era: 3, districtId: d.id });
        const arts = seedAndExcavateRuinsBatch(w, c.id, 70, 70, 8, 400);
        const matched = findMatchingThemeArtifacts(arts, 2);
        slotArtifactViaApi(w, c.id, matched[0].id, 26, 23);
        slotArtifactViaApi(w, c.id, matched[1].id, 26, 23);
      }

      if (worldB.paceYear < 20) worldB.paceYear = 20;
      const sysA = evaluateCitySystems(worldA).get(civA.id);
      const sysB = evaluateCitySystems(worldB).get(civB.id);

      const tmA = assertTourismInvariants(civA, sysA);
      const tmB = assertTourismInvariants(civB, sysB);

      expect(tmB.heritageBoostMult).toBeGreaterThan(tmA.heritageBoostMult);
      expect(tmB.culturalAppealScore).toBeGreaterThan(tmA.culturalAppealScore);
    });
  });

  // =========================================================================
  // Area 7: Multi-Gateway Visitor Arrivals (5 Tests)
  // =========================================================================
  describe('Area 7: Multi-Gateway Visitor Arrivals', () => {
    it('T1-A7-01: ferry_terminal drives ferry visitor arrivals on coastal city', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      for (let x = 26; x <= 30; x++) {
        const wt = world.tiles[22][x];
        wt.elevation = 0;
        wt.terrain = 'water';
        wt.ownerCivId = civ.id;
      }
      seedCompletedLot(world, civ.id, 26, 23, 'ferry_terminal', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 24, 'amphitheater', { era: 3 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));

      expect(tm.arrivalsByGateway.ferry).toBeGreaterThan(0);
      expect(tm.visitorsTotal).toBeGreaterThanOrEqual(tm.arrivalsByGateway.ferry);
    });

    it('T1-A7-02: grand_central drives rail visitor arrivals', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      for (let x = 26; x <= 31; x++) {
        seedCompletedLot(world, civ.id, x, 24, 'rail_track', { era: 3 });
      }
      seedCompletedLot(world, civ.id, 26, 23, 'grand_central', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 22, 'opera_house', { era: 3 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));

      expect(tm.arrivalsByGateway.grandCentral).toBeGreaterThan(0);
      expect(tm.visitorsTotal).toBeGreaterThan(0);
    });

    it('T1-A7-03: highway gateway drives highway visitor arrivals', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 70, apartments: 4 });
      for (let x = 20; x <= 34; x++) {
        const rd = seedCompletedLot(world, civ.id, x, 25, 'road', { era: 3 });
        rd.roadStyle = 'highway';
        rd.waterPipe = true;
      }
      seedCompletedLot(world, civ.id, 26, 24, 'amphitheater', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'observation_tower', { era: 3 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));

      expect(tm.arrivalsByGateway.highway).toBeGreaterThan(0);
      expect(tm.visitorsTotal).toBeGreaterThan(0);
    });

    it('T1-A7-04: airdock drives air visitor arrivals', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 24, 'airdock', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 23, 'stadium', { era: 3 });

      const tm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));

      expect(tm.arrivalsByGateway.airdock).toBeGreaterThan(0);
      expect(tm.visitorsTotal).toBeGreaterThan(0);
    });

    it('T1-A7-05: landmarks, curated sets, and heritage_quarter scale visitorsTotal and tourismSharePct', () => {
      const world = createCleanWorld({ rivals: true });
      const civ1 = buildBaseCity(world, { civId: 1, ox: 20, oy: 20, era: 3, pop: 80, apartments: 5 });
      const dist = world.createDistrict(civ1.id, 'Heritage Row');
      dist.policies.historicPreservation = true;
      for (let x = 21; x <= 25; x++) {
        world.tiles[26][x].districtId = dist.id;
        world.tiles[26][x].historic = true;
      }
      seedCompletedLot(world, civ1.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ1.id, 27, 24, 'observation_tower', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ1.id, 28, 23, 'museum', { era: 3, districtId: dist.id, historic: true });
      const arts = seedAndExcavateRuinsBatch(world, civ1.id, 120, 20, 10, 500);
      const matched = findMatchingThemeArtifacts(arts, 2);
      slotArtifactViaApi(world, civ1.id, matched[0].id, 28, 23);
      slotArtifactViaApi(world, civ1.id, matched[1].id, 28, 23);

      const civ2 = buildBaseCity(world, { civId: 2, ox: 70, oy: 70, era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ2.id, 76, 74, 'airdock', { era: 3 });

      const reports = evaluateCitySystems(world);
      const tm1 = assertTourismInvariants(civ1, reports.get(civ1.id));
      const tm2 = assertTourismInvariants(civ2, reports.get(civ2.id));
      const comp = computeRegionalCompetition(world);

      expect(tm1.culturalAppealScore).toBeGreaterThan(tm2.culturalAppealScore);
      expect(tm1.visitorsTotal).toBeGreaterThan(tm2.visitorsTotal);
      expect(comp.get(civ1.id)!.tourismSharePct).toBeGreaterThan(comp.get(civ2.id)!.tourismSharePct);
    });
  });

  // =========================================================================
  // Area 8: tourism_leisure & Nightlife Spending Loop (5 Tests)
  // =========================================================================
  describe('Area 8: tourism_leisure & Nightlife Spending Loop', () => {
    it('T1-A8-01: tourism_leisure district specialization amplifies visitor leisure gold spending', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      const distA = worldA.createDistrict(civA.id, 'General Ward');
      const distB = worldB.createDistrict(civB.id, 'Leisure Strip');
      distB.specialization = 'tourism_leisure';

      for (const [w, c, d] of [
        [worldA, civA, distA],
        [worldB, civB, distB],
      ] as const) {
        w.dayTime = 0.35;
        seedCompletedLot(w, c.id, 26, 24, 'airdock', { era: 3, districtId: d.id });
        seedCompletedLot(w, c.id, 27, 24, 'tavern', { era: 3, districtId: d.id });
        seedCompletedLot(w, c.id, 28, 24, 'emporium', { era: 3, districtId: d.id });
        seedCompletedLot(w, c.id, 29, 24, 'park', { era: 3, districtId: d.id });
        seedCompletedLot(w, c.id, 30, 24, 'amphitheater', { era: 3, districtId: d.id });
        seedCompletedLot(w, c.id, 31, 23, 'museum', { era: 3, districtId: d.id });
        seedCompletedLot(w, c.id, 26, 26, 'police_station', { era: 3, districtId: d.id });
      }

      const tmA = assertTourismInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const tmB = assertTourismInvariants(civB, evaluateCitySystems(worldB).get(civB.id));

      expect(tmB.leisureDistrictGold).toBeGreaterThan(0);
      expect(tmB.leisureDistrictGold).toBeGreaterThan(tmA.leisureDistrictGold);
      expect(tmB.totalTourismGold).toBeGreaterThan(tmA.totalTourismGold);
    });

    it('T1-A8-02: night cycle (getNightModifiers) activates nightlife and nightlifeGold', () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      const dist = world.createDistrict(civ.id, 'Night Quarter');
      dist.specialization = 'tourism_leisure';

      seedCompletedLot(world, civ.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 28, 23, 'opera_house', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 30, 23, 'stadium', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 26, 26, 'police_station', { era: 3, districtId: dist.id });

      world.autoCycleDay = false;
      expect(getNightModifiers(0.35).isNight).toBe(false);
      world.dayTime = 0.35;
      const dayTm = { ...assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id)) };

      expect(getNightModifiers(0.92).isNight).toBe(true);
      world.dayTime = 0.92;
      const nightTm = assertTourismInvariants(civ, evaluateCitySystems(world).get(civ.id));

      expect(nightTm.isNightlifeActive).toBe(true);
      expect(nightTm.nightlifeGold).toBeGreaterThan(0);
      expect(nightTm.nightlifeGold).toBeGreaterThan(dayTm.nightlifeGold);
    });

    it('T1-A8-03: night_markets ordinance and night_owl transit boost nightlifeGold', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      for (const [w, c, nightBoost] of [
        [worldA, civA, false],
        [worldB, civB, true],
      ] as const) {
        w.autoCycleDay = false;
        w.dayTime = 0.92;
        const dist = w.createDistrict(c.id, 'Night Market');
        dist.specialization = 'tourism_leisure';
        seedCompletedLot(w, c.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 28, 23, 'opera_house', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 26, 26, 'transit_depot', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 27, 26, 'police_station', { era: 3, districtId: dist.id });
        for (let x = 21; x <= 30; x++) w.tiles[25][x].hasBusStop = true;
        w.createTransitLine({
          civId: c.id,
          mode: 'bus',
          from: { x: 21, y: 25 },
          to: { x: 30, y: 25 },
          schedule: nightBoost ? 'night_owl' : 'all_day',
        });
        if (nightBoost) {
          c.ordinances.night_markets = true;
        }
      }

      const tmA = assertTourismInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const tmB = assertTourismInvariants(civB, evaluateCitySystems(worldB).get(civB.id));

      expect(tmB.nightlifeGold).toBeGreaterThan(tmA.nightlifeGold);
      expect(tmB.totalTourismGold).toBeGreaterThan(tmA.totalTourismGold);
    });

    it('T1-A8-04: grand_casino_strip deal boosts nightlifeGold and totalTourismGold', () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        w.autoCycleDay = false;
        w.dayTime = 0.92;
        const dist = w.createDistrict(c.id, 'Strip');
        dist.specialization = 'tourism_leisure';
        seedCompletedLot(w, c.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 28, 24, 'emporium', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 29, 23, 'museum', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 26, 26, 'police_station', { era: 3, districtId: dist.id });
      }
      worldB.acceptDeal('grand_casino_strip');

      const tmA = assertTourismInvariants(civA, evaluateCitySystems(worldA).get(civA.id));
      const tmB = assertTourismInvariants(civB, evaluateCitySystems(worldB).get(civB.id));

      expect(tmB.nightlifeGold).toBeGreaterThan(tmA.nightlifeGold);
      expect(tmB.totalTourismGold).toBeGreaterThan(tmA.totalTourismGold);
    });

    it('T1-A8-05: cultural and leisure landmark synergy lifts tourism revenue and treasury gold', async () => {
      const [worldA, worldB] = createCleanPair();
      const civA = buildBaseCity(worldA, { era: 3, pop: 80, apartments: 5 });
      const civB = buildBaseCity(worldB, { era: 3, pop: 80, apartments: 5 });

      for (const [w, c] of [
        [worldA, civA],
        [worldB, civB],
      ] as const) {
        w.autoCycleDay = false;
        const dist = w.createDistrict(c.id, 'Plaza');
        dist.specialization = 'tourism_leisure';
        seedCompletedLot(w, c.id, 26, 24, 'airdock', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 27, 24, 'tavern', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 28, 24, 'emporium', { era: 3, districtId: dist.id });
        seedCompletedLot(w, c.id, 26, 26, 'police_station', { era: 3, districtId: dist.id });
      }

      const distB = worldB.districts[0];
      seedCompletedLot(worldB, civB.id, 29, 23, 'museum', { era: 3, districtId: distB.id });
      seedCompletedLot(worldB, civB.id, 31, 24, 'observation_tower', { era: 3, districtId: distB.id });
      seedCompletedLot(worldB, civB.id, 33, 23, 'opera_house', { era: 3, districtId: distB.id });
      seedCompletedLot(worldB, civB.id, 35, 23, 'stadium', { era: 3, districtId: distB.id });

      const goldA0 = civA.gold;
      const goldB0 = civB.gold;
      await stepTicks(worldA, 1, { dayTime: 0.92 });
      await stepTicks(worldB, 1, { dayTime: 0.92 });

      const tmA = assertTourismInvariants(civA);
      const tmB = assertTourismInvariants(civB);

      expect(tmB.culturalAppealScore).toBeGreaterThan(tmA.culturalAppealScore);
      expect(tmB.leisureDistrictGold).toBeGreaterThan(tmA.leisureDistrictGold);
      expect(tmB.nightlifeGold).toBeGreaterThan(tmA.nightlifeGold);
      expect(tmB.totalTourismGold).toBeGreaterThan(tmA.totalTourismGold);
      expect(civB.gold - goldB0).toBeGreaterThan(civA.gold - goldA0);
    });
  });

  // =========================================================================
  // Area 9: Stadium & Opera House Post-Event Surges (5 Tests)
  // =========================================================================
  describe('Area 9: Stadium & Opera House Post-Event Surges', () => {
    it('T1-A9-01: stadium cycles through event and post_event_surge with roadSurgeLoad > 0', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });

      let sawEvent = false;
      let sawSurge = false;
      let surgeLoad = 0;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const tm = assertTourismInvariants(civ);
        const v = tm.activeEventSurges.find((s) => s.structure === 'stadium');
        if (v?.phase === 'event') sawEvent = true;
        if (v?.phase === 'post_event_surge') {
          sawSurge = true;
          surgeLoad = v.roadSurgeLoad;
          expect(v.ticksRemaining).toBeGreaterThan(0);
          break;
        }
      }
      expect(sawEvent || sawSurge).toBe(true);
      expect(sawSurge).toBe(true);
      expect(surgeLoad).toBeGreaterThan(0);
    }, 45_000);

    it('T1-A9-02: opera_house enters post_event_surge with roadSurgeLoad > 0', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'opera_house', { era: 3 });

      let sawSurge = false;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const tm = assertTourismInvariants(civ);
        const v = tm.activeEventSurges.find((s) => s.structure === 'opera_house');
        if (v?.phase === 'post_event_surge') {
          sawSurge = true;
          expect(v.roadSurgeLoad).toBeGreaterThan(0);
          break;
        }
      }
      expect(sawSurge).toBe(true);
    }, 45_000);

    it('T1-A9-03: post_event_surge spikes road eventSurgeLoad, trafficLoad, and eventSurgeCongestionTiles', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6 });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });

      evaluateCitySystems(world);
      const idleLoad = world.tiles[25][26].eventSurgeLoad ?? 0;
      const idleCong = readTourism(civ)!.eventSurgeCongestionTiles;

      let surgeHit = false;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const tm = assertTourismInvariants(civ);
        const v = tm.activeEventSurges.find((s) => s.structure === 'stadium');
        if (v?.phase === 'post_event_surge') {
          surgeHit = true;
          expect(world.tiles[25][26].eventSurgeLoad ?? 0).toBeGreaterThan(idleLoad);
          expect(world.tiles[25][26].trafficLoad ?? 0).toBeGreaterThan(0);
          expect(tm.eventSurgeCongestionTiles).toBeGreaterThan(idleCong);
          break;
        }
      }
      expect(surgeHit).toBe(true);
    }, 45_000);

    it('T1-A9-04: post_event_surge boosts transitRidershipBoost and TransitLine eventSurgeRiders', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6 });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });
      seedCompletedLot(world, civ.id, 29, 24, 'transit_depot', { era: 3 });
      for (let x = 21; x <= 29; x++) world.tiles[25][x].hasBusStop = true;
      world.createTransitLine({
        civId: civ.id,
        mode: 'bus',
        from: { x: 21, y: 25 },
        to: { x: 29, y: 25 },
      });

      evaluateCitySystems(world);
      const idleRidership = civ.commuteStats?.transitRidership ?? 0;

      let surgeBoosted = false;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const tm = assertTourismInvariants(civ);
        const v = tm.activeEventSurges.find((s) => s.structure === 'stadium');
        if (v?.phase === 'post_event_surge') {
          expect(v.transitRidershipBoost).toBeGreaterThan(0);
          expect(tm.eventTransitRidershipBoost).toBeGreaterThan(0);
          expect(civ.commuteStats?.transitRidership ?? 0).toBeGreaterThan(idleRidership);
          surgeBoosted = true;
          break;
        }
      }
      expect(surgeBoosted).toBe(true);
    }, 45_000);

    it('T1-A9-05: post_event_surge decays cleanly back to idle and clears road eventSurgeLoad', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'stadium', { era: 3 });

      let rem = 0;
      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1);
        const v = readTourism(civ)?.activeEventSurges.find((s) => s.structure === 'stadium');
        if (v?.phase === 'post_event_surge') {
          rem = v.ticksRemaining;
          break;
        }
      }
      expect(rem).toBeGreaterThan(0);

      let decayed = false;
      for (let i = 0; i < rem + 4; i++) {
        world.events = (world.events ?? []).filter((e) => !isTransientKind(e.kind));
        await stepTicks(world, 1);
        const tm = assertTourismInvariants(civ);
        const vAfter = tm.activeEventSurges.find((s) => s.structure === 'stadium');
        if (vAfter === undefined || vAfter.phase === 'idle') {
          expect(tm.eventTransitRidershipBoost).toBe(0);
          expect(tm.eventSurgeCongestionTiles).toBe(0);
          expect(world.tiles[25][26].eventSurgeLoad ?? 0).toBe(0);
          decayed = true;
          break;
        }
      }
      expect(decayed).toBe(true);
    }, 45_000);
  });

  // =========================================================================
  // Area 10: Wave 4 UI Exposure, Advisors & Persistence (6 Tests)
  // =========================================================================
  describe('Area 10: Wave 4 UI Exposure, Advisors & Persistence', () => {
    it('T1-A10-01: toSnapshot / restoreFromSnapshot preserves all Wave 4 civ and tile state', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 85, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'university', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 23, 'stadium', { era: 3 });
      seedCompletedLot(world, civ.id, 32, 24, 'airdock', { era: 3 });
      const arts = seedAndExcavateRuinsBatch(world, civ.id, 70, 70, 4, 600);
      slotArtifactViaApi(world, civ.id, arts[0].id, 28, 23);

      for (let i = 0; i < 135; i++) {
        await stepTicks(world, 1, { dayTime: 0.92 });
        if (readTourism(civ)?.activeEventSurges.some((s) => s.phase === 'post_event_surge')) break;
      }

      const restored = roundTripSnapshot(world, 'snapshot', true);
      const rCiv = restored.getChosenCiv();

      expect(rCiv.workforce).toEqual(civ.workforce);
      expect(rCiv.demographics).toEqual(civ.demographics);
      expect(rCiv.migration).toEqual(civ.migration);
      expect(rCiv.archaeology).toEqual(civ.archaeology);
      expect(rCiv.tourism).toEqual(civ.tourism);
      expect(restored.tiles[70][70].ruinArtifactSeed).toBe(world.tiles[70][70].ruinArtifactSeed);
      expect(restored.tiles[70][70].excavated).toBe(true);
      expect(restored.tiles[25][30].eventSurgeLoad).toBe(world.tiles[25][30].eventSurgeLoad);
    }, 45_000);

    it('T1-A10-02: serialize / decodePackedTiles round-trips Wave 4 state and stays bit-aligned for 2 ticks', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 85, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
      seedCompletedLot(world, civ.id, 27, 24, 'university', { era: 3 });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3 });
      seedCompletedLot(world, civ.id, 30, 24, 'airdock', { era: 3 });
      const arts = seedAndExcavateRuinsBatch(world, civ.id, 70, 70, 3, 700);
      slotArtifactViaApi(world, civ.id, arts[0].id, 28, 23);
      await stepTicks(world, 1, { dayTime: 0.92 });
      evaluateCitySystems(world);

      const restored = roundTripSnapshot(world, 'serialize', true);
      const rCiv = restored.getChosenCiv();
      expect(rCiv.workforce).toEqual(civ.workforce);
      expect(rCiv.demographics).toEqual(civ.demographics);
      expect(rCiv.archaeology).toEqual(civ.archaeology);
      expect(rCiv.tourism).toEqual(civ.tourism);
      expect(restored.tiles[70][70].excavated).toBe(true);

      await stepTicks(world, 2, { dayTime: 0.92 });
      await stepTicks(restored, 2, { dayTime: 0.92 });
      const rAfter = restored.getChosenCiv();
      expect(rAfter.workforce).toEqual(civ.workforce);
      expect(rAfter.demographics!.youth).toBe(civ.demographics!.youth);
      expect(rAfter.demographics!.workingAge).toBe(civ.demographics!.workingAge);
      expect(rAfter.demographics!.seniors).toBe(civ.demographics!.seniors);
      expect(rAfter.demographics!.avgCohortAgeYears).toBeCloseTo(civ.demographics!.avgCohortAgeYears, 1);
      expect(rAfter.tourism).toEqual(civ.tourism);
    });

    it('T1-A10-03: population === Math.floor(residents) === cohort sum and educationLevel tracks skilled share', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 6 });

      const edus: number[] = [];
      evaluateCitySystems(world);
      for (let tick = 0; tick <= 2; tick++) {
        if (tick === 1) {
          seedCompletedLot(world, civ.id, 26, 24, 'school', { era: 3 });
          seedCompletedLot(world, civ.id, 27, 24, 'workshop', { era: 3 });
        }
        if (tick === 2) {
          seedCompletedLot(world, civ.id, 28, 24, 'university', { era: 3 });
          seedCompletedLot(world, civ.id, 29, 24, 'university', { era: 3 });
        }
        const dm = assertDemographicsInvariants(civ);
        assertWorkforceInvariants(civ);
        expect(civ.population).toBe(Math.floor(civ.residents));
        expect(civ.population).toBe(dm.youth + dm.workingAge + dm.seniors);
        edus.push(civ.educationLevel);
        if (tick < 2) await stepTicks(world, 1);
      }
      expect(edus[2]).toBeGreaterThan(edus[0]);
    });

    it('T1-A10-04: advisors emit urgent/warn diagnostics under Wave 4 stress and good on healthy cities', async () => {
      const worldA = createCleanWorld({ rivals: true });
      const civA = buildBaseCity(worldA, { era: 3, pop: 90, apartments: 6, taxRate: 18 });
      seedCompletedLot(worldA, civA.id, 26, 24, 'office_tower', { era: 3 });
      seedCompletedLot(worldA, civA.id, 27, 24, 'office_tower', { era: 3 });
      seedCompletedLot(worldA, civA.id, 28, 23, 'museum', { era: 3 });
      for (let i = 0; i < 4; i++) seedCompletedLot(worldA, civA.id, 21 + i, 27, 'factory', { era: 3 });
      uncoverTunnelArtifactsBatch(worldA, civA.id, 2);
      await stepTicks(worldA, 1, { dayTime: 0.92 });

      const oraclesA = worldA.getOracles();
      const demoA = oraclesA.find((r) => r.id === 'demographics');
      const tourA = oraclesA.find((r) => r.id === 'tourism');
      expect(demoA).toBeDefined();
      expect(tourA).toBeDefined();
      expect(['warn', 'urgent']).toContain(demoA!.status);
      expect(['warn', 'urgent']).toContain(tourA!.status);

      const worldB = createCleanWorld();
      const civB = buildBaseCity(worldB, { era: 3, pop: 70, apartments: 6, taxRate: 6 });
      seedCompletedLot(worldB, civB.id, 26, 24, 'hospital', { era: 3 });
      seedCompletedLot(worldB, civB.id, 27, 24, 'park', { era: 3 });
      seedCompletedLot(worldB, civB.id, 28, 24, 'school', { era: 3 });
      seedCompletedLot(worldB, civB.id, 29, 24, 'university', { era: 3 });
      seedCompletedLot(worldB, civB.id, 25, 24, 'police_station', { era: 3 });
      seedCompletedLot(worldB, civB.id, 30, 23, 'museum', { era: 3 });
      seedCompletedLot(worldB, civB.id, 32, 24, 'courthouse', { era: 3 });
      seedCompletedLot(worldB, civB.id, 33, 24, 'airdock', { era: 3 });
      seedCompletedLot(worldB, civB.id, 34, 23, 'cathedral', { era: 3 });
      uncoverTunnelArtifactsBatch(worldB, civB.id, 2);
      evaluateCitySystems(worldB);
      autoCurateArtifactsViaApi(worldB, civB.id);
      worldB.dayTime = 0.35;
      evaluateCitySystems(worldB);

      const oraclesB = worldB.getOracles();
      const demoB = oraclesB.find((r) => r.id === 'demographics')!;
      const tourB = oraclesB.find((r) => r.id === 'tourism')!;
      expect(demoB.status).toBe('good');
      expect(tourB.status).toBe('good');
    });

    it('T1-A10-05: HUD Census, Regional, Inspector, and City Hall panels expose live Wave 4 telemetry', async () => {
      const world = createCleanWorld({ rivals: true });
      const civ = buildBaseCity(world, { era: 3, pop: 90, apartments: 6, taxRate: 11 });
      const dist = world.createDistrict(civ.id, 'Civic Center');
      dist.specialization = 'tourism_leisure';
      for (let x = 21; x <= 25; x++) world.tiles[26][x].districtId = dist.id;
      seedCompletedLot(world, civ.id, 26, 24, 'office_tower', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 27, 24, 'school', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 28, 23, 'museum', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 30, 23, 'stadium', { era: 3, districtId: dist.id });
      seedCompletedLot(world, civ.id, 32, 24, 'airdock', { era: 3, districtId: dist.id });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 2);
      slotArtifactViaApi(world, civ.id, arts[0].id, 28, 23);
      await stepTicks(world, 1, { dayTime: 0.92 });

      await withUiHarness(world, (ctx) => {
        ctx.hud.updateMetrics(world);
        const censusHtml = ctx.getEl('city-census-panel').innerHTML;
        expect(censusHtml).toContain('Tiers:');
        expect(censusHtml).toContain('Staffing:');
        expect(censusHtml).toContain('Cohorts:');
        expect(censusHtml).toContain('Pensions:');
        expect(censusHtml).toContain('Tourists:');
        expect(censusHtml).toContain('Nightlife:');
        expect(censusHtml).toContain('Relics:');

        const regionalHtml = ctx.getEl('regional-telemetry-mini').innerHTML;
        expect(regionalHtml).toContain('Talent Flow');
        expect(regionalHtml).toContain('Tourism Gateways');

        ctx.hud.updateInspector(world.tiles[24][26], world, false);
        expect(ctx.getEl('tile-inspector').innerHTML).toContain('Skilled Staffing');

        // Secondary tile of 2x2 museum resolves anchor curation card
        ctx.hud.updateInspector(world.tiles[24][29], world, false);
        expect(ctx.getEl('tile-inspector').innerHTML).toContain('Curation (1/');

        ctx.modals.openCityHall();
        expect(ctx.getEl('city-dialog').open).toBe(true);
        const wfBody = ctx.getEl('city-workforce-body').innerHTML;
        expect(wfBody).toContain('3-Tier Workforce Pipeline');
        expect(wfBody).toContain('High-Era Staffing Bottlenecks');
        expect(wfBody).toContain('Generational Cohorts');
        expect(wfBody).toContain('Brain Drain');

        const tmBody = ctx.getEl('city-tourism-curation-body').innerHTML;
        expect(tmBody).toContain('Multi-Gateway Visitor Arrivals');
        expect(tmBody).toContain('Leisure, Nightlife');
        expect(tmBody).toContain('Archaeology');
      });
    });

    it('T1-A10-06: interactive Museum/Cathedral Curation UI buttons slot, unslot, and auto-curate via DOM clicks', async () => {
      const world = createCleanWorld();
      const civ = buildBaseCity(world, { era: 3, pop: 80, apartments: 5 });
      seedCompletedLot(world, civ.id, 26, 23, 'museum', { era: 3 });
      const arts = uncoverTunnelArtifactsBatch(world, civ.id, 12);
      const matched = findMatchingThemeArtifacts(arts, 2);
      expect(matched.length).toBe(2);
      evaluateCitySystems(world);

      await withUiHarness(world, (ctx) => {
        ctx.modals.openCityHall();
        const tourismBody = ctx.getEl('city-tourism-curation-body');

        const btn1 = tourismBody.querySelector(
          `button[data-curation-slot="${matched[0].id}"][data-slot-x="26"][data-slot-y="23"]`
        );
        expect(btn1).not.toBeNull();
        btn1!.click();
        expect(civ.archaeology!.artifacts.find((a) => a.id === matched[0].id)!.slottedAt).toEqual({
          x: 26,
          y: 23,
          structure: 'museum',
        });

        const btn2 = tourismBody.querySelector(
          `button[data-curation-slot="${matched[1].id}"][data-slot-x="26"][data-slot-y="23"]`
        );
        expect(btn2).not.toBeNull();
        btn2!.click();
        expect(civ.archaeology!.activeSetCount).toBe(1);
        expect(tourismBody.innerHTML).toContain('Set Bonus');

        const unslotBtn = tourismBody.querySelector(
          `button[data-curation-unslot="${matched[0].id}"]`
        );
        expect(unslotBtn).not.toBeNull();
        unslotBtn!.click();
        expect(civ.archaeology!.artifacts.find((a) => a.id === matched[0].id)!.slottedAt).toBeUndefined();

        const autoBtn = tourismBody.querySelector('button[data-curation-auto="1"]');
        expect(autoBtn).not.toBeNull();
        expect(autoBtn!.disabled).toBe(false);
        autoBtn!.click();
        const slot = civ.archaeology!.slots.find((s) => s.x === 26 && s.y === 23)!;
        expect(slot.slottedArtifactIds.length).toBe(slot.capacity);
      });
    });
  });
});
