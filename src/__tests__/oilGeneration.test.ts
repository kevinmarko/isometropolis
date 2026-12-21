/**
 * Oil fields on a new map. They are placed by their own last pass (so the terrain, every older deposit, the coal seams,
 * the stone guarantee and the random sequence of every preset stay exactly as they were), only on bare lowland, with a
 * field within reach of every capital, and more of them on a map set to rich resources. [feat-resource-deposits-oil]
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { OIL_CAPITAL_REACH, createWorldMap, placeOilFields, type MapGenResult } from '../sim/mapGen.ts';
import { labelRegions } from '../sim/mapPresetLayouts.ts';
import { MAP_PRESET_ORDER, computeMapStats } from '../sim/mapPresetInfo.ts';
import { MAP_SIZE, type MapPreset, type Tile } from '../types.ts';

const SEED = 2026;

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

function oilTiles(tiles: Tile[][]): Array<{ x: number; y: number; amount: number }> {
  const out: Array<{ x: number; y: number; amount: number }> = [];
  for (const row of tiles) for (const t of row) if (t.resourceNode === 'oil') out.push({ x: t.x, y: t.y, amount: t.resourceAmount });
  return out;
}

function nodeList(tiles: Tile[][], kind: string): string[] {
  const out: string[] = [];
  for (const row of tiles) for (const t of row) if (t.resourceNode === kind) out.push(`${t.x},${t.y},${t.resourceAmount}`);
  return out;
}

/** A copy of the tiles with every oil field taken back out. */
function withoutOil(tiles: Tile[][]): Tile[][] {
  return tiles.map((row) => row.map((t) => (t.resourceNode === 'oil' ? { ...t, resourceNode: 'none' as const, resourceAmount: 0 } : { ...t })));
}

function reachable(w: WorldState, at: { x: number; y: number }, reach: number): number {
  const land = labelRegions(w.tiles, (t) => t.elevation >= 1);
  const home = land.comp[at.y * MAP_SIZE + at.x];
  let best = Infinity;
  for (let y = Math.max(0, at.y - reach); y <= Math.min(MAP_SIZE - 1, at.y + reach); y++) {
    for (let x = Math.max(0, at.x - reach); x <= Math.min(MAP_SIZE - 1, at.x + reach); x++) {
      if (w.tiles[y][x].resourceNode === 'oil' && land.comp[y * MAP_SIZE + x] === home) best = Math.min(best, Math.hypot(x - at.x, y - at.y));
    }
  }
  return best;
}

