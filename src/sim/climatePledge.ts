/**
 * What a Climate Accord asks for. Each side promises to bring its own net carbon down from where it stood when the
 * accord was signed: by {@link CLIMATE_ACCORD.firstCut} after the first span, then a little more every span. A small
 * city is never asked to go below its allowance, so signing early leaves room to grow.
 *
 * Every promise lives on the promising side's own standing (`civ.diplomacyStandings[other.id]`), counted in ticks.
 * This file only reads and shapes those fields; who offers, refuses, warns and ends an accord is in
 * `climateDiplomacy.ts`, and how a computer-run city makes its cuts is in `aiClimateWorks.ts`.
 */
import type { BilateralStanding, Civilization, WorldContext } from '../types.ts';

export const CLIMATE_ACCORD = {
  /** Ticks before the first cut is due, and between the later steps (one production pace year). */
  spanTicks: 96,
  firstCut: 0.3,
  cutPerSpan: 0.1,
  maxCut: 0.5,
  /** Net carbon any city may make under an accord, plus one more for every `popPerAllowance` residents. */
  allowance: 3,
  popPerAllowance: 4000,
  /** A side is behind only when it is this far over its limit, so a single new workshop is not a breach. */
  slackFrac: 0.1,
  slackFlat: 0.5,
  /** Ticks between the one warning and the end of the accord. */
  warningTicks: 48,
  /** Ticks a broken promise is held against the city that broke it. */
  brokenMemoryTicks: 96,
  /** What a broken promise costs: trust, and ticks before either side may sign with the other again. */
  brokenTrust: -12,
  brokenCooldownTicks: 48,
} as const;

type Standing = BilateralStanding | undefined;

/** The saved per-side climate numbers of a standing. Everything that rebuilds a standing must keep these. */
const CLIMATE_TICK_FIELDS = [
  'climateAccordSinceTick',
  'climateAccordWarnedTick',
  'climateAccordBrokenTick',
  'climateOfferTick',
  'carbonTariffAnswerTick',
] as const;

const ACCORD_ONLY_FIELDS: ReadonlySet<string> = new Set(['climateAccordSinceTick', 'climateAccordWarnedTick']);

