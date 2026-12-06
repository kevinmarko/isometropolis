import { describe, expect, it } from 'vitest';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { MAX_SUPPLY_PROBLEMS, evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { renderSupplyChain, supplyHeadline } from '../ui/supplyChainView.ts';
import { MAP_SIZE, type SpatialSupplyChainReport, type StructureType } from '../types.ts';

function clearCiv(world: WorldState, civId: number): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId !== civId) continue;
      t.structure = 'none';
      t.zone = 'none';
      t.roadStyle = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.stockout = false;
      t.blockaded = false;
      t.districtId = null;
    }
  }
}

function carve(world: WorldState, civId: number, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = civId;
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.roadStyle = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.stockout = false;
      t.blockaded = false;
      t.bottleneckDelaySec = undefined;
      t.trafficLoad = 0;
      t.districtId = null;
    }
  }
}

function place(
  world: WorldState,
  civId: number,
  x: number,
  y: number,
  st: StructureType,
  w = 1,
  h = 1,
  districtId: number | null = null
): void {
  const def = STRUCTURE_DEFS[st];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[y + dy][x + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = 3;
      t.level = 2;
      t.zone = getStructureZoneCategory(st);
      t.zoneDensity = getStructureDensityTier(st);
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.waterPipe = true;
      t.roadConnected = true;
      t.districtId = districtId;
      t.multiTileOrigin = w === 1 && h === 1 ? null : { x, y };
      t.multiTileSize = w === 1 && h === 1 ? null : { w, h };
    }
  }
}

function newCity() {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.population = 90;
  clearCiv(world, civ.id);
  carve(world, civ.id, 55, 55, 95, 80);
  return { world, civ };
}

/** Farm + factory at the west end of a road at y=65, shops at the east end. */
function connectedChain(world: WorldState, civId: number, districtId: number | null = null): void {
  for (let x = 60; x <= 80; x++) place(world, civId, x, 65, 'road', 1, 1, districtId);
  place(world, civId, 61, 64, 'farm', 1, 1, districtId);
  place(world, civId, 63, 64, 'factory', 1, 1, districtId);
}

