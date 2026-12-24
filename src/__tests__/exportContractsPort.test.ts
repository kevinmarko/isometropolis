/**
 * S7: export contracts need a port and carry a risk. Only the port fills an order, coal and crude orders ship from the
 * stockpile, and an order that is missed (or cancelled) costs the gold shown before it was accepted, once. Orders in
 * saves from before the penalty never cost anything.
 */
import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  EXPORT_CONTRACT_TICKS,
  acceptExportContract,
  cancelExportContract,
  hasExportPort,
  isPortRoad,
  recordFreightDeliveryProfit,
  refreshExportContracts,
  stepExportContractsTick,
} from '../sim/exportContracts.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { coalChipView, coalNetPerTick } from '../ui/coalDisplay.ts';
import { oilNetPerTick } from '../ui/oilDisplay.ts';
import { renderSupplyChain } from '../ui/supplyChainView.ts';
import type { Civilization, ExportContract, StructureType, Tile } from '../types.ts';

const civWith = (extra: Partial<Civilization> = {}): Civilization =>
  ({ id: 1, era: 1, gold: 500, ...extra }) as unknown as Civilization;

/** The offer for `chain`, fresh from the board. */
function offer(civ: Civilization, chain: ExportContract['chain'], tick = 0): ExportContract {
  return refreshExportContracts(civ, tick).find((c) => c.chain === chain && c.status === 'available')!;
}

function running(civ: Civilization, chain: ExportContract['chain'], tick = 0): ExportContract {
  const c = offer(civ, chain, tick);
  expect(acceptExportContract(civ, c.id, tick)).toBe(true);
  return c;
}

/** Ticks the board (with a port unless told) from `from` for `n` ticks. */
function ship(civ: Civilization, from: number, n: number, port = true, produced = {}): void {
  for (let t = from; t < from + n; t++) stepExportContractsTick({ totalTicks: t }, civ, port, produced);
}

describe('only the port fills an order', () => {
  it('a city delivery earns its gold but fills nothing; a delivery to the port does', () => {
    const civ = civWith();
    const c = running(civ, 'food');
    recordFreightDeliveryProfit(civ, 'food', 5, 1);
    expect(c.deliveredUnits).toBe(0);
    expect(civ.gold).toBe(505);
    recordFreightDeliveryProfit(civ, 'food', 5, 1, { export: true });
    expect(c.deliveredUnits).toBe(1);
    expect(civ.gold).toBeGreaterThan(510);
  });

  it('no port, no progress', () => {
    const civ = civWith({ oil: 100, coal: 100 });
    const food = running(civ, 'food');
    const oil = running(civ, 'oil');
    ship(civ, 1, 5, false, { food: 40 });
    expect([food.deliveredUnits, oil.deliveredUnits, civ.oil]).toEqual([0, 0, 100]);
    ship(civ, 6, 1, true, { food: 40 });
    expect(food.deliveredUnits).toBeGreaterThan(0);
    expect(oil.deliveredUnits).toBeGreaterThan(0);
  });

  it('knows a road that touches a working port', () => {
    const tiles = Array.from({ length: 6 }, (_, y) =>
      Array.from(
        { length: 6 },
        (_, x) => ({ x, y, structure: 'none', ownerCivId: 1, buildProgress: 100, multiTileOrigin: null }) as unknown as Tile
      )
    );
    tiles[2][2].structure = 'cargo_quay';
    expect(isPortRoad(tiles, 1, 3, 3)).toBe(true);
    expect(isPortRoad(tiles, 1, 4, 2)).toBe(false);
    expect(isPortRoad(tiles, 2, 3, 3)).toBe(false);
    tiles[2][2].blockaded = true;
    expect(isPortRoad(tiles, 1, 3, 3)).toBe(false);
    tiles[2][2].blockaded = false;
    tiles[2][2].buildProgress = 60;
    expect(isPortRoad(tiles, 1, 3, 3)).toBe(false);
  });
});

describe('coal and crude orders ship from the stockpile', () => {
  it('takes what is there, never below 0, and pays when the order is filled', () => {
    const civ = civWith({ oil: 12 });
    const c = running(civ, 'oil');
    expect(c.commodity).toBe('crude_oil');
    ship(civ, 1, 6);
    expect(c.deliveredUnits).toBe(12);
    expect(civ.oil).toBe(0);
    expect(civ.gold).toBe(500);

    civ.oil = 100;
    ship(civ, 7, 6);
    expect(c.status).toBe('completed');
    expect(c.deliveredUnits).toBe(c.targetUnits);
    expect(civ.oil).toBe(100 - (c.targetUnits - 12));
    expect(civ.gold).toBe(500 + c.rewardGold);
  });

  it('a city with no coal or oil of its own is not offered one', () => {
    const civ = civWith();
    const chains = refreshExportContracts(civ, 0).map((c) => c.chain);
    expect(chains).not.toContain('coal');
    expect(chains).not.toContain('oil');
  });
});

