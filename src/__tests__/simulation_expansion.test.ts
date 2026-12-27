import { describe, expect, it } from 'vitest';
import { computeRouteQueryLinks } from '../render/routeQuery.ts';
import { evaluateCitySystems, jobsProvidedBy } from '../sim/citySystems.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { STRUCTURE_DEFS, eraWeight, getFixedMultiTileDims, isMegaWonder, isMultiTilePrimary } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { isNavigableWater, isRoadPassable } from '../sim/maritime.ts';
import { STREET_FESTIVAL_DURATION_TICKS, STREET_FESTIVAL_FAITH_COST } from '../sim/pantheon.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { evaluateNavalBlockades, handleStructureDefeatedInCombat } from '../sim/warfare.ts';
import { MAP_SIZE, Tile, WorldSnapshot } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function clearPatch(world: WorldState, x0: number, y0: number, w: number, h: number, civId: number | null = 1, elev: 0 | 1 | 2 = 1): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[y0 + dy]?.[x0 + dx];
      if (!t) continue;
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = elev === 0 ? 100 : 25;
      t.fertility = 60;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.historic = false;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
}

function setStruct(
  world: WorldState,
  x: number,
  y: number,
  st: Tile['structure'],
  civId: number | null,
  era: 1 | 2 | 3 = 2
): Tile {
  const t = world.tiles[y][x];
  const def = STRUCTURE_DEFS[st];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = era;
  t.level = 1;
  t.maxHp = def.maxHp;
  t.hp = def.maxHp;
  t.buildProgress = 100;
  t.zone = 'none';
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  if (st === 'aqueduct') t.waterPipe = true;
  if (st === 'metro_station') t.subwayTunnel = true;
  return t;
}

