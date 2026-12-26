import { describe, expect, it } from 'vitest';
import {
  EXPRESS_TRANSIT_PCT,
  TAX_DEMAND_MAX_DRAIN,
  TAX_DEMAND_MAX_LIFT,
  TAX_HAPPINESS_MAX_DROP,
  TAX_HAPPINESS_MAX_LIFT,
  applyBudgetToNeeds,
  createDefaultServiceFunding,
  emptyServiceCounts,
  expressExtraVehicles,
  fundingCostPerTick,
  fundingEffect,
  fundingNotes,
  getParkDrynessBucket,
  normalizeServiceFunding,
  parkDrynessBucket,
  serviceFundingDeptMult,
  setKnownServiceCounts,
  taxDemandPull,
  taxHappinessDelta,
  taxRevenueFactor,
  taxRevenueIndex,
  taxGrowthMult,
} from '../sim/budget.ts';
import { getServiceBuildingCounts, sicknessDrainPerTick, stepBudgetTick } from '../sim/budgetSystem.ts';
import { getDepartmentBudgetMult, getStructureDensityTier, getStructureZoneCategory, STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { respondersPerStation, responderEfficiency } from '../sim/emergencyResponse.ts';
import {
  BOND_TIERS,
  MEGAPROJECT_BOND_PROJECTS,
  issueBond,
  computeCreditRating,
  issueMegaprojectBond,
  megaprojectInterestPct,
  megaprojectOriginationFee,
  meetsCreditFloor,
  payoffBond,
  quoteMegaprojectBond,
} from '../sim/finance.ts';
import { computeFlatTaxGoldPerTick, computeSplitTaxGoldPerTick, normalizeTaxPolicy } from '../sim/macroFinance.ts';
import { tileSig } from '../render3d/renderer3d.ts';
import { computeDetailedRciDemand } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import type { Civilization, StructureType } from '../types.ts';

function place(world: WorldState, civId: number, x: number, y: number, st: StructureType): void {
  const def = STRUCTURE_DEFS[st];
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.elevation = 1;
  t.terrain = 'grass';
  t.structure = st;
  t.structureEra = 3;
  t.level = 1;
  t.zone = getStructureZoneCategory(st);
  t.zoneDensity = getStructureDensityTier(st);
  t.maxHp = def.maxHp;
  t.hp = def.maxHp;
  t.buildProgress = 100;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}

/** A civ whose credit score is high (AAA) or middling (BBB) without any city systems pass. */
function setCredit(civ: Civilization, grade: 'good' | 'bbb'): void {
  civ.bonds = [];
  civ.isAlive = true;
  if (grade === 'good') {
    civ.population = 300;
    civ.health = 90;
    civ.gold = 1000;
    civ.reserveFundGold = 1000;
  } else {
    civ.population = 50;
    civ.health = 20;
    civ.gold = 100;
    civ.reserveFundGold = 0;
  }
}

describe('tax curves', () => {
  it('demand: low tax lifts with diminishing returns, high tax drains, all within bounds', () => {
    expect(taxDemandPull(9)).toBe(0);
    for (let r = 0; r <= 20; r++) {
      const v = taxDemandPull(r);
      expect(v).toBeGreaterThanOrEqual(-TAX_DEMAND_MAX_DRAIN);
      expect(v).toBeLessThanOrEqual(TAX_DEMAND_MAX_LIFT);
    }
    for (let r = 4; r < 16; r++) expect(taxDemandPull(r)).toBeGreaterThan(taxDemandPull(r + 1));
    // diminishing returns: the first point of cut buys more demand than the last
    expect(taxDemandPull(8) - taxDemandPull(9)).toBeGreaterThan(taxDemandPull(4) - taxDemandPull(5));
    expect(taxDemandPull(16)).toBeLessThan(-12);
    expect(taxDemandPull(4)).toBeGreaterThan(10);
    expect(Number.isFinite(taxDemandPull(Number.NaN))).toBe(true);
  });

  it('happiness: cheap taxes help a little, dear taxes hurt more, within bounds', () => {
    const p = (r: number) => ({ residentialTaxPct: r, commercialTaxPct: r, industrialTaxPct: r });
    expect(taxHappinessDelta(p(9))).toBe(0);
    expect(taxHappinessDelta(p(4))).toBeGreaterThan(0);
    expect(taxHappinessDelta(p(16))).toBeLessThan(0);
    expect(taxHappinessDelta(p(4))).toBeLessThanOrEqual(TAX_HAPPINESS_MAX_LIFT);
    expect(taxHappinessDelta(p(16))).toBeGreaterThanOrEqual(-TAX_HAPPINESS_MAX_DROP);
    expect(Math.abs(taxHappinessDelta(p(16)))).toBeGreaterThan(Math.abs(taxHappinessDelta(p(4))));
    // residents feel their own rate most
    expect(taxHappinessDelta({ residentialTaxPct: 16, commercialTaxPct: 9, industrialTaxPct: 9 })).toBeLessThan(
      taxHappinessDelta({ residentialTaxPct: 9, commercialTaxPct: 9, industrialTaxPct: 16 })
    );
  });

  // [review-fix] E: revenue rises over the whole slider (no rate is a trap), flatter above 12%.
  it('revenue rises at every rate, flattens above 12%, and is untouched at 12% or less', () => {
    for (let r = 4; r <= 12; r++) expect(taxRevenueFactor(r)).toBe(1);
    for (let r = 4; r < 16; r++) expect(taxRevenueIndex(r + 1)).toBeGreaterThan(taxRevenueIndex(r));
    // each point above 12% earns less than a full point, and less than the point before it
    for (let r = 12; r < 15; r++) {
      const step = taxRevenueIndex(r + 1) - taxRevenueIndex(r);
      expect(step).toBeLessThan(1);
      expect(step).toBeGreaterThan(taxRevenueIndex(r + 2) - taxRevenueIndex(r + 1));
    }
    expect(taxRevenueIndex(16) / taxRevenueIndex(13)).toBeGreaterThan(1.12);
    expect(taxRevenueFactor(16)).toBeLessThan(1);
  });

  // [review-fix] E2: move-in speed is exactly 1 at 9 % (default pace unchanged) and falls gently with the rate, on every
  // slider. The main growth lever is the housing build pace (taxHousing.test.ts).
  it('growth: move-in speed is exactly 1 at 9 % and falls with taxes on every slider', () => {
    const p = (r: number, c: number, i: number) => ({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i });
    expect(taxGrowthMult(p(9, 9, 9))).toBe(1);
    for (let r = 4; r < 16; r++) {
      expect(taxGrowthMult(p(r + 1, r + 1, r + 1))).toBeLessThan(taxGrowthMult(p(r, r, r)));
      expect(taxGrowthMult(p(r + 1, 9, 9))).toBeLessThan(taxGrowthMult(p(r, 9, 9)));
      expect(taxGrowthMult(p(9, r + 1, 9))).toBeLessThan(taxGrowthMult(p(9, r, 9)));
      expect(taxGrowthMult(p(9, 9, r + 1))).toBeLessThan(taxGrowthMult(p(9, 9, r)));
    }
    expect(taxGrowthMult(p(16, 16, 16))).toBeGreaterThan(0.8);
    expect(taxGrowthMult(p(4, 4, 4))).toBeLessThan(1.15);
    // residents feel their own tax most
    expect(taxGrowthMult(p(16, 9, 9))).toBeLessThan(taxGrowthMult(p(9, 16, 9)));
  });

  it('split tax income follows the curve (linear up to 12%, still rising but flatter to 16%)', () => {
    const civ = { taxRate: 9, taxPolicy: normalizeTaxPolicy({ residentialTaxPct: 10, commercialTaxPct: 10, industrialTaxPct: 10 }, 9) } as Civilization;
    const inputs = { population: 2000, comJobs: 400, indJobs: 300, goodsProduced: 200, avgLandValue: 40, retailMult: 1 };
    const at = (r: number) => {
      civ.taxPolicy = normalizeTaxPolicy({ residentialTaxPct: r, commercialTaxPct: r, industrialTaxPct: r, landValueTaxPct: 0 }, 9);
      return computeSplitTaxGoldPerTick(civ, inputs).totalTaxGold;
    };
    const t8 = at(8);
    const t10 = at(10);
    expect(t10 / t8).toBeCloseTo(10 / 8, 1); // linear below the knee
    // [review-fix] E: income keeps rising to 16%, a little flatter above 12%
    expect(at(16)).toBeGreaterThan(at(13));
    expect(at(13)).toBeGreaterThan(at(12));
    expect(at(16) / at(12)).toBeLessThan(16 / 12);
  });

  it('old flat-rate saves migrate: all three sector rates start at the old rate', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.taxRate = 12;
    civ.taxPolicy = undefined;
    const p = w.setTaxPolicy({ residentialTaxPct: 10 });
    expect(p.residentialTaxPct).toBe(10);
    expect(p.commercialTaxPct).toBe(12);
    expect(p.industrialTaxPct).toBe(12);
    // and the rates stay in bounds
    const q = w.setTaxPolicy({ commercialTaxPct: 99, industrialTaxPct: -5 });
    expect(q.commercialTaxPct).toBe(16);
    expect(q.industrialTaxPct).toBe(4);
  });

  it('sector tax rates move that zone demand in the city, within 5..98', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const sys = evaluateCitySystems(w).get(civ.id)!;
    const demand = (r: number, c: number, i: number) => {
      civ.taxPolicy = normalizeTaxPolicy({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i, landValueTaxPct: 0 }, 9);
      return computeDetailedRciDemand(w, civ, sys);
    };
    const mid = demand(9, 9, 9);
    const cheapHomes = demand(4, 9, 9);
    const dearHomes = demand(16, 9, 9);
    expect(cheapHomes.residential).toBeGreaterThan(dearHomes.residential);
    expect(cheapHomes.residential).toBeGreaterThanOrEqual(mid.residential);
    expect(dearHomes.commercial).toBe(mid.commercial); // the other sectors do not move
    const dearShops = demand(9, 16, 9);
    expect(dearShops.commercial).toBeLessThanOrEqual(mid.commercial);
    for (const d of [mid, cheapHomes, dearHomes, dearShops]) {
      for (const v of [d.residential, d.commercial, d.industrial]) {
        expect(v).toBeGreaterThanOrEqual(5);
        expect(v).toBeLessThanOrEqual(98);
      }
    }
  });

  it('tax changes move zone demand and the Homes & rent need, within bounds', () => {
    const needs = () => [
      { id: 'homes', score: 60, detail: '' },
      { id: 'safety', score: 60, detail: '' },
    ];
    const low = needs();
    const high = needs();
    applyBudgetToNeeds({ taxPolicy: normalizeTaxPolicy({ residentialTaxPct: 4, commercialTaxPct: 4, industrialTaxPct: 4 }, 9) }, low);
    applyBudgetToNeeds({ taxPolicy: normalizeTaxPolicy({ residentialTaxPct: 16, commercialTaxPct: 16, industrialTaxPct: 16 }, 9) }, high);
    expect(low[0].score).toBeGreaterThan(60);
    expect(high[0].score).toBeLessThan(60);
    expect(low[0].score).toBeLessThanOrEqual(60 + TAX_HAPPINESS_MAX_LIFT);
    expect(high[0].score).toBeGreaterThanOrEqual(60 - TAX_HAPPINESS_MAX_DROP);
    expect(low[1].score).toBe(60); // taxes alone do not touch safety
    expect(high[0].detail).toMatch(/High taxes/);
    // clamped to 0..100
    const edge = [{ id: 'homes', score: 3, detail: '' }];
    applyBudgetToNeeds({ taxPolicy: normalizeTaxPolicy({ residentialTaxPct: 16, commercialTaxPct: 16, industrialTaxPct: 16 }, 9) }, edge);
    expect(edge[0].score).toBe(0);
    // no policy and no sliders: nothing changes
    const none = needs();
    applyBudgetToNeeds({}, none);
    expect(none.map((n) => n.score)).toEqual([60, 60]);
  });
});

