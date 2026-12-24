import { describe, expect, it } from 'vitest';
import {
  BUY_PRICE,
  CUSHION_MIN_GOLD,
  FOOD_SELL_PRICE,
  JOBLESS_WAGE_SHARE,
  SHOP_MULT_MAX,
  SHOP_MULT_MIN,
  UNLINKED_PRICE_MULT,
  createCityMarket,
  customerPull,
  factorySalesMult,
  foodStoreCap,
  marketRamp,
  materialTarget,
  normalizeCityMarket,
  shopIncomeMult,
  shopSpending,
  staffedShare,
  stepCityMarket,
  villagerLoadShare,
  wageFactor,
  wantedMarkets,
} from '../sim/cityMarket.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { WorldState } from '../sim/engine.ts';
import { MANDATE_PERK_DEFS } from '../sim/mayor.ts';
import { RUNNING_COST_RAMP_TICKS } from '../sim/runningCosts.ts';
import { stampStructure } from '../sim/stampStructure.ts';
import { budgetPanelHtml } from '../ui/budgetPanel.ts';
import type { Civilization, StructureType, WorldContext } from '../types.ts';

type Ctx = Pick<WorldContext, 'chosenCivId' | 'infiniteMana' | 'totalTicks'>;
const inputs = { granaries: 0, warehouses: 0, eaten: 10, linked: true, billPerTick: 0 };

/** The player's city with the market fully phased in. */
function fakeCity(over: Partial<Civilization> = {}): { ctx: Ctx; civ: Civilization } {
  const civ = { id: 1, isAlive: true, population: 1000, gold: 5000, food: 500, wood: 0, stone: 0, cityMarket: createCityMarket(0), ...over };
  return { ctx: { chosenCivId: 1, infiniteMana: false, totalTicks: RUNNING_COST_RAMP_TICKS }, civ: civ as unknown as Civilization };
}

/** A flat, empty city of `population` with the rules fully phased in. */
function emptyCity(population: number): { w: WorldState; civ: Civilization } {
  const w = new WorldState('living_pantheon', 7, false, { rivals: false });
  w.infiniteMana = false;
  const civ = w.getChosenCiv();
  civ.autoBuild = false;
  civ.population = population;
  for (let y = 40; y < 90; y++) {
    for (let x = 40; x < 90; x++) {
      Object.assign(w.tiles[y][x], { structure: 'none', terrain: 'grass', elevation: 1, ownerCivId: civ.id, onFire: 0, resourceNode: 'none' });
    }
  }
  civ.cityMarket = createCityMarket(w.totalTicks - RUNNING_COST_RAMP_TICKS);
  return { w, civ };
}

function row(w: WorldState, st: StructureType, n: number, y: number): void {
  for (let i = 0; i < n; i++) stampStructure(w, st, 42 + (i % 40), y + Math.floor(i / 40));
}

/** Income before running costs. */
function gross(w: WorldState, civ: Civilization): number {
  const e = computeEconomyBreakdown(w, civ);
  return e.goldPerTick + e.runningCostsPerTick;
}

