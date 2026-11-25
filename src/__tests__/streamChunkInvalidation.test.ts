/**
 * PR #5 review, should-fix #1: scenic hill streams span several chunks and each chunk draws only its own part,
 * but an edit on a stream tile re-traces them inside whichever chunk build first notices it. Every chunk whose
 * stream geometry changed must be rebuilt, not just the edited chunk (and its 1-tile signature halo), or a
 * stranded fragment of the old stream stays on the hill until the next season change.
 *
 * This replays the renderer's incremental path on the showcase map: edit the source tile of a stream, rebuild
 * the chunks the renderer would rebuild (dirty-tile enqueue filtered by signature change, plus the drained
 * stream-dirty chunks), and check every chunk's stream geometry matches a full rebuild.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { rgb, type GeoBatch } from '../render3d/geoKit.ts';
import { collectChunksToEnqueueOnDirty, computeChunkSignature } from '../render3d/renderer3d.ts';
import { buildTerrainChunk, takeStreamDirtyChunks, terrainWaterFeatures } from '../render3d/terrain3d.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { ctxFor } from './helpers/render3dProbe.ts';

const STREAM_COLOURS = [rgb('#4f93b8'), rgb('#8cc3d9')];

/** Sorted, rounded positions of every stream-coloured vertex in a batch ('' when the chunk draws no stream). */
function streamFingerprint(batch: GeoBatch): string {
  const out: string[] = [];
  for (let i = 0; i < batch.col.length; i += 3) {
    const isStream = STREAM_COLOURS.some(
      (c) => Math.abs(batch.col[i] - c[0]) < 1e-5 && Math.abs(batch.col[i + 1] - c[1]) < 1e-5 && Math.abs(batch.col[i + 2] - c[2]) < 1e-5
    );
    if (isStream) out.push(`${batch.pos[i].toFixed(4)},${batch.pos[i + 1].toFixed(4)},${batch.pos[i + 2].toFixed(4)}`);
  }
  return out.sort().join(';');
}

describe('scenic streams re-traced by an edit invalidate every chunk they cross', () => {
  it('zoning a stream source rebuilds every chunk whose stream geometry changed (matches a full rebuild)', () => {
    const world = createShowcaseMetropolis();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const n = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const buildFp = (idx: number): string => {
      const ctx = ctxFor(world, mesh, idx % CHUNKS_PER_SIDE, Math.floor(idx / CHUNKS_PER_SIDE));
      buildTerrainChunk(ctx);
      return streamFingerprint(ctx.batches.solid);
    };

    // Initial full build, as the renderer does on load
    const shown: string[] = [];
    const sigs: number[] = [];
    for (let i = 0; i < n; i++) {
      shown.push(buildFp(i));
      sigs.push(computeChunkSignature(world.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE)));
    }
    takeStreamDirtyChunks();
    const streams = terrainWaterFeatures(world.tiles, mesh).streams;
    expect(streams.length).toBeGreaterThan(0);
    const sync = { lastDirtyVersion: world.renderDirtyVersion, lastFullDirtyVersion: world.renderFullDirtyVersion ?? 0, lastDirtyArrLen: world.dirtyTileCoords.length };

    // Zone the source tile of the first stream (the review's repro used showcase stream 1's source)
    const [sx, sy] = streams[0].src;
    world.tiles[sy][sx].zone = 'residential';
    world.markTileDirty(sx, sy);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    // Renderer: dirty-tile enqueue, then each queued chunk rebuilds only if its signature changed
    const { chunks } = collectChunksToEnqueueOnDirty(sync, world, sigs);
    const rebuiltBySig = new Set<number>();
    for (const idx of chunks) {
      const sig = computeChunkSignature(world.tiles, idx % CHUNKS_PER_SIDE, Math.floor(idx / CHUNKS_PER_SIDE));
      if (sig === sigs[idx]) continue;
      sigs[idx] = sig;
      shown[idx] = buildFp(idx);
      rebuiltBySig.add(idx);
    }
    expect(rebuiltBySig.size).toBeGreaterThan(0);
    // Next frame: drain the chunks whose stream share changed at the re-trace and force-rebuild them
    const beforeForce = shown.slice();
    const forced = takeStreamDirtyChunks();
    for (const idx of forced) shown[idx] = buildFp(idx);

    // Reference: a full rebuild of the edited map
    const full: string[] = [];
    for (let i = 0; i < n; i++) full.push(buildFp(i));
    takeStreamDirtyChunks();

    const name = (i: number): string => `${i % CHUNKS_PER_SIDE},${Math.floor(i / CHUNKS_PER_SIDE)}`;
    const staleWithoutFix: string[] = [];
    const stale: string[] = [];
    for (let i = 0; i < n; i++) {
      if (shown[i] !== full[i]) stale.push(name(i));
      if (beforeForce[i] !== full[i]) staleWithoutFix.push(name(i));
    }
    // The repro is meaningful: without the forced rebuild some chunk keeps a stale stream fragment
    expect(staleWithoutFix.length).toBeGreaterThan(0);
    for (const c of staleWithoutFix) expect(forced.map(name)).toContain(c);
    expect(stale).toEqual([]);
    // The forced set is a diff, not the whole map
    expect(forced.length).toBeLessThan(16);
  }, 120_000);
});
