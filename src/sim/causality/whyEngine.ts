/**
 * Interactive "Why?" Causal Drill-Down Engine.
 *
 * Pure, deterministic, read-only diagnostics over `WorldState`. Never calls `Math.random()` and never mutates
 * world state (never triggers `evaluateCitySystems`). Reuses cached/latest simulation reports and spatial helpers
 * to build concrete cause-and-effect chains with actionable `[Focus]`, `[Fix]`, and `[Overlay]` links.
 */
import type {
  Civilization,
  Coord,
  OverlayMode,
  StructureType,
  Tile,
  ToolId,
} from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';
import type { WorldState } from '../engine.ts';
import {
  CONGESTED_TRAFFIC_LOAD,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTilePrimary,
} from '../constants.ts';
import {
  getCachedCitySystems,
  getLatestCitySystemsReport,
  type CitySystemsReport,
} from '../citySystems.ts';
import { computeEconomyBreakdown, type EconomyBreakdown } from '../civAi.ts';
import { fundingPct } from '../budget.ts';
import { getLastFundingCost } from '../budgetSystem.ts';
import { formatGridStatusLabel, formatWaterStatusLabel } from '../gridCrises.ts';
import { computeHappiness, getCachedHappiness, type HappinessNeed, type HappinessReport } from '../happiness.ts';
import { isRoadPassable } from '../maritime.ts';
import { findDeadEnds, findDisconnectedBuildings } from '../networkDiagnostics.ts';
import { formatSeasonalUtilityNote, getSeasonalModifiers, hydroSeasonFactor } from '../seasons.ts';
import { PILED_TRASH_LOAD, isProblemTile, worstProblemSpot } from '../problemSpots.ts';
import { locateSmartFixTarget } from '../smartFixTarget.ts';
import { recommendSmartToolForTile } from '../smartTools.ts';
import { causeTitle, diagnoseTraffic } from '../trafficDiagnosis.ts';
import { isPowerSourceType, isWasteSiteType, isWaterSourceType } from '../utilities/common.ts';
import { gasPlantsFueled } from '../utilities/power.ts';
import { intakeContamination, isPumpContaminated } from '../utilities/water.ts';
import { isVacant, vacantBuildingNotice } from '../vacancy.ts';

export type WhyMetricId =
  | 'power'
  | 'water'
  | 'food'
  | 'wood'
  | 'stone'
  | 'gold'
  | 'faith'
  | 'population'
  | 'housing'
  | 'happiness'
  | 'traffic'
  | 'pollution'
  | 'crime'
  | 'health'
  | 'fire'
  | 'waste';

export type CausalSeverity = 'ok' | 'warn' | 'critical';
export type CausalStatus = 'healthy' | 'strained' | 'critical';

export interface CausalStep {
  id: string;
  severity: CausalSeverity;
  headline: string;
  detail: string;
  metricDelta?: string;
  focusCoord?: Coord;
  fixTool?: ToolId;
  fixLabel?: string;
  overlay?: OverlayMode;
}

export interface CausalChain {
  subject: string;
  summary: string;
  status: CausalStatus;
  steps: CausalStep[];
}

export interface WhyMetricMeta {
  id: WhyMetricId;
  label: string;
  icon: string;
  defaultOverlay?: OverlayMode;
}

export const WHY_METRIC_IDS: readonly WhyMetricId[] = [
  'power',
  'water',
  'food',
  'wood',
  'stone',
  'gold',
  'faith',
  'population',
  'housing',
  'happiness',
  'traffic',
  'pollution',
  'crime',
  'health',
  'fire',
  'waste',
];

export const WHY_METRIC_META: Readonly<Record<WhyMetricId, WhyMetricMeta>> = {
  power: { id: 'power', label: 'Power Grid', icon: '⚡', defaultOverlay: 'utilities' },
  water: { id: 'water', label: 'Water & Sewage', icon: '💧', defaultOverlay: 'utilities' },
  food: { id: 'food', label: 'Food Supply', icon: '🌾', defaultOverlay: 'fertility' },
  wood: { id: 'wood', label: 'Timber & Wood', icon: '🪵', defaultOverlay: 'resources' },
  stone: { id: 'stone', label: 'Stone & Quarries', icon: '🪨', defaultOverlay: 'resources' },
  gold: { id: 'gold', label: 'Treasury & Gold', icon: '🪙', defaultOverlay: 'trade' },
  faith: { id: 'faith', label: 'Divine Faith', icon: '✨', defaultOverlay: 'faith' },
  population: { id: 'population', label: 'Population Growth', icon: '👥', defaultOverlay: 'zoning' },
  housing: { id: 'housing', label: 'Housing & Homes', icon: '🏠', defaultOverlay: 'zoning' },
  happiness: { id: 'happiness', label: 'Citizen Happiness', icon: '🙂', defaultOverlay: 'land_value' },
  traffic: { id: 'traffic', label: 'Traffic & Transit', icon: '🚗', defaultOverlay: 'traffic' },
  pollution: { id: 'pollution', label: 'Air Quality & Smog', icon: '🌫️', defaultOverlay: 'threats' },
  crime: { id: 'crime', label: 'Safety & Crime', icon: '🚓', defaultOverlay: 'services' },
  health: { id: 'health', label: 'Public Health', icon: '🏥', defaultOverlay: 'services' },
  fire: { id: 'fire', label: 'Fire Protection', icon: '🚒', defaultOverlay: 'services' },
  waste: { id: 'waste', label: 'Sanitation & Waste', icon: '🗑️', defaultOverlay: 'utilities' },
};

const POLLUTING_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'factory',
  'power_plant',
  'gas_plant',
  'incinerator',
  'landfill',
  'refinery',
  'steel_mill',
  'auto_plant',
  'coal_mine',
  'oil_derrick',
  'forge',
  'sewage_outfall',
]);

const NON_ROAD_BUILDINGS: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'road',
  'bridge',
  'roundabout',
  'ruins',
  'wall',
  'aqueduct',
  'canal',
  'canal_footbridge',
  'park',
  'quay',
  'pedestrian_street',
  'rail_track',
  'rail_bridge',
  'sea_fort',
  'lighthouse',
  'seawall',
  'flood_dam',
  'offshore_wind',
]);

const ORTHO: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function structureLabel(st: StructureType): string {
  return STRUCTURE_DEFS[st]?.label ?? String(st).replace(/_/g, ' ');
}

function fmt1(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function fmtSigned(v: number, suffix = '/t'): string {
  if (!Number.isFinite(v)) return `0${suffix}`;
  const r = Math.round(v * 10) / 10;
  const sign = r > 0 ? '+' : '';
  return `${sign}${Number.isInteger(r) ? String(r) : r.toFixed(1)}${suffix}`;
}

function coordLabel(c: Coord): string {
  return `(${c.x}, ${c.y})`;
}

function getReadOnlySystems(state: WorldState, civ: Civilization): CitySystemsReport | undefined {
  return getCachedCitySystems(state, civ.id) ?? getLatestCitySystemsReport(state, civ.id);
}

/**
 * Pure read-only fallback report used only when neither `getCachedCitySystems` nor `getLatestCitySystemsReport`
 * has an entry (e.g., before the first simulation tick), so `computeEconomyBreakdown` never invokes
 * `evaluateCitySystems(state)` and never mutates world state.
 */
function buildFallbackSystemsReport(state: WorldState, civ: Civilization, scan: CivTileScan): CitySystemsReport {
  const totalBuildings = Math.max(1, scan.buildingCount);
  const poweredPct = scan.buildingCount > 0 ? Math.round(((scan.buildingCount - scan.unpoweredSpots.length) / totalBuildings) * 100) : 100;
  const wateredPct = scan.buildingCount > 0 ? Math.round(((scan.buildingCount - scan.unwateredSpots.length) / totalBuildings) * 100) : 100;
  const avgTraffic = scan.roadCount > 0 ? Math.round(scan.trafficSum / scan.roadCount) : 0;
  const avgPollution = scan.buildingCount > 0 ? Math.round(scan.pollutionSum / totalBuildings) : 0;
  const avgCrime = scan.buildingCount > 0 ? Math.round(scan.crimeSum / totalBuildings) : 0;
  const avgWaste = scan.buildingCount > 0 ? Math.round(scan.wasteSum / totalBuildings) : 0;
  const avgLandValue = scan.buildingCount > 0 ? Math.round(scan.landValueSum / totalBuildings) : 45;
  const servicePct = scan.buildingCount > 0 ? Math.round((scan.serviceCoveredCount / totalBuildings) * 100) : 100;
  const transitPct = scan.buildingCount > 0 ? Math.round((scan.transitCoveredCount / totalBuildings) * 100) : 0;

  return {
    civId: civ.id,
    workforce: Math.max(0, Math.round(civ.population * 0.6)),
    jobsAvailable: scan.commercialCount * 10 + scan.industrialCount * 12,
    comJobs: scan.commercialCount * 10,
    indJobs: scan.industrialCount * 12,
    employmentPct: 100,
    staffingMult: 1,
    goodsProduced: scan.industrialCount * 8,
    goodsDemanded: scan.commercialCount * 6,
    supplyChainPct: 100,
    retailMult: 1,
    roadTiles: scan.roadCount,
    connectedRoadPct: scan.roadCount > 0 ? Math.round((scan.connectedRoadCount / scan.roadCount) * 100) : 100,
    avgTraffic,
    congestedRoads: scan.congestedRoads.length,
    poweredPct,
    wateredPct,
    unroadedBuildings: scan.unroadedSpots.length,
    unwateredBuildings: scan.unwateredSpots.length,
    unpoweredBuildings: scan.unpoweredSpots.length,
    joblessBuildings: scan.joblessSpots.length,
    waterStageActive: civ.era >= 2 || civ.population >= 40,
    powerStageActive: civ.era >= 2 || civ.population >= 60,
    powerDemand: civ.utilityLedger?.power.demandMw,
    powerCapacity: civ.utilityLedger?.power.supplyMw,
    powerLoadPct:
      civ.utilityLedger && civ.utilityLedger.power.supplyMw > 0
        ? Math.round((civ.utilityLedger.power.demandMw / civ.utilityLedger.power.supplyMw) * 100)
        : undefined,
    avgLandValue,
    avgPollution,
    transitPct,
    transitLinesCount: (state.transitLines ?? []).filter((l) => l.civId === civ.id).length,
    servicePct,
    avgWaste,
    avgCrime,
    educationLevel: civ.educationLevel ?? 0,
    officeCount: 0,
    districtCount: (state.districts ?? []).filter((d) => d.civId === civ.id).length,
    rushHourPhase: 'midday_freight',
    rushHourLabel: 'Midday',
    foodConsumedPerTick: Math.round(civ.population * 0.12 * 10) / 10,
    taxGoldPerTick: 0,
    ordinanceUpkeepPerTick: 0,
    sectors: [],
    demographics: civ.demographics,
    migration: civ.migration,
    tourism: civ.tourism,
    educationReport: civ.educationReport,
  };
}

interface CivTileScan {
  buildingCount: number;
  roadCount: number;
  connectedRoadCount: number;
  residentialCount: number;
  commercialCount: number;
  industrialCount: number;
  serviceCoveredCount: number;
  fireCoveredCount: number;
  policeCoveredCount: number;
  transitCoveredCount: number;
  trafficSum: number;
  pollutionSum: number;
  crimeSum: number;
  wasteSum: number;
  landValueSum: number;

  powerPlants: Tile[];
  coalPlants: Tile[];
  gasPlants: Tile[];
  coalMines: Tile[];
  oilDerricks: Tile[];
  refineries: Tile[];
  waterSources: Tile[];
  contaminatedPumps: Tile[];
  waterTowers: Tile[];
  sewageSites: Tile[];
  wasteSites: Tile[];
  fullLandfills: Tile[];
  farms: Tile[];
  granaries: Tile[];
  lumberCamps: Tile[];
  mines: Tile[];
  shrines: Tile[];
  hospitals: Tile[];
  fireStations: Tile[];
  policeStations: Tile[];
  parks: Tile[];

  unpoweredSpots: Coord[];
  unwateredSpots: Coord[];
  unroadedSpots: Coord[];
  joblessSpots: Coord[];
  plagueSpots: Coord[];
  trashSpots: Coord[];
  fireSpots: Coord[];
  crimeSpots: Coord[];
  pollutedSpots: Coord[];
  congestedRoads: Tile[];
  vacantBuildings: Tile[];
  stockoutBuildings: Tile[];
  pollutedHomes: Tile[];
  unpoweredHomes: Coord[];
  unwateredHomes: Coord[];
  unroadedHomes: Coord[];
  uncoveredFireBuildings: Coord[];
}

function isPrimaryBuilding(t: Tile): boolean {
  if (t.structure === 'none' || t.structure === 'ruins') return false;
  if (t.multiTileOrigin && !isMultiTilePrimary(t)) return false;
  return true;
}

function needsRoadAccess(st: StructureType): boolean {
  return !NON_ROAD_BUILDINGS.has(st) && !isRoadPassable({ structure: st } as Tile);
}

/** Checks whether a tile's footprint touches any passable road tile (and whether that road is network-connected). */
function footprintRoadLink(tiles: readonly (readonly Tile[])[], t: Tile): { touchesRoad: boolean; connected: boolean } {
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const { w, h } = getMultiTileSize(t);
  let touchesRoad = false;
  let connected = false;
  for (let y = oy - 1; y <= oy + h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = ox - 1; x <= ox + w; x++) {
      const inside = x >= ox && x < ox + w && y >= oy && y < oy + h;
      if (!inside && (x < ox || x >= ox + w) && (y < oy || y >= oy + h)) continue;
      const nb = row[x];
      if (!nb) continue;
      if (!inside && isRoadPassable(nb)) {
        touchesRoad = true;
        if (nb.roadConnected !== false) connected = true;
      }
    }
  }
  return { touchesRoad, connected };
}

function isBuildingRoadDisconnected(tiles: readonly (readonly Tile[])[], t: Tile): boolean {
  if (!needsRoadAccess(t.structure)) return false;
  if (t.missingUtility === 'road') return true;
  if (t.roadConnected === false) return true;
  const link = footprintRoadLink(tiles, t);
  if (!link.touchesRoad) return true;
  return false;
}

/**
 * Bounded BFS over passable road/pedestrian tiles checking if `a` and `b` share a continuous road link.
 * Deterministic and allocation-light; never mutates tiles.
 */
