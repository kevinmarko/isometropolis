/**
 * AI site scoring, placement, and memoized road-proximity checks extracted from civAi.ts.
 * Strict one-way dependency: civAi.ts -> siteScoring.ts -> civEconomy.ts (zero circular imports).
 */
// [feat-budget-emergency]
import {
  clearCemeteryRecords,
} from '../deathcare.ts';
// [/feat-budget-emergency]
import {
  getAiDefaultMultiTileDims,
  getFixedMultiTileDims,
  isHighwayTile,
  eraWeight,
} from '../constants.ts';
import {
  connectSiteToRoadNetwork,
  requiresRoadConnection,
} from '../citySystems.ts';
// [feat-living-waterfronts] computer civs build small nature reserves and seaside leisure fronts (see stepAiLeisureBuild)
// [/feat-living-waterfronts]
// [feat-district-identity]
// [/feat-district-identity]
import {
  isNavigableWater,
  isRoadPassable,
} from '../maritime.ts';
import { resolveBuildingPlacementRot } from '../stationAlignment.ts';
import { needsWaterIntake, touchesIntakeWater } from '../utilities/common.ts';
import {
  maybeDiscoverTunnelArtifact,
} from '../tourism.ts';
import {
  Civilization,
  MAP_SIZE,
  StructureType,
  Tile,
  WorldContext,
} from '../../types.ts';
import { hasStoneDeposit, isCoalSeam, isOilField, isReservedDeposit } from '../mineSites.ts';
import {
  CANNERY_SUPPLY_RANGE,
  FISHING_WHARF_REACH,
  isCannery,
  isFishShoal,
  isFishingWharf,
  shoalsInReach,
} from '../fishing.ts';
import { HABITAT_PER_DEER, habitatCount } from '../hunting.ts';


import { countOrthogonalBuildings, getStructureDefSafe, hasNearbyTile, hasRoadNearby, inBounds, servicePlazaGoldAt } from './civEconomy.ts';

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
export function siteSharedScore(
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
  if ((kind === 'dock' || kind === 'cruise_terminal' || kind === 'cargo_seaport') && t.resourceNode === 'fish') return -Infinity;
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
  if (
    (kind === 'campus_quad' || kind === 'campus_dorm' || kind === 'campus_field' || kind === 'campus_chapel') &&
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      4,
      (n) =>
        n.ownerCivId === civ.id &&
        (n.structure === 'university' ||
          n.structure === 'campus_quad' ||
          n.structure === 'campus_dorm' ||
          n.structure === 'campus_field' ||
          n.structure === 'campus_chapel')
    )
  ) {
    score += 24;
  }
  if (
    kind === 'library' &&
    hasNearbyTile(
      ctx.tiles,
      x,
      y,
      5,
      (n) => n.ownerCivId === civ.id && (n.structure === 'school' || n.structure === 'university' || n.structure === 'town_hall')
    )
  ) {
    score += 14;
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
