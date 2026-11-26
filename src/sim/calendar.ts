/**
 * Calendar pacing (docs/features/calendar-pacing.md).
 *
 * The game runs two clocks off the same macro tick (`stepWorldTick`, 1.35 s at 1x):
 *
 *  - The **pace clock** (`paceYear` / `paceMonth`) moves one "month" every tick and one "year" every
 *    CLASSIC_YEAR_TICKS = 12 ticks, exactly like the old calendar did. Gameplay written in years (raid gates,
 *    deal cooldowns, scenario deadlines, history samples, id stamps) reads this clock, so balance and pacing are
 *    the same as before the calendar was slowed down.
 *  - The **visible calendar** (`year` / `month` / `season`) moves one year every `yearLengthTicks` ticks. It
 *    drives everything seasonal: season visuals and weather, seasonal power / water demand, harvest and growth
 *    multipliers, and the HUD date. The default year is 5328 ticks, about 2 hours at 1x (a season every ~30 minutes).
 *
 * Everything here is integer tick maths, so the simulation stays deterministic.
 */
import type { Season } from '../types.ts';

/** Ticks per year on the pace clock: the old calendar, kept for every gameplay gate written in years. */
export const CLASSIC_YEAR_TICKS = 12;

/** Real seconds per macro tick at 1x speed (main.ts `tickDuration`). Only used to describe durations to players. */
export const MACRO_TICK_SECONDS_1X = 1.35;

export type YearLengthPresetId = 'classic' | 'min30' | 'min90' | 'hr2' | 'hr3';

export interface YearLengthPreset {
  id: YearLengthPresetId;
  /** Button label. */
  label: string;
  /** Macro ticks per calendar year (a multiple of 12, so every month is the same length). */
  ticks: number;
  summary: string;
}

/** Player presets, shortest first. Tick counts are multiples of 12; minutes are at 1x speed. */
export const YEAR_LENGTH_PRESETS: readonly YearLengthPreset[] = [
  { id: 'classic', label: 'Classic (16 s)', ticks: 12, summary: 'One month per tick: a year flies by in 16 seconds.' },
  { id: 'min30', label: '30 min', ticks: 1332, summary: 'A season every ~7.5 minutes.' },
  { id: 'min90', label: '90 min', ticks: 3996, summary: 'A season every ~22 minutes.' },
  { id: 'hr2', label: '2 h', ticks: 5328, summary: 'A season every ~30 minutes (default).' },
  { id: 'hr3', label: '3 h', ticks: 7992, summary: 'A season every ~45 minutes.' },
];

/**
 * Default calendar year for new games, the showcase and saves from before this setting: 5328 ticks, about 2 hours at
 * 1x (a multiple of 12, so every month is 444 ticks and a season lasts ~30 minutes).
 */
export const DEFAULT_YEAR_LENGTH_TICKS = 5328;

/**
 * Calendar defaults shared by every world.
 *
 * - `yearLengthTicks`: the year length given to worlds built without one (new games, the showcase, saves from before
 *   the setting). Production never changes it. src/test/vitestSetup.ts sets it to CLASSIC_YEAR_TICKS so the existing
 *   suite, written against the one-month-per-tick calendar, runs exactly as before; tests of the real default set it
 *   back.
 * - `playerYearLengthTicks`: the year length the player picked in World → Calendar Pace, or null if they never
 *   picked one. **The player's choice wins over the save's**: when it is set, every ordinary world the player gets
 *   (new games, the showcase, browser saves, imported saves, old saves) runs on it. It is a preference like the
 *   renderer choice, but it **does change gameplay**: season drives power and water demand, harvest and growth, so a
 *   longer year makes each season's effects last longer. Scenarios are the exception: they always run on the Classic
 *   12-tick year (`SCENARIO_YEAR_LENGTH_TICKS`) and ignore this setting, so their balance and medals never depend on
 *   it. Loaded from localStorage when this module loads (`YEAR_LENGTH_PREFERENCE_KEY`, accepted only when it matches
 *   a preset); vitestSetup resets it to null so tests never see a stored choice.
 */
export const CALENDAR_DEFAULTS: { yearLengthTicks: number; playerYearLengthTicks: number | null } = {
  yearLengthTicks: DEFAULT_YEAR_LENGTH_TICKS,
  playerYearLengthTicks: null,
};

/**
 * Year length of every scenario world: the Classic 12-tick year, so seasons cycle exactly as they did before calendar
 * pacing and a scenario's outcome never depends on the player's Calendar Pace setting.
 */
export const SCENARIO_YEAR_LENGTH_TICKS = CLASSIC_YEAR_TICKS;

/** localStorage key holding the player's Calendar Pace choice (a tick count). */
export const YEAR_LENGTH_PREFERENCE_KEY = 'isometropolis.calendarYearLengthTicks';

