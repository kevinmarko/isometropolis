import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tile, UnitAgent, WorldContext } from '../types.ts';

// The sim pieces are other agents' work: wrap them so this file tests the wording and the wiring, not their numbers.
vi.mock('../sim/war/terrainCombat.ts', async (orig) => {
  const actual = await orig<typeof import('../sim/war/terrainCombat.ts')>();
  return { ...actual, terrainCombatMods: vi.fn(actual.terrainCombatMods) };
});
vi.mock('../sim/war/terrainMovement.ts', async (orig) => {
  const actual = await orig<typeof import('../sim/war/terrainMovement.ts')>();
  return { ...actual, terrainSpeedMult: vi.fn(actual.terrainSpeedMult) };
});
vi.mock('../sim/war/chokepoints.ts', async (orig) => {
  const actual = await orig<typeof import('../sim/war/chokepoints.ts')>();
  return { ...actual, chokepointScore: vi.fn(actual.chokepointScore) };
});

import { terrainCombatMods } from '../sim/war/terrainCombat.ts';
import { terrainSpeedMult } from '../sim/war/terrainMovement.ts';
import { chokepointScore } from '../sim/war/chokepoints.ts';
import { describeTerrainCombat, terrainEffectsText, terrainLinesForUnit } from '../ui/terrainCombatTips.ts';

const N = { attackMult: 1, damageTakenMult: 1, rangeBonus: 0 };

describe('describeTerrainCombat', () => {
  it('high ground names the attack bonus and the range bonus', () => {
    expect(describeTerrainCombat({ attackMult: 1.3, damageTakenMult: 1, rangeBonus: 2 }, 1)).toEqual([
      'On high ground: +30% attack, +2 range',
    ]);
  });

  it('leaves out the range part when there is none', () => {
    expect(describeTerrainCombat({ ...N, attackMult: 1.15 }, 1)).toEqual(['On high ground: +15% attack']);
  });

  it('attacking uphill shows the penalty, rounded', () => {
    expect(describeTerrainCombat({ ...N, attackMult: 0.85 }, 1)).toEqual(['Attacking uphill: -15% attack']);
    expect(describeTerrainCombat({ ...N, attackMult: 0.847 }, 1)).toEqual(['Attacking uphill: -15% attack']);
  });

  it('cover and bridge exposure', () => {
    expect(describeTerrainCombat({ ...N, damageTakenMult: 0.75 }, 1)).toEqual(['In cover: takes 25% less damage']);
    expect(describeTerrainCombat({ ...N, damageTakenMult: 1.25 }, 1)).toEqual(['Exposed on a bridge: takes 25% more damage']);
    expect(describeTerrainCombat({ ...N, damageTakenMult: 0.8 }, 1)).toEqual(['In cover: takes 20% less damage']);
    expect(describeTerrainCombat({ ...N, damageTakenMult: 0.75 * 0.8 }, 1)).toEqual(['In cover: takes 40% less damage']);
  });

  it('speed: forest, steep ground, roads', () => {
    expect(describeTerrainCombat(N, 0.6)).toEqual(['Slowed by forest']);
    expect(describeTerrainCombat(N, 0.5)).toEqual(['Slowed by forest']);
    expect(describeTerrainCombat(N, 0.85)).toEqual(['Slowed on steep ground']);
    expect(describeTerrainCombat(N, 1.15)).toEqual(['Faster on roads']);
  });

  it('lists several effects in attack, defence, speed order', () => {
    expect(describeTerrainCombat({ attackMult: 1.3, damageTakenMult: 0.75, rangeBonus: 2 }, 0.6)).toEqual([
      'On high ground: +30% attack, +2 range',
      'In cover: takes 25% less damage',
      'Slowed by forest',
    ]);
  });

  it('neutral gives nothing, and tiny drifts that round to 0% are ignored', () => {
    expect(describeTerrainCombat(N, 1)).toEqual([]);
    expect(describeTerrainCombat({ attackMult: 1.001, damageTakenMult: 0.999, rangeBonus: 0 }, 1.0001)).toEqual([]);
  });

  it('never prints a variable name', () => {
    const all = [
      ...describeTerrainCombat({ attackMult: 1.3, damageTakenMult: 0.75, rangeBonus: 2 }, 0.6),
      ...describeTerrainCombat({ attackMult: 0.85, damageTakenMult: 1.25, rangeBonus: 0 }, 1.15),
      ...describeTerrainCombat(N, 0.85),
    ];
    expect(all.length).toBeGreaterThan(5);
    for (const line of all) expect(line).not.toMatch(/mult|bonus|NaN|undefined|Infinity/i);
  });

  it('NaN and Infinity never leak into text', () => {
    const bad = [NaN, Infinity, -Infinity, undefined as unknown as number];
    for (const v of bad) {
      expect(describeTerrainCombat({ attackMult: v, damageTakenMult: v, rangeBonus: v }, v)).toEqual([]);
    }
    expect(describeTerrainCombat({ attackMult: 1.3, damageTakenMult: NaN, rangeBonus: NaN }, NaN)).toEqual([
      'On high ground: +30% attack',
    ]);
  });
});

