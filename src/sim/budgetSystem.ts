/**
 * City budget, world side (the rules are pure in `budget.ts`): counts each civ's service buildings, charges the
 * funding sliders' budget line every tick, applies the slow effects (sickness from an underfunded health service,
 * express transit pruning, dry parks) and builds the budget panel's monthly projection.
 *
 * Cost: `stepBudgetTick` does nothing for a civ without funding sliders (every AI civ, and the player until the
 * sliders are first moved). The gold itself is charged by the running costs in the civ step (runningCosts.ts).
 * Building counts are refreshed from a slice of
 * BUDGET_SCAN_ROWS_PER_TICK rows per tick (a full pass every MAP_SIZE / 16 ticks); the very first request does one
 * full scan. Parks are repainted (markTileDirty) only when the dryness step changes.
 */
import type { Civilization, ServiceFundingId, Tile, WorldContext } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import {
  SERVICE_FUNDING_IDS,
  type ServiceBuildingCounts,
  emptyServiceCounts,
  expressExtraVehicles,
  fundingCostPerTick,
  fundingNotes,
  fundingPct,
  parkDrynessBucket,
  serviceLineCost,
  setKnownServiceCounts,
  setParkDrynessBucket,
  FUNDING_LOW_PCT,
} from './budget.ts';
import { paceMonthTicks } from './calendar.ts';
import { paysRunningCosts, runningCostRamp } from './runningCosts.ts';
import { getMayorMandateModifiers } from './mayor.ts';
import { isMultiTilePrimary } from './constants.ts';
import { serviceKindOf } from './serviceCapacity.ts';
import { MAX_TRANSIT_FLEET } from './transitEconomics.ts';

export const BUDGET_SCAN_ROWS_PER_TICK = 16;
/** Kept for old imports; the sickness drain now runs every tick (see SICKNESS_MAX_DRAIN_PER_TICK). */
export const SICKNESS_INTERVAL_TICKS = 10;
export const SICKNESS_HEALTH_FLOOR = 30;
/**
 * [review-fix] Health funding below FUNDING_LOW_PCT (with a hospital) takes this many civic health points every tick at
 * 0 % (scaled down linearly to 0 at 50 %). civAi relaxes civ.health halfway toward its target each tick, so a steady
 * drain d holds health about 2 x d below where it would be (12 points at 0 %, 6 at 25 %) instead of washing out the way
 * the old 1-point-per-10-ticks step did. Never below SICKNESS_HEALTH_FLOOR.
 */
export const SICKNESS_MAX_DRAIN_PER_TICK = 6;

/** Civic health points the Health slider drains per tick at a funding level (0 at 50 % or more). */
export function sicknessDrainPerTick(healthPct: number): number {
  if (healthPct >= FUNDING_LOW_PCT) return 0;
  return Math.round((SICKNESS_MAX_DRAIN_PER_TICK * (FUNDING_LOW_PCT - Math.max(0, healthPct))) / FUNDING_LOW_PCT);
}

interface BudgetRuntime {
  tiles: Tile[][] | null;
  row: number;
  pending: Map<number, ServiceBuildingCounts>;
  counts: Map<number, ServiceBuildingCounts> | null;
  lastCost: Map<number, number>;
}

const RUNTIME = new WeakMap<object, BudgetRuntime>();

function runtimeOf(ctx: WorldContext): BudgetRuntime {
  let rt = RUNTIME.get(ctx);
  if (!rt || rt.tiles !== ctx.tiles) {
    rt = { tiles: ctx.tiles, row: 0, pending: new Map(), counts: null, lastCost: new Map() };
    RUNTIME.set(ctx, rt);
  }
  return rt;
}

/** Which funding slider a building answers to (null for everything else). Transit is counted per line, not per tile. */
export function fundingIdForStructure(t: Pick<Tile, 'structure'>): ServiceFundingId | null {
  if (t.structure === 'park') return 'parks';
  const kind = serviceKindOf(t.structure);
  return kind;
}

function scanRows(ctx: WorldContext, y0: number, y1: number, into: Map<number, ServiceBuildingCounts>): void {
  for (let y = y0; y < y1; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === null || t.buildProgress < 100 || t.structure === 'none') continue;
      const id = fundingIdForStructure(t);
      if (!id || !isMultiTilePrimary(t)) continue;
      let c = into.get(t.ownerCivId);
      if (!c) into.set(t.ownerCivId, (c = emptyServiceCounts()));
      c[id]++;
    }
  }
}

/** Service buildings of a civ for the funding line (transit = the civ's bus, tram and rail lines). */
export function getServiceBuildingCounts(ctx: WorldContext, civId: number): ServiceBuildingCounts {
  const rt = runtimeOf(ctx);
  if (!rt.counts) {
    const all = new Map<number, ServiceBuildingCounts>();
    scanRows(ctx, 0, MAP_SIZE, all);
    rt.counts = all;
  }
  const c = { ...(rt.counts.get(civId) ?? emptyServiceCounts()) };
  c.transit = 0;
  for (const l of ctx.transitLines ?? []) {
    if (l.civId === civId && l.mode !== 'ferry' && l.mode !== 'freight_rail' && l.mode !== 'tour_bus') c.transit++;
  }
  // [review-fix] remember them for the happiness needs (budget.ts applyBudgetToNeeds scales by them)
  const civ = ctx.getCiv(civId);
  if (civ) setKnownServiceCounts(civ, c);
  return c;
}

