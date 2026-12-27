import { describe, expect, it } from 'vitest';
import * as civAi from '../sim/civAi.ts';
import type { AiPlanOpts as CivAiPlanOpts, AiScaleKey as CivAiScaleKey } from '../sim/civAi.ts';
import {
  EMIGRATION_HOME_SCORE_FLOOR,
  EMIGRATION_MAX_RATE,
  LATE_KINGDOMS_POP,
  computeProjectedPopDelta,
  emigrationPoorness,
  isLateKingdoms,
  plagueHealthPenalty,
} from '../sim/ai/popGrowth.ts';
import {
  AI_GROWTH_CFG,
  type AiPlanOpts,
  type AiScaleKey,
  aiCharterReserve,
  aiComfortableTreasury,
  aiMaxAgentsPerCiv,
  aiMaxBlueprints,
  aiScaledTarget,
  aiTownCharterFee,
  aiTownHallCap,
} from '../sim/ai/aiGrowthConfig.ts';
import {
  recalculateTerritories,
  setTerritoryRecalcOverride,
} from '../sim/ai/territoryRecalc.ts';
import {
  type DetailedRciDemand,
  computeDetailedRciDemand,
  computeRciDemand,
  isArchetypeValidForZoneTier,
  pickArchetypeForZone,
} from '../sim/ai/zoneDemand.ts';
import {
  type CivStructureCounts,
  type EconomyBreakdown,
  accumulateStructureCount,
  civMinesCoal,
  civPumpsOil,
  computeEconomyBreakdown,
  createEmptyCounts,
  servicePlazaGoldAt,
} from '../sim/ai/civEconomy.ts';
import {
  findBuildSiteForCiv,
  placeAiStructure,
  siteSharedScore,
} from '../sim/ai/siteScoring.ts';
import { eraWeight } from '../sim/constants.ts';
import type { Civilization, Tile, WorldContext } from '../types.ts';

function makeCiv(overrides: Partial<Civilization> = {}): Civilization {
  return {
    era: 1,
    population: 50,
    residents: 50,
    housingCap: 80,
    food: 60,
    health: 80,
    ordinances: { free_clinics: false },
    ...overrides,
  } as unknown as Civilization;
}

describe('civAi extracted submodules re-exports', () => {
  it('re-exports referentially identical popGrowth symbols', () => {
    expect(civAi.LATE_KINGDOMS_POP).toBe(LATE_KINGDOMS_POP);
    expect(civAi.isLateKingdoms).toBe(isLateKingdoms);
    expect(civAi.plagueHealthPenalty).toBe(plagueHealthPenalty);
    expect(civAi.EMIGRATION_HOME_SCORE_FLOOR).toBe(EMIGRATION_HOME_SCORE_FLOOR);
    expect(civAi.EMIGRATION_MAX_RATE).toBe(EMIGRATION_MAX_RATE);
    expect(civAi.emigrationPoorness).toBe(emigrationPoorness);
    expect(civAi.computeProjectedPopDelta).toBe(computeProjectedPopDelta);
  });

  it('re-exports referentially identical aiGrowthConfig symbols and types', () => {
    expect(civAi.AI_GROWTH_CFG).toBe(AI_GROWTH_CFG);
    expect(civAi.aiScaledTarget).toBe(aiScaledTarget);
    expect(civAi.aiMaxBlueprints).toBe(aiMaxBlueprints);
    expect(civAi.aiTownHallCap).toBe(aiTownHallCap);
    expect(civAi.aiTownCharterFee).toBe(aiTownCharterFee);
    expect(civAi.aiCharterReserve).toBe(aiCharterReserve);
    expect(civAi.aiComfortableTreasury).toBe(aiComfortableTreasury);
    expect(civAi.aiMaxAgentsPerCiv).toBe(aiMaxAgentsPerCiv);

    const scaleKey: CivAiScaleKey = 'school';
    const subScaleKey: AiScaleKey = scaleKey;
    expect(aiScaledTarget(subScaleKey, 0)).toBe(1);

    const planOpts: CivAiPlanOpts = { computer: true, tick: 0 };
    const subPlanOpts: AiPlanOpts = planOpts;
    expect(subPlanOpts.computer).toBe(true);
  });

  it('re-exports referentially identical territoryRecalc symbols', () => {
    expect(civAi.setTerritoryRecalcOverride).toBe(setTerritoryRecalcOverride);
    expect(civAi.recalculateTerritories).toBe(recalculateTerritories);
  });

  it('re-exports referentially identical zoneDemand symbols and types', () => {
    expect(civAi.pickArchetypeForZone).toBe(pickArchetypeForZone);
    expect(civAi.isArchetypeValidForZoneTier).toBe(isArchetypeValidForZoneTier);
    expect(civAi.computeDetailedRciDemand).toBe(computeDetailedRciDemand);
    expect(civAi.computeRciDemand).toBe(computeRciDemand);

    const checkType: civAi.DetailedRciDemand | null = null;
    const subCheckType: DetailedRciDemand | null = checkType;
    expect(subCheckType).toBeNull();
  });

  it('re-exports referentially identical civEconomy and siteScoring symbols', () => {
    expect(civAi.createEmptyCounts).toBe(createEmptyCounts);
    expect(civAi.servicePlazaGoldAt).toBe(servicePlazaGoldAt);
    expect(civAi.accumulateStructureCount).toBe(accumulateStructureCount);
    expect(civAi.civMinesCoal).toBe(civMinesCoal);
    expect(civAi.civPumpsOil).toBe(civPumpsOil);
    expect(civAi.computeEconomyBreakdown).toBe(computeEconomyBreakdown);
    expect(civAi.placeAiStructure).toBe(placeAiStructure);
    expect(civAi.siteSharedScore).toBe(siteSharedScore);
    expect(civAi.findBuildSiteForCiv).toBe(findBuildSiteForCiv);

    const c: CivStructureCounts | null = null;
    const e: EconomyBreakdown | null = null;
    expect(c).toBeNull();
    expect(e).toBeNull();
  });
});

