/**
 * Sculpt brushes for the Pantheon & Earth toolbar: river carve, cliff, beach and smooth.
 *
 * Pure (no DOM, no engine, no randomness): each brush reads and writes `tiles` and reports exactly which tiles it
 * changed, so the caller marks only those dirty and the 3D renderer rebuilds only the chunks they sit in.
 *
 * Shared rules for every brush
 *   - Stays inside the map: tiles outside 0..MAP_SIZE-1 are never read or written.
 *   - Leaves alone, and counts as `skipped`, any tile that carries a building, road, bridge, rail, tunnel or
 *     elevated deck (only empty ground and unclaimed ruins are shaped), and lava. Another civ's town is therefore
 *     never touched; this is stricter than raise/lower land, which tear structures down.
 *   - Strength (0..1) is how hard the brush works, radius (1..MAX_BRUSH_RADIUS) how wide. A tile's weight falls
 *     off from 1 at the stroke to 0 at the radius, and strokes use the strongest weight (they do not stack).
 *   - Elevation stays 0..4 and each tile's terrain is settled to match its new elevation, like the other tools.
 */
import { Coord, ElevationLevel, MAP_SIZE, Tile, ToolId } from '../types.ts';
import { clearFishNode } from './fishing.ts';

export type BrushKind = 'river' | 'cliff' | 'beach' | 'smooth';

export const MIN_BRUSH_RADIUS = 1;
export const MAX_BRUSH_RADIUS = 8;
export const DEFAULT_BRUSH_RADIUS = 3;
export const DEFAULT_BRUSH_STRENGTH = 0.6;
/** Chunk edge in tiles. Must equal `CHUNK` in render3d/coords3d.ts (a test pins that). */
export const BRUSH_CHUNK_TILES = 16;
const CHUNKS_PER_SIDE = MAP_SIZE / BRUSH_CHUNK_TILES;

export interface BrushParams {
  radius: number;
  strength: number;
  /**
   * Extra tiles the beach brush must leave alone, counted as `skipped` like a building (wonders, deep water ...).
   * Used by the Paint Beach tool (sim/waterfront.ts `paintBeach`); the other brushes ignore it.
   */
  protect?: (t: Tile) => boolean;
  /** Beach brush only: stop after this many tiles have changed (a gold budget for the Paint Beach tool). */
  maxChanged?: number;
}

export interface BrushWorld {
  tiles: Tile[][];
}

export interface BrushResult {
  /** Tiles whose elevation, terrain or resources changed. */
  changed: number;
  /** Tiles inside the brush that were left alone because something is built there (or lava). */
  skipped: number;
  /** Packed `y * MAP_SIZE + x` of every changed tile, ascending, no duplicates. */
  dirty: number[];
  /** Chunk indices (`cy * CHUNKS_PER_SIDE + cx`) the renderer must rebuild: chunks of dirty tiles plus a neighbour chunk
   *  where a dirty tile touches a chunk border. Ascending. */
  dirtyChunks: number[];
}

/** Which sculpt brush a toolbar tool is. */
export const SCULPT_TOOL_KIND: Readonly<Record<string, BrushKind>> = {
  sculpt_river: 'river',
  sculpt_cliff: 'cliff',
  sculpt_beach: 'beach',
  sculpt_smooth: 'smooth',
};

export function isSculptTool(tool: ToolId): boolean {
  return Object.prototype.hasOwnProperty.call(SCULPT_TOOL_KIND, tool);
}

export function clampBrushRadius(r: number): number {
  if (!Number.isFinite(r)) return DEFAULT_BRUSH_RADIUS;
  return Math.max(MIN_BRUSH_RADIUS, Math.min(MAX_BRUSH_RADIUS, Math.round(r)));
}

export function clampBrushStrength(s: number): number {
  if (!Number.isFinite(s)) return DEFAULT_BRUSH_STRENGTH;
  return Math.max(0.05, Math.min(1, s));
}

const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;

