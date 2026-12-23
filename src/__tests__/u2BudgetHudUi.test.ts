// [review-fix] U2: City Hall budget panel (one budget place, month summary, bond preview) and the inspector notes.
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  MEGAPROJECT_BOND_PROJECT_IDS,
  computeCreditRating,
  meetsCreditFloor,
  quoteMegaprojectBond,
} from '../sim/finance.ts';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';
import {
  budgetPanelHtml,
  megaprojectBondsHtml,
  ratingAfterBondTier,
  ratingAfterMegaproject,
  ratingAfterText,
  ratingDrops,
} from '../ui/budgetPanel.ts';
import { airportNote, incidentText, inspectNotes, liveIncidentAt } from '../ui/inspectNotes.ts';
import { stampAirportDemo } from '../sim/aviationDemo.ts';
import { makeFlatAviationWorld } from './helpers/aviationWorld.ts';
import type { CityIncident } from '../types.ts';

function middlingCiv(w: WorldState, gold: number, reserve: number): void {
  const civ = w.getChosenCiv();
  civ.bonds = [];
  civ.isAlive = true;
  civ.population = 300;
  civ.health = 80;
  civ.gold = gold;
  civ.reserveFundGold = reserve;
}

describe('City Budget summary wording', () => {
  it('calls the month figure "Tax income", hides the always-zero ordinances line, and never says "ticks"', () => {
    const w = new WorldState();
    const html = budgetPanelHtml(w);
    expect(html).toContain('City budget (month)');
    expect(html).toContain('Left after these costs');
    expect(html).not.toMatch(/Projected month/);
    expect(html).not.toMatch(/one month is \d+ ticks/);
    const proj = w.budgetProjection()!;
    if (proj.upkeepPerMonth === 0) expect(html).not.toContain('Ordinances');
    expect(html).toContain('Demand');
  });

  it('shows funding savings as a muted warning line, not a plain +N', () => {
    const w = new WorldState();
    w.setServiceFunding('parks', 0);
    w.setServiceFunding('police', 20);
    const proj = w.budgetProjection()!;
    const html = budgetPanelHtml(w);
    if (proj.fundingPerMonth < 0) {
      expect(html).toContain('Savings from underfunding');
      expect(html).toContain('budget-line--warn');
      expect(html).toMatch(/Parks and Police below 100%|Police and Parks below 100%|below 100%/);
    } else {
      // no service buildings yet: nothing to save, and the label must not appear
      expect(html).not.toContain('Savings from underfunding');
    }
  });

  it('keeps the old flat tax / department ids out of the panel and draws Taxes and Service funding as folds', () => {
    const html = budgetPanelHtml(new WorldState());
    expect(html).not.toContain('city-tax-slider');
    expect(html).not.toContain('data-budget-dept');
    expect(html).toContain('data-fold="taxes"');
    expect(html).toContain('data-fold="funding"');
    expect(budgetPanelHtml(new WorldState(), new Set(['taxes']))).toMatch(/data-fold="taxes" open/);
  });
});

