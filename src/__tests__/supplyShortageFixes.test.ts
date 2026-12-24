/**
 * Review fixes for "Who is waiting for goods?" and the reserved coal feed: what it costs, where the coal goes in, and
 * that every line of advice is true and can be followed.
 */
import { describe, expect, it } from 'vitest';
import type { Civilization, CommodityKind, EraId, ResourceNode, StructureType, SupplyShortage, Tile } from '../types.ts';
import { evaluateBusinessEcosystem, getBusinessTileCommodities } from '../sim/businessEcosystem.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { buildFreightComponents } from '../sim/freightComponents.ts';
import { listSupplyShortages, type SupplyMarket } from '../sim/supplyShortages.ts';

const civOf = (era: EraId = 3, extra: Partial<Civilization> = {}): Civilization =>
  ({ id: 1, era, population: 400, ...extra }) as unknown as Civilization;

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

function row(m: Tile[][], y: number, x0: number, x1: number, st: StructureType = 'road'): void {
  for (let x = x0; x <= x1; x++) put(m, x, y, st);
}

function deposit(m: Tile[][], x: number, y: number, node: ResourceNode): Tile {
  m[y][x].resourceNode = node;
  (m[y][x] as { resourceAmount?: number }).resourceAmount = 100;
  return m[y][x];
}

const report = (m: Tile[][], civ = civOf()) => evaluateBusinessEcosystem(m, civ).report;
const list = (m: Tile[][], civ = civOf()): SupplyShortage[] => report(m, civ).shortages!;
const noteOf = (m: Tile[][], t: Tile, civ = civOf()): string =>
  evaluateBusinessEcosystem(m, civ).tileBonuses.get(t)!.note;

/** The advice for one building that only goes without `kind`, with no supplier anywhere. */
function adviceFor(m: Tile[][], buyer: Tile, kind: CommodityKind, civ = civOf()): string {
  const market: SupplyMarket = {
    tiles: m,
    civ,
    civTiles: m.flat(),
    freight: buildFreightComponents(m, civ),
    suppliers: new Map(),
    capacityLeft: new Map(),
    hubs: [],
    ports: [],
    coalFeedTile: undefined,
    coalFeeding: false,
    makes: getBusinessTileCommodities,
  };
  return listSupplyShortages(market, [{ buyer, misses: [{ kind, range: 24, reason: 'no_supplier' }] }]).shortages[0].fix;
}

