/**
 * Grid battery storage (docs/plans/2026-12-19-clean-tech-megaprojects.md Task A1). Owned by agent A1.
 *
 * Each finished Battery Park holds BATTERY_YARD_MWH and moves at most BATTERY_MAX_MW in or out. One macro tick counts
 * as one hour of grid time, so a yard banks at most 300 MWh and releases at most 300 MWh per tick. Surplus power
 * (supply above demand) charges the yards; a shortfall is served from them. The round trip keeps
 * BATTERY_EFFICIENCY of the energy: charging stores every MWh offered, discharging costs 1 / 0.85 MWh of storage per
 * MWh delivered, so a yard can never give back more than it took in.
 *
 * Save / replay: `evaluateCitySystems` calls `stepGridStorage` on every pass, and a world tick runs several passes
 * (placement, load, the tick itself). The step is therefore idempotent per `ctx.totalTicks`: the first call in a tick
 * remembers the stored energy it started from (`civ.gridStorageBaseMwh`, tick in `civ.gridStorageTick`, both saved
 * with the civ) and every repeat call in that tick redoes the step from that base, so only the last pass counts and
 * a save loaded mid-tick does not charge twice. No rng, no Math.random, no year or month reads.
 */
import { MAP_SIZE } from '../../types.ts';
import type { Civilization, Tile, WorldContext } from '../../types.ts';
import { isMultiTilePrimary } from '../constants.ts';

/** Energy one finished Battery Park holds. */
export const BATTERY_YARD_MWH = 600;
/** Most one Battery Park can charge or discharge at once. */
export const BATTERY_MAX_MW = 300;
/** Share of the energy put in that comes back out. */
export const BATTERY_EFFICIENCY = 0.85;
/** A macro tick is one hour of grid time (MW x 1 h = MWh). */
const HOURS_PER_TICK = 1;
/** A yard works once it is this built, the same bar the power plants use. */
const FINISHED_PROGRESS = 80;
/** Stored energy below this is a rounding crumb, not charge. */
const EMPTY_EPS = 1e-9;

// ---- Finding the yards ----

interface YardCache {
  tiles: Tile[][];
  version: number;
  tick: number;
  yards: Tile[];
}

/**
 * Battery Park primary tiles by world, valid for one tick and one tile-edit version. The city pass asks for the yard
 * count once per civ per pass; walking all 65k tiles each time would cost about a millisecond a civ, so the walk
 * happens once per tick or whenever the engine reports a tile edit (`structureDirtyVersion`). Ownership and
 * construction are re-read from the live tile on every call, so a yard that finishes or changes hands is seen at once.
 * A bare context with no dirty counter is never cached.
 */
const YARD_CACHE = new WeakMap<object, YardCache>();

function dirtyVersion(ctx: WorldContext): number | undefined {
  const c = ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number };
  return c.structureDirtyVersion ?? c.renderDirtyVersion;
}

/**
 * `scanTiles`, when the caller has it, is a row-major list holding every built tile of the grid: walked instead of it.
 */
function yardTiles(ctx: WorldContext, scanTiles?: readonly Tile[]): Tile[] {
  const tick = ctx.totalTicks ?? 0;
  const version = dirtyVersion(ctx);
  const hit = YARD_CACHE.get(ctx);
  if (hit && version !== undefined && hit.tiles === ctx.tiles && hit.version === version && hit.tick === tick) {
    return hit.yards;
  }
  const yards: Tile[] = [];
  const consider = (t: Tile): void => {
    if (t.structure === 'battery_park' && isMultiTilePrimary(t)) yards.push(t);
  };
  if (scanTiles) {
    for (const t of scanTiles) consider(t);
  } else {
    const rows = Math.min(MAP_SIZE, ctx.tiles.length);
    for (let y = 0; y < rows; y++) {
      const row = ctx.tiles[y];
      const cols = Math.min(MAP_SIZE, row.length);
      for (let x = 0; x < cols; x++) consider(row[x]);
    }
  }
  if (version !== undefined) YARD_CACHE.set(ctx, { tiles: ctx.tiles, version, tick, yards });
  return yards;
}

/**
 * Forgets the cached yard list for `ctx`. The engine's own placement and demolition already invalidate it; only code
 * that writes `battery_park` tiles straight into `ctx.tiles` (tests, scenario seeding) needs this afterwards.
 */
export function invalidateGridStorageCache(ctx: WorldContext): void {
  YARD_CACHE.delete(ctx);
}

