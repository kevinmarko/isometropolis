/**
 * The render dirty-tile list is consumed and trimmed by the active renderer every frame, independent of the
 * calendar (docs/reviews/calendar-pacing-review.md, finding 1).
 *
 * Before the fix the list was cleared only by `markAllRenderDirty()`, which the season change called. With the slow
 * calendar a season lasts ~22 minutes, so the list filled to its 512 cap within about a minute and the 3D renderer
 * then did a full chunk-signature scan on every tick. Tile changes the sim never marked (power flips, era re-stamps,
 * plague, territory) were only ever redrawn by that season-change full scan.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { CALENDAR_DEFAULTS, DEFAULT_YEAR_LENGTH_TICKS } from '../sim/calendar.ts';
import { WorldState } from '../sim/engine.ts';
import { collectChunksToEnqueueOnDirty, computeChunkSignature, type DirtyChunkSyncState } from '../render3d/renderer3d.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { checkAndAdvanceEra, recalculateTerritories } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { MAP_SIZE, type WorldSnapshot } from '../types.ts';

let baseSnap: WorldSnapshot;
beforeAll(() => {
  baseSnap = new WorldState('living_pantheon', 2026).toSnapshot();
});

function freshWorld(): WorldState {
  const w = new WorldState('living_pantheon', 2026, true);
  w.restoreFromSnapshot(JSON.parse(JSON.stringify(baseSnap)) as WorldSnapshot, true);
  return w;
}

const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
const chunkOf = (x: number, y: number): number => Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK);

/** What Renderer3D.syncChunks does with the list each frame: read the new entries, then trim. */
function consume3D(w: WorldState, sync: DirtyChunkSyncState, sigs: number[]): { chunks: number[]; fullScan: boolean } {
  const res = collectChunksToEnqueueOnDirty(sync, w, sigs);
  w.trimRenderDirtyTiles();
  sync.lastDirtyArrLen = 0;
  sync.lastDirtySeqBase = w.dirtyTileSeqBase;
  return res;
}

function syncedState(w: WorldState): DirtyChunkSyncState {
  return {
    lastDirtyVersion: w.renderDirtyVersion,
    lastFullDirtyVersion: w.renderFullDirtyVersion,
    lastDirtyArrLen: w.dirtyTileCoords.length,
    lastDirtySeqBase: w.dirtyTileSeqBase,
  };
}

function allSigs(w: WorldState): number[] {
  const out: number[] = [];
  for (let i = 0; i < nChunks; i++) out.push(computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE)));
  return out;
}

