import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { isMultiTilePrimary } from '../sim/constants.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';

const LOD_KEYS = ['solid', 'emissive', 'glass', 'metal'] as const;

function batches(lod: boolean): ChunkBatches {
  const nb = (): GeoBatch => (lod ? new GeoBatch().enableLod() : new GeoBatch());
  return { solid: nb(), emissive: nb(), glass: nb(), metal: nb(), ground: new GeoBatch(), water: new GeoBatch() };
}

function tris(b: GeoBatch | null): number {
  return b ? b.vertexCount / 3 : 0;
}

describe('building LOD split', () => {
  it('moves tower detail into near-only batches, keeps the near view identical and makes the far view cheaper', () => {
    const state = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    // chunk holding the first completed office tower
    let cx = -1, cy = -1;
    for (let y = 0; y < state.tiles.length && cx < 0; y++) {
      for (let x = 0; x < state.tiles[y].length; x++) {
        const t = state.tiles[y][x];
        if (t.structure === 'office_tower' && t.buildProgress >= 100 && isMultiTilePrimary(t)) {
          cx = Math.floor(x / CHUNK);
          cy = Math.floor(y / CHUNK);
          break;
        }
      }
    }
    expect(cx).toBeGreaterThanOrEqual(0);
    const build = (lod: boolean): ChunkBatches => {
      const b = batches(lod);
      buildBuildingsChunk({ state, tiles: state.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: b });
      return b;
    };
    const plain = build(false);
    const lod = build(true);
    let plainT = 0, core = 0, near = 0, far = 0;
    for (const k of LOD_KEYS) {
      plainT += tris(plain[k]);
      core += tris(lod[k]);
      near += tris(lod[k].lodNear);
      far += tris(lod[k].lodFar);
    }
    expect(near).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(0);
    // near LOD (core + near-only) is exactly the full-detail build
    expect(core + near).toBe(plainT);
    // far LOD (core + far-only) is substantially cheaper
    expect(core + far).toBeLessThan(plainT * 0.8);

    // packed geometry exposes contiguous near / far draw ranges
    const g = lod.solid.toGeometry();
    expect(g).not.toBeNull();
    const r = g!.userData.lodRange;
    expect(r.nearStart).toBe(0);
    expect(r.nearCount).toBe((tris(lod.solid) + tris(lod.solid.lodNear)) * 3);
    expect(r.farStart).toBe(tris(lod.solid.lodNear) * 3);
    expect(r.farCount).toBe((tris(lod.solid) + tris(lod.solid.lodFar)) * 3);
    expect(g!.drawRange.count).toBe(r.nearCount);
  });
});
