/**
 * Clean-tech megaprojects, agent A1 (docs/plans/2026-12-19-clean-tech-megaprojects.md Task A1): offshore wind farms,
 * heliostat solar towers and grid battery parks. Placement rules (canPlaceCleanTech and the engine's water branch),
 * the output of the two new power sources, and the grid storage step (charge, discharge, round-trip loss, idempotent
 * within a tick, saved with the civ).
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { canPlaceCleanTech } from '../sim/cleanTech/rules.ts';
import {
  BATTERY_EFFICIENCY,
  BATTERY_MAX_MW,
  BATTERY_YARD_MWH,
  invalidateGridStorageCache,
  stepGridStorage,
  storageCapacityMwh,
} from '../sim/cleanTech/storage.ts';
import {
  HELIO_CLIMATE_MULT,
  HELIO_GLARE_LAND_VALUE,
  HELIO_GLARE_RADIUS,
  HELIO_MW,
  HELIO_NIGHT_FRAC,
  HELIO_WINTER_MULT,
  OFFSHORE_GUST_DAMP,
  OFFSHORE_MW,
  OFFSHORE_STORM_DAMAGE_FRAC,
  OFFSHORE_SUMMER_MULT,
  OFFSHORE_WINTER_MULT,
  SOLAR_NIGHT_STORAGE_FRAC,
  WIND_NOISE,
  offshoreGust,
  powerSourceCapacityMw,
  tickPowerSources,
} from '../sim/utilities/power.ts';
import type { Civilization, StructureType, Tile, ToolId, WorldClimate } from '../types.ts';

const OPEN_WATER = 'Offshore turbines must sit fully in open water.';
const NEEDS_GRID = 'Connect this to the grid: build a substation within 8 tiles of the shore.';

/**
 * A flat, owned 30x30 land arena at (30..59, 30..59) in Age III, AI auto-build off, with an open-water bay carved
 * into it at x 40..49, y 30..39 (terrain water, elevation 0, nobody's territory).
 */
function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.waterPipe = false;
    }
  }
  for (let y = 30; y < 40; y++) {
    for (let x = 40; x < 50; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'water';
      t.elevation = 0;
      t.ownerCivId = null;
    }
  }
  return w;
}

const TOOL: Partial<Record<StructureType, ToolId>> = {
  offshore_wind: 'civ_offshore_wind',
  heliostat_tower: 'civ_heliostat_tower',
  battery_park: 'civ_battery_park',
  solar_farm: 'civ_solar_farm',
  substation: 'civ_substation',
};

/** Builds `st` with the player's tool and finishes construction on every tile of its footprint. */
function place(w: WorldState, st: StructureType, x: number, y: number): Tile {
  const res = w.applyToolToTiles(TOOL[st]!, [{ x, y }]);
  expect(res.appliedCount, `${st}: ${res.reason ?? 'placed'}`).toBe(1);
  const t = w.tiles[y][x];
  for (let yy = y; yy < y + 4; yy++) {
    for (let xx = x; xx < x + 4; xx++) {
      if (w.tiles[yy][xx].structure === st) w.tiles[yy][xx].buildProgress = 100;
    }
  }
  return t;
}

/** A finished substation of the chosen civ written straight onto a tile (the rule only reads structure and owner). */
function substationAt(w: WorldState, x: number, y: number, ownerCivId = w.chosenCivId): void {
  const t = w.tiles[y][x];
  t.structure = 'substation';
  t.ownerCivId = ownerCivId;
  t.buildProgress = 100;
}

function step(w: WorldState, civ: Civilization, supply: number, demand: number): { servedMw: number; storedMwh: number } {
  w.totalTicks += 1;
  return stepGridStorage(w, civ, supply, demand);
}

