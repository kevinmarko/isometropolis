/**
 * Extracted zone growth, parcel merging, density tiers, and business turnover from civAi.ts.
 */
// [feat-budget-emergency]
 // [review-fix]
// [/feat-budget-emergency]
import { STRUCTURE_DEFS, canMergeMultiTileBuilding, getFixedMultiTileDims, getMultiTileSize, getStructureDensityTier, getStructureZoneCategory, isMegaWonder, isMultiTile, isMultiTilePrimary, isMunicipalVehicleRole, eraWeight, ZONE_REDEVELOPABLE_STRUCTURES } from '../constants.ts';
// [feat-living-waterfronts] computer civs build small nature reserves and seaside leisure fronts (see stepAiLeisureBuild)
// [/feat-living-waterfronts]
import { getDistrictForTile } from '../districts.ts';
// [feat-district-identity]
import { identityTierCap } from '../districtIdentity.ts';
// [/feat-district-identity]
import { NIGHTLIFE_GROWTH_EVERY, planNightlifeQuarterGrowth } from '../nightlifeGrowth.ts';
import {
  isStructureNativeToZone,
} from '../nightlife.ts';
import { isRoadPassable } from '../maritime.ts';
import { canRedevelopTile } from '../neighborhoods.ts';
import { excavateRuinsTile, isUnexploredRuin } from '../tourism.ts';
import {
  DESIRABILITY_SKYSCRAPER_CATASTROPHIC_FLOOR,
  businessCloseScore,
  businessReopenScore,
  computeDesirability,
  declineScoreThreshold,
  isInDeclineGrace,
  isInUpgradeGrace,
  noteCivDemand,
  shouldCloseBusiness,
  shouldDecline,
  vacantLongEnough,
  type Desirability,
} from '../desirability.ts';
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
} from '../densityDemand.ts';
import { Civilization, EraId, IndustrialNeeds, MAP_SIZE, RciDemand, StructureType, Tile, UnitRole, WorldContext, ZoneCategory, ZoneDensity } from '../../types.ts';
import { isElevatedDeckOverhead } from '../elRailPlacement.ts';
import {
  CLOSURE_CHANCE,
  closureBudget,
  hashedRoll,
  isClosableBusiness,
  isVacant,
  renewalUpgradeBudget,
  setVacancy,
  vacantCap,
} from '../vacancy.ts';
import { computeConstructionRate, initialConstructionProgress } from '../construction.ts';
import { isReservedDeposit } from '../mineSites.ts';



import { hasWaterNearby, pickArchetypeForZone, isArchetypeValidForZoneTier } from './zoneDemand.ts';


/**
 * Fallback structure stats for Phase 4 buildings (`fishing_wharf`, `cannery`) while B4 registers them in
 * `STRUCTURE_DEFS` in `src/sim/constants.ts`. Automatically yields to `STRUCTURE_DEFS[kind]` once present.
 */
import { inBounds, clamp, hasRoadNearby, countOrthogonalBuildings } from './civEconomy.ts';

import { placeAiStructure } from './siteScoring.ts';


/** Shared with the zone tool's gate (engine canZoneTile) so the two lists cannot drift apart. */
const REDEVELOPABLE_RCI = ZONE_REDEVELOPABLE_STRUCTURES;
/** Most livability points coastal Beach Boardwalks can add (citizen well-being, see citySystems.ts). */
export const BEACH_WELLBEING_CAP = 6;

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
export function parcelMemberMismatchesOrigin(tiles: Tile[][], t: Tile): boolean {
  const o = t.multiTileOrigin;
  if (!o) return false;
  const origin = tiles[o.y]?.[o.x];
  if (!origin) return false;
  return t.zone !== origin.zone || t.zoneDensity !== origin.zoneDensity || t.elevation !== origin.elevation;
}

