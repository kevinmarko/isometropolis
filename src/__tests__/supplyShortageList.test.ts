/**
 * S5: "Who is waiting for goods?". The supply panel used to give only counts; it now lists the buildings that receive
 * none of the goods they look for, grouped by cause, with a place to jump to and something that really fixes it.
 */
import { describe, expect, it } from 'vitest';
import type { Civilization, EraId, ResourceNode, StructureType, SupplyShortage, Tile } from '../types.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { ERA_DEFS, STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { renderSupplyChain } from '../ui/supplyChainView.ts';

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

function deposit(m: Tile[][], x: number, y: number, node: ResourceNode): void {
  m[y][x].resourceNode = node;
  (m[y][x] as { resourceAmount?: number }).resourceAmount = 100;
}

const report = (m: Tile[][], civ = civOf()) => evaluateBusinessEcosystem(m, civ).report;
const list = (m: Tile[][], civ = civOf()): SupplyShortage[] => report(m, civ).shortages!;
const served = (m: Tile[][], t: Tile, civ = civOf()): boolean =>
  /^(Stocked|B2B Linked)/.test(evaluateBusinessEcosystem(m, civ).tileBonuses.get(t)!.note);

describe('each reason has its own fix, and following it works', () => {
  it('nobody makes it: build the maker', () => {
    const m = land(30, 8);
    const shop = put(m, 10, 3, 'grocer');
    row(m, 4, 4, 20);
    const [s, ...rest] = list(m);
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ x: 10, y: 3, structure: 'grocer', commodity: 'grain_food', reason: 'no_supplier', count: 1 });
    expect(s.fix).toBe('Nothing in your city makes grain yet. Build a Granary Farm within 22 tiles of it and join the two by road.');

    put(m, 14, 3, 'farm');
    expect(served(m, shop)).toBe(true);
    expect(list(m)).toEqual([]);
    expect(report(m).waitingBuildingCount).toBe(0);
  });

  it('a maker is still going up: wait for it rather than build a second', () => {
    const m = land(30, 8);
    put(m, 10, 3, 'grocer');
    row(m, 4, 4, 20);
    put(m, 14, 3, 'farm').buildProgress = 40;
    expect(list(m)[0].fix).toBe('A Granary Farm at (14,3) is still being built. It will supply this once it is finished.');
  });

  it('not joined up: build the road to the maker named', () => {
    const m = land(30, 8);
    put(m, 4, 3, 'farm');
    const shop = put(m, 14, 3, 'grocer');
    row(m, 4, 4, 6);
    row(m, 4, 13, 15);
    const [s] = list(m);
    expect(s).toMatchObject({ reason: 'not_connected', commodity: 'grain_food', x: 14, y: 3 });
    expect(s.fix).toContain('Granary Farm at (4,3)');
    expect(s.fix).toMatch(/road/i);

    row(m, 4, 7, 12);
    expect(served(m, shop)).toBe(true);
  });

  it('not joined up to the warehouse that would pass the goods on', () => {
    const m = land(60, 8);
    put(m, 5, 3, 'farm');
    const shop = put(m, 33, 3, 'grocer'); // 28 tiles: only a warehouse can cover it
    put(m, 19, 3, 'warehouse');
    row(m, 4, 5, 20);
    row(m, 4, 30, 34);
    const [s] = list(m);
    expect(s.reason).toBe('not_connected');
    expect(s.fix).toContain('Supply Warehouse at (19,3)');

    row(m, 4, 21, 29);
    expect(served(m, shop)).toBe(true);
  });

  it('too far: a warehouse halfway, only where one reaches both ends', () => {
    const m = land(100, 8);
    put(m, 4, 3, 'farm');
    const shop = put(m, 34, 3, 'grocer'); // 30 tiles
    row(m, 4, 4, 90);
    const [s] = list(m);
    expect(s).toMatchObject({ reason: 'too_far', commodity: 'grain_food' });
    expect(s.fix).toContain('30 tiles away');
    expect(s.fix).toContain('Supply Warehouse about halfway to the Granary Farm at (4,3)');

    put(m, 19, 3, 'warehouse');
    expect(served(m, shop)).toBe(true);
  });

  it('much too far: the bigger hub from Age II on, and in Age I only a closer farm', () => {
    const m = land(100, 8);
    put(m, 4, 3, 'farm');
    const shop = put(m, 54, 3, 'grocer'); // 50 tiles: two warehouses' reach is not enough
    row(m, 4, 4, 90);
    const young = list(m, civOf(1))[0].fix;
    expect(young).not.toContain('Hub');
    expect(young).not.toContain('Warehouse');
    expect(young).toContain('Granary Farm within 22 tiles');

    expect(list(m, civOf(2))[0].fix).toContain('Fulfillment & Cold-Storage Hub about halfway');
    put(m, 29, 3, 'logistics_hub');
    expect(served(m, shop, civOf(2))).toBe(true);
  });

  it('fully booked: another maker serves the ones left over', () => {
    const m = land(30, 8);
    put(m, 8, 3, 'farm');
    row(m, 4, 4, 20);
    const shops = [9, 10, 11, 12, 13, 14].map((x) => put(m, x, 3, 'grocer'));
    const [s] = list(m);
    expect(s).toMatchObject({ reason: 'supplier_full', commodity: 'grain_food', count: 2, x: 13, y: 3 });
    expect(s.fix).toBe(
      'Every maker of grain that can reach it is already fully booked. Build another Granary Farm close to it (within 22 tiles) and join the two by road. The nearest buyers are served first.'
    );

    put(m, 15, 3, 'farm');
    for (const t of shops) expect(served(m, t)).toBe(true);
    expect(list(m)).toEqual([]);
  });

  it('a fully booked warehouse is named as the limit', () => {
    const m = land(60, 9);
    put(m, 4, 3, 'farm').level = 4;
    row(m, 4, 4, 45);
    put(m, 20, 5, 'warehouse'); // passes on 8
    for (let x = 29; x <= 38; x++) put(m, x, 5, 'grocer');
    const [s] = list(m);
    expect(s).toMatchObject({ reason: 'supplier_full', count: 2 });
    expect(s.fix).toContain('The Supply Warehouse that would pass it grain is fully booked.');
  });

  it('gives the four reasons four different texts', () => {
    const fixes = new Set<string>();
    const bare = land(100, 8);
    put(bare, 34, 3, 'grocer');
    row(bare, 4, 4, 90);
    fixes.add(list(bare)[0].fix);
    put(bare, 4, 3, 'farm');
    fixes.add(list(bare)[0].fix);
    bare[4][15].structure = 'none';
    put(bare, 20, 3, 'farm');
    bare[4][27].structure = 'none';
    fixes.add(list(bare)[0].fix);
    bare[4][27].structure = 'road';
    for (let x = 35; x <= 39; x++) put(bare, x, 3, 'grocer'); // the near farm supplies 4
    fixes.add(list(bare)[0].fix);
    expect(fixes.size).toBe(4);
  });
});

