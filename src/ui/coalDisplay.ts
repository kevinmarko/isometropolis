/**
 * What the player reads about coal: the top-bar chip, the gold rate that includes the coal sale, and the tile inspector
 * line for a seam and for a Coal Mine. Pure functions, so hud.ts stays a thin caller and the rules are testable without
 * a page (coalHud.test.ts drives the real HUD as well).
 *
 * A city from before coal existed has no coal stock (`civ.coal === undefined`): it gets no chip, no coal line and no sale.
 */
import { nextCoalFeedTons } from '../sim/businessEcosystem.ts';
import type { EconomyBreakdown } from '../sim/civAi.ts';
import { COAL_PRICE_GOLD, COAL_SALE_FRACTION, coalSaleForPolicy } from '../sim/constants.ts';
import { nextShipTons } from '../sim/exportContracts.ts';
import { isCoalMineToolVisible } from '../sim/mineSites.ts';
import type { Civilization, Tile } from '../types.ts';
import { formatChipRate } from './rateText.ts';

type CoalCiv = Pick<Civilization, 'coal' | 'coalTradePolicy' | 'businessEcosystem' | 'exportContracts'>;
type CoalEconomy = Pick<EconomyBreakdown, 'coalPerTick' | 'coalSalesGoldPerTick'>;

/** What the top-bar coal chip shows. */
export interface CoalChipView {
  /** True for a city with no coal stock: the chip is hidden, the same rule that hides the Coal Mine button. */
  hidden: boolean;
  /** Whole tons in the stockpile. */
  value: string;
  /** Tons the stockpile changes by each tick: what the mines dig, minus what industry takes and what sells. */
  netPerTick: number;
  /** True when the rate the chip shows reads as a loss ("-0.7/t"): the chip then takes the same red style as the other chips. */
  deficit: boolean;
  /** The tooltip: what coal does, and this tick's tons dug and gold earned. */
  title: string;
}

/**
 * One macro tick of the coal stockpile, in the order the sim runs it: reserved coal feeds industry, the port loads any
 * export order, the Coal Mines add their load, then a share of what is held sells.
 */
function coalTickTons(civ: CoalCiv, dug: number): { feed: number; shipped: number; sold: number } {
  const stock = civ.coal ?? 0;
  const feed = Math.min(stock, nextCoalFeedTons(civ));
  const shipped = nextShipTons(civ, 'coal', stock - feed);
  const sold = coalSaleForPolicy(stock - feed - shipped + dug, civ.coalTradePolicy ?? 'export').tons;
  return { feed, shipped, sold };
}

/** Tons the coal stockpile grows (or shrinks) by in one macro tick. 0 for a city with no coal stock. */
export function coalNetPerTick(civ: CoalCiv, econ: CoalEconomy): number {
  if (civ.coal === undefined) return 0;
  const { feed, shipped, sold } = coalTickTons(civ, econ.coalPerTick);
  return econ.coalPerTick - feed - shipped - sold;
}

