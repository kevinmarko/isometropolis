/**
 * Fish shoals on a new map. They are placed by their own last pass (so the terrain, every older deposit, the coal seams,
 * the stone guarantee, the oil fields and the random sequence of every preset stay exactly as they were), only on bare
 * shallow water, in patches rather than speckle, with a shoal within reach of every coastal capital, and more of them on
 * a map set to rich resources. [feat-resource-deposits-fish-game]
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FISH_REACH, FISH_TILE_FULL } from '../sim/fishing.ts';
import { FISH_CAPITAL_REACH, createWorldMap, placeFishShoals, type MapGenResult } from '../sim/mapGen.ts';
import { MAP_PRESET_ORDER, computeMapStats } from '../sim/mapPresetInfo.ts';
import { MAP_SIZE, type MapPreset, type Tile } from '../types.ts';

const SEED = 2026;
const SEEDS = [SEED, 7];

const cache = new Map<string, MapGenResult>();
function map(preset: MapPreset, seed = SEED): MapGenResult {
  const key = `${preset}:${seed}`;
  let m = cache.get(key);
  if (!m) {
    m = createWorldMap(preset, seed);
    cache.set(key, m);
  }
  return m;
}

function fishTiles(tiles: Tile[][]): Array<{ x: number; y: number; amount: number }> {
  const out: Array<{ x: number; y: number; amount: number }> = [];
  for (const row of tiles) for (const t of row) if (t.resourceNode === 'fish') out.push({ x: t.x, y: t.y, amount: t.resourceAmount });
  return out;
}

function nodeList(tiles: Tile[][], kind: string): string[] {
  const out: string[] = [];
  for (const row of tiles) for (const t of row) if (t.resourceNode === kind) out.push(`${t.x},${t.y},${t.resourceAmount}`);
  return out;
}

/** A copy of the tiles with every shoal taken back out. */
function withoutFish(tiles: Tile[][]): Tile[][] {
  return tiles.map((row) => row.map((t) => (t.resourceNode === 'fish' ? { ...t, resourceNode: 'none' as const, resourceAmount: 0 } : { ...t })));
}

const isShallow = (t: Tile): boolean => t.terrain === 'water' && t.elevation === 0;

function shallowCount(tiles: Tile[][]): number {
  let n = 0;
  for (const row of tiles) for (const t of row) if (isShallow(t)) n++;
  return n;
}

