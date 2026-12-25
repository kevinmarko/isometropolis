/**
 * The front-seat ride cam of the Coaster Designer: where the rider's eye is along the track, which way it looks, the
 * speed and G it reads, and the perspective drawing of what it sees. No DOM beyond the 2D canvas it is handed.
 *
 * Distances are lot-local world units (`compileCustomCoasterSpec(design, 1)`); `s` is distance along the track.
 */
import { coasterMph, normalizeCustomCoasterDesign, type CoasterTrackSpec } from '../render3d/buildings/ridePaths.ts';
import type { V3 } from '../render3d/geoKit.ts';
import type { CustomCoasterDesign } from '../types.ts';

export interface RideFrame {
  /** The rider's eye. */
  pos: V3;
  fwd: V3;
  up: V3;
  right: V3;
}

export interface RideSample extends RideFrame {
  mph: number;
  /** How hard the seat pushes: a smoothed, clamped value for the feel of the ride, not an engineering figure. */
  gForce: number;
}

/** The track resampled at even steps and smoothed enough to ride on. */
export interface RideRail {
  spec: CoasterTrackSpec;
  step: number;
  track: V3[];
  fwd: V3[];
  up: V3[];
  right: V3[];
  gForce: number[];
  isLoop: boolean[];
}

/** How fast the ride plays. At the speed the city's trains run, a lap is over before the eye can follow it. */
export const RIDE_PACE = 0.5;
/** Vertical field of view, radians. */
export const RIDE_FOV = 1.25;
const RAIL_STEP = 0.03;
const EYE_HEIGHT = 0.11;
const NEAR = 0.03;
/** The acceleration that reads as one G, and how much of the track's sharp bends the reading takes in. */
const G_UNIT = 4.3;
const G_FEEL = 0.55;
export const MIN_G = -1.5;
export const MAX_G = 6;

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** `up` with any lean along `fwd` taken out. */
const squareTo = (up: V3, fwd: V3): V3 => unit(add(up, fwd, -dot(up, fwd)));
const wrap = (s: number, length: number): number => ((s % length) + length) % length;

/** Gaussian blur of a closed loop of values, `sigma` in entries. */
function smoothLoop(values: readonly V3[], sigma: number): V3[] {
  const n = values.length;
  const reach = Math.ceil(sigma * 2.5);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const total = weights.reduce((a, b) => a + b, 0);
  return values.map((_, i) => {
    let sum: V3 = [0, 0, 0];
    weights.forEach((w, k) => {
      sum = add(sum, values[(((i + k - reach) % n) + n) % n], w / total);
    });
    return sum;
  });
}

export function buildRideRail(spec: CoasterTrackSpec): RideRail {
  const n = Math.max(16, Math.ceil(spec.totalLength / RAIL_STEP));
  const step = spec.totalLength / n;
  const samples = Array.from({ length: n }, (_, i) => spec.sampleAtDistance(i * step));
  const track = smoothLoop(samples.map((p) => p.pos), 0.05 / step);
  const fwd = smoothLoop(samples.map((p) => p.tangent), 0.1 / step).map(unit);
  const up = smoothLoop(samples.map((p) => p.up), 0.18 / step).map((u, i) => squareTo(u, fwd[i]));
  const right = up.map((u, i) => cross(fwd[i], u));

  // What the rider feels: gravity along their spine, plus the push of the track as it bends.
  const span = Math.max(1, Math.round(0.12 / step));
  const felt = samples.map((p, i): V3 => {
    const bend = sub(fwd[(i + span) % n], fwd[(i - span + n) % n]);
    const push = (dot(bend, up[i]) / (2 * span * step)) * p.speed * p.speed;
    return [up[i][1] + (G_FEEL * push) / G_UNIT, 0, 0];
  });
  const gForce = smoothLoop(felt, 0.1 / step).map((g) => Math.max(MIN_G, Math.min(MAX_G, g[0])));

  return { spec, step, track, fwd, up, right, gForce, isLoop: samples.map((p) => p.isLoop) };
}

