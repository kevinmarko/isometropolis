/**
 * Calendar pacing (docs/features/calendar-pacing.md): a slow season cycle (~1 h by default) on top of a pace
 * (gameplay) clock of 96 ticks a year, the year players see, that every rule written in years reads.
 *
 * The vitest setup file gives worlds the classic 12-tick season cycle and a 12-tick pace year so the older suites
 * run as before; the tests here that need the real defaults put CALENDAR_DEFAULTS back for their duration.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CALENDAR_DEFAULTS,
  CLASSIC_YEAR_TICKS,
  DEFAULT_YEAR_LENGTH_TICKS,
  MACRO_TICK_SECONDS_1X,
  PACE_YEAR_TICKS,
  SCENARIO_PACE_YEAR_TICKS,
  YEAR_LENGTH_PRESETS,
  calendarTickForMonthStart,
  describeCalendarSpan,
  formatGameDate,
  formatTicksAsRealTime,
  loadYearLengthPreference,
  monthForCalendarTick,
  normalizePaceYearTicks,
  normalizeYearLengthTicks,
  paceMonthTicks,
  paceTicksIntoYear,
  rescaleCalendarTick,
  seasonForMonth,
  seasonProgress,
  setYearLengthPreference,
  ticksUntilPaceYear,
} from '../sim/calendar.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateWorldTension, stepScoutAndTensionTick } from '../sim/worldTension.ts';
import { scenarioTicksLeft } from '../sim/scenarios.ts';
import { seasonLook, seasonLookAt } from '../render3d/fx/weather3d.ts';
import type { WorldSnapshot } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

const realSetupDefault = CALENDAR_DEFAULTS.yearLengthTicks;
const realSetupPace = CALENDAR_DEFAULTS.paceYearTicks;
/** Both production defaults: the ~1 h season cycle and the 96-tick pace year. */
function useProductionDefaults(): void {
  CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
  CALENDAR_DEFAULTS.paceYearTicks = PACE_YEAR_TICKS;
}
function restoreTestDefaults(): void {
  CALENDAR_DEFAULTS.yearLengthTicks = realSetupDefault;
  CALENDAR_DEFAULTS.paceYearTicks = realSetupPace;
}

/** One shared base map; each test restores a fresh copy from its snapshot (building a world is the slow part). */
let baseSnap: WorldSnapshot | null = null;
function freshWorld(): WorldState {
  if (!baseSnap) {
    const base = new WorldState('living_pantheon', 2026);
    baseSnap = base.toSnapshot();
  }
  const w = new WorldState('living_pantheon', 2026, true);
  w.restoreFromSnapshot(JSON.parse(JSON.stringify(baseSnap)) as WorldSnapshot, true);
  for (const c of w.civs) c.autoBuild = false;
  return w;
}

/** An old save: the snapshot as written before calendar pacing (no pacing fields). */
function stripPacingFields(snap: WorldSnapshot): WorldSnapshot {
  const old = { ...snap };
  delete old.yearLengthTicks;
  delete old.calendarTick;
  delete old.paceYear;
  delete old.paceMonth;
  delete old.paceMonthTick;
  return old;
}

