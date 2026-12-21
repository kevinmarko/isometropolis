/**
 * [feat-resource-deposits-fish-game] Fish shoals: the shared numbers and the pure helpers.
 *
 * A shoal is a `'fish'` deposit on a shallow-water tile at sea level. `resourceAmount` is the shoal's stock (0 to
 * `FISH_TILE_FULL`); a shoal fished down to nothing keeps its node and refills, so the node never clears at zero. It
 * is only ever cleared when its water stops being shallow water (raised, filled, converted).
 *
 * Nothing in the game needs fish: boats that find a shoal earn extra food on top of what they always paid.
 */
import { MAP_SIZE, type Civilization, type Tile, type UnitAgent, type WorldContext } from '../types.ts';
import { eraWeight } from './constants.ts';
import { isNavigableWater } from './maritime.ts';
import { peekRealtimeStructureCensus, type StructureCensus } from './structureCensus.ts';

/** Stock of a full shoal tile. */
export const FISH_TILE_FULL = 60;
/** A catch smaller than this is not worth the trip: the shoal is left to refill. */
export const FISH_MIN_CATCH = 3;
/** How far (tiles, from the water beside a finished dock) a boat looks for a shoal. */
export const FISH_REACH = 16;
/** One stock refills on every shoal tile this many ticks. */
export const FISH_REGROW_TICKS = 6;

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

/** Food one boat takes from a shoal tile in a trip: 7 / 11 / 13 in Ages I / II / III (before the tile's stock caps it). */
export function fishCatchFor(era: number): number {
  return 5 + 2 * eraWeight(era);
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
  return t.structure === 'dock' && t.ownerCivId === civ.id && t.buildProgress >= 100;
}

/** A shoal tile a boat can work: a live shoal with nothing built on it. */
function isFishableShoal(t: Tile): boolean {
  return isFishShoal(t) && t.structure === 'none';
}

/**
 * Per realtime structure census: the census' dock tiles (row-major), and the reach of each dock's water. The census is
 * walked again whenever a structure can have changed (placement, a macro tick, a new map, or its age bound), and this
 * cache goes with it. A shoal's reach counts any stock, so fishing it down never changes the answer. The census is
 * peeked, never walked here (a boat steps mid-frame, after drawbridges may have marked tiles dirty); every dock
 * predicate is re-read from the live tile.
 */
interface FishCensusCache {
  docks: Tile[];
  reach: Map<number, number | null>;
}
const fishCaches = new WeakMap<StructureCensus, FishCensusCache>();

function fishCache(ctx: WorldContext): FishCensusCache {
  const census = peekRealtimeStructureCensus(ctx);
  let c = fishCaches.get(census);
  if (!c) {
    c = { docks: census.candidates.filter((t) => t.structure === 'dock'), reach: new Map() };
    fishCaches.set(census, c);
  }
  return c;
}

/**
 * The water beside the nearest finished dock of `civ` within `maxDist` of (x, y) (distance to the dock tile's centre;
 * ties go to scan order), or null. Reads the structure census' dock list, not the map.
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

function scanReach(ctx: WorldContext, x: number, y: number): number | null {
  let best = Infinity;
  const r = FISH_REACH;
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
 * it, 3.2 to FISH_REACH tiles out, along clear water); null when there is none.
 */
export function nearestShoalDistance(ctx: WorldContext, x: number, y: number): number | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return null;
  const cache = fishCache(ctx);
  const key = y * MAP_SIZE + x;
  const hit = cache.reach.get(key);
  if (hit !== undefined) return hit;
  const d = scanReach(ctx, x, y);
  cache.reach.set(key, d);
  return d;
}

/** True when water tile (x, y) has a shoal in reach (see `nearestShoalDistance`). */
export function shoalsInReach(ctx: WorldContext, x: number, y: number): boolean {
  return nearestShoalDistance(ctx, x, y) !== null;
}

/** Finished docks of `civ` with a shoal in reach of their water. */
export function docksNearShoals(ctx: WorldContext, civ: Civilization): number {
  let n = 0;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const w = dockWater(ctx.tiles, t);
    if (w && shoalsInReach(ctx, w.x, w.y)) n++;
  }
  return n;
}

/**
 * The water of the dock a player boat fishes from on this trip, or null for today's trip (a rival's boat, no finished
 * dock of its civ within DOCK_ORIGIN_RANGE, or no shoal in reach of that dock). Stateless, so boats from old saves
 * fish too. The anchor is where the boat decides from: its position when idle, where the outbound leg started while it
 * sails out or fishes (`lastPayoutX/Y`), and where it is heading on the way back. So a boat that went out from a dock
 * keeps that dock until it is home, however far the shoal is.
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
  const dock = nearestFinishedDock(ctx, civ, ax, ay, DOCK_ORIGIN_RANGE);
  if (!dock || !shoalsInReach(ctx, dock.x, dock.y)) return null;
  return dock;
}

/**
 * The shoal tile a boat at water tile (fromX, fromY) should fish: stock at least FISH_MIN_CATCH, nothing built on it,
 * 3.2 to FISH_REACH tiles out along clear water. Higher stock first, then nearer, then scan order. Null when every
 * shoal in reach is below the minimum catch (or there is none).
 */
export function findShoalFor(ctx: WorldContext, fromX: number, fromY: number): Tile | null {
  let best: Tile | null = null;
  let bestStock = -1;
  let bestD = Infinity;
  const r = FISH_REACH;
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

/** Takes one boat's catch off a shoal tile and returns it: `min(stock, fishCatchFor(era))`, never below 0. The node stays. */
export function takeCatch(tile: Tile, era: number): number {
  if (tile.resourceNode !== 'fish') return 0;
  const stock = fishStock(tile);
  const caught = Math.min(stock, fishCatchFor(era));
  tile.resourceAmount = stock - caught;
  return caught;
}

/**
 * The water a new player boat launches from: the finished dock with the fewest of the civ's boats within
 * DOCK_SPREAD_RANGE of its water (ties: scan order). With `onlyNearShoals`, only docks with a shoal in reach. Null when
 * there is no such dock (the caller falls back to today's first-dock choice).
 */
export function pickBoatDockWater(ctx: WorldContext, civ: Civilization, onlyNearShoals: boolean): Tile | null {
  let best: Tile | null = null;
  let bestBoats = Infinity;
  for (const t of fishCache(ctx).docks) {
    if (!isFinishedDockOf(t, civ)) continue;
    const w = dockWater(ctx.tiles, t);
    if (!w || (onlyNearShoals && !shoalsInReach(ctx, w.x, w.y))) continue;
    let boats = 0;
    for (const u of ctx.units) {
      if (u.role === 'boat' && u.civId === civ.id && u.hp > 0 && Math.hypot(u.x - (w.x + 0.5), u.y - (w.y + 0.5)) <= DOCK_SPREAD_RANGE) {
        boats++;
      }
    }
    if (boats < bestBoats) {
      best = w;
      bestBoats = boats;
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
