/**
 * Pure road, rail, tram, bridge, and blob-cleanup helpers extracted from citySystems.ts.
 * Strict one-way dependency: citySystems.ts -> city/roadNetworkHelpers.ts (zero circular imports).
 */
import { stepToCardinalDir8 } from '../roadPlanner.ts';
import {
  BRIDGE_KIND_DEFS,
  STRUCTURE_DEFS,
  getEffectiveRoadStyle,
  getStructureDensityTier,
  hasSubwayStation,
} from '../constants.ts';
import {
  isRoadPassable,
} from '../maritime.ts';
// [feat-district-identity]
// [/feat-district-identity]
import {
  Civilization,
  Coord,
  MAP_SIZE,
  RoadStyle,
  BridgeKind,
  StructureType,
  Tile,
  UtilityShortage,
  WorldContext,
} from '../../types.ts';


export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isRoadLike(st: StructureType): boolean {
  return isRoadPassable(st);
}

export function isRailTile(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.buildProgress >= 100 &&
      (t.structure === 'rail_track' ||
        t.structure === 'rail_bridge' ||
        t.structure === 'train_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        t.structure === 'transit_hub' ||
        t.structure === 'freight_depot' ||
        t.structure === 'cargo_seaport' ||
        t.structure === 'cargo_quay' ||
        t.structure === 'rail_transfer_yard' ||
        t.structure === 'transit_portal' ||
        t.elevatedDeck?.kind === 'el_rail' ||
        t.elevatedDeck?.kind === 'hsr' ||
        t.tunnelTube?.kind === 'rail' ||
        Boolean(t.hasRailCrossing))
  );
}

export const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export const DIRS_8_X: readonly number[] = [1, -1, 0, 0, 1, 1, -1, -1];
export const DIRS_8_Y: readonly number[] = [0, 0, 1, -1, -1, 1, 1, -1];
const DIAG_EDGE_BITS: readonly number[] = [0, 0, 0, 0, 1, 2, 4, 8];
const DIAG_OPP_BITS: readonly number[] = [0, 0, 0, 0, 4, 8, 1, 2];

export function hasDiagCorridor(ct: Tile, nt: Tile, d: number): boolean {
  return (
    d < 4 ||
    ((ct.diagEdges ?? 0) & DIAG_EDGE_BITS[d]) !== 0 ||
    ((nt.diagEdges ?? 0) & DIAG_OPP_BITS[d]) !== 0
  );
}

export function isSubwayLayerNode(t: Tile): boolean {
  return Boolean(
    t.subwayTunnel ||
      hasSubwayStation(t) ||
      t.structure === 'transit_portal' ||
      t.tunnelTube?.kind === 'rail'
  );
}

/**
 * Diagonal 8-connected corridor test for underground subway routing:
 * uses `subwayDiagEdges` between subway/station/portal tiles without leaking surface road `diagEdges`
 * into underground bores (or vice versa).
 */
export function hasSubwayDiagCorridor(ct: Tile, nt: Tile, d: number): boolean {
  if (d < 4) return true;
  if (isSubwayLayerNode(ct) && isSubwayLayerNode(nt)) {
    return (
      ((ct.subwayDiagEdges ?? 0) & DIAG_EDGE_BITS[d]) !== 0 ||
      ((nt.subwayDiagEdges ?? 0) & DIAG_OPP_BITS[d]) !== 0
    );
  }
  if (
    !ct.subwayTunnel &&
    !nt.subwayTunnel &&
    (ct.structure === 'transit_portal' || isRailTile(ct)) &&
    (nt.structure === 'transit_portal' || isRailTile(nt))
  ) {
    return hasDiagCorridor(ct, nt, d);
  }
  return false;
}

export interface ShortestGridPathOptions {
  mode?: 'surface' | 'subway';
  allowDiag?: (ct: Tile, nt: Tile, d: number) => boolean;
  /** Extra veto on any step (orthogonal or diagonal) between two tiles; only consulted when a tile grid is available. */
  allowStep?: (ct: Tile, nt: Tile, d: number) => boolean;
}

let lastEvaluatedTiles: Tile[][] | null = null;
export function setLastEvaluatedTiles(tiles: Tile[][] | null): void {
  lastEvaluatedTiles = tiles;
}
export const lastWearTickByGrid = new WeakMap<Tile[][], number>();

const TOTAL_TILES = MAP_SIZE * MAP_SIZE;
const PATH_VISITED_STAMP = new Uint32Array(TOTAL_TILES);
const PATH_PARENT_BUF = new Int32Array(TOTAL_TILES);
const PATH_DIST_BUF = new Int16Array(TOTAL_TILES);
const PATH_QUEUE_BUF = new Int32Array(TOTAL_TILES);
let pathStampCounter = 1;
let pathScratchInUse = false;


export function endpointKey(a: Coord, b: Coord): string {
  const aFirst = a.x < b.x || (a.x === b.x && a.y <= b.y);
  const lo = aFirst ? a : b;
  const hi = aFirst ? b : a;
  return `${lo.x}.${lo.y}~${hi.x}.${hi.y}`;
}

export interface StationNetworkEdge {
  i: number;
  j: number;
  path: Coord[];
}

/** Subway stations each surface station is tried against when deciding if a portal links it to the subway. */
export const PORTAL_PROBE_NEAREST = 4;
/** Hard cap on those grid searches per civ per evaluation. */
export const PORTAL_PROBE_BUDGET = 64;

/**
 * Connects stations into a spanning forest of adjacent-station segments (one tree per connected network) instead of
 * one line per station pair. Candidate pairs are each station's nearest neighbours (plus a bounded cross-network
 * fallback), then the shortest routes win (Kruskal), so a route that runs through another station is superseded by
 * the two shorter segments. Result size is at most `stations - 1`, further bounded by `maxEdges`.
 */
