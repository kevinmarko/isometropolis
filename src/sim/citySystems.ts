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
  applyCampusLandValue,
  campusTransitRidershipMult,
  evaluateCampusSynergy,
  setCampusTechZones,
  type CampusEvaluation,
  type CampusTechZone,
} from './campusSynergy.ts';
import {
  applyThemeParkLandValue,
  evaluateThemeParkSynergy,
  themeParkTransitRidershipMult,
  type ThemeParkEvaluation,
  type ThemeParkLotInfo,
} from './themeParkSynergy.ts';
import { billReserveFeed, evaluateBusinessEcosystem } from './businessEcosystem.ts';
import { evaluateCivEducation } from './education.ts';
import { stepDeathcareTick } from './deathcare.ts';
import { stepHomelessnessTick } from './homelessness.ts';
import { marketRamp, wageFactor } from './cityMarket.ts';
import { evaluateMayorApproval, getMayorMandateModifiers, mayorTaxMultiplier } from './mayor.ts';
import {
  canAffordPortImports,
  ensureCivSupplyEconomy,
  getEnabledPortImportCommodities,
  refreshExportContracts,
  stepExportContractsTick,
} from './exportContracts.ts';
import { stampOrdinanceLooks } from './ordinanceLooks.ts';
import { type ElRailRampSyncSource, syncElRailRamps } from './elRailRamps.ts';
import { RAIL_DECK, RAIL_GROUND, findRailRoute, railPathLevels, railStopRefusesStep } from './railRouting.ts';
import { stepToCardinalDir8 } from './roadPlanner.ts';
import {
  BRIDGE_KIND_DEFS,
  CAMPUS_STRUCTURES,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  THEME_PARK_STRUCTURES,
  getDepartmentBudgetMult,
  getEffectiveRoadStyle,
  getMultiTileSize,
  getStructureDensityTier,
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
  oilPriceGold,
} from './constants.ts';
import { roadSpec, STREET_CAPACITY, STREET_LOAD_CAP } from './roadSpec.ts';
import { computeActiveDealsEffects } from './deals.ts';
import {
  computeSeaportExportReport,
  isNavigableWater,
  isRoadPassable,
} from './maritime.ts';
import { getDeityModifiers } from './pantheon.ts';
import {
  evaluateCrossCivLabor,
  evaluateNeighborContracts,
  isNonHostileRelation,
  scanBorderConnections,
  type CivLaborInput,
} from './regional.ts';
import { getNightModifiers, getSeasonalModifiers } from './seasons.ts';
import { evaluateUtilityPeakCrises, powerPlantCapacityMw } from './gridCrises.ts';
import {
  isPowerSourceType,
  isUtilitySiteType,
  isWasteSiteType,
  isWaterSourceType,
} from './utilities/common.ts';
import { sewageLandValuePenalty, waterSourceSeedRadius } from './utilities/water.ts';
import { collectUtilitySite, runUtilityHooks } from './utilities/hooks.ts';
import { coalPowerBonusMult } from './utilities/power.ts';
import { isWorkingRefinery } from './mineSites.ts';
import { stepGridStorage } from './cleanTech/storage.ts';
import {
  ECO_ARCOLOGY_AIR_PEAK,
  ECO_ARCOLOGY_AIR_RADIUS,
  ECO_ARCOLOGY_TRANSIT_PEAK,
  ECO_ARCOLOGY_TRANSIT_RADIUS,
  ecoArcologyYield,
  isEcoArcologyOnline,
} from './cleanTech/ecoArcology.ts';
import {
  FALLOUT_RADIUS,
  HELIO_GLARE_LAND_VALUE,
  HELIO_GLARE_RADIUS,
  falloutPollution,
  powerPlantLotUnits,
  powerWirelessRadius,
} from './utilities/power.ts';
import { landfillNuisanceScale, wasteCollectionRadius } from './utilities/waste.ts';
import { runMultiModalTrafficSolver, stampRoadWithin4 } from './trafficSolver.ts';
import { evaluateAerialTransitNetwork, stampAerialTransitGrids } from './aerialTransit.ts';
import { computeAutoHsrLines } from './hsrPlacement.ts';
import { computeAllCivMicroMobilitySavings, paintBikeShareDock } from './microMobility.ts';
import { evaluateSpatialSupplyChain } from './supplyChain.ts';
import { buildFreightComponents } from './freightComponents.ts';
import { autoFleetSize, getDistrictStreetReliefMult } from './transitEconomics.ts';
import { evaluateNeighborhoods, isDistrictRenewalActive } from './neighborhoods.ts';
// [feat-district-identity]
import { districtIdentityLandValue, isIdentitySpec } from './districtIdentity.ts';
import { emergentTraitEffects } from './emergentTraits.ts';
import { getActiveDisasterModifiers } from './telegraphedDisasters.ts';
// [/feat-district-identity]
import { isVacant } from './vacancy.ts';
import { evaluateHazardResilience } from './disasters.ts';
import { isNightlifeVenue, NIGHTLIFE_VENUE_DEFS } from './nightlife.ts';
import { computeFlatTaxGoldPerTick, computeSplitTaxGoldPerTick } from './macroFinance.ts'; // [review-fix] flat path
import { refreshCivNatureReserve } from './natureReserve.ts'; // [feat-living-waterfronts]
import { refreshCivSeaport } from './seaport.ts';
import { refreshCivWaterfront } from './waterfront.ts'; // [feat-living-waterfronts]
import {
  evaluateCivWorkforceAndDemographics,
  getCivActiveWorkforce,
  getCivEmployedWorkforce,
  syncCivCohortsToPopulation,
} from './workforce.ts';
import {
  evaluateCivTourism,
  isFerryLineOperational,
  isFerryTerminalBlockaded,
  prepareEventSurgesForCitySystems,
  stampCurationLandValuePass,
} from './tourism.ts';
import {
  BorderEdgeConnection,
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
  RoadStyle,
  RushHourPhase,
  BridgeKind,
  Season,
  SeaportExportReport,
  StructureType,
  Tile,
  TourismReport,
  TransitLine,
  TransitMode,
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

export function createFactionTileScan(): CivFactionTileScan {
  return {
    activePorts: 0,
    blockadedPorts: 0,
    parksAndBiodomes: 0,
    shrinesAndWonders: 0,
    culturalTemples: 0,
    plaguedTiles: 0,
    roadCount: 0,
    avgRoadCondition: 100,
    potholedRoadCount: 0,
    roadCondSum: 0,
  };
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

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isRoadLike(st: StructureType): boolean {
  return isRoadPassable(st);
}

export function isRailTile(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.buildProgress >= 100 &&
      (t.structure === 'rail_track' ||
        t.structure === 'rail_bridge' ||
        t.structure === 'train_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        t.structure === 'freight_depot' ||
        t.structure === 'cargo_seaport' ||
        t.structure === 'cargo_quay' ||
        t.structure === 'rail_transfer_yard' ||
        t.structure === 'transit_portal' ||
        t.elevatedDeck?.kind === 'el_rail' ||
        t.elevatedDeck?.kind === 'hsr' ||
        t.tunnelTube?.kind === 'rail' ||
        Boolean(t.hasRailCrossing))
  );
}

const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const DIRS_8_X: readonly number[] = [1, -1, 0, 0, 1, 1, -1, -1];
const DIRS_8_Y: readonly number[] = [0, 0, 1, -1, -1, 1, 1, -1];
const DIAG_EDGE_BITS: readonly number[] = [0, 0, 0, 0, 1, 2, 4, 8];
const DIAG_OPP_BITS: readonly number[] = [0, 0, 0, 0, 4, 8, 1, 2];

function hasDiagCorridor(ct: Tile, nt: Tile, d: number): boolean {
  return (
    d < 4 ||
    ((ct.diagEdges ?? 0) & DIAG_EDGE_BITS[d]) !== 0 ||
    ((nt.diagEdges ?? 0) & DIAG_OPP_BITS[d]) !== 0
  );
}

function isSubwayLayerNode(t: Tile): boolean {
  return Boolean(
    t.subwayTunnel ||
      hasSubwayStation(t) ||
      t.structure === 'transit_portal' ||
      t.tunnelTube?.kind === 'rail'
  );
}

/**
 * Diagonal 8-connected corridor test for underground subway routing:
 * uses `subwayDiagEdges` between subway/station/portal tiles without leaking surface road `diagEdges`
 * into underground bores (or vice versa).
 */
export function hasSubwayDiagCorridor(ct: Tile, nt: Tile, d: number): boolean {
  if (d < 4) return true;
  if (isSubwayLayerNode(ct) && isSubwayLayerNode(nt)) {
    return (
      ((ct.subwayDiagEdges ?? 0) & DIAG_EDGE_BITS[d]) !== 0 ||
      ((nt.subwayDiagEdges ?? 0) & DIAG_OPP_BITS[d]) !== 0
    );
  }
  if (
    !ct.subwayTunnel &&
    !nt.subwayTunnel &&
    (ct.structure === 'transit_portal' || isRailTile(ct)) &&
    (nt.structure === 'transit_portal' || isRailTile(nt))
  ) {
    return hasDiagCorridor(ct, nt, d);
  }
  return false;
}

export interface ShortestGridPathOptions {
  mode?: 'surface' | 'subway';
  allowDiag?: (ct: Tile, nt: Tile, d: number) => boolean;
  /** Extra veto on any step (orthogonal or diagonal) between two tiles; only consulted when a tile grid is available. */
  allowStep?: (ct: Tile, nt: Tile, d: number) => boolean;
}

let lastEvaluatedTiles: Tile[][] | null = null;
const lastWearTickByGrid = new WeakMap<Tile[][], number>();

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

const TOTAL_TILES = MAP_SIZE * MAP_SIZE;
/** Per-world smoothed trafficLoad (unrounded), since the evaluation pass clears the tile field before the load pass. */
const SMOOTHED_ROAD_LOAD = new WeakMap<object, { load: Float32Array; buf: Float32Array | null; sum: number }>();

/** Forget the smoothed road load of a world (snapshot restore), so the next load does not blend with the old map. */
export function resetRoadLoadSmoothing(ctx: object): void {
  SMOOTHED_ROAD_LOAD.delete(ctx);
}
/** AD9 tram route masks: per-evaluation scratch (bit 16 = on a tram path), and the tiles left carrying a mask. */
const TRAM_MASK_SCRATCH = new Uint8Array(TOTAL_TILES);
const TRAM_MASK_TILES = new WeakMap<Tile[][], number[]>();

function tramStepBit(p: Coord, q: Coord | undefined): number {
  if (!q || Math.abs(q.x - p.x) + Math.abs(q.y - p.y) !== 1) return 0;
  return q.y < p.y ? 1 : q.x > p.x ? 2 : q.y > p.y ? 4 : 8;
}

/**
 * Cheap numeric hash of what the transit renderers show per line: id, mode, endpoints, colour, fleet, stops, path,
 * crowding and the custom-edited flag (the 3D vehicle layer rebuilds its line splines from exactly these).
 */
function transitLinesSignature(lines: readonly TransitLine[] | undefined): number {
  let h = lines?.length ?? 0;
  if (!lines) return h;
  const mix = (n: number): void => {
    h = (Math.imul(h, 31) + n) | 0;
  };
  for (const l of lines) {
    mix(l.id.length);
    for (let i = 0; i < l.id.length; i++) mix(l.id.charCodeAt(i));
    const c = l.color ?? '';
    for (let i = 0; i < c.length; i++) mix(c.charCodeAt(i));
    const mode: string = l.mode ?? '';
    for (let i = 0; i < mode.length; i++) mix(mode.charCodeAt(i));
    mix((l.from?.x ?? -1) * 997 + (l.from?.y ?? -1));
    mix((l.to?.x ?? -1) * 997 + (l.to?.y ?? -1));
    mix(l.customEdited ? 1 : 0);
    mix(l.fleetSize ?? 1);
    mix(l.capacityLevel ?? 1);
    mix(l.loop ? 1 : 0);
    mix(l.overcrowded ? 1 : 0);
    mix(l.stops?.length ?? 0);
    if (l.stops) for (const s of l.stops) mix(s.x * 997 + s.y);
    const p = l.path;
    mix(p?.length ?? 0);
    if (p) for (const q of p) mix(q.x * 997 + q.y);
  }
  return h;
}

function stampTramRouteMasks(ctx: WorldContext, tiles: Tile[][], lines: readonly TransitLine[]): void {
  let prev = TRAM_MASK_TILES.get(tiles);
  if (!prev) {
    // First evaluation of this map: pick up masks from wherever they came from
    prev = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) if (row[x].tramRouteMask) prev.push(y * MAP_SIZE + x);
    }
  }
  const scratch = TRAM_MASK_SCRATCH;
  const touched: number[] = [];
  for (const line of lines) {
    if (line.mode !== 'tram' || !line.path || line.path.length < 2) continue;
    const path = line.path;
    for (let k = 0; k < path.length; k++) {
      const p = path[k];
      const t = tiles[p.y]?.[p.x];
      if (!t || t.structure !== 'road') continue;
      const idx = p.y * MAP_SIZE + p.x;
      if (scratch[idx] === 0) touched.push(idx);
      scratch[idx] |= 16 | tramStepBit(p, path[k - 1]) | tramStepBit(p, path[k + 1]);
    }
  }
  const next: number[] = [];
  const apply = (idx: number): void => {
    const x = idx % MAP_SIZE;
    const y = (idx - x) / MAP_SIZE;
    const t = tiles[y][x];
    const m = scratch[idx] & 15;
    if ((t.tramRouteMask ?? 0) !== m) {
      t.tramRouteMask = m;
      ctx.markTileDirty?.(x, y, false);
    }
    if (m) next.push(idx);
  };
  for (const idx of prev) if (scratch[idx] === 0) apply(idx);
  for (const idx of touched) apply(idx);
  for (const idx of touched) scratch[idx] = 0;
  TRAM_MASK_TILES.set(tiles, next);
}
const PATH_VISITED_STAMP = new Uint32Array(TOTAL_TILES);
const PATH_PARENT_BUF = new Int32Array(TOTAL_TILES);
const PATH_DIST_BUF = new Int16Array(TOTAL_TILES);
const PATH_QUEUE_BUF = new Int32Array(TOTAL_TILES);
let pathStampCounter = 1;
let pathScratchInUse = false;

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
const LAND_BIT_NAV_WATER = 4;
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
const STOP_BUS = 1 << 0;
const STOP_TOUR_BUS = 1 << 1;
const STOP_TRANSFER = 1 << 2;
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
function endpointKey(a: Coord, b: Coord): string {
  const aFirst = a.x < b.x || (a.x === b.x && a.y <= b.y);
  const lo = aFirst ? a : b;
  const hi = aFirst ? b : a;
  return `${lo.x}.${lo.y}~${hi.x}.${hi.y}`;
}

export interface StationNetworkEdge {
  i: number;
  j: number;
  path: Coord[];
}

/** Subway stations each surface station is tried against when deciding if a portal links it to the subway. */
const PORTAL_PROBE_NEAREST = 4;
/** Hard cap on those grid searches per civ per evaluation. */
const PORTAL_PROBE_BUDGET = 64;

/**
 * Connects stations into a spanning forest of adjacent-station segments (one tree per connected network) instead of
 * one line per station pair. Candidate pairs are each station's nearest neighbours (plus a bounded cross-network
 * fallback), then the shortest routes win (Kruskal), so a route that runs through another station is superseded by
 * the two shorter segments. Result size is at most `stations - 1`, further bounded by `maxEdges`.
 */
function buildStationNetworkEdges(
  stations: readonly Coord[],
  findPath: (a: Coord, b: Coord) => Coord[] | null,
  maxEdges = 40
): StationNetworkEdge[] {
  const n = stations.length;
  if (n < 2) return [];
  const tried = new Set<number>();
  const cand: StationNetworkEdge[] = [];
  const tryPair = (p: number, q: number): StationNetworkEdge | null => {
    const i = Math.min(p, q);
    const j = Math.max(p, q);
    const key = i * n + j;
    if (tried.has(key)) return null;
    tried.add(key);
    const path = findPath(stations[i], stations[j]);
    if (!path || path.length < 1) return null;
    const e = { i, j, path };
    cand.push(e);
    return e;
  };
  const NEAREST_K = 5;
  // Pairwise distances once (n^2 hypots instead of n^2 log n inside the sort comparator). Same Math.hypot values, so
  // ties break exactly as before.
  const dist = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const si = stations[i];
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(stations[j].x - si.x, stations[j].y - si.y);
      dist[i * n + j] = d;
      dist[j * n + i] = d;
    }
  }
  // Each station's NEAREST_K closest others by (distance, index): the first K of the original stable sort over j
  // ascending, kept as a tiny insertion-sorted window.
  const nearIdx = new Int32Array(NEAREST_K);
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    const rowBase = i * n;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const dj = dist[rowBase + j];
      if (cnt === NEAREST_K && dj >= dist[rowBase + nearIdx[NEAREST_K - 1]]) continue;
      // j ascends, so an equal distance already in the window keeps its (earlier) place: insert after equals.
      let pos = cnt < NEAREST_K ? cnt : NEAREST_K - 1;
      while (pos > 0 && dist[rowBase + nearIdx[pos - 1]] > dj) {
        if (pos < NEAREST_K) nearIdx[pos] = nearIdx[pos - 1];
        pos--;
      }
      nearIdx[pos] = j;
      if (cnt < NEAREST_K) cnt++;
    }
    for (let k = 0; k < cnt; k++) tryPair(i, nearIdx[k]);
  }
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const accepted: StationNetworkEdge[] = [];
  let comps = n;
  const accept = (e: StationNetworkEdge): void => {
    const ri = find(e.i);
    const rj = find(e.j);
    if (ri === rj) return;
    parent[ri] = rj;
    comps--;
    accepted.push(e);
  };
  cand.sort((p, q) => p.path.length - q.path.length || p.i - q.i || p.j - q.j);
  for (const e of cand) accept(e);
  // Networks the nearest-neighbour pass missed: try cross-network pairs by distance, with a hard pathfinding budget.
  if (comps > 1 && n <= 80) {
    const cross: Array<{ i: number; j: number; d: number }> = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (tried.has(i * n + j)) continue;
        cross.push({ i, j, d: dist[i * n + j] });
      }
    }
    cross.sort((p, q) => p.d - q.d || p.i - q.i || p.j - q.j);
    let budget = 3 * n;
    for (const c of cross) {
      if (comps <= 1 || budget <= 0) break;
      if (find(c.i) === find(c.j)) continue;
      budget--;
      const e = tryPair(c.i, c.j);
      if (e) accept(e);
    }
  }
  return accepted.length > maxEdges ? accepted.slice(0, maxEdges) : accepted;
}

/**
 * The `k` stations closest to `from` by (Manhattan distance, y, x), in that order: one pass over a small
 * insertion-sorted window instead of sorting (and allocating for) every station. Same result as
 * `stations.map(...).sort((p, q) => p.d - q.d || p.y - q.y || p.x - q.x).slice(0, k)`.
 */
function nearestStationsByDistance(stations: readonly Tile[], from: Coord, k: number): Tile[] {
  const nearest: Tile[] = [];
  const nearestD: number[] = [];
  for (let mi = 0; mi < stations.length; mi++) {
    const m = stations[mi];
    const d = Math.abs(m.x - from.x) + Math.abs(m.y - from.y);
    let pos = nearest.length;
    if (pos === k) {
      const w = nearest[pos - 1];
      const wd = nearestD[pos - 1];
      if (d > wd || (d === wd && (m.y > w.y || (m.y === w.y && m.x >= w.x)))) continue;
      pos--;
    } else {
      nearest.push(m);
      nearestD.push(d);
    }
    while (pos > 0) {
      const o = nearest[pos - 1];
      const od = nearestD[pos - 1];
      if (od < d || (od === d && (o.y < m.y || (o.y === m.y && o.x <= m.x)))) break;
      nearest[pos] = o;
      nearestD[pos] = od;
      pos--;
    }
    nearest[pos] = m;
    nearestD[pos] = d;
  }
  return nearest;
}

interface ChainedStationCorridor {
  from: Coord;
  to: Coord;
  stops: Coord[];
  path: Coord[];
}

/**
 * Decomposes a spanning tree of station-to-station edges into maximal full-corridor multi-stop lines
 * (longest trunk first, then branch lines meeting at interchange hubs) instead of fragmented 2-station shuttles.
 */
function chainStationNetworkEdges(
  stations: readonly Coord[],
  edges: readonly StationNetworkEdge[]
): ChainedStationCorridor[] {
  if (edges.length === 0) return [];
  const n = stations.length;
  // Adjacency in CSR form, neighbours in edge order (same visiting order as the per-node arrays it replaces).
  const adjStart = new Int32Array(n + 1);
  for (let ei = 0; ei < edges.length; ei++) {
    adjStart[edges[ei].i + 1]++;
    adjStart[edges[ei].j + 1]++;
  }
  for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
  const adjEdge = new Int32Array(adjStart[n]);
  const adjTo = new Int32Array(adjStart[n]);
  const adjFill = adjStart.slice(0, n);
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    adjEdge[adjFill[e.i]] = ei;
    adjTo[adjFill[e.i]++] = e.j;
    adjEdge[adjFill[e.j]] = ei;
    adjTo[adjFill[e.j]++] = e.i;
  }
  const usedEdge = new Uint8Array(edges.length);
  const chains: ChainedStationCorridor[] = [];
  const ord = new Int32Array(n);
  for (let i = 0; i < n; i++) ord[i] = stations[i].y * MAP_SIZE + stations[i].x;
  const coordKeyOrd = (idx: number): number => ord[idx];

  // BFS scratch shared by every probe: the walk order is the visited list, and the arrays are reset per call.
  const parent = new Int32Array(n);
  const parentEdge = new Int32Array(n);
  const dist = new Int32Array(n);
  const bq = new Int32Array(n);
  let bfsVisited = 0;
  const bfsFarthest = (start: number): number => {
    parent.fill(-1);
    parentEdge.fill(-1);
    dist.fill(-1);
    bq[0] = start;
    dist[start] = 0;
    let qLen = 1;
    let head = 0;
    let far = start;
    while (head < qLen) {
      const u = bq[head++];
      if (dist[u] > dist[far] || (dist[u] === dist[far] && ord[u] < ord[far])) far = u;
      for (let k = adjStart[u], kEnd = adjStart[u + 1]; k < kEnd; k++) {
        const ei = adjEdge[k];
        const to = adjTo[k];
        if (usedEdge[ei] !== 0 || dist[to] !== -1) continue;
        dist[to] = dist[u] + 1;
        parent[to] = u;
        parentEdge[to] = ei;
        bq[qLen++] = to;
      }
    }
    bfsVisited = qLen;
    return far;
  };

  while (true) {
    // Pick the largest remaining unused connected component so the main trunk is always Line 1.
    const compSeen = new Uint8Array(n);
    let bestSeed = -1;
    let bestSize = 0;
    for (let i = 0; i < n; i++) {
      if (compSeen[i]) continue;
      let hasFree = false;
      for (let k = adjStart[i], kEnd = adjStart[i + 1]; k < kEnd; k++) {
        if (!usedEdge[adjEdge[k]]) {
          hasFree = true;
          break;
        }
      }
      if (!hasFree) continue;
      bfsFarthest(i);
      for (let v = 0; v < bfsVisited; v++) compSeen[bq[v]] = 1;
      if (bfsVisited > bestSize) {
        bestSize = bfsVisited;
        bestSeed = i;
      }
    }
    if (bestSeed === -1 || bestSize < 2) break;

    const pass1Far = bfsFarthest(bestSeed);
    const pass2Far = bfsFarthest(pass1Far);
    const nodeSeq: number[] = [];
    const edgeSeq: number[] = [];
    let cur = pass2Far;
    while (cur !== -1) {
      nodeSeq.push(cur);
      const pe = parentEdge[cur];
      if (pe !== -1) edgeSeq.push(pe);
      cur = parent[cur];
    }
    if (nodeSeq.length < 2) break;
    // Canonical orientation: smaller coordinate order at `from` for stable IDs and route continuity.
    if (coordKeyOrd(nodeSeq[0]) > coordKeyOrd(nodeSeq[nodeSeq.length - 1])) {
      nodeSeq.reverse();
      edgeSeq.reverse();
    }
    const fullPath: Coord[] = [];
    for (let leg = 0; leg < edgeSeq.length; leg++) {
      const ei = edgeSeq[leg];
      usedEdge[ei] = 1;
      const e = edges[ei];
      const u = nodeSeq[leg];
      const forward = e.i === u;
      const len = e.path.length;
      for (let k = 0; k < len; k++) {
        if (leg > 0 && k === 0) continue;
        const pt = e.path[forward ? k : len - 1 - k];
        fullPath.push({ x: pt.x, y: pt.y });
      }
    }
    if (fullPath.length >= 2) {
      chains.push({
        from: { x: stations[nodeSeq[0]].x, y: stations[nodeSeq[0]].y },
        to: { x: stations[nodeSeq[nodeSeq.length - 1]].x, y: stations[nodeSeq[nodeSeq.length - 1]].y },
        stops: nodeSeq.slice(1, -1).map((idx) => ({ x: stations[idx].x, y: stations[idx].y })),
        path: fullPath,
      });
    }
  }
  return chains;
}

