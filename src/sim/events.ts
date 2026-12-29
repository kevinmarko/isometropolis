/**
 * City events: football and soccer games, concerts, parades and exhibitions (docs/features/city-events.md).
 *
 * An event draws a crowd, and a crowd needs roads, trains, parking, police and a hospital. A venue that has them earns
 * gold; one that has not jams the whole district, gets pickpockets and annoys its neighbours. Each live problem is a
 * `CityEventIssue` that says what is wrong and what to build.
 *
 * Where the state lives (one source of truth, no double counting with the old stadium "event surge"):
 *  - Sports and music venues (stadium, arena, opera house, amphitheater): the schedule is saved in the civ's tourism report,
 *    in `EventSurgeVenue` (`tourism.activeEventSurges`). `sim/tourism.ts` calls `advanceVenueEvent` for every venue
 *    each tick and `venueSurgeLoads` for the road and transit load, so the road jam, the transit surge and the event
 *    can never disagree, and a game saved mid-event carries on after loading. `WorldState.events` is rebuilt from
 *    those entries every tick by `stepEventsTick` (which also computes the issues, the chronicle and the payout).
 *  - Parades and museum exhibitions are transient (not saved): they live only in `WorldState.events`. A parade's road
 *    closures are handed to tourism through `paradeRoadLoads`.
 * Only the chosen civ has events (rivals keep the old plain surge in tourism.ts). Everything here is deterministic
 * (hashes of the tick and the venue, never `ctx.rng`), so a loaded game plays out exactly like the original.
 *
 * Crisis switches: the master switch of "relaxed mode" keeps the good parts (the crowds, the gold, the announcements)
 * and removes the pain: the road surge is capped (as tourism.ts always did), and no issues or pickpockets appear.
 *
 * Two clocks: `stepEventsTick` runs once per world tick (1.35 s at 1x); `stepEventsRealtime` runs every frame and
 * only fades finished events out.
 */
import {
  MAP_SIZE,
  type ArtifactTheme,
  type Civilization,
  type CityEvent,
  type CityEventIssue,
  type CityEventKind,
  type CityEventPhase,
  type Coord,
  type EventSurgeVenue,
  type SpectacleKindId,
  type StructureType,
  type Tile,
  type TransitLine,
  type WorldContext,
} from '../types.ts';
import { STRUCTURE_DEFS, getMultiTileSize, getStructureZoneCategory, isMultiTilePrimary } from './constants.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { incidentCategory, isBuildingOnFire, startIncident } from './incidents.ts';
import { isRoadPassable } from './maritime.ts';
import { getNightModifiers } from './seasons.ts';
import { getServiceStrength } from './serviceCapacity.ts';
import {
  SPECTACLE_COST,
  SPECTACLE_PAYOUT_SHARE,
  ensureParadeFloats,
  grantSpectacleAfterglow,
  regattaWinnerIndex,
  spectacleIdOf,
  spectaclePayoutCap,
  stepSpectacleSeasons,
} from './spectacles.ts';
import { venueClassOf, type VenueClass } from './venueTypes.ts';
import { isVacant } from './vacancy.ts';

/** Real seconds a finished event stays in `ctx.events` so the renderer can fade lights and crowds. */
export const EVENT_DONE_LINGER_SEC = 8;
/** Ticks of each phase (the live phase depends on the kind) — tuned for ~2.5-3.2 minute events at 1x speed (1.35s/tick). */
export const ANNOUNCE_TICKS = 18;
export const ARRIVE_TICKS = 22;
export const EGRESS_TICKS = 18;
/** Most big events (announced to egress) at once. */
export const MAX_BIG_EVENTS = 2;
/** Ticks between two events at one venue: this plus up to `COOLDOWN_SPREAD` more. */
export const VENUE_COOLDOWN_TICKS = 64;
const COOLDOWN_SPREAD = 32;
/** Parades need a route of this many connected road tiles, up to the max. */
export const PARADE_MIN_ROUTE = 12;
export const PARADE_MAX_ROUTE = 30;
/** Ticks between parades / exhibitions (first one after the minimum). */
const PARADE_GAP_TICKS = 70;
const EXHIBITION_GAP_TICKS = 55;
/** Minimum ticks between seasonal holiday festivals so fast 12-tick test years do not spam events every 3 ticks. */
export const HOLIDAY_MIN_GAP_TICKS = 48;
/** Cities smaller than this (agents) have no parades or exhibitions. */
const MIN_POP_FOR_PARADE = 30;
const MIN_POP_FOR_EXHIBITION = 12;
/** Radius in tiles of the scan around a venue for roads, stations, garages and housing. */
const ACCESS_RADIUS = 10;
/** Cap on the road surge while the master crisis switch is off (the old stadium behaviour). */
const RELAXED_ROAD_CAP = 12;

export interface EventKindInfo {
  icon: string;
  label: string;
}

export const EVENT_KIND_INFO: Readonly<Record<CityEventKind | SpectacleKindId, EventKindInfo>> = {
  football_game: { icon: '🏈', label: 'football' },
  soccer_match: { icon: '⚽', label: 'soccer match' },
  concert: { icon: '🎶', label: 'concert' },
  parade: { icon: '🎺', label: 'parade' },
  pride_parade: { icon: '🏳️‍🌈', label: 'Pride parade' },
  exhibition: { icon: '🖼️', label: 'exhibition' },
  harbor_fireworks: { icon: '🎆', label: 'harbor fireworks' },
  regatta: { icon: '⛵', label: 'regatta' },
  drone_show: { icon: '🛸', label: 'drone show' },
};

/** Icon and name of an event as the player sees it: a Pride parade shows its own, not the plain parade's. */
export function eventInfoOf(ev: Pick<CityEvent, 'kind' | 'theme'>): EventKindInfo {
  return EVENT_KIND_INFO[spectacleIdOf(ev) ?? ev.kind];
}

export const EVENT_PHASE_LABEL: Readonly<Record<CityEventPhase, string>> = {
  announced: 'Announced',
  arriving: 'Crowds arriving',
  live: 'Live now',
  egress: 'Crowds leaving',
  done: 'Over',
};

/** Seats / spots of each venue before the city's size and appeal scale the crowd. */
const VENUE_CAPACITY: Readonly<Record<string, number>> = {
  stadium: 24000,
  arena: 14000,
  opera_house: 2600,
  amphitheater: 6500,
  museum: 1200,
  art_museum: 1400,
  natural_history_museum: 1800,
};

export function eventCapacity(structure: string): number {
  const known = VENUE_CAPACITY[structure];
  if (known) return known;
  const cls = venueClassOf(structure);
  return cls === 'sports' ? 12000 : cls === 'music' ? 4000 : 1500;
}

/** Is this structure a venue that hosts scheduled sports or music events (the ones tourism.ts schedules)? */
export function isEventVenue(structure: string): boolean {
  const cls = venueClassOf(structure);
  return cls === 'sports' || cls === 'music';
}

/** Is this structure a museum class venue (exhibitions)? */
export function isMuseumVenue(structure: string): boolean {
  return venueClassOf(structure) === 'museum';
}

