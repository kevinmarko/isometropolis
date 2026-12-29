// [feat-budget-emergency]
import {
  effectiveTaxSchedule,
  expressExtraVehicles,
  taxGrowthMult,
  taxExtraBuildTurn, // [review-fix] E3
} from './budget.ts';
import { MUNICIPAL_UNIT_CAP, takeHealthDrain } from './emergencyResponse.ts'; // [review-fix]
import { findWaterTaxiNetwork } from './canalsAndFlood.ts';
import { SUPPLY_CHAINS } from './exportContracts.ts';
import { getActiveDisasterModifiers } from './telegraphedDisasters.ts';
import {
  deathcareHealthPenalty,
  hasDeathcareRoadAccess,
  isHearseHome,
} from './deathcare.ts';
import { shelterMissingUtilities } from './homelessness.ts';
import { tradeRouteGoldFor } from './diplomacy.ts';
import { getMayorMandateModifiers } from './mayor.ts';
import { hpVisualCrossed } from './war/damageBucket.ts';
// [/feat-budget-emergency]
import {
  COLLECTION_RATE,
  LONG_HAUL_COLLECTION_RATE,
  RECYCLING_GENERATION_CUT,
  heavyWasteSiteCount,
  retireFullLandfills,
  settleWaste,
  wasteGenerationOf,
  wasteSiteCount,
} from './utilities/waste.ts';
import {
  getHealthCoverage,
  getServiceStrength,
  findServiceGap,
  isResidentialServiceTarget,
  serviceUpgradeCost,
  type ServiceGap,
  type ServiceKind,
} from './serviceCapacity.ts';
import { getCivExtensionTotals } from './serviceExtensions.ts';
import { COAL_MINE_DRAIN_PER_TICK, ERA_DEFS, OIL_DERRICK_DRAIN_PER_TICK, MAX_ERA, STRUCTURE_DEFS, coalSaleForPolicy, oilSaleForPolicy, getDepartmentBudgetMult, isViaductStation, getAiDefaultMultiTileDims, getMultiTileSize, getStructureDensityTier, getStructureZoneCategory, hasSubwayStation, isMegaWonder, isMultiTile, isMultiTilePrimary, lotCapacityMult, lotRadiusMult, eraWeight } from './constants.ts';
import {
  CitySystemsReport,
  cleanupRedundantRoadBlobs,
  connectSiteToRoadNetwork,
  createDefaultOrdinances,
  evaluateCitySystemsSteps,
  linkDisconnectedRoadIslands,
} from './citySystems.ts';
import { stepAiRivalryForCiv } from './aiRivalry.ts';
import { stepAiPackBuild } from './aiPackBuilds.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { isTileHeavyTrafficBanned } from './districts.ts';
// [feat-living-waterfronts] computer civs build small nature reserves and seaside leisure fronts (see stepAiLeisureBuild)
// [/feat-living-waterfronts]
import { computeActiveDealsEffects } from './deals.ts';
import { triggerCityCelebration } from './events.ts';
import { getCharterBuffModifiers, getFactionYieldModifiers } from './factions.ts';
import { noteSpectacleTourismGold } from './spectacles.ts';
// [feat-district-identity]
// [/feat-district-identity]
import {
  findCargoShipTargets,
  findCruiseShipTargets,
  isNavigableWater,
  isRoadPassable,
} from './maritime.ts';
import {
  computeStreetFestivalBonuses,
  evaluateDeityPerkTier,
  getDeityModifiers,
} from './pantheon.ts';
import { getSeasonalModifiers } from './seasons.ts';
import {
  ensureCityBills,
  paysRunningCosts,
  settleCityBills,
} from './runningCosts.ts';
import { 
  employedShare, ensureCityMarket,
  stepCityMarket,
} from './cityMarket.ts';
import { computeRegionalPrices } from './regional.ts';
import { MAX_TRANSIT_FLEET } from './transitEconomics.ts';
import { canRedevelopTile } from './neighborhoods.ts';
import { sewageHealthPenalty, sewagePlagueMult } from './utilities/water.ts';
import { AI_HIGHWAY_CFG, aiBuildElevatedHighway, aiBuildInterchange, importGoldNeeded, payWithImports } from './highwayBuild.ts';
import { isThroughRoad, isWideRoad, wideRoadRoom } from './roadWidening.ts';
import {
  stepWorkforceAndMigrationTick,
} from './workforce.ts';
import { autoCurateArtifactsInWorld, collectCuratableLandmarkTiles, isFerryLineOperational } from './tourism.ts';
import { CityDistrict, Civilization, EraId, MAP_SIZE, StructureType, Tile, ToolId, UnitRole, UtilityShortage, WorldContext, type Coord, type TradeRoute } from '../types.ts';
import { computeIndustrialNeeds } from './industrialNeeds.ts';
import { isVacant } from './vacancy.ts';
import { isProblemTile, worstProblemSpot, type ProblemKind } from './problemSpots.ts';
import { noteElementsTile } from './elements.ts';
import { stepAiClimateWorks } from './aiClimateWorks.ts';
import { stepAiFreightRoads } from './aiFreightRoads.ts';
import {
  FISHING_WHARF_BOAT_CAP,
  FISH_MIGRATION_INTERVAL_TICKS,
  civFishesShoals,
  fishingHubBoatCapacity,
  isFishingHub,
  pickBoatDockWater,
  stepFishingWharfAndCanneryTick,
  stepSeasonalFishMigration,
} from './fishing.ts';
import { countNonWildlifeUnits, lodgeNeedingHunter, stepHerds } from './hunting.ts';
import { makeRoomForSpecialist } from './foodSources.ts';
import {
  LATE_KINGDOMS_POP,
  isLateKingdoms,
  plagueHealthPenalty,
  EMIGRATION_HOME_SCORE_FLOOR,
  EMIGRATION_MAX_RATE,
  emigrationPoorness,
  computeProjectedPopDelta,
} from './ai/popGrowth.ts';
export {
  LATE_KINGDOMS_POP,
  isLateKingdoms,
  plagueHealthPenalty,
  EMIGRATION_HOME_SCORE_FLOOR,
  EMIGRATION_MAX_RATE,
  emigrationPoorness,
  computeProjectedPopDelta,
};
import {
  AI_GROWTH_CFG,
  type AiScaleKey,
  aiScaledTarget,
  aiMaxBlueprints,
  aiTownHallCap,
  aiTownCharterFee,
  aiCharterReserve,
  aiComfortableTreasury,
  aiMaxAgentsPerCiv,
  type AiPlanOpts,
} from './ai/aiGrowthConfig.ts';
export {
  AI_GROWTH_CFG,
  type AiScaleKey,
  aiScaledTarget,
  aiMaxBlueprints,
  aiTownHallCap,
  aiTownCharterFee,
  aiCharterReserve,
  aiComfortableTreasury,
  aiMaxAgentsPerCiv,
  type AiPlanOpts,
};
import {
  setTerritoryRecalcOverride,
  recalculateTerritories,
} from './ai/territoryRecalc.ts';
export {
  setTerritoryRecalcOverride,
  recalculateTerritories,
};
import { createEmptyReport, pickArchetypeForZone, isArchetypeValidForZoneTier, type DetailedRciDemand, computeDetailedRciDemand, computeRciDemand } from './ai/zoneDemand.ts';
export {
  pickArchetypeForZone,
  isArchetypeValidForZoneTier,
  type DetailedRciDemand,
  computeDetailedRciDemand,
  computeRciDemand,
};

/**
 * Fallback structure stats for Phase 4 buildings (`fishing_wharf`, `cannery`) while B4 registers them in
 * `STRUCTURE_DEFS` in `src/sim/constants.ts`. Automatically yields to `STRUCTURE_DEFS[kind]` once present.
 */
import { type CivStructureCounts, type EconomyBreakdown, getStructureDefSafe, inBounds, clamp, hasNearbyTile, createEmptyCounts, servicePlazaGoldAt, accumulateStructureCount, civMinesCoal, civPumpsOil, computeRawYields, computeEconomyBreakdown, evaluateTileUpgradeFactors } from './ai/civEconomy.ts';
export {
  type CivStructureCounts,
  type EconomyBreakdown,
  createEmptyCounts,
  servicePlazaGoldAt,
  accumulateStructureCount,
  civMinesCoal,
  civPumpsOil,
  computeEconomyBreakdown,
};
import {
  placeAiStructure,
  siteSharedScore,
  findBuildSiteForCiv,
} from './ai/siteScoring.ts';
export {
  placeAiStructure,
  siteSharedScore,
  findBuildSiteForCiv,
};
import {
  BEACH_WELLBEING_CAP,
  parcelMemberMismatchesOrigin,
  isVehicleUnitRole,
  syncMultiTileProgressAndLevels,
  advanceConstructionSite,
  isHabitBlockTileForCiv,
  hasDirectRoadFrontage,
  highestSupportedTier,
  growNightlifeQuarters,
  processZonesForCiv,
  EMIGRATION_MIN_HOMES,
  VACANT_REPLACEMENT_DEMAND,
  runBusinessTurnover,
  ZONE_UPGRADE_MIN_DEMAND,
  SKYSCRAPER_UPGRADE_MIN_DEMAND,
  REZONE_CONVERSION_MIN_DEMAND,
  ORGANIC_REDEV_INTERVAL_TICKS,
  SKYSCRAPER_BLIGHT_COLLAPSE_THRESHOLD,
  isProtectedSkyscraper,
  MARKET_DECLINE_CHANCE,
  MARKET_CATASTROPHIC_DECLINE_CHANCE,
} from './ai/zoneGrowth.ts';
export {
  hasDirectRoadFrontage,
  highestSupportedTier,
  growNightlifeQuarters,
  processZonesForCiv,
  EMIGRATION_MIN_HOMES,
  VACANT_REPLACEMENT_DEMAND,
  runBusinessTurnover,
  ZONE_UPGRADE_MIN_DEMAND,
  SKYSCRAPER_UPGRADE_MIN_DEMAND,
  REZONE_CONVERSION_MIN_DEMAND,
  ORGANIC_REDEV_INTERVAL_TICKS,
  SKYSCRAPER_BLIGHT_COLLAPSE_THRESHOLD,
  isProtectedSkyscraper,
  MARKET_DECLINE_CHANCE,
  MARKET_CATASTROPHIC_DECLINE_CHANCE,
};

export function checkAndAdvanceEra(ctx: WorldContext, civ: Civilization): boolean {
  if (!civ.isAlive || civ.era >= MAX_ERA) return false;
  const nextEra = (civ.era + 1) as EraId;
  const def = ERA_DEFS[nextEra];
  if (civ.knowledge < def.knowledgeReq || civ.population < def.popReq) {
    return false;
  }

  civ.era = nextEra;
  // Upgrade town hall & key landmarks visually + restore HP
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = ctx.tiles[y][x];
      if (t.ownerCivId === civ.id && (t.structure === 'aqueduct' || t.waterPipe)) {
        t.structureEra = nextEra;
        ctx.markTileDirty?.(x, y);
        if (t.structure === 'aqueduct') {
          t.waterPipe = true;
          t.maxHp = Math.round(STRUCTURE_DEFS.aqueduct.maxHp * (1 + (nextEra - 1) * 0.35 + (t.level - 1) * 0.25));
          t.hp = t.maxHp;
        }
      }
      if (t.ownerCivId === civ.id && t.structure !== 'none' && t.structure !== 'ruins') {
        if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
        if (
          canRedevelopTile(ctx, t) &&
          (t.structure === 'town_hall' ||
            t.structure === 'shrine' ||
            t.structure === 'wonder' ||
            t.structure === 'academy' ||
            t.structure === 'forge' ||
            t.structure === 'amphitheater' ||
            t.structure === 'mage_tower' ||
            t.structure === 'granary' ||
            t.structure === 'hospital' ||
            t.structure === 'aqueduct' ||
            t.structure === 'gate' ||
            t.structure === 'airdock' ||
            t.structure === 'bank' ||
            t.structure === 'emporium' ||
            t.structure === 'apartment' ||
            t.structure === 'warehouse' ||
            t.structure === 'factory' ||
            isMegaWonder(t.structure) ||
            ctx.rng() < 0.7)
        ) {
          t.structureEra = nextEra;
        }
        const { w: mw, h: mh } = getMultiTileSize(t);
        const areaMult = 1 + (mw * mh - 1) * 0.35;
        const nextMaxHp = Math.round(
          getStructureDefSafe(t.structure).maxHp * (1 + (nextEra - 1) * 0.35 + (t.level - 1) * 0.25) * areaMult
        );
        for (let dy = 0; dy < mh; dy++) {
          for (let dx = 0; dx < mw; dx++) {
            const cell = ctx.tiles[y + dy]?.[x + dx];
            if (!cell) continue;
            cell.structureEra = t.structureEra;
            cell.maxHp = nextMaxHp;
            cell.hp = nextMaxHp;
            ctx.markTileDirty?.(x + dx, y + dy);
          }
        }
      }
    }
  }
  if (civ.capital) {
    ctx.spawnEffect({
      type: 'fireworks',
      x: civ.capital.x + 0.5,
      y: civ.capital.y + 0.5,
      timer: 2.6,
      maxTimer: 2.6,
      color: '#fde047',
      label: `${ERA_DEFS[nextEra].shortName}!`,
    });
  }
  if (nextEra >= 3) {
    ctx.addChronicle(
      `${civ.name} modernized its Aqueducts into pressurized Underground Water Mains & Pumping Stations!`,
      'good',
      civ.capital ?? undefined
    );
  }
  for (const u of ctx.units) {
    if (u.civId === civ.id) u.era = nextEra;
  }

  if (civ.capital) {
    ctx.spawnEffect({
      type: 'shockwave',
      x: civ.capital.x + 0.5,
      y: civ.capital.y + 0.5,
      timer: 1.2,
      maxTimer: 1.2,
      color: civ.accentColor,
      label: def.shortName,
    });
  }
  ctx.addFaith(25);
  ctx.addChronicle(
    `${civ.name} entered ${def.name}! New architecture & ${def.boatName}s unlocked!`,
    'good',
    civ.capital ?? undefined
  );
  if (civ.id === ctx.chosenCivId) {
    triggerCityCelebration(ctx, `${def.name}`, { parade: true, fireworks: true, force: true });
  }
  return true;
}

const UPGRADABLE_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'house',
  'townhouse',
  'villa',
  'apartment',
  'shophouse',
  'mixed_block',
  'mixed_tower',
  'farm',
  'market',
  'tavern',
  'bank',
  'emporium',
  'office_tower',
  'workshop',
  'warehouse',
  'factory',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'business_park',
  'showroom',
  'data_center',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
  'grand_hotel',
  'izakaya_alley',
  'jazz_club',
  'pool_hall',
  'card_room',
  'gay_bar',
  'rooftop_bar',
  'karaoke_tower',
  'loft_apartments',
  'craft_market',
  'gallery_loft',
]);

export interface AttractivenessPillar {
  id: 'housing' | 'jobs' | 'sustenance' | 'utilities' | 'livability' | 'taxes';
  label: string;
  icon: string;
  score: number;
  summary: string;
}

export interface BuildRecommendation {
  id: string;
  priority: 'critical' | 'high' | 'opportunity';
  icon: string;
  headline: string;
  detail: string;
  toolId: ToolId;
  buttonLabel: string;
  /** Map tile the recommendation is about (the problem, the underserved area, or the station to Upgrade); the HUD jumps there. */
  focus?: { x: number; y: number };
  /** Set when `focus` is on problem tiles of this kind (problemSpots.ts); the HUD outlines them after the jump. */
  problem?: ProblemKind;
  /** True when the action is on the building at `focus` (an Upgrade), so the HUD selects it instead of a build tool. */
  selectAtFocus?: boolean;
  /** Gold-only upgrade price when `selectAtFocus` upgrades an existing station. */
  upgradeCostGold?: number;
  /** Service rows only: residents this service does not reach. The Services layer fixes the row with the most first. */
  underserved?: number;
}

export interface CityAttractivenessReport {
  score: number;
  tierLabel: string;
  vacancy: number;
  potentialUtilityBeds: number;
  openJobs: number;
  unemployed: number;
  projectedGrowthPerTick: number;
  potentialGrowthIfHoused: number;
  rci: DetailedRciDemand;
  pillars: AttractivenessPillar[];
  recommendations: BuildRecommendation[];
}

const FACILITY_FIXES = [
  { need: 'road', toolId: 'civ_road', buttonLabel: '🛤️ Link Road', noun: 'a Road' },
  { need: 'power', toolId: 'civ_power', buttonLabel: '⚡ Add Power', noun: 'Power' },
  { need: 'water', toolId: 'civ_aqueduct', buttonLabel: '🚰 Add Water', noun: 'Water' },
] as const;

/**
 * The road, power or water tool that puts a cemetery, crematorium or shelter the city already has back to work, so the
 * advisor does not offer another building that would sit idle the same way. Roads first: they also carry the others.
 */
function facilityUtilityFix(ctx: WorldContext, civ: Civilization, coords: readonly Coord[] | undefined) {
  const lacking: { at: Coord; structure: StructureType; missing: readonly string[] }[] = [];
  for (const at of coords ?? []) {
    const t = ctx.tiles[at.y]?.[at.x];
    if (!t) continue;
    let missing: string[] = [];
    if (t.structure === 'homeless_shelter') {
      missing = shelterMissingUtilities(ctx.tiles, civ, t);
    } else if (t.structure === 'cemetery' || t.structure === 'crematorium') {
      if (!hasDeathcareRoadAccess(ctx.tiles, t)) missing.push('road');
      if (t.structure === 'crematorium' && !t.powered) missing.push('power');
      if (t.structure === 'crematorium' && !t.watered) missing.push('water');
    }
    if (missing.length > 0) lacking.push({ at, structure: t.structure, missing });
  }
  for (const fix of FACILITY_FIXES) {
    const hit = lacking.find((f) => f.missing.includes(fix.need));
    if (hit) return { ...fix, focus: { x: hit.at.x, y: hit.at.y }, structure: hit.structure };
  }
  return null;
}

