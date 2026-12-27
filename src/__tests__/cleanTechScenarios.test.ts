import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { BATTERY_YARD_MWH, invalidateGridStorageCache } from '../sim/cleanTech/storage.ts';
import { linkSkybridge } from '../sim/cleanTech/skybridge.ts';
import { HELIO_MW, OFFSHORE_MW, powerSourceCapacityMw } from '../sim/utilities/power.ts';
import { cleanTechInspectorRows } from '../ui/hud.ts';
import { gridStorageBarHtml } from '../ui/modals.ts';
import { collectSeaportComplexes } from '../sim/seaport.ts';
import {
  MEGAPORT_THROUGHPUT_TARGET,
  SCENARIO_DEFS,
  SCENARIO_ORDER,
  computeScenarioMetrics,
  evaluateScenarioProgress,
} from '../sim/scenarios.ts';
import { placeSeedStructure } from '../sim/scenarioSeeds.ts';
import type { CommuteStats, ScenarioId, StructureType, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

// The two clean-tech challenge scenarios: Zero-Car Canal Venice and the 100% Renewable Delta Megaport.
// The sim here is driven directly (tiles and civ fields set by hand) so the tests do not depend on how fast the
// other clean-tech systems grow a city; each test starts its own world because the tests change it.

const VENICE: ScenarioId = 'canal_venice_zero_car';
const DELTA: ScenarioId = 'delta_renewable_megaport';

function start(id: ScenarioId): WorldState {
  const w = cachedWorldFromKey('default', () => new WorldState());
  w.startScenario(id);
  return w;
}

function ownedTiles(w: WorldState, pred: (t: Tile) => boolean): Tile[] {
  const out: Tile[] = [];
  for (const row of w.tiles) for (const t of row) if (t.ownerCivId === w.chosenCivId && pred(t)) out.push(t);
  return out;
}

function metricsOf(w: WorldState) {
  return computeScenarioMetrics(w, w.activeScenario!, w.getChosenCiv());
}

function objective(w: WorldState, id: string) {
  const o = w.activeScenario!.objectives.find((x) => x.id === id);
  expect(o, `objective ${id}`).toBeTruthy();
  return o!;
}

function reevaluate(w: WorldState): void {
  evaluateScenarioProgress(w);
}

/** Every finished lot reports power (the sim sets this flag; these tests set it by hand). */
function setAllPowered(w: WorldState, on: boolean): void {
  for (const t of ownedTiles(w, (x) => x.zone !== 'none' && x.structure !== 'none' && x.structure !== 'road')) t.powered = on;
}

function isFreeLand(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'none' && t.elevation > 0 && !t.ruinKind);
}

/** Stands a finished structure on the nearest free land to (cx, cy), spiralling outward. */
function placeNear(w: WorldState, structure: StructureType, cx: number, cy: number, maxR = 24): Tile | null {
  const dims = getFixedMultiTileDims(structure, 0) ?? { w: 1, h: 1 };
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        let ok = true;
        for (let yy = 0; yy < dims.h && ok; yy++) for (let xx = 0; xx < dims.w && ok; xx++) ok = isFreeLand(w.tiles[y + yy]?.[x + xx]);
        if (ok && placeSeedStructure(w, w.chosenCivId, x, y, structure)) return w.tiles[y][x];
      }
    }
  }
  return null;
}

/** Turns free land into canal tiles until the town has `goal` of them. */
function digCanals(w: WorldState, goal: number): void {
  let have = metricsOf(w).canalTiles;
  for (const row of w.tiles) {
    for (const t of row) {
      if (have >= goal) return;
      if (isFreeLand(t)) {
        t.structure = 'canal';
        t.ownerCivId = w.chosenCivId;
        have++;
      }
    }
  }
}

/** Clears a one-tile building the way the tests need it gone (the metrics read `structure`). */
function removeBuilding(t: Tile): void {
  t.structure = 'none';
  t.zone = 'none';
  t.buildProgress = 0;
  t.powered = false;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}

function onlyCoalPlant(w: WorldState): Tile {
  const plants = ownedTiles(w, (t) => t.structure === 'power_plant');
  expect(plants.length).toBe(1);
  return plants[0];
}