export function buildStationNetworkEdges(
  stations: readonly Coord[],
  findPath: (a: Coord, b: Coord) => Coord[] | null,
  maxEdges = 40
): StationNetworkEdge[] {
  const n = stations.length;
  if (n < 2) return [];
  const tried = new Set<number>();
  const cand: StationNetworkEdge[] = [];
  const tryPair = (p: number, q: number): StationNetworkEdge | null => {
    const i = Math.min(p, q);
    const j = Math.max(p, q);
    const key = i * n + j;
    if (tried.has(key)) return null;
    tried.add(key);
    const path = findPath(stations[i], stations[j]);
    if (!path || path.length < 1) return null;
    const e = { i, j, path };
    cand.push(e);
    return e;
  };
  const NEAREST_K = 5;
  // Pairwise distances once (n^2 hypots instead of n^2 log n inside the sort comparator). Same Math.hypot values, so
  // ties break exactly as before.
  const dist = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const si = stations[i];
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(stations[j].x - si.x, stations[j].y - si.y);
      dist[i * n + j] = d;
      dist[j * n + i] = d;
    }
  }
  // Each station's NEAREST_K closest others by (distance, index): the first K of the original stable sort over j
  // ascending, kept as a tiny insertion-sorted window.
  const nearIdx = new Int32Array(NEAREST_K);
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    const rowBase = i * n;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const dj = dist[rowBase + j];
      if (cnt === NEAREST_K && dj >= dist[rowBase + nearIdx[NEAREST_K - 1]]) continue;
      // j ascends, so an equal distance already in the window keeps its (earlier) place: insert after equals.
      let pos = cnt < NEAREST_K ? cnt : NEAREST_K - 1;
      while (pos > 0 && dist[rowBase + nearIdx[pos - 1]] > dj) {
        if (pos < NEAREST_K) nearIdx[pos] = nearIdx[pos - 1];
        pos--;
      }
      nearIdx[pos] = j;
      if (cnt < NEAREST_K) cnt++;
    }
    for (let k = 0; k < cnt; k++) tryPair(i, nearIdx[k]);
  }
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const accepted: StationNetworkEdge[] = [];
  let comps = n;
  const accept = (e: StationNetworkEdge): void => {
    const ri = find(e.i);
    const rj = find(e.j);
    if (ri === rj) return;
    parent[ri] = rj;
    comps--;
    accepted.push(e);
  };
  cand.sort((p, q) => p.path.length - q.path.length || p.i - q.i || p.j - q.j);
  for (const e of cand) accept(e);
  // Networks the nearest-neighbour pass missed: try cross-network pairs by distance, with a hard pathfinding budget.
  if (comps > 1 && n <= 80) {
    const cross: Array<{ i: number; j: number; d: number }> = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (tried.has(i * n + j)) continue;
        cross.push({ i, j, d: dist[i * n + j] });
      }
    }
    cross.sort((p, q) => p.d - q.d || p.i - q.i || p.j - q.j);
    let budget = 3 * n;
    for (const c of cross) {
      if (comps <= 1 || budget <= 0) break;
      if (find(c.i) === find(c.j)) continue;
      budget--;
      const e = tryPair(c.i, c.j);
      if (e) accept(e);
    }
  }
  return accepted.length > maxEdges ? accepted.slice(0, maxEdges) : accepted;
}

/**
 * The `k` stations closest to `from` by (Manhattan distance, y, x), in that order: one pass over a small
 * insertion-sorted window instead of sorting (and allocating for) every station. Same result as
 * `stations.map(...).sort((p, q) => p.d - q.d || p.y - q.y || p.x - q.x).slice(0, k)`.
 */
export function nearestStationsByDistance(stations: readonly Tile[], from: Coord, k: number): Tile[] {
  const nearest: Tile[] = [];
  const nearestD: number[] = [];
  for (let mi = 0; mi < stations.length; mi++) {
    const m = stations[mi];
    const d = Math.abs(m.x - from.x) + Math.abs(m.y - from.y);
    let pos = nearest.length;
    if (pos === k) {
      const w = nearest[pos - 1];
      const wd = nearestD[pos - 1];
      if (d > wd || (d === wd && (m.y > w.y || (m.y === w.y && m.x >= w.x)))) continue;
      pos--;
    } else {
      nearest.push(m);
      nearestD.push(d);
    }
    while (pos > 0) {
      const o = nearest[pos - 1];
      const od = nearestD[pos - 1];
      if (od < d || (od === d && (o.y < m.y || (o.y === m.y && o.x <= m.x)))) break;
      nearest[pos] = o;
      nearestD[pos] = od;
      pos--;
    }
    nearest[pos] = m;
    nearestD[pos] = d;
  }
  return nearest;
}

interface ChainedStationCorridor {
  from: Coord;
  to: Coord;
  stops: Coord[];
  path: Coord[];
}

/**
 * Decomposes a spanning tree of station-to-station edges into maximal full-corridor multi-stop lines
 * (longest trunk first, then branch lines meeting at interchange hubs) instead of fragmented 2-station shuttles.
 */
export function chainStationNetworkEdges(
  stations: readonly Coord[],
  edges: readonly StationNetworkEdge[]
): ChainedStationCorridor[] {
  if (edges.length === 0) return [];
  const n = stations.length;
  // Adjacency in CSR form, neighbours in edge order (same visiting order as the per-node arrays it replaces).
  const adjStart = new Int32Array(n + 1);
  for (let ei = 0; ei < edges.length; ei++) {
    adjStart[edges[ei].i + 1]++;
    adjStart[edges[ei].j + 1]++;
  }
  for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
  const adjEdge = new Int32Array(adjStart[n]);
  const adjTo = new Int32Array(adjStart[n]);
  const adjFill = adjStart.slice(0, n);
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    adjEdge[adjFill[e.i]] = ei;
    adjTo[adjFill[e.i]++] = e.j;
    adjEdge[adjFill[e.j]] = ei;
    adjTo[adjFill[e.j]++] = e.i;
  }
  const usedEdge = new Uint8Array(edges.length);
  const chains: ChainedStationCorridor[] = [];
  const ord = new Int32Array(n);
  for (let i = 0; i < n; i++) ord[i] = stations[i].y * MAP_SIZE + stations[i].x;
  const coordKeyOrd = (idx: number): number => ord[idx];

  // BFS scratch shared by every probe: the walk order is the visited list, and the arrays are reset per call.
  const parent = new Int32Array(n);
  const parentEdge = new Int32Array(n);
  const dist = new Int32Array(n);
  const bq = new Int32Array(n);
  let bfsVisited = 0;
  const bfsFarthest = (start: number): number => {
    parent.fill(-1);
    parentEdge.fill(-1);
    dist.fill(-1);
    bq[0] = start;
    dist[start] = 0;
    let qLen = 1;
    let head = 0;
    let far = start;
    while (head < qLen) {
      const u = bq[head++];
      if (dist[u] > dist[far] || (dist[u] === dist[far] && ord[u] < ord[far])) far = u;
      for (let k = adjStart[u], kEnd = adjStart[u + 1]; k < kEnd; k++) {
        const ei = adjEdge[k];
        const to = adjTo[k];
        if (usedEdge[ei] !== 0 || dist[to] !== -1) continue;
        dist[to] = dist[u] + 1;
        parent[to] = u;
        parentEdge[to] = ei;
        bq[qLen++] = to;
      }
    }
    bfsVisited = qLen;
    return far;
  };

  while (true) {
    // Pick the largest remaining unused connected component so the main trunk is always Line 1.
    const compSeen = new Uint8Array(n);
    let bestSeed = -1;
    let bestSize = 0;
    for (let i = 0; i < n; i++) {
      if (compSeen[i]) continue;
      let hasFree = false;
      for (let k = adjStart[i], kEnd = adjStart[i + 1]; k < kEnd; k++) {
        if (!usedEdge[adjEdge[k]]) {
          hasFree = true;
          break;
        }
      }
      if (!hasFree) continue;
      bfsFarthest(i);
      for (let v = 0; v < bfsVisited; v++) compSeen[bq[v]] = 1;
      if (bfsVisited > bestSize) {
        bestSize = bfsVisited;
        bestSeed = i;
      }
    }
    if (bestSeed === -1 || bestSize < 2) break;

    const pass1Far = bfsFarthest(bestSeed);
    const pass2Far = bfsFarthest(pass1Far);
    const nodeSeq: number[] = [];
    const edgeSeq: number[] = [];
    let cur = pass2Far;
    while (cur !== -1) {
      nodeSeq.push(cur);
      const pe = parentEdge[cur];
      if (pe !== -1) edgeSeq.push(pe);
      cur = parent[cur];
    }
    if (nodeSeq.length < 2) break;
    // Canonical orientation: smaller coordinate order at `from` for stable IDs and route continuity.
    if (coordKeyOrd(nodeSeq[0]) > coordKeyOrd(nodeSeq[nodeSeq.length - 1])) {
      nodeSeq.reverse();
      edgeSeq.reverse();
    }
    const fullPath: Coord[] = [];
    for (let leg = 0; leg < edgeSeq.length; leg++) {
      const ei = edgeSeq[leg];
      usedEdge[ei] = 1;
      const e = edges[ei];
      const u = nodeSeq[leg];
      const forward = e.i === u;
      const len = e.path.length;
      for (let k = 0; k < len; k++) {
        if (leg > 0 && k === 0) continue;
        const pt = e.path[forward ? k : len - 1 - k];
        fullPath.push({ x: pt.x, y: pt.y });
      }
    }
    if (fullPath.length >= 2) {
      chains.push({
        from: { x: stations[nodeSeq[0]].x, y: stations[nodeSeq[0]].y },
        to: { x: stations[nodeSeq[nodeSeq.length - 1]].x, y: stations[nodeSeq[nodeSeq.length - 1]].y },
        stops: nodeSeq.slice(1, -1).map((idx) => ({ x: stations[idx].x, y: stations[idx].y })),
        path: fullPath,
      });
    }
  }
  return chains;
}

