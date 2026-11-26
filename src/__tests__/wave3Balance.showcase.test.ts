/**
 * PR #29 balance on the showcase metropolis, from one shared 60-tick run:
 * - review #1 (blocking): urban blight ran away (95-100% district blight by tick 30, labor staffing 0.86).
 *   Service coverage now wins over threshold breaches, so this well-serviced city stays essentially blight-free.
 * - follow-up: transit contagion ran away (126 spreads in 60 ticks, 27 of 28 chronicle lines, reinfecting the
 *   same tiles up to 7 times) and plague crashed health and population. Outbreaks are now capped, burn out and
 *   post one headline, and plague's health hit scales with city size.
 *
 * Steps the whole showcase for 60 ticks, so it is listed in HEAVY_TESTS (vitest.config.ts), passes
 * SHOWCASE_SIM_TIMEOUT_MS and yields to the event loop each tick.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { CONTAGION_MAX_SPREADS_PER_OUTBREAK } from '../sim/disasters.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

/**
 * Bound on the average district blight. Measured after the fix: 0-3% across all 60 ticks (it was 77-100% from
 * tick 30 on before). 35% is the "blighted" status line that cuts labor staffing to 0.86, and 25% is the cut-off
 * a Heritage Quarter needs, so 10% leaves room for tuning while still failing on anything like the old runaway.
 */
const MAX_AVG_DISTRICT_BLIGHT_PCT = 10;

/**
 * Bound on transit-contagion spreads in 60 ticks. Measured after the fix: 2 (one outbreak). Before: 126.
 * With a per-outbreak cap and a cooldown, at most two outbreaks fit in 60 ticks.
 */
const MAX_CONTAGION_SPREADS = 2 * CONTAGION_MAX_SPREADS_PER_OUTBREAK;

interface RunStats {
  districtFailures: string[];
  peakAvgBlight: number;
  minCivLabor: number;
  contagionSpreads: number;
  outbreakHeadlines: number;
  spreadHeadlines: number;
  popAt10: number;
  minPopAfter10: number;
  popAt60: number;
  minHealthAfter10: number;
}

describe('PR #29 balance on the showcase metropolis (60 ticks)', () => {
  let stats: RunStats;

  beforeAll(async () => {
    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();
    const headlines: string[] = [];
    const addChronicle = world.addChronicle.bind(world);
    world.addChronicle = (text, severity, focus) => {
      headlines.push(text);
      return addChronicle(text, severity, focus);
    };
    stats = {
      districtFailures: [],
      peakAvgBlight: 0,
      minCivLabor: Infinity,
      contagionSpreads: 0,
      outbreakHeadlines: 0,
      spreadHeadlines: 0,
      popAt10: 0,
      minPopAfter10: Infinity,
      popAt60: 0,
      minHealthAfter10: Infinity,
    };
    for (let tick = 1; tick <= 60; tick++) {
      await yieldToEventLoop();
      const spreadsBefore = civ.contagionOutbreakSpreads ?? 0;
      world.stepWorldTick();
      world.dayTime = (world.dayTime + 1.35 * 0.014) % 1;
      const spreadsAfter = civ.contagionOutbreakSpreads ?? 0;
      // The counter only rises during an outbreak and resets to 0 when it burns out
      if (spreadsAfter > spreadsBefore) stats.contagionSpreads += spreadsAfter - spreadsBefore;

      const report = civ.neighborhoodReport!;
      const districts = report.districtReports;
      if (districts.length === 0) stats.districtFailures.push(`tick ${tick}: no district reports`);
      const avg = districts.reduce((s, d) => s + d.blightPct, 0) / Math.max(1, districts.length);
      stats.peakAvgBlight = Math.max(stats.peakAvgBlight, avg);
      for (const d of districts) {
        if (d.status === 'blighted' || d.laborStaffingMult < 1) {
          stats.districtFailures.push(`tick ${tick} ${d.districtName}: ${d.blightPct}% ${d.status} x${d.laborStaffingMult}`);
        }
      }
      stats.minCivLabor = Math.min(stats.minCivLabor, report.laborStaffingMult);

      if (tick === 10) stats.popAt10 = civ.population;
      if (tick >= 10) {
        stats.minPopAfter10 = Math.min(stats.minPopAfter10, civ.population);
        stats.minHealthAfter10 = Math.min(stats.minHealthAfter10, civ.health);
      }
    }
    stats.popAt60 = civ.population;
    stats.outbreakHeadlines = headlines.filter((t) => t.startsWith('Plague outbreak')).length;
    stats.spreadHeadlines = headlines.filter((t) => /spread plague|carried plague/.test(t)).length;
  }, SHOWCASE_SIM_TIMEOUT_MS);

  it('keeps district blight low and never cuts staffing (so population cannot fall from blight)', () => {
    expect(stats.districtFailures).toEqual([]);
    expect(stats.minCivLabor).toBeGreaterThanOrEqual(1);
    expect(stats.peakAvgBlight).toBeLessThanOrEqual(MAX_AVG_DISTRICT_BLIGHT_PCT);
  });

  it('sees few transit-contagion spreads, one headline per outbreak, and no population fall from plague', () => {
    expect(stats.contagionSpreads).toBeLessThanOrEqual(MAX_CONTAGION_SPREADS);
    expect(stats.outbreakHeadlines).toBeLessThanOrEqual(2);
    expect(stats.spreadHeadlines).toBe(stats.outbreakHeadlines); // no per-spread lines any more
    // Population is fully grown by tick 10; plague must not push it back down afterwards
    expect(stats.popAt10).toBeGreaterThan(3000);
    expect(stats.minPopAfter10).toBeGreaterThanOrEqual(stats.popAt10);
    expect(stats.popAt60).toBeGreaterThanOrEqual(stats.popAt10);
    // Health stays above 25, the line below which residents start leaving
    expect(stats.minHealthAfter10).toBeGreaterThanOrEqual(25);
  });
});
