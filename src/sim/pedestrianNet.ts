/**
 * Pedestrian network: which road tiles carry a sidewalk and where zebra crossings belong.
 * Pure (no three.js / DOM). The road builder draws zebras from these sites; walkers can use isWalkableRoad.
 */
import { roadWidthSpec } from '../render3d/roads/splines.ts';
import { isDiagonalOverpass, isViaductStation, overpassAxis } from './constants.ts';
import { MAP_SIZE } from '../types.ts';
import type { Tile } from '../types.ts';

export type CrosswalkKind = 'junction' | 'midblock';
export type CrosswalkArm = 'N' | 'E' | 'S' | 'W' | 'C';

export interface CrosswalkSite {
  /** Tile coordinates. */
  x: number;
  y: number;
  /** Axis of the road being crossed (the zebra bars run along it). */
  axis: 'NS' | 'EW';
  kind: CrosswalkKind;
  /** Which edge of the tile a junction crossing sits on; 'C' (tile centre) for mid-block ones. */
  arm: CrosswalkArm;
}

/** A tile with a sidewalk that pedestrians may walk along: surface streets, bridges, pedestrian streets, roundabouts, Big Dig park caps, and painted canal bike paths. */
export function isWalkableRoad(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.sunkenHighway) return Boolean(t.parkCapStyle);
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  switch (t.structure) {
    case 'pedestrian_street':
    case 'canal_footbridge':
    case 'water_taxi_stop':
    case 'roundabout':
    case 'grand_central_hall':
    case 'transit_hub':
    case 'ferry_transit_hub':
    case 'bike_share_dock':
      return true;
    case 'canal':
    case 'quay':
      return Boolean(t.hasBikeLane);
    case 'road':
    case 'bridge':
    case 'drawbridge':
      return roadWidthSpec(t.roadStyle ?? 'cobble', t.level).hasSidewalk && !t.drawbridgeOpen;
    default:
      return false;
  }
}

/**
 * A tile where a street passes under (or over) an expressway on a different level: pedestrians cannot cross at grade
 * and no zebra belongs there. True for the highway overpass tiles (straight or diagonal drags).
 */
export function isGradeSeparatedCrossing(t: Tile | undefined): boolean {
  if (!t) return false;
  return overpassAxis(t) !== null || isDiagonalOverpass(t);
}

/** Tiles on which a zebra may be painted. */
function canHostCrosswalk(t: Tile | undefined): boolean {
  if (!t || !isWalkableRoad(t)) return false;
  if (t.structure !== 'road' && t.structure !== 'roundabout') return false;
  if (t.hasRailCrossing || t.hasOverpass || isGradeSeparatedCrossing(t)) return false;
  return true;
}

const ARMS: ReadonlyArray<{ dx: number; dy: number; bit: number; arm: CrosswalkArm; axis: 'NS' | 'EW' }> = [
  { dx: 0, dy: -1, bit: 1, arm: 'N', axis: 'NS' },
  { dx: 1, dy: 0, bit: 2, arm: 'E', axis: 'EW' },
  { dx: 0, dy: 1, bit: 4, arm: 'S', axis: 'NS' },
  { dx: -1, dy: 0, bit: 8, arm: 'W', axis: 'EW' },
];

function walkableArmMask(tiles: Tile[][], x: number, y: number): number {
  let m = 0;
  for (const a of ARMS) if (isWalkableRoad(tiles[y + a.dy]?.[x + a.dx])) m |= a.bit;
  return m;
}

