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
 *
 * The same walk also lists the airports / market buildings (`tradeSites`) and holy sites (`holySites`), so the
 * end-of-tick `rebuildTradeRoutes` and `evaluateVictories` read those lists instead of walking the map again. They
 * are only ever used from a census walked at that moment (`getFreshStructureCensus`), never from a cached one.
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
const CENSUS_STRUCTURES: readonly StructureType[] = [
  'town_hall',
  'barracks',
  'citadel',
  'sea_fort',
  'forge',
  'warehouse',
  'granary',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'train_station',
  'airdock',
  'ferry_terminal',
  'ferry_transit_hub',
  'dock',
  'cargo_seaport',
  'cargo_quay',
  'cruise_pier',
  'drawbridge',
];

/**
 * Structures the end-of-tick trade-route rebuild looks for beyond CENSUS_STRUCTURES (it also needs town halls, air
 * docks, docks and cargo seaports, which are already candidates): airports and the market buildings.
 */
const TRADE_SITE_STRUCTURES: readonly StructureType[] = [
  'regional_airport',
  'international_airport',
  'market',
  'bank',
  'emporium',
];

/** Structures `WorldState.evaluateVictories` counts as the chosen civ's holy sites. */
const HOLY_SITE_STRUCTURES: readonly StructureType[] = ['shrine', 'amphitheater', 'mage_tower', 'wonder'];

const KIND_CENSUS = 1;
const KIND_TRADE_SITE = 2;
const KIND_HOLY_SITE = 4;

/**
 * One lookup per non-empty tile tells the walk which lists it belongs to. (A separate Set per list would hash the
 * structure name up to three times for every built tile.) No structure is in more than one group.
 */
const STRUCTURE_KIND: ReadonlyMap<StructureType, number> = (() => {
  const m = new Map<StructureType, number>();
  for (const st of CENSUS_STRUCTURES) m.set(st, (m.get(st) ?? 0) | KIND_CENSUS);
  for (const st of TRADE_SITE_STRUCTURES) m.set(st, (m.get(st) ?? 0) | KIND_TRADE_SITE);
  for (const st of HOLY_SITE_STRUCTURES) m.set(st, (m.get(st) ?? 0) | KIND_HOLY_SITE);
  return m;
})();

export interface StructureCensus {
  /** Tiles whose structure was in CENSUS_STRUCTURES when walked, in row-major order (as the full-map loops were). */
  candidates: Tile[];
  /** Subset of candidates that were drawbridges when walked. */
  drawbridges: Tile[];
  /**
   * Tiles that were airports or market buildings (TRADE_SITE_STRUCTURES) when walked, row-major. Together with the
   * town hall / air dock / dock / cargo seaport candidates this is everything `rebuildTradeRoutes` reads, so it no
   * longer walks the map itself. Consumers re-apply their own predicate (owner, buildProgress, ...) to the live tile.
   */
  tradeSites: Tile[];
  /** Tiles that were shrines, amphitheaters, mage towers or wonders when walked, row-major (`evaluateVictories`). */
  holySites: Tile[];
  /** Non-port tiles with a leftover `blockaded` flag at walk time (cleared by the blockade pass, as before). */
  staleBlockaded: Tile[];
  /** Non-drawbridge tiles with a leftover `drawbridgeOpen` flag at walk time (cleared by the drawbridge pass). */
  staleOpenBridges: Tile[];
  /** Primary completed structure counts per civ for `buildProgress >= 80` and `>= 100`. */
  countsByCiv80: Map<number, Map<StructureType, number>>;
  countsByCiv100: Map<number, Map<StructureType, number>>;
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
  const tradeSites: Tile[] = [];
  const holySites: Tile[] = [];
  const staleBlockaded: Tile[] = [];
  const staleOpenBridges: Tile[] = [];
  const countsByCiv80 = new Map<number, Map<StructureType, number>>();
  const countsByCiv100 = new Map<number, Map<StructureType, number>>();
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
      if (st !== 'none') {
        const kind = STRUCTURE_KIND.get(st);
        if (kind !== undefined) {
          if (kind & KIND_CENSUS) {
            candidates.push(t);
            if (st === 'drawbridge') drawbridges.push(t);
          } else if (kind & KIND_TRADE_SITE) tradeSites.push(t);
          else if (kind & KIND_HOLY_SITE) holySites.push(t);
        }
        if (
          t.ownerCivId !== null &&
          t.buildProgress >= 80 &&
          (!t.multiTileOrigin || (t.multiTileOrigin.x === x && t.multiTileOrigin.y === y))
        ) {
          let m80 = countsByCiv80.get(t.ownerCivId);
          if (!m80) {
            m80 = new Map<StructureType, number>();
            countsByCiv80.set(t.ownerCivId, m80);
          }
          m80.set(st, (m80.get(st) ?? 0) + 1);
          if (t.buildProgress >= 100) {
            let m100 = countsByCiv100.get(t.ownerCivId);
            if (!m100) {
              m100 = new Map<StructureType, number>();
              countsByCiv100.set(t.ownerCivId, m100);
            }
            m100.set(st, (m100.get(st) ?? 0) + 1);
          }
        }
      }
      if (
        t.blockaded &&
        st !== 'dock' &&
        st !== 'cargo_seaport' &&
        st !== 'cargo_quay' &&
        st !== 'cruise_pier' &&
        st !== 'ferry_terminal' &&
        st !== 'ferry_transit_hub'
      ) {
        staleBlockaded.push(t);
      }
      if (t.drawbridgeOpen && st !== 'drawbridge') staleOpenBridges.push(t);
    }
  }
  return {
    candidates,
    drawbridges,
    tradeSites,
    holySites,
    staleBlockaded,
    staleOpenBridges,
    countsByCiv80,
    countsByCiv100,
    fresh: true,
  };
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
  CIV_COUNTS_CACHE.set(ctx, {
    tiles: ctx.tiles,
    dirtyVersion,
    totalTicks: ctx.totalTicks,
    countsByCiv80: walked.countsByCiv80,
    countsByCiv100: walked.countsByCiv100,
  });
  return next;
}

