/**
 * Adaptive reuse of old warehouses (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A5.
 *
 * As a city modernises, an old industrial shell that no longer fits its street becomes lofts (homes), a warehouse
 * gallery (culture and tourism) or a craft market (shop jobs and tourism). The converted lot keeps its footprint
 * (`multiTileOrigin` / `multiTileSize`), its owner, its `historic` flag (and so the land-value bonus), and remembers
 * the building it replaced in `Tile.adaptedFrom` (saved, key 'ar'; cleared when the lot is bulldozed).
 *
 * Two ways in:
 *  - the macro tick (`tickAdaptiveReuse`): the player's own old warehouses, or closed workshops and mills, convert on
 *    their own once they are old enough and the street around them has become homes and shops;
 *  - the `civ_adapt_reuse` tool (`playerReuseCheck` + `convertToReuse`): the player picks any finished old building of
 *    theirs for a fee, with none of the age or neighbourhood conditions.
 *
 * Everything here is deterministic: rolls hash the lot position and `ctx.totalTicks` (never `ctx.rng` or
 * `Math.random`), so a saved game replays the same conversions. Age is read from the pace clock (`paceYear`).
 */
import type { AdaptiveReuseChoice, Civilization, Coord, EraId, StructureType, Tile, WorldContext } from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';
import { ERA_DEFS, STRUCTURE_DEFS, eraWeight, getMultiTileSize, getStructureZoneCategory } from '../constants.ts';
import { isNeighborhoodBuildingStructure } from '../neighborhoods.ts';
import { hashedRoll, isVacant } from '../vacancy.ts';

/** What an old building can become. */
export const REUSE_TARGETS: readonly StructureType[] = ['loft_apartments', 'gallery_loft', 'craft_market'];

/**
 * Old industrial shells that can be adapted: the storehouse and the low brick workshops and mills that fill
 * warehouse districts. Heavy plants (factories, mills of steel, fabs, logistics hubs, mines) are never adapted.
 */
export const REUSE_SOURCES: ReadonlySet<StructureType> = new Set<StructureType>([
  'warehouse',
  'workshop',
  'forge',
  'textile_plant',
  'furniture_mill',
  'brewery',
]);

/**
 * Sources the macro tick may convert while they are still open. A working workshop or mill is a business the player
 * (or the market) decides about; the tick only takes it once it has closed. Warehouses never close (they keep the city
 * supplied), so they are the ones judged by their neighbourhood.
 */
const REUSE_AUTO_OPEN_SOURCES: ReadonlySet<StructureType> = new Set<StructureType>(['warehouse']);

/** A building must be at least this many ticks old (read from `builtYear`, a pace-year stamp). */
export const REUSE_MIN_AGE_TICKS = 200;
/** The city (its civ) must have reached this age. */
export const REUSE_MIN_CIV_ERA = 2;
/** Share of the buildings around a lot (the ring two tiles wide) that must be homes or shops. */
export const REUSE_NEIGHBOUR_SHARE = 0.5;
/** Fewer built or zoned neighbours than this is open land, not a neighbourhood. */
export const REUSE_MIN_NEIGHBOURS = 6;
/** At most one conversion per this many industrial lots in the slice, per tick (like CLOSURE_BUDGET_DIVISOR). */
export const REUSE_BUDGET_DIVISOR = 150;
/** Map rows scanned per macro tick: the whole map is covered every ceil(256 / 8) = 32 ticks. */
export const REUSE_SLICE_ROWS = 8;
/** Chance per visit that a ready lot converts (so a street changes gradually, not all at once). */
export const REUSE_CONVERT_CHANCE = 0.15;
/** A craft market wants water within this many tiles of the lot. */
export const REUSE_WATER_RANGE = 3;

const REUSE_ROLL_SALT = 0x5eed;
const FALLBACK_PACE_YEAR_TICKS = 96;

/** True for the old industrial shells this feature can adapt. */
export function isReuseSource(st: StructureType): boolean {
  return REUSE_SOURCES.has(st);
}

