/**
 * Dynamic Multi-Stage City Arcs ("World Events / Bids") for Isometropolis (Phase 3 B1).
 *
 * Allows sandbox cities to opt into multi-year civic storylines beyond standalone scenarios:
 *  1. `world_expo_games`  — World Expo & Summer Games Bid (Commemorative Plaza unlock + Tourism Boom)
 *  2. `waterfront_revival` — Historic Waterfront Revival (Permanent Waterfront Renaissance)
 *  3. `zero_carbon_grid`  — Zero-Carbon Grid Pact (Permanent Emissions & Sea-Level Mitigation)
 *
 * Pure deterministic simulation: zero `Math.random()`, reads only `totalTicks` & `paceYear`
 * (never the slow season-cycle `.year`/`.month`), uses soft-overflow Faith grants via
 * `grantFaithWithOverflow`, and degrades gracefully on legacy/malformed saves.
 */
import type {
  CityOrdinanceId,
  Civilization,
  StructureType,
  Tile,
  WorldContext,
} from '../../types.ts';
import { isMultiTilePrimary } from '../constants.ts';
import { getLatestCitySystemsReport, type CitySystemsReport } from '../citySystems.ts';
import { recordHistoryMarker } from '../history.ts';
import {
  grantFaithWithOverflowOnContext,
  type FaithGrantResult,
} from '../milestones.ts';
import { ACTIVE_SEQUESTRATION_SINKS } from '../seaLevel.ts';
import { massTransitModeSharePct } from '../trafficSolver.ts';
import { powerSourceCapacityMw } from '../utilities/power.ts';

// ---------------------------------------------------------------------------
// Public Types & Constants
// ---------------------------------------------------------------------------

export type CityArcId = 'world_expo_games' | 'waterfront_revival' | 'zero_carbon_grid';

export const CITY_ARC_ORDER: readonly CityArcId[] = [
  'world_expo_games',
  'waterfront_revival',
  'zero_carbon_grid',
] as const;

export const CITY_ARCS_STORE_VERSION = 1;

/** Pace years a failed (expired) arc remains on cooldown before a city can re-bid. */
export const ARC_FAILURE_COOLDOWN_YEARS = 3;

/** Pace years an abandoned arc remains on cooldown before a city can re-bid. */
export const ARC_ABANDON_COOLDOWN_YEARS = 2;

/** Permanent reward IDs unlocked by arcs. */
export const ARC_REWARD_COMMEMORATIVE_PLAZA = 'commemorative_plaza' as const;
export const ARC_REWARD_HARBOR_RENAISSANCE = 'harbor_renaissance_charter' as const;
export const ARC_REWARD_NET_ZERO_SEAL = 'net_zero_pact_seal' as const;

/** Permanent / timed bonus values granted by arc completions. */
export const WORLD_EXPO_TOURISM_BOOM_PCT = 45;
export const WORLD_EXPO_TOURISM_BOOM_YEARS = 4;
export const WATERFRONT_RENAISSANCE_TOURISM_PCT = 25;
export const WATERFRONT_RENAISSANCE_LAND_VALUE = 12;
export const ZERO_CARBON_EMISSIONS_REDUCTION_PCT = 20;
export const ZERO_CARBON_SEA_LEVEL_MITIGATION_PCT = 15;

export interface CityArcStageObjective {
  id: string;
  label: string;
  currentText: string;
  targetText: string;
  met: boolean;
  progressPct: number;
}

export interface CityArcStageDef {
  id: string;
  title: string;
  summary: string;
  /** Consecutive ticks all core objectives must hold to clear this stage (default 1). */
  sustainTicks?: number;
}

export interface CityArcRewardDef {
  gold: number;
  lore: number;
  faith: number;
  tourismBoomYears?: number;
  unlocks: readonly string[];
  bonusSummary: string;
}

export interface CityArcDef {
  id: CityArcId;
  title: string;
  shortTitle: string;
  icon: string;
  tagline: string;
  description: string;
  durationYears: number;
  minEra: 1 | 2 | 3;
  minPopulation: number;
  requiresCoastline?: boolean;
  stages: readonly [CityArcStageDef, CityArcStageDef];
  rewards: CityArcRewardDef;
}

export type CityArcStatus = 'active' | 'completed' | 'failed' | 'abandoned';

export interface CityArcState {
  arcId: CityArcId;
  civId: number;
  stageIndex: number;
  status: CityArcStatus;
  startedTick: number;
  startedPaceYear: number;
  deadlineTick: number;
  deadlinePaceYear: number;
  stageSustainTicks: number;
  objectives: CityArcStageObjective[];
  failReason?: string;
}

export interface CityArcCompletedRecord {
  arcId: CityArcId;
  civId: number;
  completedTick: number;
  completedPaceYear: number;
}

export interface CityArcLastOutcome {
  arcId: CityArcId;
  status: 'completed' | 'failed' | 'abandoned';
  paceYear: number;
  tick: number;
  message: string;
}

export interface CityArcsStore {
  version: number;
  activeArc: CityArcState | null;
  completedArcIds: CityArcId[];
  completedRecords: CityArcCompletedRecord[];
  cooldownUntilPaceYear: Partial<Record<CityArcId, number>>;
  unlockedRewards: string[];
  /** World tick until which the World Expo multi-year tourism boom buff stays active (0 if inactive). */
  tourismBoomUntilTick: number;
  lastOutcome?: CityArcLastOutcome | null;
}

export type CityArcAvailabilityStatus =
  | 'available'
  | 'active'
  | 'completed'
  | 'cooldown'
  | 'locked';

export interface CityArcAvailability {
  def: CityArcDef;
  status: CityArcAvailabilityStatus;
  canStart: boolean;
  reason: string | null;
  cooldownRemainingYears: number;
  completedPaceYear: number | null;
}

export interface StartCityArcResult {
  ok: boolean;
  arc?: CityArcState;
  message: string;
}

export interface AbandonCityArcResult {
  ok: boolean;
  arcId?: CityArcId;
  cooldownUntilPaceYear?: number;
  message: string;
}

export interface StepCityArcsResult {
  status: 'idle' | 'in_progress' | 'stage_advanced' | 'completed' | 'failed';
  arcId?: CityArcId;
  stageIndex?: number;
  stageAdvanced: boolean;
  completed: boolean;
  failed: boolean;
  failReason?: string;
  faithGrant?: FaithGrantResult;
  message?: string;
}

export interface ActiveArcBonuses {
  tourismBoomActive: boolean;
  tourismBoomRemainingTicks: number;
  tourismBonusPct: number;
  tourismMult: number;
  waterfrontLandValueBonus: number;
  waterfrontTourismBonusPct: number;
  emissionsReductionPct: number;
  seaLevelMitigationPct: number;
  unlockedRewards: readonly string[];
  hasCommemorativePlazaUnlock: boolean;
}

// ---------------------------------------------------------------------------
// Arc Definitions
// ---------------------------------------------------------------------------