/** Straight stroke between two tiles, one centre per tile step (at most `limit`). */
export function strokeCentres(start: Coord, end: Coord, limit = 96): Coord[] {
  const out: Coord[] = [];
  const steps = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y), 1);
  for (let i = 0; i <= steps && out.length < limit; i++) {
    const x = Math.round(start.x + ((end.x - start.x) * i) / steps);
    const y = Math.round(start.y + ((end.y - start.y) * i) / steps);
    if (inBounds(x, y) && (out.length === 0 || out[out.length - 1].x !== x || out[out.length - 1].y !== y)) {
      out.push({ x, y });
    }
  }
  return out;
}

/** Strongest weight (0..1) per tile within `radius` of any centre, keyed by packed tile index. */
function weightMap(centres: ReadonlyArray<Coord>, radius: number): Map<number, number> {
  const out = new Map<number, number>();
  const reach = radius + 0.5;
  const r = Math.ceil(reach);
  for (const c of centres) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = c.x + dx;
        const y = c.y + dy;
        if (!inBounds(x, y)) continue;
        const d = Math.hypot(dx, dy);
        if (d > reach) continue;
        const w = Math.max(0.0001, 1 - d / reach);
        const key = y * MAP_SIZE + x;
        const prev = out.get(key);
        if (prev === undefined || w > prev) out.set(key, w);
      }
    }
  }
  return out;
}

/** Every tile a stroke can touch (the brush disc around each centre), packed and ascending. */
export function brushFootprint(centres: ReadonlyArray<Coord>, radius: number): number[] {
  return [...weightMap(centres, clampBrushRadius(radius)).keys()].sort((a, b) => a - b);
}

/** A short key for a sorted footprint, so the engine can tell that the tiles it is asked to apply are the ones it previewed. */
export function sculptFootprintKey(packed: ReadonlyArray<number>): string {
  let sum = 0;
  for (const p of packed) sum = (sum * 31 + p) % 1000003;
  return `${packed.length}:${packed[0]}:${packed[packed.length - 1]}:${sum}`;
}

/** The footprint plus its 4-neighbours: everything a brush may write (river banks flag waterfalls one tile out). */
export function brushScope(footprint: ReadonlyArray<number>): number[] {
  const seen = new Set<number>();
  for (const p of footprint) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    seen.add(p);
    if (x > 0) seen.add(p - 1);
    if (x < MAP_SIZE - 1) seen.add(p + 1);
    if (y > 0) seen.add(p - MAP_SIZE);
    if (y < MAP_SIZE - 1) seen.add(p + MAP_SIZE);
  }
  return [...seen].sort((a, b) => a - b);
}

/** Chunks to rebuild for a set of changed tiles: each tile's chunk, plus the neighbour chunk across a shared border. */
export function dirtyChunksOf(dirty: ReadonlyArray<number>): number[] {
  const seen = new Set<number>();
  for (const p of dirty) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    const x0 = Math.floor(Math.max(0, x - 1) / BRUSH_CHUNK_TILES);
    const x1 = Math.floor(Math.min(MAP_SIZE - 1, x + 1) / BRUSH_CHUNK_TILES);
    const y0 = Math.floor(Math.max(0, y - 1) / BRUSH_CHUNK_TILES);
    const y1 = Math.floor(Math.min(MAP_SIZE - 1, y + 1) / BRUSH_CHUNK_TILES);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) seen.add(cy * CHUNKS_PER_SIDE + cx);
  }
  return [...seen].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------------------------------------------
// Tile rules
// ---------------------------------------------------------------------------------------------------------------

/** True when the brush must not touch this tile. */
export function isBrushProtected(t: Tile): boolean {
  if (t.terrain === 'lava') return true;
  if (t.structure !== 'none' && t.structure !== 'ruins') return true;
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube || t.bridgeKind) return true;
  return false;
}