/** An empty flat corner of a real world, all the player's. */
function arena(): { w: WorldState; me: Civilization; put: (x: number, y: number, st: StructureType) => Tile } {
  const w = new WorldState('living_pantheon', 2026);
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (const r of w.tiles) {
    for (const t of r) {
      Object.assign(t, {
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        resourceNode: 'none',
        resourceAmount: 0,
        ownerCivId: null,
        buildProgress: 100,
        multiTileOrigin: null,
        multiTileSize: null,
      });
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  const at = (x: number, y: number, st: StructureType): Tile => {
    const t = w.tiles[y][x];
    Object.assign(t, { structure: st, ownerCivId: me.id, buildProgress: 100 });
    t.level = 1;
    t.hp = t.maxHp = 500;
    return t;
  };
  return { w, me, put: at };
}

describe('what the list costs', () => {
  it('looks for deposits in one pass over the map, however many buildings are waiting', () => {
    const m = land(100, 100);
    for (let y = 2; y < 98; y += 8) for (let x = 2; x < 98; x += 8) put(m, x, y, 'forge');
    let reads = 0;
    for (const t of m.flat()) {
      Object.defineProperty(t, 'resourceNode', {
        get: () => {
          reads++;
          return 'none';
        },
      });
    }
    expect(report(m).waitingBuildingCount).toBe(144);
    expect(reads).toBeLessThan(3 * 100 * 100);
  });

  it('writes the list for the player only, and for a civ the moment the player takes it over', () => {
    const { w, me, put: at } = arena();
    const rival = w.civs.find((c) => c.id !== me.id && c.isAlive)!;
    for (const [civ, y] of [
      [me, 40],
      [rival, 80],
    ] as const) {
      for (let x = 40; x <= 48; x++) at(x, y, 'road').ownerCivId = civ.id;
      at(44, y - 1, 'grocer').ownerCivId = civ.id;
    }
    evaluateCitySystems(w);
    expect(me.businessEcosystem!.shortages!.length).toBeGreaterThan(0);
    expect(rival.businessEcosystem!.shortages).toBeUndefined();
    expect(rival.businessEcosystem!.waitingBuildingCount).toBeUndefined();

    w.setChosenCiv(rival.id);
    expect(rival.businessEcosystem!.shortages!.length).toBeGreaterThan(0);
  });
});

describe('where reserved coal goes in', () => {
  const reserve = () => civOf(2, { coal: 50, coalTradePolicy: 'reserve' });

  /** A warehouse on a road of its own, first in map order, and a steel mill on another road far below. */
  function island(): { m: Tile[][]; mill: Tile } {
    const m = land(60, 40);
    put(m, 5, 2, 'warehouse');
    row(m, 3, 3, 8);
    const mill = put(m, 30, 30, 'steel_mill');
    row(m, 31, 20, 40);
    return { m, mill };
  }

  it('through the warehouse joined to the mill, not a stray one elsewhere', () => {
    const { m, mill } = island();
    put(m, 22, 30, 'warehouse');
    expect(noteOf(m, mill, reserve())).toContain('receives Coal');
    expect(report(m, reserve()).coalFeedTons).toBe(1);
  });

  it('through a port joined to the mill when no warehouse is', () => {
    const { m, mill } = island();
    put(m, 22, 30, 'cargo_quay');
    expect(noteOf(m, mill, reserve())).toContain('receives Coal');
  });

  it('through the town hall when that is what reaches the mill', () => {
    const { m, mill } = island();
    put(m, 22, 30, 'town_hall');
    expect(noteOf(m, mill, { ...reserve(), capital: { x: 22, y: 30 } })).toContain('receives Coal');
  });

  it('burns nothing that reaches nobody, unless a power plant is taking it', () => {
    const { m, mill } = island();
    expect(noteOf(m, mill, reserve())).not.toContain('receives Coal');
    expect(report(m, reserve()).coalFeedTons).toBe(0);

    put(m, 50, 10, 'power_plant');
    expect(report(m, reserve()).coalFeedTons).toBe(1);
  });
});

describe('a maker that is still being built', () => {
  /** A forge wants ore, stone or coal; there is a free stone deposit beside it. */
  function quarry(node: ResourceNode): Tile[][] {
    const m = land(30, 8);
    put(m, 10, 3, 'forge');
    row(m, 4, 4, 20);
    deposit(m, 14, 3, node);
    put(m, 14, 3, 'mine').buildProgress = 40;
    return m;
  }

  it('is only promised for what its deposit gives', () => {
    const gold = quarry('gold_ore');
    deposit(gold, 16, 3, 'stone');
    const [ore] = list(gold, civOf(1));
    expect(ore.commodity).toBe('raw_ore');
    expect(ore.fix).toBe('A Stone & Ore Mine at (14,3) is still being built. It will supply this once it is finished.');

    const [stone] = list(quarry('stone'), civOf(1));
    expect(stone.commodity).toBe('raw_stone');
    expect(stone.fix).toContain('still being built');
  });

  it('needs its road too', () => {
    const m = land(30, 8);
    put(m, 10, 3, 'grocer');
    row(m, 4, 4, 11);
    put(m, 20, 3, 'farm').buildProgress = 40;
    expect(list(m)[0].fix).toContain('Join the two by road');
  });

  it('that is a refinery still needs crude oil', () => {
    const m = land(30, 8);
    const buyer = put(m, 10, 3, 'factory');
    put(m, 14, 3, 'refinery').buildProgress = 40;
    row(m, 4, 4, 20);
    const fix = adviceFor(m, buyer, 'refined_fuel');
    expect(fix).toContain('Oil Refinery at (14,3) is still being built');
    expect(fix).toContain('crude oil');
    expect(fix).not.toContain('It will supply this');
  });
});

describe('a maker that exists but supplies nothing', () => {
  const town = (): { m: Tile[][]; brewery: Tile } => {
    const m = land(30, 8);
    const brewery = put(m, 10, 3, 'brewery');
    row(m, 4, 4, 20);
    return { m, brewery };
  };

  it('is named as closed', () => {
    const { m } = town();
    put(m, 14, 3, 'farm').vacantSince = 5;
    const [s] = list(m);
    expect(s.fix).toContain('Granary Farm at (14,3)');
    expect(s.fix).toContain('closed');
    expect(s.fix).not.toContain('Nothing in your city');
  });

  it('is named as blockaded', () => {
    const { m } = town();
    put(m, 14, 3, 'cargo_quay').blockaded = true;
    const [s] = list(m);
    expect(s.fix).toContain('Cargo Quay at (14,3)');
    expect(s.fix).toContain('blockaded');
    expect(s.fix).not.toContain('Nothing in your city');
  });

  it('is named as dug out', () => {
    const m = land(30, 8);
    const forge = put(m, 10, 3, 'forge');
    row(m, 4, 4, 20);
    put(m, 14, 3, 'coal_mine');
    deposit(m, 16, 3, 'coal');
    const fix = adviceFor(m, forge, 'coal_fuel', civOf(1));
    expect(fix).toContain('Coal Mine at (14,3) has dug out its seam');
    expect(fix).toContain('free coal seam at (16,3)');
  });

  it('is the waiting hub itself, which cannot supply itself', () => {
    const m = land(30, 8);
    put(m, 10, 3, 'logistics_hub');
    row(m, 4, 4, 20);
    const [s] = list(m);
    expect(s.commodity).toBe('manufactured_goods');
    expect(s.fix).not.toContain('Nothing in your city');
    expect(s.fix).toContain('cannot supply itself');
    expect(s.fix).toContain('Supply Warehouse');
  });
});

describe('suggested deposits can be built on', () => {
  const blocked: [string, (t: Tile) => void][] = [
    ['under a Bullet Rail deck', (t) => (t.elevatedDeck = { kind: 'hsr' })],
    ['under an elevated highway', (t) => (t.elevatedDeck = { kind: 'highway' })],
    ['on a tunnel mouth', (t) => (t.isTunnel = true)],
    ['on a sunken highway', (t) => (t.sunkenHighway = true)],
    ['on a historic tile', (t) => (t.historic = true)],
  ];

  it.each(blocked)('never one %s, which placement refuses', (_name, obstruct) => {
    const { w, me, put: at } = arena();
    at(50, 50, 'forge');
    for (let x = 44; x <= 66; x++) at(x, 51, 'road');
    for (const x of [54, 58]) Object.assign(w.tiles[50][x], { resourceNode: 'coal', resourceAmount: 300 });
    obstruct(w.tiles[50][54]);

    const fix = evaluateBusinessEcosystem(w.tiles, me).report.shortages!.find((s) => s.structure === 'forge')!.fix;
    expect(fix).toContain('coal seam at (58,50)');
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 54, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 58, y: 50 }]).appliedCount).toBe(1);
  });
});

