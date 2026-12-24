/**
 * Dynamic Mountain Streams & Cascading Waterfalls (Phase 4 B2).
 *
 * Deterministically traces multiple natural downhill mountain streams from highland ridges
 * (`elevation >= 3`) down topographic elevation gradients into rivers, lakes, coastal bays,
 * and impounded upland reservoirs (`reservoirDepth > 0`).
 *
 * Key guarantees:
 *  - Zero `Math.random()` — 100% deterministic from terrain topography and tile coordinates.
 *  - Capped cleanly (`MAX_MOUNTAIN_STREAMS = 8`) with spatial source & channel separation so
 *    whole-map triangle counts stay well inside `perfBudget.test.ts`.
 *  - Respects buildings, roads, zones, elevated decks, tunnels, and pads: routes around occupied
 *    tiles to the next-steepest unobstructed downhill path, or yields cleanly when blocked.
 *  - Emits cascading waterfall ribbons + white-water foam plunge pools wherever a stream drops
 *    across a steep cliff (`deltaElev >= 1`), with outward cliff clearance to prevent z-fighting,
 *    flowing vertex color/foam gradients, finite unit normals, and zero degenerate triangles.
 *  - Tracks per-chunk stream hashes so edits that invalidate/re-trace a stream report all
 *    affected chunks via `takeMountainStreamDirtyChunks()`.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { CHUNK, CHUNKS_PER_SIDE, ELEV_UNIT, WATER_Y, hash01, isWaterTile, tileBaseY } from '../coords3d.ts';
import { hypot2, hypot3, mix, rgb, shade, smoothPolyline, type GeoBatch, type RGB, type V3 } from '../geoKit.ts';
import { isNaturalTile, surfaceHeightSampler, tileShoreSdf } from '../terrainField.ts';
import { isReservoirTile, resolveReservoirSurfaceY } from './reservoir.ts';

/** Maximum number of dynamic mountain streams across a 256x256 map. */
export const MAX_MOUNTAIN_STREAMS = 8;
/** Minimum highland tile elevation for dynamic mountain stream sources. */
export const MIN_SOURCE_ELEVATION = 3;
/** Minimum Chebyshev distance (tiles) between kept mountain stream sources. */
export const MIN_SOURCE_SPACING = 10;
/** Minimum outward cliff clearance (world units) keeping waterfall sheets proud of cliff faces. */
export const WATERFALL_CLIFF_CLEARANCE = 0.055;

const MAX_TRACE_STEPS = 72;
const MAX_FLAT_RUN = 4;
const MAX_VALLEY_FLAT_RUN = 12;
const CELL_STRIDE = 4;

const CARDINALS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

const C_STREAM_BED: RGB = rgb('#3f8bb5');
const C_STREAM_AQUA: RGB = rgb('#6ec2de');
const C_RAPID_FOAM: RGB = rgb('#d9f3fa');
const C_FALL_CREST: RGB = rgb('#c2eef8');
const C_FALL_AQUA: RGB = rgb('#52b6d8');
const C_FALL_DEEP: RGB = rgb('#3c99c2');
const C_FALL_FOAM: RGB = rgb('#f2fbfe');
const C_FALL_WHITE: RGB = rgb('#ffffff');
const C_PLUNGE_RING: RGB = rgb('#bfe8f4');
const C_ROCK_WET: RGB = rgb('#5d686e');
const C_ROCK_MOSS: RGB = rgb('#5a7a52');

export interface WaterfallDrop {
  /** Upper crest tile coordinates [tx, ty]. */
  fromTile: [number, number];
  /** Lower foot tile coordinates [tx, ty] (land, water, or reservoir). */
  toTile: [number, number];
  /** Integer tile elevation drop (`fromElev - toElev`, always >= 1). */
  deltaElev: number;
  /** World-space crest center [x, y, z]. */
  crest: V3;
  /** World-space plunge pool center [x, y, z]. */
  plunge: V3;
  /** Unit horizontal outward flow direction [fx, fz]. */
  dir: [number, number];
  /** Vertical drop height in world units (`crest[1] - plunge[1]`). */
  dropH: number;
}

export interface MountainStream {
  /** Highland source tile [tx, ty] (elevation >= 3). */
  src: [number, number];
  /** Destination water or reservoir mouth tile [tx, ty]. */
  mouth: [number, number];
  /** World-space Y elevation of the mouth water surface at trace time (WATER_Y or reservoir surface Y). */
  mouthY: number;
  /** Ordered land tiles traversed from source to shore: [tx, ty, elevation, avgVertexH]. */
  tiles: Array<[number, number, number, number]>;
  /** Smooth surface-following 3D centerline points [x, y, z], monotonically non-increasing in Y. */
  pts: V3[];
  /** Per-segment steep rapid/cascade flag (`pts[i] -> pts[i + 1]`). */
  steep: boolean[];
  /** Steep cliff waterfall drops (`deltaElev >= 1`) emitted along this stream. */
  waterfalls: WaterfallDrop[];
}

interface MountainStreamCache {
  tiles: Tile[][];
  mesh: TerrainMeshCache;
  builtVersion: number;
  geoVersion: number;
  /** True if the map contained at least one highland tile (elevation >= MIN_SOURCE_ELEVATION) at trace time. */
  hasHighland: boolean;
  /** Fast signature of reservoir tiles/levels for empty-cache invalidation when a reservoir is added. */
  reservoirSig: number;
  streams: MountainStream[];
}

let streamCache: MountainStreamCache | null = null;
const dirtyChunks = new Set<number>();

/** Returns and clears chunk indices (`cy * CHUNKS_PER_SIDE + cx`) whose mountain stream geometry changed on re-trace. */
export function takeMountainStreamDirtyChunks(): number[] {
  if (dirtyChunks.size === 0) return [];
  const out = [...dirtyChunks];
  dirtyChunks.clear();
  return out;
}

