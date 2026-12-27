/**
 * Elevated-highway construction shared by the player's El-Hwy / On-Ramp decrees and the AI.
 *
 * An El-Hwy is two parallel one-way decks: the "spine" tile carries `roadDir = dir` and its partner (one tile to
 * the side) carries the opposite direction. Each deck tile stores `partnerOffset` pointing at the other lane, which
 * is how the renderer pairs them into one dual carriageway (`render3d/roads/elevated.ts`).
 *
 * Ground traffic joins a deck through a `highway_ramp`: a ground structure that also carries an `isRamp` deck, so the
 * traffic solver lets cars cross the ground/deck boundary there without the 6.0 deck penalty
 * (`trafficSolver.ts`). Ramps carry no one-way direction, so both lanes need their own ramp at each end:
 * the outbound lane enters from one, the inbound lane leaves through the other.
 *
 * The AI planner (`aiBuildElevatedHighway`) lays a straight "bypass" over roads and open land near its busiest
 * streets, with four ramps (two per end). It never routes a deck over a building.
 */
import { STRUCTURE_DEFS, getEffectiveRoadStyle, eraWeight, isMegaWonder } from './constants.ts';
import { isReservedDeposit } from './mineSites.ts';
import { AI_BYPASS_CONGESTED_LOAD } from './trafficThresholds.ts';
import { excavateRuinsTile } from './tourism.ts';
import type { CardinalDir8, Civilization, Coord, EraId, Tile, WorldContext } from '../types.ts';
import { MAP_SIZE } from '../types.ts';

export const DIR8_VEC: Record<CardinalDir8, readonly [number, number]> = {
  0: [0, -1],
  1: [1, -1],
  2: [1, 0],
  3: [1, 1],
  4: [0, 1],
  5: [-1, 1],
  6: [-1, 0],
  7: [-1, -1],
};

/** The partner lane sits one tile south of an east/west spine and one tile east of a north/south spine. */
export function partnerOffsetFor(dir: CardinalDir8): Coord {
  const horiz = dir === 2 || dir === 6 || dir === 1 || dir === 5;
  return horiz ? { x: 0, y: 1 } : { x: 1, y: 0 };
}

/**
 * Whether an El-Hwy deck can be stamped onto `t` by `civId`:
 * blocks lava, deep water, mountains (`elevation >= 3`), rival territory, historic lots, protected
 * capitals/wonders/MegaWonders, interchange cells (preserving `interchangeId` when dragging across), and Elevated
 * Rail (viaduct or ramp: stamping over it would silently cut the line).
 */
export function canStampElevatedDeckTile(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.terrain === 'deep_water' || t.hasWaterfall) return false;
  if (t.elevatedDeck?.kind === 'el_rail') return false;
  if (t.elevation >= 3) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  if (t.historic) return false;
  if (
    t.structure === 'town_hall' ||
    t.structure === 'wonder' ||
    isMegaWonder(t.structure) ||
    t.structure === 'highway_interchange' ||
    t.elevatedDeck?.interchangeId !== undefined
  ) {
    return false;
  }
  return true;
}

/**
 * The first tile an El-Hwy drag cannot cross because Elevated Rail is on it (either lane of any cross-section), or
 * null. The player's tool refuses the whole drag then: a highway with a hole in it carries no traffic.
 */
export function elRailInHighwayPath(
  tiles: Tile[][],
  coords: readonly Coord[],
  dirAt: (c: Coord) => CardinalDir8
): Coord | null {
  for (const c of coords) {
    const p = partnerOffsetFor(dirAt(c));
    for (const [x, y] of [[c.x, c.y], [c.x + p.x, c.y + p.y]]) {
      if (tiles[y]?.[x]?.elevatedDeck?.kind === 'el_rail') return { x, y };
    }
  }
  return null;
}

/** Street tiles in a row a ground highway may cross: one street, or two running side by side. */
const GROUND_HIGHWAY_CROSSING_MAX = 2;

/** A surface street of any kind (not a highway) that a ground highway would pave over. */
function isSurfaceStreet(t: Tile | undefined): boolean {
  if (!t) return false;
  const s = t.structure;
  if (s !== 'road' && s !== 'bridge' && s !== 'drawbridge' && s !== 'pedestrian_street' && s !== 'roundabout') return false;
  const style = getEffectiveRoadStyle(t);
  return style !== 'highway' && style !== 'highway_elevated';
}

/**
 * The first street tile a ground-highway drag would replace, or null when it only crosses streets. A highway never
 * takes over a street or avenue: a drag that follows one, or only repaints street tiles, is refused as a whole.
 */
export function streetInHighwayPath(tiles: Tile[][], coords: readonly Coord[]): Coord | null {
  let run = 0;
  let open = false;
  let first: Coord | null = null;
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (!isSurfaceStreet(tiles[c.y]?.[c.x])) {
      run = 0;
      open = true;
      continue;
    }
    first ??= c;
    if (++run > GROUND_HIGHWAY_CROSSING_MAX) return coords[i - run + 1];
  }
  return open ? null : first;
}

/** Why a ground highway was refused at `at`, in the player's words. */
export function streetInHighwayReason(at: Coord): string {
  return `No Highway built: a highway can't replace a street (${at.x}, ${at.y}). Cross it, build beside it, use El-Hwy to go over it, or demolish the street first.`;
}

/**
 * True for a plain highway deck standing over some ground work (street, track, building...): neither a ramp nor an
 * interchange, which are structures of their own. Demolish takes such a deck first and leaves what is underneath.
 */
