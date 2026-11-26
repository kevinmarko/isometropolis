/**
 * The slow, whole-showcase run from aiRivalry.test.ts, moved here with its assertions unchanged so that file stays in the fast tier.
 * It steps a full world for dozens of ticks (tens of seconds locally, ~2.2x that on CI), so this file is listed in
 * HEAVY_TESTS (vitest.config.ts), passes its own timeout (support/timeouts.ts) and yields to the event loop each tick
 * (support/eventLoop.ts) so vitest's 60 s worker RPC timeout cannot fire mid-test.
 */
import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

describe('AI rivalry: new-game grace and peace offers', () => {
  it('the default showcase sees no war on the player for 120 ticks', async () => {
    const w = createShowcaseMetropolis();
    const player = w.chosenCivId;
    for (let i = 0; i < 120; i++) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      w.stepWorldTick();
      w.stepRealtime(1.35);
      for (const c of w.civs) {
        if (c.id !== player) expect(c.relations[player] ?? 'neutral').not.toBe('war');
      }
    }
  }, SHOWCASE_SIM_TIMEOUT_MS);
});
