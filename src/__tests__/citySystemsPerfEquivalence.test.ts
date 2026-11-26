/**
 * Guards for the world-tick performance work in evaluateCitySystems / scanBorderConnections, which must not change
 * what the sim computes.
 *
 * 1. evaluateCitySystems marks every tile whose render utility code (power, shortage icon, bus stop, tram track)
 *    changed. It no longer re-reads all 65k tiles at the end for that: the comparison happens in its last whole-map
 *    loop, and only the tiles later passes rewrite are compared again. Here random tiles get wrong derived values
 *    (so the pass must change them back) and every tile whose code differs afterwards must have been marked.
 * 2. scanBorderConnections stops a civ's sea-lane flood once all four of its sea sides are registered. The result
 *    must equal the full flood, including which border tile each lane is registered at.
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { scanBorderConnections } from '../sim/regional.ts';
import { MAP_SIZE, type BorderEdgeConnection, type Tile, type UtilityShortage } from '../types.ts';

/** Same formula as citySystems.ts `renderUtilityCode`. */
function renderCode(t: Tile): number {
  const mu = t.missingUtility;
  const muCode = mu === 'road' ? 1 : mu === 'water' ? 2 : mu === 'power' ? 3 : mu === 'job' ? 4 : 0;
  return (
    (t.powered === true ? 2 : t.powered === false ? 0 : 1) +
    muCode * 4 +
    (t.hasBusStop ? 32 : 0) +
    ((t.tramRouteMask ?? 0) & 0xffff) * 64
  );
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('evaluateCitySystems render-dirty marks', () => {
  it('marks every tile whose render utility code changed, including multi-tile and job-shortage cells', () => {
    const w = new WorldState('living_pantheon', 2026);
    for (let i = 0; i < 4; i++) w.stepWorldTick();
    const rand = lcg(7);
    const shortages: UtilityShortage[] = ['none', 'road', 'water', 'power', 'job'];
    const owned: Tile[] = [];
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId !== null && t.structure !== 'none') owned.push(t);
    expect(owned.length).toBeGreaterThan(50);

    for (let round = 0; round < 3; round++) {
      // Scramble the derived fields on random built tiles and on random tiles anywhere
      for (let i = 0; i < 400; i++) {
        const t =
          i % 2 === 0
            ? owned[Math.floor(rand() * owned.length)]
            : w.tiles[Math.floor(rand() * MAP_SIZE)][Math.floor(rand() * MAP_SIZE)];
        t.powered = rand() < 0.5;
        t.missingUtility = shortages[Math.floor(rand() * shortages.length)];
        t.hasBusStop = rand() < 0.3;
      }
      const before = new Int32Array(MAP_SIZE * MAP_SIZE);
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) before[y * MAP_SIZE + x] = renderCode(w.tiles[y][x]);
      }

      const marked = new Set<number>();
      const orig = w.markTileDirty.bind(w);
      w.markTileDirty = (x: number, y: number) => {
        marked.add(y * MAP_SIZE + x);
        orig(x, y);
      };
      try {
        evaluateCitySystems(w, { reuseBorders: true });
      } finally {
        w.markTileDirty = orig;
      }

      let changed = 0;
      const missed: string[] = [];
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const idx = y * MAP_SIZE + x;
          if (renderCode(w.tiles[y][x]) === before[idx]) continue;
          changed++;
          if (!marked.has(idx)) missed.push(`${x},${y} ${w.tiles[y][x].structure}`);
        }
      }
      expect(changed).toBeGreaterThan(100); // the scrambling really was undone on many tiles
      expect(missed).toEqual([]);
    }
  });
});