export const CITY_ARC_DEFS: Record<CityArcId, CityArcDef> = {
  world_expo_games: {
    id: 'world_expo_games',
    title: 'World Expo & Summer Games Bid',
    shortTitle: 'World Expo Bid',
    icon: '🏟️',
    tagline: 'Win the global spotlight with flagship venues, hospitality, and air-rail gateways.',
    description:
      'Prepare your metropolis to host the World Expo & Summer Games. Assemble championship venues, luxury hotels, and international transit before the committee deadline.',
    durationYears: 10,
    minEra: 2,
    minPopulation: 120,
    stages: [
      {
        id: 'bid_preparation',
        title: 'Stage 1: Bid Preparation',
        summary: 'Establish flagship venues, premier hospitality, and mass transit readiness.',
        sustainTicks: 1,
      },
      {
        id: 'global_gateway',
        title: 'Stage 2: Global Gateway',
        summary: 'Open an Airport and deliver high transit ridership and cultural appeal before the Games.',
        sustainTicks: 1,
      },
    ],
    rewards: {
      gold: 4500,
      lore: 350,
      faith: 250,
      tourismBoomYears: WORLD_EXPO_TOURISM_BOOM_YEARS,
      unlocks: [ARC_REWARD_COMMEMORATIVE_PLAZA],
      bonusSummary:
        `+${WORLD_EXPO_TOURISM_BOOM_PCT}% Tourism Boom (${WORLD_EXPO_TOURISM_BOOM_YEARS} yrs), +4,500🪙, +350 Lore, +250 Faith (overflow), & unlocks Commemorative Plaza.`,
    },
  },
  waterfront_revival: {
    id: 'waterfront_revival',
    title: 'Historic Waterfront Revival',
    shortTitle: 'Waterfront Revival',
    icon: '⚓',
    tagline: 'Transform industrial docks into a clean, vibrant coastal promenade.',
    description:
      'Scrub shoreline pollution, build civic quays and coastal parks, then sustain a thriving high-value harbor renaissance.',
    durationYears: 8,
    minEra: 2,
    minPopulation: 80,
    requiresCoastline: true,
    stages: [
      {
        id: 'shoreline_renewal',
        title: 'Stage 1: Shoreline Renewal',
        summary: 'Clean waterfront pollution and build quays, promenades or terminals alongside coastal parks.',
        sustainTicks: 1,
      },
      {
        id: 'harbor_renaissance',
        title: 'Stage 2: Harbor Renaissance',
        summary: 'Sustain high waterfront land value and coastal tourism through the festival season.',
        sustainTicks: 3,
      },
    ],
    rewards: {
      gold: 3500,
      lore: 200,
      faith: 200,
      unlocks: [ARC_REWARD_HARBOR_RENAISSANCE],
      bonusSummary:
        `Permanent +${WATERFRONT_RENAISSANCE_TOURISM_PCT}% Waterfront Tourism & +${WATERFRONT_RENAISSANCE_LAND_VALUE} Coastal Land Value, +3,500🪙, +200 Lore, +200 Faith (overflow).`,
    },
  },
  zero_carbon_grid: {
    id: 'zero_carbon_grid',
    title: 'Zero-Carbon Grid Pact',
    shortTitle: 'Zero-Carbon Pact',
    icon: '🌿',
    tagline: 'Lead the clean-energy transition to a net-zero, fully powered metropolis.',
    description:
      'Shift generation to wind, solar, hydro, and nuclear power, enact green policies, and cut per-capita emissions while maintaining near-total grid reliability.',
    durationYears: 10,
    minEra: 2,
    minPopulation: 100,
    stages: [
      {
        id: 'clean_transition',
        title: 'Stage 1: Clean Transition',
        summary: 'Reach ≥75% clean-power generation share and enact green ordinances and transit.',
        sustainTicks: 1,
      },
      {
        id: 'net_zero_metropolis',
        title: 'Stage 2: Net-Zero Metropolis',
        summary: 'Cut net carbon emissions per 100 citizens to ≤0.5 while keeping power coverage ≥95%.',
        sustainTicks: 1,
      },
    ],
    rewards: {
      gold: 4000,
      lore: 450,
      faith: 250,
      unlocks: [ARC_REWARD_NET_ZERO_SEAL],
      bonusSummary:
        `Permanent -${ZERO_CARBON_EMISSIONS_REDUCTION_PCT}% Carbon Emissions & -${ZERO_CARBON_SEA_LEVEL_MITIGATION_PCT}% Sea-Level Rise, +4,000🪙, +450 Lore, +250 Faith (overflow).`,
    },
  },
};

// ---------------------------------------------------------------------------
// Structure & Ordinance Classifications
// ---------------------------------------------------------------------------

const VALID_ARC_IDS: ReadonlySet<string> = new Set(CITY_ARC_ORDER);

const EXPO_VENUE_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'stadium',
  'arena',
]);

const EXPO_HOSPITALITY_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'grand_hotel',
  'beach_resort',
]);

const EXPO_AIRPORT_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'regional_airport',
  'international_airport',
]);

const WATERFRONT_GATEWAY_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'quay',
  'shore_boardwalk',
  'arcade_pier',
  'ferry_terminal',
  'ferry_transit_hub',
  'cruise_terminal',
  'cruise_pier',
  'water_taxi_stop',
]);

const WATERFRONT_PARK_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'park',
  'botanical_dome',
  'nature_boardwalk',
  'shore_boardwalk',
  'beach_resort',
  'coastal_aquarium',
  'reserve_lodge',
]);

const WATERFRONT_STRUCTURE_SET: ReadonlySet<StructureType> = new Set([
  ...WATERFRONT_GATEWAY_STRUCTURES,
  'dock',
  'marina_berth',
  'yacht_club',
  'coastal_aquarium',
  'beach_resort',
  'seawall',
  'poseidon_harbor',
]);

/** Clean zero-carbon power generators (wind, solar, hydro, nuclear, clean-tech). */
const CLEAN_POWER_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'wind_turbine',
  'offshore_wind',
  'solar_farm',
  'heliostat_tower',
  'nuclear_plant',
  'flood_dam',
  'hydro_dam',
  'eco_arcology',
  'solar_colossus',
]);

/** Fossil fuel power generators (coal/oil thermal & natural gas). */
const FOSSIL_POWER_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'power_plant',
  'gas_plant',
]);

/** Nominal MW fallback when evaluating clean-vs-fossil share on minimal/uninitialized tiles. */
const NOMINAL_POWER_MW: Readonly<Partial<Record<StructureType, number>>> = {
  wind_turbine: 80,
  offshore_wind: 100,
  solar_farm: 900,
  heliostat_tower: 1400,
  nuclear_plant: 3200,
  flood_dam: 400,
  hydro_dam: 950,
  eco_arcology: 250,
  solar_colossus: 1200,
  power_plant: 450,
  gas_plant: 600,
};

const FOSSIL_EMITTERS_FALLBACK: Readonly<Partial<Record<StructureType, number>>> = {
  power_plant: 1.8,
  gas_plant: 0.7,
  coal_mine: 0.8,
  oil_derrick: 0.7,
  refinery: 1.1,
  factory: 0.55,
  steel_mill: 0.9,
  incinerator: 0.45,
};