/** The shallow-water tile nearest to `at` within `reach` (first in row order on a tie, as the generator picks it). */
function nearestShallow(tiles: Tile[][], at: { x: number; y: number }, reach: number): Tile | null {
  let best: Tile | null = null;
  let bestD = Infinity;
  for (const row of tiles) {
    for (const t of row) {
      const d = Math.hypot(t.x - at.x, t.y - at.y);
      if (d <= reach && d < bestD && isShallow(t)) {
        best = t;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * The preset pin's fingerprint (mapPresets.test.ts), with fish read as bare water alongside coal and oil. The pins
 * themselves live there; this proves the mask is exact: a map and the same map with its shoals stripped agree.
 */
function fingerprint(tiles: Tile[][]): string {
  let h = 0x811c9dc5;
  const mix = (n: number): void => {
    for (let b = 0; b < 3; b++) {
      h ^= (n >>> (8 * b)) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
  };
  const str = (s: string): void => {
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = tiles[y][x];
      str(t.terrain);
      mix(t.elevation);
      mix(t.moisture);
      mix(t.fertility);
      const seam = t.resourceNode === 'coal' || t.resourceNode === 'oil' || t.resourceNode === 'fish';
      str(seam ? 'none' : t.resourceNode);
      mix(seam ? 0 : t.resourceAmount);
      mix(t.variant);
      str(t.structure);
    }
  }
  return (h >>> 0).toString(16);
}

describe('fish shoals: new maps', () => {
  for (const preset of MAP_PRESET_ORDER) {
    for (const seed of SEEDS) {
      it(`${preset} (seed ${seed}): shoals sit only on shallow water, never on land or deep water`, () => {
        const m = map(preset, seed);
        const shoals = fishTiles(m.tiles);
        expect(shoals.length, `${preset} ${seed}`).toBeGreaterThan(0);
        for (const s of shoals) {
          const t = m.tiles[s.y][s.x];
          expect(t.terrain, `${s.x},${s.y}`).toBe('water');
          expect(t.elevation, `${s.x},${s.y}`).toBe(0);
          expect(t.structure, `${s.x},${s.y}`).toBe('none');
        }
      });

      it(`${preset} (seed ${seed}): every capital with shallow water within ${FISH_CAPITAL_REACH} tiles has a shoal within ${FISH_REACH} tiles of the nearest such water`, () => {
        const m = map(preset, seed);
        const shoals = fishTiles(m.tiles);
        let checked = 0;
        for (const cap of m.spawns) {
          const shore = nearestShallow(m.tiles, cap, FISH_CAPITAL_REACH);
          if (!shore) continue; // no shallow water near the capital: it is allowed none
          checked++;
          const best = Math.min(...shoals.map((s) => Math.hypot(s.x - shore.x, s.y - shore.y)));
          expect(best, `${preset} ${seed} capital ${cap.x},${cap.y} shore ${shore.x},${shore.y}`).toBeLessThanOrEqual(FISH_REACH);
        }
        expect(checked, `${preset} ${seed}: at least one capital has shallow water near it`).toBeGreaterThan(0);
      });
    }

    it(`${preset}: every shoal tile holds FISH_TILE_FULL`, () => {
      for (const s of fishTiles(map(preset).tiles)) expect(s.amount).toBe(FISH_TILE_FULL);
    });

    it(`${preset}: shoals come in patches, not speckle (the median shoal tile has at least 2 shoal neighbours)`, () => {
      const m = map(preset);
      const counts = fishTiles(m.tiles)
        .map((s) => {
          let n = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if ((dx !== 0 || dy !== 0) && m.tiles[s.y + dy]?.[s.x + dx]?.resourceNode === 'fish') n++;
            }
          }
          return n;
        })
        .sort((a, b) => a - b);
      expect(counts.length).toBeGreaterThan(0);
      expect(counts[Math.floor(counts.length / 2)], `${preset}: median neighbours`).toBeGreaterThanOrEqual(2);
    });

    it(`${preset}: the pass only turns empty water into shoals`, () => {
      const m = map(preset);
      const bare = withoutFish(m.tiles);
      const before = bare.map((row) => row.map((t) => ({ ...t })));
      placeFishShoals(bare, SEED, 0, m.spawns);
      const problems: string[] = [];
      let turned = 0;
      for (let y = 0; y < bare.length; y++) {
        for (let x = 0; x < bare[y].length; x++) {
          const a = before[y][x];
          const b = bare[y][x];
          if (b.resourceNode !== a.resourceNode || b.resourceAmount !== a.resourceAmount) {
            if (a.resourceNode !== 'none' || b.resourceNode !== 'fish' || a.terrain !== 'water' || a.elevation !== 0 || a.structure !== 'none') {
              problems.push(`${x},${y} was ${a.resourceNode} on ${a.terrain}, now ${b.resourceNode}`);
            }
            turned++;
          }
          for (const key of Object.keys(a) as Array<keyof Tile>) {
            if (key === 'resourceNode' || key === 'resourceAmount') continue;
            if (b[key] !== a[key]) problems.push(`${x},${y} field ${key} changed`);
          }
          // Running the pass on the bare map gives back the generated map, field for field.
          if (b.resourceNode !== m.tiles[y][x].resourceNode || b.resourceAmount !== m.tiles[y][x].resourceAmount) {
            problems.push(`${x},${y} differs from the generated map`);
          }
        }
      }
      expect(problems.slice(0, 5)).toEqual([]);
      expect(turned).toBe(fishTiles(m.tiles).length);
    });

    it(`${preset}: coal seams, oil fields, stone and gold ore are exactly where they were`, () => {
      const m = map(preset);
      const bare = withoutFish(m.tiles);
      // Everything but fish is the same map, so no older deposit can have been moved or wiped by the shoal pass.
      for (const kind of ['coal', 'oil', 'stone', 'gold_ore']) {
        expect(nodeList(bare, kind), kind).toEqual(nodeList(m.tiles, kind));
      }
      let changed = 0;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const a = m.tiles[y][x];
          if (a.resourceNode !== 'fish' && (a.resourceNode !== bare[y][x].resourceNode || a.resourceAmount !== bare[y][x].resourceAmount)) changed++;
        }
      }
      expect(changed).toBe(0);
    });

    it(`${preset}: shoal generation is deterministic and uses no rng()`, () => {
      const m = map(preset);
      expect(fishTiles(createWorldMap(preset, SEED).tiles)).toEqual(fishTiles(m.tiles));
      // The pass is hash-only: with Math.random unusable it still lays the very same shoals on the stripped map.
      const bare = withoutFish(m.tiles);
      const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random called by the shoal pass');
      });
      try {
        placeFishShoals(bare, SEED, 0, m.spawns);
      } finally {
        spy.mockRestore();
      }
      expect(fishTiles(bare)).toEqual(fishTiles(m.tiles));
    });

    it(`${preset}: the preset pin's terrain and older-deposit fingerprint are unchanged (the pin reads fish as none)`, () => {
      for (const seed of SEEDS) {
        const m = map(preset, seed);
        expect(fishTiles(m.tiles).length).toBeGreaterThan(0);
        expect(fingerprint(m.tiles), `${preset} ${seed}`).toBe(fingerprint(withoutFish(m.tiles)));
      }
    });

    it(`${preset}: MapStats.fishShoals equals a direct count`, () => {
      const m = map(preset);
      expect(computeMapStats(m.tiles).fishShoals).toBe(fishTiles(m.tiles).length);
    });
  }

  it('the Map Studio "Nodes" count is still land deposits only: shoals are counted on their own', () => {
    const m = map('living_pantheon');
    const stats = computeMapStats(m.tiles);
    expect(stats.fishShoals).toBeGreaterThan(0);
    expect(stats.resourceNodes).toBe(computeMapStats(withoutFish(m.tiles)).resourceNodes);
  });

  it('about one shallow tile in 25 is a shoal on the default preset', () => {
    for (const seed of SEEDS) {
      const m = map('living_pantheon', seed);
      const ratio = fishTiles(m.tiles).length / shallowCount(m.tiles);
      expect(ratio, `living_pantheon ${seed}: ${fishTiles(m.tiles).length} shoals on ${shallowCount(m.tiles)} shallow tiles`).toBeGreaterThan(1 / 60);
      expect(ratio).toBeLessThan(1 / 12);
    }
  });

  it('richer maps have more shoals', () => {
    const scarce = createWorldMap('living_pantheon', SEED, { resources: -0.4 });
    const rich = createWorldMap('living_pantheon', SEED, { resources: 0.45 });
    expect(computeMapStats(rich.tiles).fishShoals).toBeGreaterThan(computeMapStats(scarce.tiles).fishShoals);
  });

  it('the scarcest map keeps only the shoals guaranteed beside the capitals', () => {
    const bare = createWorldMap('living_pantheon', SEED, { resources: -0.5 });
    const shoals = fishTiles(bare.tiles);
    expect(shoals.length).toBeGreaterThan(0);
    expect(shoals.length).toBeLessThanOrEqual(bare.spawns.length * 6);
  });

  it('Resource Richness moves no terrain: the water and land are the same at every setting', () => {
    const plain = createWorldMap('living_pantheon', SEED, { resources: 0 });
    const rich = createWorldMap('living_pantheon', SEED, { resources: 0.45 });
    expect(shallowCount(rich.tiles)).toBe(shallowCount(plain.tiles));
  });
});