export function isHighwayOverpass(t: Tile | undefined): boolean {
  const d = t?.elevatedDeck;
  return (
    !!t &&
    d?.kind === 'highway' &&
    !d.isRamp &&
    d.interchangeId === undefined &&
    t.structure !== 'none' &&
    t.structure !== 'highway_ramp' &&
    t.structure !== 'highway_interchange'
  );
}

/**
 * Stamp one El-Hwy cross-section: the spine deck at (x, y) heading `dir`, and its opposite-direction partner.
 * Returns how many deck tiles were written (0..2). Blocked tiles are skipped; forest under an empty tile is cleared.
 */
export function stampElevatedHighwayPair(
  tiles: Tile[][],
  x: number,
  y: number,
  dir: CardinalDir8,
  civId: number,
  markDirty?: (x: number, y: number) => void
): number {
  const pOff = partnerOffsetFor(dir);
  const oppDir = ((dir + 4) % 8) as CardinalDir8;
  let applied = 0;
  const lanes: Array<[number, number, CardinalDir8, Coord]> = [
    [x, y, dir, pOff],
    // `0 - 0` is +0 (a bare `-0` would be stored as negative zero)
    [x + pOff.x, y + pOff.y, oppDir, { x: 0 - pOff.x, y: 0 - pOff.y }],
  ];
  for (const [lx, ly, ldir, lpOff] of lanes) {
    const t = tiles[ly]?.[lx];
    if (!canStampElevatedDeckTile(t, civId)) continue;
    if (t!.terrain === 'forest' && t!.structure === 'none') {
      t!.terrain = 'grass';
      t!.resourceNode = 'none';
      t!.resourceAmount = 0;
    }
    t!.ownerCivId = civId;
    t!.elevatedDeck = { kind: 'highway', roadDir: ldir, partnerOffset: lpOff };
    markDirty?.(t!.x, t!.y);
    applied++;
  }
  return applied;
}

/** Turn a tile into a finished on/off ramp whose high end points at `connectDir` (towards the deck). */
export function stampHighwayRamp(
  t: Tile,
  connectDir: CardinalDir8,
  civId: number,
  era: EraId,
  markDirty?: (x: number, y: number) => void,
  ctx?: WorldContext
): void {
  if (t.structure === 'ruins' && !t.excavated && ctx) {
    const civ = ctx.getCiv(civId);
    if (civ) excavateRuinsTile(ctx, civ, t);
  }
  if (t.terrain === 'forest') t.terrain = 'grass';
  const def = STRUCTURE_DEFS.highway_ramp;
  t.ownerCivId = civId;
  t.structure = 'highway_ramp';
  t.structureEra = era;
  t.level = 1;
  t.maxHp = Math.round(def.maxHp * (1 + (eraWeight(era) - 1) * 0.35));
  t.hp = t.maxHp;
  t.buildProgress = 100;
  t.zone = 'none';
  if (!isReservedDeposit(t)) {
    t.resourceNode = 'none';
    t.resourceAmount = 0;
  }
  t.ruinArtifactSeed = undefined;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: connectDir };
  markDirty?.(t.x, t.y);
}

/* ------------------------------------------------------------------------------------------ */
/* Player ramps: face the deck they sit next to                                                 */
/* ------------------------------------------------------------------------------------------ */

const CARDINALS: readonly CardinalDir8[] = [0, 2, 4, 6];

/** A deck a ramp can climb onto: an elevated-highway lane (not another ramp) or an interchange. */
function isRampTarget(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.structure === 'highway_interchange') return true;
  return t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp && t.structure !== 'highway_ramp';
}

function isStreetEnd(t: Tile | undefined): boolean {
  return (
    !!t &&
    !t.elevatedDeck &&
    (t.structure === 'road' || t.structure === 'roundabout' || t.structure === 'pedestrian_street' || t.structure === 'toll_booth')
  );
}

/**
 * Which way a ramp at (x, y) should climb: towards the adjacent elevated-highway deck. A lane the ramp meets end-on
 * (the lane runs along the ramp's axis, so the ramp continues it) beats one it meets side-on; a street under the low
 * end breaks ties, then `preferred` (the rotation the player picked). Null when no deck touches the tile.
 */
