/**
 * Calendar pacing (docs/features/calendar-pacing.md): a slow visible calendar (~2 h per year by default) on top
 * of an unchanged pace clock (12 ticks per "year") that every gameplay gate written in years reads.
 *
 * The vitest setup file gives worlds the classic 12-tick calendar so the older suites run as before; the tests here
 * that need the real default put CALENDAR_DEFAULTS back for their duration.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CALENDAR_DEFAULTS,
  CLASSIC_YEAR_TICKS,
  DEFAULT_YEAR_LENGTH_TICKS,
  MACRO_TICK_SECONDS_1X,
  YEAR_LENGTH_PRESETS,
  calendarTickForMonthStart,
  describeCalendarSpan,
  formatCalendarDate,
  formatTicksAsRealTime,
  loadYearLengthPreference,
  monthForCalendarTick,
  normalizeYearLengthTicks,
  rescaleCalendarTick,
  seasonForMonth,
  seasonProgress,
  setYearLengthPreference,
} from '../sim/calendar.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateWorldTension, stepScoutAndTensionTick } from '../sim/worldTension.ts';
import { scenarioTicksLeft } from '../sim/scenarios.ts';
import { seasonLook, seasonLookAt } from '../render3d/fx/weather3d.ts';
import type { WorldSnapshot } from '../types.ts';

const realSetupDefault = CALENDAR_DEFAULTS.yearLengthTicks;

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
  return old;
}

describe('calendar maths', () => {
  it('the default year is ~2 hours at 1x (a season every ~30 minutes) and every preset is a whole number of months', () => {
    expect(DEFAULT_YEAR_LENGTH_TICKS).toBe(5328);
    const minutes = (DEFAULT_YEAR_LENGTH_TICKS * MACRO_TICK_SECONDS_1X) / 60;
    expect(minutes).toBeGreaterThan(118);
    expect(minutes).toBeLessThan(122);
    expect(minutes / 4).toBeGreaterThan(29);
    expect(minutes / 4).toBeLessThan(31);
    for (const p of YEAR_LENGTH_PRESETS) expect(p.ticks % 12).toBe(0);
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'hr2')?.ticks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'min90')?.ticks).toBe(3996);
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'hr2')?.summary).toContain('(default)');
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'min90')?.summary).not.toContain('default');
    expect(YEAR_LENGTH_PRESETS.find((p) => p.id === 'classic')?.ticks).toBe(CLASSIC_YEAR_TICKS);
  });

  it('maps ticks to months and seasons, 444 ticks a month on the 2 hour year', () => {
    const L = DEFAULT_YEAR_LENGTH_TICKS;
    expect(monthForCalendarTick(0, L)).toBe(1);
    expect(monthForCalendarTick(443, L)).toBe(1);
    expect(monthForCalendarTick(444, L)).toBe(2);
    expect(monthForCalendarTick(L - 1, L)).toBe(12);
    for (let m = 1; m <= 12; m++) expect(monthForCalendarTick(calendarTickForMonthStart(m, L), L)).toBe(m);
    const seasonLen = new Map<string, number>();
    for (let t = 0; t < L; t++) {
      const s = seasonForMonth(monthForCalendarTick(t, L));
      seasonLen.set(s, (seasonLen.get(s) ?? 0) + 1);
    }
    expect([...seasonLen.entries()]).toEqual([
      ['Spring', 1332],
      ['Summer', 1332],
      ['Autumn', 1332],
      ['Winter', 1332],
    ]);
    // Classic: one month per tick.
    for (let t = 0; t < 12; t++) expect(monthForCalendarTick(t, 12)).toBe(t + 1);
    expect(seasonProgress(0, L)).toBe(0);
    expect(seasonProgress(1332 + 666, L)).toBeCloseTo(0.5, 2);
  });

  it('formats dates, real time and calendar spans', () => {
    expect(formatCalendarDate(1, 1)).toBe('Yr 1 · Early Spring');
    expect(formatCalendarDate(3, 5)).toBe('Yr 3 · Mid Summer');
    expect(formatCalendarDate(9, 12)).toBe('Yr 9 · Late Winter');
    expect(formatTicksAsRealTime(10)).toBe('14 s');
    expect(formatTicksAsRealTime(144)).toBe('3 min 14 s');
    expect(formatTicksAsRealTime(DEFAULT_YEAR_LENGTH_TICKS)).toBe('1 h 59 min');
    expect(describeCalendarSpan(36, 12)).toBe('3 years');
    expect(describeCalendarSpan(6, 12)).toBe('6 months');
    expect(describeCalendarSpan(100, DEFAULT_YEAR_LENGTH_TICKS)).toBe('under a month');
    expect(describeCalendarSpan(900, DEFAULT_YEAR_LENGTH_TICKS)).toBe('2 months');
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

describe('calendar pacing on a world (production default)', () => {
  beforeEach(() => {
    CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
  });
  afterEach(() => {
    CALENDAR_DEFAULTS.yearLengthTicks = realSetupDefault;
  });

  it('new worlds use the 2 hour year; the date barely moves while the pace clock runs at 12 ticks a year', () => {
    const w = freshWorld();
    // freshWorld's base was built under the classic test default; a new world now gets the real default.
    expect(new WorldState('living_pantheon', 7, true).yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    expect(w.yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
    const hist0 = w.history.length;
    for (let i = 0; i < 13; i++) w.stepWorldTick();
    expect(w.year).toBe(1);
    expect(w.month).toBe(1);
    expect(w.season).toBe('Spring');
    expect(w.calendarTick).toBe(13);
    // Pace clock: one "year" per 12 ticks, exactly like the old calendar.
    expect(w.paceYear).toBe(2);
    expect(w.paceMonth).toBe(2);
    // History is sampled on the pace clock (every 12 ticks), labelled with the calendar date and the tick.
    expect(w.history.length).toBe(hist0 + 1);
    const last = w.history[w.history.length - 1];
    expect(last.tick).toBe(12);
    expect(last.year).toBe(1);
    expect(last.month).toBe(1);
  });

  it('rolls seasons and the year at the calendar boundaries and re-renders once per season change', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    w.calendarTick = 1330; // two ticks before Summer
    w.month = monthForCalendarTick(1330, DEFAULT_YEAR_LENGTH_TICKS);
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

  it('saves the setting and both clocks; old saves load on the 2 hour default with their year as the pace clock', () => {
    const w = freshWorld();
    w.setYearLengthTicks(1332);
    w.setCalendarDate(5, 10);
    w.calendarTick += 17;
    w.paceYear = 23;
    w.paceMonth = 9;
    const back = WorldState.deserialize(w.serialize());
    expect(back.yearLengthTicks).toBe(1332);
    expect(back.calendarTick).toBe(w.calendarTick);
    expect([back.year, back.month, back.season]).toEqual([5, 10, 'Winter']);
    expect([back.paceYear, back.paceMonth]).toEqual([23, 9]);

    // toSnapshot / restoreFromSnapshot (undo, scenarios) round-trips too.
    const viaSnap = new WorldState('living_pantheon', 1, true);
    viaSnap.restoreFromSnapshot(w.toSnapshot(), true);
    expect([viaSnap.yearLengthTicks, viaSnap.calendarTick, viaSnap.paceYear]).toEqual([1332, w.calendarTick, 23]);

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
    expect([old.paceYear, old.paceMonth]).toEqual([15, 8]);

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
    for (const k of ['yearLengthTicks', 'calendarTick', 'paceYear', 'paceMonth']) delete json[k];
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

  it('the showcase starts in Summer of Year 42 on the 2 hour calendar, with the pace clock at Year 42', async () => {
    const { createShowcaseMetropolis } = await import('../sim/showcaseCity.ts');
    const s = createShowcaseMetropolis();
    expect(s.yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
    expect([s.year, s.month, s.season]).toEqual([42, 4, 'Summer']);
    expect(s.calendarTick).toBe(calendarTickForMonthStart(4, DEFAULT_YEAR_LENGTH_TICKS));
    expect([s.paceYear, s.paceMonth]).toEqual([42, 4]);
  }, 30_000);
});

describe('gameplay gates stay on the pace clock (tick-equivalent to the old calendar)', () => {
  beforeEach(() => {
    CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
  });
  afterEach(() => {
    CALENDAR_DEFAULTS.yearLengthTicks = realSetupDefault;
  });

  it('periodic raids open at pace Year 6 (tick 60) while the calendar is still in Year 1', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    // Natural ticking: the pace clock reaches Year 6 at tick 60 on any calendar.
    expect(w.ticksUntilPaceYear(6)).toBe(60);
    w.setYearLengthTicks(12);
    expect(w.ticksUntilPaceYear(6)).toBe(60);
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);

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

  it('deal re-charter cooldown is 24 ticks, not two calendar years', () => {
    const w = freshWorld();
    w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
    const civ = w.getChosenCiv();
    civ.era = 5;
    civ.gold = 5000;
    expect(w.acceptDeal('grand_casino_strip')).toBe(true);
    expect(w.cancelDeal('grand_casino_strip')).toBe(true);
    expect(w.acceptDeal('grand_casino_strip')).toBe(false);
    expect(w.chronicle[0].text).toMatch(/cannot be re-chartered for another \d+ s/);
    w.paceYear += 2; // 24 ticks on the pace clock; the calendar has not moved
    expect(w.year).toBe(1);
    expect(w.acceptDeal('grand_casino_strip')).toBe(true);
  });

  it('scenario deadlines count pace years: a 12 year scenario has 144 ticks + the final year', () => {
    const sc = { deadlineYear: 1 + 12 };
    expect(scenarioTicksLeft({ paceYear: 1, paceMonth: 1 }, sc)).toBe(13 * 12);
    expect(scenarioTicksLeft({ paceYear: 13, paceMonth: 12 }, sc)).toBe(1);
    expect(scenarioTicksLeft({ paceYear: 14, paceMonth: 1 }, sc)).toBe(0);
  });

  it('is deterministic: same seed, same ticks, same calendar and pace state', () => {
    const run = (): string => {
      const w = freshWorld();
      w.setYearLengthTicks(DEFAULT_YEAR_LENGTH_TICKS);
      for (let i = 0; i < 3; i++) w.stepWorldTick();
      const c = w.getChosenCiv();
      return JSON.stringify([w.calendarTick, w.month, w.paceYear, w.paceMonth, w.history.length, c.gold, c.food, c.population]);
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
    expect(seasonLookAt('Spring', 0.0).winter).toBe(1);
    expect(seasonLookAt('Spring', 0.1).winter).toBe(0);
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
    CALENDAR_DEFAULTS.yearLengthTicks = realSetupDefault;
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
    // On a world: the last tick of Spring at 2 h stays in Spring on Classic (it used to round into Summer).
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

    // The player picked 30 min: loading the 2 h save runs on 30 min, same date and season, same pace clock.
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