/** Finished Battery Parks the civ owns. */
export function countBatteryYards(ctx: WorldContext, civ: Civilization, scanTiles?: readonly Tile[]): number {
  const yards = yardTiles(ctx, scanTiles);
  let n = 0;
  for (let i = 0; i < yards.length; i++) {
    const t = yards[i];
    if (
      t.structure === 'battery_park' &&
      t.ownerCivId === civ.id &&
      t.buildProgress >= FINISHED_PROGRESS &&
      isMultiTilePrimary(t)
    ) {
      n++;
    }
  }
  return n;
}

/** Total MWh the civ's finished battery parks can hold. */
export function storageCapacityMwh(ctx: WorldContext, civ: Civilization): number {
  return countBatteryYards(ctx, civ) * BATTERY_YARD_MWH;
}

/** Most MW the civ's finished battery parks can move in or out at once. */
export function storageMaxMw(ctx: WorldContext, civ: Civilization): number {
  return countBatteryYards(ctx, civ) * BATTERY_MAX_MW;
}

// ---- The step ----

/** A usable amount of energy or power: finite and never negative; +Infinity reads as "more than any yard can use". */
function sane(v: unknown): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return 0;
  if (v === Number.POSITIVE_INFINITY) return 1e9;
  if (!Number.isFinite(v) || v < 0) return 0;
  return v;
}

/**
 * What this module last wrote into `civ.gridStorageMwh`, per civ (not saved). A repeat call in the same tick finds it
 * differs from the civ's value only if something outside changed the stored energy in between; that change then
 * becomes the new starting point instead of being thrown away.
 */
const LAST_WRITTEN = new WeakMap<Civilization, { tick: number; mwh: number }>();

/**
 * One macro tick of storage: charge from surplus (`supplyMw - demandMw > 0`) or discharge into a deficit.
 * Returns the extra MW delivered to the grid and the new stored energy (also written to `civ.gridStorageMwh`).
 * Safe to call any number of times in one tick (see the file comment); with no yards the stored energy is 0.
 */
export function stepGridStorage(
  ctx: WorldContext,
  civ: Civilization,
  supplyMw: number,
  demandMw: number,
  /** Row-major list holding every built tile, when the caller has it: saves a whole-map walk. */
  scanTiles?: readonly Tile[]
): { servedMw: number; storedMwh: number } {
  const tick = ctx.totalTicks ?? 0;
  const yards = countBatteryYards(ctx, civ, scanTiles);
  const hasState =
    civ.gridStorageMwh !== undefined || civ.gridStorageBaseMwh !== undefined || civ.gridStorageTick !== undefined;
  // Most civs never build a yard: leave them (and their saves) untouched.
  if (yards === 0 && !hasState) return { servedMw: 0, storedMwh: 0 };

  // Where this tick starts: the saved base on a repeat call, the stored energy otherwise.
  let base: number;
  const last = LAST_WRITTEN.get(civ);
  const editedSinceLastStep = last !== undefined && last.tick === tick && last.mwh !== civ.gridStorageMwh;
  if (civ.gridStorageTick === tick && civ.gridStorageBaseMwh !== undefined && !editedSinceLastStep) {
    base = sane(civ.gridStorageBaseMwh);
  } else {
    base = sane(civ.gridStorageMwh);
  }
  civ.gridStorageTick = tick;
  civ.gridStorageBaseMwh = base;

  const capacity = yards * BATTERY_YARD_MWH;
  const maxMw = yards * BATTERY_MAX_MW;
  const start = Math.min(base, capacity);
  const gap = sane(demandMw) - sane(supplyMw); // > 0 is a shortfall, < 0 a surplus
  let stored = start;
  let served = 0;
  if (gap < 0) {
    const room = (capacity - start) / HOURS_PER_TICK;
    stored = start + Math.min(-gap, maxMw, room) * HOURS_PER_TICK;
  } else if (gap > 0) {
    const energyMw = (start * BATTERY_EFFICIENCY) / HOURS_PER_TICK; // what the charge on hand can deliver
    const availMw = Math.min(maxMw, energyMw);
    served = Math.min(gap, availMw);
    stored = served >= energyMw ? 0 : start - (served * HOURS_PER_TICK) / BATTERY_EFFICIENCY;
  }
  stored = Math.min(capacity, stored);
  if (!(stored > EMPTY_EPS)) stored = 0;
  if (!(served > 0)) served = 0;

  civ.gridStorageMwh = stored;
  LAST_WRITTEN.set(civ, { tick, mwh: stored });
  return { servedMw: served, storedMwh: stored };
}
