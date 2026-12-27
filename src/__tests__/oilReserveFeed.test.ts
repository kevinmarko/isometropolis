/**
 * S6: Reserve oil feeds the refinery, under the same rules as reserved coal: only when no derrick or import brings
 * crude, one ton a world tick, billed once and only when a refinery receives it. Each policy button says what it does,
 * and "Who is waiting for goods?" offers the switch wherever it would really work.
 */
import { describe, expect, it } from 'vitest';
import { billReserveFeed, evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { RESERVE_OIL_VALUE_MULT, oilSaleForPolicy } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { oilChipView, oilNetPerTick } from '../ui/oilDisplay.ts';
import { renderSupplyChain, reservePolicyText } from '../ui/supplyChainView.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import type { Civilization, EraId, ResourceTradePolicy, StructureType, SupplyShortage, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const civOf = (extra: Partial<Civilization> = {}, era: EraId = 3): Civilization =>
  ({ id: 1, era, population: 400, ...extra }) as unknown as Civilization;

const reserveOil = (oil = 50, policy: ResourceTradePolicy = 'reserve') => civOf({ oil, oilTradePolicy: policy });

function land(w: number, h: number): Tile[][] {
  return Array.from({ length: h }, (_, y) =>
    Array.from(
      { length: w },
      (_, x) =>
        ({
          x,
          y,
          elevation: 1,
          terrain: 'grass',
          structure: 'none',
          zone: 'none',
          level: 1,
          buildProgress: 100,
          ownerCivId: 1,
          resourceNode: 'none',
          resourceAmount: 0,
          districtId: null,
          multiTileOrigin: null,
          multiTileSize: null,
        }) as unknown as Tile
    )
  );
}

function put(m: Tile[][], x: number, y: number, st: StructureType): Tile {
  m[y][x].structure = st;
  return m[y][x];
}

function row(m: Tile[][], y: number, x0: number, x1: number): void {
  for (let x = x0; x <= x1; x++) put(m, x, y, 'road');
}

const noteOf = (m: Tile[][], t: Tile, civ: Civilization): string =>
  evaluateBusinessEcosystem(m, civ).tileBonuses.get(t)!.note;
const report = (m: Tile[][], civ: Civilization) => evaluateBusinessEcosystem(m, civ).report;
const waiting = (m: Tile[][], civ: Civilization, st: StructureType): SupplyShortage =>
  report(m, civ).shortages!.find((s) => s.structure === st)!;

/** A warehouse and a refinery on one road. */
function depot(): { m: Tile[][]; refinery: Tile } {
  const m = land(30, 8);
  put(m, 5, 3, 'warehouse');
  const refinery = put(m, 14, 3, 'refinery');
  row(m, 4, 4, 20);
  return { m, refinery };
}

describe('a refinery runs from reserved oil', () => {
  it('works with no derrick, and makes refined fuel', () => {
    const { m, refinery } = depot();
    for (const policy of ['reserve', 'balanced'] as const) {
      const civ = reserveOil(50, policy);
      expect(noteOf(m, refinery, civ)).toContain('receives Crude Oil');
      expect(report(m, civ).oilFeedTons).toBe(1);
      expect(report(m, civ).commodityFlows.find((f) => f.commodity === 'refined_fuel')!.supplierCount).toBe(1);
      expect(civ.oil).toBe(50);
    }
  });

  it('stops when the reserve is empty', () => {
    const { m, refinery } = depot();
    for (const oil of [0, 0.6]) {
      expect(noteOf(m, refinery, reserveOil(oil))).not.toContain('receives Crude Oil');
      expect(report(m, reserveOil(oil)).oilFeedTons).toBe(0);
    }
  });

  it('the Export policy never feeds it from stock', () => {
    const { m, refinery } = depot();
    for (const civ of [reserveOil(50, 'export'), civOf({ oil: 50 })]) {
      expect(noteOf(m, refinery, civ)).not.toContain('receives Crude Oil');
      expect(report(m, civ).oilFeedTons).toBe(0);
    }
  });

  it('takes nothing when no refinery receives it', () => {
    const { m, refinery } = depot();
    for (let x = 8; x <= 11; x++) put(m, x, 4, 'none');
    expect(noteOf(m, refinery, reserveOil())).not.toContain('receives Crude Oil');
    expect(report(m, reserveOil()).oilFeedTons).toBe(0);
  });

  it('takes nothing while a derrick supplies crude', () => {
    const { m, refinery } = depot();
    Object.assign(put(m, 18, 3, 'oil_derrick'), { resourceNode: 'oil', resourceAmount: 200 });
    expect(noteOf(m, refinery, reserveOil())).toContain('receives Crude Oil');
    expect(report(m, reserveOil()).oilFeedTons).toBe(0);
  });

  it('coal and oil coming in at the town hall each have room of their own', () => {
    const m = land(60, 8);
    put(m, 5, 3, 'town_hall');
    const refineries = [7, 9, 11, 13].map((x) => put(m, x, 3, 'refinery'));
    const mills = [15, 17, 19, 21].map((x) => put(m, x, 3, 'steel_mill'));
    row(m, 4, 4, 24);
    const civ = civOf({ oil: 50, oilTradePolicy: 'reserve', coal: 50, coalTradePolicy: 'reserve', capital: { x: 5, y: 3 } });
    for (const t of refineries) expect(noteOf(m, t, civ)).toContain('receives Crude Oil');
    for (const t of mills) expect(noteOf(m, t, civ)).toContain('Coal');
  });
});

const SEED = 2026;
const HALL = 50;

/** A flat owned arena with a town hall and a Refinery, and nothing to pump crude. */
function refineryWorld(oil: number, policy: ResourceTradePolicy = 'reserve'): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey(`lp:${SEED}:r=false`, () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  me.era = 3;
  for (let y = 40; y < 60; y++) {
    for (let x = 40; x < 60; x++) {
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
  const place = (x: number, st: StructureType): void => {
    const t = w.tiles[HALL][x];
    t.structure = st;
    t.level = 1;
    t.hp = t.maxHp = 500;
  };
  place(HALL, 'town_hall');
  place(HALL + 2, 'refinery');
  for (let x = HALL; x <= HALL + 3; x++) {
    const road = w.tiles[HALL + 1][x];
    road.structure = 'road';
    road.hp = road.maxHp = 100;
  }
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.oil = oil;
  me.oilTradePolicy = policy;
  return { w, me };
}

const reload = (w: WorldState): WorldState => WorldState.deserialize(w.serialize());

describe('reserved oil is used once per tick', () => {
  it('ten bills in one tick take 1 ton', () => {
    const { w, me } = refineryWorld(50);
    const { report: r } = evaluateBusinessEcosystem(w.tiles, me);
    expect(r.oilFeedTons).toBe(1);
    for (let i = 0; i < 10; i++) billReserveFeed({ totalTicks: 7 }, me, r);
    expect(me.oil).toBe(49);
    billReserveFeed({ totalTicks: 8 }, me, r);
    expect(me.oil).toBe(48);
  });

  it('coal and oil are both billed on the same tick', () => {
    const { w, me } = refineryWorld(50);
    const { report: r } = evaluateBusinessEcosystem(w.tiles, me);
    me.coal = 20;
    const both = { ...r, coalFeedTons: 1, oilFeedTons: 1 };
    for (let i = 0; i < 3; i++) billReserveFeed({ totalTicks: 7 }, me, both);
    expect([me.coal, me.oil]).toEqual([19, 49]);
  });

  it('a live tick uses exactly 1 ton, and re-evaluating or reloading uses none', () => {
    const { w, me } = refineryWorld(50);
    for (let i = 0; i < 10; i++) evaluateCitySystems(w);
    expect(me.oil).toBeGreaterThanOrEqual(49);
    w.stepWorldTick();
    const afterTick = me.oil!;
    for (let i = 0; i < 10; i++) evaluateCitySystems(w, { reuseBorders: true });
    expect(me.oil).toBe(afterTick);
    w.stepWorldTick();
    expect(me.oil).toBeCloseTo(afterTick - 1, 2);
    const loaded = reload(w);
    expect(loaded.getChosenCiv().oil).toBe(me.oil);
    expect(reload(loaded).getChosenCiv().oil).toBe(me.oil);
  });

  it('the top-bar rate and tooltip include the ton (reserve)', () => {
    const { w, me } = refineryWorld(50);
    w.stepWorldTick();
    const econ = computeEconomyBreakdown(w, me);
    const rate = oilNetPerTick(me, econ);
    const before = me.oil!;
    w.stepWorldTick();
    expect(rate).toBeCloseTo(-1, 2);
    expect(me.oil! - before).toBeCloseTo(rate, 2);
    expect(oilChipView(me, econ).title).toContain('1.0 to your Refineries');
  });

  it('balanced: the ton comes out first, then the sale', () => {
    const { w, me } = refineryWorld(100, 'balanced');
    w.stepWorldTick();
    const econ = computeEconomyBreakdown(w, me);
    const expected = Math.round(oilSaleForPolicy(me.oil! - 1, true, 'balanced').gold * 10) / 10;
    expect(econ.oilSalesGoldPerTick).toBe(expected);
    const rate = oilNetPerTick(me, econ);
    const before = me.oil!;
    w.stepWorldTick();
    expect(me.oil! - before).toBeCloseTo(rate, 1);
  });
});

describe('each policy button says what it does', () => {
  it('has its own words, in plain language', () => {
    const texts = (['coal', 'oil'] as const).flatMap((res) =>
      (['export', 'balanced', 'reserve'] as const).map((p) => reservePolicyText(res, p))
    );
    expect(new Set(texts).size).toBe(6);
    for (const t of texts) expect(t).not.toMatch(/_|undefined|NaN/);
    expect(reservePolicyText('oil', 'reserve')).toContain('Refiner');
    expect(reservePolicyText('oil', 'reserve')).toContain(`${Math.round((RESERVE_OIL_VALUE_MULT - 1) * 100)}% more`);
    expect(reservePolicyText('oil', 'export')).toContain('does not run a Refinery');
    expect(reservePolicyText('coal', 'export')).toContain('does not feed');
  });

  it('puts them on the buttons and spells out the one in force', () => {
    const { m } = depot();
    const civ = reserveOil();
    const html = renderSupplyChain(evaluateSpatialSupplyChain({ tiles: m, units: [] } as never, civ), report(m, civ), civ);
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
    for (const res of ['coal', 'oil'] as const) {
      for (const p of ['export', 'balanced', 'reserve'] as const) {
        expect(html).toContain(`data-resource-policy="${res}:${p}" title="${esc(reservePolicyText(res, p))}"`);
      }
    }
    expect(html).toContain(`data-policy-text="oil">${esc(reservePolicyText('oil', 'reserve'))}<`);
    expect(html).toContain(`data-policy-text="coal">${esc(reservePolicyText('coal', 'export'))}<`);
  });
});

describe('"Who is waiting for goods?" stays truthful about oil', () => {
  it('offers Reserve to a dry refinery when that would work, and it does', () => {
    const { m, refinery } = depot();
    const civ = reserveOil(50, 'export');
    const s = waiting(m, civ, 'refinery');
    expect(s.commodity).toBe('crude_oil');
    expect(s.fix).toContain('switch Oil to Reserve below');

    civ.oilTradePolicy = 'reserve';
    expect(noteOf(m, refinery, civ)).toContain('receives Crude Oil');
  });

  it('offers it through a warehouse too, and it works', () => {
    const m = land(60, 8);
    put(m, 3, 3, 'cargo_quay'); // the stockpile comes in here, 33 tiles from the refinery
    put(m, 19, 3, 'warehouse');
    const refinery = put(m, 36, 3, 'refinery');
    row(m, 4, 3, 40);
    const civ = civOf({ oil: 50, oilTradePolicy: 'export', capital: { x: 3, y: 3 } });
    const s = waiting(m, civ, 'refinery');
    if (!s.fix.includes('switch Oil to Reserve below')) throw new Error(s.fix);
    civ.oilTradePolicy = 'reserve';
    expect(noteOf(m, refinery, civ)).toContain('receives Crude Oil');
  });

  it('does not offer it when the stockpile cannot reach the refinery, or holds under a ton', () => {
    const { m } = depot();
    expect(waiting(m, reserveOil(0.5, 'export'), 'refinery').fix).not.toContain('switch Oil');
    for (let x = 8; x <= 11; x++) put(m, x, 4, 'none');
    expect(waiting(m, reserveOil(50, 'export'), 'refinery').fix).not.toContain('switch Oil');
  });

  it('says it is the stockpile that has run out of room', () => {
    const m = land(60, 8);
    put(m, 5, 3, 'town_hall');
    const refineries = [8, 10, 12, 14, 16, 18, 20, 22].map((x) => put(m, x, 3, 'refinery'));
    row(m, 4, 4, 24);
    const civ = civOf({ oil: 50, oilTradePolicy: 'reserve', capital: { x: 5, y: 3 } });
    expect(refineries.filter((t) => noteOf(m, t, civ).includes('receives Crude Oil'))).toHaveLength(6);
    expect(waiting(m, civ, 'refinery').fix).toContain('stockpiled oil only stretches to a few buildings');
  });
});