const GREEN_ORDINANCE_IDS: readonly CityOrdinanceId[] = [
  'clean_air',
  'zero_waste',
  'green_roof_mandate',
  'transit_subsidy',
  'congestion_pricing',
];

const NON_BUILDING_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'none',
  'road',
  'bridge',
  'drawbridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'canal_footbridge',
  'wall',
  'gate',
  'ruins',
  'roundabout',
  'highway_ramp',
  'highway_interchange',
  'pedestrian_street',
  'quay',
  'seawall',
]);

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function finite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function nonNegInt(v: unknown, fallback = 0): number {
  return Math.max(0, Math.floor(finite(v, fallback)));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function round1(v: number): number {
  const r = Math.round(finite(v, 0) * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function round2(v: number): number {
  const r = Math.round(finite(v, 0) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function getPaceYear(state: Pick<WorldContext, 'paceYear'>): number {
  return Math.max(1, Math.floor(finite(state.paceYear, 1)));
}

function getPaceYearTicks(state: Partial<Pick<WorldContext, 'paceYearTicks'>>): number {
  return Math.max(12, Math.floor(finite(state.paceYearTicks, 96)));
}

function getPlayerCiv(
  state: Pick<WorldContext, 'civs' | 'chosenCivId' | 'getCiv'>,
  civId?: number
): Civilization | undefined {
  const targetId = civId ?? state.chosenCivId;
  return state.getCiv?.(targetId) ?? state.civs.find((c) => c.id === targetId);
}

function isWaterTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return t.terrain === 'water' || t.terrain === 'deep_water' || t.structure === 'canal';
}

function hasWaterWithinRadius(tiles: Tile[][], x: number, y: number, radius: number): boolean {
  const h = tiles.length;
  for (let dy = -radius; dy <= radius; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= h) continue;
    const row = tiles[ny];
    if (!row) continue;
    const w = row.length;
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= w) continue;
      if (isWaterTile(row[nx])) return true;
    }
  }
  return false;
}

function mapHasCoastline(tiles: Tile[][], civId: number): boolean {
  const h = tiles.length;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    const w = row.length;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t) continue;
      if (isWaterTile(t)) return true;
      if (t.ownerCivId === civId && WATERFRONT_STRUCTURE_SET.has(t.structure)) return true;
    }
  }
  return false;
}

interface ArcCityMetrics {
  stadiumOrArenaCount: number;
  hospitalityCount: number;
  airportCount: number;
  transitLinesCount: number;
  totalTransitRiders: number;
  transitPct: number;
  culturalAppealScore: number;
  visitorsTotal: number;
  waterfrontTileCount: number;
  avgWaterfrontPollution: number;
  avgWaterfrontLandValue: number;
  waterfrontGatewayCount: number;
  coastalParkCount: number;
  waterfrontLeisureScore: number;
  cleanPowerCount: number;
  fossilPowerCount: number;
  cleanPowerSharePct: number;
  greenPoliciesCount: number;
  greenTransitCount: number;
  netCarbonPerTick: number;
  carbonPer100Pop: number;
  poweredPct: number;
}

function safePowerCapacityMw(state: WorldContext, civ: Civilization, tile: Tile): number {
  try {
    const mw = powerSourceCapacityMw(state, civ, tile);
    if (Number.isFinite(mw) && mw > 0) return mw;
  } catch {
    // Fall back to nominal rating if minimal test fixtures omit utility context fields.
  }
  return NOMINAL_POWER_MW[tile.structure] ?? 100;
}