export function findShortestGridPath(
  start: Coord,
  goal: Coord,
  passable: (x: number, y: number) => boolean,
  maxSteps = 380,
  tilesOpt?: Tile[][] | null,
  opts?: ShortestGridPathOptions
): Coord[] | null {
  if (!inBounds(start.x, start.y) || !inBounds(goal.x, goal.y)) return null;
  if (!passable(start.x, start.y) || !passable(goal.x, goal.y)) return null;
  if (start.x === goal.x && start.y === goal.y) return [{ x: start.x, y: start.y }];

  const grid = tilesOpt === undefined ? lastEvaluatedTiles : tilesOpt;
  const diagFn = opts?.allowDiag ?? (opts?.mode === 'subway' ? hasSubwayDiagCorridor : hasDiagCorridor);
  const stepFn = opts?.allowStep;
  const startIdx = start.y * MAP_SIZE + start.x;
  const goalIdx = goal.y * MAP_SIZE + goal.x;

  if (pathScratchInUse) {
    const visited = new Uint8Array(TOTAL_TILES);
    const parent = new Int32Array(TOTAL_TILES).fill(-1);
    const dist = new Int16Array(TOTAL_TILES).fill(-1);
    const queue: number[] = [startIdx];
    visited[startIdx] = 1;
    dist[startIdx] = 0;
    let head = 0;
    while (head < queue.length) {
      const curIdx = queue[head++];
      const curDist = dist[curIdx];
      if (curDist >= maxSteps) continue;
      const cx = curIdx % MAP_SIZE;
      const cy = (curIdx / MAP_SIZE) | 0;
      const ct = grid ? grid[cy]?.[cx] : undefined;
      const dirCount = ct ? 8 : 4;
      for (let d = 0; d < dirCount; d++) {
        const nx = cx + DIRS_8_X[d];
        const ny = cy + DIRS_8_Y[d];
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        if (d >= 4) {
          const nt = grid![ny]?.[nx];
          if (!nt || !diagFn(ct!, nt, d)) continue;
        }
        if (stepFn && ct) {
          const nt2 = grid![ny]?.[nx];
          if (!nt2 || !stepFn(ct, nt2, d)) continue;
        }
        const nIdx = ny * MAP_SIZE + nx;
        if (visited[nIdx] || !passable(nx, ny)) continue;
        visited[nIdx] = 1;
        parent[nIdx] = curIdx;
        dist[nIdx] = curDist + 1;
        if (nIdx === goalIdx) {
          const path: Coord[] = [];
          let p = goalIdx;
          while (p !== -1) {
            path.push({ x: p % MAP_SIZE, y: (p / MAP_SIZE) | 0 });
            p = parent[p];
          }
          path.reverse();
          return path;
        }
        queue.push(nIdx);
      }
    }
    return null;
  }

  pathScratchInUse = true;
  try {
    pathStampCounter++;
    if (pathStampCounter >= 0xfffffffe) {
      PATH_VISITED_STAMP.fill(0);
      pathStampCounter = 1;
    }
    const stamp = pathStampCounter;
    PATH_VISITED_STAMP[startIdx] = stamp;
    PATH_PARENT_BUF[startIdx] = -1;
    PATH_DIST_BUF[startIdx] = 0;
    PATH_QUEUE_BUF[0] = startIdx;
    let qLen = 1;
    let head = 0;

    while (head < qLen) {
      const curIdx = PATH_QUEUE_BUF[head++];
      const curDist = PATH_DIST_BUF[curIdx];
      if (curDist >= maxSteps) continue;
      const cx = curIdx % MAP_SIZE;
      const cy = (curIdx / MAP_SIZE) | 0;
      const ct = grid ? grid[cy]?.[cx] : undefined;
      const dirCount = ct ? 8 : 4;

      for (let d = 0; d < dirCount; d++) {
        const nx = cx + DIRS_8_X[d];
        const ny = cy + DIRS_8_Y[d];
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        if (d >= 4) {
          const nt = grid![ny]?.[nx];
          if (!nt || !diagFn(ct!, nt, d)) continue;
        }
        if (stepFn && ct) {
          const nt2 = grid![ny]?.[nx];
          if (!nt2 || !stepFn(ct, nt2, d)) continue;
        }
        const remBound = ct
          ? Math.max(Math.abs(nx - goal.x), Math.abs(ny - goal.y))
          : Math.abs(nx - goal.x) + Math.abs(ny - goal.y);
        if (curDist + 1 + remBound > maxSteps) continue;
        const nIdx = ny * MAP_SIZE + nx;
        if (PATH_VISITED_STAMP[nIdx] === stamp || !passable(nx, ny)) continue;
        PATH_VISITED_STAMP[nIdx] = stamp;
        PATH_PARENT_BUF[nIdx] = curIdx;
        PATH_DIST_BUF[nIdx] = curDist + 1;
        if (nIdx === goalIdx) {
          const path: Coord[] = [];
          let p = goalIdx;
          while (p !== -1) {
            path.push({ x: p % MAP_SIZE, y: (p / MAP_SIZE) | 0 });
            p = PATH_PARENT_BUF[p];
          }
          path.reverse();
          return path;
        }
        PATH_QUEUE_BUF[qLen++] = nIdx;
      }
    }
    return null;
  } finally {
    pathScratchInUse = false;
  }
}

function isPavedSlab(st: StructureType): boolean {
  return st === 'road' || st === 'bridge';
}

export function isPavedSlabTile(t: Tile): boolean {
  return (
    isPavedSlab(t.structure) &&
    !t.elevatedDeck &&
    t.roadStyle !== 'highway_elevated' &&
    !t.diagEdges &&
    !t.curveGeom &&
    !t.manualStopKind &&
    !t.hasSubwayStation &&
    !t.hasRailCrossing &&
    !t.isTunnel &&
    !t.tunnelTube &&
    !t.hasOverpass &&
    !t.hasBusStop &&
    !t.hasTourBusStop
  );
}

/**
 * A tile the street tramway renderer can draw track on: a plain ground road (no elevated deck, tunnel, or
 * pedestrian street / bridge / roundabout, which draw no tram track). Tram stops and tram routes use only these.
 */
export function isTramStopTile(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.structure === 'road' &&
      t.elevation > 0 &&
      t.terrain !== 'water' &&
      t.terrain !== 'deep_water' &&
      t.terrain !== 'lava' &&
      !t.elevatedDeck &&
      !t.tunnelTube &&
      !t.isTunnel &&
      t.roadStyle !== 'highway_elevated'
  );
}

function isSameBuildingFootprint(pt: Tile, anchor: Coord): boolean {
  if (pt.x === anchor.x && pt.y === anchor.y) return true;
  const orig = pt.multiTileOrigin;
  return orig != null && orig.x === anchor.x && orig.y === anchor.y;
}

function isBusRouteTilePassable(
  tiles: Tile[][],
  dTile: Coord,
  goal: Coord,
  px: number,
  py: number
): boolean {
  const pt = tiles[py]?.[px];
  if (!pt || pt.terrain === 'lava') return false;
  const isWater = pt.elevation <= 0 || pt.terrain === 'water' || pt.terrain === 'deep_water';
  if (isWater) {
    return (
      pt.structure === 'bridge' ||
      pt.structure === 'drawbridge' ||
      pt.elevatedDeck?.kind === 'highway'
    );
  }
  if (isSameBuildingFootprint(pt, dTile) || isSameBuildingFootprint(pt, goal)) return true;
  if (isRoadPassable(pt) || pt.structure === 'pedestrian_street') return true;
  if (pt.structure === 'none') {
    return (
      Math.abs(px - dTile.x) + Math.abs(py - dTile.y) <= 1 ||
      Math.abs(px - goal.x) + Math.abs(py - goal.y) <= 1
    );
  }
  return false;
}

const TRAM_COST_PLAIN = 3;
const TRAM_COST_PREFERRED = 2;
const TRAM_HEAP = new Int32Array(TOTAL_TILES * 2);
const TRAM_G = new Int32Array(TOTAL_TILES);
const TRAM_G_STAMP = new Uint32Array(TOTAL_TILES);
const TRAM_PARENT = new Int32Array(TOTAL_TILES);
let tramStampCounter = 1;

/**
 * Weighted (A*) tram route over ground roads; tiles already carrying tram track or on a 'bus_tram' avenue are
 * cheaper, so new lines follow the existing tram avenues. Endpoints are always allowed. Bounded by `maxSteps`.
 */
function findTramPath(tiles: Tile[][], a: Coord, b: Coord, maxSteps: number): Coord[] | null {
  const startIdx = a.y * MAP_SIZE + a.x;
  const goalIdx = b.y * MAP_SIZE + b.x;
  if (startIdx === goalIdx) return null;
  const startTile = tiles[a.y]?.[a.x];
  const goalTile = tiles[b.y]?.[b.x];
  if (
    !startTile ||
    !goalTile ||
    startTile.elevation <= 0 ||
    goalTile.elevation <= 0 ||
    startTile.terrain === 'water' ||
    startTile.terrain === 'deep_water' ||
    startTile.terrain === 'lava' ||
    goalTile.terrain === 'water' ||
    goalTile.terrain === 'deep_water' ||
    goalTile.terrain === 'lava'
  ) {
    return null;
  }
  tramStampCounter++;
  if (tramStampCounter >= 0xfffffffe) {
    TRAM_G_STAMP.fill(0);
    tramStampCounter = 1;
  }
  const stamp = tramStampCounter;
  const limit = maxSteps * TRAM_COST_PLAIN;
  // Binary min-heap of (f, idx) pairs
  let size = 0;
  const push = (f: number, idx: number): void => {
    let i = size++;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (TRAM_HEAP[par * 2] <= f) break;
      TRAM_HEAP[i * 2] = TRAM_HEAP[par * 2];
      TRAM_HEAP[i * 2 + 1] = TRAM_HEAP[par * 2 + 1];
      i = par;
    }
    TRAM_HEAP[i * 2] = f;
    TRAM_HEAP[i * 2 + 1] = idx;
  };
  const h = (x: number, y: number): number => (Math.abs(x - b.x) + Math.abs(y - b.y)) * TRAM_COST_PREFERRED;
  TRAM_G_STAMP[startIdx] = stamp;
  TRAM_G[startIdx] = 0;
  TRAM_PARENT[startIdx] = -1;
  push(h(a.x, a.y), startIdx);
  while (size > 0) {
    const curF = TRAM_HEAP[0];
    const curIdx = TRAM_HEAP[1];
    // pop
    size--;
    if (size > 0) {
      const lf = TRAM_HEAP[size * 2];
      const li = TRAM_HEAP[size * 2 + 1];
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= size) break;
        if (c + 1 < size && TRAM_HEAP[(c + 1) * 2] < TRAM_HEAP[c * 2]) c++;
        if (TRAM_HEAP[c * 2] >= lf) break;
        TRAM_HEAP[i * 2] = TRAM_HEAP[c * 2];
        TRAM_HEAP[i * 2 + 1] = TRAM_HEAP[c * 2 + 1];
        i = c;
      }
      TRAM_HEAP[i * 2] = lf;
      TRAM_HEAP[i * 2 + 1] = li;
    }
    const cx = curIdx % MAP_SIZE;
    const cy = (curIdx / MAP_SIZE) | 0;
    const curG = TRAM_G[curIdx];
    if (curF > curG + h(cx, cy)) continue; // stale heap entry
    if (curIdx === goalIdx) {
      const path: Coord[] = [];
      let p = goalIdx;
      while (p !== -1) {
        path.push({ x: p % MAP_SIZE, y: (p / MAP_SIZE) | 0 });
        p = TRAM_PARENT[p];
      }
      path.reverse();
      return path;
    }
    for (let d = 0; d < 4; d++) {
      const nx = cx + ORTHO_DIRS[d][0];
      const ny = cy + ORTHO_DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      let step: number;
      if (nIdx === goalIdx) {
        step = TRAM_COST_PREFERRED;
      } else {
        const nt = tiles[ny][nx];
        if (!isTramStopTile(nt)) continue;
        step = nt.tramRouteMask || getEffectiveRoadStyle(nt) === 'bus_tram' ? TRAM_COST_PREFERRED : TRAM_COST_PLAIN;
      }
      const ng = curG + step;
      const nf = ng + h(nx, ny);
      if (nf > limit) continue;
      if (TRAM_G_STAMP[nIdx] === stamp && TRAM_G[nIdx] <= ng) continue;
      TRAM_G_STAMP[nIdx] = stamp;
      TRAM_G[nIdx] = ng;
      TRAM_PARENT[nIdx] = curIdx;
      if (size < TOTAL_TILES) push(nf, nIdx);
    }
  }
  return null;
}

/** Max tram stops considered per civ per evaluation (bounds the pathfinding work). */
const MAX_TRAM_STOPS_PER_CIV = 24;
/** Stops farther apart than this (tiles) never share a line chain. */
const TRAM_CHAIN_LINK_DIST = 48;

/**
 * Order tram stops into geographic chains: single-linkage components (within TRAM_CHAIN_LINK_DIST), each started
 * from the endpoint farthest from its centroid and extended by nearest unvisited stop.
 */
function orderTramStopChains(stops: readonly Tile[]): Tile[][] {
  const n = stops.length;
  const comp = new Int32Array(n).fill(-1);
  const chains: Tile[][] = [];
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue;
    const members: number[] = [s];
    comp[s] = s;
    for (let qi = 0; qi < members.length; qi++) {
      const m = stops[members[qi]];
      for (let o = 0; o < n; o++) {
        if (comp[o] !== -1) continue;
        if (Math.hypot(stops[o].x - m.x, stops[o].y - m.y) <= TRAM_CHAIN_LINK_DIST) {
          comp[o] = s;
          members.push(o);
        }
      }
    }
    let cx = 0;
    let cy = 0;
    for (const m of members) {
      cx += stops[m].x;
      cy += stops[m].y;
    }
    cx /= members.length;
    cy /= members.length;
    let startK = 0;
    let startD = -1;
    members.forEach((m, k) => {
      const d = Math.hypot(stops[m].x - cx, stops[m].y - cy);
      if (d > startD + 1e-9) {
        startD = d;
        startK = k;
      }
    });
    const remaining = members.slice();
    const chain: Tile[] = [stops[remaining.splice(startK, 1)[0]]];
    while (remaining.length > 0) {
      const last = chain[chain.length - 1];
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < remaining.length; k++) {
        const o = stops[remaining[k]];
        const d = Math.abs(o.x - last.x) + Math.abs(o.y - last.y);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      chain.push(stops[remaining.splice(best, 1)[0]]);
    }
    chains.push(chain);
  }
  return chains;
}

function isNetworkAnchor(st: StructureType): boolean {
  return (
    isRoadLike(st) ||
    st === 'roundabout' ||
    st === 'toll_booth' ||
    st === 'highway_ramp' ||
    st === 'highway_interchange' ||
    st === 'town_hall' ||
    st === 'dock' ||
    st === 'ferry_terminal' ||
    st === 'airdock' ||
    st === 'airfield' ||
    st === 'air_terminal' ||
    st === 'regional_airport' ||
    st === 'international_airport' ||
    st === 'cruise_terminal' ||
    st === 'cruise_pier' ||
    st === 'pedestrian_street' ||
    st === 'transit_depot' ||
    st === 'tour_bus_depot' ||
    st === 'metro_station' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'rail_transfer_yard' ||
    st === 'gondola_station' ||
    st === 'funicular_station' ||
    st === 'bike_share_dock' ||
    st === 'freight_depot' ||
    st === 'cargo_seaport' ||
    st === 'cargo_quay' ||
    st === 'parking_garage' ||
    st === 'transit_portal' ||
    st === 'spaceport'
  );
}

function isNetworkAnchorTile(t: Tile): boolean {
  return (
    isNetworkAnchor(t.structure) ||
    t.elevatedDeck?.kind === 'highway' ||
    t.tunnelTube?.kind === 'road'
  );
}

function isCityBlockTile(t: Tile): boolean {
  return (
    t.elevation > 0 &&
    t.terrain !== 'lava' &&
    !isNetworkAnchor(t.structure) &&
    t.structure !== 'canal' &&
    t.structure !== 'aqueduct' &&
    t.structure !== 'wall' &&
    t.structure !== 'rail_track' &&
    t.structure !== 'rail_bridge' &&
    (t.zone !== 'none' || (t.structure !== 'none' && t.structure !== 'ruins'))
  );
}

export function wouldCreateRoad2x2(
  tiles: Tile[][],
  x: number,
  y: number,
  extraPaved?: ReadonlySet<string>
): boolean {
  const hasPaved = (px: number, py: number): boolean => {
    if (px === x && py === y) return true;
    if (!inBounds(px, py)) return false;
    if (extraPaved?.has(`${px},${py}`)) return true;
    return isPavedSlabTile(tiles[py][px]);
  };

  for (const [ox, oy] of [
    [-1, -1],
    [0, -1],
    [-1, 0],
    [0, 0],
  ] as const) {
    const x0 = x + ox;
    const y0 = y + oy;
    if (
      hasPaved(x0, y0) &&
      hasPaved(x0 + 1, y0) &&
      hasPaved(x0, y0 + 1) &&
      hasPaved(x0 + 1, y0 + 1)
    ) {
      return true;
    }
  }
  return false;
}

function isBuildableRoadSpot(t: Tile | undefined): boolean {
  return Boolean(
    t && t.structure === 'none' && t.elevation > 0 && t.elevation < 3 && t.terrain !== 'lava'
  );
}

/** How long (in ticks) a player demolition keeps the city AI from re-laying that tile. */
export const PLAYER_CLEAR_STAMP_TICKS = 300;

/** Remember that the player just removed this tile (see WorldContext.playerClearedUntil). */
export function stampPlayerCleared(
  ctx: WorldContext,
  x: number,
  y: number,
  ticks = PLAYER_CLEAR_STAMP_TICKS
): void {
  const map = (ctx.playerClearedUntil ??= new Map<number, number>());
  if (map.size > 256) {
    for (const [k, until] of map) if (until < ctx.totalTicks) map.delete(k);
  }
  map.set(y * MAP_SIZE + x, ctx.totalTicks + ticks);
}

/** True while the player's demolition stamp on this tile is live; the AI road connectors must not re-lay it. */
export function isPlayerCleared(ctx: WorldContext, x: number, y: number): boolean {
  const map = ctx.playerClearedUntil;
  if (!map || map.size === 0) return false;
  const until = map.get(y * MAP_SIZE + x);
  return until !== undefined && until >= ctx.totalTicks;
}

/** Cheapest road-capable shallow-water bridge the civ's era allows for a span of `spanLen` tiles. */
function cheapestAiBridgeKind(era: number, spanLen: number): BridgeKind {
  let best: BridgeKind = 'wooden_trestle';
  let bestCost = Infinity;
  for (const def of Object.values(BRIDGE_KIND_DEFS)) {
    if (!def.allowRoad || def.id === 'drawbridge') continue;
    if (def.minEra > era || def.maxSpan < spanLen) continue;
    const cost = def.woodCost + def.stoneCost + def.goldCost;
    if (cost < bestCost) {
      bestCost = cost;
      best = def.id;
    }
  }
  return best;
}

function traceLPath(
  tiles: Tile[][],
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  horizontalFirst: boolean,
  blocked?: (x: number, y: number) => boolean
): { x: number; y: number }[] | null {
  const coords: { x: number; y: number }[] = [];
  const planned = new Set<string>();
  const stepTo = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const dx = Math.sign(x1 - x0);
    const dy = Math.sign(y1 - y0);
    let cx = x0;
    let cy = y0;
    while (true) {
      if (!inBounds(cx, cy)) return false;
      const t = tiles[cy][cx];
      if (!isNetworkAnchor(t.structure)) {
        if (!isBuildableRoadSpot(t) || wouldCreateRoad2x2(tiles, cx, cy, planned) || blocked?.(cx, cy)) {
          return false;
        }
        const key = `${cx},${cy}`;
        if (!planned.has(key)) {
          planned.add(key);
          coords.push({ x: cx, y: cy });
        }
      }
      if (cx === x1 && cy === y1) break;
      cx += dx;
      cy += dy;
    }
    return true;
  };

  if (horizontalFirst) {
    if (!stepTo(startX, startY, endX, startY)) return null;
    if (!stepTo(endX, startY, endX, endY)) return null;
  } else {
    if (!stepTo(startX, startY, startX, endY)) return null;
    if (!stepTo(startX, endY, endX, endY)) return null;
  }
  return coords;
}

/**
 * Style for a road tile created by automatic linking. It follows a neighbouring street's look, but never copies a
 * motorway style: a link road is an ordinary street, so a highway island must not spread highway tiles.
 */
function linkRoadStyle(source: RoadStyle | undefined): RoadStyle {
  const style = source ?? 'cobble';
  return style === 'highway' || style === 'highway_elevated' ? 'cobble' : style;
}

