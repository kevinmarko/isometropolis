import {
  distSqToFootprint,
  getMultiTileSize,
  hasSubwayStation,
  isMultiTilePrimary,
  lotCapacityMult,
  lotRadiusMult,
} from './constants.ts';
import { getNightModifiers, getSeasonalTourismWave } from './seasons.ts';
import { isFerryLineOperational } from './tourism.ts';
import type {
  Civilization,
  CongestionPricingTier,
  RushHourPhase,
  Season,
  Tile,
  TransitLine,
  TransitMode,
  TransitScheduleMode,
} from '../types.ts';

export interface CongestionTierDef {
  id: CongestionPricingTier;
  label: string;
  shortLabel: string;
  peakChargeGold: number;
  offPeakChargeGold: number;
  peakBprImpedance: number;
  offPeakBprImpedance: number;
  entryCrossingImpedance: number;
  peakStreetReliefMult: number;
  offPeakStreetReliefMult: number;
  peakTransitUtilityBoost: number;
  offPeakTransitUtilityBoost: number;
  peakCarUtilityDrag: number;
  offPeakCarUtilityDrag: number;
  summary: string;
}

export const CONGESTION_TIER_ORDER: readonly CongestionPricingTier[] = [
  'off',
  'standard',
  'peak_surge',
];

export const CONGESTION_TIER_DEFS: Record<CongestionPricingTier, CongestionTierDef> = {
  off: {
    id: 'off',
    label: 'Off',
    shortLabel: 'Off',
    peakChargeGold: 0,
    offPeakChargeGold: 0,
    peakBprImpedance: 0,
    offPeakBprImpedance: 0,
    entryCrossingImpedance: 0,
    peakStreetReliefMult: 1.0,
    offPeakStreetReliefMult: 1.0,
    peakTransitUtilityBoost: 0,
    offPeakTransitUtilityBoost: 0,
    peakCarUtilityDrag: 0,
    offPeakCarUtilityDrag: 0,
    summary: 'No cordon toll, 0 impedance, 0% street relief.',
  },
  standard: {
    id: 'standard',
    label: 'Cordon Toll 2🪙',
    shortLabel: 'Standard (2🪙)',
    peakChargeGold: 2,
    offPeakChargeGold: 2,
    peakBprImpedance: 0.75,
    offPeakBprImpedance: 0.65,
    entryCrossingImpedance: 2.2,
    peakStreetReliefMult: 0.82,
    offPeakStreetReliefMult: 0.82,
    peakTransitUtilityBoost: 0.35,
    offPeakTransitUtilityBoost: 0.35,
    peakCarUtilityDrag: 0.32,
    offPeakCarUtilityDrag: 0.28,
    summary: '2🪙 cordon charge, -18% local street traffic, and +0.35 transit mode utility.',
  },
  peak_surge: {
    id: 'peak_surge',
    label: 'Peak Surge Cordon 5🪙',
    shortLabel: 'Peak Surge (5🪙)',
    peakChargeGold: 5,
    offPeakChargeGold: 1.5,
    peakBprImpedance: 1.45,
    offPeakBprImpedance: 0.48,
    entryCrossingImpedance: 3.6,
    peakStreetReliefMult: 0.68,
    offPeakStreetReliefMult: 0.86,
    peakTransitUtilityBoost: 0.65,
    offPeakTransitUtilityBoost: 0.25,
    peakCarUtilityDrag: 0.58,
    offPeakCarUtilityDrag: 0.22,
    summary: '5🪙 rush cordon (1.5🪙 off-peak), -32% peak street load, and +0.65 rush transit/P&R utility.',
  },
};

export interface TransitScheduleDef {
  id: TransitScheduleMode;
  label: string;
  shortLabel: string;
  headwayMult: number;
  fareYieldMult: number;
  upkeepMult: number;
  /** Multiplier applied instead of `headwayMult` outside the morning/evening peaks (defaults to `headwayMult`). */
  offPeakHeadwayMult?: number;
  /** Multiplier applied instead of `fareYieldMult` outside the peaks (defaults to `fareYieldMult`). */
  offPeakFareYieldMult?: number;
  summary: string;
}

export const TRANSIT_SCHEDULE_ORDER: readonly TransitScheduleMode[] = [
  'all_day',
  'rush_express',
  'night_owl',
];