function hash01(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1013904223;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** A compact fingerprint of everything a brush may change on a tile. */
function tileSig(t: Tile): string {
  return `${t.elevation}|${t.terrain}|${t.resourceNode}|${t.resourceAmount}|${t.hasWaterfall ? 1 : 0}|${t.zone}`;
}

/** Give a tile its new elevation and settle terrain, water, resources and zoning to match. */
function settle(t: Tile, elev: ElevationLevel): void {
  const prev = t.elevation;
  t.elevation = elev;
  t.hasWaterfall = undefined;
  if (elev === 0) {
    t.terrain = 'water';
    t.moisture = 100;
    t.watered = true;
    t.onFire = 0;
    t.plagueTimer = 0;
    t.resourceNode = 'none';
    t.resourceAmount = 0;
    if (t.zone !== 'none') {
      t.zone = 'none';
      t.zoneDensity = 1;
    }
    return;
  }
  // A fish shoal is shallow water: land of any height, even one tile of sand, takes it away.
  clearFishNode(t);
  if (elev === 1) {
    if (t.terrain === 'water' || t.terrain === 'deep_water') {
      t.terrain = 'sand';
      t.moisture = 55;
      t.fertility = 45;
      t.watered = true;
    } else if (t.terrain === 'hill' || t.terrain === 'mountain') {
      t.terrain = 'grass';
    }
    // Levelled land loses its rock and ore, and a coal seam goes with them: the generator puts seams on hills, mountains
    // and scorched rock, so flattening that ground takes the seam away too. This also removes the rare guaranteed seam
    // that sits on plain grass beside a capital when no hill is in reach; the player chose to level that tile.
    if (t.resourceNode === 'stone' || t.resourceNode === 'gold_ore' || t.resourceNode === 'coal') {
      t.resourceNode = 'none';
      t.resourceAmount = 0;
    }
    // An oil field sits on lowland, so levelling lowland keeps it (it is not rock or ore).
    return;
  }
  if (elev === 2) {
    if (t.terrain !== 'lava') t.terrain = 'hill';
    // Raising lowland to a hill buries the oil field: the generator puts fields on lowland only.
    if (t.resourceNode === 'oil') {
      t.resourceNode = 'none';
      t.resourceAmount = 0;
    }
    if (t.resourceNode === 'none' && prev !== 2 && hash01(t.x, t.y) < 0.5) {
      t.resourceNode = hash01(t.y, t.x) < 0.3 ? 'gold_ore' : 'stone';
      t.resourceAmount = 110;
    }
    return;
  }
  t.terrain = 'mountain';
  if (t.resourceNode !== 'stone' && t.resourceNode !== 'gold_ore') {
    t.resourceNode = hash01(t.y, t.x) < 0.3 ? 'gold_ore' : 'stone';
    t.resourceAmount = 150;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The brushes
// ---------------------------------------------------------------------------------------------------------------

const clampElev = (e: number): ElevationLevel => Math.max(0, Math.min(4, Math.round(e))) as ElevationLevel;

interface Ctx {
  tiles: Tile[][];
  /** Elevation before this stroke, indexed by packed tile (only the stroke's box is filled). */
  elev0: Int8Array;
  weights: Map<number, number>;
  centres: ReadonlyArray<Coord>;
  radius: number;
  strength: number;
  touched: Set<number>;
  skipped: Set<number>;
  protect?: (t: Tile) => boolean;
  maxChanged?: number;
}

function e0(ctx: Ctx, x: number, y: number): number {
  return ctx.elev0[y * MAP_SIZE + x];
}

function smoothBrush(ctx: Ctx): void {
  for (const [p, w] of ctx.weights) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    const t = ctx.tiles[y][x];
    if (isBrushProtected(t)) {
      ctx.skipped.add(p);
      continue;
    }
    const cur = e0(ctx, x, y);
    let sum = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(nx, ny)) continue;
        sum += e0(ctx, nx, ny);
        n++;
      }
    }
    const delta = sum / n - cur;
    const k = Math.min(1, w * ctx.strength * 1.4);
    let next = clampElev(cur + delta * k);
    // Smoothing never turns land into sea or the reverse; the beach and river brushes own the shoreline.
    if (cur > 0 && next < 1) next = 1;
    if (cur === 0) next = 0;
    // [review-fix] A single-level step is as smooth as whole levels get, so the plain average above leaves foothills
    // alone (a hard stroke changed nothing and still looked like it had worked). At high strength the brush also rounds
    // the corners of a step: one level up in a concave notch, one level down on a convex nose, but only where that
    // strictly lowers the tile's roughness against its eight neighbours (judged on the live ground, tile by tile, so the
    // total roughness can only fall and repeated strokes still come to rest).
    if (next === cur && cur > 0 && ctx.strength >= 0.85 && w >= 0.3) {
      const live = ctx.tiles[y][x].elevation;
      let mean = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || !inBounds(x + dx, y + dy)) continue;
          mean += ctx.tiles[y + dy][x + dx].elevation;
          count++;
        }
      }
      mean /= Math.max(1, count);
      const dir = mean > live + 0.1 ? 1 : mean < live - 0.1 ? -1 : 0;
      const cand = live + dir;
      if (dir !== 0 && cand >= 1 && cand <= 4) {
        let rough = 0;
        let roughCand = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx === 0 && dy === 0) || !inBounds(x + dx, y + dy)) continue;
            const ne = ctx.tiles[y + dy][x + dx].elevation;
            rough += Math.abs(live - ne);
            roughCand += Math.abs(cand - ne);
          }
        }
        if (roughCand < rough) next = cand as ElevationLevel;
      }
    }
    if (next !== ctx.tiles[y][x].elevation) {
      settle(t, next);
      ctx.touched.add(p);
    }
  }
}

