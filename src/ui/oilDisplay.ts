/**
 * What the player reads about oil: the top-bar chip, the tile inspector line for an oil field and for an Oil Derrick, and
 * the line for a Refinery. Pure functions, so hud.ts stays a thin caller and the rules are testable without a page
 * (oilHud.test.ts drives the real HUD as well). The gold rate that includes the oil sale lives in coalDisplay.ts beside
 * the coal sale.
 *
 * A city from before oil existed has no oil stock (`civ.oil === undefined`): it gets no chip, no oil line and no sale.
 * Power plants and vehicles never need oil; the chip says so.
 */
import type { EconomyBreakdown } from '../sim/civAi.ts';
import { OIL_PRICE_GOLD, OIL_REFINED_PRICE_GOLD, OIL_SALE_FRACTION, oilSaleForPolicy } from '../sim/constants.ts';
import { isOilToolVisible } from '../sim/mineSites.ts';
import type { Civilization, Tile } from '../types.ts';
import { formatChipRate } from './rateText.ts';

type OilCiv = Pick<Civilization, 'oil' | 'oilTradePolicy'>;
type OilEconomy = Pick<EconomyBreakdown, 'oilPerTick' | 'oilSalesGoldPerTick' | 'oilRefined' | 'oilBurnedPerTick'>;

/** What the top-bar oil chip shows. */
export interface OilChipView {
  /** True for a city with no oil stock: the chip is hidden, the same rule that hides the Oil Derrick button. */
  hidden: boolean;
  /** Whole tons in the stockpile. */
  value: string;
  /** Tons the stockpile changes by each tick: what the derricks pump, minus what the gas plants burn, minus what sells. */
  netPerTick: number;
  /** True when the rate the chip shows reads as a loss ("-0.7/t"): the chip then takes the same red style as the other chips. */
  deficit: boolean;
  /** The tooltip: what oil does, and this tick's tons pumped, burned and sold. */
  title: string;
}

/** The stock the sale works on this tick: what is held less what the gas plants burn first, plus what is pumped. */
function oilOnSale(civ: OilCiv, econ: OilEconomy): number {
  return Math.max(0, (civ.oil ?? 0) - econ.oilBurnedPerTick) + econ.oilPerTick;
}

/**
 * Tons the oil stockpile grows (or shrinks) by in one macro tick: what the Oil Derricks pump, minus what the gas plants
 * burn, minus the share that then sells (the sale works on the stock after both, exactly as the income step does). 0 for a
 * city with no oil stock.
 */
export function oilNetPerTick(civ: OilCiv, econ: OilEconomy): number {
  if (civ.oil === undefined) return 0;
  const burned = Math.min(econ.oilBurnedPerTick, civ.oil);
  return econ.oilPerTick - burned - oilSaleForPolicy(oilOnSale(civ, econ), econ.oilRefined, civ.oilTradePolicy ?? 'export').tons;
}

/** The top-bar oil chip for this civ, from the economy breakdown the HUD already computed. */
export function oilChipView(civ: OilCiv, econ: OilEconomy): OilChipView {
  const stock = civ.oil ?? 0;
  const has = civ.oil !== undefined;
  const pumped = has ? econ.oilPerTick : 0;
  const burned = has ? Math.min(econ.oilBurnedPerTick, stock) : 0;
  const policy = civ.oilTradePolicy ?? 'export';
  const soldTons = has ? oilSaleForPolicy(oilOnSale(civ, econ), econ.oilRefined, policy).tons : 0;
  const salePct = Math.round(OIL_SALE_FRACTION * 100);
  const oilPolicyDesc =
    policy === 'reserve'
      ? 'currently set to Reserve (held in reserve; 0% sold each tick).'
      : policy === 'balanced'
        ? `currently set to Balanced (${salePct}% above the 40t floor sells at ${OIL_PRICE_GOLD} gold/ton, or ${OIL_REFINED_PRICE_GOLD} refined).`
        : `each tick ${salePct}% of the stockpile sells for gold at ${OIL_PRICE_GOLD} gold a ton, or ${OIL_REFINED_PRICE_GOLD} with a Refinery.`;
  const title = [
    `Oil: your Oil Derricks pump oil; ${oilPolicyDesc}`,
    econ.oilRefined ? 'Your Refinery is working.' : '',
    'Gas power plants burn oil before gold, which only lowers their fuel bill.',
    `This tick: ${pumped.toFixed(1)} tons pumped, ${burned.toFixed(1)} burned, ${soldTons.toFixed(1)} sold for +${econ.oilSalesGoldPerTick.toFixed(1)} gold.`,
    pumped > 0 ? '' : 'Build an Oil Derrick on an oil field to pump some: the Resources map layer shows where the fields are (they show dark blue).',
    'Power plants and vehicles never need oil.',
  ]
    .filter((s) => s !== '')
    .join(' ');
  const netPerTick = oilNetPerTick(civ, econ);
  return {
    hidden: !isOilToolVisible(civ),
    value: Math.floor(stock).toLocaleString(),
    netPerTick,
    // Judged on the text the player reads, so a tiny loss that rounds to "+0.0/t" is not painted red.
    deficit: formatChipRate(netPerTick).startsWith('-'),
    title,
  };
}

/**
 * The oil part of the HUD's "did anything change" key: the whole tons held, and a token of its own for a city with no
 * stock at all (so gaining or losing the stock redraws the chip too).
 */
export function oilStockKey(civ: OilCiv): string {
  return civ.oil === undefined ? 'none' : String(Math.floor(civ.oil));
}

/**
 * The inspector's deposit line for a tile that has to do with oil, or null when it has nothing to say.
 *  - an oil field (bare, or under its Oil Derrick): "Oil field (N)", N the whole tons left, never 0 while any is left;
 *  - an Oil Derrick whose tile no longer holds a field (pumped dry, or erased): "Field exhausted".
 */
export function oilInspectorText(tile: Pick<Tile, 'resourceNode' | 'resourceAmount' | 'structure'>): string | null {
  const isDerrick = tile.structure === 'oil_derrick';
  if (tile.resourceNode === 'oil') {
    const left = tile.resourceAmount > 0 ? Math.max(1, Math.round(tile.resourceAmount)) : 0;
    return left === 0 && isDerrick ? 'Field exhausted' : `Oil field (${left})`;
  }
  return isDerrick ? 'Field exhausted' : null;
}

/** What a Refinery does, for its inspector row: `refined` is true once this one is finished and standing. */
export function refineryInspectorText(refined: boolean): string {
  return refined
    ? `Oil sells for ${OIL_REFINED_PRICE_GOLD} gold a ton instead of ${OIL_PRICE_GOLD}. One is enough for the export price; extra Refineries also supply more B2B factories.`
    : `Not finished yet: once built, oil sells for ${OIL_REFINED_PRICE_GOLD} gold a ton instead of ${OIL_PRICE_GOLD}.`;
}
