import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import {
  evaluateSpatialSupplyChain,
  getTileCommodityKinds,
  isJammedFreightArterial,
} from '../sim/supplyChain.ts';
import { HudView } from '../ui/hud.ts';
import { renderSupplyChain } from '../ui/supplyChainView.ts';
import { ModalsController } from '../ui/modals.ts';
import { MAP_SIZE, StructureType } from '../types.ts';

function clearCivStructures(world: WorldState, civId: number): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civId) {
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
}

function carveCleanTestBasin(
  world: WorldState,
  civId: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 65;
      t.fertility = 75;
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

function placeStructure(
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
  const zone = getStructureZoneCategory(st);
  const density = getStructureDensityTier(st);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[y + dy][x + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = 3;
      t.level = 2;
      t.zone = zone;
      t.zoneDensity = density;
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

describe('Spatial Supply Chains, District Stockouts & Multi-Modal Freight Bypass', () => {
  it('achieves 100% reachability and stockout = false on a clean road-connected Farm/Factory → Market chain', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.era = 2;
    clearCivStructures(world, civ.id);
    carveCleanTestBasin(world, civ.id, 60, 60, 82, 72);

    const indDist = world.createDistrict(civ.id);
    world.renameDistrict(indDist.id, 'Foundry Flats');
    const comDist = world.createDistrict(civ.id);
    world.renameDistrict(comDist.id, 'Sunlit Market Ward');

    placeStructure(world, civ.id, 62, 65, 'town_hall', 1, 1, indDist.id);
    for (let x = 63; x <= 76; x++) {
      placeStructure(world, civ.id, x, 65, 'road', 1, 1, x < 70 ? indDist.id : comDist.id);
    }
    placeStructure(world, civ.id, 63, 64, 'farm', 1, 1, indDist.id);
    placeStructure(world, civ.id, 65, 64, 'factory', 1, 1, indDist.id);
    placeStructure(world, civ.id, 74, 64, 'market', 1, 1, comDist.id);
    placeStructure(world, civ.id, 76, 64, 'emporium', 1, 1, comDist.id);

    const sysMap = evaluateCitySystems(world);
    const sys = sysMap.get(civ.id)!;
    const report = civ.supplyChainReport!;

    expect(report).toBeDefined();
    expect(report.extractorCount).toBe(1);
    expect(report.processorCount).toBe(1);
    expect(report.rawToFactoryReachPct).toBe(100);
    expect(report.factoryToRetailReachPct).toBe(100);
    expect(report.stockoutBuildingCount).toBe(0);
    expect(report.spatialSupplyMult).toBeGreaterThanOrEqual(1.0);
    expect(world.tiles[64][74].stockout).toBe(false);
    expect(world.tiles[64][76].stockout).toBe(false);
    expect(sys.retailMult).toBeGreaterThanOrEqual(0.8);

    const comStatus = report.districtStatuses.find((d) => d.districtId === comDist.id)!;
    expect(comStatus.stockout).toBe(false);
    expect(comStatus.bottleneckBlocked).toBe(false);
    expect(comStatus.supplyAccessPct).toBeGreaterThanOrEqual(100);
    expect(comStatus.retailEfficiencyMult).toBeGreaterThanOrEqual(1.0);

    expect(getTileCommodityKinds(world.tiles[64][63])).toContain('grain_food');
    expect(getTileCommodityKinds(world.tiles[64][65])).toContain('manufactured_goods');
  });

  it('triggers localized stockout, drops DistrictSupplyStatus.supplyAccessPct, and lowers retailMult when sole bridge is jammed', () => {
    const world = new WorldState('living_pantheon', 2026);
    world.autoCycleDay = false;
    world.dayTime = 0.25; // Morning Rush
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.population = 90;
    clearCivStructures(world, civ.id);
    carveCleanTestBasin(world, civ.id, 55, 55, 90, 75);

    const indDist = world.createDistrict(civ.id);
    world.renameDistrict(indDist.id, 'Iron Island');
    const comDist = world.createDistrict(civ.id);
    world.renameDistrict(comDist.id, 'Harbor Bazaar');

    // Carve a 3-tile wide strait at x = 70..72 separating Industrial Island (west) from Commercial District (east)
    for (let y = 55; y <= 75; y++) {
      for (let x = 70; x <= 72; x++) {
        const wt = world.tiles[y][x];
        wt.elevation = 0;
        wt.terrain = 'water';
        wt.structure = 'none';
      }
    }

    // Connect Industrial Island (x=60..69) and Commercial District (x=73..82) via ONE narrow bridge at y=65
    placeStructure(world, civ.id, 60, 65, 'town_hall', 1, 1, indDist.id);
    for (let x = 61; x <= 69; x++) {
      placeStructure(world, civ.id, x, 65, 'road', 1, 1, indDist.id);
      world.tiles[65][x].roadStyle = 'dirt';
      world.tiles[65][x].level = 1;
    }
    for (let x = 70; x <= 72; x++) {
      const bt = world.tiles[65][x];
      bt.elevation = 0;
      bt.terrain = 'water';
      bt.ownerCivId = civ.id;
      bt.structure = 'bridge';
      bt.bridgeKind = 'stone_arch';
      bt.roadStyle = 'dirt';
      bt.level = 1;
      bt.buildProgress = 100;
      bt.waterPipe = true;
    }
    for (let x = 73; x <= 82; x++) {
      placeStructure(world, civ.id, x, 65, 'road', 1, 1, comDist.id);
      world.tiles[65][x].roadStyle = 'dirt';
      world.tiles[65][x].level = 1;
    }

    placeStructure(world, civ.id, 62, 64, 'farm', 1, 1, indDist.id);
    placeStructure(world, civ.id, 64, 64, 'factory', 1, 1, indDist.id);
    placeStructure(world, civ.id, 66, 64, 'power_plant', 1, 1, indDist.id);

    placeStructure(world, civ.id, 76, 64, 'market', 1, 1, comDist.id);
    placeStructure(world, civ.id, 78, 64, 'emporium', 1, 1, comDist.id);
    const market = world.tiles[64][76];
    const emporium = world.tiles[64][78];
    market.retailStock = 80;
    emporium.retailStock = 80;

    // 1) Baseline uncongested evaluation
    const cleanSys = evaluateCitySystems(world).get(civ.id)!;
    const cleanComDist = civ.supplyChainReport!.districtStatuses.find((d) => d.districtId === comDist.id)!;
    expect(market.stockout).toBe(false);
    expect(cleanComDist.stockout).toBe(false);
    expect(cleanComDist.supplyAccessPct).toBeGreaterThanOrEqual(100);
    const cleanLv = market.landValue ?? 50;

    // 2) Explicitly jam the sole bridge corridor (bottleneckDelaySec = 35, trafficLoad = 92)
    world.tiles[65][71].bottleneckDelaySec = 35;
    world.tiles[65][71].trafficLoad = 92;
    expect(isJammedFreightArterial(world.tiles[65][71])).toBe(true);

    const jammedReport = evaluateSpatialSupplyChain(world, civ);
    civ.supplyChainReport = jammedReport;
    const jammedComDist = jammedReport.districtStatuses.find((d) => d.districtId === comDist.id)!;

    expect(jammedReport.jammedFreightCorridors).toBeGreaterThanOrEqual(1);
    expect(jammedReport.stockoutBuildingCount).toBe(2);
    expect(market.stockout).toBe(true);
    expect(emporium.stockout).toBe(true);
    expect(market.retailStock).toBe(52); // 80 - 28
    expect(market.landValue).toBe(cleanLv - 8);
    expect(jammedComDist.stockout).toBe(true);
    expect(jammedComDist.bottleneckBlocked).toBe(true);
    expect(jammedComDist.supplyAccessPct).toBeLessThan(50);
    expect(jammedComDist.retailEfficiencyMult).toBe(0.68);
    expect(jammedReport.spatialSupplyMult).toBe(0.72);

    // 3) Also verify full evaluateCitySystems lowers retailMult when heavy cross-strait commute jams the sole dirt bridge
    for (let x = 61; x <= 68; x++) {
      placeStructure(world, civ.id, x, 66, 'apartment', 1, 1, indDist.id);
    }
    for (let x = 74; x <= 81; x++) {
      placeStructure(world, civ.id, x, 66, 'office_tower', 1, 1, comDist.id);
    }
    const heavySys = evaluateCitySystems(world).get(civ.id)!;
    expect(world.tiles[65][71].trafficLoad ?? 0).toBeGreaterThanOrEqual(82);
    expect(civ.supplyChainReport!.stockoutBuildingCount).toBeGreaterThan(0);
    expect(heavySys.retailMult).toBeLessThan(cleanSys.retailMult);
  });

  it('restores railOrPortBypassed = true, clears stockout, and grants logisticsHubBonusPct > 0 via Freight Rail, Canal, or Warehouse', () => {
    const setupJammedStrait = () => {
      const world = new WorldState('living_pantheon', 2026);
      const civ = world.getChosenCiv();
      civ.era = 3;
      clearCivStructures(world, civ.id);
      carveCleanTestBasin(world, civ.id, 55, 55, 90, 75);

      const indDist = world.createDistrict(civ.id);
      world.renameDistrict(indDist.id, 'West Works');
      const comDist = world.createDistrict(civ.id);
      world.renameDistrict(comDist.id, 'East Exchange');

      for (let y = 55; y <= 75; y++) {
        for (let x = 70; x <= 72; x++) {
          world.tiles[y][x].elevation = 0;
          world.tiles[y][x].terrain = 'water';
          world.tiles[y][x].structure = 'none';
        }
      }

      placeStructure(world, civ.id, 61, 65, 'town_hall', 1, 1, indDist.id);
      for (let x = 62; x <= 69; x++) placeStructure(world, civ.id, x, 65, 'road', 1, 1, indDist.id);
      for (let x = 70; x <= 72; x++) {
        const bt = world.tiles[65][x];
        bt.ownerCivId = civ.id;
        bt.structure = 'bridge';
        bt.bridgeKind = 'stone_arch';
        bt.buildProgress = 100;
        bt.bottleneckDelaySec = 35;
        bt.trafficLoad = 92;
      }
      for (let x = 73; x <= 80; x++) placeStructure(world, civ.id, x, 65, 'road', 1, 1, comDist.id);

      placeStructure(world, civ.id, 63, 64, 'farm', 1, 1, indDist.id);
      placeStructure(world, civ.id, 65, 64, 'factory', 1, 1, indDist.id);
      placeStructure(world, civ.id, 76, 64, 'market', 1, 1, comDist.id);
      placeStructure(world, civ.id, 78, 64, 'emporium', 1, 1, comDist.id);

      // Confirm initial jammed stockout
      const before = evaluateSpatialSupplyChain(world, civ);
      expect(before.stockoutBuildingCount).toBe(2);
      expect(world.tiles[64][76].stockout).toBe(true);
      return { world, civ, indDist, comDist };
    };

    // Option A: Freight Depot + Rail Track + Rail Bridge across the strait
    {
      const { world, civ, comDist } = setupJammedStrait();
      placeStructure(world, civ.id, 67, 67, 'freight_depot', 2, 1);
      placeStructure(world, civ.id, 67, 66, 'road', 1, 1);
      placeStructure(world, civ.id, 69, 67, 'rail_track', 1, 1);
      for (let x = 70; x <= 72; x++) {
        const rb = world.tiles[67][x];
        rb.ownerCivId = civ.id;
        rb.structure = 'rail_bridge';
        rb.buildProgress = 100;
      }
      placeStructure(world, civ.id, 73, 67, 'rail_track', 1, 1, comDist.id);
      placeStructure(world, civ.id, 73, 66, 'road', 1, 1, comDist.id);

      const afterRail = evaluateSpatialSupplyChain(world, civ);
      const distStatus = afterRail.districtStatuses.find((d) => d.districtId === comDist.id)!;
      expect(afterRail.stockoutBuildingCount).toBe(0);
      expect(world.tiles[64][76].stockout).toBe(false);
      expect(afterRail.logisticsHubBonusPct).toBeGreaterThan(0);
      expect(afterRail.spatialSupplyMult).toBeGreaterThan(1.0);
      expect(distStatus.stockout).toBe(false);
      expect(distStatus.railOrPortBypassed).toBe(true);
      expect(distStatus.retailEfficiencyMult).toBeGreaterThan(1.0);
    }

    // Option B: Navigable Canal bypass linking industrial and commercial shores
    {
      const { world, civ, comDist } = setupJammedStrait();
      placeStructure(world, civ.id, 69, 68, 'canal', 1, 1);
      placeStructure(world, civ.id, 69, 66, 'road', 1, 1);
      placeStructure(world, civ.id, 69, 67, 'road', 1, 1);
      placeStructure(world, civ.id, 73, 68, 'canal', 1, 1, comDist.id);
      placeStructure(world, civ.id, 73, 66, 'road', 1, 1, comDist.id);
      placeStructure(world, civ.id, 73, 67, 'road', 1, 1, comDist.id);

      const afterCanal = evaluateSpatialSupplyChain(world, civ);
      const distStatus = afterCanal.districtStatuses.find((d) => d.districtId === comDist.id)!;
      expect(afterCanal.stockoutBuildingCount).toBe(0);
      expect(world.tiles[64][76].stockout).toBe(false);
      expect(afterCanal.logisticsHubBonusPct).toBeGreaterThan(0);
      expect(distStatus.stockout).toBe(false);
      expect(distStatus.railOrPortBypassed).toBe(true);
    }

    // Option C: Local Warehouse buffer in the commercial district
    {
      const { world, civ, comDist } = setupJammedStrait();
      placeStructure(world, civ.id, 75, 66, 'warehouse', 1, 1, comDist.id);

      const afterWarehouse = evaluateSpatialSupplyChain(world, civ);
      const distStatus = afterWarehouse.districtStatuses.find((d) => d.districtId === comDist.id)!;
      expect(afterWarehouse.stockoutBuildingCount).toBe(0);
      expect(world.tiles[64][76].stockout).toBe(false);
      expect(afterWarehouse.logisticsHubBonusPct).toBeGreaterThan(0);
      expect(distStatus.stockout).toBe(false);
      expect(distStatus.railOrPortBypassed).toBe(true);
    }
  });

  it('triggers stockouts when a civ’s sole supplying cargo_seaport is blockaded and clears when relieved', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.era = 3;
    clearCivStructures(world, civ.id);
    carveCleanTestBasin(world, civ.id, 60, 60, 80, 75);

    const portDist = world.createDistrict(civ.id);
    world.renameDistrict(portDist.id, 'Maritime Exchange');

    // Coastal water at x = 60..61
    for (let y = 60; y <= 75; y++) {
      world.tiles[y][60].elevation = 0;
      world.tiles[y][60].terrain = 'water';
      world.tiles[y][61].elevation = 0;
      world.tiles[y][61].terrain = 'water';
    }

    placeStructure(world, civ.id, 62, 64, 'cargo_seaport', 2, 2, portDist.id);
    for (let x = 64; x <= 72; x++) {
      placeStructure(world, civ.id, x, 65, 'road', 1, 1, portDist.id);
    }
    placeStructure(world, civ.id, 68, 64, 'market', 1, 1, portDist.id);
    placeStructure(world, civ.id, 71, 64, 'bank', 1, 1, portDist.id);

    // Active (non-blockaded) seaport supplies commercial district
    const openReport = evaluateSpatialSupplyChain(world, civ);
    expect(openReport.extractorCount).toBe(1);
    expect(openReport.stockoutBuildingCount).toBe(0);
    expect(openReport.factoryToRetailReachPct).toBe(100);
    expect(openReport.logisticsHubBonusPct).toBe(6);
    expect(world.tiles[64][68].stockout).toBe(false);

    // Blockade the seaport
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[64 + dy][62 + dx].blockaded = true;
      }
    }
    const blockadedReport = evaluateSpatialSupplyChain(world, civ);
    const blockadedDist = blockadedReport.districtStatuses.find((d) => d.districtId === portDist.id)!;
    expect(blockadedReport.extractorCount).toBe(0);
    expect(blockadedReport.stockoutBuildingCount).toBe(2);
    expect(blockadedReport.factoryToRetailReachPct).toBe(0);
    expect(blockadedReport.spatialSupplyMult).toBe(0.72);
    expect(world.tiles[64][68].stockout).toBe(true);
    expect(world.tiles[64][71].stockout).toBe(true);
    expect(blockadedDist.stockout).toBe(true);

    // Lift the blockade -> stockouts clear immediately
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[64 + dy][62 + dx].blockaded = false;
      }
    }
    const relievedReport = evaluateSpatialSupplyChain(world, civ);
    expect(relievedReport.stockoutBuildingCount).toBe(0);
    expect(relievedReport.factoryToRetailReachPct).toBe(100);
    expect(relievedReport.spatialSupplyMult).toBeGreaterThanOrEqual(1.06);
    expect(world.tiles[64][68].stockout).toBe(false);
  });

  it('surfaces localized Gazette headlines, HUD tile inspector badges, and City Hall telemetry', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.era = 3;
    clearCivStructures(world, civ.id);
    carveCleanTestBasin(world, civ.id, 60, 60, 80, 72);

    const dist = world.createDistrict(civ.id);
    world.renameDistrict(dist.id, 'Amber Quay');

    placeStructure(world, civ.id, 62, 65, 'factory', 1, 1, dist.id);
    // Disconnected market (no road to factory!)
    placeStructure(world, civ.id, 74, 65, 'market', 1, 1, dist.id);
    world.tiles[65][74].roadConnected = false;

    civ.supplyChainReport = evaluateSpatialSupplyChain(world, civ);
    expect(civ.supplyChainReport.stockoutBuildingCount).toBe(1);

    const stockoutHeadlines = generateCityHeadlines(world);
    expect(stockoutHeadlines.some((h) => h.text.includes('Amber Quay') && h.text.includes('Stockout'))).toBe(true);

    // Verify HUD Tile Inspector output for stockout vs stocked commercial tile
    const fakeInspectorEl = { innerHTML: '', textContent: '' };
    const fakeHud = Object.assign(Object.create(HudView.prototype), {
      inspectorEl: fakeInspectorEl,
    });
    fakeHud.updateInspector(world.tiles[65][74], world, false);
    expect(fakeInspectorEl.innerHTML).toContain('📦 Supply:');
    expect(fakeInspectorEl.innerHTML).toContain('⚠️ Stockout (Freight Jam/Cut)');

    // Connect road + add 2 Warehouses so stockout clears and logisticsHubBonusPct === 12
    for (let x = 63; x <= 73; x++) {
      placeStructure(world, civ.id, x, 65, 'road', 1, 1, dist.id);
    }
    placeStructure(world, civ.id, 66, 64, 'warehouse', 1, 1, dist.id);
    placeStructure(world, civ.id, 68, 64, 'freight_depot', 2, 1, dist.id);

    civ.supplyChainReport = evaluateSpatialSupplyChain(world, civ);
    expect(civ.supplyChainReport.stockoutBuildingCount).toBe(0);
    expect(civ.supplyChainReport.logisticsHubBonusPct).toBe(12);

    fakeHud.updateInspector(world.tiles[65][74], world, false);
    expect(fakeInspectorEl.innerHTML).toContain('📦 Supply:');
    expect(fakeInspectorEl.innerHTML).toContain('✅ Stocked');

    const bonusHeadlines = generateCityHeadlines(world);
    expect(bonusHeadlines.some((h) => h.text.includes('+12%'))).toBe(true);

    // Verify City Hall #city-supply-chain-section rendering
    const prevDoc = (globalThis as { document?: unknown }).document;
    const elementsById = new Map<string, { id: string; className: string; innerHTML: string }>();
    const fakeCityDialog = {
      appendChild: (el: { id: string; className: string; innerHTML: string }) => {
        elementsById.set(el.id, el);
      },
      querySelector: () => null,
    };
    (globalThis as { document?: unknown }).document = {
      getElementById: (id: string) => elementsById.get(id) ?? null,
      createElement: () => ({ id: '', className: '', innerHTML: '' }),
    };
    try {
      const fakeModals = Object.assign(Object.create(ModalsController.prototype), {
        cityDialog: fakeCityDialog,
      }) as unknown as { renderCitySupplyChainSection: (s: WorldState, c: typeof civ) => void };
      fakeModals.renderCitySupplyChainSection(world, civ);
      const section = elementsById.get('city-supply-chain-section');
      expect(section).toBeDefined();
      expect(section!.innerHTML).toContain('Spatial Supply Chain');
      expect(section!.innerHTML).toContain('Amber Quay');
      expect(section!.innerHTML).toContain('+12%');
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });
});