function beachBrush(ctx: Ctx): void {
  const near = (x: number, y: number, r: number, wantWater: boolean): boolean => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(nx, ny) || Math.hypot(dx, dy) > r) continue;
        if (wantWater ? e0(ctx, nx, ny) === 0 : e0(ctx, nx, ny) >= 1) return true;
      }
    }
    return false;
  };
  for (const [p, w] of ctx.weights) {
    // Strength decides how far from the stroke the beach reaches: full strength fills the whole brush.
    if (w < 1 - ctx.strength) continue;
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    const t = ctx.tiles[y][x];
    const cur = e0(ctx, x, y);
    if (cur >= 3) continue;
    if (isBrushProtected(t) || ctx.protect?.(t)) {
      ctx.skipped.add(p);
      continue;
    }
    if (ctx.maxChanged !== undefined && ctx.touched.size >= ctx.maxChanged) break;
    if (cur === 0) {
      if (t.terrain === 'deep_water') {
        if (near(x, y, 2, false)) {
          t.terrain = 'water';
          ctx.touched.add(p);
        }
        continue;
      }
      // Shallows next to land fill in as sand, one tile out per stroke at most.
      const landNeighbour =
        (x > 0 && e0(ctx, x - 1, y) >= 1) ||
        (x < MAP_SIZE - 1 && e0(ctx, x + 1, y) >= 1) ||
        (y > 0 && e0(ctx, x, y - 1) >= 1) ||
        (y < MAP_SIZE - 1 && e0(ctx, x, y + 1) >= 1);
      if (landNeighbour && w * ctx.strength >= 0.3) {
        settle(t, 1);
        t.terrain = 'sand';
        ctx.touched.add(p);
      }
      continue;
    }
    // Land within three tiles of water becomes beach sand at the beach level.
    if (!near(x, y, 3, true)) continue;
    if (cur === 1 && t.terrain === 'sand' && t.resourceNode === 'none') continue;
    if (cur !== 1) settle(t, 1);
    t.terrain = 'sand';
    t.resourceNode = 'none';
    t.resourceAmount = 0;
    t.moisture = Math.max(t.moisture, 55);
    t.fertility = Math.min(t.fertility, 35);
    t.onFire = 0;
    ctx.touched.add(p);
  }
}