function gatherArcCityMetrics(state: WorldContext, civ: Civilization): ArcCityMetrics {
  const tiles = state.tiles ?? [];
  const h = tiles.length;
  const sys: CitySystemsReport | undefined = getLatestCitySystemsReport(state, civ.id);

  let stadiumOrArenaCount = 0;
  let hospitalityCount = 0;
  let airportCount = 0;
  let waterfrontTileCount = 0;
  let waterfrontPollutionSum = 0;
  let waterfrontLandValueSum = 0;
  let waterfrontGatewayCount = 0;
  let coastalParkCount = 0;

  let cleanPowerCount = 0;
  let fossilPowerCount = 0;
  let cleanPowerMw = 0;
  let fossilPowerMw = 0;

  let fallbackGrossCarbon = 0;
  let fallbackSequestration = 0;
  let buildingsTotal = 0;
  let buildingsPowered = 0;

  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    const w = row.length;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civ.id) continue;

      const isDry = t.terrain !== 'water' && t.terrain !== 'deep_water';
      const adjacentWater = isDry && hasWaterWithinRadius(tiles, x, y, 1);
      const isWaterfrontTile = adjacentWater || WATERFRONT_STRUCTURE_SET.has(t.structure);
      if (isWaterfrontTile) {
        waterfrontTileCount++;
        waterfrontPollutionSum += Math.max(0, finite(t.pollution, 0));
        waterfrontLandValueSum += Math.max(0, finite(t.landValue, 0));
      }

      if (t.terrain === 'forest') {
        fallbackSequestration += 0.025;
      }

      if (t.structure === 'none' || !isMultiTilePrimary(t)) continue;

      const finished = finite(t.buildProgress, 100) >= 100;
      if (!finished) continue;

      if (!NON_BUILDING_STRUCTURES.has(t.structure)) {
        buildingsTotal++;
        if (t.powered) buildingsPowered++;
      }

      const st = t.structure;
      if (EXPO_VENUE_STRUCTURES.has(st)) stadiumOrArenaCount++;
      if (EXPO_HOSPITALITY_STRUCTURES.has(st)) hospitalityCount++;
      if (EXPO_AIRPORT_STRUCTURES.has(st)) airportCount++;
      if (WATERFRONT_GATEWAY_STRUCTURES.has(st)) waterfrontGatewayCount++;
      if (WATERFRONT_PARK_STRUCTURES.has(st) && hasWaterWithinRadius(tiles, x, y, 3)) {
        coastalParkCount++;
      }

      if (CLEAN_POWER_STRUCTURES.has(st)) {
        cleanPowerCount++;
        cleanPowerMw += safePowerCapacityMw(state, civ, t);
      } else if (FOSSIL_POWER_STRUCTURES.has(st)) {
        fossilPowerCount++;
        fossilPowerMw += safePowerCapacityMw(state, civ, t);
      }

      const emit = FOSSIL_EMITTERS_FALLBACK[st];
      if (emit) fallbackGrossCarbon += emit;
      const sink = ACTIVE_SEQUESTRATION_SINKS[st];
      if (sink) fallbackSequestration += sink;
    }
  }

  // Transit lines & ridership
  const civTransitLines = (state.transitLines ?? []).filter((l) => l.civId === civ.id);
  const civAerialLines = (state.aerialLines ?? []).filter((l) => l.ownerCivId === civ.id);
  const transitLinesCount = civTransitLines.length + civAerialLines.length;
  let totalTransitRiders = 0;
  for (let i = 0; i < civTransitLines.length; i++) {
    const l = civTransitLines[i];
    totalTransitRiders += Math.max(0, finite(l.riders, 0), finite(l.tripRiders, 0));
  }
  for (let i = 0; i < civAerialLines.length; i++) {
    totalTransitRiders += Math.max(0, finite(civAerialLines[i].riders, 0));
  }

  const commuteStats = civ.commuteStats ?? state.commuteStatsByCiv?.get(civ.id);
  const massTransitShare = commuteStats ? Math.round(massTransitModeSharePct(commuteStats.modeSplitPct)) : 0;
  const transitPct = Math.max(
    0,
    Math.round(Math.max(finite(sys?.transitPct, 0), massTransitShare))
  );

  // Tourism & Waterfront reports
  const tourism = civ.tourism ?? sys?.tourism;
  const visitorsTotal = Math.max(0, Math.round(finite(tourism?.visitorsTotal, 0)));
  const culturalAppealScore = Math.max(0, Math.round(finite(tourism?.culturalAppealScore, 0)));
  const waterfrontLeisureScore = Math.max(0, Math.round(finite(civ.waterfront?.leisureScore, 0)));

  const avgWaterfrontPollution =
    waterfrontTileCount > 0
      ? round1(waterfrontPollutionSum / waterfrontTileCount)
      : round1(finite(sys?.avgPollution, 0));
  const avgWaterfrontLandValue =
    waterfrontTileCount > 0
      ? round1(waterfrontLandValueSum / waterfrontTileCount)
      : round1(finite(sys?.avgLandValue, 0));

  // Clean power share
  const totalMw = cleanPowerMw + fossilPowerMw;
  const totalPlants = cleanPowerCount + fossilPowerCount;
  const cleanPowerSharePct =
    totalMw > 0
      ? Math.round((cleanPowerMw / totalMw) * 100)
      : totalPlants > 0
        ? Math.round((cleanPowerCount / totalPlants) * 100)
        : 0;

  // Green ordinances & district eco policies
  let greenPoliciesCount = 0;
  for (let i = 0; i < GREEN_ORDINANCE_IDS.length; i++) {
    if (civ.ordinances?.[GREEN_ORDINANCE_IDS[i]]) greenPoliciesCount++;
  }
  for (let i = 0; i < (state.districts ?? []).length; i++) {
    const d = state.districts[i];
    if (d.civId !== civ.id) continue;
    if (d.policies?.ecoDistrict || d.policies?.freeTransitPass) greenPoliciesCount++;
  }

  // Green transit (rail/metro/tram/gondola/ferry/bus lines or bike network)
  const bikeLanes = Math.max(0, finite(civ.bikeLaneTiles, 0));
  const bikeDocks = Math.max(0, finite(civ.bikeShareDocks, 0));
  const greenTransitCount =
    transitLinesCount + (bikeLanes >= 4 ? 1 : 0) + (bikeDocks >= 1 ? 1 : 0);

  // Net carbon emissions & per-100-capita metric
  const reportedCarbon = state.seaLevelReport?.byCiv?.[civ.id]?.netCarbonPerTick;
  const netCarbonPerTick = round2(
    typeof reportedCarbon === 'number' && Number.isFinite(reportedCarbon)
      ? reportedCarbon
      : Math.max(0, fallbackGrossCarbon - fallbackSequestration)
  );
  const pop = Math.max(1, finite(civ.population, 0));
  const carbonPer100Pop = round2(Math.max(0, netCarbonPerTick) / (pop / 100));

  // Power coverage
  const poweredPct =
    sys && Number.isFinite(sys.poweredPct)
      ? Math.round(clamp(sys.poweredPct, 0, 100))
      : buildingsTotal > 0
        ? Math.round((buildingsPowered / buildingsTotal) * 100)
        : cleanPowerCount + fossilPowerCount > 0
          ? 100
          : 0;

  return {
    stadiumOrArenaCount,
    hospitalityCount,
    airportCount,
    transitLinesCount,
    totalTransitRiders: Math.round(totalTransitRiders),
    transitPct,
    culturalAppealScore,
    visitorsTotal,
    waterfrontTileCount,
    avgWaterfrontPollution,
    avgWaterfrontLandValue,
    waterfrontGatewayCount,
    coastalParkCount,
    waterfrontLeisureScore,
    cleanPowerCount,
    fossilPowerCount,
    cleanPowerSharePct,
    greenPoliciesCount,
    greenTransitCount,
    netCarbonPerTick,
    carbonPer100Pop,
    poweredPct,
  };
}

function atLeastObj(
  id: string,
  label: string,
  current: number,
  target: number,
  suffix = ''
): CityArcStageObjective {
  const met = current >= target;
  const progressPct =
    target <= 0 ? 100 : clamp(Math.round((Math.max(0, current) / target) * 100), 0, 100);
  return {
    id,
    label,
    currentText: `${round1(current)}${suffix}`,
    targetText: `${target}${suffix}`,
    met,
    progressPct,
  };
}

function atMostObj(
  id: string,
  label: string,
  current: number,
  target: number,
  suffix = '',
  hasValidBase = true
): CityArcStageObjective {
  const met = hasValidBase && current <= target;
  const progressPct = !hasValidBase
    ? 0
    : met
      ? 100
      : clamp(
          Math.round((Math.max(0.01, target) / Math.max(current, target + 0.01)) * 100),
          5,
          99
        );
  return {
    id,
    label,
    currentText: hasValidBase ? `${round2(current)}${suffix}` : 'No coastline',
    targetText: `≤${target}${suffix}`,
    met,
    progressPct,
  };
}

