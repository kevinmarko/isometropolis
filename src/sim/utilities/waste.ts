/**
 * Trash collection & disposal (workstream C, docs/features/utilities-overhaul.md §2 "Trash").
 *
 * COLLECTION is the coverage radius from citySystems (`sanitationCoverage`: recycling centres, landfills and
 * incinerators alike). DISPOSAL is tons per tick (`disposalCapacityPerTick`). Each tick:
 *
 *  1. civAi's per-tile trash tick adds what every building makes (3 t, 5 t for factory / market; x0.7 inside a
 *     recycling centre's radius) to `civ.wasteGenAcc`, and what covered tiles hand to the trucks to `civ.wasteColAcc`.
 *  2. `settleWaste` (called once per world tick right after that loop) turns them into
 *     `civ.wasteDisposalRatio` = min(1, ledger disposal capacity / collected tons) for the NEXT tick's tile tick (a
 *     one-tick lag), spreads the accepted tons over the landfills (`landfillFill`), and charges the incinerator
 *     upkeep. Covered tiles shrink by `8 x ratio` and add back `generated x (1 - ratio)`, so a disposal shortfall
 *     shows as a growing backlog on the map and in the ledger.
 *
 * `settleWaste` is not part of evaluateCitySystems (that runs two or more times per tick and is under a V8
 * bytecode budget). It only walks the civ's landfills / ledger source lines, never the map.
 */
import type { Civilization, StructureType, Tile, WorldContext } from '../../types.ts';
import { STRUCTURE_DEFS, getDepartmentBudgetMult } from '../constants.ts';

/** Tons a landfill takes before it is full (100%). One landfill at 800 t/tick lasts ~3,000 ticks (~31.25 pace years). */
export const LANDFILL_CAPACITY_TONS = 2_400_000;
/** Share of generated trash a recycling centre removes inside its radius (x0.7). */
export const RECYCLING_GENERATION_CUT = 0.3;
/** Gold per finished incinerator per tick (the ledger's fuel figure for waste-to-energy plants). */
export const INCINERATOR_UPKEEP_GOLD = 3;
/** wasteLoad (0-100) a covered tile sheds per tick at full disposal (the old flat -8). */
export const COLLECTION_RATE = 8;

/** MW produced by one finished incinerator (waste-to-energy). Read by power.ts. */
export function incineratorMw(_ctx: WorldContext, civ: Civilization | null, _t: Tile): number {
  return (civ?.era ?? 1) >= 3 ? 150 : 75;
}

/** Tons of trash per tick one finished disposal site can take. A full landfill takes 0. */
export function disposalCapacityPerTick(t: Tile): number {
  switch (t.structure) {
    case 'landfill':
      return (t.landfillFill ?? 0) >= 100 ? 0 : 800;
    case 'incinerator':
      return 1200;
    case 'recycling_center':
      return 350;
    default:
      return 0;
  }
}

/** Trash units one building makes per tick before recycling. */
/**
 * Base collection radius (tiles, at a 100% Utilities budget) per waste site. Landfill trucks range farthest
 * (the dump sits out of town and its fleet is built for long hauls); an incinerator's crews work a tighter
 * urban beat; a recycling centre sits between. The budget scales it, with a floor of half the base.
 */
export const WASTE_COLLECTION_RADIUS: Readonly<Partial<Record<StructureType, number>>> = {
  landfill: 28,
  recycling_center: 22,
  incinerator: 18,
};

export function wasteCollectionRadius(st: StructureType, utilMult: number): number {
  const base = WASTE_COLLECTION_RADIUS[st] ?? 14;
  return Math.max(Math.ceil(base / 2), Math.round(base * utilMult));
}

/**
 * Landfill nuisance multiplier from how full it is: 0.5 when freshly opened (small working face), 1.25 when
 * full (a mountain of exposed trash, methane and gulls). Scales both its smog and its land-value penalty.
 */
export function landfillNuisanceScale(t: Tile): number {
  const f = Math.min(100, Math.max(0, t.landfillFill ?? 0)) / 100;
  return 0.5 + 0.75 * f;
}

/** Number of landfill mound heights (0..LANDFILL_STEPS) the 3D model and the chunk signature use. */
export const LANDFILL_STEPS = 5;
/** Landfill fill (0-100, may be missing) -> mound step 0..LANDFILL_STEPS. */
export function landfillFillBucket(fill: number | undefined): number {
  const f = Number.isFinite(fill) ? Math.max(0, Math.min(100, fill as number)) : 0;
  return Math.round((f / 100) * LANDFILL_STEPS);
}

