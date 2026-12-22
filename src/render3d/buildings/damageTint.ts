/**
 * Graduated battle damage on buildings: a scorched, sooty tint that deepens in three steps as hp falls.
 *
 * Why this exists: a building under siege used to look untouched until it dropped below 45% hp, and then it changed
 * all at once (boarded windows, dim lights, DecayFx smoke). A building at 90% and one at 50% were pixel-identical.
 * This file adds the missing middle: the walls and roofs darken in three buckets, so the player can read how a siege
 * is going before the dramatic 45% look arrives. Smoke is deliberately NOT added here: DecayFx already smokes below
 * 45%, and a second smoke source on the same tile would double the particles and the cost.
 *
 * Everything below is pure (no three.js scene, no DOM), so it is unit-tested directly and `buildings3d.ts` only has to
 * call it. The three jobs are:
 *   1. `damageBucket`: which of the three looks does this hp earn?
 *   2. the tint maths (`applyDamageTint` for one colour, `tintColourRange` for a run of vertices in a batch);
 *   3. knowing when a bucket changed (`bucketCrossed`, `DamageBucketTracker`), because the renderer must rebuild a chunk
 *      when that happens and at no other time (see "Rebuild rule" below).
 *
 * Rebuild rule. A chunk's meshes are baked: the tint is written into vertex colours when the chunk is built. If hp
 * changed the colours every hit, every hit would rebuild a whole 16x16 chunk of buildings (a few ms) and a siege with
 * ten engines would rebuild several chunks per frame. So the look is quantised into three buckets and the chunk
 * signature (`tileSig` in renderer3d.ts) folds in the bucket, not the hp: hp inside a bucket never changes the
 * signature, so the dirty-chunk gate (`sig !== chunk.sig`) finds nothing to do. Two rebuilds per building per siege
 * (0->1 and 1->2), however many hits it takes.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../coords3d.ts';
import type { GeoBatch, RGB } from '../geoKit.ts';

import { damageBucket, bucketCrossed, type DamageBucket } from '../../sim/war/damageBucket.ts';

// The bucket rules live in the sim (it decides when a hit changes the look); they are re-exported here for the renderer.
export { damageBucket, bucketCrossed };
export type { DamageBucket };

/**
 * The bucket the whole building should be drawn with: the worst bucket among the tiles of its footprint.
 *
 * Every footprint tile of a multi-tile building carries its own `hp`/`maxHp` (set at placement), and siege units hit
 * the NEAREST footprint tile (`findNearestTile` in units.ts), not the origin. A building damaged only on its far
 * corner would therefore never darken if we read the origin alone. Taking the worst bucket makes damage visible
 * wherever it lands, and it equals the origin's bucket whenever the sim damages the origin (or damage is mirrored),
 * so it is never wrong in the other direction. The chunk builder draws one lot per building, from the origin tile, so
 * the result is one bucket applied to every vertex: all four tiles of a 2x2 always match.
 *
 * Only tiles that belong to this building count (their `multiTileOrigin` is `primary`); a neighbouring house with low
 * hp inside the bounding box does not scorch it.
 */