export const TRANSIT_SCHEDULE_DEFS: Record<TransitScheduleMode, TransitScheduleDef> = {
  all_day: {
    id: 'all_day',
    label: '🕒 All-Day Local',
    shortLabel: '🕒 All-Day',
    headwayMult: 1.0,
    fareYieldMult: 1.0,
    upkeepMult: 1.0,
    summary: 'Standard headway, 1.0× upkeep & fare yield, serves all stops steadily.',
  },
  rush_express: {
    id: 'rush_express',
    label: '⚡ Rush Express',
    shortLabel: '⚡ Express',
    // Balance (peak-only specialist): at peak it wins (0.7× headway, 1.25× fares, +0.46 long-commute utility,
    // 1.12× riders) for 1.15× upkeep. Off-peak it runs limited stops: 1.15× headway, 1.0× fares, no express
    // bonus, 0.96× riders, still 1.15× upkeep, so All-Day Local is strictly better outside the rush.
    headwayMult: 0.7,
    fareYieldMult: 1.25,
    upkeepMult: 1.15,
    offPeakHeadwayMult: 1.15,
    offPeakFareYieldMult: 1.0,
    summary:
      'Peak only: -30% headway, 1.25× fares, +0.36 long-commute utility. Off-peak: +15% headway, no bonus. 1.15× upkeep.',
  },
  night_owl: {
    id: 'night_owl',
    label: '🌙 24h Night Owl',
    shortLabel: '🌙 Night Owl',
    headwayMult: 1.12,
    fareYieldMult: 1.0,
    upkeepMult: 1.2,
    summary: 'Full 24h service (1.2× upkeep), +0.35 night transit utility, and +6% night commercial gold.',
  },
};

export function getRushHourWindow(dayTime: number): {
  id: RushHourPhase;
  isPeakRush: boolean;
  trafficMult: number;
} {
  if (dayTime >= 0.18 && dayTime <= 0.345) {
    return { id: 'morning_rush', isPeakRush: true, trafficMult: 1.3 };
  }
  if (dayTime > 0.345 && dayTime <= 0.625) {
    return { id: 'midday_freight', isPeakRush: false, trafficMult: 1.0 };
  }
  if (dayTime > 0.625 && dayTime <= 0.805) {
    return { id: 'evening_rush', isPeakRush: true, trafficMult: 1.28 };
  }
  return { id: 'quiet_night', isPeakRush: false, trafficMult: 0.55 };
}

export function isPeakRushPhase(phase: RushHourPhase): boolean {
  return phase === 'morning_rush' || phase === 'evening_rush';
}

export function getDistrictCordonCharge(
  tier: CongestionPricingTier | undefined,
  rushPhase: RushHourPhase
): number {
  const def = CONGESTION_TIER_DEFS[tier ?? 'off'] ?? CONGESTION_TIER_DEFS.off;
  return isPeakRushPhase(rushPhase) ? def.peakChargeGold : def.offPeakChargeGold;
}

export function getDistrictRoadImpedancePenalty(
  tier: CongestionPricingTier | undefined,
  rushPhase: RushHourPhase,
  isEntryCrossing = false
): number {
  const def = CONGESTION_TIER_DEFS[tier ?? 'off'] ?? CONGESTION_TIER_DEFS.off;
  if (def.id === 'off') return 0;
  const peak = isPeakRushPhase(rushPhase);
  const perTile = peak ? def.peakBprImpedance : def.offPeakBprImpedance;
  const crossing = isEntryCrossing ? def.entryCrossingImpedance * (peak ? 1.0 : 0.55) : 0;
  return perTile + crossing;
}

export function getDistrictStreetReliefMult(
  tier: CongestionPricingTier | undefined,
  rushPhase: RushHourPhase
): number {
  const def = CONGESTION_TIER_DEFS[tier ?? 'off'] ?? CONGESTION_TIER_DEFS.off;
  return isPeakRushPhase(rushPhase) ? def.peakStreetReliefMult : def.offPeakStreetReliefMult;
}

export function getDistrictTransitUtilityBoost(
  tier: CongestionPricingTier | undefined,
  rushPhase: RushHourPhase
): number {
  const def = CONGESTION_TIER_DEFS[tier ?? 'off'] ?? CONGESTION_TIER_DEFS.off;
  return isPeakRushPhase(rushPhase) ? def.peakTransitUtilityBoost : def.offPeakTransitUtilityBoost;
}

export function getDistrictCarUtilityDrag(
  tier: CongestionPricingTier | undefined,
  rushPhase: RushHourPhase
): number {
  const def = CONGESTION_TIER_DEFS[tier ?? 'off'] ?? CONGESTION_TIER_DEFS.off;
  return isPeakRushPhase(rushPhase) ? def.peakCarUtilityDrag : def.offPeakCarUtilityDrag;
}

export function getHigherCongestionTier(
  a: CongestionPricingTier | undefined,
  b: CongestionPricingTier | undefined
): CongestionPricingTier {
  const rank = (t: CongestionPricingTier | undefined): number =>
    t === 'peak_surge' ? 2 : t === 'standard' ? 1 : 0;
  return rank(b) > rank(a) ? (b ?? 'off') : (a ?? 'off');
}

export function getTollSurgeMultiplier(
  rushHourSurgeTolls: boolean | undefined,
  rushPhase: RushHourPhase
): number {
  if (!rushHourSurgeTolls) return 1.0;
  if (isPeakRushPhase(rushPhase)) return 1.75;
  if (rushPhase === 'quiet_night') return 0.85;
  return 1.0;
}

export function getModeVehicleCapacity(mode: TransitMode): number {
  switch (mode) {
    case 'hsr':
      return 92;
    case 'metro':
      return 64;
    case 'rail':
    case 'el_rail':
      return 58;
    case 'freight_rail':
      return 68;
    case 'tram':
    case 'tour_bus':
      return 44;
    case 'gondola':
      return 36;
    case 'ferry':
    case 'water_taxi':
      return 34;
    case 'bus':
    default:
      return 32;
  }
}

