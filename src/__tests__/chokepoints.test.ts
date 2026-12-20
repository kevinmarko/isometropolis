// [feat-terrain-combat] Task 2.3: chokepoint scores are cached per 16x16 chunk and must follow terraforming.
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { chokepointScore, findChokepoints, invalidateChokepoints } from '../sim/war/chokepoints.ts';
import { applySculptBrush, dirtyChunksOf } from '../sim/terraformBrushes.ts';
import { MAP_SIZE, type ElevationLevel, type Tile } from '../types.ts';

function setElev(t: Tile, e: ElevationLevel): void {
  t.elevation = e;
  t.terrain = e === 0 ? 'water' : e === 1 ? 'grass' : e === 2 ? 'hill' : 'mountain';
  t.moisture = e === 0 ? 100 : 50;
  t.structure = 'none';
  t.ownerCivId = null;
  t.resourceNode = 'none';
  t.onFire = 0;
}

function fill(w: WorldState, x0: number, y0: number, x1: number, y1: number, e: ElevationLevel): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setElev(w.tiles[y][x], e);
}

/** Water everywhere in a box, with a land strip (the pass) one tile wide along y = py from x0 to x1. */
function passWorld(): { w: WorldState; px: number; py: number } {
  const w = new WorldState('living_pantheon', 7);
  fill(w, 90, 90, 130, 110, 0);
  fill(w, 90, 100, 130, 100, 1); // the 1-wide pass along y = 100
  return { w, px: 110, py: 100 };
}

describe('chokepoint score', () => {
  it('open grass scores 0', () => {
    const w = new WorldState('living_pantheon', 7);
    fill(w, 90, 90, 130, 110, 1);
    expect(chokepointScore(w, 110, 100)).toBe(0);
  });

  it('a 1-wide pass between water scores 0.75', () => {
    const { w, px, py } = passWorld();
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
  });

  it('water and off-map tiles themselves score 0', () => {
    const { w } = passWorld();
    expect(chokepointScore(w, 110, 95)).toBe(0);
    expect(chokepointScore(w, -1, 5)).toBe(0);
    expect(chokepointScore(w, 5, MAP_SIZE)).toBe(0);
  });

  it('counts off-map neighbours as impassable at the map edge', () => {
    const w = new WorldState('living_pantheon', 7);
    fill(w, 0, 0, 20, 20, 1);
    expect(chokepointScore(w, 10, 0)).toBeCloseTo(1 - 5 / 8, 5); // top edge: 3 neighbours off-map
    expect(chokepointScore(w, 0, 0)).toBeCloseTo(1 - 3 / 8, 5); // corner: 5 neighbours off-map
    expect(chokepointScore(w, 10, 10)).toBe(0);
  });

  it('treats mountains as impassable, as the sim does', () => {
    const w = new WorldState('living_pantheon', 7);
    fill(w, 90, 90, 130, 110, 1);
    fill(w, 109, 99, 109, 101, 3);
    expect(chokepointScore(w, 110, 100)).toBeCloseTo(3 / 8, 5);
  });
});

