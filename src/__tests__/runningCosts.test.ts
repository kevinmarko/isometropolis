import { describe, expect, it } from 'vitest';
import { SERVICE_FUNDING_DEFS, SERVICE_FUNDING_IDS, createDefaultServiceFunding } from '../sim/budget.ts';
import { stepBudgetTick } from '../sim/budgetSystem.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { computeHappiness } from '../sim/happiness.ts';
import {
  BROKE_WARNING_GAP_TICKS,
  RUNNING_COST_RAMP_TICKS,
  STRAIN_MAX_MOOD_PENALTY,
  addTileRunningCost,
  baseRunningCost,
  billsMoodPenalty,
  emptyRunningCostTally,
  normalizeCityBills,
  paysRunningCosts,
  runningCostRamp,
  runningCostsNow,
  settleCityBills,
} from '../sim/runningCosts.ts';
import { goldRateTooltip } from '../ui/coalDisplay.ts';
import type { CityBills, Civilization, StructureType, Tile } from '../types.ts';

const bills = (over: Partial<CityBills> = {}): CityBills => ({ startTick: 0, strain: 0, income: 0, buildings: 0, roads: 0, ...over });

function tile(st: StructureType, over: Partial<Tile> = {}): Tile {
  return { structure: st, level: 1, buildProgress: 100, x: 0, y: 0, ...over } as Tile;
}

function costOf(t: Tile, civ?: Civilization) {
  const tally = emptyRunningCostTally();
  addTileRunningCost(tally, civ, t);
  return tally;
}

/** Puts finished buildings of one kind on free tiles near the capital. */
function fill(w: WorldState, civId: number, st: StructureType, n: number): void {
  let left = n;
  for (const row of w.tiles) {
    for (const t of row) {
      if (left === 0) return;
      if (t.structure !== 'none' || t.elevation <= 0) continue;
      Object.assign(t, { ownerCivId: civId, structure: st, level: 1, buildProgress: 100, hp: 100, maxHp: 100 });
      left--;
    }
  }
}

function soloCity(): { w: WorldState; civ: Civilization } {
  const w = new WorldState('living_pantheon', 7, false, { rivals: false });
  w.infiniteMana = false;
  const civ = w.getChosenCiv();
  civ.autoBuild = false;
  return { w, civ };
}

describe('what a building costs to run', () => {
  it('gives every building type a finite cost, with no table entry needed for a new one', () => {
    for (const st of Object.keys(STRUCTURE_DEFS) as StructureType[]) {
      expect(Number.isFinite(baseRunningCost(st)), st).toBe(true);
      expect(baseRunningCost(st), st).toBeGreaterThanOrEqual(0);
    }
    expect(baseRunningCost('tavern')).toBeGreaterThan(0);
    expect(baseRunningCost('stadium')).toBeGreaterThan(baseRunningCost('tavern'));
  });

  it('costs more at a higher level, and nothing while it is being built', () => {
    expect(costOf(tile('tavern', { level: 3 })).buildings).toBeGreaterThan(costOf(tile('tavern')).buildings);
    expect(costOf(tile('tavern', { buildProgress: 60 })).buildings).toBe(0);
  });

  it('does not bill twice for buildings that already pay for fuel or upkeep elsewhere', () => {
    for (const st of ['gas_plant', 'nuclear_plant', 'international_airport', 'town_hall'] as StructureType[]) {
      expect(costOf(tile(st)), st).toEqual(emptyRunningCostTally());
    }
  });

  it('scales a service with its slider: free at 0%, never a payout, and extra above 100%', () => {
    const civ = { serviceFunding: { ...createDefaultServiceFunding(), police: 0 } } as Civilization;
    const unit = SERVICE_FUNDING_DEFS.police.upkeepPerUnit;
    expect(costOf(tile('police_station'), civ).services).toBe(0);
    civ.serviceFunding!.police = 50;
    expect(costOf(tile('police_station'), civ).services).toBeCloseTo(unit / 2);
    civ.serviceFunding!.police = 150;
    const over = costOf(tile('police_station'), civ);
    expect(over.services).toBeCloseTo(unit);
    expect(over.servicesExtra).toBeCloseTo(unit / 2);
  });
});

describe('phase-in', () => {
  it('climbs from nothing to full cost, and leaves funding above 100% out of the discount', () => {
    expect(runningCostRamp(undefined, 500)).toBe(0);
    expect(runningCostRamp(bills({ startTick: 100 }), 100)).toBe(0);
    expect(runningCostRamp(bills({ startTick: 100 }), 100 + RUNNING_COST_RAMP_TICKS / 2)).toBeCloseTo(0.5);
    expect(runningCostRamp(bills({ startTick: 100 }), 9999)).toBe(1);
    expect(runningCostsNow({ buildings: 10, roads: 2, services: 4, servicesExtra: 1 }, 0).total).toBe(1);
    expect(runningCostsNow({ buildings: 10, roads: 2, services: 4, servicesExtra: 1 }, 1).total).toBe(17);
  });

  it('starts on the first tick, for a new city and for a save from before running costs', () => {
    const { w, civ } = soloCity();
    expect(civ.cityBills).toBeUndefined();
    w.stepWorldTick();
    const start = civ.cityBills!.startTick;
    expect(w.totalTicks - start).toBeLessThanOrEqual(1);
    w.stepWorldTick();
    expect(civ.cityBills!.startTick).toBe(start);
  });
});

