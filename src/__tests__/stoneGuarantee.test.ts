/**
 * Every capital has a stone or gold-ore deposit within reach, so a Stone & Ore Mine can always be built (the Mill / Mine
 * decree needs a real deposit under it). The guarantee sits in `mapGen.ts` beside the coal one and only acts on a
 * capital that has none in reach.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { COAL_CAPITAL_REACH, createWorldMap, guaranteeStoneNear } from '../sim/mapGen.ts';
import { labelRegions } from '../sim/mapPresetLayouts.ts';
import { MAP_PRESET_ORDER } from '../sim/mapPresetInfo.ts';
import { hasStoneDeposit } from '../sim/mineSites.ts';
import { MAP_SIZE, type Tile } from '../types.ts';

function nearestDeposit(tiles: Tile[][], at: { x: number; y: number }): number {
  const land = labelRegions(tiles, (t) => t.elevation >= 1);
  const home = land.comp[at.y * MAP_SIZE + at.x];
  let best = Infinity;
  for (const row of tiles) {
    for (const t of row) {
      if (hasStoneDeposit(t) && land.comp[t.y * MAP_SIZE + t.x] === home) best = Math.min(best, Math.hypot(t.x - at.x, t.y - at.y));
    }
  }
  return best;
}

describe('stone and gold-ore guarantee', () => {
  for (const preset of MAP_PRESET_ORDER) {
    it(`${preset}: after the starting town is built every capital has a reachable stone or gold-ore deposit (seeds 2026, 7, 99)`, () => {
      for (const seed of [2026, 7, 99]) {
        const w = new WorldState(preset, seed);
        expect(w.civs.length, `${preset} ${seed} civs`).toBeGreaterThan(0);
        for (const civ of w.civs) {
          const d = nearestDeposit(w.tiles, civ.capital!);
          expect(d, `${preset} seed ${seed} ${civ.name} at ${civ.capital!.x},${civ.capital!.y}`).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
        }
      }
    });
  }

  it('puts a deposit on bare land outside the starting town when a capital has none, and changes nothing else', () => {
    const m = createWorldMap('archipelago_realms', 7);
    const cap = m.spawns[0];
    // Strip every deposit near the first capital, then let the guarantee run again.
    for (const row of m.tiles) {
      for (const t of row) {
        if (hasStoneDeposit(t) && Math.hypot(t.x - cap.x, t.y - cap.y) <= COAL_CAPITAL_REACH + 8) {
          t.resourceNode = 'none';
          t.resourceAmount = 0;
        }
      }
    }
    expect(nearestDeposit(m.tiles, cap)).toBeGreaterThan(COAL_CAPITAL_REACH);
    const before = m.tiles.map((row) => row.map((t) => ({ ...t })));
    guaranteeStoneNear(m.tiles, 7, m.spawns);
    const d = nearestDeposit(m.tiles, cap);
    expect(d).toBeGreaterThanOrEqual(7);
    expect(d).toBeLessThanOrEqual(COAL_CAPITAL_REACH);
    let changed = 0;
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const a = before[y][x];
        const b = m.tiles[y][x];
        if (a.resourceNode === b.resourceNode && a.resourceAmount === b.resourceAmount) continue;
        changed++;
        expect(a.resourceNode).toBe('none');
        expect(hasStoneDeposit(b)).toBe(true);
        expect(b.terrain).toBe(a.terrain);
        expect(b.elevation).toBe(a.elevation);
        expect(b.structure).toBe('none');
      }
    }
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThanOrEqual(m.spawns.length);
  });

  it('is a no-op on a generated map (running it again changes nothing)', () => {
    const m = createWorldMap('archipelago_realms', 7);
    const before = m.tiles.map((row) => row.map((t) => `${t.resourceNode}:${t.resourceAmount}`).join(',')).join('|');
    guaranteeStoneNear(m.tiles, 7, m.spawns);
    expect(m.tiles.map((row) => row.map((t) => `${t.resourceNode}:${t.resourceAmount}`).join(',')).join('|')).toBe(before);
  });
});