/** True for the three buildings a conversion can produce. */
export function isReuseTarget(st: StructureType): boolean {
  return st === 'loft_apartments' || st === 'gallery_loft' || st === 'craft_market';
}

/** Gold the player pays to adapt a lot into `target` (the target's own build cost; one fee per lot). */
export function reuseFee(target: StructureType): number {
  return STRUCTURE_DEFS[target]?.goldCost ?? 0;
}

/** The most conversions one tick may make, for `industrialLots` industrial lots in the scanned slice. */
export function reuseBudget(industrialLots: number): number {
  return industrialLots <= 0 ? 0 : Math.ceil(industrialLots / REUSE_BUDGET_DIVISOR);
}

/** Plain-language names for messages. */
function targetLabel(target: StructureType): string {
  if (target === 'loft_apartments') return 'lofts';
  if (target === 'gallery_loft') return 'a gallery';
  return 'a craft market';
}

// ---------------------------------------------------------------------------------------------------------------
// Lot helpers

/** The primary (origin) tile of the lot `t` belongs to, or null when the lot is broken or off the map. */
function lotOrigin(ctx: WorldContext, t: Tile | undefined | null): Tile | null {
  if (!t) return null;
  const org = t.multiTileOrigin;
  if (!org) return t;
  const o = ctx.tiles[org.y]?.[org.x];
  return o ?? null;
}

function lotSize(o: Tile): { w: number; h: number } {
  return getMultiTileSize(o);
}