function hash3(a: number, b: number, c: number): number {
  let h = (Math.imul(a + 7, 374761393) ^ Math.imul(b + 13, 668265263) ^ Math.imul(c + 3, 1103515245)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** A plain straight street tile with exactly the two walkable arms of its axis and no diagonals. */
function isStraightHost(tiles: Tile[][], x: number, y: number, axisMask: number): boolean {
  const t = tiles[y]?.[x];
  if (!t || t.structure !== 'road' || !canHostCrosswalk(t)) return false;
  if (t.diagEdges) return false;
  return walkableArmMask(tiles, x, y) === axisMask;
}

const MIN_RUN = 4;
const MID_SPACING = 5;

/** Indices (within a straight run of `len` tiles) that get a mid-block zebra: the middle, then every 5 tiles. */
function midblockIndices(len: number, sx: number, sy: number, ns: boolean): number[] {
  if (len < MIN_RUN) return [];
  const jitter = (hash3(sx, sy, ns ? 1 : 2) % 3) - 1;
  const mid = Math.max(1, Math.min(len - 2, Math.floor(len / 2) + (len >= 6 ? jitter : 0)));
  const out: number[] = [];
  for (let i = mid; i >= 1; i -= MID_SPACING) out.push(i);
  for (let i = mid + MID_SPACING; i <= len - 2; i += MID_SPACING) out.push(i);
  return out;
}

/** Crosswalk sites belonging to a single tile. Pure; agrees with crosswalkSites() over the same tile grid. */
export function crosswalkSitesAtTile(
  tiles: Tile[][],
  x: number,
  y: number,
  runMemo?: Map<number, number>
): CrosswalkSite[] {
  const t = tiles[y]?.[x];
  if (!t || !canHostCrosswalk(t)) return [];
  const mask = walkableArmMask(tiles, x, y);
  const count = (mask & 1 ? 1 : 0) + (mask & 2 ? 1 : 0) + (mask & 4 ? 1 : 0) + (mask & 8 ? 1 : 0);
  const out: CrosswalkSite[] = [];

  const straightNS = mask === 5;
  const straightEW = mask === 10;
  if (t.structure === 'roundabout' || count >= 3 || (count === 2 && !straightNS && !straightEW)) {
    for (const a of ARMS) if (mask & a.bit) out.push({ x, y, axis: a.axis, kind: 'junction', arm: a.arm });
    return out;
  }
  if ((!straightNS && !straightEW) || t.diagEdges) return out;
  if (t.hasBusStop || t.manualStopKind || t.hasSubwayStation) return out;

  // Mid-block: locate this tile's straight run along its axis.
  const ns = straightNS;
  const dx = ns ? 0 : 1;
  const dy = ns ? 1 : 0;
  const axisMask = ns ? 5 : 10;
  // runMemo (one per chunk build): tile -> its run's start + length, so a run is walked once, not once per tile.
  const memoKey = (y * 4096 + x) * 2 + (ns ? 1 : 0);
  let sx = x;
  let sy = y;
  let len = 0;
  const memo = runMemo?.get(memoKey);
  if (memo !== undefined) {
    const start = memo >> 10;
    len = memo & 1023;
    if (ns) sy = start;
    else sx = start;
  } else {
    while (isStraightHost(tiles, sx - dx, sy - dy, axisMask)) {
      sx -= dx;
      sy -= dy;
    }
    for (let cx = sx, cy = sy; isStraightHost(tiles, cx, cy, axisMask); cx += dx, cy += dy) len++;
    if (runMemo) {
      const packed = ((ns ? sy : sx) << 10) | len;
      for (let k = 0, cx = sx, cy = sy; k < len; k++, cx += dx, cy += dy) runMemo.set((cy * 4096 + cx) * 2 + (ns ? 1 : 0), packed);
    }
  }
  const idx = ns ? y - sy : x - sx;
  if (midblockIndices(len, sx, sy, ns).includes(idx)) {
    out.push({ x, y, axis: ns ? 'NS' : 'EW', kind: 'midblock', arm: 'C' });
  }
  return out;
}

let cacheTiles: Tile[][] | null = null;
let cacheVersion: number | undefined;
let cacheSites: CrosswalkSite[] = [];

/** All crosswalk sites on the map. Pass a version (e.g. renderDirtyVersion) to reuse results while tiles are unchanged. */
export function crosswalkSites(tiles: Tile[][], version?: number): CrosswalkSite[] {
  if (version !== undefined && cacheTiles === tiles && cacheVersion === version) return cacheSites;
  const out: CrosswalkSite[] = [];
  // One run memo for the whole pass: each straight run is measured once instead of once per tile (quadratic in run length).
  const runMemo = new Map<number, number>();
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const st = row[x].structure;
      if (st !== 'road' && st !== 'roundabout') continue;
      for (const site of crosswalkSitesAtTile(tiles, x, y, runMemo)) out.push(site);
    }
  }
  if (version !== undefined) {
    cacheTiles = tiles;
    cacheVersion = version;
    cacheSites = out;
  }
  return out;
}