describe('bond preview', () => {
  it('each megaproject button shows the rating and debt after, and is disabled up front when the loan would break the floor', () => {
    for (const [gold, reserve] of [
      [3000, 400],
      [6000, 800],
      [20000, 4000],
    ] as const) {
      const w = new WorldState();
      middlingCiv(w, gold, reserve);
      const civ = w.getChosenCiv();
      const sys = getLatestCitySystemsReport(w, civ.id);
      const html = megaprojectBondsHtml(w);
      for (const id of MEGAPROJECT_BOND_PROJECT_IDS) {
        const q = quoteMegaprojectBond(w, civ, id, sys);
        const after = ratingAfterMegaproject(w, civ, sys, id, q);
        expect(html).toContain(`Debt after: ${q.debtAfter} of ${q.debtCap} allowed`);
        expect(html).toContain(ratingAfterText(q.rating, after));
        const m = new RegExp(`<button[^>]*data-megabond="${id}"([^>]*)>`).exec(html);
        expect(m).not.toBeNull();
        const disabled = /\sdisabled/.test(m![1]);
        expect(disabled).toBe(!q.ok || !meetsCreditFloor(after));
      }
    }
  });

  it('the preview agrees with what really happens when the bond is issued', () => {
    const w = new WorldState();
    middlingCiv(w, 1000, 1000);
    const civ = w.getChosenCiv();
    civ.health = 90; // the setup budget.test.ts uses for a city that may borrow
    const sys = getLatestCitySystemsReport(w, civ.id);
    const q = quoteMegaprojectBond(w, civ, 'grand_works', sys);
    expect(q.reason ?? 'ok').toBe('ok');
    const predicted = ratingAfterMegaproject(w, civ, sys, 'grand_works', q);
    expect(civ.bonds ?? []).toHaveLength(0); // the preview did not touch the real civ
    expect(civ.gold).toBe(1000);
    const res = w.issueMegaprojectBond('grand_works');
    expect(res.ok).toBe(true);
    expect(civ.bonds).toHaveLength(1);
    expect(computeCreditRating(civ, sys)).toBe(predicted);
  });

  it('the ordinary-bond preview does not change the real civ and returns null when the sim would refuse', () => {
    const w = new WorldState();
    middlingCiv(w, 2000, 200);
    const civ = w.getChosenCiv();
    const sys = getLatestCitySystemsReport(w, civ.id);
    const r = ratingAfterBondTier(w, civ, sys, 'civic');
    expect(r).not.toBeNull();
    expect(civ.bonds ?? []).toHaveLength(0);
    expect(civ.gold).toBe(2000);
    civ.bonds = [1, 2, 3].map((n) => ({
      id: `b${n}`,
      tier: 'civic' as const,
      label: 'x',
      principal: 10,
      remainingTicks: 10,
      totalTicks: 10,
      paymentPerTick: 1,
      interestRatePct: 5,
    }));
    expect(ratingAfterBondTier(w, civ, sys, 'civic')).toBeNull();
  });

  it('ratingDrops / ratingAfterText read naturally', () => {
    expect(ratingDrops('AAA', 'A')).toBe(true);
    expect(ratingDrops('A', 'A')).toBe(false);
    expect(ratingAfterText('A', 'A')).toBe('Rating after: A');
    expect(ratingAfterText('AAA', 'Junk')).toBe('Rating after: Junk (now AAA)');
  });
});

describe('inspector notes', () => {
  const inc = (over: Partial<CityIncident>): CityIncident => ({
    id: 7,
    kind: 'blackout',
    civId: 0,
    x: 10,
    y: 12,
    w: 2,
    h: 2,
    structure: 'house',
    startedAtTick: 0,
    severity: 1,
    phase: 'active',
    progress: 0,
    covered: true,
    ...over,
  });

  it('describes an incident in plain words with no coordinates', () => {
    expect(incidentText(inc({}))).toBe('⚡ Power cut - a repair crew is on its way');
    expect(incidentText(inc({ phase: 'on_scene' }))).toMatch(/working on it/);
    expect(incidentText(inc({ covered: false }))).toMatch(/no repair depot/);
    expect(incidentText(inc({ kind: 'medical' }))).toMatch(/ambulance is on its way/);
    for (const k of ['blackout', 'flood', 'medical', 'fire', 'crime'] as const) {
      expect(incidentText(inc({ kind: k }))).not.toMatch(/\(\d+, \d+\)/);
    }
  });

  it('finds a live incident by footprint and ignores resolved ones', () => {
    const w = new WorldState();
    w.incidents = [inc({}), inc({ id: 8, x: 30, y: 30, phase: 'resolved' })];
    expect(liveIncidentAt(w, 11, 13)?.id).toBe(7);
    expect(liveIncidentAt(w, 12, 12)).toBeUndefined();
    expect(liveIncidentAt(w, 30, 30)).toBeUndefined();
    const t = w.tiles[12][10];
    expect(inspectNotes(w, t).some((n) => n.kind === 'incident' && n.text.includes('Power cut'))).toBe(true);
  });

  it('says what tier an airport piece belongs to and what to add next', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 2);
    const n = airportNote(w.tiles, w.tiles[40][40]);
    expect(n).not.toBeNull();
    expect(n!.text).toMatch(/^Regional airport - tier 2 of 3\. Next: add /);
    expect(n!.text.length).toBeLessThan(140);
    const w3 = makeFlatAviationWorld(3);
    stampAirportDemo(w3, 40, 40, 3);
    expect(airportNote(w3.tiles, w3.tiles[40][40])!.text).toMatch(/International airport - tier 3 of 3, fully built/);
    expect(airportNote(w3.tiles, w3.tiles[10][10])).toBeNull();
  });
});
