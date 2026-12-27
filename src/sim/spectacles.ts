/**
 * Civic spectacles the player can trigger or the seasons schedule: parades on plazas, harbor regattas and night
 * drone / fireworks shows. They extend the city-event system in `sim/events.ts` (same records in `ctx.events`, same
 * phases, same payout rules); this file holds what is specific to them: the regatta course, the drone show landmark,
 * the player's "host a spectacle" trigger with its fee / cooldown / plain-language refusals, the summer regatta, and
 * the parade floats that follow a parade's route.
 *
 * Hosting is never a way to make gold: the fee grows with what the city earns from visitors (`spectacleCost`), so it
 * is for the crowds, the mood and the approval.
 *
 * Everything is deterministic (hashes of the tick, the tile and the event id, never `ctx.rng`) and transient: a
 * spectacle is not saved, like a parade (docs/features/city-events.md). Only its cooldown is
 * (`Civilization.spectacleHostedTick`).
 *
 * Note: `events.ts` and this file import each other, but only inside function bodies (nothing runs at import time).
 */
import {
  MAP_SIZE,
  type CityEvent,
  type CityEventKind,
  type Civilization,
  type Coord,
  type SpectacleAfterglow,
  type SpectacleKindId,
  type SpectacleRefund,
  type StructureType,
  type Tile,
  type UnitAgent,
  type WorldContext,
} from '../types.ts';
import { isMultiTilePrimary } from './constants.ts';
import { countNonWildlifeUnits } from './hunting.ts';
import {
  ARRIVE_TICKS,
  EGRESS_TICKS,
  EVENT_KIND_INFO,
  HARBOR_STRUCTURES,
  MAX_BIG_EVENTS,
  PARADE_MAX_ROUTE,
  PARADE_MIN_ROUTE,
  activeBigCount,
  buildParadeRoute,
  eventHash,
  eventInfoOf,
  findHarborAnchorInfo,
  isParadePlazaTile,
  liveTicksFor,
  paradeLiveTicks,
  makeDroneShowEvent,
  makeHarborFireworks,
  makeParade,
  makePrideParade,
  makeRegattaEvent,
  regattaVenueFor,
  roadBeside,
  runtimeOf,
  scanCivic,
  scanGayBars,
} from './events.ts';
import { isNavigableWater, isRoadPassable } from './maritime.ts';
import { getNightModifiers } from './seasons.ts';
import { listBerthTiles } from './waterfront.ts';

/** The spectacle kinds the player can trigger from a button. */
export const TRIGGERABLE_SPECTACLES = ['parade', 'pride_parade', 'harbor_fireworks', 'regatta', 'drone_show'] as const;
export type SpectacleKind = (typeof TRIGGERABLE_SPECTACLES)[number];

export type SpectacleResult = { ok: true; event: CityEvent } | { ok: false; reason: string };

/** The base fee of each spectacle: what a small town pays. A city that earns more from visitors pays more (`spectacleCost`). */
export const SPECTACLE_COST: Readonly<Record<SpectacleKind, number>> = {
  parade: 150,
  pride_parade: 180,
  regatta: 200,
  harbor_fireworks: 250,
  drone_show: 400,
};

/** Ticks before the same kind can be hosted again. */
export const SPECTACLE_COOLDOWN_TICKS = 12;

/** The fee is at least this many times the extra tourism gold the show is expected to bring. */
export const SPECTACLE_FEE_PER_TOURISM_GOLD = 1.1;
/** Most of its fee a show can hand back when it ends (tickets and shop spending). */
export const SPECTACLE_PAYOUT_SHARE = 0.9;
/** Share of a spectacle's tourism boost in force while the show is on: a hosted one, and a free celebration. */
const LIVE_BOOST_SHARE = 0.65;
const FREE_LIVE_BOOST_SHARE = 0.35;

export interface SpectaclePayoffDef {
  tourismBoostPct: number;
  happinessBonus: number;
  mayorApprovalBonus: number;
  afterglowTicks: number;
}

export const SPECTACLE_PAYOFFS: Readonly<Record<SpectacleKind, SpectaclePayoffDef>> = {
  parade: { tourismBoostPct: 12, happinessBonus: 4, mayorApprovalBonus: 5, afterglowTicks: 64 },
  pride_parade: { tourismBoostPct: 18, happinessBonus: 6, mayorApprovalBonus: 5, afterglowTicks: 72 },
  regatta: { tourismBoostPct: 22, happinessBonus: 4, mayorApprovalBonus: 4, afterglowTicks: 72 },
  harbor_fireworks: { tourismBoostPct: 20, happinessBonus: 6, mayorApprovalBonus: 5, afterglowTicks: 72 },
  drone_show: { tourismBoostPct: 32, happinessBonus: 7, mayorApprovalBonus: 8, afterglowTicks: 80 },
};

/** Ticks a hosted show's live tourism boost lasts: everything after the announcement (fireworks start live). */
function showTicks(kind: SpectacleKind): number {
  const parade = kind === 'parade' || kind === 'pride_parade';
  const live = parade ? paradeLiveTicks(PARADE_MAX_ROUTE) : liveTicksFor(kind);
  return (kind === 'harbor_fireworks' ? 0 : ARRIVE_TICKS) + live + EGRESS_TICKS;
}

/**
 * The extra tourism gold a hosted show is expected to bring this city, during the show and in its afterglow, from what
 * visitors pay a tick. It errs high (not all tourism takings grow with the crowd, and nightlife is counted at its
 * full-night level), which keeps the fee ahead and the same whatever the time of day.
 */
