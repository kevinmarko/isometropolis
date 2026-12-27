/**
 * Sculpt brushes (river, cliff, beach, smooth): they stay on the map, report exactly the tiles they changed (so only
 * those chunks are rebuilt), respect strength, leave buildings and roads alone, and settle after repeated strokes.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TOOL_DEFS } from '../sim/constants.ts';
import {
  BRUSH_CHUNK_TILES,
  MAX_BRUSH_RADIUS,
  SCULPT_TOOL_KIND,
  applySculptBrush,
  brushFootprint,
  brushScope,
  clampBrushRadius,
  clampBrushStrength,
  dirtyChunksOf,
  isSculptTool,
  strokeCentres,
  type BrushKind,
  type BrushResult,
} from '../sim/terraformBrushes.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { MAP_SIZE, type Coord, type ElevationLevel, type Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const KINDS: readonly BrushKind[] = ['river', 'cliff', 'beach', 'smooth'];

/** A bare tile; the brushes only read a handful of fields, the rest are inert here. */
function blank(x: number, y: number): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 50,
    fertility: 60,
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
    landValue: 38,
    pollution: 0,
    powered: false,
    watered: false,
    missingUtility: 'none',
  } as Tile;
}

function setElev(t: Tile, e: ElevationLevel): void {
  t.elevation = e;
  t.terrain = e === 0 ? 'water' : e === 1 ? 'grass' : e === 2 ? 'hill' : 'mountain';
  t.moisture = e === 0 ? 100 : 50;
}

/** A rolling map: a sea band down the middle, gentle terraces on either side. */
function rolling(): Tile[][] {
  const tiles: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = blank(x, y);
      const sea = Math.abs(x - 128) < 18;
      const e = sea ? 0 : (1 + (((x >> 3) + (y >> 3)) % 4)) as ElevationLevel;
      setElev(t, Math.min(4, e) as ElevationLevel);
      row.push(t);
    }
    tiles.push(row);
  }
  return tiles;
}

function flat(e: ElevationLevel): Tile[][] {
  const tiles: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = blank(x, y);
      setElev(t, e);
      row.push(t);
    }
    tiles.push(row);
  }
  return tiles;
}

const sig = (t: Tile): string => `${t.elevation}|${t.terrain}|${t.resourceNode}|${t.resourceAmount}|${t.hasWaterfall ? 1 : 0}|${t.zone}`;
const snapshot = (tiles: Tile[][]): string[] => tiles.flat().map(sig);
const idx = (x: number, y: number): number => y * MAP_SIZE + x;

function diffSet(before: string[], tiles: Tile[][]): number[] {
  const out: number[] = [];
  const now = snapshot(tiles);
  for (let i = 0; i < now.length; i++) if (now[i] !== before[i]) out.push(i);
  return out;
}

/** Two points are a straight drag, expanded the same way the engine does; any other list is used as given. */
function expand(centres: Coord[]): Coord[] {
  return centres.length === 2 ? strokeCentres(centres[0], centres[1]) : centres;
}

function run(tiles: Tile[][], kind: BrushKind, centres: Coord[], radius: number, strength: number): BrushResult {
  return applySculptBrush({ tiles }, kind, expand(centres), { radius, strength });
}

/** Rolling ground with a deterministic scatter of knobs, so every brush has something to do. */
function bumpy(): Tile[][] {
  const tiles = rolling();
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      if (tiles[y][x].elevation > 0 && (x * 7 + y * 13) % 11 === 0) setElev(tiles[y][x], 4);
    }
  }
  return tiles;
}

