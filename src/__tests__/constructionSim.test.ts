import { describe, expect, it } from 'vitest';
import {
  builderProgressPerSecond,
  classifyConstructionTier,
  computeConstructionRate,
  getConstructionStage,
  initialConstructionProgress,
  isInstantConstructionStructure,
  isMegaConstructionSite,
} from '../sim/construction.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { processZonesForCiv } from '../sim/civAi.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { noteCivDemand } from '../sim/desirability.ts';
import { CALENDAR_DEFAULTS, DEFAULT_YEAR_LENGTH_TICKS } from '../sim/calendar.ts';
import { getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import type { StructureType, Tile } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function createCleanBuildWorld(seed = 4201): WorldState {
  const w = new WorldState('living_pantheon', seed);
  for (const c of w.civs) {
    c.autoBuild = false;
    if (c.id !== w.chosenCivId) c.isAlive = false;
  }
  w.units = [];
  w.weather = [];
  w.season = 'Summer';
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.wood = 600;
  civ.stone = 600;
  civ.gold = 2000;
  civ.food = 600;
  civ.health = 90;
  civ.taxRate = 7;
  for (let y = 20; y < 56; y++) {
    for (let x = 20; x < 56; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 80;
      t.fertility = 60;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.buildProgress = 0;
      t.onFire = 0;
      t.floodTimer = 0;
      t.plagueTimer = 0;
      t.blessedTimer = 0;
      t.pollution = 0;
      t.landValue = 55;
      t.waterPipe = false;
      t.roadConnected = false;
      t.watered = false;
      t.powered = false;
    }
  }
  // Anchor city infrastructure along y = 30
  const hall = w.tiles[30][25];
  hall.structure = 'town_hall';
  hall.buildProgress = 100;
  hall.hp = 500;
  hall.maxHp = 500;
  civ.capital = { x: 25, y: 30 };
  civ.cities = [{ x: 25, y: 30 }];

  const pwr = w.tiles[29][25];
  pwr.structure = 'power_plant';
  pwr.buildProgress = 100;
  pwr.hp = 200;
  pwr.maxHp = 200;

  const water = w.tiles[31][25];
  water.structure = 'aqueduct';
  water.buildProgress = 100;
  water.waterPipe = true;

  for (let x = 26; x <= 48; x++) {
    const r = w.tiles[30][x];
    r.structure = 'road';
    r.buildProgress = 100;
    r.waterPipe = true;
    r.roadConnected = true;
    r.watered = true;
    r.powered = true;
  }
  evaluateCitySystems(w);
  return w;
}

function seedBlueprint(
  w: WorldState,
  x: number,
  y: number,
  st: StructureType,
  opts: {
    w?: number;
    h?: number;
    progress?: number;
    level?: 1 | 2 | 3 | 4;
    zone?: Tile['zone'];
    zoneDensity?: 1 | 2 | 3;
    roadConnected?: boolean;
    powered?: boolean;
    watered?: boolean;
  } = {}
): Tile {
  const civ = w.getChosenCiv();
  const fw = opts.w ?? 1;
  const fh = opts.h ?? 1;
  const multi = fw * fh > 1;
  const prog = opts.progress ?? 10;
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const cell = w.tiles[y + dy][x + dx];
      cell.ownerCivId = civ.id;
      cell.structure = st;
      cell.buildProgress = prog;
      cell.level = opts.level ?? 1;
      cell.hp = 150;
      cell.maxHp = 150;
      cell.zone = opts.zone ?? getStructureZoneCategory(st);
      cell.zoneDensity = opts.zoneDensity ?? getStructureDensityTier(st);
      cell.multiTileOrigin = multi ? { x, y } : null;
      cell.multiTileSize = multi ? { w: fw, h: fh } : null;
      cell.roadConnected = opts.roadConnected ?? true;
      cell.powered = opts.powered ?? true;
      cell.watered = opts.watered ?? true;
    }
  }
  return w.tiles[y][x];
}

