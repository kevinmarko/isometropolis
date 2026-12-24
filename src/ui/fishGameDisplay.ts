/**
 * What the player reads about fishing and hunting: the Food chip (net rate plus what boats and hunters land, and the
 * tooltip lines that name each), the inspector lines for a fish shoal, a Harbor Dock and a Hunting Lodge, and the colour a
 * shoal gets on the Resources map layer. Pure functions of their arguments, so hud.ts stays a thin caller and the rules are
 * testable without a page (fishGameHud.test.ts drives the real HUD as well).
 *
 * Nothing needs fish or game: there is no stockpile and no chip of its own. The two rates are what the player's boats and
 * hunters have landed lately (smoothed, per tick); they are 0 right after a load, so the chip never shows more than has
 * actually come in. With both at 0 the chip and its tooltip read exactly as they did before fish and game existed.
 * [feat-resource-deposits-fish-game]
 */
import type { EconomyBreakdown } from '../sim/civAi.ts';
import { FISH_MIN_CATCH, FISH_TILE_FULL, fishStock, isFishShoal } from '../sim/fishing.ts';
import type { Tile } from '../types.ts';

/** What the Food chip needs from the economy: the net rate it always showed, and the two new ones. */
type MarketFood = Partial<Pick<EconomyBreakdown, 'marketFoodBoughtPerTick' | 'marketFoodSoldPerTick' | 'marketFoodSpoiledPerTick'>>;
type FoodRates = Pick<EconomyBreakdown, 'netFoodPerTick' | 'fishingPerTick' | 'huntingPerTick'> & MarketFood;
type FoodTitleEconomy = FoodRates & Pick<EconomyBreakdown, 'foodPerTick' | 'foodConsumedPerTick'>;

