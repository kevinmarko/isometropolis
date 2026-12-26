/** AI Nature Reserves and seaside waterfront leisure builds. */
import {
  STRUCTURE_DEFS,
  getAiDefaultMultiTileDims,
  getMultiTileSize,
  isMultiTilePrimary,
} from '../constants.ts';
import {
  ROAD_LINK_MAX_REACH,
  connectSiteToRoadNetwork,
} from '../citySystems.ts';
import {
  RESERVE_LINK_GAP,
  SETPIECE_LABELS,
  findNaturalSetpieces,
  findReserveComplexAt,
  reefClimateOf,
  reservePlacementVeto,
  type NaturalSetpiece,
} from '../natureReserve.ts';
import {
  WATERFRONT_LINK_GAP,
  waterfrontPlacementVeto,
} from '../waterfront.ts';
import {
  Civilization,
  MAP_SIZE,
  StructureType,
  Tile,
  WorldClimate,
  WorldContext,
  type Coord,
} from '../../types.ts';
import { isElevatedDeckOverhead } from '../elRailPlacement.ts';
import { hashedRoll } from '../vacancy.ts';
import {
  inBounds,
  hasRoadNearby,
} from './civEconomy.ts';
import { placeAiStructure } from './siteScoring.ts';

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