/** True when a tile is untouched natural land eligible to carry a mountain stream. */
export function isStreamableHighlandTile(mesh: TerrainMeshCache, t: Tile | undefined): boolean {
  return Boolean(
    t &&
      !isWaterTile(t) &&
      !isReservoirTile(t) &&
      t.structure === 'none' &&
      t.zone === 'none' &&
      !t.elevatedDeck &&
      !t.isTunnel &&
      !t.tunnelTube &&
      t.terrain !== 'lava' &&
      t.terrain !== 'scorched' &&
      isNaturalTile(mesh, t)
  );
}

/** True when a tile is a valid water body mouth (ocean, river, lake, or impounded reservoir). */
function isStreamMouthTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (isWaterTile(t) && t.structure === 'none') return true;
  return isReservoirTile(t);
}

/** Average of the 4 raw vertex heights for tile `(x, y)` (in elevation units). */
function tileAvgH(mesh: TerrainMeshCache, x: number, y: number): number {
  const S = mesh.stride;
  const vh = mesh.vertexH;
  return (vh[y * S + x] + vh[y * S + x + 1] + vh[(y + 1) * S + x] + vh[(y + 1) * S + x + 1]) * 0.25;
}

/**
 * Pure deterministic mountain stream tracer over the map's highland topography (`elevation >= 3`).
 * Traces steepest available unobstructed downhill paths from highland ridges to water/reservoirs,
 * routing around buildings and roads cleanly, and extracts steep cliff waterfall drops (`deltaElev >= 1`).
 */
