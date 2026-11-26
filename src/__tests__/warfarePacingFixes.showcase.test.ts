/**
 * The slow, whole-showcase run from warfarePacingFixes.test.ts, moved here with its assertions unchanged so that file stays in the fast tier.
 * It steps a full world for dozens of ticks (tens of seconds locally, ~2.2x that on CI), so this file is listed in
 * HEAVY_TESTS (vitest.config.ts), passes its own timeout (support/timeouts.ts) and yields to the event loop each tick
 * (support/eventLoop.ts) so vitest's 60 s worker RPC timeout cannot fire mid-test.
 */
import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { TENSION_RAID_GRACE_TICKS, invasionCooldownTicks } from '../sim/worldTension.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

describe('warfare pacing fixes (PR #22 review)', () => {
  it('showcase: first raid is not before the grace tick and raids respect the post-invasion cooldown', async () => {
    const w = createShowcaseMetropolis();
    expect(w.warfarePacingMode).toBe('dynamic_tension');
    const starts: number[] = [];
    const ends: number[] = [];
    let prev = false;
    for (let i = 0; i < 130; i++) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      w.stepWorldTick();
      w.stepRealtime(1.35);
      const active = w.invasions.some((v) => v.active);
      if (active && !prev) starts.push(w.totalTicks);
      if (!active && prev) ends.push(w.totalTicks);
      prev = active;
    }
    for (const s of starts) expect(s).toBeGreaterThanOrEqual(TENSION_RAID_GRACE_TICKS.dynamic_tension);
    // Scout alert precedes arrival by 2 ticks; the alert itself must be past the cooldown.
    const minCd = invasionCooldownTicks('dynamic_tension', 'flashpoint');
    for (let i = 1; i < starts.length; i++) {
      expect(starts[i] - ends[i - 1]).toBeGreaterThanOrEqual(minCd);
    }
  }, SHOWCASE_SIM_TIMEOUT_MS);
});
