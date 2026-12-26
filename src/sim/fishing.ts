/**
 * [feat-resource-deposits-fish-game] Fish shoals: the shared numbers and the pure helpers.
 *
 * A shoal is a `'fish'` deposit on a shallow-water tile at sea level. `resourceAmount` is the shoal's stock (0 to
 * `FISH_TILE_FULL`); a shoal fished down to nothing keeps its node and refills, so the node never clears at zero. It
 * is only ever cleared when its water stops being shallow water (raised, filled, converted).
 *
 * Nothing in the game needs fish: boats that find a shoal earn extra food on top of what they always paid.
 */
import { MAP_SIZE, type Civilization, type Season, type StructureType, type Tile, type UnitAgent, type WorldContext } from '../types.ts';
import { eraWeight, getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { isNavigableWater, isRoadPassable } from './maritime.ts';
import { peekRealtimeStructureCensus, type StructureCensus } from './structureCensus.ts';
import { fishingSeasonFactor } from './seasons.ts';

/**
 * Narrow typed constants for Phase 4 structures (`fishing_wharf`, `cannery`) so this module compiles cleanly before
 * and after `StructureType` includes them in `src/types.ts`.
 */
export const FISHING_WHARF_STRUCTURE = 'fishing_wharf' as StructureType;
export const CANNERY_STRUCTURE = 'cannery' as StructureType;

export const isFishingWharf = (st: string): boolean => st === 'fishing_wharf';
export const isCannery = (st: string): boolean => st === 'cannery';
/** Coastal hubs that launch and anchor fishing boats (`dock` and dedicated `fishing_wharf`). */
export const isFishingHub = (st: string): boolean => st === 'dock' || st === 'fishing_wharf';
/** Coastal harbors/wharves capable of landing catch to supply nearby canneries. */
export const isLandingHarbor = (st: string): boolean =>
  st === 'dock' ||
  st === 'fishing_wharf' ||
  st === 'poseidon_harbor' ||
  st === 'cargo_seaport' ||
  st === 'cargo_quay';

/** Stock of a full shoal tile. */
export const FISH_TILE_FULL = 60;
/** A catch smaller than this is not worth the trip: the shoal is left to refill. */
export const FISH_MIN_CATCH = 3;
/** How far (tiles, from the water beside a finished dock) a boat looks for a shoal. */
export const FISH_REACH = 16;
/** One stock refills on every shoal tile this many ticks. */
export const FISH_REGROW_TICKS = 6;
/** Dedicated Fishing Wharf: stronger boat cap, catch multiplier, coastal reach, and direct raw haul. */
export const FISHING_WHARF_BOAT_CAP = 2;
export const FISHING_WHARF_CATCH_MULT = 1.5;
export const FISHING_WHARF_REACH = 20;
export const FISHING_WHARF_BASE_RAW_CATCH = 2.4;
/** Cannery: supply reach (Manhattan tiles), preserved seafood food multiplier, and export gold per raw food. */
export const CANNERY_SUPPLY_RANGE = 24;
export const CANNERY_FOOD_MULTIPLIER = 1.6;
export const CANNERY_EXPORT_GOLD_PER_FOOD = 0.55;
/** Cadence (macro ticks) for seasonal shoal migration steps. */
export const FISH_MIGRATION_INTERVAL_TICKS = 12;

export function fishingHubBoatCap(st: string): number {
  return isFishingWharf(st) ? FISHING_WHARF_BOAT_CAP : 1;
}

export function fishingHubReach(st: string): number {
  return isFishingWharf(st) ? FISHING_WHARF_REACH : FISH_REACH;
}

/** Deterministic integer hash in [0, 1] (zero Math.random, no circular import from mapGen.ts). */
function fishHash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * True when the tile is a live shoal: a `fish` node on shallow water at elevation 0. A `fish` node anywhere else (land,
 * deep water, raised ground) is a stray, and is inert: nothing reads it and a load drops it.
 */
export function isFishShoal(t: Tile): boolean {
  return t.resourceNode === 'fish' && t.terrain === 'water' && t.elevation === 0;
}

/**
 * The shoal's stock held to `0..FISH_TILE_FULL` (an unreadable stock counts as empty, so a shoal refills from 0).
 * On purpose unlike the load sanitiser (engine.ts): a live NaN means "nothing to catch", a damaged saved stock loads full.
 */
export function fishStock(t: Tile): number {
  const n = t.resourceAmount;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(FISH_TILE_FULL, n));
}