describe('grid battery storage', () => {
  it('battery charges from surplus and discharges at night', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    const sun = place(w, 'solar_farm', 40, 50);
    expect(storageCapacityMwh(w, civ)).toBe(BATTERY_YARD_MWH);
    w.season = 'Spring';
    civ.gridStorageMwh = 0; // the city passes that built the plants already banked some sun: start the night test empty

    // Noon: 900 MW of solar against a steady 600 MW demand leaves 300 MW to bank each tick.
    w.dayTime = 0.4;
    const noon = powerSourceCapacityMw(w, civ, sun);
    expect(noon).toBeCloseTo(900, 1);
    let stored = 0;
    let totalIn = 0;
    for (let i = 0; i < 2; i++) {
      const before = civ.gridStorageMwh ?? 0;
      const r = step(w, civ, noon, 600);
      expect(r.servedMw).toBe(0);
      expect(r.storedMwh).toBeGreaterThan(before);
      expect(civ.gridStorageMwh).toBe(r.storedMwh);
      totalIn += r.storedMwh - before;
      stored = r.storedMwh;
    }
    expect(stored).toBeCloseTo(BATTERY_YARD_MWH, 5); // 2 x 300 MWh: full

    // Midnight: solar falls to its 35% floor (315 MW) and demand holds, so the battery covers the 285 MW gap.
    w.dayTime = 0.0;
    const night = powerSourceCapacityMw(w, civ, sun);
    expect(night).toBeCloseTo(900 * SOLAR_NIGHT_STORAGE_FRAC, 1);
    let totalOut = 0;
    let served: number[] = [];
    for (let i = 0; i < 4; i++) {
      const before = civ.gridStorageMwh ?? 0;
      const r = step(w, civ, night, 600);
      expect(r.servedMw).toBeGreaterThanOrEqual(0);
      expect(r.servedMw).toBeLessThanOrEqual(BATTERY_MAX_MW);
      expect(r.servedMw).toBeLessThanOrEqual(600 - night + 1e-6); // never more than the gap
      expect(r.servedMw).toBeLessThanOrEqual(before * BATTERY_EFFICIENCY + 1e-6); // never more than the stored energy gives
      expect(r.storedMwh).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(r.storedMwh)).toBe(true);
      totalOut += r.servedMw;
      served.push(r.servedMw);
    }
    expect(served[0]).toBeCloseTo(600 - night, 5); // the whole gap, while there is charge
    expect(civ.gridStorageMwh).toBe(0); // and the yard ends the night empty
    expect(served[served.length - 1]).toBe(0);
    // No free energy: what came out is at most what went in, less the round-trip loss.
    expect(totalOut).toBeLessThanOrEqual(totalIn * BATTERY_EFFICIENCY + 1e-6);
    expect(totalOut).toBeGreaterThan(0);
  });

  it('caps one yard at 300 MW however big the gap is', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    civ.gridStorageMwh = BATTERY_YARD_MWH;
    const r = step(w, civ, 0, 5000);
    expect(r.servedMw).toBe(BATTERY_MAX_MW);
    // The same cap limits how fast it charges.
    civ.gridStorageMwh = 0;
    const c = step(w, civ, 5000, 0);
    expect(c.storedMwh).toBe(BATTERY_MAX_MW);
  });

  it('two yards hold 1,200 MWh and move 600 MW; an unfinished yard counts for nothing', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    const second = place(w, 'battery_park', 52, 54);
    expect(storageCapacityMwh(w, civ)).toBe(2 * BATTERY_YARD_MWH);
    for (let yy = 54; yy < 56; yy++) for (let xx = 52; xx < 55; xx++) w.tiles[yy][xx].buildProgress = 30;
    expect(second.buildProgress).toBe(30);
    expect(storageCapacityMwh(w, civ)).toBe(BATTERY_YARD_MWH);
    for (let yy = 54; yy < 56; yy++) for (let xx = 52; xx < 55; xx++) w.tiles[yy][xx].buildProgress = 100;
    civ.gridStorageMwh = 2 * BATTERY_YARD_MWH;
    expect(step(w, civ, 0, 5000).servedMw).toBe(2 * BATTERY_MAX_MW);
  });

  it('battery with zero yards stays at zero', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    expect(storageCapacityMwh(w, civ)).toBe(0);
    expect(step(w, civ, 500, 100)).toEqual({ servedMw: 0, storedMwh: 0 });
    expect(civ.gridStorageMwh ?? 0).toBe(0);
    // A leftover charge (every yard was bulldozed) is dropped, not served.
    civ.gridStorageMwh = 400;
    const r = step(w, civ, 0, 300);
    expect(r).toEqual({ servedMw: 0, storedMwh: 0 });
    expect(civ.gridStorageMwh).toBe(0);
    // Bulldozing the only yard after it was charged does the same.
    place(w, 'battery_park', 52, 50);
    civ.gridStorageMwh = 300;
    expect(w.applyToolToTiles('smite_clear', [{ x: 52, y: 50 }]).appliedCount).toBeGreaterThan(0);
    expect(storageCapacityMwh(w, civ)).toBe(0);
    expect(step(w, civ, 0, 300)).toEqual({ servedMw: 0, storedMwh: 0 });
  });

  it('full battery refuses extra charge', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    civ.gridStorageMwh = BATTERY_YARD_MWH;
    const r = step(w, civ, 5000, 100);
    expect(r.storedMwh).toBe(BATTERY_YARD_MWH);
    expect(r.servedMw).toBe(0);
    // A near-full yard only takes what still fits.
    civ.gridStorageMwh = BATTERY_YARD_MWH - 40;
    expect(step(w, civ, 5000, 100).storedMwh).toBe(BATTERY_YARD_MWH);
    // Stored energy above the new capacity (a yard was lost) is trimmed to it.
    civ.gridStorageMwh = 5 * BATTERY_YARD_MWH;
    expect(step(w, civ, 100, 100).storedMwh).toBe(BATTERY_YARD_MWH);
  });

  it('stepGridStorage called twice in the same tick does not charge twice', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    place(w, 'battery_park', 52, 54);
    w.totalTicks = 40;
    const first = stepGridStorage(w, civ, 300, 100); // +200 MWh
    const second = stepGridStorage(w, civ, 300, 100);
    expect(first.storedMwh).toBe(200);
    expect(second.storedMwh).toBe(200);
    expect(civ.gridStorageMwh).toBe(200);
    // A later pass in the same tick with different inputs redoes the step from the tick's start: 0 + 50, not 200 + 50.
    expect(stepGridStorage(w, civ, 150, 100).storedMwh).toBe(50);
    expect(civ.gridStorageMwh).toBe(50);
    // The next tick carries on from where the last one settled.
    w.totalTicks = 41;
    expect(stepGridStorage(w, civ, 300, 100).storedMwh).toBe(250);
    // Discharging is idempotent too: the same deficit twice drains once.
    w.totalTicks = 42;
    const d1 = stepGridStorage(w, civ, 0, 100);
    const stored1 = civ.gridStorageMwh!;
    const d2 = stepGridStorage(w, civ, 0, 100);
    expect(d2).toEqual(d1);
    expect(civ.gridStorageMwh).toBe(stored1);
    expect(stored1).toBeCloseTo(250 - 100 / BATTERY_EFFICIENCY, 6);
  });

  it('is idempotent through the city pass: evaluating twice in one tick banks one tick of surplus', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    place(w, 'solar_farm', 40, 50);
    w.season = 'Spring';
    w.dayTime = 0.4;
    civ.gridStorageMwh = 0;
    w.totalTicks = 20;
    evaluateCitySystems(w);
    const once = civ.gridStorageMwh ?? 0;
    expect(once).toBeGreaterThan(0);
    expect(once).toBeLessThanOrEqual(BATTERY_MAX_MW); // one tick, one yard
    evaluateCitySystems(w);
    evaluateCitySystems(w);
    expect(civ.gridStorageMwh).toBe(once);
    expect(civ.gridStorageTick).toBe(20);
    w.totalTicks = 21;
    evaluateCitySystems(w);
    expect(civ.gridStorageMwh!).toBeGreaterThan(once);
  });

  it('keeps the same-tick guard through a save and a load', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    w.totalTicks = 60;
    stepGridStorage(w, civ, 300, 100);
    expect(civ.gridStorageMwh).toBe(200);
    expect(civ.gridStorageTick).toBe(60);
    expect(civ.gridStorageBaseMwh).toBe(0);
    const loaded = WorldState.deserialize(w.serialize());
    const civ2 = loaded.getChosenCiv();
    expect(civ2.gridStorageTick).toBe(60);
    expect(civ2.gridStorageBaseMwh).toBe(0);
    // Same tick after loading: still redoes from the saved base, never stacks on the saved total.
    invalidateGridStorageCache(loaded);
    expect(stepGridStorage(loaded, civ2, 300, 100).storedMwh).toBe(200);
    loaded.totalTicks = 61;
    expect(stepGridStorage(loaded, civ2, 300, 100).storedMwh).toBe(400);
  });

  it('a saved charge survives a load while the yard stands, and is dropped when no yard is left', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    w.totalTicks += 1; // a charge written after the tick's own step is a new tick's start, not that step's redo
    civ.gridStorageMwh = 321;
    // The load runs one city pass (the first of a new tick), which may spend a little of it on a small shortfall.
    const kept = WorldState.deserialize(w.serialize()).getChosenCiv().gridStorageMwh!;
    expect(kept).toBeGreaterThan(321 - BATTERY_MAX_MW / BATTERY_EFFICIENCY);
    expect(kept).toBeLessThanOrEqual(321);
    expect(kept).toBeGreaterThan(0);
    civ.gridStorageMwh = BATTERY_YARD_MWH * 3; // more than one yard can hold: trimmed on load, never above capacity
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().gridStorageMwh!).toBeLessThanOrEqual(BATTERY_YARD_MWH);
    civ.gridStorageMwh = -50;
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().gridStorageMwh ?? 0).toBeGreaterThanOrEqual(0);
    // No yard at all: nothing to hold the charge, so a load settles at 0 (a charge never outlives its batteries).
    const bare = arena();
    bare.getChosenCiv().gridStorageMwh = 321;
    expect(WorldState.deserialize(bare.serialize()).getChosenCiv().gridStorageMwh ?? 0).toBe(0);
  });

  it('never returns NaN, infinity or negative energy for bad inputs', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    const odd = [NaN, Infinity, -Infinity, -50, 0, 1e12];
    for (const supply of odd) {
      for (const demand of odd) {
        civ.gridStorageMwh = 100;
        const r = step(w, civ, supply, demand);
        expect(Number.isFinite(r.servedMw), `${supply}/${demand}`).toBe(true);
        expect(Number.isFinite(r.storedMwh), `${supply}/${demand}`).toBe(true);
        expect(r.servedMw).toBeGreaterThanOrEqual(0);
        expect(r.storedMwh).toBeGreaterThanOrEqual(0);
        expect(r.storedMwh).toBeLessThanOrEqual(BATTERY_YARD_MWH);
      }
    }
    civ.gridStorageMwh = NaN;
    expect(step(w, civ, 100, 200).storedMwh).toBe(0);
    civ.gridStorageMwh = -30;
    expect(step(w, civ, 100, 200)).toEqual({ servedMw: 0, storedMwh: 0 });
    civ.gridStorageBaseMwh = NaN;
    civ.gridStorageTick = w.totalTicks;
    civ.gridStorageMwh = 50;
    expect(Number.isFinite(stepGridStorage(w, civ, 100, 0).storedMwh)).toBe(true);
  });

  it('old save without gridStorageMwh loads as 0', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'battery_park', 52, 50);
    civ.gridStorageMwh = 250;
    civ.gridStorageTick = 9;
    civ.gridStorageBaseMwh = 100;
    const raw = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    for (const c of raw.civs) {
      delete c.gridStorageMwh;
      delete c.gridStorageTick;
      delete c.gridStorageBaseMwh;
    }
    const loaded = WorldState.deserialize(JSON.stringify(raw));
    const civ2 = loaded.getChosenCiv();
    expect(civ2.gridStorageMwh ?? 0).toBe(0);
    expect(storageCapacityMwh(loaded, civ2)).toBe(BATTERY_YARD_MWH);
    loaded.totalTicks += 1;
    const r = stepGridStorage(loaded, civ2, 200, 100);
    expect(r.storedMwh).toBe(100);
    expect(r.servedMw).toBe(0);
    // A hand-edited save with junk in the field loads clean as well.
    for (const c of raw.civs) {
      c.gridStorageMwh = 'lots';
      c.gridStorageBaseMwh = -5;
      c.gridStorageTick = 'now';
    }
    const junk = WorldState.deserialize(JSON.stringify(raw));
    const civ3 = junk.getChosenCiv();
    junk.totalTicks += 1;
    const r3 = stepGridStorage(junk, civ3, 200, 100);
    expect(Number.isFinite(r3.storedMwh)).toBe(true);
    expect(r3.storedMwh).toBeGreaterThanOrEqual(0);
  });

  it('storage never breaks when the power crisis toggle is off', () => {
    for (const patch of [{ powerGrid: false }, { enabled: false }] as const) {
      const w = arena();
      const civ = w.getChosenCiv();
      place(w, 'battery_park', 52, 50);
      place(w, 'solar_farm', 40, 50);
      w.setCrisisSettings(patch);
      w.season = 'Winter';
      for (let i = 0; i < 6; i++) {
        w.dayTime = i % 2 === 0 ? 0.4 : 0.0;
        w.totalTicks += 1;
        evaluateCitySystems(w);
        const stored = civ.gridStorageMwh ?? 0;
        expect(Number.isFinite(stored)).toBe(true);
        expect(stored).toBeGreaterThanOrEqual(0);
        expect(stored).toBeLessThanOrEqual(BATTERY_YARD_MWH);
        // Relaxed mode: nobody is browned out, with or without the batteries doing anything.
        expect(civ.utilityPeakReport!.gridStatus).toBe('nominal');
        expect(civ.utilityPeakReport!.brownoutBuildingCount).toBe(0);
      }
      const r = step(w, civ, 0, 400);
      expect(Number.isFinite(r.servedMw)).toBe(true);
      expect(r.servedMw).toBeGreaterThanOrEqual(0);
      expect(civ.gridStorageMwh!).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('offshore wind placement', () => {
  it('accepts a 2x2 footprint in open water with a substation within 8 tiles', () => {
    const w = arena();
    substationAt(w, 38, 33);
    expect(canPlaceCleanTech(w, 'offshore_wind', 41, 33)).toEqual({ ok: true });
    expect(canPlaceCleanTech(w, 'offshore_wind', 46, 33)).toEqual({ ok: true }); // exactly 8 tiles from (38, 33)
  });

  it('offshore wind refuses a footprint with one land tile', () => {
    const w = arena();
    substationAt(w, 38, 33);
    // x 48..49 is water, x 50 is land: a footprint at x 49..50 has one dry column.
    const bad = canPlaceCleanTech(w, 'offshore_wind', 49, 35);
    expect(bad).toEqual({ ok: false, reason: OPEN_WATER });
    // Each corner of an otherwise watery footprint is checked.
    for (const [cx, cy] of [
      [42, 35],
      [43, 35],
      [42, 36],
      [43, 36],
    ]) {
      const t = w.tiles[cy][cx];
      t.elevation = 1;
      t.terrain = 'grass';
      expect(canPlaceCleanTech(w, 'offshore_wind', 42, 35), `${cx},${cy}`).toEqual({ ok: false, reason: OPEN_WATER });
      t.elevation = 0;
      t.terrain = 'water';
    }
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 35).ok).toBe(true);
    // The player's tool refuses it too, and nothing is spent or written.
    const gold = w.getChosenCiv().gold;
    expect(w.applyToolToTiles('civ_offshore_wind', [{ x: 49, y: 35 }]).appliedCount).toBe(0);
    expect(w.tiles[35][49].structure).toBe('none');
    expect(w.getChosenCiv().gold).toBe(gold);
  });

  it('offshore wind refuses a canal tile', () => {
    const w = arena();
    substationAt(w, 38, 33);
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 33).ok).toBe(true);
    const t = w.tiles[34][43];
    t.structure = 'canal';
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 33)).toEqual({ ok: false, reason: OPEN_WATER });
    // A canal cut through land is refused as well, and so is anything already standing in the water.
    t.structure = 'none';
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = 'canal';
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 33)).toEqual({ ok: false, reason: OPEN_WATER });
    t.structure = 'none';
    t.elevation = 0;
    t.terrain = 'water';
    t.underCanal = true;
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 33)).toEqual({ ok: false, reason: OPEN_WATER });
    t.underCanal = undefined;
    t.structure = 'sea_fort';
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 33)).toEqual({ ok: false, reason: OPEN_WATER });
    t.structure = 'none';
    expect(canPlaceCleanTech(w, 'offshore_wind', 42, 33).ok).toBe(true);
  });

  it('offshore wind needs a grid link within 8 tiles', () => {
    const w = arena();
    // No substation anywhere near.
    expect(canPlaceCleanTech(w, 'offshore_wind', 41, 33)).toEqual({ ok: false, reason: NEEDS_GRID });
    substationAt(w, 38, 33);
    expect(canPlaceCleanTech(w, 'offshore_wind', 41, 33).ok).toBe(true);
    expect(canPlaceCleanTech(w, 'offshore_wind', 46, 33).ok).toBe(true); // 8 away
    expect(canPlaceCleanTech(w, 'offshore_wind', 47, 33)).toEqual({ ok: false, reason: NEEDS_GRID }); // 9 away
    // Someone else's substation is not our grid.
    const other = w.civs.find((c) => c.id !== w.chosenCivId)!;
    w.tiles[33][38].ownerCivId = other.id;
    expect(canPlaceCleanTech(w, 'offshore_wind', 41, 33)).toEqual({ ok: false, reason: NEEDS_GRID });
    // A power plant of ours counts as a link too.
    const plant = w.tiles[36][38];
    plant.structure = 'wind_turbine';
    plant.ownerCivId = w.chosenCivId;
    expect(canPlaceCleanTech(w, 'offshore_wind', 41, 36).ok).toBe(true);
    // A footprint that is both dry and unlinked says the water reason first.
    expect(canPlaceCleanTech(w, 'offshore_wind', 55, 55)).toEqual({ ok: false, reason: OPEN_WATER });
  });

  it('is placed on water by the real tool and keeps the water under it', () => {
    const w = arena();
    substationAt(w, 38, 33);
    const gold = w.getChosenCiv().gold;
    w.infiniteMana = false;
    const res = w.applyToolToTiles('civ_offshore_wind', [{ x: 42, y: 33 }]);
    expect(res.appliedCount, res.reason).toBe(1);
    expect(w.getChosenCiv().gold).toBeLessThan(gold);
    for (const [x, y] of [
      [42, 33],
      [43, 33],
      [42, 34],
      [43, 34],
    ]) {
      const t = w.tiles[y][x];
      expect(t.structure).toBe('offshore_wind');
      expect(t.multiTileOrigin).toEqual({ x: 42, y: 33 });
      expect(t.multiTileSize).toEqual({ w: 2, h: 2 });
      expect(t.elevation).toBe(0);
      expect(t.terrain).toBe('water');
      expect(t.ownerCivId).toBe(w.chosenCivId);
    }
    // You cannot stack a second one on the same water.
    expect(w.applyToolToTiles('civ_offshore_wind', [{ x: 43, y: 34 }]).appliedCount).toBe(0);
  });

  it('bulldozing an offshore turbine restores water', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    substationAt(w, 38, 33);
    place(w, 'offshore_wind', 42, 33);
    const foot = [
      [42, 33],
      [43, 33],
      [42, 34],
      [43, 34],
    ];
    for (const [x, y] of foot) expect(isNavigableWater(w.tiles[y][x])).toBe(false); // a turbine blocks ships
    const gold = civ.gold;
    expect(w.applyToolToTiles('smite_clear', [{ x: 43, y: 34 }]).appliedCount).toBeGreaterThan(0);
    for (const [x, y] of foot) {
      const t = w.tiles[y][x];
      expect(t.structure, `${x},${y}`).toBe('none');
      expect(t.multiTileOrigin ?? null).toBeNull();
      expect(t.multiTileSize ?? null).toBeNull();
      expect(t.elevation).toBe(0);
      expect(t.terrain).toBe('water');
      expect(t.zone).toBe('none');
      expect(isNavigableWater(t), `${x},${y} sailable again`).toBe(true);
    }
    expect(civ.gold).toBeGreaterThanOrEqual(gold); // demolishing is never a charge
    // The bay can take a new turbine, and a storm that destroys one leaves water as well.
    place(w, 'offshore_wind', 42, 33);
    w.destroyStructureAt(42, 33, true);
    for (const [x, y] of foot) {
      expect(w.tiles[y][x].structure).toBe('none');
      expect(w.tiles[y][x].terrain).toBe('water');
      expect(w.tiles[y][x].elevation).toBe(0);
    }
  });

  it('is saved and loaded as an offshore turbine on water', () => {
    const w = arena();
    substationAt(w, 38, 33);
    place(w, 'offshore_wind', 42, 33);
    const loaded = WorldState.deserialize(w.serialize());
    const t = loaded.tiles[33][42];
    expect(t.structure).toBe('offshore_wind');
    expect(t.terrain).toBe('water');
    expect(t.elevation).toBe(0);
    expect(t.multiTileSize).toEqual({ w: 2, h: 2 });
  });
});