export function spectacleTourismGold(civ: Pick<Civilization, 'tourism'>, kind: SpectacleKind): number {
  const perTick = civ.tourism?.showPricingGold ?? civ.tourism?.totalTourismGold ?? 0;
  if (!Number.isFinite(perTick) || perTick <= 0) return 0;
  const def = SPECTACLE_PAYOFFS[kind];
  const boostTicks = Math.round(def.tourismBoostPct * LIVE_BOOST_SHARE) * showTicks(kind) + def.tourismBoostPct * def.afterglowTicks;
  return (perTick * boostTicks) / 100;
}

/** Gold it costs the city to host `kind` now: the base fee, or more in a city that earns a lot from visitors. */
export function spectacleCost(civ: Pick<Civilization, 'tourism'>, kind: SpectacleKind): number {
  return Math.max(SPECTACLE_COST[kind], Math.ceil(spectacleTourismGold(civ, kind) * SPECTACLE_FEE_PER_TOURISM_GOLD));
}

/**
 * The most a hosted show may hand back when it ends: less than its fee, and what it brings in from visitors on top
 * stays within the fee too.
 */
export function spectaclePayoutCap(paidGold: number, tourismGold: number): number {
  return Math.max(0, Math.floor(Math.min(paidGold * SPECTACLE_PAYOUT_SHARE, paidGold - tourismGold)));
}

/**
 * Call once a tick, after the city's gold is paid in: notes on each hosted show still running the visitor gold its
 * crowds brought in this tick, which a refund on load keeps back. `goldMult` is what the treasury multiplies income by.
 * The boost is taken as its share of the whole takings (a touch high where some of them ignore crowds) plus half a
 * visitor per gateway, since each gateway counts whole people: it must not come out under what was really added.
 */
export function noteSpectacleTourismGold(
  ctx: Pick<WorldContext, 'events' | 'paceYear'>,
  civ: Pick<Civilization, 'id' | 'tourism' | 'spectacleAfterglows'>,
  goldMult = 1
): void {
  const perTick = civ.tourism?.totalTourismGold ?? 0;
  const visitors = civ.tourism?.visitorsTotal ?? 0;
  if (!Number.isFinite(perTick) || perTick <= 0 || !(visitors > 0)) return; // no visitors: a crowd boost adds nothing
  const events = ctx.events ?? [];
  const hosted = events.filter(
    (e) => e.civId === civ.id && e.trigger === 'player' && e.phase !== 'announced' && e.phase !== 'done' && spectacleIdOf(e) !== null
  );
  if (hosted.length === 0) return;
  // What the hosted shows add on top of everything else, within the cap on the combined boost.
  const total = getActiveSpectacleEffects(ctx, civ).tourismBoostPct;
  const without = getActiveSpectacleEffects({ events: events.filter((e) => !hosted.includes(e)), paceYear: ctx.paceYear }, civ).tourismBoostPct;
  if (total <= without) return;
  const gateways = Object.values(civ.tourism?.arrivalsByGateway ?? {}).filter((n) => (n ?? 0) > 0).length;
  const added = perTick * Math.max(1, goldMult) * ((total - without) / (100 + total) + (0.5 * gateways) / visitors);
  const weight = (e: CityEvent): number => SPECTACLE_PAYOFFS[spectacleIdOf(e)!].tourismBoostPct;
  const sum = hosted.reduce((n, e) => n + weight(e), 0);
  for (const e of hosted) e.tourismAddedGold = (e.tourismAddedGold ?? 0) + (added * weight(e)) / sum;
}

/** What a blockbuster museum exhibition leaves behind. It is not hosted or paid for, so it sits below a parade's crowd. */
export const BLOCKBUSTER_PAYOFF: Readonly<SpectaclePayoffDef> = {
  tourismBoostPct: 15,
  happinessBonus: 3,
  mayorApprovalBonus: 3,
  afterglowTicks: 64,
};

/**
 * Which hostable spectacle an event is, or null for a game, concert or exhibition. A Pride parade is a `parade` event
 * with `theme: 'pride'`, so traffic, crowds and policing treat it as any parade; its cost, cooldown, payoff, refund and
 * name go by this id.
 */
export function spectacleIdOf(ev: Pick<CityEvent, 'kind' | 'theme'>): SpectacleKindId | null {
  if (ev.kind === 'parade') return ev.theme === 'pride' ? 'pride_parade' : 'parade';
  return ev.kind === 'regatta' || ev.kind === 'harbor_fireworks' || ev.kind === 'drone_show' ? ev.kind : null;
}

export function grantSpectacleAfterglow(
  _ctx: Pick<WorldContext, 'paceYear'>,
  civ: Civilization,
  kind: SpectacleKindId | 'exhibition' | null,
  spectacleOnly: boolean
): void {
  if (kind === null) return;
  const def = kind === 'exhibition' ? BLOCKBUSTER_PAYOFF : SPECTACLE_PAYOFFS[kind];
  const scale = spectacleOnly ? 0.4 : 1.0;
  // Store unmultiplied base approvalBonus so getActiveSpectacleEffects applies the 1.5x pre-election boost once.
  const approvalBonus = spectacleOnly ? 0 : def.mayorApprovalBonus;
  const list = (civ.spectacleAfterglows ??= []);
  const idx = list.findIndex((a) => a.kind === kind);
  const entry: SpectacleAfterglow = {
    kind,
    remainingTicks: def.afterglowTicks,
    tourismBoostPct: Math.round(def.tourismBoostPct * scale),
    happinessBonus: Math.max(1, Math.round(def.happinessBonus * scale)),
    mayorApprovalBonus: approvalBonus,
  };
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  if (!spectacleOnly && approvalBonus > 0) {
    const curApp = typeof civ.mayorApproval === 'number' && Number.isFinite(civ.mayorApproval) ? civ.mayorApproval : 65;
    civ.mayorApproval = Math.max(5, Math.min(100, Math.round(curApp + Math.min(3, Math.ceil(approvalBonus * 0.35)))));
  }
}