describe('only connected warehouses give the warehouse bonus', () => {
  /** Farm, factory and market on one street, and a second bare yard 130 tiles away with no street at all. */
  const town = (withProducers = true) => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.era = 2;
    clearCivStructures(world, civ.id);
    carveCleanTestBasin(world, civ.id, 60, 60, 82, 72);
    carveCleanTestBasin(world, civ.id, 190, 190, 210, 202);
    placeStructure(world, civ.id, 62, 65, 'town_hall');
    for (let x = 63; x <= 76; x++) placeStructure(world, civ.id, x, 65, 'road');
    if (withProducers) {
      placeStructure(world, civ.id, 63, 64, 'farm');
      placeStructure(world, civ.id, 65, 64, 'factory');
    }
    placeStructure(world, civ.id, 74, 64, 'market');
    const stranded = (n: number) => {
      for (let i = 0; i < n; i++) placeStructure(world, civ.id, 192 + i * 5, 195, 'warehouse');
    };
    const joined = () => placeStructure(world, civ.id, 70, 64, 'warehouse');
    return { world, civ, stranded, joined };
  };

  it('warehouses with no road give 0%', () => {
    const { world, civ, stranded } = town();
    stranded(3);
    const report = evaluateSpatialSupplyChain(world, civ);
    expect(report.warehouseAndDepotCount).toBe(3);
    expect(report.connectedHubCount).toBe(0);
    expect(report.logisticsHubBonusPct).toBe(0);
    // No bonus. (A stranded warehouse also counts as cut off from raw materials, which can pull this under 1.)
    expect(report.spatialSupplyMult).toBeLessThanOrEqual(1);
  });

  it('one joined warehouse gives 6%, and stranded ones add nothing', () => {
    const { world, civ, stranded, joined } = town();
    joined();
    expect(evaluateSpatialSupplyChain(world, civ).logisticsHubBonusPct).toBe(6);
    stranded(2);
    const report = evaluateSpatialSupplyChain(world, civ);
    expect(report.warehouseAndDepotCount).toBe(3);
    expect(report.connectedHubCount).toBe(1);
    expect(report.logisticsHubBonusPct).toBe(6);
  });

  it('a city with no farm or factory yet counts only the warehouses that are on a street', () => {
    const { world, civ, stranded, joined } = town(false);
    stranded(2);
    expect(evaluateSpatialSupplyChain(world, civ).logisticsHubBonusPct).toBe(0);
    joined();
    const report = evaluateSpatialSupplyChain(world, civ);
    expect(report.connectedHubCount).toBe(1);
    expect(report.logisticsHubBonusPct).toBe(6);
  });

  it('the panel says how many are not connected', () => {
    const { world, civ, stranded, joined } = town();
    joined();
    let html = renderSupplyChain(evaluateSpatialSupplyChain(world, civ));
    expect(html).not.toContain('not connected');
    stranded(2);
    html = renderSupplyChain(evaluateSpatialSupplyChain(world, civ));
    expect(html).toContain('2 of 3 warehouses or depots are not connected and give no bonus: link them by road or rail to a factory, farm or port');
    const lone = town();
    lone.stranded(1);
    html = renderSupplyChain(evaluateSpatialSupplyChain(lone.world, lone.civ));
    expect(html).toContain('1 of 1 warehouse or depot is not connected and gives no bonus: link it by road or rail to a factory, farm or port');
  });
});