export function chooseRampConnectDir(tiles: Tile[][], x: number, y: number, preferred?: CardinalDir8): CardinalDir8 | null {
  let best: CardinalDir8 | null = null;
  let bestScore = -Infinity;
  for (const d of CARDINALS) {
    const [vx, vy] = DIR8_VEC[d];
    const n = tiles[y + vy]?.[x + vx];
    if (!isRampTarget(n)) continue;
    let score = 10;
    const laneDir = n!.elevatedDeck?.roadDir;
    if (n!.structure === 'highway_interchange' || (laneDir !== undefined && laneDir % 4 === d % 4)) score += 5;
    if (isStreetEnd(tiles[y - vy]?.[x - vx])) score += 2;
    if (d === preferred) score += 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/**
 * The tile for the second ramp a lane pair needs: each deck lane is one-way, so a ramp that meets one lane end-on
 * gets a twin beside it at the partner lane's end (same climb direction). Null when the ramp is not at a lane end,
 * the partner lane is missing, or the partner already has a ramp.
 */
export function twinRampSite(tiles: Tile[][], x: number, y: number, connectDir: CardinalDir8): Coord | null {
  const [vx, vy] = DIR8_VEC[connectDir];
  const lane = tiles[y + vy]?.[x + vx];
  const d = lane?.elevatedDeck;
  if (!lane || d?.kind !== 'highway' || d.isRamp || !d.partnerOffset || d.roadDir === undefined) return null;
  if (d.roadDir % 4 !== connectDir % 4) return null;
  const p = d.partnerOffset;
  const partner = tiles[lane.y + p.y]?.[lane.x + p.x];
  if (!isRampTarget(partner)) return null;
  const site = tiles[y + p.y]?.[x + p.x];
  if (!site || site.structure === 'highway_ramp') return null;
  return { x: site.x, y: site.y };
}

/**
 * After new deck is laid, re-aim any neighbouring ramp that does not climb onto a deck (one built before the
 * highway reached it, or aimed the wrong way), so ramp and deck meet.
 */
export function reaimRampsBeside(tiles: Tile[][], deckTiles: Iterable<Coord>, markDirty?: (x: number, y: number) => void): number {
  let n = 0;
  for (const c of deckTiles) {
    for (const d of CARDINALS) {
      const [vx, vy] = DIR8_VEC[d];
      const r = tiles[c.y + vy]?.[c.x + vx];
      if (!r || r.structure !== 'highway_ramp' || r.elevatedDeck?.kind !== 'highway') continue;
      const cur = r.elevatedDeck.rampConnectDir;
      if (cur !== undefined) {
        const [cx, cy] = DIR8_VEC[cur];
        if (isRampTarget(tiles[r.y + cy]?.[r.x + cx])) continue;
      }
      const next = chooseRampConnectDir(tiles, r.x, r.y);
      if (next === null || next === cur) continue;
      r.elevatedDeck = { ...r.elevatedDeck, isRamp: true, rampConnectDir: next };
      markDirty?.(r.x, r.y);
      n++;
    }
  }
  return n;
}

/* ------------------------------------------------------------------------------------------ */
/* AI planner                                                                                   */
/* ------------------------------------------------------------------------------------------ */

export const AI_HIGHWAY_CFG = {
  /** Shortest and longest bypass the AI will lay, in deck cross-sections. */
  minLen: 6,
  maxLen: 14,
  /** How far from a city centre the bypass may start. */
  searchRadius: 16,
  /** Shortest arm either side of a bend, and the score a bend costs (straight wins a tie). */
  minArm: 3,
  bendPenalty: 1.5,
  /** Each end must lie within this many tiles of a street; the AI lays the link road. */
  linkDist: 6,
  /** A road tile counts as congested at this trafficLoad (0..100). */
  congestedLoad: AI_BYPASS_CONGESTED_LOAD,
  /** Congested road tiles needed before a civ of any age bothers: no highway without traffic to relieve. */
  congestedTiles: 3,
  minEra: 2,
  minPopulation: 40,
  /** Run the (relatively costly) search every N AI ticks. */
  everyTicks: 12,
  /** After a search finds no route (40-50 ms on a big city), wait this many ticks before searching again. */
  retryAfterFailTicks: 60,
  /**
   * AI civs are stone-poor but gold-rich, so a bypass may import missing wood/stone at this many Gold per unit,
   * keeping `goldReserve` untouched.
   */
  importGoldPerUnit: 5,
  goldReserve: 200,
};

/** Gold needed to import the wood/stone a civ lacks for `cost` (Infinity if gold itself falls short). */
export function importGoldNeeded(civ: Civilization, cost: { wood: number; stone: number; gold: number }): number {
  const missing = Math.max(0, cost.wood - civ.wood) + Math.max(0, cost.stone - civ.stone);
  const goldNeed = cost.gold + missing * AI_HIGHWAY_CFG.importGoldPerUnit;
  // Paying in kind needs only the listed gold; importing must leave the reserve intact
  if (missing === 0) return civ.gold >= cost.gold ? goldNeed : Infinity;
  return civ.gold - goldNeed >= AI_HIGHWAY_CFG.goldReserve ? goldNeed : Infinity;
}

/** Pay `cost`, importing any wood/stone shortfall with Gold. Returns false (and spends nothing) if it can't. */
export function payWithImports(civ: Civilization, cost: { wood: number; stone: number; gold: number }): boolean {
  const goldNeed = importGoldNeeded(civ, cost);
  if (!Number.isFinite(goldNeed)) return false;
  civ.wood = Math.max(0, civ.wood - cost.wood);
  civ.stone = Math.max(0, civ.stone - cost.stone);
  civ.gold -= goldNeed;
  return true;
}

/** Cost of an AI bypass: El-Hwy per cross-section (as the player's tool) plus four ramps. */
export function aiHighwayCost(len: number): { wood: number; stone: number; gold: number } {
  const r = STRUCTURE_DEFS.highway_ramp;
  return {
    wood: len * 4 + r.woodCost * 4,
    stone: len * 10 + r.stoneCost * 4,
    gold: len * 10 + r.goldCost * 4,
  };
}

function ownedOrFree(t: Tile, civId: number): boolean {
  return t.ownerCivId === null || t.ownerCivId === civId;
}

function isGroundRoad(t: Tile | undefined): boolean {
  return !!t && !t.elevatedDeck && (t.structure === 'road' || t.structure === 'roundabout' || t.structure === 'pedestrian_street');
}

/** Can a deck pass over this tile? Open land, streets, rail, canals and shallow water only; never buildings. */
export function canCarryDeck(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.hasWaterfall || t.elevatedDeck || t.tunnelTube || t.isTunnel) return false;
  if (!ownedOrFree(t, civId) || t.elevation >= 3 || t.multiTileOrigin) return false;
  if (t.elevation === 0) return t.terrain === 'water' && t.structure === 'none';
  if (t.structure === 'none') return t.zone === 'none';
  return t.structure === 'road' || t.structure === 'rail_track' || t.structure === 'canal';
}

/** Can an on-ramp go here? Dry, buildable open ground: a computer-run civ never turns a street into a ramp. */
function canHoldRamp(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.hasWaterfall || t.elevatedDeck || t.tunnelTube || t.isTunnel) return false;
  if (!ownedOrFree(t, civId) || t.elevation <= 0 || t.elevation >= 3 || t.multiTileOrigin) return false;
  return t.structure === 'none' && t.zone === 'none';
}