describe('calendar maths', () => {
  it('the default season cycle is ~1 hour at 1x (a season every ~15 minutes) and every preset is a whole number of months', () => {
    expect(DEFAULT_YEAR_LENGTH_TICKS).toBe(2664);
    const minutes = (DEFAULT_YEAR_LENGTH_TICKS * MACRO_TICK_SECONDS_1X) / 60;
    expect(minutes).toBeGreaterThan(59);
    expect(minutes).toBeLessThan(61);
    expect(minutes / 4).toBeGreaterThan(14.5);
    expect(minutes / 4).toBeLessThan(15.5);
    for (const p of YEAR_LENGTH_PRESETS) expect(p.ticks % 12).toBe(0);
    expect(YEAR_LENGTH_PRESETS.map((p) => p.id)).toEqual(['classic', 'min30', 'hr1', 'hr2', 'hr3']);
    const hr1 = YEAR_LENGTH_PRESETS.find((p) => p.id === 'hr1');
    expect(hr1).toEqual({ id: 'hr1', label: '1 h', ticks: DEFAULT_YEAR_LENGTH_TICKS, summary: 'A season every ~15 minutes (default).' });
    expect(YEAR_LENGTH_PRESETS.filter((p) => p.summary.includes('default'))).toEqual([hr1]);
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'hr2')?.ticks).toBe(5328);
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'classic')?.ticks).toBe(CLASSIC_YEAR_TICKS);
    // The removed 90 min preset (3996) is no longer a preset, so a stored choice of it is ignored and cleared.
    expect(YEAR_LENGTH_PRESETS.some((p) => p.ticks === 3996)).toBe(false);
  });

  it('maps ticks to months and seasons, 222 ticks a month and 666 a season on the 1 hour cycle', () => {
    const L = DEFAULT_YEAR_LENGTH_TICKS;
    expect(monthForCalendarTick(0, L)).toBe(1);
    expect(monthForCalendarTick(221, L)).toBe(1);
    expect(monthForCalendarTick(222, L)).toBe(2);
    expect(monthForCalendarTick(L - 1, L)).toBe(12);
    for (let m = 1; m <= 12; m++) expect(monthForCalendarTick(calendarTickForMonthStart(m, L), L)).toBe(m);
    const seasonLen = new Map<string, number>();
    for (let t = 0; t < L; t++) {
      const s = seasonForMonth(monthForCalendarTick(t, L));
      seasonLen.set(s, (seasonLen.get(s) ?? 0) + 1);
    }
    expect([...seasonLen.entries()]).toEqual([
      ['Spring', 666],
      ['Summer', 666],
      ['Autumn', 666],
      ['Winter', 666],
    ]);
    // Classic: one month per tick.
    for (let t = 0; t < 12; t++) expect(monthForCalendarTick(t, 12)).toBe(t + 1);
    expect(seasonProgress(0, L)).toBe(0);
    expect(seasonProgress(666 + 333, L)).toBeCloseTo(0.5, 2);
  });

  it('formats dates, real time and calendar spans', () => {
    expect(formatGameDate(42, 'Winter')).toBe('Year 42 · ❄️ Winter');
    expect(formatGameDate(1, 'Spring')).toBe('Year 1 · 🌸 Spring');
    expect(formatGameDate(3, 'Summer')).toBe('Year 3 · ☀️ Summer');
    expect(formatGameDate(9, 'Autumn')).toBe('Year 9 · 🍂 Autumn');
    expect(formatTicksAsRealTime(10)).toBe('14 s');
    expect(formatTicksAsRealTime(144)).toBe('3 min 14 s');
    expect(formatTicksAsRealTime(PACE_YEAR_TICKS)).toBe('2 min 10 s');
    expect(formatTicksAsRealTime(DEFAULT_YEAR_LENGTH_TICKS)).toBe('59 min 56 s');
    expect(describeCalendarSpan(36, 12)).toBe('3 years');
    expect(describeCalendarSpan(6, 12)).toBe('6 months');
    // War lengths are told in pace years: 3 years are 288 ticks on the 96-tick pace year.
    expect(describeCalendarSpan(288, PACE_YEAR_TICKS)).toBe('3 years');
    expect(describeCalendarSpan(40, PACE_YEAR_TICKS)).toBe('5 months');
    expect(describeCalendarSpan(100, DEFAULT_YEAR_LENGTH_TICKS)).toBe('under a month');
    expect(describeCalendarSpan(900, DEFAULT_YEAR_LENGTH_TICKS)).toBe('4 months');
  });

  it('normalises junk year lengths', () => {
    expect(normalizeYearLengthTicks(undefined, 99)).toBe(99);
    expect(normalizeYearLengthTicks(Number.NaN, 99)).toBe(99);
    expect(normalizeYearLengthTicks('3996', 99)).toBe(99);
    expect(normalizeYearLengthTicks(3)).toBe(12);
    expect(normalizeYearLengthTicks(1e9)).toBe(120_000);
    expect(normalizeYearLengthTicks(1331.6)).toBe(1332);
  });
});

