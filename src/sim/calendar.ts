/**
 * Calendar pacing (docs/features/calendar-pacing.md).
 *
 * The game runs two clocks off the same macro tick (`stepWorldTick`, 1.35 s at 1x):
 *
 *  - The **pace clock** (`paceYear` / `paceMonth` / `paceMonthTick`) is the gameplay year, the year number players
 *    see. One pace year is `paceYearTicks` ticks: PACE_YEAR_TICKS = 96 in production (8 ticks a pace month, ~2.16 min
 *    at 1x), 12 in scenarios (SCENARIO_PACE_YEAR_TICKS) and in the test suite (src/test/vitestSetup.ts). Rules
 *    written in years (raid gates, deal cooldowns, building age, scenario deadlines, "N years of war") read it.
 *    Real-time cadences (history samples every HISTORY_SAMPLE_TICKS, growth, construction, AI loops) count ticks and
 *    never read it.
 *  - The **season cycle** (`year` / `month` / `season` / `calendarTick`) moves one cycle every `yearLengthTicks`
 *    ticks. It drives everything seasonal: season visuals and weather, seasonal power / water demand, harvest and
 *    growth multipliers. The default cycle is 2664 ticks, about 1 hour at 1x (a season every ~15 minutes). Its own
 *    cycle count (`year`) is internal: it is never shown as a date.
 *
 * The HUD, City Hall charts, chronicle and news all show the date the same way: the pace year with the current
 * season beside it (`formatGameDate`, "Year 42 · ❄️ Winter").
 *
 * Everything here is integer tick maths, so the simulation stays deterministic.
 */
import type { Season } from '../types.ts';

/**
 * Ticks per cycle of the Classic season preset: one month per tick, as the calendar was before calendar pacing (and
 * the smallest allowed season cycle). Not the pace year: that is `paceYearTicks` (PACE_YEAR_TICKS in production).
 */
export const CLASSIC_YEAR_TICKS = 12;

/**
 * Production pace (gameplay) year: 96 ticks, so a pace month is 8 ticks and a year ~2.16 min at 1x. A multiple of 12,
 * so every pace month has the same length.
 */
export const PACE_YEAR_TICKS = 96;

/**
 * Pace year of every scenario world: 12 ticks, as before the pace year was lengthened, so scenario deadlines and
 * medals (written in pace years) keep their real-time length and difficulty.
 */
export const SCENARIO_PACE_YEAR_TICKS = 12;

/**
 * City Hall history sample cadence, in ticks (~16 s at 1x). Real time, not the pace year: the chart keeps the same
 * density whatever the pace year length.
 */
export const HISTORY_SAMPLE_TICKS = 12;
/** Years of City Chronicle trend data kept (one row per pace year, see WorldState.recordYearLedger). */
export const YEAR_LEDGER_MAX = 40;

/** Real seconds per macro tick at 1x speed (main.ts `tickDuration`). Only used to describe durations to players. */
export const MACRO_TICK_SECONDS_1X = 1.35;

export type YearLengthPresetId = 'classic' | 'min30' | 'hr1' | 'hr2' | 'hr3';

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
  { id: 'hr1', label: '1 h', ticks: 2664, summary: 'A season every ~15 minutes (default).' },
  { id: 'hr2', label: '2 h', ticks: 5328, summary: 'A season every ~30 minutes.' },
  { id: 'hr3', label: '3 h', ticks: 7992, summary: 'A season every ~45 minutes.' },
];

/**
 * Default season cycle for new games, the showcase and saves from before this setting: 2664 ticks, about 1 hour at
 * 1x (a multiple of 12, so every calendar month is 222 ticks and a season lasts 666 ticks, ~15 minutes).
 */
export const DEFAULT_YEAR_LENGTH_TICKS = 2664;

/**
 * Calendar defaults shared by every world.
 *
 * - `paceYearTicks`: the pace (gameplay) year of every non-scenario world, PACE_YEAR_TICKS (96) in production. Not a
 *   player setting and not saved: scenario worlds always get SCENARIO_PACE_YEAR_TICKS instead. src/test/vitestSetup.ts
 *   sets it to 12 so the existing suite, written against 12-tick years, runs unchanged; tests of the real default set
 *   it back.
 * - `yearLengthTicks`: the season cycle given to worlds built without one (new games, the showcase, saves from before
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
export const CALENDAR_DEFAULTS: { paceYearTicks: number; yearLengthTicks: number; playerYearLengthTicks: number | null } = {
  paceYearTicks: PACE_YEAR_TICKS,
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

const MIN_PACE_YEAR_TICKS = 12;
const MAX_PACE_YEAR_TICKS = 12 * 100;

/** A pace year length: a whole multiple of 12 in [12, 1200] (so pace months are whole ticks); junk becomes `fallback`. */
export function normalizePaceYearTicks(v: unknown, fallback: number = PACE_YEAR_TICKS): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const n = Math.round(v / 12) * 12;
  return Math.max(MIN_PACE_YEAR_TICKS, Math.min(MAX_PACE_YEAR_TICKS, n));
}

/** The pace clock as stored on a world (WorldContext). */
export interface PaceClock {
  paceYear: number;
  paceMonth: number;
  paceMonthTick: number;
  paceYearTicks: number;
}

/** Ticks in one pace month (1 on a 12-tick pace year, 8 in production). */
export function paceMonthTicks(paceYearTicks: number): number {
  return Math.max(1, Math.floor(paceYearTicks / 12));
}

/** Ticks since the start of the current pace year (0..paceYearTicks-1). */
export function paceTicksIntoYear(ctx: PaceClock): number {
  return (ctx.paceMonth - 1) * paceMonthTicks(ctx.paceYearTicks) + ctx.paceMonthTick;
}

/** Ticks until the pace clock reaches the start of `targetPaceYear` (0 when it already has). */
export function ticksUntilPaceYear(ctx: PaceClock, targetPaceYear: number): number {
  return Math.max(0, (targetPaceYear - ctx.paceYear) * ctx.paceYearTicks - paceTicksIntoYear(ctx));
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

/** Season icons, as on the HUD season pill. */
export const SEASON_ICONS: Record<Season, string> = { Spring: '🌸', Summer: '☀️', Autumn: '🍂', Winter: '❄️' };

/**
 * "Year 42 · ❄️ Winter": the one date format, used by the HUD, City Hall charts and the Calendar Pace panel. The year
 * is always the pace (gameplay) year; the season comes from the season cycle.
 */
export function formatGameDate(paceYear: number, season: Season): string {
  return `Year ${paceYear} · ${SEASON_ICONS[season] ?? ''} ${season}`;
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

/**
 * A tick span in calendar words for a year of `yearLengthTicks`: "3 years", "5 months", "under a month". Pass the
 * world's `paceYearTicks` so the words agree with the year shown on the HUD.
 */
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
