import { WorldState } from '../../../src/sim/engine.ts';
import { createShowcaseMetropolis } from '../../../src/sim/showcaseCity.ts';
import {
  BRIDGE_KIND_ORDER,
  BRIDGE_KIND_DEFS,
  ROAD_STYLE_ORDER,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTilePrimary,
  isRotatableBuildingTool,
} from '../../../src/sim/constants.ts';
import { evaluateCitySystems, findShortestGridPath } from '../../../src/sim/citySystems.ts';
import { findRailRoute } from '../../../src/sim/railRouting.ts';
import { findCarRoute } from '../../../src/sim/trafficSolver.ts';
import { scoreDesirability, readDesirabilityInputs } from '../../../src/sim/desirability.ts';
import { generateOracleReports } from '../../../src/sim/advisors.ts';
import {
  getServiceReach,
  getServiceStrength,
  getStationLoad,
  findServiceGap,
  getServiceLandValueDebtGrid,
} from '../../../src/sim/serviceCapacity.ts';
import { serviceOverlayTint } from '../../../src/render/serviceOverlay.ts';
import {
  MAP_SIZE,
  type BridgeKind,
  type Coord,
  type MapPreset,
  type RoadStyle,
  type ScenarioId,
  type StructureType,
  type Tile,
  type ToolId,
} from '../../../src/types.ts';

export {
  WorldState,
  createShowcaseMetropolis,
  BRIDGE_KIND_ORDER,
  BRIDGE_KIND_DEFS,
  ROAD_STYLE_ORDER,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTilePrimary,
  isRotatableBuildingTool,
  evaluateCitySystems,
  findShortestGridPath,
  findRailRoute,
  findCarRoute,
  scoreDesirability,
  readDesirabilityInputs,
  generateOracleReports,
  getServiceReach,
  getServiceStrength,
  getStationLoad,
  findServiceGap,
  getServiceLandValueDebtGrid,
  serviceOverlayTint,
  MAP_SIZE,
};

/**
 * Create a clean test world on a deterministic flat grass arena centered at (128, 128)
 * owned by civ 1, with infiniteMana configurable.
 */
export function createArenaWorld(opts: {
  preset?: MapPreset;
  seed?: number;
  era?: 1 | 2 | 3;
  infiniteMana?: boolean;
  ox?: number;
  oy?: number;
  w?: number;
  h?: number;
} = {}): WorldState {
  const world = new WorldState(opts.preset ?? 'living_pantheon', opts.seed ?? 2026);
  const chosen = world.getChosenCiv();
  if (opts.era) chosen.era = opts.era;
  world.infiniteMana = opts.infiniteMana ?? true;
  if (world.infiniteMana) {
    chosen.gold = Math.max(chosen.gold, 50_000);
    chosen.wood = Math.max(chosen.wood, 50_000);
    chosen.stone = Math.max(chosen.stone, 50_000);
    chosen.food = Math.max(chosen.food, 50_000);
    world.faith = world.maxFaith;
  }

  const ox = opts.ox ?? 100;
  const oy = opts.oy ?? 100;
  const w = opts.w ?? 56;
  const h = opts.h ?? 56;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      const t = world.tiles[ty]?.[tx];
      if (!t) continue;
      // Preserve capital town hall if inside arena
      if (t.structure === 'town_hall') continue;
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.structureEra = 1;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = world.chosenCivId;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.roadStyle = undefined;
      t.parkStyle = undefined;
      t.diagEdges = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.landfillFill = undefined;
      t.falloutUntil = undefined;
      t.waterContam = undefined;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
      t.onFire = 0;
      t.lavaAge = 0;
      t.blessedTimer = 0;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
      t.underCanal = undefined;
      t.hasOverpass = undefined;
      t.hasRailCrossing = undefined;
      t.tramRouteMask = undefined;
      t.roadDir = undefined;
      t.watered = false;
      t.powered = false;
      t.roadConnected = false;
      t.sewered = false;
      t.sanitationCoverage = false;
      t.recycleCoverage = false;
      t.fireCoverage = false;
      t.safetyCoverage = false;
      t.roadWithin4 = false;
      t.ruinArtifactSeed = undefined;
      t.excavated = undefined;
      t.blightLevel = undefined;
      t.floodTimer = undefined;
      t.stockout = undefined;
      t.historic = undefined;
      t.breached = undefined;
      t.blockaded = undefined;
      t.hasBusStop = undefined;
      t.transferHub = undefined;
      t.hasWaterfall = undefined;
      t.drawbridgeOpen = undefined;
      t.manualStopKind = undefined;
      t.districtId = undefined;
      t.tollFee = undefined;
      t.tollRevenue = undefined;
      t.retailStock = undefined;
      t.builtYear = undefined;
      t.trafficLoad = undefined;
      t.pollution = undefined;
      t.crimeRisk = undefined;
      t.landValue = undefined;
      t.noiseLevel = undefined;
      t.parkingOccupancyPct = undefined;
      t.bottleneckDelaySec = undefined;
      t.dirFlow = undefined;
      t.roadCondition = undefined;
      t.eventSurgeLoad = undefined;
      t.breachedGate = undefined;
      t.missingUtility = undefined;
      t.transitCoverage = undefined;
      t.educationAccess = undefined;
      world.markTileDirty(tx, ty);
    }
  }
  return world;
}

