/**
 * Graduated battle damage on buildings (Phase 3, Agent D).
 *
 * Below 45% hp a building already gets the boarded look, dim lights and DecayFx smoke. Above that it used to look
 * brand new, so a building at 90% hp and one at 50% were identical and then one changed suddenly. These tests pin
 * the three-step scorch look that closes that gap, and the rule that keeps it cheap: a chunk is rebuilt only when a
 * building crosses a bucket, never on every hit.
 */
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import {
  DamageBucketTracker,
  SCORCH_LINEAR,
  applyDamageTint,
  bucketCrossed,
  chunkIndexOfTile,
  damageBucket,
  footprintDamageBucket,
  markTintBatches,
  tintBatchesSince,
  tintColourRange,
  tintInto,
  type DamageBucket,
} from '../render3d/buildings/damageTint.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { GeoBatch, rgb, type RGB } from '../render3d/geoKit.ts';
import { computeChunkSignature, makeBatches as makeLodBatches } from '../render3d/renderer3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { OX, OY, ctxFor, resetPatch } from './helpers/render3dProbe.ts';

/** Rec. 709 luma of a linear colour: enough to say which of two colours is darker. */
const luma = (c: ArrayLike<number>): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const SAMPLE_COLOURS: Record<string, RGB> = {
  white: [1, 1, 1],
  midGrey: [0.5, 0.5, 0.5],
  limestone: rgb('#d9cdb2'),
  brick: rgb('#a4473a'),
  curtainBlue: rgb('#6c8fb0'),
  hedgeGreen: rgb('#3f7a3a'),
  roofTerracotta: rgb('#bf6a47'),
  slate: rgb('#657484'),
};

