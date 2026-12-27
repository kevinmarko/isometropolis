/**
 * [feat-resource-deposits-fish-game] The Hunting Lodge's herd: each finished lodge of the player's civ keeps a few deer
 * alive around it, as many as the wild country there can hold.
 *
 * Wild country ("habitat") is open grass, forest or fertile land at ground level with nothing built on it, counted
 * within HABITAT_RADIUS tiles of the lodge. One deer lives on every HABITAT_PER_DEER habitat tiles, up to HERD_MAX: a
 * lodge in woods holds 5, one in a built-up block holds 0 or 1. A lodge below its cap adds one ordinary ambient
 * `wildlife` deer (the same unit the map starts with) on a habitat tile at least HERD_MIN_FROM_LODGE tiles away: every
 * HERD_REGROW_TICKS ticks when its country holds the full 5, and proportionally more slowly in poorer country (room for
 * c deer: c deer in every 5 beats, one every HERD_REGROW_TICKS x 5 / c ticks on average), so a hunted lodge's food
 * follows its habitat and not just the hunter's legs. Deer already near the lodge count toward the cap, so a lodge never
 * piles on deer, and the world's wildlife ceiling and unit list stop it before any other system runs short of room.
 *
 * The herd step itself draws no random number: the tile and the deer's animation phase come from `hash2D` of the lodge's
 * coordinates and the tick. (The deer it adds then wander with `ctx.rng()` like every ambient deer, and a deer a hunter
 * takes stops drawing, so a world with a lodge does not follow the random sequence of one without; a world with no
 * lodge is not touched at all.) And the step reads only the lodge list it is given and one box of tiles around a lodge
 * that is due, never the whole map.
 */
import { MAP_SIZE, type Civilization, type Season, type Tile, type UnitAgent, type WorldContext } from '../types.ts';
import { eraWeight } from './constants.ts';
import { hash2D } from './mapGen.ts';
import { huntingSeasonFactor } from './seasons.ts';

/** Tiles around a lodge that count as its wild country. */
export const HABITAT_RADIUS = 10;
/** Habitat tiles that keep one deer alive. */
export const HABITAT_PER_DEER = 40;
/** The most deer one lodge keeps. */
export const HERD_MAX = 5;
/**
 * The beat of a lodge whose country holds the full herd of HERD_MAX (ticks): such a lodge below its cap adds one deer
 * this often. Poorer country beats more slowly (a lodge with room for c deer takes c of every HERD_MAX beats), see
 * `takesThisBeat`. Was 30 in the herd design; with one hunter at 11 food a deer that paid about a tenth of a farm, so it
 * is 8: one lodge in good country earns about 40% of a level-1 farm in Age I, one with room for a single deer about
 * 8% (hunterUnit.test.ts holds good country between 25% and 75% in every age and poor country under 15%).
 */
export const HERD_REGROW_TICKS = 8;
/** A new deer appears at least this far (tiles) from the lodge, in the wild rather than at its door. */
export const HERD_MIN_FROM_LODGE = 5;
/** No lodge adds a deer while this many live wildlife (the map's ambient deer included) are on the map. */
export const WILDLIFE_CEILING = 160;
/** How far from its lodge (tiles) a hunter looks for a deer, and how far a deer still counts toward the herd. */
export const HUNT_RANGE = 12;
/** The ambient unit cap other spawners respect (non-wildlife vehicles/ferries/trucks stop at 260). */
export const AMBIENT_NON_WILDLIFE_CAP = 260;
/** Safety upper bound on total units so herds keep growing in 240+ unit cities without unbounded growth. */
export const HERD_TOTAL_SAFETY_CAP = 600;
/** Separate wildlife-safe unit limit (replaces the old 240 combined cap that froze late-game lodges). */
export const HERD_UNIT_LIMIT = HERD_TOTAL_SAFETY_CAP;

/** Counts non-wildlife units so wildlife herds never crowd out ferries, freight trucks, or buses. */
export function countNonWildlifeUnits(ctx: Pick<WorldContext, 'units'>): number {
  let n = 0;
  for (let i = 0; i < ctx.units.length; i++) {
    if (ctx.units[i].role !== 'wildlife') n++;
  }
  return n;
}

// Separate hash streams for the tile and the two animation numbers, so they do not move together.
const TILE_STREAM = 1;
const PHASE_STREAM = 2;
const TIMER_STREAM = 3;

