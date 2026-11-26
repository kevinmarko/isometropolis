/**
 * Chunk signature covers what a chunk's lots read beyond the 1-tile halo (PR #24 review, finding 5).
 *
 * The chunk renderer rebuilds a chunk only when `computeChunkSignature` changes, so anything a builder reads that the
 * signature does not see leaves a stale look. These tests edit tiles 2-8 tiles outside a chunk (beyond the old
 * 1-tile halo) and check the rule "geometry changed => signature changed" against real chunk geometry, plus the
 * merged-lot perimeter fold and the readings memo. See buildings/neighbourhoodSig.ts.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK, CHUNKS_PER_SIDE, isWaterTile } from '../render3d/coords3d.ts';
import { computeChunkSignature } from '../render3d/renderer3d.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { readsNeighbourhood } from '../render3d/buildings/registry.ts';
import { NEIGHBOURHOOD_HALO } from '../render3d/buildings/neighbourhoodSig.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';

const world = createShowcaseMetropolis();
const mesh = new TerrainMeshCache();
mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

/** Hash of a chunk's building geometry (positions and colours of every building batch). */
function geometryHash(cx: number, cy: number): number {
  const ctx = ctxFor(world, mesh, cx, cy);
  buildBuildingsChunk(ctx);
  let h = 7;
  for (const b of [ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]) {
    for (const v of b.pos) h = (Math.imul(h, 31) + Math.round(v * 1e4)) | 0;
    for (const v of b.col) h = (Math.imul(h, 31) + Math.round(v * 1e4)) | 0;
  }
  return h;
}

/** Chunks with at least one lot whose design reads the neighbourhood, busiest first. */
function readerChunks(): Array<[number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      let n = 0;
      for (let y = cy * CHUNK; y < (cy + 1) * CHUNK; y++) for (let x = cx * CHUNK; x < (cx + 1) * CHUNK; x++) if (readsNeighbourhood(world.tiles[y][x].structure)) n++;
      if (n > 0) out.push([n, cx, cy]);
    }
  }
  return out.sort((a, b) => b[0] - a[0]).map(([, cx, cy]) => [cx, cy]);
}

describe('chunk signature: neighbourhood readings', () => {
  it('covers 3x3 edits 2-8 tiles outside the chunk (geometry change implies signature change)', () => {
    let seed = 12345;
    const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) | 0) >>> 0) / 4294967296;
    const kinds: Array<StructureType | 'ROAD'> = ['office_tower', 'warehouse', 'park', 'house', 'ROAD'];
    let edits = 0, geomChanged = 0;
    const misses: string[] = [];
    for (const [cx, cy] of readerChunks()) {
      // every edit is undone before the next, so the chunk's "before" geometry and signature are the same each time
      const g0 = geometryHash(cx, cy), s0 = computeChunkSignature(world.tiles, cx, cy);
      for (let k = 0; k < 30; k++) {
        // centre of a 3x3 edit, 2..8 tiles outside the chunk on a random side
        const side = Math.floor(rnd() * 4), off = 2 + Math.floor(rnd() * 7), along = Math.floor(rnd() * CHUNK);
        const x = side === 0 ? cx * CHUNK - 1 - off : side === 1 ? (cx + 1) * CHUNK + off : cx * CHUNK + along;
        const y = side === 2 ? cy * CHUNK - 1 - off : side === 3 ? (cy + 1) * CHUNK + off : cy * CHUNK + along;
        const kind = kinds[Math.floor(rnd() * kinds.length)];
        if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) continue;
        // Only land tiles beyond the old 1-tile halo and inside NEIGHBOURHOOD_HALO: the old signature saw none of
        // these edits (its wider water mask reads water tiles only), so any geometry change here is one it missed.
        const cells: Array<[Tile, StructureType, Tile['level'], Tile['roadStyle']]> = [];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < cx * CHUNK - NEIGHBOURHOOD_HALO || xx >= (cx + 1) * CHUNK + NEIGHBOURHOOD_HALO) continue;
            if (yy < cy * CHUNK - NEIGHBOURHOOD_HALO || yy >= (cy + 1) * CHUNK + NEIGHBOURHOOD_HALO) continue;
            if (xx >= cx * CHUNK - 1 && xx <= (cx + 1) * CHUNK && yy >= cy * CHUNK - 1 && yy <= (cy + 1) * CHUNK) continue;
            const t = world.tiles[yy]?.[xx];
            if (!t || t.multiTileOrigin || isWaterTile(t)) continue;
            cells.push([t, t.structure, t.level, t.roadStyle]);
          }
        }
        if (!cells.length) continue;
        for (const [t] of cells) {
          if (kind !== 'ROAD') { t.structure = kind; t.level = 3; }
          else if (t.structure === 'road') { if (rnd() < 0.5) t.structure = 'none'; else t.roadStyle = 'cobble'; }
        }
        const g1 = geometryHash(cx, cy), s1 = computeChunkSignature(world.tiles, cx, cy);
        edits++;
        if (g0 !== g1) {
          geomChanged++;
          if (s0 === s1) misses.push(`chunk ${cx},${cy} edit ${kind} at ${x},${y}`);
        }
        for (const [t, st, l, rs] of cells) { t.structure = st; t.level = l; t.roadStyle = rs; }
        // the edit is undone, so the memo must give back the original signature
        expect(computeChunkSignature(world.tiles, cx, cy)).toBe(s0);
      }
    }
    expect(edits).toBeGreaterThan(200);
    // not vacuous: some of these far edits really change a chunk's look (the old 1-tile halo missed all of them)
    expect(geomChanged).toBeGreaterThan(0);
    expect(misses).toEqual([]);
  }, 120_000);

  it('folds the perimeter of a merged lot that sticks out of its chunk', () => {
    // A 3x3 lot with its origin on chunk (1,1)'s last column covers x = 31..33; its east frontage is x = 34, two
    // tiles past the 1-tile window (which ends at x = 32).
    const ox = 2 * CHUNK - 1, oy = CHUNK + 6;
    for (let y = oy - 3; y <= oy + 5; y++) for (let x = ox - 3; x <= ox + 5; x++) resetTile(world.tiles[y][x]);
    for (let y = oy; y < oy + 3; y++) {
      for (let x = ox; x < ox + 3; x++) {
        const t = world.tiles[y][x];
        t.structure = 'warehouse';
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w: 3, h: 3 };
      }
    }
    const s0 = computeChunkSignature(world.tiles, 1, 1);
    world.tiles[oy + 1][ox + 3].structure = 'road';
    const s1 = computeChunkSignature(world.tiles, 1, 1);
    expect(s1).not.toBe(s0);
    world.tiles[oy + 1][ox + 3].structure = 'none';
    expect(computeChunkSignature(world.tiles, 1, 1)).toBe(s0);
  });

  it('is stable when nothing changes and cheap on a memo hit', () => {
    const [cx, cy] = readerChunks()[0];
    const s = computeChunkSignature(world.tiles, cx, cy);
    const t0 = performance.now();
    for (let k = 0; k < 100; k++) expect(computeChunkSignature(world.tiles, cx, cy)).toBe(s);
    // ~0.1 ms locally on the busiest chunk; generous bound so a slow CI runner does not flake
    expect((performance.now() - t0) / 100).toBeLessThan(5);
  });
});
