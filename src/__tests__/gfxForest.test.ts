/**
 * Natural forests (graphics five-area pass, `__perfAB.gfxForest`). The old layout jittered each tree inside the middle
 * 76% of its tile, so an empty lane ran along every tile edge and forests read as planted rows. These tests pin what
 * replaced it: no repeat on the tile grid, a real spread of sizes and crown forms, soft forest edges, trees staying
 * clear of roads, and a triangle cost no higher than before.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK, hash01 } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import {
  type Plant,
  type PlantForm,
  buildVegetationChunk,
  planStandTile,
  standSpot,
} from '../render3d/vegetation3d.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

const setAB = (ab: PerfAB | undefined): void => {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = ab;
};
afterEach(() => setAB(undefined));

/** Strength of a pattern repeating on the tile grid: structure factor at whole-number wave vectors (random = ~1). */
function gridRepeat(points: ReadonlyArray<readonly [number, number]>): number {
  let worst = 0;
  for (let kx = -2; kx <= 2; kx++) {
    for (let ky = -2; ky <= 2; ky++) {
      if (kx === 0 && ky === 0) continue;
      let re = 0, im = 0;
      for (const [x, y] of points) {
        const a = 2 * Math.PI * (kx * x + ky * y);
        re += Math.cos(a);
        im += Math.sin(a);
      }
      worst = Math.max(worst, (re * re + im * im) / points.length);
    }
  }
  return worst;
}

describe('standSpot: no planted rows', () => {
  const sample = (spot: (tx: number, ty: number, i: number) => [number, number]): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let ty = 80; ty < 120; ty++) {
      for (let tx = 80; tx < 120; tx++) {
        const n = 3 + Math.floor(hash01(tx, ty, 1) * 3);
        for (let i = 0; i < n; i++) {
          const [u, v] = spot(tx, ty, i);
          out.push([tx + u, ty + v]);
        }
      }
    }
    return out;
  };

  it('does not repeat on the tile grid, unlike the old in-tile jitter (which is what the detector must catch)', () => {
    const old = sample((tx, ty, i) => [0.12 + hash01(tx, ty, 10 + i) * 0.76, 0.12 + hash01(tx, ty, 20 + i) * 0.76]);
    expect(gridRepeat(old)).toBeGreaterThan(200);
    expect(gridRepeat(sample(standSpot))).toBeLessThan(12);
  });

  it('stays inside the tile and is deterministic', () => {
    for (let i = 0; i < 24; i++) {
      const [u, v] = standSpot(31, 77, i);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(standSpot(31, 77, i)).toEqual([u, v]);
    }
  });
});

describe('planStandTile and the built chunks', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  /** Flat map: forest west of x = 96, open grass east of it, one road row (y = 40) through the forest. */
  beforeAll(() => {
    world = new WorldState('living_pantheon', 7);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        t.terrain = x < 96 ? 'forest' : 'grass';
        if (y === 40) t.structure = 'road';
      }
    }
    world.districts = [];
    world.markAllRenderDirty();
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  }, 60_000);

  const env = { surfH: (): number => 0, onStream: (): boolean => false };
  const plan = (tx: number, ty: number, count: number): Plant[] =>
    planStandTile(ctxFor(world, mesh, Math.floor(tx / CHUNK), Math.floor(ty / CHUNK)), env, tx, ty, { count, pineBias: 0.3, core: false, palm: false });

  it('gives a forest a wide spread of sizes and at least five crown forms', () => {
    const sizes: number[] = [];
    const forms = new Set<PlantForm>();
    for (let ty = 100; ty < 140; ty++) {
      for (let tx = 20; tx < 80; tx++) {
        for (const p of plan(tx, ty, 4)) {
          sizes.push(p.s);
          forms.add(p.form);
          expect(Math.floor(p.x)).toBe(tx); // trees never leave their tile
          expect(Math.floor(p.z)).toBe(ty);
        }
      }
    }
    const mean = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    const sd = Math.sqrt(sizes.reduce((a, b) => a + (b - mean) ** 2, 0) / sizes.length);
    expect(sd / mean).toBeGreaterThan(0.24); // the old layout: ~0.12
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(2.5);
    expect(forms.size).toBeGreaterThanOrEqual(5);
  });

  it('softens the forest edge with shrubs and young trees close to it, and only there', () => {
    let shrubs = 0, saplings = 0;
    for (let ty = 100; ty < 160; ty++) {
      for (const p of plan(96, ty, 0)) {
        expect(p.x - 96).toBeLessThan(0.55);
        if (p.form === 'bush') shrubs++;
        else {
          saplings++;
          expect(p.s).toBeLessThan(0.85);
        }
      }
      expect(plan(98, ty, 0)).toEqual([]); // two tiles out: plain meadow
    }
    expect(shrubs).toBeGreaterThan(20);
    expect(saplings).toBeGreaterThan(15);
  });

  it('keeps trunks back from a road, further back the bigger the tree', () => {
    for (let tx = 20; tx < 80; tx++) {
      for (const p of plan(tx, 41, 5)) if (p.form !== 'bush') expect(p.z - 41).toBeGreaterThanOrEqual(Math.min(0.3, 0.14 * 0.5));
      for (const p of plan(tx, 39, 5)) if (p.form !== 'bush') expect(40 - p.z).toBeGreaterThanOrEqual(Math.min(0.3, 0.14 * 0.5));
    }
  });

  const build = (cx: number, cy: number, ab: PerfAB | undefined): { near: GeoBatch; far: GeoBatch } => {
    setAB(ab);
    const ctx = ctxFor(world, mesh, cx, cy);
    ctx.batches.treeNear = new GeoBatch();
    ctx.batches.treeFar = new GeoBatch();
    buildVegetationChunk(ctx);
    return { near: ctx.batches.treeNear, far: ctx.batches.treeFar };
  };

  it('leaves the middle of the road tiles clear of canopy', () => {
    const { near, far } = build(2, 2, undefined); // x 32..48, y 32..48
    let onRoad = 0;
    for (const b of [near, far]) {
      for (let i = 0; i < b.pos.length; i += 3) if (b.pos[i + 2] > 40.2 && b.pos[i + 2] < 40.8) onRoad++;
    }
    expect(near.vertexCount).toBeGreaterThan(3000);
    expect(onRoad).toBe(0);
  });

  it('costs no more triangles than the old forest, near or far, and the far trees stay a fraction of the near', () => {
    let nearOn = 0, farOn = 0, nearOff = 0, farOff = 0;
    for (const [cx, cy] of [[1, 6], [3, 8], [5, 7], [2, 2]]) {
      const on = build(cx, cy, undefined), off = build(cx, cy, { gfxForest: false });
      nearOn += on.near.vertexCount / 3;
      farOn += on.far.vertexCount / 3;
      nearOff += off.near.vertexCount / 3;
      farOff += off.far.vertexCount / 3;
    }
    console.log(`gfxForest tree triangles (4 chunks): near ${nearOff} -> ${nearOn}, far ${farOff} -> ${farOn}`);
    expect(nearOn).toBeGreaterThan(0);
    expect(nearOn).toBeLessThanOrEqual(nearOff);
    expect(farOn).toBeLessThanOrEqual(farOff);
    expect(farOn / nearOn).toBeLessThan(0.3);
  });

  it('builds the same geometry twice', () => {
    const a = build(3, 8, undefined), b = build(3, 8, undefined);
    expect(Array.from(a.near.pos)).toEqual(Array.from(b.near.pos));
    expect(Array.from(a.near.col)).toEqual(Array.from(b.near.col));
  });
});