export function isVehicleUnitRole(role: UnitRole): boolean {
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

const HEAVY_TIER3_STRUCTS: ReadonlySet<StructureType> = new Set([
  'apartment',
  'emporium',
  'office_tower',
  'factory',
]);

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
    if (st === 'shophouse') {
      if (roll < 0.72) return [];
      if (roll < 0.9) return rectPairs;
      return [[2, 2], ...rectPairs];
    }
    const canRuralPair = st === 'farm' || st === 'lumber_camp' || st === 'market' || st === 'villa';
    if (canRuralPair && roll >= 0.82) {
      return rectPairs;
    }
    return [];
  }

  if (tier === 2) {
    if (st === 'mixed_block') {
      if (roll < 0.4) return [];
      if (roll < 0.56) return [...slabPairs, ...throughPairs, ...rectPairs];
      if (roll < 0.78) return rectPairs;
      return [[2, 2], ...slabPairs, ...throughPairs, ...rectPairs];
    }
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
    if (st === 'shophouse') return w <= 2 && h <= 2;
    const canRuralPair = st === 'farm' || st === 'lumber_camp' || st === 'market' || st === 'villa';
    return canRuralPair && w * h === 2;
  }
  if (tier === 2) {
    if (w <= 2 && h <= 2) return true;
    if (st === 'mixed_block') return bridgesOppositeRoads && w * h <= 6 && Math.max(w, h) <= 3;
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

export function syncMultiTileProgressAndLevels(ctx: WorldContext, primariesOpt?: Tile[]): void {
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
export function advanceConstructionSite(ctx: WorldContext, civ: Civilization, t: Tile): void {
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
        t.structure === 'ferry_transit_hub' ||
        t.structure === 'transit_hub' ||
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
  const capFromBan = district?.policies.highRiseBan ? (Math.min(target, 2) as ZoneDensity) : target;
  const maxAllowed = district?.policies.historicHeightCap ? (Math.min(capFromBan, 1) as ZoneDensity) : capFromBan;
  for (let d = maxAllowed; d >= 1; d--) {
    if (canSupportDensityTier(ctx, civ, x, y, d as ZoneDensity, blockShare)) {
      return d as ZoneDensity;
    }
  }
  return 1;
}

const ZONE_ROAD_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ZONE_WATER_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ZONE_POWER_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
const ZONE_VISITED_BUF = new Uint32Array(MAP_SIZE * MAP_SIZE);
let zoneStampCounter = 1;

export function isHabitBlockTileForCiv(t: Tile, civId: number): boolean {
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

export function demandForZone(demand: RciDemand, zone: Exclude<ZoneCategory, 'none'>): number {
  if (zone === 'mixed') {
    return Math.max(demand.residential, demand.commercial) * 0.6 + Math.min(demand.residential, demand.commercial) * 0.4;
  }
  return demand[zone];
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
    mixed: [...(cityMix.mixed ?? [0, 0, 0])] as [number, number, number],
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
    if (zt.zone === 'residential' || zt.zone === 'mixed') {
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
  const vacantByZone = { residential: 0, commercial: 0, industrial: 0, mixed: 0 };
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
      const zoneDemand = demandForZone(demand, t.zone);
      const tierDemand =
        allowedTier >= 2
          ? lotTierDemand(
              ctx,
              t,
              des,
              allowedTier,
              liveMix,
              t.zone === 'residential' || t.zone === 'mixed' ? localResDelta(x, y) : undefined
            )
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
            (t.zone === 'residential' || t.zone === 'mixed') &&
            (curCat === 'residential' || curCat === 'mixed' || t.structure === 'loft_apartments') &&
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
        ? lotTierDemand(
            ctx,
            t,
            item.des,
            item.allowedTier,
            liveMix,
            t.zone === 'residential' || t.zone === 'mixed' ? localResDelta(t.x, t.y) : undefined
          )
        : undefined;
    const effectiveTier: ZoneDensity = pickNewLotTier(ctx, t, liveTierDemand, item.allowedTier);
    let nextStruct = pickArchetypeForZone(ctx, t, t.zone, effectiveTier, item.des, needs);
    let def = STRUCTURE_DEFS[nextStruct];

    let chosenOx = t.x;
    let chosenOy = t.y;
    let chosenW = 1;
    let chosenH = 1;
    const rot = (t.x * 5 + t.y * 7 + civ.id * 3) % 4;
    const allowRare3x3 = effectiveTier === 3 && ((t.landValue ?? 40) >= 60 || demandForZone(demand, t.zone) >= 68);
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
    if (t.zone === 'residential' || t.zone === 'mixed') {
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
      const allowRare3x3 = effectiveTier === 3 && ((t.landValue ?? 40) >= 60 || demandForZone(demand, t.zone) >= 68);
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
                  !(getStructureDensityTier(cell.structure) === 1 && demandForZone(demand, t.zone) >= 80)) ||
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
  vacantByZone: { residential: number; commercial: number; industrial: number; mixed?: number },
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
  return area > 1 || t.structure === 'office_tower' || t.structure === 'apartment' || t.structure === 'mixed_tower';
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
        : t.zone === 'mixed'
          ? lowerTier === 2 && civ.era >= 2
            ? 'mixed_block'
            : 'shophouse'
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