describe('goods that come out of the ground', () => {
  it('point at a free seam that can supply the building, and the mine there does', () => {
    const m = land(30, 8);
    const forge = put(m, 10, 3, 'forge');
    row(m, 4, 4, 20);
    deposit(m, 14, 3, 'coal');
    const [s] = list(m, civOf(1));
    expect(s).toMatchObject({ reason: 'no_supplier', commodity: 'coal_fuel' });
    expect(s.fix).toContain('Build a Coal Mine on the free coal seam at (14,3) and join it by road.');

    put(m, 14, 3, 'coal_mine');
    expect(served(m, forge, civOf(1))).toBe(true);
  });

  it('never tell the player to mine a seam that is not there', () => {
    const m = land(30, 8);
    put(m, 10, 3, 'forge');
    row(m, 4, 4, 20);
    const [s] = list(m, civOf(1));
    expect(s.fix).toContain('no free gold-ore deposit close enough');
    expect(s.fix).not.toContain('Build a');
  });

  it('offer the stockpiled coal when switching it on would reach the building', () => {
    const m = land(30, 8);
    const forge = put(m, 10, 3, 'forge');
    row(m, 4, 4, 20);
    put(m, 14, 3, 'warehouse');
    const civ = civOf(1, { coal: 30, coalTradePolicy: 'export' });
    const s = list(m, civ).find((x) => x.structure === 'forge')!;
    expect(s.fix).toContain('switch Coal to Reserve below');
    expect(served(m, forge, civOf(1, { coal: 30, coalTradePolicy: 'reserve' }))).toBe(true);
  });

  it('offer an import when a working port can deliver it', () => {
    const m = land(30, 8);
    const forge = put(m, 10, 3, 'forge');
    row(m, 4, 4, 20);
    put(m, 14, 3, 'cargo_quay');
    const civ = civOf(2, { gold: 100 });
    const s = list(m, civ).find((x) => x.structure === 'forge')!;
    expect(s.fix).toContain('switch on Imported Ore & Steel Feed below');
    const importing = civOf(2, { gold: 100, portImports: { enabled: true, ore: true } as Civilization['portImports'] });
    expect(served(m, forge, importing)).toBe(true);
  });
});