describe('supply chain problems (where, why, what to build)', () => {
  it('a healthy city reports no problems', () => {
    const { world, civ } = newCity();
    connectedChain(world, civ.id);
    place(world, civ.id, 75, 64, 'market');
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.stockoutBuildingCount).toBe(0);
    expect(r.problems).toEqual([]);
    expect(r.districtStatuses.every((d) => d.cause === undefined && d.fix === undefined)).toBe(true);
  });

  it('a city without any structures returns an empty problem list', () => {
    const { world, civ } = newCity();
    expect(evaluateSpatialSupplyChain(world, civ).problems).toEqual([]);
  });

  it('a shop that no supplier can reach is "cut_off", located on the shop, with real building names in the fixes', () => {
    const { world, civ } = newCity();
    const dist = world.createDistrict(civ.id);
    world.renameDistrict(dist.id, 'Lonely Ward');
    connectedChain(world, civ.id);
    // The shop sits on its own road island across a gap of grass, far from the chain.
    for (let x = 85; x <= 90; x++) place(world, civ.id, x, 72, 'road', 1, 1, dist.id);
    place(world, civ.id, 87, 71, 'market', 1, 1, dist.id);
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.stockoutBuildingCount).toBe(1);
    expect(r.problems).toHaveLength(1);
    const p = r.problems![0];
    expect(p.cause).toBe('cut_off');
    expect(p.severity).toBe('critical');
    expect([p.x, p.y]).toEqual([87, 71]);
    expect(p.buildingCount).toBe(1);
    expect(p.districtName).toBe('Lonely Ward');
    expect(p.fixes.length).toBeGreaterThanOrEqual(1);
    expect(p.fixes.length).toBeLessThanOrEqual(3);
    expect(p.fixes.join(' ')).toMatch(/Railroad Track|Navigable Canal/);
    const d = r.districtStatuses.find((s) => s.districtId === dist.id)!;
    expect(d.cause).toBe('cut_off');
    expect(d.fix).toBe(p.fixes[0]);
  });

  it('a shop without any road, rail or canal link is "no_road_link"', () => {
    const { world, civ } = newCity();
    connectedChain(world, civ.id);
    place(world, civ.id, 90, 75, 'market');
    world.tiles[75][90].roadConnected = false;
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.problems).toHaveLength(1);
    expect(r.problems![0].cause).toBe('no_road_link');
    expect([r.problems![0].x, r.problems![0].y]).toEqual([90, 75]);
    expect(r.problems![0].fixes[0]).toMatch(/Road/);
  });

  it('a shop reachable only through a jammed street is "jammed_road" and points at the jam', () => {
    const { world, civ } = newCity();
    const dist = world.createDistrict(civ.id);
    connectedChain(world, civ.id, dist.id);
    place(world, civ.id, 75, 64, 'market', 1, 1, dist.id);
    // The one street into the shop district is jammed at x=70.
    world.tiles[65][70].bottleneckDelaySec = 35;
    world.tiles[65][70].trafficLoad = 95;
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.stockoutBuildingCount).toBe(1);
    const p = r.problems![0];
    expect(p.cause).toBe('jammed_road');
    expect(p.severity).toBe('warn');
    // The jam is within 6 tiles of the shop: the problem points at it, not at the shop.
    expect([p.x, p.y]).toEqual([70, 65]);
    expect(p.detail).toMatch(/35s/);
    expect(p.fixes.join(' ')).toMatch(/Supply Warehouse|Freight Rail Depot/);
    expect(p.fixes.join(' ')).toMatch(/Widen/);
    const d = r.districtStatuses.find((s) => s.districtId === dist.id)!;
    expect(d.cause).toBe('jammed_road');
  });

  it('a city that makes nothing yet names the missing suppliers for an isolated shop', () => {
    const { world, civ } = newCity();
    place(world, civ.id, 70, 70, 'market');
    world.tiles[70][70].roadConnected = false;
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.stockoutBuildingCount).toBe(1);
    expect(r.problems![0].cause).toBe('no_suppliers');
    expect(r.problems![0].fixes[0]).toMatch(/Granary Farm|Heavy Manufactory/);
  });

  it('a blockaded sole port is "blockaded_port" and points at the port', () => {
    const { world, civ } = newCity();
    for (let y = 60; y <= 75; y++) {
      for (const x of [55, 56]) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    place(world, civ.id, 57, 64, 'cargo_seaport', 2, 2);
    for (let x = 59; x <= 72; x++) place(world, civ.id, x, 65, 'road');
    place(world, civ.id, 68, 64, 'market');
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) world.tiles[64 + dy][57 + dx].blockaded = true;
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.stockoutBuildingCount).toBe(1);
    expect(r.problems![0].cause).toBe('blockaded_port');
    expect([r.problems![0].x, r.problems![0].y]).toEqual([57, 64]);
    expect(r.problems![0].fixes.join(' ')).toMatch(/blockade/);
  });

  it('factories cut off from their farms surface a "raw_cut_off" problem at the factory', () => {
    const { world, civ } = newCity();
    // Farm on its own road island; factory + shop on the main road.
    for (let x = 60; x <= 80; x++) place(world, civ.id, x, 65, 'road');
    place(world, civ.id, 63, 64, 'factory');
    place(world, civ.id, 75, 64, 'market');
    for (let x = 85; x <= 90; x++) place(world, civ.id, x, 75, 'road');
    place(world, civ.id, 87, 74, 'farm');
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.rawToFactoryReachPct).toBeLessThan(100);
    const raw = r.problems!.find((p) => p.cause === 'raw_cut_off')!;
    expect(raw).toBeDefined();
    expect([raw.x, raw.y]).toEqual([63, 64]);
    expect(raw.fixes.join(' ')).toMatch(/Granary Farms|Railroad Track/);
  });

  it('nearby shops with the same cause are grouped; problems are capped and ranked', () => {
    const { world, civ } = newCity();
    connectedChain(world, civ.id);
    // A cluster of 3 cut-off shops on one island, plus many lone ones in different 8-tile cells.
    for (let x = 85; x <= 92; x++) place(world, civ.id, x, 72, 'road');
    for (const x of [86, 88, 90]) place(world, civ.id, x, 71, 'market');
    const r = evaluateSpatialSupplyChain(world, civ);
    expect(r.stockoutBuildingCount).toBe(3);
    expect(r.problems).toHaveLength(1);
    expect(r.problems![0].buildingCount).toBe(3);
    expect(r.problems![0].title).toMatch(/^3 shops/);

    // Spread single cut-off shops over a wide area to exceed the cap.
    for (let i = 0; i < 10; i++) {
      const x = 56 + (i % 5) * 9;
      const y = i < 5 ? 57 : 77;
      carve(world, civ.id, x - 1, y - 1, x + 1, y + 1);
      place(world, civ.id, x, y, 'market');
    }
    const many = evaluateSpatialSupplyChain(world, civ);
    expect(many.stockoutBuildingCount).toBe(13);
    expect(many.problems!.length).toBe(MAX_SUPPLY_PROBLEMS);
    expect(many.problems![0].buildingCount).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < many.problems!.length; i++) {
      const a = many.problems![i - 1];
      const b = many.problems![i];
      const rank = (p: typeof a) => (p.severity === 'critical' ? 0 : 1);
      expect(rank(a)).toBeLessThanOrEqual(rank(b));
      if (rank(a) === rank(b)) expect(a.buildingCount).toBeGreaterThanOrEqual(b.buildingCount);
    }
  });

  it('the Gazette names the cause and fix of the worst problem', () => {
    const { world, civ } = newCity();
    const dist = world.createDistrict(civ.id);
    world.renameDistrict(dist.id, 'Gazette Ward');
    connectedChain(world, civ.id, dist.id);
    for (let x = 85; x <= 90; x++) place(world, civ.id, x, 72, 'road', 1, 1, dist.id);
    place(world, civ.id, 87, 71, 'market', 1, 1, dist.id);
    civ.supplyChainReport = evaluateSpatialSupplyChain(world, civ);
    const line = generateCityHeadlines(world).find((h) => h.text.includes('Gazette Ward') && h.text.includes('Stockout'))!;
    expect(line).toBeDefined();
    expect(line.text).toMatch(/Severed Supply Route/);
    expect(line.focusTile).toEqual({ x: 87, y: 71 });
  });
});

