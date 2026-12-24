/**
 * Wave 4 Opaque-Box E2E Test Suite — Tier 4: Real-World Application Scenarios (6 Tests)
 *
 * Strictly opaque-box: uses ONLY public simulation/UI entry points and `e2eWave4Harness.ts`.
 * Never reads or imports `src/sim/workforce.ts` or `src/sim/tourism.ts`.
 * Never accesses `.year` or `.month` on world/sim state (`paceYear`/`paceMonth`/`totalTicks` only).
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { excavateRuinsTile } from '../sim/tourism.ts';
import { mulberry32 } from '../sim/mapGen.ts';
import { MAP_SIZE, type Coord, type EraId, type WorldSnapshot } from '../types.ts';
import {
  assertDemographicsInvariants,
  assertTourismInvariants,
  assertWorkforceInvariants,
  clearRectArena,
  createIsolatedWorld,
  placeTool,
  readArchaeology,
  readDemographics,
  readTourism,
  requireWave4R1,
  requireWave4R2,
  seedCompletedLot,
  slotArtifactViaApi,
  stepTicks,
  withUiHarness,
  type ArchaeologicalArtifactContract,
} from './support/e2eWave4Harness.ts';

let BLANK_SNAP_CACHE: WorldSnapshot | null = null;
let CACHED_MAPGEN_RUIN: Coord | null = null;

function wipeWholeMapToBlank(world: WorldState, preserveRuinsCoords: Coord[] = []): void {
  const keep = new Set(preserveRuinsCoords.map((c) => `${c.x},${c.y}`));
  const savedRuins = new Set<string>();
  for (const c of preserveRuinsCoords) {
    const rt = world.tiles[c.y]?.[c.x];
    if (rt && rt.structure === 'ruins') savedRuins.add(`${c.x},${c.y}`);
  }

  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      const key = `${x},${y}`;
      if (keep.has(key) && savedRuins.has(key)) {
        t.elevation = 1;
        t.terrain = 'grass';
        t.ownerCivId = null;
        t.districtId = null;
        t.excavated = false;
        continue;
      }
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 35;
      t.fertility = 65;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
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
      t.elevatedDeck = undefined;
      t.manualStopKind = undefined;
      t.hasBusStop = false;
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
      t.blessedTimer = 0;
      t.plagueTimer = 0;
      t.onFire = 0;
      t.lavaAge = 0;
      t.transitCoverage = 0;
      t.fireCoverage = false;
      t.safetyCoverage = false;
      t.sanitationCoverage = false;
      t.transferHub = false;
      t.pollution = 0;
      t.crimeRisk = 0;
      t.blightLevel = 0;
      t.districtId = null;
      t.ruinArtifactSeed = undefined;
      t.excavated = undefined;
      t.eventSurgeLoad = undefined;
    }
  }
  world.units = [];
  world.transitLines = [];
  world.tradeRoutes = [];
  world.districts = [];
  world.borderConnections = [];
  for (const civ of world.civs) {
    civ.cities = [];
    civ.capital = null;
    civ.workforce = undefined;
    civ.demographics = undefined;
    civ.migration = undefined;
    civ.archaeology = undefined;
    civ.tourism = undefined;
  }
}

function findMapGenRuins(world: WorldState, count = 2): Coord[] {
  const out: Coord[] = [];
  for (let y = 10; y < MAP_SIZE - 10; y++) {
    for (let x = 10; x < MAP_SIZE - 10; x++) {
      const t = world.tiles[y]?.[x];
      if (t && t.structure === 'ruins' && !t.excavated && typeof t.ruinArtifactSeed === 'number') {
        out.push({ x, y });
        if (out.length >= count) return out;
      }
    }
  }
  return out;
}

function createBlankWorld(preserveRuin = false): WorldState {
  if (!BLANK_SNAP_CACHE) {
    const seedWorld = createIsolatedWorld('living_pantheon', 2026, { rivals: true });
    CACHED_MAPGEN_RUIN = findMapGenRuins(seedWorld, 1)[0] ?? null;
    wipeWholeMapToBlank(seedWorld, CACHED_MAPGEN_RUIN ? [CACHED_MAPGEN_RUIN] : []);
    BLANK_SNAP_CACHE = seedWorld.toSnapshot();
  }
  const w = new WorldState('living_pantheon', 2026, true, { rivals: true });
  w.restoreFromSnapshot(BLANK_SNAP_CACHE, true);
  w.infiniteMana = true;
  if (!preserveRuin && CACHED_MAPGEN_RUIN) {
    const rt = w.tiles[CACHED_MAPGEN_RUIN.y]?.[CACHED_MAPGEN_RUIN.x];
    if (rt) {
      rt.structure = 'none';
      rt.ruinArtifactSeed = undefined;
      rt.excavated = undefined;
    }
  }
  return w;
}

function disableRivals(world: WorldState, keepCivIds: number[] = [1]): void {
  const keep = new Set(keepCivIds);
  for (const civ of world.civs) {
    civ.isAlive = keep.has(civ.id);
    civ.autoBuild = false;
  }
}

function setupCityHub(
  world: WorldState,
  civId: number,
  ox: number,
  oy: number,
  opts: {
    era?: EraId;
    residents?: number;
    gold?: number;
    builtYear?: number;
    houses?: number;
    houseType?: 'house' | 'apartment';
    taxRate?: number;
    withCoastalStrip?: boolean;
  } = {}
): { roadY: number; capital: Coord } {
  const civ = world.getCiv(civId)!;
  const era = opts.era ?? 3;
  civ.isAlive = true;
  civ.autoBuild = false;
  civ.era = era;
  civ.food = 1500;
  civ.wood = 1500;
  civ.stone = 1500;
  civ.gold = opts.gold ?? 5000;
  civ.knowledge = 900;
  if (opts.residents !== undefined) {
    civ.residents = opts.residents;
  }

  const w = 24;
  const h = 20;
  const roadY = oy + 10;
  clearRectArena(world, ox, oy, w, h, {
    ownerCivId: civId,
    roadSpineY: roadY,
    waterPipe: true,
  });

  if (opts.withCoastalStrip) {
    for (let y = oy; y < oy + h; y++) {
      for (let x = ox + w - 5; x < ox + w; x++) {
        const wt = world.tiles[y]?.[x];
        if (wt) {
          wt.elevation = 0;
          wt.terrain = 'water';
          wt.structure = 'none';
          wt.waterPipe = false;
        }
      }
    }
  }

  for (let y = oy + 2; y <= oy + h - 3; y++) {
    const rt = world.tiles[y]?.[ox + 10];
    if (rt && rt.elevation > 0) {
      rt.structure = 'road';
      rt.roadStyle = 'street';
      rt.roadCondition = 100;
      rt.hp = STRUCTURE_DEFS.road.maxHp;
      rt.maxHp = STRUCTURE_DEFS.road.maxHp;
      rt.buildProgress = 100;
      rt.waterPipe = true;
    }
  }

  const builtYear = opts.builtYear ?? world.paceYear;
  const capital = { x: ox + 10, y: roadY - 1 };
  civ.capital = capital;
  civ.cities = [capital];

  seedCompletedLot(world, civId, capital.x, capital.y, 'town_hall', {
    era,
    builtYear,
    powered: true,
    watered: true,
    roadConnected: true,
  });
  seedCompletedLot(world, civId, ox + 2, roadY - 1, 'power_plant', {
    era,
    builtYear,
    powered: true,
    watered: true,
    roadConnected: true,
  });
  seedCompletedLot(world, civId, ox + 3, roadY - 1, 'aqueduct', {
    era,
    builtYear,
    powered: true,
    watered: true,
    roadConnected: true,
  });
  seedCompletedLot(world, civId, ox + 4, roadY - 1, 'farm', {
    era,
    builtYear,
    powered: true,
    watered: true,
    roadConnected: true,
  });

  const houseCount = opts.houses ?? 6;
  const houseType = opts.houseType ?? 'house';
  for (let i = 0; i < houseCount; i++) {
    const hx = ox + 5 + (i % 5);
    const hy = i < 5 ? roadY + 1 : roadY - 2;
    const ht = world.tiles[hy]?.[hx];
    if (ht && ht.structure === 'none' && ht.elevation > 0) {
      seedCompletedLot(world, civId, hx, hy, houseType, {
        era,
        builtYear,
        powered: true,
        watered: true,
        roadConnected: true,
      });
    }
  }

  if (opts.taxRate !== undefined) {
    world.setTaxRate(civId, opts.taxRate);
  }
  world.recalculatePopAndCap();
  return { roadY, capital };
}

function addBorderConnection(
  world: WorldState,
  civId: number,
  x: number,
  y: number,
  kind: 'highway' | 'rail' | 'sea'
): void {
  world.borderConnections.push({
    id: `border-${kind}-${civId}-${x}-${y}`,
    side: 'E',
    x,
    y,
    kind,
    civId,
  });
}

function seedAndExcavateRuins(
  world: WorldState,
  civId: number,
  seeds: number[],
  start: Coord
): ArchaeologicalArtifactContract[] {
  const coords: Coord[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const rx = start.x + i;
    const ry = start.y;
    const t = world.tiles[ry]?.[rx];
    if (t) {
      t.ownerCivId = civId;
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'ruins';
      t.ruinArtifactSeed = seeds[i];
      t.excavated = false;
      coords.push({ x: rx, y: ry });
    }
  }
  if (coords.length > 0) {
    for (const c of coords) excavateRuinsTile(world, world.getCiv(civId)!, world.tiles[c.y][c.x]);
    placeTool(world, 'smite_clear', coords);
  }
  return readArchaeology(world.getCiv(civId))?.artifacts ?? [];
}

function findThemePair(
  artifacts: ArchaeologicalArtifactContract[]
): [ArchaeologicalArtifactContract, ArchaeologicalArtifactContract] | null {
  const byTheme = new Map<string, ArchaeologicalArtifactContract[]>();
  for (const a of artifacts) {
    const arr = byTheme.get(a.theme) ?? [];
    arr.push(a);
    byTheme.set(a.theme, arr);
  }
  for (const arr of byTheme.values()) {
    if (arr.length >= 2) return [arr[0], arr[1]];
  }
  return null;
}

describe('Wave 4 Opaque-Box E2E — Tier 4: Real-World Application Scenarios', () => {
  it('T4-01: University Boomtown vs Tax-Heavy Smog City (A1+A2+A3)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1, 2]);

    // Civ 1: University Boomtown
    const c1 = setupCityHub(world, 1, 30, 40, {
      era: 3,
      residents: 140,
      houses: 8,
      houseType: 'apartment',
      taxRate: 5,
    });
    seedCompletedLot(world, 1, 42, c1.roadY - 1, 'school', { era: 3 });
    seedCompletedLot(world, 1, 43, c1.roadY - 1, 'workshop', { era: 3 });
    seedCompletedLot(world, 1, 44, c1.roadY - 1, 'academy', { era: 3 });
    seedCompletedLot(world, 1, 45, c1.roadY - 1, 'university', { era: 3 });
    seedCompletedLot(world, 1, 46, c1.roadY - 1, 'university', { era: 3 });
    seedCompletedLot(world, 1, 47, c1.roadY - 1, 'park', { era: 3 });
    seedCompletedLot(world, 1, 48, c1.roadY - 1, 'park', { era: 3 });
    seedCompletedLot(world, 1, 49, c1.roadY - 1, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 50, c1.roadY - 1, 'spaceport', { era: 3 });

    // Civ 2: Tax-Heavy Smog City with capped housing and dense factory smog across its territory
    const c2 = setupCityHub(world, 2, 100, 40, {
      era: 3,
      residents: 220,
      houses: 2,
      houseType: 'house',
      taxRate: 16,
    });
    seedCompletedLot(world, 2, 112, c2.roadY - 1, 'school', { era: 3 });
    seedCompletedLot(world, 2, 113, c2.roadY - 1, 'academy', { era: 3 });
    seedCompletedLot(world, 2, 114, c2.roadY - 1, 'office_tower', { era: 3 });
    seedCompletedLot(world, 2, 115, c2.roadY - 1, 'mage_tower', { era: 3 });
    // Spread factories across Civ 2's territory so radius-4 smog saturates avgPollution
    for (const fy of [c2.roadY - 4, c2.roadY - 1, c2.roadY + 2, c2.roadY + 5]) {
      for (const fx of [102, 106, 110, 114, 118]) {
        const ft = world.tiles[fy]?.[fx];
        if (ft && ft.structure === 'none') {
          seedCompletedLot(world, 2, fx, fy, 'factory', { era: 3 });
        }
      }
    }
    seedCompletedLot(world, 2, 108, c2.roadY - 1, 'factory', { era: 3 });
    seedCompletedLot(world, 2, 109, c2.roadY - 1, 'factory', { era: 3 });
    seedCompletedLot(world, 2, 108, c2.roadY + 1, 'factory', { era: 3 });
    seedCompletedLot(world, 2, 109, c2.roadY + 1, 'factory', { era: 3 });

    await stepTicks(world, 8, { yieldEvery: 4 });

    const civ1 = world.getCiv(1)!;
    const civ2 = world.getCiv(2)!;
    const { workforce: wf1, migration: mg1 } = requireWave4R1(civ1);
    const { workforce: wf2, migration: mg2 } = requireWave4R1(civ2);
    assertWorkforceInvariants(civ1);
    assertWorkforceInvariants(civ2);
    assertDemographicsInvariants(civ1);
    assertDemographicsInvariants(civ2);

    expect(civ1.regionalCompetition?.poachedWorkersDelta ?? 0).toBeGreaterThan(0);
    expect(mg1.netSkilledDelta).toBeGreaterThan(0);
    expect(wf1.scholarsEngineers).toBeGreaterThan(wf2.scholarsEngineers);
    expect(wf1.highEraStaffingMult).toBeGreaterThan(0.85);
    expect(civ1.educationLevel).toBeGreaterThan(civ2.educationLevel);

    expect(mg2.drivers).toContain('high_tax');
    expect(mg2.drivers).toContain('smog');
    expect(mg2.drivers).toContain('housing_squeeze');
    expect(mg2.brainDrainOut).toBeGreaterThan(0);
    expect(civ2.regionalCompetition?.poachedWorkersDelta ?? 0).toBeLessThan(0);
    expect(wf2.staffingBottlenecks.some((b) => b.bottlenecked)).toBe(true);
    expect(wf2.highEraStaffingMult).toBeLessThan(wf1.highEraStaffingMult);
  });

  it('T4-02: Coastal Heritage & Museum Destination (A5+A6+A7+A8)', async () => {
    const world = createBlankWorld(true);
    disableRivals(world, [1, 2]);

    // Civ 1: Coastal Heritage Destination
    const c1 = setupCityHub(world, 1, 30, 40, {
      era: 3,
      residents: 120,
      builtYear: 1,
      withCoastalStrip: true,
    });
    const dist = world.createDistrict(1, 'Historic Harbor');
    world.setDistrictSpecialization(dist.id, 'tourism_leisure');
    world.toggleDistrictPolicy(dist.id, 'historicPreservation');
    for (let dy = 0; dy < 20; dy++) {
      for (let dx = 0; dx < 24; dx++) {
        const dt = world.tiles[40 + dy]?.[30 + dx];
        if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
      }
    }

    seedCompletedLot(world, 1, 48, c1.roadY, 'ferry_terminal', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 42, c1.roadY - 2, 'museum', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 45, c1.roadY - 2, 'cathedral', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 44, c1.roadY + 1, 'observation_tower', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 45, c1.roadY + 1, 'tavern', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 46, c1.roadY + 1, 'emporium', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 47, c1.roadY + 1, 'park', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 47, c1.roadY - 1, 'airdock', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    addBorderConnection(world, 1, 50, c1.roadY, 'sea');

    // Excavate ruins + subway tunnel
    if (CACHED_MAPGEN_RUIN) {
      world.tiles[CACHED_MAPGEN_RUIN.y][CACHED_MAPGEN_RUIN.x].ownerCivId = 1;
      excavateRuinsTile(world, world.getCiv(1)!, world.tiles[CACHED_MAPGEN_RUIN.y][CACHED_MAPGEN_RUIN.x]);
      placeTool(world, 'smite_clear', [CACHED_MAPGEN_RUIN]);
    }
    seedAndExcavateRuins(world, 1, [101, 101, 202, 202], { x: 31, y: 42 });
    const subCoords: Coord[] = [];
    for (let x = 32; x <= 48; x++) subCoords.push({ x, y: c1.roadY });
    for (let x = 34; x <= 46; x++) subCoords.push({ x, y: c1.roadY + 2 });
    placeTool(world, 'civ_subway', subCoords);

    const civ1 = world.getCiv(1)!;
    const arts = readArchaeology(civ1)!.artifacts;
    const pair = findThemePair(arts);
    expect(pair).not.toBeNull();
    if (pair) {
      expect(slotArtifactViaApi(world, 1, pair[0].id, 42, c1.roadY - 2)).toBe(true);
      expect(slotArtifactViaApi(world, 1, pair[1].id, 42, c1.roadY - 2)).toBe(true);
    }

    // Civ 2: Non-cultural baseline rival
    const c2 = setupCityHub(world, 2, 100, 40, { era: 3, residents: 100 });
    seedCompletedLot(world, 2, 114, c2.roadY - 1, 'airdock', { era: 3 });

    evaluateCitySystems(world, { advanceNeighborhoodTick: true });
    await stepTicks(world, 6, { dayTime: 0.35, yieldEvery: 6 });

    const civ2 = world.getCiv(2)!;
    const { tourism: t1 } = requireWave4R2(civ1);
    assertTourismInvariants(civ1);
    assertTourismInvariants(civ2);

    const arch1 = civ1.archaeology!;
    expect(arch1.artifacts.some((a) => a.source === 'ruins')).toBe(true);
    expect(arch1.artifacts.some((a) => a.source === 'tunnel')).toBe(true);
    expect(arch1.slots.some((s) => s.setBonusActive)).toBe(true);
    expect(t1.curationSetCount).toBeGreaterThanOrEqual(1);
    expect(t1.heritageBoostMult).toBeGreaterThan(1.0);
    expect(t1.arrivalsByGateway.ferry).toBeGreaterThan(0);
    expect(t1.arrivalsByGateway.airdock).toBeGreaterThan(0);
    expect(t1.leisureDistrictGold).toBeGreaterThan(0);
    expect(arch1.totalTourismBonus).toBeGreaterThan(0);
    expect(arch1.totalLoreBonus + arch1.totalFaithBonus).toBeGreaterThan(0);
    expect(civ1.regionalCompetition?.tourismSharePct ?? 0).toBeGreaterThan(
      civ2.regionalCompetition?.tourismSharePct ?? 0
    );
  });

  it('T4-03: Stadium & Opera Nightlife Transit Metropolis (A7+A8+A9)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1]);

    const { roadY } = setupCityHub(world, 1, 40, 40, {
      era: 3,
      residents: 150,
      houses: 8,
      houseType: 'apartment',
    });
    const dist = world.createDistrict(1, 'Grand Arena');
    world.setDistrictSpecialization(dist.id, 'tourism_leisure');
    for (let dy = 0; dy < 20; dy++) {
      for (let dx = 0; dx < 24; dx++) {
        const dt = world.tiles[40 + dy]?.[40 + dx];
        if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
      }
    }

    for (let x = 51; x <= 62; x++) {
      const rt = world.tiles[roadY]?.[x];
      if (rt) {
        rt.roadStyle = 'highway';
        rt.roadCondition = 100;
      }
    }
    for (let rx = 50; rx <= 56; rx++) {
      seedCompletedLot(world, 1, rx, roadY - 4, 'rail_track', { era: 3, districtId: dist.id });
    }
    seedCompletedLot(world, 1, 52, roadY - 3, 'grand_central', { era: 3, districtId: dist.id });
    addBorderConnection(world, 1, 56, roadY - 4, 'rail');
    addBorderConnection(world, 1, 62, roadY, 'highway');

    seedCompletedLot(world, 1, 52, roadY + 1, 'stadium', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 55, roadY - 2, 'opera_house', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 57, roadY - 1, 'tavern', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 58, roadY - 1, 'emporium', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 51, roadY - 1, 'police_station', { era: 3, districtId: dist.id });

    world.toggleOrdinance(1, 'night_markets');
    world.acceptDeal('grand_casino_strip');

    world.createTransitLine({
      civId: 1,
      mode: 'bus',
      from: { x: 45, y: roadY },
      to: { x: 59, y: roadY },
      stops: [{ x: 52, y: roadY }, { x: 55, y: roadY }],
      schedule: 'night_owl',
      fleetSize: 4,
    });
    for (const sx of [45, 52, 55, 59]) {
      const st = world.tiles[roadY]?.[sx];
      if (st) {
        st.manualStopKind = 'bus';
        st.hasBusStop = true;
      }
    }

    let sawEvent = false;
    let sawPostSurge = false;
    let sawIdleAfterSurge = false;
    let peakBoost = 0;
    let peakRidership = 0;

    for (let i = 0; i < 150; i++) {
      await stepTicks(world, 1, { dayTime: 0.92, yieldEvery: 0 });
      const tm = readTourism(world.getChosenCiv())!;
      if (tm.activeEventSurges.some((s) => s.phase === 'event')) sawEvent = true;
      if (tm.activeEventSurges.some((s) => s.phase === 'post_event_surge')) {
        sawPostSurge = true;
        peakBoost = Math.max(peakBoost, tm.eventTransitRidershipBoost);
        peakRidership = Math.max(peakRidership, world.getChosenCiv().commuteStats?.transitRidership ?? 0);
      }
      if (sawPostSurge && tm.eventTransitRidershipBoost === 0) {
        sawIdleAfterSurge = true;
        break;
      }
      if ((i + 1) % 12 === 0) await stepTicks(world, 0);
    }

    const civ = world.getChosenCiv();
    const cleanTour = readTourism(civ)!;
    assertTourismInvariants(civ);
    expect(sawEvent || sawPostSurge).toBe(true);
    expect(sawPostSurge).toBe(true);
    expect(sawIdleAfterSurge).toBe(true);
    expect(peakBoost).toBeGreaterThan(0);
    expect(peakRidership).toBeGreaterThan(0);
    expect(cleanTour.isNightlifeActive).toBe(true);
    expect(cleanTour.nightlifeGold).toBeGreaterThan(0);

    const cleanNightlifeGold = cleanTour.nightlifeGold;
    const cleanDamping = cleanTour.crimeNightlifeDamping;

    // Contrast: remove police_station, underfund policing & introduce adjacent factory smog/blight organically
    world.destroyStructureAt(51, roadY - 1, false);
    world.setDepartmentBudget(1, 'firePolice', 20);
    seedCompletedLot(world, 1, 56, roadY + 1, 'factory', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 57, roadY + 1, 'factory', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 58, roadY + 1, 'factory', { era: 3, districtId: dist.id });
    await stepTicks(world, 6, { dayTime: 0.92, yieldEvery: 6 });
    const dampedTour = readTourism(world.getChosenCiv())!;
    expect(dampedTour.crimeNightlifeDamping).toBeLessThan(cleanDamping);
    expect(dampedTour.nightlifeGold).toBeLessThan(cleanNightlifeGold);
  }, 120_000);

  it('T4-04: Aging Resort & Pension Economy (A1+A4+A6+A8)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1]);
    world.paceYear = 10;

    const { roadY } = setupCityHub(world, 1, 40, 40, {
      era: 3,
      builtYear: 1,
      houses: 6,
      houseType: 'house',
    });
    const civ = world.getChosenCiv();
    civ.residents = civ.housingCap;
    wSettlePop(world);

    const dist = world.createDistrict(1, 'Sunset Cove');
    world.setDistrictSpecialization(dist.id, 'tourism_leisure');
    for (let dy = 0; dy < 20; dy++) {
      for (let dx = 0; dx < 24; dx++) {
        const dt = world.tiles[40 + dy]?.[40 + dx];
        if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
      }
    }

    seedCompletedLot(world, 1, 52, roadY - 1, 'school', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 53, roadY - 1, 'workshop', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 54, roadY - 2, 'museum', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 56, roadY - 1, 'tavern', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 57, roadY - 1, 'emporium', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 58, roadY - 1, 'airdock', { era: 3, builtYear: 1, districtId: dist.id });

    const arts = seedAndExcavateRuins(world, 1, [101, 102, 103, 104, 105, 106], { x: 41, y: 42 });
    const pair = findThemePair(arts);
    expect(pair).not.toBeNull();
    if (pair) {
      expect(slotArtifactViaApi(world, 1, pair[0].id, 54, roadY - 2)).toBe(true);
      expect(slotArtifactViaApi(world, 1, pair[1].id, 54, roadY - 2)).toBe(true);
    }

    evaluateCitySystems(world);
    const earlyDm = readDemographics(civ)!;
    const earlyAge = earlyDm.avgCohortAgeYears;
    const earlySenior = earlyDm.seniorSharePct;
    const earlySeniorsCount = earlyDm.seniors;
    const earlySchoolDemand = earlyDm.schoolDemandFactor;
    const earlyCareDemand = earlyDm.seniorCareDemandFactor;
    const earlyPension = earlyDm.pensionCostGold;
    const earlyHosp = earlyDm.hospitalAccessPct;
    const earlyPark = earlyDm.parkAccessPct;
    const earlyTransit = earlyDm.transitAccessPct;

    expect(earlySchoolDemand).toBeGreaterThan(1.0);
    expect(readArchaeology(civ)!.activeSetCount).toBeGreaterThanOrEqual(1);
    expect(readTourism(civ)!.curationSetCount).toBeGreaterThanOrEqual(1);

    // Step across multiple paceYears without adding housing so cohorts age
    await stepTicks(world, 24, { dayTime: 0.35, yieldEvery: 8 });

    const agedDm = readDemographics(civ)!;
    assertDemographicsInvariants(civ);
    expect(agedDm.avgCohortAgeYears).toBeGreaterThan(earlyAge);
    expect(agedDm.seniorSharePct).toBeGreaterThan(earlySenior);
    expect(agedDm.seniors).toBeGreaterThan(earlySeniorsCount);
    expect(agedDm.seniorCareDemandFactor).toBeGreaterThan(earlyCareDemand);
    expect(agedDm.schoolDemandFactor).toBeLessThan(earlySchoolDemand);
    expect(agedDm.pensionCostGold).toBeGreaterThan(0);
    expect(agedDm.pensionCostGold).toBeGreaterThan(earlyPension);

    // Pivot to senior care investments (hospital, park, transit)
    seedCompletedLot(world, 1, 51, roadY - 1, 'hospital', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 51, roadY + 1, 'park', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 59, roadY - 1, 'transit_depot', { era: 3, districtId: dist.id });
    world.createTransitLine({
      civId: 1,
      mode: 'bus',
      from: { x: 45, y: roadY },
      to: { x: 59, y: roadY },
      stops: [{ x: 47, y: roadY }, { x: 51, y: roadY }, { x: 55, y: roadY }],
      fleetSize: 3,
    });
    for (const sx of [45, 47, 51, 55, 59]) {
      const st = world.tiles[roadY]?.[sx];
      if (st) {
        st.manualStopKind = 'bus';
        st.hasBusStop = true;
      }
    }

    await stepTicks(world, 3, { dayTime: 0.35, yieldEvery: 3 });
    const postDm = readDemographics(civ)!;
    const postTour = readTourism(civ)!;
    assertDemographicsInvariants(civ);
    assertTourismInvariants(civ);

    expect(postDm.hospitalAccessPct).toBeGreaterThan(earlyHosp);
    expect(postDm.parkAccessPct).toBeGreaterThan(earlyPark);
    expect(postDm.transitAccessPct).toBeGreaterThan(earlyTransit);
    expect(readArchaeology(civ)!.activeSetCount).toBeGreaterThanOrEqual(1);
    expect(postTour.curationSetCount).toBeGreaterThanOrEqual(1);
    expect(postTour.totalTourismGold).toBeGreaterThan(0);
    expect(postTour.totalTourismGold).toBeGreaterThan(postDm.pensionCostGold);
    expect(Number.isFinite(postDm.netPensionBalanceGold)).toBe(true);
  });

  it('T4-05: Full Wave 4 Lifecycle with Save/Restore & Determinism (A1-A10)', async () => {
    const world = createBlankWorld(true);
    disableRivals(world, [1, 2]);
    world.paceYear = 10;

    const c1 = setupCityHub(world, 1, 30, 40, {
      era: 3,
      residents: 150,
      builtYear: 1,
      houses: 8,
      houseType: 'apartment',
      taxRate: 6,
      withCoastalStrip: true,
    });
    const dist = world.createDistrict(1, 'Pantheon Core');
    world.setDistrictSpecialization(dist.id, 'tourism_leisure');
    world.toggleDistrictPolicy(dist.id, 'historicPreservation');
    for (let dy = 0; dy < 20; dy++) {
      for (let dx = 0; dx < 24; dx++) {
        const dt = world.tiles[40 + dy]?.[30 + dx];
        if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
      }
    }

    // 3-tier workforce + high-era complexes
    seedCompletedLot(world, 1, 42, c1.roadY - 1, 'school', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 43, c1.roadY - 1, 'workshop', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 44, c1.roadY - 1, 'academy', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 45, c1.roadY - 1, 'university', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 46, c1.roadY - 1, 'office_tower', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 41, c1.roadY + 2, 'botanical_dome', { era: 3, builtYear: 1, districtId: dist.id });

    // Cultural & 4-gateway tourism + stadium + nightlife
    seedCompletedLot(world, 1, 42, c1.roadY - 3, 'museum', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 45, c1.roadY - 3, 'cathedral', { era: 3, builtYear: 1, districtId: dist.id, historic: true });
    seedCompletedLot(world, 1, 44, c1.roadY + 1, 'stadium', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 48, c1.roadY, 'ferry_terminal', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 47, c1.roadY - 1, 'airdock', { era: 3, builtYear: 1, districtId: dist.id });
    for (let rx = 42; rx <= 48; rx++) {
      seedCompletedLot(world, 1, rx, c1.roadY - 5, 'rail_track', { era: 3, districtId: dist.id });
    }
    seedCompletedLot(world, 1, 44, c1.roadY - 4, 'grand_central', { era: 3, districtId: dist.id });
    addBorderConnection(world, 1, 48, c1.roadY - 5, 'rail');
    addBorderConnection(world, 1, 50, c1.roadY, 'sea');
    addBorderConnection(world, 1, 49, c1.roadY, 'highway');
    const hwyTile = world.tiles[c1.roadY]?.[47];
    if (hwyTile) hwyTile.roadStyle = 'highway';

    seedCompletedLot(world, 1, 46, c1.roadY + 1, 'tavern', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 47, c1.roadY + 1, 'police_station', { era: 3, districtId: dist.id });
    world.toggleOrdinance(1, 'night_markets');

    // Ruins + subway tunnel artifacts
    if (CACHED_MAPGEN_RUIN) {
      world.tiles[CACHED_MAPGEN_RUIN.y][CACHED_MAPGEN_RUIN.x].ownerCivId = 1;
      excavateRuinsTile(world, world.getCiv(1)!, world.tiles[CACHED_MAPGEN_RUIN.y][CACHED_MAPGEN_RUIN.x]);
      placeTool(world, 'smite_clear', [CACHED_MAPGEN_RUIN]);
    }
    const arts = seedAndExcavateRuins(world, 1, [101, 101, 202, 202], { x: 31, y: 42 });
    const pair = findThemePair(arts);
    if (pair) {
      slotArtifactViaApi(world, 1, pair[0].id, 42, c1.roadY - 3);
      slotArtifactViaApi(world, 1, pair[1].id, 42, c1.roadY - 3);
    }
    const subCoords: Coord[] = [];
    for (let x = 32; x <= 46; x++) subCoords.push({ x, y: c1.roadY });
    for (let x = 34; x <= 44; x++) subCoords.push({ x, y: c1.roadY + 3 });
    placeTool(world, 'civ_subway', subCoords);

    // Rival city for migration (taxRate within persisted [4, 16] snapshot bounds)
    const c2 = setupCityHub(world, 2, 100, 40, { era: 3, residents: 100, taxRate: 16 });
    seedCompletedLot(world, 2, 112, c2.roadY - 1, 'school', { era: 3 });
    seedCompletedLot(world, 2, 113, c2.roadY - 1, 'workshop', { era: 3 });

    // Step until the late end of an active stadium surge (<= 2 ticks left before idle decay)
    let sawSurge = false;
    for (let i = 0; i < 145; i++) {
      await stepTicks(world, 1, { dayTime: 0.92, yieldEvery: (i + 1) % 5 === 0 ? 1 : 0 });
      const tm = readTourism(world.getChosenCiv());
      if (tm?.activeEventSurges.some((s) => s.phase === 'post_event_surge' && s.ticksRemaining <= 2)) {
        sawSurge = true;
        break;
      }
    }
    expect(sawSurge).toBe(true);

    const snap = world.toSnapshot();
    const serialized = world.serialize();
    const branchA = new WorldState('living_pantheon', world.worldSeed, true, { rivals: true });
    branchA.restoreFromSnapshot(snap, true);
    const branchSnapCopy = new WorldState('living_pantheon', world.worldSeed, true, { rivals: true });
    branchSnapCopy.restoreFromSnapshot(snap, true);
    const branchB = WorldState.deserialize(serialized);

    expect(branchA.getChosenCiv().workforce).toEqual(world.getChosenCiv().workforce);
    expect(branchA.getChosenCiv().migration).toEqual(world.getChosenCiv().migration);
    expect(branchB.getChosenCiv().tourism).toEqual(world.getChosenCiv().tourism);
    expect(branchA.getChosenCiv().tourism?.activeEventSurges.some((s) => s.phase === 'post_event_surge')).toBe(true);
    expect(branchB.tiles[c1.roadY][44].eventSurgeLoad ?? 0).toBeGreaterThan(0);

    // A restored world does not save its random stream, and each restore path starts it at a different point. Random
    // events (the overcrowding blight outbreak rolls every tick in a city with no hospital) would then make the three
    // branches differ for reasons that have nothing to do with what is saved, so give them the same stream.
    for (const w of [branchA, branchSnapCopy, branchB]) {
      (w as unknown as { randFn: () => number }).randFn = mulberry32(0x5eed);
    }

    // Run deterministic twin snapshot clones & deserialized save 2 more ticks (decaying surge cleanly to idle / 0)
    await stepTicks(branchA, 2, { dayTime: 0.92, yieldEvery: 2 });
    await stepTicks(branchSnapCopy, 2, { dayTime: 0.92, yieldEvery: 2 });
    await stepTicks(branchB, 2, { dayTime: 0.92, yieldEvery: 2 });

    const civA = branchA.getChosenCiv();
    const civSnap = branchSnapCopy.getChosenCiv();
    const civB = branchB.getChosenCiv();

    // Exact bit-accurate determinism across identical snapshot restores
    expect(civSnap.workforce).toEqual(civA.workforce);
    expect(civSnap.demographics).toEqual(civA.demographics);
    expect(civSnap.migration).toEqual(civA.migration);
    expect(civSnap.archaeology).toEqual(civA.archaeology);
    expect(civSnap.tourism).toEqual(civA.tourism);

    // Packed serialize/deserialize parity across Wave 4 structs and Tile fields
    expect(civB.workforce).toEqual(civA.workforce);
    expect(civB.demographics).toEqual(civA.demographics);
    expect(civB.migration?.netSkilledDelta).toBe(civA.migration?.netSkilledDelta);
    expect(civB.migration?.drivers).toEqual(civA.migration?.drivers);
    expect(civB.archaeology).toEqual(civA.archaeology);
    expect(civB.tourism).toEqual(civA.tourism);
    expect(civA.tourism?.activeEventSurges.some((s) => s.phase === 'idle')).toBe(true);
    expect(branchA.tiles[c1.roadY][44].eventSurgeLoad ?? 0).toBe(0);
    expect(civB.population).toBe(Math.floor(civB.residents));
    expect(civB.population).toBe(civB.demographics!.youth + civB.demographics!.workingAge + civB.demographics!.seniors);
    expect(
      civB.workforce!.laborers + civB.workforce!.artisans + civB.workforce!.scholarsEngineers
    ).toBe(civB.demographics!.workingAge);
    expect(branchB.tiles[c1.roadY][44].eventSurgeLoad).toBe(branchA.tiles[c1.roadY][44].eventSurgeLoad);
    if (CACHED_MAPGEN_RUIN) {
      expect(branchB.tiles[CACHED_MAPGEN_RUIN.y][CACHED_MAPGEN_RUIN.x].excavated).toBe(true);
    }

    await withUiHarness(branchB, async (ctx) => {
      ctx.hud.updateMetrics(branchB);
      ctx.modals.openCityHall();
      expect(ctx.getEl('city-census-panel').textContent).not.toContain('NaN');
      expect(ctx.getEl('city-workforce-body').textContent).toContain('3-Tier Workforce');
      expect(ctx.getEl('city-tourism-curation-body').textContent).toContain('Multi-Gateway');
      expect(branchB.getOracles().length).toBeGreaterThanOrEqual(2);
    });
  }, 120_000);

  it('T4-06: All-Systems Crisis Recovery & Policy Pivot (A1-A10)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1, 2]);
    world.paceYear = 16;

    // Start in combined crisis: max tax, smog, spaceport bottleneck, unpoliced crime/blight, uncurated relics, no senior care
    const { roadY } = setupCityHub(world, 1, 40, 40, {
      era: 3,
      residents: 130,
      builtYear: 1,
      houses: 4,
      houseType: 'house',
      taxRate: 16,
    });
    const dist = world.createDistrict(1, 'Crisis Ward');
    world.setDistrictSpecialization(dist.id, 'tourism_leisure');
    for (let dy = 0; dy < 20; dy++) {
      for (let dx = 0; dx < 24; dx++) {
        const dt = world.tiles[40 + dy]?.[40 + dx];
        if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
      }
    }
    seedCompletedLot(world, 1, 52, roadY - 1, 'school', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 53, roadY - 1, 'spaceport', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 55, roadY - 1, 'tavern', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 56, roadY - 1, 'emporium', { era: 3, builtYear: 1, districtId: dist.id });
    seedCompletedLot(world, 1, 57, roadY - 1, 'airdock', { era: 3, builtYear: 1, districtId: dist.id });
    for (let fx = 45; fx <= 49; fx++) {
      seedCompletedLot(world, 1, fx, roadY - 2, 'factory', { era: 3, districtId: dist.id });
      seedCompletedLot(world, 1, fx, roadY + 2, 'factory', { era: 3, districtId: dist.id });
    }
    seedAndExcavateRuins(world, 1, [101, 101], { x: 41, y: 42 });

    // Rival magnet civ
    const r2 = setupCityHub(world, 2, 110, 40, { era: 3, residents: 100, taxRate: 6 });
    seedCompletedLot(world, 2, 122, r2.roadY - 1, 'school', { era: 3 });
    seedCompletedLot(world, 2, 123, r2.roadY - 1, 'workshop', { era: 3 });
    seedCompletedLot(world, 2, 124, r2.roadY - 1, 'academy', { era: 3 });

    world.setDepartmentBudget(1, 'firePolice', 30);

    await stepTicks(world, 5, { dayTime: 0.92, yieldEvery: 5 });

    const civ = world.getChosenCiv();
    const { workforce: preWf, demographics: preDm, migration: preMg } = requireWave4R1(civ);
    const { tourism: preTm } = requireWave4R2(civ);
    const prePush = preMg.pushScore;
    const preDrain = preMg.brainDrainOut;
    const preScholars = preWf.scholarsEngineers;
    const preMult = preWf.highEraStaffingMult;
    const preDamping = preTm.crimeNightlifeDamping;
    const preTourGold = preTm.totalTourismGold;
    const preHospital = preDm.hospitalAccessPct;

    const preOracles = world.getOracles();
    const preDemoOracle = preOracles.find((o) => o.id === 'demographics')!;
    const preTourOracle = preOracles.find((o) => o.id === 'tourism')!;
    expect(preDemoOracle.status === 'urgent' || preDemoOracle.status === 'warn').toBe(true);
    expect(preTourOracle.status === 'urgent' || preTourOracle.status === 'warn').toBe(true);

    // Policy pivot: cut tax, clear factories, build apartments/university/hospital/park/police/museum, curate, clean_air, night_markets
    world.setTaxRate(1, 5);
    world.setDepartmentBudget(1, 'firePolice', 120);
    world.toggleOrdinance(1, 'clean_air');
    for (let fx = 45; fx <= 49; fx++) {
      world.destroyStructureAt(fx, roadY - 2, false);
      world.destroyStructureAt(fx, roadY + 2, false);
      seedCompletedLot(world, 1, fx, roadY - 2, 'apartment', { era: 3, districtId: dist.id });
    }
    seedCompletedLot(world, 1, 51, roadY - 1, 'workshop', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 54, roadY - 1, 'academy', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 58, roadY - 1, 'university', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 59, roadY - 1, 'university', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 51, roadY + 1, 'police_station', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 52, roadY + 1, 'hospital', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 53, roadY + 1, 'park', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 54, roadY + 1, 'park', { era: 3, districtId: dist.id });
    seedCompletedLot(world, 1, 56, roadY + 1, 'museum', { era: 3, districtId: dist.id });
    world.toggleOrdinance(1, 'night_markets');
    world.autoCurateArtifacts(1);

    // Rival turns push-heavy so player poaches back
    world.setTaxRate(2, 16);
    await stepTicks(world, 5, { dayTime: 0.92, yieldEvery: 5 });

    const { workforce: postWf, demographics: postDm, migration: postMg } = requireWave4R1(civ);
    const { tourism: postTm } = requireWave4R2(civ);
    assertWorkforceInvariants(civ);
    assertDemographicsInvariants(civ);
    assertTourismInvariants(civ);

    expect(postMg.pushScore).toBeLessThan(prePush);
    expect(postMg.brainDrainOut).toBeLessThanOrEqual(preDrain);
    expect(postWf.scholarsEngineers).toBeGreaterThan(preScholars);
    expect(postWf.highEraStaffingMult).toBeGreaterThan(preMult);
    expect(postTm.crimeNightlifeDamping).toBeGreaterThan(preDamping);
    expect(postTm.totalTourismGold).toBeGreaterThan(preTourGold);
    expect(postDm.hospitalAccessPct).toBeGreaterThan(preHospital);

    const postOracles = world.getOracles();
    const postTourOracle = postOracles.find((o) => o.id === 'tourism')!;
    expect(postTourOracle.status).toBe('good');
  });
});

function wSettlePop(world: WorldState): void {
  world.recalculatePopAndCap();
}