describe('a city that cannot pay', () => {
  const ctx = { addChronicle: () => {}, totalTicks: 0 };

  it('draws the reserve first, and only then runs up strain', () => {
    const civ = { name: 'X', gold: -30, reserveFundGold: 50, cityBills: bills() } as unknown as Civilization;
    settleCityBills(ctx, civ, { buildings: 40, roads: 0, total: 40 }, -30);
    expect(civ.gold).toBe(0);
    expect(civ.reserveFundGold).toBe(20);
    expect(civ.cityBills!.strain).toBe(0);
    civ.gold = -40;
    settleCityBills(ctx, civ, { buildings: 40, roads: 0, total: 40 }, -40);
    expect(civ.gold).toBe(0);
    expect(civ.reserveFundGold).toBe(0);
    expect(civ.cityBills!.strain).toBeGreaterThan(0);
  });

  it('warns once, caps the mood cost, and recovers when bills are paid', () => {
    const said: string[] = [];
    const civ = { name: 'X', gold: 0, cityBills: bills() } as unknown as Civilization;
    for (let i = 0; i < 60; i++) {
      civ.gold = -40;
      settleCityBills({ addChronicle: (m: string) => void said.push(m), totalTicks: i }, civ, { buildings: 40, roads: 0, total: 40 }, -40);
    }
    expect(said).toHaveLength(1);
    expect(civ.cityBills!.strain).toBe(100);
    expect(billsMoodPenalty(civ.cityBills)).toBe(STRAIN_MAX_MOOD_PENALTY);
    for (let i = 0; i < 60; i++) {
      civ.gold = 10;
      settleCityBills(ctx, civ, { buildings: 5, roads: 0, total: 5 }, 10);
    }
    expect(billsMoodPenalty(civ.cityBills)).toBe(0);
  });

  it('does not repeat the warning while the city hovers around zero, but does warn again a year later', () => {
    const said: number[] = [];
    const civ = { name: 'X', gold: 0, cityBills: bills() } as unknown as Civilization;
    for (let tick = 0; tick <= BROKE_WARNING_GAP_TICKS; tick++) {
      civ.gold = tick % 2 ? 4 : -4; // short, paid, short, paid
      settleCityBills({ addChronicle: () => void said.push(tick), totalTicks: tick }, civ, { buildings: 40, roads: 0, total: 40 }, -4);
    }
    expect(said).toEqual([0, BROKE_WARNING_GAP_TICKS]);
    expect(normalizeCityBills({ ...civ.cityBills! })?.warnedTick).toBe(BROKE_WARNING_GAP_TICKS);
  });

  it('never lists unpaid bills under "Going well", and says so when the city is paying again', () => {
    const { w, civ } = soloCity();
    w.stepWorldTick();
    civ.cityBills!.strain = 10; // one or two mood points
    civ.gold = 0;
    w.totalTicks++; // the report is kept for the rest of a tick
    let r = computeHappiness(w, civ);
    expect(r.happy.some((n) => n.id === 'bills')).toBe(false);
    expect(r.needs.find((n) => n.id === 'bills')?.detail).toMatch(/cannot pay its bills/);
    civ.gold = 200;
    w.totalTicks++;
    r = computeHappiness(w, civ);
    expect(r.needs.find((n) => n.id === 'bills')?.detail).toMatch(/paying its bills again/);
  });

  it('phases in: a save whose ordinances outrun its income is not in the red the moment it loads', () => {
    const { w, civ } = soloCity();
    civ.cityBills = bills({ startTick: w.totalTicks });
    // Any big drain will do: a regional deal that loses 600 gold a tick.
    civ.regionalCompetition = { ...(civ.regionalCompetition ?? {}), competitionGoldPerTick: -600 } as Civilization['regionalCompetition'];
    expect(computeEconomyBreakdown(w, civ).goldPerTick).toBeCloseTo(0.2, 1);
    civ.cityBills.startTick = w.totalTicks - RUNNING_COST_RAMP_TICKS;
    expect(computeEconomyBreakdown(w, civ).goldPerTick).toBeLessThan(-10);
  });

  it('really loses gold in the game when it overspends, and people mind', () => {
    const { w, civ } = soloCity();
    w.stepWorldTick();
    fill(w, civ.id, 'police_station', 60);
    civ.cityBills!.startTick = w.totalTicks - RUNNING_COST_RAMP_TICKS;
    w.stepWorldTick(); // one-off rewards for the new buildings land here
    civ.gold = 500;
    w.stepWorldTick();
    expect(civ.gold).toBeLessThan(500);
    expect(computeEconomyBreakdown(w, civ).goldPerTick).toBeLessThan(0);
    civ.gold = 0;
    civ.reserveFundGold = 0;
    for (let i = 0; i < 15; i++) w.stepWorldTick();
    expect(civ.gold).toBeGreaterThanOrEqual(0);
    const need = computeHappiness(w, civ).needs.find((n) => n.id === 'bills');
    expect(need?.detail).toMatch(/cannot pay its bills/);
    // Infinite Mana owes nothing
    w.infiniteMana = true;
    w.stepWorldTick();
    expect(civ.cityBills!.strain).toBe(0);
    expect(computeEconomyBreakdown(w, civ).runningCostsPerTick).toBe(0);
  });
});

