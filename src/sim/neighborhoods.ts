import {
  CityDistrict,
  Civilization,
  Coord,
  DistrictNeighborhoodReport,
  NeighborhoodCivReport,
  NeighborhoodStatus,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
import {
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTile,
  isMultiTilePrimary,
  eraWeight,
} from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { isClosableBusiness, isVacant } from './vacancy.ts';
// [feat-district-identity]
import { DISTRICT_IDENTITY_DEFS, identityActive, isCultureVenue, isIdentitySpec, isNightMarketVenue } from './districtIdentity.ts';
// [/feat-district-identity]
import {
  emergentTraitEffects,
  evaluateEmergentDistrictTraits,
  isCollegeTownStructure,
  isMaritimeAnchorStructure,
  isNightlifeStripStructure,
  isPortDistrictStructure,
  isResortStripStructure,
  isTechHubStructure,
} from './emergentTraits.ts';

export const DISTRICT_RENEWAL_GRANT_GOLD_COST = 55;
/** Ticks an Urban Renewal Grant shields its district from new blight (and speeds recovery). */
export const DISTRICT_RENEWAL_GRANT_TICKS = 40;

/**
 * Blight thresholds and per-tick rates. A building only blights while it breaches a threshold AND no matching
 * service reaches it; any real service coverage (sanitation, police, a nearby park, an Eco-Scrubber district or
 * an active Renewal Grant) makes it recover instead. Rates are slow: one unserviced breach takes ~18 ticks to
 * reach the 35% "blighted" line and ~50 to max out.
 */
export const BLIGHT_POLLUTION_THRESHOLD = 58;
export const BLIGHT_CRIME_THRESHOLD = 60;
export const BLIGHT_WASTE_THRESHOLD = 60;
export const BLIGHT_RISE_PER_BREACH = 2;
export const BLIGHT_MAX_RISE_PER_TICK = 6;

const PARK_RELIEF_RADIUS = 3;

function isParkReliefStructure(st: StructureType): boolean {
  return (
    st === 'park' ||
    st === 'campsite' ||
    st === 'naturist_camp' ||
    st === 'beach_resort' ||
    st === 'zoo' ||
    st === 'theme_park_gate' ||
    st === 'roller_coaster' ||
    st === 'ferris_wheel' ||
    st === 'water_park' ||
    st === 'theme_plaza' ||
    st === 'botanical_dome' ||
    st === 'world_tree_sanctum'
  );
}

function hasParkNearby(tiles: Tile[][] | undefined, t: Tile, civId: number | null): boolean {
  if (!tiles) return false;
  const minY = Math.max(0, t.y - PARK_RELIEF_RADIUS);
  const maxY = Math.min(tiles.length - 1, t.y + PARK_RELIEF_RADIUS);
  for (let y = minY; y <= maxY; y++) {
    const row = tiles[y];
    if (!row) continue;
    const minX = Math.max(0, t.x - PARK_RELIEF_RADIUS);
    const maxX = Math.min(row.length - 1, t.x + PARK_RELIEF_RADIUS);
    for (let x = minX; x <= maxX; x++) {
      const s = row[x];
      if (
        s.buildProgress >= 100 &&
        s.ownerCivId === civId &&
        (isParkReliefStructure(s.structure) || (s.sunkenHighway && Boolean(s.parkCapStyle)))
      ) {
        return true;
      }
    }
  }
  return false;
}

export function isDistrictRenewalActive(
  ctx: Pick<WorldContext, 'totalTicks'>,
  district: CityDistrict | undefined
): boolean {
  const until = district?.renewalUntilTick;
  return typeof until === 'number' && Number.isFinite(until) && (ctx.totalTicks ?? 0) < until;
}

/**
 * One tick's change to a completed building's `blightLevel` (positive = blighting, negative = recovering).
 * Service coverage wins over threshold breaches; only an unserviced breach adds blight.
 */
export function computeBlightTickDelta(
  ctx: Pick<WorldContext, 'tiles'>,
  t: Tile,
  district: CityDistrict | undefined,
  renewalActive = false
): number {
  const breaches =
    ((t.pollution ?? 0) >= BLIGHT_POLLUTION_THRESHOLD ? 1 : 0) +
    ((t.crimeRisk ?? 0) >= BLIGHT_CRIME_THRESHOLD ? 1 : 0) +
    ((t.wasteLoad ?? 0) >= BLIGHT_WASTE_THRESHOLD ? 1 : 0);
  const eco = Boolean(district?.policies.ecoDistrict);
  const cur = t.blightLevel ?? 0;

  if (renewalActive) return cur > 0 ? -Math.min(cur, 8) : 0;

  const serviced =
    eco ||
    Boolean(t.sanitationCoverage) ||
    Boolean(t.safetyCoverage) ||
    (breaches > 0 && hasParkNearby(ctx.tiles, t, t.ownerCivId));

  if (breaches > 0 && !serviced) {
    return Math.min(BLIGHT_MAX_RISE_PER_TICK, breaches * BLIGHT_RISE_PER_BREACH);
  }
  if (cur <= 0) return 0;
  let recovery = breaches > 0 ? 4 : serviced ? 6 : (t.landValue ?? 45) >= 55 ? 4 : 2;
  if (eco) recovery += 4; // Eco-Scrubber Mandate accelerates recovery
  return -Math.min(cur, recovery);
}

export interface NeighborhoodEvalOptions {
  civOwnedTiles?: ReadonlyArray<Tile>;
  advanceTick?: boolean;
}

export interface DistrictRenewalGrantResult {
  ok: boolean;
  clearedTiles: number;
  goldCost: number;
  reason?: string;
}

interface NeighborhoodBucketAccum {
  district?: CityDistrict;
  buildingCount: number;
  totalAgeYears: number;
  totalHeritagePts: number;
  heritageBuildingCount: number;
  historicLotCount: number;
  totalBlightLevel: number;
  blightedBuildingCount: number;
  totalLandValue: number;
  totalTransitCoverage: number;
  residentialCount: number;
  multiFamilyCount: number;
  closedShops: number;
  closedFactories: number;
  totalHomeSmog: number;
  unsafeHomes: number;
  // [feat-district-identity]
  cultureVenues: number;
  nightVenues: number;
  // [/feat-district-identity]
  techBuildings: number;
  portBuildings: number;
  maritimeBuildings: number;
  resortBuildings: number;
  nightlifeBuildings: number;
  collegeBuildings: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function createBucketAccum(district?: CityDistrict): NeighborhoodBucketAccum {
  return {
    district,
    buildingCount: 0,
    totalAgeYears: 0,
    totalHeritagePts: 0,
    heritageBuildingCount: 0,
    historicLotCount: 0,
    totalBlightLevel: 0,
    blightedBuildingCount: 0,
    totalLandValue: 0,
    totalTransitCoverage: 0,
    residentialCount: 0,
    multiFamilyCount: 0,
    closedShops: 0,
    closedFactories: 0,
    totalHomeSmog: 0,
    unsafeHomes: 0,
    // [feat-district-identity]
    cultureVenues: 0,
    nightVenues: 0,
    // [/feat-district-identity]
    techBuildings: 0,
    portBuildings: 0,
    maritimeBuildings: 0,
    resortBuildings: 0,
    nightlifeBuildings: 0,
    collegeBuildings: 0,
  };
}

/**
 * True for actual civic, residential, commercial, industrial, maritime, or landmark buildings
 * (excludes empty land, ruins, roads/highways/bridges, tracks, canals, quays, aqueducts, walls, and gates).
 */
export function isNeighborhoodBuildingStructure(st: StructureType): boolean {
  return (
    st !== 'none' &&
    st !== 'ruins' &&
    st !== 'road' &&
    st !== 'bridge' &&
    st !== 'pedestrian_street' &&
    st !== 'roundabout' &&
    st !== 'toll_booth' &&
    st !== 'highway_ramp' &&
    st !== 'highway_interchange' &&
    st !== 'rail_track' &&
    st !== 'rail_bridge' &&
    st !== 'canal' &&
    st !== 'drawbridge' &&
    st !== 'quay' &&
    st !== 'wall' &&
    st !== 'gate' &&
    st !== 'aqueduct'
  );
}

function structureHeritageCategoryBonus(st: StructureType): number {
  switch (st) {
    case 'wonder':
    case 'opera_house':
    case 'museum':
    case 'art_museum':
    case 'natural_history_museum':
    case 'cathedral':
    case 'amphitheater':
    case 'shrine':
    case 'solar_colossus':
    case 'poseidon_harbor':
    case 'titan_foundry':
    case 'world_tree_sanctum':
      return 18;
    case 'town_hall':
    case 'mayors_manor':
    case 'mayors_statue':
    case 'courthouse':
    case 'university':
    case 'academy':
    case 'library':
    case 'science_hall':
    case 'campus_dorm':
    case 'campus_quad':
    case 'campus_field':
    case 'student_union':
    case 'lecture_hall':
    case 'campus_chapel':
    case 'grand_central':
    case 'grand_central_hall':
    case 'transit_hub':
    case 'ferry_transit_hub':
    case 'lighthouse':
    case 'observation_tower':
    case 'botanical_dome':
    case 'stadium':
    case 'arena':
    case 'park':
    case 'campsite':
    case 'naturist_camp':
    case 'beach_resort':
    case 'zoo':
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'ferris_wheel':
    case 'water_park':
    case 'theme_plaza':
    case 'post_office':
    case 'hospital':
    case 'school':
    case 'high_school':
      return 11;
    case 'tavern':
    case 'bistro':
    case 'grocer':
    case 'taproom':
    case 'cocktail_bar':
    case 'boutique_arcade':
    case 'business_park':
    case 'showroom':
    case 'data_center':
    case 'department_store':
    case 'market':
    case 'emporium':
    case 'bank':
    case 'stock_exchange':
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
      return 7;
    case 'villa':
    case 'townhouse':
    case 'house':
      return 4;
    default:
      return 2;
  }
}

function computeBuildingHeritagePoints(t: Tile, age: number, civEra: number): number {
  if (age < 10 && !t.historic) return 0;
  const basePts = 8;
  const ageBonus = Math.min(26, Math.max(0, age - 10) * 0.85);
  const historicBonus = t.historic ? 12 : 0;
  const earlyEraBonus = t.structureEra <= 1 ? 8 : t.structureEra === 2 ? 6 : 0;
  const eraSurvivalBonus = Math.min(9, Math.max(0, eraWeight(civEra) - eraWeight(t.structureEra)) * 3);
  const categoryBonus = structureHeritageCategoryBonus(t.structure);
  return basePts + ageBonus + historicBonus + earlyEraBonus + eraSurvivalBonus + categoryBonus;
}

function syncMultiTileFootprint(
  tiles: Tile[][],
  primary: Tile,
  syncHistoric: boolean,
  syncBlight: boolean
): void {
  if (!isMultiTile(primary)) return;
  const { w, h } = getMultiTileSize(primary);
  for (let dy = 0; dy < h; dy++) {
    const row = tiles[primary.y + dy];
    if (!row) continue;
    for (let dx = 0; dx < w; dx++) {
      if (dx === 0 && dy === 0) continue;
      const cell = row[primary.x + dx];
      if (!cell) continue;
      if (primary.builtYear !== undefined) {
        cell.builtYear = primary.builtYear;
      }
      if (syncHistoric && primary.historic) {
        cell.historic = true;
      }
      if (syncBlight && primary.blightLevel !== undefined) {
        cell.blightLevel = primary.blightLevel;
      }
    }
  }
}

interface ComputedBucketMetrics {
  status: NeighborhoodStatus;
  avgBuildingAgeYears: number;
  heritageScore: number;
  historicLotCount: number;
  blightPct: number;
  affordabilityPct: number;
  tourismHeritageMult: number;
  laborStaffingMult: number;
  emergentTraits: import('../types.ts').EmergentDistrictTrait[];
  housingPressurePct: number;
  commuterDemandMult: number;
}

function finalizeBucketMetrics(accum: NeighborhoodBucketAccum, citywideHistoric = false, era = 1): ComputedBucketMetrics {
  const district = accum.district;
  // [feat-district-identity] A Historic Waterfront carries its own heritage charter.
  const waterfrontCharter = district?.specialization === 'historic_waterfront';
  const idDef = identityActive(district?.specialization, era) ? DISTRICT_IDENTITY_DEFS[district!.specialization as keyof typeof DISTRICT_IDENTITY_DEFS] : undefined;
  const idTourism = idDef?.tourismMult ?? 0;
  const idStaffing = idDef?.staffing ?? 0;
  // [/feat-district-identity]
  const preservePolicy = Boolean(district?.policies.historicPreservation) || citywideHistoric || waterfrontCharter;
  const inclusionaryPolicy = Boolean(district?.policies.inclusionaryZoning);
  const rentStabilizationPolicy = Boolean(district?.policies.rentStabilization);

  if (accum.buildingCount <= 0) {
    const idleTourismMult = preservePolicy
      ? district?.specialization === 'tourism_leisure'
        ? 1.12
        : 1.06
      : 1.0;
    return {
      status: 'balanced',
      avgBuildingAgeYears: 0,
      heritageScore: 0,
      historicLotCount: accum.historicLotCount,
      blightPct: 0,
      affordabilityPct: inclusionaryPolicy ? 92 : 75,
      tourismHeritageMult: idleTourismMult,
      laborStaffingMult: 1.0,
      emergentTraits: [],
      housingPressurePct: 0,
      commuterDemandMult: 1,
    };
  }

  const n = accum.buildingCount;
  const avgBuildingAgeYears = Number((accum.totalAgeYears / n).toFixed(1));
  const avgLandValue = accum.totalLandValue / n;
  const avgTransit = accum.totalTransitCoverage / n;

  // Heritage score (0..100): blends per-building architectural/age points with cluster depth
  const avgHeritagePts = accum.totalHeritagePts / n;
  const clusterBonus = Math.min(22, accum.heritageBuildingCount * 4.5);
  const preservationBonus = preservePolicy && accum.heritageBuildingCount > 0 ? 8 : 0;
  const heritageScore =
    accum.heritageBuildingCount === 0 && !preservePolicy
      ? 0
      : clamp(Math.round(avgHeritagePts * 1.05 + clusterBonus + preservationBonus), 0, 100);

  // District blightPct (0..100): average blightLevel across completed primary buildings
  const blightPct = clamp(Math.round(accum.totalBlightLevel / n), 0, 100);

  // Workforce affordability (0..100):
  // High Land Value (>= 74) squeezes housing affordability unless countered by transit (>= 45 -> +22),
  // multi-family housing (apartment/townhouse), or inclusionaryZoning (+28).
  const baseAffordability =
    avgLandValue >= 74
      ? 36 - (avgLandValue - 74) * 0.58
      : 86 - Math.max(0, avgLandValue - 35) * 0.9;

  const transitBonus =
    avgTransit >= 45
      ? 22 + Math.min(6, (avgTransit - 45) * 0.12)
      : (Math.max(0, avgTransit) / 45) * 6;
  const freeTransitBonus = district?.policies.freeTransitPass ? 6 : 0;
  const multiFamilyShare =
    accum.residentialCount > 0 ? accum.multiFamilyCount / accum.residentialCount : 0;
  const multiFamilyBonus = multiFamilyShare * 18;
  const inclusionaryBonus = inclusionaryPolicy ? 28 : 0;
  const rentStabilizationBonus = rentStabilizationPolicy ? 22 : 0;

  const emergent = evaluateEmergentDistrictTraits({
    buildingCount: n,
    heritageScore,
    historicLotCount: accum.historicLotCount,
    blightPct,
    avgLandValue,
    avgTransit,
    multiFamilyShare,
    inclusionaryZoning: inclusionaryPolicy,
    rentStabilization: rentStabilizationPolicy,
    techCount: accum.techBuildings,
    portCount: accum.portBuildings,
    maritimeCount: accum.maritimeBuildings,
    resortCount: accum.resortBuildings,
    nightlifeCount: accum.nightlifeBuildings,
    collegeCount: accum.collegeBuildings,
  });
  const traitFx = emergentTraitEffects(emergent.traits);
  const traitAffordabilityDrag = emergent.housingPressurePct >= 70 ? Math.min(8, Math.round((emergent.housingPressurePct - 65) * 0.25)) : 0;

  const affordabilityPct = clamp(
    Math.round(
      baseAffordability +
        transitBonus +
        freeTransitBonus +
        multiFamilyBonus +
        inclusionaryBonus +
        rentStabilizationBonus -
        traitAffordabilityDrag
    ),
    0,
    100
  );

  // Priority: blighted > affordability_squeeze > heritage_quarter > gentrifying > balanced
  let status: NeighborhoodStatus = 'balanced';
  if (blightPct >= 35) {
    status = 'blighted';
  } else if (accum.residentialCount > 0 && avgLandValue >= 76 && affordabilityPct < 42) {
    status = 'affordability_squeeze';
  } else if (heritageScore >= 48 && blightPct < 25) {
    status = 'heritage_quarter';
  } else if (avgLandValue >= 72 && affordabilityPct >= 42) {
    status = 'gentrifying';
  }

  // Multipliers
  let tourismHeritageMult = 1.0;
  if (status === 'blighted') {
    tourismHeritageMult = 0.9;
  } else if (heritageScore >= 35 || preservePolicy || idTourism > 0 || traitFx.tourismMultBonus > 0) {
    const scoreBoost = clamp((heritageScore - 25) / 75, 0, 1) * 0.22;
    const policyBoost = preservePolicy ? 0.06 : 0;
    const leisureBoost = district?.specialization === 'tourism_leisure' ? 0.07 : 0;
    const rawTourism = Math.max(1.04, 1.0 + scoreBoost + policyBoost + leisureBoost + idTourism + traitFx.tourismMultBonus); // [feat-district-identity] + idTourism
    tourismHeritageMult = Number(clamp(rawTourism, 1.0, 1.35).toFixed(2));
  }

  let laborStaffingMult = 1.0;
  if (status === 'blighted') {
    laborStaffingMult = 0.86;
  } else if (status === 'affordability_squeeze') {
    const squeezeSeverity = clamp((42 - affordabilityPct) / 28, 0, 1);
    laborStaffingMult = Number(clamp(0.95 - squeezeSeverity * 0.11, 0.84, 0.95).toFixed(2));
  } else if (avgLandValue >= 72 && affordabilityPct >= 42) {
    const gentStrength = clamp(
      ((avgLandValue - 72) / 24) * 0.5 + ((affordabilityPct - 42) / 50) * 0.5,
      0,
      1
    );
    laborStaffingMult = Number(clamp(1.02 + gentStrength * 0.04, 1.02, 1.06).toFixed(2));
  }
  // [feat-district-identity]
  if (idStaffing > 0 && status !== 'blighted') laborStaffingMult = Number((laborStaffingMult + idStaffing).toFixed(2));
  if (traitFx.staffingBonus > 0 && status !== 'blighted') {
    laborStaffingMult = Number((laborStaffingMult + traitFx.staffingBonus).toFixed(2));
  }
  // [/feat-district-identity]

  return {
    status,
    avgBuildingAgeYears,
    heritageScore,
    historicLotCount: accum.historicLotCount,
    blightPct,
    affordabilityPct,
    tourismHeritageMult,
    laborStaffingMult,
    emergentTraits: emergent.traits,
    housingPressurePct: emergent.housingPressurePct,
    commuterDemandMult: emergent.commuterDemandMult,
  };
}

/**
 * Evaluates per-district and civ-wide Neighborhood Evolution:
 * building age & heritage accrual, Historic Preservation auto-marking, Tourism & Heritage multipliers,
 * high-Land-Value gentrification vs. workforce affordability squeeze, and urban blight/revitalization.
 *
 * Operates in O(|civOwnedTiles|) with zero full-map scans when `opts.civOwnedTiles` is supplied.
 */
export function evaluateNeighborhoods(
  ctx: WorldContext,
  civ: Civilization,
  opts?: NeighborhoodEvalOptions
): NeighborhoodCivReport {
  const advanceTick = Boolean(opts?.advanceTick);
  const disastersEnabled = isCrisisEnabled(ctx, 'disasters');
  // Building age is a yearly rule, so it runs on the pace (gameplay) clock (`paceYearTicks`, 96 ticks a year in
  // production, sim/calendar.ts), not the season cycle: Historic Preservation designates after 10 pace years (960
  // ticks, ~22 min at 1x), heritage points grow per pace year, and `builtYear` stamps from older saves (pace years)
  // still compare.
  const currentYear = Number.isFinite(ctx.paceYear) ? ctx.paceYear : Number.isFinite(ctx.year) ? ctx.year : 1;

  const districtById = new Map<number, CityDistrict>();
  const bucketByDistrictId = new Map<number, NeighborhoodBucketAccum>();
  const districts = ctx.districts ?? [];
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    districtById.set(d.id, d);
    if (d.civId === civ.id) {
      bucketByDistrictId.set(d.id, createBucketAccum(d));
    }
  }
  const unassignedBucket = createBucketAccum(undefined);

  const visitTile = (t: Tile): void => {
    if (t.ownerCivId !== civ.id) return;

    if (advanceTick && !disastersEnabled) {
      t.blightLevel = 0;
    }

    const district =
      t.districtId !== null && t.districtId !== undefined
        ? districtById.get(t.districtId)
        : undefined;
    const bucket =
      district && district.civId === civ.id
        ? bucketByDistrictId.get(district.id)!
        : unassignedBucket;

    const isPrimary = !isMultiTile(t) || isMultiTilePrimary(t);
    if (!isPrimary) return;

    if (t.buildProgress < 100 || !isNeighborhoodBuildingStructure(t.structure)) {
      // A lot under (re)construction, in ruins or cleared is not the old building any more: the next
      // completed structure is stamped fresh and starts unblighted.
      if (advanceTick) {
        if (t.builtYear !== undefined) t.builtYear = undefined;
        if (t.blightLevel !== undefined) t.blightLevel = undefined; // undefined = unblighted; keeps packed and full saves identical
      }
      if (t.historic && t.structure !== 'none') {
        bucket.historicLotCount++;
      }
      return;
    }

    let syncHistoric = false;
    let syncBlight = false;

    if (advanceTick && t.builtYear === undefined) {
      t.builtYear = currentYear;
    }

    const age = Math.max(0, currentYear - (t.builtYear ?? currentYear));

    if (advanceTick && (district?.policies.historicPreservation || district?.specialization === 'historic_waterfront' /* [feat-district-identity] */ || civ.ordinances?.historic_zone) && age >= 10 && !t.historic) {
      t.historic = true;
      syncHistoric = true;
    }

    if (advanceTick) {
      if (disastersEnabled) {
        const renewalActive = isDistrictRenewalActive(ctx, district);
        const delta = computeBlightTickDelta(ctx, t, district, renewalActive);
        if (delta !== 0) {
          t.blightLevel = clamp((t.blightLevel ?? 0) + delta, 0, 100);
          syncBlight = true;
        }
      } else {
        t.blightLevel = 0;
        syncBlight = true;
      }

      if (ctx.tiles && (syncHistoric || syncBlight || isMultiTile(t))) {
        syncMultiTileFootprint(ctx.tiles, t, syncHistoric, syncBlight);
      }
    }

    bucket.buildingCount++;
    bucket.totalAgeYears += age;
    // [feat-district-identity]
    if (district && isIdentitySpec(district.specialization)) {
      if (isCultureVenue(t.structure)) bucket.cultureVenues++;
      if (isNightMarketVenue(t.structure)) bucket.nightVenues++;
    }
    // [/feat-district-identity]
    if (isTechHubStructure(t.structure)) bucket.techBuildings++;
    if (isPortDistrictStructure(t.structure)) bucket.portBuildings++;
    if (isMaritimeAnchorStructure(t.structure)) bucket.maritimeBuildings++;
    if (isResortStripStructure(t.structure)) bucket.resortBuildings++;
    if (isNightlifeStripStructure(t.structure)) bucket.nightlifeBuildings++;
    if (isCollegeTownStructure(t.structure)) bucket.collegeBuildings++;

    if (t.historic) {
      bucket.historicLotCount++;
    }

    const heritagePts =
      t.structure === 'cemetery' && t.cemeteryConsecrated
        ? 4
        : computeBuildingHeritagePoints(t, age, civ.era);
    if (heritagePts > 0) {
      bucket.totalHeritagePts += heritagePts;
      bucket.heritageBuildingCount++;
    }

    const effectiveBlight = disastersEnabled ? clamp(t.blightLevel ?? 0, 0, 100) : 0;
    bucket.totalBlightLevel += effectiveBlight;
    if (effectiveBlight >= 35) {
      bucket.blightedBuildingCount++;
    }

    bucket.totalLandValue += t.landValue ?? 50;
    bucket.totalTransitCoverage += t.transitCoverage ?? 0;

    const zoneCat = getStructureZoneCategory(t.structure);
    if (isVacant(t) && isClosableBusiness(t.structure)) {
      if (zoneCat === 'commercial') bucket.closedShops++;
      else bucket.closedFactories++;
    }
    if (zoneCat === 'residential' || zoneCat === 'mixed' || t.structure === 'loft_apartments') {
      bucket.residentialCount++;
      bucket.totalHomeSmog += t.pollution ?? 0;
      if (t.safetyCoverage === false || (t.crimeRisk ?? 0) >= 50) bucket.unsafeHomes++;
      if (
        t.structure === 'apartment' ||
        t.structure === 'townhouse' ||
        t.structure === 'mixed_block' ||
        t.structure === 'mixed_tower' ||
        t.structure === 'loft_apartments'
      ) {
        bucket.multiFamilyCount++;
      }
    }
  };

  const civOwnedTiles = opts?.civOwnedTiles;
  if (civOwnedTiles) {
    for (let i = 0; i < civOwnedTiles.length; i++) {
      visitTile(civOwnedTiles[i]);
    }
  } else {
    const rows = ctx.tiles ?? [];
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        visitTile(row[x]);
      }
    }
  }

  const districtReports: DistrictNeighborhoodReport[] = [];
  let totalBuildings = 0;
  let totalAgeAll = 0;
  let totalHistoricAll = unassignedBucket.historicLotCount;
  let weightedHeritage = 0;
  let weightedBlight = 0;
  let weightedAffordability = 0;
  let weightedTourismMult = 0;
  let weightedLaborMult = 0;
  let closedShopsAll = unassignedBucket.closedShops;
  let closedFactoriesAll = unassignedBucket.closedFactories;

  const citywideHistoric = Boolean(civ.ordinances?.historic_zone);
  for (const [districtId, accum] of bucketByDistrictId.entries()) {
    const d = accum.district!;
    const m = finalizeBucketMetrics(accum, citywideHistoric, civ.era);
    districtReports.push({
      districtId,
      districtName: d.name,
      status: m.status,
      avgBuildingAgeYears: m.avgBuildingAgeYears,
      heritageScore: m.heritageScore,
      historicLotCount: m.historicLotCount,
      blightPct: m.blightPct,
      affordabilityPct: m.affordabilityPct,
      tourismHeritageMult: m.tourismHeritageMult,
      laborStaffingMult: m.laborStaffingMult,
      closedShops: accum.closedShops,
      closedFactories: accum.closedFactories,
      homeCount: accum.residentialCount,
      homeSmog: accum.residentialCount > 0 ? Math.round(accum.totalHomeSmog / accum.residentialCount) : 0,
      homeUnsafePct:
        accum.residentialCount > 0 ? Math.round((accum.unsafeHomes / accum.residentialCount) * 100) : 0,
      // [feat-district-identity]
      identityBuildings: accum.buildingCount,
      identityCultureVenues: accum.cultureVenues,
      identityNightVenues: accum.nightVenues,
      // [/feat-district-identity]
      emergentTraits: m.emergentTraits,
      housingPressurePct: m.housingPressurePct,
      commuterDemandMult: m.commuterDemandMult,
    });
    closedShopsAll += accum.closedShops;
    closedFactoriesAll += accum.closedFactories;
    totalHistoricAll += m.historicLotCount;
    if (accum.buildingCount > 0) {
      const w = accum.buildingCount;
      totalBuildings += w;
      totalAgeAll += accum.totalAgeYears;
      weightedHeritage += m.heritageScore * w;
      weightedBlight += m.blightPct * w;
      weightedAffordability += m.affordabilityPct * w;
      weightedTourismMult += m.tourismHeritageMult * w;
      weightedLaborMult += m.laborStaffingMult * w;
    }
  }

  if (unassignedBucket.buildingCount > 0) {
    const um = finalizeBucketMetrics(unassignedBucket, citywideHistoric, civ.era);
    const w = unassignedBucket.buildingCount;
    totalBuildings += w;
    totalAgeAll += unassignedBucket.totalAgeYears;
    weightedHeritage += um.heritageScore * w;
    weightedBlight += um.blightPct * w;
    weightedAffordability += um.affordabilityPct * w;
    weightedTourismMult += um.tourismHeritageMult * w;
    weightedLaborMult += um.laborStaffingMult * w;
  }

  const report: NeighborhoodCivReport =
    totalBuildings > 0
      ? {
          civId: civ.id,
          avgBuildingAgeYears: Number((totalAgeAll / totalBuildings).toFixed(1)),
          heritageScore: clamp(Math.round(weightedHeritage / totalBuildings), 0, 100),
          historicLotCount: totalHistoricAll,
          blightPct: clamp(Math.round(weightedBlight / totalBuildings), 0, 100),
          affordabilityPct: clamp(Math.round(weightedAffordability / totalBuildings), 0, 100),
          tourismHeritageMult: Number((weightedTourismMult / totalBuildings).toFixed(2)),
          laborStaffingMult: Number((weightedLaborMult / totalBuildings).toFixed(2)),
          closedShops: closedShopsAll,
          closedFactories: closedFactoriesAll,
          districtReports,
        }
      : {
          civId: civ.id,
          avgBuildingAgeYears: 0,
          heritageScore: 0,
          historicLotCount: totalHistoricAll,
          blightPct: 0,
          affordabilityPct: 75,
          tourismHeritageMult: 1.0,
          laborStaffingMult: 1.0,
          districtReports,
        };

  civ.neighborhoodReport = report;
  return report;
}