export function tickSpectacleAfterglows(civ: Civilization): void {
  if (!civ.spectacleAfterglows || civ.spectacleAfterglows.length === 0) return;
  const next: SpectacleAfterglow[] = [];
  for (const ag of civ.spectacleAfterglows) {
    if (!ag) continue;
    const rem = Math.floor(ag.remainingTicks) - 1;
    if (rem > 0) {
      next.push({ ...ag, remainingTicks: rem });
    }
  }
  civ.spectacleAfterglows = next;
}

export function getActiveSpectacleEffects(
  ctx: Pick<WorldContext, 'events' | 'paceYear'>,
  civ: Pick<Civilization, 'id' | 'spectacleAfterglows'>,
  yearsUntilElectionOpt?: number
): { tourismBoostPct: number; happinessBonus: number; afterglowHappinessBonus: number; mayorApprovalBonus: number } {
  let tourismBoostPct = 0;
  let afterglowHappinessBonus = 0;
  let liveHappinessBonus = 0;
  let mayorApprovalBonus = 0;

  for (const ag of civ.spectacleAfterglows ?? []) {
    if (!ag || ag.remainingTicks <= 0) continue;
    tourismBoostPct += ag.tourismBoostPct;
    afterglowHappinessBonus += ag.happinessBonus;
    // The talk is of the best show: afterglows do not stack their approval.
    mayorApprovalBonus = Math.max(mayorApprovalBonus, ag.mayorApprovalBonus);
  }

  for (const ev of ctx.events ?? []) {
    if (!ev || ev.civId !== civ.id || ev.phase === 'done' || ev.phase === 'announced') continue;
    const id = spectacleIdOf(ev);
    if (id === null) continue;
    const def = SPECTACLE_PAYOFFS[id];
    const scale = ev.spectacleOnly ? FREE_LIVE_BOOST_SHARE : LIVE_BOOST_SHARE;
    tourismBoostPct += Math.round(def.tourismBoostPct * scale);
    liveHappinessBonus += Math.max(1, Math.round(def.happinessBonus * scale));
    if (!ev.spectacleOnly) mayorApprovalBonus += Math.max(2, Math.round(def.mayorApprovalBonus * 0.6));
  }

  const py = Math.max(1, Math.floor(Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1));
  const yearsUntil = yearsUntilElectionOpt ?? Math.max(0, Math.ceil(py / 4) * 4 - py);
  const cappedTourism = Math.min(50, tourismBoostPct);
  const cappedAfterglowHap = Math.min(10, afterglowHappinessBonus);
  const cappedHappiness = Math.min(10, afterglowHappinessBonus + liveHappinessBonus);
  const cappedApproval = Math.min(12, mayorApprovalBonus);

  return {
    tourismBoostPct: cappedTourism,
    happinessBonus: cappedHappiness,
    afterglowHappinessBonus: cappedAfterglowHap,
    mayorApprovalBonus: yearsUntil <= 1 ? Math.min(18, Math.round(cappedApproval * 1.5)) : cappedApproval,
  };
}

/** Boats in a regatta fleet (the winner is one of them). */
export const REGATTA_BOAT_COUNT = 8;

/** Floats that march in a parade. */
export const PARADE_FLOAT_COUNT = 3;

/** Landmarks a drone show can fly over, best first. */
const DRONE_LANDMARKS: ReadonlyArray<StructureType> = ['wonder', 'opera_house', 'stadium', 'observation_tower', 'town_hall'];

// ---------------------------------------------------------------------------------------------------------------------
// Day / night
// ---------------------------------------------------------------------------------------------------------------------

/** Is it night in the city right now (the sim's own day/night clock)? */
export function isNight(ctx: Pick<WorldContext, 'dayTime'>): boolean {
  return getNightModifiers(ctx.dayTime).isNight;
}

/**
 * How far `dayTime` moves in one macro tick: the day clock gains 0.014 per sim second (`stepRealtime`) and a tick is
 * 1.35 sim seconds at every speed.
 */
const DAY_PER_TICK = 1.35 * 0.014;
/**
 * The night factor a drone show needs to be seen: a little above the renderer's `DRONE_NIGHT_MIN` (0.3), below which
 * the drones are not drawn at all.
 */
const DRONE_SHOW_MIN_NIGHT = 0.35;

/**
 * Will a drone show booked now launch into night skies? Because drone shows now run across multiple real-time minutes,
 * check launch & liftoff night darkness (`dayTime` and `dayTime + 2 * perTick`) so night bookings succeed reliably
 * while daylight bookings wait until dusk.
 */
