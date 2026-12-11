/**
 * The graph / scan algorithms that were rewritten for speed must return exactly what they returned before.
 * Each block compares the live function with a frozen copy of the old one (src/__tests__/support/*.legacy.ts) on
 * seeded random grids. Don't "fix" the legacy copies: their job is to stay the reference.
 */
import { describe, expect, it } from 'vitest';
import { MAP_SIZE, type Tile } from '../types.ts';
import { PURPOSE_COUNT } from '../sim/tripPurposes.ts';
import { diagnoseTraffic } from '../sim/trafficDiagnosis.ts';
import { diagnoseTraffic as diagnoseTrafficLegacy } from './support/trafficDiagnosis.legacy.ts';
import { findDeadEnds, findDisconnectedBuildings, findNetworkGaps, networkGapMap } from '../sim/networkDiagnostics.ts';
import {
  findDeadEnds as findDeadEndsLegacy,
  findDisconnectedBuildings as findDisconnectedLegacy,
  findNetworkGaps as findNetworkGapsLegacy,
  networkGapMap as networkGapMapLegacy,
} from './support/networkDiagnostics.legacy.ts';
import { crosswalkSites, crosswalkSitesAtTile } from '../sim/pedestrianNet.ts';
import { findWaterRoute } from '../render3d/dynamic/transit.ts';
import { findWaterRouteLegacy } from './support/waterRoute.legacy.ts';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blankGrid(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      row.push({
        x,
        y,
        structure: 'none',
        terrain: 'grass',
        elevation: 1,
        level: 1,
        ownerCivId: null,
        buildProgress: 100,
        roadConnected: false,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

/** Random walks of road: straight runs, turns, junctions, the odd diagonal link. */
function scatterRoads(tiles: Tile[][], rand: () => number, walks: number, civs: number[]): void {
  const styles = ['street', 'street', 'avenue_4lane', 'highway', 'dirt', 'one_way', 'bike_green'] as const;
  for (let w = 0; w < walks; w++) {
    let x = 10 + Math.floor(rand() * (MAP_SIZE - 20));
    let y = 10 + Math.floor(rand() * (MAP_SIZE - 20));
    let dir = Math.floor(rand() * 4);
    const civ = civs[Math.floor(rand() * civs.length)];
    const style = styles[Math.floor(rand() * styles.length)];
    const len = 8 + Math.floor(rand() * 60);
    for (let i = 0; i < len; i++) {
      const t = tiles[y][x];
      const r = rand();
      t.structure = r < 0.04 ? 'roundabout' : r < 0.07 ? 'bridge' : r < 0.09 ? 'pedestrian_street' : 'road';
      (t as { roadStyle?: string }).roadStyle = style;
      t.ownerCivId = civ;
      if (rand() < 0.03) (t as { elevatedDeck?: unknown }).elevatedDeck = { kind: 'highway' };
      if (rand() < 0.03) t.diagEdges = 1 << Math.floor(rand() * 4);
      if (rand() < 0.02) t.buildProgress = 50;
      if (rand() < 0.02) (t as { bottleneckDelaySec?: number }).bottleneckDelaySec = Math.floor(rand() * 60);
      if (rand() < 0.1) dir = (dir + (rand() < 0.5 ? 1 : 3)) & 3;
      const dx = dir === 1 ? 1 : dir === 3 ? -1 : 0;
      const dy = dir === 0 ? -1 : dir === 2 ? 1 : 0;
      x = Math.max(2, Math.min(MAP_SIZE - 3, x + dx));
      y = Math.max(2, Math.min(MAP_SIZE - 3, y + dy));
    }
  }
}

describe('diagnoseTraffic equals its pre-optimisation version', () => {
  for (const [seed, scale, withSolverVc] of [
    [1, 1.4, false],
    [2, 0.9, true],
    [3, 0.5, false], // watch-only regime
    [4, 0.1, true], // quiet
    [5, 2.5, false],
    [6, 1.1, true],
  ] as const) {
    it(`seed ${seed}, load x${scale}${withSolverVc ? ', solver v/c' : ''}`, () => {
      const rand = rng(seed * 7919);
      const tiles = blankGrid();
      scatterRoads(tiles, rand, 60, [0, 0, 0, 1]);
      const n = MAP_SIZE * MAP_SIZE;
      const veh = new Float32Array(n);
      const deck = new Float32Array(n);
      const byP: Float32Array[] = [];
      for (let p = 0; p < PURPOSE_COUNT; p++) byP.push(new Float32Array(n));
      const vcSolver = new Float32Array(n).fill(-1);
      for (let i = 0; i < n; i++) {
        const t = tiles[(i / MAP_SIZE) | 0][i % MAP_SIZE];
        if (t.structure === 'none') continue;
        veh[i] = rand() * 1200 * scale;
        deck[i] = rand() < 0.2 ? rand() * 600 * scale : 0;
        for (let p = 0; p < PURPOSE_COUNT; p++) byP[p][i] = rand() * veh[i] * 0.4;
        if (rand() < 0.7) vcSolver[i] = rand() * 1.6 * scale;
        if (rand() < 0.05) (t as { eventSurgeLoad?: number }).eventSurgeLoad = Math.floor(rand() * 100);
        if (rand() < 0.1) (t as { transitCoverage?: number }).transitCoverage = Math.floor(rand() * 80);
      }
      const input = {
        tiles,
        dayTime: [0.1, 0.3, 0.5, 0.75][seed % 4],
        roadVolumeVeh: veh,
        roadVolumeVehDeck: seed % 2 === 0 ? deck : undefined,
        roadVolumeByPurpose: byP,
        roadVcRatio: withSolverVc ? vcSolver : undefined,
      };
      for (const civId of [0, 1]) {
        const a = diagnoseTraffic(input, civId, undefined);
        const b = diagnoseTrafficLegacy(input, civId, undefined);
        expect(a).toEqual(b);
        if (civId === 0 && scale >= 0.9) expect(a.hotspots.length).toBeGreaterThan(0);
      }
      // A second call reuses the module scratch: same answer.
      expect(diagnoseTraffic(input, 0, undefined)).toEqual(diagnoseTrafficLegacy(input, 0, undefined));
    });
  }

  it('is empty without volumes, like before', () => {
    const tiles = blankGrid();
    expect(diagnoseTraffic({ tiles, dayTime: 0.3 }, 0)).toEqual(diagnoseTrafficLegacy({ tiles, dayTime: 0.3 }, 0));
  });
});

describe('network gap scans equal their pre-optimisation versions', () => {
  for (const seed of [11, 12, 13, 14]) {
    it(`seed ${seed}`, () => {
      const rand = rng(seed * 104729);
      const tiles = blankGrid();
      scatterRoads(tiles, rand, 50, [0, 0, 1]);
      // Roads: some are flagged connected, some tubes carry road under bare ground.
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = tiles[y][x];
          if (t.structure !== 'none') t.roadConnected = rand() < 0.8;
          else if (rand() < 0.0005) (t as { tunnelTube?: unknown }).tunnelTube = { kind: rand() < 0.5 ? 'road' : 'rail' };
          else if (rand() < 0.0005) (t as { elevatedDeck?: unknown }).elevatedDeck = { kind: rand() < 0.5 ? 'highway' : 'el_rail' };
        }
      }
      // Buildings: singles near roads and far from them, a few 2x2, owned and unowned, unfinished ones.
      const kinds = ['townhouse', 'office_tower', 'park', 'quay', 'wall', 'lighthouse', 'rail_track', 'ruins'] as const;
      for (let i = 0; i < 1500; i++) {
        const x = 3 + Math.floor(rand() * (MAP_SIZE - 7));
        const y = 3 + Math.floor(rand() * (MAP_SIZE - 7));
        const t = tiles[y][x];
        if (t.structure !== 'none') continue;
        t.structure = kinds[Math.floor(rand() * kinds.length)];
        t.ownerCivId = rand() < 0.85 ? 0 : null;
        t.buildProgress = rand() < 0.2 ? Math.floor(rand() * 100) : 100;
        t.roadConnected = rand() < 0.3;
        if (rand() < 0.15 && t.structure === 'office_tower') {
          const sz = { w: 2, h: 2 };
          for (let dy = 0; dy < 2; dy++) {
            for (let dx = 0; dx < 2; dx++) {
              const u = tiles[y + dy][x + dx];
              if (u !== t && u.structure !== 'none') continue;
              u.structure = 'office_tower';
              u.ownerCivId = 0;
              u.buildProgress = 100;
              u.multiTileOrigin = { x, y };
              u.multiTileSize = sz;
            }
          }
        }
      }
      const deadA = findDeadEnds(tiles);
      expect(deadA).toEqual(findDeadEndsLegacy(tiles));
      expect(deadA.length).toBeGreaterThan(0);
      const discA = findDisconnectedBuildings(tiles);
      expect(discA).toEqual(findDisconnectedLegacy(tiles));
      expect(discA.length).toBeGreaterThan(0);
      expect(findNetworkGaps(tiles)).toEqual(findNetworkGapsLegacy(tiles));
      expect(networkGapMap(tiles, seed)).toEqual(networkGapMapLegacy(tiles, seed));
    });
  }
});

describe('crosswalkSites equals the per-tile walk without a run memo', () => {
  for (const seed of [21, 22, 23]) {
    it(`seed ${seed}`, () => {
      const rand = rng(seed * 31337);
      const tiles = blankGrid();
      scatterRoads(tiles, rand, 80, [0]);
      for (let i = 0; i < 300; i++) {
        const t = tiles[Math.floor(rand() * MAP_SIZE)][Math.floor(rand() * MAP_SIZE)];
        if (t.structure === 'road') (t as { hasBusStop?: boolean }).hasBusStop = true;
      }
      // Straight, plain runs long enough to take mid-block zebras.
      for (let y = 100; y < 104; y++) for (let x = 20; x < 90; x++) Object.assign(tiles[y * 2][x], { structure: 'road', roadStyle: 'street' });
      const expected = [] as ReturnType<typeof crosswalkSites>;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const st = tiles[y][x].structure;
          if (st !== 'road' && st !== 'roundabout') continue;
          for (const s of crosswalkSitesAtTile(tiles, x, y)) expected.push(s);
        }
      }
      const got = crosswalkSites(tiles);
      expect(got).toEqual(expected);
      expect(got.some((c) => c.kind === 'midblock')).toBe(true);
    });
  }
});