export function traceMountainStreams(tiles: Tile[][], mesh: TerrainMeshCache): MountainStream[] {
  const N = Math.min(MAP_SIZE, tiles.length);
  if (N < 6) return [];

  // 1. Collect deterministic ridge/highland source candidates: highest streamable tile (elev >= 3) per 4x4 cell.
  const candidates: Array<{ x: number; y: number; elev: number; h: number; tie: number }> = [];
  for (let cy = 2; cy < N - 2; cy += CELL_STRIDE) {
    const cyEnd = Math.min(N - 2, cy + CELL_STRIDE);
    for (let cx = 2; cx < N - 2; cx += CELL_STRIDE) {
      const cxEnd = Math.min(N - 2, cx + CELL_STRIDE);
      let bestX = -1, bestY = -1, bestElev = -1, bestH = -1, bestTie = -1;
      for (let y = cy; y < cyEnd; y++) {
        const row = tiles[y];
        if (!row) continue;
        for (let x = cx; x < cxEnd; x++) {
          const t = row[x];
          if (!t || t.elevation < MIN_SOURCE_ELEVATION || t.terrain === 'sand') continue;
          if (!isStreamableHighlandTile(mesh, t)) continue;
          const h = tileAvgH(mesh, x, y);
          const tie = hash01(x, y, 701);
          if (
            t.elevation > bestElev ||
            (t.elevation === bestElev && (h > bestH + 1e-5 || (Math.abs(h - bestH) <= 1e-5 && tie > bestTie)))
          ) {
            bestX = x;
            bestY = y;
            bestElev = t.elevation;
            bestH = h;
            bestTie = tie;
          }
        }
      }
      if (bestX >= 0) {
        candidates.push({ x: bestX, y: bestY, elev: bestElev, h: bestH, tie: bestTie });
      }
    }
  }
  if (candidates.length === 0) return [];

  // Deterministic order: highest ridges first.
  candidates.sort((a, b) => b.elev - a.elev || b.h - a.h || b.tie - a.tie);

  // 2. Trace downhill flow from each candidate ridge source.
  interface CandidatePath {
    path: Array<[number, number]>;
    mouth: [number, number];
    cliffDrops: number;
    score: number;
  }

  const found: CandidatePath[] = [];
  const visited = new Int32Array(N * N);
  let visitStamp = 0;

  // Helper: check if (nx, ny) has a lower tile or mouth within 1 step (guides flat shelf crossings).
  const hasDownhillExit = (nx: number, ny: number, curElev: number, curH: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = nx + dx, yy = ny + dy;
        if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        const tt = tiles[yy]?.[xx];
        if (!tt) continue;
        if (isStreamMouthTile(tt)) return true;
        if (isStreamableHighlandTile(mesh, tt) && (tt.elevation < curElev || tileAvgH(mesh, xx, yy) < curH - 0.02)) {
          return true;
        }
      }
    }
    return false;
  };

  for (const cand of candidates) {
    visitStamp++;
    const path: Array<[number, number]> = [[cand.x, cand.y]];
    visited[cand.y * N + cand.x] = visitStamp;
    let cx = cand.x, cy = cand.y;
    let mouth: [number, number] | null = null;
    let cliffDrops = 0;
    let flatRun = 0;

    for (let step = 0; step < MAX_TRACE_STEPS && !mouth; step++) {
      // Check orthogonal neighbours first for a water/reservoir mouth.
      let bestMouth: [number, number] | null = null;
      let bestMouthElev = Infinity;
      for (const [dx, dy] of CARDINALS) {
        const nx = cx + dx, ny = cy + dy;
        const nt = tiles[ny]?.[nx];
        if (isStreamMouthTile(nt)) {
          const me = nt!.elevation;
          if (me < bestMouthElev) {
            bestMouthElev = me;
            bestMouth = [nx, ny];
          }
        }
      }
      if (bestMouth) {
        const curElev = tiles[cy][cx].elevation;
        const mTile = tiles[bestMouth[1]][bestMouth[0]];
        const mElev = isWaterTile(mTile) ? 0 : mTile.elevation;
        if (curElev - mElev >= 1) cliffDrops++;
        mouth = bestMouth;
        break;
      }

      const curT = tiles[cy][cx];
      const curElev = curT.elevation;
      const curH = tileAvgH(mesh, cx, cy);
      const curSdf = tileShoreSdf(tiles, mesh, cx, cy);

      let bx = -1, by = -1;
      let bestStepScore = -Infinity;
      let bestIsFlat = false;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < 1 || ny < 1 || nx >= N - 1 || ny >= N - 1) continue;
          if (visited[ny * N + nx] === visitStamp) continue;

          const nt = tiles[ny]?.[nx];
          if (!isStreamableHighlandTile(mesh, nt)) continue;

          // Prevent squeezing diagonally between two occupied/non-streamable corner tiles.
          if (dx !== 0 && dy !== 0) {
            const sideA = tiles[cy]?.[nx];
            const sideB = tiles[ny]?.[cx];
            const okA = isStreamableHighlandTile(mesh, sideA) || isStreamMouthTile(sideA);
            const okB = isStreamableHighlandTile(mesh, sideB) || isStreamMouthTile(sideB);
            if (!okA && !okB) continue;
          }

          // Strict monotonic non-increasing integer elevation.
          if (nt!.elevation > curElev) continue;

          const nh = tileAvgH(mesh, nx, ny);
          const drop = curH - nh;
          const elevDrop = curElev - nt!.elevation;
          const isStrictlyDown = elevDrop >= 1 || drop > 0.008;

          if (!isStrictlyDown) {
            // Allow bounded flat shelf traversal when approaching a slope, or valley-floor flow along the shore SDF gradient toward water.
            if (nh > curH + 1e-4) continue;
            const nSdf = tileShoreSdf(tiles, mesh, nx, ny);
            const approachingWater = nSdf > curSdf + 0.005;
            if (approachingWater) {
              if (flatRun >= MAX_VALLEY_FLAT_RUN) continue;
            } else {
              if (flatRun >= MAX_FLAT_RUN || !hasDownhillExit(nx, ny, curElev, curH)) continue;
            }
          }

          const dist = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
          const sdfGain = tileShoreSdf(tiles, mesh, nx, ny) - curSdf;
          // Steepest topographic gradient wins; orthogonal moves slightly favoured on ties; gentle coast pull.
          const stepScore =
            (drop / dist) * 2.2 +
            elevDrop * 0.45 +
            (isStrictlyDown ? 0.25 : 0) +
            sdfGain * 0.06 +
            (dx === 0 || dy === 0 ? 0.015 : 0) +
            hash01(nx, ny, 709) * 0.004;

          if (stepScore > bestStepScore) {
            bestStepScore = stepScore;
            bx = nx;
            by = ny;
            bestIsFlat = !isStrictlyDown;
          }
        }
      }

      if (bx < 0) break;
      const nextElev = tiles[by][bx].elevation;
      if (curElev - nextElev >= 1) cliffDrops++;
      flatRun = bestIsFlat ? flatRun + 1 : 0;
      cx = bx;
      cy = by;
      visited[cy * N + cx] = visitStamp;
      path.push([cx, cy]);
    }

    if (!mouth || path.length < 3) continue;
    const srcElev = tiles[cand.y][cand.x].elevation;
    const mTile = tiles[mouth[1]][mouth[0]];
    const mouthElev = isWaterTile(mTile) ? 0 : mTile.elevation;
    if (srcElev - mouthElev < 1) continue;

    // Scenic ranking: favours tall ridges, cascading cliff drops, natural length, deterministic tie-breaker.
    const lenPenalty = Math.abs(path.length - 16) * 0.025;
    const score =
      srcElev * 1.15 +
      cliffDrops * 0.95 +
      Math.min(path.length, 24) * 0.06 -
      lenPenalty +
      hash01(cand.x, cand.y, 702) * 0.05;

    found.push({ path, mouth, cliffDrops, score });
  }

  if (found.length === 0) return [];
  found.sort((a, b) => b.score - a.score);

  // 3. Select up to MAX_MOUNTAIN_STREAMS spatially diverse, non-overlapping streams.
  const kept: CandidatePath[] = [];
  const claimedTiles = new Set<number>();

  for (const f of found) {
    if (kept.length >= MAX_MOUNTAIN_STREAMS) break;
    const [sx, sy] = f.path[0];
    // Source spacing check
    let tooClose = false;
    for (const k of kept) {
      const distSrc = Math.max(Math.abs(k.path[0][0] - sx), Math.abs(k.path[0][1] - sy));
      if (distSrc < MIN_SOURCE_SPACING) {
        tooClose = true;
        break;
      }
      const distMouth = Math.max(Math.abs(k.mouth[0] - f.mouth[0]), Math.abs(k.mouth[1] - f.mouth[1]));
      if (distMouth <= 2) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    // Channel overlap check: keep paths visually distinct
    let shared = 0;
    for (const [tx, ty] of f.path) {
      if (claimedTiles.has(ty * N + tx)) shared++;
    }
    if (shared > Math.floor(f.path.length * 0.2)) continue;

    kept.push(f);
    for (const [tx, ty] of f.path) claimedTiles.add(ty * N + tx);
  }

  // 4. Resample smooth surface-following centerlines and extract cliff waterfall drops.
  const hAt = surfaceHeightSampler(mesh, tiles);

  return kept.map(({ path, mouth }) => buildStreamRecord(tiles, mesh, hAt, path, mouth));
}

