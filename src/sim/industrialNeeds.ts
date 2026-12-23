/**
 * What a city's zoned industry should build next (weights only, never validity).
 *
 * `computeIndustrialNeeds` turns food and goods signals into a small per-tick budget: how many more granaries,
 * warehouses and goods makers the city lacks. The zone picker in civAi.ts reads that budget, checks that the lot sits
 * beside something the new building would actually serve (a farm with no granary, an industrial cluster with no
 * warehouse), tilts its odds hard toward the needed building, and spends one from the budget per pick. The need is
 * recomputed every macro tick, so it closes itself as the buildings complete.
 *
 * Only food and goods signals are used, so it works with the supply crises switched off. The warehouse need is the
 * one signal that comes from the freight report, which is empty when supply crises are off, so it is simply 0 then.
 */
import type { Civilization, IndustrialNeeds, Tile, WorldContext } from '../types.ts';
import type { CitySystemsReport } from './citySystems.ts';

/** A granary adds this much food per tick (see computeRawYields in civAi.ts). */
export const GRANARY_FOOD_YIELD = 2.5;
/** The most granaries one tick of zoning may ask for, so a big drag cannot flood the map with them. */
export const MAX_GRANARY_BUDGET = 2;
/**
 * The net food per tick a city wants to keep in hand. A city that clears +3/t has roughly one granary of slack; below
 * it, zoned industry starts adding granaries (a shortfall of 5 asks for 2). The in-game "Tight Food" warning fires at
 * +0.8/t, so this asks a little earlier, before the player sees a warning.
 */
export const FOOD_NET_MARGIN = 3;
/** A stock that lasts at least this many ticks at the current drain counts as a cushion: no new granaries are asked. */
export const FOOD_RUNWAY_TICKS = 80;
/** Goods shortfalls smaller than this (and under 10% of demand) are noise, not a missing workshop. */
export const GOODS_GAP_MIN = 6;
/** One workshop makes about 12 goods, a factory about 21. */
export const GOODS_PER_MAKER = 12;
/** The most extra workshops or factories one tick may ask for. */
export const MAX_GOODS_MAKER_BUDGET = 3;

/** Same food-comfort level the health rule uses (civAi.ts): a stock at or above it is not a shortage. */
function foodComfortStock(pop: number): number {
  return Math.min(120, 18 + pop * 0.4);
}

/**
 * `netFood` is the civ's net food per tick (production minus what the people eat), the same number the economy adds
 * to the stockpile this tick. It is passed in because it is computed by the economy step, not stored on the civ.
 */
export function computeIndustrialNeeds(
  _ctx: WorldContext,
  civ: Civilization,
  sys: CitySystemsReport,
  netFood: number
): IndustrialNeeds {
  // Food: only a city that is short of food now, or draining its stock fast, asks for granaries.
  const drain = Math.max(0, -netFood);
  const runway = drain > 0 ? civ.food / drain : Infinity;
  const cushioned = civ.food >= foodComfortStock(civ.population) && runway >= FOOD_RUNWAY_TICKS;
  const granaries = cushioned
    ? 0
    : Math.min(MAX_GRANARY_BUDGET, Math.ceil(Math.max(0, FOOD_NET_MARGIN - netFood) / GRANARY_FOOD_YIELD));

  // Freight: a jammed freight street somewhere in the city asks for one more warehouse.
  const sc = civ.supplyChainReport;
  const jammed =
    (sc?.jammedFreightCorridors ?? 0) > 0 || Boolean(sc?.districtStatuses?.some((d) => d.cause === 'jammed_road'));
  const warehouses = jammed ? 1 : 0;

  // Goods: demand outrunning domestic output asks for more workshops and factories.
  const domesticProduced = sys.domesticGoodsProduced ?? sys.goodsProduced;
  const gap = sys.goodsDemanded - domesticProduced;
  const goodsMakers =
    gap >= Math.max(GOODS_GAP_MIN, sys.goodsDemanded * 0.1)
      ? Math.min(MAX_GOODS_MAKER_BUDGET, Math.ceil(gap / GOODS_PER_MAKER))
      : 0;

  return { granaries, warehouses, goodsMakers };
}

/** What a lot has around it, within `LOCAL_SCAN_RADIUS`, that a granary or warehouse would serve. */
export interface LocalIndustrySupport {
  /** Finished farms with no granary within `SUPPLY_RADIUS` (the rule evaluateTileUpgradeFactors uses). */
  unsuppliedFarms: number;
  /** Finished industry with no granary, market, warehouse or emporium within `SUPPLY_RADIUS`. */
  unsuppliedIndustry: number;
  /** A train station, seaport or dock close by: a freight node a warehouse would feed. */
  freightNode: boolean;
}

export const LOCAL_SCAN_RADIUS = 4;
export const SUPPLY_RADIUS = 4.5;

const INDUSTRY_NEEDING_SUPPLY = new Set<string>([
  'workshop',
  'forge',
  'factory',
  'mine',
  'lumber_camp',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
  'refinery',
  'coal_mine',
  'oil_derrick',
  'hunting_lodge',
  'titan_foundry',
]);
const FREIGHT_NODES = new Set<string>([
  'train_station',
  'cargo_seaport',
  'cargo_quay',
  'dock',
  'rail_transfer_yard',
  'freight_depot',
  'logistics_hub',
  'warehouse',
]);

/** One bounded scan around a lot (about 360 tiles); the picker calls it only while a need is open. */
export function scanLocalIndustrySupport(ctx: WorldContext, x: number, y: number, civId: number | null): LocalIndustrySupport {
  const out: LocalIndustrySupport = { unsuppliedFarms: 0, unsuppliedIndustry: 0, freightNode: false };
  if (civId === null) return out;
  const reach = Math.ceil(LOCAL_SCAN_RADIUS + SUPPLY_RADIUS);
  const tiles = ctx.tiles;
  const mine = (t: Tile | undefined): t is Tile => Boolean(t) && t!.ownerCivId === civId && t!.buildProgress >= 100;

  // One pass over the wide window: remember where the suppliers are and which tiles want one.
  const granaries: Tile[] = [];
  const hubs: Tile[] = [];
  const farms: Tile[] = [];
  const industry: Tile[] = [];
  for (let dy = -reach; dy <= reach; dy++) {
    const row = tiles[y + dy];
    if (!row) continue;
    for (let dx = -reach; dx <= reach; dx++) {
      const n = row[x + dx];
      if (!mine(n)) continue;
      const st = n.structure;
      if (st === 'granary') {
        granaries.push(n);
        hubs.push(n);
      } else if (
        st === 'market' ||
        st === 'warehouse' ||
        st === 'logistics_hub' ||
        st === 'emporium' ||
        st === 'grocer' ||
        st === 'department_store'
      ) {
        hubs.push(n);
      }
      if (Math.hypot(dx, dy) > LOCAL_SCAN_RADIUS) continue;
      if (st === 'farm') farms.push(n);
      else if (INDUSTRY_NEEDING_SUPPLY.has(st)) industry.push(n);
      else if (FREIGHT_NODES.has(st)) out.freightNode = true;
    }
  }
  const near = (list: Tile[], n: Tile): boolean =>
    list.some((s) => Math.hypot(s.x - n.x, s.y - n.y) <= SUPPLY_RADIUS);
  for (const f of farms) if (!near(granaries, f)) out.unsuppliedFarms++;
  for (const b of industry) if (!near(hubs, b)) out.unsuppliedIndustry++;
  return out;
}