function cliffBrush(ctx: Ctx): void {
  const step = 1 + Math.round(ctx.strength * 2);
  let sum = 0;
  for (const c of ctx.centres) sum += e0(ctx, c.x, c.y);
  const ref = Math.round(sum / ctx.centres.length);
  const target = Math.min(4, ref + step);
  const single = ctx.centres.length === 1;
  for (const [p] of ctx.weights) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    // Which side of the stroke is this tile on? Left of the drag direction rises; a single click raises a mesa.
    let onLeft = single;
    if (!single) {
      let bestD = Infinity;
      let side = 0;
      for (let i = 0; i + 1 < ctx.centres.length; i++) {
        const a = ctx.centres[i];
        const b = ctx.centres[i + 1];
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const len2 = vx * vx + vy * vy;
        const u = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / len2));
        const d = Math.hypot(x - (a.x + vx * u), y - (a.y + vy * u));
        if (d < bestD) {
          bestD = d;
          side = (vx * (y - a.y) - vy * (x - a.x)) / Math.sqrt(len2);
        }
      }
      onLeft = side > 0.75;
    }
    if (!onLeft) continue;
    const t = ctx.tiles[y][x];
    if (isBrushProtected(t)) {
      ctx.skipped.add(p);
      continue;
    }
    const cur = e0(ctx, x, y);
    if (cur >= target) continue;
    settle(t, target as ElevationLevel);
    ctx.touched.add(p);
  }
}

