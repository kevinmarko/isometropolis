/**
 * Workstream A: a long computer-civ sim must build at least one of the new power source types (the AI rule in
 * power.ts `pickAiPowerSource`). ~15 s, so it lives in its own file listed in HEAVY_TESTS (vitest.config.ts).
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { StructureType } from '../types.ts';

describe('AI power choice (sim)', () => {
  it('a long computer-civ sim builds at least one new power source type', () => {
    const w = new WorldState();
    for (const c of w.civs) {
      c.autoBuild = true;
      c.era = 3;
      c.gold = 4000;
      c.wood = 4000;
      c.stone = 4000;
    }
    const newTypes = new Set<StructureType>(['gas_plant', 'wind_turbine', 'solar_farm', 'nuclear_plant']);
    let found = false;
    for (let i = 0; i < 260 && !found; i++) {
      w.stepWorldTick();
      for (const c of w.civs) {
        c.gold = Math.max(c.gold, 600);
        c.wood = Math.max(c.wood, 600);
        c.stone = Math.max(c.stone, 600);
      }
      if (i % 10 === 0) {
        for (let y = 0; y < w.tiles.length && !found; y++) {
          for (let x = 0; x < w.tiles[y].length; x++) {
            if (newTypes.has(w.tiles[y][x].structure)) {
              found = true;
              break;
            }
          }
        }
      }
    }
    expect(found).toBe(true);
  }, 90_000);
});
