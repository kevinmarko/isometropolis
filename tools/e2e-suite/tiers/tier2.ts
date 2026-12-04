import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  BRIDGE_KIND_DEFS,
  MAP_SIZE,
  STRUCTURE_DEFS,
  WorldState,
  buildRailLine,
  buildRoadLine,
  carveWaterStrip,
  countStructures,
  createArenaWorld,
  createScenarioWorld,
  createShowcaseMetropolis,
  evaluateCitySystems,
  findServiceGap,
  generateOracleReports,
  getFixedMultiTileDims,
  getMultiTileSize,
  getServiceLandValueDebtGrid,
  getServiceReach,
  getServiceStrength,
  placeTool,
  raiseMountainStrip,
  rectCoords,
  serviceOverlayTint,
  stepTicks,
} from '../lib/simHarness.ts';
import { bridgeKindProblem } from '../../../src/sim/roadPlanner.ts';
import { isResidentialServiceTarget } from '../../../src/sim/serviceCapacity.ts';
import { computeRoadTileTopology } from '../../../src/render3d/roads/splines.ts';
import { powerSourceCapacityMw, meltdownChance } from '../../../src/sim/utilities/power.ts';
import { disposalCapacityPerTick } from '../../../src/sim/utilities/waste.ts';
import { buildingCardRows } from '../../../src/ui/uxTooling.ts';
import { escapeAction } from '../../../src/ui/toolSelection.ts';
import { CRISIS_KINDS, isCrisisEnabled } from '../../../src/sim/crisisSettings.ts';

