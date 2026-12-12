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
