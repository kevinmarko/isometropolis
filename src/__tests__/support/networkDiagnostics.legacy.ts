/**
 * Road-network diagnostics for the "Gaps" overlay: dead-end roads and buildings that no connected road reaches.
 * Pure functions over the tile grid, shared by the 2D overlay tint, the 3D overlay geometry and the tests.
 */
import { MAP_SIZE, type StructureType, type Tile } from '../../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { isRoadPassable } from '../../sim/maritime.ts';

export interface TileCoord {
  x: number;
  y: number;
}

/** A building has to be at least this built before a missing road counts as a problem (matches the sim's road check). */
export const DISCONNECTED_MIN_PROGRESS = 40;

/** Structures that are not buildings (no road access needed): terrain features, linear works and the road itself. */
const NON_BUILDING: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'ruins',
  'wall',
  'aqueduct',
  'canal',
  'park',
  'quay',
  'pedestrian_street',
  'rail_track',
  'rail_bridge',
  'sea_fort',
  'lighthouse',
]);

type Grid = ReadonlyArray<ReadonlyArray<Tile>>;

/** Anything a car or a pedestrian can travel along. */
function isTravelTile(t: Tile | undefined): boolean {
  return Boolean(t) && (isRoadPassable(t) || t!.structure === 'pedestrian_street');
}

const ORTHO: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

const DIAG: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, -1, 1, 4], // NE <-> SW
  [1, 1, 2, 8], // SE <-> NW
  [-1, 1, 4, 1], // SW <-> NE
  [-1, -1, 8, 2], // NW <-> SE
];

/** Road tiles with exactly one walkable / driveable orthogonal neighbour that are not on the map edge. */
export function findDeadEnds(tiles: Grid): TileCoord[] {
  const out: TileCoord[] = [];
  for (let y = 1; y < MAP_SIZE - 1; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 1; x < MAP_SIZE - 1; x++) {
      const t = row[x];
      if (!t || !isTravelTile(t) || t.buildProgress < 100) continue;
      let n = 0;
      for (const [dx, dy] of ORTHO) if (isTravelTile(tiles[y + dy]?.[x + dx])) n++;
      if (n <= 1) {
        // Diagonal links (tile.diagEdges: NE=1, SE=2, SW=4, NW=8), set on either end of the link.
        const selfDiag = t.diagEdges ?? 0;
        for (const [dx, dy, bit, opp] of DIAG) {
          const nt = tiles[y + dy]?.[x + dx];
          if (isTravelTile(nt) && ((selfDiag & bit) !== 0 || ((nt!.diagEdges ?? 0) & opp) !== 0)) n++;
        }
      }
      if (n === 1) out.push({ x, y });
    }
  }
  return out;
}

/** True for a building tile (primary or secondary of a multi-tile footprint) that needs road access. */
function isBuildingTile(t: Tile): boolean {
  return t.structure !== undefined && !NON_BUILDING.has(t.structure) && !isRoadPassable(t) && t.ownerCivId !== null;
}

/**
 * Buildings (one entry per building, at its origin tile) with buildProgress >= 40 whose footprint touches no
 * roadConnected road: neither a footprint tile nor any neighbour of the footprint is a connected road.
 */
export function findDisconnectedBuildings(tiles: Grid): TileCoord[] {
  const out: TileCoord[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (!t || !isBuildingTile(t) || t.buildProgress < DISCONNECTED_MIN_PROGRESS) continue;
      if (t.multiTileOrigin && !isMultiTilePrimary(t)) continue;
      const size = t.multiTileOrigin ? getMultiTileSize(t) : { w: 1, h: 1 };
      if (footprintTouchesConnectedRoad(tiles, x, y, size.w, size.h)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

function footprintTouchesConnectedRoad(tiles: Grid, x0: number, y0: number, w: number, h: number): boolean {
  for (let y = y0 - 1; y <= y0 + h; y++) {
    for (let x = x0 - 1; x <= x0 + w; x++) {
      const t = tiles[y]?.[x];
      if (!t) continue;
      const inside = x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
      if (!inside && (x < x0 || x >= x0 + w) && (y < y0 || y >= y0 + h)) continue; // corners touch nothing
      if (t.roadConnected && (isRoadPassable(t) || inside)) return true;
    }
  }
  return false;
}

export interface NetworkGaps {
  deadEnds: TileCoord[];
  disconnected: TileCoord[];
}

export function findNetworkGaps(tiles: Grid): NetworkGaps {
  return { deadEnds: findDeadEnds(tiles), disconnected: findDisconnectedBuildings(tiles) };
}

/** Tile -> gap kind lookup for the 2D overlay, with the building footprints expanded. Cached per grid + version. */
export type GapKind = 'dead_end' | 'disconnected';
let cacheTiles: Grid | null = null;
let cacheVersion = -1;
let cacheMap: Map<number, GapKind> = new Map();

export function networkGapMap(tiles: Grid, version: number): Map<number, GapKind> {
  if (cacheTiles === tiles && cacheVersion === version) return cacheMap;
  const m = new Map<number, GapKind>();
  const gaps = findNetworkGaps(tiles);
  for (const d of gaps.deadEnds) m.set(d.y * MAP_SIZE + d.x, 'dead_end');
  for (const b of gaps.disconnected) {
    const t = tiles[b.y][b.x];
    const size = t.multiTileOrigin ? getMultiTileSize(t) : { w: 1, h: 1 };
    for (let dy = 0; dy < size.h; dy++) for (let dx = 0; dx < size.w; dx++) m.set((b.y + dy) * MAP_SIZE + b.x + dx, 'disconnected');
  }
  cacheTiles = tiles;
  cacheVersion = version;
  cacheMap = m;
  return m;
}
