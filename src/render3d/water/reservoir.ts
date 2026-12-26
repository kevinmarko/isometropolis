/**
 * Impounded upland reservoir water surface & shoreline rim hook (for Phase 4 B3 `hydro_dam`).
 *
 * Backward-compatible contract on `Tile` (no `src/types.ts` change required):
 *   - `reservoirDepth?: number` — positive impounded depth (> 0) activates the reservoir water surface.
 *   - `reservoirWaterY?: number` — optional explicit world-space Y elevation of the impounded water plane.
 *     When omitted or non-finite, defaults to `max(tileBaseY(t), terrainSurfaceHeightAt(center)) + reservoirDepth`.
 *
 * Tiles without a positive `reservoirDepth` emit zero geometry (zero visual or perf impact).
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { WATER_Y, isWaterTile, tileBaseY } from '../coords3d.ts';
import { rgb, shade, type GeoBatch, type RGB, type V3 } from '../geoKit.ts';
import { terrainSurfaceHeightAt } from '../terrainField.ts';

/**
 * Optional impounded reservoir tile fields populated by `hydro_dam` (Phase 4 B3) on upstream highland tiles.
 */
export interface ReservoirTileFields {
  /** Positive impounded water depth above the tile ground (world Y units, e.g. 0.15..1.2). */
  reservoirDepth?: number;
  /**
   * Optional explicit world-space Y height of the impounded reservoir surface.
   * When omitted or non-finite, defaults to `max(tileBaseY(t), terrainSurfaceHeightAt(tx + 0.5, ty + 0.5)) + reservoirDepth`.
   */
  reservoirWaterY?: number;
}

/** Tiny coplanar seam overlap between adjacent reservoir tiles sharing the same water level. */
const RESERVOIR_SEAM_OVERLAP = 0.004;
/**
 * Minimum elevation above ocean WATER_Y (-0.02) for an upland reservoir surface (= +0.03).
 * Strictly above the `step(transformed.y, 0.0)` ocean guard in `water3d.ts` so no reservoir
 * ever receives ocean sea-level rise or storm swell.
 */
export const MIN_RESERVOIR_Y = WATER_Y + 0.05;

const C_RIM_STONE: RGB = rgb('#6c7a82');
const C_RIM_TOP: RGB = rgb('#8ea3ad');
const C_RIM_FOAM: RGB = rgb('#cfe8ee');

const CARDINALS: ReadonlyArray<readonly [number, number]> = [
  [0, -1], // N (-Z)
  [1, 0],  // E (+X)
  [0, 1],  // S (+Z)
  [-1, 0], // W (-X)
];