/*
 * Pedestrian graph (Phase 2: walking and biking as real modes)
 *
 * Every tile is one node. A tile is walkable when it carries a sidewalk or footway: every surface road that is not an
 * expressway (isWalkableRoad, plus the sidewalk-less dirt tracks and green bike lanes, which people walk along), parks,
 * pedestrian streets, quays, city gates and transit stations (their concourses are how riders reach the platforms).
 * At tile resolution every walkable street tile is also a crossing point: the zebras crosswalkSites() paints sit on
 * exactly these tiles, and the only roads a walker may not cross at grade are the ones without sidewalks or crossings
 * (expressways, ramps, interchanges). Expressways and rail track are therefore barriers; they are crossed only
 *  - at a grade-separated crossing (isGradeSeparatedCrossing): the street passing under an expressway overpass, which a
 *    walker may only use along the cross street (never along the highway above it), and not where the thing under the
 *    overpass is rail track (hasRailCrossing);
 *  - at a level rail crossing: a street tile with hasRailCrossing is an ordinary walkable street tile.
 * The street under an elevated deck (el-rail or el-highway viaduct) stays walkable; ramps and tunnels are not.
 */

/** Walk classes: 0 blocked, 1 any direction, 2 east-west steps only, 3 north-south steps only, 4 orthogonal only. */
const PED_BLOCKED = 0;
const PED_ANY = 1;
const PED_EW = 2;
const PED_NS = 3;
const PED_ORTHO = 4;

/** Pedestrian walk class of a tile (see the comment above). Pure. */
export function pedestrianWalkClass(t: Tile | undefined): number {
  if (!t) return PED_BLOCKED;
  if (t.sunkenHighway) return t.parkCapStyle ? PED_ANY : PED_BLOCKED;
  if (isGradeSeparatedCrossing(t)) {
    if (t.hasRailCrossing) return PED_BLOCKED; // rail track under the overpass: nothing to walk on
    const ax = overpassAxis(t);
    // Highway runs NS on top -> the cross street underneath runs EW (and vice versa)
    return ax === 'NS' ? PED_EW : ax === 'EW' ? PED_NS : PED_ORTHO;
  }
  if (t.tunnelTube || t.isTunnel) return PED_BLOCKED;
  if (t.elevatedDeck) {
    if (t.elevatedDeck.isRamp) return PED_BLOCKED;
    // Viaduct Station: its stair comes down to the ground here, so riders can reach it from any side
    if (t.structure !== 'road' && isViaductStation(t)) return PED_ANY;
    // The street under a viaduct keeps its sidewalks
    if (t.structure !== 'road') return PED_BLOCKED;
    const st = t.roadStyle ?? 'cobble';
    return st === 'highway' || st === 'highway_elevated' ? PED_BLOCKED : PED_ANY;
  }
  switch (t.structure) {
    case 'pedestrian_street':
    case 'canal_footbridge':
    case 'water_taxi_stop':
    case 'roundabout':
    case 'park':
    case 'quay':
    case 'gate':
    case 'metro_station':
    case 'train_station':
    case 'grand_central':
    case 'grand_central_hall':
    case 'transit_hub':
    case 'ferry_transit_hub':
    case 'gondola_station':
    case 'funicular_station':
    case 'bike_share_dock':
    case 'ferry_terminal':
    case 'transit_depot':
      return PED_ANY;
    case 'canal':
      return t.hasBikeLane ? PED_ANY : PED_BLOCKED;
    case 'road':
    case 'bridge':
    case 'drawbridge': {
      if (t.drawbridgeOpen) return PED_BLOCKED;
      const st = t.roadStyle ?? 'cobble';
      if (st === 'highway' || st === 'highway_elevated') return PED_BLOCKED;
      return PED_ANY;
    }
    default:
      return PED_BLOCKED;
  }
}

const PED_N = MAP_SIZE * MAP_SIZE;
/** Lazily filled per-tile walk class (valid where PED_CLASS_STAMP matches pedNetStamp). */
const PED_CLASS = new Uint8Array(PED_N);
/** 1 when the tile is a bike_green road (bikes ride it 20% faster). */
const PED_GREEN = new Uint8Array(PED_N);
/** 1 when the tile carries widened sidewalks (boosts walk attractiveness). */
const PED_WIDE = new Uint8Array(PED_N);
const PED_CLASS_STAMP = new Uint32Array(PED_N);
let pedNetStamp = 1;
let pedNetTiles: Tile[][] | null = null;

/** Last walk field: distance in tiles, the part of it on bike_green tiles, wide-sidewalk tiles, and the stamp it is valid for. */
const PED_DIST = new Float32Array(PED_N);
const PED_GREEN_DIST = new Float32Array(PED_N);
const PED_WIDE_DIST = new Float32Array(PED_N);
const PED_FIELD_STAMP = new Uint32Array(PED_N);
const PED_CLOSED = new Uint32Array(PED_N);
const PED_GOAL_STAMP = new Uint32Array(PED_N);
let pedFieldStamp = 0;
/** Lazy-deletion heap: a node can be pushed once per improvement, so leave room for several entries per tile. */
const PED_HEAP_NODE = new Int32Array(PED_N * 4);
const PED_HEAP_COST = new Float32Array(PED_N * 4);
let pedHeapLen = 0;