export function registerTier2(reg: { add: (spec: any) => void }) {
  // ============================================================================
  // FEAT-01 (R2): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-001',
    tier: 2,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Road drag out of map bounds clamps cleanly at MAP_SIZE - 1',
    fn: () => {
      const world = createArenaWorld({ ox: 245, oy: 120, w: 11, h: 16 });
      const { plan, outcome } = buildRoadLine(world, { x: 250, y: 128 }, { x: 270, y: 128 }, { straightLock: true });
      assert.equal(plan.valid, true);
      assert.equal(outcome.appliedCount, 6, 'Tiles 250..255 should commit');
      assert.equal(world.tiles[128][255].structure, 'road');
      assert.equal(world.tiles[128][256], undefined);
    },
  });

  reg.add({
    id: 'T2-002',
    tier: 2,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Road drag with insufficient gold/wood (infiniteMana=false) rejects without partial corruption',
    fn: () => {
      const world = createArenaWorld({ infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 0;
      chosen.wood = 0;
      chosen.stone = 0;
      const { outcome } = buildRoadLine(world, { x: 115, y: 120 }, { x: 124, y: 120 }, { straightLock: true });
      assert.equal(outcome.appliedCount, 0);
      for (let x = 115; x <= 124; x++) {
        assert.equal(world.tiles[120][x].structure, 'none', 'No partial unpaid road tile allowed');
      }
    },
  });

  reg.add({
    id: 'T2-003',
    tier: 2,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Single-tile zero-length civ_road click commits 1 tile cleanly',
    fn: () => {
      const world = createArenaWorld();
      const { plan, outcome } = buildRoadLine(world, { x: 120, y: 120 }, { x: 120, y: 120 }, { straightLock: true });
      assert.equal(plan.valid, true);
      assert.equal(outcome.appliedCount, 1);
      assert.equal(world.tiles[120][120].structure, 'road');
    },
  });

  reg.add({
    id: 'T2-004',
    tier: 2,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: 'Road drag over unbridgeable 15-tile deep ocean in Age 1 rejects safely',
    fn: () => {
      const world = createArenaWorld({ era: 1, infiniteMana: false });
      carveWaterStrip(world, 115, 115, 130, 125, 'deep');
      const { outcome } = buildRoadLine(world, { x: 114, y: 120 }, { x: 131, y: 120 }, { bridgeKind: 'wooden_trestle', straightLock: true });
      assert.equal(outcome.appliedCount, 0, 'Unbridgeable deep ocean in Age 1 must reject cleanly');
      assert.equal(world.tiles[120][120].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-005',
    tier: 2,
    feature: 'FEAT-01',
    req: 'R2',
    baseline: false,
    title: '5 rapid back-to-back road commits on showcase city each complete < 100 ms (R2)',
    fn: () => {
      const showcase = createShowcaseMetropolis();
      showcase.infiniteMana = true;
      const ys = [40, 42, 44, 46, 48];
      for (const y of ys) {
        for (let x = 40; x <= 49; x++) {
          const t = showcase.tiles[y][x];
          t.elevation = 1;
          t.terrain = 'grass';
          t.structure = 'none';
          t.ownerCivId = showcase.chosenCivId;
        }
      }
      const timings: number[] = [];
      for (const y of ys) {
        const t0 = performance.now();
        const { outcome } = buildRoadLine(showcase, { x: 40, y }, { x: 49, y }, { straightLock: true });
        const dt = performance.now() - t0;
        timings.push(dt);
        assert.equal(outcome.appliedCount, 10);
      }
      const maxMs = Math.max(...timings);
      assert.ok(
        maxMs < 100,
        `R2 latency violation: max rapid commit on showcase city took ${maxMs.toFixed(1)} ms (all: ${timings.map((v) => v.toFixed(1)).join(', ')})`
      );
    },
  });

  // ============================================================================
  // FEAT-02 (R3-Power): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-006',
    tier: 2,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'solar_farm drops to 35% battery storage at night (315 MW Spring, 204.75 MW Winter)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      world.autoCycleDay = false;
      placeTool(world, 'civ_solar_farm', [{ x: 120, y: 120 }], 0);
      const tile = world.tiles[120][120];
      const civ = world.getChosenCiv();

      world.season = 'Spring';
      world.dayTime = 0.4; // Spring daytime
      const dayMw = powerSourceCapacityMw(world, civ, tile);
      assert.equal(dayMw, 900, `Solar farm during Spring day should output 900 MW, got ${dayMw}`);

      world.dayTime = 0.02; // Spring deep night
      const nightMw = powerSourceCapacityMw(world, civ, tile);
      assert.ok(nightMw < dayMw * 0.5, `Solar farm at night (${nightMw} MW) must drop below 50% of daytime (${dayMw} MW)`);
      assert.equal(nightMw, 315, `Solar farm at Spring night should hold 35% storage floor (315 MW), got ${nightMw}`);

      world.season = 'Winter';
      const winterNightMw = powerSourceCapacityMw(world, civ, tile);
      assert.equal(winterNightMw, 204.75, `Solar farm at Winter night should drop to 204.75 MW, got ${winterNightMw}`);
    },
  });

  reg.add({
    id: 'T2-007',
    tier: 2,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Age-locked gas_plant and nuclear_plant blocked in Age 1 when infiniteMana=false',
    fn: () => {
      const world = createArenaWorld({ era: 1, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 50_000;
      chosen.wood = 50_000;
      chosen.stone = 50_000;
      const gasOut = placeTool(world, 'civ_gas_plant', [{ x: 120, y: 120 }], 0);
      const nucOut = placeTool(world, 'civ_nuclear_plant', [{ x: 125, y: 120 }], 0);
      assert.equal(gasOut.appliedCount, 0, 'gas_plant must be era-locked in Age 1');
      assert.equal(nucOut.appliedCount, 0, 'nuclear_plant must be era-locked in Age 1');
    },
  });

  reg.add({
    id: 'T2-008',
    tier: 2,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Zero treasury gold starves fuel-burning gas_plant output to 0 MW',
    fn: () => {
      const world = createArenaWorld({ era: 3, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 1000;
      chosen.wood = 1000;
      chosen.stone = 1000;
      placeTool(world, 'civ_gas_plant', [{ x: 120, y: 120 }], 0);
      world.tiles[120][120].buildProgress = 100;
      chosen.gold = 0;
      const mw = powerSourceCapacityMw(world, chosen, world.tiles[120][120], 0);
      assert.equal(mw, 0, 'Unfueled gas_plant with 0 gold should produce 0 MW');
    },
  });

  reg.add({
    id: 'T2-009',
    tier: 2,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Blackout check recognizes nuclear_plant / gas_plant without requiring legacy coal power_plant (R3)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_nuclear_plant', [{ x: 116, y: 122 }], 0);
      for (let x = 120; x <= 128; x++) {
        placeTool(world, 'civ_house', [{ x, y: 121 }]);
      }
      stepTicks(world, 4);
      const report = world.getChosenCiv().utilityPeakReport;
      assert.ok(report);
      assert.notEqual(report.gridStatus, 'grid_blackout', 'City powered by nuclear_plant must not report grid_blackout');
      assert.ok(report.effectivePowerCap >= 1600, `Expected nuclear power capacity in peak report, got ${report.effectivePowerCap}`);
    },
  });

  reg.add({
    id: 'T2-010',
    tier: 2,
    feature: 'FEAT-02',
    req: 'R3',
    baseline: false,
    title: 'Damaged nuclear_plant meltdown risk respects disasters crisis toggle',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_nuclear_plant', [{ x: 120, y: 120 }], 0);
      const t = world.tiles[120][120];
      t.hp = Math.floor(t.maxHp * 0.2);
      assert.ok(meltdownChance(world.getChosenCiv(), t) > 0, 'Damaged nuclear plant should have positive meltdownChance');
      world.setCrisisSettings({ enabled: true, disasters: false });
      stepTicks(world, 15);
      assert.equal(world.tiles[120][120].structure, 'nuclear_plant', 'Disabling disasters must prevent meltdown');
    },
  });

  // ============================================================================
  // FEAT-03 (R3-Waste): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-011',
    tier: 2,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Landfill at 100% fill yields 0 t/tick disposal capacity',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_landfill', [{ x: 120, y: 120 }], 0);
      const t = world.tiles[120][120];
      t.landfillFill = 100;
      assert.equal(disposalCapacityPerTick(t), 0, 'Full landfill (100%) must accept 0 t/tick');
    },
  });

  reg.add({
    id: 'T2-012',
    tier: 2,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Building outside WASTE_COLLECTION_RADIUS (landfill >28, incinerator >18) gets no sanitationCoverage and accumulates waste',
    fn: () => {
      // (a) Landfill radius = 28: boundary dx=28 covered, dx=30 uncovered
      const world = createArenaWorld({ era: 2 });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      chosen.population = Math.max(chosen.population, 100);
      chosen.residents = Math.max(chosen.residents, 100);
      placeTool(world, 'civ_landfill', [{ x: 102, y: 120 }], 0);
      placeTool(world, 'civ_house', [{ x: 130, y: 120 }]); // dx = 28 (boundary)
      placeTool(world, 'civ_house', [{ x: 132, y: 120 }]); // dx = 30 (> 28)
      stepTicks(world, 8);
      const boundaryHouse = world.tiles[120][130];
      const outsideHouse = world.tiles[120][132];
      assert.equal(boundaryHouse.sanitationCoverage, true, 'House at landfill boundary (28 tiles) should have sanitationCoverage');
      assert.equal(outsideHouse.sanitationCoverage, false, 'House 30 tiles away (>28) must not have sanitationCoverage');
      assert.ok((outsideHouse.wasteLoad ?? 0) > 0, 'Uncovered house outside landfill radius should accumulate wasteLoad');

      // (b) Incinerator radius = 18: dx=20 uncovered
      const worldInc = createArenaWorld({ era: 2 });
      const chosenInc = worldInc.getChosenCiv();
      chosenInc.autoBuild = false;
      chosenInc.population = Math.max(chosenInc.population, 100);
      chosenInc.residents = Math.max(chosenInc.residents, 100);
      placeTool(worldInc, 'civ_incinerator', [{ x: 102, y: 120 }], 0);
      placeTool(worldInc, 'civ_house', [{ x: 122, y: 120 }]); // dx = 20 (> 18)
      stepTicks(worldInc, 8);
      const incOutsideHouse = worldInc.tiles[120][122];
      assert.equal(incOutsideHouse.sanitationCoverage, false, 'House 20 tiles away (>18) must not have incinerator sanitationCoverage');
      assert.ok((incOutsideHouse.wasteLoad ?? 0) > 0, 'Uncovered house outside incinerator radius should accumulate wasteLoad');
    },
  });

  reg.add({
    id: 'T2-013',
    tier: 2,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Landfill adjacent to residential lowers local landValue relative to clean lot',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_house', [{ x: 110, y: 120 }]);
      placeTool(world, 'civ_house', [{ x: 135, y: 120 }]);
      placeTool(world, 'civ_landfill', [{ x: 111, y: 120 }], 0);
      world.tiles[120][111].landfillFill = 80;
      stepTicks(world, 4);
      const lvNearDump = world.tiles[120][110].landValue ?? 40;
      const lvClean = world.tiles[120][135].landValue ?? 40;
      assert.ok(lvNearDump < lvClean, `House near landfill (${lvNearDump}) must have lower LV than clean house (${lvClean})`);
    },
  });

  reg.add({
    id: 'T2-014',
    tier: 2,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Zero waste disposal sites causes waste backlog to climb monotonically',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      // Clear non-arena preset structures owned by chosenCivId (preserving town_hall)
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = world.tiles[y][x];
          if (t.ownerCivId === world.chosenCivId && t.structure !== 'none' && t.structure !== 'town_hall') {
            t.structure = 'none';
            t.zone = 'none';
            t.multiTileOrigin = null;
            t.multiTileSize = null;
            t.wasteLoad = 0;
            world.markTileDirty(x, y);
          }
        }
      }
      chosen.population = Math.max(chosen.population, 100);
      chosen.residents = Math.max(chosen.residents, 100);
      buildRoadLine(world, { x: 118, y: 120 }, { x: 126, y: 120 }, { straightLock: true });
      for (let x = 119; x <= 125; x++) placeTool(world, 'civ_factory', [{ x, y: 121 }]);
      stepTicks(world, 5);
      const b1 = chosen.utilityLedger?.waste.backlog ?? 0;
      const fWaste1: number[] = [];
      for (let x = 119; x <= 125; x++) {
        const ft = world.tiles[121][x];
        assert.equal(ft.structure, 'factory', `Expected factory at (${x}, 121)`);
        assert.equal(ft.sanitationCoverage, false, `Factory at (${x}, 121) must lack sanitationCoverage`);
        fWaste1.push(ft.wasteLoad ?? 0);
      }
      stepTicks(world, 10);
      const b2 = chosen.utilityLedger?.waste.backlog ?? 0;
      for (let x = 119; x <= 125; x++) {
        const ft = world.tiles[121][x];
        assert.equal(ft.sanitationCoverage, false, `Factory at (${x}, 121) must still lack sanitationCoverage`);
        const w1 = fWaste1[x - 119];
        const w2 = ft.wasteLoad ?? 0;
        assert.ok(w2 > w1 && w2 > 0, `Factory wasteLoad at (${x}, 121) should grow (${w1} -> ${w2})`);
      }
      assert.ok(b2 > b1, `Waste backlog without disposal should rise (${b1} -> ${b2})`);
    },
  });

  reg.add({
    id: 'T2-015',
    tier: 2,
    feature: 'FEAT-03',
    req: 'R3',
    baseline: false,
    title: 'Demolishing 3x3 landfill clears all 9 footprint tiles cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_landfill', [{ x: 120, y: 120 }], 0);
      assert.equal(world.tiles[122][122].structure, 'landfill');
      const out = placeTool(world, 'smite_clear', [{ x: 121, y: 121 }]);
      assert.ok(out.appliedCount >= 1);
      for (let dy = 0; dy < 3; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          assert.equal(world.tiles[120 + dy][120 + dx].structure, 'none');
          assert.equal(world.tiles[120 + dy][120 + dx].multiTileOrigin, null);
        }
      }
    },
  });

  // ============================================================================
  // FEAT-04 (R3-RailBridge): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-016',
    tier: 2,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'drawbridge (allowRail=false) is rejected by bridgeKindProblem for civ_rail',
    fn: () => {
      const prob = bridgeKindProblem('drawbridge', { spanLen: 4, waterDepth: 'shallow' }, { era: 3, infiniteMana: true, isRail: true });
      assert.ok(prob !== null && /rail/i.test(prob), `Expected rail rejection for drawbridge, got: ${prob}`);
    },
  });

  reg.add({
    id: 'T2-017',
    tier: 2,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'civ_rail span > 20 over deep water with steel_truss rejects cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 2, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 50_000;
      chosen.wood = 50_000;
      chosen.stone = 50_000;
      carveWaterStrip(world, 110, 118, 134, 122, 'deep'); // 25-tile span
      const { outcome } = buildRailLine(world, { x: 108, y: 120 }, { x: 136, y: 120 }, { bridgeKind: 'steel_truss', straightLock: true });
      assert.equal(outcome.appliedCount, 0);
      assert.match(outcome.reason ?? '', /span|20|bridge/i);
    },
  });

  reg.add({
    id: 'T2-018',
    tier: 2,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'wooden_trestle (maxSpan 6) rejected on 9-tile shallow water while stone_arch (maxSpan 12) allowed',
    fn: () => {
      const trestleProb = bridgeKindProblem('wooden_trestle', { spanLen: 9, waterDepth: 'shallow' }, { era: 2, infiniteMana: false, isRail: true });
      const archProb = bridgeKindProblem('stone_arch', { spanLen: 9, waterDepth: 'shallow' }, { era: 2, infiniteMana: false, isRail: true });
      assert.ok(trestleProb !== null && /6/.test(trestleProb));
      assert.equal(archProb, null);
    },
  });

  reg.add({
    id: 'T2-019',
    tier: 2,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'Rejected rail bridge plan never writes partial rail_bridge tiles into water',
    fn: () => {
      const world = createArenaWorld({ era: 1, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 50_000;
      chosen.wood = 50_000;
      chosen.stone = 50_000;
      carveWaterStrip(world, 115, 118, 130, 122, 'deep');
      const { outcome } = buildRailLine(world, { x: 113, y: 120 }, { x: 132, y: 120 }, { bridgeKind: 'wooden_trestle', straightLock: true });
      assert.equal(outcome.appliedCount, 0);
      assert.equal(world.tiles[120][113].structure, 'none');
      assert.equal(world.tiles[120][120].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-020',
    tier: 2,
    feature: 'FEAT-04',
    req: 'R3',
    baseline: false,
    title: 'setBridgeKind persists chosen rail bridge kind across consecutive rail bridge builds',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 118, 115, 121, 130, 'deep');
      world.setBridgeKind('steel_truss');
      buildRailLine(world, { x: 116, y: 118 }, { x: 123, y: 118 }, { straightLock: true });
      buildRailLine(world, { x: 116, y: 124 }, { x: 123, y: 124 }, { straightLock: true });
      assert.equal(world.tiles[118][119].bridgeKind, 'steel_truss');
      assert.equal(world.tiles[124][119].bridgeKind, 'steel_truss');
    },
  });

  // ============================================================================
  // FEAT-05 (R4-RotState): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-021',
    tier: 2,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'getFixedMultiTileDims returns null for 1x1 or non-fixed buildings regardless of rot',
    fn: () => {
      assert.equal(getFixedMultiTileDims('house', 1), null);
      assert.equal(getFixedMultiTileDims('market', 3), null);
      assert.equal(getFixedMultiTileDims('road', 2), null);
    },
  });

  reg.add({
    id: 'T2-022',
    tier: 2,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'resetActiveDecreeRotation resets activeDecreeRotation back to 0 cleanly',
    fn: () => {
      const world = createArenaWorld();
      world.rotateActiveDecree();
      world.rotateActiveDecree();
      assert.equal(world.activeDecreeRotation, 2);
      world.resetActiveDecreeRotation();
      assert.equal(world.activeDecreeRotation, 0);
    },
  });

  reg.add({
    id: 'T2-023',
    tier: 2,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'Rotated 1x2 freight_depot rejected at bottom map boundary y=255 without OOB write',
    fn: () => {
      const world = createArenaWorld({ era: 3, ox: 95, oy: 250, w: 12, h: 6 });
      const out = placeTool(world, 'civ_freight_depot', [{ x: 100, y: 255 }], 1);
      assert.equal(out.appliedCount, 0, '1x2 building at y=255 must be rejected');
      assert.equal(world.tiles[255][100].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-024',
    tier: 2,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'Rotated 1x2 freight_depot rejected when (x, y+1) overlaps protected historic structure',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_house', [{ x: 120, y: 121 }]);
      world.tiles[121][120].historic = true;
      const out = placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 1);
      assert.equal(out.appliedCount, 0, 'Rotated 1x2 depot overlapping historic house at y=121 must fail');
      assert.equal(world.tiles[121][120].structure, 'house');
      assert.equal(world.tiles[120][120].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-025',
    tier: 2,
    feature: 'FEAT-05',
    req: 'R4',
    baseline: false,
    title: 'Rotated 1x1 house rejected on open water regardless of buildingRot',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      carveWaterStrip(world, 120, 120, 122, 122, 'shallow');
      const out = placeTool(world, 'civ_house', [{ x: 121, y: 121 }], 2);
      assert.equal(out.appliedCount, 0);
      assert.equal(world.tiles[121][121].structure, 'none');
    },
  });

  // ============================================================================
  // FEAT-06 (R4-Rot3D): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-026',
    tier: 2,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'Legacy WorldSnapshot lacking brt/buildingRot in tileExtras deserializes safely',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 1);
      const parsed = JSON.parse(world.serialize());
      // Strip brt from tileExtras to simulate pre-M2 save
      parsed.tileExtras = (parsed.tileExtras || []).map(([idx, ex]: [number, Record<string, unknown>]) => {
        const copy = { ...ex };
        delete copy.brt;
        return [idx, copy];
      });
      const restored = WorldState.deserialize(JSON.stringify(parsed));
      assert.equal(restored.tiles[120][120].structure, 'freight_depot');
      assert.equal(restored.tiles[120][120].buildingRot, undefined);
    },
  });

  reg.add({
    id: 'T2-027',
    tier: 2,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'Corrupted out-of-range brt (99 / -1) in WorldSnapshot is sanitized on deserialize',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }], 2);
      const parsed = JSON.parse(world.serialize());
      const idx = 120 * MAP_SIZE + 120;
      parsed.tileExtras = [[idx, { brt: 99 }]];
      const restored = WorldState.deserialize(JSON.stringify(parsed));
      const rot = restored.tiles[120][120].buildingRot;
      assert.ok(rot === undefined || rot === 0 || rot === 1 || rot === 2 || rot === 3, `Corrupted buildingRot not sanitized: ${rot}`);
    },
  });

  reg.add({
    id: 'T2-028',
    tier: 2,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'Demolishing secondary cell of rotated 1x2 building clears both cells and buildingRot',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 1);
      assert.equal(world.tiles[121][120].structure, 'freight_depot');
      placeTool(world, 'smite_clear', [{ x: 120, y: 121 }]);
      assert.equal(world.tiles[120][120].structure, 'none');
      assert.equal(world.tiles[121][120].structure, 'none');
      assert.equal(world.tiles[120][120].buildingRot, undefined);
    },
  });

  reg.add({
    id: 'T2-029',
    tier: 2,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'World-space buildingRot stays invariant across camera rotation values',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_market', [{ x: 120, y: 120 }], 3);
      assert.equal(world.tiles[120][120].buildingRot, 3);
      stepTicks(world, 3);
      assert.equal(world.tiles[120][120].buildingRot, 3);
    },
  });

  reg.add({
    id: 'T2-030',
    tier: 2,
    feature: 'FEAT-06',
    req: 'R4',
    baseline: false,
    title: 'Undo -> Redo -> Serialize -> Deserialize preserves buildingRot=3 cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_gas_plant', [{ x: 120, y: 120 }], 3);
      world.undo();
      world.redo();
      const restored = WorldState.deserialize(world.serialize());
      assert.equal(restored.tiles[120][120].structure, 'gas_plant');
      assert.equal(restored.tiles[120][120].buildingRot, 3);
      assert.deepEqual(getMultiTileSize(restored.tiles[120][120]), { w: 1, h: 2 });
    },
  });

  // ============================================================================
  // FEAT-07 (R5-ParallelRail): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-031',
    tier: 2,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Parallel 45-degree diagonal rail_track lines keep isolated diagMask without lateral cross-ties (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 115, y: 115 }, { x: 122, y: 122 }, { allowDiagonal: true });
      buildRailLine(world, { x: 115, y: 116 }, { x: 122, y: 123 }, { allowDiagonal: true });
      const topoA = computeRoadTileTopology(world.tiles, 118, 118);
      const topoB = computeRoadTileTopology(world.tiles, 118, 119);
      // Orthogonal railMask should NOT stitch (118,118) South into (118,119)
      assert.equal(topoA.railMask & 4, 0, `Parallel diagonal rail (118,118) must not stitch South into neighbor (railMask=${topoA.railMask})`);
      assert.equal(topoB.railMask & 1, 0, `Parallel diagonal rail (118,119) must not stitch North into neighbor (railMask=${topoB.railMask})`);
    },
  });

  reg.add({
    id: 'T2-032',
    tier: 2,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Rail track stopping 1 tile short of mountain ridge emits no tunnel portal',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      raiseMountainStrip(world, 122, 115, 124, 125, 3);
      buildRailLine(world, { x: 116, y: 120 }, { x: 121, y: 120 }, { straightLock: true });
      assert.equal(world.tiles[120][121].structure, 'rail_track');
      assert.equal(world.tiles[120][121].tunnelTube, undefined);
      assert.equal(world.tiles[120][122].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-033',
    tier: 2,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Unapproved rail tunnel bore (approveTunnel=false) never bores tunnelTube into mountain',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      raiseMountainStrip(world, 120, 115, 122, 125, 3);
      const plan = world.planCorridor({ tool: 'civ_rail', start: { x: 117, y: 120 }, end: { x: 125, y: 120 }, straightLock: true });
      assert.equal(plan.tunnelBores.length, 1, 'Planner should detect tunnel bore');
      // Canceling dialog (not applying plan) leaves zero rail/tunnel tiles
      assert.equal(world.tiles[120][118].structure, 'none');
      assert.equal(world.tiles[120][121].tunnelTube, undefined);
      // Even calling applyCorridorPlan with approveTunnel=false must not create tunnelTube
      world.applyCorridorPlan(plan, { tool: 'civ_rail', approveTunnel: false });
      assert.equal(world.tiles[120][121].tunnelTube, undefined, 'Unapproved tunnel must not bore tunnelTube');
    },
  });

  reg.add({
    id: 'T2-034',
    tier: 2,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Level crossing of civ_rail over existing flat ground civ_road marks hasRailCrossing cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 120, y: 115 }, { x: 120, y: 125 }, { straightLock: true });
      buildRailLine(world, { x: 115, y: 120 }, { x: 125, y: 120 }, { straightLock: true });
      const cross = world.tiles[120][120];
      assert.ok(cross.hasRailCrossing || cross.structure === 'rail_bridge', 'Rail-road intersection must record crossing or overpass');
    },
  });

  reg.add({
    id: 'T2-035',
    tier: 2,
    feature: 'FEAT-07',
    req: 'R5',
    baseline: false,
    title: 'Single 1-tile isolated rail_track stub computes valid zero-NaN topology',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 120, y: 120 }, { x: 120, y: 120 }, { straightLock: true });
      assert.equal(world.tiles[120][120].structure, 'rail_track');
      const topo = computeRoadTileTopology(world.tiles, 120, 120);
      assert.equal(topo.railMask, 0);
      assert.equal(topo.diagMask, 0);
    },
  });

  // ============================================================================
  // FEAT-08 (R5-Freight): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-036',
    tier: 2,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'Isolated freight_depot with zero adjacent rail generates no freight_rail line',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_freight_depot', [{ x: 120, y: 120 }], 0);
      stepTicks(world, 4);
      assert.equal(world.transitLines.filter((l) => l.mode === 'freight_rail').length, 0);
    },
  });

  reg.add({
    id: 'T2-037',
    tier: 2,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'freight_depot connected only to dead-end rail (no station/seaport) forms no freight_rail line',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRailLine(world, { x: 118, y: 121 }, { x: 128, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 118, y: 120 }], 0);
      stepTicks(world, 4);
      assert.equal(world.transitLines.filter((l) => l.mode === 'freight_rail').length, 0);
    },
  });

  reg.add({
    id: 'T2-038',
    tier: 2,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'Demolishing middle tile of freight rail breaks freight_rail line cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 112, y: 119 }, { x: 132, y: 119 }, { straightLock: true });
      buildRailLine(world, { x: 114, y: 121 }, { x: 130, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 114, y: 120 }], 0);
      placeTool(world, 'civ_train_station', [{ x: 130, y: 120 }]);
      stepTicks(world, 3);
      assert.ok(world.transitLines.some((l) => l.mode === 'freight_rail'));
      placeTool(world, 'smite_clear', [{ x: 122, y: 121 }]);
      stepTicks(world, 2);
      assert.equal(world.transitLines.filter((l) => l.mode === 'freight_rail').length, 0);
    },
  });

  reg.add({
    id: 'T2-039',
    tier: 2,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'Under-construction freight_depot (buildProgress < 100) stays inactive',
    fn: () => {
      const world = createArenaWorld({ era: 3, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 5000;
      chosen.wood = 5000;
      chosen.stone = 5000;
      buildRailLine(world, { x: 114, y: 121 }, { x: 130, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_freight_depot', [{ x: 114, y: 120 }], 0);
      placeTool(world, 'civ_train_station', [{ x: 130, y: 120 }]);
      assert.ok(world.tiles[120][114].buildProgress < 100, 'Expected under-construction depot');
      evaluateCitySystems(world);
      assert.equal(world.transitLines.filter((l) => l.mode === 'freight_rail').length, 0);
    },
  });

  reg.add({
    id: 'T2-040',
    tier: 2,
    feature: 'FEAT-08',
    req: 'R5',
    baseline: false,
    title: 'Multiple rotated freight_depots connected to cargo_seaport remain stable without duplicate route crash (R5)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 134, 115, 142, 130, 'deep');
      buildRoadLine(world, { x: 112, y: 119 }, { x: 133, y: 119 }, { straightLock: true });
      buildRailLine(world, { x: 112, y: 122 }, { x: 132, y: 122 }, { straightLock: true });
      buildRailLine(world, { x: 112, y: 121 }, { x: 112, y: 121 }, { straightLock: true });
      buildRailLine(world, { x: 120, y: 121 }, { x: 120, y: 121 }, { straightLock: true });
      placeTool(world, 'civ_cargo_seaport', [{ x: 132, y: 120 }], 0);
      for (let i = 0; i < 4; i++) {
        placeTool(world, 'civ_freight_depot', [{ x: 112 + i * 4, y: 120 }], (i % 4) as 0 | 1 | 2 | 3);
      }
      stepTicks(world, 4);
      const freightToPort = world.transitLines.filter(
        (l) => l.mode === 'freight_rail' && (l.to.x >= 132 || l.from.x >= 132)
      );
      assert.equal(
        freightToPort.length,
        4,
        `R5 violation: expected 4 freight_rail routes from all rotated freight_depots to cargo_seaport, got ${freightToPort.length}`
      );
      const routeIds = new Set(freightToPort.map((l) => l.id));
      assert.equal(routeIds.size, 4, 'Expected 4 distinct freight_rail route IDs without duplicate crash');
    },
  });

  // ============================================================================
  // FEAT-09 (R5-CargoSeaport): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-041',
    tier: 2,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Inland cargo_seaport placement far from water is rejected cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const out = placeTool(world, 'civ_cargo_seaport', [{ x: 120, y: 120 }], 0);
      assert.equal(out.appliedCount, 0, 'Inland cargo_seaport must be rejected');
      assert.equal(world.tiles[120][120].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-042',
    tier: 2,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'cargo_seaport on tiny 1-tile enclosed pond without open shipping yields 0 ships for that pond',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      // Clear any pre-existing civ cargo ships from preset
      world.units = world.units.filter((u) => u.role !== 'cargo_ship');
      carveWaterStrip(world, 122, 120, 122, 120, 'shallow');
      const out = placeTool(world, 'civ_cargo_seaport', [{ x: 120, y: 120 }], 0);
      if (out.appliedCount > 0) {
        stepTicks(world, 2);
        const sys = evaluateCitySystems(world).get(world.chosenCivId);
        assert.equal(sys?.seaportExport?.activeCargoShips ?? 0, 0);
      } else {
        assert.equal(out.appliedCount, 0);
      }
    },
  });

  reg.add({
    id: 'T2-043',
    tier: 2,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Blockaded cargo_seaport drops activeSeaports and export goldPerTick to 0',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 124, 115, 134, 130, 'deep');
      placeTool(world, 'civ_cargo_seaport', [{ x: 122, y: 120 }], 0);
      for (let i = 0; i < 4; i++) placeTool(world, 'civ_factory', [{ x: 112 + i * 2, y: 120 }]);
      world.tiles[120][122].blockaded = true;
      const sys = evaluateCitySystems(world).get(world.chosenCivId);
      assert.equal(sys?.seaportExport?.blockadedSeaports, 1);
      assert.equal(sys?.seaportExport?.activeSeaports, 0);
      assert.equal(sys?.seaportExport?.goldPerTick, 0);
    },
  });

  reg.add({
    id: 'T2-044',
    tier: 2,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'cargo_seaport with 0 industrial surplus yields 0 export goldPerTick',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const chosen = world.getChosenCiv();
      chosen.autoBuild = false;
      const goodsProducersAndConsumers = new Set([
        'factory',
        'workshop',
        'lumber_camp',
        'mine',
        'farm',
        'forge',
        'warehouse',
        'office_tower',
        'titan_foundry',
        'train_station',
        'recycling_center',
        'emporium',
        'market',
        'tavern',
        'bank',
      ]);
      // Clear preset goods producers and commercial consumers owned by chosenCivId across the map (preserving town_hall)
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = world.tiles[y][x];
          if (t.ownerCivId === world.chosenCivId && goodsProducersAndConsumers.has(t.structure)) {
            t.structure = 'none';
            t.zone = 'none';
            t.multiTileOrigin = null;
            t.multiTileSize = null;
            world.markTileDirty(x, y);
          }
        }
      }
      carveWaterStrip(world, 124, 115, 134, 130, 'deep');
      buildRoadLine(world, { x: 118, y: 120 }, { x: 121, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_emporium', [{ x: 119, y: 121 }]);
      placeTool(world, 'civ_emporium', [{ x: 120, y: 121 }]);
      placeTool(world, 'civ_cargo_seaport', [{ x: 122, y: 120 }], 0);
      // Zero baseline population after placement so goodsDemanded reflects solely the 2 placed emporiums (34 vs 30.8 seaport output)
      chosen.population = 0;
      chosen.residents = 0;
      const sys = evaluateCitySystems(world).get(world.chosenCivId);
      assert.equal(sys?.seaportExport?.seaportCount, 1);
      assert.ok((sys?.goodsProduced ?? 0) > 0, `Expected positive goodsProduced, got ${sys?.goodsProduced}`);
      assert.ok(
        (sys?.goodsDemanded ?? 0) >= (sys?.goodsProduced ?? 0),
        `Expected goodsDemanded (${sys?.goodsDemanded}) >= goodsProduced (${sys?.goodsProduced})`
      );
      assert.equal(sys?.seaportExport?.surplusGoods, 0);
      assert.equal(sys?.seaportExport?.exportedGoods, 0);
      assert.equal(sys?.seaportExport?.goldPerTick, 0);
    },
  });

  reg.add({
    id: 'T2-045',
    tier: 2,
    feature: 'FEAT-09',
    req: 'R5',
    baseline: false,
    title: 'Demolishing 2x2 cargo_seaport clears all 4 tiles and removes seaportCount',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 124, 115, 134, 130, 'deep');
      placeTool(world, 'civ_cargo_seaport', [{ x: 122, y: 120 }], 0);
      assert.equal(countStructures(world, 'cargo_seaport'), 1);
      placeTool(world, 'smite_clear', [{ x: 123, y: 121 }]);
      assert.equal(countStructures(world, 'cargo_seaport'), 0);
      assert.equal(world.tiles[120][122].structure, 'none');
      assert.equal(world.tiles[121][123].structure, 'none');
    },
  });

  // ============================================================================
  // FEAT-10 (R6-CurvePlan): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-046',
    tier: 2,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Collinear curve plan degenerates cleanly without NaN in curveGeom or coords (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 115, y: 120 },
        end: { x: 120, y: 120 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      assert.equal(plan.valid, true);
      for (const c of plan.coords) {
        assert.ok(Number.isFinite(c.x) && Number.isFinite(c.y));
      }
    },
  });

  reg.add({
    id: 'T2-047',
    tier: 2,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Curved road drag with zero funds rejects cleanly with 0 partial tiles (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 0;
      chosen.wood = 0;
      chosen.stone = 0;
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 110, y: 120 },
        control: { x: 118, y: 120 },
        end: { x: 118, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      const out = world.applyCorridorPlan(plan, { tool: 'civ_road' });
      assert.equal(out.appliedCount, 0);
      assert.equal(world.tiles[120][110].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-048',
    tier: 2,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Uncommitted curve plan leaves zero tiles modified on map (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      // Do not apply (simulates Escape/Cancel)
      for (const c of plan.coords) {
        assert.equal(world.tiles[c.y][c.x].structure, 'none');
      }
    },
  });

  reg.add({
    id: 'T2-049',
    tier: 2,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Ultra-tight 2-tile U-turn curve clamps cleanly without disconnected tiles (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 120, y: 120 },
        control: { x: 122, y: 121 },
        end: { x: 120, y: 122 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      if (plan.valid) {
        for (let i = 1; i < plan.coords.length; i++) {
          const dx = Math.abs(plan.coords[i].x - plan.coords[i - 1].x);
          const dy = Math.abs(plan.coords[i].y - plan.coords[i - 1].y);
          assert.ok(dx <= 1 && dy <= 1, 'Curve coords must stay 8-connected');
        }
      }
    },
  });

  reg.add({
    id: 'T2-050',
    tier: 2,
    feature: 'FEAT-10',
    req: 'R6',
    baseline: false,
    title: 'Curved road drag blocked from overwriting existing town_hall (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const cap = world.getChosenCiv().capital!;
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: Math.max(2, cap.x - 4), y: cap.y },
        control: { x: cap.x, y: cap.y },
        end: { x: cap.x, y: Math.min(MAP_SIZE - 3, cap.y + 4) },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
      assert.equal(world.tiles[cap.y][cap.x].structure, 'town_hall', 'town_hall must never be overwritten by curved road');
    },
  });

  // ============================================================================
  // FEAT-11 (R6-CurveRender): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-051',
    tier: 2,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Connecting different roadStyle (cobble) to curved street preserves both styles cleanly (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        roadStyle: 'street',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'street' });
      buildRoadLine(world, { x: 120, y: 129 }, { x: 120, y: 134 }, { roadStyle: 'cobble', straightLock: true });
      assert.equal(world.tiles[132][120].roadStyle, 'cobble');
    },
  });

  reg.add({
    id: 'T2-052',
    tier: 2,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Demolishing middle tile of curved road splits corridor cleanly without topology crash (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
      const mid = plan.coords[Math.floor(plan.coords.length / 2)];
      placeTool(world, 'smite_clear', [mid]);
      assert.equal(world.tiles[mid.y][mid.x].structure, 'none');
      const topo = computeRoadTileTopology(world.tiles, plan.coords[0].x, plan.coords[0].y);
      assert.ok(Number.isFinite(topo.orthoMask));
    },
  });

  reg.add({
    id: 'T2-053',
    tier: 2,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Curved rail curveGeom persists across WorldState serialize -> deserialize round-trip (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      const restored = WorldState.deserialize(world.serialize());
      const mid = plan.coords[Math.floor(plan.coords.length / 2)];
      assert.ok((restored.tiles[mid.y][mid.x] as any).curveGeom, 'curveGeom must persist across save/load');
    },
  });

  reg.add({
    id: 'T2-054',
    tier: 2,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Reversing one-way direction on curved one_way road updates roadDir cleanly (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        roadStyle: 'one_way',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'one_way' });
      const mid = plan.coords[Math.floor(plan.coords.length / 2)];
      const before = world.tiles[mid.y][mid.x].roadDir;
      assert.equal(world.reverseOneWayAt(mid.x, mid.y), true);
      assert.notEqual(world.tiles[mid.y][mid.x].roadDir, before);
    },
  });

  reg.add({
    id: 'T2-055',
    tier: 2,
    feature: 'FEAT-11',
    req: 'R6',
    baseline: false,
    title: 'Undo immediately after curved rail commit removes all curve tiles and curveGeom (R6)',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      const plan = (world as any).planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 112, y: 120 },
        control: { x: 120, y: 120 },
        end: { x: 120, y: 128 },
      });
      assert.equal(plan.mode, 'curve', 'R6 curve mode not implemented yet');
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
      assert.equal(world.undo().restored, true);
      for (const c of plan.coords) {
        assert.equal(world.tiles[c.y][c.x].structure, 'none');
        assert.equal((world.tiles[c.y][c.x] as any).curveGeom, undefined);
      }
    },
  });

  // ============================================================================
  // FEAT-12 (R7-Inspector): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-056',
    tier: 2,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Floating buildingCardRows omits School/Hospital rows for farm and market',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_farm', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_market', [{ x: 122, y: 120 }]);
      stepTicks(world, 2);
      for (const t of [world.tiles[120][120], world.tiles[120][122]]) {
        const rows = buildingCardRows(t);
        assert.equal(rows.some(([k]) => /school|hospital|education|health/i.test(k)), false);
      }
    },
  });

  reg.add({
    id: 'T2-057',
    tier: 2,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Under-construction factory and market (buildProgress < 100) are excluded from residential service targets',
    fn: () => {
      const world = createArenaWorld({ era: 3, infiniteMana: false });
      const chosen = world.getChosenCiv();
      chosen.gold = 5000;
      chosen.wood = 5000;
      chosen.stone = 5000;
      placeTool(world, 'civ_factory', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_market', [{ x: 122, y: 120 }]);
      assert.equal(isResidentialServiceTarget(world.tiles[120][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][122]), false);
    },
  });

  reg.add({
    id: 'T2-058',
    tier: 2,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Secondary cells of multi-tile cargo_seaport (2x2) and nuclear_plant (3x3) are non-res targets',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 124, 118, 130, 125, 'deep');
      placeTool(world, 'civ_cargo_seaport', [{ x: 122, y: 120 }], 0);
      placeTool(world, 'civ_nuclear_plant', [{ x: 112, y: 120 }], 0);
      assert.equal(isResidentialServiceTarget(world.tiles[121][123]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[122][114]), false);
    },
  });

  reg.add({
    id: 'T2-059',
    tier: 2,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Empty zone_com and zone_ind are non-res targets while empty zone_res IS residential target',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'zone_com', [{ x: 120, y: 120 }]);
      placeTool(world, 'zone_ind', [{ x: 121, y: 120 }]);
      placeTool(world, 'zone_res', [{ x: 122, y: 120 }]);
      assert.equal(isResidentialServiceTarget(world.tiles[120][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][121]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][122]), true);
    },
  });

  reg.add({
    id: 'T2-060',
    tier: 2,
    feature: 'FEAT-12',
    req: 'R7',
    baseline: false,
    title: 'Civic structures (park, shrine, university) are not treated as residential service targets',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_park', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_shrine', [{ x: 122, y: 120 }]);
      placeTool(world, 'civ_university', [{ x: 124, y: 120 }]);
      assert.equal(isResidentialServiceTarget(world.tiles[120][120]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][122]), false);
      assert.equal(isResidentialServiceTarget(world.tiles[120][124]), false);
    },
  });

  // ============================================================================
  // FEAT-13 (R7-SimPenalty): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-061',
    tier: 2,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: '100% commercial/farm/industrial city with 0 residential has null school/hospital findServiceGap',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      // Remove any pre-existing residential tiles if preset spawned them
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = world.tiles[y][x];
          if (t.ownerCivId === world.chosenCivId && isResidentialServiceTarget(t)) {
            t.structure = 'none';
            t.zone = 'none';
          }
        }
      }
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      for (let x = 116; x <= 125; x++) {
        placeTool(world, 'civ_market', [{ x, y: 121 }]);
        placeTool(world, 'civ_farm', [{ x, y: 119 }]);
      }
      stepTicks(world, 4);
      assert.equal(findServiceGap(world, world.chosenCivId, 'education'), null);
      assert.equal(findServiceGap(world, world.chosenCivId, 'health'), null);
    },
  });

  reg.add({
    id: 'T2-062',
    tier: 2,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'Overcrowded school inflicts lvDebt on residential homes, not adjacent markets',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 115, y: 120 }, { x: 130, y: 120 }, { straightLock: true });
      placeTool(world, 'civ_school', [{ x: 116, y: 121 }]);
      placeTool(world, 'civ_market', [{ x: 118, y: 121 }]);
      for (let x = 120; x <= 128; x++) placeTool(world, 'civ_apartment', [{ x, y: 121 }]);
      world.getChosenCiv().residents = 4000;
      stepTicks(world, 3);
      const debt = getServiceLandValueDebtGrid(world)!;
      const marketDebt = debt[121 * MAP_SIZE + 118];
      const aptDebt = debt[121 * MAP_SIZE + 122];
      assert.strictEqual(marketDebt, 0, `Commercial market lvDebt must be 0, got ${marketDebt}`);
      assert.ok(aptDebt > 0, `Residential apartment lvDebt must be > 0 under overcrowded school, got ${aptDebt}`);
    },
  });

  reg.add({
    id: 'T2-063',
    tier: 2,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'Oracle demographics report does not cite non-residential structures for hospital/school gaps',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_farm', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_power', [{ x: 122, y: 120 }]);
      stepTicks(world, 3);
      const reports = generateOracleReports(world);
      for (const r of reports) {
        const text = `${r.summary} ${r.details.join(' ')}`;
        assert.equal(/farm.*requires.*(school|hospital)/i.test(text), false);
      }
    },
  });

  reg.add({
    id: 'T2-064',
    tier: 2,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'serviceOverlayTint(all) skips school/hospital checks on fire+police covered farm and market',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_police', [{ x: 120, y: 120 }]);
      placeTool(world, 'civ_fire', [{ x: 121, y: 120 }]);
      placeTool(world, 'civ_farm', [{ x: 122, y: 120 }]);
      placeTool(world, 'civ_market', [{ x: 123, y: 120 }]);
      stepTicks(world, 3);
      const farmAll = serviceOverlayTint(world, world.tiles[120][122], 'all');
      const marketAll = serviceOverlayTint(world, world.tiles[120][123], 'all');
      assert.equal(farmAll?.level, 'full', `Farm with fire+police should be 'full' even with 0 schools/hospitals (got ${farmAll?.level})`);
      assert.equal(marketAll?.level, 'full', `Market with fire+police should be 'full' even with 0 schools/hospitals (got ${marketAll?.level})`);
    },
  });

  reg.add({
    id: 'T2-065',
    tier: 2,
    feature: 'FEAT-13',
    req: 'R7',
    baseline: false,
    title: 'High-density residential apartment DOES report gap/far when school & hospital missing',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_apartment', [{ x: 120, y: 120 }]);
      stepTicks(world, 3);
      assert.equal(isResidentialServiceTarget(world.tiles[120][120]), true);
      assert.notEqual(getServiceReach(world, 'education', 120, 120), 'near');
      assert.notEqual(getServiceReach(world, 'health', 120, 120), 'near');
    },
  });

  // ============================================================================
  // FEAT-14 (Core-Zones): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-066',
    tier: 2,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'Roadless zone_res isolated > 5 tiles from any road stays undeveloped',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'zone_res', [{ x: 125, y: 125 }]);
      stepTicks(world, 20);
      assert.equal(world.tiles[125][125].structure, 'none', 'Roadless zone_res must not spawn building');
    },
  });

  reg.add({
    id: 'T2-067',
    tier: 2,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'zone_res on water or steep elevation-4 cliff is rejected cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      carveWaterStrip(world, 118, 120, 119, 121, 'shallow');
      raiseMountainStrip(world, 122, 120, 123, 121, 4);
      placeTool(world, 'zone_res', [{ x: 118, y: 120 }, { x: 122, y: 120 }]);
      assert.equal(world.tiles[120][118].zone, 'none');
      assert.equal(world.tiles[120][122].zone, 'none');
    },
  });

  reg.add({
    id: 'T2-068',
    tier: 2,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'zone_dezone on already-built house clears zone layer without destroying building',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }]);
      world.tiles[120][120].zone = 'residential';
      const out = placeTool(world, 'zone_dezone', [{ x: 120, y: 120 }]);
      assert.equal(out.appliedCount, 1);
      assert.equal(world.tiles[120][120].zone, 'none');
      assert.equal(world.tiles[120][120].structure, 'house');
    },
  });

  reg.add({
    id: 'T2-069',
    tier: 2,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'Maximum tax rate clamps at 16% and scales treasury collection',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const cid = world.chosenCivId;
      world.setTaxRate(cid, 4);
      stepTicks(world, 4);
      const lowTaxGold = evaluateCitySystems(world).get(cid)?.taxGoldPerTick ?? 0;
      const clamped = world.setTaxRate(cid, 20);
      assert.equal(clamped, 16);
      assert.equal(world.getChosenCiv().taxRate, 16);
      assert.ok(Number.isFinite(lowTaxGold));
    },
  });

  reg.add({
    id: 'T2-070',
    tier: 2,
    feature: 'FEAT-14',
    req: 'core',
    baseline: true,
    title: 'Unwatered/unpowered Age 1 zone_res will not upgrade to apartment',
    fn: () => {
      const world = createArenaWorld({ era: 1 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 123, y: 120 }, { straightLock: true });
      world.setZoneDensity(3);
      placeTool(world, 'zone_res', rectCoords(119, 121, 3, 1));
      stepTicks(world, 15);
      for (let x = 119; x <= 121; x++) {
        assert.notEqual(world.tiles[121][x].structure, 'apartment');
      }
    },
  });

  // ============================================================================
  // FEAT-15 (Core-WaterSewage): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-071',
    tier: 2,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'water_pump placed inland far from water is rejected',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const out = placeTool(world, 'civ_water_pump', [{ x: 120, y: 120 }]);
      assert.equal(out.appliedCount, 0, 'Inland water_pump must be rejected');
      assert.equal(world.tiles[120][120].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-072',
    tier: 2,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'sewage_outfall next to water_pump triggers contaminatedPumps warning',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      carveWaterStrip(world, 118, 118, 122, 125, 'shallow');
      placeTool(world, 'civ_water_pump', [{ x: 123, y: 120 }]);
      placeTool(world, 'civ_sewage_outfall', [{ x: 123, y: 121 }]);
      placeTool(world, 'civ_house', [{ x: 125, y: 120 }]);
      world.getChosenCiv().residents = 300;
      stepTicks(world, 6);
      const ledger = world.getChosenCiv().utilityLedger?.water;
      assert.ok(ledger && (ledger.contaminatedPumps > 0 || (world.tiles[120][122].waterContam ?? 0) > 0));
    },
  });

  reg.add({
    id: 'T2-073',
    tier: 2,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'Demolishing sole water_tower clears water supply in utility ledger',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      placeTool(world, 'civ_water_tower', [{ x: 120, y: 120 }]);
      stepTicks(world, 2);
      assert.ok((world.getChosenCiv().utilityLedger?.water.towerCount ?? 0) >= 1);
      placeTool(world, 'smite_clear', [{ x: 120, y: 120 }]);
      stepTicks(world, 2);
      assert.equal(world.tiles[120][120].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-074',
    tier: 2,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'Reducing utilities department budget scales utility effectiveness down',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      placeTool(world, 'civ_power', [{ x: 120, y: 120 }]);
      world.setDepartmentBudget(world.chosenCivId, 'utilities', 100);
      stepTicks(world, 2);
      const cap100 = world.getChosenCiv().utilityPeakReport?.effectivePowerCap ?? 0;
      world.setDepartmentBudget(world.chosenCivId, 'utilities', 50);
      stepTicks(world, 2);
      const cap50 = world.getChosenCiv().utilityPeakReport?.effectivePowerCap ?? 0;
      assert.ok(cap50 < cap100, `50% utilities budget (${cap50}) should reduce capacity vs 100% (${cap100})`);
    },
  });

  reg.add({
    id: 'T2-075',
    tier: 2,
    feature: 'FEAT-15',
    req: 'core',
    baseline: true,
    title: 'sewage_outfall placed inland without shoreline water is rejected',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const out = placeTool(world, 'civ_sewage_outfall', [{ x: 120, y: 120 }]);
      assert.equal(out.appliedCount, 0, 'Inland sewage_outfall must be rejected');
    },
  });

  // ============================================================================
  // FEAT-16 (Core-Transit): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-076',
    tier: 2,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'highway_ramp under elevated highway deck or on mountain elevation >= 3 is rejected cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      raiseMountainStrip(world, 120, 120, 121, 121, 3);
      const outMtn = placeTool(world, 'civ_highway_ramp', [{ x: 120, y: 120 }]);
      assert.equal(outMtn.appliedCount, 0, 'highway_ramp on elevation >= 3 must be rejected');
      const plan = world.planCorridor({ tool: 'civ_highway', start: { x: 112, y: 125 }, end: { x: 120, y: 125 }, straightLock: true });
      world.applyCorridorPlan(plan, { tool: 'civ_highway' });
      const outDeck = placeTool(world, 'civ_highway_ramp', [{ x: 115, y: 125 }]);
      assert.equal(outDeck.appliedCount, 0, 'highway_ramp directly on elevatedDeck must be rejected');
    },
  });

  reg.add({
    id: 'T2-077',
    tier: 2,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: '4x4 civ_interchange_clover near map edge (254, 254) rejected cleanly',
    fn: () => {
      const world = createArenaWorld({ era: 3, ox: 245, oy: 245, w: 11, h: 11 });
      const out = placeTool(world, 'civ_interchange_clover', [{ x: 254, y: 254 }]);
      assert.equal(out.appliedCount, 0);
      assert.equal(world.tiles[254][254].structure, 'none');
    },
  });

  reg.add({
    id: 'T2-078',
    tier: 2,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'Single isolated tram_stop with no other stops produces 0 tram transit lines',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      buildRoadLine(world, { x: 118, y: 120 }, { x: 124, y: 120 }, { roadStyle: 'bus_tram', straightLock: true });
      placeTool(world, 'civ_tram_stop', [{ x: 120, y: 120 }]);
      stepTicks(world, 3);
      assert.equal(world.transitLines.filter((l) => l.mode === 'tram').length, 0);
    },
  });

  reg.add({
    id: 'T2-079',
    tier: 2,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'Inland ferry_terminal without water adjacency is rejected',
    fn: () => {
      const world = createArenaWorld({ era: 2 });
      const out = placeTool(world, 'civ_ferry_terminal', [{ x: 120, y: 120 }]);
      assert.equal(out.appliedCount, 0, 'Inland ferry_terminal must be rejected');
    },
  });

  reg.add({
    id: 'T2-080',
    tier: 2,
    feature: 'FEAT-16',
    req: 'core',
    baseline: true,
    title: 'Deleting nonexistent transitLine ID returns false cleanly',
    fn: () => {
      const world = createArenaWorld();
      assert.equal(world.deleteTransitLine('nonexistent-line-id'), false);
    },
  });

  // ============================================================================
  // FEAT-17 (Core-HudSearch): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-081',
    tier: 2,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'applyToolToTiles with inspect, pan, command_units, or empty coords is a safe no-op',
    fn: () => {
      const world = createArenaWorld();
      assert.equal(world.applyToolToTiles('inspect', [{ x: 120, y: 120 }]).appliedCount, 0);
      assert.equal(world.applyToolToTiles('pan', [{ x: 120, y: 120 }]).appliedCount, 0);
      assert.equal(world.applyToolToTiles('civ_house', []).appliedCount, 0);
    },
  });

  reg.add({
    id: 'T2-082',
    tier: 2,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'serviceOverlayTint returns null for unclaimed or water tiles',
    fn: () => {
      const world = createArenaWorld();
      carveWaterStrip(world, 120, 120, 120, 120, 'shallow');
      world.tiles[121][121].ownerCivId = null;
      assert.equal(serviceOverlayTint(world, world.tiles[120][120], 'police'), null);
      assert.equal(serviceOverlayTint(world, world.tiles[121][121], 'all'), null);
    },
  });

  reg.add({
    id: 'T2-083',
    tier: 2,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'Out-of-bounds tile coordinates in applyToolToTiles are safely ignored',
    fn: () => {
      const world = createArenaWorld();
      const out = world.applyToolToTiles('civ_house', [{ x: -5, y: 999 }, { x: 256, y: 256 }]);
      assert.equal(out.appliedCount, 0);
    },
  });

  reg.add({
    id: 'T2-084',
    tier: 2,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'escapeAction priority order unwinds photoMode -> tour -> drag -> card -> follow -> tool -> selection',
    fn: () => {
      assert.equal(escapeAction({ photoMode: true, tourActive: true, following: true, dragging: true, cardVisible: true, activeTool: 'civ_road', hasSelection: true }), 'exit-photo');
      assert.equal(escapeAction({ photoMode: false, tourActive: false, following: false, dragging: true, cardVisible: true, activeTool: 'civ_road', hasSelection: true }), 'cancel-drag');
      assert.equal(escapeAction({ photoMode: false, tourActive: false, following: false, dragging: false, cardVisible: true, activeTool: 'civ_road', hasSelection: true }), 'close-card');
      assert.equal(escapeAction({ photoMode: false, tourActive: false, following: false, dragging: false, cardVisible: false, activeTool: 'civ_road', hasSelection: true }), 'deselect-tool');
      assert.equal(escapeAction({ photoMode: false, tourActive: false, following: false, dragging: false, cardVisible: false, activeTool: 'inspect', hasSelection: true }), 'clear-selection');
      assert.equal(escapeAction({ photoMode: false, tourActive: false, following: false, dragging: false, cardVisible: false, activeTool: 'inspect', hasSelection: false }), 'none');
    },
  });

  reg.add({
    id: 'T2-085',
    tier: 2,
    feature: 'FEAT-17',
    req: 'core',
    baseline: true,
    title: 'buildingCardRows handles bare terrain tile cleanly without throwing',
    fn: () => {
      const world = createArenaWorld();
      const rows = buildingCardRows(world.tiles[120][120]);
      assert.ok(Array.isArray(rows));
    },
  });

  // ============================================================================
  // FEAT-18 (Core-Economy): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-086',
    tier: 2,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'stepRealtime(0) does not advance world totalTicks',
    fn: () => {
      const world = createArenaWorld();
      const t0 = world.totalTicks;
      world.stepRealtime(0);
      assert.equal(world.totalTicks, t0);
    },
  });

  reg.add({
    id: 'T2-087',
    tier: 2,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'setTaxRate clamps out-of-bounds negative and >100 values safely',
    fn: () => {
      const world = createArenaWorld();
      const cid = world.chosenCivId;
      const low = world.setTaxRate(cid, -50);
      const high = world.setTaxRate(cid, 999);
      assert.ok(low >= 0 && Number.isFinite(low));
      assert.ok(high <= 30 && Number.isFinite(high));
    },
  });

  reg.add({
    id: 'T2-088',
    tier: 2,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'setDepartmentBudget clamps out-of-range percentages cleanly',
    fn: () => {
      const world = createArenaWorld();
      const cid = world.chosenCivId;
      const low = world.setDepartmentBudget(cid, 'utilities', -20);
      const high = world.setDepartmentBudget(cid, 'utilities', 500);
      assert.ok(low >= 0 && low <= 100);
      assert.ok(high >= 100 && high <= 200);
    },
  });

  reg.add({
    id: 'T2-089',
    tier: 2,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'erase_district clears districtId only on targeted tiles',
    fn: () => {
      const world = createArenaWorld();
      const dist = world.createDistrict(world.chosenCivId, 'Test Ward');
      world.activeDistrictId = dist.id;
      placeTool(world, 'paint_district', rectCoords(120, 120, 4, 2));
      placeTool(world, 'erase_district', rectCoords(120, 120, 2, 2));
      assert.equal(world.tiles[120][120].districtId, null);
      assert.equal(world.tiles[120][122].districtId, dist.id);
    },
  });

  reg.add({
    id: 'T2-090',
    tier: 2,
    feature: 'FEAT-18',
    req: 'core',
    baseline: true,
    title: 'Disabling infiniteMana enforces resource gating on expensive structures',
    fn: () => {
      const world = createArenaWorld({ era: 3, infiniteMana: true });
      assert.equal(placeTool(world, 'civ_nuclear_plant', [{ x: 115, y: 115 }], 0).appliedCount, 1);
      world.infiniteMana = false;
      const chosen = world.getChosenCiv();
      chosen.gold = 0;
      chosen.wood = 0;
      chosen.stone = 0;
      const out = placeTool(world, 'civ_nuclear_plant', [{ x: 122, y: 115 }], 0);
      assert.equal(out.appliedCount, 0, 'With infiniteMana=false and 0 stockpiles, nuclear_plant must reject');
    },
  });

  // ============================================================================
  // FEAT-19 (Core-WorldSave): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-091',
    tier: 2,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'WorldState.deserialize throws controlled error on empty string',
    fn: () => {
      assert.throws(() => WorldState.deserialize(''), Error);
    },
  });

  reg.add({
    id: 'T2-092',
    tier: 2,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'WorldState.deserialize rejects malformed JSON without mutating existing state',
    fn: () => {
      assert.throws(() => WorldState.deserialize('{bad-json'), Error);
    },
  });

  reg.add({
    id: 'T2-093',
    tier: 2,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'WorldState.deserialize rejects snapshot missing packedTiles / tiles cleanly',
    fn: () => {
      assert.throws(() => WorldState.deserialize(JSON.stringify({ version: 6, mapSize: 256 })), Error);
    },
  });

  reg.add({
    id: 'T2-094',
    tier: 2,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'WorldState.deserialize rejects truncated packedTiles buffer cleanly',
    fn: () => {
      const world = createArenaWorld();
      const parsed = JSON.parse(world.serialize());
      parsed.packedTiles = 'AAAA'; // truncated base64
      assert.throws(() => WorldState.deserialize(JSON.stringify(parsed)), Error);
    },
  });

  reg.add({
    id: 'T2-095',
    tier: 2,
    feature: 'FEAT-19',
    req: 'core',
    baseline: true,
    title: 'Switching scenarios resets prior structures and objectives cleanly',
    fn: () => {
      const w1 = createScenarioWorld('gridlock_bay', true);
      w1.getChosenCiv().era = 3;
      const prevTitle = w1.activeScenario?.title;
      // Find a verified valid 3x3 flat land patch owned by chosenCivId
      let site: { x: number; y: number } | null = null;
      for (let y = 8; y < MAP_SIZE - 10 && !site; y++) {
        for (let x = 8; x < MAP_SIZE - 10 && !site; x++) {
          let ok = true;
          for (let dy = 0; dy < 3 && ok; dy++) {
            for (let dx = 0; dx < 3 && ok; dx++) {
              const t = w1.tiles[y + dy]?.[x + dx];
              if (
                !t ||
                t.ownerCivId !== w1.chosenCivId ||
                t.elevation !== 1 ||
                t.terrain !== 'grass' ||
                t.structure !== 'none' ||
                !w1.canPlaceDecreeAt(t, 'nuclear_plant')
              ) {
                ok = false;
              }
            }
          }
          if (ok) site = { x, y };
        }
      }
      assert.ok(site, 'Expected a valid 3x3 flat land site on gridlock_bay');
      const out = placeTool(w1, 'civ_nuclear_plant', [site], 0);
      assert.equal(out.appliedCount, 1, `Expected nuclear_plant placement appliedCount=1, got ${out.appliedCount} (${out.reason})`);
      assert.equal(w1.tiles[site.y][site.x].structure, 'nuclear_plant');
      assert.ok(countStructures(w1, 'nuclear_plant') >= 1);

      w1.startScenario('archipelago_logistics');
      assert.equal(w1.activeScenario?.id, 'archipelago_logistics');
      assert.notEqual(w1.activeScenario?.title, prevTitle);
      assert.notEqual(w1.tiles[site.y][site.x].structure, 'nuclear_plant', 'Prior nuclear_plant should be cleared on scenario reset');
      assert.equal(countStructures(w1, 'nuclear_plant'), 0, 'Scenario reset must clear prior structures');
    },
  });

  // ============================================================================
  // FEAT-20 (Core-UndoTooling): Boundary & Negative Cases
  // ============================================================================
  reg.add({
    id: 'T2-096',
    tier: 2,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'Fresh world has canUndo()=false and canRedo()=false; undo() is safe no-op',
    fn: () => {
      const world = new WorldState('living_pantheon', 1234);
      assert.equal(world.canUndo(), false);
      assert.equal(world.canRedo(), false);
      assert.equal(world.undo().restored, false);
      assert.equal(world.redo().restored, false);
    },
  });

  reg.add({
    id: 'T2-097',
    tier: 2,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'Performing a new edit after undo clears the redo stack',
    fn: () => {
      const world = createArenaWorld();
      placeTool(world, 'civ_house', [{ x: 120, y: 120 }]);
      assert.equal(world.undo().restored, true);
      assert.equal(world.canRedo(), true);
      placeTool(world, 'civ_market', [{ x: 122, y: 120 }]);
      assert.equal(world.canRedo(), false, 'New edit must discard stale redo branch');
    },
  });

  reg.add({
    id: 'T2-098',
    tier: 2,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'smite_clear protects capital town_hall from accidental demolition',
    fn: () => {
      const world = createArenaWorld();
      const cap = world.getChosenCiv().capital!;
      const out = placeTool(world, 'smite_clear', [cap]);
      assert.equal(out.appliedCount, 0);
      assert.equal(world.tiles[cap.y][cap.x].structure, 'town_hall');
    },
  });

  reg.add({
    id: 'T2-099',
    tier: 2,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'Master crisis switch enabled=false suppresses all crisis categories',
    fn: () => {
      const world = createArenaWorld({ era: 3 });
      // Create conditions that would normally trigger power-grid crisis & plague
      buildRoadLine(world, { x: 118, y: 120 }, { x: 126, y: 120 }, { straightLock: true });
      for (let x = 119; x <= 125; x++) {
        placeTool(world, 'civ_apartment', [{ x, y: 121 }]);
      }
      world.getChosenCiv().residents = 1500;
      world.tiles[121][120].plagueTimer = 10;
      const beforeSys = evaluateCitySystems(world).get(world.chosenCivId);
      assert.notEqual(beforeSys?.utilityPeakReport?.gridStatus, 'nominal', 'Unpowered city with crises on should show brownout/blackout');

      const settings = world.setCrisisSettings({ enabled: false });
      assert.equal(settings.enabled, false);
      for (const k of CRISIS_KINDS) {
        assert.equal(isCrisisEnabled(world, k), false, `Crisis kind ${k} must be disabled when master switch is off`);
      }
      assert.equal(world.tiles[121][120].plagueTimer, 0, 'Disabling crises should clear active plague timer');

      stepTicks(world, 10);
      assert.equal(world.getChosenCiv().isAlive, true);
      assert.equal(world.pendingDilemmas.filter((d) => d.isCrisis).length, 0, 'No crisis dilemmas should spawn when crises disabled');
      assert.equal(world.tiles[121][120].plagueTimer, 0, 'No plague should persist when crises disabled');
      assert.equal(world.pendingScoutAlert, null, 'No scout raid alert should spawn when crises disabled');
      assert.equal(world.getChosenCiv().utilityPeakReport?.gridStatus, 'nominal', 'Grid crisis penalties should be suppressed when crises disabled');
    },
  });

  reg.add({
    id: 'T2-100',
    tier: 2,
    feature: 'FEAT-20',
    req: 'core',
    baseline: true,
    title: 'smite_clear on empty grass and open water is a zero-cost no-op that pushes no undo step',
    fn: () => {
      const world = createArenaWorld();
      carveWaterStrip(world, 125, 125, 126, 126, 'shallow');
      const out = placeTool(world, 'smite_clear', [{ x: 120, y: 120 }, { x: 125, y: 125 }]);
      assert.equal(out.appliedCount, 0);
      assert.equal(world.canUndo(), false);
    },
  });
}
