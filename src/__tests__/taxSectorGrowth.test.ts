// [review-fix] E4: a tax cut on shops or factories alone. Measured cause and numbers: budget.ts TAX_HOUSING_CFG doc and
// docs/plans/HANDOVER_2026-12-12_CITY_SYSTEMS_WAVE.md ("Tax curve" gotcha, sector-only cuts). Everything here must be
// exactly neutral at 9 % and above on the cut sector's own slider.
import { describe, expect, it } from 'vitest';
import {
  TAX_HOUSING_CFG,
  TAX_SECTOR_KINDS,
  taxExtraMines,
  taxSectorExtraCopies,
  taxStoneMines,
  taxWantsStoneMine,
} from '../sim/budget.ts';
import { chooseAiBuild, createEmptyCounts } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { normalizeTaxPolicy } from '../sim/macroFinance.ts';
import type { StructureType } from '../types.ts';

const p = (r: number, c: number, i: number) => ({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i });

describe('sector tax cut rules (pure)', () => {
  it('every wishlist kind is really in the sector it is listed under', () => {
    for (const k of TAX_SECTOR_KINDS.commercial) expect(getStructureZoneCategory(k)).toBe('commercial');
    for (const k of TAX_SECTOR_KINDS.industrial) expect(getStructureZoneCategory(k)).toBe('industrial');
  });

  it('give no extra copies at 9 % and above, on any slider mix', () => {
    for (let r = 9; r <= 16; r++) {
      for (const sched of [p(r, r, r), p(4, r, r), p(r, 9, r), p(r, r, 9)]) {
        expect(taxSectorExtraCopies(sched, 'commercial')).toBe(0);
        expect(taxSectorExtraCopies(sched, 'industrial')).toBe(0);
      }
    }
  });

  it('count each sector by its own rate: 4 % gives 2, 6 % gives 1, 7 % and 8 % none, and the other sector is untouched', () => {
    expect(taxSectorExtraCopies(p(9, 4, 9), 'commercial')).toBe(2);
    expect(taxSectorExtraCopies(p(9, 4, 9), 'industrial')).toBe(0);
    expect(taxSectorExtraCopies(p(9, 9, 4), 'industrial')).toBe(2);
    expect(taxSectorExtraCopies(p(9, 9, 4), 'commercial')).toBe(0);
    expect(taxSectorExtraCopies(p(9, 6, 9), 'commercial')).toBe(1);
    expect(taxSectorExtraCopies(p(9, 7, 9), 'commercial')).toBe(0);
    expect(taxSectorExtraCopies(p(9, 8, 9), 'commercial')).toBe(0);
    // the home slider does not matter
    expect(taxSectorExtraCopies(p(16, 4, 9), 'commercial')).toBe(2);
    let prev = 0;
    for (let c = 9; c >= 4; c--) {
      const n = taxSectorExtraCopies(p(9, c, 9), 'commercial');
      expect(n).toBeGreaterThanOrEqual(prev);
      prev = n;
    }
  });

  it('ask for a second mine on a shops-only or factories-only cut (no dead zone), but not on a one-point nudge', () => {
    for (const sched of [p(9, 4, 9), p(9, 9, 4), p(9, 5, 9), p(9, 9, 5)]) {
      expect(taxExtraMines(sched)).toBe(0); // the dead-zone rule is untouched
      expect(taxStoneMines(sched)).toBe(1);
      expect(taxWantsStoneMine(sched, TAX_HOUSING_CFG.stoneShortAt - 1, 1)).toBe(true);
      expect(taxWantsStoneMine(sched, TAX_HOUSING_CFG.stoneShortAt, 1)).toBe(false);
      expect(taxWantsStoneMine(sched, 0, 2)).toBe(false);
    }
    expect(taxStoneMines(p(9, 8, 9))).toBe(0);
    expect(taxStoneMines(p(8, 9, 9))).toBe(0);
  });

  it('leave the homes-only and all-sector counts as they were, and are off at 9 % and above', () => {
    expect(taxStoneMines(p(4, 9, 9))).toBe(taxExtraMines(p(4, 9, 9)));
    expect(taxStoneMines(p(4, 4, 4))).toBe(taxExtraMines(p(4, 4, 4)));
    for (let r = 9; r <= 16; r++) {
      for (const sched of [p(r, r, r), p(r, 9, 9), p(9, r, 9), p(9, 9, r)]) expect(taxStoneMines(sched)).toBe(0);
    }
  });
});

describe("the player's wishlist after a cut on one sector", () => {
  const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;
  // Everything but the shop and factory kinds is skipped, and one of each of those is already built, so only the
  // sector extras (budget.ts taxSectorExtraCopies) can be picked.
  const onlySectors = new Set<StructureType>(
    (Object.keys(STRUCTURE_DEFS) as StructureType[]).filter(
      (k) => !TAX_SECTOR_KINDS.commercial.includes(k) && !TAX_SECTOR_KINDS.industrial.includes(k)
    )
  );
  const pickAt = (sched: ReturnType<typeof p>, stone = 500, built: Partial<Record<keyof ReturnType<typeof createEmptyCounts>, number>> = {}) => {
    const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
    const civ = w.getChosenCiv();
    const site = w.tiles[10][10];
    Object.assign(civ, { era: 2, population: 400, housingCap: 4000, stone, wood: 500, gold: 500, wonderBuilt: true });
    civ.taxPolicy = normalizeTaxPolicy(sched, 9);
    const stat = createEmptyCounts();
    Object.assign(stat, {
      farms: 10, powerPlants: 1, halls: 2, mines: 1,
      markets: 1, taverns: 1, banks: 1, emporiums: 1, workshops: 1, forges: 1, factories: 1, mills: 1,
      ...built,
    });
    return chooseAiBuild(w, civ, stat, QUIET_SYS, 10, {
      computer: false, pending: {}, skip: new Set(onlySectors), tick: 1, siteFor: () => site,
    });
  };

  it('builds nothing extra at 9 %', () => {
    expect(pickAt(p(9, 9, 9))).toBeNull();
    expect(pickAt(p(16, 16, 16))).toBeNull();
  });

  it('adds a shop kind for a commercial cut and a factory kind for an industrial cut', () => {
    const c = pickAt(p(9, 4, 9));
    expect(TAX_SECTOR_KINDS.commercial).toContain(c);
    const i = pickAt(p(9, 9, 4));
    expect(TAX_SECTOR_KINDS.industrial).toContain(i);
  });

  it('stops at 1 + extra copies of every kind, and prefers the kind it has the fewest of', () => {
    // a 6 % cut allows one extra copy of each kind: all four shop kinds already at 2 -> nothing left to add
    const full = { markets: 2, taverns: 2, banks: 2, emporiums: 2 };
    expect(pickAt(p(9, 6, 9), 500, full)).toBeNull();
    expect(pickAt(p(9, 6, 9), 500, { ...full, banks: 1 })).toBe('bank');
  });

  it('waits while stone is short (homes and the mine come first)', () => {
    expect(pickAt(p(9, 4, 9), TAX_HOUSING_CFG.stoneShortAt - 1)).toBeNull();
  });
});