/** How far (box distance) `connectSiteToRoadNetwork` looks for a road or anchor to link a new plot into. */
export const ROAD_LINK_ANCHOR_RADIUS = 15;
/** With no anchor that close, the link falls back to the capital when it is at most this far (Manhattan distance). */
export const ROAD_LINK_CAPITAL_REACH = 20;
/**
 * How far from the plot a link road can run: the capital fallback's reach plus the curbside tile the road starts from.
 * A caller that keeps tiles out of the link's way (by marking them as obstacles first) must cover at least this far.
 */
export const ROAD_LINK_MAX_REACH = Math.max(ROAD_LINK_ANCHOR_RADIUS, ROAD_LINK_CAPITAL_REACH) + 1;

/**
 * Connects a new city plot cleanly to the nearest street/avenue/anchor of `civ`
 * using short L-shaped branches that avoid creating 2x2 paved road blobs.
 */
export function connectSiteToRoadNetwork(
  ctx: WorldContext,
  civ: Civilization,
  target: Tile
): Coord[] {
  const created: Coord[] = [];
  // Already adjacent to a street, bridge, gate, or Town Hall.
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = target.x + dx;
    const ny = target.y + dy;
    if (!inBounds(nx, ny)) continue;
    if (isNetworkAnchor(ctx.tiles[ny][nx].structure)) {
      return created;
    }
  }

  let anchor: Tile | null = null;
  let bestDist = Infinity;
  const searchRadius = ROAD_LINK_ANCHOR_RADIUS;
  for (let dy = -searchRadius; dy <= searchRadius; dy++) {
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const nx = target.x + dx;
      const ny = target.y + dy;
      if (!inBounds(nx, ny)) continue;
      const cand = ctx.tiles[ny][nx];
      if (!isNetworkAnchor(cand.structure)) continue;
      if (cand.ownerCivId !== civ.id && cand.ownerCivId !== null) continue;
      const dist = Math.abs(dx) + Math.abs(dy);
      const priorityBias = cand.roadConnected || cand.structure === 'town_hall' ? 0 : 1.5;
      if (dist + priorityBias < bestDist) {
        bestDist = dist + priorityBias;
        anchor = cand;
      }
    }
  }

  if (!anchor && civ.capital && inBounds(civ.capital.x, civ.capital.y)) {
    const dCap = Math.abs(civ.capital.x - target.x) + Math.abs(civ.capital.y - target.y);
    if (dCap <= ROAD_LINK_CAPITAL_REACH) {
      anchor = ctx.tiles[civ.capital.y][civ.capital.x];
    }
  }
  if (!anchor) return created;

  // Pick a clean orthogonal curbside tile next to target to connect into.
  let bestPath: { x: number; y: number }[] | null = null;
  const curbOffsets = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  for (const [dx, dy] of curbOffsets) {
    const sx = target.x + dx;
    const sy = target.y + dy;
    if (!inBounds(sx, sy)) continue;
    const startTile = ctx.tiles[sy][sx];
    if (!isBuildableRoadSpot(startTile) && !isNetworkAnchor(startTile.structure)) continue;

    for (const horizontalFirst of [true, false]) {
      const path = traceLPath(ctx.tiles, sx, sy, anchor.x, anchor.y, horizontalFirst, (px, py) =>
        isPlayerCleared(ctx, px, py)
      );
      if (!path) continue;
      if (!bestPath || path.length < bestPath.length) {
        bestPath = path;
      }
    }
  }

  if (!bestPath) return created;
  const anchorStyle = getEffectiveRoadStyle(anchor);
  for (const p of bestPath) {
    const t = ctx.tiles[p.y][p.x];
    if (!isBuildableRoadSpot(t) || isPlayerCleared(ctx, p.x, p.y)) continue;
    if (wouldCreateRoad2x2(ctx.tiles, p.x, p.y)) continue;
    t.ownerCivId = civ.id;
    t.structure = 'road';
    t.roadStyle = linkRoadStyle(anchor.structure === 'road' || anchor.structure === 'bridge' ? anchorStyle : undefined);
    t.structureEra = civ.era;
    t.level = 1;
    t.hp = STRUCTURE_DEFS.road.maxHp;
    t.maxHp = STRUCTURE_DEFS.road.maxHp;
    t.buildProgress = 100;
    ctx.markTileDirty?.(p.x, p.y);
    created.push({ x: p.x, y: p.y });
  }
  return created;
}

/** Scratch for isLocalBridgeConnectedWithoutCell: the 5x5 window around the cell, as anchor flags + BFS state. */
const LOCAL_BRIDGE_ANCHOR = new Uint8Array(25);
const LOCAL_BRIDGE_SEEN = new Uint8Array(25);
const LOCAL_BRIDGE_DIST = new Uint8Array(25);
const LOCAL_BRIDGE_QUEUE = new Uint8Array(25);
const LOCAL_BRIDGE_TARGET = new Uint8Array(25);

function isLocalBridgeConnectedWithoutCell(tiles: Tile[][], x: number, y: number): boolean {
  // Orthogonal anchor neighbours in the original order (+x, -x, +y, -y); local cell index = (dy + 2) * 5 + (dx + 2).
  let first = -1;
  let targetsLeft = 0;
  let neighbourCount = 0;
  LOCAL_BRIDGE_TARGET.fill(0);
  for (let d = 0; d < 4; d++) {
    const nx = x + DIRS_8_X[d];
    const ny = y + DIRS_8_Y[d];
    if (!inBounds(nx, ny)) continue;
    if (!isNetworkAnchor(tiles[ny][nx].structure)) continue;
    const li = (ny - y + 2) * 5 + (nx - x + 2);
    if (neighbourCount === 0) first = li;
    else {
      LOCAL_BRIDGE_TARGET[li] = 1;
      targetsLeft++;
    }
    neighbourCount++;
  }
  if (neighbourCount <= 1) return true;

  // Only cells inside the 5x5 window around (x, y) are ever entered; read each one's anchor flag once.
  for (let wy = 0; wy < 5; wy++) {
    const ty = y + wy - 2;
    for (let wx = 0; wx < 5; wx++) {
      const tx = x + wx - 2;
      LOCAL_BRIDGE_ANCHOR[wy * 5 + wx] =
        inBounds(tx, ty) && !(wx === 2 && wy === 2) && isNetworkAnchor(tiles[ty][tx].structure) ? 1 : 0;
    }
  }
  LOCAL_BRIDGE_SEEN.fill(0);
  LOCAL_BRIDGE_SEEN[12] = 1;
  LOCAL_BRIDGE_SEEN[first] = 1;
  LOCAL_BRIDGE_DIST[first] = 0;
  LOCAL_BRIDGE_QUEUE[0] = first;
  let qHead = 0;
  let qLen = 1;
  while (qHead < qLen && targetsLeft > 0) {
    const cur = LOCAL_BRIDGE_QUEUE[qHead++];
    if (LOCAL_BRIDGE_TARGET[cur]) {
      LOCAL_BRIDGE_TARGET[cur] = 0;
      targetsLeft--;
      if (targetsLeft === 0) return true;
    }
    const dist = LOCAL_BRIDGE_DIST[cur];
    if (dist >= 3) continue;
    const cx = cur % 5;
    const cy = (cur / 5) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DIRS_8_X[d];
      const ny = cy + DIRS_8_Y[d];
      if (nx < 0 || ny < 0 || nx > 4 || ny > 4) continue;
      const ni = ny * 5 + nx;
      if (LOCAL_BRIDGE_SEEN[ni] || !LOCAL_BRIDGE_ANCHOR[ni]) continue;
      LOCAL_BRIDGE_SEEN[ni] = 1;
      LOCAL_BRIDGE_DIST[ni] = dist + 1;
      LOCAL_BRIDGE_QUEUE[qLen++] = ni;
    }
  }
  return targetsLeft === 0;
}

const CLEANUP_PAVED_MASK = new Uint8Array(TOTAL_TILES);

/**
 * Cleans up legacy 2x2 road slabs without breaking road connectivity.
 */
export function cleanupRedundantRoadBlobs(ctx: WorldContext, maxConversions = 120): number {
  let converted = 0;
  const tiles = ctx.tiles;

  const protectedTransit = new Set<number>();
  for (const line of ctx.transitLines ?? []) {
    protectedTransit.add(line.from.y * MAP_SIZE + line.from.x);
    protectedTransit.add(line.to.y * MAP_SIZE + line.to.x);
    if (line.stops) for (const s of line.stops) protectedTransit.add(s.y * MAP_SIZE + s.x);
    if (line.path) for (const p of line.path) protectedTransit.add(p.y * MAP_SIZE + p.x);
  }

  for (let pass = 0; pass < 4 && converted < maxConversions; pass++) {
    let changedInPass = false;
    const candidates: { x: number; y: number; score: number }[] = [];

    // One typed mask of paved-slab tiles per pass: the 2x2 tests below then read 4 bytes instead of re-running the
    // 13-field isPavedSlabTile on each of four tiles for every road tile (and again for every candidate).
    const paved = CLEANUP_PAVED_MASK;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      const rowBase = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) paved[rowBase + x] = isPavedSlabTile(row[x]) ? 1 : 0;
    }
    const inPavedQuad = (x: number, y: number): boolean => {
      // The four 2x2 blocks that contain (x, y), tested in the original order: (-1,-1), (0,-1), (-1,0), (0,0).
      for (let k = 0; k < 4; k++) {
        const x0 = x - 1 + (k & 1);
        const y0 = y - 1 + (k >> 1);
        if (x0 < 0 || y0 < 0 || x0 + 1 >= MAP_SIZE || y0 + 1 >= MAP_SIZE) continue;
        const i0 = y0 * MAP_SIZE + x0;
        if (paved[i0] && paved[i0 + 1] && paved[i0 + MAP_SIZE] && paved[i0 + MAP_SIZE + 1]) return true;
      }
      return false;
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (!paved[y * MAP_SIZE + x]) continue;
        const t = tiles[y][x];
        if (t.structure !== 'road' || t.elevation <= 0) continue;
        if (t.hasBusStop || t.hasSubwayStation || t.manualStopKind || protectedTransit.has(y * MAP_SIZE + x)) continue;
        // Part of any 2x2 all-paved block?
        if (!inPavedQuad(x, y)) continue;

        let pavedNeighbors = 0;
        let buildingNeighbors = 0;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (!inBounds(nx, ny)) continue;
          const ns = tiles[ny][nx].structure;
          if (isPavedSlab(ns)) pavedNeighbors++;
          else if (ns !== 'none') buildingNeighbors++;
        }

        // Prefer stripping interior or corner slab tiles that don't host extra buildings or special road styles
        const stylePenalty = t.roadStyle && t.roadStyle !== 'cobble' && t.roadStyle !== 'dirt' ? 4 : 0;
        const score = pavedNeighbors * 4 - buildingNeighbors * 3 - t.level * 2 - stylePenalty;
        candidates.push({ x, y, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);

    for (const c of candidates) {
      if (converted >= maxConversions) break;
      const t = tiles[c.y][c.x];
      if (!paved[c.y * MAP_SIZE + c.x] || t.structure !== 'road') continue;

      // Re-verify it is still part of a 2x2 block after earlier removals in this pass
      if (!inPavedQuad(c.x, c.y)) continue;
      if (!isLocalBridgeConnectedWithoutCell(tiles, c.x, c.y)) continue;

      paved[c.y * MAP_SIZE + c.x] = 0;
      t.structure = 'none';
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.trafficLoad = 0;
      ctx.markTileDirty?.(c.x, c.y);
      converted++;
      changedInPass = true;
    }

    if (!changedInPass) break;
  }

  return converted;
}

const URBAN_ROAD_REQUIRED_STRUCTS: ReadonlySet<StructureType> = new Set([
  'house',
  'townhouse',
  'villa',
  'apartment',
  'market',
  'tavern',
  'bank',
  'emporium',
  'office_tower',
  'workshop',
  'warehouse',
  'factory',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  'gay_bar',
  'granary',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'academy',
  'library',
  'campus_dorm',
  'science_hall',
  'lecture_hall',
  'student_union',
  'campus_chapel',
  'forge',
  'amphitheater',
  'mage_tower',
  'airdock',
  'transit_depot',
  'metro_station',
  'train_station',
  'fire_station',
  'fire_aviation_base',
  'police_station',
  'police_hq',
  'recycling_center',
  'school',
  'high_school',
  'university',
  'stadium',
  'arena',
  'opera_house',
  'botanical_dome',
  'botanical_conservatory',
  'aquatics_center',
  'cinema',
  'public_bathhouse',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vertical_farm',
  'fishery_cannery',
  'desalination_plant',
  'fusion_reactor',
  'mayors_manor',
  'grand_central',
  'grand_central_hall',
  'gondola_station',
  'funicular_station',
  'bike_share_dock',
  'stock_exchange',
  'spaceport',
  'parking_garage',
  'freight_depot',
  'rail_transfer_yard',
  'courthouse',
  'post_office',
  'museum',
  'art_museum',
  'natural_history_museum',
  'cathedral',
  'observation_tower',
  'service_plaza',
  // Utilities overhaul: plants & disposal sites need road access (wind turbines, wells, towers, outfalls do not).
  'gas_plant',
  'solar_farm',
  'nuclear_plant',
  'heliostat_tower',
  'battery_park',
  'eco_arcology',
  'water_pump',
  'water_treatment',
  'sewage_plant',
  'landfill',
  'incinerator',
  'compost_yard',
  'plasma_gasifier',
  // Diverse commercial & specialty industrial businesses
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'business_park',
  'showroom',
  'data_center',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
  'craft_market',
  'gallery_loft',
  'loft_apartments',
  // Parks, resorts, zoo & theme park attractions
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  // Tourism gateways, hospitality & sightseeing transit
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'tour_bus_depot',
  'grand_hotel',
]);

export function requiresRoadConnection(st: StructureType): boolean {
  return URBAN_ROAD_REQUIRED_STRUCTS.has(st);
}

export function computeTileMissingUtility(
  civ: Civilization | undefined,
  t: Tile
): UtilityShortage {
  if (t.structure === 'none' || t.buildProgress < 100 || !requiresRoadConnection(t.structure)) {
    return 'none';
  }
  if (!t.roadConnected) {
    return 'road';
  }
  const tier = getStructureDensityTier(t.structure);
  const needsWater =
    (civ !== undefined && civ.era >= 2 && civ.population >= 24) ||
    tier >= 2 ||
    t.level >= 2 ||
    t.structure === 'hospital' ||
    t.structure === 'crematorium' ||
    t.structure === 'homeless_shelter';
  if (needsWater && !t.watered) {
    return 'water';
  }
  const needsPower =
    (civ !== undefined && civ.era >= 2 && civ.population >= 40) ||
    tier >= 3 ||
    t.level >= 3 ||
    t.structure === 'airdock' ||
    t.structure === 'crematorium' ||
    (t.structure === 'homeless_shelter' && (civ?.era ?? 1) >= 2);
  if (needsPower && !t.powered) {
    return 'power';
  }
  return 'none';
}

/**
 * Links disconnected road islands across narrow 1-2 tile dry or shallow-water gaps.
 */
export function linkDisconnectedRoadIslands(
  ctx: WorldContext,
  civId?: number,
  maxLinks = 8
): number {
  let linked = 0;
  const tiles = ctx.tiles;
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let y = 0; y < MAP_SIZE && linked < maxLinks; y++) {
    for (let x = 0; x < MAP_SIZE && linked < maxLinks; x++) {
      const t = tiles[y][x];
      if (t.structure !== 'road' || t.roadConnected) continue;
      if (civId !== undefined && t.ownerCivId !== civId) continue;

      let bridged = false;
      for (const [dx, dy] of dirs) {
        for (const dist of [2, 3]) {
          const ax = x + dx * dist;
          const ay = y + dy * dist;
          if (!inBounds(ax, ay)) continue;
          const anchor = tiles[ay][ax];
          if (!anchor.roadConnected || !isNetworkAnchor(anchor.structure)) continue;
          if (
            t.ownerCivId !== null &&
            anchor.ownerCivId !== null &&
            anchor.ownerCivId !== t.ownerCivId
          ) {
            continue;
          }

          const gapTiles: Tile[] = [];
          let validGap = true;
          for (let step = 1; step < dist; step++) {
            const gx = x + dx * step;
            const gy = y + dy * step;
            const gt = tiles[gy][gx];
            const dryOk = isBuildableRoadSpot(gt) && !wouldCreateRoad2x2(tiles, gx, gy);
            const bridgeOk =
              gt.structure === 'none' && gt.elevation === 0 && gt.terrain === 'water';
            if ((!dryOk && !bridgeOk) || isPlayerCleared(ctx, gx, gy)) {
              validGap = false;
              break;
            }
            gapTiles.push(gt);
          }

          if (validGap && gapTiles.length > 0) {
            const ownerId = t.ownerCivId ?? anchor.ownerCivId;
            const bridgeKind = cheapestAiBridgeKind(ctx.getCiv(ownerId)?.era ?? 1, gapTiles.length);
            const bridgeGroupId = gapTiles.some((g) => g.elevation === 0) ? ctx.nextId() : undefined;
            const gapDir = stepToCardinalDir8(dx, dy);
            for (const gt of gapTiles) {
              const st: StructureType = gt.elevation === 0 ? 'bridge' : 'road';
              if (st === 'bridge') {
                gt.bridgeKind = bridgeKind;
                gt.bridgeGroupId = bridgeGroupId;
                gt.roadDir = gapDir;
                gt.roadCondition = 100;
              }
              gt.ownerCivId = ownerId;
              gt.structure = st;
              gt.roadStyle = linkRoadStyle(t.roadStyle ?? anchor.roadStyle);
              gt.structureEra = t.structureEra;
              gt.level = 1;
              gt.maxHp =
                st === 'bridge'
                  ? Math.round(STRUCTURE_DEFS.bridge.maxHp * BRIDGE_KIND_DEFS[bridgeKind].capMult)
                  : STRUCTURE_DEFS[st].maxHp;
              gt.hp = gt.maxHp;
              gt.buildProgress = 100;
              gt.roadConnected = true;
              ctx.markTileDirty?.(gt.x, gt.y);
            }
            t.roadConnected = true;
            linked++;
            bridged = true;
            break;
          }
        }
        if (bridged) break;
      }
    }
  }
  return linked;
}

const NON_JOB_STRUCTS: ReadonlySet<StructureType> = new Set([
  'none',
  'loft_apartments',
  'ruins',
  'road',
  'bridge',
  'drawbridge',
  'canal',
  'wall',
  'gate',
  'quay',
  'pedestrian_street',
  'house',
  'townhouse',
  'villa',
  'apartment',
  'campus_dorm',
  'campus_quad',
  'campus_field',
  'aqueduct',
  'water_tower',
  'water_well',
  'sewage_outfall',
  'seawall',
  'canal_footbridge',
  'nature_boardwalk',
  'shore_boardwalk',
  'war_memorial',
  'mayors_statue',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
  'substation',
  'wind_turbine',
  'solar_farm',
  'offshore_wind',
  'heliostat_tower',
  'battery_park',
  'tidal_surge_barrier',
  'rail_track',
  'rail_bridge',
]);

export { evaluateCampusSynergy } from './campusSynergy.ts';

const LAND_VALUE_BUCKETS = 101;

interface JobFlagQuota {
  /** Share of this civ's unflagged homes to mark jobless (0 = none). */
  share: number;
  hist: Uint32Array | null;
  total: number;
  cutoff: number;
  below: number;
  atCutoff: number;
}

function landValueBucket(lv: number | undefined): number {
  const v = Math.round(lv ?? 40);
  return v < 0 ? 0 : v > 100 ? 100 : v;
}

/** Deterministic 0..1 value from a tile position (never draws from ctx.rng, so seeded runs are unaffected). */
function positionHash01(x: number, y: number): number {
  const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
  return (h % 1000) / 1000;
}

/**
 * The lowest bucket whose cumulative count reaches ceil(share * total): `below` homes sit under it and `atCutoff`
 * sit in it. Bucket -1 means flag nothing.
 */
function cutoffFromHistogram(
  hist: ArrayLike<number>,
  total: number,
  share: number
): { cutoff: number; below: number; atCutoff: number } {
  if (total <= 0 || !(share > 0)) return { cutoff: -1, below: 0, atCutoff: 0 };
  const target = Math.min(total, Math.max(1, Math.ceil(share * total)));
  let cum = 0;
  for (let b = 0; b < hist.length; b++) {
    const n = hist[b];
    if (cum + n >= target) return { cutoff: b, below: cum, atCutoff: n };
    cum += n;
  }
  return { cutoff: hist.length - 1, below: cum, atCutoff: 0 };
}

/**
 * The land value at or below which a home is flagged jobless so that about `shareToFlag` (0..1) of `values` are
 * flagged: the smallest value v with at least ceil(shareToFlag * n) homes at or below it (homes tied at v are all
 * flagged). Returns -1 when nothing should be flagged. Values are bucketed to whole numbers 0..100 (a 101-bucket
 * histogram, never a sort).
 */
export function worstOffLandValueCutoff(values: number[], shareToFlag: number): number {
  const hist = new Uint32Array(LAND_VALUE_BUCKETS);
  for (let i = 0; i < values.length; i++) hist[landValueBucket(values[i])]++;
  return cutoffFromHistogram(hist, values.length, shareToFlag).cutoff;
}

