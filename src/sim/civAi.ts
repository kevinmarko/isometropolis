// [feat-budget-emergency]
import {
  effectiveTaxSchedule,
  expressExtraVehicles,
  taxDemandPull,
  taxGrowthMult,
  taxExtraBuildTurn, // [review-fix] E3
  taxSectorExtraCopies, // [review-fix] E4
  TAX_HOUSING_CFG, // [review-fix] E4
  TAX_SECTOR_KINDS, // [review-fix] E4
  taxHousingLookahead,
  taxHousingTurn,
  taxWantsStoneMine, // [review-fix] E3
} from './budget.ts';
import { MUNICIPAL_UNIT_CAP, takeHealthDrain } from './emergencyResponse.ts'; // [review-fix]
import { findWaterTaxiNetwork } from './canalsAndFlood.ts';
import { SUPPLY_CHAINS } from './exportContracts.ts';
import { getActiveDisasterModifiers } from './telegraphedDisasters.ts';
import {
  cemeteryLotCapacity,
  clearCemeteryRecords,
  deathcareHealthPenalty,
  hasDeathcareRoadAccess,
  isHearseHome,
} from './deathcare.ts';
import { shelterMissingUtilities } from './homelessness.ts';
import { tradeRouteGoldFor } from './diplomacy.ts';
import { getMayorMandateModifiers } from './mayor.ts';
import { emergentTraitEffects } from './emergentTraits.ts';
import { hpVisualCrossed } from './war/damageBucket.ts';
// [/feat-budget-emergency]
import { COLLECTION_RATE, RECYCLING_GENERATION_CUT, aiWasteBuildWanted, heavyWasteSiteCount, retireFullLandfills, settleWaste, wasteGenerationOf, wasteSiteCount } from './utilities/waste.ts';
import {
  SERVICE_MAX_LEVEL,
  getAllStationLoads,
  getHealthCoverage,
  getServiceStrength,
  findServiceGap,
  isResidentialServiceTarget,
  serviceLevel,
  serviceUpgradeCost,
  type ServiceGap,
  type ServiceKind,
} from './serviceCapacity.ts';
import {
  COAL_MINE_DRAIN_PER_TICK,
  COAL_MINE_YIELD_PER_TICK,
  ERA_DEFS,
  OIL_DERRICK_DRAIN_PER_TICK,
  OIL_DERRICK_YIELD_PER_TICK,
  MAX_ERA,
  STRUCTURE_DEFS,
  canMergeMultiTileBuilding,
  coalSaleForPolicy,
  oilSaleForPolicy,
  createDefaultBudget,
  getDepartmentBudgetMult,
  getEffectiveRoadStyle,
  isViaductStation,
  getAiDefaultMultiTileDims,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureDensityTier,
  getStructureZoneCategory,
  hasSubwayStation,
  hasWaterConduit,
  isMegaWonder,
  isMultiTile,
  isMultiTilePrimary,
  isMunicipalVehicleRole,
  isHighwayTile,
  lotAreaRatio,
  lotCapacityMult,
  lotRadiusMult,
  eraWeight,
  THEME_PARK_STRUCTURES,
  ZONE_REDEVELOPABLE_STRUCTURES,
} from './constants.ts';
import { coalLeftForSale, oilLeftForSale } from './businessEcosystem.ts';
import {
  CitySystemsReport,
  cleanupRedundantRoadBlobs,
  ROAD_LINK_MAX_REACH,
  connectSiteToRoadNetwork,
  createDefaultOrdinances,
  evaluateCitySystems,
  evaluateCitySystemsSteps,
  getRushHourPhase,
  linkDisconnectedRoadIslands,
  requiresRoadConnection,
} from './citySystems.ts';
import { stepAiRivalryForCiv } from './aiRivalry.ts';
import { stepAiPackBuild } from './aiPackBuilds.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
// [feat-living-waterfronts] computer civs build small nature reserves and seaside leisure fronts (see stepAiLeisureBuild)
import {
  RESERVE_LINK_GAP,
  SETPIECE_LABELS,
  findNaturalSetpieces,
  findReserveComplexAt,
  reefClimateOf,
  reservePlacementVeto,
  type NaturalSetpiece,
} from './natureReserve.ts';
import { WATERFRONT_LINK_GAP, waterfrontPlacementVeto } from './waterfront.ts';
// [/feat-living-waterfronts]
import { isAltPowerPlant, pickAiPowerSource } from './utilities/power.ts';
import { computeActiveDealsEffects } from './deals.ts';
import { triggerCityCelebration } from './events.ts';
import { getCharterBuffModifiers, getFactionYieldModifiers } from './factions.ts';
import { noteSpectacleTourismGold } from './spectacles.ts';
import { getDistrictForTile } from './districts.ts';
// [feat-district-identity]
import { identityStructureGold, identityTierCap } from './districtIdentity.ts';
// [/feat-district-identity]
import { NIGHTLIFE_GROWTH_EVERY, planNightlifeQuarterGrowth } from './nightlifeGrowth.ts';
import {
  NIGHTLIFE_VENUES,
  isNightlifeVenue,
  NIGHTLIFE_VENUE_DEFS,
  isStructureNativeToZone,
  nightlifeZoneTiers,
  nightlifeZoneVenue,
  nightlifeZoneWeight,
} from './nightlife.ts';
import {
  computeSeaportExportReport,
  findCargoShipTargets,
  findCruiseShipTargets,
  isNavigableWater,
  isRoadPassable,
} from './maritime.ts';
import { resolveBuildingPlacementRot } from './stationAlignment.ts';
import { pickDefensivePosition } from './war/aiTerrainTactics.ts';
import {
  computeStreetFestivalBonuses,
  evaluateDeityPerkTier,
  getDeityModifiers,
  STREET_FESTIVAL_DURATION_TICKS,
} from './pantheon.ts';
import {
  evaluateNeighborContracts,
  scanBorderConnections,
} from './regional.ts';
import { getNightModifiers, getSeasonalModifiers } from './seasons.ts';
import {
  type RunningCostTally,
  addTileRunningCost,
  addTransitRunningCost,
  emptyRunningCostTally,
  ensureCityBills,
  paysRunningCosts,
  runningCostRamp,
  runningCostsNow,
  settleCityBills,
} from './runningCosts.ts';
import { isBuildingOnFire } from './incidents.ts';
import { HOME_RENT_SHARE,
  OFFICE_TRADE_PER_RESIDENT,
  employedShare, customerPull, ensureCityMarket,
  factorySalesMult,
  marketRamp,
  shopIncomeMult,
  shopSpending,
  staffedShare,
  stepCityMarket,
  wageFactor,
  usesCityMarket,
  wantedMarkets,
} from './cityMarket.ts';
import { MAX_TRANSIT_FLEET, getNightOwlCommercialMultiplier } from './transitEconomics.ts';
import { canRedevelopTile } from './neighborhoods.ts';
import { needsWaterIntake, touchesIntakeWater } from './utilities/common.ts';
import { WATER_CFG, sewageHealthPenalty, sewagePlagueMult } from './utilities/water.ts';
import { getActiveSanctionEffects, getIncomingLeveragedSanctionDrag } from './envoysAndCharters.ts';
import { AI_HIGHWAY_CFG, aiBuildElevatedHighway, aiBuildInterchange, importGoldNeeded, payWithImports } from './highwayBuild.ts';
import { isThroughRoad, isWideRoad, wideRoadRoom } from './roadWidening.ts';
import {
  computeTreasuryPensionDrag,
  getCivActiveWorkforce,
  stepWorkforceAndMigrationTick,
} from './workforce.ts';
import {
  autoCurateArtifactsInWorld,
  collectCuratableLandmarkTiles,
  excavateRuinsTile,
  isFerryLineOperational,
  isUnexploredRuin,
  maybeDiscoverTunnelArtifact,
} from './tourism.ts';
import {
  DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR,
  businessCloseScore,
  businessReopenScore,
  computeDesirability,
  declineScoreThreshold,
  getLastCivTone,
  isInDeclineGrace,
  isInUpgradeGrace,
  noteCivDemand,
  shouldCloseBusiness,
  shouldDecline,
  vacantLongEnough,
  type Desirability,
} from './desirability.ts';
import { MOOD_DEMAND_SWING } from './happiness.ts';
import {
  TIER_MIX_RADIUS,
  TIER_UPGRADE_MARGIN,
  chooseTierByDemand,
  lotTierDemand,
  noteCivTierMix,
  shouldDensityDecline,
  tallyTierMix,
  upgradeTarget,
  type CivTierMix,
  type LotTierDemand,
} from './densityDemand.ts';
import {
  CityDistrict,
  Civilization,
  EraId,
  IndustrialNeeds,
  MAP_SIZE,
  RciDemand,
  RoadStyle,
  StaffingBottleneckStructure,
  StructureType,
  Tile,
  ToolId,
  UnitRole,
  UtilityShortage,
  WorldClimate,
  WorldContext,
  ZoneCategory,
  ZoneDensity,
  type Coord,
  type TradeRoute,
} from '../types.ts';
import { isElevatedDeckOverhead } from './elRailPlacement.ts';
import { computeIndustrialNeeds, scanLocalIndustrySupport } from './industrialNeeds.ts';
import {
  CLOSURE_CHANCE,
  closureBudget,
  hashedRoll,
  isClosableBusiness,
  isVacant,
  renewalUpgradeBudget,
  setVacancy,
  vacantCap,
} from './vacancy.ts';
import { isProblemTile, worstProblemSpot, type ProblemKind } from './problemSpots.ts';
import { noteElementsTile } from './elements.ts';
import { computeConstructionRate, initialConstructionProgress } from './construction.ts';
import { stepAiClimateWorks, wantsCleanPower } from './aiClimateWorks.ts';
import { stepAiFreightRoads } from './aiFreightRoads.ts';
import { hasClimatePledge } from './climatePledge.ts';
import { hasStoneDeposit, isCoalSeam, isOilField, isReservedDeposit, isWorkingRefinery } from './mineSites.ts';
import {
  CANNERY_STRUCTURE,
  CANNERY_SUPPLY_RANGE,
  FISH_MIN_CATCH,
  FISHING_WHARF_BOAT_CAP,
  FISHING_WHARF_REACH,
  FISHING_WHARF_STRUCTURE,
  FISH_MIGRATION_INTERVAL_TICKS,
  civFishesShoals,
  evaluateFishingChain,
  fishStock,
  fishingHubBoatCapacity,
  isCannery,
  isFishShoal,
  isFishingHub,
  isFishingWharf,
  pickBoatDockWater,
  shoalsInReach,
  stepFishingWharfAndCanneryTick,
  stepSeasonalFishMigration,
} from './fishing.ts';
import { countNonWildlifeUnits, HABITAT_PER_DEER, habitatCount, lodgeNeedingHunter, stepHerds } from './hunting.ts';
import { makeRoomForSpecialist } from './foodSources.ts';
import { isNoFossilAutoBuildActive } from './scenarios.ts';
// [feat-aviation]
import { airportTechDemandMult, airportTier } from './aviation.ts';
// [/feat-aviation]

/**
 * Fallback structure stats for Phase 4 buildings (`fishing_wharf`, `cannery`) while B4 registers them in
 * `STRUCTURE_DEFS` in `src/sim/constants.ts`. Automatically yields to `STRUCTURE_DEFS[kind]` once present.
 */
const PHASE4_STRUCTURE_FALLBACKS: Record<
  string,
  { woodCost: number; stoneCost: number; goldCost: number; maxHp: number; minEra: number; territoryRadius: number }
> = {
  fishing_wharf: { woodCost: 18, stoneCost: 8, goldCost: 12, maxHp: 160, minEra: 1, territoryRadius: 3 },
  cannery: { woodCost: 22, stoneCost: 16, goldCost: 30, maxHp: 180, minEra: 2, territoryRadius: 3 },
};

function getStructureDefSafe(kind: StructureType): {
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  maxHp: number;
  minEra: number;
  territoryRadius: number;
} {
  return STRUCTURE_DEFS[kind] ?? PHASE4_STRUCTURE_FALLBACKS[kind] ?? {
    woodCost: 16,
    stoneCost: 8,
    goldCost: 10,
    maxHp: 140,
    minEra: 1,
    territoryRadius: 3,
  };
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Shared with the zone tool's gate (engine canZoneTile) so the two lists cannot drift apart. */
const REDEVELOPABLE_RCI = ZONE_REDEVELOPABLE_STRUCTURES;
/** Most livability points coastal Beach Boardwalks can add (citizen well-being, see citySystems.ts). */
const BEACH_WELLBEING_CAP = 6;

/** True when every member of `origin`'s merged parcel still shares its zone, zone density and elevation. */
function isParcelUniform(tiles: Tile[][], origin: Tile): boolean {
  const { w, h } = getMultiTileSize(origin);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cell = tiles[origin.y + dy]?.[origin.x + dx];
      if (!cell) continue;
      if (
        cell.zone !== origin.zone ||
        cell.zoneDensity !== origin.zoneDensity ||
        cell.elevation !== origin.elevation
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * True for a non-primary multi-tile member whose zone/density/elevation differs from its parcel origin.
 * Such members are fed to processZonesForCiv so a partial rezone (even one that dezoned the origin)
 * still triggers a parcel split; uniform members stay out of the per-tick candidate scan.
 */
function parcelMemberMismatchesOrigin(tiles: Tile[][], t: Tile): boolean {
  const o = t.multiTileOrigin;
  if (!o) return false;
  const origin = tiles[o.y]?.[o.x];
  if (!origin) return false;
  return t.zone !== origin.zone || t.zoneDensity !== origin.zoneDensity || t.elevation !== origin.elevation;
}

function isVehicleUnitRole(role: UnitRole): boolean {
  return (
    isMunicipalVehicleRole(role) ||
    role === 'train' ||
    role === 'ferry' ||
    role === 'cargo_ship' ||
    role === 'cruise_ship' ||
    role === 'water_taxi' ||
    role === 'freight_truck' ||
    role === 'tour_bus' ||
    role === 'parade_float'
  );
}

function hasRoadNearby(ctx: WorldContext, x: number, y: number, radius = 2): boolean {
  const yLo = y >= radius ? y - radius : 0;
  const yHi = y + radius < MAP_SIZE ? y + radius : MAP_SIZE - 1;
  const xLo = x >= radius ? x - radius : 0;
  const xHi = x + radius < MAP_SIZE ? x + radius : MAP_SIZE - 1;
  const tiles = ctx.tiles;
  for (let ny = yLo; ny <= yHi; ny++) {
    const row = tiles[ny];
    for (let nx = xLo; nx <= xHi; nx++) {
      const t = row[nx];
      if (
        isRoadPassable(t) ||
        t.structure === 'town_hall' ||
        t.structure === 'pedestrian_street' ||
        t.structure === 'transit_depot' ||
        t.structure === 'metro_station'
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasWaterNearby(ctx: WorldContext, x: number, y: number, radius = 4): boolean {
  const yLo = y >= radius ? y - radius : 0;
  const yHi = y + radius < MAP_SIZE ? y + radius : MAP_SIZE - 1;
  const xLo = x >= radius ? x - radius : 0;
  const xHi = x + radius < MAP_SIZE ? x + radius : MAP_SIZE - 1;
  const tiles = ctx.tiles;
  for (let ny = yLo; ny <= yHi; ny++) {
    const row = tiles[ny];
    for (let nx = xLo; nx <= xHi; nx++) {
      const t = row[nx];
      if (
        t.elevation === 0 ||
        t.moisture >= 45 ||
        Boolean(t.waterPipe) ||
        t.structure === 'aqueduct' ||
        t.structure === 'granary'
      ) {
        return true;
      }
    }
  }
  return false;
}

const HEAVY_TIER3_STRUCTS: ReadonlySet<StructureType> = new Set([
  'apartment',
  'emporium',
  'office_tower',
  'factory',
]);

function countOrthogonalBuildings(ctx: WorldContext, x: number, y: number): number {
  let count = 0;
  const tiles = ctx.tiles;
  if (x + 1 < MAP_SIZE) {
    const st = tiles[y][x + 1].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  if (x > 0) {
    const st = tiles[y][x - 1].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  if (y + 1 < MAP_SIZE) {
    const st = tiles[y + 1][x].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  if (y > 0) {
    const st = tiles[y - 1][x].structure;
    if (st !== 'none' && st !== 'road' && st !== 'bridge' && st !== 'ruins') count++;
  }
  return count;
}

function hasAdjacentMegaComplex(ctx: WorldContext, ox: number, oy: number, mw = 1, mh = 1): boolean {
  for (let dy = -1; dy <= mh; dy++) {
    for (let dx = -1; dx <= mw; dx++) {
      if (dx >= 0 && dx < mw && dy >= 0 && dy < mh) continue;
      const nx = ox + dx;
      const ny = oy + dy;
      if (!inBounds(nx, ny)) continue;
      const nt = ctx.tiles[ny][nx];
      if (!HEAVY_TIER3_STRUCTS.has(nt.structure)) continue;
      const nsz = getMultiTileSize(nt);
      if (nsz.w * nsz.h >= 9) {
        return true;
      }
    }
  }
  return false;
}

/**
 * SimCity 3000 parcel sizing: instead of greedily swallowing the largest 4x4/3x3 block that fits,
 * each zoned build rolls a target collectable lot size appropriate for its density tier and falls
 * back to smaller footprints if the rolled size does not fit cleanly inside the same zone & tier.
 *  - Tier 1 (Low):    1x1 individual lots (with rare 2x1 / 1x2 rural/market side-yards; never 2x2+)
 *  - Tier 2 (Medium): ~52% 1x1, ~30% 2x1 / 1x2, ~18% 2x2 (max 2x2; never 3x3+)
 *  - Tier 3 (High):   ~38% 1x1, ~26% 2x1 / 1x2, ~28% 2x2, ~8% 3x3 landmark (max 3x3; never 4x4)
 */
function isRoadFrontageStructure(t: Tile): boolean {
  return (
    isRoadPassable(t) ||
    t.structure === 'pedestrian_street' ||
    t.structure === 'town_hall' ||
    t.structure === 'transit_depot' ||
    t.structure === 'metro_station' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central'
  );
}

/** True when tile (x,y) has direct orthogonal frontage on a passable street, pedestrian street, hall, or transit hub. */
export function hasDirectRoadFrontage(ctx: WorldContext, x: number, y: number): boolean {
  const tiles = ctx.tiles;
  if (x + 1 < MAP_SIZE && isRoadFrontageStructure(tiles[y][x + 1])) return true;
  if (x > 0 && isRoadFrontageStructure(tiles[y][x - 1])) return true;
  if (y + 1 < MAP_SIZE && isRoadFrontageStructure(tiles[y + 1][x])) return true;
  if (y > 0 && isRoadFrontageStructure(tiles[y - 1][x])) return true;
  return false;
}

/** True when any cell of the [ox..ox+w-1] x [oy..oy+h-1] footprint directly fronts a street orthogonally. */
function footprintTouchesRoad(ctx: WorldContext, ox: number, oy: number, w: number, h: number): boolean {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (dx !== 0 && dx !== w - 1 && dy !== 0 && dy !== h - 1) continue;
      if (hasDirectRoadFrontage(ctx, ox + dx, oy + dy)) return true;
    }
  }
  return false;
}

/** True when an elongated footprint (e.g. 1x3 or 3x1) touches roads on BOTH opposite short ends (through-block). */
function footprintBridgesOppositeRoads(ctx: WorldContext, ox: number, oy: number, w: number, h: number): boolean {
  const tiles = ctx.tiles;
  if (h >= 3 && h > w) {
    let northRoad = false;
    let southRoad = false;
    for (let dx = 0; dx < w; dx++) {
      const cx = ox + dx;
      if (oy > 0 && isRoadFrontageStructure(tiles[oy - 1][cx])) northRoad = true;
      if (oy + h < MAP_SIZE && isRoadFrontageStructure(tiles[oy + h][cx])) southRoad = true;
    }
    return northRoad && southRoad;
  }
  if (w >= 3 && w > h) {
    let westRoad = false;
    let eastRoad = false;
    for (let dy = 0; dy < h; dy++) {
      const cy = oy + dy;
      if (ox > 0 && isRoadFrontageStructure(tiles[cy][ox - 1])) westRoad = true;
      if (ox + w < MAP_SIZE && isRoadFrontageStructure(tiles[cy][ox + w])) eastRoad = true;
    }
    return westRoad && eastRoad;
  }
  return false;
}

/** Candidate top-left anchors for a (cw x ch) footprint that includes tile (tx, ty), ordered to favor expanding inward. */
function parcelAnchorsContaining(
  ctx: WorldContext,
  tx: number,
  ty: number,
  cw: number,
  ch: number
): Array<[number, number]> {
  const raw: Array<[number, number]> = [[tx, ty]];
  if (cw > 1) raw.push([tx - (cw - 1), ty]);
  if (ch > 1) raw.push([tx, ty - (ch - 1)]);
  if (cw > 1 && ch > 1) raw.push([tx - (cw - 1), ty - (ch - 1)]);
  // Score anchors that absorb non-road-facing interior cells ahead of anchors that consume extra street frontage
  return raw.sort((a, b) => {
    const score = (ox: number, oy: number): number => {
      let interior = 0;
      for (let dy = 0; dy < ch; dy++) {
        for (let dx = 0; dx < cw; dx++) {
          const cx = ox + dx;
          const cy = oy + dy;
          if (!inBounds(cx, cy)) return -100;
          if (!hasDirectRoadFrontage(ctx, cx, cy)) interior++;
        }
      }
      return interior;
    };
    return score(b[0], b[1]) - score(a[0], a[1]);
  });
}

function rollParcelCandidatesForTier(
  ctx: WorldContext,
  st: StructureType,
  tier: ZoneDensity,
  rot: number,
  allowRare3x3: boolean
): Array<[number, number]> {
  if (!canMergeMultiTileBuilding(st)) return [];
  const rectPairs: Array<[number, number]> = rot % 2 === 0 ? [[2, 1], [1, 2]] : [[1, 2], [2, 1]];
  const throughPairs: Array<[number, number]> = rot % 2 === 0 ? [[3, 1], [1, 3]] : [[1, 3], [3, 1]];
  const slabPairs: Array<[number, number]> = rot % 2 === 0 ? [[3, 2], [2, 3]] : [[2, 3], [3, 2]];
  const roll = ctx.rng();

  if (tier === 1) {
    const canRuralPair = st === 'farm' || st === 'lumber_camp' || st === 'market' || st === 'villa';
    if (canRuralPair && roll >= 0.82) {
      return rectPairs;
    }
    return [];
  }

  if (tier === 2) {
    // Medium density: 1x1, 2x1/1x2, 2x2 — plus through-block 1x3/3x1 ONLY when spanning between two opposite streets!
    if (roll < 0.44) return [];
    if (roll < 0.62) return [...throughPairs, ...rectPairs];
    if (roll < 0.84) return rectPairs;
    return [[2, 2], ...throughPairs, ...rectPairs];
  }

  // Tier 3 (High Density): towers, through-block slabs (1x3/3x1, 2x3/3x2) & rare 3x3 complexes attached to streets
  if (roll < 0.38) return [];
  if (roll < 0.60) return [...throughPairs, ...rectPairs];
  if (roll < 0.78) return [...slabPairs, [2, 2], ...rectPairs];
  if (roll < 0.92 || !allowRare3x3) return [[2, 2], ...slabPairs, ...throughPairs, ...rectPairs];
  return [[3, 3], ...slabPairs, [2, 2], ...throughPairs, ...rectPairs];
}

/**
 * True when a `w`x`h` parcel of `st` respects the `rollParcelCandidatesForTier` caps for `tier`:
 * Tier 1 → 1x1, or a 2x1/1x2 pair only for farm/lumber_camp/market/villa;
 * Tier 2 → at most 2x2 (or a 1x3/3x1 through-block building bridging opposite streets);
 * Tier 3 → at most 3x3.
 */
function parcelFootprintFitsTier(
  st: StructureType,
  tier: ZoneDensity,
  w: number,
  h: number,
  bridgesOppositeRoads = false
): boolean {
  if (w <= 1 && h <= 1) return true;
  if (tier === 1) {
    const canRuralPair = st === 'farm' || st === 'lumber_camp' || st === 'market' || st === 'villa';
    return canRuralPair && w * h === 2;
  }
  if (tier === 2) {
    if (w <= 2 && h <= 2) return true;
    return bridgesOppositeRoads && ((w === 1 && h === 3) || (w === 3 && h === 1));
  }
  return w <= 3 && h <= 3;
}

/**
 * Split a merged parcel at (ox, oy) of size mw x mh into independent 1x1 lots (keeping each member's
 * structure), dropping the merged-parcel HP bonus while preserving each cell's damage fraction.
 */
function splitParcelToSingles(
  ctx: WorldContext,
  civ: Civilization,
  ox: number,
  oy: number,
  mw: number,
  mh: number
): void {
  const eraHpFactor = 1 + (eraWeight(civ.era) - 1) * 0.35;
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const cell = ctx.tiles[oy + dy]?.[ox + dx];
      if (!cell) continue;
      cell.multiTileOrigin = null;
      cell.multiTileSize = null;
      cell.buildingRot = undefined;
      if (cell.structure === 'steel_mill') cell.structure = 'factory';
      else if (cell.structure === 'semiconductor_fab') cell.structure = 'electronics_plant';
      else if (cell.structure === 'grand_hotel') cell.structure = 'department_store';
      // Drop the merged-parcel HP bonus: rescale to the 1x1 value, keeping the damage fraction.
      const cellDef = STRUCTURE_DEFS[cell.structure];
      if (cellDef && cell.structure !== 'none') {
        const frac = cell.maxHp > 0 ? clamp(cell.hp / cell.maxHp, 0, 1) : 1;
        const soloMaxHp = Math.round(cellDef.maxHp * eraHpFactor);
        cell.maxHp = soloMaxHp;
        cell.hp = Math.round(soloMaxHp * frac);
      }
      ctx.markTileDirty?.(ox + dx, oy + dy);
    }
  }
}

function syncMultiTileProgressAndLevels(ctx: WorldContext, primariesOpt?: Tile[]): void {
  const syncOne = (t: Tile): void => {
    const x = t.x;
    const y = t.y;
    const { w: mw, h: mh } = getMultiTileSize(t);
    let maxProg = t.buildProgress;
    let maxLvl = t.level;
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = ctx.tiles[y + dy]?.[x + dx];
        if (!cell) continue;
        if (cell.buildProgress > maxProg) maxProg = cell.buildProgress;
        if (cell.level > maxLvl) maxLvl = cell.level;
      }
    }
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = ctx.tiles[y + dy]?.[x + dx];
        if (!cell) continue;
        const prev = cell.buildProgress;
        cell.buildProgress = maxProg;
        cell.level = maxLvl;
        if (((prev / 10) | 0) !== ((maxProg / 10) | 0) || (prev < 100 && maxProg >= 100)) {
          ctx.markTileDirty?.(x + dx, y + dy);
        }
      }
    }
  };
  if (primariesOpt) {
    for (let i = 0; i < primariesOpt.length; i++) {
      const t = primariesOpt[i];
      if (isMultiTile(t) && isMultiTilePrimary(t)) syncOne(t);
    }
    return;
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = ctx.tiles[y][x];
      if (!isMultiTile(t) || !isMultiTilePrimary(t)) continue;
      syncOne(t);
    }
  }
}

/**
 * Advances construction progress for a primary building tile (or entire multi-tile footprint) on one macro tick.
 * Only marks tiles dirty when crossing a 10% visual progress bucket or completing at 100%.
 */
function advanceConstructionSite(ctx: WorldContext, civ: Civilization, t: Tile): void {
  if (isMultiTile(t)) {
    const ox = t.multiTileOrigin?.x ?? t.x;
    const oy = t.multiTileOrigin?.y ?? t.y;
    const { w, h } = getMultiTileSize(t);
    let hasRoad = Boolean(t.roadConnected);
    let baseProg = t.buildProgress;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const cell = ctx.tiles[oy + dy]?.[ox + dx];
        if (!cell || cell.structure !== t.structure) continue;
        if (cell.buildProgress > baseProg) baseProg = cell.buildProgress;
        if (!hasRoad && (cell.roadConnected || hasRoadNearby(ctx, ox + dx, oy + dy, 1))) {
          hasRoad = true;
        }
      }
    }
    const prevProg = baseProg;
    if (baseProg !== t.buildProgress) t.buildProgress = baseProg;
    const rate = computeConstructionRate(ctx, civ, t, hasRoad);
    const nextProg = Math.min(100, prevProg + rate.gainPerTick);
    const crossedBucket = ((prevProg / 10) | 0) !== ((nextProg / 10) | 0) || nextProg >= 100;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const cell = ctx.tiles[oy + dy]?.[ox + dx];
        if (!cell || cell.structure !== t.structure) continue;
        const cellPrev = cell.buildProgress;
        cell.buildProgress = nextProg;
        if (crossedBucket || ((cellPrev / 10) | 0) !== ((nextProg / 10) | 0)) {
          ctx.markTileDirty?.(ox + dx, oy + dy, false, 'progress');
        }
      }
    }
    return;
  }

  const prevProg = t.buildProgress;
  const hasRoad = Boolean(t.roadConnected) || hasRoadNearby(ctx, t.x, t.y, 1);
  const rate = computeConstructionRate(ctx, civ, t, hasRoad);
  const nextProg = Math.min(100, prevProg + rate.gainPerTick);
  t.buildProgress = nextProg;
  if (((prevProg / 10) | 0) !== ((nextProg / 10) | 0) || nextProg >= 100) {
    ctx.markTileDirty?.(t.x, t.y, false, 'progress');
  }
}

function hasForestNearby(ctx: WorldContext, x: number, y: number, radius = 2): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const t = ctx.tiles[ny][nx];
      if (t.terrain === 'forest' || t.resourceNode === 'timber') return true;
    }
  }
  return false;
}

function hasCivicAuraNearby(ctx: WorldContext, civId: number, x: number, y: number, radius = 5): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const t = ctx.tiles[ny][nx];
      if (t.ownerCivId !== civId || t.buildProgress < 100) continue;
      if (
        t.structure === 'town_hall' ||
        t.structure === 'shrine' ||
        t.structure === 'academy' ||
        t.structure === 'school' ||
        t.structure === 'high_school' ||
        t.structure === 'university' ||
        t.structure === 'metro_station' ||
        t.structure === 'amphitheater' ||
        t.structure === 'wonder' ||
        t.structure === 'hospital' ||
        t.structure === 'tavern' ||
        t.structure === 'bank' ||
        t.structure === 'emporium' ||
        t.structure === 'stadium' ||
        t.structure === 'arena' ||
        t.structure === 'art_museum' ||
        t.structure === 'natural_history_museum' ||
        t.structure === 'opera_house' ||
        t.structure === 'botanical_dome' ||
        t.structure === 'mayors_manor' ||
        t.structure === 'mayors_statue' ||
        t.structure === 'grand_central' ||
        t.structure === 'stock_exchange' ||
        t.structure === 'courthouse' ||
        t.structure === 'museum' ||
        t.structure === 'cathedral' ||
        t.structure === 'observation_tower' ||
        t.structure === 'spaceport' ||
        t.structure === 'ferry_terminal' ||
        isMegaWonder(t.structure)
      ) {
        return true;
      }
    }
  }
  return false;
}

interface BlockInfraShare {
  road: boolean;
  water: boolean;
  power: boolean;
}

function canSupportDensityTier(
  ctx: WorldContext,
  civ: Civilization,
  x: number,
  y: number,
  tier: ZoneDensity,
  blockShare?: BlockInfraShare
): boolean {
  const tile = ctx.tiles[y][x];
  const roadNear = Boolean(tile.roadConnected || blockShare?.road) || hasRoadNearby(ctx, x, y, 2);
  if (!roadNear) return false;
  if (tier <= 1) return true;
  const waterOk = Boolean(tile.watered || blockShare?.water) || hasWaterNearby(ctx, x, y, 4);
  if (tier === 2) {
    if (civ.era >= 2 && civ.population >= 30 && !waterOk) return false;
    return civ.era >= 2 || waterOk;
  }
  const powerOk = Boolean(tile.powered || blockShare?.power);
  if (civ.era >= 2 && civ.population >= 45 && (!waterOk || !powerOk)) {
    return false;
  }
  return (
    (roadNear || waterOk) &&
    (civ.era >= 2 || (hasCivicAuraNearby(ctx, civ.id, x, y, 5) && civ.population >= 36))
  );
}

export function highestSupportedTier(
  ctx: WorldContext,
  civ: Civilization,
  x: number,
  y: number,
  target: ZoneDensity,
  blockShare?: BlockInfraShare
): ZoneDensity {
  const district = getDistrictForTile(ctx, ctx.tiles[y][x]);
  // [feat-district-identity] Historic Waterfront caps towers like a built-in high-rise ban
  const identityCap = identityTierCap(district?.specialization);
  if (identityCap !== null && target > identityCap) target = identityCap as ZoneDensity;
  // [/feat-district-identity]
  const maxAllowed = district?.policies.highRiseBan ? (Math.min(target, 2) as ZoneDensity) : target;
  for (let d = maxAllowed; d >= 1; d--) {
    if (canSupportDensityTier(ctx, civ, x, y, d as ZoneDensity, blockShare)) {
      return d as ZoneDensity;
    }
  }
  return 1;
}

/** One roll over `[structure, weight]` pairs; non-positive weights never win. */
function weightedPick(roll: number, options: ReadonlyArray<readonly [StructureType, number]>): StructureType {
  let total = 0;
  let lastPositive: StructureType = options[0][0];
  for (const [st, w] of options) {
    if (w > 0) {
      total += w;
      lastPositive = st;
    }
  }
  let r = roll * total;
  for (const [st, w] of options) {
    if (w <= 0) continue;
    r -= w;
    if (r < 0) return st;
  }
  return lastPositive;
}

/**
 * Local-neighbor diversity damper for zoned growth: strongly penalizes picking a StructureType that
 * already stands adjacent (Chebyshev distance 1) and gently penalizes copies 2 tiles away, so
 * commercial strips and industrial parks grow a rich mix of distinct companies, factories & warehouses
 * instead of repeating the same building side-by-side. Pure and consumes zero RNG draws.
 */
function diversifyZoneOptions(
  ctx: WorldContext,
  t: Tile,
  options: ReadonlyArray<readonly [StructureType, number]>
): ReadonlyArray<readonly [StructureType, number]> {
  let positive = 0;
  for (let i = 0; i < options.length; i++) if (options[i][1] > 0) positive++;
  if (positive <= 1) return options;

  const tiles = ctx.tiles;
  const H = tiles.length;
  const W = tiles[0]?.length ?? 0;
  const adjCounts = new Map<StructureType, number>();
  const nearCounts = new Map<StructureType, number>();
  const seenOrigins = new Set<number>();

  for (let dy = -2; dy <= 2; dy++) {
    const ny = t.y + dy;
    if (ny < 0 || ny >= H) continue;
    const row = tiles[ny];
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = t.x + dx;
      if (nx < 0 || nx >= W) continue;
      const nt = row[nx];
      if (!nt || nt.structure === 'none') continue;
      const ox = nt.multiTileOrigin ? nt.multiTileOrigin.x : nx;
      const oy = nt.multiTileOrigin ? nt.multiTileOrigin.y : ny;
      const key = oy * 4096 + ox;
      if (seenOrigins.has(key)) continue;
      seenOrigins.add(key);
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const target = dist <= 1 ? adjCounts : nearCounts;
      target.set(nt.structure, (target.get(nt.structure) ?? 0) + 1);
    }
  }
  if (adjCounts.size === 0 && nearCounts.size === 0) return options;

  return options.map(([st, w]) => {
    if (w <= 0) return [st, w] as const;
    const adj = adjCounts.get(st) ?? 0;
    const near = nearCounts.get(st) ?? 0;
    if (adj === 0 && near === 0) return [st, w] as const;
    const damped = w / (Math.pow(5.0, adj) * Math.pow(1.9, near));
    return [st, Math.max(1e-4, damped)] as const;
  });
}

/**
 * Which building a zoned lot gets at `tier`. The pool per (zone, tier) is fixed (see isArchetypeValidForZoneTier);
 * the odds come from the lot's desirability inputs: clean valuable scenic land grows villas, customers grow markets
 * and department stores, transit and an educated workforce grow offices, freight access grows warehouses and
 * factories. District specializations and terrain resources still override.
 */
export function pickArchetypeForZone(
  ctx: WorldContext,
  t: Tile,
  zone: Exclude<ZoneCategory, 'none'>,
  tier: ZoneDensity,
  desOpt?: Desirability,
  needs?: IndustrialNeeds,
  /** Where the picker's rolls come from (default `ctx.rng`). A caller that must not move the shared stream passes a hashed one. */
  draw?: () => number
): StructureType {
  const civ = ctx.getCiv(t.ownerCivId);
  const era = civ?.era ?? 1;
  const district = getDistrictForTile(ctx, t);
  const spec = district?.specialization ?? 'general';
  const roll = draw ? draw() : ctx.rng();
  const i = (desOpt && desOpt.zone === zone ? desOpt : computeDesirability(ctx, t, zone)).inputs;
  const lv = i.landValue;

  if (zone === 'residential') {
    if (tier === 3) return 'apartment';
    const scenic = hasWaterNearby(ctx, t.x, t.y, 4) || hasForestNearby(ctx, t.x, t.y, 2);
    // Villas follow the money and the view, and shun smoke and noise.
    const appeal = (lv - 50) / 50 + (scenic ? 0.25 : 0) - i.pollution / 80 - i.noise / 200;
    const villaP =
      tier === 1 ? clamp(appeal * 0.45, 0, 0.45) : clamp(0.12 + appeal * 0.5, 0.05, 0.6);
    const baseSt: StructureType = tier === 1 ? 'house' : 'townhouse';
    if (villaP <= 0) return baseSt;
    return weightedPick(roll, diversifyZoneOptions(ctx, t, [['villa', villaP], [baseSt, 1 - villaP]]));
  }

  // Clean High-Tech Office promotion for educated Era II+ cities or tech_office districts
  const educatedCity =
    Boolean(civ && civ.era >= 2) &&
    (civ!.educationLevel ?? 25) >= 58 &&
    lv >= 55 &&
    Boolean(t.powered);
  const techDistrict = Boolean(civ && civ.era >= 2) && spec === 'tech_office';
  const financialDistrict = Boolean(civ && civ.era >= 2) && spec === 'financial_district';
  const artsOrNightMarket = spec === 'arts_district' || spec === 'night_market';
  const cust = i.customerAccess / 100;
  const transit = i.transit / 100;
  const freight = i.freightAccess / 100;
  const workers = i.workerAccess / 100;
  const prime = Math.max(0, lv - 50) / 40;
  // [feat-aviation] an airport lifts high-tech growth (offices, business parks, data centers); 1.0 without one
  const airTech = airportTechDemandMult(airportTier(civ));
  // [/feat-aviation]

  if (zone === 'commercial') {
    const pick = (rVal: number, opts: ReadonlyArray<readonly [StructureType, number]>): StructureType =>
      weightedPick(rVal, diversifyZoneOptions(ctx, t, opts));

    if (spec === 'tourism_leisure') {
      if (tier === 1) {
        return pick(roll, [
          ['tavern', 0.45],
          ['bistro', 0.35],
          ['market', 0.2],
        ]);
      }
      if (tier === 2) {
        return pick(roll, [
          ['taproom', era >= 2 ? 0.3 : 0],
          ['cocktail_bar', era >= 2 ? 0.26 : 0],
          ['boutique_arcade', era >= 2 ? 0.2 : 0],
          ['grand_hotel', era >= 2 ? 0.2 : 0],
          ['showroom', era >= 2 ? 0.14 : 0],
          ['bistro', era < 2 ? 0.4 : 0],
          ['tavern', era < 2 ? 0.4 : 0],
          ['market', era < 2 ? 0.2 : 0],
        ]);
      }
      return pick(roll, [
        ['department_store', era >= 2 ? 0.36 : 0],
        ['emporium', 0.28],
        ['grand_hotel', era >= 2 ? 0.28 : 0],
      ]);
    }
    const nightlife = civ?.ordinances?.night_markets ? 0.4 : 0;
    // Zoned land only grows the 1x1 venues (plus 2x2 Grand Hotels in hospitality/nightlife quarters); multi-tile clubs and casinos are placed by hand or by the computer civs.
    const nl = nightlifeZoneWeight(era, tier, spec === 'nightlife_quarter' ? 4 : nightlife > 0 ? 0.35 : 0.08, transit);
    if (tier === 1) {
      // Bistros, grocers, taverns & markets create a lively mixed high street even in small towns.
      return pick(roll, [
        ['tavern', 0.45 + transit * 0.45 + nightlife],
        ['bistro', 0.42 + cust * 0.4],
        ['grocer', 0.38 + cust * 0.4],
        ['market', 0.45 + cust * 0.5],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    if (tier === 2) {
      if (financialDistrict) {
        return pick(roll, [
          ['bank', 0.48 + prime * 0.3],
          ['business_park', 0.36],
          ['showroom', 0.22],
          ['boutique_arcade', 0.2],
          ['cocktail_bar', era >= 2 ? 0.16 : 0],
        ]);
      }
      if (techDistrict) {
        return pick(roll, [
          ['business_park', 0.52],
          ['showroom', 0.28],
          ['boutique_arcade', 0.22],
          ['bank', 0.2],
          ['cocktail_bar', era >= 2 ? 0.16 : 0],
        ]);
      }
      return pick(roll, [
        ['taproom', era >= 2 ? 0.34 + nightlife * 0.3 + (artsOrNightMarket ? 0.22 : 0) : 0],
        ['cocktail_bar', era >= 2 ? 0.3 + prime * 0.25 + nightlife * 0.3 + (artsOrNightMarket ? 0.22 : 0) : 0],
        ['boutique_arcade', era >= 2 ? 0.44 + cust * 0.35 + prime * 0.2 + (spec === 'arts_district' ? 0.2 : 0) : 0],
        ['business_park', era >= 2 ? 0.42 + transit * 0.3 + prime * 0.2 : 0],
        ['showroom', era >= 2 ? 0.38 + cust * 0.25 + freight * 0.2 : 0],
        ['bank', 0.38 + prime * 0.4],
        ['grand_hotel', spec === 'nightlife_quarter' && era >= 2 ? 0.24 : 0],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    // Tier 3 Commercial: mix downtown office towers, data centers & flagship department stores/emporia
    if (financialDistrict) {
      return pick(roll, [
        ['office_tower', 0.72 * airTech],
        ['data_center', era >= 3 ? 0.32 * airTech : 0],
        ['department_store', era >= 2 ? 0.22 : 0],
        ['emporium', 0.18],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    if (techDistrict) {
      return pick(roll, [
        ['office_tower', 0.62 * airTech],
        ['data_center', era >= 3 ? 0.38 * airTech : 0],
        ['department_store', era >= 2 ? 0.2 : 0],
        ['emporium', 0.16],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    if (educatedCity) {
      return pick(roll, [
        ['office_tower', (1.15 + transit * 0.7 + ((civ?.educationLevel ?? 0) / 100) * 0.5) * airTech],
        ['data_center', era >= 3 ? (0.38 + ((civ?.educationLevel ?? 0) / 180)) * airTech : 0],
        ['department_store', era >= 2 ? 0.36 + cust * 0.35 : 0],
        ['emporium', 0.3 + cust * 0.3],
        ['grand_hotel', era >= 2 && spec === 'nightlife_quarter' ? 0.26 : 0],
        [nightlifeZoneVenue(era, tier, roll), nl],
      ]);
    }
    return pick(roll, [
      ['department_store', era >= 2 ? 0.48 + cust * 0.4 : 0],
      ['emporium', 0.48 + cust * 0.3],
      ['office_tower', era >= 2 ? 0.34 + transit * 0.3 : 0],
      ['data_center', era >= 3 ? 0.28 : 0],
      ['grand_hotel', era >= 2 && spec === 'nightlife_quarter' ? 0.26 : 0],
      [nightlifeZoneVenue(era, tier, roll), nl],
    ]);
  }

  // Industrial zone
  const pickInd = (rVal: number, opts: ReadonlyArray<readonly [StructureType, number]>): StructureType =>
    weightedPick(rVal, diversifyZoneOptions(ctx, t, opts));

  if (techDistrict && tier >= 2) {
    if (tier === 3) {
      return pickInd(roll, [
        ['office_tower', 0.34],
        ['data_center', era >= 3 ? 0.28 : 0],
        ['electronics_plant', era >= 3 ? 0.26 : 0],
        ['pharma_lab', era >= 3 ? 0.24 : 0],
        ['semiconductor_fab', era >= 3 ? 0.2 : 0],
        ['factory', 0.2],
      ]);
    }
    return pickInd(roll, [
      ['business_park', 0.42],
      ['logistics_hub', 0.24],
      ['workshop', 0.22],
      ['furniture_mill', 0.14],
      ['food_plant', 0.14],
    ]);
  }
  // A coal seam or oil field is kept for its own decree (no lumber camp or stone mine on one), and a stone mine needs a
  // real stone or gold-ore deposit: a bare hill or scorched rock no longer counts, so a mining district only mines its
  // deposits.
  const onReservedDeposit = isReservedDeposit(t);
  if (spec === 'forestry' && tier <= 2 && !(tier === 1 && onReservedDeposit)) {
    return tier === 1 ? 'lumber_camp' : pickInd(roll, [['furniture_mill', 0.52], ['workshop', 0.36], ['logistics_hub', era >= 2 ? 0.18 : 0]]);
  }
  if (spec === 'mining' && tier <= 2 && hasStoneDeposit(t)) {
    return 'mine';
  }
  if (spec === 'agri_food' && tier <= 2) {
    return tier === 1
      ? 'farm'
      : pickInd(roll, [
          ['granary', 0.38],
          ['food_plant', 0.32],
          ['brewery', 0.26],
          ['logistics_hub', era >= 2 ? 0.16 : 0],
        ]);
  }

  // What the city is short of tilts the odds (weights only: no rng draw is added, skipped or reordered). A need counts
  // only where the new building would serve something right here, and each pick spends one from the per-tick budget,
  // because a pass builds 8-12 lots that all see the same food and goods numbers.
  const tilt = needs ? industrialTilt(ctx, t, tier, needs) : NO_INDUSTRIAL_TILT;
  const settle = (st: StructureType): StructureType => {
    if (!needs) return st;
    if (st === 'granary' && tilt.granary > 0) needs.granaries--;
    else if ((st === 'warehouse' || st === 'logistics_hub') && tilt.warehouse > 0) needs.warehouses--;
    else if (
      (st === 'workshop' ||
        st === 'food_plant' ||
        st === 'brewery' ||
        st === 'furniture_mill' ||
        st === 'textile_plant' ||
        st === 'factory' ||
        st === 'auto_plant' ||
        st === 'electronics_plant' ||
        st === 'pharma_lab' ||
        st === 'steel_mill' ||
        st === 'semiconductor_fab') &&
      tilt.goodsMult > 1
    ) {
      needs.goodsMakers--;
    }
    return st;
  };

  if (tier === 1) {
    if (!onReservedDeposit && (t.terrain === 'forest' || t.resourceNode === 'timber')) return 'lumber_camp';
    if (hasStoneDeposit(t)) return 'mine';
    const fertile = t.terrain === 'fertile' || t.fertility >= 62 || era === 1;
    const options: Array<readonly [StructureType, number]> = [
      ['farm', fertile ? 0.2 + t.fertility / 400 : 0],
      ['workshop', (0.62 + workers * 0.22) * tilt.goodsMult],
    ];
    if (tilt.granary > 0) options.push(['granary', tilt.granary]);
    return settle(pickInd(roll, options));
  }
  if (tier === 2) {
    // Mix Tier-2 workshops, specialty light-industrial plants, forges & logistics hubs (Tier-3 heavy plants wait for Tier-3 lots).
    // Keep baseline non-tilt weights summing to ~1.0 so urgent granary/warehouse tilts keep their full priority.
    const lightGoodsLift = 1 + (tilt.goodsMult - 1) * 0.5;
    const options: Array<readonly [StructureType, number]> = [
      ['workshop', (0.24 + workers * 0.12) * tilt.goodsMult],
      ['forge', 0.12],
      ['food_plant', 0.13 * lightGoodsLift],
      ['brewery', 0.11 * lightGoodsLift],
      ['furniture_mill', 0.12 * lightGoodsLift],
      ['textile_plant', era >= 2 ? 0.12 * tilt.goodsMult : 0],
      ['logistics_hub', era >= 2 ? 0.12 + freight * 0.12 + (tier >= 3 ? tilt.warehouse : 0) : 0],
      ['warehouse', 0.09 + freight * 0.14 + tilt.warehouse],
    ];
    if (tilt.granary > 0) options.push(['granary', tilt.granary]);
    return settle(pickInd(roll, options));
  }
  // Tier 3 Industrial: heavy manufactories, auto plants, steel mills, clean tech & pharma labs
  if (educatedCity && lv >= 68 && roll < 0.2) {
    return settle(
      pickInd(roll / 0.2, [
        ['office_tower', 0.45],
        ['data_center', era >= 3 ? 0.3 : 0],
        ['semiconductor_fab', era >= 3 ? 0.28 : 0],
      ])
    );
  }
  const r3 = draw ? draw() : ctx.rng();
  return settle(
    pickInd(r3, [
      ['factory', (0.34 + workers * 0.16) * tilt.goodsMult],
      ['auto_plant', era >= 2 ? (0.24 + workers * 0.12) * tilt.goodsMult : 0],
      ['steel_mill', era >= 2 ? (0.18 + freight * 0.14) * tilt.goodsMult : 0],
      ['electronics_plant', era >= 3 ? (0.24 + (civ?.educationLevel ?? 25) / 250) * tilt.goodsMult : 0],
      ['pharma_lab', era >= 3 ? (0.22 + (civ?.educationLevel ?? 25) / 260) * tilt.goodsMult : 0],
      ['semiconductor_fab', era >= 3 ? (0.16 + (civ?.educationLevel ?? 25) / 260) * tilt.goodsMult : 0],
    ])
  );
}

/** Odds added to the industrial picker for one lot, from the city's open needs and what stands around the lot. */
interface IndustrialTilt {
  granary: number;
  warehouse: number;
  goodsMult: number;
}

const NO_INDUSTRIAL_TILT: IndustrialTilt = { granary: 0, warehouse: 0, goodsMult: 1 };
/**
 * The pool's other weights add up to about 1, so a weight of 4 sends roughly four lots in five to the needed
 * building until the budget runs out. That is the "strong tilt" the player asked for.
 */
const NEEDED_BUILDING_WEIGHT = 4;
/** A goods shortfall makes workshops and factories this many times likelier. */
const GOODS_GAP_WEIGHT_MULT = 2.5;

function industrialTilt(ctx: WorldContext, t: Tile, tier: ZoneDensity, needs: IndustrialNeeds): IndustrialTilt {
  const wantsGranary = needs.granaries > 0 && tier <= 2;
  const wantsWarehouse = needs.warehouses > 0 && tier >= 2;
  const goodsMult = needs.goodsMakers > 0 ? GOODS_GAP_WEIGHT_MULT : 1;
  if (!wantsGranary && !wantsWarehouse) return goodsMult === 1 ? NO_INDUSTRIAL_TILT : { granary: 0, warehouse: 0, goodsMult };
  const near = scanLocalIndustrySupport(ctx, t.x, t.y, t.ownerCivId);
  return {
    granary: wantsGranary && near.unsuppliedFarms > 0 ? NEEDED_BUILDING_WEIGHT : 0,
    warehouse: wantsWarehouse && (near.unsuppliedIndustry >= 2 || near.freightNode) ? NEEDED_BUILDING_WEIGHT : 0,
    goodsMult,
  };
}

/**
 * True when `st` is already a valid member of `pickArchetypeForZone`'s pool for `(zone, tier)` on `t`,
 * preventing Tier-2 shops/workshops or Industrial farms/granaries/tech-offices from perpetually churning
 * back to Lv.1 on every tick instead of leveling up vertically.
 */
export function isArchetypeValidForZoneTier(
  ctx: WorldContext,
  t: Tile,
  st: StructureType,
  zone: Exclude<ZoneCategory, 'none'>,
  tier: ZoneDensity
): boolean {
  const civ = ctx.getCiv(t.ownerCivId);
  const era = civ?.era ?? 1;
  const district = getDistrictForTile(ctx, t);
  const spec = district?.specialization ?? 'general';

  if (zone === 'residential') {
    if (tier === 1) return st === 'house' || st === 'villa';
    if (tier === 2) return st === 'townhouse' || st === 'villa';
    return st === 'apartment';
  }

  const techDistrict = Boolean(civ && civ.era >= 2) && spec === 'tech_office';
  const financialDistrict = Boolean(civ && civ.era >= 2) && spec === 'financial_district';

  if (zone === 'commercial') {
    if (st === 'grand_hotel' && era >= 2 && tier >= 2 && (spec === 'tourism_leisure' || spec === 'nightlife_quarter')) {
      return true;
    }
    if (spec === 'tourism_leisure') {
      if (tier === 1) return st === 'tavern' || st === 'bistro' || st === 'market';
      if (tier === 2) {
        if (era < 2) return st === 'bistro' || st === 'tavern' || st === 'market';
        return (
          st === 'taproom' ||
          st === 'cocktail_bar' ||
          st === 'boutique_arcade' ||
          st === 'showroom' ||
          st === 'grand_hotel'
        );
      }
      return (
        st === 'emporium' ||
        (era >= 2 && (st === 'department_store' || st === 'grand_hotel'))
      );
    }
    if (isNightlifeVenue(st) && STRUCTURE_DEFS[st].minEra <= era && nightlifeZoneTiers(st).includes(tier)) {
      return true;
    }
    if (tier === 1) return st === 'tavern' || st === 'bistro' || st === 'grocer' || st === 'market';
    if (tier === 2) {
      if (
        (techDistrict || financialDistrict) &&
        (st === 'business_park' || st === 'showroom' || st === 'boutique_arcade' || st === 'bank' || (era >= 2 && st === 'cocktail_bar'))
      ) {
        return true;
      }
      return (
        st === 'bank' ||
        (era >= 2 &&
          (st === 'taproom' ||
            st === 'cocktail_bar' ||
            st === 'boutique_arcade' ||
            st === 'business_park' ||
            st === 'showroom'))
      );
    }
    return (
      st === 'emporium' ||
      (era >= 2 && (st === 'office_tower' || st === 'department_store')) ||
      (era >= 3 && st === 'data_center')
    );
  }

  // Industrial zone
  if (techDistrict && tier >= 2) {
    if (tier === 3) {
      return (
        st === 'office_tower' ||
        st === 'factory' ||
        (era >= 3 && (st === 'data_center' || st === 'electronics_plant' || st === 'pharma_lab' || st === 'semiconductor_fab'))
      );
    }
    if (st === 'business_park' || st === 'logistics_hub' || st === 'workshop' || st === 'furniture_mill' || st === 'food_plant') return true;
  }
  // Mirrors the picker above, tile for tile: a coal seam or oil field is never given a lumber camp, and only a real deposit is given a
  // mine. Off a deposit the ordinary pool below applies; a mine already standing there stays valid (built mines are
  // grandfathered, so the upgrade scan never tears one down for the new rule).
  if (spec === 'forestry' && tier <= 2 && !(tier === 1 && isReservedDeposit(t))) {
    return tier === 1 ? st === 'lumber_camp' : st === 'furniture_mill' || st === 'workshop' || (era >= 2 && st === 'logistics_hub');
  }
  if (spec === 'mining' && tier <= 2) {
    if (hasStoneDeposit(t)) return st === 'mine';
    if (st === 'mine') return true;
  }
  if (spec === 'agri_food' && tier <= 2) {
    return tier === 1 ? st === 'farm' : st === 'granary' || st === 'food_plant' || st === 'brewery' || (era >= 2 && st === 'logistics_hub');
  }
  if (tier === 1) {
    return (
      st === 'lumber_camp' || st === 'mine' || st === 'farm' || st === 'workshop' || st === 'granary'
    );
  }
  if (tier === 2) {
    return (
      st === 'workshop' ||
      st === 'forge' ||
      st === 'food_plant' ||
      st === 'brewery' ||
      st === 'furniture_mill' ||
      (era >= 2 && (st === 'textile_plant' || st === 'logistics_hub')) ||
      st === 'warehouse' ||
      st === 'granary'
    );
  }
  return (
    st === 'factory' ||
    (era >= 2 && (st === 'office_tower' || st === 'auto_plant' || st === 'steel_mill')) ||
    (era >= 3 && (st === 'electronics_plant' || st === 'pharma_lab' || st === 'semiconductor_fab' || st === 'data_center'))
  );
}

export interface DetailedRciDemand extends RciDemand {
  resReason: string;
  comReason: string;
  indReason: string;
  resDetail: string;
  comDetail: string;
  indDetail: string;
  openJobs: number;
  vacancy: number;
}

/** Residential demand nudge from the city's mood (sim/happiness.ts): happy cities draw newcomers, unhappy ones repel them. */
function moodDemandPull(ctx: WorldContext, civId: number): number {
  const tone = getLastCivTone(ctx, civId);
  return tone ? clamp((tone.mood - 50) * 0.16, -MOOD_DEMAND_SWING, MOOD_DEMAND_SWING) : 0;
}

export function computeDetailedRciDemand(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport
): DetailedRciDemand {
  const sys = sysOpt ?? evaluateCitySystems(ctx).get(civ.id) ?? createEmptyReport(ctx, civ);
  const activeRoutes = ctx.tradeRoutes.filter(
    (r) => r.active && (r.fromCivId === civ.id || r.toCivId === civ.id)
  ).length;

  const workforce = sys.workforce;
  const jobsAvailable = sys.jobsAvailable;
  const openJobs = jobsAvailable - workforce;
  const vacancy = Math.max(0, civ.housingCap - civ.population);
  const occupancyRatio = civ.housingCap > 0 ? civ.population / civ.housingCap : 1.15;

  const flatTaxRate = civ.taxRate ?? 9;
  const resTaxRate = civ.taxPolicy ? civ.taxPolicy.residentialTaxPct : flatTaxRate;
  const comTaxRate = civ.taxPolicy ? civ.taxPolicy.commercialTaxPct : flatTaxRate;
  const indTaxRate = civ.taxPolicy ? civ.taxPolicy.industrialTaxPct : flatTaxRate;
  // [feat-budget-emergency]
  // A split R/C/I schedule (the budget panel) uses the curved pull (sim/budget.ts taxDemandPull: diminishing lift
  // below 9 %, growing drain above, same -18..+14 bounds); a flat rate keeps the old linear pull.
  const resTaxPull = civ.taxPolicy ? taxDemandPull(resTaxRate) : clamp((9 - resTaxRate) * 2.5, -18, 14);
  const comTaxPull = civ.taxPolicy ? taxDemandPull(comTaxRate) : clamp((9 - comTaxRate) * 2.5, -18, 14);
  const indTaxPull = civ.taxPolicy ? taxDemandPull(indTaxRate) : clamp((9 - indTaxRate) * 2.5, -18, 14);
  // [/feat-budget-emergency]
  const nightBonus = civ.ordinances?.night_markets ? 7 : 0;
  const clinicBonus = civ.ordinances?.free_clinics ? 5 : 0;

  // 1) Residential Demand: driven by Open Jobs magnet + Housing Occupancy + Food/Health/Tax appeal
  const occupancyPull = clamp((occupancyRatio - 0.65) * 85, -24, 34);
  const jobPull = openJobs >= 0 ? Math.min(30, openJobs * 0.45) : Math.max(-22, openJobs * 0.4);
  const foodPull = civ.food >= 25 ? 10 : civ.food >= 10 ? 2 : -22;
  const healthPull = clamp((civ.health - 55) * 0.3, -15, 12);
  const residential = clamp(
    Math.round(44 + occupancyPull + jobPull + foodPull + healthPull + resTaxPull + clinicBonus + moodDemandPull(ctx, civ.id)),
    5,
    98
  );

  const resReason =
    civ.food < 10
      ? 'Food Low'
      : vacancy <= 3
        ? 'Cap Full'
        : openJobs >= 12
          ? `+${openJobs} Jobs`
          : openJobs <= -12
            ? 'Jobs Low'
            : occupancyRatio < 0.62
              ? 'Open Beds'
              : 'Steady';
  const resDetail =
    vacancy <= 3
      ? `Housing is full (${civ.population}/${civ.housingCap}) — build or zone Residential so newcomers can move in.`
      : openJobs >= 12
        ? `${openJobs} open job(s) are attracting families (${vacancy} open beds available).`
        : openJobs <= -12
          ? `${Math.abs(openJobs)} citizens need jobs — add Commercial or Industrial to boost Residential pull.`
          : `${vacancy} open housing spot(s) across ${civ.housingCap} capacity.`;

  // 2) Commercial Demand: normalized against population, land value & trade routes so it scales cleanly at any city size
  const targetComJobs = Math.max(
    10,
    Math.round(civ.population * 0.28 + Math.max(0, sys.avgLandValue - 40) * 0.35 + activeRoutes * 5 + eraWeight(civ.era) * 3)
  );
  const comRatio = clamp((targetComJobs - sys.comJobs) / Math.max(12, targetComJobs), -0.9, 1.1);
  const unempComPull = openJobs < 0 ? Math.min(20, Math.abs(openJobs) * 0.35) : 0;
  const shopPull = Math.round(customerPull(civ.cityMarket) * marketRamp(ctx, civ)); // cityMarket.ts: 0 for dead civs or Infinite Mana
  const supplyPull = sys.supplyChainPct >= 95 ? 8 : sys.supplyChainPct < 65 ? -8 : 0;
  const commercial = clamp(
    Math.round(48 + comRatio * 44 + unempComPull + supplyPull + shopPull + comTaxPull * 0.8 + nightBonus),
    5,
    98
  );

  const officesReady = civ.era >= 2 && (civ.educationLevel ?? 25) >= 58;
  const comReason =
    sys.supplyChainPct < 65
      ? 'Goods Low'
      : shopPull <= -10
        ? 'Few Buyers'
        : sys.comJobs < targetComJobs * 0.72
          ? officesReady
            ? 'Offices'
            : 'Shops Low'
          : openJobs <= -12
            ? 'Jobs Low'
            : comRatio < -0.25
              ? 'Served'
              : officesReady
                ? 'Offices OK'
                : 'Steady';
  const comDetail =
    sys.supplyChainPct < 65
      ? `Shops only have ${sys.supplyChainPct}% goods supply — zone Industrial blocks or add Factories, Logistics Hubs, Freight Rail Depots, or Port Imports.`
      : shopPull <= -10
        ? 'There are more shops than customers, so each one earns less. Bring in residents, jobs or visitors before adding more.'
        : `Commercial provides ${sys.comJobs} / ~${targetComJobs} desired retail & office jobs.`;

  // 3) Industrial Demand: normalized against Supply Chain deficit, unemployed workers & raw materials
  const goodsGapRatio = clamp(
    (sys.goodsDemanded - sys.goodsProduced) / Math.max(10, sys.goodsDemanded),
    -0.85,
    1.15
  );
  const unempIndPull =
    openJobs < 0 ? Math.min(24, Math.abs(openJobs) * 0.42) : openJobs > 32 && sys.supplyChainPct >= 105 ? -14 : 0;
  const materialPull = (civ.wood < 45 ? 10 : 0) + (civ.stone < 35 ? 10 : 0);
  const industrial = clamp(
    Math.round(46 + goodsGapRatio * 48 + unempIndPull + materialPull + indTaxPull * 0.5),
    5,
    98
  );

  const indReason =
    sys.supplyChainPct < 88
      ? 'Goods Low'
      : civ.wood < 45 || civ.stone < 35
        ? 'Materials'
        : openJobs <= -12
          ? 'Jobs Low'
          : openJobs >= 32 && sys.supplyChainPct >= 105
            ? 'Workers'
            : sys.supplyChainPct >= 125
              ? 'Surplus'
              : 'Steady';
  const indDetail = `Producing ${Math.round(sys.goodsProduced)} / ${sys.goodsDemanded} demanded goods (${sys.supplyChainPct}% supply chain, ${sys.indJobs} ind. jobs).`;

  return {
    residential,
    commercial,
    industrial,
    resReason,
    comReason,
    indReason,
    resDetail,
    comDetail,
    indDetail,
    openJobs,
    vacancy,
  };
}

export function computeRciDemand(ctx: WorldContext, civ: Civilization, sysOpt?: CitySystemsReport): RciDemand {
  const d = computeDetailedRciDemand(ctx, civ, sysOpt);
  return { residential: d.residential, commercial: d.commercial, industrial: d.industrial };
}

const ZONE_ROAD_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ZONE_WATER_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ZONE_POWER_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ZONE_VISITED_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
let zoneStampCounter = 1;
const TERR_DIST_BUF = new Float32Array(MAP_SIZE * MAP_SIZE);
const TERR_OWNER_BUF = new Int16Array(MAP_SIZE * MAP_SIZE);

interface TerrKernel {
  dx: Int8Array;
  dy: Int8Array;
  dist: Float32Array;
  len: number;
}
const TERR_KERNEL_CACHE = new Map<number, TerrKernel>();
function getTerrKernel(rad: number): TerrKernel {
  let k = TERR_KERNEL_CACHE.get(rad);
  if (k) return k;
  const maxD = rad + 0.35;
  const dxs: number[] = [];
  const dys: number[] = [];
  const ds: number[] = [];
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= maxD) {
        dxs.push(dx);
        dys.push(dy);
        ds.push(d);
      }
    }
  }
  k = { dx: Int8Array.from(dxs), dy: Int8Array.from(dys), dist: Float32Array.from(ds), len: dxs.length };
  TERR_KERNEL_CACHE.set(rad, k);
  return k;
}

function isHabitBlockTileForCiv(t: Tile, civId: number): boolean {
  return (
    t.ownerCivId === civId &&
    t.elevation > 0 &&
    t.elevation <= 2 &&
    (t.zone !== 'none' ||
      (t.structure !== 'none' &&
        t.structure !== 'ruins' &&
        t.structure !== 'aqueduct' &&
        t.structure !== 'wall' &&
        t.structure !== 'road' &&
        t.structure !== 'bridge' &&
        t.structure !== 'drawbridge' &&
        t.structure !== 'canal' &&
        t.structure !== 'pedestrian_street' &&
        t.structure !== 'rail_track' &&
        t.structure !== 'rail_bridge'))
  );
}

/**
 * The player's town never builds over or clears an unexplored ruin: Fund Dig or Preserve is theirs to choose. Rival
 * towns have no such choice and dig one up when they build there.
 */
function ruinAwaitsPlayer(ctx: WorldContext, civ: Civilization, t: Tile): boolean {
  return civ.id === ctx.chosenCivId && isUnexploredRuin(t);
}

/**
 * Painted Nightlife & Neon Quarters fill their commercial-zoned land with venues (clubs, pool halls, casinos...),
 * one per quarter every few ticks, clustered so the strip becomes a neon district. See nightlifeGrowth.ts.
 */
export function growNightlifeQuarters(ctx: WorldContext, civ: Civilization, zoned: readonly Tile[] | undefined): void {
  if (!zoned || zoned.length === 0 || ctx.districts.length === 0) return;
  if ((ctx.totalTicks + civ.id) % NIGHTLIFE_GROWTH_EVERY !== 0) return;
  const quarterIds = new Set<number>();
  for (const d of ctx.districts) {
    if (d.civId === civ.id && d.specialization === 'nightlife_quarter') quarterIds.add(d.id);
  }
  if (quarterIds.size === 0) return;
  const pick = planNightlifeQuarterGrowth({
    tiles: ctx.tiles,
    zonedTiles: zoned,
    quarterIds,
    civId: civ.id,
    era: civ.era,
    pop: civ.population,
    tick: ctx.totalTicks,
  });
  if (pick) {
    placeAiStructure(ctx, civ, ctx.tiles[pick.y][pick.x], pick.kind);
  } else if (civ.era >= 2) {
    // Allow Grand Hotels (2x2) to grow organically inside commercial-zoned Nightlife Quarters once venues fill in
    let hasQuarterHotel = false;
    for (let i = 0; i < zoned.length; i++) {
      const zt = zoned[i];
      if (zt.districtId != null && quarterIds.has(zt.districtId) && zt.structure === 'grand_hotel') {
        hasQuarterHotel = true;
        break;
      }
    }
    if (!hasQuarterHotel) {
      for (let i = 0; i < zoned.length; i++) {
        const zt = zoned[i];
        if (
          zt.ownerCivId !== civ.id ||
          zt.zone !== 'commercial' ||
          zt.districtId == null ||
          !quarterIds.has(zt.districtId) ||
          (zt.structure !== 'none' && zt.structure !== 'ruins')
        ) {
          continue;
        }
        let fits2x2 = true;
        let hasRoad = false;
        for (let dy = 0; dy < 2 && fits2x2; dy++) {
          for (let dx = 0; dx < 2 && fits2x2; dx++) {
            const c = ctx.tiles[zt.y + dy]?.[zt.x + dx];
            if (
              !c ||
              c.ownerCivId !== civ.id ||
              c.zone !== 'commercial' ||
              c.districtId !== zt.districtId ||
              c.elevation !== zt.elevation ||
              (c.structure !== 'none' && c.structure !== 'ruins') ||
              // Nothing here digs a ruin up, so a hotel never goes over an unexplored or preserved one.
              (c.structure === 'ruins' && (isUnexploredRuin(c) || c.ruinKind === 'archaeological_park' || c.historic)) ||
              isMultiTile(c) ||
              isElevatedDeckOverhead(c, ctx.tiles) ||
              isReservedDeposit(c) ||
              c.onFire > 0 ||
              c.plagueTimer > 0
            ) {
              fits2x2 = false;
            } else if (hasRoadNearby(ctx, c.x, c.y, 2)) {
              hasRoad = true;
            }
          }
        }
        if (fits2x2 && hasRoad) {
          placeAiStructure(ctx, civ, zt, 'grand_hotel');
          break;
        }
      }
    }
  }
}

export function processZonesForCiv(
  ctx: WorldContext,
  civ: Civilization,
  demand: RciDemand,
  habitTilesOpt?: Tile[],
  zonedTilesOpt?: Tile[],
  needs?: IndustrialNeeds
): number | undefined {
  zoneStampCounter++;
  if (zoneStampCounter >= 0xfffffffe) {
    ZONE_ROAD_BUF.fill(0);
    ZONE_WATER_BUF.fill(0);
    ZONE_POWER_BUF.fill(0);
    ZONE_VISITED_BUF.fill(0);
    zoneStampCounter = 1;
  }
  const stamp = zoneStampCounter;
  const localRoadBlock = ZONE_ROAD_BUF;
  const localWaterBlock = ZONE_WATER_BUF;
  const localPowerBlock = ZONE_POWER_BUF;
  const visitedComp = ZONE_VISITED_BUF;

  const isHabitBlockTile = (t: Tile): boolean => isHabitBlockTileForCiv(t, civ.id);
  // The inspector reads the demand this pass used (see desirability.ts).
  noteCivDemand(ctx, civ.id, demand);

  const zonedTiles: Tile[] = zonedTilesOpt ?? [];

  const floodFromRoot = (root: Tile, idx: number): void => {
    const comp: Tile[] = [root];
    visitedComp[idx] = stamp;
    let head = 0;
    let hasRoad = false;
    let hasWater = false;
    let hasPower = false;

    while (head < comp.length) {
      const cur = comp[head++];
      if (!hasRoad && (cur.roadConnected || cur.roadWithin4 || hasRoadNearby(ctx, cur.x, cur.y, 4))) hasRoad = true;
      if (!hasWater && (cur.watered || hasWaterNearby(ctx, cur.x, cur.y, 4))) hasWater = true;
      if (!hasPower && cur.powered) hasPower = true;

      if (cur.x + 1 < MAP_SIZE) {
        const nt = ctx.tiles[cur.y][cur.x + 1];
        if (
          isRoadPassable(nt) ||
          nt.structure === 'pedestrian_street' ||
          nt.structure === 'town_hall' ||
          nt.structure === 'metro_station' ||
          nt.structure === 'train_station' ||
          nt.structure === 'grand_central'
        ) {
          hasRoad = true;
          if (nt.watered) hasWater = true;
          if (nt.powered) hasPower = true;
        } else {
          const nIdx = cur.y * MAP_SIZE + (cur.x + 1);
          if (visitedComp[nIdx] !== stamp && isHabitBlockTile(nt)) {
            visitedComp[nIdx] = stamp;
            comp.push(nt);
          }
        }
      }
      if (cur.x > 0) {
        const nt = ctx.tiles[cur.y][cur.x - 1];
        if (
          isRoadPassable(nt) ||
          nt.structure === 'pedestrian_street' ||
          nt.structure === 'town_hall' ||
          nt.structure === 'metro_station' ||
          nt.structure === 'train_station' ||
          nt.structure === 'grand_central'
        ) {
          hasRoad = true;
          if (nt.watered) hasWater = true;
          if (nt.powered) hasPower = true;
        } else {
          const nIdx = cur.y * MAP_SIZE + (cur.x - 1);
          if (visitedComp[nIdx] !== stamp && isHabitBlockTile(nt)) {
            visitedComp[nIdx] = stamp;
            comp.push(nt);
          }
        }
      }
      if (cur.y + 1 < MAP_SIZE) {
        const nt = ctx.tiles[cur.y + 1][cur.x];
        if (
          isRoadPassable(nt) ||
          nt.structure === 'pedestrian_street' ||
          nt.structure === 'town_hall' ||
          nt.structure === 'metro_station' ||
          nt.structure === 'train_station' ||
          nt.structure === 'grand_central'
        ) {
          hasRoad = true;
          if (nt.watered) hasWater = true;
          if (nt.powered) hasPower = true;
        } else {
          const nIdx = (cur.y + 1) * MAP_SIZE + cur.x;
          if (visitedComp[nIdx] !== stamp && isHabitBlockTile(nt)) {
            visitedComp[nIdx] = stamp;
            comp.push(nt);
          }
        }
      }
      if (cur.y > 0) {
        const nt = ctx.tiles[cur.y - 1][cur.x];
        if (
          isRoadPassable(nt) ||
          nt.structure === 'pedestrian_street' ||
          nt.structure === 'town_hall' ||
          nt.structure === 'metro_station' ||
          nt.structure === 'train_station' ||
          nt.structure === 'grand_central'
        ) {
          hasRoad = true;
          if (nt.watered) hasWater = true;
          if (nt.powered) hasPower = true;
        } else {
          const nIdx = (cur.y - 1) * MAP_SIZE + cur.x;
          if (visitedComp[nIdx] !== stamp && isHabitBlockTile(nt)) {
            visitedComp[nIdx] = stamp;
            comp.push(nt);
          }
        }
      }
    }

    if (hasRoad || hasWater || hasPower) {
      for (const cell of comp) {
        const cIdx = cell.y * MAP_SIZE + cell.x;
        if (hasRoad) localRoadBlock[cIdx] = stamp;
        if (hasWater) localWaterBlock[cIdx] = stamp;
        if (hasPower) localPowerBlock[cIdx] = stamp;
      }
    }
  };

  // Flood-fill contiguous zoned/built blocks: if ANY side touches a road (or watered/powered street),
  // every cell of the block (including 3x3 and 4x4 interiors!) inherits that connectivity.
  if (habitTilesOpt) {
    for (let hi = 0; hi < habitTilesOpt.length; hi++) {
      const root = habitTilesOpt[hi];
      const idx = root.y * MAP_SIZE + root.x;
      if (visitedComp[idx] === stamp) continue;
      if (!isHabitBlockTile(root)) continue;
      floodFromRoot(root, idx);
    }
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = ctx.tiles[y];
      const rowBase = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) {
        const root = row[x];
        if (
          root.ownerCivId === civ.id &&
          root.zone !== 'none' &&
          root.elevation > 0 &&
          root.elevation <= 3 &&
          root.onFire <= 0 &&
          root.plagueTimer <= 0 &&
          (!isMultiTile(root) || isMultiTilePrimary(root) || parcelMemberMismatchesOrigin(ctx.tiles, root))
        ) {
          zonedTiles.push(root);
        }
        const idx = rowBase + x;
        if (visitedComp[idx] === stamp) continue;
        if (!isHabitBlockTile(root)) continue;
        floodFromRoot(root, idx);
      }
    }
  }

  const getShare = (x: number, y: number): BlockInfraShare => {
    const idx = y * MAP_SIZE + x;
    return {
      road: localRoadBlock[idx] === stamp,
      water: localWaterBlock[idx] === stamp,
      power: localPowerBlock[idx] === stamp,
    };
  };

  const emptyCandidates: { tile: Tile; score: number; allowedTier: ZoneDensity; des: Desirability }[] = [];
  // Push and pull between tiers (densityDemand.ts): painted density is the ceiling, per-tier demand picks the tier.
  const cityMix = tallyTierMix(zonedTiles);
  noteCivTierMix(ctx, civ.id, cityMix);
  // Live mix includes buildings already under construction (and newly started this tick) so fast-finishing
  // low/mid-rise lots don't blindly upgrade into towers while adjacent towers are still under construction.
  const liveMix = {
    residential: [...cityMix.residential] as [number, number, number],
    commercial: [...cityMix.commercial] as [number, number, number],
    industrial: [...cityMix.industrial] as [number, number, number],
  };
  const pendingResLocal: { x: number; y: number; tier: ZoneDensity; weight: number }[] = [];
  for (let zi = 0; zi < zonedTiles.length; zi++) {
    const zt = zonedTiles[zi];
    if (zt.structure === 'none' || zt.buildProgress >= 100) continue;
    if (isMultiTile(zt) && !isMultiTilePrimary(zt)) continue;
    if (zt.zone === 'none' || !isStructureNativeToZone(zt.structure, zt.zone)) continue;
    const { w: zw, h: zh } = getMultiTileSize(zt);
    const tier = getStructureDensityTier(zt.structure);
    liveMix[zt.zone][tier - 1] += 1;
    if (zt.zone === 'residential') {
      pendingResLocal.push({ x: zt.x, y: zt.y, tier, weight: zw * zh });
    }
  }
  const localResDelta = (x: number, y: number): [number, number, number] | undefined => {
    if (pendingResLocal.length === 0) return undefined;
    let t1 = 0;
    let t2 = 0;
    let t3 = 0;
    for (let i = 0; i < pendingResLocal.length; i++) {
      const p = pendingResLocal[i];
      if (Math.abs(p.x - x) <= TIER_MIX_RADIUS && Math.abs(p.y - y) <= TIER_MIX_RADIUS) {
        if (p.tier === 1) t1 += p.weight;
        else if (p.tier === 2) t2 += p.weight;
        else t3 += p.weight;
      }
    }
    return t1 + t2 + t3 > 0 ? [t1, t2, t3] : undefined;
  };
  const upgradeCandidates: {
    tile: Tile;
    score: number;
    targetTier: ZoneDensity;
    split?: boolean;
    rezone?: boolean;
    des?: Desirability;
  }[] = [];
  // Built lots the market no longer sustains at their tier (see desirability.ts shouldDecline).
  const declineCandidates: { tile: Tile; des: Desirability; curTier: ZoneDensity; pressure: number }[] = [];
  // Business turnover (see vacancy.ts): unviable shops and factories that may close this tick, and closed lots that
  // may reopen or be replaced. Both ride this walk over the zoned lots; no extra scan.
  const closeCandidates: { tile: Tile; des: Desirability; curTier: ZoneDensity }[] = [];
  const vacantCandidates: {
    tile: Tile;
    des: Desirability;
    curTier: ZoneDensity;
    allowedTier: ZoneDensity;
    tierDemand?: LotTierDemand;
  }[] = [];
  const vacantByZone = { residential: 0, commercial: 0, industrial: 0 };
  // Renewal: districts the neighbourhood report calls gentrifying get a larger upgrade budget (vacancy.ts).
  const gentrifyingDistricts = new Set<number>();
  for (const dr of civ.neighborhoodReport?.districtReports ?? []) {
    if (dr.status === 'gentrifying') gentrifyingDistricts.add(dr.districtId);
  }
  const inGentrifyingDistrict = (t: Tile): boolean =>
    gentrifyingDistricts.size > 0 && t.districtId !== null && t.districtId !== undefined && gentrifyingDistricts.has(t.districtId);
  // Emigration reads how well the city's homes are placed: the mean market score of its finished homes this tick.
  let homeScoreSum = 0;
  let homeScoreCount = 0;
  /**
   * Zoning is a ceiling, desirability decides: the tallest tier utilities allow (and the painted density permits),
   * capped by the tier the market supports on this lot.
   */
  const marketTier = (supported: ZoneDensity, des: Desirability): ZoneDensity =>
    (des.tier < supported ? des.tier : supported) as ZoneDensity;
  // Merged parcels are evaluated once per tick from their origin tile (zonedTiles may also hold
  // non-primary members whose zone/tier no longer matches the origin, see parcelMemberMismatchesOrigin).
  const seenParcels = new Set<number>();

  for (let zi = 0; zi < zonedTiles.length; zi++) {
      let t = zonedTiles[zi];
      if (isMultiTile(t)) {
        const ox = t.multiTileOrigin!.x;
        const oy = t.multiTileOrigin!.y;
        const origin = ctx.tiles[oy]?.[ox];
        if (!origin) continue;
        const key = oy * MAP_SIZE + ox;
        if (seenParcels.has(key)) continue;
        seenParcels.add(key);
        t = origin;
        if (
          !isParcelUniform(ctx.tiles, origin) &&
          origin.structure !== 'none' &&
          REDEVELOPABLE_RCI.has(origin.structure) &&
          origin.buildProgress >= 100
        ) {
          // Partially rezoned / re-tiered parcel: split it to 1x1s first (handled ahead of regular upgrades).
          const splitDes = origin.zone === 'none' ? undefined : computeDesirability(ctx, origin, origin.zone, demand);
          upgradeCandidates.push({
            tile: origin,
            score: 1e9,
            targetTier: splitDes
              ? marketTier(highestSupportedTier(ctx, civ, ox, oy, origin.zoneDensity, getShare(ox, oy)), splitDes)
              : origin.zoneDensity,
            split: true,
            des: splitDes,
          });
          continue;
        }
      }
      if (t.zone === 'none') continue;
      const x = t.x;
      const y = t.y;

      const share = getShare(x, y);
      const des = computeDesirability(ctx, t, t.zone, demand);
      const allowedTier = marketTier(highestSupportedTier(ctx, civ, x, y, t.zoneDensity, share), des);
      const zoneDemand = demand[t.zone];
      const tierDemand =
        allowedTier >= 2
          ? lotTierDemand(ctx, t, des, allowedTier, liveMix, t.zone === 'residential' ? localResDelta(x, y) : undefined)
          : undefined;
      let targetTier: ZoneDensity = allowedTier;
      const orthoBldgs = countOrthogonalBuildings(ctx, x, y);
      const touchesRoad = hasRoadNearby(ctx, x, y, 1);
      const blockConnected =
        Boolean(t.roadConnected) ||
        Boolean(t.roadWithin4) ||
        share.road ||
        touchesRoad ||
        hasRoadNearby(ctx, x, y, 4);
      // The most desirable lots fill first (replaces the old land-value/pollution-only nudge).
      const lvScore = (des.score - 45) * 0.3;
      const roadScore = touchesRoad ? 22 : hasRoadNearby(ctx, x, y, 2) ? 12 : blockConnected ? 10 : 0;
      const waterOk = Boolean(t.watered) || share.water || hasWaterNearby(ctx, x, y, 4);
      const infraScore =
        roadScore +
        (t.roadConnected || share.road ? 12 : 0) +
        (waterOk ? 10 : 0) +
        (t.powered || share.power ? 8 : 0) +
        t.zoneDensity * 6 +
        lvScore -
        orthoBldgs * 6;

      if (t.structure === 'none' || t.structure === 'ruins') {
        if (ruinAwaitsPlayer(ctx, civ, t)) continue;
        // A stamp left on cleared land (fire, bulldozer) would board up whatever is built there next.
        if (t.vacantSince !== undefined) setVacancy(ctx, t, undefined);
        // Standalone zoned buildings require direct orthogonal road frontage; roadless interior tiles remain
        // mid-block yards / ranches / parking lots unless absorbed into a road-facing multi-tile building.
        if (!blockConnected || isElevatedDeckOverhead(t, ctx.tiles)) continue;
        if (!hasDirectRoadFrontage(ctx, x, y)) {
          // A burned building's back cells have no frontage and can never be a standalone lot, so they would stay
          // ruins forever. Once cleared they are an ordinary mid-block yard (and can still be absorbed into a
          // road-facing multi-tile building). Keep Archaeological Parks & historic ruins strictly protected.
          if (
            t.structure === 'ruins' &&
            t.ruinKind !== 'archaeological_park' &&
            !t.historic &&
            hashedRoll(x, y, ctx.totalTicks, 91) < 0.25
          ) {
            if (!t.excavated) excavateRuinsTile(ctx, civ, t);
            t.ruinArtifactSeed = undefined;
            t.ruinKind = undefined;
            t.structure = 'none';
            t.buildProgress = 0;
            t.hp = 0;
            t.maxHp = 0;
            ctx.markTileDirty?.(x, y);
          }
          continue;
        }
        if (t.structure === 'ruins' && (t.ruinKind === 'archaeological_park' || t.historic)) {
          continue;
        }
        if (zoneDemand >= 5) {
          emptyCandidates.push({
            tile: t,
            score: zoneDemand + infraScore + ctx.rng() * 8,
            allowedTier,
            des,
          });
        }
      } else if (
        isVacant(t) &&
        t.buildProgress >= 100 &&
        REDEVELOPABLE_RCI.has(t.structure) &&
        isStructureNativeToZone(t.structure, t.zone)
      ) {
        // A closed lot keeps its structure and waits here (not in the upgrade or decline lists) until it may reopen or
        // be replaced. Reopening needs no permission (a district may have gone under Historic Preservation since it
        // closed); replacing it still checks canRedevelopTile.
        vacantByZone[t.zone]++;
        vacantCandidates.push({
          tile: t,
          des,
          curTier: getStructureDensityTier(t.structure) as ZoneDensity,
          allowedTier,
          tierDemand,
        });
      } else if (REDEVELOPABLE_RCI.has(t.structure) && t.buildProgress >= 100) {
        const curCat = getStructureZoneCategory(t.structure);
        const curTier = getStructureDensityTier(t.structure);
        const tileSpec = getDistrictForTile(ctx, t)?.specialization ?? 'general';
        const isUrbanFarmRezone =
          t.structure === 'farm' && t.zone === 'industrial' && tileSpec !== 'agri_food';
        const sameZone = isStructureNativeToZone(t.structure, t.zone) && !isUrbanFarmRezone;
        if (sameZone) {
          if (
            t.zone === 'residential' &&
            (curCat === 'residential' || t.structure === 'loft_apartments') &&
            !isVacant(t)
          ) {
            homeScoreSum += des.score;
            homeScoreCount++;
          }
          if (isClosableBusiness(t.structure) && shouldCloseBusiness(des, curTier as ZoneDensity, t, ctx.paceYear)) {
            closeCandidates.push({ tile: t, des, curTier: curTier as ZoneDensity });
          }
        }
        if (!canRedevelopTile(ctx, t)) continue;
        // An existing building of this zone moves one tier at a time toward what the lot wants; rezoned lots convert cleanly.
        if (sameZone) {
          targetTier = existingLotTier(tierDemand, curTier as ZoneDensity, allowedTier);
          if (
            curTier === 1 &&
            allowedTier === 3 &&
            isArchetypeValidForZoneTier(ctx, t, t.structure, t.zone, 2) &&
            tierDemand !== undefined &&
            tierDemand.nets[2] - tierDemand.nets[0] >= TIER_UPGRADE_MARGIN &&
            tierDemand.nets[2] >= tierDemand.nets[1] - 2
          ) {
            targetTier = 3;
          }
        } else {
          targetTier = pickNewLotTier(ctx, t, tierDemand, allowedTier);
        }
        const validHere = isArchetypeValidForZoneTier(ctx, t, t.structure, t.zone, targetTier);
        // Preserve existing collectable buildings once they are valid for their zone & supported tier!
        // Normal standing buildings only upgrade when real city-wide demand is present and past their built-in grace;
        // explicit player rezoning (!sameZone) responds immediately.
        const isRezone =
          !sameZone || (curCat !== t.zone && curTier > t.zoneDensity && !validHere);
        const requiredDemand = isRezone
          ? REZONE_CONVERSION_MIN_DEMAND
          : targetTier >= 3
            ? SKYSCRAPER_UPGRADE_MIN_DEMAND
            : ZONE_UPGRADE_MIN_DEMAND;
        const demandReady = zoneDemand >= requiredDemand;
        // Built-in post-construction upgrade grace shields newly built lots from immediate churn; only an
        // explicit player rezone or an extreme shortage boom (demand >= 80) on a tier-I cottage bypasses it.
        const graceOk = isRezone || !isInUpgradeGrace(t, ctx.paceYear) || (curTier === 1 && zoneDemand >= 80);
        if (!validHere && (isRezone || targetTier > curTier) && demandReady && graceOk) {
          upgradeCandidates.push({
            tile: t,
            score: zoneDemand + infraScore + (isRezone ? 25 : 0) + hashedRoll(t.x, t.y, ctx.totalTicks, 31) * 6,
            targetTier,
            rezone: isRezone,
            des,
          });
        } else if (
          sameZone &&
          !t.historic &&
          !isInDeclineGrace(t, ctx.paceYear, curTier as ZoneDensity) &&
          (shouldDecline(des.score, curTier as ZoneDensity, des.inputs.demand) ||
            (tierDemand !== undefined && shouldDensityDecline(tierDemand.nets, curTier as ZoneDensity, zoneDemand)))
        ) {
          declineCandidates.push({
            tile: t,
            des,
            curTier: curTier as ZoneDensity,
            pressure: tierDemand ? densityPressureOf(tierDemand, curTier as ZoneDensity) : 0,
          });
        }
      }
  }

  emptyCandidates.sort((a, b) => b.score - a.score);
  upgradeCandidates.sort((a, b) => b.score - a.score);

  const peakDemand = Math.max(demand.residential, demand.commercial, demand.industrial);
  const maxNewZoneBuilds = peakDemand >= 78 ? 12 : 8;
  // Explicit player rezoning keeps responsive conversion budgets; for the player's city, organic same-zone
  // upgrades are throttled to an interval and modest cap so neighborhoods stay recognizable instead of churning
  // every tick (distant AI rival empires keep full growth pacing while still obeying demand & skyscraper rules).
  const maxZoneUpgrades = peakDemand >= 72 ? 4 : 2;
  // Lots in a gentrifying district may use a larger budget (+50%, vacancy.ts); everywhere else it is unchanged.
  const gentrifyingUpgradeCap = renewalUpgradeBudget(maxZoneUpgrades, true);
  const isPlayerCiv = civ.id === ctx.chosenCivId;
  const allowOrganicRedevThisTick = !isPlayerCiv || ctx.totalTicks % ORGANIC_REDEV_INTERVAL_TICKS === 0;
  const maxOrganicUpgrades = isPlayerCiv ? (peakDemand >= 78 ? 2 : 1) : maxZoneUpgrades;
  const gentrifyingOrganicCap = renewalUpgradeBudget(maxOrganicUpgrades, true);

  let built = 0;
  for (const item of emptyCandidates) {
    if (built >= maxNewZoneBuilds) break;
    const t = item.tile;
    if (t.zone === 'none' || (t.structure !== 'none' && t.structure !== 'ruins') || isMultiTile(t)) continue;
    // A coal seam or oil field is kept for its own decree: zoned growth never builds over one (and so never erases it).
    if (isReservedDeposit(t)) continue;
    // Empty commercial lots in a Nightlife & Neon Quarter are filled by growNightlifeQuarters (one varied venue at a
    // time, big ones included) once the population gate is reached instead of by ordinary shopfront growth.
    if (
      t.zone === 'commercial' &&
      civ.population >= 12 &&
      getDistrictForTile(ctx, t)?.specialization === 'nightlife_quarter'
    ) {
      continue;
    }
    const liveTierDemand =
      item.allowedTier >= 2
        ? lotTierDemand(ctx, t, item.des, item.allowedTier, liveMix, t.zone === 'residential' ? localResDelta(t.x, t.y) : undefined)
        : undefined;
    const effectiveTier: ZoneDensity = pickNewLotTier(ctx, t, liveTierDemand, item.allowedTier);
    let nextStruct = pickArchetypeForZone(ctx, t, t.zone, effectiveTier, item.des, needs);
    let def = STRUCTURE_DEFS[nextStruct];

    let chosenOx = t.x;
    let chosenOy = t.y;
    let chosenW = 1;
    let chosenH = 1;
    const rot = (t.x * 5 + t.y * 7 + civ.id * 3) % 4;
    const allowRare3x3 = effectiveTier === 3 && ((t.landValue ?? 40) >= 60 || demand[t.zone] >= 68);
    const candidates: Array<[number, number]> =
      nextStruct === 'grand_hotel' || nextStruct === 'steel_mill' || nextStruct === 'semiconductor_fab'
        ? [[2, 2]]
        : rollParcelCandidatesForTier(ctx, nextStruct, effectiveTier, rot, allowRare3x3);

    outerNewMerge: for (const [cw, ch] of candidates) {
      const anchors = parcelAnchorsContaining(ctx, t.x, t.y, cw, ch);
      for (const [ax, ay] of anchors) {
        if (cw * ch >= 9 && hasAdjacentMegaComplex(ctx, ax, ay, cw, ch)) continue;
        // Elongated 3-tile-deep slabs (1x3/3x1/2x3/3x2) specifically bridge between two opposite streets
        if (
          (cw > 2 || ch > 2) &&
          cw * ch < 9 &&
          !footprintBridgesOppositeRoads(ctx, ax, ay, cw, ch)
        ) {
          continue;
        }
        let ok = true;
        let footprintHasRoad = false;
        let footprintHasWater = false;
        let footprintHasPower = false;
        for (let dy = 0; dy < ch && ok; dy++) {
          for (let dx = 0; dx < cw && ok; dx++) {
            const cx = ax + dx;
            const cy = ay + dy;
            if (!inBounds(cx, cy)) {
              ok = false;
              break;
            }
            const cell = ctx.tiles[cy][cx];
            const cShare = getShare(cx, cy);
            if (cell.roadConnected || cell.roadWithin4 || cShare.road || hasRoadNearby(ctx, cx, cy, 4)) footprintHasRoad = true;
            if (cell.watered || cShare.water || hasWaterNearby(ctx, cx, cy, 4)) footprintHasWater = true;
            if (cell.powered || cShare.power) footprintHasPower = true;
            if (
              cell.ownerCivId !== civ.id ||
              cell.zone !== t.zone ||
              cell.zoneDensity !== t.zoneDensity ||
              cell.elevation !== t.elevation ||
              (cell.structure === 'ruins' && (cell.ruinKind === 'archaeological_park' || cell.historic)) ||
              ruinAwaitsPlayer(ctx, civ, cell) || // the whole lot is refused, so no half building goes up around it
              (cell.structure !== 'none' && cell.structure !== 'ruins') ||
              isElevatedDeckOverhead(cell, ctx.tiles) ||
              isMultiTile(cell) ||
              isReservedDeposit(cell) || // a merged lot never swallows a neighbouring seam or oil field either
              cell.onFire > 0 ||
              cell.plagueTimer > 0
            ) {
              ok = false;
            } else if (effectiveTier >= 2 && (cx !== t.x || cy !== t.y)) {
              // Expanding a higher-density building onto another cell requires that cell's market to support it too
              if (computeDesirability(ctx, cell, t.zone, demand).tier < effectiveTier) {
                ok = false;
              }
            }
          }
        }
        if (ok && footprintTouchesRoad(ctx, ax, ay, cw, ch)) {
          const mergedShare: BlockInfraShare = {
            road: footprintHasRoad,
            water: footprintHasWater,
            power: footprintHasPower,
          };
          if (highestSupportedTier(ctx, civ, ax, ay, effectiveTier, mergedShare) >= effectiveTier) {
            chosenOx = ax;
            chosenOy = ay;
            chosenW = cw;
            chosenH = ch;
            break outerNewMerge;
          }
        }
      }
    }

    if (nextStruct === 'grand_hotel' && (chosenW !== 2 || chosenH !== 2)) {
      nextStruct = effectiveTier >= 3 ? 'department_store' : 'cocktail_bar';
      def = STRUCTURE_DEFS[nextStruct];
    } else if (nextStruct === 'steel_mill' && (chosenW !== 2 || chosenH !== 2)) {
      nextStruct = 'factory';
      def = STRUCTURE_DEFS[nextStruct];
    } else if (nextStruct === 'semiconductor_fab' && (chosenW !== 2 || chosenH !== 2)) {
      nextStruct = 'electronics_plant';
      def = STRUCTURE_DEFS[nextStruct];
    }

    const isMerged = chosenW * chosenH > 1;
    const originCoord = { x: chosenOx, y: chosenOy };
    const sizeObj = { w: chosenW, h: chosenH };
    const multHp = Math.round(def.maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35) * (1 + (chosenW * chosenH - 1) * 0.35));
    const startLvl: 1 | 2 =
      t.watered && t.powered && (t.landValue ?? 40) >= 58 && ctx.rng() < 0.28 ? 2 : 1;
    const initialZoneProgress = initialConstructionProgress('zone_new', nextStruct, Boolean(ctx.infiniteMana));
    const newBuildYear = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
    for (let dy = 0; dy < chosenH; dy++) {
      for (let dx = 0; dx < chosenW; dx++) {
        const cell = ctx.tiles[chosenOy + dy][chosenOx + dx];
        if (cell.structure === 'ruins' && (cell.ruinKind === 'archaeological_park' || cell.historic)) {
          continue;
        }
        if (cell.structure === 'ruins' && !cell.excavated) {
          excavateRuinsTile(ctx, civ, cell);
        }
        cell.ruinArtifactSeed = undefined;
        cell.vacantSince = undefined;
        cell.hasEncampment = undefined;
        cell.structure = nextStruct;
        cell.structureEra = Math.max(cell.structureEra, civ.era) as EraId;
        cell.level = startLvl;
        cell.maxHp = multHp;
        cell.hp = multHp;
        cell.buildProgress = initialZoneProgress;
        cell.builtYear = newBuildYear;
        cell.blightLevel = 0;
        cell.resourceNode = 'none';
        cell.resourceAmount = 0;
        cell.roadConnected = true;
        cell.multiTileOrigin = isMerged ? { ...originCoord } : null;
        cell.multiTileSize = isMerged ? { ...sizeObj } : null;
        cell.buildingRot = undefined;
        ctx.markTileDirty?.(chosenOx + dx, chosenOy + dy);
      }
    }
    ctx.spawnEffect({
      type: 'spark',
      x: chosenOx + chosenW * 0.5,
      y: chosenOy + chosenH * 0.5,
      timer: 0.45,
      maxTimer: 0.45,
      color: '#fde047',
    });
    if (isStructureNativeToZone(nextStruct, t.zone)) {
      liveMix[t.zone][getStructureDensityTier(nextStruct) - 1] += 1;
    }
    if (t.zone === 'residential') {
      pendingResLocal.push({ x: chosenOx, y: chosenOy, tier: effectiveTier, weight: chosenW * chosenH });
    }
    built++;
  }

  let upgraded = 0;
  let organicUpgraded = 0;
  for (const item of upgradeCandidates) {
    // Split candidates sort first (score 1e9) and do not count against the upgrade budget.
    if (!item.split) {
      if (item.rezone) {
        const cap = inGentrifyingDistrict(item.tile) ? gentrifyingUpgradeCap : maxZoneUpgrades;
        if (upgraded + organicUpgraded >= cap) continue;
      } else {
        if (!allowOrganicRedevThisTick) continue;
        const orgCap = inGentrifyingDistrict(item.tile) ? gentrifyingOrganicCap : maxOrganicUpgrades;
        const totalCap = inGentrifyingDistrict(item.tile) ? gentrifyingUpgradeCap : maxZoneUpgrades;
        if (organicUpgraded >= orgCap || upgraded + organicUpgraded >= totalCap) continue;
      }
    }
    const t = item.tile;
    if (t.historic || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'none' || !REDEVELOPABLE_RCI.has(t.structure)) continue;
    if (!item.split && t.zone === 'none') continue;
    let ox = t.multiTileOrigin?.x ?? t.x;
    let oy = t.multiTileOrigin?.y ?? t.y;
    let { w: mw, h: mh } = getMultiTileSize(t);
    const effectiveTier: ZoneDensity = item.targetTier;
    const sameZoneBefore = isStructureNativeToZone(t.structure, t.zone);
    const curTier = getStructureDensityTier(t.structure);
    if (!item.split && t.zone !== 'none') {
      if (isArchetypeValidForZoneTier(ctx, t, t.structure, t.zone, effectiveTier)) continue;
      if (sameZoneBefore && !item.rezone && effectiveTier <= curTier) continue;
    }

    // Validate existing multi-tile footprint before promoting: if any member cell is protected (historic/fire/plague),
    // skip redevelopment; if the player partially rezoned or re-tiered part of the parcel, split it cleanly to 1x1s first.
    if (mw > 1 || mh > 1) {
      let anyProtected = false;
      let uniformParcel = true;
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = ctx.tiles[oy + dy]?.[ox + dx];
          if (
            !cell ||
            cell.ownerCivId !== civ.id ||
            !canRedevelopTile(ctx, cell) ||
            cell.onFire > 0 ||
            cell.plagueTimer > 0
          ) {
            anyProtected = true;
            break;
          }
          if (cell.zone !== t.zone || cell.zoneDensity !== t.zoneDensity || cell.elevation !== t.elevation) {
            uniformParcel = false;
          }
        }
        if (anyProtected) break;
      }
      if (anyProtected) continue;
      if (!uniformParcel) {
        splitParcelToSingles(ctx, civ, ox, oy, mw, mh);
        mw = 1;
        mh = 1;
      }
    }

    if (item.split) {
      // Re-evaluate the (now 1x1) origin against its own zone & tier; mismatched former members
      // are picked up as ordinary 1x1 candidates on later ticks.
      if (upgraded + organicUpgraded >= maxZoneUpgrades || t.zone === 'none' || mw > 1 || mh > 1) continue;
      if (isArchetypeValidForZoneTier(ctx, t, t.structure, t.zone, effectiveTier)) continue;
      if (sameZoneBefore && !item.rezone && effectiveTier <= curTier) continue;
    }
    if (t.zone === 'none') continue;

    let nextStruct = pickArchetypeForZone(ctx, t, t.zone, effectiveTier, item.des, needs);
    if ((mw > 1 || mh > 1) && nextStruct !== 'grand_hotel' && nextStruct !== 'steel_mill' && nextStruct !== 'semiconductor_fab' && !canMergeMultiTileBuilding(nextStruct)) {
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = ctx.tiles[oy + dy]?.[ox + dx];
          if (!cell) continue;
          cell.multiTileOrigin = null;
          cell.multiTileSize = null;
          cell.buildingRot = undefined;
          if (dx !== 0 || dy !== 0) cell.structure = 'none';
          ctx.markTileDirty?.(ox + dx, oy + dy);
        }
      }
      mw = 1;
      mh = 1;
    }

    // A uniformly repainted parcel keeps its old footprint through the checks above; if that footprint
    // exceeds the new tier's cap (e.g. a 3x3 apartment complex repainted Tier-II Commercial, or a 4x4
    // block from an older save), split it to 1x1s so the growth roll below picks a capped size.
    if (
      (mw > 1 || mh > 1) &&
      !parcelFootprintFitsTier(nextStruct, effectiveTier, mw, mh, footprintBridgesOppositeRoads(ctx, ox, oy, mw, mh))
    ) {
      splitParcelToSingles(ctx, civ, ox, oy, mw, mh);
      mw = 1;
      mh = 1;
    }

    // When promoting to a higher density tier (or rezoning), roll a SimCity 3000 parcel size
    // and only merge across adjacent lower-tier/empty cells of the exact same zone & zoneDensity.
    if (mw === 1 && mh === 1) {
      const rot = (ox * 5 + oy * 7 + civ.id * 3) % 4;
      const allowRare3x3 = effectiveTier === 3 && ((t.landValue ?? 40) >= 60 || demand[t.zone] >= 68);
      const growSizes =
        nextStruct === 'grand_hotel' || nextStruct === 'steel_mill' || nextStruct === 'semiconductor_fab'
          ? ([[2, 2]] as Array<[number, number]>)
          : rollParcelCandidatesForTier(ctx, nextStruct, effectiveTier, rot, allowRare3x3);
      outerUpgradeMerge: for (const [gw, gh] of growSizes) {
        const anchors = parcelAnchorsContaining(ctx, ox, oy, gw, gh);
        for (const [ax, ay] of anchors) {
          if (gw * gh >= 9 && hasAdjacentMegaComplex(ctx, ax, ay, gw, gh)) continue;
          if (
            (gw > 2 || gh > 2) &&
            gw * gh < 9 &&
            !footprintBridgesOppositeRoads(ctx, ax, ay, gw, gh)
          ) {
            continue;
          }
          let canGrow = true;
          let footprintHasRoad = false;
          let footprintHasWater = false;
          let footprintHasPower = false;
          for (let dy = 0; dy < gh && canGrow; dy++) {
            for (let dx = 0; dx < gw && canGrow; dx++) {
              const cx = ax + dx;
              const cy = ay + dy;
              if (!inBounds(cx, cy)) {
                canGrow = false;
                break;
              }
              const cell = ctx.tiles[cy][cx];
              const cShare = getShare(cx, cy);
              if (cell.roadConnected || cell.roadWithin4 || cShare.road || hasRoadNearby(ctx, cx, cy, 4)) footprintHasRoad = true;
              if (cell.watered || cShare.water || hasWaterNearby(ctx, cx, cy, 4)) footprintHasWater = true;
              if (cell.powered || cShare.power) footprintHasPower = true;
              if (
                cell.ownerCivId !== civ.id ||
                cell.zone !== t.zone ||
                cell.zoneDensity !== t.zoneDensity ||
                cell.elevation !== t.elevation ||
                !canRedevelopTile(ctx, cell) ||
                isReservedDeposit(cell) ||
                (!item.rezone &&
                  cell.structure !== 'none' &&
                  isInUpgradeGrace(cell, ctx.paceYear) &&
                  !(getStructureDensityTier(cell.structure) === 1 && demand[t.zone] >= 80)) ||
                isElevatedDeckOverhead(cell, ctx.tiles) ||
                cell.onFire > 0 ||
                cell.plagueTimer > 0
              ) {
                canGrow = false;
                break;
              }
              if (cell.structure !== 'none') {
                if (!REDEVELOPABLE_RCI.has(cell.structure)) {
                  canGrow = false;
                  break;
                }
                const cellCat = getStructureZoneCategory(cell.structure);
                const cellTier = getStructureDensityTier(cell.structure);
                if (
                  isArchetypeValidForZoneTier(ctx, cell, cell.structure, t.zone, effectiveTier) ||
                  (cellCat === t.zone && cellTier >= effectiveTier)
                ) {
                  canGrow = false;
                  break;
                }
              }
              // Do not slice partially into another multi-tile building outside [ax..ax+gw-1, ay..ay+gh-1]
              if (cell.multiTileOrigin) {
                const mox = cell.multiTileOrigin.x;
                const moy = cell.multiTileOrigin.y;
                const msz = getMultiTileSize(cell);
                if (mox < ax || moy < ay || mox + msz.w > ax + gw || moy + msz.h > ay + gh) {
                  canGrow = false;
                  break;
                }
              }
            }
          }
          if (
            canGrow &&
            footprintTouchesRoad(ctx, ax, ay, gw, gh) &&
            highestSupportedTier(ctx, civ, ax, ay, effectiveTier, {
              road: footprintHasRoad,
              water: footprintHasWater,
              power: footprintHasPower,
            }) >= effectiveTier
          ) {
            ox = ax;
            oy = ay;
            mw = gw;
            mh = gh;
            break outerUpgradeMerge;
          }
        }
      }
    }

    if (nextStruct === 'grand_hotel' && !(mw === 2 && mh === 2)) {
      nextStruct = effectiveTier >= 3 ? 'department_store' : 'cocktail_bar';
    } else if (nextStruct === 'steel_mill' && !(mw === 2 && mh === 2)) {
      nextStruct = 'factory';
    } else if (nextStruct === 'semiconductor_fab' && !(mw === 2 && mh === 2)) {
      nextStruct = 'electronics_plant';
    }
    if (nextStruct === t.structure && mw === 1 && mh === 1) continue;
    const def = STRUCTURE_DEFS[nextStruct];
    const isMerged = mw * mh > 1;
    const originCoord = { x: ox, y: oy };
    const sizeObj = { w: mw, h: mh };
    const nextMaxHp = Math.round(def.maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35) * (1 + (mw * mh - 1) * 0.35));
    const redevYear = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
    const upgradeProgress = initialConstructionProgress('zone_upgrade', nextStruct, Boolean(ctx.infiniteMana));
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = ctx.tiles[oy + dy]?.[ox + dx];
        if (!cell) continue;
        cell.structure = nextStruct;
        cell.structureEra = Math.max(cell.structureEra, civ.era) as EraId;
        cell.level = 1;
        cell.maxHp = nextMaxHp;
        cell.hp = nextMaxHp;
        cell.buildProgress = upgradeProgress;
        cell.roadConnected = true;
        cell.builtYear = redevYear;
        cell.blightLevel = 0;
        cell.vacantSince = undefined;
        cell.hasEncampment = undefined;
        cell.multiTileOrigin = isMerged ? { ...originCoord } : null;
        cell.multiTileSize = isMerged ? { ...sizeObj } : null;
        cell.buildingRot = undefined;
        ctx.markTileDirty?.(ox + dx, oy + dy);
      }
    }
    ctx.spawnEffect({
      type: 'spark',
      x: ox + mw * 0.5,
      y: oy + mh * 0.5,
      timer: 0.55,
      maxTimer: 0.55,
      color: '#38bdf8',
    });
    if (item.rezone) upgraded++;
    else if (!item.split) organicUpgraded++;
  }

  // Business turnover: unviable shops and factories close, closed lots reopen or are replaced (see vacancy.ts).
  runBusinessTurnover(
    ctx,
    civ,
    demand,
    cityMix,
    closeCandidates,
    vacantCandidates,
    vacantByZone,
    needs,
    zonedTiles
  );

  // Market decline: a building far below what its lot can sustain steps down one tier. Slow on purpose (a small
  // chance, one building per civ per tick, the hysteresis margin in shouldDecline), so a neighbourhood that loses its
  // jobs, services or clean air fades over years instead of collapsing in one tick, and recovers when fixed.
  // One roll per civ per tick (not per candidate: a city with many struggling lots, or one multi-tile building whose
  // every footprint cell is a candidate, must not decline faster), then the worst-off building that may be touched.
  if (declineCandidates.length > 0) {
    declineCandidates.sort((a, b) => a.des.score - b.des.score - (b.pressure - a.pressure) * 0.5);
    // Any collapsed lot speeds the roll up (the sort is pressure-weighted, so the worst score need not be first).
    const catastrophic = declineCandidates.some((c) => c.des.score < DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR);
    const declineRollChance = catastrophic ? MARKET_CATASTROPHIC_DECLINE_CHANCE : MARKET_DECLINE_CHANCE;
    if (ctx.rng() < declineRollChance) {
      for (const item of declineCandidates) {
        // Built-in skyscraper resilience: tier-III towers resist downsizing even after crossing the severe collapse
        // threshold unless desirability has fallen into catastrophic collapse (< 15).
        if (
          item.curTier >= 3 &&
          item.des.score >= DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR &&
          hashedRoll(item.tile.x, item.tile.y, ctx.totalTicks, 73) >= 0.5
        ) {
          continue;
        }
        if (declineBuilding(ctx, civ, item.tile, item.curTier, item.des)) break;
      }
    }
  }
  return homeScoreCount >= EMIGRATION_MIN_HOMES ? homeScoreSum / homeScoreCount : undefined;
}

/** Fewer finished homes than this and the city is too small for its average market score to mean anything. */
export const EMIGRATION_MIN_HOMES = 8;

/**
 * City-wide demand (0..100, 50 = balanced) for a zone at or above which a closed lot that cannot simply reopen is
 * replaced by a different business: the city still wants shops (or workshops) and this lot can sustain a smaller one.
 */
export const VACANT_REPLACEMENT_DEMAND = 55;

/**
 * Business turnover for one civ and one tick, run on the lists the zone pass already built (no extra scan).
 *
 *  - Closing: unviable shops, workshops, forges and factories may close, worst-off first. At most
 *    `closureBudget(shops + factories)` close per tick for the whole civ, never beyond `vacantCap(n)` vacant in a zone,
 *    and each needs a hashed roll (`CLOSURE_CHANCE`), so a failing district empties over many ticks, not at once.
 *  - Reopening: a closed lot that has stood empty `VACANCY_MIN_TICKS` and now scores above its tier's reopening line
 *    opens again as the same building, stamped new so the one-year grace protects it.
 *  - Replacing: a closed lot that cannot reopen, in a zone the city still wants more of, gets a different business of
 *    the size the lot can now sustain (the picker's odds, with the per-tick industrial needs). Nothing is built that the
 *    lot could not keep open.
 *
 * Every roll is hashed from the lot and the tick, never `ctx.rng`, and all state is on the tile (`vacantSince`).
 */
export function runBusinessTurnover(
  ctx: WorldContext,
  civ: Civilization,
  demand: RciDemand,
  cityMix: CivTierMix,
  closeCandidates: ReadonlyArray<{ tile: Tile; des: Desirability; curTier: ZoneDensity }>,
  vacantCandidates: ReadonlyArray<{
    tile: Tile;
    des: Desirability;
    curTier: ZoneDensity;
    allowedTier: ZoneDensity;
  }>,
  vacantByZone: { residential: number; commercial: number; industrial: number },
  needs?: IndustrialNeeds,
  zonedTiles?: readonly Tile[]
): void {
  const tick = ctx.totalTicks;
  const finished = {
    commercial: cityMix.commercial[0] + cityMix.commercial[1] + cityMix.commercial[2],
    industrial: cityMix.industrial[0] + cityMix.industrial[1] + cityMix.industrial[2],
  };
  if (zonedTiles) {
    let baseCom = 0;
    let baseInd = 0;
    for (let i = 0; i < zonedTiles.length; i++) {
      const zt = zonedTiles[i];
      if (zt.structure === 'none' || zt.buildProgress < 100) continue;
      if (isMultiTile(zt) && !isMultiTilePrimary(zt)) continue;
      const cat = getStructureZoneCategory(zt.structure);
      if (cat === 'commercial' && zt.zone === 'commercial') baseCom++;
      else if (cat === 'industrial' && zt.zone === 'industrial') baseInd++;
    }
    finished.commercial = baseCom;
    finished.industrial = baseInd;
  }
  // One closure budget per civ per tick, shared by shops and factories; each zone also keeps its own vacant share cap.
  let budget = closureBudget(finished.commercial + finished.industrial);
  const room = {
    commercial: vacantCap(finished.commercial) - vacantByZone.commercial,
    industrial: vacantCap(finished.industrial) - vacantByZone.industrial,
  };
  if (budget > 0 && closeCandidates.length > 0 && (room.commercial > 0 || room.industrial > 0)) {
    // Worst-off first: how far each sits below its closing score (stable, so ties keep the walk order).
    const list = closeCandidates.slice();
    list.sort(
      (a, b) => a.des.score - businessCloseScore(a.curTier) - (b.des.score - businessCloseScore(b.curTier))
    );
    for (const item of list) {
      if (budget <= 0) break;
      const zone = item.tile.zone;
      if (zone !== 'commercial' && zone !== 'industrial') continue;
      if (room[zone] <= 0) continue;
      if (hashedRoll(item.tile.x, item.tile.y, tick, 1) >= CLOSURE_CHANCE) continue;
      setVacancy(ctx, item.tile, tick);
      room[zone]--;
      budget--;
    }
  }

  const year = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
  const replaced = { commercial: 0, industrial: 0 };
  for (const v of vacantCandidates) {
    const t = v.tile;
    if (!vacantLongEnough(t, tick)) continue;
    if (v.des.score >= businessReopenScore(v.curTier)) {
      // The lot is worth running again as it was.
      const ox = t.multiTileOrigin?.x ?? t.x;
      const oy = t.multiTileOrigin?.y ?? t.y;
      const { w, h } = getMultiTileSize(t);
      setVacancy(ctx, t, undefined);
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const cell = ctx.tiles[oy + dy]?.[ox + dx];
          if (cell) cell.builtYear = year;
        }
      }
      continue;
    }
    const zone = t.zone;
    if (zone !== 'commercial' && zone !== 'industrial') continue;
    // Built-in skyscraper protection: a closed large skyscraper stays standing waiting to reopen rather than being
    // demolished into 1x1 shops, unless desirability has truly collapsed or severe blight took hold.
    if (
      isProtectedSkyscraper(t) &&
      v.des.score >= declineScoreThreshold(3) &&
      (t.blightLevel ?? 0) < SKYSCRAPER_BLIGHT_COLLAPSE_THRESHOLD
    ) {
      continue;
    }
    if (replaced[zone] >= Math.max(1, closureBudget(finished[zone]))) continue;
    const industryWants = zone === 'industrial' && Boolean(needs && (needs.granaries > 0 || needs.warehouses > 0 || needs.goodsMakers > 0));
    if (demand[zone] < VACANT_REPLACEMENT_DEMAND && !industryWants) continue;
    // Never grow through vacancy (the upgrade pass does that); build what the lot can keep open.
    const tier = (v.allowedTier < v.curTier ? v.allowedTier : v.curTier) as ZoneDensity;
    if (v.des.score < businessReopenScore(tier)) continue;
    let next: StructureType | null = null;
    for (let attempt = 0; attempt < 4 && next === null; attempt++) {
      let k = 0;
      const draw = (): number => hashedRoll(t.x, t.y, tick, 17 + attempt * 7 + k++);
      const trial = needs ? { ...needs } : undefined;
      const pick = pickArchetypeForZone(ctx, t, zone, tier, v.des, trial, draw);
      if (pick === t.structure || getFixedMultiTileDims(pick) !== null) continue;
      if (zone === 'commercial' && getStructureZoneCategory(pick) !== 'commercial') continue;
      next = pick;
      if (needs && trial) {
        needs.granaries = trial.granaries;
        needs.warehouses = trial.warehouses;
        needs.goodsMakers = trial.goodsMakers;
      }
    }
    if (next !== null && rebuildClosedLot(ctx, civ, t, next)) replaced[zone]++;
  }
}

/** Replaces a closed building with a fresh 1x1 `next` (the old footprint breaks into single lots). False if it may not be touched. */
function rebuildClosedLot(ctx: WorldContext, civ: Civilization, t: Tile, next: StructureType): boolean {
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const { w, h } = getMultiTileSize(t);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cell = ctx.tiles[oy + dy]?.[ox + dx];
      if (!cell || cell.ownerCivId !== civ.id || !canRedevelopTile(ctx, cell) || cell.onFire > 0 || cell.plagueTimer > 0) {
        return false;
      }
    }
  }
  const maxHp = Math.round(STRUCTURE_DEFS[next].maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35));
  const year = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
  const replaceProgress = initialConstructionProgress('zone_replace', next, Boolean(ctx.infiniteMana));
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cell = ctx.tiles[oy + dy]?.[ox + dx];
      if (!cell) continue;
      cell.structure = next;
      cell.structureEra = Math.max(cell.structureEra, civ.era) as EraId;
      cell.level = 1;
      cell.maxHp = maxHp;
      cell.hp = maxHp;
      cell.buildProgress = replaceProgress;
      cell.builtYear = year;
      cell.blightLevel = 0;
      cell.vacantSince = undefined;
      cell.multiTileOrigin = null;
      cell.multiTileSize = null;
      cell.buildingRot = undefined;
      ctx.markTileDirty?.(ox + dx, oy + dy);
    }
  }
  ctx.spawnEffect({
    type: 'spark',
    x: ox + w * 0.5,
    y: oy + h * 0.5,
    timer: 0.55,
    maxTimer: 0.55,
    color: '#a3e635',
  });
  return true;
}

/** Tier a new (or rezoned) lot builds: a seeded softmax over the per-tier net demand, never above `allowed`. */
function pickNewLotTier(ctx: WorldContext, t: Tile, td: LotTierDemand | undefined, allowed: ZoneDensity): ZoneDensity {
  if (!td || allowed <= 1) return allowed;
  return chooseTierByDemand(tileTierRoll(t.x, t.y, ctx.totalTicks), td.nets, allowed);
}

/**
 * A roll in [0, 1) for a lot's tier choice, hashed from its position and the tick instead of drawn from `ctx.rng`,
 * so the choice is reproducible and does not shift the random stream every other system (raids, incidents) draws from.
 */
function tileTierRoll(x: number, y: number, tick: number): number {
  let h = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 1, 0x85ebca6b) ^ Math.imul((tick | 0) + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Tier to offer an existing building next: one step up only when the next tier clearly beats it. */
function existingLotTier(td: LotTierDemand | undefined, cur: ZoneDensity, allowed: ZoneDensity): ZoneDensity {
  if (!td || cur >= allowed) return allowed;
  return upgradeTarget(td.nets, cur, allowed);
}

function densityPressureOf(td: LotTierDemand, cur: ZoneDensity): number {
  return cur <= 1 ? 0 : Math.max(0, td.nets[cur - 2] - td.nets[cur - 1]);
}

/** Minimum city-wide zone demand required before an existing normal building upgrades within the same zone. */
export const ZONE_UPGRADE_MIN_DEMAND = 55;
/** Minimum city-wide zone demand required before a mid-rise building upgrades into a tier-III tower/skyscraper. */
export const SKYSCRAPER_UPGRADE_MIN_DEMAND = 58;
/** Minimum demand for explicitly player-rezoned lots (different zone category) to convert. */
export const REZONE_CONVERSION_MIN_DEMAND = 25;
/** World ticks between organic same-zone redevelopment passes (4 ticks ≈ 5.4 s at 1x) to prevent rapid churn. */
export const ORGANIC_REDEV_INTERVAL_TICKS = 4;
/** Severe blight level at which even a closed protected skyscraper may be torn down and replaced. */
export const SKYSCRAPER_BLIGHT_COLLAPSE_THRESHOLD = 65;

/**
 * True for large tier-III skyscrapers (office towers, residential towers, and multi-tile tier-III towers)
 * that receive built-in protection against automatic replacement unless desirability collapses or disaster strikes.
 */
export function isProtectedSkyscraper(t: Pick<Tile, 'structure' | 'multiTileSize'>): boolean {
  if (getStructureDensityTier(t.structure) < 3) return false;
  const area = (t.multiTileSize?.w ?? 1) * (t.multiTileSize?.h ?? 1);
  return area > 1 || t.structure === 'office_tower' || t.structure === 'apartment';
}

/** Per-tick chance that the worst-off declining building in a civ actually steps down. */
export const MARKET_DECLINE_CHANCE = 0.035;
/** Faster decline chance when desirability has catastrophically collapsed (< DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR). */
export const MARKET_CATASTROPHIC_DECLINE_CHANCE = 0.08;

/** Replaces a building with a one-tier-smaller one of the same zone. Returns false when it may not be touched. */
function declineBuilding(
  ctx: WorldContext,
  civ: Civilization,
  t: Tile,
  curTier: ZoneDensity,
  des: Desirability
): boolean {
  // A business that closed earlier this tick waits out its vacancy; it is not also shrunk.
  if (t.zone === 'none' || curTier <= 1 || t.historic || t.vacantSince !== undefined) return false;
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const { w: mw, h: mh } = getMultiTileSize(t);
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const cell = ctx.tiles[oy + dy]?.[ox + dx];
      if (!cell || cell.ownerCivId !== civ.id || !canRedevelopTile(ctx, cell) || cell.onFire > 0 || cell.plagueTimer > 0) {
        return false;
      }
    }
  }
  const lowerTier = (curTier - 1) as ZoneDensity;
  let nextStruct = pickArchetypeForZone(ctx, t, t.zone, lowerTier, des);
  // A declining zoned lot must stay inside its zone category (except district-native agri_food farms / tech_office business parks)
  // so it never steps down into an unzoned nightlife venue that drops the zone's building tally above VACANT_SHARE_CAP.
  const decSpec = getDistrictForTile(ctx, t)?.specialization ?? 'general';
  const validDeclineStruct =
    getStructureZoneCategory(nextStruct) === t.zone ||
    (decSpec === 'agri_food' && t.zone === 'industrial' && nextStruct === 'farm') ||
    (decSpec === 'tech_office' && t.zone === 'industrial' && nextStruct === 'business_park');
  if (!validDeclineStruct || getFixedMultiTileDims(nextStruct) !== null || nextStruct === t.structure) {
    nextStruct =
      t.zone === 'commercial'
        ? lowerTier === 2
          ? 'bank'
          : 'market'
        : t.zone === 'industrial'
          ? lowerTier === 2
            ? 'warehouse'
            : 'workshop'
          : lowerTier === 2
            ? 'townhouse'
            : 'house';
  }
  if (nextStruct === t.structure) return false;
  const nextMaxHp = Math.round(STRUCTURE_DEFS[nextStruct].maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35));
  const year = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
  // The old footprint breaks up into 1x1 lots of the smaller building; later ticks may merge them again.
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const cell = ctx.tiles[oy + dy]?.[ox + dx];
      if (!cell) continue;
      cell.structure = nextStruct;
      cell.level = 1;
      cell.maxHp = nextMaxHp;
      cell.hp = nextMaxHp;
      cell.buildProgress = 100;
      cell.builtYear = year;
      cell.multiTileOrigin = null;
      cell.multiTileSize = null;
      cell.buildingRot = undefined;
      ctx.markTileDirty?.(ox + dx, oy + dy);
    }
  }
  ctx.spawnEffect({
    type: 'spark',
    x: ox + mw * 0.5,
    y: oy + mh * 0.5,
    timer: 0.55,
    maxTimer: 0.55,
    color: '#f97316',
  });
  return true;
}

/**
 * Per-tile owner as `recalculateTerritories` read it in its first pass: -1 for null, the id for an integer id in
 * 0..32767, and TERR_OWNER_UNKNOWN for anything else (undefined, negative, fractional), which makes the second pass
 * re-read the tile instead of trusting the copy.
 */
const TERR_TILE_OWNER_BUF = new Int32Array(MAP_SIZE * MAP_SIZE);
const TERR_OWNER_UNKNOWN = -0x40000000;
const TOTAL_TERR_TILES = MAP_SIZE * MAP_SIZE;

/** Test hook: replaces recalculateTerritories everywhere (an equivalence test runs the sim on the old version). */
let territoryRecalcOverride: ((ctx: WorldContext) => void) | null = null;
export function setTerritoryRecalcOverride(fn: ((ctx: WorldContext) => void) | null): void {
  territoryRecalcOverride = fn;
}

/**
 * Gives every unclaimed tile (no building / zone of a living owner) the owner of the nearest claiming tile.
 *
 * Cost: on the showcase city this was ~6.6 ms per call, almost all of it two whole-map loops of slow (megamorphic)
 * tile reads; only a few hundred tiles claim land. The first loop now also copies each tile's owner into a typed
 * array, and the second loop compares that copy with the computed owner and only touches the tiles where they
 * differ, re-checking each of them with the original tests on the live tile. That is exact: nothing between the two
 * loops writes a tile, and the second loop only writes the tile it is on (excavateRuinsTile touches that tile and the
 * civ), so a tile whose copied owner equals the computed one would have been skipped by the original loop too.
 * `territoryRecalcEquivalence.test.ts` checks this against the original two-loop version.
 */
export function recalculateTerritories(ctx: WorldContext): void {
  if (territoryRecalcOverride) {
    territoryRecalcOverride(ctx);
    return;
  }
  const bestDist = TERR_DIST_BUF.fill(999);
  const ownerMap = TERR_OWNER_BUF.fill(-1);
  const tileOwner = TERR_TILE_OWNER_BUF;
  const tiles = ctx.tiles;
  const deadCivIds = new Set<number>();
  for (let i = 0; i < ctx.civs.length; i++) {
    if (!ctx.civs[i].isAlive && ctx.civs[i].id !== ctx.chosenCivId) {
      deadCivIds.add(ctx.civs[i].id);
    }
  }

  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    const rowBase = y * MAP_SIZE;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const tileOwnerId = t.ownerCivId;
      // Nobody's pass would ever clear a camp on unowned land (older saves can hold some).
      if (tileOwnerId === null && t.hasEncampment) {
        t.hasEncampment = undefined;
        ctx.markTileDirty?.(x, y);
      }
      tileOwner[rowBase + x] =
        tileOwnerId === null
          ? -1
          : (tileOwnerId & 0x7fff) === tileOwnerId
            ? tileOwnerId
            : TERR_OWNER_UNKNOWN;
      // A Viaduct Station is a marker, not a building, but it claims land like a train station so it never drops out
      // of the rail network when it stands between stations (see isViaductStation).
      const halt = t.viaductHalt === true;
      const isArchPark = t.structure === 'ruins' && t.ruinKind === 'archaeological_park';
      const hasBuilding = (t.structure !== 'none' && (t.structure !== 'ruins' || isArchPark)) || halt;
      const hasZone = t.zone !== 'none';
      if ((!hasBuilding && !hasZone) || tileOwnerId === null || deadCivIds.has(tileOwnerId)) {
        continue;
      }
      const rad = hasBuilding
        ? Math.max(
            isArchPark ? 2 : t.structure !== 'none' && t.structure !== 'ruins' ? getStructureDefSafe(t.structure).territoryRadius : 0,
            halt ? STRUCTURE_DEFS.train_station.territoryRadius : 0
          )
        : 2;
      if (rad <= 0) continue;

      const kernel = getTerrKernel(rad);
      const kLen = kernel.len;
      const kDx = kernel.dx;
      const kDy = kernel.dy;
      const kDist = kernel.dist;
      const ownerId = tileOwnerId;
      const seaMaxD = t.structure === 'sea_fort' ? 3.5 : 1.5;

      for (let i = 0; i < kLen; i++) {
        const nx = x + kDx[i];
        const ny = y + kDy[i];
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        const d = kDist[i];
        const nt = tiles[ny][nx];
        if (nt.elevation === 0 && d > seaMaxD) continue;
        const nIdx = ny * MAP_SIZE + nx;
        if (d < bestDist[nIdx]) {
          bestDist[nIdx] = d;
          ownerMap[nIdx] = ownerId;
        }
      }
    }
  }

  for (let idx = 0; idx < TOTAL_TERR_TILES; idx++) {
    // Same owner as computed: the original loop would skip this tile (claiming or not), so do not read it again
    if (tileOwner[idx] === ownerMap[idx]) continue;
    const y = (idx / MAP_SIZE) | 0;
    const x = idx - y * MAP_SIZE;
    const t = tiles[y][x];
    if (
      ((t.structure !== 'none' && (t.structure !== 'ruins' || t.ruinKind === 'archaeological_park')) || t.zone !== 'none' || t.viaductHalt === true) &&
      t.ownerCivId !== null &&
      !deadCivIds.has(t.ownerCivId)
    ) {
      continue;
    }
    const o = ownerMap[idx];
    const nextOwner = o === -1 ? null : o;
    if (t.ownerCivId !== nextOwner) {
      t.ownerCivId = nextOwner;
      t.hasEncampment = undefined; // tents do not stay on land that changes hands
      if (nextOwner === null && t.zone !== 'none') {
        t.zone = 'none';
        t.zoneDensity = 1;
      }
      // AI civs auto-excavate newly claimed ruins for relic swap diversity; players actively choose Fund Dig vs Preserve Park.
      if (t.structure === 'ruins' && !t.excavated && nextOwner !== null && nextOwner !== ctx.chosenCivId) {
        const claimCiv = ctx.getCiv(nextOwner);
        if (claimCiv) excavateRuinsTile(ctx, claimCiv, t);
      }
      ctx.markTileDirty?.(x, y);
    }
  }
}

function hasNearbyTile(
  tiles: Tile[][],
  ox: number,
  oy: number,
  radius: number,
  pred: (t: Tile) => boolean
): boolean {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > radius * radius + 0.3) continue;
      const nx = ox + dx;
      const ny = oy + dy;
      if (!inBounds(nx, ny)) continue;
      if (pred(tiles[ny][nx])) return true;
    }
  }
  return false;
}

/**
 * Age II spans what used to be two ages. A Kingdoms civ past this population builds like the old later one
 * (apartments, factories, emporia); before it, townhouses, warehouses and markets.
 */
export const LATE_KINGDOMS_POP = 22;

/** True from Age III, or in Age II once the city has grown past LATE_KINGDOMS_POP. */
export function isLateKingdoms(civ: Pick<Civilization, 'era' | 'population'>): boolean {
  return civ.era >= 3 || (civ.era === 2 && civ.population >= LATE_KINGDOMS_POP);
}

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

function touchesNavigableWater(ctx: WorldContext, x: number, y: number): boolean {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (inBounds(x + dx, y + dy) && isNavigableWater(ctx.tiles[y + dy][x + dx])) return true;
  }
  return false;
}

function touchesHighway(ctx: WorldContext, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && inBounds(x + dx, y + dy) && isHighwayTile(ctx.tiles[y + dy][x + dx])) return true;
    }
  }
  return false;
}

/** Every cell of a w x h footprint (origin top-left) is empty, level, buildable, off any coal seam or oil field and this civ's or unclaimed. */
function footprintFree(ctx: WorldContext, civ: Civilization, x: number, y: number, w: number, h: number, elevation: number): boolean {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      if (!inBounds(x + dx, y + dy)) return false;
      const c = ctx.tiles[y + dy][x + dx];
      if (c.structure !== 'none' || c.elevatedDeck || c.elevation !== elevation || c.terrain === 'lava') return false;
      if (isReservedDeposit(c)) return false;
      if (c.ownerCivId !== null && c.ownerCivId !== civ.id) return false;
    }
  }
  return true;
}

/**
 * Stamp an AI build at `site` (the origin, top-left, for multi-tile footprints) and link it to the street network.
 * Fixed-footprint landmarks (museum, cathedral: 2x2) fill every cell, like the player's decree. Does not charge.
 * `opts.rot` forces the footprint rotation of a 2x1 / 3x2 piece (1 = turned, so 1x2 / 2x3); `opts.link: false` skips
 * the street link (boardwalks, piers and berths rest against their own reserve or waterfront instead).
 */
export function placeAiStructure(
  ctx: WorldContext,
  civ: Civilization,
  site: Tile,
  kind: StructureType,
  opts?: { rot?: 0 | 1 | 2 | 3; link?: boolean }
): void {
  const def = getStructureDefSafe(kind);
  const placedRot: (0 | 1 | 2 | 3) | undefined =
    opts?.rot ??
    (kind === 'cruise_terminal'
      ? resolveBuildingPlacementRot(ctx.tiles, 'cruise_terminal', site.x, site.y, 1, 1, null)
      : kind === 'regional_airport' || kind === 'international_airport' || kind === 'tour_bus_depot'
        ? 0
        : undefined);
  const dims = getAiDefaultMultiTileDims(kind, placedRot) ?? { w: 1, h: 1 };
  const multi = dims.w * dims.h > 1;
  const hp = Math.round(def.maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35) * (1 + (dims.w * dims.h - 1) * 0.35));
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const cell = ctx.tiles[site.y + dy][site.x + dx];
      if (multi && cell.terrain === 'forest') cell.terrain = 'grass';
      cell.ownerCivId = civ.id;
      cell.structure = kind;
      clearCemeteryRecords(cell);
      cell.structureEra = civ.era;
      cell.level = 1;
      cell.maxHp = hp;
      cell.hp = cell.maxHp;
      cell.buildProgress = kind === 'park' ? 100 : 15;
      if (kind === 'metro_station') {
        cell.subwayTunnel = true;
        maybeDiscoverTunnelArtifact(ctx, civ, cell, 'subway');
      }
      // Site pickers keep clear of coal seams, oil fields, and fish shoals; this is the backstop: a deposit is never erased.
      if (!isReservedDeposit(cell) && !isFishShoal(cell)) {
        cell.resourceNode = 'none';
        cell.resourceAmount = 0;
      }
      cell.multiTileOrigin = multi ? { x: site.x, y: site.y } : null;
      cell.multiTileSize = multi ? { ...dims } : null;
      cell.buildingRot = placedRot;
      ctx.markTileDirty?.(cell.x, cell.y);
    }
  }
  if (opts?.link !== false) connectSiteToRoadNetwork(ctx, civ, site);
}

/**
 * Per-call memo for findBuildSiteForCiv. The towns' search squares overlap, so each tile's anchor-independent
 * checks and score are worked out once per call (stamped, so the buffers never need clearing). The result and the
 * RNG draws are the same as scoring every (town, tile) pair from scratch.
 */
const SITE_STAMP = new Uint32Array(MAP_SIZE * MAP_SIZE);
const SITE_SHARED = new Float64Array(MAP_SIZE * MAP_SIZE);
let siteStampCounter = 0;
// Same-call memo for hasRoadNearby(..., 3): each tile's street test, and each column's 7-row window of it
const ROAD_STAMP = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ROAD_FLAG = new Uint8Array(MAP_SIZE * MAP_SIZE);
const ROAD_COL_STAMP = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ROAD_COL_ANY = new Uint8Array(MAP_SIZE * MAP_SIZE);

/** hasRoadNearby(ctx, x, y, 3), answered from the per-call memo. The map does not change during a site search. */
function hasRoadNearby3Memo(ctx: WorldContext, x: number, y: number, stamp: number): boolean {
  const yLo = y >= 3 ? y - 3 : 0;
  const yHi = y + 3 < MAP_SIZE ? y + 3 : MAP_SIZE - 1;
  const xLo = x >= 3 ? x - 3 : 0;
  const xHi = x + 3 < MAP_SIZE ? x + 3 : MAP_SIZE - 1;
  const tiles = ctx.tiles;
  for (let nx = xLo; nx <= xHi; nx++) {
    const cIdx = y * MAP_SIZE + nx;
    if (ROAD_COL_STAMP[cIdx] !== stamp) {
      let any = 0;
      for (let ny = yLo; ny <= yHi; ny++) {
        const idx = ny * MAP_SIZE + nx;
        if (ROAD_STAMP[idx] !== stamp) {
          const t = tiles[ny][nx];
          ROAD_FLAG[idx] =
            isRoadPassable(t) ||
            t.structure === 'town_hall' ||
            t.structure === 'pedestrian_street' ||
            t.structure === 'transit_depot' ||
            t.structure === 'metro_station'
              ? 1
              : 0;
          ROAD_STAMP[idx] = stamp;
        }
        if (ROAD_FLAG[idx] === 1) {
          any = 1;
          break;
        }
      }
      ROAD_COL_ANY[cIdx] = any;
      ROAD_COL_STAMP[cIdx] = stamp;
    }
    if (ROAD_COL_ANY[cIdx] === 1) return true;
  }
  return false;
}

/** The anchor-independent part of a site's score for `kind`, or -Infinity when the tile cannot take it. */
function siteSharedScore(
  ctx: WorldContext,
  civ: Civilization,
  kind: StructureType,
  x: number,
  y: number,
  anchors: readonly { x: number; y: number }[],
  /** The kind needs a street and the capital has streets: the site must be within 3 tiles of one. */
  nearStreets: boolean,
  stamp: number
): number {
  const t = ctx.tiles[y][x];
  // Never build under an elevated deck (El-Hwy / el-rail)
  if (t.structure !== 'none' || t.elevatedDeck || t.elevation === 0 || t.elevation >= 3 || t.terrain === 'lava') {
    return -Infinity;
  }
  if (t.ownerCivId !== null && t.ownerCivId !== civ.id) return -Infinity;
  if (kind === 'town_hall') {
    if (t.ownerCivId !== null) return -Infinity;
    let minHallDist = Infinity;
    for (const c of anchors) minHallDist = Math.min(minHallDist, Math.hypot(c.x - x, c.y - y));
    if (minHallDist < 8) return -Infinity;
  }

  const tiles = ctx.tiles;
  const nearWater =
    (x + 1 < MAP_SIZE && tiles[y][x + 1].elevation === 0) ||
    (x > 0 && tiles[y][x - 1].elevation === 0) ||
    (y + 1 < MAP_SIZE && tiles[y + 1][x].elevation === 0) ||
    (y > 0 && tiles[y - 1][x].elevation === 0);

  if ((kind === 'dock' || isFishingWharf(kind)) && !nearWater) return -Infinity;
  if (isFishingWharf(kind)) {
    if (t.elevation !== 1) return -Infinity;
    let hasShoalWater = false;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const wn = tiles[y + dy]?.[x + dx];
      if (wn && isNavigableWater(wn) && shoalsInReach(ctx, wn.x, wn.y, FISHING_WHARF_REACH)) {
        hasShoalWater = true;
        break;
      }
    }
    if (!hasShoalWater) return -Infinity;
  }
  if (isCannery(kind)) {
    if (t.elevation !== 1 && t.elevation !== 2) return -Infinity;
    const nearHub = hasNearbyTile(
      ctx.tiles,
      x,
      y,
      CANNERY_SUPPLY_RANGE,
      (n) => n.ownerCivId === civ.id && n.buildProgress >= 100 && (isFishingWharf(n.structure) || n.structure === 'dock')
    );
    if (!nearHub) return -Infinity;
  }
  if (kind === 'beach_resort' && !nearWater && t.terrain !== 'sand') return -Infinity;
  if (kind === 'cruise_terminal') {
    if (t.elevation !== 1) return -Infinity;
    const cRot = resolveBuildingPlacementRot(tiles, 'cruise_terminal', x, y, 1, 1, null);
    const cDims = getFixedMultiTileDims('cruise_terminal', cRot) ?? { w: 3, h: 2 };
    if (!footprintFree(ctx, civ, x, y, cDims.w, cDims.h, 1)) return -Infinity;
    let touchesNav = false;
    for (let dy = -1; dy <= cDims.h && !touchesNav; dy++) {
      for (let dx = -1; dx <= cDims.w && !touchesNav; dx++) {
        if (dx >= 0 && dx < cDims.w && dy >= 0 && dy < cDims.h) continue;
        if ((dx === -1 || dx === cDims.w) && (dy === -1 || dy === cDims.h)) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (inBounds(nx, ny) && isNavigableWater(tiles[ny][nx])) touchesNav = true;
      }
    }
    if (!touchesNav) return -Infinity;
  }
  const fixedDims = kind === 'cruise_terminal' ? null : getAiDefaultMultiTileDims(kind);
  if (needsWaterIntake(kind) && !touchesIntakeWater(tiles, x, y, fixedDims?.w ?? 1, fixedDims?.h ?? 1)) return -Infinity; // pumps / outfalls
  // Same placement rules as the player's decrees (engine.ts canPlaceDecreeAt / canPlaceMultiTileAt)
  if (kind === 'lighthouse' && !touchesNavigableWater(ctx, x, y)) return -Infinity;
  if (kind === 'service_plaza' && !touchesHighway(ctx, x, y)) return -Infinity;
  if (fixedDims && !footprintFree(ctx, civ, x, y, fixedDims.w, fixedDims.h, t.elevation)) return -Infinity;
  // Same rules as the Mill / Mine decree (mineSites.ts): a mine needs a real stone or gold-ore deposit, coal_mine needs
  // a coal seam, oil_derrick needs an oil field, and no other AI site lands on a reserved deposit.
  if (kind === 'mine' && !hasStoneDeposit(t)) return -Infinity;
  if (kind === 'coal_mine' && !isCoalSeam(t)) return -Infinity;
  if (kind === 'oil_derrick' && !isOilField(t)) return -Infinity;
  if (isReservedDeposit(t) && kind !== 'coal_mine' && kind !== 'oil_derrick') return -Infinity;
  if (kind === 'hunting_lodge') {
    if (t.elevation !== 1) return -Infinity;
    const hab = habitatCount(ctx, x, y);
    if (hab < HABITAT_PER_DEER * 2) return -Infinity;
  }
  const orthoBldgs = countOrthogonalBuildings(ctx, x, y);
  if (orthoBldgs >= 3 && kind !== 'town_hall' && kind !== 'dock' && !isFishingWharf(kind) && kind !== 'lighthouse') return -Infinity;
  // Prefer keeping urban AI builds within 3 tiles of streets/anchors when streets exist
  if (nearStreets && !hasRoadNearby3Memo(ctx, x, y, stamp)) return -Infinity;

  let score = -orthoBldgs * 8;
  if (t.ownerCivId === civ.id) score += 6;
  if (kind === 'farm' && (t.terrain === 'fertile' || t.fertility > 70)) score += 10;
  if (kind === 'lumber_camp' && t.terrain === 'forest') score += 12;
  if (kind === 'coal_mine' || kind === 'oil_derrick') score += 18;
  if (kind === 'hunting_lodge') score += Math.min(20, Math.round(habitatCount(ctx, x, y) * 0.15));
  if (isFishingWharf(kind)) score += 24;
  if (isCannery(kind)) {
    if (hasNearbyTile(ctx.tiles, x, y, 10, (n) => n.ownerCivId === civ.id && isFishingWharf(n.structure))) {
      score += 20;
    } else if (hasNearbyTile(ctx.tiles, x, y, 12, (n) => n.ownerCivId === civ.id && n.structure === 'dock')) {
      score += 12;
    }
  }
  if (kind === 'wind_turbine' && t.elevation >= 2) score += 12;
  if (kind === 'refinery' && hasNearbyTile(ctx.tiles, x, y, 6, (n) => n.structure === 'oil_derrick' || isOilField(n))) {
    score += 15;
  }
  if (kind === 'dock') {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const wn = tiles[y + dy]?.[x + dx];
      if (wn && isNavigableWater(wn) && shoalsInReach(ctx, wn.x, wn.y)) {
        score += 18;
        break;
      }
    }
  }
  if (kind === 'house' && t.terrain !== 'forest') score += 4;
  if (kind === 'aqueduct') {
    if (nearWater || hasNearbyTile(ctx.tiles, x, y, 2.5, (n) => n.structure === 'house' || n.structure === 'farm')) {
      score += 9;
    }
    if (hasRoadNearby(ctx, x, y, 1)) score += 10;
    if (hasNearbyTile(ctx.tiles, x, y, 4, (n) => n.missingUtility === 'water')) score += 10;
  }
  if (kind === 'granary' && hasNearbyTile(ctx.tiles, x, y, 3, (n) => n.structure === 'farm')) score += 11;
  if (kind === 'hospital' && hasNearbyTile(ctx.tiles, x, y, 3, (n) => n.structure === 'house')) score += 10;
  if ((kind === 'cemetery' || kind === 'homeless_shelter') && hasNearbyTile(ctx.tiles, x, y, 4, (n) => n.structure === 'house' || n.structure === 'apartment')) score += 9;
  if (kind === 'crematorium' && hasRoadNearby(ctx, x, y, 1)) score += 7;
  if (
    kind === 'park' &&
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      3,
      (n) =>
        n.structure === 'house' ||
        n.structure === 'townhouse' ||
        n.structure === 'apartment' ||
        n.structure === 'factory'
    )
  ) {
    score += 12 + Math.min(12, Math.round((t.pollution ?? 0) * 0.25));
  }
  if (kind === 'power_plant') {
    if (hasNearbyTile(ctx.tiles, x, y, 1.5, (n) => n.structure === 'house' || n.structure === 'villa')) {
      score -= 8;
    }
    if (hasNearbyTile(ctx.tiles, x, y, 2.2, (n) => n.structure === 'road' || n.structure === 'workshop' || n.structure === 'factory')) {
      score += 14;
    }
  }
  // Lighthouses guard the harbour; plazas want the busiest stretch of motorway
  if (kind === 'lighthouse' && hasNearbyTile(ctx.tiles, x, y, 4, (n) => n.structure === 'dock' || n.structure === 'ferry_terminal' || n.structure === 'cargo_seaport')) score += 12;
  if (kind === 'service_plaza') score += servicePlazaGoldAt(ctx.tiles, x, y) * 4;
  // Encourage road frontage with breathing room
  if (
    inBounds(x + 1, y) && ctx.tiles[y][x + 1].structure === 'road' ||
    inBounds(x - 1, y) && ctx.tiles[y][x - 1].structure === 'road' ||
    inBounds(x, y + 1) && ctx.tiles[y + 1][x].structure === 'road' ||
    inBounds(x, y - 1) && ctx.tiles[y - 1][x].structure === 'road'
  ) {
    score += 14;
  }
  return score;
}

export function findBuildSiteForCiv(
  ctx: WorldContext,
  civ: Civilization,
  kind: StructureType
): Tile | null {
  const anchors = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
  if (anchors.length === 0) return null;

  let best: Tile | null = null;
  let bestScore = -Infinity;
  const radius = kind === 'town_hall' ? 22 : 17;
  // Landmarks sit near the centre
  const landmark =
    kind === 'museum' ||
    kind === 'art_museum' ||
    kind === 'natural_history_museum' ||
    kind === 'cathedral' ||
    kind === 'observation_tower' ||
    kind === 'grand_hotel';
  const nearStreets =
    requiresRoadConnection(kind) && !!civ.capital && hasRoadNearby(ctx, civ.capital.x, civ.capital.y, 4);
  siteStampCounter = (siteStampCounter + 1) >>> 0;
  if (siteStampCounter === 0) {
    SITE_STAMP.fill(0);
    ROAD_STAMP.fill(0);
    ROAD_COL_STAMP.fill(0);
    siteStampCounter = 1;
  }
  const stamp = siteStampCounter;

  for (const anchor of anchors) {
    const cx = anchor.x;
    const cy = anchor.y;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (!inBounds(x, y)) continue;
        const idx = y * MAP_SIZE + x;
        let shared: number;
        if (SITE_STAMP[idx] === stamp) {
          shared = SITE_SHARED[idx];
        } else {
          shared = siteSharedScore(ctx, civ, kind, x, y, anchors, nearStreets, stamp);
          SITE_STAMP[idx] = stamp;
          SITE_SHARED[idx] = shared;
        }
        if (shared === -Infinity) continue;
        const d = Math.hypot(dx, dy);
        if (d < 1.2) continue;

        let score = (kind === 'town_hall' ? 26 - Math.abs(d - 13) * 1.1 : 20 - Math.abs(d - 5.5) * 0.9) + shared;
        if ((kind === 'airdock' || kind === 'regional_airport' || kind === 'international_airport') && d >= 3) score += 7;
        if (landmark && d <= 9) score += 8;
        score += ctx.rng() * 3;

        if (score > bestScore) {
          bestScore = score;
          best = ctx.tiles[y][x];
        }
      }
    }
  }
  return best;
}

const UPGRADABLE_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'house',
  'townhouse',
  'villa',
  'apartment',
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

export interface CivStructureCounts {
  halls: number;
  houses: number;
  townhouses: number;
  villas: number;
  apartments: number;
  farms: number;
  farmLevels: number;
  mills: number;
  mines: number;
  /** Finished Coal Mines (not counted in `mines`: they dig coal, not stone). */
  coalMines: number;
  /**
   * The seam tiles of the Coal Mines that are finished and still have coal under them, so the economy reads the
   * seams without another map scan. Live tile objects: only the real income step may change them.
   */
  coalSeams: Tile[];
  /** Finished Oil Derricks (a derrick pumps oil, not stone). [feat-resource-deposits-oil] */
  oilDerricks: number;
  /** The field tiles of the finished Oil Derricks that still have oil under them. Live tile objects: only the real income step may change them. */
  oilFields: Tile[];
  /** Finished Oil Refineries. One is enough for the better oil price; a second adds nothing. [feat-resource-deposits-oil] */
  refineries: number;
  /** Finished Grid Battery Parks (clean-tech scenarios). */
  batteryParks: number;
  /**
   * Finished Hunting Lodges. Counted at 100% only, like a derrick, so a lodge still going up does nothing yet.
   * [feat-resource-deposits-fish-game]
   */
  huntingLodges: number;
  /**
   * The tiles of those finished lodges. Live tile objects: the herd step (hunting.ts) reads this list instead of the map,
   * and checks each lodge again before it acts. [feat-resource-deposits-fish-game]
   */
  huntingLodgeTiles: Tile[];
  /** Finished dedicated Fishing Wharves (Phase 4). */
  fishingWharves: number;
  fishingWharfTiles: Tile[];
  /** Finished Seafood Canneries (Phase 4). */
  canneries: number;
  canneryTiles: Tile[];
  workshops: number;
  warehouses: number;
  factories: number;
  shrines: number;
  markets: number;
  taverns: number;
  banks: number;
  emporiums: number;
  offices: number;
  marketLevels: number;
  docks: number;
  barracks: number;
  towers: number;
  citadels: number;
  seaForts: number;
  wonders: number;
  academies: number;
  libraries: number;
  libraryYieldDelta: number;
  campusDorms: number;
  scienceHalls: number;
  scienceHallYieldDelta: number;
  lectureHalls: number;
  lectureHallYieldDelta: number;
  campusQuads: number;
  campusFields: number;
  campusChapels: number;
  campusDistrictLoreBonus: number;
  schools: number;
  highSchools: number;
  universities: number;
  forges: number;
  theaters: number;
  sanctums: number;
  walls: number;
  granaries: number;
  hospitals: number;
  cemeteries: number;
  /** Cemeteries that still take burials: not a memorial park and not full. */
  openCemeteries: number;
  crematoria: number;
  homelessShelters: number;
  aqueducts: number;
  airports: number;
  parks: number;
  powerPlants: number;
  transitDepots: number;
  metroStations: number;
  trainStations: number;
  fireStations: number;
  policeStations: number;
  recyclingCenters: number;
  stadiums: number;
  operaHouses: number;
  biodomes: number;
  manors: number;
  grandCentrals: number;
  stockExchanges: number;
  spaceports: number;
  ferryTerminals: number;
  cargoSeaports: number;
  canals: number;
  drawbridges: number;
  megaWonders: number;
  hasSolarColossus: boolean;
  hasPoseidonHarbor: boolean;
  hasTitanFoundry: boolean;
  hasWorldTree: boolean;
  plazaComGoldBonus: number;
  forestryWoodBonus: number;
  miningStoneBonus: number;
  agriFoodBonus: number;
  techBonus: number;
  tourismGoldBonus: number;
  courthouses: number;
  postOffices: number;
  museums: number;
  /** Indoor arenas (also counted in `stadiums`), grand art galleries and natural history museums (also counted in `museums`). */
  arenas: number;
  artMuseums: number;
  natureMuseums: number;
  /** Powered or not, completed nightlife venues (jazz cellars, clubs, markets, casinos), area-weighted. */
  nightlifeVenues: number;
  /** The same venues weighted by what each kind earns (NIGHTLIFE_VENUE_DEFS): a casino out-earns a pool hall. */
  nightlifeEarning: number;
  lighthouses: number;
  cathedrals: number;
  skyNeedles: number;
  servicePlazas: number;
  substations: number;
  /** Gold the civ's highway service plazas earn this tick from passing motorway traffic. */
  servicePlazaGold: number;
  bikeStreets: number;
  dirtRuralBonus: number;
  cobbleMarketBonus: number;
  roads: number;
  plaguedTiles: number;
  blueprints: number;
  /** Non-zoned (municipal/AI) buildings still under construction; private zoned lots must not block AI planning. */
  municipalBlueprints: number;
  /** Buildings still under construction, by kind (one per footprint). The "one of each" wishes count these too. */
  unfinished: Partial<Record<StructureType, number>>;
  /** Finished shops and workplaces on fire: left out of every other count, but still standing (build planner). */
  burning: Partial<Record<StructureType, number>>;
  resLotCells: number;
  comLotCells: number;
  indLotCells: number;
  compostYards: number;
  plasmaGasifiers: number;
  compostLotCap: number;
  plasmaLotCap: number;
  shrineYieldDelta: number;
  theaterYieldDelta: number;
  sanctumYieldDelta: number;
  postOfficeYieldDelta: number;
  manorYieldDelta: number;
  stadiumYieldDelta: number;
  operaYieldDelta: number;
  biodomeYieldDelta: number;
  airportYieldDelta: number;
  spaceportYieldDelta: number;
  trainStationYieldDelta: number;
  grandCentralYieldDelta: number;
  specialtyFoodBonus: number;
  specialtyWoodBonus: number;
  specialtyStoneBonus: number;
  specialtyComGoldBonus: number;
  specialtyIndGoldBonus: number;
  specialtyLoreBonus: number;
  specialtyComCount: number;
  specialtyIndCount: number;
  businessParkGoldBonus: number;
  businessParkLoreBonus: number;
  dataCenterGoldBonus: number;
  dataCenterLoreBonus: number;
  dataCenterTechBonus: number;
  pharmaLabs: number;
  pharmaLabGoldBonus: number;
  pharmaLabLoreBonus: number;
  electronicsGoldBonus: number;
  electronicsLoreBonus: number;
  electronicsStoneBonus: number;
  autoPlants: number;
  beachResorts: number;
  zoos: number;
  campsites: number;
  themeParkCount: number;
  themeParkGoldBonus: number;
  leisureGoldBonus: number;
  regionalAirports: number;
  intlAirports: number;
  cruiseTerminals: number;
  tourBusDepots: number;
  grandHotels: number;
  // [feat-endgame-and-building-packs]
  clinics: number;
  medResearchCenters: number;
  observatoryLoreBonus: number;
  packFoodBonus: number;
  packHealthBonus: number;
  packTourismGoldBonus: number;
  /** What finished, open buildings and roads cost to run per tick at full cost (sim/runningCosts.ts). */
  runningCosts: RunningCostTally;
}

export function createEmptyCounts(): CivStructureCounts {
  return {
    runningCosts: emptyRunningCostTally(),
    halls: 0,
    houses: 0,
    townhouses: 0,
    villas: 0,
    apartments: 0,
    farms: 0,
    farmLevels: 0,
    mills: 0,
    mines: 0,
    coalMines: 0,
    coalSeams: [],
    oilDerricks: 0,
    oilFields: [],
    refineries: 0,
    batteryParks: 0,
    huntingLodges: 0,
    huntingLodgeTiles: [],
    fishingWharves: 0,
    fishingWharfTiles: [],
    canneries: 0,
    canneryTiles: [],
    workshops: 0,
    warehouses: 0,
    factories: 0,
    shrines: 0,
    markets: 0,
    taverns: 0,
    banks: 0,
    emporiums: 0,
    offices: 0,
    marketLevels: 0,
    docks: 0,
    barracks: 0,
    towers: 0,
    citadels: 0,
    seaForts: 0,
    wonders: 0,
    academies: 0,
    libraries: 0,
    libraryYieldDelta: 0,
    campusDorms: 0,
    scienceHalls: 0,
    scienceHallYieldDelta: 0,
    lectureHalls: 0,
    lectureHallYieldDelta: 0,
    campusQuads: 0,
    campusFields: 0,
    campusChapels: 0,
    campusDistrictLoreBonus: 0,
    schools: 0,
    highSchools: 0,
    universities: 0,
    forges: 0,
    theaters: 0,
    sanctums: 0,
    walls: 0,
    granaries: 0,
    hospitals: 0,
    cemeteries: 0,
    openCemeteries: 0,
    crematoria: 0,
    homelessShelters: 0,
    aqueducts: 0,
    airports: 0,
    parks: 0,
    powerPlants: 0,
    transitDepots: 0,
    metroStations: 0,
    trainStations: 0,
    fireStations: 0,
    policeStations: 0,
    recyclingCenters: 0,
    stadiums: 0,
    operaHouses: 0,
    biodomes: 0,
    manors: 0,
    grandCentrals: 0,
    stockExchanges: 0,
    spaceports: 0,
    ferryTerminals: 0,
    cargoSeaports: 0,
    canals: 0,
    drawbridges: 0,
    megaWonders: 0,
    hasSolarColossus: false,
    hasPoseidonHarbor: false,
    hasTitanFoundry: false,
    hasWorldTree: false,
    plazaComGoldBonus: 0,
    forestryWoodBonus: 0,
    miningStoneBonus: 0,
    agriFoodBonus: 0,
    techBonus: 0,
    tourismGoldBonus: 0,
    courthouses: 0,
    postOffices: 0,
    museums: 0,
    arenas: 0,
    artMuseums: 0,
    natureMuseums: 0,
    nightlifeVenues: 0,
    nightlifeEarning: 0,
    lighthouses: 0,
    cathedrals: 0,
    skyNeedles: 0,
    servicePlazas: 0,
    substations: 0,
    servicePlazaGold: 0,
    bikeStreets: 0,
    dirtRuralBonus: 0,
    cobbleMarketBonus: 0,
    roads: 0,
    plaguedTiles: 0,
    blueprints: 0,
    municipalBlueprints: 0,
    unfinished: {},
    burning: {},
    resLotCells: 0,
    comLotCells: 0,
    indLotCells: 0,
    compostYards: 0,
    plasmaGasifiers: 0,
    compostLotCap: 0,
    plasmaLotCap: 0,
    shrineYieldDelta: 0,
    theaterYieldDelta: 0,
    sanctumYieldDelta: 0,
    postOfficeYieldDelta: 0,
    manorYieldDelta: 0,
    stadiumYieldDelta: 0,
    operaYieldDelta: 0,
    biodomeYieldDelta: 0,
    airportYieldDelta: 0,
    spaceportYieldDelta: 0,
    trainStationYieldDelta: 0,
    grandCentralYieldDelta: 0,
    specialtyFoodBonus: 0,
    specialtyWoodBonus: 0,
    specialtyStoneBonus: 0,
    specialtyComGoldBonus: 0,
    specialtyIndGoldBonus: 0,
    specialtyLoreBonus: 0,
    specialtyComCount: 0,
    specialtyIndCount: 0,
    businessParkGoldBonus: 0,
    businessParkLoreBonus: 0,
    dataCenterGoldBonus: 0,
    dataCenterLoreBonus: 0,
    dataCenterTechBonus: 0,
    pharmaLabs: 0,
    pharmaLabGoldBonus: 0,
    pharmaLabLoreBonus: 0,
    electronicsGoldBonus: 0,
    electronicsLoreBonus: 0,
    electronicsStoneBonus: 0,
    autoPlants: 0,
    beachResorts: 0,
    zoos: 0,
    campsites: 0,
    themeParkCount: 0,
    themeParkGoldBonus: 0,
    leisureGoldBonus: 0,
    regionalAirports: 0,
    intlAirports: 0,
    cruiseTerminals: 0,
    tourBusDepots: 0,
    grandHotels: 0,
    clinics: 0,
    medResearchCenters: 0,
    observatoryLoreBonus: 0,
    packFoodBonus: 0,
    packHealthBonus: 0,
    packTourismGoldBonus: 0,
  };
}

function hasAdjacentRoadStyle(ctx: WorldContext, x: number, y: number, style: RoadStyle): boolean {
  const tiles = ctx.tiles;
  if (x + 1 < MAP_SIZE) {
    const n = tiles[y][x + 1];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  if (x > 0) {
    const n = tiles[y][x - 1];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  if (y + 1 < MAP_SIZE) {
    const n = tiles[y + 1][x];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  if (y > 0) {
    const n = tiles[y - 1][x];
    if ((n.structure === 'road' || n.structure === 'bridge') && getEffectiveRoadStyle(n) === style) return true;
  }
  return false;
}

/** Lighthouses: +1.5 Gold each, plus +0.5 per dock / ferry terminal / seaport they guide in (max +4 per civ). */
function lighthouseGold(stat: CivStructureCounts): number {
  if (stat.lighthouses <= 0) return 0;
  const ports = stat.docks + stat.ferryTerminals + stat.cargoSeaports;
  return stat.lighthouses * 1.5 + Math.min(4, ports * 0.5);
}

/** Number of service plazas in the (2r+1)^2 box around (x, y), including the centre tile. */
function plazasAround(tiles: Tile[][], x: number, y: number, r: number): number {
  let n = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (tiles[y + dy]?.[x + dx]?.structure === 'service_plaza') n++;
    }
  }
  return n;
}

/**
 * Motorway service plaza income: a base 1 Gold for being open plus the traffic load on the highway tiles around it
 * (8-neighbourhood, trafficLoad 0..100), capped at 6 Gold per plaza. A plaza beside a busy expressway pays most.
 * Income is shared, not stacked: each highway tile's traffic is divided among the plazas touching it and the base
 * is divided among the plazas within 2 tiles, so a row of plazas on one highway earns about what one plaza would.
 */
export function servicePlazaGoldAt(tiles: Tile[][], x: number, y: number): number {
  let load = 0;
  let touches = false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const n = tiles[y + dy]?.[x + dx];
      if (!isHighwayTile(n)) continue;
      touches = true;
      const sharers = Math.max(1, plazasAround(tiles, x + dx, y + dy, 1));
      load += (n!.trafficLoad ?? 0) / sharers;
    }
  }
  if (!touches) return 0;
  const crowd = Math.max(1, plazasAround(tiles, x, y, 2));
  return Math.min(6, 1 / crowd + load / 60);
}

/** Kinds that stop earning while they burn: every shop, workplace and night venue. */
function closesInFire(st: StructureType, zCat: ReturnType<typeof getStructureZoneCategory>): boolean {
  if (zCat === 'commercial' || zCat === 'industrial') return true;
  return st === 'grand_hotel' || st === 'stock_exchange' || st === 'titan_foundry' || isNightlifeVenue(st);
}

export function accumulateStructureCount(ctx: WorldContext, c: CivStructureCounts, t: Tile): void {
  if (isMultiTile(t) && !isMultiTilePrimary(t)) {
    return;
  }
  const { w: mw, h: mh } = getMultiTileSize(t);
  const area = mw * mh;
  const yieldWt = area <= 1 ? 1 : Number((1 + (area - 1) * 0.72).toFixed(2));
  const fixedWt = (st: StructureType): number =>
    Number((1 + (lotAreaRatio(st, mw, mh) - 1) * 0.65).toFixed(2));
  const lvlMult = 1 + 0.35 * ((t.level || 1) - 1);
  const zCat = getStructureZoneCategory(t.structure);
  if (zCat === 'residential') c.resLotCells += area;
  else if (zCat === 'commercial') c.comLotCells += area;
  else if (zCat === 'industrial') c.indLotCells += area;
  if (isVacant(t)) return;
  const ownerCiv = t.ownerCivId !== null ? ctx.getCiv(t.ownerCivId) : undefined;
  if (ownerCiv && paysRunningCosts(ctx, ownerCiv)) addTileRunningCost(c.runningCosts, ownerCiv, t);
  // A shop, venue or factory on fire earns nothing until the fire is out (it still costs money to keep). Homes are left
  // out: they are counted for housing, and people do not lose their home while the fire engine is on its way.
  if (closesInFire(t.structure, zCat) && isBuildingOnFire(ctx, t)) {
    c.burning[t.structure] = (c.burning[t.structure] ?? 0) + 1;
    return;
  }
  const district = getDistrictForTile(ctx, t);
  const spec = district?.specialization ?? 'general';
  // [feat-district-identity] Gold a building earns by standing in an Arts / Financial / Waterfront / Night Market district
  if (spec !== 'general') {
    const idGold = identityStructureGold(spec, t.structure, ctx.getCiv(t.ownerCivId)?.era ?? 1);
    c.specialtyComGoldBonus += idGold.tourism * yieldWt;
    c.techBonus += idGold.office * yieldWt;
  }
  // [/feat-district-identity]

  if (t.structure === 'town_hall') c.halls++;
  else if (t.structure === 'house') c.houses++;
  else if (t.structure === 'townhouse') c.townhouses += yieldWt;
  else if (t.structure === 'villa') c.villas += yieldWt;
  else if (t.structure === 'apartment' || t.structure === 'loft_apartments') c.apartments += yieldWt;
  else if (t.structure === 'farm') {
    c.farms++;
    c.farmLevels += t.level * yieldWt;
    if (spec === 'agri_food') c.agriFoodBonus += 0.9 * yieldWt;
  } else if (t.structure === 'lumber_camp') {
    c.mills += yieldWt;
    if (spec === 'forestry') c.forestryWoodBonus += 0.9 * yieldWt;
  } else if (t.structure === 'mine') {
    c.mines += yieldWt;
    if (spec === 'mining') c.miningStoneBonus += 0.75 * yieldWt;
  } else if (t.structure === 'coal_mine') {
    // The preview censuses also pass half-built structures; only a finished mine digs, so the rate shown is the rate paid.
    if (t.buildProgress >= 100) {
      c.coalMines++;
      if (t.resourceNode === 'coal' && t.resourceAmount > 0) c.coalSeams.push(t);
    }
  } else if (t.structure === 'oil_derrick') {
    // Same rule as the coal mine: only a finished derrick pumps, so the preview shows the rate that is paid.
    if (t.buildProgress >= 100) {
      c.oilDerricks++;
      if (t.resourceNode === 'oil' && t.resourceAmount > 0) c.oilFields.push(t);
    }
  } else if (t.structure === 'refinery') {
    // Counted only when finished, so the price shown in the preview is the price paid.
    if (isWorkingRefinery(t)) c.refineries++;
  } else if (t.structure === 'battery_park') {
    if (t.buildProgress >= 100) c.batteryParks++;
  } else if (t.structure === 'hunting_lodge') {
    // Finished lodges only: the preview censuses also pass half-built tiles, and a lodge in the ground does nothing.
    if (t.buildProgress >= 100) {
      c.huntingLodges++;
      c.huntingLodgeTiles.push(t);
    }
  } else if (isFishingWharf(t.structure)) {
    if (t.buildProgress >= 100) {
      c.fishingWharves++;
      c.fishingWharfTiles.push(t);
    }
  } else if (isCannery(t.structure)) {
    if (t.buildProgress >= 100) {
      c.canneries++;
      c.canneryTiles.push(t);
    }
  } else if (t.structure === 'workshop') {
    c.workshops += yieldWt;
    if (spec === 'forestry') c.forestryWoodBonus += 0.7 * yieldWt;
  } else if (t.structure === 'warehouse') c.warehouses += yieldWt;
  else if (t.structure === 'factory') c.factories += yieldWt;
  else if (t.structure === 'shrine') {
    c.shrines++;
    c.shrineYieldDelta += (lotAreaRatio('shrine', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'market') {
    c.markets++;
    c.marketLevels += t.level * yieldWt;
  } else if (t.structure === 'tavern') {
    c.taverns += yieldWt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.75 * yieldWt;
  } else if (t.structure === 'bank') c.banks += yieldWt;
  else if (t.structure === 'emporium') {
    c.emporiums += yieldWt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.9 * yieldWt;
  } else if (t.structure === 'bistro') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 2.6 * yieldWt * lvlMult;
    c.specialtyFoodBonus += 0.7 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.9 * yieldWt;
  } else if (t.structure === 'grocer') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 2.5 * yieldWt * lvlMult;
    c.specialtyFoodBonus += 1.1 * yieldWt * lvlMult;
  } else if (t.structure === 'taproom') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 3.6 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.1 * yieldWt;
  } else if (t.structure === 'cocktail_bar') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 4.3 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.3 * yieldWt;
  } else if (t.structure === 'boutique_arcade') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 4.8 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 1.0 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.4 * yieldWt;
  } else if (t.structure === 'department_store') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 7.0 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 2.1 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.0 * yieldWt;
  } else if (t.structure === 'food_plant') {
    c.specialtyIndCount += yieldWt;
    c.specialtyFoodBonus += 2.5 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 2.2 * yieldWt * lvlMult;
    if (spec === 'agri_food') c.agriFoodBonus += 1.1 * yieldWt;
  } else if (t.structure === 'brewery') {
    c.specialtyIndCount += yieldWt;
    c.specialtyFoodBonus += 1.1 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 2.8 * yieldWt * lvlMult;
  } else if (t.structure === 'furniture_mill') {
    c.specialtyIndCount += yieldWt;
    c.specialtyWoodBonus += 2.7 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 2.6 * yieldWt * lvlMult;
    if (spec === 'forestry') c.forestryWoodBonus += 1.0 * yieldWt;
  } else if (t.structure === 'textile_plant') {
    c.specialtyIndCount += yieldWt;
    c.specialtyWoodBonus += 0.8 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 3.2 * yieldWt * lvlMult;
  } else if (t.structure === 'electronics_plant') {
    c.specialtyIndCount += yieldWt;
    c.electronicsStoneBonus += 1.5 * yieldWt * lvlMult;
    c.electronicsGoldBonus += 4.4 * yieldWt * lvlMult;
    c.electronicsLoreBonus += 2.6 * yieldWt * lvlMult;
  } else if (t.structure === 'business_park') {
    c.specialtyComCount += yieldWt;
    c.businessParkGoldBonus += 5.4 * yieldWt * lvlMult;
    c.businessParkLoreBonus += 1.8 * yieldWt * lvlMult;
    if (spec === 'tech_office') {
      c.techBonus += 1.3 * yieldWt;
      c.specialtyLoreBonus += 1.8 * yieldWt; // [review-fix] tech_office is the lore / innovation district (Financial is the Gold one)
    }
  } else if (t.structure === 'showroom') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 5.0 * yieldWt * lvlMult;
  } else if (t.structure === 'craft_market') {
    c.specialtyComCount += yieldWt;
    c.specialtyComGoldBonus += 4.2 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 1.2 * yieldWt * lvlMult;
    if (spec === 'tourism_leisure' || spec === 'arts_district') c.tourismGoldBonus += 1.2 * yieldWt;
  } else if (t.structure === 'gallery_loft') {
    c.leisureGoldBonus += 3.8 * yieldWt * lvlMult;
    c.specialtyLoreBonus += 2.8 * yieldWt * lvlMult;
    if (spec === 'arts_district' || spec === 'tourism_leisure') c.tourismGoldBonus += 1.4 * yieldWt;
  } else if (t.structure === 'data_center') {
    c.specialtyComCount += yieldWt;
    c.dataCenterGoldBonus += 6.2 * yieldWt * lvlMult;
    c.dataCenterLoreBonus += 3.0 * yieldWt * lvlMult;
    if (spec === 'tech_office') {
      c.dataCenterTechBonus += 1.7 * yieldWt;
      c.specialtyLoreBonus += 3.0 * yieldWt; // [review-fix]
    }
  } else if (t.structure === 'logistics_hub') {
    c.specialtyIndCount += yieldWt;
    c.specialtyIndGoldBonus += 3.4 * yieldWt * lvlMult;
    c.specialtyWoodBonus += 1.2 * yieldWt * lvlMult;
  } else if (t.structure === 'pharma_lab') {
    c.specialtyIndCount += yieldWt;
    c.pharmaLabs += yieldWt;
    c.pharmaLabGoldBonus += 4.6 * yieldWt * lvlMult;
    c.pharmaLabLoreBonus += 2.8 * yieldWt * lvlMult;
  } else if (t.structure === 'auto_plant') {
    c.specialtyIndCount += yieldWt;
    c.autoPlants += yieldWt;
    c.specialtyStoneBonus += 2.2 * yieldWt * lvlMult;
    c.specialtyIndGoldBonus += 4.8 * yieldWt * lvlMult;
  } else if (t.structure === 'steel_mill') {
    const wt = fixedWt('steel_mill');
    c.specialtyIndCount += wt;
    c.specialtyStoneBonus += 12.0 * wt * lvlMult;
    c.specialtyIndGoldBonus += 22.0 * wt * lvlMult;
    if (spec === 'mining') c.miningStoneBonus += 2.2 * wt;
  } else if (t.structure === 'semiconductor_fab') {
    const wt = fixedWt('semiconductor_fab');
    c.specialtyIndCount += wt;
    c.electronicsGoldBonus += 26.0 * wt * lvlMult;
    c.electronicsLoreBonus += 14.0 * wt * lvlMult;
    c.electronicsStoneBonus += 4.0 * wt * lvlMult;
    if (spec === 'tech_office') c.specialtyLoreBonus += 4.5 * wt;
  } else if (t.structure === 'office_tower') {
    c.offices += yieldWt;
    if (spec === 'tech_office') {
      c.techBonus += 1.6 * yieldWt;
      c.specialtyLoreBonus += 2.4 * yieldWt; // [review-fix]
    }
  } else if (t.structure === 'dock') c.docks++;
  else if (t.structure === 'barracks') c.barracks++;
  else if (t.structure === 'watchtower') c.towers++;
  else if (t.structure === 'citadel') c.citadels++;
  else if (t.structure === 'sea_fort') c.seaForts++;
  else if (t.structure === 'academy') c.academies++;
  else if (t.structure === 'library') {
    c.libraries++;
    c.libraryYieldDelta += (lotAreaRatio('library', mw, mh) - 1) * 0.65;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.4;
  } else if (t.structure === 'campus_dorm') {
    c.campusDorms++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 0.8;
  } else if (t.structure === 'science_hall') {
    c.scienceHalls++;
    c.scienceHallYieldDelta += (lotAreaRatio('science_hall', mw, mh) - 1) * 0.65;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 2.2;
  } else if (t.structure === 'campus_quad') {
    c.campusQuads++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 0.7;
  } else if (t.structure === 'campus_field') {
    c.campusFields++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 0.6;
  } else if (t.structure === 'lecture_hall') {
    c.lectureHalls++;
    c.lectureHallYieldDelta += (lotAreaRatio('lecture_hall', mw, mh) - 1) * 0.55;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.8;
  } else if (t.structure === 'student_union') {
    c.campusQuads++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.1;
  } else if (t.structure === 'campus_chapel') {
    c.campusChapels++;
    c.campusQuads++;
    if (spec === 'university_campus') c.campusDistrictLoreBonus += 1.3;
  }
  else if (t.structure === 'school') c.schools++;
  else if (t.structure === 'high_school') c.highSchools++;
  else if (t.structure === 'university') c.universities++;
  else if (t.structure === 'forge') {
    c.forges += yieldWt;
    if (spec === 'mining') c.miningStoneBonus += 0.55 * yieldWt;
  } else if (t.structure === 'granary') c.granaries += yieldWt;
  else if (t.structure === 'hospital') c.hospitals++;
  else if (t.structure === 'neighborhood_clinic') {
    c.clinics++;
    c.hospitals += 0.5;
    c.packHealthBonus += 2;
  } else if (t.structure === 'medical_research_center') {
    c.medResearchCenters++;
    c.hospitals += 2;
    c.specialtyLoreBonus += 8.0 * lvlMult;
    c.packHealthBonus += 6;
  } else if (t.structure === 'thermal_spa') {
    c.packHealthBonus += 3;
    c.packTourismGoldBonus += 4.5 * (t.elevation >= 2 ? 1.25 : 1.0);
  } else if (t.structure === 'ski_resort') {
    c.packTourismGoldBonus += 6.5 * (t.elevation >= 2 ? 1.35 : 1.0);
  } else if (t.structure === 'hilltop_observatory') {
    const elevLore = t.elevation >= 3 ? 12 : t.elevation >= 2 ? 7 : 3;
    c.observatoryLoreBonus += elevLore * lvlMult;
    c.packTourismGoldBonus += 4.0 + Math.max(0, t.elevation - 1) * 2.5;
  } else if (t.structure === 'convention_center') {
    c.packTourismGoldBonus += 9.0 * lvlMult;
  } else if (t.structure === 'vineyard') {
    c.packFoodBonus += 2.6 * lvlMult;
    c.specialtyComGoldBonus += 2.8 * lvlMult;
  } else if (t.structure === 'orchard') {
    c.packFoodBonus += 2.4 * lvlMult;
  } else if (t.structure === 'fishery_cannery') {
    let liveShoals = 0;
    const minSY = Math.max(0, t.y - 10);
    const maxSY = Math.min(ctx.tiles.length - 1, t.y + 10);
    for (let sy = minSY; sy <= maxSY && liveShoals < 3; sy++) {
      const srow = ctx.tiles[sy];
      if (!srow) continue;
      const minSX = Math.max(0, t.x - 10);
      const maxSX = Math.min(srow.length - 1, t.x + 10);
      for (let sx = minSX; sx <= maxSX; sx++) {
        const sc = srow[sx];
        if (sc && isFishShoal(sc) && fishStock(sc) >= FISH_MIN_CATCH) {
          liveShoals++;
          if (liveShoals >= 3) break;
        }
      }
    }
    const shoalMult = Math.min(2.0, 1 + liveShoals * 0.35);
    c.packFoodBonus += 4.2 * lvlMult * shoalMult;
    c.specialtyIndGoldBonus += 2.4 * lvlMult * shoalMult;
  } else if (t.structure === 'vertical_farm') {
    c.packFoodBonus += 9.5 * lvlMult;
  } else if (t.structure === 'cinema') {
    c.specialtyComGoldBonus += 3.0 * lvlMult;
    c.packTourismGoldBonus += 1.5;
  } else if (t.structure === 'aquatics_center') {
    c.packHealthBonus += 3;
    c.packTourismGoldBonus += 3.2;
  } else if (t.structure === 'public_bathhouse') {
    c.packHealthBonus += t.structureEra >= 3 ? 3 : 2;
  } else if (t.structure === 'botanical_conservatory') {
    c.packFoodBonus += 2.5 * lvlMult;
    c.packTourismGoldBonus += 3.5;
  }
  else if (t.structure === 'cemetery') {
    c.cemeteries++;
    if (!t.cemeteryConsecrated && (t.cemeteryUsed ?? 0) < cemeteryLotCapacity(t)) c.openCemeteries++;
  }
  else if (t.structure === 'crematorium') c.crematoria++;
  else if (t.structure === 'homeless_shelter') c.homelessShelters++;
  else if (t.structure === 'aqueduct') c.aqueducts++;
  else if (t.structure === 'airdock') {
    c.airports++;
    c.airportYieldDelta += (lotAreaRatio('airdock', mw, mh) - 1) * 0.65;
  } else if (t.structure === 'regional_airport') {
    c.regionalAirports++;
  } else if (t.structure === 'international_airport') {
    c.intlAirports++;
  } else if (t.structure === 'cruise_terminal' || t.structure === 'cruise_pier') {
    c.cruiseTerminals++;
  } else if (t.structure === 'tour_bus_depot') {
    c.tourBusDepots++;
  } else if (t.structure === 'grand_hotel') {
    c.grandHotels++;
  }
  else if (t.structure === 'park') {
    c.parks++;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.6 * (1 + (lotAreaRatio('park', mw, mh) - 1) * 0.65);
  } else if (t.structure === 'campsite' || t.structure === 'naturist_camp') {
    c.parks++;
    c.campsites++;
    c.leisureGoldBonus += 1.4 * yieldWt;
  } else if (t.structure === 'beach_resort') {
    const wt = fixedWt('beach_resort');
    c.beachResorts++;
    c.leisureGoldBonus += 6.5 * wt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.2 * wt;
  } else if (t.structure === 'zoo') {
    const wt = fixedWt('zoo');
    c.zoos++;
    c.leisureGoldBonus += 6.0 * wt;
    c.specialtyLoreBonus += 5.5 * wt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.0 * wt;
  } else if (
    t.structure === 'theme_park_gate' ||
    t.structure === 'roller_coaster' ||
    t.structure === 'ferris_wheel' ||
    t.structure === 'water_park' ||
    t.structure === 'theme_plaza'
  ) {
    const wt = fixedWt(t.structure);
    c.themeParkCount++;
    const baseTpGold =
      t.structure === 'theme_park_gate'
        ? 6.5
        : t.structure === 'theme_plaza'
          ? 2.8
          : t.structure === 'ferris_wheel'
            ? 5.5
            : 7.5;
    c.themeParkGoldBonus += baseTpGold * wt;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 2.0 * wt;
  } else if (t.structure === 'compost_yard') {
    c.compostYards++;
    c.compostLotCap += lotCapacityMult('compost_yard', mw, mh);
  } else if (t.structure === 'plasma_gasifier') {
    c.plasmaGasifiers++;
    c.powerPlants++;
    c.plasmaLotCap += lotCapacityMult('plasma_gasifier', mw, mh);
  } else if (t.structure === 'power_plant' || isAltPowerPlant(t.structure)) c.powerPlants++;
  else if (t.structure === 'substation') c.substations++;
  else if (t.structure === 'transit_depot') c.transitDepots++;
  else if (t.structure === 'metro_station') {
    // Counted independently via hasSubwayStation check below
  } else if (t.structure === 'train_station') {
    c.trainStations++;
    c.trainStationYieldDelta += (lotAreaRatio('train_station', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'fire_station') c.fireStations++;
  else if (t.structure === 'fire_aviation_base') c.fireStations += 2;
  else if (t.structure === 'police_station') c.policeStations++;
  else if (t.structure === 'police_hq') c.policeStations += 2;
  else if (t.structure === 'recycling_center') c.recyclingCenters++;
  else if (t.structure === 'stadium' || t.structure === 'arena') {
    c.stadiums++;
    if (t.structure === 'arena') c.arenas++;
    c.stadiumYieldDelta += (lotAreaRatio('stadium', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'opera_house') {
    c.operaHouses++;
    c.operaYieldDelta += (lotAreaRatio('opera_house', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'botanical_dome') {
    c.biodomes++;
    c.biodomeYieldDelta += (lotAreaRatio('botanical_dome', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'mayors_manor') {
    c.manors++;
    c.manorYieldDelta += (lotAreaRatio('mayors_manor', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'grand_central') {
    c.grandCentrals++;
    c.grandCentralYieldDelta += (lotAreaRatio('grand_central', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'grand_central_hall') {
    c.grandCentrals += 1.5;
    c.grandCentralYieldDelta += (lotAreaRatio('grand_central_hall', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'stock_exchange') c.stockExchanges++;
  else if (t.structure === 'spaceport') {
    c.spaceports++;
    c.spaceportYieldDelta += (lotAreaRatio('spaceport', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'ferry_terminal') c.ferryTerminals++;
  else if (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay') c.cargoSeaports++;
  else if (t.structure === 'canal') c.canals++;
  else if (t.structure === 'drawbridge') {
    c.drawbridges++;
    c.roads++;
  } else if (t.structure === 'solar_colossus') {
    c.megaWonders++;
    c.hasSolarColossus = true;
  } else if (t.structure === 'poseidon_harbor') {
    c.megaWonders++;
    c.hasPoseidonHarbor = true;
  } else if (t.structure === 'titan_foundry') {
    c.megaWonders++;
    c.hasTitanFoundry = true;
  } else if (t.structure === 'world_tree_sanctum') {
    c.megaWonders++;
    c.hasWorldTree = true;
  }
  else if (t.structure === 'amphitheater') {
    c.theaters++;
    const thMult = 1 + (lotAreaRatio('amphitheater', mw, mh) - 1) * 0.65;
    c.theaterYieldDelta += thMult - 1;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.75 * thMult;
  } else if (t.structure === 'mage_tower') {
    c.sanctums++;
    c.sanctumYieldDelta += (lotAreaRatio('mage_tower', mw, mh) - 1) * 0.65;
  } else if (t.structure === 'courthouse') c.courthouses++;
  else if (t.structure === 'post_office') {
    c.postOffices++;
    c.postOfficeYieldDelta += (lotAreaRatio('post_office', mw, mh) - 1) * 0.65;
  }
  else if (t.structure === 'museum' || t.structure === 'art_museum' || t.structure === 'natural_history_museum') {
    c.museums++;
    if (t.structure === 'art_museum') c.artMuseums++;
    if (t.structure === 'natural_history_museum') c.natureMuseums++;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.2;
  } else if (isNightlifeVenue(t.structure)) {
    const nlWt = getFixedMultiTileDims(t.structure) !== null ? fixedWt(t.structure) : yieldWt;
    c.nightlifeVenues += nlWt;
    c.nightlifeEarning += nlWt * NIGHTLIFE_VENUE_DEFS[t.structure].nightlifeGold;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 0.9 * nlWt;
  } else if (t.structure === 'lighthouse') c.lighthouses++;
  else if (t.structure === 'cathedral') c.cathedrals++;
  else if (t.structure === 'observation_tower') {
    c.skyNeedles++;
    if (spec === 'tourism_leisure') c.tourismGoldBonus += 1.2;
  } else if (t.structure === 'service_plaza') {
    c.servicePlazas++;
    // A plaza with no road connection is closed (renders abandoned) and earns nothing
    if (t.roadConnected) c.servicePlazaGold += servicePlazaGoldAt(ctx.tiles, t.x, t.y);
  }
  else if (t.structure === 'wall' || t.structure === 'gate') c.walls++;
  else if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'pedestrian_street') {
    c.roads++;
    if ((t.structure === 'road' || t.structure === 'bridge') && getEffectiveRoadStyle(t) === 'bike_green') {
      c.bikeStreets++;
    }
  } else if (t.structure === 'wonder') c.wonders++;

  if (t.hasSubwayStation || t.structure === 'metro_station') {
    c.metroStations++;
  }

  if ((t.structure === 'farm' || t.structure === 'lumber_camp') && hasAdjacentRoadStyle(ctx, t.x, t.y, 'dirt')) {
    c.dirtRuralBonus += 0.5;
  }
  if ((t.structure === 'market' || t.structure === 'tavern') && hasAdjacentRoadStyle(ctx, t.x, t.y, 'cobble')) {
    c.cobbleMarketBonus += 0.45;
  }

  if (getStructureZoneCategory(t.structure) === 'commercial') {
    const tiles = ctx.tiles;
    const x = t.x;
    const y = t.y;
    const nearPlaza =
      (x + 1 < MAP_SIZE && tiles[y][x + 1].structure === 'pedestrian_street') ||
      (x > 0 && tiles[y][x - 1].structure === 'pedestrian_street') ||
      (y + 1 < MAP_SIZE && tiles[y + 1][x].structure === 'pedestrian_street') ||
      (y > 0 && tiles[y - 1][x].structure === 'pedestrian_street');
    if (nearPlaza) {
      c.plazaComGoldBonus += 0.75;
    }
  }
}

function createEmptyReport(ctx: WorldContext, civ: Civilization): CitySystemsReport {
  const phase = getRushHourPhase(ctx.dayTime);
  return {
    civId: civ.id,
    workforce: getCivActiveWorkforce(civ),
    jobsAvailable: 12,
    comJobs: 4,
    indJobs: 4,
    employmentPct: 100,
    staffingMult: 1,
    goodsProduced: 10,
    goodsDemanded: 10,
    supplyChainPct: 100,
    retailMult: 1,
    roadTiles: 0,
    connectedRoadPct: 100,
    avgTraffic: 0,
    congestedRoads: 0,
    poweredPct: 0,
    wateredPct: 100,
    unroadedBuildings: 0,
    unwateredBuildings: 0,
    unpoweredBuildings: 0,
    joblessBuildings: 0,
    waterStageActive: false,
    powerStageActive: false,
    powerDemand: 1,
    powerCapacity: 0,
    powerLoadPct: 0,
    seasonPowerMult: 1,
    nightPowerMult: 1,
    ferryLinesCount: 0,
    avgLandValue: 45,
    avgPollution: 0,
    transitPct: 0,
    transitLinesCount: 0,
    servicePct: 0,
    avgWaste: 0,
    avgCrime: 0,
    educationLevel: civ.educationLevel ?? 25,
    officeCount: 0,
    districtCount: 0,
    rushHourPhase: phase.id,
    rushHourLabel: `${phase.icon} ${phase.label}`,
    foodConsumedPerTick: 0,
    taxGoldPerTick: 0,
    ordinanceUpkeepPerTick: 0,
    sectors: [],
    workforceTiers: civ.workforce,
    demographics: civ.demographics,
    migration: civ.migration,
    archaeology: civ.archaeology,
    tourism: civ.tourism,
  };
}

/**
 * Whether this civ digs and sells coal. All living civs with a coal stockpile can mine and sell coal.
 * A legacy save from before coal existed (coal === undefined) stays out.
 */
export function civMinesCoal(_ctx: WorldContext, civ: Civilization): boolean {
  return civ.coal !== undefined && civ.isAlive;
}

/**
 * Whether this civ pumps and sells oil. All living civs with an oil stockpile can pump, refine, and sell oil.
 * A legacy save from before oil existed (oil === undefined) stays out. [feat-resource-deposits-oil]
 */
export function civPumpsOil(_ctx: WorldContext, civ: Civilization): boolean {
  return civ.oil !== undefined && civ.isAlive;
}

function computeRawYields(
  ctx: WorldContext,
  civ: Civilization,
  stat: CivStructureCounts,
  tradeGold: number,
  sys: CitySystemsReport
): {
  food: number;
  foodConsumed: number;
  netFood: number;
  wood: number;
  stone: number;
  /** Tons of coal the Coal Mines dig this tick. A read only: the income step does the digging. */
  coal: number;
  /** Tons of oil the derricks add to the stockpile this tick. [feat-resource-deposits-oil] */
  oil: number;
  gold: number;
  /** This tick's running costs, already taken out of `gold`. All 0 for a civ that does not pay them. */
  running: ReturnType<typeof runningCostsNow>;
  /** What the shops could sell, and what people and visitors have to spend. */
  shopCapacity: number;
  spending: number;
  tourismGrossGold: number;
  tourismUpkeepGold: number;
  tourismNetGold: number;
  lore: number;
  structureFaith: number;
  chosenFaith: number;
} {
  const utilBudgetMult = getDepartmentBudgetMult(civ, 'utilities');
  const powerBoost = 1 + (sys.poweredPct / 100) * 0.16 * utilBudgetMult;
  const factionMods = getFactionYieldModifiers(civ);
  const charterMods = getCharterBuffModifiers(civ);
  const staffing = sys.staffingMult * factionMods.staffingMult;
  const retail = sys.retailMult;
  const roadPenalty = clamp(1 - sys.unroadedBuildings * 0.015, 0.72, 1.0);
  const exchangeGoldMult = stat.stockExchanges > 0 ? 1.18 : 1.0;

  const seasonMods = getSeasonalModifiers(ctx.season);
  const nightMods = getNightModifiers(ctx.dayTime);
  const festivalActive = (civ.festivalTimer ?? 0) > 0;
  const deityMods = getDeityModifiers(civ.deityAspect, civ.deityPerkTier ?? 1, festivalActive);
  const festBonuses = festivalActive
    ? computeStreetFestivalBonuses(civ.deityAspect, civ.population)
    : null;

  const conns = (
    sys.seaportExport !== undefined
      ? (ctx.borderConnections ?? [])
      : ctx.borderConnections && ctx.borderConnections.length > 0
        ? ctx.borderConnections
        : scanBorderConnections(ctx.tiles)
  ).filter((c) => c.civId === civ.id);
  const contracts =
    civ.neighborContracts ??
    evaluateNeighborContracts(conns, civ, {
      goodsProduced: sys.domesticGoodsProduced ?? sys.goodsProduced,
      goodsDemanded: sys.goodsDemanded,
      poweredPct: sys.poweredPct,
    });
  const labor = sys.crossCivLabor ?? civ.crossCivLabor;
  const sanctions = getActiveSanctionEffects(civ);
  const macroSeaportMult = ctx.macroCycle?.seaportGoldMult ?? 1.0;
  const macroOfficeMult = ctx.macroCycle?.officeGoldMult ?? 1.0;
  const macroHarvestMult = ctx.macroCycle?.harvestMult ?? 1.0;
  const heritageTourismMult = civ.neighborhoodReport?.tourismHeritageMult ?? 1.0;
  const bottlenecks = sys.workforceTiers?.staffingBottlenecks ?? civ.workforce?.staffingBottlenecks;
  const getBottleneckMult = (s: StaffingBottleneckStructure): number => {
    if (!bottlenecks) return 1.0;
    for (let i = 0; i < bottlenecks.length; i++) {
      if (bottlenecks[i].structure === s) return bottlenecks[i].staffingRatio;
    }
    return sys.workforceTiers?.highEraStaffingMult ?? civ.workforce?.highEraStaffingMult ?? 1.0;
  };
  const officeMult = getBottleneckMult('office_tower');
  const mageMult = getBottleneckMult('mage_tower');
  const domeMult = getBottleneckMult('botanical_dome');
  const spaceMult = getBottleneckMult('spaceport');
  const dataCenterMult = getBottleneckMult('data_center');
  const pharmaMult = getBottleneckMult('pharma_lab');
  const electronicsMult = getBottleneckMult('electronics_plant');
  const pensionCostGold = computeTreasuryPensionDrag(sys.demographics ?? civ.demographics);
  const seaportReport =
    sys.seaportExport ??
    computeSeaportExportReport(
      ctx,
      civ,
      sys.domesticGoodsProduced ?? sys.goodsProduced,
      sys.goodsDemanded,
      deityMods.seaportGoldMult *
        (stat.hasPoseidonHarbor ? 1.25 : 1.0) *
        (civ.seaportCharterMult ?? 1.0)
    );

  let contractGold = 0;
  let contractFood = 0;
  let contractStone = 0;
  for (const ct of contracts) {
    if (!ct.active) continue;
    contractGold += ct.goldDeltaPerTick;
    if (ct.kind === 'import_food') contractFood += ct.ratePerTick;
    else if (ct.kind === 'import_stone') contractStone += ct.ratePerTick;
  }

  const harvestBase =
    (stat.farmLevels * (2.6 + eraWeight(civ.era) * 0.5) + stat.agriFoodBonus + stat.dirtRuralBonus * 0.65) *
    seasonMods.harvestMult *
    deityMods.harvestMult *
    macroHarvestMult;
  const shrineWt = stat.shrines + stat.shrineYieldDelta;
  const theaterWt = stat.theaters + stat.theaterYieldDelta;
  const sanctumWt = stat.sanctums + stat.sanctumYieldDelta;
  const postOfficeWt = stat.postOffices + stat.postOfficeYieldDelta;
  const manorWt = stat.manors + stat.manorYieldDelta;
  const stadiumWt = stat.stadiums + stat.stadiumYieldDelta;
  const operaWt = stat.operaHouses + stat.operaYieldDelta;
  const biodomeWt = stat.biodomes + stat.biodomeYieldDelta;
  const airportWt = stat.airports + stat.airportYieldDelta;
  const spaceportWt = stat.spaceports + stat.spaceportYieldDelta;
  const trainStationWt = stat.trainStations + stat.trainStationYieldDelta;
  const grandCentralWt = stat.grandCentrals + stat.grandCentralYieldDelta;
  const libraryWt = stat.libraries + stat.libraryYieldDelta;
  const scienceHallWt = stat.scienceHalls + stat.scienceHallYieldDelta;
  const lectureHallWt = stat.lectureHalls + stat.lectureHallYieldDelta;
  const campusLoreMult = civ.campusSynergy?.loreMult ?? 1.0;

  const fishChain =
    stat.fishingWharves > 0 || stat.canneries > 0
      ? evaluateFishingChain(ctx, civ, stat.fishingWharfTiles, stat.canneryTiles)
      : null;

  const food =
    1.5 +
    harvestBase +
    stat.granaries * 2.5 +
    stat.warehouses * 1.2 +
    stat.compostLotCap * 2.2 +
    stat.specialtyFoodBonus +
    (fishChain ? fishChain.rawCatchPerTick + fishChain.preservedFoodBonusPerTick : 0) +
    stat.packFoodBonus +
    biodomeWt * 2.0 * domeMult +
    (stat.hasPoseidonHarbor ? 6 : 0) +
    (stat.hasWorldTree ? 14 : 0) +
    contractFood;
  const foodConsumed = sys.foodConsumedPerTick;
  const netFood = food - foodConsumed;

  const gridIndMult = civ.utilityPeakReport?.industrialOutputMult ?? 1.0;
  const indOutputMult =
    nightMods.industrialDayMult *
    deityMods.goodsOutputMult *
    gridIndMult *
    sanctions.domesticIndustryMult;
  const wood =
    (1.2 +
      stat.mills * 3.0 +
      stat.workshops * 2.4 +
      stat.warehouses * 1.6 +
      stat.factories * 3.2 +
      stat.specialtyWoodBonus +
      stat.recyclingCenters * 1.4 +
      stat.forestryWoodBonus +
      stat.dirtRuralBonus * 0.55) *
      staffing *
      powerBoost *
      roadPenalty *
      indOutputMult +
    (stat.hasTitanFoundry ? 14 : 0);
  const stone =
    (0.8 +
      stat.mines * 2.4 +
      stat.forges * 1.8 +
      stat.workshops * 1.4 +
      stat.factories * 4.2 +
      stat.specialtyStoneBonus +
      stat.electronicsStoneBonus * electronicsMult +
      stat.recyclingCenters * 1.2 +
      stat.plasmaLotCap * 2.5 +
      stat.miningStoneBonus) *
      staffing *
      powerBoost *
      roadPenalty *
      indOutputMult +
    (stat.hasTitanFoundry ? 16 : 0) +
    contractStone;
  const borderTourismGold = civ.population >= 8 ? conns.length * 1.4 : 0;
  const nightOwlRetailMult = getNightOwlCommercialMultiplier(
    nightMods.isNight,
    ctx.transitLines,
    civ.id,
    ctx.tiles,
    ctx.civs
  );
  const eco = civ.businessEcosystem;
  const ecoBonusGold = eco
    ? eco.anchorStoreHalos * 0.55 + Math.round((eco.hospitalityFootfallBonusPct / 100) * 3)
    : 0;
  const ecoShopMult = clamp(eco?.weightedOutputMult ?? 1.0, 0.85, 1.5);
  const ecoProcessorMult = clamp(eco?.weightedProcessorMult ?? 1.0, 1.0, 1.45);
  const tpAttendanceMult = Math.min(2.0, civ.themeParkSynergy?.attendanceMult ?? 1.0);
  const tpSpilloverMult =
    civ.themeParkSynergy && civ.themeParkSynergy.attractionsCount > 0
      ? 1 + Math.min(0.25, (civ.themeParkSynergy.commercialSpilloverPct ?? 0) * 0.0025)
      : 1.0;
  const tourRep = sys.tourism ?? civ.tourism;
  const tourEcon = tourRep?.economy;
  // Avoid double-counting leisureDistrictGold (already rolled into tourismReport.economy.grossTourismGold) with stat.tourismGoldBonus
  const districtTourismBonus = tourEcon
    ? Math.max(0, stat.tourismGoldBonus * heritageTourismMult - (tourRep?.leisureDistrictGold ?? 0))
    : stat.tourismGoldBonus * heritageTourismMult;
  const bankTradeMult = 1 + Math.min(0.12, stat.banks * 0.04);
  const disasterMods = getActiveDisasterModifiers(ctx, civ.id);
  let maxTraitOfficeBonus = 0;
  let maxTraitFreightBonus = 0;
  let maxTraitNightlifeBonus = 0;
  for (const dr of civ.neighborhoodReport?.districtReports ?? []) {
    const fx = emergentTraitEffects(dr.emergentTraits);
    if (fx.officeGoldBonus > maxTraitOfficeBonus) maxTraitOfficeBonus = fx.officeGoldBonus;
    if (fx.freightBonus > maxTraitFreightBonus) maxTraitFreightBonus = fx.freightBonus;
    if (fx.nightlifeGoldBonus > maxTraitNightlifeBonus) maxTraitNightlifeBonus = fx.nightlifeGoldBonus;
  }
  const traitOfficeMult = 1 + Math.min(0.12, maxTraitOfficeBonus);
  const traitPortMult = 1 + Math.min(0.14, maxTraitFreightBonus);
  const traitNightlifeMult = 1 + Math.min(0.12, maxTraitNightlifeBonus);
  // Shops share what people and visitors spend (cityMarket.ts), so more shops than customers earn less each.
  const market = marketRamp(ctx, civ);
  const shopGold = stat.marketLevels * 2.6 + stat.taverns * 2.4 + stat.emporiums * 6.5 + stat.specialtyComGoldBonus;
  const venueGold = stat.nightlifeEarning * 0.9;
  const shopCapacity = shopGold + venueGold;
  const wages = wageFactor(sys.jobsAvailable + (sys.crossCivLabor?.residentsWorkingAbroad ?? 0), sys.workforce);
  const spending = shopSpending(
    civ.population,
    wages,
    (tourEcon?.dayTripVisitors ?? 0) + (tourEcon?.overnightVisitors ?? 0)
  );
  const customers = 1 - market * (1 - shopIncomeMult(spending, shopCapacity));
  // Offices, banks and data centres share the trade of the city's own people and firms the same way.
  const officeGold =
    stat.banks * 4.5 +
    stat.offices * 5.8 * macroOfficeMult * officeMult * traitOfficeMult +
    stat.businessParkGoldBonus * officeMult * traitOfficeMult +
    stat.dataCenterGoldBonus * dataCenterMult * traitOfficeMult;
  const clients = 1 - market * (1 - Math.min(1, shopIncomeMult(civ.population * OFFICE_TRADE_PER_RESIDENT * wages, officeGold)));
  // Factories earn on goods that find a buyer, and nobody earns fully with empty desks.
  const sales =
    1 - market * (1 - factorySalesMult(sys.domesticGoodsProduced ?? sys.goodsProduced, sys.goodsDemanded, conns.length > 0));
  const staffed = 1 - market * (1 - staffedShare(sys.jobsAvailable, sys.crossCivLabor?.sharedLaborPool ?? sys.workforce));
  const commercialGold =
    ((shopGold * customers +
      (stat.banks * 4.5 +
        stat.businessParkGoldBonus * officeMult * traitOfficeMult +
        stat.dataCenterGoldBonus * dataCenterMult * traitOfficeMult) *
        clients +
      ecoBonusGold) *
      ecoShopMult *
      tpSpilloverMult *
      bankTradeMult +
      stat.themeParkGoldBonus * tpAttendanceMult +
      stat.leisureGoldBonus +
      stat.packTourismGoldBonus +
      stat.offices * 5.8 * macroOfficeMult * officeMult * traitOfficeMult * clients +
      trainStationWt * 3.4 +
      grandCentralWt * 7.5 +
      airportWt * 4.2 +
      stat.stockExchanges * 9.0 +
      spaceportWt * 12.0 * spaceMult +
      stat.plazaComGoldBonus +
      stat.cobbleMarketBonus +
      stat.techBonus * officeMult * traitOfficeMult +
      stat.dataCenterTechBonus * dataCenterMult +
      districtTourismBonus +
      postOfficeWt * 2.6 +
      stat.museums * 4.5 * heritageTourismMult +
      venueGold * customers * traitNightlifeMult +
      stat.skyNeedles * 5.0 +
      stat.servicePlazaGold +
      borderTourismGold * heritageTourismMult) *
    staffing *
    staffed *
    retail *
    powerBoost *
    roadPenalty *
    exchangeGoldMult *
    factionMods.comTaxGoldMult *
    nightOwlRetailMult *
    disasterMods.commercialIncomeMult;
  const industrialAndCivicGold =
    (0.6 +
      (stat.townhouses * 0.9 + stat.villas * 1.8 + stat.apartments * 2.2) * (1 - market * (1 - HOME_RENT_SHARE)) +
      (stat.workshops * 1.2 +
        stat.warehouses * 2.8 +
        stat.factories * 4.8 +
        stat.forges * 2.2 +
        stat.specialtyIndGoldBonus +
        stat.pharmaLabGoldBonus * pharmaMult +
        stat.electronicsGoldBonus * electronicsMult) *
        indOutputMult *
        ecoProcessorMult *
        sales *
        staffed *
        disasterMods.industrialOutputMult +
      stat.docks * 2.2 * traitPortMult * disasterMods.coastalIncomeMult +
      (fishChain ? fishChain.canneryExportGoldPerTick * traitPortMult : 0) +
      theaterWt * 2.4 +
      stat.universities * 1.5 +
      stadiumWt * 5.5 +
      operaWt * 3.0 +
      manorWt * 3.2 +
      stat.courthouses * 2.0 +
      lighthouseGold(stat)) *
    staffing;
  const megaWonderGold =
    (stat.hasSolarColossus ? 12 : 0) +
    (stat.hasPoseidonHarbor ? 16 : 0) +
    (stat.hasTitanFoundry ? 16 : 0);
  const commuteStats = civ.commuteStats ?? ctx.commuteStatsByCiv?.get(civ.id);
  const tollIncome = commuteStats
    ? Math.min(
        55,
        commuteStats.totalTollGold * 0.35 + (commuteStats.congestionZoneGold ?? 0) * 0.45
      )
    : 0;
  const transitNet = commuteStats
    ? Math.max(
        -commuteStats.transitUpkeepGold * 0.25,
        (commuteStats.transitFareGold - commuteStats.transitUpkeepGold) * 0.25
      )
    : 0;
  const dealsEff = computeActiveDealsEffects(civ);
  const regionalCompGold = civ.regionalCompetition?.competitionGoldPerTick ?? 0;
  const fallbackTourUpkeep =
    stat.regionalAirports * 2.5 +
    stat.intlAirports * 6.0 +
    stat.cruiseTerminals * 3.0 +
    stat.tourBusDepots * 1.5;
  const tourismGrossGold = tourEcon
    ? tourEcon.grossTourismGold
    : (tourRep?.totalTourismGold ?? 0);
  const tourismUpkeepGold = tourEcon
    ? tourEcon.infrastructureUpkeepGold
    : fallbackTourUpkeep;
  const tourismNetGold = tourEcon
    ? tourEcon.netTourismGold
    : Number((tourismGrossGold - tourismUpkeepGold).toFixed(2));
  const tourismLoopGold = tourismNetGold;
  const curationLoreBonus = sys.archaeology?.totalLoreBonus ?? civ.archaeology?.totalLoreBonus ?? 0;
  const curationFaithBonus = sys.archaeology?.totalFaithBonus ?? civ.archaeology?.totalFaithBonus ?? 0;
  const peakingFuelCost = civ.utilityPeakReport?.peakingFuelCostGold ?? 0;
  const rawMobilizationCost = civ.hazardReport?.mobilizationUpkeepGold ?? 0;
  // Checked together with the peaking fuel bill so the two can't jointly push the treasury negative. An unpaid
  // mode is stood down to Standby before the next hazard roll (disasters.ts standDownUnpaidEmergencyModes).
  const mobilizationCost =
    civ.gold >= rawMobilizationCost + peakingFuelCost ? rawMobilizationCost : 0;
  const baseNetGold =
    commercialGold +
    industrialAndCivicGold +
    tradeGold +
    seaportReport.goldPerTick *
      macroSeaportMult *
      sanctions.exportDragMult *
      getIncomingLeveragedSanctionDrag(ctx, civ) *
      traitPortMult *
      disasterMods.coastalIncomeMult +
    (civ.waterfront?.arcadeIncome ?? 0) + // [feat-living-waterfronts] arcade pier income
    contractGold +
    (labor?.netWageTaxGold ?? 0) +
    regionalCompGold +
    tourismLoopGold +
    (festBonuses?.goldBonus ?? 0) +
    megaWonderGold +
    tollIncome +
    transitNet +
    dealsEff.goldPerTick +
    sys.taxGoldPerTick * exchangeGoldMult * factionMods.comTaxGoldMult -
    sys.ordinanceUpkeepPerTick -
    pensionCostGold +
    (civ.wonderBuilt ? 6 : 0);
  // Peaking fuel, emergency mobilization and running costs are charged after the income floor so they draw on the treasury.
  // The floor is for civs without running costs; a city that pays its way can also lose money. It fades out with the
  // phase-in, so an old save that leaned on it is not in the red the moment it loads.
  const pays = paysRunningCosts(ctx, civ);
  const tally = { ...stat.runningCosts };
  if (pays) addTransitRunningCost(tally, ctx, civ);
  const ramp = runningCostRamp(civ.cityBills, ctx.totalTicks);
  const running = runningCostsNow(pays ? tally : emptyRunningCostTally(), ramp, getMayorMandateModifiers(civ).upkeepMult);
  const income = baseNetGold > 0 ? baseNetGold * charterMods.goldMult : baseNetGold;
  const floored = Math.max(0.2, income);
  const gold = (pays ? floored + (income - floored) * ramp : floored) - running.total - peakingFuelCost - mobilizationCost;
  const eduBudgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'education'); // [review-fix]
  const lore =
    (1.6 +
      shrineWt * 2.4 +
      stat.markets * 1.4 +
      stat.banks * 1.2 +
      stat.villas * 1.4 +
      stat.emporiums * 2.2 +
      stat.offices * 3.2 * officeMult +
      (stat.schools * 2.4 +
        stat.highSchools * 4.6 +
        stat.academies * (4.2 + eraWeight(civ.era) * 1.2) +
        stat.universities * 6.5) *
        eduBudgetMult +
      (civ.educationReport?.ladderTier === 3 ? 3.0 * eduBudgetMult : 0) +
      theaterWt * 1.8 +
      operaWt * 4.5 +
      biodomeWt * 4.0 * domeMult +
      manorWt * 2.0 +
      airportWt * 1.8 +
      stat.stockExchanges * 4.5 +
      spaceportWt * 11.0 * spaceMult +
      sanctumWt * 2.8 * mageMult +
      stat.hospitals * 1.4 +
      postOfficeWt * 0.8 +
      libraryWt * 4.2 +
      scienceHallWt * 6.5 +
      lectureHallWt * 4.8 +
      stat.campusDorms * 1.5 +
      stat.campusQuads * 1.2 +
      stat.campusDistrictLoreBonus +
      stat.museums * 5.0 +
      stat.cathedrals * 3.0 +
      curationLoreBonus +
      stat.skyNeedles * 2.0 +
      stat.specialtyLoreBonus +
      stat.observatoryLoreBonus +
      stat.businessParkLoreBonus * officeMult +
      stat.dataCenterLoreBonus * dataCenterMult +
      stat.pharmaLabLoreBonus * pharmaMult +
      stat.electronicsLoreBonus * electronicsMult +
      stat.techBonus * 0.65 * officeMult +
      stat.dataCenterTechBonus * 0.65 * dataCenterMult +
      Math.min(18, civ.population * 0.12) +
      (stat.hasSolarColossus ? 12 : 0) +
      (stat.hasWorldTree ? 12 : 0) +
      (civ.wonderBuilt ? 5 : 0)) *
    deityMods.knowledgeMult *
    factionMods.loreMult *
    campusLoreMult;
  const structureFaith =
    shrineWt * 0.9 +
    theaterWt * 0.6 +
    operaWt * 1.4 +
    manorWt * 1.0 +
    spaceportWt * 2.2 * spaceMult +
    sanctumWt * 1.2 * mageMult +
    stat.wonders * 2.5 +
    stat.cathedrals * 2.6 +
    stat.campusChapels * 1.5 +
    curationFaithBonus +
    (stat.hasSolarColossus ? 4.5 : 0) +
    (stat.hasPoseidonHarbor ? 1.5 : 0) +
    (stat.hasTitanFoundry ? 2.0 : 0) +
    (stat.hasWorldTree ? 5.0 : 0) +
    (festBonuses?.faithBonus ?? 0);
  const chosenFaith =
    ((civ.id === ctx.chosenCivId ? 2.5 : 0) + structureFaith) *
    deityMods.faithRateMult *
    factionMods.faithMult *
    charterMods.faithMult *
    getMayorMandateModifiers(civ).faithMult;
  // Coal Mines: a flat load from each seam that still has coal (no staffing or power factor), never more than the seam
  // holds. A city from before coal existed has no stockpile to add it to, so it digs nothing, and only the player's
  // city digs at all (see civMinesCoal).
  let coal = 0;
  if (civMinesCoal(ctx, civ)) {
    for (let i = 0; i < stat.coalSeams.length; i++) {
      const seam = stat.coalSeams[i];
      if (seam.resourceNode === 'coal' && seam.resourceAmount > 0) {
        coal += Math.min(COAL_MINE_YIELD_PER_TICK, seam.resourceAmount);
      }
    }
  }
  // Oil Derricks: the same flat load per field that still has oil, never more than the field holds. Reads only.
  let oil = 0;
  if (civPumpsOil(ctx, civ)) {
    for (let i = 0; i < stat.oilFields.length; i++) {
      const field = stat.oilFields[i];
      if (field.resourceNode === 'oil' && field.resourceAmount > 0) {
        oil += Math.min(OIL_DERRICK_YIELD_PER_TICK, field.resourceAmount);
      }
    }
  }
  return {
    food,
    foodConsumed,
    netFood,
    wood,
    stone,
    coal,
    oil,
    gold,
    running,
    shopCapacity,
    spending,
    tourismGrossGold,
    tourismUpkeepGold,
    tourismNetGold,
    lore,
    structureFaith,
    chosenFaith,
  };
}

function evaluateTileUpgradeFactors(
  ctx: WorldContext,
  t: Tile
): {
  hasRoad: boolean;
  hasWater: boolean;
  hasSupply: boolean;
  hasCivicAura: boolean;
  needsPower: boolean;
  hasPower: boolean;
} {
  const { x, y, ownerCivId: ownerId } = t;
  const hasRoad =
    Boolean(t.roadConnected) ||
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      1.6,
      (s) =>
        s.buildProgress >= 100 &&
        (isRoadPassable(s) ||
          s.structure === 'town_hall' ||
          s.structure === 'pedestrian_street' ||
          s.structure === 'transit_depot' ||
          s.structure === 'metro_station' ||
          Boolean(s.hasSubwayStation))
    );
  const hasWater =
    t.moisture >= 40 ||
    (Boolean(t.roadConnected) && Boolean(t.watered)) ||
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      3.2,
      (s) => s.elevation === 0 || hasWaterConduit(s)
    );
  const ownerCiv = ownerId !== null ? ctx.getCiv(ownerId) : undefined;
  const needsPower = Boolean(ownerCiv && ownerCiv.era >= 2);
  const hasPower = Boolean(t.powered);
  const hasSupply =
    t.structure === 'farm'
      ? t.fertility >= 55 ||
        hasNearbyTile(
          ctx.tiles,
          x,
          y,
          4.5,
          (s) => s.ownerCivId === ownerId && s.buildProgress >= 100 && s.structure === 'granary'
        )
      : hasNearbyTile(
          ctx.tiles,
          x,
          y,
          4.5,
          (s) =>
            s.ownerCivId === ownerId &&
            s.buildProgress >= 100 &&
            (s.structure === 'granary' ||
              s.structure === 'market' ||
              s.structure === 'warehouse' ||
              s.structure === 'freight_depot' ||
              s.structure === 'rail_transfer_yard' ||
              s.structure === 'refinery' ||
              s.structure === 'cargo_quay' ||
              s.structure === 'emporium' ||
              s.structure === 'department_store' ||
              s.structure === 'food_plant' ||
              s.structure === 'brewery' ||
              s.structure === 'furniture_mill' ||
              s.structure === 'textile_plant' ||
              s.structure === 'electronics_plant' ||
              s.structure === 'logistics_hub' ||
              s.structure === 'pharma_lab' ||
              s.structure === 'auto_plant' ||
              s.structure === 'steel_mill' ||
              s.structure === 'semiconductor_fab' ||
              ((t.structure === 'market' ||
                t.structure === 'bank' ||
                t.structure === 'emporium' ||
                t.structure === 'bistro' ||
                t.structure === 'grocer' ||
                t.structure === 'taproom' ||
                t.structure === 'cocktail_bar' ||
                t.structure === 'boutique_arcade' ||
                t.structure === 'business_park' ||
                t.structure === 'showroom' ||
                t.structure === 'data_center' ||
                t.structure === 'department_store') &&
                (s.structure === 'town_hall' ||
                  s.structure === 'dock' ||
                  s.structure === 'cargo_seaport' ||
                  s.structure === 'ferry_terminal')))
        );
  const isResTarget = isResidentialServiceTarget(t);
  const hasCivicAura =
    t.blessedTimer > 0 ||
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      5.0,
      (s) =>
        s.ownerCivId === ownerId &&
        s.buildProgress >= 100 &&
        ((isResTarget &&
          (s.structure === 'hospital' ||
            s.structure === 'school' ||
            s.structure === 'high_school' ||
            s.structure === 'academy' ||
            s.structure === 'library' ||
            s.structure === 'science_hall' ||
            s.structure === 'lecture_hall' ||
            s.structure === 'university')) ||
          s.structure === 'amphitheater' ||
          s.structure === 'gallery_loft' ||
          s.structure === 'shrine' ||
          s.structure === 'park' ||
          s.structure === 'campsite' ||
          s.structure === 'naturist_camp' ||
          s.structure === 'beach_resort' ||
          s.structure === 'zoo' ||
          s.structure === 'theme_park_gate' ||
          s.structure === 'roller_coaster' ||
          s.structure === 'ferris_wheel' ||
          s.structure === 'water_park' ||
          s.structure === 'theme_plaza' ||
          s.structure === 'power_plant' ||
          s.structure === 'metro_station' ||
          Boolean(s.hasSubwayStation) ||
          s.structure === 'stadium' ||
          s.structure === 'arena' ||
          s.structure === 'art_museum' ||
          s.structure === 'natural_history_museum' ||
          s.structure === 'opera_house' ||
          s.structure === 'botanical_dome' ||
          s.structure === 'mayors_manor' ||
          s.structure === 'grand_central' ||
          s.structure === 'grand_central_hall' ||
          s.structure === 'stock_exchange' ||
          s.structure === 'courthouse' ||
          s.structure === 'museum' ||
          s.structure === 'cathedral' ||
          s.structure === 'observation_tower' ||
          s.structure === 'spaceport' ||
          s.structure === 'wonder' ||
          isMegaWonder(s.structure))
    );
  return { hasRoad, hasWater, hasSupply, hasCivicAura, needsPower, hasPower };
}

export interface EconomyBreakdown {
  foodPerTick: number;
  foodConsumedPerTick: number;
  netFoodPerTick: number;
  woodPerTick: number;
  stonePerTick: number;
  /** Tons of coal the Coal Mines dig each tick (0 for a city with no coal stock). */
  coalPerTick: number;
  /** Gold the coal stockpile sells for this tick, after this tick's digging is added (0 for a city with no coal stock). */
  coalSalesGoldPerTick: number;
  /** Tons of oil the Oil Derricks pump each tick (0 for a city with no oil stock). */
  oilPerTick: number;
  /** Gold the oil stockpile sells for this tick, after this tick's pumping is added (0 for a city with no oil stock). */
  oilSalesGoldPerTick: number;
  /** True while a finished Oil Refinery stands: oil sells at the refined price. [feat-resource-deposits-oil] */
  oilRefined: boolean;
  /** Tons of oil the gas power plants burned in place of gold on the last bill (0 for a city with no oil stock). */
  oilBurnedPerTick: number;
  /**
   * Food a tick the player's fishing boats have been landing from shoals, smoothed and to one decimal. 0 for a rival, and 0
   * right after a load (the rate is never saved). It is on top of `netFoodPerTick`, which stays a pure function of buildings.
   * [feat-resource-deposits-fish-game]
   */
  fishingPerTick: number;
  /** The same for the player's hunters: food a tick brought home from deer. 0 for a rival and right after a load. */
  huntingPerTick: number;
  /** The player's finished Hunting Lodges (0 for a rival), for the Food chip's tooltip. */
  huntingLodges: number;
  /** Net gold a tick from the economy step, after `runningCostsPerTick`. */
  goldPerTick: number;
  /** What buildings, roads and services cost to run this tick (0 for a civ that does not pay). */
  runningCostsPerTick: number;
  /** What the city market sold less what it bought last tick (sim/cityMarket.ts). Not inside `goldPerTick`. */
  marketGoldPerTick: number;
  /** What it delivered, sold and let spoil last tick. Not inside the food, wood and stone rates above. */
  marketWoodPerTick: number;
  marketStonePerTick: number;
  marketFoodBoughtPerTick: number;
  marketFoodSoldPerTick: number;
  marketFoodSpoiledPerTick: number;
  taxGoldPerTick: number;
  ordinanceUpkeepPerTick: number;
  tradeGoldPerTick: number;
  tourismGrossGoldPerTick: number;
  tourismUpkeepGoldPerTick: number;
  tourismNetGoldPerTick: number;
  lorePerTick: number;
  faithPerTick: number;
  systems: CitySystemsReport;
  counts: {
    residential: number;
    commercial: number;
    industrial: number;
    farms: number;
    civic: number;
    defense: number;
    roads: number;
    blueprints: number;
  };
}

/**
 * Computes passive per-tick resource yields and grouped district counts for a civilization.
 */
export function computeEconomyBreakdown(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport,
  statOpt?: { stat: CivStructureCounts; wonderPresent: boolean }
): EconomyBreakdown {
  let stat: CivStructureCounts;
  let wonderPresent = civ.wonderBuilt;
  let pendingResCells = 0;
  let pendingComCells = 0;
  let pendingIndCells = 0;
  if (statOpt) {
    stat = statOpt.stat;
    wonderPresent = wonderPresent || statOpt.wonderPresent;
  } else {
    stat = createEmptyCounts();
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = ctx.tiles[y][x];
        if (t.ownerCivId !== civ.id || t.structure === 'none' || t.structure === 'ruins') continue;
        if (t.buildProgress < 100) {
          if (isMultiTilePrimary(t)) {
            stat.blueprints++;
            const zCat = getStructureZoneCategory(t.structure);
            if (zCat !== 'none') {
              const { w: mw, h: mh } = getMultiTileSize(t);
              const area = mw * mh;
              if (zCat === 'residential') pendingResCells += area;
              else if (zCat === 'commercial') pendingComCells += area;
              else if (zCat === 'industrial') pendingIndCells += area;
            }
          }
          continue;
        }
        accumulateStructureCount(ctx, stat, t);
        if (t.viaductHalt === true && isViaductStation(t)) stat.trainStations++;
        if (t.structure === 'wonder') wonderPresent = true;
      }
    }
  }

  let tradeGold = 0;
  for (const r of ctx.tradeRoutes) tradeGold += tradeRouteGoldFor(ctx, r, civ.id);

  const sys = sysOpt ?? evaluateCitySystems(ctx).get(civ.id) ?? createEmptyReport(ctx, civ);
  const effectiveCiv = wonderPresent === civ.wonderBuilt ? civ : { ...civ, wonderBuilt: wonderPresent };
  const raw = computeRawYields(ctx, effectiveCiv, stat, tradeGold, sys);
  const exchangeGoldMult = stat.stockExchanges > 0 ? 1.18 : 1.0;
  const round1 = (v: number): number => Math.round(v * 10) / 10;
  const market = usesCityMarket(ctx, civ) ? civ.cityMarket : undefined;
  const landedRate = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? round1(v) : 0);

  return {
    foodPerTick: round1(raw.food),
    foodConsumedPerTick: round1(raw.foodConsumed),
    netFoodPerTick: round1(raw.netFood),
    woodPerTick: round1(raw.wood),
    stonePerTick: round1(raw.stone),
    coalPerTick: round1(raw.coal),
    // The same sale the income step makes, worked out on the stock it will hold after digging; nothing is changed here.
    coalSalesGoldPerTick: civMinesCoal(ctx, civ)
      ? round1(
          coalSaleForPolicy(
            coalLeftForSale(civ) + raw.coal,
            civ.coalTradePolicy ?? 'export'
          ).gold
        )
      : 0,
    oilPerTick: round1(raw.oil),
    // The same sale the income step makes, at the refined price while a finished Refinery stands, on what is left after the
    // gas plants burn their oil and the derricks pump.
    oilSalesGoldPerTick: civPumpsOil(ctx, civ)
      ? round1(
          oilSaleForPolicy(
            oilLeftForSale(civ, civ.gasOilBurnedTons ?? 0) + raw.oil,
            stat.refineries > 0,
            civ.oilTradePolicy ?? 'export'
          ).gold
        )
      : 0,
    oilRefined: civPumpsOil(ctx, civ) && stat.refineries > 0,
    oilBurnedPerTick: civPumpsOil(ctx, civ) ? round1(Math.min(civ.gasOilBurnedTons ?? 0, civ.oil ?? 0)) : 0,
    // [feat-resource-deposits-fish-game] Only the player's boats and hunters land food; an unset, damaged or negative rolling
    // rate (a fresh load has none) counts as 0.
    fishingPerTick: civFishesShoals(ctx, civ) ? landedRate(civ.fishingRate) : 0,
    huntingPerTick: civFishesShoals(ctx, civ) ? landedRate(civ.huntingRate) : 0,
    huntingLodges: civFishesShoals(ctx, civ) ? stat.huntingLodges : 0,
    goldPerTick: round1(raw.gold),
    marketGoldPerTick: round1((market?.goldEarned ?? 0) - (market?.goldSpent ?? 0)),
    marketWoodPerTick: round1(market?.bought.wood ?? 0),
    marketStonePerTick: round1(market?.bought.stone ?? 0),
    marketFoodBoughtPerTick: round1(market?.bought.food ?? 0),
    marketFoodSoldPerTick: round1(market?.foodSold ?? 0),
    marketFoodSpoiledPerTick: round1(market?.foodSpoiled ?? 0),
    runningCostsPerTick: round1(raw.running.total),
    taxGoldPerTick: round1(
      sys.taxGoldPerTick * exchangeGoldMult * getFactionYieldModifiers(effectiveCiv).comTaxGoldMult
    ),
    ordinanceUpkeepPerTick: round1(sys.ordinanceUpkeepPerTick),
    tradeGoldPerTick: round1(tradeGold),
    tourismGrossGoldPerTick: round1(raw.tourismGrossGold),
    tourismUpkeepGoldPerTick: round1(raw.tourismUpkeepGold),
    tourismNetGoldPerTick: round1(raw.tourismNetGold),
    lorePerTick: round1(raw.lore),
    faithPerTick: round1(raw.chosenFaith),
    systems: sys,
    counts: {
      residential:
        Math.max(
          stat.resLotCells,
          Math.round(stat.houses + stat.townhouses + stat.villas + stat.apartments)
        ) + pendingResCells,
      commercial:
        Math.max(
          stat.comLotCells,
          Math.round(
            stat.markets +
              stat.taverns +
              stat.banks +
              stat.emporiums +
              stat.offices +
              stat.specialtyComCount +
              stat.nightlifeVenues +
              stat.docks +
              stat.cargoSeaports +
              stat.airports +
              stat.grandHotels +
              stat.stockExchanges +
              stat.spaceports
          )
        ) + pendingComCells,
      industrial:
        Math.max(
          stat.indLotCells,
          Math.round(
            stat.mills +
              stat.mines +
              stat.coalMines +
              stat.oilDerricks +
              stat.workshops +
              stat.warehouses +
              stat.factories +
              stat.forges +
              stat.specialtyIndCount
          )
        ) + pendingIndCells,
      farms: stat.farms,
      civic:
        stat.halls +
        stat.shrines +
        stat.schools +
        stat.highSchools +
        stat.academies +
        stat.universities +
        stat.libraries +
        stat.campusDorms +
        stat.scienceHalls +
        stat.lectureHalls +
        stat.campusQuads +
        stat.campusFields +
        stat.theaters +
        stat.sanctums +
        stat.granaries +
        stat.hospitals +
        stat.aqueducts +
        stat.parks +
        stat.beachResorts +
        stat.zoos +
        stat.themeParkCount +
        stat.powerPlants +
        stat.substations +
        stat.transitDepots +
        stat.metroStations +
        stat.trainStations +
        stat.fireStations +
        stat.policeStations +
        stat.recyclingCenters +
        stat.compostYards +
        stat.plasmaGasifiers +
        stat.stadiums +
        stat.operaHouses +
        stat.biodomes +
        stat.manors +
        stat.grandCentrals +
        stat.ferryTerminals +
        stat.regionalAirports +
        stat.intlAirports +
        stat.cruiseTerminals +
        stat.tourBusDepots +
        stat.courthouses +
        stat.postOffices +
        stat.museums +
        stat.cathedrals +
        stat.skyNeedles +
        stat.servicePlazas +
        stat.megaWonders +
        stat.wonders,
      defense: stat.barracks + stat.towers + stat.citadels + stat.seaForts + stat.walls,
      roads: stat.roads,
      blueprints: stat.blueprints,
    },
  };
}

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

/**
 * Health lost to plagued tiles: 8 per tile in a town of up to 40 homes (unchanged), scaled down by city size
 * beyond that so a metropolis is hit by the share of its city that is sick, not the raw tile count. Capped at
 * 40. (Unscaled, 24 plagued tiles in the ~600-building showcase cost -192 health and crashed it below 25.)
 */
export function plagueHealthPenalty(plaguedTiles: number, totalHousing: number): number {
  if (plaguedTiles <= 0) return 0;
  const sizeScale = Math.min(1, 40 / Math.max(40, totalHousing));
  return Math.min(40, Math.round(plaguedTiles * 8 * sizeScale));
}

/**
 * Mean market score (0..100) of a city's homes below which people start to leave. A healthy city's homes average
 * 40..60 (residential desirability starts at 35 and is lifted by land value, jobs and services), so 30 only trips for a
 * city whose homes are polluted, unsafe, far from jobs and short of services together.
 */
export const EMIGRATION_HOME_SCORE_FLOOR = 30;
/**
 * Share of the city's residents that leave per tick when the homes score 0 (0.2% a tick, about 17% a pace year at the
 * very worst, and half that at a mean score of 15). It is a drift, not a stampede: newcomers are not turned away, so a city
 * that is growing fast keeps growing and only one whose growth has stalled (housing full, jobs short) actually shrinks.
 */
export const EMIGRATION_MAX_RATE = 0.002;

/**
 * 0 when the homes' mean score is at or above the floor, rising linearly to 1 at a score of 0. Only the market score
 * of the homes drives it, so it works with every crisis switched off.
 */
export function emigrationPoorness(avgHomeScore: number | undefined): number {
  if (avgHomeScore === undefined || !Number.isFinite(avgHomeScore)) return 0;
  return clamp((EMIGRATION_HOME_SCORE_FLOOR - avgHomeScore) / EMIGRATION_HOME_SCORE_FLOOR, 0, 1);
}

/**
 * Population change per tick. `avgHomeScore` (the mean desirability of the civ's finished homes, from the zone pass)
 * adds a slow drift away from a city whose homes have become undesirable: up to EMIGRATION_MAX_RATE of the residents
 * leave each tick, in proportion to how far the score sits below EMIGRATION_HOME_SCORE_FLOOR. Omitted or at or above the
 * floor, the result is exactly the old growth rule.
 */
export function computeProjectedPopDelta(
  civ: Civilization,
  desirabilityScore: number,
  openJobs: number,
  plaguedTiles = 0,
  overrideVacancy?: number,
  growthMult = 1.0,
  avgHomeScore?: number
): number {
  const base = projectedGrowth(civ, desirabilityScore, openJobs, plaguedTiles, overrideVacancy, growthMult);
  const poor = emigrationPoorness(avgHomeScore);
  if (poor <= 0) return base;
  const residents = Number.isFinite(civ.residents) ? civ.residents : civ.population;
  return Number((base - residents * EMIGRATION_MAX_RATE * poor).toFixed(1));
}

function projectedGrowth(
  civ: Civilization,
  desirabilityScore: number,
  openJobs: number,
  plaguedTiles: number,
  overrideVacancy: number | undefined,
  growthMult: number
): number {
  const prevResidents = Number.isFinite(civ.residents) ? civ.residents : civ.population;
  const vacancy = overrideVacancy !== undefined ? overrideVacancy : civ.housingCap - prevResidents;

  const plagueCrisisThreshold = Math.max(4, Math.round(prevResidents * 0.015));
  if (civ.food < 5 || civ.health < 25 || plaguedTiles > plagueCrisisThreshold) {
    return -Number(Math.min(Math.max(0, prevResidents - 1), 1.4 + plaguedTiles * 0.35).toFixed(1));
  }
  if (vacancy < -8) {
    return -Number(Math.min(-vacancy, 0.6).toFixed(1));
  }
  if (vacancy <= 0 || civ.food < 10 || civ.health < 30) {
    return 0;
  }

  const desireMult = clamp((desirabilityScore - 22) / 38, 0.35, 2.1);
  const fillRate = desirabilityScore >= 78 ? 0.28 : desirabilityScore >= 58 ? 0.2 : 0.12;
  const jobMagnet = openJobs > 0 ? Math.min(10, openJobs * 0.15) : openJobs < -15 ? -1.0 : 0;
  const clinicMult = civ.ordinances?.free_clinics ? 1.12 : 1.0;
  const safeGrowthMult = Math.max(0.2, Number.isFinite(growthMult) ? growthMult : 1.0);
  const rawDelta = Math.max(
    0.8,
    (2.2 + vacancy * fillRate + jobMagnet + (eraWeight(civ.era) - 1) * 0.65) *
      desireMult *
      clinicMult *
      safeGrowthMult
  );
  return Number(Math.min(vacancy, rawDelta).toFixed(1));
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
          getStructureZoneCategory(t.structure) === 'residential'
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
 * AI growth tuning. Measured before this existed (headless sims): AI civs planned once per two ticks, only with
 * < 2 blueprints, one structure per plan, so the cadence (not resources) capped them; Gold piled up to 50-100k
 * unused, every service building stayed at one copy however big the city got, the town-hall cap was a flat 2 and the
 * rosters were identical for every civ all game. Everything here applies to computer civs only unless noted; the
 * player's own auto-build keeps its old pace and wishlist.
 */
export const AI_GROWTH_CFG = {
  /** Computer civs plan every tick (was every 2nd); the player's auto-build still plans every 2nd tick. */
  planEveryTicks: 1,
  playerPlanEveryTicks: 2,
  /** Concurrent blueprints: 2 + one per `popPerExtraBlueprint` pop, capped. The player stays at 2. */
  baseBlueprints: 2,
  popPerExtraBlueprint: 350,
  maxBlueprints: 5,
  playerBlueprints: 2,
  /** A treasury at or above this allows a second build in the same tick (a third at the higher mark). */
  doubleBuildGold: 1500,
  tripleBuildGold: 6000,
  /** Housing is wanted while pop + 4 + this fraction of pop reaches the cap... */
  housingMarginPopFrac: 0.04,
  /** ...but is skipped on 1 of every N plans, so services and economy are not starved by the housing branch. */
  housingSkipEvery: 3,
  /** Town halls: 2 + one per `popPerTownHall` pop, capped. A site scan is costly, so try every Nth tick. */
  townHallBase: 2,
  popPerTownHall: 900,
  maxTownHalls: 5,
  townHallTryEvery: 6,
  /**
   * Town charters, the Gold sink: past `maxTownHalls` free towns a computer civ may found `charterTowns` more, each
   * for a one-off fee of `charterGold` × (charters already bought + 1), keeping `charterReserveGold` in hand. Only
   * once its population would justify the town under the normal `popPerTownHall` rule.
   */
  charterTowns: 2,
  charterGold: 25000,
  charterReserveGold: 5000,
  /**
   * Grand charters, for very rich civs: past the `charterTowns` ordinary charters, up to `grandCharterTowns` more
   * towns at `grandCharterGold` × (grand charters already bought + 1), and only if the civ still holds its
   * comfortable treasury (see aiComfortableTreasury) after paying. The price stops rising after
   * `maxGrandCharterSteps`, so towns 8 to 12 cost 100k, 200k, 300k, 300k and 300k. Was 3 towns (a ceiling of 10):
   * by tick 900 every computer civ had 10 and sat on 80-290k Gold. At 400k and 500k no civ ever afforded town 11
   * (fee plus treasury), and saving for it (aiTownSavingGoal) only made the piles bigger.
   */
  grandCharterTowns: 5,
  grandCharterGold: 100000,
  maxGrandCharterSteps: 3,
  /** Mercenaries (see hireAiMercenaries): per-tick hires, Gold per era per hire, Gold kept, ticks between news lines. */
  mercPerTick: 2,
  mercGoldPerEra: 350,
  mercReserveGold: 8000,
  mercNewsEvery: 40,
  /**
   * Peacetime Gold sinks (see stepAiPeacetimeSpending). A computer civ's comfortable treasury is
   * `treasuryBaseGold` + `treasuryGoldPerPop` × pop. Every `budgetEvery` ticks the budget governor raises each
   * department budget by `budgetStep` (up to `budgetMax`) while the civ is at peace and holds over
   * `budgetRaiseMult` × that treasury, and lowers it back toward 100 at war or below the treasury. Upkeep for budgets
   * over 100 is billed by citySystems (about 2 × (1.4 + pop / 40) Gold a tick at 150 everywhere).
   */
  treasuryBaseGold: 20000,
  treasuryGoldPerPop: 2,
  budgetEvery: 10,
  budgetStep: 10,
  budgetMax: 150,
  budgetRaiseMult: 2,
  /**
   * Grand festivals: at peace, over `festivalTriggerMult` × the treasury and off cooldown, a computer civ pays
   * `festivalGoldBase` + `festivalGoldPerPop` × pop for a street festival (the player's costs Faith). Priced at about
   * three to four times what the festival's own Gold bonus pays back, so it is a net sink.
   */
  festivalTriggerMult: 2.5,
  festivalGoldBase: 8000,
  festivalGoldPerPop: 4,
  festivalCooldownTicks: 60,
  /**
   * Grain imports: a computer civ whose food covers fewer than `grainRunwayTicks` ticks of eating buys up to one
   * tick's eating of grain per tick at `grainGoldPerFood` Gold each, keeping `grainReserveGold`. One chronicle line
   * per `grainNewsEvery` ticks. Big cities eat far more than their farms grow, so this is a sink with a use.
   */
  grainRunwayTicks: 60,
  grainGoldPerFood: 3,
  grainReserveGold: 10000,
  grainNewsEvery: 60,
  /**
   * Saving for a town: a computer civ whose towns are full (an ordinary building found no lot within the last
   * `savingCrowdedTicks` ticks) and whose next town needs a charter holds the charter fee back from the budget
   * governor and grand festivals, as long as a town-hall site exists (rechecked every `savingSiteCheckTicks`).
   * Without this a frequent festival always spent the pile before it reached a grand charter's price, and the civ
   * stopped growing for good (seed 99 Azurea at 14,103 pop).
   */
  savingCrowdedTicks: 30,
  savingSiteCheckTicks: 20,
  /**
   * A site search that found nothing is trusted for this many ticks before that kind is searched again (any civ).
   * Planning runs every tick, and the coast / motorway / 2x2 landmark probes and a full town's wishes used to
   * rescan the whole territory every tick only to fail again: the AI site search cost 8x what it did before.
   */
  noSiteRetryTicks: 6,
  /** Farm cap for computer civs (2 + pop / 24, was capped at 7). */
  farmCap: 10,
  /**
   * Hungry farms: once a computer civ's food reserve covers fewer than `foodRunwayTicks` ticks of eating, its farm
   * cap becomes `farmCap + pop / popPerHungryFarm` (up to `maxHungryFarms`). People eat 0.045/tick each, so a 14k
   * city eats ~630/tick, far more than 10 farms grow; big civs used to run dry around tick 300.
   */
  foodRunwayTicks: 80,
  popPerHungryFarm: 250,
  maxHungryFarms: 70,
  /**
   * Agent cap: base + era step, plus pop and barracks bonuses, hard-capped per civ. `civUnitCap` replaces the old
   * `ctx.units.length >= 240` test for civ spawns: that total includes ~80 ambient wildlife and traffic vehicles, so
   * it was already full by tick ~30 and froze every roster. It now counts civ-owned, non-vehicle units only.
   */
  agentsBase: 34,
  agentsPerEra: 8,
  popPerExtraAgent: 80,
  maxExtraAgentsFromPop: 40,
  agentsPerBarracks: 2,
  maxAgentsPerCiv: 80,
  civUnitCap: 240,
  /**
   * Scaled wishlist for computer civs: target = 1 + floor(pop / popPer), capped at `max`. The old unlock gates
   * (era, minimum pop) still apply to the first copy.
   */
  scale: {
    school: { popPer: 250, max: 8 },
    highSchool: { popPer: 550, max: 5 },
    hospital: { popPer: 400, max: 6 },
    fireStation: { popPer: 350, max: 7 },
    policeStation: { popPer: 400, max: 6 },
    market: { popPer: 200, max: 10 },
    tavern: { popPer: 300, max: 5 },
    bank: { popPer: 450, max: 5 },
    emporium: { popPer: 600, max: 4 },
    factory: { popPer: 500, max: 6 },
    barracks: { popPer: 500, max: 6 },
    warehouse: { popPer: 600, max: 4 },
    workshop: { popPer: 700, max: 4 },
    forge: { popPer: 800, max: 3 },
    lumberCamp: { popPer: 600, max: 4 },
    mine: { popPer: 800, max: 3 },
    granary: { popPer: 500, max: 4 },
    academy: { popPer: 700, max: 4 },
    shrine: { popPer: 600, max: 4 },
    university: { popPer: 900, max: 4 },
    amphitheater: { popPer: 500, max: 4 },
    transitDepot: { popPer: 800, max: 4 },
    metroStation: { popPer: 700, max: 6 },
    postOffice: { popPer: 700, max: 4 },
    courthouse: { popPer: 900, max: 3 },
    recyclingCenter: { popPer: 2500, max: 4 },
    watchtower: { popPer: 700, max: 6 },
  },
} as const;

export type AiScaleKey = keyof typeof AI_GROWTH_CFG.scale;

/** Wishlist target for `key` at `pop` (computer civs). */
export function aiScaledTarget(key: AiScaleKey, pop: number): number {
  const s = AI_GROWTH_CFG.scale[key];
  return Math.min(s.max, 1 + Math.floor(Math.max(0, pop) / s.popPer));
}

/** How many blueprints a civ may have in flight at once. */
export function aiMaxBlueprints(pop: number, computer: boolean): number {
  if (!computer) return AI_GROWTH_CFG.playerBlueprints;
  return Math.min(
    AI_GROWTH_CFG.maxBlueprints,
    AI_GROWTH_CFG.baseBlueprints + Math.floor(Math.max(0, pop) / AI_GROWTH_CFG.popPerExtraBlueprint)
  );
}

/** Computer civs found more towns as they grow: 2 + floor(pop / 900), max 5. The player's auto-build stays at 2. */
export function aiTownHallCap(pop: number, computer = true): number {
  if (!computer) return 2;
  return Math.min(
    AI_GROWTH_CFG.maxTownHalls,
    AI_GROWTH_CFG.townHallBase + Math.floor(Math.max(0, pop) / AI_GROWTH_CFG.popPerTownHall)
  );
}

/**
 * Gold a computer civ must pay to found one more town when it already has `halls`: 0 under the free cap,
 * a charter fee past `maxTownHalls` (see AI_GROWTH_CFG.charter*), or Infinity when no town may be founded.
 */
export function aiTownCharterFee(halls: number, pop: number): number {
  const cfg = AI_GROWTH_CFG;
  if (halls < aiTownHallCap(pop, true)) return 0;
  const bought = halls - cfg.maxTownHalls;
  if (bought < 0 || bought >= cfg.charterTowns + cfg.grandCharterTowns) return Infinity;
  // The town must still be justified by population, as if the free cap went on growing
  if (cfg.townHallBase + Math.floor(Math.max(0, pop) / cfg.popPerTownHall) <= halls) return Infinity;
  if (bought >= cfg.charterTowns) {
    return cfg.grandCharterGold * Math.min(cfg.maxGrandCharterSteps, bought - cfg.charterTowns + 1);
  }
  return cfg.charterGold * (bought + 1);
}

/** Gold a computer civ must still hold after paying for its next town: more for a grand charter. */
export function aiCharterReserve(halls: number, pop: number): number {
  const cfg = AI_GROWTH_CFG;
  return halls - cfg.maxTownHalls >= cfg.charterTowns
    ? aiComfortableTreasury(pop)
    : cfg.charterReserveGold;
}

/** Per-civ cap on people/army units. Computer civs scale with population and barracks; the player's is unchanged. */
export function aiMaxAgentsPerCiv(era: number, pop: number, barracks: number, computer = true): number {
  const base = AI_GROWTH_CFG.agentsBase + eraWeight(era) * AI_GROWTH_CFG.agentsPerEra;
  if (!computer) return base;
  const extra =
    Math.min(AI_GROWTH_CFG.maxExtraAgentsFromPop, Math.floor(Math.max(0, pop) / AI_GROWTH_CFG.popPerExtraAgent)) +
    Math.max(0, barracks) * AI_GROWTH_CFG.agentsPerBarracks;
  return Math.min(AI_GROWTH_CFG.maxAgentsPerCiv, base + extra);
}

export interface AiPlanOpts {
  /** True for a computer-run civ (scaled wishlist, wider housing margin, town-hall growth). */
  computer: boolean;
  /** Structures already placed this tick that `stat` does not know about yet. */
  pending?: Partial<Record<StructureType, number>>;
  /** Kinds to ignore (e.g. no site found or unaffordable this tick). */
  skip?: ReadonlySet<StructureType>;
  tick: number;
  /** Site lookup shared with the build loop, so one planning pass searches each kind at most once. */
  siteFor?: (kind: StructureType) => Tile | null;
  /**
   * Set by the build loop once an ordinary building found no site this tick: the town has no free lots left.
   * A computer civ that may still found towns then tries a new town hall first instead of waiting for its
   * every-Nth-tick attempt, which a full town's other (site-less) wishes could crowd out for good.
   */
  crowded?: boolean;
}

/**
 * The AI wishlist: the first structure the civ still wants, in priority order, or null. Pure apart from the
 * site probes for coast / mine / landmark kinds.
 */
/**
 * Service capacity for AI civs (and the player's auto-build): upgrade the civ's most overloaded service station
 * (below 60% strength, under the top level) with gold, at most one a tick and only while `reserve` gold stays in
 * hand. An upgrade spends no build turn, so a city at its housing cap keeps building housing.
 */
export function aiUpgradeOverloadedService(ctx: WorldContext, civ: Civilization, reserve: number): boolean {
  let worst: { t: Tile; ratio: number } | null = null;
  for (const [idx, st] of getAllStationLoads(ctx)) {
    if (st.civId !== civ.id || st.ratio >= 0.6) continue;
    const t = ctx.tiles[Math.floor(idx / MAP_SIZE)]?.[idx % MAP_SIZE];
    if (!t || t.ownerCivId !== civ.id || serviceLevel(t) >= SERVICE_MAX_LEVEL) continue;
    if (!worst || st.ratio < worst.ratio) worst = { t, ratio: st.ratio };
  }
  if (!worst) return false;
  const level = serviceLevel(worst.t);
  const sz = getMultiTileSize(worst.t);
  const cost = serviceUpgradeCost(worst.t.structure, level, sz.w, sz.h);
  if (civ.gold < cost + reserve) return false;
  civ.gold -= cost;
  const nextLv = (level + 1) as Tile['level'];
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const cell = ctx.tiles[worst.t.y + dy]?.[worst.t.x + dx];
      if (cell && cell.structure === worst.t.structure && cell.ownerCivId === civ.id) {
        cell.level = nextLv;
        ctx.markTileDirty?.(worst.t.x + dx, worst.t.y + dy);
      }
    }
  }
  return true;
}

/**
 * Trash disposal for the AI (utilities/waste.ts `aiWasteBuildWanted`): a landfill when trash backs up in Age I,
 * an incinerator later, and a fresh landfill when the last one nears full.
 */
function pickAiWasteBuild(
  civ: Civilization,
  pick: (t: StructureType, cond: boolean) => void,
  queued: (st: StructureType) => number,
  noFossil = false
): void {
  const want = aiWasteBuildWanted(civ, queued, noFossil);
  if (want) pick(want, true);
}

/**
 * Utilities overhaul (docs/features/utilities-overhaul.md §2, workstream B): the AI's water & sewage wishes.
 * Builds a pump (or well) and water towers while water pressure is short, and a sewage plant (Age III) or an
 * outfall (Age II) while sewage goes untreated. One of each kind at a time; null when nothing is wanted.
 */
export function pickAiWaterBuild(
  civ: Civilization,
  stat: CivStructureCounts,
  pend: Partial<Record<StructureType, number>>,
  skip: ReadonlySet<StructureType> | undefined,
  siteFor: (k: StructureType) => Tile | null
): StructureType | null {
  const pop = civ.population;
  if (civ.era < 2 || pop < WATER_CFG.sewageMinPop) return null;
  const L = civ.utilityLedger;
  const open = (k: StructureType): boolean => !(skip && skip.has(k)) && (pend[k] ?? 0) + (stat.unfinished[k] ?? 0) === 0;
  const done = (lines: ReadonlyArray<{ structure: StructureType; count: number }> | undefined, k: StructureType): number =>
    lines?.find((l) => l.structure === k)?.count ?? 0;

  if (pop >= 60 && (L?.sewage.untreatedPct ?? 0) > 0) {
    if (civ.era >= 3 && open('sewage_plant') && siteFor('sewage_plant')) return 'sewage_plant';
    if (open('sewage_outfall') && siteFor('sewage_outfall')) return 'sewage_outfall';
  }

  const status = civ.utilityPeakReport?.waterStatus;
  if (status === undefined || status === 'pressurized') return null;
  const towers = done(L?.water.sources, 'water_tower');
  const wantTower = open('water_tower') && towers < Math.min(6, Math.ceil(pop / 3000));
  if (status === 'summer_drawdown' && wantTower) return 'water_tower';
  const pumps = done(L?.water.sources, 'water_pump');
  if (open('water_pump') && pumps < Math.ceil(pop / 2500) && siteFor('water_pump')) return 'water_pump';
  if (open('water_well') && done(L?.water.sources, 'water_well') < 8) return 'water_well';
  return wantTower ? 'water_tower' : null;
}

/** [review-fix] T: the schedule a civ with no tax rate at all is treated as (9 % on all three). */
const NEUTRAL_TAX_SCHED = { residentialTaxPct: 9, commercialTaxPct: 9, industrialTaxPct: 9 } as const;

/** [review-fix] E3: the homes the auto-builder places (chooseAiBuild housingKind). */
const AI_HOME_KINDS: readonly StructureType[] = ['house', 'townhouse', 'villa', 'apartment'];

/**
 * The homes a late-age city builds, in turn: mostly high-rises, with rowhouses, villas and cottages between them, so a
 * district does not fill with one kind of building and every home catalog keeps showing. Smaller homes hold fewer
 * people and city size is limited by land, so apartments keep 7 places in 10 and the mix only starts once a city is
 * big (`LATE_HOME_MIN_RESIDENTS`): a young city still needs its high-rises to grow and to found new towns
 * (docs/features/building-mix.md has the measured effect).
 */
export const LATE_HOME_CYCLE: readonly StructureType[] = [
  'apartment', 'apartment', 'townhouse', 'apartment', 'apartment', 'villa', 'apartment', 'house', 'apartment', 'apartment',
];

/** Residents a late-age city needs before it mixes smaller homes in among its apartments. */
export const LATE_HOME_MIN_RESIDENTS = 4000;

/**
 * The next home of a late-age city with `residents` people and `homes` homes (built or planned); `offset` sets civs out
 * of step.
 */
export function lateHomeKind(homes: number, offset: number, residents: number): StructureType {
  if (residents < LATE_HOME_MIN_RESIDENTS) return 'apartment';
  return LATE_HOME_CYCLE[(Math.floor(homes) + offset) % LATE_HOME_CYCLE.length];
}

export function chooseAiBuild(
  ctx: WorldContext,
  civ: Civilization,
  stat: CivStructureCounts,
  sys: CitySystemsReport,
  totalHousing: number,
  o: AiPlanOpts
): StructureType | null {
  const pop = civ.population;
  const era = civ.era;
  const pend = o.pending ?? {};
  const skip = o.skip;
  // Service capacity: a kind whose station runs below 60% at the top level (an upgrade can no longer help; see
  // aiUpgradeOverloadedService) asks for another station, capped a few over the usual target.
  const overloadedKinds = new Set<string>();
  for (const [idx, st] of getAllStationLoads(ctx)) {
    if (st.civId !== civ.id || st.ratio >= 0.6) continue;
    const t = ctx.tiles[Math.floor(idx / MAP_SIZE)]?.[idx % MAP_SIZE];
    if (t && serviceLevel(t) >= SERVICE_MAX_LEVEL) overloadedKinds.add(st.kind);
  }
  const cpu = o.computer;
  const have = (t: StructureType, v: number): number => v + (pend[t] ?? 0) + (stat.burning[t] ?? 0);
  // "One of each" wishes also count copies still under construction, or a landmark is re-wished every tick until
  // the first one finishes (and a rich civ placing 2-3 builds a tick can stack copies in one plan)
  const own = (t: StructureType, v: number): number => have(t, v) + (stat.unfinished[t] ?? 0);
  const siteFor = o.siteFor ?? ((k: StructureType) => findBuildSiteForCiv(ctx, civ, k));
  const tgt = (k: AiScaleKey): number => (cpu ? aiScaledTarget(k, pop) : 1);
  const res: { d: StructureType | null } = { d: null };
  const pick = (t: StructureType, cond: boolean | (() => boolean)): void => {
    if (res.d !== null || (skip && skip.has(t))) return;
    if (typeof cond === 'function' ? cond() : cond) res.d = t;
  };

  const pendingHousingCap =
    ((pend.house ?? 0) + (pend.townhouse ?? 0) + (pend.villa ?? 0) + (pend.apartment ?? 0)) * 7;
  // [review-fix] E2: taxes set how early and how often homes are built (budget.ts taxHousingLookahead /
  // taxHousingTurn): below 9 % the builder looks further ahead, above it some housing turns are skipped. Both are
  // exactly neutral at 9 % on all three sliders (lookahead 0, every turn allowed), so the default pace is unchanged.
  const taxSched = effectiveTaxSchedule(civ);
  const taxLookahead = taxSched ? taxHousingLookahead(taxSched, pop) : 0;
  const nearCap = cpu
    ? pop + 4 + pop * AI_GROWTH_CFG.housingMarginPopFrac + taxLookahead >= civ.housingCap + pendingHousingCap
    : pop + 4 + taxLookahead >= civ.housingCap;
  const taxPlanEvery = cpu ? AI_GROWTH_CFG.planEveryTicks : AI_GROWTH_CFG.playerPlanEveryTicks;
  const taxTurn = !taxSched || taxHousingTurn(taxSched, Math.floor(o.tick / taxPlanEvery) + civ.id);
  const housingTurn = (!cpu || (o.tick + civ.id) % AI_GROWTH_CFG.housingSkipEvery !== 0) && taxTurn;
  // [/review-fix]
  const lateHome = lateHomeKind(
    stat.houses + stat.townhouses + stat.villas + stat.apartments + (pend.house ?? 0) + (pend.townhouse ?? 0) + (pend.villa ?? 0) + (pend.apartment ?? 0),
    civ.id,
    pop
  );
  const housingKind: StructureType =
    isLateKingdoms(civ) && (cpu || civ.stone >= 22) ? lateHome : era >= 2 ? 'townhouse' : 'house';
  const charterFee = cpu ? aiTownCharterFee(have('town_hall', stat.halls), pop) : Infinity;
  const tallTowns =
    cpu &&
    (charterFee === 0 ||
      civ.gold >= charterFee + aiCharterReserve(have('town_hall', stat.halls), pop));

  // A full town (see AiPlanOpts.crowded) founds a new one before anything else
  pick('town_hall', !!o.crowded && tallTowns && era >= 2);
  const eating = sys.foodConsumedPerTick ?? 0;
  const hungry = cpu && eating > 0 && civ.food < eating * AI_GROWTH_CFG.foodRunwayTicks;
  const farmCap = !cpu
    ? 7
    : hungry
      ? Math.min(AI_GROWTH_CFG.maxHungryFarms, AI_GROWTH_CFG.farmCap + Math.floor(pop / AI_GROWTH_CFG.popPerHungryFarm))
      : AI_GROWTH_CFG.farmCap;
  pick('farm', have('farm', stat.farms) < Math.min(farmCap, 2 + Math.floor(pop / 24)));
  // Severely hungry rival civs with established farms fast-track coastal Fishing Wharves and woodland Hunting Lodges
  const foodCrisis = cpu && hungry && stat.farms >= 4 && civ.food < 20;
  pick(
    FISHING_WHARF_STRUCTURE,
    () =>
      foodCrisis &&
      own(FISHING_WHARF_STRUCTURE, stat.fishingWharves) < Math.min(2, Math.max(1, stat.halls)) &&
      !!siteFor(FISHING_WHARF_STRUCTURE)
  );
  pick(
    'hunting_lodge',
    () =>
      foodCrisis &&
      own('hunting_lodge', stat.huntingLodges) < Math.min(2, Math.max(1, stat.halls)) &&
      !!siteFor('hunting_lodge')
  );
  // Power: none yet for a sizeable town, or (Age II+) too few buildings powered while the plant count is below one
  // per ~14 housing/industry buildings (so it never adds plants the city does not need)
  const powerShort =
    (stat.powerPlants < 1 && totalHousing + stat.factories + stat.workshops >= 6) ||
    (era >= 2 &&
      (sys.poweredPct < 82 || (cpu && (civ.utilityPeakReport?.powerLoadPct ?? 0) >= 98)) &&
      have('power_plant', stat.powerPlants) < Math.ceil((totalHousing + stat.factories + stat.emporiums + 4) / 14));
  const noFossil = !cpu && isNoFossilAutoBuildActive(ctx, civ, ctx.chosenCivId);
  const pledged = cpu && hasClimatePledge(civ);
  // The player's auto-build sits at its housing cap on nearly every plan, so housing would always win; unpowered
  // housing cannot level up (the level-ups are where most housing comes from), so it powers the city first.
  // In no-fossil clean-tech scenarios, Auto-Build uses renewables and batteries instead of coal plants!
  if (!cpu && noFossil && powerShort) {
    const powerBuildingInFlight =
      (pend.solar_farm ?? 0) +
      (stat.unfinished.solar_farm ?? 0) +
      (pend.wind_turbine ?? 0) +
      (stat.unfinished.wind_turbine ?? 0) +
      (pend.battery_park ?? 0) +
      (stat.unfinished.battery_park ?? 0) >
      0;
    if (!powerBuildingInFlight) {
      const hasGen = (civ.utilityLedger?.power?.sources ?? []).some(
        (s) => s.count > 0 && s.structure !== 'battery_park'
      );
      pick('solar_farm', () => era >= 3 && !!siteFor('solar_farm'));
      pick('wind_turbine', () => !!siteFor('wind_turbine'));
      pick('battery_park', () => era >= 3 && hasGen && own('battery_park', stat.batteryParks) < 2 && !!siteFor('battery_park'));
    }
  } else {
    pick('power_plant', !cpu && !noFossil && powerShort);
  }
  // [review-fix] E3: a low-tax player city fills its homes faster and spends its stone on them; below 9 % it adds a
  // mine before the next home while stone is short (budget.ts taxWantsStoneMine).
  // [review-fix] T: at every rate the player holds a second mine while stone is short (budget.ts playerStoneMineCap);
  // with one mine wished a 9 % city's size hung on whether a duplicate wish placed a second one early.
  pick(
    'mine',
    () =>
      !cpu &&
      taxWantsStoneMine(taxSched ?? NEUTRAL_TAX_SCHED, civ.stone, own('mine', stat.mines)) &&
      !!siteFor('mine')
  );
  // [/review-fix]
  pick(housingKind, nearCap && housingTurn);
  // Urgent Era 2+ computer AI grid rescue: prevent 60-tick zero-plant blackouts and relieve >=82% peaking load with substations
  // A city in a climate accord may just have swapped its last coal plant for wind (aiClimateWorks.ts): with other
  // generation on the way it wants no coal back, and with none at all it tries wind first.
  const comingClean =
    pledged &&
    [pend, stat.unfinished].some((q) => (Object.keys(q) as StructureType[]).some((k) => isAltPowerPlant(k) && q[k]! > 0));
  const gridRescue = cpu && era >= 2 && pop >= 40 && own('power_plant', stat.powerPlants) < 1 && !comingClean;
  pick('wind_turbine', pledged && gridRescue);
  pick('power_plant', gridRescue);
  pick(
    'substation',
    cpu &&
      era >= 2 &&
      stat.powerPlants >= 1 &&
      (civ.utilityPeakReport?.powerLoadPct ?? 0) >= 82 &&
      own('substation', stat.substations) < 4
  );
  pick('lumber_camp', have('lumber_camp', stat.mills) < tgt('lumberCamp'));
  pick('workshop', have('workshop', stat.workshops) < tgt('workshop'));
  pick('granary', have('granary', stat.granaries) < tgt('granary') && stat.farms >= 2);
  pick('shrine', have('shrine', stat.shrines) < 1 + Math.floor(eraWeight(era) / 2) + (cpu ? Math.floor(pop / 600) : 0));
  pick('academy', have('academy', stat.academies) < 1 + Math.floor(eraWeight(era) / 2) + (cpu ? Math.floor(pop / 700) : 0));
  pick('dock', () => own('dock', stat.docks) < 1 && !!siteFor('dock'));
  pick('mine', () => have('mine', stat.mines) < tgt('mine') && !!siteFor('mine'));
  // AI rivals compete for strategic Coal Seams, Oil Fields, Refineries, Hunting Lodges, Fishing Wharves & Canneries
  pick('coal_mine', () => cpu && civ.coal !== undefined && own('coal_mine', stat.coalMines) < 2 && !!siteFor('coal_mine'));
  pick('oil_derrick', () => cpu && civ.oil !== undefined && era >= 2 && own('oil_derrick', stat.oilDerricks) < 2 && !!siteFor('oil_derrick'));
  pick('refinery', () => cpu && civ.oil !== undefined && era >= 3 && stat.oilDerricks >= 1 && own('refinery', stat.refineries) < 1 && !!siteFor('refinery'));
  pick('hunting_lodge', () => cpu && own('hunting_lodge', stat.huntingLodges) < Math.min(2, Math.max(1, stat.halls)) && !!siteFor('hunting_lodge'));
  pick(
    FISHING_WHARF_STRUCTURE,
    () =>
      cpu &&
      own(FISHING_WHARF_STRUCTURE, stat.fishingWharves) < Math.min(2, Math.max(1, stat.halls)) &&
      !!siteFor(FISHING_WHARF_STRUCTURE)
  );
  pick(
    CANNERY_STRUCTURE,
    () =>
      cpu &&
      era >= 2 &&
      (stat.fishingWharves >= 1 || stat.docks >= 1) &&
      own(CANNERY_STRUCTURE, stat.canneries) < Math.min(2, Math.max(1, stat.fishingWharves)) &&
      !!siteFor(CANNERY_STRUCTURE)
  );
  // The five landmarks are computer-only: the player's auto-build keeps its old wishlist (its few tries per plan
  // would otherwise be spent on landmarks it cannot site, and never reach barracks, a second town or the wonder)
  pick(
    'lighthouse',
    () => cpu && own('lighthouse', stat.lighthouses) < 1 && stat.docks >= 1 && pop >= 12 && !!siteFor('lighthouse')
  );
  pick('market', have('market', stat.markets) < Math.max(tgt('market'), !usesCityMarket(ctx, civ) ? 0 : wantedMarkets(civ.cityMarket, stat.markets)));
  pick('tavern', have('tavern', stat.taverns) < tgt('tavern') && pop >= 14);
  pick('warehouse', have('warehouse', stat.warehouses) < tgt('warehouse') && era >= 2);
  pick('bank', have('bank', stat.banks) < tgt('bank') && era >= 2 && pop >= 24);
  const aiDemo = cpu
    ? (sys.demographics ??
        (civ.demographics &&
        civ.demographics.youth + civ.demographics.workingAge + civ.demographics.seniors === pop
          ? civ.demographics
          : undefined))
    : undefined;
  const wfTiers = sys.workforceTiers ?? civ.workforce;
  const staffingShort = Boolean(cpu && wfTiers && wfTiers.highEraStaffingMult < 0.85);
  const unslottedRelics = civ.archaeology
    ? civ.archaeology.artifacts.filter((a) => !a.slottedAt).length
    : 0;
  const baseSchoolTarget =
    cpu && aiDemo && aiDemo.schoolDemandFactor < 0.95
      ? Math.max(1, Math.floor(tgt('school') * aiDemo.schoolDemandFactor))
      : tgt('school');
  const schoolTarget = staffingShort ? baseSchoolTarget + 1 : baseSchoolTarget;
  const highSchoolTarget = staffingShort ? tgt('highSchool') + 1 : tgt('highSchool');
  const universityTarget = staffingShort ? tgt('university') + 1 : tgt('university');
  const seniorCareBoost = Boolean(cpu && aiDemo && aiDemo.seniorCareDemandFactor >= 1.25);
  const hospitalTarget =
    tgt('hospital') + (seniorCareBoost && totalHousing > 0 && aiDemo!.hospitalAccessPct < 65 ? 1 : 0);
  const parkTarget =
    1 +
    Math.floor((totalHousing + stat.factories) / 5) +
    (seniorCareBoost && aiDemo!.parkAccessPct < 60 ? 1 : 0);
  const transitTarget =
    tgt('transitDepot') + (seniorCareBoost && aiDemo!.transitAccessPct < 55 ? 1 : 0);

  pick(
    'hospital',
    (have('hospital', stat.hospitals) < hospitalTarget ||
      (overloadedKinds.has('health') && have('hospital', stat.hospitals) < hospitalTarget + 3)) &&
      (pop >= 10 || stat.plaguedTiles > 0)
  );
  // Only cemeteries that still take burials count, so a full one is replaced (and not twice while it is being built).
  pick(
    'cemetery',
    pop >= 120 &&
      own('cemetery', stat.openCemeteries) <
        Math.max(1, Math.floor(pop / 800) + (civ.deathcareReport?.status !== 'healthy' ? 1 : 0))
  );
  pick(
    'crematorium',
    era >= 3 &&
      pop >= 200 &&
      civ.deathcareReport !== undefined &&
      civ.deathcareReport.status !== 'healthy' &&
      have('crematorium', stat.crematoria) < 1 + Math.floor(pop / 1200)
  );
  pick(
    'homeless_shelter',
    era >= 2 &&
      (civ.homelessnessReport?.homelessnessRatePct ?? 0) >= 4 &&
      have('homeless_shelter', stat.homelessShelters) < 1 + Math.floor((civ.homelessCount ?? 0) / 60)
  );
  pick(
    'aqueduct',
    (stat.aqueducts < 2 && totalHousing >= 3) ||
      (sys.waterStageActive &&
        sys.wateredPct < 82 &&
        have('aqueduct', stat.aqueducts) < Math.ceil((totalHousing + stat.factories + stat.markets + 4) / 12))
  );
  const aiWater = pickAiWaterBuild(civ, stat, pend, skip, siteFor);
  if (aiWater) pick(aiWater, true);
  pick(
    'park',
    have('park', stat.parks) < parkTarget &&
      (sys.avgPollution >= 12 || totalHousing >= 5 || (seniorCareBoost && aiDemo!.parkAccessPct < 60))
  );
  const queued = (k: StructureType): number => (pend[k] ?? 0) + (stat.unfinished[k] ?? 0);
  const wantPower = powerShort || (pledged && wantsCleanPower(ctx, civ, queued));
  pickAiPowerSource(pick, civ, era, sys.avgPollution, skip, pend, stat.unfinished, wantPower, noFossil, pledged);
  // Expansion: computer civs found more towns as they grow (the cap is a function of pop). Site scans are costly.
  pick('town_hall', tallTowns && era >= 2 && o.tick % AI_GROWTH_CFG.townHallTryEvery === 0);
  pick(
    'school',
    (have('school', stat.schools) < schoolTarget ||
      (overloadedKinds.has('education') && have('school', stat.schools) < schoolTarget + 3)) &&
      pop >= 15
  );
  pick(
    'high_school',
    era >= 2 &&
      pop >= 42 &&
      stat.schools >= 1 &&
      (have('high_school', stat.highSchools) < highSchoolTarget ||
        (overloadedKinds.has('education') && have('high_school', stat.highSchools) < highSchoolTarget + 2))
  );
  pick(
    'fire_station',
    (have('fire_station', stat.fireStations) < tgt('fireStation') ||
      (overloadedKinds.has('fire') && have('fire_station', stat.fireStations) < tgt('fireStation') + 3)) &&
      pop >= 16
  );
  pick('transit_depot', have('transit_depot', stat.transitDepots) < transitTarget && era >= 2 && pop >= 24);
  pick(
    'police_station',
    (have('police_station', stat.policeStations) < tgt('policeStation') ||
      (overloadedKinds.has('police') && have('police_station', stat.policeStations) < tgt('policeStation') + 3)) &&
      era >= 2 &&
      pop >= 28
  );
  pick('post_office', have('post_office', stat.postOffices) < tgt('postOffice') && era >= 2 && pop >= 32);
  pick(
    'courthouse',
    have('courthouse', stat.courthouses) < tgt('courthouse') && era >= 2 && pop >= 40 && stat.policeStations >= 1
  );
  pick(
    'recycling_center',
    have('recycling_center', stat.recyclingCenters) < tgt('recyclingCenter') && era >= 2 && pop >= 30
  );
  pickAiWasteBuild(civ, pick, (st) => (pend[st] ?? 0) + (stat.unfinished[st] ?? 0), noFossil);
  pick('university', have('university', stat.universities) < universityTarget && era >= 2 && pop >= 36);
  pick(
    'metro_station',
    have('metro_station', stat.metroStations) < (cpu ? Math.max(2, aiScaledTarget('metroStation', pop)) : 2) &&
      era >= 3 &&
      pop >= 48
  );
  pick('cathedral', cpu && own('cathedral', stat.cathedrals) < 1 && era >= 2 && pop >= 36);
  pick(
    'museum',
    own('museum', stat.museums) < 1 &&
      era >= 2 &&
      pop >= 44 &&
      (cpu || (unslottedRelics > 0 && own('cathedral', stat.cathedrals) < 1 && civ.gold >= 85 && civ.stone >= 65))
  );
  // Venue buildings: computer civs add one of each once the city is big enough to fill it
  pick('arena', cpu && own('arena', stat.arenas) < 1 && era >= 3 && pop >= 90);
  pick('art_museum', cpu && own('art_museum', stat.artMuseums) < 1 && era >= 3 && pop >= 80);
  pick('natural_history_museum', cpu && own('natural_history_museum', stat.natureMuseums) < 1 && era >= 3 && pop >= 100);
  pick(
    'service_plaza',
    () => cpu && own('service_plaza', stat.servicePlazas) < 1 && era >= 2 && !!siteFor('service_plaza')
  );
  pick('observation_tower', cpu && own('observation_tower', stat.skyNeedles) < 1 && era >= 3 && pop >= 56);
  // Computer civs grow a nightlife strip of their own, one kind per turn so the neon district gets some variety
  const aiNightlifeKinds = NIGHTLIFE_VENUES.filter((v) => STRUCTURE_DEFS[v].minEra <= era);
  const aiNightlifeHave =
    Math.round(stat.nightlifeVenues) +
    NIGHTLIFE_VENUES.reduce((n, v) => n + (pend[v] ?? 0) + (stat.unfinished[v] ?? 0) + (stat.burning[v] ?? 0), 0);
  if (cpu && era >= 2 && pop >= 60 && aiNightlifeKinds.length > 0 && aiNightlifeHave < Math.min(8, Math.floor(pop / 90))) {
    pick(aiNightlifeKinds[(o.tick + civ.id) % aiNightlifeKinds.length], true);
  }
  pick('forge', have('forge', stat.forges) < tgt('forge') && pop >= 10);
  pick('factory', have('factory', stat.factories) < tgt('factory') && era >= 2 && (cpu || civ.stone >= 28));
  pick('emporium', have('emporium', stat.emporiums) < tgt('emporium') && era >= 2 && (cpu || civ.gold >= 38));
  pick(
    'barracks',
    have('barracks', stat.barracks) < tgt('barracks') + (cpu && civ.doctrine === 'conquest' ? 1 : 0) && pop >= 11
  );
  pick('amphitheater', have('amphitheater', stat.theaters) < tgt('amphitheater') && pop >= 12);
  pick('mage_tower', own('mage_tower', stat.sanctums) < 1 && era >= 2);
  pick('airdock', own('airdock', stat.airports) < 1 && era >= 3);
  pick(
    'grand_hotel',
    cpu &&
      era >= 2 &&
      pop >= 55 &&
      own('grand_hotel', stat.grandHotels) < Math.min(3, 1 + Math.floor(pop / 120))
  );
  pick(
    'tour_bus_depot',
    cpu &&
      era >= 2 &&
      pop >= 64 &&
      own('tour_bus_depot', stat.tourBusDepots) < 1 &&
      stat.museums + stat.grandHotels + stat.regionalAirports + stat.cruiseTerminals + stat.themeParkCount >= 1
  );
  pick(
    'regional_airport',
    () => cpu && era >= 2 && pop >= 72 && own('regional_airport', stat.regionalAirports) < 1 && !!siteFor('regional_airport')
  );
  pick(
    'cruise_terminal',
    () => cpu && era >= 2 && pop >= 78 && own('cruise_terminal', stat.cruiseTerminals) < 1 && !!siteFor('cruise_terminal')
  );
  pick(
    'international_airport',
    () => cpu && era >= 3 && pop >= 135 && own('international_airport', stat.intlAirports) < 1 && !!siteFor('international_airport')
  );
  pick(
    'watchtower',
    have('watchtower', stat.towers) < (cpu ? tgt('watchtower') : 2) + (civ.doctrine === 'conquest' ? 1 : 0)
  );
  // Outdoor campsites, city zoo, coastal resort, and theme park attractions once core economy and defenses are covered
  pick('campsite', cpu && own('campsite', stat.campsites) < 1 && pop >= 28);
  pick('zoo', cpu && own('zoo', stat.zoos) < 1 && era >= 2 && pop >= 76);
  pick('beach_resort', () => cpu && own('beach_resort', stat.beachResorts) < 1 && era >= 2 && pop >= 84 && !!siteFor('beach_resort'));
  const aiThemeParkPool: StructureType[] =
    era >= 3
      ? ['theme_park_gate', 'roller_coaster', 'ferris_wheel', 'water_park', 'theme_plaza']
      : ['theme_park_gate', 'ferris_wheel', 'roller_coaster', 'theme_plaza'];
  let aiThemeParkHave = stat.themeParkCount;
  for (const v of THEME_PARK_STRUCTURES) aiThemeParkHave += (pend[v] ?? 0) + (stat.unfinished[v] ?? 0);
  if (cpu && era >= 2 && pop >= 92 && aiThemeParkHave < Math.min(4, Math.floor(pop / 90))) {
    pick(aiThemeParkPool[(o.tick + civ.id + aiThemeParkHave) % aiThemeParkPool.length], true);
  }
  // The player's auto-build keeps its original late town-hall rule
  pick('town_hall', !cpu && stat.halls < 2 && era >= 2 && civ.gold >= 30 && civ.stone >= 25);
  pick('wonder', era >= 2 && !civ.wonderBuilt && own('wonder', 0) < 1 && civ.gold >= 60 && civ.stone >= 50);
  // [review-fix] E4: a cut on shops or factories alone: the player's auto-builder adds more of that sector, last on its
  // wishlist and only while stone is not short (budget.ts taxSectorExtraCopies; never at or above 9 %). Fewest copies first.
  if (!cpu && taxSched && civ.stone >= TAX_HOUSING_CFG.stoneShortAt) {
    const sectorCounts: Partial<Record<StructureType, number>> = {
      market: stat.markets,
      tavern: stat.taverns,
      bank: stat.banks,
      emporium: stat.emporiums,
      workshop: stat.workshops,
      forge: stat.forges,
      factory: stat.factories,
      lumber_camp: stat.mills,
    };
    const sectorReady: Partial<Record<StructureType, boolean>> = {
      tavern: pop >= 14,
      bank: era >= 2 && pop >= 24,
      emporium: era >= 2 && civ.gold >= 38,
      forge: pop >= 10,
      factory: era >= 2 && civ.stone >= 28,
    };
    for (const sector of ['commercial', 'industrial'] as const) {
      const copies = taxSectorExtraCopies(taxSched, sector);
      if (copies <= 0 || res.d !== null) continue;
      let best: StructureType | null = null;
      let bestN = Infinity;
      for (const k of TAX_SECTOR_KINDS[sector]) {
        const n = own(k, sectorCounts[k] ?? 0);
        if (sectorReady[k] === false || (skip && skip.has(k)) || n >= 1 + copies || n >= bestN) continue;
        best = k;
        bestN = n;
      }
      if (best) pick(best, true);
    }
  }
  // [/review-fix]
  // Fallback housing: while housing is thin, or (computer civs) when nothing else is wanted and the cap is near
  pick(
    isLateKingdoms(civ) ? lateHome : era >= 2 ? (stat.villas < 1 ? 'villa' : 'townhouse') : 'house',
    totalHousing < 6 + eraWeight(era) * 3 || (cpu && nearCap)
  );
  return res.d;
}

/** Starting HP and attack of a newly recruited (or hired) unit. */
export function aiUnitBaseStats(role: UnitRole, era: number): { hp: number; atk: number } {
  const e = eraWeight(era) - 1;
  switch (role) {
    case 'soldier': return { hp: 115 + e * 20, atk: 16 + e * 5 };
    case 'archer': return { hp: 85 + e * 16, atk: 14 + e * 5 };
    case 'ranger': return { hp: 92 + e * 17, atk: 16 + e * 5 };
    case 'sapper': return { hp: 100 + e * 18, atk: 18 + e * 6 };
    case 'cavalry': return { hp: 135 + e * 24, atk: 20 + e * 6 };
    case 'paladin': return { hp: 175 + e * 30, atk: 24 + e * 7 };
    case 'siege': return { hp: 150 + e * 25, atk: 34 + e * 9 };
    case 'mage': return { hp: 90 + e * 15, atk: 22 + e * 7 };
    case 'warship': return { hp: 190 + e * 35, atk: 26 + e * 8 };
    case 'airship': return { hp: 210 + e * 35, atk: 28 + e * 8 };
    case 'scholar': return { hp: 75, atk: 5 };
    default: return { hp: 75, atk: 6 };
  }
}

/** Mercenary companies hired in rotation: two soldiers, then an archer, then cavalry. */
/** Land roles that defend a civ's capital and so muster on good ground instead of in the street. */
const DEFENDER_MUSTER_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>(['soldier', 'archer', 'ranger', 'cavalry', 'paladin', 'mage']);

/**
 * Where a freshly raised AI defender walks to first: the best ground within a few tiles of the capital (high ground,
 * chokepoints, forest for ranged roles). Computer civs only. Falls back to the capital tile itself.
 */
function defenderMusterPoint(ctx: WorldContext, civ: Civilization, role: UnitRole): { x: number; y: number } | null {
  if (civ.id === ctx.chosenCivId || !civ.capital || !DEFENDER_MUSTER_ROLES.has(role)) return null;
  const pos = pickDefensivePosition(ctx, civ.capital, role);
  return { x: pos.x + 0.5, y: pos.y + 0.5 };
}

const MERCENARY_ROLES: readonly UnitRole[] = ['soldier', 'soldier', 'archer', 'cavalry'];
/** Tick of a civ's last "hired mercenaries" chronicle line (transient; one line per `mercNewsEvery` ticks). */
const mercNewsTick = new WeakMap<Civilization, number>();

/**
 * Mercenaries, the computer civs' war-time Gold sink: a computer civ at war that is below its army cap hires up to
 * `mercPerTick` troops for `mercGoldPerEra` × era Gold each (no food), keeping `mercReserveGold`. Rich civs recover
 * from lost battles faster. Returns how many were hired. Never acts for the player's civ.
 */
export function hireAiMercenaries(
  ctx: WorldContext,
  civ: Civilization,
  rosterSize: number,
  maxAgents: number,
  worldCivUnits: number
): number {
  const cfg = AI_GROWTH_CFG;
  if (civ.id === ctx.chosenCivId || !civ.capital) return 0;
  let enemy: Civilization | null = null;
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') {
      enemy = other;
      break;
    }
  }
  if (!enemy) return 0;
  const price = cfg.mercGoldPerEra * eraWeight(civ.era);
  let hired = 0;
  while (
    hired < cfg.mercPerTick &&
    rosterSize + hired < maxAgents &&
    worldCivUnits + hired < cfg.civUnitCap &&
    civ.gold - price >= cfg.mercReserveGold
  ) {
    const role = MERCENARY_ROLES[(ctx.totalTicks + hired) % MERCENARY_ROLES.length];
    const st = aiUnitBaseStats(role, civ.era);
    const x = civ.capital.x + 0.5;
    const y = civ.capital.y + 0.5;
    const muster = defenderMusterPoint(ctx, civ, role);
    civ.gold -= price;
    ctx.spawnUnit({
      role,
      civId: civ.id,
      x,
      y,
      tx: muster?.x ?? x,
      ty: muster?.y ?? y,
      state: 'idle',
      homeX: civ.capital.x,
      homeY: civ.capital.y,
      carryType: 'none',
      carryAmount: 0,
      hp: st.hp,
      maxHp: st.hp,
      attack: st.atk,
      cooldown: 0,
      era: civ.era,
      animPhase: ctx.rng() * 6,
      stateTimer: 0.2,
    });
    hired++;
  }
  if (hired > 0) {
    const last = mercNewsTick.get(civ);
    if (last === undefined || ctx.totalTicks - last >= cfg.mercNewsEvery) {
      mercNewsTick.set(civ, ctx.totalTicks);
      ctx.addChronicle(`${civ.name} is hiring mercenaries for its war with ${enemy.name}.`, 'warn', civ.capital);
    }
  }
  return hired;
}

/** Tick of a civ's last "importing grain" chronicle line (transient; one line per `grainNewsEvery` ticks). */
const grainNewsTick = new WeakMap<Civilization, number>();

/**
 * Grain imports (computer civs only, peace or war): when food covers fewer than `grainRunwayTicks` ticks of
 * `eating`, buy up to one tick's eating of food for `grainGoldPerFood` Gold each, keeping `grainReserveGold`.
 * Returns the food bought.
 */
export function buyAiGrain(ctx: WorldContext, civ: Civilization, eating: number): number {
  const cfg = AI_GROWTH_CFG;
  if (civ.id === ctx.chosenCivId || !civ.isAlive || !(eating > 0)) return 0;
  const target = eating * cfg.grainRunwayTicks;
  if (civ.food >= target) return 0;
  const affordable = Math.floor((civ.gold - cfg.grainReserveGold) / cfg.grainGoldPerFood);
  const qty = Math.floor(Math.min(eating, target - civ.food, affordable));
  if (qty <= 0) return 0;
  civ.food += qty;
  civ.gold -= qty * cfg.grainGoldPerFood;
  const last = grainNewsTick.get(civ);
  if (last === undefined || ctx.totalTicks - last >= cfg.grainNewsEvery) {
    grainNewsTick.set(civ, ctx.totalTicks);
    ctx.addChronicle(`${civ.name} is importing grain to feed its cities.`, 'info', civ.capital ?? undefined);
  }
  return qty;
}

const BUDGET_DEPTS = ['roadsTransit', 'firePolice', 'educationHealth', 'utilities'] as const;

/** Treasury a computer civ keeps before the peacetime sinks start spending (see AI_GROWTH_CFG). */
export function aiComfortableTreasury(pop: number): number {
  return AI_GROWTH_CFG.treasuryBaseGold + AI_GROWTH_CFG.treasuryGoldPerPop * Math.max(0, pop);
}

/** Gold a computer civ pays for a grand festival at this population. */
export function aiFestivalGold(pop: number): number {
  return Math.round(AI_GROWTH_CFG.festivalGoldBase + AI_GROWTH_CFG.festivalGoldPerPop * Math.max(0, pop));
}

/** Per civ: last tick an ordinary building found no lot (its towns are full). Transient, like the site misses. */
const aiCrowdedAt = new WeakMap<Civilization, number>();
/** Per civ: whether a town-hall site existed at the last check, and the tick it may be rechecked. */
const aiHallSiteCheck = new WeakMap<Civilization, { ok: boolean; until: number }>();

/** Record that a civ's towns are full this tick (the build loop calls this; tests may too). */
export function markAiTownsCrowded(ctx: WorldContext, civ: Civilization): void {
  aiCrowdedAt.set(civ, ctx.totalTicks);
}

/**
 * Gold a computer civ is saving towards its next town: the charter fee while its towns are full, its next town
 * needs a charter (a finite fee above 0) and a town-hall site exists; otherwise 0. The peacetime sinks treat this
 * much of the pile as spoken for (see `savingCrowdedTicks`).
 */
export function aiTownSavingGoal(ctx: WorldContext, civ: Civilization, halls: number): number {
  const cfg = AI_GROWTH_CFG;
  if (civ.id === ctx.chosenCivId || !civ.isAlive) return 0;
  const crowdedAt = aiCrowdedAt.get(civ);
  if (crowdedAt === undefined || ctx.totalTicks - crowdedAt > cfg.savingCrowdedTicks) return 0;
  const fee = aiTownCharterFee(halls, civ.population);
  if (!(fee > 0) || !Number.isFinite(fee)) return 0;
  let check = aiHallSiteCheck.get(civ);
  if (!check || ctx.totalTicks >= check.until) {
    check = { ok: !!findBuildSiteForCiv(ctx, civ, 'town_hall'), until: ctx.totalTicks + cfg.savingSiteCheckTicks };
    aiHallSiteCheck.set(civ, check);
  }
  return check.ok ? fee : 0;
}

/**
 * Peacetime Gold sinks for computer civs (never the player's): a budget governor that funds departments above 100%
 * while the treasury is flush (wider hospital/fire/police/school coverage, more lore; the upkeep is a steady drain),
 * and a Gold-paid grand festival (growth, build speed, fireworks) when the pile is far past need. At war the budget
 * winds back to 100 so the money goes to mercenaries instead. `savingFor` Gold (see `aiTownSavingGoal`) is
 * held back: a civ saving for a town winds its budget down and throws no festival until it can pay. Returns what it
 * did, for tests.
 */
export function stepAiPeacetimeSpending(
  ctx: WorldContext,
  civ: Civilization,
  savingFor = 0
): { budget: 'raised' | 'lowered' | null; festivalGold: number } {
  const cfg = AI_GROWTH_CFG;
  const out: { budget: 'raised' | 'lowered' | null; festivalGold: number } = { budget: null, festivalGold: 0 };
  if (civ.id === ctx.chosenCivId || !civ.isAlive) return out;
  let atWar = false;
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') {
      atWar = true;
      break;
    }
  }
  const treasury = aiComfortableTreasury(civ.population);
  /** Gold the sinks may count: the pile minus what is being saved for a town. */
  const spare = civ.gold - Math.max(0, savingFor);

  if (ctx.totalTicks % cfg.budgetEvery === 0) {
    if (!civ.budget) civ.budget = createDefaultBudget();
    const b = civ.budget;
    if (!atWar && spare > treasury * cfg.budgetRaiseMult) {
      for (const d of BUDGET_DEPTS) {
        if (b[d] < cfg.budgetMax) {
          b[d] = Math.min(cfg.budgetMax, b[d] + cfg.budgetStep);
          out.budget = 'raised';
        }
      }
    } else if (atWar || spare < treasury) {
      for (const d of BUDGET_DEPTS) {
        if (b[d] > 100) {
          b[d] = Math.max(100, b[d] - cfg.budgetStep);
          out.budget = 'lowered';
        }
      }
    }
  }

  if (
    !atWar &&
    (civ.festivalTimer ?? 0) <= 0 &&
    (civ.festivalCooldown ?? 0) <= 0 &&
    spare > treasury * cfg.festivalTriggerMult
  ) {
    const price = aiFestivalGold(civ.population);
    if (spare - price >= treasury) {
      civ.gold -= price;
      civ.festivalTimer = STREET_FESTIVAL_DURATION_TICKS;
      civ.festivalCooldown = cfg.festivalCooldownTicks;
      out.festivalGold = price;
      ctx.addChronicle(
        `${civ.name} threw a grand festival in its streets (${price.toLocaleString('en-US')} Gold).`,
        'info',
        civ.capital ?? undefined
      );
    }
  }
  return out;
}

/** Per civ: structure kind -> first tick a failed site search for it may run again (see `noSiteRetryTicks`). */
const AI_SITE_MISSES = new WeakMap<Civilization, Map<StructureType, number>>();

function aiSiteMisses(civ: Civilization): Map<StructureType, number> {
  let m = AI_SITE_MISSES.get(civ);
  if (!m) {
    m = new Map();
    AI_SITE_MISSES.set(civ, m);
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// [feat-living-waterfronts] Nature reserves and seaside fronts for computer civs
//
// A computer civ that is old enough, rich enough and at peace slowly builds two kinds of leisure district, one piece
// at a time:
//   - a small Nature Reserve beside a natural setpiece (waterfall, canyon, reef, geothermal vents): a Reserve Lodge,
//     two Nature Boardwalk trails, a Wildlife Enclosure, then (Age III) a Biodome, a Coastal Aquarium and a Sky Needle;
//   - a seaside front along its own shore: Shore Boardwalks, an Arcade Pier, then (Age III) a Yacht Club and a Marina
//     Berth.
// Every site obeys the rules of the player's decrees: the reserve and waterfront vetoes (natureReserve.ts,
// waterfront.ts, including the port-channel rule) plus the engine's footprint rules (flat dry land, or shallow water /
// shore land at elevation 1 for a pier or berth), mirrored here because the engine's own check belongs to the chosen
// civ. The AI never builds over anything (no overwriting, no setpiece tile, no zoned or foreign land).
// It is cheap and gentle: one piece per `everyTicks` ticks per civ, a few unfinished at most, a cap per kind, a gold
// reserve it never spends below, windows around its towns only (setpiece scans are cached), and no draws from the
// world rng (positional hashes break ties), so it neither slows the tick nor moves the random stream other systems share.
// ---------------------------------------------------------------------------------------------------------------

export type AiLeisureKind =
  | 'reserve_lodge'
  | 'nature_boardwalk'
  | 'wildlife_enclosure'
  | 'coastal_aquarium'
  | 'botanical_dome'
  | 'observation_tower'
  | 'shore_boardwalk'
  | 'arcade_pier'
  | 'marina_berth'
  | 'yacht_club';

export const AI_LEISURE_KINDS: readonly AiLeisureKind[] = [
  'reserve_lodge',
  'nature_boardwalk',
  'wildlife_enclosure',
  'coastal_aquarium',
  'botanical_dome',
  'observation_tower',
  'shore_boardwalk',
  'arcade_pier',
  'marina_berth',
  'yacht_club',
];
const AI_LEISURE_SET: ReadonlySet<StructureType> = new Set<StructureType>(AI_LEISURE_KINDS);

export const AI_LEISURE_CFG = {
  /** A civ starts at most one reserve or waterfront piece every this many ticks (staggered by civ id). */
  everyTicks: 10,
  civStagger: 3,
  /** Most unfinished reserve / waterfront pieces a civ keeps going at once. */
  maxUnfinished: 2,
  /** Gold kept in hand after paying: this plus `reserveGoldPerPop` per citizen (and any Gold saved for a town). */
  reserveGold: 300,
  reserveGoldPerPop: 1,
  /** Wood and stone kept in hand after paying. */
  reserveWood: 40,
  reserveStone: 40,
  /** Tiles around each town searched for a setpiece or a shore. */
  searchRadius: 16,
  /** The Reserve Lodge stands within this many tiles of its setpiece (a Nature Reserve needs one within 6 of the complex). */
  lodgeSetpieceRange: 4,
  /** A second reserve starts at least this far from the first. */
  lodgeSpacing: 12,
  /** A setpiece scan around a town is trusted this many ticks. */
  setpieceTtl: 240,
  /** A second Reserve Lodge / Arcade Pier waits for this population. */
  secondLodgePop: 600,
  secondPierPop: 400,
  /** Population needed before each kind is built (the age gate is the structure's own `minEra`). */
  minPop: {
    reserve_lodge: 40,
    nature_boardwalk: 40,
    wildlife_enclosure: 60,
    botanical_dome: 100,
    coastal_aquarium: 120,
    observation_tower: 150,
    shore_boardwalk: 50,
    arcade_pier: 70,
    yacht_club: 100,
    marina_berth: 100,
  } satisfies Record<AiLeisureKind, number>,
  /**
   * Most of each kind a civ owns at once, finished or not (a lost piece is rebuilt, nothing beyond the cap is). The
   * Sky Needle cap of 2 leaves room for the wishlist's own landmark needle.
   */
  caps: {
    reserve_lodge: 2,
    nature_boardwalk: 8,
    wildlife_enclosure: 2,
    botanical_dome: 1,
    coastal_aquarium: 1,
    observation_tower: 2,
    shore_boardwalk: 6,
    arcade_pier: 2,
    yacht_club: 1,
    marina_berth: 2,
  } satisfies Record<AiLeisureKind, number>,
} as const;

/** Ports (and the ferry and water taxi landings) whose waterline a pier or berth never crowds, whatever the channel rule says. */
const AI_LEISURE_PORTS: ReadonlySet<StructureType> = new Set<StructureType>([
  'dock',
  'cargo_seaport',
  'cargo_quay',
  'cruise_terminal',
  'cruise_pier',
  'ferry_terminal',
  'water_taxi_stop',
]);

/** Pieces that get a street link when placed; trails, piers and berths rest against their own reserve or waterfront. */
const AI_LEISURE_ROAD_LINKED: ReadonlySet<StructureType> = new Set<StructureType>([
  'reserve_lodge',
  'wildlife_enclosure',
  'botanical_dome',
  'coastal_aquarium',
  'observation_tower',
  'yacht_club',
]);

export interface AiLeisureBuild {
  kind: AiLeisureKind;
  /** Footprint origin (top-left) and size as placed. */
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AiLeisureSite {
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: 0 | 1;
  score: number;
  /** The setpiece a new Reserve Lodge stands beside (for the news line). */
  setpiece?: NaturalSetpiece;
}

interface AiLeisureChoice {
  kind: AiLeisureKind;
  site: AiLeisureSite;
}

interface LeisureLot {
  t: Tile;
  st: StructureType;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** True on the ticks this civ may start a reserve or waterfront piece (one in `everyTicks`, staggered by civ id). */
export function aiLeisureTurn(ctx: Pick<WorldContext, 'totalTicks'>, civ: Pick<Civilization, 'id'>): boolean {
  return (ctx.totalTicks + civ.id * AI_LEISURE_CFG.civStagger) % AI_LEISURE_CFG.everyTicks === 0;
}

/** Gold a civ keeps in hand after paying for a reserve or waterfront piece. */
export function aiLeisureReserveGold(civ: Pick<Civilization, 'population'>, savingFor = 0): number {
  return AI_LEISURE_CFG.reserveGold + AI_LEISURE_CFG.reserveGoldPerPop * Math.max(0, civ.population) + Math.max(0, savingFor);
}

function aiCivAtWar(ctx: WorldContext, civ: Civilization): boolean {
  for (const other of ctx.civs) {
    if (other.id !== civ.id && other.isAlive && civ.relations[other.id] === 'war') return true;
  }
  return false;
}

function leisureKindAllowed(
  civ: Civilization,
  kind: AiLeisureKind,
  have: ReadonlyMap<StructureType, number>,
  savingFor: number
): boolean {
  const cfg = AI_LEISURE_CFG;
  const def = STRUCTURE_DEFS[kind];
  if (civ.era < def.minEra || civ.population < cfg.minPop[kind]) return false;
  if ((have.get(kind) ?? 0) >= cfg.caps[kind]) return false;
  return (
    civ.wood >= def.woodCost + cfg.reserveWood &&
    civ.stone >= def.stoneCost + cfg.reserveStone &&
    civ.gold >= def.goldCost + aiLeisureReserveGold(civ, savingFor)
  );
}

// --- tiles and footprints ---------------------------------------------------------------------------------------

function leisureWater(c: Tile): boolean {
  return c.terrain === 'water' || c.terrain === 'deep_water';
}

/** Shallow open water, as the engine's over-water rule wants it (sea level, water terrain). */
function leisureShallow(c: Tile | undefined): boolean {
  return Boolean(c && c.elevation === 0 && c.terrain === 'water');
}

/** Nothing built, zoned, reserved or in the way; the tile is this civ's, or (unless `strict`) nobody's. */
function leisureFree(ctx: WorldContext, civ: Civilization, c: Tile, strict: boolean): boolean {
  if (c.structure !== 'none' || c.zone !== 'none' || c.elevatedDeck || c.historic || c.hasWaterfall || c.terrain === 'lava') {
    return false;
  }
  if (c.ownerCivId !== civ.id && (strict || c.ownerCivId !== null)) return false;
  return !isElevatedDeckOverhead(c, ctx.tiles);
}

/** A flat, dry, empty footprint at elevation 1 or 2 (the engine's normal rule), without resource nodes. */
function leisureLandFit(ctx: WorldContext, civ: Civilization, x: number, y: number, w: number, h: number, strict: boolean): boolean {
  if (!inBounds(x, y) || !inBounds(x + w - 1, y + h - 1)) return false;
  const e = ctx.tiles[y][x].elevation;
  if (e < 1 || e > 2) return false;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const c = ctx.tiles[y + dy][x + dx];
      if (c.elevation !== e || leisureWater(c) || c.resourceNode !== 'none' || !leisureFree(ctx, civ, c, strict)) return false;
    }
  }
  return true;
}

/**
 * The engine's over-water rule for a pier or berth: every cell is shallow open water or flat shore land at elevation 1.
 * Returns how many of each, or null when a cell is neither (deep water, a bridge, a cliff, a building...).
 */
function leisureShoreFit(ctx: WorldContext, civ: Civilization, x: number, y: number, w: number, h: number): { water: number; land: number } | null {
  if (!inBounds(x, y) || !inBounds(x + w - 1, y + h - 1)) return null;
  let water = 0;
  let land = 0;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const c = ctx.tiles[y + dy][x + dx];
      if (leisureShallow(c)) water++;
      else if (c.elevation === 1 && !leisureWater(c)) land++;
      else return null;
      // Never overwrite fish shoals, coal seams, oil fields, or any deposit when placing seaside piers or berths.
      if (c.resourceNode !== 'none' || !leisureFree(ctx, civ, c, false)) return null;
    }
  }
  return { water, land };
}

/** How many of the four neighbours are shallow water. */
function leisureShallowSides(ctx: WorldContext, x: number, y: number): number {
  let n = 0;
  if (leisureShallow(ctx.tiles[y]?.[x + 1])) n++;
  if (leisureShallow(ctx.tiles[y]?.[x - 1])) n++;
  if (leisureShallow(ctx.tiles[y + 1]?.[x])) n++;
  if (leisureShallow(ctx.tiles[y - 1]?.[x])) n++;
  return n;
}

/** A dock, port or ferry landing within two tiles of the footprint: leave that waterline alone. */
function leisureNearPort(ctx: WorldContext, x: number, y: number, w: number, h: number): boolean {
  for (let yy = y - 2; yy <= y + h + 1; yy++) {
    for (let xx = x - 2; xx <= x + w + 1; xx++) {
      const t = ctx.tiles[yy]?.[xx];
      if (t && t.structure !== 'none' && AI_LEISURE_PORTS.has(t.structure)) return true;
    }
  }
  return false;
}

/** Chebyshev distance from the point to the box (0 inside it). */
function pointBoxDist(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  return Math.max(0, x0 - px, px - x1, y0 - py, py - y1);
}

/** Tiles between two boxes by the link rule: 1 = touching, 2 = one tile between (0 = overlapping). */
function leisureBoxGap(ax0: number, ay0: number, ax1: number, ay1: number, b: LeisureLot): number {
  return Math.max(0, ax0 - b.x1, b.x0 - ax1, ay0 - b.y1, b.y0 - ay1);
}

/** Two boxes share an edge (a corner touch does not count). */
function leisureEdgeTouch(ax0: number, ay0: number, ax1: number, ay1: number, b: LeisureLot): boolean {
  const gx = Math.max(ax0 - b.x1, b.x0 - ax1);
  const gy = Math.max(ay0 - b.y1, b.y0 - ay1);
  return (gx === 1 && gy <= 0) || (gy === 1 && gx <= 0);
}

/** The footprints a kind can take: one for a square piece, two (flat and turned) for a 2x1 or 3x2. */
function leisureOrientations(kind: StructureType): Array<{ w: number; h: number; rot?: 0 | 1 }> {
  const d = getAiDefaultMultiTileDims(kind);
  if (!d) return [{ w: 1, h: 1 }];
  if (d.w === d.h) return [{ w: d.w, h: d.h }];
  return [
    { w: d.w, h: d.h, rot: 0 },
    { w: d.h, h: d.w, rot: 1 },
  ];
}

/** Highest-scoring sites first (ties: top row, then left); the first one `vet` accepts wins. */
function bestVetted(cands: AiLeisureSite[], vet: (s: AiLeisureSite) => boolean): AiLeisureSite | null {
  cands.sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x);
  for (let i = 0; i < cands.length && i < 24; i++) if (vet(cands[i])) return cands[i];
  return null;
}

function collectLeisureLots(civStructTiles: readonly Tile[], civId: number): LeisureLot[] {
  const out: LeisureLot[] = [];
  for (let i = 0; i < civStructTiles.length; i++) {
    const t = civStructTiles[i];
    if (!AI_LEISURE_SET.has(t.structure) || t.ownerCivId !== civId || !isMultiTilePrimary(t)) continue;
    const sz = getMultiTileSize(t);
    out.push({ t, st: t.structure, x0: t.x, y0: t.y, x1: t.x + sz.w - 1, y1: t.y + sz.h - 1 });
  }
  return out;
}

// --- nature reserve ---------------------------------------------------------------------------------------------

/** Setpiece scans around a town, kept for `setpieceTtl` ticks (a map's waterfalls and reefs do not move). */
const AI_SETPIECE_CACHE = new WeakMap<Tile[][], Map<number, { from: number; list: NaturalSetpiece[] }>>();

function aiSetpiecesAround(ctx: WorldContext, ax: number, ay: number, climate: WorldClimate | undefined): NaturalSetpiece[] {
  let byTown = AI_SETPIECE_CACHE.get(ctx.tiles);
  if (!byTown) {
    byTown = new Map();
    AI_SETPIECE_CACHE.set(ctx.tiles, byTown);
  }
  const key = ay * MAP_SIZE + ax;
  const hit = byTown.get(key);
  if (hit && ctx.totalTicks >= hit.from && ctx.totalTicks - hit.from < AI_LEISURE_CFG.setpieceTtl) return hit.list;
  const r = AI_LEISURE_CFG.searchRadius;
  const list = findNaturalSetpieces(ctx.tiles, ax - r, ay - r, ax + r, ay + r, climate);
  byTown.set(key, { from: ctx.totalTicks, list });
  return list;
}

/** What a reserve complex wants next, most wanted first (`have` counts every piece of the complex, finished or not). */
function reserveWants(have: ReadonlyMap<StructureType, number>): AiLeisureKind[] {
  const n = (k: StructureType): number => have.get(k) ?? 0;
  const out: AiLeisureKind[] = [];
  if (n('nature_boardwalk') < 2) out.push('nature_boardwalk');
  if (n('wildlife_enclosure') < 1) out.push('wildlife_enclosure');
  if (n('nature_boardwalk') < 4) out.push('nature_boardwalk');
  if (n('botanical_dome') < 1) out.push('botanical_dome');
  if (n('coastal_aquarium') < 1) out.push('coastal_aquarium');
  if (n('observation_tower') < 1 && n('botanical_dome') > 0 && n('wildlife_enclosure') > 0) out.push('observation_tower');
  if (n('nature_boardwalk') < 6) out.push('nature_boardwalk');
  return out;
}

/**
 * Where the Reserve Lodge of a new reserve goes: on this civ's own flat land within `lodgeSetpieceRange` tiles of a
 * waterfall, canyon, reef or geothermal vent near one of its towns, with room around it for trails, nearest the
 * setpiece (and the town) first.
 */
function findLodgeSite(
  ctx: WorldContext,
  civ: Civilization,
  anchors: readonly Coord[],
  lodges: readonly LeisureLot[],
  climate: WorldClimate | undefined
): AiLeisureSite | null {
  const cfg = AI_LEISURE_CFG;
  const seen = new Set<number>();
  const found: Array<{ sp: NaturalSetpiece; d: number }> = [];
  for (let i = 0; i < anchors.length && i < 4; i++) {
    const a = anchors[i];
    for (const sp of aiSetpiecesAround(ctx, a.x, a.y, climate)) {
      const key = (sp.y * MAP_SIZE + sp.x) * 4 + (sp.kind === 'waterfall' ? 0 : sp.kind === 'canyon' ? 1 : sp.kind === 'reef' ? 2 : 3);
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ sp, d: Math.hypot(sp.x - a.x, sp.y - a.y) });
    }
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.d - b.d || a.sp.y - b.sp.y || a.sp.x - b.sp.x);

  const cands: AiLeisureSite[] = [];
  const range = cfg.lodgeSetpieceRange;
  for (const { sp } of found.slice(0, 4)) {
    for (const o of leisureOrientations('reserve_lodge')) {
      for (let oy = sp.y - range - o.h; oy <= sp.y + range; oy++) {
        for (let ox = sp.x - range - o.w; ox <= sp.x + range; ox++) {
          const x1 = ox + o.w - 1;
          const y1 = oy + o.h - 1;
          const bd = pointBoxDist(sp.x, sp.y, ox, oy, x1, y1);
          if (bd < 1 || bd > range) continue;
          if (!leisureLandFit(ctx, civ, ox, oy, o.w, o.h, true)) continue;
          if (lodges.some((l) => leisureBoxGap(ox, oy, x1, y1, l) < cfg.lodgeSpacing)) continue;
          // room for trails: free land tiles in the ring around the lodge
          let open = 0;
          for (let ry = oy - 1; ry <= y1 + 1; ry++) {
            for (let rx = ox - 1; rx <= x1 + 1; rx++) {
              if ((rx >= ox && rx <= x1 && ry >= oy && ry <= y1) || !inBounds(rx, ry)) continue;
              if (leisureLandFit(ctx, civ, rx, ry, 1, 1, false)) open++;
            }
          }
          if (open < 6) continue;
          let nearest = Infinity;
          for (const a of anchors) nearest = Math.min(nearest, Math.hypot(ox - a.x, oy - a.y));
          const score =
            14 - bd * 2.5 - Math.min(nearest, 40) * 0.25 + open * 0.4 + (hasRoadNearby(ctx, ox, oy, 3) ? 3 : 0) +
            hashedRoll(ox, oy, ctx.totalTicks, civ.id) * 1.2;
          cands.push({ x: ox, y: oy, w: o.w, h: o.h, rot: o.rot, score, setpiece: sp });
        }
      }
    }
  }
  return bestVetted(cands, (s) => reservePlacementVeto('reserve_lodge', s.x, s.y, ctx.tiles, s.w, s.h, climate) === null);
}

/** A site for `kind` that links to an existing reserve complex (touching it, or one tile away). */
function findReserveSite(
  ctx: WorldContext,
  civ: Civilization,
  kind: AiLeisureKind,
  bounds: { x0: number; y0: number; x1: number; y1: number; setpieces: readonly NaturalSetpiece[] },
  members: readonly LeisureLot[],
  climate: WorldClimate | undefined
): AiLeisureSite | null {
  const cands: AiLeisureSite[] = [];
  for (const o of leisureOrientations(kind)) {
    for (let oy = bounds.y0 - o.h - 1; oy <= bounds.y1 + 2; oy++) {
      for (let ox = bounds.x0 - o.w - 1; ox <= bounds.x1 + 2; ox++) {
        const x1 = ox + o.w - 1;
        const y1 = oy + o.h - 1;
        let gap = Infinity;
        let edge = false;
        for (const m of members) {
          const g = leisureBoxGap(ox, oy, x1, y1, m);
          if (g < gap) gap = g;
          if (g === 1 && leisureEdgeTouch(ox, oy, x1, y1, m)) edge = true;
        }
        if (gap < 1 || gap > RESERVE_LINK_GAP) continue;
        if (kind === 'nature_boardwalk' && !edge) continue; // a trail runs on from a piece, not off its corner
        if (!leisureLandFit(ctx, civ, ox, oy, o.w, o.h, false)) continue;
        let spDist = 0;
        if (bounds.setpieces.length > 0) {
          spDist = Infinity;
          for (const sp of bounds.setpieces) spDist = Math.min(spDist, pointBoxDist(sp.x, sp.y, ox, oy, x1, y1));
        }
        const score = 12 - gap * 2 + (edge ? 2 : 0) - spDist * 0.5 + hashedRoll(ox, oy, ctx.totalTicks, civ.id) * 1.2;
        cands.push({ x: ox, y: oy, w: o.w, h: o.h, rot: o.rot, score });
      }
    }
  }
  return bestVetted(cands, (s) => reservePlacementVeto(kind, s.x, s.y, ctx.tiles, s.w, s.h, climate) === null);
}

function chooseReservePiece(
  ctx: WorldContext,
  civ: Civilization,
  lots: readonly LeisureLot[],
  have: ReadonlyMap<StructureType, number>,
  anchors: readonly Coord[],
  savingFor: number
): AiLeisureChoice | null {
  const climate = reefClimateOf(ctx.climate, ctx.mapPreset);
  const lodges = lots.filter((l) => l.st === 'reserve_lodge');
  let allGrown = true;
  // 1. grow a reserve that still lacks a piece (its lodge anchors the complex)
  for (const lodge of lodges) {
    const cx = findReserveComplexAt(ctx.tiles, lodge.t, climate);
    if (!cx) continue;
    if (cx.tier < 2) allGrown = false;
    const tally = new Map<StructureType, number>();
    const members: LeisureLot[] = [];
    for (const m of cx.linked) {
      tally.set(m.structure, (tally.get(m.structure) ?? 0) + 1);
      const sz = getMultiTileSize(m);
      members.push({ t: m, st: m.structure, x0: m.x, y0: m.y, x1: m.x + sz.w - 1, y1: m.y + sz.h - 1 });
    }
    const tried = new Set<AiLeisureKind>();
    for (const kind of reserveWants(tally)) {
      if (tried.has(kind)) continue;
      tried.add(kind);
      if (!leisureKindAllowed(civ, kind, have, savingFor)) continue;
      const site = findReserveSite(ctx, civ, kind, cx, members, climate);
      if (site) return { kind, site };
    }
  }
  // 2. start a reserve beside a setpiece (a second one only once the first is a real Nature Reserve)
  if ((lodges.length === 0 || (allGrown && civ.population >= AI_LEISURE_CFG.secondLodgePop)) && leisureKindAllowed(civ, 'reserve_lodge', have, savingFor)) {
    const site = findLodgeSite(ctx, civ, anchors, lodges, climate);
    if (site) return { kind: 'reserve_lodge', site };
  }
  return null;
}

// --- waterfront -------------------------------------------------------------------------------------------------

/** A Shore Boardwalk: the first along a stretch of the civ's own shore, then one beside the last. */
function findBoardwalkSite(ctx: WorldContext, civ: Civilization, boardwalks: readonly LeisureLot[], anchors: readonly Coord[]): AiLeisureSite | null {
  const cands: AiLeisureSite[] = [];
  const seen = new Set<number>();
  const jit = (x: number, y: number): number => hashedRoll(x, y, ctx.totalTicks, civ.id) * 1.2;
  if (boardwalks.length > 0) {
    for (const b of boardwalks) {
      for (let y = b.y0 - 1; y <= b.y1 + 1; y++) {
        for (let x = b.x0 - 1; x <= b.x1 + 1; x++) {
          const key = y * MAP_SIZE + x;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!leisureLandFit(ctx, civ, x, y, 1, 1, false)) continue;
          const edge = leisureEdgeTouch(x, y, x, y, b);
          cands.push({ x, y, w: 1, h: 1, score: 6 + (edge ? 3 : 0) + leisureShallowSides(ctx, x, y) * 2 + jit(x, y) });
        }
      }
    }
  } else {
    const r = AI_LEISURE_CFG.searchRadius;
    for (let i = 0; i < anchors.length && i < 4; i++) {
      const a = anchors[i];
      for (let y = a.y - r; y <= a.y + r; y++) {
        for (let x = a.x - r; x <= a.x + r; x++) {
          const key = y * MAP_SIZE + x;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!inBounds(x, y) || leisureShallowSides(ctx, x, y) === 0 || !leisureLandFit(ctx, civ, x, y, 1, 1, true)) continue;
          // a real stretch of shore: shoreline tiles around this one
          let stretch = 0;
          for (let sy = y - 2; sy <= y + 2; sy++) {
            for (let sx = x - 2; sx <= x + 2; sx++) {
              if (inBounds(sx, sy) && leisureShallowSides(ctx, sx, sy) > 0 && !leisureWater(ctx.tiles[sy][sx]) && ctx.tiles[sy][sx].elevation >= 1) stretch++;
            }
          }
          if (stretch < 4) continue;
          const dist = Math.hypot(x - a.x, y - a.y);
          cands.push({ x, y, w: 1, h: 1, score: 8 + Math.min(stretch, 10) - dist * 0.25 + (hasRoadNearby(ctx, x, y, 3) ? 3 : 0) + jit(x, y) });
        }
      }
    }
  }
  return bestVetted(cands, (s) => waterfrontPlacementVeto('shore_boardwalk', s.x, s.y, ctx.tiles, 1, 1) === null);
}

/** An Arcade Pier or Marina Berth: half on the shore, half over shallow water, resting against `rests` pieces. */
function findOverWaterSite(
  ctx: WorldContext,
  civ: Civilization,
  kind: 'arcade_pier' | 'marina_berth',
  rests: readonly LeisureLot[],
  club: readonly LeisureLot[]
): AiLeisureSite | null {
  const cands: AiLeisureSite[] = [];
  const seen = new Set<number>();
  const reach = kind === 'arcade_pier' ? 1 : 3;
  for (const b of rests) {
    for (const o of leisureOrientations(kind)) {
      for (let oy = b.y0 - o.h - reach + 1; oy <= b.y1 + reach; oy++) {
        for (let ox = b.x0 - o.w - reach + 1; ox <= b.x1 + reach; ox++) {
          const key = ((oy * MAP_SIZE + ox) << 1) | (o.rot ?? 0);
          if (seen.has(key)) continue;
          seen.add(key);
          const x1 = ox + o.w - 1;
          const y1 = oy + o.h - 1;
          // a pier's foot touches its boardwalk; a berth sits within the link gap of a yacht club
          if (kind === 'arcade_pier' && !leisureEdgeTouch(ox, oy, x1, y1, b)) continue;
          if (kind === 'marina_berth' && !club.some((c) => leisureBoxGap(ox, oy, x1, y1, c) <= WATERFRONT_LINK_GAP)) continue;
          const fit = leisureShoreFit(ctx, civ, ox, oy, o.w, o.h);
          if (!fit || fit.water < 1 || leisureNearPort(ctx, ox, oy, o.w, o.h)) continue;
          const score = 8 + (fit.water === 1 && fit.land === 1 ? 6 : 0) + hashedRoll(ox, oy, ctx.totalTicks, civ.id) * 1.2;
          cands.push({ x: ox, y: oy, w: o.w, h: o.h, rot: o.rot, score });
        }
      }
    }
  }
  return bestVetted(cands, (s) => waterfrontPlacementVeto(kind, s.x, s.y, ctx.tiles, s.w, s.h) === null);
}

/** A Yacht Club on land beside the waterfront (touching a piece, or one tile away, so it links). */
function findClubSite(ctx: WorldContext, civ: Civilization, front: readonly LeisureLot[]): AiLeisureSite | null {
  const cands: AiLeisureSite[] = [];
  const seen = new Set<number>();
  for (const b of front) {
    for (const o of leisureOrientations('yacht_club')) {
      for (let oy = b.y0 - o.h - 1; oy <= b.y1 + 2; oy++) {
        for (let ox = b.x0 - o.w - 1; ox <= b.x1 + 2; ox++) {
          const key = ((oy * MAP_SIZE + ox) << 1) | (o.rot ?? 0);
          if (seen.has(key)) continue;
          seen.add(key);
          const x1 = ox + o.w - 1;
          const y1 = oy + o.h - 1;
          const gap = front.reduce((g, f) => Math.min(g, leisureBoxGap(ox, oy, x1, y1, f)), Infinity);
          if (gap < 1 || gap > WATERFRONT_LINK_GAP) continue;
          if (!leisureLandFit(ctx, civ, ox, oy, o.w, o.h, false)) continue;
          let sand = 0;
          for (let dy = 0; dy < o.h; dy++) for (let dx = 0; dx < o.w; dx++) if (ctx.tiles[oy + dy][ox + dx].terrain === 'sand') sand++;
          const score = 10 - gap * 1.5 - sand * 1.5 + (hasRoadNearby(ctx, ox, oy, 2) ? 2 : 0) + hashedRoll(ox, oy, ctx.totalTicks, civ.id) * 1.2;
          cands.push({ x: ox, y: oy, w: o.w, h: o.h, rot: o.rot, score });
        }
      }
    }
  }
  return bestVetted(cands, () => true);
}

function chooseWaterfrontPiece(
  ctx: WorldContext,
  civ: Civilization,
  lots: readonly LeisureLot[],
  have: ReadonlyMap<StructureType, number>,
  anchors: readonly Coord[],
  powerReady: boolean,
  savingFor: number
): AiLeisureChoice | null {
  const of = (k: StructureType): LeisureLot[] => lots.filter((l) => l.st === k);
  const boardwalks = of('shore_boardwalk');
  const piers = of('arcade_pier');
  const clubs = of('yacht_club');
  const berths = of('marina_berth');
  const nB = boardwalks.length;
  const bigPier = civ.population >= AI_LEISURE_CFG.secondPierPop;
  // most wanted first; a piece with no site (or not yet allowed) simply lets the next one through
  const wants: AiLeisureKind[] = [];
  if (nB < 2) wants.push('shore_boardwalk');
  if (powerReady && piers.length < 1) wants.push('arcade_pier');
  if (powerReady && clubs.length < 1) wants.push('yacht_club');
  if (berths.length < 1 && clubs.length > 0) wants.push('marina_berth');
  if (nB < 4) wants.push('shore_boardwalk');
  if (powerReady && bigPier && piers.length < 2) wants.push('arcade_pier');
  if (berths.length < 2 && clubs.length > 0) wants.push('marina_berth');
  if (nB < 6) wants.push('shore_boardwalk');

  const tried = new Set<AiLeisureKind>();
  for (const kind of wants) {
    if (tried.has(kind)) continue;
    tried.add(kind);
    if (!leisureKindAllowed(civ, kind, have, savingFor)) continue;
    let site: AiLeisureSite | null = null;
    if (kind === 'shore_boardwalk') site = findBoardwalkSite(ctx, civ, boardwalks, anchors);
    else if (kind === 'arcade_pier' && boardwalks.length > 0) site = findOverWaterSite(ctx, civ, 'arcade_pier', boardwalks, []);
    else if (kind === 'yacht_club' && (boardwalks.length > 0 || piers.length > 0)) site = findClubSite(ctx, civ, [...boardwalks, ...piers]);
    else if (kind === 'marina_berth' && clubs.length > 0) site = findOverWaterSite(ctx, civ, 'marina_berth', clubs, clubs);
    if (site) return { kind, site };
  }
  return null;
}

// --- placing ----------------------------------------------------------------------------------------------------

/**
 * Stamps the piece (through the AI's own placement) and, for the pieces that want a street, links it to the road
 * network. The street link is the AI's general one, which knows nothing about natural wonders, so for its duration
 * every waterfall, canyon, reef and vent tile near the site holds a placeholder: the link then goes around it (or not
 * at all) instead of paving over the wonder.
 */
function placeLeisurePiece(ctx: WorldContext, civ: Civilization, site: AiLeisureSite, kind: AiLeisureKind): void {
  const origin = ctx.tiles[site.y][site.x];
  placeAiStructure(ctx, civ, origin, kind, { rot: site.rot, link: false });
  if (!AI_LEISURE_ROAD_LINKED.has(kind)) return;
  // Guard every waterfall and setpiece the link road could reach: it may run to the capital, up to
  // ROAD_LINK_MAX_REACH tiles out, so a box sized only by the site search would leave the far end unguarded.
  const r = Math.max(AI_LEISURE_CFG.searchRadius + 2, ROAD_LINK_MAX_REACH);
  const guarded: Tile[] = [];
  const guard = (t: Tile | undefined): void => {
    if (t && t.structure === 'none' && !guarded.includes(t)) guarded.push(t);
  };
  for (let y = Math.max(0, site.y - r); y <= Math.min(MAP_SIZE - 1, site.y + r); y++) {
    for (let x = Math.max(0, site.x - r); x <= Math.min(MAP_SIZE - 1, site.x + r); x++) {
      if (ctx.tiles[y][x].hasWaterfall) guard(ctx.tiles[y][x]);
    }
  }
  const climate = reefClimateOf(ctx.climate, ctx.mapPreset);
  for (const sp of findNaturalSetpieces(ctx.tiles, site.x - r, site.y - r, site.x + r, site.y + r, climate)) {
    guard(ctx.tiles[sp.y]?.[sp.x]);
  }
  for (const t of guarded) t.structure = 'ruins';
  try {
    connectSiteToRoadNetwork(ctx, civ, origin);
  } finally {
    for (const t of guarded) t.structure = 'none';
  }
}

// --- the turn ---------------------------------------------------------------------------------------------------

export interface AiLeisureOpts {
  /** The civ has a power plant and most of its buildings are powered (the pier and the clubhouse need power). */
  powerReady: boolean;
  /** Gold held back for a town charter (see `aiTownSavingGoal`); kept on top of the reserve. */
  savingFor?: number;
}

/**
 * One computer civ's turn for nature reserves and seaside fronts. At most one piece is started, and only on the civ's
 * own turn (`aiLeisureTurn`), at peace, with fewer than `maxUnfinished` such pieces going and gold, wood and stone to
 * spare after the reserve. `civStructTiles` is the civ's owned structure tiles (the census the tick already builds).
 * Returns what was placed, or null.
 */
export function stepAiLeisureBuild(
  ctx: WorldContext,
  civ: Civilization,
  civStructTiles: readonly Tile[],
  opts: AiLeisureOpts
): AiLeisureBuild | null {
  const cfg = AI_LEISURE_CFG;
  if (civ.id === ctx.chosenCivId || !civ.isAlive || civ.era < 2 || civ.population < cfg.minPop.reserve_lodge) return null;
  if (!aiLeisureTurn(ctx, civ)) return null;
  const savingFor = opts.savingFor ?? 0;
  // a poor civ stops here, before any scan: nothing it could build costs less than this
  if (civ.gold < aiLeisureReserveGold(civ, savingFor) + STRUCTURE_DEFS.nature_boardwalk.goldCost) return null;
  const anchors: readonly Coord[] = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
  if (anchors.length === 0 || aiCivAtWar(ctx, civ)) return null;

  const lots = collectLeisureLots(civStructTiles, civ.id);
  const have = new Map<StructureType, number>();
  let unfinished = 0;
  for (const l of lots) {
    have.set(l.st, (have.get(l.st) ?? 0) + 1);
    if (l.t.buildProgress < 100) unfinished++;
  }
  if (unfinished >= cfg.maxUnfinished) return null;

  // the two kinds of district take turns going first
  const natureFirst = (Math.floor(ctx.totalTicks / cfg.everyTicks) + civ.id) % 2 === 0;
  let choice: AiLeisureChoice | null = null;
  for (let pass = 0; pass < 2 && !choice; pass++) {
    choice =
      (pass === 0) === natureFirst
        ? chooseReservePiece(ctx, civ, lots, have, anchors, savingFor)
        : chooseWaterfrontPiece(ctx, civ, lots, have, anchors, opts.powerReady, savingFor);
  }
  if (!choice) return null;

  const { kind, site } = choice;
  const def = STRUCTURE_DEFS[kind];
  civ.wood -= def.woodCost;
  civ.stone -= def.stoneCost;
  civ.gold -= def.goldCost;
  placeLeisurePiece(ctx, civ, site, kind);
  if (kind === 'reserve_lodge') {
    const where = site.setpiece ? ` beside a ${SETPIECE_LABELS[site.setpiece.kind].toLowerCase()}` : '';
    ctx.addChronicle(`${civ.name} opened a Reserve Lodge${where}, and nature visitors are starting to come.`, 'info', { x: site.x, y: site.y });
  } else if (kind === 'arcade_pier' && !have.has('arcade_pier')) {
    ctx.addChronicle(`${civ.name} is building an Arcade Pier out over the water.`, 'info', { x: site.x, y: site.y });
  }
  return { kind, x: site.x, y: site.y, w: site.w, h: site.h };
}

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
        const cg = Math.max(1, (getStructureDensityTier(t.structure) >= 2 ? 4 : 2) + dealCrime - eduCrimeCut);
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
      stepCityMarket(ctx, civ, {
        granaries: stat.granaries,
        warehouses: stat.warehouses,
        eaten: yields.foodConsumed,
        linked: (ctx.borderConnections ?? []).some((c) => c.civId === civ.id),
        billPerTick: yields.running.total,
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
    spawnFleetVehicle(
      'fire_engine',
      (t) => t.structure === 'fire_station' || t.structure === 'fire_aviation_base',
      Math.min(3, stat.fireStations)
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
      stat.hospitals > 0 && (civ.population >= 18 || stat.plaguedTiles > 0) ? Math.min(3, Math.ceil(stat.hospitals)) : 0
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
        ? Math.min(6, compactorDepots + (wasteSiteCount(civ) > 0 ? 1 : 0))
        : Math.min(2, wasteSiteCount(civ))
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
          for (let dy = -1; dy <= bh; dy++) {
            for (let dx = -1; dx <= bw; dx++) {
              if (dx >= 0 && dx < bw && dy >= 0 && dy < bh) continue;
              const nt = ctx.tiles[b.y + dy]?.[b.x + dx];
              if (nt && (nt.structure === 'road' || nt.structure === 'bridge' || nt.structure === 'roundabout') && nt.buildProgress >= 80) {
                return nt;
              }
            }
          }
          return null;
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
                  : st === 'mine' || st === 'coal_mine' || st === 'oil_derrick' || st === 'refinery'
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
            st === 'brewery' ||
            st === 'furniture_mill' ||
            st === 'textile_plant' ||
            st === 'steel_mill' ||
            st === 'auto_plant' ||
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
            st === 'data_center'
          ) {
            const road = adjRoadOf(pt);
            if (road) {
              const chain: 'food' | 'timber' | 'steel_auto' | 'clean_tech' =
                st === 'furniture_mill' || st === 'textile_plant'
                  ? 'timber'
                  : st === 'steel_mill' ||
                      st === 'auto_plant' ||
                      st === 'forge' ||
                      st === 'titan_foundry' ||
                      st === 'showroom'
                    ? 'steel_auto'
                    : st === 'semiconductor_fab' ||
                        st === 'electronics_plant' ||
                        st === 'pharma_lab' ||
                        st === 'data_center'
                      ? 'clean_tech'
                      : 'food';
              if (
                st === 'food_plant' ||
                st === 'brewery' ||
                st === 'furniture_mill' ||
                st === 'textile_plant' ||
                st === 'steel_mill' ||
                st === 'auto_plant' ||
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
      civOwnedUnitCount < AI_GROWTH_CFG.civUnitCap &&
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
      civOwnedUnitCount < AI_GROWTH_CFG.civUnitCap &&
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
  recalculateTerritories(ctx);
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
  const postSystemsByCiv = yield* evaluateCitySystemsSteps(ctx, { reuseBorders: true });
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
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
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
            getStructureZoneCategory(t.structure) === 'residential'
          ) {
            const def = STRUCTURE_DEFS[t.structure];
            const baseBeds = def.housing + (eraWeight(t.structureEra) - 1) * 2 + (t.level - 1) * 4;
            const multLost = t.missingUtility === 'road' ? 0.45 : t.missingUtility === 'water' ? 0.28 : 0.22;
            entry.potentialUtilityBeds += Math.max(1, Math.round(baseBeds * multLost));
          }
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
