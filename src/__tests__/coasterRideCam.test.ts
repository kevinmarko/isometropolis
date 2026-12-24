import { describe, expect, it } from 'vitest';
import { CUSTOM_COASTER_PRESETS, coasterMph, compileCustomCoasterSpec, type CoasterTrackSpec } from '../render3d/buildings/ridePaths.ts';
import { createPresetGrid, encodeMiniParkGrid } from '../sim/themeParkMinigame.ts';
import {
  advanceRide,
  buildRideRail,
  drawRideView,
  projectFirstPerson,
  sampleRideRail,
  type RideRail,
} from '../ui/coasterRideCam.ts';
import type { CustomCoasterDesign, CustomCoasterPresetId } from '../types.ts';
import type { V3 } from '../render3d/geoKit.ts';

const FRAME = 1 / 30;
const DEG = 180 / Math.PI;
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Roll between two views with the turn of the view itself taken out. */
function rollDeg(upA: V3, fwdA: V3, upB: V3, fwdB: V3): number {
  const axis = cross(fwdA, fwdB);
  const s = len(axis);
  let carried = upA;
  if (s > 1e-9) {
    const k: V3 = [axis[0] / s, axis[1] / s, axis[2] / s];
    const c = dot(fwdA, fwdB);
    const kv = cross(k, upA);
    const kd = dot(k, upA);
    carried = [0, 1, 2].map((j) => upA[j] * c + kv[j] * s + k[j] * kd * (1 - c)) as V3;
  }
  return Math.acos(Math.max(-1, Math.min(1, dot(carried, upB)))) * DEG;
}

interface Ride {
  name: string;
  preset: CustomCoasterPresetId;
  spec: CoasterTrackSpec;
  rail: RideRail;
}

function everyRide(): Ride[] {
  const layouts: Array<{ name: string; design: Partial<CustomCoasterDesign> }> = (
    Object.keys(CUSTOM_COASTER_PRESETS) as CustomCoasterPresetId[]
  )
    .filter((p) => p !== 'mini_park_custom')
    .map((preset) => ({ name: preset, design: { preset, archetype: CUSTOM_COASTER_PRESETS[preset].recommendedArchetype } }));
  const codes = [
    encodeMiniParkGrid(createPresetGrid('starter')),
    encodeMiniParkGrid(createPresetGrid('pro_loop')),
    'SC....../LC....../......../......../......../......../......../........',
    'LCLCL.../L...O.../L...C.../OC.LC.../CL.CC.../C..CO.../C.OLO.../OOSOL...',
  ];
  codes.forEach((gridCode, i) => layouts.push({ name: `drawn circuit ${i}`, design: { preset: 'mini_park_custom', gridCode } }));
  return layouts.flatMap(({ name, design }) =>
    [0.75, 1, 1.35].map((heightScale) => {
      const spec = compileCustomCoasterSpec({ ...design, heightScale }, 1);
      return { name: `${name} at height ${heightScale}`, preset: design.preset!, spec, rail: buildRideRail(spec) };
    })
  );
}

const rides = everyRide();
const presetRides = rides.filter((r) => r.preset !== 'mini_park_custom');

/** Seconds to get once round, riding frame by frame. */
function lapSeconds(rail: RideRail): number {
  let s = 0;
  let t = 0;
  while (t < 200) {
    const next = advanceRide(rail, s, FRAME);
    t += FRAME;
    if (next < s) return t;
    s = next;
  }
  return t;
}

