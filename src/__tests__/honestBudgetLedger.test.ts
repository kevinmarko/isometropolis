import { describe, expect, it } from 'vitest';
import { computeBudgetProjection } from '../sim/budgetSystem.ts';
import { WorldState } from '../sim/engine.ts';
import { creditUnitGold } from '../sim/units/shared.ts';
import { emptyUtilityLedger } from '../sim/utilities/ledger.ts';
import { budgetPanelHtml } from '../ui/budgetPanel.ts';

describe('honest budget ledger', () => {
  it('creditUnitGold increments both civ.gold and civ.unitGoldAccum and ignores non-positive amounts', () => {
    const w = new WorldState('living_pantheon', 1, false, { rivals: false });
    const civ = w.getChosenCiv();
    civ.gold = 100;
    civ.unitGoldAccum = undefined;

    creditUnitGold(civ, 0);
    creditUnitGold(civ, -5);
    creditUnitGold(civ, Number.NaN);
    expect(civ.gold).toBe(100);
    expect(civ.unitGoldAccum).toBeUndefined();

    creditUnitGold(civ, 7.5);
    creditUnitGold(civ, 2.25);
    expect(civ.gold).toBe(109.75);
    expect(civ.unitGoldAccum).toBe(9.75);
  });

  it('computeBudgetProjection includes unitTripsPerMonth and subtracts utilityFuelPerMonth cleanly', () => {
    const w = new WorldState('living_pantheon', 1, false, { rivals: false });
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.isAlive = true;
    civ.cityBills = {
      startTick: w.totalTicks - 96,
      strain: 0,
      income: 20,
      buildings: 5,
      roads: 2,
    };
    civ.unitGoldPerTick = 3.5;
    civ.utilityLedger = emptyUtilityLedger();
    civ.utilityLedger.power.fuelGoldPerTick = 1.25;
    civ.bonds = [
      {
        id: 'b1',
        tier: 'civic',
        label: 'Civic',
        principal: 100,
        remainingTicks: 10,
        totalTicks: 10,
        paymentPerTick: 0.75,
        interestRatePct: 5,
      },
    ];

    const proj = computeBudgetProjection(w, civ, { taxGoldPerTick: 10, ordinanceUpkeepPerTick: 1.5 });
    expect(proj.unitTripsPerMonth).toBe(Math.round(3.5 * proj.ticksPerMonth));
    expect(proj.utilityFuelPerMonth).toBe(Math.round(1.25 * proj.ticksPerMonth));
    expect(proj.netPerMonth).toBe(
      proj.taxPerMonth +
        proj.otherIncomePerMonth +
        proj.unitTripsPerMonth +
        proj.marketSalesPerMonth -
        proj.marketBuysPerMonth -
        proj.buildingsPerMonth -
        proj.roadsPerMonth -
        proj.fundingPerMonth -
        proj.utilityFuelPerMonth -
        proj.upkeepPerMonth -
        proj.bondsPerMonth
    );
  });

  it('budgetPanelHtml displays Boats, buses and trucks and Power & waste plants and drops the old disclaimer', () => {
    const w = new WorldState('living_pantheon', 1, false, { rivals: false });
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.isAlive = true;
    civ.unitGoldPerTick = 3.5;
    civ.utilityLedger = emptyUtilityLedger();
    civ.utilityLedger.power.fuelGoldPerTick = 1.25;

    const proj = w.budgetProjection(civ.id)!;
    const html = budgetPanelHtml(w);
    expect(html).toContain('Boats, buses and trucks');
    expect(html).toContain(`+${proj.unitTripsPerMonth} gold`);
    expect(html).toContain('Power & waste plants');
    expect(html).toContain(`−${proj.utilityFuelPerMonth} gold`);
    expect(html).not.toContain('Not counted here:');
    expect(html).toContain('included above');
  });

  it('omits unitGoldAccum and unitGoldPerTick from WorldState.serialize()', () => {
    const w = new WorldState('living_pantheon', 1, false, { rivals: false });
    const civ = w.getChosenCiv();
    civ.unitGoldAccum = 12.3;
    civ.unitGoldPerTick = 4.5;

    const parsed = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    const savedCiv = parsed.civs.find((c) => c.id === civ.id);
    expect(savedCiv).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(savedCiv!, 'unitGoldAccum')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(savedCiv!, 'unitGoldPerTick')).toBe(false);
  });

  it('reports zero unitTripsPerMonth and utilityFuelPerMonth when infiniteMana is true', () => {
    const w = new WorldState('living_pantheon', 1, false, { rivals: false });
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.isAlive = true;
    civ.unitGoldPerTick = 3.5;
    civ.utilityLedger = emptyUtilityLedger();
    civ.utilityLedger.power.fuelGoldPerTick = 1.25;

    const proj = computeBudgetProjection(w, civ, { taxGoldPerTick: 10, ordinanceUpkeepPerTick: 0 });
    expect(proj.unitTripsPerMonth).toBe(0);
    expect(proj.utilityFuelPerMonth).toBe(0);
  });
});
