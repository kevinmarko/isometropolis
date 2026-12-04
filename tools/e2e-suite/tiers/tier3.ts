import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  MAP_SIZE,
  WorldState,
  buildRailLine,
  buildRoadLine,
  carveWaterStrip,
  countPlaguedTiles,
  createArenaWorld,
  createShowcaseMetropolis,
  evaluateCitySystems,
  findRailRoute,
  findServiceGap,
  generateOracleReports,
  getMultiTileSize,
  placeTool,
  raiseMountainStrip,
  readDesirabilityInputs,
  rectCoords,
  scoreDesirability,
  serviceOverlayTint,
  stepTicks,
} from '../lib/simHarness.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../../../src/sim/civAi.ts';
import { isNavigableWater } from '../../../src/sim/maritime.ts';
import { isRailConnectTile } from '../../../src/render3d/roads/railGeom.ts';
import { computeRoadTileTopology } from '../../../src/render3d/roads/splines.ts';
import { isResidentialServiceTarget } from '../../../src/sim/serviceCapacity.ts';

function clearPresetStructures(world: WorldState, keepTownHall = true): void {
  const civId = world.chosenCivId;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== civId || t.structure === 'none') continue;
      if (keepTownHall && t.structure === 'town_hall') continue;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
      t.landfillFill = undefined;
      world.markTileDirty(x, y);
    }
  }
  world.recalculatePopAndCap();
}

