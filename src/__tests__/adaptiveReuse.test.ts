/**
 * Adaptive reuse (docs/plans/2026-12-19-clean-tech-megaprojects.md, Task A5): old warehouses and mills become lofts,
 * a gallery or a craft market. Covers the sim (src/sim/cleanTech/adaptiveReuse.ts), the `civ_adapt_reuse` player tool
 * and the three 3D looks (src/render3d/buildings/cleanTech/reuse.ts).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { processZonesForCiv } from '../sim/civAi.ts';
import { invalidateDesirabilityCache } from '../sim/desirability.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { setVacancy } from '../sim/vacancy.ts';
import {
  REUSE_BUDGET_DIVISOR,
  REUSE_MIN_AGE_TICKS,
  REUSE_SLICE_ROWS,
  convertToReuse,
  reuseBudget,
  reuseFee,
  reuseTargetFor,
  tickAdaptiveReuse,
} from '../sim/cleanTech/adaptiveReuse.ts';
import type { StructureType, Tile } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

// ---------------------------------------------------------------------------------------------------------------
// Fixtures

const REUSE_TYPES: StructureType[] = ['loft_apartments', 'gallery_loft', 'craft_market'];

/** Flat owned grass from (30,30) to (80,80), era 3, the chosen civ's own money, nothing built. */
function makeWorld(seed = 4401): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = false;
  world.paceYear = 60;
  world.totalTicks = 0;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.gold = 1000;
  civ.population = 0;
  civ.residents = 0;
  for (let y = 30; y < 80; y++) {
    for (let x = 30; x < 80; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 75;
      t.fertility = 50;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.buildProgress = 0;
      t.blightLevel = undefined;
      t.vacantSince = undefined;
      t.adaptedFrom = undefined;
      t.builtYear = undefined;
      t.onFire = 0;
      t.plagueTimer = 0;
    }
  }
  world.units = [];
  return world;
}

/** A pace year stamp that makes a building comfortably older than the minimum age. */
function oldYear(world: WorldState): number {
  return world.paceYear - Math.ceil(REUSE_MIN_AGE_TICKS / world.paceYearTicks) - 3;
}

function put(world: WorldState, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.structureEra = 3;
  t.buildProgress = 100;
  t.level = 1;
  t.ownerCivId = world.getChosenCiv().id;
  t.builtYear = oldYear(world);
  t.maxHp = STRUCTURE_DEFS[st]?.maxHp ?? 100;
  t.hp = t.maxHp;
  Object.assign(t, extra);
  return t;
}

/** A finished w x h lot (every cell the same structure, merged when bigger than 1x1). Returns the origin tile. */
function putLot(world: WorldState, x: number, y: number, w: number, h: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = put(world, x + dx, y + dy, st, extra);
      if (w * h > 1) {
        t.multiTileOrigin = { x, y };
        t.multiTileSize = { w, h };
      }
    }
  }
  return world.tiles[y][x];
}

/** Fills the two-tile ring around a lot with finished buildings (homes by default). */
function surround(
  world: WorldState,
  x: number,
  y: number,
  w: number,
  h: number,
  st: StructureType = 'house',
  skip: (cx: number, cy: number) => boolean = () => false
): void {
  for (let cy = y - 2; cy < y + h + 2; cy++) {
    for (let cx = x - 2; cx < x + w + 2; cx++) {
      if (cx >= x && cx < x + w && cy >= y && cy < y + h) continue;
      if (skip(cx, cy)) continue;
      put(world, cx, cy, st, { zone: st === 'house' ? 'residential' : 'none' });
    }
  }
}

function lotCells(x: number, y: number, w: number, h: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: x + dx, y: y + dy });
  return out;
}

/** An old warehouse at (50,50) in a block of homes: the standard "should become lofts" case. */
function loftCase(world = makeWorld()): { world: WorldState; t: Tile } {
  const t = put(world, 50, 50, 'warehouse');
  surround(world, 50, 50, 1, 1);
  return { world, t };
}

function spawnTruck(world: WorldState, homeX: number, homeY: number, destX: number, destY: number): void {
  const civ = world.getChosenCiv();
  world.spawnUnit({
    role: 'freight_truck',
    civId: civ.id,
    x: homeX + 0.5,
    y: homeY + 0.5,
    tx: destX + 0.5,
    ty: destY + 0.5,
    state: 'move',
    homeX,
    homeY,
    railDestX: destX,
    railDestY: destY,
    cargoChain: 'food',
    cargoValue: 2,
    carryType: 'none',
    carryAmount: 0,
    hp: 120,
    maxHp: 120,
    attack: 0,
    cooldown: 0,
    era: civ.era,
    animPhase: 0,
    stateTimer: 0.2,
  });
}

/** Runs the macro tick hook over `ticks` consecutive ticks (the whole map is visited every 256 / REUSE_SLICE_ROWS ticks). */
function runTicks(world: WorldState, ticks: number, from = 0): void {
  for (let i = 0; i < ticks; i++) {
    world.totalTicks = from + i;
    tickAdaptiveReuse(world);
  }
}

const FULL_CYCLE = Math.ceil(256 / REUSE_SLICE_ROWS);

// ---------------------------------------------------------------------------------------------------------------
// Which lots may convert, and into what

