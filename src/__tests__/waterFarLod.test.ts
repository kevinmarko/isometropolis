import { afterEach, describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { buildWaterChunk } from '../render3d/water3d.ts';

function batches(lod: boolean): ChunkBatches {
  const g = (): GeoBatch => new GeoBatch();
  return {
    solid: g(), emissive: g(), glass: g(), metal: g(),
    ground: lod ? g().enableLod() : g(),
    water: g(),
  };
}

/** Every triangle of a batch as a canonical string (positions, normals, colours, depth), sorted. */
function triSet(parts: GeoBatch[]): string[] {
  const out: string[] = [];
  for (const b of parts) {
    for (let t = 0; t < b.pos.length / 9; t++) {
      const v: string[] = [];
      for (let k = 0; k < 3; k++) {
        const i = (t * 3 + k) * 3;
        v.push(`${b.pos[i]},${b.pos[i + 1]},${b.pos[i + 2]}|${b.nor[i]},${b.nor[i + 1]},${b.nor[i + 2]}|${b.col[i]},${b.col[i + 1]},${b.col[i + 2]}|${b.emis[t * 3 + k]}`);
      }
      out.push(v.join(';'));
    }
  }
  return out.sort();
}

const state = createShowcaseMetropolis();
const mesh = getTerrainMeshCache();
mesh.invalidate();
mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);

function build(cx: number, cy: number, lod: boolean): GeoBatch {
  const b = batches(lod);
  const ctx: ChunkBuildContext = {
    state, tiles: state.tiles, mesh,
    x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK,
    season: 'Summer', batches: b,
  };
  buildWaterChunk(ctx);
  return b.water;
}

describe('far water LOD', () => {
  afterEach(() => {
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
  });

  it('near range is bit-identical to the plain build, far range is smaller', () => {
    let waterChunks = 0, mergedChunks = 0, plainTris = 0, farTris = 0;
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const plain = build(cx, cy, false);
        if (plain.pos.length === 0) continue;
        waterChunks++;
        const lod = build(cx, cy, true);
        const near = triSet([lod.lodNear!, lod]);
        expect(near.length).toBe(plain.pos.length / 9);
        expect(near).toEqual(triSet([plain]));
        const nFar = lod.pos.length / 9 + lod.lodFar!.pos.length / 9;
        expect(nFar).toBeLessThanOrEqual(plain.pos.length / 9);
        if (lod.lodFar!.pos.length > 0) mergedChunks++;
        plainTris += plain.pos.length / 9;
        farTris += nFar;
      }
    }
    expect(waterChunks).toBeGreaterThan(5);
    expect(mergedChunks).toBeGreaterThan(5);
    expect(farTris).toBeLessThan(plainTris * 0.7);
  });

  it('plain batches and farWater=false keep today output', () => {
    (globalThis as { __perfAB?: unknown }).__perfAB = { farWater: false };
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy += 3) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx += 3) {
        const off = build(cx, cy, true);
        expect(off.lodNear && off.lodNear.pos.length).toBeFalsy();
        expect(off.lodFar && off.lodFar.pos.length).toBeFalsy();
        delete (globalThis as { __perfAB?: unknown }).__perfAB;
        const plain = build(cx, cy, false);
        expect(plain.lodNear).toBeNull();
        expect(off.pos).toEqual(plain.pos);
        expect(off.emis).toEqual(plain.emis);
        expect(off.col).toEqual(plain.col);
        (globalThis as { __perfAB?: unknown }).__perfAB = { farWater: false };
      }
    }
  });
});
