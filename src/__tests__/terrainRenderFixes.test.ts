// [review-fix] W2: alpine rock/snow, lava glow + basalt rim + shore trees, park dryness colours.
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { buildTerrainChunk, chunkHasLava, dryParkLawn, isNearLava } from '../render3d/terrain3d.ts';
import { buildVegetationChunk } from '../render3d/vegetation3d.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';

function makeCtx(world: WorldState, mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
  const batches: ChunkBatches = {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
  return { state: world, tiles: world.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches };
}

describe('park dryness lawn colour', () => {
  const lawn = rgb('#6e9f40');
  it('is the identity at step 0 and moves away from green as the step rises', () => {
    expect(dryParkLawn(lawn, 0, 0.5, 0.5)).toEqual(lawn);
    // yellowing = red rises relative to green; straw = blue-poor and brighter red than the lawn
    const d2 = dryParkLawn(lawn, 2, 0.5, 0.9);
    const d4 = dryParkLawn(lawn, 4, 0.5, 0.9);
    expect(d2[0] / d2[1]).toBeGreaterThan((lawn[0] / lawn[1]) * 1.25);
    expect(d4[0] / d4[1]).toBeGreaterThan(d2[0] / d2[1]);
    expect(d4[0]).toBeGreaterThan(lawn[0]);
  });
  it('bare dirt patches appear only at higher steps and are brown, not green', () => {
    const patchy = dryParkLawn(lawn, 4, 0.5, 0.0);
    const clean = dryParkLawn(lawn, 4, 0.5, 0.99);
    expect(patchy[1]).toBeLessThan(clean[1]);
    expect(dryParkLawn(lawn, 1, 0.5, 0.0)).toEqual(dryParkLawn(lawn, 1, 0.5, 0.99));
  });
});

describe('caldera lava lake', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  let lava: { x: number; y: number };
  beforeAll(() => {
    world = new WorldState('volcanic_caldera', 95432);
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    let found: { x: number; y: number } | null = null;
    for (let y = 0; y < MAP_SIZE && !found; y++) for (let x = 0; x < MAP_SIZE; x++) if (world.tiles[y][x].terrain === 'lava') { found = { x, y }; break; }
    lava = found!;
  }, 60000);

  it('draws lava into the emissive batch with a steady own-colour glow tag (3.0-4.0), none left in the ground batch', () => {
    expect(lava).toBeTruthy();
    const ctx = makeCtx(world, mesh, Math.floor(lava.x / CHUNK), Math.floor(lava.y / CHUNK));
    buildTerrainChunk(ctx);
    const em = ctx.batches.emissive.emis;
    let tagged = 0;
    for (let i = 0; i < em.length; i++) {
      if (em[i] >= 3 && em[i] < 4) tagged++;
    }
    expect(tagged).toBeGreaterThan(0);
    // hot interior is brighter than the cooled crust: the tag spans a range
    let lo = 9, hi = 0;
    for (let i = 0; i < em.length; i++) if (em[i] >= 3 && em[i] < 4) { lo = Math.min(lo, em[i]); hi = Math.max(hi, em[i]); }
    expect(hi).toBeGreaterThan(lo);
  });

  it('keeps tree geometry off lava shores (within 1 tile of lava no canopy or trunk vertex)', () => {
    const cx = Math.floor(lava.x / CHUNK), cy = Math.floor(lava.y / CHUNK);
    const ctx = makeCtx(world, mesh, cx, cy);
    expect(chunkHasLava(world.tiles, ctx.x0, ctx.y0, ctx.x1, ctx.y1, 2)).toBe(true);
    buildVegetationChunk(ctx);
    const pos = ctx.batches.solid.pos;
    let bad = 0;
    for (let i = 0; i < pos.length; i += 3) {
      if (isNearLava(world.tiles, Math.floor(pos[i]), Math.floor(pos[i + 2]), 1)) bad++;
    }
    expect(bad).toBe(0);
  });
});

describe('alpine high ground', () => {
  function chunkOf(terrain: 'mountain' | 'hill', elev: 2 | 3 | 4): { ground: GeoBatch; solid: GeoBatch } {
    const world = new WorldState('living_pantheon', 7);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = world.tiles[y][x];
        t.terrain = terrain;
        t.elevation = elev;
        t.structure = 'none';
        t.zone = 'none';
      }
    }
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 3, 3);
    buildTerrainChunk(ctx);
    buildVegetationChunk(ctx);
    return { ground: ctx.batches.ground, solid: ctx.batches.solid };
  }
  function brightest(g: GeoBatch): number {
    const c = g.col;
    let best = 0;
    for (let i = 0; i < c.length; i += 3) best = Math.max(best, Math.min(c[i], c[i + 1], c[i + 2]));
    return best;
  }
  it('caps elevation-4 mountains with snow (near-white ground), elevation-2 hills stay green', () => {
    const peak = chunkOf('mountain', 4);
    const hill = chunkOf('hill', 2);
    expect(brightest(peak.ground)).toBeGreaterThan(0.6);
    expect(brightest(hill.ground)).toBeLessThan(0.5);
  }, 60000);
  it('thins trees above the treeline', () => {
    const peak = chunkOf('mountain', 4);
    const mid = chunkOf('mountain', 3);
    const hill = chunkOf('hill', 2);
    expect(peak.solid.vertexCount).toBeLessThan(mid.solid.vertexCount);
    expect(mid.solid.vertexCount).toBeLessThan(hill.solid.vertexCount);
  }, 60000);
});

