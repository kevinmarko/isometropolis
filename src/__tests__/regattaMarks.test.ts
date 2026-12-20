/**
 * Regatta boats at the course marks: the POSITION of a racing boat, not just its heading, must swing round a buoy without a
 * snap. A boat sits on its lane at a sideways offset from the course line; if that offset were taken square to the raw
 * segment (the course polyline's own normal) it would flip a quarter turn the instant the boat passed the buoy, a hop of
 * about 0.8 tile for the outermost lane. The pose turns the offset with the same eased heading the bow uses instead, so the
 * fleet swings round together (`regattaBoatPoseOn` in render3d/dynamic/eventFxLogic.ts). Pure maths, no renderer.
 */
import { describe, expect, it } from 'vitest';
import {
  REGATTA_FLEET,
  regattaBoatPose,
  regattaLap,
  regattaLoop,
  polylineAt,
  type PolyPose,
  type Polyline,
} from '../render3d/dynamic/eventFxLogic.ts';
import type { Coord } from '../types.ts';

/** Four marks: east, then three turns of roughly a right angle. */
const COURSE: Coord[] = [
  { x: 100, y: 100 },
  { x: 112, y: 100 },
  { x: 112, y: 110 },
  { x: 100, y: 108 },
];
/** A tighter dog-leg: the bow turns through more than a right angle at the second mark. */
const SHARP: Coord[] = [
  { x: 100, y: 100 },
  { x: 112, y: 100 },
  { x: 104, y: 106 },
  { x: 100, y: 112 },
];

const WINNER = 3;
const base: PolyPose = { x: 0, z: 0, hx: 0, hz: 1 };

/** Lane of boat `b` on the start line, signed (the way the pose spreads the fleet: 0.16 tile apart). */
const laneOf = (b: number): number => (b - (REGATTA_FLEET - 1) / 2) * 0.16;

/** Where the course line is under boat `b` at race `progress`. */
function courseUnder(loop: Polyline, b: number, progress: number): { x: number; z: number; dist: number } {
  const dist = regattaLap(b, progress, WINNER) * loop.length;
  polylineAt(loop, dist, base);
  return { x: base.x, z: base.z, dist };
}

/** The old construction: the lane offset square to the raw segment the boat is on, which turns a quarter turn at a buoy. */
function rawNormalOffset(loop: Polyline, b: number, progress: number): { x: number; z: number } {
  const dist = regattaLap(b, progress, WINNER) * loop.length;
  polylineAt(loop, dist, base);
  const lane = laneOf(b);
  return { x: -base.hz * lane, z: base.hx * lane };
}

/**
 * Largest change of a boat's sideways offset in one frame, as a multiple of what it travels along the course in that frame.
 * `frames` is how many frames the race lasts: the live phase is 5 world ticks (6.75 s at 1x, so about 405 frames at 60 fps; a
 * faster game speed has fewer).
 */
function worstSwing(offsetAt: (b: number, progress: number) => { x: number; z: number }, loop: Polyline, frames: number): number {
  let worst = 0;
  for (let b = 0; b < REGATTA_FLEET; b++) {
    let prev = offsetAt(b, 0);
    let prevLap = 0;
    for (let f = 1; f <= frames; f++) {
      const progress = f / frames;
      const off = offsetAt(b, progress);
      const lap = regattaLap(b, progress, WINNER);
      const travel = (lap - prevLap) * loop.length;
      if (travel > 0.005) worst = Math.max(worst, Math.hypot(off.x - prev.x, off.z - prev.z) / travel);
      prev = off;
      prevLap = lap;
    }
  }
  return worst;
}

describe('a racing boat at the course marks', () => {
  // The offset may swing with the bow (a boat on the outside of a turn covers more water than one on the inside), so the
  // allowance is a multiple of the frame's travel: tight for the right-angle course, wider for the dog-leg. The raw segment
  // normal swings several times further (about 9x and 10x the travel at 1x).
  const cases = [
    { name: 'right-angle course', course: COURSE, allowance: 1.25 },
    { name: 'dog-leg course', course: SHARP, allowance: 2.5 },
  ];
  for (const { name, course, allowance } of cases) {
    for (const [speed, frames] of [['1x', 405], ['2x', 203], ['4x', 100]] as const) {
      it(`${name} at ${speed}: the lane offset never hops more than ${allowance}x the frame's travel`, () => {
        const loop = regattaLoop(course);
        const eased = worstSwing(
          (b, p) => {
            const pose = regattaBoatPose(course, b, p, WINNER);
            const under = courseUnder(loop, b, p);
            return { x: pose.x - under.x, z: pose.z - under.z };
          },
          loop,
          frames
        );
        expect(eased).toBeLessThanOrEqual(allowance);
        // ...and the check can tell: the raw segment normal swings far more than the eased one does
        const raw = worstSwing((b, p) => rawNormalOffset(loop, b, p), loop, frames);
        expect(raw).toBeGreaterThan(eased * 1.5);
        if (speed === '1x') expect(raw).toBeGreaterThan(allowance * 3);
      });
    }
  }

  it('keeps the lane offset square to the bow it draws, all round the course (the same eased normal as the heading)', () => {
    for (const course of [COURSE, SHARP]) {
      const loop = regattaLoop(course);
      for (let b = 0; b < REGATTA_FLEET; b++) {
        for (let i = 0; i <= 800; i++) {
          const p = i / 800;
          const pose = regattaBoatPose(course, b, p, WINNER);
          const under = courseUnder(loop, b, p);
          const ox = pose.x - under.x;
          const oz = pose.z - under.z;
          // the bow's direction is (sin, cos): the offset has no component along it
          const along = ox * Math.sin(pose.heading) + oz * Math.cos(pose.heading);
          expect(Math.abs(along)).toBeLessThan(0.002);
          // and it is the lane (plus a few hundredths of wobble), never longer
          expect(Math.hypot(ox, oz)).toBeLessThanOrEqual(Math.abs(laneOf(b)) + 0.045);
        }
      }
    }
  });

  it('is mitred at a buoy: halfway between the incoming and outgoing bow, not either one', () => {
    const loop = regattaLoop(COURSE);
    // boat 3 (the winner) sits on a lane of -0.08, nearly on the line, so its pose pins the bow at the second waypoint,
    // where the course turns from east (yaw pi/2) to south (yaw 0)
    const b = WINNER;
    const markDist = loop.cum[1];
    // find the race progress at which the boat's course point is exactly the mark
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (regattaLap(b, mid, WINNER) * loop.length < markDist) lo = mid;
      else hi = mid;
    }
    const pose = regattaBoatPose(COURSE, b, (lo + hi) / 2, WINNER);
    expect(pose.heading).toBeGreaterThan(0.35);
    expect(pose.heading).toBeLessThan(Math.PI / 2 - 0.35);
    // (the eased heading is an average over a few sampled points either side of the buoy, so it is within a few degrees of exact)
    expect(Math.abs(pose.heading - Math.PI / 4)).toBeLessThan(0.1);
  });
});
