/**
 * Reserved coal feeds industry once per world tick. It used to lose a ton every time the city was re-evaluated (placing,
 * zoning, budgets, loading a save), so a paused city drained its stockpile just by being looked after.
 */
import { describe, expect, it } from 'vitest';
import { billReserveFeed, evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { COAL_MINE_YIELD_PER_TICK, coalSaleForPolicy } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { coalChipView, coalNetPerTick } from '../ui/coalDisplay.ts';
import type { Civilization, ResourceTradePolicy, StructureType, Tile } from '../types.ts';

const SEED = 2026;
const A0 = 40;
const A1 = 60;
const HALL = 50;

/** A flat owned arena with a town hall and a Coal Power Plant (the thing that asks for reserved coal). */
function reserveWorld(coal: number, policy: ResourceTradePolicy = 'reserve'): { w: WorldState; me: Civilization } {
  const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      Object.assign(t, {
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        resourceNode: 'none',
        resourceAmount: 0,
        ownerCivId: me.id,
        buildProgress: 100,
        multiTileOrigin: null,
        multiTileSize: null,
      });
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  const put = (x: number, y: number, st: StructureType): Tile => {
    const t = w.tiles[y][x];
    t.structure = st;
    t.level = 1;
    t.hp = t.maxHp = 500;
    return t;
  };
  put(HALL, HALL, 'town_hall');
  put(HALL + 2, HALL, 'power_plant');
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.coal = coal;
  me.coalTradePolicy = policy;
  return { w, me };
}

const reload = (w: WorldState): WorldState => WorldState.deserialize(w.serialize());

describe('reserved coal is used once per tick', () => {
  it('evaluating the business ecosystem changes nothing and says what a tick would use', () => {
    const { w, me } = reserveWorld(50);
    const { report } = evaluateBusinessEcosystem(w.tiles, me);
    expect(me.coal).toBe(50);
    expect(report.coalFeedTons).toBe(1);

    me.coalTradePolicy = 'export';
    expect(evaluateBusinessEcosystem(w.tiles, me).report.coalFeedTons).toBe(0);
  });

  it('ten bills in one tick take 1 ton, and the next tick takes another', () => {
    const { w, me } = reserveWorld(50);
    const { report } = evaluateBusinessEcosystem(w.tiles, me);
    for (let i = 0; i < 10; i++) billReserveFeed({ totalTicks: 7 }, me, report);
    expect(me.coal).toBe(49);
    expect(me.reserveFeedBilledTick).toBe(7);
    billReserveFeed({ totalTicks: 8 }, me, report);
    expect(me.coal).toBe(48);
  });

  it('ten evaluations in one tick use at most 1 ton', () => {
    const { w, me } = reserveWorld(50);
    for (let i = 0; i < 10; i++) evaluateCitySystems(w);
    expect(me.coal).toBeGreaterThanOrEqual(49);

    w.stepWorldTick();
    const afterTick = me.coal!;
    for (let i = 0; i < 10; i++) evaluateCitySystems(w, { reuseBorders: true });
    expect(me.coal).toBe(afterTick);
  });

  it('a live tick uses exactly 1 ton', () => {
    const { w, me } = reserveWorld(50);
    w.stepWorldTick();
    expect(me.coal).toBeCloseTo(49, 2);
    w.stepWorldTick();
    expect(me.coal).toBeCloseTo(48, 2);
  });

  it('save and load does not change the stockpile', () => {
    const { w, me } = reserveWorld(50);
    w.stepWorldTick();
    const held = me.coal!;
    const loaded = reload(w);
    expect(loaded.getChosenCiv().coal).toBe(held);
    expect(loaded.getChosenCiv().reserveFeedBilledTick).toBe(me.reserveFeedBilledTick);
    expect(reload(loaded).getChosenCiv().coal).toBe(held);
  });

  it('an old save without the guard loads, keeps its coal, and is billed by its next tick only', () => {
    const { w, me } = reserveWorld(50);
    w.stepWorldTick();
    const held = me.coal!;
    const snap = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    for (const c of snap.civs) delete c.reserveFeedBilledTick;
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    const civ = loaded.getChosenCiv();
    expect(civ.coal).toBe(held);
    expect(civ.reserveFeedBilledTick).toBeUndefined();
    loaded.stepWorldTick();
    expect(civ.coal).toBeCloseTo(held - 1, 2);
  });

  it('a working mine supplies industry, so nothing comes out of the reserve and the rate says so', () => {
    const { w, me } = reserveWorld(50);
    Object.assign(w.tiles[45][45], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: 300 });
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 45, y: 45 }]).appliedCount).toBe(1);
    w.tiles[45][45].buildProgress = 100;
    w.stepWorldTick();

    const rate = coalNetPerTick(me, computeEconomyBreakdown(w, me));
    const before = me.coal!;
    w.stepWorldTick();
    expect(rate).toBeCloseTo(COAL_MINE_YIELD_PER_TICK, 1);
    expect(me.coal! - before).toBeCloseTo(rate, 1);
  });

  it('the top-bar rate matches the real change (reserve, fed from stock)', () => {
    const { w, me } = reserveWorld(50);
    w.stepWorldTick();
    const rate = coalNetPerTick(me, computeEconomyBreakdown(w, me));
    const before = me.coal!;
    w.stepWorldTick();
    expect(rate).toBeCloseTo(-1, 2);
    expect(me.coal! - before).toBeCloseTo(rate, 2);
  });

  it('the top-bar rate matches the real change (balanced: feed first, then the sale)', () => {
    const { w, me } = reserveWorld(100, 'balanced');
    w.stepWorldTick();
    const rate = coalNetPerTick(me, computeEconomyBreakdown(w, me));
    const before = me.coal!;
    w.stepWorldTick();
    expect(me.coal! - before).toBeCloseTo(rate, 1);
  });

  it('the budget prices the coal sale on what is left after industry takes its ton', () => {
    const { w, me } = reserveWorld(100, 'balanced');
    w.stepWorldTick();
    const expected = Math.round(coalSaleForPolicy(me.coal! - 1, 'balanced').gold * 10) / 10;
    expect(computeEconomyBreakdown(w, me).coalSalesGoldPerTick).toBe(expected);
  });

  it('the coal chip says a ton goes to industry', () => {
    const { w, me } = reserveWorld(50);
    w.stepWorldTick();
    const view = coalChipView(me, computeEconomyBreakdown(w, me));
    expect(view.netPerTick).toBeCloseTo(-1, 2);
    expect(view.title).toContain('1.0 tons to industry');

    me.coalTradePolicy = 'export';
    w.stepWorldTick();
    expect(coalChipView(me, computeEconomyBreakdown(w, me)).title).not.toContain('to industry');
  });
});