export function findShortestGridPath(
  start: Coord,
  goal: Coord,
  passable: (x: number, y: number) => boolean,
  maxSteps = 380,
  tilesOpt?: Tile[][] | null,
  opts?: ShortestGridPathOptions
): Coord[] | null {
  if (!inBounds(start.x, start.y) || !inBounds(goal.x, goal.y)) return null;
  if (!passable(start.x, start.y) || !passable(goal.x, goal.y)) return null;
  if (start.x === goal.x && start.y === goal.y) return [{ x: start.x, y: start.y }];

  const grid = tilesOpt === undefined ? lastEvaluatedTiles : tilesOpt;
  const diagFn = opts?.allowDiag ?? (opts?.mode === 'subway' ? hasSubwayDiagCorridor : hasDiagCorridor);
  const stepFn = opts?.allowStep;
  const startIdx = start.y * MAP_SIZE + start.x;
  const goalIdx = goal.y * MAP_SIZE + goal.x;

  if (pathScratchInUse) {
    const visited = new Uint8Array(TOTAL_TILES);
    const parent = new Int32Array(TOTAL_TILES).fill(-1);
    const dist = new Int16Array(TOTAL_TILES).fill(-1);
    const queue: number[] = [startIdx];
    visited[startIdx] = 1;
    dist[startIdx] = 0;
    let head = 0;
    while (head < queue.length) {
      const curIdx = queue[head++];
      const curDist = dist[curIdx];
      if (curDist >= maxSteps) continue;
      const cx = curIdx % MAP_SIZE;
      const cy = (curIdx / MAP_SIZE) | 0;
      const ct = grid ? grid[cy]?.[cx] : undefined;
      const dirCount = ct ? 8 : 4;
      for (let d = 0; d < dirCount; d++) {
        const nx = cx + DIRS_8_X[d];
        const ny = cy + DIRS_8_Y[d];
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        if (d >= 4) {
          const nt = grid![ny]?.[nx];
          if (!nt || !diagFn(ct!, nt, d)) continue;
        }
        if (stepFn && ct) {
          const nt2 = grid![ny]?.[nx];
          if (!nt2 || !stepFn(ct, nt2, d)) continue;
        }
        const nIdx = ny * MAP_SIZE + nx;
        if (visited[nIdx] || !passable(nx, ny)) continue;
        visited[nIdx] = 1;
        parent[nIdx] = curIdx;
        dist[nIdx] = curDist + 1;
        if (nIdx === goalIdx) {
          const path: Coord[] = [];
          let p = goalIdx;
          while (p !== -1) {
            path.push({ x: p % MAP_SIZE, y: (p / MAP_SIZE) | 0 });
            p = parent[p];
          }
          path.reverse();
          return path;
        }
        queue.push(nIdx);
      }
    }
    return null;
  }

  pathScratchInUse = true;
  try {
    pathStampCounter++;
    if (pathStampCounter >= 0xfffffffe) {
      PATH_VISITED_STAMP.fill(0);
      pathStampCounter = 1;
    }
    const stamp = pathStampCounter;
    PATH_VISITED_STAMP[startIdx] = stamp;
    PATH_PARENT_BUF[startIdx] = -1;
    PATH_DIST_BUF[startIdx] = 0;
    PATH_QUEUE_BUF[0] = startIdx;
    let qLen = 1;
    let head = 0;

    while (head < qLen) {
      const curIdx = PATH_QUEUE_BUF[head++];
      const curDist = PATH_DIST_BUF[curIdx];
      if (curDist >= maxSteps) continue;
      const cx = curIdx % MAP_SIZE;
      const cy = (curIdx / MAP_SIZE) | 0;
      const ct = grid ? grid[cy]?.[cx] : undefined;
      const dirCount = ct ? 8 : 4;

      for (let d = 0; d < dirCount; d++) {
        const nx = cx + DIRS_8_X[d];
        const ny = cy + DIRS_8_Y[d];
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        if (d >= 4) {
          const nt = grid![ny]?.[nx];
          if (!nt || !diagFn(ct!, nt, d)) continue;
        }
        if (stepFn && ct) {
          const nt2 = grid![ny]?.[nx];
          if (!nt2 || !stepFn(ct, nt2, d)) continue;
        }
        const remBound = ct
          ? Math.max(Math.abs(nx - goal.x), Math.abs(ny - goal.y))
          : Math.abs(nx - goal.x) + Math.abs(ny - goal.y);
        if (curDist + 1 + remBound > maxSteps) continue;
        const nIdx = ny * MAP_SIZE + nx;
        if (PATH_VISITED_STAMP[nIdx] === stamp || !passable(nx, ny)) continue;
        PATH_VISITED_STAMP[nIdx] = stamp;
        PATH_PARENT_BUF[nIdx] = curIdx;
        PATH_DIST_BUF[nIdx] = curDist + 1;
        if (nIdx === goalIdx) {
          const path: Coord[] = [];
          let p = goalIdx;
          while (p !== -1) {
            path.push({ x: p % MAP_SIZE, y: (p / MAP_SIZE) | 0 });
            p = PATH_PARENT_BUF[p];
          }
          path.reverse();
          return path;
        }
        PATH_QUEUE_BUF[qLen++] = nIdx;
      }
    }
    return null;
  } finally {
    pathScratchInUse = false;
  }
}

