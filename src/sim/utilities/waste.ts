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
import {
  STRUCTURE_DEFS,
  getDepartmentBudgetMult,
  getMultiTileSize,
  isMultiTile,
  isMultiTilePrimary,
  lotCapacityMult,
  lotRadiusMult,
} from '../constants.ts';
import { WASTE_TO_ENERGY_IMPORT_MULT, hasActiveDeal } from '../deals.ts';
import { getStationExtensionBonus, getStationExtensionBonusByTiles } from '../serviceExtensions.ts';

/** Tons per footprint tile a sanitary landfill holds before reaching 100% full (3x3 = 2,430,000 t). */
export const LANDFILL_TONS_PER_TILE = 270_000;
/** Tons a standard 3x3 landfill takes before it is full (100%). */
export const LANDFILL_CAPACITY_TONS = LANDFILL_TONS_PER_TILE * 9;
/** Intake capacity (t/tick) per footprint tile of an unfilled landfill (3x3 = 810 t/tick). */
export const LANDFILL_INTAKE_PER_TILE = 100;
/**
 * Natural organic biodegradation rate of stored landfill waste, in fill-% POINTS per tick (`landfillFill` is 0..100):
 * 0.08 means an idle landfill at 50% drops to 49.92% next tick. Skipped on ticks where the dump takes overflow (see
 * settleWaste), since the largest intake (3x3 = 810 t = ~0.033 pts/tick) is below this rate.
 */
export const LANDFILL_DECAY_PCT_PER_TICK = 0.08;
/** Accelerated biodegradation rate (fill-% points per tick) when the `zero_waste` ordinance is active. */
export const LANDFILL_ZERO_WASTE_DECAY_PCT_PER_TICK = 0.16;
/** Base throughput (t/tick) per waste-processing facility before lot & upgrade scaling. */
export const COMPOST_BASE_TONS_PER_TICK = 400;
export const RECYCLING_BASE_TONS_PER_TICK = 650;
export const INCINERATOR_BASE_TONS_PER_TICK = 1500;
export const PLASMA_BASE_TONS_PER_TICK = 2800;
/** Base electrical output (MW) of a 2x2 Lv1 Plasma Waste Gasifier. */
export const PLASMA_GASIFIER_BASE_MW = 180;
/** Share of generated trash a recycling centre removes inside its radius (x0.7). */
export const RECYCLING_GENERATION_CUT = 0.3;
/** Gold per finished incinerator per tick (the ledger's fuel figure for waste-to-energy plants). */
export const INCINERATOR_UPKEEP_GOLD = 3;
/** Gold per finished plasma gasifier per tick. */
export const PLASMA_GASIFIER_UPKEEP_GOLD = 4;
/** Share of unused thermal/plasma capacity that actively mines stored waste out of landfills each tick. */
export const PLASMA_RECLAIM_EFFICIENCY = 1.0;
export const INCINERATOR_RECLAIM_EFFICIENCY = 0.65;
/** wasteLoad (0-100) a covered tile sheds per tick at full disposal (the old flat -8). */
export const COLLECTION_RATE = 8;
/** wasteLoad (0-100) a road-connected tile outside direct site radii sheds per tick via long-haul pickup. */
export const LONG_HAUL_COLLECTION_RATE = 6;

export type WasteFootprintTile = Pick<
  Tile,
  'structure' | 'multiTileOrigin' | 'multiTileSize' | 'buildingRot'
>;

/** Total storage capacity in tons of a landfill primary tile (`270,000 * w * h`). */
export function landfillCapacityTons(t: WasteFootprintTile): number {
  const sz = getMultiTileSize(t);
  const area = Math.max(1, sz.w * sz.h);
  return LANDFILL_TONS_PER_TILE * area;
}

/** Regional waste feedstock multiplier (+12% imported waste when `waste_to_energy` business deal is active). */
export function wasteImportMultiplier(
  civ: Pick<Civilization, 'activeDeals'> | null | undefined
): number {
  return hasActiveDeal(civ, 'waste_to_energy') ? WASTE_TO_ENERGY_IMPORT_MULT : 1;
}

/** MW produced by one finished incinerator (waste-to-energy). Read by power.ts. */
export function incineratorMw(_ctx: WorldContext, civ: Civilization | null, _t: Tile): number {
  return (civ?.era ?? 1) >= 3 ? 150 : 75;
}

