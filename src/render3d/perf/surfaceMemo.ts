/**
 * Memoised `terrainSurfaceHeightAt` for one chunk build pass.
 *
 * `terrainSurfaceHeightAt` rebuilds the tile's `naturalTileSurface` (36 Catmull-Rom / terrace / shore-cap samples
 * plus a planarity check) on every call. The vegetation builder probes the surface 5 times per tree (height plus
 * a 4-point slope test), ~340k surface rebuilds for the showcase map, which made vegetation ~70% of all chunk
 * build time. This sampler builds each tile's surface once per pass and then interpolates exactly like
 * `terrainSurfaceHeightAt` (same code path, so results are bit-identical; see perfBudget.test.ts).
 *
 * Create one per build pass (the memo holds no invalidation logic): tiles can change between passes.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { groundHeightAt } from '../coords3d.ts';
import { isNaturalTile, naturalTileSurface, type TileSurface } from '../terrainField.ts';

export type SurfaceHeightFn = (x: number, z: number) => number;

export function makeSurfaceHeightSampler(mesh: TerrainMeshCache, tiles: Tile[][]): SurfaceHeightFn {
  const memo = new Map<number, TileSurface | null>();
  return (x: number, z: number): number => {
    const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(z)));
    const key = ty * MAP_SIZE + tx;
    let s = memo.get(key);
    if (s === undefined) {
      s = isNaturalTile(mesh, tiles[ty]?.[tx]) ? naturalTileSurface(mesh, tiles, tx, ty, false, true) : null;
      memo.set(key, s);
    }
    if (s === null) return groundHeightAt(mesh, tiles, x, z);
    // Same interpolation as terrainSurfaceHeightAt (terrainField.ts).
    if (s.exactAt) return s.exactAt(Math.max(0, Math.min(1, x - tx)), Math.max(0, Math.min(1, z - ty)));
    const fx = Math.max(0, Math.min(1, x - tx)) * s.sub;
    const fz = Math.max(0, Math.min(1, z - ty)) * s.sub;
    const i = Math.min(s.sub - 1, Math.floor(fx)), j = Math.min(s.sub - 1, Math.floor(fz));
    const u = fx - i, v = fz - j;
    const a = s.sample(i, j), b = s.sample(i + 1, j), c = s.sample(i + 1, j + 1), d = s.sample(i, j + 1);
    if (s.diag00_11) {
      if (u <= v) return a + (d - a) * v + (c - d) * u;
      return a + (b - a) * u + (c - b) * v;
    }
    if (u + v <= 1) return a + (b - a) * u + (d - a) * v;
    return c + (d - c) * (1 - u) + (b - c) * (1 - v);
  };
}
