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
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { MANDATE_PERK_DEFS } from '../sim/mayor.ts';
import { RUNNING_COST_RAMP_TICKS } from '../sim/runningCosts.ts';
import { stampStructure } from '../sim/stampStructure.ts';
import { foodChipTitle, foodNetWithSources, foodStoresFull } from '../ui/fishGameDisplay.ts';
import { displayedGoldRate, goldRateTooltip } from '../ui/coalDisplay.ts';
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

  it('in the game: commuters from a neighbour count as staff, and residents working abroad as employed', () => {
    const { w, civ } = emptyCity(100);
    row(w, 'market', 5, 50);
    w.stepWorldTick();
    const sys = evaluateCitySystems(w).get(civ.id)!;
    const income = (jobs: number, abroad: number, pool: number): number =>
      computeEconomyBreakdown(w, civ, {
        ...sys,
        jobsAvailable: jobs,
        crossCivLabor: { ...sys.crossCivLabor!, residentsWorkingAbroad: abroad, sharedLaborPool: pool },
      }).goldPerTick;
    const crowded = sys.workforce * 2;
    expect(income(crowded, 0, crowded)).toBeGreaterThan(income(crowded, 0, sys.workforce));
    expect(income(0, sys.workforce, sys.workforce)).toBeGreaterThan(income(0, 0, sys.workforce));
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
    // A hamlet without a single shop has customers, not "more shops than customers"
    expect(customerPull({ ...m, spending: 0.3, shopCapacity: 0 })).toBeGreaterThan(0);
    expect(wantedMarkets({ ...m, spending: 100, shopCapacity: 20 }, 3)).toBe(4);
    expect(wantedMarkets({ ...m, spending: 20, shopCapacity: 100 }, 3)).toBe(0);
  });
});