export function createScenarioWorld(scenarioId: ScenarioId, infiniteMana = false): WorldState {
  const world = new WorldState('living_pantheon', 2026);
  world.startScenario(scenarioId);
  world.infiniteMana = infiniteMana;
  return world;
}

export function carveWaterStrip(
  world: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  depth: 'shallow' | 'deep' = 'shallow'
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      t.elevation = 0;
      t.terrain = depth === 'deep' ? 'deep_water' : 'water';
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      world.markTileDirty(x, y);
    }
  }
}

export function raiseMountainStrip(
  world: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  elev: 3 | 4 = 3
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      t.elevation = elev;
      t.terrain = 'mountain';
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      world.markTileDirty(x, y);
    }
  }
}

export function lineCoords(x0: number, y0: number, x1: number, y1: number): Coord[] {
  const out: Coord[] = [];
  let cx = x0;
  let cy = y0;
  out.push({ x: cx, y: cy });
  while (cx !== x1 || cy !== y1) {
    if (cx !== x1) cx += Math.sign(x1 - cx);
    else if (cy !== y1) cy += Math.sign(y1 - cy);
    out.push({ x: cx, y: cy });
  }
  return out;
}

export function rectCoords(x0: number, y0: number, w: number, h: number): Coord[] {
  const out: Coord[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      out.push({ x: x0 + dx, y: y0 + dy });
    }
  }
  return out;
}

export function buildRoadLine(
  world: WorldState,
  start: Coord,
  end: Coord,
  opts: { roadStyle?: RoadStyle; bridgeKind?: BridgeKind; approveTunnel?: boolean; straightLock?: boolean; blockRing?: boolean } = {}
) {
  const plan = world.planCorridor({
    tool: 'civ_road',
    start,
    end,
    roadStyle: opts.roadStyle,
    bridgeKind: opts.bridgeKind,
    straightLock: opts.straightLock,
    blockRing: opts.blockRing,
    autoApproveTunnels: opts.approveTunnel,
  });
  return {
    plan,
    outcome: world.applyCorridorPlan(plan, {
      tool: 'civ_road',
      roadStyle: opts.roadStyle,
      bridgeKind: opts.bridgeKind,
      approveTunnel: opts.approveTunnel,
    }),
  };
}

export function buildRailLine(
  world: WorldState,
  start: Coord,
  end: Coord,
  opts: { bridgeKind?: BridgeKind; approveTunnel?: boolean; straightLock?: boolean; allowDiagonal?: boolean } = {}
) {
  const plan = world.planCorridor({
    tool: 'civ_rail',
    start,
    end,
    bridgeKind: opts.bridgeKind,
    straightLock: opts.straightLock,
    allowDiagonal: opts.allowDiagonal,
    autoApproveTunnels: opts.approveTunnel,
  });
  return {
    plan,
    outcome: world.applyCorridorPlan(plan, {
      tool: 'civ_rail',
      bridgeKind: opts.bridgeKind,
      approveTunnel: opts.approveTunnel,
    }),
  };
}

export function placeTool(world: WorldState, tool: ToolId, coords: Coord[], rot?: 0 | 1 | 2 | 3) {
  if (rot !== undefined) {
    world.activeDecreeRotation = rot;
  }
  return world.applyToolToTiles(tool, coords);
}

export function stepTicks(world: WorldState, count: number): void {
  for (let i = 0; i < count; i++) {
    world.stepWorldTick();
  }
}

export function countStructures(world: WorldState, st: StructureType, civId = world.chosenCivId): number {
  let count = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civId && t.structure === st && isMultiTilePrimary(t)) {
        count++;
      }
    }
  }
  return count;
}

export function countPlaguedTiles(world: WorldState, civId = world.chosenCivId): number {
  let count = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civId && t.plagueTimer > 0) count++;
    }
  }
  return count;
}
