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
} from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';

export const DISTRICT_RENEWAL_GRANT_GOLD_COST = 55;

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
    case 'courthouse':
    case 'university':
    case 'academy':
    case 'grand_central':
    case 'lighthouse':
    case 'observation_tower':
    case 'botanical_dome':
    case 'stadium':
    case 'park':
    case 'post_office':
    case 'hospital':
    case 'school':
      return 11;
    case 'tavern':
    case 'market':
    case 'emporium':
    case 'bank':
    case 'stock_exchange':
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
  const earlyEraBonus = t.structureEra <= 2 ? 8 : t.structureEra === 3 ? 4 : 0;
  const eraSurvivalBonus = Math.min(9, Math.max(0, civEra - t.structureEra) * 3);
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
}

function finalizeBucketMetrics(accum: NeighborhoodBucketAccum): ComputedBucketMetrics {
  const district = accum.district;
  const preservePolicy = Boolean(district?.policies.historicPreservation);
  const inclusionaryPolicy = Boolean(district?.policies.inclusionaryZoning);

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

  const affordabilityPct = clamp(
    Math.round(
      baseAffordability +
        transitBonus +
        freeTransitBonus +
        multiFamilyBonus +
        inclusionaryBonus
    ),
    0,
    100
  );

  // Priority: blighted > affordability_squeeze > heritage_quarter > gentrifying > balanced
  let status: NeighborhoodStatus = 'balanced';
  if (blightPct >= 35) {
    status = 'blighted';
  } else if (avgLandValue >= 76 && affordabilityPct < 42) {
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
  } else if (heritageScore >= 35 || preservePolicy) {
    const scoreBoost = clamp((heritageScore - 25) / 75, 0, 1) * 0.22;
    const policyBoost = preservePolicy ? 0.06 : 0;
    const leisureBoost = district?.specialization === 'tourism_leisure' ? 0.07 : 0;
    const rawTourism = Math.max(1.04, 1.0 + scoreBoost + policyBoost + leisureBoost);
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

  return {
    status,
    avgBuildingAgeYears,
    heritageScore,
    historicLotCount: accum.historicLotCount,
    blightPct,
    affordabilityPct,
    tourismHeritageMult,
    laborStaffingMult,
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
  // Building age is elapsed time, so it runs on the pace clock (12 ticks a year, sim/calendar.ts), not the slow
  // visible calendar: Historic Preservation still designates after 10 pace years (120 ticks), heritage points grow
  // at the old rate, and `builtYear` stamps from saves made before calendar pacing (old calendar = pace clock) agree.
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

    if (advanceTick && district?.policies.historicPreservation && age >= 10 && !t.historic) {
      t.historic = true;
      syncHistoric = true;
    }

    if (advanceTick) {
      if (disastersEnabled) {
        const pollutedOrUnsafe =
          (t.pollution ?? 0) >= 58 ||
          (t.crimeRisk ?? 0) >= 60 ||
          (t.wasteLoad ?? 0) >= 60;
        if (pollutedOrUnsafe) {
          t.blightLevel = clamp((t.blightLevel ?? 0) + 12, 0, 100);
          syncBlight = true;
        } else if (
          t.sanitationCoverage ||
          t.safetyCoverage ||
          district?.policies.ecoDistrict ||
          (t.landValue ?? 45) >= 55
        ) {
          t.blightLevel = Math.max(0, (t.blightLevel ?? 0) - 10);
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

    if (t.historic) {
      bucket.historicLotCount++;
    }

    const heritagePts = computeBuildingHeritagePoints(t, age, civ.era);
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
    if (zoneCat === 'residential') {
      bucket.residentialCount++;
      if (t.structure === 'apartment' || t.structure === 'townhouse') {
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

  for (const [districtId, accum] of bucketByDistrictId.entries()) {
    const d = accum.district!;
    const m = finalizeBucketMetrics(accum);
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
    });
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
    const um = finalizeBucketMetrics(unassignedBucket);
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
export function canRedevelopTile(ctx: Pick<WorldContext, 'districts'>, tile: Tile): boolean {
  if (tile.historic === true) return false;
  if (tile.districtId !== null && tile.districtId !== undefined) {
    const districts = ctx.districts ?? [];
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      if (d.id === tile.districtId) {
        if (
          d.policies.historicPreservation === true &&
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
 * clears `blightLevel = 0`, cuts `wasteLoad` and `crimeRisk` by 25, lifts `landValue` by +8 on all
 * tiles in the district, and records a Chronicle entry.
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

  ctx.addChronicle?.(
    `Urban Renewal Grant revitalized ${district.name}, clearing blight and boosting property appeal.`,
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
