import type { StructureType, Tile, WorldContext } from '../types.ts';
import { getMultiTileSize, getStructureZoneCategory } from './constants.ts';

/** A closed (vacant) building must stay empty at least this many `ctx.totalTicks` before it may reopen. */
export const VACANCY_MIN_TICKS = 48;

/** At most this share of a zone's buildings may be vacant at once. */
export const VACANT_SHARE_CAP = 0.08;

/** True when the building has closed down: `vacantSince` holds the `ctx.totalTicks` stamp of the closure. */
export function isVacant(t: Tile): boolean {
  return t.vacantSince !== undefined;
}

/**
 * True when a building should be drawn boarded-up and dark: it is vacant, or it has exactly the conditions the
 * renderer used before vacancy existed (no road, no job, or plague). Fields read: `vacantSince`,
 * `missingUtility` ('road' | 'job') and `plagueTimer`.
 */
export function isAbandonedLook(t: Tile): boolean {
  return (
    t.vacantSince !== undefined ||
    t.missingUtility === 'road' ||
    t.missingUtility === 'job' ||
    t.plagueTimer > 0
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Business turnover (used by the zone pass in civAi.ts)

/**
 * Chance per tick that one unviable business, once it is picked for the tick, actually shuts. Low on purpose: a lot
 * has to stay unviable for several ticks (about ten on average) before it closes, so a one-tick dip in customers, a
 * brief outage or a passing crime wave does not empty a street.
 */
export const CLOSURE_CHANCE = 0.1;

/** The zone pass may close about one business per this many finished buildings of the zone, per civ per tick. */
export const CLOSURE_BUDGET_DIVISOR = 150;

/** The most businesses one civ may close in one tick, for `zoneBuildings` finished buildings in the zone. */
export function closureBudget(zoneBuildings: number): number {
  return zoneBuildings <= 0 ? 0 : Math.ceil(zoneBuildings / CLOSURE_BUDGET_DIVISOR);
}

/**
 * How many buildings of a zone may be vacant at once (`VACANT_SHARE_CAP` of its finished buildings, rounded down, so a
 * hamlet of a dozen shops never loses one and the share can never exceed the cap).
 */
export function vacantCap(zoneBuildings: number): number {
  return Math.floor(VACANT_SHARE_CAP * Math.max(0, zoneBuildings));
}

/**
 * A roll in [0, 1) hashed from a lot's position, the tick and a salt. It never draws from `ctx.rng`, so closures and
 * reopenings do not move the random stream every other system shares, and a saved game replays the same rolls.
 */
export function hashedRoll(x: number, y: number, tick: number, salt = 0): number {
  let h =
    Math.imul(x + 1, 0x9e3779b1) ^
    Math.imul(y + 1, 0x85ebca6b) ^
    Math.imul((tick | 0) + 1, 0xc2b2ae35) ^
    Math.imul(salt + 1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * Per-tick budget of upgrades in a gentrifying district is this much larger than elsewhere (+50%): money is flowing
 * into the area, so old poor buildings are replaced faster there.
 */
export const GENTRIFYING_UPGRADE_BONUS = 0.5;

/** The per-tick upgrade budget for a lot, given the city's base budget and whether its district is gentrifying. */
export function renewalUpgradeBudget(base: number, gentrifying: boolean): number {
  return gentrifying ? base + Math.ceil(base * GENTRIFYING_UPGRADE_BONUS) : base;
}

/**
 * The businesses that can fail for want of customers or workers: shops, banks, department stores and offices
 * (commercial), and workshops, forges and factories (industrial). Farms, granaries, lumber camps, mines and
 * warehouses never close this way: they are tied to the land or keep the city fed, and a closure there would starve
 * the city rather than reflect demand.
 */
export function isClosableBusiness(st: StructureType): boolean {
  const cat = getStructureZoneCategory(st);
  if (cat === 'commercial') return true;
  return (
    st === 'workshop' ||
    st === 'forge' ||
    st === 'factory' ||
    st === 'food_plant' ||
    st === 'brewery' ||
    st === 'furniture_mill' ||
    st === 'textile_plant' ||
    st === 'electronics_plant' ||
    st === 'pharma_lab' ||
    st === 'auto_plant' ||
    st === 'steel_mill' ||
    st === 'semiconductor_fab'
  );
}

/**
 * Closes (`since` = a `ctx.totalTicks` stamp) or reopens (`undefined`) the whole footprint of the building whose
 * primary tile is `t`, and marks every cell dirty so the renderer redraws it. A no-op for cells already in that state.
 */
export function setVacancy(ctx: WorldContext, t: Tile, since: number | undefined): void {
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const { w, h } = getMultiTileSize(t);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cell = ctx.tiles[oy + dy]?.[ox + dx];
      if (!cell || cell.vacantSince === since) continue;
      cell.vacantSince = since;
      ctx.markTileDirty?.(ox + dx, oy + dy);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Player text

/**
 * The inspector line for a closed building, or null when the building is open: "Closed: <why>. <what to build>. It
 * will reopen or be replaced once the area recovers." The reason is read off the lot itself (missing road, missing
 * workers or jobs, missing power or water) and otherwise falls back to the usual cause for its kind of business.
 * Plain language only: it never names a field.
 */
export function vacantBuildingNotice(t: Tile): string | null {
  if (t.vacantSince === undefined) return null;
  const factory = getStructureZoneCategory(t.structure) === 'industrial';
  let reason: string;
  let fix: string;
  if (t.missingUtility === 'road') {
    reason = 'no road reaches it, so goods, workers and customers cannot get in';
    fix = 'Connect it to a road.';
  } else if (t.missingUtility === 'job') {
    reason = factory ? 'not enough workers live nearby' : 'no workers or jobs nearby';
    fix = 'Build homes close by and connect them with roads or transit.';
  } else if (t.missingUtility === 'power') {
    reason = 'it has no power';
    fix = 'Connect it to a power works.';
  } else if (t.missingUtility === 'water') {
    reason = 'it has no water';
    fix = 'Connect it to a water main.';
  } else if (factory) {
    reason = 'it cannot get supplies or workers';
    fix = 'Check the roads to farms and mines, and build homes nearby.';
  } else {
    reason = 'too few customers nearby';
    fix = 'Add homes, parks or transit stops around it.';
  }
  return `Closed: ${reason}. ${fix} It will reopen or be replaced once the area recovers.`;
}