/** Gold the funding line charged a civ last tick; 0 before the first tick or without sliders. */
export function getLastFundingCost(ctx: WorldContext, civId: number): number {
  return RUNTIME.get(ctx)?.lastCost.get(civId) ?? 0;
}

function advanceCountScan(ctx: WorldContext, rt: BudgetRuntime): void {
  if (!rt.counts) {
    getServiceBuildingCounts(ctx, -1);
    return;
  }
  const y0 = rt.row;
  const y1 = Math.min(MAP_SIZE, y0 + BUDGET_SCAN_ROWS_PER_TICK);
  scanRows(ctx, y0, y1, rt.pending);
  rt.row = y1 >= MAP_SIZE ? 0 : y1;
  if (rt.row === 0) {
    rt.counts = rt.pending;
    rt.pending = new Map();
  }
}

/** Removes express vehicles (above the line's own fleet) once Transit funding drops below the express level. */
function pruneExpressVehicles(ctx: WorldContext, civ: Civilization): void {
  if (ctx.totalTicks % 8 !== 0) return;
  for (const line of ctx.transitLines ?? []) {
    if (line.civId !== civ.id || (line.mode !== 'bus' && line.mode !== 'tram')) continue;
    const allowed = Math.max(1, Math.min(MAX_TRANSIT_FLEET, line.fleetSize ?? 1)) + expressExtraVehicles(civ, line.mode);
    const role = line.mode;
    let seen = 0;
    for (let i = 0; i < ctx.units.length; i++) {
      const u = ctx.units[i];
      if (u.civId !== civ.id || u.role !== role || u.lineId !== line.id) continue;
      seen++;
      if (seen > allowed) {
        ctx.units.splice(i, 1);
        i--;
      }
    }
  }
}

function repaintParks(ctx: WorldContext, civId: number): void {
  if (!ctx.markTileDirty) return;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === civId && t.structure === 'park') ctx.markTileDirty(x, y);
    }
  }
}

/**
 * Macro-tick hook (engine.ts stepWorldTick): charges the funding line and applies its slow effects. A no-op for every
 * civ without funding sliders, except that the chosen civ's park look is kept in step (and cleared on a new game).
 */
export function stepBudgetTick(ctx: WorldContext): void {
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (chosen) {
    const bucket = chosen.serviceFunding ? parkDrynessBucket(fundingPct(chosen, 'parks')) : 0;
    if (setParkDrynessBucket(chosen.id, bucket)) repaintParks(ctx, chosen.id);
  }
  // The player's service buildings are counted even without sliders: they are billed at 100 % and the panel shows it.
  let any = !!chosen && paysRunningCosts(ctx, chosen);
  for (const c of ctx.civs) if (c.isAlive && c.serviceFunding) any = true;
  if (!any) return;
  const rt = runtimeOf(ctx);
  advanceCountScan(ctx, rt);
  for (const civ of ctx.civs) {
    if (!civ.isAlive || !civ.serviceFunding) continue;
    const counts = getServiceBuildingCounts(ctx, civ.id);
    // The player's services are paid in full with the other running costs (sim/runningCosts.ts). Anyone else only pays
    // for funding above 100 %: below it there is no bill to save on, so a cut must not hand out gold.
    const cost = paysRunningCosts(ctx, civ) ? 0 : Math.max(0, fundingCostPerTick(civ.serviceFunding, counts));
    rt.lastCost.set(civ.id, cost);
    if (cost !== 0 && !ctx.infiniteMana) civ.gold = Math.max(0, Number((civ.gold - cost).toFixed(2)));
    // [review-fix] steady drain every tick (see SICKNESS_MAX_DRAIN_PER_TICK) so the effect survives civAi's smoothing
    const drain = counts.health > 0 ? sicknessDrainPerTick(fundingPct(civ, 'health')) : 0;
    if (drain > 0 && civ.health > SICKNESS_HEALTH_FLOOR) {
      civ.health = Math.max(SICKNESS_HEALTH_FLOOR, civ.health - drain);
    }
    if (civ.id === ctx.chosenCivId) pruneExpressVehicles(ctx, civ);
  }
}

export interface BudgetServiceLine {
  id: ServiceFundingId;
  pct: number;
  buildings: number;
  /** Gold per month this service costs at its funding, with the phase-in of running costs. */
  costPerMonth: number;
}