/** One deck cross-section: the spine tile and its partner at `partnerOffsetFor(dir)`. */
export interface BypassSection {
  x: number;
  y: number;
  dir: CardinalDir8;
}

/** A ramp tile and the direction of the deck it climbs to. */
export interface BypassRamp {
  x: number;
  y: number;
  connectDir: CardinalDir8;
}

export interface HighwayBypassPlan {
  /** Cross-sections in travel order, from the start ramps to the end ramps (a bend's 2x2 elbow included). */
  sections: BypassSection[];
  /** [start A, start B, end A, end B]. */
  ramps: [BypassRamp, BypassRamp, BypassRamp, BypassRamp];
  /** Number of cross-sections (what the AI pays per span). */
  len: number;
  /** 0 for a straight bypass, 1 for an L with a swept 2x2 elbow. */
  bends: 0 | 1;
  score: number;
  /** Link-road tiles to lay at the start and end (empty when a ramp already touches a street). */
  links: [Coord[], Coord[]];
}

type Candidate = Omit<HighwayBypassPlan, 'links'>;

/** Every tile a plan covers: both lanes of each section plus the four ramps. */
export function planTileKeys(c: Pick<HighwayBypassPlan, 'sections' | 'ramps'>): Set<number> {
  const keys = new Set<number>();
  for (const sec of c.sections) {
    const p = partnerOffsetFor(sec.dir);
    keys.add(sec.y * MAP_SIZE + sec.x);
    keys.add((sec.y + p.y) * MAP_SIZE + sec.x + p.x);
  }
  for (const r of c.ramps) keys.add(r.y * MAP_SIZE + r.x);
  return keys;
}

/**
 * Search the area around the civ's cities for the best bypass: straight, or an L with one swept 2x2 elbow.
 *
 * Both lanes must be deck-able for the whole length and the four ramp tiles must be free. AI cities are compact
 * cores whose streets end against buildings, so a deck usually cannot run through the middle of town; instead each
 * end only has to lie within `linkDist` tiles of a street, and `aiBuildElevatedHighway` lays the short link road.
 * Score rewards following and running beside existing streets (especially busy ones), running alongside the town,
 * short link roads and length, and penalises water spans, straying from the city and (slightly) bends.
 *
 * Bends: the renderer sweeps an elbow wherever a 2x2 block of deck has exactly one N/S and one E/W exit
 * (`find2x2CornerBlock` in render3d/roads/elevated.ts) — the same layout the player's L-shaped El-Hwy drag makes.
 * So an L is [horizontal arm][2x2 corner][vertical arm], with each arm on the corner's own rows / columns.
 */