describe('sculpt brushes: tools', () => {
  it('four brush tools exist, are terraform tools with a Faith cost, and map to their brush', () => {
    expect(Object.keys(SCULPT_TOOL_KIND).sort()).toEqual(['sculpt_beach', 'sculpt_cliff', 'sculpt_river', 'sculpt_smooth']);
    for (const id of Object.keys(SCULPT_TOOL_KIND)) {
      expect(isSculptTool(id as never)).toBe(true);
      const def = TOOL_DEFS[id as keyof typeof TOOL_DEFS];
      expect(def.category).toBe('terraform');
      expect(def.faithCost).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(20);
    }
    expect(isSculptTool('raise_land')).toBe(false);
  });

  it('knows the renderer chunk size', () => {
    expect(BRUSH_CHUNK_TILES).toBe(CHUNK);
    expect(MAP_SIZE / BRUSH_CHUNK_TILES).toBe(CHUNKS_PER_SIDE);
  });

  it('clamps width and strength to what the sliders allow', () => {
    expect(clampBrushRadius(0)).toBe(1);
    expect(clampBrushRadius(99)).toBe(MAX_BRUSH_RADIUS);
    expect(clampBrushRadius(Number.NaN)).toBeGreaterThanOrEqual(1);
    expect(clampBrushStrength(-3)).toBeGreaterThan(0);
    expect(clampBrushStrength(7)).toBe(1);
    expect(clampBrushStrength(Number.NaN)).toBeGreaterThan(0);
  });

  it('a stroke is a straight run of tile centres with no repeats', () => {
    const c = strokeCentres({ x: 10, y: 10 }, { x: 14, y: 12 });
    expect(c[0]).toEqual({ x: 10, y: 10 });
    expect(c[c.length - 1]).toEqual({ x: 14, y: 12 });
    expect(strokeCentres({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual([{ x: 5, y: 5 }]);
    expect(strokeCentres({ x: 0, y: 0 }, { x: 255, y: 255 }, 40).length).toBeLessThanOrEqual(40);
  });
});

describe('sculpt brushes: bounds and the dirty set', () => {
  for (const kind of KINDS) {
    it(`${kind}: strokes at the map corners and edges stay inside the map and touch nothing outside their scope`, () => {
      const spots: Coord[][] = [
        [{ x: 0, y: 0 }],
        [{ x: MAP_SIZE - 1, y: MAP_SIZE - 1 }],
        [{ x: 0, y: 128 }, { x: 6, y: 128 }],
        [{ x: 250, y: 0 }, { x: 255, y: 5 }],
        [{ x: 127, y: 255 }],
      ];
      for (const centres of spots) {
        const tiles = rolling();
        const before = snapshot(tiles);
        const res = run(tiles, kind, centres, MAX_BRUSH_RADIUS, 1);
        const scope = new Set(brushScope(brushFootprint(expand(centres), MAX_BRUSH_RADIUS)));
        for (const p of res.dirty) {
          expect(p).toBeGreaterThanOrEqual(0);
          expect(p).toBeLessThan(MAP_SIZE * MAP_SIZE);
          expect(scope.has(p)).toBe(true);
        }
        // The dirty list is exactly the set of tiles that differ, ascending and without repeats.
        expect(res.dirty).toEqual(diffSet(before, tiles));
        expect(res.changed).toBe(res.dirty.length);
        expect(new Set(res.dirty).size).toBe(res.dirty.length);
        for (let i = 1; i < res.dirty.length; i++) expect(res.dirty[i]).toBeGreaterThan(res.dirty[i - 1]);
      }
    });

    it(`${kind}: a stroke starting off the map changes nothing`, () => {
      const tiles = rolling();
      const before = snapshot(tiles);
      const res = run(tiles, kind, [{ x: -5, y: 10 }, { x: 300, y: 10 }, { x: -9, y: 9 }], 4, 1);
      expect(res).toEqual({ changed: 0, skipped: 0, dirty: [], dirtyChunks: [] });
      expect(snapshot(tiles)).toEqual(before);
    });
  }

  it('the dirty chunks of a small stroke are the one or two chunks it sits in, not the map', () => {
    const tiles = flat(2);
    const res = run(tiles, 'smooth', [{ x: 40, y: 40 }], 2, 1);
    // Flat ground: nothing to smooth, nothing dirty.
    expect(res.dirty).toEqual([]);
    const cliff = run(flat(1), 'cliff', [{ x: 40, y: 40 }], 2, 1);
    expect(cliff.dirty.length).toBeGreaterThan(5);
    expect(cliff.dirtyChunks).toEqual([Math.floor(40 / CHUNK) * CHUNKS_PER_SIDE + Math.floor(40 / CHUNK)]);
    // Across a chunk border it is two chunks, and still nowhere near all 256.
    const across = run(flat(1), 'cliff', [{ x: 47, y: 40 }], 2, 1);
    expect(across.dirtyChunks.length).toBe(2);
    for (const kind of KINDS) {
      const r = run(rolling(), kind, [{ x: 60, y: 60 }, { x: 70, y: 66 }], MAX_BRUSH_RADIUS, 1);
      expect(r.dirtyChunks.length).toBeLessThanOrEqual(12);
      expect(r.dirtyChunks.length).toBeLessThan(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE);
    }
  });

  it('dirtyChunksOf adds the neighbour chunk only where a changed tile touches a border', () => {
    expect(dirtyChunksOf([])).toEqual([]);
    expect(dirtyChunksOf([idx(5, 5)])).toEqual([0]);
    expect(dirtyChunksOf([idx(15, 5)])).toEqual([0, 1]);
    expect(dirtyChunksOf([idx(16, 16)])).toEqual([0, 1, CHUNKS_PER_SIDE, CHUNKS_PER_SIDE + 1]);
  });
});

describe('sculpt brushes: tile consistency', () => {
  for (const kind of KINDS) {
    it(`${kind}: every changed tile has terrain that matches its elevation`, () => {
      const tiles = bumpy();
      const res = run(tiles, kind, [{ x: 92, y: 50 }, { x: 112, y: 56 }], 5, 0.9);
      expect(res.changed).toBeGreaterThan(0);
      for (const p of res.dirty) {
        const t = tiles[Math.floor(p / MAP_SIZE)][p % MAP_SIZE];
        if (t.elevation === 0) expect(['water', 'deep_water']).toContain(t.terrain);
        if (t.elevation === 1) expect(['grass', 'sand', 'fertile', 'forest']).toContain(t.terrain);
        if (t.elevation === 2) expect(t.terrain).toBe('hill');
        if (t.elevation >= 3) expect(t.terrain).toBe('mountain');
        expect(t.elevation).toBeGreaterThanOrEqual(0);
        expect(t.elevation).toBeLessThanOrEqual(4);
      }
    });

    it(`${kind}: the same stroke on the same ground gives the same result (no randomness)`, () => {
      const a = rolling();
      const b = rolling();
      const ra = run(a, kind, [{ x: 50, y: 50 }, { x: 70, y: 58 }], 4, 0.7);
      const rb = run(b, kind, [{ x: 50, y: 50 }, { x: 70, y: 58 }], 4, 0.7);
      expect(ra).toEqual(rb);
      expect(snapshot(a)).toEqual(snapshot(b));
    });
  }
});

describe('sculpt brushes: deposits on levelled land', () => {
  it('smooth: a hill levelled to the plain loses its coal seam, as it loses stone and gold', () => {
    const tiles = flat(1);
    // Three lone hills, far apart, each holding a different deposit.
    const spots: Array<[number, 'coal' | 'stone' | 'gold_ore']> = [[60, 'coal'], [100, 'stone'], [140, 'gold_ore']];
    for (const [x, node] of spots) {
      const t = tiles[100][x];
      setElev(t, 2);
      t.resourceNode = node;
      t.resourceAmount = 120;
    }
    for (const [x] of spots) run(tiles, 'smooth', [{ x, y: 100 }], 3, 1);
    for (const [x, node] of spots) {
      const t = tiles[100][x];
      expect(t.elevation, node).toBe(1);
      expect(t.terrain, node).toBe('grass');
      expect(t.resourceNode, node).toBe('none');
      expect(t.resourceAmount, node).toBe(0);
    }
  });

  it('smooth: a coal seam on a hill that stays a hill keeps its seam', () => {
    const tiles = flat(2);
    const t = tiles[100][100];
    t.resourceNode = 'coal';
    t.resourceAmount = 120;
    run(tiles, 'smooth', [{ x: 100, y: 100 }], 3, 1);
    expect(t.elevation).toBe(2);
    expect(t.resourceNode).toBe('coal');
    expect(t.resourceAmount).toBe(120);
  });
});

describe('sculpt brushes: strength and width', () => {
  it('cliff: a harder stroke raises the ledge higher (1, 2 or 3 steps), never above elevation 4', () => {
    const rise = (strength: number): number => {
      const tiles = flat(1);
      run(tiles, 'cliff', [{ x: 40, y: 100 }, { x: 70, y: 100 }], 4, strength);
      // The side that rises is the one with larger y (right-hand side of an eastward drag on screen).
      return tiles[103][55].elevation - 1;
    };
    expect(rise(0.1)).toBe(1);
    expect(rise(0.5)).toBe(2);
    expect(rise(1)).toBe(3);
    const tall = flat(3);
    run(tall, 'cliff', [{ x: 40, y: 100 }, { x: 70, y: 100 }], 4, 1);
    expect(tall[103][55].elevation).toBe(4);
  });

  it('cliff: the far side of the stroke is left as it was, so the ledge has a sheer face', () => {
    const tiles = flat(1);
    run(tiles, 'cliff', [{ x: 40, y: 100 }, { x: 70, y: 100 }], 4, 1);
    expect(tiles[97][55].elevation).toBe(1);
    expect(tiles[103][55].elevation).toBe(4);
    expect(Math.abs(tiles[97][55].elevation - tiles[103][55].elevation)).toBeGreaterThanOrEqual(3);
  });

  it('cliff: one click raises a mesa around the click', () => {
    const tiles = flat(1);
    run(tiles, 'cliff', [{ x: 100, y: 100 }], 3, 0.5);
    expect(tiles[100][100].elevation).toBe(3);
    expect(tiles[100][103].elevation).toBe(3);
    expect(tiles[100][110].elevation).toBe(1);
  });

  it('beach: a harder stroke sands a wider shore', () => {
    const count = (strength: number): number => {
      const tiles = rolling();
      run(tiles, 'beach', [{ x: 112, y: 100 }], 6, strength);
      let sand = 0;
      for (const row of tiles) for (const t of row) if (t.terrain === 'sand') sand++;
      return sand;
    };
    expect(count(0.3)).toBeLessThan(count(0.7));
    expect(count(0.7)).toBeLessThanOrEqual(count(1));
    expect(count(0.05)).toBeLessThanOrEqual(2);
  });

  it('beach: inland ground far from any water is left alone', () => {
    const tiles = flat(2);
    const before = snapshot(tiles);
    const res = run(tiles, 'beach', [{ x: 100, y: 100 }], 6, 1);
    expect(res.changed).toBe(0);
    expect(snapshot(tiles)).toEqual(before);
  });

  it('beach: shallows next to land fill in as sand, deep water only shallows', () => {
    const tiles = flat(1);
    for (let y = 90; y < 110; y++) for (let x = 100; x < 120; x++) setElev(tiles[y][x], 0);
    tiles[100][110].terrain = 'deep_water';
    run(tiles, 'beach', [{ x: 100, y: 100 }], 3, 1);
    expect(tiles[100][100].elevation).toBe(1);
    expect(tiles[100][100].terrain).toBe('sand');
    // The tile in the middle of the lake is out of reach of the brush and stays deep.
    expect(tiles[100][110].terrain).toBe('deep_water');
  });

  it('smooth: a harder stroke flattens a spike more, and never moves the shoreline', () => {
    const spiky = (): Tile[][] => {
      const tiles = flat(1);
      for (let y = 98; y <= 102; y++) for (let x = 98; x <= 102; x++) setElev(tiles[y][x], 4);
      setElev(tiles[100][100], 4);
      for (let x = 60; x < 80; x++) for (let y = 98; y < 104; y++) setElev(tiles[y][x], 0);
      return tiles;
    };
    const height = (tiles: Tile[][]): number => {
      let s = 0;
      for (let y = 90; y < 110; y++) for (let x = 90; x < 110; x++) s += tiles[y][x].elevation;
      return s;
    };
    const soft = spiky();
    const hard = spiky();
    run(soft, 'smooth', [{ x: 100, y: 100 }], 6, 0.3);
    run(hard, 'smooth', [{ x: 100, y: 100 }], 6, 1);
    expect(height(hard)).toBeLessThan(height(soft));
    expect(height(soft)).toBeLessThanOrEqual(height(spiky()));
    // Smoothing next to the pond must not drown or fill it.
    const pond = spiky();
    const beforeWater = snapshot(pond).map((s) => s.startsWith('0|'));
    run(pond, 'smooth', [{ x: 70, y: 100 }], 8, 1);
    expect(snapshot(pond).map((s) => s.startsWith('0|'))).toEqual(beforeWater);
  });

  it('river: width follows the brush, a harder stroke digs a deep channel and grades the banks', () => {
    const carve = (radius: number, strength: number): Tile[][] => {
      const tiles = flat(3);
      run(tiles, 'river', [{ x: 60, y: 120 }, { x: 100, y: 120 }], radius, strength);
      return tiles;
    };
    const widthAt = (tiles: Tile[][], x: number): number => {
      let w = 0;
      for (let y = 100; y < 140; y++) if (tiles[y][x].elevation === 0) w++;
      return w;
    };
    expect(widthAt(carve(2, 0.5), 80)).toBeLessThan(widthAt(carve(6, 0.5), 80));
    expect(widthAt(carve(1, 0.5), 80)).toBeGreaterThanOrEqual(1);
    const gentle = carve(5, 0.2);
    const strong = carve(5, 1);
    expect(strong[120][80].terrain).toBe('deep_water');
    expect(gentle[120][80].terrain).toBe('water');
    // The bank beside the channel comes down further under a strong stroke.
    const bank = (tiles: Tile[][]): number => {
      let lowest = 4;
      for (let y = 100; y < 140; y++) if (tiles[y][80].elevation > 0) lowest = Math.min(lowest, tiles[y][80].elevation);
      return lowest;
    };
    expect(bank(strong)).toBeLessThan(bank(gentle) + 1);
    expect(bank(strong)).toBeLessThanOrEqual(bank(gentle));
    // Where the channel meets a high bank a waterfall is flagged.
    expect(carve(2, 0.2).flat().some((t) => t.hasWaterfall)).toBe(true);
  });
});

// [review-fix] River look: tapered ends, a wandering centreline, a deep core at the default strength, and no floating specks.
describe('sculpt brushes: river shape', () => {
  const carveAt = (centres: Coord[], radius: number, strength: number): Tile[][] => {
    const tiles = flat(1);
    run(tiles, 'river', centres, radius, strength);
    return tiles;
  };
  const wetColumn = (tiles: Tile[][], x: number): number[] => {
    const ys: number[] = [];
    for (let y = 80; y < 160; y++) if (tiles[y][x].elevation === 0) ys.push(y);
    return ys;
  };

  it('the channel tapers toward both ends instead of ending in a blunt rectangle', () => {
    const tiles = carveAt([{ x: 60, y: 120 }, { x: 120, y: 120 }], 4, 0.6);
    const mid = wetColumn(tiles, 90).length;
    const nearStart = wetColumn(tiles, 61).length;
    const nearEnd = wetColumn(tiles, 119).length;
    expect(mid).toBeGreaterThanOrEqual(4);
    expect(nearStart).toBeLessThan(mid);
    expect(nearEnd).toBeLessThan(mid);
    expect(nearStart).toBeLessThanOrEqual(Math.ceil(mid * 0.7));
  });

  it('the centreline wanders a little (never a ruler-straight band), identically for the same stroke', () => {
    const a = carveAt([{ x: 60, y: 120 }, { x: 140, y: 120 }], 5, 0.6);
    const b = carveAt([{ x: 60, y: 120 }, { x: 140, y: 120 }], 5, 0.6);
    const centreRow = (tiles: Tile[][], x: number): number => {
      const ys = wetColumn(tiles, x);
      return (ys[0] + ys[ys.length - 1]) / 2;
    };
    const rows = new Set<number>();
    for (let x = 75; x <= 125; x += 2) rows.add(Math.round(centreRow(a, x) * 2));
    expect(rows.size).toBeGreaterThanOrEqual(3);
    for (let x = 60; x <= 140; x += 5) expect(centreRow(a, x)).toBe(centreRow(b, x));
    // Gentle: it stays inside the brush.
    for (let x = 75; x <= 125; x++) {
      const c = centreRow(a, x);
      expect(Math.abs(c - 120)).toBeLessThanOrEqual(2);
    }
  });

  it('the default stroke (width 3, strength 0.6) already has a deep core with shallows on either side', () => {
    const tiles = carveAt([{ x: 60, y: 120 }, { x: 110, y: 120 }], 3, 0.6);
    const deep = wetColumn(tiles, 85).filter((y) => tiles[y][85].terrain === 'deep_water').length;
    const shallow = wetColumn(tiles, 85).filter((y) => tiles[y][85].terrain === 'water').length;
    expect(deep).toBeGreaterThanOrEqual(1);
    expect(shallow).toBeGreaterThanOrEqual(2);
  });

  it('leaves no floating one-tile islets or slabs after a wide, hard stroke', () => {
    for (const [a, b] of [
      [{ x: 60, y: 120 }, { x: 110, y: 120 }],
      [{ x: 60, y: 100 }, { x: 100, y: 140 }],
    ] as Array<[Coord, Coord]>) {
      const tiles = carveAt([a, b], 6, 1);
      const land = (t: Tile): boolean => t.elevation >= 1;
      const seen = new Set<number>();
      for (let y = 60; y < 180; y++) {
        for (let x = 40; x < 140; x++) {
          if (!land(tiles[y][x]) || seen.has(idx(x, y))) continue;
          const comp: number[] = [];
          const stack = [idx(x, y)];
          seen.add(idx(x, y));
          while (stack.length > 0) {
            const p = stack.pop() as number;
            comp.push(p);
            const px = p % MAP_SIZE;
            const py = (p - px) / MAP_SIZE;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (px + dx < 0 || py + dy < 0 || px + dx >= MAP_SIZE || py + dy >= MAP_SIZE) continue;
              const q = idx(px + dx, py + dy);
              if (!seen.has(q) && land(tiles[py + dy][px + dx])) {
                seen.add(q);
                stack.push(q);
              }
            }
          }
          expect(comp.length).toBeGreaterThan(4);
        }
      }
    }
  });
});

describe('sculpt brushes: leave what is built alone', () => {
  const built = (tiles: Tile[][]): Coord[] => {
    const at: Array<[number, number, (t: Tile) => void]> = [
      [100, 100, (t) => { t.structure = 'house'; t.ownerCivId = 2; }],
      [101, 100, (t) => { t.structure = 'road'; t.ownerCivId = 1; }],
      [102, 100, (t) => { t.structure = 'bridge'; t.bridgeKind = 'beam' as never; }],
      [100, 101, (t) => { t.terrain = 'lava'; t.lavaAge = 10; }],
      [101, 101, (t) => { t.isTunnel = true; }],
      [102, 101, (t) => { t.elevatedDeck = { kind: 'el_rail' } as never; }],
      [100, 102, (t) => { t.structure = 'farm'; t.ownerCivId = 3; }],
    ];
    return at.map(([x, y, f]) => {
      f(tiles[y][x]);
      return { x, y };
    });
  };

  for (const kind of KINDS) {
    it(`${kind}: buildings, roads, bridges, lava, tunnels and decks are untouched, and counted as skipped`, () => {
      const tiles = rolling();
      for (let y = 95; y < 108; y++) for (let x = 95; x < 108; x++) setElev(tiles[y][x], 2);
      const spots = built(tiles);
      const keep = spots.map((c) => ({ c, s: sig(tiles[c.y][c.x]), st: tiles[c.y][c.x].structure, owner: tiles[c.y][c.x].ownerCivId }));
      const res = run(tiles, kind, [{ x: 101, y: 101 }], 8, 1);
      for (const k of keep) {
        const t = tiles[k.c.y][k.c.x];
        expect(sig(t)).toBe(k.s);
        expect(t.structure).toBe(k.st);
        expect(t.ownerCivId).toBe(k.owner);
        expect(res.dirty).not.toContain(idx(k.c.x, k.c.y));
      }
      expect(res.skipped).toBeGreaterThanOrEqual(spots.length - 1);
    });
  }

  it('unclaimed ruins are shaped like empty ground', () => {
    const tiles = flat(2);
    tiles[100][100].structure = 'ruins';
    const res = run(tiles, 'smooth', [{ x: 100, y: 100 }], 2, 1);
    expect(res.skipped).toBe(0);
  });
});

describe('sculpt brushes: repeated strokes settle', () => {
  it('cliff: a straight stroke repeated changes nothing the second time', () => {
    const tiles = flat(1);
    const first = run(tiles, 'cliff', [{ x: 40, y: 100 }, { x: 80, y: 100 }], 3, 0.6);
    expect(first.changed).toBeGreaterThan(0);
    const second = run(tiles, 'cliff', [{ x: 40, y: 100 }, { x: 80, y: 100 }], 3, 0.6);
    expect(second.changed).toBe(0);
  });

  it('cliff: a mesa clicked again keeps climbing but stops at elevation 4', () => {
    const tiles = flat(1);
    const passes: number[] = [];
    for (let i = 0; i < 6; i++) passes.push(run(tiles, 'cliff', [{ x: 100, y: 100 }], 2, 1).changed);
    expect(tiles[100][100].elevation).toBe(4);
    expect(passes[passes.length - 1]).toBe(0);
    for (const row of tiles) for (const t of row) expect(t.elevation).toBeLessThanOrEqual(4);
  });

  it('river: the channel does not change on a second stroke, only the banks may settle further', () => {
    const tiles = flat(3);
    const stroke = [{ x: 60, y: 120 }, { x: 100, y: 120 }];
    run(tiles, 'river', stroke, 4, 0.8);
    const water = (): number => tiles.flat().filter((t) => t.elevation === 0).length;
    const wet = water();
    run(tiles, 'river', stroke, 4, 0.8);
    expect(water()).toBe(wet);
    for (let i = 0; i < 6; i++) run(tiles, 'river', stroke, 4, 0.8);
    const settled = run(tiles, 'river', stroke, 4, 0.8);
    expect(settled.changed).toBe(0);
    for (const row of tiles) for (const t of row) expect(t.elevation).toBeGreaterThanOrEqual(0);
  });

  it('beach: repeated strokes spread the sand a tile at a time, then stop', () => {
    const tiles = rolling();
    const counts: number[] = [];
    for (let i = 0; i < 12; i++) counts.push(run(tiles, 'beach', [{ x: 110, y: 100 }], 6, 1).changed);
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[counts.length - 1]).toBe(0);
  });

  it('smooth: repeated strokes never add roughness and reach rest', () => {
    const tiles = rolling();
    const roughness = (): number => {
      let r = 0;
      for (let y = 40; y < 80; y++) {
        for (let x = 40; x < 80; x++) {
          r += Math.abs(tiles[y][x].elevation - tiles[y][x + 1].elevation) + Math.abs(tiles[y][x].elevation - tiles[y + 1][x].elevation);
        }
      }
      return r;
    };
    let last = roughness();
    let rested = false;
    for (let i = 0; i < 20; i++) {
      const res = run(tiles, 'smooth', [{ x: 60, y: 60 }], 8, 1);
      const now = roughness();
      expect(now).toBeLessThanOrEqual(last);
      last = now;
      if (res.changed === 0) {
        rested = true;
        break;
      }
    }
    expect(rested).toBe(true);
  });
});

describe('sculpt brushes: in the game', () => {
  const flatLand = (w: WorldState, x0: number, y0: number, size: number, e: ElevationLevel): void => {
    for (let y = y0; y < y0 + size; y++) {
      for (let x = x0; x < x0 + size; x++) {
        const t = w.tiles[y][x];
        setElev(t, e);
        t.structure = 'none';
        t.ownerCivId = null;
        t.zone = 'none';
        t.resourceNode = 'none';
        t.onFire = 0;
      }
    }
  };

  it('a stroke costs Faith, changes only the brush area, and marks only those tiles dirty (no whole-map redraw)', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 1);
    w.infiniteMana = false;
    w.faith = 100;
    w.setSculptBrush(3, 1);
    const fullBefore = w.renderFullDirtyVersion;
    w.trimRenderDirtyTiles();
    const coords = w.computeDragTiles('sculpt_cliff', { x: 30, y: 35 }, { x: 40, y: 35 });
    expect(coords.length).toBeGreaterThan(40);
    const faithBefore = w.faith;
    const out = w.applyToolToTiles('sculpt_cliff', coords);
    expect(out.appliedCount).toBeGreaterThan(10);
    expect(out.faithSpent).toBe(TOOL_DEFS.sculpt_cliff.faithCost);
    expect(w.faith).toBe(faithBefore - TOOL_DEFS.sculpt_cliff.faithCost);
    expect(w.renderFullDirtyVersion).toBe(fullBefore);
    expect(w.dirtyTileOverflow).toBe(false);
    const scope = new Set(brushScope(coords.map((c) => c.y * MAP_SIZE + c.x)));
    expect(w.dirtyTileCoords.length).toBeGreaterThan(0);
    for (const p of w.dirtyTileCoords) expect(scope.has(p)).toBe(true);
    // Outside the brush nothing moved.
    expect(w.tiles[35][48].elevation).toBe(1);
    expect(w.tiles[37][35].elevation).toBeGreaterThan(1);
  });

  it('is refused without enough Faith and leaves the land alone', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 1);
    w.infiniteMana = false;
    w.faith = 1;
    const coords = w.computeDragTiles('sculpt_cliff', { x: 30, y: 35 }, { x: 40, y: 35 });
    const out = w.applyToolToTiles('sculpt_cliff', coords);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toMatch(/Faith/);
    expect(w.tiles[33][35].elevation).toBe(1);
  });

  it('says why when the brush has nothing to do', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 2);
    w.faith = 100;
    const coords = w.computeDragTiles('sculpt_smooth', { x: 35, y: 35 }, { x: 35, y: 35 });
    const out = w.applyToolToTiles('sculpt_smooth', coords);
    expect(out.appliedCount).toBe(0);
    expect(out.reason).toMatch(/already shaped/);
  });

  // [review-fix] A brush that changes nothing must never cost Faith (Smooth at full strength over a plain step used to look
  // like it charged for nothing).
  it('a smooth stroke over ground it cannot improve costs no Faith (every tool path)', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 1);
    // A clean one-level step: straight edge, nothing to round.
    for (let y = 20; y < 50; y++) for (let x = 35; x < 50; x++) setElev(w.tiles[y][x], 2);
    w.infiniteMana = false;
    w.faith = 100;
    w.setSculptBrush(4, 1);
    const coords = w.computeDragTiles('sculpt_smooth', { x: 30, y: 35 }, { x: 40, y: 35 });
    const before = w.faith;
    const out = w.applyToolToTiles('sculpt_smooth', coords);
    expect(out.appliedCount).toBe(0);
    expect(out.faithSpent).toBe(0);
    expect(w.faith).toBe(before);
    expect(out.reason).toMatch(/already shaped/);
  });

  it('a smooth stroke at full strength rounds a notch in a step and does charge for it', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 1);
    for (let y = 20; y < 50; y++) for (let x = 35; x < 50; x++) setElev(w.tiles[y][x], 2);
    // Bite a 2x2 notch out of the upper terrace and add a 2x2 knob on the lower one.
    for (let y = 34; y < 36; y++) for (let x = 35; x < 37; x++) setElev(w.tiles[y][x], 1);
    for (let y = 40; y < 42; y++) for (let x = 33; x < 35; x++) setElev(w.tiles[y][x], 2);
    w.infiniteMana = false;
    w.faith = 100;
    w.setSculptBrush(8, 1);
    const coords = w.computeDragTiles('sculpt_smooth', { x: 35, y: 38 }, { x: 35, y: 38 });
    const before = w.faith;
    const out = w.applyToolToTiles('sculpt_smooth', coords);
    expect(out.appliedCount).toBeGreaterThan(0);
    expect(w.faith).toBe(before - TOOL_DEFS.sculpt_smooth.faithCost);
  });

  it('undo puts the ground back and refunds the Faith', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 1);
    w.infiniteMana = false;
    w.faith = 100;
    const coords = w.computeDragTiles('sculpt_cliff', { x: 30, y: 35 }, { x: 40, y: 35 });
    const before = coords.map((c) => w.tiles[c.y][c.x].elevation);
    w.applyToolToTiles('sculpt_cliff', coords);
    expect(coords.some((c, i) => w.tiles[c.y][c.x].elevation !== before[i])).toBe(true);
    expect(w.canUndo()).toBe(true);
    expect(w.undo().restored).toBe(true);
    expect(coords.map((c) => w.tiles[c.y][c.x].elevation)).toEqual(before);
    expect(w.faith).toBe(100);
  });

  it('a town is never torn down: buildings inside the brush survive and keep their owner', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    flatLand(w, 20, 20, 30, 2);
    const house = w.tiles[35][35];
    house.structure = 'house';
    house.ownerCivId = 2;
    house.hp = 50;
    house.maxHp = 50;
    w.faith = 100;
    w.setSculptBrush(4, 1);
    const coords = w.computeDragTiles('sculpt_river', { x: 30, y: 35 }, { x: 42, y: 35 });
    w.applyToolToTiles('sculpt_river', coords);
    expect(w.tiles[35][35].structure).toBe('house');
    expect(w.tiles[35][35].ownerCivId).toBe(2);
    expect(w.tiles[35][35].elevation).toBe(2);
    expect(w.tiles[35][32].elevation).toBe(0);
  });

  it('brush width and strength are remembered and clamped', () => {
    const w = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    w.setSculptBrush(99, 9);
    expect(w.sculptRadius).toBe(MAX_BRUSH_RADIUS);
    expect(w.sculptStrength).toBe(1);
    w.setSculptBrush(0, -1);
    expect(w.sculptRadius).toBe(1);
    expect(w.sculptStrength).toBeGreaterThan(0);
  });
});
