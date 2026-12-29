/**
 * Running costs: what each living city pays every macro tick to keep its buildings, roads and services going.
 * Plan: docs/superpowers/plans/2026-12-23-running-costs.md. Feature doc: docs/features/running-costs.md.
 *
 * Why: income grows with the city, but the only costs were one-off building prices, so gold piled up and taxes, loans
 * and service funding stopped mattering. A cost that grows with the city keeps gold worth managing.
 *
 * Who pays: all living cities (player and AI rivals), and not with Infinite Mana.
 *
 * Phase-in: costs climb from nothing to full over `RUNNING_COST_RAMP_TICKS`, counted from the first tick a city meets
 * the rule. A new city gets time to earn, and an old save is not hit with a full bill the moment it loads.
 *
 * Short of money: gold stops at 0, the reserve fund pays what it can, and whatever is still unpaid builds up `strain`,
 * which costs mood (`billsMoodPenalty`) until the city pays its way again.
 */
import type { CityBills, Civilization, StructureType, Tile, WorldContext } from '../types.ts';
import { SERVICE_FUNDING_DEFS, fundingPct } from './budget.ts';
import { STRUCTURE_DEFS, getMultiTileSize, getStructureZoneCategory, lotBaseArea } from './constants.ts';
import { serviceKindOf } from './serviceCapacity.ts';

/** Ticks from the first bill to full cost (one pace year, about 2 minutes at 1x). */
export const RUNNING_COST_RAMP_TICKS = 96;
/** Gold per tick for a building = this x sqrt(build price), so a dear landmark costs more to run but not crushingly so. */
export const BUILDING_COST_FACTOR = 0.25;
/** Wood and stone count toward the build price at this share of a gold piece. */
export const MATERIAL_PRICE_SHARE = 0.25;
/** Homes and farms run on less than a workplace of the same price. */
export const HOME_COST_SHARE = 0.35;
export const FARM_COST_SHARE = 0.5;
/** Gold per tick for one tile of road, rail, canal, quay or boardwalk. */
export const ROAD_COST_PER_TILE = 0.1;

/** Strain gained in a tick where nothing could be paid (a part-paid tick gains its unpaid share), and lost in a paid one. */
export const STRAIN_GAIN_PER_TICK = 4;
export const STRAIN_RECOVERY_PER_TICK = 3;
/** Mood points lost at full strain (100). */
export const STRAIN_MAX_MOOD_PENALTY = 15;
/** Least ticks between two "run out of gold" warnings (one pace year): a city hovering around 0 must not flood the news. */
export const BROKE_WARNING_GAP_TICKS = 96;

/** Built things with no bill here: natural or passive ones, and those already billed by their own system. */
const NO_RUNNING_COST: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'ruins',
  'town_hall',
  'wall',
  'gate',
  'mayors_statue', // a civic reward, promised as free to keep
  'sovereign_monument', // permanent late-game sovereign monument paid upfront
  'commemorative_plaza', // permanent City Arc civic reward
  // fuel, reactor and waste bills: sim/utilities/power.ts and waste.ts
  'gas_plant',
  'nuclear_plant',
  'incinerator',
  'plasma_gasifier',
  // hub upkeep: sim/tourism.ts
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'tour_bus_depot',
  'grand_hotel',
]);

/** Built by the stretch, so each tile costs the road rate: a long line must not cost like a street of shops. */
const PER_TILE_COST: ReadonlySet<StructureType> = new Set<StructureType>([
  'road',
  'bridge',
  'drawbridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'canal_footbridge',
  'pedestrian_street',
  'quay',
  'seawall',
  'shore_boardwalk',
  'nature_boardwalk',
  'aqueduct',
  'flood_dam',
  'roundabout',
]);

/** What one civ's finished buildings cost per tick at full cost, by budget line. */
export interface RunningCostTally {
  buildings: number;
  roads: number;
  /** Services up to 100 % funding. */
  services: number;
  /** The part of service funding above 100 %: a choice, so it is never phased in. */
  servicesExtra: number;
}

export function emptyRunningCostTally(): RunningCostTally {
  return { buildings: 0, roads: 0, services: 0, servicesExtra: 0 };
}

/** Lofts are homes, though zoning does not list them as residential. */
function isHome(st: StructureType): boolean {
  return st === 'loft_apartments' || getStructureZoneCategory(st) === 'residential';
}