export function planElevatedBypass(tiles: Tile[][], civ: Civilization, maxAffordableLen = AI_HIGHWAY_CFG.maxLen): HighwayBypassPlan | null {
  const anchors = civ.cities.length > 0 ? civ.cities : civ.capital ? [civ.capital] : [];
  const maxLen = Math.min(AI_HIGHWAY_CFG.maxLen, maxAffordableLen);
  if (anchors.length === 0 || maxLen < AI_HIGHWAY_CFG.minLen) return null;
  const at = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE ? tiles[y][x] : undefined;
  const R = AI_HIGHWAY_CFG.searchRadius;
  const L = AI_HIGHWAY_CFG.linkDist;
  const minArm = AI_HIGHWAY_CFG.minArm;
  let cands: Candidate[] = [];
  const push = (c: Candidate): void => {
    cands.push(c);
    // Keep the list bounded: only the best few hundred can ever be verified
    if (cands.length > 600) {
      cands.sort((p, q) => q.score - p.score);
      cands = cands.slice(0, 300);
    }
  };

  const isOwnBuilding = (t: Tile | undefined): boolean =>
    !!t && t.ownerCivId === civ.id && t.structure !== 'none' && !isGroundRoad(t);
  const deckable = (x: number, y: number, dir: CardinalDir8): boolean => {
    const p = partnerOffsetFor(dir);
    return canCarryDeck(at(x, y), civ.id) && canCarryDeck(at(x + p.x, y + p.y), civ.id);
  };
  /** Score of one cross-section: streets under it and beside it (busy ones most), town beside it, water under it. */
  const sectionScore = (x: number, y: number, dir: CardinalDir8): number => {
    const p = partnerOffsetFor(dir);
    let score = 0;
    for (const t of [at(x, y)!, at(x + p.x, y + p.y)!]) {
      if (t.structure === 'road') score += 2 + (t.trafficLoad ?? 0) / 20;
      else if (t.elevation === 0) score -= 1.5;
    }
    let townBeside = false;
    for (const side of [-1, -2, 2, 3]) {
      const t = at(x + p.x * side, y + p.y * side);
      if (isGroundRoad(t)) score += 0.3 + (t!.trafficLoad ?? 0) / 30;
      else if (isOwnBuilding(t)) townBeside = true;
    }
    return townBeside ? score + 0.5 : score;
  };
  // Ramp pairs: free sites + Manhattan distance to the nearest usable street (cached; Infinity = unusable)
  const rampCache = new Map<number, number>();
  const rampPairDist = (ax: number, ay: number, bx: number, by: number): number => {
    const key = (ay * MAP_SIZE + ax) * 4 + (bx > ax ? 0 : bx < ax ? 1 : by > ay ? 2 : 3);
    const hit = rampCache.get(key);
    if (hit !== undefined) return hit;
    let d = Infinity;
    if (canHoldRamp(at(ax, ay), civ.id) && canHoldRamp(at(bx, by), civ.id)) {
      for (let dy = -L; dy <= L; dy++) {
        for (let dx = -L; dx <= L; dx++) {
          const t = at(ax + dx, ay + dy);
          if (!isGroundRoad(t) || !ownedOrFree(t!, civ.id)) continue;
          d = Math.min(d, Math.abs(dx) + Math.abs(dy), Math.abs(ax + dx - bx) + Math.abs(ay + dy - by));
        }
      }
      if (d > L) d = Infinity;
    }
    rampCache.set(key, d);
    return d;
  };
  const ramp = (x: number, y: number, connectDir: CardinalDir8): BypassRamp => ({ x, y, connectDir });

  const seenStraight = new Set<number>();
  const seenCorner = new Set<number>();
  for (const anchor of anchors) {
    const farFrom = (mx: number, my: number): number => Math.max(0, Math.hypot(mx - anchor.x, my - anchor.y) - 10);

    // --- Straight bypasses: start section (sx, sy), heading east (2) or south (4) ---
    for (let sy = anchor.y - R; sy <= anchor.y + R; sy++) {
      for (let sx = anchor.x - R; sx <= anchor.x + R; sx++) {
        for (const dir of [2, 4] as CardinalDir8[]) {
          const key = (sy * MAP_SIZE + sx) * 2 + (dir === 2 ? 0 : 1);
          if (seenStraight.has(key)) continue;
          seenStraight.add(key);
          const [vx, vy] = DIR8_VEC[dir];
          const p = partnerOffsetFor(dir);
          const back = ((dir + 4) % 8) as CardinalDir8;
          const a0x = sx - vx, a0y = sy - vy;
          const d0 = rampPairDist(a0x, a0y, a0x + p.x, a0y + p.y);
          if (d0 === Infinity) continue;
          let score = 0;
          for (let k = 0; k < maxLen; k++) {
            const cx = sx + vx * k, cy = sy + vy * k;
            if (!deckable(cx, cy, dir)) break;
            score += sectionScore(cx, cy, dir);
            const len = k + 1;
            if (len < AI_HIGHWAY_CFG.minLen) continue;
            const a1x = sx + vx * len, a1y = sy + vy * len;
            const d1 = rampPairDist(a1x, a1y, a1x + p.x, a1y + p.y);
            if (d1 === Infinity) continue;
            const sections: BypassSection[] = [];
            for (let j = 0; j < len; j++) sections.push({ x: sx + vx * j, y: sy + vy * j, dir });
            push({
              sections,
              ramps: [ramp(a0x, a0y, dir), ramp(a0x + p.x, a0y + p.y, dir), ramp(a1x, a1y, back), ramp(a1x + p.x, a1y + p.y, back)],
              len,
              bends: 0,
              score: score + len * 0.6 - farFrom(sx + (vx * len) / 2, sy + (vy * len) / 2) * 1.2 - (d0 + d1) * 0.8,
            });
          }
        }
      }
    }

    // --- L bypasses: 2x2 elbow at (cx..cx+1, cy..cy+1), one horizontal arm (W or E), one vertical arm (N or S) ---
    const maxArm = maxLen - 2 - minArm;
    for (let cy = anchor.y - R; cy <= anchor.y + R; cy++) {
      for (let cx = anchor.x - R; cx <= anchor.x + R; cx++) {
        const ck = cy * MAP_SIZE + cx;
        if (seenCorner.has(ck)) continue;
        seenCorner.add(ck);
        if (!deckable(cx, cy, 4) || !deckable(cx, cy + 1, 4)) continue;
        for (const hSide of [-1, 1] as const) {
          // Horizontal arm sections run towards the corner: from the west heading east (2), from the east heading west (6)
          const hDir: CardinalDir8 = hSide < 0 ? 2 : 6;
          const hx = (k: number): number => (hSide < 0 ? cx - 1 - k : cx + 2 + k);
          const hScore: number[] = [0];
          for (let k = 0; k < maxArm && deckable(hx(k), cy, hDir); k++) hScore.push(hScore[k] + sectionScore(hx(k), cy, hDir));
          if (hScore.length - 1 < minArm) continue;
          for (const vSide of [-1, 1] as const) {
            // Vertical arm sections run away from the corner: north (0) or south (4); the elbow uses the same dir
            const vDir: CardinalDir8 = vSide < 0 ? 0 : 4;
            const vy = (k: number): number => (vSide < 0 ? cy - 1 - k : cy + 2 + k);
            const vScore: number[] = [0];
            for (let k = 0; k < maxArm && deckable(cx, vy(k), vDir); k++) vScore.push(vScore[k] + sectionScore(cx, vy(k), vDir));
            if (vScore.length - 1 < minArm) continue;
            for (let l1 = minArm; l1 < hScore.length; l1++) {
              // Start ramps beyond the far end of the horizontal arm, climbing towards the corner
              const rx = hSide < 0 ? cx - 1 - l1 : cx + 2 + l1;
              const d0 = rampPairDist(rx, cy, rx, cy + 1);
              if (d0 === Infinity) continue;
              for (let l2 = minArm; l2 < vScore.length && l1 + l2 + 2 <= maxLen; l2++) {
                const ry = vSide < 0 ? cy - 1 - l2 : cy + 2 + l2;
                const d1 = rampPairDist(cx, ry, cx + 1, ry);
                if (d1 === Infinity) continue;
                const sections: BypassSection[] = [];
                for (let k = l1 - 1; k >= 0; k--) sections.push({ x: hx(k), y: cy, dir: hDir });
                sections.push({ x: cx, y: cy, dir: vDir }, { x: cx, y: cy + 1, dir: vDir });
                for (let k = 0; k < l2; k++) sections.push({ x: cx, y: vy(k), dir: vDir });
                const len = l1 + l2 + 2;
                const back = ((vDir + 4) % 8) as CardinalDir8;
                push({
                  sections,
                  ramps: [ramp(rx, cy, hDir), ramp(rx, cy + 1, hDir), ramp(cx, ry, back), ramp(cx + 1, ry, back)],
                  len,
                  bends: 1,
                  score:
                    hScore[l1] + vScore[l2] + len * 0.6 - farFrom(cx + 1, cy + 1) * 1.2 - (d0 + d1) * 0.8 - AI_HIGHWAY_CFG.bendPenalty,
                });
              }
            }
          }
        }
      }
    }
  }

  // Verify the best candidates: clear of other decks (so no stray elbow forms), and an exact link-road search
  // (the Manhattan estimate ignores buildings)
  cands.sort((p, q) => q.score - p.score);
  for (let i = 0; i < Math.min(cands.length, 40); i++) {
    const c = cands[i];
    const keys = planTileKeys(c);
    let clear = true;
    for (const k of keys) {
      const x = k % MAP_SIZE, y = (k / MAP_SIZE) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = (y + dy) * MAP_SIZE + x + dx;
        if (!keys.has(nk) && at(x + dx, y + dy)?.elevatedDeck) clear = false;
      }
    }
    if (!clear) continue;
    const l0 = findLinkPath(tiles, civ.id, [c.ramps[0], c.ramps[1]], keys);
    if (!l0) continue;
    const l1 = findLinkPath(tiles, civ.id, [c.ramps[2], c.ramps[3]], keys);
    if (!l1) continue;
    return { ...c, links: [l0, l1] };
  }
  return null;
}

