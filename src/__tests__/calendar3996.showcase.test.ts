/**
 * The showcase on the production calendar (3996-tick year), across a season boundary
 * (docs/reviews/calendar-pacing-review.md #3).
 *
 * Every other suite runs on the classic 12-tick year (src/test/vitestSetup.ts), where `year === paceYear` on every
 * tick, so they cannot see a rule on the wrong clock or anything that only happens on long seasons. This run checks,
 * at the real default: no NaN in the calendar or the economy, exactly one season change at the boundary, the visible
 * calendar barely moving while the pace clock runs 12 ticks a year, history samples and pace-year gates landing on
 * the exact tick, and a renderer consuming the dirty list each tick never falling behind (no stale chunks).
 */
import { describe, expect, it } from 'vitest';
import { CALENDAR_DEFAULTS, CLASSIC_YEAR_TICKS, DEFAULT_YEAR_LENGTH_TICKS, calendarTickForMonthStart } from '../sim/calendar.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { collectChunksToEnqueueOnDirty, computeChunkSignature, type DirtyChunkSyncState } from '../render3d/renderer3d.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

const TICKS = 150;
/** Start this many ticks before Summer → Autumn so the run crosses one season boundary. */
const LEAD = 60;

describe('showcase on the production 3996-tick calendar', () => {
  it(
    `${TICKS} ticks across Summer → Autumn: seasons, pace clock, no NaN, dirty list kept up`,
    async () => {
      const prevDefault = CALENDAR_DEFAULTS.yearLengthTicks;
      CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
      try {
        const w = createShowcaseMetropolis();
        expect(w.yearLengthTicks).toBe(DEFAULT_YEAR_LENGTH_TICKS);
        const autumnStart = calendarTickForMonthStart(7, DEFAULT_YEAR_LENGTH_TICKS);
        w.setCalendarDate(w.year, 6);
        w.calendarTick = autumnStart - LEAD; // still in month 6, so `month` agrees
        expect([w.month, w.season]).toEqual([6, 'Summer']);
        const year0 = w.year;
        const pace0 = { year: w.paceYear, month: w.paceMonth };
        // A pace-year gate a few years out, as raid gates and cooldowns are written.
        const gateYear = w.paceYear + 5;
        const gateTicks = w.ticksUntilPaceYear(gateYear);
        expect(gateTicks).toBeGreaterThan(48);
        expect(gateTicks).toBeLessThan(TICKS);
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
        let lastSeason = w.season;
        let gateOpenedAt = -1;
        let fullScans = 0;
        let maxStale = 0;
        for (let k = 1; k <= TICKS; k++) {
          await yieldToEventLoop();
          w.stepWorldTick();

          const c = w.getChosenCiv();
          for (const v of [w.calendarTick, w.month, w.year, w.paceYear, w.paceMonth, w.getYearFraction(), w.getSeasonProgress(), c.food, c.gold, c.population]) {
            if (!Number.isFinite(v)) throw new Error(`NaN after tick ${k}`);
          }
          expect(w.getYearFraction()).toBeGreaterThanOrEqual(0);
          expect(w.getYearFraction()).toBeLessThan(1);
          if (w.season !== lastSeason) {
            seasonChanges.push(`${k}:${lastSeason}->${w.season}`);
            lastSeason = w.season;
          }
          if (gateOpenedAt < 0 && w.paceYear >= gateYear) gateOpenedAt = k;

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

        // Seasons: one change, exactly at the boundary; the calendar year does not roll.
        expect(seasonChanges).toEqual([`${LEAD}:Summer->Autumn`]);
        expect(w.year).toBe(year0);
        expect(w.calendarTick).toBe(autumnStart - LEAD + TICKS);
        // Pace clock: 12 ticks a year, so gates written in years fire on the same tick as on the old calendar.
        expect((w.paceYear - pace0.year) * CLASSIC_YEAR_TICKS + (w.paceMonth - pace0.month)).toBe(TICKS);
        expect(gateOpenedAt).toBe(gateTicks);
        const samples = w.history.slice(-(Math.floor(TICKS / CLASSIC_YEAR_TICKS) - 1));
        expect(w.history.length).toBeGreaterThan(Math.min(hist0, 59));
        expect(w.totalTicks - samples[samples.length - 1].tick!).toBeLessThan(CLASSIC_YEAR_TICKS);
        for (let i = 1; i < samples.length; i++) expect(samples[i].tick! - samples[i - 1].tick!).toBe(CLASSIC_YEAR_TICKS);
        // Every sample in the run carries the slow calendar's date (a label), not the pace year.
        expect(samples.every((s) => s.year === year0)).toBe(true);
        // Rendering: the dirty list is consumed every tick, so it never saturates into a full scan per tick.
        expect(maxStale).toBe(0);
        expect(fullScans).toBeLessThan(TICKS / 3);
      } finally {
        CALENDAR_DEFAULTS.yearLengthTicks = prevDefault;
      }
    },
    SHOWCASE_SIM_TIMEOUT_MS
  );
});