describe('heliostat and battery placement', () => {
  it('heliostat tower needs dry, level 4x4 ground', () => {
    const w = arena();
    expect(canPlaceCleanTech(w, 'heliostat_tower', 50, 45)).toEqual({ ok: true });
    // Water under any tile.
    const wet = w.tiles[47][52];
    wet.elevation = 0;
    wet.terrain = 'water';
    const noWater = canPlaceCleanTech(w, 'heliostat_tower', 50, 45);
    expect(noWater.ok).toBe(false);
    wet.elevation = 1;
    wet.terrain = 'grass';
    // A hill under any tile.
    const hill = w.tiles[48][53];
    hill.elevation = 2;
    hill.terrain = 'hill';
    const noHill = canPlaceCleanTech(w, 'heliostat_tower', 50, 45);
    expect(noHill.ok).toBe(false);
    if (!noWater.ok) expect(noWater.reason.length).toBeGreaterThan(10);
    if (!noHill.ok) expect(noHill.reason).not.toMatch(/[a-z]+[A-Z]|undefined|elevation/);
    hill.elevation = 1;
    hill.terrain = 'grass';
    // Mountain, lava, and the map edge.
    const peak = w.tiles[45][50];
    peak.elevation = 3;
    peak.terrain = 'mountain';
    expect(canPlaceCleanTech(w, 'heliostat_tower', 50, 45).ok).toBe(false);
    peak.elevation = 1;
    peak.terrain = 'grass';
    expect(canPlaceCleanTech(w, 'heliostat_tower', 254, 254).ok).toBe(false);
    // The engine honours the rule: a tower on the bay is refused, one on grass is built.
    expect(w.applyToolToTiles('civ_heliostat_tower', [{ x: 44, y: 32 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_heliostat_tower', [{ x: 50, y: 45 }]).appliedCount).toBe(1);
  });

  it('battery park goes on dry land and does not need a grid link', () => {
    const w = arena();
    expect(canPlaceCleanTech(w, 'battery_park', 50, 50)).toEqual({ ok: true });
    const bay = canPlaceCleanTech(w, 'battery_park', 44, 33);
    expect(bay.ok).toBe(false);
    // A hilltop is fine for a battery yard.
    const hill = w.tiles[50][50];
    hill.elevation = 2;
    hill.terrain = 'hill';
    expect(canPlaceCleanTech(w, 'battery_park', 50, 50).ok).toBe(true);
  });

  it('ignores every other structure type (eco_arcology has its own rules in ecoArcology.ts)', () => {
    const w = arena();
    for (const st of ['house', 'wind_turbine', 'solar_farm', 'factory', 'substation'] as StructureType[]) {
      expect(canPlaceCleanTech(w, st, 44, 33), st).toEqual({ ok: true });
    }
  });
});

describe('offshore wind output', () => {
  function turbine(w: WorldState): Tile {
    substationAt(w, 38, 33);
    return place(w, 'offshore_wind', 42, 33);
  }

  it('is about 100 MW, steadier than a land turbine, Winter x1.15, Summer x0.9', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = turbine(w);
    w.totalTicks = 8;
    const gust = offshoreGust(w, t);
    expect(OFFSHORE_MW).toBe(100);
    expect(OFFSHORE_GUST_DAMP).toBe(0.5);
    expect(Math.abs(gust - 1)).toBeLessThanOrEqual(WIND_NOISE * OFFSHORE_GUST_DAMP + 1e-9);
    const mw = (): number => powerSourceCapacityMw(w, civ, t) / gust;
    w.season = 'Spring';
    expect(mw()).toBeCloseTo(100, 1);
    w.season = 'Winter';
    expect(mw()).toBeCloseTo(100 * OFFSHORE_WINTER_MULT, 1);
    expect(OFFSHORE_WINTER_MULT).toBe(1.15);
    w.season = 'Summer';
    expect(mw()).toBeCloseTo(100 * OFFSHORE_SUMMER_MULT, 1);
    expect(OFFSHORE_SUMMER_MULT).toBe(0.9);
    // Same tick and tile, same output; the swing over many ticks is half a land turbine's.
    w.season = 'Spring';
    let lo = Infinity;
    let hi = -Infinity;
    for (let tick = 0; tick < 400; tick += 4) {
      w.totalTicks = tick;
      const g = offshoreGust(w, t);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
      expect(powerSourceCapacityMw(w, civ, t)).toBe(powerSourceCapacityMw(w, civ, t));
    }
    expect(hi - lo).toBeLessThanOrEqual(WIND_NOISE + 1e-9); // land gust spans 2 x WIND_NOISE
    expect(hi - lo).toBeGreaterThan(0);
  });

  it('feeds the ledger and the grid as a power source', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    turbine(w);
    w.season = 'Spring';
    w.totalTicks = 8;
    evaluateCitySystems(w);
    const line = civ.utilityLedger!.power.sources.find((s) => s.structure === 'offshore_wind')!;
    expect(line.count).toBe(1);
    expect(line.output).toBeGreaterThan(90);
    expect(line.output).toBeLessThan(110);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeGreaterThanOrEqual(line.output * 0.99);
  });
});

describe('offshore wind in a storm', () => {
  function stormOver(w: WorldState, x: number, y: number): void {
    w.weather.push({ id: w.nextId(), type: 'storm', x, y, vx: 0, vy: 0, radius: 4.5, duration: 9, maxDuration: 9 });
  }
  function turbine(w: WorldState): Tile {
    substationAt(w, 38, 33);
    const t = place(w, 'offshore_wind', 42, 33);
    t.hp = t.maxHp;
    return t;
  }

  it('a storm over the farm damages it when the disasters crisis is on', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = turbine(w);
    const full = t.maxHp;
    stormOver(w, 43, 34);
    w.totalTicks = 10;
    tickPowerSources(w, civ, [t]);
    expect(t.hp).toBeLessThan(full);
    expect(t.hp).toBeGreaterThan(0);
    expect(full - t.hp).toBe(Math.ceil(full * OFFSHORE_STORM_DAMAGE_FRAC));
    // The hook runs once per tick however often the city pass does.
    const hp = t.hp;
    tickPowerSources(w, civ, [t]);
    expect(t.hp).toBe(hp);
    // And it never goes negative on its own: a long storm wrecks the turbine rather than leaving a ghost.
    for (let i = 0; i < 80 && w.tiles[33][42].structure === 'offshore_wind'; i++) {
      w.totalTicks = 11 + i;
      tickPowerSources(w, civ, [w.tiles[33][42]]);
    }
    expect(w.tiles[33][42].structure).toBe('none');
    expect(w.tiles[33][42].terrain).toBe('water');
    expect(w.tiles[33][42].elevation).toBe(0);
  });

  it('a storm somewhere else, or with disasters off, leaves it alone', () => {
    const away = arena();
    const t1 = turbine(away);
    stormOver(away, 55, 55);
    away.totalTicks = 10;
    tickPowerSources(away, away.getChosenCiv(), [t1]);
    expect(t1.hp).toBe(t1.maxHp);

    for (const patch of [{ disasters: false }, { enabled: false }] as const) {
      const off = arena();
      const t2 = turbine(off);
      off.setCrisisSettings(patch);
      stormOver(off, 43, 34);
      off.totalTicks = 10;
      tickPowerSources(off, off.getChosenCiv(), [t2]);
      expect(t2.hp).toBe(t2.maxHp);
    }
  });

  it('repairs itself once the weather clears', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = turbine(w);
    stormOver(w, 43, 34);
    w.totalTicks = 10;
    tickPowerSources(w, civ, [t]);
    const hurt = t.hp;
    expect(hurt).toBeLessThan(t.maxHp);
    w.weather = [];
    for (let i = 0; i < 40; i++) {
      w.totalTicks = 11 + i;
      tickPowerSources(w, civ, [t]);
    }
    expect(t.hp).toBe(t.maxHp);
  });
});