/** Can a new link road go here? Empty, unzoned, dry, buildable land not under a deck. */
function canLayLinkRoad(t: Tile | undefined, civId: number): boolean {
  return (
    !!t &&
    t.structure === 'none' &&
    t.zone === 'none' &&
    t.elevation > 0 &&
    t.elevation < 3 &&
    t.terrain !== 'lava' &&
    !t.hasWaterfall &&
    !t.elevatedDeck &&
    !t.tunnelTube &&
    !t.isTunnel &&
    ownedOrFree(t, civId)
  );
}

/**
 * Shortest link road (breadth-first, 4-connected) from a pair of ramps to an existing street, at most `linkDist`
 * new tiles, never across the bypass itself. Returns the tiles to pave (empty if a ramp already touches a street),
 * or null when no street is reachable.
 */
export function findLinkPath(tiles: Tile[][], civId: number, ramps: Coord[], blocked: Set<number>): Coord[] | null {
  const at = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE ? tiles[y][x] : undefined;
  const prev = new Map<number, number>();
  let frontier: number[] = [];
  for (const r of ramps) {
    const k = r.y * MAP_SIZE + r.x;
    prev.set(k, -1);
    frontier.push(k);
  }
  for (let depth = 0; depth <= AI_HIGHWAY_CFG.linkDist && frontier.length > 0; depth++) {
    const next: number[] = [];
    for (const k of frontier) {
      const x = k % MAP_SIZE, y = (k / MAP_SIZE) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        const nk = ny * MAP_SIZE + nx;
        if (prev.has(nk) || blocked.has(nk)) continue;
        const t = at(nx, ny);
        if (!t) continue;
        if (isGroundRoad(t) && ownedOrFree(t, civId)) {
          // Reached the network: walk back to the ramps, collecting the new tiles
          const path: Coord[] = [];
          for (let c = k; prev.get(c) !== -1; c = prev.get(c)!) path.push({ x: c % MAP_SIZE, y: (c / MAP_SIZE) | 0 });
          return path;
        }
        if (depth < AI_HIGHWAY_CFG.linkDist && canLayLinkRoad(t, civId)) {
          prev.set(nk, k);
          next.push(nk);
        }
      }
    }
    frontier = next;
  }
  return null;
}

/** Lay a planned bypass: decks, two ramps at each end (each pointing at its deck), and the planned link roads. */
export function applyElevatedBypass(
  tiles: Tile[][],
  plan: HighwayBypassPlan,
  civId: number,
  era: EraId,
  markDirty?: (x: number, y: number) => void
): void {
  for (const sec of plan.sections) stampElevatedHighwayPair(tiles, sec.x, sec.y, sec.dir, civId, markDirty);
  for (const r of plan.ramps) {
    const t = tiles[r.y]?.[r.x];
    if (t) stampHighwayRamp(t, r.connectDir, civId, era, markDirty);
  }
  for (const link of plan.links) {
    // Match the street the link joins (the last tile of the path sits next to it)
    const last = link[0];
    let style = undefined as ReturnType<typeof getEffectiveRoadStyle> | undefined;
    if (last) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = tiles[last.y + dy]?.[last.x + dx];
        if (isGroundRoad(n)) style = getEffectiveRoadStyle(n!);
      }
    }
    for (const c of link) {
      const t = tiles[c.y]?.[c.x];
      if (!t || !canLayLinkRoad(t, civId)) continue;
      if (t.terrain === 'forest') t.terrain = 'grass';
      t.ownerCivId = civId;
      t.structure = 'road';
      t.roadStyle = style && style !== 'highway' && style !== 'highway_elevated' ? style : 'cobble';
      t.structureEra = era;
      t.level = 1;
      t.maxHp = STRUCTURE_DEFS.road.maxHp;
      t.hp = t.maxHp;
      t.buildProgress = 100;
      markDirty?.(c.x, c.y);
    }
  }
}