function evaluateCoreStageObjectives(
  arcId: CityArcId,
  stageIndex: number,
  m: ArcCityMetrics
): CityArcStageObjective[] {
  if (arcId === 'world_expo_games') {
    if (stageIndex === 0) {
      const transitMet = m.transitLinesCount >= 2 || m.transitPct >= 20;
      const transitPctProgress = clamp(
        Math.max(
          Math.round((m.transitLinesCount / 2) * 100),
          Math.round((m.transitPct / 20) * 100)
        ),
        0,
        100
      );
      return [
        atLeastObj('expo_venue', 'Stadium or Arena', m.stadiumOrArenaCount, 1),
        atLeastObj('expo_hospitality', 'Grand Hotel or Beach Resort', m.hospitalityCount, 1),
        {
          id: 'expo_transit_prep',
          label: 'Transit Lines or Coverage',
          currentText: `${m.transitLinesCount} lines (${m.transitPct}%)`,
          targetText: '2+ lines or 20%+',
          met: transitMet,
          progressPct: transitMet ? 100 : transitPctProgress,
        },
      ];
    }
    const ridershipMet = m.totalTransitRiders >= 120 || m.transitPct >= 30;
    const ridershipProg = clamp(
      Math.max(
        Math.round((m.totalTransitRiders / 120) * 100),
        Math.round((m.transitPct / 30) * 100)
      ),
      0,
      100
    );
    const appealMet = m.culturalAppealScore >= 40 || m.visitorsTotal >= 80;
    const appealProg = clamp(
      Math.max(
        Math.round((m.culturalAppealScore / 40) * 100),
        Math.round((m.visitorsTotal / 80) * 100)
      ),
      0,
      100
    );
    return [
      atLeastObj('expo_airport', 'Regional or International Airport', m.airportCount, 1),
      {
        id: 'expo_ridership',
        label: 'High Transit Ridership',
        currentText: `${m.totalTransitRiders} riders (${m.transitPct}%)`,
        targetText: '120+ riders or 30%+',
        met: ridershipMet,
        progressPct: ridershipMet ? 100 : ridershipProg,
      },
      {
        id: 'expo_appeal',
        label: 'Global Appeal & Tourism',
        currentText: `Appeal ${m.culturalAppealScore} (${m.visitorsTotal} vis)`,
        targetText: 'Appeal 40+ or 80+ vis',
        met: appealMet,
        progressPct: appealMet ? 100 : appealProg,
      },
    ];
  }

  if (arcId === 'waterfront_revival') {
    if (stageIndex === 0) {
      return [
        atMostObj(
          'wf_clean_shore',
          'Clean Waterfront Pollution',
          m.avgWaterfrontPollution,
          18,
          ' smog',
          m.waterfrontTileCount > 0
        ),
        atLeastObj(
          'wf_gateway',
          'Quay, Promenade, Ferry, or Cruise Terminal',
          m.waterfrontGatewayCount,
          1
        ),
        atLeastObj('wf_coastal_parks', 'Coastal Parks & Boardwalks', m.coastalParkCount, 2),
      ];
    }
    const tourismMet =
      m.visitorsTotal >= 60 || m.waterfrontLeisureScore >= 35 || m.culturalAppealScore >= 35;
    const tourismProg = clamp(
      Math.max(
        Math.round((m.visitorsTotal / 60) * 100),
        Math.round((m.waterfrontLeisureScore / 35) * 100),
        Math.round((m.culturalAppealScore / 35) * 100)
      ),
      0,
      100
    );
    return [
      atLeastObj(
        'wf_land_value',
        'Waterfront Land Value',
        m.waterfrontTileCount > 0 ? m.avgWaterfrontLandValue : 0,
        60
      ),
      {
        id: 'wf_tourism',
        label: 'Coastal Tourism & Leisure',
        currentText: `${m.visitorsTotal} vis (Leisure ${m.waterfrontLeisureScore})`,
        targetText: '60+ vis or Leisure 35+',
        met: tourismMet,
        progressPct: tourismMet ? 100 : tourismProg,
      },
    ];
  }

  // zero_carbon_grid
  if (stageIndex === 0) {
    const cleanShareMet = m.cleanPowerCount >= 1 && m.cleanPowerSharePct >= 75;
    return [
      {
        id: 'zc_clean_share',
        label: 'Clean Power Generation Share',
        currentText: `${m.cleanPowerSharePct}% (${m.cleanPowerCount} clean)`,
        targetText: '≥75% clean',
        met: cleanShareMet,
        progressPct:
          m.cleanPowerCount === 0 ? 0 : clamp(Math.round((m.cleanPowerSharePct / 75) * 100), 0, 100),
      },
      atLeastObj('zc_green_ordinances', 'Green Ordinances or Eco-Districts', m.greenPoliciesCount, 1),
      atLeastObj('zc_green_transit', 'Green Transit Lines or Bike Network', m.greenTransitCount, 1),
    ];
  }

  return [
    atMostObj('zc_carbon_cap', 'Net Carbon per 100 Citizens', m.carbonPer100Pop, 0.5, ' CO₂'),
    atLeastObj('zc_power_reliability', 'Grid Power Coverage', m.poweredPct, 95, '%'),
  ];
}

function withSustainObjective(
  arcId: CityArcId,
  stageDef: CityArcStageDef,
  core: CityArcStageObjective[],
  sustainTicks: number
): CityArcStageObjective[] {
  const req = Math.max(1, stageDef.sustainTicks ?? 1);
  if (req <= 1) return core;
  return [
    ...core,
    atLeastObj(
      `${arcId}_sustain`,
      'Sustain Stage Targets',
      Math.min(req, sustainTicks),
      req,
      ' ticks'
    ),
  ];
}

interface FaithOverflowHost {
  grantFaithWithOverflow?: (amount: number, reason?: string) => FaithGrantResult;
}

function grantArcFaith(
  state: WorldContext,
  civ: Civilization,
  amount: number,
  reason: string
): FaithGrantResult {
  if (!Number.isFinite(amount) || amount <= 0 || civ.id !== state.chosenCivId) {
    return { addedToPool: 0, overflowGranted: 0, totalGranted: 0 };
  }
  const host = state as WorldContext & FaithOverflowHost;
  if (typeof host.grantFaithWithOverflow === 'function') {
    return host.grantFaithWithOverflow(amount, reason);
  }
  return grantFaithWithOverflowOnContext(state, amount);
}

// ---------------------------------------------------------------------------
// Public Store Lifecycle & State Machine
// ---------------------------------------------------------------------------

/** Creates a clean default `CityArcsStore` (safe for fresh worlds & legacy save fallback). */
export function createDefaultCityArcsStore(): CityArcsStore {
  return {
    version: CITY_ARCS_STORE_VERSION,
    activeArc: null,
    completedArcIds: [],
    completedRecords: [],
    cooldownUntilPaceYear: {},
    unlockedRewards: [],
    tourismBoomUntilTick: 0,
    lastOutcome: null,
  };
}

/**
 * Lists all 3 City Arcs with live eligibility, cooldown, and completion status for the player's city.
 */
