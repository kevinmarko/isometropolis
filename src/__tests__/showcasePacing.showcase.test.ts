import { beforeAll, describe, expect, it } from 'vitest';
import { CALENDAR_DEFAULTS, DEFAULT_YEAR_LENGTH_TICKS, PACE_YEAR_TICKS } from '../sim/calendar.ts';
import type { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { TENSION_RAID_GRACE_TICKS, invasionCooldownTicks } from '../sim/worldTension.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

/**
 * Integration checks on the default showcase start, run as one shared simulation.
 *
 * These two checks used to live in aiRivalry.test.ts (120 ticks) and warfarePacingFixes.test.ts (130 ticks), then in
 * aiRivalry.showcase.test.ts and warfarePacingFixes.showcase.test.ts (heavy tier). Each
 * built the showcase and looped `stepWorldTick()` + `stepRealtime(1.35)` itself, the same calls in the same order,
 * at about 0.28 s per tick: roughly 70 s each under 4 workers. The run is deterministic (two independent runs agree
 * on every observed value, down to the treasury), so one recorded run serves both checks: 120 simulated ticks
 * instead of 250.
 *
 * The rules themselves have focused tests: the player's new-game grace in aiRivalry.test.ts ("no AI declares on
 * the player before the grace tick, but does right after") and the post-invasion cooldown in
 * warfarePacingFixes.test.ts ("a new alert is blocked inside the post-invasion cooldown"). These checks confirm the
 * real default game behaves that way end to end.
 */
/** Long enough that a raid is seen whichever way the RNG stream falls (past the 4th 54-tick periodic check at 216+2); the no-war check still covers only the first WAR_WINDOW. */
const TICKS = 230;
const WAR_WINDOW = 120;

interface ShowcaseObservation {
  /** World ticks at which some AI civ was at war with the player (empty when there was never such a war). */
  warOnPlayerTicks: number[];
  /** World ticks at which an invasion became active / stopped being active. */
  raidStarts: number[];
  raidEnds: number[];
}

function observe(w: WorldState, obs: ShowcaseObservation, prevActive: boolean): boolean {
  const player = w.chosenCivId;
  if (w.civs.some((c) => c.id !== player && (c.relations[player] ?? 'neutral') === 'war')) {
    obs.warOnPlayerTicks.push(w.totalTicks);
  }
  const active = w.invasions.some((v) => v.active);
  if (active && !prevActive) obs.raidStarts.push(w.totalTicks);
  if (!active && prevActive) obs.raidEnds.push(w.totalTicks);
  return active;
}

describe('default showcase pacing (one shared 230-tick run)', () => {
  let obs: ShowcaseObservation;
  let pacingMode: string;
  let startTick = 0;

  beforeAll(async () => {
    // Run under the real default production calendar (2664-tick year / 96-tick pace year) so this end-to-end
    // pacing check exercises the actual default game rather than Vitest's compressed 12-tick season override.
    const prevYear = CALENDAR_DEFAULTS.yearLengthTicks;
    const prevPace = CALENDAR_DEFAULTS.paceYearTicks;
    CALENDAR_DEFAULTS.yearLengthTicks = DEFAULT_YEAR_LENGTH_TICKS;
    CALENDAR_DEFAULTS.paceYearTicks = PACE_YEAR_TICKS;
    let w: WorldState;
    try {
      w = createShowcaseMetropolis();
    } finally {
      CALENDAR_DEFAULTS.yearLengthTicks = prevYear;
      CALENDAR_DEFAULTS.paceYearTicks = prevPace;
    }
    pacingMode = w.warfarePacingMode;
    startTick = w.totalTicks;
    obs = { warOnPlayerTicks: [], raidStarts: [], raidEnds: [] };
    let active = false;
    for (let i = 0; i < TICKS; i++) {
      w.stepWorldTick();
      w.stepRealtime(1.35);
      active = observe(w, obs, active);
      // A whole-city tick is ~0.3 s; yield so the worker's 60 s RPC timeout cannot fire (support/eventLoop.ts).
      await yieldToEventLoop();
    }
  }, SHOWCASE_SIM_TIMEOUT_MS);

  it('the default showcase sees no war on the player for 120 ticks', () => {
    expect(obs.warOnPlayerTicks.filter((t) => t <= startTick + WAR_WINDOW)).toEqual([]);
  });

  it('showcase: a raid does come, not before the grace tick, and repeat raids respect the post-invasion cooldown', () => {
    expect(pacingMode).toBe('dynamic_tension');
    // The old 130-tick version could pass with no raid at all. In the current balance the first raid starts at
    // tick 56 (grace 54) and outlasts the window, so require that one is seen.
    expect(obs.raidStarts.length).toBeGreaterThan(0);
    for (const s of obs.raidStarts) expect(s).toBeGreaterThanOrEqual(TENSION_RAID_GRACE_TICKS.dynamic_tension);
    // Scout alert precedes arrival by 2 ticks; the alert itself must be past the cooldown.
    const minCd = invasionCooldownTicks('dynamic_tension', 'flashpoint');
    for (let i = 1; i < obs.raidStarts.length; i++) {
      expect(obs.raidStarts[i] - obs.raidEnds[i - 1]).toBeGreaterThanOrEqual(minCd);
    }
  });
});