describe('heliostat tower output', () => {
  function tower(w: WorldState): Tile {
    return place(w, 'heliostat_tower', 50, 45);
  }

  it('heliostat output follows climate (arid > temperate > nordic)', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = tower(w);
    w.season = 'Spring';
    w.dayTime = 0.4;
    const out: Partial<Record<WorldClimate, number>> = {};
    for (const c of ['arid', 'tropical', 'mediterranean', 'temperate', 'nordic'] as WorldClimate[]) {
      w.climate = c;
      out[c] = powerSourceCapacityMw(w, civ, t);
    }
    expect(out.arid!).toBeGreaterThan(out.temperate!);
    expect(out.temperate!).toBeGreaterThan(out.nordic!);
    expect(out.arid!).toBeCloseTo(HELIO_MW * 1.25, 1);
    expect(out.tropical!).toBeCloseTo(HELIO_MW, 1);
    expect(out.mediterranean!).toBeCloseTo(HELIO_MW, 1);
    expect(out.temperate!).toBeCloseTo(HELIO_MW * 0.8, 1);
    expect(out.nordic!).toBeCloseTo(HELIO_MW * 0.55, 1);
    expect(HELIO_MW).toBe(1400);
    expect(HELIO_CLIMATE_MULT).toEqual({ arid: 1.25, tropical: 1, mediterranean: 1, temperate: 0.8, nordic: 0.55 });
    // A world with no climate set reads as temperate.
    (w as { climate?: WorldClimate }).climate = undefined;
    expect(powerSourceCapacityMw(w, civ, t)).toBeCloseTo(HELIO_MW * 0.8, 1);
  });

  it('Winter cuts it to 70%', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = tower(w);
    w.climate = 'arid';
    w.dayTime = 0.4;
    w.season = 'Spring';
    const spring = powerSourceCapacityMw(w, civ, t);
    w.season = 'Winter';
    expect(powerSourceCapacityMw(w, civ, t)).toBeCloseTo(spring * HELIO_WINTER_MULT, 1);
    expect(HELIO_WINTER_MULT).toBe(0.7);
  });

  it('heliostat at night is 55% of day while solar farm is 35%', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const helio = tower(w);
    const solar = place(w, 'solar_farm', 40, 50);
    w.season = 'Spring';
    w.climate = 'temperate';
    w.dayTime = 0.4;
    const helioDay = powerSourceCapacityMw(w, civ, helio);
    const solarDay = powerSourceCapacityMw(w, civ, solar);
    w.dayTime = 0.0;
    const helioNight = powerSourceCapacityMw(w, civ, helio);
    const solarNight = powerSourceCapacityMw(w, civ, solar);
    expect(helioNight / helioDay).toBeCloseTo(HELIO_NIGHT_FRAC, 5);
    expect(HELIO_NIGHT_FRAC).toBe(0.55);
    expect(solarNight / solarDay).toBeCloseTo(0.35, 5);
    expect(helioNight / helioDay).toBeGreaterThan(solarNight / solarDay);
    // Dusk sits between the two.
    w.dayTime = 0.77;
    const dusk = powerSourceCapacityMw(w, civ, helio);
    expect(dusk).toBeLessThan(helioDay);
    expect(dusk).toBeGreaterThan(helioNight);
  });

  it('feeds the ledger as a power source', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    tower(w);
    w.season = 'Spring';
    w.climate = 'arid';
    w.dayTime = 0.4;
    evaluateCitySystems(w);
    const line = civ.utilityLedger!.power.sources.find((s) => s.structure === 'heliostat_tower')!;
    expect(line.count).toBe(1);
    expect(line.output).toBeGreaterThan(HELIO_MW);
  });

  it('exposes the glare numbers the land-value pass reads: -4 within 3 tiles', () => {
    expect(HELIO_GLARE_LAND_VALUE).toBe(-4);
    expect(HELIO_GLARE_RADIUS).toBe(3);
  });
});