/** Every cell of the lot (the origin's footprint) is the same finished building of one owner, and not burning. */
function lotIsReady(ctx: WorldContext, o: Tile): boolean {
  const { w, h } = lotSize(o);
  for (let dy = 0; dy < h; dy++) {
    const row = ctx.tiles[o.y + dy];
    if (!row) return false;
    for (let dx = 0; dx < w; dx++) {
      const c = row[o.x + dx];
      if (
        !c ||
        c.structure !== o.structure ||
        c.ownerCivId !== o.ownerCivId ||
        c.buildProgress < 100 ||
        c.onFire > 0
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Every cell of the lot a click should select: the whole footprint of a merged lot, so the edit history (undo) covers
 * all of it. Only the first coordinate is read; anything else (a drag) is ignored by this tool.
 */
export function reuseLotCoords(ctx: WorldContext, coords: Coord[]): Coord[] {
  const first = coords[0];
  if (!first) return coords;
  const t = ctx.tiles[first.y]?.[first.x];
  const o = lotOrigin(ctx, t);
  if (!o) return [first];
  const { w, h } = lotSize(o);
  const out: Coord[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: o.x + dx, y: o.y + dy });
  return out;
}

/**
 * True while a freight truck still has this lot's street frontage as one end of its route. Trucks run between roads
 * beside a source and a sink (civAi.ts); an end inside the lot or the ring of tiles around it (where that road sits)
 * counts. Cheap enough to call only for a lot about to convert (a scan of the unit list).
 */
export function hasFreightRoutedTo(ctx: WorldContext, o: Tile): boolean {
  const { w, h } = lotSize(o);
  const x0 = o.x - 1;
  const y0 = o.y - 1;
  const x1 = o.x + w;
  const y1 = o.y + h;
  const inBox = (x: number | undefined, y: number | undefined): boolean =>
    x !== undefined && y !== undefined && x >= x0 && x <= x1 && y >= y0 && y <= y1;
  for (let i = 0; i < ctx.units.length; i++) {
    const u = ctx.units[i];
    if (u.role !== 'freight_truck' || u.hp <= 0) continue;
    if (inBox(u.homeX, u.homeY) || inBox(u.railDestX, u.railDestY)) return true;
  }
  return false;
}

/** True when some tile of the lot, or one touching it, is Historic. */
function nextToHistoric(ctx: WorldContext, o: Tile): boolean {
  const { w, h } = lotSize(o);
  for (let y = o.y - 1; y <= o.y + h; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = o.x - 1; x <= o.x + w; x++) {
      if (row[x]?.historic) return true;
    }
  }
  return false;
}

/** True when open water or a canal lies within `REUSE_WATER_RANGE` tiles of the lot. */
function nearWater(ctx: WorldContext, o: Tile): boolean {
  const { w, h } = lotSize(o);
  for (let y = o.y - REUSE_WATER_RANGE; y < o.y + h + REUSE_WATER_RANGE; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = o.x - REUSE_WATER_RANGE; x < o.x + w + REUSE_WATER_RANGE; x++) {
      const n = row[x];
      if (n && (n.structure === 'canal' || n.terrain === 'water' || n.terrain === 'deep_water')) return true;
    }
  }
  return false;
}

/** What the lot becomes: next to heritage a gallery, by the water a craft market, otherwise lofts. */
function pickTarget(ctx: WorldContext, o: Tile): StructureType {
  if (nextToHistoric(ctx, o)) return 'gallery_loft';
  if (nearWater(ctx, o)) return 'craft_market';
  return 'loft_apartments';
}

/**
 * True when the street around the lot has become homes and shops: at least `REUSE_NEIGHBOUR_SHARE` of the buildings
 * (and zoned empty lots) in the two-tile ring are residential or commercial, out of at least `REUSE_MIN_NEIGHBOURS`.
 * Roads, canals, rails and bare unzoned land do not count either way.
 */
function neighbourhoodQualifies(ctx: WorldContext, o: Tile): boolean {
  const { w, h } = lotSize(o);
  let total = 0;
  let homesAndShops = 0;
  for (let y = o.y - 2; y < o.y + h + 2; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    const insideY = y >= o.y && y < o.y + h;
    for (let x = o.x - 2; x < o.x + w + 2; x++) {
      if (insideY && x >= o.x && x < o.x + w) continue;
      const n = row[x];
      if (!n) continue;
      const st = n.structure;
      if (st === 'none' || st === 'ruins') {
        if (n.zone === 'residential' || n.zone === 'commercial' || n.zone === 'mixed') {
          total++;
          homesAndShops++;
        } else if (n.zone === 'industrial') {
          total++;
        }
        continue;
      }
      if (!isNeighborhoodBuildingStructure(st)) continue;
      total++;
      const cat = getStructureZoneCategory(st);
      if (cat === 'residential' || cat === 'commercial' || cat === 'mixed' || isReuseTarget(st)) homesAndShops++;
    }
  }
  return total >= REUSE_MIN_NEIGHBOURS && homesAndShops >= total * REUSE_NEIGHBOUR_SHARE;
}

/** The lot has stood at least `REUSE_MIN_AGE_TICKS` ticks (`builtYear` is a pace-year stamp; unstamped lots wait). */
function oldEnough(ctx: WorldContext, o: Tile): boolean {
  if (o.builtYear === undefined || !Number.isFinite(ctx.paceYear)) return false;
  const yearTicks = Number.isFinite(ctx.paceYearTicks) && ctx.paceYearTicks > 0 ? ctx.paceYearTicks : FALLBACK_PACE_YEAR_TICKS;
  return (ctx.paceYear - o.builtYear) * yearTicks >= REUSE_MIN_AGE_TICKS;
}

// ---------------------------------------------------------------------------------------------------------------
// Public rules

/**
 * Which reuse building the macro tick would turn this lot into (loft_apartments, gallery_loft or craft_market), or
 * null when it should stay as it is. Needs: the player's own city in Age II+, a finished idle lot of an old industrial
 * shell, at least `REUSE_MIN_AGE_TICKS` old, no freight routed to it, and either closed down (any source) or, for a
 * warehouse, surrounded by homes and shops.
 */
export function reuseTargetFor(ctx: WorldContext, t: Tile): StructureType | null {
  const o = lotOrigin(ctx, t);
  if (!o || o.ownerCivId === null || o.ownerCivId !== ctx.chosenCivId) return null;
  if (!REUSE_SOURCES.has(o.structure)) return null;
  const civ = ctx.getCiv(o.ownerCivId);
  if (!civ || civ.era < REUSE_MIN_CIV_ERA) return null;
  if (!lotIsReady(ctx, o) || !oldEnough(ctx, o)) return null;
  const vacant = isVacant(o);
  if (!vacant && !REUSE_AUTO_OPEN_SOURCES.has(o.structure)) return null;
  if (!vacant && !neighbourhoodQualifies(ctx, o)) return null;
  if (hasFreightRoutedTo(ctx, o)) return null;
  return pickTarget(ctx, o);
}

/**
 * Converts the lot of `t` into `target` in place. Returns false (changing nothing) when the lot is not an old
 * industrial shell, is unowned, is still being built, is on fire, has freight routed to it, belongs to a city below
 * Age II, or `target` is not a reuse building. It does not judge age or neighbourhood: those decide whether the
 * macro tick picks a lot, the player may choose any.
 *
 * Every cell keeps its footprint, owner and Historic flag; the closed-down stamp is cleared. The caller refreshes the
 * city (`evaluateCitySystems` / `recalculatePopAndCap`) afterwards so housing counts the new lofts.
 */
export function convertToReuse(ctx: WorldContext, t: Tile, target: StructureType): boolean {
  if (!isReuseTarget(target)) return false;
  const o = lotOrigin(ctx, t);
  if (!o || o.ownerCivId === null || !REUSE_SOURCES.has(o.structure)) return false;
  const civ = ctx.getCiv(o.ownerCivId);
  if (!civ || (civ.era < REUSE_MIN_CIV_ERA && !ctx.infiniteMana)) return false;
  if (!lotIsReady(ctx, o) || hasFreightRoutedTo(ctx, o)) return false;

  const from = o.structure;
  const def = STRUCTURE_DEFS[target];
  const { w, h } = lotSize(o);
  const era = Math.min(3, Math.max(def.minEra, civ.era)) as EraId;
  const areaMult = 1 + (w * h - 1) * 0.35;
  const maxHp = Math.round(def.maxHp * (1 + (eraWeight(era) - 1) * 0.35) * areaMult);
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const c = ctx.tiles[o.y + dy][o.x + dx];
      c.structure = target;
      c.structureEra = era;
      c.adaptedFrom = from;
      c.level = 1;
      c.maxHp = maxHp;
      c.hp = maxHp;
      c.buildProgress = 100;
      c.vacantSince = undefined;
      c.blightLevel = undefined; // refurbished: reads as unblighted (undefined keeps packed and full saves identical)
      c.designSeed = undefined;
      c.designSeedSt = undefined;
      // `historic`, `ownerCivId`, `multiTileOrigin` / `multiTileSize`, `builtYear` and `zone` stay as they were.
      ctx.markTileDirty?.(o.x + dx, o.y + dy);
    }
  }
  ctx.spawnEffect({
    type: 'spark',
    x: o.x + w * 0.5,
    y: o.y + h * 0.5,
    timer: 0.55,
    maxTimer: 0.55,
    color: '#fbbf24',
  });
  return true;
}