/** Wild country: grass, forest or fertile land at ground level with no building and no road on it. */
export function isHabitat(t: Tile): boolean {
  return (
    t.elevation === 1 &&
    t.structure === 'none' &&
    (t.terrain === 'grass' || t.terrain === 'forest' || t.terrain === 'fertile')
  );
}

/** The habitat tiles within HABITAT_RADIUS of (lx, ly): only that circle of tiles is read. */
function habitatTiles(ctx: WorldContext, lx: number, ly: number): Tile[] {
  const out: Tile[] = [];
  const r = HABITAT_RADIUS;
  for (let y = Math.max(0, ly - r); y <= Math.min(MAP_SIZE - 1, ly + r); y++) {
    const row = ctx.tiles[y];
    for (let x = Math.max(0, lx - r); x <= Math.min(MAP_SIZE - 1, lx + r); x++) {
      const dx = x - lx;
      const dy = y - ly;
      if (dx * dx + dy * dy > r * r) continue;
      const t = row[x];
      if (isHabitat(t)) out.push(t);
    }
  }
  return out;
}

/** How many habitat tiles lie within HABITAT_RADIUS of the lodge at (lx, ly). The lodge's own tile has a building on it. */
export function habitatCount(ctx: WorldContext, lx: number, ly: number): number {
  return habitatTiles(ctx, lx, ly).length;
}

/** The herd a lodge's country can hold: one deer per HABITAT_PER_DEER habitat tiles, at most HERD_MAX. */
export function herdCap(habitat: number): number {
  if (!(habitat > 0)) return 0;
  return Math.min(HERD_MAX, Math.floor(habitat / HABITAT_PER_DEER));
}

/** The live wildlife within `range` tiles of the centre of tile (lx, ly). */
export function deerNear(ctx: WorldContext, lx: number, ly: number, range: number): UnitAgent[] {
  const cx = lx + 0.5;
  const cy = ly + 0.5;
  const out: UnitAgent[] = [];
  for (let i = 0; i < ctx.units.length; i++) {
    const u = ctx.units[i];
    if (u.role !== 'wildlife' || !(u.hp > 0)) continue;
    if (Math.hypot(u.x - cx, u.y - cy) <= range) out.push(u);
  }
  return out;
}

/** Counts live wildlife units so hunting-lodge herds are decoupled from non-wildlife unit caps. */
export function countWildlifeUnits(ctx: Pick<WorldContext, 'units'>): number {
  let n = 0;
  for (let i = 0; i < ctx.units.length; i++) {
    const u = ctx.units[i];
    if (u.role === 'wildlife' && u.hp > 0) n++;
  }
  return n;
}

/** A lodge's own beat: it is due on the ticks where this is 0, staggered by its position so lodges do not all fire together. */
function lodgeIsDue(ctx: WorldContext, lodge: Tile): boolean {
  return (ctx.totalTicks + lodge.x * 7 + lodge.y * 13) % HERD_REGROW_TICKS === 0;
}

/**
 * Whether a lodge with room for `cap` deer takes this beat (call it only on the lodge's own beat, see `lodgeIsDue`): it
 * takes `cap` of every HERD_MAX beats, spread as evenly as whole beats allow (cap 5 every beat, 4 four of five, 3 on
 * beats 0, 2 and 4 of five, 2 on 0 and 3, 1 on 0 only). The beat's number is read from the tick and the lodge's place,
 * so it needs no saved state, is the same in a loaded game as in a running one, draws no random number, and costs nothing
 * on a tick that is not the lodge's own beat. The country is only read (by the caller) on its own beat as before.
 */
function takesThisBeat(ctx: WorldContext, lodge: Tile, cap: number): boolean {
  const beat = Math.floor((ctx.totalTicks + lodge.x * 7 + lodge.y * 13) / HERD_REGROW_TICKS);
  return Math.floor((beat * cap) / HERD_MAX) !== Math.floor(((beat - 1) * cap) / HERD_MAX);
}

