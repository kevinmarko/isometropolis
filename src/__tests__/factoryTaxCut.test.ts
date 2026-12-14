// Cutting only the factory tax must not shrink the city. It did (tools/taxSweep.ts, 8 seeds, 4 years: -6 %): the
// split schedule charged the Ecologists -5 approval at 4 % industry tax, which left a clean, green city at 82, just
// under the 83 that gives +6 attractiveness. Attractiveness then fell under the 58 step where empty homes fill slower,
// and the auto-builder only adds homes once the city is full.
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCivilizationFactions, getFactionYieldModifiers } from '../sim/factions.ts';
import { getTaxFactionDeltas, normalizeTaxPolicy, syncEffectiveTaxRate } from '../sim/macroFinance.ts';

const schedule = (industrialTaxPct: number) => ({
  residentialTaxPct: 9,
  commercialTaxPct: 9,
  industrialTaxPct,
  landValueTaxPct: 0,
});

describe('a factory tax cut and the Ecologists', () => {
  it('costs them nothing at any rate below 9 %, while heavy industry tax still pleases them', () => {
    for (let rate = 4; rate <= 9; rate++) expect(getTaxFactionDeltas(schedule(rate)).ecologists).toBe(0);
    expect(getTaxFactionDeltas(schedule(14)).ecologists).toBeGreaterThan(0);
  });

  it('leaves the city exactly as attractive to move to as at 9 %', () => {
    const appeal = (industrialTaxPct: number): { approval: number; appealDelta: number } => {
      const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
      const civ = w.getChosenCiv();
      civ.taxPolicy = normalizeTaxPolicy(schedule(industrialTaxPct), 9);
      syncEffectiveTaxRate(civ);
      for (let i = 0; i < 12; i++) civ.factions = evaluateCivilizationFactions(w, civ);
      return { approval: civ.factions!.ecologists.approval, appealDelta: getFactionYieldModifiers(civ).appealDelta };
    };
    const normal = appeal(9);
    const cut = appeal(4);
    expect(cut.approval).toBe(normal.approval);
    expect(cut.appealDelta).toBe(normal.appealDelta);
  });
});
