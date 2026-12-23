/**
 * The production calendar defaults: a 2664-tick (~1 h) season cycle and a 96-tick (~2 min) pace year
 * (docs/features/calendar-pacing.md; docs/reviews/calendar-pacing-review.md #3).
 *
 * Every other suite runs on a 12-tick season cycle and a 12-tick pace year (src/test/vitestSetup.ts), where
 * `year === paceYear` on every tick, so they cannot see a rule on the wrong clock or anything that only happens on
 * long years. These runs check, at the real defaults:
 *   - the showcase across a season boundary: no NaN, exactly one season change, the pace year rolling every 96 ticks,
 *     history samples 12 ticks apart labelled with the pace year, a one-year HUD date, and a renderer consuming the
 *     dirty list each tick never falling behind (no stale chunks);
 *   - a new world for 680 ticks: seasons change every 666 ticks and the pace year every 96.
 */
import { describe, expect, it } from 'vitest';
import {
  CALENDAR_DEFAULTS,
  DEFAULT_YEAR_LENGTH_TICKS,
  HISTORY_SAMPLE_TICKS,
  PACE_YEAR_TICKS,
  calendarTickForMonthStart,
  formatGameDate,
} from '../sim/calendar.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { collectChunksToEnqueueOnDirty, computeChunkSignature, type DirtyChunkSyncState } from '../render3d/renderer3d.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

/** Runs `fn` with both production calendar defaults, restoring the test defaults afterwards. */
async function withProductionCalendar(fn: () => Promise<void>): Promise<void> {
  const prev = { year: CALENDAR_DEFAULTS.yearLengthTicks, pace: CALENDAR_DEFAULTS.paceYearTicks };
  CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
  CALENDAR_DEFAULTS.paceYearTicks = PACE_YEAR_TICKS;
  try {
    await fn();
  } finally {
    CALENDAR_DEFAULTS.yearLengthTicks = prev.year;
    CALENDAR_DEFAULTS.paceYearTicks = prev.pace;
  }
}

/** The HUD date shows exactly one year number: the pace year. */
function expectOneYearLabel(w: WorldState): void {
  const label = formatGameDate(w.paceYear, w.season);
  if (label !== `Year ${w.paceYear} · ${label.split(' · ')[1]}` || (label.match(/\d+/g) ?? []).length !== 1) {
    throw new Error(`HUD date "${label}" should name one year, the pace year ${w.paceYear}`);
  }
}

function assertFinite(w: WorldState, k: number): void {
  const c = w.getChosenCiv();
  for (const v of [
    w.calendarTick,
    w.month,
    w.year,
    w.paceYear,
    w.paceMonth,
    w.paceMonthTick,
    w.getYearFraction(),
    w.getSeasonProgress(),
    c.food,
    c.gold,
    c.population,
  ]) {
    if (!Number.isFinite(v)) throw new Error(`NaN after tick ${k}`);
  }
}

const TICKS = 200;
/** Start this many ticks before Summer → Autumn so the run crosses one season boundary. */
const LEAD = 60;