/** Reads the optional `reservoirDepth` field safely; returns 0 when absent, non-finite, or <= 0. */
export function getReservoirDepth(t: Tile | undefined | null): number {
  if (!t) return 0;
  const raw = (t as Tile & ReservoirTileFields).reservoirDepth;
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/** True when `t` carries an active impounded upland reservoir (`reservoirDepth > 0`). */
export function isReservoirTile(t: Tile | undefined | null): boolean {
  if (!t) return false;
  const depth = getReservoirDepth(t);
  if (depth <= 0) return false;
  if (isWaterTile(t)) {
    const wy = (t as Tile & ReservoirTileFields).reservoirWaterY;
    return typeof wy === 'number' && Number.isFinite(wy) && wy >= MIN_RESERVOIR_Y;
  }
  return true;
}

/** Resolves the world-space Y elevation of an impounded reservoir tile's calm water surface. */
export function resolveReservoirSurfaceY(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  tx: number,
  ty: number
): number {
  const t = tiles[ty]?.[tx];
  if (!t) return MIN_RESERVOIR_Y;
  const fields = t as Tile & ReservoirTileFields;
  if (typeof fields.reservoirWaterY === 'number' && Number.isFinite(fields.reservoirWaterY)) {
    return Math.max(MIN_RESERVOIR_Y, fields.reservoirWaterY);
  }
  const depth = getReservoirDepth(t);
  const baseY = tileBaseY(t);
  const surfY = terrainSurfaceHeightAt(mesh, tiles, tx + 0.5, ty + 0.5);
  const groundY = Math.max(baseY, surfY);
  return Math.max(MIN_RESERVOIR_Y, groundY + depth);
}

/** True if the neighbour structure is a dam face that should meet the reservoir water flush without a stone rim. */
function isDamLikeStructure(t: Tile | undefined | null): boolean {
  if (!t) return false;
  const st = t.structure as string;
  return st === 'hydro_dam' || st === 'flood_dam' || st === 'seawall';
}

/**
 * Emits elevated turquoise/alpine reservoir water sheets (into `ctx.batches.water`) and subtle shoreline rims
 * (into `ctx.batches.solid` / `lodNear`) for any tiles in the chunk carrying `reservoirDepth > 0`.
 *
 * Returns the number of reservoir tiles rendered in this chunk (0 on maps without reservoirs).
 */
export function emitReservoirChunk(
  ctx: ChunkBuildContext,
  refl: ((x: number, z: number, out: [number, number, number]) => boolean) | null
): number {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  let count = 0;

  // Fast scan: skip allocating anything when the chunk has no reservoir tiles.
  for (let ty = y0; ty < y1; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = x0; tx < x1; tx++) {
      if (isReservoirTile(row[tx])) {
        count++;
        break;
      }
    }
    if (count > 0) break;
  }
  if (count === 0) return 0;

  count = 0;
  const w = ctx.batches.water;
  const solidCore = ctx.batches.solid;
  const solidNear = solidCore.lodNear ?? solidCore;
  const tint: [number, number, number] = [0, 0, 0];

  const pushWater = (x: number, y: number, z: number, dep: number): void => {
    if (refl && refl(x, z, tint)) {
      w.pushVertex(x, y, z, 0, 1, 0, tint[0], tint[1], tint[2], dep);
    } else {
      w.pushVertex(x, y, z, 0, 1, 0, 0, 0, 0, dep);
    }
  };

  const hasReservoir = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return false;
    return isReservoirTile(tiles[ty]?.[tx]);
  };

  for (let ty = y0; ty < y1; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = x0; tx < x1; tx++) {
      const t = row[tx];
      if (!isReservoirTile(t)) continue;
      count++;

      const depth = getReservoirDepth(t);
      const surfY = resolveReservoirSurfaceY(tiles, mesh, tx, ty);

      // Determine adjacent reservoir connectivity for smooth shoreline depth & crack-free coplanar joins.
      const rN = hasReservoir(tx, ty - 1);
      const rE = hasReservoir(tx + 1, ty);
      const rS = hasReservoir(tx, ty + 1);
      const rW = hasReservoir(tx - 1, ty);
      const rNE = hasReservoir(tx + 1, ty - 1);
      const rSE = hasReservoir(tx + 1, ty + 1);
      const rSW = hasReservoir(tx - 1, ty + 1);
      const rNW = hasReservoir(tx - 1, ty - 1);

      // Depth encoded in aEmis drives water3d's turquoise/alpine lagoon-to-shelf gradient + crisp edge foam.
      const dInt = Math.min(2.2, Math.max(0.55, 0.65 + depth * 1.15));
      const dShore = 0.14;
      const dCorner = 0.22;

      const vertexDepth = (sx: number, sz: number): number => {
        if (sx === 1 && sz === 1) return dInt;
        const onW = sx === 0;
        const onE = sx === 2;
        const onN = sz === 0;
        const onS = sz === 2;
        if ((onW && !rW) || (onE && !rE) || (onN && !rN) || (onS && !rS)) return dShore;
        if (onW && onN && !rNW) return dCorner;
        if (onE && onN && !rNE) return dCorner;
        if (onE && onS && !rSE) return dCorner;
        if (onW && onS && !rSW) return dCorner;
        return dInt;
      };

      // Slight overlap only onto adjacent reservoir tiles at matching elevation so interior joins never crack.
      const sameLevel = (nx: number, ny: number): boolean =>
        hasReservoir(nx, ny) && Math.abs(resolveReservoirSurfaceY(tiles, mesh, nx, ny) - surfY) < 0.015;
      const gW = sameLevel(tx - 1, ty) ? RESERVOIR_SEAM_OVERLAP : 0;
      const gE = sameLevel(tx + 1, ty) ? RESERVOIR_SEAM_OVERLAP : 0;
      const gN = sameLevel(tx, ty - 1) ? RESERVOIR_SEAM_OVERLAP : 0;
      const gS = sameLevel(tx, ty + 1) ? RESERVOIR_SEAM_OVERLAP : 0;

      // 2x2 water sheet per reservoir tile (8 triangles, smooth shoreline-to-interior depth gradient).
      const xs = [tx - gW, tx + 0.5, tx + 1 + gE];
      const zs = [ty - gN, ty + 0.5, ty + 1 + gS];
      for (let sz = 0; sz < 2; sz++) {
        for (let sx = 0; sx < 2; sx++) {
          const ax = xs[sx], bx = xs[sx + 1];
          const az = zs[sz], bz = zs[sz + 1];
          const da = vertexDepth(sx, sz);
          const db = vertexDepth(sx + 1, sz);
          const dc = vertexDepth(sx + 1, sz + 1);
          const dd = vertexDepth(sx, sz + 1);
          pushWater(ax, surfY, az, da);
          pushWater(ax, surfY, bz, dd);
          pushWater(bx, surfY, bz, dc);
          pushWater(ax, surfY, az, da);
          pushWater(bx, surfY, bz, dc);
          pushWater(bx, surfY, az, db);
        }
      }
      w.useEmis = true;

      // Subtle wet-stone shoreline rim & foam lip along non-reservoir land edges (flush against dams).
      const needsRim = (dir: number): boolean => {
        const [dx, dy] = CARDINALS[dir];
        const nx = tx + dx;
        const ny = ty + dy;
        const nt = nx >= 0 && ny >= 0 && nx < MAP_SIZE && ny < MAP_SIZE ? tiles[ny]?.[nx] : undefined;
        return !isReservoirTile(nt) && !isWaterTile(nt) && !isDamLikeStructure(nt);
      };
      const rimN = needsRim(0);
      const rimE = needsRim(1);
      const rimS = needsRim(2);
      const rimW = needsRim(3);
      if (rimN) emitReservoirRimEdge(solidNear, tx, ty, 0, surfY, rimN, rimE, rimS, rimW);
      if (rimE) emitReservoirRimEdge(solidNear, tx, ty, 1, surfY, rimN, rimE, rimS, rimW);
      if (rimS) emitReservoirRimEdge(solidNear, tx, ty, 2, surfY, rimN, rimE, rimS, rimW);
      if (rimW) emitReservoirRimEdge(solidNear, tx, ty, 3, surfY, rimN, rimE, rimS, rimW);
    }
  }

  return count;
}

