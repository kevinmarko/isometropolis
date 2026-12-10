import { describe, expect, it } from 'vitest';
import {
  MAX_TICK_DEFER_SEC,
  SHADOW_PAN_MIN_FRAMES,
  nextMacroAccum,
  normalMacroCap,
  shadowTargetRefreshDue,
  shouldDeferMacroTick,
} from '../sim/tickDeferral.ts';

/** Mirrors the main.ts loop: returns the frame indices on which a macro tick ran. */
function simulate(frames: number, dt: number, tick: number, interactiveAt: (f: number) => boolean): number[] {
  let accum = 0;
  const ran: number[] = [];
  for (let f = 0; f < frames; f++) {
    const inter = interactiveAt(f);
    accum = nextMacroAccum(accum, dt, tick, inter);
    if (accum >= tick && !shouldDeferMacroTick(inter, accum, tick)) {
      accum -= tick;
      ran.push(f);
    }
  }
  return ran;
}

describe('macro tick deferral', () => {
  it('does nothing when the camera is idle', () => {
    expect(shouldDeferMacroTick(false, 5, 1.35)).toBe(false);
    expect(nextMacroAccum(1.3, 0.1, 1.35, false)).toBeCloseTo(1.4, 5);
    expect(nextMacroAccum(2.0, 0.1, 1.35, false)).toBeCloseTo(normalMacroCap(1.35), 5); // old cap preserved
  });

  it('idle timing matches the old loop exactly', () => {
    const ran = simulate(600, 1 / 60, 1.35, () => false);
    // one tick per 1.35 s = every 81 frames
    expect(ran.length).toBe(Math.floor(600 / 81));
  });

  it('holds a due tick while interactive, then runs it', () => {
    const tick = 1.35;
    const ran = simulate(60 * 4, 1 / 60, tick, (f) => f < 60 * 2); // pan for the first 2 s
    expect(ran[0]).toBeGreaterThanOrEqual(60 * 1.35);
    expect(ran.some((f) => f < 60 * 1.35)).toBe(false);
  });

  it('never stalls under continuous panning (bounded delay)', () => {
    const tick = 1.35;
    const ran = simulate(60 * 10, 1 / 60, tick, () => true);
    expect(ran.length).toBeGreaterThan(0);
    const first = ran[0] / 60;
    expect(first).toBeLessThanOrEqual(tick + MAX_TICK_DEFER_SEC + 0.1);
    // later gaps stay close to one tick on average: no ticks are lost
    const total = 10 / tick;
    expect(ran.length).toBeGreaterThanOrEqual(Math.floor(total) - 1);
  });

  it('does not drop ticks on release: catches up one per frame', () => {
    const tick = 0.34; // top speed
    const ran = simulate(60 * 3, 1 / 60, tick, (f) => f < 60 * 1.0);
    const perFrame = new Set(ran);
    expect(perFrame.size).toBe(ran.length); // at most one per frame
    expect(ran.length).toBeGreaterThanOrEqual(Math.floor(3 / tick) - 1);
  });
});

describe('shadow target refresh throttle', () => {
  it('refreshes on any move when not interactive', () => {
    expect(shadowTargetRefreshDue(0.02, 0.01, false, 0, 30)).toBe(true);
    expect(shadowTargetRefreshDue(0.005, 0.01, false, 99, 30)).toBe(false);
  });

  it('throttles to one per few frames while panning', () => {
    expect(shadowTargetRefreshDue(0.5, 0.01, true, 1, 30)).toBe(false);
    expect(shadowTargetRefreshDue(0.5, 0.01, true, SHADOW_PAN_MIN_FRAMES, 30)).toBe(true);
  });

  it('refreshes at once when the stale window would clip the view', () => {
    expect(shadowTargetRefreshDue(30 * 0.5, 0.01, true, 0, 30)).toBe(true);
  });

  it('final refresh happens as soon as panning stops', () => {
    expect(shadowTargetRefreshDue(0.5, 0.01, false, 0, 30)).toBe(true);
  });
});