describe('storage cache', () => {
  it('sees a yard the moment the player builds or bulldozes one, in the same tick', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    w.totalTicks = 5;
    expect(storageCapacityMwh(w, civ)).toBe(0);
    place(w, 'battery_park', 52, 50);
    expect(storageCapacityMwh(w, civ)).toBe(BATTERY_YARD_MWH);
    place(w, 'battery_park', 52, 54);
    expect(storageCapacityMwh(w, civ)).toBe(2 * BATTERY_YARD_MWH);
    w.applyToolToTiles('smite_clear', [{ x: 52, y: 50 }]);
    expect(storageCapacityMwh(w, civ)).toBe(BATTERY_YARD_MWH);
  });

  it('counts only the civ that owns the yard, and a tile written directly after invalidating the cache', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const other = w.civs.find((c) => c.id !== civ.id)!;
    place(w, 'battery_park', 52, 50);
    expect(storageCapacityMwh(w, other)).toBe(0);
    const raw = w.tiles[40][55];
    raw.structure = 'battery_park';
    raw.ownerCivId = civ.id;
    raw.buildProgress = 100;
    invalidateGridStorageCache(w);
    expect(storageCapacityMwh(w, civ)).toBe(2 * BATTERY_YARD_MWH);
    raw.ownerCivId = other.id;
    expect(storageCapacityMwh(w, civ)).toBe(BATTERY_YARD_MWH);
    expect(storageCapacityMwh(w, other)).toBe(BATTERY_YARD_MWH);
  });
});