export function jobsProvidedBy(st: StructureType, level: number): number {
  if (NON_JOB_STRUCTS.has(st)) return 0;
  switch (st) {
    case 'town_hall':
      return 4 + level;
    case 'farm':
      return 2;
    case 'lumber_camp':
    case 'mine':
    case 'coal_mine':
    case 'oil_derrick':
    case 'hunting_lodge': // [feat-resource-deposits-fish-game] a small camp, staffed like the Lumber Mill
      return 3 + level;
    case 'workshop':
      return 4 + level;
    case 'warehouse':
      return 5 + level;
    case 'factory':
    case 'refinery': // [feat-resource-deposits-oil] jobs like a factory
      return 9 + level * 2;
    case 'office_tower':
      return 10 + level * 2;
    case 'market':
    case 'tavern':
      return 3 + level;
    case 'bistro':
    case 'grocer':
      return 4 + level;
    case 'taproom':
    case 'cocktail_bar':
      return 6 + level;
    case 'boutique_arcade':
    case 'showroom':
      return 7 + level;
    case 'business_park':
      return 9 + level * 2;
    case 'data_center':
      return 8 + level * 2;
    case 'department_store':
      return 11 + level * 2;
    case 'food_plant':
    case 'brewery':
    case 'furniture_mill':
      return 6 + level;
    case 'textile_plant':
    case 'logistics_hub':
      return 8 + level;
    case 'electronics_plant':
    case 'pharma_lab':
      return 10 + level * 2;
    case 'auto_plant':
      return 12 + level * 2;
    case 'steel_mill':
      return 18 + level * 3;
    case 'semiconductor_fab':
      return 20 + level * 3;
    case 'gas_plant':
      return 8 + level;
    case 'nuclear_plant':
      return 14 + level * 2;
    case 'water_treatment':
    case 'sewage_plant':
    case 'incinerator':
      return 6 + level;
    case 'cargo_quay':
      return 8 + level;
    case 'rail_transfer_yard':
      return 10 + level * 2;
    case 'freight_depot':
    case 'container_yard':
      return 6 + level;
    case 'cruise_pier':
      return 10 + level;
    case 'airfield':
      return 14 + level * 2;
    case 'air_terminal':
      return 10 + level;
    case 'stock_exchange':
      return 12 + level * 2;
    case 'spaceport':
      return 18 + level * 2;
    case 'coastal_aquarium':
      return 8 + level;
    case 'wildlife_enclosure':
    case 'arcade_pier':
    case 'yacht_club':
      return 6 + level;
    case 'reserve_lodge':
      return 5 + level;
    case 'marina_berth':
      return 3 + level;
    case 'campsite':
    case 'naturist_camp':
      return 2;
    case 'beach_resort':
    case 'zoo':
      return 9 + level;
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'ferris_wheel':
    case 'water_park':
      return 8 + level;
    case 'theme_plaza':
      return 3;
    case 'jazz_club':
      return NIGHTLIFE_VENUE_DEFS.jazz_club.jobs + level;
    case 'izakaya_alley':
      return NIGHTLIFE_VENUE_DEFS.izakaya_alley.jobs + level;
    case 'rooftop_bar':
      return NIGHTLIFE_VENUE_DEFS.rooftop_bar.jobs + level;
    case 'karaoke_tower':
      return NIGHTLIFE_VENUE_DEFS.karaoke_tower.jobs + level;
    case 'nightclub':
      return NIGHTLIFE_VENUE_DEFS.nightclub.jobs + level;
    case 'cabaret_theater':
      return NIGHTLIFE_VENUE_DEFS.cabaret_theater.jobs + level;
    case 'night_market':
      return NIGHTLIFE_VENUE_DEFS.night_market.jobs + level;
    case 'neon_casino':
      return NIGHTLIFE_VENUE_DEFS.neon_casino.jobs + level;
    case 'pool_hall':
      return NIGHTLIFE_VENUE_DEFS.pool_hall.jobs + level;
    case 'gay_bar':
      return NIGHTLIFE_VENUE_DEFS.gay_bar.jobs + level;
    case 'card_room':
      return NIGHTLIFE_VENUE_DEFS.card_room.jobs + level;
    case 'bank':
      return 5 + level;
    case 'emporium':
      return 9 + level * 2;
    case 'dock':
    case 'ferry_terminal':
    case 'airdock':
      return 5 + level;
    case 'cargo_seaport':
      return 6 + level;
    case 'regional_airport':
      return 14;
    case 'international_airport':
      return 30;
    case 'cruise_terminal':
      return 16;
    case 'tour_bus_depot':
      return 8;
    case 'grand_hotel':
      return 12 + level * 4;
    case 'solar_colossus':
    case 'poseidon_harbor':
    case 'titan_foundry':
    case 'world_tree_sanctum':
      return 10 + level * 2;
    case 'power_plant':
      return 5 + level;
    case 'park':
      return 1;
    case 'school':
      return 4;
    case 'high_school':
      return 6 + level;
    case 'university':
      return 7 + level;
    case 'stadium':
    case 'arena':
    case 'opera_house':
    case 'botanical_dome':
      return 8;
    case 'museum':
    case 'art_museum':
    case 'natural_history_museum':
    case 'observation_tower':
      return 6;
    case 'courthouse':
    case 'cathedral':
    case 'post_office':
      return 5;
    case 'service_plaza':
      return 4;
    case 'lighthouse':
      return 1;
    case 'transit_depot':
    case 'metro_station':
    case 'fire_station':
    case 'police_station':
    case 'recycling_center':
      return 4;
    case 'fire_aviation_base':
    case 'police_hq':
    case 'emergency_ops_center':
    case 'medical_research_center':
    case 'convention_center':
    case 'embassy':
      return 8;
    case 'neighborhood_clinic':
    case 'broadcast_tower':
      return 3;
    case 'ski_resort':
    case 'thermal_spa':
    case 'hilltop_observatory':
    case 'aquatics_center':
    case 'botanical_conservatory':
    case 'vertical_farm':
    case 'desalination_plant':
      return 6;
    case 'fusion_reactor':
      return 12;
    case 'vineyard':
    case 'orchard':
    case 'fishery_cannery':
    case 'cinema':
    case 'public_bathhouse':
      return 4;
    case 'compost_yard':
      return 3;
    case 'plasma_gasifier':
      return 8;
    case 'train_station':
      return 6;
    case 'grand_central':
      return 8 + level;
    case 'grand_central_hall':
      return 14 + level * 2;
    case 'gondola_station':
    case 'funicular_station':
      return 4 + level;
    case 'bike_share_dock':
      return 2;
    case 'granary':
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
    case 'forge':
    case 'mage_tower':
      return 3 + level;
    case 'craft_market':
      return 5 + level;
    case 'gallery_loft':
      return 4 + level;
    case 'eco_arcology':
      // Base jobs match ECO_ARCOLOGY_JOBS (300); desirability.ts and engine previews scale with lotAreaRatio (1.0).
      return 300;
    default:
      return 2 + level;
  }
}

function goodsOutputOf(st: StructureType, level: number): number {
  switch (st) {
    case 'factory':
      return 24 + level * 4;
    case 'titan_foundry':
      return 96 + level * 14;
    case 'workshop':
      return 11 + level * 2;
    case 'food_plant':
    case 'brewery':
      return 16 + level * 3;
    case 'furniture_mill':
      return 17 + level * 3;
    case 'textile_plant':
      return 19 + level * 3;
    case 'electronics_plant':
    case 'pharma_lab':
      return 26 + level * 4;
    case 'auto_plant':
      return 30 + level * 5;
    case 'steel_mill':
      return 116 + level * 16;
    case 'semiconductor_fab':
      return 132 + level * 20;
    case 'eco_arcology':
      return 28 + level * 4;
    case 'refinery':
      return 14 + level * 2;
    case 'logistics_hub':
      return 12 + level * 2;
    case 'rail_transfer_yard':
      return 12 + level * 2;
    case 'freight_depot':
      return 8 + level * 2;
    case 'warehouse':
      return 8 + level * 2;
    case 'cargo_seaport':
    case 'cargo_quay':
      return 6 + level;
    case 'dock':
      return 5 + level;
    case 'granary':
      return 5 + level;
    case 'train_station':
      return 8;
    case 'forge':
      return 13 + level * 2;
    case 'mine':
    case 'coal_mine':
    case 'oil_derrick':
      return 6 + level;
    case 'lumber_camp':
    case 'hunting_lodge':
      return 5 + level;
    case 'plasma_gasifier':
      return 6;
    case 'recycling_center':
      return 5;
    case 'farm':
    case 'orchard':
    case 'vineyard':
      return 2.5 + level * 0.5;
    case 'fishery_cannery':
      return 4.0 + level * 0.8;
    case 'vertical_farm':
      return 10.0 + level * 2.0;
    default:
      return 0;
  }
}

function goodsDemandOf(st: StructureType, level: number): number {
  switch (st) {
    case 'emporium':
      return 15 + level * 2;
    case 'department_store':
      return 16 + level * 2;
    case 'grand_hotel':
      return 12 + level * 2;
    case 'boutique_arcade':
    case 'showroom':
      return 9 + level * 1.5;
    case 'business_park':
      return 8 + level;
    case 'office_tower':
      return 4 + level;
    case 'data_center':
      return 10 + level * 1.5;
    case 'stock_exchange':
      return 8 + level;
    case 'grocer':
      return 8 + level * 1.5;
    case 'taproom':
      return 7 + level;
    case 'bistro':
    case 'cocktail_bar':
    case 'craft_market':
    case 'arcade_pier':
    case 'yacht_club':
      return 6 + level;
    case 'ferris_wheel':
    case 'water_park':
      return 8 + level;
    case 'beach_resort':
    case 'zoo':
    case 'theme_park_gate':
    case 'theme_plaza':
      return 4 + level;
    case 'bank':
      return 8 + level;
    case 'market':
      return 7 + level * 1.5;
    case 'tavern':
      return 6 + level;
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
      return 5 + level;
    default:
      return 0;
  }
}

/** Road traffic a finished tile loads onto its frontage. A closed (vacant) business sends no customers, staff or freight. */
export function tileTrafficWeight(t: Tile): number {
  return isVacant(t) ? 0 : trafficWeightOf(t.structure, t.level);
}