describe('coaster ride cam', () => {
  it('a lap of every preset takes 10 to 90 seconds', () => {
    for (const { name, rail } of rides) {
      const t = lapSeconds(rail);
      expect(t, name).toBeGreaterThan(10);
      expect(t, name).toBeLessThan(90);
    }
  });

  it('the view never rolls more than 6 degrees in one frame', () => {
    for (const { name, rail } of rides) {
      let s = 0;
      let prev = sampleRideRail(rail, 0);
      const lap = lapSeconds(rail);
      for (let t = 0; t < lap + 1; t += FRAME) {
        s = advanceRide(rail, s, FRAME);
        const cur = sampleRideRail(rail, s);
        expect(rollDeg(prev.up, prev.fwd, cur.up, cur.fwd), `${name} at ${s.toFixed(2)}`).toBeLessThan(6);
        prev = cur;
      }
    }
  });

  it('the view faces along the track, square and just above it', () => {
    for (const { name, spec, rail } of rides) {
      for (let s = 0; s < spec.totalLength; s += 0.05) {
        const v = sampleRideRail(rail, s);
        const track = spec.sampleAtDistance(s);
        expect(dot(v.fwd, track.tangent), `${name} at ${s.toFixed(2)}`).toBeGreaterThan(0.8);
        for (const axis of [v.fwd, v.up, v.right]) expect(len(axis)).toBeCloseTo(1, 5);
        expect(Math.abs(dot(v.fwd, v.up))).toBeLessThan(1e-6);
        expect(len(add(cross(v.fwd, v.up), v.right, -1))).toBeLessThan(1e-6);
        const gap = len(add(v.pos, track.pos, -1));
        expect(gap, `${name} at ${s.toFixed(2)}`).toBeLessThan(0.25);
        expect(gap, `${name} at ${s.toFixed(2)}`).toBeGreaterThan(0.04);
      }
    }
  });

  it('riders hang upside down over the top of a loop', () => {
    for (const { name, spec, rail } of presetRides.filter((r) => r.spec.inversions > 0)) {
      let lowest = 1;
      for (let s = 0; s < spec.totalLength; s += 0.05) lowest = Math.min(lowest, sampleRideRail(rail, s).up[1]);
      expect(lowest, name).toBeLessThan(-0.9);
    }
  });

  it('G stays between -1.5 and 6, above 1 in a valley and below 1 on a crest', () => {
    let valleys = 0;
    let crests = 0;
    for (const { name, spec, rail } of presetRides) {
      const n = spec.samples.length;
      const peak = spec.peakY;
      for (let s = 0; s < spec.totalLength; s += 0.05) {
        const g = sampleRideRail(rail, s).gForce;
        expect(g, name).toBeGreaterThanOrEqual(-1.5);
        expect(g, name).toBeLessThanOrEqual(6);
      }
      for (let i = 0; i < n; i++) {
        const here = spec.samples[i];
        // The bottom or top of a proper hill: higher or lower than everything a third of a unit either way.
        const near = spec.samples.filter((p) => {
          const d = Math.abs(p.s - here.s);
          return Math.min(d, spec.totalLength - d) < 0.35;
        });
        if (here.isLoop || here.isLift || here.isStation || here.isHold || here.isLaunch) continue;
        const g = sampleRideRail(rail, here.s).gForce;
        const ys = near.map((p) => p.y);
        if (here.y === Math.min(...ys) && Math.max(...ys) - here.y > 0.12 && coasterMph(here.speed) > 50) {
          valleys++;
          expect(g, `${name}, valley at point ${i}`).toBeGreaterThan(1);
        }
        if (here.y === Math.max(...ys) && here.y - Math.min(...ys) > 0.04 && here.y > 0.6 && here.y < peak - 0.05) {
          crests++;
          expect(g, `${name}, crest at point ${i}`).toBeLessThan(1);
        }
      }
    }
    expect(valleys).toBeGreaterThan(10);
    expect(crests).toBeGreaterThan(10);
  });

  it('speed shown matches the track speed', () => {
    for (const { name, spec, rail } of rides) {
      for (let s = 0; s < spec.totalLength; s += 0.11) {
        expect(sampleRideRail(rail, s).mph, name).toBeCloseTo(coasterMph(spec.sampleAtDistance(s).speed), 6);
      }
    }
  });

  it('track behind the rider is not drawn', () => {
    const view = sampleRideRail(rides[0].rail, 1);
    const ahead = add(view.pos, view.fwd, 2);
    const seen = projectFirstPerson(ahead, view, 440, 300, 1.2)!;
    expect(seen.x).toBeCloseTo(220);
    expect(seen.y).toBeCloseTo(150);
    expect(seen.depth).toBeCloseTo(2);
    expect(projectFirstPerson(add(view.pos, view.fwd, -1), view, 440, 300, 1.2)).toBeNull();
    expect(projectFirstPerson(view.pos, view, 440, 300, 1.2)).toBeNull();
    // Right of the rider is right on the screen, and above is up.
    expect(projectFirstPerson(add(ahead, view.right, 0.5), view, 440, 300, 1.2)!.x).toBeGreaterThan(220);
    expect(projectFirstPerson(add(ahead, view.up, 0.5), view, 440, 300, 1.2)!.y).toBeLessThan(150);
  });

  it('draws a whole lap without a bad coordinate', () => {
    const bad: string[] = [];
    let strokes = 0;
    const check =
      (name: string) =>
      (...args: unknown[]) => {
        if (args.some((a) => typeof a === 'number' && !Number.isFinite(a))) bad.push(name);
        if (name === 'stroke') strokes++;
      };
    const gradient = { addColorStop: () => {} };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) =>
        prop in target ? target[prop] : prop === 'createLinearGradient' ? () => gradient : check(prop),
      set: (target, prop: string, value) => {
        if (typeof value === 'number' && !Number.isFinite(value)) bad.push(prop);
        target[prop] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    for (const { rail, preset } of rides.filter((_, i) => i % 3 === 1)) {
      const design = { preset, hasTunnel: true, hasSplashPool: true, hasHeadchopper: true };
      for (let s = 0; s < rail.spec.totalLength; s += 0.4) {
        for (const night of [false, true]) drawRideView(ctx, rail, s, { design, night, width: 440, height: 300 });
      }
    }
    expect(bad).toEqual([]);
    expect(strokes).toBeGreaterThan(1000);
  });
});