/** Clean Waste-to-Energy MW produced by one finished `plasma_gasifier` (`180 MW * lotCap * level`). */
export function plasmaGasifierMw(
  t: Pick<Tile, 'structure' | 'level' | 'multiTileOrigin' | 'multiTileSize' | 'buildingRot'>
): number {
  const sz = getMultiTileSize(t);
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return Number(
    (
      PLASMA_GASIFIER_BASE_MW *
      lotCapacityMult('plasma_gasifier', sz.w, sz.h) *
      (1 + 0.2 * (lv - 1))
    ).toFixed(2)
  );
}

/** Tons of trash per tick one finished disposal site can take. A full landfill takes 0. */
export function disposalCapacityPerTick(t: Tile): number {
  const sz = getMultiTileSize(t);
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  const levelMult = 1 + 0.25 * (lv - 1);
  switch (t.structure) {
    case 'landfill': {
      if ((t.landfillFill ?? 0) >= 100) return 0;
      const area = Math.max(1, sz.w * sz.h);
      return Math.round(LANDFILL_INTAKE_PER_TILE * area);
    }
    case 'compost_yard':
      return Math.round(COMPOST_BASE_TONS_PER_TICK * lotCapacityMult('compost_yard', sz.w, sz.h) * levelMult);
    case 'recycling_center':
      return Math.round(
        RECYCLING_BASE_TONS_PER_TICK * lotCapacityMult('recycling_center', sz.w, sz.h) * levelMult
      );
    case 'incinerator':
      return Math.round(INCINERATOR_BASE_TONS_PER_TICK * levelMult);
    case 'plasma_gasifier':
      return Math.round(
        PLASMA_BASE_TONS_PER_TICK * lotCapacityMult('plasma_gasifier', sz.w, sz.h) * levelMult
      );
    default:
      return 0;
  }
}

/**
 * Base collection radius (tiles, at a 100% Utilities budget) per waste site at its default footprint.
 */
export const WASTE_COLLECTION_RADIUS: Readonly<Partial<Record<StructureType, number>>> = {
  landfill: 40,
  plasma_gasifier: 44,
  recycling_center: 38,
  compost_yard: 28,
  incinerator: 36,
};

/**
 * Collection radius in tiles for a waste site (accepts either a `Tile` for footprint-aware scaling or a bare
 * `StructureType` using its default footprint).
 */
export function wasteCollectionRadius(
  siteOrType: StructureType | WasteFootprintTile,
  utilMult: number
): number {
  const st = typeof siteOrType === 'string' ? siteOrType : siteOrType.structure;
  const sz =
    typeof siteOrType === 'string'
      ? st === 'landfill'
        ? { w: 3, h: 3 }
        : st === 'plasma_gasifier' || st === 'incinerator'
          ? { w: 2, h: 2 }
          : { w: 1, h: 1 }
      : getMultiTileSize(siteOrType);

  switch (st) {
    case 'landfill': {
      const area = Math.max(1, sz.w * sz.h);
      return Math.max(16, Math.round((28 + 4 * Math.sqrt(area)) * utilMult));
    }
    case 'compost_yard':
      return Math.max(14, Math.round(28 * lotRadiusMult('compost_yard', sz.w, sz.h) * utilMult));
    case 'recycling_center':
      return Math.max(19, Math.round(38 * lotRadiusMult('recycling_center', sz.w, sz.h) * utilMult));
    case 'incinerator':
      return Math.max(18, Math.round(36 * utilMult));
    case 'plasma_gasifier':
      return Math.max(22, Math.round(44 * lotRadiusMult('plasma_gasifier', sz.w, sz.h) * utilMult));
    default: {
      const base = WASTE_COLLECTION_RADIUS[st] ?? 20;
      return Math.max(Math.ceil(base / 2), Math.round(base * utilMult));
    }
  }
}

/**
 * Landfill nuisance multiplier from how full it is: 0.5 when freshly opened (small working face), 1.25 when
 * full (a mountain of exposed trash, methane and gulls). Scales both its smog and its land-value penalty.
 */
