/**
 * 42 more courthouses, post offices, fire stations, police stations, hospitals and train stations. Registered via this
 * file's CIVIC_TOWN2_CATALOG array. Random salt band: 5350-5399.
 *
 * Uses the small drawing kit in civicLearning2.ts (blocks, roofs, drums, towers, grounds; plans in lot units, y = 1 is
 * the street side). Service yards (fire apron, patrol bays, ambulance lane) and the station track and platform are the
 * shared ones from civicStyleCatalog.ts, so every service stays readable and trains keep fitting.
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  baySconces,
  emitStationTrackAndPlatform,
  finishTrainStation,
  fireHydrant,
  hospitalEmergencyYard,
  policePatrolYard,
  redCrossBadge,
  roofChimney,
  rooftopHelipad,
  stationPlatformDetails,
  type CivicStyleEntry,
} from '../civicStyleCatalog.ts';
import { archFace } from '../heroKit.ts';
import { smallBoat } from '../civicKit.ts';
import { bed, crateStack, drums, rail as fenceRun } from './civicTrim.ts';
import { FLOOR_H, P, bench, clockFace, detail, domeOnDrum, fountain, gambrelRoof, lampPost, parapet, pitchedRoof, type Lot } from '../kit.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from '../world/shared.ts';
import {
  C,
  arcade,
  bar,
  basin,
  blk,
  blkR,
  box,
  clocks,
  cols,
  door,
  drum,
  entry,
  flt,
  gab,
  gbox,
  grass,
  hedge,
  hip,
  man,
  oval,
  parking,
  path,
  pedi,
  plant,
  pyr,
  rail,
  ring,
  setOut,
  shed,
  streetEdge,
  strip,
  talls,
  tow,
  trees,
  vault,
  wave,
  type Bx,
  type K,
} from './civicLearning2.ts';

type Rect = readonly [number, number, number, number];
const SALT = 5350;
/** Lot-unit y of a front wall that leaves a, b or c world units of street yard on 1x1, 2x2, 3x3 lots. */
const fy = (k: K, a: number, b: number, c: number): number => (k.hv - k.by(a, b, c)) / (k.hv - 0.06);

// ----------------------------------------------------------------------------
// Small signs and yard pieces
// ----------------------------------------------------------------------------

/** Gilded balance on a wall face looking toward the street. */
function scales(k: K, u: number, v: number, y: number, sz: number, g: RGB = C.gold): void {
  const { f, m } = k, z = v + 0.012;
  f.box(m, u, y, z, sz * 0.1, sz, 0.007, g);
  f.box(m, u, y + sz * 0.9, z, sz * 1.5, sz * 0.09, 0.0062, g);
  for (const a of [-1, 1]) {
    f.box(m, u + a * sz * 0.68, y + sz * 0.45, z, sz * 0.04, sz * 0.46, 0.004, g);
    f.box(m, u + a * sz * 0.68, y + sz * 0.36, z, sz * 0.48, sz * 0.1, 0.0066, g);
  }
  f.box(m, u, y - sz * 0.09, z, sz * 0.5, sz * 0.1, 0.008, g);
}
/** Big balance on a pale stone panel standing proud of a street wall, lamp-lit from its top edge. `y` is the panel foot; returns its top. */
function scalePanel(k: K, u: number, v: number, y: number, sz: number, stone: RGB): number {
  const { f, s, wc } = k, w = sz * 1.06, h = sz * 1.34;
  f.rbox(s, u - w - 0.008, v - 0.002, u + w + 0.008, v + 0.012, y - 0.008, h + 0.016, wc(shade(stone, 0.8)));
  if (k.on) f.face(k.e, u, v, 0, 1, -w, w, y, y + h, rgb('#fff1d2'), 2.42, 0.0155);
  else f.face(s, u, v, 0, 1, -w, w, y, y + h, wc(stone), 0, 0.0155);
  scales(k, u, v + 0.0085, y + sz * 0.2, sz, rgb('#a8741c'));
  f.box(k.m, u, y + sz * 0.2, v + 0.0205, sz * 0.16, sz * 0.99, 0.0085, rgb('#a8741c'));
  return y + h + 0.008;
}
/** Small gabled roof dormer: side 0 looks to the street, side 1 to the right. (u, v) is the middle of its front wall. */
function dormer(k: K, u: number, v: number, side: 0 | 1, y: number, w: number, h: number, depth: number, wall: RGB, roof: RGB): void {
  const { f, s, g, on, wc } = k, a = side ? u - depth : u - w / 2, b = side ? v - w / 2 : v - depth, c = side ? u : u + w / 2, d = side ? v + w / 2 : v;
  f.rbox(s, a, b, c, d, y, h, wc(wall));
  f.gable(s, (a + c) / 2, y + h, (b + d) / 2, c - a, d - b, w * 0.5, wc(roof), side === 1, 0.008);
  f.face(g, u, v, side, 1 - side, -w * 0.28, w * 0.28, y + h * 0.36, y + h * 0.94, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.31 + ((u * 7 + v * 11 + 40) % 1) * 0.05 : 0, 0.004);
}
/** Planter with a bright rim, so roof planting never merges with the lawns around the lot (local coords). */
function planter(k: K, u0: number, v0: number, u1: number, v1: number, y: number, rim: RGB): void {
  const { f, s, wc } = k;
  f.rbox(s, u0, v0, u1, v1, y, 0.022, wc(rim));
  f.rbox(s, u0 + 0.013, v0 + 0.013, u1 - 0.013, v1 - 0.013, y + 0.012, 0.016, wc(rgb('#6d9a4c')));
  const n = Math.max(1, Math.round((u1 - u0) / 0.09));
  if (!k.boarded) detail(f, () => { for (let i = 0; i < n; i++) f.dome(s, u0 + ((u1 - u0) * (i + 0.5)) / n, y + 0.026, (v0 + v1) / 2, Math.min(0.026, (v1 - v0) * 0.34), rgb(['#4f8f3c', '#c9743e', '#8a5f9a'][i % 3]), 7, 3, 0.9); });
}
/** Large red cross on a white slab, lit at night in its own red. */
function bigCross(k: K, u: number, v: number, y: number, size: number, depth: number): void {
  const { f, s, on, wc } = k, w = size * 0.66, z = v + 0.001;
  f.rbox(s, u - w, v - depth, u + w, v, y - w, w * 2, wc(rgb('#f7f6f1')));
  const c = on ? rgb('#e8392f') : wc(rgb('#d3342f')), b = on ? k.e : s, e = on ? 3.85 : 0, a = size * 0.17, r = size * 0.5;
  f.face(b, u, z, 0, 1, -a, a, y - r, y + r, c, e, 0.005);
  for (const d of [-1, 1]) f.face(b, u + (d * (a + r)) / 2, z, 0, 1, -(r - a) / 2, (r - a) / 2, y - a, y + a, c, e, 0.005);
}
/** Envelope plaque: a cream letter with red flap lines, the sign every post office here carries. */
function envelope(k: K, u: number, v: number, y: number, w: number, nu = 0, nv = 1): void {
  const { f, s, e, on } = k, h = w * 0.62, r = k.wc(rgb('#c23a2c'));
  f.face(s, u, v, nu, nv, -w / 2 - 0.006, w / 2 + 0.006, y - 0.006, y + h + 0.006, r, 0, 0.0125);
  f.face(on ? e : s, u, v, nu, nv, -w / 2, w / 2, y, y + h, on ? rgb('#fff0cc') : rgb('#f6f0de'), on ? 2.5 : 0, 0.0155);
  const T = (t: number, yy: number, o: number): V3 => [u + nv * t + nu * o, y + yy, v - nu * t + nv * o];
  const o = 0.0185, b = w * 0.05;
  for (const a of [-1, 1]) {
    const p = [T((a * w) / 2, h, o), T((a * w) / 2, h - b * 1.4, o), T(0, h * 0.34, o), T(0, h * 0.34 + b * 1.4, o)];
    if (a < 0) f.quad(s, p[0], p[1], p[2], p[3], r); else f.quad(s, p[1], p[0], p[3], p[2], r);
  }
}
/** Red pillar letter box. */
function letterBox(k: K, u: number, v: number, y = k.py): void {
  detail(k.f, () => {
    k.f.cyl(k.s, u, y, v, 0.013, 0.05, k.wc(rgb('#c62f27')), 8);
    k.f.cyl(k.s, u, y + 0.05, v, 0.0155, 0.01, k.wc(rgb('#a8241e')), 8, 0.006);
    k.f.box(k.s, u, y + 0.036, v + 0.0125, 0.012, 0.004, 0.002, C.iron);
  });
}
/** Delivery van, nose toward +v. */
function van(k: K, u: number, v: number, y: number, col: RGB, stripe: RGB): void {
  if (k.boarded) return;
  detail(k.f, () => {
    const { f, s, g } = k;
    f.box(s, u, y + 0.006, v - 0.008, 0.042, 0.04, 0.064, col);
    f.box(s, u, y + 0.006, v + 0.033, 0.0405, 0.022, 0.018, col);
    f.box(g, u, y + 0.028, v + 0.0265, 0.036, 0.013, 0.005, dayGlassTint(C.glass, COOL_LIT, false, 0.14));
    f.box(s, u, y + 0.02, v - 0.008, 0.0434, 0.008, 0.06, stripe);
    f.box(s, u, y, v - 0.028, 0.044, 0.012, 0.014, C.iron);
    f.box(s, u, y, v + 0.026, 0.044, 0.012, 0.014, C.iron);
  });
}
/** Lit totem beside a service entrance. */
function totem(k: K, u: number, v: number, y: number, col: RGB, cross: boolean): void {
  const { f, s, e, on, wc } = k;
  f.rbox(s, u - 0.02, v - 0.008, u + 0.02, v + 0.008, y, 0.15, wc(rgb('#eceff0')));
  if (on) f.face(e, u, v + 0.008, 0, 1, -0.015, 0.015, y + 0.085, y + 0.14, col, 2.7, 0.003);
  else f.face(s, u, v + 0.008, 0, 1, -0.015, 0.015, y + 0.085, y + 0.14, wc(shade(col, 0.6)), 0, 0.003);
  if (cross) {
    f.face(s, u, v + 0.008, 0, 1, -0.003, 0.003, y + 0.1, y + 0.126, C.white, 0, 0.006);
    f.face(s, u, v + 0.008, 0, 1, -0.0095, 0.0095, y + 0.11, y + 0.116, C.white, 0, 0.0085);
  }
}
/** Tall engine-bay doors: frame, red leaf with panel lines and a row of lights. */
function bayDoors(k: K, bays: readonly number[], hw: number, v: number, h: number, frame: RGB, leaf: RGB, y = 0.008, arch = false): void {
  const { f, s, g, on, wc } = k;
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  for (const u of bays) {
    if (arch) {
      archFace(f, s, u, v, 0, 1, 0, hw + 0.012, y + 0.002, y + h + 0.012, wc(frame), 0, 0.0095);
      archFace(f, s, u, v, 0, 1, 0, hw, y + 0.004, y + h, wc(leaf), 0, 0.0125);
    } else {
      f.face(s, u, v, 0, 1, -hw - 0.012, hw + 0.012, y + 0.002, y + h + 0.014, wc(frame), 0, 0.0095);
      f.face(s, u, v, 0, 1, -hw, hw, y + 0.004, y + h, wc(leaf), 0, 0.0125);
    }
    const y1 = y + h * (arch ? 0.5 : 0.62), y2 = y + h * (arch ? 0.72 : 0.86);
    for (let i = 0; i < 3; i++) f.face(g, u, v, 0, 1, -hw * 0.86 + i * hw * 0.6, -hw * 0.86 + i * hw * 0.6 + hw * 0.5, y1, y2, gl, on ? 0.22 : 0, 0.0155);
    detail(f, () => { for (const t of [0.2, 0.4]) f.face(s, u, v, 0, 1, -hw * 0.94, hw * 0.94, y + h * t, y + h * t + 0.004, wc(shade(leaf, 0.7)), 0, 0.0155); });
  }
}
/** Evenly spread engine bays and the half width that fits between u0 and u1. */
function bayRow(u0: number, u1: number, n: number): { bays: number[]; hw: number } {
  const w = (u1 - u0) / n;
  return { bays: Array.from({ length: n }, (_, i) => u0 + (i + 0.5) * w), hw: Math.min(0.085, w * 0.36) };
}
/** Pair of blue police lamps on posts either side of a door. */
function blueLamps(k: K, u: number, v: number, du = 0.072): void {
  const { f, s, m, e, on, py } = k;
  detail(f, () => {
    for (const a of [-1, 1]) {
      f.box(m, u + a * du, py, v, 0.008, 0.062, 0.008, C.iron);
      if (on) f.box(e, u + a * du, py + 0.062, v, 0.02, 0.024, 0.02, POL_LIT, { e: 2.6 });
      else f.box(s, u + a * du, py + 0.062, v, 0.02, 0.024, 0.02, rgb('#3d5a86'));
    }
  });
}
const ROAD_YELLOW = rgb('#eab308');
/** Fire station forecourt: concrete apron, yellow keep-clear dashes, bay guide lines, one engine out and a hydrant (same layout as the older stations). */
function fireYard(k: K, bays: readonly number[], bayHW: number, vFront: number): void {
  const { f, s, m, hu, hv, boarded, on, wc } = k;
  const a = Math.max(-hu + 0.04, bays[0] - bayHW - 0.02), b = Math.min(hu - 0.04, bays[bays.length - 1] + bayHW + 0.02), y = 0.01;
  f.flat(s, a, vFront + 0.018, b, hv - 0.026, y, wc(P.concrete[1]));
  const n = Math.max(4, Math.round((b - a) / 0.07)), st = (b - a) / n;
  for (let i = 0; i < n; i += 2) f.flat(s, a + i * st, hv - 0.046, a + (i + 1) * st, hv - 0.029, y + 0.002, ROAD_YELLOW);
  if (boarded) return;
  detail(f, () => {
    for (const u of bays) for (const q of [-1, 1]) f.flat(s, u + q * (bayHW + 0.004) - 0.003, vFront + 0.022, u + q * (bayHW + 0.004) + 0.003, hv - 0.052, y + 0.002, ROAD_YELLOW);
    const u = bays[0], v = Math.min(hv - 0.082, vFront + 0.078);
    f.box(s, u, y + 0.008, v, 0.046, 0.04, 0.09, FIRE);
    f.box(s, u, y + 0.029, v + 0.036, 0.0475, 0.014, 0.021, wc(P.white));
    f.box(k.g, u, y + 0.031, v + 0.046, 0.038, 0.01, 0.006, dayGlassTint(C.glass, COOL_LIT, false, 0.14));
    for (const q of [-0.028, 0.028]) f.box(s, u, y + 0.002, v + q, 0.049, 0.014, 0.016, C.iron);
    for (const q of [-0.012, 0.012]) f.box(m, u + q, y + 0.052, v - 0.01, 0.003, 0.004, 0.084, P.steel);
    for (let i = 0; i < 7; i++) f.box(m, u, y + 0.0525, v - 0.046 + i * 0.012, 0.022, 0.003, 0.003, P.steel);
    if (on) f.box(k.e, u, y + 0.048, v + 0.038, 0.028, 0.008, 0.007, rgb('#ff5440'), { e: 2.8 });
  });
  fireHydrant(k, b + 0.028 <= hu - 0.04 ? b + 0.024 : Math.max(-hu + 0.045, a - 0.024), hv - 0.046, 0.008);
}
const FIRE = rgb('#c4302a');
const POL = rgb('#2f5fa8');
const POL_LIT = rgb('#7db4ff');

// ============================================================================
// COURTHOUSES
// ============================================================================