/** The view and the readouts at distance `s` along the track. */
export function sampleRideRail(rail: RideRail, s: number): RideSample {
  const n = rail.track.length;
  const at = wrap(s, rail.spec.totalLength) / rail.step;
  const i = Math.floor(at) % n;
  const j = (i + 1) % n;
  const t = at - Math.floor(at);
  const fwd = unit(mix(rail.fwd[i], rail.fwd[j], t));
  const up = squareTo(mix(rail.up[i], rail.up[j], t), fwd);
  return {
    pos: add(mix(rail.track[i], rail.track[j], t), up, EYE_HEIGHT),
    fwd,
    up,
    right: cross(fwd, up),
    mph: coasterMph(rail.spec.sampleAtDistance(s).speed),
    gForce: rail.gForce[i] + (rail.gForce[j] - rail.gForce[i]) * t,
  };
}

/** Where the train is `dt` seconds after being at `s`. */
export function advanceRide(rail: RideRail, s: number, dt: number): number {
  let at = s;
  for (let left = dt; left > 1e-9; left -= 1 / 120) {
    at += rail.spec.sampleAtDistance(at).speed * RIDE_PACE * Math.min(left, 1 / 120);
  }
  return wrap(at, rail.spec.totalLength);
}

/** A point in the rider's own axes: right, up and ahead. */
function toEye(p: V3, frame: RideFrame): V3 {
  const rel = sub(p, frame.pos);
  return [dot(rel, frame.right), dot(rel, frame.up), dot(rel, frame.fwd)];
}

/** Screen position of `p` as the rider sees it, or null when it is beside or behind them. */
export function projectFirstPerson(
  p: V3,
  frame: RideFrame,
  width: number,
  height: number,
  fovY: number
): { x: number; y: number; depth: number } | null {
  const [x, y, depth] = toEye(p, frame);
  if (depth < NEAR) return null;
  const focal = height / 2 / Math.tan(fovY / 2);
  return { x: width / 2 + (x * focal) / depth, y: height / 2 - (y * focal) / depth, depth };
}

/** The part of a polygon (or segment) in front of the rider. */
function inFront(points: readonly V3[], closed: boolean): V3[] {
  const out: V3[] = [];
  const count = closed ? points.length : points.length - 1;
  if (!closed && points[0][2] >= NEAR) out.push(points[0]);
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (closed && a[2] >= NEAR) out.push(a);
    if (a[2] >= NEAR !== b[2] >= NEAR) out.push(mix(a, b, (NEAR - a[2]) / (b[2] - a[2])));
    if (!closed && b[2] >= NEAR) out.push(b);
  }
  return out;
}

export interface RideLook {
  design: Partial<CustomCoasterDesign>;
  night: boolean;
  width: number;
  height: number;
}