export function listAvailableCityArcs(
  state: WorldContext,
  store: CityArcsStore
): CityArcAvailability[] {
  const civ = getPlayerCiv(state);
  const paceYear = getPaceYear(state);
  const hasCoast = civ ? mapHasCoastline(state.tiles ?? [], civ.id) : false;

  return CITY_ARC_ORDER.map((arcId) => {
    const def = CITY_ARC_DEFS[arcId];
    const completedRec = store.completedRecords.find((r) => r.arcId === arcId);
    if (store.completedArcIds.includes(arcId)) {
      return {
        def,
        status: 'completed',
        canStart: false,
        reason: 'Already completed',
        cooldownRemainingYears: 0,
        completedPaceYear: completedRec?.completedPaceYear ?? null,
      };
    }

    if (store.activeArc && store.activeArc.status === 'active') {
      if (store.activeArc.arcId === arcId) {
        return {
          def,
          status: 'active',
          canStart: false,
          reason: 'Currently in progress',
          cooldownRemainingYears: 0,
          completedPaceYear: null,
        };
      }
      return {
        def,
        status: 'locked',
        canStart: false,
        reason: `Finish or abandon "${CITY_ARC_DEFS[store.activeArc.arcId].shortTitle}" first`,
        cooldownRemainingYears: 0,
        completedPaceYear: null,
      };
    }

    const cooldownUntil = nonNegInt(store.cooldownUntilPaceYear?.[arcId], 0);
    if (cooldownUntil > paceYear) {
      const rem = cooldownUntil - paceYear;
      return {
        def,
        status: 'cooldown',
        canStart: false,
        reason: `Cooldown: retry in Year ${cooldownUntil} (${rem} pace yr${rem === 1 ? '' : 's'})`,
        cooldownRemainingYears: rem,
        completedPaceYear: null,
      };
    }

    if (!civ || !civ.isAlive) {
      return {
        def,
        status: 'locked',
        canStart: false,
        reason: 'No active city selected',
        cooldownRemainingYears: 0,
        completedPaceYear: null,
      };
    }

    if (!state.infiniteMana) {
      if (civ.era < def.minEra) {
        return {
          def,
          status: 'locked',
          canStart: false,
          reason: `Requires Age ${def.minEra} (currently Age ${civ.era})`,
          cooldownRemainingYears: 0,
          completedPaceYear: null,
        };
      }
      if (civ.population < def.minPopulation) {
        return {
          def,
          status: 'locked',
          canStart: false,
          reason: `Requires ${def.minPopulation.toLocaleString()} population (have ${Math.floor(civ.population).toLocaleString()})`,
          cooldownRemainingYears: 0,
          completedPaceYear: null,
        };
      }
    }

    if (def.requiresCoastline && !hasCoast) {
      return {
        def,
        status: 'locked',
        canStart: false,
        reason: 'Requires coastal water or a waterfront structure',
        cooldownRemainingYears: 0,
        completedPaceYear: null,
      };
    }

    return {
      def,
      status: 'available',
      canStart: true,
      reason: null,
      cooldownRemainingYears: 0,
      completedPaceYear: null,
    };
  });
}

/**
 * Starts a multi-stage City Arc for the player's city, enforcing single-active-arc,
 * completion, cooldown, and eligibility rules.
 */
export function startCityArc(
  state: WorldContext,
  store: CityArcsStore,
  arcId: CityArcId
): StartCityArcResult {
  if (!VALID_ARC_IDS.has(arcId)) {
    return { ok: false, message: `Unknown City Arc "${String(arcId)}".` };
  }

  const avail = listAvailableCityArcs(state, store).find((a) => a.def.id === arcId);
  if (!avail || !avail.canStart) {
    return { ok: false, message: avail?.reason ?? 'City Arc is not currently available.' };
  }

  const civ = getPlayerCiv(state);
  if (!civ || !civ.isAlive) {
    return { ok: false, message: 'No active city selected.' };
  }

  const def = CITY_ARC_DEFS[arcId];
  const paceYear = getPaceYear(state);
  const paceYearTicks = getPaceYearTicks(state);
  const startedTick = nonNegInt(state.totalTicks, 0);
  const deadlinePaceYear = paceYear + def.durationYears;
  const deadlineTick = startedTick + def.durationYears * paceYearTicks;

  const metrics = gatherArcCityMetrics(state, civ);
  const stageDef = def.stages[0];
  const coreObjectives = evaluateCoreStageObjectives(arcId, 0, metrics);
  const objectives = withSustainObjective(arcId, stageDef, coreObjectives, 0);

  const activeArc: CityArcState = {
    arcId,
    civId: civ.id,
    stageIndex: 0,
    status: 'active',
    startedTick,
    startedPaceYear: paceYear,
    deadlineTick,
    deadlinePaceYear,
    stageSustainTicks: 0,
    objectives,
  };

  store.activeArc = activeArc;
  store.lastOutcome = null;

  state.addChronicle?.(
    `${def.icon} CITY ARC LAUNCHED: "${def.title}" — ${stageDef.title} (Deadline: Year ${deadlinePaceYear}).`,
    'info',
    civ.capital ?? undefined
  );
  if (state.cityHistory) {
    recordHistoryMarker(state.cityHistory, {
      tick: startedTick,
      paceYear,
      label: `Arc Started: ${def.shortTitle}`,
      category: 'project',
    });
  }

  return {
    ok: true,
    arc: activeArc,
    message: `Launched "${def.title}" (Deadline: Year ${deadlinePaceYear}).`,
  };
}

/**
 * Abandons the currently active City Arc and places it on cooldown so it can be re-attempted later.
 */
export function abandonCityArc(
  state: WorldContext,
  store: CityArcsStore
): AbandonCityArcResult {
  const active = store.activeArc;
  if (!active || active.status !== 'active') {
    return { ok: false, message: 'No active City Arc to abandon.' };
  }

  const def = CITY_ARC_DEFS[active.arcId];
  const paceYear = getPaceYear(state);
  const tick = nonNegInt(state.totalTicks, 0);
  const cooldownUntil = paceYear + ARC_ABANDON_COOLDOWN_YEARS;
  const civ = getPlayerCiv(state, active.civId);

  store.cooldownUntilPaceYear[active.arcId] = cooldownUntil;
  store.activeArc = null;
  const msg = `Abandoned "${def.title}". Re-bidding opens in Year ${cooldownUntil}.`;
  store.lastOutcome = {
    arcId: active.arcId,
    status: 'abandoned',
    paceYear,
    tick,
    message: msg,
  };

  state.addChronicle?.(`${def.icon} ${msg}`, 'warn', civ?.capital ?? undefined);

  return {
    ok: true,
    arcId: active.arcId,
    cooldownUntilPaceYear: cooldownUntil,
    message: msg,
  };
}

/**
 * Advances the active City Arc by one macro tick:
 * evaluates stage objectives, promotes Stage 1 → Stage 2, grants completion rewards
 * (including soft-overflow Faith, permanent unlocks, chronicle & history marker),
 * or fails the arc with cooldown when the pace-year deadline expires.
 */
