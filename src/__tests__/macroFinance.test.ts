import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { CivicDilemma, CivicDilemmaChoice, WorldContext } from '../types.ts';
import { getCachedCitySystems } from '../sim/citySystems.ts';
import { applyCouncilCrisisResolution, evaluateCivilizationFactions } from '../sim/factions.ts';
import {
  MACRO_CYCLE_DEFS,
  MACRO_CYCLE_ORDER,
  buildMacroCycleState,
  cloneMacroCycle,
  computeSplitTaxGoldPerTick,
  createDefaultTaxPolicy,
  createInitialMacroCycle,
  RESERVE_FUND_MAX_INTEREST_PER_TICK,
  RESERVE_FUND_WITHDRAWAL_FEE_PCT,
  applyFlatTaxRate,
  computeReserveWithdrawalFee,
  depositReserveFund,
  getReserveWithdrawStepAmount,
  getTaxFactionDeltas,
  normalizeTaxPolicy,
  stepMacroEconomyTick,
  stepReserveFundTick,
  syncEffectiveTaxRate,
  withdrawReserveFund,
} from '../sim/macroFinance.ts';
import {
  canRefinanceBond,
  computeCreditRating,
  getEffectiveBondInterestPct,
  issueBond,
  refinanceBond,
  tickBondsForCiv,
} from '../sim/finance.ts';

function makeWorldCtx(seed?: number): { world: WorldState; ctx: WorldContext } {
  const world = new WorldState(undefined, seed);
  return { world, ctx: world as unknown as WorldContext };
}