describe('a missed order costs what it said, once', () => {
  it('states a penalty on every new offer', () => {
    const civ = civWith({ oil: 0, coal: 0 });
    const offers = refreshExportContracts(civ, 0);
    expect(offers.length).toBe(6);
    for (const c of offers) expect(c.penaltyGold).toBe(Math.round(c.rewardGold / 2));
  });

  it('takes it at the deadline and never again', () => {
    const civ = civWith();
    const c = running(civ, 'food');
    const said: string[] = [];
    refreshExportContracts(civ, EXPORT_CONTRACT_TICKS, (m) => said.push(m));
    expect(civ.gold).toBe(500);
    for (let t = EXPORT_CONTRACT_TICKS + 1; t < EXPORT_CONTRACT_TICKS + 40; t++) {
      refreshExportContracts(civ, t, (m) => said.push(m));
    }
    expect(civ.gold).toBe(500 - c.penaltyGold!);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`${c.penaltyGold} gold`);
  });

  it('never takes more gold than the city has', () => {
    const civ = civWith({ gold: 3 });
    running(civ, 'food');
    refreshExportContracts(civ, EXPORT_CONTRACT_TICKS + 1);
    expect(civ.gold).toBe(0);
  });

  it('costs the same to cancel, so the deadline cannot be dodged', () => {
    const civ = civWith();
    const c = running(civ, 'food');
    expect(cancelExportContract(civ, c.id)).toBe(true);
    expect(civ.gold).toBe(500 - c.penaltyGold!);
    expect(c.status).toBe('available');
    expect(cancelExportContract(civ, c.id)).toBe(false);
    expect(civ.gold).toBe(500 - c.penaltyGold!);
  });

  it('a filled order costs nothing', () => {
    const civ = civWith({ coal: 500 });
    const c = running(civ, 'coal');
    ship(civ, 1, EXPORT_CONTRACT_TICKS + 5);
    expect(c.status).toBe('completed');
    expect(civ.gold).toBe(500 + c.rewardGold);
  });

  it('orders from before the penalty stay free, accepted before or after loading', () => {
    const civ = civWith();
    const accepted = running(civ, 'food');
    const waiting = offer(civ, 'timber');
    delete accepted.penaltyGold;
    delete waiting.penaltyGold;
    expect(acceptExportContract(civ, waiting.id, 0)).toBe(true);
    expect(cancelExportContract(civ, waiting.id)).toBe(true);
    expect(acceptExportContract(civ, waiting.id, 0)).toBe(true);
    refreshExportContracts(civ, EXPORT_CONTRACT_TICKS + 1);
    expect(civ.gold).toBe(500);
  });

  it('is refused without a port when the caller knows there is none', () => {
    const civ = civWith();
    const c = offer(civ, 'food');
    expect(acceptExportContract(civ, c.id, 0, false)).toBe(false);
    expect(c.status).toBe('available');
  });
});

const HALL = 50;

