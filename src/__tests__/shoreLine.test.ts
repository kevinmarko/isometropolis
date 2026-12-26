/**
 * The drawn shoreline (render3d/water/shoreLine.ts): on a coast that steps one tile at a time, the inner corner of
 * every step used to be solid shore foam, a row of cream-white teeth. Ground now covers those corners and the shallow
 * depth is measured from the new line. Quays, narrow rivers and straight coasts must not change.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK, WATER_Y } from '../render3d/coords3d.ts';
import { shoreSdfAt, terrainSurfaceHeightAt, waterDepthAt } from '../render3d/terrainField.ts';
import { SHORE_JOINT_DROP, buildTerrainChunk } from '../render3d/terrain3d.ts';
import { computeChunkSignature } from '../render3d/core/chunkSignatures.ts';
import { CHAMFER_MAX, CHAMFER_REACH, collectShoreChamfers, shoreTrimmer } from '../render3d/water/shoreLine.ts';
import { buildWaterChunk } from '../render3d/water3d.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

describe('shoreline corners', () => {
  let world: WorldState;
  beforeAll(() => {
    world = new WorldState();
  });

  /** Fills the map: land where `land(x, y)`, water elsewhere. */
  function shape(land: (x: number, y: number) => boolean): TerrainMeshCache {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = world.tiles[y][x];
        resetTile(t);
        if (!land(x, y)) {
          t.terrain = 'water';
          t.elevation = 0;
        }
      }
    }
    return remesh();
  }
  function remesh(): TerrainMeshCache {
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    return mesh;
  }
  const window = (mesh: TerrainMeshCache) => collectShoreChamfers(world.tiles, mesh, 32, 32, 48, 48);

  /** Ground triangles over water tiles: [centre x, centre z, signed up area]. */
  function groundOverWater(mesh: TerrainMeshCache): [number, number, number][] {
    const ctx = ctxFor(world, mesh, 2, 2);
    buildTerrainChunk(ctx);
    const p = ctx.batches.ground.pos;
    const out: [number, number, number][] = [];
    for (let i = 0; i < p.length; i += 9) {
      if (p[i + 1] !== 0 || p[i + 4] !== 0 || p[i + 7] !== 0) continue;
      const x = (p[i] + p[i + 3] + p[i + 6]) / 3, z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
      if (world.tiles[Math.floor(z)][Math.floor(x)].terrain !== 'water') continue;
      out.push([x, z, ((p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2])) / 2]);
    }
    return out;
  }

  it('covers the inner corner of every step of a diagonal coast with ground at the waterline, facing up', () => {
    const mesh = shape((x, y) => x > y);
    const cs = window(mesh);
    expect(cs.length).toBe(CHUNK); // one per step, chunk corners included
    const tris = groundOverWater(mesh);
    expect(tris.length).toBeGreaterThanOrEqual(cs.length);
    for (const [x, z, up] of tris) {
      expect(up).toBeCloseTo(0.5, 6);
      expect(terrainSurfaceHeightAt(mesh, world.tiles, x, z)).toBe(0); // the drawn ground is what the sampler says
    }
    expect(0).toBeGreaterThan(WATER_Y);
  });

  it('closes the joint with the land from below, so no foam shows through it as a hairline', () => {
    const mesh = shape((x, y) => x > y);
    const ctx = ctxFor(world, mesh, 2, 2);
    buildTerrainChunk(ctx);
    const p = ctx.batches.ground.pos;
    let area = 0;
    for (let i = 0; i < p.length; i += 9) {
      if ([1, 4, 7].some((k) => Math.abs(p[i + k] + SHORE_JOINT_DROP) > 1e-9)) continue;
      const up = ((p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2])) / 2;
      expect(up).toBeGreaterThan(0); // seen from above
      area += up;
    }
    // two one-tile edges per step, each a strip that tapers on the water side at its pointed end
    expect(area).toBeCloseTo(window(mesh).length * 2 * 0.051, 6);
  });

  it('draws no rock wall on the covered step edges (it showed as a pale hairline across the grass)', () => {
    const mesh = shape((x, y) => x > y);
    const ctx = ctxFor(world, mesh, 2, 2);
    buildTerrainChunk(ctx);
    const p = ctx.batches.solid.pos;
    const onEdge = (i: number): boolean => {
      for (const o of [0, 2]) {
        const v = p[i + o];
        // every vertex within a lip's width of one grid line, spanning most of a tile along the other axis
        const q = 2 - o;
        if (Math.abs(v - Math.round(v)) < 0.03 && Math.abs(p[i + 3 + o] - v) < 0.03 && Math.abs(p[i + 6 + o] - v) < 0.03 &&
          Math.max(p[i + q], p[i + 3 + q], p[i + 6 + q]) - Math.min(p[i + q], p[i + 3 + q], p[i + 6 + q]) > 0.9) return true;
      }
      return false;
    };
    let walls = 0;
    for (let i = 0; i < p.length; i += 9) if (onEdge(i)) walls++;
    expect(walls).toBe(0);
  });

  it('leaves no foam-bright water (depth near 0) more than a sliver outside the drawn ground', () => {
    const mesh = shape((x, y) => x > y);
    const trim = shoreTrimmer(world.tiles, mesh, 32, 32, 48, 48);
    let onLine = 0;
    for (let t = 36; t < 44; t++) {
      const f = trim(t, t);
      for (let i = 0; i <= 8; i++) {
        for (let j = 0; j <= 8; j++) {
          const x = t + i / 8, z = t + j / 8;
          const off = (z - x) / Math.SQRT2; // distance to seaward of the line through the outer corners
          const sdf = shoreSdfAt(world.tiles, mesh, x, z);
          const dep = Math.max(0, sdf) - f(x, z, sdf);
          if (off <= 0) expect(dep).toBeCloseTo(0, 5);
          else expect(Math.abs(dep - off)).toBeLessThan(0.12);
          if (off === 0) onLine++;
        }
      }
    }
    expect(onLine).toBeGreaterThan(0);
  });

  it('spans a two-tile and a three-tile step with one chord', () => {
    for (const run of [2, 3]) {
      const cs = window(shape((x, y) => y < 40 - Math.floor((x - 40) / run)));
      expect(cs.some((c) => Math.max(c.la, c.lb) === run && Math.min(c.la, c.lb) === 1)).toBe(true);
    }
  });

  it('does not change a straight coast', () => {
    const mesh = shape((x) => x >= 40);
    expect(window(mesh)).toEqual([]);
    const trim = shoreTrimmer(world.tiles, mesh, 32, 32, 48, 48);
    for (let i = 0; i <= 12; i++) {
      const x = 37 + i / 4;
      const sdf = shoreSdfAt(world.tiles, mesh, x, 40.25);
      expect(trim(Math.min(39, Math.floor(x)), 40)(x, 40.25, sdf)).toBeCloseTo(0, 5);
    }
    const ctx = ctxFor(world, mesh, 2, 2);
    buildWaterChunk(ctx);
    const { pos, emis } = ctx.batches.water;
    for (let v = 0; v < emis.length; v++) {
      expect(emis[v]).toBeCloseTo(waterDepthAt(world.tiles, mesh, pos[v * 3], pos[v * 3 + 2]), 1);
    }
  });

  it('never closes a one-tile diagonal river', () => {
    // water where x - y is 0 or 1: a staircase channel one tile wide, connected edge to edge
    expect(window(shape((x, y) => x - y < 0 || x - y > 1))).toEqual([]);
  });

  it('keeps the square edge beside anything built on the shore or on the water', () => {
    shape((x, y) => x > y);
    world.tiles[40][41].structure = 'quay'; // the land beside water tile (40, 40)
    world.tiles[36][36].structure = 'arcade_pier';
    const cs = window(remesh());
    expect(cs.some((c) => c.tx === 40 && c.ty === 40)).toBe(false);
    expect(cs.some((c) => c.tx === 36 && c.ty === 36)).toBe(false);
    expect(cs.some((c) => c.tx === 44 && c.ty === 44)).toBe(true);
  });

  it('gives neighbouring water tiles the same depth along their shared edge', () => {
    const mesh = shape((x, y) => x > y + 3 * Math.sin(y * 0.7));
    const trim = shoreTrimmer(world.tiles, mesh, 32, 32, 48, 48);
    for (let y = 33; y < 47; y++) {
      for (let x = 33; x < 47; x++) {
        for (let k = 0; k <= 4; k++) {
          const sdf = shoreSdfAt(world.tiles, mesh, x, y + k / 4);
          if (sdf <= 0) continue;
          expect(trim(x - 1, y)(x, y + k / 4, sdf)).toBeCloseTo(trim(x, y)(x, y + k / 4, sdf), 9);
        }
      }
    }
  });

  it('keeps two-tile and three-tile diagonal shore steps continuous across 16-tile chunk borders', () => {
    const mesh2 = shape((x, y) => y < 40 - Math.floor((x - 15) / 2));
    const cs2 = collectShoreChamfers(world.tiles, mesh2, 0, 32, 16, 48);
    expect(cs2).toContainEqual({ vx: 15, vy: 40, tx: 15, ty: 40, ax: 1, la: 2, by: 1, lb: 1 });

    const mesh3 = shape((x, y) => y < 40 - Math.floor((x - 30) / 3));
    const cs3 = collectShoreChamfers(world.tiles, mesh3, 16, 32, 32, 48);
    expect(cs3).toContainEqual({ vx: 30, vy: 40, tx: 30, ty: 40, ax: 1, la: 3, by: 1, lb: 1 });
  });

  it('covers shared wall edges in the adjacent chunk without duplicating cross-border chamfer ground triangles', () => {
    const mesh = shape((x, y) => y < 40 - Math.floor((x - 30) / 3));
    const leftCtx = ctxFor(world, mesh, 1, 2);
    const rightCtx = ctxFor(world, mesh, 2, 2);
    buildTerrainChunk(leftCtx);
    buildTerrainChunk(rightCtx);

    const chamferTrisInSpan = (p: ArrayLike<number>): { count: number; area: number } => {
      let count = 0;
      let area = 0;
      for (let i = 0; i < p.length; i += 9) {
        if (p[i + 1] !== 0 || p[i + 4] !== 0 || p[i + 7] !== 0) continue;
        const cx = (p[i] + p[i + 3] + p[i + 6]) / 3;
        const cz = (p[i + 2] + p[i + 5] + p[i + 8]) / 3;
        if (cx <= 30 || cx >= 33 || cz <= 40 || cz >= 41) continue;
        const up = ((p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2])) / 2;
        expect(up).toBeCloseTo(0.5, 6);
        count++;
        area += up;
      }
      return { count, area };
    };

    const left = chamferTrisInSpan(leftCtx.batches.ground.pos);
    const right = chamferTrisInSpan(rightCtx.batches.ground.pos);
    expect(left.count).toBe(3);
    expect(left.area).toBeCloseTo(1.5, 6);
    expect(right.count).toBe(0);

    // Chunk (2, 2) must suppress the rock wall along z = 40, x = 32..33 covered by chamfer (30, 40) at x0 - 2.
    const rp = rightCtx.batches.solid.pos;
    let coveredRockWalls = 0;
    for (let i = 0; i < rp.length; i += 9) {
      if (Math.abs(rp[i + 2] - 40) >= 0.03 || Math.abs(rp[i + 5] - 40) >= 0.03 || Math.abs(rp[i + 8] - 40) >= 0.03) continue;
      const minX = Math.min(rp[i], rp[i + 3], rp[i + 6]);
      const maxX = Math.max(rp[i], rp[i + 3], rp[i + 6]);
      const cx = (rp[i] + rp[i + 3] + rp[i + 6]) / 3;
      if (maxX - minX > 0.9 && cx > 32 && cx < 33) coveredRockWalls++;
    }
    expect(coveredRockWalls).toBe(0);
  });

  it('invalidates the neighboring chunk signature when structure, zone, or elevatedDeck changes within CHAMFER_MAX across a border', () => {
    shape((x, y) => y < 40 - Math.floor((x - 30) / 3));
    const tx = 32 - CHAMFER_MAX;
    const t = world.tiles[41][tx];
    const baseSig = computeChunkSignature(world.tiles, 2, 2);

    try {
      t.structure = 'arcade_pier';
      expect(computeChunkSignature(world.tiles, 2, 2)).not.toBe(baseSig);
      t.structure = 'none';

      t.zone = 'commercial';
      expect(computeChunkSignature(world.tiles, 2, 2)).not.toBe(baseSig);
      t.zone = 'none';

      t.elevatedDeck = { kind: 'highway' };
      expect(computeChunkSignature(world.tiles, 2, 2)).not.toBe(baseSig);
    } finally {
      t.structure = 'none';
      t.zone = 'none';
      delete t.elevatedDeck;
    }
  });

  it('invalidates the neighbouring chunk signature when the LAND beside a shore step is built on, up to CHAMFER_REACH tiles out', () => {
    // A cut that crosses a chunk border is decided by the tile of land beside its corner, which can lie CHAMFER_MAX + 2
    // tiles from the border it shades across. Ground that stops being natural (a zone, a road, a pier) removes the cut.
    shape((x, y) => y < 40 - Math.floor((x - 30) / 3));
    const baseSig = computeChunkSignature(world.tiles, 2, 2);
    for (let out = 1; out <= CHAMFER_REACH; out++) {
      const x = 32 - out;
      const t = world.tiles[40 - Math.floor((x - 30) / 3) - 1][x]; // the last row of land before the water
      try {
        t.zone = 'commercial';
        expect(computeChunkSignature(world.tiles, 2, 2), `zone ${out} tiles out`).not.toBe(baseSig);
        t.zone = 'none';
        t.structure = 'road';
        expect(computeChunkSignature(world.tiles, 2, 2), `road ${out} tiles out`).not.toBe(baseSig);
      } finally {
        t.zone = 'none';
        t.structure = 'none';
      }
    }
    expect(computeChunkSignature(world.tiles, 2, 2)).toBe(baseSig);
  });

  it('does not rebuild a chunk for land edits beyond the reach of any cut, nor for inland edits', () => {
    shape((x, y) => y < 40 - Math.floor((x - 30) / 3));
    const baseSig = computeChunkSignature(world.tiles, 2, 2);
    const t = world.tiles[40 - Math.floor((32 - CHAMFER_REACH - 4 - 30) / 3) - 1][32 - CHAMFER_REACH - 4];
    try {
      t.zone = 'commercial';
      expect(computeChunkSignature(world.tiles, 2, 2)).toBe(baseSig);
      t.zone = 'none';
      const inland = world.tiles[30][30]; // well away from the water, but inside the border ring
      inland.structure = 'road';
      expect(computeChunkSignature(world.tiles, 2, 2)).toBe(baseSig);
      inland.structure = 'none';
    } finally {
      t.zone = 'none';
    }
  });
});