describe('service funding', () => {
  it('effect is 0.4 at 0%, 0.7 at 50%, 1 at 100%, 1.3 at 150%, and the department multiplier follows it', () => {
    expect(fundingEffect(0)).toBeCloseTo(0.4);
    expect(fundingEffect(50)).toBeCloseTo(0.7);
    expect(fundingEffect(100)).toBeCloseTo(1);
    expect(fundingEffect(150)).toBeCloseTo(1.3);
    expect(fundingEffect(999)).toBeCloseTo(1.3);
    const civ = { budget: undefined, serviceFunding: undefined } as unknown as Civilization;
    expect(serviceFundingDeptMult(civ, 'firePolice')).toBe(1);
    expect(getDepartmentBudgetMult(civ, 'firePolice')).toBe(1);
    civ.serviceFunding = { ...createDefaultServiceFunding(), fire: 20, police: 20 };
    expect(getDepartmentBudgetMult(civ, 'firePolice')).toBeCloseTo(0.52);
    expect(getDepartmentBudgetMult(civ, 'educationHealth')).toBe(1);
    civ.serviceFunding = { ...createDefaultServiceFunding(), education: 150, health: 150 };
    expect(getDepartmentBudgetMult(civ, 'educationHealth')).toBeCloseTo(1.3);
  });

  it('costs gold per tick in proportion to the service buildings, and saves gold below 100%', () => {
    const counts = { ...emptyServiceCounts(), police: 2, parks: 10 };
    expect(fundingCostPerTick(undefined, counts)).toBe(0);
    expect(fundingCostPerTick(createDefaultServiceFunding(), counts)).toBe(0);
    const more = fundingCostPerTick({ ...createDefaultServiceFunding(), police: 150 }, counts);
    const less = fundingCostPerTick({ ...createDefaultServiceFunding(), police: 50 }, counts);
    expect(more).toBeGreaterThan(0);
    expect(less).toBeLessThan(0);
    expect(fundingCostPerTick({ ...createDefaultServiceFunding(), police: 150 }, { ...counts, police: 4 })).toBeCloseTo(more * 2);
  });

  it('normalises saved values and clamps to 0..150', () => {
    expect(normalizeServiceFunding(undefined)).toBeUndefined();
    expect(normalizeServiceFunding('junk')).toBeUndefined();
    const f = normalizeServiceFunding({ parks: 400, police: -3, fire: Number.NaN, health: 42.6 });
    expect(f).toEqual({ education: 100, transit: 100, police: 0, fire: 100, health: 43, parks: 150 });
  });

  it('funding below 50% has visible effects: dry parks (look + redraw), plain-language notes, slower responders', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    place(w, civ.id, 40, 40, 'park');
    place(w, civ.id, 41, 40, 'police_station');
    const dirty: string[] = [];
    const origMark = w.markTileDirty.bind(w);
    w.markTileDirty = (x: number, y: number) => {
      dirty.push(`${x},${y}`);
      origMark(x, y);
    };
    const sigBefore = tileSig(w.tiles[40][40]);
    civ.serviceFunding = { ...createDefaultServiceFunding(), parks: 40, police: 30 };
    stepBudgetTick(w);
    expect(parkDrynessBucket(40)).toBeGreaterThan(0);
    expect(parkDrynessBucket(50)).toBe(0);
    expect(getParkDrynessBucket(civ.id)).toBeGreaterThan(0);
    expect(dirty).toContain('40,40'); // the park is repainted
    expect(tileSig(w.tiles[40][40])).not.toBe(sigBefore); // and its chunk signature changes, so it redraws
    const notes = fundingNotes(civ, getServiceBuildingCounts(w, civ.id));
    expect(notes.some((n) => /Parks are dry and weedy because funding is 40%/.test(n))).toBe(true);
    expect(notes.some((n) => /Police answer crimes slowly/.test(n))).toBe(true);
    expect(responderEfficiency(civ, 'police_car')).toBeLessThan(0.7);
    expect(respondersPerStation(civ, 'police_car')).toBe(1);
    // back to 100%: the parks green again
    civ.serviceFunding.parks = 100;
    stepBudgetTick(w);
    expect(getParkDrynessBucket(civ.id)).toBe(0);
  });

  // Since Economy Phase 2, alive rivals also pay services with their running costs (sim/runningCosts.ts), so
  // stepBudgetTick charges 0 directly (avoiding double-billing) and never pays out for funding below 100%.
  it('delegates rival service charges to runningCosts (never double-charges or pays out below 100%)', () => {
    const w = new WorldState();
    const civ = w.civs.find((c) => c.id !== w.chosenCivId)!;
    place(w, civ.id, 40, 40, 'hospital');
    w.infiniteMana = false;
    civ.gold = 500;
    stepBudgetTick(w);
    expect(civ.gold).toBe(500);
    civ.serviceFunding = { ...createDefaultServiceFunding(), health: 150 };
    stepBudgetTick(w);
    expect(civ.gold).toBe(500);
    civ.serviceFunding = { ...createDefaultServiceFunding(), health: 0 };
    stepBudgetTick(w);
    expect(civ.gold).toBe(500);
  });

  it('transit at 120% or more runs one express vehicle per bus and tram line', () => {
    const civ = { serviceFunding: { ...createDefaultServiceFunding(), transit: EXPRESS_TRANSIT_PCT } };
    expect(expressExtraVehicles(civ, 'bus')).toBe(1);
    expect(expressExtraVehicles(civ, 'tram')).toBe(1);
    expect(expressExtraVehicles(civ, 'rail')).toBe(0);
    expect(expressExtraVehicles({ serviceFunding: createDefaultServiceFunding() }, 'bus')).toBe(0);
    expect(expressExtraVehicles({}, 'bus')).toBe(0);
  });
});