describe('zoneDemand module boundaries and validity checks', () => {
  it('has no import from ../civAi in zoneDemand.ts', async () => {
    const fs = (await import('node:fs' as string)) as { readFileSync(p: string, enc: string): string };
    const zoneDemandPath = decodeURIComponent(new URL('../sim/ai/zoneDemand.ts', import.meta.url).pathname);
    const source = fs.readFileSync(zoneDemandPath, 'utf8');
    expect(source).not.toMatch(/from\s+['"]\.\.\/civAi(?:\.ts)?['"]/);
    expect(source).not.toMatch(/import\s*\(\s*['"]\.\.\/civAi(?:\.ts)?['"]\s*\)/);
  });

  it('validates archetypes for zone tiers and district specializations', () => {
    const makeCtx = (era: number, districts: WorldContext['districts'] = []): WorldContext =>
      ({
        getCiv: (id: number | null) =>
          id === 1 ? ({ id: 1, era, educationLevel: 65, population: 100 } as unknown as Civilization) : undefined,
        districts,
      }) as unknown as WorldContext;
    const makeTile = (overrides: Partial<Tile> = {}): Tile =>
      ({
        x: 0,
        y: 0,
        ownerCivId: 1,
        resourceNode: 'none',
        districtId: null,
        ...overrides,
      }) as unknown as Tile;

    const era1Ctx = makeCtx(1);
    const era2Ctx = makeCtx(2);
    const era3Ctx = makeCtx(3);
    const baseTile = makeTile();

    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'house', 'residential', 1)).toBe(true);
    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'villa', 'residential', 1)).toBe(true);
    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'apartment', 'residential', 1)).toBe(false);
    expect(isArchetypeValidForZoneTier(era2Ctx, baseTile, 'townhouse', 'residential', 2)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'apartment', 'residential', 3)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'house', 'residential', 3)).toBe(false);

    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'market', 'commercial', 1)).toBe(true);
    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'office_tower', 'commercial', 1)).toBe(false);
    expect(isArchetypeValidForZoneTier(era2Ctx, baseTile, 'business_park', 'commercial', 2)).toBe(true);
    expect(isArchetypeValidForZoneTier(era2Ctx, baseTile, 'bank', 'commercial', 2)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'office_tower', 'commercial', 3)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'data_center', 'commercial', 3)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'market', 'commercial', 3)).toBe(false);

    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'workshop', 'industrial', 1)).toBe(true);
    expect(isArchetypeValidForZoneTier(era1Ctx, baseTile, 'factory', 'industrial', 1)).toBe(false);
    expect(isArchetypeValidForZoneTier(era2Ctx, baseTile, 'warehouse', 'industrial', 2)).toBe(true);
    expect(isArchetypeValidForZoneTier(era2Ctx, baseTile, 'logistics_hub', 'industrial', 2)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'factory', 'industrial', 3)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'semiconductor_fab', 'industrial', 3)).toBe(true);
    expect(isArchetypeValidForZoneTier(era3Ctx, baseTile, 'workshop', 'industrial', 3)).toBe(false);

    const tourismCtx = makeCtx(2, [
      { id: 10, specialization: 'tourism_leisure' } as unknown as WorldContext['districts'][number],
    ]);
    expect(
      isArchetypeValidForZoneTier(tourismCtx, makeTile({ districtId: 10 }), 'grand_hotel', 'commercial', 2)
    ).toBe(true);
    expect(isArchetypeValidForZoneTier(tourismCtx, makeTile({ districtId: 10 }), 'bank', 'commercial', 2)).toBe(false);

    const miningCtx = makeCtx(1, [
      { id: 11, specialization: 'mining' } as unknown as WorldContext['districts'][number],
    ]);
    expect(
      isArchetypeValidForZoneTier(
        miningCtx,
        makeTile({ districtId: 11, resourceNode: 'stone' }),
        'mine',
        'industrial',
        1
      )
    ).toBe(true);
    expect(
      isArchetypeValidForZoneTier(
        miningCtx,
        makeTile({ districtId: 11, resourceNode: 'stone' }),
        'farm',
        'industrial',
        1
      )
    ).toBe(false);
    expect(
      isArchetypeValidForZoneTier(miningCtx, makeTile({ districtId: 11 }), 'mine', 'industrial', 1)
    ).toBe(true);

    const forestryCtx = makeCtx(1, [
      { id: 12, specialization: 'forestry' } as unknown as WorldContext['districts'][number],
    ]);
    expect(
      isArchetypeValidForZoneTier(forestryCtx, makeTile({ districtId: 12 }), 'lumber_camp', 'industrial', 1)
    ).toBe(true);
    expect(
      isArchetypeValidForZoneTier(forestryCtx, makeTile({ districtId: 12 }), 'workshop', 'industrial', 1)
    ).toBe(false);
    expect(
      isArchetypeValidForZoneTier(
        forestryCtx,
        makeTile({ districtId: 12, resourceNode: 'coal' }),
        'workshop',
        'industrial',
        1
      )
    ).toBe(true);
  });
});