/** Add one deer to this lodge's herd if its country, the wildlife ceiling, the unit list and its share of beats allow it. */
function growHerd(ctx: WorldContext, lodge: Tile): void {
  // The cheap checks first: a full herd or a full world reads no tiles at all.
  const here = deerNear(ctx, lodge.x, lodge.y, HUNT_RANGE).length;
  if (here >= HERD_MAX || countWildlifeUnits(ctx) >= WILDLIFE_CEILING) return;
  const habitat = habitatTiles(ctx, lodge.x, lodge.y);
  const cap = herdCap(habitat.length);
  if (here >= cap || !takesThisBeat(ctx, lodge, cap)) return;
  const spots = habitat.filter((t) => Math.hypot(t.x - lodge.x, t.y - lodge.y) >= HERD_MIN_FROM_LODGE);
  if (spots.length === 0) return;
  const tick = ctx.totalTicks * 4;
  const spot = spots[Math.min(spots.length - 1, Math.floor(hash2D(lodge.x, lodge.y, tick + TILE_STREAM) * spots.length))];
  ctx.spawnUnit({
    role: 'wildlife',
    civId: null,
    x: spot.x + 0.5,
    y: spot.y + 0.5,
    tx: spot.x + 0.5,
    ty: spot.y + 0.5,
    state: 'idle',
    homeX: spot.x,
    homeY: spot.y,
    carryType: 'none',
    carryAmount: 0,
    hp: 30,
    maxHp: 30,
    attack: 0,
    cooldown: 0,
    era: 1,
    animPhase: hash2D(lodge.x, lodge.y, tick + PHASE_STREAM) * Math.PI * 2,
    stateTimer: 1 + hash2D(lodge.x, lodge.y, tick + TIMER_STREAM) * 3,
  });
}

/**
 * Once per macro tick, for any living civ (player and rival AI parity): each finished lodge of `civ` that is due
 * (on its own beat, and on a beat its country gives it) adds a deer if its herd is under its cap. `lodges` is the
 * civ's finished lodge tiles from the census, so nothing here scans the map. A lodge that is half built, has since been
 * pulled down or has changed hands keeps no herd for the old owner. The step itself draws no random number (a deer it
 * adds wanders with `ctx.rng()` from then on, as every ambient deer does), and a world with no lodge never gets here.
 */