/** The sea-lane scan as it was before the early stop (full flood per civ), kept here as the oracle. */
function referenceSeaLanes(grid: Tile[][], seen: Set<string>, out: BorderEdgeConnection[]): void {
  const h = grid.length;
  const w = grid[0].length;
  const register = (side: 'N' | 'S' | 'E' | 'W', x: number, y: number, civId: number): void => {
    const key = `${civId}:${side}:sea`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: `${side.toLowerCase()}_sea_civ${civId}`, side, x, y, kind: 'sea', civId });
  };
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const isPort = (t: Tile): boolean =>
    t.ownerCivId !== null &&
    t.buildProgress >= 100 &&
    (t.structure === 'dock' || t.structure === 'cargo_seaport' || t.structure === 'ferry_terminal');
  const seedsByCiv = new Map<number, number[]>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = grid[y][x];
      if (!isPort(t) || t.ownerCivId === null) continue;
      let list = seedsByCiv.get(t.ownerCivId);
      if (!list) {
        list = [];
        seedsByCiv.set(t.ownerCivId, list);
      }
      if (isNavigableWater(t)) list.push(y * w + x);
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && isNavigableWater(grid[ny][nx])) list.push(ny * w + nx);
      }
    }
  }
  for (const [civId, seeds] of seedsByCiv) {
    if (seeds.length === 0) continue;
    const visited = new Uint8Array(w * h);
    const queue: number[] = [];
    for (const idx of seeds) {
      if (!visited[idx]) {
        visited[idx] = 1;
        queue.push(idx);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const idx = queue[head];
      const cx = idx % w;
      const cy = Math.floor(idx / w);
      if (cy === 0) register('N', cx, cy, civId);
      if (cy === h - 1) register('S', cx, cy, civId);
      if (cx === 0) register('W', cx, cy, civId);
      if (cx === w - 1) register('E', cx, cy, civId);
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (!visited[nIdx] && isNavigableWater(grid[ny][nx])) {
          visited[nIdx] = 1;
          queue.push(nIdx);
        }
      }
    }
  }
}

function makeTile(x: number, y: number, water: boolean): Tile {
  return {
    x,
    y,
    terrain: water ? 'water' : 'grass',
    elevation: water ? 0 : 1,
    moisture: 50,
    fertility: 50,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
    roadConnected: false,
    trafficLoad: 0,
    landValue: 40,
    pollution: 0,
    powered: false,
    watered: false,
    missingUtility: 'none',
  } as Tile;
}

describe('scanBorderConnections sea lanes', () => {
  it('match a full per-civ flood on random coasts, lakes and port layouts', () => {
    const rand = lcg(2026);
    for (let trial = 0; trial < 40; trial++) {
      const n = 24 + Math.floor(rand() * 24);
      const grid: Tile[][] = [];
      const waterBias = 0.35 + rand() * 0.4;
      for (let y = 0; y < n; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < n; x++) row.push(makeTile(x, y, rand() < waterBias));
        grid.push(row);
      }
      // Ports for a few civs, some on water, some on land next to it; plus border canals for the edge scan
      const civs = 1 + Math.floor(rand() * 4);
      for (let p = 0; p < 3 + Math.floor(rand() * 10); p++) {
        const t = grid[Math.floor(rand() * n)][Math.floor(rand() * n)];
        t.ownerCivId = 1 + Math.floor(rand() * civs);
        t.structure = (['dock', 'cargo_seaport', 'ferry_terminal'] as const)[Math.floor(rand() * 3)];
        t.buildProgress = rand() < 0.85 ? 100 : 50;
      }
      if (rand() < 0.5) {
        const t = grid[0][Math.floor(rand() * n)];
        t.ownerCivId = 1;
        t.structure = 'canal';
      }
      const got = scanBorderConnections(grid);
      // The edge scan (highways / rail / canals) runs first in both; rebuild its part with the real function on a
      // copy without ports, then append the reference sea lanes.
      const noPorts = grid.map((row) =>
        row.map((t) =>
          t.structure === 'dock' || t.structure === 'cargo_seaport' || t.structure === 'ferry_terminal'
            ? { ...t, structure: 'none' as const, ownerCivId: null }
            : t
        )
      );
      const expected = scanBorderConnections(noPorts);
      const seen = new Set(expected.map((c) => `${c.civId}:${c.side}:${c.kind}`));
      referenceSeaLanes(grid, seen, expected);
      expect(got).toEqual(expected);
    }
  });
});