export function wasteGenerationOf(structure: StructureType): number {
  return structure === 'factory' || structure === 'market' ? 5 : 3;
}

/** Finished landfills + incinerators of the civ (from its last ledger): the trucks' extra depots. */
export function wasteSiteCount(civ: Civilization): number {
  const src = civ.utilityLedger?.waste.sources;
  let n = 0;
  if (src) for (let i = 0; i < src.length; i++) if (src[i].structure !== 'recycling_center') n += src[i].count;
  return n;
}

/**
 * Per-tick waste hook run by runUtilityHooks. The fill / ratio bookkeeping lives in `settleWaste` because
 * evaluateCitySystems (and so this hook) runs more than once per world tick.
 */
export function tickWaste(_ctx: WorldContext, _civ: Civilization, _sites: ReadonlyArray<Tile>): void {
  // Nothing per evaluate pass: see settleWaste.
}

/**
 * Once per world tick, after the per-tile trash loop of stepCivilizationsTick: publishes the tick's totals,
 * computes the disposal ratio for the next tile tick, fills landfills and charges incinerator upkeep.
 */
export function settleWaste(ctx: WorldContext): void {
  for (let ci = 0; ci < ctx.civs.length; ci++) {
    const civ = ctx.civs[ci];
    const gen = civ.wasteGenAcc ?? 0;
    const col = civ.wasteColAcc ?? 0;
    civ.wasteGenAcc = 0;
    civ.wasteColAcc = 0;
    civ.wasteGeneratedPerTick = Math.round(gen * 10) / 10;
    civ.wasteDemandPerTick = Math.round(col * 10) / 10;
    const L = civ.utilityLedger?.waste;
    if (!civ.isAlive || !L) {
      civ.wasteDisposalRatio = 1;
      civ.wasteUpkeepGoldPerTick = 0;
      continue;
    }
    const cap = L.disposalCapPerTick;
    civ.wasteDisposalRatio = col <= 0 ? 1 : Math.max(0, Math.min(1, cap / col));
    const accepted = Math.min(col, cap);
    if (accepted > 0 && cap > 0 && L.landfills.length > 0) {
      const u = getDepartmentBudgetMult(civ, 'utilities');
      for (let i = 0; i < L.landfills.length; i++) {
        const t = ctx.tiles[L.landfills[i].y]?.[L.landfills[i].x];
        if (!t || t.structure !== 'landfill' || t.ownerCivId !== civ.id) continue;
        const share = disposalCapacityPerTick(t) * u;
        if (share <= 0) continue;
        const tons = (accepted * share) / cap;
        const before = landfillFillBucket(t.landfillFill);
        t.landfillFill = Math.min(100, (t.landfillFill ?? 0) + (tons / LANDFILL_CAPACITY_TONS) * 100);
        // The mound height is part of the chunk signature: redraw when it steps up (renderer3d tileSig).
        if (landfillFillBucket(t.landfillFill) !== before) ctx.markTileDirty?.(t.x, t.y);
      }
    }
    let incinerators = 0;
    for (let i = 0; i < L.sources.length; i++) {
      if (L.sources[i].structure === 'incinerator') incinerators += L.sources[i].count;
    }
    const upkeep = incinerators * INCINERATOR_UPKEEP_GOLD;
    civ.wasteUpkeepGoldPerTick = upkeep;
    if (upkeep > 0) civ.gold = Math.max(0, civ.gold - upkeep);
  }
}

export interface LandfillFootprint {
  ox: number;
  oy: number;
  w: number;
  h: number;
  /** At 100%: bulldozing it leaves a park. */
  full: boolean;
}

/** The footprint of the landfill that tile `t` belongs to (any cell of it), or null. */
export function landfillFootprint(tiles: ReadonlyArray<ReadonlyArray<Tile>>, t: Tile): LandfillFootprint | null {
  if (t.structure !== 'landfill') return null;
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  const origin = tiles[oy]?.[ox] ?? t;
  const size = origin.multiTileSize ?? t.multiTileSize ?? { w: 3, h: 3 };
  return { ox, oy, w: size.w, h: size.h, full: (origin.landfillFill ?? 0) >= 100 };
}

/**
 * Run after a landfill was bulldozed: the fill is reset on its footprint, and a FULL one is turned into a meadow
 * park (a park on every tile of the old 3x3).
 */