describe('work, customers and buyers', () => {
  it('people without work earn less, but never nothing', () => {
    expect(wageFactor(100, 100)).toBe(1);
    expect(wageFactor(500, 100)).toBe(1);
    expect(wageFactor(0, 100)).toBeCloseTo(JOBLESS_WAGE_SHARE);
    expect(wageFactor(50, 100)).toBeGreaterThan(wageFactor(10, 100));
    expect(wageFactor(0, 0)).toBe(1);
  });

  it('shops share the customers: past the point where all money is spent, more shops earn no more together', () => {
    const spend = shopSpending(1000, 1, 0);
    const together = (capacity: number): number => capacity * shopIncomeMult(spend, capacity);
    expect(together(spend)).toBeCloseTo(spend);
    expect(together(spend * 3)).toBeCloseTo(spend);
    expect(shopIncomeMult(spend, spend / 10)).toBe(SHOP_MULT_MAX);
    expect(shopIncomeMult(0, 100)).toBe(SHOP_MULT_MIN);
    expect(shopSpending(1000, 1, 200)).toBeGreaterThan(spend);
  });

  it('factories earn on goods somebody buys, and a link to the outside adds buyers', () => {
    expect(factorySalesMult(100, 100, false)).toBe(1);
    expect(factorySalesMult(300, 100, true)).toBeGreaterThan(factorySalesMult(300, 100, false));
    expect(factorySalesMult(300, 100, true)).toBeLessThan(1);
    expect(staffedShare(100, 50)).toBeCloseTo(0.5);
    expect(staffedShare(50, 100)).toBe(1);
  });

  it('in the game: the fortieth market adds far less than the first', () => {
    const { w, civ } = emptyCity(300);
    const none = gross(w, civ);
    row(w, 'market', 1, 45);
    const first = gross(w, civ) - none;
    row(w, 'market', 39, 45);
    const thirtyNine = gross(w, civ);
    row(w, 'market', 40, 47);
    const more = (gross(w, civ) - thirtyNine) / 40;
    expect(first).toBeGreaterThan(1);
    expect(more).toBeLessThan(first / 3);
  });

  it('in the game: homes alone no longer make a city rich', () => {
    const { w, civ } = emptyCity(300);
    const before = gross(w, civ);
    row(w, 'apartment', 40, 45);
    const phasedIn = gross(w, civ) - before;
    civ.cityMarket!.startTick = w.totalTicks; // the old rules
    const old = gross(w, civ) - before;
    expect(phasedIn).toBeLessThan(old / 2);
  });

  it('moves the Commercial demand bar with the customers', () => {
    const m = createCityMarket(0);
    expect(customerPull(m)).toBe(0);
    expect(customerPull({ ...m, spending: 100, shopCapacity: 20 })).toBeGreaterThan(0);
    expect(customerPull({ ...m, spending: 20, shopCapacity: 100 })).toBeLessThan(0);
    expect(wantedMarkets({ ...m, spending: 100, shopCapacity: 20 }, 3)).toBe(4);
    expect(wantedMarkets({ ...m, spending: 20, shopCapacity: 100 }, 3)).toBe(0);
  });
});

describe('villagers', () => {
  it('feed a hamlet and hardly show in a city; rivals are untouched', () => {
    const { ctx, civ } = fakeCity({ population: 0 });
    expect(villagerLoadShare(ctx, civ)).toBe(1);
    civ.population = 3000;
    expect(villagerLoadShare(ctx, civ)).toBeLessThan(0.05);
    expect(villagerLoadShare({ ...ctx, chosenCivId: 2 }, civ)).toBe(1);
    expect(villagerLoadShare({ ...ctx, infiniteMana: true }, civ)).toBe(1);
  });
});

describe('the market', () => {
  it('buys what the city is short of, at the listed price, and dearer without a link', () => {
    const { ctx, civ } = fakeCity();
    stepCityMarket(ctx, civ, inputs);
    const { wood, stone, food } = civ.cityMarket!.bought;
    expect(wood).toBeGreaterThan(0);
    expect(stone).toBeGreaterThan(0);
    expect(food).toBe(0); // ten ticks of meals are in store
    expect(5000 - civ.gold).toBeCloseTo(wood * BUY_PRICE.wood + stone * BUY_PRICE.stone);
    const far = fakeCity();
    stepCityMarket(far.ctx, far.civ, { ...inputs, linked: false });
    expect(far.civ.cityMarket!.goldSpent).toBeCloseTo(civ.cityMarket!.goldSpent * UNLINKED_PRICE_MULT);
  });

  it('stops at its target, never touches the cushion, and can be switched off', () => {
    const full = fakeCity({ wood: 9999, stone: 9999 });
    stepCityMarket(full.ctx, full.civ, inputs);
    expect(full.civ.gold).toBe(5000);
    const poor = fakeCity({ gold: CUSHION_MIN_GOLD + 5 });
    for (let i = 0; i < 20; i++) stepCityMarket(poor.ctx, poor.civ, inputs);
    expect(poor.civ.gold).toBeCloseTo(CUSHION_MIN_GOLD);
    const broke = fakeCity({ gold: 0 });
    stepCityMarket(broke.ctx, broke.civ, inputs);
    expect(broke.civ.gold).toBe(0);
    const off = fakeCity();
    off.civ.cityMarket!.buys = false;
    stepCityMarket(off.ctx, off.civ, inputs);
    expect(off.civ.gold).toBe(5000);
    const long = fakeCity({ gold: 1e6 });
    for (let i = 0; i < 200; i++) stepCityMarket(long.ctx, long.civ, inputs);
    expect(long.civ.wood).toBeCloseTo(materialTarget(1000));
  });

  it('feeds a hungry city before it buys building materials', () => {
    const { ctx, civ } = fakeCity({ food: 0, gold: CUSHION_MIN_GOLD + 6 });
    stepCityMarket(ctx, civ, inputs);
    expect(civ.food).toBeGreaterThan(0);
    expect(civ.wood).toBe(0);
  });

  it('lets a mountain of food go slowly, for little gold, down to what the stores hold', () => {
    const { ctx, civ } = fakeCity({ food: 250000, wood: 9999, stone: 9999 });
    stepCityMarket(ctx, civ, inputs);
    expect(civ.cityMarket!.goldEarned).toBeLessThan(5);
    expect(civ.food).toBeGreaterThan(200000);
    for (let i = 0; i < 400; i++) stepCityMarket(ctx, civ, inputs);
    expect(civ.food).toBeGreaterThanOrEqual(foodStoreCap(1000, 0, 0) - 0.001);
    expect(civ.food).toBeLessThan(foodStoreCap(1000, 0, 0) + 50);
    expect(FOOD_SELL_PRICE).toBeLessThan(BUY_PRICE.food / 2);
  });
});

