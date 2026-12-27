/**
 * The city market: where a city's gold comes from, and what it can buy.
 * Feature doc: docs/features/city-market.md. Plan: docs/superpowers/plans/2026-12-24-economy-rebalance.md.
 *
 * Why: a test city of 3,800 people with a single market earned 245 gold a tick, because every apartment paid gold just
 * for standing there. 86 % of its workers had no job and it made no difference. It held 283,000 food, nearly all of it
 * carried in by 39 villagers, and had nothing to spend 56,000 gold on because only wood and stone limited it.
 *
 * The loop now: work pays wages, wages pay taxes and are spent in shops, and the city's gold buys the materials it lacks.
 *  - Wages: people without a job pay less tax and spend less (`wageFactor`).
 *  - Shops: together they cannot earn more than people and visitors spend (`shopIncomeMult`).
 *  - Offices and banks: together they serve the city's own people and firms, so towers beyond that stand half empty.
 *  - Factories: earn on the goods somebody buys, in the city or over a road, rail or sea link (`factorySalesMult`).
 *  - Workers: a business that cannot fill its jobs earns less (`staffedShare`).
 *  - Homes: only a small ground rent (`HOME_RENT_SHARE`); the people in them pay through taxes and shops.
 *  - Villagers: what they carry helps a village and hardly shows in a big city (`villagerLoadShare`).
 *  - Trade: `stepCityMarket` buys wood, stone and food the city is short of, and sells food its stores cannot hold.
 *
 * Who: all living cities (player and AI rivals), and not with Infinite Mana, like running costs. It phases in over the same length of
 * time, on its own clock, so a save that already pays full running costs is eased into this too.
 */
import type { CityMarket, Civilization, WorldContext } from '../types.ts';
import { RUNNING_COST_RAMP_TICKS, paysRunningCosts } from './runningCosts.ts';

/** Share of the taxable base (and of spending) that is left when nobody has a job: odd jobs, savings and pensions. */
export const JOBLESS_WAGE_SHARE = 0.4;
/** Gold one resident spends in shops per tick when everyone has work. */
export const SPENDING_PER_RESIDENT = 0.07;
/** Gold one visitor spends in shops per tick (what they pay sights, hotels and rides is counted by tourism.ts). */
export const SPENDING_PER_VISITOR = 0.03;
/** Gold one resident brings the city's offices and banks per tick when everyone has work. */
export const OFFICE_TRADE_PER_RESIDENT = 0.035;
/** Goods a linked city can sell outside, as a share of what it uses itself. A city without a link sells far less. */
export const GOODS_EXPORT_SHARE = 0.5;
export const GOODS_EXPORT_SHARE_UNLINKED = 0.1;
/** Least a factory with no buyers, or a business with no workers, still earns. */
export const SALES_MULT_MIN = 0.2;
/** An empty street of shops still sells a little; a packed one can sell somewhat more than usual. */
export const SHOP_MULT_MIN = 0.2;
export const SHOP_MULT_MAX = 1.25;
/** Share of a home's old flat gold that is still paid, as ground rent. */
export const HOME_RENT_SHARE = 0.2;
/** Residents at which a villager's load counts for half. */
export const VILLAGER_HALF_POP = 60;

/** Gold for one unit bought. Without a road, rail or sea link to the outside, everything costs more. */
export const BUY_PRICE = { wood: 2, stone: 2.5, food: 0.4 } as const;
export const UNLINKED_PRICE_MULT = 1.5;
/** Gold for one unit of surplus food sold: far below the buying price, so nothing can be bought and sold for a profit. */
export const FOOD_SELL_PRICE = 0.05;
/** Share of the food above what the stores hold that spoils each tick after the sale. */
export const FOOD_SPOIL_SHARE = 0.05;
/** The market never spends the last gold: it keeps this many ticks of running costs, and at least this much. */
export const CUSHION_TICKS = 12;
export const CUSHION_MIN_GOLD = 150;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function usesCityMarket(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana'>, civ: Civilization): boolean {
  return paysRunningCosts(ctx, civ);
}

