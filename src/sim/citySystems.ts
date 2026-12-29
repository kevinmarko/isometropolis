import {
  addFarEducation,
  buildServiceStations,
  campusLevelScale,
  computeServiceCapacity,
  getServiceLandValueDebtGrid,
  getStationLoad,
  tileHousingCapacity,
  type HousingEntry,
} from './serviceCapacity.ts';
import {
  CAMPUS_TIER_EFFECTS,
  evaluateCampusSynergy,
  setCampusTechZones,
  type CampusEvaluation,
  type CampusTechZone,
} from './campusSynergy.ts';
import {
  evaluateThemeParkSynergy,
  type ThemeParkEvaluation,
  type ThemeParkLotInfo,
} from './themeParkSynergy.ts';
import { isTelecomNodeStructure, stampTelecomGrid } from './telecom.ts';
import { stampOrdinanceLooks } from './ordinanceLooks.ts';
import { type ElRailRampSyncSource, syncElRailRamps } from './elRailRamps.ts';
import {
  BRIDGE_KIND_DEFS,
  CAMPUS_STRUCTURES,
  ROAD_STYLE_DEFS,
  THEME_PARK_STRUCTURES,
  getDepartmentBudgetMult,
  getEffectiveRoadStyle,
  getMultiTileSize,
  getStructureZoneCategory,
  hasSubwayStation,
  isViaductStation,
  hasWaterConduit,
  isHighwayTile,
  isMegaWonder,
  isMultiTile,
  isMultiTilePrimary,
  getStructureServiceRadius,
  lotAreaRatio,
  lotCapacityMult,
  lotRadiusMult,
  withinFootprintRadius,
  CONGESTED_TRAFFIC_LOAD,
  PARK_STYLE_DEFS,
} from './constants.ts';
import { roadSpec, STREET_CAPACITY, STREET_LOAD_CAP } from './roadSpec.ts';
import { computeActiveDealsEffects } from './deals.ts';
import { isRoadPassable } from './maritime.ts';
import { getNightModifiers, getSeasonalModifiers } from './seasons.ts';
import {
  isPowerSourceType,
  isWasteSiteType,
  isWaterSourceType,
} from './utilities/common.ts';
import { sewageLandValuePenalty, waterSourceSeedRadius } from './utilities/water.ts';
import {
  ECO_ARCOLOGY_AIR_PEAK,
  ECO_ARCOLOGY_AIR_RADIUS,
  ECO_ARCOLOGY_TRANSIT_PEAK,
  ECO_ARCOLOGY_TRANSIT_RADIUS,
  isEcoArcologyOnline,
} from './cleanTech/ecoArcology.ts';
import {
  FALLOUT_RADIUS,
  HELIO_GLARE_LAND_VALUE,
  HELIO_GLARE_RADIUS,
  falloutPollution,
  powerWirelessRadius,
} from './utilities/power.ts';
import { landfillNuisanceScale, wasteCollectionRadius } from './utilities/waste.ts';
import {
  evaluateServiceExtensions,
  getActiveFieldExtensionBonuses,
  getStationExtensionBonus,
  getStationExtensionBonusByTiles,
  isExtensibleService,
  isServiceExtension,
} from './serviceExtensions.ts';
import { runMultiModalTrafficSolver, stampRoadWithin4 } from './trafficSolver.ts';
import { evaluateAerialTransitNetwork, stampAerialTransitGrids } from './aerialTransit.ts';
import { paintBikeShareDock } from './microMobility.ts';
import { getDistrictStreetReliefMult, getHigherCongestionTier } from './transitEconomics.ts';
import { isDistrictRenewalActive } from './neighborhoods.ts';
// [feat-district-identity]
import { districtIdentityLandValue, isIdentitySpec } from './districtIdentity.ts';
import { emergentTraitEffects } from './emergentTraits.ts';
// [/feat-district-identity]
import { isVacant } from './vacancy.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { activeReliefSitesForCiv, RELIEF_CONFIG } from './disasterRecovery.ts';
import {
  isFerryTerminalBlockaded,
  prepareEventSurgesForCitySystems,
  stampCurationLandValuePass,
} from './tourism.ts';
import {
  CityDistrict,
  CityOrdinanceId,
  Civilization,
  Coord,
  CrossCivLaborSummary,
  CurationState,
  DemographicsReport,
  EducationReport,
  MAP_SIZE,
  MigrationReport,
  NeighborContract,
  RushHourPhase,
  Season,
  SeaportExportReport,
  StructureType,
  Tile,
  TourismReport,
  TransitLine,
  UtilityShortage,
  WorkforceTiers,
  WorldContext,
} from '../types.ts';

export interface OrdinanceDef {
  id: CityOrdinanceId;
  label: string;
  baseUpkeep: number;
  perPopUpkeep: number;
  summary: string;
}

export const ORDINANCE_DEFS: Record<CityOrdinanceId, OrdinanceDef> = {
  transit_subsidy: {
    id: 'transit_subsidy',
    label: 'Free Transit & Road Maint.',
    baseUpkeep: 0.45,
    perPopUpkeep: 0.015,
    summary: '+25% speed on Streets & Bridges, -18% congestion, and steadier commuter flow.',
  },
  clean_air: {
    id: 'clean_air',
    label: 'Clean Air & Filters',
    baseUpkeep: 0.55,
    perPopUpkeep: 0.018,
    summary: 'Smokestack scrubbers cut industrial smog by 42% and raise Land Value (+8).',
  },
  night_markets: {
    id: 'night_markets',
    label: 'Night Markets & Guild Fair',
    baseUpkeep: 0.35,
    perPopUpkeep: 0.012,
    summary: '+14% retail & supply throughput across Markets, Taverns, and Emporiums.',
  },
  free_clinics: {
    id: 'free_clinics',
    label: 'Free Public Clinics',
    baseUpkeep: 0.5,
    perPopUpkeep: 0.02,
    summary: 'Boosts baseline citizen Health (+10), curbs plague spread, and supports city growth.',
  },
  zero_waste: {
    id: 'zero_waste',
    label: '♻️ Zero-Waste & Composting Mandate',
    baseUpkeep: 4,
    perPopUpkeep: 0.045,
    summary: 'Cuts trash generation by 25%, doubles natural landfill biodegradation, and pleases Ecologists.',
  },
  congestion_pricing: {
    id: 'congestion_pricing',
    label: '🚧 Congestion Pricing',
    baseUpkeep: 0.4,
    perPopUpkeep: 0.008,
    summary: '-20% street load and +5% income from tolls, but commuters resent the charge.',
  },
  green_roof_mandate: {
    id: 'green_roof_mandate',
    label: '🌿 Green Roof Mandate',
    baseUpkeep: 3,
    perPopUpkeep: 0.04,
    summary: '-10% smog and +4 Land Value as buildings go green, at a steep upkeep. Ecologists approve; Merchants grumble.',
  },
  nightlife_24h: {
    id: 'nightlife_24h',
    label: '🌃 24-Hour Nightlife District',
    baseUpkeep: 0.5,
    perPopUpkeep: 0.01,
    summary: '+10% retail throughput and livelier nights, but crime rises (+7) and the city never sleeps.',
  },
  historic_zone: {
    id: 'historic_zone',
    label: '🏛️ Historic Preservation Zone',
    baseUpkeep: 0.6,
    perPopUpkeep: 0.012,
    summary: 'Buildings 10+ years old are landmarked city-wide (no teardown, +5 Land Value, more heritage tourism), which slows redevelopment.',
  },
  seismic_code: {
    id: 'seismic_code',
    label: '🏗️ Seismic Building Code',
    baseUpkeep: 1.5,
    perPopUpkeep: 0.02,
    summary: 'Reinforces tall buildings and civic infrastructure, halving earthquake structural damage and collapse risk.',
  },
};

export function createDefaultOrdinances(): Record<CityOrdinanceId, boolean> {
  return {
    transit_subsidy: false,
    clean_air: false,
    night_markets: false,
    free_clinics: false,
    zero_waste: false,
    congestion_pricing: false,
    green_roof_mandate: false,
    nightlife_24h: false,
    historic_zone: false,
    seismic_code: false,
  };
}

export interface SectorBreakdownRow {
  sector: string;
  structures: number;
  jobsOrCap: string;
  utilityPct: string;
  efficiency: string;
}

export function getRushHourPhase(dayTime: number): {
  id: RushHourPhase;
  label: string;
  icon: string;
  trafficMult: number;
} {
  if (dayTime >= 0.18 && dayTime <= 0.345) {
    return { id: 'morning_rush', label: 'Morning Rush', icon: '🌅', trafficMult: 1.3 };
  }
  if (dayTime > 0.345 && dayTime <= 0.625) {
    return { id: 'midday_freight', label: 'Midday Freight', icon: '📦', trafficMult: 1.0 };
  }
  if (dayTime > 0.625 && dayTime <= 0.805) {
    return { id: 'evening_rush', label: 'Evening Commute', icon: '🌆', trafficMult: 1.28 };
  }
  return { id: 'quiet_night', label: 'Quiet Night', icon: '🌙', trafficMult: 0.55 };
}

/**
 * Per-civ tile census used by the faction/council simulation. It is accumulated inside the existing
 * owned-tile pass of `evaluateCitySystems` (no extra full-map scan) and exposed on `CitySystemsReport.factionScan`.
 */
export interface CivFactionTileScan {
  activePorts: number;
  blockadedPorts: number;
  parksAndBiodomes: number;
  shrinesAndWonders: number;
  culturalTemples: number;
  plaguedTiles: number;
  roadCount: number;
  avgRoadCondition: number;
  potholedRoadCount: number;
  /** Internal running total behind `avgRoadCondition`. */
  roadCondSum: number;
}


/** Adds one owned tile to a civ's faction census (same rules wherever it is called from). */
export function accumulateFactionTileScan(scan: CivFactionTileScan, t: Tile): void {
  if (t.plagueTimer > 0) scan.plaguedTiles++;
  if (t.structure === 'none' || t.structure === 'ruins' || t.buildProgress < 100) return;

  if (isRoadPassable(t)) {
    const cond = typeof t.roadCondition === 'number' ? t.roadCondition : 100;
    scan.roadCount++;
    scan.roadCondSum += cond;
    if (cond < 55) scan.potholedRoadCount++;
  }

  if (isMultiTile(t) && !isMultiTilePrimary(t)) return;

  const st = t.structure;
  if (st === 'dock' || st === 'cargo_seaport') {
    if (t.blockaded) scan.blockadedPorts++;
    else scan.activePorts++;
  } else if (st === 'park' || st === 'campsite' || st === 'naturist_camp') {
    scan.parksAndBiodomes += 1;
  } else if (st === 'zoo' || st === 'beach_resort') {
    scan.parksAndBiodomes += 2;
  } else if (st === 'botanical_dome' || st === 'world_tree_sanctum') {
    scan.parksAndBiodomes += 3;
  }

  if (st === 'shrine' || st === 'campus_chapel' || st === 'mage_tower' || st === 'wonder' || isMegaWonder(st)) {
    scan.shrinesAndWonders += st === 'wonder' || isMegaWonder(st) ? 2 : 1;
  } else if (
    st === 'amphitheater' ||
    st === 'opera_house' ||
    st === 'art_museum' ||
    st === 'natural_history_museum' ||
    st === 'arena'
  ) {
    scan.culturalTemples += 1;
  }
}

export function finalizeFactionTileScan(scan: CivFactionTileScan): CivFactionTileScan {
  scan.avgRoadCondition = scan.roadCount > 0 ? Math.round(scan.roadCondSum / scan.roadCount) : 100;
  return scan;
}

export interface CitySystemsReport {
  civId: number;
  /** Faction census from the shared tile pass; consumers fall back to their own scan when absent. */
  factionScan?: CivFactionTileScan;
  workforce: number;
  jobsAvailable: number;
  comJobs: number;
  indJobs: number;
  employmentPct: number;
  staffingMult: number;
  goodsProduced: number;
  domesticGoodsProduced?: number;
  goodsDemanded: number;
  supplyChainPct: number;
  retailMult: number;
  roadTiles: number;
  connectedRoadPct: number;
  avgTraffic: number;
  congestedRoads: number;
  poweredPct: number;
  wateredPct: number;
  unroadedBuildings: number;
  unwateredBuildings: number;
  unpoweredBuildings: number;
  joblessBuildings?: number;
  waterStageActive: boolean;
  powerStageActive: boolean;
  powerDemand?: number;
  powerCapacity?: number;
  powerLoadPct?: number;
  seasonPowerMult?: number;
  nightPowerMult?: number;
  seaportExport?: SeaportExportReport;
  neighborContracts?: NeighborContract[];
  crossCivLabor?: CrossCivLaborSummary;
  ferryLinesCount?: number;
  avgLandValue: number;
  avgPollution: number;
  transitPct: number;
  transitLinesCount: number;
  servicePct: number;
  avgWaste: number;
  avgCrime: number;
  educationLevel: number;
  officeCount: number;
  districtCount: number;
  rushHourPhase: RushHourPhase;
  rushHourLabel: string;
  foodConsumedPerTick: number;
  taxGoldPerTick: number;
  ordinanceUpkeepPerTick: number;
  sectors: SectorBreakdownRow[];
  workforceTiers?: WorkforceTiers;
  demographics?: DemographicsReport;
  migration?: MigrationReport;
  archaeology?: CurationState;
  tourism?: TourismReport;
  educationReport?: EducationReport;
}

import {
  inBounds,
  clamp,
  ORTHO_DIRS,
  DIRS_8_X,
  DIRS_8_Y,
  setLastEvaluatedTiles,
  lastWearTickByGrid,
  ROAD_LINK_MAX_REACH,
  type StationNetworkEdge,
  isRoadLike,
  isRailTile,
  hasDiagCorridor,
  hasSubwayDiagCorridor,
  buildStationNetworkEdges,
  nearestStationsByDistance,
  chainStationNetworkEdges,
  findShortestGridPath,
  isPavedSlabTile,
  isTramStopTile,
  isNetworkAnchor,
  isNetworkAnchorTile,
  isCityBlockTile,
  wouldCreateRoad2x2,
  stampPlayerCleared,
  isPlayerCleared,
  connectSiteToRoadNetwork,
  isLocalBridgeConnectedWithoutCell,
  cleanupRedundantRoadBlobs,
  requiresRoadConnection,
  computeTileMissingUtility,
  linkDisconnectedRoadIslands,
} from './city/roadNetworkHelpers.ts';
import {
  LAND_BIT_NAV_WATER,
  STOP_BUS,
  STOP_TOUR_BUS,
  STOP_TRANSFER,
  TOTAL_TILES,
  aggregateCivReportsPass,
  createFactionTileScan,
  jobsProvidedBy,
  rebuildTransitLinesPass,
  worstOffLandValueCutoff,
} from './city/cityPasses.ts';
export { createFactionTileScan, jobsProvidedBy, worstOffLandValueCutoff };
export {
  ROAD_LINK_MAX_REACH,
  type StationNetworkEdge,
  isRoadLike,
  isRailTile,
  hasSubwayDiagCorridor,
  findShortestGridPath,
  isPavedSlabTile,
  isTramStopTile,
  wouldCreateRoad2x2,
  stampPlayerCleared,
  isPlayerCleared,
  connectSiteToRoadNetwork,
  cleanupRedundantRoadBlobs,
  requiresRoadConnection,
  computeTileMissingUtility,
  linkDisconnectedRoadIslands,
};
interface StampKernel {
  dx: Int8Array;
  dy: Int8Array;
  falloff: Float32Array;
  len: number;
}
const STAMP_KERNEL_CACHE = new Map<number, StampKernel>();

function getStampKernel(radius: number): StampKernel {
  let kernel = STAMP_KERNEL_CACHE.get(radius);
  if (kernel) return kernel;
  const maxDist = radius + 0.35;
  const denom = radius + 0.85;
  const dxs: number[] = [];
  const dys: number[] = [];
  const fos: number[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > maxDist) continue;
      const falloff = Math.max(0, 1 - d / denom);
      if (falloff > 0) {
        dxs.push(dx);
        dys.push(dy);
        fos.push(falloff);
      }
    }
  }
  kernel = {
    dx: Int8Array.from(dxs),
    dy: Int8Array.from(dys),
    falloff: Float32Array.from(fos),
    len: dxs.length,
  };
  STAMP_KERNEL_CACHE.set(radius, kernel);
  return kernel;
}

/** Per-world smoothed trafficLoad (unrounded), since the evaluation pass clears the tile field before the load pass. */
const SMOOTHED_ROAD_LOAD = new WeakMap<object, { load: Float32Array; buf: Float32Array | null; sum: number }>();

/** Forget the smoothed road load of a world (snapshot restore), so the next load does not blend with the old map. */
export function resetRoadLoadSmoothing(ctx: object): void {
  SMOOTHED_ROAD_LOAD.delete(ctx);
}
const EVAL_POLL_BUF = new Float32Array(TOTAL_TILES);
const EVAL_LV_BUF = new Float32Array(TOTAL_TILES);
const EVAL_EDU_BUF = new Float32Array(TOTAL_TILES);
const EVAL_TRANSIT_BUF = new Float32Array(TOTAL_TILES);
const EVAL_POWER_DIST_BUF = new Int16Array(TOTAL_TILES);
const EVAL_WATER_DIST_BUF = new Int16Array(TOTAL_TILES);
const EVAL_TRANSIT_DIST_BUF = new Int16Array(TOTAL_TILES);
const EVAL_TUNNEL_BUF = new Uint8Array(TOTAL_TILES);
const EVAL_BLOCK_VISITED_BUF = new Uint8Array(TOTAL_TILES);
const EVAL_WRAD_REM_BUF = new Int8Array(TOTAL_TILES);
const EVAL_WRAD_Q_IDX_BUF = new Int32Array(TOTAL_TILES * 4);
const EVAL_WRAD_Q_REM_BUF = new Int8Array(TOTAL_TILES * 4);
const EVAL_WRAD_Q_CIV_BUF = new Int16Array(TOTAL_TILES * 4);
const EVAL_RAD_REM_BUF = new Int8Array(TOTAL_TILES);
const EVAL_WATER_COMP_BUF = new Int32Array(TOTAL_TILES);
const EVAL_WATER_Q_BUF = new Int32Array(TOTAL_TILES);
const EVAL_MODE_MASK_BUF = new Uint8Array(TOTAL_TILES);
const EVAL_RAW_TRAFFIC_BUF = new Float32Array(TOTAL_TILES);
const EVAL_OWNER_BUF = new Int16Array(TOTAL_TILES);
const EVAL_LAND_BITS_BUF = new Uint8Array(TOTAL_TILES);
const LAND_BIT_NOT_WATER = 1;
const LAND_BIT_RAISED = 2;
const EVAL_Q_IDX_BUF = new Int32Array(TOTAL_TILES * 4);
const EVAL_Q_DIST_BUF = new Int16Array(TOTAL_TILES * 4);
const EVAL_Q_CIV_BUF = new Int16Array(TOTAL_TILES * 4);
const EVAL_WSEED_X_BUF = new Int16Array(TOTAL_TILES * 2);
const EVAL_WSEED_Y_BUF = new Int16Array(TOTAL_TILES * 2);
const EVAL_WSEED_CIV_BUF = new Int16Array(TOTAL_TILES * 2);
const EVAL_WSEED_RAD_BUF = new Uint8Array(TOTAL_TILES * 2);
/**
 * The world whose evaluation holds the shared EVAL_* buffers. A sliced evaluation keeps them while it is suspended, so
 * any other evaluation meanwhile allocates its own. Weak, so a world dropped mid-tick does not hold them for good.
 */
let evalBuffersOwner: WeakRef<WorldContext> | null = null;
let lastOwnerLandCtx: WeakRef<WorldContext> | null = null;
let lastOwnerLandTick = -1;
let lastOwnerLandStructVer = -1;
let lastRoadWithin4Ctx: WeakRef<WorldContext> | null = null;
let lastRoadWithin4Tick = -1;
let lastRoadWithin4StructVer = -1;
let postAiIncrementalEnabled = true;

/** Toggle post-AI incremental reuse flags (used by equivalence tests). */
export function setPostAiIncrementalEnabled(enabled: boolean): void {
  postAiIncrementalEnabled = enabled;
}
/** Per-tile `renderUtilityCode` from before an evaluateCitySystems pass, to mark the tiles whose look it changed. */
const EVAL_RENDER_CODE_BUF = new Int32Array(TOTAL_TILES);
/**
 * Double-buffered per-tile utility/service and transit-stop bitmasks for `evaluateCitySystemsSteps`, so `yield
 * 'cityEmitters'` and `yield 'cityUtilities'` never expose half-reset `Tile` flags to a frame drawn between slices.
 */
