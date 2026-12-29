/**
 * Happiness and wants: how content citizens are, and what they are asking the mayor to build.
 *
 * Nine needs, each scored 0..100 from things the sim already measures, then blended by weight into one mood score:
 *
 *   Safety, Health, Jobs, Homes & rent, Commute & traffic, Clean air & quiet, Green space  - from the city report
 *   Culture (museums, opera, library)  and  Entertainment & sport (stadium, arena, amphitheater, nightlife)
 *       - from the venues themselves: how many people each venue can serve against the population, counted only for
 *         the households inside its reach (full strength close by, half strength out to the edge).
 *
 * Live city events (`ctx.events`, sim/events.ts) add temporary effects: a well-run event that is arriving or live
 * lifts Entertainment for households within EVENT_REACH tiles; an event with problems drags Commute (traffic,
 * transit), Clean air & quiet (noise, litter) or Safety (crime, medical, fire risk) for the same households.
 *
 * Effects on the sim are small and safe: the mood nudges residential demand by at most +/-8 points (civAi.ts,
 * computeDetailedRciDemand) and residential lot desirability by at most +/-5 (desirability.ts). Nothing is saved:
 * the report is derived each tick and cached per tick.
 */
import type { CityEvent, Civilization, WorldContext } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import { getLatestCitySystemsReport, type CitySystemsReport } from './citySystems.ts';
import {
  getVenueSites,
  housingAround,
  invalidateDesirabilityCache,
  noteCivTone,
  type VenueSite,
} from './desirability.ts';
import { venueClassOf } from './venueTypes.ts';
// [feat-aviation]
import { aviationNoisePenalty } from './aviation.ts';
import { correctionsHappinessPenalty } from './corrections.ts';
// [/feat-aviation]
// [feat-district-identity]
import { applyDistrictIdentityMood } from './districtIdentity.ts';
import { emergentTraitEffects } from './emergentTraits.ts';
// [/feat-district-identity]
// [feat-budget-emergency]
import { applyBudgetToNeeds } from './budget.ts';
// [/feat-budget-emergency]
// [feat-war-economy]
import { STRAIN_MAX_MOOD_PENALTY, billsMoodPenalty } from './runningCosts.ts';
import { wearinessHappinessPenalty } from './war/warWeariness.ts';
import { warMemorialMoodBonus } from './war/warMemorial.ts';
// [/feat-war-economy]
import { deathcareHappinessPenalty } from './deathcare.ts';
import { homelessnessHappinessPenalty } from './homelessness.ts';
import { getActiveSpectacleEffects } from './spectacles.ts';

export type NeedId =
  | 'safety'
  | 'health'
  | 'jobs'
  | 'homes'
  | 'commute'
  | 'air'
  | 'green'
  | 'culture'
  | 'fun'
  // [feat-war-economy] only present while war weariness costs happiness (sim/war/warWeariness.ts)
  | 'peace'
  // only present while unpaid city bills cost happiness (sim/runningCosts.ts)
  | 'bills';

export interface HappinessNeed {
  id: NeedId;
  label: string;
  /** 0..100, higher is happier. */
  score: number;
  weight: number;
  /** What the numbers say, in plain words. */
  detail: string;
  /** What to build or change, and where. */
  fix: string;
  /** A good place to look or build, when one can be named (for the "Show on map" button). */
  x?: number;
  y?: number;
}

export type MoodId = 'ecstatic' | 'happy' | 'content' | 'uneasy' | 'unhappy' | 'furious';

export interface HappinessReport {
  civId: number;
  tick: number;
  /** 0..100 overall mood. */
  score: number;
  mood: MoodId;
  moodLabel: string;
  face: string;
  needs: HappinessNeed[];
  /** The unmet needs hurting the mood most (at most three, each below GOOD_SCORE, and unpaid bills however small). */
  topWants: HappinessNeed[];
  /** Needs that are going well (at least GOOD_SCORE), best first. */
  happy: HappinessNeed[];
  /** Live events currently moving the needs, in plain words. */
  eventNotes: string[];
}

/** A need at or above this is "going well". */
export const GOOD_SCORE = 70;
/** Households this close to an event's venue feel its crowds (tiles, Chebyshev). */
export const EVENT_REACH = 12;
/** Share of a city's households that must be reached for a venue need to be fully met. */
export const VENUE_COVERAGE_TARGET = 0.6;
/** Largest swing the mood gives the residential demand term. */
export const MOOD_DEMAND_SWING = 8;

const WEIGHTS: Record<NeedId, number> = {
  safety: 1.2,
  health: 1.2,
  jobs: 1.3,
  homes: 1.2,
  commute: 1.0,
  air: 1.0,
  green: 0.8,
  culture: 0.7,
  fun: 0.8,
  peace: 1.2,
  bills: 1.2,
};