describe('megaproject bonds', () => {
  it('keeps the old bond tiers exactly as they were', () => {
    expect(BOND_TIERS.civic).toEqual({ tier: 'civic', label: 'Civic Treasury Bond', principal: 300, totalTicks: 40, interestRatePct: 6, paymentPerTick: 8 });
    expect(BOND_TIERS.infrastructure.principal).toBe(800);
    expect(BOND_TIERS.megaproject.principal).toBe(2000);
    expect(BOND_TIERS.megaproject.totalTicks).toBe(90);
  });

  it('cannot be issued below the credit floor (BBB), while an ordinary bond still can', () => {
    expect(meetsCreditFloor('A')).toBe(true);
    expect(meetsCreditFloor('AAA')).toBe(true);
    expect(meetsCreditFloor('BBB')).toBe(false);
    expect(meetsCreditFloor('Junk')).toBe(false);
    const w = new WorldState();
    const civ = w.getChosenCiv();
    setCredit(civ, 'bbb');
    const q = quoteMegaprojectBond(w, civ, 'stadium');
    expect(q.rating).toBe('BBB');
    expect(q.ok).toBe(false);
    expect(q.reason).toMatch(/credit rating BBB is below the A/i);
    const goldBefore = civ.gold;
    const res = issueMegaprojectBond(w, 'stadium');
    expect(res.ok).toBe(false);
    expect(civ.gold).toBe(goldBefore);
    expect(civ.bonds ?? []).toHaveLength(0);
    // the ordinary civic bond keeps its old rule (only Junk is refused)
    expect(issueBond(w, 'civic').ok).toBe(true);
  });

  it('is issued above the floor, is large and long, and remembers its project', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    setCredit(civ, 'good');
    const before = civ.gold;
    const res = issueMegaprojectBond(w, 'theme_park');
    expect(res.ok).toBe(true);
    // [review-fix] the city receives the principal less the origination fee
    expect(civ.gold).toBe(before + MEGAPROJECT_BOND_PROJECTS.theme_park.principal - megaprojectOriginationFee(MEGAPROJECT_BOND_PROJECTS.theme_park.principal));
    expect(res.bond?.tier).toBe('grand_megaproject');
    expect(res.bond?.project).toBe('theme_park');
    expect(res.bond!.principal).toBeGreaterThan(BOND_TIERS.megaproject.principal);
    expect(res.bond!.totalTicks).toBeGreaterThan(BOND_TIERS.megaproject.totalTicks);
  });

  it('respects the debt cap', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    setCredit(civ, 'good');
    civ.bonds = [
      { id: 'old', tier: 'civic', label: 'Civic Treasury Bond', principal: 300, remainingTicks: 40, totalTicks: 40, paymentPerTick: 30, interestRatePct: 6 },
    ];
    const q = quoteMegaprojectBond(w, civ, 'airport');
    expect(q.debtAfter).toBeGreaterThan(q.debtCap);
    expect(q.ok).toBe(false);
    expect(q.reason).toMatch(/debt limit/);
  });
});