export function finishLandfillClear(ctx: WorldContext, fp: LandfillFootprint): void {
  for (let dy = 0; dy < fp.h; dy++) {
    for (let dx = 0; dx < fp.w; dx++) {
      const c = ctx.tiles[fp.oy + dy]?.[fp.ox + dx];
      if (!c) continue;
      c.landfillFill = undefined;
      if (fp.full && c.structure === 'none' && c.elevation > 0) {
        c.structure = 'park';
        c.hp = STRUCTURE_DEFS.park.maxHp;
        c.maxHp = STRUCTURE_DEFS.park.maxHp;
        c.buildProgress = 100;
        c.multiTileOrigin = null;
        c.multiTileSize = null;
        c.buildingRot = undefined;
      }
      ctx.markTileDirty?.(c.x, c.y);
    }
  }
}

/** How often (world ticks) the AI looks for a full landfill to retire. */
export const LANDFILL_RETIRE_INTERVAL = 64;

/**
 * AI / auto-build housekeeping: a FULL landfill takes no more trash but keeps its smog and land-value penalty
 * (now at their worst, see landfillNuisanceScale). Once the civ has somewhere else to send trash (another
 * landfill under 100% or an incinerator), cap the full one as a park, exactly as a player's bulldozer would
 * (finishLandfillClear). One per civ per check, so the city never loses two dumps in one go. Civs with
 * auto-build off (a player managing their own city) are left alone. Returns how many were retired.
 */
export function retireFullLandfills(ctx: WorldContext): number {
  const tick = ctx.totalTicks ?? 0;
  if (tick <= 0 || tick % LANDFILL_RETIRE_INTERVAL !== 0) return 0;
  let retired = 0;
  for (const civ of ctx.civs) {
    if (!civ.autoBuild) continue;
    const L = civ.utilityLedger?.waste;
    if (!L || L.landfills.length === 0) continue;
    let full: { x: number; y: number } | null = null;
    let replacement = false;
    for (let i = 0; i < L.landfills.length; i++) {
      if (L.landfills[i].fillPct >= 100) full ??= L.landfills[i];
      else replacement = true;
    }
    if (!full) continue;
    for (let i = 0; i < L.sources.length && !replacement; i++) {
      if (L.sources[i].structure === 'incinerator' && L.sources[i].count > 0) replacement = true;
    }
    if (!replacement) continue;
    const t = ctx.tiles[full.y]?.[full.x];
    if (!t || t.structure !== 'landfill' || t.ownerCivId !== civ.id) continue;
    const fp = landfillFootprint(ctx.tiles, t);
    if (!fp || !fp.full) continue;
    ctx.destroyStructureAt(fp.ox, fp.oy, false);
    finishLandfillClear(ctx, fp);
    retired++;
  }
  return retired;
}

/**
 * AI waste build: a landfill in Age I when trash backs up, an incinerator from Age II (with a landfill already
 * standing), and a replacement when every landfill is near full. Returns null when nothing is wanted.
 * `pending(st)` counts copies already queued or under construction.
 */
export function aiWasteBuildWanted(civ: Civilization, pending: (st: StructureType) => number): StructureType | null {
  const L = civ.utilityLedger?.waste;
  if (!L || civ.population < 24) return null;
  let landfills = pending('landfill');
  let incinerators = pending('incinerator');
  for (let i = 0; i < L.sources.length; i++) {
    if (L.sources[i].structure === 'landfill') landfills += L.sources[i].count;
    else if (L.sources[i].structure === 'incinerator') incinerators += L.sources[i].count;
  }
  const demand = civ.wasteDemandPerTick ?? 0;
  const short = demand > 0 && L.disposalCapPerTick < demand * 0.9;
  let nearFull = false;
  let spare = 0;
  for (let i = 0; i < L.landfills.length; i++) {
    if (L.landfills[i].fillPct >= 80) nearFull = true;
    else spare++;
  }
  const replace = nearFull && spare === 0 && landfills <= L.landfills.length;
  const maxLandfills = Math.max(2, 1 + Math.floor(civ.population / 3500));
  const maxIncinerators = 1 + Math.floor(civ.population / 3000);
  if (civ.era >= 2 && incinerators < maxIncinerators && (short || replace) && landfills >= 1) return 'incinerator';
  if (landfills < maxLandfills && (landfills === 0 ? demand > 0 || L.backlog > 20 : short || replace)) {
    return 'landfill';
  }
  return null;
}