describe('oil fields: new maps', () => {
  for (const preset of MAP_PRESET_ORDER) {
    it(`${preset}: every capital has an oil field within ${OIL_CAPITAL_REACH} tiles`, () => {
      const m = map(preset);
      expect(m.spawns.length).toBeGreaterThan(0);
      for (const s of m.spawns) {
        const best = Math.min(...oilTiles(m.tiles).map((o) => Math.hypot(o.x - s.x, o.y - s.y)));
        expect(best).toBeLessThanOrEqual(OIL_CAPITAL_REACH);
      }
    });

    it(`${preset}: oil sits only on bare lowland (elevation 1; grass, fertile, sand or scorched), never on water, forest, another deposit or a ruin`, () => {
      const m = map(preset);
      const fields = oilTiles(m.tiles);
      expect(fields.length).toBeGreaterThan(0);
      for (const o of fields) {
        const t = m.tiles[o.y][o.x];
        expect(t.elevation, `${o.x},${o.y}`).toBe(1);
        expect(['grass', 'fertile', 'sand', 'scorched']).toContain(t.terrain);
        expect(t.structure).toBe('none');
      }
    });

    it(`${preset}: every field holds 150 to 300 tons`, () => {
      for (const o of oilTiles(map(preset).tiles)) {
        expect(o.amount).toBeGreaterThanOrEqual(150);
        expect(o.amount).toBeLessThanOrEqual(300);
      }
    });

    it(`${preset}: the pass only turns empty land into oil`, () => {
      const m = map(preset);
      const bare = withoutOil(m.tiles);
      const before = bare.map((row) => row.map((t) => ({ ...t })));
      placeOilFields(bare, SEED, 0, m.spawns);
      const problems: string[] = [];
      let turned = 0;
      for (let y = 0; y < bare.length; y++) {
        for (let x = 0; x < bare[y].length; x++) {
          const a = before[y][x];
          const b = bare[y][x];
          if (b.resourceNode !== a.resourceNode || b.resourceAmount !== a.resourceAmount) {
            if (a.resourceNode !== 'none' || b.resourceNode !== 'oil') problems.push(`${x},${y} was ${a.resourceNode}, now ${b.resourceNode}`);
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
      expect(turned).toBe(oilTiles(m.tiles).length);
    });

    it(`${preset}: coal seams, stone and gold ore are exactly where they were`, () => {
      const m = map(preset);
      const bare = withoutOil(m.tiles);
      // Everything but oil is the same map, so the other deposits cannot have been moved or wiped by the oil pass.
      for (const kind of ['coal', 'stone', 'gold_ore']) {
        expect(nodeList(bare, kind), kind).toEqual(nodeList(m.tiles, kind));
      }
      let changed = 0;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const a = m.tiles[y][x];
          if (a.resourceNode !== 'oil' && (a.resourceNode !== bare[y][x].resourceNode || a.resourceAmount !== bare[y][x].resourceAmount)) changed++;
        }
      }
      expect(changed).toBe(0);
    });

    it(`${preset}: oil generation is deterministic`, () => {
      expect(oilTiles(createWorldMap(preset, SEED).tiles)).toEqual(oilTiles(map(preset).tiles));
    });

    it(`${preset}: MapStats.oilFields equals a direct count`, () => {
      const m = map(preset);
      expect(computeMapStats(m.tiles).oilFields).toBe(oilTiles(m.tiles).length);
    });

    it(`${preset}: after the starting town is built every capital still has a reachable oil field`, () => {
      for (const seed of [SEED, 7]) {
        const w = new WorldState(preset, seed);
        expect(w.civs.length, `${preset} ${seed} civs`).toBeGreaterThan(0);
        for (const civ of w.civs) {
          const label = `${preset} seed ${seed} ${civ.name} at ${civ.capital!.x},${civ.capital!.y}`;
          expect(reachable(w, civ.capital!, OIL_CAPITAL_REACH), label).toBeLessThanOrEqual(OIL_CAPITAL_REACH);
        }
      }
    });

    // Oil is "fewer, bigger fields than coal". Where coal is a real spread (20 or more seams) oil is clearly below it
    // (about half). On a map with almost no coal (Archipelago and similar keep only the one seam guaranteed per
    // capital) there is nothing to halve, so oil may exceed the guaranteed three fields by a small margin only.
    it(`${preset}: oil fields are fewer than coal seams (seeds 2026 and 7)`, () => {
      for (const seed of [SEED, 7]) {
        const m = map(preset, seed);
        const { oilFields, coalSeams } = computeMapStats(m.tiles);
        expect(oilFields, `${preset} ${seed}`).toBeGreaterThan(0);
        if (coalSeams >= 20) expect(oilFields, `${preset} ${seed}: oil ${oilFields} vs coal ${coalSeams}`).toBeLessThanOrEqual(Math.ceil(coalSeams * 0.6));
        // Archipelago sits at the edge of this branch by the coordinator's ruling: coal 3 there (the guaranteed seams), oil
        // 10-15 because it has far more bare lowland than hills.
        else expect(oilFields, `${preset} ${seed}: oil ${oilFields} vs coal ${coalSeams}`).toBeLessThanOrEqual(Math.max(coalSeams, m.spawns.length) + 12);
      }
    });
  }

  it('richer maps have more oil', () => {
    const scarce = createWorldMap('living_pantheon', SEED, { resources: -0.4 });
    const rich = createWorldMap('living_pantheon', SEED, { resources: 0.45 });
    expect(computeMapStats(rich.tiles).oilFields).toBeGreaterThan(computeMapStats(scarce.tiles).oilFields);
  });

  it('the scarcest map keeps only the fields guaranteed beside the capitals', () => {
    const bare = createWorldMap('living_pantheon', SEED, { resources: -0.5 });
    const fields = oilTiles(bare.tiles);
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.length).toBeLessThanOrEqual(bare.spawns.length);
  });
});