function reliefOn(ctx: Pick<WorldContext, 'crisisSettings'>): boolean {
  return ctx.crisisSettings?.enabled === false;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Small deterministic hash of a few ints (never `ctx.rng`, so loaded games stay identical). */
export function eventHash(a: number, b: number, c: number, d = 0): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647) ^ Math.imul(d | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function labelOf(structure: string): string {
  return STRUCTURE_DEFS[structure as StructureType]?.label ?? structure.replace(/_/g, ' ');
}

function fmtFans(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Stable id for an event record (no `ctx.nextId()`, so a rebuilt record keeps its id). */
function eventId(startTick: number, x: number, y: number): number {
  return startTick * 65536 + y * 256 + x;
}

// ---------------------------------------------------------------------------------------------------------------------
// Access: what serves a venue (roads, transit, parking) and what protects it (police, fire, hospital)
// ---------------------------------------------------------------------------------------------------------------------

export interface VenueAccess {
  /** 0..1 how well the streets around the venue can carry a crowd. */
  road: number;
  /** 0..1 how well trains, metro and buses serve it. */
  transit: number;
  /** 0..1 parking garages near it against what a full house needs. */
  parking: number;
  garages: number;
  garagesNeeded: number;
  stations: number;
  hasLine: boolean;
  /** A bus / metro / rail line that serves the venue is already packed. */
  linePacked: boolean;
  /** Housing within 5 tiles (neighbours who hear the crowd). */
  homes: number;
  hospitalNear: boolean;
}

export interface VenueProtection {
  policeStrength: number;
  policeCovered: boolean;
  fireCovered: boolean;
}

function lineNearFootprint(line: TransitLine, x0: number, y0: number, x1: number, y1: number, radius: number): boolean {
  const near = (pt: Coord): boolean => {
    const dx = pt.x < x0 ? x0 - pt.x : pt.x > x1 ? pt.x - x1 : 0;
    const dy = pt.y < y0 ? y0 - pt.y : pt.y > y1 ? pt.y - y1 : 0;
    return Math.hypot(dx, dy) <= radius;
  };
  if (near(line.from) || near(line.to)) return true;
  if (line.stops) for (const s of line.stops) if (near(s)) return true;
  if (line.path) for (const p of line.path) if (near(p)) return true;
  return false;
}

function roadWeight(t: Tile): number {
  if (t.elevatedDeck?.kind === 'highway') return 0.5;
  if (!isRoadPassable(t)) return 0;
  return t.roadStyle === 'avenue_4lane' || t.roadStyle === 'highway' ? 2 : t.roadStyle === 'dirt' ? 0.6 : 1;
}

/**
 * Scans the area around a venue (or parade start) for what serves it. Pure map reads (no service-coverage reads), so
 * the road surge computed from it is identical on a freshly loaded game.
 */
export function assessVenueAccess(
  ctx: Pick<WorldContext, 'tiles' | 'transitLines'>,
  civId: number,
  structure: string,
  x: number,
  y: number,
  w: number,
  h: number,
  transitLines?: ReadonlyArray<TransitLine>
): VenueAccess {
  const cls = venueClassOf(structure);
  const x1 = x + w - 1;
  const y1 = y + h - 1;
  let roadTiles = 0;
  let garages = 0;
  let stations = 0;
  let depots = 0;
  let busStops = 0;
  let homes = 0;
  let hospitalNear = false;
  for (let ty = Math.max(0, y - ACCESS_RADIUS); ty <= Math.min(MAP_SIZE - 1, y1 + ACCESS_RADIUS); ty++) {
    const row = ctx.tiles[ty];
    if (!row) continue;
    for (let tx = Math.max(0, x - ACCESS_RADIUS); tx <= Math.min(MAP_SIZE - 1, x1 + ACCESS_RADIUS); tx++) {
      const t = row[tx];
      if (t.ownerCivId !== civId) continue;
      const dx = tx < x ? x - tx : tx > x1 ? tx - x1 : 0;
      const dy = ty < y ? y - ty : ty > y1 ? ty - y1 : 0;
      const d = Math.hypot(dx, dy);
      const st = t.structure as string;
      if (d <= 4) roadTiles += roadWeight(t);
      if (st === 'none') {
        if (d <= 5 && t.hasBusStop) busStops++;
        if (d <= 7 && t.hasSubwayStation) stations++;
        continue;
      }
      if (d <= 5 && t.hasBusStop) busStops++;
      if (d <= 7 && t.hasSubwayStation) stations++;
      if (t.buildProgress < 80) continue;
      if (st === 'road' || st === 'bridge') continue;
      if (!isMultiTilePrimary(t)) continue;
      if (st === 'parking_garage' && d <= 6) garages++;
      else if ((st === 'metro_station' || st === 'train_station') && d <= 7) stations++;
      else if (st === 'transit_depot' && d <= 7) depots++;
      else if ((st === 'hospital' || st === 'neighborhood_clinic' || st === 'medical_research_center') && d <= ACCESS_RADIUS) hospitalNear = true;
      else if (d <= 5 && (getStructureZoneCategory(t.structure) === 'residential' || getStructureZoneCategory(t.structure) === 'mixed')) homes++;
    }
  }
  let hasLine = false;
  let linePacked = false;
  const lines = transitLines ?? ctx.transitLines ?? [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.mode === 'freight_rail') continue;
    if (!lineNearFootprint(line, x, y, x1, y1, line.mode === 'ferry' ? 8 : 6)) continue;
    hasLine = true;
    if (line.overcrowded) linePacked = true;
  }
  const garagesNeeded = cls === 'sports' ? 2 : cls === 'music' ? 1 : 0;
  const roadNeed = cls === 'sports' ? 14 : cls === 'music' ? 9 : 6;
  return {
    road: clamp(roadTiles / roadNeed, 0, 1),
    transit: clamp(0.55 * stations + 0.25 * depots + Math.min(0.3, busStops * 0.08) + (hasLine ? 0.2 : 0), 0, 1),
    parking: garagesNeeded > 0 ? clamp(garages / garagesNeeded, 0, 1) : 1,
    garages,
    garagesNeeded,
    stations,
    hasLine,
    linePacked,
    homes,
    hospitalNear,
  };
}

/** How badly the streets are hit by a crowd: 0 (fine) to 1.5 (gridlock). Crowd is attendance over capacity. */
export function trafficPain(crowd: number, access: Pick<VenueAccess, 'road' | 'transit' | 'parking'>): number {
  return clamp(crowd * (1.25 - 0.5 * access.road - 0.45 * access.transit - 0.2 * access.parking), 0, 1.5);
}

function crowdOf(structure: string, attendance: number): number {
  return clamp(attendance / eventCapacity(structure), 0.05, 1.2);
}

function protectionAt(ctx: WorldContext, x: number, y: number): VenueProtection {
  const t = ctx.tiles[y]?.[x];
  const strength = clamp(getServiceStrength(ctx, 'police', x, y) / 100, 0, 1);
  return {
    policeStrength: strength,
    policeCovered: Boolean(t?.safetyCoverage) || strength > 0,
    fireCovered: Boolean(t?.fireCoverage),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Saved schedule of a venue (called by sim/tourism.ts)
// ---------------------------------------------------------------------------------------------------------------------

export function liveTicksFor(kind: CityEventKind): number {
  return kind === 'exhibition' || kind === 'harbor_fireworks' || kind === 'regatta' || kind === 'drone_show'
    ? 68
    : kind === 'parade'
      ? 76
      : 52;
}

/** A parade stays live long enough to march its whole route. */
export function paradeLiveTicks(routeTiles: number): number {
  return Math.max(liveTicksFor('parade'), Math.ceil(routeTiles * 2.5) + 18);
}

/** Human-readable sub-beat label for multi-stage progress inside a multi-minute city event or spectacle. */
export function eventStageBeatLabel(ev: Pick<CityEvent, 'kind' | 'phase' | 'phaseProgress'>): string {
  if (ev.phase !== 'live') return EVENT_PHASE_LABEL[ev.phase];
  const p = clamp(ev.phaseProgress ?? 0, 0, 0.999);
  const seg = Math.floor(p * 3);
  if (ev.kind === 'football_game' || ev.kind === 'soccer_match') {
    return seg === 0 ? 'Live · Opening Half' : seg === 1 ? 'Live · Halftime Show' : 'Live · Championship Finish';
  }
  if (ev.kind === 'concert') {
    return seg === 0 ? 'Live · Opening Act' : seg === 1 ? 'Live · Headliner Set' : 'Live · Grand Encore';
  }
  if (ev.kind === 'parade') {
    return seg === 0 ? 'Live · Vanguard Procession' : seg === 1 ? 'Live · Brass & Civic Floats' : 'Live · Finale Cavalcade';
  }
  if (ev.kind === 'regatta') {
    return seg === 0 ? 'Live · Starting Horn' : seg === 1 ? 'Live · Mid-Course Tack' : 'Live · Harbor Final Sprint';
  }
  if (ev.kind === 'drone_show' || ev.kind === 'harbor_fireworks') {
    return seg === 0 ? 'Live · Opening Volley' : seg === 1 ? 'Live · Aerial Tableau' : 'Live · Sky-Filling Finale';
  }
  return seg === 0 ? 'Live · Vernissage Opening' : seg === 1 ? 'Live · Curator Showcase' : 'Live · Closing Gallery';
}

/** What kind of event a venue hosts this time (stadiums mostly play sports, arenas lean towards concerts). */
export function pickEventKind(structure: string, tick: number, x: number, y: number): CityEventKind {
  const cls: VenueClass | null = venueClassOf(structure);
  const r = eventHash(tick, x, y, 11) % 100;
  if (cls === 'music') return 'concert';
  if (structure === 'arena') return r < 55 ? 'concert' : r < 80 ? 'football_game' : 'soccer_match';
  if (structure === 'stadium' && r < 12) return 'concert';
  return r % 2 === 0 ? 'football_game' : 'soccer_match';
}

/** Crowd for a new event: the venue size, scaled by how big and well connected the city is. */
export function planAttendance(
  civ: Pick<Civilization, 'population'>,
  structure: string,
  tick: number,
  x: number,
  y: number,
  transitScore: number
): { attendance: number; fill: number } {
  const capacity = eventCapacity(structure);
  const popFactor = Math.sqrt(Math.max(0, civ.population) / 300);
  const jitter = (eventHash(tick, x, y, 23) % 100) / 100;
  const fill = clamp(0.3 + 0.5 * Math.min(1, popFactor) + 0.12 * transitScore + 0.1 * jitter, 0.2, 1);
  const popCap = Math.max(400, Math.round(civ.population * 120));
  const attendance = Math.max(100, Math.min(capacity, popCap, Math.round((capacity * fill) / 100) * 100));
  return { attendance, fill: clamp(attendance / capacity, 0.05, 1) };
}

function legacyPhaseOf(p: CityEventPhase | undefined): EventSurgeVenue['phase'] {
  return p === 'arriving' || p === 'live' ? 'event' : p === 'egress' ? 'post_event_surge' : 'idle';
}

export interface VenueAdvance {
  /** The venue's new saved entry, without loads (tourism.ts fills `roadSurgeLoad` / `transitRidershipBoost`). */
  entry: Omit<EventSurgeVenue, 'roadSurgeLoad' | 'transitRidershipBoost'>;
  /** A new event began this tick (counts towards the cap on big events). */
  started: boolean;
}

function startEvent(ctx: WorldContext, civ: Civilization, vt: Tile, phase: CityEventPhase, len: number): VenueAdvance {
  const kind = pickEventKind(vt.structure, ctx.totalTicks, vt.x, vt.y);
  const { w, h } = getMultiTileSize(vt);
  const access = assessVenueAccess(ctx, civ.id, vt.structure, vt.x, vt.y, w, h);
  const { attendance, fill } = planAttendance(civ, vt.structure, ctx.totalTicks, vt.x, vt.y, access.transit);
  return {
    entry: {
      x: vt.x,
      y: vt.y,
      structure: vt.structure,
      phase: legacyPhaseOf(phase),
      ticksRemaining: len,
      eventKind: kind,
      eventPhase: phase,
      eventPhaseLen: len,
      eventStartTick: ctx.totalTicks,
      eventAttendance: attendance,
      eventFill: fill,
    },
    started: true,
  };
}

/**
 * Moves one venue's saved schedule on by one tick (`advance`) or just re-reads it. `activeBig` is the number of big
 * events already running or starting in this pass; a new event waits while it is at the cap.
 */
export function advanceVenueEvent(
  ctx: WorldContext,
  civ: Civilization,
  vt: Tile,
  prev: EventSurgeVenue | undefined,
  eligible: boolean,
  advance: boolean,
  activeBig: number
): VenueAdvance {
  const base = { x: vt.x, y: vt.y, structure: vt.structure };
  const idle = (cooldown: number): VenueAdvance => ({
    entry: { ...base, phase: 'idle', ticksRemaining: Math.max(1, cooldown) },
    started: false,
  });
  if (!eligible) return idle(1);
  if (!prev) {
    // A venue seen for the first time on an evening (or in a festival) opens with the game already under way; by day
    // its first event is announced on the next tick, so a new stadium is not silent for long.
    const night = getNightModifiers(ctx.dayTime).nightFactor >= 0.5 || (civ.festivalTimer ?? 0) > 0;
    if (!night || ctx.totalTicks <= 0 || activeBig >= MAX_BIG_EVENTS) return idle(1);
    return startEvent(ctx, civ, vt, 'arriving', ARRIVE_TICKS);
  }

  const keep = (): VenueAdvance => ({
    entry: {
      ...base,
      phase: legacyPhaseOf(prev.eventPhase),
      ticksRemaining: prev.ticksRemaining,
      ...(prev.eventPhase
        ? {
            eventKind: prev.eventKind,
            eventPhase: prev.eventPhase,
            eventPhaseLen: prev.eventPhaseLen,
            eventStartTick: prev.eventStartTick,
            eventAttendance: prev.eventAttendance,
            eventFill: prev.eventFill,
          }
        : {}),
    },
    started: false,
  });
  if (!advance) return keep();

  const left = prev.ticksRemaining - 1;
  if (!prev.eventPhase) {
    if (left > 0) return idle(left);
    if (activeBig >= MAX_BIG_EVENTS) return idle(1);
    return startEvent(ctx, civ, vt, 'announced', ANNOUNCE_TICKS);
  }
  const carry = {
    eventKind: prev.eventKind,
    eventStartTick: prev.eventStartTick,
    eventAttendance: prev.eventAttendance,
    eventFill: prev.eventFill,
  };
  if (left > 0) {
    return {
      entry: {
        ...base,
        phase: legacyPhaseOf(prev.eventPhase),
        ticksRemaining: left,
        eventPhase: prev.eventPhase,
        eventPhaseLen: prev.eventPhaseLen,
        ...carry,
      },
      started: false,
    };
  }
  const kind = prev.eventKind ?? 'football_game';
  const next: CityEventPhase | null =
    prev.eventPhase === 'announced'
      ? 'arriving'
      : prev.eventPhase === 'arriving'
        ? 'live'
        : prev.eventPhase === 'live'
          ? 'egress'
          : null;
  if (!next) {
    return idle(VENUE_COOLDOWN_TICKS + (eventHash(ctx.totalTicks, vt.x, vt.y, 5) % COOLDOWN_SPREAD));
  }
  const len = next === 'arriving' ? ARRIVE_TICKS : next === 'live' ? liveTicksFor(kind) : EGRESS_TICKS;
  return {
    entry: {
      ...base,
      phase: legacyPhaseOf(next),
      ticksRemaining: len,
      eventPhase: next,
      eventPhaseLen: len,
      ...carry,
    },
    started: false,
  };
}

/** Share of the peak load each phase puts on streets and transit. */
const PHASE_LOAD: Readonly<Record<CityEventPhase, number>> = { announced: 0, arriving: 0.5, live: 0.25, egress: 1, done: 0 };

/**
 * Road load (percent of capacity, before falloff) and extra transit riders a venue's event puts out right now. Depends
 * on the crowd and on the streets, stations and garages around the venue, never on police or fire cover.
 */
export function venueSurgeLoads(
  ctx: WorldContext,
  civ: Civilization,
  vt: Tile,
  entry: Pick<EventSurgeVenue, 'eventPhase' | 'eventAttendance' | 'structure'>,
  transitLines?: ReadonlyArray<TransitLine>
): { road: number; transit: number } {
  const phase = entry.eventPhase;
  if (!phase) return { road: 0, transit: 0 };
  const share = PHASE_LOAD[phase];
  if (share <= 0) return { road: 0, transit: 0 };
  const cls = venueClassOf(entry.structure);
  const crowd = crowdOf(entry.structure, entry.eventAttendance ?? 0);
  const { w, h } = getMultiTileSize(vt);
  const access = assessVenueAccess(ctx, civ.id, entry.structure, vt.x, vt.y, w, h, transitLines);
  const pain = trafficPain(crowd, access);
  const roadBase = cls === 'sports' ? 56 : 38;
  const transitBase = cls === 'sports' ? 48 : 34;
  const scale = 0.5 + 0.5 * crowd;
  return {
    road: Math.round(roadBase * share * scale * (0.6 + 0.7 * pain)),
    transit: Math.round(transitBase * share * scale),
  };
}

/** Whether tourism should cap the road surge (the master crisis switch is off). */
export function roadSurgeCap(ctx: Pick<WorldContext, 'crisisSettings'>): number {
  return reliefOn(ctx) ? RELAXED_ROAD_CAP : 100;
}

// ---------------------------------------------------------------------------------------------------------------------
// Parades and exhibitions (transient)
// ---------------------------------------------------------------------------------------------------------------------

export interface EventsRuntime {
  nextParadeTick: number;
  nextExhibitionTick: number;
  /** Last tick an unpoliced event spawned a crime, per event id. */
  lastCrime: Map<number, number>;
  /** Last season seen by stepEventsTick so a seasonal holiday fires once per season change, never on tick 1. */
  lastSeason?: string;
  /** Deferred seasonal holiday season if busy when the season turned. */
  pendingHolidaySeason?: string;
  /** Event ids of Era/seasonal celebrations (exempt from pickpocket crime incidents). */
  celebrationIds?: Set<number>;
  /** Earliest tick a seasonal holiday may trigger. */
  nextHolidayTick: number;
  /** This Summer's Pride parade has set off (cleared when the season turns; not saved: a parade is not saved either). */
  prideDone?: boolean;
  /** Tick the last automatic Pride parade set off: on a calendar with very short Summers they keep the normal parade gap. */
  lastPrideTick?: number;
  /** Earliest tick the seasonal regatta looks for berths again (the berth scan is not free). */
  nextBerthCheckTick?: number;
  /** The tile grid whose stale surge loads were swept already (a loaded or restored game has a new grid). */
  sweptGrid?: Tile[][];
  /** Earliest tick each rival civ may launch a visible festival parade or venue concert. */
  nextRivalEventTick?: Map<number, number>;
}

export const RIVAL_FESTIVAL_MIN_POP = 45;
export const MAX_RIVAL_EVENTS = 2;
const RIVAL_PARADE_MIN_ROUTE = 10;
const RIVAL_PARADE_MAX_ROUTE = 20;
const RIVAL_EVENT_GAP_TICKS = 220;

const VALID_SAVED_PARADE_PHASES: ReadonlySet<CityEventPhase> = new Set<CityEventPhase>([
  'announced',
  'arriving',
  'live',
  'egress',
]);

/** Deep-clones active (non-done) parades so they survive save/load and snapshot restore. */
export function serializeActiveParades(events?: ReadonlyArray<CityEvent>): CityEvent[] {
  if (!events || events.length === 0) return [];
  const out: CityEvent[] = [];
  for (const ev of events) {
    if (ev.kind !== 'parade' || ev.phase === 'done') continue;
    out.push({
      ...ev,
      ...(ev.route ? { route: ev.route.map((c) => ({ x: c.x, y: c.y })) } : {}),
      issues: (ev.issues ?? []).map((iss) => ({ ...iss })),
    });
  }
  return out;
}

/** Validates persisted parade records from JSON or snapshots; skips malformed/out-of-bounds entries. */
export function sanitizeSavedParades(raw: unknown, mapSize = MAP_SIZE): CityEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: CityEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as Partial<CityEvent>;
    if (
      ev.kind !== 'parade' ||
      !VALID_SAVED_PARADE_PHASES.has(ev.phase as CityEventPhase) ||
      typeof ev.id !== 'number' ||
      !Number.isFinite(ev.id) ||
      typeof ev.civId !== 'number' ||
      typeof ev.x !== 'number' ||
      !Number.isInteger(ev.x) ||
      ev.x < 0 ||
      ev.x >= mapSize ||
      typeof ev.y !== 'number' ||
      !Number.isInteger(ev.y) ||
      ev.y < 0 ||
      ev.y >= mapSize
    ) {
      continue;
    }
    const route = Array.isArray(ev.route)
      ? ev.route
          .filter(
            (c): c is Coord =>
              Boolean(c) &&
              typeof c.x === 'number' &&
              Number.isInteger(c.x) &&
              c.x >= 0 &&
              c.x < mapSize &&
              typeof c.y === 'number' &&
              Number.isInteger(c.y) &&
              c.y >= 0 &&
              c.y < mapSize
          )
          .map((c) => ({ x: c.x, y: c.y }))
      : undefined;
    const phaseTicksLeft =
      typeof ev.phaseTicksLeft === 'number' && Number.isFinite(ev.phaseTicksLeft)
        ? Math.max(1, Math.round(ev.phaseTicksLeft))
        : 10;
    const phaseTicksTotal =
      typeof ev.phaseTicksTotal === 'number' && Number.isFinite(ev.phaseTicksTotal) && ev.phaseTicksTotal > 0
        ? Math.round(ev.phaseTicksTotal)
        : Math.max(phaseTicksLeft, ANNOUNCE_TICKS);
    out.push({
      id: ev.id,
      kind: 'parade',
      civId: ev.civId,
      x: ev.x,
      y: ev.y,
      w: typeof ev.w === 'number' && ev.w > 0 ? Math.round(ev.w) : 1,
      h: typeof ev.h === 'number' && ev.h > 0 ? Math.round(ev.h) : 1,
      venue: ev.venue ?? 'road',
      title: typeof ev.title === 'string' && ev.title.length > 0 ? ev.title : 'City Parade',
      startedAtTick: typeof ev.startedAtTick === 'number' && Number.isFinite(ev.startedAtTick) ? ev.startedAtTick : 0,
      phase: ev.phase as CityEventPhase,
      phaseTicksLeft,
      phaseTicksTotal,
      phaseProgress:
        typeof ev.phaseProgress === 'number' && Number.isFinite(ev.phaseProgress)
          ? clamp(ev.phaseProgress, 0, 1)
          : clamp((phaseTicksTotal - phaseTicksLeft) / phaseTicksTotal, 0, 1),
      fill: typeof ev.fill === 'number' && Number.isFinite(ev.fill) ? clamp(ev.fill, 0, 1) : 0.6,
      attendance: typeof ev.attendance === 'number' && Number.isFinite(ev.attendance) ? Math.max(0, Math.round(ev.attendance)) : 1200,
      ...(route && route.length > 0 ? { route } : {}),
      issues: Array.isArray(ev.issues)
        ? ev.issues
            .filter((iss) => iss && typeof iss.title === 'string' && typeof iss.fix === 'string')
            .map((iss) => ({
              kind: iss.kind,
              severity: Number.isFinite(iss.severity) ? iss.severity : 20,
              title: iss.title,
              fix: iss.fix,
            }))
        : [],
      ...(typeof ev.spectacleOnly === 'boolean' ? { spectacleOnly: ev.spectacleOnly } : {}),
      ...(typeof ev.paidGold === 'number' && Number.isFinite(ev.paidGold) ? { paidGold: ev.paidGold } : {}),
      ...(typeof ev.tourismEstimateGold === 'number' && Number.isFinite(ev.tourismEstimateGold)
        ? { tourismEstimateGold: ev.tourismEstimateGold }
        : {}),
      ...(typeof ev.tourismAddedGold === 'number' && Number.isFinite(ev.tourismAddedGold)
        ? { tourismAddedGold: ev.tourismAddedGold }
        : {}),
      ...(ev.theme === 'pride' ? { theme: 'pride' } : {}),
      ...(ev.trigger === 'auto' || ev.trigger === 'player' || ev.trigger === 'season' ? { trigger: ev.trigger } : {}),
    });
  }
  return out;
}

export function shiftSavedParades(
  parades: ReadonlyArray<CityEvent> | undefined,
  offset: number,
  mapSize = MAP_SIZE
): CityEvent[] | undefined {
  if (!parades || parades.length === 0 || offset === 0) return parades ? serializeActiveParades(parades) : undefined;
  const out: CityEvent[] = [];
  for (const ev of parades) {
    const nx = ev.x + offset;
    const ny = ev.y + offset;
    if (nx < 0 || nx >= mapSize || ny < 0 || ny >= mapSize) continue;
    const route = ev.route
      ?.map((c) => ({ x: c.x + offset, y: c.y + offset }))
      .filter((c) => c.x >= 0 && c.x < mapSize && c.y >= 0 && c.y < mapSize);
    out.push({
      ...ev,
      x: nx,
      y: ny,
      ...(route && route.length > 0 ? { route } : {}),
      issues: (ev.issues ?? []).map((iss) => ({ ...iss })),
    });
  }
  return out;
}

const RUNTIME = new WeakMap<object, EventsRuntime>();

/** Forget the parade/exhibition schedule and crime cooldowns of a world (a new map, a scenario, an undo). */
export function resetEventsRuntime(ctx: object): void {
  RUNTIME.delete(ctx);
}

/** The transient schedule of a world (seasonal flags live here too). */
export function runtimeOf(ctx: WorldContext): EventsRuntime {
  let rt = RUNTIME.get(ctx);
  if (!rt) {
    rt = {
      nextParadeTick: ctx.totalTicks + 30,
      nextExhibitionTick: ctx.totalTicks + 18,
      nextHolidayTick: ctx.totalTicks + HOLIDAY_MIN_GAP_TICKS,
      lastCrime: new Map(),
    };
    RUNTIME.set(ctx, rt);
  }
  return rt;
}

function isDriveRoad(t: Tile | undefined, civId: number): boolean {
  return Boolean(t) && t!.ownerCivId === civId && isRoadPassable(t!.structure) && t!.buildProgress >= 50;
}

const DIRS: ReadonlyArray<Coord> = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

/** Is this a pedestrian plaza a parade may march across (a pedestrian street, a town or market square)? */
export function isParadePlazaTile(t: Tile | undefined, civId: number): boolean {
  if (!t || t.ownerCivId !== civId || t.buildProgress < 50) return false;
  if (t.structure === 'pedestrian_street') return true;
  return t.structure === 'park' && (t.parkStyle === 'town_square' || t.parkStyle === 'market_square');
}

/** How far from the start the route builder looks for a plaza to steer through. */
const PLAZA_LOOKAHEAD = 6;

/**
 * A parade route: a self-avoiding walk along connected road tiles of one civ from `start`, preferring to go straight,
 * of `minLen` to `maxLen` tiles. Pedestrian plazas (pedestrian streets, town and market squares) are walkable too; with
 * one near the start the route is steered through it so a parade crosses the square. Returns null when no such
 * stretch exists from there. Deterministic from `seed`.
 */
export function buildParadeRoute(
  tiles: Tile[][],
  civId: number,
  start: Coord,
  minLen: number,
  maxLen: number,
  seed: number
): Coord[] | null {
  const ok = (x: number, y: number): boolean => isDriveRoad(tiles[y]?.[x], civId) || isParadePlazaTile(tiles[y]?.[x], civId);
  if (!ok(start.x, start.y)) return null;
  const target = minLen + (seed % (maxLen - minLen + 1));
  // The nearest plaza tile within a few tiles of the start (the route is steered towards it until it has crossed one).
  let plaza: Coord | null = null;
  let plazaD = Infinity;
  for (let y = Math.max(0, start.y - PLAZA_LOOKAHEAD); y <= Math.min(MAP_SIZE - 1, start.y + PLAZA_LOOKAHEAD); y++) {
    for (let x = Math.max(0, start.x - PLAZA_LOOKAHEAD); x <= Math.min(MAP_SIZE - 1, start.x + PLAZA_LOOKAHEAD); x++) {
      if (!isParadePlazaTile(tiles[y]?.[x], civId)) continue;
      const d = Math.hypot(x - start.x, y - start.y);
      if (d < plazaD) {
        plazaD = d;
        plaza = { x, y };
      }
    }
  }
  const build = (needPlaza: boolean): Coord[] | null => {
    const route: Coord[] = [{ x: start.x, y: start.y }];
    const seen = new Set<number>([start.y * MAP_SIZE + start.x]);
    let budget = 900;
    let plazaSteps = isParadePlazaTile(tiles[start.y]?.[start.x], civId) ? 1 : 0;
    const dfs = (dirIdx: number): boolean => {
      if (route.length >= target && (!needPlaza || plazaSteps > 0)) return true;
      // Steering through a plaza only counts if the plaza falls inside the route's first `maxLen` tiles: past that the
      // final slice would cut it off again, so back off and try another way (or fall back to a plain route).
      if (needPlaza && plazaSteps === 0 && route.length >= maxLen) return false;
      if (budget-- <= 0) return false;
      const cur = route[route.length - 1];
      // Straight on first, then the two turns in a seeded order.
      const turnFirst = (eventHash(seed, cur.x, cur.y, 41) & 1) === 0 ? 1 : 3;
      const order = [dirIdx, (dirIdx + turnFirst) % 4, (dirIdx + 4 - turnFirst) % 4];
      if (needPlaza && plazaSteps === 0 && plaza) {
        // Until a plaza is crossed, the way that gets closest to it goes first.
        const dist = (di: number): number => Math.hypot(cur.x + DIRS[di].x - plaza!.x, cur.y + DIRS[di].y - plaza!.y);
        order.sort((p, q) => dist(p) - dist(q));
      }
      for (const di of order) {
        const nx = cur.x + DIRS[di].x;
        const ny = cur.y + DIRS[di].y;
        const key = ny * MAP_SIZE + nx;
        if (seen.has(key) || !ok(nx, ny)) continue;
        const isPlaza = isParadePlazaTile(tiles[ny]?.[nx], civId);
        seen.add(key);
        route.push({ x: nx, y: ny });
        if (isPlaza) plazaSteps++;
        if (dfs(di)) return true;
        if (isPlaza) plazaSteps--;
        route.pop();
        seen.delete(key);
      }
      return false;
    };
    for (let k = 0; k < 4; k++) {
      const di = (seed + k) % 4;
      if (dfs(di) && route.length >= minLen) return route.slice(0, maxLen);
      route.length = 1;
      seen.clear();
      seen.add(start.y * MAP_SIZE + start.x);
      plazaSteps = isParadePlazaTile(tiles[start.y]?.[start.x], civId) ? 1 : 0;
      budget = 900;
    }
    return null;
  };
  if (plaza) {
    const through = build(true);
    if (through) return through;
  }
  return build(false);
}

const CIVIC_ANCHORS: ReadonlySet<string> = new Set([
  'town_hall',
  'city_hall',
  'plaza',
  'service_plaza',
  'museum',
  'art_museum',
  'natural_history_museum',
  'cathedral',
]);

export interface CivicScan {
  anchors: Tile[];
  museums: Tile[];
}

/** The finished civic buildings (and powered museums) of `civId`, the player's civ unless another host is named. */
export function scanCivic(ctx: WorldContext, civId: number = ctx.chosenCivId): CivicScan {
  const anchors: Tile[] = [];
  const museums: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== civId || t.buildProgress < 80) continue;
      const st = t.structure as string;
      if (st === 'none' || !CIVIC_ANCHORS.has(st)) continue;
      if (!isMultiTilePrimary(t)) continue;
      anchors.push(t);
      if (isMuseumVenue(st) && t.powered) museums.push(t);
    }
  }
  return { anchors, museums };
}

