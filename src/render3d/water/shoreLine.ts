/**
 * The drawn shoreline where natural land meets the sea (render only: which tiles are water never changes).
 *
 * Land and water tiles meet on a tile staircase, but the depth the water shader paints with is a smooth, blurred
 * distance to the shore. On a coast that runs diagonally the inner corner of every step therefore lay on the land side
 * of that smooth line: depth 0, where the shader is solid foam. Each step showed as a cream-white triangle, one tile
 * apart. Here each such corner is cut off by a straight chord between the two outer corners of the step (a "chamfer"):
 * terrain3d.ts draws ground over the triangle, and water3d.ts measures its shallow depth from the chord, so the foam
 * follows the line the player sees. Chamfers only touch natural ground at the waterline; quays, roads, canals and
 * anything built on the water keep their tile edges.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { isWaterTile } from '../coords3d.ts';
import { isNaturalTile } from '../terrainField.ts';

export interface ShoreChamfer {
  /** The inner corner of the step (a mesh vertex) and the water tile it belongs to. */
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  /** Direction along the shore to each side of the corner (unit, x only / y only) and how many tiles it runs. */
  ax: number;
  la: number;
  by: number;
  lb: number;
}

/** Longest step (tiles) one chord spans: a coast that drops one tile every three still reads as one line. */
export const CHAMFER_MAX = 3;
/**
 * How far past a chunk's border a tile can still decide what that chunk draws. A corner CHAMFER_MAX tiles out can have
 * its chord end on the border and shade 1 to 2 tiles into the chunk (FADE1), and the land beside that corner lies one
 * tile further out. chunkSignatures.ts hashes this many tiles around every chunk, so building on that land rebuilds
 * the neighbour whose shoreline it changes.
 */
export const CHAMFER_REACH = CHAMFER_MAX + 2;
/** The shallow depth follows the drawn line fully up to FADE0 tiles from it and is the plain field again from FADE1. */
const FADE0 = 0.5;
const FADE1 = 1.6;

/** Water with nothing on it: a pier, bridge or marina tile keeps its square edge. */
function openWater(t: Tile | undefined): boolean {
  return isWaterTile(t) && t!.structure === 'none' && t!.zone === 'none' && !t!.elevatedDeck;
}

/**
 * Tiles the shore runs straight from the corner of water tile (tx, ty), stepping (dx, dy), with land on the (lx, ly) side.
 * Arms cross 16-tile chunk borders (up to `CHAMFER_MAX`); `chunkSignatures.ts` hashes `CHAMFER_REACH` tiles around each chunk.
 */
function armLength(tiles: Tile[][], mesh: TerrainMeshCache, tx: number, ty: number, dx: number, dy: number, lx: number, ly: number): number {
  let n = 0;
  for (; n <= CHAMFER_MAX; n++) {
    const x = tx + dx * n, y = ty + dy * n;
    const t = tiles[y]?.[x];
    // the next inner corner: the two chamfers share the straight between them
    if (t && !isWaterTile(t)) return Math.floor(n / 2);
    if (!openWater(t)) return n;
    if (!isNaturalTile(mesh, tiles[y + ly]?.[x + lx])) return n;
  }
  return n;
}

/** The chamfers whose corner tile lies in [x0, x1) x [y0, y1). */
export function collectShoreChamfers(tiles: Tile[][], mesh: TerrainMeshCache, x0: number, y0: number, x1: number, y1: number): ShoreChamfer[] {
  const out: ShoreChamfer[] = [];
  const S = mesh.stride;
  for (let ty = Math.max(1, y0); ty < Math.min(MAP_SIZE - 1, y1); ty++) {
    for (let tx = Math.max(1, x0); tx < Math.min(MAP_SIZE - 1, x1); tx++) {
      if (!openWater(tiles[ty][tx])) continue;
      for (const sx of [-1, 1]) {
        if (!isNaturalTile(mesh, tiles[ty][tx + sx])) continue;
        for (const sy of [-1, 1]) {
          if (!isNaturalTile(mesh, tiles[ty + sy][tx]) || !isNaturalTile(mesh, tiles[ty + sy][tx + sx])) continue;
          let la = armLength(tiles, mesh, tx, ty, -sx, 0, 0, sy);
          let lb = armLength(tiles, mesh, tx, ty, 0, -sy, sx, 0);
          if (la < 1 || lb < 1) continue;
          if (la > 1 && lb > 1) la = lb = 1; // a real bay corner: only round it off
          la = Math.min(la, CHAMFER_MAX);
          lb = Math.min(lb, CHAMFER_MAX);
          const vx = sx > 0 ? tx + 1 : tx, vy = sy > 0 ? ty + 1 : ty;
          // The far side must be open water (never close a one-tile river), and the shore must be at the waterline.
          let ok = true;
          for (let k = 0; ok && k <= la; k++) ok = mesh.vertexH[vy * S + vx - sx * k] === 0 && isWaterTile(tiles[ty - sy]?.[tx - sx * k]);
          for (let k = 0; ok && k <= lb; k++) ok = mesh.vertexH[(vy - sy * k) * S + vx] === 0 && isWaterTile(tiles[ty - sy * k]?.[tx - sx]);
          if (ok) out.push({ vx, vy, tx, ty, ax: -sx, la, by: -sy, lb });
        }
      }
    }
  }
  return out;
}