describe('calendar pacing on a world (production defaults)', () => {
  beforeEach(useProductionDefaults);
  afterEach(restoreTestDefaults);

  it('new worlds use the 1 hour season cycle and the 96-tick pace year; history samples stay 12 ticks apart', () => {
    const w = freshWorld();
    // freshWorld's base was built under the classic test defaults; a new world now gets the real defaults.
    const nw = new WorldState('living_pantheon', 7, true);
    expect([nw.yearLengthTicks, nw.paceYearTicks]).toEqual([DEFAULT_YEAR_LENGTH_TICKS, PACE_YEAR_TICKS]);
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    expect([w.yearLengthTicks, w.paceYearTicks]).toEqual([DEFAULT_YEAR_LENGTH_TICKS, PACE_YEAR_TICKS]);
    const hist0 = w.history.length;
    for (let i = 0; i < 13; i++) w.stepWorldTick();
    expect([w.year, w.month, w.season, w.calendarTick]).toEqual([1, 1, 'Spring', 13]);
    // Pace clock: 8 ticks a month, so 13 ticks in is month 2, tick 5; the year has not rolled.
    expect([w.paceYear, w.paceMonth, w.paceMonthTick]).toEqual([1, 2, 5]);
    // History is sampled every 12 ticks (real time), labelled with the pace year and the season.
    expect(w.history.length).toBe(hist0 + 1);
    const last = w.history[w.history.length - 1];
    expect(last.tick).toBe(12);
    expect([last.year, last.season, last.month]).toEqual([1, 'Spring', undefined]);
  }, SIM_TEST_TIMEOUT_MS);

  it('rolls seasons and the year at the calendar boundaries and re-renders once per season change', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    const summer = calendarTickForMonthStart(4, DEFAULT_YEAR_LENGTH_TICKS);
    expect(summer).toBe(666);
    w.calendarTick = summer - 2; // two ticks before Summer
    w.month = monthForCalendarTick(summer - 2, DEFAULT_YEAR_LENGTH_TICKS);
    const v0 = w.renderFullDirtyVersion;
    w.stepWorldTick();
    expect(w.season).toBe('Spring');
    expect(w.renderFullDirtyVersion).toBe(v0);
    w.stepWorldTick();
    expect(w.season).toBe('Summer');
    expect(w.month).toBe(4);
    expect(w.renderFullDirtyVersion).toBe(v0 + 1);
    w.stepWorldTick();
    expect(w.renderFullDirtyVersion).toBe(v0 + 1);

    w.calendarTick = DEFAULT_YEAR_LENGTH_TICKS - 1;
    w.month = 12;
    w.stepWorldTick();
    expect(w.year).toBe(2);
    expect(w.month).toBe(1);
    expect(w.season).toBe('Spring');
    expect(w.calendarTick).toBe(0);
  });

  it('changing the year length keeps the position in the year and leaves the pace clock alone', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.setCalendarDate(3, 7); // first day of Autumn
    const pace = [w.paceYear, w.paceMonth, w.totalTicks];
    w.setYearLengthTicks(12);
    expect([w.year, w.month, w.season]).toEqual([3, 7, 'Autumn']);
    expect(w.calendarTick).toBe(6);
    w.setYearLengthTicks(7992);
    expect([w.year, w.month, w.season]).toEqual([3, 7, 'Autumn']);
    expect(w.getSeasonProgress()).toBeCloseTo(0, 2);
    expect([w.paceYear, w.paceMonth, w.totalTicks]).toEqual(pace);
  });

  it('saves the setting and both clocks; old saves load on the 1 hour default with their year as the pace clock', () => {
    const w = freshWorld();
    w.setYearLengthTicks(1332);
    w.setCalendarDate(5, 10);
    w.calendarTick += 17;
    w.paceYear = 23;
    w.paceMonth = 9;
    w.paceMonthTick = 6;
    const back = WorldState.deserialize(w.serialize());
    expect(back.yearLengthTicks).toBe(1332);
    expect(back.calendarTick).toBe(w.calendarTick);
    expect([back.year, back.month, back.season]).toEqual([5, 10, 'Winter']);
    expect([back.paceYear, back.paceMonth, back.paceMonthTick, back.paceYearTicks]).toEqual([23, 9, 6, PACE_YEAR_TICKS]);

    // toSnapshot / restoreFromSnapshot (undo, scenarios) round-trips too.
    const viaSnap = new WorldState('living_pantheon', 1, true);
    viaSnap.restoreFromSnapshot(w.toSnapshot(), true);
    expect([viaSnap.yearLengthTicks, viaSnap.calendarTick, viaSnap.paceYear, viaSnap.paceMonthTick]).toEqual([
      1332,
      w.calendarTick,
      23,
      6,
    ]);

    // A save from before calendar pacing: Year 15, month 8 on the old one-month-per-tick calendar.
    const oldSnap = stripPacingFields(w.toSnapshot());
    oldSnap.year = 15;
    oldSnap.month = 8;
    const old = new WorldState('living_pantheon', 1, true);
    old.restoreFromSnapshot(oldSnap, true);
    expect(old.yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
    expect([old.year, old.month, old.season]).toEqual([15, 8, 'Autumn']);
    expect(old.calendarTick).toBe(calendarTickForMonthStart(8, DEFAULT_YEAR_LENGTH_TICKS));
    // The old calendar *was* the pace clock, so year stamps in the save (deal cooldowns, scenario deadlines) still line up.
    expect([old.paceYear, old.paceMonth, old.paceMonthTick]).toEqual([15, 8, 0]);

    // Junk values are normalised.
    const junk = { ...w.toSnapshot(), yearLengthTicks: -5, calendarTick: 99_999 } as WorldSnapshot;
    const j = new WorldState('living_pantheon', 1, true);
    j.restoreFromSnapshot(junk, true);
    expect(j.yearLengthTicks).toBe(12);
    expect(j.calendarTick).toBeGreaterThanOrEqual(0);
    expect(j.calendarTick).toBeLessThan(12);
    expect(j.month).toBe(10);
  });

  it('a Wave 3 save without pacing fields keeps builtYear, macro cycle and reserves, and ages buildings on the pace clock', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    const chosen = w.getChosenCiv();
    const cap = chosen.capital!;
    w.tiles[cap.y][cap.x].builtYear = 3;
    chosen.gold = 2000;
    expect(w.depositToReserve(250).ok).toBe(true);
    // Written by main before calendar pacing: Year 9 month 6 on the one-month-per-tick calendar, no pacing fields.
    const json = JSON.parse(w.serialize()) as Record<string, unknown>;
    for (const k of ['yearLengthTicks', 'calendarTick', 'paceYear', 'paceMonth', 'paceMonthTick']) delete json[k];
    json.year = 9;
    json.month = 6;
    const back = WorldState.deserialize(JSON.stringify(json));
    expect(back.yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
    expect([back.year, back.month, back.paceYear, back.paceMonth]).toEqual([9, 6, 9, 6]);
    expect(back.tiles[cap.y][cap.x].builtYear).toBe(3);
    expect(back.getChosenCiv().reserveFundGold).toBe(250);
    expect(back.macroCycle.current).toBe(w.macroCycle.current);
    // neighborhoods.ts ages buildings as paceYear - builtYear: still 6 years, as on the old calendar.
    expect(back.paceYear - back.tiles[cap.y][cap.x].builtYear!).toBe(6);
  });

  it('undo keeps the player calendar setting, like the crisis switches', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.setCalendarDate(2, 4);
    (w as unknown as { undoStack: Array<{ label: string; snapshot: WorldSnapshot }> }).undoStack.push({
      label: 'probe',
      snapshot: w.toSnapshot(),
    });
    w.setYearLengthTicks(7992);
    expect(w.undo().restored).toBe(true);
    expect(w.yearLengthTicks).toBe(7992);
    expect([w.year, w.month]).toEqual([2, 4]);
  });

  it('the showcase starts in Summer of Year 42 on the 1 hour cycle, with the pace clock at Year 42', async () => {
    const { createShowcaseMetropolis } = await import('../sim/showcaseCity.ts');
    const s = createShowcaseMetropolis();
    expect([s.yearLengthTicks, s.paceYearTicks]).toEqual([DEFAULT_YEAR_LENGTH_TICKS, PACE_YEAR_TICKS]);
    expect([s.year, s.month, s.season]).toEqual([42, 4, 'Summer']);
    expect(s.calendarTick).toBe(calendarTickForMonthStart(4, DEFAULT_YEAR_LENGTH_TICKS));
    expect([s.paceYear, s.paceMonth, s.paceMonthTick]).toEqual([42, 4, 0]);
    expect(formatGameDate(s.paceYear, s.season)).toBe('Year 42 · ☀️ Summer');
  }, 30_000);
});