describe('the production calendar defaults (1 h season cycle, 96-tick pace year)', () => {
  it(
    `showcase, ${TICKS} ticks across Summer → Autumn: seasons, pace year, history, one-year date, dirty list kept up`,
    () =>
      withProductionCalendar(async () => {
        const w = createShowcaseMetropolis();
        expect([w.yearLengthTicks, w.paceYearTicks]).toEqual([DEFAULT_YEAR_LENGTH_TICKS, PACE_YEAR_TICKS]);
        const autumnStart = calendarTickForMonthStart(7, DEFAULT_YEAR_LENGTH_TICKS);
        w.setCalendarDate(w.year, 6);
        w.calendarTick = autumnStart - LEAD; // still in month 6, so `month` agrees
        expect([w.month, w.season]).toEqual([6, 'Summer']);
        const cycle0 = w.year;
        const pace0 = w.paceYear;
        // The pace year rolls first after the rest of this year, then every 96 ticks.
        const firstRoll = w.ticksUntilPaceYear(pace0 + 1);
        expect(firstRoll).toBe(PACE_YEAR_TICKS - (w.paceMonth - 1) * 8 - w.paceMonthTick);
        const hist0 = w.history.length;

        const n = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
        const sigOf = (i: number): number => computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
        const sigs = Array.from({ length: n }, (_, i) => sigOf(i));
        const sync: DirtyChunkSyncState = {
          lastDirtyVersion: w.renderDirtyVersion,
          lastFullDirtyVersion: w.renderFullDirtyVersion,
          lastDirtyArrLen: w.dirtyTileCoords.length,
          lastDirtySeqBase: w.dirtyTileSeqBase,
        };

        const seasonChanges: string[] = [];
        const paceRolls: number[] = [];
        let lastSeason = w.season;
        let lastPace = w.paceYear;
        let fullScans = 0;
        let maxStale = 0;
        for (let k = 1; k <= TICKS; k++) {
          await yieldToEventLoop();
          w.stepWorldTick();
          assertFinite(w, k);
          expect(w.getYearFraction()).toBeGreaterThanOrEqual(0);
          expect(w.getYearFraction()).toBeLessThan(1);
          expectOneYearLabel(w);
          if (w.season !== lastSeason) {
            seasonChanges.push(`${k}:${lastSeason}->${w.season}`);
            lastSeason = w.season;
          }
          if (w.paceYear !== lastPace) {
            paceRolls.push(k);
            lastPace = w.paceYear;
          }

          // The 3D renderer's per-frame consumption (Renderer3D.syncChunks), once per tick.
          const { chunks, fullScan } = collectChunksToEnqueueOnDirty(sync, w, sigs);
          w.trimRenderDirtyTiles();
          sync.lastDirtyArrLen = 0;
          sync.lastDirtySeqBase = w.dirtyTileSeqBase;
          if (fullScan) fullScans++;
          for (const i of chunks) sigs[i] = sigOf(i);
          if (k % 10 === 0) {
            let stale = 0;
            for (let i = 0; i < n; i++) if (sigOf(i) !== sigs[i]) stale++;
            maxStale = Math.max(maxStale, stale);
          }
        }

        // Seasons: one change, exactly at the boundary; the season cycle does not roll.
        expect(seasonChanges).toEqual([`${LEAD}:Summer->Autumn`]);
        expect(w.year).toBe(cycle0);
        expect(w.calendarTick).toBe(autumnStart - LEAD + TICKS);
        // Pace year: every 96 ticks, starting on the tick ticksUntilPaceYear predicted.
        expect(paceRolls).toEqual([firstRoll, firstRoll + PACE_YEAR_TICKS].filter((t) => t <= TICKS));
        expect(paceRolls.length).toBeGreaterThanOrEqual(2);
        // History: 12 ticks apart (real time, unchanged), each labelled with the pace year then and the season.
        const samples = w.history.slice(-(Math.floor(TICKS / HISTORY_SAMPLE_TICKS) - 1));
        expect(w.history.length).toBeGreaterThan(Math.min(hist0, 59));
        expect(w.totalTicks - samples[samples.length - 1].tick!).toBeLessThan(HISTORY_SAMPLE_TICKS);
        for (let i = 1; i < samples.length; i++) expect(samples[i].tick! - samples[i - 1].tick!).toBe(HISTORY_SAMPLE_TICKS);
        const startTick = w.totalTicks - TICKS;
        for (const s of samples) {
          const k = s.tick! - startTick;
          expect(s.year).toBe(pace0 + paceRolls.filter((r) => r <= k).length);
          expect(s.season).toBe(k >= LEAD ? 'Autumn' : 'Summer');
        }
        // Rendering: the dirty list is consumed every tick, so it never saturates into a full scan per tick.
        expect(maxStale).toBe(0);
        expect(fullScans).toBeLessThan(TICKS / 3);
      }),
    SHOWCASE_SIM_TIMEOUT_MS
  );

  it(
    'a new world for 680 ticks: a season every 666 ticks, a pace year every 96, no NaN',
    () =>
      withProductionCalendar(async () => {
        const w = new WorldState('living_pantheon', 2026);
        for (const c of w.civs) c.autoBuild = false; // the clocks are the subject; keep the run cheap
        expect([w.yearLengthTicks, w.paceYearTicks, w.totalTicks]).toEqual([DEFAULT_YEAR_LENGTH_TICKS, PACE_YEAR_TICKS, 0]);
        const summerStart = calendarTickForMonthStart(4, DEFAULT_YEAR_LENGTH_TICKS);
        expect(summerStart).toBe(666);
        w.calendarTick = summerStart - 10;
        w.month = 3;
        const seasonChanges: number[] = [];
        const paceRolls: number[] = [];
        let lastSeason = w.season;
        let lastPace = w.paceYear;
        for (let k = 1; k <= 680; k++) {
          if (k % 4 === 0) await yieldToEventLoop();
          w.stepWorldTick();
          assertFinite(w, k);
          expectOneYearLabel(w);
          if (w.season !== lastSeason) {
            seasonChanges.push(k);
            lastSeason = w.season;
          }
          if (w.paceYear !== lastPace) {
            paceRolls.push(k);
            lastPace = w.paceYear;
          }
        }
        expect(seasonChanges).toEqual([10, 676]);
        expect(w.season).toBe('Autumn');
        expect(paceRolls).toEqual([96, 192, 288, 384, 480, 576, 672]);
        expect(w.paceYear).toBe(8);
        expect(formatGameDate(w.paceYear, w.season)).toBe('Year 8 · 🍂 Autumn');
      }),
    480_000 // 200-245 s in full runs on 4 cores: too close to SHOWCASE_SIM_TIMEOUT_MS (300 s)
  );
});