/** The outcome of the player's click on an old building. */
export type PlayerReuseCheck =
  | { ok: true; origin: Tile; target: StructureType; fee: number }
  | { ok: false; reason: string };

/**
 * Can this civ adapt the clicked tile's lot right now, and into what, for how much? The player needs none of the age
 * or neighbourhood conditions of the macro tick; only a finished, idle old industrial building of their own, no freight
 * still arriving, and enough gold. `reason` is plain language for the player.
 */
export function playerReuseCheck(
  ctx: WorldContext,
  civ: Civilization,
  t: Tile | undefined,
  preferredTarget: AdaptiveReuseChoice = 'auto'
): PlayerReuseCheck {
  const o = lotOrigin(ctx, t);
  if (!o || !REUSE_SOURCES.has(o.structure)) {
    return {
      ok: false,
      reason: 'Only old warehouses, workshops and mills can be adapted. Click one to turn it into lofts, a gallery or a craft market.',
    };
  }
  if (o.ownerCivId !== civ.id) return { ok: false, reason: 'You can only adapt your own buildings.' };
  if (!ctx.infiniteMana && civ.era < REUSE_MIN_CIV_ERA) {
    return { ok: false, reason: `Adapting old buildings needs ${ERA_DEFS[REUSE_MIN_CIV_ERA as EraId].name}.` };
  }
  if (!lotIsReady(ctx, o)) {
    return { ok: false, reason: 'Wait until the building is finished and not on fire before adapting it.' };
  }
  if (hasFreightRoutedTo(ctx, o)) {
    return { ok: false, reason: 'Freight trucks are still delivering here. Try again in a moment.' };
  }
  const target: StructureType =
    preferredTarget !== 'auto' && isReuseTarget(preferredTarget) ? preferredTarget : pickTarget(ctx, o);
  const fee = reuseFee(target);
  if (!ctx.infiniteMana && civ.gold < fee) {
    return { ok: false, reason: `Needs ${fee} gold to turn this into ${targetLabel(target)}.` };
  }
  return { ok: true, origin: o, target, fee };
}