function buildStreamRecord(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  hAt: (x: number, z: number) => number,
  path: Array<[number, number]>,
  mouth: [number, number]
): MountainStream {
  const mouthTile = tiles[mouth[1]][mouth[0]];
  const mouthIsReservoir = isReservoirTile(mouthTile);
  const mouthY = mouthIsReservoir ? resolveReservoirSurfaceY(tiles, mesh, mouth[0], mouth[1]) : WATER_Y;

  // Build control points with gentle deterministic jitter (zero jitter at source & cliff crests).
  const ctrl: V3[] = path.map(([x, y], i) => {
    const curElev = tiles[y][x].elevation;
    const nextElev =
      i + 1 < path.length
        ? tiles[path[i + 1][1]][path[i + 1][0]].elevation
        : mouthIsReservoir
          ? mouthTile.elevation
          : 0;
    const isDrop = curElev - nextElev >= 1;
    const j = i === 0 || isDrop ? 0 : 0.16;
    const jx = (hash01(x, y, 703) - 0.5) * 2 * j;
    const jz = (hash01(x, y, 704) - 0.5) * 2 * j;
    return [x + 0.5 + jx, 0, y + 0.5 + jz];
  });
  const [lx, ly] = path[path.length - 1];
  ctrl.push([(lx + mouth[0]) * 0.5 + 0.5, 0, (ly + mouth[1]) * 0.5 + 0.5]);
  ctrl.push([lx + 0.5 + (mouth[0] - lx) * 0.68, 0, ly + 0.5 + (mouth[1] - ly) * 0.68]);

  const smooth = smoothPolyline(ctrl, 3);
  let totalLen = 0;
  for (let i = 0; i < smooth.length - 1; i++) {
    totalLen += hypot2(smooth[i + 1][0] - smooth[i][0], smooth[i + 1][2] - smooth[i][2]);
  }

  const phase = hash01(path[0][0], path[0][1], 705) * Math.PI * 2;
  const pts: V3[] = [];
  let dist = 0;
  const RESAMPLE_STEP = 0.24;

  for (let i = 0; i < smooth.length - 1; i++) {
    const a = smooth[i], b = smooth[i + 1];
    const segLen = hypot2(b[0] - a[0], b[2] - a[2]);
    if (segLen < 1e-5) continue;
    const nx = -(b[2] - a[2]) / segLen;
    const nz = (b[0] - a[0]) / segLen;
    const steps = Math.max(1, Math.ceil(segLen / RESAMPLE_STEP));
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      const d = dist + segLen * f;
      const taper = Math.min(1, d / 0.7, Math.max(0, totalLen - d) / 0.7);
      const bx = a[0] + (b[0] - a[0]) * f;
      const bz = a[2] + (b[2] - a[2]) * f;
      const off = Math.sin(d * 2.1 + phase) * 0.085 * taper;
      const candX = bx + nx * off;
      const candZ = bz + nz * off;
      const hCenter = hAt(bx, bz);
      const hOff = hAt(candX, candZ);
      // Only apply meander offset when it does not push the stream uphill onto a side bank.
      const useOff = hOff <= hCenter + 0.015;
      const x = useOff ? candX : bx;
      const z = useOff ? candZ : bz;
      const rawY = Math.max(mouthY + 0.005, useOff ? hOff : hCenter);
      pts.push([x, rawY, z]);
    }
    dist += segLen;
  }
  const endPt = smooth[smooth.length - 1];
  pts.push([endPt[0], Math.max(mouthY + 0.005, Math.min(mouthY + 0.012, hAt(endPt[0], endPt[2]))), endPt[2]]);

  // Enforce strict monotonic non-increasing Y from highland source to mouth.
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][1] > pts[i - 1][1]) pts[i][1] = pts[i - 1][1];
  }

  // Classify steep cascade/rapid segments.
  const steep: boolean[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dh = hypot2(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]) || 1e-6;
    steep.push((pts[i][1] - pts[i + 1][1]) / dh > 0.8);
  }

  // Extract discrete steep cliff waterfalls (`deltaElev >= 1`).
  const waterfalls: WaterfallDrop[] = [];
  for (let i = 0; i < path.length; i++) {
    const [ax, ay] = path[i];
    const [bx, by] = i + 1 < path.length ? path[i + 1] : mouth;
    const isFinalMouth = i === path.length - 1;
    const fromT = tiles[ay][ax];
    const toT = tiles[by][bx];
    const fromElev = fromT.elevation;
    const toElev = isFinalMouth && isWaterTile(toT) ? 0 : toT.elevation;
    const deltaElev = fromElev - toElev;
    if (deltaElev < 1) continue;

    const dx = bx - ax, dz = by - ay;
    const dLen = hypot2(dx, dz) || 1;
    const fx = dx / dLen, fz = dz / dLen;

    // Crest sits just behind the tile boundary on the high tile; plunge sits in front of the cliff foot.
    const midX = (ax + bx) * 0.5 + 0.5;
    const midZ = (ay + by) * 0.5 + 0.5;
    const crestX = midX - fx * 0.14;
    const crestZ = midZ - fz * 0.14;
    const plungeX = midX + fx * 0.34;
    const plungeZ = midZ + fz * 0.34;

    const crestY = Math.max(hAt(crestX, crestZ), tileBaseY(fromT));
    const lowerBaseY = isFinalMouth
      ? mouthY
      : Math.min(hAt(plungeX, plungeZ), hAt(bx + 0.5, by + 0.5));
    const plungeY = Math.max(mouthY, lowerBaseY);
    const dropH = crestY - plungeY;

    if (dropH < ELEV_UNIT * 0.42) continue;

    waterfalls.push({
      fromTile: [ax, ay],
      toTile: [bx, by],
      deltaElev,
      crest: [crestX, crestY, crestZ],
      plunge: [plungeX, plungeY, plungeZ],
      dir: [fx, fz],
      dropH,
    });
  }

  return {
    src: path[0],
    mouth,
    mouthY,
    tiles: path.map(([x, y]) => [x, y, tiles[y][x].elevation, tileAvgH(mesh, x, y)] as [number, number, number, number]),
    pts,
    steep,
    waterfalls,
  };
}

