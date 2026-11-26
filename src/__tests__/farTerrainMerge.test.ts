/**
 * Far-only terrain merge (perf/farTerrainMerge.ts): the near draw range must stay bit-identical to the full-detail
 * build, attribute by attribute (positions, normals, colours, emissive), not just in triangle count.
 *
 * Plain tiles move from the shared core to `lodNear`, so the ground near range holds exactly the same triangles in a
 * different buffer order (terrain tiles never overlap each other, and the only `lodNear` content they now precede,
 * tree contact blobs, is lifted above the ground, so draw order cannot change a depth tie). Every other batch is
 * compared in order.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { GeoLodRange } from '../render3d/geoKit.ts';
import { BUILDERS, makeBatches } from '../render3d/renderer3d.ts';
import type { WorldState } from '../sim/engine.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { mergePlainTiles, quadFoldOk } from '../render3d/perf/farTerrainMerge.ts';

/** Bay (coast + water), two hill chunks (most far strata), downtown + coast bookmark, bridges bookmark, map corner. */
const SAMPLE = [117, 116, 90, 119, 120, 0];
const KEYS = ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'treeNear', 'treeFar'] as const;
const AB = globalThis as { __perfAB?: PerfAB };

function buildChunk(state: WorldState, id: number, lod: boolean, ab?: PerfAB): ChunkBatches {
  const prev = AB.__perfAB;
  AB.__perfAB = ab;
  try {
    const batches = makeBatches();
    if (!lod) {
      for (const k of ['ground', 'solid', 'emissive', 'glass', 'metal', 'water'] as const) {
        batches[k].lodNear = null;
        batches[k].lodFar = null;
      }
    }
    const cx = id % CHUNKS_PER_SIDE, cy = Math.floor(id / CHUNKS_PER_SIDE);
    const mesh = getTerrainMeshCache();
    for (const b of BUILDERS) b({ state, tiles: state.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches });
    return batches;
  } finally {
    AB.__perfAB = prev;
  }
}

/** Triangles of a draw range as exact attribute bit patterns: `stride` uint32 per triangle (position, normal, colour, aEmis). */
interface TriSet {
  u: Uint32Array;
  stride: number;
  count: number;
}

/** The near (or far) draw range of one batch's packed geometry, as it would be drawn. */
function rangeTris(batches: ChunkBatches, k: (typeof KEYS)[number], far = false): TriSet {
  const g = batches[k]?.toGeometry();
  if (!g) return { u: new Uint32Array(0), stride: 0, count: 0 };
  const r = g.userData.lodRange as GeoLodRange | undefined;
  const n = g.getAttribute('position').count;
  const start = r ? (far ? r.farStart : r.nearStart) : 0;
  const count = r ? (far ? r.farCount : r.nearCount) : n;
  const attrs = ['position', 'normal', 'color', 'aEmis']
    .map((a) => g.getAttribute(a))
    .filter((a) => !!a)
    .map((a) => ({ u: new Uint32Array((a.array as Float32Array).buffer), s: a.itemSize }));
  const stride = attrs.reduce((s, a) => s + 3 * a.s, 0);
  const u = new Uint32Array((count / 3) * stride);
  let o = 0;
  for (let v = start; v < start + count; v += 3) {
    for (const a of attrs) for (let i = v * a.s; i < (v + 3) * a.s; i++) u[o++] = a.u[i];
  }
  return { u, stride, count: count / 3 };
}

/** Exact equality of two triangle lists, in order. */
function sameOrdered(a: TriSet, b: TriSet): boolean {
  if (a.count !== b.count || a.stride !== b.stride || a.u.length !== b.u.length) return false;
  for (let i = 0; i < a.u.length; i++) if (a.u[i] !== b.u[i]) return false;
  return true;
}

/** Exact equality of two triangle multisets (lexicographic sort of the raw attribute bits; no hashing). */
function sameTriangles(a: TriSet, b: TriSet): boolean {
  if (a.count !== b.count || a.stride !== b.stride) return false;
  const S = a.stride;
  const sorted = (t: TriSet): Uint32Array => {
    const idx = Array.from({ length: t.count }, (_, i) => i);
    idx.sort((p, q) => {
      for (let i = 0; i < S; i++) {
        const d = t.u[p * S + i] - t.u[q * S + i];
        if (d !== 0) return d;
      }
      return 0;
    });
    const out = new Uint32Array(t.u.length);
    idx.forEach((i, r) => out.set(t.u.subarray(i * S, (i + 1) * S), r * S));
    return out;
  };
  const sa = sorted(a), sb = sorted(b);
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false;
  return true;
}

