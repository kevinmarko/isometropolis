/**
 * Shared 3D world-space conventions for the Three.js renderer.
 *
 * World axes: X = tile x, Z = tile y, Y = up. Tile (tx, ty) occupies [tx, tx+1] x [ty, ty+1].
 * The orthographic camera reproduces the legacy 2:1 isometric projection pixel-for-pixel,
 * so 1 world unit horizontally = 24·√2 px (zoom 1) and vertically = cos(30°)·24·√2 px.
 */
import { ELEVATION_PX, MAP_SIZE, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';

/** Screen pixels per world unit along the ground axes at zoom 1. */
export const PX_PER_UNIT = 24 * Math.SQRT2;
/** Screen pixels per world unit of vertical height at zoom 1. */
export const PX_PER_UNIT_Y = Math.cos(Math.PI / 6) * PX_PER_UNIT;
/** World height of one terrain elevation level (ELEVATION_PX screen px). */
export const ELEV_UNIT = ELEVATION_PX / PX_PER_UNIT_Y;
/** World height of one building storey. */
export const FLOOR_H = 0.105;
/** Water surface height. Land at elevation 1 sits ELEV_UNIT above this. */
export const WATER_Y = -0.02;

/** Maximum vertical sea-level lift in world units (shared across terrain water, dynamic wakes, & effects). */
export const SEA_RISE_MAX_Y = 0.075;

/** World-space vertical surface lift from sim seaLevelCm (0..150 cm -> 0..0.075 units). */
export function computeSeaLevelLift(seaLevelCm: number | undefined): number {
  const cm = typeof seaLevelCm === 'number' && Number.isFinite(seaLevelCm) ? Math.max(0, Math.min(150, seaLevelCm)) : 0;
  return Number(((cm / 150) * SEA_RISE_MAX_Y).toFixed(4));
}
/** Lift of road surfaces above the terrain to avoid z-fighting. */
export const ROAD_LIFT = 0.012;
/** Elevated highway / el-rail deck height above local ground. */
export const HIGHWAY_DECK_H = 0.58;
/** Bridge deck height above the water surface. */
export const BRIDGE_DECK_Y = 0.42;

export const CHUNK = 16;
export const CHUNKS_PER_SIDE = MAP_SIZE / CHUNK;

export function isWaterTile(t: Tile | undefined | null): boolean {
  return !!t && t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water');
}

/** World-space Y of the tile's leveled base (pad height). */
export function tileBaseY(t: Tile): number {
  return t.elevation * ELEV_UNIT;
}

/**
 * Returns world heights of the tile's 4 world-space corners (NW=x0y0, NE=x1y0, SE=x1y1, SW=x0y1),
 * exactly matching the TerrainMeshCache corners used by 2D picking.
 */
export function tileCornerHeights(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number
): [number, number, number, number] {
  const t = tiles[ty]?.[tx];
  if (!t) return [0, 0, 0, 0];
  const N = MAP_SIZE;
  if (mesh.isPad[ty * N + tx] === 1 || isWaterTile(t)) {
    const e = t.elevation * ELEV_UNIT;
    return [e, e, e, e];
  }
  const S = mesh.stride;
  return [
    mesh.vertexH[ty * S + tx] * ELEV_UNIT,
    mesh.vertexH[ty * S + tx + 1] * ELEV_UNIT,
    mesh.vertexH[(ty + 1) * S + tx + 1] * ELEV_UNIT,
    mesh.vertexH[(ty + 1) * S + tx] * ELEV_UNIT,
  ];
}

/** Bilinear ground height at a continuous world (X, Z) position. */
export function groundHeightAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
  const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
  const fx = Math.max(0, Math.min(1, x - tx));
  const fz = Math.max(0, Math.min(1, z - ty));
  return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h11 * fx * fz + h01 * (1 - fx) * fz;
}

/** Deterministic hash in [0,1) for tile-based procedural variation. */
export function hash01(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}
