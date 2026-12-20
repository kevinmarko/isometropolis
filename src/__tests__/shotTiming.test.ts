import { describe, expect, it } from 'vitest';
import {
  LANDING_SEC,
  MAX_LANDING_SHARE,
  flightEnd,
  flightProgressAt,
  hasStarted,
  landingProgressAt,
  landingSecOf,
  projectileKindOf,
  shotLifeSec,
} from '../sim/war/shotTiming.ts';
import type { ProjectileKind, VisualEffect } from '../types.ts';

const KINDS: ProjectileKind[] = ['arrow', 'bolt', 'stone', 'shell', 'spell', 'cannonball'];

function shot(kind: ProjectileKind | undefined, maxTimer: number, over: Partial<VisualEffect> = {}): VisualEffect {
  return { id: 1, type: 'projectile', projectileKind: kind, x: 1, y: 1, x2: 6, y2: 1, timer: maxTimer, maxTimer, ...over };
}

describe('shot timing: a shot flies first and lands after (sim/war/shotTiming.ts)', () => {
  it('gives every kind a landing, and heavy shots a longer one than arrows', () => {
    for (const k of KINDS) expect(LANDING_SEC[k], k).toBeGreaterThan(0);
    for (const heavy of ['stone', 'shell', 'cannonball'] as const) expect(LANDING_SEC[heavy]).toBeGreaterThanOrEqual(0.4);
    expect(LANDING_SEC.arrow).toBeLessThanOrEqual(0.15);
  });

  it('adds the landing to the flight the sim chose, so the shot flies exactly as long as it did before', () => {
    expect(shotLifeSec('stone', 0.42)).toBeCloseTo(0.42 + LANDING_SEC.stone, 12);
    for (const k of KINDS) {
      const life = shotLifeSec(k, 0.3);
      expect(flightEnd(shot(k, life)) * life, k).toBeCloseTo(0.3, 9); // touchdown is exactly when the flight ends
    }
  });

  it('touches down at the end of the flight and spends the rest of the life landing', () => {
    const fx = shot('shell', shotLifeSec('shell', 0.42));
    const end = flightEnd(fx);
    expect(end).toBeGreaterThan(0.3);
    expect(end).toBeLessThan(0.6);
    expect(flightProgressAt(fx, 0)).toBe(0);
    expect(flightProgressAt(fx, end / 2)).toBeCloseTo(0.5, 9);
    expect(flightProgressAt(fx, end)).toBe(1);
    expect(flightProgressAt(fx, 1)).toBe(1); // it stays at the target once landed
    expect(landingProgressAt(fx, end - 1e-6)).toBe(0); // nothing lands in the air
    expect(landingProgressAt(fx, end)).toBe(0);
    expect(landingProgressAt(fx, (end + 1) / 2)).toBeCloseTo(0.5, 9);
    expect(landingProgressAt(fx, 1)).toBe(1);
  });

  it('never lets a landing eat more than MAX_LANDING_SHARE of an effect that was spawned short', () => {
    for (const k of KINDS) {
      for (const life of [0.05, 0.2, 0.4]) {
        const end = flightEnd(shot(k, life));
        expect(end, `${k} ${life}`).toBeGreaterThanOrEqual(1 - MAX_LANDING_SHARE - 1e-12);
        expect(end, `${k} ${life}`).toBeLessThan(1);
      }
    }
  });

  it('treats anything that is not a flying shot as all flight with no landing (nothing to land)', () => {
    const wave: VisualEffect = { id: 2, type: 'shockwave', x: 1, y: 1, timer: 0.38, maxTimer: 0.38 };
    expect(projectileKindOf(wave)).toBeNull();
    expect(landingSecOf(wave)).toBe(0);
    expect(flightEnd(wave)).toBe(1);
    expect(landingProgressAt(wave, 0.9)).toBe(0);
    // an impact-only projectile (no kind, no target) has no flight either
    const bare = shot(undefined, 0.3, { x2: undefined, y2: undefined });
    expect(projectileKindOf(bare)).toBeNull();
    expect(flightEnd(bare)).toBe(1);
    // an effect with no life cannot divide by zero
    expect(flightEnd(shot('stone', 0))).toBe(1);
    expect(Number.isFinite(flightProgressAt(shot('stone', 0), 0.5))).toBe(true);
  });

  it('reads a projectile with a target but no kind as an arrow', () => {
    expect(projectileKindOf(shot(undefined, 0.3))).toBe('arrow');
    expect(landingSecOf(shot(undefined, 0.3))).toBe(LANDING_SEC.arrow);
  });

  it('clamps progress that is out of range instead of returning nonsense', () => {
    const fx = shot('stone', 0.97);
    for (const t of [-1, -0.0001, 1.0001, 5, Number.NaN]) {
      const f = flightProgressAt(fx, t);
      const l = landingProgressAt(fx, t);
      expect(f >= 0 && f <= 1 || Number.isNaN(f), `flight @${t}`).toBe(true);
      expect(l >= 0 && l <= 1 || Number.isNaN(l), `landing @${t}`).toBe(true);
    }
  });

  it('says an effect has begun unless its timer is still above its maxTimer', () => {
    expect(hasStarted({ timer: 0.38, maxTimer: 0.38 })).toBe(true);
    expect(hasStarted({ timer: 0.1, maxTimer: 0.38 })).toBe(true);
    expect(hasStarted({ timer: 0.8, maxTimer: 0.38 })).toBe(false); // spawned with a 0.42 s wait
    expect(hasStarted({ timer: 0.380001, maxTimer: 0.38 })).toBe(false);
  });
});