function isPavedSlab(st: StructureType): boolean {
  return st === 'road' || st === 'bridge';
}

export function isPavedSlabTile(t: Tile): boolean {
  return (
    isPavedSlab(t.structure) &&
    !t.elevatedDeck &&
    t.roadStyle !== 'highway_elevated' &&
    !t.diagEdges &&
    !t.curveGeom &&
    !t.manualStopKind &&
    !t.hasSubwayStation &&
    !t.hasRailCrossing &&
    !t.isTunnel &&
    !t.tunnelTube &&
    !t.hasOverpass &&
    !t.hasBusStop &&
    !t.hasTourBusStop
  );
}

/**
 * A tile the street tramway renderer can draw track on: a plain ground road (no elevated deck, tunnel, or
 * pedestrian street / bridge / roundabout, which draw no tram track). Tram stops and tram routes use only these.
 */
export function isTramStopTile(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.structure === 'road' &&
      t.elevation > 0 &&
      t.terrain !== 'water' &&
      t.terrain !== 'deep_water' &&
      t.terrain !== 'lava' &&
      !t.elevatedDeck &&
      !t.tunnelTube &&
      !t.isTunnel &&
      t.roadStyle !== 'highway_elevated'
  );
}

function isSameBuildingFootprint(pt: Tile, anchor: Coord): boolean {
  if (pt.x === anchor.x && pt.y === anchor.y) return true;
  const orig = pt.multiTileOrigin;
  return orig != null && orig.x === anchor.x && orig.y === anchor.y;
}

export function isBusRouteTilePassable(
  tiles: Tile[][],
  dTile: Coord,
  goal: Coord,
  px: number,
  py: number
): boolean {
  const pt = tiles[py]?.[px];
  if (!pt || pt.terrain === 'lava') return false;
  const isWater = pt.elevation <= 0 || pt.terrain === 'water' || pt.terrain === 'deep_water';
  if (isWater) {
    return (
      pt.structure === 'bridge' ||
      pt.structure === 'drawbridge' ||
      pt.elevatedDeck?.kind === 'highway'
    );
  }
  if (isSameBuildingFootprint(pt, dTile) || isSameBuildingFootprint(pt, goal)) return true;
  if (isRoadPassable(pt) || pt.structure === 'pedestrian_street') return true;
  if (pt.structure === 'none') {
    return (
      Math.abs(px - dTile.x) + Math.abs(py - dTile.y) <= 1 ||
      Math.abs(px - goal.x) + Math.abs(py - goal.y) <= 1
    );
  }
  return false;
}

const TRAM_COST_PLAIN = 3;
const TRAM_COST_PREFERRED = 2;
const TRAM_HEAP = new Int32Array(TOTAL_TILES * 2);
const TRAM_G = new Int32Array(TOTAL_TILES);
const TRAM_G_STAMP = new Uint32Array(TOTAL_TILES);
const TRAM_PARENT = new Int32Array(TOTAL_TILES);
let tramStampCounter = 1;

/**
 * Weighted (A*) tram route over ground roads; tiles already carrying tram track or on a 'bus_tram' avenue are
 * cheaper, so new lines follow the existing tram avenues. Endpoints are always allowed. Bounded by `maxSteps`.
 */
export function findTramPath(tiles: Tile[][], a: Coord, b: Coord, maxSteps: number): Coord[] | null {
  const startIdx = a.y * MAP_SIZE + a.x;
  const goalIdx = b.y * MAP_SIZE + b.x;
  if (startIdx === goalIdx) return null;
  const startTile = tiles[a.y]?.[a.x];
  const goalTile = tiles[b.y]?.[b.x];
  if (
    !startTile ||
    !goalTile ||
    startTile.elevation <= 0 ||
    goalTile.elevation <= 0 ||
    startTile.terrain === 'water' ||
    startTile.terrain === 'deep_water' ||
    startTile.terrain === 'lava' ||
    goalTile.terrain === 'water' ||
    goalTile.terrain === 'deep_water' ||
    goalTile.terrain === 'lava'
  ) {
    return null;
  }
  tramStampCounter++;
  if (tramStampCounter >= 0xfffffffe) {
    TRAM_G_STAMP.fill(0);
    tramStampCounter = 1;
  }
  const stamp = tramStampCounter;
  const limit = maxSteps * TRAM_COST_PLAIN;
  // Binary min-heap of (f, idx) pairs
  let size = 0;
  const push = (f: number, idx: number): void => {
    let i = size++;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (TRAM_HEAP[par * 2] <= f) break;
      TRAM_HEAP[i * 2] = TRAM_HEAP[par * 2];
      TRAM_HEAP[i * 2 + 1] = TRAM_HEAP[par * 2 + 1];
      i = par;
    }
    TRAM_HEAP[i * 2] = f;
    TRAM_HEAP[i * 2 + 1] = idx;
  };
  const h = (x: number, y: number): number => (Math.abs(x - b.x) + Math.abs(y - b.y)) * TRAM_COST_PREFERRED;
  TRAM_G_STAMP[startIdx] = stamp;
  TRAM_G[startIdx] = 0;
  TRAM_PARENT[startIdx] = -1;
  push(h(a.x, a.y), startIdx);
  while (size > 0) {
    const curF = TRAM_HEAP[0];
    const curIdx = TRAM_HEAP[1];
    // pop
    size--;
    if (size > 0) {
      const lf = TRAM_HEAP[size * 2];
      const li = TRAM_HEAP[size * 2 + 1];
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= size) break;
        if (c + 1 < size && TRAM_HEAP[(c + 1) * 2] < TRAM_HEAP[c * 2]) c++;
        if (TRAM_HEAP[c * 2] >= lf) break;
        TRAM_HEAP[i * 2] = TRAM_HEAP[c * 2];
        TRAM_HEAP[i * 2 + 1] = TRAM_HEAP[c * 2 + 1];
        i = c;
      }
      TRAM_HEAP[i * 2] = lf;
      TRAM_HEAP[i * 2 + 1] = li;
    }
    const cx = curIdx % MAP_SIZE;
    const cy = (curIdx / MAP_SIZE) | 0;
    const curG = TRAM_G[curIdx];
    if (curF > curG + h(cx, cy)) continue; // stale heap entry
    if (curIdx === goalIdx) {
      const path: Coord[] = [];
      let p = goalIdx;
      while (p !== -1) {
        path.push({ x: p % MAP_SIZE, y: (p / MAP_SIZE) | 0 });
        p = TRAM_PARENT[p];
      }
      path.reverse();
      return path;
    }
    for (let d = 0; d < 4; d++) {
      const nx = cx + ORTHO_DIRS[d][0];
      const ny = cy + ORTHO_DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      let step: number;
      if (nIdx === goalIdx) {
        step = TRAM_COST_PREFERRED;
      } else {
        const nt = tiles[ny][nx];
        if (!isTramStopTile(nt)) continue;
        step = nt.tramRouteMask || getEffectiveRoadStyle(nt) === 'bus_tram' ? TRAM_COST_PREFERRED : TRAM_COST_PLAIN;
      }
      const ng = curG + step;
      const nf = ng + h(nx, ny);
      if (nf > limit) continue;
      if (TRAM_G_STAMP[nIdx] === stamp && TRAM_G[nIdx] <= ng) continue;
      TRAM_G_STAMP[nIdx] = stamp;
      TRAM_G[nIdx] = ng;
      TRAM_PARENT[nIdx] = curIdx;
      if (size < TOTAL_TILES) push(nf, nIdx);
    }
  }
  return null;
}