describe('budget save / load', () => {
  it('round-trips funding sliders, the split tax schedule and a megaproject bond (compact save)', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.serviceFunding = { education: 0, transit: 150, police: 35, fire: 100, health: 120, parks: 40 };
    civ.taxPolicy = normalizeTaxPolicy({ residentialTaxPct: 5, commercialTaxPct: 13, industrialTaxPct: 16, landValueTaxPct: 0 }, 9);
    setCredit(civ, 'good');
    expect(issueMegaprojectBond(w, 'stadium').ok).toBe(true);
    const loaded = WorldState.deserialize(w.serialize());
    const lc = loaded.getChosenCiv();
    expect(lc.serviceFunding).toEqual(civ.serviceFunding);
    expect(lc.taxPolicy).toEqual(civ.taxPolicy);
    const b = (lc.bonds ?? []).find((x) => x.tier === 'grand_megaproject');
    expect(b?.project).toBe('stadium');
    expect(b?.principal).toBe(MEGAPROJECT_BOND_PROJECTS.stadium.principal);
  });

  it('round-trips through a snapshot as plain JSON, as a copy', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.serviceFunding = { ...createDefaultServiceFunding(), parks: 10 };
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const w2 = new WorldState();
    w2.restoreFromSnapshot(snap, true);
    expect(w2.getChosenCiv().serviceFunding).toEqual(civ.serviceFunding);
    const direct = w.toSnapshot();
    const dc = direct.civs.find((c) => c.id === civ.id)!;
    expect(dc.serviceFunding).not.toBe(civ.serviceFunding);
  });

  it('loads an old save without funding sliders (all services at 100%)', () => {
    const w = new WorldState();
    const json = JSON.parse(w.serialize());
    for (const c of json.civs ?? []) delete c.serviceFunding;
    const loaded = WorldState.deserialize(JSON.stringify(json));
    const lc = loaded.getChosenCiv();
    expect(lc.serviceFunding).toBeUndefined();
    expect(getDepartmentBudgetMult(lc, 'firePolice')).toBe(getDepartmentBudgetMult({ budget: lc.budget }, 'firePolice'));
  });
});