const EVAL_UTIL_FLAGS_BUF = new Uint8Array(TOTAL_TILES);
const EVAL_PREV_UTIL_FLAGS_BUF = new Uint8Array(TOTAL_TILES);
const EVAL_STOP_FLAGS_BUF = new Uint8Array(TOTAL_TILES);
const EVAL_PREV_STOP_FLAGS_BUF = new Uint8Array(TOTAL_TILES);
const UTIL_ROAD = 1 << 0;
const UTIL_WATER = 1 << 1;
const UTIL_POWER = 1 << 2;
const UTIL_FIRE = 1 << 3;
const UTIL_SAFE = 1 << 4;
const UTIL_SAN = 1 << 5;
const UTIL_RECYCLE = 1 << 6;
/** Set only in `prevUtilFlags` when one of the 6 always-boolean utility fields starts `undefined` (normalizes to `false`). */
const UTIL_HAD_UNDEF = 1 << 7;
/** Flag in a captured code: the tile's shortage is rewritten after Pass 3, so it is compared at the end instead. */
const RENDER_CODE_LATE = 128;
/** The shortage part of a render code, and its value for 'job'. */
const RENDER_CODE_SHORTAGE = 28;
const RENDER_CODE_JOB = 16;

/**
 * The derived utility fields evaluateCitySystems recomputes from scratch that the renderers draw and that are not
 * marked where they are written: power, the shortage icon, bus stops and tour bus stops (tram track marks itself in
 * stampTramRouteMasks). A tile whose code differs after the pass is marked dirty for the renderers. Fits in 7 bits.
 */
function renderUtilityCode(t: Tile): number {
  return renderCodeOf(t.powered, t.missingUtility, t.hasBusStop, t.hasTourBusStop);
}

/** `renderUtilityCode` from fields already read into locals (each Tile field read is a megamorphic lookup). */
function renderCodeOf(
  p: boolean | undefined,
  mu: UtilityShortage | undefined,
  busStop: boolean | undefined,
  tourBusStop?: boolean | undefined
): number {
  let code = p === true ? 2 : p === false ? 0 : 1;
  switch (mu) {
    case 'road':
      code += 4;
      break;
    case 'water':
      code += 8;
      break;
    case 'power':
      code += 12;
      break;
    case 'job':
      code += RENDER_CODE_JOB;
      break;
    default:
      break;
  }
  if (busStop) code += 32;
  if (tourBusStop) code += 64;
  return code;
}

/**
 * Calls `visit` on every tile whose shortage evaluateCitySystems rewrites after Pass 3: each multi-tile footprint
 * (the re-sync after Pass 3) and each job-check tile (the post-Pass-4 job pass). A tile may be visited twice.
 */
function forEachLateShortageTile(
  multiTilePrimaries: readonly Tile[],
  jobCheckTiles: readonly Tile[],
  visit: (x: number, y: number) => void
): void {
  for (let i = 0; i < multiTilePrimaries.length; i++) {
    const t = multiTilePrimaries[i];
    const { w: mw, h: mh } = getMultiTileSize(t);
    for (let dy = 0; dy < mh; dy++) {
      const y = t.y + dy;
      if (y >= MAP_SIZE) break;
      for (let dx = 0; dx < mw; dx++) {
        const x = t.x + dx;
        if (x >= MAP_SIZE) break;
        visit(x, y);
      }
    }
  }
  for (let i = 0; i < jobCheckTiles.length; i++) visit(jobCheckTiles[i].x, jobCheckTiles[i].y);
}

function isNavigableWaterFast(t: Tile | undefined): boolean {
  if (!t || t.terrain === 'lava') return false;
  if (
    t.structure === 'canal' ||
    t.structure === 'drawbridge' ||
    (t.structure === 'rail_bridge' && Boolean(t.underCanal))
  ) {
    return true;
  }
  if (t.elevation !== 0) return false;
  if (t.terrain !== 'water' && t.terrain !== 'deep_water') return false;
  if (t.structure === 'bridge') {
    return Boolean(t.bridgeKind && BRIDGE_KIND_DEFS[t.bridgeKind]?.shipClearance !== 'none');
  }
  if (t.structure === 'rail_bridge') {
    return !t.bridgeKind || BRIDGE_KIND_DEFS[t.bridgeKind]?.shipClearance !== 'none';
  }
  return t.structure === 'none' || t.structure === 'aqueduct';
}

/** Order-independent key for a pair of endpoint tiles, e.g. `12.40~30.8`. Used for stable transit line ids. */
export { evaluateCampusSynergy } from './campusSynergy.ts';

/** Road traffic a finished tile loads onto its frontage. A closed (vacant) business sends no customers, staff or freight. */
export function tileTrafficWeight(t: Tile): number {
  return isVacant(t) ? 0 : trafficWeightOf(t.structure, t.level);
}

function trafficWeightOf(st: StructureType, level: number): number {
  switch (st) {
    case 'apartment':
    case 'office_tower':
      return 15 + level * 2;
    case 'shophouse':
      return 14 + level;
    case 'mixed_block':
      return 17 + level;
    case 'mixed_tower':
      return 26 + level * 3;
    case 'stadium':
    case 'arena':
    case 'cargo_seaport':
    case 'regional_airport':
    case 'cruise_terminal':
      return 18 + (st === 'cargo_seaport' || st === 'regional_airport' || st === 'cruise_terminal' ? level : 0);
    case 'international_airport':
      return 24 + level * 2;
    case 'grand_hotel':
      return 16 + level * 2;
    case 'grand_central_hall':
      return 20 + level * 2;
    case 'transit_hub':
      return 16 + level * 2;
    case 'ferry_transit_hub':
      return 15 + level * 2;
    case 'eco_arcology':
      return 24 + level * 2;
    case 'airfield':
    case 'air_terminal':
    case 'cruise_pier':
      return 14 + level;
    case 'gondola_station':
    case 'funicular_station':
      return 10 + level;
    case 'craft_market':
    case 'gallery_loft':
      return 10 + level;
    case 'loft_apartments':
      return 12;
    case 'tour_bus_depot':
      return 12 + level;
    case 'opera_house':
    case 'solar_colossus':
    case 'poseidon_harbor':
    case 'titan_foundry':
    case 'world_tree_sanctum':
      return 14;
    case 'emporium':
    case 'department_store':
    case 'factory':
    case 'refinery':
    case 'auto_plant':
    case 'steel_mill':
      return 20 + level * 2;
    case 'semiconductor_fab':
      return 14 + level;
    case 'boutique_arcade':
    case 'showroom':
    case 'business_park':
    case 'data_center':
    case 'logistics_hub':
    case 'pharma_lab':
    case 'taproom':
    case 'cocktail_bar':
    case 'electronics_plant':
    case 'beach_resort':
    case 'zoo':
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'ferris_wheel':
    case 'water_park':
      return 14 + level;
    case 'food_plant':
    case 'brewery':
    case 'furniture_mill':
    case 'textile_plant':
    case 'bistro':
    case 'grocer':
    case 'theme_plaza':
      return 10 + level;
    case 'campsite':
    case 'naturist_camp':
      return 4;
    case 'market':
    case 'bank':
    case 'warehouse':
    case 'dock':
    case 'ferry_terminal':
    case 'airdock':
    case 'university':
    case 'jazz_club':
    case 'izakaya_alley':
    case 'rooftop_bar':
    case 'karaoke_tower':
    case 'nightclub':
    case 'cabaret_theater':
    case 'night_market':
    case 'neon_casino':
    case 'pool_hall':
    case 'card_room':
    case 'gay_bar':
    case 'botanical_dome':
    case 'museum':
    case 'art_museum':
    case 'natural_history_museum':
    case 'observation_tower':
    case 'service_plaza':
      return 13 + level;
    case 'courthouse':
    case 'post_office':
    case 'cathedral':
      return 9 + level;
    case 'town_hall':
    case 'villa':
    case 'townhouse':
    case 'workshop':
    case 'tavern':
    case 'hospital':
    case 'cemetery':
    case 'crematorium':
    case 'homeless_shelter':
    case 'academy':
    case 'library':
    case 'lecture_hall':
    case 'science_hall':
    case 'student_union':
    case 'campus_chapel':
    case 'amphitheater':
    case 'plasma_gasifier':
      return 9 + level;
    case 'house':
    case 'farm':
    case 'lumber_camp':
    case 'mine':
    case 'coal_mine':
    case 'oil_derrick':
    case 'power_plant':
    case 'school':
    case 'recycling_center':
      return 5 + level;
    case 'high_school':
      return 7 + level;
    case 'compost_yard':
      return 4 + level;
    default:
      return 0;
  }
}

/**
 * Road wear/repair used to run in each of the two evaluateCitySystems passes of a world tick; it now runs once (in
 * the advanceNeighborhoodTick pass) with its steps scaled by this, keeping the per-tick rate.
 */
const ROAD_WEAR_PASSES_PER_TICK = 2;

const LAST_SYSTEMS_CACHE = new WeakMap<
  WorldContext,
  {
    dirtyVersion: number;
    totalTicks: number;
    rushId: RushHourPhase;
    season: Season;
    reports: Map<number, CitySystemsReport>;
  }
>();

/**
 * The report of the most recent evaluateCitySystems call on `ctx` if it ran this world tick or the previous one, else
 * undefined (none yet, e.g. right after a load, or a stale one from before an in-place restore). Unlike
 * getCachedCitySystems it ignores tile changes since that call. For readers that only want recent aggregates, such as
 * the history chart sample taken at the start of a world tick (it sees the previous tick's last pass), and must not
 * pay for a fresh evaluation.
 */
export function getLatestCitySystemsReport(ctx: WorldContext, civId: number): CitySystemsReport | undefined {
  const entry = LAST_SYSTEMS_CACHE.get(ctx);
  if (!entry) return undefined;
  const age = ctx.totalTicks - entry.totalTicks;
  if (age !== 0 && age !== 1) return undefined;
  return entry.reports.get(civId);
}

export function getCachedCitySystems(ctx: WorldContext, civId: number): CitySystemsReport | undefined {
  const entry = LAST_SYSTEMS_CACHE.get(ctx);
  if (!entry) return undefined;
  const dirtyVersion = (ctx as { renderDirtyVersion?: number }).renderDirtyVersion ?? 0;
  if (
    entry.dirtyVersion !== dirtyVersion ||
    entry.totalTicks !== ctx.totalTicks ||
    entry.season !== ctx.season ||
    entry.rushId !== getRushHourPhase(ctx.dayTime).id
  ) {
    return undefined;
  }
  return entry.reports.get(civId);
}

function isRootNetworkAnchor(t: Tile): boolean {
  if (t.buildProgress < 80) return false;
  const st = t.structure;
  return (
    st === 'town_hall' ||
    st === 'dock' ||
    st === 'ferry_terminal' ||
    st === 'ferry_transit_hub' ||
    st === 'airdock' ||
    st === 'airfield' ||
    st === 'air_terminal' ||
    st === 'regional_airport' ||
    st === 'international_airport' ||
    st === 'cruise_terminal' ||
    st === 'cruise_pier' ||
    st === 'transit_depot' ||
    st === 'tour_bus_depot' ||
    st === 'metro_station' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
    st === 'rail_transfer_yard' ||
    st === 'gondola_station' ||
    st === 'funicular_station' ||
    st === 'cargo_seaport' ||
    st === 'cargo_quay' ||
    st === 'spaceport' ||
    hasSubwayStation(t)
  );
}

/**
 * O(newly-connected) additive roadConnected propagation for fast road/rail/zone commits.
 * Runs synchronously so newly placed roads and roadside lots reflect `roadConnected` immediately
 * even when simulation ticks are paused, without scanning the full 256x256 map.
 */
export function propagateRoadConnectedIncremental(
  ctx: WorldContext,
  touchedCoords: ReadonlyArray<Coord>,
  newlyPlacedAnchorKeys?: ReadonlySet<number>
): void {
  const tiles = ctx.tiles;
  const roadQueue: Tile[] = [];
  const queuedRoad = new Set<number>();
  const touchedAnchorSet = new Set<number>();

  // 1. Seed BFS from touched network anchors that are root anchors, already connected, or touch a connected anchor.
  for (let i = 0; i < touchedCoords.length; i++) {
    const c = touchedCoords[i];
    if (!inBounds(c.x, c.y)) continue;
    const t = tiles[c.y][c.x];
    if (!isNetworkAnchorTile(t)) continue;
    const idx = c.y * MAP_SIZE + c.x;
    // Newly placed roads/bridges that overwrote zoned empty tiles must verify anchor connectivity rather than
    // inheriting the old zone tile's roadConnected flag.
    if (newlyPlacedAnchorKeys?.has(idx) && !isRootNetworkAnchor(t)) {
      t.roadConnected = false;
    }
    let connected = Boolean(t.roadConnected) || isRootNetworkAnchor(t);
    if (!connected) {
      for (let d = 0; d < 8; d++) {
        const nx = c.x + DIRS_8_X[d];
        const ny = c.y + DIRS_8_Y[d];
        if (!inBounds(nx, ny)) continue;
        const nt = tiles[ny][nx];
        if (!nt.roadConnected || !isNetworkAnchorTile(nt) || !hasDiagCorridor(t, nt, d)) continue;
        if (t.ownerCivId !== null && nt.ownerCivId !== null && t.ownerCivId !== nt.ownerCivId) continue;
        connected = true;
        break;
      }
    }
    if (connected) {
      t.roadConnected = true;
      if (!queuedRoad.has(idx)) {
        queuedRoad.add(idx);
        roadQueue.push(t);
      }
    }
    touchedAnchorSet.add(idx);
  }

  // 2. Additive 8-connected BFS into any previously disconnected anchor tiles (orphan roads now joined).
  let rHead = 0;
  while (rHead < roadQueue.length) {
    const ct = roadQueue[rHead++];
    for (let d = 0; d < 8; d++) {
      const nx = ct.x + DIRS_8_X[d];
      const ny = ct.y + DIRS_8_Y[d];
      if (!inBounds(nx, ny)) continue;
      const nt = tiles[ny][nx];
      if (nt.roadConnected || !hasDiagCorridor(ct, nt, d) || !isNetworkAnchorTile(nt)) continue;
      if (ct.ownerCivId !== null && nt.ownerCivId !== null && ct.ownerCivId !== nt.ownerCivId) continue;
      nt.roadConnected = true;
      const nIdx = ny * MAP_SIZE + nx;
      if (!queuedRoad.has(nIdx)) {
        queuedRoad.add(nIdx);
        roadQueue.push(nt);
      }
    }
  }

  // 3. Mark roadside structures (Chebyshev r <= 2), service plazas next to highways, and city-block seeds.
  const blockSeeds: Tile[] = [];
  const seenBlock = new Set<number>();
  const enqueueBlock = (bt: Tile): void => {
    const bIdx = bt.y * MAP_SIZE + bt.x;
    if (!seenBlock.has(bIdx)) {
      seenBlock.add(bIdx);
      blockSeeds.push(bt);
    }
  };
  const syncMultiTile = (bt: Tile): void => {
    if (!bt.multiTileOrigin) return;
    const ox = bt.multiTileOrigin.x;
    const oy = bt.multiTileOrigin.y;
    const origin = tiles[oy]?.[ox];
    const { w: mw, h: mh } = getMultiTileSize(origin ?? bt);
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = tiles[oy + dy]?.[ox + dx];
        if (!cell) continue;
        cell.roadConnected = true;
        if (isCityBlockTile(cell)) enqueueBlock(cell);
      }
    }
  };

  for (let i = 0; i < roadQueue.length; i++) {
    const rt = roadQueue[i];
    if (isNetworkAnchor(rt.structure)) {
      const yLo = rt.y >= 2 ? rt.y - 2 : 0;
      const yHi = rt.y + 2 < MAP_SIZE ? rt.y + 2 : MAP_SIZE - 1;
      const xLo = rt.x >= 2 ? rt.x - 2 : 0;
      const xHi = rt.x + 2 < MAP_SIZE ? rt.x + 2 : MAP_SIZE - 1;
      for (let ny = yLo; ny <= yHi; ny++) {
        const nRow = tiles[ny];
        for (let nx = xLo; nx <= xHi; nx++) {
          const bt = nRow[nx];
          if (bt.ownerCivId !== null && rt.ownerCivId !== null && bt.ownerCivId !== rt.ownerCivId) continue;
          if (bt.structure !== 'none' && !isNetworkAnchor(bt.structure)) {
            if (!bt.roadConnected) {
              bt.roadConnected = true;
              syncMultiTile(bt);
            }
            if (isCityBlockTile(bt)) enqueueBlock(bt);
          } else if (
            Math.abs(nx - rt.x) + Math.abs(ny - rt.y) === 1 &&
            (bt.zone !== 'none' || (bt.structure !== 'none' && bt.structure !== 'ruins')) &&
            isCityBlockTile(bt)
          ) {
            bt.roadConnected = true;
            enqueueBlock(bt);
          }
        }
      }
    }
    if (isHighwayTile(rt)) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nt = tiles[rt.y + dy]?.[rt.x + dx];
          if (!nt || nt.roadConnected || nt.structure !== 'service_plaza') continue;
          if (nt.ownerCivId !== null && rt.ownerCivId !== null && nt.ownerCivId !== rt.ownerCivId) continue;
          nt.roadConnected = true;
          syncMultiTile(nt);
        }
      }
    }
  }

  // Also check touched zoned tiles that sit next to an already-connected street or city block.
  for (let i = 0; i < touchedCoords.length; i++) {
    const c = touchedCoords[i];
    if (!inBounds(c.x, c.y)) continue;
    const idx = c.y * MAP_SIZE + c.x;
    if (touchedAnchorSet.has(idx)) continue;
    const bt = tiles[c.y][c.x];
    if ((bt.zone === 'none' && (bt.structure === 'none' || bt.structure === 'ruins')) || !isCityBlockTile(bt)) {
      continue;
    }
    if (bt.roadConnected) {
      enqueueBlock(bt);
      continue;
    }
    for (let d = 0; d < 4; d++) {
      const nx = c.x + ORTHO_DIRS[d][0];
      const ny = c.y + ORTHO_DIRS[d][1];
      if (!inBounds(nx, ny)) continue;
      const nt = tiles[ny][nx];
      if (!nt.roadConnected) continue;
      if (isNetworkAnchor(nt.structure) && (bt.ownerCivId === null || nt.ownerCivId === null || bt.ownerCivId === nt.ownerCivId)) {
        bt.roadConnected = true;
        enqueueBlock(bt);
        break;
      }
      if (isCityBlockTile(nt) && nt.ownerCivId === bt.ownerCivId) {
        bt.roadConnected = true;
        enqueueBlock(bt);
        break;
      }
    }
  }

  // 4. Flood 4-orthogonal contiguous city blocks.
  let bHead = 0;
  while (bHead < blockSeeds.length) {
    const cur = blockSeeds[bHead++];
    for (let d = 0; d < 4; d++) {
      const nx = cur.x + ORTHO_DIRS[d][0];
      const ny = cur.y + ORTHO_DIRS[d][1];
      if (!inBounds(nx, ny)) continue;
      const nt = tiles[ny][nx];
      if (nt.roadConnected) continue;
      if ((nt.zone !== 'none' || (nt.structure !== 'none' && nt.structure !== 'ruins')) && isCityBlockTile(nt) && nt.ownerCivId === cur.ownerCivId) {
        nt.roadConnected = true;
        syncMultiTile(nt);
        enqueueBlock(nt);
      }
    }
  }
}

type StampFieldFn = (
  cx: number,
  cy: number,
  radius: number,
  grid: Float32Array,
  peak: number,
  sourceCivId?: number | null
) => void;

interface EduStationEntry {
  t: Tile;
  cx: number;
  cy: number;
  civId: number | null;
  radius: number;
  peak: number;
  /** Campus synergy multiplier on the station's capacity (campusSynergy.ts), 1 when it has none. */
  capacityMult?: number;
}

function scaleStampRadius(baseR: number, mult: number): number {
  return Math.max(1, Math.round(baseR * mult));
}

function stationStampGeom(t: Tile): {
  cx: number;
  cy: number;
  sz: { w: number; h: number };
  lv: number;
  rMult: number;
  pMult: number;
  svcRadMult: number;
  svcPeakMult: number;
} {
  const sz = getMultiTileSize(t);
  const cx = Math.min(MAP_SIZE - 1, Math.round(t.x + (sz.w - 1) / 2));
  const cy = Math.min(MAP_SIZE - 1, Math.round(t.y + (sz.h - 1) / 2));
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  const rMult = lotRadiusMult(t.structure, sz.w, sz.h);
  const pMult = 1 + 0.18 * (Math.sqrt(lotAreaRatio(t.structure, sz.w, sz.h)) - 1);
  const svcRadMult = rMult * (1 + 0.18 * (lv - 1));
  const svcPeakMult = pMult * (1 + 0.1 * (lv - 1));
  return { cx, cy, sz, lv, rMult, pMult, svcRadMult, svcPeakMult };
}

