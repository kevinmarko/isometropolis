// [feat-terrain-combat] Task 2.1: how the land changes one hit.
import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { isRangedRole, terrainCombatMods } from '../sim/war/terrainCombat.ts';

const t = (p: Record<string, unknown>): Tile => ({ terrain: 'grass', elevation: 0, structure: 'none', ...p }) as unknown as Tile;

describe('terrainCombatMods', () => {
  it('gives an archer on high ground +30% attack and +2 range', () => {
    expect(terrainCombatMods('archer', t({ elevation: 3 }), t({ elevation: 1 }), false, 0)).toEqual({ attackMult: 1.3, damageTakenMult: 1, rangeBonus: 2 });
  });
  it('caps the high-ground bonus at 2 levels', () => {
    const m = terrainCombatMods('archer', t({ elevation: 4 }), t({ elevation: 0 }), false, 0);
    expect(m.attackMult).toBeCloseTo(1.3);
    expect(m.rangeBonus).toBe(2);
  });
  it('gives one level of high ground +15% attack and +1 range', () => {
    const m = terrainCombatMods('mage', t({ elevation: 2 }), t({ elevation: 1 }), false, 0);
    expect(m.attackMult).toBeCloseTo(1.15);
    expect(m.rangeBonus).toBe(1);
  });
  it('penalises attacking uphill', () => {
    const m = terrainCombatMods('soldier', t({ elevation: 0 }), t({ elevation: 2 }), false, 0);
    expect(m.attackMult).toBeCloseTo(0.85);
    expect(m.rangeBonus).toBe(0);
  });
  it('gives melee no extra range from high ground but still more attack', () => {
    const m = terrainCombatMods('soldier', t({ elevation: 2 }), t({ elevation: 0 }), false, 0);
    expect(m.rangeBonus).toBe(0);
    expect(m.attackMult).toBeCloseTo(1.3);
  });
  it('is neutral on flat ground', () => {
    expect(terrainCombatMods('archer', t({}), t({}), false, 0)).toEqual({ attackMult: 1, damageTakenMult: 1, rangeBonus: 0 });
  });
  it('forest cover blunts ranged hits only', () => {
    expect(terrainCombatMods('archer', t({}), t({ terrain: 'forest' }), false, 0).damageTakenMult).toBeCloseTo(0.75);
    expect(terrainCombatMods('soldier', t({}), t({ terrain: 'forest' }), false, 0).damageTakenMult).toBe(1);
  });
  it('bridges are exposed', () => {
    expect(terrainCombatMods('soldier', t({}), t({ bridgeKind: 'stone' }), false, 0).damageTakenMult).toBeCloseTo(1.25);
  });
  it('a holding defender on a chokepoint takes less damage', () => {
    expect(terrainCombatMods('soldier', t({}), t({}), true, 0.75).damageTakenMult).toBeCloseTo(0.8);
    expect(terrainCombatMods('soldier', t({}), t({}), true, 0.6).damageTakenMult).toBeCloseTo(0.8);
    expect(terrainCombatMods('soldier', t({}), t({}), true, 0.59).damageTakenMult).toBe(1);
    expect(terrainCombatMods('soldier', t({}), t({}), false, 0.75).damageTakenMult).toBe(1);
  });
  it('multiplies forest, bridge and chokepoint together', () => {
    const m = terrainCombatMods('archer', t({}), t({ terrain: 'forest', bridgeKind: 'stone' }), true, 0.9);
    expect(m.damageTakenMult).toBeCloseTo(0.75 * 1.25 * 0.8);
  });
  it('never returns NaN for garbage input', () => {
    const bad = { terrain: undefined, elevation: undefined } as unknown as Tile;
    const m = terrainCombatMods('archer', bad, bad, true, Number.NaN);
    expect(m).toEqual({ attackMult: 1, damageTakenMult: 1, rangeBonus: 0 });
    const m2 = terrainCombatMods('archer', t({ elevation: 3 }), bad, false, undefined as unknown as number);
    expect(Number.isFinite(m2.attackMult) && Number.isFinite(m2.damageTakenMult) && Number.isFinite(m2.rangeBonus)).toBe(true);
    expect(m2.rangeBonus).toBe(2);
  });
});

describe('isRangedRole', () => {
  it('knows who shoots', () => {
    for (const r of ['archer', 'ranger', 'mage', 'siege', 'warship', 'airship'] as const) expect(isRangedRole(r)).toBe(true);
    for (const r of ['soldier', 'cavalry', 'paladin', 'villager'] as const) expect(isRangedRole(r)).toBe(false);
  });
});