function areBuildingsRoadLinked(tiles: readonly (readonly Tile[])[], a: Tile, b: Tile): boolean {
  const startRoads: number[] = [];
  const targetRoads = new Set<number>();

  const collectAdjacentRoads = (t: Tile, into: (idx: number) => void): void => {
    const ox = t.multiTileOrigin?.x ?? t.x;
    const oy = t.multiTileOrigin?.y ?? t.y;
    const { w, h } = getMultiTileSize(t);
    for (let y = oy - 1; y <= oy + h; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = ox - 1; x <= ox + w; x++) {
        const inside = x >= ox && x < ox + w && y >= oy && y < oy + h;
        if (inside) continue;
        if ((x < ox || x >= ox + w) && (y < oy || y >= oy + h)) continue;
        const nb = row[x];
        if (nb && isRoadPassable(nb)) into(y * MAP_SIZE + x);
      }
    }
  };

  collectAdjacentRoads(a, (idx) => startRoads.push(idx));
  if (startRoads.length === 0) return false;
  collectAdjacentRoads(b, (idx) => targetRoads.add(idx));
  if (targetRoads.size === 0) return false;

  const seen = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const queue: number[] = [];
  for (const s of startRoads) {
    if (targetRoads.has(s)) return true;
    if (!seen[s]) {
      seen[s] = 1;
      queue.push(s);
    }
  }
  const MAX_VISITS = 8192;
  for (let head = 0; head < queue.length && head < MAX_VISITS; head++) {
    const cur = queue[head];
    const cx = cur % MAP_SIZE;
    const cy = (cur - cx) / MAP_SIZE;
    for (const [dx, dy] of ORTHO) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (seen[ni]) continue;
      const nt = tiles[ny]?.[nx];
      if (!nt || !isRoadPassable(nt)) continue;
      if (targetRoads.has(ni)) return true;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  return false;
}

function scanCivTiles(state: WorldState, civId: number): CivTileScan {
  const scan: CivTileScan = {
    buildingCount: 0,
    roadCount: 0,
    connectedRoadCount: 0,
    residentialCount: 0,
    commercialCount: 0,
    industrialCount: 0,
    serviceCoveredCount: 0,
    fireCoveredCount: 0,
    policeCoveredCount: 0,
    transitCoveredCount: 0,
    trafficSum: 0,
    pollutionSum: 0,
    crimeSum: 0,
    wasteSum: 0,
    landValueSum: 0,
    powerPlants: [],
    coalPlants: [],
    gasPlants: [],
    coalMines: [],
    oilDerricks: [],
    refineries: [],
    waterSources: [],
    contaminatedPumps: [],
    waterTowers: [],
    sewageSites: [],
    wasteSites: [],
    fullLandfills: [],
    farms: [],
    granaries: [],
    lumberCamps: [],
    mines: [],
    shrines: [],
    hospitals: [],
    fireStations: [],
    policeStations: [],
    parks: [],
    unpoweredSpots: [],
    unwateredSpots: [],
    unroadedSpots: [],
    joblessSpots: [],
    plagueSpots: [],
    trashSpots: [],
    fireSpots: [],
    crimeSpots: [],
    pollutedSpots: [],
    congestedRoads: [],
    vacantBuildings: [],
    stockoutBuildings: [],
    pollutedHomes: [],
    unpoweredHomes: [],
    unwateredHomes: [],
    unroadedHomes: [],
    uncoveredFireBuildings: [],
  };

  const tiles = state.tiles;
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civId) continue;

      if (t.onFire > 0) scan.fireSpots.push({ x, y });
      if (isProblemTile(t, 'plague')) scan.plagueSpots.push({ x, y });
      if (isProblemTile(t, 'trash')) scan.trashSpots.push({ x, y });

      if (isRoadPassable(t)) {
        scan.roadCount++;
        if (t.roadConnected) scan.connectedRoadCount++;
        const load = t.trafficLoad ?? 0;
        scan.trafficSum += load;
        if (load >= CONGESTED_TRAFFIC_LOAD) scan.congestedRoads.push(t);
      }

      if (!isPrimaryBuilding(t)) continue;

      const st = t.structure;
      const isRoad = isRoadPassable(t) || st === 'pedestrian_street' || st === 'rail_track' || st === 'rail_bridge';
      if (!isRoad) {
        scan.buildingCount++;
        scan.pollutionSum += t.pollution ?? 0;
        scan.crimeSum += t.crimeRisk ?? 0;
        scan.wasteSum += t.wasteLoad ?? 0;
        scan.landValueSum += t.landValue ?? 45;
        if (t.fireCoverage || t.safetyCoverage) scan.serviceCoveredCount++;
        if (t.fireCoverage) scan.fireCoveredCount++;
        else if (t.buildProgress >= 80 && st !== 'park' && st !== 'wall' && st !== 'aqueduct') {
          scan.uncoveredFireBuildings.push({ x, y });
        }
        if (t.safetyCoverage) scan.policeCoveredCount++;
        if ((t.transitCoverage ?? 0) >= 30) scan.transitCoveredCount++;
      }

      const zCat = getStructureZoneCategory(st);
      if (zCat === 'mixed') {
        scan.residentialCount++;
        scan.commercialCount++;
      } else if (zCat === 'residential') scan.residentialCount++;
      else if (zCat === 'commercial') scan.commercialCount++;
      else if (zCat === 'industrial') scan.industrialCount++;

      if (isPowerSourceType(st)) {
        scan.powerPlants.push(t);
        if (st === 'power_plant') scan.coalPlants.push(t);
        if (st === 'gas_plant') scan.gasPlants.push(t);
      }
      if (st === 'coal_mine') scan.coalMines.push(t);
      if (st === 'oil_derrick') scan.oilDerricks.push(t);
      if (st === 'refinery') scan.refineries.push(t);
      if (isWaterSourceType(st)) {
        scan.waterSources.push(t);
        if (st === 'water_tower') scan.waterTowers.push(t);
        if (isPumpContaminated(state, t)) scan.contaminatedPumps.push(t);
      }
      if (st === 'sewage_outfall' || st === 'sewage_plant') scan.sewageSites.push(t);
      if (isWasteSiteType(st)) {
        scan.wasteSites.push(t);
        if (st === 'landfill' && (t.landfillFill ?? 0) >= 85) scan.fullLandfills.push(t);
      }
      if (st === 'farm') scan.farms.push(t);
      if (st === 'granary') scan.granaries.push(t);
      if (st === 'lumber_camp') scan.lumberCamps.push(t);
      if (st === 'mine') scan.mines.push(t);
      if (st === 'shrine' || st === 'cathedral' || st === 'wonder') scan.shrines.push(t);
      if (st === 'hospital') scan.hospitals.push(t);
      if (st === 'fire_station') scan.fireStations.push(t);
      if (st === 'police_station') scan.policeStations.push(t);
      if (st === 'park' || st === 'botanical_dome') scan.parks.push(t);

      if (t.missingUtility === 'power' || (t.powered === false && needsRoadAccess(st))) {
        scan.unpoweredSpots.push({ x, y });
        if (zCat === 'residential' || zCat === 'mixed') scan.unpoweredHomes.push({ x, y });
      }
      if (t.missingUtility === 'water' || (t.watered === false && needsRoadAccess(st))) {
        scan.unwateredSpots.push({ x, y });
        if (zCat === 'residential' || zCat === 'mixed') scan.unwateredHomes.push({ x, y });
      }
      if (t.missingUtility === 'road') {
        scan.unroadedSpots.push({ x, y });
        if (zCat === 'residential' || zCat === 'mixed') scan.unroadedHomes.push({ x, y });
      }
      if (t.missingUtility === 'job') scan.joblessSpots.push({ x, y });
      if ((t.crimeRisk ?? 0) >= 55 && !isRoad) scan.crimeSpots.push({ x, y });
      if ((t.pollution ?? 0) >= 45 && !isRoad) {
        scan.pollutedSpots.push({ x, y });
        if (zCat === 'residential' || zCat === 'mixed') scan.pollutedHomes.push(t);
      }
      if (isVacant(t)) scan.vacantBuildings.push(t);
      if (t.stockout) scan.stockoutBuildings.push(t);
    }
  }

  return scan;
}

function findNearestMatchingTile(
  tiles: readonly (readonly Tile[])[],
  tx: number,
  ty: number,
  radius: number,
  predicate: (t: Tile) => boolean
): Tile | null {
  let best: Tile | null = null;
  let bestDistSq = Infinity;
  const y0 = Math.max(0, ty - radius);
  const y1 = Math.min(tiles.length - 1, ty + radius);
  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    if (!row) continue;
    const x0 = Math.max(0, tx - radius);
    const x1 = Math.min(row.length - 1, tx + radius);
    for (let x = x0; x <= x1; x++) {
      if (x === tx && y === ty) continue;
      const t = row[x];
      if (!t || !predicate(t)) continue;
      const d2 = (x - tx) ** 2 + (y - ty) ** 2;
      if (d2 < bestDistSq || (d2 === bestDistSq && best && (y < best.y || (y === best.y && x < best.x)))) {
        bestDistSq = d2;
        best = t;
      }
    }
  }
  return best;
}

function computeStatusFromSteps(steps: readonly CausalStep[]): CausalStatus {
  if (steps.some((s) => s.severity === 'critical')) return 'critical';
  if (steps.some((s) => s.severity === 'warn')) return 'strained';
  return 'healthy';
}

function getSafeEconomy(state: WorldState, civ: Civilization, sys: CitySystemsReport): EconomyBreakdown {
  // Always pass a non-undefined `sys` so computeEconomyBreakdown NEVER calls evaluateCitySystems(state).
  return computeEconomyBreakdown(state, civ, sys);
}

function getReadOnlyHappiness(state: WorldState, civ: Civilization, sys: CitySystemsReport): HappinessReport {
  return getCachedHappiness(state, civ.id) ?? computeHappiness(state, civ, sys);
}

// ============================================================================
// Metric Diagnostics
// ============================================================================