function emitStructureStamps(
  t: Tile,
  x: number,
  y: number,
  oid: number | null,
  owner: Civilization | undefined,
  cleanAirMult: number,
  totalTicks: number,
  stampField: StampFieldFn,
  pollGrid: Float32Array,
  lvBonusGrid: Float32Array,
  eduGrid: Float32Array,
  transitGrid: Float32Array,
  eduStations: EduStationEntry[],
  tiles: Tile[][]
): void {
  const st = t.structure;
  if (st === 'road' || st === 'bridge') {
    const rStyle = getEffectiveRoadStyle(t);
    const sDef = ROAD_STYLE_DEFS[rStyle];
    const hasBike = Boolean(t.hasBikeLane || rStyle === 'bike_green');
    if (t.sunkenHighway) {
      if (t.parkCapStyle) {
        if (sDef.pollDelta !== 0) {
          stampField(x, y, 1, pollGrid, sDef.pollDelta * 0.25 * cleanAirMult);
        }
        stampField(x, y, 2, pollGrid, -10);
        stampField(x, y, 3, lvBonusGrid, 18);
      } else {
        if (sDef.pollDelta !== 0) {
          stampField(x, y, 1, pollGrid, sDef.pollDelta * 0.8 * cleanAirMult);
        }
      }
      return;
    }
    if (sDef.pollDelta !== 0) {
      const bikePollScale = hasBike && sDef.pollDelta > 0 ? 0.65 : 1;
      const treePollScale = t.hasStreetTrees && sDef.pollDelta > 0 ? 0.75 : 1;
      stampField(
        x,
        y,
        rStyle === 'highway' ? 1 : 2,
        pollGrid,
        sDef.pollDelta * bikePollScale * treePollScale * cleanAirMult
      );
    }
    if (sDef.lvBonus !== 0) {
      stampField(x, y, rStyle === 'cobble' || rStyle === 'highway' ? 1 : 2, lvBonusGrid, sDef.lvBonus);
    }
    if (t.hasBikeLane && rStyle !== 'bike_green') {
      stampField(x, y, 2, pollGrid, -2);
      stampField(x, y, 2, lvBonusGrid, 6);
    }
    if (t.hasStreetTrees) {
      stampField(x, y, 2, lvBonusGrid, 3);
    }
    if (t.hasWideSidewalks) {
      stampField(x, y, 2, lvBonusGrid, 2);
    }
    if (rStyle === 'bus_tram') {
      stampField(x, y, 2, transitGrid, 38, oid);
    }
    return;
  }

  const sg = stationStampGeom(t);
  const { cx, cy, sz, lv, rMult, pMult, svcRadMult, svcPeakMult } = sg;

  switch (st) {
    case 'factory':
      stampField(cx, cy, scaleStampRadius(4, rMult), pollGrid, 62 * cleanAirMult);
      break;
    case 'workshop':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 34 * cleanAirMult);
      break;
    case 'mine':
    case 'coal_mine':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 26 * cleanAirMult);
      break;
    case 'oil_derrick':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 18 * cleanAirMult);
      break;
    case 'refinery':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 30 * cleanAirMult);
      break;
    case 'forge':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 28 * cleanAirMult);
      break;
    case 'power_plant':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 24 * cleanAirMult);
      break;
    case 'gas_plant':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 10 * cleanAirMult);
      break;
    case 'incinerator':
      stampField(cx, cy, scaleStampRadius(4, rMult), pollGrid, 30 * cleanAirMult);
      break;
    case 'plasma_gasifier':
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), pollGrid, 2 * cleanAirMult);
      break;
    case 'compost_yard':
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), lvBonusGrid, 4 * svcPeakMult);
      break;
    case 'recycling_center':
      stampField(cx, cy, scaleStampRadius(2, svcRadMult), lvBonusGrid, 4 * svcPeakMult);
      break;
    case 'ruins':
      if (t.falloutUntil !== undefined) {
        stampField(cx, cy, FALLOUT_RADIUS, pollGrid, falloutPollution(t, totalTicks));
      }
      if (t.ruinKind === 'archaeological_park') {
        stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 16 * pMult);
        stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, -6 * pMult);
      }
      break;
    case 'landfill':
      // Deferred to Pass 2D right after evaluateServiceExtensions so sorting-plant nuisance reduction applies cleanly.
      break;
    case 'sewage_plant':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 6 * cleanAirMult);
      break;
    case 'sewage_outfall':
      stampField(cx, cy, 3, lvBonusGrid, -12);
      break;
    case 'heliostat_tower':
      stampField(cx, cy, HELIO_GLARE_RADIUS, lvBonusGrid, HELIO_GLARE_LAND_VALUE);
      break;
    case 'warehouse':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 14 * cleanAirMult);
      break;
    case 'food_plant':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 6 * cleanAirMult);
      stampField(cx, cy, scaleStampRadius(2, rMult), lvBonusGrid, 4 * pMult);
      break;
    case 'brewery':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 8 * cleanAirMult);
      stampField(cx, cy, scaleStampRadius(2, rMult), lvBonusGrid, 5 * pMult);
      break;
    case 'furniture_mill':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 12 * cleanAirMult);
      stampField(cx, cy, scaleStampRadius(2, rMult), lvBonusGrid, 3 * pMult);
      break;
    case 'textile_plant':
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, 14 * cleanAirMult);
      break;
    case 'electronics_plant':
    case 'pharma_lab':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 4 * cleanAirMult);
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 8 * pMult);
      break;
    case 'auto_plant':
      stampField(cx, cy, scaleStampRadius(4, rMult), pollGrid, 42 * cleanAirMult);
      break;
    case 'steel_mill':
      stampField(cx, cy, scaleStampRadius(4, rMult), pollGrid, 38 * cleanAirMult);
      break;
    case 'semiconductor_fab':
      // Zero-smog cleanroom wafer fabrication
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 12 * pMult);
      break;
    case 'logistics_hub':
      stampField(cx, cy, scaleStampRadius(2, rMult), pollGrid, 9 * cleanAirMult);
      break;
    case 'business_park':
    case 'data_center':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 14 * pMult);
      break;
    case 'showroom':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 12 * pMult);
      break;
    case 'bistro':
    case 'grocer':
    case 'taproom':
      stampField(cx, cy, scaleStampRadius(2, rMult), lvBonusGrid, 10 * pMult);
      break;
    case 'cocktail_bar':
    case 'boutique_arcade':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 14 * pMult);
      break;
    case 'department_store':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 20 * pMult);
      break;
    case 'campsite':
    case 'naturist_camp':
      stampField(cx, cy, scaleStampRadius(4, rMult), pollGrid, -14 * pMult);
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 12 * pMult);
      if (owner) owner.beachWellbeing = (owner.beachWellbeing ?? 0) + 0.35;
      break;
    case 'beach_resort': {
      let coastal = t.terrain === 'sand';
      if (!coastal) {
        for (let by = y - 1; by <= y + sz.h && !coastal; by++) {
          for (let bx = x - 1; bx <= x + sz.w && !coastal; bx++) {
            const nt = tiles[by]?.[bx];
            if (nt && (nt.elevation === 0 || nt.terrain === 'sand')) coastal = true;
          }
        }
      }
      stampField(cx, cy, scaleStampRadius(6, rMult), pollGrid, -18 * pMult);
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, (coastal ? 34 : 24) * pMult);
      if (owner && (!t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y))) {
        owner.beachWellbeing =
          (owner.beachWellbeing ?? 0) + (coastal ? 1.1 : 0.6) * Math.sqrt(lotCapacityMult('beach_resort', sz.w, sz.h));
      }
      break;
    }
    case 'zoo':
      stampField(cx, cy, scaleStampRadius(6, rMult), pollGrid, -24 * pMult);
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 26 * pMult);
      stampField(cx, cy, scaleStampRadius(10, rMult), eduGrid, 28 * pMult);
      break;
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'ferris_wheel':
    case 'water_park':
    case 'theme_plaza':
      stampField(cx, cy, scaleStampRadius(5, rMult), pollGrid, -12 * pMult);
      stampField(
        cx,
        cy,
        scaleStampRadius(st === 'theme_plaza' ? 4 : 6, rMult),
        lvBonusGrid,
        (st === 'theme_park_gate' ? 28 : st === 'theme_plaza' ? 16 : 24) * pMult
      );
      break;
    case 'park': {
      const ps = PARK_STYLE_DEFS[t.parkStyle ?? 'classic'];
      let beachBonus = 0;
      if (t.parkStyle === 'beach_boardwalk') {
        let nearCoast = t.terrain === 'sand';
        if (!nearCoast) {
          for (let by = y - 1; by <= y + sz.h && !nearCoast; by++) {
            for (let bx = x - 1; bx <= x + sz.w && !nearCoast; bx++) {
              const nt = tiles[by]?.[bx];
              if (nt && (nt.elevation === 0 || nt.terrain === 'sand')) nearCoast = true;
            }
          }
        }
        if (nearCoast) {
          beachBonus = 6;
          // Citizen well-being: each coastal boardwalk lot (counted once, on its primary tile) adds to the owner's
          // livability (civAi.ts); bigger lots count for more. Reset at the top of the pass, capped at the reader.
          if (owner && (!t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y))) {
            owner.beachWellbeing = (owner.beachWellbeing ?? 0) + 0.4 * Math.sqrt(lotCapacityMult('park', sz.w, sz.h) * (1 + 0.25 * (lv - 1)));
          }
        }
      }
      stampField(cx, cy, scaleStampRadius(ps.radius, rMult), pollGrid, ps.smog * pMult);
      stampField(cx, cy, scaleStampRadius(ps.radius, rMult), lvBonusGrid, (ps.landValue + beachBonus) * pMult);
      break;
    }
    case 'quay':
      stampField(x, y, 3, lvBonusGrid, 22);
      if (t.hasBikeLane) {
        stampField(x, y, 2, pollGrid, -4);
        stampField(x, y, 2, lvBonusGrid, 6);
      }
      break;
    case 'grand_central_hall':
      stampField(cx, cy, scaleStampRadius(sz.w >= 4 ? 9 : 8, svcRadMult), transitGrid, 100 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(sz.w >= 4 ? 7 : 6, svcRadMult), lvBonusGrid, (sz.w >= 4 ? 28 : 24) * svcPeakMult);
      break;
    case 'transit_hub':
      stampField(cx, cy, scaleStampRadius(7, svcRadMult), transitGrid, 94 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(5, svcRadMult), lvBonusGrid, 20 * svcPeakMult);
      break;
    // gondola_station, funicular_station & bike_share_dock require final t.powered, so they stamp post-Pass-2C/2E.
    case 'gondola_station':
    case 'funicular_station':
      // Aerial coverage and scenic LV are stamped from active non-windHold lines in stampAerialTransitGrids.
      break;
    case 'bike_share_dock':
      break;
    case 'pedestrian_street': {
      const lvPlaza =
        t.plazaStyle === 'night_market_street' ? 22 : t.plazaStyle === 'cafe_promenade' ? 18 : 14;
      stampField(x, y, 2, lvBonusGrid, lvPlaza);
      break;
    }
    case 'school': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education'); // [review-fix]
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('school', owner, lv, sz.w, sz.h) ?? 10,
        peak: 45 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), lvBonusGrid, 12 * svcPeakMult);
      break;
    }
    case 'high_school': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education');
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('high_school', owner, lv, sz.w, sz.h) ?? 14,
        peak: 62 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 18 * svcPeakMult);
      break;
    }
    case 'academy': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education'); // [review-fix]
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('academy', owner, lv, sz.w, sz.h) ?? 13,
        peak: 55 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), lvBonusGrid, 19 * svcPeakMult);
      break;
    }
    case 'library': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education'); // [review-fix]
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('library', owner, lv, sz.w, sz.h) ?? 14,
        peak: 58 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 22 * svcPeakMult);
      break;
    }
    case 'science_hall': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education'); // [review-fix]
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('science_hall', owner, lv, sz.w, sz.h) ?? 15,
        peak: 68 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 24 * svcPeakMult);
      break;
    }
    case 'lecture_hall': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education'); // [review-fix]
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('lecture_hall', owner, lv, sz.w, sz.h) ?? 14,
        peak: 64 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 22 * svcPeakMult);
      break;
    }
    case 'student_union':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 28 * pMult * campusLevelScale(lv));
      break;
    case 'campus_chapel':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 32 * pMult * campusLevelScale(lv));
      break;
    case 'campus_dorm':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 14 * pMult * campusLevelScale(lv));
      break;
    case 'campus_quad':
      stampField(cx, cy, scaleStampRadius(5, rMult), pollGrid, -28 * pMult);
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 34 * pMult * campusLevelScale(lv));
      break;
    case 'campus_field':
      stampField(cx, cy, scaleStampRadius(6, rMult), pollGrid, -12 * pMult);
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 26 * pMult * campusLevelScale(lv));
      break;
    case 'university': {
      const eduMult = getDepartmentBudgetMult(owner, 'educationHealth', 'education'); // [review-fix]
      eduStations.push({
        t,
        cx,
        cy,
        civId: oid,
        radius: getStructureServiceRadius('university', owner, lv, sz.w, sz.h) ?? 18,
        peak: 85 * eduMult * svcPeakMult,
      });
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 24 * svcPeakMult);
      break;
    }
    case 'office_tower':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 16 * pMult);
      break;
    case 'stadium':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 18 * pMult);
      break;
    case 'arena':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 22 * pMult);
      break;
    case 'opera_house':
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 28 * pMult);
      break;
    case 'botanical_dome':
      stampField(cx, cy, scaleStampRadius(6, rMult), pollGrid, -45 * pMult);
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 24 * pMult);
      stampField(cx, cy, scaleStampRadius(10, rMult), eduGrid, 35 * pMult);
      break;
    case 'eco_arcology':
      // Clean air and a bus-stop-strength transit podium, fixed 6-tile radius (not footprint-scaled). Only while online.
      if (isEcoArcologyOnline(t)) {
        stampField(cx, cy, ECO_ARCOLOGY_AIR_RADIUS, pollGrid, ECO_ARCOLOGY_AIR_PEAK);
        stampField(cx, cy, ECO_ARCOLOGY_TRANSIT_RADIUS, transitGrid, ECO_ARCOLOGY_TRANSIT_PEAK, oid);
      }
      break;
    case 'mayors_manor':
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 26 * pMult);
      break;
    case 'mayors_statue':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 16 * pMult);
      break;
    case 'stock_exchange':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 22 * pMult);
      break;
    case 'courthouse':
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 20 * svcPeakMult);
      break;
    case 'post_office':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 12 * pMult);
      break;
    case 'war_memorial': // [feat-war-economy]
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 10 * pMult);
      break;
    case 'museum':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 26 * pMult);
      stampField(cx, cy, scaleStampRadius(8, rMult), eduGrid, 30 * pMult);
      break;
    case 'art_museum':
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 30 * pMult);
      stampField(cx, cy, scaleStampRadius(8, rMult), eduGrid, 30 * pMult);
      break;
    case 'natural_history_museum':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 24 * pMult);
      stampField(cx, cy, scaleStampRadius(10, rMult), eduGrid, 40 * pMult);
      break;
    case 'lighthouse':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 12 * pMult);
      break;
    case 'cathedral':
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 30 * pMult);
      break;
    case 'observation_tower':
      stampField(cx, cy, scaleStampRadius(7, rMult), lvBonusGrid, 24 * pMult);
      break;
    case 'service_plaza':
      stampField(cx, cy, 2, pollGrid, 8 * cleanAirMult);
      stampField(cx, cy, 2, lvBonusGrid, 4);
      break;
    case 'airdock':
      stampField(cx, cy, scaleStampRadius(5, svcRadMult), transitGrid, 52 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), lvBonusGrid, 6 * svcPeakMult);
      break;
    case 'regional_airport':
      stampField(cx, cy, scaleStampRadius(6, svcRadMult), transitGrid, 68 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), pollGrid, 14 * cleanAirMult);
      break;
    case 'international_airport':
      stampField(cx, cy, scaleStampRadius(8, svcRadMult), transitGrid, 86 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), pollGrid, 22 * cleanAirMult);
      break;
    case 'cruise_terminal':
      stampField(cx, cy, scaleStampRadius(6, svcRadMult), transitGrid, 76 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 6 * svcPeakMult);
      break;
    case 'tour_bus_depot':
      stampField(cx, cy, scaleStampRadius(5, svcRadMult), transitGrid, 62 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), lvBonusGrid, 4 * svcPeakMult);
      break;
    case 'grand_hotel':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 10 * pMult);
      break;
    case 'jazz_club':
    case 'izakaya_alley':
    case 'pool_hall':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 6 * pMult);
      break;
    case 'rooftop_bar':
    case 'karaoke_tower':
    case 'card_room':
    case 'gay_bar':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 8 * pMult);
      break;
    case 'nightclub':
    case 'cabaret_theater':
    case 'night_market':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 10 * pMult);
      break;
    case 'neon_casino':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 14 * pMult);
      break;
    case 'spaceport':
      stampField(cx, cy, scaleStampRadius(7, rMult), lvBonusGrid, 20 * pMult);
      stampField(cx, cy, scaleStampRadius(7, rMult), transitGrid, 72 * pMult, oid);
      stampField(cx, cy, scaleStampRadius(12, rMult), eduGrid, 45 * pMult);
      break;
    case 'shrine':
    case 'mage_tower':
    case 'amphitheater':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 19 * pMult);
      break;
    case 'wonder':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 34 * pMult);
      break;
    case 'solar_colossus':
      stampField(cx, cy, 5, lvBonusGrid, 38);
      break;
    case 'poseidon_harbor':
      stampField(cx, cy, 6, lvBonusGrid, 36);
      stampField(cx, cy, 6, transitGrid, 64, oid);
      break;
    case 'titan_foundry':
      stampField(cx, cy, 5, lvBonusGrid, 28);
      stampField(cx, cy, 3, pollGrid, 18 * cleanAirMult);
      break;
    case 'world_tree_sanctum':
      stampField(cx, cy, 8, pollGrid, -55);
      stampField(cx, cy, 7, lvBonusGrid, 44);
      break;
    case 'hospital':
      stampField(cx, cy, scaleStampRadius(4, svcRadMult), lvBonusGrid, 18 * svcPeakMult);
      break;
    case 'neighborhood_clinic':
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), lvBonusGrid, 10 * svcPeakMult);
      break;
    case 'medical_research_center':
      stampField(cx, cy, scaleStampRadius(6, svcRadMult), lvBonusGrid, 26 * svcPeakMult);
      stampField(cx, cy, scaleStampRadius(10, svcRadMult), eduGrid, 32 * svcPeakMult);
      break;
    case 'fire_aviation_base':
    case 'police_hq':
    case 'emergency_ops_center':
      stampField(cx, cy, scaleStampRadius(5, svcRadMult), lvBonusGrid, 16 * svcPeakMult);
      break;
    case 'ski_resort':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 20 * pMult);
      break;
    case 'thermal_spa':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 16 * pMult);
      break;
    case 'hilltop_observatory':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 20 * pMult);
      stampField(cx, cy, scaleStampRadius(9, rMult), eduGrid, (22 + Math.max(0, t.elevation - 1) * 10) * pMult);
      break;
    case 'broadcast_tower':
      stampField(cx, cy, scaleStampRadius(4, rMult), lvBonusGrid, 8 * pMult);
      break;
    case 'embassy':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 24 * pMult);
      break;
    case 'convention_center':
      stampField(cx, cy, scaleStampRadius(6, rMult), lvBonusGrid, 24 * pMult);
      break;
    case 'vineyard':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 8 * pMult);
      break;
    case 'orchard':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 6 * pMult);
      stampField(cx, cy, scaleStampRadius(3, rMult), pollGrid, -6 * pMult);
      break;
    case 'cinema':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, 7 * pMult);
      break;
    case 'aquatics_center':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 16 * pMult);
      break;
    case 'public_bathhouse':
      stampField(cx, cy, scaleStampRadius(3, rMult), lvBonusGrid, (t.structureEra >= 3 ? 12 : t.structureEra === 2 ? 9 : 6) * pMult);
      break;
    case 'botanical_conservatory':
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, 16 * pMult);
      stampField(cx, cy, scaleStampRadius(5, rMult), pollGrid, -24 * pMult);
      break;
    case 'cemetery':
      if (t.cemeteryConsecrated) {
        stampField(cx, cy, 5, lvBonusGrid, 18);
        stampField(cx, cy, 4, pollGrid, -6);
      } else {
        stampField(cx, cy, 4, lvBonusGrid, 8);
      }
      break;
      // crematorium & homeless_shelter depend on final t.powered / t.watered, so they stamp post-Pass-2E.
    case 'crematorium':
    case 'homeless_shelter':
    case 'cell_tower':
    case 'fiber_hub':
    case 'prison':
    case 'rehab_center':
      break;
    case 'aqueduct':
      stampField(x, y, 3, lvBonusGrid, 14);
      break;
    case 'parking_garage':
      stampField(cx, cy, scaleStampRadius(3, svcRadMult), transitGrid, 32 * svcPeakMult, oid);
      stampField(cx, cy, scaleStampRadius(2, svcRadMult), lvBonusGrid, 4 * svcPeakMult);
      break;
    case 'transit_portal':
      stampField(cx, cy, 4, transitGrid, 60, oid);
      break;
    case 'roundabout':
      stampField(cx, cy, 2, lvBonusGrid, 6);
      break;
    case 'house':
    case 'villa':
    case 'market':
    case 'bank':
    case 'emporium':
    case 'town_hall':
      stampField(cx, cy, scaleStampRadius(2, rMult), lvBonusGrid, 8 * pMult);
      break;
    default:
      break;
  }
}

