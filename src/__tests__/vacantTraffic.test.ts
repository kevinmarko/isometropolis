import { describe, expect, it } from 'vitest';
import { tileTrafficWeight } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';

function tileOf(structure: Tile['structure'], vacant: boolean): Tile {
  const world = new WorldState();
  const t = world.tiles[10][10];
  t.structure = structure;
  t.level = 1;
  t.vacantSince = vacant ? 5 : undefined;
  return t;
}

describe('vacant buildings and road traffic', () => {
  it.each(['market', 'emporium', 'factory', 'warehouse'] as const)('%s: closed sends no traffic, open does', (st) => {
    expect(tileTrafficWeight(tileOf(st, false))).toBeGreaterThan(0);
    expect(tileTrafficWeight(tileOf(st, true))).toBe(0);
  });

  it('homes are unaffected', () => {
    expect(tileTrafficWeight(tileOf('apartment', false))).toBeGreaterThan(0);
  });
});