/** Every kind of buyer, spread out with no roads at all: many different causes. */
function scattered(): { m: Tile[][]; owned: Tile[] } {
  const m = land(120, 90);
  const buyers: StructureType[] = [
    'furniture_mill', 'brewery', 'forge', 'refinery', 'semiconductor_fab', 'boutique_arcade', 'cocktail_bar', 'market',
    'steel_mill', 'auto_plant', 'showroom', 'business_park', 'grocer', 'grocer', 'grocer',
  ];
  buyers.forEach((st, i) => put(m, 5 + (i % 5) * 25, 5 + Math.floor(i / 5) * 30, st));
  return { m, owned: m.flat() };
}

describe('the list itself', () => {
  it('holds at most 8 causes, the one with most buildings first, the same every time', () => {
    const { m, owned } = scattered();
    const r = evaluateBusinessEcosystem(m, civOf(), owned).report;
    expect(r.shortages!.length).toBe(8);
    const counts = r.shortages!.map((s) => s.count);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(r.waitingBuildingCount).toBeGreaterThan(counts.reduce((a, b) => a + b, 0));
    // each building is counted once however many goods it is missing
    expect(r.waitingBuildingCount).toBeLessThanOrEqual(15);
    const again = evaluateBusinessEcosystem(m, civOf(), [...owned].reverse()).report;
    expect(again.shortages).toEqual(r.shortages);
    expect(evaluateBusinessEcosystem(m, civOf()).report.shortages).toEqual(r.shortages);
  });

  it('leaves out a shop that only the delivery trucks cannot stock: the problem cards cover it', () => {
    const m = land(30, 8);
    put(m, 8, 3, 'farm');
    row(m, 4, 4, 20);
    put(m, 10, 3, 'grocer').stockout = true;
    expect(list(m)).toEqual([]);
  });

  it('suggests only what the age of the city can build', () => {
    const later = (era: number) =>
      Object.values(STRUCTURE_DEFS)
        .filter((d) => d.minEra > era)
        .map((d) => d.label);
    for (const era of [1, 2] as const) {
      const { m } = scattered();
      for (const s of list(m, civOf(era))) {
        for (const label of later(era)) {
          if (s.fix.includes(label)) expect(s.fix, s.fix).toContain(`Reach ${ERA_DEFS[STRUCTURE_DEFS_BY_LABEL[label].minEra].name}`);
        }
      }
    }
  });

  it('shows each cause with a jump button and no internal names', () => {
    const { m } = scattered();
    const r = report(m);
    const sp = evaluateSpatialSupplyChain({ tiles: m, districts: [] }, civOf());
    const html = renderSupplyChain(sp, r);
    expect(html).toContain('Who is waiting for goods?');
    for (const s of r.shortages!) expect(html).toContain(`data-supply-jump="${s.x},${s.y}"`);
    const text = html.replace(/<[^>]*>/g, ' ');
    expect(text).not.toMatch(/[a-z]+_[a-z]+/);
    for (const s of r.shortages!) expect(s.fix).not.toMatch(/[a-z]+_[a-z]+|undefined|NaN/);
    // a report saved before the list existed still draws
    expect(renderSupplyChain(sp, { ...r, shortages: undefined, waitingBuildingCount: undefined })).not.toContain('Who is waiting');
  });

  it('shows the extra goods that the city really gets from its trade links', () => {
    const town = (gap: boolean) => {
      const w = new WorldState('living_pantheon', 2026);
      const civ = w.getChosenCiv();
      for (const r of w.tiles) {
        for (const t of r) {
          t.structure = 'none';
          t.resourceNode = 'none';
          t.terrain = 'grass';
          t.elevation = 1;
          t.ownerCivId = null;
          t.multiTileOrigin = null;
        }
      }
      const at = (x: number, y: number, st: StructureType) => {
        Object.assign(w.tiles[y][x], { structure: st, buildProgress: 100, ownerCivId: civ.id });
      };
      for (let x = 60; x <= 76; x++) if (!gap || x !== 68) at(x, 64, 'road');
      at(62, 63, 'lumber_camp');
      at(74, 63, 'furniture_mill');
      const sys = evaluateCitySystems(w).get(civ.id)!;
      return { w, civ, goods: sys.domesticGoodsProduced! };
    };
    const linked = town(false);
    const eco = linked.civ.businessEcosystem!;
    expect(eco.b2bGoodsBonus).toBeGreaterThan(0);
    expect(linked.goods - town(true).goods).toBeCloseTo(eco.b2bGoodsBonus!, 1);
    const html = renderSupplyChain(evaluateSpatialSupplyChain(linked.w, linked.civ), eco);
    expect(html).toContain(`(+${eco.b2bGoodsBonus} goods)`);
  });
});

const STRUCTURE_DEFS_BY_LABEL = Object.fromEntries(Object.values(STRUCTURE_DEFS).map((d) => [d.label, d]));