// ---------------------------------------------------------------------------------------------------------------
// Macro tick

const candidateBuf: Tile[] = [];

/**
 * Macro-tick auto-conversion. Scans a rotating slice of `REUSE_SLICE_ROWS` map rows per tick (the whole map every 32
 * ticks), collects the player's old industrial shells in it, and converts at most `reuseBudget(industrial lots in the
 * slice)` of the ones that pass a hashed roll and `reuseTargetFor`. Costs one pass over the slice; the neighbourhood
 * and freight checks only run for the few lots that win the roll.
 */
export function tickAdaptiveReuse(ctx: WorldContext): void {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive || civ.era < REUSE_MIN_CIV_ERA) return;
  const tick = Math.floor(ctx.totalTicks);
  if (!Number.isFinite(tick) || tick < 0) return;
  const startRow = (tick * REUSE_SLICE_ROWS) % MAP_SIZE;
  const startCol = (tick * 37) % MAP_SIZE; // rotate the column order so the budget does not always favour the west edge
  const chosenId = ctx.chosenCivId;

  candidateBuf.length = 0;
  let industrialLots = 0;
  for (let r = 0; r < REUSE_SLICE_ROWS; r++) {
    const row = ctx.tiles[(startRow + r) % MAP_SIZE];
    if (!row) continue;
    for (let i = 0; i < MAP_SIZE; i++) {
      const t = row[(startCol + i) % MAP_SIZE];
      if (t.ownerCivId !== chosenId || t.structure === 'none') continue;
      if (getStructureZoneCategory(t.structure) !== 'industrial') continue;
      const org = t.multiTileOrigin;
      if (org && (org.x !== t.x || org.y !== t.y)) continue; // count and convert a lot once, from its origin
      industrialLots++;
      if (REUSE_SOURCES.has(t.structure) && t.buildProgress >= 100) candidateBuf.push(t);
    }
  }
  const budget = reuseBudget(industrialLots);
  if (budget === 0 || candidateBuf.length === 0) {
    candidateBuf.length = 0;
    return;
  }

  let converted = 0;
  for (let i = 0; i < candidateBuf.length && converted < budget; i++) {
    const t = candidateBuf[i];
    if (hashedRoll(t.x, t.y, tick, REUSE_ROLL_SALT) >= REUSE_CONVERT_CHANCE) continue;
    const target = reuseTargetFor(ctx, t);
    if (target && convertToReuse(ctx, t, target)) converted++;
  }
  candidateBuf.length = 0;
  if (converted > 0) ctx.recalculatePopAndCap();
}