describe('IsoPantheon M2 Simulation & Systems Integration', () => {
  it('R1: previewToolDetails computes costs, housing, jobs, affinity discount & delegates from previewToolCost', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const chosen = world.getChosenCiv();
    chosen.era = 2;
    chosen.wood = 500;
    chosen.stone = 500;
    chosen.gold = 500;
    world.faith = 200;

    clearPatch(world, 20, 20, 10, 10, chosen.id, 1);

    const housePreview = world.previewToolDetails('civ_house', [{ x: 21, y: 21 }]);
    expect(housePreview.validTiles).toBe(1);
    expect(housePreview.woodCost).toBe(STRUCTURE_DEFS.house.woodCost);
    expect(housePreview.goldCost).toBe(STRUCTURE_DEFS.house.goldCost);
    expect(housePreview.housingDelta).toBe(STRUCTURE_DEFS.house.housing + (eraWeight(chosen.era) - 1) * 2);
    expect(housePreview.jobsDelta).toBe(jobsProvidedBy('house', 1));

    const legacyCost = world.previewToolCost('civ_house', [{ x: 21, y: 21 }]);
    expect(legacyCost.totalFaith).toBe(housePreview.totalFaith);
    expect(legacyCost.validTiles).toBe(housePreview.validTiles);
    expect(legacyCost.label).toBe(housePreview.label);

    // 3x3 Mega-Wonder with Sun Architect 20% affinity discount
    world.selectDeityAspect('sun_architect');
    const colossusNoDisc = STRUCTURE_DEFS.solar_colossus;
    const colossusPreview = world.previewToolDetails('civ_solar_colossus', [{ x: 22, y: 22 }]);
    expect(colossusPreview.validTiles).toBe(9);
    expect(colossusPreview.woodCost).toBe(Math.round(colossusNoDisc.woodCost * 0.8));
    expect(colossusPreview.stoneCost).toBe(Math.round(colossusNoDisc.stoneCost * 0.8));
    expect(colossusPreview.goldCost).toBe(Math.round(colossusNoDisc.goldCost * 0.8));
    expect(colossusPreview.totalFaith).toBe(Math.round(30 * 0.8));
    expect(colossusPreview.housingDelta).toBe(STRUCTURE_DEFS.solar_colossus.housing);
    expect(colossusPreview.jobsDelta).toBeGreaterThan(0);
  });

  it('R1: preserves autoZoneGridRoads=false, protects Mega-Wonders from overwrite, and propagates multi-tile perimeter utilities', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    expect(world.autoZoneGridRoads).toBe(false);
    const chosen = world.getChosenCiv();
    chosen.era = 3;
    world.infiniteMana = true;

    clearPatch(world, 30, 30, 14, 14, chosen.id, 1);
    // Waterfront strip for 2x2 cargo_seaport
    clearPatch(world, 30, 30, 14, 2, null, 0);

    // Place 2x2 cargo_seaport at (31, 32) touching water on top edge (y=31)
    const seaportRes = world.applyToolToTiles('civ_cargo_seaport', [{ x: 31, y: 32 }]);
    expect(seaportRes.appliedCount).toBe(1);
    expect(getFixedMultiTileDims('cargo_seaport')).toEqual({ w: 2, h: 2 });

    // Place 4x4 World-Tree Sanctum at (35, 33)
    const treeRes = world.applyToolToTiles('civ_world_tree_sanctum', [{ x: 35, y: 33 }]);
    expect(treeRes.appliedCount).toBe(1);
    expect(isMegaWonder('world_tree_sanctum')).toBe(true);
    expect(chosen.wonderBuilt).toBe(false); // Mega-Wonder must not consume classic wonderBuilt

    // Overwrite protection: dragging road/house over World-Tree Sanctum must NOT overwrite any cell
    const overwriteAttempt = world.applyToolToTiles('civ_house', [{ x: 36, y: 34 }]);
    expect(overwriteAttempt.appliedCount).toBe(0);
    expect(world.tiles[34][36].structure).toBe('world_tree_sanctum');

    // Connect a single road on ONE perimeter side of World-Tree Sanctum + Aqueduct + Power Plant + Metro Station
    setStruct(world, 34, 34, 'town_hall', chosen.id, 3);
    setStruct(world, 34, 35, 'road', chosen.id, 3);
    setStruct(world, 34, 36, 'aqueduct', chosen.id, 3);
    setStruct(world, 34, 37, 'power_plant', chosen.id, 3);
    setStruct(world, 34, 38, 'metro_station', chosen.id, 3);
    // Also link seaport on one side at (33, 33)
    setStruct(world, 33, 33, 'road', chosen.id, 3);
    setStruct(world, 34, 33, 'road', chosen.id, 3);

    evaluateCitySystems(world);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = world.tiles[33 + dy][35 + dx];
        expect(cell.roadConnected).toBe(true);
        expect(cell.watered).toBe(true);
        expect(cell.powered).toBe(true);
        expect(cell.transitCoverage).toBeGreaterThan(0);
        expect(cell.missingUtility).toBe('none');
      }
    }
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = world.tiles[32 + dy][31 + dx];
        expect(cell.roadConnected).toBe(true);
        expect(cell.watered).toBe(true);
        expect(cell.powered).toBe(true);
      }
    }

    // recalculatePopAndCap counts world_tree_sanctum housing exactly once (18, not 16*18 or inflated 1.32x)
    clearPatch(world, 0, 0, MAP_SIZE, MAP_SIZE, null, 1);
    const capRes = world.applyToolToTiles('civ_world_tree_sanctum', [{ x: 10, y: 10 }]);
    expect(capRes.appliedCount).toBe(1);
    world.recalculatePopAndCap();
    expect(chosen.housingCap).toBe(STRUCTURE_DEFS.world_tree_sanctum.housing);
  });

  it('R1+R4: emits "job" shortage when job-starved, clears via non-hostile cross-civ commuting, and blocks during war', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    const civ3 = world.civs[2];
    civ3.isAlive = false;

    clearPatch(world, 0, 0, MAP_SIZE, MAP_SIZE, null, 1);
    civ1.era = 2;
    civ2.era = 2;
    civ1.isAlive = true;
    civ2.isAlive = true;
    civ1.relations[civ2.id] = 'neutral';
    civ2.relations[civ1.id] = 'neutral';

    // Civ 1: Capitol + high population + houses, very few jobs (unemployed surplus >= 6)
    setStruct(world, 20, 20, 'town_hall', civ1.id, 3);
    setStruct(world, 21, 20, 'road', civ1.id, 3);
    setStruct(world, 22, 20, 'road', civ1.id, 3);
    setStruct(world, 23, 20, 'road', civ1.id, 3);
    setStruct(world, 24, 20, 'road', civ1.id, 3);
    setStruct(world, 20, 21, 'aqueduct', civ1.id, 3);
    setStruct(world, 20, 22, 'power_plant', civ1.id, 3);
    const resHouse = setStruct(world, 21, 19, 'house', civ1.id, 3);
    civ1.residents = 50; // workforce ~33, local jobs = 5 (town_hall) + 6 (power_plant) = 11 -> netUnemployed = 22
    civ1.population = 50;

    // Civ 2: Capitol + lots of factories/offices (plenty of open jobs), disconnected from Civ 1 initially
    setStruct(world, 30, 20, 'town_hall', civ2.id, 3);
    setStruct(world, 29, 20, 'road', civ2.id, 3);
    setStruct(world, 28, 20, 'road', civ2.id, 3);
    setStruct(world, 27, 20, 'road', civ2.id, 3);
    setStruct(world, 26, 20, 'road', civ2.id, 3);
    for (let i = 0; i < 4; i++) {
      setStruct(world, 27 + i, 19, 'factory', civ2.id, 3);
    }
    civ2.residents = 10;
    civ2.population = 10;

    let reports = evaluateCitySystems(world);
    expect(resHouse.roadConnected).toBe(true);
    expect(resHouse.watered).toBe(true);
    expect(resHouse.powered).toBe(true);
    expect(resHouse.missingUtility).toBe('job');
    expect(reports.get(civ1.id)?.joblessBuildings).toBeGreaterThan(0);
    // Attractiveness guard: 'job' must not be counted as potentialUtilityBeds
    expect(computeCityAttractiveness(world, civ1).potentialUtilityBeds).toBe(0);

    // Connect road across border at (25, 20) -> neutral cross-civ commuting absorbs surplus!
    setStruct(world, 25, 20, 'road', civ1.id, 3);
    reports = evaluateCitySystems(world);
    expect(civ1.crossCivLabor?.residentsWorkingAbroad).toBeGreaterThanOrEqual(15);
    expect(civ2.crossCivLabor?.foreignWorkersIn).toBe(civ1.crossCivLabor?.residentsWorkingAbroad);
    expect(civ1.crossCivLabor?.roadCommuters).toBeGreaterThan(0);
    expect(resHouse.missingUtility).toBe('none');
    // Strict border utility isolation: Civ 2's road must NOT receive Civ 1's power!
    expect(world.tiles[20][26].powered).toBe(false);
    expect(world.tiles[20][26].watered).toBe(false);

    // Declare war -> cross-civ labor immediately drops to 0 and 'job' shortage returns
    world.setDiplomacy(civ1.id, civ2.id, 'war');
    reports = evaluateCitySystems(world);
    expect(civ1.crossCivLabor?.residentsWorkingAbroad).toBe(0);
    expect(civ2.crossCivLabor?.foreignWorkersIn).toBe(0);
    expect(resHouse.missingUtility).toBe('job');
  });

  it('R2: connects ferry_terminal across canals & drawbridges, spawns/moves ferry & cargo_ship, and handles seaport blockades & exports', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    world.infiniteMana = true;
    civ1.era = 2;
    civ2.era = 2;
    civ1.relations[civ2.id] = 'trade';
    civ2.relations[civ1.id] = 'trade';

    clearPatch(world, 0, 0, MAP_SIZE, MAP_SIZE, null, 1);
    // Carve an ocean channel y=18..22 across x=10..40, leaving a land bridge at x=20..25 to test canal + drawbridge
    clearPatch(world, 10, 18, 10, 5, null, 0);
    clearPatch(world, 26, 18, 15, 5, null, 0);

    // Civ 1 builds a Canal cutting through land x=20..25 at y=20, and drags civ_road over (22, 20) -> auto-drawbridge!
    const canalCoords = [20, 21, 22, 23, 24, 25].map((x) => ({ x, y: 20 }));
    const canalRes = world.applyToolToTiles('civ_canal', canalCoords);
    expect(canalRes.appliedCount).toBe(6);
    const dbRes = world.applyToolToTiles('civ_road', [{ x: 22, y: 20 }]);
    expect(dbRes.appliedCount).toBe(1);
    expect(world.tiles[20][22].structure).toBe('drawbridge');
    expect(isRoadPassable(world.tiles[20][22])).toBe(true);
    expect(isNavigableWater(world.tiles[20][22])).toBe(true);

    // Civ 1 places Town Hall, Factories (goods surplus), Ferry Terminal at (15, 17), and 2x2 Cargo Seaport at (12, 16)
    setStruct(world, 14, 15, 'town_hall', civ1.id, 3);
    setStruct(world, 15, 15, 'road', civ1.id, 3);
    setStruct(world, 15, 16, 'road', civ1.id, 3);
    for (let i = 0; i < 3; i++) {
      setStruct(world, 12 + i, 14, 'factory', civ1.id, 3);
    }
    const ftRes = world.applyToolToTiles('civ_ferry_terminal', [{ x: 15, y: 17 }]);
    expect(ftRes.appliedCount).toBe(1);
    const portRes = world.applyToolToTiles('civ_cargo_seaport', [{ x: 12, y: 16 }]);
    expect(portRes.appliedCount).toBe(1);
    // Complete 2x2 seaport buildProgress
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        world.tiles[16 + dy][12 + dx].buildProgress = 100;
      }
    }

    // Civ 2 places Town Hall + Ferry Terminal on east side at (30, 17)
    setStruct(world, 30, 15, 'town_hall', civ2.id, 3);
    setStruct(world, 30, 16, 'road', civ2.id, 3);
    setStruct(world, 30, 17, 'ferry_terminal', civ2.id, 3);

    const sys = evaluateCitySystems(world).get(civ1.id)!;
    const ferryLines = world.transitLines.filter((l) => l.mode === 'ferry');
    expect(ferryLines.length).toBeGreaterThanOrEqual(1);
    expect(ferryLines[0].path?.some((p) => p.x === 22 && p.y === 20)).toBe(true);
    expect(sys.seaportExport?.activeSeaports).toBe(1);
    expect(sys.seaportExport?.goldPerTick).toBeGreaterThan(0);

    // Step tick -> spawns ferry and cargo_ship; step realtime -> moves them and opens drawbridge
    world.units = [];
    world.stepWorldTick();
    const ferries = world.units.filter((u) => u.civId === civ1.id && u.role === 'ferry');
    const ships = world.units.filter((u) => u.civId === civ1.id && u.role === 'cargo_ship');
    expect(ferries.length).toBeGreaterThanOrEqual(1);
    expect(ships.length).toBeGreaterThanOrEqual(1);
    const goldBeforeMove = civ1.gold;
    for (let i = 0; i < 10; i++) stepUnitsRealtime(world, 0.25);
    expect(civ1.gold).toBeGreaterThanOrEqual(goldBeforeMove);

    // Enemy raider warship near Cargo Seaport triggers blockade across all 4 cells and halts export gold
    world.spawnUnit({
      role: 'warship',
      civId: null,
      isRaider: true,
      x: 13,
      y: 19,
      tx: 13,
      ty: 19,
      state: 'combat',
      homeX: 13,
      homeY: 19,
      carryType: 'none',
      carryAmount: 0,
      hp: 200,
      maxHp: 200,
      attack: 20,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    const blkReport = evaluateNavalBlockades(world);
    expect(blkReport.blockadedSeaportsByCiv.get(civ1.id)?.length).toBe(1);
    expect(world.tiles[16][12].blockaded).toBe(true);
    expect(world.tiles[17][13].blockaded).toBe(true);
    const sysBlocked = evaluateCitySystems(world).get(civ1.id)!;
    expect(sysBlocked.seaportExport?.blockadedSeaports).toBe(1);
    expect(sysBlocked.seaportExport?.goldPerTick).toBe(0);
  });

  it('R3: seasonal & night-time modifiers shift power demand, farm harvest, and commercial vs industrial yields', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ = world.getChosenCiv();
    const cap = civ.capital!;
    setStruct(world, cap.x + 2, cap.y, 'farm', civ.id, 3);
    setStruct(world, cap.x + 2, cap.y + 1, 'factory', civ.id, 3);
    setStruct(world, cap.x + 2, cap.y + 2, 'market', civ.id, 3);

    world.season = 'Spring';
    world.dayTime = 0.28;
    const springSys = evaluateCitySystems(world).get(civ.id)!;
    const springEcon = computeEconomyBreakdown(world, civ);

    world.season = 'Winter';
    const winterSys = evaluateCitySystems(world).get(civ.id)!;
    const winterEcon = computeEconomyBreakdown(world, civ);
    expect(winterSys.powerDemand!).toBeGreaterThan(springSys.powerDemand! * 1.25);
    expect(winterEcon.foodPerTick).toBeLessThan(springEcon.foodPerTick);

    world.season = 'Summer';
    const summerEcon = computeEconomyBreakdown(world, civ);
    expect(summerEcon.foodPerTick).toBeGreaterThan(springEcon.foodPerTick);

    world.season = 'Spring';
    world.dayTime = 0.92; // Midnight
    const nightSys = evaluateCitySystems(world).get(civ.id)!;
    const nightEcon = computeEconomyBreakdown(world, civ);
    expect(nightSys.powerDemand!).toBeGreaterThan(springSys.powerDemand! * 1.2);
    expect(nightSys.retailMult).toBeGreaterThan(springSys.retailMult);
    expect(nightSys.goodsProduced).toBeLessThan(springSys.goodsProduced);
    expect(nightEcon.systems.nightPowerMult).toBe(1.25);
  });

  it('R4: map-edge border connections unlock neighbor contracts, dilemmas resolve cleanly, and routeQuery respects war', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    clearPatch(world, 0, 0, MAP_SIZE, MAP_SIZE, null, 1);

    civ1.era = 2;
    civ1.residents = 50;
    civ1.population = 50;
    civ1.food = 30;
    civ1.stone = 20;
    civ1.gold = 100;
    civ1.relations[civ2.id] = 'trade';
    civ2.relations[civ1.id] = 'trade';

    setStruct(world, 4, 4, 'town_hall', civ1.id, 3);
    setStruct(world, 4, 5, 'power_plant', civ1.id, 3);
    setStruct(world, 4, 6, 'factory', civ1.id, 3);
    setStruct(world, 21, 9, 'town_hall', civ2.id, 3);
    // Highway reaching North border (y=0) & Rail reaching West border (x=0)
    const hw = setStruct(world, 4, 0, 'road', civ1.id, 3);
    hw.roadStyle = 'highway';
    hw.level = 3;
    setStruct(world, 3, 0, 'road', civ1.id, 3).roadStyle = 'highway';
    const railEdge = setStruct(world, 0, 4, 'rail_track', civ1.id, 3);
    setStruct(world, 1, 4, 'rail_track', civ1.id, 3);
    setStruct(world, 2, 4, 'train_station', civ1.id, 3);

    world.stepWorldTick();
    expect(world.borderConnections.some((b) => b.civId === civ1.id && b.kind === 'highway')).toBe(true);
    expect(world.borderConnections.some((b) => b.civId === civ1.id && b.kind === 'rail')).toBe(true);
    expect(world.neighborContracts.length).toBeGreaterThanOrEqual(3);
    expect(world.neighborContracts.some((c) => c.kind === 'export_power' && c.active)).toBe(true);
    expect(world.neighborContracts.some((c) => c.kind === 'import_food' && c.active)).toBe(true);

    // Milestone Dilemma triggered (era >= 3, pop >= 45 -> World's Fair)
    expect(world.activeDilemma?.id).toBe('worlds_fair');
    const goldBefore = civ1.gold;
    const resolved = world.resolveCivicDilemma('worlds_fair', 'trade_expo');
    expect(resolved).toBe(true);
    expect(world.activeDilemma).toBeNull();
    expect(world.resolvedDilemmaIds).toContain('worlds_fair');
    expect(civ1.gold).toBeGreaterThanOrEqual(goldBefore + 60);

    // Route query links: border highway/rail & non-hostile cross-civ ferry vs war blocking
    const railLinks = computeRouteQueryLinks(world, railEdge);
    expect(railLinks.some((l) => l.label.includes('Border'))).toBe(true);

    clearPatch(world, 10, 10, 20, 4, null, 0);
    const ft1 = setStruct(world, 12, 9, 'ferry_terminal', civ1.id, 3);
    setStruct(world, 20, 9, 'ferry_terminal', civ2.id, 3);
    evaluateCitySystems(world);
    const tradeLinks = computeRouteQueryLinks(world, ft1);
    expect(tradeLinks.some((l) => l.label.includes('Ferry'))).toBe(true);

    world.setDiplomacy(civ1.id, civ2.id, 'war');
    evaluateCitySystems(world);
    const warLinks = computeRouteQueryLinks(world, ft1);
    expect(warLinks.some((l) => l.label.includes('Ferry'))).toBe(false);
  });

  it('R5: Pantheon Deity Aspects, Street Festivals, Mega-Wonder gating/capture, and Snapshot v6 + v5 backward compatibility', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    civ1.era = 2;
    civ1.wood = 500;
    civ1.stone = 500;
    civ1.gold = 500;
    world.faith = 5; // Too low for solar_colossus (needs 24 with discount)

    clearPatch(world, 40, 40, 12, 12, civ1.id, 1);
    expect(world.selectDeityAspect('sun_architect')).toBe(true);
    expect(world.deityAspect).toBe('sun_architect');
    expect(world.deityPerkTier).toBeGreaterThanOrEqual(1);

    // Pre-deduction Faith check: insufficient Faith must NOT deduct wood/stone/gold
    const woodBefore = civ1.wood;
    const stoneBefore = civ1.stone;
    const goldBefore = civ1.gold;
    const failedWonder = world.applyToolToTiles('civ_solar_colossus', [{ x: 42, y: 42 }]);
    expect(failedWonder.appliedCount).toBe(0);
    expect(civ1.wood).toBe(woodBefore);
    expect(civ1.stone).toBe(stoneBefore);
    expect(civ1.gold).toBe(goldBefore);

    // Grant Faith and build Solar Colossus (3x3) with 20% Sun Architect affinity discount
    world.faith = 100;
    const builtWonder = world.applyToolToTiles('civ_solar_colossus', [{ x: 42, y: 42 }]);
    expect(builtWonder.appliedCount).toBe(1);
    expect(builtWonder.faithSpent).toBe(24);
    expect(world.tiles[42][42].structure).toBe('solar_colossus');
    expect(isMultiTilePrimary(world.tiles[42][42])).toBe(true);
    expect(civ1.wonderBuilt).toBe(false);

    // Trigger Street Festival -> spawns parade_float units and sets activeFestivalTimer
    world.faith = 100;
    setStruct(world, 41, 41, 'road', civ1.id, 2);
    expect(world.triggerStreetFestival()).toBe(true);
    expect(world.activeFestivalTimer).toBe(STREET_FESTIVAL_DURATION_TICKS);
    expect(world.faith).toBe(100 - STREET_FESTIVAL_FAITH_COST);
    expect(world.units.some((u) => u.civId === civ1.id && u.role === 'parade_float')).toBe(true);

    // Snapshot v6 round-trip
    const snapV6 = world.toSnapshot();
    expect(snapV6.version).toBe(6);
    const restoredV6 = WorldState.deserialize(JSON.stringify(snapV6));
    expect(restoredV6.deityAspect).toBe('sun_architect');
    expect(restoredV6.activeFestivalTimer).toBe(STREET_FESTIVAL_DURATION_TICKS);
    expect(restoredV6.tiles[42][42].structure).toBe('solar_colossus');

    // Legacy v5 snapshot compatibility (strip all v6 fields)
    const legacyV5 = { ...snapV6, version: 5 } as Record<string, unknown>;
    delete legacyV5.borderConnections;
    delete legacyV5.activeDilemma;
    delete legacyV5.resolvedDilemmaIds;
    delete legacyV5.deityAspect;
    delete legacyV5.festivalTimer;
    delete legacyV5.festivalCooldown;
    const restoredV5 = WorldState.deserialize(JSON.stringify(legacyV5 as unknown as WorldSnapshot));
    expect(restoredV5.tiles.length).toBe(MAP_SIZE);
    expect(Array.isArray(restoredV5.borderConnections)).toBe(true);
    expect(restoredV5.resolvedDilemmaIds).toEqual([]);

    // Rival conquest captures Mega-Wonder intact (all 3x3 cells transfer ownership)
    handleStructureDefeatedInCombat(world, 43, 43, civ2.id, false);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        expect(world.tiles[42 + dy][42 + dx].structure).toBe('solar_colossus');
        expect(world.tiles[42 + dy][42 + dx].ownerCivId).toBe(civ2.id);
      }
    }
  });

  it('Regression (R5): Street Festival yields match computeEconomyBreakdown 1x with faithRateMult & prunes parade_float on end', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.getChosenCiv();
    for (const c of world.civs) {
      if (c.id !== civ1.id) c.isAlive = false;
    }
    civ1.autoBuild = false;
    civ1.era = 2;
    civ1.residents = 12;
    civ1.population = 12;
    civ1.food = 400;
    civ1.wood = 400;
    civ1.stone = 400;
    civ1.gold = 200;
    world.faith = 200;
    world.maxFaith = 1000;
    world.selectDeityAspect('sun_architect'); // faithRateMult > 1

    const cap = civ1.capital!;
    setStruct(world, cap.x + 1, cap.y, 'road', civ1.id, 2);
    setStruct(world, cap.x + 1, cap.y + 1, 'shrine', civ1.id, 2);
    evaluateCitySystems(world);

    expect(world.triggerStreetFestival()).toBe(true);
    expect(world.units.some((u) => u.civId === civ1.id && u.role === 'parade_float')).toBe(true);

    const econ = computeEconomyBreakdown(world, civ1);
    const goldBefore = civ1.gold;
    const faithBefore = world.faith;
    world.stepWorldTick();
    const actualGoldDelta = civ1.gold - goldBefore;
    const actualFaithDelta = world.faith - faithBefore;

    expect(Math.abs(actualGoldDelta - econ.goldPerTick)).toBeLessThan(0.5);
    expect(Math.abs(actualFaithDelta - econ.faithPerTick)).toBeLessThan(0.5);

    // Run until festivalTimer reaches 0 and confirm parade_float units are pruned from world.units
    for (let i = 0; i < STREET_FESTIVAL_DURATION_TICKS; i++) {
      world.stepWorldTick();
    }
    expect(world.activeFestivalTimer).toBe(0);
    // Festival-specific floats prune to 0 when the festival ends (excluding any independent hosted parade event floats).
    expect(
      world.units.filter(
        (u) => u.civId === civ1.id && u.role === 'parade_float' && !u.lineId?.startsWith('parade:')
      ).length
    ).toBe(0);
  });

  it('Regression (R4): setDiplomacy(..., "war") immediately blocks crossCivLabor, ferry TransitLines, in-flight ferry, trader & villager return', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    world.infiniteMana = true;
    clearPatch(world, 0, 0, MAP_SIZE, MAP_SIZE, null, 1);

    civ1.era = 2;
    civ2.era = 2;
    civ1.autoBuild = false;
    civ2.autoBuild = false;
    civ1.relations[civ2.id] = 'trade';
    civ2.relations[civ1.id] = 'trade';

    // Land border road connection for crossCivLabor + trader
    setStruct(world, 10, 10, 'town_hall', civ1.id, 3);
    setStruct(world, 11, 10, 'road', civ1.id, 3);
    setStruct(world, 12, 10, 'road', civ1.id, 3);
    setStruct(world, 13, 10, 'road', civ2.id, 3);
    setStruct(world, 14, 10, 'road', civ2.id, 3);
    setStruct(world, 15, 10, 'town_hall', civ2.id, 3);
    const enemyMarket = setStruct(world, 15, 11, 'market', civ2.id, 3);
    for (let i = 0; i < 4; i++) setStruct(world, 14 + i, 9, 'factory', civ2.id, 3);
    civ1.residents = 50;
    civ1.population = 50;
    civ2.residents = 8;
    civ2.population = 8;

    // Water channel & cross-civ ferry terminals
    clearPatch(world, 20, 20, 12, 3, null, 0);
    const ft1 = setStruct(world, 19, 21, 'ferry_terminal', civ1.id, 3);
    const ft2 = setStruct(world, 32, 21, 'ferry_terminal', civ2.id, 3);
    evaluateCitySystems(world);
    expect(civ1.crossCivLabor?.residentsWorkingAbroad).toBeGreaterThan(0);
    const crossFerryLine = world.transitLines.find((l) => l.mode === 'ferry' && l.from.x === ft1.x && l.to.x === ft2.x);
    expect(crossFerryLine).toBeDefined();

    // Clear starter units so gold delta reflects only our test units, then spawn ferry, trader & returning villager
    world.units = [];
    const ferry = world.spawnUnit({
      role: 'ferry',
      civId: civ1.id,
      x: 31.4,
      y: 21.5,
      tx: 31.5,
      ty: 21.5,
      state: 'move',
      homeX: ft1.x,
      homeY: ft1.y,
      railDestX: ft2.x,
      railDestY: ft2.y,
      carryType: 'none',
      carryAmount: (crossFerryLine?.path?.length ?? 12) - 1,
      hp: 120,
      maxHp: 120,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0.1,
    });
    const trader = world.spawnUnit({
      role: 'trader',
      civId: civ1.id,
      x: enemyMarket.x + 0.4,
      y: enemyMarket.y + 0.5,
      tx: enemyMarket.x + 0.5,
      ty: enemyMarket.y + 0.5,
      state: 'move',
      homeX: 10,
      homeY: 10,
      railDestX: civ2.id,
      carryType: 'none',
      carryAmount: 0,
      hp: 80,
      maxHp: 80,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0.1,
    });
    const returningVillager = world.spawnUnit({
      role: 'villager',
      civId: civ1.id,
      x: ft2.x + 0.5,
      y: ft2.y + 0.5,
      tx: 10.5,
      ty: 10.5,
      state: 'return',
      homeX: 10,
      homeY: 10,
      carryType: 'food',
      carryAmount: 8,
      hp: 75,
      maxHp: 75,
      attack: 5,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0.1,
    });

    // Declare war immediately BEFORE stepWorldTick()
    world.setDiplomacy(civ1.id, civ2.id, 'war');
    expect(civ1.crossCivLabor?.residentsWorkingAbroad).toBe(0);
    expect(world.transitLines.some((l) => l.mode === 'ferry')).toBe(false);

    const goldBeforeWarStep = civ1.gold;
    stepUnitsRealtime(world, 0.25);
    expect(ferry.hp).toBe(0);
    expect(trader.state).toBe('idle');
    expect(civ1.gold).toBe(goldBeforeWarStep);
    expect(Math.hypot(returningVillager.x - ft1.x, returningVillager.y - ft1.y)).toBeGreaterThan(5);
  });

  it('Regression (R1+R2+R4): 0-pop C/I job shortage, ferry demolition cleanup, drawbridge preservation, transitGrid border isolation & priest multi-tile exclusion', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const civ1 = world.civs[0];
    const civ2 = world.civs[1];
    world.civs[2].isAlive = false;
    world.infiniteMana = true;
    clearPatch(world, 0, 0, MAP_SIZE, MAP_SIZE, null, 1);

    civ1.era = 2;
    civ2.era = 2;
    civ1.autoBuild = false;
    civ2.autoBuild = false;
    civ1.relations[civ2.id] = 'neutral';
    civ2.relations[civ1.id] = 'neutral';
    civ1.residents = 0;
    civ1.population = 0;

    // 1) 0-pop C/I emits 'job' when roaded, watered, powered; pop=14 clears it
    setStruct(world, 10, 10, 'town_hall', civ1.id, 3);
    setStruct(world, 11, 10, 'road', civ1.id, 3).waterPipe = true;
    setStruct(world, 10, 11, 'power_plant', civ1.id, 3);
    const market = setStruct(world, 11, 9, 'market', civ1.id, 3);
    evaluateCitySystems(world);
    expect(market.missingUtility).toBe('job');

    civ1.residents = 14;
    civ1.population = 14;
    evaluateCitySystems(world);
    expect(market.missingUtility).toBe('none');

    // 2) Transit coverage border isolation: Civ 1 transit_depot + road must NOT stamp Civ 2's adjacent road
    setStruct(world, 20, 20, 'transit_depot', civ1.id, 3);
    setStruct(world, 21, 20, 'road', civ1.id, 3);
    setStruct(world, 22, 20, 'road', civ1.id, 3);
    const civ2BorderRoad = setStruct(world, 23, 20, 'road', civ2.id, 3);
    evaluateCitySystems(world);
    expect(world.tiles[20][22].transitCoverage).toBeGreaterThan(0);
    expect(civ2BorderRoad.transitCoverage).toBe(0);

    // 3) civ_road preserves existing drawbridge
    clearPatch(world, 30, 30, 5, 3, civ1.id, 1);
    expect(world.applyToolToTiles('civ_canal', [{ x: 32, y: 31 }]).appliedCount).toBe(1);
    expect(world.applyToolToTiles('civ_road', [{ x: 32, y: 31 }]).appliedCount).toBe(1);
    expect(world.tiles[31][32].structure).toBe('drawbridge');
    const reDrag = world.applyToolToTiles('civ_road', [{ x: 31, y: 31 }, { x: 32, y: 31 }, { x: 33, y: 31 }]);
    expect(reDrag.appliedCount).toBe(2);
    expect(world.tiles[31][32].structure).toBe('drawbridge');
    expect(isRoadPassable(world.tiles[31][32])).toBe(true);
    expect(isNavigableWater(world.tiles[31][32])).toBe(true);

    // 4) Orphaned ferry retires when destination terminal is demolished
    clearPatch(world, 40, 40, 12, 3, null, 0);
    const homeFt = setStruct(world, 39, 41, 'ferry_terminal', civ1.id, 3);
    const destFt = setStruct(world, 52, 41, 'ferry_terminal', civ1.id, 3);
    evaluateCitySystems(world);
    const orphanFerry = world.spawnUnit({
      role: 'ferry',
      civId: civ1.id,
      x: 41.5,
      y: 41.5,
      tx: 42.5,
      ty: 41.5,
      state: 'move',
      homeX: homeFt.x,
      homeY: homeFt.y,
      railDestX: destFt.x,
      railDestY: destFt.y,
      carryType: 'none',
      carryAmount: 1,
      hp: 120,
      maxHp: 120,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0.1,
    });
    destFt.structure = 'none';
    destFt.hp = 0;
    stepUnitsRealtime(world, 0.25);
    expect(orphanFerry.hp).toBe(0);

    // 5) Priest conversion excludes multi-tile footprints (cargo_seaport / solar_colossus) & historic tiles
    clearPatch(world, 60, 60, 6, 6, civ2.id, 1);
    clearPatch(world, 60, 59, 6, 1, null, 0);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const cell = setStruct(world, 60 + dx, 60 + dy, 'cargo_seaport', civ2.id, 3);
        cell.multiTileOrigin = { x: 60, y: 60 };
        cell.multiTileSize = { w: 2, h: 2 };
      }
    }
    const histTile = setStruct(world, 63, 60, 'house', civ2.id, 3);
    histTile.historic = true;
    world.spawnUnit({
      role: 'priest',
      civId: civ1.id,
      x: 60.5,
      y: 60.5,
      tx: 60.5,
      ty: 60.5,
      state: 'work',
      homeX: 10,
      homeY: 10,
      carryType: 'lore',
      carryAmount: 0,
      hp: 75,
      maxHp: 75,
      attack: 5,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    stepUnitsRealtime(world, 0.1);
    expect(world.tiles[60][60].ownerCivId).toBe(civ2.id);
    expect(world.tiles[61][61].ownerCivId).toBe(civ2.id);
    expect(histTile.ownerCivId).toBe(civ2.id);
  });
});