function commuteStats(w: WorldState, trips: number, walkPct: number): CommuteStats {
  const base = w.getChosenCiv().commuteStats as CommuteStats;
  const split = { ...base.modeSplitPct };
  for (const k of Object.keys(split) as Array<keyof typeof split>) split[k] = 0;
  split.walk = walkPct;
  return { ...base, totalDailyTrips: trips, modeSplitPct: split };
}

/** Adds seaport pieces (quays, cranes, yards) on free land next to the starter quay so they link into one complex. */
function growPort(w: WorldState, pieces: StructureType[]): void {
  const quay = ownedTiles(w, (t) => t.structure === 'cargo_quay')[0];
  expect(quay).toBeTruthy();
  for (const st of pieces) {
    const placed = placeNear(w, st, quay.x, quay.y, 3);
    expect(placed, `room for ${st} beside the quay`).not.toBeNull();
  }
}

describe('clean-tech challenge scenarios: definitions', () => {
  it('lists both new scenarios with their preset, seed, time limit and gold', () => {
    expect(SCENARIO_ORDER).toContain(VENICE);
    expect(SCENARIO_ORDER).toContain(DELTA);
    expect(SCENARIO_DEFS[VENICE]).toMatchObject({
      preset: 'atoll_lagoon',
      seed: 4417,
      durationYears: 15,
      startingGoldBonus: 380,
    });
    expect(SCENARIO_DEFS[DELTA]).toMatchObject({
      preset: 'river_delta',
      seed: 5521,
      durationYears: 18,
      startingGoldBonus: 450,
      sustainYears: 2,
    });
    const keys = SCENARIO_ORDER.map((id) => `${SCENARIO_DEFS[id].preset}:${SCENARIO_DEFS[id].seed}`);
    expect(new Set(keys).size).toBe(SCENARIO_ORDER.length);
  });

  it('describes each goal in plain language', () => {
    for (const id of [VENICE, DELTA]) {
      const def = SCENARIO_DEFS[id];
      expect(def.summary.length).toBeGreaterThan(80);
      expect(def.summary).not.toMatch(/\b(undefined|null|NaN|tiles\[)/);
    }
  });
});

describe('Zero-Car Canal Venice', () => {
  it('starts as an old canal town with about a dozen warehouses and a Historic quarter', () => {
    const w = start(VENICE);
    const sc = w.activeScenario!;
    const m = metricsOf(w);
    const warehouses = ownedTiles(w, (t) => t.structure === 'warehouse');
    expect(warehouses.length).toBeGreaterThanOrEqual(10);
    expect(warehouses.length).toBeLessThanOrEqual(14);
    expect(sc.baseline!.warehouses).toBe(warehouses.length);
    expect(m.historicTiles).toBeGreaterThanOrEqual(20);
    expect(sc.baseline!.historic).toBeGreaterThanOrEqual(20);
    expect(m.canalTiles).toBeGreaterThan(0);
    expect(m.canalTiles).toBe(sc.baseline!.canals);
    expect(m.canalTiles).toBeLessThan(60);
    expect(w.getChosenCiv().population).toBeGreaterThan(0);
  });

  it('has goals the player still has to work for, and a bonus for converting warehouses', () => {
    const w = start(VENICE);
    const sc = w.activeScenario!;
    expect(sc.objectives.filter((o) => !o.bonus).length).toBeGreaterThanOrEqual(5);
    expect(sc.objectives.filter((o) => !o.bonus).every((o) => o.met)).toBe(false);
    expect(objective(w, 'canals').met).toBe(false);
    expect(objective(w, 'historic').met).toBe(true);
    const adapted = objective(w, 'adapted');
    expect(adapted.bonus).toBe(true);
    expect(adapted.met).toBe(false);
    expect(sc.completed).toBe(false);
    expect(sc.failed).toBe(false);
  });

  it('ignores the transit / walk / bike share until the town has at least 30 commuters', () => {
    const w = start(VENICE);
    const civ = w.getChosenCiv();
    civ.commuteStats = commuteStats(w, 29, 100);
    reevaluate(w);
    expect(objective(w, 'green').met).toBe(false);
    expect(metricsOf(w).commuteTrips).toBe(29);
    civ.commuteStats = commuteStats(w, 30, 100);
    reevaluate(w);
    expect(objective(w, 'green').met).toBe(true);
    // 30+ commuters but most still drive: the share goal bites.
    civ.commuteStats = commuteStats(w, 400, 60);
    reevaluate(w);
    expect(objective(w, 'green').met).toBe(false);
  });

  it('counts canal tiles, kept Historic tiles and converted warehouses as the player changes the town', () => {
    const w = start(VENICE);
    const sc = w.activeScenario!;
    expect(metricsOf(w).canalTiles).toBeLessThan(60);

    // Dig canals out to the goal.
    digCanals(w, 60);
    reevaluate(w);
    expect(metricsOf(w).canalTiles).toBe(60);
    expect(objective(w, 'canals').met).toBe(true);

    // Convert warehouses: only the primary tile of each converted building counts.
    const warehouses = ownedTiles(w, (t) => t.structure === 'warehouse');
    for (let i = 0; i < 3; i++) {
      warehouses[i].structure = 'loft_apartments';
      warehouses[i].adaptedFrom = 'warehouse';
    }
    reevaluate(w);
    expect(metricsOf(w).adaptedBuildings).toBe(3);
    expect(objective(w, 'adapted').met).toBe(false);
    warehouses[3].structure = 'craft_market';
    warehouses[3].adaptedFrom = 'warehouse';
    reevaluate(w);
    expect(metricsOf(w).adaptedBuildings).toBe(4);
    expect(objective(w, 'adapted').met).toBe(true);

    // The Historic goal counts only tiles inside the old town, and only while they stay flagged.
    const box = sc.baseline!;
    const inBox = ownedTiles(
      w,
      (t) => !!t.historic && Math.abs(t.x - box.oldTownX) <= box.oldTownHalf && Math.abs(t.y - box.oldTownY) <= box.oldTownHalf
    );
    expect(inBox.length).toBeGreaterThanOrEqual(20);
    for (let i = 0; i < inBox.length - 19; i++) inBox[i].historic = false; // leaves 19
    reevaluate(w);
    expect(metricsOf(w).historicTiles).toBe(19);
    expect(objective(w, 'historic').met).toBe(false);
  });

  it('is winnable: canals, Historic quarter, people, clean air and a car-free commute together win it', () => {
    const w = start(VENICE);
    const civ = w.getChosenCiv();
    const sc = w.activeScenario!;
    digCanals(w, 60);
    civ.population = 650;
    civ.commuteStats = commuteStats(w, 500, 93);
    for (const t of ownedTiles(w, () => true)) t.pollution = 0;
    reevaluate(w);
    expect(sc.objectives.filter((o) => !o.bonus && !o.met).map((o) => `${o.id} ${o.currentText}/${o.targetText}`)).toEqual([]);
    expect(sc.completed).toBe(true);
    expect(sc.failed).toBe(false);
    expect(sc.medal).toBeTruthy();
  });
});

describe('100% Renewable Delta Megaport', () => {
  it('starts on a coal plant with a seaport quay, in Age III', () => {
    const w = start(DELTA);
    const sc = w.activeScenario!;
    const m = metricsOf(w);
    expect(w.getChosenCiv().era).toBeGreaterThanOrEqual(3);
    expect(ownedTiles(w, (t) => t.structure === 'power_plant').length).toBe(1);
    expect(ownedTiles(w, (t) => t.structure === 'cargo_quay').length).toBeGreaterThanOrEqual(1);
    expect(m.fossilPlants).toBe(1);
    expect(sc.baseline!.fossilPlantsAtStart).toBe(1);
    expect(m.portTeu).toBeGreaterThan(0);
    expect(m.portTeu).toBeLessThan(MEGAPORT_THROUGHPUT_TARGET);
    expect(m.storageYards).toBe(0);
    expect(m.renewablePct).toBe(0);
  });

  it('has goals still to meet at the start, including the sustain period', () => {
    const w = start(DELTA);
    const sc = w.activeScenario!;
    expect(sc.objectives.filter((o) => !o.bonus).length).toBeGreaterThanOrEqual(5);
    expect(sc.objectives.filter((o) => !o.bonus).every((o) => o.met)).toBe(false);
    expect(objective(w, 'fossil').met).toBe(false);
    expect(objective(w, 'storage').met).toBe(false);
    expect(objective(w, 'port').met).toBe(false);
    expect(objective(w, 'offshore').bonus).toBe(true);
    expect(objective(w, 'heliostat').bonus).toBe(true);
    expect(sc.completed).toBe(false);
    expect(sc.failed).toBe(false);
  });

  it('fails the no-fossil goal while a coal plant stands, and passes it once the coal is gone and renewables carry the grid', () => {
    const w = start(DELTA);
    const home = w.activeScenario!.baseline!;
    // Renewables beside the coal plant: the grid is mixed, so the share is between 0 and 100 and the goal still fails.
    expect(placeNear(w, 'wind_turbine', home.townX, home.townY)).not.toBeNull();
    expect(placeNear(w, 'solar_farm', home.townX, home.townY)).not.toBeNull();
    reevaluate(w);
    const mixed = metricsOf(w);
    expect(mixed.fossilPlants).toBe(1);
    expect(mixed.renewablePct).toBeGreaterThan(0);
    expect(mixed.renewablePct).toBeLessThan(100);
    expect(objective(w, 'fossil').met).toBe(false);

    removeBuilding(onlyCoalPlant(w));
    setAllPowered(w, true);
    reevaluate(w);
    const clean = metricsOf(w);
    expect(clean.fossilPlants).toBe(0);
    expect(clean.renewablePct).toBe(100);
    expect(objective(w, 'fossil').met).toBe(true);
    expect(objective(w, 'power').met).toBe(true);
  });

  it('does not let the player win by tearing the coal plant down and leaving the town dark', () => {
    const w = start(DELTA);
    removeBuilding(onlyCoalPlant(w));
    setAllPowered(w, false);
    reevaluate(w);
    expect(objective(w, 'fossil').met).toBe(true);
    expect(objective(w, 'power').met).toBe(false);
    expect(w.activeScenario!.completed).toBe(false);
  });

  it('counts gas, nuclear and plasma plants as fossil, and counts only finished battery yards, offshore farms and heliostats', () => {
    const w = start(DELTA);
    const home = w.activeScenario!.baseline!;
    const before = metricsOf(w);
    expect(placeNear(w, 'gas_plant', home.townX, home.townY)).not.toBeNull();
    expect(placeNear(w, 'nuclear_plant', home.townX, home.townY)).not.toBeNull();
    expect(placeNear(w, 'plasma_gasifier', home.townX, home.townY)).not.toBeNull();
    expect(metricsOf(w).fossilPlants).toBe(before.fossilPlants + 3);

    const bat = placeNear(w, 'battery_park', home.townX, home.townY)!;
    const off = placeNear(w, 'offshore_wind', home.townX, home.townY)!;
    const heli = placeNear(w, 'heliostat_tower', home.townX, home.townY)!;
    expect(bat && off && heli).toBeTruthy();
    let m = metricsOf(w);
    expect(m.storageYards).toBe(1);
    expect(m.offshoreWind).toBe(1);
    expect(m.heliostats).toBe(1);
    // A footprint is one building, however many tiles it covers (3x2, 2x2, 4x4).
    // An unfinished one does not count yet.
    bat.buildProgress = 40;
    off.buildProgress = 40;
    heli.buildProgress = 40;
    m = metricsOf(w);
    expect(m.storageYards).toBe(0);
    expect(m.offshoreWind).toBe(0);
    expect(m.heliostats).toBe(0);
  });

  it('measures port throughput from the operating seaport pieces and needs a real container terminal', () => {
    const w = start(DELTA);
    const wharf = metricsOf(w).portTeu;
    expect(wharf).toBeGreaterThan(0);
    growPort(w, ['cargo_quay', 'gantry_crane', 'gantry_crane', 'container_yard']);
    const complexes = collectSeaportComplexes(w.tiles, w.chosenCivId);
    expect(complexes.length).toBe(1);
    expect(complexes[0].tier).toBeGreaterThanOrEqual(2);
    const grown = metricsOf(w).portTeu;
    expect(grown).toBeGreaterThan(wharf);
    expect(grown).toBeGreaterThanOrEqual(MEGAPORT_THROUGHPUT_TARGET);
    // Pieces that lose power stop counting.
    for (const t of ownedTiles(w, (x) => x.structure === 'gantry_crane' || x.structure === 'container_yard')) t.powered = false;
    expect(metricsOf(w).portTeu).toBeLessThan(MEGAPORT_THROUGHPUT_TARGET);
  });

  it('is winnable: clean grid, battery yards, a big port and 1,500 people, held for 2 years, with bonus medals', () => {
    const w = start(DELTA);
    const civ = w.getChosenCiv();
    const sc = w.activeScenario!;
    const home = sc.baseline!;
    growPort(w, ['cargo_quay', 'gantry_crane', 'gantry_crane', 'container_yard']);
    removeBuilding(onlyCoalPlant(w));
    for (const st of ['wind_turbine', 'wind_turbine', 'solar_farm'] as StructureType[]) placeNear(w, st, home.townX, home.townY);
    placeNear(w, 'battery_park', home.townX, home.townY);
    placeNear(w, 'battery_park', home.townX, home.townY);
    placeNear(w, 'offshore_wind', home.townX, home.townY);
    placeNear(w, 'offshore_wind', home.townX, home.townY);
    placeNear(w, 'heliostat_tower', home.townX, home.townY);
    civ.population = 1600;
    setAllPowered(w, true);

    reevaluate(w);
    for (const o of sc.objectives) expect(o.met, o.id).toBe(true);
    // Every required goal is met, but the win needs them held for 2 pace years.
    expect(sc.completed).toBe(false);
    expect(sc.sustainSinceTick).toBe(w.totalTicks);
    w.totalTicks += w.paceYearTicks;
    reevaluate(w);
    expect(sc.completed).toBe(false);
    w.totalTicks += w.paceYearTicks;
    reevaluate(w);
    expect(sc.completed).toBe(true);
    expect(sc.failed).toBe(false);
    expect(sc.medal).toBe('gold');
  });

  it('restarts the hold when a fossil plant is built during the sustain period', () => {
    const w = start(DELTA);
    const civ = w.getChosenCiv();
    const sc = w.activeScenario!;
    const home = sc.baseline!;
    growPort(w, ['cargo_quay', 'gantry_crane', 'gantry_crane', 'container_yard']);
    removeBuilding(onlyCoalPlant(w));
    for (const st of ['wind_turbine', 'wind_turbine', 'solar_farm', 'battery_park', 'battery_park'] as StructureType[]) {
      placeNear(w, st, home.townX, home.townY);
    }
    civ.population = 1600;
    setAllPowered(w, true);
    reevaluate(w);
    expect(sc.sustainSinceTick).toBe(w.totalTicks);

    w.totalTicks += w.paceYearTicks;
    const gas = placeNear(w, 'gas_plant', home.townX, home.townY)!;
    reevaluate(w);
    expect(sc.sustainSinceTick).toBeUndefined();
    removeBuilding(gas);
    reevaluate(w);
    expect(sc.sustainSinceTick).toBe(w.totalTicks);
    w.totalTicks += w.paceYearTicks;
    reevaluate(w);
    expect(sc.completed).toBe(false); // only one year held since the restart
    w.totalTicks += w.paceYearTicks;
    reevaluate(w);
    expect(sc.completed).toBe(true);
  });
});

describe('clean-tech challenge scenarios: saving and running', () => {
  it('keeps the scenario, its baseline and the clean-tech counts through a save and load', () => {
    for (const id of [VENICE, DELTA]) {
      const w = start(id);
      const sc = w.activeScenario!;
      if (id === VENICE) {
        const wh = ownedTiles(w, (t) => t.structure === 'warehouse')[0];
        wh.structure = 'loft_apartments';
        wh.adaptedFrom = 'warehouse';
      } else {
        const home = sc.baseline!;
        placeNear(w, 'battery_park', home.townX, home.townY);
        placeNear(w, 'offshore_wind', home.townX, home.townY);
      }
      reevaluate(w);
      const before = metricsOf(w);

      const back = WorldState.deserialize(w.serialize());
      expect(back.activeScenario?.id).toBe(id);
      expect(back.activeScenario?.baseline).toEqual(sc.baseline);
      expect(back.activeScenario?.deadlineYear).toBe(sc.deadlineYear);
      const after = computeScenarioMetrics(back, back.activeScenario!, back.getChosenCiv());
      expect(after.canalTiles).toBe(before.canalTiles);
      expect(after.adaptedBuildings).toBe(before.adaptedBuildings);
      expect(after.fossilPlants).toBe(before.fossilPlants);
      expect(after.storageYards).toBe(before.storageYards);
      expect(after.offshoreWind).toBe(before.offshoreWind);
      expect(after.historicTiles).toBe(before.historicTiles);
      expect(after.portTeu).toBe(before.portTeu);
    }
  });

  it('keeps the sustain progress through a save and load', () => {
    const w = start(DELTA);
    const sc = w.activeScenario!;
    sc.sustainSinceTick = 7;
    sc.sustainSinceYear = 3;
    const back = WorldState.deserialize(w.serialize());
    expect(back.activeScenario?.sustainSinceTick).toBe(7);
    expect(back.activeScenario?.sustainSinceYear).toBe(3);
  });

  it.each([VENICE, DELTA])('%s runs a few ticks without being won or lost', (id) => {
    const w = start(id);
    for (let i = 0; i < 4; i++) w.stepWorldTick();
    const sc = w.activeScenario!;
    expect(sc.id).toBe(id);
    expect(sc.completed).toBe(false);
    expect(sc.failed).toBe(false);
    expect(sc.objectives.length).toBeGreaterThanOrEqual(5);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Plain-language text: tile inspector lines and the city power panel's battery bar.

/** A clean patch of owned grass (x 12..40, y 12..40) in a fresh world, so the inspector tests do not depend on a map. */
function arena(): WorldState {
  const w = cachedWorldFromKey('default', () => new WorldState());
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 5000;
  w.totalTicks = 1000;
  for (let y = 12; y <= 40; y++) {
    for (let x = 12; x <= 40; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.powered = true;
      t.skybridgeTo = undefined;
      t.adaptedFrom = undefined;
    }
  }
  return w;
}

function rowsAt(w: WorldState, x: number, y: number) {
  return cleanTechInspectorRows(w, w.tiles[y][x]);
}

function textAt(w: WorldState, x: number, y: number): string {
  return rowsAt(w, x, y)
    .map((r) => `${r.label}: ${r.value}`)
    .join('\n');
}

describe('clean-tech text: tile inspector', () => {
  it('says nothing for an ordinary tile', () => {
    const w = arena();
    expect(rowsAt(w, 20, 20)).toEqual([]);
    placeSeedStructure(w, w.chosenCivId, 22, 20, 'house');
    expect(rowsAt(w, 22, 20)).toEqual([]);
  });

  it('names the building a lot was converted from', () => {
    const w = arena();
    placeSeedStructure(w, w.chosenCivId, 20, 20, 'loft_apartments');
    w.tiles[20][20].adaptedFrom = 'warehouse';
    const rows = rowsAt(w, 20, 20);
    expect(rows.map((r) => r.value)).toContain(`Converted from ${STRUCTURE_DEFS.warehouse.label}`);
  });

  it('shows what the grid has stored at a battery park, and whether it is charging', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    placeSeedStructure(w, civ.id, 20, 20, 'battery_park');
    placeSeedStructure(w, civ.id, 24, 20, 'battery_park');
    invalidateGridStorageCache(w);
    civ.gridStorageMwh = 420;
    civ.gridStorageTick = undefined;
    expect(rowsAt(w, 20, 20).map((r) => r.value)).toContain(
      `Stored 420 / ${(2 * BATTERY_YARD_MWH).toLocaleString('en-US')} MWh`
    );
    // Any tile of the 3x2 yard reads the same.
    expect(textAt(w, 22, 21)).toContain('Stored 420 /');

    civ.gridStorageTick = w.totalTicks;
    civ.gridStorageBaseMwh = 380;
    expect(textAt(w, 20, 20)).toContain('Stored 420 / 1,200 MWh · charging');
    civ.gridStorageBaseMwh = 460;
    expect(textAt(w, 20, 20)).toContain('· discharging');
  });

  it('tells the player an unfinished battery park does not store power yet', () => {
    const w = arena();
    placeSeedStructure(w, w.chosenCivId, 20, 20, 'battery_park');
    w.tiles[20][20].buildProgress = 30;
    invalidateGridStorageCache(w);
    expect(textAt(w, 20, 20)).toMatch(/finished/);
    expect(textAt(w, 20, 20)).not.toMatch(/Stored/);
  });

  it('shows offshore wind output now, with the season that changes it', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    placeSeedStructure(w, civ.id, 20, 20, 'offshore_wind');
    w.season = 'Winter';
    const mw = Math.round(powerSourceCapacityMw(w, civ, w.tiles[20][20]));
    expect(textAt(w, 21, 21)).toContain(`${mw} MW now of ${OFFSHORE_MW} MW rated`);
    expect(textAt(w, 20, 20)).toContain('winter storms feed it (+15%)');
    w.season = 'Summer';
    expect(textAt(w, 20, 20)).toContain('calm summer air trims it (-10%)');
    w.season = 'Spring';
    expect(textAt(w, 20, 20)).toContain('steady sea wind');
  });

  it('shows heliostat output with the climate and the time of day', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    placeSeedStructure(w, civ.id, 20, 20, 'heliostat_tower');
    w.season = 'Spring';
    w.dayTime = 0.5;
    w.climate = 'arid';
    let text = textAt(w, 20, 20);
    expect(text).toContain(`${Math.round(powerSourceCapacityMw(w, civ, w.tiles[20][20])).toLocaleString('en-US')} MW now of ${HELIO_MW.toLocaleString('en-US')} MW in full sun`);
    expect(text).toContain('a sunny climate (+25%)');
    expect(text).toContain('full daylight');
    w.climate = 'nordic';
    text = textAt(w, 20, 20);
    expect(text).toContain('a cloudy climate (-45%)');
    w.dayTime = 0.95;
    expect(textAt(w, 20, 20)).toContain('molten salt keeps 55% running overnight');
    w.dayTime = 0.5;
    w.season = 'Winter';
    expect(textAt(w, 20, 20)).toContain('short winter days (-30%)');
  });

  it('shows what an eco-arcology gives the city, and why it is idle when it is dark', () => {
    const w = arena();
    placeSeedStructure(w, w.chosenCivId, 20, 20, 'eco_arcology');
    expect(textAt(w, 22, 22)).toMatch(/Homes 1,200 people · 300 jobs · 40 food · 40 MW of power/);
    w.tiles[20][20].powered = false;
    expect(textAt(w, 20, 20)).toMatch(/Not running/);
    expect(textAt(w, 20, 20)).not.toMatch(/Homes/);
  });

  it('shows both ends of a skybridge where it goes', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    for (const [x, y] of [[20, 20], [24, 20]] as const) {
      const t = w.tiles[y][x];
      t.structure = 'office_tower';
      t.structureEra = 3;
      t.level = 3;
      t.zoneDensity = 3;
      t.zone = 'commercial';
    }
    for (let x = 21; x <= 23; x++) {
      const r = w.tiles[20][x];
      r.structure = 'road';
      r.roadStyle = 'avenue_4lane';
    }
    expect(linkSkybridge(w, civ, { x: 20, y: 20 }, { x: 24, y: 20 })).toBe(true);
    expect(textAt(w, 20, 20)).toContain(`Glass walkway to ${STRUCTURE_DEFS.office_tower.label} at (24, 20), 3 tiles across`);
    expect(textAt(w, 24, 20)).toContain(`Glass walkway to ${STRUCTURE_DEFS.office_tower.label} at (20, 20), 3 tiles across`);
  });
});

describe('clean-tech text: city power panel', () => {
  it('shows a battery bar only when the city has a finished battery park', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.gridStorageMwh = 420;
    invalidateGridStorageCache(w);
    expect(gridStorageBarHtml(w, civ)).toBe('');
    placeSeedStructure(w, civ.id, 20, 20, 'battery_park');
    placeSeedStructure(w, civ.id, 24, 20, 'battery_park');
    invalidateGridStorageCache(w);
    civ.gridStorageTick = undefined;
    const html = gridStorageBarHtml(w, civ);
    expect(html).toContain('Stored 420 / 1,200 MWh');
    expect(html).toContain('max="1200"');
    expect(html).toContain('value="420"');
    expect(html).toContain('2 battery parks');
    expect(html).toContain('Holding steady');
  });

  it('never shows more stored than the yards can hold', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    placeSeedStructure(w, civ.id, 20, 20, 'battery_park');
    invalidateGridStorageCache(w);
    civ.gridStorageMwh = 99999;
    expect(gridStorageBarHtml(w, civ)).toContain(`Stored ${BATTERY_YARD_MWH} / ${BATTERY_YARD_MWH} MWh`);
    expect(gridStorageBarHtml(w, civ)).toContain('1 battery park ·');
  });
});