/** Validates that a cached stream's tiles and mouth water surface remain unchanged. */
function mountainStreamStillValid(tiles: Tile[][], mesh: TerrainMeshCache, st: MountainStream): boolean {
  for (const [x, y, elev, h] of st.tiles) {
    const t = tiles[y]?.[x];
    if (!isStreamableHighlandTile(mesh, t)) return false;
    if (t!.elevation !== elev) return false;
    if (Math.abs(tileAvgH(mesh, x, y) - h) > 1e-4) return false;
  }
  const mTile = tiles[st.mouth[1]]?.[st.mouth[0]];
  if (!isStreamMouthTile(mTile)) return false;
  const curMouthY = isReservoirTile(mTile)
    ? resolveReservoirSurfaceY(tiles, mesh, st.mouth[0], st.mouth[1])
    : WATER_Y;
  return Math.abs(curMouthY - st.mouthY) <= 1e-4;
}

/** Fast check for whether the map has any highland tile (`elevation >= MIN_SOURCE_ELEVATION`) + reservoir signature. */
function scanHighlandAndReservoirSig(tiles: Tile[][]): { hasHighland: boolean; reservoirSig: number } {
  const N = Math.min(MAP_SIZE, tiles.length);
  let hasHighland = false;
  let sig = 0x811c9dc5 | 0;
  for (let y = 0; y < N; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < N; x++) {
      const t = row[x];
      if (!t) continue;
      if (t.elevation >= MIN_SOURCE_ELEVATION) hasHighland = true;
      if (isReservoirTile(t)) {
        const fields = t as Tile & { reservoirDepth?: number; reservoirWaterY?: number };
        const dQ = Math.round((fields.reservoirDepth ?? 0) * 1024) | 0;
        const yQ = typeof fields.reservoirWaterY === 'number' && Number.isFinite(fields.reservoirWaterY)
          ? Math.round(fields.reservoirWaterY * 1024) | 0
          : -1;
        sig = (Math.imul(sig ^ (y * N + x), 16777619) ^ dQ ^ Math.imul(yQ, 31)) | 0;
      }
    }
  }
  return { hasHighland, reservoirSig: sig };
}

/** Per-chunk hash of all stream segments & waterfalls owned by each chunk (for dirty-chunk diffing). */
function mountainStreamChunkHashes(streams: MountainStream[]): Map<number, number> {
  const out = new Map<number, number>();
  const q = (v: number): number => Math.round(v * 2048) | 0;
  const mixChunk = (x: number, z: number, vals: number[]): void => {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(z / CHUNK);
    if (cx < 0 || cy < 0 || cx >= CHUNKS_PER_SIDE || cy >= CHUNKS_PER_SIDE) return;
    const idx = cy * CHUNKS_PER_SIDE + cx;
    let h = out.get(idx) ?? 23;
    for (const v of vals) h = (Math.imul(h, 16777619) ^ q(v)) | 0;
    out.set(idx, h);
  };
  for (const st of streams) {
    const { pts, steep } = st;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const n = pts[i + 1] ?? p;
      mixChunk(p[0], p[2], [p[0], p[1], p[2], n[0], n[1], n[2], steep[i] ? 1 : 0]);
    }
    for (const wf of st.waterfalls) {
      mixChunk(wf.crest[0], wf.crest[2], [wf.crest[0], wf.crest[1], wf.crest[2], wf.plunge[0], wf.plunge[1], wf.plunge[2], wf.deltaElev]);
    }
  }
  return out;
}

/**
 * Returns the cached mountain streams for `(tiles, mesh)`, lazily re-tracing when terrain geometry
 * changes, reservoir mouth levels shift, or an edit invalidates an existing stream path.
 * Any chunks whose stream share changed (other than `buildingChunk`) are queued in
 * `takeMountainStreamDirtyChunks()`.
 */
export function getMountainStreams(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  buildingChunk = -1
): MountainStream[] {
  const curBuilt = mesh.builtVersion;
  const curGeo = curBuilt >= 0 ? mesh.geoVersion : -1;

  const sameWorld = Boolean(streamCache && streamCache.tiles === tiles && streamCache.mesh === mesh);
  if (!sameWorld && streamCache) {
    // Prevent undrained dirty chunks from a previous world leaking into a new world.
    dirtyChunks.clear();
  }

  const mouthsUnchanged = (streams: MountainStream[]): boolean => {
    for (const st of streams) {
      const mTile = tiles[st.mouth[1]]?.[st.mouth[0]];
      if (!isStreamMouthTile(mTile)) return false;
      const curMouthY = isReservoirTile(mTile)
        ? resolveReservoirSurfaceY(tiles, mesh, st.mouth[0], st.mouth[1])
        : WATER_Y;
      if (Math.abs(curMouthY - st.mouthY) > 1e-4) return false;
    }
    return true;
  };

  if (
    sameWorld &&
    streamCache!.builtVersion === curBuilt &&
    streamCache!.geoVersion === curGeo &&
    (streamCache!.streams.length === 0 || mouthsUnchanged(streamCache!.streams))
  ) {
    return streamCache!.streams;
  }

  const prev = sameWorld ? streamCache!.streams : null;
  const geoUnchanged = sameWorld && curBuilt >= 0 && streamCache!.geoVersion === curGeo;

  // Fast path: flat/coastal maps with 0 highland tiles and unchanged geometry cannot spawn mountain streams.
  if (prev !== null && geoUnchanged && prev.length === 0 && !streamCache!.hasHighland) {
    streamCache!.builtVersion = curBuilt;
    return prev;
  }

  let keepPrev = false;
  let scannedSig: { hasHighland: boolean; reservoirSig: number } | null = null;
  if (prev !== null && geoUnchanged) {
    if (prev.length > 0) {
      keepPrev = prev.every((st) => mountainStreamStillValid(tiles, mesh, st));
    } else {
      // Highland map previously had 0 streams: only re-trace if reservoir state changed or structure edits occurred.
      scannedSig = scanHighlandAndReservoirSig(tiles);
      keepPrev = scannedSig.reservoirSig === streamCache!.reservoirSig && curBuilt === streamCache!.builtVersion;
    }
  }

  const streams = keepPrev ? prev! : traceMountainStreams(tiles, mesh);

  if (prev && streams !== prev) {
    const before = mountainStreamChunkHashes(prev);
    const after = mountainStreamChunkHashes(streams);
    for (const [idx, h] of before) {
      if (after.get(idx) !== h && idx !== buildingChunk) dirtyChunks.add(idx);
    }
    for (const [idx, h] of after) {
      if (before.get(idx) !== h && idx !== buildingChunk) dirtyChunks.add(idx);
    }
  }

  const meta =
    keepPrev && sameWorld
      ? { hasHighland: streamCache!.hasHighland, reservoirSig: streamCache!.reservoirSig }
      : scannedSig ?? (streams.length > 0 ? { hasHighland: true, reservoirSig: 0 } : scanHighlandAndReservoirSig(tiles));

  streamCache = {
    tiles,
    mesh,
    builtVersion: curBuilt,
    geoVersion: curGeo,
    hasHighland: meta.hasHighland,
    reservoirSig: meta.reservoirSig,
    streams,
  };
  return streams;
}

