/**
 * The HUD rate preview for coal when a city holds coal but has no Coal Mine (say its last mine was demolished, or a
 * seam ran dry and the mine was cleared): the stock still sells every tick, so the preview must show that sale, and
 * since nothing is dug it must show zero tons dug. Looking at the preview never changes the stock.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { COAL_PRICE_GOLD, COAL_SALE_FRACTION, coalSale } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';

function minelessWorld(coal: number | undefined): WorldState {
  const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
  w.getChosenCiv().coal = coal;
  // A new game has no Coal Mine anywhere: nothing on the map digs coal.
  for (const row of w.tiles) for (const t of row) expect(t.structure).not.toBe('coal_mine');
  return w;
}

describe('coal preview with a stockpile and no Coal Mine', () => {
  it('shows the sale of the stock and zero tons dug', () => {
    const w = minelessWorld(10);
    const me = w.getChosenCiv();
    const preview = computeEconomyBreakdown(w, me);
    expect(preview.coalPerTick).toBe(0);
    expect(preview.coalSalesGoldPerTick).toBeGreaterThan(0);
    // One decimal of exactly the sale the next tick makes: a quarter of 10 tons at the fixed price.
    expect(preview.coalSalesGoldPerTick).toBe(Math.round(coalSale(10).gold * 10) / 10);
    expect(coalSale(10).tons).toBeCloseTo(10 * COAL_SALE_FRACTION, 12);
    expect(coalSale(10).gold).toBeCloseTo(10 * COAL_SALE_FRACTION * COAL_PRICE_GOLD, 12);
    // Reading the preview moved nothing.
    expect(me.coal).toBe(10);
  });

  it('the preview agrees with the tick that follows: the stock falls by the tons the preview priced', () => {
    const w = minelessWorld(10);
    const me = w.getChosenCiv();
    const preview = computeEconomyBreakdown(w, me);
    w.stepWorldTick();
    expect(me.coal).toBeCloseTo(10 - coalSale(10).tons, 9);
    expect(preview.coalSalesGoldPerTick).toBeGreaterThan(0);
  });

  it('an empty stockpile previews no sale, and a city from before coal previews neither', () => {
    const empty = minelessWorld(0);
    const e = computeEconomyBreakdown(empty, empty.getChosenCiv());
    expect(e.coalPerTick).toBe(0);
    expect(e.coalSalesGoldPerTick).toBe(0);
    const legacy = minelessWorld(undefined);
    const l = computeEconomyBreakdown(legacy, legacy.getChosenCiv());
    expect(l.coalPerTick).toBe(0);
    expect(l.coalSalesGoldPerTick).toBe(0);
    expect(legacy.getChosenCiv().coal).toBeUndefined();
  });
});