describe('gameplay gates follow the pace (gameplay) year', () => {
  beforeEach(useProductionDefaults);
  afterEach(restoreTestDefaults);

  it('periodic raids open at pace Year 6: tick 480 on the 96-tick year (60 on a 12-tick one), whatever the season cycle', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    expect(w.ticksUntilPaceYear(6)).toBe(5 * PACE_YEAR_TICKS);
    w.setYearLengthTicks(12);
    expect(w.ticksUntilPaceYear(6)).toBe(5 * PACE_YEAR_TICKS);
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.setPaceYearTicks(12);
    expect(w.ticksUntilPaceYear(6)).toBe(60);
    w.setPaceYearTicks(PACE_YEAR_TICKS);

    const chosen = w.getChosenCiv();
    chosen.era = 2;
    const probe = (paceYear: number): boolean => {
      w.pendingScoutAlert = null;
      w.lastScoutResolvedTick = undefined;
      w.lastInvasionEndTick = undefined;
      w.invasions = [];
      w.totalTicks = 54; // the dynamic periodic raid cadence (every 54 ticks)
      w.paceYear = paceYear;
      const tension = { ...evaluateWorldTension(w), score: 40, tier: 'border_friction' as const };
      stepScoutAndTensionTick(w, false, tension);
      return w.pendingScoutAlert !== null;
    };
    expect(w.year).toBe(1);
    expect(probe(5)).toBe(false);
    expect(probe(6)).toBe(true);
    expect(w.year).toBe(1); // the calendar year never gated it
  });

  it('deal re-charter cooldown is two pace years (192 ticks), not two season cycles', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.gold = 5000;
    expect(w.acceptDeal('grand_casino_strip')).toBe(true);
    expect(w.cancelDeal('grand_casino_strip')).toBe(true);
    expect(w.acceptDeal('grand_casino_strip')).toBe(false);
    expect(w.chronicle[0].text).toMatch(/cannot be re-chartered for another 4 min 19 s/); // 192 ticks
    w.paceYear += 2; // 192 ticks on the pace clock; the season cycle has not moved
    expect(w.year).toBe(1);
    expect(w.acceptDeal('grand_casino_strip')).toBe(true);
  });

  it('scenario deadlines count pace years: a 12 year scenario has 144 ticks + the final year on its 12-tick year', () => {
    const sc = { deadlineYear: 1 + 12 };
    const at = (paceYear: number, paceMonth: number) => ({ paceYear, paceMonth, paceMonthTick: 0, paceYearTicks: 12 });
    expect(scenarioTicksLeft(at(1, 1), sc)).toBe(13 * 12);
    expect(scenarioTicksLeft(at(13, 12), sc)).toBe(1);
    expect(scenarioTicksLeft(at(14, 1), sc)).toBe(0);
  });

  it('is deterministic: same seed, same ticks, same calendar and pace state', () => {
    const run = (): string => {
      const w = freshWorld();
      w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
      for (let i = 0; i < 3; i++) w.stepWorldTick();
      const c = w.getChosenCiv();
      return JSON.stringify([w.calendarTick, w.month, w.paceYear, w.paceMonth, w.paceMonthTick, w.history.length, c.gold, c.food, c.population]);
    };
    expect(run()).toBe(run());
  });
});