/** Clears the internal stream cache (useful for deterministic test isolation). */
export function resetMountainStreamCache(): void {
  streamCache = null;
  dirtyChunks.clear();
}

/** Safe quad emitter that skips degenerate triangles (area2 <= 1e-7) so normals stay strictly unit-length. */
function safeQuad(b: GeoBatch, a: V3, c1: V3, c2: V3, d: V3, col: RGB): number {
  const u1x = c1[0] - a[0], u1y = c1[1] - a[1], u1z = c1[2] - a[2];
  const v1x = c2[0] - a[0], v1y = c2[1] - a[1], v1z = c2[2] - a[2];
  const area1 = hypot3(u1y * v1z - u1z * v1y, u1z * v1x - u1x * v1z, u1x * v1y - u1y * v1x);

  const u2x = c2[0] - a[0], u2y = c2[1] - a[1], u2z = c2[2] - a[2];
  const v2x = d[0] - a[0], v2y = d[1] - a[1], v2z = d[2] - a[2];
  const area2 = hypot3(u2y * v2z - u2z * v2y, u2z * v2x - u2x * v2z, u2x * v2y - u2y * v2x);

  if (area1 <= 1e-7 || area2 <= 1e-7) return 0;
  b.quad(a, c1, c2, d, col);
  return 2;
}

/** Emits a small faceted mossy/foam rock or spray tuft with guaranteed finite non-degenerate geometry. */
function emitFacetRock(b: GeoBatch, cx: number, y0: number, cz: number, r: number, h: number, col: RGB, topCol: RGB): number {
  if (r < 0.012 || h < 0.012) return 0;
  const before = b.pos.length;
  b.cylinder(cx, y0, cz, r, h, col, 6, r * 0.68, topCol);
  return (b.pos.length - before) / 9;
}

/**
 * Emits a cascading waterfall ribbon + white-water foam plunge pool for one `deltaElev >= 1` cliff drop.
 *
 * Outward offset along `dir` guarantees clean clearance from the cliff face (zero z-fighting).
 * Winding uses right-hand tangent `r = (fz, 0, -fx)` so `r × (+Y) = (+fx, 0, +fz)` faces outward.
 */