/** Tiles a kind normally covers, which its build price already pays for. */
function usualArea(st: StructureType): number {
  // Both are priced for a 3x3 lot (engine.ts), which `lotBaseArea` does not know.
  if (st === 'landfill' || st === 'highway_interchange') return 9;
  return lotBaseArea(st);
}

const priceCache = new Map<StructureType, number>();

/** Modest flat per-tick upkeep for modular service building extensions (sim/serviceExtensions.ts). */
const SERVICE_EXTENSION_UPKEEP: Partial<Record<StructureType, number>> = {
  hospital_ambulance_bay: 0.8,
  hospital_research_wing: 1.5,
  hospital_helipad: 1.2,
  school_sports_field: 0.5,
  school_library_annex: 0.7,
  fire_extra_bay: 0.8,
  fire_hazmat_unit: 1.3,
  landfill_sorting_plant: 1.1,
};

/** Gold per tick one level-1, one-tile building of a kind costs to run (0 for roads, services and exempt kinds). */
export function baseRunningCost(st: StructureType): number {
  let v = priceCache.get(st);
  if (v !== undefined) return v;
  const extUpkeep = SERVICE_EXTENSION_UPKEEP[st];
  if (extUpkeep !== undefined) {
    priceCache.set(st, extUpkeep);
    return extUpkeep;
  }
  const def = STRUCTURE_DEFS[st];
  if (!def || PER_TILE_COST.has(st) || st === 'park' || NO_RUNNING_COST.has(st) || serviceKindOf(st)) v = 0;
  else {
    const price = def.goldCost + (def.woodCost + def.stoneCost) * MATERIAL_PRICE_SHARE;
    const zCat = getStructureZoneCategory(st);
    const share = st === 'farm' ? FARM_COST_SHARE : zCat === 'mixed' ? 0.65 : isHome(st) ? HOME_COST_SHARE : 1;
    v = BUILDING_COST_FACTOR * Math.sqrt(Math.max(0, price)) * share;
  }
  priceCache.set(st, v);
  return v;
}

function addService(into: RunningCostTally, perUnit: number, pct: number): void {
  into.services += (perUnit * Math.min(100, pct)) / 100;
  into.servicesExtra += (perUnit * Math.max(0, pct - 100)) / 100;
}

/** Adds one building (its origin tile) to the tally. Unfinished buildings cost nothing; callers skip closed ones. */
export function addTileRunningCost(into: RunningCostTally, civ: Civilization | undefined, t: Tile): void {
  if (t.buildProgress < 100) return;
  const st = t.structure;
  if (PER_TILE_COST.has(st)) {
    into.roads += ROAD_COST_PER_TILE;
    return;
  }
  const service = st === 'park' ? 'parks' : serviceKindOf(st);
  if (service) {
    addService(into, SERVICE_FUNDING_DEFS[service].upkeepPerUnit, fundingPct(civ, service));
    return;
  }
  const base = baseRunningCost(st);
  if (base === 0) return;
  // Bigger than its usual footprint costs more. A landmark's price already covers its whole footprint, so size alone
  // must not multiply it.
  const { w, h } = getMultiTileSize(t);
  const ratio = Math.max(1, (w * h) / usualArea(st));
  into.buildings += base * (1 + (ratio - 1) * 0.72) * (1 + 0.35 * ((t.level || 1) - 1));
}

/**
 * Transit is paid per line, like its funding slider: stops, track and staff. What the vehicles cost to drive, less
 * fares, is a separate figure already inside the city's income (`transitNet` in civAi.ts).
 */
export function addTransitRunningCost(into: RunningCostTally, ctx: Pick<WorldContext, 'transitLines'>, civ: Civilization): void {
  for (const l of ctx.transitLines ?? []) {
    if (l.civId !== civ.id || l.mode === 'ferry' || l.mode === 'freight_rail' || l.mode === 'tour_bus') continue;
    addService(into, SERVICE_FUNDING_DEFS.transit.upkeepPerUnit, fundingPct(civ, 'transit'));
  }
}

export function paysRunningCosts(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana'>, civ: Civilization): boolean {
  return civ.isAlive && !ctx.infiniteMana;
}

