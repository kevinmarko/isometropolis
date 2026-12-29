/**
 * Transit-line rebuilding and per-civ report aggregation passes extracted from citySystems.ts.
 * Exact function names (`rebuildTransitLinesPass`, `aggregateCivReportsPass`) are preserved for
 * V8 bytecode optimization checks in `src/__tests__/jitBytecodeBudget.test.ts`.
 *
 * Runtime DAG (strictly one-way): citySystems.ts -> city/cityPasses.ts -> city/roadNetworkHelpers.ts
 */
import {
  applyCampusLandValue,
  campusTransitRidershipMult,
  type CampusEvaluation,
} from '../campusSynergy.ts';
import {
  applyThemeParkLandValue,
  themeParkTransitRidershipMult,
  type ThemeParkEvaluation,
} from '../themeParkSynergy.ts';
import { billFuelAutoImports, billReserveFeed, evaluateBusinessEcosystem } from '../businessEcosystem.ts';
import { evaluateModularIndustryClusters } from '../industryChains.ts';
import { evaluateCivEducation } from '../education.ts';
import { stepDeathcareTick } from '../deathcare.ts';
import { stepHomelessnessTick } from '../homelessness.ts';
import { stepCorrectionsTick } from '../corrections.ts';
import { evaluateCivEvacuation } from '../evacuation.ts';
import { syncCivTechPoints } from '../techTree.ts';
import { evaluateCivTelecom } from '../telecom.ts';
import { marketRamp, wageFactor } from '../cityMarket.ts';
import { evaluateMayorApproval, getMayorMandateModifiers, mayorTaxMultiplier } from '../mayor.ts';
import {
  canAffordPortImports,
  ensureCivSupplyEconomy,
  getEnabledPortImportCommodities,
  refreshExportContracts,
  stepExportContractsTick,
} from '../exportContracts.ts';
import { RAIL_DECK, RAIL_GROUND, findRailRoute, railPathLevels, railStopRefusesStep } from '../railRouting.ts';
import {
  CONGESTED_TRAFFIC_LOAD,
  getDepartmentBudgetMult,
  getEffectiveRoadStyle,
  getMultiTileSize,
  getStructureDensityTier,
  getStructureZoneCategory,
  hasSubwayStation,
  isMultiTile,
  isMultiTilePrimary,
  isViaductStation,
  lotAreaRatio,
  lotCapacityMult,
  oilPriceGold,
} from '../constants.ts';
import { computeActiveDealsEffects } from '../deals.ts';
import { computeSeaportExportReport, isNavigableWater, isRoadPassable } from '../maritime.ts';
import { getDeityModifiers } from '../pantheon.ts';
import {
  evaluateCrossCivLabor,
  computeRegionalPrices,
  evaluateNeighborContracts,
  importedBorderPowerMw,
  isNonHostileRelation,
  scanBorderConnections,
  type CivLaborInput,
} from '../regional.ts';
import { getNightModifiers, getSeasonalModifiers } from '../seasons.ts';
import { stepSeasonalTransitAutoBalance } from '../transitAutoBalance.ts';
import { evaluateUtilityPeakCrises, powerPlantCapacityMw } from '../gridCrises.ts';
import { isPowerSourceType, isUtilitySiteType } from '../utilities/common.ts';
import { collectUtilitySite, runUtilityHooks } from '../utilities/hooks.ts';
import { coalPowerBonusMult, powerPlantLotUnits } from '../utilities/power.ts';
import { isWorkingRefinery } from '../mineSites.ts';
import { stepGridStorage } from '../cleanTech/storage.ts';
import { ecoArcologyYield } from '../cleanTech/ecoArcology.ts';
import { computeAutoHsrLines } from '../hsrPlacement.ts';
import { computeAllCivMicroMobilitySavings } from '../microMobility.ts';
import { evaluateSpatialSupplyChain } from '../supplyChain.ts';
import { buildFreightComponents } from '../freightComponents.ts';
import { autoFleetSize } from '../transitEconomics.ts';
import { evaluateNeighborhoods } from '../neighborhoods.ts';
import { getActiveDisasterModifiers } from '../telegraphedDisasters.ts';
import { isVacant } from '../vacancy.ts';
import { evaluateHazardResilience } from '../disasters.ts';
import { isNightlifeVenue, NIGHTLIFE_VENUE_DEFS } from '../nightlife.ts';
import { computeFlatTaxGoldPerTick, computeSplitTaxGoldPerTick } from '../macroFinance.ts';
import { refreshCivNatureReserve } from '../natureReserve.ts';
import { refreshCivSeaport } from '../seaport.ts';
import { refreshCivWaterfront } from '../waterfront.ts';
import {
  evaluateCivWorkforceAndDemographics,
  getCivActiveWorkforce,
  getCivEmployedWorkforce,
  syncCivCohortsToPopulation,
} from '../workforce.ts';
import { evaluateCivTourism, isFerryLineOperational } from '../tourism.ts';
import {
  MAX_TRAM_STOPS_PER_CIV,
  ORTHO_DIRS,
  PORTAL_PROBE_BUDGET,
  PORTAL_PROBE_NEAREST,
  buildStationNetworkEdges,
  chainStationNetworkEdges,
  clamp,
  endpointKey,
  findShortestGridPath,
  findTramPath,
  isBusRouteTilePassable,
  isRailTile,
  isRoadLike,
  nearestStationsByDistance,
  orderTramStopChains,
} from './roadNetworkHelpers.ts';
import {
  MAP_SIZE,
  type BorderEdgeConnection,
  type CityDistrict,
  type CityOrdinanceId,
  type Civilization,
  type Coord,
  type RushHourPhase,
  type StructureType,
  type Tile,
  type TransitLine,
  type TransitMode,
  type WorldContext,
} from '../../types.ts';
import type {
  CitySystemsOptions,
  CitySystemsReport,
  CivFactionTileScan,
  SectorBreakdownRow,
} from '../citySystems.ts';