// [review-fix] Phase 2 economy review (S1): one tax rule, separate sliders, coverage-scaled needs, credit by means.
describe('economy review fixes', () => {
  const inputs = { population: 3000, comJobs: 300, indJobs: 200, goodsProduced: 100, avgLandValue: 40, retailMult: 1 };
  const split = (r: number, c = r, i = r) =>
    computeSplitTaxGoldPerTick({ taxRate: 9, taxPolicy: normalizeTaxPolicy({ residentialTaxPct: r, commercialTaxPct: c, industrialTaxPct: i, landValueTaxPct: 0 }, 9) } as Civilization, inputs);

  it('a flat rate earns exactly what the same rate on all three sliders earns, collection curve included', () => {
    for (const r of [4, 9, 12, 13, 14, 15, 16]) {
      expect(computeFlatTaxGoldPerTick(inputs.population, r, inputs.retailMult)).toBeCloseTo(split(r).totalTaxGold, 1);
    }
    // [review-fix] E: no Laffer drop inside the slider any more: 16% earns more than 13%
    expect(computeFlatTaxGoldPerTick(3000, 16, 1)).toBeGreaterThan(computeFlatTaxGoldPerTick(3000, 13, 1));
  });

  it('the shop and factory sliders each move their own income visibly', () => {
    const base = split(9);
    expect(split(9, 13, 9).comTaxGold - base.comTaxGold).toBeGreaterThan(base.totalTaxGold * 0.04);
    expect(split(9, 9, 13).indTaxGold - base.indTaxGold).toBeGreaterThan(base.totalTaxGold * 0.03);
    // [review-fix] E: each sector's income keeps rising to the top of its slider (it used to fall above 13%)
    expect(split(9, 16, 9).comTaxGold).toBeGreaterThan(split(9, 13, 9).comTaxGold);
    expect(split(9, 9, 16).indTaxGold).toBeGreaterThan(split(9, 9, 13).indTaxGold);
    expect(split(16, 9, 9).resTaxGold).toBeGreaterThan(split(13, 9, 9).resTaxGold);
  });

  it('flat-rate civs feel taxes too; police, fire, education and health are separate dials', () => {
    const needs = () => [
      { id: 'homes', score: 60, detail: '' },
      { id: 'jobs', score: 60, detail: '' },
    ];
    const hi = needs();
    applyBudgetToNeeds({ taxRate: 16 }, hi);
    expect(hi[0].score).toBeLessThan(60);
    expect(hi[1].score).toBeLessThan(60);
    const civ = { budget: undefined, serviceFunding: { ...createDefaultServiceFunding(), police: 0 } } as unknown as Civilization;
    expect(getDepartmentBudgetMult(civ, 'firePolice', 'fire')).toBe(1);
    expect(getDepartmentBudgetMult(civ, 'firePolice', 'police')).toBeCloseTo(0.4);
    civ.serviceFunding = { ...createDefaultServiceFunding(), health: 0 };
    expect(getDepartmentBudgetMult(civ, 'educationHealth', 'education')).toBe(1);
    expect(getDepartmentBudgetMult(civ, 'educationHealth', 'health')).toBeCloseTo(0.4);
    civ.serviceFunding = { ...createDefaultServiceFunding(), transit: 0 };
    expect(getDepartmentBudgetMult(civ, 'roadsTransit')).toBe(1); // no hidden road-capacity effect
  });

  it('funding moves a need only for services the city has', () => {
    const mk = () => [
      { id: 'safety', score: 60, detail: '' },
      { id: 'green', score: 60, detail: '' },
      { id: 'commute', score: 60, detail: '' },
    ];
    const civ = { serviceFunding: { ...createDefaultServiceFunding(), police: 150, fire: 150, parks: 150, transit: 0 } };
    const none = mk();
    applyBudgetToNeeds(civ, none, emptyServiceCounts());
    expect(none.map((n) => n.score)).toEqual([60, 60, 60]);
    const some = mk();
    setKnownServiceCounts(civ, { ...emptyServiceCounts(), police: 2, fire: 2, parks: 6, transit: 2 });
    applyBudgetToNeeds(civ, some);
    expect(some[0].score).toBeGreaterThan(60);
    expect(some[1].score).toBeGreaterThan(60);
    expect(some[2].score).toBeLessThan(60);
  });

  it('underfunded health holds civic health down instead of washing out', () => {
    expect(sicknessDrainPerTick(100)).toBe(0);
    expect(sicknessDrainPerTick(50)).toBe(0);
    expect(sicknessDrainPerTick(0)).toBeGreaterThan(sicknessDrainPerTick(25));
  });

  it('credit follows the means: a rich city keeps A or better after two megaprojects, a poor one falls below A after one', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.bonds = [];
    civ.isAlive = true;
    civ.health = 100;
    civ.gold = 90000;
    civ.reserveFundGold = 0;
    const rich = { taxGoldPerTick: 100 } as never;
    expect(computeCreditRating(civ, rich)).toBe('AAA');
    expect(issueMegaprojectBond(w, 'grand_works', rich).ok).toBe(true);
    expect(issueMegaprojectBond(w, 'stadium', rich).ok).toBe(true);
    expect(['AAA', 'AA', 'A']).toContain(computeCreditRating(civ, rich));

    const w2 = new WorldState();
    const poor = w2.getChosenCiv();
    poor.bonds = [];
    poor.isAlive = true;
    poor.health = 95;
    poor.gold = 4000;
    poor.reserveFundGold = 0;
    const small = { taxGoldPerTick: 20 } as never;
    expect(issueMegaprojectBond(w2, 'grand_works', small).ok).toBe(true);
    expect(['BBB', 'Junk']).toContain(computeCreditRating(poor, small));
  });

  it('megaproject interest grows with the term and worse credit, and issue-then-repay costs the fee', () => {
    expect(megaprojectInterestPct(undefined, 'AAA', 240)).toBeGreaterThan(megaprojectInterestPct(undefined, 'AAA', 150));
    expect(megaprojectInterestPct(undefined, 'A', 150)).toBeGreaterThan(megaprojectInterestPct(undefined, 'AAA', 150));
    const w = new WorldState();
    const civ = w.getChosenCiv();
    setCredit(civ, 'good');
    const g0 = civ.gold;
    const r = issueMegaprojectBond(w, 'grand_works');
    expect(r.ok).toBe(true);
    expect(payoffBond(w, r.bond!.id).ok).toBe(true);
    expect(g0 - civ.gold).toBe(megaprojectOriginationFee(2500));
  });
});