/** The road tile beside a building (nearest in a small ring) where a parade can start. */
export function roadBeside(tiles: Tile[][], civId: number, t: Tile): Coord | null {
  const { w, h } = getMultiTileSize(t);
  let best: Coord | null = null;
  let bestD = Infinity;
  for (let y = t.y - 2; y <= t.y + h + 1; y++) {
    for (let x = t.x - 2; x <= t.x + w + 1; x++) {
      if (!isDriveRoad(tiles[y]?.[x], civId)) continue;
      const d = Math.hypot(x - (t.x + (w - 1) / 2), y - (t.y + (h - 1) / 2));
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

const PARADE_NAMES = ['Founders Day parade', 'Harvest parade', 'Lantern parade', 'Victory parade', 'Spring carnival parade'];
const WEEKDAYS = ['Friday night', 'Saturday', 'Sunday afternoon', 'Saturday night', 'Friday evening'];

function venueTitle(kind: CityEventKind, structure: string, tick: number, x: number, y: number): string {
  const name = labelOf(structure);
  const day = WEEKDAYS[eventHash(tick, x, y, 9) % WEEKDAYS.length];
  switch (kind) {
    case 'football_game':
      return `${day} football at ${name}`;
    case 'soccer_match':
      return `${day} soccer match at ${name}`;
    case 'concert':
      return `${day} concert at ${name}`;
    case 'exhibition':
      return `New exhibition at ${name}`;
    case 'parade':
      return PARADE_NAMES[eventHash(tick, x, y, 13) % PARADE_NAMES.length];
    case 'harbor_fireworks':
      return `Harbor Fireworks over ${name}`;
    case 'regatta':
      // a start with no harbor structure (open water, a hinted shore) never names one
      return structure === 'none' ? 'Harbor regatta on the bay' : `Harbor regatta off the ${name}`;
    case 'drone_show':
      return `Night drone show over ${name}`;
  }
}

/** Spectacle kinds: a visual show with no venue schedule (they live only in `ctx.events`, like parades). */
export function isSpectacleKind(kind: CityEventKind): boolean {
  return kind === 'harbor_fireworks' || kind === 'regatta' || kind === 'drone_show';
}

/** Events that are not in the saved venue schedule: parades, exhibitions and the spectacles. */
export function isTransientKind(kind: CityEventKind): boolean {
  return kind === 'parade' || kind === 'exhibition' || isSpectacleKind(kind);
}

/** Gold a player-triggered harbor fireworks, regatta or drone show pays when it ends: a small bonus, well under what it cost. */
export function spectacleBonus(kind: CityEventKind, attendance: number): number {
  if (kind === 'drone_show') return 60 + Math.round(attendance / 50);
  if (kind === 'harbor_fireworks') return 40 + Math.round(attendance / 55);
  return 30 + Math.round(attendance / 60);
}

export function activeBigCount(ctx: WorldContext): number {
  let n = 0;
  for (const ev of ctx.events ?? []) if (ev.civId === ctx.chosenCivId && ev.phase !== 'done' && ev.kind !== 'exhibition') n++;
  return n;
}

function activeNonSpectacleBigCount(ctx: WorldContext): number {
  let n = 0;
  for (const ev of ctx.events ?? []) {
    if (!ev.spectacleOnly && ev.civId === ctx.chosenCivId && ev.phase !== 'done' && ev.kind !== 'exhibition') n++;
  }
  return n;
}

/** Road load a parade puts on its route (closed streets) and the side streets that take the diverted traffic. */
export function paradeRoadLoads(
  ctx: Pick<WorldContext, 'events' | 'tiles' | 'crisisSettings'> & { chosenCivId?: number }
): Array<{ x: number; y: number; load: number }> {
  const out: Array<{ x: number; y: number; load: number }> = [];
  const cap = reliefOn(ctx) ? RELAXED_ROAD_CAP : 100;
  for (const ev of ctx.events ?? []) {
    if (ev.kind !== 'parade' || !ev.route || ev.phase === 'announced' || ev.phase === 'done') continue;
    if (ev.spectacleOnly && ctx.chosenCivId != null && ev.civId !== ctx.chosenCivId) continue;
    const crowd = clamp(ev.attendance / 8000, 0.1, 1.2);
    const onRoute = ev.phase === 'live' ? 36 : ev.phase === 'arriving' ? 14 : 22;
    const side = ev.phase === 'live' ? 14 : 6;
    const routeLoad = Math.min(cap, Math.round(onRoute * (0.6 + 0.5 * crowd)));
    const sideLoad = Math.min(cap, Math.round(side * (0.6 + 0.5 * crowd)));
    // One entry per tile: a side street beside several route tiles is not loaded several times.
    const loads = new Map<number, number>();
    for (const c of ev.route) loads.set(c.y * MAP_SIZE + c.x, routeLoad);
    for (const c of ev.route) {
      for (const d of DIRS) {
        const nx = c.x + d.x;
        const ny = c.y + d.y;
        const key = ny * MAP_SIZE + nx;
        const nt = ctx.tiles[ny]?.[nx];
        if (loads.has(key) || !nt || !isRoadPassable(nt.structure)) continue;
        loads.set(key, sideLoad);
      }
    }
    for (const [key, load] of loads) out.push({ x: key % MAP_SIZE, y: Math.floor(key / MAP_SIZE), load });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------------------------------------------------

function sevOf(v: number): number {
  return clamp(Math.round(v), 5, 100);
}

/** The live problems of an event right now, in plain words with what to build. Pure, for tests. */
export function computeEventIssues(
  kind: CityEventKind,
  phase: CityEventPhase,
  venueName: string,
  attendance: number,
  crowd: number,
  access: VenueAccess,
  protect: VenueProtection
): CityEventIssue[] {
  const issues: CityEventIssue[] = [];
  if (phase === 'announced' || phase === 'done') return issues;
  const fans = fmtFans(attendance);
  const crowdBig = crowd >= 0.4;
  const pain = trafficPain(crowd, access);
  const moving = phase === 'arriving' || phase === 'egress';

  if (moving && pain >= 0.45) {
    const fixes: string[] = [];
    if (access.transit < 0.5) fixes.push('a Metro or Train station within 7 tiles');
    if (access.road < 0.7) fixes.push('wider avenues or more streets around it');
    if (fixes.length === 0) fixes.push('more roads or a second transit line');
    issues.push({
      kind: 'traffic',
      severity: sevOf((pain / 1.2) * 100),
      title: phase === 'egress' ? `Gridlock as ${fans} fans leave ${venueName}` : `Streets choke as ${fans} fans arrive at ${venueName}`,
      fix: `Build ${fixes.join(' and ')}.`,
    });
  }
  if ((phase === 'arriving' || phase === 'live') && access.garagesNeeded > 0 && access.parking < 0.5 && crowd >= 0.35) {
    issues.push({
      kind: 'traffic',
      severity: sevOf((1 - access.parking) * 70 * Math.min(1, crowd + 0.2)),
      title: `No parking near ${venueName}`,
      fix: `Build a Parking Garage within 6 tiles (${access.garages} of ${access.garagesNeeded} nearby). Cars are left in the streets.`,
    });
  }
  if (moving && crowdBig) {
    if (access.linePacked) {
      issues.push({
        kind: 'transit',
        severity: 62,
        title: `Trains and buses near ${venueName} are packed`,
        fix: 'Add another line or upgrade the station so more people can ride home.',
      });
    } else if (access.transit < 0.3 && crowd >= 0.5) {
      issues.push({
        kind: 'transit',
        severity: sevOf((0.5 - access.transit) * 120 * crowd),
        title: `No train or metro serves ${venueName}`,
        fix: 'Build a Metro or Train station within 7 tiles, or bus stops along the nearest street.',
      });
    }
  }
  if (crowdBig && protect.policeStrength < 0.4 && phase !== 'egress') {
    issues.push({
      kind: 'crime',
      severity: sevOf(15 + 55 * (1 - protect.policeStrength) * Math.min(1, crowd + 0.2)),
      title: `Pickpockets work the crowd at ${venueName}`,
      fix: 'Build a Police Precinct within 12 tiles of the venue. With police close by the event runs safe.',
    });
  }
  if (phase === 'live' && crowd >= 0.7 && kind !== 'exhibition' && !access.hospitalNear) {
    issues.push({
      kind: 'medical',
      severity: sevOf(25 + 35 * crowd),
      title: `No hospital near ${venueName}`,
      fix: 'Build a Hospital within 10 tiles so fans who are hurt or faint get care quickly.',
    });
  }
  if (phase === 'live' && crowd >= 0.6 && !protect.fireCovered) {
    issues.push({
      kind: 'fire_risk',
      severity: sevOf(20 + 30 * crowd),
      title: `No Fire Station covers ${venueName}`,
      fix: 'Build a Fire Station within 12 tiles; a packed venue with no cover is a fire risk.',
    });
  }
  if ((phase === 'live' || phase === 'egress') && crowd >= 0.5 && access.homes >= 6) {
    const loud = kind === 'concert' || kind === 'parade';
    issues.push({
      kind: loud ? 'noise' : 'litter',
      severity: sevOf(Math.min(60, access.homes * 4) * Math.min(1, crowd + 0.2)),
      title: loud ? `Neighbours of ${venueName} cannot sleep` : `Litter piles up around ${venueName}`,
      fix: loud
        ? 'Put Parks between the venue and the houses, or keep new housing further away.'
        : 'Build Parks and a Sanitation service nearby, or keep houses further from the venue.',
    });
  }
  return issues.sort((a, b) => b.severity - a.severity);
}

/** Issues of a parade: the streets it closes, and a crowd with no police. */
function paradeIssues(ctx: WorldContext, ev: CityEvent): CityEventIssue[] {
  if (ev.phase === 'announced' || ev.phase === 'done' || !ev.route) return [];
  const issues: CityEventIssue[] = [];
  const crowd = clamp(ev.attendance / 8000, 0.1, 1.2);
  const keys = new Set<number>();
  for (const c of ev.route) keys.add(c.y * MAP_SIZE + c.x);
  let alt = 0;
  for (const c of ev.route) {
    for (const d of DIRS) {
      const nx = c.x + d.x;
      const ny = c.y + d.y;
      const nt = ctx.tiles[ny]?.[nx];
      if (!keys.has(ny * MAP_SIZE + nx) && nt && isRoadPassable(nt.structure)) alt++;
    }
  }
  const altScore = clamp(alt / (ev.route.length * 1.2), 0, 1);
  const pain = crowd * (1.1 - 0.9 * altScore);
  if (ev.phase !== 'egress' && pain >= 0.4) {
    issues.push({
      kind: 'traffic',
      severity: sevOf((pain / 1.1) * 100),
      title: `The parade closes ${ev.route.length} street tiles`,
      fix: 'Build a parallel avenue or bypass road so traffic can go around, or a Metro line so people skip the roads.',
    });
  }
  const mid = ev.route[Math.floor(ev.route.length / 2)];
  const protect = protectionAt(ctx, mid.x, mid.y);
  if (crowd >= 0.4 && protect.policeStrength < 0.4 && ev.phase !== 'egress') {
    issues.push({
      kind: 'crime',
      severity: sevOf(15 + 50 * (1 - protect.policeStrength) * Math.min(1, crowd + 0.2)),
      title: ev.theme === 'pride' ? 'The parade route has little safety cover' : 'Pickpockets work the parade crowd',
      fix: ev.theme === 'pride' ? 'Build a Police Precinct within 12 tiles of the route so help is close by.' : 'Build a Police Precinct within 12 tiles of the parade route.',
    });
  }
  return issues.sort((a, b) => b.severity - a.severity);
}

// ---------------------------------------------------------------------------------------------------------------------
// The tick
// ---------------------------------------------------------------------------------------------------------------------

function newRecord(
  ctx: WorldContext,
  kind: CityEventKind,
  vt: { x: number; y: number; w: number; h: number; structure: StructureType },
  startTick: number,
  attendance: number,
  fill: number,
  /** The host: the player's civ unless a spectacle names another (its gold, chronicle and payout follow it). */
  civId: number = ctx.chosenCivId
): CityEvent {
  return {
    id: eventId(startTick, vt.x, vt.y),
    kind,
    civId,
    x: vt.x,
    y: vt.y,
    w: vt.w,
    h: vt.h,
    venue: vt.structure,
    title: venueTitle(kind, vt.structure, startTick, vt.x, vt.y),
    startedAtTick: startTick,
    phase: 'announced',
    phaseTicksLeft: ANNOUNCE_TICKS,
    phaseTicksTotal: ANNOUNCE_TICKS,
    phaseProgress: 0,
    fill,
    attendance,
    issues: [],
  };
}

function announce(ctx: WorldContext, ev: CityEvent): void {
  const info = eventInfoOf(ev);
  const what =
    ev.kind === 'parade'
      ? `${info.icon} ${ev.title} is announced: ${fmtFans(ev.attendance)} people expected along ${ev.route?.length ?? 0} street tiles. Traffic will be diverted.`
      : ev.kind === 'exhibition'
        ? `${info.icon} ${ev.title}: ${fmtFans(ev.attendance)} visitors expected.`
        : ev.kind === 'harbor_fireworks'
          ? `${info.icon} ${ev.title}: ${fmtFans(ev.attendance)} spectators gathering for the fireworks.`
          : ev.kind === 'regatta'
            ? `${info.icon} ${ev.title}: ${ev.course?.length ?? 0} buoys marked, ${fmtFans(ev.attendance)} spectators lining the waterfront.`
            : ev.kind === 'drone_show'
              ? `${info.icon} ${ev.title}: ${fmtFans(ev.attendance)} spectators gathering to watch the drones after dark.`
              : `${info.icon} ${ev.title}: ${fmtFans(ev.attendance)} ${ev.kind === 'concert' ? 'guests' : 'fans'} expected.`;
  ctx.addChronicle(what, 'info', { x: ev.x, y: ev.y });
}

/** Chronicle lines for issues that are new since the last tick. */
function warnNewIssues(ctx: WorldContext, ev: CityEvent, before: ReadonlyArray<CityEventIssue>): void {
  const had = new Set(before.map((i) => i.title));
  for (const iss of ev.issues) {
    if (had.has(iss.title) || iss.severity < 35) continue;
    ctx.addChronicle(
      `${eventInfoOf(ev).icon} ${iss.title}. ${iss.fix}`,
      iss.severity >= 70 ? 'warn' : 'info',
      { x: ev.x, y: ev.y }
    );
  }
}

/** Gold an event earns: the crowd, times how well the city served it. Pure, for tests. */
export function eventPayout(kind: CityEventKind, attendance: number, serviceScore: number): number {
  const per = kind === 'exhibition' ? 150 : kind === 'parade' ? 260 : 400;
  const quality = 0.4 + 0.8 * clamp(serviceScore, 0, 1);
  return Math.max(1, Math.round((4 + attendance / per) * quality));
}

/** Shops within this many tiles of an event share what its crowd spends. */
export const EVENT_SHOP_REACH = 10;
/** Gold each visitor spends when there are plenty of shops around. */
export const EVENT_SPEND_PER_VISITOR = 1 / 20;

/** Gold an event's crowd spends in the shops, bars and hotels nearby. No shops, no spending. Pure, for tests. */
export function eventShopSpending(attendance: number, shops: number, serviceScore: number): number {
  if (shops <= 0) return 0;
  const quality = 0.4 + 0.6 * clamp(serviceScore, 0, 1);
  return Math.round(Math.max(0, attendance) * EVENT_SPEND_PER_VISITOR * (shops / (shops + 8)) * quality);
}

/** Somewhere a visitor would spend money. Offices, banks and data centres are zoned commercial but sell nothing to a crowd. */
export function isVisitorShop(st: StructureType): boolean {
  if (st === 'office_tower' || st === 'business_park' || st === 'data_center' || st === 'bank') return false;
  const cat = getStructureZoneCategory(st);
  return st === 'grand_hotel' || isNightlifeVenue(st) || cat === 'commercial' || cat === 'mixed';
}

/** Finished, open shops, bars and hotels of `civId` within reach of a tile (one per building). */
function shopsNear(ctx: WorldContext, civId: number, x: number, y: number): number {
  let n = 0;
  for (let ty = Math.max(0, y - EVENT_SHOP_REACH); ty <= Math.min(MAP_SIZE - 1, y + EVENT_SHOP_REACH); ty++) {
    for (let tx = Math.max(0, x - EVENT_SHOP_REACH); tx <= Math.min(MAP_SIZE - 1, x + EVENT_SHOP_REACH); tx++) {
      const t = ctx.tiles[ty][tx];
      if (t.ownerCivId !== civId || t.buildProgress < 100 || !isVisitorShop(t.structure)) continue;
      if (isMultiTilePrimary(t) && !isVacant(t) && !isBuildingOnFire(ctx, t)) n++;
    }
  }
  return n;
}

function serviceScoreOf(access: VenueAccess, protect: VenueProtection): number {
  return access.road * 0.3 + access.transit * 0.3 + access.parking * 0.2 + protect.policeStrength * 0.2;
}

function finish(ctx: WorldContext, ev: CityEvent, cancelled: boolean): void {
  if (ev.phase === 'done') return;
  const civ = ctx.getCiv(ev.civId);
  ev.phase = 'done';
  ev.phaseProgress = 1;
  ev.phaseTicksLeft = 0;
  ev.doneSec = 0;
  const worst = ev.issues[0];
  ev.issues = [];
  runtimeOf(ctx).lastCrime.delete(ev.id);
  if (ev.civId !== ctx.chosenCivId) {
    return;
  }
  if (cancelled || !civ) {
    ctx.addChronicle(`${eventInfoOf(ev).icon} ${ev.title} was called off.`, 'info', { x: ev.x, y: ev.y });
    return;
  }
  let score = 0.7;
  if (ev.kind === 'harbor_fireworks' || ev.kind === 'regatta' || ev.kind === 'drone_show') {
    score = 0.85;
  } else if (ev.kind === 'parade' && ev.route) {
    const mid = ev.route[Math.floor(ev.route.length / 2)];
    score = 0.4 + 0.6 * protectionAt(ctx, mid.x, mid.y).policeStrength;
  } else {
    const access = assessVenueAccess(ctx, ev.civId, ev.venue, ev.x, ev.y, ev.w, ev.h);
    score = serviceScoreOf(access, protectionAt(ctx, ev.x, ev.y));
  }
  runtimeOf(ctx).celebrationIds?.delete(ev.id);
  const blockbuster = ev.kind === 'exhibition' && Boolean(ev.isBlockbuster);
  grantSpectacleAfterglow(ctx, civ, blockbuster ? 'exhibition' : spectacleIdOf(ev), Boolean(ev.spectacleOnly));
  const buzz = blockbuster ? ' The buzz will lift tourism and mood for a while.' : '';
  const icon = eventInfoOf(ev).icon;
  if (ev.spectacleOnly) {
    ctx.addChronicle(
      // A regatta is a daytime race on the water: only the fireworks and drone shows light up the sky.
      `${icon} ${ev.title} ${ev.kind === 'regatta' ? 'sailed' : ev.kind === 'parade' ? 'marched through town' : 'lit up the sky'}: ${fmtFans(ev.attendance)} watched.`,
      'good',
      { x: ev.x, y: ev.y }
    );
    return;
  }
  const baseGold =
    ev.kind === 'regatta' || ev.kind === 'drone_show' || ev.kind === 'harbor_fireworks'
      ? spectacleBonus(ev.kind, ev.attendance)
      : reliefOn(ctx)
        ? Math.max(eventPayout(ev.kind, ev.attendance, 1), 1)
        : eventPayout(ev.kind, ev.attendance, score);
  const spotAt = ev.route?.[Math.floor(ev.route.length / 2)] ?? ev;
  const shops = shopsNear(ctx, ev.civId, spotAt.x, spotAt.y);
  let spent = eventShopSpending(ev.attendance, shops, reliefOn(ctx) ? 1 : score);
  // Spectacles can be hosted for a fee on a short cooldown. What they earn stays below that fee, so the reason to host
  // one is the visitors and the mood, not a gold loop. A show the player paid for also leaves room in its fee for the
  // extra visitor gold it brings (`spectaclePayoutCap`).
  const spectacle = spectacleIdOf(ev);
  const most = !spectacle
    ? Infinity
    : ev.paidGold === undefined
      ? Math.floor(SPECTACLE_COST[spectacle] * SPECTACLE_PAYOUT_SHARE)
      : spectaclePayoutCap(ev.paidGold, ev.tourismEstimateGold ?? 0);
  if (spectacle) spent = Math.max(0, Math.min(spent, most - baseGold));
  const takings =
    (ev.kind === 'exhibition' && ev.isBlockbuster ? Math.round(baseGold * 1.9) : baseGold) + spent;
  const gold = ev.paidGold === undefined ? takings : Math.min(takings, most);
  spent = Math.min(spent, gold);
  civ.gold += gold;
  const shopNote =
    spent > 0
      ? ` Visitors spent ${spent} of it in nearby shops.`
      : shops > 0
        ? ''
        : ' There were no shops nearby for visitors to spend in: build some within 10 tiles.';
  if (worst && !reliefOn(ctx) && worst.severity >= 50) {
    ctx.addChronicle(
      `${icon} ${ev.title} is over: +${gold} gold, but ${worst.title.charAt(0).toLowerCase()}${worst.title.slice(1)}.${shopNote}${buzz}`,
      'warn',
      { x: ev.x, y: ev.y }
    );
  } else {
    ctx.addChronicle(
      `${icon} ${ev.title} went off smoothly: ${fmtFans(ev.attendance)} attended, +${gold} gold.${shopNote}${buzz}`,
      'good',
      { x: ev.x, y: ev.y }
    );
  }
}

/**
 * With no police close by, a crowd now and then gets a shop nearby robbed (an ordinary crime incident, answered by
 * police cars). The tiles' `crimeRisk` is left alone: it feeds the city-wide crime figure and would stick.
 */
function applyCrimeEffects(ctx: WorldContext, ev: CityEvent, crowd: number, protect: VenueProtection): void {
  if (reliefOn(ctx) || crowd < 0.4) return;
  if (ev.phase !== 'arriving' && ev.phase !== 'live' && ev.phase !== 'egress') return;
  if (protect.policeStrength >= 0.4 || ev.kind === 'exhibition' || isSpectacleKind(ev.kind)) return;
  const rt = runtimeOf(ctx);
  if (rt.celebrationIds?.has(ev.id)) return;
  const last = rt.lastCrime.get(ev.id) ?? -99;
  if (ctx.totalTicks - last < 6) return;
  if (eventHash(ctx.totalTicks, ev.x, ev.y, 71) % 100 >= 16 + 18 * crowd) return;
  const spots: Tile[] = [];
  for (let y = Math.max(0, ev.y - 8); y <= Math.min(MAP_SIZE - 1, ev.y + ev.h + 7); y++) {
    for (let x = Math.max(0, ev.x - 8); x <= Math.min(MAP_SIZE - 1, ev.x + ev.w + 7); x++) {
      const t = ctx.tiles[y][x];
      if (t.ownerCivId !== ev.civId || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
      if (incidentCategory(t.structure) === 'commercial') spots.push(t);
    }
  }
  if (spots.length === 0) return;
  const pick = spots[eventHash(ctx.totalTicks, ev.x, ev.y, 73) % spots.length];
  if (startIncident(ctx, 'crime', pick, crowd >= 0.8 ? 2 : 1)) rt.lastCrime.set(ev.id, ctx.totalTicks);
}

function refreshVenueEvent(ctx: WorldContext, civ: Civilization, entry: EventSurgeVenue, vt: Tile): void {
  const events = (ctx.events ??= []);
  const start = entry.eventStartTick ?? 0;
  const id = eventId(start, entry.x, entry.y);
  let ev = events.find((e) => e.id === id);
  const kind = entry.eventKind ?? 'football_game';
  const attendance = entry.eventAttendance ?? 0;
  const { w, h } = getMultiTileSize(vt);
  if (!ev) {
    ev = newRecord(ctx, kind, { x: entry.x, y: entry.y, w, h, structure: entry.structure }, start, attendance, entry.eventFill ?? 0.5);
    events.push(ev);
    // A game loaded mid-event rebuilds its record without announcing it again.
    if ((entry.eventPhase === 'announced' || entry.eventPhase === 'arriving') && ctx.totalTicks - start <= 1) announce(ctx, ev);
  }
  const phase = entry.eventPhase ?? 'announced';
  const len = Math.max(1, entry.eventPhaseLen ?? 1);
  ev.phase = phase;
  ev.phaseTicksLeft = entry.ticksRemaining;
  ev.phaseTicksTotal = len;
  ev.phaseProgress = clamp((len - entry.ticksRemaining) / len, 0, 1);
  ev.attendance = attendance;
  ev.fill = entry.eventFill ?? ev.fill;
  const before = ev.issues;
  if (reliefOn(ctx)) {
    ev.issues = [];
  } else {
    const access = assessVenueAccess(ctx, civ.id, entry.structure, entry.x, entry.y, w, h);
    const crowd = crowdOf(entry.structure, attendance);
    const protect = protectionAt(ctx, entry.x, entry.y);
    ev.issues = computeEventIssues(kind, phase, labelOf(entry.structure), attendance, crowd, access, protect);
    applyCrimeEffects(ctx, ev, crowd, protect);
  }
  warnNewIssues(ctx, ev, before);
}

const NEXT_PHASE: Readonly<Record<CityEventPhase, CityEventPhase | null>> = {
  announced: 'arriving',
  arriving: 'live',
  live: 'egress',
  egress: null,
  done: null,
};

/** Advances a transient (parade / exhibition) event by one tick. Returns false when it ended. */
function advanceTransient(ctx: WorldContext, ev: CityEvent): void {
  const before = ev.issues;
  ev.phaseTicksLeft -= 1;
  if (ev.phaseTicksLeft <= 0) {
    const next = NEXT_PHASE[ev.phase];
    if (!next) {
      finish(ctx, ev, false);
      return;
    }
    ev.phase = next;
    const len =
      next === 'arriving'
        ? ARRIVE_TICKS
        : next === 'live'
          ? ev.kind === 'parade'
            ? paradeLiveTicks(ev.route?.length ?? 12)
            : liveTicksFor(ev.kind)
          : EGRESS_TICKS;
    ev.phaseTicksLeft = len;
    ev.phaseTicksTotal = len;
  }
  const len = ev.phaseTicksTotal ?? ANNOUNCE_TICKS;
  ev.phaseProgress = clamp((len - ev.phaseTicksLeft) / len, 0, 1);
  if (ev.civId !== ctx.chosenCivId) {
    // Rival festivals stay visible on the 3D map and road surge grid, with no player chronicle spam, crime spawns, or float units.
    ev.issues = [];
    return;
  }
  if (ev.kind === 'parade') {
    ensureParadeFloats(ctx, ev);
    ev.issues = reliefOn(ctx) ? [] : paradeIssues(ctx, ev);
    if (!reliefOn(ctx) && ev.route && ev.phase !== 'egress') {
      const mid = ev.route[Math.floor(ev.route.length / 2)];
      applyCrimeEffects(ctx, { ...ev, x: mid.x, y: mid.y, w: 1, h: 1 }, clamp(ev.attendance / 8000, 0.1, 1.2), protectionAt(ctx, mid.x, mid.y));
    }
  } else {
    ev.issues = [];
  }
  warnNewIssues(ctx, ev, before);
}

/** Whether the city still owes this Summer its Pride parade. */
function prideDue(ctx: WorldContext, rt: EventsRuntime): boolean {
  return ctx.season === 'Summer' && !rt.prideDone && ctx.totalTicks - (rt.lastPrideTick ?? -Infinity) >= PARADE_GAP_TICKS;
}

function startParade(ctx: WorldContext, civ: Civilization, anchors: Tile[], pride = false): CityEvent | null {
  if (anchors.length === 0) return null;
  const seed = eventHash(ctx.totalTicks, anchors.length, 17, 31);
  for (let k = 0; k < Math.min(4, anchors.length); k++) {
    const anchor = anchors[(seed + k) % anchors.length];
    const startRoad = roadBeside(ctx.tiles, civ.id, anchor);
    if (!startRoad) continue;
    const route = buildParadeRoute(ctx.tiles, civ.id, startRoad, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, seed + k);
    if (!route) continue;
    const ev = pride ? makePrideParade(ctx, civ, anchor, route) : makeParade(ctx, civ, anchor, route);
    ev.spectacleOnly = true;
    return ev;
  }
  return null;
}

/** Builds and registers a parade along `route` (also used by the debug handle and tests). */
export function makeParade(
  ctx: WorldContext,
  civ: Civilization,
  anchor: Pick<Tile, 'structure'>,
  route: Coord[],
  customTitle?: string,
  theme?: CityEvent['theme']
): CityEvent {
  const attendance = Math.max(200, Math.min(8000, Math.round(civ.population * 40)));
  const ev = newRecord(
    ctx,
    'parade',
    { x: route[0].x, y: route[0].y, w: 1, h: 1, structure: anchor.structure },
    ctx.totalTicks,
    attendance,
    clamp(attendance / 8000, 0.05, 1),
    civ.id
  );
  if (customTitle) ev.title = customTitle;
  if (theme) ev.theme = theme;
  ev.route = route;
  (ctx.events ??= []).push(ev);
  announce(ctx, ev);
  return ev;
}

/** A Pride parade along `route`: a parade with its own name, look and payoff (see `CityEvent.theme`). */
export function makePrideParade(ctx: WorldContext, civ: Civilization, anchor: Pick<Tile, 'structure'>, route: Coord[]): CityEvent {
  return makeParade(ctx, civ, anchor, route, `${civ.name} Pride Parade`, 'pride');
}

/** The civ's finished, open gay bars. */
export function scanGayBars(ctx: Pick<WorldContext, 'tiles'>, civId: number): Tile[] {
  const out: Tile[] = [];
  for (const row of ctx.tiles) {
    for (const t of row) if (t.structure === 'gay_bar' && t.ownerCivId === civId && t.buildProgress >= 100 && !isVacant(t)) out.push(t);
  }
  return out;
}

export const HARBOR_STRUCTURES: ReadonlySet<string> = new Set<string>(['cruise_terminal', 'cargo_seaport', 'ferry_terminal', 'ferry_transit_hub', 'dock', 'quay', 'pier']);

export function findHarborAnchorInfo(ctx: WorldContext, civ: Civilization): { tile: Tile; isWaterfront: boolean } | null {
  let fallback: Tile | null = null;
  let shoreline: Tile | null = null;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId !== civ.id) continue;
      if (HARBOR_STRUCTURES.has(t.structure) && t.buildProgress >= 80 && isMultiTilePrimary(t)) {
        return { tile: t, isWaterfront: true };
      }
      if (!shoreline && t.elevation > 0 && t.terrain !== 'water' && t.terrain !== 'deep_water') {
        const nearWater =
          ctx.tiles[y - 1]?.[x]?.elevation === 0 ||
          ctx.tiles[y + 1]?.[x]?.elevation === 0 ||
          ctx.tiles[y]?.[x - 1]?.elevation === 0 ||
          ctx.tiles[y]?.[x + 1]?.elevation === 0;
        if (nearWater) shoreline = t;
      }
      if (!fallback && t.structure === 'town_hall' && isMultiTilePrimary(t)) fallback = t;
    }
  }
  if (shoreline) return { tile: shoreline, isWaterfront: true };
  if (fallback) return { tile: fallback, isWaterfront: false };
  const cap = civ.capital ? (ctx.tiles[civ.capital.y]?.[civ.capital.x] ?? null) : null;
  return cap ? { tile: cap, isWaterfront: false } : null;
}

/** Best waterfront tile for harbor fireworks (seaport / dock / shoreline), falling back to the capital. */
export function findHarborAnchor(ctx: WorldContext, civ: Civilization): Tile | null {
  return findHarborAnchorInfo(ctx, civ)?.tile ?? null;
}

export function makeHarborFireworks(ctx: WorldContext, civ: Civilization, anchor: Tile, customTitle?: string, isWaterfront = true): CityEvent {
  const { w, h } = getMultiTileSize(anchor);
  const attendance = Math.max(300, Math.min(10000, Math.round(civ.population * 50)));
  const ev = newRecord(
    ctx,
    'harbor_fireworks',
    { x: anchor.x, y: anchor.y, w, h, structure: anchor.structure === 'none' ? (isWaterfront ? 'dock' : 'town_hall') : anchor.structure },
    ctx.totalTicks,
    attendance,
    clamp(attendance / 10000, 0.1, 1),
    civ.id
  );
  if (customTitle) {
    ev.title = isWaterfront ? customTitle : customTitle.replace(/\bHarbor Fireworks\b/i, 'Civic Fireworks');
  } else if (!isWaterfront) {
    ev.title = ev.title.replace(/^Harbor Fireworks\b/, 'Civic Fireworks');
  }
  // Fireworks burst straight into live show when triggered on an Era advance or holiday.
  ev.phase = 'live';
  ev.phaseTicksLeft = liveTicksFor('harbor_fireworks');
  ev.phaseTicksTotal = ev.phaseTicksLeft;
  ev.phaseProgress = 0;
  (ctx.events ??= []).push(ev);
  announce(ctx, ev);
  return ev;
}

/** Keeps two spectacles that start the same tick on the same tile from sharing an id (one dock, one regatta + fireworks). */
const SPECTACLE_ID_SALT: Partial<Record<CityEventKind, number>> = { regatta: 1, drone_show: 2 };

/**
 * What a regatta's `venue` records: the harbor structure or marina berth it really leaves from, and `none` for a start on
 * open water or a hinted shore tile. Never a dock that is not there: anything reading `venue` (the City Hall list, a lookup
 * by structure) can trust it.
 */
export function regattaVenueFor(structure: string): StructureType {
  return HARBOR_STRUCTURES.has(structure) || structure === 'marina_berth' ? (structure as StructureType) : 'none';
}

/**
 * Builds and registers a regatta over `course` (water-tile waypoints). The winning boat is a hash of the event id, never
 * `ctx.rng`, so a replay or a loaded game picks the same one. `start` is the berth / dock / shore the fleet leaves from;
 * the event's `venue` is that structure, or `none` for open water (see `regattaVenueFor`).
 */
export function makeRegattaEvent(
  ctx: WorldContext,
  civ: Civilization,
  start: { x: number; y: number; structure: string },
  course: Coord[],
  trigger: 'player' | 'season' | 'auto',
  customTitle?: string
): CityEvent {
  const attendance = Math.max(200, Math.min(6000, Math.round(civ.population * 30)));
  const venue = regattaVenueFor(start.structure);
  const ev = newRecord(ctx, 'regatta', { x: start.x, y: start.y, w: 1, h: 1, structure: venue }, ctx.totalTicks, attendance, clamp(attendance / 6000, 0.05, 1), civ.id);
  ev.id += (SPECTACLE_ID_SALT.regatta ?? 0) * 2 ** 40;
  // (a start with no harbor structure is titled "Harbor regatta on the bay" by `venueTitle`)
  if (customTitle) ev.title = customTitle;
  ev.course = course;
  ev.trigger = trigger;
  ev.winner = regattaWinnerIndex(ev.id);
  if (trigger !== 'player') ev.spectacleOnly = true;
  (ctx.events ??= []).push(ev);
  announce(ctx, ev);
  return ev;
}

/** Builds and registers a night drone show over a landmark. */
export function makeDroneShowEvent(
  ctx: WorldContext,
  civ: Civilization,
  anchor: { x: number; y: number; venue: StructureType },
  trigger: 'player' | 'season' | 'auto'
): CityEvent {
  const o = ctx.tiles[anchor.y]?.[anchor.x];
  const { w, h } = o ? getMultiTileSize(o) : { w: 1, h: 1 };
  const attendance = Math.max(300, Math.min(9000, Math.round(civ.population * 45)));
  const ev = newRecord(ctx, 'drone_show', { x: anchor.x, y: anchor.y, w, h, structure: anchor.venue }, ctx.totalTicks, attendance, clamp(attendance / 9000, 0.05, 1), civ.id);
  ev.id += (SPECTACLE_ID_SALT.drone_show ?? 0) * 2 ** 40;
  ev.trigger = trigger;
  if (trigger !== 'player') ev.spectacleOnly = true;
  (ctx.events ??= []).push(ev);
  announce(ctx, ev);
  return ev;
}

/**
 * Triggers a visible city celebration (street parade and/or harbor fireworks) — called on Era advances and seasonal
 * holidays. Respects the transient cap (`MAX_BIG_EVENTS + 1` for forced era celebrations) and stays deterministic.
 */
export function triggerCityCelebration(
  ctx: WorldContext,
  title: string,
  opts: { parade?: boolean; fireworks?: boolean; force?: boolean; spectacleOnly?: boolean } = { parade: true, fireworks: true }
): CityEvent[] {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) return [];
  const cap = opts.force ? MAX_BIG_EVENTS + 2 : MAX_BIG_EVENTS;
  const created: CityEvent[] = [];
  const rt = runtimeOf(ctx);

  if (opts.fireworks && activeBigCount(ctx) < cap) {
    const anchorInfo = findHarborAnchorInfo(ctx, civ);
    if (anchorInfo) {
      const fwTitle = title.toLowerCase().includes('firework') ? title : `${title} Harbor Fireworks`;
      const fw = makeHarborFireworks(ctx, civ, anchorInfo.tile, fwTitle, anchorInfo.isWaterfront);
      if (opts.spectacleOnly) fw.spectacleOnly = true;
      (rt.celebrationIds ??= new Set()).add(fw.id);
      created.push(fw);
    }
  }
  if (opts.parade && activeBigCount(ctx) < cap) {
    const scan = scanCivic(ctx);
    const seed = eventHash(ctx.totalTicks, scan.anchors.length, 43, 71);
    const candidates = scan.anchors.length > 0 ? scan.anchors : civ.capital && ctx.tiles[civ.capital.y]?.[civ.capital.x] ? [ctx.tiles[civ.capital.y][civ.capital.x]] : [];
    for (let k = 0; k < Math.min(4, candidates.length); k++) {
      const anchor = candidates[(seed + k) % candidates.length];
      const startRoad = roadBeside(ctx.tiles, civ.id, anchor);
      if (!startRoad) continue;
      const route = buildParadeRoute(ctx.tiles, civ.id, startRoad, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, seed + k);
      if (!route) continue;
      const pTitle = title.toLowerCase().includes('parade') ? title : `${title} Parade`;
      const parade = makeParade(ctx, civ, anchor, route, pTitle);
      if (opts.spectacleOnly) parade.spectacleOnly = true;
      created.push(parade);
      break;
    }
  }
  return created;
}

const SEASONAL_HOLIDAYS: Record<string, { title: string; parade: boolean; fireworks: boolean }> = {
  Spring: { title: 'Spring Cherry Blossom Parade', parade: true, fireworks: false },
  Summer: { title: 'Summer Regatta Harbor Fireworks', parade: false, fireworks: true },
  Autumn: { title: 'Autumn Harvest Parade', parade: true, fireworks: false },
  Winter: { title: 'Winter Solstice Harbor Fireworks', parade: false, fireworks: true },
};

export const EXHIBITION_THEME_LABELS: Record<ArtifactTheme, string> = {
  ancient_solar: 'Ancient Solar',
  sunken_maritime: 'Sunken Maritime',
  arcane_astral: 'Arcane Astral',
  imperial_civic: 'Imperial Civic',
};

function startExhibition(ctx: WorldContext, civ: Civilization, museums: Tile[]): CityEvent | null {
  if (museums.length === 0) return null;
  const events = ctx.events ?? [];
  const free = museums.filter((m) => !events.some((e) => e.kind === 'exhibition' && e.phase !== 'done' && e.x === m.x && e.y === m.y));
  if (free.length === 0) return null;
  const slots = civ.archaeology?.slots ?? [];
  const setFree = free.filter((m) =>
    slots.some((s) => s.x === m.x && s.y === m.y && s.setBonusActive && Boolean(s.activeThemeSet))
  );
  const pool = setFree.length > 0 ? setFree : free;
  const m = pool[eventHash(ctx.totalTicks, pool.length, 5, 7) % pool.length];
  return makeExhibition(ctx, civ, m);
}

function makeExhibition(ctx: WorldContext, civ: Civilization, m: Tile): CityEvent {
  const { w, h } = getMultiTileSize(m);
  const capacity = eventCapacity(m.structure);
  const activeSlot = civ.archaeology?.slots?.find(
    (s) => s.x === m.x && s.y === m.y && s.setBonusActive && Boolean(s.activeThemeSet)
  );
  const isBlockbuster = Boolean(activeSlot?.activeThemeSet);
  const rawAttendance = Math.round(civ.population * 10 * (isBlockbuster ? 1.6 : 1.0));
  const attendance = Math.max(60, Math.min(capacity, rawAttendance));
  const ev = newRecord(ctx, 'exhibition', { x: m.x, y: m.y, w, h, structure: m.structure }, ctx.totalTicks, attendance, clamp(attendance / capacity, 0.05, 1));
  if (isBlockbuster && activeSlot?.activeThemeSet) {
    ev.isBlockbuster = true;
    ev.exhibitionTheme = activeSlot.activeThemeSet;
    const themeLabel = EXHIBITION_THEME_LABELS[activeSlot.activeThemeSet];
    ev.title = `Blockbuster ${themeLabel} Exhibition at ${labelOf(m.structure)}`;
  }
  (ctx.events ??= []).push(ev);
  announce(ctx, ev);
  return ev;
}

/**
 * A game saved mid-parade keeps the route's `eventSurgeLoad` on its tiles (the parade itself is not saved), and tourism
 * only clears the tiles it set itself. On the first tick of a new tile grid (a loaded or restored game) every surge
 * load that no venue window or running parade owns is dropped. One map pass, once per grid.
 */
function sweepStaleSurgeLoads(ctx: WorldContext): void {
  const owned = new Set<number>();
  for (const p of paradeRoadLoads(ctx)) owned.add(p.y * MAP_SIZE + p.x);
  const windows: Array<[number, number, number, number]> = [];
  for (const c of ctx.civs) {
    for (const v of c.tourism?.activeEventSurges ?? []) windows.push([v.x - 5, v.y - 5, v.x + 8, v.y + 8]);
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.eventSurgeLoad === undefined) continue;
      if (owned.has(y * MAP_SIZE + x)) continue;
      let inWindow = false;
      for (let i = 0; i < windows.length; i++) {
        const w = windows[i];
        if (x >= w[0] && y >= w[1] && x <= w[2] && y <= w[3]) {
          inWindow = true;
          break;
        }
      }
      if (!inWindow) t.eventSurgeLoad = undefined;
    }
  }
}