/** Number of AI bypasses a civ already has (each has four ramps). */
export function countCivRamps(tiles: Tile[][], civId: number): number {
  let n = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.structure === 'highway_ramp' && t.ownerCivId === civId) n++;
    }
  }
  return n;
}

/** Owned road tiles at or above the congestion threshold. */
export function countCongestedRoads(tiles: Tile[][], civId: number): number {
  let n = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === civId && t.structure === 'road' && (t.trafficLoad ?? 0) >= AI_HIGHWAY_CFG.congestedLoad) n++;
    }
  }
  return n;
}

/** Per civ: the first tick its bypass search may run again after finding no route. */
const BYPASS_RETRY_AT = new WeakMap<Civilization, number>();

/**
 * AI step: an Age II+ city of 40+ with congested streets (or any Age III+ city) lays one elevated bypass,
 * at most 1 at Age II and 2 from Age III. Computer-run civs only: the player's own roads are never touched.
 * Returns true when a bypass was built.
 */
export function aiBuildElevatedHighway(ctx: WorldContext, civ: Civilization): boolean {
  if (civ.id === ctx.chosenCivId || !civ.isAlive) return false;
  if (civ.era < AI_HIGHWAY_CFG.minEra || civ.population < AI_HIGHWAY_CFG.minPopulation) return false;
  const maxBypasses = civ.era >= 3 ? 2 : 1;
  if (countCivRamps(ctx.tiles, civ.id) >= maxBypasses * 4) return false;
  if (countCongestedRoads(ctx.tiles, civ.id) < AI_HIGHWAY_CFG.congestedTiles) return false;

  // Longest bypass the treasury can pay for
  let affordable = 0;
  for (let len = AI_HIGHWAY_CFG.maxLen; len >= AI_HIGHWAY_CFG.minLen; len--) {
    if (Number.isFinite(importGoldNeeded(civ, aiHighwayCost(len)))) {
      affordable = len;
      break;
    }
  }
  if (affordable === 0) return false;

  const retryAt = BYPASS_RETRY_AT.get(civ);
  if (retryAt !== undefined && ctx.totalTicks < retryAt) return false;
  const plan = planElevatedBypass(ctx.tiles, civ, affordable);
  if (!plan) {
    BYPASS_RETRY_AT.set(civ, ctx.totalTicks + AI_HIGHWAY_CFG.retryAfterFailTicks);
    return false;
  }
  const cost = aiHighwayCost(plan.len);
  // Link roads are paid like any street (STRUCTURE_DEFS.road per tile)
  const linkTiles = plan.links[0].length + plan.links[1].length;
  cost.wood += linkTiles * STRUCTURE_DEFS.road.woodCost;
  cost.stone += linkTiles * STRUCTURE_DEFS.road.stoneCost;
  cost.gold += linkTiles * STRUCTURE_DEFS.road.goldCost;
  if (!payWithImports(civ, cost)) return false;
  // Wrap the method: passing `ctx.markTileDirty` bare would lose its `this`
  applyElevatedBypass(ctx.tiles, plan, civ.id, civ.era, (x, y) => ctx.markTileDirty?.(x, y));
  const mid = plan.sections[Math.floor(plan.sections.length / 2)];
  ctx.addChronicle(
    `${civ.name} opened a ${plan.len}-span elevated expressway bypass${plan.bends ? ' with a sweeping bend' : ''}.`,
    'good',
    { x: mid.x, y: mid.y }
  );
  return true;
}

/* ------------------------------------------------------------------------------------------ */
/* AI interchanges                                                                              */
/* ------------------------------------------------------------------------------------------ */

/**
 * A 4x4 cloverleaf lines up with a 2-wide deck when it covers the deck's two columns (or rows) plus one either
 * side: its flyover centre (origin + 2) then sits on the deck's median seam, exactly as in the showcase city. Its
 * lower road runs across the flyover, so it belongs where the bypass passes over a perpendicular street.
 */
export interface InterchangeSite {
  ox: number;
  oy: number;
  /** Flyover axis: 'NS' (roadDir 4) or 'EW' (roadDir 2). */
  axis: 'NS' | 'EW';
  score: number;
  /** Footprint side, 4 (cloverleaf, the default) or 3 (T). */
  size?: 3 | 4;
  /** Set for an interchange joining ground expressways (see ElevatedDeckState.atGrade). */
  atGrade?: { x: number; y: number; stem?: 1 | -1 };
}

/** Cost of a 4x4 interchange, the player's rule: base price x (1 + (cells - 1) x 0.6) = x10. */
export function aiInterchangeCost(): { wood: number; stone: number; gold: number } {
  const d = STRUCTURE_DEFS.highway_interchange;
  const m = 1 + (16 - 1) * 0.6;
  return { wood: Math.round(d.woodCost * m), stone: Math.round(d.stoneCost * m), gold: Math.round(d.goldCost * m) };
}

/** A straight (non-ramp, non-interchange) deck tile of this civ whose partner sits at offset (px, py). */
function isStraightDeck(t: Tile | undefined, civId: number, px: number, py: number): boolean {
  const d = t?.elevatedDeck;
  return (
    !!t &&
    d?.kind === 'highway' &&
    !d.isRamp &&
    t.structure !== 'highway_interchange' &&
    t.ownerCivId === civId &&
    d.partnerOffset?.x === px &&
    d.partnerOffset?.y === py
  );
}

/**
 * Best place on this civ's bypasses for a cloverleaf: a straight stretch with deck continuing on both sides, a
 * ground street crossing underneath (street tiles just outside the footprint on both flanks), and flank tiles that
 * are empty or street. Scored by the crossing street's traffic.
 */
