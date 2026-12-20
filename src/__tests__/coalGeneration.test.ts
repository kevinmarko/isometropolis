/**
 * Coal seams on a new map. They are placed by their own pass after everything else (so the terrain, the other
 * deposits and the random sequence of every preset stay exactly as they were), only on bare hills and rock, with at
 * least one seam within reach of every capital, and more of them on a map set to rich resources.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { COAL_CAPITAL_REACH, createWorldMap, placeCoalSeams, type MapGenResult } from '../sim/mapGen.ts';
import { labelRegions } from '../sim/mapPresetLayouts.ts';
import { MAP_PRESET_ORDER, computeMapStats } from '../sim/mapPresetInfo.ts';
import { hasStoneDeposit } from '../sim/mineSites.ts';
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

function coalTiles(tiles: Tile[][]): Array<{ x: number; y: number; amount: number }> {
  const out: Array<{ x: number; y: number; amount: number }> = [];
  for (const row of tiles) for (const t of row) if (t.resourceNode === 'coal') out.push({ x: t.x, y: t.y, amount: t.resourceAmount });
  return out;
}

function nearestCoal(tiles: Tile[][], at: { x: number; y: number }): number {
  let best = Infinity;
  for (const c of coalTiles(tiles)) best = Math.min(best, Math.hypot(c.x - at.x, c.y - at.y));
  return best;
}

describe('coal seams: new maps', () => {
  for (const preset of MAP_PRESET_ORDER) {
    it(`${preset}: every capital has a coal seam within ${COAL_CAPITAL_REACH} tiles`, () => {
      const m = map(preset);
      expect(m.spawns.length).toBeGreaterThan(0);
      for (const s of m.spawns) {
        expect(nearestCoal(m.tiles, s)).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
      }
    });

    it(`${preset}: coal sits on dry land at elevation 1 or 2, never on forest, another deposit or a ruin`, () => {
      const m = map(preset);
      const seams = coalTiles(m.tiles);
      expect(seams.length).toBeGreaterThan(0);
      let onPlainGround = 0;
      for (const c of seams) {
        const t = m.tiles[c.y][c.x];
        expect([1, 2]).toContain(t.elevation);
        expect(t.structure).toBe('none');
        expect(c.amount).toBeGreaterThanOrEqual(90);
        expect(c.amount).toBeLessThan(240);
        if (!['hill', 'mountain', 'scorched'].includes(t.terrain)) {
          // Only a seam guaranteed beside a capital where there is no hill in reach may sit on plain ground.
          onPlainGround++;
          expect(['grass', 'fertile', 'sand']).toContain(t.terrain);
          const d = Math.min(...m.spawns.map((s) => Math.hypot(s.x - c.x, s.y - c.y)));
          expect(d).toBeGreaterThanOrEqual(7);
          expect(d).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
        }
      }
      expect(onPlainGround).toBeLessThanOrEqual(m.spawns.length);
    });

    it(`${preset}: coal generation is deterministic`, () => {
      const again = createWorldMap(preset, SEED);
      expect(coalTiles(again.tiles)).toEqual(coalTiles(map(preset).tiles));
    });

    it(`${preset}: the pass only turns empty land into coal, nothing else on a tile changes`, () => {
      const m = map(preset);
      // The same map with every seam taken back out, then the pass run on it again.
      const bare = m.tiles.map((row) =>
        row.map((t) => (t.resourceNode === 'coal' ? { ...t, resourceNode: 'none' as const, resourceAmount: 0 } : { ...t }))
      );
      const before = bare.map((row) => row.map((t) => ({ ...t })));
      placeCoalSeams(bare, SEED, 0, m.spawns);
      let turned = 0;
      const problems: string[] = [];
      for (let y = 0; y < bare.length; y++) {
        for (let x = 0; x < bare[y].length; x++) {
          const a = before[y][x];
          const b = bare[y][x];
          if (b.resourceNode !== a.resourceNode || b.resourceAmount !== a.resourceAmount) {
            if (a.resourceNode !== 'none' || b.resourceNode !== 'coal') problems.push(`${x},${y} was ${a.resourceNode}, now ${b.resourceNode}`);
            turned++;
          }
          for (const key of Object.keys(a) as Array<keyof Tile>) {
            if (key === 'resourceNode' || key === 'resourceAmount') continue;
            if (b[key] !== a[key]) problems.push(`${x},${y} field ${key} changed`);
          }
          // Running the pass on the bare map gives back the generated map, seam for seam.
          if (b.resourceNode !== m.tiles[y][x].resourceNode || b.resourceAmount !== m.tiles[y][x].resourceAmount) {
            problems.push(`${x},${y} differs from the generated map`);
          }
        }
      }
      expect(problems.slice(0, 5)).toEqual([]);
      expect(turned).toBe(coalTiles(m.tiles).length);
    });

    it(`${preset}: MapStats.coalSeams equals a direct count`, () => {
      const m = map(preset);
      expect(computeMapStats(m.tiles).coalSeams).toBe(coalTiles(m.tiles).length);
    });
  }

  it('richer maps have more coal', () => {
    const scarce = createWorldMap('living_pantheon', SEED, { resources: -0.4 });
    const rich = createWorldMap('living_pantheon', SEED, { resources: 0.45 });
    expect(computeMapStats(rich.tiles).coalSeams).toBeGreaterThan(computeMapStats(scarce.tiles).coalSeams);
  });

  it('the scarcest map keeps only the seams guaranteed beside the capitals', () => {
    const bare = createWorldMap('living_pantheon', SEED, { resources: -0.5 });
    const seams = coalTiles(bare.tiles);
    expect(seams.length).toBeGreaterThan(0);
    expect(seams.length).toBeLessThanOrEqual(bare.spawns.length);
    for (const s of bare.spawns) expect(nearestCoal(bare.tiles, s)).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
  });

  // After the starting town is built (the real `new WorldState`, which clears and builds around every capital) each
  // capital must still have a coal seam AND a stone or gold-ore deposit it can walk to: a seam or deposit on another
  // island, or one the town has paved over, is no use. "Walk to" is the same landmass (elevation 1 or more) within a
  // radius, and the radius is the one the generator promises for coal (`COAL_CAPITAL_REACH`). The worst real distance
  // today is 13.9 tiles for coal and 12.4 for stone, so a deposit pushed further out fails here instead of passing a
  // looser bound. Both seeds are checked for coal; the stone check uses the first seed only (see the comment on it).
  function reachable(w: WorldState, at: { x: number; y: number }, reach: number, wanted: (t: Tile) => boolean): number {
    const land = labelRegions(w.tiles, (t) => t.elevation >= 1);
    const home = land.comp[at.y * MAP_SIZE + at.x];
    let best = Infinity;
    for (let y = Math.max(0, at.y - reach); y <= Math.min(MAP_SIZE - 1, at.y + reach); y++) {
      for (let x = Math.max(0, at.x - reach); x <= Math.min(MAP_SIZE - 1, at.x + reach); x++) {
        if (wanted(w.tiles[y][x]) && land.comp[y * MAP_SIZE + x] === home) best = Math.min(best, Math.hypot(x - at.x, y - at.y));
      }
    }
    return best;
  }

  for (const preset of MAP_PRESET_ORDER) {
    it(`${preset}: after the starting town is built every capital still has a reachable coal seam and a stone or gold-ore deposit`, () => {
      for (const seed of [SEED, 7]) {
        const w = new WorldState(preset, seed);
        expect(w.civs.length, `${preset} ${seed} civs`).toBeGreaterThan(0);
        for (const civ of w.civs) {
          const label = `${preset} seed ${seed} ${civ.name} at ${civ.capital!.x},${civ.capital!.y}`;
          expect(reachable(w, civ.capital!, COAL_CAPITAL_REACH, (t) => t.resourceNode === 'coal'), `${label}: coal`).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
          // Stone and gold ore are not guaranteed by the generator the way coal is. At seed 7 one capital on
          // archipelago_realms has none within 56 tiles (a known gap, reported in docs/features/resource-deposits.md),
          // so the stone check runs on the first seed only; it stays tight because it is the same radius as coal.
          if (seed === SEED) {
            expect(reachable(w, civ.capital!, COAL_CAPITAL_REACH, hasStoneDeposit), `${label}: stone or gold ore`).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
          }
        }
      }
    });
  }
});

describe('coal seams: placeCoalSeams on a hand-made map', () => {
  const template = map('living_pantheon').tiles[0][0];
  const SIZE = 40;
  /** Eight bands of five rows; only bands 0, 1 and 7 are legal places for a seam. */
  const BANDS: Array<{ name: string; legal: boolean; over: Partial<Tile> }> = [
    { name: 'flat hill', legal: true, over: { elevation: 1, terrain: 'hill' } },
    { name: 'hill', legal: true, over: { elevation: 2, terrain: 'hill' } },
    { name: 'hill with stone', legal: false, over: { elevation: 2, terrain: 'hill', resourceNode: 'stone', resourceAmount: 120 } },
    { name: 'high mountain', legal: false, over: { elevation: 3, terrain: 'mountain' } },
    { name: 'forest', legal: false, over: { elevation: 2, terrain: 'forest' } },
    { name: 'water', legal: false, over: { elevation: 0, terrain: 'water' } },
    { name: 'ruins on a hill', legal: false, over: { elevation: 2, terrain: 'hill', structure: 'ruins' } },
    { name: 'scorched rock', legal: true, over: { elevation: 1, terrain: 'scorched' } },
  ];
  function grid(): Tile[][] {
    const rows: Tile[][] = [];
    for (let y = 0; y < SIZE; y++) {
      const band = BANDS[Math.floor(y / 5)];
      const row: Tile[] = [];
      for (let x = 0; x < SIZE; x++) {
        row.push({ ...template, x, y, resourceNode: 'none', resourceAmount: 0, structure: 'none', ...band.over });
      }
      rows.push(row);
    }
    return rows;
  }

  it('places seams only on bare, legal ground and leaves every other tile as it was', () => {
    const tiles = grid();
    placeCoalSeams(tiles, SEED, 0.5, []);
    BANDS.forEach((band, i) => {
      let seams = 0;
      for (let y = i * 5; y < i * 5 + 5; y++) {
        for (let x = 0; x < SIZE; x++) {
          const t = tiles[y][x];
          if (t.resourceNode === 'coal') seams++;
          else expect(t.resourceNode).toBe(band.over.resourceNode ?? 'none');
        }
      }
      if (band.legal) expect(seams, band.name).toBeGreaterThan(0);
      else expect(seams, band.name).toBe(0);
    });
  });

  it('running the pass twice gives the same seams as running it once', () => {
    const once = grid();
    placeCoalSeams(once, SEED, 0.25, [{ x: 20, y: 7 }]);
    const twice = grid();
    placeCoalSeams(twice, SEED, 0.25, [{ x: 20, y: 7 }]);
    placeCoalSeams(twice, SEED, 0.25, [{ x: 20, y: 7 }]);
    expect(coalTiles(twice)).toEqual(coalTiles(once));
  });

  /** A map of one kind of ground (plain grass by default) with a few hills dropped on it. */
  function plain(hills: Array<{ x: number; y: number }>, ground: Partial<Tile> = { elevation: 1, terrain: 'grass' }): Tile[][] {
    const rows: Tile[][] = [];
    for (let y = 0; y < SIZE; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < SIZE; x++) {
        row.push({ ...template, x, y, resourceNode: 'none', resourceAmount: 0, structure: 'none', ...ground });
      }
      rows.push(row);
    }
    for (const h of hills) {
      rows[h.y][h.x].elevation = 2;
      rows[h.y][h.x].terrain = 'hill';
    }
    return rows;
  }
  const WATER: Partial<Tile> = { elevation: 0, terrain: 'water' };

  it('guarantees a seam on the nearest hill in reach, in preference to nearer plain ground', () => {
    const tiles = plain([{ x: 31, y: 20 }, { x: 5, y: 20 }]); // 11 and 15 tiles from the capital
    placeCoalSeams(tiles, SEED, -0.5, [{ x: 20, y: 20 }]); // chance 0: only the guarantee places coal
    expect(coalTiles(tiles).map((c) => [c.x, c.y])).toEqual([[31, 20]]);
    expect(tiles[20][31].terrain).toBe('hill');
    expect(coalTiles(tiles)[0].amount).toBeGreaterThanOrEqual(90);
    expect(coalTiles(tiles)[0].amount).toBeLessThan(240);
  });

  it('falls back to bare plain ground outside the starting town when there is no hill in reach, and changes no terrain', () => {
    const tiles = plain([{ x: 2, y: 2 }]);
    placeCoalSeams(tiles, SEED, -0.5, [{ x: 20, y: 20 }]);
    const seams = coalTiles(tiles);
    expect(seams).toHaveLength(1);
    const d = Math.hypot(seams[0].x - 20, seams[0].y - 20);
    expect(d).toBeGreaterThanOrEqual(7);
    expect(d).toBeLessThan(7.5);
    expect(tiles[seams[0].y][seams[0].x].terrain).toBe('grass');
    expect(tiles[seams[0].y][seams[0].x].elevation).toBe(1);
  });

  it('prefers grass to fertile land or sand, and never uses forest', () => {
    const tiles = plain([], { elevation: 1, terrain: 'forest' });
    tiles[11][20].terrain = 'sand'; // 9 tiles from the capital
    tiles[20][8].terrain = 'fertile'; // 12 tiles
    tiles[20][31].terrain = 'grass'; // 11 tiles: grass wins over the nearer sand
    placeCoalSeams(tiles, SEED, -0.5, [{ x: 20, y: 20 }]);
    expect(coalTiles(tiles).map((c) => [c.x, c.y])).toEqual([[31, 20]]);
  });

  it('widens to 24 tiles when nothing fits within 14, and gives up beyond that', () => {
    const near = plain([{ x: 38, y: 20 }], WATER); // 18 tiles from the capital, all else sea
    placeCoalSeams(near, SEED, -0.5, [{ x: 20, y: 20 }]);
    expect(coalTiles(near).map((c) => [c.x, c.y])).toEqual([[38, 20]]);
    const far = plain([{ x: 2, y: 2 }], WATER); // 50 tiles away
    placeCoalSeams(far, SEED, -0.5, [{ x: 38, y: 38 }]);
    expect(coalTiles(far)).toHaveLength(0);
  });

  it('forces no seam on a map with no land at all', () => {
    const tiles = plain([], WATER);
    placeCoalSeams(tiles, SEED, -0.5, [{ x: 20, y: 20 }]);
    expect(coalTiles(tiles)).toHaveLength(0);
  });

  it('leaves a capital alone when a seam is already within reach', () => {
    const tiles = grid();
    // On the hill band every tile has a 6% chance, so a seam within 14 tiles is certain; no extra seam is forced.
    const withCap = grid();
    placeCoalSeams(tiles, SEED, 0.5, []);
    placeCoalSeams(withCap, SEED, 0.5, [{ x: 20, y: 7 }]);
    expect(coalTiles(withCap)).toEqual(coalTiles(tiles));
  });
});