/** Max tram stops considered per civ per evaluation (bounds the pathfinding work). */
export const MAX_TRAM_STOPS_PER_CIV = 24;
/** Stops farther apart than this (tiles) never share a line chain. */
const TRAM_CHAIN_LINK_DIST = 48;

/**
 * Order tram stops into geographic chains: single-linkage components (within TRAM_CHAIN_LINK_DIST), each started
 * from the endpoint farthest from its centroid and extended by nearest unvisited stop.
 */
export function orderTramStopChains(stops: readonly Tile[]): Tile[][] {
  const n = stops.length;
  const comp = new Int32Array(n).fill(-1);
  const chains: Tile[][] = [];
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue;
    const members: number[] = [s];
    comp[s] = s;
    for (let qi = 0; qi < members.length; qi++) {
      const m = stops[members[qi]];
      for (let o = 0; o < n; o++) {
        if (comp[o] !== -1) continue;
        if (Math.hypot(stops[o].x - m.x, stops[o].y - m.y) <= TRAM_CHAIN_LINK_DIST) {
          comp[o] = s;
          members.push(o);
        }
      }
    }
    let cx = 0;
    let cy = 0;
    for (const m of members) {
      cx += stops[m].x;
      cy += stops[m].y;
    }
    cx /= members.length;
    cy /= members.length;
    let startK = 0;
    let startD = -1;
    members.forEach((m, k) => {
      const d = Math.hypot(stops[m].x - cx, stops[m].y - cy);
      if (d > startD + 1e-9) {
        startD = d;
        startK = k;
      }
    });
    const remaining = members.slice();
    const chain: Tile[] = [stops[remaining.splice(startK, 1)[0]]];
    while (remaining.length > 0) {
      const last = chain[chain.length - 1];
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < remaining.length; k++) {
        const o = stops[remaining[k]];
        const d = Math.abs(o.x - last.x) + Math.abs(o.y - last.y);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      chain.push(stops[remaining.splice(best, 1)[0]]);
    }
    chains.push(chain);
  }
  return chains;
}

export function isNetworkAnchor(st: StructureType): boolean {
  return (
    isRoadLike(st) ||
    st === 'roundabout' ||
    st === 'toll_booth' ||
    st === 'highway_ramp' ||
    st === 'highway_interchange' ||
    st === 'town_hall' ||
    st === 'dock' ||
    st === 'ferry_terminal' ||
    st === 'ferry_transit_hub' ||
    st === 'airdock' ||
    st === 'airfield' ||
    st === 'air_terminal' ||
    st === 'regional_airport' ||
    st === 'international_airport' ||
    st === 'cruise_terminal' ||
    st === 'cruise_pier' ||
    st === 'pedestrian_street' ||
    st === 'transit_depot' ||
    st === 'tour_bus_depot' ||
    st === 'metro_station' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
    st === 'rail_transfer_yard' ||
    st === 'gondola_station' ||
    st === 'funicular_station' ||
    st === 'bike_share_dock' ||
    st === 'freight_depot' ||
    st === 'cargo_seaport' ||
    st === 'cargo_quay' ||
    st === 'parking_garage' ||
    st === 'transit_portal' ||
    st === 'spaceport'
  );
}

export function isNetworkAnchorTile(t: Tile): boolean {
  return (
    isNetworkAnchor(t.structure) ||
    t.elevatedDeck?.kind === 'highway' ||
    t.tunnelTube?.kind === 'road'
  );
}

export function isCityBlockTile(t: Tile): boolean {
  return (
    t.elevation > 0 &&
    t.terrain !== 'lava' &&
    !isNetworkAnchor(t.structure) &&
    t.structure !== 'canal' &&
    t.structure !== 'aqueduct' &&
    t.structure !== 'wall' &&
    t.structure !== 'rail_track' &&
    t.structure !== 'rail_bridge' &&
    (t.zone !== 'none' || (t.structure !== 'none' && t.structure !== 'ruins'))
  );
}

export function wouldCreateRoad2x2(
  tiles: Tile[][],
  x: number,
  y: number,
  extraPaved?: ReadonlySet<string>
): boolean {
  const hasPaved = (px: number, py: number): boolean => {
    if (px === x && py === y) return true;
    if (!inBounds(px, py)) return false;
    if (extraPaved?.has(`${px},${py}`)) return true;
    return isPavedSlabTile(tiles[py][px]);
  };

  for (const [ox, oy] of [
    [-1, -1],
    [0, -1],
    [-1, 0],
    [0, 0],
  ] as const) {
    const x0 = x + ox;
    const y0 = y + oy;
    if (
      hasPaved(x0, y0) &&
      hasPaved(x0 + 1, y0) &&
      hasPaved(x0, y0 + 1) &&
      hasPaved(x0 + 1, y0 + 1)
    ) {
      return true;
    }
  }
  return false;
}

function isBuildableRoadSpot(t: Tile | undefined): boolean {
  return Boolean(
    t && t.structure === 'none' && t.elevation > 0 && t.elevation < 3 && t.terrain !== 'lava'
  );
}

/** How long (in ticks) a player demolition keeps the city AI from re-laying that tile. */
export const PLAYER_CLEAR_STAMP_TICKS = 300;

/** Remember that the player just removed this tile (see WorldContext.playerClearedUntil). */
export function stampPlayerCleared(
  ctx: WorldContext,
  x: number,
  y: number,
  ticks = PLAYER_CLEAR_STAMP_TICKS
): void {
  const map = (ctx.playerClearedUntil ??= new Map<number, number>());
  if (map.size > 256) {
    for (const [k, until] of map) if (until < ctx.totalTicks) map.delete(k);
  }
  map.set(y * MAP_SIZE + x, ctx.totalTicks + ticks);
}

/** True while the player's demolition stamp on this tile is live; the AI road connectors must not re-lay it. */
export function isPlayerCleared(ctx: WorldContext, x: number, y: number): boolean {
  const map = ctx.playerClearedUntil;
  if (!map || map.size === 0) return false;
  const until = map.get(y * MAP_SIZE + x);
  return until !== undefined && until >= ctx.totalTicks;
}