/** The top-bar coal chip for this civ, from the economy breakdown the HUD already computed. */
/** Formats large resource stockpiles compactly for top-bar metric chips. */
export function fmtCompactStock(v: number): string {
  const n = Math.floor(Number.isFinite(v) ? v : 0);
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(abs >= 100_000_000 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  return n.toLocaleString();
}

export function coalChipView(civ: CoalCiv, econ: CoalEconomy): CoalChipView {
  const stock = civ.coal ?? 0;
  const dug = civ.coal === undefined ? 0 : econ.coalPerTick;
  const policy = civ.coalTradePolicy ?? 'export';
  const tons = civ.coal === undefined ? { feed: 0, shipped: 0, sold: 0 } : coalTickTons(civ, dug);
  const salePct = policy === 'reserve' ? 0 : policy === 'balanced' ? 15 : Math.round(COAL_SALE_FRACTION * 100);
  const policyText =
    policy === 'reserve'
      ? 'Policy: Reserve (0% exported — holding stockpile for Steel Mills & power buffer).'
      : policy === 'balanced'
        ? `Policy: Balanced (40t reserve floor; ${salePct}% of excess sells at ${COAL_PRICE_GOLD} gold a ton).`
        : `${salePct}% of stockpile sells each tick at ${COAL_PRICE_GOLD} gold a ton.`;
  const title = [
    `Coal: your Coal Mines dig coal and ${policyText} Power plants do not need coal, though active mines add +12% Coal Power output.`,
    `This tick: ${dug.toFixed(1)} tons dug, ${tons.feed > 0 ? `${tons.feed.toFixed(1)} tons to industry, ` : ''}${tons.shipped > 0 ? `${tons.shipped.toFixed(1)} tons to export, ` : ''}${tons.sold.toFixed(1)} tons sold for +${econ.coalSalesGoldPerTick.toFixed(1)} gold.`,
    dug > 0 ? '' : 'Build a Coal Mine on a coal seam to dig some: the Resources map layer shows where the seams are.',
  ]
    .filter((s) => s !== '')
    .join(' ');
  const netPerTick = coalNetPerTick(civ, econ);
  return {
    hidden: !isCoalMineToolVisible(civ),
    value: fmtCompactStock(stock),
    netPerTick,
    // Judged on the text the player reads, so a tiny loss that rounds to "+0.0/t" is not painted red.
    deficit: formatChipRate(netPerTick).startsWith('-'),
    title,
  };
}

/**
 * The coal part of the HUD's "did anything change" key: the whole tons held, and a token of its own for a city with no
 * stock at all (so gaining or losing the stock redraws the chip too).
 */
export function coalStockKey(civ: CoalCiv): string {
  return civ.coal === undefined ? 'none' : `${Math.floor(civ.coal)}:${civ.coalTradePolicy ?? 'export'}`;
}

type SaleEconomy = Pick<EconomyBreakdown, 'goldPerTick' | 'coalSalesGoldPerTick'> & { oilSalesGoldPerTick?: number; marketGoldPerTick?: number };

/**
 * The gold rate the top bar shows. `goldPerTick` leaves the coal and oil sales out on purpose (they are paid in the income
 * step, not counted as a building yield), so a mining or pumping player's displayed rate would under-report what they
 * really gain. What the city market buys and sells is added for the same reason.
 */
export function displayedGoldRate(econ: SaleEconomy): number {
  return econ.goldPerTick + econ.coalSalesGoldPerTick + (econ.oilSalesGoldPerTick ?? 0) + (econ.marketGoldPerTick ?? 0);
}

/** The gold-rate tooltip: which sales are inside the number, or '' when none are. */
export function goldRateTooltip(
  econ: Pick<SaleEconomy, 'coalSalesGoldPerTick' | 'oilSalesGoldPerTick'> & { runningCostsPerTick?: number; marketGoldPerTick?: number }
): string {
  const parts: string[] = [];
  if (econ.coalSalesGoldPerTick > 0) parts.push(`+${econ.coalSalesGoldPerTick.toFixed(1)}/t from selling coal`);
  if ((econ.oilSalesGoldPerTick ?? 0) > 0) parts.push(`+${(econ.oilSalesGoldPerTick ?? 0).toFixed(1)}/t from selling oil`);
  const cost = econ.runningCostsPerTick ?? 0;
  const costs = cost > 0 ? `Running costs of buildings, roads and services take ${cost.toFixed(1)}/t, already counted` : '';
  const market = econ.marketGoldPerTick ?? 0;
  const trade =
    market < 0
      ? `The city is spending ${(-market).toFixed(1)}/t on materials and food it is short of (City Budget, "Work, shops and trade")`
      : market > 0
        ? `Selling surplus food brings in ${market.toFixed(1)}/t`
        : '';
  return [parts.length > 0 ? `Includes ${parts.join(' and ')}` : '', costs, trade].filter((s) => s !== '').join('. ');
}

/**
 * The gold and sale entries of the live-yields ledger, as HTML. The coal and oil sales are already inside the gold rate,
 * so when there is one the entries say so (gold "incl. coal sale", then "of which coal sale") instead of reading like
 * amounts to add. The numbers are unchanged. With no sale at all it is the plain Gold row.
 */
export function goldLedgerHtml(econ: SaleEconomy): string {
  const gold = displayedGoldRate(econ).toFixed(1);
  const sign = gold.startsWith('-') ? '' : '+'; // running costs can push the rate below zero
  const coal = econ.coalSalesGoldPerTick > 0;
  const oil = (econ.oilSalesGoldPerTick ?? 0) > 0;
  if (!coal && !oil) return `<span>Gold <strong>${sign}${gold}</strong></span>`;
  const what = coal && oil ? 'coal and oil sales' : coal ? 'coal sale' : 'oil sale';
  return (
    `<span>Gold (incl. ${what}) <strong>${sign}${gold}</strong></span>` +
    (coal ? `<span>of which coal sale <strong>+${econ.coalSalesGoldPerTick.toFixed(1)}</strong></span>` : '') +
    (oil ? `<span>of which oil sale <strong>+${(econ.oilSalesGoldPerTick ?? 0).toFixed(1)}</strong></span>` : '')
  );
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