describe('seasonal visuals blend across the year', () => {
  it('ramps snow and autumn colour instead of jumping at season boundaries', () => {
    expect(seasonLookAt('Summer')).toEqual(seasonLook('Summer'));
    // Continuous across each boundary and across the year wrap.
    for (let y = 0.001; y < 1; y += 0.001) {
      const a = seasonLookAt('Spring', y - 0.001);
      const b = seasonLookAt('Spring', y);
      expect(Math.abs(a.winter - b.winter)).toBeLessThan(0.05);
      expect(Math.abs(a.autumn - b.autumn)).toBeLessThan(0.05);
    }
    expect(seasonLookAt('Winter', 0.9).winter).toBe(1);
    expect(seasonLookAt('Spring', 0.0).winter).toBe(0);
    expect(seasonLookAt('Spring', 0.1).winter).toBe(0);
    expect(seasonLookAt('Summer', 0.3).winter).toBe(0);
    expect(seasonLookAt('Autumn', 0.74).winter).toBe(0);
    expect(seasonLookAt('Winter', 0.775).winter).toBeGreaterThan(0);
    expect(seasonLookAt('Winter', 0.775).winter).toBeLessThan(1);
    expect(seasonLookAt('Winter', 0.975).winter).toBeGreaterThan(0);
    expect(seasonLookAt('Winter', 0.975).winter).toBeLessThan(1);
    expect(seasonLookAt('Summer', 0.3).autumn).toBe(0);
    expect(seasonLookAt('Autumn', 0.6).autumn).toBe(1);
    expect(seasonLookAt('Winter', 0.85).autumn).toBe(0);
    // Flurries follow the sim season.
    expect(seasonLookAt('Autumn', 0.74).flurry).toBe(0);
    expect(seasonLookAt('Winter', 0.76).flurry).toBeGreaterThan(0);
  });
});