export function registerTier3(reg: { add: (spec: any) => void }) {
  reg.add({
    id: 'T3-001',
    tier: 3,
    feature: 'FEAT-05+FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'Rotated freight_depot (rot=0..3) connects to adjacent N/E/S/W rail and forms freight_rail lines',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 110, y: 118 }, { x: 135, y: 118 }, { straightLock: true });
      buildRailLine(world, { x: 112, y: 121 }, { x: 132, y: 121 }, { straightLock: true });
      buildRailLine(world, { x: 126, y: 112 }, { x: 126, y: 130 }, { straightLock: true });
      assert.equal(placeTool(world, 'civ_freight_depot', [{ x: 112, y: 120 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_freight_depot', [{ x: 125, y: 114 }], 1).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_freight_depot', [{ x: 116, y: 122 }], 2).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_freight_depot', [{ x: 127, y: 124 }], 3).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_train_station', [{ x: 132, y: 120 }]).appliedCount, 1);
      stepTicks(world, 4);

      assert.equal(world.tiles[120][112].buildingRot, 0);
      assert.equal(world.tiles[114][125].buildingRot, 1);
      assert.equal(world.tiles[122][116].buildingRot, 2);
      assert.equal(world.tiles[124][127].buildingRot, 3);
      const topoRot0 = computeRoadTileTopology(world.tiles, 112, 121);
      const topoRot1 = computeRoadTileTopology(world.tiles, 126, 114);
      const topoRot2 = computeRoadTileTopology(world.tiles, 116, 121);
      const topoRot3 = computeRoadTileTopology(world.tiles, 126, 124);
      assert.ok((topoRot0.railMask & 1) !== 0, 'R5 violation: E-W rail at (112,121) must connect North into rot=0 depot');
      assert.ok((topoRot1.railMask & 8) !== 0, 'R5 violation: N-S rail at (126,114) must connect West into rot=1 1x2 depot');
      assert.ok((topoRot2.railMask & 4) !== 0, 'R5 violation: E-W rail at (116,121) must connect South into rot=2 depot');
      assert.ok((topoRot3.railMask & 2) !== 0, 'R5 violation: N-S rail at (126,124) must connect East into rot=3 1x2 depot');
      assert.ok(world.transitLines.filter((l) => l.mode === 'freight_rail').length >= 4);
    },
  });

  reg.add({
    id: 'T3-002',
    tier: 3,
    feature: 'FEAT-05+FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Rotated cargo_seaport + coastal rail hookup from rotated freight_depot',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 130, 115, 140, 132, 'deep');
      buildRoadLine(world, { x: 112, y: 119 }, { x: 129, y: 119 }, { straightLock: true });
      buildRailLine(world, { x: 114, y: 121 }, { x: 127, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 114, y: 119 }], 1);
      placeTool(world, 'civ_cargo_seaport', [{ x: 128, y: 120 }], 1);
      assert.equal(isRailConnectTile(world.tiles[120][128]), true, 'R5 violation: rotated cargo_seaport missing rail connect');
      stepTicks(world, 4);
      assert.ok(world.transitLines.some((l) => l.mode === 'freight_rail' && (l.to.x >= 128 || l.from.x >= 128)));
    },
  });

  reg.add({
    id: 'T3-003',
    tier: 3,
    feature: 'FEAT-06+FEAT-19',
    req: 'R4',
    baseline: false,
    title: 'Rotated multi-tile buildings preserve buildingRot and {w,h} across Save -> Reload',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 115, y: 120 }], 1);
      placeTool(world, 'civ_gas_plant', [{ x: 120, y: 120 }], 3);
      placeTool(world, 'civ_market', [{ x: 125, y: 120 }], 2);
      const restored = WorldState.deserialize(world.serialize());
      assert.equal(restored.tiles[120][115].buildingRot, 1);
      assert.deepEqual(getMultiTileSize(restored.tiles[120][115]), { w: 1, h: 2 });
      assert.equal(restored.tiles[120][120].buildingRot, 3);
      assert.deepEqual(getMultiTileSize(restored.tiles[120][120]), { w: 1, h: 2 });
      assert.equal(restored.tiles[120][125].buildingRot, 2);
    },
  });

  reg.add({
    id: 'T3-004',
    tier: 3,
    feature: 'FEAT-05+FEAT-20',
    req: 'R4',
    baseline: false,
    title: 'Rotated 1x2 building Undo clears both footprint cells and Redo restores buildingRot=1',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 1);
      assert.equal(world.tiles[121][120].structure, 'freight_depot');
      assert.equal(world.undo().restored, true);
      assert.equal(world.tiles[120][120].structure, 'none');
      assert.equal(world.tiles[121][120].structure, 'none');
      assert.equal(world.redo().restored, true);
      assert.equal(world.tiles[120][120].structure, 'freight_depot');
      assert.equal(world.tiles[120][120].buildingRot, 1);
      assert.equal(world.tiles[121][120].structure, 'freight_depot');
    },
  });

  reg.add({
    id: 'T3-005',
    tier: 3,
    feature: 'FEAT-10+FEAT-09',
    req: 'R6',
    baseline: false,
    title: 'Curved rail_track links freight_depot to coastal cargo_seaport (R6+R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 126, 125, 134, 135, 'deep');
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 114, y: 118 },
        control: { x: 124, y: 118 },
        end: { x: 124, y: 126 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      placeTool(world, 'civ_freight_depot', [{ x: 114, y: 117 }], 0);
      placeTool(world, 'civ_cargo_seaport', [{ x: 124, y: 127 }], 0);
      stepTicks(world, 4);
      assert.ok(world.transitLines.some((l) => l.mode === 'freight_rail'));
    },
  });

  reg.add({
    id: 'T3-006',
    tier: 3,
    feature: 'FEAT-10+FEAT-04',
    req: 'R6',
    baseline: false,
    title: 'Curved rail_track feeds steel_truss rail_bridge across water continuously (R6+R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 122, 124, 125, 132, 'deep');
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 114, y: 120 },
        control: { x: 121, y: 120 },
        end: { x: 121, y: 127 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      buildRailLine(world, { x: 121, y: 127 }, { x: 127, y: 127 }, { bridgeKind: 'steel_truss', straightLock: true });
      const route = findRailRoute(world.tiles, { x: 114, y: 120 }, { x: 127, y: 127 }, {
        passable: (x, y) => {
          const s = world.tiles[y]?.[x]?.structure;
          return s === 'rail_track' || s === 'rail_bridge';
        },
      });
      assert.ok(route && route.path.length >= 14, 'Curve -> rail_bridge route must be continuous');
    },
  });

  reg.add({
    id: 'T3-007',
    tier: 3,
    feature: 'FEAT-10+FEAT-01',
    req: 'R6',
    baseline: false,
    title: 'Curved civ_road commit on populated showcase city completes < 100 ms (R6+R2)',
    fn: () => {
      const showcase = createShowcaseMetropolis();
      showcase.infiniteMana = true;
      for (let y = 40; y <= 52; y++) {
        for (let x = 40; x <= 52; x++) {
          const t = showcase.tiles[y][x];
          t.elevation = 1;
          t.terrain = 'grass';
          t.structure = 'none';
          t.ownerCivId = showcase.chosenCivId;
        }
      }
      const plan = (showcase as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 42, y: 42 },
        control: { x: 50, y: 42 },
        end: { x: 50, y: 50 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      const t0 = performance.now();
      const out = showcase.applyCorridorPlan(plan, { tool: 'civ_road' });
      const elapsedMs = performance.now() - t0;
      assert.ok(out.appliedCount >= 8);
      assert.ok(elapsedMs < 100, `Curved road commit latency took ${elapsedMs.toFixed(1)} ms (>100ms)`);
    },
  });

  reg.add({
    id: 'T3-008',
    tier: 3,
    feature: 'FEAT-10+FEAT-19',
    req: 'R6',
    baseline: false,
    title: 'Curved road and curved rail curveGeom & diagEdges survive Save -> Reload (R6+Save)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const roadPlan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(roadPlan.mode, 'curve', 'R6 curve mode not implemented yet');
      assert.equal(world.applyCorridorPlan(roadPlan, { tool: 'civ_road' }).appliedCount > 0, true);

      const railPlan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 112, y: 130 },
        control: { x: 120, y: 130 },
        end: { x: 120, y: 138 },
      });
      assert.equal(railPlan.mode, 'curve', 'R6 curved rail mode not implemented yet');
      assert.equal(world.applyCorridorPlan(railPlan, { tool: 'civ_rail' }).appliedCount > 0, true);

      const roadMid = roadPlan.coords[Math.floor(roadPlan.coords.length / 2)];
      const railMid = railPlan.coords[Math.floor(railPlan.coords.length / 2)];
      const roadDiagCoords = roadPlan.coords.filter((c: { x: number; y: number }) => (world.tiles[c.y][c.x].diagEdges ?? 0) > 0);
      const railDiagCoords = railPlan.coords.filter((c: { x: number; y: number }) => (world.tiles[c.y][c.x].diagEdges ?? 0) > 0);
      assert.ok(roadDiagCoords.length > 0, 'Curved road must emit diagonal diagEdges on curved steps');
      assert.ok(railDiagCoords.length > 0, 'Curved rail must emit diagonal diagEdges on curved steps');

      const roadMidCurveBefore = structuredClone((world.tiles[roadMid.y][roadMid.x] as any).curveGeom);
      const railMidCurveBefore = structuredClone((world.tiles[railMid.y][railMid.x] as any).curveGeom);
      const roadDiagBefore = roadDiagCoords.map((c: { x: number; y: number }) => ({ ...c, diag: world.tiles[c.y][c.x].diagEdges }));
      const railDiagBefore = railDiagCoords.map((c: { x: number; y: number }) => ({ ...c, diag: world.tiles[c.y][c.x].diagEdges }));

      const restored = WorldState.deserialize(world.serialize());
      assert.equal(restored.tiles[roadMid.y][roadMid.x].structure, 'road');
      assert.ok((restored.tiles[roadMid.y][roadMid.x] as any).curveGeom);
      assert.deepEqual((restored.tiles[roadMid.y][roadMid.x] as any).curveGeom, roadMidCurveBefore);
      for (const entry of roadDiagBefore) {
        assert.equal(restored.tiles[entry.y][entry.x].diagEdges, entry.diag, `Road diagEdges lost across Save/Reload at (${entry.x},${entry.y})`);
      }

      assert.equal(restored.tiles[railMid.y][railMid.x].structure, 'rail_track');
      assert.ok((restored.tiles[railMid.y][railMid.x] as any).curveGeom, 'Curved rail curveGeom lost across Save/Reload');
      assert.deepEqual((restored.tiles[railMid.y][railMid.x] as any).curveGeom, railMidCurveBefore);
      for (const entry of railDiagBefore) {
        assert.equal(restored.tiles[entry.y][entry.x].diagEdges, entry.diag, `Rail diagEdges lost across Save/Reload at (${entry.x},${entry.y})`);
      }
    },
  });

  reg.add({
    id: 'T3-009',
    tier: 3,
    feature: 'FEAT-10+FEAT-20',
    req: 'R6',
    baseline: false,
    title: 'Curved road and rail Undo + Redo cleanly remove and restore curveGeom (R6+Undo)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const roadPlan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(roadPlan.mode, 'curve', 'R6 curve mode not implemented yet');
      assert.equal(world.applyCorridorPlan(roadPlan, { tool: 'civ_road' }).appliedCount > 0, true);

      const railPlan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 112, y: 130 },
        control: { x: 120, y: 130 },
        end: { x: 120, y: 138 },
      });
      assert.equal(railPlan.mode, 'curve', 'R6 curved rail mode not implemented yet');
      assert.equal(world.applyCorridorPlan(railPlan, { tool: 'civ_rail' }).appliedCount > 0, true);

      const roadMid = roadPlan.coords[Math.floor(roadPlan.coords.length / 2)];
      const railMid = railPlan.coords[Math.floor(railPlan.coords.length / 2)];
      const roadDiagCoords = roadPlan.coords.filter((c: { x: number; y: number }) => (world.tiles[c.y][c.x].diagEdges ?? 0) > 0);
      const railDiagCoords = railPlan.coords.filter((c: { x: number; y: number }) => (world.tiles[c.y][c.x].diagEdges ?? 0) > 0);
      assert.ok(roadDiagCoords.length > 0 && railDiagCoords.length > 0);

      const roadCurveBefore = structuredClone((world.tiles[roadMid.y][roadMid.x] as any).curveGeom);
      const railCurveBefore = structuredClone((world.tiles[railMid.y][railMid.x] as any).curveGeom);
      const roadDiagBefore = roadDiagCoords.map((c: { x: number; y: number }) => ({ ...c, diag: world.tiles[c.y][c.x].diagEdges }));
      const railDiagBefore = railDiagCoords.map((c: { x: number; y: number }) => ({ ...c, diag: world.tiles[c.y][c.x].diagEdges }));

      assert.equal(world.undo().restored, true);
      assert.equal(world.tiles[railMid.y][railMid.x].structure, 'none');
      assert.equal((world.tiles[railMid.y][railMid.x] as any).curveGeom, undefined);
      for (const entry of railDiagBefore) {
        assert.equal(world.tiles[entry.y][entry.x].diagEdges ?? 0, 0);
      }
      assert.equal(world.tiles[roadMid.y][roadMid.x].structure, 'road');

      assert.equal(world.undo().restored, true);
      assert.equal(world.tiles[roadMid.y][roadMid.x].structure, 'none');
      assert.equal((world.tiles[roadMid.y][roadMid.x] as any).curveGeom, undefined);
      for (const entry of roadDiagBefore) {
        assert.equal(world.tiles[entry.y][entry.x].diagEdges ?? 0, 0);
      }

      assert.equal(world.redo().restored, true);
      assert.equal(world.tiles[roadMid.y][roadMid.x].structure, 'road');
      assert.deepEqual((world.tiles[roadMid.y][roadMid.x] as any).curveGeom, roadCurveBefore);
      for (const entry of roadDiagBefore) {
        assert.equal(world.tiles[entry.y][entry.x].diagEdges, entry.diag);
      }

      assert.equal(world.redo().restored, true);
      assert.equal(world.tiles[railMid.y][railMid.x].structure, 'rail_track');
      assert.deepEqual((world.tiles[railMid.y][railMid.x] as any).curveGeom, railCurveBefore);
      for (const entry of railDiagBefore) {
        assert.equal(world.tiles[entry.y][entry.x].diagEdges, entry.diag);
      }
    },
  });

  reg.add({
    id: 'T3-010',
    tier: 3,
    feature: 'FEAT-11+FEAT-14',
    req: 'R6',
    baseline: false,
    title: 'Zoning along curved civ_road develops buildings with active roadConnected (R6+Zones)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      world.getChosenCiv().autoBuild = false;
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
      assert.equal(placeTool(world, 'civ_power', [{ x: 109, y: 123 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_water_tower', [{ x: 112, y: 123 }]).appliedCount, 1);
      const zoneCoords = rectCoords(117, 118, 3, 2);
      assert.equal(placeTool(world, 'zone_res', zoneCoords).appliedCount, zoneCoords.length);
      stepTicks(world, 25);
      const developed = zoneCoords.filter((c) => world.tiles[c.y][c.x].structure !== 'none');
      assert.ok(developed.length > 0, 'Zones along curved road must develop');
      assert.equal(
        developed.every((c) => world.tiles[c.y][c.x].roadConnected === true),
        true,
        'Developed buildings along curved road must have roadConnected=true'
      );
    },
  });

  reg.add({
    id: 'T3-011',
    tier: 3,
    feature: 'FEAT-13+FEAT-03',
    req: 'R7',
    baseline: false,
    title: 'Non-res commercial/farm tiles with waste coverage and 0 schools/hospitals report zero school/hospital penalties',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      clearPresetStructures(world, true);
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      chosen.residents = 100;
      world.recalculatePopAndCap();
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      assert.equal(placeTool(world, 'civ_landfill', [{ x: 116, y: 122 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_market', [{ x: 120, y: 121 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_farm', [{ x: 122, y: 121 }]).appliedCount, 1);
      stepTicks(world, 6);
      assert.equal(world.tiles[121][120].sanitationCoverage, true);
      assert.ok((chosen.wasteGeneratedPerTick ?? 0) > 0, 'Waste generation must be active (>0)');
      assert.ok((chosen.wasteDemandPerTick ?? 0) > 0, 'Waste collection demand must be active (>0)');
      assert.equal(isResidentialServiceTarget(world.tiles[121][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[121][122]), false);
      const comInputs = readDesirabilityInputs(world, world.tiles[121][120], 'commercial');
      assert.equal(comInputs.education, 0);
      assert.equal(comInputs.health, 0);
      const comDes = scoreDesirability('commercial', comInputs);
      assert.equal(comDes.factors.some((f) => f.key === 'schools' || f.key === 'health'), false);
      const indInputs = readDesirabilityInputs(world, world.tiles[121][122], 'industrial');
      assert.equal(indInputs.education, 0);
      assert.equal(indInputs.health, 0);
      const indDes = scoreDesirability('industrial', indInputs);
      assert.equal(indDes.factors.some((f) => f.key === 'schools' || f.key === 'health'), false);

      const eduGapBefore = findServiceGap(world, chosen.id, 'education');
      const healthGapBefore = findServiceGap(world, chosen.id, 'health');
      const attractComOnly = computeCityAttractiveness(world, chosen, undefined, undefined, undefined, {
        serviceGaps: true,
      });
      assert.equal(
        attractComOnly.recommendations.some(
          (r) => r.id === 'service-education' || r.id === 'service-health' || r.id === 'health'
        ),
        false,
        'Commercial/farm tiles alone must not trigger service-education, service-health, or health recommendations'
      );
      assert.ok(
        !eduGapBefore || (eduGapBefore.focus.x !== 120 && eduGapBefore.focus.x !== 122),
        'Education gap focus must not target commercial market or farm'
      );
      assert.ok(
        !healthGapBefore || (healthGapBefore.focus.x !== 120 && healthGapBefore.focus.x !== 122),
        'Health gap focus must not target commercial market or farm'
      );
      const oracles = generateOracleReports(world);
      assert.equal(
        oracles.some((o) =>
          [o.summary, ...o.details].some((line) => /Residents Need a (School|Hospital)|Plagued Tile/i.test(line))
        ),
        false
      );

      // Positive-control residential contrast: adding civ_house triggers service gaps & school/health recommendations
      for (let i = 0; i < 4; i++) {
        assert.equal(placeTool(world, 'civ_house', [{ x: 124 + i, y: 121 }]).appliedCount, 1);
        assert.equal(isResidentialServiceTarget(world.tiles[121][124 + i]), true);
      }
      stepTicks(world, 6);
      const eduGapAfter = findServiceGap(world, chosen.id, 'education');
      const healthGapAfter = findServiceGap(world, chosen.id, 'health');
      assert.ok(
        eduGapAfter && eduGapAfter.underserved > (eduGapBefore?.underserved ?? 0),
        `Expected residential houses to raise education underserved count (before=${eduGapBefore?.underserved ?? 0}, after=${eduGapAfter?.underserved ?? 0})`
      );
      assert.ok(
        healthGapAfter && healthGapAfter.underserved > (healthGapBefore?.underserved ?? 0),
        `Expected residential houses to raise health underserved count (before=${healthGapBefore?.underserved ?? 0}, after=${healthGapAfter?.underserved ?? 0})`
      );
      assert.ok(
        eduGapAfter.focus.x >= 124 && eduGapAfter.focus.x <= 127 && eduGapAfter.focus.y === 121,
        `Expected education gap focus on added residential block, got (${eduGapAfter.focus.x},${eduGapAfter.focus.y})`
      );
      const attractWithRes = computeCityAttractiveness(world, chosen, undefined, undefined, undefined, {
        serviceGaps: true,
      });
      assert.equal(
        attractWithRes.recommendations.some((r) => r.id === 'service-education'),
        true,
        'Residential houses with 0 schools must emit service-education recommendation'
      );
      assert.equal(
        attractWithRes.recommendations.some((r) => r.id === 'service-health' || r.id === 'health'),
        true,
        'Residential houses with 0 hospitals must emit service-health or health recommendation'
      );
    },
  });

  reg.add({
    id: 'T3-012',
    tier: 3,
    feature: 'FEAT-13+FEAT-14',
    req: 'R7',
    baseline: false,
    title: 'Mixed R/C/I zones with 0 schools/hospitals tint ONLY zone_res in education/health overlay',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'zone_res', [{ x: 120, y: 120 }]);
      placeTool(world, 'zone_com', [{ x: 121, y: 120 }]);
      placeTool(world, 'zone_ind', [{ x: 122, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 120, y: 121 }]);
      placeTool(world, 'civ_market', [{ x: 121, y: 121 }]);
      placeTool(world, 'civ_factory', [{ x: 122, y: 121 }]);
      stepTicks(world, 3);
      assert.equal(serviceOverlayTint(world, world.tiles[120][121], 'education'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[120][122], 'health'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[121][121], 'education'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[121][122], 'health'), null);
      assert.notEqual(serviceOverlayTint(world, world.tiles[120][120], 'education'), null, 'zone_res must receive education overlay tint');
      assert.notEqual(serviceOverlayTint(world, world.tiles[120][120], 'health'), null, 'zone_res must receive health overlay tint');
      assert.notEqual(serviceOverlayTint(world, world.tiles[121][120], 'education'), null, 'residential house must receive education overlay tint');
      assert.notEqual(serviceOverlayTint(world, world.tiles[121][120], 'health'), null, 'residential house must receive health overlay tint');

      // Literal 0 schools/hospitals civ-wide: occupied civ_house gets 'gap' (#ef4444), empty zone_res & non-res stay null
      clearPresetStructures(world, true);
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      chosen.residents = 100;
      world.recalculatePopAndCap();
      assert.equal(placeTool(world, 'zone_res', [{ x: 120, y: 120 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_house', [{ x: 120, y: 121 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_market', [{ x: 121, y: 121 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_factory', [{ x: 122, y: 121 }]).appliedCount, 1);
      stepTicks(world, 3);
      assert.equal(serviceOverlayTint(world, world.tiles[121][121], 'education'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[121][122], 'health'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[120][120], 'education'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[121][120], 'education')?.level, 'gap');
      assert.equal(serviceOverlayTint(world, world.tiles[121][120], 'health')?.level, 'gap');
    },
  });

  reg.add({
    id: 'T3-013',
    tier: 3,
    feature: 'FEAT-12+FEAT-05',
    req: 'R7',
    baseline: false,
    title: 'Rotated market/farm vs rotated house keep residential-only service target invariant across rot=0..3',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      for (let r = 0; r < 4; r++) {
        const rot = r as 0 | 1 | 2 | 3;
        placeTool(world, 'civ_market', [{ x: 112 + r * 2, y: 120 }], rot);
        placeTool(world, 'civ_house', [{ x: 112 + r * 2, y: 122 }], rot);
        assert.equal(isResidentialServiceTarget(world.tiles[120][112 + r * 2]), false);
        assert.equal(isResidentialServiceTarget(world.tiles[122][112 + r * 2]), true);
      }
    },
  });

  reg.add({
    id: 'T3-014',
    tier: 3,
    feature: 'FEAT-02+FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Combined 50k city power + waste stability with incinerator WTE + modest facilities (R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3, ox: 40, oy: 40, w: 170, h: 170 });
      clearPresetStructures(world, true);
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      chosen.food = 100_000;
      for (let y = 50; y <= 140; y += 4) {
        buildRoadLine(world, { x: 50, y }, { x: 150, y }, { straightLock: true });
      }
      const aptCoords: Array<{ x: number; y: number }> = [];
      for (let y = 51; y <= 139 && aptCoords.length < 950; y++) {
        if ((y - 50) % 4 === 0) continue;
        for (let x = 50; x <= 150 && aptCoords.length < 950; x++) {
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
        }
      }
      const placed = aptCoords.length;
      carveWaterStrip(world, 156, 80, 157, 81, 'shallow');
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 158, y: 55 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_gas_plant', [{ x: 158, y: 60 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_incinerator', [{ x: 66, y: 64 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_incinerator', [{ x: 134, y: 64 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_landfill', [{ x: 100, y: 67 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_sanitation', [{ x: 54, y: 64 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_sanitation', [{ x: 145, y: 64 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_water_treatment', [{ x: 158, y: 80 }], 0).appliedCount, 1);
      for (const sx of [55, 78, 122, 145]) {
        assert.equal(placeTool(world, 'civ_sewage_plant', [{ x: sx, y: 67 }], 0).appliedCount, 1);
      }
      for (const sx of [55, 145]) {
        assert.equal(placeTool(world, 'civ_sewage_plant', [{ x: sx, y: 47 }], 0).appliedCount, 1);
      }
      for (const hx of [60, 85, 110, 130]) {
        assert.equal(placeTool(world, 'civ_hospital', [{ x: hx, y: 64 }]).appliedCount, 1);
      }
      for (const px of [62, 87, 112, 132]) {
        assert.equal(placeTool(world, 'civ_park', [{ x: px, y: 64 }]).appliedCount, 1);
      }
      chosen.residents = 49_000;
      world.recalculatePopAndCap();
      stepTicks(world, 35);

      const coveredApts = aptCoords.filter((c) => world.tiles[c.y][c.x].sanitationCoverage === true).length;
      const avgAptWaste = aptCoords.reduce((acc, c) => acc + (world.tiles[c.y][c.x].wasteLoad ?? 0), 0) / placed;
      const wasteGen = chosen.wasteGeneratedPerTick ?? 0;
      const wasteDem = chosen.wasteDemandPerTick ?? 0;
      const wasteCap = chosen.utilityLedger?.waste.disposalCapPerTick ?? 0;
      const incinMw = chosen.utilityLedger?.power.sources.find((s) => s.structure === 'incinerator')?.output ?? 0;

      assert.ok(coveredApts >= Math.floor(placed * 0.8), `Sanitation coverage too low: ${coveredApts}/${placed}`);
      assert.ok(wasteGen > 0, `wasteGeneratedPerTick must be > 0 (got ${wasteGen})`);
      assert.ok(wasteDem > 0, `wasteDemandPerTick must be > 0 (got ${wasteDem})`);
      assert.ok(wasteCap >= wasteDem, `Waste disposal cap (${wasteCap}) below collection demand (${wasteDem})`);
      assert.ok(avgAptWaste <= 10, `Average apartment wasteLoad too high: ${avgAptWaste.toFixed(2)}`);
      assert.ok(incinMw > 0, `Incinerator WTE output must be > 0 (got ${incinMw})`);
      assert.ok((chosen.utilityPeakReport?.effectivePowerCap ?? 0) >= (chosen.utilityLedger?.power.demandMw ?? 0), 'Power capacity shortfall at 49k');
      assert.ok((chosen.wasteDisposalRatio ?? 0) >= 0.9, `Waste disposal ratio too low: ${chosen.wasteDisposalRatio}`);
      assert.equal(countPlaguedTiles(world), 0);
    },
  });

  reg.add({
    id: 'T3-015',
    tier: 3,
    feature: 'FEAT-02+FEAT-18',
    req: 'R3',
    baseline: false,
    title: 'Night cycle + Winter season drop solar MW to battery floor while boosting wind and gas fallback',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      world.getChosenCiv().autoBuild = false;
      world.autoCycleDay = false;
      assert.equal(placeTool(world, 'civ_solar_farm', [{ x: 118, y: 120 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_wind_turbine', [{ x: 122, y: 120 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_gas_plant', [{ x: 125, y: 120 }], 0).appliedCount, 1);

      world.setCalendarDate(world.year, 2);
      world.dayTime = 0.4;
      stepTicks(world, 3);
      assert.equal(world.season, 'Spring');
      const springSources = world.getChosenCiv().utilityLedger?.power.sources ?? [];
      const springSolar = springSources.find((s) => s.structure === 'solar_farm')?.output ?? 0;
      const springWind = springSources.find((s) => s.structure === 'wind_turbine')?.output ?? 0;
      assert.ok(Math.abs(springSolar - 900) < 1, `Spring daytime solar expected ~900 MW, got ${springSolar}`);
      assert.ok(springWind > 0, 'Spring wind must be > 0');

      world.setCalendarDate(world.year, 11);
      world.dayTime = 0.02; // deep night
      stepTicks(world, 3);
      assert.equal(world.season, 'Winter', 'Calendar must remain in Winter after ticks');
      const sources = world.getChosenCiv().utilityLedger?.power.sources ?? [];
      const solar = sources.find((s) => s.structure === 'solar_farm')?.output ?? 0;
      const wind = sources.find((s) => s.structure === 'wind_turbine')?.output ?? 0;
      const gas = sources.find((s) => s.structure === 'gas_plant')?.output ?? 0;
      assert.ok(solar > 0 && solar < springSolar * 0.3, `Winter night solar expected battery floor <30% of ${springSolar}, got ${solar}`);
      assert.ok(Math.abs(solar - 204.75) < 1, `Winter night solar expected 204.75 MW (35% * 0.65 * 900), got ${solar}`);
      assert.ok(wind > springWind * 1.1, `Winter wind (${wind}) must exceed Spring baseline (${springWind}) with 1.2x boost`);
      assert.ok(gas >= 1000, `Gas plant fallback expected >= 1000 MW, got ${gas}`);
    },
  });

  reg.add({
    id: 'T3-016',
    tier: 3,
    feature: 'FEAT-04+FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Twin parallel rail_bridge spans into twin mountain rail tunnels suppress cross-switches (R5+R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 118, 115, 121, 128, 'shallow');
      raiseMountainStrip(world, 124, 115, 126, 128, 3);
      buildRailLine(world, { x: 115, y: 120 }, { x: 129, y: 120 }, { bridgeKind: 'stone_arch', straightLock: true, approveTunnel: true });
      buildRailLine(world, { x: 115, y: 121 }, { x: 129, y: 121 }, { bridgeKind: 'stone_arch', straightLock: true, approveTunnel: true });
      assert.equal(world.tiles[120][119].structure, 'rail_bridge');
      assert.equal(world.tiles[121][119].structure, 'rail_bridge');
      assert.equal(world.tiles[120][125].tunnelTube?.kind, 'rail');
      assert.equal(world.tiles[121][125].tunnelTube?.kind, 'rail');
      const topo = computeRoadTileTopology(world.tiles, 122, 120);
      assert.equal(topo.railMask & 4, 0, 'R5 violation: twin rail tracks between bridge and tunnel must not cross-stitch');
    },
  });

  reg.add({
    id: 'T3-017',
    tier: 3,
    feature: 'FEAT-04+FEAT-16',
    req: 'R3',
    baseline: false,
    title: 'rail_bridge over ground road + drawbridge over canal preserve road & ship navigation (R3+Transit)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 120, y: 115 }, { x: 120, y: 125 }, { straightLock: true });
      placeTool(world, 'civ_canal', [{ x: 125, y: 119 }, { x: 125, y: 120 }, { x: 125, y: 121 }]);
      buildRoadLine(world, { x: 123, y: 120 }, { x: 127, y: 120 }, { bridgeKind: 'drawbridge', straightLock: true });
      buildRailLine(world, { x: 116, y: 120 }, { x: 122, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
      assert.equal(isNavigableWater(world.tiles[120][125]), true, 'Canal under drawbridge must remain navigable');
      const cross = world.tiles[120][120];
      assert.ok(cross.hasOverpass || cross.structure === 'rail_bridge', 'R3 violation: rail_bridge overpass expected over road at (120,120)');
    },
  });

  reg.add({
    id: 'T3-018',
    tier: 3,
    feature: 'FEAT-01+FEAT-14',
    req: 'R2',
    baseline: false,
    title: 'Auto-grid zone block road generation on showcase city completes < 100 ms (R2+Zones)',
    fn: () => {
      const showcase = createShowcaseMetropolis();
      showcase.infiniteMana = true;
      showcase.autoZoneGridRoads = true;
      for (let y = 38; y <= 46; y++) {
        for (let x = 38; x <= 46; x++) {
          const t = showcase.tiles[y][x];
          t.elevation = 1;
          t.terrain = 'grass';
          t.structure = 'none';
          t.zone = 'none';
          t.ownerCivId = showcase.chosenCivId;
        }
      }
      const t0 = performance.now();
      placeTool(showcase, 'zone_res', rectCoords(40, 40, 5, 5));
      const elapsedMs = performance.now() - t0;
      assert.ok(elapsedMs < 100, `R2 latency violation: auto-grid zone commit took ${elapsedMs.toFixed(1)} ms (>100ms)`);
    },
  });

  reg.add({
    id: 'T3-019',
    tier: 3,
    feature: 'FEAT-01+FEAT-20',
    req: 'R2',
    baseline: false,
    title: 'Fast road commit + immediate undo on populated showcase city both complete < 100 ms (R2+Undo)',
    fn: () => {
      const showcase = createShowcaseMetropolis();
      showcase.infiniteMana = true;
      for (let x = 40; x <= 51; x++) {
        const t = showcase.tiles[50][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = showcase.chosenCivId;
      }
      const tCommit0 = performance.now();
      const { outcome } = buildRoadLine(showcase, { x: 40, y: 50 }, { x: 51, y: 50 }, { straightLock: true });
      const commitMs = performance.now() - tCommit0;
      assert.equal(outcome.appliedCount, 12);

      const tUndo0 = performance.now();
      const undone = showcase.undo();
      const undoMs = performance.now() - tUndo0;
      assert.equal(undone.restored, true);
      assert.ok(commitMs < 100 && undoMs < 100, `R2 commit/undo latency exceeded 100ms (commit=${commitMs.toFixed(1)}ms, undo=${undoMs.toFixed(1)}ms)`);
    },
  });

  reg.add({
    id: 'T3-020',
    tier: 3,
    feature: 'FEAT-09+FEAT-18',
    req: 'R5',
    baseline: false,
    title: 'Connected freight rail + cargo_seaport exports increase net gold rate in City Hall economy',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 130, 115, 142, 132, 'deep');
      buildRoadLine(world, { x: 112, y: 119 }, { x: 129, y: 119 }, { straightLock: true });
      buildRailLine(world, { x: 114, y: 121 }, { x: 127, y: 121 }, { straightLock: true });
      assert.equal(placeTool(world, 'civ_power', [{ x: 110, y: 120 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_water_tower', [{ x: 110, y: 122 }]).appliedCount, 1);
      for (let i = 0; i < 6; i++) {
        assert.equal(placeTool(world, 'civ_factory', [{ x: 114 + i * 2, y: 118 }]).appliedCount, 1);
      }
      assert.equal(placeTool(world, 'civ_freight_depot', [{ x: 114, y: 120 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_cargo_seaport', [{ x: 128, y: 120 }], 0).appliedCount, 1);
      stepTicks(world, 6);
      const chosen = world.getChosenCiv();
      const sys = evaluateCitySystems(world).get(world.chosenCivId);
      assert.ok(sys && sys.seaportExport);
      assert.equal(sys.seaportExport.activeSeaports, 1);
      assert.ok(sys.seaportExport.exportedGoods > 0);
      assert.ok(sys.seaportExport.goldPerTick > 0);

      // Verify genuine freight_rail routing & cargo dispatch between (114,120) depot and (128,120) seaport
      const freightLine = world.transitLines.find(
        (l) =>
          l.mode === 'freight_rail' &&
          l.serviceKind === 'freight' &&
          ((l.from.x === 114 && l.from.y === 120 && l.to.x === 128 && l.to.y === 120) ||
            (l.to.x === 114 && l.to.y === 120 && l.from.x === 128 && l.from.y === 120))
      );
      assert.ok(freightLine, 'R5 freight_rail line connecting (114,120) depot and (128,120) seaport missing');
      assert.ok(
        freightLine.path &&
          freightLine.path.length >= 14 &&
          freightLine.path.some((p) => world.tiles[p.y][p.x].structure === 'rail_track'),
        'freight_rail line must route across placed rail_track corridor'
      );
      assert.ok(
        world.units.some(
          (u) => u.civId === world.chosenCivId && u.role === 'freight_train' && u.lineId === freightLine.id
        ),
        'freight_train unit must be dispatched on freight_rail line'
      );
      assert.ok(
        world.odFlowIndex
          .get('114,120')
          ?.some((f) => f.category === 'freight' && f.primaryMode === 'freight_rail' && f.trips > 0),
        'odFlowIndex must record freight_rail cargo flow from depot (114,120)'
      );
      assert.ok(
        chosen.supplyChainReport &&
          chosen.supplyChainReport.warehouseAndDepotCount >= 1 &&
          chosen.supplyChainReport.logisticsHubBonusPct >= 12 &&
          chosen.supplyChainReport.spatialSupplyMult > 1,
        'Spatial supply chain must reflect active freight depot + cargo seaport hub bonus'
      );

      // Verify seaport export genuinely increases City Hall economy goldPerTick
      const econActive = computeEconomyBreakdown(world, chosen, sys);
      world.tiles[120][128].blockaded = true;
      const sysBlocked = evaluateCitySystems(world).get(world.chosenCivId)!;
      assert.equal(sysBlocked.seaportExport?.goldPerTick ?? 0, 0);
      const econBlocked = computeEconomyBreakdown(world, chosen, sysBlocked);
      assert.ok(
        econActive.goldPerTick > econBlocked.goldPerTick,
        `Active seaport exports must increase City Hall goldPerTick (${econActive.goldPerTick} vs blocked ${econBlocked.goldPerTick})`
      );
    },
  });

  reg.add({
    id: 'T3-021',
    tier: 3,
    feature: 'FEAT-15+FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Watered farm and market with 0 schools/hospitals report watered=true and zero civic deficit',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_water_tower', [{ x: 119, y: 120 }]);
      placeTool(world, 'civ_farm', [{ x: 121, y: 120 }]);
      placeTool(world, 'civ_market', [{ x: 122, y: 120 }]);
      stepTicks(world, 3);
      assert.equal(world.tiles[120][121].watered, true);
      assert.equal(world.tiles[120][122].watered, true);
      assert.equal(isResidentialServiceTarget(world.tiles[120][121]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][122]), false);
    },
  });

  reg.add({
    id: 'T3-022',
    tier: 3,
    feature: 'FEAT-17+FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'Selecting rotatable coastal cargo_seaport tool -> rotating -> placing commits chosen buildingRot',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 126, 118, 134, 126, 'deep');
      world.resetActiveDecreeRotation();
      world.rotateActiveDecree();
      world.rotateActiveDecree();
      const out = placeTool(world, 'civ_cargo_seaport', [{ x: 124, y: 120 }]);
      assert.equal(out.appliedCount, 1);
      assert.equal(world.tiles[120][124].buildingRot, 2);
    },
  });

  reg.add({
    id: 'T3-023',
    tier: 3,
    feature: 'FEAT-19+FEAT-02+FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Save & reload preserves landfillFill, wasteLoad, and power plant outputs accurately',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      clearPresetStructures(world, true);
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      chosen.residents = 100;
      world.recalculatePopAndCap();
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 115, y: 120 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_landfill', [{ x: 120, y: 120 }], 0).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_house', [{ x: 125, y: 120 }]).appliedCount, 1);
      assert.equal(placeTool(world, 'civ_house', [{ x: 152, y: 120 }]).appliedCount, 1);
      stepTicks(world, 10);
      const fillBefore = world.tiles[120][120].landfillFill ?? 0;
      const wasteBefore = world.tiles[120][152].wasteLoad ?? 0;
      const nuclearMwBefore =
        chosen.utilityLedger?.power.sources.find((s) => s.structure === 'nuclear_plant')?.output ?? 0;
      assert.ok(fillBefore > 0, `Expected landfillFill > 0 before save, got ${fillBefore}`);
      assert.ok(wasteBefore > 0, `Expected uncovered house wasteLoad > 0 before save, got ${wasteBefore}`);
      assert.equal(nuclearMwBefore, 3200, `Expected nuclear_plant output 3200 MW before save, got ${nuclearMwBefore}`);
      const restored = WorldState.deserialize(world.serialize());
      evaluateCitySystems(restored);
      const fillAfter = restored.tiles[120][120].landfillFill ?? 0;
      const nuclearMwAfter =
        restored.getChosenCiv().utilityLedger?.power.sources.find((s) => s.structure === 'nuclear_plant')?.output ?? 0;
      assert.ok(fillAfter > 0, `Expected landfillFill > 0 after reload, got ${fillAfter}`);
      assert.ok(
        Math.abs(fillAfter - fillBefore) < 1e-6,
        `Expected landfillFill preserved after reload (before=${fillBefore}, after=${fillAfter})`
      );
      assert.equal(restored.tiles[120][152].wasteLoad ?? 0, wasteBefore);
      assert.equal(restored.tiles[120][115].structure, 'nuclear_plant');
      assert.equal(nuclearMwAfter, 3200);
    },
  });

  reg.add({
    id: 'T3-024',
    tier: 3,
    feature: 'FEAT-20+FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Parallel rail corridor -> demolish segment -> undo restore keeps parallel topology clean (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 115, y: 120 }, { x: 125, y: 120 }, { straightLock: true });
      buildRailLine(world, { x: 115, y: 121 }, { x: 125, y: 121 }, { straightLock: true });
      placeTool(world, 'smite_clear', [{ x: 120, y: 120 }]);
      assert.equal(world.tiles[120][120].structure, 'none');
      assert.equal(world.undo().restored, true);
      assert.equal(world.tiles[120][120].structure, 'rail_track');
      const topo = computeRoadTileTopology(world.tiles, 120, 120);
      assert.equal(topo.railMask & 4, 0, 'R5 violation: restored parallel rail must not stitch laterally to (120,121)');
    },
  });
}
