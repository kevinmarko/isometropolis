/**
 * The slow whole-map check from followUpsPr5.test.ts (wild trees stay out of the scenic stream bed), moved here with
 * its assertions unchanged so that file stays in the fast tier. It builds the vegetation of every showcase chunk four
 * times (near, far, and both again for determinism) and tests each of ~17.6M tree vertices per pass against the
 * stream bed. With the grid probe below that takes ~12 s locally (it was ~31 s scanning every stream point per
 * vertex), almost all of it the vegetation builds themselves, and ~2.2x that on CI: still over the fast tier's 15 s.
 * So this file is listed in HEAVY_TESTS (vitest.config.ts), passes its own timeout
 * (support/timeouts.ts) and yields to the event loop once per chunk row (support/eventLoop.ts) so vitest's 60 s
 * worker RPC timeout cannot fire mid-test.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { terrainWaterFeatures } from '../render3d/terrain3d.ts';
import { buildVegetationChunk } from '../render3d/vegetation3d.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { ctxFor } from './helpers/render3dProbe.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

/**
 * Fast form of the stream test `pts.some((p) => |p.x - x| < r && |p.z - z| < r)`, with identical results.
 *
 * Scanning every stream point for each of ~17.6M tree vertices per pass was most of this test's run time. Instead,
 * each stream point marks its own cell and the 8 around it in a flat grid of `cell`-wide cells over the points'
 * bounding box (padded by one cell). With `cell > r`, a point within r of a vertex lies in the vertex's cell or a
 * neighbour, so a vertex outside the box or in an unmarked cell provably has no point within r and is skipped. Every
 * other vertex runs the original comparison over all points, so the answer is exact, not approximate.
 */
function streamProbe(pts: readonly (readonly number[])[], r: number): (x: number, z: number) => boolean {
  const cell = r * 1.5;
  const exact = (x: number, z: number): boolean => pts.some((p) => Math.abs(p[0] - x) < r && Math.abs(p[2] - z) < r);
  if (pts.length === 0) return () => false;
  const x0 = Math.min(...pts.map((p) => p[0])) - cell, z0 = Math.min(...pts.map((p) => p[2])) - cell;
  const w = Math.ceil((Math.max(...pts.map((p) => p[0])) + cell - x0) / cell) + 1;
  const h = Math.ceil((Math.max(...pts.map((p) => p[2])) + cell - z0) / cell) + 1;
  const mask = new Uint8Array(w * h);
  for (const p of pts) {
    const i = Math.floor((p[0] - x0) / cell), j = Math.floor((p[2] - z0) / cell);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) mask[(i + di) * h + (j + dj)] = 1;
  }
  return (x, z) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= w || j >= h || mask[i * h + j] === 0) return false;
    return exact(x, z);
  };
}

describe('wild trees avoid scenic streams', () => {
  it('no tree geometry (near or far LOD) touches a stream on the showcase map; placement is deterministic', async () => {
    const world = createShowcaseMetropolis();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const streams = terrainWaterFeatures(world.tiles, mesh).streams;
    expect(streams.length).toBeGreaterThan(0);
    const pts = streams.flatMap((s) => s.pts);
    const nearStream = streamProbe(pts, 0.03);
    // tile (x, y) as one number instead of an "x,y" string per vertex; tile coordinates are small integers
    const tileKey = (x: number, y: number): number => (x + 4096) * 8192 + (y + 4096);
    const tileKeys = new Set(streams.flatMap((s) => s.tiles.map(([x, y]) => tileKey(x, y))));
    let treeVerts = 0, onStream = 0, onTile = 0;
    const run = async (lod: boolean): Promise<string> => {
      const sig: string[] = [];
      for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
        await yieldToEventLoop(); // one event-loop turn per chunk row: see support/eventLoop.ts
        for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
          const ctx = ctxFor(world, mesh, cx, cy);
          if (lod) { ctx.batches.treeNear = new GeoBatch(); ctx.batches.treeFar = new GeoBatch(); }
          buildVegetationChunk(ctx);
          const bs = lod ? [ctx.batches.treeNear!, ctx.batches.treeFar!] : [ctx.batches.solid];
          for (const b of bs) {
            sig.push(String(b.pos.length));
            for (let i = 0; i < b.pos.length; i += 3) {
              const x = b.pos[i], z = b.pos[i + 2];
              treeVerts++;
              if (nearStream(x, z)) onStream++;
              if (tileKeys.has(tileKey(Math.floor(x), Math.floor(z)))) onTile++;
            }
          }
        }
      }
      return sig.join(',');
    };
    const near = await run(false), far = await run(true);
    expect(treeVerts).toBeGreaterThan(0);
    expect(onStream).toBe(0);
    // canopies of trees in neighbouring tiles may overhang a path tile a little; its interior stays clear
    expect(onTile).toBeLessThan(treeVerts * 0.01);
    expect(await run(false)).toBe(near);
    expect(await run(true)).toBe(far);
  }, SHOWCASE_SIM_TIMEOUT_MS);
});
