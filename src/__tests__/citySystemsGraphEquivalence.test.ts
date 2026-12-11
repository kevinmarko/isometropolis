/**
 * The graph helpers in sim/citySystems.ts were rewritten onto typed arrays (station-network edges and chaining, the
 * nearest-station pick, the local-bridge BFS, the road-blob cleanup mask). None of that may change a result. Each rewrite is compared here with its original implementation, kept verbatim in
 * `support/citySystemsGraphReference.ts`, on random inputs full of ties (small coordinate ranges, equal distances).
 */
import { describe, expect, it } from 'vitest';
import { __citySystemsGraphInternals, cleanupRedundantRoadBlobs } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';
import {
  refBuildStationNetworkEdges,
  refChainStationNetworkEdges,
  refCleanupRedundantRoadBlobs,
  refIsLocalBridgeConnectedWithoutCell,
} from './support/citySystemsGraphReference.ts';

const { buildStationNetworkEdges, chainStationNetworkEdges, isLocalBridgeConnectedWithoutCell, nearestStationsByDistance } =
  __citySystemsGraphInternals;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Coord = { x: number; y: number };

/** A deterministic synthetic router: symmetric-ish lengths, some unreachable pairs, a path that is a pure function of (a, b). */
function makeFindPath(seed: number, failRate: number, log: string[]): (a: Coord, b: Coord) => Coord[] | null {
  return (a, b) => {
    log.push(`${a.x},${a.y}>${b.x},${b.y}`);
    const h = (Math.imul(a.x * 73856093 + a.y * 19349663, 31) ^ Math.imul(b.x * 83492791 + b.y * 2654435, 17) ^ seed) >>> 0;
    const r = (h % 1000) / 1000;
    if (r < failRate) return null;
    const path: Coord[] = [{ x: a.x, y: a.y }];
    let cx = a.x;
    let cy = a.y;
    while (cx !== b.x) {
      cx += Math.sign(b.x - cx);
      path.push({ x: cx, y: cy });
    }
    while (cy !== b.y) {
      cy += Math.sign(b.y - cy);
      path.push({ x: cx, y: cy });
    }
    // Some detour length noise so the Kruskal ordering has real work (and ties) to do.
    const extra = h % 4;
    for (let k = 0; k < extra; k++) path.push({ x: b.x, y: b.y });
    return path;
  };
}

function randomStations(rand: () => number, n: number, range: number): Coord[] {
  const seen = new Set<number>();
  const out: Coord[] = [];
  let guard = 0;
  while (out.length < n && guard++ < n * 20) {
    const x = Math.floor(rand() * range);
    const y = Math.floor(rand() * range);
    const k = y * MAP_SIZE + x;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ x, y });
  }
  return out;
}

describe('station network edges and chaining match the original implementation', () => {
  it('buildStationNetworkEdges: same edges and the same pathfinding calls on random tie-heavy station sets', () => {
    const rand = lcg(11);
    let totalEdges = 0;
    for (let trial = 0; trial < 160; trial++) {
      const n = trial === 0 ? 1 : trial < 4 ? 2 + trial : 2 + Math.floor(rand() * (trial % 20 === 0 ? 90 : 40));
      const range = [6, 10, 16, 40, 200][trial % 5];
      const stations = randomStations(rand, n, range);
      const failRate = [0, 0.1, 0.5, 0.85][trial % 4];
      const maxEdges = trial % 7 === 0 ? 5 : 40;
      const logA: string[] = [];
      const logB: string[] = [];
      const ref = refBuildStationNetworkEdges(stations, makeFindPath(trial, failRate, logA), maxEdges);
      const got = buildStationNetworkEdges(stations, makeFindPath(trial, failRate, logB), maxEdges);
      expect(got).toEqual(ref);
      expect(logB).toEqual(logA);
      totalEdges += got.length;
    }
    expect(totalEdges).toBeGreaterThan(300);
  });

  it('chainStationNetworkEdges: same corridors (trunk, branches, orientation) on random spanning forests', () => {
    const rand = lcg(29);
    let totalChains = 0;
    for (let trial = 0; trial < 160; trial++) {
      const n = 2 + Math.floor(rand() * (trial % 15 === 0 ? 80 : 30));
      const range = [8, 14, 30, 200][trial % 4];
      const stations = randomStations(rand, n, range);
      const edges = refBuildStationNetworkEdges(stations, makeFindPath(trial + 1000, 0.2, []), 80);
      const ref = refChainStationNetworkEdges(stations, edges);
      const got = chainStationNetworkEdges(stations, edges);
      expect(got).toEqual(ref);
      totalChains += got.length;
    }
    expect(totalChains).toBeGreaterThan(100);
  });
});

