import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { CHOKEPOINT_MIN_SCORE } from '../sim/war/terrainCombatConfig.ts';
import {
  DEFENSE_COLORS,
  DEFENSE_SUB,
  buildDefenseOverlayGeometry,
  defenseOverlayColor,
  defenseWindowAround,
} from '../render3d/defenseOverlay3d.ts';

const PLAYER = 1;

function tile(x: number, y: number, over: Partial<Tile> = {}): Tile {
  return { x, y, terrain: 'grass', elevation: 1, ownerCivId: PLAYER, ...over } as Tile;
}
function grid(w: number, h: number, over: (x: number, y: number) => Partial<Tile> = () => ({})): Tile[][] {
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => tile(x, y, over(x, y))));
}
const flat = (): number => 1;
const noChoke = (): number => 0;

describe('defenseOverlayColor', () => {
  it('tints high ground green', () => {
    expect(defenseOverlayColor(tile(0, 0, { elevation: 2 }), 0, PLAYER)).toEqual(DEFENSE_COLORS.highGround);
    expect(defenseOverlayColor(tile(0, 0, { elevation: 4 }), 0, PLAYER)).toEqual(DEFENSE_COLORS.highGround);
  });
  it('does not tint plain low land', () => {
    expect(defenseOverlayColor(tile(0, 0, { elevation: 1 }), 0, PLAYER)).toBeNull();
  });
  it('tints forest teal', () => {
    expect(defenseOverlayColor(tile(0, 0, { terrain: 'forest' }), 0, PLAYER)).toEqual(DEFENSE_COLORS.forest);
  });
  it('tints chokepoints amber, and amber wins over green and teal', () => {
    expect(defenseOverlayColor(tile(0, 0), CHOKEPOINT_MIN_SCORE, PLAYER)).toEqual(DEFENSE_COLORS.chokepoint);
    expect(defenseOverlayColor(tile(0, 0, { elevation: 3 }), 0.9, PLAYER)).toEqual(DEFENSE_COLORS.chokepoint);
    expect(defenseOverlayColor(tile(0, 0, { terrain: 'forest' }), 0.9, PLAYER)).toEqual(DEFENSE_COLORS.chokepoint);
    expect(defenseOverlayColor(tile(0, 0, { elevation: 3 }), CHOKEPOINT_MIN_SCORE - 0.01, PLAYER)).toEqual(DEFENSE_COLORS.highGround);
  });
  it('gives green priority over teal on high forest', () => {
    expect(defenseOverlayColor(tile(0, 0, { terrain: 'forest', elevation: 2 }), 0, PLAYER)).toEqual(DEFENSE_COLORS.highGround);
  });
  it('is null for other civs, unowned land and a missing viewer civ', () => {
    expect(defenseOverlayColor(tile(0, 0, { ownerCivId: 2, elevation: 3 }), 0.9, PLAYER)).toBeNull();
    expect(defenseOverlayColor(tile(0, 0, { ownerCivId: null, elevation: 3 }), 0.9, PLAYER)).toBeNull();
    expect(defenseOverlayColor(tile(0, 0, { elevation: 3 }), 0.9, null)).toBeNull();
  });
  it('is null for water', () => {
    expect(defenseOverlayColor(tile(0, 0, { terrain: 'water', elevation: 0 }), 0.9, PLAYER)).toBeNull();
    expect(defenseOverlayColor(tile(0, 0, { terrain: 'deep_water', elevation: 0 }), 0, PLAYER)).toBeNull();
  });
});