export function landfillNuisanceScale(t: Tile, tiles?: Tile[][]): number {
  const f = Math.min(100, Math.max(0, t.landfillFill ?? 0)) / 100;
  const extMult = tiles ? (getStationExtensionBonusByTiles(tiles, t)?.landfillNuisanceMult ?? 1) : 1;
  return (0.5 + 0.75 * f) * extMult;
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

/** Finished landfills + incinerators + compost + plasma of the civ (from its last ledger): the trucks' extra depots. */
export function wasteSiteCount(civ: Civilization): number {
  const src = civ.utilityLedger?.waste.sources;
  let n = 0;
  if (src) for (let i = 0; i < src.length; i++) if (src[i].structure !== 'recycling_center') n += src[i].count;
  return n;
}

/** Finished heavy hauling facilities (`landfill`, `incinerator`, `plasma_gasifier`) that dispatch Dump Trucks. */
export function heavyWasteSiteCount(civ: Civilization): number {
  const src = civ.utilityLedger?.waste.sources;
  let n = 0;
  if (src) {
    for (let i = 0; i < src.length; i++) {
      const st = src[i].structure;
      if (st === 'landfill' || st === 'incinerator' || st === 'plasma_gasifier') n += src[i].count;
    }
  }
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
 * Once per world tick, after the per-tile trash loop of stepCivilizationsTick: runs the sustainable 3-stage
 * waste lifecycle (biodegradation -> clean/WTE/landfill priority waterfall -> active thermal/plasma landfill
 * reclamation), publishes tick totals, computes next tick's disposal ratio, and bills WTE upkeep.
 */
export function settleWaste(ctx: WorldContext): void {
  for (let ci = 0; ci < ctx.civs.length; ci++) {
    const civ = ctx.civs[ci];
    const importMult = wasteImportMultiplier(civ);
    const gen = (civ.wasteGenAcc ?? 0) * importMult;
    const col = (civ.wasteColAcc ?? 0) * importMult;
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

    const u = getDepartmentBudgetMult(civ, 'utilities');
    const landfillTiles: Tile[] = [];
    const beforeFills: Array<number | undefined> = [];
    for (let i = 0; i < L.landfills.length; i++) {
      const t = ctx.tiles[L.landfills[i].y]?.[L.landfills[i].x];
      if (!t || t.structure !== 'landfill' || t.ownerCivId !== civ.id || t.buildProgress < 80) continue;
      if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
      landfillTiles.push(t);
      beforeFills.push(t.landfillFill);
    }

    // Stage 1 — 3-Tier Priority Waterfall (Clean -> Incinerator -> Landfill Overflow Only)
    let bioRecycleCap = 0;
    let plasmaCap = 0;
    let incinCap = 0;
    let ledgerLandfillCap = 0;
    let incinerators = 0;
    let plasmaGasifiers = 0;
    for (let i = 0; i < L.sources.length; i++) {
      const src = L.sources[i];
      if (src.structure === 'compost_yard' || src.structure === 'recycling_center') {
        bioRecycleCap += src.output;
      } else if (src.structure === 'plasma_gasifier') {
        plasmaCap += src.output;
        plasmaGasifiers += src.count;
      } else if (src.structure === 'incinerator') {
        incinCap += src.output;
        incinerators += src.count;
      } else if (src.structure === 'landfill') {
        ledgerLandfillCap += src.output;
      }
    }
    const cleanCap = bioRecycleCap + plasmaCap;

    let landfillCap = 0;
    if (landfillTiles.length > 0) {
      for (let i = 0; i < landfillTiles.length; i++) {
        landfillCap += disposalCapacityPerTick(landfillTiles[i]) * u;
      }
    } else if (L.landfills.length === 0) {
      landfillCap = ledgerLandfillCap;
    }

    // Sorting-plant extension diversion: up to 35% of each landfill's incoming load (capped at 350 t/tick)
    // is diverted to recycling before hitting `landfillFill`.
    const rawOverflow = Math.max(0, col - cleanCap - incinCap);
    const divertedPerLandfill = new Array<number>(landfillTiles.length).fill(0);
    let divertedTotal = 0;
    if (rawOverflow > 0 && landfillCap > 0 && landfillTiles.length > 0) {
      for (let i = 0; i < landfillTiles.length; i++) {
        const t = landfillTiles[i];
        const share = disposalCapacityPerTick(t) * u;
        if (share <= 0) continue;
        const ext = getStationExtensionBonus(ctx, t);
        if (!ext || ext.recycleDivertCap <= 0 || ext.recycleDivertFrac <= 0) continue;
        const rawShare = (rawOverflow * share) / landfillCap;
        const d = Math.min(ext.recycleDivertCap, rawShare * ext.recycleDivertFrac);
        divertedPerLandfill[i] = d;
        divertedTotal += d;
      }
    }

    const cap = cleanCap + incinCap + landfillCap + divertedTotal;
    civ.wasteDisposalRatio = col <= 0 ? 1 : Math.max(0, Math.min(1, cap / col));
    const accepted = Math.min(col, cap);
    const unmitigatedOverflow = Math.max(0, col - cleanCap - incinCap - divertedTotal);
    const overflowToLandfill = Math.max(0, accepted - cleanCap - incinCap - divertedTotal);

    // Stage 2 — Natural Landfill Biodegradation (a 100%-full dump still facing unmitigated overflow stays choked: it
    // keeps refusing trash instead of flickering open for a tick as it decays)
    const decayRate = civ.ordinances?.zero_waste
      ? LANDFILL_ZERO_WASTE_DECAY_PCT_PER_TICK
      : LANDFILL_DECAY_PCT_PER_TICK;
    for (let i = 0; i < landfillTiles.length; i++) {
      const t = landfillTiles[i];
      const curFill = t.landfillFill ?? 0;
      if (curFill <= 0) continue;
      if (curFill >= 100 && unmitigatedOverflow > 0 && !civ.ordinances?.zero_waste) continue;
      // A dump that is taking overflow this tick is still being filled: at the plan's 0.08 pts/tick the decay would
      // outpace the largest possible intake (3x3 = 810 t = 0.033 pts) and no landfill could ever fill. Idle dumps decay.
      if (overflowToLandfill > 0 && landfillCap > 0 && disposalCapacityPerTick(t) > 0) continue;
      t.landfillFill = Math.max(0, curFill - decayRate);
    }

    if (overflowToLandfill > 0 && landfillCap > 0 && landfillTiles.length > 0) {
      for (let i = 0; i < landfillTiles.length; i++) {
        const t = landfillTiles[i];
        const share = disposalCapacityPerTick(t) * u;
        if (share <= 0) continue;
        const rawShare = (rawOverflow * share) / landfillCap;
        const tons = Math.min(share, Math.max(0, rawShare - divertedPerLandfill[i]));
        const capTons = landfillCapacityTons(t);
        t.landfillFill = Math.min(100, (t.landfillFill ?? 0) + (tons / capTons) * 100);
      }
    }

    // Stage 3 — Active Landfill Reclamation / Mining by Incinerators & Plasma Gasifiers
    const afterBio = Math.max(0, col - bioRecycleCap);
    const plasmaUsed = Math.min(afterBio, plasmaCap);
    const plasmaSpare = Math.max(0, plasmaCap - plasmaUsed);
    const afterPlasma = Math.max(0, afterBio - plasmaUsed);
    const incinUsed = Math.min(afterPlasma, incinCap);
    const incinSpare = Math.max(0, incinCap - incinUsed);
    let remainingBudget =
      plasmaSpare * PLASMA_RECLAIM_EFFICIENCY + incinSpare * INCINERATOR_RECLAIM_EFFICIENCY;

    if (remainingBudget > 0 && landfillTiles.length > 0) {
      const ordered = landfillTiles
        .filter((t) => (t.landfillFill ?? 0) > 0)
        .sort((a, b) => (b.landfillFill ?? 0) - (a.landfillFill ?? 0));
      for (let i = 0; i < ordered.length && remainingBudget > 0; i++) {
        const t = ordered[i];
        const capTons = landfillCapacityTons(t);
        if (capTons <= 0) continue;
        const storedTons = ((t.landfillFill ?? 0) / 100) * capTons;
        if (storedTons <= 0) continue;
        const pulled = Math.min(storedTons, remainingBudget);
        remainingBudget -= pulled;
        t.landfillFill = Math.max(0, ((storedTons - pulled) / capTons) * 100);
      }
    }

    // Mark any landfill whose visual mound bucket stepped up OR down
    for (let i = 0; i < landfillTiles.length; i++) {
      const t = landfillTiles[i];
      if (landfillFillBucket(beforeFills[i]) !== landfillFillBucket(t.landfillFill)) {
        ctx.markTileDirty?.(t.x, t.y);
      }
    }

    const upkeep =
      incinerators * INCINERATOR_UPKEEP_GOLD + plasmaGasifiers * PLASMA_GASIFIER_UPKEEP_GOLD;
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
  const size = getMultiTileSize(origin);
  return { ox, oy, w: size.w, h: size.h, full: (origin.landfillFill ?? 0) >= 100 };
}

/**
 * Run after a landfill was bulldozed: the fill is reset on its footprint, and a FULL one is turned into a meadow
 * park (a park on every tile of the old footprint).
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
 * landfill under 100%, an incinerator/plasma gasifier, or sufficient composting), cap the full one as a park.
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
      const st = L.sources[i].structure;
      if ((st === 'incinerator' || st === 'plasma_gasifier') && L.sources[i].count > 0) {
        replacement = true;
      } else if (
        st === 'compost_yard' &&
        L.sources[i].count > 0 &&
        L.disposalCapPerTick >= Math.max(150, (civ.wasteDemandPerTick ?? 0) * 0.85)
      ) {
        replacement = true;
      }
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
 * AI waste build: a landfill in Age I when trash backs up, a compost_yard in Age I once landfills fill,
 * an incinerator from Age II (with a landfill already standing), and a plasma_gasifier in Age III when
 * clean-air / zero-waste policy or high metropolitan waste demand warrants it.
 */
export function aiWasteBuildWanted(
  civ: Civilization,
  pending: (st: StructureType) => number,
  noFossil = false,
  canPlace: (st: StructureType) => boolean = () => true
): StructureType | null {
  const L = civ.utilityLedger?.waste;
  if (!L || civ.population < 24) return null;
  const pendLandfill = pending('landfill');
  const pendCompost = pending('compost_yard');
  const pendIncinerator = pending('incinerator');
  const pendPlasma = pending('plasma_gasifier');
  let builtLandfills = 0;
  let compostYards = pendCompost;
  let incinerators = pendIncinerator;
  let plasmaGasifiers = pendPlasma;
  for (let i = 0; i < L.sources.length; i++) {
    const src = L.sources[i];
    if (src.structure === 'landfill') builtLandfills += src.count;
    else if (src.structure === 'compost_yard') compostYards += src.count;
    else if (src.structure === 'incinerator') incinerators += src.count;
    else if (src.structure === 'plasma_gasifier') plasmaGasifiers += src.count;
  }
  const landfills = builtLandfills + pendLandfill;
  const demand = Math.max(civ.wasteDemandPerTick ?? 0, L.generatedPerTick ?? 0);
  const short = demand > 0 && L.disposalCapPerTick < demand * 0.9;
  let nearFull = false;
  let spare = 0;
  for (let i = 0; i < L.landfills.length; i++) {
    if (L.landfills[i].fillPct >= 80) nearFull = true;
    else spare++;
  }
  const replace = nearFull && spare === 0 && landfills <= L.landfills.length;
  const maxLandfills = Math.max(2, Math.min(4, 1 + Math.floor(civ.population / 12000)));
  const maxCompost = Math.max(1, Math.min(2, 1 + Math.floor(civ.population / 10000)));
  const maxIncinerators = Math.max(1, Math.min(4, 1 + Math.floor(civ.population / 12000)));
  const maxPlasma = Math.max(1, Math.min(3, Math.ceil(civ.population / 15000)));
  const cleanPref = Boolean(civ.ordinances?.clean_air || civ.ordinances?.zero_waste);
  const canLandfill = canPlace('landfill');
  const noLandfillRoom = landfills === 0 && !canLandfill;
  const needFirstSite = short || (L.disposalCapPerTick <= 0 && (demand > 0 || L.backlog > 20));

  if (
    !noFossil &&
    civ.era >= 3 &&
    plasmaGasifiers < maxPlasma &&
    canPlace('plasma_gasifier') &&
    (short || replace) &&
    (landfills >= 1 || noLandfillRoom) &&
    (cleanPref || (incinerators >= Math.min(2, maxIncinerators) && landfills >= 2 && (civ.gold ?? 0) >= 120))
  ) {
    return 'plasma_gasifier';
  }
  if (
    civ.era >= 2 &&
    incinerators < maxIncinerators &&
    canPlace('incinerator') &&
    (short || replace || (noLandfillRoom && needFirstSite)) &&
    (landfills >= 1 || noLandfillRoom)
  ) {
    return 'incinerator';
  }
  if (
    landfills < maxLandfills &&
    canLandfill &&
    (landfills === 0 ? needFirstSite : short || replace)
  ) {
    return 'landfill';
  }
  if (
    compostYards < maxCompost &&
    pendLandfill === 0 &&
    canPlace('compost_yard') &&
    ((builtLandfills >= 1 &&
      (short || replace || (cleanPref && demand > 0 && L.disposalCapPerTick < demand))) ||
      (noLandfillRoom && needFirstSite))
  ) {
    return 'compost_yard';
  }
  return null;
}