/**
 * The census already cached for `ctx` (walked only when there is none for these tiles), without ageing it or checking
 * it for staleness. For readers that re-apply their full predicate to the live tile anyway and may call mid-frame,
 * after something has marked a tile dirty: `getRealtimeStructureCensus` would walk the map again there. A structure
 * placed since the last walk is missed until the next one (at most a macro tick or the age bound).
 * [feat-resource-deposits-fish-game] (the fishing boats' dock lookups)
 */
export function peekRealtimeStructureCensus(ctx: WorldContext): StructureCensus {
  const entry = CENSUS.get(ctx);
  if (entry && entry.tiles === ctx.tiles) return entry;
  return getRealtimeStructureCensus(ctx, 0);
}

/** Drops the cached census for `ctx` (tests, or callers that rewrite tiles wholesale without markAllRenderDirty). */
export function invalidateRealtimeStructureCensus(ctx: WorldContext): void {
  CENSUS.delete(ctx);
  CIV_COUNTS_CACHE.delete(ctx);
}

interface CivCountsEntry {
  tiles: Tile[][];
  dirtyVersion: number | undefined;
  totalTicks: number;
  countsByCiv80: Map<number, Map<StructureType, number>>;
  countsByCiv100: Map<number, Map<StructureType, number>>;
}

const CIV_COUNTS_CACHE = new WeakMap<object, CivCountsEntry>();
const EMPTY_COUNTS: ReadonlyMap<StructureType, number> = new Map();

function walkCivCounts(tiles: Tile[][]): {
  countsByCiv80: Map<number, Map<StructureType, number>>;
  countsByCiv100: Map<number, Map<StructureType, number>>;
} {
  const countsByCiv80 = new Map<number, Map<StructureType, number>>();
  const countsByCiv100 = new Map<number, Map<StructureType, number>>();
  const h = Math.min(MAP_SIZE, tiles.length);
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    const w = Math.min(MAP_SIZE, row.length);
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t || t.structure === 'none' || t.ownerCivId === null || t.buildProgress < 80) continue;
      if (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y)) continue;
      const st = t.structure;
      let m80 = countsByCiv80.get(t.ownerCivId);
      if (!m80) {
        m80 = new Map<StructureType, number>();
        countsByCiv80.set(t.ownerCivId, m80);
      }
      m80.set(st, (m80.get(st) ?? 0) + 1);
      if (t.buildProgress >= 100) {
        let m100 = countsByCiv100.get(t.ownerCivId);
        if (!m100) {
          m100 = new Map<StructureType, number>();
          countsByCiv100.set(t.ownerCivId, m100);
        }
        m100.set(st, (m100.get(st) ?? 0) + 1);
      }
    }
  }
  return { countsByCiv80, countsByCiv100 };
}

/** O(1) per-civ primary completed structure counts (independent WeakMap cache; does not alter realtime CENSUS). */
export function getCivStructureCounts(
  ctx: Partial<Pick<WorldContext, 'tiles'>> | undefined,
  civId: number,
  minBuildProgress: 80 | 100 = 100
): ReadonlyMap<StructureType, number> {
  if (!ctx?.tiles) return EMPTY_COUNTS;
  const wCtx = ctx as WorldContext;
  const dirtyVersion =
    (wCtx as { structureDirtyVersion?: number; renderDirtyVersion?: number }).structureDirtyVersion ??
    (wCtx as { renderDirtyVersion?: number }).renderDirtyVersion;
  const totalTicks = wCtx.totalTicks ?? 0;
  let entry = CIV_COUNTS_CACHE.get(ctx);
  if (!entry || entry.tiles !== ctx.tiles || entry.dirtyVersion !== dirtyVersion || entry.totalTicks !== totalTicks) {
    entry = {
      ...walkCivCounts(ctx.tiles),
      tiles: ctx.tiles,
      dirtyVersion,
      totalTicks,
    };
    CIV_COUNTS_CACHE.set(ctx, entry);
  }
  const byCiv = minBuildProgress === 80 ? entry.countsByCiv80 : entry.countsByCiv100;
  return byCiv.get(civId) ?? EMPTY_COUNTS;
}

export function countCivStructureCached(
  ctx: Partial<Pick<WorldContext, 'tiles'>> | undefined,
  civId: number,
  st: StructureType,
  minBuildProgress: 80 | 100 = 100
): number {
  return getCivStructureCounts(ctx, civId, minBuildProgress).get(st) ?? 0;
}