/** Take a fish node off a tile whose water is no longer shallow water (raised, filled, converted). Other deposits stay. */
export function clearFishNode(t: Tile): void {
  if (t.resourceNode === 'fish') {
    t.resourceNode = 'none';
    t.resourceAmount = 0;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The fishing trip (the player's Harbor Dock boats). See units.ts `stepFishingBoat`.
// ---------------------------------------------------------------------------------------------------------------------

/** A player boat this close (tiles) to a finished dock of its civ takes the nearest one as the origin of its trip. */
export const DOCK_ORIGIN_RANGE = 10;
/** The player's spawner counts the boats this close (tiles) to each dock's water and launches at the emptiest dock. */
export const DOCK_SPREAD_RANGE = 8;
/** A shoal nearer than this to the dock's water is too close to be a trip (the same floor as a boat's random trip). */
export const SHOAL_MIN_DIST = 3.2;

/** Every living civ's Harbor Dock boats can fish shoals (creating territorial competition over coastal shoals). */
export function civFishesShoals(_ctx: WorldContext, civ: Civilization): boolean {
  return Boolean(civ.isAlive);
}

/**
 * Food one boat takes from a shoal tile in a trip: 7 / 11 / 13 in Ages I / II / III for a generic dock
 * (before the tile's stock caps it). A dedicated `fishing_wharf` multiplies catch by FISHING_WHARF_CATCH_MULT,
 * and an optional seasonal migration multiplier scales yield smoothly by season & latitude.
 */
export function fishCatchFor(era: number, hubStructure?: string, seasonalMult?: number): number {
  const base = 5 + 2 * eraWeight(era);
  const wharfBoost = hubStructure && isFishingWharf(hubStructure) ? FISHING_WHARF_CATCH_MULT : 1;
  const seasonBoost = seasonalMult !== undefined && Number.isFinite(seasonalMult) ? Math.max(0.25, seasonalMult) : 1;
  if (wharfBoost === 1 && seasonBoost === 1) return base;
  return Math.max(1, Math.round(base * wharfBoost * seasonBoost));
}

/**
 * True when a boat sailing in a straight line between the centres of tiles (ax, ay) and (bx, by) stays on navigable
 * water the whole way. Boats have no pathfinding: `moveUnit` steps them straight at the target and stops them at the
 * first tile that is not `isNavigableWater`. So this is the boats' own reach rule. It walks every tile the segment
 * touches (a segment through a tile corner needs both side tiles), so a shoal in a pond, a lake or behind a headland
 * is never a target, and the boat's way back along the same line is clear too.
 */
export function waterLineClear(tiles: Tile[][], ax: number, ay: number, bx: number, by: number): boolean {
  const nav = (x: number, y: number): boolean => isNavigableWater(tiles[y]?.[x]);
  let x = ax;
  let y = ay;
  if (!nav(x, y)) return false;
  const nx = Math.abs(bx - ax);
  const ny = Math.abs(by - ay);
  const sx = Math.sign(bx - ax);
  const sy = Math.sign(by - ay);
  for (let ix = 0, iy = 0; ix < nx || iy < ny; ) {
    const decision = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
    if (decision === 0) {
      if (!nav(x + sx, y) || !nav(x, y + sy)) return false;
      x += sx;
      y += sy;
      ix++;
      iy++;
    } else if (decision < 0) {
      x += sx;
      ix++;
    } else {
      y += sy;
      iy++;
    }
    if (!nav(x, y)) return false;
  }
  return true;
}

/** The water a boat launches from beside a dock: the same tile `findBuildSiteNearDockWater` (civAi.ts) picks. */
function dockWater(tiles: Tile[][], dock: Tile): Tile | null {
  if (isNavigableWater(dock)) return dock;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const w = tiles[dock.y + dy]?.[dock.x + dx];
    if (w && isNavigableWater(w)) return w;
  }
  return null;
}

function isFinishedDockOf(t: Tile, civ: Civilization): boolean {
  return isFishingHub(t.structure) && t.ownerCivId === civ.id && t.buildProgress >= 100;
}

/** A shoal tile a boat can work: a live shoal with nothing built on it. */
function isFishableShoal(t: Tile): boolean {
  return isFishShoal(t) && t.structure === 'none';
}

/**
 * Per realtime structure census: the census' dock/fishing_wharf tiles (row-major), and the reach of each hub's water.
 * The census is walked again whenever a structure can have changed (placement, a macro tick, a new map, or its age
 * bound), and this cache goes with it. A shoal's reach counts any stock, so fishing it down never changes the answer.
 * The census is peeked, never walked here (a boat steps mid-frame, after drawbridges may have marked tiles dirty);
 * every hub predicate is re-read from the live tile.
 */
interface FishCensusCache {
  docks: Tile[];
  reach: Map<number, number | null>;
}
const fishCaches = new WeakMap<StructureCensus, FishCensusCache>();
const lastFishCacheByCtx = new WeakMap<WorldContext, FishCensusCache>();

interface WharfFallbackCache {
  tiles: Tile[][];
  dirtyVersion: number | undefined;
  wharves: Tile[];
}
const wharfFallbackCaches = new WeakMap<WorldContext, WharfFallbackCache>();

function getWharfFallbackList(ctx: WorldContext): Tile[] {
  const dirtyVersion =
    (ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number }).structureDirtyVersion ??
    (ctx as { renderDirtyVersion?: number }).renderDirtyVersion;
  const hit = wharfFallbackCaches.get(ctx);
  if (hit && hit.tiles === ctx.tiles && hit.dirtyVersion === dirtyVersion) {
    return hit.wharves;
  }
  const wharves: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (isFishingWharf(t.structure)) wharves.push(t);
    }
  }
  wharfFallbackCaches.set(ctx, { tiles: ctx.tiles, dirtyVersion, wharves });
  return wharves;
}

function fishCache(ctx: WorldContext): FishCensusCache {
  const census = peekRealtimeStructureCensus(ctx);
  let c = fishCaches.get(census);
  if (!c) {
    const docks = census.candidates.filter((t) => isFishingHub(t.structure));
    // Cached fallback for fishing_wharf tiles until `structureCensus.ts` CENSUS_STRUCTURES includes 'fishing_wharf'.
    let hasWharfInCensus = false;
    for (let i = 0; i < docks.length; i++) {
      if (isFishingWharf(docks[i].structure)) {
        hasWharfInCensus = true;
        break;
      }
    }
    if (!hasWharfInCensus) {
      const extra = getWharfFallbackList(ctx);
      if (extra.length > 0) {
        for (let i = 0; i < extra.length; i++) docks.push(extra[i]);
        docks.sort((a, b) => a.y - b.y || a.x - b.x);
      }
    }
    c = { docks, reach: new Map() };
    fishCaches.set(census, c);
  }
  lastFishCacheByCtx.set(ctx, c);
  return c;
}