/** A landed rate the chip may add: a real number above 0, else nothing (a damaged or negative rate counts as 0). */
function landed(rate: number | undefined): number {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/** A count the tooltip may print: a whole number, never negative, never NaN. */
function whole(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * The rate the Food chip shows: the net rate of the buildings plus what boats and hunters are landing. With nothing landed
 * it is the net rate itself, untouched. The sum is held to one decimal, like the net rate, so a sum that is really zero
 * never reads as a loss.
 */
export function foodNetWithSources(econ: FoodRates): number {
  const fishing = landed(econ.fishingPerTick);
  const hunting = landed(econ.huntingPerTick);
  const market = landed(econ.marketFoodBoughtPerTick) - landed(econ.marketFoodSoldPerTick) - landed(econ.marketFoodSpoiledPerTick);
  if (fishing === 0 && hunting === 0 && market === 0) return econ.netFoodPerTick;
  return Math.round((econ.netFoodPerTick + fishing + hunting + market) * 10) / 10 || 0;
}

/** True while the market sells food or lets it spoil: the stores are full, so a falling stock is no shortage. */
export function foodStoresFull(econ: MarketFood): boolean {
  return landed(econ.marketFoodSoldPerTick) > 0 || landed(econ.marketFoodSpoiledPerTick) > 0;
}

/** Tooltip lines for what the city market did with food last tick (sim/cityMarket.ts). None when it did nothing. */
export function foodMarketLines(econ: MarketFood): string[] {
  const lines: string[] = [];
  const bought = landed(econ.marketFoodBoughtPerTick);
  const sold = landed(econ.marketFoodSoldPerTick);
  const spoiled = landed(econ.marketFoodSpoiledPerTick);
  if (bought > 0) lines.push(`Bought +${bought.toFixed(1)}/t`);
  if (sold > 0 || spoiled > 0) lines.push(`Stores are full: sold -${sold.toFixed(1)}/t, spoiled -${spoiled.toFixed(1)}/t. Granaries keep more.`);
  return lines;
}

/**
 * The tooltip's extra lines, one for each source that is landing food: "Fishing +0.8/t (2 docks near shoals)",
 * "Hunting +0.4/t (2 lodges)". None when the rate is 0. The counts are worked out by the caller, and only when a line
 * will actually be shown.
 */
export function foodSourceLines(
  econ: Pick<EconomyBreakdown, 'fishingPerTick' | 'huntingPerTick'>,
  docksNearShoals: number,
  lodges: number
): string[] {
  const lines: string[] = [];
  const fishing = landed(econ.fishingPerTick);
  const hunting = landed(econ.huntingPerTick);
  if (fishing > 0) {
    const n = whole(docksNearShoals);
    lines.push(`Fishing +${fishing.toFixed(1)}/t (${n} ${n === 1 ? 'dock' : 'docks'} near shoals)`);
  }
  if (hunting > 0) {
    const n = whole(lodges);
    lines.push(`Hunting +${hunting.toFixed(1)}/t (${n} ${n === 1 ? 'lodge' : 'lodges'})`);
  }
  return lines;
}

/**
 * What the first line of the tooltip adds to say what its net contains: nothing when no boat or hunter has landed food
 * (the line then reads exactly as it always did), else ", plus fishing below", ", plus hunting below" or ", plus fishing
 * and hunting below", naming only the sources that really have a line under it. Without it the net would not add up from
 * the harvest and the food eaten shown beside it.
 */
function foodNetNote(econ: Pick<EconomyBreakdown, 'fishingPerTick' | 'huntingPerTick'>): string {
  const fishing = landed(econ.fishingPerTick) > 0;
  const hunting = landed(econ.huntingPerTick) > 0;
  if (fishing && hunting) return ', plus fishing and hunting below';
  if (fishing) return ', plus fishing below';
  if (hunting) return ', plus hunting below';
  return '';
}

/**
 * The Food chip's tooltip. The first line is what it always said (net, harvest, eaten), with the net now counting what
 * boats and hunters land, and, only when something has landed, a few words saying so; each source that is landing food
 * adds a line under it.
 */
export function foodChipTitle(econ: FoodTitleEconomy, docksNearShoals: number, lodges: number): string {
  const net = foodNetWithSources(econ);
  const first = `Net ${net >= 0 ? '+' : ''}${net.toFixed(1)}/t (Harvest +${econ.foodPerTick.toFixed(1)}/t · Eaten -${econ.foodConsumedPerTick.toFixed(1)}/t${foodNetNote(econ)}${foodMarketLines(econ).length > 0 ? ', plus trade below' : ''})`;
  return [first, ...foodSourceLines(econ, docksNearShoals, lodges), ...foodMarketLines(econ)].join('\n');
}

/**
 * The inspector's deposit line for a fish shoal, or null for any other tile (open water, land, or a stray node on land,
 * which does nothing). "Fish shoal (42 of 60)" for a shoal with something to catch; "Fish shoal (recovering)" once it is
 * below one worthwhile catch (it refills by itself and is still a shoal).
 */
export function shoalInspectorText(t: Tile): string | null {
  if (!isFishShoal(t)) return null;
  const stock = fishStock(t);
  if (stock < FISH_MIN_CATCH) return 'Fish shoal (recovering)';
  return `Fish shoal (${Math.round(stock)} of ${FISH_TILE_FULL})`;
}

/**
 * What a finished Harbor Dock of the player says about fishing: how far out the nearest shoal its boats can reach is
 * (`distance`, in tiles, from the dock's water), or what to do when there is none (`null`).
 */
export function dockInspectorText(distance: number | null): string {
  if (distance === null || !Number.isFinite(distance)) {
    return 'No fish shoal in reach: open the Resources map layer to find one.';
  }
  return `Fish shoal ${Math.round(distance)} tiles out: your boats fish it.`;
}

/**
 * A lodge's country holds at least this many deer before the inspector calls it good: a built-up block holds none or one,
 * and a lodge with room for one deer earns only a few percent of a farm, so neither is "good wild country".
 */
export const GOOD_COUNTRY_MIN_HERD = 2;

/**
 * What a Hunting Lodge of the player says about its herd: the deer in range now, and how many its country can hold
 * (`cap`). A lodge whose country holds fewer than GOOD_COUNTRY_MIN_HERD (none or one: a built-up block, or a scrap of
 * meadow) says to build it near woods or meadow instead.
 */
export function lodgeInspectorText(deer: number, cap: number): string {
  if (!(cap >= GOOD_COUNTRY_MIN_HERD)) return 'Little wild country around this lodge: build it near woods or meadow.';
  return `Herd: ${whole(deer)} deer in range (up to ${whole(cap)}). Good wild country.`;
}

/**
 * The colours a fish shoal gets on the Resources map layer: pale teal, nothing like timber and berries (green), stone
 * (light grey), gold ore (yellow), coal (charcoal) or oil (blue-black). A shoal below one worthwhile catch is the dimmer
 * shade. `overlay` is the tile tint of the map painter (sprites.ts), `minimap` the hex of the minimap painter.
 */
export const FISH_SHOAL_COLORS = {
  full: { overlay: 'rgba(94, 234, 212, 0.62)', minimap: '#5eead4' },
  thin: { overlay: 'rgba(36, 120, 114, 0.5)', minimap: '#2f948b' },
} as const;

/** The colours for this shoal: the dimmer shade while it holds less than one worthwhile catch (an unreadable stock counts as 0). */
export function fishShoalColors(t: Tile): (typeof FISH_SHOAL_COLORS)[keyof typeof FISH_SHOAL_COLORS] {
  return fishStock(t) < FISH_MIN_CATCH ? FISH_SHOAL_COLORS.thin : FISH_SHOAL_COLORS.full;
}
