import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import {
  CinematicFlyover,
  buildFlyoverWaypoints,
  tiltShiftGradientStops,
} from '../render3d/cinematicCamera.ts';

describe('CinematicFlyover & Tilt-Shift', () => {
  it('discovers distinct waypoints on a developed showcase city and handles a fresh town', () => {
    const fresh = new WorldState('living_pantheon', 11);
    const freshStops = buildFlyoverWaypoints(fresh);
    expect(freshStops.length).toBeGreaterThanOrEqual(2);
    expect(freshStops.some((s) => s.id === 'panorama')).toBe(true);

    const city = createShowcaseMetropolis();
    const stops = buildFlyoverWaypoints(city);
    expect(stops.length).toBeGreaterThanOrEqual(3);
    expect(stops[stops.length - 1].id).toBe('panorama');
    for (const s of stops) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
      expect(s.zoom).toBeGreaterThan(0.4);
    }
  });

  it('interpolates camera position, zoom, and yaw smoothly and supports skip and reducedMotion', () => {
    const city = createShowcaseMetropolis();
    const fly = new CinematicFlyover();
    const cam = { x: 0, y: 0, zoom: 1.38, rotation: 0 as const };
    expect(fly.start(city, cam)).toBe(true);
    const r0 = fly.step(0.5, cam, false);
    expect(r0.active).toBe(true);
    expect(Number.isFinite(cam.x) && Number.isFinite(cam.y) && Number.isFinite(cam.zoom)).toBe(true);
    expect(Number.isFinite(r0.yaw)).toBe(true);

    fly.nextStop(cam);
    expect(fly.currentStopIndex).toBe(1 % fly.stopCount);
    fly.prevStop(cam);
    expect(fly.currentStopIndex).toBe(0);

    const rRed = fly.step(0.1, cam, true);
    expect(rRed.yaw).toBe(0);

    // Rotation-aware camera projection: rot 1 differs from rot 0 for off-center waypoints
    const rot0Cam = { x: 0, y: 0, zoom: 1.38, rotation: 0 as const };
    const rot1Cam = { x: 0, y: 0, zoom: 1.38, rotation: 1 as const };
    fly.start(city, rot0Cam);
    fly.step(0.1, rot0Cam, true);
    fly.start(city, rot1Cam);
    fly.step(0.1, rot1Cam, true);
    expect(rot1Cam.x === rot0Cam.x && rot1Cam.y === rot0Cam.y).toBe(false);

    fly.stop();
    expect(fly.step(0.1, cam, false).active).toBe(false);
  });

  it('computes clamped tilt-shift gradient stops with exact backward-compatible defaults', () => {
    expect(tiltShiftGradientStops()).toEqual({ topClear: 0.3, botClear: 0.7 });
    expect(tiltShiftGradientStops(50, 40)).toEqual({ topClear: 0.3, botClear: 0.7 });
    const topShifted = tiltShiftGradientStops(20, 30);
    expect(topShifted.topClear).toBeLessThan(topShifted.botClear);
    expect(topShifted.topClear).toBeGreaterThanOrEqual(0.04);
    expect(topShifted.botClear).toBeLessThanOrEqual(0.96);
  });
});