// Shoreline lips: the wall between a flat bank and the water on a straight shore (water west of x = SHORE).
describe('shoreline lips', () => {
  const cx = 3, cy = 3;
  const SHORE = cx * CHUNK + 5;
  const MID = cy * CHUNK + Math.floor(CHUNK / 2); // rows above are sand, rows below are grass
  let ctx: ChunkBuildContext;
  beforeAll(() => {
    const world = new WorldState('living_pantheon', 11);
    for (let y = (cy - 1) * CHUNK; y < (cy + 2) * CHUNK; y++) {
      for (let x = (cx - 1) * CHUNK; x < (cx + 2) * CHUNK; x++) {
        const wet = x < SHORE;
        Object.assign(world.tiles[y][x], {
          terrain: wet ? 'water' : y < MID ? 'sand' : 'grass',
          elevation: wet ? 0 : 1,
          structure: 'none',
          zone: 'none',
          elevatedDeck: undefined,
          isTunnel: false,
          tunnelTube: undefined,
        });
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    ctx = makeCtx(world, mesh, cx, cy);
    buildTerrainChunk(ctx);
  }, 60000);

  interface Vert { x: number; y: number; z: number; ny: number; col: number[] }
  const triangles = (g: GeoBatch): Vert[][] => {
    const out: Vert[][] = [];
    for (let i = 0; i + 2 < g.pos.length / 3; i += 3) {
      out.push([0, 1, 2].map((k) => {
        const v = (i + k) * 3;
        return { x: g.pos[v], y: g.pos[v + 1], z: g.pos[v + 2], ny: g.nor[v + 1], col: [g.col[v], g.col[v + 1], g.col[v + 2]] };
      }));
    }
    return out;
  };
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
  /** Triangles of the vertical face standing exactly on the shore line, strictly inside the given rows. */
  const onShore = (g: GeoBatch, z0: number, z1: number): Vert[][] =>
    triangles(g).filter((t) => t.every((v) => near(v.x, SHORE) && v.z >= z0 && v.z <= z1) && t.some((v) => v.y < -0.05));

  it('a sand bank is part of the beach: the ground colour and lighting, no separate tan wall', () => {
    const z0 = cy * CHUNK + 1, z1 = MID - 2;
    expect(onShore(ctx.batches.solid, z0, z1)).toHaveLength(0); // no flat-coloured wall strip
    const lips = onShore(ctx.batches.ground, z0, z1);
    expect(lips.length).toBeGreaterThanOrEqual((z1 - z0) * 2);
    // the flat ground's own colour at each shore vertex (up to the ground's +-2% facet jitter)
    const flat = triangles(ctx.batches.ground).filter((t) => t.every((v) => near(v.y, 0))).flat().filter((v) => near(v.x, SHORE));
    for (const v of lips.flat()) {
      expect(v.ny).toBe(1); // lit like the flat beach, not like a shaded wall
      const same = flat.filter((f) => near(f.z, v.z));
      expect(same.length).toBeGreaterThan(0);
      expect(Math.min(...same.map((f) => Math.max(...f.col.map((c, i) => Math.abs(c - v.col[i])))))).toBeLessThan(0.03);
    }
  });

  it('a grass bank lip closes onto the ground edge (no see-through slot behind it)', () => {
    const z0 = MID + 2, z1 = (cy + 1) * CHUNK - 1;
    // lip faces: bottom edge proud of the shore by 0.02, top edge at ground height
    const proud = triangles(ctx.batches.solid).filter(
      (t) => t.every((v) => v.z >= z0 && v.z <= z1) && t.some((v) => near(v.x, SHORE - 0.02) && v.y < -0.01)
    );
    expect(proud.length).toBeGreaterThan(0);
    for (const t of proud) for (const v of t) if (near(v.y, 0)) expect(v.x).toBeCloseTo(SHORE, 6);
    expect(proud.some((t) => t.some((v) => near(v.y, 0) && near(v.x, SHORE)))).toBe(true);
  });
});
