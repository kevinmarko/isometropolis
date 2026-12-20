// [feat-terrain-combat] Task 2.2: how the land changes one step.
import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { terrainSpeedMult } from '../sim/war/terrainMovement.ts';

const t = (p: Record<string, unknown>): Tile => ({ terrain: 'grass', elevation: 0, structure: 'none', ...p }) as unknown as Tile;
const forest = t({ terrain: 'forest' });

describe('terrainSpeedMult', () => {
  it('slows cavalry, paladins and siege in forest', () => {
    expect(terrainSpeedMult('cavalry', t({}), forest)).toBeCloseTo(0.6);
    expect(terrainSpeedMult('paladin', t({}), forest)).toBeCloseTo(0.6);
    expect(terrainSpeedMult('siege', t({}), forest)).toBeCloseTo(0.5);
  });
  it('leaves foot soldiers alone in forest', () => {
    expect(terrainSpeedMult('soldier', t({}), forest)).toBe(1);
  });
  it('slows land units stepping up one level, not down or level', () => {
    expect(terrainSpeedMult('soldier', t({ elevation: 1 }), t({ elevation: 2 }))).toBeCloseTo(0.85);
    expect(terrainSpeedMult('soldier', t({ elevation: 2 }), t({ elevation: 1 }))).toBe(1);
    expect(terrainSpeedMult('soldier', t({ elevation: 2 }), t({ elevation: 2 }))).toBe(1);
  });
  it('speeds siege on a road', () => {
    expect(terrainSpeedMult('siege', t({}), t({ structure: 'road' }))).toBeCloseTo(1.15);
    expect(terrainSpeedMult('soldier', t({}), t({ structure: 'road' }))).toBe(1);
  });
  it('combines forest and uphill multiplicatively', () => {
    expect(terrainSpeedMult('cavalry', t({ elevation: 0 }), t({ terrain: 'forest', elevation: 1 }))).toBeCloseTo(0.6 * 0.85);
  });
  it('never affects water or air units', () => {
    const up = t({ terrain: 'forest', elevation: 3, structure: 'road' });
    for (const r of ['warship', 'airship', 'boat', 'kraken', 'dragon', 'ferry', 'cargo_ship', 'cruise_ship', 'water_taxi'] as const) {
      expect(terrainSpeedMult(r, t({}), up)).toBe(1);
    }
  });
  it('treats missing elevation as 0 and never returns NaN', () => {
    const bad = { terrain: undefined, elevation: undefined } as unknown as Tile;
    expect(terrainSpeedMult('soldier', bad, bad)).toBe(1);
    expect(terrainSpeedMult('soldier', bad, t({ elevation: 1 }))).toBeCloseTo(0.85);
    expect(terrainSpeedMult('cavalry', t({ elevation: 1 }), bad)).toBe(1);
    expect(Number.isNaN(terrainSpeedMult('siege', undefined as unknown as Tile, undefined as unknown as Tile))).toBe(false);
  });
});