function getModeBaseHeadway(mode: TransitMode, pathLen: number): number {
  switch (mode) {
    case 'hsr':
      return 6 + pathLen * 0.12;
    case 'metro':
      return 8 + pathLen * 0.2;
    case 'rail':
    case 'el_rail':
      return 9 + pathLen * 0.22;
    case 'freight_rail':
      return 12 + pathLen * 0.25;
    case 'gondola':
      return 5 + pathLen * 0.15;
    case 'tram':
    case 'tour_bus':
      return 10 + pathLen * 0.28;
    case 'ferry':
    case 'water_taxi':
      return 13 + pathLen * 0.35;
    case 'bus':
    default:
      return 11 + pathLen * 0.32;
  }
}

/** Highest fleet the auto-sizer (and the player-facing editor) will use. */
export const MAX_TRANSIT_FLEET = 12;

export const MAX_TRANSIT_CAPACITY_LEVEL = 4;

/** Consist / vehicle capacity multiplier for paid line upgrade tiers 1..4. */
export function getTransitCapacityLevelMult(level?: number): number {
  const lv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(level || 1)));
  switch (lv) {
    case 2:
      return 1.35;
    case 3:
      return 1.75;
    case 4:
      return 2.25;
    case 1:
    default:
      return 1.0;
  }
}

/** Gold cost to upgrade a transit line's vehicle/consist capacity from `currentLevel` to `currentLevel + 1`. */
export function transitLineUpgradeCost(mode: TransitMode, currentLevel: number): number {
  const lv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(currentLevel || 1)));
  let base: number;
  switch (mode) {
    case 'hsr':
      base = 75;
      break;
    case 'metro':
      base = 55;
      break;
    case 'rail':
    case 'el_rail':
    case 'freight_rail':
      base = 48;
      break;
    case 'gondola':
      base = 38;
      break;
    case 'ferry':
      base = 36;
      break;
    case 'tram':
      base = 34;
      break;
    case 'tour_bus':
      base = 32;
      break;
    case 'bus':
    default:
      base = 28;
      break;
  }
  return base * lv;
}

/**
 * Station terminal boarding throughput multiplier (`1.0..2.2`) from the footprint (`lotCapacityMult`) and
 * upgrade level (`1..4`) of the stations/depots anchoring `line`. Returns `1.0` for default `1x1 Lv 1` stops.
 */
export function getLineStationTerminalMult(line: TransitLine, tiles?: Tile[][]): number {
  if (!tiles) return 1.0;
  const h = tiles.length;
  const w = h > 0 ? tiles[0].length : 0;
  if (w === 0) return 1.0;
  const anchors = [line.from, line.to, ...(line.stops ?? [])];
  let sum = 0;
  let maxScale = 1.0;
  let count = 0;
  for (let i = 0; i < anchors.length; i++) {
    const pt = anchors[i];
    if (pt.x < 0 || pt.y < 0 || pt.x >= w || pt.y >= h) continue;
    const raw = tiles[pt.y]?.[pt.x];
    if (!raw) continue;
    const ox = raw.multiTileOrigin?.x ?? pt.x;
    const oy = raw.multiTileOrigin?.y ?? pt.y;
    const t = tiles[oy]?.[ox] ?? raw;
    const st = t.structure;
    let scale = 1.0;
    if (
      st === 'train_station' ||
      st === 'grand_central' ||
      st === 'grand_central_hall' ||
      st === 'transit_hub' ||
      st === 'gondola_station' ||
      st === 'funicular_station' ||
      st === 'metro_station' ||
      st === 'transit_depot' ||
      st === 'tour_bus_depot' ||
      st === 'ferry_terminal' ||
      st === 'ferry_transit_hub' ||
      st === 'dock' ||
      st === 'freight_depot' ||
      st === 'cargo_seaport' ||
      st === 'transit_portal'
    ) {
      const sz = getMultiTileSize(t);
      const lotMult = lotCapacityMult(st, sz.w, sz.h);
      const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
      const gcBonus =
        st === 'grand_central_hall'
          ? sz.w >= 4
            ? 0.35
            : 0.28
          : st === 'transit_hub'
            ? 0.22
            : st === 'ferry_transit_hub'
              ? 0.2
              : st === 'grand_central'
                ? 0.16
                : 0;
      scale = 1 + (Math.sqrt(lotMult) - 1) * 0.35 + (lv - 1) * 0.18 + gcBonus;
    } else if (hasSubwayStation(raw)) {
      const lv = Math.max(1, Math.min(4, Math.round(raw.subwayLevel || 1)));
      scale = 1 + (lv - 1) * 0.14;
    }
    scale = Math.max(1.0, Math.min(2.2, scale));
    sum += scale;
    if (scale > maxScale) maxScale = scale;
    count++;
  }
  if (count === 0) return 1.0;
  const avg = sum / count;
  return Math.max(1.0, Math.min(2.2, 0.5 * avg + 0.5 * maxScale));
}