/**
 * Returns false if the tile is designated Historic OR belongs to a district with
 * `policies.historicPreservation === true` while holding a standing non-ruin structure.
 */
export function canRedevelopTile(
  ctx: Pick<WorldContext, 'districts'> & Partial<Pick<WorldContext, 'civs' | 'getCiv'>>,
  tile: Tile
): boolean {
  if (tile.historic === true) return false;
  if (tile.structure !== 'none' && tile.structure !== 'ruins' && tile.ownerCivId !== null) {
    let owner: Civilization | undefined;
    if (ctx.getCiv) {
      owner = ctx.getCiv(tile.ownerCivId);
    } else if (ctx.civs) {
      for (let i = 0; i < ctx.civs.length; i++) {
        if (ctx.civs[i].id === tile.ownerCivId) {
          owner = ctx.civs[i];
          break;
        }
      }
    }
    if (owner?.ordinances?.historic_zone) return false;
  }
  if (tile.districtId !== null && tile.districtId !== undefined) {
    const districts = ctx.districts ?? [];
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      if (d.id === tile.districtId) {
        if (
          (d.policies.historicPreservation === true ||
            d.policies.historicHeightCap === true ||
            d.specialization === 'historic_waterfront' /* [feat-district-identity] */) &&
          tile.structure !== 'none' &&
          tile.structure !== 'ruins'
        ) {
          return false;
        }
        break;
      }
    }
  }
  return true;
}

