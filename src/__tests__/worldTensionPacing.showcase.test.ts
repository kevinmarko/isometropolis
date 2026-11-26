/**
 * The slow, whole-showcase run from worldTensionPacing.test.ts, moved here with its assertions unchanged so that file stays in the fast tier.
 * It steps a full world for dozens of ticks (tens of seconds locally, ~2.2x that on CI), so this file is listed in
 * HEAVY_TESTS (vitest.config.ts), passes its own timeout (support/timeouts.ts) and yields to the event loop each tick
 * (support/eventLoop.ts) so vitest's 60 s worker RPC timeout cannot fire mid-test.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { WARFARE_PACING_DEFS } from '../sim/worldTension.ts';
import { stripChosenGarrison } from './support/garrison.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

describe('World Tension, Early Scout Warnings & Warfare Pacing Modes', () => {
  it('suppresses random auto-invasions across 40+ ticks in peaceful_builder while still allowing explicit triggerInvasion', async () => {
    const world = new WorldState('living_pantheon', 202);
    const chosen = world.getChosenCiv();
    chosen.autoBuild = false;
    stripChosenGarrison(world);
    chosen.era = 4;
    chosen.gold = 2000;
    chosen.wonderBuilt = true;
    world.paceYear = 8; // pace-clock year: the gates written in years (sim/calendar.ts)

    world.setWarfarePacingMode('peaceful_builder');
    expect(world.warfarePacingMode).toBe('peaceful_builder');
    expect(WARFARE_PACING_DEFS.peaceful_builder.allowAutoSpawn).toBe(false);
    expect(world.getWorldTension().score).toBeLessThanOrEqual(20);
    expect(world.getWorldTension().tier).toBe('serene');

    for (let i = 0; i < 60; i++) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      chosen.gold = 2000;
      world.stepWorldTick();
      expect(world.pendingScoutAlert).toBeNull();
      expect(world.getActiveInvasionEvent()).toBeNull();
    }
    expect(world.invasions.length).toBe(0);

    // Explicit manual trial still works 100% immediately
    const manualInvasion = world.triggerInvasion('warband');
    expect(manualInvasion).not.toBeNull();
    expect(manualInvasion!.kind).toBe('warband');
    expect(world.getActiveInvasionEvent()?.id).toBe(manualInvasion!.id);
  }, SHOWCASE_SIM_TIMEOUT_MS);
});