/**
 * Effective vehicle capacity of `line`, combining base mode capacity, `line.capacityLevel` (`1..4`),
 * and the station terminal scale bonus when `tiles` is supplied.
 */
export function getEffectiveLineVehicleCapacity(line: TransitLine, tiles?: Tile[][]): number {
  const base = getModeVehicleCapacity(line.mode);
  const capMult = getTransitCapacityLevelMult(line.capacityLevel);
  const hubMult = getLineStationTerminalMult(line, tiles);
  return Math.max(1, Math.round(base * capMult * hubMult));
}

/**
 * Corridor speed multiplier (`>= 1.0`) along `line.path` from upgraded tracks, viaducts (`elevatedDeck.level`),
 * subway signaling (`subwayLevel`), or widened road transit corridors (`t.level`).
 */
export function getLineCorridorSpeedMult(line: TransitLine, tiles?: Tile[][]): number {
  if (!tiles || !line.path || line.path.length < 2) return 1.0;
  const h = tiles.length;
  const w = h > 0 ? tiles[0].length : 0;
  if (w === 0) return 1.0;
  let extraSum = 0;
  let count = 0;
  for (let i = 0; i < line.path.length; i++) {
    const pt = line.path[i];
    if (pt.x < 0 || pt.y < 0 || pt.x >= w || pt.y >= h) continue;
    const t = tiles[pt.y]?.[pt.x];
    if (!t) continue;
    let lv = 1;
    if (line.mode === 'metro') {
      if (t.subwayTunnel || t.hasSubwayStation || t.structure === 'metro_station') {
        lv = t.subwayLevel ?? (t.structure === 'metro_station' ? t.level : 1);
      }
    } else if (line.mode === 'el_rail' || line.mode === 'hsr' || line.mode === 'rail' || line.mode === 'freight_rail') {
      if (t.elevatedDeck?.kind === 'hsr') {
        lv = Math.max(2, t.elevatedDeck.level ?? 2);
      } else if (t.elevatedDeck?.kind === 'el_rail') {
        lv = t.elevatedDeck.level ?? 1;
      } else if (t.structure === 'rail_track' || t.structure === 'rail_bridge') {
        lv = t.level || 1;
      }
    } else if (line.mode === 'bus' || line.mode === 'tram' || line.mode === 'tour_bus') {
      if (t.structure === 'road' || t.structure === 'bridge') {
        lv = t.level || 1;
      }
    }
    const clamped = Math.max(1, Math.min(4, Math.round(lv || 1)));
    extraSum += clamped - 1;
    count++;
  }
  if (count === 0) return 1.0;
  return 1 + (extraSum / count) * 0.12;
}

/** Capture radius of a `parking_garage` (`4.5` at `1x1 Lv 1`, scaled by footprint & level `1..4`). */
export function getGarageCaptureRadius(
  g: {
    structure?: Tile['structure'];
    level?: Tile['level'];
    multiTileOrigin?: Tile['multiTileOrigin'];
    multiTileSize?: Tile['multiTileSize'];
    buildingRot?: Tile['buildingRot'];
  }
): number {
  const sz = g.multiTileOrigin ? getMultiTileSize({ structure: g.structure ?? 'parking_garage', multiTileOrigin: g.multiTileOrigin, multiTileSize: g.multiTileSize, buildingRot: g.buildingRot }) : { w: 1, h: 1 };
  const lv = Math.max(1, Math.min(4, Math.round(g.level || 1)));
  return 4.5 * lotRadiusMult('parking_garage', sz.w, sz.h) * (1 + 0.15 * (lv - 1));
}

/** Baseline Park-and-Ride transfer riders contributed by an active primary `parking_garage` (`18` at `1x1 Lv 1`). */
export function getGarageParkAndRideTransfers(
  g: {
    structure?: Tile['structure'];
    level?: Tile['level'];
    multiTileOrigin?: Tile['multiTileOrigin'];
    multiTileSize?: Tile['multiTileSize'];
    buildingRot?: Tile['buildingRot'];
  }
): number {
  const sz = g.multiTileOrigin ? getMultiTileSize({ structure: g.structure ?? 'parking_garage', multiTileOrigin: g.multiTileOrigin, multiTileSize: g.multiTileSize, buildingRot: g.buildingRot }) : { w: 1, h: 1 };
  const lv = Math.max(1, Math.min(4, Math.round(g.level || 1)));
  return 18 * lotCapacityMult('parking_garage', sz.w, sz.h) * (1 + 0.25 * (lv - 1));
}

/**
 * Smallest fleet (1..MAX_TRANSIT_FLEET) that keeps the line's rush-hour load at or under 85% of capacity. Mirrors the
 * demand terms of evaluateTransitLineEconomics (fleet-induced ridership, fare and schedule multipliers).
 */