function emitWaterfallDrop(
  solidCore: GeoBatch,
  solidNear: GeoBatch,
  glassCore: GeoBatch,
  glassNear: GeoBatch,
  hAt: (x: number, z: number) => number,
  wf: WaterfallDrop
): number {
  let tris = 0;
  const [fx, fz] = wf.dir;
  // Right-hand horizontal tangent so (+r) x (+Y) = (+fx, 0, +fz) (outward facing normal)
  const rx = fz;
  const rz = -fx;

  const rows = 5;
  const baseHalfW = Math.min(0.16, 0.105 + wf.deltaElev * 0.016);
  const cx0 = wf.crest[0], cy0 = wf.crest[1], cz0 = wf.crest[2];
  const px1 = wf.plunge[0], py1 = wf.plunge[1], pz1 = wf.plunge[2];
  const dropH = Math.max(ELEV_UNIT * 0.4, cy0 - py1);

  // Precompute centerline curve points along the parabolic fall with guaranteed cliff clearance & monotonic Y.
  const rowX = new Float64Array(rows + 1);
  const rowY = new Float64Array(rows + 1);
  const rowZ = new Float64Array(rows + 1);
  const rowHW = new Float64Array(rows + 1);

  for (let k = 0; k <= rows; k++) {
    const f = k / rows;
    // Outward parabolic arc keeps the ribbon cleanly proud of vertical or terraced cliff walls.
    const arcOut = WATERFALL_CLIFF_CLEARANCE + 0.07 * Math.sin(f * Math.PI) + 0.03 * f;
    const x = cx0 + (px1 - cx0) * f + fx * arcOut;
    const z = cz0 + (pz1 - cz0) * f + fz * arcOut;
    // Flare naturally from pinched rocky lip into tumbling aerated spray at plunge pool.
    const hw = baseHalfW * (0.84 + 0.36 * Math.pow(f, 1.25));
    rowHW[k] = hw;
    const paraY = cy0 + 0.02 - (dropH + 0.008) * (0.24 * f + 0.76 * f * f);
    // Sample centerline and both outer edges so curved cliff flanks never clip the waterfall sheet.
    const localG = Math.max(hAt(x, z), hAt(x - rx * hw, z - rz * hw), hAt(x + rx * hw, z + rz * hw));
    let y: number;
    if (k === 0) {
      y = Math.max(cy0 + 0.024, localG + 0.032);
    } else if (k === rows) {
      y = Math.max(py1 + 0.014, localG + 0.016, WATER_Y + 0.01);
    } else {
      y = Math.max(paraY, localG + 0.042);
    }
    if (k > 0 && y > rowY[k - 1] - 0.018) {
      y = rowY[k - 1] - 0.018;
    }
    rowX[k] = x;
    rowY[k] = y;
    rowZ[k] = z;
  }

  // Ensure last row settles cleanly above the plunge surface even on tight drops.
  const footX = rowX[rows];
  const footY = rowY[rows];
  const footZ = rowZ[rows];

  const pt = (k: number, sNorm: number, extraOut: number): V3 => {
    const hw = rowHW[k] * sNorm;
    return [rowX[k] + rx * hw + fx * extraOut, rowY[k], rowZ[k] + rz * hw + fz * extraOut];
  };

  // 1. Glossy sky-reflective aqua cascade curtain (`glassCore`, visible near & far) with flowing vertical gradient.
  for (let k = 0; k < rows; k++) {
    const fMid = (k + 0.5) / rows;
    const baseCol = fMid < 0.35 ? mix(C_FALL_CREST, C_FALL_AQUA, fMid / 0.35) : mix(C_FALL_AQUA, C_FALL_DEEP, (fMid - 0.35) / 0.65);
    const aerated = mix(baseCol, C_FALL_FOAM, 0.14 + fMid * 0.42);
    const col = shade(aerated, k % 2 === 0 ? 1.02 : 0.97);
    tris += safeQuad(glassCore, pt(k + 1, -1, 0), pt(k + 1, 1, 0), pt(k, 1, 0), pt(k, -1, 0), col);
  }

  // 2. Aerated white-water foam core ribbon (`solidCore`) offset +0.014 outward (zero coplanar overlap).
  for (let k = 0; k < rows; k++) {
    const fMid = (k + 0.5) / rows;
    const foamCol = mix(C_FALL_CREST, C_FALL_WHITE, Math.min(1, 0.38 + fMid * 0.62));
    const coreW = 0.54 + fMid * 0.22;
    tris += safeQuad(solidCore, pt(k + 1, -coreW, 0.014), pt(k + 1, coreW, 0.014), pt(k, coreW, 0.014), pt(k, -coreW, 0.014), foamCol);
  }

  // 3. Crest spill lip folding cleanly from the incoming highland channel onto the waterfall top edge.
  // Wound (front-left, front-right, back-right, back-left) so (b - a) x (c - a) points upward (+Y) and outward (+f).
  const lipBackX = cx0 - fx * 0.07;
  const lipBackZ = cz0 - fz * 0.07;
  const lipBackY = Math.max(cy0 + 0.018, rowY[0] + 0.004);
  const lipHW = rowHW[0] * 0.85;
  tris += safeQuad(
    solidCore,
    pt(0, -0.92, 0.014),
    pt(0, 0.92, 0.014),
    [lipBackX + rx * lipHW, lipBackY, lipBackZ + rz * lipHW],
    [lipBackX - rx * lipHW, lipBackY, lipBackZ - rz * lipHW],
    C_FALL_FOAM
  );

  // 4. White-water foam plunge pool at the waterfall foot.
  const poolBaseY = Math.max(WATER_Y - 0.008, footY - 0.018);
  const poolR = 0.18 + Math.min(0.08, dropH * 0.06);

  // Outer glossy turquoise plunge basin (near LOD keeps far glass budget lean)
  const gBefore = glassNear.pos.length;
  glassNear.cylinder(footX, poolBaseY, footZ, poolR, 0.018, C_FALL_AQUA, 6, poolR * 0.92, C_FALL_CREST);
  tris += (glassNear.pos.length - gBefore) / 9;

  // Mid aerated foam ring (core)
  const sBefore = solidCore.pos.length;
  solidCore.cylinder(footX, poolBaseY + 0.004, footZ, poolR * 0.78, 0.022, C_PLUNGE_RING, 6, poolR * 0.64, C_FALL_FOAM);
  tris += (solidCore.pos.length - sBefore) / 9;

  // Inner churning white-water core + flanking spray tufts & mossy plunge boulders (near LOD detail)
  const nBefore = solidNear.pos.length;
  solidNear.cylinder(footX, poolBaseY + 0.008, footZ, poolR * 0.48, 0.028, C_FALL_FOAM, 6, poolR * 0.36, C_FALL_WHITE);
  tris += (solidNear.pos.length - nBefore) / 9;

  for (const side of [-1, 1]) {
    const bx = footX + rx * side * (poolR * 0.88) - fx * 0.03;
    const bz = footZ + rz * side * (poolR * 0.88) - fz * 0.03;
    tris += emitFacetRock(solidNear, bx, poolBaseY - 0.004, bz, 0.056, 0.052, C_ROCK_WET, mix(C_ROCK_WET, C_ROCK_MOSS, 0.45));

    const sx = footX + rx * side * (poolR * 0.42) + fx * 0.04;
    const sz = footZ + rz * side * (poolR * 0.42) + fz * 0.04;
    tris += emitFacetRock(solidNear, sx, poolBaseY + 0.014, sz, 0.04, 0.034, C_FALL_FOAM, C_FALL_WHITE);
  }

  return tris;
}

/**
 * Emits all dynamic mountain stream channels, steep rapids, cascading waterfalls, and plunge pools
 * owned by chunk `[x0, x1) × [y0, y1)`.
 *
 * Uses `solid`/`glass` core + `lodNear` split so near LOD matches plain builds bit-for-bit while far
 * LOD stays lean inside `perfBudget.test.ts`.
 */