function diagnosePower(state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const ledger = civ.utilityLedger?.power;
  const supplyMw = ledger?.supplyMw ?? sys.powerCapacity ?? 0;
  const demandMw = ledger?.demandMw ?? sys.powerDemand ?? 0;
  const peak = civ.utilityPeakReport;
  const unpoweredCount = Math.max(scan.unpoweredSpots.length, sys.unpoweredBuildings ?? 0);
  const ratioPct = demandMw > 0 ? Math.round(((supplyMw - demandMw) / demandMw) * 100) : supplyMw > 0 ? 100 : 0;
  const steps: CausalStep[] = [];

  // Step 1: Top-level symptom / grid balance
  if (demandMw > 0 && supplyMw < demandMw) {
    const shortPct = Math.round(((demandMw - supplyMw) / demandMw) * 100);
    steps.push({
      id: 'power-balance',
      severity: shortPct >= 15 || peak?.gridStatus === 'grid_blackout' || peak?.gridStatus === 'rolling_brownouts' ? 'critical' : 'warn',
      headline: `Power short -${shortPct}%`,
      detail: `Grid delivers ${fmt1(supplyMw)} MW against ${fmt1(demandMw)} MW demand (${formatGridStatusLabel(peak?.gridStatus ?? 'rolling_brownouts')}).`,
      metricDelta: `-${fmt1(demandMw - supplyMw)} MW`,
      fixTool: 'civ_power',
      fixLabel: 'Add Power',
      overlay: 'utilities',
    });
  } else if (unpoweredCount > 0) {
    const spot = worstProblemSpot(scan.unpoweredSpots);
    steps.push({
      id: 'power-grid-gap',
      severity: unpoweredCount >= 6 ? 'critical' : 'warn',
      headline: `${unpoweredCount} building${unpoweredCount === 1 ? '' : 's'} without power`,
      detail:
        supplyMw >= demandMw && demandMw > 0
          ? `Generation (${fmt1(supplyMw)} MW) exceeds demand (${fmt1(demandMw)} MW), so the blackout is a local grid reach or road-conduit gap.`
          : `Buildings are dark and losing output because no powered street or substation reaches them.`,
      metricDelta: `${sys.poweredPct}% powered`,
      focusCoord: spot,
      fixTool: supplyMw >= demandMw && civ.era >= 2 ? 'civ_substation' : 'civ_power',
      fixLabel: supplyMw >= demandMw && civ.era >= 2 ? 'Build Substation' : 'Add Power',
      overlay: 'utilities',
    });
  }

  // Step 2: Check disconnected power plants (root cause!)
  const disconnectedPlants = scan.powerPlants.filter((p) => isBuildingRoadDisconnected(state.tiles, p));
  if (disconnectedPlants.length > 0) {
    const plant = disconnectedPlants[0];
    const coalMineIdx = scan.coalMines.length > 0 ? 1 : 0;
    const isCoal = plant.structure === 'power_plant';
    steps.push({
      id: `power-plant-road-${plant.x}-${plant.y}`,
      severity: 'critical',
      headline:
        isCoal && coalMineIdx > 0
          ? `Coal Power Plant at ${coordLabel(plant)} has no road link to Coal Mine #${coalMineIdx}`
          : `${structureLabel(plant.structure)} at ${coordLabel(plant)} is disconnected from roads`,
      detail:
        isCoal && coalMineIdx > 0
          ? `Without a street connection, this plant cannot feed power down the road network or receive the +12% domestic coal boost from Coal Mine #${coalMineIdx} at ${coordLabel(scan.coalMines[0])}.`
          : `Power distributes along connected streets. Connect this generator to your main road network to energize surrounding blocks.`,
      focusCoord: { x: plant.x, y: plant.y },
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  } else if (scan.coalPlants.length > 0 && scan.coalMines.length > 0) {
    // Check if a coal plant and coal mine exist on separate road components (or mine is road-disconnected)
    let brokenPair: { plant: Tile; mine: Tile; mineNum: number; mineDisconnected: boolean } | null = null;
    for (const plant of scan.coalPlants) {
      let anyLinked = false;
      for (let i = 0; i < scan.coalMines.length; i++) {
        if (areBuildingsRoadLinked(state.tiles, plant, scan.coalMines[i])) {
          anyLinked = true;
          break;
        }
      }
      if (!anyLinked) {
        // Prefer reporting a disconnected mine if one exists, else Mine #1
        let pickIdx = 0;
        for (let i = 0; i < scan.coalMines.length; i++) {
          if (isBuildingRoadDisconnected(state.tiles, scan.coalMines[i])) {
            pickIdx = i;
            break;
          }
        }
        const m = scan.coalMines[pickIdx];
        brokenPair = { plant, mine: m, mineNum: pickIdx + 1, mineDisconnected: isBuildingRoadDisconnected(state.tiles, m) };
        break;
      }
    }
    if (!brokenPair) {
      // Even if one coal mine is linked, flag any additional disconnected coal mine
      for (let i = 0; i < scan.coalMines.length; i++) {
        const m = scan.coalMines[i];
        if (isBuildingRoadDisconnected(state.tiles, m)) {
          brokenPair = { plant: scan.coalPlants[0], mine: m, mineNum: i + 1, mineDisconnected: true };
          break;
        }
      }
    }
    if (brokenPair) {
      steps.push({
        id: `power-coal-link-${brokenPair.plant.x}-${brokenPair.plant.y}-${brokenPair.mineNum}`,
        severity: supplyMw < demandMw || unpoweredCount > 0 ? 'critical' : 'warn',
        headline: `Coal Power Plant at ${coordLabel(brokenPair.plant)} has no road link to Coal Mine #${brokenPair.mineNum}`,
        detail: brokenPair.mineDisconnected
          ? `Coal Mine #${brokenPair.mineNum} at ${coordLabel(brokenPair.mine)} is isolated from the road grid, blocking domestic coal supply (+12% MW efficiency).`
          : `No continuous road links Coal Power Plant ${coordLabel(brokenPair.plant)} to Coal Mine #${brokenPair.mineNum} at ${coordLabel(brokenPair.mine)}.`,
        metricDelta: '-12% coal bonus',
        focusCoord: brokenPair.mineDisconnected
          ? { x: brokenPair.mine.x, y: brokenPair.mine.y }
          : { x: brokenPair.plant.x, y: brokenPair.plant.y },
        fixTool: 'civ_road',
        fixLabel: 'Link Road',
        overlay: 'network_gaps',
      });
    }
  }

  // Step 3: Unfueled gas plants or disconnected oil derricks
  if (scan.gasPlants.length > 0) {
    const fueled = gasPlantsFueled(state, civ);
    const unfueled = Math.max(0, scan.gasPlants.length - fueled);
    if (unfueled > 0) {
      const gp = scan.gasPlants[scan.gasPlants.length - 1];
      steps.push({
        id: 'power-gas-unfueled',
        severity: 'critical',
        headline: `${unfueled} Gas Power Plant${unfueled === 1 ? '' : 's'} offline for lack of fuel`,
        detail: `Treasury gold (${Math.floor(civ.gold)}) and oil stock (${Math.floor(civ.oil ?? 0)}t) cannot cover gas turbine fuel bills this tick.`,
        focusCoord: { x: gp.x, y: gp.y },
        fixTool: 'civ_oil_derrick',
        fixLabel: 'Pump Oil / Cut Costs',
        overlay: 'resources',
      });
    }
  }
  const disconnectedDerrick = scan.oilDerricks.find((d) => isBuildingRoadDisconnected(state.tiles, d));
  if (disconnectedDerrick && scan.gasPlants.length > 0) {
    steps.push({
      id: `power-oil-link-${disconnectedDerrick.x}-${disconnectedDerrick.y}`,
      severity: 'warn',
      headline: `Oil Derrick at ${coordLabel(disconnectedDerrick)} has no road link`,
      detail: `Connect the Oil Derrick to roads so domestic fuel can offset Gas Power Plant operating costs.`,
      focusCoord: { x: disconnectedDerrick.x, y: disconnectedDerrick.y },
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }

  // Step 4: Unpowered building cluster focus (when supply is short and we haven't added a spot step yet)
  if (unpoweredCount > 0 && !steps.some((s) => s.id === 'power-grid-gap')) {
    const spot = worstProblemSpot(scan.unpoweredSpots);
    if (spot) {
      steps.push({
        id: 'power-dark-cluster',
        severity: 'warn',
        headline: `Worst unpowered cluster around ${coordLabel(spot)}`,
        detail: `${unpoweredCount} building${unpoweredCount === 1 ? '' : 's'} currently lack electricity in this sector.`,
        focusCoord: spot,
        fixTool: 'civ_power',
        fixLabel: 'Add Power',
        overlay: 'utilities',
      });
    }
  }

  // Step 5: Budget / seasonal / night strain
  const utilBudget = civ.budget?.utilities ?? 100;
  if (utilBudget < 95 && (supplyMw < demandMw || unpoweredCount > 0)) {
    steps.push({
      id: 'power-budget-low',
      severity: 'warn',
      headline: `Utilities department funded at ${utilBudget}%`,
      detail: `Underfunding Utilities reduces generator MW output across every power plant.`,
      metricDelta: `${utilBudget}% budget`,
      overlay: 'utilities',
    });
  }
  if (peak && peak.gridStatus !== 'nominal' && steps.length === 0) {
    steps.push({
      id: 'power-peak-strain',
      severity: peak.gridStatus === 'peaking_strain' ? 'warn' : 'critical',
      headline: `Peak load stress (${formatGridStatusLabel(peak.gridStatus)})`,
      detail: `Grid load reached ${peak.powerLoadPct}% during ${state.season} (${sys.rushHourLabel}). Substations or Battery Parks smooth peak surges.`,
      metricDelta: `${peak.powerLoadPct}% load`,
      fixTool: civ.era >= 3 ? 'civ_battery_park' : 'civ_substation',
      fixLabel: civ.era >= 3 ? 'Build Battery Park' : 'Build Substation',
      overlay: 'utilities',
    });
  }

  // Seasonal demand & renewable generation factor
  const seasonMods = getSeasonalModifiers(state.season);
  const hydroMult = hydroSeasonFactor(state.season);
  if (
    (supplyMw < demandMw || unpoweredCount > 0 || (peak !== undefined && peak.gridStatus !== 'nominal')) &&
    (seasonMods.powerDemandMult > 1.0 || hydroMult !== 1.0)
  ) {
    const demandPctShift = Math.round((seasonMods.powerDemandMult - 1) * 100);
    const hydroPctShift = Math.round((hydroMult - 1) * 100);
    const headline =
      state.season === 'Winter'
        ? 'Winter freeze strains the power grid'
        : state.season === 'Summer'
          ? 'Summer heat strains the power grid'
          : state.season === 'Autumn'
            ? 'Autumn demand lifts power load'
            : 'Spring snowmelt boosts hydro output';
    const detail =
      state.season === 'Winter'
        ? `Winter brings +${demandPctShift}% heating demand while Solar drops -35%, Wind climbs +20%, and Hydro shifts ${hydroPctShift}%.`
        : state.season === 'Summer'
          ? `Summer brings +${demandPctShift}% cooling demand while Wind and Hydro both drop ${Math.abs(hydroPctShift)}%.`
          : state.season === 'Autumn'
            ? `Autumn adds +${demandPctShift}% power demand with nominal renewable output.`
            : `Spring snowmelt boosts hydro dams +${hydroPctShift}% with normal grid demand.`;
    steps.push({
      id: 'power-seasonal-factor',
      severity: supplyMw < demandMw ? 'warn' : 'ok',
      headline,
      detail,
      metricDelta: demandPctShift > 0 ? `+${demandPctShift}% demand` : `${hydroPctShift >= 0 ? '+' : ''}${hydroPctShift}% hydro`,
      overlay: 'utilities',
    });
  }

  // Healthy state
  if (steps.length === 0) {
    const topSources = (ledger?.sources ?? [])
      .slice()
      .sort((a, b) => b.output - a.output || a.structure.localeCompare(b.structure))
      .slice(0, 3);
    const sourceText =
      topSources.length > 0
        ? topSources.map((s) => `${s.count}× ${structureLabel(s.structure)} (${fmt1(s.output)} MW)`).join(', ')
        : scan.powerPlants.length > 0
          ? `${scan.powerPlants.length} active generator${scan.powerPlants.length === 1 ? '' : 's'}`
          : 'Early settlement (low electrical demand)';
    steps.push({
      id: 'power-healthy-balance',
      severity: 'ok',
      headline: demandMw > 0 ? `Power grid healthy (+${Math.max(0, ratioPct)}% reserve)` : 'Power grid nominal',
      detail:
        demandMw > 0
          ? `Supplying ${fmt1(supplyMw)} MW for ${fmt1(demandMw)} MW demand (${sys.poweredPct}% of buildings powered).`
          : `No electrical deficit detected across ${scan.buildingCount} structures.`,
      metricDelta: demandMw > 0 ? `+${fmt1(Math.max(0, supplyMw - demandMw))} MW` : 'Nominal',
      overlay: 'utilities',
    });
    steps.push({
      id: 'power-healthy-sources',
      severity: 'ok',
      headline: 'Top power producers',
      detail: sourceText,
      focusCoord: scan.powerPlants[0] ? { x: scan.powerPlants[0].x, y: scan.powerPlants[0].y } : undefined,
      overlay: 'utilities',
    });
    steps.push({
      id: 'power-seasonal-context',
      severity: 'ok',
      headline: `${state.season} seasonal grid modifier`,
      detail: formatSeasonalUtilityNote(state.season, 'power'),
      overlay: 'utilities',
    });
  }

  const status = computeStatusFromSteps(steps);
  const summary =
    status === 'healthy'
      ? `Power grid is balanced (${fmt1(supplyMw)} / ${fmt1(demandMw)} MW, ${sys.poweredPct}% powered).`
      : steps[0].headline + ' — ' + steps[0].detail;

  return { subject: 'Power Grid', summary, status, steps };
}

function diagnoseWater(state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const ledger = civ.utilityLedger?.water;
  const sewage = civ.utilityLedger?.sewage;
  const peak = civ.utilityPeakReport;
  const supply = ledger?.supplyResidents ?? peak?.waterSupplyResidents ?? 0;
  const demand = ledger?.demandResidents ?? peak?.waterDemandResidents ?? civ.population;
  const unwateredCount = Math.max(scan.unwateredSpots.length, sys.unwateredBuildings ?? 0);
  const steps: CausalStep[] = [];

  if (demand > 0 && supply > 0 && supply < demand) {
    const shortPct = Math.round(((demand - supply) / demand) * 100);
    steps.push({
      id: 'water-deficit',
      severity: shortPct >= 20 ? 'critical' : 'warn',
      headline: `Water supply short -${shortPct}%`,
      detail: `Water works serve ${Math.round(supply).toLocaleString()} residents against ${Math.round(demand).toLocaleString()} demand (${formatWaterStatusLabel(peak?.waterStatus ?? 'low_pressure')}).`,
      metricDelta: `-${Math.round(demand - supply)} res`,
      fixTool: civ.era >= 2 ? 'civ_water_pump' : 'civ_aqueduct',
      fixLabel: civ.era >= 2 ? 'Build Water Pump' : 'Build Aqueduct',
      overlay: 'utilities',
    });
  }

  if (scan.contaminatedPumps.length > 0) {
    const pump = scan.contaminatedPumps[0];
    const contam = Math.round(intakeContamination(state.tiles, pump));
    const outfall = findNearestMatchingTile(state.tiles, pump.x, pump.y, 12, (t) => t.structure === 'sewage_outfall');
    steps.push({
      id: `water-contam-${pump.x}-${pump.y}`,
      severity: contam >= 50 ? 'critical' : 'warn',
      headline: `Water Pump at ${coordLabel(pump)} is drawing ${contam}% contaminated water`,
      detail: outfall
        ? `Sewage Outfall at ${coordLabel(outfall)} is fouling the river/shore intake, cutting pump output by ${contam}%.`
        : `Polluted intake water is cutting pump output by ${contam}%. Upgrade to a Water Treatment Plant or move sewage downstream.`,
      metricDelta: `-${contam}% output`,
      focusCoord: outfall ? { x: outfall.x, y: outfall.y } : { x: pump.x, y: pump.y },
      fixTool: civ.era >= 2 ? 'civ_water_treatment' : 'civ_aqueduct',
      fixLabel: civ.era >= 2 ? 'Build Water Treatment' : 'Build Aqueduct',
      overlay: 'utilities',
    });
  }

  if (unwateredCount > 0) {
    const spot = worstProblemSpot(scan.unwateredSpots);
    steps.push({
      id: 'water-dry-cluster',
      severity: unwateredCount >= 6 ? 'critical' : 'warn',
      headline: `${unwateredCount} building${unwateredCount === 1 ? '' : 's'} lack water service`,
      detail: spot
        ? `Dry lots clustered around ${coordLabel(spot)} need a connected Water Main / Aqueduct or nearby Water Tower.`
        : `Buildings lack water pipe coverage.`,
      metricDelta: `${sys.wateredPct}% watered`,
      focusCoord: spot,
      fixTool: 'civ_aqueduct',
      fixLabel: civ.era >= 3 ? 'Lay Water Main' : 'Build Aqueduct',
      overlay: 'utilities',
    });
  }

  if (peak && peak.waterStatus === 'summer_drawdown') {
    steps.push({
      id: 'water-summer-drawdown',
      severity: 'warn',
      headline: 'Summer drought drawdown reducing water pressure',
      detail: `Water Towers buffer peak Summer demand (${scan.waterTowers.length} built). Add a Water Tower to stabilize pressure.`,
      fixTool: 'civ_water_tower',
      fixLabel: 'Build Water Tower',
      overlay: 'utilities',
    });
  }

  const untreatedPct = sewage?.untreatedPct ?? Math.round((civ.sewageStress ?? 0) * 100);
  if (civ.era >= 2 && civ.population >= 60 && untreatedPct >= 20) {
    steps.push({
      id: 'water-sewage-untreated',
      severity: untreatedPct >= 50 ? 'critical' : 'warn',
      headline: `${untreatedPct}% of city sewage is untreated`,
      detail: `Untreated wastewater lowers civic health and increases plague risk.`,
      metricDelta: `${untreatedPct}% untreated`,
      fixTool: 'civ_sewage_plant',
      fixLabel: 'Build Sewage Plant',
      overlay: 'utilities',
    });
  }

  if (steps.length === 0) {
    const topWater = (ledger?.sources ?? [])
      .slice()
      .sort((a, b) => b.output - a.output || a.structure.localeCompare(b.structure))
      .slice(0, 3);
    steps.push({
      id: 'water-healthy',
      severity: 'ok',
      headline: 'Water pressure & supply healthy',
      detail: `${sys.wateredPct}% of buildings watered${supply > 0 ? ` (${Math.round(supply).toLocaleString()} capacity vs ${Math.round(demand).toLocaleString()} demand)` : ''}, ${scan.waterTowers.length} water tower${scan.waterTowers.length === 1 ? '' : 's'}.`,
      metricDelta: `${sys.wateredPct}% watered`,
      focusCoord: scan.waterSources[0] ? { x: scan.waterSources[0].x, y: scan.waterSources[0].y } : undefined,
      overlay: 'utilities',
    });
    if (topWater.length > 0) {
      steps.push({
        id: 'water-sources',
        severity: 'ok',
        headline: 'Top water sources',
        detail: topWater.map((s) => `${s.count}× ${structureLabel(s.structure)} (${Math.round(s.output)} res)`).join(', '),
        overlay: 'utilities',
      });
    }
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Water & Sewage',
    summary: status === 'healthy' ? `Water network is pressurized (${sys.wateredPct}% coverage).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseFood(state: WorldState, civ: Civilization, econ: EconomyBreakdown, scan: CivTileScan): CausalChain {
  const totalIn = econ.foodPerTick + econ.fishingPerTick + econ.huntingPerTick;
  const net = econ.netFoodPerTick + econ.fishingPerTick + econ.huntingPerTick;
  const steps: CausalStep[] = [];

  if (net < 0 || civ.food < 20) {
    steps.push({
      id: 'food-deficit',
      severity: civ.food < 15 || net <= -2 ? 'critical' : 'warn',
      headline: net < 0 ? `Food deficit ${fmtSigned(net)}` : `Low food reserve (${Math.floor(civ.food)} stored)`,
      detail: `Citizens (${civ.population}) consume ${fmt1(econ.foodConsumedPerTick)}/t while ${scan.farms.length} farm${scan.farms.length === 1 ? '' : 's'} and harvests produce ${fmt1(totalIn)}/t.`,
      metricDelta: fmtSigned(net),
      fixTool: 'civ_farm',
      fixLabel: 'Build Farm',
      overlay: 'fertility',
    });
  }

  const disconnectedFarm = scan.farms.find((f) => isBuildingRoadDisconnected(state.tiles, f));
  if (disconnectedFarm) {
    steps.push({
      id: `food-farm-road-${disconnectedFarm.x}-${disconnectedFarm.y}`,
      severity: 'warn',
      headline: `Farm at ${coordLabel(disconnectedFarm)} is disconnected from roads`,
      detail: `Road-isolated farms lose harvest throughput (-45% capacity). Link it to your street network.`,
      focusCoord: { x: disconnectedFarm.x, y: disconnectedFarm.y },
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }

  const dryFarm = scan.farms.find((f) => f.missingUtility === 'water');
  if (dryFarm) {
    steps.push({
      id: `food-farm-water-${dryFarm.x}-${dryFarm.y}`,
      severity: 'warn',
      headline: `Farm at ${coordLabel(dryFarm)} lacks irrigation`,
      detail: `Unwatered farms produce less food. Run an Aqueduct or Water Main nearby.`,
      focusCoord: { x: dryFarm.x, y: dryFarm.y },
      fixTool: 'civ_aqueduct',
      fixLabel: 'Irrigate Farm',
      overlay: 'utilities',
    });
  }

  if (state.season === 'Winter' && net < 2) {
    steps.push({
      id: 'food-winter',
      severity: 'warn',
      headline: 'Winter season reduces crop yield',
      detail: `Winter slows farm harvests; a Granary or extra Farms build a buffer before frost.`,
      fixTool: scan.granaries.length === 0 ? 'civ_granary' : 'civ_farm',
      fixLabel: scan.granaries.length === 0 ? 'Build Granary' : 'Build Farm',
      overlay: 'fertility',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'food-healthy',
      severity: 'ok',
      headline: `Food surplus ${fmtSigned(net)}`,
      detail: `${Math.floor(civ.food)} stored: ${fmt1(totalIn)}/t produced (${scan.farms.length} farm${scan.farms.length === 1 ? '' : 's'}, ${scan.granaries.length} granar${scan.granaries.length === 1 ? 'y' : 'ies'}${econ.fishingPerTick > 0 ? `, +${fmt1(econ.fishingPerTick)}/t fish` : ''}${econ.huntingPerTick > 0 ? `, +${fmt1(econ.huntingPerTick)}/t game` : ''}) vs ${fmt1(econ.foodConsumedPerTick)}/t eaten.`,
      metricDelta: fmtSigned(net),
      focusCoord: scan.farms[0] ? { x: scan.farms[0].x, y: scan.farms[0].y } : undefined,
      overlay: 'fertility',
    });
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Food Supply',
    summary: status === 'healthy' ? `Food supply is healthy (${Math.floor(civ.food)} stored, ${fmtSigned(net)}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseWood(state: WorldState, civ: Civilization, econ: EconomyBreakdown, scan: CivTileScan): CausalChain {
  const steps: CausalStep[] = [];
  if (econ.woodPerTick <= 0.4 || civ.wood < 20) {
    steps.push({
      id: 'wood-low',
      severity: civ.wood < 15 && econ.woodPerTick <= 0.2 ? 'critical' : 'warn',
      headline: econ.woodPerTick <= 0.4 ? `Low timber production (${fmtSigned(econ.woodPerTick)})` : `Low wood stockpile (${Math.floor(civ.wood)})`,
      detail: `${scan.lumberCamps.length} Lumber Camp${scan.lumberCamps.length === 1 ? '' : 's'} active. Place Lumber Camps beside dense forest tiles to expand wood output.`,
      metricDelta: fmtSigned(econ.woodPerTick),
      fixTool: 'civ_industry',
      fixLabel: 'Build Lumber Camp',
      overlay: 'resources',
    });
  }
  const discCamp = scan.lumberCamps.find((c) => isBuildingRoadDisconnected(state.tiles, c));
  if (discCamp) {
    steps.push({
      id: `wood-camp-road-${discCamp.x}-${discCamp.y}`,
      severity: 'warn',
      headline: `Lumber Camp at ${coordLabel(discCamp)} has no road link`,
      detail: `Connect this Lumber Camp to roads so timber reaches builders and furniture mills at full speed.`,
      focusCoord: { x: discCamp.x, y: discCamp.y },
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }
  if (steps.length === 0) {
    steps.push({
      id: 'wood-healthy',
      severity: 'ok',
      headline: `Timber supply steady (${fmtSigned(econ.woodPerTick)})`,
      detail: `${Math.floor(civ.wood)} wood in stockpile supplied by ${scan.lumberCamps.length} Lumber Camp${scan.lumberCamps.length === 1 ? '' : 's'}.`,
      metricDelta: fmtSigned(econ.woodPerTick),
      focusCoord: scan.lumberCamps[0] ? { x: scan.lumberCamps[0].x, y: scan.lumberCamps[0].y } : undefined,
      overlay: 'resources',
    });
  }
  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Timber & Wood',
    summary: status === 'healthy' ? `Wood reserves are healthy (${Math.floor(civ.wood)}, ${fmtSigned(econ.woodPerTick)}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseStone(state: WorldState, civ: Civilization, econ: EconomyBreakdown, scan: CivTileScan): CausalChain {
  const steps: CausalStep[] = [];
  if (econ.stonePerTick <= 0.4 || civ.stone < 15) {
    steps.push({
      id: 'stone-low',
      severity: civ.stone < 10 && econ.stonePerTick <= 0.2 ? 'critical' : 'warn',
      headline: econ.stonePerTick <= 0.4 ? `Low stone output (${fmtSigned(econ.stonePerTick)})` : `Low stone stockpile (${Math.floor(civ.stone)})`,
      detail: `${scan.mines.length} Ore/Stone Mine${scan.mines.length === 1 ? '' : 's'} active. Build Mines on rocky hills or stone deposits (Resources layer).`,
      metricDelta: fmtSigned(econ.stonePerTick),
      fixTool: 'civ_industry',
      fixLabel: 'Build Mine',
      overlay: 'resources',
    });
  }
  const discMine = scan.mines.find((m) => isBuildingRoadDisconnected(state.tiles, m));
  if (discMine) {
    steps.push({
      id: `stone-mine-road-${discMine.x}-${discMine.y}`,
      severity: 'warn',
      headline: `Mine at ${coordLabel(discMine)} has no road link`,
      detail: `Connect this Mine to roads so quarried stone reaches construction projects.`,
      focusCoord: { x: discMine.x, y: discMine.y },
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }
  if (steps.length === 0) {
    steps.push({
      id: 'stone-healthy',
      severity: 'ok',
      headline: `Stone output steady (${fmtSigned(econ.stonePerTick)})`,
      detail: `${Math.floor(civ.stone)} stone in stockpile supplied by ${scan.mines.length} Mine${scan.mines.length === 1 ? '' : 's'}.`,
      metricDelta: fmtSigned(econ.stonePerTick),
      focusCoord: scan.mines[0] ? { x: scan.mines[0].x, y: scan.mines[0].y } : undefined,
      overlay: 'resources',
    });
  }
  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Stone & Quarries',
    summary: status === 'healthy' ? `Stone reserves are healthy (${Math.floor(civ.stone)}, ${fmtSigned(econ.stonePerTick)}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseGold(state: WorldState, civ: Civilization, econ: EconomyBreakdown, scan: CivTileScan): CausalChain {
  const grossGoldRate = econ.goldPerTick + econ.coalSalesGoldPerTick + econ.oilSalesGoldPerTick;
  const fuelGold = civ.utilityLedger?.power.fuelGoldPerTick ?? 0;
  const fundingDelta = getLastFundingCost(state, civ.id);
  const effectiveNet = grossGoldRate - fuelGold - Math.max(0, fundingDelta);
  const steps: CausalStep[] = [];

  if (effectiveNet < 0 || civ.gold < 20) {
    steps.push({
      id: 'gold-balance',
      severity: civ.gold < 10 || effectiveNet <= -5 ? 'critical' : 'warn',
      headline: effectiveNet < 0 ? `Treasury running a deficit (${fmtSigned(effectiveNet, '🪙/t')})` : `Low treasury balance (${Math.floor(civ.gold)} gold)`,
      detail: `Taxes (+${fmt1(econ.taxGoldPerTick)}/t), trade (+${fmt1(econ.tradeGoldPerTick)}/t), coal/oil sales (+${fmt1(econ.coalSalesGoldPerTick + econ.oilSalesGoldPerTick)}/t) vs ordinances (-${fmt1(econ.ordinanceUpkeepPerTick)}/t) and utility fuel (-${fmt1(fuelGold)}/t).`,
      metricDelta: fmtSigned(effectiveNet, '🪙/t'),
      fixTool: 'zone_com',
      fixLabel: 'Zone Commercial',
      overlay: 'trade',
    });
  }

  if (econ.ordinanceUpkeepPerTick > Math.max(2, econ.taxGoldPerTick * 0.45)) {
    steps.push({
      id: 'gold-ordinances',
      severity: 'warn',
      headline: `City ordinances cost -${fmt1(econ.ordinanceUpkeepPerTick)} gold/tick`,
      detail: `Active municipal ordinances consume a large share of tax revenue. Review policies in City Hall if cash stays tight.`,
      metricDelta: `-${fmt1(econ.ordinanceUpkeepPerTick)}🪙/t`,
      overlay: 'trade',
    });
  }

  if (fuelGold > Math.max(2, econ.taxGoldPerTick * 0.35)) {
    steps.push({
      id: 'gold-fuel',
      severity: 'warn',
      headline: `Power & waste fuel upkeep costs -${fmt1(fuelGold)} gold/tick`,
      detail: `Gas turbines, nuclear plants, or incinerators drain gold each tick. Domestic Oil Derricks or renewable Wind/Solar cut fuel bills.`,
      metricDelta: `-${fmt1(fuelGold)}🪙/t`,
      fixTool: civ.era >= 2 ? 'civ_wind_turbine' : 'civ_power',
      fixLabel: civ.era >= 2 ? 'Add Clean Power' : 'Review Power',
      overlay: 'utilities',
    });
  }

  const stockouts = Math.max(scan.stockoutBuildings.length, civ.supplyChainReport?.stockoutBuildingCount ?? 0);
  if (stockouts > 0) {
    const rawProb = civ.supplyChainReport?.problems?.[0];
    const probTile = rawProb ? state.tiles[rawProb.y]?.[rawProb.x] : undefined;
    const probValid = rawProb && probTile && probTile.ownerCivId === civ.id && probTile.structure !== 'none';
    const prob = probValid ? rawProb : undefined;
    const spot: Coord | undefined = prob
      ? { x: prob.x, y: prob.y }
      : scan.stockoutBuildings[0]
        ? { x: scan.stockoutBuildings[0].x, y: scan.stockoutBuildings[0].y }
        : undefined;
    steps.push({
      id: 'gold-stockouts',
      severity: stockouts >= 4 ? 'critical' : 'warn',
      headline: `${stockouts} shop${stockouts === 1 ? '' : 's'} out of stock, cutting commercial tax income`,
      detail: prob ? prob.detail : `Commercial buildings cannot get deliveries from farms/factories; link freight roads or add a Warehouse.`,
      focusCoord: spot,
      fixTool: prob?.cause === 'no_road_link' ? 'civ_road' : 'civ_warehouse',
      fixLabel: prob?.cause === 'no_road_link' ? 'Link Road' : 'Build Warehouse',
      overlay: 'trade',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'gold-healthy',
      severity: 'ok',
      headline: `Treasury surplus (${fmtSigned(effectiveNet, '🪙/t')})`,
      detail: `${Math.floor(civ.gold).toLocaleString()} gold on hand. Tax rate ${civ.taxRate}% earns +${fmt1(econ.taxGoldPerTick)}/t; trade +${fmt1(econ.tradeGoldPerTick)}/t; resource exports +${fmt1(econ.coalSalesGoldPerTick + econ.oilSalesGoldPerTick)}/t.`,
      metricDelta: fmtSigned(effectiveNet, '🪙/t'),
      overlay: 'trade',
    });
    if (econ.ordinanceUpkeepPerTick > 0 || fuelGold > 0) {
      steps.push({
        id: 'gold-upkeep-summary',
        severity: 'ok',
        headline: 'Upkeep covered comfortably',
        detail: `Ordinances -${fmt1(econ.ordinanceUpkeepPerTick)}/t, utility fuel -${fmt1(fuelGold)}/t${econ.tourismNetGoldPerTick !== 0 ? `, tourism net ${fmtSigned(econ.tourismNetGoldPerTick, '🪙/t')}` : ''}.`,
        overlay: 'trade',
      });
    }
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Treasury & Gold',
    summary: status === 'healthy' ? `Treasury is in surplus (${Math.floor(civ.gold)} gold, ${fmtSigned(effectiveNet, '🪙/t')}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseFaith(state: WorldState, civ: Civilization, econ: EconomyBreakdown, scan: CivTileScan): CausalChain {
  const pct = state.maxFaith > 0 ? Math.round((state.faith / state.maxFaith) * 100) : 100;
  const steps: CausalStep[] = [];

  if (!state.infiniteMana && (pct < 25 || econ.faithPerTick < 0.8)) {
    steps.push({
      id: 'faith-low',
      severity: pct < 15 ? 'critical' : 'warn',
      headline: pct < 25 ? `Divine Faith low (${Math.floor(state.faith)}/${state.maxFaith})` : `Slow Faith regeneration (${fmtSigned(econ.faithPerTick)})`,
      detail: `${scan.shrines.length} Shrine/Cathedral/Wonder structure${scan.shrines.length === 1 ? '' : 's'} currently channel devotion for ${civ.name}. Build Shrines to increase Faith income and cap.`,
      metricDelta: fmtSigned(econ.faithPerTick),
      fixTool: 'civ_shrine',
      fixLabel: 'Build Shrine',
      overlay: 'faith',
    });
  }

  const discShrine = scan.shrines.find((s) => isBuildingRoadDisconnected(state.tiles, s));
  if (discShrine) {
    steps.push({
      id: `faith-shrine-road-${discShrine.x}-${discShrine.y}`,
      severity: 'warn',
      headline: `${structureLabel(discShrine.structure)} at ${coordLabel(discShrine)} has no road link`,
      detail: `Connect sacred sites to roads so citizens can visit and sustain devotion output.`,
      focusCoord: { x: discShrine.x, y: discShrine.y },
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'faith-healthy',
      severity: 'ok',
      headline: state.infiniteMana ? 'Infinite Faith active (Sandbox)' : `Faith pool healthy (${Math.floor(state.faith)}/${state.maxFaith})`,
      detail: `Regenerating ${fmtSigned(econ.faithPerTick)} across ${scan.shrines.length} sacred site${scan.shrines.length === 1 ? '' : 's'}${civ.deityAspect ? ` under Patron aspect ${civ.deityAspect}` : ''}.`,
      metricDelta: fmtSigned(econ.faithPerTick),
      focusCoord: scan.shrines[0] ? { x: scan.shrines[0].x, y: scan.shrines[0].y } : undefined,
      overlay: 'faith',
    });
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Divine Faith',
    summary: status === 'healthy' ? `Divine Faith is strong (${Math.floor(state.faith)}/${state.maxFaith}, ${fmtSigned(econ.faithPerTick)}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnosePopulation(
  state: WorldState,
  civ: Civilization,
  sys: CitySystemsReport,
  econ: EconomyBreakdown,
  scan: CivTileScan
): CausalChain {
  const occupancyPct = civ.housingCap > 0 ? Math.round((civ.population / civ.housingCap) * 100) : 100;
  const happiness = getReadOnlyHappiness(state, civ, sys);
  const steps: CausalStep[] = [];

  if (civ.housingCap <= 0 || occupancyPct >= 92) {
    steps.push({
      id: 'pop-housing-cap',
      severity: occupancyPct >= 100 ? 'critical' : 'warn',
      headline: `Housing near cap (${civ.population}/${civ.housingCap}, ${occupancyPct}% full)`,
      detail: `New citizens cannot move in without free homes. Zone Residential or Mixed-Use land along connected streets or upgrade transit/parks to grow denser housing.`,
      metricDelta: `${civ.housingCap - civ.population} free beds`,
      focusCoord: civ.capital ?? undefined,
      fixTool: 'zone_res',
      fixLabel: 'Zone Residential',
      overlay: 'zoning',
    });
  }

  const netFood = econ.netFoodPerTick + econ.fishingPerTick + econ.huntingPerTick;
  if (civ.food < 20 || netFood < 0) {
    steps.push({
      id: 'pop-food-bottleneck',
      severity: civ.food < 10 ? 'critical' : 'warn',
      headline: `Food shortage is stalling population growth`,
      detail: `Reserve is ${Math.floor(civ.food)} (${fmtSigned(netFood)}). Cities stop growing when food runs dry.`,
      metricDelta: fmtSigned(netFood),
      fixTool: 'civ_farm',
      fixLabel: 'Build Farm',
      overlay: 'fertility',
    });
  }

  if (sys.employmentPct > 108) {
    steps.push({
      id: 'pop-unemployment',
      severity: sys.employmentPct > 125 ? 'critical' : 'warn',
      headline: `Job shortage (${sys.workforce} workers for ${sys.jobsAvailable} jobs)`,
      detail: `Unemployed residents slow immigration and hurt happiness. Zone Commercial, Mixed-Use, or Industrial lots near housing.`,
      fixTool: 'zone_com',
      fixLabel: 'Zone Commercial',
      overlay: 'zoning',
    });
  }

  if (happiness.score < 55) {
    const worstWant = happiness.topWants[0];
    steps.push({
      id: 'pop-low-mood',
      severity: happiness.score < 40 ? 'critical' : 'warn',
      headline: `Low citizen mood (${happiness.score}/100) slows migration`,
      detail: worstWant ? `Top unmet need: ${worstWant.label} (${worstWant.score}/100) — ${worstWant.detail}` : `Improve civic services, parks, and utilities to attract newcomers.`,
      metricDelta: `${happiness.score}/100 mood`,
      focusCoord: worstWant?.x !== undefined && worstWant?.y !== undefined ? { x: worstWant.x, y: worstWant.y } : undefined,
      fixTool: worstWant ? toolForHappinessNeed(worstWant.id) : 'civ_park',
      fixLabel: worstWant ? `Improve ${worstWant.label}` : 'Plant Park',
      overlay: 'land_value',
    });
  }

  if (scan.plagueSpots.length > 0) {
    const spot = worstProblemSpot(scan.plagueSpots);
    steps.push({
      id: 'pop-plague',
      severity: 'critical',
      headline: `Active plague on ${scan.plagueSpots.length} tile${scan.plagueSpots.length === 1 ? '' : 's'}`,
      detail: `Outbreaks reduce population growth and civic health until contained by Hospitals.`,
      focusCoord: spot,
      fixTool: 'civ_hospital',
      fixLabel: 'Build Hospital',
      overlay: 'services',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'pop-healthy',
      severity: 'ok',
      headline: `Population growing steadily (${civ.population.toLocaleString()} citizens)`,
      detail: `Housing has ${Math.max(0, civ.housingCap - civ.population)} spare capacity (${occupancyPct}% occupied), food is positive (${fmtSigned(netFood)}), and mood is ${happiness.score}/100.`,
      metricDelta: civ.lastPopGrowth !== undefined ? fmtSigned(civ.lastPopGrowth, ' pop') : `${occupancyPct}% full`,
      focusCoord: civ.capital ?? undefined,
      overlay: 'zoning',
    });
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Population Growth',
    summary: status === 'healthy' ? `Population is healthy (${civ.population.toLocaleString()} / ${civ.housingCap.toLocaleString()} cap).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseHousing(_state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const occupancyPct = civ.housingCap > 0 ? Math.round((civ.population / civ.housingCap) * 100) : 100;
  const homeless = civ.homelessCount ?? 0;
  const steps: CausalStep[] = [];

  if (occupancyPct >= 92 || homeless > 0) {
    steps.push({
      id: 'housing-capacity',
      severity: occupancyPct >= 100 || homeless >= 10 ? 'critical' : 'warn',
      headline: homeless > 0 ? `${homeless} unhoused citizens & ${occupancyPct}% occupancy` : `Housing crowded (${civ.population}/${civ.housingCap})`,
      detail: `Build more Residential zones or a Homeless Shelter to relieve crowding and rent pressure.`,
      metricDelta: `${occupancyPct}% full`,
      fixTool: homeless > 0 && civ.era >= 2 ? 'civ_homeless_shelter' : 'zone_res',
      fixLabel: homeless > 0 && civ.era >= 2 ? 'Build Shelter' : 'Zone Residential',
      overlay: 'zoning',
    });
  }

  if (scan.unpoweredHomes.length > 0) {
    const spot = worstProblemSpot(scan.unpoweredHomes);
    steps.push({
      id: 'housing-unpowered',
      severity: scan.unpoweredHomes.length >= 4 ? 'critical' : 'warn',
      headline: `${scan.unpoweredHomes.length} home${scan.unpoweredHomes.length === 1 ? '' : 's'} lack electricity`,
      detail: `Unpowered residential lots cannot upgrade density and lose appeal.`,
      focusCoord: spot,
      fixTool: 'civ_power',
      fixLabel: 'Add Power',
      overlay: 'utilities',
    });
  }

  if (scan.unwateredHomes.length > 0) {
    const spot = worstProblemSpot(scan.unwateredHomes);
    steps.push({
      id: 'housing-unwatered',
      severity: scan.unwateredHomes.length >= 4 ? 'critical' : 'warn',
      headline: `${scan.unwateredHomes.length} home${scan.unwateredHomes.length === 1 ? '' : 's'} lack water`,
      detail: `Homes without water mains stall at low density and hurt resident health.`,
      focusCoord: spot,
      fixTool: 'civ_aqueduct',
      fixLabel: civ.era >= 3 ? 'Lay Water Main' : 'Build Aqueduct',
      overlay: 'utilities',
    });
  }

  if (scan.unroadedHomes.length > 0) {
    const spot = worstProblemSpot(scan.unroadedHomes);
    steps.push({
      id: 'housing-unroaded',
      severity: 'warn',
      headline: `${scan.unroadedHomes.length} home${scan.unroadedHomes.length === 1 ? '' : 's'} disconnected from roads`,
      detail: `Connect streets to isolated homes so residents can commute to work and shops.`,
      focusCoord: spot,
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }

  if (scan.pollutedHomes.length > 0) {
    const worstHome = scan.pollutedHomes.reduce((a, b) => ((b.pollution ?? 0) > (a.pollution ?? 0) ? b : a));
    steps.push({
      id: 'housing-smog',
      severity: (worstHome.pollution ?? 0) >= 65 ? 'critical' : 'warn',
      headline: `${scan.pollutedHomes.length} home${scan.pollutedHomes.length === 1 ? '' : 's'} suffering from smog`,
      detail: `Heavy pollution at ${coordLabel(worstHome)} (${Math.round(worstHome.pollution ?? 0)} smog) suppresses land value and prevents residential upgrades.`,
      focusCoord: { x: worstHome.x, y: worstHome.y },
      fixTool: 'civ_park',
      fixLabel: 'Plant Park',
      overlay: 'threats',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'housing-healthy',
      severity: 'ok',
      headline: `Housing healthy (${civ.population}/${civ.housingCap} beds)`,
      detail: `${scan.residentialCount} residential lot${scan.residentialCount === 1 ? '' : 's'} with average land value ${sys.avgLandValue}, ${sys.poweredPct}% power, and ${sys.wateredPct}% water.`,
      metricDelta: `${Math.max(0, civ.housingCap - civ.population)} open`,
      overlay: 'land_value',
    });
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Housing & Homes',
    summary: status === 'healthy' ? `Housing stock is well-served (${occupancyPct}% occupied, LV ${sys.avgLandValue}).` : steps[0].headline,
    status,
    steps,
  };
}

function toolForHappinessNeed(needId: HappinessNeed['id']): ToolId {
  switch (needId) {
    case 'safety':
      return 'civ_police';
    case 'health':
      return 'civ_hospital';
    case 'jobs':
      return 'zone_com';
    case 'homes':
      return 'zone_res';
    case 'commute':
      return 'civ_transit';
    case 'air':
    case 'green':
      return 'civ_park';
    case 'culture':
      return 'civ_library';
    case 'fun':
      return 'civ_culture';
    case 'peace':
      return 'civ_war_memorial';
    case 'bills':
      return 'civ_bank';
  }
}

function overlayForHappinessNeed(needId: HappinessNeed['id']): OverlayMode {
  switch (needId) {
    case 'safety':
    case 'health':
      return 'services';
    case 'jobs':
    case 'homes':
      return 'zoning';
    case 'commute':
      return 'traffic';
    case 'air':
      return 'threats';
    case 'green':
    case 'culture':
    case 'fun':
      return 'land_value';
    case 'peace':
      return 'realms';
    case 'bills':
      return 'trade';
  }
}

function diagnoseHappiness(state: WorldState, civ: Civilization, sys: CitySystemsReport): CausalChain {
  const report = getReadOnlyHappiness(state, civ, sys);
  const steps: CausalStep[] = [];

  for (const want of report.topWants) {
    const tool = toolForHappinessNeed(want.id);
    steps.push({
      id: `happiness-want-${want.id}`,
      severity: want.score < 40 ? 'critical' : 'warn',
      headline: `${want.label} dragging mood (${want.score}/100)`,
      detail: `${want.detail} ${want.fix}`,
      metricDelta: `${want.score}/100`,
      focusCoord: want.x !== undefined && want.y !== undefined ? { x: want.x, y: want.y } : civ.capital ?? undefined,
      fixTool: tool,
      fixLabel: TOOL_DEFS[tool]?.shortLabel ?? `Fix ${want.label}`,
      overlay: overlayForHappinessNeed(want.id),
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'happiness-overall',
      severity: 'ok',
      headline: `Citizens are ${report.moodLabel.toLowerCase()} (${report.score}/100)`,
      detail:
        report.happy.length > 0
          ? `Top positive drivers: ${report.happy
              .slice(0, 3)
              .map((h) => `${h.label} (${h.score}/100)`)
              .join(', ')}.`
          : `All citizen needs are well balanced.`,
      metricDelta: `${report.score}/100`,
      overlay: 'land_value',
    });
  } else if (report.happy.length > 0) {
    steps.push({
      id: 'happiness-strengths',
      severity: 'ok',
      headline: `Strongest positive drivers`,
      detail: report.happy
        .slice(0, 3)
        .map((h) => `${h.label} (${h.score}/100)`)
        .join(' · '),
      overlay: 'land_value',
    });
  }

  const status: CausalStatus =
    report.score < 45 || steps.some((s) => s.severity === 'critical')
      ? 'critical'
      : report.score < 70 || steps.some((s) => s.severity === 'warn')
        ? 'strained'
        : 'healthy';

  return {
    subject: 'Citizen Happiness',
    summary: `Overall mood ${report.score}/100 (${report.moodLabel})${report.topWants[0] ? ` — top drag: ${report.topWants[0].label}` : ''}.`,
    status,
    steps,
  };
}

function diagnoseTrafficMetric(state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const diag = diagnoseTraffic(
    {
      tiles: state.tiles,
      dayTime: state.dayTime,
      roadVolumeVeh: state.roadVolumeVeh,
      roadVolumeVehDeck: state.roadVolumeVehDeck,
      roadVolumeByPurpose: state.roadVolumeByPurpose,
      roadVcRatio: state.roadVcRatio,
    },
    civ.id,
    civ.commuteStats
  );
  const steps: CausalStep[] = [];

  if (diag.hotspots.length > 0) {
    const hot = diag.hotspots[0];
    const fixTool: ToolId = !hot.transitNearby && civ.era >= 2 ? 'civ_transit' : hot.roadKind === 'street' ? 'civ_road' : 'civ_roundabout';
    steps.push({
      id: `traffic-hotspot-${hot.x}-${hot.y}`,
      severity: hot.level === 'jam' ? 'critical' : hot.level === 'heavy' ? 'warn' : 'ok',
      headline: `${causeTitle(hot.cause)} at ${coordLabel(hot)} (${Math.round(hot.vcRatio * 100)}% capacity)`,
      detail: `+${hot.delaySec}s delay across ${hot.tiles} ${hot.roadKind} tile${hot.tiles === 1 ? '' : 's'}${hot.transitNearby ? '' : ' with no transit nearby'}. ${hot.fixes[0]?.text ?? ''}`,
      metricDelta: `+${hot.delaySec}s delay`,
      focusCoord: { x: hot.x, y: hot.y },
      fixTool,
      fixLabel: fixTool === 'civ_transit' ? 'Add Transit' : fixTool === 'civ_road' ? 'Widen Street' : 'Place Roundabout',
      overlay: 'traffic',
    });
  } else if (scan.congestedRoads.length > 0) {
    const worstRoad = scan.congestedRoads.reduce((a, b) => ((b.trafficLoad ?? 0) > (a.trafficLoad ?? 0) ? b : a));
    const rec = recommendSmartToolForTile(worstRoad, civ.era);
    steps.push({
      id: `traffic-congested-${worstRoad.x}-${worstRoad.y}`,
      severity: (worstRoad.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD * 1.2 ? 'critical' : 'warn',
      headline: `${scan.congestedRoads.length} congested road tile${scan.congestedRoads.length === 1 ? '' : 's'} (peak ${Math.round(worstRoad.trafficLoad ?? 0)}%)`,
      detail: `Worst bottleneck at ${coordLabel(worstRoad)}. ${rec.reason}`,
      metricDelta: `${Math.round(worstRoad.trafficLoad ?? 0)}% load`,
      focusCoord: { x: worstRoad.x, y: worstRoad.y },
      fixTool: rec.tool === 'inspect' ? 'civ_road' : rec.tool,
      fixLabel: rec.tool === 'civ_subway' ? 'Bore Subway' : rec.tool === 'civ_roundabout' ? 'Place Roundabout' : 'Widen Road',
      overlay: 'traffic',
    });
  }

  const disconnected = findDisconnectedBuildings(state.tiles).filter((c) => state.tiles[c.y]?.[c.x]?.ownerCivId === civ.id);
  if (disconnected.length > 0) {
    const spot = worstProblemSpot(disconnected) ?? disconnected[0];
    steps.push({
      id: 'traffic-disconnected',
      severity: 'warn',
      headline: `${disconnected.length} building${disconnected.length === 1 ? '' : 's'} unreachable by road`,
      detail: `Isolated buildings around ${coordLabel(spot)} cannot receive deliveries or commuters.`,
      focusCoord: spot,
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }

  if (sys.transitPct < 35 && civ.population >= 80 && steps.length < 3) {
    const deadEnds = findDeadEnds(state.tiles).filter((c) => state.tiles[c.y]?.[c.x]?.ownerCivId === civ.id);
    steps.push({
      id: 'traffic-transit-low',
      severity: sys.avgTraffic >= 50 ? 'warn' : 'ok',
      headline: `Low transit coverage (${sys.transitPct}% of buildings)`,
      detail: `Adding Bus/Tram depots or Metro stations shifts commuters out of cars.${deadEnds.length > 0 ? ` Also ${deadEnds.length} dead-end road tile${deadEnds.length === 1 ? '' : 's'} detected.` : ''}`,
      focusCoord: deadEnds[0],
      fixTool: civ.era >= 2 ? 'civ_transit' : 'civ_road',
      fixLabel: civ.era >= 2 ? 'Build Transit Depot' : 'Connect Roads',
      overlay: 'traffic',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'traffic-healthy',
      severity: 'ok',
      headline: `Roads flowing smoothly (${sys.avgTraffic}% avg load)`,
      detail: `${scan.roadCount} road tiles active with ${sys.transitPct}% transit coverage and zero jammed corridors.`,
      metricDelta: `${sys.avgTraffic}% load`,
      overlay: 'traffic',
    });
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Traffic & Transit',
    summary: status === 'healthy' ? `Traffic is flowing smoothly (${sys.avgTraffic}% avg load, ${sys.transitPct}% transit).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnosePollution(state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const steps: CausalStep[] = [];
  if (scan.pollutedSpots.length > 0 || sys.avgPollution >= 25) {
    const focus = worstProblemSpot(scan.pollutedSpots) ?? (scan.pollutedHomes[0] ? { x: scan.pollutedHomes[0].x, y: scan.pollutedHomes[0].y } : undefined);
    const worstSource = focus
      ? findNearestMatchingTile(state.tiles, focus.x, focus.y, 12, (t) => t.ownerCivId === civ.id && POLLUTING_STRUCTURES.has(t.structure))
      : null;
    steps.push({
      id: 'pollution-hotspot',
      severity: sys.avgPollution >= 40 || scan.pollutedHomes.length >= 4 ? 'critical' : 'warn',
      headline: `Smog affecting ${scan.pollutedSpots.length} tile${scan.pollutedSpots.length === 1 ? '' : 's'} (avg ${sys.avgPollution})`,
      detail: worstSource
        ? `${structureLabel(worstSource.structure)} at ${coordLabel(worstSource)} is emitting heavy smog into nearby blocks${scan.pollutedHomes.length > 0 ? ` (${scan.pollutedHomes.length} homes impacted)` : ''}.`
        : `Industrial emissions or waste sites are degrading air quality and land value.`,
      metricDelta: `${sys.avgPollution} avg smog`,
      focusCoord: worstSource ? { x: worstSource.x, y: worstSource.y } : focus,
      fixTool: 'civ_park',
      fixLabel: 'Plant Civic Park',
      overlay: 'threats',
    });
    if (scan.coalPlants.length > 0 && civ.era >= 2) {
      steps.push({
        id: 'pollution-clean-power',
        severity: 'warn',
        headline: `${scan.coalPlants.length} Coal Power Plant${scan.coalPlants.length === 1 ? '' : 's'} contributing emissions`,
        detail: `Replacing or supplementing coal generation with Wind Turbines or Solar Farms cuts citywide smog.`,
        focusCoord: { x: scan.coalPlants[0].x, y: scan.coalPlants[0].y },
        fixTool: 'civ_wind_turbine',
        fixLabel: 'Build Wind Turbine',
        overlay: 'threats',
      });
    }
  } else {
    steps.push({
      id: 'pollution-healthy',
      severity: 'ok',
      headline: `Clean air across the city (avg smog ${sys.avgPollution})`,
      detail: `${scan.parks.length} park${scan.parks.length === 1 ? '' : 's'} and well-sited industry keep air quality high.`,
      metricDelta: `${sys.avgPollution} smog`,
      overlay: 'threats',
    });
  }
  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Air Quality & Smog',
    summary: status === 'healthy' ? `Air quality is clean (avg smog ${sys.avgPollution}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseCrime(_state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const steps: CausalStep[] = [];
  const policeFund = fundingPct(civ, 'police');

  if (scan.crimeSpots.length > 0 || sys.avgCrime >= 25) {
    const spot = worstProblemSpot(scan.crimeSpots);
    steps.push({
      id: 'crime-hotspot',
      severity: sys.avgCrime >= 40 || scan.crimeSpots.length >= 6 ? 'critical' : 'warn',
      headline: `High crime in ${scan.crimeSpots.length} lot${scan.crimeSpots.length === 1 ? '' : 's'} (avg ${sys.avgCrime})`,
      detail: spot
        ? `Crime hotspot centered around ${coordLabel(spot)} lacks precinct patrol coverage (${scan.policeStations.length} station${scan.policeStations.length === 1 ? '' : 's'} citywide).`
        : `Police coverage is stretched thin across busy districts.`,
      metricDelta: `${sys.avgCrime} crime`,
      focusCoord: spot,
      fixTool: 'civ_police',
      fixLabel: 'Build Precinct',
      overlay: 'services',
    });
  }
  if (policeFund < 80) {
    steps.push({
      id: 'crime-funding',
      severity: 'warn',
      headline: `Police funding reduced to ${policeFund}%`,
      detail: `Low patrol funding shrinks precinct coverage radius and slows emergency response.`,
      metricDelta: `${policeFund}% budget`,
      overlay: 'services',
    });
  }
  if (steps.length === 0) {
    steps.push({
      id: 'crime-healthy',
      severity: 'ok',
      headline: `Neighborhoods safe (avg crime ${sys.avgCrime})`,
      detail: `${scan.policeStations.length} Police Precinct${scan.policeStations.length === 1 ? '' : 's'} keep crime low at ${policeFund}% funding.`,
      metricDelta: `${sys.avgCrime} crime`,
      focusCoord: scan.policeStations[0] ? { x: scan.policeStations[0].x, y: scan.policeStations[0].y } : undefined,
      overlay: 'services',
    });
  }
  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Safety & Crime',
    summary: status === 'healthy' ? `City safety is strong (avg crime ${sys.avgCrime}).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseHealth(_state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const steps: CausalStep[] = [];
  const hospitalAccess = Math.round(sys.demographics?.hospitalAccessPct ?? (scan.hospitals.length > 0 ? 60 : 0));
  const healthFund = fundingPct(civ, 'health');

  if (scan.plagueSpots.length > 0) {
    const spot = worstProblemSpot(scan.plagueSpots);
    steps.push({
      id: 'health-plague',
      severity: 'critical',
      headline: `Plague outbreak active on ${scan.plagueSpots.length} tile${scan.plagueSpots.length === 1 ? '' : 's'}`,
      detail: `Disease around ${spot ? coordLabel(spot) : 'populated blocks'} is draining civic health (${Math.round(civ.health)}/100).`,
      metricDelta: `${Math.round(civ.health)}/100 health`,
      focusCoord: spot,
      fixTool: 'civ_hospital',
      fixLabel: 'Build Hospital',
      overlay: 'services',
    });
  }
  if (civ.health < 65 || (civ.population >= 40 && hospitalAccess < 50)) {
    steps.push({
      id: 'health-access',
      severity: civ.health < 45 ? 'critical' : 'warn',
      headline: `Hospital access at ${hospitalAccess}% (civic health ${Math.round(civ.health)}/100)`,
      detail: `${scan.hospitals.length} Hospital${scan.hospitals.length === 1 ? '' : 's'} serve ${civ.population} residents. Add Hospitals near dense residential areas.`,
      metricDelta: `${hospitalAccess}% covered`,
      focusCoord: civ.capital ?? undefined,
      fixTool: 'civ_hospital',
      fixLabel: 'Build Hospital',
      overlay: 'services',
    });
  }
  if ((civ.sewageStress ?? 0) >= 0.2) {
    steps.push({
      id: 'health-sewage',
      severity: 'warn',
      headline: `Untreated sewage (${Math.round((civ.sewageStress ?? 0) * 100)}%) hurting health`,
      detail: `Wastewater raises plague chance and subtracts civic health until treated.`,
      fixTool: 'civ_sewage_plant',
      fixLabel: 'Build Sewage Plant',
      overlay: 'utilities',
    });
  }
  if ((civ.pendingDeceased ?? 0) >= 8) {
    steps.push({
      id: 'health-deathcare',
      severity: 'warn',
      headline: `${Math.round(civ.pendingDeceased ?? 0)} uncollected deceased awaiting deathcare`,
      detail: `Build a Cemetery or Crematorium to restore sanitary health.`,
      fixTool: 'civ_cemetery',
      fixLabel: 'Build Cemetery',
      overlay: 'services',
    });
  }
  if (healthFund < 60) {
    steps.push({
      id: 'health-funding',
      severity: 'warn',
      headline: `Health funding at ${healthFund}%`,
      detail: `Funding below 50% actively drains civic health every tick.`,
      metricDelta: `${healthFund}% budget`,
      overlay: 'services',
    });
  }
  if (steps.length === 0) {
    steps.push({
      id: 'health-healthy',
      severity: 'ok',
      headline: `Public health strong (${Math.round(civ.health)}/100)`,
      detail: `${hospitalAccess}% hospital access across ${scan.hospitals.length} clinic/hospital${scan.hospitals.length === 1 ? '' : 's'} and zero active plagues.`,
      metricDelta: `${Math.round(civ.health)}/100`,
      focusCoord: scan.hospitals[0] ? { x: scan.hospitals[0].x, y: scan.hospitals[0].y } : undefined,
      overlay: 'services',
    });
  }
  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Public Health',
    summary: status === 'healthy' ? `Public health is strong (${Math.round(civ.health)}/100).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseFire(_state: WorldState, civ: Civilization, _sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const steps: CausalStep[] = [];
  const fireFund = fundingPct(civ, 'fire');
  const fireCoverPct = scan.buildingCount > 0 ? Math.round((scan.fireCoveredCount / scan.buildingCount) * 100) : 100;

  if (scan.fireSpots.length > 0) {
    const spot = worstProblemSpot(scan.fireSpots) ?? scan.fireSpots[0];
    steps.push({
      id: 'fire-active',
      severity: 'critical',
      headline: `${scan.fireSpots.length} active fire${scan.fireSpots.length === 1 ? '' : 's'} burning!`,
      detail: `Blaze near ${coordLabel(spot)} threatens adjacent blocks. Dispatch a Fire Station or cast Rain Cloud immediately.`,
      metricDelta: `${scan.fireSpots.length} burning`,
      focusCoord: spot,
      fixTool: 'civ_fire',
      fixLabel: 'Build Fire Station',
      overlay: 'services',
    });
  }
  if (scan.uncoveredFireBuildings.length >= 5 && fireCoverPct < 60) {
    const spot = worstProblemSpot(scan.uncoveredFireBuildings);
    steps.push({
      id: 'fire-coverage',
      severity: fireCoverPct < 30 ? 'warn' : 'ok',
      headline: `Only ${fireCoverPct}% of buildings have Fire Station cover`,
      detail: `${scan.uncoveredFireBuildings.length} structures around ${spot ? coordLabel(spot) : 'outer blocks'} sit outside fire engine reach.`,
      metricDelta: `${fireCoverPct}% covered`,
      focusCoord: spot,
      fixTool: 'civ_fire',
      fixLabel: 'Build Fire Station',
      overlay: 'services',
    });
  }
  if (fireFund < 80) {
    steps.push({
      id: 'fire-funding',
      severity: 'warn',
      headline: `Fire department funding at ${fireFund}%`,
      detail: `Low funding slows fire engine response and shrinks coverage radius.`,
      metricDelta: `${fireFund}% budget`,
      overlay: 'services',
    });
  }
  if (steps.length === 0) {
    steps.push({
      id: 'fire-healthy',
      severity: 'ok',
      headline: `Zero active fires (${fireCoverPct}% covered)`,
      detail: `${scan.fireStations.length} Fire Station${scan.fireStations.length === 1 ? '' : 's'} standing ready at ${fireFund}% funding.`,
      metricDelta: `${fireCoverPct}% covered`,
      focusCoord: scan.fireStations[0] ? { x: scan.fireStations[0].x, y: scan.fireStations[0].y } : undefined,
      overlay: 'services',
    });
  }
  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Fire Protection',
    summary: status === 'healthy' ? `No active fires (${fireCoverPct}% coverage).` : steps[0].headline,
    status,
    steps,
  };
}

function diagnoseWaste(_state: WorldState, civ: Civilization, sys: CitySystemsReport, scan: CivTileScan): CausalChain {
  const ledger = civ.utilityLedger?.waste;
  const gen = ledger?.generatedPerTick ?? civ.wasteGeneratedPerTick ?? 0;
  const cap = ledger?.disposalCapPerTick ?? 0;
  const steps: CausalStep[] = [];

  if (gen > 0 && cap < gen) {
    const shortPct = Math.round(((gen - cap) / gen) * 100);
    steps.push({
      id: 'waste-capacity',
      severity: shortPct >= 25 ? 'critical' : 'warn',
      headline: `Waste disposal short -${shortPct}%`,
      detail: `City generates ${fmt1(gen)} t/tick against ${fmt1(cap)} t/tick disposal capacity.`,
      metricDelta: `-${fmt1(gen - cap)} t/t`,
      fixTool: civ.era >= 2 ? 'civ_sanitation' : 'civ_landfill',
      fixLabel: civ.era >= 2 ? 'Build Recycling' : 'Build Landfill',
      overlay: 'utilities',
    });
  }

  if (scan.fullLandfills.length > 0) {
    const lf = scan.fullLandfills[0];
    const fill = Math.round(lf.landfillFill ?? 0);
    steps.push({
      id: `waste-landfill-${lf.x}-${lf.y}`,
      severity: fill >= 95 ? 'critical' : 'warn',
      headline: `Landfill at ${coordLabel(lf)} is ${fill}% full`,
      detail: `A full landfill stops accepting trash. Add Recycling Works or a Waste-to-Energy Incinerator to reclaim space.`,
      metricDelta: `${fill}% full`,
      focusCoord: { x: lf.x, y: lf.y },
      fixTool: civ.era >= 2 ? 'civ_incinerator' : 'civ_landfill',
      fixLabel: civ.era >= 2 ? 'Build Incinerator' : 'Build Landfill',
      overlay: 'utilities',
    });
  }

  if (scan.trashSpots.length > 0 || sys.avgWaste >= PILED_TRASH_LOAD) {
    const spot = worstProblemSpot(scan.trashSpots);
    steps.push({
      id: 'waste-piled',
      severity: scan.trashSpots.length >= 6 ? 'critical' : 'warn',
      headline: `Trash piling up on ${scan.trashSpots.length} lot${scan.trashSpots.length === 1 ? '' : 's'}`,
      detail: `Sanitation trucks are not reaching blocks around ${spot ? coordLabel(spot) : 'the city'} fast enough.`,
      metricDelta: `${sys.avgWaste} avg trash`,
      focusCoord: spot,
      fixTool: 'civ_sanitation',
      fixLabel: 'Build Recycling Works',
      overlay: 'utilities',
    });
  }

  if (steps.length === 0) {
    steps.push({
      id: 'waste-healthy',
      severity: 'ok',
      headline: `Sanitation keeping streets clean`,
      detail: `${scan.wasteSites.length} disposal site${scan.wasteSites.length === 1 ? '' : 's'} (${fmt1(cap)} t/tick cap vs ${fmt1(gen)} t/tick generated, avg load ${sys.avgWaste}).`,
      metricDelta: `${sys.avgWaste} avg load`,
      focusCoord: scan.wasteSites[0] ? { x: scan.wasteSites[0].x, y: scan.wasteSites[0].y } : undefined,
      overlay: 'utilities',
    });
  }

  const status = computeStatusFromSteps(steps);
  return {
    subject: 'Sanitation & Waste',
    summary: status === 'healthy' ? `Waste collection is keeping up (${fmt1(cap)}/${fmt1(gen)} t/tick).` : steps[0].headline,
    status,
    steps,
  };
}

/**
 * Explains the exact cause-and-effect chain behind any top-bar resource or city system metric.
 * Pure, deterministic, read-only over `WorldState`.
 */
export function diagnoseMetric(state: WorldState, metric: WhyMetricId): CausalChain {
  const civ = state.getChosenCiv();
  const scan = scanCivTiles(state, civ.id);
  const sys = getReadOnlySystems(state, civ) ?? buildFallbackSystemsReport(state, civ, scan);

  switch (metric) {
    case 'power':
      return diagnosePower(state, civ, sys, scan);
    case 'water':
      return diagnoseWater(state, civ, sys, scan);
    case 'food':
      return diagnoseFood(state, civ, getSafeEconomy(state, civ, sys), scan);
    case 'wood':
      return diagnoseWood(state, civ, getSafeEconomy(state, civ, sys), scan);
    case 'stone':
      return diagnoseStone(state, civ, getSafeEconomy(state, civ, sys), scan);
    case 'gold':
      return diagnoseGold(state, civ, getSafeEconomy(state, civ, sys), scan);
    case 'faith':
      return diagnoseFaith(state, civ, getSafeEconomy(state, civ, sys), scan);
    case 'population':
      return diagnosePopulation(state, civ, sys, getSafeEconomy(state, civ, sys), scan);
    case 'housing':
      return diagnoseHousing(state, civ, sys, scan);
    case 'happiness':
      return diagnoseHappiness(state, civ, sys);
    case 'traffic':
      return diagnoseTrafficMetric(state, civ, sys, scan);
    case 'pollution':
      return diagnosePollution(state, civ, sys, scan);
    case 'crime':
      return diagnoseCrime(state, civ, sys, scan);
    case 'health':
      return diagnoseHealth(state, civ, sys, scan);
    case 'fire':
      return diagnoseFire(state, civ, sys, scan);
    case 'waste':
      return diagnoseWaste(state, civ, sys, scan);
  }
}

// ============================================================================
// Building / Tile Diagnostics
// ============================================================================

/**
 * Explains why a specific tile or building is struggling, vacant, unpowered, unwatered,
 * road-disconnected, polluted, high-crime, or thriving — with concrete root causes and actions.
 * Pure, deterministic, read-only over `WorldState`.
 */
export function diagnoseBuilding(state: WorldState, tx: number, ty: number): CausalChain {
  const rawTile = state.tiles[ty]?.[tx];
  if (!rawTile) {
    return {
      subject: `Tile (${tx}, ${ty})`,
      summary: 'Tile is outside the map bounds.',
      status: 'strained',
      steps: [
        {
          id: 'tile-oob',
          severity: 'warn',
          headline: 'Coordinates outside map',
          detail: `Valid map coordinates are 0..${MAP_SIZE - 1}.`,
        },
      ],
    };
  }

  // Resolve multi-tile secondary cells to their primary building tile for accurate diagnosis
  const primaryTile =
    rawTile.multiTileOrigin && state.tiles[rawTile.multiTileOrigin.y]?.[rawTile.multiTileOrigin.x]
      ? state.tiles[rawTile.multiTileOrigin.y][rawTile.multiTileOrigin.x]
      : rawTile;
  const tile = primaryTile;
  const coord: Coord = { x: tile.x, y: tile.y };
  const ownerCiv = (tile.ownerCivId !== null ? state.getCiv(tile.ownerCivId) : undefined) ?? state.getChosenCiv();
  const era = ownerCiv.era;
  const district =
    tile.districtId != null ? (state.districts ?? []).find((d) => d.id === tile.districtId) : undefined;
  const districtTag = district ? ` · ${district.name}` : '';

  // Bare ground / natural tile
  if (tile.structure === 'none') {
    const rec = recommendSmartToolForTile(tile, era);
    const subject = `Open Land at ${coordLabel(coord)}${districtTag}`;
    const steps: CausalStep[] = [
      {
        id: 'land-status',
        severity: 'ok',
        headline: rec.label,
        detail: `${rec.reason} Terrain: ${tile.terrain}, fertility ${Math.round(tile.fertility)}%, elevation ${tile.elevation}.`,
        focusCoord: coord,
        fixTool: rec.tool !== 'inspect' ? rec.tool : undefined,
        fixLabel: rec.tool !== 'inspect' ? rec.label : undefined,
        overlay: tile.resourceNode !== 'none' ? 'resources' : 'zoning',
      },
    ];
    return {
      subject,
      summary: rec.reason,
      status: 'healthy',
      steps,
    };
  }

  const label = structureLabel(tile.structure);
  const subject = `${label} at ${coordLabel(coord)}${districtTag}`;
  const sys = getReadOnlySystems(state, ownerCiv);
  const steps: CausalStep[] = [];

  // 1. Active Fire
  if (tile.onFire > 0) {
    const target = locateSmartFixTarget(state.tiles, tile.x, tile.y, {
      tool: 'civ_fire',
      label: 'Build Fire Station',
      reason: 'Active fire',
    });
    steps.push({
      id: 'bldg-fire',
      severity: 'critical',
      headline: `${label} is on fire!`,
      detail: `Active blaze will collapse this building into ruins unless doused by a Fire Station or Rain Cloud.`,
      focusCoord: target?.focus ?? coord,
      fixTool: 'civ_fire',
      fixLabel: 'Build Fire Station',
      overlay: 'services',
    });
  }

  // 2. Plague / Flood
  if (tile.plagueTimer > 0) {
    steps.push({
      id: 'bldg-plague',
      severity: 'critical',
      headline: 'Plague outbreak on this lot',
      detail: `Illness is halting normal activity and risking spread to neighboring lots. Build a Hospital nearby.`,
      focusCoord: coord,
      fixTool: 'civ_hospital',
      fixLabel: 'Build Hospital',
      overlay: 'services',
    });
  }
  if ((tile.floodTimer ?? 0) > 0) {
    steps.push({
      id: 'bldg-flood',
      severity: 'critical',
      headline: 'Flooded site',
      detail: `Floodwaters are disrupting this lot. Coastal Seawalls or Flood Dams prevent storm surges.`,
      focusCoord: coord,
      fixTool: 'civ_seawall',
      fixLabel: 'Build Seawall',
      overlay: 'threats',
    });
  }

  // 3. Ruins
  if (tile.structure === 'ruins') {
    steps.push({
      id: 'bldg-ruins',
      severity: 'warn',
      headline: tile.excavated ? 'Collapsed ruins occupying lot' : 'Unexcavated ruins on lot',
      detail: tile.excavated
        ? `Clear the rubble so this lot can redevelop.`
        : `Clear or excavate the ruins to reclaim the site (and uncover artifacts if ancient).`,
      focusCoord: coord,
      fixTool: 'smite_clear',
      fixLabel: tile.excavated ? 'Clear Ruins' : 'Excavate Ruins',
    });
  }

  // 4. Vacant / Closed business
  if (isVacant(tile)) {
    const notice = vacantBuildingNotice(tile) ?? 'This business closed due to poor local viability.';
    const zCat = getStructureZoneCategory(tile.structure);
    const fixTool: ToolId =
      tile.missingUtility === 'road'
        ? 'civ_road'
        : tile.missingUtility === 'power'
          ? 'civ_power'
          : tile.missingUtility === 'water'
            ? 'civ_aqueduct'
            : tile.missingUtility === 'job'
              ? 'zone_res'
              : zCat === 'industrial'
                ? 'civ_road'
                : 'zone_res';
    steps.push({
      id: 'bldg-vacant',
      severity: 'critical',
      headline: `${label} is closed (vacant)`,
      detail: notice,
      focusCoord: coord,
      fixTool,
      fixLabel: TOOL_DEFS[fixTool]?.shortLabel ?? 'Fix Lot',
      overlay: tile.missingUtility === 'road' ? 'network_gaps' : 'zoning',
    });
  }

  // 5. Road disconnected
  if (isBuildingRoadDisconnected(state.tiles, tile)) {
    const target = locateSmartFixTarget(state.tiles, tile.x, tile.y, {
      tool: 'civ_road',
      label: 'Link Road',
      reason: 'Missing road access',
    });
    const gapCoord = target?.spot?.[0] ?? target?.focus ?? coord;
    steps.push({
      id: 'bldg-no-road',
      severity: 'critical',
      headline: `No connected road reaches ${label}`,
      detail:
        target && target.spot.length > 0
          ? `Building is isolated (-45% capacity, no deliveries or responders). Lay ${target.spot.length} road tile${target.spot.length === 1 ? '' : 's'} starting at ${coordLabel(gapCoord)} to bridge the gap.`
          : `Building is isolated from the street network (-45% capacity, no deliveries or emergency access).`,
      metricDelta: '-45% output',
      focusCoord: gapCoord,
      fixTool: 'civ_road',
      fixLabel: 'Link Road',
      overlay: 'network_gaps',
    });
  }

  // 6. Unpowered
  if (tile.missingUtility === 'power' || (tile.powered === false && needsRoadAccess(tile.structure))) {
    const ledgerP = ownerCiv.utilityLedger?.power;
    const supply = ledgerP?.supplyMw ?? sys?.powerCapacity ?? 0;
    const demand = ledgerP?.demandMw ?? sys?.powerDemand ?? 0;
    const cityDeficit = demand > 0 && supply < demand;
    const nearestPlant = findNearestMatchingTile(
      state.tiles,
      tile.x,
      tile.y,
      40,
      (t) => t.ownerCivId === ownerCiv.id && isPowerSourceType(t.structure)
    );
    const target = locateSmartFixTarget(state.tiles, tile.x, tile.y, {
      tool: 'civ_power',
      label: 'Add Power',
      reason: 'Missing power',
    });
    const fixTool: ToolId = !cityDeficit && era >= 2 && nearestPlant ? 'civ_substation' : 'civ_power';
    steps.push({
      id: 'bldg-no-power',
      severity: 'critical',
      headline: cityDeficit ? `Unpowered due to citywide power deficit` : `Unpowered — outside electrical grid reach`,
      detail: cityDeficit
        ? `City grid supplies ${fmt1(supply)} MW vs ${fmt1(demand)} MW demand. Add power generation to bring this lot online.`
        : nearestPlant
          ? `Nearest generator is ${structureLabel(nearestPlant.structure)} at ${coordLabel(nearestPlant)}, but power does not reach here via streets/relays.`
          : `No power works are connected to this neighborhood yet.`,
      focusCoord: target?.spot?.[0] ?? (nearestPlant ? { x: nearestPlant.x, y: nearestPlant.y } : coord),
      fixTool,
      fixLabel: fixTool === 'civ_substation' ? 'Build Substation' : 'Add Power',
      overlay: 'utilities',
    });
  }

  // 7. Unwatered
  if (tile.missingUtility === 'water' || (tile.watered === false && needsRoadAccess(tile.structure))) {
    const target = locateSmartFixTarget(state.tiles, tile.x, tile.y, {
      tool: 'civ_aqueduct',
      label: 'Lay Water Main',
      reason: 'Missing water',
    });
    steps.push({
      id: 'bldg-no-water',
      severity: 'critical',
      headline: `${label} has no water service`,
      detail:
        target && target.spot.length > 0
          ? `No water pipe or aqueduct feeds this block. Drag a Water Main along the adjacent street at ${coordLabel(target.spot[0])}.`
          : `Connect an Aqueduct, Water Main, or Water Pump to supply this building.`,
      focusCoord: target?.spot?.[0] ?? coord,
      fixTool: 'civ_aqueduct',
      fixLabel: era >= 3 ? 'Lay Water Main' : 'Build Aqueduct',
      overlay: 'utilities',
    });
  }

  // 8. Missing Workers / Jobs
  if (tile.missingUtility === 'job') {
    const zCat = getStructureZoneCategory(tile.structure);
    const isHome = zCat === 'residential' || zCat === 'mixed';
    steps.push({
      id: 'bldg-no-jobs',
      severity: 'warn',
      headline: isHome ? 'Residents cannot reach nearby jobs' : 'Building is short of workers',
      detail: isHome
        ? `Zone Commercial, Mixed-Use, or Industrial districts within commuting distance or connect transit.`
        : `Zone more Residential or Mixed-Use homes nearby or run Bus/Metro transit so workers can commute here.`,
      focusCoord: coord,
      fixTool: isHome ? 'zone_com' : 'zone_res',
      fixLabel: isHome ? 'Zone Commercial' : 'Zone Residential',
      overlay: 'zoning',
    });
  }

  // 9. Retail Stockout
  if (tile.stockout) {
    const nearProb = (ownerCiv.supplyChainReport?.problems ?? []).find(
      (p) => Math.hypot(p.x - tile.x, p.y - tile.y) <= 24
    );
    steps.push({
      id: 'bldg-stockout',
      severity: 'warn',
      headline: `Shop out of stock (supply chain bottleneck)`,
      detail: nearProb
        ? `${nearProb.title}: ${nearProb.detail}`
        : `Delivery trucks cannot bring goods from farms or factories. Check road links or build a nearby Warehouse.`,
      focusCoord: nearProb ? { x: nearProb.x, y: nearProb.y } : coord,
      fixTool: nearProb?.cause === 'no_road_link' ? 'civ_road' : 'civ_warehouse',
      fixLabel: nearProb?.cause === 'no_road_link' ? 'Link Road' : 'Build Warehouse',
      overlay: 'trade',
    });
  }

  // 10. Heavy Pollution (trace nearest polluter!)
  if ((tile.pollution ?? 0) >= 45 && !POLLUTING_STRUCTURES.has(tile.structure)) {
    const polluter = findNearestMatchingTile(
      state.tiles,
      tile.x,
      tile.y,
      10,
      (t) => POLLUTING_STRUCTURES.has(t.structure) || (t.structure === 'ruins' && (t.falloutUntil ?? 0) > state.totalTicks)
    );
    steps.push({
      id: 'bldg-pollution',
      severity: (tile.pollution ?? 0) >= 65 ? 'critical' : 'warn',
      headline: `Heavy smog (${Math.round(tile.pollution ?? 0)} pollution)`,
      detail: polluter
        ? `${structureLabel(polluter.structure)} at ${coordLabel(polluter)} is blanketing this lot in smog, depressing land value and resident health.`
        : `Local air pollution is depressing land value and citizen wellbeing. Plant Civic Parks to scrub smog.`,
      metricDelta: `${Math.round(tile.pollution ?? 0)} smog`,
      focusCoord: polluter ? { x: polluter.x, y: polluter.y } : coord,
      fixTool: 'civ_park',
      fixLabel: 'Plant Civic Park',
      overlay: 'threats',
    });
  }

  // 11. High Crime
  if ((tile.crimeRisk ?? 0) >= 55) {
    const target = locateSmartFixTarget(state.tiles, tile.x, tile.y, {
      tool: 'civ_police',
      label: 'Build Precinct',
      reason: 'High crime',
    });
    steps.push({
      id: 'bldg-crime',
      severity: (tile.crimeRisk ?? 0) >= 75 ? 'critical' : 'warn',
      headline: `High crime risk (${Math.round(tile.crimeRisk ?? 0)}/100)`,
      detail: `${tile.safetyCoverage ? 'Local precinct is overloaded' : 'Outside Police Precinct patrol radius'}. Place a Precinct Watch nearby.`,
      metricDelta: `${Math.round(tile.crimeRisk ?? 0)} crime`,
      focusCoord: target?.spot?.[0] ?? coord,
      fixTool: 'civ_police',
      fixLabel: 'Build Precinct',
      overlay: 'services',
    });
  }

  // 12. Piled Waste
  if ((tile.wasteLoad ?? 0) >= PILED_TRASH_LOAD) {
    steps.push({
      id: 'bldg-waste',
      severity: (tile.wasteLoad ?? 0) >= 80 ? 'critical' : 'warn',
      headline: `Piled trash (${Math.round(tile.wasteLoad ?? 0)} load)`,
      detail: `Sanitation trucks are not clearing waste here fast enough. Add a Recycling Center or disposal capacity.`,
      metricDelta: `${Math.round(tile.wasteLoad ?? 0)} trash`,
      focusCoord: coord,
      fixTool: 'civ_sanitation',
      fixLabel: 'Build Recycling Works',
      overlay: 'utilities',
    });
  }

  // 13. Congested road / heavy traffic
  if ((tile.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD) {
    const rec = recommendSmartToolForTile(tile, era);
    const target = locateSmartFixTarget(state.tiles, tile.x, tile.y, rec);
    steps.push({
      id: 'bldg-traffic',
      severity: (tile.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD * 1.2 ? 'critical' : 'warn',
      headline: `Congested street (${Math.round(tile.trafficLoad ?? 0)}% load)`,
      detail: rec.reason,
      metricDelta: `${Math.round(tile.trafficLoad ?? 0)}% load`,
      focusCoord: target?.focus ?? coord,
      fixTool: rec.tool === 'inspect' ? 'civ_road' : rec.tool,
      fixLabel: rec.tool === 'civ_subway' ? 'Bore Subway' : rec.tool === 'civ_roundabout' ? 'Place Roundabout' : 'Widen Street',
      overlay: 'traffic',
    });
  }

  // 14. Utility-specific checks (Coal Power Plant, Water Pump, Landfill, Mines)
  if (tile.structure === 'power_plant' && !isBuildingRoadDisconnected(state.tiles, tile)) {
    const coalMine = findNearestMatchingTile(
      state.tiles,
      tile.x,
      tile.y,
      MAP_SIZE,
      (t) => t.ownerCivId === ownerCiv.id && t.structure === 'coal_mine'
    );
    if (coalMine && !areBuildingsRoadLinked(state.tiles, tile, coalMine)) {
      steps.push({
        id: 'bldg-coal-link',
        severity: 'warn',
        headline: `No road link to Coal Mine at ${coordLabel(coalMine)}`,
        detail: `Connecting this Coal Power Plant to your Coal Mine unlocks +12% domestic coal output.`,
        metricDelta: '-12% MW bonus',
        focusCoord: { x: coalMine.x, y: coalMine.y },
        fixTool: 'civ_road',
        fixLabel: 'Link Road',
        overlay: 'network_gaps',
      });
    }
  }
  if (tile.structure === 'water_pump' && isPumpContaminated(state, tile)) {
    const contam = Math.round(intakeContamination(state.tiles, tile));
    const outfall = findNearestMatchingTile(state.tiles, tile.x, tile.y, 12, (t) => t.structure === 'sewage_outfall');
    steps.push({
      id: 'bldg-pump-contam',
      severity: contam >= 50 ? 'critical' : 'warn',
      headline: `Intake water ${contam}% contaminated`,
      detail: outfall
        ? `Sewage Outfall at ${coordLabel(outfall)} is polluting this pump's water source, cutting output by ${contam}%.`
        : `Polluted intake water is reducing pump capacity by ${contam}%.`,
      metricDelta: `-${contam}% output`,
      focusCoord: outfall ? { x: outfall.x, y: outfall.y } : coord,
      fixTool: era >= 2 ? 'civ_water_treatment' : 'civ_sewage_plant',
      fixLabel: era >= 2 ? 'Build Water Treatment' : 'Build Sewage Plant',
      overlay: 'utilities',
    });
  }
  if (tile.structure === 'landfill' && (tile.landfillFill ?? 0) >= 85) {
    const fill = Math.round(tile.landfillFill ?? 0);
    steps.push({
      id: 'bldg-landfill-full',
      severity: fill >= 95 ? 'critical' : 'warn',
      headline: `Landfill ${fill}% full`,
      detail: `When full, trash stops clearing into this site. Build an Incinerator or Recycling Works to relieve it.`,
      metricDelta: `${fill}% full`,
      focusCoord: coord,
      fixTool: era >= 2 ? 'civ_incinerator' : 'civ_sanitation',
      fixLabel: era >= 2 ? 'Build Incinerator' : 'Build Recycling',
      overlay: 'utilities',
    });
  }
  if (tile.structure === 'coal_mine' && (tile.resourceNode !== 'coal' || tile.resourceAmount <= 0)) {
    steps.push({
      id: 'bldg-coal-exhausted',
      severity: 'warn',
      headline: 'Coal seam exhausted',
      detail: `No coal remains under this mine. Open the Resources layer to locate a fresh coal seam.`,
      focusCoord: coord,
      fixTool: 'smite_clear',
      fixLabel: 'Clear Mine',
      overlay: 'resources',
    });
  }
  if (tile.structure === 'oil_derrick' && (tile.resourceNode !== 'oil' || tile.resourceAmount <= 0)) {
    steps.push({
      id: 'bldg-oil-exhausted',
      severity: 'warn',
      headline: 'Oil field exhausted',
      detail: `No crude oil remains under this derrick. Open the Resources layer to find another field.`,
      focusCoord: coord,
      fixTool: 'smite_clear',
      fixLabel: 'Clear Derrick',
      overlay: 'resources',
    });
  }

  // 15. Under construction note
  if (tile.buildProgress < 100 && tile.structure !== 'ruins') {
    steps.push({
      id: 'bldg-building',
      severity: 'ok',
      headline: `Under construction (${Math.round(tile.buildProgress)}% complete)`,
      detail: `Builders are finishing this ${label}. Full output begins once construction reaches 100%.`,
      metricDelta: `${Math.round(tile.buildProgress)}%`,
      focusCoord: coord,
    });
  }

  // 16. Thriving building (no issues)
  if (steps.length === 0) {
    const positives: string[] = [];
    if (tile.powered !== false) positives.push('Powered');
    if (tile.watered !== false) positives.push('Watered');
    if (tile.roadConnected !== false) positives.push('Road-linked');
    if (tile.landValue !== undefined) positives.push(`Land Value ${Math.round(tile.landValue)}`);
    if ((tile.transitCoverage ?? 0) >= 30) positives.push(`Transit ${Math.round(tile.transitCoverage ?? 0)}%`);
    if (tile.fireCoverage) positives.push('Fire covered');
    if (tile.safetyCoverage) positives.push('Police covered');

    steps.push({
      id: 'bldg-thriving',
      severity: 'ok',
      headline: `${label} is thriving (Level ${tile.level})`,
      detail: positives.length > 0 ? `Active strengths: ${positives.join(' · ')}.` : `Operating smoothly with no detected bottlenecks.`,
      metricDelta: tile.landValue !== undefined ? `LV ${Math.round(tile.landValue)}` : `Lv ${tile.level}`,
      focusCoord: coord,
      overlay: 'land_value',
    });
  }

  const status = computeStatusFromSteps(steps);
  const summary =
    status === 'healthy'
      ? `${label} at ${coordLabel(coord)} is operating smoothly.`
      : `${label} has ${steps.filter((s) => s.severity !== 'ok').length} active issue${steps.filter((s) => s.severity !== 'ok').length === 1 ? '' : 's'}: ${steps[0].headline}.`;

  return {
    subject,
    summary,
    status,
    steps,
  };
}