export function footprintDamageBucket(tiles: Tile[][], primary: Tile, w: number, h: number): DamageBucket {
  let worst = damageBucket(primary.hp, primary.maxHp);
  if (worst === 2 || w * h <= 1) return worst;
  for (let dy = 0; dy < h; dy++) {
    const row = tiles[primary.y + dy];
    if (!row) continue;
    for (let dx = 0; dx < w; dx++) {
      const t = row[primary.x + dx];
      if (!t || t === primary) continue;
      const o = t.multiTileOrigin;
      if (!o || o.x !== primary.x || o.y !== primary.y) continue;
      const b = damageBucket(t.hp, t.maxHp);
      if (b > worst) {
        worst = b;
        if (worst === 2) return worst;
      }
    }
  }
  return worst;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* The tint                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------- */

/** Vertex colours in this renderer are LINEAR 0..1 floats (THREE.Color converts hex from sRGB when it parses it). */
function srgb8ToLinear(v8: number): number {
  const c = v8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** The soot-brown the walls are pulled toward: `#3a2a20`, converted to linear exactly as `rgb('#3a2a20')` would. */
export const SCORCH_LINEAR: Readonly<RGB> = [srgb8ToLinear(0x3a), srgb8ToLinear(0x2a), srgb8ToLinear(0x20)];

/** Bucket 1 multiplies the colour by 0.8, then mixes in 25% scorch; bucket 2 multiplies by 0.6, then 45%. */
const DARKEN: readonly number[] = [1, 0.8, 0.6];
const SCORCH_MIX: readonly number[] = [0, 0.25, 0.45];
/** `(c * darken) * (1 - mix) + scorch * mix` folded into `c * MUL[b] + ADD[b][channel]`, so the loop is two ops a channel. */
const MUL: readonly number[] = [1, DARKEN[1] * (1 - SCORCH_MIX[1]), DARKEN[2] * (1 - SCORCH_MIX[2])];
const ADD_R: readonly number[] = [0, SCORCH_LINEAR[0] * SCORCH_MIX[1], SCORCH_LINEAR[0] * SCORCH_MIX[2]];
const ADD_G: readonly number[] = [0, SCORCH_LINEAR[1] * SCORCH_MIX[1], SCORCH_LINEAR[1] * SCORCH_MIX[2]];
const ADD_B: readonly number[] = [0, SCORCH_LINEAR[2] * SCORCH_MIX[1], SCORCH_LINEAR[2] * SCORCH_MIX[2]];

/**
 * Writes the tinted `src` into `out` and returns `out` (no allocation; `out` may be `src`). Bucket 0 copies the colour.
 *
 * Note for the curious: the scorch colour is not black, so a colour that is already darker than the scorch (below
 * about 3% linear, sRGB ~0.19: black glass, tar) is nudged UP toward the brown rather than down. Nothing ever ends
 * above the larger of its old value and the scorch, and for any realistic wall or roof colour each bucket is darker
 * than the one before it.
 */
export function tintInto(out: RGB, src: ArrayLike<number>, bucket: DamageBucket): RGB {
  const r = src[0], g = src[1], b = src[2];
  const m = MUL[bucket];
  out[0] = r * m + ADD_R[bucket];
  out[1] = g * m + ADD_G[bucket];
  out[2] = b * m + ADD_B[bucket];
  return out;
}

/** The allocating form. Bucket 0 returns the very same array, untouched. */
export function applyDamageTint(color: RGB, bucket: DamageBucket): RGB {
  if (bucket === 0) return color;
  return tintInto([0, 0, 0], color, bucket);
}

/**
 * Tints vertices [v0, v1) of a colour stream in place (`col` is xyz-interleaved, one `emis` entry a vertex).
 * A vertex whose emissive value is above zero is a lit window, lamp or sign: it is skipped, so the glow keeps its
 * colour and a damaged building does not lose the lights its owner is still paying for (the lit look is the job of
 * the existing 45% `damaged` flag, which dims them).
 */
export function tintColourRange(col: Float64Array, emis: Float64Array, v0: number, v1: number, bucket: DamageBucket): void {
  if (bucket === 0) return;
  const end = Math.min(v1, emis.length, Math.floor(col.length / 3));
  const m = MUL[bucket], ar = ADD_R[bucket], ag = ADD_G[bucket], ab = ADD_B[bucket];
  for (let v = v0 < 0 ? 0 : v0; v < end; v++) {
    if (emis[v] > 0) continue;
    const i = v * 3;
    col[i] = col[i] * m + ar;
    col[i + 1] = col[i + 1] * m + ag;
    col[i + 2] = col[i + 2] * m + ab;
  }
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Tinting what one lot just emitted                                                                              */
/* ------------------------------------------------------------------------------------------------------------- */

/** The four building layers a lot draws into plus optional tree LOD batches (so wind-weight `aEmis` never blocks scorched tree tinting). */
export interface TintBatches {
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  treeNear?: GeoBatch;
  treeFar?: GeoBatch;
}

/** Tints all vertices [v0, v1) regardless of `aEmis` (used on tree batches where `aEmis` encodes wind sway). */
function tintColourRangeAll(col: Float64Array, v0: number, v1: number, bucket: DamageBucket): void {
  if (bucket === 0) return;
  const end = Math.min(v1, Math.floor(col.length / 3));
  const m = MUL[bucket], ar = ADD_R[bucket], ag = ADD_G[bucket], ab = ADD_B[bucket];
  for (let v = v0 < 0 ? 0 : v0; v < end; v++) {
    const i = v * 3;
    col[i] = col[i] * m + ar;
    col[i + 1] = col[i + 1] * m + ag;
    col[i + 2] = col[i + 2] * m + ab;
  }
}

/**
 * Remembers how many vertices each building layer holds (the core mesh and its near/far LOD children, 12+2 numbers), so
 * everything the lot emits after this call can be found again. The chunk builder appends lot after lot into shared
 * batches, so "this building's vertices" is just the tail past this mark.
 */
export function markTintBatches(b: TintBatches): number[] {
  const out: number[] = [];
  for (const g of [b.s, b.e, b.g, b.m]) out.push(g.vertexCount, g.lodNear ? g.lodNear.vertexCount : 0, g.lodFar ? g.lodFar.vertexCount : 0);
  out.push(b.treeNear ? b.treeNear.vertexCount : 0, b.treeFar ? b.treeFar.vertexCount : 0);
  return out;
}

function tintTail(g: GeoBatch, from: number, bucket: DamageBucket): void {
  const n = g.vertexCount;
  // `col` / `emis` are live views onto the batch's own buffers: fetched fresh, used at once, never kept across an append
  if (n > from) tintColourRange(g.col, g.emis, from, n, bucket);
}

/**
 * Tints every vertex emitted since `marks` (see `markTintBatches`) in all four layers and their LOD children, except
 * vertices that glow. The near/far LOD copies must be tinted too: they are what the player sees at those zooms.
 */
export function tintBatchesSince(b: TintBatches, marks: readonly number[], bucket: DamageBucket): void {
  if (bucket === 0) return;
  const layers = [b.s, b.e, b.g, b.m];
  for (let i = 0; i < layers.length; i++) {
    const g = layers[i];
    tintTail(g, marks[i * 3], bucket);
    if (g.lodNear) tintTail(g.lodNear, marks[i * 3 + 1], bucket);
    if (g.lodFar) tintTail(g.lodFar, marks[i * 3 + 2], bucket);
  }
  const tnFrom = marks[12] ?? 0;
  if (b.treeNear && b.treeNear.vertexCount > tnFrom) tintColourRangeAll(b.treeNear.col, tnFrom, b.treeNear.vertexCount, bucket);
  const tfFrom = marks[13] ?? 0;
  if (b.treeFar && b.treeFar.vertexCount > tfFrom) tintColourRangeAll(b.treeFar.col, tfFrom, b.treeFar.vertexCount, bucket);
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Knowing when to rebuild                                                                                        */
/* ------------------------------------------------------------------------------------------------------------- */

/** Index of the renderer chunk that contains tile (x, y): the same row-major grid `renderer3d.ts` queues chunks on. */
export function chunkIndexOfTile(x: number, y: number): number {
  return Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK);
}

/**
 * Remembers the last bucket seen per tile, so a sim hook that only knows the CURRENT hp (a siege hit that has already
 * subtracted its damage) can still tell whether this hit crossed a boundary:
 *
 *     if (tracker.update(tile.x, tile.y, tile.hp, tile.maxHp)) ctx.markTileDirty?.(tile.x, tile.y, false);
 *
 * A tile never seen before counts as bucket 0, so a first sighting at full health is not a change and a first sighting
 * of an already-ruined tile is. Tiles back at full health are dropped from the map, so it only ever holds the damaged
 * ones.
 *
 * Prefer the stateless `bucketCrossed(hpBefore, hpAfter, maxHp)` wherever the hook can see the hp from before the
 * write: it cannot go stale. The tracker is only as good as the writers that feed it, and every other place that sets
 * `tile.hp` (a repair crew, a rebuild at full health, undo) is invisible to it. If it is fed from some writers but not
 * others, its remembered bucket drifts and a later crossing can be reported as "no change". That costs a few seconds
 * of delay, not a wrong picture, because the renderer's signature scan finds the drift on its own (see the file
 * header), but it is the reason to pick one style per feature and not mix them.
 */
export class DamageBucketTracker {
  private readonly last = new Map<number, DamageBucket>();

  /** How many tiles are currently remembered as damaged. */
  get trackedCount(): number {
    return this.last.size;
  }

  /** Records the tile's bucket from `hp`/`maxHp`; true exactly when it differs from the one remembered before. */
  update(x: number, y: number, hp: number, maxHp: number): boolean {
    const key = y * MAP_SIZE + x;
    const prev = this.last.get(key) ?? 0;
    const next = damageBucket(hp, maxHp);
    if (next === prev) return false;
    if (next === 0) this.last.delete(key);
    else this.last.set(key, next);
    return true;
  }

  /** Drops what is remembered about a tile (it was demolished or turned to ruins). */
  forget(x: number, y: number): void {
    this.last.delete(y * MAP_SIZE + x);
  }

  clear(): void {
    this.last.clear();
  }
}