export function stepCityArcsTick(
  state: WorldContext,
  store: CityArcsStore
): StepCityArcsResult {
  const active = store.activeArc;
  if (!active || active.status !== 'active') {
    return { status: 'idle', stageAdvanced: false, completed: false, failed: false };
  }

  const def = CITY_ARC_DEFS[active.arcId];
  if (!def) {
    store.activeArc = null;
    return { status: 'idle', stageAdvanced: false, completed: false, failed: false };
  }

  const civ = getPlayerCiv(state, active.civId);
  const paceYear = getPaceYear(state);
  const tick = nonNegInt(state.totalTicks, 0);

  if (!civ || !civ.isAlive) {
    const cooldownUntil = paceYear + ARC_FAILURE_COOLDOWN_YEARS;
    store.cooldownUntilPaceYear[active.arcId] = cooldownUntil;
    store.activeArc = null;
    const failReason = 'City is no longer active';
    store.lastOutcome = {
      arcId: active.arcId,
      status: 'failed',
      paceYear,
      tick,
      message: `${def.title} ended: ${failReason}.`,
    };
    return {
      status: 'failed',
      arcId: active.arcId,
      stageIndex: active.stageIndex,
      stageAdvanced: false,
      completed: false,
      failed: true,
      failReason,
    };
  }

  const stageIdx = clamp(Math.floor(finite(active.stageIndex, 0)), 0, def.stages.length - 1);
  active.stageIndex = stageIdx;
  const stageDef = def.stages[stageIdx];
  const reqSustain = Math.max(1, stageDef.sustainTicks ?? 1);

  const metrics = gatherArcCityMetrics(state, civ);
  const coreObjectives = evaluateCoreStageObjectives(active.arcId, stageIdx, metrics);
  const allCoreMet = coreObjectives.length > 0 && coreObjectives.every((o) => o.met);

  if (allCoreMet) {
    active.stageSustainTicks = nonNegInt(active.stageSustainTicks, 0) + 1;
  } else {
    active.stageSustainTicks = 0;
  }

  active.objectives = withSustainObjective(
    active.arcId,
    stageDef,
    coreObjectives,
    active.stageSustainTicks
  );

  // Stage cleared?
  if (allCoreMet && active.stageSustainTicks >= reqSustain) {
    if (stageIdx < def.stages.length - 1) {
      const nextStageIdx = stageIdx + 1;
      const nextStageDef = def.stages[nextStageIdx];
      active.stageIndex = nextStageIdx;
      active.stageSustainTicks = 0;
      const nextCore = evaluateCoreStageObjectives(active.arcId, nextStageIdx, metrics);
      active.objectives = withSustainObjective(active.arcId, nextStageDef, nextCore, 0);

      const msg = `${def.icon} ${def.shortTitle}: ${stageDef.title} complete! Now underway: ${nextStageDef.title}.`;
      state.addChronicle?.(msg, 'good', civ.capital ?? undefined);

      return {
        status: 'stage_advanced',
        arcId: active.arcId,
        stageIndex: nextStageIdx,
        stageAdvanced: true,
        completed: false,
        failed: false,
        message: msg,
      };
    }

    // Final stage completed — pay rewards!
    const rewards = def.rewards;
    civ.gold += rewards.gold;
    civ.knowledge += rewards.lore;
    const faithGrant = grantArcFaith(state, civ, rewards.faith, `City Arc: ${def.title}`);

    if (rewards.tourismBoomYears && rewards.tourismBoomYears > 0) {
      const boomTicks = rewards.tourismBoomYears * getPaceYearTicks(state);
      store.tourismBoomUntilTick = Math.max(
        nonNegInt(store.tourismBoomUntilTick, 0),
        tick + boomTicks
      );
    }

    for (let i = 0; i < rewards.unlocks.length; i++) {
      const unlockId = rewards.unlocks[i];
      if (!store.unlockedRewards.includes(unlockId)) {
        store.unlockedRewards.push(unlockId);
      }
    }

    if (!store.completedArcIds.includes(active.arcId)) {
      store.completedArcIds.push(active.arcId);
    }
    store.completedRecords.push({
      arcId: active.arcId,
      civId: civ.id,
      completedTick: tick,
      completedPaceYear: paceYear,
    });
    delete store.cooldownUntilPaceYear[active.arcId];
    active.status = 'completed';
    store.activeArc = null;

    const msg = `${def.icon} CITY ARC COMPLETE: "${def.title}"! ${rewards.bonusSummary}`;
    store.lastOutcome = {
      arcId: def.id,
      status: 'completed',
      paceYear,
      tick,
      message: msg,
    };

    state.addChronicle?.(msg, 'good', civ.capital ?? undefined);
    state.noteYearEvent?.('scenario', `Completed ${def.shortTitle}`);
    if (state.cityHistory) {
      recordHistoryMarker(state.cityHistory, {
        tick,
        paceYear,
        label: `Arc Complete: ${def.shortTitle}`,
        category: 'milestone',
      });
    }

    return {
      status: 'completed',
      arcId: def.id,
      stageIndex: stageIdx,
      stageAdvanced: false,
      completed: true,
      failed: false,
      faithGrant,
      message: msg,
    };
  }

  // Deadline expiry check (strictly on pace clock)
  if (paceYear > active.deadlinePaceYear) {
    const cooldownUntil = paceYear + ARC_FAILURE_COOLDOWN_YEARS;
    const failReason = `Deadline expired after Year ${active.deadlinePaceYear}`;
    store.cooldownUntilPaceYear[active.arcId] = cooldownUntil;
    active.status = 'failed';
    active.failReason = failReason;
    store.activeArc = null;

    const msg = `⏱️ CITY ARC EXPIRED: "${def.title}" missed its Year ${active.deadlinePaceYear} deadline. Retry opens in Year ${cooldownUntil}.`;
    store.lastOutcome = {
      arcId: def.id,
      status: 'failed',
      paceYear,
      tick,
      message: msg,
    };

    state.addChronicle?.(msg, 'warn', civ.capital ?? undefined);

    return {
      status: 'failed',
      arcId: def.id,
      stageIndex: stageIdx,
      stageAdvanced: false,
      completed: false,
      failed: true,
      failReason,
      message: msg,
    };
  }

  return {
    status: 'in_progress',
    arcId: active.arcId,
    stageIndex: stageIdx,
    stageAdvanced: false,
    completed: false,
    failed: false,
  };
}

/**
 * Computes active timed & permanent bonuses granted by completed City Arcs
 * for consumption by tourism, land value, and sea-level/carbon simulations.
 */
export function computeActiveArcBonuses(
  state: Pick<WorldContext, 'totalTicks'>,
  store: CityArcsStore | undefined | null
): ActiveArcBonuses {
  if (!store) {
    return {
      tourismBoomActive: false,
      tourismBoomRemainingTicks: 0,
      tourismBonusPct: 0,
      tourismMult: 1,
      waterfrontLandValueBonus: 0,
      waterfrontTourismBonusPct: 0,
      emissionsReductionPct: 0,
      seaLevelMitigationPct: 0,
      unlockedRewards: [],
      hasCommemorativePlazaUnlock: false,
    };
  }

  const tick = nonNegInt(state.totalTicks, 0);
  const boomUntil = nonNegInt(store.tourismBoomUntilTick, 0);
  const tourismBoomRemainingTicks = Math.max(0, boomUntil - tick);
  const tourismBoomActive = tourismBoomRemainingTicks > 0;

  const hasWaterfront = store.completedArcIds.includes('waterfront_revival');
  const hasZeroCarbon = store.completedArcIds.includes('zero_carbon_grid');

  const waterfrontTourismBonusPct = hasWaterfront ? WATERFRONT_RENAISSANCE_TOURISM_PCT : 0;
  const waterfrontLandValueBonus = hasWaterfront ? WATERFRONT_RENAISSANCE_LAND_VALUE : 0;
  const tourismBonusPct =
    (tourismBoomActive ? WORLD_EXPO_TOURISM_BOOM_PCT : 0) + waterfrontTourismBonusPct;
  const tourismMult = round2(1 + tourismBonusPct / 100);

  const emissionsReductionPct = hasZeroCarbon ? ZERO_CARBON_EMISSIONS_REDUCTION_PCT : 0;
  const seaLevelMitigationPct = hasZeroCarbon ? ZERO_CARBON_SEA_LEVEL_MITIGATION_PCT : 0;
  const unlockedRewards = Array.isArray(store.unlockedRewards) ? [...store.unlockedRewards] : [];

  return {
    tourismBoomActive,
    tourismBoomRemainingTicks,
    tourismBonusPct,
    tourismMult,
    waterfrontLandValueBonus,
    waterfrontTourismBonusPct,
    emissionsReductionPct,
    seaLevelMitigationPct,
    unlockedRewards,
    hasCommemorativePlazaUnlock: unlockedRewards.includes(ARC_REWARD_COMMEMORATIVE_PLAZA),
  };
}