export function computeCityAttractiveness(
  ctx: WorldContext,
  civ: Civilization,
  econOpt?: EconomyBreakdown,
  rciOpt?: DetailedRciDemand,
  tileStatsOpt?: { plaguedTiles: number; potentialUtilityBeds: number },
  /** Look up where problems are and where residents lack each service (HUD advisor; the per-tick sim call skips it). */
  opts?: { serviceGaps?: boolean }
): CityAttractivenessReport {
  const econ = econOpt ?? computeEconomyBreakdown(ctx, civ);
  const sys = econ.systems;
  const rci = rciOpt ?? computeDetailedRciDemand(ctx, civ, sys);

  let plaguedTiles = 0;
  let potentialUtilityBeds = 0;
  const problemTiles: Record<ProblemKind, Coord[]> = { plague: [], trash: [], road: [], power: [], water: [] };
  const PROBLEM_KINDS = Object.keys(problemTiles) as ProblemKind[];
  if (tileStatsOpt) {
    plaguedTiles = tileStatsOpt.plaguedTiles;
    potentialUtilityBeds = tileStatsOpt.potentialUtilityBeds;
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = ctx.tiles[y][x];
        if (t.ownerCivId !== civ.id) continue;
        if (t.plagueTimer > 0) plaguedTiles++;
        if (opts?.serviceGaps) {
          for (const kind of PROBLEM_KINDS) if (isProblemTile(t, kind)) problemTiles[kind].push({ x, y });
        }
        if (
          t.buildProgress >= 100 &&
          !isVacant(t) &&
          isMultiTilePrimary(t) &&
          (t.missingUtility === 'road' ||
            t.missingUtility === 'water' ||
            t.missingUtility === 'power') &&
          (getStructureZoneCategory(t.structure) === 'residential' ||
            getStructureZoneCategory(t.structure) === 'mixed')
        ) {
          const def = STRUCTURE_DEFS[t.structure];
          const baseBeds = def.housing + (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 4;
          const multLost = t.missingUtility === 'road' ? 0.45 : t.missingUtility === 'water' ? 0.28 : 0.22;
          potentialUtilityBeds += Math.max(1, Math.round(baseBeds * multLost));
        }
      }
    }
  }

  const vacancy = Math.max(0, civ.housingCap - civ.population);
  const openJobs = sys.jobsAvailable - sys.workforce;
  const unemployed = Math.max(0, -openJobs);
  const taxRate = clamp(Math.round(civ.taxRate ?? 9), 4, 16);

  // 6 Clear Desirability Pillars (0..100)
  const housingScore =
    vacancy <= 0
      ? 12
      : clamp(Math.round(42 + Math.min(58, (vacancy / Math.max(10, civ.population * 0.2)) * 58)), 24, 100);
  const jobsScore =
    openJobs >= 12
      ? clamp(82 + Math.round(openJobs * 0.35), 82, 100)
      : openJobs >= -10
        ? 78
        : clamp(72 + Math.round(openJobs * 0.95), 14, 68);
  const foodPart =
    civ.food < 10 ? 10 : econ.netFoodPerTick < 0 ? 36 : clamp(68 + Math.round(econ.netFoodPerTick * 2.2), 68, 100);
  const goodsPart = clamp(sys.supplyChainPct, 25, 100);
  const sustenanceScore = Math.round(foodPart * 0.62 + goodsPart * 0.38);

  const roadPart = sys.connectedRoadPct;
  const waterPart = sys.waterStageActive ? sys.wateredPct : Math.max(85, sys.wateredPct);
  const powerPart = sys.powerStageActive ? sys.poweredPct : 92;
  const utilitiesScore = Math.round(roadPart * 0.35 + waterPart * 0.35 + powerPart * 0.3);

  const factionMods = getFactionYieldModifiers(civ);
  const charterMods = getCharterBuffModifiers(civ);
  // civ.health already includes the Eco Wardens bonus (applied once, in stepCivilizationsTick's rawHealth).
  const effHealth = clamp(civ.health + charterMods.healthBonus, 0, 100);
  const effTransit = clamp(sys.transitPct + charterMods.transitBoost, 0, 100);
  const effPollution = Math.max(0, sys.avgPollution + charterMods.pollDelta);

  const peakReport = civ.utilityPeakReport;
  const gridLivabilityDrag =
    peakReport?.gridStatus === 'grid_blackout'
      ? peakReport.priorityMode === 'protect_homes'
        ? 5
        : 14
      : peakReport?.gridStatus === 'rolling_brownouts'
        ? peakReport.priorityMode === 'protect_homes'
          ? 2
          : peakReport.priorityMode === 'protect_industry'
            ? 9
            : 6
        : 0;
  const waterLivabilityDrag =
    peakReport?.waterStatus === 'low_pressure'
      ? 4
      : peakReport?.waterStatus === 'summer_drawdown'
        ? 2
        : 0;

  const demo = sys.demographics ?? civ.demographics;
  let seniorCareLivabilityDelta = 0;
  if (demo && demo.seniorCareDemandFactor >= 1.15) {
    const avgCareAccess =
      econ.counts.residential > 0
        ? (demo.hospitalAccessPct + demo.parkAccessPct + demo.transitAccessPct) / 3
        : (demo.parkAccessPct + demo.transitAccessPct) / 2;
    if (avgCareAccess < 55 && ctx.crisisSettings?.enabled !== false) {
      seniorCareLivabilityDelta = -Math.min(
        12,
        Math.round((55 - avgCareAccess) * 0.22 * demo.seniorCareDemandFactor)
      );
    } else if (avgCareAccess >= 70) {
      seniorCareLivabilityDelta = Math.min(4, Math.round((avgCareAccess - 65) * 0.12));
    }
  }

  // Parks, biodomes and hospitals within reach of homes make a city a nicer place to live (up to +-6 here).
  const amenityLivabilityDelta =
    econ.counts.residential > 0 && demo
      ? Math.max(-6, Math.min(6, (demo.parkAccessPct - 50) * 0.08 + (demo.hospitalAccessPct - 50) * 0.04))
      : 0;

  const themeParkHappinessBoost = Math.min(8, (civ.themeParkSynergy?.happinessBonus ?? 0) * 0.4);
  const livabilityScore = clamp(
    Math.round(
      effHealth * 0.46 +
        sys.avgLandValue * 0.32 +
        sys.educationLevel * 0.14 +
        effTransit * 0.14 +
        Math.min(BEACH_WELLBEING_CAP, civ.beachWellbeing ?? 0) +
        themeParkHappinessBoost +
        amenityLivabilityDelta -
        effPollution * 0.22 -
        sys.avgCrime * 0.18 -
        gridLivabilityDrag -
        waterLivabilityDrag +
        seniorCareLivabilityDelta
    ),
    10,
    100
  );
  const taxScore = clamp(Math.round(78 + (9 - taxRate) * 5.5), 18, 100);

  // Overall Desirability reflects how strongly people WANT to live here (independent of whether beds are full!)
  const regionalAppealDelta =
    Math.round((civ.regionalCompetition?.poachedWorkersDelta ?? 0) * 0.5) +
    Math.min(8, (civ.regionalTrophies ?? 0) * 2);
  const score = clamp(
    Math.round(
      jobsScore * 0.26 +
        sustenanceScore * 0.22 +
        utilitiesScore * 0.2 +
        livabilityScore * 0.2 +
        taxScore * 0.12
    ) +
      factionMods.appealDelta +
      regionalAppealDelta,
    5,
    100
  );

  const seasonMods = getSeasonalModifiers(ctx.season);
  const deityMods = getDeityModifiers(
    civ.deityAspect,
    civ.deityPerkTier ?? 1,
    (civ.festivalTimer ?? 0) > 0
  );
  const civBorderCount = (ctx.borderConnections ?? []).filter((c) => c.civId === civ.id).length;
  const borderGrowthMult = 1 + Math.min(0.18, civBorderCount * 0.06);
  const combinedGrowthMult =
    seasonMods.growthMult *
    deityMods.popGrowthMult *
    borderGrowthMult *
    getMayorMandateModifiers(civ).growthMult;

  const projectedGrowthPerTick = computeProjectedPopDelta(
    civ,
    score,
    openJobs,
    plaguedTiles,
    undefined,
    combinedGrowthMult
  );
  const potentialGrowthIfHoused = Math.max(
    4,
    computeProjectedPopDelta(civ, score, openJobs, 0, Math.max(vacancy, 60), combinedGrowthMult)
  );
  const plagueCrisisCap = Math.max(4, Math.round(civ.population * 0.015));

  const tierLabel =
    civ.food < 10 || civ.health < 30 || plaguedTiles > plagueCrisisCap
      ? '⚠️ Crisis'
      : vacancy <= 0 && score >= 62
        ? '🏠 Cap Full (High Demand!)'
        : score >= 80
          ? '🚀 Booming Magnet'
          : score >= 64
            ? '🌟 Thriving Appeal'
            : score >= 46
              ? '🏡 Steady Appeal'
              : '🔧 Needs Services';

  const pillars: AttractivenessPillar[] = [
    {
      id: 'housing',
      label: 'Housing Room',
      icon: '🏠',
      score: housingScore,
      summary:
        vacancy <= 0
          ? `Full (${civ.population}/${civ.housingCap}) — add Homes!`
          : `${vacancy} open beds (${civ.population}/${civ.housingCap})`,
    },
    {
      id: 'jobs',
      label: 'Jobs & Wages',
      icon: '💼',
      score: jobsScore,
      summary:
        openJobs >= 8
          ? `+${openJobs} open jobs pulling families`
          : openJobs <= -8
            ? `${unemployed} citizens need jobs`
            : `Balanced (${sys.jobsAvailable} jobs)`,
    },
    {
      id: 'sustenance',
      label: 'Food & Retail Goods',
      icon: '🌾',
      score: sustenanceScore,
      summary: `${econ.netFoodPerTick >= 0 ? '+' : ''}${econ.netFoodPerTick.toFixed(1)}/t food · ${sys.supplyChainPct}% goods`,
    },
    {
      id: 'utilities',
      label: 'Water, Power & Roads',
      icon: '⚡',
      score: utilitiesScore,
      summary: `${sys.connectedRoadPct}% road · ${sys.wateredPct}% wtr · ${sys.poweredPct}% pwr`,
    },
    {
      id: 'livability',
      label: 'Health & Livability',
      icon: '🌳',
      score: livabilityScore,
      summary: `${civ.health}% health · ${sys.avgLandValue} LV · ${sys.educationLevel}% edu`,
    },
    {
      id: 'taxes',
      label: 'Tax Appeal',
      icon: '🪙',
      score: taxScore,
      summary:
        taxRate <= 6
          ? `${taxRate}% Low-Tax Magnet`
          : taxRate <= 10
            ? `${taxRate}% Balanced Levy`
            : `${taxRate}% High-Tax Drag`,
    },
  ];

  // Actionable "What to Build Next" Recommendations (ordered by impact)
  const recommendations: BuildRecommendation[] = [];
  /** `focus` + `problem` for a card about tiles that are on the map; nothing when none were found. */
  const at = (kind: ProblemKind): Pick<BuildRecommendation, 'focus' | 'problem'> => {
    const focus = worstProblemSpot(problemTiles[kind]);
    return focus ? { focus, problem: kind } : {};
  };

  // Overflowing stores are no shortage: the card comes back once the surplus has been sold or has spoiled.
  const storesFull = econ.marketFoodSoldPerTick > 0 || econ.marketFoodSpoiledPerTick > 0;
  const foodBought = econ.marketFoodBoughtPerTick;
  if (civ.food < 18 || (econ.netFoodPerTick < 0.8 && !storesFull)) {
    recommendations.push({
      id: 'food',
      priority: 'critical',
      icon: '🌾',
      headline: civ.food < 12 ? 'Food Reserves Critical!' : `${foodBought > 0 ? 'Farms Fall Short' : 'Tight Food'} (${econ.netFoodPerTick >= 0 ? '+' : ''}${econ.netFoodPerTick.toFixed(1)}/t)`,
      detail:
        foodBought > 0
          ? `The city is buying ${foodBought.toFixed(1)} food a tick with gold. Build Wheat Farms (and a Granary nearby) to stop paying for it.`
          : 'Build Wheat Farms (and a Granary nearby) so incoming families have steady food.',
      toolId: 'civ_farm',
      buttonLabel: '🌾 Build Farm',
    });
  }

  if (vacancy <= Math.min(20, Math.max(5, Math.round(civ.population * 0.025)))) {
    const useHighRise = civ.era >= 2;
    recommendations.push({
      id: 'housing',
      priority: 'critical',
      icon: useHighRise ? '🏢' : '🏘️',
      headline: vacancy <= 0 ? `Housing Full (${civ.population}/${civ.housingCap})` : `Only ${vacancy} Open Beds Left`,
      detail: `Desirability is ${score}/100 — ${useHighRise ? 'drag a High-Rise or Residential Zone' : 'zone Residential or build Houses'} for ~+${potentialGrowthIfHoused.toFixed(0)}/t move-in!`,
      toolId: useHighRise ? 'civ_apartment' : 'zone_res',
      buttonLabel: useHighRise ? '🏢 High-Rise' : '🟩 Zone Res',
    });
  }

  if (sys.unroadedBuildings > 0) {
    recommendations.push({
      id: 'roads',
      priority: 'critical',
      icon: '🛤️',
      headline: `${sys.unroadedBuildings} Bldg(s) Disconnected`,
      detail: 'Connect isolated buildings to your Capitol road grid (1 road side connects an entire 4×4!).',
      toolId: 'civ_road',
      buttonLabel: '🛤️ Link Road',
      ...at('road'),
    });
  }

  if (sys.powerStageActive && sys.unpoweredBuildings > 0) {
    recommendations.push({
      id: 'power',
      priority: 'high',
      icon: '⚡',
      headline: `${sys.unpoweredBuildings} Bldg(s) Lack Power`,
      detail:
        potentialUtilityBeds > 0
          ? `Place a Coal Power Plant on any connected road (or a wind turbine / gas plant from Age II) to unlock +${potentialUtilityBeds} housing beds & +18% output!`
          : 'Place a power plant touching a connected road to energize Age II+ towers & factories. Wind turbines and gas plants join in Age II.',
      toolId: 'civ_power',
      buttonLabel: '⚡ Add Power',
      ...at('power'),
    });
  }

  if (sys.waterStageActive && sys.unwateredBuildings > 0) {
    recommendations.push({
      id: 'water',
      priority: 'high',
      icon: '🚰',
      headline: `${sys.unwateredBuildings} Bldg(s) Lack Water`,
      detail:
        civ.era >= 2
          ? 'Build a Water Well, Pump (on the shore) or Water Tower, then link it with an Aqueduct / Water Main to hydrate dry city blocks.'
          : 'Drag an Aqueduct / Water Main onto a connected road to hydrate dry city blocks. A Water Well gives a small supply anywhere.',
      toolId: 'civ_aqueduct',
      buttonLabel: '🚰 Add Water',
      ...at('water'),
    });
  }

  // Utilities overhaul: advice from the per-civ ledger (sim/utilities/ledger.ts). Every field may be missing or zero.
  const ul = civ.utilityLedger;
  if (ul) {
    const num = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
    const solarCount = (ul.power?.sources ?? []).filter((s) => s.structure === 'solar_farm').reduce((a, s) => a + num(s.count), 0);
    const fullLandfill = (ul.waste?.landfills ?? []).reduce((best, l) => (num(l.fillPct) > num(best?.fillPct) ? l : best), undefined as { x: number; y: number; fillPct: number } | undefined);
    const waterSupply = num(ul.water?.supplyResidents), waterDemand = num(ul.water?.demandResidents);
    if (num(ul.power?.demandMw) > 0 && num(ul.power?.supplyMw) < num(ul.power?.demandMw) * 0.98) {
      recommendations.push({
        id: 'util_power_short',
        priority: 'high',
        icon: '🌙',
        headline: `Power short by ${Math.ceil(num(ul.power?.demandMw) - num(ul.power?.supplyMw))} MW`,
        detail:
          solarCount > 0
            ? 'Night brownouts: solar farms drop sharply in the dark. Add a gas plant (Age II) or a nuclear plant (Age III) to cover the night peak.'
            : civ.era >= 2
              ? 'Demand has outgrown your plants. Add a gas plant or a wind turbine row (Age II), or another Coal Power Plant.'
              : 'Demand has outgrown your plants. Add another Coal Power Plant.',
        toolId: civ.era >= 2 ? 'civ_gas_plant' : 'civ_power',
        buttonLabel: civ.era >= 2 ? '⚡ Add Gas Plant' : '⚡ Add Power',
      });
    }
    if (civ.era >= 2 && waterDemand > 0 && waterSupply > 0 && waterSupply < waterDemand * 0.95) {
      recommendations.push({
        id: 'util_water_tower',
        priority: 'opportunity',
        icon: '🗼',
        headline: 'Water supply is stretched',
        detail: 'Build a Water Tower: it adds pressure (+10% supply each) and stops summer drawdown. Pumps need shoreline; wells work anywhere.',
        toolId: 'civ_water_tower',
        buttonLabel: '🗼 Add Water Tower',
      });
    }
    if (civ.era >= 2 && num(ul.sewage?.untreatedPct) >= 20) {
      recommendations.push({
        id: 'util_sewage',
        priority: 'high',
        icon: '🚽',
        headline: `${Math.round(num(ul.sewage?.untreatedPct))}% of sewage is untreated`,
        detail:
          civ.era >= 3
            ? 'Untreated sewage hurts health and land value. Build a Sewage Plant (clean) instead of more outfalls, which foul the water your pumps drink.'
            : 'Untreated sewage hurts health and land value. Build a Sewage Outfall on the shore (it dirties the water nearby, so keep pumps upstream).',
        toolId: civ.era >= 3 ? 'civ_sewage_plant' : 'civ_sewage_outfall',
        buttonLabel: '🚽 Add Sewage',
      });
    }
    if (fullLandfill && num(fullLandfill.fillPct) >= 80) {
      recommendations.push({
        id: 'util_landfill_full',
        priority: num(fullLandfill.fillPct) >= 95 ? 'critical' : 'high',
        icon: '🗑️',
        headline: `Your landfill is ${Math.round(num(fullLandfill.fillPct))}% full`,
        detail:
          civ.era >= 2
            ? 'A full landfill stops taking trash and garbage piles up. Open a new landfill, or burn it in an Incinerator (which also makes power).'
            : 'A full landfill stops taking trash and garbage piles up. Open a new landfill before it fills.',
        toolId: 'civ_landfill',
        buttonLabel: '🗑️ New Landfill',
        focus: { x: fullLandfill.x, y: fullLandfill.y },
      });
    } else if (num(ul.waste?.generatedPerTick) > 0 && num(ul.waste?.disposalCapPerTick) < num(ul.waste?.generatedPerTick) * 0.9) {
      recommendations.push({
        id: 'util_trash_capacity',
        priority: 'high',
        icon: '🗑️',
        headline: 'Trash is piling up',
        detail: 'Collection works but nothing can take the trash. Add a landfill (any age), an Incinerator or a Recycling Center.',
        toolId: 'civ_landfill',
        buttonLabel: '🗑️ Add Landfill',
        ...at('trash'),
      });
    }
  }

  if (unemployed >= 10) {
    const needInd = rci.industrial >= rci.commercial;
    const toolId: ToolId = needInd
      ? civ.era >= 2
        ? 'civ_factory'
        : 'civ_workshop'
      : civ.era >= 2 && sys.educationLevel >= 58
        ? 'civ_office'
        : civ.era >= 2
          ? 'civ_emporium'
          : 'civ_market';
    recommendations.push({
      id: 'jobs',
      priority: 'high',
      icon: needInd ? '🏭' : '🏬',
      headline: `${unemployed} Citizens Need Jobs`,
      detail: needInd
        ? 'Add Factories or Workshops — open jobs strongly boost city attractiveness & wages.'
        : 'Add Markets, Emporiums, or Offices so unemployed residents earn wages & attract newcomers.',
      toolId,
      buttonLabel: needInd ? '🏭 Add Jobs' : '🏬 Add Shops',
    });
  }

  if (sys.supplyChainPct < 86) {
    const industrialAge = isLateKingdoms(civ);
    const indTool: ToolId = industrialAge ? 'civ_factory' : civ.era >= 2 ? 'civ_warehouse' : 'civ_workshop';
    recommendations.push({
      id: 'goods',
      priority: 'high',
      icon: '📦',
      headline: `Shop Goods at ${sys.supplyChainPct}%`,
      detail:
        'Commercial shops need more goods — zone Industrial land, or build a Factory, Logistics Hub, Freight Rail Depot, or Cargo Quay with Port Imports.',
      toolId: indTool,
      buttonLabel: industrialAge ? '🏭 Factory' : civ.era >= 2 ? '📦 Warehouse' : '🛠️ Workshop',
    });
  }

  // Where residents lack each civic service (serviceCapacity.ts), so a recommendation can point at the area.
  const serviceGapMin = Math.max(30, Math.round(civ.residents * 0.04));
  const gapOf = (kind: ServiceKind): ServiceGap | null => {
    if (!opts?.serviceGaps) return null;
    const g = findServiceGap(ctx, civ.id, kind);
    return g && g.underserved >= serviceGapMin ? g : null;
  };
  const healthGap = gapOf('health');
  const sickSpot = at('plague');

  if (plaguedTiles > 0 || (civ.health < 65 && econ.counts.residential > 0)) {
    recommendations.push({
      id: 'health',
      priority: plaguedTiles > 0 ? 'critical' : 'high',
      icon: '🏥',
      headline: plaguedTiles > 0 ? `${plaguedTiles} Plagued Tile(s)!` : `Public Health at ${civ.health}%`,
      detail: sickSpot.focus
        ? `Sickness is worst near (${sickSpot.focus.x}, ${sickSpot.focus.y}). Place an Apothecary Hospital there (and Parks) to lift health >= 70%.`
        : healthGap
          ? `${healthGap.underserved} residents lack hospital care, most near (${healthGap.focus.x}, ${healthGap.focus.y}). Build a Hospital there (and Parks) to lift health >= 70%.`
          : 'Place an Apothecary Hospital (and Parks) to lift health >= 70% and accelerate immigration.',
      toolId: 'civ_hospital',
      buttonLabel: '🏥 Hospital',
      focus: healthGap?.focus,
      ...(healthGap ? { underserved: healthGap.underserved } : {}),
      // Sick tiles on the map beat the coverage gap: that is where the player needs to look.
      ...sickSpot,
    });
  }

  // Civic service coverage: hospitals, schools, police and fire. An overloaded station near the gap that can still be
  // Upgraded is suggested first (more capacity and a wider reach); otherwise a new building where the gap is worst.
  const SERVICE_ADVICE: ReadonlyArray<{
    kind: ServiceKind;
    minEra: number;
    icon: string;
    noun: string;
    toolId: ToolId;
    buttonLabel: string;
  }> = [
    { kind: 'health', minEra: 1, icon: '🏥', noun: 'Hospital', toolId: 'civ_hospital', buttonLabel: '🏥 Hospital' },
    { kind: 'education', minEra: 1, icon: '🏫', noun: 'School', toolId: 'civ_school', buttonLabel: '🏫 School' },
    { kind: 'fire', minEra: 1, icon: '🚒', noun: 'Fire Station', toolId: 'civ_fire', buttonLabel: '🚒 Fire Station' },
    { kind: 'police', minEra: 2, icon: '🚓', noun: 'Police Station', toolId: 'civ_police', buttonLabel: '🚓 Police' },
  ];
  for (const adv of SERVICE_ADVICE) {
    if (civ.era < adv.minEra) continue;
    if (adv.kind === 'health' && recommendations.some((r) => r.id === 'health')) continue;
    const gap = adv.kind === 'health' ? healthGap : gapOf(adv.kind);
    if (!gap) continue;
    const up = gap.upgradable;
    if (up) {
      const name = STRUCTURE_DEFS[up.structure]?.label ?? adv.noun;
      const upTile = ctx.tiles[up.y]?.[up.x];
      const upSz = upTile ? getMultiTileSize(upTile) : { w: 1, h: 1 };
      const upgradeCostGold = serviceUpgradeCost(up.structure, up.level, upSz.w, upSz.h);
      recommendations.push({
        id: `service-${adv.kind}`,
        priority: 'high',
        icon: adv.icon,
        headline: `${name} Overloaded (${Math.round(up.ratio * 100)}%)`,
        detail: `${gap.underserved} residents are underserved. Upgrade the ${name} at (${up.x}, ${up.y}) to Lv ${up.level + 1} for ${upgradeCostGold} gold: more capacity and a wider reach.`,
        toolId: adv.toolId,
        buttonLabel: '⬆ Upgrade',
        focus: { x: up.x, y: up.y },
        selectAtFocus: true,
        upgradeCostGold,
        underserved: gap.underserved,
      });
    } else {
      recommendations.push({
        id: `service-${adv.kind}`,
        priority: 'high',
        icon: adv.icon,
        headline: `${gap.underserved} Residents Need a ${adv.noun}`,
        detail: `Worst coverage is near (${gap.focus.x}, ${gap.focus.y}) with ${gap.blockUnderserved} underserved. Build a ${adv.noun} there.`,
        toolId: adv.toolId,
        buttonLabel: adv.buttonLabel,
        focus: gap.focus,
        underserved: gap.underserved,
      });
    }
  }

  if (rci.commercial >= 70 && unemployed < 10) {
    const comTool: ToolId =
      isLateKingdoms(civ) && sys.educationLevel >= 58 ? 'civ_office' : isLateKingdoms(civ) ? 'civ_emporium' : 'civ_market';
    recommendations.push({
      id: 'commerce',
      priority: 'opportunity',
      icon: '🏬',
      headline: 'High Demand for Shops & Offices',
      detail: 'Citizens want places to shop & work — zone Commercial or build Markets/Emporiums/Offices.',
      toolId: comTool,
      buttonLabel: comTool === 'civ_office' ? '💼 Office' : comTool === 'civ_emporium' ? '🏬 Emporium' : '⛵ Market',
    });
  }

  if (civ.era >= 2 && sys.educationLevel < 58) {
    const needHighSchool =
      (civ.educationReport?.elementaryCount ?? 0) > 0 && (civ.educationReport?.highSchoolCount ?? 0) === 0;
    recommendations.push({
      id: 'education',
      priority: 'opportunity',
      icon: needHighSchool ? '🎒' : '🎓',
      headline: `Education ${sys.educationLevel}% (58% Unlocks Offices)`,
      detail: needHighSchool
        ? 'Build a High School 🎒 to link your Schoolhouses to Universities, lift Graduation, and cut youth crime!'
        : 'Build a Schoolhouse, High School, or Grand University to unlock zero-smog High-Tech Office Towers!',
      toolId: needHighSchool ? 'civ_high_school' : 'civ_university',
      buttonLabel: needHighSchool ? '🎒 High School' : '🎓 University',
    });
  }

  if (sys.avgPollution >= 22 || sys.avgLandValue < 52) {
    recommendations.push({
      id: 'parks',
      priority: 'opportunity',
      icon: '🌳',
      headline: sys.avgPollution >= 22 ? `Smog ${sys.avgPollution} Dragging Appeal` : `Land Value ${sys.avgLandValue}/100`,
      detail: 'Build Parks, Plazas, or Tree-Lined Avenues to scrub smog and attract wealthy Villa/Tower families.',
      toolId: 'civ_park',
      buttonLabel: '🌳 Add Park',
    });
  }

  const deathRep = civ.deathcareReport;
  if (deathRep && deathRep.status !== 'healthy') {
    const useCrem = civ.era >= 3 && deathRep.cemeteryCapacity > 0 && deathRep.cemeteryUsed >= deathRep.cemeteryCapacity * 0.85;
    const fix = facilityUtilityFix(ctx, civ, deathRep.unservicedFacilityCoords);
    recommendations.push({
      id: 'deathcare',
      priority: deathRep.status === 'crisis' ? 'critical' : 'high',
      icon: '🪦',
      headline:
        deathRep.pendingDeceased > 0
          ? `${deathRep.pendingDeceased} Uncollected Deceased`
          : fix
            ? `${STRUCTURE_DEFS[fix.structure].label} Needs ${fix.noun}`
            : 'Cemeteries Nearly Full',
      detail: deathRep.summary,
      toolId: fix?.toolId ?? (useCrem ? 'civ_crematorium' : 'civ_cemetery'),
      buttonLabel: fix?.buttonLabel ?? (useCrem ? '⚱️ Crematorium' : '🪦 Cemetery'),
      ...(fix ? { focus: fix.focus } : {}),
    });
  }

  const homelessRep = civ.homelessnessReport;
  if (homelessRep && homelessRep.status !== 'stable') {
    const fix = facilityUtilityFix(ctx, civ, homelessRep.unservicedShelterCoords);
    // A shelter cannot be built before its age, so offer what can be done today (see homelessnessRemedy).
    const fallback =
      civ.era >= STRUCTURE_DEFS.homeless_shelter.minEra
        ? { toolId: 'civ_homeless_shelter' as const, buttonLabel: '🏚️ Shelter' }
        : ctx.districts.some((d) => d.civId === civ.id)
          ? { toolId: 'zone_res' as const, buttonLabel: '🟩 Zone Res' }
          : { toolId: 'paint_district' as const, buttonLabel: '🗺️ Paint District' };
    recommendations.push({
      id: 'homelessness',
      priority: homelessRep.status === 'crisis' ? 'critical' : 'high',
      icon: '🏚️',
      headline: `${homelessRep.homelessCount} Unhoused Residents (${homelessRep.homelessnessRatePct}%)`,
      detail: homelessRep.summary,
      toolId: fix?.toolId ?? fallback.toolId,
      buttonLabel: fix?.buttonLabel ?? fallback.buttonLabel,
      ...(fix ? { focus: fix.focus } : {}),
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: 'thriving',
      priority: 'opportunity',
      icon: '🚀',
      headline: 'All City Desires Met!',
      detail: 'Jobs, food, water, power & livability are booming — zone new neighborhoods to grow even faster!',
      toolId: 'zone_res',
      buttonLabel: '🟩 Zone Res',
    });
  }

  // Most urgent first (stable within a priority), so the HUD's short list shows the critical items.
  const priorityRank: Record<BuildRecommendation['priority'], number> = { critical: 0, high: 1, opportunity: 2 };
  recommendations.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  return {
    score,
    tierLabel,
    vacancy,
    potentialUtilityBeds,
    openJobs,
    unemployed,
    projectedGrowthPerTick,
    potentialGrowthIfHoused,
    rci,
    pillars,
    recommendations,
  };
}

