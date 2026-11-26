/**
 * PR #19 review F1 / F2 / F3: the tint height cache is invalidated per 16x16 block (with an influence halo) instead of
 * being flushed by every building anywhere; it never serves a height that differs from a fresh sampling; a mid-job
 * edit cannot leave stale heights under a stale key; and a world swap hides the old map's tint.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DataOverlays3D, TINT_RADIUS, TileHeightCache, buildTintGeometry, tintGeometryJob } from '../render3d/overlays3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { MAP_SIZE, Tile } from '../types.ts';

type Win = { x0: number; x1: number; y0: number; y1: number };

/** Hilly grid with a lake and a sand shore, so terracing, shore field and beach caps are all exercised. */
function world(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      const lake = Math.hypot(x - 60, y - 60) < 9 || Math.hypot(x - 190, y - 70) < 7;
      const e = lake ? 0 : Math.max(0, Math.round(2 + 2 * Math.sin(x * 0.2) * Math.cos(y * 0.15)));
      const near = !lake && (Math.hypot(x - 60, y - 60) < 12 || Math.hypot(x - 190, y - 70) < 10);
      row.push({
        x,
        y,
        elevation: near ? Math.min(1, e) : e,
        terrain: lake ? 'water' : near ? 'sand' : 'grass',
        structure: 'none',
        zone: 'none',
        level: 0,
        hp: 0,
        maxHp: 0,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

const same = (a: { positions: Float32Array }, b: { positions: Float32Array }) =>
  a.positions.length === b.positions.length && a.positions.every((v, i) => v === b.positions[i]);

const fresh = (tiles: Tile[][], mesh: TerrainMeshCache, win: Win) =>
  buildTintGeometry(tiles, mesh, 'landValue', win, new TileHeightCache());

/** One random edit of a kind the sim / player makes: building pad, road, zone, elevation, water, sand, lava. */
function randomEdit(tiles: Tile[][], r: () => number, around?: { x: number; y: number; spread: number }): void {
  const clamp = (v: number) => Math.max(0, Math.min(MAP_SIZE - 1, v));
  const x = clamp(around ? Math.round(around.x + (r() - 0.5) * around.spread) : Math.floor(r() * MAP_SIZE));
  const y = clamp(around ? Math.round(around.y + (r() - 0.5) * around.spread) : Math.floor(r() * MAP_SIZE));
  const t = tiles[y][x];
  switch (Math.floor(r() * 8)) {
    case 0: t.structure = t.structure === 'none' ? 'house' : 'none'; break;
    case 1: t.structure = t.structure === 'none' ? 'road' : 'none'; break;
    case 2: t.zone = t.zone === 'none' ? 'commercial' : 'none'; break;
    case 3: t.elevation = Math.max(0, Math.min(6, t.elevation + (r() < 0.5 ? -1 : 1))) as Tile['elevation']; break;
    case 4: t.terrain = t.terrain === 'water' ? 'grass' : 'water'; break;
    case 5: t.terrain = t.terrain === 'sand' ? 'grass' : 'sand'; break;
    case 6: t.structure = t.structure === 'none' ? 'farm' : 'none'; break;
    default: t.terrain = t.terrain === 'lava' ? 'grass' : 'lava'; break;
  }
}

describe('tint height cache: per-block invalidation (review F1)', () => {
  it('edits in one block keep cache hits in a distant block', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const near: Win = { x0: 40, x1: 75, y0: 40, y1: 75 }; // around the lake
    const far: Win = { x0: 150, x1: 185, y0: 150, y1: 185 };
    const cache = new TileHeightCache();
    buildTintGeometry(tiles, mesh, 'landValue', near, cache);
    buildTintGeometry(tiles, mesh, 'landValue', far, cache);

    const geo = mesh.geoVersion;
    // a house appears (pad), then a lake tile dries up: both bump geoVersion
    tiles[52][52].structure = 'house';
    mesh.rebuildIfNeeded(tiles, 2);
    tiles[60][60].terrain = 'grass';
    mesh.rebuildIfNeeded(tiles, 3);
    expect(mesh.geoVersion).toBeGreaterThan(geo);

    const m0 = cache.misses;
    const warmFar = buildTintGeometry(tiles, mesh, 'landValue', far, cache);
    expect(cache.misses).toBe(m0); // the far window is untouched
    expect(same(warmFar, fresh(tiles, mesh, far))).toBe(true);

    const warmNear = buildTintGeometry(tiles, mesh, 'landValue', near, cache);
    expect(cache.misses).toBeGreaterThan(m0); // the edited neighbourhood is recomputed...
    expect(same(warmNear, fresh(tiles, mesh, near))).toBe(true);
  });

  it('a building far from the window never costs a miss, whatever it does to geoVersion', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const win: Win = { x0: 96, x1: 130, y0: 104, y1: 138 };
    const cache = new TileHeightCache();
    buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    const geo = mesh.geoVersion;
    for (let k = 0; k < 20; k++) {
      tiles[200 + (k % 5)][20 + k].structure = k % 2 ? 'farm' : 'house';
      mesh.rebuildIfNeeded(tiles, 2 + k);
    }
    expect(mesh.geoVersion).toBeGreaterThan(geo);
    const m0 = cache.misses;
    const h0 = cache.hits;
    buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    expect(cache.misses).toBe(m0);
    expect(cache.hits - h0).toBeGreaterThan(1000);
  });

  it('high hit rate across simulated ticks with building edits', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const win: Win = { x0: 96, x1: 140, y0: 96, y1: 140 };
    const cache = new TileHeightCache();
    buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    const r = rng(7);
    let hits = 0;
    let misses = 0;
    let bumps = 0;
    for (let tick = 0; tick < 12; tick++) {
      // each tick a few buildings appear / vanish anywhere on the map, outside the window and its halo
      for (let k = 0; k < 4; k++) {
        const x = Math.floor(r() * MAP_SIZE);
        const y = Math.floor(r() * MAP_SIZE);
        if (x > 80 && x < 156 && y > 80 && y < 156) continue;
        tiles[y][x].structure = tiles[y][x].structure === 'none' ? 'house' : 'none';
      }
      const g = mesh.geoVersion;
      mesh.rebuildIfNeeded(tiles, 2 + tick);
      if (mesh.geoVersion !== g) bumps++;
      const h0 = cache.hits;
      const m0 = cache.misses;
      const out = buildTintGeometry(tiles, mesh, 'landValue', win, cache);
      hits += cache.hits - h0;
      misses += cache.misses - m0;
      if (tick % 4 === 3) expect(same(out, fresh(tiles, mesh, win))).toBe(true);
    }
    expect(bumps).toBeGreaterThan(6); // the old global stamp would have flushed the cache on all of these
    expect(hits / (hits + misses)).toBeGreaterThan(0.95);
  });

  it('fuzz: cached output equals fresh sampling across random edits, including mid-job edits', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const win: Win = { x0: 48, x1: 90, y0: 48, y1: 90 }; // the lake and its shore
    const cache = new TileHeightCache();
    const r = rng(1234);
    let version = 1;
    buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    for (let batch = 0; batch < 36; batch++) {
      const n = 1 + Math.floor(r() * 3);
      const midJob = batch % 2 === 1; // half the batches land while a build is running
      let pending: Generator<void, unknown, void> | null = null;
      if (midJob) {
        pending = tintGeometryJob(tiles, mesh, 'landValue', win, cache);
        for (let i = 0; i < 10; i++) pending.next();
      }
      const local = batch % 3 !== 0;
      for (let i = 0; i < n; i++) randomEdit(tiles, r, local ? { x: 69, y: 69, spread: 24 } : undefined);
      if (pending) {
        for (let i = 0; i < 15; i++) pending.next(); // the job continues on edited tiles before the mesh catches up
        if (batch % 4 === 1) for (let i = 0; i < n; i++) randomEdit(tiles, r, { x: 69, y: 69, spread: 24 });
        let d = pending.next();
        while (!d.done) d = pending.next();
      }
      mesh.rebuildIfNeeded(tiles, ++version);
      const cached = buildTintGeometry(tiles, mesh, 'landValue', win, cache);
      expect(same(cached, fresh(tiles, mesh, win))).toBe(true);
    }
  });

  it('a mid-job edit that is reverted before the next build leaves no stale heights (review F3)', () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const win: Win = { x0: 90, x1: 120, y0: 70, y1: 100 };
    let sx = -1;
    let sy = -1;
    for (let y = 80; y < 95 && sx < 0; y++) {
      for (let x = 100; x < 115; x++) {
        if (tiles[y][x].elevation !== tiles[y][x + 1].elevation) {
          sx = x;
          sy = y;
          break;
        }
      }
    }
    expect(sx).toBeGreaterThan(0);
    const cache = new TileHeightCache();
    const job = tintGeometryJob(tiles, mesh, 'landValue', win, cache);
    job.next(); // the flag snapshot is taken at the start of the job
    tiles[sy][sx].zone = 'commercial'; // edited mid-job: rows not yet visited see the edit
    let r = job.next();
    while (!r.done) r = job.next();
    tiles[sy][sx].zone = 'none'; // reverted afterwards
    mesh.rebuildIfNeeded(tiles, 2);
    const cached = buildTintGeometry(tiles, mesh, 'landValue', win, cache);
    expect(same(cached, fresh(tiles, mesh, win))).toBe(true);
  });
});