describe('Gradual Construction Simulation', () => {
  it('classifies small, medium, large, mega, and instant structures and stages accurately', () => {
    // Instant open-ground / corridor structures
    for (const st of ['road', 'bridge', 'rail_track', 'canal', 'wall', 'gate', 'park', 'campsite', 'theme_plaza'] as StructureType[]) {
      expect(isInstantConstructionStructure(st), st).toBe(true);
      expect(initialConstructionProgress('player_single', st, false), st).toBe(100);
      expect(initialConstructionProgress('player_multi', st, false), st).toBe(100);
    }

    // Small tier
    expect(classifyConstructionTier('house', 1, 1, 1, 1)).toBe('small');
    expect(classifyConstructionTier('market', 1, 1, 1, 1)).toBe('small');
    expect(classifyConstructionTier('farm', 1, 1, 1, 1)).toBe('small');

    // Medium tier
    expect(classifyConstructionTier('townhouse', 1, 1, 1, 2)).toBe('medium');
    expect(classifyConstructionTier('factory', 1, 1, 1, 2)).toBe('medium');
    expect(classifyConstructionTier('school', 1, 1, 1, 1)).toBe('medium');
    expect(classifyConstructionTier('power_plant', 1, 1, 1, 1)).toBe('medium');
    expect(classifyConstructionTier('apartment', 1, 1, 1, 2)).toBe('medium');

    // Large tier (skyscrapers, landmarks, high-density apartments, 3x3 complexes)
    expect(classifyConstructionTier('office_tower', 1, 1, 1, 3)).toBe('large');
    expect(classifyConstructionTier('apartment', 2, 2, 1, 3)).toBe('large');
    expect(classifyConstructionTier('stadium', 2, 2, 1, 1)).toBe('large');
    expect(classifyConstructionTier('solar_colossus', 4, 4, 1, 1)).toBe('large');

    // Mega sites
    expect(isMegaConstructionSite('stadium', 2, 2)).toBe(true);
    expect(isMegaConstructionSite('solar_colossus', 4, 4)).toBe(true);
    expect(isMegaConstructionSite('apartment', 3, 3)).toBe(true);
    expect(isMegaConstructionSite('house', 1, 1)).toBe(false);
    expect(isMegaConstructionSite('farm', 3, 3)).toBe(false);

    // Architectural stages progress monotonically
    expect(getConstructionStage(5, 'small').stage).toBe('excavation');
    expect(getConstructionStage(30, 'small').stage).toBe('framing');
    expect(getConstructionStage(60, 'small').stage).toBe('cladding');
    expect(getConstructionStage(90, 'small').stage).toBe('finishing');
    expect(getConstructionStage(10, 'large').stage).toBe('excavation');
    expect(getConstructionStage(30, 'large').stage).toBe('framing');
    expect(getConstructionStage(60, 'large').stage).toBe('cladding');
    expect(getConstructionStage(90, 'large').stage).toBe('finishing');
  });

  it('zoned R/C/I lots start under construction (< 100) on growth and rise gradually over multiple ticks', () => {
    const w = createCleanBuildWorld(4202);
    const civ = w.getChosenCiv();
    civ.population = 35;
    civ.residents = 35;

    const rLot = { x: 27, y: 29 };
    const cLot = { x: 29, y: 29 };
    const iLot = { x: 31, y: 29 };

    w.setZoneDensity(1);
    expect(w.applyToolToTiles('zone_res', [rLot]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('zone_com', [cLot]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('zone_ind', [iLot]).appliedCount).toBe(1);

    // Tick 1: processZonesForCiv spawns buildings at initial progress < 100 (not instant!)
    w.stepWorldTick();
    for (const lot of [rLot, cLot, iLot]) {
      const t = w.tiles[lot.y][lot.x];
      expect(t.structure).not.toBe('none');
      expect(t.buildProgress).toBeGreaterThan(0);
      expect(t.buildProgress).toBeLessThan(100);
    }

    const progAfterTick1 = w.tiles[rLot.y][rLot.x].buildProgress;
    w.stepWorldTick();
    const progAfterTick2 = w.tiles[rLot.y][rLot.x].buildProgress;
    expect(progAfterTick2).toBeGreaterThan(progAfterTick1);

    // Step until all 3 complete
    for (let i = 0; i < 12; i++) {
      w.stepWorldTick();
    }
    for (const lot of [rLot, cLot, iLot]) {
      expect(w.tiles[lot.y][lot.x].buildProgress).toBe(100);
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('zone density upgrades start under construction (< 100) and build up gradually', () => {
    const w = createCleanBuildWorld(4203);
    const civ = w.getChosenCiv();
    civ.population = 120;
    civ.residents = 120;

    // Seed a finished tier-1 cottage zoned for density 3 on a highly desirable serviced lot
    const lot = seedBlueprint(w, 28, 29, 'house', {
      progress: 100,
      zone: 'residential',
      zoneDensity: 3,
      roadConnected: true,
      powered: true,
      watered: true,
    });
    lot.landValue = 82;
    lot.builtYear = 0;
    // Add nearby parks, services & jobs so desirability supports tier 2/3 upgrade
    seedBlueprint(w, 27, 29, 'park', { progress: 100, zone: 'none' });
    seedBlueprint(w, 29, 29, 'park', { progress: 100, zone: 'none' });
    seedBlueprint(w, 30, 29, 'office_tower', { progress: 100, zone: 'commercial', zoneDensity: 3 });
    seedBlueprint(w, 31, 29, 'school', { progress: 100, zone: 'none' });
    seedBlueprint(w, 27, 31, 'hospital', { progress: 100, zone: 'none' });
    seedBlueprint(w, 28, 31, 'police_station', { progress: 100, zone: 'none' });
    seedBlueprint(w, 29, 31, 'fire_station', { progress: 100, zone: 'none' });
    evaluateCitySystems(w);

    processZonesForCiv(w, civ, { residential: 92, commercial: 65, industrial: 55 });

    // Lot should have redeveloped into a higher-density building starting at zone_upgrade progress (10), not 100!
    expect(lot.structure).not.toBe('house');
    expect(getStructureDensityTier(lot.structure)).toBeGreaterThanOrEqual(2);
    expect(lot.buildProgress).toBe(initialConstructionProgress('zone_upgrade', lot.structure, false));
    expect(lot.buildProgress).toBeLessThan(100);

    const beforeTick = lot.buildProgress;
    w.stepWorldTick();
    expect(lot.buildProgress).toBeGreaterThan(beforeTick);
    expect(lot.buildProgress).toBeLessThan(100);

    for (let i = 0; i < 25; i++) w.stepWorldTick();
    expect(lot.buildProgress).toBe(100);
  }, SIM_TEST_TIMEOUT_MS);

  it('player-placed buildings (including large multi-tile monuments) start < 100 in normal mode and 100 in sandbox', () => {
    const w = createCleanBuildWorld(4204);
    w.infiniteMana = false;
    w.faith = 500;
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.wood = 2000;
    civ.stone = 2000;
    civ.gold = 5000;

    // Single-tile player placement (normal mode)
    const houseRes = w.applyToolToTiles('civ_house', [{ x: 27, y: 29 }]);
    expect(houseRes.appliedCount).toBe(1);
    expect(w.tiles[29][27].buildProgress).toBe(12);

    // Multi-tile 2x2 stadium placement (normal mode) starts at 10 across all 4 cells
    const stadFootprint = w.computeDragTiles('civ_stadium', { x: 30, y: 28 }, { x: 30, y: 28 });
    expect(stadFootprint.length).toBe(4);
    expect(w.applyToolToTiles('civ_stadium', stadFootprint).appliedCount).toBe(1);
    for (const c of stadFootprint) {
      expect(w.tiles[c.y][c.x].structure).toBe('stadium');
      expect(w.tiles[c.y][c.x].buildProgress).toBe(10);
    }

    // Both advance on ticks and finish
    w.stepWorldTick();
    expect(w.tiles[29][27].buildProgress).toBeGreaterThan(12);
    expect(w.tiles[28][30].buildProgress).toBeGreaterThan(10);
    expect(w.tiles[28][30].buildProgress).toBeLessThan(100);
    for (let i = 0; i < 30; i++) w.stepWorldTick();
    expect(w.tiles[29][27].buildProgress).toBe(100);
    for (const c of stadFootprint) {
      expect(w.tiles[c.y][c.x].buildProgress).toBe(100);
    }

    // Sandbox mode (infiniteMana = true) stamps multi-tile monuments at 100 immediately
    w.infiniteMana = true;
    const operaFootprint = w.computeDragTiles('civ_opera', { x: 35, y: 28 }, { x: 35, y: 28 });
    expect(w.applyToolToTiles('civ_opera', operaFootprint).appliedCount).toBe(1);
    for (const c of operaFootprint) {
      expect(w.tiles[c.y][c.x].buildProgress).toBe(100);
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('small buildings complete significantly faster than medium, and medium faster than large skyscrapers', () => {
    const w = createCleanBuildWorld(4205);
    const civ = w.getChosenCiv();
    noteCivDemand(w, civ.id, { residential: 60, commercial: 60, industrial: 60 });

    const smallTile = seedBlueprint(w, 27, 29, 'house', { progress: 10, zone: 'residential', zoneDensity: 1 });
    const medTile = seedBlueprint(w, 29, 29, 'townhouse', { progress: 10, zone: 'residential', zoneDensity: 2 });
    const largeTile = seedBlueprint(w, 32, 28, 'apartment', {
      w: 2,
      h: 2,
      progress: 10,
      zone: 'residential',
      zoneDensity: 3,
    });

    const rSmall = computeConstructionRate(w, civ, smallTile, true);
    const rMed = computeConstructionRate(w, civ, medTile, true);
    const rLarge = computeConstructionRate(w, civ, largeTile, true);
    expect(rSmall.tier).toBe('small');
    expect(rMed.tier).toBe('medium');
    expect(rLarge.tier).toBe('large');
    expect(rSmall.gainPerTick).toBeGreaterThan(rMed.gainPerTick * 1.3);
    expect(rMed.gainPerTick).toBeGreaterThan(rLarge.gainPerTick * 1.3);

    let ticksSmall = 0;
    let ticksMed = 0;
    let ticksLarge = 0;
    for (let tick = 1; tick <= 40; tick++) {
      w.stepWorldTick();
      if (!ticksSmall && smallTile.buildProgress >= 100) ticksSmall = tick;
      if (!ticksMed && medTile.buildProgress >= 100) ticksMed = tick;
      if (!ticksLarge && largeTile.buildProgress >= 100) ticksLarge = tick;
      if (ticksSmall && ticksMed && ticksLarge) break;
    }

    expect(ticksSmall).toBeGreaterThan(1);
    expect(ticksMed).toBeGreaterThan(ticksSmall);
    expect(ticksLarge).toBeGreaterThan(ticksMed);
  });

  it('responds accurately to RCI demand, road/utility readiness, materials, economy, weather, hazards, and blessings', () => {
    const w = createCleanBuildWorld(4206);
    const civ = w.getChosenCiv();
    const t = seedBlueprint(w, 27, 29, 'townhouse', { progress: 20, zone: 'residential', zoneDensity: 2 });

    // 1. Demand: high vs collapsed
    noteCivDemand(w, civ.id, { residential: 95, commercial: 60, industrial: 60 });
    const highDemand = computeConstructionRate(w, civ, t, true);
    noteCivDemand(w, civ.id, { residential: 10, commercial: 60, industrial: 60 });
    const collapsedDemand = computeConstructionRate(w, civ, t, true);
    expect(highDemand.gainPerTick).toBeGreaterThan(collapsedDemand.gainPerTick * 2);
    expect(collapsedDemand.factors.some((f) => f.label === 'Collapsed Demand')).toBe(true);
    noteCivDemand(w, civ.id, { residential: 60, commercial: 60, industrial: 60 });

    // 2. Road connection vs disconnected
    const withRoad = computeConstructionRate(w, civ, t, true);
    t.roadConnected = false;
    t.roadWithin4 = false;
    const noRoad = computeConstructionRate(w, civ, t, false);
    expect(withRoad.gainPerTick).toBeGreaterThan(noRoad.gainPerTick * 1.5);
    expect(noRoad.factors.some((f) => f.label === 'No Road Access')).toBe(true);
    t.roadConnected = true;

    // 3. Power & water ready vs missing
    const utilsReady = computeConstructionRate(w, civ, t, true);
    t.powered = false;
    t.watered = false;
    const utilsMissing = computeConstructionRate(w, civ, t, true);
    expect(utilsReady.gainPerTick).toBeGreaterThan(utilsMissing.gainPerTick * 1.4);
    expect(utilsMissing.factors.some((f) => f.label === 'No Power')).toBe(true);
    expect(utilsMissing.factors.some((f) => f.label === 'No Water')).toBe(true);
    t.powered = true;
    t.watered = true;

    // 4. Material shortage vs ample
    w.infiniteMana = false;
    civ.wood = 200;
    civ.stone = 200;
    const ampleMats = computeConstructionRate(w, civ, t, true);
    civ.wood = 4;
    civ.stone = 4;
    const lowMats = computeConstructionRate(w, civ, t, true);
    expect(ampleMats.gainPerTick).toBeGreaterThan(lowMats.gainPerTick * 1.25);
    expect(lowMats.factors.some((f) => f.label === 'Material Shortage')).toBe(true);
    civ.wood = 200;
    civ.stone = 200;

    // 5. Economic boom vs crunch
    w.macroCycle = { ...w.macroCycle, current: 'tech_renaissance' };
    const boom = computeConstructionRate(w, civ, t, true);
    w.macroCycle = { ...w.macroCycle, current: 'credit_crunch' };
    const crunch = computeConstructionRate(w, civ, t, true);
    expect(boom.gainPerTick).toBeGreaterThan(crunch.gainPerTick * 1.3);
    w.macroCycle = { ...w.macroCycle, current: 'balanced_growth' };

    // 6. Storm / Winter slowdown
    w.season = 'Summer';
    w.weather = [];
    const clearSummer = computeConstructionRate(w, civ, t, true);
    w.season = 'Winter';
    const winterRate = computeConstructionRate(w, civ, t, true);
    expect(clearSummer.gainPerTick).toBeGreaterThan(winterRate.gainPerTick);
    w.season = 'Summer';
    w.weather = [{ id: 1, type: 'storm', x: t.x, y: t.y, vx: 0, vy: 0, radius: 6, duration: 10, maxDuration: 10 }];
    const stormRate = computeConstructionRate(w, civ, t, true);
    expect(clearSummer.gainPerTick).toBeGreaterThan(stormRate.gainPerTick * 1.2);
    w.weather = [];

    // 7. Divine blessing & deity aspect boost
    const baseline = computeConstructionRate(w, civ, t, true);
    t.blessedTimer = 10;
    civ.deityAspect = 'sun_architect';
    civ.deityPerkTier = 2;
    const blessedRate = computeConstructionRate(w, civ, t, true);
    expect(blessedRate.gainPerTick).toBeGreaterThan(baseline.gainPerTick * 1.3);
    t.blessedTimer = 0;
    civ.deityAspect = null;

    // 8. Active fire & flood halt construction completely
    t.onFire = 5;
    const fireRate = computeConstructionRate(w, civ, t, true);
    expect(fireRate.halted).toBe(true);
    expect(fireRate.gainPerTick).toBe(0);
    const progBeforeFireTick = t.buildProgress;
    w.stepWorldTick();
    expect(t.buildProgress).toBe(progBeforeFireTick);
    t.onFire = 0;

    t.floodTimer = 5;
    const floodRate = computeConstructionRate(w, civ, t, true);
    expect(floodRate.halted).toBe(true);
    expect(floodRate.gainPerTick).toBe(0);
    t.floodTimer = 0;
  });

  it('keeps multi-tile footprints synchronized and emits markTileDirty only on 10% bucket crossings or completion', () => {
    const w = createCleanBuildWorld(4207);
    const civ = w.getChosenCiv();

    // Seed a 3x3 mega wonder at 10% (slow enough that a single tick stays inside a 10% bucket!)
    const origin = seedBlueprint(w, 32, 27, 'solar_colossus', {
      w: 3,
      h: 3,
      progress: 10,
      zone: 'none',
      roadConnected: true,
      powered: true,
      watered: true,
    });
    // Ensure rate is around 4..6 pts/tick so Tick 1 stays in [10..19) (same bucket) and Tick 2 crosses into [20..29)
    const rate = computeConstructionRate(w, civ, origin, true);
    expect(rate.gainPerTick).toBeGreaterThan(1.5);
    expect(rate.gainPerTick).toBeLessThan(9.5);

    const dirtyLog: Array<{ x: number; y: number }> = [];
    const origMark = w.markTileDirty.bind(w);
    w.markTileDirty = (x: number, y: number): void => {
      dirtyLog.push({ x, y });
      origMark(x, y);
    };

    const footprintDirtyCount = (): number =>
      dirtyLog.filter((p) => p.x >= 32 && p.x <= 34 && p.y >= 27 && p.y <= 29).length;

    // Tick 1: stays inside bucket 1 (10 -> 10+gain < 20) -> zero redundant dirty marks on the 3x3 cells
    dirtyLog.length = 0;
    w.stepWorldTick();
    const prog1 = origin.buildProgress;
    expect(prog1).toBeGreaterThan(10);
    expect(prog1).toBeLessThan(20);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        expect(w.tiles[27 + dy][32 + dx].buildProgress).toBe(prog1);
      }
    }
    expect(footprintDirtyCount()).toBe(0);

    // Advance until bucket 2 (>= 20) is crossed -> all 9 cells marked dirty & synchronized
    let crossed = false;
    for (let step = 0; step < 5; step++) {
      dirtyLog.length = 0;
      const before = origin.buildProgress;
      w.stepWorldTick();
      const after = origin.buildProgress;
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          expect(w.tiles[27 + dy][32 + dx].buildProgress).toBe(after);
        }
      }
      if (((before / 10) | 0) !== ((after / 10) | 0)) {
        expect(footprintDirtyCount()).toBeGreaterThanOrEqual(9);
        crossed = true;
        break;
      }
    }
    expect(crossed).toBe(true);
  });

  it('realtime builder units scale speed by building tier and sync + dirty multi-tile siblings on 10% bucket crossings', () => {
    const w = createCleanBuildWorld(4208);
    const civ = w.getChosenCiv();

    const smallSite = seedBlueprint(w, 27, 29, 'house', { progress: 15 });
    const largeSite = seedBlueprint(w, 32, 27, 'stadium', { w: 2, h: 2, progress: 18 });

    // Tier scaling check
    const smallRate = builderProgressPerSecond(smallSite, false, 1);
    const largeRate = builderProgressPerSecond(largeSite, false, 1);
    expect(smallRate).toBeGreaterThan(largeRate * 2);

    const dirtySet = new Set<string>();
    const origMark = w.markTileDirty.bind(w);
    w.markTileDirty = (x: number, y: number): void => {
      dirtySet.add(`${x},${y}`);
      origMark(x, y);
    };

    // Place a working builder right next to smallSite and another right next to a non-primary corner of largeSite
    const builderBase = {
      role: 'builder' as const,
      civId: civ.id,
      state: 'work' as const,
      homeX: 25,
      homeY: 30,
      carryType: 'none' as const,
      carryAmount: 0,
      hp: 50,
      maxHp: 50,
      attack: 4,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    };
    w.spawnUnit({
      ...builderBase,
      x: 27.5,
      y: 29.5,
      tx: 27.5,
      ty: 29.5,
    });
    w.spawnUnit({
      ...builderBase,
      x: 33.5,
      y: 28.5,
      tx: 33.5,
      ty: 28.5,
    });

    const smallBefore = smallSite.buildProgress;
    const largeBefore = largeSite.buildProgress;
    stepUnitsRealtime(w, 0.5);

    const smallGain = smallSite.buildProgress - smallBefore;
    const largeGain = largeSite.buildProgress - largeBefore;
    expect(smallGain).toBeGreaterThan(largeGain * 2);

    // largeSite crossed from 18 -> >20 (bucket 1 -> 2), so all 4 stadium cells must be synced and marked dirty
    expect(largeSite.buildProgress).toBeGreaterThanOrEqual(20);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        expect(w.tiles[27 + dy][32 + dx].buildProgress).toBeCloseTo(largeSite.buildProgress, 6);
        expect(dirtySet.has(`${32 + dx},${27 + dy}`)).toBe(true);
      }
    }
  });

  it('is deterministic and invariant to paceYearTicks (12 vs 96)', () => {
    const prevYear = CALENDAR_DEFAULTS.yearLengthTicks;
    const prevPace = CALENDAR_DEFAULTS.paceYearTicks;
    try {
      CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;

      CALENDAR_DEFAULTS.paceYearTicks = 12;
      const w12 = createCleanBuildWorld(4209);
      const t12 = seedBlueprint(w12, 28, 29, 'apartment', { w: 2, h: 2, progress: 10, zoneDensity: 3 });
      noteCivDemand(w12, w12.chosenCivId, { residential: 74, commercial: 60, industrial: 55 });
      const rate12 = computeConstructionRate(w12, w12.getChosenCiv(), t12, true);
      for (let i = 0; i < 6; i++) w12.stepWorldTick();

      CALENDAR_DEFAULTS.paceYearTicks = 96;
      const w96 = createCleanBuildWorld(4209);
      const t96 = seedBlueprint(w96, 28, 29, 'apartment', { w: 2, h: 2, progress: 10, zoneDensity: 3 });
      noteCivDemand(w96, w96.chosenCivId, { residential: 74, commercial: 60, industrial: 55 });
      const rate96 = computeConstructionRate(w96, w96.getChosenCiv(), t96, true);
      for (let i = 0; i < 6; i++) w96.stepWorldTick();

      expect(rate96.gainPerTick).toBe(rate12.gainPerTick);
      expect(rate96.totalMult).toBe(rate12.totalMult);
      expect(t96.buildProgress).toBe(t12.buildProgress);
    } finally {
      CALENDAR_DEFAULTS.yearLengthTicks = prevYear;
      CALENDAR_DEFAULTS.paceYearTicks = prevPace;
    }
  });
});
