/**
 * Wave 4 Opaque-Box E2E Test Suite — Tier 3: Pairwise Combinatorial Integration (12 Tests)
 *
 * Strictly opaque-box: uses ONLY public simulation/UI entry points and `e2eWave4Harness.ts`.
 * Never reads or imports `src/sim/workforce.ts` or `src/sim/tourism.ts`.
 * Never accesses `.year` or `.month` on world/sim state (`paceYear`/`paceMonth`/`totalTicks` only).
 */
import { describe, expect, it } from 'vitest';
import { CALENDAR_DEFAULTS } from '../sim/calendar.ts';
import { evaluateCitySystems, getCachedCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { isTransientKind, resetEventsRuntime } from '../sim/events.ts';
import { excavateRuinsTile } from '../sim/tourism.ts';
import { MAP_SIZE, type Coord, type EraId, type Tile, type WorldSnapshot } from '../types.ts';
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
  readWorkforce,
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

function createBlankWorldPair(): [WorldState, WorldState] {
  return [createBlankWorld(), createBlankWorld()];
}

function wipeWholeMapToBlank(world: WorldState, preserveRuinsCoords: Coord[] = []): void {
  const keep = new Set(preserveRuinsCoords.map((c) => `${c.x},${c.y}`));
  const savedRuins = new Set<string>();
  for (const c of preserveRuinsCoords) {
    const rt = world.tiles[c.y]?.[c.x];
    if (rt && rt.structure === 'ruins') {
      savedRuins.add(`${c.x},${c.y}`);
    }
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

function disableRivals(world: WorldState, keepCivIds: number[] = [1]): void {
  const keep = new Set(keepCivIds);
  for (const civ of world.civs) {
    civ.isAlive = keep.has(civ.id);
    civ.autoBuild = false;
  }
}

function findMapGenRuins(world: WorldState, count = 4): Coord[] {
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
  civ.food = 1200;
  civ.wood = 1200;
  civ.stone = 1200;
  civ.gold = opts.gold ?? 5000;
  civ.knowledge = 800;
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

function addRoadRailAndBorder(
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

function seedUncoveredArtifactsForTest(
  world: WorldState,
  civId: number,
  count: number,
  ruinsStart: Coord
): ArchaeologicalArtifactContract[] {
  const civ = world.getCiv(civId)!;
  const themes: Array<Tile['ruinArtifactSeed']> = [101, 101, 202, 202, 303, 303];
  const coords: Coord[] = [];
  for (let i = 0; i < count; i++) {
    const rx = ruinsStart.x + i;
    const ry = ruinsStart.y;
    const t = world.tiles[ry]?.[rx];
    if (t) {
      t.ownerCivId = civId;
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'ruins';
      t.ruinArtifactSeed = themes[i % themes.length] ?? 101 + i;
      t.excavated = false;
      coords.push({ x: rx, y: ry });
    }
  }
  if (coords.length > 0) {
    for (const c of coords) excavateRuinsTile(world, civ, world.tiles[c.y][c.x]);
    placeTool(world, 'smite_clear', coords);
  }
  const arch = readArchaeology(civ);
  return arch?.artifacts ?? [];
}

function ensureMatchingThemePair(
  artifacts: ArchaeologicalArtifactContract[]
): [ArchaeologicalArtifactContract, ArchaeologicalArtifactContract] | null {
  const byTheme = new Map<string, ArchaeologicalArtifactContract[]>();
  for (const a of artifacts) {
    const list = byTheme.get(a.theme) ?? [];
    list.push(a);
    byTheme.set(a.theme, list);
  }
  for (const list of byTheme.values()) {
    if (list.length >= 2) return [list[0], list[1]];
  }
  return null;
}

describe('Wave 4 Opaque-Box E2E — Tier 3: Pairwise Combinatorial Integration', () => {
  it('T3-01: aging + nightlife + night_owl transit balances senior care and congestion (A4+A8+A9)', async () => {
    const [carWorld, transitWorld] = createBlankWorldPair();
    for (const w of [carWorld, transitWorld]) {
      disableRivals(w, [1]);
      w.paceYear = 20;
      const { roadY } = setupCityHub(w, 1, 40, 40, {
        era: 3,
        builtYear: 1,
        houses: 6,
        houseType: 'house',
      });
      const civ = w.getChosenCiv();
      civ.residents = civ.housingCap;
      w.recalculatePopAndCap();
      const dist = w.createDistrict(1, 'Twilight Quarter');
      w.setDistrictSpecialization(dist.id, 'tourism_leisure');
      for (let dy = 0; dy < 20; dy++) {
        for (let dx = 0; dx < 24; dx++) {
          const dt = w.tiles[40 + dy]?.[40 + dx];
          if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
        }
      }
      seedCompletedLot(w, 1, 52, roadY - 1, 'hospital', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 53, roadY - 1, 'park', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 54, roadY - 1, 'tavern', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 55, roadY - 1, 'emporium', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 56, roadY - 1, 'museum', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 58, roadY - 1, 'airdock', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 52, roadY + 1, 'stadium', { era: 3, builtYear: 1, districtId: dist.id });
      seedCompletedLot(w, 1, 54, roadY + 1, 'police_station', { era: 3, builtYear: 1, districtId: dist.id });
      w.toggleOrdinance(1, 'night_markets');
    }

    const line = transitWorld.createTransitLine({
      civId: 1,
      mode: 'bus',
      from: { x: 45, y: 50 },
      to: { x: 58, y: 50 },
      stops: [{ x: 47, y: 50 }, { x: 50, y: 50 }, { x: 53, y: 50 }, { x: 56, y: 50 }],
      schedule: 'night_owl',
      fleetSize: 4,
    });
    expect(line).not.toBeNull();
    for (const sx of [45, 47, 50, 53, 56, 58]) {
      const st = transitWorld.tiles[50]?.[sx];
      if (st) {
        st.manualStopKind = 'bus';
        st.hasBusStop = true;
      }
    }

    await stepTicks(carWorld, 2, { dayTime: 0.92, yieldEvery: 2 });
    await stepTicks(transitWorld, 2, { dayTime: 0.92, yieldEvery: 2 });
    const initialSeniorPct = readDemographics(transitWorld.getChosenCiv())!.seniorSharePct;

    await stepTicks(carWorld, 6, { dayTime: 0.92, yieldEvery: 6 });
    await stepTicks(transitWorld, 6, { dayTime: 0.92, yieldEvery: 6 });

    const carCiv = carWorld.getChosenCiv();
    const trCiv = transitWorld.getChosenCiv();
    const { demographics: carDemo } = requireWave4R1(carCiv);
    const { demographics: trDemo } = requireWave4R1(trCiv);
    const { tourism: carTour } = requireWave4R2(carCiv);
    const { tourism: trTour } = requireWave4R2(trCiv);

    assertDemographicsInvariants(carCiv);
    assertDemographicsInvariants(trCiv);
    assertTourismInvariants(carCiv);
    assertTourismInvariants(trCiv);

    expect(trDemo.seniorSharePct).toBeGreaterThan(initialSeniorPct);
    expect(trDemo.seniorCareDemandFactor).toBeGreaterThan(1.0);
    expect(trDemo.transitAccessPct).toBeGreaterThan(carDemo.transitAccessPct);
    expect(trTour.isNightlifeActive).toBe(true);
    expect(trTour.nightlifeGold).toBeGreaterThan(0);
    expect(trTour.nightlifeGold).toBeGreaterThan(carTour.nightlifeGold);
    expect(trCiv.commuteStats?.transitRidership ?? 0).toBeGreaterThan(
      carCiv.commuteStats?.transitRidership ?? 0
    );
  });

  it('T3-02: museum & cathedral curations amplify multi-gateway arrivals and tourismSharePct (A6+A7)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1, 2]);

    for (const [civId, ox] of [
      [1, 30],
      [2, 90],
    ] as const) {
      const { roadY } = setupCityHub(world, civId, ox, 40, {
        era: 3,
        residents: 120,
        withCoastalStrip: true,
      });
      seedCompletedLot(world, civId, ox + 18, roadY, 'ferry_terminal', { era: 3 });
      for (let rx = ox + 12; rx <= ox + 17; rx++) {
        seedCompletedLot(world, civId, rx, roadY - 4, 'rail_track', { era: 3 });
      }
      seedCompletedLot(world, civId, ox + 14, roadY - 3, 'grand_central', { era: 3 });
      addRoadRailAndBorder(world, civId, ox + 17, roadY - 4, 'rail');
      addRoadRailAndBorder(world, civId, ox + 20, roadY, 'sea');
      seedCompletedLot(world, civId, ox + 12, roadY + 1, 'museum', { era: 3 });
      seedCompletedLot(world, civId, ox + 15, roadY + 1, 'cathedral', { era: 3 });
    }

    const arts = seedUncoveredArtifactsForTest(world, 1, 6, { x: 31, y: 42 });
    const pair = ensureMatchingThemePair(arts);
    expect(pair).not.toBeNull();
    if (pair) {
      expect(slotArtifactViaApi(world, 1, pair[0].id, 42, 51)).toBe(true);
      expect(slotArtifactViaApi(world, 1, pair[1].id, 42, 51)).toBe(true);
    }

    await stepTicks(world, 4, { dayTime: 0.35, yieldEvery: 4 });

    const civ1 = world.getCiv(1)!;
    const civ2 = world.getCiv(2)!;
    const { tourism: t1 } = requireWave4R2(civ1);
    const { tourism: t2 } = requireWave4R2(civ2);
    assertTourismInvariants(civ1);
    assertTourismInvariants(civ2);

    expect(t1.curationSetCount).toBeGreaterThanOrEqual(1);
    expect(t2.curationSetCount).toBe(0);
    expect(t1.culturalAppealScore).toBeGreaterThan(t2.culturalAppealScore);
    expect(t1.arrivalsByGateway.ferry + t1.arrivalsByGateway.grandCentral).toBeGreaterThan(
      t2.arrivalsByGateway.ferry + t2.arrivalsByGateway.grandCentral
    );
    expect(civ1.regionalCompetition?.tourismSharePct ?? 0).toBeGreaterThan(
      civ2.regionalCompetition?.tourismSharePct ?? 0
    );
  });

  it('T3-03: tax & smog brain drain triggers office_tower and spaceport staffing bottlenecks (A2+A3)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1, 2]);

    const { roadY } = setupCityHub(world, 1, 35, 35, {
      era: 3,
      residents: 140,
      houses: 7,
      houseType: 'apartment',
      taxRate: 5,
    });
    seedCompletedLot(world, 1, 47, roadY - 1, 'school', { era: 3 });
    seedCompletedLot(world, 1, 48, roadY - 1, 'workshop', { era: 3 });
    seedCompletedLot(world, 1, 49, roadY - 1, 'academy', { era: 3 });
    seedCompletedLot(world, 1, 50, roadY - 1, 'university', { era: 3 });
    seedCompletedLot(world, 1, 51, roadY - 1, 'university', { era: 3 });
    seedCompletedLot(world, 1, 52, roadY - 1, 'park', { era: 3 });
    seedCompletedLot(world, 1, 47, roadY + 1, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 50, roadY + 1, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 53, roadY - 2, 'office_tower', { era: 3 });
    seedCompletedLot(world, 1, 55, roadY - 1, 'spaceport', { era: 3 });

    const r2 = setupCityHub(world, 2, 110, 35, {
      era: 3,
      residents: 100,
      houses: 6,
      taxRate: 5,
    });
    seedCompletedLot(world, 2, 122, r2.roadY - 1, 'university', { era: 3 });
    seedCompletedLot(world, 2, 123, r2.roadY - 1, 'park', { era: 3 });

    await stepTicks(world, 6, { yieldEvery: 6 });

    const preCiv = world.getChosenCiv();
    const { workforce: preWf, migration: preMig } = requireWave4R1(preCiv);
    assertWorkforceInvariants(preCiv);
    const preScholars = preWf.scholarsEngineers;
    const preMult = preWf.highEraStaffingMult;
    const prePush = preMig.pushScore;
    expect(preScholars).toBeGreaterThan(0);

    // Shock: max taxes + dense unbuffered factories around housing
    world.setTaxRate(1, 16);
    // historic: market decline may not shrink them. Otherwise a lucky roll turns one of these struggling factories into
    // a workshop, whose artisan training hides the shortage this test is about.
    for (let fx = 40; fx <= 44; fx++) {
      seedCompletedLot(world, 1, fx, roadY - 3, 'factory', { era: 3, historic: true });
      seedCompletedLot(world, 1, fx, roadY + 2, 'factory', { era: 3, historic: true });
    }

    await stepTicks(world, 6, { yieldEvery: 6 });

    const postCiv = world.getChosenCiv();
    const { workforce: postWf, migration: postMig } = requireWave4R1(postCiv);
    assertWorkforceInvariants(postCiv);

    expect(postMig.pushScore).toBeGreaterThan(prePush);
    expect(postMig.brainDrainOut).toBeGreaterThan(0);
    expect(postWf.scholarsEngineers).toBeLessThan(preScholars);
    expect(postWf.highEraStaffingMult).toBeLessThan(preMult);
    expect(postWf.highEraStaffingMult).toBeLessThan(1.0);
    expect(
      postWf.staffingBottlenecks.some(
        (b) => (b.structure === 'office_tower' || b.structure === 'spaceport') && b.bottlenecked
      )
    ).toBe(true);
  });

  it('T3-04: subway tunnel archaeology uncovers tunnel relics and metro relieves stadium surge (A5+A9)', async () => {
    const [roadOnly, metroWorld] = createBlankWorldPair();
    for (const w of [roadOnly, metroWorld]) {
      disableRivals(w, [1]);
      const { roadY } = setupCityHub(w, 1, 40, 40, {
        era: 3,
        residents: 130,
        houses: 8,
        houseType: 'apartment',
      });
      seedCompletedLot(w, 1, 53, roadY + 1, 'stadium', { era: 3 });
      seedCompletedLot(w, 1, 55, roadY - 1, 'grand_central', { era: 3 });
      addRoadRailAndBorder(w, 1, 55, roadY - 1, 'rail');
    }

    const subCoords: Coord[] = [];
    for (let x = 42; x <= 62; x++) subCoords.push({ x, y: 50 });
    for (let x = 45; x <= 60; x++) subCoords.push({ x, y: 52 });
    const subOutcome = placeTool(metroWorld, 'civ_subway', subCoords);
    expect(subOutcome.appliedCount).toBeGreaterThanOrEqual(20);
    for (const sx of [46, 50, 54, 58]) {
      const st = metroWorld.tiles[50]?.[sx];
      if (st) st.hasSubwayStation = true;
    }
    const metroLine = metroWorld.createTransitLine({
      civId: 1,
      mode: 'metro',
      from: { x: 46, y: 50 },
      to: { x: 58, y: 50 },
      stops: [{ x: 50, y: 50 }, { x: 54, y: 50 }],
      fleetSize: 4,
      schedule: 'all_day',
    });
    expect(metroLine).not.toBeNull();

    let sawSurge = false;
    for (let step = 0; step < 135; step++) {
      await stepTicks(roadOnly, 1, { yieldEvery: 0 });
      await stepTicks(metroWorld, 1, { yieldEvery: 0 });
      const tm = readTourism(metroWorld.getChosenCiv());
      if (tm?.activeEventSurges.some((s) => s.structure === 'stadium' && s.phase === 'post_event_surge')) {
        sawSurge = true;
        break;
      }
      if ((step + 1) % 8 === 0) await stepTicks(roadOnly, 0);
    }
    expect(sawSurge).toBe(true);

    const metroCiv = metroWorld.getChosenCiv();
    const roadCiv = roadOnly.getChosenCiv();
    const { archaeology: metroArch, tourism: metroTour } = requireWave4R2(metroCiv);
    const { tourism: roadTour } = requireWave4R2(roadCiv);
    assertTourismInvariants(metroCiv);
    assertTourismInvariants(roadCiv);

    const avgRoadTrafficLoad = (w: WorldState): number => {
      let total = 0;
      let count = 0;
      for (let y = 40; y < 60; y++) {
        for (let x = 40; x < 64; x++) {
          const t = w.tiles[y]?.[x];
          if (t && t.ownerCivId === 1 && t.structure === 'road') {
            total += t.trafficLoad ?? 0;
            count++;
          }
        }
      }
      return count > 0 ? total / count : 0;
    };

    expect(metroArch.artifacts.some((a) => a.source === 'tunnel')).toBe(true);
    expect(metroTour.eventTransitRidershipBoost).toBeGreaterThan(0);
    expect(roadTour.eventTransitRidershipBoost).toBe(0);
    expect(metroTour.eventTransitRidershipBoost).toBeGreaterThan(roadTour.eventTransitRidershipBoost);
    expect(metroCiv.commuteStats?.transitRidership ?? 0).toBeGreaterThan(
      roadCiv.commuteStats?.transitRidership ?? 0
    );
    // Phase 2 mode choice: these commutes are 2-4 tiles (walked or biked), so the metro wins only a sliver of them and
    // the rounded car share may not move
    expect(metroCiv.commuteStats?.modeSplitPct.car ?? 100).toBeLessThanOrEqual(
      roadCiv.commuteStats?.modeSplitPct.car ?? 0
    );
    expect(avgRoadTrafficLoad(metroWorld)).toBeLessThan(avgRoadTrafficLoad(roadOnly));
  }, 90_000);

  it('T3-05: heritage_quarter + curated museum + leisure district amplifies visitors and gold (A6+A7+A8)', async () => {
    const [plainWorld, heritageWorld] = createBlankWorldPair();
    for (const [idx, w] of [plainWorld, heritageWorld].entries()) {
      disableRivals(w, [1]);
      const { roadY } = setupCityHub(w, 1, 40, 40, {
        era: 3,
        residents: 110,
        builtYear: idx === 1 ? 1 : 4,
        houses: 5,
      });
      for (let x = 51; x <= 62; x++) {
        const rt = w.tiles[roadY]?.[x];
        if (rt) {
          rt.structure = 'road';
          rt.roadStyle = 'highway';
          rt.roadCondition = 100;
          rt.buildProgress = 100;
        }
      }
      addRoadRailAndBorder(w, 1, 62, roadY, 'highway');

      const dist = w.createDistrict(1, idx === 1 ? 'Old Quarter' : 'Modern Strip');
      w.setDistrictSpecialization(dist.id, 'tourism_leisure');
      for (let dy = 0; dy < 20; dy++) {
        for (let dx = 0; dx < 24; dx++) {
          const dt = w.tiles[40 + dy]?.[40 + dx];
          if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
        }
      }

      seedCompletedLot(w, 1, 52, roadY - 2, 'museum', {
        era: 3,
        builtYear: idx === 1 ? 1 : 4,
        districtId: dist.id,
        historic: idx === 1,
      });
      seedCompletedLot(w, 1, 54, roadY - 1, 'tavern', {
        era: 3,
        builtYear: idx === 1 ? 1 : 4,
        districtId: dist.id,
        historic: idx === 1,
      });
      seedCompletedLot(w, 1, 55, roadY - 1, 'emporium', {
        era: 3,
        builtYear: idx === 1 ? 1 : 4,
        districtId: dist.id,
        historic: idx === 1,
      });
      seedCompletedLot(w, 1, 56, roadY - 1, 'amphitheater', {
        era: 3,
        builtYear: idx === 1 ? 1 : 4,
        districtId: dist.id,
        historic: idx === 1,
      });

      if (idx === 1) {
        w.toggleDistrictPolicy(dist.id, 'historicPreservation');
        for (let hx = 45; hx <= 49; hx++) {
          w.toggleTileHistoric(hx, roadY + 1);
        }
      }

      const arts = seedUncoveredArtifactsForTest(w, 1, 4, { x: 41, y: 42 });
      const pair = ensureMatchingThemePair(arts);
      if (pair) {
        slotArtifactViaApi(w, 1, pair[0].id, 52, roadY - 2);
        slotArtifactViaApi(w, 1, pair[1].id, 52, roadY - 2);
      }
      evaluateCitySystems(w, { advanceNeighborhoodTick: true });
    }

    await stepTicks(plainWorld, 2, { dayTime: 0.35, yieldEvery: 2 });
    await stepTicks(heritageWorld, 2, { dayTime: 0.35, yieldEvery: 2 });

    const pCiv = plainWorld.getChosenCiv();
    const hCiv = heritageWorld.getChosenCiv();
    const { tourism: pTour } = requireWave4R2(pCiv);
    const { tourism: hTour } = requireWave4R2(hCiv);
    assertTourismInvariants(pCiv);
    assertTourismInvariants(hCiv);

    expect(hTour.heritageBoostMult).toBeGreaterThan(1.0);
    expect(hTour.heritageBoostMult).toBeGreaterThan(pTour.heritageBoostMult);
    expect(hTour.visitorsTotal).toBeGreaterThan(pTour.visitorsTotal);
    expect(hTour.leisureDistrictGold).toBeGreaterThan(pTour.leisureDistrictGold);
  });

  it('T3-06: university talent poaching relieves mage_tower bottleneck from high-tax smoggy rival (A1+A2+A3)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1, 2]);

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
    seedCompletedLot(world, 1, 46, c1.roadY - 1, 'park', { era: 3 });
    seedCompletedLot(world, 1, 47, c1.roadY - 1, 'park', { era: 3 });
    seedCompletedLot(world, 1, 48, c1.roadY - 1, 'mage_tower', { era: 3 });

    const c2 = setupCityHub(world, 2, 100, 40, {
      era: 3,
      residents: 130,
      houses: 4,
      houseType: 'house',
      taxRate: 16,
    });
    seedCompletedLot(world, 2, 112, c2.roadY - 1, 'school', { era: 3 });
    seedCompletedLot(world, 2, 113, c2.roadY - 1, 'academy', { era: 3 });
    seedCompletedLot(world, 2, 114, c2.roadY - 1, 'mage_tower', { era: 3 });
    seedCompletedLot(world, 2, 115, c2.roadY - 1, 'mage_tower', { era: 3 });
    seedCompletedLot(world, 2, 116, c2.roadY - 1, 'mage_tower', { era: 3 });
    for (let fx = 105; fx <= 109; fx++) {
      seedCompletedLot(world, 2, fx, c2.roadY - 2, 'factory', { era: 3 });
    }

    await stepTicks(world, 8, { yieldEvery: 4 });

    const civ1 = world.getCiv(1)!;
    const civ2 = world.getCiv(2)!;
    const { workforce: wf1 } = requireWave4R1(civ1);
    const { workforce: wf2 } = requireWave4R1(civ2);
    assertWorkforceInvariants(civ1);
    assertWorkforceInvariants(civ2);

    expect(civ1.regionalCompetition?.poachedWorkersDelta ?? 0).toBeGreaterThan(0);
    expect(civ2.regionalCompetition?.poachedWorkersDelta ?? 0).toBeLessThan(0);
    expect(wf1.scholarsEngineers).toBeGreaterThan(wf2.scholarsEngineers);
    const mage1 = wf1.staffingBottlenecks.find((b) => b.structure === 'mage_tower');
    const mage2 = wf2.staffingBottlenecks.find((b) => b.structure === 'mage_tower');
    expect(mage1).toBeDefined();
    expect(mage2).toBeDefined();
    expect(mage1!.staffingRatio).toBeGreaterThan(mage2!.staffingRatio);
    expect(wf1.highEraStaffingMult).toBeGreaterThan(wf2.highEraStaffingMult);
  });

  it('T3-07: aging workforce shrinkage is mitigated by university talent pull (A1+A4+A3)', async () => {
    const [noUniWorld, uniWorld] = createBlankWorldPair();
    for (const [idx, w] of [noUniWorld, uniWorld].entries()) {
      disableRivals(w, [1, 2]);
      w.paceYear = 14;
      const { roadY } = setupCityHub(w, 1, 40, 40, {
        era: 3,
        residents: 120,
        builtYear: 1,
        houses: 6,
        houseType: 'apartment',
        taxRate: 11,
      });
      const c1 = w.getChosenCiv();
      c1.residents = c1.housingCap;
      w.recalculatePopAndCap();
      seedCompletedLot(w, 1, 52, roadY - 1, 'school', { era: 3, builtYear: 1 });
      seedCompletedLot(w, 1, 53, roadY - 1, 'workshop', { era: 3, builtYear: 1 });
      seedCompletedLot(w, 1, 54, roadY - 1, 'academy', { era: 3, builtYear: 1 });
      if (idx === 1) {
        w.setTaxRate(1, 5);
        seedCompletedLot(w, 1, 55, roadY - 1, 'park', { era: 3, builtYear: 1 });
        seedCompletedLot(w, 1, 56, roadY - 1, 'university', { era: 3, builtYear: 1 });
        seedCompletedLot(w, 1, 57, roadY - 1, 'park', { era: 3, builtYear: 1 });
      }
      // Rival source with trained scholars pushed by max tax + dense smog
      const r2 = setupCityHub(w, 2, 110, 40, {
        era: 3,
        residents: 130,
        houses: 4,
        taxRate: 16,
      });
      seedCompletedLot(w, 2, 122, r2.roadY - 1, 'school', { era: 3 });
      seedCompletedLot(w, 2, 123, r2.roadY - 1, 'workshop', { era: 3 });
      seedCompletedLot(w, 2, 124, r2.roadY - 1, 'academy', { era: 3 });
      for (let fx = 115; fx <= 119; fx++) {
        seedCompletedLot(w, 2, fx, r2.roadY - 2, 'factory', { era: 3 });
      }
    }

    evaluateCitySystems(uniWorld);
    const earlyDemo = readDemographics(uniWorld.getChosenCiv())!;
    const earlySeniorPct = earlyDemo.seniorSharePct;
    const earlyPension = earlyDemo.pensionCostGold;

    await stepTicks(noUniWorld, 6, { yieldEvery: 3 });
    await stepTicks(uniWorld, 6, { yieldEvery: 3 });

    const noUniCiv = noUniWorld.getChosenCiv();
    const uniCiv = uniWorld.getChosenCiv();
    const { workforce: wfA, demographics: dmA, migration: mgA } = requireWave4R1(noUniCiv);
    const { workforce: wfB, demographics: dmB, migration: mgB } = requireWave4R1(uniCiv);
    assertWorkforceInvariants(noUniCiv);
    assertWorkforceInvariants(uniCiv);
    assertDemographicsInvariants(noUniCiv);
    assertDemographicsInvariants(uniCiv);

    expect(dmB.seniorSharePct).toBeGreaterThan(earlySeniorPct);
    expect(dmB.pensionCostGold).toBeGreaterThan(earlyPension);
    expect(dmA.seniorSharePct).toBeGreaterThan(earlySeniorPct);
    expect(mgB.pullScore).toBeGreaterThan(mgA.pullScore);
    expect(mgB.talentInflow).toBeGreaterThan(mgA.talentInflow);
    expect(wfB.scholarsEngineers).toBeGreaterThan(wfA.scholarsEngineers);
  });

  it('T3-08: nightlife peak overlaps stadium & opera_house post-event surge with crime damping (A8+A9)', async () => {
    const [policed, unpoliced] = createBlankWorldPair();
    for (const [idx, w] of [policed, unpoliced].entries()) {
      disableRivals(w, [1]);
      const { roadY } = setupCityHub(w, 1, 40, 40, {
        era: 3,
        residents: 140,
        houses: 7,
        houseType: 'apartment',
      });
      const dist = w.createDistrict(1, 'Neon Plaza');
      w.setDistrictSpecialization(dist.id, 'tourism_leisure');
      for (let dy = 0; dy < 20; dy++) {
        for (let dx = 0; dx < 24; dx++) {
          const dt = w.tiles[40 + dy]?.[40 + dx];
          if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
        }
      }
      seedCompletedLot(w, 1, 52, roadY - 2, 'opera_house', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 54, roadY + 1, 'stadium', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 56, roadY - 1, 'tavern', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 57, roadY - 1, 'emporium', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 58, roadY - 1, 'airdock', { era: 3, districtId: dist.id });
      w.toggleOrdinance(1, 'night_markets');
      w.acceptDeal('grand_casino_strip');

      w.createTransitLine({
        civId: 1,
        mode: 'bus',
        from: { x: 45, y: roadY },
        to: { x: 58, y: roadY },
        stops: [{ x: 52, y: roadY }, { x: 54, y: roadY }],
        schedule: 'night_owl',
        fleetSize: 3,
      });

      if (idx === 0) {
        seedCompletedLot(w, 1, 51, roadY - 1, 'police_station', { era: 3, districtId: dist.id });
      } else {
        w.setDepartmentBudget(1, 'firePolice', 30);
      }
    }

    let hitOverlap = false;
    for (let i = 0; i < 135; i++) {
      await stepTicks(policed, 1, { dayTime: 0.92, yieldEvery: 0 });
      await stepTicks(unpoliced, 1, { dayTime: 0.92, yieldEvery: 0 });
      const tp = readTourism(policed.getChosenCiv());
      if (
        tp?.isNightlifeActive &&
        tp.nightlifeGold > 0 &&
        tp.activeEventSurges.some((s) => s.phase === 'post_event_surge')
      ) {
        hitOverlap = true;
        break;
      }
    }
    expect(hitOverlap).toBe(true);

    const pTour = readTourism(policed.getChosenCiv())!;
    const uTour = readTourism(unpoliced.getChosenCiv())!;
    assertTourismInvariants(policed.getChosenCiv());
    assertTourismInvariants(unpoliced.getChosenCiv());

    expect(pTour.isNightlifeActive).toBe(true);
    expect(pTour.nightlifeGold).toBeGreaterThan(0);
    expect(pTour.eventTransitRidershipBoost).toBeGreaterThan(0);
    expect(uTour.crimeNightlifeDamping).toBeLessThan(pTour.crimeNightlifeDamping);
    expect(uTour.nightlifeGold).toBeLessThan(pTour.nightlifeGold);
  }, 180_000);

  it('T3-09: ruins excavation -> cathedral curation -> Advisors & City Hall UI updates (A5+A6+A10)', async () => {
    const world = createBlankWorld(true);
    const ruinCoord = CACHED_MAPGEN_RUIN ?? findMapGenRuins(world, 1)[0];
    expect(ruinCoord).toBeDefined();
    disableRivals(world, [1]);
    const { roadY } = setupCityHub(world, 1, 40, 40, { era: 3, residents: 100 });
    seedCompletedLot(world, 1, 52, roadY - 2, 'cathedral', { era: 3 });
    seedCompletedLot(world, 1, 55, roadY - 1, 'airdock', { era: 3 });

    world.tiles[ruinCoord.y][ruinCoord.x].ownerCivId = 1;
    excavateRuinsTile(world, world.getCiv(1)!, world.tiles[ruinCoord.y][ruinCoord.x]);
    placeTool(world, 'smite_clear', [ruinCoord]);
    expect(world.tiles[ruinCoord.y][ruinCoord.x].excavated).toBe(true);

    await stepTicks(world, 2, { yieldEvery: 0 });
    const civ = world.getChosenCiv();
    const archBefore = civ.archaeology;
    expect(archBefore).toBeDefined();
    expect(archBefore!.artifacts.some((a) => a.source === 'ruins')).toBe(true);
    const firstArt = archBefore!.artifacts[0];
    if (firstArt.slottedAt) {
      world.unslotArtifact(civ.id, firstArt.id);
    }

    const oraclesBefore = world.getOracles();
    const tourismBefore = oraclesBefore.find((o) => o.id === 'tourism');
    expect(tourismBefore).toBeDefined();
    expect(tourismBefore!.status).toBe('warn');

    await withUiHarness(world, async (ctx) => {
      ctx.hud.updateMetrics(world);
      expect(ctx.getEl('city-census-panel').textContent).toContain('Relics:');

      ctx.modals.openCityHall();
      const curationBody = ctx.getEl('city-tourism-curation-body');
      const slotBtn = curationBody.querySelector(
        `button[data-curation-slot="${firstArt.id}"][data-slot-x="52"][data-slot-y="${roadY - 2}"]`
      );
      expect(slotBtn).not.toBeNull();
      slotBtn!.click();

      const archAfter = world.getChosenCiv().archaeology!;
      const updatedArt = archAfter.artifacts.find((a) => a.id === firstArt.id)!;
      expect(updatedArt.slottedAt).toEqual({ x: 52, y: roadY - 2, structure: 'cathedral' });
      expect(archAfter.totalFaithBonus).toBeGreaterThan(0);

      const unslotBtn = curationBody.querySelector(`button[data-curation-unslot="${firstArt.id}"]`);
      expect(unslotBtn).not.toBeNull();

      ctx.hud.updateMetrics(world);
      ctx.hud.updateInspector(world.tiles[roadY - 2][52], world);
      expect(ctx.getEl('tile-inspector').textContent).toContain('Curation (');

      const oraclesAfter = world.getOracles();
      const tourismAfter = oraclesAfter.find((o) => o.id === 'tourism');
      expect(tourismAfter).toBeDefined();
      expect(tourismAfter!.summary).not.toBe(tourismBefore!.summary);
    });
  });

  it('T3-10: serialize/restore mid-post_event_surge preserves curations, cohorts, and surge decay parity (A4+A6+A9+A10)', async () => {
    const world = createBlankWorld();
    disableRivals(world, [1]);
    world.paceYear = 12;
    const { roadY } = setupCityHub(world, 1, 40, 40, {
      era: 3,
      residents: 130,
      builtYear: 1,
      houses: 6,
    });
    seedCompletedLot(world, 1, 52, roadY - 2, 'museum', { era: 3, builtYear: 1 });
    seedCompletedLot(world, 1, 54, roadY + 1, 'stadium', { era: 3, builtYear: 1 });
    seedCompletedLot(world, 1, 56, roadY - 1, 'airdock', { era: 3, builtYear: 1 });
    world.createTransitLine({
      civId: 1,
      mode: 'bus',
      from: { x: 45, y: roadY },
      to: { x: 57, y: roadY },
      stops: [{ x: 54, y: roadY }],
      fleetSize: 2,
    });

    const arts = seedUncoveredArtifactsForTest(world, 1, 4, { x: 41, y: 42 });
    const pair = ensureMatchingThemePair(arts);
    expect(pair).not.toBeNull();
    if (pair) {
      slotArtifactViaApi(world, 1, pair[0].id, 52, roadY - 2);
      slotArtifactViaApi(world, 1, pair[1].id, 52, roadY - 2);
    }

    let midSurgeTicks = 0;
    for (let i = 0; i < 135; i++) {
      await stepTicks(world, 1, { yieldEvery: 0 });
      const tm = readTourism(world.getChosenCiv());
      const surge = tm?.activeEventSurges.find((s) => s.structure === 'stadium' && s.phase === 'post_event_surge');
      if (surge && surge.ticksRemaining >= 2) {
        midSurgeTicks = surge.ticksRemaining;
        break;
      }
    }
    expect(midSurgeTicks).toBeGreaterThanOrEqual(2);

    world.events = (world.events ?? []).filter((e) => !isTransientKind(e.kind));
    resetEventsRuntime(world);
    // Prevent an unseeded RNG-based macro cycle double-shift during the 18-tick egress decay window
    world.macroCycle.remainingTicks = Math.max(world.macroCycle.remainingTicks, midSurgeTicks + 5);
    const savedJson = world.serialize();
    const restored = WorldState.deserialize(savedJson);

    const origCivPre = world.getChosenCiv();
    const restCivPre = restored.getChosenCiv();
    expect(restCivPre.tourism?.curationSetCount).toBe(origCivPre.tourism?.curationSetCount);
    expect(restCivPre.demographics?.seniors).toBe(origCivPre.demographics?.seniors);
    expect(restCivPre.tourism?.activeEventSurges).toEqual(origCivPre.tourism?.activeEventSurges);
    expect(restored.tiles[roadY][54].eventSurgeLoad).toBe(world.tiles[roadY][54].eventSurgeLoad);

    let returnedIdle = false;
    for (let i = 0; i < midSurgeTicks + 3; i++) {
      await stepTicks(world, 1, { yieldEvery: 0 });
      await stepTicks(restored, 1, { yieldEvery: 0 });
      expect(restored.getChosenCiv().workforce).toEqual(world.getChosenCiv().workforce);
      expect(restored.getChosenCiv().demographics).toEqual(world.getChosenCiv().demographics);
      expect(restored.getChosenCiv().tourism).toEqual(world.getChosenCiv().tourism);
      if ((restored.getChosenCiv().tourism?.eventTransitRidershipBoost ?? 0) === 0) {
        returnedIdle = true;
        break;
      }
    }
    expect(returnedIdle).toBe(true);
    expect(restored.tiles[roadY][54].eventSurgeLoad ?? 0).toBe(0);
  }, 60_000);

  it('T3-11: smoggy industrial gateway triggers brain drain and damps nightlife revenue (A3+A7+A8)', async () => {
    const [cleanWorld, smogWorld] = createBlankWorldPair();
    for (const [idx, w] of [cleanWorld, smogWorld].entries()) {
      disableRivals(w, [1, 2]);
      const { roadY } = setupCityHub(w, 1, 40, 40, {
        era: 3,
        residents: 140,
        houses: 6,
        taxRate: idx === 0 ? 6 : 16,
      });
      const dist = w.createDistrict(1, 'Harborfront');
      w.setDistrictSpecialization(dist.id, 'tourism_leisure');
      for (let dy = 0; dy < 20; dy++) {
        for (let dx = 0; dx < 24; dx++) {
          const dt = w.tiles[40 + dy]?.[40 + dx];
          if (dt && dt.ownerCivId === 1) dt.districtId = dist.id;
        }
      }
      seedCompletedLot(w, 1, 52, roadY - 1, 'school', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 53, roadY - 1, 'workshop', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 54, roadY - 1, 'academy', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 55, roadY - 1, 'university', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 56, roadY - 2, 'museum', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 58, roadY - 1, 'tavern', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 59, roadY - 1, 'emporium', { era: 3, districtId: dist.id });
      seedCompletedLot(w, 1, 60, roadY - 1, 'airdock', { era: 3, districtId: dist.id });
      w.toggleOrdinance(1, 'night_markets');

      if (idx === 0) {
        seedCompletedLot(w, 1, 51, roadY - 1, 'police_station', { era: 3, districtId: dist.id });
        seedCompletedLot(w, 1, 51, roadY + 1, 'park', { era: 3, districtId: dist.id });
      } else {
        for (let fx = 45; fx <= 49; fx++) {
          seedCompletedLot(w, 1, fx, roadY - 3, 'factory', { era: 3, districtId: dist.id });
          seedCompletedLot(w, 1, fx, roadY + 2, 'factory', { era: 3, districtId: dist.id });
        }
        seedCompletedLot(w, 1, 58, roadY + 1, 'factory', { era: 3, districtId: dist.id });
        seedCompletedLot(w, 1, 59, roadY + 1, 'factory', { era: 3, districtId: dist.id });
      }

      const r2 = setupCityHub(w, 2, 110, 40, { era: 3, residents: 100, taxRate: 6 });
      seedCompletedLot(w, 2, 122, r2.roadY - 1, 'university', { era: 3 });
      seedCompletedLot(w, 2, 123, r2.roadY - 1, 'park', { era: 3 });
    }

    await stepTicks(cleanWorld, 5, { dayTime: 0.92, yieldEvery: 5 });
    await stepTicks(smogWorld, 5, { dayTime: 0.92, yieldEvery: 5 });

    const cCiv = cleanWorld.getChosenCiv();
    const sCiv = smogWorld.getChosenCiv();
    const { migration: cMig } = requireWave4R1(cCiv);
    const { migration: sMig } = requireWave4R1(sCiv);
    const { tourism: cTour } = requireWave4R2(cCiv);
    const { tourism: sTour } = requireWave4R2(sCiv);

    expect(sMig.drivers).toContain('smog');
    expect(sMig.brainDrainOut).toBeGreaterThan(cMig.brainDrainOut);
    expect(sTour.crimeNightlifeDamping).toBeLessThan(cTour.crimeNightlifeDamping);
    expect(sTour.totalTourismGold).toBeLessThan(cTour.totalTourismGold);
  });

  it('T3-12: paceYearTicks = 96 preserves R1 workforce pipeline, cohort aging, and population/residents sync (A1+A4+A10)', async () => {
    const prevPaceYearTicks = CALENDAR_DEFAULTS.paceYearTicks;
    try {
      CALENDAR_DEFAULTS.paceYearTicks = 96;
      const world = createBlankWorld();
      world.setPaceYearTicks(96);
      disableRivals(world, [1]);

      const { roadY } = setupCityHub(world, 1, 40, 40, {
        era: 3,
        residents: 60,
        builtYear: 1,
        houses: 4,
      });
      seedCompletedLot(world, 1, 52, roadY - 1, 'school', { era: 3 });
      seedCompletedLot(world, 1, 53, roadY - 1, 'workshop', { era: 3 });
      seedCompletedLot(world, 1, 54, roadY - 1, 'academy', { era: 3 });
      seedCompletedLot(world, 1, 55, roadY - 1, 'university', { era: 3 });

      evaluateCitySystems(world);
      const initialAge = readDemographics(world.getChosenCiv())!.avgCohortAgeYears;

      await stepTicks(world, 12, { yieldEvery: 6 });

      expect(world.paceYearTicks).toBe(96);
      expect(world.paceYear).toBe(1);
      expect(world.paceMonth).toBe(2);

      const civ = world.getChosenCiv();
      const rep = getCachedCitySystems(world, civ.id);
      const wf = readWorkforce(civ, rep)!;
      const dm = readDemographics(civ, rep)!;
      assertWorkforceInvariants(civ, rep);
      assertDemographicsInvariants(civ, rep);

      expect(wf.artisans).toBeGreaterThan(0);
      expect(wf.scholarsEngineers).toBeGreaterThan(0);
      expect(dm.avgCohortAgeYears).toBeGreaterThan(initialAge);
      expect(dm.pensionCostGold).toBeGreaterThan(0);
      expect(civ.population).toBe(Math.floor(civ.residents));
      expect(dm.youth + dm.workingAge + dm.seniors).toBe(civ.population);
    } finally {
      CALENDAR_DEFAULTS.paceYearTicks = prevPaceYearTicks;
    }
  });
});