/**
 * Emits a subtle wet-stone alpine shoreline rim + pale waterline foam lip along one outer edge of a reservoir tile.
 * Kept strictly flush within `[tx, tx + 1] × [ty, ty + 1]`, with E/W rims & foam trimmed cleanly against N/S
 * corners so 90° basin corners butt together with zero coplanar overlap.
 * `dir`: 0 = N (-Z), 1 = E (+X), 2 = S (+Z), 3 = W (-X).
 */
function emitReservoirRimEdge(
  b: GeoBatch,
  tx: number,
  ty: number,
  dir: number,
  surfY: number,
  rimN: boolean,
  rimE: boolean,
  rimS: boolean,
  rimW: boolean
): void {
  const rimWSize = 0.068;
  const rimTopY = surfY + 0.018;
  const rimBotY = surfY - 0.036;
  const foamW = 0.042;
  const foamGap = 0.002;
  const foamY = surfY + 0.008;

  if (dir === 0 || dir === 2) {
    // N (-Z) and S (+Z) rims own the full tile width [tx, tx + 1] (including 90° basin corners).
    const zCtr = dir === 0 ? ty + rimWSize * 0.5 : ty + 1 - rimWSize * 0.5;
    b.box(tx + 0.5, rimBotY, zCtr, 1.0, rimTopY - rimBotY, rimWSize, C_RIM_STONE, {
      top: C_RIM_TOP,
      noBottom: true,
    });
    // Pale foam ribbon just inside the inner water edge of the rim, trimmed inside W/E rims.
    const x0 = tx + (rimW ? rimWSize + foamGap : 0.01);
    const x1 = tx + 1 - (rimE ? rimWSize + foamGap : 0.01);
    if (x1 - x0 > 0.02) {
      const zMin = dir === 0 ? ty + rimWSize + foamGap : ty + 1 - rimWSize - foamGap - foamW;
      const zMax = zMin + foamW;
      emitUpQuad(
        b,
        [x0, foamY, zMin],
        [x1, foamY, zMin],
        [x1, foamY, zMax],
        [x0, foamY, zMax],
        shade(C_RIM_FOAM, 0.96)
      );
    }
  } else {
    // E (+X) and W (-X) rims stay strictly inside [tx, tx + 1] and trim cleanly against N/S rims at corners.
    const xCtr = dir === 3 ? tx + rimWSize * 0.5 : tx + 1 - rimWSize * 0.5;
    const z0 = ty + (rimN ? rimWSize : 0);
    const z1 = ty + 1 - (rimS ? rimWSize : 0);
    const zLen = z1 - z0;
    if (zLen > 0.02) {
      b.box(xCtr, rimBotY, (z0 + z1) * 0.5, rimWSize, rimTopY - rimBotY, zLen, shade(C_RIM_STONE, 0.95), {
        top: C_RIM_TOP,
        noBottom: true,
      });
    }
    // Pale foam ribbon trimmed cleanly between N and S foam strips so corners never overlap at foamY.
    const fz0 = ty + (rimN ? rimWSize + foamGap + foamW + foamGap : 0.01);
    const fz1 = ty + 1 - (rimS ? rimWSize + foamGap + foamW + foamGap : 0.01);
    if (fz1 - fz0 > 0.02) {
      const xMin = dir === 3 ? tx + rimWSize + foamGap : tx + 1 - rimWSize - foamGap - foamW;
      const xMax = xMin + foamW;
      emitUpQuad(
        b,
        [xMin, foamY, fz0],
        [xMax, foamY, fz0],
        [xMax, foamY, fz1],
        [xMin, foamY, fz1],
        shade(C_RIM_FOAM, 0.96)
      );
    }
  }
}

/** Upward-facing (+Y normal) quad helper. */
function emitUpQuad(b: GeoBatch, a: V3, c1: V3, c2: V3, d: V3, col: RGB): void {
  const ux = c1[0] - a[0], uz = c1[2] - a[2];
  const vx = c2[0] - a[0], vz = c2[2] - a[2];
  // Cross product (c1 - a) x (c2 - a) y-component is uz * vx - ux * vz
  if (uz * vx - ux * vz >= 0) b.quad(a, c1, c2, d, col);
  else b.quad(a, d, c2, c1, col);
}
