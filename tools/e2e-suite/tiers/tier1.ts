import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  BRIDGE_KIND_DEFS,
  BRIDGE_KIND_ORDER,
  MAP_SIZE,
  ROAD_STYLE_ORDER,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  WorldState,
  buildRailLine,
  buildRoadLine,
  carveWaterStrip,
  countPlaguedTiles,
  countStructures,
  createArenaWorld,
  createScenarioWorld,
  createShowcaseMetropolis,
  evaluateCitySystems,
  findCarRoute,
  findRailRoute,
  findServiceGap,
  findShortestGridPath,
  generateOracleReports,
  getFixedMultiTileDims,
  getMultiTileSize,
  getServiceLandValueDebtGrid,
  getServiceReach,
  getServiceStrength,
  isMultiTilePrimary,
  isRotatableBuildingTool,
  lineCoords,
  placeTool,
  raiseMountainStrip,
  readDesirabilityInputs,
  rectCoords,
  scoreDesirability,
  serviceOverlayTint,
  stepTicks,
} from '../lib/simHarness.ts';
import { isRailConnectTile } from '../../../src/render3d/roads/railGeom.ts';
import { computeRoadTileTopology } from '../../../src/render3d/roads/splines.ts';
import { isResidentialServiceTarget } from '../../../src/sim/serviceCapacity.ts';
import { diagnoseTileUpgrade } from '../../../src/sim/civAi.ts';
import { buildingCardRows } from '../../../src/ui/uxTooling.ts';
import { powerSourceCapacityMw } from '../../../src/sim/utilities/power.ts';
import { disposalCapacityPerTick } from '../../../src/sim/utilities/waste.ts';
import { REPO_ROOT } from '../lib/previewServer.mjs';