/** A flat owned arena with a town hall and, unless told, a finished Cargo Quay. */
function portWorld(port = true): { w: WorldState; me: Civilization; put: (x: number, y: number, st: StructureType) => Tile } {
  const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  me.era = 3;
  for (let y = 40; y < 62; y++) {
    for (let x = 40; x < 62; x++) {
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
  if (port) put(HALL + 4, HALL, 'cargo_quay');
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.gold = 500;
  evaluateCitySystems(w);
  return { w, me, put };
}

/** One truck makes the last step of its outward leg, to the road at (destX, HALL + 1). */
function driveTruck(w: WorldState, me: Civilization, destX: number): void {
  w.units.length = 0;
  w.spawnUnit({
    role: 'freight_truck',
    civId: me.id,
    x: destX - 0.2,
    y: HALL + 1.5,
    tx: destX + 0.5,
    ty: HALL + 1.5,
    state: 'move',
    homeX: destX - 2,
    homeY: HALL + 1,
    railDestX: destX,
    railDestY: HALL + 1,
    cargoChain: 'steel_auto',
    cargoValue: 5,
    carryType: 'none',
    carryAmount: 0,
    hp: 120,
    maxHp: 120,
    attack: 0,
    cooldown: 0,
    era: me.era,
    animPhase: 0,
    stateTimer: 0,
  });
  stepUnitsRealtime(w, 2.0);
}

describe('in the running city', () => {
  it('the city knows whether it has a working port', () => {
    expect(hasExportPort(portWorld().me)).toBe(true);
    expect(hasExportPort(portWorld(false).me)).toBe(false);
    const { w, me } = portWorld();
    w.tiles[HALL][HALL + 4].blockaded = true;
    evaluateCitySystems(w);
    expect(hasExportPort(me)).toBe(false);
  });

  it('a truck fills an order only when it drives to the port', () => {
    const { w, me, put } = portWorld();
    for (let x = HALL - 4; x <= HALL + 4; x++) put(x, HALL + 1, 'road');
    const c = running(me, 'steel_auto', w.totalTicks);
    driveTruck(w, me, HALL - 1);
    expect(c.deliveredUnits).toBe(0);
    driveTruck(w, me, HALL + 4);
    expect(c.deliveredUnits).toBe(1);
  });

  // The quay stands at (HALL + 4, HALL), the road runs along the row below it
  it.each([
    ['a showroom across the road from the quay', 'showroom' as const, HALL + 4, HALL + 4, HALL + 2],
    ['a forge sharing a stop that only touches the quay at a corner', 'forge' as const, HALL + 3, HALL + 2, HALL + 2],
    ['a factory beside the quay itself', 'factory' as const, HALL + 4, HALL + 5, HALL],
  ])('a local delivery to %s earns its gold but fills nothing', (_name, shop, destX, shopX, shopY) => {
    const { w, me, put } = portWorld();
    for (let x = HALL - 4; x <= HALL + 4; x++) put(x, HALL + 1, 'road');
    put(shopX, shopY, shop);
    const c = running(me, 'steel_auto', w.totalTicks);
    const gold = me.gold;
    driveTruck(w, me, destX);
    expect(me.gold).toBeGreaterThan(gold);
    expect(c.deliveredUnits).toBe(0);
  });

  it('save and load keep the terms, and the penalty is still taken once', () => {
    const { w, me } = portWorld(false);
    const c = running(me, 'food', w.totalTicks);
    const loaded = WorldState.deserialize(w.serialize());
    const civ = loaded.getChosenCiv();
    const kept = civ.exportContracts!.find((x) => x.id === c.id)!;
    expect(kept).toMatchObject({ status: 'active', penaltyGold: c.penaltyGold, deadlineTick: c.deadlineTick });
    loaded.totalTicks = c.deadlineTick! + 1;
    const gold = civ.gold;
    evaluateCitySystems(loaded);
    expect(civ.gold).toBe(gold - c.penaltyGold!);
    expect(loaded.chronicle.some((e) => e.text.includes('Export order missed'))).toBe(true);
    const again = WorldState.deserialize(loaded.serialize()).getChosenCiv();
    expect(again.gold).toBe(civ.gold);
    expect(again.exportContracts!.some((x) => x.id === c.id)).toBe(false);
  });

  it('the coal and oil rates include what the port ships', () => {
    const { w, me } = portWorld();
    me.coal = 200;
    me.oil = 200;
    me.coalTradePolicy = 'reserve';
    me.oilTradePolicy = 'reserve';
    w.stepWorldTick();
    running(me, 'coal', w.totalTicks);
    running(me, 'oil', w.totalTicks);
    const econ = computeEconomyBreakdown(w, me);
    const rates = [coalNetPerTick(me, econ), oilNetPerTick(me, econ)];
    const before = [me.coal!, me.oil!];
    const title = coalChipView(me, econ).title;
    w.stepWorldTick();
    expect(rates).toEqual([-5, -5]);
    expect([me.coal! - before[0], me.oil! - before[1]]).toEqual([-5, -5]);
    expect(title).toContain('5.0 tons to export');
  });
});

describe('the order board says the terms before you accept', () => {
  const board = (me: Civilization): string => renderSupplyChain(me.supplyChainReport!, me.businessEcosystem, me);
  const card = (html: string, id: string): string => html.split(`data-contract-id="${id}"`)[1].split('data-contract-id=')[0];

  it('without a port the button is off and says why', () => {
    const { w, me } = portWorld(false);
    const c = offer(me, 'food', w.totalTicks);
    const html = card(board(me), c.id);
    expect(html).toMatch(/data-accept-contract="[^"]+" disabled/);
    expect(html).toContain('Needs a working port');
    expect(html).toContain(`pay ${c.penaltyGold} gold`);
    expect(html).toContain(`${EXPORT_CONTRACT_TICKS} ticks`);
  });

  it('with a port it can be accepted, then shows the time left and the price of cancelling', () => {
    const { w, me } = portWorld();
    const c = offer(me, 'food', w.totalTicks);
    let html = card(board(me), c.id);
    expect(html).not.toContain('disabled');
    expect(html).toContain(`pay ${c.penaltyGold} gold`);
    expect(html).toContain('makes none of these');
    acceptExportContract(me, c.id, w.totalTicks);
    html = card(board(me), c.id);
    expect(html).toContain(`Cancel (pay ${c.penaltyGold} gold)`);
    expect(html).toContain('ticks left');
  });

  it('says so when an order costs nothing to miss', () => {
    const { w, me } = portWorld();
    const c = offer(me, 'food', w.totalTicks);
    delete c.penaltyGold;
    expect(card(board(me), c.id)).toContain('Missing it costs nothing');
  });
});
