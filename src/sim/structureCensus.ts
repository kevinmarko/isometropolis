/**
 * Realtime structure census: the short list of tiles that the per-frame unit passes (naval blockades, supply hubs,
 * drawbridges, aura structures in `stepUnitsRealtime`) look at, so those passes no longer walk all MAP_SIZE² tiles
 * every frame (each such walk cost ~0.8-1.7 ms on the showcase city, and stepUnitsRealtime did five of them).
 *
 * Candidates are chosen by `structure` alone. Every consumer re-applies its full original predicate (owner,
 * buildProgress, multi-tile primary, blockaded, ...) to the live tile each frame, so a capture, a finished build, a
 * demolition or a downgrade is seen at once. The only thing a cached census can miss is a tile whose `structure`
 * *became* one of CENSUS_STRUCTURES since the last walk. The census is walked again whenever that can have happened
 * through the normal paths:
 *   - a different `ctx` or `ctx.tiles` array (new game, load/restore, showcase): WeakMap + identity check;
 *   - `renderDirtyVersion` moved (every `markTileDirty` / `markAllRenderDirty`: tool placement, demolition, ...);
 *   - `totalTicks` moved (macro tick: construction, AI building, territory changes);
 * and in any case after CENSUS_MAX_AGE_S of sim time, which bounds how late a structure written straight into a tile
 * (tests, code paths that skip markTileDirty) can start to count. Within that window it only delays a newly placed
 * hub / port / drawbridge / aura building from being noticed; it never serves a removed or captured one.
 */
import { MAP_SIZE, StructureType, Tile, WorldContext } from '../types.ts';

/**
 * Sim seconds a census may be reused before it is walked again even without any other invalidation signal. Equal to
 * WorldState.stepRealtime's largest substep, so callers stepping 0.25 s or more (most tests) walk on every step,
 * exactly as before; at 60 fps and 1x speed the map is walked about every 15th frame.
 */
export const CENSUS_MAX_AGE_S = 0.25;

/**
 * Age bound in force. Defaults to CENSUS_MAX_AGE_S. The age bound only exists to catch structures written straight into
 * a tile (tests; no `markTileDirty`, no tick), and at 60 fps it makes about 50 of every 62 realtime walks (~1.5 ms
 * each). The shipping game can opt in to `setRealtimeCensusMaxAge(TRUSTED_CENSUS_MAX_AGE_S)`: placement, demolition,
 * capture and every AI build still invalidate at once (`renderDirtyVersion`, `totalTicks`), and a structure written
 * without either signal is noticed within one macro tick (1.35 s at 1x; the end-of-tick census is walked fresh) or
 * this bound, whichever comes first. Tests keep the default.
 */
export const TRUSTED_CENSUS_MAX_AGE_S = 4;
let censusMaxAgeS = CENSUS_MAX_AGE_S;

export function setRealtimeCensusMaxAge(seconds: number): void {
  censusMaxAgeS = Math.max(CENSUS_MAX_AGE_S, seconds);
}

/**
 * Every structure some realtime consumer filters for: supply hubs (warfare.collectSupplyHubsByCiv), naval blockade
 * ports and escorts (warfare.evaluateNavalBlockades), aura / healing lookups (units.stepUnitsRealtime) and drawbridges.
 */
const CENSUS_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'town_hall',
  'barracks',
  'citadel',
  'sea_fort',
  'forge',
  'warehouse',
  'granary',
  'hospital',
  'train_station',
  'airdock',
  'ferry_terminal',
  'dock',
  'cargo_seaport',
  'drawbridge',
]);

export interface StructureCensus {
  /** Tiles whose structure was in CENSUS_STRUCTURES when walked, in row-major order (as the full-map loops were). */
  candidates: Tile[];
  /** Subset of candidates that were drawbridges when walked. */
  drawbridges: Tile[];
  /** Non-port tiles with a leftover `blockaded` flag at walk time (cleared by the blockade pass, as before). */
  staleBlockaded: Tile[];
  /** Non-drawbridge tiles with a leftover `drawbridgeOpen` flag at walk time (cleared by the drawbridge pass). */
  staleOpenBridges: Tile[];
  /** True on the call that walked the map. */
  fresh: boolean;
}