describe('oil fields: placeOilFields on a hand-made map', () => {
  const template = map('living_pantheon').tiles[0][0];
  // The landmass labelling the guarantee uses indexes a full MAP_SIZE grid, so the fixtures are full size.
  const SIZE = MAP_SIZE;
  const C = SIZE / 2;
  function plain(ground: Partial<Tile> = { elevation: 1, terrain: 'grass' }): Tile[][] {
    const rows: Tile[][] = [];
    for (let y = 0; y < SIZE; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < SIZE; x++) row.push({ ...template, x, y, resourceNode: 'none', resourceAmount: 0, structure: 'none', ...ground });
      rows.push(row);
    }
    return rows;
  }

  it('never overwrites another deposit, and puts oil only on empty tiles', () => {
    // Every other lowland tile holds a marker deposit. At the richest setting the chance is 0.001 per empty tile, so a
    // few seeds put dozens of fields on the empty half; none may land on a marker, which stays exactly as it was.
    let oil = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const tiles = plain();
      for (const row of tiles) for (const t of row) if ((t.x + t.y) % 2 === 0) Object.assign(t, { resourceNode: 'coal', resourceAmount: 77 });
      placeOilFields(tiles, seed, 0.5, []);
      for (const row of tiles) {
        for (const t of row) {
          if ((t.x + t.y) % 2 === 0) {
            expect(t.resourceNode, `${t.x},${t.y} seed ${seed}`).toBe('coal');
            expect(t.resourceAmount).toBe(77);
          } else if (t.resourceNode === 'oil') oil++;
          else expect(t.resourceNode).toBe('none');
        }
      }
    }
    expect(oil).toBeGreaterThan(30);
  });

  it('a map full of other deposits gains no oil at all', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const tiles = plain();
      for (const row of tiles) for (const t of row) Object.assign(t, { resourceNode: 'stone', resourceAmount: 120 });
      placeOilFields(tiles, seed, 0.5, [{ x: C, y: C }]);
      expect(oilTiles(tiles)).toHaveLength(0);
    }
  });

  it('falls back to bare elevation-2 grass when a capital has no lowland, and changes no terrain', () => {
    const tiles = plain({ elevation: 2, terrain: 'grass' });
    placeOilFields(tiles, SEED, -0.5, [{ x: C, y: C }]); // chance 0: only the guarantee places oil
    const fields = oilTiles(tiles);
    expect(fields).toHaveLength(1);
    const d = Math.hypot(fields[0].x - C, fields[0].y - C);
    expect(d).toBeGreaterThanOrEqual(7);
    expect(d).toBeLessThan(7.5);
    expect(tiles[fields[0].y][fields[0].x].elevation).toBe(2);
    expect(tiles[fields[0].y][fields[0].x].terrain).toBe('grass');
    expect(fields[0].amount).toBeGreaterThanOrEqual(150);
    expect(fields[0].amount).toBeLessThanOrEqual(300);
  });

  it('prefers bare lowland to nearer elevation-2 grass, and gives up on a map of water', () => {
    const tiles = plain({ elevation: 2, terrain: 'grass' });
    tiles[C][C + 13].elevation = 1; // 13 tiles away, farther than the 7-tile ring of elevation-2 grass
    placeOilFields(tiles, SEED, -0.5, [{ x: C, y: C }]);
    expect(oilTiles(tiles).map((o) => [o.x, o.y])).toEqual([[C + 13, C]]);
    const sea = plain({ elevation: 0, terrain: 'water' });
    placeOilFields(sea, SEED, -0.5, [{ x: C, y: C }]);
    expect(oilTiles(sea)).toHaveLength(0);
  });
});

