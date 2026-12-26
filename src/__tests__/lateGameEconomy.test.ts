/**
 * Late-game economy tuning checks (Phase 4):
 *  - `deep_coffers` requires 50,000 Gold (not met at 49,999, met at 50,000).
 *  - Tuned late-game major infrastructure & high-tier attractions cost more Gold than early Age I-II counterparts.
 *  - Every tuned TOOL_DEFS[tool].goldCost stays synchronized with STRUCTURE_DEFS[st].goldCost and toolCost().
 *  - The 5 tools pinned in toolCost.test.ts remain untouched.
 */
import { describe, expect, it } from 'vitest';
import { STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { MILESTONES, getMilestoneProgress, stepMilestonesTick } from '../sim/milestones.ts';
import { getToolStructureType } from '../sim/smartTools.ts';
import { toolCost } from '../ui/toolCost.ts';
import type { StructureType, ToolId } from '../types.ts';

const TUNED_LATE_GAME_BUILDS: ReadonlyArray<readonly [StructureType, ToolId, number]> = [
  ['stadium', 'civ_stadium', 38],
  ['nuclear_plant', 'civ_nuclear_plant', 240],
  ['eco_arcology', 'civ_eco_arcology', 1350],
  ['plasma_gasifier', 'civ_plasma_waste', 90],
  ['theme_park_gate', 'civ_theme_park_gate', 52],
  ['roller_coaster', 'civ_roller_coaster', 60],
  ['ferris_wheel', 'civ_ferris_wheel', 46],
  ['water_park', 'civ_water_park', 56],
  ['international_airport', 'civ_international_airport', 180],
  ['cruise_terminal', 'civ_cruise_terminal', 85],
  ['grand_hotel', 'civ_grand_hotel', 55],
  ['fusion_reactor', 'civ_fusion_reactor', 420],
];

const EARLY_COUNTERPARTS: readonly StructureType[] = [
  'house',
  'townhouse',
  'market',
  'tavern',
  'park',
  'power_plant',
  'landfill',
  'gas_plant',
  'incinerator',
];

describe('deep_coffers milestone tuning', () => {
  it('requires 50,000 Gold (not met at 49,999, met at 50,000)', () => {
    const def = MILESTONES.find((m) => m.id === 'deep_coffers');
    expect(def?.goal).toBe('Hold 50,000 Gold in the treasury.');

    const world = new WorldState('living_pantheon', 11);
    const civ = world.getChosenCiv();
    civ.milestones = {};

    civ.gold = 49_999;
    const below = getMilestoneProgress(world, civ).find((m) => m.def.id === 'deep_coffers')!;
    expect(below.have).toBe(49_999);
    expect(below.need).toBe(50_000);
    expect(below.earnedYear).toBeUndefined();
    expect(stepMilestonesTick(world, civ)?.ids ?? []).not.toContain('deep_coffers');

    civ.gold = 50_000;
    const at = getMilestoneProgress(world, civ).find((m) => m.def.id === 'deep_coffers')!;
    expect(at.have).toBe(50_000);
    expect(at.need).toBe(50_000);
    expect(stepMilestonesTick(world, civ)?.ids ?? []).toContain('deep_coffers');
    expect(civ.milestones.deep_coffers).toBe(world.paceYear);
  });
});

describe('late-game build price calibration', () => {
  const maxEarlyGoldCost = Math.max(...EARLY_COUNTERPARTS.map((st) => STRUCTURE_DEFS[st].goldCost));

  it.each(TUNED_LATE_GAME_BUILDS)(
    '%s / %s is calibrated to %i Gold, exceeds early Age I-II counterparts, and stays synced',
    (st, tool, expectedGold) => {
      const def = STRUCTURE_DEFS[st];
      const toolDef = TOOL_DEFS[tool];

      expect(def.goldCost).toBe(expectedGold);
      expect(def.goldCost).toBeGreaterThan(maxEarlyGoldCost);
      expect(getToolStructureType(tool)).toBe(st);
      expect(toolDef.goldCost).toBe(def.goldCost);
      expect(toolCost(tool, 'street')?.gold).toBe(def.goldCost);
    }
  );

  it('leaves the 5 tools pinned by toolCost.test.ts untouched', () => {
    expect(toolCost('civ_landfill', 'street')).toMatchObject({ wood: 10, stone: 8, gold: 14 });
    expect(toolCost('civ_outpost', 'street')).toMatchObject({ wood: 30, stone: 20, gold: 0 });
    expect(toolCost('civ_interchange_t', 'street')).toMatchObject({ wood: 24, stone: 42, gold: 36 });
    expect(toolCost('civ_interchange_clover', 'street')).toMatchObject({ wood: 36, stone: 63, gold: 54 });
    expect(toolCost('civ_grand_central_4x4', 'street')).toMatchObject({ wood: 48, stone: 72, gold: 68 });
  });
});