/** Cheapest road-capable shallow-water bridge the civ's era allows for a span of `spanLen` tiles. */
function cheapestAiBridgeKind(era: number, spanLen: number): BridgeKind {
  let best: BridgeKind = 'wooden_trestle';
  let bestCost = Infinity;
  for (const def of Object.values(BRIDGE_KIND_DEFS)) {
    if (!def.allowRoad || def.id === 'drawbridge') continue;
    if (def.minEra > era || def.maxSpan < spanLen) continue;
    const cost = def.woodCost + def.stoneCost + def.goldCost;
    if (cost < bestCost) {
      bestCost = cost;
      best = def.id;
    }
  }
  return best;
}

function traceLPath(
  tiles: Tile[][],
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  horizontalFirst: boolean,
  blocked?: (x: number, y: number) => boolean
): { x: number; y: number }[] | null {
  const coords: { x: number; y: number }[] = [];
  const planned = new Set<string>();
  const stepTo = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const dx = Math.sign(x1 - x0);
    const dy = Math.sign(y1 - y0);
    let cx = x0;
    let cy = y0;
    while (true) {
      if (!inBounds(cx, cy)) return false;
      const t = tiles[cy][cx];
      if (!isNetworkAnchor(t.structure)) {
        if (!isBuildableRoadSpot(t) || wouldCreateRoad2x2(tiles, cx, cy, planned) || blocked?.(cx, cy)) {
          return false;
        }
        const key = `${cx},${cy}`;
        if (!planned.has(key)) {
          planned.add(key);
          coords.push({ x: cx, y: cy });
        }
      }
      if (cx === x1 && cy === y1) break;
      cx += dx;
      cy += dy;
    }
    return true;
  };

  if (horizontalFirst) {
    if (!stepTo(startX, startY, endX, startY)) return null;
    if (!stepTo(endX, startY, endX, endY)) return null;
  } else {
    if (!stepTo(startX, startY, startX, endY)) return null;
    if (!stepTo(startX, endY, endX, endY)) return null;
  }
  return coords;
}

/**
 * Style for a road tile created by automatic linking. It follows a neighbouring street's look, but never copies a
 * motorway style: a link road is an ordinary street, so a highway island must not spread highway tiles.
 */
function linkRoadStyle(source: RoadStyle | undefined): RoadStyle {
  const style = source ?? 'cobble';
  return style === 'highway' || style === 'highway_elevated' ? 'cobble' : style;
}

/** How far (box distance) `connectSiteToRoadNetwork` looks for a road or anchor to link a new plot into. */
export const ROAD_LINK_ANCHOR_RADIUS = 15;
/** With no anchor that close, the link falls back to the capital when it is at most this far (Manhattan distance). */
export const ROAD_LINK_CAPITAL_REACH = 20;
/**
 * How far from the plot a link road can run: the capital fallback's reach plus the curbside tile the road starts from.
 * A caller that keeps tiles out of the link's way (by marking them as obstacles first) must cover at least this far.
 */
export const ROAD_LINK_MAX_REACH = Math.max(ROAD_LINK_ANCHOR_RADIUS, ROAD_LINK_CAPITAL_REACH) + 1;

/**
 * Connects a new city plot cleanly to the nearest street/avenue/anchor of `civ`
 * using short L-shaped branches that avoid creating 2x2 paved road blobs.
 */
export function connectSiteToRoadNetwork(
  ctx: WorldContext,
  civ: Civilization,
  target: Tile
): Coord[] {
  const created: Coord[] = [];
  // Already adjacent to a street, bridge, gate, or Town Hall.
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = target.x + dx;
    const ny = target.y + dy;
    if (!inBounds(nx, ny)) continue;
    if (isNetworkAnchor(ctx.tiles[ny][nx].structure)) {
      return created;
    }
  }

  let anchor: Tile | null = null;
  let bestDist = Infinity;
  const searchRadius = ROAD_LINK_ANCHOR_RADIUS;
  for (let dy = -searchRadius; dy <= searchRadius; dy++) {
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const nx = target.x + dx;
      const ny = target.y + dy;
      if (!inBounds(nx, ny)) continue;
      const cand = ctx.tiles[ny][nx];
      if (!isNetworkAnchor(cand.structure)) continue;
      if (cand.ownerCivId !== civ.id && cand.ownerCivId !== null) continue;
      const dist = Math.abs(dx) + Math.abs(dy);
      const priorityBias = cand.roadConnected || cand.structure === 'town_hall' ? 0 : 1.5;
      if (dist + priorityBias < bestDist) {
        bestDist = dist + priorityBias;
        anchor = cand;
      }
    }
  }

  if (!anchor && civ.capital && inBounds(civ.capital.x, civ.capital.y)) {
    const dCap = Math.abs(civ.capital.x - target.x) + Math.abs(civ.capital.y - target.y);
    if (dCap <= ROAD_LINK_CAPITAL_REACH) {
      anchor = ctx.tiles[civ.capital.y][civ.capital.x];
    }
  }
  if (!anchor) return created;

  // Pick a clean orthogonal curbside tile next to target to connect into.
  let bestPath: { x: number; y: number }[] | null = null;
  const curbOffsets = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  for (const [dx, dy] of curbOffsets) {
    const sx = target.x + dx;
    const sy = target.y + dy;
    if (!inBounds(sx, sy)) continue;
    const startTile = ctx.tiles[sy][sx];
    if (!isBuildableRoadSpot(startTile) && !isNetworkAnchor(startTile.structure)) continue;

    for (const horizontalFirst of [true, false]) {
      const path = traceLPath(ctx.tiles, sx, sy, anchor.x, anchor.y, horizontalFirst, (px, py) =>
        isPlayerCleared(ctx, px, py)
      );
      if (!path) continue;
      if (!bestPath || path.length < bestPath.length) {
        bestPath = path;
      }
    }
  }

  if (!bestPath) return created;
  const anchorStyle = getEffectiveRoadStyle(anchor);
  for (const p of bestPath) {
    const t = ctx.tiles[p.y][p.x];
    if (!isBuildableRoadSpot(t) || isPlayerCleared(ctx, p.x, p.y)) continue;
    if (wouldCreateRoad2x2(ctx.tiles, p.x, p.y)) continue;
    t.ownerCivId = civ.id;
    t.structure = 'road';
    t.roadStyle = linkRoadStyle(anchor.structure === 'road' || anchor.structure === 'bridge' ? anchorStyle : undefined);
    t.structureEra = civ.era;
    t.level = 1;
    t.hp = STRUCTURE_DEFS.road.maxHp;
    t.maxHp = STRUCTURE_DEFS.road.maxHp;
    t.buildProgress = 100;
    ctx.markTileDirty?.(p.x, p.y);
    created.push({ x: p.x, y: p.y });
  }
  return created;
}

/** Scratch for isLocalBridgeConnectedWithoutCell: the 5x5 window around the cell, as anchor flags + BFS state. */
const LOCAL_BRIDGE_ANCHOR = new Uint8Array(25);
const LOCAL_BRIDGE_SEEN = new Uint8Array(25);
const LOCAL_BRIDGE_DIST = new Uint8Array(25);
const LOCAL_BRIDGE_QUEUE = new Uint8Array(25);
const LOCAL_BRIDGE_TARGET = new Uint8Array(25);

