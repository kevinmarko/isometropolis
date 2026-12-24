import { describe, expect, it } from 'vitest';
import {
  CUSTOM_COASTER_PRESETS,
  compileCustomCoasterSpec,
  computeBishopFrames,
  getNynyCoasterSpec,
  type CoasterTrackSpec,
} from '../render3d/buildings/ridePaths.ts';
import { createPresetGrid, encodeMiniParkGrid } from '../sim/themeParkMinigame.ts';
import type { CustomCoasterPresetId } from '../types.ts';
import type { V3 } from '../render3d/geoKit.ts';

const DEG = 180 / Math.PI;
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const angleDeg = (a: V3, b: V3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * DEG;

/** Carries `v` along the shortest turn from direction `from` to direction `to`. */
function carry(v: V3, from: V3, to: V3): V3 {
  const axis = cross(from, to);
  const s = Math.hypot(axis[0], axis[1], axis[2]);
  if (s < 1e-9) return v;
  const k = unit(axis);
  const c = dot(from, to);
  const kv = cross(k, v);
  const kd = dot(k, v);
  return [0, 1, 2].map((j) => v[j] * c + kv[j] * s + k[j] * kd * (1 - c)) as V3;
}

/** Roll about the track between points i and i+1, with the bend of the track itself taken out. */
function twistDeg(ups: readonly V3[], tangents: readonly V3[], i: number): number {
  const j = (i + 1) % ups.length;
  return angleDeg(carry(ups[i], tangents[i], tangents[j]), ups[j]);
}

const HEIGHTS = [0.75, 1, 1.35];

function everyTrack(): Array<{ name: string; spec: CoasterTrackSpec }> {
  const layouts: Array<{ name: string; preset: CustomCoasterPresetId; gridCode?: string }> = (
    Object.keys(CUSTOM_COASTER_PRESETS) as CustomCoasterPresetId[]
  )
    .filter((p) => p !== 'mini_park_custom')
    .map((preset) => ({ name: preset, preset }));
  for (const g of ['starter', 'pro_loop'] as const) {
    layouts.push({ name: `mini-park ${g}`, preset: 'mini_park_custom', gridCode: encodeMiniParkGrid(createPresetGrid(g)) });
  }
  return layouts.flatMap(({ name, preset, gridCode }) =>
    HEIGHTS.map((heightScale) => ({
      name: `${name} at height ${heightScale}`,
      spec: compileCustomCoasterSpec({ preset, gridCode, heightScale }, 1),
    }))
  );
}

describe('custom coaster track frames', () => {
  const tracks = everyTrack();

  it('the track frame meets itself at the station', () => {
    for (const { name, spec } of tracks) {
      const last = spec.samples.length - 1;
      expect(twistDeg(spec.samples.map((s) => s.up), spec.samples.map((s) => s.tangent), last), name).toBeLessThan(10);
    }
  });

  it('no point twists more than 35 degrees from its neighbour', () => {
    for (const { name, spec } of tracks) {
      const ups = spec.samples.map((s) => s.up);
      const tangents = spec.samples.map((s) => s.tangent);
      for (let i = 0; i < ups.length; i++) expect(twistDeg(ups, tangents, i), `${name}, point ${i}`).toBeLessThan(35);
    }
  });

  it('riders are never upside down outside a loop', () => {
    for (const { name, spec } of tracks) {
      spec.samples.forEach((s, i) => {
        if (!s.isLoop) expect(s.up[1], `${name}, point ${i}`).toBeGreaterThan(0.1);
      });
    }
  });

  it('riders still go fully upside down at the top of every loop', () => {
    for (const { name, spec } of tracks) {
      const inverted = spec.samples.filter((s, i) => s.up[1] < -0.95 && spec.samples[i - 1].up[1] >= -0.95);
      expect(inverted.length, name).toBe(spec.inversions);
    }
  });

  it('the track never kinks between points', () => {
    for (const { name, spec } of tracks) {
      const n = spec.pts.length;
      for (let i = 0; i < n; i++) {
        const a = spec.pts[i];
        const b = spec.pts[(i + 1) % n];
        const c = spec.pts[(i + 2) % n];
        // The rails themselves: the smoothed `tangent` halves a one-point corner, so it can hide a kink.
        expect(angleDeg(unit(sub(b, a)), unit(sub(c, b))), `${name}, rail at point ${(i + 1) % n}`).toBeLessThan(50);
        expect(angleDeg(spec.samples[i].tangent, spec.samples[(i + 1) % n].tangent), `${name}, point ${i}`).toBeLessThan(50);
      }
    }
  });

  it('curves lean into the turn, not out of it', () => {
    for (const { name, spec } of tracks) {
      const n = spec.samples.length;
      for (let i = 0; i < n; i++) {
        const s = spec.samples[i];
        const next = spec.samples[(i + 1) % n];
        const prev = spec.samples[(i + n - 1) % n];
        // How far the direction of travel swings toward the right-hand side of level track, per point.
        const level = unit(cross(s.tangent, [0, 1, 0]));
        const swing = dot(sub(next.tangent, prev.tangent), level) * 0.5;
        if (s.isLoop || Math.abs(s.tangent[1]) > 0.5 || Math.abs(swing) < 0.2) continue;
        // Track that joins a lift or station is flat there, so level is fine; leaning outward is not.
        expect(dot(s.up, level) * Math.sign(swing), `${name}, point ${i}`).toBeGreaterThan(-0.03);
      }
    }
  });

  it('sharp level curves are banked, not left flat', () => {
    for (const { name, spec } of tracks) {
      const n = spec.samples.length;
      let sharp = 0;
      let best = 0;
      for (let i = 0; i < n; i++) {
        const s = spec.samples[i];
        const next = spec.samples[(i + 1) % n];
        const prev = spec.samples[(i + n - 1) % n];
        const level = unit(cross(s.tangent, [0, 1, 0]));
        const swing = dot(sub(next.tangent, prev.tangent), level) * 0.5;
        if (s.isLoop || Math.abs(s.tangent[1]) > 0.3 || Math.abs(swing) < 0.2) continue;
        sharp++;
        best = Math.max(best, dot(s.up, level) * Math.sign(swing));
      }
      if (sharp > 3) expect(best, name).toBeGreaterThan(0.15);
    }
  });

  it('every step of the height slider changes the launch tower', () => {
    const top = (heightScale: number): number =>
      Math.max(...compileCustomCoasterSpec({ preset: 'strata_tophat', heightScale }, 1).pts.map((p) => p[1]));
    const heights = [1.0, 1.05, 1.1, 1.15, 1.2, 1.25, 1.3, 1.35].map(top);
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThan(heights[i - 1] + 0.01);
  });

  it('any closed mini-park circuit keeps riders upright and never snaps', () => {
    const rows = [
      'SC....../LC....../......../......../......../......../......../........',
      'SOO...../C.O...../COO...../......../......../......../......../........',
      'SCCCCCCC/C......C/L......O/C......C/C......C/L......O/C......C/CCCCCCCC',
      'LCLCL.../L...O.../L...C.../OC.LC.../CL.CC.../C..CO.../C.OLO.../OOSOL...',
      'LOLOLCCO/C..C..CO/C.OC.C.L/COOOSCCO/......../......../......../........',
    ];
    for (const gridCode of rows) {
      const spec = compileCustomCoasterSpec({ preset: 'mini_park_custom', gridCode, heightScale: 1.35 }, 1);
      const ups = spec.samples.map((s) => s.up);
      const tangents = spec.samples.map((s) => s.tangent);
      spec.samples.forEach((s, i) => {
        expect(twistDeg(ups, tangents, i), `${gridCode}, point ${i}`).toBeLessThan(45);
        if (!s.isLoop) expect(s.up[1], `${gridCode}, point ${i}`).toBeGreaterThan(0.1);
      });
    }
  });

  it('every track stays on its lot, above the ground and clear of itself', () => {
    for (const { name, spec } of tracks) {
      const n = spec.pts.length;
      for (let i = 0; i < n; i++) {
        const p = spec.pts[i];
        expect(Math.max(Math.abs(p[0]), Math.abs(p[2])), `${name}, point ${i}`).toBeLessThanOrEqual(1.67);
        expect(p[1], `${name}, point ${i}`).toBeGreaterThanOrEqual(0.21);
        expect(p[1], `${name}, point ${i}`).toBeLessThanOrEqual(2.4);
        if (name.startsWith('mini-park')) continue;
        for (let j = i + 1; j < n; j++) {
          const along = spec.samples[j].s - spec.samples[i].s;
          if (Math.min(along, spec.totalLength - along) < 0.6) continue;
          const gap = sub(p, spec.pts[j]);
          expect(Math.hypot(gap[0], gap[1], gap[2]), `${name}, points ${i} and ${j}`).toBeGreaterThan(0.2);
        }
      }
    }
  });

  it('a car riding between points stays square to the track and never snaps', () => {
    for (const { name, spec } of tracks) {
      const step = 0.01;
      let prev = spec.sampleAtDistance(0);
      for (let s = step; s <= spec.totalLength + step; s += step) {
        const cur = spec.sampleAtDistance(s);
        expect(Math.abs(dot(cur.up, cur.tangent)), `${name} at ${s.toFixed(2)}`).toBeLessThan(1e-6);
        expect(angleDeg(prev.up, cur.up), `${name} at ${s.toFixed(2)}`).toBeLessThan(10);
        prev = cur;
      }
    }
  });
});

describe('computeBishopFrames', () => {
  it('closes a loopless circuit that has no loop mask', () => {
    // A tilted, wavy ring: carrying the frame round it once leaves a real mismatch to spread out.
    const pts: V3[] = [];
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      pts.push([Math.cos(a) * 1.4, 0.8 + Math.sin(a) * 0.6 + Math.sin(a * 2) * 0.35, Math.sin(a)]);
    }
    const { ups, tangents } = computeBishopFrames(pts, null, true);
    for (let i = 0; i < pts.length; i++) expect(twistDeg(ups, tangents, i), `point ${i}`).toBeLessThan(10);
  });

  it('turns smoothly through a vertical climb that changes heading', () => {
    // Straight up, then over the top at a right angle to the way in.
    const pts: V3[] = [];
    for (let i = 0; i < 6; i++) pts.push([0, 0, -1.4 + i * 0.15]);
    for (let i = 0; i < 6; i++) {
      const a = ((i + 1) / 6) * Math.PI * 0.5;
      pts.push([0, 0.5 - Math.cos(a) * 0.5, -0.5 + Math.sin(a) * 0.5]);
    }
    for (let i = 1; i < 7; i++) pts.push([0, 0.5 + i * 0.12, 0]);
    for (let i = 0; i < 6; i++) {
      const a = ((i + 1) / 6) * Math.PI * 0.5;
      pts.push([0.5 - Math.cos(a) * 0.5, 1.22 + Math.sin(a) * 0.5, 0]);
    }
    for (let i = 1; i < 6; i++) pts.push([0.5 + i * 0.15, 1.72, 0]);
    const { ups, tangents } = computeBishopFrames(pts, null, false, pts.map(() => false));
    for (let i = 0; i < pts.length - 1; i++) expect(twistDeg(ups, tangents, i), `point ${i}`).toBeLessThan(35);
    expect(ups[0][1]).toBeGreaterThan(0.99);
    expect(ups[pts.length - 1][1]).toBeGreaterThan(0.99);
  });

  it('leaves the casino shuttle track exactly as it was', () => {
    const { up, right } = getNynyCoasterSpec().sampleAtS(1.2);
    expect({ up, right }).toMatchInlineSnapshot(`
      {
        "right": [
          0.8014956103674111,
          0.578299335833796,
          0.15223227232082512,
        ],
        "up": [
          -0.5900788107081772,
          0.8061212776806443,
          0.044446403946197005,
        ],
      }
    `);
  });
});
