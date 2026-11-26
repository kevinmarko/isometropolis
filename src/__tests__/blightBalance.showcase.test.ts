/**
 * PR #29 review #1 (blocking): urban blight ran away on the showcase city (both districts at 95-100% blight by
 * tick 30, labor staffing cut to 0.86, population falling). Service coverage now wins over threshold breaches, so
 * the showcase, a well-serviced city, must stay essentially blight-free.
 *
 * Steps the whole showcase for 60 ticks, so it is listed in HEAVY_TESTS (vitest.config.ts), passes
 * SHOWCASE_SIM_TIMEOUT_MS and yields to the event loop each tick.
 */
import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

/**
 * Bound on the average district blight. Measured after the fix: 0-3% across all 60 ticks (it was 77-100% from
 * tick 30 on before). 35% is the "blighted" status line that cuts labor staffing to 0.86, and 25% is the cut-off
 * a Heritage Quarter needs, so 10% leaves room for tuning while still failing on anything like the old runaway.
 */
const MAX_AVG_DISTRICT_BLIGHT_PCT = 10;

describe('Urban blight on the showcase metropolis', () => {
  it(
    'keeps district blight low for 60 ticks and never cuts staffing (so population cannot fall from blight)',
    async () => {
      const world = createShowcaseMetropolis();
      const civ = world.getChosenCiv();
      let peakAvg = 0;
      for (let tick = 1; tick <= 60; tick++) {
        await yieldToEventLoop();
        world.stepWorldTick();
        world.dayTime = (world.dayTime + 1.35 * 0.014) % 1;
        const report = civ.neighborhoodReport!;
        const districts = report.districtReports;
        expect(districts.length).toBeGreaterThan(0);
        const avg = districts.reduce((s, d) => s + d.blightPct, 0) / districts.length;
        peakAvg = Math.max(peakAvg, avg);
        for (const d of districts) {
          expect(d.status, `tick ${tick} ${d.districtName} at ${d.blightPct}% blight`).not.toBe('blighted');
          expect(d.laborStaffingMult, `tick ${tick} ${d.districtName}`).toBeGreaterThanOrEqual(1);
        }
        expect(report.laborStaffingMult, `tick ${tick}`).toBeGreaterThanOrEqual(1);
      }
      expect(peakAvg).toBeLessThanOrEqual(MAX_AVG_DISTRICT_BLIGHT_PCT);
    },
    SHOWCASE_SIM_TIMEOUT_MS
  );
});