describe('water route search equals its pre-optimisation version', () => {
  it('finds the same routes around islands, docks, bridges and piers', () => {
    for (const seed of [31, 32, 33]) {
      const rand = rng(seed * 7);
      const tiles = blankGrid();
      // A 70x70 sea with islands and shoreline structures.
      const x0 = 60;
      const y0 = 60;
      const S = 70;
      for (let y = y0; y < y0 + S; y++) {
        for (let x = x0; x < x0 + S; x++) {
          const t = tiles[y][x];
          t.elevation = 0;
          t.terrain = rand() < 0.5 ? 'water' : 'deep_water';
        }
      }
      for (let i = 0; i < 18; i++) {
        const cx = x0 + 5 + Math.floor(rand() * (S - 10));
        const cy = y0 + 5 + Math.floor(rand() * (S - 10));
        const r = 2 + Math.floor(rand() * 5);
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (dx * dx + dy * dy > r * r) continue;
            const t = tiles[cy + dy][cx + dx];
            t.elevation = 1;
            t.terrain = 'grass';
          }
        }
      }
      const odd = ['dock', 'quay', 'ferry_terminal', 'sea_fort', 'canal', 'drawbridge'] as const;
      for (let i = 0; i < 60; i++) {
        const t = tiles[y0 + Math.floor(rand() * S)][x0 + Math.floor(rand() * S)];
        t.structure = odd[Math.floor(rand() * odd.length)];
        if (rand() < 0.5) (t as { drawbridgeOpen?: boolean }).drawbridgeOpen = true;
      }
      // Bridge spans across the sea (various kinds), N-S and E-W.
      const kinds = ['suspension', 'stone_arch', 'causeway', 'steel_arch', 'cantilever', 'cable_stayed'] as const;
      for (let b = 0; b < 4; b++) {
        const kind = kinds[Math.floor(rand() * kinds.length)];
        const bx = x0 + 8 + Math.floor(rand() * (S - 16));
        for (let y = y0; y < y0 + S; y++) {
          const t = tiles[y][bx];
          t.structure = rand() < 0.2 ? 'rail_bridge' : 'bridge';
          (t as { bridgeKind?: string }).bridgeKind = kind;
          (t as { bridgeGroupId?: number }).bridgeGroupId = 100 + b;
        }
      }
      const water: Array<{ x: number; y: number }> = [];
      for (let y = y0; y < y0 + S; y++) for (let x = x0; x < x0 + S; x++) if (tiles[y][x].elevation === 0) water.push({ x, y });
      let nonEmpty = 0;
      for (let q = 0; q < 12; q++) {
        const a = water[Math.floor(rand() * water.length)];
        const b = water[Math.floor(rand() * water.length)];
        for (const canal of [true, false]) {
          const got = findWaterRoute(tiles, a, b, canal);
          expect(got).toEqual(findWaterRouteLegacy(tiles, a, b, canal));
          if (got.length > 1) nonEmpty++;
        }
      }
      expect(nonEmpty).toBeGreaterThan(5);
    }
  }, 60_000);

  it('returns nothing for an unreachable target, like before', () => {
    const tiles = blankGrid();
    for (let y = 100; y < 110; y++) for (let x = 100; x < 110; x++) Object.assign(tiles[y][x], { elevation: 0, terrain: 'water' });
    for (let y = 120; y < 125; y++) for (let x = 120; x < 125; x++) Object.assign(tiles[y][x], { elevation: 0, terrain: 'water' });
    const a = { x: 102, y: 102 };
    const b = { x: 122, y: 122 };
    expect(findWaterRoute(tiles, a, b, true)).toEqual(findWaterRouteLegacy(tiles, a, b, true));
  });
});
