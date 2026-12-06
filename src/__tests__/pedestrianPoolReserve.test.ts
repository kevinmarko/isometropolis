import { describe, expect, it } from 'vitest';
import { holdPedestrianReserve, splitPedestrianPool, PEDESTRIAN_POOL_SHARE } from '../render3d/dynamic/pedestrians.ts';
import { POOL_CAPS } from '../render3d/dynamic/types.ts';

const CAP = POOL_CAPS.pedestrian;

describe('splitPedestrianPool', () => {
  it('changes nothing when there is spare room', () => {
    expect(splitPedestrianPool(CAP, 100, 160, 80)).toEqual({ ambient: 160, trips: 80 });
    expect(splitPedestrianPool(CAP, CAP - Math.ceil(240 * PEDESTRIAN_POOL_SHARE), 160, 80)).toEqual({ ambient: 160, trips: 80 });
  });

  it('keeps the pedestrian-pool share of ambient + trips within the remaining cap', () => {
    for (const reserved of [300, 400, 450, 480, 600]) {
      const s = splitPedestrianPool(CAP, reserved, 160, 80);
      expect((s.ambient + s.trips) * PEDESTRIAN_POOL_SHARE + reserved).toBeLessThanOrEqual(Math.max(CAP, reserved));
    }
    expect(splitPedestrianPool(CAP, 400, 160, 80).ambient).toBeGreaterThan(0);
  });

  it('thins monotonically as the reserve grows', () => {
    let prev = Infinity;
    for (let r = 250; r <= 520; r += 8) {
      const s = splitPedestrianPool(CAP, r, 160, 80);
      expect(s.ambient).toBeLessThanOrEqual(prev);
      prev = s.ambient;
    }
  });

  it('is identical on repeated calls with the held value (no flip on a +-1 wobble)', () => {
    // the manager passes the held, step-rounded reserve: 272 and 273 both hold at 288
    const held = Math.ceil(273 / 16) * 16;
    const a = splitPedestrianPool(CAP, held, 160, 80);
    expect(splitPedestrianPool(CAP, held, 160, 80)).toEqual(a);
  });
});

describe('holdPedestrianReserve', () => {
  it('holds steady while the reserve wobbles by a walker', () => {
    // the first rise to 273 lifts the hold one step; after that the wobble changes nothing
    let held = holdPedestrianReserve(0, 273);
    for (const r of [272, 273, 271, 273, 272, 270]) {
      expect(holdPedestrianReserve(held, r)).toBe(held);
      held = holdPedestrianReserve(held, r);
    }
  });

  it('follows a rise at once and a large drop only', () => {
    expect(holdPedestrianReserve(272, 300)).toBe(304);
    expect(holdPedestrianReserve(304, 280)).toBe(304);
    expect(holdPedestrianReserve(304, 200)).toBe(208);
  });
});