describe('popGrowth helpers', () => {
  it('isLateKingdoms switches at LATE_KINGDOMS_POP in Age II and always true in Age III+', () => {
    expect(isLateKingdoms({ era: 1, population: 1000 })).toBe(false);
    expect(isLateKingdoms({ era: 2, population: LATE_KINGDOMS_POP - 1 })).toBe(false);
    expect(isLateKingdoms({ era: 2, population: LATE_KINGDOMS_POP })).toBe(true);
    expect(isLateKingdoms({ era: 3, population: 1 })).toBe(true);
  });

  it('plagueHealthPenalty scales down for large housing counts and caps at 40', () => {
    expect(plagueHealthPenalty(0, 20)).toBe(0);
    expect(plagueHealthPenalty(-2, 20)).toBe(0);
    expect(plagueHealthPenalty(3, 20)).toBe(24);
    expect(plagueHealthPenalty(3, 40)).toBe(24);
    expect(plagueHealthPenalty(6, 40)).toBe(40);
    expect(plagueHealthPenalty(24, 600)).toBe(Math.round(24 * 8 * (40 / 600)));
  });

  it('emigrationPoorness ramps linearly below the score floor and ignores invalid inputs', () => {
    expect(emigrationPoorness(undefined)).toBe(0);
    expect(emigrationPoorness(Number.NaN)).toBe(0);
    expect(emigrationPoorness(Number.POSITIVE_INFINITY)).toBe(0);
    expect(emigrationPoorness(EMIGRATION_HOME_SCORE_FLOOR)).toBe(0);
    expect(emigrationPoorness(EMIGRATION_HOME_SCORE_FLOOR + 25)).toBe(0);
    expect(emigrationPoorness(EMIGRATION_HOME_SCORE_FLOOR / 2)).toBeCloseTo(0.5);
    expect(emigrationPoorness(0)).toBe(1);
    expect(emigrationPoorness(-10)).toBe(1);
  });

  it('computeProjectedPopDelta handles crisis, overcrowding, growth, and emigration drift', () => {
    expect(computeProjectedPopDelta(makeCiv({ food: 4, residents: 50 }), 70, 10)).toBe(-1.4);
    expect(computeProjectedPopDelta(makeCiv({ health: 24, residents: 50 }), 70, 10)).toBe(-1.4);
    expect(computeProjectedPopDelta(makeCiv({ residents: 50 }), 70, 10, 8)).toBe(-4.2);
    expect(computeProjectedPopDelta(makeCiv({ residents: 50, housingCap: 40 }), 70, 10)).toBe(-0.6);
    expect(computeProjectedPopDelta(makeCiv({ residents: 50, housingCap: 50 }), 70, 10)).toBe(0);

    const growingCiv = makeCiv({ era: 1, residents: 1000, population: 1000, housingCap: 1020 });
    const baseDelta = computeProjectedPopDelta(growingCiv, 60, 10, 0, undefined, 1.0);
    const expectedBase = Number(
      Math.min(
        20,
        Math.max(
          0.8,
          (2.2 + 20 * 0.2 + 10 * 0.15 + (eraWeight(1) - 1) * 0.65) * ((60 - 22) / 38)
        )
      ).toFixed(1)
    );
    expect(baseDelta).toBe(expectedBase);

    const atFloor = computeProjectedPopDelta(
      growingCiv,
      60,
      10,
      0,
      undefined,
      1.0,
      EMIGRATION_HOME_SCORE_FLOOR
    );
    expect(atFloor).toBe(baseDelta);

    const poorDelta = computeProjectedPopDelta(growingCiv, 60, 10, 0, undefined, 1.0, 0);
    expect(poorDelta).toBe(Number((baseDelta - 1000 * EMIGRATION_MAX_RATE).toFixed(1)));
  });
});