/** Macro tick (1.35 s at 1x): schedule events, advance phases, apply load / crime effects, write the chronicle. */
export function stepEventsTick(ctx: WorldContext): void {
  const events = (ctx.events ??= []);
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) return;
  const rt = runtimeOf(ctx);
  if (rt.sweptGrid !== ctx.tiles) {
    rt.sweptGrid = ctx.tiles;
    sweepStaleSurgeLoads(ctx);
  }

  // 1) Venue events: rebuilt from the saved schedule in the tourism report.
  const entries = civ.tourism?.activeEventSurges ?? [];
  const seen = new Set<number>();
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e.eventPhase) continue;
    const vt = ctx.tiles[e.y]?.[e.x];
    if (!vt) continue;
    seen.add(eventId(e.eventStartTick ?? 0, e.x, e.y));
    refreshVenueEvent(ctx, civ, e, vt);
  }
  for (const ev of events.slice()) {
    if (ev.phase === 'done' || isTransientKind(ev.kind)) continue;
    if (seen.has(ev.id)) continue;
    // Its schedule entry is gone: it ran its course (egress is its last phase), or the venue was lost.
    finish(ctx, ev, ev.phase !== 'egress');
  }

  // 2) Parades, exhibitions, harbor fireworks, and visible rival festivals.
  for (const ev of events.slice()) {
    if (ev.phase === 'done') continue;
    if (ev.civId !== ctx.chosenCivId || isTransientKind(ev.kind)) {
      const venueGone = ev.kind === 'exhibition' && ctx.tiles[ev.y]?.[ev.x]?.structure !== ev.venue;
      if (venueGone) finish(ctx, ev, true);
      else advanceTransient(ctx, ev);
    }
  }
  // 3) Seasonal holiday festivals: queue on season turn and fire once a slot is free after HOLIDAY_MIN_GAP_TICKS.
  const curSeason = ctx.season;
  if (rt.lastSeason === undefined) {
    rt.lastSeason = curSeason;
  } else if (curSeason && rt.lastSeason !== curSeason) {
    rt.lastSeason = curSeason;
    rt.pendingHolidaySeason = curSeason;
    // Pride opens the Summer of a city with a gay bar, whenever the last parade was.
    rt.prideDone = false;
    if (prideDue(ctx, rt) && scanGayBars(ctx, civ.id).length > 0) rt.nextParadeTick = Math.min(rt.nextParadeTick, ctx.totalTicks);
  }
  if (
    rt.pendingHolidaySeason === curSeason &&
    ctx.totalTicks >= rt.nextHolidayTick &&
    civ.population >= 15 &&
    activeNonSpectacleBigCount(ctx) === 0 &&
    activeBigCount(ctx) < MAX_BIG_EVENTS
  ) {
    const holiday = SEASONAL_HOLIDAYS[curSeason];
    rt.pendingHolidaySeason = undefined;
    if (holiday) {
      const made = triggerCityCelebration(ctx, holiday.title, {
        parade: holiday.parade,
        fireworks: holiday.fireworks,
        spectacleOnly: true,
      });
      for (const m of made) (rt.celebrationIds ??= new Set()).add(m.id);
      if (made.length > 0) rt.nextHolidayTick = ctx.totalTicks + HOLIDAY_MIN_GAP_TICKS;
    }
  }

  // The summer regatta (one per pace year when the city has two marina berths).
  stepSpectacleSeasons(ctx, civ);

  const wantParade = ctx.totalTicks >= rt.nextParadeTick;
  const wantExhibit = ctx.totalTicks >= rt.nextExhibitionTick;
  if ((wantParade || wantExhibit) && ctx.totalTicks > 1) {
    // Check the cheap gates first; the full-map civic scan only runs when something can actually start.
    const paradeOk = wantParade && civ.population >= MIN_POP_FOR_PARADE && activeBigCount(ctx) < MAX_BIG_EVENTS;
    const exhibitOk = wantExhibit && civ.population >= MIN_POP_FOR_EXHIBITION;
    const scan = paradeOk || exhibitOk ? scanCivic(ctx) : { anchors: [], museums: [] };
    if (wantParade) {
      if (paradeOk) {
        // The first parade of the Summer in a city with a gay bar is its Pride parade.
        const bars = prideDue(ctx, rt) ? scanGayBars(ctx, civ.id) : [];
        const pride = bars.length > 0 ? startParade(ctx, civ, bars, true) : null;
        if (pride) {
          rt.prideDone = true;
          rt.lastPrideTick = ctx.totalTicks;
        }
        const made = pride ?? startParade(ctx, civ, scan.anchors);
        rt.nextParadeTick = ctx.totalTicks + (made ? PARADE_GAP_TICKS + (eventHash(ctx.totalTicks, 1, 2, 3) % 30) : 25);
      } else rt.nextParadeTick = ctx.totalTicks + 8;
    }
    if (wantExhibit) {
      if (exhibitOk) {
        const made = startExhibition(ctx, civ, scan.museums);
        rt.nextExhibitionTick = ctx.totalTicks + (made ? EXHIBITION_GAP_TICKS + (eventHash(ctx.totalTicks, 4, 5, 6) % 30) : 25);
      } else rt.nextExhibitionTick = ctx.totalTicks + 8;
    }
  }

  // 4) Visible rival city festivals & parades (zero unit-cap cost, zero crime spawns, deterministic hash).
  stepRivalEventsTick(ctx, rt);
}