export const TOTAL_TILES = MAP_SIZE * MAP_SIZE;
export const LAND_BIT_NAV_WATER = 4;
export const STOP_BUS = 1 << 0;
export const STOP_TOUR_BUS = 1 << 1;
export const STOP_TRANSFER = 1 << 2;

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


function addServedStationCoord(set: Set<number>, tiles: Tile[][], c: Coord): void {
  set.add(c.y * MAP_SIZE + c.x);
  const orig = tiles[c.y]?.[c.x]?.multiTileOrigin;
  if (orig) set.add(orig.y * MAP_SIZE + orig.x);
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
    case 'shophouse':
      return 4 * Math.max(1, level);
    case 'mixed_block':
      return 14 * Math.max(1, level);
    case 'mixed_tower':
      return 36 * Math.max(1, level);
    case 'dock':
    case 'ferry_terminal':
    case 'airdock':
      return 5 + level;
    case 'ferry_transit_hub':
      return 10 + level * 2;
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
    case 'transit_hub':
      return 11 + level * 2;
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
    case 'shophouse':
      return 3 + level;
    case 'mixed_block':
      return 6 + level * 1.5;
    case 'mixed_tower':
      return 12 + level * 3;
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


export interface RebuildTransitLinesState {
  ctx: WorldContext;
  tiles: Tile[][];
  reuseBufs: boolean;
  waterCompBuf: Int32Array;
  waterQBuf: Int32Array;
  modeMaskBuf: Uint8Array;
  civById: Map<number, Civilization>;
  transitLines: TransitLine[];
  ownedTiles: Tile[];
  borderHsrLinksByCiv: Map<number, number>;
  busTourismHubsByCiv: Map<number, Tile[]>;
  ferryTerminalsByCiv: Map<number, Tile[]>;
  freightDepotsByCiv: Map<number, Tile[]>;
  manualTourBusStopsByCiv: Map<number, Tile[]>;
  manualTramStopsByCiv: Map<number, Tile[]>;
  metroStationsByCiv: Map<number, Tile[]>;
  portalsByCiv: Set<number>;
  seaportsByCiv: Map<number, Tile[]>;
  themeParkEvalByCiv: Map<number, ThemeParkEvaluation>;
  tourBusDepotsByCiv: Map<number, Tile[]>;
  tourWaypointsByCiv: Map<
    number,
    Array<{ tile: Tile; bucket: 'gateway' | 'lodging' | 'sightseeing' | 'nightlife' | 'retail' | 'manual' }>
  >;
  trainStationsByCiv: Map<number, Tile[]>;
  transitDepotsByCiv: Map<number, Tile[]>;
  landBits: Uint8Array;
  lvBonusGrid: Float32Array;
  transitGrid: Float32Array;
  stopFlags: Uint8Array;
  prevStopFlags: Uint8Array;
  stampField: (
    cx: number,
    cy: number,
    radius: number,
    grid: Float32Array,
    peak: number,
    sourceCivId?: number | null
  ) => void;
  scaleStampRadius: (baseR: number, mult: number) => number;
  stationStampGeom: (t: Tile) => {
    cx: number;
    cy: number;
    sz: { w: number; h: number };
    lv: number;
    rMult: number;
    pMult: number;
    svcRadMult: number;
    svcPeakMult: number;
  };
}

export function rebuildTransitLinesPass(s: RebuildTransitLinesState): void {
  const {
    ctx,
    tiles,
    reuseBufs,
    civById,
    transitLines,
    ownedTiles,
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
  } = s;
  let { borderHsrLinksByCiv } = s;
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
                pt.structure === 'transit_hub' ||
                pt.structure === 'ferry_transit_hub' ||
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
                pt.structure === 'transit_hub' ||
                pt.structure === 'ferry_transit_hub' ||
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
      waterCompMap = reuseBufs ? (s.waterCompBuf.fill(0), s.waterCompBuf) : new Int32Array(TOTAL_TILES);
    }
    const existing = waterCompMap[seedIdx];
    if (existing !== 0) return existing;
    if ((landBits[seedIdx] & LAND_BIT_NAV_WATER) === 0) return 0;
    const cid = nextWaterCid++;
    waterCompMap[seedIdx] = cid;
    const q = reuseBufs ? s.waterQBuf : new Int32Array(TOTAL_TILES);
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
  const footprintWaterComps = (pt: Coord): number[] => {
    const out: number[] = [];
    const tile = tiles[pt.y]?.[pt.x];
    const ox = tile?.multiTileOrigin?.x ?? pt.x;
    const oy = tile?.multiTileOrigin?.y ?? pt.y;
    const base = tiles[oy]?.[ox] ?? tile;
    const sz = base ? getMultiTileSize(base) : { w: 1, h: 1 };
    for (let dy = 0; dy < sz.h; dy++) {
      for (let dx = 0; dx < sz.w; dx++) {
        const cx = ox + dx;
        const cy = oy + dy;
        if (cx < 0 || cy < 0 || cx >= MAP_SIZE || cy >= MAP_SIZE) continue;
        const selfC = ensureWaterCompAt(cy * MAP_SIZE + cx);
        if (selfC > 0 && !out.includes(selfC)) out.push(selfC);
        for (let d = 0; d < 4; d++) {
          const nx = cx + ORTHO_DIRS[d][0];
          const ny = cy + ORTHO_DIRS[d][1];
          if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
          const c = ensureWaterCompAt(ny * MAP_SIZE + nx);
          if (c > 0 && !out.includes(c)) out.push(c);
        }
      }
    }
    return out;
  };
  const sharesWaterComponent = (a: Coord, b: Coord): boolean => {
    const compsA = footprintWaterComps(a);
    if (compsA.length === 0) return false;
    const compsB = footprintWaterComps(b);
    for (let i = 0; i < compsB.length; i++) {
      if (compsA.includes(compsB[i])) return true;
    }
    return false;
  };
  const inStopFootprint = (pt: Coord, px: number, py: number): boolean => {
    const tile = tiles[pt.y]?.[pt.x];
    const ox = tile?.multiTileOrigin?.x ?? pt.x;
    const oy = tile?.multiTileOrigin?.y ?? pt.y;
    const base = tiles[oy]?.[ox] ?? tile;
    const sz = base ? getMultiTileSize(base) : { w: 1, h: 1 };
    return px >= ox && px < ox + sz.w && py >= oy && py < oy + sz.h;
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
          inStopFootprint(a, px, py) ||
          inStopFootprint(b, px, py) ||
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
              inStopFootprint(a, px, py) ||
              inStopFootprint(b, px, py) ||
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
        const gc =
          st.structure === 'grand_central' ||
          st.structure === 'grand_central_hall' ||
          st.structure === 'transit_hub';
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
  const modeMaskGrid = reuseBufs ? (s.modeMaskBuf.fill(0), s.modeMaskBuf) : new Uint8Array(TOTAL_TILES);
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
  s.borderHsrLinksByCiv = borderHsrLinksByCiv;
}

export interface AggregateCivReportsState {
  ctx: WorldContext;
  tiles: Tile[][];
  opts?: CitySystemsOptions;
  allowWearAndStock: boolean;
  reports: Map<number, CitySystemsReport>;
  transitLines: TransitLine[];
  civById: Map<number, Civilization>;
  districtById: Map<number, CityDistrict>;
  ownedTiles: Tile[];
  bareDepositTiles: Tile[];
  jobCheckTiles: Tile[];
  solverScanTiles: Tile[];
  unownedRailTiles: Tile[];
  seaportsByCiv: Map<number, Tile[]>;
  borderHsrLinksByCiv: Map<number, number>;
  campusEvalByCiv: Map<number, CampusEvaluation>;
  themeParkEvalByCiv: Map<number, ThemeParkEvaluation>;
  parkCapCountByCiv: Map<number, number>;
  rushHour: { id: RushHourPhase; label: string; icon: string; trafficMult: number };
  seasonMods: ReturnType<typeof getSeasonalModifiers>;
  nightMods: ReturnType<typeof getNightModifiers>;
  ORDINANCE_DEFS: Record<CityOrdinanceId, { id: CityOrdinanceId; label: string; baseUpkeep: number; perPopUpkeep: number; summary: string }>;
  createDefaultOrdinances: () => Record<CityOrdinanceId, boolean>;
  accumulateFactionTileScan: (scan: CivFactionTileScan, t: Tile) => void;
  finalizeFactionTileScan: (scan: CivFactionTileScan) => CivFactionTileScan;
}

export function aggregateCivReportsPass(s: AggregateCivReportsState): void {
  const {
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
  } = s;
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
        const zCatTile = getStructureZoneCategory(t.structure);
        if (d?.policies.freeTransitPass && (zCatTile === 'residential' || zCatTile === 'mixed')) {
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
      const zCatTile = getStructureZoneCategory(t.structure);
      if (t.districtId && t.elevation > 0 && (zCatTile === 'residential' || zCatTile === 'mixed' || t.structure === 'loft_apartments')) {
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
          ts === 'transit_hub' ||
          ts === 'gondola_station' ||
          ts === 'funicular_station' ||
          ts === 'ferry_terminal' ||
          ts === 'ferry_transit_hub'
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
          t.structure === 'shophouse' ||
          t.structure === 'mixed_block' ||
          t.structure === 'mixed_tower' ||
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
          const tDist = t.districtId != null ? districtById.get(t.districtId) : undefined;
          const cleanAirIndMult =
            tDist?.policies.cleanAirZone &&
            (zone === 'industrial' ||
              t.structure === 'factory' ||
              t.structure === 'forge' ||
              t.structure === 'steel_mill' ||
              t.structure === 'auto_plant' ||
              t.structure === 'titan_foundry')
              ? 0.9
              : 1.0;
          acc.goodsProduced +=
            goodsOutputOf(t.structure, t.level) * footprintMult * utilMult * nightIndMult * cleanAirIndMult;
        }
        acc.goodsDemanded += goodsDemandOf(t.structure, t.level) * footprintMult;
        const stc = t.structure;
        if (t.buildProgress >= 80 && t.powered) {
          const chainWt = Math.max(1, Math.round(footprintMult));
          if (stc === 'food_plant' || stc === 'brewery') acc.chainFood += 10 * chainWt;
          else if (stc === 'hunting_lodge') acc.chainFood += 5 * chainWt;
          else if (stc === 'farm' || stc === 'granary' || stc === 'orchard' || stc === 'vineyard') acc.chainFood += 4 * chainWt;
          else if (stc === 'fishery_cannery' || stc === 'cannery') acc.chainFood += 8 * chainWt;
          else if (stc === 'grand_bakery') acc.chainFood += 16 * chainWt;
          else if (stc === 'vertical_farm') acc.chainFood += 14 * chainWt;
          else if (stc === 'eco_arcology') acc.chainFood += ecoArcologyYield(ctx, t).foodUnits;
          else if (stc === 'furniture_mill' || stc === 'lumber_camp' || stc === 'sawmill') acc.chainTimber += 8 * chainWt;
          else if (stc === 'paper_mill') acc.chainTimber += 10 * chainWt;
          else if (stc === 'printing_press_works') acc.chainTimber += 16 * chainWt;
          else if (stc === 'ore_extractor') acc.chainSteelAuto += 8 * chainWt;
          else if (stc === 'steel_mill' || stc === 'auto_plant') acc.chainSteelAuto += 10 * chainWt;
          else if (stc === 'mega_gigafactory') {
            acc.chainSteelAuto += 14 * chainWt;
            acc.chainCleanTech += 10 * chainWt;
          }
          else if (stc === 'titan_foundry') acc.chainSteelAuto += 12 * chainWt;
          else if (stc === 'semiconductor_fab') acc.chainCleanTech += 12 * chainWt;
          else if (stc === 'electronics_plant' || stc === 'pharma_lab' || stc === 'data_center') {
            acc.chainCleanTech += 8 * chainWt;
          }
        }
      }

      if (zone === 'mixed') {
        acc.resCount++;
        acc.comCount++;
        acc.comJobs += jobs;
      } else if (zone === 'residential' || t.structure === 'loft_apartments' || t.structure === 'eco_arcology') {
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
    const jZone = getStructureZoneCategory(t.structure);
    if (t.missingUtility !== 'none' || (jZone !== 'residential' && jZone !== 'mixed')) continue;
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
      if (zone === 'residential' || zone === 'mixed') {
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
    const correctionsRep = stepCorrectionsTick(ctx, civ, acc.civOwnedTiles, Boolean(opts?.advanceNeighborhoodTick));
    evaluateCivTelecom(ctx, civ, acc.civOwnedTiles);
    evaluateCivEvacuation(ctx, civ, acc.civOwnedTiles);
    if (civ.techTreeEnabled) syncCivTechPoints(civ);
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
      (acc.landTileCount > 0 ? Math.round(acc.crimeSum / acc.landTileCount) : 0) +
        dealCrimeBump +
        (ordinances.nightlife_24h ? 7 : 0) +
        correctionsRep.recidivismCrimeDelta,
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
    const hasBorderFreightGateway = borderConnections.some(
      (b) => b.civId === civ.id && (b.kind === 'rail' || b.kind === 'highway' || b.kind === 'sea')
    );
    const ecoEval = evaluateBusinessEcosystem(tiles, civ, acc.civOwnedTiles, freight, {
      listShortages: civ.id === ctx.chosenCivId,
      depositCandidates: bareDepositTiles,
      hasBorderFreightGateway,
    });
    civ.businessEcosystem = ecoEval.report;
    civ.industryChains = evaluateModularIndustryClusters(ctx, civ, acc.civOwnedTiles);
    // Reserved coal is taken on the live world tick only: building, zoning and loading all re-run this pass.
    if (opts?.advanceNeighborhoodTick) {
      billReserveFeed(ctx, civ, ecoEval.report);
      billFuelAutoImports(ctx, civ, ecoEval.report);
    }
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
    const freightCoalMwBonus =
      (ecoEval.report.powerPlantsFueledByFreight ?? 0) * powerPlantCapacityMw(civ.era) * 0.06;
    const freightGasMwBonus =
      (ecoEval.report.gasPlantsFueledByFreight ?? 0) *
      (civ.era >= 3 ? 1000 : civ.era >= 2 ? 360 : 0) *
      0.08;
    const basePowerCapacity = Number(
      (
        (acc.powerPlants * powerPlantCapacityMw(civ.era) * coalPowerBonusMult(civ) +
          freightCoalMwBonus +
          freightGasMwBonus +
          acc.utilSourceMw) *
        utilBudgetMult
      ).toFixed(1)
    );
    // Grid batteries (src/sim/cleanTech/storage.ts): idempotent within one tick; MW released from storage rescues the
    // peak before brownouts are judged.
    const prevBorderPowerMw = importedBorderPowerMw(civ.neighborContracts);
    const storageMw = stepGridStorage(ctx, civ, basePowerCapacity + prevBorderPowerMw, powerDemand, solverScanTiles).servedMw;
    const peakReport = evaluateUtilityPeakCrises(ctx, civ, {
      basePowerCapacity: basePowerCapacity + prevBorderPowerMw + storageMw,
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
    const regPrices = computeRegionalPrices(
      (ctx as { worldSeed?: number }).worldSeed ?? 1,
      ctx.paceYear,
      ctx.totalTicks,
      ctx.season
    );
    const hasPortNow = (civ.seaport?.cargoQuays ?? 0) > 0 || (seaportsByCiv.get(civ.id)?.length ?? 0) > 0;
    const hasAirportNow = (civ.aviation?.operatingAirports ?? 0) > 0;
    const neighborContracts = evaluateNeighborContracts(
      borderConnections,
      civ,
      {
        goodsProduced: domesticGoodsProduced,
        goodsDemanded,
        poweredPct,
        wateredPct: acc.buildingsTotal > 0 ? Math.round((acc.wateredBuildings / acc.buildingsTotal) * 100) : 100,
        hasPort: hasPortNow,
        hasAirport: hasAirportNow,
      },
      regPrices
    );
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
    if (opts?.advanceNeighborhoodTick) {
      stepSeasonalTransitAutoBalance(ctx, civ);
    }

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
}