describe('calendar pacing review fixes (docs/reviews/calendar-pacing-review.md)', () => {
  afterEach(() => {
    restoreTestDefaults();
    CALENDAR_DEFAULTS.playerYearLengthTicks = null;
  });

  it('switching the pace never moves the calendar into another month or season, from any point of the year (#4)', () => {
    const lengths = [...YEAR_LENGTH_PRESETS.map((p) => p.ticks), 13, 1000, 4001];
    for (const from of lengths) {
      for (const to of lengths) {
        if (from === to) continue;
        for (let ct = 0; ct < from; ct++) {
          const m = monthForCalendarTick(ct, from);
          const next = rescaleCalendarTick(ct, from, to);
          if (!(next >= 0 && next < to) || monthForCalendarTick(next, to) !== m) {
            throw new Error(`${from} -> ${to} at tick ${ct}: month ${m} -> tick ${next}, month ${monthForCalendarTick(next, to)}`);
          }
        }
      }
    }
    // On a world: the last tick of Spring at 1 h stays in Spring on Classic (it used to round into Summer).
    const w = new WorldState('living_pantheon', 7, true);
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.setCalendarDate(1, 3);
    w.calendarTick = calendarTickForMonthStart(4, DEFAULT_YEAR_LENGTH_TICKS) - 1;
    w.setYearLengthTicks(CLASSIC_YEAR_TICKS);
    expect([w.month, w.season, w.year]).toEqual([3, 'Spring', 1]);
  });

  it('getYearFraction and getSeasonProgress are pure: reading them never rewrites the calendar (#7)', () => {
    const w = new WorldState('living_pantheon', 7, true);
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.setCalendarDate(1, 2);
    w.calendarTick += 40;
    const ct = w.calendarTick;
    expect(w.getYearFraction()).toBeCloseTo(ct / DEFAULT_YEAR_LENGTH_TICKS, 10);
    expect(w.getSeasonProgress()).toBeCloseTo(((ct / DEFAULT_YEAR_LENGTH_TICKS) * 4) % 1, 10);
    // `month` written directly (old tooling): the getters report the start of that month but leave calendarTick alone.
    w.month = 8;
    expect(w.getYearFraction()).toBeCloseTo(
      calendarTickForMonthStart(8, DEFAULT_YEAR_LENGTH_TICKS) / DEFAULT_YEAR_LENGTH_TICKS,
      10
    );
    expect(w.getSeasonProgress()).toBeGreaterThanOrEqual(0);
    expect(w.calendarTick).toBe(ct);
  });

  it("the player's Calendar Pace choice wins over a save's and applies to new worlds; without one the save's wins (#9)", () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.setCalendarDate(4, 10); // Winter
    const snap = w.toSnapshot();
    const copy = (): WorldSnapshot => JSON.parse(JSON.stringify(snap)) as WorldSnapshot;

    // No stored choice: the save's own length.
    const a = new WorldState('living_pantheon', 7, true);
    a.restoreFromSnapshot(copy(), true);
    expect(a.yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);

    // The player picked 30 min: loading the 1 h save runs on 30 min, same date and season, same pace clock.
    setYearLengthPreference(1332);
    expect(CALENDAR_DEFAULTS.playerYearLengthTicks).toBe(1332);
    const b = new WorldState('living_pantheon', 7, true);
    b.restoreFromSnapshot(copy(), true);
    expect(b.yearLengthTicks).toBe(1332);
    expect([b.year, b.month, b.season]).toEqual([4, 10, 'Winter']);
    expect([b.paceYear, b.paceMonth]).toEqual([w.paceYear, w.paceMonth]);
    // New worlds and old saves too.
    expect(new WorldState('living_pantheon', 7, true).yearLengthTicks).toBe(1332);
    const c = new WorldState('living_pantheon', 7, true);
    c.restoreFromSnapshot(stripPacingFields(copy()), true);
    expect(c.yearLengthTicks).toBe(1332);

    // Forgetting the choice restores the old rule; Node has no stored choice to load.
    setYearLengthPreference(null);
    expect(CALENDAR_DEFAULTS.playerYearLengthTicks).toBeNull();
    expect(loadYearLengthPreference()).toBeNull();
  });
});