describe('villagers', () => {
  it('feed a hamlet and hardly show in a city, for rivals too; Infinite Mana and dead civs are untouched', () => {
    const { ctx, civ } = fakeCity({ population: 0 });
    expect(villagerLoadShare(ctx, civ)).toBe(1);
    civ.population = 3000;
    expect(villagerLoadShare(ctx, civ)).toBeLessThan(0.05);
    expect(villagerLoadShare({ ...ctx, chosenCivId: 2 }, civ)).toBeLessThan(0.05);
    expect(villagerLoadShare({ ...ctx, infiniteMana: true }, civ)).toBe(1);
    expect(villagerLoadShare(ctx, { ...civ, isAlive: false })).toBe(1);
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
  it('phases in for all living civs, and stops for Infinite Mana or dead civs', () => {
    const { ctx, civ } = fakeCity();
    expect(marketRamp({ ...ctx, totalTicks: 0 }, civ)).toBe(0);
    expect(marketRamp({ ...ctx, totalTicks: RUNNING_COST_RAMP_TICKS / 2 }, civ)).toBeCloseTo(0.5);
    expect(marketRamp(ctx, civ)).toBe(1);
    expect(marketRamp({ ...ctx, chosenCivId: 2 }, civ)).toBe(1);
    expect(marketRamp({ ...ctx, infiniteMana: true }, civ)).toBe(0);
    expect(marketRamp(ctx, { ...civ, isAlive: false })).toBe(0);
    const w = new WorldState('living_pantheon', 7, false);
    w.infiniteMana = false;
    w.stepWorldTick();
    for (const c of w.civs) expect(Boolean(c.cityMarket), c.name).toBe(c.isAlive);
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

  it('shows the same budget and rates right after a load as before the save', () => {
    const { w, civ } = emptyCity(300);
    row(w, 'market', 40, 50);
    civ.gold = 5000;
    w.stepWorldTick();
    w.stepWorldTick();
    const back = WorldState.deserialize(w.serialize());
    expect(back.getChosenCiv().cityMarket).toEqual(civ.cityMarket);
    const trade = (x: WorldState): string => budgetPanelHtml(x).split('Work, shops and trade')[1].split('Service funding')[0];
    expect(trade(back)).toBe(trade(w));
  });

  it('the food rate in the top bar follows what the stores really do', () => {
    const { w, civ } = emptyCity(1000);
    civ.gold = 5000;
    const rateMatches = (food: number): number => {
      civ.food = food;
      w.stepWorldTick();
      const before = civ.food;
      const econ = computeEconomyBreakdown(w, civ);
      w.stepWorldTick();
      const real = civ.food - before;
      const shown = foodNetWithSources(econ);
      expect(Math.sign(shown)).toBe(Math.sign(real));
      expect(Math.abs(shown - real)).toBeLessThan(Math.max(5, Math.abs(real) * 0.2));
      return shown;
    };
    expect(rateMatches(20_000)).toBeLessThan(-500); // full stores
    expect(foodChipTitle(computeEconomyBreakdown(w, civ), 0, 0)).toContain('Stores are full: sold');
  });

  it('the food, wood and stone rates include what the market bought', () => {
    const { w, civ } = emptyCity(2000);
    civ.gold = 50_000;
    civ.food = 30;
    civ.wood = civ.stone = 0;
    w.stepWorldTick();
    civ.population = 2000; // nobody has a home here, so many left during the tick
    const econ = computeEconomyBreakdown(w, civ);
    const m = civ.cityMarket!;
    expect(m.bought.food).toBeGreaterThan(5);
    expect(foodNetWithSources(econ) - econ.netFoodPerTick).toBeCloseTo(m.bought.food, 0);
    expect(econ.marketWoodPerTick).toBeCloseTo(m.bought.wood, 0);
    expect(econ.marketStonePerTick).toBeCloseTo(m.bought.stone, 0);
    expect(econ.marketWoodPerTick).toBeGreaterThan(1);
    expect(econ.marketGoldPerTick).toBeCloseTo(-m.goldSpent, 0);
    const card = computeCityAttractiveness(w, civ, econ).recommendations.find((r) => r.id === 'food');
    expect(card?.headline).toContain('Farms Fall Short');
    expect(card?.detail).toContain('buying');
  });

  it('full stores raise no food warning, however fast the surplus goes', () => {
    const { w, civ } = emptyCity(1000);
    civ.food = 20_000;
    w.stepWorldTick();
    civ.population = 1000;
    const econ = computeEconomyBreakdown(w, civ);
    expect(econ.netFoodPerTick).toBeLessThan(0); // the farms alone do fall short
    expect(foodNetWithSources(econ)).toBeLessThan(0);
    expect(foodStoresFull(econ)).toBe(true);
    expect(computeCityAttractiveness(w, civ, econ).recommendations.some((r) => r.id === 'food')).toBe(false);
  });

  it('residents who work in a neighbouring city pay tax as employed', () => {
    const w = new WorldState('living_pantheon', 7, false);
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    const other = w.civs.find((c) => c.id !== civ.id && c.isAlive)!;
    for (let y = 40; y < 90; y++) {
      for (let x = 40; x < 90; x++) {
        const ownerCivId = x < 60 ? civ.id : other.id;
        Object.assign(w.tiles[y][x], { structure: y === 60 ? 'road' : 'none', terrain: 'grass', elevation: 1, ownerCivId, onFire: 0, resourceNode: 'none', buildProgress: 100 });
      }
    }
    for (let i = 0; i < 25; i++) stampStructure(w, 'factory', 62 + (i % 9) * 3, 62 + Math.floor(i / 9) * 4);
    for (let i = 0; i < 36; i++) stampStructure(w, 'apartment', 41 + (i % 9) * 2, 42 + Math.floor(i / 9) * 2);
    civ.population = 800;
    other.population = 0;
    civ.cityMarket = createCityMarket(w.totalTicks - RUNNING_COST_RAMP_TICKS);
    const at = (relation: 'neutral' | 'war') => {
      civ.relations[other.id] = other.relations[civ.id] = relation;
      return evaluateCitySystems(w).get(civ.id)!;
    };
    const closed = at('war');
    const open = at('neutral');
    expect(closed.crossCivLabor!.residentsWorkingAbroad).toBe(0);
    expect(open.crossCivLabor!.residentsWorkingAbroad).toBeGreaterThan(20);
    expect(open.taxGoldPerTick).toBeGreaterThan(closed.taxGoldPerTick);
    // One tick with the border open: the budget's "% in work" counts them too
    const report = (relation: 'neutral' | 'war'): number => {
      at(relation);
      civ.population = 800;
      other.population = 0;
      w.stepWorldTick();
      return civ.cityMarket!.employedPct;
    };
    expect(report('war')).toBeLessThan(report('neutral'));
  });

  it('forgets its last purchases once Infinite Mana is on', () => {
    const { ctx, civ } = fakeCity();
    stepCityMarket(ctx, civ, inputs);
    expect(civ.cityMarket!.goldSpent).toBeGreaterThan(0);
    stepCityMarket({ ...ctx, infiniteMana: true }, civ, inputs);
    expect(civ.cityMarket!.goldSpent).toBe(0);
  });

  it('words the gold tooltip without doubled full stops', () => {
    const econ = { goldPerTick: 10, coalSalesGoldPerTick: 0, runningCostsPerTick: 3, marketGoldPerTick: -4 };
    expect(displayedGoldRate(econ)).toBe(6);
    expect(goldRateTooltip(econ)).not.toContain('..');
  });

  it('says what a crowded shop street really earns, floor and phase-in included', () => {
    const { w, civ } = emptyCity(60);
    Object.assign(civ.cityMarket!, { spending: 4, shopCapacity: 100 });
    expect(budgetPanelHtml(w)).toContain('about 20% of its normal takings');
    civ.cityMarket!.startTick = w.totalTicks;
    expect(budgetPanelHtml(w)).toContain('about 100% of its normal takings, on the way down to 20%');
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
