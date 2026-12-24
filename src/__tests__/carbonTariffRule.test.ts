/**
 * One Carbon Tariff rule: what the levy button's numbers come from, what the economy panel shows and what the world
 * tick pays are the same.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown, stepCivilizationsTick } from '../sim/civAi.ts';
import { carbonTariffEffect, toggleCarbonTariffBetween, tradeRouteGoldFor } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';

/** [my net CO2 per tick, their net CO2 per tick, my rebate %, their cut %] */
const ROWS = [
  [0, 5.4, 16.2, 27],
  [5.4, 5.4, 0, 27],
  [10.8, 5.4, 0, 27],
  [0, 21.6, 25, 35],
] as const;

const ROUTE_GOLD = 100;

interface Setup {
  mine?: boolean;
  theirs?: boolean;
  myNet: number;
  theirNet: number;
  /** Put the player on the receiving end of the route. */
  incoming?: boolean;
}

function world({ mine = false, theirs = false, myNet, theirNet, incoming = false }: Setup) {
  const w = new WorldState();
  const me = w.getChosenCiv();
  const them = w.civs.find((c) => c.id !== me.id && c.isAlive)!;
  if (mine) expect(toggleCarbonTariffBetween(w, me.id, them.id).ok).toBe(true);
  if (theirs) expect(toggleCarbonTariffBetween(w, them.id, me.id).ok).toBe(true);
  const route = {
    id: 'tr-1',
    fromCivId: incoming ? them.id : me.id,
    toCivId: incoming ? me.id : them.id,
    fromCity: { x: 20, y: 20 },
    toCity: { x: 30, y: 30 },
    mode: 'land' as const,
    goldPerTick: ROUTE_GOLD,
    active: true,
  };
  w.tradeRoutes = [route];
  w.seaLevelReport = {
    ...w.seaLevelReport!,
    byCiv: {
      [me.id]: { civId: me.id, netCarbonPerTick: myNet },
      [them.id]: { civId: them.id, netCarbonPerTick: theirNet },
    },
  } as WorldState['seaLevelReport'];
  return { w, me, them, route };
}

/** Gold the player actually gains over one civilization tick. */
function tickGold(setup: Setup): number {
  const { w, me } = world(setup);
  const before = me.gold;
  stepCivilizationsTick(w);
  return me.gold - before;
}

function panel(setup: Setup) {
  const { w, me } = world(setup);
  return computeEconomyBreakdown(w, me);
}

describe('carbonTariffEffect', () => {
  it.each(ROWS)('my %d t against their %d t: +%d%% for me, -%d%% for them', (myNet, theirNet, bonus, cut) => {
    const effect = carbonTariffEffect(myNet, theirNet);
    expect(effect.imposerBonusPct).toBeCloseTo(bonus, 6);
    expect(effect.targetCutPct).toBeCloseTo(cut, 6);
  });

  it('does nothing to a rival that emits nothing or removes carbon', () => {
    expect(carbonTariffEffect(3, 0)).toEqual({ imposerBonusPct: 0, targetCutPct: 0 });
    expect(carbonTariffEffect(3, -2)).toEqual({ imposerBonusPct: 0, targetCutPct: 0 });
  });
});

describe('Carbon Tariff: panel and tick agree', () => {
  it.each(ROWS)('economy panel trade gold equals what the tick pays (%d t / %d t)', (myNet, theirNet, bonus) => {
    const off = { myNet, theirNet };
    const on = { myNet, theirNet, mine: true };
    const shown = panel(on).tradeGoldPerTick - panel(off).tradeGoldPerTick;
    expect(shown).toBeCloseTo((ROUTE_GOLD * bonus) / 100, 1);
    expect(tickGold(on) - tickGold(off)).toBeCloseTo(panel(on).goldPerTick - panel(off).goldPerTick, 0);
  });

  it('a tariffed city sees its loss', () => {
    const off = { myNet: 5.4, theirNet: 0 };
    const on = { myNet: 5.4, theirNet: 0, theirs: true };
    expect(panel(on).tradeGoldPerTick - panel(off).tradeGoldPerTick).toBeCloseTo(-27, 1);
    expect(tickGold(on) - tickGold(off)).toBeCloseTo(panel(on).goldPerTick - panel(off).goldPerTick, 0);
  });

  it('no bonus when you emit more than the rival', () => {
    const { w, me, route } = world({ myNet: 10.8, theirNet: 5.4, mine: true });
    expect(tradeRouteGoldFor(w, route, me.id)).toBe(ROUTE_GOLD);
  });

  it('applies the same rule whichever end of the route you are on', () => {
    const out = world({ myNet: 1, theirNet: 5, mine: true, theirs: true });
    const back = world({ myNet: 1, theirNet: 5, mine: true, theirs: true, incoming: true });
    // Their tariff cuts my share by 5% (1 t); mine earns 15% of the route (5 t) on top.
    expect(tradeRouteGoldFor(out.w, out.route, out.me.id)).toBeCloseTo(100 * 0.95 + 15, 6);
    expect(tradeRouteGoldFor(back.w, back.route, back.me.id)).toBeCloseTo(65 * 0.95 + 15, 6);
  });

  it('pays nothing for a closed route or a stranger, and a route within one realm pays in full', () => {
    const { w, me, them, route } = world({ myNet: 0, theirNet: 5 });
    expect(tradeRouteGoldFor(w, route, 999)).toBe(0);
    expect(tradeRouteGoldFor(w, { ...route, active: false }, me.id)).toBe(0);
    expect(tradeRouteGoldFor(w, { ...route, toCivId: me.id }, me.id)).toBe(ROUTE_GOLD);
    expect(tradeRouteGoldFor(w, route, them.id)).toBeCloseTo(65, 6);
  });
});

describe('Carbon Tariff and war', () => {
  it('no tariff during war', () => {
    const { w, me, them } = world({ myNet: 0, theirNet: 5 });
    me.relations[them.id] = 'war';
    them.relations[me.id] = 'war';
    const res = toggleCarbonTariffBetween(w, me.id, them.id);
    expect(res.ok).toBe(false);
    expect(res.active).toBe(false);
    expect(res.message).toMatch(/war/i);
    expect(me.diplomacyStandings?.[them.id]?.carbonTariffActive).toBeFalsy();
  });

  it('a tariff already in place can still be lifted during war', () => {
    const { w, me, them } = world({ myNet: 0, theirNet: 5, mine: true });
    me.relations[them.id] = 'war';
    them.relations[me.id] = 'war';
    const res = toggleCarbonTariffBetween(w, me.id, them.id);
    expect(res.ok).toBe(true);
    expect(res.active).toBe(false);
  });
});
