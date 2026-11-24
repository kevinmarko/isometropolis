/**
 * Vegetation: low-poly broadleaf and conifer trees for forests, parks, hills and scattered meadows.
 */
import { MAP_SIZE } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { groundHeightAt, hash01, isWaterTile } from './coords3d.ts';
import { GeoBatch, RGB, rgb, shade } from './geoKit.ts';

const LEAF: RGB[] = [rgb('#3f8f35'), rgb('#4fa443'), rgb('#367f2f'), rgb('#5aae47'), rgb('#2f7a30')];
const PINE: RGB[] = [rgb('#2d6b3a'), rgb('#245a35'), rgb('#336f3c')];
const TRUNK = rgb('#6b4a2e');

export function emitBroadleafTree(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB): void {
  g.box(x, y, z, 0.035 * s, 0.14 * s, 0.035 * s, TRUNK);
  const r = 0.13 * s;
  const cy = y + 0.11 * s;
  g.cylinder(x, cy, z, r * 0.55, r * 0.55, shade(col, 0.85), 7, r);
  g.dome(x, cy + r * 0.55, z, r, col, 7, 3, 1.15);
}

export function emitConifer(g: GeoBatch, x: number, y: number, z: number, s: number, col: RGB): void {
  g.box(x, y, z, 0.03 * s, 0.08 * s, 0.03 * s, TRUNK);
  g.cylinder(x, y + 0.06 * s, z, 0.12 * s, 0.22 * s, shade(col, 0.92), 6, 0);
  g.cylinder(x, y + 0.17 * s, z, 0.085 * s, 0.2 * s, col, 6, 0);
}

const PARK_QUADRANTS: ReadonlyArray<[number, number]> = [
  [-0.29, -0.29],
  [0.29, -0.29],
  [-0.29, 0.29],
  [0.29, 0.29],
];

export function buildVegetationChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const g = ctx.batches.solid;
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      if (isWaterTile(t)) continue;

      if (t.structure === 'park') {
        // Place 3-4 trees in the 4 quadrant lawns outside r = 0.25 so central fountain/gazebo/pond stay clear
        const skipQuad = hash01(tx, ty, 51) > 0.35 ? Math.floor(hash01(tx, ty, 52) * 4) : -1;
        for (let q = 0; q < 4; q++) {
          if (q === skipQuad) continue;
          const [qx, qz] = PARK_QUADRANTS[q];
          const jx = (hash01(tx, ty, 60 + q) - 0.5) * 0.08;
          const jz = (hash01(tx, ty, 70 + q) - 0.5) * 0.08;
          const px = tx + 0.5 + qx + jx;
          const pz = ty + 0.5 + qz + jz;
          if (px >= MAP_SIZE || pz >= MAP_SIZE) continue;
          const py = groundHeightAt(mesh, tiles, px, pz);
          const s = 0.72 + hash01(tx, ty, 80 + q) * 0.35;
          if (hash01(tx, ty, 90 + q) < 0.18) emitConifer(g, px, py, pz, s * 1.1, PINE[q % PINE.length]);
          else emitBroadleafTree(g, px, py, pz, s, LEAF[(tx * 3 + ty + q) % LEAF.length]);
        }
        continue;
      }

      let count = 0;
      let pineBias = 0.15;
      if (t.structure === 'none' && t.zone === 'none' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube) {
        if (t.terrain === 'forest') count = 4 + Math.floor(hash01(tx, ty, 1) * 3);
        else if (t.terrain === 'mountain') { count = hash01(tx, ty, 2) < 0.45 ? 2 : 0; pineBias = 0.9; }
        else if (t.terrain === 'hill') { count = hash01(tx, ty, 2) < 0.28 ? 2 : 0; pineBias = 0.6; }
        else if (t.terrain === 'grass' || t.terrain === 'fertile') count = hash01(tx, ty, 3) < 0.07 ? 1 + Math.floor(hash01(tx, ty, 4) * 2) : 0;
        if (t.terrain === 'forest' && t.elevation >= 3) pineBias = 0.75;
      }
      for (let i = 0; i < count; i++) {
        const px = tx + 0.15 + hash01(tx, ty, 10 + i) * 0.7;
        const pz = ty + 0.15 + hash01(tx, ty, 20 + i) * 0.7;
        if (px >= MAP_SIZE || pz >= MAP_SIZE) continue;
        const py = groundHeightAt(mesh, tiles, px, pz);
        const s = 0.85 + hash01(tx, ty, 30 + i) * 0.55;
        if (hash01(tx, ty, 40 + i) < pineBias) emitConifer(g, px, py, pz, s * 1.15, PINE[i % PINE.length]);
        else emitBroadleafTree(g, px, py, pz, s, LEAF[(tx * 3 + ty + i) % LEAF.length]);
      }
    }
  }
}