describe('who pays, and what the player is shown', () => {
  it('bills all living civs, skips dead civs and Infinite Mana, and silences rival broke warnings', () => {
    const w = new WorldState();
    w.infiniteMana = false;
    const rival = w.civs.find((c) => c.id !== w.chosenCivId && c.isAlive)!;
    expect(paysRunningCosts(w, w.getChosenCiv())).toBe(true);
    expect(paysRunningCosts(w, rival)).toBe(true);
    expect(paysRunningCosts(w, { ...rival, isAlive: false })).toBe(false);
    expect(paysRunningCosts({ chosenCivId: w.chosenCivId, infiniteMana: true }, rival)).toBe(false);
    w.stepWorldTick();
    expect(rival.cityBills).toBeDefined();

    const said: string[] = [];
    const brokeRival = { id: rival.id, name: rival.name, gold: -40, reserveFundGold: 0, cityBills: bills() } as unknown as Civilization;
    settleCityBills(
      { addChronicle: (m: string) => void said.push(m), totalTicks: 0, chosenCivId: w.chosenCivId },
      brokeRival,
      { buildings: 40, roads: 0, total: 40 },
      -40
    );
    expect(said).toHaveLength(0);
    expect(brokeRival.gold).toBe(0);
    expect(brokeRival.cityBills!.strain).toBeGreaterThan(0);
  });

  it('no longer pays the city for switching its services off', () => {
    const { w, civ } = soloCity();
    fill(w, civ.id, 'school', 10);
    civ.serviceFunding = Object.fromEntries(SERVICE_FUNDING_IDS.map((id) => [id, 0])) as typeof civ.serviceFunding;
    civ.gold = 100;
    stepBudgetTick(w);
    expect(civ.gold).toBeLessThanOrEqual(100);
  });

  it('shows the same services cost in the budget panel as the tick charges', () => {
    const { w, civ } = soloCity();
    fill(w, civ.id, 'school', 6);
    w.stepWorldTick();
    civ.cityBills!.startTick = w.totalTicks - RUNNING_COST_RAMP_TICKS;
    for (let i = 0; i < 20; i++) w.stepWorldTick(); // the panel's building count is refreshed a slice at a time
    const p = w.budgetProjection(civ.id)!;
    const e = computeEconomyBreakdown(w, civ);
    const panelCosts = p.buildingsPerMonth + p.roadsPerMonth + p.fundingPerMonth;
    expect(Math.abs(panelCosts / p.ticksPerMonth - e.runningCostsPerTick)).toBeLessThan(1);
    expect(p.fundingPerMonth).toBeGreaterThan(0);
    expect(goldRateTooltip({ coalSalesGoldPerTick: 0, oilSalesGoldPerTick: 0, runningCostsPerTick: 12.34 })).toContain('Running costs');
  });
});

describe('saving', () => {
  it('keeps the bills through both save paths, as a copy', () => {
    const { w, civ } = soloCity();
    w.stepWorldTick();
    civ.cityBills = bills({ startTick: 3, strain: 41, income: 9, buildings: 4, roads: 1 });
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().cityBills).toEqual(civ.cityBills);
    const snap = w.toSnapshot();
    civ.cityBills.strain = 99;
    expect(snap.civs.find((c) => c.id === civ.id)!.cityBills!.strain).toBe(41);
  });

  it('loads an old save without the field, and repairs a damaged one', () => {
    const { w } = soloCity();
    const raw = JSON.parse(w.serialize());
    for (const c of raw.civs) delete c.cityBills;
    expect(WorldState.deserialize(JSON.stringify(raw)).getChosenCiv().cityBills).toBeUndefined();
    expect(normalizeCityBills('junk')).toBeUndefined();
    expect(normalizeCityBills({ strain: 5 })).toBeUndefined();
    expect(normalizeCityBills({ startTick: 5, strain: 900, income: Number.NaN })).toEqual(bills({ startTick: 5, strain: 100 }));
  });
});