/** 0..1: how much of the market rules apply now. 0 for a dead civ, with Infinite Mana, and before the first tick. */
export function marketRamp(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana' | 'totalTicks'>, civ: Civilization): number {
  if (!civ.cityMarket || !usesCityMarket(ctx, civ)) return 0;
  return clamp((ctx.totalTicks - civ.cityMarket.startTick) / RUNNING_COST_RAMP_TICKS, 0, 1);
}

export function ensureCityMarket(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana' | 'totalTicks'>, civ: Civilization): void {
  if (civ.cityMarket || !usesCityMarket(ctx, civ)) return;
  civ.cityMarket = createCityMarket(ctx.totalTicks);
}

export function createCityMarket(startTick: number): CityMarket {
  return { startTick, buys: true, spending: 0, shopCapacity: 0, employedPct: 100, bought: { wood: 0, stone: 0, food: 0 }, foodSold: 0, foodSpoiled: 0, goldSpent: 0, goldEarned: 0 };
}

/** Share of the workforce that has a job, 0..1; count jobs abroad in `jobs`. Nobody of working age counts as full employment. */
export function employedShare(jobs: number, workforce: number): number {
  return workforce <= 0 ? 1 : clamp(jobs / workforce, 0, 1);
}

/** What people earn compared with a city where everyone works, `JOBLESS_WAGE_SHARE`..1. */
export function wageFactor(jobs: number, workforce: number): number {
  return JOBLESS_WAGE_SHARE + (1 - JOBLESS_WAGE_SHARE) * employedShare(jobs, workforce);
}

/** Gold per tick residents and visitors have to spend in shops. */
export function shopSpending(population: number, wages: number, visitors: number): number {
  return Math.max(0, population) * SPENDING_PER_RESIDENT * wages + Math.max(0, visitors) * SPENDING_PER_VISITOR;
}

/** What each shop earns compared with its normal takings: too few customers for too many shops, or the reverse. */
export function shopIncomeMult(spending: number, capacity: number): number {
  return capacity <= 0 ? 1 : clamp(spending / capacity, SHOP_MULT_MIN, SHOP_MULT_MAX);
}

/** What factories earn when they make more goods than the city and its neighbours buy. */
export function factorySalesMult(produced: number, demanded: number, linked: boolean): number {
  if (produced <= 0) return 1;
  const buyers = Math.max(0, demanded) * (1 + (linked ? GOODS_EXPORT_SHARE : GOODS_EXPORT_SHARE_UNLINKED));
  return clamp(buyers / produced, SALES_MULT_MIN, 1);
}

/** What a business earns with only part of its jobs filled. */
export function staffedShare(jobs: number, workers: number): number {
  return jobs <= 0 ? 1 : clamp(workers / jobs, SALES_MULT_MIN, 1);
}

/** Points the Commercial demand bar moves by: up while customers queue, down once shops outnumber them. */
export function customerPull(m: CityMarket | undefined): number {
  if (!m || m.spending <= 0) return 0;
  if (m.shopCapacity <= 0) return 10;
  return Math.round(clamp((m.spending / m.shopCapacity - 1) * 30, -30, 10));
}

/** Markets the auto-builder should add up to: about 70 % of what customers would pay for (a market sells 2.6 a tick). */
export function wantedMarkets(m: CityMarket | undefined, haveMarkets: number): number {
  if (!m || m.spending * 0.7 <= m.shopCapacity) return 0;
  return haveMarkets + 1;
}

/** How much of a villager's load reaches the stores: all of it in a hamlet, a trickle beside a city's own farms. */
export function villagerLoadShare(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana' | 'totalTicks'>, civ: Civilization): number {
  const ramp = marketRamp(ctx, civ);
  if (ramp === 0) return 1;
  const share = VILLAGER_HALF_POP / (VILLAGER_HALF_POP + Math.max(0, civ.population));
  return 1 - ramp * (1 - share);
}

/** Food the city can keep: what every household stores, plus barns. */
export function foodStoreCap(population: number, granaries: number, warehouses: number): number {
  return Math.round(400 + Math.max(0, population) * 1.5 + granaries * 600 + warehouses * 300);
}

/** Wood and stone the market tops the stores up to. */
export function materialTarget(population: number): number {
  return Math.round(clamp(60 + population * 0.15, 60, 500));
}

