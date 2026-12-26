/**
 * A working Coal Mine digs this many tons of coal out of its seam every macro tick (capped by what is left in the
 * seam). The economy step adds it to the civ's coal stock and takes the same amount out of the seam.
 */
export const COAL_MINE_YIELD_PER_TICK = 2.4;
/** What a working Coal Mine takes out of its own seam every macro tick: the same amount it yields. */
export const COAL_MINE_DRAIN_PER_TICK = 2.4;

/** The share of the coal stockpile that sells for gold every macro tick. */
export const COAL_SALE_FRACTION = 0.25;
/**
 * Gold paid per ton of coal sold. A Coal Mine at steady state sells what it digs (2.4 tons a tick), so it earns
 * 2.4 x 0.4 = 0.96 gold a tick. That is small next to a city's income: a starting city earns roughly 25 gold a tick, and
 * a Workshop alone adds about 1.2. (A mine in the economy yields stone only and pays no gold, so coal is not priced
 * against a mine.) coalSales.test.ts pins the price at no more than half a gold a ton and a steady mine at under 1 gold
 * a tick, so a retune cannot turn coal into a gold engine.
 */
export const COAL_PRICE_GOLD = 0.4;

/** A coal stockpile under this many tons is sold off whole, so the stock ends at exactly 0. */
export const COAL_SALE_CLEARANCE_TONS = 0.05;

/**
 * What the coal stockpile sells this macro tick: `COAL_SALE_FRACTION` of what is held, and all of it once under `COAL_SALE_CLEARANCE_TONS`,
 * so the stock ends at exactly 0 instead of shrinking by a quarter forever. Pure: never more than is held, never
 * negative, and nothing for an empty or NaN stock. The caller removes `tons` from the stock and credits `gold`.
 */
export const RESOURCE_RESERVE_FLOOR_TONS = 40;

export function coalSaleForPolicy(
  stock: number,
  policy: 'export' | 'balanced' | 'reserve' = 'export'
): { tons: number; gold: number } {
  if (!(stock > 0) || policy === 'reserve') return { tons: 0, gold: 0 };
  if (policy === 'balanced') {
    const excess = stock - RESOURCE_RESERVE_FLOOR_TONS;
    if (!(excess > 0)) return { tons: 0, gold: 0 };
    const tons = excess < COAL_SALE_CLEARANCE_TONS ? excess : excess * 0.15;
    return { tons, gold: tons * COAL_PRICE_GOLD };
  }
  const tons = stock < COAL_SALE_CLEARANCE_TONS ? stock : stock * COAL_SALE_FRACTION;
  return { tons, gold: tons * COAL_PRICE_GOLD };
}

export function coalSale(stock: number): { tons: number; gold: number } {
  return coalSaleForPolicy(stock, 'export');
}

// [feat-resource-deposits-oil] Oil: a derrick pumps its field down and the stockpile sells for gold every macro tick.
/** A working Oil Derrick pumps this many tons of oil out of its field every macro tick (capped by what is left). */
export const OIL_DERRICK_YIELD_PER_TICK = 3.0;
/** What a working Oil Derrick takes out of its own field every macro tick: the same amount it yields. */
export const OIL_DERRICK_DRAIN_PER_TICK = 3.0;

/** The share of the oil stockpile that sells for gold every macro tick. */
export const OIL_SALE_FRACTION = 0.25;
/**
 * Gold paid per ton of oil sold. A derrick at steady state sells what it pumps (3 tons a tick), so it earns
 * 3 x 0.3 = 0.9 gold a tick: small next to a starting city's ~25 gold a tick. A Refinery doubles this price.
 */
export const OIL_PRICE_GOLD = 0.3;
/** The price per ton while a finished Refinery stands. A second refinery adds nothing. */
export const OIL_REFINED_PRICE_GOLD = 0.6;

/** An oil stockpile under this many tons is sold off whole, so the stock ends at exactly 0. */
export const OIL_SALE_CLEARANCE_TONS = 0.05;

/** Under the Reserve policy a ton of oil burned in a gas plant covers this many times its sale price in fuel. */
export const RESERVE_OIL_VALUE_MULT = 1.25;

/** Gold per ton of oil right now: the refined price while a finished Refinery stands, the crude price otherwise. */
export function oilPriceGold(refined: boolean): number {
  return refined ? OIL_REFINED_PRICE_GOLD : OIL_PRICE_GOLD;
}

/**
 * What the oil stockpile sells this macro tick: `OIL_SALE_FRACTION` of what is held, and all of it once under
 * `OIL_SALE_CLEARANCE_TONS`, so the stock ends at exactly 0. Pure, same rule as `coalSale`: never more than is held,
 * never negative, nothing for an empty or NaN stock. The caller removes `tons` from the stock and credits `gold`.
 */
export function oilSaleForPolicy(
  stock: number,
  refined: boolean,
  policy: 'export' | 'balanced' | 'reserve' = 'export'
): { tons: number; gold: number } {
  if (!(stock > 0) || policy === 'reserve') return { tons: 0, gold: 0 };
  if (policy === 'balanced') {
    const excess = stock - RESOURCE_RESERVE_FLOOR_TONS;
    if (!(excess > 0)) return { tons: 0, gold: 0 };
    const tons = excess < OIL_SALE_CLEARANCE_TONS ? excess : excess * 0.15;
    return { tons, gold: tons * oilPriceGold(refined) };
  }
  const tons = stock < OIL_SALE_CLEARANCE_TONS ? stock : stock * OIL_SALE_FRACTION;
  return { tons, gold: tons * oilPriceGold(refined) };
}

export function oilSale(stock: number, refined: boolean): { tons: number; gold: number } {
  return oilSaleForPolicy(stock, refined, 'export');
}