describe('aiGrowthConfig helpers', () => {
  it('aiScaledTarget scales linearly from 1 and clamps at max', () => {
    expect(aiScaledTarget('school', -10)).toBe(1);
    expect(aiScaledTarget('school', 0)).toBe(1);
    expect(aiScaledTarget('school', 250)).toBe(2);
    expect(aiScaledTarget('school', 5000)).toBe(AI_GROWTH_CFG.scale.school.max);
    expect(aiScaledTarget('recyclingCenter', 5999)).toBe(1);
    expect(aiScaledTarget('recyclingCenter', 6000)).toBe(2);
    expect(aiScaledTarget('recyclingCenter', 20000)).toBe(AI_GROWTH_CFG.scale.recyclingCenter.max);
  });

  it('aiTownCharterFee enforces free cap, population gate, charters, capped grand charters, and ceiling', () => {
    expect(aiTownCharterFee(1, 0)).toBe(0);
    expect(aiTownCharterFee(2, 0)).toBe(Number.POSITIVE_INFINITY);
    expect(aiTownCharterFee(2, 900)).toBe(0);
    expect(aiTownCharterFee(5, 3599)).toBe(Number.POSITIVE_INFINITY);
    expect(aiTownCharterFee(5, 3600)).toBe(25000);
    expect(aiTownCharterFee(6, 4500)).toBe(50000);
    expect(aiTownCharterFee(7, 5400)).toBe(100000);
    expect(aiTownCharterFee(8, 6300)).toBe(200000);
    expect(aiTownCharterFee(9, 7200)).toBe(300000);
    expect(aiTownCharterFee(10, 8100)).toBe(300000);
    expect(aiTownCharterFee(12, 20000)).toBe(Number.POSITIVE_INFINITY);
  });

  it('aiComfortableTreasury scales from base gold with non-negative population', () => {
    expect(aiComfortableTreasury(-50)).toBe(AI_GROWTH_CFG.treasuryBaseGold);
    expect(aiComfortableTreasury(0)).toBe(20000);
    expect(aiComfortableTreasury(1000)).toBe(22000);
    expect(aiCharterReserve(5, 3600)).toBe(AI_GROWTH_CFG.charterReserveGold);
    expect(aiCharterReserve(7, 5400)).toBe(aiComfortableTreasury(5400));
  });

  it('aiMaxAgentsPerCiv keeps player cap flat and scales/caps computer cap', () => {
    const era1Base = AI_GROWTH_CFG.agentsBase + eraWeight(1) * AI_GROWTH_CFG.agentsPerEra;
    expect(aiMaxAgentsPerCiv(1, 5000, 10, false)).toBe(era1Base);

    const era2Base = AI_GROWTH_CFG.agentsBase + eraWeight(2) * AI_GROWTH_CFG.agentsPerEra;
    expect(aiMaxAgentsPerCiv(2, 0, 0, true)).toBe(Math.min(AI_GROWTH_CFG.maxAgentsPerCiv, era2Base));
    expect(aiMaxAgentsPerCiv(2, 800, 2, true)).toBe(
      Math.min(AI_GROWTH_CFG.maxAgentsPerCiv, era2Base + 10 + 4)
    );
    expect(aiMaxAgentsPerCiv(3, 100000, 50, true)).toBe(AI_GROWTH_CFG.maxAgentsPerCiv);
  });
});