function stepRivalEventsTick(ctx: WorldContext, rt: EventsRuntime): void {
  const events = (ctx.events ??= []);
  const nextMap = (rt.nextRivalEventTick ??= new Map<number, number>());
  let activeRival = events.filter((e) => e.civId !== ctx.chosenCivId && e.phase !== 'done').length;
  if (activeRival >= MAX_RIVAL_EVENTS) return;
  for (const rival of ctx.civs) {
    if (!rival.isAlive || rival.id === ctx.chosenCivId) continue;
    if (rival.population < RIVAL_FESTIVAL_MIN_POP) continue;
    if (events.some((e) => e.civId === rival.id && e.phase !== 'done')) continue;
    const wSeed = (ctx as { worldSeed?: number }).worldSeed ?? 1;
    let due = nextMap.get(rival.id);
    if (due === undefined) {
      due = ctx.totalTicks + 60 + (eventHash(wSeed, rival.id, ctx.totalTicks, 41) % 60);
      nextMap.set(rival.id, due);
    }
    if (ctx.totalTicks < due) continue;
    const seed = eventHash(wSeed, rival.id, ctx.totalTicks, 73);
    const { anchors } = scanCivic(ctx, rival.id);
    let spawned = false;
    if (anchors.length > 0) {
      const anchor = anchors[seed % anchors.length];
      const road = roadBeside(ctx.tiles, rival.id, anchor);
      const route = road
        ? buildParadeRoute(ctx.tiles, rival.id, { x: road.x, y: road.y }, RIVAL_PARADE_MIN_ROUTE, RIVAL_PARADE_MAX_ROUTE, seed)
        : null;
      if (road && route) {
        events.push({
          id: eventId(ctx.totalTicks, road.x, road.y),
          kind: 'parade',
          civId: rival.id,
          x: road.x,
          y: road.y,
          w: 1,
          h: 1,
          venue: anchor.structure,
          title: `${rival.name} ${ctx.season} Festival Parade`,
          startedAtTick: ctx.totalTicks,
          phase: 'arriving',
          phaseTicksLeft: ARRIVE_TICKS,
          phaseTicksTotal: ARRIVE_TICKS,
          phaseProgress: 0,
          fill: clamp(0.45 + (seed % 40) / 100, 0.45, 0.85),
          attendance: Math.min(6000, Math.max(400, Math.round(rival.population * 28))),
          route,
          issues: [],
          trigger: 'auto',
          spectacleOnly: true,
        });
        spawned = true;
      }
    }
    if (!spawned && rival.capital) {
      const ct = ctx.tiles[rival.capital.y]?.[rival.capital.x];
      if (ct && ct.ownerCivId === rival.id) {
        events.push({
          id: eventId(ctx.totalTicks, ct.x, ct.y),
          kind: 'concert',
          civId: rival.id,
          x: ct.x,
          y: ct.y,
          w: 1,
          h: 1,
          venue: ct.structure,
          title: `${rival.name} ${ctx.season} Civic Festival`,
          startedAtTick: ctx.totalTicks,
          phase: 'arriving',
          phaseTicksLeft: ARRIVE_TICKS,
          phaseTicksTotal: ARRIVE_TICKS,
          phaseProgress: 0,
          fill: 0.6,
          attendance: Math.min(4000, Math.max(300, Math.round(rival.population * 20))),
          issues: [],
          trigger: 'auto',
          spectacleOnly: true,
        });
        spawned = true;
      }
    }
    nextMap.set(
      rival.id,
      ctx.totalTicks + (spawned ? RIVAL_EVENT_GAP_TICKS + (seed % 40) : 24)
    );
    if (spawned) {
      activeRival++;
      if (activeRival >= MAX_RIVAL_EVENTS) return;
    }
  }
}