export interface TileUpgradeDiagnostics {
  level: 1 | 2 | 3 | 4;
  hasRoad: boolean;
  hasWater: boolean;
  hasSupply: boolean;
  hasCivicAura: boolean;
  roadConnected: boolean;
  hasWateredMain: boolean;
  hasPower: boolean;
  missingUtility: UtilityShortage;
  landValue: number;
  pollution: number;
  trafficLoad: number;
  nextHint: string;
}

/**
 * Evaluates prosperity upgrade conditions and next actionable hint for an upgradable building tile.
 */
export function diagnoseTileUpgrade(ctx: WorldContext, t: Tile): TileUpgradeDiagnostics | null {
  if (t.ownerCivId === null || t.buildProgress < 100 || !UPGRADABLE_STRUCTURES.has(t.structure)) {
    return null;
  }
  const { hasRoad, hasWater, hasSupply, hasCivicAura, needsPower, hasPower } =
    evaluateTileUpgradeFactors(ctx, t);
  let nextHint: string;
  if (t.level >= 3) {
    nextHint = 'Max Lv.3 Prosperity reached';
  } else if (!canRedevelopTile(ctx, t)) {
    nextHint = 'Historic protection active (auto-upgrades paused)';
  } else if (!hasRoad) {
    nextHint = 'Connect Street/Road within 1 tile for Lv.2';
  } else if (!hasWater) {
    nextHint = 'Add Aqueduct or coastal moisture for Lv.2';
  } else if (!hasSupply) {
    nextHint =
      t.structure === 'farm'
        ? 'Needs Fertility 55%+ or Granary nearby'
        : 'Place Granary, Market, or Warehouse within 4 tiles';
  } else if (t.level === 1) {
    nextHint = 'Ready to upgrade to Lv.2 on next tick!';
  } else if (!hasCivicAura) {
    nextHint = isResidentialServiceTarget(t)
      ? 'Add Park, Power Works, Hospital, or Theater nearby for Lv.3'
      : 'Add Park, Power Works, or Theater nearby for Lv.3';
  } else if (needsPower && !hasPower) {
    nextHint = 'Connect Power Works via roads for Age II+ Lv.3';
  } else {
    nextHint = 'Ready to upgrade to Lv.3 on next tick!';
  }

  return {
    level: t.level,
    hasRoad,
    hasWater,
    hasSupply,
    hasCivicAura,
    roadConnected: Boolean(t.roadConnected),
    hasWateredMain: Boolean(t.watered),
    hasPower: Boolean(t.powered),
    missingUtility: t.missingUtility ?? 'none',
    landValue: t.landValue ?? 45,
    pollution: t.pollution ?? 0,
    trafficLoad: t.trafficLoad ?? 0,
    nextHint,
  };
}

/**
 * The AI wishlist: the first structure the civ still wants, in priority order, or null. Pure apart from the
 * site probes for coast / mine / landmark kinds.
 */
