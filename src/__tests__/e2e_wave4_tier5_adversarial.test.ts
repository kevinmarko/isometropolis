import { describe, expect, it } from 'vitest';
import { generateOracleReports } from '../sim/advisors.ts';
import { CALENDAR_DEFAULTS } from '../sim/calendar.ts';
import { evaluateCitySystems, getCachedCitySystems } from '../sim/citySystems.ts';
import { computeRegionalCompetition } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCivilizationFactions } from '../sim/factions.ts';
import { createWorldMap } from '../sim/mapGen.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { recommendSmartToolForTile } from '../sim/smartTools.ts';
import {
  evaluateCivTourism,
  isFerryLineActive,
  isFerryTerminalBlockaded,
  recomputeCurationState,
} from '../sim/tourism.ts';
import { getNightOwlCommercialMultiplier } from '../sim/transitEconomics.ts';
import { evaluateNavalBlockades } from '../sim/warfare.ts';
import {
  computePensionMetrics,
  computeTreasuryPensionDrag,
  createDefaultDemographics,
  evaluateCivWorkforceAndDemographics,
  getCivActiveWorkforce,
  stepWorkforceAndMigrationTick,
} from '../sim/workforce.ts';
import { MAP_SIZE, type MapPreset, type Tile, type WorldSnapshot } from '../types.ts';
import {
  assertDemographicsInvariants,
  assertWorkforceInvariants,
  clearRectArena,
  createIsolatedWorld,
  createMatchedCityPair,
  placeTool,
  readArchaeology,
  readMigration,
  readTourism,
  readWorkforce,
  seedCompletedLot,
  stepTicks,
  withUiHarness,
} from './support/e2eWave4Harness.ts';

function setupCoastalDualCivArena(seed = 5050): {
  world: WorldState;
  civ1Id: number;
  civ2Id: number;
} {
  const world = createIsolatedWorld('living_pantheon', seed, {
    rivals: true,
    treasury: { food: 1000, wood: 1000, stone: 1000, gold: 2500, knowledge: 600 },
  });
  for (const c of world.civs) {
    if (c.id !== 1 && c.id !== 2) c.isAlive = false;
  }
  clearRectArena(world, 20, 20, 30, 30, { ownerCivId: 1, roadSpineY: 30, waterPipe: true });
  clearRectArena(world, 60, 20, 30, 30, { ownerCivId: 2, roadSpineY: 30, waterPipe: true });

  const c1 = world.getCiv(1)!;
  const c2 = world.getCiv(2)!;
  c1.era = 3;
  c1.capital = { x: 25, y: 30 };
  c1.cities = [{ x: 25, y: 30 }];
  c1.residents = 90;
  c1.population = 90;
  c2.era = 3;
  c2.capital = { x: 65, y: 30 };
  c2.cities = [{ x: 65, y: 30 }];
  c2.residents = 90;
  c2.population = 90;
  c1.relations[2] = 'war';
  c2.relations[1] = 'war';

  for (const [cid, ox] of [[1, 20], [2, 60]] as const) {
    seedCompletedLot(world, cid, ox + 5, 30, 'town_hall', { era: 3 });
    seedCompletedLot(world, cid, ox + 7, 29, 'power_plant', { era: 3 });
    seedCompletedLot(world, cid, ox + 8, 29, 'aqueduct', { era: 3 });
    for (let i = 0; i < 4; i++) {
      seedCompletedLot(world, cid, ox + 9 + i, 29, 'apartment', { era: 3 });
    }
  }

  for (let y = 32; y <= 37; y++) {
    for (let x = 26; x <= 38; x++) {
      const wt = world.tiles[y][x];
      wt.elevation = 0;
      wt.terrain = 'water';
      wt.structure = 'none';
      wt.ownerCivId = null;
      wt.blockaded = false;
    }
  }
  world.recalculatePopAndCap();
  return { world, civ1Id: 1, civ2Id: 2 };
}

