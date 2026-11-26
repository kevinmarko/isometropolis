import { MAP_SIZE, type StructureType, type Tile } from "../types.ts";

/**
 * Cache of the tiles whose structure a realtime structure scan reads (blockades, supply hubs, aura lookups,
 * drawbridges), in row-major order. Only `structure` decides membership: owner, buildProgress, multiTileOrigin
 * and blockaded are read live each step, so their writers need no invalidation. Consumers also re-read
 * `structure` live, so a tile that lost its structure drops out even before the cache is rebuilt.
 *
 * Invalidation: a write that may set `structure` to or from a value in SCAN_STRUCTURES must call
 * bumpStructureRevision(). stepWorldTick bumps at its start and end, which covers world-tick-only writers
 * (civAi zoning and AI builds). Replacing `tiles` (restore, load) misses the cache by array identity.
 * Road-only writers that move between 'none', 'road' and 'bridge' (citySystems road linking) need no bump.
 */
export const SCAN_STRUCTURES: ReadonlySet<StructureType> =
  new Set<StructureType>([
    "dock",
    "cargo_seaport",
    "sea_fort",
    "town_hall",
    "barracks",
    "citadel",
    "forge",
    "warehouse",
    "granary",
    "train_station",
    "airdock",
    "ferry_terminal",
    "hospital",
    "drawbridge",
  ]);

let structureRevision = 0;

/** Marks every structure scan cache stale. Call after writing `structure` on any tile outside the world tick. */
export function bumpStructureRevision(): void {
  structureRevision++;
}

export interface StructureScanEntry {
  rev: number;
  /** Tiles whose structure was in SCAN_STRUCTURES at build time, row-major y then x. Never mutated. */
  tiles: readonly Tile[];
  /** Grid index (y * MAP_SIZE + x) of each entry in `tiles`. */
  gridIndex: readonly number[];
}

const cache = new WeakMap<Tile[][], StructureScanEntry>();

/**
 * Full scan of the map. Also clears `blockaded` on every tile that is not a dock or seaport, as
 * evaluateNavalBlockades' own scan does. Between scans only a listed tile can need that clearing.
 */
function scanStructureTiles(grid: Tile[][]): StructureScanEntry {
  const tiles: Tile[] = [];
  const gridIndex: number[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = grid[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const s = t.structure;
      if (s !== "dock" && s !== "cargo_seaport" && t.blockaded)
        t.blockaded = false;
      if (SCAN_STRUCTURES.has(s)) {
        tiles.push(t);
        gridIndex.push(y * MAP_SIZE + x);
      }
    }
  }
  return { rev: structureRevision, tiles, gridIndex };
}

/** Cached structure tiles for this grid, rebuilt when the revision moved or the grid object changed. */
export function getStructureScan(grid: Tile[][]): StructureScanEntry {
  const hit = cache.get(grid);
  if (hit && hit.rev === structureRevision) return hit;
  const fresh = scanStructureTiles(grid);
  cache.set(grid, fresh);
  return fresh;
}

/**
 * Test helper: true when the cached entry (if still current) lists exactly the tiles a fresh scan would. With
 * `additionsOnly`, only checks that no SCAN_STRUCTURES tile is missing from the cache (removals are safe because
 * consumers re-read structure). Does not modify anything.
 */
export function isStructureScanFresh(
  grid: Tile[][],
  additionsOnly = false,
): boolean {
  const hit = cache.get(grid);
  if (!hit || hit.rev !== structureRevision) return true;
  const listed = new Set(hit.tiles);
  let n = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = grid[y][x];
      if (!SCAN_STRUCTURES.has(t.structure)) continue;
      if (!listed.has(t)) return false;
      if (
        !additionsOnly &&
        (hit.tiles[n] !== t || hit.gridIndex[n] !== y * MAP_SIZE + x)
      )
        return false;
      n++;
    }
  }
  return additionsOnly || n === hit.tiles.length;
}