describe('Wave 3 Municipal Finance 2.0 & Macro Economy', () => {
  it('preserves baseline tax revenue when taxPolicy is undefined or uniform without LVT', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    civ.taxRate = 11;
    civ.taxPolicy = undefined;

    const baselineExpected = Number((120 * (11 / 100) * 0.28 * (0.75 + 1.1 * 0.25)).toFixed(2));
    const undefRes = computeSplitTaxGoldPerTick(civ, {
      population: 120,
      comJobs: 0,
      indJobs: 0,
      goodsProduced: 0,
      avgLandValue: 70,
      retailMult: 1.1,
    });
    expect(undefRes.totalTaxGold).toBe(baselineExpected);
    expect(undefRes.lvtGold).toBe(0);

    civ.taxPolicy = createDefaultTaxPolicy(11);
    const uniformWithJobs = computeSplitTaxGoldPerTick(civ, {
      population: 120,
      comJobs: 32,
      indJobs: 26,
      goodsProduced: 30,
      avgLandValue: 70,
      retailMult: 1.1,
    });
    expect(uniformWithJobs.totalTaxGold).toBeCloseTo(baselineExpected, 0);
    expect(uniformWithJobs.resTaxGold).toBeGreaterThan(0);
    expect(uniformWithJobs.comTaxGold).toBeGreaterThan(0);
    expect(uniformWithJobs.indTaxGold).toBeGreaterThan(0);
  });

  it('scales split R/C/I levers independently, clamps bounds, and syncs effective civ.taxRate', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    civ.taxPolicy = normalizeTaxPolicy({
      residentialTaxPct: 2, // clamps to 4
      commercialTaxPct: 20, // clamps to 16
      industrialTaxPct: 10,
      landValueTaxPct: 9, // clamps to 6
    });
    expect(civ.taxPolicy).toEqual({
      residentialTaxPct: 4,
      commercialTaxPct: 16,
      industrialTaxPct: 10,
      landValueTaxPct: 6,
    });

    const synced = syncEffectiveTaxRate(civ);
    expect(synced.residentialTaxPct).toBe(4);
    expect(civ.taxRate).toBe(Math.round((4 + 16 + 10) / 3)); // 10

    const inputs = {
      population: 140,
      comJobs: 45,
      indJobs: 35,
      goodsProduced: 40,
      avgLandValue: 48,
      retailMult: 1.15,
    };
    civ.taxPolicy = { residentialTaxPct: 6, commercialTaxPct: 8, industrialTaxPct: 8, landValueTaxPct: 0 };
    const lowCom = computeSplitTaxGoldPerTick(civ, inputs);

    civ.taxPolicy = { residentialTaxPct: 6, commercialTaxPct: 15, industrialTaxPct: 8, landValueTaxPct: 0 };
    const highCom = computeSplitTaxGoldPerTick(civ, inputs);
    expect(highCom.comTaxGold).toBeGreaterThan(lowCom.comTaxGold);
    expect(highCom.resTaxGold).toBe(lowCom.resTaxGold);
    expect(highCom.indTaxGold).toBe(lowCom.indTaxGold);

    civ.taxPolicy = { residentialTaxPct: 6, commercialTaxPct: 15, industrialTaxPct: 15, landValueTaxPct: 0 };
    const highInd = computeSplitTaxGoldPerTick(civ, inputs);
    expect(highInd.indTaxGold).toBeGreaterThan(highCom.indTaxGold);
    expect(highInd.totalTaxGold).toBeGreaterThan(highCom.totalTaxGold);
  });

  it('computes Georgist Land-Value Tax scaling with avgLandValue > 50, highValueTileCount, and faction deltas', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    civ.taxPolicy = {
      residentialTaxPct: 6,
      commercialTaxPct: 9,
      industrialTaxPct: 9,
      landValueTaxPct: 4,
    };

    const belowThreshold = computeSplitTaxGoldPerTick(civ, {
      population: 100,
      comJobs: 20,
      indJobs: 15,
      goodsProduced: 20,
      avgLandValue: 50,
      highValueTileCount: 15,
      retailMult: 1.0,
    });
    expect(belowThreshold.lvtGold).toBe(0);

    const modestLv = computeSplitTaxGoldPerTick(civ, {
      population: 100,
      comJobs: 20,
      indJobs: 15,
      goodsProduced: 20,
      avgLandValue: 68,
      highValueTileCount: 10,
      retailMult: 1.0,
    });
    const primeLv = computeSplitTaxGoldPerTick(civ, {
      population: 100,
      comJobs: 20,
      indJobs: 15,
      goodsProduced: 20,
      avgLandValue: 88,
      highValueTileCount: 30,
      retailMult: 1.0,
    });
    expect(modestLv.lvtGold).toBeGreaterThan(0);
    expect(primeLv.lvtGold).toBeGreaterThan(modestLv.lvtGold);

    const georgistDeltas = getTaxFactionDeltas(civ.taxPolicy);
    expect(georgistDeltas.commuters).toBeGreaterThan(0);
    expect(georgistDeltas.ecologists).toBeGreaterThan(0);

    const heavyBizDeltas = getTaxFactionDeltas({
      residentialTaxPct: 9,
      commercialTaxPct: 16,
      industrialTaxPct: 15,
      landValueTaxPct: 0,
    });
    expect(heavyBizDeltas.merchants).toBeLessThan(0);
  });

  it('advances macro cycles deterministically, logs 3-tick forecasts, and never repeats back-to-back phases', () => {
    const { world, ctx } = makeWorldCtx(424242);
    ctx.macroCycle = createInitialMacroCycle();
    expect(ctx.macroCycle.current).toBe('balanced_growth');
    expect(ctx.macroCycle.nextForecast).toBe('maritime_boom');
    expect(ctx.macroCycle.remainingTicks).toBe(14);

    const cloned = cloneMacroCycle(ctx.macroCycle);
    expect(cloned).toEqual(ctx.macroCycle);
    expect(cloned).not.toBe(ctx.macroCycle);
    expect(cloneMacroCycle(undefined)).toBeUndefined();

    const startChronicleCount = world.chronicle.length;
    // Advance 11 ticks -> remainingTicks reaches 3 (early forecast note)
    for (let i = 0; i < 11; i++) {
      stepMacroEconomyTick(ctx);
    }
    expect(ctx.macroCycle.remainingTicks).toBe(3);
    expect(world.chronicle.length).toBeGreaterThan(startChronicleCount);
    expect(world.chronicle[0].text).toContain('Macro Forecast (3 ticks)');
    expect(world.chronicle[0].text).toContain(MACRO_CYCLE_DEFS.maritime_boom.label);

    // Advance 3 more ticks -> shifts into maritime_boom
    for (let i = 0; i < 3; i++) {
      stepMacroEconomyTick(ctx);
    }
    expect(ctx.macroCycle.current).toBe('maritime_boom');
    expect(ctx.macroCycle.seaportGoldMult).toBe(1.25);
    expect(ctx.macroCycle.officeGoldMult).toBe(1.05);
    expect(ctx.macroCycle.bondRateDeltaPct).toBe(-1);
    expect(ctx.macroCycle.nextForecast).not.toBe('maritime_boom');
    expect(MACRO_CYCLE_ORDER).toContain(ctx.macroCycle.nextForecast);
    expect(world.chronicle[0].text).toContain('Macro Cycle Shift');

    // Run through multiple full cycles and verify no immediate phase repeats
    let prev = ctx.macroCycle.current;
    for (let cycle = 0; cycle < 8; cycle++) {
      const ticks = ctx.macroCycle.remainingTicks;
      for (let t = 0; t < ticks; t++) {
        stepMacroEconomyTick(ctx);
      }
      expect(ctx.macroCycle.current).not.toBe(prev);
      expect(ctx.macroCycle.nextForecast).not.toBe(ctx.macroCycle.current);
      prev = ctx.macroCycle.current;
    }
  });

  it('applies macro cycle bond rate spreads to getEffectiveBondInterestPct and issueBond', () => {
    const { world, ctx } = makeWorldCtx();
    const civ = world.getChosenCiv();
    civ.gold = 200;
    civ.health = 80;
    civ.population = 120; // AA rating baseline

    ctx.macroCycle = buildMacroCycleState('credit_crunch', 'balanced_growth');
    const crunchRate = getEffectiveBondInterestPct(ctx, civ, 'civic');

    ctx.macroCycle = buildMacroCycleState('maritime_boom', 'balanced_growth');
    const boomRate = getEffectiveBondInterestPct(ctx, civ, 'civic');

    expect(crunchRate - boomRate).toBe(3); // +2% vs -1%

    const issued = issueBond(ctx, 'civic');
    expect(issued.ok).toBe(true);
    expect(issued.bond!.interestRatePct).toBe(boomRate);
  });

  it('validates Sovereign Reserve deposits/withdrawals, pays only a small capped yield, charges a withdrawal fee, and boosts credit rating', () => {
    const { world, ctx } = makeWorldCtx();
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 300;
    civ.health = 70;
    civ.population = 80;

    expect(depositReserveFund(ctx, 0).ok).toBe(false);
    expect(depositReserveFund(ctx, 500).ok).toBe(false); // exceeds 300g treasury

    const dep = depositReserveFund(ctx, 200);
    expect(dep.ok).toBe(true);
    expect(dep.balance).toBe(200);
    expect(civ.gold).toBe(100);

    // 0.2% per tick: 200 -> +0.4 -> 200.4 -> +0.4 (rounded) -> 200.8
    expect(stepReserveFundTick(civ)).toBe(0.4);
    expect(civ.reserveFundGold).toBe(200.4);
    expect(stepReserveFundTick(civ)).toBe(0.4);
    expect(civ.reserveFundGold).toBe(200.8);

    // PR #29 review #2: yield only on the first 1000 in the reserve, so never more than +2/tick
    expect(RESERVE_FUND_MAX_INTEREST_PER_TICK).toBe(2);
    civ.reserveFundGold = 1500;
    expect(stepReserveFundTick(civ)).toBe(2);
    expect(civ.reserveFundGold).toBe(1502);
    civ.reserveFundGold = 1_000_000;
    expect(stepReserveFundTick(civ)).toBe(2);

    // Credit rating boost (+12 score from >=960 reserve upgrades borderline AA -> AAA)
    civ.bonds = [];
    civ.gold = 100;
    civ.health = 75;
    civ.population = 100;
    civ.reserveFundGold = 0;
    const ratingWithoutReserve = computeCreditRating(civ);
    civ.reserveFundGold = 960;
    const ratingWithReserve = computeCreditRating(civ);
    expect(ratingWithoutReserve).toBe('AA');
    expect(ratingWithReserve).toBe('AAA');

    // Withdraw validation; a voluntary withdrawal pays the 10% early-withdrawal fee
    expect(withdrawReserveFund(ctx, -10).ok).toBe(false);
    expect(withdrawReserveFund(ctx, 2000).ok).toBe(false);
    const wd = withdrawReserveFund(ctx, 400);
    expect(wd.ok).toBe(true);
    expect(wd.balance).toBe(560);
    expect(wd.feeGold).toBe(40);
    expect(civ.gold).toBe(100 + 400 - 40);
    expect(RESERVE_FUND_WITHDRAWAL_FEE_PCT).toBe(10);
  });

  it('cannot out-earn ordinary play: deposit-wait-withdraw loses money for ~50 ticks and never pays more than +2/tick', () => {
    const civ = new WorldState().getChosenCiv();
    // Park 100 for 40 ticks, then take it all out: the fee eats more than the yield
    civ.reserveFundGold = 100;
    for (let i = 0; i < 40; i++) stepReserveFundTick(civ);
    const bal = civ.reserveFundGold!;
    expect(bal - computeReserveWithdrawalFee(bal)).toBeLessThan(100);
    // A huge balance still pays at most the cap (it used to pay 2%/tick compounding, i.e. doubling every ~35 ticks)
    civ.reserveFundGold = 5000;
    let earned = 0;
    for (let i = 0; i < 100; i++) earned += stepReserveFundTick(civ);
    expect(earned).toBeLessThanOrEqual(100 * RESERVE_FUND_MAX_INTEREST_PER_TICK);
  });

  it('covers a negative treasury from the reserve automatically, fee-free', () => {
    const civ = new WorldState().getChosenCiv();
    civ.gold = -30;
    civ.reserveFundGold = 50;
    stepReserveFundTick(civ);
    expect(civ.gold).toBe(0);
    expect(civ.reserveFundGold).toBeCloseTo(20 + 20 * 0.002, 5);
    civ.gold = -100;
    civ.reserveFundGold = 25;
    expect(stepReserveFundTick(civ)).toBe(0);
    expect(civ.gold).toBe(-75);
    expect(civ.reserveFundGold).toBe(0);
  });

  it('lets the Withdraw step empty a reserve holding less than 100 (PR #29 review #10)', () => {
    const { world, ctx } = makeWorldCtx();
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    expect(getReserveWithdrawStepAmount(250)).toBe(100);
    expect(getReserveWithdrawStepAmount(undefined)).toBe(0);
    civ.reserveFundGold = 102;
    expect(withdrawReserveFund(ctx, getReserveWithdrawStepAmount(civ.reserveFundGold)).ok).toBe(true);
    expect(civ.reserveFundGold).toBe(2);
    const last = withdrawReserveFund(ctx, getReserveWithdrawStepAmount(civ.reserveFundGold));
    expect(last.ok).toBe(true);
    expect(civ.reserveFundGold).toBe(0);
  });

  it('keeps the tax slider, dilemma tax cuts and AI tax moves working once a split tax policy exists (PR #29 review #3)', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    // No split policy: plain taxRate
    expect(applyFlatTaxRate(civ, 12)).toBe(12);
    expect(civ.taxPolicy).toBeUndefined();

    // With a split policy, the slider shifts R/C/I together (keeping the spread and the LVT)
    world.setTaxPolicy({ residentialTaxPct: 8, commercialTaxPct: 12, industrialTaxPct: 10, landValueTaxPct: 3 });
    expect(civ.taxRate).toBe(10);
    const goldAt10 = getCachedCitySystems(world, civ.id)?.taxGoldPerTick ?? 0;
    expect(world.setTaxRate(civ.id, 6)).toBe(6);
    expect(civ.taxPolicy).toEqual({
      residentialTaxPct: 4,
      commercialTaxPct: 8,
      industrialTaxPct: 6,
      landValueTaxPct: 3,
    });
    const goldAt6 = getCachedCitySystems(world, civ.id)?.taxGoldPerTick ?? 0;
    if (goldAt10 > 0) expect(goldAt6).toBeLessThan(goldAt10);

    // Sectors pinned at a bound: the others keep moving until the average matches
    civ.taxPolicy = { residentialTaxPct: 16, commercialTaxPct: 4, industrialTaxPct: 10, landValueTaxPct: 0 };
    expect(applyFlatTaxRate(civ, 12)).toBe(12);
    expect(civ.taxPolicy.residentialTaxPct).toBe(16);
    expect(applyFlatTaxRate(civ, 16)).toBe(16);
    expect(applyFlatTaxRate(civ, 2)).toBe(4);
    expect(civ.taxPolicy).toEqual({
      residentialTaxPct: 4,
      commercialTaxPct: 4,
      industrialTaxPct: 4,
      landValueTaxPct: 0,
    });

    // The "cut taxes" dilemma choice now lowers the split rates too, so its cost is real
    civ.taxPolicy = { residentialTaxPct: 12, commercialTaxPct: 12, industrialTaxPct: 12, landValueTaxPct: 0 };
    syncEffectiveTaxRate(civ);
    applyCouncilCrisisResolution(
      world,
      civ,
      { title: 'Guild Tax Revolt' } as CivicDilemma,
      { id: 'cut_tax_free_trade', factionDeltas: {} } as unknown as CivicDilemmaChoice,
      1
    );
    expect(civ.taxRate).toBe(9);
    expect(civ.taxPolicy).toEqual({
      residentialTaxPct: 9,
      commercialTaxPct: 9,
      industrialTaxPct: 9,
      landValueTaxPct: 0,
    });
  });

  it('applies split-tax faction reactions and advertises no macro effect the sim does not apply (PR #29 review #6)', () => {
    const world = new WorldState();
    const civ = world.getChosenCiv();
    const prev = civ.factions ? JSON.parse(JSON.stringify(civ.factions)) : undefined;
    civ.taxPolicy = undefined;
    const flat = evaluateCivilizationFactions(world, civ);
    civ.factions = prev ? JSON.parse(JSON.stringify(prev)) : undefined;
    civ.taxPolicy = { residentialTaxPct: 8, commercialTaxPct: 9, industrialTaxPct: 9, landValueTaxPct: 6 };
    const lvt = evaluateCivilizationFactions(world, civ);
    const deltas = getTaxFactionDeltas(civ.taxPolicy);
    expect(deltas.ecologists).toBeGreaterThan(0);
    expect(deltas.merchants).toBeLessThan(0);
    expect(lvt.ecologists.approval).toBeGreaterThan(flat.ecologists.approval);
    expect(lvt.merchants.approval).toBeLessThanOrEqual(flat.merchants.approval);

    // buildMaterialCostMult is never read by construction costs, so no cycle may claim a material-cost effect
    for (const kind of MACRO_CYCLE_ORDER) {
      expect(MACRO_CYCLE_DEFS[kind].summary).not.toMatch(/material cost/i);
      expect(MACRO_CYCLE_DEFS[kind].buildMaterialCostMult).toBe(1);
    }
  });

  it('refinances bonds when credit & macro cycle improve, lowering paymentPerTick and charging 3% closing fee', () => {
    const { world, ctx } = makeWorldCtx();
    world.infiniteMana = false;
    const civ = world.getChosenCiv();

    // Start in BBB credit (low cash < 15, modest pop/health) + credit_crunch (+2%)
    civ.gold = 10;
    civ.health = 55;
    civ.population = 40;
    ctx.macroCycle = buildMacroCycleState('credit_crunch', 'maritime_boom');
    expect(computeCreditRating(civ)).toBe('BBB');

    const issued = issueBond(ctx, 'infrastructure'); // base 8% + 4% (BBB) + 2% (crunch) = 14%
    expect(issued.ok).toBe(true);
    const bond = issued.bond!;
    expect(bond.interestRatePct).toBe(14);
    const originalPayment = bond.paymentPerTick;

    // Service 15 ticks on time (45 of 60 ticks remain)
    civ.gold = 1000;
    for (let i = 0; i < 15; i++) {
      tickBondsForCiv(civ);
    }
    expect(bond.remainingTicks).toBe(45);

    // Upgrade city to AAA (high health, strong pop, sovereign reserve) + maritime_boom (-1%)
    civ.health = 95;
    civ.population = 300;
    civ.reserveFundGold = 960;
    civ.gold = 500;
    ctx.macroCycle = buildMacroCycleState('maritime_boom', 'balanced_growth');
    expect(computeCreditRating(civ)).toBe('AAA');

    const preview = canRefinanceBond(ctx, bond, civ);
    expect(preview.ok).toBe(true);
    expect(preview.newRatePct).toBe(6); // base 8% - 1% (AAA) - 1% (maritime_boom) = 6%
    // Remaining principal = 800 * (45 / 60) = 600 -> 3% fee = 18
    expect(preview.closingFeeGold).toBe(18);
    expect(preview.newPaymentPerTick).toBeLessThan(originalPayment);

    const refi = refinanceBond(ctx, bond.id);
    expect(refi.ok).toBe(true);
    expect(refi.newRatePct).toBe(6);
    expect(refi.closingFeeGold).toBe(18);
    expect(civ.gold).toBe(482);
    expect(bond.interestRatePct).toBe(6);
    expect(bond.paymentPerTick).toBe(preview.newPaymentPerTick);

    // Paying remaining 45 installments equals remaining principal (600) + 6% interest (36) = 636
    let remainingPaid = 0;
    while ((civ.bonds?.length ?? 0) > 0) {
      civ.gold = 1000;
      remainingPaid += tickBondsForCiv(civ);
    }
    expect(remainingPaid).toBeCloseTo(45 * preview.newPaymentPerTick, 2);
    expect(Math.round(remainingPaid)).toBe(636);
  });

  it('rejects bond refinancing when rate drop < 2%, in arrears, near maturity, or closing fee is unaffordable', () => {
    const { world, ctx } = makeWorldCtx();
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 500;
    civ.health = 85;
    civ.population = 200;
    ctx.macroCycle = buildMacroCycleState('balanced_growth', 'maritime_boom');

    const issued = issueBond(ctx, 'civic');
    expect(issued.ok).toBe(true);
    const bond = issued.bond!;

    // 1. Same conditions -> 0% rate drop (< 2% required)
    const insufficientDrop = refinanceBond(ctx, bond.id);
    expect(insufficientDrop.ok).toBe(false);
    expect(insufficientDrop.reason).toContain('2%');

    // Make a >= 2% rate drop available by raising bond's coupon to 11% while market offers <= 6%
    bond.interestRatePct = 11;
    bond.paymentPerTick = Number(((bond.principal * 1.11) / bond.totalTicks).toFixed(2));

    // 2. Rejects when in arrears
    bond.arrears = 12;
    expect(refinanceBond(ctx, bond.id).ok).toBe(false);
    bond.arrears = 0;

    // 3. Rejects when remainingTicks < 8
    bond.remainingTicks = 7;
    expect(refinanceBond(ctx, bond.id).ok).toBe(false);
    bond.remainingTicks = 30;

    // 4. Rejects when closing fee is unaffordable (and leaves bond & gold untouched)
    civ.gold = 2; // minimum closing fee is >= 5
    civ.reserveFundGold = 960; // keep rating above Junk despite low cash
    const prevPayment = bond.paymentPerTick;
    const unaffordable = refinanceBond(ctx, bond.id);
    expect(unaffordable.ok).toBe(false);
    expect(civ.gold).toBe(2);
    expect(bond.interestRatePct).toBe(11);
    expect(bond.paymentPerTick).toBe(prevPayment);
  });
});