describe('the 96-tick pace year (sub-month counter, saves, scenarios, one date)', () => {
  beforeEach(useProductionDefaults);
  afterEach(restoreTestDefaults);

  it('pace maths at 96: 8 ticks a month, ticks into the year and until a target year', () => {
    expect(PACE_YEAR_TICKS).toBe(96);
    expect(paceMonthTicks(96)).toBe(8);
    expect(paceMonthTicks(12)).toBe(1);
    const at = (paceYear: number, paceMonth: number, paceMonthTick: number, paceYearTicks = 96) => ({
      paceYear,
      paceMonth,
      paceMonthTick,
      paceYearTicks,
    });
    expect(paceTicksIntoYear(at(3, 1, 0))).toBe(0);
    expect(paceTicksIntoYear(at(3, 2, 5))).toBe(13);
    expect(paceTicksIntoYear(at(3, 12, 7))).toBe(95);
    expect(ticksUntilPaceYear(at(1, 1, 0), 6)).toBe(480);
    expect(ticksUntilPaceYear(at(5, 12, 7), 6)).toBe(1);
    expect(ticksUntilPaceYear(at(6, 1, 0), 6)).toBe(0);
    expect(ticksUntilPaceYear(at(1, 1, 0, 12), 6)).toBe(60);
    expect(normalizePaceYearTicks(96)).toBe(96);
    expect(normalizePaceYearTicks(100)).toBe(96);
    expect(normalizePaceYearTicks(3)).toBe(12);
    expect(normalizePaceYearTicks(Number.NaN, 12)).toBe(12);
    expect(normalizePaceYearTicks('96', 12)).toBe(12);
  });

  it('a world steps a pace month every 8 ticks and a year every 96, the counter cycling 0..7', () => {
    const w = freshWorld();
    expect([w.paceYearTicks, w.totalTicks, w.paceMonthTick]).toEqual([96, 0, 0]);
    const y0 = w.paceYear;
    const yearRolls: number[] = [];
    const monthRolls: number[] = [];
    let lastY = w.paceYear;
    let lastM = w.paceMonth;
    for (let k = 1; k <= 100; k++) {
      w.stepWorldTick();
      expect(w.paceMonthTick).toBe(k % 8);
      if (w.paceYear !== lastY) yearRolls.push(k);
      if (w.paceMonth !== lastM) monthRolls.push(k);
      lastY = w.paceYear;
      lastM = w.paceMonth;
    }
    expect(yearRolls).toEqual([96]);
    expect(w.paceYear).toBe(y0 + 1);
    expect(monthRolls).toEqual(Array.from({ length: 12 }, (_, i) => 8 * (i + 1)));
    // History samples stay every 12 ticks of real time, labelled with the pace year.
    const recent = w.history.filter((h) => (h.tick ?? 0) > 0);
    expect(recent.map((h) => h.tick)).toEqual(Array.from({ length: 8 }, (_, i) => 12 * (i + 1)));
    expect(recent.map((h) => h.year)).toEqual(recent.map((h) => 1 + Math.floor(h.tick! / 96)));
  }, 60_000);

  it('the counter round-trips through both save formats; old saves resume at the start of their pace month', () => {
    const w = freshWorld();
    for (let i = 0; i < 21; i++) w.stepWorldTick(); // month 3, tick 5
    expect([w.paceYear, w.paceMonth, w.paceMonthTick]).toEqual([1, 3, 5]);
    const back = WorldState.deserialize(w.serialize());
    expect([back.paceYear, back.paceMonth, back.paceMonthTick, back.paceYearTicks]).toEqual([1, 3, 5, 96]);
    // The restored world continues exactly where it left off: 3 more ticks roll into month 4.
    for (let i = 0; i < 3; i++) back.stepWorldTick();
    expect([back.paceMonth, back.paceMonthTick]).toEqual([4, 0]);

    // A save without the counter (written before the 96-tick pace year) resumes at the start of its month.
    const json = JSON.parse(w.serialize()) as Record<string, unknown>;
    delete json.paceMonthTick;
    json.paceYear = 30;
    json.paceMonth = 7;
    const old = WorldState.deserialize(JSON.stringify(json));
    expect([old.paceYear, old.paceMonth, old.paceMonthTick]).toEqual([30, 7, 0]);
    expect(old.ticksUntilPaceYear(31)).toBe(6 * 8);
    // Junk counters are dropped too.
    const junk = { ...w.toSnapshot(), paceMonthTick: 99 } as WorldSnapshot;
    const j = new WorldState('living_pantheon', 1, true);
    j.restoreFromSnapshot(junk, true);
    expect(j.paceMonthTick).toBe(0);
  }, SIM_TEST_TIMEOUT_MS);

  it('scenario worlds run 12-tick pace years whatever the default, also after a save and load', () => {
    const w = new WorldState('living_pantheon', 7, true);
    expect(w.paceYearTicks).toBe(96);
    w.startScenario('gridlock_bay');
    expect(w.paceYearTicks).toBe(SCENARIO_PACE_YEAR_TICKS);
    const sc = w.activeScenario!;
    expect(sc).toBeTruthy();
    // A 12-pace-year scenario keeps its real-time limit: (deadline + 1 - start) 12-tick years.
    expect(scenarioTicksLeft(w, sc)).toBe((sc.deadlineYear + 1 - w.paceYear) * 12);
    const back = WorldState.deserialize(w.serialize());
    expect(back.paceYearTicks).toBe(SCENARIO_PACE_YEAR_TICKS);
    expect(scenarioTicksLeft(back, back.activeScenario!)).toBe(scenarioTicksLeft(w, sc));
    // setPaceYearTicks keeps the month and clamps the counter.
    const p = new WorldState('living_pantheon', 7, true);
    p.paceMonth = 5;
    p.paceMonthTick = 7;
    p.setPaceYearTicks(12);
    expect([p.paceMonth, p.paceMonthTick, p.paceYearTicks]).toEqual([5, 0, 12]);
    p.setPaceYearTicks(96);
    expect([p.paceMonth, p.paceMonthTick, p.paceYearTicks]).toEqual([5, 0, 96]);
  }, 60_000);

  it('every year shown is the pace year: chronicle, history samples and the date agree', () => {
    const w = freshWorld();
    w.setCalendarDate(7, 10); // the season cycle's 7th cycle, Winter
    w.paceYear = 42;
    const back = WorldState.deserialize(w.serialize());
    const restored = back.chronicle.find((c) => c.text.startsWith('Restored'));
    expect(restored?.text).toContain('(Year 42)');
    const date = formatGameDate(back.paceYear, back.season);
    expect(date).toBe('Year 42 · ❄️ Winter');
    expect(date.match(/\d+/g)).toEqual(['42']);
    for (let i = 0; i < 12; i++) back.stepWorldTick();
    const last = back.history[back.history.length - 1];
    expect([last.year, last.season]).toEqual([42, 'Winter']);
  });
});