import {
  AI_HOME_KINDS,
  LATE_HOME_CYCLE,
  LATE_HOME_MIN_RESIDENTS,
  aiFestivalGold,
  aiSiteMisses,
  aiTownSavingGoal,
  aiUnitBaseStats,
  aiUpgradeOverloadedService,
  buyAiGrain,
  chooseAiBuild,
  defenderMusterPoint,
  hireAiMercenaries,
  lateHomeKind,
  markAiTownsCrowded,
  pickAiWaterBuild,
  stepAiPeacetimeSpending,
} from './ai/aiSpendingAndMilitary.ts';
export {
  LATE_HOME_CYCLE,
  LATE_HOME_MIN_RESIDENTS,
  aiFestivalGold,
  aiTownSavingGoal,
  aiUnitBaseStats,
  aiUpgradeOverloadedService,
  buyAiGrain,
  chooseAiBuild,
  hireAiMercenaries,
  lateHomeKind,
  markAiTownsCrowded,
  pickAiWaterBuild,
  stepAiPeacetimeSpending,
};
import {
  AI_LEISURE_CFG,
  AI_LEISURE_KINDS,
  type AiLeisureBuild,
  type AiLeisureKind,
  type AiLeisureOpts,
  aiLeisureReserveGold,
  aiLeisureTurn,
  stepAiLeisureBuild,
} from './ai/aiLeisureBuilds.ts';
export {
  AI_LEISURE_CFG,
  AI_LEISURE_KINDS,
  type AiLeisureBuild,
  type AiLeisureKind,
  type AiLeisureOpts,
  aiLeisureReserveGold,
  aiLeisureTurn,
  stepAiLeisureBuild,
};
export function stepCivilizationsTick(ctx: WorldContext): {
  eraAdvanced: boolean;
  systemsByCiv: Map<number, CitySystemsReport>;
} {
  const steps = stepCivilizationsTickSteps(ctx);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/**
 * The civilization step as resumable phases, so the live game can run one per frame (WorldState.stepWorldTickSlice).
 * Every `yield` sits between two whole-map passes, where tiles are consistent (`evaluateCitySystemsSteps` explains
 * which of its own passes may be split). Draining it at once is exactly
 * `stepCivilizationsTick`.
 */
export function* stepCivilizationsTickSteps(ctx: WorldContext): Generator<
  string,
  { eraAdvanced: boolean; systemsByCiv: Map<number, CitySystemsReport> },
  void
> {
  let eraAdvanced = false;
  const seasonMods = getSeasonalModifiers(ctx.season);
  // Random plague & blight outbreaks (and their spread) are a crisis the player can switch off.
  const disastersOn = isCrisisEnabled(ctx, 'disasters');

  if (ctx.totalTicks % 6 === 0) {
    cleanupRedundantRoadBlobs(ctx, 16);
  }
  if (ctx.totalTicks > 0 && ctx.totalTicks % FISH_MIGRATION_INTERVAL_TICKS === 0) {
    stepSeasonalFishMigration(ctx);
  }

  // Tally buildings & passive income per civ
  const counts = new Map<number, CivStructureCounts>();
  const dealCrimeByCiv = new Map<number, number>(); // computeActiveDealsEffects once per civ, not per building
  const districtById = new Map<number, CityDistrict>();
  for (const d of ctx.districts) districtById.set(d.id, d);
  const loop2Candidates: Tile[] = [];
  const wastePlagueCandidates: Tile[] = [];
  const hasWasteDisposalByCiv = new Map<number, boolean>();
  for (const civ of ctx.civs) {
    hasWasteDisposalByCiv.set(civ.id, (civ.utilityLedger?.waste?.disposalCapPerTick ?? 0) > 0);
  }
  const multiTilePrimaryList: Tile[] = [];
  const habitTilesByCiv = new Map<number, Tile[]>();
  const zonedTilesByCiv = new Map<number, Tile[]>();
  // Mean market score of each civ's finished homes this tick (from the zone pass): the emigration signal.
  const homeScoreByCiv = new Map<number, number>();
  const ownedStructTilesByCiv = new Map<number, Tile[]>();
  const prevCapitalByCiv = new Map<number, { x: number; y: number } | null>();
  const hasOwnedTiles = new Set<number>();

  for (const civ of ctx.civs) {
    counts.set(civ.id, createEmptyCounts());
    habitTilesByCiv.set(civ.id, []);
    zonedTilesByCiv.set(civ.id, []);
    ownedStructTilesByCiv.set(civ.id, []);
    prevCapitalByCiv.set(civ.id, civ.capital ? { x: civ.capital.x, y: civ.capital.y } : null);
    civ.capital = null;
    civ.cities = [];
  }

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const ownerId = t.ownerCivId;
      if (ownerId !== null) {
        hasOwnedTiles.add(ownerId);
        // A Viaduct Station earns, costs and counts like a 1x1 train station
        if (t.viaductHalt === true && isViaductStation(t)) {
          const hc = counts.get(ownerId);
          if (hc) hc.trainStations++;
        }
        if (
          t.zone !== 'none' &&
          t.elevation > 0 &&
          t.elevation <= 3 &&
          t.onFire <= 0 &&
          t.plagueTimer <= 0 &&
          (!isMultiTile(t) || isMultiTilePrimary(t) || parcelMemberMismatchesOrigin(ctx.tiles, t))
        ) {
          zonedTilesByCiv.get(ownerId)?.push(t);
        }
        if (isHabitBlockTileForCiv(t, ownerId)) {
          habitTilesByCiv.get(ownerId)?.push(t);
        }
      }
      if (t.plagueTimer > 0 && ownerId !== null) {
        const c = counts.get(ownerId);
        if (c) c.plaguedTiles++;
      }
      const isLoop2Relevant =
        t.plagueTimer > 0 ||
        (ownerId !== null && (t.structure === 'road' || UPGRADABLE_STRUCTURES.has(t.structure)));
      if (isLoop2Relevant) {
        loop2Candidates.push(t);
      }
      if (ownerId === null || t.structure === 'none' || t.structure === 'ruins') continue;
      ownedStructTilesByCiv.get(ownerId)?.push(t);
      if (isMultiTile(t) && isMultiTilePrimary(t)) {
        multiTilePrimaryList.push(t);
      }
      const c = counts.get(ownerId);
      const civ = ctx.getCiv(ownerId);
      if (!c || !civ) continue;

      if (t.buildProgress < 100) {
        if (isMultiTilePrimary(t)) {
          advanceConstructionSite(ctx, civ, t);
        } else {
          const orig = t.multiTileOrigin ? ctx.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] : undefined;
          if (orig && orig.structure === t.structure && orig.buildProgress >= 100) {
            t.buildProgress = 100;
            ctx.markTileDirty?.(x, y, false, 'progress');
          }
        }
        if (t.buildProgress < 100) {
          if (isMultiTilePrimary(t)) {
            c.blueprints++;
            if (t.zone === 'none') c.municipalBlueprints++;
            c.unfinished[t.structure] = (c.unfinished[t.structure] ?? 0) + 1;
          }
          continue;
        }
      }

      accumulateStructureCount(ctx, c, t);
      if (
        t.structure === 'market' ||
        t.structure === 'tavern' ||
        t.structure === 'emporium' ||
        t.structure === 'bistro' ||
        t.structure === 'grocer' ||
        t.structure === 'taproom' ||
        t.structure === 'cocktail_bar' ||
        t.structure === 'boutique_arcade' ||
        t.structure === 'department_store' ||
        t.structure === 'showroom'
      ) {
        if ((t.retailStock ?? 0) > 0) {
          t.retailStock = Math.max(0, (t.retailStock ?? 0) - 4);
        }
      }
      if (
        civ.population > 24 &&
        t.structure !== 'road' &&
        t.structure !== 'bridge' &&
        t.structure !== 'drawbridge' &&
        t.structure !== 'canal' &&
        t.structure !== 'wall' &&
        t.structure !== 'gate' &&
        t.structure !== 'quay' &&
        t.structure !== 'pedestrian_street' &&
        t.structure !== 'rail_track' &&
        t.structure !== 'rail_bridge' &&
        t.structure !== 'aqueduct' &&
        isMultiTilePrimary(t)
      ) {
        if (t.structure !== 'park') {
          // Trash (utilities/waste.ts): a recycling centre cuts what a tile makes by 30%; zero_waste ordinance cuts 25%;
          // ecoDistrict cuts 15%; covered tiles hand it to collection and shed 8 x disposal ratio.
          const zeroWasteMult = civ.ordinances?.zero_waste ? 0.75 : 1.0;
          const ecoDistMult =
            t.districtId != null && districtById.get(t.districtId)?.policies.ecoDistrict ? 0.85 : 1.0;
          const wg =
            wasteGenerationOf(t.structure) *
            (t.recycleCoverage ? 1 - RECYCLING_GENERATION_CUT : 1) *
            zeroWasteMult *
            ecoDistMult;
          civ.wasteGenAcc = (civ.wasteGenAcc ?? 0) + wg;
          if (t.sanitationCoverage) {
            civ.wasteColAcc = (civ.wasteColAcc ?? 0) + wg;
            const dr = civ.wasteDisposalRatio ?? 1;
            t.wasteLoad =
              dr >= 1
                ? Math.max(0, (t.wasteLoad ?? 0) - COLLECTION_RATE)
                : clamp((t.wasteLoad ?? 0) - COLLECTION_RATE * dr + wg * (1 - dr), 0, 100);
          } else if (t.roadConnected && hasWasteDisposalByCiv.get(civ.id)) {
            civ.wasteColAcc = (civ.wasteColAcc ?? 0) + wg;
            const dr = civ.wasteDisposalRatio ?? 1;
            t.wasteLoad =
              dr >= 1
                ? Math.max(0, (t.wasteLoad ?? 0) - LONG_HAUL_COLLECTION_RATE)
                : clamp((t.wasteLoad ?? 0) - LONG_HAUL_COLLECTION_RATE * dr + wg * (1 - dr), 0, 100);
            if (
              dr < 0.5 &&
              disastersOn &&
              isResidentialServiceTarget(t) &&
              (t.wasteLoad ?? 0) >= 90 &&
              t.plagueTimer === 0 &&
              t.blessedTimer <= 0
            ) {
              wastePlagueCandidates.push(t);
            }
          } else {
            t.wasteLoad = clamp((t.wasteLoad ?? 0) + wg, 0, 100);
            if (
              disastersOn &&
              isResidentialServiceTarget(t) &&
              (t.wasteLoad ?? 0) >= 90 &&
              t.plagueTimer === 0 &&
              t.blessedTimer <= 0
            ) {
              wastePlagueCandidates.push(t);
            }
          }
        } else {
          t.wasteLoad = Math.max(0, (t.wasteLoad ?? 0) - 6);
        }
        let dealCrime = dealCrimeByCiv.get(civ.id);
        if (dealCrime === undefined) {
          dealCrime = Math.round(computeActiveDealsEffects(civ).crimeDelta * 0.3);
          dealCrimeByCiv.set(civ.id, dealCrime);
        }
        const eduCrimeCut =
          isResidentialServiceTarget(t) &&
          (t.educationAccess ?? 0) >= 60 &&
          (civ.educationReport?.ladderTier ?? 0) >= 2
            ? 1
            : 0;
        const corrRep = civ.correctionsReport;
        const corrCrimeDelta =
          corrRep && corrRep.overcrowdingPct > 0
            ? Math.min(3, Math.round(corrRep.recidivismCrimeDelta * 0.4))
            : corrRep && corrRep.rehabCapacity > 0 && corrRep.overcrowdingPct === 0
              ? -1
              : 0;
        const cg = Math.max(
          1,
          (getStructureDensityTier(t.structure) >= 2 ? 4 : 2) + dealCrime - eduCrimeCut + corrCrimeDelta
        );
        // Service capacity: an overloaded station only partly holds crime down, and so does one far away (far
        // strength, serviceCapacity.ts). q = 1 is the old covered rate, q = 0 (no police at all) the old uncovered one.
        const q = getServiceStrength(ctx, 'police', x, y) / 100;
        if (q > 0) {
          const covered = -10 + Math.max(0, dealCrime - 2);
          const delta = q >= 1 ? covered : Math.round(covered * q + cg * (1 - q));
          t.crimeRisk = clamp((t.crimeRisk ?? 0) + delta, 0, 100);
        } else {
          t.crimeRisk = clamp((t.crimeRisk ?? 0) + cg, 0, 100);
        }
      } else {
        t.wasteLoad = Math.max(0, (t.wasteLoad ?? 0) - 6);
        t.crimeRisk = Math.max(0, (t.crimeRisk ?? 0) - 6);
      }
      if (t.structure === 'town_hall') {
        civ.cities.push({ x, y });
        if (!civ.capital) civ.capital = { x, y };
      } else if (t.structure === 'hospital') {
        for (let hy = -5; hy <= 5; hy++) {
          for (let hx = -5; hx <= 5; hx++) {
            if (hx * hx + hy * hy > 27) continue;
            const nx = x + hx;
            const ny = y + hy;
            if (inBounds(nx, ny) && ctx.tiles[ny][nx].plagueTimer > 0) {
              ctx.tiles[ny][nx].plagueTimer = Math.max(0, ctx.tiles[ny][nx].plagueTimer - 5);
              if (ctx.tiles[ny][nx].plagueTimer === 0) ctx.markTileDirty?.(nx, ny);
            }
          }
        }
      } else if (t.structure === 'amphitheater') {
        for (let by = -2; by <= 2; by++) {
          for (let bx = -2; bx <= 2; bx++) {
            const nx = x + bx;
            const ny = y + by;
            if (inBounds(nx, ny) && bx * bx + by * by <= 5) {
              const nt = ctx.tiles[ny][nx];
              if (nt.ownerCivId === civ.id) {
                nt.blessedTimer = Math.max(nt.blessedTimer, 3);
                noteElementsTile(ctx, nx, ny); // the elements tick only walks flagged tiles (elements.ts)
              }
            }
          }
        }
      } else if (t.structure === 'wonder') {
        civ.wonderBuilt = true;
      } else if (t.structure === 'compost_yard' && isMultiTilePrimary(t)) {
        const cSz = getMultiTileSize(t);
        const cx = Math.round(x + (cSz.w - 1) / 2);
        const cy = Math.round(y + (cSz.h - 1) / 2);
        // Aura grows with the lot: radius x lotRadiusMult (3 -> 5 at 4x4), strength ~ sqrt(lotCapacityMult) (2 -> 7).
        const fertR = Math.max(3, Math.round(3 * lotRadiusMult('compost_yard', cSz.w, cSz.h)));
        const fertBoost = Math.min(8, Math.max(2, Math.round(2 * Math.sqrt(lotCapacityMult('compost_yard', cSz.w, cSz.h)))));
        for (let fy = -fertR; fy <= fertR; fy++) {
          for (let fx = -fertR; fx <= fertR; fx++) {
            if (fx * fx + fy * fy > fertR * fertR + 1) continue;
            const nx = cx + fx;
            const ny = cy + fy;
            if (inBounds(nx, ny) && ctx.tiles[ny][nx].elevation > 0) {
              ctx.tiles[ny][nx].fertility = Math.min(100, ctx.tiles[ny][nx].fertility + fertBoost);
              noteElementsTile(ctx, nx, ny); // fertility over 70 on bare grass is an elements-tick job
            }
          }
        }
      }
      if (t.structure === 'aqueduct' || t.waterPipe) {
        for (let ay = -3; ay <= 3; ay++) {
          for (let ax = -3; ax <= 3; ax++) {
            if (ax * ax + ay * ay > 10) continue;
            const nx = x + ax;
            const ny = y + ay;
            if (inBounds(nx, ny)) {
              const nt = ctx.tiles[ny][nx];
              nt.moisture = Math.min(100, nt.moisture + 8);
              if (nt.onFire > 0) nt.onFire = Math.max(0, nt.onFire - 2);
            }
          }
        }
      }

      // Gradually modernize existing buildings after Era upgrade (preserving historic-locked facades)
      if (canRedevelopTile(ctx, t) && t.structureEra < civ.era && ctx.rng() < 0.08) {
        t.structureEra = civ.era;
        ctx.markTileDirty?.(x, y);
      }
    }
  }

  for (const civ of ctx.civs) {
    const prevCap = prevCapitalByCiv.get(civ.id);
    if (prevCap && inBounds(prevCap.x, prevCap.y)) {
      const capTile = ctx.tiles[prevCap.y][prevCap.x];
      if (
        capTile.ownerCivId === civ.id &&
        capTile.structure === 'town_hall' &&
        capTile.buildProgress >= 100
      ) {
        civ.capital = { x: prevCap.x, y: prevCap.y };
        civ.cities = [
          { x: prevCap.x, y: prevCap.y },
          ...civ.cities.filter((c) => c.x !== prevCap.x || c.y !== prevCap.y),
        ];
      }
    }
  }

  const newlyPlaguedThisTick = new Set<Tile>();
  if (wastePlagueCandidates.length > 0) {
    const wastePlagueSpawnedByCiv = new Set<number>();
    for (let i = 0; i < wastePlagueCandidates.length; i++) {
      const t = wastePlagueCandidates[i];
      const ownerId = t.ownerCivId;
      if (ownerId === null) continue;
      const civ = ctx.getCiv(ownerId);
      const c = counts.get(ownerId);
      if (!civ || !c || wastePlagueSpawnedByCiv.has(ownerId)) continue;
      const plagueCap = Math.max(2, Math.min(8, Math.round(civ.population / 8000)));
      if (c.plaguedTiles >= plagueCap) continue;
      if (ctx.rng() < 0.025 * sewagePlagueMult(civ)) {
        t.plagueTimer = 3;
        c.plaguedTiles++;
        newlyPlaguedThisTick.add(t);
        wastePlagueSpawnedByCiv.add(ownerId);
        ctx.markTileDirty?.(t.x, t.y);
      }
    }
  }

  // Plague propagation & Density Upgrades (house, farm, market -> level 1..3)
  settleWaste(ctx); // trash totals -> disposal ratio, landfill fill, incinerator upkeep (utilities/waste.ts)
  retireFullLandfills(ctx); // auto-build civs cap a full landfill as a park once a replacement runs
  yield 'tally';
  const systemsByCiv = yield* evaluateCitySystemsSteps(ctx, { advanceNeighborhoodTick: true });
  const beforeAiRoadWaterVer =
    (ctx as { roadOrWaterDirtyVersion?: number }).roadOrWaterDirtyVersion ??
    (ctx as { structureDirtyVersion?: number }).structureDirtyVersion ??
    -1;
  let directOwnerChanged = false;
  yield 'cityBefore';
  const widenedRoadCivs = new Set<number>();
  const wideRoom = wideRoadRoom(loop2Candidates);

  for (let li = 0; li < loop2Candidates.length; li++) {
    const t = loop2Candidates[li];
    if (newlyPlaguedThisTick.has(t)) continue;
    const x = t.x;
    const y = t.y;
    // With disasters off, any lingering plague clears at once (no spread, no hp drain).
    if (t.plagueTimer > 0 && !disastersOn) {
      t.plagueTimer = 0;
      if (t.ownerCivId !== null) {
        const c = counts.get(t.ownerCivId);
        if (c && c.plaguedTiles > 0) c.plaguedTiles--;
      }
      ctx.markTileDirty?.(x, y);
    }
    if (t.plagueTimer > 0) {
      const owner = t.ownerCivId !== null ? ctx.getCiv(t.ownerCivId) : undefined;
      const decay = owner?.ordinances?.free_clinics ? 2 : 1;
      t.plagueTimer = Math.max(0, t.plagueTimer - decay);
      if (t.plagueTimer === 0) {
        if (t.ownerCivId !== null) {
          const c = counts.get(t.ownerCivId);
          if (c && c.plaguedTiles > 0) c.plaguedTiles--;
        }
        ctx.markTileDirty?.(x, y);
      }
      if (t.plagueTimer > 0) {
        if (t.structure !== 'none' && t.structure !== 'ruins' && t.structure !== 'hospital') {
          const beforeHp = t.hp;
          t.hp = Math.max(20, t.hp - 2);
          if (hpVisualCrossed(beforeHp, t.hp, t.maxHp)) ctx.markTileDirty?.(x, y, false);
        }
        const spreadChance = owner?.ordinances?.free_clinics ? 0.04 : 0.08;
        if (ctx.rng() < spreadChance) {
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          const [dx, dy] = dirs[Math.floor(ctx.rng() * dirs.length)];
          if (inBounds(x + dx, y + dy)) {
            const nt = ctx.tiles[y + dy][x + dx];
            if (
              nt.ownerCivId !== null &&
              nt.blessedTimer <= 0 &&
              nt.plagueTimer === 0 &&
              UPGRADABLE_STRUCTURES.has(nt.structure) &&
              isResidentialServiceTarget(nt) &&
              !hasNearbyTile(
                ctx.tiles,
                nt.x,
                nt.y,
                5,
                (s) =>
                  (s.structure === 'hospital' ||
                    s.structure === 'neighborhood_clinic' ||
                    s.structure === 'medical_research_center') &&
                  s.buildProgress >= 100
              )
            ) {
              const ntOwner = ctx.getCiv(nt.ownerCivId);
              const ntCounts = counts.get(nt.ownerCivId);
              const ntCap = ntOwner ? Math.max(2, Math.min(8, Math.round(ntOwner.population / 8000))) : 2;
              if (!ntCounts || ntCounts.plaguedTiles < ntCap) {
                nt.plagueTimer = 3;
                if (ntCounts) ntCounts.plaguedTiles++;
                newlyPlaguedThisTick.add(nt);
                ctx.markTileDirty?.(nt.x, nt.y);
              }
            }
          }
        }
      }
      continue;
    }

    // Traffic auto-widening is an AI-civ behaviour only and only raises the level: every road keeps the type it was
    // built as. The player's roads are never widened for them.
    if (
      t.structure === 'road' &&
      t.ownerCivId !== null &&
      t.ownerCivId !== ctx.chosenCivId &&
      !widenedRoadCivs.has(t.ownerCivId) &&
      (isWideRoad(t) || ((wideRoom.get(t.ownerCivId) ?? 0) > 0 && isThroughRoad(ctx.tiles, x, y)))
    ) {
      const roadOwner = ctx.getCiv(t.ownerCivId);
      const tl = t.trafficLoad ?? 0;
      if (roadOwner) {
        if (t.level === 1 && tl >= 68 && roadOwner.stone >= 6 && roadOwner.gold >= 6 && ctx.rng() < 0.35) {
          t.level = 2;
          ctx.markTileDirty?.(x, y);
          roadOwner.stone -= 3;
          roadOwner.gold -= 3;
          widenedRoadCivs.add(t.ownerCivId);
        } else if (
          t.level === 2 &&
          tl >= 82 &&
          roadOwner.era >= 2 &&
          roadOwner.stone >= 10 &&
          roadOwner.gold >= 10 &&
          ctx.rng() < 0.25
        ) {
          t.level = 3;
          ctx.markTileDirty?.(x, y);
          roadOwner.stone -= 5;
          roadOwner.gold -= 6;
          widenedRoadCivs.add(t.ownerCivId);
        } else if (
          t.level === 3 &&
          tl >= 88 &&
          roadOwner.era >= 3 &&
          roadOwner.stone >= 14 &&
          roadOwner.gold >= 16 &&
          ctx.rng() < 0.2
        ) {
          t.level = 4;
          ctx.markTileDirty?.(x, y);
          roadOwner.stone -= 7;
          roadOwner.gold -= 8;
          widenedRoadCivs.add(t.ownerCivId);
        }
      }
    }

    if (
      t.ownerCivId === null ||
      t.buildProgress < 100 ||
      !UPGRADABLE_STRUCTURES.has(t.structure) ||
      (isMultiTile(t) && !isMultiTilePrimary(t)) ||
      !canRedevelopTile(ctx, t)
    ) {
      continue;
    }

    const { hasRoad, hasWater, hasSupply, hasCivicAura, needsPower, hasPower } =
      evaluateTileUpgradeFactors(ctx, t);

    const cappedCurLevel = (t.level > 3 ? 3 : t.level) as 1 | 2 | 3;
    const eligibleLevel: 1 | 2 | 3 =
      hasRoad && hasWater && hasSupply && hasCivicAura && (!needsPower || hasPower)
        ? 3
        : hasRoad && hasWater && hasSupply
          ? 2
          : cappedCurLevel;

    if (eligibleLevel > t.level) {
      const nextLevel = (t.level + 1) as 1 | 2 | 3;
      const { w: mw, h: mh } = getMultiTileSize(t);
      const areaMult = 1 + (mw * mh - 1) * 0.35;
      const mult = (1 + (eraWeight(t.structureEra) - 1) * 0.35 + (nextLevel - 1) * 0.25) * areaMult;
      const nextMaxHp = Math.round(getStructureDefSafe(t.structure).maxHp * mult);
      const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
      const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = ctx.tiles[oy + dy]?.[ox + dx];
          if (cell && cell.structure === t.structure && cell.ownerCivId === t.ownerCivId) {
            cell.level = nextLevel;
            cell.maxHp = nextMaxHp;
            cell.hp = nextMaxHp;
            ctx.markTileDirty?.(ox + dx, oy + dy);
          }
        }
      }
      ctx.spawnEffect({
        type: 'spark',
        x: t.x + 0.5,
        y: t.y + 0.5,
        timer: 0.55,
        maxTimer: 0.55,
        color: nextLevel === 3 ? '#fde047' : '#38bdf8',
      });
    }
  }

  // Trade route tariffs mapped by Civ ID
  const prevCapBeforeZones = new Map<number, number>();
  for (const civ of ctx.civs) {
    prevCapBeforeZones.set(civ.id, civ.housingCap);
  }
  const tradeGoldByCiv = new Map<number, number>();
  const bankTradeGold = (route: TradeRoute, civId: number): void => {
    tradeGoldByCiv.set(civId, (tradeGoldByCiv.get(civId) ?? 0) + tradeRouteGoldFor(ctx, route, civId));
  };
  for (const r of ctx.tradeRoutes) {
    if (!r.active) continue;
    bankTradeGold(r, r.fromCivId);
    if (r.toCivId !== r.fromCivId) bankTradeGold(r, r.toCivId);
  }

  syncMultiTileProgressAndLevels(ctx, multiTilePrimaryList);
  for (const civ of ctx.civs) {
    const stat = counts.get(civ.id)!;
    if (stat.halls === 0) {
      civ.isAlive = false;
      civ.health = 0;
      civ.capital = null;
      civ.cities = [];
      if (civ.id !== ctx.chosenCivId && hasOwnedTiles.has(civ.id)) {
        for (let dy = 0; dy < MAP_SIZE; dy++) {
          const dRow = ctx.tiles[dy];
          for (let dx = 0; dx < MAP_SIZE; dx++) {
            const dt = dRow[dx];
            if (dt.ownerCivId !== civ.id) continue;
            directOwnerChanged = true;
            dt.ownerCivId = null;
            dt.hasEncampment = undefined;
            dt.zone = 'none';
            dt.zoneDensity = 1;
            if (
              dt.structure === 'watchtower' ||
              dt.structure === 'citadel' ||
              dt.structure === 'sea_fort' ||
              dt.structure === 'wall' ||
              dt.structure === 'gate' ||
              dt.structure === 'barracks'
            ) {
              if (dt.elevation > 0) {
                dt.structure = 'ruins';
                // Freshly fallen walls are rubble, not an ancient site with a relic under it.
                dt.excavated = true;
                dt.ruinKind = 'collapsed';
                dt.ruinArtifactSeed = undefined;
                dt.level = 1;
                dt.hp = STRUCTURE_DEFS.ruins.maxHp;
                dt.maxHp = STRUCTURE_DEFS.ruins.maxHp;
              } else {
                dt.structure = 'none';
                dt.level = 1;
                dt.hp = 0;
                dt.maxHp = 0;
              }
              dt.buildProgress = 100;
              dt.multiTileOrigin = null;
              dt.multiTileSize = null;
              dt.buildingRot = undefined;
            }
            ctx.markTileDirty?.(dx, dy);
          }
        }
      }
      continue;
    }
    civ.isAlive = true;
    const civStructTiles = ownedStructTilesByCiv.get(civ.id) ?? [];
    const sys = systemsByCiv.get(civ.id) ?? createEmptyReport(ctx, civ);
    const ordinances = civ.ordinances ?? createDefaultOrdinances();
    const taxRate = civ.taxRate ?? 9;

    // Dense city blight outbreak risk if overcrowded without Hospital
    const blightChance = (ordinances.free_clinics ? 0.016 : 0.035) * sewagePlagueMult(civ);
    if (disastersOn && civ.population >= 18 && stat.hospitals === 0 && ctx.rng() < blightChance && civ.capital) {
      let victim: Tile | undefined;
      for (let si = 0; si < civStructTiles.length; si++) {
        const t = civStructTiles[si];
        if (
          t.ownerCivId === civ.id &&
          t.buildProgress >= 100 &&
          t.blessedTimer <= 0 &&
          t.plagueTimer === 0 &&
          (t.structure === 'house' ||
            t.structure === 'townhouse' ||
            t.structure === 'villa' ||
            t.structure === 'apartment')
        ) {
          victim = t;
          break;
        }
      }
      if (victim) {
        victim.plagueTimer = 6;
        ctx.markTileDirty?.(victim.x, victim.y);
        ctx.addChronicle(
          `Blight broke out in overcrowding within ${civ.name}! Build a Hospital or cast Sacred Ward.`,
          'warn',
          { x: victim.x, y: victim.y }
        );
      }
    }

    const totalHousing = stat.houses + stat.townhouses + stat.villas + stat.apartments;
    const festivalActive = (civ.festivalTimer ?? 0) > 0;
    if (civ.deityAspect) {
      const unlockedTier = evaluateDeityPerkTier(ctx, civ).tier;
      civ.deityPerkTier = Math.max(civ.deityPerkTier ?? 1, unlockedTier);
    }
    const deityMods = getDeityModifiers(civ.deityAspect, civ.deityPerkTier ?? 1, festivalActive);
    const festBonuses = festivalActive
      ? computeStreetFestivalBonuses(civ.deityAspect, civ.population)
      : null;

    const eduHealthMult = getDepartmentBudgetMult(civ, 'educationHealth', 'health'); // [review-fix]
    const hospitalCoverage = getHealthCoverage(ctx, civ.id);
    const factionMods = getFactionYieldModifiers(civ);
    const charterMods = getCharterBuffModifiers(civ);
    const effSmog = Math.max(0, sys.avgPollution + charterMods.pollDelta);
    const smogPenalty = Math.min(
      18,
      Math.round((effSmog * 0.28) / Math.max(1, deityMods.smogScrubMult))
    );
    const rawHealth =
      72 +
      // Service capacity: hospitals help only the residents they serve at strength (healthCoverage 0..1, 1 = all).
      Math.round(stat.hospitals * hospitalCoverage * 12 * eduHealthMult) +
      stat.aqueducts * 4 +
      stat.theaters * 3 +
      stat.parks * 3 +
      stat.villas * 2 +
      stat.manors * 5 +
      stat.stadiums * 4 +
      stat.biodomes * 5 +
      stat.packHealthBonus +
      Math.min(8, stat.pharmaLabs * 2) +
      stat.megaWonders * 4 +
      (stat.hasWorldTree ? 10 : 0) +
      deityMods.healthBonus +
      (festBonuses?.healthBonus ?? 0) +
      charterMods.healthBonus +
      // Eco Wardens bonus: applied here only (steady-state +3 health); not re-added after smoothing or in appeal.
      factionMods.healthRecoveryBonus * 3 +
      Math.min(4, stat.bikeStreets * 0.3) +
      (ordinances.free_clinics ? 10 : 0) +
      (civ.food >= Math.min(120, 18 + civ.population * 0.4) ? 6 : -8) -
      Math.min(25, Math.max(0, totalHousing - 8 - stat.hospitals * hospitalCoverage * 4 - stat.aqueducts * 2) * 1.5) -
      Math.min(14, (stat.factories + stat.autoPlants) * 2) -
      smogPenalty -
      Math.min(12, Math.floor((sys.unwateredBuildings + sys.unpoweredBuildings * 0.5) * 0.6)) -
      Math.max(0, (taxRate - 11) * 2) -
      plagueHealthPenalty(stat.plaguedTiles, totalHousing) -
      sewageHealthPenalty(civ) -
      deathcareHealthPenalty(civ);
    const demoHealth = sys.demographics ?? civ.demographics;
    let seniorCareHealthDelta = 0;
    if (demoHealth && demoHealth.seniorCareDemandFactor >= 1.15) {
      const avgCare =
        totalHousing > 0
          ? (demoHealth.hospitalAccessPct + demoHealth.parkAccessPct + demoHealth.transitAccessPct) / 3
          : (demoHealth.parkAccessPct + demoHealth.transitAccessPct) / 2;
      if (avgCare < 55 && ctx.crisisSettings?.enabled !== false) {
        seniorCareHealthDelta = -Math.min(
          8,
          Math.round((55 - avgCare) * 0.15 * demoHealth.seniorCareDemandFactor)
        );
      } else if (avgCare >= 70) {
        seniorCareHealthDelta = Math.min(4, Math.round((avgCare - 65) * 0.1));
      }
    }
    const peakHealthDelta = (civ.utilityPeakReport?.residentialHealthDelta ?? 0) + getActiveDisasterModifiers(ctx, civ.id).healthDelta;
    // [review-fix] a persistent drain (unanswered medical calls, sickness; see emergencyResponse.ts addHealthDrain)
    // lowers the target so the 50/50 smoothing below cannot wash it out in two ticks.
    const clampedHealth = Math.max(
      0,
      Math.min(100, Math.min(100, rawHealth + seniorCareHealthDelta) + peakHealthDelta - takeHealthDrain(civ))
    );
    civ.health = Math.max(
      0,
      Math.min(100, Math.round(civ.health * 0.5 + clampedHealth * 0.5))
    );

    // Passive baseline economy scaled by structures, supply chains, power grid & tax policies
    ensureCityBills(ctx, civ);
    ensureCityMarket(ctx, civ);
    const yields = computeRawYields(ctx, civ, stat, tradeGoldByCiv.get(civ.id) ?? 0, sys);
    civ.food = Math.max(stat.farms > 0 ? 8 : 0, civ.food + yields.netFood);
    civ.wood += yields.wood;
    civ.stone += yields.stone;
    // Coal Mines: dig what each seam gives and take the same tons out of it. This is the only place the seams change
    // (the HUD rate preview and every other pass only read them), and it runs once per macro tick. The seam is read
    // again here, so one that was built over or terraformed since the census digs nothing and credits nothing.
    const minesCoal = civMinesCoal(ctx, civ);
    if (minesCoal && stat.coalSeams.length > 0) {
      let dug = 0;
      for (let i = 0; i < stat.coalSeams.length; i++) {
        const seam = stat.coalSeams[i];
        if (
          seam.ownerCivId !== civ.id ||
          seam.structure !== 'coal_mine' ||
          seam.buildProgress < 100 ||
          seam.resourceNode !== 'coal' ||
          seam.resourceAmount <= 0
        ) {
          continue;
        }
        const take = Math.min(COAL_MINE_DRAIN_PER_TICK, seam.resourceAmount);
        dug += take;
        if (take >= seam.resourceAmount) {
          // Dug out. The mine stays and idles. Only now does the map redraw: a tick's worth of coal changes nothing visible.
          seam.resourceAmount = 0;
          seam.resourceNode = 'none';
          ctx.markTileDirty?.(seam.x, seam.y, false);
        } else {
          seam.resourceAmount -= take;
        }
      }
      civ.coal = (civ.coal ?? 0) + dug;
    }
    // Coal sells for gold: a share of the stockpile, counted after this tick's digging was added, goes to market. This
    // runs for any city with a stockpile, mine or no mine, so what is left after a seam runs dry still sells down to 0.
    // A legacy city (no stockpile) and every computer civ (even one holding a captured Coal Mine) sells nothing.
    let coalSaleGold = 0;
    if (minesCoal) {
      const sale = coalSaleForPolicy(civ.coal ?? 0, civ.coalTradePolicy ?? 'export');
      civ.coal = (civ.coal ?? 0) - sale.tons;
      coalSaleGold = sale.gold;
    }
    // Oil Derricks: pump what each field gives and take the same tons out of it (the only place a field changes), then
    // sell a share of the stockpile with the coal. The field is read again here, so one that was built over or
    // terraformed since the census pumps nothing and credits nothing. [feat-resource-deposits-oil]
    const pumpsOil = civPumpsOil(ctx, civ);
    if (pumpsOil && stat.oilFields.length > 0) {
      let pumped = 0;
      for (let i = 0; i < stat.oilFields.length; i++) {
        const field = stat.oilFields[i];
        if (
          field.ownerCivId !== civ.id ||
          field.structure !== 'oil_derrick' ||
          field.buildProgress < 100 ||
          field.resourceNode !== 'oil' ||
          field.resourceAmount <= 0
        ) {
          continue;
        }
        const take = Math.min(OIL_DERRICK_DRAIN_PER_TICK, field.resourceAmount);
        pumped += take;
        if (take >= field.resourceAmount) {
          // Pumped dry. The derrick stays and idles; only now does the map redraw.
          field.resourceAmount = 0;
          field.resourceNode = 'none';
          ctx.markTileDirty?.(field.x, field.y, false);
        } else {
          field.resourceAmount -= take;
        }
      }
      civ.oil = (civ.oil ?? 0) + pumped;
    }
    let oilSaleGold = 0;
    if (pumpsOil) {
      const sale = oilSaleForPolicy(civ.oil ?? 0, stat.refineries > 0, civ.oilTradePolicy ?? 'export'); // one finished refinery is enough; a second adds nothing
      civ.oil = (civ.oil ?? 0) - sale.tons;
      oilSaleGold = sale.gold;
    }
    // Dedicated Fishing Wharf -> Cannery production chain: drain shoals and record landed seafood rate.
    // Food & export gold were already included in `yields` above so creditResources is false here.
    if (stat.fishingWharves > 0 || stat.canneries > 0) {
      stepFishingWharfAndCanneryTick(ctx, civ, {
        wharfTiles: stat.fishingWharfTiles,
        canneryTiles: stat.canneryTiles,
        creditResources: false,
      });
    }
    civ.gold += yields.gold + coalSaleGold + oilSaleGold;
    noteSpectacleTourismGold(ctx, civ, charterMods.goldMult); // what a reload must keep back of a show's fee
    // Roll over transient unit trip gold accumulated since the last macro tick into a smoothed per-tick rate.
    const tickUnitGold = civ.unitGoldAccum ?? 0;
    civ.unitGoldAccum = 0;
    civ.unitGoldPerTick =
      civ.unitGoldPerTick === undefined
        ? tickUnitGold
        : Number((civ.unitGoldPerTick * 0.5 + tickUnitGold * 0.5).toFixed(2));
    if (paysRunningCosts(ctx, civ)) settleCityBills(ctx, civ, yields.running, yields.gold + coalSaleGold + oilSaleGold);
    else if (civ.cityBills) civ.cityBills.strain = 0; // Infinite Mana switched on: nothing is owed
    if (civ.cityMarket) {
      civ.cityMarket.spending = yields.spending;
      civ.cityMarket.shopCapacity = yields.shopCapacity;
      civ.cityMarket.employedPct = Math.round(employedShare(sys.jobsAvailable + (sys.crossCivLabor?.residentsWorkingAbroad ?? 0), sys.workforce) * 100);
      const isLinked = (ctx.borderConnections ?? []).some((c) => c.civId === civ.id);
      const regP = isLinked
        ? computeRegionalPrices((ctx as { worldSeed?: number }).worldSeed ?? 1, ctx.paceYear, ctx.totalTicks, ctx.season)
        : undefined;
      stepCityMarket(ctx, civ, {
        granaries: stat.granaries,
        warehouses: stat.warehouses,
        eaten: yields.foodConsumed,
        linked: isLinked,
        billPerTick: yields.running.total,
        ...(regP ? { priceMults: { food: regP.food.mult, wood: regP.wood.mult, stone: regP.stone.mult } } : {}),
      });
    }
    civ.knowledge += yields.lore;

    // Subtle faith trickle from chosen temples, theaters, sanctums & wonders
    if (civ.id === ctx.chosenCivId && yields.structureFaith > 0) {
      ctx.addFaith(
        yields.structureFaith *
          deityMods.faithRateMult *
          factionMods.faithMult *
          charterMods.faithMult *
          getMayorMandateModifiers(civ).faithMult
      );
    }

    // Organic RCI zoned development & density upgrades (always runs for all civs)
    const rciDemand = computeRciDemand(ctx, civ, sys);
    // What this city's industry lacks right now (granaries, warehouses, goods makers): one budget per civ per tick.
    const industrialNeeds = computeIndustrialNeeds(ctx, civ, sys, yields.netFood);
    const avgHomeScore = processZonesForCiv(
      ctx,
      civ,
      rciDemand,
      habitTilesByCiv.get(civ.id),
      zonedTilesByCiv.get(civ.id),
      industrialNeeds
    );
    if (avgHomeScore !== undefined) homeScoreByCiv.set(civ.id, avgHomeScore);
    growNightlifeQuarters(ctx, civ, zonedTilesByCiv.get(civ.id));

    // Phase 1, 2 & 5 Municipal Transit, Dispatch & Freight Fleet Spawning
    const depotPriority = (role: UnitRole, st: StructureType): number => {
      if (role === 'school_bus') return st === 'high_school' ? 2 : 1;
      if (role === 'dump_truck') return st === 'plasma_gasifier' ? 3 : st === 'incinerator' ? 2 : 1;
      if (role === 'sanitation_truck') return st === 'recycling_center' ? 3 : st === 'compost_yard' ? 2 : 1;
      return 1;
    };
    const spawnFleetVehicle = (
      role: UnitRole,
      homePred: (t: Tile) => boolean,
      targetCap: number
    ): void => {
      if (targetCap <= 0 || countNonWildlifeUnits(ctx) >= 260) return;
      let existing = 0;
      const homedByKey = new Map<number, number>();
      for (let ui = 0; ui < ctx.units.length; ui++) {
        const u = ctx.units[ui];
        if (u.hp > 0 && u.civId === civ.id && u.role === role) {
          existing++;
          const key = u.homeY * MAP_SIZE + u.homeX;
          homedByKey.set(key, (homedByKey.get(key) ?? 0) + 1);
        }
      }
      if (existing >= targetCap) return;
      let homeTile: Tile | undefined;
      let bestCount = Infinity;
      let bestPrio = -1;
      for (let si = 0; si < civStructTiles.length; si++) {
        const t = civStructTiles[si];
        if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
        if (t.ownerCivId !== civ.id || t.buildProgress < 100 || !homePred(t)) continue;
        const cnt = homedByKey.get(t.y * MAP_SIZE + t.x) ?? 0;
        const prio = depotPriority(role, t.structure);
        if (cnt < bestCount || (cnt === bestCount && prio > bestPrio)) {
          bestCount = cnt;
          bestPrio = prio;
          homeTile = t;
        }
      }
      if (!homeTile) return;
      ctx.spawnUnit({
        role,
        civId: civ.id,
        x: homeTile.x + 0.5,
        y: homeTile.y + 0.5,
        tx: homeTile.x + 0.5,
        ty: homeTile.y + 0.5,
        state: 'idle',
        homeX: homeTile.x,
        homeY: homeTile.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 95,
        maxHp: 95,
        attack: 0,
        cooldown: 0,
        era: civ.era,
        animPhase: ctx.rng() * 6,
        stateTimer: 0.1,
      });
    };

    // Line-bound O(1) transit fleet spawning (bus, tour_bus, tram, train, el_rail, freight_train) up to line.fleetSize
    const lineRoleForMode = (mode: string): UnitRole | null => {
      if (mode === 'bus') return 'bus';
      if (mode === 'tour_bus') return 'tour_bus';
      if (mode === 'tram') return 'tram';
      if (mode === 'rail' || mode === 'el_rail') return 'train';
      if (mode === 'freight_rail') return 'freight_train';
      return null;
    };
    const civRoutedLines = ctx.transitLines.filter(
      (l) => l.civId === civ.id && l.path && l.path.length >= 2
    );
    for (const line of civRoutedLines) {
      // [review-fix] Line vehicles (and the express bus / tram the Transit slider bills for) may use the municipal
      // reserve above the 260 ambient cap; before, a busy city (260+ units) never got its express vehicles but paid.
      if (countNonWildlifeUnits(ctx) >= MUNICIPAL_UNIT_CAP) break;
      const role = lineRoleForMode(line.mode);
      if (!role) continue;
      // [feat-budget-emergency]
      // Transit funding at 120 %+ runs one express bus / tram per line on top of its fleet (sim/budget.ts).
      const targetFleet =
        Math.max(1, Math.min(MAX_TRANSIT_FLEET, line.fleetSize ?? 1)) + expressExtraVehicles(civ, line.mode);
      // [/feat-budget-emergency]
      const boundCount = ctx.units.filter(
        (u) => u.civId === civ.id && u.role === role && u.lineId === line.id
      ).length;
      if (boundCount >= targetFleet) continue;
      const path = line.path!;
      for (let k = boundCount; k < targetFleet && countNonWildlifeUnits(ctx) < MUNICIPAL_UNIT_CAP; k++) {
        // [review-fix] Lines that share a route used to spawn their vehicles on the very same waypoint (ids 325/326 at
        // one point). Start from the even slot and walk along the path; take the first spot at least 2.5 tiles from any
        // same-kind vehicle, else (short routes) the spot farthest from all of them.
        const baseIdx = Math.max(
          0,
          Math.min(path.length - 1, Math.floor((k / targetFleet) * (path.length - 1)))
        );
        let wpIdx = baseIdx;
        let bestGap = -1;
        for (let probe = 0; probe < path.length; probe++) {
          const cand = (baseIdx + probe) % path.length;
          const cp = path[cand];
          let gap = Infinity;
          for (const o of ctx.units) {
            if (o.role !== role) continue;
            const d = Math.hypot(o.x - (cp.x + 0.5), o.y - (cp.y + 0.5));
            if (d < gap) gap = d;
          }
          if (gap > bestGap) {
            bestGap = gap;
            wpIdx = cand;
          }
          if (gap >= 2.5) break;
        }
        const sp = path[wpIdx];
        ctx.spawnUnit({
          role,
          civId: civ.id,
          x: sp.x + 0.5,
          y: sp.y + 0.5,
          tx: sp.x + 0.5,
          ty: sp.y + 0.5,
          state: line.loop || k % 2 === 0 ? 'move' : 'return',
          homeX: line.from.x,
          homeY: line.from.y,
          lineId: line.id,
          routeWaypointIdx: wpIdx,
          routeDir: line.loop || k % 2 === 0 ? 1 : -1,
          carryType: 'none',
          carryAmount: 0,
          hp: role === 'train' || role === 'freight_train' ? 140 : 90,
          maxHp: role === 'train' || role === 'freight_train' ? 140 : 90,
          attack: 0,
          cooldown: 0,
          era: civ.era,
          animPhase: ctx.rng() * 6,
          stateTimer: 0.1,
        });
      }
    }

    spawnFleetVehicle(
      'bus',
      (t) => t.structure === 'transit_depot' || hasSubwayStation(t),
      Math.min(3, stat.transitDepots + stat.metroStations)
    );
    spawnFleetVehicle(
      'train',
      (t) =>
        (t.structure === 'train_station' || t.structure === 'grand_central') &&
        !ctx.units.some((u) => u.civId === civ.id && u.role === 'train' && u.homeX === t.x && u.homeY === t.y),
      Math.min(4, stat.trainStations + stat.grandCentrals)
    );
    // Off-map regional commuter rail trains shuttling between rail/HSR border edges and local stations
    const railBorders = (ctx.borderConnections ?? []).filter(
      (bc) => bc.civId === civ.id && (bc.kind === 'rail' || bc.kind === 'hsr')
    );
    if (railBorders.length > 0 && stat.trainStations + stat.grandCentrals > 0 && countNonWildlifeUnits(ctx) < MUNICIPAL_UNIT_CAP) {
      for (const bc of railBorders.slice(0, 2)) {
        const lid = `regional_edge:${bc.side}`;
        if (ctx.units.some((u) => u.civId === civ.id && u.role === 'train' && u.lineId === lid)) continue;
        if (countNonWildlifeUnits(ctx) >= MUNICIPAL_UNIT_CAP) break;
        ctx.spawnUnit({
          role: 'train',
          civId: civ.id,
          x: bc.x + 0.5,
          y: bc.y + 0.5,
          tx: bc.x + 0.5,
          ty: bc.y + 0.5,
          state: 'idle',
          homeX: bc.x,
          homeY: bc.y,
          lineId: lid,
          carryType: 'none',
          carryAmount: 0,
          hp: 100,
          maxHp: 100,
          attack: 0,
          cooldown: 0,
          era: civ.era,
          animPhase: ctx.rng() * 6,
          stateTimer: 0.2,
        });
      }
    }
    const extFleetTotals = getCivExtensionTotals(ctx, civ.id);
    spawnFleetVehicle(
      'fire_engine',
      (t) => t.structure === 'fire_station' || t.structure === 'fire_aviation_base',
      Math.min(3 + extFleetTotals.extraFireVehicles, stat.fireStations + extFleetTotals.extraFireVehicles)
    );
    // Incidents only exist for the player's civ, so AI police cars would patrol forever and eat the unit cap.
    if (civ.id === ctx.chosenCivId) {
      spawnFleetVehicle(
        'police_car',
        (t) => t.structure === 'police_station' || t.structure === 'police_hq',
        Math.min(3, stat.policeStations)
      );
    }
    spawnFleetVehicle(
      'medic_cart',
      (t) =>
        t.structure === 'hospital' ||
        t.structure === 'neighborhood_clinic' ||
        t.structure === 'medical_research_center',
      stat.hospitals > 0 && (civ.population >= 18 || stat.plaguedTiles > 0)
        ? Math.min(3 + extFleetTotals.extraMedicalVehicles, Math.ceil(stat.hospitals) + extFleetTotals.extraMedicalVehicles)
        : 0
    );
    // The same rule units.ts applies to a hearse's home, plus a road to set out on. Spawning somewhere a hearse cannot
    // stay would despawn it at once.
    const hearseHome = (t: Tile): boolean => isHearseHome(t, civ.id) && hasDeathcareRoadAccess(ctx.tiles, t);
    const activeDeathcareSites = civStructTiles.filter(hearseHome).length;
    spawnFleetVehicle(
      'hearse',
      hearseHome,
      activeDeathcareSites > 0 && civ.population >= 60 ? Math.min(4, activeDeathcareSites) : 0
    );
    const compactorDepots = stat.recyclingCenters + stat.compostYards;
    const heavyWasteSites = heavyWasteSiteCount(civ);
    spawnFleetVehicle(
      'sanitation_truck',
      (t) =>
        t.structure === 'recycling_center' ||
        t.structure === 'compost_yard' ||
        t.structure === 'landfill' ||
        t.structure === 'incinerator' ||
        t.structure === 'plasma_gasifier',
      compactorDepots > 0
        ? Math.min(
            6,
            Math.max(
              compactorDepots + (wasteSiteCount(civ) > 0 ? 1 : 0),
              Math.min(4, 1 + Math.floor(civ.population / 800))
            )
          )
        : wasteSiteCount(civ) > 0
          ? Math.min(
              4,
              Math.max(
                Math.min(2, wasteSiteCount(civ)),
                Math.min(3, 1 + Math.floor(civ.population / 1000))
              )
            )
          : 0
    );
    spawnFleetVehicle(
      'dump_truck',
      (t) =>
        t.structure === 'landfill' ||
        t.structure === 'incinerator' ||
        t.structure === 'plasma_gasifier',
      heavyWasteSites > 0 ? Math.min(6, heavyWasteSites * 2) : 0
    );
    spawnFleetVehicle(
      'school_bus',
      (t) => t.structure === 'high_school' || t.structure === 'school',
      civ.era >= 2 && civ.population >= 40 && stat.schools + stat.highSchools > 0
        ? Math.min(4, stat.schools + stat.highSchools * 2)
        : 0
    );
    const freightSources = stat.warehouses + stat.factories + stat.specialtyIndCount + stat.farms;
    const freightSinks = stat.markets + stat.taverns + stat.emporiums + stat.offices + stat.specialtyComCount;
    const hasDepot = stat.warehouses + stat.factories + stat.specialtyIndCount >= 1;
    spawnFleetVehicle(
      'delivery_van',
      (t) =>
        hasDepot
          ? t.structure === 'warehouse' ||
            t.structure === 'freight_depot' ||
            t.structure === 'rail_transfer_yard' ||
            t.structure === 'cargo_seaport' ||
            t.structure === 'cargo_quay' ||
            t.structure === 'workshop' ||
            t.structure === 'factory' ||
            t.structure === 'logistics_hub' ||
            t.structure === 'food_plant' ||
            t.structure === 'brewery' ||
            t.structure === 'furniture_mill' ||
            t.structure === 'textile_plant' ||
            t.structure === 'electronics_plant' ||
            t.structure === 'pharma_lab' ||
            t.structure === 'auto_plant' ||
            t.structure === 'steel_mill' ||
            t.structure === 'semiconductor_fab'
          : t.structure === 'farm',
      hasDepot && freightSinks >= 1 ? Math.min(3, Math.ceil(freightSources / 2)) : 0
    );

    // R2: Spawn Passenger Ferries along active Ferry TransitLines
    const civFerryLines = ctx.transitLines.filter(
      (l) =>
        l.civId === civ.id &&
        l.mode === 'ferry' &&
        l.path &&
        l.path.length >= 2 &&
        isFerryLineOperational(ctx.tiles, l, ctx.civs)
    );
    let existingFerries = ctx.units.filter((u) => u.civId === civ.id && u.role === 'ferry').length;
    for (const fl of civFerryLines) {
      if (existingFerries >= 4 || countNonWildlifeUnits(ctx) >= 260) break;
      const alreadyHas = ctx.units.some(
        (u) =>
          u.civId === civ.id &&
          u.role === 'ferry' &&
          u.homeX === fl.from.x &&
          u.homeY === fl.from.y &&
          u.railDestX === fl.to.x &&
          u.railDestY === fl.to.y
      );
      if (alreadyHas) continue;
      const spawnPt =
        fl.path!.find((p) => isNavigableWater(ctx.tiles[p.y]?.[p.x])) ?? fl.path![1] ?? fl.from;
      ctx.spawnUnit({
        role: 'ferry',
        civId: civ.id,
        x: spawnPt.x + 0.5,
        y: spawnPt.y + 0.5,
        tx: spawnPt.x + 0.5,
        ty: spawnPt.y + 0.5,
        state: 'move',
        homeX: fl.from.x,
        homeY: fl.from.y,
        railDestX: fl.to.x,
        railDestY: fl.to.y,
        carryType: 'none',
        carryAmount: 1,
        hp: 120,
        maxHp: 120,
        attack: 0,
        cooldown: 0,
        era: civ.era,
        animPhase: ctx.rng() * 6,
        stateTimer: 0.1,
      });
      existingFerries++;
    }

    // R2: Spawn Container Cargo Ships from active non-blockaded Cargo Seaports & Modular Cargo Quays
    if ((stat.cargoSeaports > 0 || (civ.seaport?.cargoQuays ?? 0) > 0) && countNonWildlifeUnits(ctx) < 260) {
      const modularCargoBoost = (civ.seaport?.tier ?? 0) >= 2 ? 1 : 0;
      const cargoCap = Math.min(5, stat.cargoSeaports * 2 + modularCargoBoost);
      const existingShips = ctx.units.filter(
        (u) => u.civId === civ.id && u.role === 'cargo_ship'
      ).length;
      if (existingShips < cargoCap) {
        const activePorts: Tile[] = [];
        for (let si = 0; si < civStructTiles.length; si++) {
          const pt = civStructTiles[si];
          if (
            pt.ownerCivId === civ.id &&
            (pt.structure === 'cargo_seaport' || pt.structure === 'cargo_quay') &&
            pt.buildProgress >= 100 &&
            isMultiTilePrimary(pt) &&
            !pt.blockaded
          ) {
            activePorts.push(pt);
          }
        }
        if (activePorts.length > 0) {
          const startIdx = existingShips % activePorts.length;
          for (let ai = 0; ai < activePorts.length; ai++) {
            const port = activePorts[(startIdx + ai) % activePorts.length];
            const { w: mw, h: mh } = getMultiTileSize(port);
            let waterSpot: Tile | null = null;
            for (let dy = -1; dy <= mh && !waterSpot; dy++) {
              for (let dx = -1; dx <= mw && !waterSpot; dx++) {
                if (dx >= 0 && dx < mw && dy >= 0 && dy < mh) continue;
                const nx = port.x + dx;
                const ny = port.y + dy;
                if (
                  inBounds(nx, ny) &&
                  isNavigableWater(ctx.tiles[ny][nx]) &&
                  hasOpenHarborWater(ctx, civ.id, port, nx, ny, 8)
                ) {
                  waterSpot = ctx.tiles[ny][nx];
                }
              }
            }
            if (waterSpot) {
              ctx.spawnUnit({
                role: 'cargo_ship',
                civId: civ.id,
                x: waterSpot.x + 0.5,
                y: waterSpot.y + 0.5,
                tx: waterSpot.x + 0.5,
                ty: waterSpot.y + 0.5,
                state: 'idle',
                homeX: port.x,
                homeY: port.y,
                carryType: 'none',
                carryAmount: 0,
                hp: 150,
                maxHp: 150,
                attack: 0,
                cooldown: 0,
                era: civ.era,
                animPhase: ctx.rng() * 6,
                stateTimer: 0.1,
              });
              break;
            }
          }
        }
      }
    }

    // Auto-dispatch Water Taxis & Gondolas across connected water_taxi_stop canal/river networks
    if (countNonWildlifeUnits(ctx) < 260) {
      const wtNet = findWaterTaxiNetwork(ctx.tiles, civ.id, civStructTiles);
      if (wtNet.clusters.length > 0) {
        const wtCap = Math.min(6, wtNet.stops.length);
        let existingTaxis = ctx.units.filter((u) => u.civId === civ.id && u.role === 'water_taxi').length;
        for (const cluster of wtNet.clusters) {
          if (existingTaxis >= wtCap || countNonWildlifeUnits(ctx) >= 260) break;
          const wantedInCluster = Math.min(3, Math.max(1, Math.floor(cluster.length / 2)));
          let haveInCluster = 0;
          for (const st of cluster) {
            haveInCluster += ctx.units.filter(
              (u) => u.civId === civ.id && u.role === 'water_taxi' && u.homeX === st.x && u.homeY === st.y
            ).length;
          }
          if (haveInCluster >= wantedInCluster) continue;
          const origin = cluster[haveInCluster % cluster.length];
          const dest = cluster[(haveInCluster + 1) % cluster.length];
          ctx.spawnUnit({
            role: 'water_taxi',
            civId: civ.id,
            x: origin.waterCoord.x + 0.5,
            y: origin.waterCoord.y + 0.5,
            tx: dest.waterCoord.x + 0.5,
            ty: dest.waterCoord.y + 0.5,
            state: 'move',
            homeX: origin.x,
            homeY: origin.y,
            railDestX: dest.x,
            railDestY: dest.y,
            carryType: 'none',
            carryAmount: 0,
            hp: 100,
            maxHp: 100,
            attack: 0,
            cooldown: 0,
            era: civ.era,
            animPhase: (((origin.x * 31 + origin.y * 17) & 63) / 10),
            stateTimer: 0.2,
          });
          existingTaxis++;
        }
      }
    }

    // Auto-dispatch chain-tagged Freight Semi-Trucks linking farms/mines/ports -> factories -> markets/seaports
    if (civ.era >= 2 && countNonWildlifeUnits(ctx) < 260) {
      const existingTrucks = ctx.units.filter((u) => u.civId === civ.id && u.role === 'freight_truck').length;
      const truckCap = 6;
      if (existingTrucks < truckCap) {
        const adjRoadOf = (b: Tile): Tile | null => {
          const { w: bw, h: bh } = getMultiTileSize(b);
          let bannedFallback: Tile | null = null;
          for (let dy = -1; dy <= bh; dy++) {
            for (let dx = -1; dx <= bw; dx++) {
              if (dx >= 0 && dx < bw && dy >= 0 && dy < bh) continue;
              const nt = ctx.tiles[b.y + dy]?.[b.x + dx];
              if (
                nt &&
                (nt.structure === 'road' || nt.structure === 'bridge' || nt.structure === 'roundabout') &&
                nt.buildProgress >= 80
              ) {
                if (!isTileHeavyTrafficBanned(ctx.tiles, ctx.districts, nt)) {
                  return nt;
                }
                if (!bannedFallback) bannedFallback = nt;
              }
            }
          }
          return bannedFallback;
        };
        const sources: Array<{ tile: Tile; road: Tile; chain: 'food' | 'timber' | 'steel_auto' | 'clean_tech' }> = [];
        const sinks: Array<{ tile: Tile; road: Tile; chain: 'food' | 'timber' | 'steel_auto' | 'clean_tech' }> = [];
        for (let si = 0; si < civStructTiles.length; si++) {
          const pt = civStructTiles[si];
          if (pt.ownerCivId !== civ.id || pt.buildProgress < 100 || !isMultiTilePrimary(pt) || isVacant(pt)) continue;
          const st = pt.structure;
          if (
            st === 'farm' ||
            st === 'granary' ||
            st === 'hunting_lodge' ||
            st === 'lumber_camp' ||
            st === 'mine' ||
            st === 'coal_mine' ||
            st === 'oil_derrick' ||
            st === 'ore_extractor' ||
            st === 'refinery' ||
            st === 'dock' ||
            st === 'cargo_seaport' ||
            st === 'cargo_quay' ||
            st === 'warehouse' ||
            st === 'freight_depot' ||
            st === 'rail_transfer_yard' ||
            st === 'logistics_hub' ||
            st === 'eco_arcology'
          ) {
            const road = adjRoadOf(pt);
            if (road) {
              const chain: 'food' | 'timber' | 'steel_auto' | 'clean_tech' =
                st === 'lumber_camp'
                  ? 'timber'
                  : st === 'mine' || st === 'coal_mine' || st === 'oil_derrick' || st === 'ore_extractor' || st === 'refinery'
                    ? 'steel_auto'
                    : st === 'cargo_seaport' || st === 'cargo_quay' || st === 'rail_transfer_yard' || st === 'logistics_hub'
                      ? 'clean_tech'
                      : 'food';
              sources.push({ tile: pt, road, chain });
            }
          } else if (
            st === 'workshop' ||
            st === 'forge' ||
            st === 'factory' ||
            st === 'food_plant' ||
            st === 'cannery' ||
            st === 'grand_bakery' ||
            st === 'brewery' ||
            st === 'sawmill' ||
            st === 'paper_mill' ||
            st === 'printing_press_works' ||
            st === 'furniture_mill' ||
            st === 'textile_plant' ||
            st === 'steel_mill' ||
            st === 'auto_plant' ||
            st === 'mega_gigafactory' ||
            st === 'titan_foundry' ||
            st === 'semiconductor_fab' ||
            st === 'electronics_plant' ||
            st === 'pharma_lab' ||
            st === 'market' ||
            st === 'grocer' ||
            st === 'bistro' ||
            st === 'tavern' ||
            st === 'taproom' ||
            st === 'cocktail_bar' ||
            st === 'boutique_arcade' ||
            st === 'emporium' ||
            st === 'craft_market' ||
            st === 'showroom' ||
            st === 'department_store' ||
            st === 'data_center' ||
            st === 'power_plant' ||
            st === 'gas_plant'
          ) {
            const road = adjRoadOf(pt);
            if (road) {
              const chain: 'food' | 'timber' | 'steel_auto' | 'clean_tech' =
                st === 'furniture_mill' || st === 'textile_plant' || st === 'sawmill' || st === 'paper_mill' || st === 'printing_press_works'
                  ? 'timber'
                  : st === 'steel_mill' ||
                      st === 'auto_plant' ||
                      st === 'mega_gigafactory' ||
                      st === 'forge' ||
                      st === 'titan_foundry' ||
                      st === 'showroom' ||
                      st === 'power_plant' ||
                      st === 'gas_plant'
                    ? 'steel_auto'
                    : st === 'semiconductor_fab' ||
                        st === 'electronics_plant' ||
                        st === 'pharma_lab' ||
                        st === 'data_center'
                      ? 'clean_tech'
                      : 'food';
              if (
                st === 'food_plant' ||
                st === 'cannery' ||
                st === 'grand_bakery' ||
                st === 'brewery' ||
                st === 'sawmill' ||
                st === 'paper_mill' ||
                st === 'printing_press_works' ||
                st === 'furniture_mill' ||
                st === 'textile_plant' ||
                st === 'steel_mill' ||
                st === 'auto_plant' ||
                st === 'mega_gigafactory' ||
                st === 'titan_foundry' ||
                st === 'semiconductor_fab' ||
                st === 'electronics_plant' ||
                st === 'pharma_lab' ||
                st === 'factory' ||
                st === 'workshop' ||
                st === 'forge'
              ) {
                sources.push({ tile: pt, road, chain });
              }
              sinks.push({ tile: pt, road, chain });
            }
          }
        }
        if (sources.length > 0 && sinks.length > 0) {
          let spawnedHere = existingTrucks;
          for (let i = 0; i < sinks.length && spawnedHere < truckCap && countNonWildlifeUnits(ctx) < 260; i++) {
            const dst = sinks[(existingTrucks + i) % sinks.length];
            const src =
              sources.find((s) => s.chain === dst.chain && (s.road.x !== dst.road.x || s.road.y !== dst.road.y)) ??
              sources.find(
                (s) =>
                  (s.tile.structure === 'warehouse' ||
                    s.tile.structure === 'freight_depot' ||
                    s.tile.structure === 'logistics_hub' ||
                    s.tile.structure === 'rail_transfer_yard' ||
                    s.tile.structure === 'cargo_seaport' ||
                    s.tile.structure === 'cargo_quay') &&
                  (s.road.x !== dst.road.x || s.road.y !== dst.road.y)
              );
            if (!src) continue;
            const dup = ctx.units.some(
              (u) =>
                u.civId === civ.id &&
                u.role === 'freight_truck' &&
                ((u.homeX === src.road.x &&
                  u.homeY === src.road.y &&
                  u.railDestX === dst.road.x &&
                  u.railDestY === dst.road.y) ||
                  (u.homeX === dst.road.x &&
                    u.homeY === dst.road.y &&
                    u.railDestX === src.road.x &&
                    u.railDestY === src.road.y))
            );
            if (dup) continue;
            const chain = dst.chain;
            ctx.spawnUnit({
              role: 'freight_truck',
              civId: civ.id,
              x: src.road.x + 0.5,
              y: src.road.y + 0.5,
              tx: dst.road.x + 0.5,
              ty: dst.road.y + 0.5,
              state: 'move',
              homeX: src.road.x,
              homeY: src.road.y,
              railDestX: dst.road.x,
              railDestY: dst.road.y,
              cargoChain: chain,
              cargoValue: SUPPLY_CHAINS[chain].unitGoldValue,
              carryType: 'none',
              carryAmount: 0,
              hp: 120,
              maxHp: 120,
              attack: 0,
              cooldown: 0,
              era: civ.era,
              animPhase: (((src.road.x * 31 + src.road.y * 17) & 63) / 10),
              stateTimer: 0.2,
            });
            spawnedHere++;
          }
        }
      }
    }

    // Spawn Ocean Cruise Ships from active non-blockaded Coastal Cruise Terminals & Modular Cruise Piers
    if (stat.cruiseTerminals > 0 && countNonWildlifeUnits(ctx) < 260) {
      const cruiseCap = Math.min(4, stat.cruiseTerminals * 2);
      const existingCruiseShips = ctx.units.filter(
        (u) => u.civId === civ.id && u.role === 'cruise_ship'
      ).length;
      if (existingCruiseShips < cruiseCap) {
        const activeTerminals: Tile[] = [];
        for (let si = 0; si < civStructTiles.length; si++) {
          const pt = civStructTiles[si];
          if (
            pt.ownerCivId === civ.id &&
            (pt.structure === 'cruise_terminal' || pt.structure === 'cruise_pier') &&
            pt.buildProgress >= 100 &&
            isMultiTilePrimary(pt) &&
            !pt.blockaded
          ) {
            activeTerminals.push(pt);
          }
        }
        if (activeTerminals.length > 0) {
          const startIdx = existingCruiseShips % activeTerminals.length;
          for (let ai = 0; ai < activeTerminals.length; ai++) {
            const port = activeTerminals[(startIdx + ai) % activeTerminals.length];
            const { w: mw, h: mh } = getMultiTileSize(port);
            let waterSpot: Tile | null = null;
            for (let dy = -1; dy <= mh && !waterSpot; dy++) {
              for (let dx = -1; dx <= mw && !waterSpot; dx++) {
                if (dx >= 0 && dx < mw && dy >= 0 && dy < mh) continue;
                const nx = port.x + dx;
                const ny = port.y + dy;
                if (
                  inBounds(nx, ny) &&
                  isNavigableWater(ctx.tiles[ny][nx]) &&
                  hasOpenHarborWater(ctx, civ.id, port, nx, ny, 8)
                ) {
                  waterSpot = ctx.tiles[ny][nx];
                }
              }
            }
            if (waterSpot) {
              ctx.spawnUnit({
                role: 'cruise_ship',
                civId: civ.id,
                x: waterSpot.x + 0.5,
                y: waterSpot.y + 0.5,
                tx: waterSpot.x + 0.5,
                ty: waterSpot.y + 0.5,
                state: 'idle',
                homeX: port.x,
                homeY: port.y,
                carryType: 'none',
                carryAmount: 0,
                hp: 180,
                maxHp: 180,
                attack: 0,
                cooldown: 0,
                era: civ.era,
                animPhase: ctx.rng() * 6,
                stateTimer: 0.1,
              });
              break;
            }
          }
        }
      }
    }

    // R5: Spawn Street Festival Parade Floats when festival is active
    if (festivalActive && festBonuses) {
      spawnFleetVehicle(
        'parade_float',
        (t) =>
          isRoadPassable(t) ||
          t.structure === 'pedestrian_street' ||
          t.structure === 'town_hall',
        festBonuses.paradeFloatCount
      );
    }

    // [feat-resource-deposits-fish-game] Every living civ's finished lodges keep a small herd of deer alive around them.
    if (stat.huntingLodgeTiles.length > 0) stepHerds(ctx, civ, stat.huntingLodgeTiles);

    // Spawn citizens / boats / specialists when food & housing allow
    const maxAgentsPerCiv = aiMaxAgentsPerCiv(civ.era, civ.population, stat.barracks, civ.id !== ctx.chosenCivId);
    let civUnits = ctx.units.filter(
      (u) => u.civId === civ.id && u.role !== 'avatar' && !isVehicleUnitRole(u.role)
    );
    // Civ-owned people/army units across all civs (wildlife and traffic vehicles are not part of the roster cap)
    let civOwnedUnitCount = 0;
    for (let ui = 0; ui < ctx.units.length; ui++) {
      const u = ctx.units[ui];
      if (u.civId !== null && u.role !== 'avatar' && !isVehicleUnitRole(u.role)) civOwnedUnitCount++;
    }
    // [feat-resource-deposits-fish-game] A full roster (usually all villagers) still gets the boat a dock in reach of a
    // shoal needs: when the player's roster is exactly at its cap and this pass could spawn, one idle villager is
    // retired and the boat spawns in its place right now, so the civ never goes over its cap. Rivals never get here.
    let makeRoomFor: UnitRole | null = null;
    const totalFishingHubs = stat.docks + stat.fishingWharves;
    if (
      civFishesShoals(ctx, civ) &&
      totalFishingHubs > 0 &&
      civ.capital &&
      civ.food >= 22 &&
      civOwnedUnitCount <= AI_GROWTH_CFG.civUnitCap &&
      civUnits.length === Math.min(maxAgentsPerCiv, civ.housingCap)
    ) {
      let boats = 0;
      for (const u of civUnits) if (u.role === 'boat') boats++;
      if (boats < fishingHubBoatCapacity(ctx, civ) && makeRoomForSpecialist(ctx, civ)) {
        civUnits = ctx.units.filter((u) => u.civId === civ.id && u.role !== 'avatar' && !isVehicleUnitRole(u.role));
        civOwnedUnitCount--;
        makeRoomFor = 'boat';
      }
    }
    // [feat-resource-deposits-fish-game] The same for the Hunting Lodge's hunter: a finished lodge with no hunter at its
    // door gets one even when the roster is full of villagers (one idle villager is retired in its place, as for the
    // boat above). Only the player's lodges count; a rival never gets here.
    if (
      makeRoomFor === null &&
      civ.isAlive &&
      stat.huntingLodges > 0 &&
      civ.capital &&
      civ.food >= 22 &&
      civOwnedUnitCount <= AI_GROWTH_CFG.civUnitCap &&
      civUnits.length === Math.min(maxAgentsPerCiv, civ.housingCap) &&
      lodgeNeedingHunter(stat.huntingLodgeTiles, civUnits) !== null &&
      makeRoomForSpecialist(ctx, civ)
    ) {
      civUnits = ctx.units.filter((u) => u.civId === civ.id && u.role !== 'avatar' && !isVehicleUnitRole(u.role));
      civOwnedUnitCount--;
      makeRoomFor = 'hunter';
    }
    let huntersAdded = 0; // hunters spawned in this pass (the role counts below are taken before the spawns)
    const spawnBudget =
      civ.residents - civUnits.length >= 6 && civ.food >= 42 && civUnits.length + 1 < maxAgentsPerCiv ? 2 : 1;
    let spawned = 0;
    for (let spawnIdx = 0; spawnIdx < spawnBudget; spawnIdx++) {
      if (
        civOwnedUnitCount >= AI_GROWTH_CFG.civUnitCap ||
        civUnits.length + spawnIdx >= maxAgentsPerCiv ||
        civUnits.length + spawnIdx >= civ.housingCap ||
        civ.food < 22 ||
        !civ.capital
      ) {
        break;
      }
      civ.food -= 14;
      const roleCounts: Record<string, number> = {};
      for (const u of civUnits) {
        roleCounts[u.role] = (roleCounts[u.role] ?? 0) + 1;
      }
      const rc = (r: UnitRole): number => roleCounts[r] ?? 0;

      let role: UnitRole = 'villager';
      if (makeRoomFor && spawnIdx === 0) {
        role = makeRoomFor; // the place a villager was just retired for
      } else if (rc('builder') < 2 + Math.min(civ.id === ctx.chosenCivId ? 2 : 4, stat.municipalBlueprints)) {
        role = 'builder';
      } else if (rc('priest') < Math.max(1, stat.shrines)) {
        role = 'priest';
      } else if (rc('scholar') < stat.academies) {
        role = 'scholar';
      } else if (stat.airports > 0 && rc('airship') < stat.airports) {
        role = 'airship';
      } else if (rc('boat') < stat.docks + stat.fishingWharves * FISHING_WHARF_BOAT_CAP && ctx.rng() < 0.7) {
        role = 'boat';
      } else if (rc('hunter') + huntersAdded < stat.huntingLodges) {
        role = 'hunter';
      } else if (rc('warship') < stat.docks + stat.seaForts) {
        role = 'warship';
      } else if (rc('trader') < stat.markets + stat.banks + stat.emporiums + stat.taverns + Math.max(0, stat.halls - 1)) {
        role = 'trader';
      } else if ((stat.citadels > 0 || (stat.shrines > 0 && civ.era >= 2)) && rc('paladin') < Math.max(1, stat.citadels)) {
        role = 'paladin';
      } else if (rc('mage') < stat.sanctums) {
        role = 'mage';
      } else if (stat.forges > 0 && rc('sapper') < 1) {
        role = 'sapper';
      } else if (rc('siege') < Math.min(2, stat.forges + stat.citadels)) {
        role = 'siege';
      } else if ((stat.barracks > 0 || stat.towers > 0) && civ.era >= 2 && rc('ranger') < 1 + Math.min(1, stat.citadels) + (civ.id === ctx.chosenCivId ? 0 : Math.floor(stat.barracks / 2))) {
        role = 'ranger';
      } else if (rc('archer') < 1 + stat.towers + stat.citadels + (civ.doctrine === 'conquest' ? 1 : 0) + (civ.id === ctx.chosenCivId ? 0 : stat.barracks)) {
        role = 'archer';
      } else if ((stat.barracks > 0 || stat.citadels > 0) && stat.farms > 0 && rc('cavalry') < 1 + stat.barracks + stat.citadels) {
        role = 'cavalry';
      } else if (
        rc('soldier') < 2 + stat.barracks * 2 + stat.citadels * 2 + (civ.doctrine === 'conquest' ? 3 : 0) &&
        civ.food >= 24
      ) {
        role = 'soldier';
      }

      let spawnX = civ.capital.x + 0.5;
      let spawnY = civ.capital.y + 0.5;
      let homeX = civ.capital.x;
      let homeY = civ.capital.y;
      if (role === 'hunter') {
        // [feat-resource-deposits-fish-game] The hunter starts at, and calls home, a lodge that has none yet.
        const lodge = lodgeNeedingHunter(stat.huntingLodgeTiles, civUnits, huntersAdded);
        if (lodge) {
          spawnX = lodge.x + 0.5;
          spawnY = lodge.y + 0.5;
          homeX = lodge.x;
          homeY = lodge.y;
        } else {
          role = 'villager';
        }
      } else if (role === 'boat' || role === 'warship') {
        const dock = findBuildSiteNearDockWater(ctx, civ, role === 'boat');
        if (dock) {
          spawnX = dock.x + 0.5;
          spawnY = dock.y + 0.5;
        } else {
          role = 'villager';
        }
      } else if (role === 'airship') {
        let port: Tile | undefined;
        for (let si = 0; si < civStructTiles.length; si++) {
          const t = civStructTiles[si];
          if (t.ownerCivId === civ.id && t.structure === 'airdock' && t.buildProgress >= 100) {
            port = t;
            break;
          }
        }
        if (port) {
          spawnX = port.x + 0.5;
          spawnY = port.y + 0.5;
        } else {
          role = 'villager';
        }
      }

      const baseStat = aiUnitBaseStats(role, civ.era);
      const muster = defenderMusterPoint(ctx, civ, role);

      ctx.spawnUnit({
        role,
        civId: civ.id,
        x: spawnX,
        y: spawnY,
        tx: muster?.x ?? spawnX,
        ty: muster?.y ?? spawnY,
        state: 'idle',
        homeX,
        homeY,
        carryType: 'none',
        carryAmount: 0,
        hp: baseStat.hp,
        maxHp: baseStat.hp,
        attack: baseStat.atk,
        cooldown: 0,
        era: civ.era,
        animPhase: ctx.rng() * 6,
        stateTimer: 0.2,
      });
      roleCounts[role] = (roleCounts[role] ?? 0) + 1;
      if (role === 'hunter') huntersAdded++;
      civOwnedUnitCount++;
      spawned++;
    }
    // Mercenaries (computer civs at war; Gold, no food)
    civOwnedUnitCount += hireAiMercenaries(
      ctx,
      civ,
      civUnits.length + spawned,
      maxAgentsPerCiv,
      civOwnedUnitCount
    );
    // Peacetime Gold sinks (computer civs: department budgets over 100%, Gold-paid festivals)
    const leisureSavingFor = aiTownSavingGoal(ctx, civ, stat.halls);
    stepAiPeacetimeSpending(ctx, civ, leisureSavingFor);
    buyAiGrain(ctx, civ, sys.foodConsumedPerTick ?? 0);

    // Autonomous Road & Utility Repair + Blueprint Planning (skipped for Chosen Civ only when Auto-Build is turned off)
    if (civ.id !== ctx.chosenCivId || civ.autoBuild) {
      if (sys.connectedRoadPct < 100) {
        linkDisconnectedRoadIslands(ctx, civ.id, 2);
      }
      if (sys.unroadedBuildings > 0 && ctx.totalTicks % 2 === 1) {
        let repaired = 0;
        for (let si = 0; si < civStructTiles.length && repaired < 2; si++) {
          const bt = civStructTiles[si];
          if (bt.ownerCivId === civ.id && bt.missingUtility === 'road') {
            connectSiteToRoadNetwork(ctx, civ, bt);
            repaired++;
          }
        }
      }
    }

    const isComputer = civ.id !== ctx.chosenCivId;
    if (isComputer) {
      stepAiFreightRoads(ctx, civ, civStructTiles);
      stepAiClimateWorks(ctx, civ, civStructTiles);
    }
    const planEvery = isComputer ? AI_GROWTH_CFG.planEveryTicks : AI_GROWTH_CFG.playerPlanEveryTicks;
    // Gradual multi-stage construction keeps each building active for ~4-14 ticks (vs 1-2 previously),
    // so scale the municipal pipeline allowance proportionally while keeping `aiMaxBlueprints(...)` as the base.
    const blueprintCap = isComputer
      ? aiMaxBlueprints(civ.population, true) * 3
      : aiMaxBlueprints(civ.population, false) + 4;
    const shouldPlan =
      (civ.id !== ctx.chosenCivId || civ.autoBuild) &&
      stat.municipalBlueprints < blueprintCap &&
      ctx.totalTicks % planEvery === 0;

    if (shouldPlan) {
      // A rich computer civ may start a second (or third) build in the same tick
      let maxBuilds = !isComputer // [review-fix] E3: let (the low-tax extra build below raises it)
        ? 1
        : civ.gold >= AI_GROWTH_CFG.tripleBuildGold
          ? 3
          : civ.gold >= AI_GROWTH_CFG.doubleBuildGold
            ? 2
            : 1;
      const pending: Partial<Record<StructureType, number>> = {};
      const skip = new Set<StructureType>();
      // Site searches are whole-territory scans: remember each result until something is placed, and a miss
      // for a few ticks (a full town or a landlocked civ would otherwise rescan for nothing every tick)
      const siteCache = new Map<StructureType, Tile | null>();
      const misses = aiSiteMisses(civ);
      const siteFor = (k: StructureType): Tile | null => {
        if (!siteCache.has(k)) {
          const retryAt = misses.get(k);
          let site: Tile | null = null;
          if (retryAt === undefined || ctx.totalTicks >= retryAt) {
            site = findBuildSiteForCiv(ctx, civ, k);
            if (site) misses.delete(k);
            else misses.set(k, ctx.totalTicks + AI_GROWTH_CFG.noSiteRetryTicks);
          }
          siteCache.set(k, site);
        }
        return siteCache.get(k) ?? null;
      };
      aiUpgradeOverloadedService(ctx, civ, AI_GROWTH_CFG.doubleBuildGold);
      // [review-fix] E3: below 9 % a home placed by the player's plan leaves room for one non-housing build (budget.ts
      // taxExtraBuildTurn), so a low-tax city that sits at its housing cap still builds the mines, factories and
      // services further down the wishlist. Never at or above 9 % (the default plan is unchanged).
      const lowTaxSched = !isComputer ? effectiveTaxSchedule(civ) : undefined;
      let extraBuild = !!lowTaxSched && taxExtraBuildTurn(lowTaxSched, Math.floor(ctx.totalTicks / planEvery) + civ.id);
      // [/review-fix]
      let built = 0;
      let crowded = false;
      // A pick that cannot be afforded or sited is skipped so the next wish still gets its chance this tick.
      // Computer civs get a couple of spare tries; the player's one build per plan walks the whole wishlist, or a
      // full town's site-less wishes would use up its tries every plan and it never reached a second town hall.
      // (Every skipped pick joins `skip`, so the walk ends; site misses are memoised, so it stays cheap.)
      const maxAttempts = isComputer ? maxBuilds + 2 : 64;
      for (let attempt = 0; attempt < maxAttempts && built < maxBuilds; attempt++) {
        if (stat.municipalBlueprints + built >= blueprintCap) break;
        const desired = chooseAiBuild(ctx, civ, stat, sys, totalHousing, {
          computer: isComputer,
          pending,
          skip,
          tick: ctx.totalTicks,
          siteFor,
          crowded,
        });
        if (!desired) break;
        // Skip structures not yet registered in STRUCTURE_DEFS (e.g. parallel B4 worktree before merge) so
        // downstream passes like serviceCapacity.ts never dereference an undefined StructureDef.
        const def = STRUCTURE_DEFS[desired];
        if (!def) {
          skip.add(desired);
          continue;
        }
        // A town past the free cap also costs a charter (computer civs only; see aiTownCharterFee)
        const charter =
          isComputer && desired === 'town_hall' ? aiTownCharterFee(stat.halls + (pending.town_hall ?? 0), civ.population) : 0;
        if (!Number.isFinite(charter)) {
          skip.add(desired);
          continue;
        }
        const cost = { wood: def.woodCost, stone: def.stoneCost, gold: def.goldCost + charter };
        const inKind = civ.wood >= cost.wood && civ.stone >= cost.stone && civ.gold >= cost.gold;
        // Computer civs pay a wood/stone shortfall with Gold (5 per unit, 200 kept in reserve); the player never does
        if (!inKind && !(isComputer && Number.isFinite(importGoldNeeded(civ, cost)))) {
          skip.add(desired);
          continue;
        }
        const site = siteFor(desired);
        if (!site) {
          skip.add(desired);
          // Only a missing 1x1 lot means the town is full; a 2x2 landmark can lack a footprint in a roomy town
          if (desired !== 'town_hall' && !getAiDefaultMultiTileDims(desired)) crowded = true;
          continue;
        }
        if (inKind) {
          civ.wood -= cost.wood;
          civ.stone -= cost.stone;
          civ.gold -= cost.gold;
        } else if (!payWithImports(civ, cost)) {
          skip.add(desired);
          continue;
        }
        placeAiStructure(ctx, civ, site, desired);
        if (charter > 0) {
          ctx.addChronicle(
            `${civ.name} bought a royal charter for a new town (${charter.toLocaleString('en-US')} Gold).`,
            'info',
            site
          );
        }
        siteCache.clear(); // the map just changed
        if (desired === 'town_hall') misses.clear(); // a new town opens new land
        pending[desired] = (pending[desired] ?? 0) + 1;
        built++;
        // [review-fix] E3: the low-tax extra build: a home does not end the plan; the next pick may not be a home
        if (extraBuild && AI_HOME_KINDS.includes(desired)) {
          extraBuild = false;
          maxBuilds++;
          for (const k of AI_HOME_KINDS) skip.add(k);
        }
        // [/review-fix]
      }
      if (crowded && isComputer) markAiTownsCrowded(ctx, civ);
    }

    // [feat-living-waterfronts] A computer civ slowly adds a nature reserve beside a natural wonder and a seaside front
    // along its shore (one piece per AI leisure turn at most; see stepAiLeisureBuild)
    if (isComputer) {
      stepAiLeisureBuild(ctx, civ, civStructTiles, {
        powerReady: !sys.powerStageActive || (stat.powerPlants >= 1 && sys.poweredPct >= 60),
        savingFor: leisureSavingFor,
      });
      // [feat-endgame-and-building-packs] Computer rivals autonomously adopt the 22 pack buildings (aiPackBuilds.ts)
      const eating = sys.foodConsumedPerTick ?? 0;
      stepAiPackBuild(ctx, civ, civStructTiles, {
        powerReady: !sys.powerStageActive || (stat.powerPlants >= 1 && sys.poweredPct >= 60),
        savingFor: leisureSavingFor,
        powerTight:
          Boolean(sys.powerStageActive) &&
          (sys.poweredPct < 88 || (civ.utilityPeakReport?.powerLoadPct ?? 0) >= 82),
        waterShort: Boolean(sys.waterStageActive) && sys.wateredPct < 88,
        foodTight: eating > 0 && civ.food < eating * AI_GROWTH_CFG.foodRunwayTicks,
        placeStructure: placeAiStructure,
      });
    }
    // [/feat-living-waterfronts]

    // Elevated expressway bypass over congested streets (computer-run civs only; see highwayBuild.ts)
    if (civ.id !== ctx.chosenCivId && ctx.totalTicks % AI_HIGHWAY_CFG.everyTicks === 5) {
      if (!aiBuildElevatedHighway(ctx, civ)) aiBuildInterchange(ctx, civ);
    }

    // Diplomacy transitions based on doctrine. AI wars (tension, declarations, peace, field campaigns) are handled
    // by the rivalry module, which never acts for the player's civ.
    stepAiRivalryForCiv(ctx, civ);
    for (const other of ctx.civs) {
      if (other.id === civ.id || !other.isAlive) continue;
      if (civ.vassalOf === other.id || other.vassalOf === civ.id) {
        civ.relations[other.id] = 'alliance';
        other.relations[civ.id] = 'alliance';
        continue;
      }
      if (civ.vassalOf != null) continue;
      if (civ.doctrine === 'peaceful' && civ.relations[other.id] === 'neutral' && ctx.rng() < 0.08) {
        civ.relations[other.id] = 'trade';
        other.relations[civ.id] = 'trade';
      } else if (civ.doctrine === 'peaceful' && civ.relations[other.id] === 'trade' && civ.era >= 2 && ctx.rng() < 0.03) {
        civ.relations[other.id] = 'alliance';
        other.relations[civ.id] = 'alliance';
      }
    }

    if (checkAndAdvanceEra(ctx, civ)) {
      eraAdvanced = true;
    }
  }

  yield 'civs';
  const territoryOwnersChanged = recalculateTerritories(ctx);
  ctx.recalculatePopAndCap();
  let zonePioneersMovedIn = false;
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const prevCap = prevCapBeforeZones.get(civ.id) ?? civ.housingCap;
    const gainedCap = civ.housingCap - prevCap;
    if (gainedCap > 0 && civ.residents < civ.housingCap && civ.food >= 10) {
      const zoneMoveIn = Math.min(
        Math.max(0, civ.housingCap - civ.residents),
        Math.max(2, Math.round(gainedCap * 0.4))
      );
      if (zoneMoveIn > 0) {
        civ.residents += zoneMoveIn;
        zonePioneersMovedIn = true;
      }
    }
  }
  if (zonePioneersMovedIn) {
    // Only residents changed since the full pass above, so housing caps and wonders stand
    if (ctx.recalculatePopulation) ctx.recalculatePopulation();
    else ctx.recalculatePopAndCap();
  }
  // One whole-map pass finds every museum / cathedral for all computer civs; each used to rescan all 65k tiles on
  // every tick, even with nothing to curate. The per-civ owner / progress checks still run on this short list.
  let curatableLandmarks: Tile[] | null = null;
  for (const civ of ctx.civs) {
    if (civ.isAlive && civ.id !== ctx.chosenCivId) {
      curatableLandmarks ??= collectCuratableLandmarkTiles(ctx.tiles);
      autoCurateArtifactsInWorld(ctx, civ.id, curatableLandmarks);
    }
  }
  yield 'territory';
  const afterAiRoadWaterVer =
    (ctx as { roadOrWaterDirtyVersion?: number }).roadOrWaterDirtyVersion ??
    (ctx as { structureDirtyVersion?: number }).structureDirtyVersion ??
    -1;
  const roadWaterUnchanged =
    beforeAiRoadWaterVer >= 0 && afterAiRoadWaterVer === beforeAiRoadWaterVer;
  const postOwnedTiles: Tile[] = [];
  const postSystemsByCiv = yield* evaluateCitySystemsSteps(ctx, {
    reuseBorders: true,
    outOwnedTiles: postOwnedTiles,
    reuseOwnerAndLandBits: territoryOwnersChanged === 0 && !directOwnerChanged && roadWaterUnchanged,
    reuseRoadWithin4: roadWaterUnchanged,
  });
  yield 'cityAfter';

  const postStatsByCiv = new Map<
    number,
    { stat: CivStructureCounts; wonderPresent: boolean; plaguedTiles: number; potentialUtilityBeds: number }
  >();
  for (const civ of ctx.civs) {
    if (civ.isAlive) {
      postStatsByCiv.set(civ.id, {
        stat: createEmptyCounts(),
        wonderPresent: civ.wonderBuilt,
        plaguedTiles: 0,
        potentialUtilityBeds: 0,
      });
    }
  }
  for (let i = 0; i < postOwnedTiles.length; i++) {
    const t = postOwnedTiles[i];
    if (t.ownerCivId === null) continue;
    const entry = postStatsByCiv.get(t.ownerCivId);
    if (!entry) continue;
    if (t.plagueTimer > 0) entry.plaguedTiles++;
    if (t.structure !== 'none' && t.structure !== 'ruins') {
      if (t.buildProgress < 100) {
        if (isMultiTilePrimary(t)) entry.stat.blueprints++;
        if (getStructureZoneCategory(t.structure) !== 'none') {
          accumulateStructureCount(ctx, entry.stat, t);
        }
      } else {
        accumulateStructureCount(ctx, entry.stat, t);
        if (t.structure === 'wonder') entry.wonderPresent = true;
        if (
          isMultiTilePrimary(t) &&
          !isVacant(t) &&
          (t.missingUtility === 'road' ||
            t.missingUtility === 'water' ||
            t.missingUtility === 'power') &&
          (getStructureZoneCategory(t.structure) === 'residential' ||
            getStructureZoneCategory(t.structure) === 'mixed')
        ) {
          const def = STRUCTURE_DEFS[t.structure];
          const baseBeds = def.housing + (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 4;
          const multLost = t.missingUtility === 'road' ? 0.45 : t.missingUtility === 'water' ? 0.28 : 0.22;
          entry.potentialUtilityBeds += Math.max(1, Math.round(baseBeds * multLost));
        }
      }
    }
  }

  for (const civ of ctx.civs) {
    if (!civ.isAlive) {
      civ.lastPopGrowth = 0;
      continue;
    }
    const stat = counts.get(civ.id)!;
    const postSys = postSystemsByCiv.get(civ.id) ?? createEmptyReport(ctx, civ);
    const postBundle = postStatsByCiv.get(civ.id);
    const rciDetailed = computeDetailedRciDemand(ctx, civ, postSys);
    const econ = computeEconomyBreakdown(ctx, civ, postSys, postBundle);
    const attract = computeCityAttractiveness(ctx, civ, econ, rciDetailed, postBundle);
    const prevResidents = Number.isFinite(civ.residents) ? civ.residents : civ.population;
    const deityMods = getDeityModifiers(
      civ.deityAspect,
      civ.deityPerkTier ?? 1,
      (civ.festivalTimer ?? 0) > 0
    );
    const civBorderCount = (ctx.borderConnections ?? []).filter((c) => c.civId === civ.id).length;
    const borderGrowthMult = 1 + Math.min(0.18, civBorderCount * 0.06);
    // [review-fix] E2: taxes nudge the speed people move in at (budget.ts taxGrowthMult, exactly 1 at 9 %); the main
    // tax lever on growth is how fast homes get built (chooseAiBuild nearCap / housingTurn).
    const taxGrowth = taxGrowthMult(
      effectiveTaxSchedule(civ) ?? { residentialTaxPct: 9, commercialTaxPct: 9, industrialTaxPct: 9 }
    );
    const growthMult =
      seasonMods.growthMult *
      deityMods.popGrowthMult *
      borderGrowthMult *
      taxGrowth *
      getMayorMandateModifiers(civ).growthMult;
    const delta = computeProjectedPopDelta(
      civ,
      attract.score,
      attract.openJobs,
      stat.plaguedTiles,
      undefined,
      growthMult,
      homeScoreByCiv.get(civ.id)
    );
    civ.residents = Math.max(1, prevResidents + delta);
    civ.lastPopGrowth = Math.round((civ.residents - prevResidents) * 10) / 10;
  }

  stepWorkforceAndMigrationTick(ctx, postSystemsByCiv);
  if (ctx.recalculatePopulation) ctx.recalculatePopulation();
  else ctx.recalculatePopAndCap();
  return { eraAdvanced, systemsByCiv: postSystemsByCiv };
}