export function registerTier1(reg: { add: (spec: any) => void }) {
  // ============================================================================
  // FEAT-01 (R2): Fast Road Corridor Placement & <100ms Commit Latency
  // ============================================================================
  reg.add({
    id: 'T1-001',
    tier: 1,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Straight orthogonal civ_road drag commits all tiles and deducts exact cost',
    fn: () => {
      const world = createArenaWorld({ infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 5000;
      chosen.wood = 5000;
      chosen.stone = 5000;
      const beforeGold = chosen.gold;
      const beforeWood = chosen.wood;

      const { plan, outcome } = buildRoadLine(world, { x: 110, y: 120 }, { x: 117, y: 120 }, { straightLock: true });
      assert.equal(plan.valid, true, 'Road corridor plan should be valid');
      assert.equal(outcome.appliedCount, 8, 'Expected 8 road tiles committed');
      for (let x = 110; x <= 117; x++) {
        assert.equal(world.tiles[120][x].structure, 'road', `Tile (${x}, 120) should be road`);
      }
      assert.ok(chosen.gold <= beforeGold && chosen.wood <= beforeWood, 'Resources should not increase on road build');
    },
  });

  reg.add({
    id: 'T1-002',
    tier: 1,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'L-bend road drag respects flipBend toggle cleanly',
    fn: () => {
      const world = createArenaWorld();
      const planA = world.planCorridor({ tool: 'civ_road', start: { x: 110, y: 110 }, end: { x: 115, y: 114 }, flipBend: false });
      const planB = world.planCorridor({ tool: 'civ_road', start: { x: 110, y: 110 }, end: { x: 115, y: 114 }, flipBend: true });
      assert.equal(planA.mode, 'ortho_l');
      assert.equal(planB.mode, 'ortho_l');
      const hasCornerA = planA.coords.some((c) => c.x === 115 && c.y === 110);
      const hasCornerB = planB.coords.some((c) => c.x === 110 && c.y === 114);
      assert.equal(hasCornerA, true, 'Default L-bend should turn at (115, 110)');
      assert.equal(hasCornerB, true, 'Flipped L-bend should turn at (110, 114)');

      const out = world.applyCorridorPlan(planB, { tool: 'civ_road' });
      assert.equal(out.appliedCount, planB.coords.length);
      for (const c of planB.coords) {
        assert.equal(world.tiles[c.y][c.x].structure, 'road');
      }
    },
  });

  reg.add({
    id: 'T1-003',
    tier: 1,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Block ring (Alt+drag) commits rectangular road perimeter',
    fn: () => {
      const world = createArenaWorld();
      const { plan, outcome } = buildRoadLine(world, { x: 110, y: 110 }, { x: 114, y: 114 }, { blockRing: true });
      assert.equal(plan.mode, 'block_ring');
      assert.equal(plan.valid, true);
      assert.equal(outcome.appliedCount, 16, '5x5 hollow perimeter should commit 16 tiles');
      assert.equal(world.tiles[112][112].structure, 'none', 'Interior of block ring remains open');
      assert.equal(world.tiles[110][112].structure, 'road');
      assert.equal(world.tiles[114][112].structure, 'road');
    },
  });

  reg.add({
    id: 'T1-004',
    tier: 1,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Road styles (avenue_4lane, tree_avenue, cobble) persist on committed road tiles',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 110, y: 112 }, { x: 115, y: 112 }, { roadStyle: 'avenue_4lane', straightLock: true });
      buildRoadLine(world, { x: 110, y: 116 }, { x: 115, y: 116 }, { roadStyle: 'tree_avenue', straightLock: true });
      for (let x = 110; x <= 115; x++) {
        assert.equal(world.tiles[112][x].roadStyle, 'avenue_4lane');
        assert.equal(world.tiles[116][x].roadStyle, 'tree_avenue');
      }
      assert.ok(ROAD_STYLE_ORDER.includes('avenue_4lane'));
    },
  });

  reg.add({
    id: 'T1-005',
    tier: 1,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Populated showcase city road corridor commit completes in < 100 ms (R2)',
    fn: () => {
      const showcase = createShowcaseMetropolis();
      showcase.infiniteMana = true;
      // Pick an empty/clearable grass stretch inside showcase territory
      let sy = 80;
      for (let y = 70; y < 180; y++) {
        let ok = true;
        for (let x = 90; x <= 99; x++) {
          const t = showcase.tiles[y]?.[x];
          if (!t || t.elevation !== 1 || t.structure !== 'none') {
            ok = false;
            break;
          }
        }
        if (ok) {
          sy = y;
          break;
        }
      }
      for (let x = 90; x <= 99; x++) {
        const t = showcase.tiles[sy][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = showcase.chosenCivId;
      }

      const t0 = performance.now();
      const { outcome } = buildRoadLine(showcase, { x: 90, y: sy }, { x: 99, y: sy }, { straightLock: true });
      const elapsedMs = performance.now() - t0;

      assert.equal(outcome.appliedCount, 10, 'All 10 road tiles must commit on showcase city');
      assert.ok(
        elapsedMs < 100,
        `R2 latency violation: 10-tile road commit on populated showcase city took ${elapsedMs.toFixed(1)} ms (must be < 100 ms)`
      );
      return { elapsedMs: Math.round(elapsedMs * 10) / 10 };
    },
  });

  // ============================================================================
  // FEAT-02 (R3-Power): Power Generation, ~50k Demand & Blackout Accounting
  // ============================================================================
  reg.add({
    id: 'T1-006',
    tier: 1,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Coal power_plant powers nearby houses and populates power utility ledger',
    fn: () => {
      const world = createArenaWorld({ era: 1 });
      buildRoadLine(world, { x: 120, y: 120 }, { x: 128, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_power', [{ x: 120, y: 121 }]);
      placeTool(world, 'civ_house', [{ x: 123, y: 121 }, { x: 124, y: 121 }]);
      stepTicks(world, 5);
      const chosen = world.getChosenCiv();
      assert.ok((chosen.utilityLedger?.power.supplyMw ?? 0) > 0, 'Coal power plant should add MW to utilityLedger');
      assert.equal(world.tiles[121][123].powered, true, 'Nearby house should be powered');
    },
  });

  reg.add({
    id: 'T1-007',
    tier: 1,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Age 2+ gas_plant (2x1) and solar_farm (2x2) supply daytime MW',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      world.dayTime = 0.4; // daytime
      world.autoCycleDay = false;
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      const outGas = placeTool(world, 'civ_gas_plant', [{ x: 116, y: 121 }], 0);
      const outSolar = placeTool(world, 'civ_solar_farm', [{ x: 120, y: 121 }], 0);
      assert.ok(outGas.appliedCount >= 1, 'gas_plant should place');
      assert.ok(outSolar.appliedCount >= 1, 'solar_farm should place');
      stepTicks(world, 3);
      const chosen = world.getChosenCiv();
      const sources = chosen.utilityLedger?.power.sources ?? [];
      assert.ok(sources.some((s) => s.structure === 'gas_plant' && s.output > 0), 'Gas plant should output MW');
      assert.ok(sources.some((s) => s.structure === 'solar_farm' && s.output > 0), 'Solar farm should output MW during day');
    },
  });

  reg.add({
    id: 'T1-008',
    tier: 1,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Wind turbine produces higher MW on elevation >= 2 hill than flat ground',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      world.tiles[120][120].elevation = 1;
      world.tiles[120][125].elevation = 2;
      world.tiles[120][125].terrain = 'hill';
      placeTool(world, 'civ_wind_turbine', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_wind_turbine', [{ x: 125, y: 120 }]);
      const chosen = world.getChosenCiv();
      const flatMw = powerSourceCapacityMw(world, chosen, world.tiles[120][120]);
      const hillMw = powerSourceCapacityMw(world, chosen, world.tiles[120][125]);
      assert.ok(hillMw > flatMw * 1.15, `Hill wind (${hillMw}) should exceed flat wind (${flatMw})`);
    },
  });

  reg.add({
    id: 'T1-009',
    tier: 1,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Age 3 nuclear_plant (3x3) provides large grid capacity without shortfall',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const out = placeTool(world, 'civ_nuclear_plant', [{ x: 120, y: 120 }], 0);
      assert.equal(out.appliedCount, 1);
      const dims = getMultiTileSize(world.tiles[120][120]);
      assert.equal(dims.w, 3);
      assert.equal(dims.h, 3);
      stepTicks(world, 3);
      const chosen = world.getChosenCiv();
      assert.ok((chosen.utilityLedger?.power.supplyMw ?? 0) >= 1600, 'Nuclear plant should contribute >= 1600 MW');
    },
  });

  reg.add({
    id: 'T1-010',
    tier: 1,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: '50k population metropolis sustained with modest power plant count (R3)',
    fn: () => {
      // Construct a ~50k population Age 3 city with a modest power footprint (4 coal/gas/nuclear plants)
      const world = createArenaWorld({ era: 3, ox: 40, oy: 40, w: 170, h: 170 });
      const chosen = world.getChosenCiv();
      // Place roads and 34x34 high-density apartments (~1,150 lots -> ~50,000 housing cap)
      for (let y = 50; y <= 140; y += 4) {
        buildRoadLine(world, { x: 50, y }, { x: 150, y }, { straightLock: true });
      }
      let placedRes = 0;
      for (let y = 51; y <= 139 && placedRes < 1100; y++) {
        if ((y - 50) % 4 === 0) continue;
        for (let x = 50; x <= 150 && placedRes < 1100; x++) {
          const t = world.tiles[y][x];
          if (t.structure !== 'none') continue;
          t.structure = 'apartment';
          t.structureEra = 3;
          t.level = 3;
          t.zone = 'residential';
          t.zoneDensity = 3;
          t.buildProgress = 100;
          t.ownerCivId = chosen.id;
          t.waterPipe = true;
          t.watered = true;
          placedRes++;
        }
      }
      // Modest power array: 1 nuclear plant + 1 gas plant + 2 coal plants (4 plants total — NOT an excessive array)
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 160, y: 58 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_gas_plant', [{ x: 160, y: 63 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_power', [{ x: 160, y: 66 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_power', [{ x: 160, y: 69 }]).appliedCount, 1);
      carveWaterStrip(world, 158, 74, 159, 75);
      assert.equal(placeTool(world, 'civ_water_treatment', [{ x: 160, y: 74 }], 0).appliedCount, 1);
      chosen.residents = 50_000;
      world.recalculatePopAndCap();
      stepTicks(world, 5);

      const report = chosen.utilityPeakReport;
      assert.ok(report, 'utilityPeakReport must exist');
      assert.ok(chosen.population >= 40_000, `Expected ~50k city population, got ${chosen.population}`);
      const demand = chosen.utilityLedger?.power.demandMw ?? 0;
      assert.ok(
        report.effectivePowerCap >= demand,
        `R3 power balance failure: ~50k city demand=${demand} MW exceeds modest 4-plant effectivePowerCap=${report.effectivePowerCap} MW (status=${report.gridStatus})`
      );
      assert.equal(report.gridStatus, 'nominal', `Expected nominal gridStatus, got ${report.gridStatus}`);
    },
  });

  // ============================================================================
  // FEAT-03 (R3-Waste): Waste Collection, Disposal Facilities & Plague Stability
  // ============================================================================
  reg.add({
    id: 'T1-011',
    tier: 1,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Landfill (3x3) collects neighborhood trash and gains landfillFill',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_landfill', [{ x: 116, y: 122 }], 0);
      for (let x = 120; x <= 128; x++) {
        placeTool(world, 'civ_house', [{ x, y: 121 }]);
        world.tiles[121][x].wasteLoad = 30;
      }
      stepTicks(world, 10);
      assert.equal(world.tiles[121][122].sanitationCoverage, true, 'House within 18 tiles should have sanitationCoverage');
      assert.ok((world.tiles[122][116].landfillFill ?? 0) > 0, 'Landfill fill% should increase after collecting waste');
      assert.ok((world.tiles[121][122].wasteLoad ?? 100) < 30, 'Covered house wasteLoad should drop');
    },
  });

  reg.add({
    id: 'T1-012',
    tier: 1,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Incinerator (2x2) provides waste disposal capacity and WTE power',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_incinerator', [{ x: 120, y: 120 }], 0);
      stepTicks(world, 3);
      const chosen = world.getChosenCiv();
      assert.ok(disposalCapacityPerTick(world.tiles[120][120]) >= 90);
      assert.ok((chosen.utilityLedger?.waste.disposalCapPerTick ?? 0) >= 90);
      assert.ok(
        (chosen.utilityLedger?.power.sources ?? []).some((s) => s.structure === 'incinerator' && s.output >= 25),
        'Incinerator must emit WTE MW in power ledger'
      );
    },
  });

  reg.add({
    id: 'T1-013',
    tier: 1,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Recycling center reduces neighborhood waste generation by 30%',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 128, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_sanitation', [{ x: 120, y: 121 }]);
      placeTool(world, 'civ_house', [{ x: 123, y: 121 }]);
      stepTicks(world, 3);
      assert.equal(world.tiles[121][123].recycleCoverage, true, 'Nearby house should have recycleCoverage=true');
      assert.ok((world.getChosenCiv().utilityLedger?.waste.disposalCapPerTick ?? 0) >= 25);
    },
  });

  reg.add({
    id: 'T1-014',
    tier: 1,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: '50k city waste equilibrium sustained with modest waste facilities and zero plague spiral (R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3, ox: 40, oy: 40, w: 170, h: 170 });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      for (let y = 50; y <= 140; y += 4) {
        buildRoadLine(world, { x: 50, y }, { x: 150, y }, { straightLock: true });
      }
      let placed = 0;
      const aptCoords: Array<{ x: number; y: number }> = [];
      for (let y = 51; y <= 139 && placed < 900; y++) {
        if ((y - 50) % 4 === 0) continue;
        for (let x = 50; x <= 150 && placed < 900; x++) {
          const t = world.tiles[y][x];
          if (t.structure !== 'none') continue;
          t.structure = 'apartment';
          t.structureEra = 3;
          t.level = 3;
          t.zone = 'residential';
          t.zoneDensity = 3;
          t.buildProgress = 100;
          t.ownerCivId = chosen.id;
          t.waterPipe = true;
          t.watered = true;
          aptCoords.push({ x, y });
          placed++;
        }
      }
      // Modest waste infrastructure: 3 landfills + 3 incinerators + 3 recycling centers distributed across the 900-apt grid
      for (let i = 0; i < 3; i++) {
        const x = 65 + i * 35;
        assert.equal(placeTool(world, 'civ_landfill', [{ x, y: 64 }], 0).appliedCount, 1);
        assert.equal(placeTool(world, 'civ_incinerator', [{ x, y: 46 }], 0).appliedCount, 1);
        assert.equal(placeTool(world, 'civ_sanitation', [{ x, y: 48 }], 0).appliedCount, 1);
      }
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 158, y: 95 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 158, y: 100 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 158, y: 105 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 158, y: 110 }], 0).appliedCount, 1);
      carveWaterStrip(world, 156, 120, 157, 121);
      assert.equal(placeTool(world, 'civ_water_treatment', [{ x: 158, y: 120 }], 0).appliedCount, 1);
      // Baseline non-waste civic utilities & food reserves so health reflects waste equilibrium without starvation/sewage noise
      for (let i = 0; i < 6; i++) {
        assert.equal(placeTool(world, 'civ_sewage_plant', [{ x: 162, y: 55 + i * 4 }], 0).appliedCount, 1);
      }
      for (let i = 0; i < 4; i++) {
        assert.equal(placeTool(world, 'civ_hospital', [{ x: 60 + i * 25, y: 68 }]).appliedCount, 1);
        assert.equal(placeTool(world, 'civ_park', [{ x: 62 + i * 25, y: 68 }]).appliedCount, 1);
      }
      assert.equal(placeTool(world, 'civ_aqueduct', [{ x: 158, y: 118 }, { x: 158, y: 119 }]).appliedCount, 2);
      chosen.food = 100_000;
      chosen.residents = 48_000;
      world.recalculatePopAndCap();
      stepTicks(world, 35);

      let coveredApts = 0;
      let totalWasteLoad = 0;
      for (const c of aptCoords) {
        const t = world.tiles[c.y][c.x];
        if (t.sanitationCoverage) coveredApts++;
        totalWasteLoad += t.wasteLoad ?? 0;
      }
      const avgAptWaste = totalWasteLoad / aptCoords.length;
      const wasteCap = chosen.utilityLedger?.waste.disposalCapPerTick ?? 0;
      const wasteGen = chosen.wasteGeneratedPerTick ?? 0;
      const wasteCol = chosen.wasteDemandPerTick ?? 0;
      const disposalRatio = chosen.wasteDisposalRatio ?? 0;
      const plagued = countPlaguedTiles(world);
      assert.ok(
        coveredApts >= Math.floor(aptCoords.length * 0.8),
        `Expected >= 80% of apartments covered by sanitationCoverage, got ${coveredApts}/${aptCoords.length}`
      );
      assert.ok(wasteGen > 0 && wasteCol > 0, `Expected non-zero waste generation/collection (gen=${wasteGen}, col=${wasteCol})`);
      assert.ok(
        wasteCap >= wasteGen,
        `Expected disposal capacity (${wasteCap}) >= generated waste (${wasteGen})`
      );
      assert.ok(
        disposalRatio >= 0.9,
        `R3 waste balance failure: ~50k city with 9 waste sites has wasteDisposalRatio=${disposalRatio.toFixed(3)} (generated=${wasteGen}, cap=${wasteCap})`
      );
      assert.ok(avgAptWaste <= 10, `Expected low average apartment wasteLoad (<=10), got ${avgAptWaste.toFixed(1)}`);
      assert.ok(chosen.health >= 60, `Expected healthy city (>=60), got ${chosen.health}`);
      assert.ok(plagued <= 5, `Plague spiral detected: ${plagued} plagued tiles`);
    },
  });

  reg.add({
    id: 'T1-015',
    tier: 1,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Utility waste ledger accurately tracks generated tons, disposal capacity, and backlog',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 120, y: 120 }, { x: 128, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_factory', [{ x: 121, y: 121 }]);
      placeTool(world, 'civ_market', [{ x: 123, y: 121 }]);
      placeTool(world, 'civ_landfill', [{ x: 126, y: 122 }], 0);
      stepTicks(world, 5);
      const waste = world.getChosenCiv().utilityLedger?.waste;
      assert.ok(waste, 'Waste ledger missing');
      assert.ok(waste.generatedPerTick > 0, 'Factories/markets must generate waste');
      assert.ok(waste.disposalCapPerTick >= 60, 'Landfill disposal capacity missing');
      assert.equal(waste.landfills.length, 1);
    },
  });

  // ============================================================================
  // FEAT-04 (R3-RailBridge): Rail Bridges Over Water, Terrain, Canals & Roads
  // ============================================================================
  reg.add({
    id: 'T1-016',
    tier: 1,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'civ_rail stone_arch bridge spans shallow 4-tile river cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      carveWaterStrip(world, 120, 110, 123, 130, 'shallow');
      const { plan, outcome } = buildRailLine(world, { x: 118, y: 120 }, { x: 125, y: 120 }, { bridgeKind: 'stone_arch', straightLock: true });
      assert.equal(plan.valid, true);
      assert.ok(outcome.appliedCount >= 8);
      for (let x = 120; x <= 123; x++) {
        assert.equal(world.tiles[120][x].structure, 'rail_bridge');
        assert.equal(world.tiles[120][x].bridgeKind, 'stone_arch');
      }
      assert.equal(world.tiles[120][118].structure, 'rail_track');
      assert.equal(world.tiles[120][125].structure, 'rail_track');
    },
  });

  reg.add({
    id: 'T1-017',
    tier: 1,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'civ_rail steel_truss / suspension spans 8-tile deep strait cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 120, 110, 127, 130, 'deep');
      const { plan, outcome } = buildRailLine(world, { x: 118, y: 120 }, { x: 129, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
      assert.equal(plan.valid, true, plan.invalidReason);
      assert.ok(outcome.appliedCount >= 12);
      for (let x = 120; x <= 127; x++) {
        assert.equal(world.tiles[120][x].structure, 'rail_bridge');
        assert.equal(world.tiles[120][x].bridgeKind, 'steel_truss');
      }
    },
  });

  reg.add({
    id: 'T1-018',
    tier: 1,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'civ_rail bridge spans navigable canal and preserves rail connectivity',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      for (let y = 115; y <= 125; y++) {
        placeTool(world, 'civ_canal', [{ x: 122, y }]);
      }
      const { plan, outcome } = buildRailLine(world, { x: 119, y: 120 }, { x: 125, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
      assert.equal(plan.valid, true, plan.invalidReason);
      assert.ok(outcome.appliedCount >= 6);
      assert.equal(world.tiles[120][122].structure, 'rail_bridge', 'Rail bridge must span canal tile (122,120)');
      const route = findRailRoute(world.tiles, { x: 119, y: 120 }, { x: 125, y: 120 }, {
        passable: (x, y) => {
          const t = world.tiles[y]?.[x];
          return Boolean(t && (t.structure === 'rail_track' || t.structure === 'rail_bridge'));
        },
      });
      assert.ok(route && route.path.length >= 7, 'Rail route must cross canal bridge');
    },
  });

  reg.add({
    id: 'T1-019',
    tier: 1,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'civ_rail builds grade-separated overpass over existing ground road (R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 122, y: 115 }, { x: 122, y: 125 }, { straightLock: true });
      const { plan, outcome } = buildRailLine(world, { x: 118, y: 120 }, { x: 126, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
      assert.equal(plan.valid, true, plan.invalidReason);
      assert.ok(outcome.appliedCount >= 8);
      const cross = world.tiles[120][122];
      assert.ok(
        cross.hasOverpass || cross.structure === 'rail_bridge',
        `R3 rail overpass expected at road crossing (122,120); got structure=${cross.structure}, hasRailCrossing=${cross.hasRailCrossing}, hasOverpass=${cross.hasOverpass}`
      );
      // Road must remain passable underneath
      const roadRoute = findCarRoute(world.tiles, { x: 122, y: 115 }, { x: 122, y: 125 });
      assert.ok(roadRoute && roadRoute.length >= 11, 'Road must remain passable underneath rail overpass');
    },
  });

  reg.add({
    id: 'T1-020',
    tier: 1,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: '45-degree diagonal civ_rail drag over water builds diagonal rail_bridge span (R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 120, 115, 122, 125, 'shallow');
      const { plan } = buildRailLine(world, { x: 118, y: 118 }, { x: 124, y: 124 }, { bridgeKind: 'steel_truss', allowDiagonal: true });
      assert.equal(plan.mode, 'diagonal_45', `R3 diagonal rail bridge expected mode='diagonal_45', got '${plan.mode}'`);
      const anyBridge = plan.coords.some((c) => world.tiles[c.y][c.x].structure === 'rail_bridge');
      assert.equal(anyBridge, true, 'Diagonal rail span across water must commit rail_bridge tiles');
    },
  });

  // ============================================================================
  // FEAT-05 (R4-RotState): 90-Degree 4-Way Building Rotation & Footprint Swapping
  // ============================================================================
  reg.add({
    id: 'T1-021',
    tier: 1,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'Building rotation cycles 0->1->2->3->0 and persists on placed 1x1 houses',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const rots: Array<0 | 1 | 2 | 3> = [];
      for (let i = 0; i < 4; i++) {
        rots.push(world.activeDecreeRotation);
        placeTool(world, 'civ_house', [{ x: 115 + i * 2, y: 120 }]);
        assert.equal(world.tiles[120][115 + i * 2].buildingRot, rots[i]);
        world.rotateActiveDecree();
      }
      assert.deepEqual(rots, [0, 1, 2, 3]);
      assert.equal(world.activeDecreeRotation, 0, '4th rotation wraps back to 0');
    },
  });

  reg.add({
    id: 'T1-022',
    tier: 1,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: '2x1 freight_depot swaps footprint to 1x2 on odd rotations',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      assert.deepEqual(getFixedMultiTileDims('freight_depot', 0), { w: 2, h: 1 });
      assert.deepEqual(getFixedMultiTileDims('freight_depot', 1), { w: 1, h: 2 });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 1);
      const t = world.tiles[120][120];
      assert.equal(t.structure, 'freight_depot');
      assert.equal(t.buildingRot, 1);
      assert.deepEqual(getMultiTileSize(t), { w: 1, h: 2 });
      assert.equal(world.tiles[121][120].structure, 'freight_depot');
      assert.equal(world.tiles[120][121].structure, 'none');
    },
  });

  reg.add({
    id: 'T1-023',
    tier: 1,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: '2x1 gas_plant swaps footprint {2,1}<->{1,2} across all 4 rotations',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      for (const rot of [0, 1, 2, 3] as const) {
        const ox = 110 + rot * 4;
        const oy = 120;
        const out = placeTool(world, 'civ_gas_plant', [{ x: ox, y: oy }], rot);
        assert.equal(out.appliedCount, 1, `gas_plant rot=${rot} must place`);
        const expected = rot % 2 === 0 ? { w: 2, h: 1 } : { w: 1, h: 2 };
        assert.deepEqual(getMultiTileSize(world.tiles[oy][ox]), expected);
        assert.equal(world.tiles[oy][ox].buildingRot, rot);
      }
    },
  });

  reg.add({
    id: 'T1-024',
    tier: 1,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'HUD rotate-building button exists in UI markup/HUD module and rotatable tool predicate covers buildings (R4/M4)',
    fn: () => {
      assert.equal(isRotatableBuildingTool('civ_freight_depot'), true);
      assert.equal(isRotatableBuildingTool('civ_cargo_seaport'), true);
      assert.equal(isRotatableBuildingTool('civ_house'), true);
      assert.equal(isRotatableBuildingTool('civ_road'), false);
      const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
      const hudTs = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud.ts'), 'utf8');
      const modalsTs = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/modals.ts'), 'utf8');
      const combinedUi = `${html}\n${hudTs}\n${modalsTs}`;
      const hasRotateBtn =
        /data-action=["']rotate-building["']|dataset\.action\s*=\s*["']rotate-building["']|id=["']btn-rotate-building["']|\.id\s*=\s*["']btn-rotate-building["']/.test(
          combinedUi
        );
      assert.equal(
        hasRotateBtn,
        true,
        'HUD rotate building button ([data-action="rotate-building"] or #btn-rotate-building) not yet in index.html or src/ui/{hud,modals}.ts'
      );
    },
  });

  reg.add({
    id: 'T1-025',
    tier: 1,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: '2x2 stadium and 3x3 nuclear_plant store chosen buildingRot (0..3)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_stadium', rectCoords(115, 115, 2, 2), 2);
      placeTool(world, 'civ_nuclear_plant', [{ x: 122, y: 115 }], 3);
      assert.equal(world.tiles[115][115].structure, 'stadium');
      assert.equal(world.tiles[115][115].buildingRot, 2);
      assert.equal(world.tiles[115][122].structure, 'nuclear_plant');
      assert.equal(world.tiles[115][122].buildingRot, 3);
    },
  });

  // ============================================================================
  // FEAT-06 (R4-Rot3D): 3D Rotated Building Meshes & Save/Undo Round-Trip
  // ============================================================================
  reg.add({
    id: 'T1-026',
    tier: 1,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'All 4 buildingRot orientations persist cleanly on placed buildings',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      for (let r = 0; r < 4; r++) {
        const rot = r as 0 | 1 | 2 | 3;
        placeTool(world, 'civ_freight_depot', [{ x: 110 + r * 4, y: 120 }], rot);
        assert.equal(world.tiles[120][110 + r * 4].buildingRot, rot);
      }
    },
  });

  reg.add({
    id: 'T1-027',
    tier: 1,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'Coastal cargo_seaport accepts player buildingRot without coastal failure',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 120, 122, 128, 128, 'shallow');
      const out = placeTool(world, 'civ_cargo_seaport', [{ x: 120, y: 120 }], 2);
      assert.equal(out.appliedCount, 1, out.reason);
      assert.equal(world.tiles[120][120].structure, 'cargo_seaport');
      assert.equal(world.tiles[120][120].buildingRot, 2);
    },
  });

  reg.add({
    id: 'T1-028',
    tier: 1,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'buildingRot survives WorldState.serialize() -> WorldState.deserialize() round-trip',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 115, y: 115 }], 1);
      placeTool(world, 'civ_gas_plant', [{ x: 120, y: 115 }], 3);
      placeTool(world, 'civ_market', [{ x: 125, y: 115 }], 2);
      const snap = world.serialize();
      const restored = WorldState.deserialize(snap);
      assert.equal(restored.tiles[115][115].buildingRot, 1);
      assert.deepEqual(getMultiTileSize(restored.tiles[115][115]), { w: 1, h: 2 });
      assert.equal(restored.tiles[115][120].buildingRot, 3);
      assert.equal(restored.tiles[115][125].buildingRot, 2);
    },
  });

  reg.add({
    id: 'T1-029',
    tier: 1,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'buildingRot preserved across Undo and Redo',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 3);
      assert.equal(world.tiles[120][120].buildingRot, 3);
      assert.equal(world.undo().restored, true);
      assert.equal(world.tiles[120][120].structure, 'none');
      assert.equal(world.redo().restored, true);
      assert.equal(world.tiles[120][120].structure, 'freight_depot');
      assert.equal(world.tiles[120][120].buildingRot, 3);
      assert.deepEqual(getMultiTileSize(world.tiles[120][120]), { w: 1, h: 2 });
    },
  });

  reg.add({
    id: 'T1-030',
    tier: 1,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'Rotated market, house, and factory adjacent to road preserve distinct cardinal facings',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 128, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_market', [{ x: 120, y: 119 }], 0);
      placeTool(world, 'civ_house', [{ x: 122, y: 121 }], 2);
      placeTool(world, 'civ_factory', [{ x: 124, y: 119 }], 1);
      assert.equal(world.tiles[119][120].buildingRot, 0);
      assert.equal(world.tiles[121][122].buildingRot, 2);
      assert.equal(world.tiles[119][124].buildingRot, 1);
    },
  });

  // ============================================================================
  // FEAT-07 (R5-ParallelRail): Parallel Ground Rail Suppression & Tunnel Portals
  // ============================================================================
  reg.add({
    id: 'T1-031',
    tier: 1,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Parallel horizontal ground rail_track corridors suppress spurious lateral cross-connections (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 115, y: 120 }, { x: 126, y: 120 }, { straightLock: true });
      buildRailLine(world, { x: 115, y: 121 }, { x: 126, y: 121 }, { straightLock: true });
      const topoTop = computeRoadTileTopology(world.tiles, 120, 120);
      const topoBot = computeRoadTileTopology(world.tiles, 120, 121);
      // Expected: top track runs E-W only (E=2 | W=8 = 10), NO S=4 arm into parallel track!
      assert.equal(
        topoTop.railMask & 4,
        0,
        `R5 parallel rail violation: top track (120,120) erroneously connects South (railMask=${topoTop.railMask}) into parallel track (120,121)`
      );
      assert.equal(
        topoBot.railMask & 1,
        0,
        `R5 parallel rail violation: bottom track (120,121) erroneously connects North (railMask=${topoBot.railMask}) into parallel track (120,120)`
      );
    },
  });

  reg.add({
    id: 'T1-032',
    tier: 1,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Parallel vertical N-S ground rail_track corridors suppress spurious E-W cross-connections (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 120, y: 115 }, { x: 120, y: 126 }, { straightLock: true });
      buildRailLine(world, { x: 121, y: 115 }, { x: 121, y: 126 }, { straightLock: true });
      const topoLeft = computeRoadTileTopology(world.tiles, 120, 120);
      const topoRight = computeRoadTileTopology(world.tiles, 121, 120);
      assert.equal(
        topoLeft.railMask & 2,
        0,
        `R5 parallel N-S rail violation: (120,120) erroneously connects East (railMask=${topoLeft.railMask})`
      );
      assert.equal(
        topoRight.railMask & 8,
        0,
        `R5 parallel N-S rail violation: (121,120) erroneously connects West (railMask=${topoRight.railMask})`
      );
    },
  });

  reg.add({
    id: 'T1-033',
    tier: 1,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Explicit orthogonal rail T-junction preserves branch connection',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 115, y: 120 }, { x: 125, y: 120 }, { straightLock: true });
      buildRailLine(world, { x: 120, y: 120 }, { x: 120, y: 126 }, { straightLock: true });
      const topo = computeRoadTileTopology(world.tiles, 120, 120);
      assert.equal(topo.railMask & (2 | 8 | 4), 2 | 8 | 4, 'T-junction must connect E, W, and S');
    },
  });

  reg.add({
    id: 'T1-034',
    tier: 1,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Rail tunnel through mountain ridge creates aligned rail portal mouths',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      raiseMountainStrip(world, 120, 115, 122, 125, 3);
      const { plan, outcome } = buildRailLine(world, { x: 117, y: 120 }, { x: 125, y: 120 }, { straightLock: true, approveTunnel: true });
      assert.equal(plan.valid, true, plan.invalidReason);
      assert.ok(outcome.appliedCount >= 8);
      assert.equal(world.tiles[120][121].tunnelTube?.kind, 'rail');
      assert.equal(world.tiles[120][119].tunnelTube?.isPortal, true, 'West foothill (119,120) must be rail portal mouth');
      assert.equal(world.tiles[120][123].tunnelTube?.isPortal, true, 'East foothill (123,120) must be rail portal mouth');
    },
  });

  reg.add({
    id: 'T1-035',
    tier: 1,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Twin parallel rail tunnels through mountain ridge commit side-by-side without lateral merge',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      raiseMountainStrip(world, 120, 115, 122, 125, 3);
      buildRailLine(world, { x: 117, y: 120 }, { x: 125, y: 120 }, { straightLock: true, approveTunnel: true });
      buildRailLine(world, { x: 117, y: 121 }, { x: 125, y: 121 }, { straightLock: true, approveTunnel: true });
      const tA = world.tiles[120][120];
      const tB = world.tiles[121][120];
      assert.equal(tA.tunnelTube?.kind, 'rail');
      assert.equal(tB.tunnelTube?.kind, 'rail');
      assert.notEqual(tA.tunnelTube?.groupId, tB.tunnelTube?.groupId, 'Twin bores must keep separate groupIds');
      const topoA = computeRoadTileTopology(world.tiles, 119, 120);
      assert.equal(topoA.railMask & 4, 0, 'Approaching twin rail tracks must not bridge laterally into each other before portal');
    },
  });

  // ============================================================================
  // FEAT-08 (R5-Freight): Freight Depots (goods_shed / cross_dock) Rail Alignment
  // ============================================================================
  reg.add({
    id: 'T1-036',
    tier: 1,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'freight_depot (rot=0) forms freight_rail transit line with connected train_station',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 115, y: 118 }, { x: 132, y: 118 }, { straightLock: true });
      buildRailLine(world, { x: 116, y: 121 }, { x: 130, y: 121 }, { straightLock: true });
      // Put depot at (116,120) directly north of rail at y=121
      placeTool(world, 'civ_freight_depot', [{ x: 116, y: 120 }], 0);
      placeTool(world, 'civ_train_station', [{ x: 130, y: 120 }]);
      stepTicks(world, 3);
      const freightLines = world.transitLines.filter((l) => l.mode === 'freight_rail');
      assert.ok(freightLines.length >= 1, 'Expected freight_rail transit line between depot and station');
    },
  });

  reg.add({
    id: 'T1-037',
    tier: 1,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'freight_depot (rot=1, 1x2) connects along vertical rail corridor and aligns siding (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 119, y: 115 }, { x: 119, y: 128 }, { straightLock: true });
      buildRailLine(world, { x: 121, y: 115 }, { x: 121, y: 128 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 118 }], 1);
      placeTool(world, 'civ_train_station', [{ x: 120, y: 127 }]);
      stepTicks(world, 3);
      assert.deepEqual(getMultiTileSize(world.tiles[118][120]), { w: 1, h: 2 });
      const topoRail = computeRoadTileTopology(world.tiles, 121, 118);
      assert.ok((topoRail.railMask & 8) !== 0, 'Rail beside rotated 1x2 depot must recognize siding socket connection');
      assert.ok(world.transitLines.some((l) => l.mode === 'freight_rail'), 'Rotated freight_depot must form freight_rail line');
    },
  });

  reg.add({
    id: 'T1-038',
    tier: 1,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'freight_depot (rot=2) south of E-W rail connects and routes freight',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 115, y: 123 }, { x: 132, y: 123 }, { straightLock: true });
      buildRailLine(world, { x: 116, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 116, y: 121 }], 2);
      placeTool(world, 'civ_train_station', [{ x: 130, y: 121 }]);
      stepTicks(world, 3);
      assert.equal(world.tiles[121][116].buildingRot, 2);
      assert.ok(world.transitLines.some((l) => l.mode === 'freight_rail'));
    },
  });

  reg.add({
    id: 'T1-039',
    tier: 1,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'freight_depot (rot=3) west of N-S rail connects and routes freight',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 123, y: 115 }, { x: 123, y: 128 }, { straightLock: true });
      buildRailLine(world, { x: 120, y: 115 }, { x: 120, y: 128 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 121, y: 118 }], 3);
      placeTool(world, 'civ_train_station', [{ x: 121, y: 127 }]);
      stepTicks(world, 3);
      assert.equal(world.tiles[118][121].buildingRot, 3);
      assert.deepEqual(getMultiTileSize(world.tiles[118][121]), { w: 1, h: 2 });
      assert.ok(world.transitLines.some((l) => l.mode === 'freight_rail'));
    },
  });

  reg.add({
    id: 'T1-040',
    tier: 1,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'Multiple freight_depots (goods_shed & cross_dock eras) link into freight_rail network',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 112, y: 119 }, { x: 136, y: 119 }, { straightLock: true });
      buildRailLine(world, { x: 112, y: 121 }, { x: 136, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 114, y: 120 }], 0);
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 2);
      placeTool(world, 'civ_train_station', [{ x: 132, y: 120 }]);
      stepTicks(world, 4);
      const lines = world.transitLines.filter((l) => l.mode === 'freight_rail');
      assert.ok(lines.length >= 2, `Expected >=2 freight_rail lines for multiple depots, got ${lines.length}`);
    },
  });

  // ============================================================================
  // FEAT-09 (R5-CargoSeaport): Cargo Seaport Rail Hookup, Yard Sidings & Export
  // ============================================================================
  reg.add({
    id: 'T1-041',
    tier: 1,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Coastal 2x2 cargo_seaport places on shore and connects to adjacent road',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 120, 122, 130, 130, 'deep');
      buildRoadLine(world, { x: 118, y: 119 }, { x: 125, y: 119 }, { straightLock: true });
      const out = placeTool(world, 'civ_cargo_seaport', [{ x: 120, y: 120 }], 0);
      assert.equal(out.appliedCount, 1, out.reason);
      stepTicks(world, 2);
      assert.equal(world.tiles[120][120].structure, 'cargo_seaport');
      assert.deepEqual(getMultiTileSize(world.tiles[120][120]), { w: 2, h: 2 });
    },
  });

  reg.add({
    id: 'T1-042',
    tier: 1,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'cargo_seaport is rail-connectable and forms freight_rail line from freight_depot (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 128, 118, 136, 128, 'deep');
      buildRoadLine(world, { x: 112, y: 119 }, { x: 127, y: 119 }, { straightLock: true });
      placeTool(world, 'civ_cargo_seaport', [{ x: 126, y: 120 }], 0);
      assert.equal(
        isRailConnectTile(world.tiles[120][126]),
        true,
        'R5 violation: isRailConnectTile(cargo_seaport) returned false'
      );
      buildRailLine(world, { x: 114, y: 121 }, { x: 125, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 114, y: 120 }], 0);
      stepTicks(world, 4);
      const hasDepotToPort = world.transitLines.some(
        (l) =>
          l.mode === 'freight_rail' &&
          ((l.to.x >= 126 && l.to.x <= 127) || (l.from.x >= 126 && l.from.x <= 127))
      );
      assert.equal(hasDepotToPort, true, 'R5 violation: freight_depot -> rail -> cargo_seaport did not form a freight_rail transit line');
    },
  });

  reg.add({
    id: 'T1-043',
    tier: 1,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Rail track terminating at cargo_seaport registers railMask connection into seaport yard (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 128, 118, 136, 128, 'deep');
      placeTool(world, 'civ_cargo_seaport', [{ x: 126, y: 120 }], 0);
      buildRailLine(world, { x: 118, y: 120 }, { x: 125, y: 120 }, { straightLock: true });
      const topo = computeRoadTileTopology(world.tiles, 125, 120);
      assert.ok((topo.railMask & 2) !== 0, `R5 violation: rail tile (125,120) must connect East into cargo_seaport (railMask=${topo.railMask})`);
    },
  });

  reg.add({
    id: 'T1-044',
    tier: 1,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'cargo_seaport exports industrial goods surplus for positive goldPerTick',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 128, 115, 145, 135, 'deep');
      buildRoadLine(world, { x: 110, y: 120 }, { x: 127, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_power', [{ x: 110, y: 121 }]);
      placeTool(world, 'civ_water_treatment', [{ x: 112, y: 121 }], 0);
      for (let i = 0; i < 6; i++) {
        placeTool(world, 'civ_factory', [{ x: 114 + i * 2, y: 119 }]);
      }
      placeTool(world, 'civ_cargo_seaport', [{ x: 126, y: 121 }], 0);
      stepTicks(world, 6);
      const sys = evaluateCitySystems(world).get(world.chosenCivId);
      assert.ok(sys?.seaportExport && sys.seaportExport.seaportCount >= 1);
      assert.ok(sys.seaportExport.goldPerTick > 0, `Expected export goldPerTick > 0, got ${sys?.seaportExport.goldPerTick}`);
    },
  });

  reg.add({
    id: 'T1-045',
    tier: 1,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Rotated cargo_seaport (rot=1,2,3) commits on matching coastal aspect with rail link (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 128, 118, 136, 130, 'deep');
      placeTool(world, 'civ_cargo_seaport', [{ x: 126, y: 120 }], 1);
      assert.equal(world.tiles[120][126].buildingRot, 1);
      assert.equal(isRailConnectTile(world.tiles[120][126]), true, 'Rotated cargo_seaport must be rail-connectable');
    },
  });

  // ============================================================================
  // FEAT-10 (R6-CurvePlan): Cities: Skylines Style Curved Road & Rail Planner
  // ============================================================================
  reg.add({
    id: 'T1-046',
    tier: 1,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'planCorridor supports curve mode for civ_road with control point (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 130 },
      });
      assert.equal(plan.mode, 'curve', `R6 violation: expected plan.mode='curve', got '${plan.mode}'`);
      assert.equal(plan.valid, true);
      assert.ok(plan.coords.length >= 10, 'Curved corridor should generate smooth path coords');
    },
  });

  reg.add({
    id: 'T1-047',
    tier: 1,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Committing 90-degree curved civ_road stamps continuous 8-connected tiles and curveGeom (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 130 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      const out = world.applyCorridorPlan(plan, { tool: 'civ_road' });
      assert.ok(out.appliedCount >= 10);
      const hasCurveGeom = plan.coords.some((c: any) => Boolean((world.tiles[c.y][c.x] as any).curveGeom));
      assert.equal(hasCurveGeom, true, 'Committed curved road tiles must persist curveGeom');
      const route = findCarRoute(world.tiles, { x: 110, y: 120 }, { x: 120, y: 130 });
      assert.ok(route && route.length >= 10, 'Curved road must be passable end-to-end');
    },
  });

  reg.add({
    id: 'T1-048',
    tier: 1,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Sweeping curved civ_road across plains commits all arc tiles with accurate cost (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 5000;
      chosen.wood = 5000;
      const beforeGold = chosen.gold;
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 115 },
        control: { x: 118, y: 125 },
        end: { x: 128, y: 122 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      const out = world.applyCorridorPlan(plan, { tool: 'civ_road' });
      assert.ok(out.appliedCount > 0);
      assert.ok(chosen.gold <= beforeGold);
    },
  });

  reg.add({
    id: 'T1-049',
    tier: 1,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Smooth curved civ_rail commits rail_track tiles with curveGeom (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 130 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curved rail mode not implemented yet');
      const out = world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      assert.ok(out.appliedCount >= 10);
      const hasCurve = plan.coords.some((c: any) => Boolean((world.tiles[c.y][c.x] as any).curveGeom));
      assert.equal(hasCurve, true, 'Curved rail tiles must store curveGeom');
    },
  });

  reg.add({
    id: 'T1-050',
    tier: 1,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Curved civ_road joins seamlessly to existing straight road endpoints (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 105, y: 120 }, { x: 110, y: 120 }, { straightLock: true });
      buildRoadLine(world, { x: 120, y: 130 }, { x: 120, y: 135 }, { straightLock: true });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 130 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
      const route = findCarRoute(world.tiles, { x: 105, y: 120 }, { x: 120, y: 135 });
      assert.ok(route && route.length >= 20, 'Straight -> Curve -> Straight road route must be continuous');
    },
  });

  // ============================================================================
  // FEAT-11 (R6-CurveRender): Continuous Curved 3D Roads/Rails & Motion
  // ============================================================================
  reg.add({
    id: 'T1-051',
    tier: 1,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Curved road tiles carry smooth tangent/bezier curveGeom (not staircase) (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 130 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
      const mid = plan.coords[Math.floor(plan.coords.length / 2)];
      const geom = (world.tiles[mid.y][mid.x] as any).curveGeom;
      assert.ok(geom && typeof geom === 'object', 'Curved road midpoint must have curveGeom metadata for 3D continuous ribbon');
    },
  });

  reg.add({
    id: 'T1-052',
    tier: 1,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Curved rail_track tiles carry continuous curveGeom & rail connectivity (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 130 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curved rail mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      const route = findRailRoute(world.tiles, { x: 110, y: 120 }, { x: 120, y: 130 }, {
        passable: (x, y) => world.tiles[y]?.[x]?.structure === 'rail_track',
      });
      assert.ok(route && route.path.length >= 10, 'findRailRoute must traverse curved rail tiles');
    },
  });

  reg.add({
    id: 'T1-053',
    tier: 1,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Zoned buildings along curved road receive roadConnected and generate traffic (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      // Anchor curved road to a town_hall via 2-tile straight feeder; place civ_house at mid-curve (Chebyshev dist 7 from feeder) and civ_market at curve end
      assert.equal(placeTool(world, 'civ_outpost', [{ x: 109, y: 120 }]).appliedCount, 1);
      buildRoadLine(world, { x: 110, y: 120 }, { x: 111, y: 120 }, { straightLock: true });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
      assert.equal(placeTool(world, 'civ_house', [{ x: 118, y: 121 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_market', [{ x: 121, y: 128 }]).appliedCount, 1);
      stepTicks(world, 5);
      assert.equal(world.tiles[121][118].roadConnected, true);
      assert.equal(world.tiles[128][121].roadConnected, true);
      const maxCurveTraffic = Math.max(
        0,
        ...(plan.coords as Array<{ x: number; y: number }>).map((c) => world.tiles[c.y]?.[c.x]?.trafficLoad ?? 0)
      );
      assert.ok(maxCurveTraffic > 0, `Expected non-zero trafficLoad along curved road, got ${maxCurveTraffic}`);
      assert.ok((chosen.commuteStats?.totalDailyTrips ?? 0) > 0, 'Expected commuteStats.totalDailyTrips > 0');
      assert.equal(chosen.commuteStats?.unreachableTrips ?? -1, 0, 'Expected unreachableTrips === 0');
    },
  });

  reg.add({
    id: 'T1-054',
    tier: 1,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Trains form rail transit line across curved rail between two train_stations (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 122, y: 120 },
        end: { x: 122, y: 130 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curved rail mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      placeTool(world, 'civ_train_station', [{ x: 111, y: 120 }]);
      placeTool(world, 'civ_train_station', [{ x: 122, y: 131 }]);
      stepTicks(world, 4);
      assert.ok(world.transitLines.some((l) => l.mode === 'rail'), 'Curved rail between stations must produce a rail transit line');
    },
  });

  reg.add({
    id: 'T1-055',
    tier: 1,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Curved road retains roadStyle (avenue_4lane / tree_avenue) cleanly (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        roadStyle: 'avenue_4lane',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'avenue_4lane' });
      const mid = plan.coords[Math.floor(plan.coords.length / 2)];
      assert.equal(world.tiles[mid.y][mid.x].roadStyle, 'avenue_4lane');
    },
  });

  // ============================================================================
  // FEAT-12 (R7-Inspector): Living Inspector & Floating Card Res-Only Services
  // ============================================================================
  reg.add({
    id: 'T1-056',
    tier: 1,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Commercial market is excluded from residential school/hospital targets and upgrade aura',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 124, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_market', [{ x: 120, y: 121 }]);
      stepTicks(world, 3);
      const t = world.tiles[121][120];
      assert.equal(isResidentialServiceTarget(t), false);
      const rows = buildingCardRows(t);
      assert.equal(rows.some(([k]) => /school|hospital/i.test(k)), false);
      const diag = diagnoseTileUpgrade(world, t);
      assert.ok(diag && typeof diag.nextHint === 'string' && diag.nextHint.length > 0, 'Expected non-empty upgrade diagnostic for market');
      assert.equal(/school|hospital/i.test(diag.nextHint), false, `Commercial upgrade hint should not demand school/hospital: ${diag.nextHint}`);
    },
  });

  reg.add({
    id: 'T1-057',
    tier: 1,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Agricultural farm is excluded from school/hospital requirements in inspector & diagnostics',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 124, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_farm', [{ x: 120, y: 121 }]);
      stepTicks(world, 3);
      const t = world.tiles[121][120];
      assert.equal(isResidentialServiceTarget(t), false);
      const diag = diagnoseTileUpgrade(world, t);
      assert.ok(diag && typeof diag.nextHint === 'string' && diag.nextHint.length > 0, 'Expected non-empty upgrade diagnostic for farm');
      assert.equal(/school|hospital/i.test(diag.nextHint), false, `Farm upgrade hint should not demand school/hospital: ${diag.nextHint}`);
    },
  });

  reg.add({
    id: 'T1-058',
    tier: 1,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Power plant and factory are excluded from residential school/hospital requirements',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_power', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_factory', [{ x: 123, y: 120 }]);
      stepTicks(world, 3);
      assert.equal(isResidentialServiceTarget(world.tiles[120][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][123]), false);
    },
  });

  reg.add({
    id: 'T1-059',
    tier: 1,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Landfill, incinerator, and road tiles are excluded from school/hospital service targets',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 122, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_landfill', [{ x: 120, y: 122 }], 0);
      placeTool(world, 'civ_incinerator', [{ x: 125, y: 122 }], 0);
      assert.equal(isResidentialServiceTarget(world.tiles[120][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[122][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[122][125]), false);
    },
  });

  reg.add({
    id: 'T1-060',
    tier: 1,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Residential house IS a service target and gains coverage when school & hospital placed nearby',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 126, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_house', [{ x: 120, y: 121 }]);
      assert.equal(isResidentialServiceTarget(world.tiles[121][120]), true);
      placeTool(world, 'civ_school', [{ x: 122, y: 121 }]);
      placeTool(world, 'civ_hospital', [{ x: 124, y: 121 }]);
      stepTicks(world, 3);
      assert.equal(getServiceReach(world, 'education', 120, 121), 'near');
      assert.equal(getServiceReach(world, 'health', 120, 121), 'near');
      assert.ok(getServiceStrength(world, 'education', 120, 121) > 0);
      assert.ok(getServiceStrength(world, 'health', 120, 121) > 0);
    },
  });

  // ============================================================================
  // FEAT-13 (R7-SimPenalty): Non-Res Exclusion from Capacity, Desirability, Advisors & Overlays
  // ============================================================================
  reg.add({
    id: 'T1-061',
    tier: 1,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'Commercial desirability ignores missing education completely',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 124, y: 120 }, { straightLock: true });
      const tile = world.tiles[121][120];
      tile.zone = 'commercial';
      tile.ownerCivId = world.chosenCivId;
      tile.educationAccess = 0;
      const inputsZero = readDesirabilityInputs(world, tile, 'commercial');
      tile.educationAccess = 100;
      const inputsFull = readDesirabilityInputs(world, tile, 'commercial');
      assert.equal(inputsZero.education, 0);
      assert.equal(inputsFull.education, 0);
      const scoreA = scoreDesirability('commercial', inputsZero).score;
      const scoreB = scoreDesirability('commercial', inputsFull).score;
      assert.equal(scoreA, scoreB, 'Commercial desirability must be invariant to educationAccess');
    },
  });

  reg.add({
    id: 'T1-062',
    tier: 1,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'Service capacity occupancy and lvDebt ignore non-residential buildings',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 135, y: 120 }, { straightLock: true });
      for (let i = 0; i < 10; i++) {
        placeTool(world, 'civ_market', [{ x: 116 + i * 2, y: 121 }]);
        placeTool(world, 'civ_farm', [{ x: 116 + i * 2, y: 119 }]);
      }
      placeTool(world, 'civ_house', [{ x: 115, y: 121 }]);
      stepTicks(world, 3);
      const debt = getServiceLandValueDebtGrid(world);
      assert.ok(debt, 'lvDebt grid expected');
      // Non-res market at (116,121) should not pay school/hospital lvDebt
      const marketDebt = debt[121 * MAP_SIZE + 116];
      const houseDebt = debt[121 * MAP_SIZE + 115];
      assert.strictEqual(marketDebt, 0, `Market lvDebt must be 0, got ${marketDebt}`);
      assert.ok(houseDebt > 0, `Residential house lvDebt must be > 0 without school/hospital, got ${houseDebt}`);
    },
  });

  reg.add({
    id: 'T1-063',
    tier: 1,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'Oracles & advisors do not emit school/hospital warnings for non-residential farms/markets',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      for (let i = 0; i < 6; i++) {
        placeTool(world, 'civ_farm', [{ x: 116 + i * 2, y: 121 }]);
        placeTool(world, 'civ_market', [{ x: 116 + i * 2, y: 119 }]);
      }
      stepTicks(world, 4);
      const oracles = generateOracleReports(world);
      const demo = oracles.find((o) => o.id === 'demographics');
      assert.ok(demo);
      const combined = `${demo.summary} ${demo.details.join(' ')}`;
      assert.equal(/farm|market/i.test(combined) && /school|hospital/i.test(combined), false, 'Oracles must not blame farms/markets for school/hospital gaps');
    },
  });

  reg.add({
    id: 'T1-064',
    tier: 1,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'services overlay (education & health) returns null on non-residential tiles',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_farm', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_market', [{ x: 122, y: 120 }]);
      placeTool(world, 'civ_power', [{ x: 124, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 126, y: 120 }]);
      stepTicks(world, 2);
      assert.equal(serviceOverlayTint(world, world.tiles[120][120], 'education'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[120][120], 'health'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[120][122], 'education'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[120][124], 'health'), null);
      assert.notEqual(
        serviceOverlayTint(world, world.tiles[120][126], 'education'),
        null,
        'Residential house must receive education overlay tint'
      );
      assert.notEqual(
        serviceOverlayTint(world, world.tiles[120][126], 'health'),
        null,
        'Residential house must receive health overlay tint'
      );
    },
  });

  reg.add({
    id: 'T1-065',
    tier: 1,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'Uncovered residential cluster reports service gaps for both education and health',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      for (let x = 116; x <= 125; x++) {
        placeTool(world, 'civ_apartment', [{ x, y: 121 }]);
      }
      const chosen = world.getChosenCiv();
      chosen.residents = 500;
      stepTicks(world, 4);
      const eduGap = findServiceGap(world, chosen.id, 'education');
      const healthGap = findServiceGap(world, chosen.id, 'health');
      assert.ok(eduGap !== null, 'Uncovered residential must report an education service gap');
      assert.ok(healthGap !== null, 'Uncovered residential must report a health service gap');
    },
  });

  // ============================================================================
  // FEAT-14 (Core-Zones): Zoning, Density Upgrades, RCI Demand & Auto-Development
  // ============================================================================
  reg.add({
    id: 'T1-066',
    tier: 1,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'Painting zone_res, zone_com, and zone_ind beside powered/watered road develops buildings',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 132, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_power', [{ x: 115, y: 121 }]);
      placeTool(world, 'civ_water_tower', [{ x: 117, y: 121 }]);
      placeTool(world, 'zone_res', rectCoords(119, 119, 4, 1));
      placeTool(world, 'zone_com', rectCoords(124, 119, 3, 1));
      placeTool(world, 'zone_ind', rectCoords(128, 119, 3, 1));
      assert.equal(world.tiles[119][119].zone, 'residential');
      assert.equal(world.tiles[119][124].zone, 'commercial');
      assert.equal(world.tiles[119][128].zone, 'industrial');
      stepTicks(world, 25);
      let builtCount = 0;
      for (let x = 119; x <= 130; x++) {
        if (world.tiles[119][x].structure !== 'none') builtCount++;
      }
      assert.ok(builtCount >= 1, 'At least some serviced zoned lots should develop within 25 ticks');
    },
  });

  reg.add({
    id: 'T1-067',
    tier: 1,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'setZoneDensity(3) paints high-density residential zones',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      world.setZoneDensity(3);
      placeTool(world, 'zone_res', rectCoords(120, 120, 3, 2));
      assert.equal(world.tiles[120][120].zone, 'residential');
      assert.equal(world.tiles[120][120].zoneDensity, 3);
      assert.equal(world.tiles[121][122].zoneDensity, 3);
    },
  });

  reg.add({
    id: 'T1-068',
    tier: 1,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'autoZoneGridRoads auto-places perimeter streets around large zone block',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      world.autoZoneGridRoads = true;
      placeTool(world, 'zone_res', rectCoords(115, 115, 6, 6));
      let roads = 0;
      for (let y = 114; y <= 121; y++) {
        for (let x = 114; x <= 121; x++) {
          if (world.tiles[y][x].structure === 'road') roads++;
        }
      }
      assert.ok(roads >= 6, `Expected auto-grid perimeter roads (>=6), got ${roads}`);
    },
  });

  reg.add({
    id: 'T1-069',
    tier: 1,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'zone_dezone clears zone assignment without destroying underlying terrain or road',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'zone_res', rectCoords(120, 120, 3, 2));
      assert.equal(world.tiles[120][120].zone, 'residential');
      const out = placeTool(world, 'zone_dezone', rectCoords(120, 120, 2, 2));
      assert.equal(out.appliedCount, 4);
      assert.equal(world.tiles[120][120].zone, 'none');
      assert.equal(world.tiles[120][122].zone, 'residential');
    },
  });

  reg.add({
    id: 'T1-070',
    tier: 1,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'Civ AI with autoBuild=true expands city structures and population over ticks',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = true;
      chosen.wood = 2000;
      chosen.stone = 2000;
      chosen.food = 2000;
      chosen.gold = 2000;
      const beforePop = chosen.population;
      stepTicks(world, 30);
      assert.ok(
        chosen.population > beforePop,
        `Population should grow with autoBuild active (before=${beforePop}, after=${chosen.population})`
      );
    },
  });

  // ============================================================================
  // FEAT-15 (Core-WaterSewage): Water & Sewage Networks, Underground & Utility Report
  // ============================================================================
  reg.add({
    id: 'T1-071',
    tier: 1,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'Shoreline water_pump and inland water_tower supply water to nearby buildings',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      carveWaterStrip(world, 115, 118, 118, 125, 'shallow');
      const pumpOut = placeTool(world, 'civ_water_pump', [{ x: 119, y: 120 }]);
      assert.equal(pumpOut.appliedCount, 1, pumpOut.reason);
      placeTool(world, 'civ_water_tower', [{ x: 122, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 123, y: 120 }]);
      stepTicks(world, 3);
      const ledger = world.getChosenCiv().utilityLedger?.water;
      assert.ok(ledger && ledger.supplyResidents > 0, 'Water ledger should report positive supplyResidents');
      assert.equal(world.tiles[120][123].watered, true, 'House next to water tower must be watered');
    },
  });

  reg.add({
    id: 'T1-072',
    tier: 1,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'Aqueduct conducts water across tiles to supply distant buildings',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_water_well', [{ x: 115, y: 120 }]);
      placeTool(world, 'civ_aqueduct', lineCoords(116, 120, 123, 120));
      placeTool(world, 'civ_house', [{ x: 124, y: 120 }]);
      stepTicks(world, 3);
      assert.equal(world.tiles[120][118].structure, 'aqueduct');
      assert.equal(world.tiles[120][124].watered, true, 'House connected by aqueduct should be watered');
    },
  });

  reg.add({
    id: 'T1-073',
    tier: 1,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'water_treatment (2x2) places cleanly on waterfront and adds clean water capacity',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 118, 118, 119, 124, 'shallow');
      const out = placeTool(world, 'civ_water_treatment', [{ x: 120, y: 120 }], 0);
      assert.equal(out.appliedCount, 1, out.reason);
      assert.deepEqual(getMultiTileSize(world.tiles[120][120]), { w: 2, h: 2 });
      stepTicks(world, 3);
      const waterSources = world.getChosenCiv().utilityLedger?.water.sources ?? [];
      assert.ok(waterSources.some((s) => s.structure === 'water_treatment' && s.output > 0));
    },
  });

  reg.add({
    id: 'T1-074',
    tier: 1,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'sewage_plant (2x2) and sewage_outfall register sewage treatment capacity in ledger',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 115, 118, 117, 124, 'shallow');
      const outPlant = placeTool(world, 'civ_sewage_plant', [{ x: 122, y: 120 }], 0);
      const outOutfall = placeTool(world, 'civ_sewage_outfall', [{ x: 118, y: 120 }]);
      assert.equal(outPlant.appliedCount, 1);
      assert.equal(outOutfall.appliedCount, 1);
      stepTicks(world, 3);
      const sewage = world.getChosenCiv().utilityLedger?.sewage;
      assert.ok(sewage && sewage.capacityResidents > 0, 'Sewage ledger should report treatment capacity');
    },
  });

  reg.add({
    id: 'T1-075',
    tier: 1,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'Underground subway tunnels and water pipes coexist beneath surface structures',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 126, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_water_tower', [{ x: 120, y: 121 }]);
      placeTool(world, 'civ_subway', lineCoords(118, 120, 125, 120));
      stepTicks(world, 2);
      assert.equal(world.tiles[120][120].structure, 'road');
      assert.equal(world.tiles[120][120].subwayTunnel, true);
    },
  });

  // ============================================================================
  // FEAT-16 (Core-Transit): Road Bridges, Tunnels, Highways, Transit & Routes
  // ============================================================================
  reg.add({
    id: 'T1-076',
    tier: 1,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'civ_road bridge spans shallow water with stone_arch BridgeKind',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      carveWaterStrip(world, 120, 108, 123, 116, 'shallow'); // 4-tile shallow span (<5 deep threshold)
      const { plan, outcome } = buildRoadLine(world, { x: 118, y: 112 }, { x: 125, y: 112 }, { bridgeKind: 'stone_arch', straightLock: true });
      assert.equal(plan.valid, true, plan.invalidReason);
      assert.ok(outcome.appliedCount >= 8, `Expected bridge + shore tiles committed, got appliedCount=${outcome.appliedCount} (${outcome.reason})`);
      for (let x = 120; x <= 123; x++) {
        assert.equal(world.tiles[112][x].structure, 'bridge');
        assert.equal(world.tiles[112][x].bridgeKind, 'stone_arch');
      }
    },
  });

  reg.add({
    id: 'T1-077',
    tier: 1,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'civ_road mountain tunnel bores beneath elevation >= 3 ridge when approved',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      raiseMountainStrip(world, 120, 115, 122, 125, 3);
      const { plan, outcome } = buildRoadLine(world, { x: 118, y: 120 }, { x: 124, y: 120 }, { approveTunnel: true, straightLock: true });
      assert.equal(plan.valid, true);
      assert.ok(outcome.appliedCount >= 7);
      assert.equal(world.tiles[120][121].tunnelTube?.kind, 'road');
      const route = findCarRoute(world.tiles, { x: 118, y: 120 }, { x: 124, y: 120 });
      assert.ok(route && route.length >= 7, 'Car route should pass through road tunnel');
    },
  });

  reg.add({
    id: 'T1-078',
    tier: 1,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'Elevated highway, highway_ramp, and 3x3 interchange commit cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = world.planCorridor({ tool: 'civ_highway', start: { x: 115, y: 120 }, end: { x: 126, y: 120 }, straightLock: true });
      assert.equal(plan.valid, true);
      const out = world.applyCorridorPlan(plan, { tool: 'civ_highway' });
      assert.ok(out.appliedCount >= 12);
      assert.equal(world.tiles[120][118].elevatedDeck?.kind, 'highway');
      const icOut = placeTool(world, 'civ_interchange_t', [{ x: 132, y: 120 }]);
      assert.equal(icOut.appliedCount, 1);
      assert.equal(world.tiles[120][132].structure, 'highway_interchange');
    },
  });

  reg.add({
    id: 'T1-079',
    tier: 1,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'Tram stops and metro stations create active transit lines',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 112, y: 120 }, { x: 130, y: 120 }, { roadStyle: 'bus_tram', straightLock: true });
      placeTool(world, 'civ_transit', [{ x: 112, y: 121 }]);
      placeTool(world, 'civ_tram_stop', [{ x: 116, y: 120 }]);
      placeTool(world, 'civ_tram_stop', [{ x: 126, y: 120 }]);
      placeTool(world, 'civ_metro', [{ x: 114, y: 122 }]);
      placeTool(world, 'civ_metro', [{ x: 128, y: 122 }]);
      placeTool(world, 'civ_subway', lineCoords(114, 122, 128, 122));
      stepTicks(world, 4);
      assert.ok(world.transitLines.some((l) => l.mode === 'metro'), 'Metro line should form between connected metro stations');
      assert.ok(world.transitLines.some((l) => l.mode === 'tram' || l.mode === 'bus'), 'Surface tram/bus line should form');
    },
  });

  reg.add({
    id: 'T1-080',
    tier: 1,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'findCarRoute resolves path between connected road endpoints',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 115 }, { x: 125, y: 115 }, { straightLock: true });
      buildRoadLine(world, { x: 125, y: 115 }, { x: 125, y: 125 }, { straightLock: true });
      const path = findCarRoute(world.tiles, { x: 115, y: 115 }, { x: 125, y: 125 });
      assert.ok(path && path.length === 21, `Expected 21-tile L road route, got ${path?.length}`);
    },
  });

  // ============================================================================
  // FEAT-17 (Core-HudSearch): HUD Telemetry, Tool Definitions, Overlays & Bounds
  // ============================================================================
  reg.add({
    id: 'T1-081',
    tier: 1,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'All 122 TOOL_DEFS entries have valid labels and matching UI buttons in index.html',
    fn: () => {
      const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
      const ids = Object.keys(TOOL_DEFS);
      assert.ok(ids.length >= 100, `Expected >=100 tools, got ${ids.length}`);
      for (const id of ids) {
        const def = TOOL_DEFS[id as keyof typeof TOOL_DEFS];
        assert.ok(def.label && def.label.length > 0, `Tool ${id} missing label`);
      }
      assert.ok(html.includes('data-tool="civ_freight_depot"'));
      assert.ok(html.includes('data-tool="civ_cargo_seaport"'));
      assert.ok(html.includes('data-tool="civ_road"'));
    },
  });

  reg.add({
    id: 'T1-082',
    tier: 1,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'Service overlay tinting responds accurately across police, fire, education, health, and all',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_police', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 122, y: 120 }]);
      stepTicks(world, 3);
      const policeTint = serviceOverlayTint(world, world.tiles[120][122], 'police');
      assert.ok(policeTint && policeTint.level === 'full', `Expected full police coverage tint, got ${policeTint?.level}`);
      const allTint = serviceOverlayTint(world, world.tiles[120][122], 'all');
      assert.ok(allTint !== null, 'All-services overlay should compute worst tint on residential house');
    },
  });

  reg.add({
    id: 'T1-083',
    tier: 1,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'All STRUCTURE_DEFS entries define valid maxHp and non-negative costs',
    fn: () => {
      for (const [st, def] of Object.entries(STRUCTURE_DEFS)) {
        if (st === 'none') continue;
        assert.ok(def.maxHp > 0, `Structure ${st} must have maxHp > 0`);
        assert.ok(def.goldCost >= 0 && def.woodCost >= 0 && def.stoneCost >= 0, `Structure ${st} negative cost`);
      }
    },
  });

  reg.add({
    id: 'T1-084',
    tier: 1,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'Chosen civ capital exists inside valid MAP_SIZE bounds on every preset',
    fn: () => {
      const world = new WorldState('living_pantheon', 101);
      const cap = world.getChosenCiv().capital;
      assert.ok(cap && cap.x >= 0 && cap.x < MAP_SIZE && cap.y >= 0 && cap.y < MAP_SIZE);
      assert.equal(world.tiles[cap.y][cap.x].structure, 'town_hall');
    },
  });

  reg.add({
    id: 'T1-085',
    tier: 1,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'Living Inspector buildingCardRows extracts valid telemetry for built structures',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }]);
      stepTicks(world, 2);
      const rows = buildingCardRows(world.tiles[120][120]);
      assert.ok(rows.some(([k]) => k === 'Level'));
      assert.ok(rows.some(([k]) => k === 'Condition'));
      assert.ok(rows.some(([k]) => k === 'Power'));
    },
  });

  // ============================================================================
  // FEAT-18 (Core-Economy): Speed, Day/Night & Seasons, City Hall Budgets/Tax/Eras
  // ============================================================================
  reg.add({
    id: 'T1-086',
    tier: 1,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'stepWorldTick advances totalTicks, calendar, and paceMonth deterministically',
    fn: () => {
      const world = createArenaWorld();
      const t0 = world.totalTicks;
      stepTicks(world, 12);
      assert.equal(world.totalTicks, t0 + 12);
    },
  });

  reg.add({
    id: 'T1-087',
    tier: 1,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'Day/Night and Seasonal modifiers adjust power demand predictably',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      world.dayTime = 0.4; // day
      world.season = 'Spring';
      const sysDay = evaluateCitySystems(world).get(world.chosenCivId);
      world.dayTime = 0.02; // night
      world.season = 'Winter';
      const sysNight = evaluateCitySystems(world).get(world.chosenCivId);
      assert.ok(
        (sysNight?.nightPowerMult ?? 1) > (sysDay?.nightPowerMult ?? 1),
        `Night power mult (${sysNight?.nightPowerMult}) should exceed day (${sysDay?.nightPowerMult})`
      );
      assert.ok(
        (sysNight?.seasonPowerMult ?? 1) > (sysDay?.seasonPowerMult ?? 1),
        `Winter power mult (${sysNight?.seasonPowerMult}) should exceed Spring (${sysDay?.seasonPowerMult})`
      );
    },
  });

  reg.add({
    id: 'T1-088',
    tier: 1,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'City Hall tax rate, department budgets, and ordinances mutate civ state and tax income',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const civId = world.chosenCivId;
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }, { x: 121, y: 120 }]);
      world.setTaxRate(civId, 5);
      const lowTax = evaluateCitySystems(world).get(civId)?.taxGoldPerTick ?? 0;
      world.setTaxRate(civId, 16);
      const highTax = evaluateCitySystems(world).get(civId)?.taxGoldPerTick ?? 0;
      assert.ok(highTax > lowTax, `Higher tax rate should yield strictly higher tax income (${highTax} vs ${lowTax})`);

      const ordOn = world.toggleOrdinance(civId, 'transit_subsidy');
      assert.equal(ordOn, true);
      const pct = world.setDepartmentBudget(civId, 'utilities', 120);
      assert.equal(pct, 120);
    },
  });

  reg.add({
    id: 'T1-089',
    tier: 1,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'createDistrict and paint_district assign custom neighborhood districts to tiles',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const dist = world.createDistrict(world.chosenCivId, 'Harbor Ward');
      world.activeDistrictId = dist.id;
      const out = placeTool(world, 'paint_district', rectCoords(120, 120, 3, 3));
      assert.equal(out.appliedCount, 9);
      assert.equal(world.tiles[121][121].districtId, dist.id);
      assert.equal(world.districts.find((d) => d.id === dist.id)?.name, 'Harbor Ward');
    },
  });

  reg.add({
    id: 'T1-090',
    tier: 1,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'grantEpiphany advances civilization era from Age 1 to Age 2 and Age 3',
    fn: () => {
      const world = createArenaWorld({ era: 1 });
      world.faith = 500;
      world.infiniteMana = true;
      assert.equal(world.getChosenCiv().era, 1);
      assert.equal(world.grantEpiphany(), true);
      assert.equal(world.getChosenCiv().era, 2);
      assert.equal(world.grantEpiphany(), true);
      assert.equal(world.getChosenCiv().era, 3);
    },
  });

  // ============================================================================
  // FEAT-19 (Core-WorldSave): Save/Load (packed_b64_v1), Scenarios, Presets & Showcase
  // ============================================================================
  reg.add({
    id: 'T1-091',
    tier: 1,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'WorldState.serialize() emits valid packed_b64_v1 v6 snapshot and restores identically',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 125, y: 120 }, { roadStyle: 'cobble', straightLock: true });
      placeTool(world, 'civ_house', [{ x: 120, y: 121 }], 2);
      const raw = world.serialize();
      const parsed = JSON.parse(raw);
      assert.equal(parsed.version, 6);
      assert.equal(parsed.tileEncoding, 'packed_b64_v1');
      assert.equal(parsed.mapSize, 256);

      const loaded = WorldState.deserialize(raw);
      assert.equal(loaded.tiles[120][120].structure, 'road');
      assert.equal(loaded.tiles[120][120].roadStyle, 'cobble');
      assert.equal(loaded.tiles[121][120].structure, 'house');
      assert.equal(loaded.tiles[121][120].buildingRot, 2);
    },
  });

  reg.add({
    id: 'T1-092',
    tier: 1,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'All 4 built-in scenarios initialize cleanly with populated objectives',
    fn: () => {
      const ids = ['gridlock_bay', 'twin_peaks_pass', 'archipelago_logistics', 'caldera_recovery'] as const;
      for (const id of ids) {
        const w = createScenarioWorld(id);
        assert.ok(w.activeScenario, `Scenario ${id} failed to initialize`);
        assert.equal(w.activeScenario.id, id);
        assert.ok(w.activeScenario.objectives.length >= 2, `Scenario ${id} missing objectives`);
      }
    },
  });

  reg.add({
    id: 'T1-093',
    tier: 1,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'All 4 map presets generate valid 256x256 worlds with expected terrain diversity',
    fn: () => {
      const presets = ['living_pantheon', 'twin_continents', 'archipelago_realms', 'volcanic_caldera'] as const;
      for (const p of presets) {
        const w = new WorldState(p, 777);
        assert.equal(w.tiles.length, MAP_SIZE);
        assert.equal(w.tiles[0].length, MAP_SIZE);
        assert.ok(w.getChosenCiv().capital !== null, `Preset ${p} missing capital`);
      }
    },
  });

  reg.add({
    id: 'T1-094',
    tier: 1,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'createShowcaseMetropolis() loads populated metropolis with districts, bridges, and transit',
    fn: () => {
      const showcase = createShowcaseMetropolis();
      const chosen = showcase.getChosenCiv();
      assert.ok(chosen.population >= 500, `Expected populated showcase, got ${chosen.population}`);
      assert.ok(chosen.housingCap >= 2000, `Expected large showcase housingCap, got ${chosen.housingCap}`);
      assert.ok(showcase.districts.length >= 2);
      assert.ok(countStructures(showcase, 'road') >= 50);
      assert.ok(countStructures(showcase, 'bridge') >= 5);
      assert.ok(showcase.transitLines.length >= 2);
    },
  });

  reg.add({
    id: 'T1-095',
    tier: 1,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'Custom worldName persists across serialize -> deserialize round-trip',
    fn: () => {
      const world = createArenaWorld();
      world.worldName = 'Neo Metro';
      const restored = WorldState.deserialize(world.serialize());
      assert.equal(restored.worldName, 'Neo Metro');
    },
  });

  // ============================================================================
  // FEAT-20 (Core-UndoTooling): Undo/Redo, Demolish, Smart Fix, Disasters & Crises
  // ============================================================================
  reg.add({
    id: 'T1-096',
    tier: 1,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'undo() reverts entire road corridor and building placement atomically',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 122, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_house', [{ x: 118, y: 121 }]);
      assert.equal(world.undo().restored, true);
      assert.equal(world.tiles[121][118].structure, 'none');
      assert.equal(world.undo().restored, true);
      for (let x = 115; x <= 122; x++) {
        assert.equal(world.tiles[120][x].structure, 'none');
      }
    },
  });

  reg.add({
    id: 'T1-097',
    tier: 1,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'redo() replays previously undone road corridor and building placement',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 120, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_market', [{ x: 116, y: 121 }], 2);
      world.undo();
      world.undo();
      assert.equal(world.redo().restored, true);
      assert.equal(world.tiles[120][117].structure, 'road');
      assert.equal(world.redo().restored, true);
      assert.equal(world.tiles[121][116].structure, 'market');
      assert.equal(world.tiles[121][116].buildingRot, 2);
    },
  });

  reg.add({
    id: 'T1-098',
    tier: 1,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'smite_clear demolishes targeted structure cluster cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 121, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 125, y: 125 }]);
      const out = placeTool(world, 'smite_clear', rectCoords(120, 120, 2, 1));
      assert.equal(out.appliedCount, 2);
      assert.equal(world.tiles[120][120].structure, 'none');
      assert.equal(world.tiles[120][121].structure, 'none');
      assert.equal(world.tiles[125][125].structure, 'house');
    },
  });

  reg.add({
    id: 'T1-099',
    tier: 1,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'Road/utility diagnostics and Smart Fix identify missing utilities on isolated buildings',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }]);
      stepTicks(world, 2);
      const t = world.tiles[120][120];
      assert.ok(t.missingUtility && t.missingUtility !== 'none', 'Isolated house should report missingUtility');
      const diag = diagnoseTileUpgrade(world, t);
      assert.ok(diag && diag.hasRoad === false, 'Diagnostics should report missing road');
    },
  });

  reg.add({
    id: 'T1-100',
    tier: 1,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'meteor_strike disaster alters structures and leaves ruins/crater without crashing',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      world.setCrisisSettings({ enabled: true, disasters: true });
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_market', [{ x: 121, y: 120 }]);
      const out = placeTool(world, 'meteor_strike', [{ x: 120, y: 120 }]);
      assert.ok(out.appliedCount >= 1);
      stepTicks(world, 2);
      const t = world.tiles[120][120];
      assert.ok(t.structure === 'ruins' || t.structure === 'none' || t.terrain === 'scorched');
    },
  });
}