function applyCivicCoveragePass(
  tiles: Tile[][],
  civById: ReadonlyMap<number, Civilization>,
  fireStationsByCiv: ReadonlyMap<number, Tile[]>,
  policeStationsByCiv: ReadonlyMap<number, Tile[]>,
  recyclingByCiv: ReadonlyMap<number, Tile[]>,
  utilFlags: Uint8Array
): void {
  for (const [civId, stations] of fireStationsByCiv) {
    const civ = civById.get(civId);
    for (const st of stations) {
      const sz = getMultiTileSize(st);
      const rad =
        (getStructureServiceRadius(st.structure, civ, st.level, sz.w, sz.h) ?? 12) +
        (getStationExtensionBonusByTiles(tiles, st)?.radiusAdd ?? 0);
      const yLo = Math.max(0, st.y - rad);
      const yHi = Math.min(MAP_SIZE - 1, st.y + sz.h - 1 + rad);
      const xLo = Math.max(0, st.x - rad);
      const xHi = Math.min(MAP_SIZE - 1, st.x + sz.w - 1 + rad);
      for (let ny = yLo; ny <= yHi; ny++) {
        const nRow = tiles[ny];
        const rowBase = ny * MAP_SIZE;
        for (let nx = xLo; nx <= xHi; nx++) {
          if (!withinFootprintRadius(nx, ny, st.x, st.y, sz.w, sz.h, rad)) continue;
          const nt = nRow[nx];
          if (nt.ownerCivId === null || nt.ownerCivId === civId) utilFlags[rowBase + nx] |= UTIL_FIRE;
        }
      }
    }
  }
  for (const [civId, stations] of policeStationsByCiv) {
    const civ = civById.get(civId);
    for (const st of stations) {
      const sz = getMultiTileSize(st);
      const rad =
        (getStructureServiceRadius(st.structure, civ, st.level, sz.w, sz.h) ?? 12) +
        (getStationExtensionBonusByTiles(tiles, st)?.radiusAdd ?? 0);
      const yLo = Math.max(0, st.y - rad);
      const yHi = Math.min(MAP_SIZE - 1, st.y + sz.h - 1 + rad);
      const xLo = Math.max(0, st.x - rad);
      const xHi = Math.min(MAP_SIZE - 1, st.x + sz.w - 1 + rad);
      for (let ny = yLo; ny <= yHi; ny++) {
        const nRow = tiles[ny];
        const rowBase = ny * MAP_SIZE;
        for (let nx = xLo; nx <= xHi; nx++) {
          if (!withinFootprintRadius(nx, ny, st.x, st.y, sz.w, sz.h, rad)) continue;
          const nt = nRow[nx];
          if (nt.ownerCivId === null || nt.ownerCivId === civId) utilFlags[rowBase + nx] |= UTIL_SAFE;
        }
      }
    }
  }
  for (const [civId, centers] of recyclingByCiv) {
    const utilMult = getDepartmentBudgetMult(civById.get(civId), 'utilities');
    for (const st of centers) {
      const sz = getMultiTileSize(st);
      const lvMult = 1 + 0.12 * (Math.max(1, Math.min(4, st.level || 1)) - 1);
      const rad = Math.round(wasteCollectionRadius(st, utilMult) * lvMult);
      const recycles =
        st.structure === 'recycling_center' ||
        Boolean(st.structure === 'landfill' && getStationExtensionBonusByTiles(tiles, st)?.enablesRecycleStamp);
      const yLo = Math.max(0, st.y - rad);
      const yHi = Math.min(MAP_SIZE - 1, st.y + sz.h - 1 + rad);
      const xLo = Math.max(0, st.x - rad);
      const xHi = Math.min(MAP_SIZE - 1, st.x + sz.w - 1 + rad);
      const bit = recycles ? UTIL_SAN | UTIL_RECYCLE : UTIL_SAN;
      for (let ny = yLo; ny <= yHi; ny++) {
        const nRow = tiles[ny];
        const rowBase = ny * MAP_SIZE;
        for (let nx = xLo; nx <= xHi; nx++) {
          if (!withinFootprintRadius(nx, ny, st.x, st.y, sz.w, sz.h, rad)) continue;
          const nt = nRow[nx];
          if (nt.ownerCivId === null || nt.ownerCivId === civId) {
            utilFlags[rowBase + nx] |= bit;
          }
        }
      }
    }
  }
}

function syncCellBuildProgress(ctx: WorldContext, cell: Tile, maxBp: number): void {
  const prev = cell.buildProgress;
  cell.buildProgress = maxBp;
  if (((prev / 10) | 0) !== ((maxBp / 10) | 0) || (prev < 100 && maxBp >= 100)) {
    ctx.markTileDirty?.(cell.x, cell.y, false, 'progress');
  }
}

export interface CitySystemsOptions {
  reuseBorders?: boolean;
  reuseSupplyChain?: boolean;
  advanceNeighborhoodTick?: boolean;
  skipWearAndStock?: boolean;
  /** Optional output array filled with Pass 1's `ownedTiles`, avoiding extra whole-map scans in callers. */
  outOwnedTiles?: Tile[];
  /** Reuse `EVAL_OWNER_BUF` / `EVAL_LAND_BITS_BUF` when caller guarantees owners and terrain did not change. */
  reuseOwnerAndLandBits?: boolean;
  /** Skip `stampRoadWithin4` when caller guarantees the road/driveable set did not change this tick. */
  reuseRoadWithin4?: boolean;
}

/**
 * Evaluates spatial fields (road connectivity, Aqueduct water mains, Power Works conduction,
 * industrial pollution, Civic Parks, Land Value, traffic, shortages) and aggregates per-civ metrics.
 *
 * Size limit: V8 never optimizes a function whose bytecode is over `--max-optimized-bytecode-size` (60 KiB), so
 * such a function always runs in the interpreter or baseline tier. This function compiled to ~70 KB and ran about
 * 3x slower than its optimized code (~65 ms instead of ~20 ms on a late-game map, twice per world tick). Its four
 * largest passes are therefore closures (`seedEmittersPass`, `rebuildTransitLinesPass`, `trafficAndFieldsPass`, `aggregateCivReportsPass`),
 * each optimized on its own, and the rest stays well under the limit. They run in the original order on the same
 * variables, so the results are identical. Keep new whole-map passes in a closure too;
 * `src/__tests__/jitBytecodeBudget.test.ts` fails if any of these functions goes over the limit again.
 */