describe('who it applies to, and saving', () => {
  it('phases in for the player only', () => {
    const { ctx, civ } = fakeCity();
    expect(marketRamp({ ...ctx, totalTicks: 0 }, civ)).toBe(0);
    expect(marketRamp({ ...ctx, totalTicks: RUNNING_COST_RAMP_TICKS / 2 }, civ)).toBeCloseTo(0.5);
    expect(marketRamp(ctx, civ)).toBe(1);
    expect(marketRamp({ ...ctx, chosenCivId: 2 }, civ)).toBe(0);
    const w = new WorldState('living_pantheon', 7, false);
    w.infiniteMana = false;
    w.stepWorldTick();
    for (const c of w.civs) expect(Boolean(c.cityMarket), c.name).toBe(c.id === w.chosenCivId);
  });

  it('keeps the clock and the switch through a save, and repairs a damaged one', () => {
    const { w, civ } = emptyCity(50);
    civ.cityMarket!.startTick = -40;
    w.setMarketBuying(false);
    const back = WorldState.deserialize(w.serialize()).getChosenCiv().cityMarket;
    expect(back?.startTick).toBe(-40);
    expect(back?.buys).toBe(false);
    expect(normalizeCityMarket(undefined)).toBeUndefined();
    expect(normalizeCityMarket({ startTick: 'x' })).toBeUndefined();
    expect(normalizeCityMarket({ startTick: 5, bought: 'x', goldSpent: Number.NaN })).toEqual(createCityMarket(5));
  });

  it('explains work, shops and buying in the City Budget', () => {
    const { w, civ } = emptyCity(300);
    Object.assign(civ.cityMarket!, { employedPct: 30, spending: 20, shopCapacity: 80 });
    const html = budgetPanelHtml(w);
    expect(html).toContain('Only 30% of workers have a job');
    expect(html).toContain('more shops than customers');
    expect(html).toContain('data-budget-buy');
    w.infiniteMana = true;
    expect(budgetPanelHtml(w)).not.toContain('data-budget-buy');
  });
});

describe('mayor perks', () => {
  it('Tax Dividend and Civic Efficiency are worth about the same in grown cities', () => {
    // Tax and running costs per tick measured in three grown cities (docs/features/city-market.md).
    for (const [tax, cost] of [[28.6, 114.8], [46.5, 171.6], [82, 312]]) {
      const dividend = tax * (MANDATE_PERK_DEFS.tax_dividend.taxMult - 1);
      const efficiency = cost * (1 - MANDATE_PERK_DEFS.civic_efficiency.upkeepMult) + tax * (MANDATE_PERK_DEFS.civic_efficiency.taxMult - 1);
      expect(efficiency / dividend).toBeGreaterThan(0.75);
      expect(efficiency / dividend).toBeLessThan(1.35);
    }
  });
});