/** Per frame: counts down finished events and drops them once the renderer has faded them out. */
export function stepEventsRealtime(ctx: WorldContext, dt: number): void {
  const events = ctx.events;
  if (!events || events.length === 0) return;
  let drop = false;
  for (const ev of events) {
    if (ev.phase !== 'done') continue;
    ev.doneSec = (ev.doneSec ?? 0) + dt;
    if (ev.doneSec >= EVENT_DONE_LINGER_SEC) drop = true;
  }
  if (drop) ctx.events = events.filter((ev) => ev.phase !== 'done' || (ev.doneSec ?? 0) < EVENT_DONE_LINGER_SEC);
}

// ---------------------------------------------------------------------------------------------------------------------
// Debug / tests
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Starts an event right now (for the debug handle and tests). For a venue kind the tile must be a sports or music
 * venue of the chosen civ (the event is written into its saved schedule); `parade` needs a road tile (the route
 * starts there); `exhibition` needs a museum. Returns the event record, or null when it cannot start there.
 */
export function startCityEvent(ctx: WorldContext, kind: CityEventKind, t: Tile, civId = ctx.chosenCivId): CityEvent | null {
  const civ = ctx.getCiv(civId);
  if (!civ) return null;
  const events = (ctx.events ??= []);
  if (kind === 'parade') {
    const route = buildParadeRoute(ctx.tiles, civ.id, { x: t.x, y: t.y }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, eventHash(ctx.totalTicks, t.x, t.y, 2));
    if (!route) return null;
    const ev = makeParade(ctx, civ, t, route);
    if (civ.id !== ctx.chosenCivId) {
      ev.title = `${civ.name} ${ctx.season} Festival Parade`;
      ev.issues = [];
      ev.trigger = 'auto';
      ev.spectacleOnly = true;
    }
    return ev;
  }
  if (kind === 'exhibition') {
    if (!isMuseumVenue(t.structure)) return null;
    const o = t.multiTileOrigin ? (ctx.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t) : t;
    return makeExhibition(ctx, civ, o);
  }
  if (kind === 'harbor_fireworks') {
    const o = t.multiTileOrigin ? (ctx.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t) : t;
    return makeHarborFireworks(ctx, civ, o);
  }
  const o = t.multiTileOrigin ? (ctx.tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x] ?? t) : t;
  if (!isEventVenue(o.structure) || o.ownerCivId !== civ.id) return null;
  const tourism = civ.tourism;
  if (!tourism) return null;
  let entry = tourism.activeEventSurges.find((e) => e.x === o.x && e.y === o.y);
  if (!entry) {
    entry = { x: o.x, y: o.y, structure: o.structure, phase: 'idle', ticksRemaining: 1, roadSurgeLoad: 0, transitRidershipBoost: 0 };
    tourism.activeEventSurges.push(entry);
  }
  const { w, h } = getMultiTileSize(o);
  const access = assessVenueAccess(ctx, civ.id, o.structure, o.x, o.y, w, h);
  const { attendance, fill } = planAttendance(civ, o.structure, ctx.totalTicks, o.x, o.y, access.transit);
  entry.eventKind = kind;
  entry.eventPhase = 'announced';
  entry.eventPhaseLen = ANNOUNCE_TICKS;
  entry.eventStartTick = ctx.totalTicks;
  entry.eventAttendance = attendance;
  entry.eventFill = fill;
  entry.ticksRemaining = ANNOUNCE_TICKS;
  entry.phase = 'idle';
  refreshVenueEvent(ctx, civ, entry, o);
  return events.find((e) => e.id === eventId(ctx.totalTicks, o.x, o.y)) ?? null;
}

/** The event (if any) that is not over at a venue or parade start tile, for the inspector. */
export function eventAtTile(ctx: Pick<WorldContext, 'events'>, x: number, y: number): CityEvent | undefined {
  return (ctx.events ?? []).find((e) => e.phase !== 'done' && x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h);
}