const LABELS: Record<NeedId, string> = {
  safety: 'Safety',
  health: 'Health',
  jobs: 'Jobs',
  homes: 'Homes & rent',
  commute: 'Commute & traffic',
  air: 'Clean air & quiet',
  green: 'Green space',
  culture: 'Culture',
  fun: 'Entertainment & sport',
  peace: 'Peace',
  bills: 'City bills',
};

interface VenueKind {
  need: 'culture' | 'fun';
  /** People one venue can serve at level 1. */
  capacity: number;
  /** Reach in tiles: full strength within half of it, half strength out to it. */
  radius: number;
  name: string;
}

/** Looked up by plain string so venues another agent is still adding (arena, art museum...) need no type change. */
const VENUE_KINDS: Readonly<Record<string, VenueKind>> = {
  stadium: { need: 'fun', capacity: 4000, radius: 22, name: 'stadium' },
  arena: { need: 'fun', capacity: 3000, radius: 20, name: 'arena' },
  amphitheater: { need: 'fun', capacity: 900, radius: 14, name: 'amphitheater' },
  nightclub: { need: 'fun', capacity: 450, radius: 11, name: 'nightclub' },
  cabaret_theater: { need: 'fun', capacity: 500, radius: 11, name: 'cabaret theater' },
  neon_casino: { need: 'fun', capacity: 900, radius: 14, name: 'casino' },
  jazz_club: { need: 'fun', capacity: 350, radius: 10, name: 'jazz club' },
  izakaya_alley: { need: 'fun', capacity: 400, radius: 10, name: 'izakaya alley' },
  rooftop_bar: { need: 'fun', capacity: 300, radius: 10, name: 'rooftop bar' },
  karaoke_tower: { need: 'fun', capacity: 450, radius: 11, name: 'karaoke tower' },
  night_market: { need: 'fun', capacity: 600, radius: 12, name: 'night market' },
  pool_hall: { need: 'fun', capacity: 250, radius: 9, name: 'pool hall' },
  card_room: { need: 'fun', capacity: 300, radius: 10, name: 'card room' },
  gay_bar: { need: 'fun', capacity: 350, radius: 11, name: 'gay bar' },
  cathedral: { need: 'culture', capacity: 1000, radius: 14, name: 'cathedral' },
  university: { need: 'culture', capacity: 1200, radius: 16, name: 'university' },
  opera_house: { need: 'culture', capacity: 1800, radius: 18, name: 'opera house' },
  museum: { need: 'culture', capacity: 1500, radius: 18, name: 'museum' },
  art_museum: { need: 'culture', capacity: 1500, radius: 18, name: 'art museum' },
  natural_history_museum: { need: 'culture', capacity: 1700, radius: 18, name: 'natural history museum' },
  library: { need: 'culture', capacity: 1100, radius: 14, name: 'library' },
  campsite: { need: 'fun', capacity: 600, radius: 14, name: 'campground' },
  naturist_camp: { need: 'fun', capacity: 450, radius: 14, name: 'naturist campground' },
  beach_resort: { need: 'fun', capacity: 1600, radius: 18, name: 'beach resort' },
  zoo: { need: 'culture', capacity: 1800, radius: 18, name: 'city zoo' },
  theme_park_gate: { need: 'fun', capacity: 2400, radius: 20, name: 'theme park' },
  roller_coaster: { need: 'fun', capacity: 2200, radius: 18, name: 'roller coaster' },
  ferris_wheel: { need: 'fun', capacity: 1800, radius: 18, name: 'ferris wheel' },
  water_park: { need: 'fun', capacity: 2000, radius: 18, name: 'water park' },
  theme_plaza: { need: 'fun', capacity: 900, radius: 14, name: 'carousel plaza' },
  taproom: { need: 'fun', capacity: 320, radius: 10, name: 'taproom' },
  cocktail_bar: { need: 'fun', capacity: 320, radius: 10, name: 'cocktail lounge' },
  bistro: { need: 'fun', capacity: 240, radius: 9, name: 'bistro' },
  cinema: { need: 'fun', capacity: 520, radius: 12, name: 'cinema multiplex' },
  aquatics_center: { need: 'fun', capacity: 1250, radius: 16, name: 'aquatics center' },
  public_bathhouse: { need: 'fun', capacity: 480, radius: 11, name: 'public bathhouse' },
  botanical_conservatory: { need: 'culture', capacity: 1100, radius: 15, name: 'botanical conservatory' },
  ski_resort: { need: 'fun', capacity: 1600, radius: 18, name: 'alpine ski resort' },
  thermal_spa: { need: 'fun', capacity: 900, radius: 14, name: 'thermal hot springs' },
  hilltop_observatory: { need: 'culture', capacity: 1100, radius: 16, name: 'observatory & planetarium' },
  convention_center: { need: 'culture', capacity: 1800, radius: 18, name: 'convention & expo center' },
};