describe('nearestStationsByDistance matches sort-then-slice', () => {
  it('picks the same k stations in the same order, including distance ties', () => {
    const rand = lcg(77);
    for (let trial = 0; trial < 400; trial++) {
      const n = Math.floor(rand() * 30);
      const range = [4, 8, 30][trial % 3];
      const stations = randomStations(rand, n, range).map((c) => ({ ...c }) as unknown as Tile);
      const from = { x: Math.floor(rand() * range), y: Math.floor(rand() * range) };
      for (const k of [1, 4, 5]) {
        const ref = stations
          .map((m) => ({ m, d: Math.abs(m.x - from.x) + Math.abs(m.y - from.y) }))
          .sort((p, q) => p.d - q.d || p.m.y - q.m.y || p.m.x - q.m.x)
          .slice(0, k)
          .map((e) => e.m);
        expect(nearestStationsByDistance(stations, from, k)).toEqual(ref);
      }
    }
  });
});

describe('isLocalBridgeConnectedWithoutCell matches the original BFS', () => {
  it('agrees at every probed cell of random anchor layouts, including map borders', () => {
    const rand = lcg(5);
    const anchorKinds: StructureType[] = ['road', 'bridge', 'town_hall', 'dock', 'metro_station'];
    const otherKinds: StructureType[] = ['none', 'house', 'rail_track', 'ruins'];
    for (let layout = 0; layout < 6; layout++) {
      const density = [0.25, 0.4, 0.55, 0.7, 0.85, 0.95][layout];
      const tiles: Tile[][] = [];
      for (let y = 0; y < MAP_SIZE; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < MAP_SIZE; x++) {
          const structure =
            rand() < density
              ? anchorKinds[Math.floor(rand() * anchorKinds.length)]
              : otherKinds[Math.floor(rand() * otherKinds.length)];
          row.push({ x, y, structure } as unknown as Tile);
        }
        tiles.push(row);
      }
      let trues = 0;
      let falses = 0;
      const probe = (x: number, y: number): void => {
        const ref = refIsLocalBridgeConnectedWithoutCell(tiles, x, y);
        expect(isLocalBridgeConnectedWithoutCell(tiles, x, y)).toBe(ref);
        if (ref) trues++;
        else falses++;
      };
      for (let i = 0; i < 1500; i++) probe(Math.floor(rand() * MAP_SIZE), Math.floor(rand() * MAP_SIZE));
      for (let k = 0; k < MAP_SIZE; k += 3) {
        probe(k, 0);
        probe(k, MAP_SIZE - 1);
        probe(0, k);
        probe(MAP_SIZE - 1, k);
        probe(1, k);
        probe(k, MAP_SIZE - 2);
      }
      if (density > 0.3 && density < 0.9) {
        expect(trues).toBeGreaterThan(0);
        expect(falses).toBeGreaterThan(0);
      }
    }
  });
});

describe('cleanupRedundantRoadBlobs matches the original full scan', () => {
  it('converts the same tiles in the same order on random road blobs', () => {
    const kinds: Array<StructureType> = ['road', 'road', 'road', 'road', 'bridge', 'house', 'none', 'none'];
    for (const [seedN, maxConv] of [
      [1, 16],
      [2, 120],
      [3, 100000],
    ] as const) {
      const a = new WorldState('living_pantheon', 2026);
      const b = new WorldState('living_pantheon', 2026);
      const rand = lcg(seedN * 977);
      // Same random road soup on both worlds (a few overlapping 70x70 windows so 2x2 slabs are common)
      for (let w = 0; w < 3; w++) {
        const ox = 20 + Math.floor(rand() * 150);
        const oy = 20 + Math.floor(rand() * 150);
        for (let y = oy; y < oy + 70; y++) {
          for (let x = ox; x < ox + 70; x++) {
            const kind = kinds[Math.floor(rand() * kinds.length)];
            const level = (1 + Math.floor(rand() * 3)) as Tile['level'];
            const style = rand() < 0.15 ? 'avenue' : undefined;
            for (const wd of [a, b]) {
              const t = wd.tiles[y][x];
              t.elevation = 1;
              t.terrain = 'grass';
              t.structure = kind;
              t.level = level;
              t.roadStyle = style as Tile['roadStyle'];
            }
          }
        }
      }
      const dirtyA: number[] = [];
      const dirtyB: number[] = [];
      a.markTileDirty = (x: number, y: number) => void dirtyA.push(y * MAP_SIZE + x);
      const convA = cleanupRedundantRoadBlobs(a, maxConv);
      const convB = refCleanupRedundantRoadBlobs(
        { tiles: b.tiles, markTileDirty: (x, y) => void dirtyB.push(y * MAP_SIZE + x) },
        maxConv,
        refIsLocalBridgeConnectedWithoutCell
      );
      expect(convA).toBeGreaterThan(0);
      expect(convA).toBe(convB);
      expect(dirtyA).toEqual(dirtyB);
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const ta = a.tiles[y][x];
          const tb = b.tiles[y][x];
          if (ta.structure !== tb.structure || ta.level !== tb.level || ta.hp !== tb.hp || ta.zone !== tb.zone) {
            throw new Error(`tile ${x},${y} differs after cleanup (seed ${seedN})`);
          }
        }
      }
    }
  }, 60_000);
});
