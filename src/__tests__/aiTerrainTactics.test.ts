import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';
import { defensiveApproachCost, pickDefensivePosition } from '../sim/war/aiTerrainTactics.ts';
import { findEdgeSpawnForInvasion } from '../sim/warfare.ts';
import type { ElevationLevel } from '../types.ts';

/** A flat, empty, all-land world (elevation 1 grass) so tests set only the tiles they care about. */
function flatWorld(seed: number): WorldState {
  const w = new WorldState('living_pantheon', seed);
  for (const row of w.tiles) {
    for (const t of row) {
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = null;
    }
  }
  return w;
}

const set = (w: WorldState, x: number, y: number, terrain: 'grass' | 'forest' | 'water' | 'mountain', elevation: ElevationLevel) => {
  w.tiles[y][x].terrain = terrain;
  w.tiles[y][x].elevation = elevation;
};

describe('AI terrain tactics', () => {
  const near = { x: 100, y: 100 };

  it('picks the highest valid tile within 4 tiles', () => {
    const w = flatWorld(1);
    set(w, 103, 101, 'grass', 3);
    set(w, 98, 100, 'grass', 2);
    set(w, 106, 100, 'grass', 4); // beyond the radius
    expect(pickDefensivePosition(w, near, 'soldier')).toEqual({ x: 103, y: 101 });
  });

  it('never picks water, a structure, or a mountain, however high', () => {
    const w = flatWorld(2);
    set(w, 101, 100, 'water', 4);
    w.tiles[100][102].elevation = 4;
    w.tiles[100][102].structure = 'house';
    set(w, 100, 102, 'mountain', 4);
    set(w, 99, 99, 'grass', 2);
    expect(pickDefensivePosition(w, near, 'archer')).toEqual({ x: 99, y: 99 });
  });

  it('stays put when nothing is better', () => {
    const w = flatWorld(3);
    expect(pickDefensivePosition(w, near, 'soldier')).toEqual(near);
  });

  it('on equal heights a ranged role takes forest and a melee role does not', () => {
    const w = flatWorld(4);
    set(w, 102, 101, 'forest', 1);
    expect(pickDefensivePosition(w, near, 'archer')).toEqual({ x: 102, y: 101 });
    expect(pickDefensivePosition(w, near, 'soldier')).toEqual(near);
  });

  it('breaks ties by distance to the muster point, then lower y, then lower x', () => {
    const w = flatWorld(5);
    set(w, 103, 100, 'grass', 2);
    set(w, 98, 100, 'grass', 2);
    expect(pickDefensivePosition(w, near, 'soldier')).toEqual({ x: 98, y: 100 });
    const w2 = flatWorld(5);
    set(w2, 101, 102, 'grass', 2);
    set(w2, 102, 101, 'grass', 2);
    expect(pickDefensivePosition(w2, near, 'soldier')).toEqual({ x: 102, y: 101 });
  });

  it('approach cost is higher over forest and high ground, and zero over water', () => {
    const w = flatWorld(6);
    const from = { x: 120, y: 100 };
    const flat = defensiveApproachCost(w, from, near);
    for (let x = 105; x < 120; x++) set(w, x, 100, 'forest', 1);
    const forest = defensiveApproachCost(w, from, near);
    expect(forest).toBeGreaterThan(flat);
    for (let x = 105; x < 120; x++) set(w, x, 100, 'water', 0);
    expect(defensiveApproachCost(w, from, near)).toBeLessThan(flat);
  });

  it('an invasion takes the edge with the lowest defensive approach cost when two are otherwise equal', () => {
    // Target on the diagonal so the best North and West edge spots are exactly equidistant from it.
    const T = 39;
    expect(MAP_SIZE).toBeGreaterThan(80);
    const target = { x: T, y: T };
    const build = (guard: 'north' | 'west') => {
      const w = flatWorld(7);
      w.rng = () => 0.5;
      for (let i = 4; i < T; i++) {
        if (guard === 'north') set(w, T, i, 'forest', 1); // column the north approach walks down
        else set(w, i, T, 'forest', 1); // row the west approach walks along
      }
      return w;
    };
    const north = findEdgeSpawnForInvasion(build('north'), target, false);
    expect(north?.direction).toBe('West');
    const west = findEdgeSpawnForInvasion(build('west'), target, false);
    expect(west?.direction).toBe('North');
  });
});