/** Moot hall: a half-timbered court room raised on stout arches over an open market floor (Tudor market-town tradition). */
function ctMoot(lot: Lot): void {
  const k = setOut(lot, 0, rgb('#b3a58a'), rgb('#857759'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const plaster = rgb('#eee2c4'), oak = rgb('#4d3a2a'), stone = rgb('#b9a988'), tile = rgb('#9a5a3f');
  const q: Rect = [X(-0.74), Y(-0.8), X(0.74), Y(0.26)];
  const gh = k.by(0.13, 0.16, 0.19), nu = k.by(4, 5, 7), nv = k.by(3, 4, 5), p = k.t(0.024);
  // undercroft
  f.rbox(s, q[0], q[1], q[2], q[3], py, 0.012, wc(rgb('#9c8d70')));
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) if (i === 0 || j === 0 || i === nu || j === nv) f.box(s, q[0] + p + ((q[2] - q[0] - 2 * p) * i) / nu, py + 0.012, q[1] + p + ((q[3] - q[1] - 2 * p) * j) / nv, p * 1.6, gh - 0.012, p * 1.6, wc(stone));
  const w = (q[2] - q[0] - 2 * p) / nu;
  for (let i = 0; i < nu; i++) { const u = q[0] + p + w * (i + 0.5); archFace(f, s, u, q[3] - p * 2.4, 0, 1, 0, w * 0.36, py + 0.013, py + gh - 0.012, wc(rgb('#3a3026')), 0, 0); }
  f.rbox(s, q[0] + p * 2, q[1] + p * 2, q[2] - p * 2.4, q[3] - p * 2.6, py + 0.012, gh - 0.02, wc(rgb('#5a4c3b')));
  f.rbox(s, q[0] - 0.004, q[1] - 0.004, q[2] + 0.004, q[3] + 0.004, py + gh - 0.008, 0.02, wc(stone));
  // jettied timber floor
  const b = blkR(k, [q[0] - 0.026, q[1] - 0.026, q[2] + 0.026, q[3] + 0.026], 1, plaster, oak, { y: py + gh + 0.0125, floorH: k.by(0.13, 0.15, 0.17), cornice: false, winH: 0.076, bayW: k.by(0.12, 0.15, 0.19), wFrac: 0.5 });
  detail(f, () => {
    for (const d of [0, 1]) {
      const L = d ? b.d : b.w, cu = d ? b.u1 : b.um, cv = d ? b.vm : b.v1, nx = d, nz = 1 - d, n = Math.round(L / k.by(0.06, 0.075, 0.095));
      for (let i = 0; i <= n; i++) f.face(s, cu, cv, nx, nz, -L / 2 + ((L - 0.01) * i) / n, -L / 2 + 0.01 + ((L - 0.01) * i) / n, b.y + 0.004, b.top - 0.002, wc(oak), 0, 0.0085);
      f.face(s, cu, cv, nx, nz, -L / 2, L / 2, b.y + 0.02, b.y + 0.03, wc(oak), 0, 0.011);
    }
  });
  const h = k.by(0.19, 0.3, 0.4), rt = gab(k, b, h, tile, { ridgeU: true, ov: 0.03, dorm: 3 });
  // cupola with clock and weathervane
  const c = k.t(0.044);
  f.box(s, 0, rt - 0.03, b.vm, c * 2, 0.11, c * 2, wc(plaster)); clockFace(f, 0, b.vm + c, 0, 1, rt + 0.045, c * 0.66, on); clockFace(f, c, b.vm, 1, 0, rt + 0.045, c * 0.66, on);
  pyr(k, 0, rt + 0.08, b.vm, c * 1.3, k.t(0.1), rgb('#5f8f80'));
  scales(k, 0, b.v1, b.y + b.top * 0 + 0.045, k.t(0.05));
  // outside stair to the court room
  const n = 8, sd = k.t(0.02), rise = gh + 0.012;
  for (let i = 0; i < n; i++) f.rbox(s, b.u1 + 0.002, b.v1 - (i + 1) * sd, b.u1 + k.t(0.07), b.v1 - i * sd - 0.001, py, (rise * (i + 1)) / n, wc(stone));
  if (on) for (const a of [-1, 1]) f.box(k.e, a * w, py + gh - 0.04, q[3] + 0.012, 0.018, 0.024, 0.018, C.glow, { e: 2.7 });
  // market cross-steps and stalls
  const mu = X(0.56), mv = Y(0.7);
  for (let i = 0; i < 3; i++) f.cyl(s, mu, py + i * 0.014, mv, k.t(0.07) * (1 - i * 0.26), 0.014, wc(stone), 8);
  f.cyl(s, mu, py + 0.042, mv, 0.01, k.t(0.11), wc(stone), 8, 0.007); f.box(s, mu, py + 0.042 + k.t(0.11), mv, 0.026, 0.026, 0.026, wc(stone)); f.hip(s, mu, py + 0.068 + k.t(0.11), mv, 0.034, 0.034, 0.018, wc(stone));
  if (!k.boarded) detail(f, () => { [-0.76, -0.42, -0.08].forEach((x, i) => { const u = X(x), v = Y(0.7), sw = k.t(0.05), col = rgb(['#c8553d', '#4f7f9a', '#d9a53a'][i]); f.box(s, u, py, v, sw * 1.7, 0.034, sw * 0.9, wc(rgb('#8a6844'))); for (const a of [-1, 1]) f.box(s, u + a * sw * 0.86, py, v + sw * 0.5, 0.006, 0.08, 0.006, wc(oak)); f.gable(s, u, py + 0.08, v, sw * 2, sw * 1.4, 0.026, col, true, 0.006); }); });
  trees(k, [[0.92, -0.9, 0.7], [-0.93, -0.92, 0.6]]);
  streetEdge(k, { lamps: 0.3, bench: 0.2 });
}

/** County courthouse on its square: a cross-shaped sandstone block with a columned porch on each front and a tall clock dome over the crossing. */
function ctCounty(lot: Lot): void {
  const k = setOut(lot, 1, rgb('#c2b69a'), rgb('#8f8467'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const stone = rgb('#d3ab7c'), trim = rgb('#f2e8cf'), cop = rgb('#5fa38f');
  grass(k, [-1, -1, -0.12, -0.06]); grass(k, [0.12, -1, 1, -0.06]); grass(k, [-1, 0.24, -0.12, 0.96]); grass(k, [0.12, 0.24, 1, 0.96]);
  const S = Math.min(k.hu, k.hv) - 0.06, cv = Y(-0.08), fh = k.by(0.115, 0.13, 0.14);
  const a = 0.42 * S, L = 0.74 * S;
  const cx = blkR(k, [-a, cv - L, a, cv + L], 2, stone, trim, { floorH: fh, wFrac: 0.42, winH: 0.076 });
  gab(k, cx, k.by(0.07, 0.11, 0.14), rgb('#7d5a48'), { ridgeU: false, wall: stone });
  for (const d of [-1, 1]) { const w = blkR(k, d < 0 ? [-L, cv - a, -a - 0.0125, cv + a] : [a + 0.0125, cv - a, L, cv + a], 2, stone, trim, { floorH: fh, wFrac: 0.42, winH: 0.076, y: py + 0.002 }); gab(k, w, k.by(0.07, 0.11, 0.14), rgb('#7d5a48'), { ridgeU: true, wall: stone }); }
  // porches front and right (seen from the street), simple steps on the others
  const dp = k.by(0.05, 0.07, 0.09), ch = fh * k.by(1.55, 1.55, 1.5);
  const et = cols(k, -a * 0.8, a * 0.8, cx.v1 + 0.006, dp, ch, 4, trim);
  pedi(k, -a * 0.84, a * 0.84, cx.v1 + 0.006, dp, et, k.by(0.05, 0.075, 0.09), trim, cop);
  const r = k.t(0.014);
  f.rbox(s, L + 0.012, cv - a * 0.8, L + dp + 0.02, cv + a * 0.8, py + 0.002, 0.02, wc(trim));
  for (let i = 0; i < 4; i++) f.cyl(s, L + dp, py + 0.022, cv - a * 0.68 + (a * 1.36 * i) / 3, r, ch - 0.004, wc(trim), 8, r * 0.88);
  f.rbox(s, L + 0.012, cv - a * 0.82, L + dp + 0.02, cv + a * 0.82, py + 0.022 + ch, 0.034, wc(trim));
  f.gable(s, L + 0.012 + (dp + 0.008) / 2, py + 0.056 + ch, cv, dp + 0.008, a * 1.64, k.by(0.05, 0.075, 0.09), wc(trim), true, 0.004);
  door(k, 0, cx.v1, 0.036, 0.1, trim, { arch: true, step: false, y: py + 0.02 });
  scales(k, 0, cx.v1 + dp + 0.004, et + 0.01, k.t(0.026));
  // tower base, clock stage and dome
  const y0 = cx.top + k.by(0.03, 0.05, 0.06), hw = a * 0.66;
  const y1 = tow(k, 0, cv, hw, y0, y0 + k.by(0.2, 0.3, 0.38), stone, trim, { bands: 1, slits: 0 });
  clocks(k, 0, cv, hw, y0 + k.by(0.2, 0.3, 0.38) - hw * 0.4 - 0.02, hw * 0.37);
  const top = domeOnDrum(f, 0, cv, y1, hw * 0.8, k.by(0.07, 0.1, 0.12), wc(trim), wc(cop), true, on ? 0.67 : 0);
  f.cyl(k.m, 0, top - 0.01, cv, 0.004, k.t(0.06), P.gold, 6, 0.001);
  trees(k, [[-0.84, 0.76, 0.75], [0.84, 0.76, 0.75], [-0.4, 0.84, 0.55], [0.42, 0.84, 0.55], [-0.86, -0.86, 0.8], [0.86, -0.86, 0.8]]);
  streetEdge(k, { lamps: 0.15, flag: 0.28, bench: -0.6 });
  void X;
}

/** High-rise justice centre: a slim slab with stone fins, glass court floors every third storey and a public hall at its foot. */
function ctHighRise(lot: Lot): void {
  const k = setOut(lot, 2, rgb('#b9b8b2'), rgb('#7f8280'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const stone = rgb('#dcd3bf'), bronze = rgb('#7a5a3c');
  const hall = gbox(k, [-0.96, -0.5, 0.96, 0.3], py, k.by(0.14, 0.17, 0.2), 1, bronze, { warm: true, e: 0.22, pitch: k.by(0.07, 0.09, 0.12) });
  f.rbox(s, hall.u0 - 0.014, hall.v0 - 0.014, hall.u1 + 0.014, hall.v1 + 0.04, hall.top, 0.02, wc(stone), { top: wc(rgb('#d9ccb0')) });
  // paved public roof: bright parapet and framed planters
  const ry = hall.top + 0.0195, pw = rgb('#f3eee0');
  parapet(f, hall.u0 - 0.014, hall.v0 - 0.014, hall.u1 + 0.014, hall.v1 + 0.04, hall.top + 0.02, 0.03, 0.016, wc(pw));
  const pv = Y(0.2) + k.by(0, 0.02, 0.03), pd = k.by(0.045, 0.075, 0.1);
  for (const a of [-1, 1]) for (const [x0, x1] of [[0.1, 0.44], [0.54, 0.88]]) planter(k, Math.min(a * X(x0), a * X(x1)), pv - pd, Math.max(a * X(x0), a * X(x1)), pv, ry, pw);
  for (const a of [-1, 1]) planter(k, Math.min(a * X(0.76), a * X(0.9)), Y(-0.38), Math.max(a * X(0.76), a * X(0.9)), Y(-0.38) + k.by(0.09, 0.2, 0.3), ry, pw);
  const q: Rect = [-0.62, -0.94, 0.62, -0.28], y0 = hall.top + 0.0205, fl = k.by(6, 8, 9), fh = k.by(0.1, 0.105, 0.115);
  // lower part behind the hall, then slab with recessed court floors
  f.rbox(s, X(q[0]), Y(q[1]), X(q[2]), Y(-0.51), py, y0 - py - 0.001, wc(stone));
  let y = y0;
  for (let g = 0; g * 3 < fl; g++) {
    const c = gbox(k, [q[0] + 0.03, q[1] + 0.03, q[2] - 0.03, q[3] - 0.03], y, fh * 1.1, 1, bronze, { sills: false, warm: true, e: 0.225, pitch: k.by(0.06, 0.08, 0.1) });
    y = c.top;
    const n = Math.min(2, fl - g * 3 - 1);
    if (n > 0) {
      const b = box(k, q, y, fh * n, stone);
      for (const d of [0, 1, 2, 3] as const) { const o = d === 0 ? [b.um, b.v1, 0, 1, b.w] : d === 1 ? [b.u1, b.vm, 1, 0, b.d] : d === 2 ? [b.um, b.v0, 0, -1, b.w] : [b.u0, b.vm, -1, 0, b.d]; for (let r = 0; r < n; r++) strip(k, o[0], o[1], o[2], o[3], o[4] - 0.03, y + r * fh + 0.022, y + (r + 1) * fh - 0.016, Math.round(o[4] / k.by(0.05, 0.065, 0.085)), dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.17 : 0, 0.004, 0.6, false); }
      y = b.top;
    }
  }
  const cr = box(k, [q[0] - 0.02, q[1] - 0.02, q[2] + 0.02, q[3] + 0.02], y, 0.03, stone, C.gravel); plant(k, cr, cr.top, 0.3);
  // full-height corner blades
  for (const a of [-1, 1]) for (const [v0, v1] of [[Y(q[1]) + 0.01, Y(q[1]) + 0.06], [Y(q[3]) - 0.05, Y(q[3]) + 0.024]]) f.rbox(s, a < 0 ? X(q[0]) - 0.03 : X(q[2]) + 0.006, v0, a < 0 ? X(q[0]) - 0.006 : X(q[2]) + 0.03, v1, y0, y - y0 + 0.08, wc(stone));
  // the scales on a solid stone panel at the head of the slab
  const sz = k.t(0.16), pf = Y(q[3]); f.rbox(s, -sz * 1.25, pf - 0.02, sz * 1.25, pf + 0.03, y + 0.05 - sz * 1.6, sz * 1.6, wc(rgb('#cbbfa5'))); scalePanel(k, 0, pf + 0.03, y + 0.05 - sz * 1.47, sz, rgb('#f6efdd'));
  // steps, bollards and a sword-straight water channel
  for (let i = 0; i < 4; i++) f.rbox(s, X(-0.5), hall.v1 + 0.042 + i * 0.022, X(0.5), hall.v1 + 0.0635 + i * 0.022, py, 0.032 - i * 0.008, wc(stone));
  door(k, 0, hall.v1, 0.06, 0.1, stone, { step: false, y: py + 0.03 });
  if (on) f.box(k.e, 0, hall.top - 0.008, hall.v1 + 0.03, 0.3, 0.006, 0.008, C.glow, { e: 2.7 });
  basin(k, [-0.94, 0.74, -0.2, 0.86], rgb('#d8d2c2'), 0.012); basin(k, [0.2, 0.74, 0.94, 0.86], rgb('#d8d2c2'), 0.012);
  trees(k, [[-0.84, 0.54, 0.5], [0.84, 0.54, 0.5], [-0.62, 0.56, 0.42], [0.62, 0.56, 0.42]]);
  streetEdge(k, { lamps: 0.14, flag: 0.3 });
}

/** Law courts with timber cone courtrooms standing under one wave-shaped roof, behind a glass wall. */
function ctCones(lot: Lot): void {
  const k = setOut(lot, 3, rgb('#c6c1b3'), rgb('#8c887b'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const cedar = rgb('#b9793f'), white = rgb('#eeeee8');
  // office spine at the back
  const sp = blk(k, [-0.96, -0.96, 0.96, -0.62], k.by(3, 3, 4), rgb('#d9cdb2'), white, { wFrac: 0.74, winH: 0.058 }); flt(k, sp, C.gravel);
  // glazed gallery
  const gh = k.by(0.15, 0.18, 0.21), g = gbox(k, [-0.94, -0.6, 0.94, 0.12], py, gh, 1, white, { warm: true, e: 0.21, base: C.teal, pitch: k.by(0.07, 0.09, 0.12) });
  const n = k.by(3, 4, 5), rise = k.by(0.045, 0.065, 0.085), yr = g.top + 0.004;
  wave(k, [g.u0 - 0.016, g.v0 + 0.002, g.u1 + 0.016, g.v1 + k.by(0.05, 0.09, 0.12)], yr, (t) => 0.014 + rise * (0.5 - 0.5 * Math.cos(t * n * Math.PI * 2)), n * 6, wc(rgb('#6f9d92')), wc(white), { th: 0.014 });
  // cones rising through the wave crests
  for (let i = 0; i < n; i++) {
    const u = g.u0 + (g.w * (i + 0.5)) / n, v = g.vm, r = (g.w / n) * 0.36, h = k.by(0.36, 0.5, 0.6) * (i % 2 ? 0.9 : 1);
    f.cyl(s, u, py + gh * 0.7, v, r, h - gh * 0.7, wc(i % 2 ? shade(cedar, 0.92) : cedar), 14, r * 0.4);
    detail(f, () => { for (let j = 0; j < 14; j++) { const a = (j / 14) * Math.PI * 2; bar(k, [u + Math.cos(a) * r * 0.86, py + gh + rise + 0.02, v + Math.sin(a) * r * 0.86], [u + Math.cos(a) * r * 0.41, py + h, v + Math.sin(a) * r * 0.41], 0.003, shade(cedar, 0.7), false); } });
    f.cyl(k.g, u, py + h, v, r * 0.44, 0.03, dayGlassTint(C.glass, WARM_LIT, on, 0.14), 14, r * 0.3, undefined, on ? 0.228 : 0);
    f.cyl(s, u, py + h + 0.03, v, r * 0.34, 0.008, wc(white), 14);
  }
  for (let i = 0; i <= n; i++) f.cyl(s, g.u0 + 0.01 + ((g.w - 0.02) * i) / n, py, g.v1 + k.by(0.036, 0.07, 0.095), 0.008, gh + 0.004, wc(white), 8);
  door(k, 0, g.v1, 0.05, 0.1, cedar); scales(k, X(0.5), Y(0.62), py + 0.05, k.t(0.1)); f.box(s, X(0.5), py, Y(0.62) + 0.012, k.t(0.12), 0.046, 0.05, wc(rgb('#a9a391')));
  if (on) for (const a of [-1, 1]) f.box(k.e, a * 0.075, py + 0.1, g.v1 + 0.02, 0.014, 0.024, 0.012, C.glow, { e: 2.7 });
  basin(k, [-0.94, 0.42, -0.2, 0.6], rgb('#dcd6c6'), 0.012);
  grass(k, [-0.94, 0.68, -0.2, 0.94]); trees(k, [[-0.8, 0.8, 0.6], [-0.5, 0.82, 0.5], [0.88, 0.86, 0.6]]);
  streetEdge(k, { lamps: 0.12, bikes: 0.7 });
}

/** Assize court with a temple-fronted centre and curved colonnades sweeping forward to two pavilions (Palladian tradition). */
function ctPalladian(lot: Lot): void {
  const k = setOut(lot, 4, rgb('#c9bc9c'), rgb('#94876a'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const st = rgb('#e3d3ac'), trim = rgb('#f4ecd6'), slate = rgb('#6e8290');
  const c = blk(k, [-0.48, -0.94, 0.48, -0.34], 2, st, trim, { floorH: k.by(0.125, 0.14, 0.15), wFrac: 0.42, winH: 0.08 });
  hip(k, c, k.by(0.07, 0.1, 0.13), slate);
  const dp = k.by(0.05, 0.075, 0.1), et = cols(k, c.u0 + c.w * 0.16, c.u1 - c.w * 0.16, c.v1, dp, k.by(0.17, 0.2, 0.22), k.by(4, 6, 6), trim);
  pedi(k, c.u0 + c.w * 0.13, c.u1 - c.w * 0.13, c.v1, dp, et, k.by(0.06, 0.09, 0.11), trim, slate); scales(k, 0, c.v1 + dp + 0.006, et + 0.012, k.t(0.032));
  door(k, 0, c.v1, 0.034, 0.1, trim, { step: false, y: py + 0.02 });
  // low saucer dome behind the pediment
  const dr = Math.min(c.w, c.d) * 0.3; f.cyl(s, 0, c.top + 0.03, c.vm, dr, k.by(0.07, 0.1, 0.12), wc(trim), 16); f.dome(s, 0, c.top + 0.03 + k.by(0.07, 0.1, 0.12), c.vm, dr * 0.96, wc(slate), 16, 4, 0.55);
  // quadrant colonnades, elliptical to fit the court
  const cu = X(0.48), R = X(0.32), cv = Y(0.06), sv = (Y(0.06) - Y(-0.5)) / R;
  for (const a of [-1, 1]) {
    const a0 = a < 0 ? Math.PI : Math.PI * 1.5, a1 = a0 + Math.PI / 2, ou = a * cu;
    const A0 = a0 + 0.06, A1 = a1 - 0.06, h = k.by(0.1, 0.12, 0.13);
    ring(k, ou, cv, R * 0.98, R * 1.3, A0, A1, 8, py, 0.012, wc(trim), wc(trim), { rows: 0, inRows: 0, sv });
    ring(k, ou, cv, R * 1.2, R * 1.27, A0, A1, 8, py + 0.012, h, wc(st), wc(st), { rows: 0, inRows: 0, sv });
    for (let i = 0; i <= 6; i++) { const t = A0 + 0.04 + ((A1 - A0 - 0.08) * i) / 6; f.cyl(s, ou + Math.cos(t) * R * 1.03, py + 0.012, cv + Math.sin(t) * R * 1.03 * sv, k.t(0.011), h, wc(trim), 8); }
    ring(k, ou, cv, R * 0.97, R * 1.31, A0 - 0.01, A1 + 0.01, 8, py + 0.012 + h, 0.022, wc(trim), wc(slate), { rows: 0, inRows: 0, rise: k.by(0.022, 0.034, 0.04), sv });
    const p = blk(k, a < 0 ? [-0.98, 0.0, -0.62, 0.5] : [0.62, 0.0, 0.98, 0.5], 1, st, trim, { floorH: k.by(0.14, 0.16, 0.17), wFrac: 0.4, winH: 0.08 });
    hip(k, p, k.by(0.06, 0.09, 0.11), slate); f.box(s, p.um, p.top + k.by(0.05, 0.075, 0.095), p.vm, 0.03, 0.0435, 0.03, wc(trim)); f.dome(s, p.um, p.top + k.by(0.09, 0.115, 0.135), p.vm, 0.018, wc(P.gold), 8, 3, 1);
  }
  oval(k, 0, Y(0.36), X(0.46), Y(0.3), py + 0.004, C.lawn, 24, 1); fountain(f, 0, Y(0.36), k.t(0.05), py + 0.006, on, true);
  if (on) for (const a of [-1, 1]) f.box(k.e, a * c.w * 0.25, py + 0.12, c.v1 + 0.016, 0.014, 0.024, 0.014, C.glow, { e: 2.7 });
  for (const a of [-1, 1]) hedge(k, a < 0 ? [-0.96, 0.62, -0.2, 0.68] : [0.2, 0.62, 0.96, 0.68]);
  trees(k, [[-0.86, -0.86, 0.75], [0.86, -0.86, 0.75], [-0.84, 0.82, 0.45], [0.84, 0.82, 0.45]]);
  streetEdge(k, { lamps: 0.14, bench: 0.5 });
}

/** Supreme court: a pale marble temple on a very high stepped plinth, flanked by lower wings and bronze lamp standards. */
function ctSupreme(lot: Lot): void {
  const k = setOut(lot, 5, rgb('#cfcabc'), rgb('#96917f'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const mar = rgb('#efebe0'), trim = rgb('#fbf8ef'), roof = rgb('#a9b2ae');
  const ph = k.by(0.09, 0.13, 0.16), fv = Y(0.18);
  f.rbox(s, X(-0.98), Y(-0.98), X(0.98), fv, py, ph, wc(rgb('#d9d4c5')), { top: wc(rgb('#e4dfd1')) });
  // monumental stair between cheek walls
  const sw = X(0.44), ns = k.by(6, 9, 11), sd = k.by(0.022, 0.026, 0.03);
  for (let i = 0; i < ns; i++) f.rbox(s, -sw, fv + i * sd, sw, fv + (i + 1) * sd - 0.0008, py, ph * (1 - i / ns) - 0.003, wc(i % 2 ? mar : rgb('#dedacd')));
  for (const a of [-1, 1]) { f.rbox(s, a < 0 ? -sw - 0.05 : sw + 0.002, fv, a < 0 ? -sw - 0.002 : sw + 0.05, fv + ns * sd * 0.72, py, ph * 0.8, wc(mar)); const u = a * (sw + 0.026), v = fv + ns * sd * 0.56; f.box(s, u, py + ph * 0.8, v, 0.036, 0.012, 0.036, wc(trim)); f.cyl(k.m, u, py + ph * 0.8 + 0.012, v, 0.006, 0.075, wc(rgb('#7a5a34')), 8, 0.004); if (on) f.dome(k.e, u, py + ph * 0.8 + 0.09, v, 0.015, C.glow, 8, 4, 1.1, 2.7); else f.dome(s, u, py + ph * 0.8 + 0.09, v, 0.015, wc(rgb('#d9d2bd')), 8, 4, 1.1); }
  const y = py + ph;
  for (const a of [-1, 1]) { const w = blk(k, a < 0 ? [-0.95, -0.92, -0.46, -0.1] : [0.46, -0.92, 0.95, -0.1], 2, mar, trim, { y, wFrac: 0.36, office: false }); flt(k, w, rgb('#c9c6b9')); }
  const c = box(k, [-0.44, -0.95, 0.44, -0.06], y, k.by(0.27, 0.32, 0.36), mar, trim);
  talls(k, c, [1, 3], y + 0.23, y + k.by(0.255, 0.3, 0.335), k.by(0.1, 0.14, 0.18), { warm: true, frac: 0.5 });
  const dp = k.by(0.055, 0.085, 0.11), et = cols(k, c.u0 + 0.012, c.u1 - 0.012, c.v1 - 0.003, dp, k.by(0.2, 0.25, 0.29), k.by(6, 8, 8), trim, y);
  // floodlit porch: a warm wash on the wall behind the columns and an uplight in every bay
  if (on) {
    const nc = k.by(6, 8, 8), w = c.w - 0.03, ch = k.by(0.2, 0.25, 0.29);
    f.face(k.e, 0, c.v1, 0, 1, -w / 2, w / 2, y + 0.024, y + ch, rgb('#ffe3b0'), 2.4, 0.004);
    for (let i = 0; i < nc - 1; i++) f.box(k.e, -w / 2 + (w * (i + 0.5)) / (nc - 1), y + 0.021, c.v1 + dp * 0.55, w / nc * 0.3, 0.008, 0.016, C.glow, { e: 2.8 });
    f.rbox(k.e, -w / 2, c.v1 + dp + 0.0145, w / 2, c.v1 + dp + 0.0185, et - 0.03, 0.006, C.glow, { e: 2.6 });
  }
  const B: Bx = { ...c, v1: c.v1 + dp + 0.006, vm: (c.v0 + c.v1 + dp + 0.006) / 2, d: c.v1 + dp + 0.006 - c.v0, top: Math.max(et, c.top) + 0.004 };
  f.rbox(s, B.u0 - 0.008, B.v0 - 0.008, B.u1 + 0.008, B.v1 + 0.008, B.top - 0.03, 0.03, wc(trim));
  gab(k, B, k.by(0.08, 0.12, 0.15), roof, { ridgeU: false, wall: trim, ov: 0.012 }); scales(k, 0, B.v1 + 0.003, B.top + 0.012, k.t(0.042));
  door(k, 0, c.v1, 0.042, 0.13, trim, { y: y + 0.02, step: false, col: rgb('#7a5a34') });
  for (const a of [-1, 1]) { fountain(f, a * X(0.74), Y(0.56), k.t(0.052), py, on, true); }
  grass(k, [-0.98, 0.76, -0.56, 0.95]); grass(k, [0.56, 0.76, 0.98, 0.95]);
  trees(k, [[-0.78, 0.85, 0.42], [0.78, 0.85, 0.42]]);
  streetEdge(k, { lamps: 0.5, flag: 0.86 });
}

/** Prairie courthouse: long low brick walls, ribbon windows and deep floating eaves crossing over a square tower. */
function ctPrairie(lot: Lot): void {
  const k = setOut(lot, 6, rgb('#c0ad88'), rgb('#8d7a56'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const br = rgb('#b87a45'), trim = rgb('#eadcb8'), roof = rgb('#8c4a34');
  grass(k, [-1, 0.32, 1, 0.96]);
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  const slab = (q: Rect, y: number, h: number, ov: number, rise: number): Bx => {
    const b = box(k, q, y, h, br, trim);
    f.rbox(s, b.u0 - 0.006, b.v0 - 0.006, b.u1 + 0.006, b.v1 + 0.006, y + h * 0.36, 0.012, wc(trim));
    strip(k, b.um, b.v1, 0, 1, b.w - 0.03, y + h * 0.36 + 0.02, y + h - 0.014, Math.round(b.w / k.by(0.045, 0.055, 0.07)), gl, on ? 0.23 : 0, 0.004, 0.7);
    strip(k, b.u1, b.vm, 1, 0, b.d - 0.03, y + h * 0.36 + 0.02, y + h - 0.014, Math.round(b.d / k.by(0.045, 0.055, 0.07)), gl, on ? 0.23 : 0, 0.004, 0.7);
    pitchedRoof(f, b.u0 - ov, b.v0 - ov * 0.6, b.u1 + ov, b.v1 + ov, b.top, rise, wc(roof), { kind: 'hip', overhang: 0.006, trim: wc(trim) });
    return b;
  };
  const o = k.by(0.035, 0.06, 0.08), r = k.by(0.045, 0.065, 0.08);
  const lo = slab([-0.92, -0.62, 0.92, 0.06], py, k.by(0.13, 0.15, 0.17), o, r);
  slab([-0.3, -0.92, 0.36, 0.22], lo.top + 0.02, k.by(0.11, 0.13, 0.15), o, r);
  f.rbox(s, X(-0.3), Y(-0.92), X(0.36), Y(0.22), py, lo.top + 0.02 - py - 0.0005, wc(br));
  // tower with vertical piers and a flat floating cap
  const tq: Rect = [-0.7, -0.66, -0.36, -0.3], th = k.by(0.48, 0.62, 0.74), t = box(k, tq, py, th, br, trim);
  for (let i = 0; i < 4; i++) for (const d of [0, 1]) { const cu = d ? t.u1 : t.u0 + (t.w * (i + 0.5)) / 4, cv = d ? t.v0 + (t.d * (i + 0.5)) / 4 : t.v1; f.face(k.g, cu, cv, d, 1 - d, -t.w * 0.07, t.w * 0.07, t.top - th * 0.34, t.top - 0.03, gl, on ? 0.23 : 0, 0.004); }
  f.rbox(s, t.u0 - o * 0.7, t.v0 - o * 0.7, t.u1 + o * 0.7, t.v1 + o * 0.7, t.top, 0.02, wc(trim), { top: wc(roof) }); f.rbox(s, t.u0 + t.w * 0.25, t.v0 + t.d * 0.25, t.u1 - t.w * 0.25, t.v1 - t.d * 0.25, t.top + 0.02, 0.05, wc(br), { top: wc(trim) });
  // entry walls and urns
  const ev = Y(0.22); door(k, X(0.03), ev, 0.05, 0.095, trim); 
  const eu = X(0.03), sz = k.t(0.092); scalePanel(k, eu, ev, py + 0.122, sz, rgb('#f3e8c8'));
  // tall art-glass windows either side of the door: cream frames, amber and green lights
  { const x0 = X(-0.3) + 0.012, x1 = X(0.36) - 0.012, gap = sz * 1.06 + 0.02, wy0 = py + 0.055, wy1 = lo.top + 0.012;
    for (const [a, b, n] of [[x0, eu - gap, k.by(2, 3, 4)], [eu + gap, x1, k.by(1, 3, 4)]]) for (let i = 0; i < n; i++) {
      const w = (b - a) / n, u = a + (i + 0.5) * w, hw = Math.min(w * 0.34, 0.03);
      f.face(s, u, ev, 0, 1, -hw - 0.006, hw + 0.006, wy0 - 0.006, wy1 + 0.006, wc(trim), 0, 0.004);
      f.face(k.g, u, ev, 0, 1, -hw, hw, wy0, wy1, gl, on ? 0.33 + i * 0.006 + (a > eu ? 0.003 : 0) : 0, 0.0065);
      detail(f, () => { f.face(s, u, ev, 0, 1, -0.002, 0.002, wy0, wy1, wc(trim), 0, 0.0085); for (let j = 0; j < 4; j++) f.face(k.g, u, ev, 0, 1, (j % 2 ? 0.15 : -0.85) * hw, (j % 2 ? 0.85 : -0.15) * hw, wy1 - 0.012 - (j >> 1) * 0.02, wy1 - 0.002 - (j >> 1) * 0.02, rgb(j % 3 ? '#d9962e' : '#5f9a52'), on ? 0.36 + j * 0.004 : 0, 0.0085); });
    } }
  for (const a of [-1, 1]) { const u = X(0.03) + a * k.t(0.11); f.rbox(s, u - 0.016, ev + 0.012, u + 0.016, ev + k.t(0.11), py, 0.05, wc(br), { top: wc(trim) }); f.cyl(s, u, py + 0.05, ev + k.t(0.1), 0.01, 0.02, wc(trim), 8, 0.024); if (on) f.box(k.e, u, py + 0.05, ev + k.t(0.045), 0.02, 0.028, 0.02, C.glow, { e: 2.7 }); else f.dome(s, u, py + 0.068, ev + k.t(0.1), 0.018, rgb('#5f9a46'), 7, 3, 0.8); }
  path(k, [-0.05, 0.34, 0.11, 0.96], rgb('#d8c49a'));
  hedge(k, [-0.9, 0.36, -0.22, 0.42]); hedge(k, [0.3, 0.36, 0.9, 0.42]);
  trees(k, [[-0.82, 0.74, 0.85], [0.82, 0.72, 0.85], [0.44, 0.82, 0.55]]);
  streetEdge(k, { lamps: 0.2, flag: -0.24, bench: 0.56 });
}

/** Magistrates' court in red brick and white stone: curly gables, tall chimneys and a corner oriel tower (Queen Anne Revival). */
function ctQueenAnne(lot: Lot): void {
  const k = setOut(lot, 7, rgb('#b6ad9f'), rgb('#857c6d'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const br = rgb('#b3452f'), trim = rgb('#f3ead4'), slate = rgb('#5c6f7f');
  const b = blk(k, [-0.94, -0.92, 0.94, 0.22], 3, br, trim, { wFrac: 0.52, winH: 0.074, bayW: k.by(0.1, 0.13, 0.16), office: false });
  const h = k.by(0.15, 0.23, 0.29); hip(k, b, h, slate, { dorm: 0 });
  // curly gables on the street front
  const gable = (u: number, w: number, hh: number, arms: boolean): void => {
    const v = b.v1, tiers: Array<[number, number]> = [[1, 0.34], [0.72, 0.3], [0.44, 0.22]];
    let y = b.top - 0.004;
    for (const [q, r] of tiers) { f.rbox(s, u - (w / 2) * q, v - 0.05, u + (w / 2) * q, v + 0.014, y, hh * r, wc(br)); f.rbox(s, u - (w / 2) * q - 0.006, v - 0.053, u + (w / 2) * q + 0.006, v + 0.018, y + hh * r, 0.008, wc(trim)); y += hh * r + 0.008; for (const a of [-1, 1]) f.cyl(s, u + a * (w / 2) * (q - 0.05), y, v - 0.018, 0.009, 0.014, wc(trim), 8, 0.004); }
    archFace(f, s, u, v + 0.014, 0, 1, 0, w * 0.12, y, y + w * 0.14, wc(trim), 0, 0);
    archFace(f, s, u, v - 0.05, 0, -1, 0, w * 0.12, y, y + w * 0.14, wc(trim), 0, 0);
    if (arms) { scalePanel(k, u, v + 0.0185, b.top + hh * 0.07, w * 0.25, rgb('#f6eccf')); return; }
    f.face(s, u, v + 0.014, 0, 1, -w * 0.17, w * 0.17, b.top + hh * 0.06, b.top + hh * 0.3, wc(trim), 0, 0.004); f.face(k.g, u, v + 0.014, 0, 1, -w * 0.14, w * 0.14, b.top + hh * 0.08, b.top + hh * 0.28, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.24 : 0, 0.0075);
  };
  const gw = b.w * 0.27; gable(b.u0 + gw * 0.62, gw, k.by(0.17, 0.25, 0.31), false); gable(b.um + b.w * 0.1, gw * 1.1, k.by(0.21, 0.31, 0.38), true);
  // dormers on the right-hand slope and beside the gables, and a white ridge lantern
  const dw = k.by(0.07, 0.11, 0.14), run = b.d / 2, sl = h / run, dh = dw * 0.7;
  for (const q of [-0.26, 0.12]) dormer(k, b.u1 - run * 0.24, b.vm + b.d * q, 1, b.top + run * 0.24 * sl - 0.004, dw, dh, Math.min(dh / sl + 0.05, run * 0.7), trim, slate);
  dormer(k, b.um - b.w * 0.13, b.v1 - run * 0.3, 0, b.top + run * 0.3 * sl - 0.004, dw, dh, Math.min(dh / sl + 0.05, run * 0.6), trim, slate);
  const lr = k.t(0.04), lu = b.um - b.w * 0.05, lt = drum(k, lu, b.vm, lr, b.top + h - 0.01, k.t(0.08), trim, trim, { seg: 8, rows: 1, warm: true, e: 0.34 });
  f.cyl(s, lu, lt, b.vm, lr * 1.25, k.t(0.07), wc(C.copper), 8, 0.004);
  // corner tower with bell-shaped copper cap
  const r = k.by(0.075, 0.12, 0.16), tu = b.u1 - r * 0.5, tv = b.v1 - r * 0.5, t = drum(k, tu, tv, r, py, b.top - py + 0.06, br, trim, { seg: 12, rows: 4, warm: true, frac: 0.5, winH: 0.6 });
  f.cyl(s, tu, t, tv, r * 1.12, r * 0.7, wc(C.copper), 12, r * 0.62); f.cyl(s, tu, t + r * 0.7, tv, r * 0.62, r * 0.9, wc(C.copper), 12, r * 0.14); f.cyl(s, tu, t + r * 1.6, tv, r * 0.14, r * 0.7, wc(C.copper), 8, 0.002);
  for (const [x, y] of [[-0.5, -0.5], [0.3, -0.6], [0.62, -0.3]]) roofChimney(k, X(x), Y(y), b.top + h * 0.3, k.t(0.04), h * 0.7 + 0.07, wc(br), wc(trim));
  const du = b.um + b.w * 0.1; door(k, du, b.v1, 0.044, 0.1, trim, { arch: true });
  if (on) for (const a of [-1, 1]) f.box(k.e, du + a * 0.07, py + 0.085, b.v1 + 0.02, 0.014, 0.024, 0.014, C.glow, { e: 2.7 });
  rail(k, X(-0.96), du - 0.08, Y(0.5), py, 0.05, C.iron, 0); rail(k, du + 0.08, X(0.96), Y(0.5), py, 0.05, C.iron, 0);
  grass(k, [-0.96, 0.3, 0.0, 0.46]);
  trees(k, [[-0.8, 0.74, 0.6], [-0.36, 0.76, 0.5], [0.84, 0.74, 0.6]]);
  streetEdge(k, { lamps: 0.5, bench: 0.1, flag: -0.56 });
}

// ============================================================================
// POST OFFICES
// ============================================================================

/** Coaching inn mail office: galleried timber ranges round a cobbled yard, an arch for the mail coach and a hanging sign. */
function poCoach(lot: Lot): void {
  const k = setOut(lot, 8, rgb('#ada08a'), rgb('#7f735d'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const pl = rgb('#efe0bd'), oak = rgb('#553e2b'), tile = rgb('#a35f42');
  const o = { cornice: false, wFrac: 0.44, winH: 0.06 } as const, h = k.by(0.12, 0.18, 0.23);
  const bk = blk(k, [-0.96, -0.94, 0.96, -0.5], 2, pl, oak, o); gab(k, bk, h, tile, { dorm: 2, ov: 0.022 });
  const l = blk(k, [-0.96, -0.478, -0.5, 0.52], 2, pl, oak, { ...o, y: py + 0.002 }); gab(k, l, h * 0.86, tile, { ridgeU: false, ov: 0.022, wall: pl });
  // street range with the coach arch
  const r = blk(k, [0.36, -0.1, 0.96, 0.52], 2, pl, oak, o); gab(k, r, h, tile, { ridgeU: false, ov: 0.022, wall: pl });
  const au0 = X(-0.478), au1 = X(0.34), ab = blkR(k, [au0, Y(0.1), au1, Y(0.48)], 1, pl, oak, { ...o, y: py + 0.125, floorH: 0.1 }); gab(k, ab, h * 0.72, tile, { ridgeU: true, ov: 0.018 });
  f.rbox(s, au0, ab.v0, au1, ab.v1, py + 0.108, 0.0165, wc(oak));
  for (const u of [au0 + 0.014, au1 - 0.014]) for (const v of [ab.v0 + 0.014, ab.v1 - 0.014]) f.box(s, u, py, v, 0.024, 0.108, 0.024, wc(oak));
  // first-floor gallery on the back range, seen through the yard
  const gv = bk.v1 + k.by(0.035, 0.055, 0.07);
  f.rbox(s, X(-0.46), bk.v1 + 0.01, X(0.94), gv, py + 0.106, 0.012, wc(oak));
  for (let i = 0; i <= k.by(4, 6, 8); i++) f.box(s, X(-0.45) + ((X(0.93) - X(-0.45)) * i) / k.by(4, 6, 8), py, gv - 0.008, 0.012, 0.19, 0.012, wc(oak));
  rail(k, X(-0.45), X(0.93), gv - 0.0125, py + 0.118, 0.034, rgb('#7a5a3c'));
  // timber studs
  detail(f, () => { for (const b of [l, r]) { const n = 5; for (let i = 0; i <= n; i++) f.face(s, b.um, b.v1, 0, 1, -b.w / 2 + ((b.w - 0.012) * i) / n, -b.w / 2 + 0.012 + ((b.w - 0.012) * i) / n, py + FLOOR_H + 0.012, b.top - 0.004, wc(oak), 0, 0.0095); } for (let i = 0; i <= 6; i++) f.face(s, r.u1, r.vm, 1, 0, -r.d / 2 + ((r.d - 0.012) * i) / 6, -r.d / 2 + 0.012 + ((r.d - 0.012) * i) / 6, py + FLOOR_H + 0.012, r.top - 0.004, wc(oak), 0, 0.0095); });
  // mail coach in the arch mouth
  if (!k.boarded) {
    const u = X(-0.06), v = Y(0.72), q = k.t(0.8);
    f.box(s, u, py + 0.026 * q, v, 0.08 * q, 0.044 * q, 0.046 * q, wc(rgb('#a92e27'))); f.box(s, u, py + 0.07 * q, v, 0.086 * q, 0.007 * q, 0.05 * q, C.iron); f.box(s, u, py + 0.077 * q, v, 0.05 * q, 0.016 * q, 0.034 * q, wc(rgb('#8a6440')));
    f.box(k.g, u, py + 0.044 * q, v, 0.036 * q, 0.018 * q, 0.0475 * q, dayGlassTint(C.glass, WARM_LIT, false, 0.14));
    detail(f, () => { for (const a of [-1, 1]) for (const b of [-1, 1]) for (let i = 0; i < 6; i++) { const t = i * 1.047, t2 = t + 1.047, R = 0.02 * q; bar(k, [u + a * 0.03 * q + Math.cos(t) * R, py + 0.022 * q + Math.sin(t) * R, v + b * 0.028 * q], [u + a * 0.03 * q + Math.cos(t2) * R, py + 0.022 * q + Math.sin(t2) * R, v + b * 0.028 * q], 0.003, C.gold, false); } for (const b of [-1, 1]) for (const d of [0.08, 0.13]) { const hu2 = u - d * q, hv2 = v + b * 0.012 * q, c = rgb(b > 0 ? '#6b4630' : '#3f332c'); f.box(s, hu2, py + 0.02 * q, hv2, 0.036 * q, 0.016 * q, 0.012 * q, c); for (const e of [-1, 1]) f.box(s, hu2 + e * 0.013 * q, py, hv2, 0.005 * q, 0.02 * q, 0.008 * q, c); f.box(s, hu2 - 0.021 * q, py + 0.03 * q, hv2, 0.01 * q, 0.018 * q, 0.008 * q, c); } });
  }
  envelope(k, r.um, r.v1, py + 0.118, k.t(0.075)); door(k, r.um, r.v1, 0.03, 0.082, oak); letterBox(k, r.u1 - 0.02, r.v1 + 0.04);
  // hanging sign on a post
  const pu = X(-0.74), pv = Y(0.78); f.box(s, pu, py, pv, 0.012, 0.19, 0.012, wc(oak)); f.box(s, pu + 0.03, py + 0.176, pv, 0.07, 0.008, 0.008, wc(oak)); f.box(s, pu + 0.036, py + 0.12, pv, 0.046, 0.05, 0.006, wc(rgb('#a92e27'))); envelope(k, pu + 0.036, pv - 0.0085, py + 0.133, 0.03);
  if (on) f.box(k.e, X(-0.06), py + 0.09, ab.v1 - 0.004, 0.02, 0.018, 0.02, C.glow, { e: 2.7 });
  trees(k, [[0.86, 0.8, 0.5]]);
  streetEdge(k, { lamps: 0.42 });
}

/** Telegraph post office: a brick hall with a lattice wire tower on the roof and rows of insulators and wires. */
function poTelegraph(lot: Lot): void {
  const k = setOut(lot, 9, rgb('#b2aa9c'), rgb('#827a6c'), SALT);
  const { f, s, m, X, Y, py, on, wc } = k;
  const br = rgb('#8e4b38'), trim = rgb('#e6d7b2'), slate = rgb('#5d6f78');
  const b = blk(k, [-0.86, -0.88, 0.86, 0.2], 3, br, trim, { wFrac: 0.52, winH: 0.072, bayW: k.by(0.11, 0.14, 0.18) }), mh = k.by(0.08, 0.12, 0.15);
  man(k, b, mh, slate);
  // corner pavilions break the roof line
  for (const a of [-1, 1]) { const u = a < 0 ? b.u0 + b.w * 0.13 : b.u1 - b.w * 0.13, w = b.w * 0.15; f.rbox(s, u - w, b.v1 - w * 1.4, u + w, b.v1 + 0.014, b.top - 0.01, mh * 0.8, wc(br)); f.rbox(s, u - w - 0.008, b.v1 - w * 1.4 - 0.008, u + w + 0.008, b.v1 + 0.022, b.top - 0.01 + mh * 0.8, 0.012, wc(trim)); f.hip(s, u, b.top + 0.002 + mh * 0.8, b.v1 - w * 0.7 + 0.007, w * 2.1, w * 1.5 + 0.02, mh * 0.9, wc(slate)); }
  // lattice tower
  const y0 = b.top + mh, H = k.by(0.36, 0.5, 0.62), w0 = k.t(0.075), w1 = k.t(0.03), c = wc(rgb('#c9d0cf')), ir = rgb('#4b5a5e');
  f.box(s, 0, y0 - 0.006, b.vm, w0 * 2.4, 0.03, w0 * 2.4, wc(trim));
  const P4 = (i: number, t: number): V3 => { const w = w0 + (w1 - w0) * t; return [(i === 0 || i === 3 ? -1 : 1) * w, y0 + 0.024 + H * t, b.vm + (i < 2 ? 1 : -1) * w]; };
  const lv = 4;
  for (let i = 0; i < 4; i++) { bar(k, P4(i, 0), P4(i, 1), 0.006, ir); const j = (i + 1) % 4; for (let l = 0; l < lv; l++) { bar(k, P4(i, l / lv), P4(j, (l + 1) / lv), 0.0032, ir); bar(k, P4(j, l / lv), P4(i, (l + 1) / lv), 0.0036, ir); bar(k, P4(i, (l + 1) / lv), P4(j, (l + 1) / lv), 0.004, ir); } }
  // crossarms with insulators, wires out to the street poles
  const arms = [0.62, 0.8, 0.98];
  arms.forEach((t, i) => { const y = y0 + 0.024 + H * t, L = k.t(0.1 - i * 0.014); f.rbox(s, -L, b.vm + w1 + 0.018, L, b.vm + w1 + 0.028, y, 0.01, wc(rgb('#7a5c3f'))); for (let j = 0; j < 5; j++) f.cyl(s, -L * 0.9 + (L * 1.8 * j) / 4, y + 0.01, b.vm + w1 + 0.023, 0.005, 0.014, c, 6, 0.003); });
  if (on) f.box(k.e, 0, y0 + 0.03 + H, b.vm, 0.018, 0.022, 0.018, rgb('#ff6a45'), { e: 2.8 }); else f.box(s, 0, y0 + 0.03 + H, b.vm, 0.018, 0.022, 0.018, wc(rgb('#7a4a3c')));
  for (const a of [-1, 1]) { const u = X(a * 0.94), v = Y(0.7), h = k.by(0.24, 0.32, 0.38); f.cyl(s, u, py, v, 0.008, h, wc(rgb('#7a5c3f')), 6, 0.006); for (const q of [0.86, 0.96]) f.rbox(s, u - 0.032, v - 0.004, u + 0.032, v + 0.004, py + h * q, 0.007, wc(rgb('#7a5c3f'))); detail(f, () => { for (let i = 0; i < 3; i++) bar(k, [u + (i - 1) * 0.02, py + h * 0.98, v], [-k.t(0.05) * -a + i * 0.01, y0 + 0.036 + H * arms[1], b.vm + w1 + 0.023], 0.0014, C.iron); }); }
  // arcaded entrance
  arcade(k, X(-0.36), X(0.36), b.v1 + 0.004, k.by(0.05, 0.075, 0.1), 0.1, trim, slate, k.by(0.08, 0.11, 0.14)); envelope(k, 0, b.v1, py + FLOOR_H * 1.0 + 0.056, k.t(0.08)); void m;
  door(k, 0, b.v1, 0.034, 0.08, trim, { step: false }); letterBox(k, X(0.46), b.v1 + 0.05); letterBox(k, X(0.52), b.v1 + 0.05);
  grass(k, [-0.96, 0.44, -0.4, 0.62]); van(k, X(0.66), Y(0.62), py, rgb('#b8342b'), C.gold); trees(k, [[-0.68, 0.54, 0.5]]);
  streetEdge(k, { lamps: 0.34, bench: -0.1, flag: 0.2 });
}

/** Airmail office: a streamlined cream building with a rounded end, a roof beacon and a mail plane on a pylon. */
function poAirmail(lot: Lot): void {
  const k = setOut(lot, 10, rgb('#bfb9ab'), rgb('#8a8577'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const cr = rgb('#efe2c2'), blue = rgb('#2d6ca2'), red = rgb('#c93a2c');
  const r = k.by(0.18, 0.34, 0.5), v1 = Y(0.16), vc = v1 - r, h = 2 * FLOOR_H + 0.05;
  const b = blkR(k, [X(-0.94), v1 - 2 * r, X(0.94) - r, v1], 2, cr, blue, { cornice: false, floorH: FLOOR_H + 0.025, wFrac: 0.8, winH: 0.05, bayW: k.by(0.13, 0.17, 0.21) });
  const cu = X(0.94) - r; f.cyl(s, cu, py, vc, r - 0.001, h - 0.001, wc(cr), 24, r - 0.001, wc(C.gravel));
  const gl = dayGlassTint(C.glass, COOL_LIT, on, 0.14);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 12; i++) { const a = -Math.PI / 2 + ((i + 0.5) / 12) * Math.PI, ap = r * Math.cos(Math.PI / 24), w = r * Math.sin(Math.PI / 24) * 0.94; f.face(k.g, cu + Math.cos(a) * ap, vc + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -w, w, py + j * (FLOOR_H + 0.025) + 0.046, py + j * (FLOOR_H + 0.025) + 0.1, gl, on ? 0.2 : 0, 0.004); }
  // three speed stripes and rounded eyebrow
  for (const y of [0.122, 0.132, 0.142]) { f.cyl(s, cu, py + y, vc, r + 0.0065, 0.004, wc(blue), 24); f.rbox(s, b.u0 - 0.006, b.v0 - 0.006, cu - 0.004, b.v1 + 0.0065, py + y, 0.004, wc(blue)); }
  f.rbox(s, b.u0 - 0.01, b.v0 - 0.01, cu, b.v1 + 0.01, py + h, 0.024, wc(cr), { top: wc(C.gravel) }); f.cyl(s, cu, py + h + 0.0005, vc, r + 0.0095, 0.0225, wc(cr), 24, r + 0.0095, wc(C.gravel));
  // stepped beacon tower with a rotating light
  const tu = b.u0 + b.w * 0.3, tv = b.vm, y0 = py + h + 0.024;
  let y = y0; [[0.08, 0.1], [0.06, 0.14], [0.042, 0.1]].forEach(([w, q]) => { f.box(s, tu, y, tv, k.t(w) * 2, q * k.by(0.9, 1.2, 1.4), k.t(w) * 2, wc(cr)); f.box(s, tu, y + q * k.by(0.9, 1.2, 1.4), tv, k.t(w) * 2.1, 0.01, k.t(w) * 2.1, wc(blue)); y += q * k.by(0.9, 1.2, 1.4) + 0.01; });
  f.cyl(s, tu, y, tv, k.t(0.026), 0.014, wc(blue), 10); if (on) f.cyl(k.e, tu, y + 0.014, tv, k.t(0.02), 0.032, rgb('#fff2bf'), 10, k.t(0.02), undefined, 2.9); else f.cyl(k.g, tu, y + 0.014, tv, k.t(0.02), 0.032, gl, 10); f.dome(s, tu, y + 0.046, tv, k.t(0.026), wc(blue), 10, 3, 0.7);
  // mail plane on a pylon over the forecourt
  const pu = X(0.5), pv = Y(0.62), L = k.by(0.12, 0.2, 0.25), py2 = py + k.by(0.17, 0.24, 0.29);
  f.cyl(s, pu, py, pv, k.t(0.032), 0.02, wc(cr), 10); bar(k, [pu, py + 0.02, pv], [pu, py2, pv], 0.007, rgb('#8c979c'));
  f.rbox(s, pu - L * 0.42, pv - L * 0.09, pu + L * 0.42, pv + L * 0.09, py2, L * 0.17, wc(red)); f.gable(s, pu + L * 0.0, py2 + L * 0.17, pv, L * 0.84, L * 0.18, L * 0.05, wc(red), true, 0);
  f.quad(s, [pu + L * 0.42, py2 + L * 0.17, pv + L * 0.09], [pu + L * 0.42, py2, pv + L * 0.09], [pu + L * 0.86, py2 + L * 0.12, pv + L * 0.02], [pu + L * 0.86, py2 + L * 0.17, pv + L * 0.02], wc(red)); f.quad(s, [pu + L * 0.42, py2, pv - L * 0.09], [pu + L * 0.42, py2 + L * 0.17, pv - L * 0.09], [pu + L * 0.86, py2 + L * 0.17, pv - L * 0.02], [pu + L * 0.86, py2 + L * 0.12, pv - L * 0.02], wc(red)); f.quad(s, [pu + L * 0.42, py2 + L * 0.17, pv - L * 0.09], [pu + L * 0.42, py2 + L * 0.17, pv + L * 0.09], [pu + L * 0.86, py2 + L * 0.17, pv + L * 0.02], [pu + L * 0.86, py2 + L * 0.17, pv - L * 0.02], wc(red));
  for (const yy of [-0.02, 0.3]) f.rbox(s, pu - L * 0.3, pv - L * 0.72, pu - L * 0.04, pv + L * 0.72, py2 + L * yy, L * 0.03, wc(rgb('#f2d9a0')));
  detail(f, () => { for (const a of [-1, 1]) for (const b2 of [-0.26, -0.08]) f.box(s, pu + L * b2, py2 + L * 0.01, pv + a * L * 0.56, 0.004, L * 0.29, 0.004, C.iron); }); f.rbox(s, pu + L * 0.74, pv - L * 0.24, pu + L * 0.88, pv + L * 0.24, py2 + L * 0.173, L * 0.025, wc(rgb('#f2d9a0'))); f.rbox(s, pu + L * 0.74, pv - L * 0.012, pu + L * 0.9, pv + L * 0.012, py2 + L * 0.2, L * 0.17, wc(blue)); f.box(s, pu - L * 0.44, py2 + L * 0.04, pv, 0.006, 0.012, L * 0.4, C.iron);
  const du = b.u0 + b.w * 0.62; door(k, du, b.v1, 0.044, 0.095, blue); f.rbox(s, du - 0.08, b.v1 + 0.01, du + 0.08, b.v1 + 0.06, py + 0.106, 0.01, wc(blue)); envelope(k, b.u0 + b.w * 0.3, b.v1, py + 0.155, k.t(0.085)); letterBox(k, du + 0.1, b.v1 + 0.04);
  grass(k, [-0.96, 0.4, -0.12, 0.94]); path(k, [-0.4, 0.4, -0.28, 0.94]); trees(k, [[-0.78, 0.66, 0.6], [-0.18, 0.78, 0.45]]);
  van(k, X(0.02), Y(0.6), py, blue, red); streetEdge(k, { lamps: 0.3, flag: 0.82 });
}

/** Venetian Gothic post palace: a loggia of pointed arches, striped marble upper floor, lacy parapet and corner turrets. */
function poVenetian(lot: Lot): void {
  const k = setOut(lot, 11, rgb('#c8b596'), rgb('#94815f'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const pink = rgb('#dc9a7c'), white = rgb('#f6eedb'), red = rgb('#b9583f');
  const q: Rect = [X(-0.86), Y(-0.88), X(0.86), Y(0.24)], gh = k.by(0.13, 0.155, 0.175), H = k.by(0.34, 0.42, 0.48);
  f.rbox(s, q[0], q[1], q[2], q[3], py, H, wc(pink), { top: wc(C.tile) });
  const b: Bx = { u0: q[0], v0: q[1], u1: q[2], v1: q[3], y: py, top: py + H, um: 0, vm: (q[1] + q[3]) / 2, w: q[2] - q[0], d: q[3] - q[1], wall: wc(pink), trim: wc(white) };
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  f.rbox(s, q[0] - 0.01, q[1] - 0.01, q[2] + 0.01, q[3] + 0.01, py, 0.02, wc(white));
  const lanc = (cu: number, cv: number, nu: number, nv: number, w: number, y0: number, y1: number, col: RGB, gls: boolean, o: number): void => {
    const T = (t: number, y: number): V3 => [cu + nv * t + nu * o, y, cv - nu * t + nv * o], bt = gls ? k.g : s, e = gls && on ? 0.25 : 0, ys = y0 + (y1 - y0) * 0.6;
    f.quad(bt, T(-w, y0), T(w, y0), T(w, ys), T(-w, ys), col, e); f.quad(bt, T(-w, ys), T(w, ys), T(w * 0.62, ys + (y1 - ys) * 0.56), T(-w * 0.62, ys + (y1 - ys) * 0.56), col, e); f.tri(bt, T(-w * 0.62, ys + (y1 - ys) * 0.56), T(w * 0.62, ys + (y1 - ys) * 0.56), T(0, y1), col, e);
  };
  for (const d of [0, 1]) {
    const L = d ? b.d : b.w, cu = d ? b.u1 : 0, cv = d ? b.vm : b.v1, nu = d, nv = 1 - d;
    const at = (t: number): [number, number] => [cu + nv * t, cv - nu * t];
    // stripes on the upper floor
    detail(f, () => { for (let i = 0; i < 5; i++) { const y = py + gh + 0.04 + i * ((H - gh - 0.07) / 5); f.face(s, cu, cv, nu, nv, -L / 2, L / 2, y, y + (H - gh - 0.07) / 11, wc(rgb('#efc7ab')), 0, 0.0025); } });
    f.face(s, cu, cv, nu, nv, -L / 2 - 0.005, L / 2 + 0.005, py + gh + 0.012, py + gh + 0.028, wc(white), 0, 0.01);
    const n = Math.max(4, Math.round(L / k.by(0.105, 0.14, 0.18))), w = L / n;
    for (let i = 0; i < n; i++) { const [au, av] = at(-L / 2 + (i + 0.5) * w); lanc(au, av, nu, nv, w * 0.46, py + 0.021, py + gh + 0.008, wc(white), false, 0.005); lanc(au, av, nu, nv, w * 0.36, py + 0.0215, py + gh - 0.01, d ? wc(rgb('#4c3a33')) : gl, !d, 0.009); }
    const n2 = Math.max(3, Math.round(n * 0.7)), w2 = L / n2;
    for (let i = 0; i < n2; i++) { const [au, av] = at(-L / 2 + (i + 0.5) * w2); lanc(au, av, nu, nv, w2 * 0.28, py + gh + 0.05, py + H - 0.05, wc(white), false, 0.0065); lanc(au, av, nu, nv, w2 * 0.2, py + gh + 0.056, py + H - 0.064, gl, true, 0.0105); }
  }
  // lacy parapet: pale spikes, plus corner turrets
  f.rbox(s, q[0] - 0.012, q[1] - 0.012, q[2] + 0.012, q[3] + 0.012, b.top - 0.012, 0.018, wc(white), { top: wc(C.tile) });
  detail(f, () => { const n = k.by(12, 18, 24); for (let i = 1; i < n; i++) { f.hip(s, q[0] + (b.w * i) / n, b.top + 0.006, q[3], 0.018, 0.012, i % 2 ? 0.042 : 0.028, wc(white)); f.hip(s, q[2], b.top + 0.006, q[1] + (b.d * i) / n, 0.012, 0.018, i % 2 ? 0.042 : 0.028, wc(white)); } });
  hip(k, { ...b, u0: q[0] + 0.03, v0: q[1] + 0.03, u1: q[2] - 0.03, v1: q[3] - 0.03, top: b.top + 0.0065 }, k.by(0.06, 0.09, 0.12), red);
  // white roof lantern and four dormers
  { const rh = k.by(0.06, 0.09, 0.12), dw = k.by(0.075, 0.12, 0.15), run = b.d / 2 - 0.03, sl = rh / run, y0 = b.top + 0.012, dh = dw * 0.62, dp = run * 0.55;
    for (const a of [-1, 1]) { dormer(k, a * b.w * 0.27, q[3] - 0.03 - run * 0.3, 0, y0 + run * 0.3 * sl, dw, dh, dp, white, C.tile); dormer(k, q[2] - 0.03 - run * 0.3, b.vm + a * b.d * 0.2, 1, y0 + run * 0.3 * sl, dw, dh, dp, white, C.tile); }
    const r = k.t(0.056), t = drum(k, 0, b.vm, r, b.top + rh, k.t(0.1), white, white, { seg: 8, rows: 1, warm: true, e: 0.34, frac: 0.66 }); f.cyl(s, 0, t, b.vm, r * 1.25, k.t(0.08), wc(rgb('#5f9f8e')), 8, 0.004); f.cyl(k.m, 0, t + k.t(0.08) - 0.006, b.vm, 0.004, 0.05, P.gold, 4, 0.001); }
  for (const a of [-1, 1]) for (const c of [-1, 1]) { const u = a < 0 ? q[0] : q[2], v = c < 0 ? q[1] : q[3]; f.cyl(s, u, py + gh, v, k.t(0.024), H - gh + 0.05, wc(white), 8); f.cyl(s, u, b.top + 0.05, v, k.t(0.028), k.t(0.07), wc(red), 8, 0.001); }
  // central balcony and clock gable
  const cw = k.t(0.085); f.rbox(s, -cw, b.v1 - 0.06, cw, b.v1 + 0.02, b.top - 0.012, k.by(0.1, 0.14, 0.17), wc(pink)); const cy = b.top - 0.012 + k.by(0.1, 0.14, 0.17); f.gable(s, 0, cy, b.v1 - 0.02, cw * 2, 0.08, cw * 1.1, wc(red), false, 0.008); clockFace(f, 0, b.v1 + 0.02, 0, 1, cy - k.by(0.042, 0.06, 0.075), cw * 0.5, on);
  door(k, 0, b.v1 + 0.006, 0.034, 0.1, white, { step: false }); 
  // big letter on a cream panel under the clock, red post banners either side of the door
  { const ew = k.t(0.17), ph = ew * 0.62 + 0.036, y0 = py + gh + 0.034; f.rbox(s, -ew / 2 - 0.02, b.v1 - 0.002, ew / 2 + 0.02, b.v1 + 0.021, y0, ph, wc(rgb('#fbf3dc'))); envelope(k, 0, b.v1 + 0.012, y0 + 0.018, ew);
    for (const a of [-1, 1]) { const u = a * k.t(0.165), hw = k.t(0.03), yb = py + 0.06, yt = py + gh + 0.1; f.rbox(s, u - hw, b.v1 + 0.006, u + hw, b.v1 + 0.02, yb, yt - yb, wc(rgb('#cc2f28'))); f.rbox(k.m, u - hw - 0.008, b.v1 + 0.004, u + hw + 0.008, b.v1 + 0.024, yt, 0.007, P.gold); envelope(k, u, b.v1 + 0.008, yt - hw * 1.7, hw * 1.4); } }
  letterBox(k, X(0.3), b.v1 + 0.05); letterBox(k, X(-0.3), b.v1 + 0.05);
  // striped mooring-style flag poles and stone bridge-steps
  for (let i = 0; i < 3; i++) f.rbox(s, -k.t(0.12), b.v1 + 0.012 + i * 0.022, k.t(0.12), b.v1 + 0.0335 + i * 0.022, py, 0.02 - i * 0.006, wc(white));
  for (const x of [-0.6, 0.6]) { const u = X(x), v = Y(0.62); for (let i = 0; i < 6; i++) f.cyl(s, u, py + i * 0.034, v, 0.007, 0.034, wc(i % 2 ? white : red), 8); f.dome(s, u, py + 0.204, v, 0.011, wc(P.gold), 8, 3, 1); }
  for (const x of [-0.84, 0.84]) { f.box(s, X(x), py, Y(0.72), k.t(0.08), 0.03, k.t(0.08), wc(rgb('#b9603f'))); } trees(k, [[-0.84, 0.72, 0.5], [0.84, 0.72, 0.5]]);
  if (on) f.box(k.e, 0, py + 0.112, b.v1 + 0.02, 0.05, 0.01, 0.012, C.glow, { e: 2.7 });
  streetEdge(k, { lamps: 0.3, bench: 0.0 });
}

/** Sorting hall: three thin concrete shell vaults over a glazed hall, with loading docks and a yard full of mail vans. */
function poShells(lot: Lot): void {
  const k = setOut(lot, 12, rgb('#a9a9a3'), rgb('#787a76'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const con = rgb('#e6e0d0'), red = rgb('#c0392c'), yel = rgb('#e8b43a');
  const n = 3, x0 = -0.96, x1 = 0.96, w = (x1 - x0) / n, v0 = Y(-0.94), v1 = Y(0.06), wh = k.by(0.12, 0.15, 0.18);
  const h = gbox(k, [x0 + 0.02, -0.92, x1 - 0.02, 0.0], py, wh, 1, con, { warm: true, base: C.glass, pitch: k.by(0.06, 0.08, 0.1), e: 0.21 });
  f.rbox(s, h.u0 - 0.006, h.v0 - 0.006, h.u1 + 0.006, h.v1 + 0.006, h.top, 0.012, wc(con));
  for (let i = 0; i < n; i++) {
    const u0 = X(x0 + i * w) + 0.004, u1 = X(x0 + (i + 1) * w) - 0.004, um = (u0 + u1) / 2, r = (u1 - u0) / 2, rs = r * 0.62;
    vault(k, u0, u1, v0, v1, h.top + 0.012, rs, wc(con), wc(rgb('#cfc8b6')), 14);
    // glazed lunette in the street end
    const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14), y = h.top + 0.014;
    for (let j = 0; j < 8; j++) { const a = Math.PI - (j / 8) * Math.PI, b = Math.PI - ((j + 1) / 8) * Math.PI, p = (t: number): V3 => [um + Math.cos(t) * r * 0.86, y + Math.sin(t) * rs * 0.84, v1 + 0.004]; f.tri(k.g, [um, y, v1 + 0.004], p(b), p(a), gl, on ? 0.2 + 0.02 * (j % 2) : 0); }
    detail(f, () => { for (let j = 1; j < 6; j++) { const u = um - r * 0.86 + (r * 1.72 * j) / 6, t = Math.sqrt(Math.max(0, 1 - ((u - um) / (r * 0.86)) ** 2)); f.rbox(s, u - 0.003, v1 + 0.0045, u + 0.003, v1 + 0.0085, y, rs * 0.84 * t, wc(con)); } });
  }
  envelope(k, X(0), v1 + 0.004, h.top + 0.03, k.t(0.1));
  // loading docks with canopy and mail sacks
  const dv = v1 + k.by(0.03, 0.05, 0.065);
  f.rbox(s, h.u0, h.v1 + 0.006, h.u1, dv, py, 0.03, wc(rgb('#8f8f88'))); f.rbox(s, h.u0 - 0.004, h.v1 + 0.007, h.u1 + 0.004, dv + 0.036, py + 0.112, 0.009, wc(red));
  const nd = k.by(5, 7, 9); for (let i = 0; i < nd; i++) { const u = h.u0 + (h.w * (i + 0.5)) / nd; if (i === Math.floor(nd / 2)) { door(k, u, h.v1 + 0.002, 0.026, 0.075, con, { y: py + 0.03, step: false }); continue; } f.face(s, u, h.v1, 0, 1, -(h.w / nd) * 0.36, (h.w / nd) * 0.36, py + 0.032, py + 0.1, wc(i % 2 ? yel : red), 0, 0.0085); }
  detail(f, () => { for (let i = 0; i < 7; i++) f.box(s, h.u0 + h.w * (0.06 + 0.14 * i), py + 0.03, dv - 0.014, 0.018, 0.014 + (i % 3) * 0.004, 0.014, wc(rgb('#cbb68a'))); });
  // van yard
  const vb = Y(0.4), nb = k.by(4, 6, 8);
  for (let i = 0; i <= nb; i++) f.rbox(s, X(-0.94) + ((X(0.5) - X(-0.94)) * i) / nb - 0.002, vb - 0.04, X(-0.94) + ((X(0.5) - X(-0.94)) * i) / nb + 0.002, vb + 0.06, py, 0.003, C.chalk);
  for (let i = 0; i < nb; i++) if (i % 4 !== 2) van(k, X(-0.94) + ((X(0.5) - X(-0.94)) * (i + 0.5)) / nb, vb + 0.01, py, red, yel);
  if (on) for (const x of [-0.5, 0.5]) f.box(k.e, X(x), py + 0.104, dv + 0.02, 0.08, 0.006, 0.01, C.glow, { e: 2.7 });
  grass(k, [-0.96, 0.76, 0.96, 0.95]); trees(k, [[-0.82, 0.85, 0.42], [-0.2, 0.85, 0.42], [0.4, 0.85, 0.42], [0.84, 0.84, 0.45]]); letterBox(k, X(0.66), Y(0.6)); letterBox(k, X(0.74), Y(0.6));
  streetEdge(k, { lamps: 0.6 });
}

/** Post office shaped like a giant red pillar letter box, with a counter hall wrapped round its foot. */
function poPillar(lot: Lot): void {
  const k = setOut(lot, 13, rgb('#bdb7a8'), rgb('#89836f'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const red = rgb('#c8302a'), dk = rgb('#9b211d'), cr = rgb('#f1e7cf');
  const S = Math.min(k.hu, k.hv), r = S * 0.4, cv = Y(-0.36), H = k.by(0.56, 0.78, 0.96);
  // hall wings
  for (const a of [-1, 1]) { const w = blk(k, a < 0 ? [-0.96, -0.78, -0.3, 0.02] : [0.3, -0.78, 0.96, 0.02], 2, cr, red, { wFrac: 0.7, winH: 0.06 }); const y = flt(k, w, C.sedum); if (a > 0) plant(k, w, y, 0.2); }
  f.cyl(s, 0, py, cv, r * 1.1, 0.06, wc(C.iron), 24); f.cyl(s, 0, py + 0.06, cv, r, H - 0.06, wc(red), 24);
  // window bands wrap the drum like raised rings
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14), nb = k.by(3, 4, 5);
  for (let j = 0; j < nb; j++) { const y = py + 0.1 + ((H * 0.6) * j) / nb; for (let i = 0; i < 24; i++) { if (i > 3 && i < 8 && j === 0) continue; const a = ((i + 0.5) / 24) * Math.PI * 2, ap = r * Math.cos(Math.PI / 24), w = r * Math.sin(Math.PI / 24) * 0.66; f.face(k.g, Math.cos(a) * ap, cv + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -w, w, y, y + (H * 0.6) / nb * 0.5, gl, on ? (i + j) % 5 === 1 ? 0.13 : 0.2 : 0, 0.004); } }
  for (const t of [0.7, 0.88]) f.cyl(s, 0, py + H * t, cv, r * 1.035, 0.018, wc(dk), 24);
  // letter slot, collection plate
  const zv = cv + r * Math.cos(Math.PI / 24);
  f.rbox(s, -r * 0.5, zv - 0.02, r * 0.5, zv + 0.018, py + H * 0.76, H * 0.09, wc(dk)); f.face(s, 0, zv + 0.018, 0, 1, -r * 0.4, r * 0.4, py + H * 0.785, py + H * 0.82, C.iron, 0, 0.004);
  f.rbox(s, -r * 0.27, zv - 0.02, r * 0.27, zv + 0.008, py + H * 0.46, H * 0.18, wc(cr)); envelope(k, 0, zv, py + H * 0.5, r * 0.4);
  // domed cap with scalloped rim
  f.cyl(s, 0, py + H, cv, r * 1.08, 0.03, wc(red), 24); f.cyl(s, 0, py + H + 0.03, cv, r * 1.05, 0.02, wc(dk), 24); f.dome(s, 0, py + H + 0.05, cv, r * 1.0, wc(red), 24, 5, 0.3);
  if (on) f.cyl(k.e, 0, py + H - 0.012, cv, r * 1.04, 0.008, C.glow, 24, r * 1.04, undefined, 2.6);
  door(k, 0, cv + r * 1.1 * Math.cos(Math.PI / 24), 0.044, 0.1, cr, { col: C.iron });
  // paved forecourt with stamps as flower beds
  for (const a of [-1, 1]) { const u = a * X(0.6), v = Y(0.5), w = k.t(0.1); f.rbox(s, u - w, v - w * 0.8, u + w, v + w * 0.8, py, 0.012, wc(cr)); f.rbox(s, u - w * 0.82, v - w * 0.62, u + w * 0.82, v + w * 0.62, py + 0.012, 0.008, wc(rgb(a < 0 ? '#5c9a48' : '#4f8fb0'))); f.dome(s, u, py + 0.02, v, w * 0.36, wc(rgb(a < 0 ? '#e0607a' : '#f0c23a')), 8, 3, 0.6); }
  van(k, X(0.24), Y(0.62), py, red, C.gold); letterBox(k, X(-0.2), Y(0.5)); trees(k, [[-0.9, 0.86, 0.5], [0.9, 0.86, 0.5], [-0.9, -0.92, 0.55], [0.9, -0.92, 0.55]]);
  streetEdge(k, { lamps: 0.34, bench: 0.0 });
}

/** Drone mail tower: a mast of landing trays spiralling up a white core, over a small parcel hall. */
function poDrone(lot: Lot): void {
  const k = setOut(lot, 14, rgb('#bcc0be'), rgb('#7d8786'), SALT);
  const { f, s, m, X, Y, py, on, wc } = k;
  const white = rgb('#eef1ef'), red = rgb('#d6402f'), S = Math.min(k.hu, k.hv);
  const hq = gbox(k, [-0.94, -0.92, 0.94, -0.02], py, k.by(0.15, 0.18, 0.2), 1, white, { warm: true, base: C.teal, e: 0.21 });
  f.rbox(s, hq.u0 - 0.014, hq.v0 - 0.014, hq.u1 + 0.014, hq.v1 + 0.05, hq.top, 0.018, wc(white), { top: wc(C.sedum) });
  const cu = X(-0.2), cv = Y(-0.46), y0 = hq.top + 0.018, H = k.by(0.56, 0.84, 1.05), r = S * 0.13;
  f.cyl(s, cu, y0, cv, r * 1.25, 0.04, wc(rgb('#8f9a9c')), 12); f.cyl(s, cu, y0 + 0.04, cv, r, H - 0.04, wc(white), 12, r * 0.82);
  const gl = dayGlassTint(C.glass, COOL_LIT, on, 0.14), n = k.by(6, 8, 10);
  const drone = (u: number, y: number, v: number, q: number): void => detail(f, () => { f.box(s, u, y + 0.01 * q, v, 0.022 * q, 0.009 * q, 0.022 * q, C.iron); f.box(s, u, y, v, 0.015 * q, 0.0098 * q, 0.015 * q, rgb('#c79a62')); for (const a of [-1, 1]) for (const b of [-1, 1]) { bar(k, [u, y + 0.015 * q, v], [u + a * 0.024 * q, y + 0.018 * q, v + b * 0.024 * q], 0.0018 * q, C.iron); f.cyl(m, u + a * 0.024 * q, y + 0.021 * q, v + b * 0.024 * q, 0.012 * q, 0.0015, P.steel, 8); } });
  // petal trays
  for (let i = 0; i < n; i++) {
    const a = i * 2.2 + 0.6, y = y0 + 0.09 + ((H - 0.18) * i) / (n - 1), R = S * (0.21 - 0.05 * (i / n)), d = r + R * 0.72, u = cu + Math.cos(a) * d, v = cv + Math.sin(a) * d;
    f.cyl(s, u, y - 0.018, v, R * 0.5, 0.018, wc(rgb('#c4cbca')), 14, R); f.cyl(s, u, y, v, R, 0.01, wc(white), 14); f.cyl(s, u, y + 0.0101, v, R * 0.72, 0.003, wc(i % 2 ? red : rgb('#3f8f9f')), 14); f.cyl(s, u, y + 0.0132, v, R * 0.5, 0.003, wc(white), 14);
    bar(k, [cu + Math.cos(a) * r * 0.8, y - 0.05, cv + Math.sin(a) * r * 0.8], [u, y - 0.012, v], 0.008, white, false);
    if (on) f.box(k.e, u + Math.cos(a) * R * 0.88, y + 0.0101, v + Math.sin(a) * R * 0.88, 0.012, 0.008, 0.012, rgb('#7fe0ff'), { e: 2.8 });
    if (!k.boarded && i % 2 === 0) drone(u, y + 0.017, v, k.by(0.9, 1.3, 1.6));
  }
  f.cyl(k.g, cu, y0 + H, cv, r * 1.1, k.t(0.05), gl, 12, r * 1.4, undefined, on ? 0.21 : 0); f.cyl(s, cu, y0 + H + k.t(0.05), cv, r * 1.5, 0.014, wc(red), 12); f.cyl(m, cu, y0 + H + 0.014 + k.t(0.05), cv, 0.004, 0.09, P.steel, 6);
  if (on) f.box(k.e, cu, y0 + H + 0.104 + k.t(0.05), cv, 0.014, 0.014, 0.014, rgb('#ff5a45'), { e: 2.8 });
  envelope(k, X(0.52), hq.v1 + 0.032, hq.top - 0.06, k.t(0.085)); door(k, X(0.1), hq.v1, 0.045, 0.1, white);
  // parcel lockers, ground pad and flying drones
  detail(f, () => { for (let i = 0; i < 8; i++) f.rbox(s, X(-0.9) + i * 0.026, hq.v1 + 0.012, X(-0.9) + i * 0.026 + 0.023, hq.v1 + 0.04, py, 0.07, wc(i % 3 === 1 ? red : rgb('#d9dedc'))); });
  f.cyl(s, X(0.54), py, Y(0.54), k.t(0.1), 0.006, wc(rgb('#6d7678')), 20); f.cyl(s, X(0.54), py + 0.0062, Y(0.54), k.t(0.075), 0.003, wc(red), 20); f.cyl(s, X(0.54), py + 0.0094, Y(0.54), k.t(0.062), 0.003, wc(rgb('#6d7678')), 20);
  if (!k.boarded) drone(X(0.54), py + 0.0125, Y(0.54), k.by(1.2, 1.7, 2));
  grass(k, [-0.96, 0.4, -0.06, 0.94]); trees(k, [[-0.8, 0.68, 0.65], [-0.44, 0.74, 0.55]]); letterBox(k, X(0.3), hq.v1 + 0.07);
  streetEdge(k, { lamps: 0.3, bikes: 0.8 });
}

/** Post office whose folded white roof is an open envelope: the back flap stands up, a red seal hangs over the door. */
function poEnvelope(lot: Lot): void {
  const k = setOut(lot, 15, rgb('#c3bcac'), rgb('#8f8877'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const white = rgb('#f4f1e6'), red = rgb('#cc3a2e'), blue = rgb('#2f66a6');
  const u0 = X(-0.9), u1 = X(0.9), v1 = Y(0.18), v0 = Y(-0.72), h = k.by(0.2, 0.28, 0.34);
  // building body: the front of the envelope
  const g = gbox(k, [-0.86, -0.7, 0.86, 0.1], py, h * 0.62, k.by(1, 2, 2), blue, { warm: true, e: 0.21 });
  // front pocket panel floats in front of the glass on slim legs
  const y0 = py + h * 0.42, y1 = py + h;
  const q = (u: number, y: number, v: number): V3 => [u, y, v];
  f.rbox(s, u0, v0, u1, g.v1 + 0.02, py + h * 0.62 + 0.001, h * 0.38 - 0.002, wc(white));
  f.rbox(s, u0, g.v1 + 0.021, u1, v1, y0, y1 - y0, wc(white), { top: wc(rgb('#e3dfd0')) });
  for (const a of [-1, 1]) f.box(s, a * (u1 - 0.02), py, v1 - 0.02, 0.018, y0 - py, 0.018, wc(red));
  envelope(k, 0, v1 - 0.004, y0 + 0.012, (y1 - y0 - 0.05) / 0.62);
  const nd = k.by(9, 15, 21); for (let i = 0; i < nd; i++) { const w = (u1 - u0) / nd; f.face(s, u0 + (i + 0.5) * w, v1, 0, 1, -w * 0.32, w * 0.32, y1 - 0.024, y1 - 0.006, wc(i % 2 ? red : blue), 0, 0.007); }
  // the roof is the letter: a cream sheet with faint lower folds and a red flap just lifting at its gold seal
  const ry = y1 + 0.012, vt = v0 - 0.006, vb = v1 + 0.004, eu = u1 + 0.006, vm = vt + (vb - vt) * 0.6, lift = k.by(0.014, 0.022, 0.028), w = k.by(0.026, 0.036, 0.048);
  f.rbox(s, -eu, vt, eu, vb, y1 - 0.0005, 0.0125, wc(white), { top: wc(rgb('#fbf8ee')) });
  const rb = on ? k.e : s, rc = on ? rgb('#c42a1f') : wc(rgb('#b02a20')), re = on ? 3.5 : 0, x = (w * eu) / (vm - vt), yl = ry + 0.003;
  // lower folds, from the street corners up to the seal
  const fx = x * 0.62, fw = w * 0.62, fold = wc(rgb('#a3967a'));
  f.quad(s, q(-eu + 0.004, yl, vb - 0.004), q(-eu + 0.004 + fx, yl, vb - 0.004), q(0, yl, vm - 0.02), q(0, yl, vm - 0.02 - fw), fold);
  f.quad(s, q(eu - 0.004 - fx, yl, vb - 0.004), q(eu - 0.004, yl, vb - 0.004), q(0, yl, vm - 0.02 - fw), q(0, yl, vm - 0.02), fold);
  // the flap: a red triangle hinged along the back edge, its two edges lit at night
  const fa = ry + 0.012, ft = fa + lift, A = q(-eu, fa, vt), B = q(eu, fa, vt), T = q(0, ft, vm), dn = (p: V3): V3 => [p[0], p[1] - 0.011, p[2]], yf = (v: number): number => fa + (lift * (v - vt)) / (vm - vt) + 0.004;
  f.tri(rb, A, T, B, wc(rgb('#d9574a')), on ? 3.16 : 0); f.tri(s, dn(A), dn(B), dn(T), wc(rgb('#b9ae94')));
  f.quad(s, dn(A), dn(T), T, A, wc(shade(red, 0.8))); f.quad(s, dn(T), dn(B), B, T, wc(shade(red, 0.8))); f.quad(s, dn(B), dn(A), A, B, wc(rgb('#d9d4c4')));
  f.quad(rb, q(-eu, yf(vt), vt), q(0, yf(vm), vm), q(0, yf(vm - w), vm - w), q(-eu + x, yf(vt), vt), rc, re);
  f.quad(rb, q(0, yf(vm), vm), q(eu, yf(vt), vt), q(eu - x, yf(vt), vt), q(0, yf(vm - w), vm - w), rc, re);
  // round wax seal at the tip
  const sr = k.t(0.074); f.cyl(s, 0, ry, vm - sr * 0.3, sr * 0.8, ft - ry, wc(shade(red, 0.7)), 16); f.cyl(rb, 0, ft, vm - sr * 0.3, sr, 0.018, on ? rgb('#f3c75a') : wc(rgb('#d9ae4a')), 16, sr * 0.9, undefined, on ? 3.6 : 0);
  door(k, 0, g.v1, 0.046, 0.082, red);
  letterBox(k, X(0.34), v1 + 0.03); letterBox(k, X(0.42), v1 + 0.03); van(k, X(0.72), Y(0.6), py, white, red); van(k, X(0.5), Y(0.6), py, white, blue);
  grass(k, [-0.96, 0.42, -0.14, 0.94]); trees(k, [[-0.8, 0.7, 0.7], [-0.4, 0.76, 0.55], [0.92, -0.92, 0.55]]);
  streetEdge(k, { lamps: 0.26, bench: 0.2, bikes: 0.86 });
}

// ============================================================================
// FIRE STATIONS
// ============================================================================

/** Volunteer fire house of the first towns: a limewashed stone shed with two arched doors, leather buckets, a hand pump and an alarm bell. */
function fiBucket(lot: Lot): void {
  const k = setOut(lot, 20, rgb('#b8a27c'), rgb('#8a7753'), SALT, true);
  const { f, s, m, X, Y, py, on, wc } = k;
  const lime = rgb('#ece2c8'), oak = rgb('#6a4a30'), sh = rgb('#8a6a48'), F = fy(k, 0.22, 0.34, 0.46);
  grass(k, [-1, -1, 1, F - 0.02]);
  const b = blk(k, [-0.72, F - k.by(1.0, 0.96, 0.9), 0.36, F], 1, lime, oak, { floorH: k.by(0.15, 0.17, 0.19), cornice: false, blind: [0], wFrac: 0.3, winH: 0.06 });
  const h = k.by(0.17, 0.28, 0.36), rt = gab(k, b, h, sh, { ridgeU: false, ov: 0.026, wall: lime });
  const { bays, hw } = bayRow(b.u0 + 0.01, b.u1 - 0.01, 2);
  bayDoors(k, bays, hw, b.v1, k.by(0.11, 0.13, 0.145), oak, FIRE, py, true); baySconces(k, bays, hw, b.v1 + 0.006, py + k.by(0.13, 0.15, 0.165));
  f.face(s, b.um, b.v1, 0, 1, -k.t(0.026), k.t(0.026), b.top + h * 0.18, b.top + h * 0.18 + k.t(0.056), wc(oak), 0, 0.006); f.face(s, b.um, b.v1, 0, 1, -k.t(0.02), k.t(0.02), b.top + h * 0.18 + 0.006, b.top + h * 0.18 + k.t(0.05), wc(FIRE), 0, 0.009);
  // alarm bell in an open frame on the ridge
  const bv = b.v1 - 0.06; for (const a of [-1, 1]) f.box(s, b.um + a * 0.03, rt - 0.03, bv, 0.012, 0.13, 0.03, wc(oak)); f.gable(s, b.um, rt + 0.1, bv, 0.1, 0.06, 0.04, wc(sh), false, 0.01); f.cyl(m, b.um, rt + 0.03, bv, 0.022, 0.045, wc(rgb('#b08a3e')), 10, 0.01);
  // bucket rack on the side wall and ladder rack
  detail(f, () => {
    const n = k.by(4, 6, 8); f.rbox(s, b.u1 + 0.003, b.v0 + 0.03, b.u1 + 0.014, b.v1 - 0.02, py + 0.112, 0.008, wc(oak));
    for (let i = 0; i < n; i++) f.cyl(s, b.u1 + 0.022, py + 0.078, b.v0 + 0.05 + ((b.d - 0.09) * i) / (n - 1), 0.009, 0.026, wc(i % 2 ? FIRE : rgb('#8a5a34')), 8, 0.012);
    for (const y of [0.034, 0.05]) f.rbox(s, b.u1 + 0.012, b.v0 + 0.02, b.u1 + 0.018, b.v1 - 0.03, py + y, 0.005, wc(rgb('#c49a62')));
    for (let i = 0; i < 9; i++) f.box(s, b.u1 + 0.015, py + 0.036, b.v0 + 0.04 + ((b.d - 0.09) * i) / 8, 0.004, 0.016, 0.004, wc(rgb('#c49a62')));
  });
  // watchman's cottage lean-to, well with a windlass
  const c = blk(k, [0.36 + 0.012 / X(1) + 0.16, -0.9, 0.94, -0.3], 1, lime, oak, { cornice: false, floorH: 0.1 }); gab(k, c, k.by(0.09, 0.14, 0.18), sh, { ridgeU: true, ov: 0.018 }); door(k, c.um, c.v1, 0.02, 0.068, oak); roofChimney(k, c.u1 - 0.04, c.vm, c.top + 0.04, 0.036, k.by(0.1, 0.14, 0.18), wc(rgb('#a89c88')), wc(oak));
  const wu = X(0.74), wv = Y(0.12), r = k.t(0.042); f.cyl(s, wu, py, wv, r, 0.04, wc(rgb('#a59a88')), 10); f.cyl(k.g, wu, py + 0.04, wv, r * 0.72, 0.002, P.water, 10); for (const a of [-1, 1]) f.box(s, wu + a * r * 1.02, py, wv, 0.01, 0.12, 0.01, wc(oak)); f.gable(s, wu, py + 0.12, wv, r * 2.8, r * 1.8, 0.03, wc(sh), true, 0.008); bar(k, [wu - r, py + 0.09, wv], [wu + r, py + 0.09, wv], 0.006, oak, false);
  fireYard(k, bays, hw, b.v1);
  // brass hand pump on four wheels beside the apron
  if (!k.boarded) { const u = X(0.66), v = Y(0.72), q = k.t(0.9); f.box(s, u, py + 0.02 * q, v, 0.09 * q, 0.02 * q, 0.04 * q, wc(FIRE)); f.cyl(m, u, py + 0.04 * q, v, 0.014 * q, 0.036 * q, P.gold, 8); bar(k, [u - 0.06 * q, py + 0.075 * q, v], [u + 0.06 * q, py + 0.088 * q, v], 0.004, oak, false); detail(f, () => { for (const a of [-1, 1]) for (const c2 of [-1, 1]) f.box(s, u + a * 0.03 * q, py, v + c2 * 0.023 * q, 0.03 * q, 0.03 * q, 0.005 * q, wc(rgb('#54402e'))); }); }
  trees(k, [[-0.92, -0.9, 0.8], [0.92, 0.42, 0.7], [-0.92, 0.1, 0.55]]);
  if (on) lampPost(f, X(0.9), k.hv - 0.05, py, 0.09, on);
}

/** Fireboat station: brick boathouse with a slip and a red fireboat afloat, joined to two street-side engine bays. */
function fiBoat(lot: Lot): void {
  const k = setOut(lot, 21, rgb('#b2aea4'), rgb('#827e74'), SALT, true);
  const { f, s, m, X, Y, py, on, wc } = k;
  const br = rgb('#a24a36'), trim = rgb('#f0e6cd'), slate = rgb('#52717c'), F = fy(k, 0.22, 0.32, 0.42);
  // engine house on the right
  const e = blk(k, [0.02, -0.7, 0.96, F], 2, br, trim, { floorH: k.by(0.125, 0.135, 0.145), blind: [], cornice: true, wFrac: 0.5 }); hip(k, e, k.by(0.08, 0.13, 0.17), slate);
  const { bays, hw } = bayRow(e.u0 + 0.01, e.u1 - 0.01, 2); bayDoors(k, bays, hw, e.v1, 0.108, trim, FIRE, py); baySconces(k, bays, hw, e.v1 + 0.006, py + 0.13);
  // boathouse on the left, open to the water
  const h = blk(k, [-0.96, -0.94, -0.12, -0.24], 1, br, trim, { floorH: k.by(0.15, 0.17, 0.19), cornice: false, blind: [0, 1], wFrac: 0.4 }), gh = k.by(0.12, 0.2, 0.26); gab(k, h, gh, slate, { ridgeU: false, wall: br, ov: 0.02 });
  archFace(f, s, h.um, h.v1, 0, 1, 0, h.w * 0.34, py + 0.006, h.top + 0.01, wc(trim), 0, 0.006); archFace(f, s, h.um, h.v1, 0, 1, 0, h.w * 0.29, py + 0.008, h.top - 0.006, wc(rgb('#2c3a42')), 0, 0.0095);
  // hose-drying tower
  const tu = X(-0.05), tw = k.t(0.044), tv = Y(-0.72), y1 = tow(k, tu, tv, tw, py, py + k.by(0.44, 0.58, 0.7), br, trim, { bands: 2 }); pyr(k, tu, y1, tv, tw * 1.3, k.t(0.09), slate); clocks(k, tu, tv, tw, y1 - 0.07, tw * 0.6);
  // basin and boat
  const q: Rect = [-0.97, -0.2, -0.1, 0.9]; f.rbox(s, X(q[0]), Y(q[1]), X(q[2]), Y(q[3]), py, 0.012, wc(rgb('#bdb6a4'))); f.rbox(k.g, X(q[0]) + 0.014, Y(q[1]) + 0.004, X(q[2]) - 0.014, Y(q[3]) - 0.014, py + 0.0125, 0.003, P.water);
  if (!k.boarded) {
    const u = X(-0.54), v = Y(0.38), L = k.by(0.3, 0.52, 0.72), W = k.by(0.1, 0.17, 0.23), y = py + 0.0125;
    const hull = (z0: number, z1: number, w0: number, w1: number): void => { const A = v + L * z0, B = v + L * z1, yt = y + k.by(0.03, 0.045, 0.058); f.quad(s, [u + w0, y, A], [u + w0, yt, A], [u + w1, yt, B], [u + w1, y, B], wc(FIRE)); f.quad(s, [u - w0, yt, A], [u - w0, y, A], [u - w1, y, B], [u - w1, yt, B], wc(FIRE)); f.quad(s, [u - w0, yt, A], [u - w1, yt, B], [u + w1, yt, B], [u + w0, yt, A], wc(rgb('#d8c7a0'))); };
    hull(-0.48, 0.16, W * 0.42, W * 0.5); hull(0.16, 0.5, W * 0.5, W * 0.03); f.quad(s, [u - W * 0.42, y, v - L * 0.48], [u - W * 0.42, y + k.by(0.03, 0.045, 0.058), v - L * 0.48], [u + W * 0.42, y + k.by(0.03, 0.045, 0.058), v - L * 0.48], [u + W * 0.42, y, v - L * 0.48], wc(FIRE));
    const yd = y + k.by(0.03, 0.045, 0.058), z = k.by(0.6, 1, 1.35); f.box(s, u, yd, v - L * 0.06, W * 0.62, 0.04 * z, L * 0.34, wc(C.white)); f.box(k.g, u, yd + 0.04 * z, v + L * 0.02, W * 0.5, 0.03 * z, L * 0.16, dayGlassTint(C.glass, COOL_LIT, on, 0.14), { e: on ? 0.2 : 0 }); f.box(s, u, yd + 0.07 * z, v + L * 0.02, W * 0.58, 0.007, L * 0.2, wc(C.white)); f.cyl(s, u, yd + 0.04 * z, v - L * 0.16, W * 0.12, 0.05 * z, wc(rgb('#e8b43a')), 8);
    for (const d of [0.28, -0.36]) { f.cyl(m, u, yd, v + L * d, 0.009 * z, 0.02 * z, P.steel, 8); bar(k, [u, yd + 0.022 * z, v + L * d], [u + W * 0.24, yd + 0.04 * z, v + L * d], 0.005 * z, FIRE); }
    if (on) f.box(k.e, u, yd + 0.07 * z + 0.007, v + L * 0.02, 0.016, 0.012, 0.012, rgb('#ff5440'), { e: 2.8 });
  }
  detail(f, () => { for (let i = 0; i < 5; i++) f.cyl(m, X(-0.06), py, Y(-0.1 + i * 0.2), 0.007, 0.022, C.iron, 6, 0.009); });
  fireYard(k, bays, hw, e.v1);
}

/** Round engine house: a two-storey brick drum under a conical slate roof with a lantern, and a low engine porch across its front. */
function fiRound(lot: Lot): void {
  const k = setOut(lot, 22, rgb('#b8b0a0'), rgb('#857d6d'), SALT, true);
  const { f, s, X, Y, py, on, wc } = k;
  const br = rgb('#b1583c'), trim = rgb('#efe4c8'), slate = rgb('#5b6c7c'), F = fy(k, 0.21, 0.32, 0.44);
  const S = Math.min(k.hu, k.hv), R = S * 0.62, cv = Y(F) - R * 0.96, h = k.by(0.24, 0.28, 0.33);
  grass(k, [-1, -1, 1, F - 0.06]);
  f.cyl(s, 0, py, cv, R * 1.12, 0.0105, wc(rgb('#b8b0a0')), 24);
  const t = drum(k, 0, cv, R, py, h, br, trim, { seg: 24, rows: 2, warm: true, frac: 0.5, winH: 0.56 });
  const ch = k.by(0.17, 0.3, 0.42); f.cyl(s, 0, t, cv, R * 1.06, ch, wc(slate), 24, R * 0.2); f.cyl(k.g, 0, t + ch, cv, R * 0.18, k.t(0.05), dayGlassTint(C.glass, WARM_LIT, on, 0.14), 12, R * 0.18, undefined, on ? 0.24 : 0); f.cyl(s, 0, t + ch + k.t(0.05), cv, R * 0.26, k.t(0.06), wc(slate), 12, 0.003);
  detail(f, () => { for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; bar(k, [Math.cos(a) * R * 1.05, t + 0.003, cv + Math.sin(a) * R * 1.05], [Math.cos(a) * R * 0.205, t + ch, cv + Math.sin(a) * R * 0.205], 0.0035, shade(slate, 0.75), false); } });
  // engine porch
  const pw = R * 0.98, pb = blkR(k, [-pw, cv, pw, Y(F)], 1, br, trim, { floorH: 0.142, blind: [0, 2], cornice: false }); f.rbox(s, pb.u0 - 0.01, pb.v0, pb.u1 + 0.01, pb.v1 + 0.014, pb.top, 0.018, wc(trim)); rail(k, -pw + 0.01, pw - 0.01, pb.v1, pb.top + 0.018, 0.03, C.iron);
  const n = k.by(2, 3, 4), { bays, hw } = bayRow(-pw + 0.01, pw - 0.01, n); bayDoors(k, bays, hw, pb.v1, 0.112, trim, FIRE, py, true); baySconces(k, bays, hw, pb.v1 + 0.006, py + 0.128);
  // slide-pole tower behind, bell on a post
  const bu = X(0.86), bv = Y(0.3); f.box(s, bu, py, bv, 0.018, 0.17, 0.018, wc(rgb('#6a4a30'))); f.box(s, bu - 0.025, py + 0.17, bv, 0.08, 0.012, 0.014, wc(rgb('#6a4a30'))); f.cyl(k.m, bu - 0.045, py + 0.126, bv, 0.02, 0.04, P.gold, 10, 0.008);
  fireYard(k, bays, hw, pb.v1);
  trees(k, [[-0.88, -0.86, 0.85], [0.88, -0.86, 0.9], [-0.9, 0.2, 0.55], [0.6, -0.96, 0.6]]);
}

/** Firefighters' flats: four floors of balconied homes stacked over the engine bays, under a big shared gable. */
function fiFlats(lot: Lot): void {
  const k = setOut(lot, 23, rgb('#b0aca4'), rgb('#7f7b72'), SALT, true);
  const { f, s, X, Y, py, on, wc } = k;
  const br = rgb('#c46a42'), cr = rgb('#f1e6cc'), slate = rgb('#4f6272'), F = fy(k, 0.21, 0.3, 0.4);
  const n = k.by(2, 3, 4), g = blk(k, [-0.94, -0.6, 0.94, F], 1, cr, br, { floorH: 0.145, blind: [0], cornice: false });
  const fl = k.by(3, 4, 4), b = blkR(k, [g.u0, g.v0, g.u1, g.v1], fl, br, cr, { y: g.top + 0.012, cornice: false, wFrac: 0.42, winH: 0.066, bayW: k.by(0.1, 0.13, 0.16) }); f.rbox(s, g.u0 - 0.012, g.v0 - 0.012, g.u1 + 0.012, g.v1 + 0.016, g.top, 0.0125, wc(cr));
  const h = k.by(0.17, 0.26, 0.33); gab(k, b, h * 0.7, slate, { ridgeU: true, wall: br });
  // twin street gables
  for (const a of [-1, 1]) { const u = a * b.w * 0.27, w = b.w * 0.34; f.rbox(s, u - w / 2, b.v1 - b.d * 0.4, u + w / 2, b.v1 + 0.02, b.y + 0.001, b.top - b.y - 0.002, wc(cr)); f.gable(s, u, b.top - 0.001, b.v1 + 0.02 - (b.d * 0.42) / 2, w, b.d * 0.42, h * 0.9, wc(slate), false, 0.014); f.tri(s, [u - w / 2, b.top, b.v1 + 0.036], [u + w / 2, b.top, b.v1 + 0.036], [u, b.top + h * 0.84, b.v1 + 0.036], wc(cr)); f.face(k.g, u, b.v1 + 0.036, 0, 1, -w * 0.1, w * 0.1, b.top + h * 0.12, b.top + h * 0.4, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.34 : 0, 0.004);
    for (let i = 0; i < fl; i++) { const y = b.y + i * FLOOR_H; strip(k, u, b.v1 + 0.02, 0, 1, w * 0.8, y + 0.03, y + 0.09, 2, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? (i + (a > 0 ? 1 : 0)) % 2 ? 0.34 : 0.26 : 0, 0.004, 0.7); f.rbox(s, u - w * 0.44, b.v1 + 0.021, u + w * 0.44, b.v1 + 0.06, y + 0.008, 0.008, wc(cr)); rail(k, u - w * 0.43, u + w * 0.43, b.v1 + 0.056, y + 0.016, 0.026, C.iron); } }
  for (const x of [-0.7, 0, 0.7]) roofChimney(k, X(x), b.vm - b.d * 0.12, b.top + h * 0.3, 0.05, h * 0.4 + 0.07, wc(br), wc(cr));
  const { bays, hw } = bayRow(g.u0 + 0.01, g.u1 - 0.01, n); bayDoors(k, bays, hw, g.v1, 0.112, br, FIRE, py); baySconces(k, bays, hw, g.v1 + 0.006, py + 0.132);
  // drying yard and allotments behind; fire bell on the wall
  grass(k, [-0.96, -0.98, 0.96, -0.64]); detail(f, () => { for (let i = 0; i < 5; i++) f.box(s, X(-0.6 + i * 0.13), py + 0.06, Y(-0.8), 0.04, 0.036, 0.002, wc(i % 2 ? C.white : rgb('#5f8fb0'))); bar(k, [X(-0.7), py + 0.098, Y(-0.8)], [X(0.04), py + 0.098, Y(-0.8)], 0.0015, C.iron); });
  trees(k, [[0.7, -0.82, 0.7], [0.4, -0.84, 0.55]]);
  fireYard(k, bays, hw, g.v1);
}

/** Station with an open concrete drill tower: floors, stairs, dummy windows and ladders where crews train, next to a low glazed engine hall. */
function fiDrill(lot: Lot): void {
  const k = setOut(lot, 24, rgb('#adaba3'), rgb('#7c7b74'), SALT, true);
  const { f, s, m, X, Y, py, on, wc } = k;
  const con = rgb('#d8cfb9'), red = rgb('#cf3d30'), F = fy(k, 0.21, 0.32, 0.44);
  const h = box(k, [-0.96, F - k.by(0.92, 0.86, 0.8), 0.4, F], py, 0.17, con, C.gravel); f.rbox(s, h.u0 - 0.014, h.v0 - 0.014, h.u1 + 0.014, h.v1 + 0.04, h.top, 0.022, wc(red), { top: wc(C.gravel) }); plant(k, h, h.top + 0.022, -0.3, -0.3);
  strip(k, h.u1, h.vm, 1, 0, h.d - 0.04, py + 0.05, py + 0.13, k.by(4, 6, 8), dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.2 : 0);
  const n = k.by(2, 3, 4), { bays, hw } = bayRow(h.u0 + 0.01, h.u1 - 0.01, n); bayDoors(k, bays, hw, h.v1, 0.125, C.white, red, py); baySconces(k, bays, hw, h.v1 + 0.006, py + 0.148);
  // dormitory storey set back
  const d = blk(k, [-0.9, -0.9, 0.0, F - k.by(0.5, 0.44, 0.4)], 1, con, red, { y: h.top + 0.0225, wFrac: 0.7, winH: 0.05 }); flt(k, d, C.gravel); const under = Y(-0.9) < h.v0; if (under) f.rbox(s, d.u0, d.v0, d.u1, h.v0 - 0.001, py, h.top + 0.0185 - py, wc(con));
  // tower: slabs, corner posts, back wall with openings, zigzag stairs, ladder
  const u0 = X(0.52), u1 = X(0.94), v0 = Y(-0.6), v1 = v0 + (u1 - u0), fl = k.by(5, 6, 6), fh = k.by(0.1, 0.115, 0.13), pw = k.by(0.014, 0.02, 0.026);
  for (const u of [u0 + pw / 2, u1 - pw / 2]) for (const v of [v0 + pw / 2, v1 - pw / 2]) f.box(s, u, py, v, pw, fl * fh + 0.03, pw, wc(con));
  f.rbox(s, u0 + pw, v0 + 0.002, u1 - pw, v0 + pw * 0.8, py, fl * fh, wc(shade(con, 0.92))); f.rbox(s, u0 + 0.002, v0 + pw, u0 + pw * 0.8, v1 - pw, py, fl * fh, wc(shade(con, 0.9)));
  for (let i = 1; i <= fl; i++) {
    const y = py + i * fh; f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y - 0.01, 0.014, wc(i === fl ? red : con));
    if (i < fl) { rail(k, u0 + pw, u1 - pw, v1 - 0.004, y + 0.004, 0.03, red); f.face(s, (u0 + u1) / 2, v0 + pw * 0.8, 0, 1, -(u1 - u0) * 0.2, (u1 - u0) * 0.2, y + 0.016, y + fh * 0.72, wc(rgb(i === 2 ? '#2a2522' : '#4c4a47')), 0, 0.004); }
    const a = i % 2 ? 1 : -1, um = (u0 + u1) / 2, L = (u1 - u0) * 0.3; bar(k, [um - a * L, y - fh + 0.018, v1 - (u1 - u0) * 0.42], [um + a * L, y - 0.004, v1 - (u1 - u0) * 0.42], k.by(0.008, 0.011, 0.014), rgb('#8f8a7c'), false);
  }
  const ty = py + fl * fh; for (const a of [-1, 1]) bar(k, [u1 + 0.036, py, v1 - (u1 - u0) * 0.3 + a * 0.012], [u1 + 0.009, ty - fh * 1.4, v1 - (u1 - u0) * 0.3 + a * 0.012], 0.003, P.steel); detail(f, () => { for (let i = 1; i < 12; i++) { const t = i / 12; f.box(m, u1 + 0.036 - 0.027 * t, py + (ty - fh * 1.4 - py) * t, v1 - (u1 - u0) * 0.3, 0.004, 0.003, 0.024, P.steel); } for (let i = 0; i < 3; i++) f.box(s, u0 + (u1 - u0) * (0.3 + i * 0.18), ty - fh * 2.4, v1 + 0.009, 0.012, fh * 2.38 - 0.012, 0.004, wc(rgb(i % 2 ? '#e8d9a8' : '#c9b98a'))); });
  if (on) f.box(k.e, (u0 + u1) / 2, ty + 0.004, (v0 + v1) / 2, 0.02, 0.024, 0.02, rgb('#ff5440'), { e: 2.8 }); else f.box(s, (u0 + u1) / 2, ty + 0.004, (v0 + v1) / 2, 0.02, 0.024, 0.02, wc(rgb('#7a3b34')));
  // practice ground: burnt-out car shell, cones, hydrant ring
  detail(f, () => { f.box(s, X(0.74), py + 0.006, Y(0.42), 0.08, 0.018, 0.036, wc(rgb('#5a4a40'))); f.box(s, X(0.74), py + 0.024, Y(0.42), 0.042, 0.014, 0.032, wc(rgb('#3a322d'))); for (let i = 0; i < 4; i++) f.cyl(s, X(0.56 + i * 0.12), py, Y(0.62), 0.008, 0.02, rgb('#ef7a2a'), 6, 0.002); });
  grass(k, [0.48, 0.72, 0.98, 0.95]); trees(k, [[0.72, 0.84, 0.45]]);
  fireYard(k, bays, hw, h.v1);
}

/** Forest fire station: log engine barn under a green metal roof, a lookout cabin on tall braced legs and a water tank among firs. */
function fiWildland(lot: Lot): void {
  const k = setOut(lot, 25, rgb('#b09a74'), rgb('#83704e'), SALT, true);
  const { f, s, m, X, Y, py, wc } = k;
  const log = rgb('#a86f3f'), roof = rgb('#3f7257'), F = fy(k, 0.21, 0.36, 0.5);
  grass(k, [-1, -1, 1, F - 0.04], rgb('#6d9a48'));
  const b = blk(k, [-0.94, F - k.by(0.9, 0.78, 0.72), 0.3, F], 1, log, rgb('#e2cfa2'), { floorH: 0.155, cornice: false, blind: [0], wFrac: 0.36, winH: 0.05 });
  detail(f, () => { for (let i = 1; i < 7; i++) for (const d of [0, 1]) f.face(s, d ? b.u1 : b.um, d ? b.vm : b.v1, d, 1 - d, -(d ? b.d : b.w) / 2, (d ? b.d : b.w) / 2, py + i * 0.021, py + i * 0.021 + 0.004, wc(rgb('#7d4f2b')), 0, 0.0024); });
  const h = k.by(0.13, 0.22, 0.29); gab(k, b, h, roof, { ridgeU: true, ov: 0.034, wall: log });
  const n = k.by(2, 3, 3), { bays, hw } = bayRow(b.u0 + 0.012, b.u1 - 0.012, n); bayDoors(k, bays, hw, b.v1, 0.12, rgb('#e2cfa2'), FIRE, py); baySconces(k, bays, hw, b.v1 + 0.006, py + 0.14);
  // lookout tower
  const tu = X(0.64), tv = Y(-0.34), H = k.by(0.44, 0.62, 0.78), w0 = k.by(0.075, 0.12, 0.16), w1 = w0 * 0.62, wd = rgb('#7a5636');
  const L = (i: number, t: number): V3 => { const w = w0 + (w1 - w0) * t; return [tu + (i === 0 || i === 3 ? -1 : 1) * w, py + H * t, tv + (i < 2 ? 1 : -1) * w]; };
  for (let i = 0; i < 4; i++) { bar(k, L(i, 0), L(i, 1), k.t(0.0075), wd, false); const j = (i + 1) % 4; for (let l = 0; l < 3; l++) { bar(k, L(i, l / 3), L(j, (l + 1) / 3), 0.004, wd, false); bar(k, L(j, l / 3), L(i, (l + 1) / 3), 0.0046, wd, false); bar(k, L(i, (l + 0.98) / 3), L(j, (l + 0.98) / 3), 0.0055, wd, false); } }
  const cw = w1 * 1.35, y0 = py + H; f.box(s, tu, y0 - 0.002, tv, cw * 2.7, 0.012, cw * 2.7, wc(rgb('#9a6e42')));
  const cab = gbox(k, [tu - cw, tv - cw, tu + cw, tv + cw], y0 + 0.01, k.by(0.07, 0.09, 0.105), 1, rgb('#e2cfa2'), { lot: false, warm: true, e: 0.24, pitch: 0.06 }); f.hip(s, tu, cab.top, tv, cw * 3, cw * 3, k.by(0.05, 0.075, 0.095), wc(roof));
  for (const v of [tv + cw * 1.33, tv - cw * 1.33]) rail(k, tu - cw * 1.32, tu + cw * 1.32, v, y0 + 0.01, 0.03, wd); f.cyl(m, tu, cab.top + k.by(0.05, 0.075, 0.095) - 0.006, tv, 0.003, 0.07, P.steel, 4, 0.001);
  detail(f, () => { for (let i = 0; i < 14; i++) { const t = i / 14, p0 = L(1, t), p1 = L(2, t); f.box(s, p0[0] + 0.012, p0[1], (p0[2] + p1[2]) / 2 + 0.0, 0.006, 0.004, 0.03, wc(rgb('#c49a62'))); } });
  // water tank and helipad ring
  const wu = X(0.72), wv = Y(0.3), wr = k.by(0.055, 0.09, 0.12); f.cyl(s, wu, py + 0.004, wv, wr, k.by(0.1, 0.13, 0.16), wc(rgb('#7f9c8a')), 14); f.cyl(s, wu, py + 0.004 + k.by(0.1, 0.13, 0.16), wv, wr * 1.06, 0.03, wc(roof), 14, 0.01); for (const y of [0.03, 0.07]) f.cyl(m, wu, py + y, wv, wr + 0.003, 0.006, P.steel, 14);
  detail(f, () => { for (let i = 0; i < 8; i++) f.cyl(s, X(0.42) + (i % 3) * 0.024 + (i > 5 ? 0.012 : 0), py + 0.008 + Math.floor(i / 3) * 0.018, Y(0.12), 0.011, 0.018, wc(rgb('#c49a62')), 6); });
  fireYard(k, bays, hw, b.v1);
  trees(k, [[-0.9, -0.92, 1.05], [-0.5, -0.94, 0.95], [-0.1, -0.92, 1.1], [0.3, -0.95, 0.9], [0.94, -0.92, 1], [0.95, 0.02, 0.8], [0.94, 0.74, 0.75]], true);
}

/** Fire station as one folded red wedge: the roof runs from the ground up to a sharp prow over the engine bays. */
function fiWedge(lot: Lot): void {
  const k = setOut(lot, 26, rgb('#b4b5b2'), rgb('#80827f'), SALT, true);
  const { f, s, X, Y, py, on, wc } = k;
  const red = rgb('#d13a2c'), dk = rgb('#b8382c'), con = rgb('#dcd9cf'), F = fy(k, 0.23, 0.36, 0.5), v1 = Y(F);
  grass(k, [-0.98, -0.98, 0.98, -0.62]);
  const gh = 0.15, u0 = X(-0.78), u1 = X(0.86), v0 = Y(-0.86);
  const g = gbox(k, [-0.78, 0.0, 0.86, F], py, gh, 1, con, { sides: [1, 3], pitch: k.by(0.07, 0.1, 0.13), warm: true, e: 0.22 });
  const n = k.by(2, 3, 4), { bays, hw } = bayRow(u0 + 0.01, u1 - k.by(0.12, 0.18, 0.24), n); bayDoors(k, bays, hw, g.v1, 0.128, rgb('#fbf8ef'), FIRE, py); baySconces(k, bays, hw, g.v1 + 0.006, py + 0.142);
  door(k, u1 - k.by(0.06, 0.09, 0.12), g.v1, 0.03, 0.09, red);
  // folded shell: low at the back left, rising to a prow at the front right
  const yA = py + gh + 0.02, hR = k.by(0.36, 0.5, 0.62), hL = k.by(0.15, 0.21, 0.27), pv = v1 + k.by(0.05, 0.09, 0.13);
  const B0: V3 = [u0 - 0.02, py + 0.006, v0], B1: V3 = [u1 + 0.02, py + 0.006, v0], FL: V3 = [u0 - 0.02, yA + hL, v1 + 0.02], FR: V3 = [u1 + 0.02, yA + hR, pv], FM: V3 = [u0 + (u1 - u0) * 0.46, yA + hL * 0.88, v1 + 0.02];
  const FLb: V3 = [FL[0], yA, FL[2]], FRb: V3 = [FR[0], yA, v1 + 0.02], FMb: V3 = [FM[0], yA, v1 + 0.02], SL: V3 = [B0[0], py + 0.006, Y(0)], SR: V3 = [B1[0], py + 0.006, Y(0)];
  const cr = wc(red), cd = wc(dk), cm = wc(shade(red, 0.88));
  f.tri(s, FL, FM, B0, cm); f.tri(s, FM, B1, B0, cr); f.tri(s, FM, FR, B1, wc(shade(red, 1.08)));
  // the street face and the prow are floodlit in their own red after dark
  const wb = on ? k.e : s, w1 = on ? 3.2 : 0, w2 = on ? 3.12 : 0;
  f.quad(wb, FLb, FMb, FM, FL, cd, w1); f.tri(wb, FMb, FRb, FR, cr, w1); f.tri(wb, FMb, FR, FM, cr, w1);
  f.tri(wb, FRb, SR, B1, cd, w2); f.tri(wb, FRb, B1, FR, cd, w2); f.tri(s, SL, FLb, B0, cd); f.tri(s, FLb, FL, B0, cd);
  f.quad(s, [FRb[0], yA, SR[2]], FRb, FLb, [FLb[0], yA, SL[2]], cd);
  // slot windows cut across the prow face, white light line
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14), P1 = (t: number, q: number): V3 => { const a: V3 = [FMb[0] + (FRb[0] - FMb[0]) * t, yA, FMb[2]], top: V3 = [FM[0] + (FR[0] - FM[0]) * t, FM[1] + (FR[1] - FM[1]) * t, FM[2] + (FR[2] - FM[2]) * t]; return [a[0] + (top[0] - a[0]) * q, a[1] + (top[1] - a[1]) * q + 0.002, a[2] + (top[2] - a[2]) * q + 0.012]; };
  for (let i = 0; i < 3; i++) { const t0 = 0.42 + i * 0.18, t1 = t0 + 0.13; f.quad(k.g, P1(t0, 0.24), P1(t1, 0.24), P1(t1, 0.62), P1(t0, 0.62), gl, on ? 0.23 : 0); }
  if (on) f.rbox(k.e, u0 + 0.01, v1 + 0.022, u1 - 0.01, v1 + 0.028, yA - 0.012, 0.008, rgb('#fff0d0'), { e: 2.7 });
  // thin steel mast blade and training slab
  f.rbox(s, X(-0.93), Y(-0.1), X(-0.93) + 0.02, Y(-0.1) + k.t(0.09), py, k.by(0.42, 0.56, 0.68), wc(con)); f.face(s, X(-0.93) + 0.02, Y(-0.1) + k.t(0.045), 1, 0, -k.t(0.03), k.t(0.03), py + k.by(0.28, 0.38, 0.46), py + k.by(0.4, 0.53, 0.65), cr, 0, 0.004);
  fireYard(k, bays, hw, g.v1);
  trees(k, [[-0.8, -0.86, 0.6], [0.9, -0.9, 0.7]]);
  // hose racks, breathing-gear bottles and crew windows round the back
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.face(k.g, u0 + 0.06 + i * ((u1 - u0 - 0.12) / 4), v0, 0, -1, -0.022, 0.022, py + 0.05, py + 0.1, gl, on ? 0.23 : 0, 0.004);
    drums(f, X(-0.92), py, Y(0.18), 4, wc(red), false);
    crateStack(f, X(0.92), py, Y(-0.5), 3, wc(con));
  });
}

// ============================================================================
// POLICE STATIONS
// ============================================================================

/** Patrol bays along the last strip before the street, with the lit blue totem by the first bay. */
function patrol(k: K, depth: number): void {
  policePatrolYard(k, k.hv - depth, k.py);
  totem(k, k.X(0.93), k.hv - depth - 0.02, k.py, POL_LIT, false);
}
/** Star badge on a blue shield board, facing v. */
function badge(k: K, u: number, v: number, y: number, r: number): void {
  const { f, s, e, on, wc } = k, c = on ? rgb('#e6f0ff') : wc(rgb('#eef0ea'));
  f.rbox(s, u - r * 1.25, v + 0.002, u + r * 1.25, v + 0.014, y - r * 1.3, r * 2.6, wc(POL));
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 5, q = (t: number, rr: number): V3 => [u + Math.cos(t) * rr, y + Math.sin(t) * rr, v + 0.0185];
    f.tri(on ? e : s, q(a - 0.628, r * 0.42), q(a, r), q(a + 0.628, r * 0.42), c, on ? 2.5 : 0); f.tri(on ? e : s, [u, y, v + 0.0185], q(a - 0.628, r * 0.42), q(a + 0.628, r * 0.42), c, on ? 2.5 : 0);
  }
}

/** Traffic control police station: a low operations block with a saucer-shaped control room on a slim shaft, bristling with aerials. */
function plTraffic(lot: Lot): void {
  const k = setOut(lot, 30, rgb('#b5b6b1'), rgb('#7f827f'), SALT);
  const { f, s, m, X, Y, py, on, wc } = k;
  const wh = rgb('#e6e6df'), D = k.by(0.22, 0.3, 0.36), F = fy(k, D + 0.05, D + 0.16, D + 0.24);
  const b = blk(k, [-0.96, -0.94, 0.96, -0.24], 2, wh, POL, { wFrac: 0.8, winH: 0.056, bayW: k.by(0.13, 0.17, 0.2), cornice: false }); const ry = flt(k, b, C.gravel, 0.026); f.rbox(s, b.u0 - 0.011, b.v0 - 0.011, b.u1 + 0.011, b.v1 + 0.011, b.top - 0.018, 0.03, wc(POL), { top: wc(C.gravel) });
  const cu = X(-0.46), cv = Y((F - 0.24) / 2) - 0.01, H = k.by(0.6, 0.82, 0.98), r = k.by(0.06, 0.09, 0.12), R = k.by(0.17, 0.27, 0.36);
  f.cyl(s, cu, py, cv, r * 1.2, 0.04, wc(rgb('#c4c4bc')), 12); f.cyl(s, cu, py + 0.0395, cv, r, H - 0.0395, wc(wh), 12, r * 0.8); for (let i = 0; i < 3; i++) f.face(k.g, cu + r * 0.88, cv, 1, 0, -r * 0.16, r * 0.16, py + 0.08 + i * H * 0.28, py + 0.08 + i * H * 0.28 + H * 0.17, dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.19 : 0, 0.01);
  const y = py + H; f.cyl(s, cu, y - 0.02, cv, r * 0.9, k.t(0.05), wc(wh), 18, R * 0.86); f.cyl(s, cu, y - 0.02 + k.t(0.05), cv, R * 0.9, 0.016, wc(POL), 18); f.cyl(k.g, cu, y - 0.004 + k.t(0.05), cv, R * 0.9, k.t(0.052), dayGlassTint(C.glass, COOL_LIT, on, 0.14), 18, R, undefined, on ? 0.22 : 0);
  const yr = y - 0.004 + k.t(0.102); f.cyl(s, cu, yr, cv, R * 1.06, 0.018, wc(wh), 18); f.cyl(s, cu, yr + 0.018, cv, R * 0.9, k.t(0.03), wc(rgb('#c9ccc6')), 18, R * 0.4);
  detail(f, () => { for (let i = 0; i < 18; i += 1) { const a = (i / 18) * Math.PI * 2; bar(k, [cu + Math.cos(a) * R * 0.905, y - 0.004 + k.t(0.05), cv + Math.sin(a) * R * 0.905], [cu + Math.cos(a) * R * 1.005, yr, cv + Math.sin(a) * R * 1.005], 0.003, wh, false); } });
  f.cyl(m, cu, yr + 0.018 + k.t(0.03), cv, 0.007, k.t(0.18), P.steel, 6, 0.003); for (const [a, h] of [[1, 0.09], [2.8, 0.12], [4.6, 0.08]]) f.cyl(m, cu + Math.cos(a) * R * 0.5, yr + 0.02, cv + Math.sin(a) * R * 0.5, 0.003, k.t(h + 0.03), P.steel, 4); f.cyl(s, cu + R * 0.55, yr + 0.02, cv - R * 0.2, k.t(0.012), k.t(0.03), wc(wh), 8, k.t(0.032));
  if (on) { f.box(k.e, cu, yr + 0.018 + k.t(0.21), cv, 0.014, 0.014, 0.014, rgb('#ff5545'), { e: 2.8 }); f.cyl(k.e, cu, yr - 0.007, cv, R * 1.03, 0.006, POL_LIT, 18, R * 1.03, undefined, 2.6); }
  // road-sign gantry on the roof edge and entrance
  const gu = X(0.5); f.rbox(s, gu - k.t(0.12), b.v1 - 0.04, gu + k.t(0.12), b.v1 - 0.028, ry + 0.02, 0.09, C.slate); if (on) for (let i = 0; i < 3; i++) f.face(k.e, gu, b.v1 - 0.028, 0, 1, -k.t(0.1), k.t(0.1) - i * k.t(0.05), ry + 0.09 - i * 0.026, ry + 0.1 - i * 0.026, rgb('#ffb52e'), 2.5, 0.004); for (const a of [-1, 1]) f.box(m, gu + a * k.t(0.09), ry, b.v1 - 0.05, 0.008, 0.1, 0.008, P.steel);
  grass(k, [-0.96, -0.12, 0.0, F]); path(k, [-0.52, F - 0.12, -0.4, F]); parking(k, X(0.34), X(0.94), Y((F - 0.24) / 2), py, 3); trees(k, [[-0.88, F - 0.1, 0.5], [-0.1, F - 0.12, 0.55]]);
  door(k, X(0.14), b.v1, 0.044, 0.095, POL); badge(k, X(0.14), b.v1, py + 0.155, k.t(0.028)); blueLamps(k, X(0.14), b.v1 + 0.024);
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
}

/** Neighbourhood police pavilion: a small glass office under a broad blue pyramid roof topped by a lantern, set in a pocket garden. */
function plPavilion(lot: Lot): void {
  const k = setOut(lot, 31, rgb('#c2bba9'), rgb('#8c8573'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const cedar = rgb('#b77a45'), wh = rgb('#f0ece0'), blue = rgb('#3569a8'), D = k.by(0.22, 0.3, 0.34), F = fy(k, D + 0.08, D + 0.2, D + 0.3);
  grass(k, [-1, -1, 1, F + 0.02]);
  const S = Math.min(k.hu, k.hv) * 0.56, cv = Y(F) - S - 0.02, h = k.by(0.13, 0.16, 0.19);
  f.rbox(s, -S - 0.04, cv - S - 0.02, S + 0.04, Y(F) + 0.02, py, 0.0125, wc(rgb('#d2c9b2')));
  const g = gbox(k, [-S, cv - S, S, cv + S], py + 0.0125, h, 1, wh, { lot: false, warm: true, e: 0.224, pitch: k.by(0.07, 0.11, 0.15) });
  // solid cedar corner rooms
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1]]) f.box(s, a * (S - S * 0.2) + a * 0.008, py + 0.0125, cv + b * (S - S * 0.2) + b * 0.008, S * 0.42, h - 0.004, S * 0.42, wc(cedar));
  const ov = k.by(0.05, 0.09, 0.12), rh = k.by(0.16, 0.28, 0.38); f.rbox(s, -S - ov, cv - S - ov, S + ov, cv + S + ov, g.top, 0.014, wc(wh)); f.hip(s, 0, g.top + 0.0145, cv, (S + ov) * 1.98, (S + ov) * 1.98, rh, wc(blue));
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(s, a * (S + ov * 0.72), py, cv + b * (S + ov * 0.72), 0.016, g.top - py, 0.016, wc(cedar));
  // lit lantern at the peak
  const lw = k.by(0.032, 0.05, 0.065), ly = g.top + rh * 0.92; f.box(on ? k.e : k.g, 0, ly, cv, lw * 2, lw * 2, lw * 2, on ? rgb('#8dbcff') : dayGlassTint(rgb('#6f9fd8'), COOL_LIT, false, 0.14), on ? { e: 2.5 } : {}); f.box(s, 0, ly + lw * 2, cv, lw * 2.5, 0.01, lw * 2.5, wc(wh)); f.hip(s, 0, ly + lw * 2 + 0.01, cv, lw * 2.4, lw * 2.4, lw, wc(blue));
  door(k, S * 0.3, g.v1, 0.036, 0.095, wh, { y: py + 0.0125, step: false }); badge(k, -S * 0.12, g.v1, py + 0.09, k.t(0.024)); blueLamps(k, S * 0.3, g.v1 + 0.034);
  // pocket garden: benches, notice board, bike
  detail(f, () => { const u = X(-0.82), v = Y(F - 0.12); f.box(s, u, py + 0.008, v, 0.006, 0.08, 0.006, wc(cedar)); f.box(s, u + 0.06, py + 0.008, v, 0.006, 0.08, 0.006, wc(cedar)); f.box(s, u + 0.03, py + 0.046, v + 0.0005, 0.07, 0.044, 0.008, wc(wh)); }); if (!k.boarded) bench(f, X(0.82), Y(F) - 0.05, true, py + 0.008);
  trees(k, [[-0.86, -0.84, 0.8], [0.88, -0.84, 0.85], [-0.9, -0.2, 0.55], [0.92, -0.16, 0.55]]);
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
  // a ramp rail, bike stands and clipped beds round the police box
  detail(f, () => {
    for (const a of [-1, 1]) bed(f, a < 0 ? -S - 0.02 : S * 0.55, Y(F) + 0.028, a < 0 ? -S * 0.45 : S + 0.02, Y(F) + 0.056, py, wc(wh), wc(rgb('#5f9a4a')));
    for (let i = 0; i < 4; i++) f.box(k.m, X(-0.9) + i * 0.022, py, Y(F) + 0.04, 0.006, 0.032, 0.05, P.steel, { noBottom: true });
    fenceRun(f, -S - 0.04, -S * 0.45, py, Y(F) + 0.078, wc(blue));
  });
}

/** River police: a white boarded boathouse on piles over a dock basin, with launches moored under a look-out deck. */
function plRiver(lot: Lot): void {
  const k = setOut(lot, 32, rgb('#b3ada0'), rgb('#7f796c'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const bd = rgb('#dfe5e4'), navy = rgb('#2b4c7c'), wd = rgb('#8a6846'), D = k.by(0.21, 0.28, 0.32), F = fy(k, D + 0.03, D + 0.05, D + 0.06);
  basin(k, [-0.98, -0.3, 0.42, F], rgb('#a9a294'), 0.014);
  const b0 = py + 0.05, bh = blkR(k, [X(-0.96), Y(-0.96), X(0.4), Y(-0.36)], 2, bd, navy, { y: b0, cornice: false, wFrac: 0.6, winH: 0.06 });
  f.rbox(s, X(-0.96), Y(-0.96), X(0.4), Y(-0.36), py, 0.0495, wc(wd)); detail(f, () => { for (let i = 1; i < 9; i++) for (const d of [0, 1]) f.face(s, d ? bh.u1 : bh.um, d ? bh.vm : bh.v1, d, 1 - d, -(d ? bh.d : bh.w) / 2, (d ? bh.d : bh.w) / 2, b0 + i * 0.022, b0 + i * 0.022 + 0.002, wc(rgb('#b6c1c2')), 0, 0.0022); });
  gab(k, bh, k.by(0.1, 0.16, 0.21), navy, { ridgeU: true, dorm: 3, wall: bd });
  // deck on piles over the water with rail
  const dv = Y(-0.36), dw = k.by(0.05, 0.09, 0.12); f.rbox(s, X(-0.96), dv + 0.004, X(0.4), dv + dw, b0 - 0.012, 0.012, wc(rgb('#a98256'))); rail(k, X(-0.95), X(0.39), dv + dw - 0.005, b0, 0.034, C.white); for (let i = 0; i < 6; i++) f.cyl(s, X(-0.92) + ((X(0.36) - X(-0.92)) * i) / 5, py + 0.004, dv + dw - 0.014, 0.009, b0 - 0.012 - py - 0.004, wc(wd), 6);
  // signal tower with glazed watch room
  const tu = X(0.7), tv = Y(-0.62), tw = k.by(0.065, 0.1, 0.13), y1 = tow(k, tu, tv, tw, py, py + k.by(0.32, 0.44, 0.54), bd, navy, { bands: 2 }), c = gbox(k, [tu - tw * 1.12, tv - tw * 1.12, tu + tw * 1.12, tv + tw * 1.12], y1, k.t(0.06), 1, C.white, { lot: false, e: 0.22, pitch: 0.06 }); f.hip(s, tu, c.top, tv, tw * 2.7, tw * 2.7, k.t(0.05), wc(navy)); f.cyl(k.m, tu, c.top + k.t(0.045), tv, 0.004, k.t(0.12), P.steel, 6); if (on) f.box(k.e, tu, c.top + k.t(0.165), tv, 0.014, 0.014, 0.014, POL_LIT, { e: 2.8 });
  const an = blk(k, [0.44, -0.4, 0.96, F - 0.16], 1, bd, navy, { floorH: 0.125, wFrac: 0.5, y: py + 0.002 }); flt(k, an, C.gravel); door(k, an.um, an.v1, 0.036, 0.09, navy); blueLamps(k, an.um, an.v1 + 0.024); badge(k, an.u0 + an.w * 0.2, an.v1, py + 0.085, k.t(0.022));
  // launches
  if (!k.boarded) { const w = Y(-0.3), L = k.by(0.17, 0.27, 0.34), v = (w + dw + Y(F)) / 2 + 0.01; smallBoat(f, X(-0.58), v + k.by(0.0, 0.06, 0.1), py + 0.017, L, k.by(0.055, 0.08, 0.1), 1, 'cruiser'); smallBoat(f, X(0.02), v - k.by(0.0, 0.02, 0.05), py + 0.017, L * 0.9, k.by(0.05, 0.075, 0.095), -1, 'cruiser'); if (k.n > 1) smallBoat(f, X(-0.1), v + k.by(0, 0.11, 0.2), py + 0.017, L * 0.6, 0.06, 1, 'runabout'); }
  detail(f, () => { for (let i = 0; i < 4; i++) f.cyl(s, X(0.415), py + 0.014, Y(-0.2 + i * 0.2), 0.008, 0.02, C.iron, 6, 0.01); f.cyl(s, X(0.34), b0 + 0.02, dv + dw, 0.016, 0.006, rgb('#ef6a3a'), 10); });
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
}

/** Old round lock-up: a stout stone tower with barred slits and a conical roof, a walled yard with a gate and a small charge room. */
function plLockUp(lot: Lot): void {
  const k = setOut(lot, 33, rgb('#b5a88e'), rgb('#83765c'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const st = rgb('#a99f8b'), trim = rgb('#d9ccae'), slate = rgb('#54616c'), D = k.by(0.21, 0.29, 0.34), F = fy(k, D + 0.05, D + 0.12, D + 0.18), S = Math.min(k.hu, k.hv);
  grass(k, [-1, -1, 1, F - 0.1]);
  const R = S * 0.36, cu = X(-0.42), cv = Y(F) - R * 1.05, h = k.by(0.34, 0.46, 0.56);
  f.cyl(s, cu, py, cv, R * 1.08, 0.05, wc(shade(st, 0.9)), 16); f.cyl(s, cu, py + 0.05, cv, R, h - 0.05, wc(st), 16, R * 0.92);
  detail(f, () => { for (let j = 1; j < 6 && (j * h) / 6.4 + 0.044 < h - 0.053; j++) for (let i = 0; i < 16; i += 2) { const a = ((i + (j % 2) + 0.5) / 16) * Math.PI * 2, r = (R - (R * 0.08 * (j * h)) / 6 / h) * Math.cos(Math.PI / 16); f.face(s, cu + Math.cos(a) * r, cv + Math.sin(a) * r, Math.cos(a), Math.sin(a), -R * 0.1, R * 0.12, py + (j * h) / 6.4 + 0.02, py + (j * h) / 6.4 + 0.044, wc(shade(st, j % 2 ? 1.13 : 0.87)), 0, 0.0065); } });
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14); for (const [a, y] of [[Math.PI / 16, 0.36], [Math.PI / 16, 0.66], [2.55, 0.62]]) { const r = R * (1 - 0.08 * y) * Math.cos(Math.PI / 16), U = cu + Math.cos(a) * r, V = cv + Math.sin(a) * r; f.face(s, U, V, Math.cos(a), Math.sin(a), -R * 0.13, R * 0.13, py + h * y - 0.03, py + h * y + 0.035, wc(trim), 0, 0.0095); f.face(k.g, U, V, Math.cos(a), Math.sin(a), -R * 0.09, R * 0.09, py + h * y - 0.022, py + h * y + 0.027, gl, on ? 0.24 : 0, 0.0135); detail(f, () => { for (const t of [-0.045, 0, 0.045]) f.face(s, U, V, Math.cos(a), Math.sin(a), R * t - 0.002, R * t + 0.002, py + h * y - 0.022, py + h * y + 0.027, C.iron, 0, 0.0175); }); }
  const rh = k.by(0.18, 0.29, 0.37); f.cyl(s, cu, py + h - 0.052, cv, R * 0.965, 0.05, wc(POL), 16); f.cyl(s, cu, py + h - 0.06, cv, R * 0.985, 0.01, wc(trim), 16); f.cyl(s, cu, py + h, cv, R * 1.04, 0.022, wc(trim), 16); f.cyl(s, cu, py + h + 0.022, cv, R * 1.12, rh, wc(slate), 16, 0.01); 
  // blue police lamp on the peak, and the big star badge over the tower door
  { const y = py + h + 0.012 + rh, r = k.t(0.024); f.cyl(s, cu, y - 0.02, cv, r * 1.3, 0.026, wc(trim), 8); if (on) f.cyl(k.e, cu, y + 0.006, cv, r, r * 2, rgb('#4f9dff'), 8, r, undefined, 3.9); else f.cyl(s, cu, y + 0.006, cv, r, r * 2, wc(POL), 8); f.cyl(s, cu, y + 0.006 + r * 2, cv, r * 1.35, r * 1.1, wc(POL), 8, 0.002);
    const br = k.by(0.06, 0.082, 0.1), z = cv + R * 0.985; f.rbox(s, cu - br * 1.36, z - 0.05, cu + br * 1.36, z + 0.0015, py + h * 0.56 - br * 1.41, br * 2.82, wc(trim)); badge(k, cu, z, py + h * 0.56, br); }
  door(k, cu, cv + R * 1.08 * Math.cos(Math.PI / 16) - 0.004, 0.03, 0.095, trim, { arch: true, col: POL });
  // charge room and yard wall
  const b = blk(k, [0.0, -0.8, 0.94, F - 0.24], 2, st, trim, { cornice: false, wFrac: 0.34, winH: 0.06 }); gab(k, b, k.by(0.1, 0.16, 0.21), slate, { ridgeU: true, ov: 0.018 }); roofChimney(k, b.u1 - 0.05, b.vm, b.top + 0.05, 0.044, k.by(0.12, 0.17, 0.22), wc(st), wc(trim));
  door(k, b.um, b.v1, 0.034, 0.09, trim, { col: rgb('#2b4c7c') }); badge(k, b.um, b.v1, py + 0.135, k.t(0.022));
  const wv = Y(F), wu = cu + R * 0.92; const gu = b.um; for (const [a, z] of [[wu, gu - 0.06], [gu + 0.06, X(0.97)]]) f.rbox(s, a, wv - 0.022, z, wv, py, 0.062, wc(st), { top: wc(trim) }); for (const a of [-1, 1]) { f.box(s, gu + a * 0.066, py, wv - 0.011, 0.028, 0.1, 0.03, wc(trim)); if (on) f.box(k.e, gu + a * 0.066, py + 0.1, wv - 0.011, 0.018, 0.026, 0.018, POL_LIT, { e: 2.7 }); else f.box(s, gu + a * 0.066, py + 0.1, wv - 0.011, 0.018, 0.026, 0.018, wc(rgb('#3d5a86'))); }
  trees(k, [[-0.88, -0.86, 0.8], [-0.4, -0.92, 0.65], [0.9, -0.94, 0.6]]);
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
}

/** Highway patrol station: a boomerang-roofed roadside office with a tall star sign and a drive-through inspection canopy. */
function plHighway(lot: Lot): void {
  const k = setOut(lot, 34, rgb('#b0aa9b'), rgb('#7d786a'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const tan = rgb('#dfb878'), wh = rgb('#f1ebdb'), blue = rgb('#2f66a6'), D = k.by(0.22, 0.3, 0.34), F = fy(k, D + 0.06, D + 0.2, D + 0.32);
  const b = gbox(k, [-0.96, -0.72, 0.3, F], py, k.by(0.13, 0.15, 0.17), 1, wh, { warm: true, e: 0.224, pitch: k.by(0.08, 0.11, 0.14) }); f.rbox(s, b.u0 - 0.0105, b.v0 - 0.0105, b.u0 + b.w * 0.34, b.v1 + 0.0105, py, b.top - py - 0.001, wc(tan)); detail(f, () => { for (let i = 1; i < 6; i++) f.face(s, b.u0 + b.w * 0.17, b.v1 + 0.0105, 0, 1, -b.w * 0.17, b.w * 0.17, py + i * 0.021, py + i * 0.021 + 0.003, wc(shade(tan, 0.75)), 0, 0.003); });
  // boomerang roof
  wave(k, [b.u0 - 0.03, b.v0 - 0.03, b.u1 + 0.04, b.v1 + k.by(0.05, 0.08, 0.11)], b.top, (t) => 0.018 + k.by(0.07, 0.12, 0.16) * Math.abs(t - 0.36) * (t > 0.36 ? 1.55 : 1.2), 14, wc(rgb('#e8e2d0')), wc(blue));
  // glazed infill under the high end
  f.tri(k.g, [b.u0 + b.w * 0.42, b.top + 0.001, b.v1 + 0.004], [b.u1 - 0.004, b.top + 0.001, b.v1 + 0.004], [b.u1 - 0.004, b.top + k.by(0.05, 0.09, 0.12), b.v1 + 0.004], dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.22 : 0);
  // inspection canopy on V posts with a patrol car beneath
  const c0 = X(0.4), c1 = X(0.97), cv0 = Y(-0.6), cv1 = Y(F), cy = py + k.by(0.15, 0.17, 0.19); wave(k, [c0, cv0, c1, cv1], cy, (t) => 0.014 + 0.05 * t, 1, wc(blue), wc(wh)); for (const v of [cv0 + 0.05, cv1 - 0.05]) { const u = (c0 + c1) / 2; bar(k, [u, py, v], [u - 0.06, cy + 0.001, v], 0.007, wh, false); bar(k, [u, py, v], [u + 0.06, cy + 0.012, v], 0.0078, wh, false); }
  if (on) f.rbox(k.e, (c0 + c1) / 2 - 0.05, cv0 + 0.1, (c0 + c1) / 2 + 0.05, cv1 - 0.1, cy - 0.01, 0.006, C.glow, { e: 2.7 });
  // tall sign: blade, ring and star
  const pu = X(-0.36), pv = Y(F) + k.by(0.03, 0.12, 0.2), H = k.by(0.44, 0.62, 0.76); f.rbox(s, pu - 0.01, pv - 0.012, pu + 0.01, pv + 0.012, py, H, wc(wh)); f.rbox(s, pu + 0.03, pv - 0.009, pu + 0.044, pv + 0.009, py, H * 0.86, wc(tan)); badge(k, pu + 0.016, pv + 0.012, py + H, k.t(0.05)); f.rbox(s, pu - 0.05, pv - 0.0105, pu + k.t(0.08), pv + 0.0135, py + H * 0.62, k.t(0.034), wc(blue)); if (on) f.face(k.e, pu + 0.01, pv + 0.0135, 0, 1, -0.036, k.t(0.05), py + H * 0.62 + 0.01, py + H * 0.62 + k.t(0.034) - 0.01, C.glow, 2.6, 0.004);
  door(k, b.u0 + b.w * 0.56, b.v1, 0.04, 0.095, blue); blueLamps(k, b.u0 + b.w * 0.56, b.v1 + 0.02);
  // desert-style bed with rocks, radio mast behind
  const mu = X(0.6), mv = Y(-0.86), mh = k.by(0.42, 0.56, 0.7); for (let i = 0; i < 3; i++) { const a = i * 2.094; bar(k, [mu + Math.cos(a) * 0.03, py, mv + Math.sin(a) * 0.03], [mu, py + mh, mv], 0.004, rgb('#c8503c')); } detail(f, () => { for (let j = 1; j < 6; j++) for (let i = 0; i < 3; i++) { const a = i * 2.094, a2 = a + 2.094, t = 1 - j / 7; bar(k, [mu + Math.cos(a) * 0.03 * t, py + (mh * j) / 7, mv + Math.sin(a) * 0.03 * t], [mu + Math.cos(a2) * 0.03 * t, py + (mh * j) / 7, mv + Math.sin(a2) * 0.03 * t], 0.0022, wh); } }); if (on) f.box(k.e, mu, py + mh, mv, 0.012, 0.014, 0.012, rgb('#ff5545'), { e: 2.8 });
  grass(k, [-0.96, -0.96, 0.4, -0.78]); trees(k, [[-0.8, -0.87, 0.45], [-0.3, -0.87, 0.45], [0.16, -0.87, 0.4]]);
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
}

/** Dog unit station: a brick station house, a row of kennels with fenced runs and a training lawn with jumps, tunnel and ramp. */
function plKennels(lot: Lot): void {
  const k = setOut(lot, 35, rgb('#b3aa98'), rgb('#807766'), SALT);
  const { f, s, m, X, Y, py, on, wc } = k;
  const br = rgb('#b46a45'), wh = rgb('#f0e8d5'), blue = rgb('#355f96'), D = k.by(0.21, 0.29, 0.33), F = fy(k, D + 0.04, D + 0.08, D + 0.1);
  const h = blk(k, [-0.96, -0.94, -0.16, -0.1], 2, br, wh, { wFrac: 0.5, winH: 0.062, cornice: false }); hip(k, h, k.by(0.1, 0.17, 0.22), blue, { dorm: 0, ov: 0.02 }); door(k, h.um, h.v1, 0.036, 0.09, wh, { col: blue }); badge(k, h.um, h.v1, py + 0.14, k.t(0.022));
  f.gable(s, h.um, py + 0.112, h.v1 + 0.03, 0.12, 0.06, 0.03, wc(blue), false, 0.006); for (const a of [-1, 1]) f.box(s, h.um + a * 0.054, py, h.v1 + 0.052, 0.01, 0.112, 0.01, wc(wh));
  // kennel block with runs in front
  const n = k.by(4, 5, 7), kb = box(k, [-0.08, -0.94, 0.96, -0.62], py, 0.1, wh, br); shed(k, kb, 0.05, 0.01, wc(blue), 0.016); const rv = kb.v1 + k.by(0.1, 0.17, 0.24), w = kb.w / n;
  f.rbox(s, kb.u0, kb.v1 + 0.001, kb.u1, rv, py, 0.006, wc(rgb('#c9c3b2')));
  for (let i = 0; i < n; i++) f.face(s, kb.u0 + (i + 0.5) * w, kb.v1, 0, 1, -w * 0.2, w * 0.2, py + 0.006, py + 0.056, wc(rgb('#3b3a38')), 0, 0.004);
  detail(f, () => { for (let i = 0; i <= n; i++) { const u = kb.u0 + 0.003 + ((kb.w - 0.006) * i) / n; for (const y of [0.03, 0.055, 0.08]) f.rbox(m, u - 0.0015, kb.v1 + 0.004, u + 0.0015, rv - 0.002, py + y, 0.003, P.steel); f.box(m, u, py + 0.006, rv - 0.004, 0.005, 0.082, 0.005, P.steel); } for (const y of [0.028, 0.053, 0.078]) f.rbox(m, kb.u0, rv - 0.0025, kb.u1, rv + 0.0005, py + y, 0.003, P.steel); for (let i = 1; i < n * 5; i++) if (i % 5) f.box(m, kb.u0 + (kb.w * i) / (n * 5), py + 0.006, rv - 0.001, 0.0022, 0.074, 0.0022, P.steel); });
  // training lawn
  grass(k, [-0.96, 0.06, 0.96, F]); const gy = py + 0.008, gv = (Y(0.06) + Y(F)) / 2, col = [rgb('#e8b43a'), rgb('#d8432f'), rgb('#2f7fc4')];
  const z = k.by(0.7, 1.1, 1.4);
  f.quad(s, [X(-0.8), gy + 0.002, gv - 0.024 * z], [X(-0.8), gy + 0.002, gv + 0.024 * z], [X(-0.62), gy + 0.055 * z, gv + 0.024 * z], [X(-0.62), gy + 0.055 * z, gv - 0.024 * z], wc(col[0])); f.quad(s, [X(-0.62), gy + 0.055 * z, gv - 0.024 * z], [X(-0.62), gy + 0.055 * z, gv + 0.024 * z], [X(-0.44), gy + 0.002, gv + 0.024 * z], [X(-0.44), gy + 0.002, gv - 0.024 * z], wc(col[2]));
  for (let i = 0; i < 6; i++) { const a = Math.PI - (i / 6) * Math.PI, b = Math.PI - ((i + 1) / 6) * Math.PI, r = 0.026 * z, L0 = X(-0.24), L1 = X(0.06); f.quad(s, [L0, gy + Math.sin(a) * r, gv - Math.cos(a) * r], [L1, gy + Math.sin(a) * r, gv - Math.cos(a) * r], [L1, gy + Math.sin(b) * r, gv - Math.cos(b) * r], [L0, gy + Math.sin(b) * r, gv - Math.cos(b) * r], wc(col[i % 2 ? 1 : 0])); f.tri(s, [L1, gy + 0.001, gv], [L1, gy + Math.sin(b) * r * 0.98, gv - Math.cos(b) * r * 0.98], [L1, gy + Math.sin(a) * r * 0.98, gv - Math.cos(a) * r * 0.98], C.iron); }
  detail(f, () => { for (const [x, c] of [[0.26, 0], [0.44, 1], [0.62, 2]] as const) { for (const a of [-1, 1]) f.box(s, X(x), gy, gv + a * 0.036 * z, 0.007, 0.05 * z, 0.007, wc(wh)); f.rbox(s, X(x) - 0.003, gv - 0.0335 * z, X(x) + 0.003, gv + 0.0335 * z, gy + 0.03 * z, 0.006, wc(col[c])); } for (let i = 0; i < 6; i++) f.cyl(s, X(0.76 + i * 0.03), gy, gv + 0.02, 0.003, 0.05, wc(i % 2 ? col[1] : wh), 5); });
  const dog = (x: number, v: number, y: number, c: string): void => { const u = X(x); f.box(s, u, y + 0.013, v, 0.026, 0.011, 0.01, rgb(c)); for (const a of [-1, 1]) f.box(s, u + a * 0.009, y, v, 0.005, 0.013, 0.008, rgb(c)); f.box(s, u + 0.016, y + 0.021, v, 0.011, 0.01, 0.008, rgb('#4a382a')); f.box(s, u - 0.015, y + 0.02, v, 0.008, 0.004, 0.003, rgb('#4a382a')); };
  if (!k.boarded) detail(f, () => { dog(0.35, gv, gy + 0.002, '#b98a52'); dog(-0.34, gv + 0.04, gy, '#8a6a44'); dog(0.24, rv - 0.05, py + 0.006, '#b98a52'); dog(0.66, rv - 0.06, py + 0.006, '#6a5240'); });
  blueLamps(k, h.um, h.v1 + 0.02); if (on) for (const a of [-1, 1]) f.box(k.e, h.um + a * 0.07, py + 0.09, h.v1 + 0.016, 0.016, 0.022, 0.014, POL_LIT, { e: 2.7 });
  trees(k, [[-0.1, -0.2, 0.45], [0.92, -0.08, 0.45]]);
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
}

/** Police headquarters as one huge square picture frame of blue glass standing on two cores, with a view straight through the middle. */
function plFrame(lot: Lot): void {
  const k = setOut(lot, 36, rgb('#b9bcbb'), rgb('#7a8285'), SALT);
  const { f, s, X, py, on, wc } = k;
  const wh = rgb('#e9edee'), bl = rgb('#4a7fb0'), D = k.by(0.21, 0.29, 0.34);
  const v0 = -0.7, v1 = k.by(0.0, 0.0, 0.08), T = k.by(0.17, 0.22, 0.26), y0 = py + k.by(0.1, 0.12, 0.13), H = k.by(0.62, 0.84, 1.02), w = 0.84, sw = 0.3;
  const o = { e: 0.222, base: bl, pitch: k.by(0.07, 0.09, 0.12) };
  // four sides of the frame: bottom, two legs, top
  const rowsV = k.by(3, 4, 5);
  const bot = gbox(k, [-w, v0, w, v1], y0, T, 2, wh, o); f.rbox(s, bot.u0 - 0.008, bot.v0 - 0.008, bot.u1 + 0.008, bot.v1 + 0.008, y0 - 0.014, 0.0135, wc(wh));
  const l = gbox(k, [-w, v0, -w + sw, v1], bot.top + 0.001, H - 2 * T, rowsV, wh, o), r = gbox(k, [w - sw, v0, w, v1], bot.top + 0.001, H - 2 * T, rowsV, wh, o);
  const top = gbox(k, [-w, v0, w, v1], l.top + 0.001, T, 2, wh, o); f.rbox(s, top.u0 - 0.008, top.v0 - 0.008, top.u1 + 0.008, top.v1 + 0.008, top.top, 0.016, wc(wh), { top: wc(C.gravel) }); plant(k, top, top.top + 0.016, 0.3);
  f.rbox(s, l.u1 + 0.001, bot.v0 + 0.01, r.u0 - 0.001, bot.v1 - 0.01, bot.top, 0.008, wc(rgb('#6f9f55'))); for (const x of [-0.24, 0.02, 0.28]) if (!k.boarded) f.tree(X(x), (bot.v0 + bot.v1) / 2, k.by(0.28, 0.46, 0.62), k.r(4), false, bot.top + 0.006);
  // blue light line around the opening
  const u0 = l.u1, u1 = r.u0, v = bot.v1 + 0.006, lw = k.by(0.018, 0.022, 0.028), LB = rgb('#3f8cff'); if (on) { for (const [a, b, y, h] of [[u0 - lw, u0, bot.top, H - 2 * T], [u1, u1 + lw, bot.top, H - 2 * T], [u0 - lw, u1 + lw, top.y + 0.0005, lw], [u0 - lw, u1 + lw, bot.top - lw - 0.0005, lw]]) f.rbox(k.e, a, v, b, v + 0.01, y, h, LB, { e: 3.9 }); } else { for (const [a, b, y, h] of [[u0 - lw, u0, bot.top, H - 2 * T], [u1, u1 + lw, bot.top, H - 2 * T], [u0 - lw, u1 + lw, top.y + 0.0005, lw], [u0 - lw, u1 + lw, bot.top - lw - 0.0005, lw]]) f.rbox(s, a, v, b, v + 0.01, y, h, wc(POL)); }
  // cores and glazed lobby
  for (const a of [-1, 1]) f.rbox(s, a < 0 ? bot.u0 + 0.03 : bot.u1 - 0.03 - bot.w * 0.17, bot.v0 + 0.03, a < 0 ? bot.u0 + 0.03 + bot.w * 0.17 : bot.u1 - 0.03, bot.v1 - 0.03, py, y0 - 0.0145 - py, wc(rgb('#8f999d')));
  const lb = gbox(k, [-0.36, v0 + 0.08, 0.36, v1 - 0.05], py, y0 - 0.015 - py, 1, wh, { warm: true, e: 0.224, pitch: k.by(0.06, 0.08, 0.1) }); door(k, 0, lb.v1, 0.04, y0 - py - 0.026, POL); badge(k, 0, top.v1 + 0.006, top.y + T * 0.54, T * 0.43); blueLamps(k, 0, lb.v1 + 0.03, 0.08);
  basin(k, [-0.94, v1 + 0.12, -0.24, fy(k, D + 0.05, D + 0.07, D + 0.08)], rgb('#dadfe0'), 0.012); trees(k, [[0.44, v1 + 0.2, 0.42], [0.66, v1 + 0.2, 0.45], [-0.92, -0.92, 0.55], [0.92, -0.92, 0.55]]);
  patrol(k, D); lampPost(f, -k.hu + 0.05, k.hv - 0.04, py, 0.09, on);
}

// ============================================================================
// HOSPITALS
// ============================================================================

const RED = rgb('#d3342f');
/** Ambulance lane along the street with a lit red-cross totem at its left end. */
function erLane(k: K, depth: number): void {
  hospitalEmergencyYard(k, k.hv - depth, k.hv - 0.036, k.py);
  totem(k, -k.hu + 0.12, k.hv - depth - 0.018, k.py, rgb('#ff4a3c'), true);
}
/** Flat canopy over the emergency door reaching toward the lane, with a lit red edge. */
function erCanopy(k: K, u: number, v: number, w: number, d: number, y: number, col: RGB): void {
  const { f, s, m, e, on, wc } = k;
  f.rbox(s, u - w / 2, v + 0.014, u + w / 2, v + d, y, 0.016, wc(col));
  for (const a of [-1, 1]) f.cyl(m, u + a * (w / 2 - 0.014), k.py, v + d - 0.014, 0.006, y - k.py, P.steel, 6);
  if (on) f.rbox(e, u - w / 2 + 0.01, v + d, u + w / 2 - 0.01, v + d + 0.004, y + 0.003, 0.01, rgb('#ff4a3c'), { e: 2.7 });
  else f.rbox(s, u - w / 2 + 0.01, v + d, u + w / 2 - 0.01, v + d + 0.004, y + 0.003, 0.01, wc(RED));
}

/** Village cottage hospital: a steep-roofed brick and roughcast house with a big porch, a verandah of beds and a herb garden. */
function hoCottage(lot: Lot): void {
  const k = setOut(lot, 40, rgb('#c1b294'), rgb('#8f8164'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const ro = rgb('#f0e8d3'), br = rgb('#b0573f'), tile = rgb('#a4513a'), D = k.by(0.19, 0.25, 0.28), F = fy(k, D + 0.1, D + 0.34, D + 0.56);
  grass(k, [-1, -1, 1, F - 0.04]);
  const o = { cornice: false, wFrac: 0.5, winH: 0.06 } as const, h = k.by(0.16, 0.25, 0.32);
  const m0 = blk(k, [-0.36, -0.86, 0.9, F - 0.18], 2, ro, br, o); gab(k, m0, h, tile, { ridgeU: true, dorm: 2, ov: 0.026, wall: ro });
  const w = blk(k, [-0.16, F - 0.172, 0.34, F], 2, br, ro, { ...o, y: py + 0.003 }); gab(k, w, h * 0.8, tile, { ridgeU: false, ov: 0.02, wall: ro });
  detail(f, () => { const n = 5; for (let i = 0; i <= n; i++) f.face(s, w.um, w.v1, 0, 1, -w.w / 2 + ((w.w - 0.01) * i) / n, -w.w / 2 + 0.01 + ((w.w - 0.01) * i) / n, py + FLOOR_H + 0.01, w.top - 0.004, wc(rgb('#5a4130')), 0, 0.0095); });
  redCrossBadge(k, w.um, w.v1, w.top + h * 0.2, k.t(0.05)); erCanopy(k, w.um, w.v1, 0.17, k.by(0.05, 0.08, 0.1), py + 0.108, ro); door(k, w.um, w.v1, 0.036, 0.086, ro, { col: rgb('#3f6f58'), step: false });
  // open-air ward: low verandah wing with beds under a lean-to roof
  const u0 = X(-0.96), u1 = X(-0.37), v0 = Y(-0.6), v1 = Y(F - 0.26);
  f.rbox(s, u0, v0, u1, v1, py, 0.016, wc(rgb('#c8a878'))); const wl = blkR(k, [u0 + 0.012, v0 + 0.012, u1 - 0.0125, v0 + (v1 - v0) * 0.44], 1, ro, br, { ...o, floorH: 0.115, blind: [1] }); wave(k, [u0 - 0.012, wl.v0 - 0.012, u1 - 0.013, v1 + 0.016], py + 0.098, (t) => 0.012 + (wl.top - py - 0.096) * 2.1 * (1 - t), 1, wc(tile), wc(br), { alongV: true, th: 0.014 });
  const n = k.by(3, 5, 7); for (let i = 0; i <= n; i++) f.box(s, u0 + 0.01 + ((u1 - u0 - 0.03) * i) / n, py + 0.016, v1 - 0.01, 0.011, 0.092, 0.011, wc(C.white));
  if (!k.boarded) detail(f, () => { for (let i = 0; i < n; i++) { const u = u0 + 0.01 + ((u1 - u0 - 0.03) * (i + 0.5)) / n, v = v1 - k.by(0.036, 0.05, 0.06); f.box(s, u, py + 0.024, v, 0.03, 0.012, 0.05, wc(C.white)); f.box(s, u, py + 0.0362, v + 0.008, 0.031, 0.003, 0.032, wc(rgb(i % 2 ? '#7fa8c4' : '#d98a7a'))); f.box(s, u, py + 0.02, v - 0.027, 0.032, 0.034, 0.004, C.iron); } });
  for (const x of [-0.24, 0.62]) roofChimney(k, X(x), m0.vm - m0.d * 0.1, m0.top + h * 0.4, k.t(0.036), h * 0.5 + 0.07, wc(br), wc(ro));
  // herb beds and path
  path(k, [w.um / X(1) - 0.08, F - 0.036, w.um / X(1) + 0.08, F + 0.06], rgb('#d8c8a0'));
  detail(f, () => { for (let i = 0; i < 4; i++) f.rbox(s, X(0.5 + i * 0.12), Y(F - 0.14), X(0.58 + i * 0.12), Y(F - 0.05), py + 0.008, 0.014, wc(rgb('#7a5c3c')), { top: wc(rgb(['#7fae52', '#a98fc4', '#d9b04a', '#5f9a58'][i])) }); });
  trees(k, [[-0.88, -0.84, 0.85], [0.95, -0.96, 0.6], [-0.7, F - 0.1, 0.5]]); if (on) lampPost(f, X(0.94), k.hv - D - 0.03, py, 0.09, on);
  erLane(k, D);
}

/** Victorian infirmary: two round-ended ward wings with candle-snuffer turrets either side of a glass winter garden. */
function hoInfirmary(lot: Lot): void {
  const k = setOut(lot, 41, rgb('#b8ae9c'), rgb('#857b69'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const br = rgb('#a8513b'), trim = rgb('#efe3c6'), slate = rgb('#586a78'), D = k.by(0.19, 0.26, 0.3), F = fy(k, D + 0.05, D + 0.12, D + 0.18), fl = k.by(3, 3, 4), fh = k.by(0.1, 0.11, 0.115);
  const o = { wFrac: 0.48, winH: 0.064, floorH: fh } as const, h = k.by(0.1, 0.15, 0.19);
  const bk = blk(k, [-0.94, -0.94, 0.94, -0.56], fl, br, trim, o); man(k, bk, h * 0.8, slate);
  const r = k.by(0.046, 0.075, 0.1);
  for (const a of [-1, 1]) {
    const w = blk(k, a < 0 ? [-0.92, -0.535, -0.44, F - 0.06] : [0.44, -0.535, 0.92, F - 0.06], fl, br, trim, { ...o, y: py + 0.002 }); gab(k, w, h, slate, { ridgeU: false, wall: br });
    for (const b of [-1, 1]) { const u = b < 0 ? w.u0 : w.u1, t = drum(k, u, w.v1, r, py, w.top - py + 0.05, br, trim, { seg: 12, rows: fl, warm: true, frac: 0.46, winH: 0.56 }); f.cyl(s, u, t, w.v1, r * 1.16, r * 2.5, wc(slate), 12, 0.004); f.cyl(k.m, u, t + r * 2.45, w.v1, 0.003, 0.04, P.gold, 4, 0.001); }
    strip(k, w.um, w.v1, 0, 1, w.w - r * 2.6, py + 0.03, py + 0.09, 3, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.25 : 0, 0.012);
  }
  // winter garden: iron and glass barrel between the wings
  const g0 = X(-0.4), g1 = X(0.4), v0 = Y(-0.5), v1 = Y(F - 0.12), gh = k.by(0.12, 0.15, 0.17), gl = dayGlassTint(rgb('#8fc4b4'), WARM_LIT, on, 0.14), ir = rgb('#e9efe6');
  f.rbox(k.g, g0, v0, g1, v1, py + 0.012, gh, gl, { e: on ? 0.204 : 0 }); f.rbox(s, g0 - 0.006, v0 - 0.006, g1 + 0.006, v1 + 0.006, py, 0.0125, wc(trim));
  const R = (g1 - g0) / 2, rise = R * 0.62, y0 = py + 0.012 + gh, N = 10;
  for (let i = 0; i < N; i++) { const a = Math.PI - (i / N) * Math.PI, b = Math.PI - ((i + 1) / N) * Math.PI, P2 = (t: number, v: number): V3 => [Math.cos(t) * R, y0 + Math.sin(t) * rise, v]; f.quad(k.g, P2(a, v1), P2(b, v1), P2(b, v0), P2(a, v0), gl, on ? 0.204 : 0); f.tri(k.g, [0, y0, v1], P2(b, v1), P2(a, v1), gl, on ? 0.204 : 0); for (const v of [v0 + 0.004, (v0 + v1) / 2, v1]) bar(k, [Math.cos(a) * (R + 0.0075), y0 + Math.sin(a) * (rise + 0.0075), v], [Math.cos(b) * (R + 0.0075), y0 + Math.sin(b) * (rise + 0.0075), v], 0.004, ir); }
  detail(f, () => { const n = k.by(5, 7, 9); for (let i = 0; i <= n; i++) { const u = g0 + 0.004 + ((g1 - g0 - 0.008) * i) / n; f.box(k.m, u, py + 0.0125, v1 + 0.002, 0.006, gh + rise * Math.sqrt(Math.max(0, 1 - (u / R) ** 2)) * 0.96, 0.006, ir); } f.rbox(k.m, g0, v1 + 0.0005, g1, v1 + 0.0062, y0 - 0.003, 0.007, ir); });
  door(k, 0, v1 + 0.006, 0.034, 0.092, trim, { col: rgb('#3f6f58') }); f.rbox(s, -k.t(0.05), v1 - 0.012, k.t(0.05), v1 - 0.001, y0 + rise + 0.006, k.t(0.07), wc(trim)); redCrossBadge(k, 0, v1 - 0.012, y0 + rise + 0.006 + k.t(0.036), k.t(0.05)); 
  erCanopy(k, X(0.68), Y(F - 0.06) + 0.012, 0.13, k.by(0.05, 0.08, 0.1), py + 0.104, trim); door(k, X(0.68), Y(F - 0.06), 0.03, 0.08, trim, { step: false, col: RED });
  tow(k, 0, bk.vm, k.t(0.05), bk.top + h * 0.7, bk.top + h * 0.8 + k.t(0.14), br, trim, { bands: 1, slits: 0 }); clocks(k, 0, bk.vm, k.t(0.05), bk.top + h * 0.8 + k.t(0.086), k.t(0.032)); pyr(k, 0, bk.top + h * 0.8 + k.t(0.144), bk.vm, k.t(0.06), k.t(0.1), slate);
  if (k.n > 1) { grass(k, [-0.32, F - 0.06, -0.1, F + 0.1]); grass(k, [0.1, F - 0.06, 0.32, F + 0.1]); trees(k, [[-0.21, F + 0.02, 0.35], [0.21, F + 0.02, 0.35]]); }
  erLane(k, D);
}

/** Cross-plan hospital: four equal ward arms meeting at a taller core with the helipad on top, a garden in every corner. */
function hoCross(lot: Lot): void {
  const k = setOut(lot, 42, rgb('#bebdb5'), rgb('#85857d'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const cr = rgb('#eadfc8'), gr = rgb('#4f8f86'), D = k.by(0.19, 0.26, 0.3), F = fy(k, D + 0.05, D + 0.1, D + 0.14);
  const cv = (Y(-0.96) + Y(F)) / 2, L = (Y(F) - Y(-0.96)) / 2, U = X(0.94), a = Math.min(L, U) * 0.34, fl = k.by(4, 5, 5), fh = k.by(0.095, 0.1, 0.11);
  grass(k, [-1, -1, 1, F]);
  const o = { floorH: fh, wFrac: 0.84, winH: 0.05, bayW: k.by(0.12, 0.15, 0.18), cornice: false } as const;
  const arm = (q: Rect, y: number): void => { const b = blkR(k, q, fl, cr, gr, { ...o, y }); f.rbox(s, b.u0 - 0.012, b.v0 - 0.012, b.u1 + 0.012, b.v1 + 0.012, b.top, 0.018, wc(cr), { top: wc(C.gravel) }); detail(f, () => { for (let i = 1; i < fl; i++) for (const d of [0, 1]) f.face(s, d ? b.u1 : b.um, d ? b.vm : b.v1, d, 1 - d, -(d ? b.d : b.w) / 2, (d ? b.d : b.w) / 2, y + i * fh - 0.004, y + i * fh + 0.006, wc(gr), 0, 0.0095); }); };
  arm([-a, a * 1.02 + cv + 0.012, a, cv + L], py); arm([-a, cv - L, a, cv - a * 1.02 - 0.012], py); arm([-U, cv - a, -a * 1.02 - 0.012, cv + a], py + 0.002); arm([a * 1.02 + 0.012, cv - a, U, cv + a], py + 0.002);
  const H = fl * fh + k.by(0.16, 0.2, 0.23);
  f.rbox(s, -a, cv - a, a, cv + a, py, H, wc(cr)); const c: Bx = { u0: -a, v0: cv - a, u1: a, v1: cv + a, y: py, top: py + H, um: 0, vm: cv, w: 2 * a, d: 2 * a, wall: wc(cr), trim: wc(gr) };
  for (const [nu, nv] of [[0, 1], [1, 0]]) strip(k, nu * a, cv + nv * a, nu, nv, a * 1.8, py + fl * fh + 0.05, c.top - 0.03, k.by(3, 5, 7), dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.2 : 0);
  f.rbox(s, -a - 0.02, cv - a - 0.02, a + 0.02, cv + a + 0.02, c.top, 0.02, wc(gr), { top: wc(rgb('#a9aaa4')) }); rooftopHelipad(k, 0, cv, c.top + 0.02, a * 0.86);
  if (on) for (const p of [-1, 1]) for (const q of [-1, 1]) f.box(k.e, p * (a + 0.006), c.top + 0.02, cv + q * (a + 0.006), 0.012, 0.012, 0.012, rgb('#7dff9a'), { e: 2.7 });
  const fv = cv + L; redCrossBadge(k, 0, fv + 0.001, py + fl * fh - k.t(0.06), k.t(0.075)); door(k, 0, fv, 0.04, 0.088, cr, { step: false }); erCanopy(k, 0, fv, k.t(0.2), k.by(0.045, 0.08, 0.1), py + 0.11, gr);
  for (const [x, y] of [[-0.66, -0.72], [0.66, -0.72], [-0.66, 0.24], [0.66, 0.24]]) { oval(k, X(x), Y(y), k.t(0.07), k.t(0.06), py + 0.011, rgb('#d9cba4'), 14, 1); f.cyl(s, X(x), py + 0.008, Y(y), k.t(0.024), 0.02, wc(rgb('#c96a7c')), 10, k.t(0.016)); }
  trees(k, [[-0.86, -0.86, 0.7], [0.86, -0.86, 0.7], [-0.86, F - 0.14, 0.55], [0.86, F - 0.14, 0.55], [-0.46, -0.88, 0.5], [0.46, -0.88, 0.5]]);
  erLane(k, D);
}

/** Crescent hospital: a curved slab of balconied wards embracing a healing garden, with a low glass emergency hall on the street. */
function hoCrescent(lot: Lot): void {
  const k = setOut(lot, 43, rgb('#bfc1ba'), rgb('#858984'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const wh = rgb('#eef0ea'), aq = rgb('#5fa9b0'), D = k.by(0.19, 0.26, 0.3), F = fy(k, D + 0.05, D + 0.12, D + 0.16);
  const Ro = X(0.95), sv = (Y(F - 0.14) - Y(-0.95)) / Ro, cv = Y(F - 0.14), Ri = Ro * 0.68, fl = k.by(4, 5, 6), fh = k.by(0.095, 0.105, 0.11), N = 20;
  for (let i = 0; i < 16; i++) { const a = Math.PI * (1 + i / 16), b = Math.PI * (1 + (i + 1) / 16), q = Ri * 0.98; f.tri(s, [0, py + 0.006, cv], [Math.cos(b) * q, py + 0.006, cv + Math.sin(b) * q * sv], [Math.cos(a) * q, py + 0.006, cv + Math.sin(a) * q * sv], wc(C.lawn)); }
  const A0 = Math.PI + 0.02, A1 = Math.PI * 2 - 0.02;
  for (let i = 0; i < fl; i++) {
    const y = py + i * fh, sh = i * 0.006;
    ring(k, 0, cv, Ri + 0.012, Ro - sh, A0, A1, N, y, fh - 0.014, wc(i % 2 ? wh : rgb('#dfe5e2')), wc(wh), { sv, rows: 1, inRows: 1, frac: 0.88, warm: i % 2 === 0, e: 0.2 });
    ring(k, 0, cv, Ri - 0.022, Ro - sh + 0.01, A0 - 0.008, A1 + 0.008, N, y + fh - 0.0135, 0.013, wc(wh), wc(i === fl - 1 ? C.sedum : wh), { sv, rows: 0, inRows: 0 });
    detail(f, () => { for (let j = 0; j < N; j++) { const a = A0 + ((A1 - A0) * j) / N, b = A0 + ((A1 - A0) * (j + 1)) / N, r = Ri - 0.018; if (i > 0) bar(k, [Math.cos(a) * r, y + 0.026, cv + Math.sin(a) * r * sv], [Math.cos(b) * r, y + 0.026, cv + Math.sin(b) * r * sv], 0.0025, aq); } });
  }
  // lift towers at both tips and roof pods
  for (const a of [-1, 1]) { const u = a * (Ro + Ri) / 2, w = (Ro - Ri) * 0.42; f.rbox(s, u - w, cv + 0.004, u + w, cv + k.t(0.05), py, fl * fh + 0.09, wc(aq), { top: wc(wh) }); f.face(k.g, u, cv + k.t(0.05), 0, 1, -w * 0.4, w * 0.4, py + 0.12, py + fl * fh + 0.06, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.24 : 0, 0.004); }
  const hy = py + fl * fh; rooftopHelipad(k, 0, cv - ((Ro + Ri) / 2) * sv, hy + 0.001, Math.min((Ro - Ri) * 0.46, 0.16));
  // emergency hall
  const e = gbox(k, [-0.42, F - 0.3, 0.42, F], py, k.by(0.12, 0.14, 0.155), 1, wh, { warm: true, e: 0.224, pitch: k.by(0.06, 0.08, 0.1) }); f.rbox(s, e.u0 - 0.014, e.v0 - 0.014, e.u1 + 0.014, e.v1 + 0.02, e.top, 0.018, wc(aq), { top: wc(C.sedum) }); f.rbox(s, -k.t(0.06), e.v1 - 0.03, k.t(0.06), e.v1 - 0.013, e.top + 0.018, k.t(0.1), wc(wh)); redCrossBadge(k, 0, e.v1 - 0.013, e.top + 0.018 + k.t(0.05), k.t(0.065)); door(k, 0, e.v1, 0.044, 0.09, RED, { step: false }); erCanopy(k, 0, e.v1 + 0.006, k.t(0.2), k.by(0.046, 0.09, 0.12), py + 0.1, aq);
  if (k.n > 1) fountain(f, 0, Y(F - 0.3) - k.t(0.14), k.t(0.05), py + 0.0065, on, true);
  trees(k, [[-0.4, -0.12, 0.5], [0.4, -0.12, 0.5], [-0.93, -0.93, 0.6], [0.93, -0.93, 0.6]]);
  grass(k, [-0.96, F - 0.05, -0.56, F + 0.04]); grass(k, [0.56, F - 0.05, 0.96, F + 0.04]);
  erLane(k, D);
}

/** Cloverleaf ward tower: four rounded lobes of patient rooms round one lift core, standing on a broad treatment podium. */
function hoClover(lot: Lot): void {
  const k = setOut(lot, 44, rgb('#b9b8b0'), rgb('#7f7e77'), SALT);
  const { f, s, X, Y, py, on, wc } = k;
  const con = rgb('#e3dac6'), or = rgb('#d9793a'), D = k.by(0.19, 0.26, 0.3), F = fy(k, D + 0.06, D + 0.14, D + 0.2);
  const pd = blk(k, [-0.96, -0.96, 0.96, F], 1, con, or, { floorH: k.by(0.13, 0.15, 0.16), wFrac: 0.8, winH: 0.07, bayW: k.by(0.12, 0.15, 0.18), cornice: false }); const ry = flt(k, pd, C.sedum, 0.024);
  const cv = (pd.v0 + pd.v1) / 2, S = Math.min(pd.w, pd.d) / 2, r = S * 0.4, d = S * 0.43, fl = k.by(5, 7, 8), fh = k.by(0.09, 0.098, 0.105), H = fl * fh;
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  const lobes: Array<[number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  f.rbox(s, -d * 0.98, cv - d * 0.98, d * 0.98, cv + d * 0.98, ry, H - 0.002, wc(shade(con, 0.93)));
  lobes.forEach(([a, b]) => {
    const u = a * d, v = cv + b * d; f.cyl(s, u, ry, v, r, H, wc(con), 16);
    // oval windows, floor by floor; only outward-facing sides
    for (let j = 0; j < fl; j++) for (let i = 0; i < 16; i++) { const t = ((i + 0.5) / 16) * Math.PI * 2, c = Math.cos(t), q = Math.sin(t); if (c * a + q * b < -0.1) continue; const ap = r * Math.cos(Math.PI / 16), w = r * Math.sin(Math.PI / 16) * 0.62, y = ry + j * fh; f.face(k.g, u + c * ap, v + q * ap, c, q, -w, w, y + 0.034, y + 0.078, gl, on ? ((i * 3 + j * 5 + a) % 7 === 2 ? 0.24 : 0.36) : 0, 0.004); }
    for (const y of [ry + 0.004, ry + H - 0.004]) f.cyl(s, u, y, v, r * 1.05, 0.018, wc(or), 16, r * 1.05, wc(C.gravel));
  });
  // core with plant room, cross on the front
  f.cyl(s, 0, ry + H - 0.003, cv, S * 0.3, k.by(0.09, 0.13, 0.15), wc(con), 8); { const y = ry + H - 0.003 + k.by(0.09, 0.13, 0.15); f.cyl(s, 0, y, cv, S * 0.44, 0.02, wc(or), 16, S * 0.44, wc(rgb('#d8d2c4'))); rooftopHelipad(k, 0, cv, y + 0.018, S * 0.38); }
  // the big cross: a white slab on the near lobe, facing the street
  { const sz = k.t(0.2); bigCross(k, d, cv + d + r + 0.014, ry + H - sz * 0.66 - 0.05, sz, 0.05 + r * 0.12); }
  const cz = cv + d * 0.98; strip(k, 0, cz, 0, 1, d * 0.5, ry + 0.03, ry + H - k.t(0.16), 1, gl, on ? 0.24 : 0);
  // roof garden on the podium
  if (!k.boarded) for (const [x, y] of [[-0.86, F - 0.16], [0.86, F - 0.16], [-0.86, -0.84], [0.86, -0.84]]) f.tree(X(x), Y(y), k.by(0.26, 0.42, 0.55), k.r(5), false, ry - 0.004);
  door(k, X(-0.3), pd.v1, 0.042, 0.09, con, { step: false }); erCanopy(k, X(0.34), pd.v1, k.t(0.2), k.by(0.05, 0.1, 0.14), py + 0.1, or); door(k, X(0.34), pd.v1, 0.05, 0.085, RED, { step: false }); redCrossBadge(k, X(0.34) - k.t(0.15), pd.v1, py + 0.09, k.by(0.05, 0.06, 0.07));
  erLane(k, D);
}

/** Healing garden hospital: timber and glass wards stepping down in planted terraces, every room opening on to greenery. */
function hoTerraces(lot: Lot): void {
  const k = setOut(lot, 45, rgb('#c4c0b0'), rgb('#8b8878'), SALT);
  const { f, s, X, Y, py, wc } = k;
  const tim = rgb('#c08a50'), wh = rgb('#f1efe6'), D = k.by(0.19, 0.26, 0.3), F = fy(k, D + 0.05, D + 0.12, D + 0.18), n = k.by(4, 5, 6), fh = k.by(0.095, 0.105, 0.115);
  // terraces fall both to the street and to the right
  for (let i = 0; i < n; i++) {
    const t = i / n, x1 = 0.94 - t * 1.0, y1 = F - (F + 0.95) * t * 0.74;
    const b = gbox(k, [-0.94, -0.95, x1, y1], py + i * fh, fh - 0.022, 1, i % 2 ? wh : tim, { warm: true, e: 0.224, pitch: k.by(0.07, 0.1, 0.12) });
    f.rbox(s, b.u0 - 0.006, b.v0 - 0.006, b.u1 + 0.02, b.v1 + 0.02, b.top, 0.022, wc(wh), { top: wc(i === n - 1 ? rgb('#4d6e8f') : rgb('#78a84e')) });
    if (!k.boarded && i < n - 1) { const tt = (i + 1) / n, nx = X(0.94 - tt * 1.0), ny = Y(F - (F + 0.95) * tt * 0.74), y = b.top + 0.018; const c = k.by(2, 3, 4); for (let j = 0; j < c; j++) { const g = shade(rgb(['#4f8f3c', '#6aa548', '#8a5f9a', '#d98a4a'][(i + j) % 4]), 1), u = b.u0 + (nx - b.u0) * ((j + 0.5) / c), v = (ny + b.v1) / 2 + 0.01; f.dome(s, u, y, v, k.t(0.034), g, 7, 3, 0.9); if (b.u1 - nx > 0.05) f.dome(s, (b.u1 + nx) / 2 + 0.01, y, b.v0 + (ny - b.v0) * ((j + 0.5) / c), k.t(0.03), shade(g, 1.1), 7, 3, 0.9); } if (k.n > 1) f.tree((b.u1 + nx) / 2 + 0.01, (ny + b.v1) / 2 + 0.008, k.by(0.2, 0.34, 0.44), k.r(i + 6), false, y - 0.004); }
  }
  const ty = py + n * fh; for (let i = 0; i < 3; i++) f.rbox(s, X(-0.88) + i * k.t(0.06), Y(-0.9), X(-0.88) + i * k.t(0.06) + k.t(0.05), Y(-0.9) + k.t(0.1), ty + 0.0005, 0.012, wc(rgb('#22426b')));
  f.rbox(s, X(-0.92), Y(-0.6), X(-0.92) + k.t(0.06), Y(-0.6) + k.t(0.08), ty, k.t(0.1), wc(tim), { top: wc(wh) });
  // cross mast by the entrance
  const mu = X(-0.62), mv = Y(F) + 0.004; f.rbox(s, mu - k.t(0.05), mv, mu + k.t(0.05), mv + 0.02, py, k.by(0.24, 0.32, 0.38), wc(wh)); redCrossBadge(k, mu, mv + 0.012, py + k.by(0.19, 0.255, 0.3), k.t(0.065));
  door(k, X(-0.1), Y(F), 0.046, 0.074, wh, { step: false }); erCanopy(k, X(-0.1), Y(F) + 0.022, k.t(0.2), k.by(0.032, 0.08, 0.12), py + 0.084, tim);
  if (k.n > 1) { grass(k, [0.3, F + 0.06, 0.94, F + 0.12]); }
  trees(k, [[0.93, F - 0.6, 0.45]]);
  erLane(k, D);
}

// ============================================================================
// TRAIN STATIONS
// ============================================================================

/** Track through the middle of the lot, raised platform on the street side, headhouse ground behind. */
function rails(lot: Lot, idx: number, plat: RGB): { k: K; p0: number; p1: number; pm: number } {
  const k = setOut(lot, idx, C.stone, C.stone, SALT, 'none');
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(k, k.wc(plat), ROAD_YELLOW);
  return { k, p0: platV0, p1: platV1, pm: platMidV };
}
const PY = 0.064;
/** Benches, lamps and lit edge dashes along the platform, plus the shared signal, name board and railing. */
function platformKit(k: K, p0: number, p1: number, pm: number, rail0: RGB, acc: RGB, bu: number): void {
  stationPlatformDetails(k, p0, p1, pm, k.wc(rail0), k.wc(acc), bu);
  if (k.boarded) return;
  const { f, hu, on } = k;
  bench(f, bu, pm, true, PY); if (k.n > 1) bench(f, -bu, pm, true, PY);
  for (const a of [-1, 1]) lampPost(f, a * (hu - 0.08), pm, PY, 0.085, on);
  if (on) { const n = k.by(5, 10, 16), L = 2 * hu - 0.3; for (let i = 0; i < n; i++) f.rbox(k.e, -L / 2 + (L * i) / n + 0.012, 0.154, -L / 2 + (L * (i + 1)) / n - 0.012, 0.164, PY, 0.003, C.glow, { e: 2.6 }); }
}
/** Planters set into a deep platform (2x2 and 3x3 lots). */
function platformGarden(k: K, q: Rect, seed: number): void {
  if (k.n === 1) return;
  const { f, s, wc } = k;
  f.rbox(s, q[0], q[1], q[2], q[3], PY, 0.02, wc(C.stone), { top: wc(rgb('#6f9a48')) });
  const n = Math.max(1, Math.round((q[2] - q[0]) / 0.22));
  if (!k.boarded) for (let i = 0; i < n; i++) f.tree(q[0] + ((q[2] - q[0]) * (i + 0.5)) / n, (q[1] + q[3]) / 2, k.by(0.3, 0.36, 0.46), k.r(seed + i), false, PY + 0.016);
}

/** Country halt: a timber signal box on a brick base beside a small gabled waiting room with a fretted canopy. */
function trHalt(lot: Lot): void {
  const { k, p0, p1, pm } = rails(lot, 50, rgb('#c9bfa8'));
  const { f, s, X, Y, on, wc } = k, py = k.py;
  const br = rgb('#a8573f'), cr = rgb('#f1e6c6'), gr = rgb('#3f6f58'), slate = rgb('#5b6b76');
  grass(k, [-1, -1, 1, -0.14 / Y(1) - 0.01]);
  // booking hall behind the track
  const b = blkR(k, [X(-0.92), Math.max(Y(-0.86), -0.62), X(0.14), -0.17], 1, br, cr, { floorH: 0.125, cornice: false, wFrac: 0.46, winH: 0.066 }); gab(k, b, k.by(0.12, 0.17, 0.2), slate, { ridgeU: true, wall: br, ov: 0.02 }); roofChimney(k, b.u0 + 0.06, b.vm, b.top + 0.04, 0.04, k.by(0.13, 0.17, 0.2), wc(br), wc(cr)); roofChimney(k, b.u1 - 0.06, b.vm, b.top + 0.04, 0.0405, k.by(0.13, 0.17, 0.2), wc(br), wc(cr));
  door(k, b.um, b.v1, 0.026, 0.084, cr, { step: false, col: gr });
  // signal box: brick locking room, glazed timber cabin, outside stair
  const w = k.by(0.1, 0.15, 0.18), su = X(0.62), sv = b.v1 - w * 0.72, h0 = k.by(0.13, 0.18, 0.21), c0: Rect = [su - w, sv - w * 0.7, su + w, sv + w * 0.7];
  f.rbox(s, c0[0] + 0.006, c0[1] + 0.006, c0[2] - 0.006, c0[3] - 0.006, py, h0, wc(br)); f.rbox(s, c0[0] - 0.01, c0[1] - 0.01, c0[2] + 0.01, c0[3] + 0.01, py + h0, 0.012, wc(cr)); const g = gbox(k, c0, py + h0 + 0.012, k.by(0.075, 0.095, 0.105), 1, gr, { lot: false, warm: true, e: 0.25, pitch: 0.055 }); f.gable(s, su, g.top, sv, w * 2.3, w * 1.7, k.by(0.06, 0.085, 0.1), wc(slate), true, 0.012);
  detail(f, () => { for (let i = 0; i < 8; i++) f.box(s, c0[0] - 0.02 - (7 - i) * 0.012, py + (h0 * i) / 8, sv, 0.012, 0.012, 0.04, wc(cr)); for (let i = 0; i < 7; i++) f.box(s, su - w * 0.8 + (w * 1.6 * i) / 6, py + h0 + 0.012, c0[3] + 0.0055, 0.004, 0.028, 0.004, wc(cr)); });
  // platform canopy with a fretted valance
  const u0 = -Math.min(k.hu - 0.1, 0.62), u1 = Math.min(k.hu - 0.1, 0.62), v0 = p0 + 0.016, v1 = Math.min(p1 - 0.02, p0 + k.by(0.26, 0.36, 0.42)), cy = 0.196, n = k.by(3, 5, 5);
  for (let i = 0; i < n; i++) { const u = u0 + 0.03 + ((u1 - u0 - 0.06) * i) / (n - 1); f.cyl(s, u, PY, (v0 + v1) / 2 + 0.03, 0.009, cy - PY, wc(gr), 8); for (const a of [-1, 1]) bar(k, [u, cy - 0.04, (v0 + v1) / 2 + 0.03], [u + a * 0.035, cy, (v0 + v1) / 2 + 0.03], 0.004, gr, false); }
  pitchedRoof(f, u0, v0, u1, v1, cy, k.by(0.05, 0.07, 0.08), wc(slate), { kind: 'gable', overhang: 0.008, trim: wc(cr), gableWall: wc(cr) }); detail(f, () => { const m = Math.round((u1 - u0) / 0.03); for (let i = 0; i < m; i++) f.box(s, u0 + (i + 0.5) * ((u1 - u0) / m), cy - 0.018, v1 + 0.004, 0.018, 0.018, 0.004, wc(i % 2 ? gr : cr)); });
  if (on) f.box(k.e, 0, cy - 0.016, (v0 + v1) / 2, 0.2, 0.008, 0.012, C.glow, { e: 2.7 });
  // platform garden, milk churns and fence
  if (k.n > 1) platformGarden(k, [X(-0.92), p1 - 0.2, X(-0.3), p1 - 0.06], 1); if (k.n > 1) platformGarden(k, [X(0.3), p1 - 0.2, X(0.92), p1 - 0.06], 3);
  detail(f, () => { for (let i = 0; i < 3; i++) f.cyl(k.m, k.hu - 0.16 - i * 0.026, PY, p0 + 0.07, 0.01, 0.03, P.steel, 8, 0.007); });
  trees(k, [[-0.9, -0.94, 0.7], [0.3, -0.92, 0.65], [0.92, -0.9, 0.75]]);
  platformKit(k, p0, p1, pm, gr, gr, k.by(0.2, 0.42, 0.5)); finishTrainStation(lot);
}

/** Grand terminus with one immense arched window under a zinc roof, flanked by clock pavilions, and a glass train shed over the track. */
function trArch(lot: Lot): void {
  const { k, p0, p1, pm } = rails(lot, 51, rgb('#cdc4b0'));
  const { f, s, X, Y, on, wc } = k, py = k.py;
  const st = rgb('#e2d2ab'), trim = rgb('#f4ebd3'), zinc = rgb('#6f8790');
  const v1 = -0.15, v0 = Math.max(Y(-0.96), v1 - k.by(0.29, 0.62, 0.9)), hw = k.by(0.2, 0.44, 0.62), ah = k.by(0.13, 0.2, 0.26);
  // central hall: walls up to springing, then a big barrel facing the track
  f.rbox(s, -hw, v0, hw, v1, py, ah, wc(st)); vault(k, -hw - 0.012, hw + 0.012, v0 - 0.0, v1 + 0.012, py + ah, hw * 0.92, wc(zinc), wc(trim), 16);
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14), R = hw * 0.8, cy = py + ah; for (let i = 0; i < 16; i++) { const a = Math.PI - (i / 16) * Math.PI, b = Math.PI - ((i + 1) / 16) * Math.PI, q = (t: number): V3 => [Math.cos(t) * R, cy + Math.sin(t) * R * 0.93, v1 + 0.0165]; f.tri(k.g, [0, cy, v1 + 0.0165], q(b), q(a), gl, on ? 0.222 : 0); }
  f.rbox(k.g, -R, v1 + 0.001, R, v1 + 0.0165, py + 0.05, ah - 0.05, gl, { e: on ? 0.26 : 0 });
  detail(f, () => { for (let i = 1; i < 8; i++) { const a = (i / 8) * Math.PI; bar(k, [0, cy, v1 + 0.0195], [Math.cos(a) * R, cy + Math.sin(a) * R * 0.93, v1 + 0.0195], 0.0035, trim, false); } for (const q of [0.4, 0.72]) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI, b = ((i + 1) / 12) * Math.PI; bar(k, [Math.cos(a) * R * q, cy + Math.sin(a) * R * 0.93 * q, v1 + 0.0195], [Math.cos(b) * R * q, cy + Math.sin(b) * R * 0.93 * q, v1 + 0.0195], 0.003, trim, false); } for (let i = -3; i <= 3; i++) f.rbox(s, (i * R) / 3.6 - 0.003, v1 + 0.017, (i * R) / 3.6 + 0.003, v1 + 0.0205, py + 0.05, ah - 0.05, wc(trim)); });
  // clock pavilions with pyramid roofs, side wings
  for (const a of [-1, 1]) { const w = k.by(0.062, 0.1, 0.13), u = a * (hw + w + 0.014), vv = v1 - w, tt = py + ah + hw * k.by(0.62, 0.7, 0.72); tow(k, u, vv, w, py, tt, st, trim, { bands: 2, slits: 0 }); clocks(k, u, vv, w, tt - w * 0.8 - 0.014, w * 0.56); pyr(k, u, tt + 0.004, vv, w * 1.1, w * 1.7, zinc); const x0 = u + a * (w + 0.013), x1 = a * X(0.97); if (Math.abs(x1 - x0) > 0.06 && (x1 - x0) * a > 0) { const wb = blkR(k, a < 0 ? [x1, v0 + 0.02, x0, v1 - 0.02] : [x0, v0 + 0.02, x1, v1 - 0.02], 2, st, trim, { wFrac: 0.46, winH: 0.068 }); man(k, wb, k.by(0.05, 0.09, 0.11), zinc); } }
  // glazed shed over the track on slim arches
  const su = k.hu - 0.06, sv0 = v1 + 0.024, sv1 = p0 + k.by(0.2, 0.32, 0.4), sm = (sv0 + sv1) / 2, sr = (sv1 - sv0) / 2, sy = 0.2, rs = k.by(0.09, 0.14, 0.17), ns = k.by(4, 7, 10), M = 8;
  const S = (t: number, u: number, o = 0): V3 => [u, sy + Math.sin(t) * (rs + o), sm + Math.cos(t) * (sr + o)];
  for (let j = 0; j < M; j++) { const a = (j / M) * Math.PI, b = ((j + 1) / M) * Math.PI, gb = j > 1 && j < M - 2, c = gb ? dayGlassTint(rgb('#9fbfc4'), WARM_LIT, on, 0.14) : wc(zinc), bt = gb ? k.g : s, e = gb && on ? 0.2 : 0; f.quad(bt, S(a, -su), S(a, su), S(b, su), S(b, -su), c, e); f.quad(s, S(b, -su, -0.006), S(b, su, -0.006), S(a, su, -0.006), S(a, -su, -0.006), wc(rgb('#8d9a9c'))); for (let i = 0; i <= ns; i++) { const u = -su + (2 * su * i) / ns; bar(k, S(a, u, 0.002), S(b, u, 0.002), 0.005, trim, false); } }
  for (let i = 0; i <= ns; i++) { const u = -su + (2 * su * i) / ns; f.cyl(s, u, PY, sv1, 0.008, sy - PY, wc(trim), 8); }
  if (on) f.rbox(k.e, -su * 0.7, sm - 0.004, su * 0.7, sm + 0.004, sy + rs - 0.03, 0.006, C.glow, { e: 2.7 });
  platformGarden(k, [X(-0.9), p1 - 0.17, X(-0.25), p1 - 0.05], 2); platformGarden(k, [X(0.25), p1 - 0.17, X(0.9), p1 - 0.05], 6);
  platformKit(k, p0, p1, pm, C.iron, rgb('#2f5f7a'), k.by(0.22, 0.5, 0.7)); finishTrainStation(lot);
}

/** Junction station: a long timber depot with deep bracketed eaves, a big water tower and a coal stage across the track. */
function trWater(lot: Lot): void {
  const { k, p0, p1, pm } = rails(lot, 52, rgb('#b98f5e'));
  const { f, s, m, X, Y, on, wc } = k, py = k.py;
  const mus = rgb('#d9a441'), bro = rgb('#6b4128'), roof = rgb('#7f4a35');
  // water tower, coal heap and grass behind the track
  grass(k, [-1, -1, 1, -0.14 / Y(1) - 0.01]); path(k, [-0.12, -0.98, 0.02, -0.14 / Y(1) - 0.012], rgb('#b8a98a'));
  for (const [a, b, c] of [[-0.9, 0.07, 1], [-0.8, 0.13, 0.7]]) f.cyl(s, X(a), py + 0.008, -0.15 - k.t(b), k.t(0.06 * c), k.t(0.06 * c), rgb('#2e2d2f'), 9, 0.006);
  trees(k, [[-0.92, -0.92, 0.7], [-0.2, -0.9, 0.55], [0.95, -0.97, 0.5]]);
  const tr = k.by(0.09, 0.15, 0.19), tu = X(-0.56), tv = -0.17 - tr, H = k.by(0.24, 0.34, 0.4);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; f.cyl(s, tu + Math.cos(a) * tr * 0.8, py, tv + Math.sin(a) * tr * 0.8, 0.012, H, wc(bro), 6); const b = a + Math.PI / 3; bar(k, [tu + Math.cos(a) * tr * 0.8, py + 0.03, tv + Math.sin(a) * tr * 0.8], [tu + Math.cos(b) * tr * 0.8, py + H - 0.02, tv + Math.sin(b) * tr * 0.8], 0.0045, bro, false); }
  f.cyl(s, tu, py, tv, 0.02, H, wc(rgb('#8b9596')), 8); f.cyl(s, tu, py + H, tv, tr * 1.06, 0.016, wc(bro), 16); const th = k.by(0.15, 0.2, 0.24); f.cyl(s, tu, py + H + 0.016, tv, tr, th, wc(rgb('#a8623c')), 16); for (const t of [0.12, 0.4, 0.68, 0.94]) f.cyl(m, tu, py + H + 0.016 + th * t, tv, tr + 0.004, 0.007, C.iron, 16); f.cyl(s, tu, py + H + 0.016 + th, tv, tr * 1.14, tr * 0.7, wc(roof), 16, 0.006);
  bar(k, [tu, py + H - 0.02, tv + tr * 0.5], [tu, py + H - 0.05, -0.135], 0.009, C.iron); f.cyl(s, tu, py + H - 0.1, -0.135, 0.01, 0.05, C.iron, 8);
  const cb = gambrel(k, [X(0.06), Math.max(Y(-0.94), -0.66), X(0.94), -0.2], mus, bro, roof); void cb;
  // depot on the platform side with bracketed eaves and an agent's bay
  const u0 = -Math.min(k.hu - 0.1, 1.1), u1 = Math.min(k.hu - 0.1, 1.1), v0 = p0 + k.by(0.1, 0.16, 0.22), v1 = p1 - k.by(0.04, 0.14, 0.26); const b = blkR(k, [u0, v0, u1, v1], 1, mus, bro, { y: PY, floorH: 0.12, cornice: false, wFrac: 0.5, winH: 0.07 });
  const ov = k.by(0.05, 0.085, 0.11); pitchedRoof(f, u0 - 0.02, v0 - ov, u1 + 0.02, v1 + k.by(0.02, 0.06, 0.09), b.top + 0.012, k.by(0.09, 0.15, 0.2), wc(roof), { kind: 'hip', overhang: 0.008, trim: wc(bro) });
  const n = k.by(5, 8, 11); for (let i = 0; i < n; i++) { const u = u0 + 0.02 + ((u1 - u0 - 0.04) * i) / (n - 1); bar(k, [u, b.top - 0.05, v0 - 0.002], [u, b.top + 0.01, v0 - ov * 0.8], 0.005, bro, false); if (k.n > 1) bar(k, [u, b.top - 0.05, v1 + 0.002], [u, b.top + 0.01, v1 + 0.05], 0.005, bro, false); }
  f.rbox(s, -k.t(0.07), v1 + 0.002, k.t(0.07), v1 + k.by(0.012, 0.045, 0.06), PY, 0.2, wc(mus)); strip(k, 0, v1 + k.by(0.012, 0.045, 0.06), 0, 1, k.t(0.12), PY + 0.05, PY + 0.105, 3, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.26 : 0); f.gable(s, 0, PY + 0.2, v1 + k.by(0.006, 0.022, 0.03), k.t(0.15), k.t(0.12), k.t(0.06), wc(roof), false, 0.008); clockFace(f, 0, v1 + k.by(0.012, 0.045, 0.06), 0, 1, PY + 0.155, k.t(0.026), on);
  for (const a of [-1, 1]) door(k, a * (u1 * 0.5), b.v1 + k.by(0.005, 0, 0), k.by(0.02, 0.028, 0.028), 0.086, bro, { y: PY, step: false, col: rgb('#3f6a4c') });
  // semaphore, baggage cart
  const su = -k.hu + 0.09; f.cyl(m, su, PY, p0 + 0.05, 0.006, 0.26, C.iron, 6); f.rbox(s, su, p0 + 0.046, su + 0.07, p0 + 0.05, PY + 0.226, 0.016, wc(RED)); f.rbox(s, su + 0.05, p0 + 0.0455, su + 0.058, p0 + 0.0505, PY + 0.2255, 0.017, wc(C.white)); if (on) f.box(k.e, su, PY + 0.262, p0 + 0.05, 0.014, 0.014, 0.014, rgb('#8dff9a'), { e: 2.7 });
  if (!k.boarded) detail(f, () => { const u = k.hu - 0.2, v = p0 + 0.06; f.box(s, u, PY + 0.014, v, 0.06, 0.008, 0.03, wc(bro)); f.box(s, u - 0.012, PY + 0.022, v, 0.022, 0.018, 0.022, wc(rgb('#8a5a34'))); f.box(s, u + 0.014, PY + 0.022, v, 0.018, 0.012, 0.02, wc(rgb('#5a6b4a'))); for (const a of [-1, 1]) f.box(k.m, u + a * 0.02, PY, v, 0.018, 0.018, 0.034, C.iron); });
  stationPlatformDetails(k, p0, p1, pm + 100, wc(bro), wc(rgb('#3f6a4c')), 100); if (!k.boarded) { for (const a of [-1, 1]) lampPost(f, a * (k.hu - 0.05), p1 - 0.05, PY, 0.085, on); bench(f, k.by(0.18, 0.4, 0.6), v0 - 0.024, true, PY); }
  finishTrainStation(lot);
}
/** Engine shed with a gambrel roof and two track doors. */
function gambrel(k: K, q: Rect, wall: RGB, trim: RGB, roof: RGB): Bx {
  const b = blkR(k, q, 1, wall, trim, { floorH: k.by(0.13, 0.16, 0.18), cornice: false, wFrac: 0.5, winH: 0.06, blind: [1] });
  gambrelRoof(k.f, b.u0, b.v0, b.u1, b.v1, b.top, k.by(0.12, 0.2, 0.25), k.wc(roof), k.wc(wall), 0.016);
  k.f.face(k.s, b.u1, b.vm, 1, 0, -b.d * 0.24, b.d * 0.24, b.y + 0.004, b.top - 0.012, k.wc(trim), 0, 0.0095);
  k.f.face(k.s, b.u1, b.vm, 1, 0, -b.d * 0.2, b.d * 0.2, b.y + 0.004, b.top - 0.022, k.wc(rgb('#33302c')), 0, 0.0125);
  return b;
}

/** Suburban station of plain brick geometry: a tall glazed drum ticket hall with a flat concrete lid, long low wings and platform shelters. */
function trDrum(lot: Lot): void {
  const { k, p0, p1, pm } = rails(lot, 53, rgb('#c2bcae'));
  const { f, s, X, Y, on, wc } = k, py = k.py;
  const br = rgb('#a9613f'), con = rgb('#e9e2cf'), blue = rgb('#2d5c9a'), red = rgb('#cc3b30');
  const R = k.by(0.145, 0.3, 0.42), cv = -0.17 - R, H = k.by(0.34, 0.44, 0.52);
  const wv0 = Math.max(Y(-0.94), cv - R * 0.6), w = box(k, [-0.96, wv0 / Y(1), 0.96, -0.175 / Y(1)], py, 0.14, br); f.rbox(s, w.u0 - 0.014, w.v0 - 0.014, w.u1 + 0.014, w.v1 + 0.014, w.top, 0.02, wc(con), { top: wc(C.gravel) }); for (const a of [-1, 1]) strip(k, a * (w.w / 4 + R * 0.5), w.v1, 0, 1, w.w / 2 - R - 0.06, py + 0.08, py + 0.118, k.by(3, 6, 8), dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.22 : 0); strip(k, w.u1, w.vm, 1, 0, w.d - 0.04, py + 0.08, py + 0.118, k.by(3, 5, 7), dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.22 : 0);
  // drum with a tall clerestory behind brick piers
  f.cyl(s, 0, py, cv, R, H, wc(br), 24); const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14); for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * Math.PI * 2, ap = R * Math.cos(Math.PI / 24), hw = R * Math.sin(Math.PI / 24) * 0.62; for (let j = 0; j < 3; j++) f.face(k.g, Math.cos(a) * ap, cv + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -hw, hw, py + 0.18 + ((H - 0.22) * j) / 3, py + 0.18 + ((H - 0.22) * (j + 0.88)) / 3, gl, on ? 0.27 : 0, 0.004); }
  f.cyl(s, 0, py + H, cv, R * 1.1, 0.03, wc(con), 24); f.cyl(s, 0, py + H + 0.03, cv, R * 0.5, 0.022, wc(con), 16); f.cyl(k.g, 0, py + H + 0.052, cv, R * 0.44, 0.012, gl, 16, R * 0.36, undefined, on ? 0.24 : 0);
  if (on) f.cyl(k.e, 0, py + H - 0.008, cv, R * 1.02, 0.007, C.glow, 24, R * 1.02, undefined, 2.6);
  // slab tower with a plain round disc sign
  const tu = X(0.62), tv = w.vm, th = k.by(0.4, 0.54, 0.66); f.rbox(s, tu - 0.02, tv - k.t(0.05), tu + 0.02, tv + k.t(0.05), w.top + 0.02, th - 0.16, wc(br), { top: wc(con) }); f.rbox(s, tu - k.t(0.05), tv + k.t(0.05) + 0.001, tu + k.t(0.05), tv + k.t(0.05) + 0.012, w.top + 0.02 + th - 0.16 - k.t(0.11), k.t(0.1), wc(con)); clockFace(f, tu, tv + k.t(0.05) + 0.012, 0, 1, w.top + 0.02 + th - 0.16 - k.t(0.06), k.t(0.038), on);
  // cantilever platform shelters: curved concrete with a glazed back
  const n = k.by(1, 2, 3), L = (2 * k.hu - 0.2) / n; for (let i = 0; i < n; i++) { const u0 = -k.hu + 0.1 + i * L + 0.02, u1 = u0 + L - 0.04, sv = p0 + k.by(0.15, 0.22, 0.26); f.rbox(s, u0 + 0.03, sv, u1 - 0.03, sv + 0.02, PY, 0.12, wc(br)); wave(k, [u0, p0 + 0.03, u1, sv + 0.08], PY + 0.12, (t) => 0.014 + 0.03 * (2 * t - 1) ** 2, 8, wc(con), wc(con), { alongV: true, th: 0.014 }); f.rbox(s, u0 + 0.04, sv - 0.004, u1 - 0.04, sv - 0.0005, PY + 0.074, 0.02, wc(blue)); if (on) f.rbox(k.e, u0 + 0.06, sv - 0.008, u1 - 0.06, sv - 0.0045, PY + 0.08, 0.008, C.glow, { e: 2.6 }); f.rbox(s, u0 + 0.05, sv - 0.03, u1 - 0.05, sv - 0.0045, PY + 0.018, 0.008, wc(rgb('#a8794a'))); }
  if (k.n > 1) { platformGarden(k, [X(-0.92), p1 - 0.17, X(0.0), p1 - 0.05], 4); f.cyl(s, X(0.5), PY, p1 - 0.12, 0.05, 0.05, wc(red), 12); f.cyl(s, X(0.5), PY + 0.05, p1 - 0.12, 0.056, 0.012, wc(con), 12); }
  door(k, X(-0.7), w.v1, 0.03, 0.09, con, { step: false }); platformKit(k, p0, p1, pm + k.by(0.08, 0.1, 0.1), C.iron, blue, k.by(0.2, 0.44, 0.7)); finishTrainStation(lot);
}

/** Interchange with its concourse on a bridge: a glazed tube straight across the track on two stair towers, with escalators down to the platform. */
function trBridge(lot: Lot): void {
  const { k, p0, p1, pm } = rails(lot, 54, rgb('#bfc2bf'));
  const { f, s, X, Y, on, wc } = k, py = k.py;
  const wh = rgb('#e9ecea'), gn = rgb('#2f8f7a'), or = rgb('#ef8a2f');
  const bw = k.by(0.17, 0.27, 0.36), y0 = 0.27, bh = k.by(0.1, 0.13, 0.15), v0 = Y(-0.94), v1 = Math.min(p1 - 0.03, p0 + k.by(0.24, 0.62, 0.95)), bu = X(-0.24);
  const g = gbox(k, [bu - bw, v0, bu + bw, v1], y0, bh, 1, wh, { lot: false, warm: true, base: C.teal, e: 0.225, pitch: k.by(0.07, 0.1, 0.12) }); f.rbox(s, g.u0 - 0.01, g.v0 - 0.006, g.u1 + 0.01, g.v1 + 0.01, y0 - 0.022, 0.0215, wc(gn));
  vault(k, g.u0 - 0.014, g.u1 + 0.014, g.v0 - 0.006, g.v1 + 0.02, g.top, bw * 0.5, wc(rgb('#cfd6d4')), wc(gn), 12);
  detail(f, () => { const n = k.by(3, 6, 8); for (let i = 0; i <= n; i++) { const v = g.v0 + 0.01 + ((g.d - 0.02) * i) / n; for (let j = 0; j < 12; j++) { const a = (j / 12) * Math.PI, b = ((j + 1) / 12) * Math.PI, R = bw + 0.015; bar(k, [bu + Math.cos(a) * R, g.top + Math.sin(a) * (bw * 0.5 + 0.002), v], [bu + Math.cos(b) * R, g.top + Math.sin(b) * (bw * 0.5 + 0.002), v], 0.004, gn, false); } } });
  // stair and lift towers either side of the track
  const tw = k.by(0.07, 0.1, 0.13); for (const [v, b] of [[-0.16 - tw, py], [Math.min(p0 + tw + 0.06, v1 - tw), PY]] as const) { const t = gbox(k, [g.u1 + 0.012, v - tw, g.u1 + 0.012 + tw * 2, v + tw], b, y0 + bh + k.by(0.1, 0.16, 0.2) - b, 4, gn, { lot: false, warm: true, e: 0.225, pitch: 0.07 }); f.rbox(s, t.u0 - 0.008, t.v0 - 0.008, t.u1 + 0.008, t.v1 + 0.008, t.top, 0.016, wc(or)); }
  // piers holding the bridge
  for (const v of [v0 + 0.03, -0.165, p0 + 0.05, v1 - 0.03]) for (const a of [-1, 1]) f.box(s, bu + a * bw * 0.7, v < 0 ? py : PY, v, 0.03, y0 - 0.0225 - (v < 0 ? py : PY), 0.03, wc(wh));
  // long escalator box to the platform
  const e0 = g.u0 - 0.002, eL = Math.min(k.by(0.12, 0.42, 0.6), e0 + k.hu - 0.07), ev = Math.min(p0 + k.by(0.1, 0.3, 0.44), v1 - 0.06), ew = k.by(0.026, 0.04, 0.05); if (eL > 0.08) { const A: V3[] = [[e0, y0 - 0.02, ev + ew], [e0 - eL, PY + 0.002, ev + ew]], q = (p: V3, dy: number, v: number): V3 => [p[0], p[1] + dy, v]; const hh = 0.08, a = A[0], b = A[1], F0 = ev + ew, B0 = ev - ew; f.quad(s, q(b, 0, F0), q(a, 0, F0), q(a, hh, F0), q(b, hh * 0.6, F0), wc(wh)); f.quad(s, q(a, 0, B0), q(b, 0, B0), q(b, hh * 0.6, B0), q(a, hh, B0), wc(wh)); f.quad(s, q(b, hh * 0.6, F0), q(a, hh, F0), q(a, hh, B0), q(b, hh * 0.6, B0), wc(or)); f.quad(s, q(b, 0, B0), q(b, 0, F0), q(b, hh * 0.6, F0), q(b, hh * 0.6, B0), wc(C.iron)); f.quad(s, q(a, 0, B0), q(a, 0, F0), q(b, 0, F0), q(b, 0, B0), wc(shade(wh, 0.7))); }
  // bus plaza hall behind, low shelter on the platform
  const hb = blkR(k, [Math.max(g.u1 + 0.014 + tw * 2 + 0.03, X(0.3)), Math.max(Y(-0.94), -0.17 - k.by(0.27, 0.6, 0.9)), X(0.97), -0.17], 2, wh, gn, { wFrac: 0.78, winH: 0.055, cornice: false }); flt(k, hb, C.sedum);
  const s0 = g.u1 + 0.012 + tw * 2 + 0.03, s1 = k.hu - 0.07, sv = p0 + k.by(0.12, 0.2, 0.26); if (s1 - s0 > 0.12) { wave(k, [s0, p0 + 0.02, s1, sv + 0.09], PY + 0.13, (t) => 0.012 + 0.05 * t, 1, wc(gn), wc(wh), { alongV: true, th: 0.012 }); const m = k.by(2, 3, 5); for (let i = 0; i < m; i++) f.cyl(s, s0 + 0.03 + ((s1 - s0 - 0.06) * i) / (m - 1), PY, sv, 0.009, 0.155, wc(wh), 8); }
  if (on) { f.rbox(k.e, g.u0 - 0.014, g.v0 + 0.02, g.u0 - 0.0105, g.v1 - 0.02, y0 - 0.016, 0.008, rgb('#8fffd8'), { e: 2.6 }); f.rbox(k.e, g.u1 + 0.0105, -0.12, g.u1 + 0.014, 0.12, y0 - 0.016, 0.008, rgb('#8fffd8'), { e: 2.6 }); }
  const fz = v1 + 0.02, sg = k.t(0.05); f.face(s, bu, fz, 0, 1, -sg * 1.5, sg * 1.5, g.top + 0.006, g.top + 0.006 + sg * 0.8, wc(wh), 0, 0.004); clockFace(f, bu, fz + 0.005, 0, 1, g.top + 0.006 + sg * 0.4, sg * 0.36, on);
  if (k.n > 1) platformGarden(k, [X(0.1), p1 - 0.17, X(0.92), p1 - 0.05], 2); platformKit(k, p0, p1, k.n === 1 ? pm : p1 - 0.24, C.iron, gn, k.by(0.32, 0.6, 0.9)); finishTrainStation(lot);
}

/** Timber canopy station: branching glulam trees carry one great wavy wooden roof over track and platform, with round skylights. */
function trTimber(lot: Lot): void {
  const { k, p0, p1, pm } = rails(lot, 55, rgb('#d3cbb8'));
  const { f, s, X, Y, on, wc } = k, py = k.py;
  const tim = rgb('#c98f4f'), dk = rgb('#a06a35'), wh = rgb('#efece2');
  // glazed hall and green mound behind the track
  const v0 = Math.max(Y(-0.94), -0.17 - k.by(0.26, 0.56, 0.8)), g = gbox(k, [X(-0.8), v0, X(0.66), -0.17], py, k.by(0.15, 0.17, 0.18), 1, wh, { lot: false, warm: true, e: 0.226, pitch: k.by(0.07, 0.1, 0.12) }); f.rbox(s, g.u0, g.v0, g.u0 + g.w * 0.26, g.v1 - 0.03, g.top + 0.001, 0.05, wc(tim)); door(k, g.um, g.v1, 0.04, 0.09, tim, { step: false }); if (v0 - Y(-0.94) > 0.06) grass(k, [-0.98, -0.98, 0.98, (v0 - 0.02) / Y(1)]);
  // roof: double wave over everything from the hall to the platform front
  const q: Rect = [-k.hu + 0.035, g.v0 + k.by(0.03, 0.08, 0.1), k.hu - 0.035, k.by(0.2, 0.27, 0.32)], yb = k.by(0.24, 0.29, 0.32), amp = k.by(0.035, 0.06, 0.075), NU = k.by(10, 16, 22), NV = k.by(6, 10, 14);
  const h = (a: number, b: number): number => yb + amp * (0.95 + Math.sin(a * Math.PI * k.by(2, 3, 4) + 0.6) * 0.7 + Math.cos(b * Math.PI * 2) * 0.5) + b * 0.02;
  const V = (i: number, j: number, o = 0): V3 => [q[0] + ((q[2] - q[0]) * i) / NU, h(i / NU, j / NV) + o, q[1] + ((q[3] - q[1]) * j) / NV];
  const sky = (i: number, j: number): boolean => i % 4 === 2 && j % 3 === 1;
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const gls = sky(i, j), c = gls ? dayGlassTint(C.glass, WARM_LIT, on, 0.14) : wc(shade(tim, 0.95 + 0.07 * ((i + j) % 2))), b = gls ? k.g : s, e = gls && on ? 0.24 : 0; f.tri(b, V(i, j + 1), V(i + 1, j + 1), V(i + 1, j), c, e); f.tri(b, V(i, j + 1), V(i + 1, j), V(i, j), c, e); f.tri(s, V(i + 1, j + 1, -0.016), V(i, j + 1, -0.016), V(i + 1, j, -0.016), wc(dk)); f.tri(s, V(i + 1, j, -0.016), V(i, j + 1, -0.016), V(i, j, -0.016), wc(dk)); }
  for (let i = 0; i < NU; i++) { f.quad(s, V(i, NV, -0.0165), V(i + 1, NV, -0.0165), V(i + 1, NV, 0.004), V(i, NV, 0.004), wc(wh)); f.quad(s, V(i + 1, 0, -0.0165), V(i, 0, -0.0165), V(i, 0, 0.004), V(i + 1, 0, 0.004), wc(wh)); } for (let j = 0; j < NV; j++) { f.quad(s, V(NU, j + 1, -0.0165), V(NU, j, -0.0165), V(NU, j, 0.004), V(NU, j + 1, 0.004), wc(wh)); f.quad(s, V(0, j, -0.0165), V(0, j + 1, -0.0165), V(0, j + 1, 0.004), V(0, j, 0.004), wc(wh)); }
  // timber trees along the platform
  const n = k.by(2, 3, 4), tv = k.by(p0 + 0.03, p0 + 0.065, p0 + 0.09); const row = (v: number, yb0: number): void => { for (let i = 0; i < n; i++) { const u = q[0] + ((q[2] - q[0]) * (i + 0.5)) / n, hy = yb0 + (yb - yb0) * 0.42; f.cyl(s, u, yb0, v, k.t(0.017), hy - yb0, wc(tim), 8, k.t(0.013)); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const tu = u + a * k.t(0.085), tz = v + b * k.t(0.055), ty = h((tu - q[0]) / (q[2] - q[0]), (tz - q[1]) / (q[3] - q[1])) - 0.012; bar(k, [u, hy - 0.006, v], [tu, ty, tz], k.t(0.008), tim, false); } if (on) f.cyl(k.e, u, hy - 0.03, v, k.t(0.019), 0.01, C.glow, 8, k.t(0.019), undefined, 2.7); } }; row(tv, PY); if (k.n > 1) row(-0.145 - 0.0, py);
  // lamps along the front eave, and the station clock on its own post in the open
  if (on) { const m = k.by(6, 10, 14); for (let i = 0; i < m; i++) { const a = (i + 0.5) / m; f.box(k.e, q[0] + (q[2] - q[0]) * a, h(a, 1) - 0.042, q[3] - 0.004, 0.05, 0.024, 0.018, C.glow, { e: 2.7 }); } }
  { const u = X(-0.3), v = k.by(0.34, 0.56, 0.8), th = k.by(0.16, 0.2, 0.23), w = k.t(0.042); f.box(s, u, PY, v, w * 1.5, 0.014, w * 1.1, wc(C.stone)); f.box(s, u, PY + 0.014, v, 0.018, th, 0.018, wc(dk)); f.box(s, u, PY + th, v, w * 2, w * 2, 0.03, wc(rgb('#2f7a5d'))); clockFace(f, u, v + 0.015, 0, 1, PY + th + w, w * 0.8, on); clockFace(f, u, v - 0.015, 0, -1, PY + th + w, w * 0.8, on); f.box(s, u, PY + th * 0.62, v, w * 2, 0.026, 0.024, wc(wh)); }
  platformGarden(k, [X(-0.9), p1 - 0.13, X(-0.15), p1 - 0.03], 3); platformGarden(k, [X(0.15), p1 - 0.13, X(0.9), p1 - 0.03], 8);
  stationPlatformDetails(k, p0, p1, pm, wc(dk), wc(rgb('#4d7f5a')), k.by(0.24, 0.5, 0.8)); if (!k.boarded) { bench(f, k.by(0.24, 0.5, 0.8), pm, true, PY); if (k.n > 1) bench(f, -0.5, pm, true, PY); }
  finishTrainStation(lot);
}

export const CIVIC_TOWN2_CATALOG: readonly CivicStyleEntry[] = [
  entry('courthouse', 'ct2_moot_hall', 'Moot Hall on Arches', 'Tudor Market Hall', ctMoot, 2),
  entry('courthouse', 'ct2_county_dome', 'County Courthouse with Clock Dome', 'American Courthouse Square', ctCounty, 2),
  entry('courthouse', 'ct2_justice_tower', 'High-Rise Justice Centre', 'Late Modern Slab', ctHighRise, 4),
  entry('courthouse', 'ct2_cone_courts', 'Cone Courtroom Law Courts', 'Contemporary Timber and Glass', ctCones, 5),
  entry('courthouse', 'ct2_palladian', 'Assize Court with Curved Colonnades', 'Palladian', ctPalladian, 2),
  entry('courthouse', 'ct2_supreme', 'Supreme Court on a Plinth', 'Monumental Neoclassical', ctSupreme, 3),
  entry('courthouse', 'ct2_prairie', 'Prairie Courthouse', 'Prairie School', ctPrairie, 3),
  entry('courthouse', 'ct2_queen_anne', 'Red-Brick Magistrates\' Court', 'Queen Anne Revival', ctQueenAnne, 2),
  entry('post_office', 'po2_coaching_inn', 'Coaching Inn Mail Office', 'Galleried Timber Inn', poCoach, 2),
  entry('post_office', 'po2_telegraph', 'Telegraph Tower Post Office', 'Victorian Brick and Lattice', poTelegraph, 2),
  entry('post_office', 'po2_airmail', 'Airmail Office with Roof Beacon', 'Streamline Moderne', poAirmail, 3),
  entry('post_office', 'po2_venetian', 'Venetian Post Palace', 'Venetian Gothic Revival', poVenetian, 2),
  entry('post_office', 'po2_shell_vaults', 'Mail Sorting Hall with Van Yard', 'Concrete Shell Vaults', poShells, 3),
  entry('post_office', 'po2_pillar_box', 'Giant Letter Box Post Office', 'Playful Postmodern', poPillar, 4),
  entry('post_office', 'po2_drone_tower', 'Drone Mail Tower', 'Near-Future Landing Trays', poDrone, 5),
  entry('post_office', 'po2_envelope', 'Open Envelope Post Office', 'Pop Architecture', poEnvelope, 4),
  entry('fire_station', 'fi2_bucket_brigade', 'Bucket Brigade House', 'Limewashed Village Shed', fiBucket, 1),
  entry('fire_station', 'fi2_fireboat', 'Fireboat Station', 'Brick Boathouse', fiBoat, 2),
  entry('fire_station', 'fi2_round_house', 'Round Engine House', 'Victorian Brick Rotunda', fiRound, 2),
  entry('fire_station', 'fi2_crew_flats', 'Fire Station with Crew Flats', 'Arts and Crafts Tenement', fiFlats, 2),
  entry('fire_station', 'fi2_drill_tower', 'Fire Station with Drill Tower', 'Mid-Century Concrete Frame', fiDrill, 3),
  entry('fire_station', 'fi2_forest_lookout', 'Forest Fire Station with Lookout', 'Park Rustic Log', fiWildland, 3),
  entry('fire_station', 'fi2_red_wedge', 'Red Wedge Fire Station', 'Deconstructivist', fiWedge, 5),
  entry('police_station', 'pl2_traffic_tower', 'Traffic Control Police Station', 'Late Modern Control Tower', plTraffic, 4),
  entry('police_station', 'pl2_pavilion', 'Neighbourhood Police Pavilion', 'Glass Pavilion with Pyramid Roof', plPavilion, 4),
  entry('police_station', 'pl2_river', 'River Police Boathouse', 'Weatherboard Boathouse', plRiver, 2),
  entry('police_station', 'pl2_lock_up', 'Round Tower Lock-Up', 'Village Stone Lock-Up', plLockUp, 2),
  entry('police_station', 'pl2_highway', 'Highway Patrol Station', 'Googie Roadside', plHighway, 3),
  entry('police_station', 'pl2_kennels', 'Police Dog Unit Station', 'Brick Station with Kennels', plKennels, 3),
  entry('police_station', 'pl2_frame', 'Open Frame Police Headquarters', 'Contemporary Glass Frame', plFrame, 5),
  entry('hospital', 'ho2_cottage', 'Village Cottage Hospital', 'Arts and Crafts Cottage', hoCottage, 1),
  entry('hospital', 'ho2_infirmary', 'Turreted Infirmary with Winter Garden', 'Victorian Gothic', hoInfirmary, 2),
  entry('hospital', 'ho2_cross_plan', 'Cross-Plan Hospital', 'Interwar Functionalist', hoCross, 3),
  entry('hospital', 'ho2_crescent', 'Crescent Hospital', 'Curved Slab Modern', hoCrescent, 4),
  entry('hospital', 'ho2_clover_tower', 'Cloverleaf Ward Tower Hospital', 'Sculptural Concrete', hoClover, 4),
  entry('hospital', 'ho2_garden_terraces', 'Garden Terrace Hospital', 'Biophilic Mass Timber', hoTerraces, 5),
  entry('train_station', 'tr2_signal_box', 'Signal Box Halt', 'Victorian Country Halt', trHalt, 2),
  entry('train_station', 'tr2_grand_arch', 'Grand Arch Station', 'Belle Epoque Terminus', trArch, 2),
  entry('train_station', 'tr2_water_tower', 'Water Tower Junction Station', 'Railroad Stick Style Depot', trWater, 2),
  entry('train_station', 'tr2_brick_drum', 'Brick Drum Station', 'Interwar Brick Modern', trDrum, 3),
  entry('train_station', 'tr2_bridge', 'Bridge Concourse Interchange', 'High-Tech Bridge', trBridge, 4),
  entry('train_station', 'tr2_timber_canopy', 'Timber Canopy Station', 'Free-Form Mass Timber', trTimber, 5),
];