describe('far terrain merge keeps the near LOD bit-identical (sample chunks: bay, hills, downtown, bridges, corner)', () => {
  let state: WorldState;
  beforeAll(() => {
    state = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  }, 60_000);

  it('near range holds exactly the full-detail (plain-batch) triangles, attribute bits per triangle', () => {
    let tris = 0;
    for (const id of SAMPLE) {
      const lod = buildChunk(state, id, true);
      const plain = buildChunk(state, id, false);
      for (const k of KEYS) {
        // (building `detail()` LOD packs near-only detail first, so only the multiset matches the plain build)
        const a = rangeTris(lod, k), b = rangeTris(plain, k);
        expect(a.count, `chunk ${id} ${k} near count`).toBe(b.count);
        expect(sameTriangles(a, b), `chunk ${id} ${k} near triangles`).toBe(true);
        tris += a.count;
      }
    }
    expect(tris).toBeGreaterThan(100_000);
  }, 60_000);

  it('A/B flags change only the far ground: near ranges and every other batch stay identical', () => {
    let farOn = 0, farOff = 0, farNoBands = 0;
    for (const id of SAMPLE) {
      const on = buildChunk(state, id, true);
      const off = buildChunk(state, id, true, { farTerrainMerge: false });
      const noBands = buildChunk(state, id, true, { farStrataBands: false });
      for (const k of KEYS) {
        if (k === 'ground') {
          // plain tiles move from the core to lodNear: same triangles, new buffer position
          expect(sameTriangles(rangeTris(on, k), rangeTris(off, k)), `chunk ${id} ground near`).toBe(true);
          expect(sameOrdered(rangeTris(noBands, k), rangeTris(on, k)), `chunk ${id} ground near (bands off)`).toBe(true);
        } else {
          expect(sameOrdered(rangeTris(on, k), rangeTris(off, k)), `chunk ${id} ${k} near`).toBe(true);
          expect(sameOrdered(rangeTris(on, k, true), rangeTris(off, k, true)), `chunk ${id} ${k} far`).toBe(true);
        }
      }
      farOn += rangeTris(on, 'ground', true).count;
      farOff += rangeTris(off, 'ground', true).count;
      farNoBands += rangeTris(noBands, 'ground', true).count;
    }
    console.log(`sample far ground: ${farOff} -> ${farOn} (strata bands off: ${farNoBands})`);
    expect(farNoBands).toBeLessThan(farOff);
    expect(farOn).toBeLessThan(farNoBands);
    // measured on this sample (road-heavy downtown included): 0.79
    expect(farOn / farOff).toBeLessThan(0.85);
  }, 60_000);
});

describe('far terrain merge helpers', () => {
  const flatCol = (): number[] => [0.2, 0.3, 0.1];
  it('merges a uniform flat block into one rectangle and splits at height steps and holes', () => {
    expect(mergePlainTiles(4, 3, () => true, () => 1, flatCol, () => true)).toEqual([[0, 0, 4, 3, 1]]);
    // a hole at (1, 1) and a different height in column 3
    const rects = mergePlainTiles(4, 3, (i, j) => !(i === 1 && j === 1), (i) => (i === 3 ? 2 : 1), flatCol, () => false);
    const area = rects.reduce((s, [i0, j0, i1, j1]) => s + (i1 - i0) * (j1 - j0), 0);
    expect(area).toBe(11);
    for (const [i0, j0, i1, j1] of rects) {
      expect(i0 <= 1 && i1 > 1 && j0 <= 1 && j1 > 1).toBe(false);
      expect(i0 < 3 && i1 > 3).toBe(false);
    }
  });

  it('only merges while the interpolated vertex colours stay within tolerance', () => {
    // a linear colour ramp interpolates exactly: one rectangle
    expect(mergePlainTiles(5, 5, () => true, () => 0, (vi, vj) => [0.1 + vi * 0.02, 0.2 + vj * 0.01, 0.1], () => true)).toHaveLength(1);
    // a checker of vertex colours 0.05 apart never merges: every tile keeps its own quad and split
    const rects = mergePlainTiles(3, 2, () => true, () => 0, (vi, vj) => [(vi + vj) % 2 ? 0.25 : 0.2, 0.3, 0.1], (i) => i === 1);
    expect(rects).toHaveLength(6);
    for (const [i0, j0, i1, j1, dg] of rects) {
      expect([i1 - i0, j1 - j0]).toEqual([1, 1]);
      expect(dg).toBe(i0 === 1 ? 1 : 0);
    }
  });

  it('quadFoldOk accepts planar quads and rejects folded ones', () => {
    expect(quadFoldOk([[0, 0, 0], [0, 1, 1], [1, 1, 1], [1, 0, 0]])).toBe(true);
    expect(quadFoldOk([[0, 0, 0], [0, 1, 1], [1, 1.05, 1], [1, 0, 0]])).toBe(false);
  });
});