function pedPush(node: number, cost: number): void {
  let i = pedHeapLen++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (PED_HEAP_COST[p] <= cost) break;
    PED_HEAP_NODE[i] = PED_HEAP_NODE[p];
    PED_HEAP_COST[i] = PED_HEAP_COST[p];
    i = p;
  }
  PED_HEAP_NODE[i] = node;
  PED_HEAP_COST[i] = cost;
}

function pedPop(): number {
  const top = PED_HEAP_NODE[0];
  const n = --pedHeapLen;
  if (n > 0) {
    const lastNode = PED_HEAP_NODE[n];
    const lastCost = PED_HEAP_COST[n];
    let i = 0;
    while (true) {
      const l = (i << 1) + 1;
      if (l >= n) break;
      const r = l + 1;
      const c = r < n && PED_HEAP_COST[r] < PED_HEAP_COST[l] ? r : l;
      if (PED_HEAP_COST[c] >= lastCost) break;
      PED_HEAP_NODE[i] = PED_HEAP_NODE[c];
      PED_HEAP_COST[i] = PED_HEAP_COST[c];
      i = c;
    }
    PED_HEAP_NODE[i] = lastNode;
    PED_HEAP_COST[i] = lastCost;
  }
  return top;
}

/**
 * Start a fresh view of the pedestrian network (tiles may have changed since the last one). Call once per solver run;
 * walk classes are then read from the tiles lazily and reused by every search until the next call.
 */
export function beginPedestrianNet(tiles: Tile[][]): void {
  pedNetTiles = tiles;
  pedNetStamp++;
  if (pedNetStamp >= 0xfffffffe) {
    PED_CLASS_STAMP.fill(0);
    pedNetStamp = 1;
  }
}

function pedClassAt(tiles: Tile[][], idx: number): number {
  if (PED_CLASS_STAMP[idx] !== pedNetStamp) {
    PED_CLASS_STAMP[idx] = pedNetStamp;
    const t = tiles[(idx / MAP_SIZE) | 0][idx % MAP_SIZE];
    PED_CLASS[idx] = pedestrianWalkClass(t);
    PED_GREEN[idx] =
      t.hasBikeLane ||
      (t.roadStyle === 'bike_green' && (t.structure === 'road' || t.structure === 'bridge')) ||
      (t.sunkenHighway && t.parkCapStyle === 'promenade')
        ? 1
        : 0;
    PED_WIDE[idx] = t.hasWideSidewalks ? 1 : 0;
  }
  return PED_CLASS[idx];
}

const PED_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  // dx, dy, diagEdges bit (0 = orthogonal)
  [0, -1, 0],
  [1, 0, 0],
  [0, 1, 0],
  [-1, 0, 0],
  [1, -1, 1],
  [1, 1, 2],
  [-1, 1, 4],
  [-1, -1, 8],
];

function stepAllowed(cls: number, dx: number, dy: number): boolean {
  if (cls === PED_ANY) return true;
  if (cls === PED_EW) return dy === 0;
  if (cls === PED_NS) return dx === 0;
  if (cls === PED_ORTHO) return dx === 0 || dy === 0;
  return false;
}

/**
 * One bounded Dijkstra over the pedestrian graph from `startIdx` (tile index y * MAP_SIZE + x), out to `maxTiles` of
 * walking. The start tile is always a node, walkable or not (a trip anchor may sit on a tunnel road). When `goals` is
 * given the search stops as soon as every goal tile settled. Afterwards read the field with walkFieldDist /
 * walkFieldDistNear / walkFieldGreenDist until the next search. No allocation per call.
 */