export function emitMountainStreamsChunk(ctx: ChunkBuildContext): { streamTris: number; waterfallTris: number } {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const cx = Math.floor(x0 / CHUNK);
  const cy = Math.floor(y0 / CHUNK);
  const buildingChunk = cy * CHUNKS_PER_SIDE + cx;

  const streams = getMountainStreams(tiles, mesh, buildingChunk);
  if (streams.length === 0) return { streamTris: 0, waterfallTris: 0 };

  const solidCore = ctx.batches.solid;
  const solidNear = solidCore.lodNear ?? solidCore;
  const glassCore = ctx.batches.glass;
  const glassNear = glassCore.lodNear ?? glassCore;

  const inChunk = (p: V3): boolean => p[0] >= x0 && p[0] < x1 && p[2] >= y0 && p[2] < y1;

  let streamTris = 0;
  let waterfallTris = 0;
  let hAt: ((x: number, z: number) => number) | null = null;

  for (const st of streams) {
    const { pts, steep, waterfalls } = st;

    // Skip stream ribbon segments already spanned by an explicit waterfall curtain (zero double-draw behind cliff faces).
    const insideWaterfall = (a: V3, b: V3): boolean => {
      if (waterfalls.length === 0) return false;
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const mz = (a[2] + b[2]) * 0.5;
      for (const wf of waterfalls) {
        const wmx = (wf.crest[0] + wf.plunge[0]) * 0.5;
        const wmz = (wf.crest[2] + wf.plunge[2]) * 0.5;
        if (hypot2(mx - wmx, mz - wmz) < 0.62 && my < wf.crest[1] - 0.02 && my > wf.plunge[1] + 0.02) {
          return true;
        }
      }
      return false;
    };

    // 1. Stream channel ribbons for segments starting in this chunk.
    let i = 0;
    while (i < pts.length - 1) {
      if (!inChunk(pts[i]) || insideWaterfall(pts[i], pts[i + 1])) {
        i++;
        continue;
      }
      const isSteep = steep[i];
      const run: V3[] = [pts[i]];
      let j = i;
      while (j < pts.length - 1 && steep[j] === isSteep && inChunk(pts[j]) && !insideWaterfall(pts[j], pts[j + 1])) {
        const prev = run[run.length - 1];
        const next = pts[j + 1];
        // Filter micro-steps so GeoBatch.ribbon never emits degenerate sliver quads.
        if (hypot2(next[0] - prev[0], next[2] - prev[2]) > 0.015) {
          run.push(next);
        }
        j++;
      }
      if (run.length >= 2) {
        if (isSteep) {
          const b0 = solidCore.pos.length;
          solidCore.ribbon(run, 0.145, C_RAPID_FOAM, 0.036);
          streamTris += (solidCore.pos.length - b0) / 9;

          const g0 = glassNear.pos.length;
          glassNear.ribbon(run, 0.18, C_FALL_AQUA, 0.03);
          streamTris += (glassNear.pos.length - g0) / 9;
        } else {
          const b0 = solidCore.pos.length;
          solidCore.ribbon(run, 0.14, C_STREAM_BED, 0.018);
          streamTris += (solidCore.pos.length - b0) / 9;

          const g0 = glassNear.pos.length;
          glassNear.ribbon(run, 0.082, C_STREAM_AQUA, 0.024);
          streamTris += (glassNear.pos.length - g0) / 9;
        }
      }
      i = j;
    }

    // 2. Alpine springhead pool at source tile.
    const [sx, sy] = st.src;
    if (sx >= x0 && sx < x1 && sy >= y0 && sy < y1 && pts.length > 0) {
      const p0 = pts[0];
      const b0 = solidCore.pos.length;
      solidCore.cylinder(p0[0], p0[1] - 0.008, p0[2], 0.115, 0.026, C_STREAM_BED, 6, 0.105, C_STREAM_AQUA);
      streamTris += (solidCore.pos.length - b0) / 9;

      const g0 = glassNear.pos.length;
      glassNear.cylinder(p0[0], p0[1] - 0.002, p0[2], 0.08, 0.024, C_FALL_AQUA, 6, 0.075, C_FALL_CREST);
      streamTris += (glassNear.pos.length - g0) / 9;

      for (let k = 0; k < 2; k++) {
        const a = hash01(sx, sy, 740 + k) * Math.PI * 2;
        streamTris += emitFacetRock(
          solidNear,
          p0[0] + Math.cos(a) * 0.12,
          p0[1] - 0.005,
          p0[2] + Math.sin(a) * 0.12,
          0.052,
          0.048,
          C_ROCK_WET,
          mix(C_ROCK_WET, C_ROCK_MOSS, 0.42)
        );
      }
    }

    // 3. Mouth splash foam where the stream meets water or a reservoir.
    const mPt = pts[pts.length - 1];
    if (mPt && inChunk(mPt)) {
      const b0 = solidNear.pos.length;
      solidNear.cylinder(mPt[0], mPt[1] - 0.012, mPt[2], 0.18, 0.018, C_PLUNGE_RING, 6, 0.145, C_FALL_FOAM);
      solidNear.cylinder(mPt[0], mPt[1] - 0.006, mPt[2], 0.11, 0.024, C_FALL_FOAM, 6, 0.09, C_FALL_WHITE);
      streamTris += (solidNear.pos.length - b0) / 9;
    }

    // 4. Steep cliff waterfalls (`deltaElev >= 1`) owned by the chunk containing the crest.
    for (const wf of waterfalls) {
      if (!inChunk(wf.crest)) continue;
      if (!hAt) hAt = surfaceHeightSampler(mesh, tiles);
      waterfallTris += emitWaterfallDrop(solidCore, solidNear, glassCore, glassNear, hAt, wf);
    }
  }

  return { streamTris, waterfallTris };
}