function storage(): Storage | null {
  try {
    // Only in a browser page: Node (vitest) has an experimental global localStorage that warns when touched.
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Read the stored Calendar Pace choice into `CALENDAR_DEFAULTS.playerYearLengthTicks` (null when none is stored). */
export function loadYearLengthPreference(): number | null {
  let v: number | null = null;
  try {
    const raw = storage()?.getItem(YEAR_LENGTH_PREFERENCE_KEY);
    if (raw) {
      // Only a preset counts: junk ("13", "1e3", "0x10", "999999") is ignored and the key removed.
      const n = Number(raw);
      if (Number.isFinite(n) && presetForYearLength(n)) v = n;
      else storage()?.removeItem(YEAR_LENGTH_PREFERENCE_KEY);
    }
  } catch {
    v = null;
  }
  CALENDAR_DEFAULTS.playerYearLengthTicks = v;
  return v;
}

/** Remember the player's Calendar Pace choice for this session and future ones (null forgets it). */
export function setYearLengthPreference(ticks: number | null): void {
  const v = ticks === null ? null : normalizeYearLengthTicks(ticks);
  CALENDAR_DEFAULTS.playerYearLengthTicks = v;
  try {
    const st = storage();
    if (v === null) st?.removeItem(YEAR_LENGTH_PREFERENCE_KEY);
    else st?.setItem(YEAR_LENGTH_PREFERENCE_KEY, String(v));
  } catch {
    // Private mode or blocked storage: the choice still holds for this session.
  }
}

const MIN_YEAR_LENGTH_TICKS = CLASSIC_YEAR_TICKS;
const MAX_YEAR_LENGTH_TICKS = 12 * 10_000;

/** A whole number of ticks in [12, 120000]; anything else (missing, NaN, junk) becomes `fallback`. */
export function normalizeYearLengthTicks(v: unknown, fallback: number = DEFAULT_YEAR_LENGTH_TICKS): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(MIN_YEAR_LENGTH_TICKS, Math.min(MAX_YEAR_LENGTH_TICKS, Math.round(v)));
}

export function presetForYearLength(ticks: number): YearLengthPreset | undefined {
  return YEAR_LENGTH_PRESETS.find((p) => p.ticks === ticks);
}

/** Ticks until the pace clock reaches the start of `targetPaceYear` (0 when it already has). */
export function ticksUntilPaceYear(ctx: { paceYear: number; paceMonth: number }, targetPaceYear: number): number {
  return Math.max(0, (targetPaceYear - ctx.paceYear) * CLASSIC_YEAR_TICKS - (ctx.paceMonth - 1));
}

/** Calendar month 1..12 for a tick offset within the year. */
export function monthForCalendarTick(calendarTick: number, yearLengthTicks: number): number {
  const m = Math.floor((calendarTick * 12) / yearLengthTicks);
  return Math.max(1, Math.min(12, m + 1));
}

/** First tick offset of a month (1..12) within the year. */
export function calendarTickForMonthStart(month: number, yearLengthTicks: number): number {
  const m = Math.max(1, Math.min(12, Math.floor(month) || 1));
  return Math.ceil(((m - 1) * yearLengthTicks) / 12);
}

/**
 * The same point of the year on a year of another length. Rounds down, so it never crosses into the next month
 * (and therefore never into the next season); when the lengths are not both multiples of 12 it is also clamped into
 * the month it started in.
 */
export function rescaleCalendarTick(calendarTick: number, fromLength: number, toLength: number): number {
  const ct = Math.max(0, Math.min(fromLength - 1, Math.floor(calendarTick)));
  const month = monthForCalendarTick(ct, fromLength);
  const lo = calendarTickForMonthStart(month, toLength);
  const hi = month >= 12 ? toLength - 1 : calendarTickForMonthStart(month + 1, toLength) - 1;
  const scaled = Math.floor((ct * toLength) / fromLength);
  return Math.max(lo, Math.min(Math.max(lo, hi), scaled));
}

export function seasonForMonth(m: number): Season {
  if (m <= 3) return 'Spring';
  if (m <= 6) return 'Summer';
  if (m <= 9) return 'Autumn';
  return 'Winter';
}

/** 0..1 through the calendar year (0 = first day of Spring). */
export function yearFraction(calendarTick: number, yearLengthTicks: number): number {
  return Math.max(0, Math.min(1, calendarTick / yearLengthTicks));
}

/** 0..1 through the current season. */
export function seasonProgress(calendarTick: number, yearLengthTicks: number): number {
  const q = yearFraction(calendarTick, yearLengthTicks) * 4;
  return Math.max(0, Math.min(1, q - Math.floor(q)));
}

const SEASON_PHASE = ['Early', 'Mid', 'Late'] as const;

/** "Yr 3 · Early Spring": the HUD date and chart labels. */
export function formatCalendarDate(year: number, month: number): string {
  const m = Math.max(1, Math.min(12, Math.floor(month) || 1));
  return `Yr ${year} · ${SEASON_PHASE[(m - 1) % 3]} ${seasonForMonth(m)}`;
}

/** A tick count as real time at 1x speed: "45 s", "2 min 40 s", "1 h 05 min". */
export function formatTicksAsRealTime(ticks: number): string {
  const totalSec = Math.max(0, Math.round(Math.max(0, ticks) * MACRO_TICK_SECONDS_1X));
  if (totalSec < 60) return `${totalSec} s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) {
    const s = totalSec % 60;
    return s > 0 ? `${totalMin} min ${String(s).padStart(2, '0')} s` : `${totalMin} min`;
  }
  const h = Math.floor(totalMin / 60);
  return `${h} h ${String(totalMin % 60).padStart(2, '0')} min`;
}

/** A tick span in calendar words for this world's year length: "3 years", "5 months", "under a month". */
export function describeCalendarSpan(ticks: number, yearLengthTicks: number): string {
  const months = (Math.max(0, ticks) * 12) / Math.max(1, yearLengthTicks);
  if (months < 1) return 'under a month';
  if (months < 12) {
    const m = Math.floor(months);
    return `${m} month${m === 1 ? '' : 's'}`;
  }
  const y = Math.max(1, Math.round(months / 12));
  return `${y} year${y === 1 ? '' : 's'}`;
}

loadYearLengthPreference();