describe('terrainLinesForUnit / terrainEffectsText', () => {
  const tile = { x: 4, y: 5, terrain: 'forest', elevation: 2, bridgeKind: undefined } as unknown as Tile;
  const ctx = {} as WorldContext;
  const unit = (over: Partial<UnitAgent>) => ({ id: 1, role: 'archer', hp: 10, x: 4.5, y: 5.5, ...over }) as UnitAgent;

  beforeEach(() => {
    vi.mocked(terrainCombatMods).mockReset();
    vi.mocked(terrainSpeedMult).mockReset();
    vi.mocked(chokepointScore).mockReset();
    vi.mocked(terrainCombatMods).mockReturnValue({ ...N });
    vi.mocked(terrainSpeedMult).mockReturnValue(1);
    vi.mocked(chokepointScore).mockReturnValue(0);
  });

  it('is empty for civilians without asking the sim', () => {
    expect(terrainLinesForUnit(ctx, unit({ role: 'villager' }), tile)).toEqual([]);
    expect(terrainCombatMods).not.toHaveBeenCalled();
  });

  it('is empty when the land does nothing', () => {
    expect(terrainLinesForUnit(ctx, unit({}), tile)).toEqual([]);
    expect(terrainEffectsText(ctx, [unit({})], tile)).toBe('');
  });

  it('compares defence against a same-height ranged attacker and attack against flat ground', () => {
    vi.mocked(chokepointScore).mockReturnValue(0.75);
    vi.mocked(terrainCombatMods).mockImplementation((role, atkTile, defTile, holding) => {
      if (role === 'archer' && defTile === tile) {
        expect(atkTile).toBe(tile); // same height as the defender's ground
        expect(holding).toBe(true);
        return { attackMult: 1, damageTakenMult: 0.6, rangeBonus: 0 };
      }
      expect(atkTile).toBe(tile);
      expect(defTile.elevation).toBe(1); // normal ground level, not sea level
      expect(defTile.terrain).toBe('grass');
      expect(defTile.bridgeKind).toBeUndefined();
      return { attackMult: 1.3, damageTakenMult: 1, rangeBonus: 2 };
    });
    vi.mocked(terrainSpeedMult).mockReturnValue(0.6);
    const lines = terrainLinesForUnit(ctx, unit({ role: 'cavalry', orderType: 'hold' }), tile);
    expect(lines).toEqual([
      'On high ground: +30% attack, +2 range',
      'In cover: takes 40% less damage',
      'Slowed by forest',
    ]);
    expect(chokepointScore).toHaveBeenCalledWith(ctx, 4, 5);
    expect(terrainSpeedMult).toHaveBeenCalledWith('cavalry', tile, tile);
  });

  it('passes holding=false for units without a hold order', () => {
    terrainLinesForUnit(ctx, unit({ orderType: 'move' }), tile);
    expect(vi.mocked(terrainCombatMods).mock.calls.every((c) => c[3] === false)).toBe(true);
  });

  it('terrainEffectsText uses the first military unit and joins lines with a dot', () => {
    vi.mocked(terrainCombatMods).mockReturnValue({ attackMult: 1.15, damageTakenMult: 1.25, rangeBonus: 0 });
    const text = terrainEffectsText(ctx, [unit({ role: 'villager' }), unit({ role: 'soldier' })], tile);
    expect(text).toBe('On high ground: +15% attack · Exposed on a bridge: takes 25% more damage');
  });
});