export function findInterchangeSite(tiles: Tile[][], civId: number): InterchangeSite | null {
  const at = (x: number, y: number): Tile | undefined =>
    x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE ? tiles[y][x] : undefined;
  let best: InterchangeSite | null = null;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = tiles[y][x];
      if (t.ownerCivId !== civId || t.elevatedDeck?.kind !== 'highway') continue;
      for (const axis of ['NS', 'EW'] as const) {
        // In local terms: "along" runs with the flyover, "across" runs with the crossing street
        const ns = axis === 'NS';
        const px = ns ? 1 : 0, py = ns ? 0 : 1;
        const tileAt = (along: number, across: number): Tile | undefined => (ns ? at(x + across, y + along) : at(x + along, y + across));
        if (!isStraightDeck(t, civId, px, py)) continue;
        // Crossing street at along = 0, on both flanks just outside the 4-wide footprint (across -2 and +3)
        const flankA = tileAt(0, -2), flankB = tileAt(0, 3);
        if (!isGroundRoad(flankA) || !isGroundRoad(flankB)) continue;
        // Footprint: along -1..+2 (the street crosses at along 0), across -1..+2 (deck lanes at across 0 and 1)
        let ok = true;
        const elev = t.elevation;
        for (let al = -1; al <= 2 && ok; al++) {
          for (let ac = -1; ac <= 2 && ok; ac++) {
            const c = tileAt(al, ac);
            if (!c || c.elevation !== elev || c.elevation <= 0 || c.elevation >= 3 || c.terrain === 'lava' || c.hasWaterfall || c.multiTileOrigin) ok = false;
            else if (!ownedOrFree(c, civId) || c.tunnelTube || c.isTunnel) ok = false;
            else if (ac === 0) ok = isStraightDeck(c, civId, px, py);
            else if (ac === 1) ok = isStraightDeck(c, civId, -px, -py);
            else ok = !c.elevatedDeck && (c.structure === 'road' || (c.structure === 'none' && c.zone === 'none'));
          }
        }
        // The flyover must continue straight on both sides (a mid-span junction, not a stub)
        if (ok) ok = isStraightDeck(tileAt(-2, 0), civId, px, py) && isStraightDeck(tileAt(3, 0), civId, px, py);
        if (!ok) continue;
        const score = (flankA!.trafficLoad ?? 0) + (flankB!.trafficLoad ?? 0) + (t.trafficLoad ?? 0) * 0.5;
        // Both axes put the origin one tile before the spine on each axis (see tileAt)
        if (!best || score > best.score) best = { ox: x - 1, oy: y - 1, axis, score };
      }
    }
  }
  return best;
}

/** Stamp a finished interchange, 4x4 cloverleaf unless `site.size` says 3 (same records as the player's decree). */
export function stampInterchange(
  tiles: Tile[][],
  site: InterchangeSite,
  civId: number,
  era: EraId,
  markDirty?: (x: number, y: number) => void
): void {
  const def = STRUCTURE_DEFS.highway_interchange;
  const id = site.oy * MAP_SIZE + site.ox;
  const sz = site.size ?? 4;
  const hp = Math.round(def.maxHp * (1 + (eraWeight(era) - 1) * 0.35) * (1 + (sz * sz - 1) * 0.35));
  for (let dy = 0; dy < sz; dy++) {
    for (let dx = 0; dx < sz; dx++) {
      const c = tiles[site.oy + dy][site.ox + dx];
      if (c.terrain === 'forest') c.terrain = 'grass';
      c.ownerCivId = civId;
      c.structure = 'highway_interchange';
      c.structureEra = era;
      c.level = 1;
      c.maxHp = hp;
      c.hp = hp;
      c.buildProgress = 100;
      c.zone = 'none';
      c.resourceNode = 'none';
      c.resourceAmount = 0;
      c.multiTileOrigin = { x: site.ox, y: site.oy };
      c.multiTileSize = { w: sz, h: sz };
      c.elevatedDeck = { kind: 'highway', interchangeId: id, roadDir: site.axis === 'NS' ? 4 : 2 };
      if (site.atGrade) c.elevatedDeck.atGrade = { ...site.atGrade };
      markDirty?.(c.x, c.y);
    }
  }
}

/** Interchanges (primaries) this civ owns. */
export function countCivInterchanges(tiles: Tile[][], civId: number): number {
  let n = 0;
  for (const row of tiles) {
    for (const t of row) {
      if (t.structure === 'highway_interchange' && t.ownerCivId === civId && t.multiTileOrigin?.x === t.x && t.multiTileOrigin?.y === t.y) n++;
    }
  }
  return n;
}

/**
 * AI step: from Age III, one cloverleaf per bypass where it crosses a street, so traffic can change between the
 * motorway and the street grid mid-span instead of only at the ramps. Computer-run civs only.
 */
export function aiBuildInterchange(ctx: WorldContext, civ: Civilization): boolean {
  if (civ.id === ctx.chosenCivId || !civ.isAlive || civ.era <= 2) return false;
  const bypasses = Math.floor(countCivRamps(ctx.tiles, civ.id) / 4);
  if (bypasses === 0 || countCivInterchanges(ctx.tiles, civ.id) >= bypasses) return false;
  const cost = aiInterchangeCost();
  if (!Number.isFinite(importGoldNeeded(civ, cost))) return false;
  const site = findInterchangeSite(ctx.tiles, civ.id);
  if (!site || !payWithImports(civ, cost)) return false;
  stampInterchange(ctx.tiles, site, civ.id, civ.era, (x, y) => ctx.markTileDirty?.(x, y));
  ctx.addChronicle(`${civ.name} opened a cloverleaf interchange on its expressway.`, 'good', { x: site.ox + 2, y: site.oy + 2 });
  return true;
}