describe('render dirty-tile list', () => {
  it('a tile change reaches the 3D renderer and the list is cleared without any season change', () => {
    const w = freshWorld();
    const sigs = allSigs(w);
    const sync = syncedState(w);
    const season = w.season;
    const fullVer = w.renderFullDirtyVersion;
    const base0 = w.dirtyTileSeqBase;
    // 600 frames, one marked tile each: more than the old 512 cap, which used to saturate and force full scans.
    for (let i = 0; i < 600; i++) {
      const x = 20 + (i % 200);
      const y = 20 + Math.floor(i / 200) * 40;
      w.markTileDirty(x, y);
      expect(w.dirtyTileCoords).toEqual([y * MAP_SIZE + x]);
      const { chunks, fullScan } = consume3D(w, sync, sigs);
      expect(fullScan).toBe(false);
      expect(chunks).toContain(chunkOf(x, y));
      expect(w.dirtyTileCoords.length).toBe(0);
      expect(w.dirtyTileOverflow).toBe(false);
    }
    expect(w.season).toBe(season);
    expect(w.renderFullDirtyVersion).toBe(fullVer);
    expect(w.dirtyTileSeqBase).toBe(base0 + 600);
  });

  it('a renderer that missed a trim (or a markAllRenderDirty) takes its full path once, then reads incrementally again', () => {
    const w = freshWorld();
    const sigs = allSigs(w);
    const sync = syncedState(w);
    w.markTileDirty(5, 5);
    // Another renderer consumed and trimmed this entry before the 3D renderer looked.
    w.trimRenderDirtyTiles();
    w.markTileDirty(100, 100);
    expect(consume3D(w, sync, sigs).fullScan).toBe(true);
    w.markTileDirty(101, 100);
    const next = consume3D(w, sync, sigs);
    expect(next.fullScan).toBe(false);
    expect(next.chunks).toContain(chunkOf(101, 100));

    // markAllRenderDirty skips a stream position, so every reader redraws in full even if it was caught up.
    w.markAllRenderDirty();
    w.markTileDirty(7, 7);
    expect(consume3D(w, sync, sigs).fullScan).toBe(true);

    // Overflow: dropped entries force the full path, and the trim clears the flag.
    for (let i = 0; i < 520; i++) w.markTileDirty(i % MAP_SIZE, 3 + Math.floor(i / MAP_SIZE));
    expect(w.dirtyTileOverflow).toBe(true);
    expect(consume3D(w, sync, sigs).fullScan).toBe(true);
    expect(w.dirtyTileOverflow).toBe(false);
    w.markTileDirty(9, 9);
    expect(consume3D(w, sync, sigs).fullScan).toBe(false);
  });

  it('2D mode only trims the stream (no reader): it never overflows, and switching to 3D takes the full path once', () => {
    const w = freshWorld();
    const sigs = allSigs(w);
    const sync = syncedState(w);
    // The 2D renderer draws tiles directly; its per-frame work on the stream is just this trim.
    for (let i = 0; i < 600; i++) {
      w.markTileDirty(20 + (i % 200), 20 + Math.floor(i / 200) * 40);
      w.trimRenderDirtyTiles();
      expect(w.dirtyTileCoords.length).toBe(0);
      expect(w.dirtyTileOverflow).toBe(false);
    }
    // Switch to 3D: it missed 600 entries, so it redraws in full once, then reads incrementally again.
    w.markTileDirty(100, 100);
    expect(consume3D(w, sync, sigs).fullScan).toBe(true);
    w.markTileDirty(101, 100);
    const next = consume3D(w, sync, sigs);
    expect(next.fullScan).toBe(false);
    expect(next.chunks).toContain(chunkOf(101, 100));
  });

  it('marks the tile changes the season redraw used to hide: power and shortages, era re-stamps, territory', () => {
    const w = freshWorld();
    evaluateCitySystems(w);
    // Power: evaluateCitySystems rebuilds `powered` from scratch; a tile whose flag the pass changes must be marked.
    const t = w.tiles.flat().find((q) => q.powered === false && q.ownerCivId === null && q.structure === 'none')!;
    expect(t).toBeDefined();
    t.powered = true;
    w.trimRenderDirtyTiles();
    evaluateCitySystems(w);
    expect(t.powered).toBe(false);
    expect(w.dirtyTileCoords).toContain(t.y * MAP_SIZE + t.x);
    // Same for the shortage icon.
    const h = w.tiles.flat().find((q) => q.missingUtility !== undefined && q.missingUtility !== 'none');
    if (h) {
      const was = h.missingUtility;
      h.missingUtility = 'none';
      w.trimRenderDirtyTiles();
      evaluateCitySystems(w);
      expect(h.missingUtility).toBe(was);
      expect(w.dirtyTileCoords).toContain(h.y * MAP_SIZE + h.x);
    }
    // Nothing changed on a second pass, so nothing is marked.
    w.trimRenderDirtyTiles();
    evaluateCitySystems(w);
    expect(w.dirtyTileCoords.length).toBe(0);

    // Territory: an unowned empty tile reassigned by recalculateTerritories is marked.
    const free = w.tiles.flat().find((q) => q.ownerCivId !== null && q.structure === 'none' && q.zone === 'none')!;
    free.ownerCivId = null;
    w.trimRenderDirtyTiles();
    recalculateTerritories(w);
    expect(free.ownerCivId).not.toBeNull();
    expect(w.dirtyTileCoords).toContain(free.y * MAP_SIZE + free.x);

    // Era advance re-stamps buildings across the city: the renderers are told (here via overflow, many tiles).
    const civ = w.getChosenCiv();
    civ.knowledge = 1e9;
    civ.population = 1e6;
    w.trimRenderDirtyTiles();
    const v0 = w.renderDirtyVersion;
    expect(checkAndAdvanceEra(w, civ)).toBe(true);
    expect(w.renderDirtyVersion).toBeGreaterThan(v0);
    const cap = civ.capital!;
    const capPacked = cap.y * MAP_SIZE + cap.x;
    expect(w.dirtyTileOverflow || w.dirtyTileCoords.includes(capPacked)).toBe(true);
  });

  it('stepping the production calendar with a renderer consuming each tick leaves no chunk stale', () => {
    CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
    try {
      const w = freshWorld();
      w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
      const sigs = allSigs(w);
      const sync = syncedState(w);
      const season = w.season;
      let maxStale = 0;
      let fullScans = 0;
      for (let k = 0; k < 24; k++) {
        w.stepWorldTick();
        const { chunks, fullScan } = consume3D(w, sync, sigs);
        if (fullScan) fullScans++;
        for (const i of chunks) sigs[i] = computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
        let stale = 0;
        const now = allSigs(w);
        for (let i = 0; i < nChunks; i++) if (now[i] !== sigs[i]) stale++;
        maxStale = Math.max(maxStale, stale);
        expect(w.dirtyTileCoords.length).toBe(0);
      }
      expect(w.season).toBe(season);
      expect(maxStale).toBe(0);
      // Full scans only when a tick marked more than the list holds, never every tick.
      expect(fullScans).toBeLessThan(12);
    } finally {
      CALENDAR_DEFAULTS.yearLengthTicks = 12;
    }
  }, 60_000);
});