export function computeWalkField(
  tiles: Tile[][],
  startIdx: number,
  maxTiles: number,
  goals?: ArrayLike<number>,
  nGoals = goals ? goals.length : 0
): void {
  if (pedNetTiles !== tiles) beginPedestrianNet(tiles);
  pedFieldStamp++;
  if (pedFieldStamp >= 0xfffffffe) {
    PED_FIELD_STAMP.fill(0);
    PED_CLOSED.fill(0);
    PED_GOAL_STAMP.fill(0);
    pedFieldStamp = 1;
  }
  const stamp = pedFieldStamp;
  if (startIdx < 0 || startIdx >= PED_N) return;
  let goalsLeft = 0;
  if (goals) {
    for (let k = 0; k < nGoals; k++) {
      const g = goals[k];
      if (g >= 0 && g < PED_N && PED_GOAL_STAMP[g] !== stamp) {
        PED_GOAL_STAMP[g] = stamp;
        goalsLeft++;
      }
    }
  }
  pedHeapLen = 0;
  PED_FIELD_STAMP[startIdx] = stamp;
  PED_DIST[startIdx] = 0;
  PED_GREEN_DIST[startIdx] = 0;
  PED_WIDE_DIST[startIdx] = 0;
  pedClassAt(tiles, startIdx);
  pedPush(startIdx, 0);
  const heapCap = PED_HEAP_NODE.length - 8;
  while (pedHeapLen > 0) {
    const cur = pedPop();
    if (PED_CLOSED[cur] === stamp) continue;
    PED_CLOSED[cur] = stamp;
    if (goalsLeft > 0 && PED_GOAL_STAMP[cur] === stamp) {
      goalsLeft--;
      if (goalsLeft === 0) break;
    }
    const cd = PED_DIST[cur];
    const cx = cur % MAP_SIZE;
    const cy = (cur / MAP_SIZE) | 0;
    let cCls = PED_CLASS[cur];
    if (cCls === PED_BLOCKED && cur === startIdx) cCls = PED_ANY;
    const diag = cCls === PED_ANY ? (tiles[cy][cx].diagEdges ?? 0) : 0;
    const lim = diag === 0 ? 4 : 8;
    for (let k = 0; k < lim; k++) {
      const d = PED_DIRS[k];
      const dx = d[0];
      const dy = d[1];
      if (k >= 4 && (diag & d[2]) === 0) continue;
      if (!stepAllowed(cCls, dx, dy)) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (PED_CLOSED[ni] === stamp) continue;
      const nCls = pedClassAt(tiles, ni);
      if (nCls === PED_BLOCKED || !stepAllowed(nCls, dx, dy)) continue;
      if (k >= 4 && nCls !== PED_ANY) continue;
      const step = k >= 4 ? 1.414 : 1;
      const nd = cd + step;
      if (nd > maxTiles) continue;
      if (PED_FIELD_STAMP[ni] === stamp && PED_DIST[ni] <= nd) continue;
      PED_FIELD_STAMP[ni] = stamp;
      PED_DIST[ni] = nd;
      PED_GREEN_DIST[ni] = PED_GREEN_DIST[cur] + (PED_GREEN[ni] ? step : 0);
      PED_WIDE_DIST[ni] = PED_WIDE_DIST[cur] + (PED_WIDE[ni] ? step : 0);
      if (pedHeapLen < heapCap) pedPush(ni, nd);
    }
  }
}

/** Walking distance in tiles from the last field's start to this tile, or Infinity when it was not reached. */
export function walkFieldDist(idx: number): number {
  return idx >= 0 && idx < PED_N && PED_FIELD_STAMP[idx] === pedFieldStamp ? PED_DIST[idx] : Infinity;
}

/**
 * Like walkFieldDist, but a tile walkers cannot stand on (a stop on rail track, a platform tile) is reached from its
 * nearest walkable orthogonal neighbour plus one tile.
 */
export function walkFieldDistNear(idx: number): number {
  let best = walkFieldDist(idx);
  if (best < Infinity) return best;
  const x = idx % MAP_SIZE;
  const y = (idx / MAP_SIZE) | 0;
  for (let k = 0; k < 4; k++) {
    const nx = x + PED_DIRS[k][0];
    const ny = y + PED_DIRS[k][1];
    if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
    const d = walkFieldDist(ny * MAP_SIZE + nx) + 1;
    if (d < best) best = d;
  }
  return best;
}

/**
 * Skybridges (sim/cleanTech/skybridge.ts): towers joined by a glass walkway count as walkable-adjacent, so a stop beside
 * one tower also serves the tower it is linked to. `isWalkableRoad` / `pedestrianWalkClass` are NOT changed: the bridge
 * is not a street tile, only a short cut between two buildings. The map holds both directions, building (primary) tile
 * index to linked tile indices; every use is checked against the tiles' own `skybridgeTo`, so a stale entry is harmless.
 */
const SKYBRIDGE_ADJ = new WeakMap<Tile[][], Map<number, number[]>>();