/** Most units of wood or stone the market delivers in one tick. */
export function materialsPerTick(population: number): number {
  return clamp(3 + population / 150, 3, 25);
}

export interface MarketInputs {
  granaries: number;
  warehouses: number;
  /** Food people eat per tick. */
  eaten: number;
  /** A road, rail or sea link to the outside world. */
  linked: boolean;
  /** This tick's running costs, for the cushion. */
  billPerTick: number;
  /** Optional regional food/wood/stone price multipliers from `computeRegionalPrices`. */
  priceMults?: { food?: number; wood?: number; stone?: number };
}

/**
 * The market's turn, after the tick's income and bills: sells and spoils food the stores cannot hold, then buys what is
 * short with gold above the cushion, food first. A city in debt buys nothing.
 */
export function stepCityMarket(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana' | 'totalTicks'>, civ: Civilization, inp: MarketInputs): void {
  const m = civ.cityMarket;
  if (!m) return;
  // Cleared first, so a city that switches Infinite Mana on does not keep showing its last purchases.
  m.bought = { wood: 0, stone: 0, food: 0 };
  m.foodSold = 0;
  m.foodSpoiled = 0;
  m.goldSpent = 0;
  m.goldEarned = 0;
  if (!usesCityMarket(ctx, civ)) return;
  const ramp = marketRamp(ctx, civ);

  const pop = Math.max(0, Number.isFinite(civ.population) ? civ.population : 0);
  const storeCap = foodStoreCap(pop, inp.granaries, inp.warehouses);
  const over = civ.food - storeCap;
  if (over > 0) {
    m.foodSold = Math.min(over, 10 + pop * 0.02) * ramp;
    m.goldEarned = m.foodSold * FOOD_SELL_PRICE;
    m.foodSpoiled = (over - m.foodSold) * FOOD_SPOIL_SHARE * ramp;
    civ.food -= m.foodSold + m.foodSpoiled;
    civ.gold += m.goldEarned;
  }

  if (!m.buys) return;
  const price = inp.linked ? 1 : UNLINKED_PRICE_MULT;
  let budget = civ.gold - Math.max(CUSHION_MIN_GOLD, inp.billPerTick * CUSHION_TICKS);
  const buy = (kind: 'food' | 'wood' | 'stone', target: number, most: number): void => {
    const cost = BUY_PRICE[kind] * price * (inp.priceMults?.[kind] ?? 1);
    const qty = Math.min(target - civ[kind], most, budget / cost);
    if (!(qty > 0)) return;
    civ[kind] += qty;
    civ.gold -= qty * cost;
    budget -= qty * cost;
    m.bought[kind] = qty;
    m.goldSpent += qty * cost;
  };
  // Ten ticks of meals in store (never past granary/warehouse storage cap), bought at most twice as fast as eaten.
  buy('food', Math.min(inp.eaten * 10, storeCap), inp.eaten * 2);
  const target = materialTarget(civ.population);
  const most = materialsPerTick(civ.population);
  buy('wood', target, most);
  buy('stone', target, most);
}

/** Validates a saved record. Anything unreadable loads as undefined, which starts the phase-in afresh. */
export function normalizeCityMarket(raw: unknown): CityMarket | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<Record<keyof CityMarket, unknown>>;
  if (typeof r.startTick !== 'number' || !Number.isFinite(r.startTick)) return undefined;
  const num = (v: unknown, hi = 1e6): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, hi) : 0);
  const bought = (r.bought && typeof r.bought === 'object' ? r.bought : {}) as Record<string, unknown>;
  // Last tick's report is kept, so a paused game shows the same budget after a load as before it.
  return {
    startTick: r.startTick,
    buys: r.buys !== false,
    spending: num(r.spending),
    shopCapacity: num(r.shopCapacity),
    employedPct: typeof r.employedPct === 'number' ? num(r.employedPct, 100) : 100,
    bought: { wood: num(bought.wood), stone: num(bought.stone), food: num(bought.food) },
    foodSold: num(r.foodSold),
    foodSpoiled: num(r.foodSpoiled),
    goldSpent: num(r.goldSpent),
    goldEarned: num(r.goldEarned),
  };
}