describe('chokepoint cache and terraforming (Review Focus 4)', () => {
  it('score falls to 0 after flanking water becomes land and the dirty chunks are invalidated', () => {
    const { w, px, py } = passWorld();
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    // A strong beach stroke along both flanks raises the water beside the pass to land.
    const result = applySculptBrush(w, 'beach', [{ x: px, y: py - 1 }, { x: px, y: py + 1 }], { radius: 3, strength: 1 });
    expect(result.changed).toBeGreaterThan(0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(w.tiles[py + dy][px + dx].elevation).toBe(1);
    // Still cached until the lead invalidates the dirty chunks.
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    invalidateChokepoints(w, dirtyChunksOf(result.dirty));
    expect(chokepointScore(w, px, py)).toBe(0);
  });

  it('without invalidation the cached score stays (the cache is real)', () => {
    const { w, px, py } = passWorld();
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    fill(w, 105, 97, 115, 103, 1);
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    invalidateChokepoints(w, 'all');
    expect(chokepointScore(w, px, py)).toBe(0);
  });

  it('the engine refreshes cached scores itself when a tile is marked changed (terraforming and building)', () => {
    const { w, px, py } = passWorld();
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    const result = applySculptBrush(w, 'beach', [{ x: px, y: py - 1 }, { x: px, y: py + 1 }], { radius: 3, strength: 1 });
    // The engine marks each changed tile dirty after a brush stroke; that alone must drop the stale score.
    for (const p of result.dirty) w.markTileDirty(p % MAP_SIZE, Math.floor(p / MAP_SIZE));
    expect(chokepointScore(w, px, py)).toBe(0);
  });

  it('a bulk terraform (markAllRenderDirty) refreshes every cached score', () => {
    const { w, px, py } = passWorld();
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    fill(w, 105, 97, 115, 103, 1);
    w.markAllRenderDirty();
    expect(chokepointScore(w, px, py)).toBe(0);
  });

  it('power and bus-stop style marks that cannot change the land keep the cache', () => {
    const { w, px, py } = passWorld();
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
    fill(w, 105, 97, 115, 103, 1);
    w.markTileDirty(px, py, false, 'progress'); // a build-progress tick never changes the land
    expect(chokepointScore(w, px, py)).toBeCloseTo(0.75, 5);
  });

  it('invalidating a neighbouring chunk covers a tile on a chunk border', () => {
    const w = new WorldState('living_pantheon', 7);
    fill(w, 20, 20, 60, 60, 0);
    fill(w, 20, 40, 60, 40, 1);
    // x = 31 is the last column of chunk 1, so x = 32 flanking tiles belong to chunk 2.
    expect(chokepointScore(w, 31, 40)).toBeCloseTo(0.75, 5);
    const changed = [39 * MAP_SIZE + 32, 41 * MAP_SIZE + 32];
    for (const p of changed) setElev(w.tiles[Math.floor(p / MAP_SIZE)][p % MAP_SIZE], 1);
    invalidateChokepoints(w, dirtyChunksOf(changed));
    expect(chokepointScore(w, 31, 40)).toBeCloseTo(0.5, 5); // 4 land neighbours now
  });
});

describe('findChokepoints', () => {
  it('returns only tiles the civ owns, at or above the minimum score', () => {
    const { w, px, py } = passWorld();
    for (let x = 100; x <= 120; x++) w.tiles[py][x].ownerCivId = 2;
    w.tiles[py][125].ownerCivId = 3;
    const mine = findChokepoints(w, 2, 0.6);
    expect(mine.length).toBeGreaterThan(0);
    for (const c of mine) {
      expect(w.tiles[c.y][c.x].ownerCivId).toBe(2);
      expect(chokepointScore(w, c.x, c.y)).toBeGreaterThanOrEqual(0.6);
    }
    expect(mine.some((c) => c.x === px && c.y === py)).toBe(true);
    expect(mine.some((c) => c.x === 125)).toBe(false);
    expect(findChokepoints(w, 3, 0.6).map((c) => c.x)).toEqual([125]);
    expect(findChokepoints(w, 9)).toEqual([]);
    expect(findChokepoints(w, 2, 0.9)).toEqual([]);
  });

  it('is unaffected by a save round trip (the cache is never saved)', () => {
    const { w, px, py } = passWorld();
    for (let x = 100; x <= 120; x++) w.tiles[py][x].ownerCivId = 2;
    const before = findChokepoints(w, 2);
    const json = w.serialize();
    expect(json).not.toMatch(/chokepoint/i);
    const w2 = WorldState.deserialize(json);
    expect(chokepointScore(w2, px, py)).toBeCloseTo(0.75, 5);
    // Tile ownership is re-derived on load, so claim the strip again; the answer must match the original world.
    for (let x = 100; x <= 120; x++) w2.tiles[py][x].ownerCivId = 2;
    expect(findChokepoints(w2, 2)).toEqual(before);
  });
});