/**
 * The water beside the nearest finished dock or fishing_wharf of `civ` within `maxDist` of (x, y) (distance to the
 * hub tile's centre; ties go to scan order), or null. Reads the structure census' hub list, not the map.
 */
export function nearestFinishedDock(
  ctx: WorldContext,
  civ: Civilization,
  x: number,
  y: number,
  maxDist: number
): { x: number; y: number } | null {
  let best: Tile | null = null;
  let bestD = Infinity;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const d = Math.hypot(t.x + 0.5 - x, t.y + 0.5 - y);
    if (d > maxDist || d >= bestD) continue;
    const w = dockWater(ctx.tiles, t);
    if (!w) continue;
    best = w;
    bestD = d;
  }
  return best ? { x: best.x, y: best.y } : null;
}

function scanReach(ctx: WorldContext, x: number, y: number, reach: number): number | null {
  let best = Infinity;
  const r = reach;
  for (let ty = Math.max(0, y - r); ty <= Math.min(MAP_SIZE - 1, y + r); ty++) {
    const row = ctx.tiles[ty];
    for (let tx = Math.max(0, x - r); tx <= Math.min(MAP_SIZE - 1, x + r); tx++) {
      const t = row[tx];
      if (t.resourceNode !== 'fish' || !isFishableShoal(t)) continue;
      const d = Math.hypot(tx - x, ty - y);
      if (d < SHOAL_MIN_DIST || d > r || d >= best) continue;
      if (!waterLineClear(ctx.tiles, x, y, tx, ty)) continue;
      best = d;
    }
  }
  return Number.isFinite(best) ? best : null;
}

/**
 * Distance from water tile (x, y) to the nearest shoal a boat could sail to from there (any stock, nothing built on
 * it, 3.2 to `reach` tiles out, along clear water); null when there is none.
 */
export function nearestShoalDistance(ctx: WorldContext, x: number, y: number, reach: number = FISH_REACH): number | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return null;
  const cache = fishCache(ctx);
  const key = reach === FISH_REACH ? y * MAP_SIZE + x : -(y * MAP_SIZE + x + 1 + reach * MAP_SIZE * MAP_SIZE);
  const hit = cache.reach.get(key);
  if (hit !== undefined) return hit;
  const d = scanReach(ctx, x, y, reach);
  cache.reach.set(key, d);
  return d;
}

/** True when water tile (x, y) has a shoal in reach (see `nearestShoalDistance`). */
export function shoalsInReach(ctx: WorldContext, x: number, y: number, reach: number = FISH_REACH): boolean {
  return nearestShoalDistance(ctx, x, y, reach) !== null;
}

/** Finished docks and fishing wharves of `civ` with a shoal in reach of their water. */
export function docksNearShoals(ctx: WorldContext, civ: Civilization): number {
  let n = 0;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const w = dockWater(ctx.tiles, t);
    if (w && shoalsInReach(ctx, w.x, w.y, fishingHubReach(t.structure))) n++;
  }
  return n;
}

/** Total fishing boat capacity across finished fishing hubs (`dock` = 1, `fishing_wharf` = FISHING_WHARF_BOAT_CAP) with shoals in reach. */
export function fishingHubBoatCapacity(ctx: WorldContext, civ: Civilization): number {
  let cap = 0;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const w = dockWater(ctx.tiles, t);
    if (w && shoalsInReach(ctx, w.x, w.y, fishingHubReach(t.structure))) {
      cap += fishingHubBoatCap(t.structure);
    }
  }
  return cap;
}

/**
 * The water of the dock/fishing_wharf a boat fishes from on this trip, or null for today's trip (no finished hub of
 * its civ within DOCK_ORIGIN_RANGE, or no shoal in reach of that hub). Stateless, so boats from old saves fish too.
 */
export function boatOriginDock(ctx: WorldContext, civ: Civilization, boat: UnitAgent): { x: number; y: number } | null {
  if (!civFishesShoals(ctx, civ)) return null;
  let ax = boat.x;
  let ay = boat.y;
  if (boat.state === 'return') {
    ax = boat.tx;
    ay = boat.ty;
  } else if (boat.state !== 'idle' && boat.lastPayoutX !== undefined && boat.lastPayoutY !== undefined) {
    ax = boat.lastPayoutX;
    ay = boat.lastPayoutY;
  }
  let bestHub: Tile | null = null;
  let bestWater: Tile | null = null;
  let bestD = Infinity;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const d = Math.hypot(t.x + 0.5 - ax, t.y + 0.5 - ay);
    if (d > DOCK_ORIGIN_RANGE || d >= bestD) continue;
    const w = dockWater(ctx.tiles, t);
    if (!w) continue;
    bestHub = t;
    bestWater = w;
    bestD = d;
  }
  if (!bestHub || !bestWater || !shoalsInReach(ctx, bestWater.x, bestWater.y, fishingHubReach(bestHub.structure))) {
    return null;
  }
  return { x: bestWater.x, y: bestWater.y };
}