/** skybridge.ts: replaces the linked pairs for these tiles. `pairs` is flat [ownerIdx, partnerIdx, ...] (y * MAP_SIZE + x). */
export function setSkybridgeWalkLinks(tiles: Tile[][], pairs: readonly number[]): void {
  if (pairs.length < 2) {
    SKYBRIDGE_ADJ.delete(tiles);
    return;
  }
  const adj = new Map<number, number[]>();
  const add = (a: number, b: number): void => {
    const list = adj.get(a);
    if (list) list.push(b);
    else adj.set(a, [b]);
  };
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    add(pairs[i], pairs[i + 1]);
    add(pairs[i + 1], pairs[i]);
  }
  SKYBRIDGE_ADJ.set(tiles, adj);
}

/** True when the buildings whose primary tiles are (ax, ay) and (bx, by) are joined by a skybridge. Read from the tiles. */
export function isWalkableLink(tiles: Tile[][], ax: number, ay: number, bx: number, by: number): boolean {
  const a = tiles[ay]?.[ax];
  const b = tiles[by]?.[bx];
  return (
    (a?.skybridgeTo !== undefined && a.skybridgeTo.x === bx && a.skybridgeTo.y === by) ||
    (b?.skybridgeTo !== undefined && b.skybridgeTo.x === ax && b.skybridgeTo.y === ay)
  );
}

/**
 * Walk from a building tile (not itself on the pedestrian graph) to the last field's start: the best walkable tile
 * within `reach` tiles (through yards, courtyards and back lots, straight-line) plus that tile's walk, or the same walk
 * from a tower linked to this one by a skybridge plus one tile for the bridge. Infinity when none is reached.
 */
export function walkFieldDistFromBuilding(idx: number, reach = 3): number {
  let best = walkFieldDistFromBuildingDirect(idx, reach);
  const tiles = pedNetTiles;
  const adj = tiles ? SKYBRIDGE_ADJ.get(tiles) : undefined;
  if (!tiles || !adj) return best;
  const own = tiles[(idx / MAP_SIZE) | 0]?.[idx % MAP_SIZE];
  const origin = own?.multiTileOrigin;
  const pi = origin ? origin.y * MAP_SIZE + origin.x : idx;
  const partners = adj.get(pi);
  if (!partners) return best;
  for (let k = 0; k < partners.length; k++) {
    const p = partners[k];
    if (!isWalkableLink(tiles, pi % MAP_SIZE, (pi / MAP_SIZE) | 0, p % MAP_SIZE, (p / MAP_SIZE) | 0)) continue;
    const d = walkFieldDistFromBuildingDirect(p, reach) + 1;
    if (d < best) best = d;
  }
  return best;
}

function walkFieldDistFromBuildingDirect(idx: number, reach: number): number {
  let best = walkFieldDist(idx);
  if (best < Infinity) return best;
  const x = idx % MAP_SIZE;
  const y = (idx / MAP_SIZE) | 0;
  for (let dy = -reach; dy <= reach; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= MAP_SIZE) continue;
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (PED_FIELD_STAMP[ni] !== pedFieldStamp) continue;
      const d = PED_DIST[ni] + Math.hypot(dx, dy);
      if (d < best) best = d;
    }
  }
  return best;
}

/** Tiles of the last field's shortest walk to this tile that run on bike_green lanes (0 when not reached). */
export function walkFieldGreenDist(idx: number): number {
  return idx >= 0 && idx < PED_N && PED_FIELD_STAMP[idx] === pedFieldStamp ? PED_GREEN_DIST[idx] : 0;
}

/** Tiles of the last field's shortest walk to this tile that run along widened sidewalks (0 when not reached). */
export function walkFieldWideDist(idx: number): number {
  return idx >= 0 && idx < PED_N && PED_FIELD_STAMP[idx] === pedFieldStamp ? PED_WIDE_DIST[idx] : 0;
}

/**
 * Walking distances (tiles, along the pedestrian graph) from `startIdx` to each goal tile index, written to `out`
 * (Infinity = no walk within `maxTiles`). One search for all goals; no allocation.
 */
export function walkDistancesFrom(
  tiles: Tile[][],
  startIdx: number,
  goals: ArrayLike<number>,
  maxTiles: number,
  out: { [i: number]: number; length: number }
): void {
  computeWalkField(tiles, startIdx, maxTiles, goals);
  for (let k = 0; k < goals.length; k++) out[k] = walkFieldDistNear(goals[k]);
}