/** The climate fields of `prev` that a rebuilt standing keeps; the promise itself goes when the accord does. */
export function carryClimateFields(prev: BilateralStanding, accordActive: boolean): Partial<BilateralStanding> {
  const out: Partial<BilateralStanding> = {};
  for (const key of CLIMATE_TICK_FIELDS) {
    const v = prev[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (!accordActive && ACCORD_ONLY_FIELDS.has(key)) continue;
    out[key] = Math.max(0, Math.floor(v));
  }
  const base = prev.climateAccordBaseline;
  if (accordActive && typeof base === 'number' && Number.isFinite(base)) out.climateAccordBaseline = base;
  return out;
}

/** Copies a loaded standing with its climate numbers checked; anything that is not a number is left out. */
export function sanitizeClimateFields(st: BilateralStanding): BilateralStanding {
  const out: BilateralStanding = { ...st };
  for (const key of CLIMATE_TICK_FIELDS) delete out[key];
  delete out.climateAccordBaseline;
  return Object.assign(out, carryClimateFields(st, Boolean(st.climateAccordActive)));
}

/** A realm's net carbon per tick as last measured (0 before the first measurement). */
export function realmNetCarbon(ctx: Pick<WorldContext, 'seaLevelReport'>, civId: number): number {
  const net = ctx.seaLevelReport?.byCiv?.[civId]?.netCarbonPerTick;
  return typeof net === 'number' && Number.isFinite(net) ? net : 0;
}

/** The net carbon a city of this size may always make under an accord. */
export function climateAllowance(population: number): number {
  const pop = Number.isFinite(population) ? Math.max(0, population) : 0;
  return CLIMATE_ACCORD.allowance + pop / CLIMATE_ACCORD.popPerAllowance;
}

/** The share of the starting carbon to be cut once `ticksIn` ticks have passed (the first step also covers the wait before it). */
export function accordCutAt(ticksIn: number): number {
  const spans = Math.floor(Math.max(0, ticksIn) / CLIMATE_ACCORD.spanTicks);
  const cut = CLIMATE_ACCORD.firstCut + CLIMATE_ACCORD.cutPerSpan * Math.max(0, spans - 1);
  return Math.min(CLIMATE_ACCORD.maxCut, cut);
}

/** The most net carbon a side may make `ticksIn` ticks after it signed at `baseline`. */
export function accordLimit(baseline: number, population: number, ticksIn: number): number {
  const base = Number.isFinite(baseline) ? baseline : 0;
  return Number(Math.max(climateAllowance(population), base * (1 - accordCutAt(ticksIn))).toFixed(1));
}

export type PledgeState =
  /** Within its limit. */
  | 'kept'
  /** Over the limit, but the first cut is not due yet. */
  | 'cutting'
  /** Over the limit after the due date; the warning comes next. */
  | 'behind'
  /** Warned: the accord ends unless it gets back under the limit in time. */
  | 'warned';

export interface PledgeStatus {
  state: PledgeState;
  net: number;
  limit: number;
  /** Ticks until the first cut is due ('cutting') or until the accord ends ('warned'); 0 otherwise. */
  ticksLeft: number;
}

/** How `civ` is doing on its promise to the realm that `standing` is about. */
export function pledgeStatus(
  ctx: Pick<WorldContext, 'seaLevelReport' | 'totalTicks'>,
  civ: Pick<Civilization, 'id' | 'population'>,
  standing: Standing
): PledgeStatus | null {
  if (!standing?.climateAccordActive) return null;
  const now = ctx.totalTicks ?? 0;
  const net = realmNetCarbon(ctx, civ.id);
  const ticksIn = Math.max(0, now - (standing.climateAccordSinceTick ?? now));
  const limit = accordLimit(standing.climateAccordBaseline ?? net, civ.population, ticksIn);
  if (standing.climateAccordWarnedTick !== undefined && net > limit) {
    const left = Math.max(0, standing.climateAccordWarnedTick + CLIMATE_ACCORD.warningTicks - now);
    return { state: 'warned', net, limit, ticksLeft: left };
  }
  if (net <= limit) return { state: 'kept', net, limit, ticksLeft: 0 };
  if (ticksIn < CLIMATE_ACCORD.spanTicks) {
    return { state: 'cutting', net, limit, ticksLeft: CLIMATE_ACCORD.spanTicks - ticksIn };
  }
  const over = net > limit * (1 + CLIMATE_ACCORD.slackFrac) + CLIMATE_ACCORD.slackFlat;
  return { state: over ? 'behind' : 'kept', net, limit, ticksLeft: 0 };
}

/** Walking out of an accord now breaks the promise: the city is over its limit with the first cut already due. */
export function leavingBreaksPromise(status: PledgeStatus | null): boolean {
  return status?.state === 'behind' || status?.state === 'warned';
}

/** What signing does to each city's smoke today. The 15% cut comes once, however many accords a city is in. */
export function accordSmokeWords(
  me: Pick<Civilization, 'diplomacyStandings'>,
  rival: Pick<Civilization, 'name' | 'diplomacyStandings'>
): string {
  const mine = hasClimatePledge(me);
  const theirs = hasClimatePledge(rival);
  if (mine && theirs) return 'Both cities already have the 15% smoke cut from another accord, so it adds no further cut';
  if (mine) return `Signing cuts ${rival.name}'s smoke by 15% at once (your city already has that cut from another accord)`;
  if (theirs) return `Signing cuts your city's smoke by 15% at once (${rival.name} already has that cut from another accord)`;
  return 'Signing cuts smoke on both sides by 15% at once';
}

/** True while `civ` has promised anyone to cut its carbon. */
export function hasClimatePledge(civ: Pick<Civilization, 'diplomacyStandings'>): boolean {
  const standings = civ.diplomacyStandings;
  if (!standings) return false;
  for (const key in standings) if (standings[key]?.climateAccordActive) return true;
  return false;
}

/** True while this side's broken promise is still remembered by the realm that `standing` is about. */
export function brokePromiseLately(standing: Standing, now: number): boolean {
  const at = standing?.climateAccordBrokenTick;
  return typeof at === 'number' && now >= at && now - at < CLIMATE_ACCORD.brokenMemoryTicks;
}