export function stepHerds(ctx: WorldContext, civ: Civilization, lodges: ReadonlyArray<Tile>): void {
  if (!civ.isAlive) return;
  for (let i = 0; i < lodges.length; i++) {
    const lodge = lodges[i];
    if (lodge.structure !== 'hunting_lodge' || lodge.buildProgress < 100 || lodge.ownerCivId !== civ.id) continue;
    if (!lodgeIsDue(ctx, lodge)) continue;
    if (countWildlifeUnits(ctx) >= WILDLIFE_CEILING) return;
    growHerd(ctx, lodge);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The hunter (the worker a finished lodge of the player gets). The per-frame trip is `stepHunter` in units.ts, which owns
// the walking; the numbers and the pure choices live here. [feat-resource-deposits-fish-game]
// ---------------------------------------------------------------------------------------------------------------------

/** How fast a hunter walks on land (tiles a second): a villager's pace. */
export const HUNTER_SPEED = 2.7;
/** An idle hunter looks for a deer this often (seconds). */
export const HUNT_LOOK_EVERY_S = 4;
/** A hunter that has just brought meat home rests this long (seconds) before it looks again. */
export const HUNT_REST_S = 2;
/** How long a hunter works over a deer before it takes it (seconds). */
export const HUNT_WORK_S = 1.5;
/** A trip that has not paid by now (seconds of game time) is dropped: no payout, the hunter walks home empty. */
export const HUNT_TRIP_LIMIT_S = 25;
/** A hunter this close (tiles) to its deer is at it. */
export const HUNT_STRIKE_RANGE = 0.9;
/** A deer that has wandered further than this (tiles) from the working hunter has got away. */
export const HUNT_GET_AWAY_RANGE = 2.5;
/** A hunter this close (tiles) to its lodge's centre is home. */
export const HUNT_HOME_RANGE = 0.5;
/**
 * Cooldown window (seconds of sim time) during which a hunter remembers an unreachable deer or blocked riverbank
 * tile so it pivots to a reachable deer on its own bank instead of oscillating at the water's edge.
 */
export const HUNTER_UNREACHABLE_MEMORY_S = 45;
/** Maximum remembered unreachable targets per hunter so memory stays strictly bounded. */
export const HUNTER_MEMORY_MAX_ENTRIES = 16;

interface HunterBlockedEntry {
  deerId?: number;
  tileKey?: number;
  expiresAtS: number;
}

interface HunterMemoryBucket {
  clockS: number;
  entries: HunterBlockedEntry[];
}

interface HunterWorldMemory {
  baseClockS: number;
  lastTicks: number;
  byHunter: Map<number, HunterMemoryBucket>;
}

const TICK_TO_SECONDS = 1.35;
const hunterWorldMemories = new WeakMap<WorldContext, HunterWorldMemory>();

function getHunterWorldMemory(ctx: WorldContext): HunterWorldMemory {
  let mem = hunterWorldMemories.get(ctx);
  if (!mem) {
    mem = {
      baseClockS: Math.max(0, ctx.totalTicks) * TICK_TO_SECONDS,
      lastTicks: ctx.totalTicks,
      byHunter: new Map(),
    };
    hunterWorldMemories.set(ctx, mem);
    return mem;
  }
  if (ctx.totalTicks < mem.lastTicks) {
    // World reset (e.g. reused test harness or rewind): drop stale entries cleanly.
    mem.byHunter.clear();
    mem.baseClockS = Math.max(0, ctx.totalTicks) * TICK_TO_SECONDS;
    mem.lastTicks = ctx.totalTicks;
  } else if (ctx.totalTicks > mem.lastTicks) {
    const tickClock = ctx.totalTicks * TICK_TO_SECONDS;
    mem.baseClockS = Math.max(mem.baseClockS, tickClock);
    for (const bucket of mem.byHunter.values()) {
      if (bucket.clockS < tickClock) bucket.clockS = tickClock;
    }
    mem.lastTicks = ctx.totalTicks;
  }
  return mem;
}

/**
 * Advances the deterministic hunter memory clock during realtime stepping.
 * When `hunterId` is given (per-unit stepping in `stepHunter`), advances ONLY that hunter's clock by `dt` so N
 * hunters stepping in the same frame never accelerate expiry by N×. When omitted (tests/global time advance),
 * advances `baseClockS` and every tracked hunter bucket by `dt`.
 */
export function advanceHunterMemoryClock(ctx: WorldContext, dt: number, hunterId?: number): number {
  const mem = getHunterWorldMemory(ctx);
  if (!(Number.isFinite(dt) && dt > 0)) {
    return hunterId !== undefined ? (mem.byHunter.get(hunterId)?.clockS ?? mem.baseClockS) : mem.baseClockS;
  }
  if (hunterId !== undefined) {
    const bucket = mem.byHunter.get(hunterId);
    if (!bucket) return mem.baseClockS;
    bucket.clockS += dt;
    return bucket.clockS;
  }
  mem.baseClockS += dt;
  for (const bucket of mem.byHunter.values()) {
    bucket.clockS += dt;
  }
  return mem.baseClockS;
}

function tileCoordKey(tileX?: number, tileY?: number): number | undefined {
  if (tileX === undefined || tileY === undefined || !Number.isFinite(tileX) || !Number.isFinite(tileY)) {
    return undefined;
  }
  const ix = Math.floor(tileX);
  const iy = Math.floor(tileY);
  if (ix < 0 || iy < 0 || ix >= MAP_SIZE || iy >= MAP_SIZE) return undefined;
  return iy * MAP_SIZE + ix;
}

function pruneEntries(entries: HunterBlockedEntry[], nowS: number): void {
  let write = 0;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].expiresAtS > nowS) {
      entries[write++] = entries[i];
    }
  }
  entries.length = write;
}

/**
 * Remembers that `hunterId` could not reach `deerId` and/or riverbank target tile `(tileX, tileY)` for `ttlS`
 * seconds of deterministic sim time. Bounded per hunter and per world.
 */
export function markHunterTargetUnreachable(
  ctx: WorldContext,
  hunterId: number,
  deerId?: number,
  tileX?: number,
  tileY?: number,
  ttlS: number = HUNTER_UNREACHABLE_MEMORY_S
): void {
  if (deerId === undefined && (tileX === undefined || tileY === undefined)) return;
  const mem = getHunterWorldMemory(ctx);
  const tKey = tileCoordKey(tileX, tileY);
  let bucket = mem.byHunter.get(hunterId);
  if (!bucket) {
    // Keep total tracked hunters bounded in long-running worlds.
    if (mem.byHunter.size >= 256) {
      for (const [hid, b] of mem.byHunter.entries()) {
        pruneEntries(b.entries, b.clockS);
        if (b.entries.length === 0) mem.byHunter.delete(hid);
      }
      if (mem.byHunter.size >= 256) {
        const oldestKey = mem.byHunter.keys().next().value;
        if (oldestKey !== undefined) mem.byHunter.delete(oldestKey);
      }
    }
    bucket = { clockS: mem.baseClockS, entries: [] };
    mem.byHunter.set(hunterId, bucket);
  } else {
    pruneEntries(bucket.entries, bucket.clockS);
  }

  const expiresAtS = bucket.clockS + Math.max(0, ttlS);
  const entries = bucket.entries;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if ((deerId !== undefined && e.deerId === deerId) || (tKey !== undefined && e.tileKey === tKey)) {
      e.deerId = deerId ?? e.deerId;
      e.tileKey = tKey ?? e.tileKey;
      e.expiresAtS = Math.max(e.expiresAtS, expiresAtS);
      return;
    }
  }

  if (entries.length >= HUNTER_MEMORY_MAX_ENTRIES) {
    entries.shift();
  }
  entries.push({ deerId, tileKey: tKey, expiresAtS });
}