export function autoFleetSize(line: TransitLine, tiles?: Tile[][]): number {
  const schedule: TransitScheduleMode = line.schedule ?? 'all_day';
  const cap = getEffectiveLineVehicleCapacity(line, tiles);
  const fareRiderMult = line.fareTier === 'free' ? 1.3 : line.fareTier === 'premium' ? 0.92 : 1.0;
  const scheduleRiderMult = schedule === 'rush_express' ? 1.12 : schedule === 'night_owl' ? 1.02 : 1.0;
  const rushLoad = schedule === 'rush_express' ? 1.12 : 1.25;
  // Trip-assigned demand (before overflow to the car) already includes the fare / schedule / service effects (they are
  // mode-choice terms); each vehicle carries a load per round trip, several round trips per peak period
  const tripDemand = typeof line.tripDemand === 'number' ? line.tripDemand : line.tripRiders;
  const cycles = typeof tripDemand === 'number' ? lineCyclesPerPeriod(line, tiles) : 1;
  for (let f = 1; f < MAX_TRANSIT_FLEET; f++) {
    const induced = 1 + Math.min(0.36, (f - 1) * 0.08);
    const demand =
      typeof tripDemand === 'number'
        ? Math.max(1, Math.round(tripDemand * TRIP_RIDER_SCALE))
        : Math.max(1, Math.round(line.riders * induced * fareRiderMult * scheduleRiderMult));
    if ((demand * rushLoad) / (f * cap * cycles) <= 0.85) return f;
  }
  return MAX_TRANSIT_FLEET;
}

/**
 * In-vehicle minutes per tile of line (stops included). A street car drives 0.85 min per tile at free flow: buses and
 * trams run a little quicker on their own lanes and signal priority, metro and rail at about twice car speed.
 */
export function getModeMinPerTile(mode: TransitMode): number {
  switch (mode) {
    case 'hsr':
      return 0.19;
    case 'metro':
      return 0.4;
    case 'rail':
    case 'el_rail':
    case 'freight_rail':
      return 0.38;
    case 'gondola':
      return 0.5;
    case 'tram':
      return 0.65;
    case 'tour_bus':
      return 0.85;
    case 'ferry':
    case 'water_taxi':
      return 0.6;
    case 'bus':
    default:
      return 0.8;
  }
}

/** Effective in-vehicle minutes per tile factoring corridor upgrade levels (`1..4`) and Automated Express (`capacityLevel === 4`). */
export function getEffectiveLineMinPerTile(line: TransitLine, tiles?: Tile[][]): number {
  const base = getModeMinPerTile(line.mode);
  const corridorMult = getLineCorridorSpeedMult(line, tiles);
  const autoExpressMult = (line.capacityLevel ?? 1) >= 4 ? 1.12 : 1.0;
  return base / (corridorMult * autoExpressMult);
}

function linePathLen(line: TransitLine): number {
  return line.path && line.path.length >= 2
    ? line.path.length
    : Math.max(4, Math.round(Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y)) + 2);
}

/** Minutes of the busiest service period a line's capacity is counted over (the rush). */
export const PEAK_PERIOD_MIN = 120;

/** Round trips each vehicle makes in the peak period (at least one): PEAK_PERIOD_MIN over the round-trip time. */
export function lineCyclesPerPeriod(line: TransitLine, tiles?: Tile[][]): number {
  const roundTripMin = 2 * linePathLen(line) * getEffectiveLineMinPerTile(line, tiles);
  return Math.max(1, PEAK_PERIOD_MIN / Math.max(1, roundTripMin));
}

export interface TransitEconomicsContext {
  tiles?: Tile[][];
  dayTime: number;
  rushPhase?: RushHourPhase;
  isNight?: boolean;
  /** Civ's active tourist count (lifts sightseeing `tour_bus` ridership proportionally). */
  tourismVisitors?: number;
  /** Optional civilization reference for reading `civ.tourism?.visitorsTotal` directly. */
  civ?: Pick<Civilization, 'tourism'>;
  /** Optional active season for seasonal attraction ridership waves. */
  season?: Season;
  /** Explicit per-vehicle capacity override (used by aerial transit lines). */
  capacityOverride?: number;
  activeGarages?: ReadonlyArray<{
    x: number;
    y: number;
    parkingOccupancyPct?: number;
    structure?: Tile['structure'];
    level?: Tile['level'];
    multiTileOrigin?: Tile['multiTileOrigin'];
    multiTileSize?: Tile['multiTileSize'];
    buildingRot?: Tile['buildingRot'];
  }>;
}

/**
 * Daily commute trips the solver assigns to a line (TransitLine.tripRiders) -> line riders, the unit of
 * TransitLine.riders and of fleet capacity (riders aboard over the busiest service period).
 */
export const TRIP_RIDER_SCALE = 0.3;

export interface TransitLineEconomicsResult {
  schedule: TransitScheduleMode;
  headwayMin: number;
  stationTransferBonus: number;
  vehicleCapacity: number;
  /** Fleet x vehicle capacity, in riders. */
  totalCapacity: number;
  /**
   * Daily commute trips the line can carry before its load passes 100% in the current period (totalCapacity over
   * TRIP_RIDER_SCALE x the period's load factor). The solver sends trips beyond it back to the car.
   */
  tripCapacity: number;
  effectiveRiders: number;
  peakLoadPct: number;
  overcrowded: boolean;
  fareRevenue: number;
  operatingCost: number;
  baseUtilityBonus: number;
  /** baseUtilityBonus without the headway term (transfer hub, fare, night service, express, crowding). */
  serviceUtilityBonus: number;
  longCommuteExpressBonus: number;
}