describe('supplyChainView', () => {
  const base: SpatialSupplyChainReport = {
    civId: 1,
    extractorCount: 2,
    processorCount: 3,
    warehouseAndDepotCount: 1,
    rawToFactoryReachPct: 100,
    factoryToRetailReachPct: 60,
    stockoutBuildingCount: 2,
    jammedFreightCorridors: 1,
    logisticsHubBonusPct: 6,
    spatialSupplyMult: 0.9,
    districtStatuses: [
      {
        districtId: 7,
        districtName: '<img src=x onerror=alert(1)> Ward',
        supplyAccessPct: 40,
        stockout: true,
        bottleneckBlocked: true,
        railOrPortBypassed: false,
        retailEfficiencyMult: 0.7,
        cause: 'jammed_road',
        fix: 'Widen the <b>street</b>',
      },
    ],
    problems: [
      {
        cause: 'jammed_road',
        severity: 'warn',
        x: 70,
        y: 65,
        buildingCount: 2,
        districtName: '"Q" & <script>',
        title: '2 shops in <script>alert(1)</script> starved',
        detail: 'Only a jammed street <i>leads</i> there.',
        fixes: ['Widen <b>it</b>', 'Build a Supply Warehouse'],
      },
    ],
  };

  it('headline is plain English', () => {
    expect(supplyHeadline(base)).toBe('2 shops are short of stock - here is what to do');
    expect(supplyHeadline({ ...base, stockoutBuildingCount: 1 })).toBe('1 shop is short of stock - here is what to do');
    expect(supplyHeadline({ ...base, stockoutBuildingCount: 0, problems: [] })).toBe('All shops are stocked');
  });

  it('renders problem cards with jump buttons, fixes and district cause/fix, escaping all text', () => {
    const html = renderSupplyChain(base);
    expect(html).toContain('data-supply-jump="70,65"');
    expect(html).toContain('Show on map (70,65)');
    expect(html).toContain('supply-warn');
    expect(html).toContain('<li>Widen &lt;b&gt;it&lt;/b&gt;</li>');
    expect(html).toContain('<li>Build a Supply Warehouse</li>');
    expect(html).toContain('Widen the &lt;b&gt;street&lt;/b&gt;');
    expect(html).toContain('Jammed street');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    // Pipeline strip: factories exclude warehouses.
    expect(html).toContain('Factories');
    expect(html).toContain('60%');
  });

  it('a healthy report shows the all-clear and no problem cards', () => {
    const html = renderSupplyChain({ ...base, stockoutBuildingCount: 0, problems: [], factoryToRetailReachPct: 100, districtStatuses: [] });
    expect(html).toContain('All shops are stocked');
    expect(html).not.toContain('data-supply-jump');
    expect(html).not.toContain('supply-problem ');
  });

  it('works on an old report without `problems`', () => {
    const { problems: _p, ...old } = base;
    const html = renderSupplyChain(old);
    expect(html).toContain('2 shops are short of stock');
    expect(html).not.toContain('data-supply-jump');
  });
});