function venueKindOf(structure: string): VenueKind | null {
  const known = VENUE_KINDS[structure];
  if (known) return known;
  const cls = venueClassOf(structure);
  if (cls === 'sports') return { need: 'fun', capacity: 2500, radius: 18, name: structure.replace(/_/g, ' ') };
  if (cls === 'music') return { need: 'fun', capacity: 1200, radius: 15, name: structure.replace(/_/g, ' ') };
  if (cls === 'museum') return { need: 'culture', capacity: 1500, radius: 16, name: structure.replace(/_/g, ' ') };
  return null;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? lo : v > 0 ? hi : lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function round(v: number): number {
  return Math.round(v);
}

// ---------------------------------------------------------------------------------------------------------------
// Cache: one report per civ per tick (and per set of live events), derived, never saved.

interface CacheEntry {
  tick: number;
  eventsSig: string;
  epoch: number;
  report: HappinessReport;
}
const CACHE = new WeakMap<WorldContext, Map<number, CacheEntry>>();

function eventsSignature(
  events: readonly CityEvent[] | undefined,
  afterglows: Civilization['spectacleAfterglows']
): string {
  let sig = '';
  if (Array.isArray(events)) {
    for (const e of events) {
      if (!e) continue;
      sig += `${e.id}:${e.phase}:${e.issues?.length ?? 0}:${Math.round((e.fill ?? 0) * 10)};`;
    }
  }
  if (Array.isArray(afterglows)) {
    for (const ag of afterglows) {
      if (!ag || ag.remainingTicks <= 0) continue;
      sig += `ag:${ag.kind}:${ag.remainingTicks};`;
    }
  }
  return sig;
}

/** Forget cached happiness (and the venue grids it reads). For tests that edit the map or events within one tick. */
export function invalidateHappinessCache(): void {
  invalidateDesirabilityCache();
  // WeakMap entries cannot be listed; bump the epoch so every cached entry is treated as stale.
  epoch++;
}
let epoch = 0;

/** The last report computed for `civId` (this tick or earlier), without computing anything. */
export function getCachedHappiness(ctx: WorldContext, civId: number | null): HappinessReport | undefined {
  if (civId === null) return undefined;
  return CACHE.get(ctx)?.get(civId)?.report;
}

// ---------------------------------------------------------------------------------------------------------------
// Venues

/** People of a city within reach of a venue: full strength within half the radius, half strength to the edge. */
function peopleInReach(ctx: WorldContext, v: VenueSite, radius: number, occupancy: number): number {
  const cx = Math.floor(v.x + v.w / 2);
  const cy = Math.floor(v.y + v.h / 2);
  const inner = Math.max(1, Math.floor(radius / 2));
  const nearHousing = housingAround(ctx, cx, cy, inner);
  const allHousing = housingAround(ctx, cx, cy, radius);
  return (nearHousing + 0.5 * Math.max(0, allHousing - nearHousing)) * occupancy;
}

interface VenueSummary {
  /** Share (0..1) of the population the venues can serve, capacity and reach together. */
  coverage: number;
  count: number;
  names: string[];
  /** The venue nearest the middle of town, for the "Show on map" link. */
  anchor?: { x: number; y: number };
}

function summariseVenues(
  ctx: WorldContext,
  civ: Civilization,
  need: 'culture' | 'fun',
  venues: readonly VenueSite[]
): VenueSummary {
  const pop = Math.max(1, civ.population);
  const occupancy = civ.housingCap > 0 ? civ.population / civ.housingCap : 1;
  let served = 0;
  let count = 0;
  const names: string[] = [];
  let anchor: { x: number; y: number } | undefined;
  for (const v of venues) {
    if (v.civId !== civ.id) continue;
    const kind = venueKindOf(v.structure);
    if (!kind || kind.need !== need) continue;
    const cap = kind.capacity * (1 + 0.25 * (Math.max(1, v.level) - 1));
    served += Math.min(cap, peopleInReach(ctx, v, kind.radius, occupancy));
    count++;
    if (!names.includes(kind.name)) names.push(kind.name);
    anchor ??= { x: v.x, y: v.y };
  }
  return { coverage: clamp(served / pop, 0, 1), count, names, anchor };
}

/** The city block with the most households that are least served by `reach` of the given venue sites. */
function neediestSpot(
  ctx: WorldContext,
  civ: Civilization,
  venues: readonly VenueSite[],
  need: 'culture' | 'fun' | null
): { x: number; y: number } | undefined {
  const BLOCK = 16;
  let best: { x: number; y: number } | undefined;
  let bestScore = 0;
  for (let by = BLOCK / 2; by < MAP_SIZE; by += BLOCK) {
    for (let bx = BLOCK / 2; bx < MAP_SIZE; bx += BLOCK) {
      const homes = housingAround(ctx, bx, by, BLOCK / 2);
      if (homes <= 0) continue;
      let covered = 0;
      if (need) {
        for (const v of venues) {
          if (v.civId !== civ.id) continue;
          const kind = venueKindOf(v.structure);
          if (!kind || kind.need !== need) continue;
          const d = Math.max(Math.abs(v.x - bx), Math.abs(v.y - by));
          if (d <= kind.radius) covered = Math.max(covered, d <= kind.radius / 2 ? 1 : 0.5);
        }
      }
      const score = homes * (1 - covered);
      if (score > bestScore) {
        bestScore = score;
        best = { x: bx, y: by };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// Events

interface EventEffects {
  funBonus: number;
  commutePenalty: number;
  airPenalty: number;
  safetyPenalty: number;
  notes: string[];
  at?: { x: number; y: number };
}

function eventEffects(ctx: WorldContext, civ: Civilization): EventEffects {
  const out: EventEffects = { funBonus: 0, commutePenalty: 0, airPenalty: 0, safetyPenalty: 0, notes: [] };
  const events = ctx.events;
  if (Array.isArray(events) && events.length > 0) {
    const totalHousing = Math.max(1, housingAround(ctx, MAP_SIZE >> 1, MAP_SIZE >> 1, MAP_SIZE));
    for (const e of events) {
      if (!e || e.spectacleOnly || (e.civId !== undefined && e.civId !== civ.id)) continue;
      const running = e.phase === 'arriving' || e.phase === 'live';
      const egress = e.phase === 'egress';
      if (!running && !egress) continue;
      const cx = Math.floor(e.x + (e.w ?? 1) / 2);
      const cy = Math.floor(e.y + (e.h ?? 1) / 2);
      // Share of the city's households within reach, so a stadium in a quiet corner moves the mood less than one in
      // the middle of town.
      let reachShare = clamp(housingAround(ctx, cx, cy, EVENT_REACH) / totalHousing, 0, 1);
      if (e.kind === 'harbor_fireworks' || e.kind === 'parade' || e.kind === 'regatta' || e.kind === 'drone_show') {
        // City-wide spectacles lift spirits across the metropolis, not just immediately beside the dock/route.
        reachShare = Math.max(reachShare, 0.75);
      }
      const issues = Array.isArray(e.issues) ? e.issues : [];
      let worst = 0;
      for (const issue of issues) {
        const sev = clamp(issue.severity ?? 0, 0, 100) / 100;
        worst = Math.max(worst, sev);
        const pts = 40 * sev * (0.25 + 0.75 * reachShare);
        if (issue.kind === 'traffic' || issue.kind === 'transit') out.commutePenalty += pts;
        else if (issue.kind === 'noise' || issue.kind === 'litter') out.airPenalty += pts;
        else out.safetyPenalty += pts;
      }
      if (running) {
        const wellRun = worst >= 0.6 ? 0.4 : 1;
        const crowd = 0.5 + 0.5 * clamp(e.fill ?? 0.5, 0, 1);
        out.funBonus += 40 * wellRun * crowd * (0.25 + 0.75 * reachShare);
        out.notes.push(
          issues.length > 0
            ? `${e.title ?? 'An event'} is on, but it is causing trouble nearby`
            : `${e.title ?? 'An event'} is on and spirits are high nearby`
        );
      } else if (issues.length > 0) {
        out.notes.push(`${e.title ?? 'An event'} is letting out and the streets nearby are jammed`);
      }
      out.at ??= { x: cx, y: cy };
    }
  }
  out.funBonus = Math.min(45, out.funBonus);
  out.commutePenalty = Math.min(45, out.commutePenalty);
  out.airPenalty = Math.min(45, out.airPenalty);
  out.safetyPenalty = Math.min(45, out.safetyPenalty);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Needs

function moodOf(score: number): { mood: MoodId; label: string; face: string } {
  if (score >= 85) return { mood: 'ecstatic', label: 'Delighted', face: '😄' };
  if (score >= 70) return { mood: 'happy', label: 'Happy', face: '🙂' };
  if (score >= 55) return { mood: 'content', label: 'Getting by', face: '😐' };
  if (score >= 40) return { mood: 'uneasy', label: 'Uneasy', face: '🙁' };
  if (score >= 25) return { mood: 'unhappy', label: 'Unhappy', face: '😠' };
  return { mood: 'furious', label: 'Furious', face: '🤬' };
}

function need(id: NeedId, score: number, detail: string, fix: string): HappinessNeed {
  return { id, label: LABELS[id], score: round(clamp(score, 0, 100)), weight: WEIGHTS[id], detail, fix };
}

// [feat-war-economy]
/** The "Peace" need: 100 with no weariness, 0 at the full 20-point penalty. Not part of the weighted blend. */
function peaceNeed(weariness: number, penalty: number): HappinessNeed {
  const w = round(clamp(weariness, 0, 100));
  return need(
    'peace',
    100 - penalty * 5,
    `People are tired of war. War weariness is ${w} of 100, costing ${penalty} mood point${penalty === 1 ? '' : 's'}.`,
    'Accept the next peace offer, or end the war. Once at peace a War Memorial helps people recover twice as fast.'
  );
}
// [/feat-war-economy]

/** The "City bills" need: 100 when paid, 0 at the full penalty. Not part of the weighted blend. */
function billsNeed(penalty: number, payingAgain: boolean): HappinessNeed {
  return need(
    'bills',
    100 - (penalty * 100) / STRAIN_MAX_MOOD_PENALTY,
    `${payingAgain ? 'The city is paying its bills again, but people remember the missed ones' : 'The city cannot pay its bills'}, costing ${penalty} mood point${penalty === 1 ? '' : 's'}.`,
    payingAgain
      ? 'Keep the gold rate above zero and this fades within a few months.'
      : 'Raise taxes, cut service funding, switch off ordinances or build more shops and factories until the gold rate is above zero.'
  );
}

function baseNeeds(civ: Civilization, sys: CitySystemsReport | undefined, fx: EventEffects): HappinessNeed[] {
  const crime = sys?.avgCrime ?? 15;
  const servicePct = sys?.servicePct ?? 60;
  const corrPenalty = correctionsHappinessPenalty(civ);
  const safety = need(
    'safety',
    0.75 * (100 - crime * 1.6) + 0.25 * servicePct - fx.safetyPenalty - corrPenalty,
    `Crime is ${crime >= 30 ? 'high' : crime >= 15 ? 'noticeable' : 'low'} and ${servicePct}% of buildings have service cover.${
      fx.safetyPenalty > 1 ? ' A crowded event is adding to it.' : ''
    }${corrPenalty > 0 ? ' Overcrowded jails are increasing repeat crime.' : ''}`,
    corrPenalty > 0
      ? 'Build a Prison or Rehab Center to ease jail overcrowding, alongside Police Stations.'
      : 'Build Police Stations in the busiest and most crowded blocks, and keep fire and clinic cover close behind.'
  );

  const demo = sys?.demographics ?? civ.demographics;
  const hospital = demo?.hospitalAccessPct ?? 50;
  const deathPenalty = deathcareHappinessPenalty(civ);
  const health = need(
    'health',
    0.6 * civ.health + 0.4 * hospital - deathPenalty,
    `Citizens are ${civ.health >= 70 ? 'healthy' : civ.health >= 45 ? 'in fair health' : 'unwell'} and ${round(hospital)}% live near a hospital.${
      deathPenalty > 0 ? ' Uncollected deceased are hurting public health.' : ''
    }`,
    deathPenalty > 0
      ? 'Build a Cemetery or Crematorium to handle burials and dispatches, alongside Hospitals.'
      : 'Build Hospitals near the biggest housing areas, clean up smog, and keep food and water supplied.'
  );

  const pct = sys?.employmentPct ?? 100;
  const unemployed = pct > 100 ? 1 - 100 / pct : 0;
  const jobScore = pct > 100 ? 100 - unemployed * 220 : 100 - (100 - pct) * 0.25;
  const jobs = need(
    'jobs',
    jobScore,
    pct > 100
      ? `About ${round(unemployed * 100)}% of workers cannot find a job.`
      : pct >= 95
        ? 'There is a job for nearly everyone.'
        : `Plenty of jobs, with ${round(100 - pct)}% of positions unfilled.`,
    pct > 100
      ? 'Zone Commercial and Industrial land close to homes so workers have somewhere to go.'
      : 'Build more Residential, or schools and transit, so workers can fill the open jobs.'
  );

  const occupancy = civ.housingCap > 0 ? civ.population / civ.housingCap : civ.population > 0 ? 1.2 : 0.5;
  const rent = Math.max(0, (sys?.avgLandValue ?? 45) - 70) * 0.5;
  const homelessPenalty = homelessnessHappinessPenalty(civ);
  const homeScore = (occupancy > 0.9 ? 100 - (occupancy - 0.9) * 400 - rent : 90 - rent) - homelessPenalty;
  const homes = need(
    'homes',
    homeScore,
    occupancy >= 1
      ? `Housing is full (${civ.population} people, room for ${civ.housingCap}).${homelessPenalty > 0 ? ` ${civ.homelessCount ?? 0} residents lack affordable housing.` : ''}`
      : `${round(occupancy * 100)}% of homes are occupied.${rent > 3 ? ' Rents are climbing.' : ''}${homelessPenalty > 0 ? ` ${civ.homelessCount ?? 0} residents are unhoused.` : ''}`,
    homelessPenalty > 0
      ? 'Build a Homeless Shelter, zone more Residential, lower residential tax, or enable Inclusionary Zoning in a district.'
      : 'Zone more Residential, and let dense blocks grow taller with transit and services so more people fit.'
  );

  const traffic = sys?.avgTraffic ?? 20;
  const roads = Math.max(1, sys?.roadTiles ?? 1);
  const jammed = (sys?.congestedRoads ?? 0) / roads;
  const transit = sys?.transitPct ?? 30;
  const commute = need(
    'commute',
    100 - Math.max(0, traffic - 35) * 1.1 - jammed * 120 + transit * 0.1 - fx.commutePenalty,
    `Roads are ${traffic >= 60 ? 'jammed' : traffic >= 40 ? 'busy' : 'flowing'} (${traffic}% load) and ${transit}% of buildings have transit.${
      fx.commutePenalty > 1 ? ' An event is clogging the streets nearby.' : ''
    }`,
    'Add bus, metro or tram lines through the busy corridors, and widen or add parallel roads where traffic is red.'
  );

  const pollution = sys?.avgPollution ?? 5;
  const waste = sys?.avgWaste ?? 0;
  const runwayNoise = aviationNoisePenalty(civ); // [feat-aviation] homes next to runways (max 6 points)
  const air = need(
    'air',
    100 - pollution * 1.4 - waste * 0.25 - fx.airPenalty - runwayNoise,
    `Smog is ${pollution >= 40 ? 'heavy' : pollution >= 15 ? 'noticeable' : 'low'}.${
      fx.airPenalty > 1 ? ' Event crowds are adding noise and litter.' : ''
    }${runwayNoise >= 1 ? ' Homes next to a runway complain about aircraft noise.' : ''}`,
    'Move factories away from homes, add trees and parks, and cover trash with disposal sites.'
  );

  const parks = demo?.parkAccessPct ?? 50;
  const green = need(
    'green',
    parks,
    `${round(parks)}% of homes are close to a park.`,
    'Put Parks and Botanical Biodomes within a short walk of housing.'
  );
  return [safety, health, jobs, homes, commute, air, green];
}

function venueNeed(
  id: 'culture' | 'fun',
  civ: Civilization,
  s: VenueSummary,
  bonus: number,
  spot: { x: number; y: number } | undefined,
  eventAt: { x: number; y: number } | undefined
): HappinessNeed {
  const smallTown = clamp(70 - civ.population * 0.5, 0, 55);
  const base = clamp((s.coverage / VENUE_COVERAGE_TARGET) * 100, 0, 100);
  const score = Math.max(smallTown, base) + bonus;
  const what =
    id === 'culture'
      ? 'museums, an opera house, a library or a university'
      : 'a stadium, arena, amphitheater or nightlife venues';
  const detail =
    s.count === 0
      ? `No ${what.split(',')[0].replace(/^a |^an /, '')}s serve the city yet.`
      : `${s.count} ${id === 'culture' ? 'cultural venue' : 'entertainment venue'}${s.count === 1 ? '' : 's'} (${s.names.join(', ')}) reach about ${round(s.coverage * 100)}% of residents.${
          bonus > 1 ? ' A live event is lifting spirits right now.' : ''
        }`;
  const fix =
    s.coverage >= VENUE_COVERAGE_TARGET
      ? `Good coverage. More ${what} would help newer neighbourhoods.`
      : `Build ${what} close to the biggest housing areas${spot ? ` (try around ${spot.x}, ${spot.y})` : ''}. Each venue serves a limited number of people within its reach.`;
  const n = need(id, score, detail, fix);
  const at = spot ?? s.anchor ?? eventAt;
  if (at) {
    n.x = at.x;
    n.y = at.y;
  }
  return n;
}

/** A civ's car-free streets: how much they add to walkability and to street life. */
interface PlazaTally {
  walk: number;
  fun: number;
}

/** Every civ's plaza tally from one pass over the map (each civ's sums are still added up in row-major order). */
function tallyPlazas(ctx: WorldContext): Map<number, PlazaTally> {
  const byCiv = new Map<number, PlazaTally>();
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.structure !== 'pedestrian_street' || !(t.buildProgress >= 80) || t.ownerCivId === null) continue;
      let tally = byCiv.get(t.ownerCivId);
      if (!tally) byCiv.set(t.ownerCivId, (tally = { walk: 0, fun: 0 }));
      tally.walk += t.plazaStyle === 'cafe_promenade' ? 1.5 : 1.0;
      if (t.plazaStyle === 'night_market_street') tally.fun += 1.5;
      else if (t.plazaStyle === 'cafe_promenade') tally.fun += 0.8;
    }
  }
  return byCiv;
}

/**
 * The happiness report for `civ`: overall mood, every need, the top unmet wants and what is going well. Cached per
 * tick (and re-computed when live events change). Safe with missing city reports and with `ctx.events` unset.
 */
export function computeHappiness(
  ctx: WorldContext,
  civ: Civilization,
  sysOpt?: CitySystemsReport,
  /** Lets a caller rating several civs share one map pass; only called if this civ's report is not cached. */
  plazasOf: (ctx: WorldContext) => Map<number, PlazaTally> = tallyPlazas
): HappinessReport {
  const tick = typeof ctx.totalTicks === 'number' ? ctx.totalTicks : Number.NaN;
  const eventsSig = eventsSignature(ctx.events, civ.spectacleAfterglows);
  let perCiv = CACHE.get(ctx);
  if (!perCiv) CACHE.set(ctx, (perCiv = new Map()));
  const hit = perCiv.get(civ.id);
  if (hit && hit.tick === tick && hit.eventsSig === eventsSig && hit.epoch === epoch) return hit.report;

  const sys = sysOpt ?? getLatestCitySystemsReport(ctx, civ.id);
  const fx = eventEffects(ctx, civ);
  const venues = getVenueSites(ctx);
  const isChosen = civ.id === ctx.chosenCivId;
  const needs = baseNeeds(civ, sys, fx);
  // [feat-budget-emergency]
  applyBudgetToNeeds(civ, needs); // tax schedule and funding sliders (sim/budget.ts); no-op without either
  // [/feat-budget-emergency]

  const culture = summariseVenues(ctx, civ, 'culture', venues);
  const fun = summariseVenues(ctx, civ, 'fun', venues);
  const cultureSpot = isChosen && culture.coverage < VENUE_COVERAGE_TARGET ? neediestSpot(ctx, civ, venues, 'culture') : undefined;
  const funSpot = isChosen && fun.coverage < VENUE_COVERAGE_TARGET ? neediestSpot(ctx, civ, venues, 'fun') : undefined;
  needs.push(venueNeed('culture', civ, culture, 0, cultureSpot, undefined));
  needs.push(venueNeed('fun', civ, fun, fx.funBonus, funSpot, fx.at));
  applyDistrictIdentityMood(ctx, civ, needs); // [feat-district-identity]
  const distReps = civ.neighborhoodReport?.districtReports;
  if (distReps && distReps.length > 0) {
    // Deduplicate emergent traits by ID across wards (keeping strongest instance) so small wards don't infinitely stack citywide mood.
    const uniqueTraits = new Map<string, NonNullable<typeof distReps[number]['emergentTraits']>[number]>();
    for (const dr of distReps) {
      for (const tr of dr.emergentTraits ?? []) {
        const prev = uniqueTraits.get(tr.id);
        if (!prev || tr.strength > prev.strength) uniqueTraits.set(tr.id, tr);
      }
    }
    const fxTrait = emergentTraitEffects([...uniqueTraits.values()]);
    const cultureBoost = Math.max(-8, Math.min(10, fxTrait.cultureMood));
    const funBoost = Math.max(-8, Math.min(10, fxTrait.funMood));
    const airShift = Math.max(-6, Math.min(4, fxTrait.airMood));
    if (cultureBoost !== 0 || funBoost !== 0 || airShift !== 0) {
      for (const n of needs) {
        const delta =
          n.id === 'culture' ? cultureBoost : n.id === 'fun' ? funBoost : n.id === 'air' ? airShift : 0;
        if (delta !== 0) n.score = Math.round(Math.max(0, Math.min(100, n.score + delta)));
      }
    }
  }

  // Car-free pedestrian plazas & night market streets boost walkability (green) & lively street fun
  const plazas = plazasOf(ctx).get(civ.id);
  const plazaWalkScore = plazas?.walk ?? 0;
  const nightMarketFun = plazas?.fun ?? 0;
  // [feat-living-waterfronts] nature reserves lift Green space, beaches / boardwalks / marinas lift Entertainment
  const reserveWellbeing = civ.natureReserve?.wellbeing ?? 0;
  const waterfrontWellbeing = civ.waterfront?.wellbeing ?? 0;
  if (reserveWellbeing > 0) {
    const greenNeed = needs.find((n) => n.id === 'green');
    if (greenNeed) greenNeed.score = round(clamp(greenNeed.score + Math.min(8, reserveWellbeing), 0, 100));
  }
  if (waterfrontWellbeing > 0) {
    const funNeed = needs.find((n) => n.id === 'fun');
    if (funNeed) funNeed.score = round(clamp(funNeed.score + Math.min(8, waterfrontWellbeing), 0, 100));
  }
  // [/feat-living-waterfronts]
  if (plazaWalkScore > 0) {
    const greenNeed = needs.find((n) => n.id === 'green');
    if (greenNeed) greenNeed.score = round(clamp(greenNeed.score + Math.min(8, plazaWalkScore), 0, 100));
    const funNeed = needs.find((n) => n.id === 'fun');
    if (funNeed && nightMarketFun > 0) {
      funNeed.score = round(clamp(funNeed.score + Math.min(8, nightMarketFun), 0, 100));
    }
  }

  if (isChosen) {
    // Name a spot for the other wants too: the busiest housing area is where any of them lands first.
    let generic: { x: number; y: number } | undefined;
    for (const n of needs) {
      if (n.x !== undefined || n.score >= GOOD_SCORE || n.id === 'bills') continue; // money has no spot on the map
      generic ??= neediestSpot(ctx, civ, venues, null) ?? (civ.capital ? { x: civ.capital.x, y: civ.capital.y } : undefined);
      if (generic) {
        n.x = generic.x;
        n.y = generic.y;
      }
    }
  }

  let wsum = 0;
  let total = 0;
  for (const n of needs) {
    wsum += n.weight;
    total += n.weight * n.score;
  }
  // [feat-war-economy] War weariness takes up to 20 points straight off the mood, and shows as a "Peace" want. It is
  // added after the blend (and kept out of it) so the penalty is exactly round(weariness * 0.2) points. Old saves and
  // civs with no war economy, or with weariness too low to cost a point, get no Peace need at all.
  const warPenalty = civ.warEconomy ? wearinessHappinessPenalty(civ.warEconomy.weariness) : 0;
  if (warPenalty > 0) needs.push(peaceNeed(civ.warEconomy!.weariness, warPenalty));
  // Unpaid bills work the same way: straight off the mood, shown as their own want.
  const billPenalty = billsMoodPenalty(civ.cityBills);
  if (billPenalty > 0) needs.push(billsNeed(billPenalty, civ.gold >= 1));
  // [/feat-war-economy]
  const memorialBonus = warMemorialMoodBonus(ctx, civ); // 0..WAR_MEMORIAL_HAPPINESS, homes near a War Memorial
  // Use afterglowHappinessBonus here because active non-spectacleOnly events already contribute via eventEffects().funBonus
  const spectacleMoodBonus = Math.min(10, getActiveSpectacleEffects(ctx, civ).afterglowHappinessBonus);
  const score = round(clamp((wsum > 0 ? total / wsum : 50) - warPenalty - billPenalty + memorialBonus + spectacleMoodBonus, 0, 100));
  const m = moodOf(score);
  const topWants = needs
    .filter((n) => n.score < GOOD_SCORE || n.id === 'bills')
    .sort((a, b) => b.weight * (100 - b.score) - a.weight * (100 - a.score))
    .slice(0, 3);
  const happy = needs.filter((n) => n.score >= GOOD_SCORE && n.id !== 'bills').sort((a, b) => b.score - a.score);
  const report: HappinessReport = {
    civId: civ.id,
    tick,
    score,
    mood: m.mood,
    moodLabel: m.label,
    face: m.face,
    needs,
    topWants,
    happy,
    eventNotes: fx.notes,
  };
  perCiv.set(civ.id, { tick, eventsSig, epoch, report });
  return report;
}

/**
 * Macro-tick hook (engine.ts): refresh every living civ's mood and tell the zoning code about it. One report per
 * civ, derived from the city report of this tick; the car-free streets are tallied once for all civs.
 */
export function stepHappinessTick(ctx: WorldContext): void {
  let tallies: Map<number, PlazaTally> | undefined;
  const plazasOf = (): Map<number, PlazaTally> => (tallies ??= tallyPlazas(ctx));
  for (const civ of ctx.civs) {
    if (!civ.isAlive) continue;
    const sys = getLatestCitySystemsReport(ctx, civ.id);
    const report = computeHappiness(ctx, civ, sys, plazasOf);
    noteCivTone(ctx, civ.id, report.score, sys?.avgTraffic ?? 0);
  }
}

/** The mood (0..100) the sim last saw for a civ, 55 when none has been computed yet. */
export function moodOfCiv(ctx: WorldContext, civId: number): number {
  return getCachedHappiness(ctx, civId)?.score ?? 55;
}