/**
 * The shoal tile a boat at water tile (fromX, fromY) should fish: stock at least FISH_MIN_CATCH, nothing built on it,
 * 3.2 to `reach` tiles out along clear water. Higher stock first, then nearer, then scan order. Null when every
 * shoal in reach is below the minimum catch (or there is none).
 */
export function findShoalFor(ctx: WorldContext, fromX: number, fromY: number, reach: number = FISH_REACH): Tile | null {
  let best: Tile | null = null;
  let bestStock = -1;
  let bestD = Infinity;
  const r = reach;
  for (let ty = Math.max(0, fromY - r); ty <= Math.min(MAP_SIZE - 1, fromY + r); ty++) {
    const row = ctx.tiles[ty];
    for (let tx = Math.max(0, fromX - r); tx <= Math.min(MAP_SIZE - 1, fromX + r); tx++) {
      const t = row[tx];
      if (t.resourceNode !== 'fish' || !isFishableShoal(t)) continue;
      const stock = fishStock(t);
      if (stock < FISH_MIN_CATCH || stock < bestStock) continue;
      const d = Math.hypot(tx - fromX, ty - fromY);
      if (d < SHOAL_MIN_DIST || d > r) continue;
      if (stock === bestStock && d >= bestD) continue;
      if (!waterLineClear(ctx.tiles, fromX, fromY, tx, ty)) continue;
      best = t;
      bestStock = stock;
      bestD = d;
    }
  }
  return best;
}

/** Takes one boat's catch off a shoal tile and returns it: `min(stock, fishCatchFor(era, hubStructure, seasonalMult))`, never below 0. The node stays. */
export function takeCatch(tile: Tile, era: number, hubStructure?: string, seasonalMult?: number): number {
  if (tile.resourceNode !== 'fish') return 0;
  const stock = fishStock(tile);
  const caught = Math.min(stock, fishCatchFor(era, hubStructure, seasonalMult));
  tile.resourceAmount = stock - caught;
  return caught;
}

/**
 * The water a new boat launches from: the finished dock or fishing_wharf with the lowest boat load (`boats / cap`)
 * within DOCK_SPREAD_RANGE of its water (ties: scan order). With `onlyNearShoals`, only hubs with a shoal in reach.
 * Null when there is no such hub (the caller falls back to today's first-dock choice).
 */
