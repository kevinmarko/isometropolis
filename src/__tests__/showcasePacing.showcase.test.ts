/**
 * The two slow default-showcase runs from aiRivalry.test.ts and warfarePacingFixes.test.ts, sharing one simulation.
 *
 * Both built the showcase and looped `stepWorldTick()` + `stepRealtime(1.35)`, the same calls in the same order, for
 * 120 and 130 ticks (~71 s and ~76 s locally). The run is deterministic (two independent runs agree on every observed
 * value, down to the treasury), so one recorded 120-tick run serves both checks: ~36 s instead of ~147 s.
 *
 * Like the other `*.showcase.test.ts` files it is in HEAVY_TESTS (vitest.config.ts), passes its own timeout
 * (support/timeouts.ts) and yields to the event loop each tick (support/eventLoop.ts).
 *
 * The rules themselves have focused tests: the player's new-game grace in aiRivalry.test.ts ("no AI declares on the
 * player before the grace tick, but does right after") and the post-invasion cooldown in warfarePacingFixes.test.ts
 * ("a new alert is blocked inside the post-invasion cooldown"). These checks confirm the real default game behaves
 * that way end to end.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { TENSION_RAID_GRACE_TICKS, invasionCooldownTicks } from '../sim/worldTension.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

const TICKS = 120;

describe('default showcase pacing (one shared 120-tick run)', () => {
  let pacingMode = '';
  /** World ticks at which some AI civ was at war with the player. */
  const warOnPlayerTicks: number[] = [];
  /** World ticks at which an invasion became active / stopped being active. */
  const raidStarts: number[] = [];
  const raidEnds: number[] = [];

  beforeAll(async () => {
    const w = createShowcaseMetropolis();
    pacingMode = w.warfarePacingMode;
    const player = w.chosenCivId;
    let prev = false;
    for (let i = 0; i < TICKS; i++) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      w.stepWorldTick();
      w.stepRealtime(1.35);
      if (w.civs.some((c) => c.id !== player && (c.relations[player] ?? 'neutral') === 'war')) {
        warOnPlayerTicks.push(w.totalTicks);
      }
      const active = w.invasions.some((v) => v.active);
      if (active && !prev) raidStarts.push(w.totalTicks);
      if (!active && prev) raidEnds.push(w.totalTicks);
      prev = active;
    }
  }, SHOWCASE_SIM_TIMEOUT_MS);

  it('the default showcase sees no war on the player for 120 ticks', () => {
    expect(warOnPlayerTicks).toEqual([]);
  });

  it('showcase: a raid does come, not before the grace tick, and repeat raids respect the post-invasion cooldown', () => {
    expect(pacingMode).toBe('dynamic_tension');
    // The old 130-tick version passed even with no raid at all: in the current balance the only raid starts at
    // tick 56 (grace 54) and outlasts the window, so its cooldown loop never ran. Require that a raid is seen.
    expect(raidStarts.length).toBeGreaterThan(0);
    for (const s of raidStarts) expect(s).toBeGreaterThanOrEqual(TENSION_RAID_GRACE_TICKS.dynamic_tension);
    // Scout alert precedes arrival by 2 ticks; the alert itself must be past the cooldown.
    const minCd = invasionCooldownTicks('dynamic_tension', 'flashpoint');
    for (let i = 1; i < raidStarts.length; i++) {
      expect(raidStarts[i] - raidEnds[i - 1]).toBeGreaterThanOrEqual(minCd);
    }
  });
});
