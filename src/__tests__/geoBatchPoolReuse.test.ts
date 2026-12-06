/**
 * Chunk-build buffer pooling (perf-profile lead "growF64", 2026-12): the renderer hands every chunk batch's slabs
 * back to a module-level pool (`releaseBatches`) once the meshes exist, and the next batch re-uses them without
 * zero-filling. Re-used slabs hold stale data from earlier, larger chunks, so any code path that read past what it
 * wrote (or a `toGeometry` that aliased a slab instead of copying) would show up as a different vertex array.
 *
 * This builds a mix of real chunks in a fixed order (a big one, a tiny one, a big one again, ...) twice: once
 * never releasing (every slab is fresh, the pre-pool behaviour) and once releasing after every chunk with the pool
 * first filled with poisoned slabs. Every attribute array of every geometry must match bit for bit, and the
 * geometries built from released batches must stay intact after later chunks have re-used the same slabs.
 */
import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { BUILDERS, makeBatches, releaseBatches } from '../render3d/renderer3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';

const KEYS = ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'treeNear', 'treeFar'] as const;

type Snap = Map<string, Float32Array>;

/** Bitwise compare (NaN-safe, distinguishes -0): 0 when identical. */
function bitDiff(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return -1;
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return i + 1;
  return 0;
}

describe('GeoBatch slab pool', () => {
  it('a batch built on poisoned recycled slabs equals one built on fresh slabs', () => {
    const poison = (verts: number): void => {
      const g = new GeoBatch('poison').enableLod();
      for (let i = 0; i < verts; i++) {
        g.pushVertex(1e9, -1e9, NaN, 7, 7, 7, 9, 9, 9, 5);
        g.lodNear!.pushVertex(1e9, 1e9, 1e9, 7, 7, 7, 9, 9, 9, 5);
      }
      g.release();
    };
    const build = (release: boolean): Float64Array[] => {
      const g = new GeoBatch('solid').enableLod();
      for (let i = 0; i < 300; i++) g.tri([i, 0, 0], [i, 1, 0], [i, 0, 1], [0.1, 0.2, 0.3]);
      g.box(5, 0, 5, 2, 3, 2, [0.5, 0.4, 0.3]);
      const out = [g.pos, g.nor, g.col, g.emis].map((a) => Float64Array.from(a));
      if (release) g.release();
      return out;
    };
    const fresh = build(false);
    for (const n of [50, 5000, 70, 1000]) poison(n);
    const pooled = build(true);
    poison(20000);
    const again = build(true);
    for (let i = 0; i < 4; i++) {
      expect(Array.from(pooled[i])).toEqual(Array.from(fresh[i]));
      expect(Array.from(again[i])).toEqual(Array.from(fresh[i]));
    }
  });

  it('released toGeometry output is not aliased by recycled slabs', () => {
    const a = new GeoBatch('solid');
    a.tri([0, 0, 0], [1, 0, 0], [0, 0, 1], [0.2, 0.4, 0.6]);
    const ga = a.toGeometry()!;
    const before = Array.from(ga.attributes.position.array as Float32Array);
    a.release();
    const b = new GeoBatch('solid');
    for (let i = 0; i < 200; i++) b.tri([9, 9, 9], [9 + i, 9, 9], [9, 9, 9 + i], [1, 1, 1]);
    expect(b.vertexCount).toBe(600);
    expect(Array.from(ga.attributes.position.array as Float32Array)).toEqual(before);
  });

  it('whole chunks: fresh slabs vs recycled slabs (big chunk, then tiny, then big) are bit-identical', () => {
    const state = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    // dense centre (largest), a map corner (tiny: mostly terrain), the centre again, then two mid-map chunks
    const mid = Math.floor(CHUNKS_PER_SIDE / 2);
    const order: Array<[number, number]> = [
      [mid, mid], [0, 0], [mid, mid - 1], [CHUNKS_PER_SIDE - 1, CHUNKS_PER_SIDE - 1], [mid - 1, mid], [mid, mid],
    ];

    const buildOne = (cx: number, cy: number, release: boolean, keep: Snap[], live: Array<() => Snap>): void => {
      const batches = makeBatches();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx: any = {
        state, tiles: state.tiles, mesh, season: 'Summer', batches,
        x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK,
      };
      for (const run of BUILDERS) run(ctx);
      const geos = new Map<string, import('three').BufferGeometry>();
      for (const k of KEYS) {
        const b = (batches as unknown as Record<string, GeoBatch | undefined>)[k];
        if (!b || b.totalVertexCount === 0) continue;
        const win = k === 'emissive' || k === 'glass';
        const g = b.toGeometry(win, win);
        if (g) geos.set(k, g);
      }
      const snap = (): Snap => {
        const m: Snap = new Map();
        for (const [k, g] of geos) for (const name of Object.keys(g.attributes).sort()) m.set(`${k}.${name}`, (g.attributes[name].array as Float32Array).slice());
        return m;
      };
      keep.push(snap());
      live.push(snap);
      if (release) releaseBatches(batches);
    };

    const fresh: Snap[] = [];
    const freshLive: Array<() => Snap> = [];
    for (const [cx, cy] of order) buildOne(cx, cy, false, fresh, freshLive);
    expect(fresh[0].size).toBeGreaterThan(4);
    const centreVerts = fresh[0].get('ground.position')!.length;
    const cornerVerts = fresh[1].get('ground.position')!.length;
    expect(centreVerts).toBeGreaterThan(0);
    expect(cornerVerts).toBeGreaterThan(0);

    // fill the pool with garbage of several sizes, then build with release after every chunk
    for (const n of [200, 40000, 3000, 300000]) {
      const g = new GeoBatch('ground').enableLod();
      for (let i = 0; i < n; i++) g.pushVertex(-3e8, 3e8, NaN, 4, 4, 4, 8, 8, 8, 6);
      g.release();
    }
    const pooled: Snap[] = [];
    const pooledLive: Array<() => Snap> = [];
    for (let round = 0; round < 2; round++) {
      pooled.length = 0;
      pooledLive.length = 0;
      for (const [cx, cy] of order) buildOne(cx, cy, true, pooled, pooledLive);
      for (let i = 0; i < order.length; i++) {
        expect([...pooled[i].keys()]).toEqual([...fresh[i].keys()]);
        for (const [name, arr] of fresh[i]) {
          const p = pooled[i].get(name)!;
          expect(p.length, `${name} chunk ${i} length`).toBe(arr.length);
          expect(bitDiff(p, arr), `${name} chunk ${i} (round ${round})`).toBe(0);
        }
      }
      // geometries from released batches are unchanged after every later chunk re-used the slabs
      for (let i = 0; i < order.length; i++) {
        const now = pooledLive[i]();
        for (const [name, arr] of pooled[i]) expect(bitDiff(now.get(name)!, arr), `live ${name} chunk ${i}`).toBe(0);
      }
    }
  }, 120_000);
});