export interface BudgetProjection {
  ticksPerMonth: number;
  /** Tax income per month (all sectors, after the collection curve). */
  taxPerMonth: number;
  /** Everything else the city earns: shops, homes, trade, tourism (0 until the first billed tick). */
  otherIncomePerMonth: number;
  /** Gold earned by boats, ferries, buses, trains, vans, traders and trucks per month. */
  unitTripsPerMonth: number;
  /** Parking fee revenue earned from priced districts and parking garages per month. */
  parkingPerMonth: number;
  /** Running costs of buildings and of roads. */
  buildingsPerMonth: number;
  roadsPerMonth: number;
  /** What the six services cost at their funding. */
  fundingPerMonth: number;
  /** Fuel and upkeep of gas, nuclear, fusion and waste-burning plants per month. */
  utilityFuelPerMonth: number;
  /** Ordinances and department budgets per month. */
  upkeepPerMonth: number;
  /** Bond installments per month. */
  bondsPerMonth: number;
  /** Surplus food sold, and materials and food bought, by the city market (sim/cityMarket.ts). */
  marketSalesPerMonth: number;
  marketBuysPerMonth: number;
  /** All income minus every cost above. */
  netPerMonth: number;
  lines: BudgetServiceLine[];
  notes: string[];
}

/** The budget panel's monthly numbers for a civ, from the last city report (`sys`) and the building counts. */
export function computeBudgetProjection(
  ctx: WorldContext,
  civ: Civilization,
  sys: { taxGoldPerTick: number; ordinanceUpkeepPerTick: number } | undefined
): BudgetProjection {
  const ticksPerMonth = paceMonthTicks(ctx.paceYearTicks || 96);
  const counts = getServiceBuildingCounts(ctx, civ.id);
  const perTick = {
    tax: sys?.taxGoldPerTick ?? 0,
    upkeep: sys?.ordinanceUpkeepPerTick ?? 0,
    bonds: (civ.bonds ?? []).reduce((s, b) => s + (b.remainingTicks > 0 ? b.paymentPerTick : 0), 0),
  };
  const m = (v: number): number => Math.round(v * ticksPerMonth);
  const pays = paysRunningCosts(ctx, civ);
  const ramp = pays ? runningCostRamp(civ.cityBills, ctx.totalTicks) : 0;
  // The part up to 100 % is phased in; the part above it is a choice and is charged in full.
  const upkeepMult = getMayorMandateModifiers(civ).upkeepMult; // the tick's bill takes it off too
  const serviceCost = (id: ServiceFundingId): number => {
    const pct = fundingPct(civ, id);
    const normal = serviceLineCost(id, Math.min(100, pct), counts[id]);
    return pays ? (normal * ramp + (serviceLineCost(id, pct, counts[id]) - normal)) * upkeepMult : 0;
  };
  const lines = SERVICE_FUNDING_IDS.map((id) => ({
    id,
    pct: fundingPct(civ, id),
    buildings: counts[id],
    costPerMonth: m(serviceCost(id)),
  }));
  const taxPerMonth = m(perTick.tax);
  const fundingPerMonth = lines.reduce((s, l) => s + l.costPerMonth, 0);
  const bills = pays ? civ.cityBills : undefined;
  const buildingsPerMonth = m(bills?.buildings ?? 0);
  const roadsPerMonth = m(bills?.roads ?? 0);
  // `income` is what the last tick earned with ordinances already taken out, so add those back to show them on their own.
  const otherIncomePerMonth = bills ? m(bills.income + perTick.upkeep - perTick.tax) : 0;
  const unitTripsPerMonth = pays ? m(civ.unitGoldPerTick ?? 0) : 0;
  const parkingPerMonth = pays
    ? m(Math.min(45, (civ.commuteStats?.parkingRevenueGold ?? 0) * 0.4))
    : 0;
  const utilityFuelPerMonth = pays ? m(civ.utilityLedger?.power.fuelGoldPerTick ?? 0) : 0;
  const marketSalesPerMonth = pays ? m(civ.cityMarket?.goldEarned ?? 0) : 0;
  const marketBuysPerMonth = pays ? m(civ.cityMarket?.goldSpent ?? 0) : 0;
  const upkeepPerMonth = m(perTick.upkeep);
  const bondsPerMonth = m(perTick.bonds);
  return {
    ticksPerMonth,
    taxPerMonth,
    otherIncomePerMonth,
    unitTripsPerMonth,
    parkingPerMonth,
    buildingsPerMonth,
    roadsPerMonth,
    fundingPerMonth,
    utilityFuelPerMonth,
    upkeepPerMonth,
    bondsPerMonth,
    marketSalesPerMonth,
    marketBuysPerMonth,
    netPerMonth:
      taxPerMonth +
      otherIncomePerMonth +
      unitTripsPerMonth +
      marketSalesPerMonth -
      marketBuysPerMonth -
      buildingsPerMonth -
      roadsPerMonth -
      fundingPerMonth -
      utilityFuelPerMonth -
      upkeepPerMonth -
      bondsPerMonth,
    lines,
    notes: fundingNotes(civ, counts),
  };
}