export function pickBoatDockWater(ctx: WorldContext, civ: Civilization, onlyNearShoals: boolean): Tile | null {
  let best: Tile | null = null;
  let bestLoad = Infinity;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const w = dockWater(ctx.tiles, t);
    if (!w || (onlyNearShoals && !shoalsInReach(ctx, w.x, w.y, fishingHubReach(t.structure)))) continue;
    let boats = 0;
    for (const u of ctx.units) {
      if (u.role === 'boat' && u.civId === civ.id && u.hp > 0 && Math.hypot(u.x - (w.x + 0.5), u.y - (w.y + 0.5)) <= DOCK_SPREAD_RANGE) {
        boats++;
      }
    }
    const load = boats / fishingHubBoatCap(t.structure);
    if (load < bestLoad) {
      best = w;
      bestLoad = load;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------------
// Regrowth
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Every `fish` tile on the map, found by one full scan and sorted into FISH_REGROW_TICKS buckets by the tile's own
 * coordinates (`(y * MAP_SIZE + x) % FISH_REGROW_TICKS`). Rebuilt when absent, for a new tile array (new game, load) and
 * every SHOAL_REGISTRY_REFRESH_TICKS ticks; nothing about it is saved. Each tick steps one bucket, a sixth of the shoals,
 * so each shoal gains one stock every FISH_REGROW_TICKS ticks at a cost of a few dozen tiles per tick. A shoal's turn
 * depends only on where it is and the tick, never on how many shoals the scan found before it, so a game that has been
 * running and one just loaded from its save regrow every shoal on the same ticks.
 */
interface ShoalRegistry {
  tiles: Tile[][];
  buckets: Tile[][];
  builtTick: number;
}
const SHOAL_REGISTRY_REFRESH_TICKS = 240;
const shoalRegistries = new WeakMap<WorldContext, ShoalRegistry>();

/** Diagnostics for tests: tiles the regrowth step looked at (cumulative) and full-map registry scans. */
export const shoalRegrowthStats = { visited: 0, rebuilds: 0 };

/** Drops the shoal registry so the next regrowth step scans the map again (tests; callers that rewrite tiles wholesale). */
export function resetShoalRegistry(ctx: WorldContext): void {
  shoalRegistries.delete(ctx);
  wharfFallbackCaches.delete(ctx);
  lastFishCacheByCtx.get(ctx)?.reach.clear();
}

function buildShoalRegistry(ctx: WorldContext): ShoalRegistry {
  shoalRegrowthStats.rebuilds++;
  const buckets: Tile[][] = Array.from({ length: FISH_REGROW_TICKS }, () => []);
  for (const row of ctx.tiles) {
    for (const t of row) if (t.resourceNode === 'fish') buckets[(t.y * MAP_SIZE + t.x) % FISH_REGROW_TICKS].push(t);
  }
  const reg = { tiles: ctx.tiles, buckets, builtTick: ctx.totalTicks };
  shoalRegistries.set(ctx, reg);
  return reg;
}

/**
 * The per-tick shoal step: every shoal tile below FISH_TILE_FULL gains 1 stock once per FISH_REGROW_TICKS ticks,
 * fished or not, and a `fish` node whose tile is no longer shallow water at elevation 0 (a stray) is dropped.
 */
export function stepShoalRegrowth(ctx: WorldContext): void {
  let reg = shoalRegistries.get(ctx);
  if (
    !reg ||
    reg.tiles !== ctx.tiles ||
    ctx.totalTicks < reg.builtTick ||
    ctx.totalTicks - reg.builtTick >= SHOAL_REGISTRY_REFRESH_TICKS
  ) {
    reg = buildShoalRegistry(ctx);
  }
  const phase = ((ctx.totalTicks % FISH_REGROW_TICKS) + FISH_REGROW_TICKS) % FISH_REGROW_TICKS;
  for (const t of reg.buckets[phase]) {
    shoalRegrowthStats.visited++;
    if (t.resourceNode !== 'fish') continue;
    if (!isFishShoal(t)) {
      clearFishNode(t);
      ctx.markTileDirty?.(t.x, t.y);
      continue;
    }
    const stock = fishStock(t);
    if (stock < FISH_TILE_FULL) t.resourceAmount = stock + 1;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Phase 4: Seasonal Fish Migrations (deterministic, zero Math.random, strict map stock conservation)
// ---------------------------------------------------------------------------------------------------------------------

function seasonSalt(season: Season): number {
  switch (season) {
    case 'Spring':
      return 101;
    case 'Summer':
      return 211;
    case 'Autumn':
      return 307;
    case 'Winter':
      return 409;
  }
}

/**
 * Deterministic seasonal fish yield multiplier driven by season, map latitude/coastline cell, and worldSeed.
 * Spring/Summer coastal spawning runs surge yields; Autumn shifts runs southward; Winter retreats to deeper/warmer waters.
 */
export function seasonalFishYieldMultiplier(season: Season, x: number, y: number, worldSeed = 0): number {
  const lat = Math.max(0, Math.min(1, y / Math.max(1, MAP_SIZE - 1)));
  // 4x4 regional coherence so adjacent bay shoals share a run rather than noisy tile jitter.
  const cellNoise = (fishHash2D(x >> 2, y >> 2, (worldSeed | 0) + seasonSalt(season)) - 0.5) * 0.16;
  const base = fishingSeasonFactor(season);
  let latShift: number;
  switch (season) {
    case 'Spring':
      latShift = (0.5 - lat) * 0.18; // northern/temperate coastal spawning surge
      break;
    case 'Summer':
      latShift = (0.5 - Math.abs(lat - 0.45)) * 0.14; // broad warm-water abundance
      break;
    case 'Autumn':
      latShift = (lat - 0.45) * 0.16; // southward migration run
      break;
    case 'Winter':
      latShift = (lat - 0.5) * 0.22; // cold retreat; southern/warmer waters hold stronger
      break;
  }
  const raw = base + latShift + cellNoise;
  return Math.round(Math.max(0.55, Math.min(1.5, raw)) * 1000) / 1000;
}

function tileTouchesTerrain(tiles: Tile[][], x: number, y: number, pred: (t: Tile) => boolean): boolean {
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const n = tiles[y + dy]?.[x + dx];
    if (n && pred(n)) return true;
  }
  return false;
}

function seasonalTilePreference(tiles: Tile[][], season: Season, x: number, y: number, worldSeed: number): number {
  let score = seasonalFishYieldMultiplier(season, x, y, worldSeed);
  const touchesLand = tileTouchesTerrain(tiles, x, y, (n) => n.elevation >= 1);
  const touchesDeep = tileTouchesTerrain(tiles, x, y, (n) => n.terrain === 'deep_water');
  if (season === 'Spring') {
    if (touchesLand) score += 0.06; // spring coastal runs hug shorelines
  } else if (season === 'Summer') {
    if (touchesLand) score += 0.03;
  } else if (season === 'Autumn') {
    score += (y / MAP_SIZE) * 0.05; // southward drift
  } else if (season === 'Winter') {
    if (touchesDeep) score += 0.09; // winter deep-water shift
    if (!touchesLand) score += 0.04;
  }
  return score;
}

function hasNearbyShoal(tiles: Tile[][], x: number, y: number, excludeX: number, excludeY: number): boolean {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx === excludeX && ny === excludeY) continue;
      const n = tiles[ny]?.[nx];
      if (n && isFishShoal(n) && n.structure === 'none') return true;
    }
  }
  return false;
}

export interface SeasonalMigrationResult {
  shiftedTiles: number;
  redistributedPairs: number;
  conservedStockDelta: number;
}

function worldSeedOf(ctx: WorldContext): number {
  const s = (ctx as { worldSeed?: number }).worldSeed;
  return typeof s === 'number' && Number.isFinite(s) ? s | 0 : 0;
}

/**
 * Deterministic seasonal migration step:
 *  1) Redistributes shoal density (1–2 stock) between adjacent shoals toward seasonally favored waters.
 *  2) Gently drifts a bounded handful of edge shoal tiles into adjacent empty shallow-water tiles along the seasonal
 *     gradient (coastal in Spring/Summer, deep-water/southward in Autumn/Winter) while conserving total map fish stock
 *     and shoal count exactly.
 */