function hasOpenHarborWater(
  ctx: WorldContext,
  civId: number,
  port: Tile,
  sx: number,
  sy: number,
  minTiles = 8
): boolean {
  const start = inBounds(sx, sy) ? ctx.tiles[sy]?.[sx] : undefined;
  if (!isNavigableWater(start)) return false;

  const visited = new Set<number>();
  const queue: number[] = [];
  const startKey = sy * MAP_SIZE + sx;
  visited.add(startKey);
  queue.push(startKey);

  let head = 0;
  while (head < queue.length) {
    if (visited.size >= minTiles) return true;
    const key = queue[head++];
    const cx = key % MAP_SIZE;
    const cy = (key / MAP_SIZE) | 0;
    const neighbors = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];
    for (let i = 0; i < 4; i++) {
      const nx = neighbors[i][0];
      const ny = neighbors[i][1];
      if (!inBounds(nx, ny)) continue;
      const nKey = ny * MAP_SIZE + nx;
      if (visited.has(nKey)) continue;
      if (isNavigableWater(ctx.tiles[ny]?.[nx])) {
        visited.add(nKey);
        if (visited.size >= minTiles) return true;
        queue.push(nKey);
      }
    }
  }

  const targets =
    port.structure === 'cruise_terminal' || port.structure === 'cruise_pier'
      ? findCruiseShipTargets(ctx.tiles, port.x, port.y, civId, ctx.civs)
      : findCargoShipTargets(ctx, civId, { x: port.x, y: port.y });
  for (let i = 0; i < targets.length; i++) {
    const tgt = targets[i];
    if (visited.has(tgt.y * MAP_SIZE + tgt.x)) return true;
  }
  return false;
}