describe('fish shoals: placeFishShoals on a hand-made map', () => {
  const template = map('living_pantheon').tiles[0][0];
  // The water labelling the guarantee uses indexes a full MAP_SIZE grid, so the fixtures are full size.
  const SIZE = MAP_SIZE;
  const C = SIZE / 2;
  function grid(make: (x: number, y: number) => Partial<Tile>): Tile[][] {
    const rows: Tile[][] = [];
    for (let y = 0; y < SIZE; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < SIZE; x++) row.push({ ...template, x, y, resourceNode: 'none', resourceAmount: 0, structure: 'none', ...make(x, y) });
      rows.push(row);
    }
    return rows;
  }
  const land: Partial<Tile> = { elevation: 1, terrain: 'grass' };
  const shallow: Partial<Tile> = { elevation: 0, terrain: 'water' };
  /** Grass everywhere except a sea of shallow water from `x >= edge`. */
  const coast = (edge: number) => grid((x) => (x >= edge ? shallow : land));
  const cap = { x: C, y: C };

  afterEach(() => vi.restoreAllMocks());

  it('a coastal capital with no shoal near gets one 6-tile blob, 4 or more tiles out from its nearest shallow water', () => {
    const tiles = coast(C + 10); // the nearest shallow water is (C+10, C), 10 tiles from the capital
    placeFishShoals(tiles, SEED, -0.5, [cap]); // chance 0: only the guarantee places shoals
    const shoals = fishTiles(tiles);
    expect(shoals).toHaveLength(6);
    for (const s of shoals) {
      const d = Math.hypot(s.x - (C + 10), s.y - C);
      expect(d, `${s.x},${s.y}`).toBeGreaterThanOrEqual(4);
      expect(d, `${s.x},${s.y}`).toBeLessThanOrEqual(FISH_REACH);
      expect(tiles[s.y][s.x].terrain).toBe('water');
      expect(tiles[s.y][s.x].elevation).toBe(0);
      expect(s.amount).toBe(FISH_TILE_FULL);
    }
    // A blob, not six scattered tiles: they all lie within a few tiles of each other.
    const spread = Math.max(...shoals.flatMap((a) => shoals.map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
    expect(spread).toBeLessThan(4);
  });

  it('changes no terrain, elevation or structure', () => {
    const tiles = coast(C + 10);
    const before = tiles.map((row) => row.map((t) => ({ ...t })));
    placeFishShoals(tiles, SEED, 0.5, [cap]);
    const problems: string[] = [];
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        for (const key of Object.keys(before[y][x]) as Array<keyof Tile>) {
          if (key === 'resourceNode' || key === 'resourceAmount') continue;
          if (tiles[y][x][key] !== before[y][x][key]) problems.push(`${x},${y} ${key}`);
        }
      }
    }
    expect(problems.slice(0, 5)).toEqual([]);
    expect(fishTiles(tiles).length).toBeGreaterThan(0);
  });

  it('a capital whose only shallow water is a small pond still gets a shoal, in the pond and nowhere else', () => {
    const tiles = grid((x, y) => (x >= C + 15 && x <= C + 17 && y >= C && y <= C + 1 ? shallow : land)); // 6 tiles, 15 tiles out
    placeFishShoals(tiles, SEED, -0.5, [cap]);
    const shoals = fishTiles(tiles);
    expect(shoals.length).toBeGreaterThan(0);
    for (const s of shoals) {
      expect(s.x, `${s.x},${s.y}`).toBeGreaterThanOrEqual(C + 15);
      expect(s.x, `${s.x},${s.y}`).toBeLessThanOrEqual(C + 17);
    }
  });

  it('a shoal in a different body of water does not stand in for the capital\'s own coast', () => {
    const tiles = coast(C + 10);
    // A pond of its own, within reach of the shore tile (C+10, C) but cut off from the sea, with a shoal in it.
    for (const x of [C + 5, C + 6]) Object.assign(tiles[C - 8][x], shallow);
    Object.assign(tiles[C - 8][C + 5], { resourceNode: 'fish', resourceAmount: FISH_TILE_FULL });
    placeFishShoals(tiles, SEED, -0.5, [{ x: C + 9, y: C }]);
    const inSea = fishTiles(tiles).filter((s) => s.x >= C + 10);
    expect(inSea).toHaveLength(6);
  });

  it('a capital with no shallow water within 20 tiles is given none', () => {
    const tiles = coast(C + 25);
    placeFishShoals(tiles, SEED, -0.5, [cap]);
    expect(fishTiles(tiles)).toHaveLength(0);
  });

  it('a capital that already has a shoal in reach is given no extra blob', () => {
    const tiles = coast(C + 10);
    Object.assign(tiles[C][C + 18], { resourceNode: 'fish', resourceAmount: FISH_TILE_FULL }); // 8 tiles from the shore tile
    placeFishShoals(tiles, SEED, -0.5, [cap]);
    expect(fishTiles(tiles)).toEqual([{ x: C + 18, y: C, amount: FISH_TILE_FULL }]);
  });

  it('a shoal only a tile or two off the shore does not count: the boats cannot work it, so a blob is added', () => {
    const tiles = coast(C + 10);
    Object.assign(tiles[C][C + 11], { resourceNode: 'fish', resourceAmount: FISH_TILE_FULL });
    placeFishShoals(tiles, SEED, -0.5, [cap]);
    expect(fishTiles(tiles)).toHaveLength(7);
  });

  it('never overwrites another deposit or a structure, and puts shoals only on empty shallow water', () => {
    let fish = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const tiles = coast(C - 40); // a sea across most of the map
      for (const row of tiles) {
        for (const t of row) {
          if (!isShallow(t)) continue;
          if ((t.x + t.y) % 2 === 0) Object.assign(t, { resourceNode: 'coal', resourceAmount: 77 });
          else if ((t.x + t.y) % 7 === 1) t.structure = 'dock';
        }
      }
      placeFishShoals(tiles, seed, 0.5, [{ x: C - 50, y: C }]);
      for (const row of tiles) {
        for (const t of row) {
          if (!isShallow(t)) {
            expect(t.resourceNode, `${t.x},${t.y} land`).toBe('none');
          } else if ((t.x + t.y) % 2 === 0) {
            expect(t.resourceNode, `${t.x},${t.y} seed ${seed}`).toBe('coal');
            expect(t.resourceAmount).toBe(77);
          } else if (t.structure !== 'none') {
            expect(t.resourceNode, `${t.x},${t.y} under a structure`).toBe('none');
          } else if (t.resourceNode === 'fish') fish++;
        }
      }
    }
    expect(fish).toBeGreaterThan(100);
  });

  it('deep water never holds a shoal, and a map of deep water gains none', () => {
    const tiles = grid(() => ({ elevation: 0, terrain: 'deep_water' }));
    placeFishShoals(tiles, SEED, 0.5, [cap]);
    expect(fishTiles(tiles)).toHaveLength(0);
  });

  it('a map of shallow water gets patches: busy 5x5 cells among empty ones', () => {
    const tiles = grid(() => shallow);
    placeFishShoals(tiles, SEED, 0, []);
    const perCell = new Map<number, number>();
    for (const s of fishTiles(tiles)) {
      const key = Math.floor(s.y / 5) * 1000 + Math.floor(s.x / 5);
      perCell.set(key, (perCell.get(key) ?? 0) + 1);
    }
    const cellsAcross = Math.ceil(SIZE / 5);
    const patchShare = perCell.size / (cellsAcross * cellsAcross);
    expect(patchShare).toBeGreaterThan(0.03);
    expect(patchShare).toBeLessThan(0.15);
    const counts = [...perCell.values()].sort((a, b) => a - b);
    expect(counts[Math.floor(counts.length / 2)]).toBeGreaterThanOrEqual(10);
  });

  it('a second call changes nothing', () => {
    const tiles = coast(C + 10);
    placeFishShoals(tiles, SEED, 0, [cap]);
    const first = fishTiles(tiles);
    expect(first.length).toBeGreaterThan(0);
    placeFishShoals(tiles, SEED, 0, [cap]);
    expect(fishTiles(tiles)).toEqual(first);
  });
});