export function stepSeasonalFishMigration(ctx: WorldContext): SeasonalMigrationResult {
  const season: Season = ctx.season ?? 'Spring';
  const seed = worldSeedOf(ctx);
  let reg = shoalRegistries.get(ctx);
  if (!reg || reg.tiles !== ctx.tiles) {
    reg = buildShoalRegistry(ctx);
  }
  const shoals: Tile[] = [];
  for (let b = 0; b < reg.buckets.length; b++) {
    const bucket = reg.buckets[b];
    for (let i = 0; i < bucket.length; i++) {
      const t = bucket[i];
      if (isFishableShoal(t)) shoals.push(t);
    }
  }
  if (shoals.length === 0) {
    return { shiftedTiles: 0, redistributedPairs: 0, conservedStockDelta: 0 };
  }
  // Canonical scan order so outcomes depend only on map state, season, seed, and tick.
  shoals.sort((a, b) => a.y - b.y || a.x - b.x);

  let stockBefore = 0;
  for (let i = 0; i < shoals.length; i++) stockBefore += fishStock(shoals[i]);

  let redistributedPairs = 0;
  for (let i = 0; i < shoals.length; i++) {
    const t = shoals[i];
    const curStock = fishStock(t);
    if (curStock < FISH_MIN_CATCH + 2) continue;
    const basePref = seasonalTilePreference(ctx.tiles, season, t.x, t.y, seed);
    let bestNeighbor: Tile | null = null;
    let bestPref = basePref + 0.015;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = ctx.tiles[t.y + dy]?.[t.x + dx];
      if (!n || !isFishableShoal(n)) continue;
      if (fishStock(n) >= FISH_TILE_FULL) continue;
      const np = seasonalTilePreference(ctx.tiles, season, n.x, n.y, seed);
      if (np > bestPref) {
        bestPref = np;
        bestNeighbor = n;
      }
    }
    if (bestNeighbor) {
      const nStock = fishStock(bestNeighbor);
      const delta = Math.min(2, curStock - FISH_MIN_CATCH, FISH_TILE_FULL - nStock);
      if (delta > 0) {
        t.resourceAmount = curStock - delta;
        bestNeighbor.resourceAmount = nStock + delta;
        redistributedPairs++;
      }
    }
  }

  // Gentle 1-tile shoal drift (capped per step, never pulling a shoal out from under a fishing boat)
  const boatOccupied = new Set<number>();
  for (let i = 0; i < ctx.units.length; i++) {
    const u = ctx.units[i];
    if (u.role !== 'boat' || !(u.hp > 0)) continue;
    boatOccupied.add(Math.floor(u.y) * MAP_SIZE + Math.floor(u.x));
    boatOccupied.add(Math.floor(u.ty) * MAP_SIZE + Math.floor(u.tx));
  }

  const MAX_SHIFTS = 6;
  let shiftedTiles = 0;
  const salt = seed + ctx.totalTicks * 31 + seasonSalt(season);
  const shiftedSet = new Set<Tile>();
  for (let i = 0; i < shoals.length && shiftedTiles < MAX_SHIFTS; i++) {
    const t = shoals[i];
    if (shiftedSet.has(t) || !isFishableShoal(t)) continue;
    const stock = fishStock(t);
    if (stock < FISH_MIN_CATCH) continue;
    if (boatOccupied.has(t.y * MAP_SIZE + t.x)) continue;
    if (fishHash2D(t.x, t.y, salt) >= 0.14) continue;
    if (!hasNearbyShoal(ctx.tiles, t.x, t.y, t.x, t.y)) continue;

    const basePref = seasonalTilePreference(ctx.tiles, season, t.x, t.y, seed);
    let bestDest: Tile | null = null;
    let bestPref = basePref + 0.01;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const dest = ctx.tiles[t.y + dy]?.[t.x + dx];
      if (
        !dest ||
        dest.terrain !== 'water' ||
        dest.elevation !== 0 ||
        dest.structure !== 'none' ||
        dest.resourceNode !== 'none'
      ) {
        continue;
      }
      if (!hasNearbyShoal(ctx.tiles, dest.x, dest.y, t.x, t.y)) continue;
      const dp = seasonalTilePreference(ctx.tiles, season, dest.x, dest.y, seed);
      if (dp > bestPref) {
        bestPref = dp;
        bestDest = dest;
      }
    }
    if (bestDest) {
      bestDest.resourceNode = 'fish';
      bestDest.resourceAmount = stock;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      shiftedSet.add(t);
      shiftedSet.add(bestDest);
      ctx.markTileDirty?.(t.x, t.y);
      ctx.markTileDirty?.(bestDest.x, bestDest.y);
      shiftedTiles++;
    }
  }

  if (shiftedTiles > 0) {
    resetShoalRegistry(ctx);
  }

  let stockAfter = 0;
  for (let i = 0; i < shoals.length; i++) {
    if (isFishableShoal(shoals[i])) stockAfter += fishStock(shoals[i]);
  }
  for (const s of shiftedSet) {
    if (isFishableShoal(s) && !shoals.includes(s)) stockAfter += fishStock(s);
  }

  return {
    shiftedTiles,
    redistributedPairs,
    conservedStockDelta: stockAfter - stockBefore,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Phase 4: Dedicated Fishing Wharf -> Cannery Production Chain
// ---------------------------------------------------------------------------------------------------------------------

export interface FishingChainSummary {
  wharfCount: number;
  activeWharves: number;
  rawCatchPerTick: number;
  canneryCount: number;
  suppliedCanneries: number;
  preservedFoodBonusPerTick: number;
  canneryExportGoldPerTick: number;
  seasonalMultAvg: number;
}

interface ActiveWharfPull {
  wharf: Tile;
  shoal: Tile;
  rawCatch: number;
  seasonalMult: number;
}

function hasCanneryRoadAccess(tiles: Tile[][], t: Tile): boolean {
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const { w: mw, h: mh } = getMultiTileSize(t);
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const cx = ox + dx;
      const cy = oy + dy;
      const cell = tiles[cy]?.[cx];
      if (!cell) continue;
      if (cell.roadConnected) return true;
      for (const [nxOfs, nyOfs] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const n = tiles[cy + nyOfs]?.[cx + nxOfs];
        if (n && (isRoadPassable(n.structure) || n.structure === 'pedestrian_street' || n.structure === 'rail_track')) {
          return true;
        }
      }
    }
  }
  return false;
}