/**
 * Launches a 55-Gold Urban Renewal Grant in `districtId` (free when `ctx.infiniteMana` is true):
 * clears `blightLevel = 0`, cuts `wasteLoad` and `crimeRisk` by 25 on all tiles in the district, shields the
 * district from new blight for `DISTRICT_RENEWAL_GRANT_TICKS`, and records a Chronicle entry.
 */
export function triggerDistrictRenewalGrant(
  ctx: WorldContext,
  districtId: number,
  civId = ctx.chosenCivId
): DistrictRenewalGrantResult {
  const civ =
    typeof ctx.getCiv === 'function'
      ? ctx.getCiv(civId)
      : ctx.civs?.find((c) => c.id === civId);
  if (!civ || !civ.isAlive) {
    return {
      ok: false,
      clearedTiles: 0,
      goldCost: 0,
      reason: 'Civilization not found.',
    };
  }

  const district = (ctx.districts ?? []).find((d) => d.id === districtId && d.civId === civId);
  if (!district) {
    return {
      ok: false,
      clearedTiles: 0,
      goldCost: 0,
      reason: 'District does not belong to this civilization.',
    };
  }

  const goldCost = ctx.infiniteMana ? 0 : DISTRICT_RENEWAL_GRANT_GOLD_COST;
  if (!ctx.infiniteMana && civ.gold < DISTRICT_RENEWAL_GRANT_GOLD_COST) {
    return {
      ok: false,
      clearedTiles: 0,
      goldCost: DISTRICT_RENEWAL_GRANT_GOLD_COST,
      reason: `Insufficient treasury Gold (requires ${DISTRICT_RENEWAL_GRANT_GOLD_COST} Gold).`,
    };
  }

  if (!ctx.infiniteMana) {
    civ.gold -= DISTRICT_RENEWAL_GRANT_GOLD_COST;
  }

  let blightedCleared = 0;
  let districtTileCount = 0;
  let focusTile: Coord | undefined;
  let hasStructureFocus = false;

  const rows = ctx.tiles ?? [];
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.districtId !== district.id) continue;
      districtTileCount++;
      if (!focusTile || (!hasStructureFocus && t.structure !== 'none')) {
        focusTile = { x: t.x, y: t.y };
        if (t.structure !== 'none') hasStructureFocus = true;
      }
      if ((t.blightLevel ?? 0) > 0) {
        blightedCleared++;
      }
      t.blightLevel = 0;
      t.wasteLoad = Math.max(0, (t.wasteLoad ?? 0) - 25);
      t.crimeRisk = Math.max(0, (t.crimeRisk ?? 0) - 25);
      t.landValue = clamp((t.landValue ?? 50) + 8, 5, 100);
      ctx.markTileDirty?.(t.x, t.y);
    }
  }

  const clearedTiles = blightedCleared > 0 ? blightedCleared : districtTileCount;
  district.renewalUntilTick = (ctx.totalTicks ?? 0) + DISTRICT_RENEWAL_GRANT_TICKS;

  ctx.addChronicle?.(
    `Urban Renewal Grant revitalized ${district.name}, clearing blight and shielding it from new blight for ${DISTRICT_RENEWAL_GRANT_TICKS} ticks.`,
    'good',
    focusTile
  );

  evaluateNeighborhoods(ctx, civ);

  return {
    ok: true,
    clearedTiles,
    goldCost,
  };
}

export function getInclusionaryTaxMult(district: CityDistrict | undefined): number {
  return district?.policies.inclusionaryZoning ? 0.92 : 1.0;
}

export function formatNeighborhoodStatusLabel(status: NeighborhoodStatus): string {
  switch (status) {
    case 'balanced':
      return 'Balanced';
    case 'heritage_quarter':
      return 'Heritage Quarter';
    case 'gentrifying':
      return 'Gentrifying';
    case 'affordability_squeeze':
      return 'Affordability Squeeze';
    case 'blighted':
      return 'Blighted';
  }
}

export function cloneNeighborhoodReport(
  r?: NeighborhoodCivReport
): NeighborhoodCivReport | undefined {
  if (!r) return undefined;
  return {
    ...r,
    districtReports: Array.isArray(r.districtReports)
      ? r.districtReports.map((d) => ({ ...d }))
      : [],
  };
}