interface CensusEntry extends StructureCensus {
  tiles: Tile[][];
  dirtyVersion: number | undefined;
  totalTicks: number;
  age: number;
}

const CENSUS = new WeakMap<object, CensusEntry>();

/** Diagnostics for tests: how many full-map census walks have run. */
export const structureCensusStats = { walks: 0 };

function walk(tiles: Tile[][]): Omit<CensusEntry, 'dirtyVersion' | 'totalTicks' | 'age' | 'tiles'> {
  structureCensusStats.walks++;
  const candidates: Tile[] = [];
  const drawbridges: Tile[] = [];
  const staleBlockaded: Tile[] = [];
  const staleOpenBridges: Tile[] = [];
  const h = Math.min(MAP_SIZE, tiles.length);
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    const w = Math.min(MAP_SIZE, row.length);
    for (let x = 0; x < w; x++) {
      const t = row[x];
      const st = t.structure;
      // Most tiles are empty: one string compare skips the Set lookup (which hashes the string) for them. This made
      // the whole walk about 2.8x faster (cold cache, late-game map: ~3.0 ms to ~1.1 ms), down to the cost of just
      // reading `structure`, `blockaded` and `drawbridgeOpen` (the flags sit in a second cache line of the tile).
      if (st !== 'none' && CENSUS_STRUCTURES.has(st)) {
        candidates.push(t);
        if (st === 'drawbridge') drawbridges.push(t);
      }
      if (t.blockaded && st !== 'dock' && st !== 'cargo_seaport' && st !== 'ferry_terminal') {
        staleBlockaded.push(t);
      }
      if (t.drawbridgeOpen && st !== 'drawbridge') staleOpenBridges.push(t);
    }
  }
  return { candidates, drawbridges, staleBlockaded, staleOpenBridges, fresh: true };
}

/**
 * Census for this realtime step. `dt` is the sim time of the step (ages the cached census). Walks the map when the
 * cached one may be missing a newly placed structure (see the file comment).
 */
export function getRealtimeStructureCensus(ctx: WorldContext, dt: number): StructureCensus {
  const dirtyVersion =
    (ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number }).structureDirtyVersion ??
    (ctx as { renderDirtyVersion?: number }).renderDirtyVersion;
  const totalTicks = ctx.totalTicks;
  const entry = CENSUS.get(ctx);
  if (
    entry &&
    entry.tiles === ctx.tiles &&
    entry.dirtyVersion === dirtyVersion &&
    entry.totalTicks === totalTicks &&
    entry.age + dt < censusMaxAgeS
  ) {
    entry.age += dt;
    entry.fresh = false;
    return entry;
  }
  const next: CensusEntry = { ...walk(ctx.tiles), tiles: ctx.tiles, dirtyVersion, totalTicks, age: 0 };
  CENSUS.set(ctx, next);
  return next;
}

/**
 * Census walked now, whatever is cached: exact for the current tiles, so evaluateNavalBlockades on it gives the same
 * result as its own full-map loop (every tile that loop acts on is a candidate or in staleBlockaded), only cheaper.
 * WorldState.rebuildTradeRoutes uses it on every call.
 *
 * With `cache`, the walk also replaces the cached realtime census. The end of every world tick does that, so the
 * next stepUnitsRealtime finds a census that is still valid (same tiles, dirty version and totalTicks) and does not
 * walk the map again; before, each world tick paid for two full-map walks back to back (the blockade loop, then a
 * new census on the next frame, because totalTicks had moved). Other callers leave the cache alone, so a
 * constructor or UI action that runs before tiles are rewritten directly never hands out a census from before.
 */
export function getFreshStructureCensus(ctx: WorldContext, cache = false): StructureCensus {
  const walked = walk(ctx.tiles);
  if (!cache) return walked;
  const dirtyVersion =
    (ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number }).structureDirtyVersion ??
    (ctx as { renderDirtyVersion?: number }).renderDirtyVersion;
  const next: CensusEntry = { ...walked, tiles: ctx.tiles, dirtyVersion, totalTicks: ctx.totalTicks, age: 0 };
  CENSUS.set(ctx, next);
  return next;
}

/** Drops the cached census for `ctx` (tests, or callers that rewrite tiles wholesale without markAllRenderDirty). */
export function invalidateRealtimeStructureCensus(ctx: WorldContext): void {
  CENSUS.delete(ctx);
}