/**
 * Extra seasonal tourist riders generated by beaches/boardwalks (Summer), ski resorts & gondolas (Winter),
 * and nature reserves (Autumn) within 6 tiles of any line endpoint or stop. Returns 0 when no seasonal
 * attraction sits near the line, preserving baseline ridership for ordinary commuter lines.
 */
export function computeSeasonalLineRidershipLift(
  line: Pick<TransitLine, 'from' | 'to' | 'stops'>,
  tiles?: Tile[][],
  season?: Season
): number {
  if (!tiles || !season) return 0;
  const wave = getSeasonalTourismWave(season);
  const stops = [line.from, ...(line.stops ?? []), line.to];
  const seen = new Set<number>();
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  let lift = 0;
  for (const s of stops) {
    const minY = Math.max(0, s.y - 6);
    const maxY = Math.min(h - 1, s.y + 6);
    const minX = Math.max(0, s.x - 6);
    const maxX = Math.min(w - 1, s.x + 6);
    for (let y = minY; y <= maxY; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = minX; x <= maxX; x++) {
        const key = y * w + x;
        if (seen.has(key)) continue;
        const t = row[x];
        if (!t || t.buildProgress < 80) continue;
        const st = t.structure;
        if (st === 'beach_resort' || st === 'arcade_pier' || st === 'shore_boardwalk' || (st === 'park' && t.parkStyle === 'beach_boardwalk')) {
          seen.add(key);
          const base = st === 'beach_resort' ? 24 : st === 'arcade_pier' ? 18 : 10;
          if (wave.beachBoardwalkMult > 1) lift += base * (wave.beachBoardwalkMult - 1);
        } else if (st === 'ski_resort' || st === 'gondola_station' || st === 'funicular_station' || st === 'thermal_spa') {
          seen.add(key);
          const base = st === 'ski_resort' ? 30 : st === 'thermal_spa' ? 18 : 16;
          if (wave.skiAlpineMult > 1) lift += base * (wave.skiAlpineMult - 1);
        } else if (st === 'reserve_lodge' || st === 'nature_boardwalk' || st === 'botanical_dome' || st === 'observation_tower') {
          seen.add(key);
          const base = st === 'reserve_lodge' ? 24 : st === 'botanical_dome' ? 18 : 10;
          if (wave.natureReserveMult > 1) lift += base * (wave.natureReserveMult - 1);
        }
      }
    }
  }
  return Math.min(220, Math.round(lift));
}