describe('damageBucket', () => {
  it('is 0, 1 and 2 at 100%, 50% and 10% hp', () => {
    expect(damageBucket(100, 100)).toBe(0);
    expect(damageBucket(50, 100)).toBe(1);
    expect(damageBucket(10, 100)).toBe(2);
  });

  it('is 0 when maxHp is zero, negative or not a number (nothing to damage)', () => {
    expect(damageBucket(0, 0)).toBe(0);
    expect(damageBucket(50, 0)).toBe(0);
    expect(damageBucket(-5, -10)).toBe(0);
    expect(damageBucket(10, Number.NaN)).toBe(0);
    expect(damageBucket(10, Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('puts exactly 2/3 hp in bucket 1 and exactly 1/3 hp in bucket 2 (bucket 1 is (1/3, 2/3])', () => {
    // 300 hp: the thirds are whole numbers, so these are the exact edges
    expect(damageBucket(300, 300)).toBe(0);
    expect(damageBucket(201, 300)).toBe(0);
    expect(damageBucket(200, 300)).toBe(1); // exactly 2/3
    expect(damageBucket(101, 300)).toBe(1);
    expect(damageBucket(100, 300)).toBe(2); // exactly 1/3
    expect(damageBucket(1, 300)).toBe(2);
    // a 100 hp building: 66.7 is above two thirds, 66.6 is below; 33.4 is above a third, 33.3 is below
    expect(damageBucket(66.7, 100)).toBe(0);
    expect(damageBucket(66.6, 100)).toBe(1);
    expect(damageBucket(33.4, 100)).toBe(1);
    expect(damageBucket(33.3, 100)).toBe(2);
  });

  it('is 0 for hp above maxHp (over-healed or freshly upgraded)', () => {
    expect(damageBucket(150, 100)).toBe(0);
    expect(damageBucket(Number.POSITIVE_INFINITY, 100)).toBe(0);
  });

  it('is 2 for zero or negative hp while maxHp is positive (about to become ruins)', () => {
    expect(damageBucket(0, 100)).toBe(2);
    expect(damageBucket(-1, 100)).toBe(2);
    expect(damageBucket(Number.NEGATIVE_INFINITY, 100)).toBe(2);
  });

  it('treats a NaN hp as undamaged rather than as a ruin', () => {
    expect(damageBucket(Number.NaN, 100)).toBe(0);
  });

  it('only ever steps down as hp falls: exactly two transitions from full to zero', () => {
    let prev: DamageBucket = damageBucket(1000, 1000);
    let steps = 0;
    for (let hp = 1000; hp >= 0; hp--) {
      const b = damageBucket(hp, 1000);
      expect(b).toBeGreaterThanOrEqual(prev);
      if (b !== prev) steps++;
      prev = b;
    }
    expect(steps).toBe(2);
  });
});

describe('applyDamageTint', () => {
  it('leaves a bucket-0 colour untouched (same values, no work)', () => {
    for (const c of Object.values(SAMPLE_COLOURS)) {
      const copy: RGB = [c[0], c[1], c[2]];
      const out = applyDamageTint(c, 0);
      expect(out).toBe(c);
      expect(out).toEqual(copy);
    }
  });

  it('bucket 1 is x0.8 then 25% scorch; bucket 2 is x0.6 then 45% scorch', () => {
    const scorch = rgb('#3a2a20');
    const c = SAMPLE_COLOURS.limestone;
    const one = applyDamageTint(c, 1);
    const two = applyDamageTint(c, 2);
    for (let i = 0; i < 3; i++) {
      expect(one[i]).toBeCloseTo(c[i] * 0.8 * 0.75 + scorch[i] * 0.25, 10);
      expect(two[i]).toBeCloseTo(c[i] * 0.6 * 0.55 + scorch[i] * 0.45, 10);
    }
  });

  it('uses the same linear colour space as the renderer: SCORCH_LINEAR equals rgb("#3a2a20")', () => {
    const expected = rgb('#3a2a20');
    for (let i = 0; i < 3; i++) expect(SCORCH_LINEAR[i]).toBeCloseTo(expected[i], 6);
  });

  it('never changes the input array', () => {
    const c: RGB = [0.7, 0.6, 0.5];
    applyDamageTint(c, 1);
    applyDamageTint(c, 2);
    expect(c).toEqual([0.7, 0.6, 0.5]);
  });

  it('gets darker with each bucket for realistic colours (luminance 0 > 1 > 2)', () => {
    for (const [name, c] of Object.entries(SAMPLE_COLOURS)) {
      const l0 = luma(applyDamageTint(c, 0));
      const l1 = luma(applyDamageTint(c, 1));
      const l2 = luma(applyDamageTint(c, 2));
      expect(l1, name).toBeLessThan(l0);
      expect(l2, name).toBeLessThan(l1);
    }
  });

  it('keeps every channel inside 0..1 for any colour inside 0..1', () => {
    for (let r = 0; r <= 1.0001; r += 0.125) {
      for (let g = 0; g <= 1.0001; g += 0.125) {
        for (let b = 0; b <= 1.0001; b += 0.125) {
          for (const bucket of [0, 1, 2] as const) {
            const out = applyDamageTint([Math.min(1, r), Math.min(1, g), Math.min(1, b)], bucket);
            for (const ch of out) {
              expect(ch).toBeGreaterThanOrEqual(0);
              expect(ch).toBeLessThanOrEqual(1);
            }
          }
        }
      }
    }
  });

  it('never pushes a channel above the larger of the original and the scorch colour', () => {
    // a mix toward the scorch brown can lift colours darker than the scorch itself, but only up to the scorch
    for (const c of [...Object.values(SAMPLE_COLOURS), [0, 0, 0] as RGB, [0.01, 0.01, 0.01] as RGB]) {
      for (const bucket of [1, 2] as const) {
        const out = applyDamageTint(c, bucket);
        for (let i = 0; i < 3; i++) expect(out[i]).toBeLessThanOrEqual(Math.max(c[i], SCORCH_LINEAR[i]) + 1e-12);
      }
    }
  });

  it('tintInto writes into the given array, may alias its input, and bucket 0 copies', () => {
    const out: RGB = [0, 0, 0];
    expect(tintInto(out, [0.8, 0.7, 0.6], 2)).toBe(out);
    expect(out).toEqual(applyDamageTint([0.8, 0.7, 0.6], 2));
    const same: RGB = [0.8, 0.7, 0.6];
    tintInto(same, same, 1);
    expect(same).toEqual(applyDamageTint([0.8, 0.7, 0.6], 1));
    const copy: RGB = [9, 9, 9];
    tintInto(copy, [0.3, 0.2, 0.1], 0);
    expect(copy).toEqual([0.3, 0.2, 0.1]);
  });
});

describe('tintColourRange (the hot loop)', () => {
  it('tints only the vertices in [v0, v1) and skips vertices that glow', () => {
    const col = new Float64Array([0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8]);
    const emis = new Float64Array([0, 0, 2.5, 0]);
    tintColourRange(col, emis, 1, 4, 2);
    const tinted = applyDamageTint([0.8, 0.8, 0.8], 2);
    expect(Array.from(col.subarray(0, 3))).toEqual([0.8, 0.8, 0.8]); // before the range
    expect(Array.from(col.subarray(3, 6))).toEqual(tinted); // inside
    expect(Array.from(col.subarray(6, 9))).toEqual([0.8, 0.8, 0.8]); // glowing: left alone
    expect(Array.from(col.subarray(9, 12))).toEqual(tinted); // inside
  });

  it('does nothing for bucket 0 and tolerates a range past the end', () => {
    const col = new Float64Array([0.5, 0.5, 0.5]);
    tintColourRange(col, new Float64Array([0]), 0, 1, 0);
    expect(Array.from(col)).toEqual([0.5, 0.5, 0.5]);
    tintColourRange(col, new Float64Array([0]), 5, 9, 2);
    expect(Array.from(col)).toEqual([0.5, 0.5, 0.5]);
  });

  it('tints a GeoBatch from a mark, including its near and far LOD children, and spares emissive vertices', () => {
    const batches = { s: new GeoBatch().enableLod(), e: new GeoBatch().enableLod(), g: new GeoBatch(), m: new GeoBatch() };
    const wall: RGB = [0.8, 0.75, 0.7];
    batches.s.box(0, 0, 0, 1, 1, 1, wall); // before the mark: stays as built
    const firstBoxEnd = batches.s.vertexCount * 3;
    const marks = markTintBatches(batches);
    batches.s.box(2, 0, 0, 1, 1, 1, wall);
    batches.s.lodNear!.box(4, 0, 0, 1, 1, 1, wall);
    batches.s.lodFar!.box(6, 0, 0, 1, 1, 1, wall);
    batches.e.box(8, 0, 0, 1, 1, 1, wall, { e: 3 }); // a lit window
    tintBatchesSince(batches, marks, 2);
    const tinted = applyDamageTint(wall, 2);
    expect(Array.from(batches.s.col.subarray(0, 3))).toEqual(wall);
    expect(Array.from(batches.s.col.subarray(firstBoxEnd, firstBoxEnd + 3))).toEqual(tinted);
    expect(Array.from(batches.s.lodNear!.col.subarray(0, 3))).toEqual(tinted);
    expect(Array.from(batches.s.lodFar!.col.subarray(0, 3))).toEqual(tinted);
    expect(Array.from(batches.e.col.subarray(0, 3))).toEqual(wall);
  });
});

describe('knowing when a building crossed a bucket', () => {
  it('bucketCrossed is true only when the two hp values sit in different buckets', () => {
    expect(bucketCrossed(100, 90, 100)).toBe(false);
    expect(bucketCrossed(90, 67, 100)).toBe(false);
    expect(bucketCrossed(67, 66, 100)).toBe(true); // 0 -> 1
    expect(bucketCrossed(40, 34, 100)).toBe(false);
    expect(bucketCrossed(34, 33, 100)).toBe(true); // 1 -> 2
    expect(bucketCrossed(20, 1, 100)).toBe(false);
    expect(bucketCrossed(10, 90, 100)).toBe(true); // repaired two buckets at once
    expect(bucketCrossed(5, 5, 0)).toBe(false);
  });

  it('the tracker stays quiet while hp falls inside one bucket and speaks once per crossing', () => {
    const tracker = new DamageBucketTracker();
    const hits: number[] = [];
    for (let hp = 100; hp >= 0; hp--) {
      if (tracker.update(37, 5, hp, 100)) hits.push(hp);
    }
    // 66 is the first hp below two thirds, 33 the first below a third, 0 is still bucket 2: no third report
    expect(hits).toEqual([66, 33]);
  });

  it('reports a repair that climbs back over a boundary, and forgets tiles back at full health', () => {
    const tracker = new DamageBucketTracker();
    expect(tracker.update(3, 3, 20, 100)).toBe(true); // first sighting of an already-ruined tile counts
    expect(tracker.update(3, 3, 25, 100)).toBe(false);
    expect(tracker.update(3, 3, 40, 100)).toBe(true);
    expect(tracker.update(3, 3, 100, 100)).toBe(true);
    expect(tracker.trackedCount).toBe(0); // pristine tiles cost no memory
    expect(tracker.update(3, 3, 100, 100)).toBe(false);
  });

  it('keeps tiles apart, and a first sighting at full health is not a change', () => {
    const tracker = new DamageBucketTracker();
    expect(tracker.update(1, 1, 100, 100)).toBe(false);
    expect(tracker.update(1, 1, 50, 100)).toBe(true);
    expect(tracker.update(2, 1, 100, 100)).toBe(false); // another tile is untouched by the first one's history
    expect(tracker.update(1, 1, 50, 100)).toBe(false);
  });

  it('a crossing dirties exactly the chunk that holds the tile', () => {
    const tracker = new DamageBucketTracker();
    const dirty = new Set<number>();
    const tiles: Array<[number, number]> = [[37, 5], [16, 16], [255, 255], [0, 0], [31, 47]];
    for (const [x, y] of tiles) {
      const before = dirty.size;
      for (let hp = 100; hp >= 0; hp -= 5) if (tracker.update(x, y, hp, 100)) dirty.add(chunkIndexOfTile(x, y));
      expect(dirty.size, `tile ${x},${y} should add its own chunk`).toBe(before + 1);
      expect(dirty.has(Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK))).toBe(true);
    }
    expect(dirty.size).toBe(tiles.length);
  });

  it('chunkIndexOfTile uses the renderer chunk grid (row-major, 16 tiles a chunk)', () => {
    expect(chunkIndexOfTile(0, 0)).toBe(0);
    expect(chunkIndexOfTile(15, 15)).toBe(0);
    expect(chunkIndexOfTile(16, 0)).toBe(1);
    expect(chunkIndexOfTile(0, 16)).toBe(CHUNKS_PER_SIDE);
    expect(chunkIndexOfTile(255, 255)).toBe(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE - 1);
  });
});

describe('the renderer chunk signature only moves when a building crosses a bucket', () => {
  function worldWithMarket(): { world: WorldState; tile: Tile } {
    const world = new WorldState();
    resetPatch(world);
    const tile = world.tiles[OY][OX];
    tile.structure = 'market';
    tile.maxHp = 100;
    tile.hp = 100;
    return { world, tile };
  }
  const cx = Math.floor(OX / CHUNK);
  const cy = Math.floor(OY / CHUNK);

  it('hp changes inside one bucket leave the chunk signature alone (no rebuild storm during a siege)', () => {
    const { world, tile } = worldWithMarket();
    const full = computeChunkSignature(world.tiles, cx, cy);
    for (const hp of [99, 90, 80, 70, 67]) {
      tile.hp = hp;
      expect(computeChunkSignature(world.tiles, cx, cy), `hp ${hp}`).toBe(full);
    }
    // inside the lowest bucket too (the existing 45% flag sits in the middle bucket, so start below 33%)
    tile.hp = 30;
    const low = computeChunkSignature(world.tiles, cx, cy);
    for (const hp of [25, 15, 5, 1]) {
      tile.hp = hp;
      expect(computeChunkSignature(world.tiles, cx, cy), `hp ${hp}`).toBe(low);
    }
  });

  it('crossing a bucket changes the signature of that chunk only', () => {
    const { world, tile } = worldWithMarket();
    const far = (cx + 5) % CHUNKS_PER_SIDE;
    const sigHere = computeChunkSignature(world.tiles, cx, cy);
    const sigFar = computeChunkSignature(world.tiles, far, cy);
    tile.hp = 60; // 0 -> 1, still above the 45% boarded look, so only the new bucket can explain a change
    expect(computeChunkSignature(world.tiles, cx, cy)).not.toBe(sigHere);
    expect(computeChunkSignature(world.tiles, far, cy)).toBe(sigFar);
    const sigMid = computeChunkSignature(world.tiles, cx, cy);
    tile.hp = 30; // 1 -> 2 (also crosses 45%)
    expect(computeChunkSignature(world.tiles, cx, cy)).not.toBe(sigMid);
    // repair back to full: the signature returns to the pristine value
    tile.hp = 100;
    expect(computeChunkSignature(world.tiles, cx, cy)).toBe(sigHere);
  });

  it('the 33% crossing alone moves the signature even when the 45% flag does not', () => {
    const { world, tile } = worldWithMarket();
    tile.hp = 34; // already below 45%: boarded look is on
    const sigAbove = computeChunkSignature(world.tiles, cx, cy);
    tile.hp = 32;
    expect(computeChunkSignature(world.tiles, cx, cy)).not.toBe(sigAbove);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* Through the real building builder                                                                              */
/* ------------------------------------------------------------------------------------------------------------- */

interface Snap {
  pos: number[];
  col: number[];
  emis: number[];
}
type LayerSnaps = Record<string, Snap>;

function snapBatch(b: GeoBatch): Snap {
  return { pos: Array.from(b.pos), col: Array.from(b.col), emis: Array.from(b.emis) };
}

/** Copies every building layer (and each LOD child) out of the pooled batches. */
function snapshot(b: ChunkBatches): LayerSnaps {
  const out: LayerSnaps = {};
  const layers: Array<[string, GeoBatch]> = [['solid', b.solid], ['emissive', b.emissive], ['glass', b.glass], ['metal', b.metal]];
  for (const [name, g] of layers) {
    out[name] = snapBatch(g);
    if (g.lodNear) out[`${name}.near`] = snapBatch(g.lodNear);
    if (g.lodFar) out[`${name}.far`] = snapBatch(g.lodFar);
  }
  return out;
}

function buildChunk(world: WorldState, mesh: TerrainMeshCache, lod = false): LayerSnaps {
  world.markAllRenderDirty();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const ctx: ChunkBuildContext = ctxFor(world, mesh, Math.floor(OX / CHUNK), Math.floor(OY / CHUNK));
  if (lod) ctx.batches = makeLodBatches();
  buildBuildingsChunk(ctx);
  const snap = snapshot(ctx.batches);
  if (lod) {
    ctx.batches.solid.release();
    ctx.batches.emissive.release();
    ctx.batches.glass.release();
    ctx.batches.metal.release();
  }
  return snap;
}

/** Exact equality of two builds, answered as a boolean so a failure does not print 100k numbers. */
function sameSnaps(a: LayerSnaps, b: LayerSnaps): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const k of keys) {
    const x = a[k], y = b[k];
    if (!y || x.pos.length !== y.pos.length) return false;
    for (const f of ['pos', 'col', 'emis'] as const) {
      for (let i = 0; i < x[f].length; i++) if (x[f][i] !== y[f][i]) return false;
    }
  }
  return true;
}

function footprint(world: WorldState, w: number, h: number): Tile[] {
  const out: Tile[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push(world.tiles[OY + dy][OX + dx]);
  return out;
}

function placeBuilding(world: WorldState, st: StructureType, w: number, h: number): Tile[] {
  resetPatch(world);
  const cells = footprint(world, w, h);
  for (const t of cells) {
    t.structure = st;
    t.structureEra = 3;
    t.level = 2;
    t.maxHp = 300;
    t.hp = 300;
    t.multiTileOrigin = w * h > 1 ? { x: OX, y: OY } : null;
    t.multiTileSize = w * h > 1 ? { w, h } : null;
  }
  return cells;
}

function setHp(cells: Tile[], hp: number): void {
  for (const t of cells) t.hp = hp;
}

const lumaOfSnap = (s: Snap, keep: (i: number) => boolean): { sum: number; n: number } => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < s.col.length / 3; i++) {
    if (!keep(i)) continue;
    sum += luma([s.col[i * 3], s.col[i * 3 + 1], s.col[i * 3 + 2]]);
    n++;
  }
  return { sum, n };
};

describe('footprintDamageBucket', () => {
  it('is the worst bucket among the tiles of one building, and ignores neighbours that are not part of it', () => {
    const world = new WorldState();
    const cells = placeBuilding(world, 'stadium', 2, 2);
    const primary = cells[0];
    expect(footprintDamageBucket(world.tiles, primary, 2, 2)).toBe(0);
    cells[3].hp = 100; // 1/3 of 300 exactly -> bucket 2, on the far corner tile
    expect(footprintDamageBucket(world.tiles, primary, 2, 2)).toBe(2);
    cells[3].hp = 150;
    expect(footprintDamageBucket(world.tiles, primary, 2, 2)).toBe(1);
    cells[3].hp = 300;
    // a different building next door does not count
    const next = world.tiles[OY][OX + 2];
    next.structure = 'market';
    next.maxHp = 100;
    next.hp = 5;
    expect(footprintDamageBucket(world.tiles, primary, 2, 2)).toBe(0);
    // a 1x1 building is just its own tile
    expect(footprintDamageBucket(world.tiles, next, 1, 1)).toBe(2);
  });
});

describe('building colours follow the damage bucket', () => {
  const mesh = new TerrainMeshCache();

  it('is a pure recolour: same triangles, same positions, same glow; walls get darker with each bucket', () => {
    const world = new WorldState();
    const cells = placeBuilding(world, 'market', 1, 1);
    setHp(cells, 300);
    const pristine = buildChunk(world, mesh);
    setHp(cells, 180); // 60%: bucket 1, still above the 45% boarded look
    const scorched = buildChunk(world, mesh);
    setHp(cells, 60); // 20%: bucket 2 (and boarded up, which changes the lights too)
    const charred = buildChunk(world, mesh);

    expect(pristine.solid.pos.length).toBeGreaterThan(300);
    for (const layer of ['solid', 'emissive', 'glass', 'metal']) {
      expect(scorched[layer].pos, layer).toEqual(pristine[layer].pos);
    }
    // bucket 1 only recolours: the lit-window glow is the same numbers as the pristine build
    expect(scorched.emissive.emis).toEqual(pristine.emissive.emis);

    const glowFree = (s: Snap) => (i: number) => s.emis[i] === 0;
    const l0 = lumaOfSnap(pristine.solid, glowFree(pristine.solid));
    const l1 = lumaOfSnap(scorched.solid, glowFree(scorched.solid));
    expect(l0.n).toBe(l1.n);
    expect(l1.sum).toBeLessThan(l0.sum * 0.9);
    // bucket 2 also boards the building up (more geometry changes), so compare only its mean colour per vertex
    const l2 = lumaOfSnap(charred.solid, glowFree(charred.solid));
    expect(l2.sum / l2.n).toBeLessThan(l1.sum / l1.n);
  });

  it('hp moves inside one bucket change nothing at all (a chunk rebuilt for them would be identical)', () => {
    const world = new WorldState();
    const cells = placeBuilding(world, 'market', 1, 1);
    const at = (hp: number): LayerSnaps => {
      setHp(cells, hp);
      return buildChunk(world, mesh);
    };
    const full = at(300);
    expect(sameSnaps(at(260), full)).toBe(true); // 87%: bucket 0
    expect(sameSnaps(at(205), full)).toBe(true); // 68%: still bucket 0
    const mid = at(190); // 63%
    expect(sameSnaps(at(160), mid)).toBe(true); // 53%: bucket 1, above the 45% boarded look
    expect(sameSnaps(at(140), mid)).toBe(true); // 46.7%
    expect(sameSnaps(mid, full)).toBe(false);
    const low = at(90); // 30%
    expect(sameSnaps(at(40), low)).toBe(true); // 13%
    expect(sameSnaps(at(3), low)).toBe(true);
    expect(sameSnaps(low, mid)).toBe(false);
  });

  it('the near and far LOD copies of the building are scorched with the main mesh', () => {
    const world = new WorldState();
    const cells = placeBuilding(world, 'stadium', 2, 2);
    setHp(cells, 300);
    const pristine = buildChunk(world, mesh, true);
    setHp(cells, 190); // 63%: bucket 1, above the 45% boarded look, so the tint is the only colour change
    const charred = buildChunk(world, mesh, true);
    for (const layer of ['solid', 'solid.near', 'solid.far']) {
      const p = lumaOfSnap(pristine[layer], (i) => pristine[layer].emis[i] === 0);
      const c = lumaOfSnap(charred[layer], (i) => charred[layer].emis[i] === 0);
      if (p.n === 0 || c.n === 0) continue; // a lot may have no far-only pieces
      expect(c.sum / c.n, layer).toBeLessThan((p.sum / p.n) * 0.9);
    }
    expect(lumaOfSnap(pristine['solid.near'], () => true).n, 'near LOD should exist for a stadium').toBeGreaterThan(0);
  });

  it('a 2x2 building is scorched over its whole footprint, whichever of its tiles took the damage', () => {
    const world = new WorldState();
    const cells = placeBuilding(world, 'stadium', 2, 2);
    setHp(cells, 300);
    const pristine = buildChunk(world, mesh);

    const quadrantMean = (s: Snap): number[] => {
      const sums = [0, 0, 0, 0];
      const counts = [0, 0, 0, 0];
      for (let i = 0; i < s.pos.length / 3; i++) {
        if (s.emis[i] !== 0) continue;
        const q = (s.pos[i * 3] < OX + 1 ? 0 : 1) + (s.pos[i * 3 + 2] < OY + 1 ? 0 : 2);
        sums[q] += luma([s.col[i * 3], s.col[i * 3 + 1], s.col[i * 3 + 2]]);
        counts[q]++;
      }
      return sums.map((v, q) => {
        expect(counts[q], `quadrant ${q} has geometry`).toBeGreaterThan(0);
        return v / counts[q];
      });
    };

    // the building is one lot: every vertex is tinted with the same bucket, wherever in the footprint it sits
    setHp(cells, 60);
    const allFour = buildChunk(world, mesh);
    const before = quadrantMean(pristine.solid);
    const after = quadrantMean(allFour.solid);
    for (let q = 0; q < 4; q++) expect(after[q], `quadrant ${q}`).toBeLessThan(before[q] * 0.9);

    // The same building with the damage on one tile only. 63% hp is bucket 1 and above the 45% boarded look (that look
    // reads the origin tile alone), so the ONLY difference between these builds is the tint.
    setHp(cells, 190);
    const wholeBuilding = buildChunk(world, mesh);
    expect(sameSnaps(wholeBuilding, pristine)).toBe(false);
    // damage on only the origin tile ...
    setHp(cells, 300);
    cells[0].hp = 190;
    const primaryOnly = buildChunk(world, mesh);
    // ... only the far corner tile (siege units hit the nearest footprint tile, not the origin) ...
    setHp(cells, 300);
    cells[3].hp = 190;
    const cornerOnly = buildChunk(world, mesh);
    // ... or only the tile beside the origin
    setHp(cells, 300);
    cells[1].hp = 190;
    const sideOnly = buildChunk(world, mesh);

    expect(sameSnaps(primaryOnly, wholeBuilding)).toBe(true);
    expect(sameSnaps(cornerOnly, wholeBuilding)).toBe(true);
    expect(sameSnaps(sideOnly, wholeBuilding)).toBe(true);
  });

  it('leaves building sites and ruins alone, however low their hp', () => {
    const world = new WorldState();
    const cells = placeBuilding(world, 'market', 1, 1);
    // 63% hp is bucket 1 but above the 45% boarded look, so a tint would be the only possible difference
    cells[0].buildProgress = 40;
    cells[0].hp = 300;
    const siteFull = buildChunk(world, mesh);
    cells[0].hp = 190;
    expect(sameSnaps(buildChunk(world, mesh), siteFull)).toBe(true);

    cells[0].buildProgress = 100;
    cells[0].structure = 'ruins';
    cells[0].hp = 300;
    const ruinFull = buildChunk(world, mesh);
    cells[0].hp = 190;
    expect(sameSnaps(buildChunk(world, mesh), ruinFull)).toBe(true);
  });
});
