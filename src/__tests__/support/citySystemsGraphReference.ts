/**
 * Reference (pre-optimisation) versions of the graph helpers in `sim/citySystems.ts`, kept verbatim so
 * `citySystemsGraphEquivalence.test.ts` can prove the typed-array rewrites return exactly the same results.
 * Do not "improve" these: their whole job is to be the slow, obviously-correct original.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import {
  __citySystemsGraphInternals,
  isPavedSlabTile,
  type StationNetworkEdge,
} from '../../sim/citySystems.ts';

type Coord = { x: number; y: number };
const isNetworkAnchor = __citySystemsGraphInternals.isNetworkAnchor;
const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;

export function refBuildStationNetworkEdges(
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
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    order.length = 0;
    for (let j = 0; j < n; j++) if (j !== i) order.push(j);
    const si = stations[i];
    order.sort(
      (p, q) =>
        Math.hypot(stations[p].x - si.x, stations[p].y - si.y) - Math.hypot(stations[q].x - si.x, stations[q].y - si.y)
    );
    for (let k = 0; k < order.length && k < NEAREST_K; k++) tryPair(i, order[k]);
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
  if (comps > 1 && n <= 80) {
    const cross: Array<{ i: number; j: number; d: number }> = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (tried.has(i * n + j)) continue;
        cross.push({ i, j, d: Math.hypot(stations[i].x - stations[j].x, stations[i].y - stations[j].y) });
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

export interface RefChain {
  from: Coord;
  to: Coord;
  stops: Coord[];
  path: Coord[];
}

export function refChainStationNetworkEdges(
  stations: readonly Coord[],
  edges: readonly StationNetworkEdge[]
): RefChain[] {
  if (edges.length === 0) return [];
  const n = stations.length;
  const adj: Array<Array<{ ei: number; to: number }>> = Array.from({ length: n }, () => []);
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    adj[e.i].push({ ei, to: e.j });
    adj[e.j].push({ ei, to: e.i });
  }
  const usedEdge = new Uint8Array(edges.length);
  const chains: RefChain[] = [];
  const coordKeyOrd = (idx: number): number => stations[idx].y * MAP_SIZE + stations[idx].x;

  const bfsFarthest = (
    start: number
  ): { far: number; parent: Int32Array; parentEdge: Int32Array; dist: Int32Array; visited: number[] } => {
    const parent = new Int32Array(n).fill(-1);
    const parentEdge = new Int32Array(n).fill(-1);
    const dist = new Int32Array(n).fill(-1);
    const q: number[] = [start];
    dist[start] = 0;
    const visited: number[] = [start];
    let head = 0;
    let far = start;
    while (head < q.length) {
      const u = q[head++];
      if (dist[u] > dist[far] || (dist[u] === dist[far] && coordKeyOrd(u) < coordKeyOrd(far))) {
        far = u;
      }
      for (const nb of adj[u]) {
        if (usedEdge[nb.ei] || dist[nb.to] !== -1) continue;
        dist[nb.to] = dist[u] + 1;
        parent[nb.to] = u;
        parentEdge[nb.to] = nb.ei;
        q.push(nb.to);
        visited.push(nb.to);
      }
    }
    return { far, parent, parentEdge, dist, visited };
  };

  while (true) {
    const compSeen = new Uint8Array(n);
    let bestSeed = -1;
    let bestSize = 0;
    for (let i = 0; i < n; i++) {
      if (compSeen[i]) continue;
      if (!adj[i].some((nb) => !usedEdge[nb.ei])) continue;
      const probe = bfsFarthest(i);
      for (const v of probe.visited) compSeen[v] = 1;
      if (probe.visited.length > bestSize) {
        bestSize = probe.visited.length;
        bestSeed = i;
      }
    }
    if (bestSeed === -1 || bestSize < 2) break;

    const pass1 = bfsFarthest(bestSeed);
    const pass2 = bfsFarthest(pass1.far);
    const nodeSeq: number[] = [];
    const edgeSeq: number[] = [];
    let cur = pass2.far;
    while (cur !== -1) {
      nodeSeq.push(cur);
      const pe = pass2.parentEdge[cur];
      if (pe !== -1) edgeSeq.push(pe);
      cur = pass2.parent[cur];
    }
    if (nodeSeq.length < 2) break;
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

export function refIsLocalBridgeConnectedWithoutCell(tiles: Tile[][], x: number, y: number): boolean {
  const neighbors: { x: number; y: number }[] = [];
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(nx, ny)) continue;
    if (isNetworkAnchor(tiles[ny][nx].structure)) {
      neighbors.push({ x: nx, y: ny });
    }
  }
  if (neighbors.length <= 1) return true;

  const targetKeys = new Set(neighbors.slice(1).map((n) => `${n.x},${n.y}`));
  const visited = new Set<string>([`${x},${y}`, `${neighbors[0].x},${neighbors[0].y}`]);
  const queue: { x: number; y: number; dist: number }[] = [{ ...neighbors[0], dist: 0 }];

  while (queue.length > 0 && targetKeys.size > 0) {
    const cur = queue.shift()!;
    const key = `${cur.x},${cur.y}`;
    targetKeys.delete(key);
    if (targetKeys.size === 0) return true;
    if (cur.dist >= 3) continue;

    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      if (Math.abs(nx - x) > 2 || Math.abs(ny - y) > 2) continue;
      const nKey = `${nx},${ny}`;
      if (visited.has(nKey)) continue;
      if (!isNetworkAnchor(tiles[ny][nx].structure)) continue;
      visited.add(nKey);
      queue.push({ x: nx, y: ny, dist: cur.dist + 1 });
    }
  }
  return targetKeys.size === 0;
}

/** The original `cleanupRedundantRoadBlobs` (full re-test of isPavedSlabTile per 2x2 corner). */
export function refCleanupRedundantRoadBlobs(
  ctx: { tiles: Tile[][]; markTileDirty?: (x: number, y: number) => void },
  maxConversions = 120,
  isLocalBridge: (tiles: Tile[][], x: number, y: number) => boolean = refIsLocalBridgeConnectedWithoutCell
): number {
  let converted = 0;
  const tiles = ctx.tiles;
  const isPavedSlab = (st: string): boolean => st === 'road' || st === 'bridge';

  for (let pass = 0; pass < 4 && converted < maxConversions; pass++) {
    let changedInPass = false;
    const candidates: { x: number; y: number; score: number }[] = [];

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (!isPavedSlabTile(t) || t.structure !== 'road' || t.elevation <= 0) continue;
        let inQuad = false;
        for (const [ox, oy] of [
          [-1, -1],
          [0, -1],
          [-1, 0],
          [0, 0],
        ] as const) {
          const x0 = x + ox;
          const y0 = y + oy;
          if (!inBounds(x0, y0) || !inBounds(x0 + 1, y0 + 1)) continue;
          if (
            isPavedSlabTile(tiles[y0][x0]) &&
            isPavedSlabTile(tiles[y0][x0 + 1]) &&
            isPavedSlabTile(tiles[y0 + 1][x0]) &&
            isPavedSlabTile(tiles[y0 + 1][x0 + 1])
          ) {
            inQuad = true;
            break;
          }
        }
        if (!inQuad) continue;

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

        const stylePenalty = t.roadStyle && t.roadStyle !== 'cobble' && t.roadStyle !== 'dirt' ? 4 : 0;
        const score = pavedNeighbors * 4 - buildingNeighbors * 3 - t.level * 2 - stylePenalty;
        candidates.push({ x, y, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    for (const c of candidates) {
      if (converted >= maxConversions) break;
      const t = tiles[c.y][c.x];
      if (!isPavedSlabTile(t) || t.structure !== 'road') continue;

      let stillInQuad = false;
      for (const [ox, oy] of [
        [-1, -1],
        [0, -1],
        [-1, 0],
        [0, 0],
      ] as const) {
        const x0 = c.x + ox;
        const y0 = c.y + oy;
        if (!inBounds(x0, y0) || !inBounds(x0 + 1, y0 + 1)) continue;
        if (
          isPavedSlabTile(tiles[y0][x0]) &&
          isPavedSlabTile(tiles[y0][x0 + 1]) &&
          isPavedSlabTile(tiles[y0 + 1][x0]) &&
          isPavedSlabTile(tiles[y0 + 1][x0 + 1])
        ) {
          stillInQuad = true;
          break;
        }
      }
      if (!stillInQuad) continue;
      if (!isLocalBridge(tiles, c.x, c.y)) continue;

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