// ---------------------------------------------------------------------------
// Backward-Compatible Serialization
// ---------------------------------------------------------------------------

function sanitizeObjective(raw: unknown): CityArcStageObjective | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 64) : '';
  const label = typeof r.label === 'string' ? r.label.trim().slice(0, 120) : '';
  if (!id || !label) return null;
  return {
    id,
    label,
    currentText: typeof r.currentText === 'string' ? r.currentText.slice(0, 64) : '0',
    targetText: typeof r.targetText === 'string' ? r.targetText.slice(0, 64) : '1',
    met: Boolean(r.met),
    progressPct: clamp(Math.round(finite(r.progressPct, 0)), 0, 100),
  };
}

function sanitizeActiveArc(raw: unknown): CityArcState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.arcId !== 'string' || !VALID_ARC_IDS.has(r.arcId)) return null;
  if (r.status !== 'active') return null;

  const arcId = r.arcId as CityArcId;
  const def = CITY_ARC_DEFS[arcId];
  const startedPaceYear = Math.max(1, Math.floor(finite(r.startedPaceYear, 1)));
  const deadlinePaceYear = Math.max(
    startedPaceYear,
    Math.floor(finite(r.deadlinePaceYear, startedPaceYear + def.durationYears))
  );
  const startedTick = nonNegInt(r.startedTick, 0);
  const deadlineTick = Math.max(startedTick, nonNegInt(r.deadlineTick, startedTick));

  const objectives: CityArcStageObjective[] = [];
  if (Array.isArray(r.objectives)) {
    for (let i = 0; i < r.objectives.length && objectives.length < 12; i++) {
      const clean = sanitizeObjective(r.objectives[i]);
      if (clean) objectives.push(clean);
    }
  }

  return {
    arcId,
    civId: nonNegInt(r.civId, 0),
    stageIndex: clamp(Math.floor(finite(r.stageIndex, 0)), 0, def.stages.length - 1),
    status: 'active',
    startedTick,
    startedPaceYear,
    deadlineTick,
    deadlinePaceYear,
    stageSustainTicks: nonNegInt(r.stageSustainTicks, 0),
    objectives,
    ...(typeof r.failReason === 'string' && r.failReason.trim()
      ? { failReason: r.failReason.trim().slice(0, 160) }
      : {}),
  };
}

/**
 * Serializes a `CityArcsStore` into a clean, JSON-safe snapshot object.
 */
export function serializeCityArcs(store: CityArcsStore | undefined | null): CityArcsStore {
  return deserializeCityArcs(store);
}

/**
 * Deserializes a saved `CityArcsStore` payload, gracefully defaulting on `undefined`,
 * `null`, legacy saves, or malformed entries.
 */
export function deserializeCityArcs(raw: unknown): CityArcsStore {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultCityArcsStore();
  }
  const obj = raw as Record<string, unknown>;

  const completedArcIds: CityArcId[] = [];
  const completedSet = new Set<CityArcId>();
  if (Array.isArray(obj.completedArcIds)) {
    for (const entry of obj.completedArcIds) {
      if (typeof entry === 'string' && VALID_ARC_IDS.has(entry) && !completedSet.has(entry as CityArcId)) {
        completedSet.add(entry as CityArcId);
        completedArcIds.push(entry as CityArcId);
      }
    }
  }

  const completedRecords: CityArcCompletedRecord[] = [];
  if (Array.isArray(obj.completedRecords)) {
    for (const rec of obj.completedRecords) {
      if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
      const r = rec as Record<string, unknown>;
      if (typeof r.arcId !== 'string' || !VALID_ARC_IDS.has(r.arcId)) continue;
      const arcId = r.arcId as CityArcId;
      if (!completedSet.has(arcId)) {
        completedSet.add(arcId);
        completedArcIds.push(arcId);
      }
      completedRecords.push({
        arcId,
        civId: nonNegInt(r.civId, 0),
        completedTick: nonNegInt(r.completedTick, 0),
        completedPaceYear: Math.max(1, Math.floor(finite(r.completedPaceYear, 1))),
      });
    }
  }

  const cooldownUntilPaceYear: Partial<Record<CityArcId, number>> = {};
  if (obj.cooldownUntilPaceYear && typeof obj.cooldownUntilPaceYear === 'object' && !Array.isArray(obj.cooldownUntilPaceYear)) {
    for (const [k, v] of Object.entries(obj.cooldownUntilPaceYear as Record<string, unknown>)) {
      if (!VALID_ARC_IDS.has(k)) continue;
      const y = Math.floor(finite(v, 0));
      if (y > 0) cooldownUntilPaceYear[k as CityArcId] = y;
    }
  }

  const unlockedRewards: string[] = [];
  const unlockSet = new Set<string>();
  if (Array.isArray(obj.unlockedRewards)) {
    for (const u of obj.unlockedRewards) {
      if (typeof u !== 'string') continue;
      const clean = u.trim().slice(0, 64);
      if (clean && !unlockSet.has(clean)) {
        unlockSet.add(clean);
        unlockedRewards.push(clean);
      }
    }
  }
  // Ensure completed arcs' permanent unlocks stay present even if partially migrated.
  for (const cid of completedArcIds) {
    for (const u of CITY_ARC_DEFS[cid].rewards.unlocks) {
      if (!unlockSet.has(u)) {
        unlockSet.add(u);
        unlockedRewards.push(u);
      }
    }
  }

  let activeArc = sanitizeActiveArc(obj.activeArc);
  if (activeArc && completedSet.has(activeArc.arcId)) {
    activeArc = null;
  }

  let lastOutcome: CityArcLastOutcome | null = null;
  if (obj.lastOutcome && typeof obj.lastOutcome === 'object' && !Array.isArray(obj.lastOutcome)) {
    const lo = obj.lastOutcome as Record<string, unknown>;
    if (
      typeof lo.arcId === 'string' &&
      VALID_ARC_IDS.has(lo.arcId) &&
      (lo.status === 'completed' || lo.status === 'failed' || lo.status === 'abandoned') &&
      typeof lo.message === 'string'
    ) {
      lastOutcome = {
        arcId: lo.arcId as CityArcId,
        status: lo.status,
        paceYear: Math.max(1, Math.floor(finite(lo.paceYear, 1))),
        tick: nonNegInt(lo.tick, 0),
        message: lo.message.slice(0, 240),
      };
    }
  }

  return {
    version: CITY_ARCS_STORE_VERSION,
    activeArc,
    completedArcIds,
    completedRecords,
    cooldownUntilPaceYear,
    unlockedRewards,
    tourismBoomUntilTick: nonNegInt(obj.tourismBoomUntilTick, 0),
    lastOutcome,
  };
}
