// [review-fix] E2: taxes set how early and how often the auto-builder adds homes (budget.ts taxHousingLookahead /
// taxHousingTurn, used by civAi.ts chooseAiBuild). At 9 % on all three sliders both must be exactly neutral.
import { describe, expect, it } from 'vitest';
import {
  growthTaxOffset,
  taxHousingLookahead,
  taxHousingTurn,
  taxHousingTurnShare,
} from '../sim/budget.ts';

const p = (r: number, c: number, i: number) => ({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i });

describe('tax -> housing build pace', () => {
  it('is exactly neutral at the default schedule', () => {
    expect(growthTaxOffset(p(9, 9, 9))).toBe(0);
    for (const pop of [0, 10, 500, 3850, 20000]) expect(taxHousingLookahead(p(9, 9, 9), pop)).toBe(0);
    expect(taxHousingTurnShare(p(9, 9, 9))).toBe(1);
    for (let k = 0; k < 200; k++) expect(taxHousingTurn(p(9, 9, 9), k)).toBe(true);
  });

  it('never adds look-ahead at or above 9 %, and never a negative one', () => {
    for (let r = 4; r <= 16; r++) expect(taxHousingLookahead(p(r, r, r), 2000)).toBeGreaterThanOrEqual(0);
    for (let r = 9; r <= 16; r++) expect(taxHousingLookahead(p(r, r, r), 2000)).toBe(0);
  });

  it('skips a growing share of housing turns above 9 %, spread evenly and deterministically', () => {
    for (let r = 4; r <= 9; r++) expect(taxHousingTurnShare(p(r, r, r))).toBe(1);
    for (let r = 9; r < 16; r++) {
      expect(taxHousingTurnShare(p(r + 1, r + 1, r + 1))).toBeLessThan(taxHousingTurnShare(p(r, r, r)));
    }
    for (const sched of [p(13, 13, 13), p(16, 16, 16), p(16, 9, 9), p(9, 9, 16)]) {
      const share = taxHousingTurnShare(sched);
      let on = 0;
      for (let k = 0; k < 1000; k++) if (taxHousingTurn(sched, k)) on++;
      expect(Math.abs(on / 1000 - share)).toBeLessThan(0.002);
      // same answer every time (no randomness)
      for (let k = 0; k < 50; k++) expect(taxHousingTurn(sched, k)).toBe(taxHousingTurn(sched, k));
    }
  });
});