function riverBrush(ctx: Ctx): void {
  const halfW = ctx.radius * 0.5;
  const reach = ctx.radius + 0.5;
  const carved: number[] = [];
  const nSeg = ctx.centres.length - 1;
  // [review-fix] The channel is no longer a ruler-straight band of constant width: its centreline wobbles gently from side
  // to side (a seeded wobble: the same stroke always digs the same river, so a second pass changes nothing), the width
  // tapers to a point at both ends, the edges are slightly ragged, and the middle is deep at the default strength.
  const cum: number[] = [0];
  for (let i = 0; i < nSeg; i++) {
    cum.push(cum[i] + Math.hypot(ctx.centres[i + 1].x - ctx.centres[i].x, ctx.centres[i + 1].y - ctx.centres[i].y));
  }
  const total = cum[cum.length - 1];
  const seed = hash01(ctx.centres[0].x, ctx.centres[0].y);
  const ph1 = seed * Math.PI * 2;
  const ph2 = hash01(ctx.centres[0].y + 17, ctx.centres[0].x + 5) * Math.PI * 2;
  const amp = Math.min(1.4, 0.4 * halfW + 0.45, Math.max(0.2, reach - halfW - 0.6));
  const wob = (sPos: number): number => amp * (0.65 * Math.sin(sPos / (2.6 + halfW * 0.45) + ph1) + 0.35 * Math.sin(sPos / (1.5 + halfW * 0.25) + ph2));
  const capLen = Math.min(total * 0.5, Math.max(2, ctx.radius * 1.3));
  const taper = (sPos: number): number => {
    if (total <= 0 || capLen <= 0) return 1;
    const e = Math.max(0, Math.min(1, Math.min(sPos, total - sPos) / capLen));
    return 0.3 + 0.7 * (e * e * (3 - 2 * e));
  };
  /** Nearest point on the stroke: distance, arc position, signed sideways offset and how far past an end the tile lies. */
  const locate = (x: number, y: number): { d: number; s: number; lat: number; over: number } => {
    if (nSeg === 0) return { d: Math.hypot(x - ctx.centres[0].x, y - ctx.centres[0].y), s: 0, lat: 0, over: 0 };
    let best = Infinity;
    let out = { d: Infinity, s: 0, lat: 0, over: 0 };
    for (let i = 0; i < nSeg; i++) {
      const a = ctx.centres[i];
      const b = ctx.centres[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const len = Math.hypot(vx, vy);
      const raw = len === 0 ? 0 : ((x - a.x) * vx + (y - a.y) * vy) / (len * len);
      const u = Math.max(0, Math.min(1, raw));
      const d = Math.hypot(x - (a.x + vx * u), y - (a.y + vy * u));
      if (d < best) {
        best = d;
        const over = i === 0 && raw < 0 ? -raw * len : i === nSeg - 1 && raw > 1 ? (raw - 1) * len : 0;
        out = { d, s: cum[i] + u * len, lat: len === 0 ? 0 : (vx * (y - a.y) - vy * (x - a.x)) / len, over };
      }
    }
    return out;
  };
  const deepCore = ctx.strength >= 0.45 && halfW >= 1.0;
  for (const [p] of ctx.weights) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    const t = ctx.tiles[y][x];
    const loc = locate(x, y);
    if (loc.d > reach) continue;
    const ragged = (hash01(x * 3 + 1, y * 5 + 2) - 0.5) * 0.16;
    const limit = halfW * taper(loc.s) + 0.5 + ragged;
    const dEff = Math.hypot(loc.lat - wob(loc.s), loc.over);
    if (isBrushProtected(t)) {
      ctx.skipped.add(p);
      continue;
    }
    const cur = e0(ctx, x, y);
    if (dEff <= limit) {
      if (cur !== 0) settle(t, 0);
      if (deepCore && dEff <= Math.max(0.6, (limit - 0.5) * 0.55)) {
        t.terrain = 'deep_water';
        clearFishNode(t); // a shoal needs shallow water; the deep channel has none
      }
      ctx.touched.add(p);
      carved.push(p);
    } else if (cur >= 2) {
      // Grade the banks down toward the water, more the harder the brush works and the closer to the channel.
      const bw = 1 - (dEff - limit) / Math.max(0.0001, reach - limit);
      const drop = Math.round((cur - 1) * ctx.strength * Math.max(0, bw));
      if (drop > 0) {
        settle(t, clampElev(cur - drop));
        ctx.touched.add(p);
      }
    }
  }
  // [review-fix] Clean-up: a speck of land of up to four tiles left floating inside the new water (or a wide stroke's
  // leftovers beside it) is not a place anyone can build on and reads as a glitch, so it is drowned too.
  const isCarved = new Set(carved);
  const seen = new Set<number>();
  // Everything a brush may write: its footprint plus the ring of 4-neighbours (the engine's undo covers the same ring).
  const inScope = (q: number): boolean => {
    if (ctx.weights.has(q)) return true;
    const qx = q % MAP_SIZE;
    return (qx > 0 && ctx.weights.has(q - 1)) || (qx < MAP_SIZE - 1 && ctx.weights.has(q + 1)) || ctx.weights.has(q - MAP_SIZE) || ctx.weights.has(q + MAP_SIZE);
  };
  const candidates = new Set<number>(ctx.weights.keys());
  for (const p of carved) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (inBounds(x + dx, y + dy)) candidates.add((y + dy) * MAP_SIZE + x + dx);
  }
  for (const p of candidates) {
    if (seen.has(p)) continue;
    const px = p % MAP_SIZE;
    const py = (p - px) / MAP_SIZE;
    const pt = ctx.tiles[py][px];
    if (pt.elevation === 0 || isBrushProtected(pt)) continue;
    const comp: number[] = [];
    const stack = [p];
    seen.add(p);
    let ok = true;
    let touchesCarved = false;
    while (stack.length > 0 && ok) {
      const q = stack.pop() as number;
      comp.push(q);
      if (comp.length > 4) {
        ok = false;
        break;
      }
      const qx = q % MAP_SIZE;
      const qy = (q - qx) / MAP_SIZE;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = qx + dx;
        const ny = qy + dy;
        if (!inBounds(nx, ny)) continue;
        const nq = ny * MAP_SIZE + nx;
        if (isCarved.has(nq)) {
          touchesCarved = true;
          continue;
        }
        const nt = ctx.tiles[ny][nx];
        if (nt.elevation === 0) continue;
        // Land that leaves the brush (or is built on) is part of something bigger: leave this speck alone.
        if (!inScope(nq) || isBrushProtected(nt)) {
          ok = false;
          break;
        }
        if (!seen.has(nq)) {
          seen.add(nq);
          stack.push(nq);
        }
      }
    }
    if (ok && touchesCarved && comp.length <= 4) {
      for (const q of comp) {
        const qx = q % MAP_SIZE;
        settle(ctx.tiles[(q - qx) / MAP_SIZE][qx], 0);
        ctx.touched.add(q);
        isCarved.add(q);
        carved.push(q);
      }
    }
  }
  // Banks beside the new water: green and fertile at the water's edge, and a waterfall where a cliff drops into it.
  for (const p of carved) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const q = ny * MAP_SIZE + nx;
      if (isCarved.has(q)) continue;
      const nt = ctx.tiles[ny][nx];
      if (isBrushProtected(nt) || nt.elevation === 0) continue;
      if (nt.elevation >= 2) {
        if (!nt.hasWaterfall) {
          nt.hasWaterfall = true;
          ctx.touched.add(q);
        }
      } else if (nt.terrain === 'grass') {
        nt.terrain = 'fertile';
        nt.fertility = Math.max(nt.fertility, 80);
        nt.moisture = Math.max(nt.moisture, 70);
        ctx.touched.add(q);
      }
    }
  }
}