/** 0..1: how much of the full cost applies now. 0 before the first bill. */
export function runningCostRamp(bills: CityBills | undefined, totalTicks: number): number {
  if (!bills) return 0;
  return Math.max(0, Math.min(1, (totalTicks - bills.startTick) / RUNNING_COST_RAMP_TICKS));
}

/** This tick's bill, after the phase-in. `upkeepMult` is what the mayor's mandate takes off it (sim/mayor.ts). */
export function runningCostsNow(
  tally: RunningCostTally,
  ramp: number,
  upkeepMult = 1
): { buildings: number; roads: number; services: number; total: number } {
  const buildings = tally.buildings * ramp * upkeepMult;
  const roads = tally.roads * ramp * upkeepMult;
  const services = (tally.services * ramp + tally.servicesExtra) * upkeepMult;
  return { buildings, roads, services, total: buildings + roads + services };
}

/** Starts the phase-in clock the first time a paying city is seen. */
export function ensureCityBills(ctx: Pick<WorldContext, 'chosenCivId' | 'infiniteMana' | 'totalTicks'>, civ: Civilization): void {
  if (civ.cityBills || !paysRunningCosts(ctx, civ)) return;
  civ.cityBills = { startTick: ctx.totalTicks, strain: 0, income: 0, buildings: 0, roads: 0 };
}

/**
 * Settles the tick after income (net of the bill) was added: covers a shortfall from the reserve, stops gold at 0, and
 * moves the strain. Warns when the city first cannot pay, then at most once per `BROKE_WARNING_GAP_TICKS`.
 */
export function settleCityBills(
  ctx: Pick<WorldContext, 'addChronicle' | 'totalTicks'> & { chosenCivId?: number },
  civ: Civilization,
  bill: { buildings: number; roads: number; total: number },
  netGold: number
): void {
  const bills = civ.cityBills;
  if (!bills) return;
  bills.buildings = bill.buildings;
  bills.roads = bill.roads;
  bills.income = netGold + bill.total;
  if (civ.gold < 0) {
    const draw = Math.min(Math.max(0, civ.reserveFundGold ?? 0), -civ.gold);
    if (draw > 0) {
      civ.reserveFundGold = Number(((civ.reserveFundGold ?? 0) - draw).toFixed(2));
      civ.gold += draw;
    }
  }
  if (civ.gold < -0.005) {
    const unpaidShare = Math.min(1, -civ.gold / Math.max(1, bill.total));
    if (
      (ctx.chosenCivId === undefined || civ.id === ctx.chosenCivId) &&
      (bills.warnedTick === undefined || ctx.totalTicks - bills.warnedTick >= BROKE_WARNING_GAP_TICKS)
    ) {
      bills.warnedTick = ctx.totalTicks;
      ctx.addChronicle(
        `${civ.name} has run out of gold and cannot pay its bills. Raise taxes, cut service funding, switch off ordinances or add shops before people lose patience.`,
        'urgent',
        civ.capital ?? undefined
      );
    }
    bills.strain = Math.min(100, bills.strain + STRAIN_GAIN_PER_TICK * unpaidShare);
  } else {
    bills.strain = Math.max(0, bills.strain - STRAIN_RECOVERY_PER_TICK);
  }
  civ.gold = Math.max(0, civ.gold);
}

/** Mood points unpaid bills cost now (0..STRAIN_MAX_MOOD_PENALTY). */
export function billsMoodPenalty(bills: CityBills | undefined): number {
  return bills ? Math.round((bills.strain / 100) * STRAIN_MAX_MOOD_PENALTY) : 0;
}

/** Validates a saved record. Anything unreadable loads as undefined, which starts the phase-in afresh. */
export function normalizeCityBills(raw: unknown): CityBills | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<Record<keyof CityBills, unknown>>;
  const num = (v: unknown, lo: number, hi: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0;
  if (typeof r.startTick !== 'number' || !Number.isFinite(r.startTick)) return undefined;
  return {
    startTick: r.startTick,
    strain: num(r.strain, 0, 100),
    income: num(r.income, -1e9, 1e9),
    buildings: num(r.buildings, 0, 1e9),
    roads: num(r.roads, 0, 1e9),
    ...(typeof r.warnedTick === 'number' && Number.isFinite(r.warnedTick) ? { warnedTick: r.warnedTick } : {}),
  };
}