/** Draws the front seat's view at `s`. Far things first, so near ones cover them. */
export function drawRideView(ctx: CanvasRenderingContext2D, rail: RideRail, s: number, look: RideLook): void {
  const { night, width: w, height: h } = look;
  const d = normalizeCustomCoasterDesign(look.design);
  const view = sampleRideRail(rail, s);
  const focal = h / 2 / Math.tan(RIDE_FOV / 2);
  const screen = (e: V3): [number, number] => [w / 2 + (e[0] * focal) / e[2], h / 2 - (e[1] * focal) / e[2]];

  const path = (points: ReadonlyArray<[number, number]>): void => {
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  };
  const fill = (points: ReadonlyArray<[number, number]>, colour: string): void => {
    if (points.length < 3) return;
    ctx.beginPath();
    path(points);
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
  };
  const polygon = (corners: readonly V3[], colour: string): void => {
    fill(inFront(corners.map((p) => toEye(p, view)), true).map(screen), colour);
  };
  /** Strokes lines given in the rider's axes, with a width that shrinks with distance. */
  const lines = (
    segments: ReadonlyArray<readonly [V3, V3]>,
    thickness: number,
    colour: string,
    alpha = 1,
    cap: CanvasLineCap = 'round'
  ): void => {
    const shown = segments.map((seg) => inFront(seg, false)).filter((seg) => seg.length === 2);
    if (shown.length === 0) return;
    const depth = shown.reduce((sum, [a, b]) => sum + (a[2] + b[2]) / 2, 0) / shown.length;
    ctx.beginPath();
    for (const [a, b] of shown) path([screen(a), screen(b)]);
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(0.6, Math.min(12, (thickness * focal) / depth));
    ctx.lineCap = cap;
    ctx.globalAlpha = alpha;
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  const worldLine = (a: V3, b: V3, thickness: number, colour: string, alpha?: number): void => {
    lines([[toEye(a, view), toEye(b, view)]], thickness, colour, alpha);
  };

  // Sky, then the ground below the horizon: the screen points whose line of sight points downward.
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, night ? '#070e20' : '#4f8fd8');
  sky.addColorStop(1, night ? '#1f2d4d' : '#dbe8e0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const rise = (x: number, y: number): number => view.fwd[1] * focal + view.right[1] * (x - w / 2) + view.up[1] * (h / 2 - y);
  const corners: Array<[number, number]> = [[0, 0], [w, 0], [w, h], [0, h]];
  const ground: Array<[number, number]> = [];
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % 4];
    const a = rise(ax, ay);
    const b = rise(bx, by);
    if (a < 0) ground.push([ax, ay]);
    if (a < 0 !== b < 0) ground.push([ax + ((bx - ax) * a) / (a - b), ay + ((by - ay) * a) / (a - b)]);
  });
  fill(ground, night ? '#14251d' : '#7d9c68');

  // Everything flat on the ground.
  for (let g = -6.4; g <= 6.41; g += 0.8) {
    worldLine([g, 0, -6.4], [g, 0, 6.4], 0.006, night ? '#31473c' : '#93b07c');
    worldLine([-6.4, 0, g], [6.4, 0, g], 0.006, night ? '#31473c' : '#93b07c');
  }
  const pad = (u0: number, v0: number, u1: number, v1: number, colour: string): void => {
    polygon([[u0, 0, v0], [u1, 0, v0], [u1, 0, v1], [u0, 0, v1]], colour);
  };
  pad(-1.92, -1.92, 1.92, 1.92, night ? '#2c3342' : '#d6ceb8');
  pad(-1.76, -1.76, 1.76, 0.88, night ? '#1c382a' : '#659e48');
  if (d.hasSplashPool) {
    const [u, v] = rail.spec.splashCenter;
    pad(u - 0.56, v - 0.38, u + 0.56, v + 0.38, night ? '#1a688c' : '#26a8cc');
  }
  pad(-1.28, 0.96, -0.34, 1.52, night ? '#463f38' : '#e5dbc6');

  // Everything that stands up, sorted by how far ahead it is.
  const items: Array<{ depth: number; draw: () => void }> = [];
  const item = (at: V3, draw: () => void, behind = 0): void => {
    const depth = toEye(at, view)[2];
    if (depth > -0.5) items.push({ depth: depth + behind, draw });
  };
  const n = rail.track.length;
  const halfGauge = 0.055;
  const spine = (i: number): V3 => add(rail.track[i], rail.up[i], -0.05);
  const rails = (i: number, side: 1 | -1): V3 => add(rail.track[i], rail.right[i], side * halfGauge);
  const glow = d.lightingMode === 'vintage_bulbs' ? '#ffe292' : d.lightingMode === 'launch_surge' ? '#32ecff' : '#ff8a5c';

  for (let i = 0, k = 0; i < n; i += 2, k++) {
    const j = (i + 2) % n;
    item(mix(rail.track[i], rail.track[j], 0.5), () => {
      worldLine(spine(i), spine(j), 0.022, d.supportHex);
      if (k % 2 === 0) {
        lines(
          [
            [toEye(rails(i, -1), view), toEye(rails(i, 1), view)],
            [toEye(rails(i, -1), view), toEye(spine(i), view)],
            [toEye(rails(i, 1), view), toEye(spine(i), view)],
          ],
          0.009,
          d.supportHex
        );
      }
      const pair: Array<[V3, V3]> = ([-1, 1] as const).map((side) => [toEye(rails(i, side), view), toEye(rails(j, side), view)]);
      if (night) lines(pair, 0.055, glow, 0.3, 'butt');
      lines(pair, 0.018, d.trackHex);
    });
    // A support leg every half unit or so, except under the upper part of a loop.
    const top = spine(i);
    if (k % 8 === 0 && top[1] > 0.2 && !(rail.isLoop[i] && top[1] > 0.68)) {
      const across = unit([rail.fwd[i][2], 0, -rail.fwd[i][0]]);
      item(
        [top[0], top[1] / 2, top[2]],
        () => {
          for (const side of [-0.12, 0.12]) worldLine(top, [top[0] + across[0] * side, 0, top[2] + across[2] * side], 0.02, d.supportHex);
        },
        0.15
      );
    }
  }

  // Station roof and posts.
  const roof = 0.42;
  const stationCorners: Array<[number, number]> = [[-1.3, 0.94], [-0.32, 0.94], [-0.32, 1.54], [-1.3, 1.54]];
  for (const [u, v] of stationCorners) item([u, roof / 2, v], () => worldLine([u, 0, v], [u, roof, v], 0.03, d.supportHex));
  item([-0.81, roof, 1.24], () => {
    polygon(stationCorners.map(([u, v]): V3 => [u, roof, v]), d.trackHex);
    // Seen from underneath: in shadow, with its rafters showing.
    polygon(stationCorners.map(([u, v]): V3 => [u, roof, v]), 'rgba(15, 23, 42, 0.45)');
    for (let u = -1.3; u <= -0.31; u += 0.245) worldLine([u, roof - 0.005, 0.94], [u, roof - 0.005, 1.54], 0.012, d.supportHex, 0.7);
  });

  const tunnelSam = rail.spec.samples[rail.spec.tunnelIdx];
  if (d.hasTunnel && tunnelSam) {
    const centre = tunnelSam.s;
    for (let offset = -0.42; offset <= 0.421; offset += 0.12) {
      const i = Math.round(wrap(centre + offset, rail.spec.totalLength) / rail.step) % n;
      // An arch over the track, open underneath.
      const arch = Array.from({ length: 9 }, (_, k): V3 => {
        const a = -Math.PI / 6 + (k / 8) * ((Math.PI * 4) / 3);
        return add(add(rail.track[i], rail.right[i], Math.cos(a) * 0.24), rail.up[i], 0.08 + Math.sin(a) * 0.22);
      });
      item(rail.track[i], () => {
        lines(
          arch.slice(1).map((p, k): [V3, V3] => [toEye(arch[k], view), toEye(p, view)]),
          0.032,
          night ? '#5b6578' : '#6b7280'
        );
      });
    }
  }
  const hcSam = rail.spec.samples[rail.spec.headchopperIdx];
  if (d.hasHeadchopper && hcSam) {
    const i = Math.round(hcSam.s / rail.step) % n;
    const posts = ([-1, 1] as const).map((side) => add(add(rail.track[i], rail.right[i], side * 0.19), rail.up[i], 0.24));
    item(rail.track[i], () => {
      for (const p of posts) worldLine([p[0], 0, p[2]], p, 0.03, d.supportHex);
      worldLine(posts[0], posts[1], 0.045, night ? '#ffe088' : d.trackHex);
    });
  }

  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

  // The nose of the front car and its lap bar.
  ctx.beginPath();
  ctx.moveTo(w * 0.27, h);
  ctx.quadraticCurveTo(w * 0.34, h * 0.87, w * 0.5, h * 0.85);
  ctx.quadraticCurveTo(w * 0.66, h * 0.87, w * 0.73, h);
  ctx.closePath();
  ctx.fillStyle = d.trainHex;
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.855);
  ctx.lineTo(w * 0.5, h);
  ctx.strokeStyle = d.trainAccentHex ?? d.trackHex;
  ctx.lineWidth = w * 0.035;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.3, h * 0.965);
  ctx.quadraticCurveTo(w * 0.5, h * 0.92, w * 0.7, h * 0.965);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = h * 0.022;
  ctx.stroke();
}