describe('the panel switches, with the game paused', () => {
  const forgeFix = (me: Civilization): string =>
    me.businessEcosystem!.shortages!.find((s) => s.structure === 'forge')?.fix ?? '';

  it('the coal policy takes its old advice away at once', () => {
    const { w, me, put: at } = arena();
    for (let x = 44; x <= 60; x++) at(x, 51, 'road');
    at(50, 50, 'forge');
    at(54, 50, 'warehouse');
    me.coal = 30;
    me.coalTradePolicy = 'export';
    evaluateCitySystems(w);
    expect(forgeFix(me)).toContain('switch Coal to Reserve');

    const ticks = w.totalTicks;
    w.setResourceTradePolicy('coal', 'reserve');
    expect(forgeFix(me)).toBe('');
    expect(w.totalTicks).toBe(ticks);
    expect(me.coal).toBe(30);
  });

  it('a port import does too', () => {
    const { w, me, put: at } = arena();
    for (let x = 44; x <= 60; x++) at(x, 51, 'road');
    at(50, 50, 'forge');
    at(54, 50, 'cargo_quay');
    me.gold = 500;
    me.era = 2;
    evaluateCitySystems(w);
    expect(forgeFix(me)).toContain('switch on Imported Ore & Steel Feed');

    w.setPortImport('ore', true);
    expect(me.portImports?.ore).toBe(true);
    expect(forgeFix(me)).toBe('');
  });
});