describe('Wave 4 Tier 5 — White-Box Adversarial Hardening', () => {
  it('T5-01: custom water-anchored ferry line & blockaded ferry_terminal transitGrid/transferHub/surge suppression (Obs 1)', () => {
    const { world, civ1Id, civ2Id } = setupCoastalDualCivArena(5101);
    const t1 = seedCompletedLot(world, civ1Id, 28, 31, 'ferry_terminal', { era: 3 });
    const t2 = seedCompletedLot(world, civ1Id, 34, 31, 'ferry_terminal', { era: 3 });
    seedCompletedLot(world, civ1Id, 28, 29, 'museum', { era: 3 });
    seedCompletedLot(world, civ1Id, 30, 28, 'stadium', { era: 3 });
    // Connect a bus line to (28,30) so transferHub would trigger if ferry remained active
    world.createTransitLine({
      civId: civ1Id,
      mode: 'bus',
      from: { x: 22, y: 30 },
      to: { x: 28, y: 30 },
      fleetSize: 2,
    });
    // Custom ferry line anchored on water tiles directly south of both terminals
    const customFerry = world.createTransitLine({
      civId: civ1Id,
      mode: 'ferry',
      from: { x: 28, y: 32 },
      to: { x: 34, y: 32 },
    })!;
    expect(customFerry).not.toBeNull();

    // Park enemy warship adjacent to terminal 1 (within r <= 6.5 of both terminals)
    world.spawnUnit({
      role: 'warship',
      civId: civ2Id,
      x: 31.5,
      y: 33.5,
      tx: 31.5,
      ty: 33.5,
      state: 'idle',
      homeX: 65,
      homeY: 30,
      carryType: 'none',
      carryAmount: 0,
      hp: 150,
      maxHp: 150,
      attack: 25,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    evaluateNavalBlockades(world);
    expect(t1.blockaded).toBe(true);
    expect(t2.blockaded).toBe(true);
    expect(isFerryTerminalBlockaded(world.tiles, t1)).toBe(true);
    expect(isFerryLineActive(world.tiles, customFerry)).toBe(false);

    world.totalTicks = 2;
    const sys = evaluateCitySystems(world).get(civ1Id)!;
    expect(sys.ferryLinesCount).toBe(0);
    expect(sys.tourism!.arrivalsByGateway.ferry).toBe(0);
    // Blockaded ferry_terminal must NOT stamp transitGrid (+82) onto itself or neighboring tile
    expect(world.tiles[31][28].transitCoverage ?? 0).toBeLessThan(82);
    expect(world.tiles[31][28].transferHub).toBe(false);
    // Blockaded custom ferry line must not receive event surge riders or transfer hub status
    const liveCustomFerry = world.transitLines.find((l) => l.id === customFerry.id)!;
    expect(liveCustomFerry).toBeDefined();
    expect(liveCustomFerry.eventSurgeRiders).toBeUndefined();
    expect(liveCustomFerry.isTransferHub).toBe(false);
  });

  it('T5-02: ferry_terminal at buildProgress 80..99 is blockaded by evaluateNavalBlockades (Obs 2)', () => {
    const { world, civ1Id, civ2Id } = setupCoastalDualCivArena(5102);
    const ft = seedCompletedLot(world, civ1Id, 28, 31, 'ferry_terminal', { era: 3 });
    ft.buildProgress = 85;
    seedCompletedLot(world, civ1Id, 30, 28, 'museum', { era: 3 });

    world.spawnUnit({
      role: 'warship',
      civId: civ2Id,
      x: 28.5,
      y: 33.5,
      tx: 28.5,
      ty: 33.5,
      state: 'idle',
      homeX: 65,
      homeY: 30,
      carryType: 'none',
      carryAmount: 0,
      hp: 150,
      maxHp: 150,
      attack: 25,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });

    const report = evaluateNavalBlockades(world);
    expect(ft.blockaded).toBe(true);
    expect(report.blockadedFerriesByCiv?.get(civ1Id)?.length ?? 0).toBe(1);

    const sys = evaluateCitySystems(world).get(civ1Id)!;
    expect(sys.tourism!.arrivalsByGateway.ferry).toBe(0);
  });

  it('T5-03: diplomacy tourismCompBoost/tourismWeightBonus drop when gateways are blockaded & 4-civ tourismSharePct sums to 100 (Obs 3)', () => {
    const [worldOpen, worldBlocked] = createMatchedCityPair('living_pantheon', 5103, {
      rivals: true,
    });
    for (const w of [worldOpen, worldBlocked]) {
      for (const c of w.civs) {
        if (c.id !== 1 && c.id !== 2) c.isAlive = false;
      }
      clearRectArena(w, 20, 20, 24, 24, { ownerCivId: 1, roadSpineY: 30, waterPipe: true });
      clearRectArena(w, 60, 20, 20, 20, { ownerCivId: 2, roadSpineY: 30, waterPipe: true });
      for (const [cid, ox] of [[1, 20], [2, 60]] as const) {
        const c = w.getCiv(cid)!;
        c.era = 3;
        c.capital = { x: ox + 4, y: 30 };
        c.cities = [{ x: ox + 4, y: 30 }];
        c.residents = 80;
        c.population = 80;
        seedCompletedLot(w, cid, ox + 4, 30, 'town_hall', { era: 3 });
        seedCompletedLot(w, cid, ox + 6, 29, 'power_plant', { era: 3 });
        seedCompletedLot(w, cid, ox + 7, 29, 'aqueduct', { era: 3 });
      }
      for (let x = 24; x <= 32; x++) {
        w.tiles[32][x].elevation = 0;
        w.tiles[32][x].terrain = 'water';
      }
      seedCompletedLot(w, 1, 27, 31, 'ferry_terminal', { era: 3 });
      seedCompletedLot(w, 1, 24, 27, 'museum', { era: 3 });
      seedCompletedLot(w, 1, 28, 27, 'cathedral', { era: 3 });
      seedCompletedLot(w, 1, 32, 27, 'opera_house', { era: 3 });
      seedCompletedLot(w, 1, 36, 27, 'stadium', { era: 3 });
      const c1 = w.getCiv(1)!;
      c1.archaeology = {
        artifacts: [
          { id: 's1', name: 'Solar 1', theme: 'ancient_solar', source: 'ruins', discoveredTick: 1, slottedAt: { x: 24, y: 27, structure: 'museum' } },
          { id: 's2', name: 'Solar 2', theme: 'ancient_solar', source: 'ruins', discoveredTick: 2, slottedAt: { x: 24, y: 27, structure: 'museum' } },
          { id: 's3', name: 'Solar 3', theme: 'ancient_solar', source: 'ruins', discoveredTick: 3, slottedAt: { x: 24, y: 27, structure: 'museum' } },
          { id: 'i1', name: 'Civic 1', theme: 'imperial_civic', source: 'ruins', discoveredTick: 4, slottedAt: { x: 28, y: 27, structure: 'cathedral' } },
          { id: 'i2', name: 'Civic 2', theme: 'imperial_civic', source: 'ruins', discoveredTick: 5, slottedAt: { x: 28, y: 27, structure: 'cathedral' } },
        ],
        slots: [],
        activeSetCount: 0,
        totalTourismBonus: 0,
        totalLoreBonus: 0,
        totalFaithBonus: 0,
      };
      w.recalculatePopAndCap();
    }

    worldBlocked.tiles[31][27].blockaded = true;
    worldBlocked.tiles[32][27].blockaded = true;

    const sysOpen = evaluateCitySystems(worldOpen);
    const sysBlocked = evaluateCitySystems(worldBlocked);
    const compOpen = computeRegionalCompetition(worldOpen, sysOpen);
    const compBlocked = computeRegionalCompetition(worldBlocked, sysBlocked);

    expect(sysOpen.get(1)!.tourism!.visitorsTotal).toBeGreaterThan(0);
    expect(sysBlocked.get(1)!.tourism!.visitorsTotal).toBe(0);
    expect(compBlocked.get(1)!.competitivenessScore).toBeLessThan(compOpen.get(1)!.competitivenessScore);
    expect(compBlocked.get(1)!.tourismSharePct).toBeLessThan(compOpen.get(1)!.tourismSharePct);

    // 4-civ exact sum === 100 check with near-equal top-3 and weak 4th
    const w4 = createIsolatedWorld('living_pantheon', 5104, { rivals: true });
    for (const c of w4.civs) {
      c.isAlive = true;
      c.era = 3;
      c.residents = c.id === 4 ? 10 : 90;
      c.population = c.id === 4 ? 10 : 90;
      c.taxRate = c.id === 4 ? 16 : 9;
    }
    const comp4 = computeRegionalCompetition(w4);
    let sum = 0;
    for (const c of w4.civs) {
      const pct = comp4.get(c.id)!.tourismSharePct;
      expect(pct).toBeGreaterThanOrEqual(0);
      expect(pct).toBeLessThanOrEqual(100);
      sum += pct;
    }
    expect(sum).toBe(100);
  });

  it('T5-04: WorldState.deserialize preserves migration.pushScore, educationLevel, workforce & legacy hydration + road repair (Obs 4)', async () => {
    const world = createIsolatedWorld('living_pantheon', 2026, { rivals: true, autoBuild: true });
    await stepTicks(world, 18, { yieldEvery: 6 });

    const liveCiv = world.getChosenCiv();
    const json = world.serialize();
    const restored = WorldState.deserialize(json);
    const deserCiv = restored.getChosenCiv();

    expect(deserCiv.population).toBe(liveCiv.population);
    expect(deserCiv.educationLevel).toBe(liveCiv.educationLevel);
    expect(deserCiv.migration).toEqual(liveCiv.migration);
    expect(deserCiv.workforce).toEqual(liveCiv.workforce);
    expect(deserCiv.demographics).toEqual(liveCiv.demographics);
    expect(deserCiv.tourism).toEqual(liveCiv.tourism);
    const cached = getCachedCitySystems(restored, deserCiv.id);
    expect(cached?.migration).toEqual(liveCiv.migration);

    // Legacy pre-Wave-4 save still hydrates Wave 4 fields cleanly
    const legacySnap = world.toSnapshot() as WorldSnapshot;
    for (const c of legacySnap.civs) {
      delete c.workforce;
      delete c.demographics;
      delete c.migration;
      delete c.archaeology;
      delete c.tourism;
    }
    const hydrated = WorldState.deserialize(JSON.stringify(legacySnap));
    const hCiv = hydrated.getChosenCiv();
    expect(readWorkforce(hCiv)).toBeDefined();
    expect(readMigration(hCiv)).toBeDefined();
    expect(readTourism(hCiv)).toBeDefined();
    assertWorkforceInvariants(hCiv);
    assertDemographicsInvariants(hCiv);
  });

  it('T5-05: workforce.ts & citySystems.ts stay NaN-free under corrupted NaN inputs and tiny-pop aging bounds (Obs 5 & 6)', () => {
    expect(createDefaultDemographics(Number.NaN).youth).toBe(0);
    expect(computePensionMetrics(Number.NaN, Number.NaN, Number.NaN)).toEqual({
      pensionCostGold: 0,
      netPensionBalanceGold: 0,
    });

    const world = createIsolatedWorld('living_pantheon', 5105, { rivals: false });
    clearRectArena(world, 25, 25, 20, 20, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.capital = { x: 28, y: 30 };
    civ.cities = [{ x: 28, y: 30 }];
    seedCompletedLot(world, 1, 28, 30, 'town_hall', { era: 3 });
    seedCompletedLot(world, 1, 30, 29, 'office_tower', { era: 3 });

    expect(getCivActiveWorkforce({ ...civ, population: Number.NaN, demographics: undefined })).toBe(6);

    civ.population = Number.NaN;
    civ.residents = Number.NaN;
    civ.taxRate = Number.NaN;
    const sysMap = evaluateCitySystems(world);
    const sys = sysMap.get(1)!;
    expect(Number.isFinite(sys.workforce)).toBe(true);
    expect(Number.isFinite(sys.taxGoldPerTick)).toBe(true);
    expect(Number.isFinite(sys.migration!.pushScore)).toBe(true);
    expect(Number.isFinite(sys.migration!.pullScore)).toBe(true);
    expect(Number.isFinite(sys.demographics!.pensionCostGold)).toBe(true);

    // Zero-pop high-era floor check
    civ.population = 0;
    civ.residents = 0;
    const zeroSys = evaluateCitySystems(world).get(1)!;
    expect(zeroSys.workforceTiers!.highEraStaffingMult).toBe(0.25);
    expect(zeroSys.workforceTiers!.staffingBottlenecks.find((b) => b.structure === 'office_tower')?.bottlenecked).toBe(true);

    // Tiny pop (1..7) aging loop safety
    civ.residents = 5;
    civ.population = 5;
    civ.housingCap = 5;
    const prevPace = CALENDAR_DEFAULTS.paceYearTicks;
    try {
      CALENDAR_DEFAULTS.paceYearTicks = 12;
      world.setPaceYearTicks(12);
      const mapForTick = evaluateCitySystems(world);
      for (let i = 0; i < 6; i++) {
        stepWorkforceAndMigrationTick(world, mapForTick);
      }
      assertDemographicsInvariants(civ);
      assertWorkforceInvariants(civ);
    } finally {
      CALENDAR_DEFAULTS.paceYearTicks = prevPace;
    }
  });

  it('T5-06: civ_subway passes under unexcavated ruins, and bulldozing a piped ruin loses its relic (Obs 7)', () => {
    const world = createIsolatedWorld('living_pantheon', 5106, {
      rivals: false,
      treasury: { food: 500, wood: 500, stone: 500, gold: 1000 },
    });
    clearRectArena(world, 25, 25, 16, 16, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.capital = { x: 28, y: 30 };
    civ.cities = [{ x: 28, y: 30 }];
    seedCompletedLot(world, 1, 28, 30, 'town_hall', { era: 3 });

    const ruinUnderSubway = world.tiles[28][32];
    ruinUnderSubway.structure = 'ruins';
    ruinUnderSubway.ruinArtifactSeed = 99991;
    ruinUnderSubway.excavated = undefined;

    placeTool(world, 'civ_subway', [{ x: 32, y: 28 }]);
    // The tube runs underneath: the site stays unexplored, waiting for a dig.
    expect(ruinUnderSubway.subwayTunnel).toBe(true);
    expect(ruinUnderSubway.structure).toBe('ruins');
    expect(ruinUnderSubway.excavated).toBeFalsy();
    expect(readArchaeology(civ)?.artifacts.some((a) => a.source === 'ruins') ?? false).toBe(false);

    // waterPipe + ruins: 1st smite_clear strips waterPipe, 2nd clears the ruin and its relic is lost
    const pipedRuin = world.tiles[28][34];
    pipedRuin.structure = 'ruins';
    pipedRuin.waterPipe = true;
    pipedRuin.ruinArtifactSeed = 77771;
    pipedRuin.excavated = undefined;
    const preCount = readArchaeology(civ)?.artifacts.length ?? 0;

    placeTool(world, 'smite_clear', [{ x: 34, y: 28 }]);
    expect(pipedRuin.waterPipe).toBe(false);
    expect(pipedRuin.structure).toBe('ruins');
    placeTool(world, 'smite_clear', [{ x: 34, y: 28 }]);
    expect(pipedRuin.structure).toBe('none');
    expect(readArchaeology(civ)?.artifacts.length ?? 0).toBe(preCount);
  });

  it('T5-07: curation state sanitizes stale/rival/overflow slottedAt & event surge cleans up on custom lines and cross-civ ferries (Obs 7)', () => {
    const { world, civ1Id, civ2Id } = setupCoastalDualCivArena(5107);
    const c1 = world.getCiv(civ1Id)!;
    const c2 = world.getCiv(civ2Id)!;
    c1.relations[civ2Id] = 'trade';
    c2.relations[civ1Id] = 'trade';

    const m1 = seedCompletedLot(world, civ1Id, 23, 27, 'museum', { era: 3 });
    const m2Rival = seedCompletedLot(world, civ2Id, 63, 27, 'museum', { era: 3 });
    c1.archaeology = {
      artifacts: [
        { id: 'a1', name: 'A1', theme: 'ancient_solar', source: 'ruins', discoveredTick: 1, slottedAt: { x: m1.x, y: m1.y, structure: 'museum' } },
        { id: 'a2', name: 'A2', theme: 'ancient_solar', source: 'ruins', discoveredTick: 2, slottedAt: { x: m1.x, y: m1.y, structure: 'museum' } },
        { id: 'a3', name: 'A3', theme: 'ancient_solar', source: 'ruins', discoveredTick: 3, slottedAt: { x: m1.x, y: m1.y, structure: 'museum' } },
        { id: 'a4-overflow', name: 'A4', theme: 'ancient_solar', source: 'ruins', discoveredTick: 4, slottedAt: { x: m1.x, y: m1.y, structure: 'museum' } },
        { id: 'a5-rival', name: 'A5', theme: 'imperial_civic', source: 'ruins', discoveredTick: 5, slottedAt: { x: m2Rival.x, y: m2Rival.y, structure: 'museum' } },
        { id: 'a6-grass', name: 'A6', theme: 'arcane_astral', source: 'tunnel', discoveredTick: 6, slottedAt: { x: 10, y: 10, structure: 'cathedral' } },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };

    const arch = recomputeCurationState(world, c1);
    expect(arch.slots.find((s) => s.x === m1.x && s.y === m1.y)?.slottedArtifactIds).toHaveLength(3);
    expect(arch.artifacts.find((a) => a.id === 'a4-overflow')?.slottedAt).toBeUndefined();
    expect(arch.artifacts.find((a) => a.id === 'a5-rival')?.slottedAt).toBeUndefined();
    expect(arch.artifacts.find((a) => a.id === 'a6-grass')?.slottedAt).toBeUndefined();

    // Custom bus near stadium does not double-count eventSurgeRiders across repeated evaluateCitySystems calls
    seedCompletedLot(world, civ1Id, 30, 28, 'stadium', { era: 3 });
    const bus = world.createTransitLine({
      civId: civ1Id,
      mode: 'bus',
      from: { x: 26, y: 30 },
      to: { x: 34, y: 30 },
    })!;
    world.dayTime = 0.92;
    world.totalTicks = 3;
    evaluateCitySystems(world);
    // The stadium's game is announced first (sim/events.ts); the crowd arrives a couple of ticks later.
    for (let i = 0; i < 135 && !(world.transitLines.find((l) => l.id === bus.id)?.eventSurgeRiders ?? 0); i++) {
      world.totalTicks++;
      evaluateCitySystems(world);
    }
    const liveBus1 = world.transitLines.find((l) => l.id === bus.id)!;
    const ridersAfterFirst = liveBus1.riders;
    const surgeAfterFirst = liveBus1.eventSurgeRiders ?? 0;
    expect(surgeAfterFirst).toBeGreaterThan(0);

    evaluateCitySystems(world);
    const liveBus2 = world.transitLines.find((l) => l.id === bus.id)!;
    expect(liveBus2.riders).toBe(ridersAfterFirst);
    expect(liveBus2.eventSurgeRiders).toBe(surgeAfterFirst);

    // Demolishing stadium clears eventSurgeRiders and eventSurgeLoad immediately
    world.destroyStructureAt(30, 28, false);
    evaluateCitySystems(world);
    const liveBus3 = world.transitLines.find((l) => l.id === bus.id)!;
    expect(liveBus3.eventSurgeRiders).toBeUndefined();
    expect(world.tiles[30][30].eventSurgeLoad).toBeUndefined();
  });

  it('T5-08: UI modals/HUD survive corrupted artifact theme & bottleneck structure, escape XSS, and refresh regional metricsKey (Obs 8)', async () => {
    const world = createIsolatedWorld('living_pantheon', 5108, { rivals: true });
    const civ = world.getChosenCiv();
    const xssPayload = '<img src=x onerror=alert(1)>';
    civ.name = `Realm ${xssPayload}`;
    const dist = world.createDistrict(civ.id, `District ${xssPayload}`);
    clearRectArena(world, 25, 25, 10, 10, { ownerCivId: civ.id, roadSpineY: 30 });
    seedCompletedLot(world, civ.id, 28, 30, 'town_hall', { era: 3, districtId: dist.id });
    seedCompletedLot(world, civ.id, 30, 28, 'museum', { era: 3, districtId: dist.id });
    evaluateCitySystems(world);

    civ.archaeology = {
      artifacts: [
        {
          id: `art-${xssPayload}`,
          name: `Relic ${xssPayload}`,
          theme: 'corrupted_theme' as unknown as 'ancient_solar',
          source: 'ruins',
          discoveredTick: 1,
        },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };
    civ.workforce = {
      ...(civ.workforce ?? {
        laborers: 10,
        artisans: 0,
        scholarsEngineers: 0,
        artisanCapacity: 0,
        scholarCapacity: 0,
        artisanSharePct: 0,
        scholarSharePct: 0,
        staffingBottlenecks: [],
        highEraStaffingMult: 1,
      }),
      staffingBottlenecks: [
        {
          structure: 'unknown_tower' as unknown as 'office_tower',
          buildingCount: 1,
          requiredScholars: 4,
          assignedScholars: 0,
          requiredArtisans: 4,
          assignedArtisans: 0,
          staffingRatio: 0.25,
          bottlenecked: true,
        },
      ],
    };

    await withUiHarness(world, async (ui) => {
      expect(() => ui.modals.renderCityHall()).not.toThrow();
      expect(() => ui.hud.updateMetrics(world)).not.toThrow();
      const tourismHtml = ui.getEl('city-tourism-curation-body').innerHTML;
      const wfHtml = ui.getEl('city-workforce-body').innerHTML;
      expect(tourismHtml).not.toContain('<img');
      expect(wfHtml).not.toContain('<img');
      expect(tourismHtml).toContain('&lt;img');

      // Mutate regionalCompetition without advancing totalTicks/renderDirtyVersion -> regionalMini must update
      civ.regionalCompetition = {
        civId: civ.id,
        competitivenessScore: 77,
        rank: 2,
        tourismSharePct: 41,
        poachedWorkersDelta: 3,
        competitionGoldPerTick: 2.5,
        transboundarySmogSent: 0,
        transboundarySmogReceived: 0,
      };
      ui.hud.updateMetrics(world);
      expect(ui.getEl('regional-telemetry-mini').innerHTML).toContain('#2 · 41% tour');

      civ.regionalCompetition = {
        ...civ.regionalCompetition,
        rank: 1,
        tourismSharePct: 84,
      };
      ui.hud.updateMetrics(world);
      expect(ui.getEl('regional-telemetry-mini').innerHTML).toContain('#1 · 84% tour');

      // Oracles produce valid finite diagnostics without throwing
      const oracles = generateOracleReports(world);
      expect(oracles.some((o) => o.id === 'demographics')).toBe(true);
      expect(oracles.some((o) => o.id === 'tourism')).toBe(true);
    });
  });

  it('T5-09: empty districtCohorts & mountain tunnel bore archaeology & tile-shape invariants', () => {
    const world = createIsolatedWorld('living_pantheon', 5109, { rivals: false });
    clearRectArena(world, 25, 25, 20, 20, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.capital = { x: 28, y: 30 };
    civ.cities = [{ x: 28, y: 30 }];
    seedCompletedLot(world, 1, 28, 30, 'town_hall', { era: 3 });
    // Empty district with zero buildings
    const emptyDist = world.createDistrict(1, 'Unbuilt Parkland');
    const sys = evaluateCitySystems(world).get(1)!;
    const emptyCohort = sys.demographics!.districtCohorts?.find((d) => d.districtId === emptyDist.id);
    expect(emptyCohort).toBeDefined();
    expect(emptyCohort!.population).toBe(0);
    expect(Number.isFinite(emptyCohort!.avgCohortAgeYears)).toBe(true);
    expect(emptyCohort!.hospitalAccessPct).toBe(0);

    // A mountain bore that replaces an unexplored ruin destroys its relic; the rock around it can still turn one up
    const mt = world.tiles[33][30];
    mt.elevation = 3;
    mt.terrain = 'mountain';
    mt.structure = 'ruins';
    mt.ruinArtifactSeed = 424242;
    mt.excavated = undefined;
    const boreRes = world.applyTunnelBore(
      { entry: { x: 29, y: 33 }, interior: [{ x: 30, y: 33 }], exit: { x: 31, y: 33 }, axis: 'EW' },
      'rail',
      'street',
      1
    );
    expect(boreRes).toBe(3);
    expect(mt.excavated).toBe(true);
    expect(readArchaeology(civ)!.artifacts.some((a) => a.source === 'ruins')).toBe(false);
    expect(readArchaeology(civ)!.artifacts.some((a) => a.source === 'tunnel')).toBe(true);

    // Every Tile field in Wave 4 exists on newly created map tiles (withCanonicalTileShape)
    const sampleTile: Tile = world.tiles[0][0];
    expect('ruinArtifactSeed' in sampleTile).toBe(true);
    expect('excavated' in sampleTile).toBe(true);
    expect('eventSurgeLoad' in sampleTile).toBe(true);
  });

  it('T5-10: aged avgCohortAgeYears stays invariant across evaluateCitySystems, restoreFromSnapshot, and WorldState.deserialize (Iter 2 Gap 1)', () => {
    const world = createIsolatedWorld('living_pantheon', 5210, { rivals: false });
    clearRectArena(world, 25, 25, 16, 16, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.capital = { x: 28, y: 30 };
    civ.cities = [{ x: 28, y: 30 }];
    seedCompletedLot(world, 1, 28, 30, 'town_hall', { era: 3 });
    for (let i = 0; i < 4; i++) {
      seedCompletedLot(world, 1, 29 + i, 29, 'apartment', { era: 3 });
    }
    civ.residents = 100;
    civ.population = 100;
    world.recalculatePopAndCap();
    civ.demographics = {
      youth: 28,
      workingAge: 60,
      seniors: 12,
      youthSharePct: 28,
      workingSharePct: 60,
      seniorSharePct: 12,
      avgCohortAgeYears: 42.1,
      schoolDemandFactor: 1,
      seniorCareDemandFactor: 1,
      hospitalAccessPct: 50,
      parkAccessPct: 50,
      transitAccessPct: 0,
      pensionCostGold: 1,
      netPensionBalanceGold: 1,
      agingAccumulator: 0,
      districtCohorts: [],
    };

    evaluateCitySystems(world);
    expect(civ.demographics!.avgCohortAgeYears).toBe(42.1);
    evaluateCitySystems(world);
    expect(civ.demographics!.avgCohortAgeYears).toBe(42.1);

    const snap = world.toSnapshot();
    const restoredSnap = new WorldState('living_pantheon', 1, true);
    restoredSnap.restoreFromSnapshot(snap, true);
    expect(restoredSnap.getChosenCiv().demographics!.avgCohortAgeYears).toBe(42.1);

    const deserialized = WorldState.deserialize(world.serialize());
    expect(deserialized.getChosenCiv().demographics!.avgCohortAgeYears).toBe(42.1);
  });

  it('T5-11: custom cross-civ ferry at war & blockaded night_owl ferry do not grant arrivals or commercial multiplier (Iter 2 Gap 2)', () => {
    const { world, civ1Id, civ2Id } = setupCoastalDualCivArena(5211);
    const c1 = world.getCiv(civ1Id)!;
    const c2 = world.getCiv(civ2Id)!;
    seedCompletedLot(world, civ1Id, 28, 31, 'ferry_terminal', { era: 3 });
    seedCompletedLot(world, civ2Id, 34, 31, 'ferry_terminal', { era: 3 });
    seedCompletedLot(world, civ1Id, 28, 29, 'museum', { era: 3 });
    seedCompletedLot(world, civ2Id, 63, 29, 'museum', { era: 3 });
    world.createTransitLine({
      civId: civ1Id,
      mode: 'bus',
      from: { x: 22, y: 30 },
      to: { x: 28, y: 30 },
      fleetSize: 2,
    });

    const warFerry = world.createTransitLine({
      civId: civ1Id,
      mode: 'ferry',
      from: { x: 28, y: 31 },
      to: { x: 34, y: 31 },
      schedule: 'night_owl',
    })!;
    expect(warFerry).not.toBeNull();
    expect(c1.relations[civ2Id]).toBe('war');

    const sysMap = evaluateCitySystems(world);
    expect(sysMap.get(civ1Id)!.ferryLinesCount).toBe(0);
    expect(sysMap.get(civ2Id)!.ferryLinesCount).toBe(0);
    const warC2FerryArrivals = sysMap.get(civ2Id)!.tourism!.arrivalsByGateway.ferry;
    const liveWarFerry = world.transitLines.find((l) => l.id === warFerry.id)!;
    expect(liveWarFerry.isTransferHub).toBe(false);
    expect(
      getNightOwlCommercialMultiplier(true, world.transitLines, civ1Id, world.tiles, world.civs)
    ).toBe(1.0);

    // Switching to trade activates the cross-civ night_owl ferry; blockading it suppresses 1.06x multiplier
    c1.relations[civ2Id] = 'trade';
    c2.relations[civ1Id] = 'trade';
    const tradeMap = evaluateCitySystems(world);
    expect(tradeMap.get(civ1Id)!.ferryLinesCount).toBeGreaterThanOrEqual(1);
    expect(tradeMap.get(civ2Id)!.ferryLinesCount).toBeGreaterThanOrEqual(1);
    expect(tradeMap.get(civ2Id)!.tourism!.arrivalsByGateway.ferry).toBeGreaterThan(warC2FerryArrivals);
    expect(
      getNightOwlCommercialMultiplier(true, world.transitLines, civ1Id, world.tiles, world.civs)
    ).toBe(1.06);

    world.tiles[31][28].blockaded = true;
    expect(getNightOwlCommercialMultiplier(true, world.transitLines, civ1Id, world.tiles)).toBe(1.0);
  });

  it('T5-12: workforce.ts:605-606 and diplomacy.ts computeRegionalCompetition stay NaN-free under corrupted NaN inputs (Iter 2 Gap 3)', () => {
    const world = createIsolatedWorld('living_pantheon', 5212, { rivals: true });
    const civ = world.getChosenCiv();
    const wfRes = evaluateCivWorkforceAndDemographics(
      world,
      civ,
      {
        schools: 1,
        workshops: 0,
        academies: Number.NaN,
        universities: Number.NaN,
        domes: 0,
        spaceports: 0,
        officeCount: 0,
        mageTowers: 0,
        avgLandValue: 50,
        avgPollution: 0,
        avgCrime: 0,
        transitPct: 0,
        effHealth: 80,
      },
      []
    );
    expect(wfRes.workforceTiers.universitiesCount).toBe(0);
    expect(wfRes.workforceTiers.academiesCount).toBe(0);

    civ.tourism!.visitorsTotal = Number.NaN;
    civ.tourism!.culturalAppealScore = Number.NaN;
    const comp = computeRegionalCompetition(world);
    let shareSum = 0;
    for (const c of world.civs) {
      if (!c.isAlive) continue;
      const profile = comp.get(c.id)!;
      expect(Number.isFinite(profile.competitivenessScore)).toBe(true);
      expect(Number.isFinite(profile.tourismSharePct)).toBe(true);
      expect(Number.isFinite(profile.poachedWorkersDelta)).toBe(true);
      expect(Number.isFinite(profile.competitionGoldPerTick)).toBe(true);
      shareSum += profile.tourismSharePct;
    }
    expect(shareSum).toBe(100);
  });

  it('T5-13: realtime structureCensus preserves ferry_terminal blockade across fresh and cached census walks', () => {
    const world = createIsolatedWorld('archipelago_realms', 5313, { rivals: true });
    clearRectArena(world, 25, 25, 16, 16, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    const rival = world.getCiv(2)!;
    civ.era = 3;
    civ.relations[rival.id] = 'war';
    rival.relations[civ.id] = 'war';

    for (let x = 28; x <= 34; x++) {
      world.tiles[28][x].elevation = 0;
      world.tiles[28][x].terrain = 'water';
      world.tiles[28][x].structure = 'none';
    }
    const ft = seedCompletedLot(world, 1, 30, 29, 'ferry_terminal', { era: 3 });
    world.spawnUnit({
      role: 'warship',
      civId: rival.id,
      x: 30.5,
      y: 28.5,
      tx: 30.5,
      ty: 28.5,
      state: 'patrol',
      homeX: 30,
      homeY: 28,
      carryType: 'none',
      carryAmount: 0,
      hp: 220,
      maxHp: 220,
      attack: 28,
      cooldown: 5,
      era: 3,
      animPhase: 0,
      stateTimer: 5,
    });

    // Step multiple sub-0.25s frames (exercises both fresh walk and cached staleBlockaded reuse)
    world.stepRealtime(0.1);
    expect(ft.blockaded).toBe(true);
    world.stepRealtime(0.1);
    expect(ft.blockaded).toBe(true);
    world.stepRealtime(0.2);
    expect(ft.blockaded).toBe(true);
  });

  it('T5-14: editHistory undo/redo reverts tunnel relic discovery (no free-relic spam) and restores demolished museum curations', () => {
    const world = createIsolatedWorld('living_pantheon', 5314, { rivals: false });
    clearRectArena(world, 25, 25, 20, 20, { ownerCivId: 1, roadSpineY: 30 });
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.wood = 2000;
    civ.stone = 2000;
    civ.gold = 2000;
    world.faith = 500;

    // 1) Bore 3 subway tiles -> discovers first tunnel artifact; undo reverts artifact & excavated flag cleanly
    const boreCoords = [
      { x: 28, y: 31 },
      { x: 29, y: 31 },
      { x: 30, y: 31 },
    ];
    expect(world.applyToolToTiles('civ_subway', boreCoords).appliedCount).toBe(3);
    expect(civ.archaeology?.artifacts.length).toBe(1);
    const firstArtId = civ.archaeology!.artifacts[0].id;

    expect(world.undo().restored).toBe(true);
    expect(civ.archaeology?.artifacts.length ?? 0).toBe(0);
    expect(world.tiles[31][28].excavated).toBe(false);

    // Re-boring the exact same tiles yields at most 1 artifact (never mints duplicates)
    expect(world.applyToolToTiles('civ_subway', boreCoords).appliedCount).toBe(3);
    expect(civ.archaeology?.artifacts.length).toBe(1);
    expect(civ.archaeology!.artifacts[0].id).toBe(firstArtId);

    // 2) Slot artifact into a 2x2 Museum, demolish Museum, then Undo -> Museum and its slotted artifact both return
    seedCompletedLot(world, 1, 32, 28, 'museum', { era: 3 });
    expect(world.slotArtifact(1, firstArtId, 32, 28)).toBe(true);
    expect(civ.archaeology!.artifacts[0].slottedAt).toEqual({ x: 32, y: 28, structure: 'museum' });

    expect(world.applyToolToTiles('smite_clear', [{ x: 32, y: 28 }]).appliedCount).toBe(1);
    expect(civ.archaeology!.artifacts[0].slottedAt).toBeUndefined();

    expect(world.undo().restored).toBe(true);
    expect(world.tiles[28][32].structure).toBe('museum');
    expect(civ.archaeology!.artifacts[0].slottedAt).toEqual({ x: 32, y: 28, structure: 'museum' });
  });

  it('T5-15: largest-remainder staffing apportionment never exceeds available scholars and domestic graduates recover brain-drain debt', () => {
    const world = createIsolatedWorld('living_pantheon', 5315, { rivals: false });
    clearRectArena(world, 25, 25, 20, 20, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.population = 120;
    civ.residents = 120;
    civ.housingCap = 160;
    civ.demographics = {
      ...civ.demographics!,
      youth: 20,
      workingAge: 90,
      seniors: 10,
    };

    // 1 office (4) + 1 spaceport (8) + 2 biodomes (10) = 22 required scholars; set capacity/migration to yield 21 scholars
    const wfRes = evaluateCivWorkforceAndDemographics(
      world,
      civ,
      {
        schools: 4,
        workshops: 2,
        academies: 1,
        universities: 1, // scholarCapacity = 28 -> baseScholars capped via migS = -7 -> 21 scholars? Check exact sum <= scholarsEngineers
        domes: 2,
        spaceports: 1,
        officeCount: 1,
        mageTowers: 0,
        avgLandValue: 65,
        avgPollution: 5,
        avgCrime: 2,
        transitPct: 70,
        effHealth: 88,
      },
      []
    );
    // Force exact 21 available scholars via migration offset
    const baseSch = wfRes.workforceTiers.scholarsEngineers;
    civ.workforce!.migratedScholars = 21 - baseSch;
    const wf21 = evaluateCivWorkforceAndDemographics(
      world,
      civ,
      {
        schools: 4,
        workshops: 2,
        academies: 1,
        universities: 1,
        domes: 2,
        spaceports: 1,
        officeCount: 1,
        mageTowers: 0,
        avgLandValue: 65,
        avgPollution: 5,
        avgCrime: 2,
        transitPct: 70,
        effHealth: 88,
      },
      []
    );
    expect(wf21.workforceTiers.scholarsEngineers).toBe(21);
    const assignedSum = wf21.workforceTiers.staffingBottlenecks.reduce((s, b) => s + b.assignedScholars, 0);
    const reqSum = wf21.workforceTiers.staffingBottlenecks.reduce((s, b) => s + b.requiredScholars, 0);
    expect(reqSum).toBe(22);
    expect(assignedSum).toBe(21);
    expect(wf21.workforceTiers.highEraStaffingMult).toBeLessThan(1);

    // Negative migratedScholars debt recovers toward 0 on graduation ticks when push < pull and universities exist
    civ.workforce!.migratedScholars = -4;
    seedCompletedLot(world, 1, 28, 28, 'university', { era: 3 });
    seedCompletedLot(world, 1, 31, 28, 'apartment', { era: 3 });
    world.paceYearTicks = 12;
    for (let i = 0; i < 12; i++) world.stepWorldTick();
    expect(civ.workforce!.migratedScholars!).toBeGreaterThan(-4);
  });

  it('T5-16: highway visitors alone yield 0 nightlifeGold when a city has zero nightlife venues or ordinances', () => {
    const world = createIsolatedWorld('living_pantheon', 5316, { rivals: false });
    for (const row of world.tiles) {
      for (const t of row) {
        if (t.ownerCivId === 1 && (t.structure === 'tavern' || t.structure === 'stadium' || t.structure === 'opera_house')) {
          t.structure = 'none';
        }
      }
    }
    clearRectArena(world, 25, 25, 20, 20, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.ordinances.night_markets = false;
    world.dayTime = 0.92; // nighttime
    seedCompletedLot(world, 1, 26, 30, 'town_hall', { era: 3 });
    seedCompletedLot(world, 1, 28, 28, 'museum', { era: 3 });
    for (let x = 27; x <= 34; x++) {
      const rt = world.tiles[30][x];
      rt.structure = 'road';
      rt.roadStyle = 'highway';
      rt.ownerCivId = 1;
      rt.buildProgress = 100;
    }
    const sys = evaluateCitySystems(world).get(1)!;
    expect(sys.tourism!.visitorsTotal).toBeGreaterThan(0);
    expect(sys.tourism!.nightlifeGold).toBe(0);
  });

  it('T5-17: Showcase Metropolis boots 100% staffed with curated set, maps seed full-map ruins near spawns, and early gateways welcome visitors', () => {
    // 1) Showcase Metropolis healthy Wave 4 boot state
    const show = createShowcaseMetropolis();
    const chosen = show.getChosenCiv();
    expect(chosen.workforce!.highEraStaffingMult).toBe(1);
    expect(chosen.educationLevel).toBeGreaterThanOrEqual(58);
    expect(chosen.archaeology!.activeSetCount).toBeGreaterThanOrEqual(1);
    expect(chosen.tourism!.visitorsTotal).toBeGreaterThan(0);
    let showcaseRuins = 0;
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (show.tiles[y][x].structure === 'ruins') showcaseRuins++;
      }
    }
    expect(showcaseRuins).toBeGreaterThanOrEqual(2);

    // 2) Full-map ruins across all 4 presets (both y < 128 and y >= 128) + near-spawn discovery ring
    const presets: readonly MapPreset[] = [
      'living_pantheon',
      'archipelago_realms',
      'twin_continents',
      'volcanic_caldera',
    ];
    for (const preset of presets) {
      const m = createWorldMap(preset, 2026);
      let north = 0;
      let south = 0;
      let minPlayerDist = Infinity;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          if (m.tiles[y][x].structure !== 'ruins') continue;
          if (y < 128) north++;
          else south++;
          const d0 = Math.hypot(x - m.spawns[0].x, y - m.spawns[0].y);
          if (d0 < minPlayerDist) minPlayerDist = d0;
          for (const sp of m.spawns) {
            expect(Math.hypot(x - sp.x, y - sp.y)).toBeGreaterThanOrEqual(12);
          }
        }
      }
      expect(north, `${preset} north ruins`).toBeGreaterThan(0);
      expect(south, `${preset} south ruins`).toBeGreaterThan(0);
      expect(minPlayerDist, `${preset} near-spawn ruin`).toBeLessThanOrEqual(26);
    }

    // 3) Early/mid-game gateways (Age II dock, Age III train_station + service_plaza) generate visitors without Era 4 mega-hubs
    const world = createIsolatedWorld('living_pantheon', 5317, { rivals: false });
    clearRectArena(world, 24, 24, 20, 20, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.residents = 120;
    civ.population = 120;
    world.recalculatePopAndCap();
    for (let x = 26; x <= 29; x++) {
      world.tiles[26][x].elevation = 0;
      world.tiles[26][x].terrain = 'water';
      world.tiles[26][x].structure = 'none';
    }
    seedCompletedLot(world, 1, 26, 27, 'dock', { era: 2 });
    expect(evaluateCitySystems(world).get(1)!.tourism!.arrivalsByGateway.ferry).toBeGreaterThan(0);

    civ.era = 3;
    seedCompletedLot(world, 1, 28, 29, 'train_station', { era: 3 });
    seedCompletedLot(world, 1, 30, 29, 'service_plaza', { era: 3 });
    seedCompletedLot(world, 1, 32, 28, 'museum', { era: 3 });
    const sys = evaluateCitySystems(world).get(1)!;
    expect(sys.tourism!.arrivalsByGateway.grandCentral).toBeGreaterThan(0);
    expect(sys.tourism!.arrivalsByGateway.highway).toBeGreaterThan(0);

    // 4) Standalone University staffs >= 2 office towers & metropolitan pipeline refills vacated Artisan seats
    civ.residents = 360;
    civ.population = 360;
    seedCompletedLot(world, 1, 38, 29, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 39, 29, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 35, 28, 'university', { era: 3 });
    const wfUniOnly = evaluateCitySystems(world).get(1)!.workforceTiers!;
    expect(wfUniOnly.scholarsEngineers).toBeGreaterThanOrEqual(8);

    seedCompletedLot(world, 1, 26, 31, 'school', { era: 3 });
    seedCompletedLot(world, 1, 27, 31, 'workshop', { era: 3 });
    const wfWithPipeline = evaluateCitySystems(world).get(1)!.workforceTiers!;
    expect(wfWithPipeline.artisans).toBeGreaterThanOrEqual(Math.floor(wfWithPipeline.artisanCapacity * 0.75));
  });

  it('T5-18: Relaxed Mode softens Wave 4 penalties, pension drag credits payroll surplus, and relics connect to smart tools, ticker, factions & culture victory', async () => {
    const world = createIsolatedWorld('living_pantheon', 5318, { rivals: true });
    for (const row of world.tiles) {
      for (const t of row) {
        if (t.ownerCivId === 1) {
          t.structure = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          t.ownerCivId = null;
        }
      }
    }
    clearRectArena(world, 24, 28, 14, 6, { ownerCivId: 1, roadSpineY: 30 });
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.residents = 220;
    civ.population = 220;
    civ.taxRate = 20;
    world.setDepartmentBudget(1, 'firePolice', 0);
    world.autoCycleDay = false;
    world.dayTime = 0.92;
    seedCompletedLot(world, 1, 24, 30, 'town_hall', { era: 3 });
    for (let i = 0; i < 6; i++) {
      seedCompletedLot(world, 1, 25 + i, 31, 'apartment', { era: 3 });
      seedCompletedLot(world, 1, 31 + i, 31, 'factory', { era: 3 });
      seedCompletedLot(world, 1, 25 + i, 32, 'tavern', { era: 3 });
      seedCompletedLot(world, 1, 31 + i, 32, 'factory', { era: 3 });
    }
    seedCompletedLot(world, 1, 26, 28, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 27, 28, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 28, 28, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 30, 28, 'stadium', { era: 3 });
    seedCompletedLot(world, 1, 33, 28, 'tavern', { era: 3 });
    seedCompletedLot(world, 1, 35, 28, 'museum', { era: 3 });

    // Step ticks in Normal mode so crime/blight and brain drain materialize
    await stepTicks(world, 8, { dayTime: 0.92 });
    const sysNormal = evaluateCitySystems(world).get(1)!;
    expect(sysNormal.workforceTiers!.highEraStaffingMult).toBeLessThan(0.5);
    expect(sysNormal.tourism!.crimeNightlifeDamping).toBeLessThan(1.0);
    const highCrimeNormal = evaluateCivTourism(world, civ, {
      ownedTiles: [],
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 45,
    });
    expect(highCrimeNormal.crimeNightlifeDamping).toBeLessThan(0.7);

    world.setCrisisSettings({ enabled: false });
    for (let i = 0; i < 4; i++) world.stepWorldTick();
    const sysRelaxed = evaluateCitySystems(world).get(1)!;
    expect(sysRelaxed.workforceTiers!.highEraStaffingMult).toBeGreaterThanOrEqual(0.85);
    const highCrimeRelaxed = evaluateCivTourism(world, civ, {
      ownedTiles: [],
      borderConnections: [],
      transitLines: [],
      ferryLinesCount: 0,
      avgCrime: 45,
    });
    expect(highCrimeRelaxed.crimeNightlifeDamping).toBeGreaterThanOrEqual(0.85);
    expect(civ.migration!.brainDrainOut).toBe(0);
    for (const v of sysRelaxed.tourism!.activeEventSurges) {
      expect(v.roadSurgeLoad).toBeLessThanOrEqual(12);
    }

    // Pension treasury co-pay vs deficit
    const surplusDemo = { pensionCostGold: 10, netPensionBalanceGold: 15 };
    const deficitDemo = { pensionCostGold: 10, netPensionBalanceGold: -6 };
    expect(computeTreasuryPensionDrag(surplusDemo)).toBeCloseTo(2.0, 2);
    expect(computeTreasuryPensionDrag(deficitDemo)).toBeCloseTo(8.0, 2);

    // Smart tool on unexcavated vs excavated ruins
    const ruinTile = world.tiles[34][26];
    ruinTile.structure = 'ruins';
    ruinTile.excavated = false;
    expect(recommendSmartToolForTile(ruinTile, 2).label).toContain('Excavate Ancient Ruins');
    ruinTile.excavated = true;
    expect(recommendSmartToolForTile(ruinTile, 2).label).toContain('Clear Ruins');

    // Relic curation boosts Cultural Victory, Factions, and News Ticker
    const cultureBefore = world.evaluateVictories(false).find((t) => t.type === 'faith_culture')!.current;
    civ.archaeology = {
      artifacts: [
        { id: 'r1', name: 'Solar Sundial Disc', theme: 'ancient_solar', source: 'ruins', discoveredTick: 1 },
        { id: 'r2', name: 'Aureate Astrolabe', theme: 'ancient_solar', source: 'tunnel', discoveredTick: 2 },
      ],
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    };
    evaluateCitySystems(world);
    expect(generateCityHeadlines(world).some((h) => h.id.startsWith('relic-vault-'))).toBe(true);

    expect(world.autoCurateArtifacts(1)).toBe(2);
    const sysCurated = evaluateCitySystems(world).get(1)!;
    const cultureAfter = world.evaluateVictories(false).find((t) => t.type === 'faith_culture')!.current;
    expect(cultureAfter).toBeGreaterThan(cultureBefore);
    expect(generateCityHeadlines(world).some((h) => h.id.startsWith('relic-set-'))).toBe(true);
    const fac = evaluateCivilizationFactions(world, civ, sysCurated);
    expect(fac.clergy.driverSummary).toContain('curated sacred relics');
  });
});