/** True when `hunterId` currently remembers `deerId` or `(tileX, tileY)` as unreachable (not yet expired). */
export function isHunterTargetRememberedUnreachable(
  ctx: WorldContext,
  hunterId: number,
  deerId?: number,
  tileX?: number,
  tileY?: number
): boolean {
  const mem = getHunterWorldMemory(ctx);
  const bucket = mem.byHunter.get(hunterId);
  if (!bucket || bucket.entries.length === 0) return false;
  pruneEntries(bucket.entries, bucket.clockS);
  if (bucket.entries.length === 0) {
    mem.byHunter.delete(hunterId);
    return false;
  }
  const tKey = tileCoordKey(tileX, tileY);
  for (let i = 0; i < bucket.entries.length; i++) {
    const e = bucket.entries[i];
    if (deerId !== undefined && e.deerId === deerId) return true;
    if (tKey !== undefined && e.tileKey === tKey) return true;
  }
  return false;
}

/** Clears remembered unreachable targets for one hunter (or all hunters in `ctx` when `hunterId` is omitted). */
export function clearHunterMemory(ctx: WorldContext, hunterId?: number): void {
  const mem = hunterWorldMemories.get(ctx);
  if (!mem) return;
  if (hunterId === undefined) {
    mem.byHunter.clear();
  } else {
    mem.byHunter.delete(hunterId);
  }
}

/** Food a hunter brings home for one deer: 11 / 17 / 20 in Ages I / II / III (scaled by season when given). */
export function huntFoodFor(era: number, season?: Season): number {
  const base = 8 + 3 * eraWeight(era);
  if (!season) return base;
  const mult = huntingSeasonFactor(season);
  return mult === 1 ? base : Math.max(1, Math.round(base * mult));
}

/**
 * The nearest live deer within HUNT_RANGE of the lodge at (lodgeX, lodgeY) that `canWalkTo` accepts, measured from the
 * hunter at (fromX, fromY). Ties go to the deer that comes first in the unit list. Null when there is none.
 */
export function nearestDeer(
  ctx: WorldContext,
  lodgeX: number,
  lodgeY: number,
  fromX: number,
  fromY: number,
  canWalkTo: (deer: UnitAgent) => boolean
): UnitAgent | null {
  let best: UnitAgent | null = null;
  let bestD = Infinity;
  const deer = deerNear(ctx, lodgeX, lodgeY, HUNT_RANGE);
  for (let i = 0; i < deer.length; i++) {
    const d = Math.hypot(deer[i].x - fromX, deer[i].y - fromY);
    if (d >= bestD || !canWalkTo(deer[i])) continue;
    best = deer[i];
    bestD = d;
  }
  return best;
}

/**
 * The first of the civ's finished lodges (the census list, in scan order) that has no hunter calling it home, skipping
 * the first `skip` such lodges (the ones the spawner has already handed a hunter in this same pass). Null when every
 * lodge has its hunter.
 */
export function lodgeNeedingHunter(
  lodges: ReadonlyArray<Tile>,
  civUnits: ReadonlyArray<UnitAgent>,
  skip = 0
): Tile | null {
  let seen = 0;
  for (let i = 0; i < lodges.length; i++) {
    const lodge = lodges[i];
    let staffed = false;
    for (let j = 0; j < civUnits.length; j++) {
      const u = civUnits[j];
      if (u.role === 'hunter' && u.hp > 0 && u.homeX === lodge.x && u.homeY === lodge.y) {
        staffed = true;
        break;
      }
    }
    if (staffed) continue;
    if (seen === skip) return lodge;
    seen++;
  }
  return null;
}