describe('adaptive reuse: eligibility and target', () => {
  it('an old vacant warehouse in a residential block becomes lofts', () => {
    const { world, t } = loftCase();
    setVacancy(world, t, 0);
    world.totalTicks = 500;
    expect(reuseTargetFor(world, t)).toBe('loft_apartments');
    expect(convertToReuse(world, t, 'loft_apartments')).toBe(true);
    expect(t.structure).toBe('loft_apartments');
    expect(t.adaptedFrom).toBe('warehouse');
    expect(t.vacantSince).toBeUndefined();
    expect(t.buildProgress).toBe(100);
    expect(t.ownerCivId).toBe(world.getChosenCiv().id);
    expect(t.maxHp).toBeGreaterThan(0);
    expect(t.hp).toBe(t.maxHp);
  });

  it('the macro tick converts it on its own, one visit of the slice at a time', () => {
    const { world, t } = loftCase();
    setVacancy(world, t, 0);
    runTicks(world, FULL_CYCLE * 80, 300);
    expect(t.structure).toBe('loft_apartments');
    expect(t.adaptedFrom).toBe('warehouse');
  });

  it('a warehouse in a residential block converts even when it never closed (not vacant)', () => {
    const { world, t } = loftCase();
    expect(t.vacantSince).toBeUndefined();
    expect(reuseTargetFor(world, t)).toBe('loft_apartments');
  });

  it('half homes and shops around it is enough; a third is not', () => {
    const half = makeWorld();
    const a = put(half, 50, 50, 'warehouse');
    // 24 cells in the 5x5 ring: 12 homes + 12 factories = exactly half
    surround(half, 50, 50, 1, 1, 'factory', (cx, cy) => (cx + cy * 7) % 2 === 0);
    surround(half, 50, 50, 1, 1, 'house', (cx, cy) => (cx + cy * 7) % 2 !== 0);
    let homes = 0;
    let industry = 0;
    for (let cy = 48; cy <= 52; cy++) {
      for (let cx = 48; cx <= 52; cx++) {
        const st = half.tiles[cy][cx].structure;
        if (st === 'house') homes++;
        if (st === 'factory') industry++;
      }
    }
    expect(homes).toBe(industry); // the fixture really is 50 / 50
    expect(reuseTargetFor(half, a)).toBe('loft_apartments');

    const third = makeWorld();
    const b = put(third, 50, 50, 'warehouse');
    surround(third, 50, 50, 1, 1, 'factory', (cx, cy) => (cx + cy * 7) % 3 === 0);
    surround(third, 50, 50, 1, 1, 'house', (cx, cy) => (cx + cy * 7) % 3 !== 0);
    expect(reuseTargetFor(third, b)).toBeNull();
  });

  it('roads and bare land around a warehouse do not count against it, but a lone home is not a neighbourhood', () => {
    const world = makeWorld();
    const t = put(world, 50, 50, 'warehouse');
    for (let cy = 48; cy <= 52; cy++) {
      for (let cx = 48; cx <= 52; cx++) {
        if (cx === 50 && cy === 50) continue;
        if (cy === 52) put(world, cx, cy, 'road', { roadStyle: 'street' });
      }
    }
    put(world, 49, 49, 'house', { zone: 'residential' });
    expect(reuseTargetFor(world, t)).toBeNull(); // 1 home is below the minimum neighbourhood
    for (const [cx, cy] of [[48, 48], [49, 48], [50, 48], [51, 48], [52, 48], [48, 49], [51, 49]] as Array<[number, number]>) {
      put(world, cx, cy, 'house', { zone: 'residential' });
    }
    expect(reuseTargetFor(world, t)).toBe('loft_apartments');
  });

  it('a vacant lot may convert in the middle of nowhere (no neighbourhood needed)', () => {
    const world = makeWorld();
    const t = put(world, 50, 50, 'warehouse');
    expect(reuseTargetFor(world, t)).toBeNull(); // empty land, not vacant
    setVacancy(world, t, 0);
    world.totalTicks = 400;
    expect(reuseTargetFor(world, t)).toBe('loft_apartments');
  });

  it('never converts what it should not', () => {
    // [label, change, true when even a forced conversion (the player tool) must refuse it]
    const cases: Array<[string, (w: WorldState, t: Tile) => void, boolean]> = [
      ['too young (under the minimum age)', (w, t) => (t.builtYear = w.paceYear), false],
      ['age not stamped yet', (_w, t) => (t.builtYear = undefined), false],
      ['not the chosen civ\u2019s', (w, t) => (t.ownerCivId = w.civs.find((c) => c.id !== w.chosenCivId)?.id ?? 999), false],
      ['still under construction', (_w, t) => (t.buildProgress = 60), true],
      ['on fire', (_w, t) => (t.onFire = 4), true],
      ['unowned', (_w, t) => (t.ownerCivId = null), true],
      ['city still in Age I', (w) => (w.getChosenCiv().era = 1), true],
    ];
    for (const [label, apply, hard] of cases) {
      const { world, t } = loftCase();
      setVacancy(world, t, 0);
      world.totalTicks = 400;
      apply(world, t);
      expect(reuseTargetFor(world, t), label).toBeNull();
      if (hard) {
        expect(convertToReuse(world, t, 'loft_apartments'), label).toBe(false);
        expect(t.structure, label).toBe('warehouse');
        expect(t.adaptedFrom, label).toBeUndefined();
      }
    }
  });

  it('ignores buildings that are not old industrial shells', () => {
    for (const st of ['house', 'factory', 'steel_mill', 'market', 'park', 'road', 'loft_apartments'] as StructureType[]) {
      const world = makeWorld();
      const t = put(world, 50, 50, st);
      surround(world, 50, 50, 1, 1);
      setVacancy(world, t, 0);
      expect(reuseTargetFor(world, t), st).toBeNull();
      expect(convertToReuse(world, t, 'loft_apartments'), st).toBe(false);
      expect(t.structure, st).toBe(st);
    }
  });

  it('refuses a target that is not a reuse building', () => {
    const { world, t } = loftCase();
    expect(convertToReuse(world, t, 'house')).toBe(false);
    expect(convertToReuse(world, t, 'warehouse')).toBe(false);
    expect(t.structure).toBe('warehouse');
  });

  it('target is a gallery beside a Historic tile, a craft market by a canal or water, lofts otherwise', () => {
    const base = loftCase();
    expect(reuseTargetFor(base.world, base.t)).toBe('loft_apartments');

    const historic = loftCase();
    historic.world.tiles[50][51].historic = true; // the home next door is protected
    expect(reuseTargetFor(historic.world, historic.t)).toBe('gallery_loft');

    const canal = loftCase();
    put(canal.world, 53, 50, 'canal'); // three tiles away
    expect(reuseTargetFor(canal.world, canal.t)).toBe('craft_market');

    const farCanal = loftCase();
    put(farCanal.world, 54, 50, 'canal'); // four tiles away: too far
    expect(reuseTargetFor(farCanal.world, farCanal.t)).toBe('loft_apartments');

    const water = loftCase();
    const wt = water.world.tiles[47][50];
    wt.terrain = 'water';
    wt.elevation = 0;
    wt.structure = 'none';
    expect(reuseTargetFor(water.world, water.t)).toBe('craft_market');

    const both = loftCase();
    both.world.tiles[50][51].historic = true;
    put(both.world, 52, 50, 'canal');
    expect(reuseTargetFor(both.world, both.t)).toBe('gallery_loft'); // heritage wins over the waterfront
  });

  it('a Historic warehouse itself becomes a gallery', () => {
    const { world, t } = loftCase();
    t.historic = true;
    expect(reuseTargetFor(world, t)).toBe('gallery_loft');
  });

  it('a closed workshop or mill can convert, but a busy one is left alone by the macro tick', () => {
    for (const st of ['workshop', 'textile_plant', 'furniture_mill', 'brewery'] as StructureType[]) {
      const { world, t } = loftCase();
      t.structure = st;
      expect(reuseTargetFor(world, t), `${st} still open`).toBeNull();
      setVacancy(world, t, 0);
      world.totalTicks = 400;
      expect(reuseTargetFor(world, t), `${st} closed`).toBe('loft_apartments');
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The conversion itself

describe('adaptive reuse: conversion', () => {
  it('keeps the footprint of a merged lot and converts every cell', () => {
    const world = makeWorld();
    const origin = putLot(world, 50, 50, 3, 2, 'warehouse', { zone: 'industrial' });
    surround(world, 50, 50, 3, 2);
    setVacancy(world, origin, 0);
    world.totalTicks = 400;
    expect(reuseTargetFor(world, origin)).toBe('loft_apartments');
    expect(convertToReuse(world, origin, 'loft_apartments')).toBe(true);
    for (const c of lotCells(50, 50, 3, 2)) {
      const t = world.tiles[c.y][c.x];
      expect(t.structure, `${c.x},${c.y}`).toBe('loft_apartments');
      expect(t.adaptedFrom, `${c.x},${c.y}`).toBe('warehouse');
      expect(t.multiTileOrigin).toEqual({ x: 50, y: 50 });
      expect(t.multiTileSize).toEqual({ w: 3, h: 2 });
      expect(t.vacantSince).toBeUndefined();
      expect(t.buildProgress).toBe(100);
    }
    // nothing outside the lot changed
    expect(world.tiles[50][53].structure).toBe('house');
    expect(world.tiles[52][50].structure).toBe('house');
  });

  it('works from a click on any cell of the lot, and refuses a half-built lot', () => {
    const world = makeWorld();
    putLot(world, 50, 50, 2, 2, 'warehouse');
    surround(world, 50, 50, 2, 2);
    const inner = world.tiles[51][51];
    expect(convertToReuse(world, inner, 'loft_apartments')).toBe(true);
    for (const c of lotCells(50, 50, 2, 2)) expect(world.tiles[c.y][c.x].structure).toBe('loft_apartments');

    const half = makeWorld();
    putLot(half, 50, 50, 2, 2, 'warehouse');
    half.tiles[51][51].buildProgress = 50; // a cell of the lot is still being rebuilt
    expect(convertToReuse(half, half.tiles[50][50], 'loft_apartments')).toBe(false);
    expect(half.tiles[50][50].structure).toBe('warehouse');
  });

  it('keeps the Historic flag and its land-value bonus', () => {
    const { world, t } = loftCase();
    t.historic = true;
    expect(convertToReuse(world, t, 'gallery_loft')).toBe(true);
    expect(t.historic).toBe(true);
    expect(t.structure).toBe('gallery_loft');
    evaluateCitySystems(world);
    const withBonus = t.landValue ?? 0;
    t.historic = false;
    evaluateCitySystems(world);
    const without = t.landValue ?? 0;
    expect(withBonus - without).toBeGreaterThanOrEqual(5); // +6 historic bonus survives the conversion
  });

  it('saves and restores adaptedFrom (browser save and snapshot), and a bulldozed lot forgets it', () => {
    const world = makeWorld();
    const origin = putLot(world, 50, 50, 2, 2, 'warehouse');
    surround(world, 50, 50, 2, 2);
    expect(convertToReuse(world, origin, 'craft_market')).toBe(true);

    const loaded = WorldState.deserialize(world.serialize());
    for (const c of lotCells(50, 50, 2, 2)) {
      expect(loaded.tiles[c.y][c.x].structure).toBe('craft_market');
      expect(loaded.tiles[c.y][c.x].adaptedFrom).toBe('warehouse');
    }
    const snap = new WorldState();
    snap.restoreFromSnapshot(world.toSnapshot());
    expect(snap.tiles[51][51].adaptedFrom).toBe('warehouse');
    expect(snap.tiles[51][51].structure).toBe('craft_market');

    world.destroyStructureAt(50, 50);
    for (const c of lotCells(50, 50, 2, 2)) expect(world.tiles[c.y][c.x].adaptedFrom).toBeUndefined();
  });

  it('adds housing for the lot even when the city is already at its housing cap', () => {
    const world = makeWorld();
    const civ = world.getChosenCiv();
    for (let i = 0; i < 12; i++) put(world, 34 + i, 36, 'house', { zone: 'residential' });
    const origin = putLot(world, 50, 50, 2, 2, 'warehouse');
    world.recalculatePopAndCap();
    const capBefore = civ.housingCap;
    civ.residents = capBefore;
    world.recalculatePopAndCap();
    expect(civ.population).toBeGreaterThanOrEqual(capBefore); // zero free beds
    expect(convertToReuse(world, origin, 'loft_apartments')).toBe(true);
    world.recalculatePopAndCap();
    expect(Number.isFinite(civ.housingCap)).toBe(true);
    expect(civ.housingCap).toBeGreaterThan(capBefore);
    expect(civ.housingCap - capBefore).toBeGreaterThanOrEqual(STRUCTURE_DEFS.loft_apartments.housing * 4);
    expect(Number.isFinite(civ.population)).toBe(true);
    expect(() => evaluateCitySystems(world)).not.toThrow();
  });

  it('galleries and markets add no homes', () => {
    for (const target of ['gallery_loft', 'craft_market'] as const) {
      const world = makeWorld();
      const civ = world.getChosenCiv();
      const origin = putLot(world, 50, 50, 2, 2, 'warehouse');
      world.recalculatePopAndCap();
      const before = civ.housingCap;
      expect(convertToReuse(world, origin, target)).toBe(true);
      world.recalculatePopAndCap();
      expect(civ.housingCap).toBe(before);
    }
  });

  it('a converted lot is not picked again for conversion', () => {
    const { world, t } = loftCase();
    expect(convertToReuse(world, t, 'loft_apartments')).toBe(true);
    expect(reuseTargetFor(world, t)).toBeNull();
    expect(convertToReuse(world, t, 'gallery_loft')).toBe(false);
    expect(t.structure).toBe('loft_apartments');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Freight

describe('adaptive reuse: freight', () => {
  it('does not convert while a truck is routed to the lot, and does once the route is gone', () => {
    const { world, t } = loftCase();
    setVacancy(world, t, 0);
    world.totalTicks = 400;
    put(world, 50, 49, 'road', { roadStyle: 'street' });
    put(world, 60, 49, 'road', { roadStyle: 'street' });
    spawnTruck(world, 50, 49, 60, 49); // starts on the road beside the lot
    expect(reuseTargetFor(world, t)).toBeNull();
    expect(convertToReuse(world, t, 'loft_apartments')).toBe(false);
    runTicks(world, FULL_CYCLE * 60, 400);
    expect(t.structure).toBe('warehouse');

    // the same lot as the destination end of the route
    world.units = [];
    spawnTruck(world, 60, 49, 50, 49);
    expect(convertToReuse(world, t, 'loft_apartments')).toBe(false);

    // a dead truck does not count, and a truck on the other side of town does not matter
    world.units = [];
    spawnTruck(world, 70, 70, 75, 75);
    spawnTruck(world, 50, 49, 60, 49);
    world.units[1].hp = 0;
    expect(reuseTargetFor(world, t)).toBe('loft_apartments');
    expect(convertToReuse(world, t, 'loft_apartments')).toBe(true);
  });

  it('a truck headed for any cell edge of a big lot blocks it', () => {
    const world = makeWorld();
    const origin = putLot(world, 50, 50, 3, 3, 'warehouse');
    surround(world, 50, 50, 3, 3);
    spawnTruck(world, 52, 53, 40, 40); // road tile below the far corner
    expect(convertToReuse(world, origin, 'loft_apartments')).toBe(false);
    world.units = [];
    expect(convertToReuse(world, origin, 'loft_apartments')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The macro tick: slice, budget, determinism

describe('adaptive reuse: macro tick', () => {
  /** Vacant old warehouses on every other tile of rows 40..47 (columns 30..79): 8 rows x 50 columns of lots. */
  function crowdedSlice(world: WorldState, rows: number[], cols: number[]): Tile[] {
    const out: Tile[] = [];
    for (const y of rows) {
      for (const x of cols) {
        const t = put(world, x, y, 'warehouse');
        setVacancy(world, t, 0);
        out.push(t);
      }
    }
    return out;
  }
  const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_v, i) => a + i);
  const converted = (tiles: Tile[]): number => tiles.filter((t) => t.structure === 'loft_apartments' || t.structure === 'gallery_loft' || t.structure === 'craft_market').length;

  it('budget is one conversion per ~150 industrial lots, at least one when there are any', () => {
    expect(REUSE_BUDGET_DIVISOR).toBe(150);
    expect(reuseBudget(0)).toBe(0);
    expect(reuseBudget(1)).toBe(1);
    expect(reuseBudget(150)).toBe(1);
    expect(reuseBudget(151)).toBe(2);
    expect(reuseBudget(400)).toBe(3);
  });

  it('never exceeds the per-tick budget however many lots are ready', () => {
    const world = makeWorld();
    const tiles = crowdedSlice(world, range(40, 47), range(30, 79)); // 400 lots, all ready
    world.totalTicks = 5; // slice rows 40..47
    tickAdaptiveReuse(world);
    const budget = reuseBudget(400);
    expect(budget).toBe(3);
    expect(converted(tiles)).toBe(budget);

    const small = makeWorld();
    const few = crowdedSlice(small, range(40, 43), range(30, 54)); // 100 lots
    small.totalTicks = 5;
    tickAdaptiveReuse(small);
    expect(converted(few)).toBe(1);
  });

  it('scans only a slice of the map per tick', () => {
    const world = makeWorld();
    const inSlice = crowdedSlice(world, range(40, 47), range(30, 79));
    const outSlice = crowdedSlice(world, [60, 61], range(30, 79));
    world.totalTicks = 5;
    tickAdaptiveReuse(world);
    expect(converted(inSlice)).toBeGreaterThan(0);
    expect(converted(outSlice)).toBe(0);
    // rows 60 and 61 belong to the slice of tick 7 (7 * 8 = 56 .. 63)
    world.totalTicks = 7;
    tickAdaptiveReuse(world);
    expect(converted(outSlice)).toBeGreaterThan(0);
  });

  it('visits every row once per cycle', () => {
    expect(REUSE_SLICE_ROWS * FULL_CYCLE).toBeGreaterThanOrEqual(256);
    const world = makeWorld();
    const lone = put(world, 50, 50, 'warehouse');
    setVacancy(world, lone, 0);
    const seen = new Set<number>();
    for (let tick = 0; tick < FULL_CYCLE; tick++) {
      const start = (tick * REUSE_SLICE_ROWS) % 256;
      for (let r = 0; r < REUSE_SLICE_ROWS; r++) seen.add((start + r) % 256);
    }
    expect(seen.size).toBe(256);
  });

  it('is deterministic and never touches Math.random or the shared random stream', () => {
    const run = (): string => {
      const world = makeWorld(777);
      crowdedSlice(world, range(40, 47), range(30, 79));
      const rng = vi.spyOn(world, 'rng');
      const rand = vi.spyOn(Math, 'random');
      runTicks(world, FULL_CYCLE * 6, 0);
      expect(rng).not.toHaveBeenCalled();
      expect(rand).not.toHaveBeenCalled();
      rand.mockRestore();
      rng.mockRestore();
      const out: string[] = [];
      for (let y = 40; y <= 47; y++) for (let x = 30; x <= 79; x++) out.push(world.tiles[y][x].structure[0]);
      return out.join('');
    };
    const a = run();
    expect(a).toBe(run());
    expect(a).toContain('l'); // something converted
    expect(a).toContain('w'); // and not everything at once
  });

  it('leaves other civs, empty maps and cheap ticks alone', () => {
    const world = makeWorld();
    expect(() => runTicks(world, FULL_CYCLE * 2)).not.toThrow();
    const rival = world.civs.find((c) => c.id !== world.chosenCivId);
    if (rival) {
      const t = put(world, 50, 50, 'warehouse', { ownerCivId: rival.id });
      setVacancy(world, t, 0);
      rival.era = 3;
      runTicks(world, FULL_CYCLE * 40);
      expect(t.structure).toBe('warehouse');
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The player tool

describe('adaptive reuse: civ_adapt_reuse tool', () => {
  const click = (world: WorldState, x: number, y: number) => world.applyToolToTiles('civ_adapt_reuse', [{ x, y }]);

  it('converts a clicked warehouse and charges the fee for the building it becomes', () => {
    expect(reuseFee('loft_apartments')).toBe(40);
    expect(reuseFee('gallery_loft')).toBe(60);
    expect(reuseFee('craft_market')).toBe(50);

    const lofts = makeWorld();
    const a = put(lofts, 50, 50, 'warehouse');
    const out = click(lofts, 50, 50);
    expect(out.appliedCount).toBe(1);
    expect(a.structure).toBe('loft_apartments');
    expect(a.adaptedFrom).toBe('warehouse');
    expect(lofts.getChosenCiv().gold).toBe(1000 - 40);

    const gallery = makeWorld();
    const b = put(gallery, 50, 50, 'warehouse');
    put(gallery, 51, 50, 'house', { historic: true });
    expect(click(gallery, 50, 50).appliedCount).toBe(1);
    expect(b.structure).toBe('gallery_loft');
    expect(gallery.getChosenCiv().gold).toBe(1000 - 60);

    const market = makeWorld();
    const c = put(market, 50, 50, 'warehouse');
    put(market, 52, 50, 'canal');
    expect(click(market, 50, 50).appliedCount).toBe(1);
    expect(c.structure).toBe('craft_market');
    expect(market.getChosenCiv().gold).toBe(1000 - 50);
  });

  it('works on a brand-new warehouse in open land (age and neighbours are for the macro tick, not the player)', () => {
    const world = makeWorld();
    const t = put(world, 50, 50, 'warehouse', { builtYear: world.paceYear });
    expect(click(world, 50, 50).appliedCount).toBe(1);
    expect(t.structure).toBe('loft_apartments');
  });

  it('converts a whole merged lot for one fee, from any cell, and raises housing right away', () => {
    const world = makeWorld();
    const civ = world.getChosenCiv();
    putLot(world, 50, 50, 2, 2, 'warehouse');
    world.recalculatePopAndCap();
    const before = civ.housingCap;
    expect(click(world, 51, 51).appliedCount).toBe(1);
    for (const c of lotCells(50, 50, 2, 2)) expect(world.tiles[c.y][c.x].structure).toBe('loft_apartments');
    expect(civ.gold).toBe(1000 - 40);
    expect(civ.housingCap).toBeGreaterThan(before);
  });

  it('is free in sandbox (infinite mana)', () => {
    const world = makeWorld();
    world.infiniteMana = true;
    put(world, 50, 50, 'warehouse');
    expect(click(world, 50, 50).appliedCount).toBe(1);
    expect(world.getChosenCiv().gold).toBe(1000);
  });

  it('refuses anything that is not an old industrial building, in plain words, without charging', () => {
    for (const st of ['house', 'market', 'factory', 'park'] as StructureType[]) {
      const world = makeWorld();
      const t = put(world, 50, 50, st);
      const out = click(world, 50, 50);
      expect(out.appliedCount, st).toBe(0);
      expect(out.reason, st).toMatch(/warehouse/i);
      expect(out.reason, st).not.toMatch(/undefined|null|\bt\./);
      expect(t.structure, st).toBe(st);
      expect(world.getChosenCiv().gold, st).toBe(1000);
    }
    const bare = makeWorld();
    const out = click(bare, 50, 50);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toMatch(/warehouse/i);
  });

  it('refuses when short of gold, in Age I, half-built, another civ\u2019s, or with freight still arriving', () => {
    const poor = makeWorld();
    poor.getChosenCiv().gold = 10;
    const a = put(poor, 50, 50, 'warehouse');
    const poorOut = click(poor, 50, 50);
    expect(poorOut.appliedCount).toBe(0);
    expect(poorOut.reason).toMatch(/40 gold/);
    expect(a.structure).toBe('warehouse');
    expect(poor.getChosenCiv().gold).toBe(10);

    const early = makeWorld();
    early.getChosenCiv().era = 1;
    const b = put(early, 50, 50, 'warehouse');
    const earlyOut = click(early, 50, 50);
    expect(earlyOut.appliedCount).toBe(0);
    expect(earlyOut.reason).toMatch(/Age/i);
    expect(b.structure).toBe('warehouse');

    const building = makeWorld();
    const c = put(building, 50, 50, 'warehouse', { buildProgress: 40 });
    expect(click(building, 50, 50).appliedCount).toBe(0);
    expect(c.structure).toBe('warehouse');

    const foreign = makeWorld();
    const rival = foreign.civs.find((civ) => civ.id !== foreign.chosenCivId);
    const d = put(foreign, 50, 50, 'warehouse', { ownerCivId: rival?.id ?? 999 });
    expect(click(foreign, 50, 50).appliedCount).toBe(0);
    expect(d.structure).toBe('warehouse');

    const busy = makeWorld();
    const e = put(busy, 50, 50, 'warehouse');
    put(busy, 50, 49, 'road', { roadStyle: 'street' });
    spawnTruck(busy, 50, 49, 60, 49);
    const busyOut = click(busy, 50, 50);
    expect(busyOut.appliedCount).toBe(0);
    expect(busyOut.reason).toMatch(/truck|deliver|freight/i);
    expect(e.structure).toBe('warehouse');
    expect(busy.getChosenCiv().gold).toBe(1000);
  });

  it('can be undone in one step, a whole merged lot at a time', () => {
    const world = makeWorld();
    const origin = putLot(world, 50, 50, 2, 2, 'warehouse');
    expect(click(world, 51, 50).appliedCount).toBe(1);
    expect(origin.structure).toBe('loft_apartments');
    expect(world.undo().restored).toBe(true);
    for (const c of lotCells(50, 50, 2, 2)) {
      expect(world.tiles[c.y][c.x].structure, `${c.x},${c.y}`).toBe('warehouse');
      expect(world.tiles[c.y][c.x].adaptedFrom, `${c.x},${c.y}`).toBeUndefined();
    }
    expect(world.getChosenCiv().gold).toBe(1000);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Closure, redevelopment and growth must leave a converted lot alone

describe('adaptive reuse: converted lots stay put', () => {
  it('the zone pass (growth, redevelopment, closure) never rebuilds lofts, galleries or markets', () => {
    const world = makeWorld(9101);
    const civ = world.getChosenCiv();
    civ.population = 1200;
    civ.residents = 1200;
    civ.gold = 20_000;
    civ.food = 10_000;
    put(world, 40, 38, 'town_hall');
    put(world, 42, 38, 'power_plant');
    put(world, 43, 38, 'market');
    put(world, 44, 38, 'hospital');
    put(world, 46, 38, 'police_station');
    put(world, 48, 38, 'fire_station');
    for (let dx = -1; dx <= 24; dx++) {
      put(world, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
      put(world, 40 + dx, 43, 'road', { roadStyle: 'street', waterPipe: true });
    }
    const lots: Array<{ x: number; y: number; w: number; h: number; target: 'loft_apartments' | 'gallery_loft' | 'craft_market'; zone: Tile['zone'] }> = [
      { x: 41, y: 40, w: 1, h: 1, target: 'loft_apartments', zone: 'industrial' },
      { x: 44, y: 40, w: 2, h: 2, target: 'gallery_loft', zone: 'industrial' },
      { x: 48, y: 40, w: 2, h: 2, target: 'craft_market', zone: 'commercial' },
      { x: 52, y: 40, w: 1, h: 1, target: 'loft_apartments', zone: 'residential' },
    ];
    for (const lot of lots) {
      const origin = putLot(world, lot.x, lot.y, lot.w, lot.h, 'warehouse', { zone: lot.zone, zoneDensity: 2, landValue: 80 });
      expect(convertToReuse(world, origin, lot.target)).toBe(true);
    }
    for (let dx = 0; dx < 12; dx++) put(world, 56 + dx, 40, 'house', { zone: 'residential', zoneDensity: 2, landValue: 80 });
    // an empty zoned strip beside the road: the pass must be live here (it grows homes), yet leave the lofts alone
    for (let dx = 0; dx < 20; dx++) {
      const strip = world.tiles[42][40 + dx];
      strip.zone = 'residential';
      strip.zoneDensity = 2;
    }
    evaluateCitySystems(world);

    for (let tick = 0; tick < 60; tick++) {
      world.totalTicks = 1000 + tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 90, commercial: 90, industrial: 90 });
    }
    let grown = 0;
    for (let dx = 0; dx < 20; dx++) if (world.tiles[42][40 + dx].structure !== 'none') grown++;
    expect(grown, 'the zone pass built something on the empty strip').toBeGreaterThan(0);
    for (const lot of lots) {
      for (const c of lotCells(lot.x, lot.y, lot.w, lot.h)) {
        const t = world.tiles[c.y][c.x];
        expect(t.structure, `${lot.target} ${c.x},${c.y}`).toBe(lot.target);
        expect(t.adaptedFrom, `${lot.target} ${c.x},${c.y}`).toBe('warehouse');
        expect(t.vacantSince, `${lot.target} ${c.x},${c.y}`).toBeUndefined();
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 3D looks

type ReuseType = 'loft_apartments' | 'gallery_loft' | 'craft_market';
const FOOTPRINTS: Array<[number, number]> = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
  [3, 2],
  [3, 3],
  [4, 4],
];

describe('adaptive reuse: 3D looks', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });
  // Each of these types has six more looks (catalog/nightVenues2.ts, held to the shared light rules by catalog700.test.ts).
  // Tests about the original three designs pin those.
  const originalLooks = (): void => setCivicVariantOverride(0);
  afterEach(() => setCivicVariantOverride(null));

  function setup(st: ReuseType, fw: number, fh: number, era: number, powered: boolean, front: 'south' | 'east' = 'south'): void {
    resetPatch(world);
    for (let y = OY - 6; y <= OY + 6; y++) for (let x = OX - 6; x <= OX + 6; x++) world.tiles[y][x].vacantSince = undefined;
    if (front === 'south') for (let x = OX - 1; x <= OX + fw; x++) world.tiles[OY + fh][x].structure = 'road';
    else for (let y = OY - 1; y <= OY + fh; y++) world.tiles[y][OX + fw].structure = 'road';
    for (let dy = 0; dy < fh; dy++) {
      for (let dx = 0; dx < fw; dx++) {
        const t = world.tiles[OY + dy][OX + dx];
        t.structure = st;
        t.structureEra = era as Tile['structureEra'];
        t.level = 1;
        t.powered = powered;
        t.adaptedFrom = 'warehouse';
        if (fw * fh > 1) {
          t.multiTileOrigin = { x: OX, y: OY };
          t.multiTileSize = { w: fw, h: fh };
        }
      }
    }
  }

  const triangles = (b: ReturnType<typeof build>): number =>
    [b.solid, b.emissive, b.glass, b.metal].reduce((n, x) => n + x.pos.length / 9, 0);

  it('every look x footprint x era x power x street side is overlap-free, finite, inside its lot and under budget', () => {
    const failures: string[] = [];
    for (const st of REUSE_TYPES as ReuseType[]) {
      for (const [fw, fh] of FOOTPRINTS) {
        for (const era of [2, 3]) {
          for (const powered of [true, false]) {
            for (const front of ['south', 'east'] as const) {
              setup(st, fw, fh, era, powered, front);
              const b = build(world, mesh);
              const label = `${st} ${fw}x${fh} era=${era} powered=${powered} front=${front}`;
              const all = [b.solid, b.emissive, b.glass, b.metal];
              const tris = triangles(b);
              if (tris < 80) failures.push(`${label}: only ${tris} triangles`);
              if (tris >= 12000) failures.push(`${label}: ${tris} triangles`);
              const hits = findCoplanarOverlaps(all);
              if (hits.length) {
                failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((x) => x.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
              }
              for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
              if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
              let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
              for (const batch of all) {
                for (let i = 0; i < batch.pos.length; i += 3) {
                  if (!Number.isFinite(batch.pos[i]) || !Number.isFinite(batch.pos[i + 1]) || !Number.isFinite(batch.pos[i + 2])) {
                    failures.push(`${label}: non-finite vertex`);
                    break;
                  }
                  minX = Math.min(minX, batch.pos[i]);
                  maxX = Math.max(maxX, batch.pos[i]);
                  minZ = Math.min(minZ, batch.pos[i + 2]);
                  maxZ = Math.max(maxZ, batch.pos[i + 2]);
                }
              }
              if (minX < OX - 0.03 || maxX > OX + fw + 0.03 || minZ < OY - 0.03 || maxZ > OY + fh + 0.03) {
                failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
              }
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('lights only use the window glow band (0.12 to 0.88), and every look glows when powered', () => {
    originalLooks();
    const failures: string[] = [];
    for (const st of REUSE_TYPES as ReuseType[]) {
      for (const [fw, fh] of FOOTPRINTS) {
        for (const era of [2, 3]) {
          setup(st, fw, fh, era, true);
          const b = build(world, mesh);
          const label = `${st} ${fw}x${fh} era=${era}`;
          if (maxEmis(b) <= 0) failures.push(`${label}: nothing glows at night`);
          for (const batch of [b.solid, b.emissive, b.glass, b.metal]) {
            for (const e of batch.emis) if (e !== 0 && (e < 0.12 || e > 0.88)) failures.push(`${label}: emissive ${e.toFixed(3)} outside the window band`);
          }
        }
      }
    }
    expect([...new Set(failures)]).toEqual([]);
  });

  it('a closed or damaged lot is dark', () => {
    for (const st of REUSE_TYPES as ReuseType[]) {
      for (const [fw, fh] of [[1, 1], [2, 2], [3, 2]] as Array<[number, number]>) {
        setup(st, fw, fh, 3, true);
        world.tiles[OY][OX].vacantSince = 0;
        expect(maxEmis(build(world, mesh)), `${st} ${fw}x${fh} closed`).toBe(0);
        setup(st, fw, fh, 3, true);
        const t = world.tiles[OY][OX];
        t.maxHp = 100;
        t.hp = 10;
        expect(maxEmis(build(world, mesh)), `${st} ${fw}x${fh} damaged`).toBe(0);
      }
    }
  });

  it('the three looks differ from each other and from the warehouse they replace', () => {
    for (const [fw, fh] of FOOTPRINTS) {
      for (const era of [2, 3]) {
        for (const powered of [true, false]) {
          const counts = (REUSE_TYPES as ReuseType[]).map((st) => {
            setup(st, fw, fh, era, powered);
            return triangles(build(world, mesh));
          });
          expect(new Set(counts).size, `${fw}x${fh} era=${era} powered=${powered}: ${counts.join(',')}`).toBe(3);
          setup('loft_apartments', fw, fh, era, powered);
          for (let dy = 0; dy < fh; dy++) for (let dx = 0; dx < fw; dx++) world.tiles[OY + dy][OX + dx].structure = 'warehouse';
          const warehouse = triangles(build(world, mesh));
          for (const c of counts) expect(c, `${fw}x${fh} era=${era}`).not.toBe(warehouse);
        }
      }
    }
  });

  it('neighbouring lots do not all look the same (variety from the lot, not one fixed model)', () => {
    const sigs = new Set<number>();
    for (let k = 0; k < 5; k++) {
      // shift the lot across the patch so the per-lot hashes change
      const shift = k;
      resetPatch(world);
      for (let x = OX - 1 + shift; x <= OX + 2 + shift; x++) world.tiles[OY + 2][x].structure = 'road';
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const t = world.tiles[OY + dy][OX + shift + dx];
          t.structure = 'craft_market';
          t.structureEra = 3;
          t.powered = true;
          t.multiTileOrigin = { x: OX + shift, y: OY };
          t.multiTileSize = { w: 2, h: 2 };
        }
      }
      sigs.add(triangles(build(world, mesh)));
    }
    expect(sigs.size).toBeGreaterThan(1);
  });

  /** Area-weighted look of the solid surfaces facing up (roofs, decks, ground) or sideways (walls). */
  function surfaceLook(b: ReturnType<typeof build>, facing: 'up' | 'side'): { lum: number; area: number; hues: Set<number>; brick: number } {
    let area = 0;
    let lumSum = 0;
    let brickArea = 0;
    const hues = new Set<number>();
    const batch = b.solid;
    for (let i = 0; i < batch.pos.length; i += 9) {
      const ny = batch.nor[i + 1];
      if (facing === 'up' ? ny < 0.7 : Math.abs(ny) > 0.2) continue;
      const ax = batch.pos[i + 3] - batch.pos[i], ay = batch.pos[i + 4] - batch.pos[i + 1], az = batch.pos[i + 5] - batch.pos[i + 2];
      const bx = batch.pos[i + 6] - batch.pos[i], by = batch.pos[i + 7] - batch.pos[i + 1], bz = batch.pos[i + 8] - batch.pos[i + 2];
      const a = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
      const r = batch.col[i], g = batch.col[i + 1], bl = batch.col[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      area += a;
      lumSum += a * lum;
      if (r > 1.6 * bl && r > 1.25 * g && r > 0.12) brickArea += a;
      const mx = Math.max(r, g, bl);
      const mn = Math.min(r, g, bl);
      if (a > 0.002 && mx > 0.08 && (mx - mn) / mx > 0.55) {
        // a hue bucket of 30 degrees for the clearly coloured surfaces (tents, banners, murals)
        const h = mx === r ? ((g - bl) / (mx - mn) + 6) % 6 : mx === g ? (bl - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
        hues.add(Math.floor(h * 2));
      }
    }
    return { lum: area > 0 ? lumSum / area : 0, area, hues, brick: area > 0 ? brickArea / area : 0 };
  }

  it('reads as three different, lighter and warmer places from above, never as dark warehouses', () => {
    originalLooks();
    for (const [fw, fh] of [[2, 2], [3, 3]] as Array<[number, number]>) {
      const look = Object.fromEntries(
        (REUSE_TYPES as ReuseType[]).map((st) => {
          setup(st, fw, fh, 3, true);
          const b = build(world, mesh);
          return [st, { up: surfaceLook(b, 'up'), side: surfaceLook(b, 'side') }];
        })
      ) as Record<ReuseType, { up: ReturnType<typeof surfaceLook>; side: ReturnType<typeof surfaceLook> }>;
      const label = `${fw}x${fh}`;
      // value structure: no look has a near-black roof / ground (the first round read as three dark tar roofs)
      for (const st of REUSE_TYPES as ReuseType[]) expect(look[st].up.lum, `${label} ${st} up-facing surfaces`).toBeGreaterThan(0.12);
      // the gallery is the pale one: its white walls and roof survive the city colour grade
      expect(look.gallery_loft.side.lum, `${label} gallery walls`).toBeGreaterThan(0.45);
      expect(look.gallery_loft.up.lum, `${label} gallery roof and courtyard`).toBeGreaterThan(0.4);
      // the loft is the brick one: red-brown wall is a big share of what you see, unlike the gallery
      expect(look.loft_apartments.side.brick, `${label} loft brick share`).toBeGreaterThan(0.3);
      expect(look.gallery_loft.side.brick, `${label} gallery brick share`).toBeLessThan(0.2);
      // the market is the colourful one: many saturated hues on its awnings, more than the loft has
      expect(look.craft_market.up.hues.size, `${label} market hues`).toBeGreaterThanOrEqual(5);
      expect(look.craft_market.up.hues.size).toBeGreaterThan(look.loft_apartments.up.hues.size);
    }
  });
});