/** Keys of the tile edges a chamfer covers, as `shoreEdgeKey` of the edge's low end. */
export function chamferEdges(c: ShoreChamfer): number[] {
  const keys: number[] = [];
  for (let k = 0; k < c.la; k++) keys.push(shoreEdgeKey(c.ax > 0 ? c.vx + k : c.vx - k - 1, c.vy, false));
  for (let k = 0; k < c.lb; k++) keys.push(shoreEdgeKey(c.vx, c.by > 0 ? c.vy + k : c.vy - k - 1, true));
  return keys;
}

/** Key of the tile edge from mesh vertex (vx, vy) to the next vertex along Z (`alongZ`) or X. */
export function shoreEdgeKey(vx: number, vy: number, alongZ: boolean): number {
  return (vy * (MAP_SIZE + 1) + vx) * 2 + (alongZ ? 1 : 0);
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const u = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - ax - dx * u, pz - az - dz * u);
}

/** How much shallower the water is drawn than the smooth field says, so depth 0 lies on the drawn shoreline. */
export type ShoreTrim = (x: number, z: number, sdf: number) => number;

const NO_TRIM: ShoreTrim = () => 0;

/**
 * Depth correction for the water tiles of one chunk. `forTile` returns the correction for samples on one tile; it is
 * a function of world position only, so neighbouring tiles agree along their shared edge. A straight coast needs none:
 * there the smooth field already is the distance to the tile edge.
 */
export function shoreTrimmer(tiles: Tile[][], mesh: TerrainMeshCache, x0: number, y0: number, x1: number, y1: number): (tx: number, ty: number) => ShoreTrim {
  const R = 2; // tiles a sample can be from the line and still be corrected (FADE1)
  const chamfers = collectShoreChamfers(tiles, mesh, x0 - R - CHAMFER_MAX, y0 - R - CHAMFER_MAX, x1 + R + CHAMFER_MAX, y1 + R + CHAMFER_MAX);
  return (tx, ty) => {
    const seg: number[] = []; // ax, az, bx, bz per piece of natural shoreline near the tile
    for (let y = ty - R; y <= ty + R; y++) {
      for (let x = tx - R; x <= tx + R; x++) {
        const t = tiles[y]?.[x];
        if (!t || !isNaturalTile(mesh, t)) continue;
        if (isWaterTile(tiles[y][x - 1])) seg.push(x, y, x, y + 1);
        if (isWaterTile(tiles[y][x + 1])) seg.push(x + 1, y, x + 1, y + 1);
        if (isWaterTile(tiles[y - 1]?.[x])) seg.push(x, y, x + 1, y);
        if (isWaterTile(tiles[y + 1]?.[x])) seg.push(x, y + 1, x + 1, y + 1);
      }
    }
    const near = chamfers.filter((c) => Math.abs(c.tx - tx) <= R + CHAMFER_MAX && Math.abs(c.ty - ty) <= R + CHAMFER_MAX);
    if (seg.length === 0 && near.length === 0) return NO_TRIM;
    return (x, z, sdf) => {
      if (sdf <= 0) return 0;
      let d = FADE1;
      for (let i = 0; i < seg.length; i += 4) d = Math.min(d, segDist(x, z, seg[i], seg[i + 1], seg[i + 2], seg[i + 3]));
      for (const c of near) {
        const u = (x - c.vx) * c.ax, v = (z - c.vy) * c.by;
        if (u >= 0 && v >= 0 && u / c.la + v / c.lb <= 1) return sdf; // under the drawn ground
        d = Math.min(d, segDist(x, z, c.vx + c.ax * c.la, c.vy, c.vx, c.vy + c.by * c.lb));
      }
      return Math.max(0, sdf - d) * Math.min(1, Math.max(0, (FADE1 - d) / (FADE1 - FADE0)));
    };
  };
}