export function evaluateCitySystems(ctx: WorldContext, opts?: CitySystemsOptions): Map<number, CitySystemsReport> {
  const steps = evaluateCitySystemsSteps(ctx, opts);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/**
 * `evaluateCitySystems` in five parts, so the live tick can run them across five frames. Utility/service and stop
 * flags are double-buffered in `utilFlags` / `stopFlags` so frames rendered after `cityEmitters` or `cityUtilities`
 * never see half-reset `Tile` state; `cityFields` keeps `holdJobIcons` until the job pass at the end.
 */
export function* evaluateCitySystemsSteps(
  ctx: WorldContext,
  opts?: CitySystemsOptions
): Generator<string, Map<number, CitySystemsReport>, void> {
  const reuseBufs = evalBuffersOwner === null || evalBuffersOwner.deref() === undefined;
  if (reuseBufs) evalBuffersOwner = new WeakRef(ctx);
  try {
  const tiles = ctx.tiles;
  setLastEvaluatedTiles(tiles);
  const allowWearAndStock =
    !opts?.skipWearAndStock &&
    (ctx.totalTicks === 0 || lastWearTickByGrid.get(tiles) !== ctx.totalTicks);
  if (allowWearAndStock && ctx.totalTicks > 0) {
    lastWearTickByGrid.set(tiles, ctx.totalTicks);
  }
  // AD9: an el-rail viaduct never meets ground track directly; insert / repair / drop ramps first (only recomputed
  // when the rail / deck topology changed).
  syncElRailRamps(ctx as ElRailRampSyncSource);
  let borderHsrLinksByCiv = new Map<number, number>();
  // Filled by seedEmittersPass from each dock's power state before that pass resets it
  const bikeShareMask = new Uint8Array(TOTAL_TILES);
  const parkCapCountByCiv = new Map<number, number>();
  const civById = new Map<number, Civilization>();
  const dealsByCiv = new Map<number, ReturnType<typeof computeActiveDealsEffects>>();
  for (const c of ctx.civs) {
    if (c.isAlive) {
      civById.set(c.id, c);
      dealsByCiv.set(c.id, computeActiveDealsEffects(c));
    }
  }
  const districtById = new Map<number, CityDistrict>();
  for (const d of ctx.districts) {
    districtById.set(d.id, d);
  }

  const rushHour = getRushHourPhase(ctx.dayTime);
  const seasonMods = getSeasonalModifiers(ctx.season);
  const nightMods = getNightModifiers(ctx.dayTime);
  const pollGrid = reuseBufs ? (EVAL_POLL_BUF.fill(0), EVAL_POLL_BUF) : new Float32Array(TOTAL_TILES);
  const lvBonusGrid = reuseBufs ? (EVAL_LV_BUF.fill(0), EVAL_LV_BUF) : new Float32Array(TOTAL_TILES);
  const eduGrid = reuseBufs ? (EVAL_EDU_BUF.fill(0), EVAL_EDU_BUF) : new Float32Array(TOTAL_TILES);
  const transitGrid = reuseBufs ? (EVAL_TRANSIT_BUF.fill(0), EVAL_TRANSIT_BUF) : new Float32Array(TOTAL_TILES);
  const powerDist = reuseBufs ? EVAL_POWER_DIST_BUF.fill(-1) : new Int16Array(TOTAL_TILES).fill(-1);
  const prevRenderCode = reuseBufs ? EVAL_RENDER_CODE_BUF : new Int32Array(TOTAL_TILES);
  const utilFlags = reuseBufs ? (EVAL_UTIL_FLAGS_BUF.fill(0), EVAL_UTIL_FLAGS_BUF) : new Uint8Array(TOTAL_TILES);
  const prevUtilFlags = reuseBufs ? EVAL_PREV_UTIL_FLAGS_BUF : new Uint8Array(TOTAL_TILES);
  const stopFlags = reuseBufs ? (EVAL_STOP_FLAGS_BUF.fill(0), EVAL_STOP_FLAGS_BUF) : new Uint8Array(TOTAL_TILES);
  const prevStopFlags = reuseBufs ? EVAL_PREV_STOP_FLAGS_BUF : new Uint8Array(TOTAL_TILES);
  const waterRoadDist = reuseBufs ? EVAL_WATER_DIST_BUF.fill(-1) : new Int16Array(TOTAL_TILES).fill(-1);
  const transitRoadDist = reuseBufs ? EVAL_TRANSIT_DIST_BUF.fill(-1) : new Int16Array(TOTAL_TILES).fill(-1);

  const roadQueue: { x: number; y: number; civId: number | null }[] = [];
  const powerRoadQueue: { x: number; y: number; dist: number; civId: number }[] = [];
  const powerSeedList: { x: number; y: number; civId: number; radMax: number }[] = [];
  const waterRoadQueue: { x: number; y: number; dist: number; civId: number }[] = [];
  const waterSeedX = reuseBufs ? EVAL_WSEED_X_BUF : new Int16Array(TOTAL_TILES * 2);
  const waterSeedY = reuseBufs ? EVAL_WSEED_Y_BUF : new Int16Array(TOTAL_TILES * 2);
  const waterSeedCiv = reuseBufs ? EVAL_WSEED_CIV_BUF : new Int16Array(TOTAL_TILES * 2);
  const waterSeedRad = reuseBufs ? EVAL_WSEED_RAD_BUF : new Uint8Array(TOTAL_TILES * 2);
  let waterSeedLen = 0;
  const pushWaterSeed = (x: number, y: number, civId: number | null, radMax: number): void => {
    if (waterSeedLen >= waterSeedX.length) return;
    waterSeedX[waterSeedLen] = x;
    waterSeedY[waterSeedLen] = y;
    waterSeedCiv[waterSeedLen] = civId === null ? -1 : civId;
    waterSeedRad[waterSeedLen] = radMax;
    waterSeedLen++;
  };
  const transitRoadQueue: { x: number; y: number; dist: number; maxDist: number; civId: number }[] = [];
  const metroStationsByCiv = new Map<number, Tile[]>();
  const trainStationsByCiv = new Map<number, Tile[]>();
  const portalsByCiv = new Set<number>();
  const transitDepotsByCiv = new Map<number, Tile[]>();
  const tourBusDepotsByCiv = new Map<number, Tile[]>();
  const busTourismHubsByCiv = new Map<number, Tile[]>();
  const tourWaypointsByCiv = new Map<
    number,
    Array<{ tile: Tile; bucket: 'gateway' | 'lodging' | 'sightseeing' | 'nightlife' | 'retail' | 'manual' }>
  >();
  const ferryTerminalsByCiv = new Map<number, Tile[]>();
  const fireStationsByCiv = new Map<number, Tile[]>();
  const policeStationsByCiv = new Map<number, Tile[]>();
  const recyclingByCiv = new Map<number, Tile[]>();
  // Service capacity (serviceCapacity.ts): hospitals, deferred school-family stamps, and each civ's housing.
  const hospitalsByCiv = new Map<number, Tile[]>();
  const serviceExtCandidates: Tile[] = [];
  const landfillStampEntries: Array<{ t: Tile; cleanAirMult: number }> = [];
  const eduStations: EduStationEntry[] = [];
  // Finished campus lots per civ, rated for synergy in Pass 2D (campusSynergy.ts)
  const campusTilesByCiv = new Map<number, Tile[]>();
  const themeParkLotsByCiv = new Map<number, ThemeParkLotInfo[]>();
  for (const c of ctx.civs) c.beachWellbeing = 0;
  const campusEvalByCiv = new Map<number, CampusEvaluation>();
  const themeParkEvalByCiv = new Map<number, ThemeParkEvaluation>();
  const housingByCiv = new Map<number, HousingEntry[]>();
  const substationsByCiv = new Map<number, Tile[]>();
  const freightDepotsByCiv = new Map<number, Tile[]>();
  const seaportsByCiv = new Map<number, Tile[]>();
  const manualTramStopsByCiv = new Map<number, Tile[]>();
  const manualTourBusStopsByCiv = new Map<number, Tile[]>();
  const postPowerAerialOrMicroStations: Tile[] = [];
  const connectedTunnel = reuseBufs ? (EVAL_TUNNEL_BUF.fill(0), EVAL_TUNNEL_BUF) : new Uint8Array(TOTAL_TILES);
  const multiTilePrimaries: Tile[] = [];
  const bareDepositTiles: Tile[] = [];
  const roadConnectCandidates: Tile[] = [];
  const jobCheckTiles: Tile[] = [];
  const ownedTiles: Tile[] = [];
  const unownedRailTiles: Tile[] = [];
  const roadLikeTiles: Tile[] = [];
  const driveableTiles: Tile[] = [];
  const solverScanTiles: Tile[] = [];
  const cityBlockSeeds: Tile[] = [];
  const kernel2 = getStampKernel(2);
  // Owner of every tile (-1 = unowned) for the owner-isolated stamps. Filled row by row as seedEmittersPass walks the
  // map (and a stamp's reach ahead of it), not in a separate whole-map pass first: a pass over every tile costs about
  // as much in memory traffic as the reads it does, and this way each row is read while it is in cache anyway. Owners
  // do not change during seedEmittersPass, and the rest is filled right after it, so the values are the same.
  const ownerGrid = reuseBufs ? EVAL_OWNER_BUF : new Int16Array(TOTAL_TILES);
  // Per tile: LAND_BIT_NOT_WATER = `elevation !== 0 || terrain === 'lava'`, LAND_BIT_RAISED = `elevation > 0` (the
  // shoreline tests of seedEmittersPass) and LAND_BIT_NAV_WATER = `isNavigableWaterFast` (the ferry water components).
  // Filled with ownerGrid, complete after seedEmittersPass. Nothing in evaluateCitySystems changes a tile's elevation,
  // terrain, structure or bridge kind, so the bits stay valid for the whole call.
  const landBits = reuseBufs ? EVAL_LAND_BITS_BUF : new Uint8Array(TOTAL_TILES);
  const currentRoadWaterVer =
    (ctx as { roadOrWaterDirtyVersion?: number }).roadOrWaterDirtyVersion ??
    (ctx as { structureDirtyVersion?: number }).structureDirtyVersion ??
    -1;
  const reuseOwnerLand =
    postAiIncrementalEnabled &&
    reuseBufs &&
    Boolean(opts?.reuseOwnerAndLandBits) &&
    currentRoadWaterVer >= 0 &&
    lastOwnerLandCtx?.deref() === ctx &&
    lastOwnerLandTick === ctx.totalTicks &&
    lastOwnerLandStructVer === currentRoadWaterVer;
  let ownerRowsFilled = reuseOwnerLand ? MAP_SIZE : 0;
  const fillOwnerRowsThrough = (lastRow: number): void => {
    const end = lastRow + 1 < MAP_SIZE ? lastRow + 1 : MAP_SIZE;
    for (let y = ownerRowsFilled; y < end; y++) {
      const row = tiles[y];
      const rowBase = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        const oid = t.ownerCivId;
        ownerGrid[rowBase + x] = oid === null ? -1 : oid;
        const elev = t.elevation;
        landBits[rowBase + x] =
          (elev !== 0 || t.terrain === 'lava' ? LAND_BIT_NOT_WATER : 0) |
          (elev > 0 ? LAND_BIT_RAISED : 0) |
          (isNavigableWaterFast(t) ? LAND_BIT_NAV_WATER : 0);
      }
    }
    if (end > ownerRowsFilled) ownerRowsFilled = end;
  };

  const stampField = (
    cx: number,
    cy: number,
    radius: number,
    grid: Float32Array,
    peak: number,
    sourceCivId: number | null = null
  ): void => {
    if (sourceCivId !== null && cy + radius >= ownerRowsFilled) fillOwnerRowsThrough(cy + radius);
    const kernel = radius === 2 ? kernel2 : getStampKernel(radius);
    const kLen = kernel.len;
    const kDx = kernel.dx;
    const kDy = kernel.dy;
    const kFo = kernel.falloff;
    const inInterior =
      cx >= radius && cx < MAP_SIZE - radius && cy >= radius && cy < MAP_SIZE - radius;
    if (inInterior) {
      if (sourceCivId === null) {
        const baseIdx = cy * MAP_SIZE + cx;
        for (let i = 0; i < kLen; i++) {
          grid[baseIdx + kDy[i] * MAP_SIZE + kDx[i]] += peak * kFo[i];
        }
      } else {
        const baseIdx = cy * MAP_SIZE + cx;
        for (let i = 0; i < kLen; i++) {
          const nIdx = baseIdx + kDy[i] * MAP_SIZE + kDx[i];
          const no = ownerGrid[nIdx];
          if (no !== -1 && no !== sourceCivId) continue;
          grid[nIdx] += peak * kFo[i];
        }
      }
      return;
    }
    for (let i = 0; i < kLen; i++) {
      const nx = cx + kDx[i];
      const ny = cy + kDy[i];
      if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      if (sourceCivId !== null) {
        const no = ownerGrid[nIdx];
        if (no !== -1 && no !== sourceCivId) continue;
      }
      grid[nIdx] += peak * kFo[i];
    }
  };

  // Pass 1: Seed emitters, water beauty/aqueducts, road anchors, transit, services & power plants
  // A closure so it is optimized on its own (V8 bytecode size limit; see the doc comment above)
  const seedEmittersPass = (): void => {
  for (let y = 0; y < MAP_SIZE; y++) {
    // Rows y-2..y+2 feed the shoreline tests below
    if (y + 2 >= ownerRowsFilled) fillOwnerRowsThrough(y + 2);
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    const rowPrev = y > 0 ? tiles[y - 1] : null;
    const rowNext = y + 1 < MAP_SIZE ? tiles[y + 1] : null;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const idx = rowBase + x;
      // Each field is read once: every read here is a slow megamorphic lookup (tiles come in many shapes)
      const oid = t.ownerCivId;
      const st = t.structure;
      const stopKind = t.manualStopKind;
      const wasPowered = t.powered;
      const wasMissing = t.missingUtility;
      const hadBusStop = t.hasBusStop;
      const hadTourBusStop = t.hasTourBusStop;
      prevRenderCode[idx] = renderCodeOf(wasPowered, wasMissing, hadBusStop, hadTourBusStop);
      const wasRoad = t.roadConnected;
      const wasWater = t.watered;
      const wasFire = t.fireCoverage;
      const wasSafe = t.safetyCoverage;
      const wasSan = t.sanitationCoverage;
      prevUtilFlags[idx] =
        (wasRoad ? UTIL_ROAD : 0) |
        (wasWater ? UTIL_WATER : 0) |
        (wasPowered ? UTIL_POWER : 0) |
        (wasFire ? UTIL_FIRE : 0) |
        (wasSafe ? UTIL_SAFE : 0) |
        (wasSan ? UTIL_SAN : 0) |
        (t.recycleCoverage ? UTIL_RECYCLE : 0) |
        (wasRoad === undefined ||
        wasWater === undefined ||
        wasPowered === undefined ||
        wasFire === undefined ||
        wasSafe === undefined ||
        wasSan === undefined
          ? UTIL_HAD_UNDEF
          : 0);
      prevStopFlags[idx] =
        (hadBusStop ? STOP_BUS : 0) |
        (hadTourBusStop ? STOP_TOUR_BUS : 0) |
        (t.transferHub ? STOP_TRANSFER : 0);
      if (st === 'bike_share_dock' && wasPowered !== false && !(t.buildProgress < 80)) {
        paintBikeShareDock(bikeShareMask, x, y);
      }
      if (st === 'none' && t.resourceNode !== 'none' && t.resourceNode !== 'fish') {
        bareDepositTiles.push(t);
      }
      if (oid !== null && st !== 'none') {
        // Housing as recalculatePopAndCap counts it, with the shortage from before this pass reset it.
        const cap = tileHousingCapacity(t, wasMissing);
        if (cap > 0) {
          // builtYear rides along so fillOccupancy's oldest-first sort needs no tile read per comparison.
          const builtAt = t.builtYear ?? 0;
          const list = housingByCiv.get(oid);
          if (list) list.push({ idx, cap, builtAt });
          else housingByCiv.set(oid, [{ idx, cap, builtAt }]);
        }
      }
      if (stopKind === 'bus') stopFlags[idx] |= STOP_BUS;
      else if (stopKind === 'tour_bus') stopFlags[idx] |= STOP_TOUR_BUS;
      // isRoadPassable(t), inlined so the deck / tube are read once (the rail check below needs them too)
      const deck = t.elevatedDeck;
      const tube = t.tunnelTube;
      const roadPassable = deck?.kind === 'highway' || tube?.kind === 'road' || isRoadPassable(st);
      if (stopKind && oid !== null && roadPassable) {
        stampField(x, y, 4, transitGrid, stopKind === 'tram' ? 66 : stopKind === 'tour_bus' ? 54 : 58, oid);
        if (stopKind === 'tram' && isTramStopTile(t)) {
          const arr = manualTramStopsByCiv.get(oid) ?? [];
          arr.push(t);
          manualTramStopsByCiv.set(oid, arr);
        } else if (stopKind === 'tour_bus') {
          const arr = manualTourBusStopsByCiv.get(oid) ?? [];
          arr.push(t);
          manualTourBusStopsByCiv.set(oid, arr);
        }
      }

      if ((landBits[idx] & LAND_BIT_NOT_WATER) === 0) {
        utilFlags[idx] |= UTIL_WATER;
        // Only shoreline water tiles (with at least one non-water 8-neighbor) need to seed the radial water BFS
        let isShore = false;
        let nearLand2 = false;
        if (rowPrev && rowNext && x > 0 && x + 1 < MAP_SIZE) {
          // Same tests as reading the 8 / 12 neighbour tiles, from the per-tile land bits (see fillOwnerRowsThrough)
          const up = idx - MAP_SIZE;
          const dn = idx + MAP_SIZE;
          isShore =
            ((landBits[up - 1] | landBits[up] | landBits[up + 1] | landBits[idx - 1] | landBits[idx + 1] |
              landBits[dn - 1] | landBits[dn] | landBits[dn + 1]) &
              LAND_BIT_NOT_WATER) !== 0;
          if (!isShore && y >= 2 && y + 2 < MAP_SIZE && x >= 2 && x + 2 < MAP_SIZE) {
            const up2 = up - MAP_SIZE;
            const dn2 = dn + MAP_SIZE;
            nearLand2 =
              ((landBits[up2 - 1] | landBits[up2] | landBits[up2 + 1] | landBits[dn2 - 1] | landBits[dn2] |
                landBits[dn2 + 1] | landBits[up - 2] | landBits[idx - 2] | landBits[dn - 2] | landBits[up + 2] |
                landBits[idx + 2] | landBits[dn + 2]) &
                LAND_BIT_RAISED) !== 0;
          } else if (!isShore) {
            nearLand2 = true;
          }
        } else {
          nearLand2 = true;
          for (let dy = -1; dy <= 1 && !isShore; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= MAP_SIZE) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              if (nx < 0 || nx >= MAP_SIZE) continue;
              if ((landBits[ny * MAP_SIZE + nx] & LAND_BIT_NOT_WATER) !== 0) {
                isShore = true;
                break;
              }
            }
          }
        }
        if (isShore || nearLand2) {
          stampField(x, y, 2, lvBonusGrid, 10);
        } else if (lvBonusGrid[idx] < 54) {
          lvBonusGrid[idx] = 54;
        }
        if (isShore) {
          pushWaterSeed(x, y, null, 3);
        }
      } else if (t.moisture >= 45) {
        utilFlags[idx] |= UTIL_WATER;
      }

      const hasOwner = oid !== null;
      if (hasOwner) {
        ownedTiles.push(t);
      } else {
        // Unowned freight-rail tiles (bridges, tunnels, crossings) for the supply-chain rail BFS. This runs on most of
        // the map, and tiles come in many shapes, so every property read here is a slow megamorphic lookup: read
        // `structure` once (the first version re-read it up to six times), which cut this branch by about 40%. The
        // structure, deck and tube are now read once at the top of the loop body.
        if (t.stockout) t.stockout = false;
        if (
          st === 'none' &&
          stopKind === undefined &&
          deck === undefined &&
          tube === undefined &&
          !t.hasRailCrossing &&
          !t.hasSubwayStation
        ) {
          if (t.zone !== 'none' && isCityBlockTile(t)) cityBlockSeeds.push(t);
          continue;
        }
        // The build-progress test comes last: buildProgress holds fractions (builder units add 20 * dt), so V8 keeps
        // it as a boxed double and reading it is one more memory access per tile; almost no tile here is rail.
        if (
          (st === 'rail_track' ||
            st === 'rail_bridge' ||
            st === 'train_station' ||
            st === 'grand_central' ||
            st === 'grand_central_hall' ||
            st === 'transit_hub' ||
            st === 'freight_depot' ||
            st === 'cargo_seaport' ||
            st === 'cargo_quay' ||
            st === 'rail_transfer_yard' ||
            st === 'transit_portal' ||
            deck?.kind === 'el_rail' ||
            deck?.kind === 'hsr' ||
            tube?.kind === 'rail' ||
            t.hasRailCrossing) &&
          t.buildProgress >= 80
        ) {
          unownedRailTiles.push(t);
        }
      }

      if (hasOwner || st !== 'none' || t.hasSubwayStation || stopKind !== undefined) {
        solverScanTiles.push(t);
      }
      if (t.zone !== 'none' || (st !== 'none' && st !== 'ruins')) {
        if (isCityBlockTile(t)) {
          cityBlockSeeds.push(t);
        }
      }

      const waterPipe = t.waterPipe;
      if (waterPipe && oid !== null) {
        utilFlags[idx] |= UTIL_WATER;
        waterRoadDist[idx] = 0;
        waterRoadQueue.push({ x, y, dist: 0, civId: oid });
        pushWaterSeed(x, y, oid, 4);
        if (st !== 'aqueduct') {
          stampField(x, y, 2, lvBonusGrid, 6);
        }
      }

      if (roadPassable) {
        roadLikeTiles.push(t);
        if (oid !== null && t.sunkenHighway && t.parkCapStyle) {
          parkCapCountByCiv.set(oid, (parkCapCountByCiv.get(oid) ?? 0) + 1);
        }
      }
      if (roadPassable || st === 'pedestrian_street') {
        driveableTiles.push(t);
      }
      // A Viaduct Station is a train station on a viaduct deck tile, whatever runs beneath it (even bare ground)
      if (oid !== null && deck !== undefined && isViaductStation(t)) {
        const arr = trainStationsByCiv.get(oid) ?? [];
        arr.push(t);
        trainStationsByCiv.set(oid, arr);
      }
      if (st === 'none') continue;
      const bp = t.buildProgress;
      if (bp >= 80 && oid !== null && ((st === 'aqueduct' && !waterPipe) || isWaterSourceType(st))) {
        utilFlags[idx] |= UTIL_WATER;
        waterRoadDist[idx] = 0;
        waterRoadQueue.push({ x, y, dist: 0, civId: oid });
        pushWaterSeed(x, y, oid, waterSourceSeedRadius(st));
      }
      if (oid !== null && st === 'transit_portal' && bp >= 80) {
        portalsByCiv.add(oid);
      }
      if (isMultiTilePrimary(t)) {
        if (isMultiTile(t)) {
          multiTilePrimaries.push(t);
        }
        if (oid !== null && bp >= 80 && CAMPUS_STRUCTURES.has(st)) {
          const campusList = campusTilesByCiv.get(oid);
          if (campusList) campusList.push(t);
          else campusTilesByCiv.set(oid, [t]);
        }
        if (oid !== null && bp >= 80 && THEME_PARK_STRUCTURES.has(st)) {
          const { w: tw, h: th } = getMultiTileSize(t);
          const entry: ThemeParkLotInfo = { t, x0: t.x, y0: t.y, x1: t.x + tw - 1, y1: t.y + th - 1, st };
          const tpList = themeParkLotsByCiv.get(oid);
          if (tpList) tpList.push(entry);
          else themeParkLotsByCiv.set(oid, [entry]);
        }
        if (oid !== null && bp >= 100 && requiresRoadConnection(st)) {
          jobCheckTiles.push(t);
        }
      }
      if (!isNetworkAnchor(st)) {
        roadConnectCandidates.push(t);
      }
      if (bp < 80) continue;

      const owner = oid !== null ? civById.get(oid) : undefined;
      const district = t.districtId != null ? districtById.get(t.districtId) : undefined;
      const rStyleForCleanAir =
        st === 'road' || st === 'bridge' ? getEffectiveRoadStyle(t) : null;
      const pedRoadPollMult =
        district?.policies.pedestrianCore &&
        rStyleForCleanAir !== null &&
        rStyleForCleanAir !== 'highway' &&
        rStyleForCleanAir !== 'highway_elevated'
          ? 0.65
          : 1.0;
      const cleanAirMult =
        (owner?.ordinances?.clean_air ? 0.58 : 1.0) *
        (owner?.ordinances?.green_roof_mandate ? 0.9 : 1.0) *
        (district?.policies.ecoDistrict ? 0.55 : 1.0) *
        (district?.policies.cleanAirZone ? 0.5 : 1.0) *
        pedRoadPollMult;

      if (
        st === 'town_hall' ||
        st === 'dock' ||
        st === 'ferry_terminal' ||
        st === 'ferry_transit_hub' ||
        st === 'airdock' ||
        st === 'regional_airport' ||
        st === 'international_airport' ||
        st === 'cruise_terminal' ||
        st === 'transit_depot' ||
        st === 'tour_bus_depot' ||
        st === 'metro_station' ||
        st === 'train_station' ||
        st === 'grand_central' ||
        st === 'grand_central_hall' ||
        st === 'transit_hub' ||
        st === 'gondola_station' ||
        st === 'funicular_station' ||
        st === 'cargo_seaport' ||
        st === 'cargo_quay' ||
        st === 'cruise_pier' ||
        st === 'airfield' ||
        st === 'air_terminal' ||
        st === 'spaceport' ||
        hasSubwayStation(t)
      ) {
        utilFlags[idx] |= UTIL_ROAD;
        roadQueue.push({ x, y, civId: oid });
      }

      if (st === 'canal' && bp >= 80) {
        utilFlags[idx] |= UTIL_WATER;
        stampField(x, y, 2, lvBonusGrid, 10);
        pushWaterSeed(x, y, oid, 3);
        if (t.hasBikeLane) {
          stampField(x, y, 2, pollGrid, -4);
          stampField(x, y, 2, lvBonusGrid, 6);
        }
      } else if (st === 'drawbridge' && bp >= 80) {
        utilFlags[idx] |= UTIL_WATER;
        stampField(x, y, 2, lvBonusGrid, 4);
      }

      if (oid !== null && isPowerSourceType(st)) {
        utilFlags[idx] |= UTIL_POWER;
        powerDist[idx] = 0;
        powerRoadQueue.push({ x, y, dist: 0, civId: oid });
        powerSeedList.push({ x, y, civId: oid, radMax: powerWirelessRadius(t) });
      }
      if (st === 'tsunami_buoy' && bp >= 80) {
        utilFlags[idx] |= UTIL_POWER;
      }

      if ((st === 'transit_depot' || st === 'tour_bus_depot') && oid !== null) {
        const dOrig = t.multiTileOrigin ? tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t : t;
        const dSz = getMultiTileSize(dOrig);
        const maxDist = Math.max(
          16,
          Math.round(16 * lotRadiusMult('transit_depot', dSz.w, dSz.h) * (1 + 0.18 * ((dOrig.level || 1) - 1)))
        );
        transitRoadDist[idx] = 0;
        transitRoadQueue.push({ x, y, dist: 0, maxDist, civId: oid });
      }

      if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;

      if (oid !== null) {
        if (isServiceExtension(st) || isExtensibleService(st)) {
          serviceExtCandidates.push(t);
        }
        if (hasSubwayStation(t)) {
          const arr = metroStationsByCiv.get(oid) ?? [];
          arr.push(t);
          metroStationsByCiv.set(oid, arr);
        }
        if (st === 'transit_depot') {
          const arr = transitDepotsByCiv.get(oid) ?? [];
          arr.push(t);
          transitDepotsByCiv.set(oid, arr);
        } else if (st === 'tour_bus_depot') {
          const arr = tourBusDepotsByCiv.get(oid) ?? [];
          arr.push(t);
          tourBusDepotsByCiv.set(oid, arr);
        } else if (st === 'train_station' || st === 'grand_central' || st === 'grand_central_hall' || st === 'transit_hub') {
          const arr = trainStationsByCiv.get(oid) ?? [];
          arr.push(t);
          trainStationsByCiv.set(oid, arr);
        } else if (st === 'dock' || st === 'ferry_terminal' || st === 'ferry_transit_hub') {
          const ferryOk =
            st === 'ferry_terminal' || st === 'ferry_transit_hub'
              ? !isFerryTerminalBlockaded(tiles, t)
              : !t.blockaded;
          if (st === 'ferry_terminal' || st === 'ferry_transit_hub') {
            const sg = stationStampGeom(t);
            const isHub = st === 'ferry_transit_hub';
            if (ferryOk) {
              stampField(sg.cx, sg.cy, scaleStampRadius(isHub ? 7 : 5, sg.svcRadMult), transitGrid, (isHub ? 92 : 82) * sg.svcPeakMult, oid);
            }
            stampField(sg.cx, sg.cy, scaleStampRadius(isHub ? 5 : 4, sg.svcRadMult), lvBonusGrid, (isHub ? 18 : 14) * sg.svcPeakMult);
          }
          if (ferryOk) {
            const arr = ferryTerminalsByCiv.get(oid) ?? [];
            arr.push(t);
            ferryTerminalsByCiv.set(oid, arr);
          }
        } else if (st === 'cargo_seaport' || st === 'cargo_quay') {
          const sg = stationStampGeom(t);
          stampField(sg.cx, sg.cy, scaleStampRadius(3, sg.rMult), pollGrid, 14 * cleanAirMult);
          stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.svcRadMult), transitGrid, 45 * sg.svcPeakMult, oid);
          stampField(sg.cx, sg.cy, scaleStampRadius(3, sg.svcRadMult), lvBonusGrid, 8 * sg.svcPeakMult);
          const arr = seaportsByCiv.get(oid) ?? [];
          arr.push(t);
          seaportsByCiv.set(oid, arr);
        } else if (st === 'freight_depot' || st === 'rail_transfer_yard') {
          const sg = stationStampGeom(t);
          stampField(sg.cx, sg.cy, scaleStampRadius(3, sg.rMult), pollGrid, 10 * cleanAirMult);
          stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.svcRadMult), transitGrid, 40 * sg.svcPeakMult, oid);
          const arr = freightDepotsByCiv.get(oid) ?? [];
          arr.push(t);
          freightDepotsByCiv.set(oid, arr);
        } else if (st === 'substation') {
          const arr = substationsByCiv.get(oid) ?? [];
          arr.push(t);
          substationsByCiv.set(oid, arr);
        } else if (st === 'fire_station' || st === 'fire_aviation_base') {
          const arr = fireStationsByCiv.get(oid) ?? [];
          arr.push(t);
          fireStationsByCiv.set(oid, arr);
        } else if (st === 'police_station' || st === 'police_hq' || st === 'citadel' || st === 'courthouse') {
          const arr = policeStationsByCiv.get(oid) ?? [];
          arr.push(t);
          policeStationsByCiv.set(oid, arr);
        } else if (st === 'hospital' || st === 'neighborhood_clinic' || st === 'medical_research_center') {
          const arr = hospitalsByCiv.get(oid) ?? [];
          arr.push(t);
          hospitalsByCiv.set(oid, arr);
        } else if (isWasteSiteType(st) || st === 'compost_yard' || st === 'plasma_gasifier') {
          const arr = recyclingByCiv.get(oid) ?? [];
          arr.push(t);
          recyclingByCiv.set(oid, arr);
        }
        if (
          st === 'bike_share_dock' ||
          st === 'crematorium' ||
          st === 'homeless_shelter' ||
          isTelecomNodeStructure(st) ||
          st === 'prison' ||
          st === 'rehab_center'
        ) {
          postPowerAerialOrMicroStations.push(t);
        }

        // Collect tourism gateways, hotels, sightseeing, nightlife & retail anchors for auto-bus & tour-bus routing
        if (
          st === 'regional_airport' ||
          st === 'international_airport' ||
          st === 'cruise_terminal' ||
          st === 'grand_hotel' ||
          st === 'museum' ||
          st === 'art_museum' ||
          st === 'natural_history_museum' ||
          st === 'opera_house' ||
          st === 'theme_park_gate' ||
          st === 'neon_casino'
        ) {
          const bArr = busTourismHubsByCiv.get(oid) ?? [];
          bArr.push(t);
          busTourismHubsByCiv.set(oid, bArr);
        }
        let wpBucket: 'gateway' | 'lodging' | 'sightseeing' | 'nightlife' | 'retail' | null = null;
        if (
          st === 'international_airport' ||
          st === 'regional_airport' ||
          st === 'airfield' ||
          st === 'cruise_terminal' ||
          st === 'cruise_pier' ||
          st === 'train_station' ||
          st === 'grand_central' ||
          st === 'grand_central_hall' ||
          st === 'transit_hub' ||
          st === 'gondola_station' ||
          st === 'funicular_station' ||
          st === 'ferry_terminal' ||
          st === 'ferry_transit_hub' ||
          st === 'airdock' ||
          st === 'spaceport'
        ) {
          wpBucket = 'gateway';
        } else if (st === 'grand_hotel' || st === 'beach_resort') {
          wpBucket = 'lodging';
        } else if (
          st === 'museum' ||
          st === 'art_museum' ||
          st === 'natural_history_museum' ||
          st === 'gallery_loft' ||
          st === 'opera_house' ||
          st === 'stadium' ||
          st === 'arena' ||
          st === 'zoo' ||
          st === 'theme_park_gate' ||
          st === 'roller_coaster' ||
          st === 'ferris_wheel' ||
          st === 'water_park' ||
          st === 'observation_tower' ||
          st === 'cathedral' ||
          st === 'botanical_dome' ||
          st === 'wonder'
        ) {
          wpBucket = 'sightseeing';
        } else if (st === 'neon_casino' || isNightlifeVenue(st)) {
          wpBucket = 'nightlife';
        } else if (
          st === 'department_store' ||
          st === 'boutique_arcade' ||
          st === 'emporium' ||
          st === 'market'
        ) {
          wpBucket = 'retail';
        }
        if (wpBucket) {
          const wpArr = tourWaypointsByCiv.get(oid) ?? [];
          wpArr.push({ tile: t, bucket: wpBucket });
          tourWaypointsByCiv.set(oid, wpArr);
        }
      }

      if (st === 'landfill') {
        landfillStampEntries.push({ t, cleanAirMult });
      }
      // Pollution emitters, scrubbers, education & land value stamps (scaled by footprint & level)
      emitStructureStamps(
        t,
        x,
        y,
        oid,
        owner,
        cleanAirMult,
        ctx.totalTicks,
        stampField,
        pollGrid,
        lvBonusGrid,
        eduGrid,
        transitGrid,
        eduStations,
        ctx.tiles
      );

      if ((t.wasteLoad ?? 0) >= 65) {
        stampField(x, y, 2, pollGrid, 18);
        stampField(x, y, 2, lvBonusGrid, -12);
      }
    }
  }
  };
  seedEmittersPass();
  fillOwnerRowsThrough(MAP_SIZE - 1);
  stampCurationLandValuePass(ctx, ownedTiles, lvBonusGrid);
  yield 'cityEmitters';

  // Wrapped in a closure so Pass 1B..2E stays optimizable under V8's bytecode size limit.
  const utilityConductionAndServicesPass = (): void => {
  // Pass 1B: Connected Underground Subway Tunnels project transit coverage to the street corridors above
  const tunnelQueue: { x: number; y: number; civId: number | null }[] = [];
  for (const [civId, metros] of metroStationsByCiv) {
    for (const st of metros) {
      const idx = st.y * MAP_SIZE + st.x;
      if (!connectedTunnel[idx]) {
        connectedTunnel[idx] = 1;
        tunnelQueue.push({ x: st.x, y: st.y, civId });
      }
    }
  }
  let tunHead = 0;
  while (tunHead < tunnelQueue.length) {
    const cur = tunnelQueue[tunHead++];
    const ct = tiles[cur.y][cur.x];
    for (let d = 0; d < 8; d++) {
      const nx = cur.x + DIRS_8_X[d];
      const ny = cur.y + DIRS_8_Y[d];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      if (connectedTunnel[nIdx]) continue;
      const nt = tiles[ny][nx];
      if (d >= 4 && !hasSubwayDiagCorridor(ct, nt, d)) continue;
      if (
        !nt.subwayTunnel &&
        !hasSubwayStation(nt) &&
        nt.structure !== 'transit_portal' &&
        nt.tunnelTube?.kind !== 'rail'
      ) {
        continue;
      }
      connectedTunnel[nIdx] = 1;
      tunnelQueue.push({ x: nx, y: ny, civId: cur.civId });
      stampField(nx, ny, 1, transitGrid, 40, nt.ownerCivId ?? cur.civId);
    }
  }

  // Pass 2A: Road connectivity BFS from town halls, docks, airdocks & transit hubs (strict ownerCivId isolation)
  let rHead = 0;
  while (rHead < roadQueue.length) {
    const cur = roadQueue[rHead++];
    const ct = tiles[cur.y][cur.x];
    for (let d = 0; d < 8; d++) {
      const nx = cur.x + DIRS_8_X[d];
      const ny = cur.y + DIRS_8_Y[d];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      const nt = tiles[ny][nx];
      if ((utilFlags[nIdx] & UTIL_ROAD) !== 0 || !hasDiagCorridor(ct, nt, d)) continue;
      if (cur.civId !== null && nt.ownerCivId !== null && nt.ownerCivId !== cur.civId) continue;
      if (isNetworkAnchorTile(nt)) {
        utilFlags[nIdx] |= UTIL_ROAD;
        roadQueue.push({ x: nx, y: ny, civId: nt.ownerCivId ?? cur.civId });
      }
    }
  }

  // Mark roadside structures within Chebyshev radius 2 (2-deep city blocks) as connected to the street network
  for (let i = 0; i < roadConnectCandidates.length; i++) {
    const t = roadConnectCandidates[i];
    const x = t.x;
    const y = t.y;
    const tIdx = y * MAP_SIZE + x;
    if ((utilFlags[tIdx] & UTIL_ROAD) !== 0) continue;
    let linked = false;
    const yLo = y >= 2 ? y - 2 : 0;
    const yHi = y + 2 < MAP_SIZE ? y + 2 : MAP_SIZE - 1;
    const xLo = x >= 2 ? x - 2 : 0;
    const xHi = x + 2 < MAP_SIZE ? x + 2 : MAP_SIZE - 1;
    for (let ny = yLo; ny <= yHi && !linked; ny++) {
      const nRow = tiles[ny];
      const rowBase = ny * MAP_SIZE;
      for (let nx = xLo; nx <= xHi; nx++) {
        const nt = nRow[nx];
        if (t.ownerCivId !== null && nt.ownerCivId !== null && nt.ownerCivId !== t.ownerCivId) continue;
        if ((utilFlags[rowBase + nx] & UTIL_ROAD) !== 0 && isNetworkAnchor(nt.structure)) {
          linked = true;
          break;
        }
      }
    }
    if (linked) utilFlags[tIdx] |= UTIL_ROAD;
  }

  // Service plazas are road-served by a connected highway tile they touch, including an elevated highway deck
  // (whose tile structure is 'none'). Deliberately not applied to other buildings.
  for (let i = 0; i < roadConnectCandidates.length; i++) {
    const t = roadConnectCandidates[i];
    const tIdx = t.y * MAP_SIZE + t.x;
    if ((utilFlags[tIdx] & UTIL_ROAD) !== 0 || t.structure !== 'service_plaza') continue;
    let linked = false;
    for (let dy = -1; dy <= 1 && !linked; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = t.x + dx;
        const ny = t.y + dy;
        const nt = tiles[ny]?.[nx];
        if (!nt || (utilFlags[ny * MAP_SIZE + nx] & UTIL_ROAD) === 0 || !isHighwayTile(nt)) continue;
        if (t.ownerCivId !== null && nt.ownerCivId !== null && nt.ownerCivId !== t.ownerCivId) continue;
        linked = true;
        break;
      }
    }
    if (linked) utilFlags[tIdx] |= UTIL_ROAD;
  }

  // Contiguous City Block Decomposition (4-orthogonal zoned lots & non-aqueduct city buildings)
  // Any contiguous city block touching the connected road network gets full road connectivity and injects
  // its interior aqueduct/power sources onto adjacent roads!
  const visitedBlock = reuseBufs ? (EVAL_BLOCK_VISITED_BUF.fill(0), EVAL_BLOCK_VISITED_BUF) : new Uint8Array(TOTAL_TILES);
  const blockComponents: { tiles: Tile[]; ownerCivId: number | null }[] = [];
  for (let bi = 0; bi < cityBlockSeeds.length; bi++) {
    const root = cityBlockSeeds[bi];
    const rootIdx = root.y * MAP_SIZE + root.x;
    if (visitedBlock[rootIdx]) {
      continue;
    }

      const compTiles: Tile[] = [];
      const bq: Tile[] = [root];
      visitedBlock[rootIdx] = 1;
      let bHead = 0;
      let compRoad = false;
      let waterCiv: number | null = null;
      let powerCiv: number | null = null;
      const adjRoadIndices: number[] = [];

      while (bHead < bq.length) {
        const cur = bq[bHead++];
        compTiles.push(cur);
        if (utilFlags[cur.y * MAP_SIZE + cur.x] & UTIL_ROAD) compRoad = true;
        if (hasWaterConduit(cur) && cur.ownerCivId !== null && waterCiv === null) {
          waterCiv = cur.ownerCivId;
        }
        if (isPowerSourceType(cur.structure) && cur.buildProgress >= 80 && cur.ownerCivId !== null && powerCiv === null) {
          powerCiv = cur.ownerCivId;
        }
        for (let d = 0; d < 4; d++) {
          const nx = cur.x + ORTHO_DIRS[d][0];
          const ny = cur.y + ORTHO_DIRS[d][1];
          if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
          const nt = tiles[ny][nx];
          const nIdx = ny * MAP_SIZE + nx;
          if (isNetworkAnchor(nt.structure)) {
            adjRoadIndices.push(nIdx);
            if (utilFlags[nIdx] & UTIL_ROAD) compRoad = true;
            continue;
          }
          if (
            nt.structure === 'aqueduct' &&
            nt.buildProgress >= 80 &&
            nt.ownerCivId !== null &&
            nt.ownerCivId === root.ownerCivId &&
            waterCiv === null
          ) {
            waterCiv = nt.ownerCivId;
          }
          if (!visitedBlock[nIdx] && isCityBlockTile(nt) && nt.ownerCivId === root.ownerCivId) {
            visitedBlock[nIdx] = 1;
            bq.push(nt);
          }
        }
      }

      if (compRoad) {
        for (let ci = 0; ci < compTiles.length; ci++) {
          const ct = compTiles[ci];
          utilFlags[ct.y * MAP_SIZE + ct.x] |= UTIL_ROAD;
        }
      }
      if (waterCiv !== null) {
        for (let ri = 0; ri < adjRoadIndices.length; ri++) {
          const rIdx = adjRoadIndices[ri];
          if (waterRoadDist[rIdx] !== -1) continue;
          const rt = tiles[(rIdx / MAP_SIZE) | 0][rIdx % MAP_SIZE];
          if (rt.ownerCivId !== null && rt.ownerCivId !== waterCiv) continue;
          waterRoadDist[rIdx] = 1;
          utilFlags[rIdx] |= UTIL_WATER;
          pushWaterSeed(rt.x, rt.y, waterCiv, 3);
          waterRoadQueue.push({ x: rt.x, y: rt.y, dist: 1, civId: waterCiv });
        }
      }
      if (powerCiv !== null) {
        for (let ri = 0; ri < adjRoadIndices.length; ri++) {
          const rIdx = adjRoadIndices[ri];
          if (powerDist[rIdx] !== -1) continue;
          const rt = tiles[(rIdx / MAP_SIZE) | 0][rIdx % MAP_SIZE];
          if (rt.ownerCivId !== null && rt.ownerCivId !== powerCiv) continue;
          powerDist[rIdx] = 1;
          utilFlags[rIdx] |= UTIL_POWER;
          powerSeedList.push({ x: rt.x, y: rt.y, civId: powerCiv, radMax: 3 });
          powerRoadQueue.push({ x: rt.x, y: rt.y, dist: 1, civId: powerCiv });
        }
      }
      blockComponents.push({ tiles: compTiles, ownerCivId: root.ownerCivId });
  }

  // Pass 2A-Transit: Transit Depot bus/tram conduction along streets (range 16+, scaled by depot footprint & level)
  let tHead = 0;
  while (tHead < transitRoadQueue.length) {
    const cur = transitRoadQueue[tHead++];
    if (cur.dist >= cur.maxDist) continue;
    const ct = tiles[cur.y][cur.x];
    for (let d = 0; d < 8; d++) {
      const nx = cur.x + DIRS_8_X[d];
      const ny = cur.y + DIRS_8_Y[d];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nt = tiles[ny][nx];
      if (!hasDiagCorridor(ct, nt, d) || !isNetworkAnchorTile(nt)) continue;
      if (nt.ownerCivId !== null && nt.ownerCivId !== cur.civId) {
        continue;
      }
      const nextDist = cur.dist + 1;
      const nIdx = ny * MAP_SIZE + nx;
      if (transitRoadDist[nIdx] !== -1 && transitRoadDist[nIdx] <= nextDist) continue;
      transitRoadDist[nIdx] = nextDist;
      const avenueMult = getEffectiveRoadStyle(nt) === 'bus_tram' ? 1.52 : nt.level >= 2 ? 1.18 : 1.0;
      const strength = Math.round(Math.max(25, (80 - nextDist * 2.8) * avenueMult));
      stampField(nx, ny, 2, transitGrid, strength, cur.civId);
      transitRoadQueue.push({ x: nx, y: ny, dist: nextDist, maxDist: cur.maxDist, civId: cur.civId });
    }
  }

  // Pass 2B: Aqueduct & Water Pipe conduction across the entire connected road network -> radial irrigation
  let wHead = 0;
  while (wHead < waterRoadQueue.length) {
    const cur = waterRoadQueue[wHead++];
    const ct = tiles[cur.y][cur.x];
    for (let d = 0; d < 8; d++) {
      const nx = cur.x + DIRS_8_X[d];
      const ny = cur.y + DIRS_8_Y[d];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nt = tiles[ny][nx];
      if (!hasDiagCorridor(ct, nt, d)) continue;
      if (!isNetworkAnchorTile(nt) && !hasWaterConduit(nt)) continue;
      if (nt.ownerCivId !== null && nt.ownerCivId !== cur.civId) {
        continue;
      }
      const nextDist = cur.dist + 1;
      const nIdx = ny * MAP_SIZE + nx;
      if (waterRoadDist[nIdx] !== -1 && waterRoadDist[nIdx] <= nextDist) continue;
      waterRoadDist[nIdx] = nextDist;
      utilFlags[nIdx] |= UTIL_WATER;
      pushWaterSeed(nx, ny, cur.civId, 3);
      waterRoadQueue.push({ x: nx, y: ny, dist: nextDist, civId: cur.civId });
    }
  }

  // Radiate water to nearby tiles from shores (r=3), aqueducts/pipes (r=4), and watered streets (r=3)
  const wRadRem = reuseBufs ? EVAL_WRAD_REM_BUF.fill(-1) : new Int8Array(TOTAL_TILES).fill(-1);
  const wRadQIdx = reuseBufs ? EVAL_WRAD_Q_IDX_BUF : new Int32Array(TOTAL_TILES * 4);
  const wRadQRem = reuseBufs ? EVAL_WRAD_Q_REM_BUF : new Int8Array(TOTAL_TILES * 4);
  const wRadQCiv = reuseBufs ? EVAL_WRAD_Q_CIV_BUF : new Int16Array(TOTAL_TILES * 4);
  let wRadQLen = 0;
  for (let passRad = 4; passRad >= 3; passRad--) {
    for (let i = 0; i < waterSeedLen; i++) {
      if (waterSeedRad[i] !== passRad) continue;
      const sIdx = waterSeedY[i] * MAP_SIZE + waterSeedX[i];
      if (wRadRem[sIdx] >= passRad) continue;
      wRadRem[sIdx] = passRad;
      if (wRadQLen < wRadQIdx.length) {
        wRadQIdx[wRadQLen] = sIdx;
        wRadQRem[wRadQLen] = passRad;
        wRadQCiv[wRadQLen] = waterSeedCiv[i];
        wRadQLen++;
      }
    }
  }
  let wRadHead = 0;
  while (wRadHead < wRadQLen) {
    const curIdx = wRadQIdx[wRadHead];
    const curRem = wRadQRem[wRadHead];
    const curCiv = wRadQCiv[wRadHead];
    wRadHead++;
    if (curRem <= 0) continue;
    const nextRem = curRem - 1;
    const cx = curIdx % MAP_SIZE;
    const cy = (curIdx / MAP_SIZE) | 0;
    const yLo = cy > 0 ? cy - 1 : 0;
    const yHi = cy + 1 < MAP_SIZE ? cy + 1 : MAP_SIZE - 1;
    const xLo = cx > 0 ? cx - 1 : 0;
    const xHi = cx + 1 < MAP_SIZE ? cx + 1 : MAP_SIZE - 1;
    for (let ny = yLo; ny <= yHi; ny++) {
      const rowBase = ny * MAP_SIZE;
      for (let nx = xLo; nx <= xHi; nx++) {
        if (nx === cx && ny === cy) continue;
        const nIdx = rowBase + nx;
        if (wRadRem[nIdx] >= nextRem) continue;
        // Shore seeds skip open water; civ seeds skip other civs' land (from landBits / ownerGrid, without
        // touching the tile)
        if (curCiv === -1) {
          if ((landBits[nIdx] & LAND_BIT_NOT_WATER) === 0) continue;
        } else {
          const no = ownerGrid[nIdx];
          if (no !== -1 && no !== curCiv) continue;
        }
        wRadRem[nIdx] = nextRem;
        utilFlags[nIdx] |= UTIL_WATER;
        if (nextRem > 0 && wRadQLen < wRadQIdx.length) {
          wRadQIdx[wRadQLen] = nIdx;
          wRadQRem[wRadQLen] = nextRem;
          wRadQCiv[wRadQLen] = curCiv;
          wRadQLen++;
        }
      }
    }
  }

  // Pass 2C: Power Works conduction across the entire connected road network -> radial aura
  const drainPowerNetworks = (): void => {
    while (pHead < powerRoadQueue.length) {
      const cur = powerRoadQueue[pHead++];
      const ct = tiles[cur.y][cur.x];
      for (let d = 0; d < 8; d++) {
        const nx = cur.x + DIRS_8_X[d];
        const ny = cur.y + DIRS_8_Y[d];
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        const nt = tiles[ny][nx];
        if (!hasDiagCorridor(ct, nt, d)) continue;
        if (!isNetworkAnchorTile(nt) && nt.structure !== 'substation') continue;
        if (nt.ownerCivId !== null && nt.ownerCivId !== cur.civId) {
          continue;
        }
        const nextDist = cur.dist + 1;
        const nIdx = ny * MAP_SIZE + nx;
        if (powerDist[nIdx] !== -1 && powerDist[nIdx] <= nextDist) continue;
        powerDist[nIdx] = nextDist;
        utilFlags[nIdx] |= UTIL_POWER;
        powerSeedList.push({
          x: nx,
          y: ny,
          civId: cur.civId,
          radMax: nt.structure === 'substation' ? powerWirelessRadius(nt) : 3,
        });
        powerRoadQueue.push({ x: nx, y: ny, dist: nextDist, civId: cur.civId });
      }
    }
  };
  let pHead = 0;
  drainPowerNetworks();

  // Radiate power out from every power plant (r=4), powered road (r=3), and substation (r=6)
  const radRem = reuseBufs ? EVAL_RAD_REM_BUF.fill(-1) : new Int8Array(TOTAL_TILES).fill(-1);
  const radQIdx = reuseBufs ? EVAL_Q_IDX_BUF : new Int32Array(TOTAL_TILES * 4);
  const radQRem = reuseBufs ? EVAL_Q_DIST_BUF : new Int16Array(TOTAL_TILES * 4);
  const radQCiv = reuseBufs ? EVAL_Q_CIV_BUF : new Int16Array(TOTAL_TILES * 4);
  let radQLen = 0;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < powerSeedList.length; i++) {
      const seed = powerSeedList[i];
      if (pass === 0 ? seed.radMax < 6 : pass === 1 ? seed.radMax < 4 || seed.radMax >= 6 : seed.radMax >= 4) continue;
      const sIdx = seed.y * MAP_SIZE + seed.x;
      if (radRem[sIdx] >= seed.radMax) continue;
      radRem[sIdx] = seed.radMax;
      if (radQLen < radQIdx.length) {
        radQIdx[radQLen] = sIdx;
        radQRem[radQLen] = seed.radMax;
        radQCiv[radQLen] = seed.civId;
        radQLen++;
      }
    }
  }
  let radHead = 0;
  const drainPowerRadial = (): void => {
    while (radHead < radQLen) {
      const curIdx = radQIdx[radHead];
      const curRem = radQRem[radHead];
      const curCiv = radQCiv[radHead];
      radHead++;
      if (curRem <= 0) continue;
      const nextRem = curRem - 1;
      const cx = curIdx % MAP_SIZE;
      const cy = (curIdx / MAP_SIZE) | 0;
      const yLo = cy > 0 ? cy - 1 : 0;
      const yHi = cy + 1 < MAP_SIZE ? cy + 1 : MAP_SIZE - 1;
      const xLo = cx > 0 ? cx - 1 : 0;
      const xHi = cx + 1 < MAP_SIZE ? cx + 1 : MAP_SIZE - 1;
      for (let ny = yLo; ny <= yHi; ny++) {
        const nRow = tiles[ny];
        const rowBase = ny * MAP_SIZE;
        for (let nx = xLo; nx <= xHi; nx++) {
          if (nx === cx && ny === cy) continue;
          const nIdx = rowBase + nx;
          if (radRem[nIdx] >= nextRem) continue;
          const nt = nRow[nx];
          if (nt.ownerCivId !== null && nt.ownerCivId !== curCiv) continue;
          radRem[nIdx] = nextRem;
          utilFlags[nIdx] |= UTIL_POWER;
          if (nextRem > 0 && radQLen < radQIdx.length) {
            radQIdx[radQLen] = nIdx;
            radQRem[radQLen] = nextRem;
            radQCiv[radQLen] = curCiv;
            radQLen++;
          }
        }
      }
    }
  };
  drainPowerRadial();

  // Grid Substation Relay: powered substations boost radius to 6 and energize adjacent unpowered roads
  for (let relayPass = 0; relayPass < 2; relayPass++) {
    let seededAny = false;
    for (const [civId, subs] of substationsByCiv) {
      for (const sub of subs) {
        const sIdx = sub.y * MAP_SIZE + sub.x;
        let energized = (utilFlags[sIdx] & UTIL_POWER) !== 0;
        if (!energized) {
          for (let d = 0; d < 4; d++) {
            const sx = sub.x + ORTHO_DIRS[d][0];
            const sy = sub.y + ORTHO_DIRS[d][1];
            const nt = tiles[sy]?.[sx];
            if (nt && (utilFlags[sy * MAP_SIZE + sx] & UTIL_POWER) !== 0 && (nt.ownerCivId === null || nt.ownerCivId === civId)) {
              energized = true;
              break;
            }
          }
        }
        if (!energized) continue;
        utilFlags[sIdx] |= UTIL_POWER;
        const subRad = powerWirelessRadius(sub);
        if (radRem[sIdx] < subRad) {
          radRem[sIdx] = subRad;
          if (radQLen < radQIdx.length) {
            radQIdx[radQLen] = sIdx;
            radQRem[radQLen] = subRad;
            radQCiv[radQLen] = civId;
            radQLen++;
          }
          seededAny = true;
        }
        for (let d = 0; d < 4; d++) {
          const nx = sub.x + ORTHO_DIRS[d][0];
          const ny = sub.y + ORTHO_DIRS[d][1];
          if (!inBounds(nx, ny)) continue;
          const nt = tiles[ny][nx];
          if (!isNetworkAnchorTile(nt)) continue;
          if (nt.ownerCivId !== null && nt.ownerCivId !== civId) continue;
          const nIdx = ny * MAP_SIZE + nx;
          if (powerDist[nIdx] === -1) {
            powerDist[nIdx] = 1;
            utilFlags[nIdx] |= UTIL_POWER;
            powerRoadQueue.push({ x: nx, y: ny, dist: 1, civId });
            seededAny = true;
          }
        }
      }
    }
    if (!seededAny) break;
    drainPowerNetworks();
    drainPowerRadial();
  }

  // Evaluate modular service extensions before coverage, landfill nuisance, sports field LV, education & capacity passes.
  evaluateServiceExtensions(ctx, serviceExtCandidates);
  for (let i = 0; i < landfillStampEntries.length; i++) {
    const entry = landfillStampEntries[i];
    const lt = entry.t;
    const sg = stationStampGeom(lt);
    const nuis = landfillNuisanceScale(lt, tiles);
    const areaScale = Math.sqrt(Math.max(1, sg.sz.w * sg.sz.h) / 9);
    stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.rMult), pollGrid, 16 * nuis * areaScale * entry.cleanAirMult);
    stampField(sg.cx, sg.cy, scaleStampRadius(5, sg.rMult), lvBonusGrid, -20 * nuis * areaScale);
  }
  {
    const fieldExtBonuses = getActiveFieldExtensionBonuses(ctx);
    for (let i = 0; i < fieldExtBonuses.length; i++) {
      const fb = fieldExtBonuses[i];
      const sg = stationStampGeom(fb.extTile);
      stampField(sg.cx, sg.cy, scaleStampRadius(2, sg.rMult), lvBonusGrid, fb.landValueAdd);
    }
  }

  // Pass 2D: Civic Service Radii (measured from full multi-tile bounding box, scaled by budget, level & footprint)
  applyCivicCoveragePass(tiles, civById, fireStationsByCiv, policeStationsByCiv, recyclingByCiv, utilFlags);
  // Campus synergy (campusSynergy.ts): rate each civ's campus clusters, then lift the education stations in them
  // (capacity and reach) before the capacity pass and the deferred education stamps below use them.
  {
    const techZones: CampusTechZone[] = [];
    for (const civ of ctx.civs) {
      if (!civ.isAlive) continue;
      const ev = evaluateCampusSynergy(campusTilesByCiv.get(civ.id) ?? []);
      campusEvalByCiv.set(civ.id, ev);
      civ.campusSynergy = ev.summary;
      for (const z of ev.techZones) techZones.push(z);
      const tpEv = evaluateThemeParkSynergy(themeParkLotsByCiv.get(civ.id) ?? [], civ.themeParkMiniGame, ctx.season);
      themeParkEvalByCiv.set(civ.id, tpEv);
      civ.themeParkSynergy = tpEv.summary;
    }
    setCampusTechZones(tiles, techZones);
    for (const e of eduStations) {
      if (e.civId !== null) {
        const ev = campusEvalByCiv.get(e.civId);
        const tier = ev?.tileTier.get(e.t);
        if (tier) {
          const fx = CAMPUS_TIER_EFFECTS[tier];
          e.radius = Math.max(1, Math.round(e.radius * fx.eduReachMult));
          e.capacityMult = fx.eduCapacityMult;
        }
      }
      const ext = getStationExtensionBonus(ctx, e.t);
      if (ext) {
        e.radius += ext.radiusAdd;
        e.peak += ext.eduPeakAdd;
        e.capacityMult = (e.capacityMult ?? 1) + ext.capacityMultAdd;
      }
    }
  }
  // Service capacity: station loads, tile strengths and health coverage (serviceCapacity.ts). Then the school-family
  // education fields deferred from Pass 1, each scaled by its station's capacity ratio (1 while it keeps up).
  const serviceStations = buildServiceStations(
    civById,
    fireStationsByCiv,
    policeStationsByCiv,
    hospitalsByCiv,
    eduStations,
    (t) => getStationExtensionBonus(ctx, t)
  );
  // Active Field Hospital emergency deployments contribute real health coverage & triage capacity.
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    for (const rel of activeReliefSitesForCiv(ctx, civ.id, 'field_hospital')) {
      const rt = tiles[rel.y]?.[rel.x];
      if (!rt) continue;
      serviceStations.push({
        tile: rt,
        civId: civ.id,
        kind: 'health',
        radius: RELIEF_CONFIG.field_hospital.radius,
        capacity: RELIEF_CONFIG.field_hospital.healthCapacity,
      });
    }
  }
  computeServiceCapacity(ctx, serviceStations, housingByCiv, ownerGrid);
  for (const e of eduStations) {
    const ratio = getStationLoad(ctx, e.t.x, e.t.y)?.ratio ?? 1;
    stampField(e.cx, e.cy, e.radius, eduGrid, e.peak * ratio);
  }
  // Homes past every school's radius still reach one further away, for a little education (serviceCapacity.ts).
  addFarEducation(ctx, eduGrid);

  // Pass 2E: Whole-Block Utility Sharing — any tile in a contiguous block touching a road shares roadConnected/watered/powered
  for (const comp of blockComponents) {
    let compMask = 0;
    for (const cell of comp.tiles) {
      const cf = utilFlags[cell.y * MAP_SIZE + cell.x];
      if (cf & UTIL_ROAD) compMask |= UTIL_ROAD;
      if (hasWaterConduit(cell) || (cf & UTIL_WATER)) compMask |= UTIL_WATER;
      if ((isPowerSourceType(cell.structure) && cell.buildProgress >= 80) || (cf & UTIL_POWER)) compMask |= UTIL_POWER;
      // ORTHO_DIRS (same E, W, S, N order) rather than an array literal: this runs for every tile of every block, twice a tick.
      for (let d = 0; d < 4; d++) {
        const nx = cell.x + ORTHO_DIRS[d][0];
        const ny = cell.y + ORTHO_DIRS[d][1];
        if (!inBounds(nx, ny)) continue;
        const nt = tiles[ny][nx];
        if (comp.ownerCivId !== null && nt.ownerCivId !== null && nt.ownerCivId !== comp.ownerCivId) {
          continue;
        }
        const nf = utilFlags[ny * MAP_SIZE + nx];
        if (isNetworkAnchor(nt.structure)) {
          compMask |= nf & (UTIL_ROAD | UTIL_WATER | UTIL_POWER);
        } else if (hasWaterConduit(nt) && (nf & UTIL_WATER)) {
          compMask |= UTIL_WATER;
        }
      }
    }
    if (compMask === 0) continue;
    for (const cell of comp.tiles) {
      utilFlags[cell.y * MAP_SIZE + cell.x] |= compMask;
    }
  }

  // Synchronize roadConnected, watered, powered, services, buildProgress & level across all cells of any multi-tile structure
  // Guaranteed rule: if AT LEAST ONE side/edge tile of a multi-tile building (2x2, 3x3, 4x4, etc.) touches a road,
  // every section of that building is fully connected to road, water, and power on that street!
  for (let i = 0; i < multiTilePrimaries.length; i++) {
    const t = multiTilePrimaries[i];
    const x = t.x;
    const y = t.y;
    const { w: mw, h: mh } = getMultiTileSize(t);
    let anyMask = 0;
    let maxBuildProgress = t.buildProgress;
    let maxLevel = t.level;
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = tiles[y + dy]?.[x + dx];
        if (!cell) continue;
        anyMask |= utilFlags[(y + dy) * MAP_SIZE + (x + dx)];
        if (cell.buildProgress > maxBuildProgress) maxBuildProgress = cell.buildProgress;
        if (cell.level > maxLevel) maxLevel = cell.level;
        for (let d = 0; d < 4; d++) {
          const nx = x + dx + ORTHO_DIRS[d][0];
          const ny = y + dy + ORTHO_DIRS[d][1];
          const nt = tiles[ny]?.[nx];
          if (!nt) continue;
          if (t.ownerCivId !== null && nt.ownerCivId !== null && nt.ownerCivId !== t.ownerCivId) continue;
          if (isNetworkAnchor(nt.structure)) {
            anyMask |= utilFlags[ny * MAP_SIZE + nx] & (UTIL_ROAD | UTIL_WATER | UTIL_POWER);
          }
        }
      }
    }
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = tiles[y + dy]?.[x + dx];
        if (!cell) continue;
        utilFlags[(y + dy) * MAP_SIZE + (x + dx)] |= anyMask;
        if (cell.buildProgress !== maxBuildProgress) syncCellBuildProgress(ctx, cell, maxBuildProgress);
        cell.level = maxLevel;
      }
    }
  }

  // Atomic commit of double-buffered utility & service booleans before post-power stamps and yield 'cityUtilities'.
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    for (let x = 0; x < MAP_SIZE; x++) {
      const idx = rowBase + x;
      const next = utilFlags[idx];
      const prev = prevUtilFlags[idx];
      if (next === prev) continue;
      const t = row[x];
      const diff = next ^ prev;
      const hadUndef = (prev & UTIL_HAD_UNDEF) !== 0;
      if ((diff & UTIL_ROAD) !== 0 || (hadUndef && t.roadConnected === undefined)) {
        t.roadConnected = (next & UTIL_ROAD) !== 0;
      }
      if ((diff & UTIL_WATER) !== 0 || (hadUndef && t.watered === undefined)) {
        t.watered = (next & UTIL_WATER) !== 0;
      }
      if ((diff & UTIL_POWER) !== 0 || (hadUndef && t.powered === undefined)) {
        t.powered = (next & UTIL_POWER) !== 0;
      }
      if ((diff & UTIL_FIRE) !== 0 || (hadUndef && t.fireCoverage === undefined)) {
        t.fireCoverage = (next & UTIL_FIRE) !== 0;
      }
      if ((diff & UTIL_SAFE) !== 0 || (hadUndef && t.safetyCoverage === undefined)) {
        t.safetyCoverage = (next & UTIL_SAFE) !== 0;
      }
      if ((diff & UTIL_SAN) !== 0 || (hadUndef && t.sanitationCoverage === undefined)) {
        t.sanitationCoverage = (next & UTIL_SAN) !== 0;
      }
      if (diff & UTIL_RECYCLE) t.recycleCoverage = (next & UTIL_RECYCLE) !== 0;
    }
  }

  // Post-power stamps: power & water propagation (Pass 2B/2C), substation relays, and whole-block sharing (Pass 2E)
  // are now final, so bike-share docks, crematoria, homeless shelters, and aerial lines read live utility state.
  for (let i = 0; i < postPowerAerialOrMicroStations.length; i++) {
    const pt = postPowerAerialOrMicroStations[i];
    const sg = stationStampGeom(pt);
    if (pt.structure === 'crematorium') {
      if (pt.powered && pt.watered) {
        const pOwner = pt.ownerCivId !== null ? civById.get(pt.ownerCivId) : undefined;
        const pCleanAirMult = pOwner?.ordinances?.clean_air ? 0.55 : 1;
        stampField(sg.cx, sg.cy, 3, pollGrid, 4 * pCleanAirMult);
      }
      continue;
    }
    if (pt.structure === 'homeless_shelter') {
      const pOwner = pt.ownerCivId !== null ? civById.get(pt.ownerCivId) : undefined;
      if (pt.watered && ((pOwner?.era ?? 1) < 2 || pt.powered)) {
        stampField(sg.cx, sg.cy, 3, lvBonusGrid, 4);
      }
      continue;
    }
    if (pt.structure === 'prison') {
      const pOwner = pt.ownerCivId !== null ? civById.get(pt.ownerCivId) : undefined;
      if (pt.watered && ((pOwner?.era ?? 1) < 2 || pt.powered)) {
        stampField(sg.cx, sg.cy, 4, lvBonusGrid, -10);
      }
      continue;
    }
    if (pt.structure === 'rehab_center') {
      const pOwner = pt.ownerCivId !== null ? civById.get(pt.ownerCivId) : undefined;
      if (pt.watered && ((pOwner?.era ?? 1) < 2 || pt.powered)) {
        stampField(sg.cx, sg.cy, 3, lvBonusGrid, 4);
      }
      continue;
    }
    if (isTelecomNodeStructure(pt.structure)) {
      continue; // stamped in unified pass below
    }
    if (pt.powered === false) continue;
    stampField(sg.cx, sg.cy, scaleStampRadius(5, sg.svcRadMult), transitGrid, 42 * sg.svcPeakMult, pt.ownerCivId);
    stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.svcRadMult), lvBonusGrid, 10 * sg.svcPeakMult);
    stampField(sg.cx, sg.cy, scaleStampRadius(3, sg.rMult), pollGrid, -6);
  }
  stampTelecomGrid(ctx, postPowerAerialOrMicroStations, civById);
  evaluateAerialTransitNetwork(ctx);
  stampAerialTransitGrids(ctx, transitGrid, lvBonusGrid, MAP_SIZE);
  };
  utilityConductionAndServicesPass();
  yield 'cityUtilities';

  // Rebuild Transit Lines (Metro/Subway tunnels + Surface/El Rail + Freight Rail + Trams + Bus Loops + Ferries)
  const transitLines: TransitLine[] = [];
  // A closure so it is optimized on its own (V8 bytecode size limit; see the doc comment above)
  const rebuildState = {
    ctx,
    tiles,
    reuseBufs,
    waterCompBuf: EVAL_WATER_COMP_BUF,
    waterQBuf: EVAL_WATER_Q_BUF,
    modeMaskBuf: EVAL_MODE_MASK_BUF,
    civById,
    transitLines,
    ownedTiles,
    borderHsrLinksByCiv,
    busTourismHubsByCiv,
    ferryTerminalsByCiv,
    freightDepotsByCiv,
    manualTourBusStopsByCiv,
    manualTramStopsByCiv,
    metroStationsByCiv,
    portalsByCiv,
    seaportsByCiv,
    themeParkEvalByCiv,
    tourBusDepotsByCiv,
    tourWaypointsByCiv,
    trainStationsByCiv,
    transitDepotsByCiv,
    landBits,
    lvBonusGrid,
    transitGrid,
    stopFlags,
    prevStopFlags,
    stampField,
    scaleStampRadius,
    stationStampGeom,
  };
  rebuildTransitLinesPass(rebuildState);
  borderHsrLinksByCiv = rebuildState.borderHsrLinksByCiv;
  prepareEventSurgesForCitySystems(ctx, tiles, transitLines, ownedTiles);

  // Pass 3: Local + Origin->Destination Corridor Traffic pressure + finalize pollution, education, transit & landValue
  // A closure so it is optimized on its own (V8 bytecode size limit; see the doc comment above)
  const trafficAndFieldsPass = (): void => {
  const rawTraffic = reuseBufs ? (EVAL_RAW_TRAFFIC_BUF.fill(0), EVAL_RAW_TRAFFIC_BUF) : new Float32Array(TOTAL_TILES);
  const tripOriginsByCiv = new Map<number, Array<{ road: Coord; weight: number; transit: number }>>();
  const tripDestsByCiv = new Map<number, Array<{ road: Coord; weight: number; transit: number }>>();
  const adjRoads: Tile[] = [];
  const serviceLvDebt = getServiceLandValueDebtGrid(ctx);

  // Power and bus stops are final by now, and so is the shortage of every tile but the late ones flagged here. This
  // loop visits every tile anyway, so it compares them with the codes captured in Pass 1 and marks the changes
  // (`false`: these flags never change rail topology). The late tiles are compared at the very end.
  const markUtility = ctx.markTileDirty !== undefined;
  if (markUtility) {
    forEachLateShortageTile(multiTilePrimaries, jobCheckTiles, (x, y) => {
      prevRenderCode[y * MAP_SIZE + x] |= RENDER_CODE_LATE;
    });
  }
  const noteUtilityChange = (t: Tile, x: number, y: number, idx: number): void => {
    const prev = prevRenderCode[idx];
    if ((prev & RENDER_CODE_LATE) === 0 && renderUtilityCode(t) !== prev) ctx.markTileDirty!(x, y, false);
  };

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const idx = rowBase + x;
      // structure / owner read once (megamorphic reads, see seedEmittersPass)
      const st = t.structure;
      const oid = t.ownerCivId;
      if (
        st === 'none' &&
        oid === null &&
        !t.historic &&
        pollGrid[idx] === 0 &&
        transitGrid[idx] === 0 &&
        eduGrid[idx] === 0
      ) {
        t.pollution = 0;
        t.transitCoverage = 0;
        t.educationAccess = 0;
        if (t.missingUtility !== 'none') t.missingUtility = 'none';
        if (t.trafficLoad !== 0) t.trafficLoad = 0;
        const lvCap = lvBonusGrid[idx] > 54 ? 54 : lvBonusGrid[idx];
        const rawLv = Math.round((t.elevation === 0 ? 45 : 34 + t.fertility * 0.14) + lvCap);
        t.landValue = rawLv < 5 ? 5 : rawLv > 100 ? 100 : rawLv;
        if (markUtility) noteUtilityChange(t, x, y, idx);
        continue;
      }
      const owner = oid !== null ? civById.get(oid) : undefined;
      const district = t.districtId != null ? districtById.get(t.districtId) : undefined;
      const ownerDeals = owner ? dealsByCiv.get(owner.id)! : null;
      const dealPoll = ownerDeals && st !== 'none' ? ownerDeals.pollDelta : 0;
      const dealTransit = ownerDeals && st !== 'none' ? Math.round(ownerDeals.transitBoost * 0.8) : 0;
      const blessedScrub = (t.blessedTimer ?? 0) > 0 ? 18 : 0;
      const rawPoll = Math.round(pollGrid[idx] + dealPoll - blessedScrub);
      const poll = rawPoll < 0 ? 0 : rawPoll > 100 ? 100 : rawPoll;
      // -0 (Math.round of a tiny negative stamp sum) is stored as +0: the same number to every reader (no code divides
      // by pollution, and JSON saves write both as 0), but a single -0 makes V8 keep the field as a boxed double on
      // every tile, which costs an extra memory access per tile in the whole-map loops.
      t.pollution = poll === 0 ? 0 : poll;
      const rawTrans = Math.round(transitGrid[idx] + dealTransit);
      t.transitCoverage = rawTrans < 0 ? 0 : rawTrans > 100 ? 100 : rawTrans;
      const rawEdu = Math.round(eduGrid[idx]);
      t.educationAccess = rawEdu < 0 ? 0 : rawEdu > 100 ? 100 : rawEdu;

      const cleanAirBonus = (owner?.ordinances?.clean_air ? 8 : 0) + (owner?.ordinances?.green_roof_mandate ? 4 : 0);
      const emergentLv =
        district && owner?.neighborhoodReport
          ? emergentTraitEffects(
              owner.neighborhoodReport.districtReports.find((r) => r.districtId === district.id)?.emergentTraits
            ).landValueDelta
          : 0;
      const districtLvBonus =
        (district?.policies.ecoDistrict ? 6 : 0) +
        (district?.policies.highRiseBan ? 10 : 0) +
        (district?.policies.taxRelief ? 8 : 0) +
        (district?.policies.cleanAirZone ? 8 : 0) +
        (district?.policies.historicHeightCap ? 14 : 0) +
        (district?.policies.pedestrianCore &&
        (getStructureZoneCategory(st) === 'commercial' ||
          getStructureZoneCategory(st) === 'residential' ||
          getStructureZoneCategory(st) === 'mixed' ||
          t.zone === 'commercial' ||
          t.zone === 'residential' ||
          t.zone === 'mixed')
          ? 8
          : 0) +
        (district?.specialization === 'agri_food' ? 5 : 0) +
        (district !== undefined && isIdentitySpec(district.specialization) ? districtIdentityLandValue(district, t, tiles, owner ? owner.era : 1) : 0) + // [feat-district-identity]
        emergentLv +
        (isDistrictRenewalActive(ctx, district) ? 8 : 0);
      const historicBonus = t.historic ? 6 + (owner?.ordinances?.historic_zone ? 5 : 0) : 0;
      const baseLv = t.elevation === 0 ? 45 : 34 + t.fertility * 0.14;
      const lvCap = lvBonusGrid[idx] > 54 ? 54 : lvBonusGrid[idx];
      const rentStabLvDampener = district?.policies.rentStabilization && baseLv + lvCap >= 65 ? 4 : 0;
      // Service debt: an occupied home loses value for each service it only reaches far away or at reduced strength.
      const svcDebt = serviceLvDebt !== null ? serviceLvDebt[idx] : 0;
      const rawLv = Math.round(baseLv + lvCap + cleanAirBonus + districtLvBonus + historicBonus - rentStabLvDampener - poll * 0.55 - svcDebt - (owner ? sewageLandValuePenalty(owner, st) : 0));
      t.landValue = rawLv < 5 ? 5 : rawLv > 100 ? 100 : rawLv;
      if (st !== 'none') {
        t.missingUtility = computeTileMissingUtility(owner, t);
      } else if (t.missingUtility !== 'none') {
        t.missingUtility = 'none';
      }
      if (t.trafficLoad !== 0) t.trafficLoad = 0;
      if (markUtility) noteUtilityChange(t, x, y, idx);

      if (st !== 'none' && t.buildProgress >= 40) {
        if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
        const { w: mw, h: mh } = getMultiTileSize(t);
        const areaScale = Math.min(6.5, 1 + (mw * mh - 1) * 0.42);
        const tw = tileTrafficWeight(t) * areaScale;
        if (tw > 0) {
          // The building loads its NEAREST connected road (ties split the weight), so the total stamped equals its
          // weight however many roads happen to be nearby. Its own civ's (or unclaimed) roads win; a road claimed by
          // another civ is used only when it is the only frontage (border blocks). Unconnected roads get none.
          adjRoads.length = 0;
          let bestDist = 99;
          const yLo = y >= 2 ? y - 2 : 0;
          const yHi = y + mh + 1 < MAP_SIZE ? y + mh + 1 : MAP_SIZE - 1;
          const xLo = x >= 2 ? x - 2 : 0;
          const xHi = x + mw + 1 < MAP_SIZE ? x + mw + 1 : MAP_SIZE - 1;
          for (let ny = yLo; ny <= yHi; ny++) {
            const nRow = tiles[ny];
            for (let nx = xLo; nx <= xHi; nx++) {
              const rt = nRow[nx];
              if (!isRoadLike(rt.structure) || !rt.roadConnected) continue;
              const foreign = rt.ownerCivId !== oid && rt.ownerCivId !== null;
              const dist =
                Math.max(0, Math.max(x - nx, nx - (x + mw - 1))) +
                Math.max(0, Math.max(y - ny, ny - (y + mh - 1))) +
                (foreign ? 16 : 0);
              if (dist < bestDist) {
                bestDist = dist;
                adjRoads.length = 0;
                adjRoads.push(rt);
              } else if (dist === bestDist) {
                adjRoads.push(rt);
              }
            }
          }
          if (adjRoads.length > 0) {
            const share = tw / adjRoads.length;
            for (let ai = 0; ai < adjRoads.length; ai++) {
              const rt = adjRoads[ai];
              rawTraffic[rt.y * MAP_SIZE + rt.x] += share;
            }
            if (oid !== null) {
              const zCat = getStructureZoneCategory(st);
              const roadAnchor = { x: adjRoads[0].x, y: adjRoads[0].y };
              if (zCat === 'mixed') {
                const origArr = tripOriginsByCiv.get(oid) ?? [];
                origArr.push({ road: roadAnchor, weight: tw * 0.55, transit: t.transitCoverage ?? 0 });
                tripOriginsByCiv.set(oid, origArr);
                const destArr = tripDestsByCiv.get(oid) ?? [];
                destArr.push({ road: roadAnchor, weight: tw * 0.45, transit: t.transitCoverage ?? 0 });
                tripDestsByCiv.set(oid, destArr);
              } else if (zCat === 'residential' || st === 'farm' || st === 'mine' || st === 'lumber_camp') {
                const arr = tripOriginsByCiv.get(oid) ?? [];
                arr.push({ road: roadAnchor, weight: tw, transit: t.transitCoverage ?? 0 });
                tripOriginsByCiv.set(oid, arr);
              } else if (
                zCat === 'commercial' ||
                zCat === 'industrial' ||
                st === 'dock' ||
                st === 'ferry_terminal' ||
                st === 'ferry_transit_hub' ||
                st === 'cargo_seaport' ||
                st === 'train_station' ||
                st === 'grand_central' ||
                st === 'grand_central_hall' ||
                st === 'transit_hub' ||
                st === 'gondola_station' ||
                st === 'funicular_station'
              ) {
                const arr = tripDestsByCiv.get(oid) ?? [];
                arr.push({ road: roadAnchor, weight: tw, transit: t.transitCoverage ?? 0 });
                tripDestsByCiv.set(oid, arr);
              }
            }
          }
        }
      }
    }
  }

  // Re-sync transitCoverage and missingUtility across all sections of multi-tile buildings (up to 4x4)
  for (let i = 0; i < multiTilePrimaries.length; i++) {
    const t = multiTilePrimaries[i];
    const x = t.x;
    const y = t.y;
    const { w: mw, h: mh } = getMultiTileSize(t);
    const owner = t.ownerCivId !== null ? civById.get(t.ownerCivId) : undefined;
    let maxTransit = 0;
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = tiles[y + dy]?.[x + dx];
        if (cell && (cell.transitCoverage ?? 0) > maxTransit) maxTransit = cell.transitCoverage ?? 0;
      }
    }
    const unifiedMissing = computeTileMissingUtility(owner, t);
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = tiles[y + dy]?.[x + dx];
        if (!cell) continue;
        cell.transitCoverage = maxTransit;
        cell.missingUtility = unifiedMissing;
      }
    }
  }

  // Phase 2 "one traffic truth": once the solver has produced road volumes, trafficLoad is volume / capacity and the
  // separate corridor routing below is skipped. Before the first solver run (and in tests that never set the field)
  // the building-stamp path stays as it was.
  const solverVolume = ctx.roadVolumeVeh && ctx.roadVolumeVeh.length >= TOTAL_TILES ? ctx.roadVolumeVeh : null;

  let smoothedLoad: Float32Array | undefined;
  let blendNow = false;
  if (solverVolume) {
    let state = SMOOTHED_ROAD_LOAD.get(ctx);
    if (!state) {
      state = { load: new Float32Array(TOTAL_TILES).fill(-1), buf: null, sum: NaN };
      SMOOTHED_ROAD_LOAD.set(ctx, state);
    }
    // Blend only when the solver produced new volumes (evaluations run several times a tick; the solver once).
    let sum = 0;
    for (let i = 0; i < TOTAL_TILES; i++) sum += solverVolume[i] * ((i & 15) + 1);
    blendNow = state.buf !== solverVolume || state.sum !== sum;
    state.buf = solverVolume;
    state.sum = sum;
    smoothedLoad = state.load;
  }
  // The solver's volumes already carry the time of day: each trip purpose (commute, errands, going out, long trips)
  // is loaded at its own intensity for the current phase (sim/tripPurposes.ts). Scaling by the rush-hour multiplier
  // here as well would count the time of day twice.
  const rushScale = 1;

  // Origin -> Destination Arterial Corridor Routing (bridges, gates, highways & avenues feel real downstream commute!)
  for (const [civId, origins] of tripOriginsByCiv) {
    const dests = tripDestsByCiv.get(civId);
    if (!dests || dests.length === 0) continue;
    origins.sort((a, b) => b.weight - a.weight);
    dests.sort((a, b) => b.weight - a.weight);
    const topOrigins = origins.slice(0, 12);
    const topDests = dests.slice(0, 12);

    for (let oi = 0; oi < topOrigins.length; oi++) {
      const orig = topOrigins[oi];
      const dst = topDests[oi % topDests.length];
      if (orig.road.x === dst.road.x && orig.road.y === dst.road.y) continue;
      const corridor = findShortestGridPath(
        orig.road,
        dst.road,
        (px, py) => {
          // Every drivable road piece (toll booths, roundabouts, ramps too), so one of them never cuts a corridor in two.
          const st = tiles[py][px].structure;
          return isRoadLike(st) || st === 'pedestrian_street';
        },
        170,
        tiles
      );
      if (!corridor || corridor.length < 3) continue;
      const sharedTransit = Math.min(orig.transit, dst.transit);
      const transitModeShift = sharedTransit >= 45 ? 0.55 : sharedTransit >= 25 ? 0.78 : 1.0;
      const flow = Math.min(18, (orig.weight + dst.weight) * 0.22) * transitModeShift;
      for (const step of corridor) {
        rawTraffic[step.y * MAP_SIZE + step.x] += flow;
      }
    }
  }

  const applyRoadWear = Boolean(opts?.advanceNeighborhoodTick);
  for (let ri = 0; ri < roadLikeTiles.length; ri++) {
    const t = roadLikeTiles[ri];
    const idx = t.y * MAP_SIZE + t.x;
    const owner = t.ownerCivId !== null ? civById.get(t.ownerCivId) : undefined;
    const district = t.districtId != null ? districtById.get(t.districtId) : undefined;
    const rStyle = getEffectiveRoadStyle(t);
    // [review-fix] department budget only: the Transit funding slider no longer scales road capacity (budget.ts serviceFundingDeptMult)
    const rtBudgetMult = getDepartmentBudgetMult(owner, 'roadsTransit');
    const overpassMult = t.hasOverpass ? 1.42 : 1.0;
    // Capacity comes from the shared roadSpec (style + widening level + roundabout), relative to a level-1 street.
    const tierCap = (roadSpec(t).capacity / STREET_CAPACITY) * STREET_LOAD_CAP * rtBudgetMult * overpassMult;
    const hasBike = Boolean(t.hasBikeLane || rStyle === 'bike_green');
    const bikeModeShift = hasBike ? (bikeShareMask[idx] === 1 ? 0.66 : 0.74) : 1.0;
    const transitMult = (owner?.ordinances?.transit_subsidy ? 0.82 : 1.0) * (owner?.ordinances?.congestion_pricing ? 0.8 : 1.0);
    const transitRelief = 1 - Math.min(0.5, (t.transitCoverage ?? 0) * 0.005);
    const subwayOverheadMult = connectedTunnel[idx] ? 0.8 : 1.0;
    const distTransitMult = district?.policies.freeTransitPass ? 0.75 : 1.0;
    const pedCoreRoadMult =
      district?.policies.pedestrianCore &&
      t.structure === 'road' &&
      rStyle !== 'highway' &&
      rStyle !== 'highway_elevated' &&
      (t.level ?? 1) < 3
        ? 0.25
        : 1.0;
    const effCordonTier = district?.policies.cleanAirZone
      ? getHigherCongestionTier(district.congestionTier ?? 'off', 'standard')
      : district?.congestionTier;
    const distCongestionMult = getDistrictStreetReliefMult(effCordonTier, rushHour.id);
    // A road that joins no network carries no traffic.
    const connMult = t.roadConnected ? 1.0 : 0;
    // Stamp load: building access, delivery and corridor traffic the solver does not model (original formula).
    const stampLoad = clamp(
      Math.round(
        ((rawTraffic[idx] *
          rushHour.trafficMult *
          bikeModeShift *
          transitMult *
          transitRelief *
          subwayOverheadMult *
          distTransitMult *
          pedCoreRoadMult *
          distCongestionMult *
          connMult) /
          tierCap) *
          1.45
      ) + (t.roadConnected ? Math.round((t.eventSurgeLoad ?? 0) * 0.85) : 0),
      0,
      100
    );
    t.trafficLoad = stampLoad;
    if (solverVolume) {
      // Solver load: peak-hour commute vehicles over the road's real capacity (roadSpec), v/c 1.0 landing on the
      // congested threshold. Budget and overpass scale capacity. The solver already models bike lanes, cordon pricing
      // and transit subsidy through mode choice, so only the free-transit district pass scales demand here. Time of
      // day scales the peak value; the volume-only load is blended 50/50 with the previous run's against flicker.
      // The overlay shows whichever of the two is higher, so a solver jam always shows.
      let base = -1;
      if (t.roadConnected) {
        const cap = roadSpec(t).capacity * rtBudgetMult * overpassMult;
        const target = cap > 0 ? ((solverVolume[idx] * distTransitMult) / cap) * CONGESTED_TRAFFIC_LOAD : 0;
        const prev = smoothedLoad![idx];
        base = blendNow && prev >= 0 ? prev * 0.5 + target * 0.5 : prev >= 0 && !blendNow ? prev : target;
      }
      smoothedLoad![idx] = base;
      const volumeLoad = base < 0 ? 0 : clamp(Math.round(base * rushScale + Math.round((t.eventSurgeLoad ?? 0) * 0.85)), 0, 100);
      if (volumeLoad > stampLoad) t.trafficLoad = volumeLoad;
    }

    // Road pavement wear/repair driven by Roads & Transit budget & traffic volume. Once per world tick: only in the
    // tick's main pass (advanceNeighborhoodTick). It used to run in every evaluateCitySystems call, so roads wore
    // twice per tick, three times on history-sample ticks, and once more per player tool action. The steps are the
    // old per-call steps doubled, so a normal tick moves road condition about as far as its two passes did before.
    if (applyRoadWear) {
      const curCond = t.roadCondition ?? 100;
      if (rtBudgetMult < 0.75 && (t.trafficLoad >= 15 || rawTraffic[idx] > 1)) {
        const wear = ((0.75 - rtBudgetMult) * 14 + Math.min(4, t.trafficLoad * 0.05)) * ROAD_WEAR_PASSES_PER_TICK;
        t.roadCondition = Math.max(15, Math.round(curCond - wear));
      } else if (rtBudgetMult >= 0.85 && curCond < 100) {
        const healed = Math.min(100, Math.round(curCond + 6 * ROAD_WEAR_PASSES_PER_TICK));
        t.roadCondition = healed >= 100 ? undefined : healed;
      }
    }
  }
  };
  trafficAndFieldsPass();

  // The job pass near the end is the only writer of 'job', and a tile whose final look equals its look before this
  // evaluation is never marked dirty. A renderer that redraws such a tile while we are suspended must therefore see
  // 'job' too, or it would keep the wrong look afterwards.
  const jobIconTiles: Tile[] = [];
  forEachLateShortageTile(multiTilePrimaries, jobCheckTiles, (x, y) => {
    const t = tiles[y][x];
    if (t.missingUtility === 'none' && (prevRenderCode[y * MAP_SIZE + x] & RENDER_CODE_SHORTAGE) === RENDER_CODE_JOB) {
      jobIconTiles.push(t);
    }
  });
  const holdJobIcons = (hold: boolean): void => {
    const from = hold ? 'none' : 'job';
    const to = hold ? 'job' : 'none';
    for (const t of jobIconTiles) if (t.missingUtility === from) t.missingUtility = to;
  };
  holdJobIcons(true);
  yield 'cityFields';
  holdJobIcons(false);

  // Stamp 4-tile road proximity field & run 2-iteration BPR/MSA multi-modal OD traffic solver
  const trafficSolverPass = (): void => {
  const canSkipRoadWithin4 =
    postAiIncrementalEnabled &&
    Boolean(opts?.reuseRoadWithin4) &&
    currentRoadWaterVer >= 0 &&
    lastRoadWithin4Ctx?.deref() === ctx &&
    lastRoadWithin4Tick === ctx.totalTicks &&
    lastRoadWithin4StructVer === currentRoadWaterVer;
  if (!canSkipRoadWithin4) {
    stampRoadWithin4(tiles, driveableTiles);
    lastRoadWithin4Ctx = new WeakRef(ctx);
    lastRoadWithin4Tick = ctx.totalTicks;
    lastRoadWithin4StructVer = currentRoadWaterVer;
  }
  runMultiModalTrafficSolver(ctx, solverScanTiles);
  for (let oi = 0; oi < ownedTiles.length; oi++) {
    const nt = ownedTiles[oi];
    const zCat = getStructureZoneCategory(nt.structure);
    if ((nt.noiseLevel ?? 0) > 65 && (zCat === 'residential' || zCat === 'mixed')) {
      const noisePenalty = Math.round(((nt.noiseLevel ?? 0) - 65) * 0.45);
      nt.landValue = clamp((nt.landValue ?? 40) - noisePenalty, 5, 100);
    }
  }
  };
  trafficSolverPass();
  holdJobIcons(true);
  yield 'cityTraffic';
  holdJobIcons(false);

  // Pass 4: Aggregate per-civ reports
  // A closure so it is optimized on its own (V8 bytecode size limit; see the doc comment above)
  const reports = new Map<number, CitySystemsReport>();
  aggregateCivReportsPass({
    ctx,
    tiles,
    opts,
    allowWearAndStock,
    reports,
    transitLines,
    civById,
    districtById,
    ownedTiles,
    bareDepositTiles,
    jobCheckTiles,
    solverScanTiles,
    unownedRailTiles,
    seaportsByCiv,
    borderHsrLinksByCiv,
    campusEvalByCiv,
    themeParkEvalByCiv,
    parkCapCountByCiv,
    rushHour,
    seasonMods,
    nightMods,
    ORDINANCE_DEFS,
    createDefaultOrdinances,
    accumulateFactionTileScan,
    finalizeFactionTileScan,
  });

  // Power, shortages and bus stops are rebuilt from scratch above and never marked where they change (the renderers
  // used to catch them only through the full redraw on every, then 3-tick, season change). Pass 3 compared and marked
  // every tile but the late-shortage ones; those are compared here, after their last writer, once each.
  if (ctx.markTileDirty) {
    forEachLateShortageTile(multiTilePrimaries, jobCheckTiles, (x, y) => {
      const idx = y * MAP_SIZE + x;
      const prev = prevRenderCode[idx];
      if ((prev & RENDER_CODE_LATE) === 0) return;
      prevRenderCode[idx] = prev ^ RENDER_CODE_LATE;
      if (renderUtilityCode(tiles[y][x]) !== (prev ^ RENDER_CODE_LATE)) ctx.markTileDirty!(x, y, false);
    });
  }

  const dirtyVersion = (ctx as { renderDirtyVersion?: number }).renderDirtyVersion ?? 0;
  if (reuseBufs && currentRoadWaterVer >= 0) {
    lastOwnerLandCtx = new WeakRef(ctx);
    lastOwnerLandTick = ctx.totalTicks;
    lastOwnerLandStructVer = currentRoadWaterVer;
  }
  if (opts?.outOwnedTiles) {
    for (let i = 0; i < ownedTiles.length; i++) opts.outOwnedTiles.push(ownedTiles[i]);
  }
  LAST_SYSTEMS_CACHE.set(ctx, {
    dirtyVersion,
    totalTicks: ctx.totalTicks,
    rushId: rushHour.id,
    season: ctx.season,
    reports,
  });
  stampOrdinanceLooks(ctx);
  return reports;
  } finally {
    if (reuseBufs) evalBuffersOwner = null;
  }
}

/**
 * Test hook: the private graph helpers, so `src/__tests__/citySystemsGraphEquivalence.test.ts` can compare them with
 * the original implementations on random inputs. Not part of the game's API.
 */
export const __citySystemsGraphInternals = {
  buildStationNetworkEdges,
  chainStationNetworkEdges,
  isLocalBridgeConnectedWithoutCell,
  isNetworkAnchor,
  nearestStationsByDistance,
};
