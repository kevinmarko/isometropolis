/**
 * What the player reads about coal: the top-bar chip, the gold rate that includes the coal sale, and the tile inspector
 * line for a seam and for a Coal Mine. Pure functions, so hud.ts stays a thin caller and the rules are testable without
 * a page (coalHud.test.ts drives the real HUD as well).
 *
 * A city from before coal existed has no coal stock (`civ.coal === undefined`): it gets no chip, no coal line and no sale.
 */
import type { EconomyBreakdown } from '../sim/civAi.ts';
import { COAL_PRICE_GOLD, COAL_SALE_FRACTION, coalSale } from '../sim/constants.ts';
import { isCoalMineToolVisible } from '../sim/mineSites.ts';
import type { Civilization, Tile } from '../types.ts';

type CoalCiv = Pick<Civilization, 'coal'>;
type CoalEconomy = Pick<EconomyBreakdown, 'coalPerTick' | 'coalSalesGoldPerTick'>;

/** What the top-bar coal chip shows. */
export interface CoalChipView {
  /** True for a city with no coal stock: the chip is hidden, the same rule that hides the Coal Mine button. */
  hidden: boolean;
  /** Whole tons in the stockpile. */
  value: string;
  /** Tons the stockpile changes by each tick: what the mines dig minus what sells. */
  netPerTick: number;
  /** The tooltip: what coal does, and this tick's tons dug and gold earned. */
  title: string;
}

/**
 * Tons the coal stockpile grows (or shrinks) by in one macro tick: what the Coal Mines dig, minus the share that then
 * sells. The sale works on the stock after this tick's digging is added, exactly as the income step does. 0 for a city
 * with no coal stock.
 */
export function coalNetPerTick(civ: CoalCiv, econ: CoalEconomy): number {
  if (civ.coal === undefined) return 0;
  return econ.coalPerTick - coalSale(civ.coal + econ.coalPerTick).tons;
}

/** The top-bar coal chip for this civ, from the economy breakdown the HUD already computed. */
export function coalChipView(civ: CoalCiv, econ: CoalEconomy): CoalChipView {
  const stock = civ.coal ?? 0;
  const dug = civ.coal === undefined ? 0 : econ.coalPerTick;
  const soldTons = civ.coal === undefined ? 0 : coalSale(civ.coal + dug).tons;
  const salePct = Math.round(COAL_SALE_FRACTION * 100);
  const title = [
    `Coal: your Coal Mines dig coal, and each tick ${salePct}% of the stockpile sells for gold at ${COAL_PRICE_GOLD} gold a ton.`,
    `This tick: ${dug.toFixed(1)} tons dug, ${soldTons.toFixed(1)} tons sold for +${econ.coalSalesGoldPerTick.toFixed(1)} gold.`,
    dug > 0 ? '' : 'Build a Coal Mine on a coal seam to dig some: the Ore and wood map layer shows where the seams are.',
    'Power plants do not need coal.',
  ]
    .filter((s) => s !== '')
    .join(' ');
  return {
    hidden: !isCoalMineToolVisible(civ),
    value: Math.floor(stock).toLocaleString(),
    netPerTick: coalNetPerTick(civ, econ),
    title,
  };
}

/**
 * The coal part of the HUD's "did anything change" key: the whole tons held, and a token of its own for a city with no
 * stock at all (so gaining or losing the stock redraws the chip too).
 */
export function coalStockKey(civ: CoalCiv): string {
  return civ.coal === undefined ? 'none' : String(Math.floor(civ.coal));
}

/**
 * The gold rate the top bar shows. `goldPerTick` leaves the coal sale out on purpose (it is paid in the income step, not
 * counted as a building yield), so a mining player's displayed rate would under-report what they really gain.
 */
export function displayedGoldRate(econ: Pick<EconomyBreakdown, 'goldPerTick' | 'coalSalesGoldPerTick'>): number {
  return econ.goldPerTick + econ.coalSalesGoldPerTick;
}

/**
 * The inspector's deposit line for a tile that has to do with coal, or null when it has nothing to say.
 *  - a coal seam (bare, or under its Coal Mine): "Coal seam (N)", N the whole tons left, never 0 while any is left;
 *  - a Coal Mine whose tile no longer holds a seam (dug dry, or erased): "Seam exhausted".
 * Stone and gold-ore deposits keep their own line in hud.ts.
 */
export function coalInspectorText(tile: Pick<Tile, 'resourceNode' | 'resourceAmount' | 'structure'>): string | null {
  const isMine = tile.structure === 'coal_mine';
  if (tile.resourceNode === 'coal') {
    const left = tile.resourceAmount > 0 ? Math.max(1, Math.round(tile.resourceAmount)) : 0;
    return left === 0 && isMine ? 'Seam exhausted' : `Coal seam (${left})`;
  }
  return isMine ? 'Seam exhausted' : null;
}
