/**
 * PR #5 art-director follow-ups: tunnel road tone = highway deck tone, and wild trees stay out of the scenic
 * stream bed (near and far LOD). Plaza lamp lens gating is covered by the unlit-lot cases in civicWaterfront.test.ts
 * and the lamp case below.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { Frame, groundPlaza } from '../render3d/buildings/kit.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { HIGHWAY_DECK_ASPHALT } from '../render3d/roads/elevated.ts';
import { terrainWaterFeatures } from '../render3d/terrain3d.ts';
import { buildVegetationChunk } from '../render3d/vegetation3d.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { ctxFor } from './helpers/render3dProbe.ts';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import tunnelSrc from '../render3d/roads/tunnelsRail.ts?raw';

describe('tunnel road tone', () => {
  it('tunnelsRail uses the highway deck asphalt constant, with no hand-picked asphalt literal', () => {
    const src = tunnelSrc as string;
    expect(src).toContain('HIGHWAY_DECK_ASPHALT');
    expect(src).not.toMatch(/asphalt:\s*rgb\(/);
    expect(HIGHWAY_DECK_ASPHALT).toEqual(rgb('#55524e'));
  });
});

describe('plaza lamps', () => {
  it('lit plaza lamps glow with the V1 lantern head; unlit plaza lamps emit nothing', () => {
    const emissiveVerts = (lit: boolean): number => {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, 0, 0, 0, 0);
      groundPlaza(f, -0.3, -0.3, 0.3, 0.3, 0, { lamps: true, lit });
      return b.e.pos.length;
    };
    expect(emissiveVerts(true)).toBeGreaterThan(0);
    expect(emissiveVerts(false)).toBe(0);
  });
});

describe('wild trees avoid scenic streams', () => {
  it('no tree geometry (near or far LOD) touches a stream on the showcase map; placement is deterministic', () => {
    const world = createShowcaseMetropolis();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const streams = terrainWaterFeatures(world.tiles, mesh).streams;
    expect(streams.length).toBeGreaterThan(0);
    const pts = streams.flatMap((s) => s.pts);
    // The map has ~17.6 M tree vertices, so the per-vertex checks use numeric cell keys instead of building strings.
    // A point within NEAR on both axes always sits in the vertex's cell or one of its 8 neighbours, so the dilated
    // cell set only pre-filters; the exact |dx| < NEAR && |dz| < NEAR test still decides. Same counts, ~14x faster.
    const NEAR = 0.03;
    const OFF = 1 << 20;
    const cellKey = (gx: number, gz: number): number => (gx + OFF) * 2 * OFF + (gz + OFF);
    const nearStreamCells = new Set<number>();
    for (const p of pts) {
      const gx = Math.floor(p[0] / NEAR), gz = Math.floor(p[2] / NEAR);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nearStreamCells.add(cellKey(gx + dx, gz + dz));
    }
    const tileKeys = new Set(streams.flatMap((s) => s.tiles.map(([x, y]) => cellKey(x, y))));
    let treeVerts = 0, onStream = 0, onTile = 0;
    // `scan` = false for the determinism re-runs: they only compare the vertex-count signature.
    const run = (lod: boolean, scan = true): string => {
      const sig: string[] = [];
      for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
        for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
          const ctx = ctxFor(world, mesh, cx, cy);
          if (lod) { ctx.batches.treeNear = new GeoBatch(); ctx.batches.treeFar = new GeoBatch(); }
          buildVegetationChunk(ctx);
          const bs = lod ? [ctx.batches.treeNear!, ctx.batches.treeFar!] : [ctx.batches.solid];
          for (const b of bs) {
            sig.push(String(b.pos.length));
            if (!scan) continue;
            for (let i = 0; i < b.pos.length; i += 3) {
              const x = b.pos[i], z = b.pos[i + 2];
              treeVerts++;
              if (
                nearStreamCells.has(cellKey(Math.floor(x / NEAR), Math.floor(z / NEAR))) &&
                pts.some((p) => Math.abs(p[0] - x) < NEAR && Math.abs(p[2] - z) < NEAR)
              ) {
                onStream++;
              }
              if (tileKeys.has(cellKey(Math.floor(x), Math.floor(z)))) onTile++;
            }
          }
        }
      }
      return sig.join(',');
    };
    const near = run(false), far = run(true);
    expect(treeVerts).toBeGreaterThan(0);
    expect(onStream).toBe(0);
    // canopies of trees in neighbouring tiles may overhang a path tile a little; its interior stays clear
    expect(onTile).toBeLessThan(treeVerts * 0.01);
    expect(run(false, false)).toBe(near);
    expect(run(true, false)).toBe(far);
  }, WHOLE_MAP_BUILD_TIMEOUT_MS);
});