export function isLocalBridgeConnectedWithoutCell(tiles: Tile[][], x: number, y: number): boolean {
  // Orthogonal anchor neighbours in the original order (+x, -x, +y, -y); local cell index = (dy + 2) * 5 + (dx + 2).
  let first = -1;
  let targetsLeft = 0;
  let neighbourCount = 0;
  LOCAL_BRIDGE_TARGET.fill(0);
  for (let d = 0; d < 4; d++) {
    const nx = x + DIRS_8_X[d];
    const ny = y + DIRS_8_Y[d];
    if (!inBounds(nx, ny)) continue;
    if (!isNetworkAnchor(tiles[ny][nx].structure)) continue;
    const li = (ny - y + 2) * 5 + (nx - x + 2);
    if (neighbourCount === 0) first = li;
    else {
      LOCAL_BRIDGE_TARGET[li] = 1;
      targetsLeft++;
    }
    neighbourCount++;
  }
  if (neighbourCount <= 1) return true;

  // Only cells inside the 5x5 window around (x, y) are ever entered; read each one's anchor flag once.
  for (let wy = 0; wy < 5; wy++) {
    const ty = y + wy - 2;
    for (let wx = 0; wx < 5; wx++) {
      const tx = x + wx - 2;
      LOCAL_BRIDGE_ANCHOR[wy * 5 + wx] =
        inBounds(tx, ty) && !(wx === 2 && wy === 2) && isNetworkAnchor(tiles[ty][tx].structure) ? 1 : 0;
    }
  }
  LOCAL_BRIDGE_SEEN.fill(0);
  LOCAL_BRIDGE_SEEN[12] = 1;
  LOCAL_BRIDGE_SEEN[first] = 1;
  LOCAL_BRIDGE_DIST[first] = 0;
  LOCAL_BRIDGE_QUEUE[0] = first;
  let qHead = 0;
  let qLen = 1;
  while (qHead < qLen && targetsLeft > 0) {
    const cur = LOCAL_BRIDGE_QUEUE[qHead++];
    if (LOCAL_BRIDGE_TARGET[cur]) {
      LOCAL_BRIDGE_TARGET[cur] = 0;
      targetsLeft--;
      if (targetsLeft === 0) return true;
    }
    const dist = LOCAL_BRIDGE_DIST[cur];
    if (dist >= 3) continue;
    const cx = cur % 5;
    const cy = (cur / 5) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DIRS_8_X[d];
      const ny = cy + DIRS_8_Y[d];
      if (nx < 0 || ny < 0 || nx > 4 || ny > 4) continue;
      const ni = ny * 5 + nx;
      if (LOCAL_BRIDGE_SEEN[ni] || !LOCAL_BRIDGE_ANCHOR[ni]) continue;
      LOCAL_BRIDGE_SEEN[ni] = 1;
      LOCAL_BRIDGE_DIST[ni] = dist + 1;
      LOCAL_BRIDGE_QUEUE[qLen++] = ni;
    }
  }
  return targetsLeft === 0;
}

const CLEANUP_PAVED_MASK = new Uint8Array(TOTAL_TILES);

/**
 * Cleans up legacy 2x2 road slabs without breaking road connectivity.
 */
export function cleanupRedundantRoadBlobs(ctx: WorldContext, maxConversions = 120): number {
  let converted = 0;
  const tiles = ctx.tiles;

  const protectedTransit = new Set<number>();
  for (const line of ctx.transitLines ?? []) {
    protectedTransit.add(line.from.y * MAP_SIZE + line.from.x);
    protectedTransit.add(line.to.y * MAP_SIZE + line.to.x);
    if (line.stops) for (const s of line.stops) protectedTransit.add(s.y * MAP_SIZE + s.x);
    if (line.path) for (const p of line.path) protectedTransit.add(p.y * MAP_SIZE + p.x);
  }

  for (let pass = 0; pass < 4 && converted < maxConversions; pass++) {
    let changedInPass = false;
    const candidates: { x: number; y: number; score: number }[] = [];

    // One typed mask of paved-slab tiles per pass: the 2x2 tests below then read 4 bytes instead of re-running the
    // 13-field isPavedSlabTile on each of four tiles for every road tile (and again for every candidate).
    const paved = CLEANUP_PAVED_MASK;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      const rowBase = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) paved[rowBase + x] = isPavedSlabTile(row[x]) ? 1 : 0;
    }
    const inPavedQuad = (x: number, y: number): boolean => {
      // The four 2x2 blocks that contain (x, y), tested in the original order: (-1,-1), (0,-1), (-1,0), (0,0).
      for (let k = 0; k < 4; k++) {
        const x0 = x - 1 + (k & 1);
        const y0 = y - 1 + (k >> 1);
        if (x0 < 0 || y0 < 0 || x0 + 1 >= MAP_SIZE || y0 + 1 >= MAP_SIZE) continue;
        const i0 = y0 * MAP_SIZE + x0;
        if (paved[i0] && paved[i0 + 1] && paved[i0 + MAP_SIZE] && paved[i0 + MAP_SIZE + 1]) return true;
      }
      return false;
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (!paved[y * MAP_SIZE + x]) continue;
        const t = tiles[y][x];
        if (t.structure !== 'road' || t.elevation <= 0) continue;
        if (t.hasBusStop || t.hasSubwayStation || t.manualStopKind || protectedTransit.has(y * MAP_SIZE + x)) continue;
        // Part of any 2x2 all-paved block?
        if (!inPavedQuad(x, y)) continue;

        let pavedNeighbors = 0;
        let buildingNeighbors = 0;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (!inBounds(nx, ny)) continue;
          const ns = tiles[ny][nx].structure;
          if (isPavedSlab(ns)) pavedNeighbors++;
          else if (ns !== 'none') buildingNeighbors++;
        }

        // Prefer stripping interior or corner slab tiles that don't host extra buildings or special road styles
        const stylePenalty = t.roadStyle && t.roadStyle !== 'cobble' && t.roadStyle !== 'dirt' ? 4 : 0;
        const score = pavedNeighbors * 4 - buildingNeighbors * 3 - t.level * 2 - stylePenalty;
        candidates.push({ x, y, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    for (const c of candidates) {
      if (converted >= maxConversions) break;
      const t = tiles[c.y][c.x];
      if (!paved[c.y * MAP_SIZE + c.x] || t.structure !== 'road') continue;

      // Re-verify it is still part of a 2x2 block after earlier removals in this pass
      if (!inPavedQuad(c.x, c.y)) continue;
      if (!isLocalBridgeConnectedWithoutCell(tiles, c.x, c.y)) continue;

      paved[c.y * MAP_SIZE + c.x] = 0;
      t.structure = 'none';
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.trafficLoad = 0;
      ctx.markTileDirty?.(c.x, c.y);
      converted++;
      changedInPass = true;
    }

    if (!changedInPass) break;
  }

  return converted;
}

