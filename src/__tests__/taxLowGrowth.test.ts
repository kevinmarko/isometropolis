// [review-fix] E3: below 9 % the player's auto-builder keeps stone flowing (an extra mine while stone is short) and a
// new home does not use up its plan (budget.ts taxExtraBuildTurn / taxWantsStoneMine, used by civAi.ts). Measured
// cause and sweep: docs/plans/HANDOVER_2026-12-12_CITY_SYSTEMS_WAVE.md, gotcha "Tax curve". Everything here must be
// exactly neutral at 9 % and above, so the default pace and the high-tax side are untouched.
import { describe, expect, it } from 'vitest';
import {
  TAX_HOUSING_CFG,
  lowTaxBuildPoints,
  taxExtraBuildShare,
  taxExtraBuildTurn,
  taxExtraMines,
  taxWantsStoneMine,
} from '../sim/budget.ts';
import { chooseAiBuild, createEmptyCounts } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { normalizeTaxPolicy } from '../sim/macroFinance.ts';

const p = (r: number, c: number, i: number) => ({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i });

describe('low-tax build rules (pure)', () => {
  it('are exactly off at 9 % and above on every slider mix', () => {
    for (let r = 9; r <= 16; r++) {
      for (const sched of [p(r, r, r), p(r, 9, 9), p(9, r, 9), p(9, 9, r)]) {
        expect(lowTaxBuildPoints(sched)).toBe(0);
        expect(taxExtraBuildShare(sched)).toBe(0);
        expect(taxExtraMines(sched)).toBe(0);
        expect(taxWantsStoneMine(sched, 0, 0)).toBe(false);
        for (let k = 0; k < 100; k++) expect(taxExtraBuildTurn(sched, k)).toBe(false);
      }
    }
  });

  it('a cut on shops or factories alone stays inside the dead zone (no extra home builds, no dead-zone mine; its stone rule is in taxSectorGrowth.test.ts)', () => {
    for (const sched of [p(9, 4, 9), p(9, 9, 4)]) {
      expect(lowTaxBuildPoints(sched)).toBe(0);
      expect(taxExtraMines(sched)).toBe(0);
      expect(taxExtraBuildShare(sched)).toBe(0);
    }
  });

  it('grow as the rates fall: homes-only 4 % gets one extra mine, all three at 4 % two and every plan', () => {
    expect(taxExtraMines(p(4, 9, 9))).toBe(1);
    expect(taxExtraMines(p(4, 4, 4))).toBe(2);
    expect(taxExtraBuildShare(p(4, 4, 4))).toBeCloseTo(
      Math.min(1, (5 - TAX_HOUSING_CFG.lowTaxDeadZone) * TAX_HOUSING_CFG.extraBuildPerPoint)
    );
    expect(taxExtraBuildShare(p(4, 9, 9))).toBeGreaterThan(0);
    expect(taxExtraBuildShare(p(4, 9, 9))).toBeLessThan(1);
    let prev = 0;
    for (let r = 9; r >= 4; r--) {
      const s = taxExtraBuildShare(p(r, r, r));
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
    const sched = p(4, 9, 9);
    const share = taxExtraBuildShare(sched);
    let on = 0;
    for (let k = 0; k < 1000; k++) if (taxExtraBuildTurn(sched, k)) on++;
    expect(Math.abs(on / 1000 - share)).toBeLessThan(0.002);
  });

  it('only want a mine while stone is short and the city holds fewer than its low-tax mine count', () => {
    const low = p(4, 4, 4);
    expect(taxWantsStoneMine(low, TAX_HOUSING_CFG.stoneShortAt - 1, 1)).toBe(true);
    expect(taxWantsStoneMine(low, TAX_HOUSING_CFG.stoneShortAt, 1)).toBe(false);
    expect(taxWantsStoneMine(low, 0, 1 + taxExtraMines(low))).toBe(false);
  });
});

describe("the player's wishlist with no stone left", () => {
  const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;

  it('adds a mine before its next home at 4 %, and builds the home as before at 9 %', () => {
    const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
    const civ = w.getChosenCiv();
    const site = w.tiles[10][10];
    const pickAt = (rate: number) => {
      Object.assign(civ, { era: 2, population: 400, housingCap: 400, stone: 5, wood: 500, gold: 500, wonderBuilt: true });
      civ.taxPolicy = normalizeTaxPolicy(p(rate, rate, rate), rate);
      const stat = createEmptyCounts();
      Object.assign(stat, { farms: 10, powerPlants: 1, halls: 2, mines: 1 });
      return chooseAiBuild(w, civ, stat, QUIET_SYS, 10, { computer: false, pending: {}, skip: new Set(), tick: 1, siteFor: () => site });
    };
    expect(pickAt(4)).toBe('mine');
    const at9 = pickAt(9);
    expect(at9).not.toBe('mine');
    expect(['house', 'townhouse', 'apartment']).toContain(at9);
  });
});
