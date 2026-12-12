/**
 * [review-fix] L1: a district's specialty is read by the lot builder through `tile.districtId`, but it does not live on the
 * tile, so the chunk signature used to stay the same when the specialty changed and the street props never appeared
 * until something else rebuilt the chunk. The signature now folds the district's specialty (and architecture theme)
 * in for the tiles of the chunk. This pins: a specialty change dirties exactly the chunks that hold the district's
 * tiles, clearing it restores the old signature (so the props go away), and the full dirty scan picks those chunks up.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import {
  collectChunksToEnqueueOnDirty,
  computeChunkSignature,
  districtSigMap,
  type DirtyChunkSyncState,
} from '../render3d/renderer3d.ts';
import { WorldState } from '../sim/engine.ts';
import { IDENTITY_SPECS } from '../sim/districtIdentity.ts';

const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
const chunkOf = (x: number, y: number): number => Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK);

describe('district specialty and the chunk signature', () => {
  let w: WorldState;
  let districtId = 0;
  // Tiles of the district: a 6x6 block well inside chunk (2,2), so exactly one chunk holds them.
  const X0 = 2 * CHUNK + 5;
  const Y0 = 2 * CHUNK + 5;

  beforeAll(() => {
    w = new WorldState();
    w.districts = [];
    const d = w.createDistrict(w.chosenCivId);
    districtId = d.id;
    for (let y = Y0; y < Y0 + 6; y++) for (let x = X0; x < X0 + 6; x++) w.tiles[y][x].districtId = d.id;
    const civ = w.getCiv(w.chosenCivId);
    if (civ) civ.era = Math.max(civ.era, 2) as typeof civ.era;
  });

  const sigs = (): number[] => {
    const dm = districtSigMap(w.districts);
    const out: number[] = [];
    for (let i = 0; i < nChunks; i++) out.push(computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE), dm));
    return out;
  };
  const district = () => w.districts.find((d) => d.id === districtId)!;

  it('changes only the chunks that hold the district when its specialty changes, and restores them when cleared', () => {
    district().specialization = 'general';
    const base = sigs();
    const own = chunkOf(X0, Y0);
    for (const spec of IDENTITY_SPECS) {
      district().specialization = spec;
      const now = sigs();
      for (let i = 0; i < nChunks; i++) {
        if (i === own) expect(now[i], `${spec} chunk ${i}`).not.toBe(base[i]);
        else expect(now[i], `${spec} chunk ${i}`).toBe(base[i]);
      }
    }
    district().specialization = 'general';
    expect(sigs()).toEqual(base); // props vanish again: the chunk goes back to its plain signature
  });

  it('gives each specialty its own signature', () => {
    const seen = new Set<number>();
    for (const spec of IDENTITY_SPECS) {
      district().specialization = spec;
      seen.add(sigs()[chunkOf(X0, Y0)]);
    }
    district().specialization = 'general';
    expect(seen.size).toBe(IDENTITY_SPECS.length);
  });

  it('is unchanged when no district map is passed (older callers) and for districts without a specialty or theme', () => {
    district().specialization = 'general';
    const a = computeChunkSignature(w.tiles, 2, 2);
    const b = computeChunkSignature(w.tiles, 2, 2, districtSigMap(w.districts));
    expect(b).toBe(a);
    district().specialization = 'arts_district';
    expect(computeChunkSignature(w.tiles, 2, 2)).toBe(a);
    district().specialization = 'general';
  });

  it('the full dirty scan (markAllRenderDirty) queues the district chunk after a specialty change', () => {
    district().specialization = 'general';
    const known = sigs();
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: w.renderDirtyVersion,
      lastFullDirtyVersion: w.renderFullDirtyVersion,
      lastDirtyArrLen: w.dirtyTileCoords.length,
      lastDirtySeqBase: w.dirtyTileSeqBase,
    };
    // Same call as WorldState.setDistrictSpecialization makes after it stores the specialty.
    district().specialization = 'financial_district';
    w.markAllRenderDirty();
    const { chunks, fullScan } = collectChunksToEnqueueOnDirty(sync, w, known);
    expect(fullScan).toBe(true);
    expect(chunks).toEqual([chunkOf(X0, Y0)]);
    district().specialization = 'general';
  });

  it('a theme change also rebuilds the district chunk', () => {
    district().specialization = 'general';
    district().archTheme = undefined;
    const base = sigs()[chunkOf(X0, Y0)];
    district().archTheme = 'brick_art_deco';
    expect(sigs()[chunkOf(X0, Y0)]).not.toBe(base);
    district().archTheme = undefined;
    expect(sigs()[chunkOf(X0, Y0)]).toBe(base);
  });
});