/**
 * Apply one brush along a stroke (one or more centres). Returns what changed. Mutates `world.tiles`.
 * `centres` are clamped to the map; an empty stroke changes nothing.
 */
export function applySculptBrush(
  world: BrushWorld,
  kind: BrushKind,
  centres: ReadonlyArray<Coord>,
  params: BrushParams
): BrushResult {
  const radius = clampBrushRadius(params.radius);
  const strength = clampBrushStrength(params.strength);
  const valid = centres.filter((c) => inBounds(c.x, c.y));
  if (valid.length === 0) return { changed: 0, skipped: 0, dirty: [], dirtyChunks: [] };

  const weights = weightMap(valid, radius);
  const elev0 = new Int8Array(MAP_SIZE * MAP_SIZE);
  // Snapshot the stroke's box plus a two-tile margin: every brush reads neighbours from the state before the stroke.
  let minX = MAP_SIZE;
  let minY = MAP_SIZE;
  let maxX = 0;
  let maxY = 0;
  for (const p of weights.keys()) {
    const x = p % MAP_SIZE;
    const y = (p - x) / MAP_SIZE;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  minX = Math.max(0, minX - 3);
  minY = Math.max(0, minY - 3);
  maxX = Math.min(MAP_SIZE - 1, maxX + 3);
  maxY = Math.min(MAP_SIZE - 1, maxY + 3);
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) elev0[y * MAP_SIZE + x] = world.tiles[y][x].elevation;

  const before = new Map<number, string>();
  const snapshotSig = (p: number): void => {
    if (before.has(p)) return;
    const x = p % MAP_SIZE;
    before.set(p, tileSig(world.tiles[(p - x) / MAP_SIZE][x]));
  };
  // River banks flag waterfalls one tile beyond the disc, so the signature snapshot covers that ring too.
  for (const p of brushScope([...weights.keys()])) snapshotSig(p);

  const ctx: Ctx = {
    tiles: world.tiles,
    elev0,
    weights,
    centres: valid,
    radius,
    strength,
    touched: new Set<number>(),
    skipped: new Set<number>(),
    protect: kind === 'beach' ? params.protect : undefined,
    maxChanged: kind === 'beach' ? params.maxChanged : undefined,
  };
  if (kind === 'smooth') smoothBrush(ctx);
  else if (kind === 'beach') beachBrush(ctx);
  else if (kind === 'cliff') cliffBrush(ctx);
  else riverBrush(ctx);

  const dirty: number[] = [];
  for (const p of ctx.touched) {
    const x = p % MAP_SIZE;
    const sig = tileSig(world.tiles[(p - x) / MAP_SIZE][x]);
    if (sig !== before.get(p)) dirty.push(p);
  }
  dirty.sort((a, b) => a - b);
  return { changed: dirty.length, skipped: ctx.skipped.size, dirty, dirtyChunks: dirtyChunksOf(dirty) };
}