const URBAN_ROAD_REQUIRED_STRUCTS: ReadonlySet<StructureType> = new Set([
  'house',
  'townhouse',
  'villa',
  'apartment',
  'market',
  'tavern',
  'bank',
  'emporium',
  'office_tower',
  'workshop',
  'warehouse',
  'factory',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'gay_bar',
  'granary',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'cell_tower',
  'fiber_hub',
  'prison',
  'rehab_center',
  'early_warning_radar',
  'emergency_shelter',
  'academy',
  'library',
  'campus_dorm',
  'science_hall',
  'lecture_hall',
  'student_union',
  'campus_chapel',
  'forge',
  'amphitheater',
  'mage_tower',
  'airdock',
  'transit_depot',
  'metro_station',
  'train_station',
  'fire_station',
  'fire_aviation_base',
  'police_station',
  'police_hq',
  'recycling_center',
  'school',
  'high_school',
  'university',
  'stadium',
  'arena',
  'opera_house',
  'botanical_dome',
  'botanical_conservatory',
  'aquatics_center',
  'cinema',
  'public_bathhouse',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vertical_farm',
  'fishery_cannery',
  'desalination_plant',
  'fusion_reactor',
  'mayors_manor',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'gondola_station',
  'funicular_station',
  'bike_share_dock',
  'stock_exchange',
  'spaceport',
  'parking_garage',
  'freight_depot',
  'rail_transfer_yard',
  'courthouse',
  'post_office',
  'museum',
  'art_museum',
  'natural_history_museum',
  'cathedral',
  'observation_tower',
  'service_plaza',
  // Utilities overhaul: plants & disposal sites need road access (wind turbines, wells, towers, outfalls do not).
  'gas_plant',
  'solar_farm',
  'nuclear_plant',
  'heliostat_tower',
  'battery_park',
  'eco_arcology',
  'water_pump',
  'water_treatment',
  'sewage_plant',
  'landfill',
  'incinerator',
  'compost_yard',
  'plasma_gasifier',
  // Diverse commercial & specialty industrial businesses
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'business_park',
  'showroom',
  'data_center',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
  'craft_market',
  'gallery_loft',
  'loft_apartments',
  // Parks, resorts, zoo & theme park attractions
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  // Tourism gateways, hospitality & sightseeing transit
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'tour_bus_depot',
  'grand_hotel',
]);

export function requiresRoadConnection(st: StructureType): boolean {
  return URBAN_ROAD_REQUIRED_STRUCTS.has(st);
}

export function computeTileMissingUtility(
  civ: Civilization | undefined,
  t: Tile
): UtilityShortage {
  if (t.structure === 'none' || t.buildProgress < 100 || !requiresRoadConnection(t.structure)) {
    return 'none';
  }
  if (!t.roadConnected) {
    return 'road';
  }
  const tier = getStructureDensityTier(t.structure);
  const needsWater =
    (civ !== undefined && civ.era >= 2 && civ.population >= 24) ||
    tier >= 2 ||
    t.level >= 2 ||
    t.structure === 'hospital' ||
    t.structure === 'crematorium' ||
    t.structure === 'homeless_shelter' ||
    t.structure === 'prison' ||
    t.structure === 'rehab_center';
  if (needsWater && !t.watered) {
    return 'water';
  }
  const needsPower =
    (civ !== undefined && civ.era >= 2 && civ.population >= 40) ||
    tier >= 3 ||
    t.level >= 3 ||
    t.structure === 'airdock' ||
    t.structure === 'crematorium' ||
    t.structure === 'cell_tower' ||
    t.structure === 'fiber_hub' ||
    ((t.structure === 'homeless_shelter' || t.structure === 'prison' || t.structure === 'rehab_center') && (civ?.era ?? 1) >= 2);
  if (needsPower && !t.powered) {
    return 'power';
  }
  return 'none';
}

/**
 * Links disconnected road islands across narrow 1-2 tile dry or shallow-water gaps.
 */
export function linkDisconnectedRoadIslands(
  ctx: WorldContext,
  civId?: number,
  maxLinks = 8
): number {
  let linked = 0;
  const tiles = ctx.tiles;
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let y = 0; y < MAP_SIZE && linked < maxLinks; y++) {
    for (let x = 0; x < MAP_SIZE && linked < maxLinks; x++) {
      const t = tiles[y][x];
      if (t.structure !== 'road' || t.roadConnected) continue;
      if (civId !== undefined && t.ownerCivId !== civId) continue;

      let bridged = false;
      for (const [dx, dy] of dirs) {
        for (const dist of [2, 3]) {
          const ax = x + dx * dist;
          const ay = y + dy * dist;
          if (!inBounds(ax, ay)) continue;
          const anchor = tiles[ay][ax];
          if (!anchor.roadConnected || !isNetworkAnchor(anchor.structure)) continue;
          if (
            t.ownerCivId !== null &&
            anchor.ownerCivId !== null &&
            anchor.ownerCivId !== t.ownerCivId
          ) {
            continue;
          }

          const gapTiles: Tile[] = [];
          let validGap = true;
          for (let step = 1; step < dist; step++) {
            const gx = x + dx * step;
            const gy = y + dy * step;
            const gt = tiles[gy][gx];
            const dryOk = isBuildableRoadSpot(gt) && !wouldCreateRoad2x2(tiles, gx, gy);
            const bridgeOk =
              gt.structure === 'none' && gt.elevation === 0 && gt.terrain === 'water';
            if ((!dryOk && !bridgeOk) || isPlayerCleared(ctx, gx, gy)) {
              validGap = false;
              break;
            }
            gapTiles.push(gt);
          }

          if (validGap && gapTiles.length > 0) {
            const ownerId = t.ownerCivId ?? anchor.ownerCivId;
            const bridgeKind = cheapestAiBridgeKind(ctx.getCiv(ownerId)?.era ?? 1, gapTiles.length);
            const bridgeGroupId = gapTiles.some((g) => g.elevation === 0) ? ctx.nextId() : undefined;
            const gapDir = stepToCardinalDir8(dx, dy);
            for (const gt of gapTiles) {
              const st: StructureType = gt.elevation === 0 ? 'bridge' : 'road';
              if (st === 'bridge') {
                gt.bridgeKind = bridgeKind;
                gt.bridgeGroupId = bridgeGroupId;
                gt.roadDir = gapDir;
                gt.roadCondition = 100;
              }
              gt.ownerCivId = ownerId;
              gt.structure = st;
              gt.roadStyle = linkRoadStyle(t.roadStyle ?? anchor.roadStyle);
              gt.structureEra = t.structureEra;
              gt.level = 1;
              gt.maxHp =
                st === 'bridge'
                  ? Math.round(STRUCTURE_DEFS.bridge.maxHp * BRIDGE_KIND_DEFS[bridgeKind].capMult)
                  : STRUCTURE_DEFS[st].maxHp;
              gt.hp = gt.maxHp;
              gt.buildProgress = 100;
              gt.roadConnected = true;
              ctx.markTileDirty?.(gt.x, gt.y);
            }
            t.roadConnected = true;
            linked++;
            bridged = true;
            break;
          }
        }
        if (bridged) break;
      }
    }
  }
  return linked;
}