describe('buildDefenseOverlayGeometry', () => {
  it('is empty when the player owns nothing coloured', () => {
    const tiles = grid(4, 4, () => ({ ownerCivId: 2, elevation: 3 }));
    const g = buildDefenseOverlayGeometry(tiles, PLAYER, noChoke, undefined, flat);
    expect(g.positions).toHaveLength(0);
    expect(g.colors).toHaveLength(0);
    expect(g.indices).toHaveLength(0);
    expect(g.tileCount).toBe(0);
  });

  it('is empty for plain low land', () => {
    const g = buildDefenseOverlayGeometry(grid(3, 3), PLAYER, noChoke, undefined, flat);
    expect(g.tileCount).toBe(0);
  });

  it('vertex count scales with the number of coloured tiles', () => {
    const per = (DEFENSE_SUB + 1) * (DEFENSE_SUB + 1);
    const one = buildDefenseOverlayGeometry(grid(3, 3, (x, y) => (x === 1 && y === 1 ? { elevation: 3 } : {})), PLAYER, noChoke, undefined, flat);
    expect(one.tileCount).toBe(1);
    expect(one.positions.length / 3).toBe(per);
    const four = buildDefenseOverlayGeometry(grid(3, 3, (x, y) => (x < 2 && y < 2 ? { elevation: 3 } : {})), PLAYER, noChoke, undefined, flat);
    expect(four.tileCount).toBe(4);
    expect(four.positions.length / 3).toBe(4 * per);
    expect(four.indices.length).toBe(4 * DEFENSE_SUB * DEFENSE_SUB * 6);
  });

  it('writes one RGBA colour per vertex and valid indices', () => {
    const g = buildDefenseOverlayGeometry(grid(2, 2, () => ({ terrain: 'forest' })), PLAYER, noChoke, undefined, flat);
    const verts = g.positions.length / 3;
    expect(g.colors.length).toBe(verts * 4);
    expect(g.colors.slice(0, 4)).toEqual([...DEFENSE_COLORS.forest]);
    expect(Math.max(...g.indices)).toBeLessThan(verts);
  });

  it('uses the chokepoint callback and colours it amber over high ground', () => {
    const tiles = grid(2, 1, () => ({ elevation: 3 }));
    const g = buildDefenseOverlayGeometry(tiles, PLAYER, (x) => (x === 1 ? 0.9 : 0), undefined, flat);
    const per = (DEFENSE_SUB + 1) * (DEFENSE_SUB + 1);
    expect(g.colors.slice(0, 4)).toEqual([...DEFENSE_COLORS.highGround]);
    expect(g.colors.slice(per * 4, per * 4 + 4)).toEqual([...DEFENSE_COLORS.chokepoint]);
  });

  it('takes heights from the sampler', () => {
    const tiles = grid(2, 2, () => ({ elevation: 3 }));
    const g = buildDefenseOverlayGeometry(tiles, PLAYER, noChoke, undefined, (x, z) => 5 + x * 0.5 + z * 0.25);
    for (let i = 0; i < g.positions.length; i += 3) {
      expect(g.positions[i + 1]).toBeCloseTo(5 + g.positions[i] * 0.5 + g.positions[i + 2] * 0.25, 6);
    }
  });

  it('only scans tiles inside the window (inclusive of x0,y0, exclusive of x1,y1)', () => {
    const tiles = grid(10, 10, () => ({ elevation: 3 }));
    const g = buildDefenseOverlayGeometry(tiles, PLAYER, noChoke, { x0: 2, y0: 3, x1: 5, y1: 4 }, flat);
    expect(g.tileCount).toBe(3);
    for (let i = 0; i < g.positions.length; i += 3) {
      expect(g.positions[i]).toBeGreaterThanOrEqual(2);
      expect(g.positions[i]).toBeLessThanOrEqual(5);
      expect(g.positions[i + 2]).toBeGreaterThanOrEqual(3);
      expect(g.positions[i + 2]).toBeLessThanOrEqual(4);
    }
  });

  it('clamps a window that runs off the map', () => {
    const tiles = grid(3, 3, () => ({ elevation: 3 }));
    const g = buildDefenseOverlayGeometry(tiles, PLAYER, noChoke, { x0: -5, y0: -5, x1: 99, y1: 99 }, flat);
    expect(g.tileCount).toBe(9);
  });

  it('does not ask for chokepoints on tiles it will not draw', () => {
    const tiles = grid(4, 4, (x) => ({ ownerCivId: x === 0 ? PLAYER : 2 }));
    const asked: string[] = [];
    buildDefenseOverlayGeometry(tiles, PLAYER, (x, y) => { asked.push(`${x},${y}`); return 0; }, undefined, flat);
    expect(asked.every((k) => k.startsWith('0,'))).toBe(true);
  });
});

describe('defenseWindowAround', () => {
  it('centres on the camera and clamps to the map', () => {
    const w = defenseWindowAround(100, 100, 256, 256);
    expect(w.x1 - w.x0).toBe(w.y1 - w.y0);
    expect(w.x0).toBeLessThan(100);
    expect(w.x1).toBeGreaterThan(100);
    const edge = defenseWindowAround(0, 0, 256, 256);
    expect(edge.x0).toBe(0);
    expect(edge.y0).toBe(0);
    const far = defenseWindowAround(255, 255, 256, 256);
    expect(far.x1).toBe(256);
    expect(far.y1).toBe(256);
  });
});