describe('tint overlay: world swap (review F2)', () => {
  it("a new tiles array fades out the old map's tint instead of showing it until the new build lands", () => {
    const tiles = world();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const ov = new DataOverlays3D(new THREE.Scene());
    ov.tintSliceMs = 0;
    const lv = ov.group.children.find((m) => m.name === 'overlay-landValue') as THREE.Mesh;
    const mat = lv.material as THREE.MeshBasicMaterial;
    const flags = { traffic: false, landValue: true, pollution: false };
    let t = 0;
    const run = (tl: Tile[][], frames: number) => {
      for (let i = 0; i < frames; i++) ov.update(tl, mesh, 1, flags, (t += 1 / 60), 1 / 60, 120, 120);
    };
    run(tiles, 2 * TINT_RADIUS + 40);
    expect(mat.opacity).toBe(1);
    const old = lv.geometry;
    const swapped = world(); // new game / load: a fresh array
    run(swapped, 12);
    expect(lv.geometry).toBe(old); // the new build is still running
    expect(mat.opacity).toBeLessThan(0.5); // ...and the old tint has faded out (it stayed at 1.0 for ~14 frames)
    run(swapped, 2 * TINT_RADIUS + 60);
    expect(lv.geometry).not.toBe(old);
    expect(mat.opacity).toBe(1);
    ov.dispose();
  });
});