export function droneShowStaysDark(ctx: Pick<WorldContext, 'dayTime' | 'autoCycleDay'>): boolean {
  const perTick = ctx.autoCycleDay === false ? 0 : DAY_PER_TICK;
  for (let t = 0; t <= 6; t++) {
    if (getNightModifiers(ctx.dayTime + t * perTick).nightFactor < DRONE_SHOW_MIN_NIGHT) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// Regatta
// ---------------------------------------------------------------------------------------------------------------------

/** The winning boat of a regatta: a hash of the event id, so a replay or a loaded game picks the same one. */
export function regattaWinnerIndex(eventId: number): number {
  return eventHash(eventId | 0, Math.floor(eventId / 4294967296) | 0, 0x7e6a, 0x77) % REGATTA_BOAT_COUNT;
}

/** How far a regatta looks for its buoys, and the closest water it will start in, in tiles. */
const COURSE_RADIUS = 10;
const SEED_SEARCH_RADIUS = 8;
const MIN_SPOKE = 3;
const SPOKES = 16;

function waterAt(tiles: Tile[][], x: number, y: number): boolean {
  return isNavigableWater(tiles[y]?.[x]);
}

/** The navigable water tile nearest to `start` (itself when it is water), or null with none within a few tiles. */
function nearestWater(tiles: Tile[][], start: Coord): Coord | null {
  let best: Coord | null = null;
  let bestD = Infinity;
  for (let y = Math.max(0, start.y - SEED_SEARCH_RADIUS); y <= Math.min(MAP_SIZE - 1, start.y + SEED_SEARCH_RADIUS); y++) {
    for (let x = Math.max(0, start.x - SEED_SEARCH_RADIUS); x <= Math.min(MAP_SIZE - 1, start.x + SEED_SEARCH_RADIUS); x++) {
      if (!waterAt(tiles, x, y)) continue;
      const d = Math.hypot(x - start.x, y - start.y);
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

/** Is the straight line between two tile centres open water all the way (a boat can sail it)? */
function clearLine(tiles: Tile[][], a: Coord, b: Coord): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    if (!waterAt(tiles, Math.floor(a.x + 0.5 + (b.x - a.x) * f), Math.floor(a.y + 0.5 + (b.y - a.y) * f))) return false;
  }
  return true;
}

/**
 * A regatta course: 4 to 6 navigable water waypoints that loop back to the first. The first waypoint is the water
 * nearest to `start` (a berth, a dock or the shore); the rest are the far ends of open lines of water fanned out
 * around it, joined in order by open water. The first point is NOT repeated at the end (the renderer closes the loop
 * back to `course[0]` itself). Returns null when there is no open water near `start`. Deterministic.
 */
export function buildRegattaCourse(tiles: Tile[][], start: Coord): Coord[] | null {
  const seed = nearestWater(tiles, start);
  if (!seed) return null;
  // Spokes: from the start, straight lines of open water in 16 directions, each ending at its last water tile.
  const spokes: Coord[] = [];
  for (let k = 0; k < SPOKES; k++) {
    const ang = (k / SPOKES) * Math.PI * 2;
    const cx = Math.cos(ang);
    const cy = Math.sin(ang);
    let end: Coord | null = null;
    for (let r = 0.5; r <= COURSE_RADIUS; r += 0.5) {
      const x = Math.floor(seed.x + 0.5 + cx * r);
      const y = Math.floor(seed.y + 0.5 + cy * r);
      if (!waterAt(tiles, x, y)) break;
      end = { x, y };
    }
    if (end && Math.hypot(end.x - seed.x, end.y - seed.y) >= MIN_SPOKE) spokes.push(end);
  }
  const ends: Coord[] = [];
  for (const e of spokes) if (!ends.some((o) => o.x === e.x && o.y === e.y)) ends.push(e);
  if (ends.length < 3) return null;
  const want = 3 + (eventHash(seed.x, seed.y, 19, 5) % 3);
  const pick = (candidates: Coord[], count: number, offset: number): Coord[] => {
    const kept: Coord[] = [];
    const n = candidates.length;
    for (let i = 0; i < count; i++) {
      const c = candidates[(Math.floor((i * n) / count) + offset) % n];
      if (kept.some((o) => o.x === c.x && o.y === c.y)) continue;
      if (kept.length > 0 && !clearLine(tiles, kept[kept.length - 1], c)) continue;
      kept.push(c);
    }
    return kept;
  };
  for (let offset = 0; offset < ends.length; offset++) {
    const kept = pick(ends, Math.min(want, ends.length), offset);
    // Up to five marks; the loop closes from the last one kept, so that is the one checked against the start.
    const marks = kept.slice(0, 5);
    if (marks.length >= 3 && clearLine(tiles, seed, marks[0]) && clearLine(tiles, marks[marks.length - 1], seed)) return [seed, ...marks];
  }
  // A tight bay: take any three ends that are each a sail away from the one before. Every leg is checked, the first
  // one out from the start and the closing one back to it included (the renderer sails the loop closed), so no leg
  // crosses land: a spoke's end is seen from the start along the spoke's own line, which is not quite the straight
  // line between the two tile centres the boats sail.
  const kept: Coord[] = [];
  for (const c of ends) {
    if (kept.length >= 5) break;
    if (kept.length === 0 ? clearLine(tiles, seed, c) : clearLine(tiles, kept[kept.length - 1], c)) kept.push(c);
  }
  while (kept.length > 0 && !clearLine(tiles, kept[kept.length - 1], seed)) kept.pop();
  return kept.length >= 3 ? [seed, ...kept] : null;
}

interface RegattaStart {
  x: number;
  y: number;
  /** The harbor structure or `marina_berth` the fleet leaves from, or `none` for open water (see `regattaVenueFor`). */
  structure: string;
  course: Coord[];
}

/**
 * Where a regatta leaves from and its course: the nearest marina berth (A3's `listBerthTiles`), else a dock or other
 * harbor structure of the civ, else (seasonal only, `requireHarbor` false) the hinted tile itself when it is beside open
 * water. Null with no usable water.
 */
function findRegattaStart(ctx: WorldContext, civId: number, hint: Coord, requireHarbor = false): RegattaStart | null {
  const byDistance = (a: Coord, b: Coord): number => Math.hypot(a.x - hint.x, a.y - hint.y) - Math.hypot(b.x - hint.x, b.y - hint.y);
  const berths = listBerthTiles(ctx.tiles, civId).slice().sort(byDistance);
  const harbor: Coord[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === civId && HARBOR_STRUCTURES.has(t.structure) && t.buildProgress >= 80 && isMultiTilePrimary(t)) harbor.push({ x, y });
    }
  }
  harbor.sort(byDistance);
  // A regatta the player hosts must leave from a real berth or dock; only the seasonal one may use the hinted shore.
  const berthKeys = new Set(berths.map((b) => b.y * MAP_SIZE + b.x));
  const candidates = requireHarbor ? [...berths.slice(0, 3), ...harbor.slice(0, 3)] : [...berths.slice(0, 3), ...harbor.slice(0, 3), hint];
  for (const c of candidates) {
    const course = buildRegattaCourse(ctx.tiles, c);
    if (!course) continue;
    // A berth's water-side tile has no structure of its own: name the berth, not a dock that may not exist. A hinted shore
    // tile with some other building on it (or nothing) is an open-water start: `none`, never a harbor it is not.
    const here = ctx.tiles[c.y]?.[c.x]?.structure ?? 'none';
    const structure = here === 'none' && berthKeys.has(c.y * MAP_SIZE + c.x) ? 'marina_berth' : regattaVenueFor(here);
    return { x: c.x, y: c.y, structure, course };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Drone show
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The landmark a drone show flies over: a wonder, opera house, stadium, observation tower or town hall of `civId`
 * (finished). With `near`, the closest one to that tile; otherwise the best kind. Null with none.
 */
export function findDroneShowAnchor(
  ctx: Pick<WorldContext, 'tiles'>,
  civId: number,
  near?: Coord
): { x: number; y: number; venue: StructureType } | null {
  let best: { x: number; y: number; venue: StructureType } | null = null;
  let bestScore = Infinity;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== civId || t.buildProgress < 80) continue;
      const rank = DRONE_LANDMARKS.indexOf(t.structure);
      if (rank < 0 || !isMultiTilePrimary(t)) continue;
      const score = near ? Math.hypot(x - near.x, y - near.y) : rank;
      if (score < bestScore) {
        bestScore = score;
        best = { x, y, venue: t.structure };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------------
// Triggering
// ---------------------------------------------------------------------------------------------------------------------

type Plan =
  | { ok: true; cost: number; tourismGold: number; launch: (civ: Civilization) => CityEvent }
  | { ok: false; reason: string };

function isSpectacle(kind: CityEventKind | SpectacleKindId): kind is SpectacleKind {
  return (TRIGGERABLE_SPECTACLES as ReadonlyArray<string>).includes(kind);
}

/** The start of a parade near `hint`: a street or plaza tile close to it, else the street beside the nearest civic building. */
function paradeStarts(ctx: WorldContext, civ: Civilization, hint: Coord): Tile[] {
  const out: Tile[] = [];
  const road = (t: Tile | undefined): boolean => Boolean(t) && (isRoadPassable(t!.structure) || isParadePlazaTile(t, civ.id)) && t!.ownerCivId === civ.id && t!.buildProgress >= 50;
  let near: Tile | null = null;
  let nearD = Infinity;
  for (let y = Math.max(0, hint.y - 3); y <= Math.min(MAP_SIZE - 1, hint.y + 3); y++) {
    for (let x = Math.max(0, hint.x - 3); x <= Math.min(MAP_SIZE - 1, hint.x + 3); x++) {
      const t = ctx.tiles[y][x];
      if (!road(t)) continue;
      const d = Math.hypot(x - hint.x, y - hint.y);
      if (d < nearD) {
        nearD = d;
        near = t;
      }
    }
  }
  if (near) out.push(near);
  // The host civ's own civic buildings: a parade never starts beside another civ's Town Hall.
  const anchors = scanCivic(ctx, civ.id).anchors.sort((a, b) => Math.hypot(a.x - hint.x, a.y - hint.y) - Math.hypot(b.x - hint.x, b.y - hint.y));
  for (const a of anchors.slice(0, 3)) {
    const r = roadBeside(ctx.tiles, civ.id, a);
    if (r && !out.some((o) => o.x === r.x && o.y === r.y)) out.push(ctx.tiles[r.y][r.x]);
  }
  return out;
}

/** The streets beside the city's gay bars, nearest to `hint` first (at most three). */
function prideStarts(ctx: WorldContext, civ: Civilization, hint: Coord): Tile[] {
  const out: Tile[] = [];
  const bars = scanGayBars(ctx, civ.id).sort((a, b) => Math.hypot(a.x - hint.x, a.y - hint.y) - Math.hypot(b.x - hint.x, b.y - hint.y));
  for (const b of bars) {
    const r = roadBeside(ctx.tiles, civ.id, b);
    if (r && !out.some((o) => o.x === r.x && o.y === r.y)) out.push(ctx.tiles[r.y][r.x]);
    if (out.length >= 3) break;
  }
  return out;
}

function planSpectacle(ctx: WorldContext, civId: number, kind: CityEventKind | SpectacleKindId, hintIn?: Coord): Plan {
  const civ = ctx.getCiv(civId);
  if (!civ || !civ.isAlive) return { ok: false, reason: 'There is no city to host it' };
  if (!isSpectacle(kind)) return { ok: false, reason: 'That is not a spectacle you can host' };
  const hint: Coord = hintIn ?? civ.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
  const cost = spectacleCost(civ, kind);
  const label = EVENT_KIND_INFO[kind].label;
  let launch: (c: Civilization) => CityEvent;

  // What the spectacle needs on the map and the clock comes first: that is what the player has to build or wait for.
  if (kind === 'regatta') {
    const start = findRegattaStart(ctx, civId, hint, true);
    if (!start) return { ok: false, reason: 'Build a Marina Berth or Dock on open water first' };
    launch = (c) => makeRegattaEvent(ctx, c, start, start.course, 'player');
  } else if (kind === 'drone_show') {
    const anchor = findDroneShowAnchor(ctx, civId, hint);
    if (!anchor) return { ok: false, reason: 'Build a Town Hall, Opera House, Stadium, Sky Needle or wonder for the drones to fly over first' };
    if (!isNight(ctx)) return { ok: false, reason: 'Drone shows start after dark' };
    if (!droneShowStaysDark(ctx)) {
      return { ok: false, reason: 'Too close to dawn: the show would end in daylight. Book it earlier in the night' };
    }
    launch = (c) => makeDroneShowEvent(ctx, c, anchor, 'player');
  } else if (kind === 'harbor_fireworks') {
    const info = findHarborAnchorInfo(ctx, civ);
    if (!info) return { ok: false, reason: 'Build a Town Hall or a Dock first' };
    launch = (c) => makeHarborFireworks(ctx, c, info.tile, undefined, info.isWaterfront);
  } else {
    const seed = eventHash(ctx.totalTicks, hint.x, hint.y, 91);
    let found: { start: Tile; route: Coord[] } | null = null;
    const pride = kind === 'pride_parade';
    // Pride sets off from the gay bars when the city has one near enough to a street; any town can host it without.
    const starts = pride ? [...prideStarts(ctx, civ, hint), ...paradeStarts(ctx, civ, hint)] : paradeStarts(ctx, civ, hint);
    // A street tree may be too short for one seed's route length: a few other lengths are tried from each start.
    for (let k = 0; k < starts.length && !found; k++) {
      for (let j = 0; j < 6 && !found; j++) {
        const route = buildParadeRoute(ctx.tiles, civ.id, { x: starts[k].x, y: starts[k].y }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, seed + k + j * 7);
        if (route) found = { start: starts[k], route };
      }
    }
    if (!found) {
      return { ok: false, reason: `Build a street of at least ${PARADE_MIN_ROUTE} connected tiles beside your Town Hall or a plaza first` };
    }
    const f = found;
    launch = (c) => (pride ? makePrideParade(ctx, c, f.start, f.route) : makeParade(ctx, c, f.start, f.route));
  }

  const events = ctx.events ?? [];
  const last = civ.spectacleHostedTick?.[kind];
  if (last !== undefined && last <= ctx.totalTicks) {
    const left = last + SPECTACLE_COOLDOWN_TICKS - ctx.totalTicks;
    if (left > 0) return { ok: false, reason: `Wait about ${left} more tick${left === 1 ? '' : 's'} before hosting another ${label}` };
  }
  // One parade at a time, whichever kind: two would close the same streets.
  const busy = events.find((e) => e.civId === civId && e.phase !== 'done' && (e.kind === kind || (kind === 'pride_parade' && e.kind === 'parade')));
  if (busy) {
    return { ok: false, reason: `A ${eventInfoOf(busy).label} is already under way` };
  }
  if (activeBigCount(ctx) >= MAX_BIG_EVENTS + 2) {
    return { ok: false, reason: 'Too many big events are on right now. Try again when one has finished' };
  }
  if (civ.gold < cost) return { ok: false, reason: `Not enough gold: a ${label} costs ${cost}` };
  return { ok: true, cost, tourismGold: spectacleTourismGold(civ, kind), launch };
}

/**
 * Can the civ host `kind` right now? The same checks `triggerSpectacle` makes, without spending anything: for a button's
 * enabled state and its reason in plain words. `x`, `y` hint where (a bay, a plaza, a landmark); default the capital.
 */
export function spectacleAvailability(
  ctx: WorldContext,
  civId: number,
  kind: CityEventKind | SpectacleKindId,
  x?: number,
  y?: number
): { ok: true; cost: number } | { ok: false; reason: string } {
  const plan = planSpectacle(ctx, civId, kind, x !== undefined && y !== undefined ? { x, y } : undefined);
  return plan.ok ? { ok: true, cost: plan.cost } : plan;
}

type Availability = ReturnType<typeof spectacleAvailability>;
/** Per-world memo for `cachedSpectacleAvailability`: one tick's answers, keyed by civ, kind, tile and gold. */
const availabilityMemo = new WeakMap<WorldContext, { tick: number; byKey: Map<string, Availability> }>();

/**
 * `spectacleAvailability` for UI that re-renders often (the City Hall panel): the answer is planned once per tick per
 * civ, kind, anchor tile and gold balance, then reused, so redrawing the panel does not search for a regatta course,
 * plaza and landmark on every frame. A new tick or a change in gold plans afresh.
 */
export function cachedSpectacleAvailability(ctx: WorldContext, civId: number, kind: CityEventKind | SpectacleKindId, x?: number, y?: number): Availability {
  let memo = availabilityMemo.get(ctx);
  if (!memo || memo.tick !== ctx.totalTicks) {
    memo = { tick: ctx.totalTicks, byKey: new Map() };
    availabilityMemo.set(ctx, memo);
  }
  const civ = ctx.getCiv(civId);
  const gold = civ?.gold ?? 0;
  const pop = civ?.population ?? 0;
  const cd = isSpectacle(kind) ? (civ?.spectacleHostedTick?.[kind] ?? -1) : -1;
  const dirt = (ctx as { renderDirtyVersion?: number }).renderDirtyVersion ?? 0;
  const dayKey = Math.floor((ctx.dayTime ?? 0) * 100);
  const autoDay = ctx.autoCycleDay ? 1 : 0;
  const evCount = ctx.events?.length ?? 0;
  const key = `${civId}|${kind}|${x ?? ''},${y ?? ''}|${gold}|${pop}|${cd}|${dirt}|${dayKey}|${autoDay}|${evCount}`;
  let hit = memo.byKey.get(key);
  if (!hit) {
    hit = spectacleAvailability(ctx, civId, kind, x, y);
    memo.byKey.set(key, hit);
  }
  return hit;
}

/**
 * Start a spectacle for `civId` at tile `(x, y)` (a bay, a plaza, a landmark). Refuses with a plain reason and no
 * gold spent when it cannot run (no navigable water for a regatta, daytime or no landmark for a drone show, a
 * cooldown, not enough gold). On success the cost is paid and the event starts with `trigger: 'player'`. `quotedCost`
 * is the price the player was shown: it is what they pay, and a price that has since gone up is refused.
 */
export function triggerSpectacle(
  ctx: WorldContext,
  civId: number,
  kind: CityEventKind | SpectacleKindId,
  x: number,
  y: number,
  quotedCost?: number
): SpectacleResult {
  const plan = planSpectacle(ctx, civId, kind, { x, y });
  if (!plan.ok) return plan;
  const civ = ctx.getCiv(civId)!;
  // A price shown on a button is the price paid: a dearer one now is said first, not charged.
  const cost = quotedCost !== undefined && Number.isFinite(quotedCost) ? quotedCost : plan.cost;
  const label = EVENT_KIND_INFO[kind as SpectacleKind].label;
  if (plan.cost > cost) {
    return { ok: false, reason: `A ${label} now costs ${plan.cost} gold, not ${cost}. Press the button again to pay that` };
  }
  if (civ.gold < cost) return { ok: false, reason: `Not enough gold: a ${label} costs ${cost}` };
  const event = plan.launch(civ);
  event.trigger = 'player';
  event.paidGold = cost;
  event.tourismEstimateGold = plan.tourismGold;
  civ.gold -= cost;
  civ.spectacleHostedTick = { ...civ.spectacleHostedTick, [kind]: ctx.totalTicks };
  return { ok: true, event };
}

// ---------------------------------------------------------------------------------------------------------------------
// Seasons
// ---------------------------------------------------------------------------------------------------------------------

/** Ticks between looks for berths while the summer regatta is due. */
const BERTH_CHECK_GAP = 4;
/** A city this small has no regatta. */
const MIN_POP_FOR_REGATTA = 15;

/**
 * One auto regatta per pace year in Summer once the city has at least two marina berths (never `ctx.year`). New Year and
 * milestone fireworks stay with the engine. Cheap while nothing is due: a season and a year compare.
 */
export function stepSpectacleSeasons(ctx: WorldContext, civ: Civilization): void {
  if (ctx.season !== 'Summer') return;
  const rt = runtimeOf(ctx);
  // The guard lives on the civ (saved), not in the event runtime, so a reload in Summer cannot start a second regatta.
  if (civ.lastRegattaPaceYear === ctx.paceYear) return;
  if (ctx.totalTicks < (rt.nextBerthCheckTick ?? 0)) return;
  rt.nextBerthCheckTick = ctx.totalTicks + BERTH_CHECK_GAP;
  if (civ.population < MIN_POP_FOR_REGATTA) return;
  if (activeBigCount(ctx) >= MAX_BIG_EVENTS) return;
  if ((ctx.events ?? []).some((e) => e.kind === 'regatta' && e.phase !== 'done')) return;
  // The cached census (rebuilt each city evaluation) says cheaply when there is no fleet to race; the full-map berth
  // walk only runs once it might. With no census yet (a world not evaluated), fall through to the real check.
  if (civ.waterfront !== undefined && civ.waterfront.berths < 2) return;
  if (listBerthTiles(ctx.tiles, civ.id).length < 2) return;
  const hint = civ.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };
  const start = findRegattaStart(ctx, civ.id, hint);
  if (!start) return;
  makeRegattaEvent(ctx, civ, start, start.course, 'season', 'Summer Harbor Regatta');
  civ.lastRegattaPaceYear = ctx.paceYear;
}

// ---------------------------------------------------------------------------------------------------------------------
// Save / load
// ---------------------------------------------------------------------------------------------------------------------

/** A saved `spectacleHostedTick`, without anything unreadable; undefined when nothing is left. */
export function normalizeSpectacleHostedTick(raw: unknown): Partial<Record<SpectacleKindId, number>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<SpectacleKindId, number>> = {};
  for (const kind of TRIGGERABLE_SPECTACLES) {
    const tick = (raw as Partial<Record<SpectacleKind, unknown>>)[kind];
    if (typeof tick === 'number' && Number.isFinite(tick) && tick >= 0) out[kind] = tick;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The player-paid spectacles still under way, with what each gives back: written into a save, because city events are
 * not saved and a show that is lost on load must return its gold. The visitor money it has already brought in comes off
 * (`noteSpectacleTourismGold`; no afterglow, since a show lost on load leaves none), or saving part way and reloading
 * would earn that money for free.
 */
export function pendingSpectacleRefunds(ctx: Pick<WorldContext, 'events'>): SpectacleRefund[] {
  const out: SpectacleRefund[] = [];
  for (const ev of ctx.events ?? []) {
    // Active parades persist across save/load (`savedParades`), so they resume rather than being refunded.
    if (ev.kind === 'parade') continue;
    const id = spectacleIdOf(ev);
    if (ev.trigger !== 'player' || ev.phase === 'done' || id === null) continue;
    const gold = Math.max(0, Math.floor((ev.paidGold ?? SPECTACLE_COST[id]) - (ev.tourismAddedGold ?? 0)));
    out.push({ civId: ev.civId, gold, title: ev.title });
  }
  return out;
}

/**
 * Gives back the gold of the spectacles a save recorded as still under way (see `pendingSpectacleRefunds`), with one
 * chronicle line each. Bad entries from an old or hand-edited save are skipped.
 */
export function applySpectacleRefunds(ctx: WorldContext, refunds: readonly SpectacleRefund[] | undefined): void {
  if (!Array.isArray(refunds)) return;
  for (const r of refunds) {
    if (!r || typeof r.gold !== 'number' || !Number.isFinite(r.gold) || r.gold <= 0) continue;
    const civ = ctx.getCiv(r.civId);
    if (!civ) continue;
    civ.gold += r.gold;
    const title = typeof r.title === 'string' && r.title ? r.title : 'A spectacle';
    ctx.addChronicle(`${title} could not carry on after the save was loaded, so ${r.gold} gold of its fee was refunded.`, 'info');
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Parade floats
// ---------------------------------------------------------------------------------------------------------------------

const FLOAT_TAG = 'parade:';

/** The `lineId` the simulated floats of parade `eventId` carry; the renderer uses it to tell whether real floats are on the route. */
export function paradeFloatLineId(eventId: number): string {
  return FLOAT_TAG + eventId;
}
const FLOAT_SPEED = 5;
/** Tiles of route between two floats in the line. */
const FLOAT_SPACING = 2.5;

/** Spawns the floats of a parade that is arriving or under way (up to `PARADE_FLOAT_COUNT`, one per slot). */
export function ensureParadeFloats(ctx: WorldContext, ev: CityEvent): void {
  if (ev.kind !== 'parade' || !ev.route || ev.route.length < 2) return;
  if (ev.phase !== 'arriving' && ev.phase !== 'live') return;
  const tag = FLOAT_TAG + ev.id;
  const have = new Set<number>();
  for (const u of ctx.units) if (u.role === 'parade_float' && u.hp > 0 && u.lineId === tag) have.add(u.routeWaypointIdx ?? 0);
  const civ = ctx.getCiv(ev.civId);
  const start = ev.route[0];
  for (let slot = 0; slot < PARADE_FLOAT_COUNT; slot++) {
    if (have.has(slot) || countNonWildlifeUnits(ctx) >= 260) continue;
    const float: Omit<UnitAgent, 'id'> = {
      role: 'parade_float',
      civId: ev.civId,
      x: start.x + 0.5,
      y: start.y + 0.5,
      tx: start.x + 0.5,
      ty: start.y + 0.5,
      state: 'move',
      homeX: start.x,
      homeY: start.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 95,
      maxHp: 95,
      attack: 0,
      cooldown: 0,
      era: civ?.era ?? 1,
      animPhase: slot * 1.7,
      stateTimer: 0.1,
      lineId: tag,
      routeWaypointIdx: slot,
    };
    ctx.spawnUnit(float);
  }
}

/**
 * Per-frame steering of a float that belongs to a parade event: it takes its place in the line along the route (head
 * of the parade at the phase's progress, each float a little behind the one in front) and is removed when the parade
 * is over. Returns false for any other parade float (the festival floats keep their own wandering).
 */
export function stepParadeFloat(ctx: WorldContext, u: UnitAgent, dt: number): boolean {
  if (!u.lineId || !u.lineId.startsWith(FLOAT_TAG)) return false;
  const ev = ctx.events?.find((e) => e.kind === 'parade' && e.phase !== 'done' && FLOAT_TAG + e.id === u.lineId);
  if (!ev || !ev.route || ev.route.length < 2) {
    u.hp = 0;
    return true;
  }
  const last = ev.route.length - 1;
  const head = ev.phase === 'live' ? ev.phaseProgress * last : ev.phase === 'egress' ? last : 0;
  const pos = Math.max(0, Math.min(last, head - (u.routeWaypointIdx ?? 0) * FLOAT_SPACING));
  const i0 = Math.floor(pos);
  const i1 = Math.min(last, i0 + 1);
  const f = pos - i0;
  u.tx = ev.route[i0].x + 0.5 + (ev.route[i1].x - ev.route[i0].x) * f;
  u.ty = ev.route[i0].y + 0.5 + (ev.route[i1].y - ev.route[i0].y) * f;
  const dx = u.tx - u.x;
  const dy = u.ty - u.y;
  const d = Math.hypot(dx, dy);
  if (d > 12) {
    u.x = u.tx;
    u.y = u.ty;
  } else if (d > 0.02) {
    const step = Math.min(d, FLOAT_SPEED * dt);
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
  }
  u.state = d > 0.05 ? 'move' : 'idle';
  return true;
}
