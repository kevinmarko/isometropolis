// [feat-terrain-combat] Task 2.3 (Agent C): narrow passes, cached per 16×16 chunk.
//
// A land tile's score is 1 - (passable land neighbours of 8) / 8, so a 1-wide pass between water scores 0.75 and open
// ground 0. Off-map neighbours count as impassable. "Passable land" is `isPassableLandTile` (the sim's own army-march
// rule: not water, lava, canal or mountain, bridges and roads excepted).
//
// The cache lives in a WeakMap keyed by the world, never on WorldState, so it is not saved and a loaded world starts
// empty. A tile's score reads its neighbours, so whoever changes terrain or structures must call
// `invalidateChokepoints(ctx, dirtyChunksOf(dirty))` (that helper already adds the neighbour chunk across a border).
import { MAP_SIZE, type Coord, type Tile, type WorldContext } from '../../types.ts';
import { BRUSH_CHUNK_TILES } from '../terraformBrushes.ts';
import { isPassableLandTile } from '../aiRivalry.ts';
import { CHOKEPOINT_MIN_SCORE } from './terrainCombatConfig.ts';

const CHUNKS_PER_SIDE = MAP_SIZE / BRUSH_CHUNK_TILES;

interface ChokeCache {
  /** The tile grid the scores were computed from; a replaced grid (load, new map) drops the cache. */
  tilesRef: Tile[][];
  /** Score per `y * MAP_SIZE + x`. */
  scores: Float32Array;
  /** 1 when the chunk (`cy * CHUNKS_PER_SIDE + cx`) holds up-to-date scores. */
  valid: Uint8Array;
}

const caches = new WeakMap<WorldContext, ChokeCache>();

function cacheFor(ctx: WorldContext): ChokeCache {
  let c = caches.get(ctx);
  if (!c || c.tilesRef !== ctx.tiles) {
    c = {
      tilesRef: ctx.tiles,
      scores: new Float32Array(MAP_SIZE * MAP_SIZE),
      valid: new Uint8Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE),
    };
    caches.set(ctx, c);
  }
  return c;
}

function computeScore(tiles: Tile[][], x: number, y: number): number {
  const t = tiles[y]?.[x];
  if (!t || !isPassableLandTile(t)) return 0;
  let open = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const n = tiles[y + dy]?.[x + dx];
      if (n && isPassableLandTile(n)) open++;
    }
  }
  return 1 - open / 8;
}

function ensureChunk(ctx: WorldContext, c: ChokeCache, chunk: number): void {
  if (c.valid[chunk]) return;
  const cx = chunk % CHUNKS_PER_SIDE;
  const cy = (chunk - cx) / CHUNKS_PER_SIDE;
  const x0 = cx * BRUSH_CHUNK_TILES;
  const y0 = cy * BRUSH_CHUNK_TILES;
  for (let y = y0; y < y0 + BRUSH_CHUNK_TILES; y++) {
    for (let x = x0; x < x0 + BRUSH_CHUNK_TILES; x++) c.scores[y * MAP_SIZE + x] = computeScore(ctx.tiles, x, y);
  }
  c.valid[chunk] = 1;
}

/** 1 - (passable land neighbours of 8) / 8 for a land tile; 0 for water or off-map. Cached. */
export function chokepointScore(ctx: WorldContext, x: number, y: number): number {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return 0;
  const c = cacheFor(ctx);
  const chunk = Math.floor(y / BRUSH_CHUNK_TILES) * CHUNKS_PER_SIDE + Math.floor(x / BRUSH_CHUNK_TILES);
  ensureChunk(ctx, c, chunk);
  return c.scores[y * MAP_SIZE + x];
}

/** Forget cached scores for these chunk indexes (from `dirtyChunksOf`), or for the whole map. */
export function invalidateChokepoints(ctx: WorldContext, dirtyChunks: readonly number[] | 'all'): void {
  const c = caches.get(ctx);
  if (!c) return;
  if (dirtyChunks === 'all') {
    c.valid.fill(0);
    return;
  }
  for (const chunk of dirtyChunks) if (chunk >= 0 && chunk < c.valid.length) c.valid[chunk] = 0;
}

/**
 * Forget the scores a change at tile (x, y) can affect: its own chunk, plus any neighbouring chunk when the tile sits
 * on a border (a score reads the 8 tiles around it). Allocation-free, so the engine can call it for every changed tile.
 */
export function invalidateChokepointTile(ctx: WorldContext, x: number, y: number): void {
  const c = caches.get(ctx);
  if (!c) return;
  const cx0 = Math.max(0, Math.floor((x - 1) / BRUSH_CHUNK_TILES));
  const cx1 = Math.min(CHUNKS_PER_SIDE - 1, Math.floor((x + 1) / BRUSH_CHUNK_TILES));
  const cy0 = Math.max(0, Math.floor((y - 1) / BRUSH_CHUNK_TILES));
  const cy1 = Math.min(CHUNKS_PER_SIDE - 1, Math.floor((y + 1) / BRUSH_CHUNK_TILES));
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) c.valid[cy * CHUNKS_PER_SIDE + cx] = 0;
}

/** Tiles the civ owns whose score is at least `minScore`. */
export function findChokepoints(ctx: WorldContext, civId: number, minScore = CHOKEPOINT_MIN_SCORE): Coord[] {
  const c = cacheFor(ctx);
  const out: Coord[] = [];
  for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      const chunk = cy * CHUNKS_PER_SIDE + cx;
      const x0 = cx * BRUSH_CHUNK_TILES;
      const y0 = cy * BRUSH_CHUNK_TILES;
      for (let y = y0; y < y0 + BRUSH_CHUNK_TILES; y++) {
        const row = ctx.tiles[y];
        for (let x = x0; x < x0 + BRUSH_CHUNK_TILES; x++) {
          if (row[x].ownerCivId !== civId) continue;
          ensureChunk(ctx, c, chunk); // only chunks that hold the civ's land are ever computed
          if (c.scores[y * MAP_SIZE + x] >= minScore) out.push({ x, y });
        }
      }
    }
  }
  return out;
}