/**
 * The water a new boat or warship launches from: beside the first finished harbor building in map-scan order. For the
 * player's boats (`forBoat`) it is instead the finished Harbor Dock with a shoal in reach that has the fewest of their
 * boats within DOCK_SPREAD_RANGE ([feat-resource-deposits-fish-game]). When no dock has a shoal in reach (an old save, a
 * city whose docks have no shoal near them), and for rivals and warships, today's first-found choice stands, so those
 * launch exactly where they always did.
 */
export function findBuildSiteNearDockWater(ctx: WorldContext, civ: Civilization, forBoat = false): Tile | null {
  if (forBoat && civFishesShoals(ctx, civ)) {
    const spread = pickBoatDockWater(ctx, civ, true);
    if (spread) return spread;
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = ctx.tiles[y][x];
      if (
        t.ownerCivId === civ.id &&
        (isFishingHub(t.structure) ||
          t.structure === 'sea_fort' ||
          t.structure === 'ferry_terminal' ||
          t.structure === 'ferry_transit_hub' ||
          t.structure === 'cargo_seaport' ||
          t.structure === 'cargo_quay' ||
          t.structure === 'cruise_terminal' ||
          t.structure === 'cruise_pier') &&
        t.buildProgress >= 100
      ) {
        if (isNavigableWater(t)) return t;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = x + dx;
          const ny = y + dy;
          if (inBounds(nx, ny) && isNavigableWater(ctx.tiles[ny][nx])) {
            return ctx.tiles[ny][nx];
          }
        }
      }
    }
  }
  return null;
}