function trafficWeightOf(st: StructureType, level: number): number {
  switch (st) {
    case 'apartment':
    case 'office_tower':
      return 15 + level * 2;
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

interface CivAccum {
  factionScan: CivFactionTileScan;
  civOwnedTiles: Tile[];
  /** Finished (>= 80%) primary tiles of power / water / sewage / waste buildings (utilities overhaul). */
  utilitySites: Tile[];
  /** MW from non-coal power sources (utilities/power.ts), before the Utilities budget. */
  utilSourceMw: number;
  highValueTileCount: number;
  inclusionaryTileCount: number;
  rentStabilizedTileCount: number;
  inclusionaryResCount: number;
  rentStabilizedResCount: number;
  loftResCount: number;
  jobsAvailable: number;
  resCount: number;
  comCount: number;
  comJobs: number;
  indCount: number;
  indJobs: number;
  officeCount: number;
  civicFoodCount: number;
  civicFoodJobs: number;
  goodsProduced: number;
  domesticGoodsProduced?: number;
  goodsDemanded: number;
  roadTiles: number;
  connectedRoads: number;
  trafficSum: number;
  congestedRoads: number;
  buildingsTotal: number;
  poweredBuildings: number;
  wateredBuildings: number;
  transitCoveredBuildings: number;
  serviceCoveredBuildings: number;
  unroadedBuildings: number;
  unwateredBuildings: number;
  unpoweredBuildings: number;
  joblessBuildings: number;
  powerPlants: number;
  /** Finished Oil Refineries (the oil price premium; [feat-resource-deposits-oil]). */
  refineries: number;
  activePortHubs: number;
  hasModularPortPiece: boolean;
  powerSourceCount: number;
  rawPowerDemandUnits: number;
  hasPoseidonHarbor: boolean;
  lvSum: number;
  pollSum: number;
  wasteSum: number;
  crimeSum: number;
  landTileCount: number;
  schools: number;
  highSchools: number;
  workshops: number;
  academies: number;
  universities: number;
  domes: number;
  mageTowers: number;
  spaceports: number;
  dataCenters: number;
  pharmaLabs: number;
  electronicsPlants: number;
  retailStockSum: number;
  retailCount: number;
  transitLinesCount: number;
  districtTileCount: number;
  freeTransitDistrictPops: number;
  tourGateways: number;
  tourHotels: number;
  tourAttractions: number;
  chainFood: number;
  chainTimber: number;
  chainSteelAuto: number;
  chainCleanTech: number;
}

/**
 * Road wear/repair used to run in each of the two evaluateCitySystems passes of a world tick; it now runs once (in
 * the advanceNeighborhoodTick pass) with its steps scaled by this, keeping the per-tick rate.
 */
const ROAD_WEAR_PASSES_PER_TICK = 2;

class CivAccumState implements CivAccum {
  factionScan: CivFactionTileScan;
  civOwnedTiles: Tile[];
  utilitySites: Tile[];
  utilSourceMw: number;
  highValueTileCount: number;
  inclusionaryTileCount: number;
  rentStabilizedTileCount: number;
  inclusionaryResCount: number;
  rentStabilizedResCount: number;
  loftResCount: number;
  jobsAvailable: number;
  resCount: number;
  comCount: number;
  comJobs: number;
  indCount: number;
  indJobs: number;
  officeCount: number;
  civicFoodCount: number;
  civicFoodJobs: number;
  goodsProduced: number;
  domesticGoodsProduced?: number;
  goodsDemanded: number;
  roadTiles: number;
  connectedRoads: number;
  trafficSum: number;
  congestedRoads: number;
  buildingsTotal: number;
  poweredBuildings: number;
  wateredBuildings: number;
  transitCoveredBuildings: number;
  serviceCoveredBuildings: number;
  unroadedBuildings: number;
  unwateredBuildings: number;
  unpoweredBuildings: number;
  joblessBuildings: number;
  powerPlants: number;
  /** Finished Oil Refineries (the oil price premium; [feat-resource-deposits-oil]). */
  refineries: number;
  activePortHubs: number;
  hasModularPortPiece: boolean;
  powerSourceCount: number;
  rawPowerDemandUnits: number;
  hasPoseidonHarbor: boolean;
  lvSum: number;
  pollSum: number;
  wasteSum: number;
  crimeSum: number;
  landTileCount: number;
  schools: number;
  highSchools: number;
  workshops: number;
  academies: number;
  universities: number;
  domes: number;
  mageTowers: number;
  spaceports: number;
  dataCenters: number;
  pharmaLabs: number;
  electronicsPlants: number;
  retailStockSum: number;
  retailCount: number;
  transitLinesCount: number;
  districtTileCount: number;
  freeTransitDistrictPops: number;
  tourGateways: number;
  tourHotels: number;
  tourAttractions: number;
  chainFood: number;
  chainTimber: number;
  chainSteelAuto: number;
  chainCleanTech: number;

  constructor(transitLineCount: number) {
    this.factionScan = createFactionTileScan();
    this.civOwnedTiles = [];
    this.utilitySites = [];
    this.utilSourceMw = 0;
    this.highValueTileCount = 0;
    this.inclusionaryTileCount = 0;
    this.rentStabilizedTileCount = 0;
    this.inclusionaryResCount = 0;
    this.rentStabilizedResCount = 0;
    this.loftResCount = 0;
    this.jobsAvailable = 0;
    this.resCount = 0;
    this.comCount = 0;
    this.comJobs = 0;
    this.indCount = 0;
    this.indJobs = 0;
    this.officeCount = 0;
    this.civicFoodCount = 0;
    this.civicFoodJobs = 0;
    this.goodsProduced = 0;
    this.goodsDemanded = 0;
    this.roadTiles = 0;
    this.connectedRoads = 0;
    this.trafficSum = 0;
    this.congestedRoads = 0;
    this.buildingsTotal = 0;
    this.poweredBuildings = 0;
    this.wateredBuildings = 0;
    this.transitCoveredBuildings = 0;
    this.serviceCoveredBuildings = 0;
    this.unroadedBuildings = 0;
    this.unwateredBuildings = 0;
    this.unpoweredBuildings = 0;
    this.joblessBuildings = 0;
    this.powerPlants = 0;
    this.refineries = 0;
    this.activePortHubs = 0;
    this.hasModularPortPiece = false;
    this.powerSourceCount = 0;
    this.utilSourceMw = 0;
    this.utilitySites.length = 0;
    this.rawPowerDemandUnits = 0;
    this.hasPoseidonHarbor = false;
    this.lvSum = 0;
    this.pollSum = 0;
    this.wasteSum = 0;
    this.crimeSum = 0;
    this.landTileCount = 0;
    this.schools = 0;
    this.highSchools = 0;
    this.workshops = 0;
    this.academies = 0;
    this.universities = 0;
    this.domes = 0;
    this.mageTowers = 0;
    this.spaceports = 0;
    this.dataCenters = 0;
    this.pharmaLabs = 0;
    this.electronicsPlants = 0;
    this.retailStockSum = 0;
    this.retailCount = 0;
    this.transitLinesCount = transitLineCount;
    this.districtTileCount = 0;
    this.freeTransitDistrictPops = 0;
    this.tourGateways = 0;
    this.tourHotels = 0;
    this.tourAttractions = 0;
    this.chainFood = 0;
    this.chainTimber = 0;
    this.chainSteelAuto = 0;
    this.chainCleanTech = 0;
  }
}

function createCivAccum(transitLineCount: number): CivAccum {
  return new CivAccumState(transitLineCount);
}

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

function addServedStationCoord(set: Set<number>, tiles: Tile[][], c: Coord): void {
  set.add(c.y * MAP_SIZE + c.x);
  const orig = tiles[c.y]?.[c.x]?.multiTileOrigin;
  if (orig) set.add(orig.y * MAP_SIZE + orig.x);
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
      stampField(x, y, rStyle === 'highway' ? 1 : 2, pollGrid, sDef.pollDelta * bikePollScale * cleanAirMult);
    }
    if (sDef.lvBonus !== 0) {
      stampField(x, y, rStyle === 'cobble' || rStyle === 'highway' ? 1 : 2, lvBonusGrid, sDef.lvBonus);
    }
    if (t.hasBikeLane && rStyle !== 'bike_green') {
      stampField(x, y, 2, pollGrid, -2);
      stampField(x, y, 2, lvBonusGrid, 6);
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
    case 'landfill': {
      const nuis = landfillNuisanceScale(t);
      const areaScale = Math.sqrt(Math.max(1, sz.w * sz.h) / 9);
      stampField(cx, cy, scaleStampRadius(4, rMult), pollGrid, 16 * nuis * areaScale * cleanAirMult);
      stampField(cx, cy, scaleStampRadius(5, rMult), lvBonusGrid, -20 * nuis * areaScale);
      break;
    }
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
      const rad = getStructureServiceRadius(st.structure, civ, st.level, sz.w, sz.h) ?? 12;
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
      const rad = getStructureServiceRadius(st.structure, civ, st.level, sz.w, sz.h) ?? 12;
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
      const recycles = st.structure === 'recycling_center';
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
  lastEvaluatedTiles = tiles;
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
  let ownerRowsFilled = 0;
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
        // The build-progress test comes last: buildProgress holds fractions (builder units add 20 * dt), so V8 keeps
        // it as a boxed double and reading it is one more memory access per tile; almost no tile here is rail.
        if (
          (st === 'rail_track' ||
            st === 'rail_bridge' ||
            st === 'train_station' ||
            st === 'grand_central' ||
            st === 'grand_central_hall' ||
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
      const cleanAirMult =
        (owner?.ordinances?.clean_air ? 0.58 : 1.0) *
        (owner?.ordinances?.green_roof_mandate ? 0.9 : 1.0) *
        (district?.policies.ecoDistrict ? 0.55 : 1.0);

      if (
        st === 'town_hall' ||
        st === 'dock' ||
        st === 'ferry_terminal' ||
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
        } else if (st === 'train_station' || st === 'grand_central' || st === 'grand_central_hall') {
          const arr = trainStationsByCiv.get(oid) ?? [];
          arr.push(t);
          trainStationsByCiv.set(oid, arr);
        } else if (st === 'dock' || st === 'ferry_terminal') {
          const ferryOk =
            st === 'ferry_terminal'
              ? !isFerryTerminalBlockaded(tiles, t)
              : !t.blockaded;
          if (st === 'ferry_terminal') {
            const sg = stationStampGeom(t);
            if (ferryOk) {
              stampField(sg.cx, sg.cy, scaleStampRadius(5, sg.svcRadMult), transitGrid, 82 * sg.svcPeakMult, oid);
            }
            stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.svcRadMult), lvBonusGrid, 14 * sg.svcPeakMult);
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
        if (st === 'bike_share_dock' || st === 'crematorium' || st === 'homeless_shelter') {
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
          st === 'gondola_station' ||
          st === 'funicular_station' ||
          st === 'ferry_terminal' ||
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
      if (e.civId === null) continue;
      const ev = campusEvalByCiv.get(e.civId);
      const tier = ev?.tileTier.get(e.t);
      if (!tier) continue;
      const fx = CAMPUS_TIER_EFFECTS[tier];
      e.radius = Math.max(1, Math.round(e.radius * fx.eduReachMult));
      e.capacityMult = fx.eduCapacityMult;
    }
  }
  // Service capacity: station loads, tile strengths and health coverage (serviceCapacity.ts). Then the school-family
  // education fields deferred from Pass 1, each scaled by its station's capacity ratio (1 while it keeps up).
  computeServiceCapacity(
    ctx,
    buildServiceStations(civById, fireStationsByCiv, policeStationsByCiv, hospitalsByCiv, eduStations),
    housingByCiv,
    ownerGrid
  );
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
    if (pt.powered === false) continue;
    stampField(sg.cx, sg.cy, scaleStampRadius(5, sg.svcRadMult), transitGrid, 42 * sg.svcPeakMult, pt.ownerCivId);
    stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.svcRadMult), lvBonusGrid, 10 * sg.svcPeakMult);
    stampField(sg.cx, sg.cy, scaleStampRadius(3, sg.rMult), pollGrid, -6);
  }
  evaluateAerialTransitNetwork(ctx);
  stampAerialTransitGrids(ctx, transitGrid, lvBonusGrid, MAP_SIZE);
  };
  utilityConductionAndServicesPass();
  yield 'cityUtilities';

  // Rebuild Transit Lines (Metro/Subway tunnels + Surface/El Rail + Freight Rail + Trams + Bus Loops + Ferries)
  const transitLines: TransitLine[] = [];
  // A closure so it is optimized on its own (V8 bytecode size limit; see the doc comment above)
  const rebuildTransitLinesPass = (): void => {
  const prevLinesById = new Map<string, TransitLine>();
  const preservedCustomLines: TransitLine[] = [];
  for (const existing of ctx.transitLines) {
    prevLinesById.set(existing.id, existing);
    if (existing.customEdited && civById.has(existing.civId)) {
      preservedCustomLines.push({
        ...existing,
        from: { ...existing.from },
        to: { ...existing.to },
        path: existing.path ? existing.path.map((p) => ({ ...p })) : undefined,
        stops: existing.stops ? existing.stops.map((s) => ({ ...s })) : undefined,
        isTransferHub: false,
      });
    }
  }
  // Track stations already served by player-created custom lines so auto-corridors don't duplicate custom networks.
  const customStationsForMode = (civId: number, modes: readonly TransitMode[]): Set<string> => {
    const out = new Set<string>();
    for (const c of preservedCustomLines) {
      if (c.civId !== civId || !modes.includes(c.mode)) continue;
      out.add(`${c.from.x},${c.from.y}`);
      out.add(`${c.to.x},${c.to.y}`);
      if (c.stops) for (const sp of c.stops) out.add(`${sp.x},${sp.y}`);
    }
    return out;
  };
  const AUTO_METRO_PALETTE = ['#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#0891b2'];
  const AUTO_METRO_NAMES = ['Red', 'Blue', 'Green', 'Gold', 'Purple', 'Cyan'];
  const AUTO_RAIL_PALETTE = ['#f59e0b', '#2563eb', '#16a34a', '#a83a2f', '#7c5cc4', '#0891b2'];
  const AUTO_EL_PALETTE = ['#a78bfa', '#0891b2', '#ea580c', '#16a34a', '#e11d48'];

  // Metro: decompose the connected station graph into full multi-stop corridor lines (trunk + branches) instead of
  // isolated 2-station shuttles. Stations with no tunnel connection get no line at all (no ghost service).
  // NYC-style through-running: when a civ has a `transit_portal`, underground subway tunnels connect seamlessly onto
  // surface rail & elevated viaducts, so one continuous Metro line can serve both underground Subway Stations and
  // connected surface Train Stations / Viaduct Stations!
  const portalServedRailPairs = new Set<string>();
  const portalPairKey = (civId: number, a: Coord, b: Coord): string => {
    const ka = `${a.x},${a.y}`;
    const kb = `${b.x},${b.y}`;
    return ka < kb ? `${civId}:${ka}|${kb}` : `${civId}:${kb}|${ka}`;
  };
  for (const [civId, baseMetros] of metroStationsByCiv) {
    const hasPortal = portalsByCiv.has(civId);
    // Memoised per civ and evaluation: the portal inclusion probe below and the station-network builder ask for the
    // same station pairs, and each miss costs two bounded grid searches.
    const metroPathCache = new Map<number, Coord[] | null>();
    const findMetroPath = (a: Coord, b: Coord): Coord[] | null => {
      const ck = (a.y * MAP_SIZE + a.x) * TOTAL_TILES + (b.y * MAP_SIZE + b.x);
      const hit = metroPathCache.get(ck);
      if (hit !== undefined) return hit;
      const res = findMetroPathUncached(a, b);
      metroPathCache.set(ck, res);
      return res;
    };
    const findMetroPathUncached = (a: Coord, b: Coord): Coord[] | null => {
      const tunnelPath = findShortestGridPath(
        a,
        b,
        (px, py) => {
          const pt = tiles[py]?.[px];
          return Boolean(
            pt &&
              (pt.subwayTunnel ||
                hasSubwayStation(pt) ||
                pt.structure === 'transit_portal' ||
                pt.structure === 'grand_central' ||
                pt.structure === 'grand_central_hall' ||
                pt.tunnelTube?.kind === 'rail')
          );
        },
        360,
        tiles,
        { mode: 'subway' }
      );
      if (tunnelPath) return tunnelPath;
      if (!hasPortal) return null;
      const portalBridgePath = findShortestGridPath(
        a,
        b,
        (px, py) => {
          const pt = tiles[py]?.[px];
          return Boolean(
            pt &&
              (pt.subwayTunnel ||
                hasSubwayStation(pt) ||
                pt.structure === 'transit_portal' ||
                pt.structure === 'grand_central' ||
                pt.structure === 'grand_central_hall' ||
                pt.structure === 'train_station' ||
                isViaductStation(pt) ||
                isRailTile(pt))
          );
        },
        380,
        tiles,
        {
          mode: 'subway',
          // Surface rail joins a portal only through its +V mouth (never a flank); the -V bore side is subway, not rail.
          allowStep: (ct, nt) => {
            const isSurfaceRail = (t: Tile): boolean =>
              (isRailTile(t) || t.structure === 'train_station' || isViaductStation(t)) &&
              !t.subwayTunnel &&
              !hasSubwayStation(t) &&
              t.structure !== 'transit_portal';
            if (nt.structure === 'transit_portal' && isSurfaceRail(ct)) return !railStopRefusesStep(tiles, ct, nt);
            if (ct.structure === 'transit_portal' && isSurfaceRail(nt)) return !railStopRefusesStep(tiles, ct, nt);
            return true;
          },
        }
      );
      if (portalBridgePath && portalBridgePath.some((p) => tiles[p.y]?.[p.x]?.structure === 'transit_portal')) {
        return portalBridgePath;
      }
      return null;
    };

    // When this civ has a Rail <-> Subway Portal, include surface Train Stations & Viaduct Stations that connect to
    // the subway network through a portal so trains run continuously underground -> portal -> surface/viaduct!
    const metros: Tile[] = [...baseMetros];
    const baseMetroKeys = new Set<string>(baseMetros.map((m) => `${m.x},${m.y}`));
    if (hasPortal && baseMetros.length > 0) {
      const civTrains = trainStationsByCiv.get(civId) ?? [];
      // Bounded probe: each surface station is tested against only its nearest subway stations (a connected tunnel
      // network is reached from any of them), and a per-civ budget caps the worst case in huge networks.
      let probeBudget = PORTAL_PROBE_BUDGET;
      for (const ts of civTrains) {
        const k = `${ts.x},${ts.y}`;
        if (baseMetroKeys.has(k)) continue;
        if (probeBudget <= 0) break;
        // Include surface/elevated station only if it actually connects to an underground subway station via a portal
        let reachesSubwayViaPortal = false;
        const nearest = nearestStationsByDistance(baseMetros, ts, PORTAL_PROBE_NEAREST);
        for (const m of nearest) {
          if (probeBudget-- <= 0) break;
          if (findMetroPath(m, ts)) {
            reachesSubwayViaPortal = true;
            break;
          }
        }
        if (reachesSubwayViaPortal) {
          metros.push(ts);
        }
      }
    }

    const customMetroStops = customStationsForMode(civId, ['metro']);
    const rawEdges = buildStationNetworkEdges(metros, findMetroPath).filter((e) => {
      if (customMetroStops.size === 0) return true;
      const ka = `${metros[e.i].x},${metros[e.i].y}`;
      const kb = `${metros[e.j].x},${metros[e.j].y}`;
      return !(customMetroStops.has(ka) && customMetroStops.has(kb));
    });
    const metroChains = chainStationNetworkEdges(metros, rawEdges);
    for (let ci = 0; ci < metroChains.length; ci++) {
      const ch = metroChains[ci];
      const palIdx = ci % AUTO_METRO_PALETTE.length;
      const allChainStops: Coord[] = [ch.from, ...ch.stops, ch.to];
      if (hasPortal && ch.path.some((p) => tiles[p.y]?.[p.x]?.structure === 'transit_portal')) {
        for (let si = 0; si < allChainStops.length; si++) {
          for (let sj = si + 1; sj < allChainStops.length; sj++) {
            portalServedRailPairs.add(portalPairKey(civId, allChainStops[si], allChainStops[sj]));
          }
        }
      }
      transitLines.push({
        id: `metro-${civId}-${endpointKey(ch.from, ch.to)}`,
        civId,
        name: `M${ci + 1} ${AUTO_METRO_NAMES[palIdx]} Line`,
        color: AUTO_METRO_PALETTE[palIdx],
        from: ch.from,
        to: ch.to,
        stops: ch.stops.length > 0 ? ch.stops : undefined,
        mode: 'metro',
        riders: Math.round(28 + ch.path.length * 1.8 + ch.stops.length * 6),
        path: ch.path,
      });
    }
  }
  for (const [civId, stations] of trainStationsByCiv) {
    const findRailPath = (a: Coord, b: Coord): Coord[] | null =>
      findRailRoute(tiles, a, b, { maxSteps: 380, passable: (px, py) => isRailTile(tiles[py]?.[px]) })?.path ?? null;
    const customRailStops = customStationsForMode(civId, ['rail', 'el_rail']);
    const rawEdges = buildStationNetworkEdges(stations, findRailPath).filter((e) => {
      if (portalServedRailPairs.has(portalPairKey(civId, stations[e.i], stations[e.j]))) return false;
      if (customRailStops.size === 0) return true;
      const ka = `${stations[e.i].x},${stations[e.i].y}`;
      const kb = `${stations[e.j].x},${stations[e.j].y}`;
      return !(customRailStops.has(ka) && customRailStops.has(kb));
    });
    const railChains = chainStationNetworkEdges(stations, rawEdges);
    let railIdx = 0;
    let elIdx = 0;
    for (const ch of railChains) {
      const railPath = ch.path;
      // Tiles ridden on the viaduct or its ramps (track running under a viaduct does not count).
      const levels = railPathLevels(tiles, railPath, RAIL_GROUND);
      let elDeckCount = 0;
      for (let i = 0; i < railPath.length; i++) {
        const deck = tiles[railPath[i].y]?.[railPath[i].x]?.elevatedDeck;
        if (deck?.kind === 'el_rail' && (deck.isRamp || levels[i] === RAIL_DECK)) elDeckCount++;
      }
      const lineMode: TransitMode = elDeckCount > railPath.length * 0.45 ? 'el_rail' : 'rail';
      const num = lineMode === 'el_rail' ? ++elIdx : ++railIdx;
      const color =
        lineMode === 'el_rail'
          ? AUTO_EL_PALETTE[(num - 1) % AUTO_EL_PALETTE.length]
          : AUTO_RAIL_PALETTE[(num - 1) % AUTO_RAIL_PALETTE.length];
      transitLines.push({
        id: `${lineMode}-${civId}-${endpointKey(ch.from, ch.to)}`,
        civId,
        name: lineMode === 'el_rail' ? `E${num} Elevated Line` : `R${num} Rail Line`,
        color,
        from: ch.from,
        to: ch.to,
        stops: ch.stops.length > 0 ? ch.stops : undefined,
        mode: lineMode,
        riders: Math.round(26 + railPath.length * 1.7 + ch.stops.length * 6),
        path: railPath,
      });
    }
  }
  // Freight Rail corridors linking 2x1 Freight Depots to Cargo Seaports / Train Stations
  for (const [civId, fDepots] of freightDepotsByCiv) {
    const fTargets = [...(seaportsByCiv.get(civId) ?? []), ...(trainStationsByCiv.get(civId) ?? [])];
    if (fTargets.length === 0) continue;
    fDepots.forEach((dep) => {
      const sorted = [...fTargets].sort(
        (a, b) => Math.hypot(a.x - dep.x, a.y - dep.y) - Math.hypot(b.x - dep.x, b.y - dep.y)
      );
      for (const dst of sorted.slice(0, 2)) {
        const fPath = findRailRoute(tiles, dep, dst, {
          maxSteps: 340,
          passable: (px, py) =>
            (px === dep.x && py === dep.y) ||
            (px === dst.x && py === dst.y) ||
            isRailTile(tiles[py]?.[px]),
        })?.path;
        if (fPath && fPath.length >= 2) {
          transitLines.push({
            id: `freight-${civId}-${endpointKey(dep, dst)}`,
            civId,
            from: { x: dep.x, y: dep.y },
            to: { x: dst.x, y: dst.y },
            mode: 'freight_rail',
            serviceKind: 'freight',
            riders: Math.round(24 + fPath.length * 1.35),
            path: fPath,
          });
          break;
        }
      }
    });
  }
  // Streetcar / Tram Corridors linking manual Tram Stops & Transit Depots
  for (const [civId, tramStops] of manualTramStopsByCiv) {
    const depots = transitDepotsByCiv.get(civId) ?? [];
    const stopsCapped = tramStops.length > MAX_TRAM_STOPS_PER_CIV ? tramStops.slice(0, MAX_TRAM_STOPS_PER_CIV) : tramStops;
    const chains: Tile[][] =
      stopsCapped.length >= 2
        ? orderTramStopChains(stopsCapped)
        : depots.length > 0 && stopsCapped.length >= 1
          ? [[depots[0], stopsCapped[0]]]
          : [];
    for (const anchors of chains) {
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i];
      const b = anchors[i + 1];
      const tramPath = findTramPath(tiles, a, b, 240);
      if (tramPath && tramPath.length >= 2) {
        const stopsOnRoute = stopsCapped
          .filter((s) => tramPath.some((p) => Math.hypot(p.x - s.x, p.y - s.y) <= 1.5))
          .map((s) => ({ x: s.x, y: s.y }));
        transitLines.push({
          id: `tram-${civId}-${endpointKey(a, b)}`,
          civId,
          from: { x: a.x, y: a.y },
          to: { x: b.x, y: b.y },
          mode: 'tram',
          riders: Math.round(22 + tramPath.length * 1.55 + stopsOnRoute.length * 5),
          path: tramPath,
          stops: stopsOnRoute,
        });
      }
    }
    }
  }
  // Routed Bus & Streetcar Corridors with Curbside Bus Shelters
  for (const [civId, depots] of transitDepotsByCiv) {
    const cap = civById.get(civId)?.capital;
    const hubs: Coord[] = [];
    if (cap) hubs.push(cap);
    for (const st of trainStationsByCiv.get(civId) ?? []) hubs.push({ x: st.x, y: st.y });
    for (const mt of metroStationsByCiv.get(civId) ?? []) hubs.push({ x: mt.x, y: mt.y });
    for (const dk of ferryTerminalsByCiv.get(civId) ?? []) hubs.push({ x: dk.x, y: dk.y });
    for (const th of busTourismHubsByCiv.get(civId) ?? []) hubs.push({ x: th.x, y: th.y });
    // Also scan major commercial/apartment anchors if few stations exist
    const depotEffSum = depots.reduce((acc, dTile) => {
      const dSz = getMultiTileSize(dTile);
      return acc + lotCapacityMult('transit_depot', dSz.w, dSz.h) * (1 + 0.35 * ((dTile.level || 1) - 1));
    }, 0);
    const maxCivAutoBusLines = Math.min(10, Math.max(2, Math.round(2 * depotEffSum)));
    const targetHubScan = Math.max(5, maxCivAutoBusLines + 3);
    if (hubs.length < Math.max(3, maxCivAutoBusLines)) {
      for (let sy = 0; sy < MAP_SIZE && hubs.length < targetHubScan; sy += 2) {
        for (let sx = 0; sx < MAP_SIZE && hubs.length < targetHubScan; sx += 2) {
          const cand = tiles[sy][sx];
          if (
            cand.ownerCivId === civId &&
            cand.buildProgress >= 100 &&
            (cand.structure === 'emporium' ||
              cand.structure === 'department_store' ||
              cand.structure === 'office_tower' ||
              cand.structure === 'business_park' ||
              cand.structure === 'showroom' ||
              cand.structure === 'boutique_arcade' ||
              cand.structure === 'apartment' ||
              cand.structure === 'market' ||
              cand.structure === 'zoo' ||
              cand.structure === 'theme_park_gate' ||
              cand.structure === 'beach_resort' ||
              cand.structure === 'arena')
          ) {
            hubs.push({ x: sx, y: sy });
          }
        }
      }
    }

    let civAutoBusRouted = 0;
    depots.forEach((dTile) => {
      if (civAutoBusRouted >= maxCivAutoBusLines) return;
      const dSz = getMultiTileSize(dTile);
      const dEff = lotCapacityMult('transit_depot', dSz.w, dSz.h) * (1 + 0.35 * ((dTile.level || 1) - 1));
      const maxForDepot = Math.min(10, Math.max(2, Math.round(2 * dEff)));
      const sortedHubs = hubs
        .filter((h) => Math.hypot(h.x - dTile.x, h.y - dTile.y) >= 3)
        .sort((a, b) => Math.hypot(a.x - dTile.x, a.y - dTile.y) - Math.hypot(b.x - dTile.x, b.y - dTile.y))
        .slice(0, Math.max(6, maxForDepot + 4));

      if (sortedHubs.length === 0 && cap) {
        sortedHubs.push(cap);
      }

      let routedForDepot = 0;
      sortedHubs.forEach((goal) => {
        if (routedForDepot >= maxForDepot || civAutoBusRouted >= maxCivAutoBusLines) return;
        const busPath = findShortestGridPath(
          { x: dTile.x, y: dTile.y },
          goal,
          (px, py) => isBusRouteTilePassable(tiles, dTile, goal, px, py),
          260,
          tiles
        );
        if (busPath && busPath.length >= 3) {
          const stops: Coord[] = [];
          for (let s = 3; s < busPath.length - 1; s += 7) {
            const sp = busPath[s];
            const rt = tiles[sp.y]?.[sp.x];
            if (rt && rt.structure === 'road' && getEffectiveRoadStyle(rt) !== 'highway') {
              stopFlags[sp.y * MAP_SIZE + sp.x] |= STOP_BUS;
              stops.push({ x: sp.x, y: sp.y });
              stampField(sp.x, sp.y, 3, transitGrid, 46, civId);
            }
          }
          for (const pt of busPath) {
            const ptTile = tiles[pt.y]?.[pt.x];
            if (ptTile?.manualStopKind === 'bus' && !stops.some((s) => s.x === pt.x && s.y === pt.y)) {
              stopFlags[pt.y * MAP_SIZE + pt.x] |= STOP_BUS;
              stops.push({ x: pt.x, y: pt.y });
            }
          }
          transitLines.push({
            id: `bus-${civId}-${endpointKey(dTile, goal)}`,
            civId,
            from: { x: dTile.x, y: dTile.y },
            to: { x: goal.x, y: goal.y },
            mode: 'bus',
            riders: Math.round(18 + busPath.length * 1.45 + stops.length * 4),
            path: busPath,
            stops,
          });
          routedForDepot++;
          civAutoBusRouted++;
        }
      });
    });
  }
  // Auto-generated Sightseeing Tour Bus Circle Loops (`mode: 'tour_bus'`, `loop: true`)
  const AUTO_TOUR_BUS_PALETTE = ['#c42636', '#d97706', '#be185d', '#b45309'] as const;
  const findAdjacentStopRoad = (t: Tile): Tile | null => {
    if (isRoadPassable(t) || t.structure === 'pedestrian_street') return t;
    const sz = getMultiTileSize(t);
    let fallback: Tile | null = null;
    for (let dy = -1; dy <= sz.h; dy++) {
      for (let dx = -1; dx <= sz.w; dx++) {
        if (dx >= 0 && dx < sz.w && dy >= 0 && dy < sz.h) continue;
        const isCorner = (dx === -1 || dx === sz.w) && (dy === -1 || dy === sz.h);
        if (isCorner) continue;
        const nx = t.x + dx;
        const ny = t.y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        const nt = tiles[ny][nx];
        if (nt.structure === 'road' && getEffectiveRoadStyle(nt) !== 'highway') return nt;
        if (!fallback && (isRoadPassable(nt) || nt.structure === 'pedestrian_street')) fallback = nt;
      }
    }
    return fallback;
  };
  const stampTourStopNear = (coord: Coord, civId: number): void => {
    const t = tiles[coord.y]?.[coord.x];
    if (!t) return;
    const roadTile = findAdjacentStopRoad(t);
    if (roadTile) {
      stopFlags[roadTile.y * MAP_SIZE + roadTile.x] |= STOP_TOUR_BUS;
      stampField(roadTile.x, roadTile.y, 3, transitGrid, 52, civId);
    }
  };
  for (const [civId, depots] of tourBusDepotsByCiv) {
    const maxTourLines = Math.min(6, depots.length * 2);
    const rawWaypoints = [...(tourWaypointsByCiv.get(civId) ?? [])];
    for (const ms of manualTourBusStopsByCiv.get(civId) ?? []) {
      rawWaypoints.push({ tile: ms, bucket: 'manual' });
    }
    if (rawWaypoints.length === 0) continue;

    const bucketsOrder: ReadonlyArray<'manual' | 'gateway' | 'lodging' | 'sightseeing' | 'nightlife' | 'retail'> = [
      'manual',
      'gateway',
      'lodging',
      'sightseeing',
      'nightlife',
      'retail',
    ];
    let civTourLinesBuilt = 0;
    const globallyUsedKeys = new Set<number>();

    for (let dIdx = 0; dIdx < depots.length && civTourLinesBuilt < maxTourLines; dIdx++) {
      const depot = depots[dIdx];
      const maxLoopsThisDepot = Math.min(2, maxTourLines - civTourLinesBuilt);
      for (let loopIdx = 0; loopIdx < maxLoopsThisDepot && civTourLinesBuilt < maxTourLines; loopIdx++) {
        // Bucket nearby waypoints within 60 tiles of this depot, preferring stops not yet covered on an earlier loop
        const byBucket = new Map<string, Tile[]>();
        for (const b of bucketsOrder) byBucket.set(b, []);
        for (let wi = 0; wi < rawWaypoints.length; wi++) {
          const wp = rawWaypoints[wi];
          const wt = wp.tile;
          const key = wt.y * MAP_SIZE + wt.x;
          if (loopIdx > 0 && globallyUsedKeys.has(key)) continue;
          const dist = Math.hypot(wt.x - depot.x, wt.y - depot.y);
          if (dist < 2 || dist > 60) continue;
          byBucket.get(wp.bucket)!.push(wt);
        }
        // Sort key per stop computed once (flagship gateways/attractions first, then closer stops). The comparator is
        // the same `(hypot + prio) - (hypot + prio)` difference as before, so the order is identical.
        const tourSortKey = (t: Tile): number =>
          Math.hypot(t.x - depot.x, t.y - depot.y) +
          (t.structure === 'international_airport' || t.structure === 'cruise_terminal' || t.structure === 'neon_casino'
            ? -10
            : 0);
        const bucketHead = new Map<string, number>();
        for (const [bk, list] of byBucket) {
          bucketHead.set(bk, 0);
          if (list.length < 2) continue;
          const keys = new Map<Tile, number>();
          for (let i = 0; i < list.length; i++) keys.set(list[i], tourSortKey(list[i]));
          list.sort((a, b) => keys.get(a)! - keys.get(b)!);
        }

        // Round-robin pick up to 7 diverse stops across buckets (so with depot the loop serves up to 8 stops)
        const picked: Tile[] = [];
        const pickedAnchors: Coord[] = [];
        const tryAdd = (cand: Tile): boolean => {
          const stopTile = findAdjacentStopRoad(cand) ?? cand;
          if (stopTile.x === depot.x && stopTile.y === depot.y) return false;
          for (let i = 0; i < pickedAnchors.length; i++) {
            if (Math.hypot(stopTile.x - pickedAnchors[i].x, stopTile.y - pickedAnchors[i].y) < 3) return false;
          }
          picked.push(cand);
          pickedAnchors.push({ x: stopTile.x, y: stopTile.y });
          return true;
        };
        const maxStopsPerLoop = 7;
        for (let round = 0; round < maxStopsPerLoop && picked.length < maxStopsPerLoop; round++) {
          let addedInRound = false;
          for (const b of bucketsOrder) {
            if (picked.length >= maxStopsPerLoop) break;
            const list = byBucket.get(b)!;
            let bh = bucketHead.get(b)!;
            while (bh < list.length) {
              const cand = list[bh++];
              bucketHead.set(b, bh);
              if (tryAdd(cand)) {
                addedInRound = true;
                break;
              }
            }
          }
          if (!addedInRound) break;
        }
        if (picked.length === 0) break;
        if (loopIdx > 0 && picked.length < 2) break;

        // Order selected stops in nearest-neighbor sightseeing tour order starting from the depot
        const remaining = picked.map((tile, idx) => ({ tile, anchor: pickedAnchors[idx] }));
        const ordered: typeof remaining = [];
        let curPt: Coord = { x: depot.x, y: depot.y };
        while (remaining.length > 0) {
          let bestI = 0;
          let bestD = Infinity;
          for (let i = 0; i < remaining.length; i++) {
            const d = Math.hypot(remaining[i].anchor.x - curPt.x, remaining[i].anchor.y - curPt.y);
            if (d < bestD) {
              bestD = d;
              bestI = i;
            }
          }
          const nextItem = remaining.splice(bestI, 1)[0];
          ordered.push(nextItem);
          curPt = nextItem.anchor;
        }

        // Pathfind leg-by-leg over passable roads and close the loop back to the depot
        const fullPath: Coord[] = [];
        const visitedStops: Coord[] = [];
        const visitedSourceTiles: Tile[] = [];
        let legStart: Coord = { x: depot.x, y: depot.y };
        for (let i = 0; i < ordered.length; i++) {
          const item = ordered[i];
          const seg = findShortestGridPath(
            legStart,
            item.anchor,
            (px, py) => isBusRouteTilePassable(tiles, legStart, item.anchor, px, py),
            240,
            tiles
          );
          if (seg && seg.length >= 2) {
            for (let k = fullPath.length > 0 ? 1 : 0; k < seg.length; k++) fullPath.push(seg[k]);
            visitedStops.push(item.anchor);
            visitedSourceTiles.push(item.tile);
            legStart = item.anchor;
          }
        }
        if (visitedStops.length === 0) continue;

        // Closing leg back to the tour bus depot
        const depotCoord: Coord = { x: depot.x, y: depot.y };
        const closeSeg = findShortestGridPath(
          legStart,
          depotCoord,
          (px, py) => isBusRouteTilePassable(tiles, legStart, depotCoord, px, py),
          240,
          tiles
        );
        if (!closeSeg || closeSeg.length < 2) continue;
        for (let k = 1; k < closeSeg.length; k++) fullPath.push(closeSeg[k]);

        // Stamp curbside tour bus stops on adjacent roads for depot and every visited sightseeing stop
        stampTourStopNear(depotCoord, civId);
        for (let i = 0; i < visitedStops.length; i++) {
          stampTourStopNear(visitedStops[i], civId);
          globallyUsedKeys.add(visitedSourceTiles[i].y * MAP_SIZE + visitedSourceTiles[i].x);
        }

        civTourLinesBuilt++;
        const lastStop = visitedStops[visitedStops.length - 1];
        const midStops = visitedStops.slice(0, -1);
        transitLines.push({
          id: `tour-bus-${civId}-${depot.x}_${depot.y}-${loopIdx}`,
          civId,
          name: `TB${civTourLinesBuilt} Sightseeing Loop`,
          color: AUTO_TOUR_BUS_PALETTE[(civTourLinesBuilt - 1) % AUTO_TOUR_BUS_PALETTE.length],
          from: depotCoord,
          to: lastStop,
          stops: midStops,
          mode: 'tour_bus',
          serviceKind: 'passenger',
          fareTier: 'premium',
          loop: true,
          riders: Math.round(22 + fullPath.length * 1.4 + visitedStops.length * 7),
          path: fullPath,
        });
      }
    }
  }
  // Coastal & Cross-Civ Commuter Ferry Routes between Harbor Docks and Ferry Terminals across navigable water
  const ferryCivIds = Array.from(ferryTerminalsByCiv.keys()).sort((a, b) => a - b);
  let waterCompMap: Int32Array | null = null;
  let nextWaterCid = 1;
  const ensureWaterCompAt = (seedIdx: number): number => {
    if (!waterCompMap) {
      waterCompMap = reuseBufs ? (EVAL_WATER_COMP_BUF.fill(0), EVAL_WATER_COMP_BUF) : new Int32Array(TOTAL_TILES);
    }
    const existing = waterCompMap[seedIdx];
    if (existing !== 0) return existing;
    if ((landBits[seedIdx] & LAND_BIT_NAV_WATER) === 0) return 0;
    const cid = nextWaterCid++;
    waterCompMap[seedIdx] = cid;
    const q = reuseBufs ? EVAL_WATER_Q_BUF : new Int32Array(TOTAL_TILES);
    q[0] = seedIdx;
    let qLen = 1;
    let head = 0;
    while (head < qLen) {
      const cur = q[head++];
      const cx = cur % MAP_SIZE;
      const cy = (cur / MAP_SIZE) | 0;
      if (cx + 1 < MAP_SIZE) {
        const nIdx = cur + 1;
        if (waterCompMap[nIdx] === 0 && (landBits[nIdx] & LAND_BIT_NAV_WATER) !== 0) {
          waterCompMap[nIdx] = cid;
          q[qLen++] = nIdx;
        }
      }
      if (cx > 0) {
        const nIdx = cur - 1;
        if (waterCompMap[nIdx] === 0 && (landBits[nIdx] & LAND_BIT_NAV_WATER) !== 0) {
          waterCompMap[nIdx] = cid;
          q[qLen++] = nIdx;
        }
      }
      if (cy + 1 < MAP_SIZE) {
        const nIdx = cur + MAP_SIZE;
        if (waterCompMap[nIdx] === 0 && (landBits[nIdx] & LAND_BIT_NAV_WATER) !== 0) {
          waterCompMap[nIdx] = cid;
          q[qLen++] = nIdx;
        }
      }
      if (cy > 0) {
        const nIdx = cur - MAP_SIZE;
        if (waterCompMap[nIdx] === 0 && (landBits[nIdx] & LAND_BIT_NAV_WATER) !== 0) {
          waterCompMap[nIdx] = cid;
          q[qLen++] = nIdx;
        }
      }
    }
    return cid;
  };
  const sharesWaterComponent = (a: Coord, b: Coord): boolean => {
    const compsA: number[] = [];
    const aSelf = ensureWaterCompAt(a.y * MAP_SIZE + a.x);
    if (aSelf > 0) compsA.push(aSelf);
    for (let d = 0; d < 4; d++) {
      const nx = a.x + ORTHO_DIRS[d][0];
      const ny = a.y + ORTHO_DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const c = ensureWaterCompAt(ny * MAP_SIZE + nx);
      if (c > 0 && !compsA.includes(c)) compsA.push(c);
    }
    if (compsA.length === 0) return false;
    const bSelf = ensureWaterCompAt(b.y * MAP_SIZE + b.x);
    if (bSelf > 0 && compsA.includes(bSelf)) return true;
    for (let d = 0; d < 4; d++) {
      const nx = b.x + ORTHO_DIRS[d][0];
      const ny = b.y + ORTHO_DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const c = ensureWaterCompAt(ny * MAP_SIZE + nx);
      if (c > 0 && compsA.includes(c)) return true;
    }
    return false;
  };
  for (const civId of ferryCivIds) {
    const docks = ferryTerminalsByCiv.get(civId) ?? [];
    // One route per adjacent dock pair (a spanning tree per connected water network), not one per dock pair.
    const findFerryPath = (a: Coord, b: Coord): Coord[] | null => {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < 4 || d > 105) return null;
      if (!sharesWaterComponent(a, b)) return null;
      const waterPath = findShortestGridPath(
        a,
        b,
        (px, py) =>
          (px === a.x && py === a.y) ||
          (px === b.x && py === b.y) ||
          (isNavigableWater(tiles[py]?.[px]) && !tiles[py]?.[px]?.blockaded),
        Math.min(180, Math.ceil(d * 2.1) + 16),
        null
      );
      return waterPath && waterPath.length >= 4 ? waterPath : null;
    };
    for (const e of buildStationNetworkEdges(docks, findFerryPath)) {
      const a = docks[e.i];
      const b = docks[e.j];
      transitLines.push({
        id: `ferry-${civId}-${endpointKey(a, b)}`,
        civId,
        from: { x: a.x, y: a.y },
        to: { x: b.x, y: b.y },
        mode: 'ferry',
        riders: Math.round(16 + e.path.length * 1.2),
        path: e.path,
      });
      const sgA = stationStampGeom(a);
      const sgB = stationStampGeom(b);
      stampField(sgA.cx, sgA.cy, scaleStampRadius(5, sgA.svcRadMult), transitGrid, 68 * sgA.svcPeakMult, civId);
      stampField(sgB.cx, sgB.cy, scaleStampRadius(5, sgB.svcRadMult), transitGrid, 68 * sgB.svcPeakMult, civId);
    }
  }
  // Cross-civilization ferries across non-hostile borders (blocked during 'war')
  for (let ci = 0; ci < ferryCivIds.length; ci++) {
    for (let cj = ci + 1; cj < ferryCivIds.length; cj++) {
      const civAId = ferryCivIds[ci];
      const civBId = ferryCivIds[cj];
      const civA = civById.get(civAId);
      const civB = civById.get(civBId);
      if (!civA || !civB) continue;
      if (
        !isNonHostileRelation(civA.relations[civBId]) ||
        !isNonHostileRelation(civB.relations[civAId])
      ) {
        continue;
      }
      const docksA = ferryTerminalsByCiv.get(civAId) ?? [];
      const docksB = ferryTerminalsByCiv.get(civBId) ?? [];
      let crossIdx = 0;
      for (let i = 0; i < docksA.length && crossIdx < 2; i++) {
        for (let j = 0; j < docksB.length && crossIdx < 2; j++) {
          const a = docksA[i];
          const b = docksB[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 4 || d > 105) continue;
          if (!sharesWaterComponent(a, b)) continue;
          const waterPath = findShortestGridPath(
            a,
            b,
            (px, py) =>
              (px === a.x && py === a.y) ||
              (px === b.x && py === b.y) ||
              (isNavigableWater(tiles[py]?.[px]) && !tiles[py]?.[px]?.blockaded),
            Math.min(180, Math.ceil(d * 2.1) + 16),
            null
          );
          if (waterPath && waterPath.length >= 4) {
            transitLines.push({
              id: `ferry-x-${civAId}-${civBId}-${endpointKey(a, b)}`,
              civId: civAId,
              from: { x: a.x, y: a.y },
              to: { x: b.x, y: b.y },
              mode: 'ferry',
              riders: Math.round(20 + waterPath.length * 1.25),
              path: waterPath,
            });
            const sgA = stationStampGeom(a);
            const sgB = stationStampGeom(b);
            stampField(sgA.cx, sgA.cy, scaleStampRadius(5, sgA.svcRadMult), transitGrid, 72 * sgA.svcPeakMult, civAId);
            stampField(sgB.cx, sgB.cy, scaleStampRadius(5, sgB.svcRadMult), transitGrid, 72 * sgB.svcPeakMult, civBId);
            crossIdx++;
          }
        }
      }
    }
  }

  // An edited line is authoritative: it replaces the auto line with the same id (or the same endpoints, for lines
  // saved under an older id scheme), so edited stops/path survive every rebuild.
  const lineSpanKey = (l: TransitLine): string => `${l.mode}|${l.civId}|${endpointKey(l.from, l.to)}`;
  if (preservedCustomLines.length > 0) {
    const overrideIds = new Set<string>();
    const overrideKeys = new Set<string>();
    for (const c of preservedCustomLines) {
      overrideIds.add(c.id);
      if (!c.id.startsWith('custom-')) overrideKeys.add(lineSpanKey(c));
    }
    for (let i = transitLines.length - 1; i >= 0; i--) {
      const l = transitLines[i];
      if (overrideIds.has(l.id) || overrideKeys.has(lineSpanKey(l))) transitLines.splice(i, 1);
    }
    for (const customLine of preservedCustomLines) {
      transitLines.push(customLine);
      if (customLine.mode === 'tour_bus') {
        stampTourStopNear(customLine.from, customLine.civId);
        stampTourStopNear(customLine.to, customLine.civId);
        if (customLine.stops) {
          for (const sp of customLine.stops) stampTourStopNear(sp, customLine.civId);
        }
      }
    }
  }
  const prevLinesBySpan = new Map<string, TransitLine>();
  const lineStopKeys = (l: TransitLine): Set<string> => {
    const s = new Set<string>([`${l.from.x},${l.from.y}`, `${l.to.x},${l.to.y}`]);
    if (l.stops) for (const sp of l.stops) s.add(`${sp.x},${sp.y}`);
    return s;
  };
  for (const [, prev] of prevLinesById) {
    const k = lineSpanKey(prev);
    if (!prevLinesBySpan.has(k)) prevLinesBySpan.set(k, prev);
  }
  const claimedPrevIds = new Set<string>();
  const findOverlappingPrevAutoLine = (line: TransitLine): TransitLine | undefined => {
    const curKeys = lineStopKeys(line);
    let best: TransitLine | undefined;
    let bestOverlap = 1; // require >= 2 shared stations so an extended corridor cleanly inherits its line identity
    for (const [, prev] of prevLinesById) {
      if (prev.customEdited || claimedPrevIds.has(prev.id)) continue;
      if (prev.mode !== line.mode || prev.civId !== line.civId) continue;
      let shared = 0;
      for (const k of lineStopKeys(prev)) if (curKeys.has(k)) shared++;
      if (shared > bestOverlap) {
        bestOverlap = shared;
        best = prev;
      }
    }
    return best;
  };
  for (const line of transitLines) {
    const directPrev = prevLinesById.get(line.id) ?? prevLinesBySpan.get(lineSpanKey(line));
    const overlapPrev = !directPrev && !line.customEdited ? findOverlappingPrevAutoLine(line) : undefined;
    const prev = directPrev ?? overlapPrev;
    if (prev && !line.customEdited) {
      claimedPrevIds.add(prev.id);
      // Preserve stable line ID when a corridor grows by extending new stations at its end
      if (overlapPrev && !prevLinesById.has(line.id)) line.id = prev.id;
      if (prev.name) line.name = prev.name;
      if (prev.color) line.color = prev.color;
      if (prev.fleetUserSet && prev.fleetSize) {
        line.fleetSize = prev.fleetSize;
        line.fleetUserSet = true;
      }
      if (prev.capacityLevel) line.capacityLevel = prev.capacityLevel;
      if (prev.fareTier) line.fareTier = prev.fareTier;
      if (prev.schedule) line.schedule = prev.schedule;
      if (prev.overcrowded !== undefined) line.overcrowded = prev.overcrowded;
      if (prev.headwayMin !== undefined) line.headwayMin = prev.headwayMin;
      if (prev.stationTransferBonus !== undefined) line.stationTransferBonus = prev.stationTransferBonus;
      // Phase 2: the solver's trip ridership carries over, so economics and the fleet auto-sizer (which sizes from the
      // demand before overflow, tripDemand) work from real trips until the next solver run refreshes them
      if (prev.tripRiders !== undefined) line.tripRiders = prev.tripRiders;
      if (prev.tripDemand !== undefined) line.tripDemand = prev.tripDemand;
      if (prev.stopBoardings) line.stopBoardings = prev.stopBoardings;
    }
    if (line.customEdited) {
      // Base riders come from the line's own geometry every rebuild, so a hub multiplier never compounds or lingers.
      // Same per-mode base the auto lines use (metro/rail/ferry), plus the edited stops.
      const len = line.path?.length ?? 8;
      const stopsBonus = (line.stops?.length ?? 0) * 6;
      const modeBase = line.id.startsWith('custom-')
        ? len * 1.8 // player-drawn lines keep the formula createTransitLine used
        : line.mode === 'metro'
          ? 28 + len * 1.8
          : line.mode === 'rail' || line.mode === 'el_rail'
            ? 26 + len * 1.7
            : line.mode === 'ferry'
              ? 16 + len * 1.2
              : len * 1.8;
      line.riders = Math.max(12, Math.round(modeBase + stopsBonus));
      line.eventSurgeRiders = undefined; // the surge pass re-adds it on top of the fresh base
    }
  }

  // Sync automatic Shinkansen/TGV bullet-rail corridors onto transitLines before coverage & transfer hub passes
  const hsrSync = computeAutoHsrLines(ctx, preservedCustomLines, ownedTiles);
  borderHsrLinksByCiv = hsrSync.borderHsrLinksByCiv;
  for (const hl of hsrSync.lines) {
    const prevHsr = prevLinesById.get(hl.id);
    if (prevHsr) {
      if (prevHsr.name) hl.name = prevHsr.name;
      if (prevHsr.color) hl.color = prevHsr.color;
      if (prevHsr.fleetUserSet && prevHsr.fleetSize) {
        hl.fleetSize = prevHsr.fleetSize;
        hl.fleetUserSet = true;
      }
      if (prevHsr.fareTier) hl.fareTier = prevHsr.fareTier;
      if (prevHsr.tripRiders !== undefined) hl.tripRiders = prevHsr.tripRiders;
      if (prevHsr.tripDemand !== undefined) hl.tripDemand = prevHsr.tripDemand;
      if (prevHsr.stopBoardings) hl.stopBoardings = prevHsr.stopBoardings;
    }
    transitLines.push(hl);
  }

  // Transit coverage (station/depot stamps) only for stations that sit on an operating line of their own mode.
  {
    const servedMetro = new Set<number>();
    const servedRail = new Set<number>();
    const servedBus = new Set<number>();
    for (const line of transitLines) {
      if (line.mode === 'freight_rail' || line.serviceKind === 'freight') continue;
      if (line.mode === 'ferry') continue;
      const target =
        line.mode === 'metro'
          ? servedMetro
          : line.mode === 'rail' || line.mode === 'el_rail' || line.mode === 'hsr'
            ? servedRail
            : servedBus;
      addServedStationCoord(target, tiles, line.from);
      addServedStationCoord(target, tiles, line.to);
      if (line.stops) for (const sp of line.stops) addServedStationCoord(target, tiles, sp);
    }
    for (const [civId, metros] of metroStationsByCiv) {
      for (const st of metros) {
        if (!servedMetro.has(st.y * MAP_SIZE + st.x)) continue;
        const sg = stationStampGeom(st);
        stampField(sg.cx, sg.cy, scaleStampRadius(6, sg.svcRadMult), transitGrid, 98 * sg.svcPeakMult, civId);
        stampField(sg.cx, sg.cy, scaleStampRadius(5, sg.svcRadMult), lvBonusGrid, 16 * sg.svcPeakMult);
      }
    }
    for (const [civId, depots] of transitDepotsByCiv) {
      for (const st of depots) {
        if (!servedBus.has(st.y * MAP_SIZE + st.x)) continue;
        const sg = stationStampGeom(st);
        stampField(sg.cx, sg.cy, scaleStampRadius(4, sg.svcRadMult), transitGrid, 76 * sg.svcPeakMult, civId);
      }
    }
    for (const [civId, depots] of tourBusDepotsByCiv) {
      for (const st of depots) {
        if (!servedBus.has(st.y * MAP_SIZE + st.x)) continue;
        const sg = stationStampGeom(st);
        stampField(sg.cx, sg.cy, scaleStampRadius(5, sg.svcRadMult), transitGrid, 74 * sg.svcPeakMult, civId);
      }
    }
    for (const [civId, stations] of trainStationsByCiv) {
      for (const st of stations) {
        if (!servedRail.has(st.y * MAP_SIZE + st.x)) continue;
        const gc = st.structure === 'grand_central' || st.structure === 'grand_central_hall';
        const sg = stationStampGeom(st);
        stampField(
          sg.cx,
          sg.cy,
          scaleStampRadius(gc ? 8 : 6, sg.svcRadMult),
          transitGrid,
          (gc ? 96 : 88) * sg.svcPeakMult,
          civId
        );
        stampField(
          sg.cx,
          sg.cy,
          scaleStampRadius(gc ? 6 : 4, sg.svcRadMult),
          lvBonusGrid,
          (gc ? 22 : 14) * sg.svcPeakMult
        );
      }
    }
  }

  // Multi-Modal Transfer Hub Detection (2+ transit modes converging within Chebyshev r <= 2)
  const modeMaskGrid = reuseBufs ? (EVAL_MODE_MASK_BUF.fill(0), EVAL_MODE_MASK_BUF) : new Uint8Array(TOTAL_TILES);
  const modeBit = (m: TransitLine['mode']): number =>
    m === 'bus'
      ? 1
      : m === 'metro'
        ? 2
        : m === 'rail'
          ? 4
          : m === 'ferry'
            ? 8
            : m === 'tram'
              ? 16
              : m === 'el_rail'
                ? 32
                : 64;
  const rapidStationLineIds = new Map<number, Set<string>>();
  for (const line of transitLines) {
    if (line.mode === 'freight_rail' || line.serviceKind === 'freight') continue;
    if (line.mode === 'ferry' && !isFerryLineOperational(tiles, line, civById)) continue;
    const bit = modeBit(line.mode);
    const isRapid = line.mode === 'metro' || line.mode === 'rail' || line.mode === 'el_rail' || line.mode === 'hsr';
    const endpoints = [line.from, line.to, ...(line.stops ?? [])];
    for (const ep of endpoints) {
      if (isRapid && ep.x >= 0 && ep.x < MAP_SIZE && ep.y >= 0 && ep.y < MAP_SIZE) {
        const k = ep.y * MAP_SIZE + ep.x;
        let set = rapidStationLineIds.get(k);
        if (!set) {
          set = new Set();
          rapidStationLineIds.set(k, set);
        }
        set.add(line.id);
      }
      for (let dy = -2; dy <= 2; dy++) {
        const ny = ep.y + dy;
        if (ny < 0 || ny >= MAP_SIZE) continue;
        const rowBase = ny * MAP_SIZE;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = ep.x + dx;
          if (nx >= 0 && nx < MAP_SIZE) modeMaskGrid[rowBase + nx] |= bit;
        }
      }
    }
  }
  const countBits = (mask: number): number => {
    let n = 0;
    for (let b = 0; b < 7; b++) {
      if (mask & (1 << b)) n++;
    }
    return n;
  };
  for (const line of transitLines) {
    if (line.mode === 'freight_rail' || line.serviceKind === 'freight') continue;
    if (line.mode === 'ferry' && !isFerryLineOperational(tiles, line, civById)) continue;
    // Tier III campus (campusSynergy.ts): students ride the lines that serve it. Riders are rebuilt each pass, so this
    // never compounds.
    const studentMult = campusTransitRidershipMult(tiles, line);
    const tpMult = themeParkTransitRidershipMult(
      line,
      themeParkEvalByCiv.get(line.civId)?.zones,
      civById.get(line.civId)?.themeParkMiniGame?.stars ?? 0
    );
    const totalTransitBoostMult = studentMult * tpMult;
    if (totalTransitBoostMult > 1) line.riders = Math.round(line.riders * totalTransitBoostMult);
    const allStops = [line.from, ...(line.stops ?? []), line.to];
    let hasHub = false;
    for (const sp of allStops) {
      if (sp.x < 0 || sp.x >= MAP_SIZE || sp.y < 0 || sp.y >= MAP_SIZE) continue;
      const idx = sp.y * MAP_SIZE + sp.x;
      const intermodal = countBits(modeMaskGrid[idx] ?? 0) >= 2;
      const rapidInterchange = (rapidStationLineIds.get(idx)?.size ?? 0) >= 2;
      if (intermodal || rapidInterchange) {
        hasHub = true;
        const st = tiles[sp.y][sp.x];
        if ((stopFlags[idx] & STOP_TRANSFER) === 0) {
          stopFlags[idx] |= STOP_TRANSFER;
          stampField(sp.x, sp.y, 5, transitGrid, 85, st.ownerCivId ?? line.civId);
          stampField(sp.x, sp.y, 3, lvBonusGrid, 10);
        }
      }
    }
    if (hasHub) {
      line.isTransferHub = true;
      line.riders = Math.round(line.riders * 1.35);
      line.eventSurgeRiders = undefined;
    } else {
      line.isTransferHub = false;
    }
  }

  // Lines the player has not sized get a fleet that matches their demand (see autoFleetSize), so the default network is
  // not permanently overcrowded. Player-set fleets (fleetUserSet) are never touched.
  for (const line of transitLines) {
    if (!line.fleetUserSet) line.fleetSize = autoFleetSize(line, tiles);
  }

  // Auto lines are rebuilt as new objects every evaluation: bump the version only when something a renderer shows changed.
  if (ctx.transitLinesVersion !== undefined && transitLinesSignature(ctx.transitLines) !== transitLinesSignature(transitLines)) {
    ctx.transitLinesVersion++;
  }
  ctx.transitLines = transitLines;
  // AD9: stamp tram routes on their road tiles (render-only: the 3D road builder lays track + overhead wire there).
  // Masks are built in a scratch buffer and written back only where they changed, marking those tiles render-dirty
  // so new or removed tram track shows at once.
  // Atomic commit of double-buffered stop/hub booleans before trafficAndFieldsPass reads them.
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    for (let x = 0; x < MAP_SIZE; x++) {
      const idx = rowBase + x;
      const next = stopFlags[idx];
      const prev = prevStopFlags[idx];
      if (next === prev) continue;
      const t = row[x];
      const diff = next ^ prev;
      if (diff & STOP_BUS) t.hasBusStop = (next & STOP_BUS) !== 0;
      if (diff & STOP_TOUR_BUS) t.hasTourBusStop = (next & STOP_TOUR_BUS) !== 0;
      if (diff & STOP_TRANSFER) t.transferHub = (next & STOP_TRANSFER) !== 0;
    }
  }
  stampTramRouteMasks(ctx, tiles, transitLines);
  };
  rebuildTransitLinesPass();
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
              if (zCat === 'residential' || st === 'farm' || st === 'mine' || st === 'lumber_camp') {
                const arr = tripOriginsByCiv.get(oid) ?? [];
                arr.push({ road: roadAnchor, weight: tw, transit: t.transitCoverage ?? 0 });
                tripOriginsByCiv.set(oid, arr);
              } else if (
                zCat === 'commercial' ||
                zCat === 'industrial' ||
                st === 'dock' ||
                st === 'ferry_terminal' ||
                st === 'cargo_seaport' ||
                st === 'train_station' ||
                st === 'grand_central' ||
                st === 'grand_central_hall' ||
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
    const distCongestionMult = getDistrictStreetReliefMult(district?.congestionTier, rushHour.id);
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
  stampRoadWithin4(tiles, driveableTiles);
  runMultiModalTrafficSolver(ctx, solverScanTiles);
  for (let oi = 0; oi < ownedTiles.length; oi++) {
    const nt = ownedTiles[oi];
    if ((nt.noiseLevel ?? 0) > 65 && getStructureZoneCategory(nt.structure) === 'residential') {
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
  const aggregateCivReportsPass = (): void => {
  const accumMap = new Map<number, CivAccum>();
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const transitLineCount = transitLines.filter(
      (l) =>
        (l.mode !== 'ferry' || isFerryLineOperational(tiles, l, civById)) &&
        (l.civId === civ.id ||
          (l.mode === 'ferry' && tiles[l.to.y]?.[l.to.x]?.ownerCivId === civ.id))
    ).length;
    accumMap.set(civ.id, createCivAccum(transitLineCount));
  }

  const districtCommuteMultById = new Map<number, number>();
  const disasterTrafficByCiv = new Map<number, number>();
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const dMods = getActiveDisasterModifiers(ctx, civ.id);
    if (dMods.trafficLoadBonus > 0) disasterTrafficByCiv.set(civ.id, dMods.trafficLoadBonus);
    for (const dr of civ.neighborhoodReport?.districtReports ?? []) {
      if ((dr.commuterDemandMult ?? 1) > 1) {
        districtCommuteMultById.set(dr.districtId, dr.commuterDemandMult!);
      }
    }
  }
  for (let oi = 0; oi < ownedTiles.length; oi++) {
    const t = ownedTiles[oi];
    const acc = accumMap.get(t.ownerCivId!);
    if (!acc) continue;
    acc.civOwnedTiles.push(t);
    accumulateFactionTileScan(acc.factionScan, t);

      if (t.districtId) {
        acc.districtTileCount++;
        const d = districtById.get(t.districtId);
        if (d?.policies.freeTransitPass && getStructureZoneCategory(t.structure) === 'residential') {
          acc.freeTransitDistrictPops++;
        }
        if (d?.policies.inclusionaryZoning && t.elevation > 0) {
          acc.inclusionaryTileCount++;
        }
        if (d?.policies.rentStabilization && t.elevation > 0) {
          acc.rentStabilizedTileCount++;
        }
      }

      if (t.elevation > 0) {
        acc.landTileCount++;
        const lv = t.landValue ?? 40;
        if (lv >= 65) acc.highValueTileCount++;
        acc.lvSum += lv;
        acc.pollSum += t.pollution ?? 0;
        acc.wasteSum += t.wasteLoad ?? 0;
        acc.crimeSum += t.crimeRisk ?? 0;
      }

      if (t.hasSubwayStation && t.structure !== 'metro_station') {
        acc.jobsAvailable += 4;
      }
      if (
        t.structure === 'none' ||
        t.structure === 'quay' ||
        t.structure === 'pedestrian_street' ||
        t.structure === 'rail_track' ||
        t.structure === 'rail_bridge' ||
        t.structure === 'canal'
      ) {
        continue;
      }
      if (isRoadLike(t.structure)) {
        acc.roadTiles++;
        if (t.roadConnected) acc.connectedRoads++;
        let tl = t.trafficLoad ?? 0;
        if (t.roadConnected) {
          const dComm = t.districtId ? (districtCommuteMultById.get(t.districtId) ?? 1) : 1;
          const dDis = t.ownerCivId !== null ? (disasterTrafficByCiv.get(t.ownerCivId) ?? 0) : 0;
          if (dComm > 1 || dDis > 0) {
            tl = clamp(Math.round(tl * dComm + dDis), 0, 100);
          }
        }
        acc.trafficSum += tl;
        if (tl >= CONGESTED_TRAFFIC_LOAD) acc.congestedRoads++;
        continue;
      }

      if (isMultiTile(t) && !isMultiTilePrimary(t)) {
        continue;
      }

      if (t.structure === 'loft_apartments') acc.loftResCount++;
      if (t.districtId && t.elevation > 0 && (getStructureZoneCategory(t.structure) === 'residential' || t.structure === 'loft_apartments')) {
        const d = districtById.get(t.districtId);
        if (d?.policies.inclusionaryZoning) acc.inclusionaryResCount++;
        if (d?.policies.rentStabilization) acc.rentStabilizedResCount++;
      }

      if (isWorkingRefinery(t)) acc.refineries++;
      if ((t.structure === 'cargo_seaport' || t.structure === 'cargo_quay') && t.buildProgress >= 100 && !t.blockaded) {
        acc.activePortHubs++;
      }
      if (
        t.structure === 'cargo_quay' ||
        t.structure === 'gantry_crane' ||
        t.structure === 'rail_transfer_yard' ||
        t.structure === 'container_yard' ||
        t.structure === 'cruise_pier' ||
        t.structure === 'cargo_seaport'
      ) {
        acc.hasModularPortPiece = true;
      }

      const isNonBuildingProp =
        t.structure === 'wall' ||
        t.structure === 'ruins' ||
        t.structure === 'seawall' ||
        t.structure === 'canal_footbridge' ||
        t.structure === 'nature_boardwalk' ||
        t.structure === 'shore_boardwalk' ||
        t.structure === 'war_memorial' ||
        t.structure === 'mayors_statue';

      if (!isNonBuildingProp) {
        acc.buildingsTotal++;
        if (t.powered) acc.poweredBuildings++;
        if (t.watered) acc.wateredBuildings++;
        if ((t.transitCoverage ?? 0) >= 25) acc.transitCoveredBuildings++;
        if (t.fireCoverage || t.safetyCoverage || t.sanitationCoverage) {
          acc.serviceCoveredBuildings++;
        }
      }

      if (t.structure === 'school' && t.buildProgress >= 80) acc.schools++;
      else if (t.structure === 'high_school' && t.buildProgress >= 80) acc.highSchools++;
      else if (t.structure === 'workshop' && t.buildProgress >= 80) acc.workshops++;
      else if (t.structure === 'academy' && t.buildProgress >= 80) acc.academies++;
      else if (t.structure === 'university' && t.buildProgress >= 80) acc.universities++;
      else if (t.structure === 'botanical_dome' && t.buildProgress >= 80) acc.domes++;
      else if (t.structure === 'mage_tower' && t.buildProgress >= 80) acc.mageTowers++;
      else if (t.structure === 'spaceport' && t.buildProgress >= 80) acc.spaceports++;
      else if ((t.structure === 'office_tower' || t.structure === 'business_park') && t.buildProgress >= 80) acc.officeCount++;
      else if (t.structure === 'data_center' && t.buildProgress >= 80) acc.dataCenters++;
      else if (t.structure === 'pharma_lab' && t.buildProgress >= 80) acc.pharmaLabs++;
      else if ((t.structure === 'electronics_plant' || t.structure === 'semiconductor_fab') && t.buildProgress >= 80) {
        acc.electronicsPlants++;
      }
      else if (t.structure === 'power_plant' && t.buildProgress >= 80) {
        acc.powerPlants += powerPlantLotUnits(t);
        acc.powerSourceCount += 1;
        collectUtilitySite(ctx, civById.get(t.ownerCivId!), acc, t);
      } else if ((t.structure === 'solar_colossus' || t.structure === 'titan_foundry') && t.buildProgress >= 80) {
        acc.powerPlants += 0.5;
        acc.powerSourceCount += 0.5;
      } else if (t.structure === 'poseidon_harbor' && t.buildProgress >= 80) {
        acc.hasPoseidonHarbor = true;
      } else if (t.buildProgress >= 80 && isUtilitySiteType(t.structure) && isMultiTilePrimary(t)) {
        collectUtilitySite(ctx, civById.get(t.ownerCivId!), acc, t);
        if (isPowerSourceType(t.structure)) acc.powerSourceCount += 1;
      }
      if (t.buildProgress >= 80) {
        const ts = t.structure;
        if (
          ts === 'regional_airport' ||
          ts === 'international_airport' ||
          ts === 'cruise_terminal' ||
          ts === 'airdock' ||
          ts === 'spaceport' ||
          ts === 'grand_central' ||
          ts === 'grand_central_hall' ||
          ts === 'gondola_station' ||
          ts === 'funicular_station' ||
          ts === 'ferry_terminal'
        ) {
          acc.tourGateways++;
        } else if (ts === 'grand_hotel' || ts === 'beach_resort') {
          acc.tourHotels++;
        } else if (
          ts === 'museum' ||
          ts === 'art_museum' ||
          ts === 'natural_history_museum' ||
          ts === 'opera_house' ||
          ts === 'stadium' ||
          ts === 'arena' ||
          ts === 'zoo' ||
          ts === 'theme_park_gate' ||
          ts === 'roller_coaster' ||
          ts === 'ferris_wheel' ||
          ts === 'water_park' ||
          ts === 'observation_tower' ||
          ts === 'cathedral' ||
          ts === 'botanical_dome' ||
          ts === 'wonder' ||
          ts === 'gallery_loft' ||
          isNightlifeVenue(ts)
        ) {
          acc.tourAttractions++;
        }
      }

      if (
        !isVacant(t) &&
        (t.structure === 'market' ||
          t.structure === 'tavern' ||
          t.structure === 'emporium' ||
          t.structure === 'bistro' ||
          t.structure === 'grocer' ||
          t.structure === 'taproom' ||
          t.structure === 'cocktail_bar' ||
          t.structure === 'boutique_arcade' ||
          t.structure === 'department_store' ||
          t.structure === 'showroom' ||
          t.structure === 'craft_market' ||
          isNightlifeVenue(t.structure))
      ) {
        if (allowWearAndStock && (t.transitCoverage ?? 0) >= 80) {
          t.retailStock = clamp((t.retailStock ?? 50) + 14, 0, 100);
        }
        acc.retailCount++;
        acc.retailStockSum += t.retailStock ?? 0;
      }

      const shortage = t.missingUtility ?? 'none';
      if (shortage === 'road') acc.unroadedBuildings++;
      else if (shortage === 'water') acc.unwateredBuildings++;
      else if (shortage === 'power') acc.unpoweredBuildings++;

      const { w: mw, h: mh } = getMultiTileSize(t);
      const ratio = lotAreaRatio(t.structure, mw, mh);
      if (!isNonBuildingProp && t.buildProgress >= 80) {
        acc.rawPowerDemandUnits +=
          t.structure === 'data_center'
            ? 12 * Math.max(1, ratio)
            : getStructureDensityTier(t.structure) * Math.max(1, Math.min(4, ratio * 0.5));
      }
      const footprintMult =
        ratio <= 1
          ? 1
          : ratio * (ratio >= 16 ? 1.25 : ratio >= 9 ? 1.18 : 1.1);

      // An eco-arcology employs its 300 only once it is finished and powered (ecoArcologyYield), not by the generic rule.
      const baseJobs =
        t.structure === 'eco_arcology'
          ? ecoArcologyYield(ctx, t).jobs
          : Math.round(jobsProvidedBy(t.structure, t.level) * footprintMult);
      // A closed (vacant) shop, factory or office employs nobody, so jobs and wage tax follow.
      const jobs = isVacant(t)
        ? 0
        : baseJobs === 0
          ? 0
          : shortage === 'road'
            ? Math.max(1, Math.round(baseJobs * 0.5))
            : baseJobs;
      acc.jobsAvailable += jobs;
      const utilMult =
        shortage === 'road'
          ? 0.45
          : shortage === 'water'
            ? 0.7
            : shortage === 'power'
              ? 0.75
              : t.powered
                ? 1.18
                : 1.0;
      const zone = getStructureZoneCategory(t.structure);
      const nightIndMult =
        zone === 'industrial' || t.structure === 'titan_foundry' ? nightMods.industrialDayMult : 1.0;
      // A closed workshop or factory makes no goods and a closed shop asks for none.
      if (!isVacant(t)) {
        const readyForGoods = t.buildProgress >= 80 || getStructureZoneCategory(t.structure) !== 'industrial';
        if (readyForGoods) {
          acc.goodsProduced += goodsOutputOf(t.structure, t.level) * footprintMult * utilMult * nightIndMult;
        }
        acc.goodsDemanded += goodsDemandOf(t.structure, t.level) * footprintMult;
        const stc = t.structure;
        if (t.buildProgress >= 80 && t.powered) {
          const chainWt = Math.max(1, Math.round(footprintMult));
          if (stc === 'food_plant' || stc === 'brewery') acc.chainFood += 10 * chainWt;
          else if (stc === 'hunting_lodge') acc.chainFood += 5 * chainWt;
          else if (stc === 'farm' || stc === 'granary' || stc === 'orchard' || stc === 'vineyard') acc.chainFood += 4 * chainWt;
          else if (stc === 'fishery_cannery') acc.chainFood += 8 * chainWt;
          else if (stc === 'vertical_farm') acc.chainFood += 14 * chainWt;
          else if (stc === 'eco_arcology') acc.chainFood += ecoArcologyYield(ctx, t).foodUnits;
          else if (stc === 'furniture_mill' || stc === 'lumber_camp') acc.chainTimber += 8 * chainWt;
          else if (stc === 'steel_mill' || stc === 'auto_plant') acc.chainSteelAuto += 10 * chainWt;
          else if (stc === 'titan_foundry') acc.chainSteelAuto += 12 * chainWt;
          else if (stc === 'semiconductor_fab') acc.chainCleanTech += 12 * chainWt;
          else if (stc === 'electronics_plant' || stc === 'pharma_lab' || stc === 'data_center') {
            acc.chainCleanTech += 8 * chainWt;
          }
        }
      }

      if (zone === 'residential' || t.structure === 'loft_apartments' || t.structure === 'eco_arcology') {
        acc.resCount++;
      } else if (
        zone === 'commercial' ||
        t.structure === 'grand_hotel' ||
        t.structure === 'craft_market' ||
        isNightlifeVenue(t.structure)
      ) {
        acc.comCount++;
        acc.comJobs += jobs;
      } else if (zone === 'industrial') {
        acc.indCount++;
        acc.indJobs += jobs;
      } else if (!isNonBuildingProp) {
        acc.civicFoodCount++;
        acc.civicFoodJobs += jobs;
      }
  }

  const borderConnections: BorderEdgeConnection[] =
    opts?.reuseBorders && Array.isArray(ctx.borderConnections)
      ? ctx.borderConnections
      : scanBorderConnections(tiles, ownedTiles);
  ctx.borderConnections = borderConnections;

  const civInputs: CivLaborInput[] = [];
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    syncCivCohortsToPopulation(civ);
    const acc = accumMap.get(civ.id)!;
    // [feat-war-economy] soldiers drawn from the workforce are not at work (sim/war/conscription.ts)
    const workforce = getCivEmployedWorkforce(civ);
    civInputs.push({ civ, workforce, jobsAvailable: acc.jobsAvailable });
  }
  let hasPotentialCrossLabor = false;
  for (let i = 0; i < civInputs.length && !hasPotentialCrossLabor; i++) {
    for (let j = i + 1; j < civInputs.length; j++) {
      const a = civInputs[i];
      const b = civInputs[j];
      if (!isNonHostileRelation(a.civ.relations[b.civ.id]) || !isNonHostileRelation(b.civ.relations[a.civ.id])) {
        continue;
      }
      if (
        (a.workforce > a.jobsAvailable && b.jobsAvailable > b.workforce) ||
        (b.workforce > b.jobsAvailable && a.jobsAvailable > a.workforce)
      ) {
        hasPotentialCrossLabor = true;
        break;
      }
    }
  }
  const crossCivByCiv = hasPotentialCrossLabor
    ? evaluateCrossCivLabor(ctx, civInputs)
    : Object.fromEntries(
        civInputs.map((item) => [
          item.civ.id,
          {
            residentsWorkingAbroad: 0,
            foreignWorkersIn: 0,
            roadCommuters: 0,
            railCommuters: 0,
            ferryCommuters: 0,
            netWageTaxGold: 0,
            sharedLaborPool: item.workforce,
          },
        ])
      );
  for (const civ of ctx.civs) {
    if (!civ.isAlive) {
      civ.crossCivLabor = undefined;
      continue;
    }
    civ.crossCivLabor = crossCivByCiv[civ.id];
  }

  // Post-Pass-4 `'job'` Shortage Pass (priority order: road > water > power > job)
  // When a city has more workers than jobs only the worst-off homes (lowest land value) are marked jobless, a share
  // equal to the unemployment shortfall. First sweep the job-check list into one 101-bucket land-value histogram per
  // civ (no sort, no new map scan), then mark homes at or below that civ's cutoff.
  const homeHist = new Map<number, JobFlagQuota>();
  for (let i = 0; i < jobCheckTiles.length; i++) {
    const t = jobCheckTiles[i];
    if (t.missingUtility !== 'none' || getStructureZoneCategory(t.structure) !== 'residential') continue;
    const acc = accumMap.get(t.ownerCivId!);
    const owner = civById.get(t.ownerCivId!);
    if (!acc || !owner) continue;
    let quota = homeHist.get(owner.id);
    if (quota === undefined) {
      const labor = crossCivByCiv[owner.id];
      const effectiveLocalWorkforce = Math.max(0, getCivActiveWorkforce(owner) - (labor?.residentsWorkingAbroad ?? 0));
      const netUnemployed = Math.max(0, effectiveLocalWorkforce - acc.jobsAvailable);
      const noJobs = acc.jobsAvailable <= 0;
      const hot = noJobs || (effectiveLocalWorkforce > acc.jobsAvailable * 1.25 && netUnemployed >= 6);
      const share = !hot ? 0 : noJobs || effectiveLocalWorkforce <= 0 ? 1 : Math.min(1, netUnemployed / effectiveLocalWorkforce);
      quota = { share, hist: share > 0 ? new Uint32Array(LAND_VALUE_BUCKETS) : null, total: 0, cutoff: -1, below: 0, atCutoff: 0 };
      homeHist.set(owner.id, quota);
    }
    if (quota.hist === null) continue;
    quota.hist[landValueBucket(t.landValue)]++;
    quota.total++;
  }
  for (const quota of homeHist.values()) {
    if (quota.hist === null) continue;
    const cut = cutoffFromHistogram(quota.hist, quota.total, quota.share);
    quota.cutoff = cut.cutoff;
    quota.below = cut.below;
    quota.atCutoff = cut.atCutoff;
  }
  for (let i = 0; i < jobCheckTiles.length; i++) {
    const t = jobCheckTiles[i];
    const x = t.x;
    const y = t.y;
    const acc = accumMap.get(t.ownerCivId!);
    const owner = civById.get(t.ownerCivId!);
    if (!acc || !owner) continue;

    if (t.missingUtility === 'none') {
      const zone = getStructureZoneCategory(t.structure);
      if (zone === 'residential') {
        const quota = homeHist.get(owner.id);
        if (quota !== undefined && quota.hist !== null) {
          const b = landValueBucket(t.landValue);
          if (b < quota.cutoff) t.missingUtility = 'job';
          else if (b === quota.cutoff) {
            // The boundary bucket is split by a position hash (not rng) so the flagged share stays on target.
            const need = quota.total * quota.share;
            const keep = Math.max(0, Math.min(1, (Math.ceil(need) - quota.below) / Math.max(1, quota.atCutoff)));
            if (keep >= 1 || positionHash01(x, y) < keep) t.missingUtility = 'job';
          }
        }
      } else if (zone === 'commercial' || zone === 'industrial') {
        const labor = crossCivByCiv[owner.id];
        const rawWorkers = (owner.demographics?.workingAge ?? Math.round(owner.population * 0.6)) + (labor?.foreignWorkersIn ?? 0);
        if (owner.population < 8 && rawWorkers < 6) {
          t.missingUtility = 'job';
        }
      }
    }

    if (isMultiTile(t)) {
      const { w: mw, h: mh } = getMultiTileSize(t);
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = tiles[y + dy]?.[x + dx];
          if (cell && cell.structure === t.structure) {
            cell.missingUtility = t.missingUtility;
          }
        }
      }
    }
    if (t.missingUtility === 'job') {
      acc.joblessBuildings++;
    }
  }

  const microSummaryByCiv = computeAllCivMicroMobilitySavings(ownedTiles);
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const acc = accumMap.get(civ.id)!;
    const safePop = Number.isFinite(civ.population) ? Math.max(0, civ.population) : 0;
    const taxRate = clamp(Math.round(Number.isFinite(civ.taxRate) ? civ.taxRate : 9), 4, 16);
    const ordinances = civ.ordinances ?? createDefaultOrdinances();

    const workforce = getCivEmployedWorkforce(civ); // [feat-war-economy]
    const labor = crossCivByCiv[civ.id];
    const effectiveWorkers = labor ? labor.sharedLaborPool : workforce;
    const employmentPct =
      acc.jobsAvailable > 0
        ? clamp(Math.round((effectiveWorkers / acc.jobsAvailable) * 100), 25, 160)
        : 100;
    const neighReport = evaluateNeighborhoods(ctx, civ, {
      civOwnedTiles: acc.civOwnedTiles,
      advanceTick: Boolean(opts?.advanceNeighborhoodTick),
    });
    civ.hazardReport = evaluateHazardResilience(ctx, civ, {
      civOwnedTiles: acc.civOwnedTiles,
    });
    stepDeathcareTick(ctx, civ, acc.civOwnedTiles, Boolean(opts?.advanceNeighborhoodTick));
    stepHomelessnessTick(ctx, civ, acc.civOwnedTiles, Boolean(opts?.advanceNeighborhoodTick));
    evaluateMayorApproval(ctx, civ, acc.civOwnedTiles, Boolean(opts?.advanceNeighborhoodTick));
    const baseStaffingMult =
      acc.jobsAvailable <= 0
        ? 1.0
        : effectiveWorkers >= acc.jobsAvailable
          ? clamp(1.0 + Math.min(0.08, (effectiveWorkers - acc.jobsAvailable) * 0.002), 1.0, 1.08)
          : clamp(0.84 + 0.16 * (effectiveWorkers / acc.jobsAvailable), 0.84, 1.0);
    const staffingMult = Number(
      clamp(baseStaffingMult * neighReport.laborStaffingMult, 0.72, 1.12).toFixed(2)
    );

    const civDeals = computeActiveDealsEffects(civ);
    const dealCrimeBump = acc.buildingsTotal > 0 ? Math.round(civDeals.crimeDelta * 0.55) : 0;
    const avgCrime = clamp(
      (acc.landTileCount > 0 ? Math.round(acc.crimeSum / acc.landTileCount) : 0) + dealCrimeBump + (ordinances.nightlife_24h ? 7 : 0),
      0,
      100
    );
    const avgWaste = acc.landTileCount > 0 ? Math.round(acc.wasteSum / acc.landTileCount) : 0;
    const avgRetailStock = acc.retailCount > 0 ? acc.retailStockSum / acc.retailCount : 0;

    const popGoodsDemand = safePop <= 200 ? safePop * 0.16 : 32 + (safePop - 200) * 0.11;
    const goodsDemanded = Math.max(4, Math.round(popGoodsDemand + acc.goodsDemanded));
    const nightBoost = (ordinances.night_markets ? 0.14 : 0) + (ordinances.nightlife_24h ? 0.1 : 0);
    const deliveryStockBoost = (avgRetailStock / 100) * 0.12;
    const crimeDrag = avgCrime >= 65 ? 0.8 : 1.0;
    const maxRetailCap = nightMods.commercialNightMult > 1 ? 1.55 : 1.42;
    const spReport =
      opts?.reuseSupplyChain && civ.supplyChainReport
        ? civ.supplyChainReport
        : evaluateSpatialSupplyChain(ctx, civ, {
            civOwnedTiles: acc.civOwnedTiles,
            unownedRailTiles,
          });
    civ.supplyChainReport = spReport;
    // Built fresh even when the supply report is reused: the player may just have closed (or cut) a link
    const freight = buildFreightComponents(tiles, civ, acc.civOwnedTiles, unownedRailTiles);
    const ecoEval = evaluateBusinessEcosystem(tiles, civ, acc.civOwnedTiles, freight, {
      listShortages: civ.id === ctx.chosenCivId,
    });
    civ.businessEcosystem = ecoEval.report;
    // Reserved coal is taken on the live world tick only: building, zoning and loading all re-run this pass.
    if (opts?.advanceNeighborhoodTick) billReserveFeed(ctx, civ, ecoEval.report);
    let b2bGoodsBonus = 0;
    for (const [pt, bonus] of ecoEval.tileBonuses.entries()) {
      if (bonus.outputMult <= 1) continue;
      const baseOut = goodsOutputOf(pt.structure, pt.level);
      if (baseOut <= 0) continue;
      const { w: pw, h: ph } = getMultiTileSize(pt);
      const pRatio = lotAreaRatio(pt.structure, pw, ph);
      const pMult = pRatio <= 1 ? 1 : pRatio * (pRatio >= 16 ? 1.25 : pRatio >= 9 ? 1.18 : 1.1);
      const scaled = Math.round(baseOut * pMult * (bonus.outputMult - 1));
      b2bGoodsBonus += Math.max(bonus.outputMult >= 1.15 ? 4 : 2, scaled);
    }
    ecoEval.report.b2bGoodsBonus = b2bGoodsBonus; // the supply panel shows the number counted here
    const portImportGoodsBonus =
      acc.activePortHubs > 0 && canAffordPortImports(civ)
        ? Math.round(
            getEnabledPortImportCommodities(civ).length * 14 * (1 + Math.max(0, acc.activePortHubs - 1) * 0.35)
          )
        : 0;
    const domesticGoodsProduced = acc.goodsProduced + b2bGoodsBonus;
    const totalGoodsProduced = domesticGoodsProduced + portImportGoodsBonus;
    const supplyChainPct = clamp(Math.round((totalGoodsProduced / goodsDemanded) * 100), 25, 160);
    const varietyRetailBoost = 1 + Math.max(0, ecoEval.report.commodityVarietyMult - 1) * 0.5;
    const retailMult = Number(
      clamp(
        (0.72 + Math.min(1.3, totalGoodsProduced / goodsDemanded) * 0.28 + nightBoost + deliveryStockBoost) *
          crimeDrag *
          nightMods.commercialNightMult *
          spReport.spatialSupplyMult *
          varietyRetailBoost,
        0.55,
        maxRetailCap
      ).toFixed(2)
    );

    const connectedRoadPct =
      acc.roadTiles > 0 ? Math.round((acc.connectedRoads / acc.roadTiles) * 100) : 100;
    const avgTraffic = acc.roadTiles > 0 ? Math.round(acc.trafficSum / acc.roadTiles) : 0;
    const poweredPct =
      acc.buildingsTotal > 0 ? Math.round((acc.poweredBuildings / acc.buildingsTotal) * 100) : 0;
    const wateredPct =
      acc.buildingsTotal > 0 ? Math.round((acc.wateredBuildings / acc.buildingsTotal) * 100) : 100;
    const transitPct =
      acc.buildingsTotal > 0 ? Math.round((acc.transitCoveredBuildings / acc.buildingsTotal) * 100) : 0;
    const servicePct =
      acc.buildingsTotal > 0 ? Math.round((acc.serviceCoveredBuildings / acc.buildingsTotal) * 100) : 0;
    const avgLandValue =
      acc.landTileCount > 0 ? Math.round(acc.lvSum / acc.landTileCount) : 45;
    const avgPollution =
      acc.landTileCount > 0 ? Math.round(acc.pollSum / acc.landTileCount) : 0;
    const wfEval = evaluateCivWorkforceAndDemographics(
      ctx,
      civ,
      {
        schools: acc.schools,
        highSchools: acc.highSchools,
        workshops: acc.workshops,
        academies: acc.academies,
        universities: acc.universities,
        domes: acc.domes,
        spaceports: acc.spaceports,
        officeCount: acc.officeCount,
        mageTowers: acc.mageTowers,
        dataCenters: acc.dataCenters,
        pharmaLabs: acc.pharmaLabs,
        electronicsPlants: acc.electronicsPlants,
        avgLandValue,
        avgPollution,
        avgCrime,
        transitPct,
        effHealth: civ.health ?? 80,
      },
      acc.civOwnedTiles,
      neighReport
    );
    const computedEdu = wfEval.educationLevel;

    const disasterMods = getActiveDisasterModifiers(ctx, civ.id);
    const waterStageActive = civ.era >= 2 && safePop >= 24;
    const powerStageActive = civ.era >= 2 && safePop >= 40;
    const utilBudgetMult = getDepartmentBudgetMult(civ, 'utilities');
    const powerDemand = Number(
      (
        Math.max(1, acc.rawPowerDemandUnits) *
        seasonMods.powerDemandMult *
        nightMods.powerDemandMult *
        disasterMods.powerDemandMult
      ).toFixed(1)
    );
    const basePowerCapacity = Number(
      ((acc.powerPlants * powerPlantCapacityMw(civ.era) * coalPowerBonusMult(civ) + acc.utilSourceMw) * utilBudgetMult).toFixed(1)
    );
    // Grid batteries (src/sim/cleanTech/storage.ts): idempotent within one tick; MW released from storage rescues the
    // peak before brownouts are judged.
    const storageMw = stepGridStorage(ctx, civ, basePowerCapacity, powerDemand, solverScanTiles).servedMw;
    const peakReport = evaluateUtilityPeakCrises(ctx, civ, {
      basePowerCapacity: basePowerCapacity + storageMw,
      powerDemand,
      powerPlants: acc.powerSourceCount,
      powerStageActive,
      buildingsTotal: acc.buildingsTotal,
      wateredBuildings: acc.wateredBuildings,
      unwateredBuildings: acc.unwateredBuildings,
      utilBudgetMult,
      ownedTiles: acc.civOwnedTiles,
    });
    civ.utilityPeakReport = peakReport;
    runUtilityHooks(
      ctx,
      civ,
      acc.utilitySites,
      acc.civOwnedTiles,
      utilBudgetMult,
      basePowerCapacity,
      powerDemand,
      oilPriceGold(acc.refineries > 0)
    );
    const powerCapacity = peakReport.effectivePowerCap;
    const powerLoadPct = peakReport.powerLoadPct;

    if (acc.hasModularPortPiece || civ.seaport) {
      refreshCivSeaport(civ, tiles, acc.hasModularPortPiece ? acc.civOwnedTiles : []);
    }
    const neighborContracts = evaluateNeighborContracts(borderConnections, civ, {
      goodsProduced: domesticGoodsProduced,
      goodsDemanded,
      poweredPct,
    });
    civ.neighborContracts = neighborContracts;

    const festivalActive = (civ.festivalTimer ?? 0) > 0;
    const deityMods = getDeityModifiers(civ.deityAspect, civ.deityPerkTier ?? 1, festivalActive);
    const seaportGoldMult =
      deityMods.seaportGoldMult *
      (acc.hasPoseidonHarbor ? 1.25 : 1.0) *
      (civ.seaportCharterMult ?? 1.0);
    const seaportExport = computeSeaportExportReport(
      ctx,
      civ,
      domesticGoodsProduced,
      goodsDemanded,
      seaportGoldMult,
      seaportsByCiv.get(civ.id) ?? []
    );
    ensureCivSupplyEconomy(civ);
    refreshExportContracts(civ, ctx.totalTicks, (m) => ctx.addChronicle(m, 'urgent', civ.capital ?? undefined));
    const chainOutput = {
      food: acc.chainFood,
      timber: acc.chainTimber,
      steel_auto: acc.chainSteelAuto,
      clean_tech: acc.chainCleanTech,
    };
    const hasPort = seaportExport.activeSeaports > 0 || (civ.seaport?.cargoQuays ?? 0) > 0;
    ecoEval.report.exportDesk = { portOpen: hasPort, tick: ctx.totalTicks, output: chainOutput };
    if (opts?.advanceNeighborhoodTick) stepExportContractsTick(ctx, civ, hasPort, chainOutput);
    const ferryLinesCount = transitLines.filter(
      (l) =>
        isFerryLineOperational(tiles, l, civById) &&
        (l.civId === civ.id ||
          tiles[l.to.y]?.[l.to.x]?.ownerCivId === civ.id ||
          tiles[l.from.y]?.[l.from.x]?.ownerCivId === civ.id)
    ).length;
    // Campus synergy was rated in Pass 2D; the Land Value bonus goes on last, after every land value is final.
    const campusEval = campusEvalByCiv.get(civ.id);
    if (campusEval && campusEval.summary.landValueBonus > 0) {
      applyCampusLandValue(tiles, campusEval, civ.id);
    }
    const tpEval = themeParkEvalByCiv.get(civ.id);
    if (tpEval && tpEval.zones.length > 0) {
      applyThemeParkLandValue(tiles, tpEval.zones, civ.themeParkMiniGame?.stars ?? 0);
    }

    const activeCruiseShips = ctx.units.filter(
      (u) => u.hp > 0 && u.civId === civ.id && u.role === 'cruise_ship'
    ).length;
    // [feat-living-waterfronts] derived reserve / waterfront summaries, fresh before tourism and happiness read them
    // solverScanTiles holds every built tile, row-major. A meltdown (runUtilityHooks) is the one thing here that
    // changes a structure, and it only turns a reactor into ruins.
    refreshCivNatureReserve(ctx, civ, solverScanTiles);
    refreshCivWaterfront(ctx, civ, solverScanTiles);
    const tourismReport = evaluateCivTourism(ctx, civ, {
      ownedTiles: acc.civOwnedTiles,
      borderConnections,
      transitLines,
      ferryLinesCount,
      avgCrime,
      tileBonuses: ecoEval.tileBonuses,
      activeCruiseShips,
    });

    const microSummary = microSummaryByCiv.get(civ.id) ?? { bikeLaneTiles: 0, bikeShareDocks: 0, emissionsSavedPct: 0 };
    const mpHsrLinks = (ctx.completedRegionalMegaprojects ?? []).filter(
      (r) => r.kind === 'cross_border_hsr' && r.succeeded && r.participantCivIds.includes(civ.id)
    ).length;
    civ.hsrBorderLinks = (borderHsrLinksByCiv.get(civ.id) ?? 0) + mpHsrLinks;
    civ.aerialRiders = (ctx.aerialLines ?? [])
      .filter((l) => l.ownerCivId === civ.id && !l.windHold)
      .reduce((s, l) => s + (l.riders ?? 0), 0);
    civ.emissionsSavedPct = microSummary.emissionsSavedPct;
    civ.bikeLaneTiles = microSummary.bikeLaneTiles;
    civ.bikeShareDocks = microSummary.bikeShareDocks;
    civ.parkCapTiles = parkCapCountByCiv.get(civ.id) ?? 0;
    if (civ.commuteStats) {
      civ.commuteStats.hsrBorderLinks = civ.hsrBorderLinks;
      civ.commuteStats.aerialRiders = civ.aerialRiders;
      civ.commuteStats.emissionsSavedPct = civ.emissionsSavedPct;
      civ.commuteStats.bikeLaneTiles = civ.bikeLaneTiles;
      civ.commuteStats.bikeShareDocks = civ.bikeShareDocks;
      civ.commuteStats.parkCapTiles = civ.parkCapTiles;
    }

    const foodConsumedPerTick =
      safePop <= 24 ? 0 : Number(((safePop - 24) * 0.045).toFixed(2));
    const inclusionaryLandShare =
      acc.landTileCount > 0 ? Math.min(1, acc.inclusionaryTileCount / acc.landTileCount) : 0;
    const rentStabLandShare =
      acc.landTileCount > 0 ? Math.min(1, acc.rentStabilizedTileCount / acc.landTileCount) : 0;
    const resDenom = acc.resCount + acc.loftResCount;
    const inclusionaryResShare =
      resDenom > 0 ? Math.min(1, acc.inclusionaryResCount / resDenom) : 0;
    const rentStabResShare =
      resDenom > 0 ? Math.min(1, acc.rentStabilizedResCount / resDenom) : 0;
    const inclusionaryShare = Math.max(inclusionaryLandShare, inclusionaryResShare);
    const rentStabShare = Math.max(rentStabLandShare, rentStabResShare);
    const inclusionaryTaxMult = Math.max(0.5, 1 - 0.08 * inclusionaryShare - 0.06 * rentStabShare);
    const rawTaxGold = civ.taxPolicy
      ? computeSplitTaxGoldPerTick(civ, {
          population: safePop,
          comJobs: acc.comJobs,
          indJobs: acc.indJobs,
          goodsProduced: totalGoodsProduced,
          avgLandValue,
          highValueTileCount: acc.highValueTileCount,
          retailMult,
        }).totalTaxGold
      : computeFlatTaxGoldPerTick(safePop, taxRate, retailMult); // [review-fix] same base and collection curve as the split schedule
    const tollMult = ordinances.congestion_pricing ? 1.05 : 1;
    // People without work earn, and so pay, less (cityMarket.ts; the player's city only, phased in)
    const wageMult = 1 - marketRamp(ctx, civ) * (1 - wageFactor(acc.jobsAvailable + (labor?.residentsWorkingAbroad ?? 0), workforce));
    const taxGoldPerTick = Number((rawTaxGold * wageMult * inclusionaryTaxMult * tollMult * mayorTaxMultiplier(civ)).toFixed(2));

    let ordinanceUpkeepPerTick = acc.freeTransitDistrictPops * 0.25;
    let activeOrdCount = 0;
    for (const def of Object.values(ORDINANCE_DEFS)) {
      if (ordinances[def.id]) {
        activeOrdCount++;
        ordinanceUpkeepPerTick += def.baseUpkeep + safePop * def.perPopUpkeep;
      }
    }
    const b = civ.budget;
    if (b) {
      const budgetDeltaPct =
        (b.roadsTransit - 100) +
        (b.firePolice - 100) +
        (b.educationHealth - 100) +
        (b.utilities - 100);
      ordinanceUpkeepPerTick = Math.max(
        0,
        ordinanceUpkeepPerTick + (budgetDeltaPct / 100) * (1.4 + safePop * 0.025)
      );
    }
    ordinanceUpkeepPerTick = Number(
      (ordinanceUpkeepPerTick * getMayorMandateModifiers(civ).upkeepMult).toFixed(2)
    );

    const totalShortages =
      acc.unroadedBuildings + acc.unwateredBuildings + acc.unpoweredBuildings + acc.joblessBuildings;
    const districtCount = ctx.districts.filter((d) => d.civId === civ.id).length;
    const civBorderCount = borderConnections.filter((c) => c.civId === civ.id).length;

    const sectors: SectorBreakdownRow[] = [
      {
        sector: 'Residential',
        structures: acc.resCount,
        jobsOrCap: `${safePop} / ${civ.housingCap} cap`,
        utilityPct: `${wateredPct}% water`,
        efficiency: `${avgLandValue} Land Val`,
      },
      {
        sector: 'Commercial & Offices',
        structures: acc.comCount,
        jobsOrCap: `${acc.comJobs} jobs (${acc.officeCount} off.)`,
        utilityPct: `${supplyChainPct}% supply`,
        efficiency: `${Math.round(retailMult * 100)}% retail`,
      },
      {
        sector: 'Industrial',
        structures: acc.indCount,
        jobsOrCap: `${acc.indJobs} jobs`,
        utilityPct: `${Math.round(totalGoodsProduced)} goods`,
        efficiency: `${avgPollution} smog`,
      },
      {
        sector: 'Civic, Edu & Services',
        structures: acc.civicFoodCount,
        jobsOrCap: `${acc.civicFoodJobs} jobs · ${computedEdu}% edu`,
        utilityPct: `${wateredPct}% wtr · ${poweredPct}% pwr`,
        efficiency: totalShortages > 0 ? `${totalShortages} shortages` : `${servicePct}% covered`,
      },
      {
        sector: 'Roads & Transit',
        structures: acc.roadTiles,
        jobsOrCap: `${acc.congestedRoads} jammed · ${acc.transitLinesCount} lines`,
        utilityPct: `${transitPct}% transit`,
        efficiency: `${avgTraffic}% traffic`,
      },
      {
        sector: 'Treasury & Laws',
        structures: activeOrdCount + districtCount,
        jobsOrCap: `${taxRate}% tax · ${districtCount} dist`,
        utilityPct: `-${ordinanceUpkeepPerTick.toFixed(1)} g/t`,
        efficiency: `+${taxGoldPerTick.toFixed(1)} tax/t`,
      },
    ];
    if (
      seaportExport.seaportCount > 0 ||
      ferryLinesCount > 0 ||
      civBorderCount > 0 ||
      (labor && (labor.residentsWorkingAbroad > 0 || labor.foreignWorkersIn > 0))
    ) {
      sectors.push({
        sector: 'Maritime & Regional',
        structures: seaportExport.seaportCount + ferryLinesCount + civBorderCount,
        jobsOrCap: `${seaportExport.activeCargoShips} ships · ${ferryLinesCount} ferries`,
        utilityPct: `${civBorderCount} borders · ${labor?.foreignWorkersIn ?? 0} in / ${labor?.residentsWorkingAbroad ?? 0} out`,
        efficiency: `+${seaportExport.goldPerTick.toFixed(1)} port/t`,
      });
    }
    const tourEcon = tourismReport.economy;
    const netTourGold = tourEcon ? tourEcon.netTourismGold : tourismReport.totalTourismGold;
    if (
      acc.tourGateways + acc.tourHotels + acc.tourAttractions > 0 ||
      tourismReport.visitorsTotal > 0 ||
      netTourGold !== 0
    ) {
      sectors.push({
        sector: '🧳 Tourism & Hospitality',
        structures: acc.tourGateways + acc.tourHotels + acc.tourAttractions,
        jobsOrCap: `${acc.tourGateways} gateways · ${acc.tourHotels} hotels · ${acc.tourAttractions} sights`,
        utilityPct: `${Math.round(tourismReport.visitorsTotal)} visitors`,
        efficiency: `${netTourGold >= 0 ? '+' : ''}${netTourGold.toFixed(1)} tour/t`,
      });
    }

    const educationReport = evaluateCivEducation(ctx, civ, acc.civOwnedTiles);
    civ.educationReport = educationReport;

    reports.set(civ.id, {
      civId: civ.id,
      factionScan: finalizeFactionTileScan(acc.factionScan),
      workforce,
      jobsAvailable: acc.jobsAvailable,
      comJobs: acc.comJobs,
      indJobs: acc.indJobs,
      employmentPct,
      staffingMult: Number(staffingMult.toFixed(2)),
      goodsProduced: Number(totalGoodsProduced.toFixed(1)),
      domesticGoodsProduced: Number(domesticGoodsProduced.toFixed(1)),
      goodsDemanded,
      supplyChainPct,
      retailMult,
      roadTiles: acc.roadTiles,
      connectedRoadPct,
      avgTraffic,
      congestedRoads: acc.congestedRoads,
      poweredPct,
      wateredPct,
      unroadedBuildings: acc.unroadedBuildings,
      unwateredBuildings: acc.unwateredBuildings,
      unpoweredBuildings: acc.unpoweredBuildings,
      joblessBuildings: acc.joblessBuildings,
      waterStageActive,
      powerStageActive,
      powerDemand,
      powerCapacity,
      powerLoadPct,
      seasonPowerMult: seasonMods.powerDemandMult,
      nightPowerMult: nightMods.powerDemandMult,
      seaportExport,
      neighborContracts,
      crossCivLabor: labor,
      ferryLinesCount,
      avgLandValue,
      avgPollution,
      transitPct,
      transitLinesCount: acc.transitLinesCount,
      servicePct,
      avgWaste,
      avgCrime,
      educationLevel: computedEdu,
      officeCount: acc.officeCount,
      districtCount,
      rushHourPhase: rushHour.id,
      rushHourLabel: `${rushHour.icon} ${rushHour.label}`,
      foodConsumedPerTick,
      taxGoldPerTick,
      ordinanceUpkeepPerTick,
      sectors,
      workforceTiers: wfEval.workforceTiers,
      demographics: wfEval.demographics,
      migration: wfEval.migration,
      archaeology: civ.archaeology,
      tourism: tourismReport,
      educationReport,
    });
  }
  };
  aggregateCivReportsPass();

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