export function evaluateTransitLineEconomics(
  line: TransitLine,
  context: TransitEconomicsContext
): TransitLineEconomicsResult {
  const schedule: TransitScheduleMode = line.schedule ?? 'all_day';
  const scheduleDef = TRANSIT_SCHEDULE_DEFS[schedule] ?? TRANSIT_SCHEDULE_DEFS.all_day;
  const rushPhase = context.rushPhase ?? getRushHourWindow(context.dayTime).id;
  const peakRush = isPeakRushPhase(rushPhase);
  const isNight = context.isNight ?? getNightModifiers(context.dayTime).isNight;

  const fleet = Math.max(1, line.fleetSize ?? autoFleetSize(line, context.tiles));
  const capLv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(line.capacityLevel ?? 1)));
  const corridorSpeedMult = getLineCorridorSpeedMult(line, context.tiles);
  const pathLen =
    line.path && line.path.length >= 2
      ? line.path.length
      : Math.max(4, Math.round(Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y)) + 2);
  const baseHeadway = getModeBaseHeadway(line.mode, pathLen);
  const headwayMult = peakRush ? scheduleDef.headwayMult : (scheduleDef.offPeakHeadwayMult ?? scheduleDef.headwayMult);
  const lv4HeadwayMult = capLv >= 4 ? 0.85 : 1.0;
  const corridorHeadwayDiv = 1 + (corridorSpeedMult - 1) * 0.5;
  const fareYieldMult = peakRush
    ? scheduleDef.fareYieldMult
    : (scheduleDef.offPeakFareYieldMult ?? scheduleDef.fareYieldMult);
  const headwayMin = Math.max(
    2,
    Math.round(((baseHeadway / Math.max(1, fleet * 0.65)) * headwayMult * lv4HeadwayMult) / corridorHeadwayDiv)
  );

  // Detect transfer hub or nearby active Park-and-Ride garage (scaled by garage footprint & level)
  let hasTransferSynergy = Boolean(line.isTransferHub);
  const anchors = [line.from, line.to, ...(line.stops ?? [])];
  if (!hasTransferSynergy && context.tiles) {
    const tiles = context.tiles;
    const h = tiles.length;
    const w = h > 0 ? tiles[0].length : 0;
    for (let i = 0; i < anchors.length && !hasTransferSynergy; i++) {
      const pt = anchors[i];
      const rawT = tiles[pt.y]?.[pt.x];
      const ox = rawT?.multiTileOrigin?.x ?? pt.x;
      const oy = rawT?.multiTileOrigin?.y ?? pt.y;
      const t = tiles[oy]?.[ox] ?? rawT;
      if (
        t &&
        (t.transferHub ||
          Boolean(rawT?.transferHub) ||
          t.structure === 'grand_central' ||
          t.structure === 'grand_central_hall' ||
          t.structure === 'transit_hub' ||
          t.structure === 'ferry_transit_hub' ||
          t.structure === 'metro_station' ||
          t.structure === 'regional_airport' ||
          t.structure === 'international_airport' ||
          t.structure === 'cruise_terminal' ||
          t.structure === 'tour_bus_depot' ||
          Boolean(t.hasSubwayStation) ||
          Boolean(rawT?.hasSubwayStation))
      ) {
        hasTransferSynergy = true;
        break;
      }
      if (context.activeGarages) {
        for (let gi = 0; gi < context.activeGarages.length; gi++) {
          const g = context.activeGarages[gi];
          if ((g.parkingOccupancyPct ?? 0) < 35) continue;
          const gTile = tiles[g.y]?.[g.x];
          const rad = getGarageCaptureRadius(gTile ?? g);
          const gSz = gTile ? getMultiTileSize(gTile) : { w: 1, h: 1 };
          const gox = gTile?.multiTileOrigin?.x ?? g.x;
          const goy = gTile?.multiTileOrigin?.y ?? g.y;
          if (distSqToFootprint(pt.x, pt.y, gox, goy, gSz.w, gSz.h) <= rad * rad) {
            hasTransferSynergy = true;
            break;
          }
        }
      } else if (w > 0) {
        const scanR = 12;
        const y0 = Math.max(0, pt.y - scanR);
        const y1 = Math.min(h - 1, pt.y + scanR);
        const x0 = Math.max(0, pt.x - scanR);
        const x1 = Math.min(w - 1, pt.x + scanR);
        for (let gy = y0; gy <= y1 && !hasTransferSynergy; gy++) {
          for (let gx = x0; gx <= x1; gx++) {
            const gt = tiles[gy][gx];
            if (gt.structure !== 'parking_garage' || !isMultiTilePrimary(gt) || (gt.parkingOccupancyPct ?? 0) < 35) {
              continue;
            }
            const rad = getGarageCaptureRadius(gt);
            const gSz = getMultiTileSize(gt);
            if (distSqToFootprint(pt.x, pt.y, gx, gy, gSz.w, gSz.h) <= rad * rad) {
              hasTransferSynergy = true;
              break;
            }
          }
        }
      }
    }
  } else if (!hasTransferSynergy && context.activeGarages) {
    for (let i = 0; i < anchors.length && !hasTransferSynergy; i++) {
      const pt = anchors[i];
      for (let gi = 0; gi < context.activeGarages.length; gi++) {
        const g = context.activeGarages[gi];
        const rad = getGarageCaptureRadius(g);
        const gSz = g.multiTileOrigin
          ? getMultiTileSize({
              structure: g.structure ?? 'parking_garage',
              multiTileOrigin: g.multiTileOrigin,
              multiTileSize: g.multiTileSize,
              buildingRot: g.buildingRot,
            })
          : { w: 1, h: 1 };
        const gox = g.multiTileOrigin?.x ?? g.x;
        const goy = g.multiTileOrigin?.y ?? g.y;
        if ((g.parkingOccupancyPct ?? 0) >= 35 && distSqToFootprint(pt.x, pt.y, gox, goy, gSz.w, gSz.h) <= rad * rad) {
          hasTransferSynergy = true;
          break;
        }
      }
    }
  }
  const stationTransferBonus = hasTransferSynergy ? 0.22 : 0;

  const vehicleCapacity = context.capacityOverride ?? getEffectiveLineVehicleCapacity(line, context.tiles);
  const totalCapacity = Math.max(1, fleet * vehicleCapacity);
  const fleetInducedMult = 1 + Math.min(0.36, (fleet - 1) * 0.08);
  const fareRiderMult =
    line.fareTier === 'free' ? 1.3 : line.fareTier === 'premium' ? 0.92 : 1.0;
  const scheduleRiderMult =
    schedule === 'rush_express'
      ? peakRush
        ? 1.12
        : 0.96
      : schedule === 'night_owl'
        ? isNight
          ? 1.24
          : 1.02
        : 1.0;

  // Phase 2: when the solver assigned real commute trips to the line, ridership is those trips (fleet, fare, schedule
  // and transfer-hub effects are already in the mode choice that produced them); else the old riders estimate.
  const tourismVisitors = Math.max(
    0,
    context.tourismVisitors ?? context.civ?.tourism?.visitorsTotal ?? 0
  );
  const tourBusVisitorLift =
    line.mode === 'tour_bus' && tourismVisitors > 0 ? Math.round(tourismVisitors * 0.28) : 0;
  const tripBased = typeof line.tripRiders === 'number' && Number.isFinite(line.tripRiders);
  const seasonalTouristRiders = computeSeasonalLineRidershipLift(line, context.tiles, context.season);
  line.seasonalTouristRiders = seasonalTouristRiders > 0 ? seasonalTouristRiders : undefined;
  // Event crowds (stadium / opera surges, TransitLine.eventSurgeRiders) and seasonal tourists ride on top of commutes
  const baseDemandRiders = tripBased
    ? Math.max(
        0,
        Math.round(
          line.tripRiders! * TRIP_RIDER_SCALE +
            (line.eventSurgeRiders ?? 0) +
            tourBusVisitorLift +
            seasonalTouristRiders
        )
      )
    : Math.max(
        1,
        Math.round(
          line.riders * fleetInducedMult * fareRiderMult * scheduleRiderMult +
            tourBusVisitorLift +
            seasonalTouristRiders
        )
      );
  const unconstrainedRiders = tripBased
    ? baseDemandRiders
    : Math.max(1, Math.round(baseDemandRiders * (1 + stationTransferBonus)));

  const rushLoadFactor = peakRush
    ? schedule === 'rush_express'
      ? 1.12
      : 1.25
    : rushPhase === 'midday_freight'
      ? 1.0
      : schedule === 'night_owl'
        ? 0.55
        : 0.6;
  // Trip-based load counts every round trip the fleet makes in the peak period, not just one load per vehicle
  const cycles = lineCyclesPerPeriod(line, context.tiles);
  const periodCapacity = tripBased ? totalCapacity * cycles : totalCapacity;
  const peakLoadPct = Math.min(
    100,
    Math.max(0, Math.round(((baseDemandRiders * rushLoadFactor) / periodCapacity) * 100))
  );
  const overcrowded = peakLoadPct >= 90;

  const tripCapacity = (totalCapacity * cycles) / (TRIP_RIDER_SCALE * rushLoadFactor);

  const softCap = Math.round(totalCapacity * 0.92);
  const effectiveRiders = tripBased
    ? Math.min(periodCapacity, unconstrainedRiders) // the solver already sent the overflow back to the car
    : unconstrainedRiders > softCap
      ? Math.min(totalCapacity, softCap + Math.round((unconstrainedRiders - softCap) * 0.2))
      : unconstrainedRiders;

  const fareTierMult = line.fareTier === 'free' ? 0 : line.fareTier === 'premium' ? 1.5 : 1.0;
  const modeFareMult = line.mode === 'tour_bus' ? 1.8 : 1.0;
  const baseCostPerVehicle =
    line.mode === 'rail' ||
    line.mode === 'metro' ||
    line.mode === 'el_rail' ||
    line.mode === 'freight_rail'
      ? 4
      : line.mode === 'tour_bus'
        ? 2.6
        : 2;
  const costPerVehicle = baseCostPerVehicle * (1 + (capLv - 1) * 0.15);

  const fareRevenue = Number(
    (effectiveRiders * 0.22 * fareTierMult * fareYieldMult * modeFareMult).toFixed(1)
  );
  const operatingCost = Number((fleet * costPerVehicle * scheduleDef.upkeepMult).toFixed(1));

  // Mode-choice Logit utility delta from headway quality, hub transfer, fare, schedule & crowding
  const headwayUtility = Math.max(-0.1, Math.min(0.42, (12 - headwayMin) * 0.045));
  const fareUtility = line.fareTier === 'free' ? 0.18 : line.fareTier === 'premium' ? -0.08 : 0;
  const nightUtility = schedule === 'night_owl' && isNight ? 0.35 : 0;
  const expressBaseUtility = schedule === 'rush_express' && peakRush ? 0.1 : 0;
  const crowdingDrag = overcrowded ? -0.28 : 0;

  const serviceUtilityBonus = stationTransferBonus + fareUtility + nightUtility + expressBaseUtility + crowdingDrag;
  const baseUtilityBonus = headwayUtility + serviceUtilityBonus;
  const longCommuteExpressBonus =
    schedule === 'rush_express' && peakRush ? 0.36 : 0;

  return {
    schedule,
    headwayMin,
    stationTransferBonus,
    vehicleCapacity,
    totalCapacity,
    tripCapacity,
    effectiveRiders,
    peakLoadPct,
    overcrowded,
    fareRevenue,
    operatingCost,
    baseUtilityBonus,
    serviceUtilityBonus,
    longCommuteExpressBonus,
  };
}

export function getNightOwlCommercialMultiplier(
  isNight: boolean,
  transitLines: ReadonlyArray<TransitLine>,
  civId: number,
  tiles?: Tile[][],
  civs?: ReadonlyArray<Civilization> | ReadonlyMap<number, Civilization>
): number {
  if (!isNight) return 1.0;
  const hasNightOwl = transitLines.some(
    (l) =>
      l.civId === civId &&
      l.schedule === 'night_owl' &&
      l.mode !== 'freight_rail' &&
      (l.mode !== 'ferry' || !tiles || isFerryLineOperational(tiles, l, civs))
  );
  return hasNightOwl ? 1.06 : 1.0;
}