function collectFishingChainTiles(
  ctx: WorldContext,
  civ: Civilization,
  wharfTilesOpt?: ReadonlyArray<Tile>,
  canneryTilesOpt?: ReadonlyArray<Tile>
): { wharves: Tile[]; canneries: Tile[]; landingHarbors: Tile[] } {
  const wharves: Tile[] = [];
  const canneries: Tile[] = [];
  const landingHarbors: Tile[] = [];
  if (wharfTilesOpt && canneryTilesOpt) {
    for (let i = 0; i < wharfTilesOpt.length; i++) {
      const t = wharfTilesOpt[i];
      if (!isMultiTilePrimary(t)) continue;
      if (isFishingWharf(t.structure) && t.ownerCivId === civ.id && t.buildProgress >= 100 && !t.blockaded) {
        wharves.push(t);
      }
    }
    for (let i = 0; i < canneryTilesOpt.length; i++) {
      const t = canneryTilesOpt[i];
      if (!isMultiTilePrimary(t)) continue;
      if (isCannery(t.structure) && t.ownerCivId === civ.id && t.buildProgress >= 100) {
        canneries.push(t);
      }
    }
    if (canneries.length > 0) {
      const census = peekRealtimeStructureCensus(ctx);
      for (let i = 0; i < census.candidates.length; i++) {
        const t = census.candidates[i];
        if (!isMultiTilePrimary(t)) continue;
        if (t.ownerCivId === civ.id && t.buildProgress >= 100 && !t.blockaded && isLandingHarbor(t.structure)) {
          landingHarbors.push(t);
        }
      }
    }
    return { wharves, canneries, landingHarbors };
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== civ.id || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
      if (isFishingWharf(t.structure) && !t.blockaded) {
        wharves.push(t);
        landingHarbors.push(t);
      } else if (isCannery(t.structure)) {
        canneries.push(t);
      } else if (!t.blockaded && isLandingHarbor(t.structure)) {
        landingHarbors.push(t);
      }
    }
  }
  return { wharves, canneries, landingHarbors };
}

