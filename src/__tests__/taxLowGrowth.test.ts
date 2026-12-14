// [review-fix] E3: below 9 % the player's auto-builder keeps stone flowing (an extra mine while stone is short) and a
// new home does not use up its plan (budget.ts taxExtraBuildTurn / taxWantsStoneMine, used by civAi.ts). Measured
// cause and sweep: docs/plans/HANDOVER_2026-12-12_CITY_SYSTEMS_WAVE.md, gotcha "Tax curve". The low-tax extras must be
// exactly off at 9 % and above. [review-fix] T: the stone mine rule itself (a second mine while stone is short) runs at
// every rate.
import { describe, expect, it } from 'vitest';
import {
  TAX_HOUSING_CFG,
  lowTaxBuildPoints,
  playerStoneMineCap,
  taxBusinessOnlyCut,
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
        // [review-fix] T: the stone mine rule itself now runs at every rate, but adds nothing past the base count
        expect(playerStoneMineCap(sched)).toBe(TAX_HOUSING_CFG.baseStoneMines);
        expect(taxWantsStoneMine(sched, 0, TAX_HOUSING_CFG.baseStoneMines)).toBe(false);
        for (let k = 0; k < 100; k++) expect(taxExtraBuildTurn(sched, k)).toBe(false);
      }
    }
  });

  it('a cut on shops or factories alone stays inside the dead zone (no extra home builds, no extra mine)', () => {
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

  // [review-fix] T: at 9 % the wishlist wanted one mine, and whether a duplicate wish placed a second one early decided
  // a 4-year city's size (3379-3709 people with one mine, 4147-4190 with two; HANDOVER "Tax curve")
  it('hold a second mine while stone is short at every rate, never a third above 9 % or for shops/factories cuts', () => {
    for (const sched of [p(9, 9, 9), p(13, 13, 13), p(16, 16, 16), p(9, 4, 9), p(9, 9, 4), p(4, 9, 9)]) {
      expect(playerStoneMineCap(sched)).toBe(2);
      expect(taxWantsStoneMine(sched, TAX_HOUSING_CFG.stoneShortAt - 1, 1)).toBe(true);
      expect(taxWantsStoneMine(sched, TAX_HOUSING_CFG.stoneShortAt, 1)).toBe(false);
      expect(taxWantsStoneMine(sched, 0, 2)).toBe(false);
    }
    expect(playerStoneMineCap(p(4, 4, 4))).toBe(3);
  });

  // [review-fix] T: the budget panel tells the player a shops- or factories-only cut is not a growth lever
  it('flags a shops- or factories-only cut inside the dead zone, nothing else', () => {
    expect(taxBusinessOnlyCut(p(9, 4, 9))).toBe(true);
    expect(taxBusinessOnlyCut(p(9, 9, 4))).toBe(true);
    expect(taxBusinessOnlyCut(p(12, 6, 9))).toBe(true);
    for (const sched of [p(9, 9, 9), p(4, 9, 9), p(4, 4, 4), p(8, 4, 9), p(16, 16, 16), p(9, 12, 12), p(9, 4, 4)]) {
      expect(taxBusinessOnlyCut(sched), JSON.stringify(sched)).toBe(false);
    }
  });
});

describe("the player's wishlist with no stone left", () => {
  const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;

  it('adds a mine before its next home at 4 % and 9 % with one mine; at 9 % with two it builds the home', () => {
    const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
    const civ = w.getChosenCiv();
    const site = w.tiles[10][10];
    const pickAt = (rate: number, mines = 1) => {
      Object.assign(civ, { era: 2, population: 400, housingCap: 400, stone: 5, wood: 500, gold: 500, wonderBuilt: true });
      civ.taxPolicy = normalizeTaxPolicy(p(rate, rate, rate), rate);
      const stat = createEmptyCounts();
      Object.assign(stat, { farms: 10, powerPlants: 1, halls: 2, mines });
      return chooseAiBuild(w, civ, stat, QUIET_SYS, 10, { computer: false, pending: {}, skip: new Set(), tick: 1, siteFor: () => site });
    };
    expect(pickAt(4)).toBe('mine');
    expect(pickAt(9)).toBe('mine'); // [review-fix] T: was a home (one mine wished at 9 %)
    expect(pickAt(4, 2)).toBe('mine'); // all three at 4 %: up to 3 mines
    const at9 = pickAt(9, 2);
    expect(at9).not.toBe('mine');
    expect(['house', 'townhouse', 'apartment']).toContain(at9);
  });
});