function evaluateFishingChainInternal(
  ctx: WorldContext,
  civ: Civilization,
  wharfTilesOpt?: ReadonlyArray<Tile>,
  canneryTilesOpt?: ReadonlyArray<Tile>
): { summary: FishingChainSummary; pulls: ActiveWharfPull[] } {
  if (!civ.isAlive) {
    return {
      summary: {
        wharfCount: 0,
        activeWharves: 0,
        rawCatchPerTick: 0,
        canneryCount: 0,
        suppliedCanneries: 0,
        preservedFoodBonusPerTick: 0,
        canneryExportGoldPerTick: 0,
        seasonalMultAvg: 1,
      },
      pulls: [],
    };
  }
  const { wharves, canneries, landingHarbors } = collectFishingChainTiles(ctx, civ, wharfTilesOpt, canneryTilesOpt);
  if (wharves.length === 0 && canneries.length === 0) {
    return {
      summary: {
        wharfCount: 0,
        activeWharves: 0,
        rawCatchPerTick: 0,
        canneryCount: 0,
        suppliedCanneries: 0,
        preservedFoodBonusPerTick: 0,
        canneryExportGoldPerTick: 0,
        seasonalMultAvg: 1,
      },
      pulls: [],
    };
  }

  const season: Season = ctx.season ?? 'Spring';
  const seed = worldSeedOf(ctx);
  const eraScale = 0.8 + 0.2 * eraWeight(civ.era);
  const pulls: ActiveWharfPull[] = [];
  const wharfRawPool = new Map<Tile, number>();
  let rawCatchPerTick = 0;
  let seasonMultSum = 0;

  for (let i = 0; i < wharves.length; i++) {
    const wharf = wharves[i];
    const w = dockWater(ctx.tiles, wharf);
    if (!w) continue;
    const shoal = findShoalFor(ctx, w.x, w.y, FISHING_WHARF_REACH);
    if (!shoal) continue;
    const sMult = seasonalFishYieldMultiplier(season, shoal.x, shoal.y, seed);
    const desired = FISHING_WHARF_BASE_RAW_CATCH * eraScale * sMult;
    const raw = Math.min(fishStock(shoal), Math.round(desired * 100) / 100);
    if (raw <= 0) continue;
    pulls.push({ wharf, shoal, rawCatch: raw, seasonalMult: sMult });
    wharfRawPool.set(wharf, raw);
    rawCatchPerTick += raw;
    seasonMultSum += sMult;
  }

  // Fallback landing harbors (docks / seaports / poseidon_harbor) that have shoals in reach or live fishing landings.
  const harborRawPool = new Map<Tile, number>();
  if (canneries.length > 0) {
    for (let i = 0; i < landingHarbors.length; i++) {
      const h = landingHarbors[i];
      if (isFishingWharf(h.structure)) continue;
      const w = dockWater(ctx.tiles, h);
      const hasShoal = w ? shoalsInReach(ctx, w.x, w.y, FISH_REACH) : false;
      if (!hasShoal && !(civ.fishingRate && civ.fishingRate > 0)) continue;
      const sMult = seasonalFishYieldMultiplier(season, h.x, h.y, seed);
      const landedBase = Math.max(civ.fishingRate ?? 0, 1.8 * eraScale * sMult);
      harborRawPool.set(h, Math.round(landedBase * 100) / 100);
    }
  }

  let suppliedCanneries = 0;
  let preservedFoodBonusPerTick = 0;
  let canneryExportGoldPerTick = 0;

  for (let i = 0; i < canneries.length; i++) {
    const cannery = canneries[i];
    // Prefer the closest active Fishing Wharf with remaining raw catch capacity, else an active landing harbor.
    let bestSrc: Tile | null = null;
    let bestDist = Infinity;
    let bestFromWharf = false;

    for (const [wharf, rem] of wharfRawPool.entries()) {
      if (rem <= 0.05) continue;
      const dist = Math.abs(wharf.x - cannery.x) + Math.abs(wharf.y - cannery.y);
      if (dist <= CANNERY_SUPPLY_RANGE && dist < bestDist) {
        bestDist = dist;
        bestSrc = wharf;
        bestFromWharf = true;
      }
    }
    if (!bestSrc) {
      for (const [harbor, rem] of harborRawPool.entries()) {
        if (rem <= 0.05) continue;
        const dist = Math.abs(harbor.x - cannery.x) + Math.abs(harbor.y - cannery.y);
        if (dist <= CANNERY_SUPPLY_RANGE && dist < bestDist) {
          bestDist = dist;
          bestSrc = harbor;
          bestFromWharf = false;
        }
      }
    }
    if (!bestSrc) continue;

    const pool = bestFromWharf ? wharfRawPool : harborRawPool;
    const avail = pool.get(bestSrc) ?? 0;
    const processed = Math.min(avail, FISHING_WHARF_BASE_RAW_CATCH * eraScale * 1.5);
    if (processed <= 0) continue;
    pool.set(bestSrc, Math.max(0, avail - processed));

    const eff = hasCanneryRoadAccess(ctx.tiles, cannery) || bestDist <= 2 ? 1.0 : 0.7;
    suppliedCanneries++;
    preservedFoodBonusPerTick += processed * eff * (CANNERY_FOOD_MULTIPLIER - 1);
    canneryExportGoldPerTick += processed * eff * CANNERY_EXPORT_GOLD_PER_FOOD;
  }

  const r2 = (v: number): number => Math.round(v * 100) / 100;
  return {
    summary: {
      wharfCount: wharves.length,
      activeWharves: pulls.length,
      rawCatchPerTick: r2(rawCatchPerTick),
      canneryCount: canneries.length,
      suppliedCanneries,
      preservedFoodBonusPerTick: r2(preservedFoodBonusPerTick),
      canneryExportGoldPerTick: r2(canneryExportGoldPerTick),
      seasonalMultAvg: pulls.length > 0 ? r2(seasonMultSum / pulls.length) : 1,
    },
    pulls,
  };
}

/** Pure read-only preview of a civ's Fishing Wharf -> Cannery chain for `computeEconomyBreakdown` and UI/tests. */
export function evaluateFishingChain(
  ctx: WorldContext,
  civ: Civilization,
  wharfTiles?: ReadonlyArray<Tile>,
  canneryTiles?: ReadonlyArray<Tile>
): FishingChainSummary {
  return evaluateFishingChainInternal(ctx, civ, wharfTiles, canneryTiles).summary;
}

/**
 * Executes one macro tick of the Fishing Wharf -> Cannery production chain:
 * drains targeted shoals by each active wharf's haul (preserving the fish node for regrowth), records landed fish food
 * on `civ.fishLandedFood`, and (unless `creditResources: false` when already rolled into `computeRawYields`) credits
 * `civ.food` and `civ.gold`.
 */
export function stepFishingWharfAndCanneryTick(
  ctx: WorldContext,
  civ: Civilization,
  opts?: {
    wharfTiles?: ReadonlyArray<Tile>;
    canneryTiles?: ReadonlyArray<Tile>;
    creditResources?: boolean;
  }
): FishingChainSummary {
  const { summary, pulls } = evaluateFishingChainInternal(ctx, civ, opts?.wharfTiles, opts?.canneryTiles);
  if (summary.activeWharves === 0 && summary.suppliedCanneries === 0) return summary;

  for (let i = 0; i < pulls.length; i++) {
    const { shoal, rawCatch } = pulls[i];
    if (!isFishableShoal(shoal)) continue;
    const stock = fishStock(shoal);
    const take = Math.min(stock, rawCatch);
    shoal.resourceAmount = Math.max(0, Math.round((stock - take) * 100) / 100);
  }

  const totalFood = summary.rawCatchPerTick + summary.preservedFoodBonusPerTick;
  if (opts?.creditResources !== false) {
    if (totalFood > 0) {
      civ.food += totalFood;
      civ.fishLandedFood = (civ.fishLandedFood ?? 0) + totalFood;
    }
    if (summary.canneryExportGoldPerTick > 0) civ.gold += summary.canneryExportGoldPerTick;
  }
  return summary;
}
