/**
 * 35 real-world civic & cultural landmarks (700-design catalog wave, builder 20). Registered via this file's
 * GLOBAL_CIVIC_DESIGNS array. Each builder has a comment above it with the verified facts it was modelled on and the
 * details that could not be verified.
 *
 * Window glass stays below e = 0.9 and nothing glows on dark, abandoned, damaged or scorched lots. Per-lot and per-pane
 * rolls use salts 3950-3999 only. Stacked faces are at least 0.002 apart.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { archFace } from '../heroKit.ts';
import {
  Frame,
  Lot,
  P,
  RGB,
  V3,
  bench,
  clockFace,
  detail,
  farOnly,
  flagPole,
  groundPlaza,
  hash01,
  lampPost,
  mansard,
  mix,
  pad,
  pitchedRoof,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
} from '../kit.ts';
import type { BlockStyle } from '../kit.ts';
import { COOL_LIT, dayGlassTint, emitCurtainRingStack, emitLoft, emitStrut, rectRing, regularRing } from '../world/shared.ts';
import type { Pt2 } from '../world/shared.ts';
import { perfOn } from '../../perf/perfFlags.ts';
import { FLOOD_CROWN_E, FLOOD_WASH_E, floodWash, floodlights } from '../landmarks.ts';
import type { RealWorldDesign } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */
interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  /** Height scale: 1 on a single tile, taller on big lots. */
  ys: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned, damaged or scorched. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const f = lot.f;
  return {
    lot,
    f,
    s: f.b.s,
    e: f.b.e,
    g: f.b.g,
    m: f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    ys: 1 + 0.38 * Math.max(0, Math.min(lot.hu, lot.hv) - 0.5),
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 37,
  };
}

const GLASS = rgb('#4a6074');
const GLOW = rgb('#ffe0aa');
const LAMP = rgb('#ffe7b0');
const IRON = rgb('#3d434a');
const STEEL = rgb('#aab2ba');
const WHITE = rgb('#f1eee6');
const ROAD_YELLOW = rgb('#d8ac2e');
const CHALK = rgb('#ece8da');
const PATROL_BLUE = rgb('#27487f');

/** Window quad: lit panes glow softly (e 0.34..0.68), dead lots get boards. */
function glaze(c: Ctx, a: V3, b: V3, cc: V3, d: V3, key: number, day: RGB = GLASS): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 3950);
  if (c.boarded) c.f.quad(c.s, a, b, cc, d, c.wc(shade(P.wood, 0.7 + h * 0.3)));
  else if (c.lit > 0 && h < c.lit * 0.8) c.f.quad(c.e, a, b, cc, d, mix(day, GLOW, 0.1), 0.34 + 0.34 * hash01(c.seed + key, key % 53, 3951));
  else c.f.quad(c.s, a, b, cc, d, day);
}

function tglaze(c: Ctx, a: V3, b: V3, cc: V3, key: number, day: RGB = GLASS): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 3950);
  if (c.boarded) c.f.tri(c.s, a, b, cc, c.wc(shade(P.wood, 0.7 + h * 0.3)));
  else if (c.lit > 0 && h < c.lit * 0.8) c.f.tri(c.e, a, b, cc, mix(day, GLOW, 0.1), 0.34 + 0.34 * hash01(c.seed + key, key % 53, 3951));
  else c.f.tri(c.s, a, b, cc, day);
}

/** Point on the wall plane through (cu, cv) with outward normal (nu, nv): tangent t, height y, `off` proud. */
function wp(cu: number, cv: number, nu: number, nv: number, t: number, y: number, off: number): V3 {
  return [cu + nu * off + nv * t, y, cv + nv * off - nu * t];
}

function pane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS): void {
  glaze(c, wp(cu, cv, nu, nv, t0, y0, off), wp(cu, cv, nu, nv, t1, y0, off), wp(cu, cv, nu, nv, t1, y1, off), wp(cu, cv, nu, nv, t0, y1, off), key, day);
}

/** Round-headed window on a wall plane. */
function archPane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 3950);
  if (c.boarded) archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, c.wc(shade(P.wood, 0.7 + h * 0.3)), 0, off, 4);
  else if (c.lit > 0 && h < c.lit * 0.8) archFace(c.f, c.e, cu, cv, nu, nv, t, hw, y0, y1, mix(day, GLOW, 0.12), 0.34 + 0.32 * h, off, 4);
  else archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, day, 0, off, 4);
}

/** Pointed (Gothic) window: a rectangle with a triangular head. */
function pointPane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS): void {
  const yh = Math.max(y0 + (y1 - y0) * 0.5, y1 - hw * 1.7);
  pane(c, cu, cv, nu, nv, t - hw, t + hw, y0, yh, key, off, day);
  tglaze(c, wp(cu, cv, nu, nv, t - hw, yh, off), wp(cu, cv, nu, nv, t + hw, yh, off), wp(cu, cv, nu, nv, t, y1, off), key, day);
}

interface Side {
  d: number;
  nu: number;
  nv: number;
  cu: number;
  cv: number;
  w: number;
}

/** The four wall planes of a rect: 0 front (+v), 1 right (+u), 2 back, 3 left. */
function sidesOf(u0: number, v0: number, u1: number, v1: number): Side[] {
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  return [
    { d: 0, nu: 0, nv: 1, cu: um, cv: v1, w: u1 - u0 },
    { d: 1, nu: 1, nv: 0, cu: u1, cv: vm, w: v1 - v0 },
    { d: 2, nu: 0, nv: -1, cu: um, cv: v0, w: u1 - u0 },
    { d: 3, nu: -1, nv: 0, cu: u0, cv: vm, w: v1 - v0 },
  ];
}

interface RowOpts {
  key: number;
  pitch?: number;
  wFrac?: number;
  kind?: 'rect' | 'arch' | 'point';
  sides?: number[];
  day?: RGB;
  /** Skip bays whose centre is within this distance of the front centre. */
  gap?: number;
  maxBays?: number;
}

/** A row of windows round a rect. */
function windowRow(c: Ctx, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, o: RowOpts): void {
  for (const side of sidesOf(u0, v0, u1, v1)) {
    if (o.sides && !o.sides.includes(side.d)) continue;
    const { cu, cv, nu, nv, w, d } = side;
    const n = Math.max(1, Math.min(o.maxBays ?? 14, Math.round(w / (o.pitch ?? 0.1))));
    const bw = w / n;
    const hw = (bw * (o.wFrac ?? 0.5)) / 2;
    for (let i = 0; i < n; i++) {
      const t = -w / 2 + (i + 0.5) * bw;
      if (o.gap && d === 0 && Math.abs(t) < o.gap) continue;
      const key = o.key + d * 31 + i;
      if (o.kind === 'arch') archPane(c, cu, cv, nu, nv, t, hw, y0, y1, key, 0.004, o.day);
      else if (o.kind === 'point') pointPane(c, cu, cv, nu, nv, t, hw, y0, y1, key, 0.004, o.day);
      else pane(c, cu, cv, nu, nv, t - hw, t + hw, y0, y1, key, 0.004, o.day);
    }
  }
}

/** Windows on a wall plane running between two local points (for curved or angled walls). */
function paneBetween(c: Ctx, ua: number, va: number, ub: number, vb: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS): void {
  const dx = ub - ua, dz = vb - va;
  const len = Math.hypot(dx, dz) || 1;
  // outward for the clockwise (decreasing-theta) rings this file uses: the quad below winds to face (-dz, dx)
  const nu = -dz / len, nv = dx / len;
  glaze(c, [ua + nu * off, y0, va + nv * off], [ub + nu * off, y0, vb + nv * off], [ub + nu * off, y1, vb + nv * off], [ua + nu * off, y1, va + nv * off], key, day);
}

/** Quad (or triangle) wound so that it faces along `n`; slivers are dropped. */
function quadN(c: Ctx, bat: GeoBatch, a: V3, b: V3, cc: V3, d: V3, n: V3, col: RGB, e = 0): void {
  triN(c, bat, a, b, cc, n, col, e);
  triN(c, bat, a, cc, d, n, col, e);
}

function triN(c: Ctx, bat: GeoBatch, a: V3, b: V3, cc: V3, n: V3, col: RGB, e = 0): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  if (Math.hypot(x, y, z) < 4e-7) return;
  if (x * n[0] + y * n[1] + z * n[2] >= 0) c.f.tri(bat, a, b, cc, col, e);
  else c.f.tri(bat, a, cc, b, col, e);
}

/** Surface of revolution about the vertical axis through (u, v): `pts` are [y, radius] from the bottom up. */
function lathe(c: Ctx, bat: GeoBatch, u: number, v: number, pts: [number, number][], seg: number, col: (i: number, j: number) => RGB, e = 0): void {
  for (let j = 0; j < pts.length - 1; j++) {
    const [ya, ra] = pts[j], [yb, rb] = pts[j + 1];
    const dy = yb - ya, dr = rb - ra;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const n: V3 = [Math.cos(am) * dy, -dr, Math.sin(am) * dy];
      const p = (r: number, a: number, y: number): V3 => [u + Math.cos(a) * r, y, v + Math.sin(a) * r];
      if (ra < 1e-4) triN(c, bat, p(0, a0, ya), p(rb, a0, yb), p(rb, a1, yb), n, col(i, j), e);
      else if (rb < 1e-4) triN(c, bat, p(ra, a0, ya), p(ra, a1, ya), p(0, a0, yb), n, col(i, j), e);
      else quadN(c, bat, p(ra, a0, ya), p(ra, a1, ya), p(rb, a1, yb), p(rb, a0, yb), n, col(i, j), e);
    }
  }
}

/** Onion dome with optional twisted two-colour gores. */
function bulb(c: Ctx, u: number, y: number, v: number, r: number, h: number, colA: RGB, colB: RGB = colA, seg = 10, twist = 0): void {
  const prof: [number, number][] = [[0, 0.55], [0.14, 0.98], [0.32, 1], [0.5, 0.74], [0.7, 0.36], [0.88, 0.12], [1, 0]];
  const pts = prof.map(([t, k]): [number, number] => [y + h * t, r * k]);
  lathe(c, c.s, u, v, pts, seg, (i, j) => ((i + (twist ? j : 0)) % 2 ? colB : colA));
  c.f.cyl(c.m, u, y + h - 0.002, v, 0.0045, 0.03, P.gold, 4, 0.002);
}

function cone(c: Ctx, u: number, y: number, v: number, r: number, h: number, col: RGB, seg = 8, bat: GeoBatch = c.s): void {
  c.f.cyl(bat, u, y, v, r, h, col, seg, 0);
}

/** Ground floodlights on the plaza of a town hall: only on a powered, undamaged lot, and only with the night wash on. */
function hallFloodlights(c: Ctx, deck: number, count: number): void {
  if (c.lit > 0 && perfOn('floodWash')) floodlights(c.lot, c.f, c.hu, c.hv, deck, count);
}

/** Small lantern: glows on powered lots, dull glass otherwise. */
function lantern(c: Ctx, u: number, y: number, v: number, sz = 0.016, e = 2.7): void {
  if (c.lit > 0) c.f.box(c.e, u, y, v, sz, sz * 1.3, sz, LAMP, { e });
  else c.f.box(c.s, u, y, v, sz, sz * 1.3, sz, rgb('#7d8288'));
}

/** Broad flight of steps rising to a platform edge at v = `back`, running out to v = `front`. */
function steps(c: Ctx, halfW: number, back: number, front: number, y: number, rise: number, n: number, col: RGB, uc = 0): void {
  for (let i = 0; i < n; i++) {
    const v0 = back + i * 0.0022;
    const v1 = front - ((front - back) * i) / n;
    if (v1 > v0 + 0.004) c.f.rbox(c.s, uc - halfW + i * 0.003, v0, uc + halfW - i * 0.003, v1, y, (rise * (i + 1)) / (n + 0.25), shade(col, 0.9 + (0.1 * i) / n));
  }
}

/** A row of columns along u at depth v. */
function colonnade(c: Ctx, u0: number, u1: number, v: number, y: number, h: number, n: number, r: number, col: RGB, capped = true): void {
  for (let i = 0; i < n; i++) {
    const u = u0 + ((i + 0.5) / n) * (u1 - u0);
    c.f.cyl(c.s, u, y, v, r, h, col, 6);
    if (capped) c.f.box(c.s, u, y + h, v, r * 2.7, 0.008, r * 2.7, shade(col, 1.05));
  }
}

/** Battlement teeth round a rect (near-only detail). */
function crenels(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, sz = 0.014): void {
  detail(c.f, () => {
    for (const side of sidesOf(u0, v0, u1, v1)) {
      const n = Math.max(2, Math.floor(side.w / (sz * 2.4)));
      for (let i = 0; i < n; i++) {
        const t = -side.w / 2 + ((i + 0.5) / n) * side.w;
        const inset = sz * 0.5;
        c.f.box(c.s, side.cu + side.nv * t - side.nu * inset, y, side.cv - side.nu * t - side.nv * inset, sz, sz * 1.1, sz, col);
      }
    }
  });
}

function block(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, wall: RGB, trim: RGB, roof: RGB, o: Partial<BlockStyle> = {}): number {
  return windowedBlock(
    c.f, u0, v0, u1, v1, y, floors,
    { wall: c.wc(wall), trim: c.wc(trim), roof: c.wc(roof), lit: c.lit, boarded: c.boarded, parapet: false, clutter: false, entrance: false, cornice: true, bayW: 0.1, wFrac: 0.5, ...o },
    c.seed + Math.round(u0 * 31 + v0 * 17)
  );
}

function plaza(c: Ctx, col: RGB, curb: RGB = P.limestone[1], margin = 0.02): number {
  return groundPlaza(c.f, -c.hu + margin, -c.hv + margin, c.hu - margin, c.hv - margin, 0, { col: c.wc(col), curb: c.wc(curb) });
}

function lamps(c: Ctx, deck: number, pts: [number, number][]): void {
  for (const [u, v] of pts) lampPost(c.f, u, v, deck, 0.09, c.lit > 0);
}

function fireEngine(c: Ctx, u: number, v: number, y: number): void {
  const { f, s, m, wc } = c;
  const red = wc(rgb('#c62f24'));
  f.box(s, u, y + 0.012, v, 0.058, 0.04, 0.12, red);
  f.box(s, u, y + 0.052, v + 0.032, 0.054, 0.018, 0.045, red, { top: wc(P.white) });
  f.face(s, u, v + 0.06, 0, 1, -0.022, 0.022, y + 0.034, y + 0.048, GLASS, 0, 0.003);
  for (const du of [-0.014, 0.014]) f.box(m, u + du, y + 0.055, v - 0.024, 0.005, 0.005, 0.072, wc(rgb('#d8dce0')));
  for (const du of [-0.031, 0.031]) for (const dv of [-0.036, 0.036]) f.box(s, u + du, y, v + dv, 0.01, 0.022, 0.024, IRON);
}

function patrolCar(c: Ctx, u: number, v: number, y: number): void {
  const { f, s, wc } = c;
  f.box(s, u, y + 0.008, v, 0.05, 0.022, 0.1, wc(P.white));
  f.box(s, u, y + 0.03, v - 0.004, 0.044, 0.016, 0.058, wc(rgb('#3b414a')), { top: wc(P.white) });
  f.box(s, u, y + 0.046, v - 0.004, 0.034, 0.005, 0.01, wc(PATROL_BLUE));
  for (const du of [-0.026, 0.026]) for (const dv of [-0.032, 0.032]) f.box(s, u + du, y, v + dv, 0.008, 0.016, 0.02, IRON);
}

function curtain(c: Ctx, ring: Pt2[], y: number, totalH: number, bands: number, spandrel: RGB, glass: RGB, topCol?: RGB): number {
  return emitCurtainRingStack(c.f, () => ring, y, totalH, bands, c.wc(spandrel), dayGlassTint(glass, COOL_LIT, c.lit > 0, 0.15), COOL_LIT, c.lit > 0, c.seed, topCol ? c.wc(topCol) : undefined, true, false);
}

/** Ellipse-capped dome in the given batch. */
function ellipDome(c: Ctx, bat: GeoBatch, cu: number, cv: number, ru: number, rv: number, y: number, h: number, col: RGB, seg = 16, rings = 4): void {
  const ring = (k: number): Pt2[] => regularRing(seg, ru * Math.cos(k), rv * Math.cos(k), 0, cu, cv);
  for (let j = 0; j < rings - 1; j++) {
    const a0 = (j / rings) * Math.PI * 0.5, a1 = ((j + 1) / rings) * Math.PI * 0.5;
    emitLoft(c.f, bat, ring(a0), ring(a1), y + h * Math.sin(a0), y + h * Math.sin(a1), shade(col, 0.96 + 0.05 * j), col, 0, false);
  }
  const ak = ((rings - 1) / rings) * Math.PI * 0.5;
  const last = ring(ak);
  for (let i = 0; i < seg; i++) triN(c, bat, [last[i][0], y + h * Math.sin(ak), last[i][1]], [last[(i + 1) % seg][0], y + h * Math.sin(ak), last[(i + 1) % seg][1]], [cu, y + h, cv], [0, 1, 0], col);
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Centre Pompidou                                                                          */
/* ------------------------------------------------------------------------------------------ */
// Centre Pompidou, Paris (Piano + Rogers). Verified: superstructure 166 x 60 m, 7 levels, 42-45.5 m tall, steel frame with
// concrete floors; ducts colour-coded green plumbing, blue air, yellow electric, red circulation; piazza in front.
// Not verified: which face carries the escalator tube (modelled on the plaza face), exact pipe runs.
function buildPompidou(lot: Lot): void {
  const c = ctx(lot, 211);
  const { f, s, m, hu, hv, wc, ys } = c;
  const deck = plaza(c, rgb('#b9b3a6'));
  const u0 = -hu + 0.1, u1 = hu - 0.1;
  const D = Math.max(0.3, (u1 - u0) * 0.34);
  const v0 = -hv + 0.14, v1 = v0 + D;
  const H = 0.6 * ys;
  curtain(c, rectRing(u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03), deck, H, 6, rgb('#d8dadc'), rgb('#5d7f98'), rgb('#c7c9cb'));
  const white = wc(rgb('#e9e9e6'));
  const n = Math.max(4, Math.round((u1 - u0) / 0.15));
  for (const vf of [v1 + 0.03, v0 - 0.03]) {
    for (let i = 0; i <= n; i++) f.box(m, u0 + ((u1 - u0) * i) / n, deck, vf, 0.012, H + 0.01, 0.012, white);
    for (let k = 1; k <= 6; k++) f.rbox(m, u0 - 0.012, vf - 0.007, u1 + 0.012, vf + 0.007, deck + (H * k) / 6 - 0.012, 0.012, wc(STEEL));
  }
  detail(f, () => {
    for (let i = 0; i < n; i += 2) {
      const ua = u0 + ((u1 - u0) * i) / n, ub = u0 + ((u1 - u0) * (i + 1)) / n;
      emitStrut(f, m, [ua, deck, v1 + 0.026], [ub, deck + H * 0.5, v1 + 0.026], 0.0035, white);
      emitStrut(f, m, [ub, deck + H * 0.5, v0 - 0.026], [ua, deck + H, v0 - 0.026], 0.0035, white);
    }
  });
  // back: colour-coded pipes
  const pv = v0 - 0.07;
  const pipes: [number, RGB][] = [[0.82, rgb('#2f6fd0')], [0.58, rgb('#2fa04f')], [0.34, rgb('#e6c32a')]];
  for (const [k, col] of pipes) f.hcylU(m, u0 + 0.02, u1 - 0.02, pv, deck + H * k, 0.016, wc(col), 6);
  for (let i = 0; i < 4; i++) f.cyl(m, u0 + 0.08 + ((u1 - u0 - 0.16) * i) / 3, deck, pv, 0.012, H * 0.9, wc(pipes[i % 3][1]), 6);
  // front: red escalator tube zig-zag
  const red = wc(rgb('#d8261f'));
  const ev = v1 + 0.075;
  const L = (u1 - u0) * 0.86;
  const lu = u0 + ((u1 - u0) - L) / 2;
  for (let k = 0; k < 5; k++) {
    const ya = deck + 0.03 + k * (H / 5.6), yb = ya + H / 5.6;
    const a = k % 2 === 0 ? lu : lu + L, b = k % 2 === 0 ? lu + L : lu;
    emitStrut(f, m, [a, ya, ev], [b, yb, ev], 0.014, red);
    f.box(m, b, yb - 0.006, ev, 0.05, 0.012, 0.03, white);
  }
  for (const u of [lu, lu + L]) f.box(m, u, deck, ev, 0.01, H * 0.12, 0.01, white);
  f.rbox(s, u0, v0, u1, v0 + 0.02, deck + H + 0.02, 0.012, wc(rgb('#d8261f')));
  lamps(c, deck, [[-hu + 0.07, hv - 0.06], [hu - 0.07, hv - 0.06]]);
  bench(f, 0, hv - 0.08, true, deck);
}

/* ------------------------------------------------------------------------------------------ */
/* 2. Louvre Abu Dhabi                                                                         */
/* ------------------------------------------------------------------------------------------ */
// Louvre Abu Dhabi (Jean Nouvel). Verified: dome 180 m across, 8 layers (4 stainless steel + 4 aluminium), 7,850
// stars, about 36 m above ground, 55 buildings of which 23 are galleries, surrounded by water. Not verified: wall colour
// (modelled as pale stone), gallery layout.
function buildLouvreAbuDhabi(lot: Lot): void {
  const c = ctx(lot, 223);
  const { f, s, hu, hv, wc } = c;
  f.rbox(s, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, 0.006, wc(rgb('#3f93a8')));
  const iu = hu - 0.14, iv = hv - 0.14;
  f.rbox(s, -iu, -iv, iu, iv, 0.004, 0.012, wc(rgb('#e4d9c2')));
  const base = 0.016;
  const gx = Math.max(3, Math.round(iu * 2 / 0.4)), gz = Math.max(3, Math.round(iv * 2 / 0.4));
  let n = 0;
  for (let i = 0; i < gx; i++) {
    for (let j = 0; j < gz; j++) {
      const r = lot.r(3952 + ((i * 7 + j * 3) % 40));
      if (r < 0.22) continue;
      const cw = (iu * 2) / gx, cd = (iv * 2) / gz;
      const u = -iu + (i + 0.5) * cw, v = -iv + (j + 0.5) * cd;
      const w = cw * (0.62 + 0.2 * r), d = cd * (0.62 + 0.2 * (1 - r));
      const h = 0.09 + 0.09 * lot.r(3953 + ((i + j * 5) % 40));
      f.rbox(s, u - w / 2, v - d / 2, u + w / 2, v + d / 2, base, h, wc(shade(rgb('#efe9dc'), 0.94 + 0.08 * r)), { top: wc(rgb('#d9d3c4')) });
      pane(c, u, v + d / 2, 0, 1, -w * 0.3, w * 0.3, base + h * 0.35, base + h * 0.7, 20 + n++, 0.004);
      pane(c, u + w / 2, v, 1, 0, -d * 0.3, d * 0.3, base + h * 0.35, base + h * 0.7, 20 + n++, 0.004);
    }
  }
  const R = Math.min(hu, hv) - 0.1, y = 0.34 + 0.05 * c.ys, h = R * 0.2;
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) f.cyl(c.m, a * R * 0.5, base, b * R * 0.5, 0.018, y - base - 0.012, wc(rgb('#aeb4ba')), 6);
  f.cyl(s, 0, y - 0.022, 0, R, 0.022, wc(rgb('#7f858b')), 24);
  const pts: [number, number][] = [0, 1, 2, 3, 4].map((k): [number, number] => [y + h * Math.sin((k / 4) * Math.PI * 0.5), R * Math.cos((k / 4) * Math.PI * 0.5)]);
  lathe(c, s, 0, 0, pts, 24, (i, j) => wc((i + j) % 2 ? rgb('#cdd1d4') : rgb('#a9afb5')));
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      f.cyl(c.s, Math.cos(a) * R * 0.92, base, Math.sin(a) * R * 0.92, 0.012, y - base - 0.025, wc(rgb('#e4d9c2')), 6);
    }
    steps(c, 0.14, iv, iv + 0.08, 0.006, 0.01, 2, rgb('#e4d9c2'));
    f.cyl(c.s, 0, 0.016, iv - 0.04, 0.04, 0.012, wc(rgb('#78b4c8')), 10);
  });
  lamps(c, 0.016, [[-iu + 0.04, iv - 0.03], [iu - 0.04, iv - 0.03]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 3. Pergamon Museum                                                                          */
/* ------------------------------------------------------------------------------------------ */
// Pergamon Museum, Berlin (Messel, then Hoffmann; 1910-1930; stripped classicism). Verified: three large wings around a
// Court of Honour. Not verified: facade stone colour (pale grey assumed), colonnade length, roof glazing.
function buildPergamon(lot: Lot): void {
  const c = ctx(lot, 227);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#cfc9bb'));
  const wall = rgb('#d6d1c3'), trim = rgb('#c5bfae'), roof = rgb('#8d9298');
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = hv - 0.2;
  const sw = Math.max(0.2, (u1 - u0) * 0.24), bd = Math.max(0.26, (v1 - v0) * 0.36);
  const top = block(c, u0, v0, u1, v0 + bd, deck, 3, wall, trim, roof, { floorH: 0.12 * ys, wFrac: 0.4 });
  block(c, u0, v0 + bd, u0 + sw, v1, deck, 3, wall, trim, roof, { floorH: 0.1 * ys, shopSides: [] });
  block(c, u1 - sw, v0 + bd, u1, v1, deck, 3, wall, trim, roof, { floorH: 0.1 * ys });
  const gl = dayGlassTint(rgb('#7fa0b4'), COOL_LIT, c.lit > 0, 0.14);
  f.gable(c.g, 0, top + 0.004, v0 + bd * 0.5, (u1 - u0) * 0.5, bd * 0.5, 0.07, gl, false, 0);
  const cv = v0 + bd + 0.07;
  colonnade(c, u0 + sw + 0.04, u1 - sw - 0.04, cv, deck + 0.02, top - deck - 0.07, 9, 0.014, wc(rgb('#e6e1d3')));
  f.rbox(c.s, u0 + sw, cv - 0.02, u1 - sw, cv + 0.02, top - 0.05, 0.03, wc(rgb('#e6e1d3')));
  f.rbox(c.s, u0 + sw, v0 + bd, u1 - sw, cv + 0.05, deck, 0.02, wc(rgb('#d8d2c2')));
  detail(f, () => {
    steps(c, (u1 - u0 - 2 * sw) * 0.4, cv + 0.05, cv + 0.13, deck, 0.02, 3, rgb('#d8d2c2'));
    f.cyl(s, 0, deck, (cv + v1) / 2, 0.06, 0.014, wc(rgb('#b8b2a2')), 12);
    f.cyl(s, 0, deck + 0.014, (cv + v1) / 2, 0.046, 0.004, wc(rgb('#5c9ab2')), 12);
  });
  lamps(c, deck, [[0, v1 + 0.05], [-hu + 0.07, hv - 0.05], [hu - 0.07, hv - 0.05]]);
  flagPole(f, 0, hv - 0.08, deck, 0.24, lot.civCol);
}

/* ------------------------------------------------------------------------------------------ */
/* 4. Rijksmuseum                                                                              */
/* ------------------------------------------------------------------------------------------ */
// Rijksmuseum, Amsterdam (Cuypers, opened 1885; Gothic and Renaissance mix). Verified: two squares each with an atrium,
// a central passage that is also a bicycle tunnel. Not verified: brick and sandstone colours, tower count and roofs
// (modelled as two slender towers with steep slate roofs from memory).
function buildRijks(lot: Lot): void {
  const c = ctx(lot, 229);
  const { f, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b9b1a3'));
  const brick = rgb('#a5503a'), stone = rgb('#e0d3b6'), slate = rgb('#5b6773');
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.1, v1 = hv - 0.22;
  const t = 0.2;
  const fh = 0.1 * ys;
  const ring: [number, number, number, number][] = [[u0, v1 - t, u1, v1], [u0, v0, u1, v0 + t], [u0, v0 + t, u0 + t, v1 - t], [u1 - t, v0 + t, u1, v1 - t]];
  for (const [a, b, d, e] of ring) {
    const top = block(c, a, b, d, e, deck, 3, brick, stone, slate, { floorH: fh, wFrac: 0.42, cornice: false });
    pitchedRoof(f, a, b, d, e, top, 0.1 * ys, wc(slate), { kind: 'hip', overhang: 0.012, lit: c.lit, seed: c.seed });
  }
  const mu = (u0 + u1) / 2;
  block(c, mu - t * 0.5, v0 + t, mu + t * 0.5, v1 - t, deck, 3, brick, stone, slate, { floorH: fh, cornice: false });
  const ctop = deck + fh * 3 + 0.025;
  f.gable(c.s, mu, ctop, (v0 + v1) / 2, t, v1 - v0 - 0.1, 0.1 * ys, wc(slate), false, 0.008);
  archFace(f, c.s, mu, v1, 0, 1, 0, 0.05, deck, deck + 0.14, wc(rgb('#443d3a')), 0, 0.007, 5);
  for (const k of [-1, 1]) {
    const tu = mu + k * (t * 0.5 + 0.06);
    f.rbox(c.s, tu - 0.05, v1 - 0.1, tu + 0.05, v1 - 0.01, deck, fh * 3 + 0.12, wc(brick), { top: wc(stone) });
    cone(c, tu, deck + fh * 3 + 0.12, v1 - 0.055, 0.075, 0.22 * ys, wc(slate), 4);
    windowRow(c, tu - 0.05, v1 - 0.1, tu + 0.05, v1 - 0.01, deck + 0.2, deck + 0.27, { key: 40 + k * 7, pitch: 0.05, sides: [0], wFrac: 0.5, kind: 'arch' });
  }
  detail(f, () => {
    steps(c, 0.14, v1 + 0.005, v1 + 0.07, deck, 0.018, 2, rgb('#d6cfbe'));
    f.cyl(c.s, mu - 0.2, deck, hv - 0.09, 0.055, 0.012, wc(rgb('#cfc9b8')), 10);
    f.cyl(c.s, mu - 0.2, deck + 0.012, hv - 0.09, 0.042, 0.004, wc(rgb('#5a98b0')), 10);
  });
  lamps(c, deck, [[-hu + 0.07, hv - 0.06], [hu - 0.07, hv - 0.06]]);
  bench(f, mu + 0.2, hv - 0.09, true, deck);
}

/* ------------------------------------------------------------------------------------------ */
/* 5. Natural History Museum, London                                                           */
/* ------------------------------------------------------------------------------------------ */
// Natural History Museum, London (Waterhouse; Victorian Gothic / Romanesque). Verified: terracotta over the whole
// building, central hall with rounded arches, entrance in a decorated terracotta archway, animal carvings. Not verified:
// buff and blue-grey banding colours, exact tower height (modelled as two square towers flanking the arch).
function buildNaturalHistory(lot: Lot): void {
  const c = ctx(lot, 233);
  const { f, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#bdb7a8'));
  // terracotta facade with buff bands and a flat, parapeted roof (the slate-and-gable look belongs to the law courts)
  const terra = rgb('#c4673f'), buff = rgb('#e3cfa4'), flat = rgb('#7a6c62'), cap = rgb('#b45a38');
  const u0 = -hu + 0.06, u1 = hu - 0.06, v1 = hv - 0.16, v0 = v1 - Math.max(0.34, hv * 0.8);
  const fh = 0.1 * ys;
  const wingU = (u1 - u0) * 0.3;
  block(c, u0, v0, u1, v1, deck, 3, terra, buff, flat, { floorH: fh, wFrac: 0.42, cornice: true, parapet: true, bayW: 0.09 });
  f.rbox(c.s, u0 - 0.009, v0 - 0.009, u1 + 0.009, v1 + 0.009, deck + fh * 1.5, 0.014, wc(buff));
  for (const k of [-1, 1]) {
    const pu = k * ((u1 - u0) / 2 - wingU * 0.5);
    f.rbox(c.s, pu - 0.07, v1 - 0.02, pu + 0.07, v1 + 0.06, deck, fh * 3, wc(terra), { top: wc(flat) });
    f.rbox(c.s, pu - 0.078, v1 - 0.028, pu + 0.078, v1 + 0.068, deck + fh * 3 - 0.024, 0.012, wc(buff));
  }
  const tw = 0.075;
  for (const k of [-1, 1]) {
    const tu = k * (0.1 + tw);
    f.rbox(c.s, tu - tw, v1 - 0.06, tu + tw, v1 + 0.04, deck, fh * 3 + 0.2 * ys, wc(terra), { top: wc(buff) });
    for (const y of [fh * 1.2, fh * 2.4]) f.rbox(c.s, tu - tw - 0.009, v1 - 0.069, tu + tw + 0.009, v1 + 0.049, deck + y, 0.012, wc(buff));
    windowRow(c, tu - tw, v1 - 0.06, tu + tw, v1 + 0.04, deck + fh * 3 + 0.05, deck + fh * 3 + 0.16 * ys, { key: 60 + k * 9, pitch: 0.06, wFrac: 0.5, kind: 'arch', sides: [0, 1, 3] });
    cone(c, tu, deck + fh * 3 + 0.2 * ys, v1 - 0.01, tw * 1.25, 0.12 * ys, wc(cap), 4);
  }
  archFace(f, c.s, 0, v1, 0, 1, 0, 0.06, deck, deck + 0.22, wc(rgb('#463f3c')), 0, 0.018, 5);
  archFace(f, c.s, 0, v1, 0, 1, 0, 0.082, deck, deck + 0.25, wc(buff), 0, 0.015, 5);
  // the dinosaur-bone arch: a ribcage of pale curved ribs standing in front of the entrance
  const bone = wc(rgb('#f1e8d2'));
  const bv = v1 + 0.05;
  for (const [rad, th] of [[0.1, 0.012], [0.078, 0.009]] as const) {
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * Math.PI, a1 = ((i + 1) / 10) * Math.PI;
      emitStrut(f, c.m, [-Math.cos(a0) * rad, deck + 0.02 + Math.sin(a0) * rad * 1.25, bv], [-Math.cos(a1) * rad, deck + 0.02 + Math.sin(a1) * rad * 1.25, bv], th, bone);
    }
  }
  for (let i = 1; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    emitStrut(f, c.m, [-Math.cos(a) * 0.1, deck + 0.02 + Math.sin(a) * 0.125, bv], [-Math.cos(a) * 0.078, deck + 0.02 + Math.sin(a) * 0.0975, bv], 0.006, bone);
  }
  steps(c, 0.1, v1 + 0.004, v1 + 0.1, deck, 0.03, 3, rgb('#cfc9b8'));
  detail(f, () => {
    for (const k of [-1, 1]) {
      f.box(c.s, k * ((u1 - u0) * 0.45), deck, v1 + 0.068, 0.014, fh * 3, 0.01, wc(buff));
      f.box(c.s, k * 0.12, deck, v1 + 0.11, 0.02, 0.045, 0.02, wc(buff));
    }
  });
  lamps(c, deck, [[-hu + 0.07, hv - 0.05], [hu - 0.07, hv - 0.05]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 6. Palais Garnier                                                                           */
/* ------------------------------------------------------------------------------------------ */
// Palais Garnier, Paris. Verified: 154.9 m long, 56 m to the top of the stage flytower and 32 m to the top of the facade;
// loggia fronted by a giant Corinthian order of coupled columns; side pavilions; Apollo group and two bronze Pegasus on
// the flytower gable. Not verified: dome colour (pale green assumed), lantern shapes.
function buildGarnier(lot: Lot): void {
  const c = ctx(lot, 239);
  const { f, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#c9c2b1'));
  const stone = rgb('#d9ceb2'), green = rgb('#7fae98'), gold = wc(P.gold);
  const u0 = -hu + 0.06, u1 = hu - 0.06, v1 = hv - 0.14, v0 = v1 - Math.max(0.42, hv * 0.9);
  const fh = 0.1 * ys;
  const pw = Math.max(0.14, (u1 - u0) * 0.17);
  const body = block(c, u0 + 0.01, v0, u1 - 0.01, v1 - 0.06, deck, 3, stone, rgb('#e4dac2'), rgb('#6f7a80'), { floorH: fh, wFrac: 0.4 });
  for (const k of [-1, 1]) {
    const pu0 = k < 0 ? u0 : u1 - pw, pu1 = k < 0 ? u0 + pw : u1;
    block(c, pu0, v1 - 0.12, pu1, v1 + 0.03, deck, 4, stone, rgb('#e4dac2'), rgb('#6f7a80'), { floorH: fh * 0.92, wFrac: 0.4 });
    pitchedRoof(f, pu0, v1 - 0.12, pu1, v1 + 0.03, deck + fh * 0.92 * 3 + fh * 0.92 + 0.025, 0.06, wc(green), { kind: 'hip', overhang: 0.01, seed: c.seed });
  }
  const lu0 = u0 + pw + 0.02, lu1 = u1 - pw - 0.02;
  f.rbox(c.s, lu0, v1 - 0.06, lu1, v1 + 0.01, deck, fh, wc(shade(stone, 0.9)));
  for (let i = 0; i < 5; i++) {
    const cu = lu0 + 0.04 + ((lu1 - lu0 - 0.08) * i) / 4;
    for (const d of [-0.012, 0.012]) f.cyl(c.s, cu + d, deck + fh, v1 + 0.012, 0.009, fh * 1.6, wc(rgb('#eee4cc')), 6);
  }
  f.rbox(c.s, lu0, v1 - 0.06, lu1, v1 + 0.025, deck + fh * 2.6, 0.03, wc(rgb('#eadfc6')));
  for (let i = 0; i < 4; i++) archPane(c, 0, v1 + 0.01, 0, 1, lu0 + ((i + 0.5) / 4) * (lu1 - lu0), 0.022, deck + fh * 1.05, deck + fh * 2.4, 70 + i, 0.003);
  const dr = Math.min(0.2, (u1 - u0) * 0.2);
  const dm = (v0 + v1) / 2;
  c.f.cyl(c.s, 0, body, dm, dr * 1.05, 0.05 * ys, wc(stone), 14);
  c.f.dome(c.s, 0, body + 0.05 * ys, dm, dr, wc(green), 14, 4, 0.7);
  c.f.cyl(c.m, 0, body + 0.05 * ys + dr * 0.7, dm, 0.01, 0.04, gold, 4);
  const tw = Math.min(0.2, (u1 - u0) * 0.2);
  const fy = deck + fh * 3 + 0.14 * ys;
  f.rbox(c.s, -tw, v0 + 0.02, tw, v0 + 0.2, body, fy - body, wc(stone), { top: wc(rgb('#6f7a80')) });
  f.tri(c.s, [-tw, fy, v0 + 0.201], [tw, fy, v0 + 0.201], [0, fy + 0.07, v0 + 0.201], wc(rgb('#d3c6a6')));
  f.box(c.m, 0, fy + 0.066, v0 + 0.2, 0.014, 0.04, 0.014, gold);
  for (const k of [-1, 1]) f.box(c.m, k * tw * 0.9, fy, v0 + 0.2, 0.01, 0.025, 0.01, gold);
  lantern(c, -lu1 * 0.9, deck + fh * 0.2, v1 + 0.04);
  lantern(c, lu1 * 0.9, deck + fh * 0.2, v1 + 0.04);
  steps(c, (lu1 - lu0) / 2, v1 + 0.012, v1 + 0.1, deck, 0.03, 3, rgb('#d6cfbd'));
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI + 0.25;
      f.box(c.s, Math.cos(a) * dr * 1.07, body + 0.002, dm + Math.sin(a) * dr * 1.07, 0.012, 0.046 * ys, 0.012, wc(rgb('#eee4cc')));
    }
    for (const k of [-1, 1]) f.box(c.s, k * ((lu1 - lu0) * 0.5 + 0.01), deck, v1 + 0.11, 0.02, 0.04, 0.02, wc(stone));
  });
  lamps(c, deck, [[-hu + 0.07, hv - 0.04], [hu - 0.07, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 7. Oslo Opera House                                                                         */
/* ------------------------------------------------------------------------------------------ */
// Oslo Opera House (Snohetta, 2008). Verified: Carrara marble and white granite angled surfaces that rise from the
// water, roof walkable down to a plaza, fly tower clad in white aluminium, 15 m glass lobby windows. Not verified: roof
// fold layout (simplified to one ramp plus two cheek folds).
function buildOsloOpera(lot: Lot): void {
  const c = ctx(lot, 241);
  const { f, s, hu, hv, ys, wc } = c;
  f.rbox(s, -hu, -hv, hu, hv, 0, 0.006, wc(rgb('#3f86a4')));
  const u0 = -hu + 0.08, u1 = hu - 0.08, vF = hv - 0.1, vB = -hv + 0.1;
  const dk = 0.02;
  f.rbox(s, u0, vB, u1, vF - 0.006, 0.004, dk - 0.004, wc(rgb('#8d9298')));
  const white = wc(rgb('#d9dde0')), grey = wc(rgb('#a9aeb4'));
  const hR = 0.2 * ys, vT = vB + (vF - vB) * 0.42;
  const gH = 0.05 * ys;
  const n: V3 = [0, 1, 0.3];
  // main ramp climbing from the glazed foyer lip to the roof line: nine tone-shifted panels so it reads as folded stone
  const rp = (ut: number, vt: number): V3 => [u0 + (u1 - u0) * ut, dk + gH + (hR - gH) * vt, vF + (vT - vF) * vt];
  for (let ib = 0; ib < 3; ib++) {
    for (let iu = 0; iu < 3; iu++) {
      const t0 = iu / 3, t1 = (iu + 1) / 3, b0 = ib / 3, b1 = (ib + 1) / 3;
      quadN(c, s, rp(t0, b0), rp(t1, b0), rp(t1, b1), rp(t0, b1), n, shade(white, 0.82 + 0.07 * ib + (iu === 1 ? 0.05 : 0)));
    }
  }
  f.flat(s, u0, vB + 0.12, u1, vT, dk + hR, wc(rgb('#e8eaec')));
  // side cheeks under the ramp
  for (const [u, nu] of [[u0, -1], [u1, 1]] as const) {
    quadN(c, s, [u, dk, vF], [u, dk + gH, vF], [u, dk + hR, vT], [u, dk, vT], [nu, 0, 0], grey);
    quadN(c, s, [u, dk, vT], [u, dk, vB + 0.12], [u, dk + hR, vB + 0.12], [u, dk + hR, vT], [nu, 0, 0], grey);
  }
  // glazed foyer along the front, lit from inside at night
  const nP = 10;
  const gw = (u1 - u0 - 0.04) / nP;
  for (let k = 0; k < nP; k++) {
    const ua = u0 + 0.02 + k * gw + 0.003, ub = u0 + 0.02 + (k + 1) * gw - 0.003;
    const a: V3 = [ua, dk, vF + 0.004], b: V3 = [ub, dk, vF + 0.004], cc: V3 = [ub, dk + gH, vF + 0.004], d: V3 = [ua, dk + gH, vF + 0.004];
    if (c.lit > 0 && !c.boarded) f.quad(c.e, a, b, cc, d, mix(GLASS, GLOW, 0.12), 0.5 + 0.18 * hash01(c.seed + k, 7, 3951));
    else glaze(c, a, b, cc, d, 90 + k, rgb('#5f7f90'));
  }
  // glazed end walls: panes under the ramp on both cheeks, topped by the sloping roof line
  for (const sg of [-1, 1]) {
    const x = sg < 0 ? u0 - 0.004 : u1 + 0.004;
    const yTop = (v: number): number => dk + gH + (hR - gH) * ((vF - v) / (vF - vT)) - 0.025;
    const nE = 4;
    for (let k = 0; k < nE; k++) {
      const va = vF - 0.03 - ((vF - vT - 0.06) * k) / nE, vb = vF - 0.03 - ((vF - vT - 0.06) * (k + 1)) / nE + 0.012;
      const lo = dk + 0.012;
      const a: V3 = [x, lo, sg > 0 ? va : vb], b: V3 = [x, lo, sg > 0 ? vb : va];
      const cc: V3 = [x, yTop(sg > 0 ? vb : va), sg > 0 ? vb : va], d: V3 = [x, yTop(sg > 0 ? va : vb), sg > 0 ? va : vb];
      glaze(c, a, b, cc, d, 100 + k + (sg > 0 ? 8 : 0), rgb('#5f7f90'));
    }
  }
  // white fly tower behind, with a few lit slot windows
  const gy = dk + hR;
  const gv = vB + 0.12;
  const fy = gy + 0.3 * ys;
  f.rbox(s, u0 + 0.1, vB, u1 - 0.1, gv, gy, fy - gy, wc(rgb('#e7e7e3')), { top: wc(rgb('#f0efea')) });
  for (let k = 0; k < 6; k++) f.face(s, 0, gv, 0, 1, -(u1 - u0) / 2 + 0.12 + k * ((u1 - u0 - 0.24) / 5) - 0.003, -(u1 - u0) / 2 + 0.12 + k * ((u1 - u0 - 0.24) / 5) + 0.003, gy, fy - 0.02, grey, 0, 0.004);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(s, u0 + 0.1 + ((u1 - u0 - 0.2) * i) / 3, dk, vF + 0.012, 0.014, 0.035, 0.014, grey);
    steps(c, 0.18, vF - 0.02, vF + 0.06, dk, 0.016, 2, rgb('#d9dde0'));
  });
  lamps(c, dk, [[u0 + 0.03, vF - 0.14], [u1 - 0.03, vF - 0.14]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 8. Royal Albert Hall                                                                        */
/* ------------------------------------------------------------------------------------------ */
// Royal Albert Hall, London. Verified: elliptical plan 83 x 72 m, glass and wrought-iron dome 41 m high, Fareham red
// brick with terracotta decoration, an 800 ft terracotta mosaic frieze, porches at doors 3, 6, 9 and 12.
// Not verified: dome tint, porch roof shapes.
function buildAlbertHall(lot: Lot): void {
  const c = ctx(lot, 251);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b8b2a4'));
  const ru = hu - 0.12, rv = hv - 0.16, cv = -0.02;
  const brick = wc(rgb('#a8452f')), terra = wc(rgb('#d2a07a'));
  const seg = 20;
  const H = 0.36 * ys;
  const ring = (k: number): Pt2[] => regularRing(seg, ru * k, rv * k, 0, 0, cv);
  emitLoft(f, s, ring(1), ring(1), deck, deck + H, brick, brick, 0, false);
  emitLoft(f, s, ring(1.02), ring(1.02), deck + H * 0.52, deck + H * 0.66, terra, terra, 0, false);
  emitLoft(f, s, ring(1.03), ring(1.03), deck + H - 0.03, deck + H, wc(rgb('#d9b890')), wc(rgb('#d9b890')), 0, false);
  const rk = 0.62;
  emitLoft(f, s, ring(1.03), ring(rk), deck + H, deck + H + 0.001, wc(rgb('#8a8c8e')), wc(rgb('#8a8c8e')), 0, false);
  const pts = ring(1);
  for (let i = 0; i < seg; i++) {
    const a = pts[i], b = pts[(i + 1) % seg];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    const mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2;
    // two storeys of round-headed windows (the real hall has arcades on both) plus a lower row of rectangles
    archPane(c, mu, mv, -dz / len, dx / len, 0, len * 0.2, deck + H * 0.1, deck + H * 0.46, 40 + i, 0.004);
    archPane(c, mu, mv, -dz / len, dx / len, 0, len * 0.2, deck + H * 0.7, deck + H * 0.93, 80 + i, 0.004);
  }
  // warm glow washing the terracotta frieze at night
  if (c.lit > 0) emitLoft(f, c.e, ring(1.034), ring(1.034), deck + H * 0.6, deck + H * 0.64, rgb('#e8b873'), rgb('#e8b873'), 0.9, false);
  const gl = dayGlassTint(rgb('#8aa6b8'), COOL_LIT, c.lit > 0, 0.14);
  ellipDome(c, c.g, 0, cv, ru * rk, rv * rk, deck + H + 0.004, 0.17 * ys, gl, 20, 4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    emitStrut(f, c.m, [Math.cos(a) * ru * rk, deck + H + 0.004, cv + Math.sin(a) * rv * rk], [0, deck + H + 0.17 * ys, cv], 0.004, wc(rgb('#7c8288')));
  }
  // porches at the four door points
  for (const [pu, pv, nu, nv] of [[0, cv + rv, 0, 1], [ru, cv, 1, 0], [-ru, cv, -1, 0], [0, cv - rv, 0, -1]] as const) {
    const w = 0.06;
    f.rbox(s, pu + (nu ? nu * 0.04 - 0.03 : -w), pv + (nv ? nv * 0.04 - 0.03 : -w), pu + (nu ? nu * 0.04 + 0.03 : w), pv + (nv ? nv * 0.04 + 0.03 : w), deck, H * 0.55, wc(rgb('#cdb08a')), { top: wc(rgb('#7e8286')) });
  }
  steps(c, 0.16, cv + rv + 0.03, Math.min(hv - 0.03, cv + rv + 0.12), deck, 0.03, 3, rgb('#d3cbb9'));
  detail(f, () => {
    f.cyl(s, 0, deck + H + 0.17 * ys - 0.01, cv, 0.03, 0.025, wc(rgb('#d9b890')), 10);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(s, Math.cos(a) * ru * 1.01, deck + 0.002, cv + Math.sin(a) * rv * 1.01, 0.012, H - 0.034, 0.012, terra);
    }
  });
  lamps(c, deck, [[-hu + 0.08, hv - 0.05], [hu - 0.08, hv - 0.05]]);
  for (const k of [-1, 1]) lantern(c, k * 0.1, deck + H * 0.4, cv + rv + 0.07);
}

/* ------------------------------------------------------------------------------------------ */
/* 9. Wembley Stadium                                                                          */
/* ------------------------------------------------------------------------------------------ */
// Wembley Stadium, London (2007). Verified: arch about 133 m high with a 315 m span, roof 52 m above the pitch, 90,000
// all-seat bowl, retractable roof panels. Not verified: seat colours (red-grey assumed), cable layout.
function buildWembley(lot: Lot): void {
  const c = ctx(lot, 257);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b5b0a4'));
  const ru = hu - 0.14, rv = hv - 0.14;
  const H = 0.26 * ys;
  const seg = 24;
  const ring = (k: number): Pt2[] => regularRing(seg, ru * k, rv * k);
  emitLoft(f, s, ring(1), ring(0.96), deck, deck + H, wc(rgb('#d9dce0')), wc(rgb('#aeb2b6')), 0, false);
  emitLoft(f, s, ring(0.96), ring(0.62), deck + H, deck + H * 0.55, wc(rgb('#a8352f')), wc(rgb('#a8352f')), 0, false);
  f.rbox(s, -ru * 0.6, -rv * 0.6, ru * 0.6, rv * 0.6, deck + 0.012, 0.006, wc(rgb('#4f9a3c')));
  for (let i = -2; i <= 2; i++) f.flat(s, i * ru * 0.24 - 0.004, -rv * 0.55, i * ru * 0.24 + 0.004, rv * 0.55, deck + 0.0195, WHITE);
  const pts = ring(1);
  for (let i = 0; i < seg; i++) {
    const a = pts[i], b = pts[(i + 1) % seg];
    paneBetween(c, a[0] + (b[0] - a[0]) * 0.25, a[1] + (b[1] - a[1]) * 0.25, a[0] + (b[0] - a[0]) * 0.75, a[1] + (b[1] - a[1]) * 0.75, deck + H * 0.3, deck + H * 0.6, 100 + i, 0.004, rgb('#56707f'));
  }
  // the arch: a leaning triple-chord lattice
  const span = ru * 1.02, top = 0.92 * ys + 0.1;
  const N = 14;
  const pt = (k: number, off: number): V3 => {
    const t = (k / N) * 2 - 1;
    const y = deck + (top - deck) * (1 - t * t);
    return [t * span, y, -rv * 0.1 - 0.1 * (y - deck) + off];
  };
  for (let k = 0; k < N; k++) {
    for (const [off, col] of [[0, WHITE], [0.03, WHITE], [-0.03, WHITE]] as const) emitStrut(f, c.m, pt(k, off), pt(k + 1, off), 0.006, wc(col));
    if (k % 2 === 0) emitStrut(f, c.m, pt(k, 0.03), pt(k + 1, -0.03), 0.003, wc(STEEL));
  }
  for (let k = 1; k < N; k += 2) {
    const p = pt(k, 0);
    emitStrut(f, c.m, p, [p[0] * 0.55, deck + H, p[2] + (p[2] > 0 ? 0 : 0) + rv * 0.1], 0.0018, wc(STEEL));
  }
  for (const k of [-1, 1]) lantern(c, k * ru * 0.5, deck + H, rv * 0.85, 0.02);
  detail(f, () => {
    steps(c, 0.2, rv - 0.01, rv + 0.07, deck, 0.02, 2, rgb('#d9dce0'));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(c.m, Math.cos(a) * ru * 1.01, deck, Math.sin(a) * rv * 1.01, 0.01, H, 0.01, wc(STEEL));
    }
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 10. Beijing National Stadium                                                                */
/* ------------------------------------------------------------------------------------------ */
// Beijing National Stadium "Bird's Nest" (Herzog & de Meuron). Verified: outer curved steel frame around a red concrete
// seating bowl, 24 trussed columns, about 80,000 seats after 2008. Not verified: overall dimensions, cladding.
function buildBirdsNest(lot: Lot): void {
  const c = ctx(lot, 263);
  const { f, s, m, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b3aea2'));
  const ru = hu - 0.12, rv = hv - 0.16;
  const N = 24;
  const H = 0.42 * ys;
  const base = regularRing(N, ru, rv);
  const topAt = (i: number): V3 => {
    const a = -(i / N) * Math.PI * 2;
    return [Math.cos(a) * ru * 0.9, deck + H * (1 + 0.14 * Math.cos(2 * a)), Math.sin(a) * rv * 0.9];
  };
  emitLoft(f, s, regularRing(N, ru * 0.82, rv * 0.82), regularRing(N, ru * 0.62, rv * 0.62), deck, deck + H * 0.6, wc(rgb('#b5412f')), wc(rgb('#b5412f')), 0, false);
  f.rbox(s, -ru * 0.55, -rv * 0.55, ru * 0.55, rv * 0.55, deck + 0.004, 0.012, wc(rgb('#4f9a3c')));
  const steel = wc(rgb('#a9acb0'));
  for (let i = 0; i < N; i++) {
    const b = base[i];
    const bp: V3 = [b[0], deck, b[1]];
    for (const k of [3, -3]) {
      const t = topAt((((i + k) % N) + N) % N);
      emitStrut(f, m, bp, t, 0.0055, steel);
    }
    emitStrut(f, m, topAt(i), topAt((i + 1) % N), 0.007, wc(rgb('#8f9296')));
    const mid = topAt(i);
    emitStrut(f, m, [base[i][0], deck + H * 0.5, base[i][1]], [base[(i + 1) % N][0], deck + H * 0.5, base[(i + 1) % N][1]], 0.0045, steel);
    void mid;
  }
  for (let i = 0; i < N; i += 3) {
    const b = base[i];
    if (c.lit > 0) f.box(c.e, b[0] * 0.8, deck + 0.02, b[1] * 0.8, 0.02, 0.03, 0.02, GLOW, { e: 0.5 });
  }
  const t0 = topAt(0);
  lantern(c, t0[0], t0[1], t0[2], 0.02);
  detail(f, () => {
    steps(c, 0.18, rv - 0.02, rv + 0.06, deck, 0.02, 2, rgb('#c9c4b6'));
    f.cyl(s, -hu + 0.14, deck, hv - 0.1, 0.045, 0.012, wc(rgb('#c9c4b6')), 10);
    f.cyl(s, -hu + 0.14, deck + 0.012, hv - 0.1, 0.034, 0.004, wc(rgb('#5a98b0')), 10);
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 11. Hollywood Bowl                                                                          */
/* ------------------------------------------------------------------------------------------ */
// Hollywood Bowl, Los Angeles. Verified: about 17,500 seats, bowl carved into a hillside canyon, 2004 band shell with an
// unadorned white finish built from the 1926 front arch and the 1928 concentric-ring motif. Not verified: ring count (5).
function buildHollywoodBowl(lot: Lot): void {
  const c = ctx(lot, 269);
  const { f, s, m, hu, hv, ys, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5f7f48')));
  const sv = hv - 0.34;
  // tiers climbing toward the back
  const tiers = 8;
  for (let i = 0; i < tiers; i++) {
    const k = i / tiers;
    const rr = (hu - 0.1) * (0.55 + 0.45 * k);
    const v0 = sv - 0.12 - ((hv + sv - 0.4) * (i + 1)) / tiers, v1 = sv - 0.12 - ((hv + sv - 0.4) * i) / tiers;
    f.rbox(s, -rr, Math.max(-hv + 0.04, v0), rr, Math.max(-hv + 0.05, v1), 0.008, 0.012 + 0.02 * (i + 1) * ys, wc(i % 2 ? rgb('#8f7c5a') : rgb('#7b6a4c')));
  }
  f.rbox(s, -hu * 0.55, sv - 0.1, hu * 0.55, sv + 0.1, 0.008, 0.03, wc(rgb('#6c6558')));
  const R = Math.min(hu * 0.62, 0.55);
  const white = wc(rgb('#f6f4ee'));
  // five nested white arches, the biggest nearest the audience, stepping back and shrinking toward the stage wall
  const rr = (k: number): number => R * (1 - k * 0.17);
  const rv = (k: number): number => sv - 0.08 + k * 0.04;
  for (let k = 0; k < 5; k++) {
    const r = rr(k), v = rv(k);
    const N = 9;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI, a1 = ((i + 1) / N) * Math.PI;
      emitStrut(f, m, [Math.cos(a0) * r, 0.04 + Math.sin(a0) * r * 0.8, v], [Math.cos(a1) * r, 0.04 + Math.sin(a1) * r * 0.8, v], 0.011, white);
    }
    // rim spotlights on the outer arches: bright steady accents
    if (c.lit > 0 && k < 3) {
      for (const a of [0.35, 0.5, 0.65]) f.box(c.e, Math.cos(a * Math.PI) * r, 0.04 + Math.sin(a * Math.PI) * r * 0.8 - 0.012, v - 0.008, 0.016, 0.01, 0.01, rgb('#fff1c8'), { e: 2.6 });
    }
  }
  // deep-toned shell back wall so the white arches read; it glows warm when the stage is lit
  const bv = rv(4) + 0.02, br = rr(4);
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI, a1 = ((i + 1) / 12) * Math.PI;
    const p0: V3 = [Math.cos(a0) * br, 0.04 + Math.sin(a0) * br * 0.8, bv], p1: V3 = [Math.cos(a1) * br, 0.04 + Math.sin(a1) * br * 0.8, bv];
    triN(c, c.lit > 0 ? c.e : s, [0, 0.04, bv], p0, p1, [0, 0, -1], c.lit > 0 ? rgb('#f0c27a') : wc(rgb('#6a5248')), c.lit > 0 ? 1.1 : 0);
  }
  // stage floor and its bright front edge
  f.rbox(s, -br, bv - 0.16, br, bv, 0.038, 0.004, wc(rgb('#a78a62')));
  if (c.lit > 0) f.box(c.e, 0, 0.044, bv - 0.16, br * 1.8, 0.008, 0.012, rgb('#fff1c8'), { e: 2.6 });
  for (const [u, v] of [[-0.3, -0.35], [0.38, -0.5], [-0.5, -0.6], [0.55, -0.2]] as const) f.tree(u * hu * 1.4, Math.max(-hv + 0.1, v * hv * 1.3), 0.6, lot.r(3960), false, 0.01);
  detail(f, () => {
    steps(c, 0.16, sv + 0.1, sv + 0.17, 0.008, 0.026, 2, rgb('#d6cfbe'));
    f.cyl(s, 0, 0.008, hv - 0.1, 0.05, 0.014, wc(rgb('#d6cfbe')), 10);
    f.cyl(s, 0, 0.022, hv - 0.1, 0.038, 0.004, wc(rgb('#5a98b0')), 10);
  });
  lamps(c, 0.008, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 12. Chartres Cathedral                                                                      */
/* ------------------------------------------------------------------------------------------ */
// Chartres Cathedral. Verified: unequal spires (south about 105 m plain octagonal stone, north about 113 m flamboyant),
// flying buttresses, nave about 37 m high and 130 m long, cross plan with semicircular apse and radiating chapels,
// copper roof after the 1836 fire, west rose about 12 m. Not verified: copper patina tone.
function buildChartres(lot: Lot): void {
  const c = ctx(lot, 271);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b4ad9c'));
  const stone = rgb('#cfc6b0'), green = rgb('#6fa391');
  const nw = Math.min(0.2, hu * 0.3), v1 = hv - 0.16, v0 = -hv + 0.4;
  const H = 0.4 * ys;
  const nave = block(c, -nw, v0, nw, v1, deck, 4, stone, rgb('#bdb4a0'), green, { floorH: H / 4, wFrac: 0.3, cornice: false, bayW: 0.08 });
  pitchedRoof(f, -nw, v0, nw, v1, nave, 0.13 * ys, wc(green), { kind: 'gable', ridgeU: false, overhang: 0.012, seed: c.seed });
  const tv = (v0 + v1) / 2;
  const tw = Math.min(hu - 0.06, 0.42);
  block(c, -tw, tv - 0.12, tw, tv + 0.12, deck, 3, stone, rgb('#bdb4a0'), green, { floorH: H / 4, cornice: false, wFrac: 0.3 });
  pitchedRoof(f, -tw, tv - 0.12, tw, tv + 0.12, deck + H * 0.75 + 0.025, 0.1 * ys, wc(green), { kind: 'gable', ridgeU: true, overhang: 0.01, seed: c.seed });
  // apse and radiating chapels
  f.cyl(s, 0, deck, v0, nw, H * 0.75, wc(stone), 10);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.2 + 0.2 * i) + Math.PI;
    f.cyl(s, Math.cos(a) * nw * 1.3, deck, v0 + Math.sin(a) * nw * 0.9 - 0.02, 0.05, H * 0.35, wc(stone), 6);
  }
  // flying buttresses
  detail(f, () => {
    for (const k of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const v = v0 + 0.1 + ((v1 - v0 - 0.2) * i) / 3;
        if (Math.abs(v - tv) < 0.16) continue;
        f.box(s, k * (nw + 0.07), deck, v, 0.025, H * 0.8, 0.03, wc(stone), { top: wc(rgb('#b5ac98')) });
        emitStrut(f, c.m, [k * (nw + 0.07), deck + H * 0.78, v], [k * nw, deck + H * 0.92, v], 0.007, wc(stone));
      }
    }
  });
  // west front: rose window, three portals, two unequal spires
  const tu = nw - 0.03;
  for (const [k, hgt, ornate] of [[-1, 0.62, false], [1, 0.72, true]] as const) {
    const u = k * (nw + 0.015);
    f.rbox(s, u - 0.065, v1 - 0.12, u + 0.065, v1 + 0.02, deck, H * 1.1, wc(stone), { top: wc(rgb('#bdb4a0')) });
    windowRow(c, u - 0.065, v1 - 0.12, u + 0.065, v1 + 0.02, deck + H * 0.45, deck + H * 0.95, { key: 120 + k * 5, pitch: 0.05, sides: [0], wFrac: 0.45, kind: 'point' });
    const sp = hgt * ys;
    if (ornate) {
      cone(c, u, deck + H * 1.1, v1 - 0.06, 0.07, sp * 0.8, wc(rgb('#d4cbb3')), 4);
      for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) cone(c, u + du * 0.052, deck + H * 1.1, v1 - 0.06 + dv * 0.052, 0.012, 0.1, wc(rgb('#d4cbb3')), 4);
    } else {
      cone(c, u, deck + H * 1.1, v1 - 0.06, 0.07, sp * 0.8, wc(rgb('#bfb7a1')), 8);
    }
  }
  f.rbox(s, -nw + 0.065, v1 - 0.03, nw - 0.065, v1 + 0.02, deck, H * 0.7, wc(stone), { top: wc(rgb('#bdb4a0')) });
  glazeRose(c, 0, v1 + 0.02, deck + H * 0.5, 0.05);
  for (let i = -1; i <= 1; i++) archFace(f, s, i * 0.04, v1, 0, 1, 0, 0.014, deck, deck + 0.06, wc(rgb('#47403c')), 0, 0.03, 4);
  void tu;
  lamps(c, deck, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
}

/** Round rose window: lit disc or dull glass. */
function glazeRose(c: Ctx, u: number, v: number, y: number, r: number): void {
  const seg = 10;
  const day = rgb('#5a6e86');
  const lit = c.lit > 0 && !c.boarded;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const ctr: V3 = [u, y, v + 0.004], pa: V3 = [u + Math.cos(a0) * r, y + Math.sin(a0) * r, v + 0.004], pb: V3 = [u + Math.cos(a1) * r, y + Math.sin(a1) * r, v + 0.004];
    if (lit) c.f.tri(c.e, ctr, pa, pb, mix(day, GLOW, 0.1), 0.3 + 0.08 * (i % 3));
    else c.f.tri(c.s, ctr, pa, pb, c.boarded ? c.wc(P.wood) : day);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 13. Saint Basil's Cathedral                                                                 */
/* ------------------------------------------------------------------------------------------ */
// Saint Basil's Cathedral, Moscow. Verified: nine churches on one base, nine onion domes, red brick over white stone,
// up to 47.5 m, central church slightly west of centre, four octagonal churches on the compass points and four smaller
// cuboid ones on the diagonals, a tall tented bell tower to one side. Not verified: current dome colours (modelled as
// the familiar striped and twisted greens, reds and golds).
function buildStBasil(lot: Lot): void {
  const c = ctx(lot, 277);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#a9958b'), rgb('#8c7a70'));
  const brick = rgb('#b4503a'), white = rgb('#efe9db');
  const k = Math.min(hu, hv) - 0.1;
  const rb = Math.min(k * 0.36, 0.2);
  const cu = -0.02, cv = 0;
  f.rbox(s, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, deck, 0.03, wc(white));
  const base = deck + 0.03;
  const dom: [RGB, RGB][] = [[rgb('#2f8f55'), rgb('#f1ead2')], [rgb('#d8b24a'), rgb('#c93a2e')], [rgb('#c93a2e'), rgb('#f1ead2')], [rgb('#2c76b8'), rgb('#f1ead2')]];
  const dirs: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  dirs.forEach(([du, dv], i) => {
    const u = cu + du * rb * 2.2, v = cv + dv * rb * 2.2;
    const r = rb * 0.8, h = 0.2 * ys;
    f.cyl(s, u, base, v, r, h, wc(brick), 8);
    f.cyl(s, u, base + h * 0.4, v, r + 0.004, 0.012, wc(white), 8);
    for (let a = 0; a < 4; a++) archPane(c, u + Math.cos(a * 1.5708 + 0.4) * r, v + Math.sin(a * 1.5708 + 0.4) * r, Math.cos(a * 1.5708 + 0.4), Math.sin(a * 1.5708 + 0.4), 0, 0.014, base + h * 0.5, base + h * 0.9, 130 + i * 4 + a, 0.004);
    bulb(c, u, base + h, v, r * 1.25, 0.2 * ys, wc(dom[i][0]), wc(dom[i][1]), 12, 1);
    const sx = du ? 1 : 0;
    void sx;
  });
  const diag: [number, number][] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  diag.forEach(([du, dv], i) => {
    const u = cu + du * rb * 1.55, v = cv + dv * rb * 1.55;
    const w = rb * 0.55;
    f.rbox(s, u - w, v - w, u + w, v + w, base, 0.15 * ys, wc(brick), { top: wc(white) });
    bulb(c, u, base + 0.15 * ys, v, w * 1.15, 0.13 * ys, wc(i % 2 ? rgb('#d8b24a') : rgb('#2f8f55')), wc(i % 2 ? rgb('#c93a2e') : rgb('#f1ead2')), 10, 0);
  });
  const ch = 0.36 * ys;
  f.cyl(s, cu, base, cv, rb * 0.85, ch, wc(brick), 8);
  for (let y = 0.05; y < ch - 0.05; y += 0.07) f.cyl(s, cu, base + y, cv, rb * 0.85 + 0.004, 0.01, wc(white), 8);
  cone(c, cu, base + ch, cv, rb * 0.95, 0.22 * ys, wc(rgb('#a8342b')), 8);
  bulb(c, cu, base + ch + 0.22 * ys - 0.01, cv, 0.03, 0.05, wc(P.gold), wc(P.gold), 8);
  const bu = cu + rb * 3.5, bv = cv - rb * 1.2;
  if (bu + 0.05 < hu - 0.1) {
    f.rbox(s, bu - 0.05, bv - 0.05, bu + 0.05, bv + 0.05, base, 0.3 * ys, wc(white), { top: wc(brick) });
    cone(c, bu, base + 0.3 * ys, bv, 0.065, 0.18 * ys, wc(rgb('#2f8f55')), 4);
  }
  detail(f, () => {
    steps(c, 0.16, hv - 0.08, hv - 0.03, deck, 0.03, 2, white);
    for (const k of [-1, 1]) f.box(s, k * 0.18, base, hv - 0.08, 0.018, 0.04, 0.018, wc(white));
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
  lantern(c, 0, base + 0.02, hv - 0.14);
}

/* ------------------------------------------------------------------------------------------ */
/* 14. Temple of Heaven                                                                        */
/* ------------------------------------------------------------------------------------------ */
// Temple of Heaven, Beijing (Hall of Prayer for Good Harvests). Verified: circular, 36 m across and 38 m tall,
// triple-gabled roof, three levels of marble base, dark blue roof tiles, wooden with no nails, twelve outer / twelve
// middle / four inner pillars. Not verified: wall colours (red assumed), gilded finial, courtyard layout.
function buildTempleOfHeaven(lot: Lot): void {
  const c = ctx(lot, 281);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#9aa690'), rgb('#7d8a75'));
  const marble = wc(rgb('#efece4')), red = wc(rgb('#b33a2c')), blue = wc(rgb('#2d5fa8'));
  f.rbox(s, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, deck, 0.05, wc(rgb('#a8392d')), { top: wc(rgb('#c9c2b0')) });
  f.rbox(s, -hu + 0.062, -hv + 0.062, hu - 0.062, hv - 0.062, deck, 0.052, wc(rgb('#e8e0cf')));
  const y0 = deck + 0.052;
  const k = Math.min(hu, hv);
  const R = Math.min(k - 0.14, 0.38 + 0.2 * (k - 0.5));
  f.rbox(s, -hu + 0.07, -hv + 0.07, hu - 0.07, hv - 0.07, y0 - 0.002, 0.004, wc(rgb('#a7b59a')));
  for (let i = 0; i < 3; i++) {
    f.cyl(s, 0, y0 + i * 0.03, 0, R * (1 - i * 0.14), 0.03, marble, 20);
    detail(f, () => f.cyl(s, 0, y0 + i * 0.03 + 0.03, 0, R * (1 - i * 0.14) - 0.004, 0.002, shade(marble, 0.96), 20));
  }
  const yb = y0 + 0.092;
  const tiers: [number, number][] = [[0.43, 0.1], [0.32, 0.09], [0.21, 0.08]];
  let y = yb;
  tiers.forEach(([rr, hh], i) => {
    const r = R * rr * 2;
    f.cyl(s, 0, y, 0, r * 0.82, 0.06 * ys, red, 16);
    detail(f, () => {
      for (let a = 0; a < 10; a++) {
        const ang = (a / 10) * Math.PI * 2;
        archPane(c, Math.cos(ang) * r * 0.82, Math.sin(ang) * r * 0.82, Math.cos(ang), Math.sin(ang), 0, 0.012, y + 0.015, y + 0.05 * ys, 150 + i * 12 + a, 0.004, rgb('#5a3b2a'));
      }
    });
    f.cyl(s, 0, y + 0.06 * ys, 0, r, hh * ys * 0.9, blue, 16, r * 0.62, wc(rgb('#1f4a8a')));
    y += 0.06 * ys + hh * ys * 0.9 - 0.004;
  });
  f.cyl(s, 0, y, 0, R * 0.2, 0.05, blue, 12, R * 0.07);
  f.box(c.m, 0, y + 0.05, 0, 0.02, 0.04, 0.02, wc(P.gold));
  cone(c, 0, y + 0.09, 0, 0.012, 0.05, wc(P.gold), 6, c.m);
  // gate house
  f.rbox(s, -0.1, hv - 0.14, 0.1, hv - 0.06, deck + 0.052, 0.09, red, { top: wc(rgb('#d4b24a')) });
  archFace(f, s, 0, hv - 0.06, 0, 1, 0, 0.03, deck + 0.052, deck + 0.12, wc(rgb('#4d3832')), 0, 0.004, 4);
  detail(f, () => {
    for (const kx of [-1, 1]) lantern(c, kx * R * 0.8, y0 + 0.05, R * 0.3, 0.014);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 15. Kinkaku-ji                                                                              */
/* ------------------------------------------------------------------------------------------ */
// Kinkaku-ji (Golden Pavilion), Kyoto. Verified: three storeys about 12.5 m tall in different styles (shinden, buke,
// zen), top two floors gold leaf, pyramidal thatched roof with shingles topped by a bronze phoenix, stands over the
// Mirror Pond with ten small islands, present building from 1955. Not verified: roof tones (dark shingle assumed).
function buildKinkakuji(lot: Lot): void {
  const c = ctx(lot, 283);
  const { f, s, hu, hv, ys, wc } = c;
  f.rbox(s, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, 0.012, wc(rgb('#a08f6a')));
  f.rbox(s, -hu + 0.07, -hv + 0.07, hu - 0.07, hv - 0.07, 0.004, 0.012, wc(rgb('#3e8da4')));
  const base = 0.016;
  f.rbox(s, -0.34, -0.2, 0.34, 0.2, base, 0.02, wc(rgb('#8f8b7c')), { top: wc(rgb('#b0a98c')) });
  const dark = wc(rgb('#5a3b24')), roof = wc(rgb('#5b4a38'));
  const y1 = base + 0.02;
  const fh = 0.09 * ys;
  const floors: [number, number, number, RGB][] = [[0.3, 0.16, fh, rgb('#efe7d2')], [0.24, 0.13, fh, rgb('#e3b83a')], [0.17, 0.1, fh * 0.9, rgb('#e3b83a')]];
  let y = y1;
  floors.forEach(([hw, hd, h, col], i) => {
    f.rbox(s, -hw, -hd, hw, hd, y, h, wc(col), { top: roof });
    f.rbox(s, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, y + h - 0.012, 0.012, dark);
    detail(f, () => windowRow(c, -hw, -hd, hw, hd, y + h * 0.2, y + h * 0.72, { key: 170 + i * 20, pitch: 0.07, wFrac: 0.55, day: rgb('#8d7a52'), maxBays: 6 }));
    // far view: one warm band stands in for the window rows
    if (c.lit > 0 && !c.boarded) farOnly(f, () => f.box(c.e, 0, y + h * 0.22, 0, hw * 2 + 0.008, h * 0.5, hd * 2 + 0.008, GLOW, { e: 0.5 }));
    const ey = y + h;
    const ov = 0.05;
    f.hip(s, 0, ey, 0, (hw + ov) * 2, (hd + ov) * 2, 0.055 * ys, roof);
    y = ey + 0.045 * ys;
  });
  f.cyl(c.m, 0, y + 0.0, 0, 0.012, 0.045, wc(P.gold), 6);
  f.box(c.m, 0, y + 0.045, 0, 0.026, 0.012, 0.012, wc(P.gold));
  detail(f, () => {
    lantern(c, 0.36, base + 0.04, 0.22, 0.014);
    lantern(c, -0.36, base + 0.04, 0.22, 0.014);
  });
  for (const [u, v, r] of [[-0.62, -0.1, 0.05], [0.64, 0.3, 0.04], [0.5, -0.34, 0.035]] as const) if (Math.abs(u) < hu - 0.1 && Math.abs(v) < hv - 0.1) f.cyl(s, u, 0.014, v, r, 0.012, wc(rgb('#7a7d6a')), 7);
  for (const [u, v] of [[-0.6, 0.3], [0.62, -0.28], [-0.55, -0.35]] as const) if (Math.abs(u) < hu - 0.1 && Math.abs(v) < hv - 0.1) f.tree(u, v, 0.55, lot.r(3961), true, 0.014);
}

/* ------------------------------------------------------------------------------------------ */
/* 16. Smeaton's Tower (Eddystone Lighthouse)                                                  */
/* ------------------------------------------------------------------------------------------ */
// Eddystone Lighthouse (Smeaton's Tower, 1759; reassembled on Plymouth Hoe). Verified: about 22 m tall, 8 m base
// narrowing to 5 m at the top, shaped like an oak trunk, dovetailed granite, 93 steps to the lantern. Not verified:
// red and white banding (taken from the Hoe tower's familiar paint), lantern roof shape.
function buildEddystone(lot: Lot): void {
  const c = ctx(lot, 293);
  const { f, s, hu, hv, ys, wc } = c;
  // Shingle shore pad inset inside the lot (the old full-lot blue "sea slab" read as a hard-edged blue polygon on the
  // land tile). The water is the real water beside the lot; the pad is 0.01 high, so every face clears the ground.
  const padTop = 0.01;
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(rgb('#a79f88')), 0, padTop);
  const rk = Math.min(hu, hv) - 0.12;
  f.cyl(s, 0, padTop, 0, rk, 0.044, wc(rgb('#6c6a63')), 9, rk * 0.8, wc(rgb('#7d7a70')));
  const H = 0.78 * ys, r0 = 0.15 * Math.min(1, 0.7 + 0.3 * Math.min(hu, hv) / 0.5), r1 = r0 * 0.5;
  const yb = 0.054;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 10; i++) pts.push([yb + (H * i) / 10, r1 + (r0 - r1) * Math.pow(1 - i / 10, 1.8)]);
  lathe(c, s, 0, 0, pts, 12, (_i, j) => wc(j % 2 === 0 ? rgb('#e7e3d8') : rgb('#bf3b2e')));
  const gy = yb + H;
  f.cyl(s, 0, gy, 0, r1 * 1.4, 0.016, wc(rgb('#d8d4c8')), 12);
  detail(f, () => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(c.m, Math.cos(a) * r1 * 1.35, gy + 0.016, Math.sin(a) * r1 * 1.35, 0.005, 0.02, 0.005, IRON);
    }
  });
  const lr = r1 * 0.95;
  if (c.lit > 0) f.cyl(c.e, 0, gy + 0.016, 0, lr, 0.075, GLOW, 8, lr, undefined, 1.8);
  else f.cyl(c.g, 0, gy + 0.016, 0, lr, 0.075, rgb('#6d8a99'), 8);
  f.cyl(s, 0, gy + 0.091, 0, lr * 1.2, 0.01, wc(rgb('#39464d')), 8);
  f.dome(c.m, 0, gy + 0.101, 0, lr * 1.1, wc(rgb('#8a3a2a')), 8, 3, 0.9);
  f.box(c.m, 0, gy + 0.101 + lr, 0, 0.012, 0.03, 0.012, wc(P.gold));
  for (const [u, v] of [[-0.3, 0.3], [0.32, -0.25], [0.2, 0.34]] as const) {
    if (Math.abs(u) < hu - 0.1 && Math.abs(v) < hv - 0.1) f.box(s, u, padTop, v, 0.07, 0.03, 0.05, wc(rgb('#6a6860')));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 17. Space Needle                                                                            */
/* ------------------------------------------------------------------------------------------ */
// Space Needle, Seattle (1962). Verified: 605 ft (184 m) tall, hourglass tripod legs, 138 ft wide, original colours
// Orbital Olive core, Astronaut White legs, Re-entry Red saucer, Galaxy Gold roof, top floor about 158 m. Not verified:
// saucer diameter, leg cross-bracing layout.
function buildSpaceNeedle(lot: Lot): void {
  const c = ctx(lot, 297);
  const { f, s, m, hu, hv, wc } = c;
  const deck = plaza(c, rgb('#b8b4a6'));
  const sc = Math.min(1.4, Math.sqrt(Math.min(hu, hv) / 0.5));
  const r0 = 0.17 * sc, rw = 0.03 * sc, r1 = 0.1 * sc;
  const yW = deck + 0.5 * sc, yT = deck + 0.82 * sc;
  const white = wc(rgb('#f1efe8'));
  const leg = (i: number, y: number): [number, number] => {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const r = y <= yW ? r0 + (rw - r0) * ((y - deck) / (yW - deck)) : rw + (r1 - rw) * ((y - yW) / (yT - yW));
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const levels = [deck, deck + (yW - deck) * 0.5, yW, yW + (yT - yW) * 0.5, yT];
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < levels.length - 1; k++) {
      const a = leg(i, levels[k]), b = leg(i, levels[k + 1]);
      emitStrut(f, m, [a[0], levels[k], a[1]], [b[0], levels[k + 1], b[1]], 0.012 * sc, white);
    }
  }
  for (let k = 1; k < levels.length; k++) {
    for (let i = 0; i < 3; i++) {
      const a = leg(i, levels[k]), b = leg((i + 1) % 3, levels[k]);
      emitStrut(f, m, [a[0], levels[k], a[1]], [b[0], levels[k], b[1]], 0.005, wc(rgb('#d9d6cb')));
    }
  }
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const a = leg(i, levels[1]), b = leg((i + 1) % 3, levels[2]);
      const lp = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, levels[1] + (levels[2] - levels[1]) * t, a[1] + (b[1] - a[1]) * t];
      emitStrut(f, m, lp(0.32), lp(0.8), 0.003, wc(rgb('#d9d6cb')));
    }
  });
  const sr = 0.2 * sc;
  f.cyl(s, 0, yT, 0, r1 * 1.1, 0.03, wc(rgb('#4f5a3c')), 12, sr * 0.8);
  const y1 = yT + 0.03;
  f.cyl(s, 0, y1, 0, sr, 0.03, wc(rgb('#c4382c')), 16, sr);
  const gy = y1 + 0.03;
  if (c.lit > 0) f.cyl(c.g, 0, gy, 0, sr * 0.95, 0.05, dayGlassTint(rgb('#6f8fa4'), COOL_LIT, true, 0.12), 16);
  else f.cyl(c.g, 0, gy, 0, sr * 0.95, 0.05, rgb('#6f8fa4'), 16);
  if (c.lit > 0) f.cyl(c.e, 0, gy + 0.012, 0, sr * 0.98, 0.02, GLOW, 16, sr * 0.98, undefined, 0.45);
  f.cyl(s, 0, gy + 0.05, 0, sr * 1.05, 0.012, wc(rgb('#f1efe8')), 16);
  f.cyl(s, 0, gy + 0.062, 0, sr * 1.05, 0.035, wc(rgb('#e3b83a')), 16, sr * 0.55, wc(rgb('#e3b83a')));
  f.cyl(m, 0, gy + 0.097, 0, 0.012, 0.16 * sc, wc(rgb('#e3b83a')), 6, 0.005);
  if (c.lit > 0 && !c.boarded) f.box(c.e, 0, gy + 0.097 + 0.16 * sc, 0, 0.014, 0.014, 0.014, rgb('#ff4a38'), { e: 2.8 });
  else f.box(s, 0, gy + 0.097 + 0.16 * sc, 0, 0.014, 0.014, 0.014, rgb('#8a5a50'));
  f.rbox(s, -0.2, hv - 0.3, 0.2, hv - 0.14, deck, 0.05, wc(rgb('#d8d3c4')), { top: wc(rgb('#9aa0a6')) });
  lamps(c, deck, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 18. Berlin Fernsehturm                                                                      */
/* ------------------------------------------------------------------------------------------ */
// Berliner Fernsehturm. Verified: 368 m with antenna, concrete shaft 248.8 m, 32 m tiled stainless-steel sphere (deck
// about 203 m, restaurant about 207 m), entrance pavilion 1969. Not verified: antenna striping, pavilion shape.
function buildFernsehturm(lot: Lot): void {
  const c = ctx(lot, 301);
  const { f, s, m, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b9b6ae'));
  const sc = Math.min(1.35, Math.sqrt(Math.min(hu, hv) / 0.5));
  const conc = wc(rgb('#8c9399'));
  const H = 0.9 * sc;
  // dark paved ring round the base, so the slender shaft stands out from the pale plaza
  f.cyl(s, 0, deck, 0, 0.3 * sc, 0.006, wc(rgb('#565c63')), 20);
  f.cyl(s, 0, deck, 0, 0.2 * sc, 0.011, wc(rgb('#b9a67a')), 20);
  const pts: [number, number][] = [[deck, 0.1 * sc], [deck + 0.06, 0.06 * sc], [deck + 0.14 * sc, 0.042 * sc], [deck + H, 0.028 * sc]];
  lathe(c, s, 0, 0, pts, 12, (i) => (i % 2 ? conc : shade(conc, 0.95)));
  const sy = deck + H * 0.66, sr = 0.13 * sc;
  f.cyl(s, 0, sy - sr - 0.02, 0, 0.05 * sc, 0.02, conc, 12, sr * 0.6);
  const sph: [number, number][] = [];
  for (let k = 0; k <= 8; k++) sph.push([sy + Math.sin(-Math.PI / 2 + (k / 8) * Math.PI) * sr, Math.max(0, Math.cos(-Math.PI / 2 + (k / 8) * Math.PI) * sr)]);
  sph[0][1] = 0;
  sph[8][1] = 0;
  lathe(c, s, 0, 0, sph.slice(0, 9), 14, (i, j) => wc((i + j) % 2 ? rgb('#3f93b8') : rgb('#2c7497')));
  if (c.lit > 0) f.cyl(c.e, 0, sy - 0.012, 0, sr * 1.0, 0.024, GLOW, 14, sr * 1.0, undefined, 0.5);
  else f.cyl(c.g, 0, sy - 0.012, 0, sr * 1.0, 0.024, rgb('#6d8a99'), 14);
  const ty = sy + sr;
  // white mast, then a red tip that starts where the white ends (no overlapping cones)
  f.cyl(m, 0, ty - 0.01, 0, 0.012, 0.1 * sc + 0.01, wc(rgb('#e8e8e8')), 6, 0.0085);
  f.cyl(m, 0, ty + 0.1 * sc, 0, 0.0085, 0.12 * sc, wc(rgb('#c9382c')), 6, 0.004);
  if (c.lit > 0 && !c.boarded) f.box(c.e, 0, ty + 0.23 * sc, 0, 0.012, 0.012, 0.012, rgb('#ff4a38'), { e: 2.8 });
  else f.box(s, 0, ty + 0.23 * sc, 0, 0.012, 0.012, 0.012, rgb('#8a5a50'));
  f.rbox(s, -0.28, hv - 0.4, 0.28, hv - 0.14, deck, 0.06 * ys, wc(rgb('#cbc7bb')), { top: wc(rgb('#8f969c')) });
  windowRow(c, -0.28, hv - 0.4, 0.28, hv - 0.14, deck + 0.015, deck + 0.045 * ys, { key: 200, pitch: 0.08, sides: [0], wFrac: 0.6 });
  detail(f, () => {
    steps(c, 0.14, hv - 0.14, hv - 0.08, deck, 0.016, 2, rgb('#cbc7bb'));
    f.cyl(s, -0.24, deck, hv - 0.09, 0.04, 0.012, wc(rgb('#b9b6ae')), 10);
    f.cyl(s, -0.24, deck + 0.012, hv - 0.09, 0.03, 0.004, wc(rgb('#5a98b0')), 10);
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
  bench(f, 0.3, hv - 0.09, true, deck);
}

/* ------------------------------------------------------------------------------------------ */
/* 19. Antwerp Central Station                                                                 */
/* ------------------------------------------------------------------------------------------ */
// Antwerpen-Centraal (Delacenserie 1895-1905, train shed by Van Bogaert). Verified: stone-clad building, eclectic style,
// vast dome over the waiting hall, iron and glass train hall 185 m long and 44 m high, four platform levels. Not verified:
// dome height, copper dome colour.
function buildAntwerp(lot: Lot): void {
  const c = ctx(lot, 307);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b6b0a2'));
  const stone = rgb('#d4c9ae'), copper = rgb('#7aa798');
  const u0 = -hu + 0.06, u1 = hu - 0.06, v1 = hv - 0.1, v0 = v1 - 0.34;
  const fh = 0.1 * ys;
  block(c, u0 + 0.19, v0, u1 - 0.19, v1, deck, 3, stone, rgb('#e3d9c0'), rgb('#6f7a80'), { floorH: fh, wFrac: 0.42 });
  for (const k of [-1, 1]) {
    const pu0 = k < 0 ? u0 : u1 - 0.2, pu1 = k < 0 ? u0 + 0.2 : u1;
    block(c, pu0, v0, pu1, v1 + 0.03, deck, 4, stone, rgb('#e3d9c0'), rgb('#6f7a80'), { floorH: fh * 0.9, wFrac: 0.42 });
    mansard(f, pu0, v0, pu1, v1 + 0.03, deck + fh * 0.9 * 3 + fh * 0.9 + 0.025, 0.08, wc(copper), c.lit, c.seed);
  }
  const dr = 0.18;
  const top = deck + fh * 3 + 0.025;
  f.cyl(s, 0, top, v1 - 0.17, dr * 1.1, 0.12 * ys, wc(stone), 12);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    archPane(c, Math.cos(a) * dr * 1.1, v1 - 0.17 + Math.sin(a) * dr * 1.1, Math.cos(a), Math.sin(a), 0, 0.02, top + 0.03, top + 0.1 * ys, 210 + i, 0.004);
  }
  f.dome(s, 0, top + 0.12 * ys, v1 - 0.17, dr, wc(copper), 12, 4, 1.0);
  f.cyl(c.m, 0, top + 0.12 * ys + dr, v1 - 0.17, 0.012, 0.06, wc(P.gold), 4, 0.004);
  archFace(f, s, 0, v1, 0, 1, 0, 0.09, deck, deck + 0.17, wc(rgb('#46413d')), 0, 0.005, 6);
  clockFace(f, 0, v1, 0, 1, deck + fh * 2.2, 0.025, c.lit > 0);
  // train shed behind
  const sw = (u1 - u0) * 0.7;
  const sv1 = v0 - 0.002, sv0 = -hv + 0.04;
  const gl = dayGlassTint(rgb('#86a8b3'), COOL_LIT, c.lit > 0, 0.14);
  f.barrelV(c.g, -sw / 2, sw / 2, sv0, sv1, deck, 0.3 * ys, gl, 10, 0, wc(rgb('#b9c3c8')));
  for (let i = 0; i <= 5; i++) {
    const vv = sv0 + 0.01 + ((sv1 - sv0 - 0.02) * i) / 5;
    for (let k = 0; k < 10; k++) {
      const a0 = (k / 10) * Math.PI, a1 = ((k + 1) / 10) * Math.PI;
      emitStrut(f, c.m, [Math.cos(a0) * sw / 2, deck + Math.sin(a0) * 0.3 * ys + 0.003, vv], [Math.cos(a1) * sw / 2, deck + Math.sin(a1) * 0.3 * ys + 0.003, vv], 0.0035, wc(rgb('#5d666e')));
    }
  }
  if (c.lit > 0) for (const q of [0.3, 0.7]) f.box(c.e, 0, deck + 0.3 * ys + 0.006, sv0 + (sv1 - sv0) * q, sw * 0.5, 0.004, 0.02, GLOW, { e: 0.2 });
  detail(f, () => {
    steps(c, 0.12, v1 + 0.004, v1 + 0.07, deck, 0.02, 2, rgb('#d4c9ae'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(s, Math.cos(a) * dr * 1.12, top, v1 - 0.17 + Math.sin(a) * dr * 1.12, 0.012, 0.12 * ys, 0.012, wc(rgb('#e3d9c0')));
    }
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 20. Helsinki Central Station                                                                */
/* ------------------------------------------------------------------------------------------ */
// Helsinki Central Station (Eliel Saarinen, 1919). Verified: Finnish granite cladding, red Hanko granite on the main
// facade, clock tower 48.5 m with a copper roof, four granite lantern bearers by the entrance, late Art Nouveau.
// Not verified: arch proportions, roof pitch.
function buildHelsinki(lot: Lot): void {
  const c = ctx(lot, 311);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b2aea4'));
  const granite = rgb('#a4a79d'), dark = rgb('#7d807a');
  const u0 = -hu + 0.07, u1 = hu - 0.07, v1 = hv - 0.14, v0 = v1 - Math.max(0.34, hv * 0.7);
  const fh = 0.11 * ys;
  const top = block(c, u0, v0, u1, v1, deck, 3, granite, dark, rgb('#5b6e66'), { floorH: fh, wFrac: 0.36, cornice: false });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.07 * ys, wc(rgb('#5d6f68')), { kind: 'gable', ridgeU: true, overhang: 0.008, seed: c.seed });
  const tu = u0 + 0.1;
  f.rbox(s, tu - 0.06, v1 - 0.14, tu + 0.06, v1 - 0.02, deck, 0.56 * ys, wc(granite), { top: wc(rgb('#6aa592')) });
  for (let k = 0; k < 4; k++) pane(c, tu, v1 - 0.02, 0, 1, -0.02, 0.02, deck + 0.1 + k * 0.1 * ys, deck + 0.17 + k * 0.1 * ys, 220 + k, 0.004);
  clockFace(f, tu, v1 - 0.02, 0, 1, deck + 0.42 * ys, 0.026, c.lit > 0);
  cone(c, tu, deck + 0.56 * ys, v1 - 0.08, 0.085, 0.14 * ys, wc(rgb('#6aa592')), 4);
  const mu = (u0 + u1) / 2 + 0.06;
  const aw = 0.13;
  f.rbox(s, mu - aw - 0.03, v1 - 0.03, mu + aw + 0.03, v1 + 0.03, deck, fh * 2.6, wc(rgb('#9a5e55')), { top: wc(dark) });
  archFace(f, s, mu, v1 + 0.03, 0, 1, 0, aw, deck, deck + fh * 2.2, wc(rgb('#3e4245')), 0, 0.004, 8);
  archFace(f, c.lit > 0 ? c.e : s, mu, v1 + 0.03, 0, 1, 0, aw - 0.04, deck + 0.05, deck + fh * 2.0, c.lit > 0 ? rgb('#e4cf9c') : rgb('#3a3d3e'), c.lit > 0 ? 0.3 : 0, 0.0065, 8);
  for (const k of [-1, 1]) for (const j of [0.7, 1]) {
    const u = mu + k * (aw + 0.015) * j;
    f.box(s, u, deck, v1 + 0.05, 0.03, 0.12 * ys, 0.03, wc(rgb('#8f9187')));
    lantern(c, u, deck + 0.12 * ys, v1 + 0.05, 0.02);
  }
  detail(f, () => {
    steps(c, aw, v1 + 0.032, v1 + 0.09, deck, 0.022, 2, rgb('#a4a79d'));
    for (let i = -2; i <= 2; i++) f.box(s, u0 + 0.2 + (i + 2) * ((u1 - u0 - 0.26) / 4), deck, v1 + 0.006, 0.014, fh * 3, 0.012, wc(dark));
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 21. Paris Metro entrance (Guimard)                                                          */
/* ------------------------------------------------------------------------------------------ */
// Paris Metro entrances by Hector Guimard. Verified: two forms, the glass-roofed three-sided edicule and the open
// entourage; cast iron painted dark green; glass roofs and red-orange globe lamps; 86 entrances still extant.
// Not verified: sign lettering, shell roof curvature (simplified).
function buildGuimardMetro(lot: Lot): void {
  const c = ctx(lot, 313);
  const { f, s, m, hu, hv, wc } = c;
  // bigger lots get a bigger entrance, so it never reads as a kiosk on an empty pad
  const k = 1 + 0.9 * (Math.min(hu, hv) - 0.5);
  const deck = plaza(c, rgb('#b3ada0'), rgb('#9a9487'));
  const green = wc(rgb('#3f7a58')), iron = wc(rgb('#2d5d44'));
  const w = Math.min(hu - 0.14, 0.26 * k), d = 0.2 * k;
  const cv = -0.04 * k;
  const ph = 0.02 * k;
  // balustrade stair enclosure: platform, iron posts and two rails on the back and both sides
  f.rbox(s, -w, cv - d, w, cv + d, deck, ph, wc(rgb('#a39e90')));
  const y = deck + ph;
  const bh = 0.07 * k;
  const np = 7 + Math.round(5 * (k - 1));
  for (let i = 0; i <= np; i++) {
    const t01 = i / np;
    f.box(m, -w + 2 * w * t01, y, cv - d, 0.008, bh, 0.008, iron);
    if (i > 0 && i < np) for (const sg of [-1, 1]) f.box(m, sg * w, y, cv - d + 2 * d * t01, 0.008, bh, 0.008, iron);
  }
  for (const yy of [bh, bh * 0.5]) {
    f.rbox(m, -w, cv - d - 0.004, w, cv - d + 0.004, y + yy, 0.01, iron);
    for (const sg of [-1, 1]) f.rbox(m, sg * w - 0.004, cv - d, sg * w + 0.004, cv + d, y + yy, 0.01, iron);
  }
  // glass-roofed edicule over the stair head
  const ev0 = cv + d - 0.2 * k, ev1 = cv + d - 0.01 * k;
  f.rbox(s, -w + 0.03 * k, ev0, w - 0.03 * k, ev1, y, 0.12 * k, wc(rgb('#d9c79a')), { top: green });
  for (const sg of [-1, 1]) for (const v of [ev0, ev1]) f.box(m, sg * (w - 0.03 * k), y, v, 0.012, 0.15 * k, 0.012, iron);
  const rc = dayGlassTint(rgb('#c9a35e'), rgb('#ffcf80'), c.lit > 0, 0.12);
  quadN(c, c.g, [-w + 0.01, y + 0.15 * k, ev1 + 0.05 * k], [w - 0.01, y + 0.15 * k, ev1 + 0.05 * k], [w - 0.01, y + 0.2 * k, ev0 + 0.02 * k], [-w + 0.01, y + 0.2 * k, ev0 + 0.02 * k], [0, 1, 0.4], rc);
  glaze(c, [-w + 0.05 * k, y + 0.02 * k, ev1 + 0.004], [w - 0.05 * k, y + 0.02 * k, ev1 + 0.004], [w - 0.05 * k, y + 0.1 * k, ev1 + 0.004], [-w + 0.05 * k, y + 0.1 * k, ev1 + 0.004], 240, rgb('#a8b79a'));
  // the Metropolitain sign arch over the stair: two iron posts, a sweeping arc and the cream name board
  const sv = cv + d + 0.012 * k;
  const sr = w * 0.5;
  for (const sg of [-1, 1]) f.cyl(m, sg * sr, y, sv, 0.007, 0.16 * k, iron, 6, 0.006);
  const arcY = y + 0.16 * k;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI, a1 = ((i + 1) / 8) * Math.PI;
    emitStrut(f, m, [-Math.cos(a0) * sr, arcY + Math.sin(a0) * sr * 0.45, sv], [-Math.cos(a1) * sr, arcY + Math.sin(a1) * sr * 0.45, sv], 0.007, iron);
  }
  f.rbox(s, -sr + 0.012, sv - 0.004, sr - 0.012, sv + 0.004, arcY + sr * 0.2, 0.04 * k, wc(rgb('#d9d4c3')));
  // broad stair down to the plaza, with a rail on each side
  const sBack = cv + d + 0.03 * k, sFront = cv + d + 0.17 * k;
  steps(c, sr * 0.9, sBack, sFront, deck, ph, 4, rgb('#b5b0a2'));
  for (const sg of [-1, 1]) {
    const x = sg * (sr * 0.9 + 0.014);
    emitStrut(f, m, [x, y + bh * 0.95, sBack], [x, deck + bh, sFront], 0.006, iron);
    for (const v of [sBack, sFront]) f.box(m, x, deck, v, 0.008, v === sBack ? bh * 0.95 + ph : bh, 0.008, iron);
  }
  // red-orange globe lamp stalks beside the stair
  for (const sg of [-1, 1]) {
    const lu = sg * (w + 0.03 * k);
    f.cyl(m, lu, deck, cv + d, 0.007, 0.2 * k, iron, 5, 0.004);
    if (c.lit > 0) f.box(c.e, lu, deck + 0.2 * k, cv + d, 0.026, 0.026, 0.026, rgb('#ff8a3c'), { e: 2.7 });
    else f.box(s, lu, deck + 0.2 * k, cv + d, 0.026, 0.026, 0.026, rgb('#a8806a'));
  }
  lamps(c, deck, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
  detail(f, () => {
    for (const sg of [-1, 1]) f.box(m, sg * (w + 0.04 * k), deck, hv - 0.06, 0.01, 0.035, 0.01, iron);
  });
  if (hu > 0.9) for (const sg of [-1, 1]) f.tree(sg * (hu - 0.2), hv - 0.3, 0.5, lot.r(3962), false);
}

/* ------------------------------------------------------------------------------------------ */
/* 22. Komsomolskaya metro vestibule                                                           */
/* ------------------------------------------------------------------------------------------ */
// Komsomolskaya (Koltsevaya line), Moscow (Shchusev). Verified: large octagonal dome with a cupola and a spire crowned
// by a large star, full-height portico with stylised Corinthian columns, built near Komsomolskaya Square.
// Not verified: exterior colours (ochre body, white trim assumed), heights.
function buildKomsomolskaya(lot: Lot): void {
  const c = ctx(lot, 317);
  const { f, s, m, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#afa99b'));
  const ochre = rgb('#d9b567'), trim = rgb('#f1ead6');
  const u0 = -hu + 0.08, u1 = hu - 0.08, v1 = hv - 0.12, v0 = v1 - Math.max(0.4, hv * 0.7);
  const fh = 0.13 * ys;
  const top = block(c, u0, v0, u1, v1, deck, 2, ochre, trim, rgb('#7a8a86'), { floorH: fh, wFrac: 0.4 });
  const pw = Math.min(0.22, (u1 - u0) * 0.35);
  f.rbox(s, -pw, v1, pw, v1 + 0.02, deck, 0.02, wc(trim));
  colonnade(c, -pw, pw, v1 + 0.01, deck + 0.02, fh * 1.9, 6, 0.014, wc(trim));
  f.rbox(s, -pw - 0.01, v1 - 0.01, pw + 0.01, v1 + 0.025, deck + 0.02 + fh * 1.9 + 0.008, 0.03, wc(trim));
  f.tri(s, [-pw - 0.01, deck + 0.02 + fh * 1.9 + 0.038, v1 + 0.026], [pw + 0.01, deck + 0.02 + fh * 1.9 + 0.038, v1 + 0.026], [0, deck + 0.02 + fh * 1.9 + 0.1, v1 + 0.026], wc(trim));
  const dm = (v0 + v1) / 2;
  const dr = Math.min(0.17, (u1 - u0) * 0.25);
  const oct = regularRing(8, dr, dr, Math.PI / 8, 0, dm);
  emitLoft(f, s, oct, oct, top, top + 0.14 * ys, wc(ochre), wc(trim), 0, false);
  for (let i = 0; i < 8; i++) {
    const a = oct[i], b = oct[(i + 1) % 8];
    paneBetween(c, a[0] * 0.7 + b[0] * 0.3, a[1] * 0.7 + b[1] * 0.3 + dm * 0.0, a[0] * 0.3 + b[0] * 0.7, a[1] * 0.3 + b[1] * 0.7, top + 0.03, top + 0.11 * ys, 250 + i, 0.004);
  }
  const roof = top + 0.14 * ys;
  const dome = regularRing(8, dr * 1.05, dr * 1.05, Math.PI / 8, 0, dm);
  emitLoft(f, s, dome, regularRing(8, dr * 0.3, dr * 0.3, Math.PI / 8, 0, dm), roof, roof + 0.13 * ys, wc(rgb('#6f8f84')), wc(rgb('#6f8f84')), 0, true);
  f.cyl(s, 0, roof + 0.13 * ys, dm, 0.03, 0.05, wc(trim), 8);
  cone(c, 0, roof + 0.13 * ys + 0.05, dm, 0.022, 0.25 * ys, wc(rgb('#d2c7a4')), 6, m);
  f.box(m, 0, roof + 0.13 * ys + 0.05 + 0.25 * ys, dm, 0.03, 0.03, 0.01, wc(P.gold));
  for (const k of [-1, 1]) lantern(c, k * (pw + 0.05), deck + 0.05, v1 + 0.04);
  detail(f, () => {
    steps(c, pw * 0.85, v1 + 0.01, v1 + 0.08, deck, 0.02, 2, trim);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(s, Math.cos(a) * dr * 1.02, top, dm + Math.sin(a) * dr * 1.02, 0.01, 0.14 * ys, 0.01, wc(trim));
    }
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 23. San Francisco Ferry Building                                                            */
/* ------------------------------------------------------------------------------------------ */
// Ferry Building, San Francisco (A. Page Brown, opened 1898). Verified: clock tower 245 ft (75 m), four 22 ft clock
// dials, arched arcade along the base on both frontages, Great Nave about 660 ft (200 m) long. Not verified: the link to
// the Giralda (the article says there is no evidence), roof and stone colours.
function buildFerryBuilding(lot: Lot): void {
  const c = ctx(lot, 331);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b5af9f'), P.limestone[1], 0);
  const buff = rgb('#d8c8a0'), trim = rgb('#eadfc4');
  const u0 = -hu + 0.05, u1 = hu - 0.05, v1 = hv - 0.2, v0 = v1 - 0.34;
  const fh = 0.1 * ys;
  const top = block(c, u0, v0, u1, v1, deck, 3, buff, trim, rgb('#7d6b5e'), { floorH: fh, wFrac: 0.4 });
  const n = Math.max(5, Math.round((u1 - u0) / 0.12));
  for (let i = 0; i < n; i++) archFace(f, s, 0, v1, 0, 1, u0 + ((i + 0.5) / n) * (u1 - u0), 0.026, deck, deck + fh * 0.95, wc(rgb('#4a3e37')), 0, 0.005, 4);
  const tw = 0.09;
  const th = 0.5 * ys + fh * 3;
  f.rbox(s, -tw, v1 - 0.16, tw, v1 - 0.02, top - 0.01, th - fh * 3 + 0.01, wc(buff), { top: wc(trim) });
  f.rbox(s, -tw - 0.008, v1 - 0.168, tw + 0.008, v1 - 0.012, top + th - fh * 3 - 0.06, 0.02, wc(trim));
  for (const k of [-1, 1]) {
    pane(c, k * 0.0, v1 - 0.02, 0, 1, k * tw * 0.5 - 0.01, k * tw * 0.5 + 0.01, top + 0.05, top + 0.2, 260 + k, 0.004);
  }
  const cy = top + th - fh * 3 - 0.16;
  clockFace(f, 0, v1 - 0.02, 0, 1, cy, 0.04, c.lit > 0);
  clockFace(f, tw, v1 - 0.09, 1, 0, cy, 0.04, c.lit > 0);
  cone(c, 0, top + th - fh * 3 - 0.04, v1 - 0.09, tw * 1.25, 0.18 * ys, wc(rgb('#8a5a4a')), 4);
  f.box(c.m, 0, top + th - fh * 3 + 0.14 * ys, v1 - 0.09, 0.008, 0.04, 0.008, wc(P.gold));
  // pier side: boardwalk, pilings and a ferry
  f.rbox(s, -hu + 0.01, -hv + 0.01, hu - 0.01, v0, 0.0, 0.016, wc(rgb('#8a7455')));
  // plank seams, so the boardwalk reads as timber and not as one flat brown polygon (each strip stands 0.008 proud)
  detail(f, () => {
    const seam = wc(rgb('#6f5b41'));
    for (let v = -hv + 0.07; v < v0 - 0.03; v += 0.07) f.rbox(s, -hu + 0.02, v, hu - 0.02, v + 0.006, 0.016, 0.008, seam);
  });
  f.rbox(s, -0.3, -hv + 0.05, 0.3, -hv + 0.15, 0.012, 0.03, wc(rgb('#f1efe8')), { top: wc(rgb('#aab4bb')) });
  f.rbox(s, -0.2, -hv + 0.06, 0.2, -hv + 0.12, 0.042, 0.03, wc(rgb('#3e6f94')));
  windowRow(c, -0.3, -hv + 0.05, 0.3, -hv + 0.15, 0.02, 0.04, { key: 270, pitch: 0.07, sides: [0], wFrac: 0.6 });
  lamps(c, deck, [[-hu + 0.06, hv - 0.05], [hu - 0.06, hv - 0.05]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 24. Hotel de Ville, Paris                                                                   */
/* ------------------------------------------------------------------------------------------ */
// Hotel de Ville, Paris (rebuilt 1873-1892, Ballu and Deperthes, Renaissance Revival). Verified: main facade 143 m
// long and 18.8 m high (26.8 m at the corner pavilions), central section with the clock over the ceremonial doors,
// corner pavilions with turrets, 338 statues of famous Parisians, mansard roof, bell tower 50 m, square in front.
// Not verified: stone and roof tones.
function buildHotelDeVille(lot: Lot): void {
  const c = ctx(lot, 337);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#c3bcab'));
  hallFloodlights(c, deck, 4);
  const stone = rgb('#e1d6b8'), trim = rgb('#efe5cb'), slate = rgb('#5e676f');
  const u0 = -hu + 0.05, u1 = hu - 0.05, v1 = hv - 0.2, v0 = v1 - Math.max(0.32, hv * 0.62);
  const fh = 0.1 * ys;
  const pw = Math.min(0.2, (u1 - u0) * 0.2);
  let top = deck;
  floodWash(lot, FLOOD_WASH_E, () => {
    top = block(c, u0 + pw - 0.02, v0, u1 - pw + 0.02, v1, deck, 3, stone, trim, slate, { floorH: fh, wFrac: 0.42 });
  });
  mansard(f, u0 + pw - 0.02, v0, u1 - pw + 0.02, v1, top, 0.07, wc(slate), c.lit, c.seed);
  for (const k of [-1, 1]) {
    const a = k < 0 ? u0 - 0.01 : u1 - pw + 0.01, b = k < 0 ? u0 + pw - 0.01 : u1 + 0.01;
    const pt = block(c, a, v0, b, v1 + 0.04, deck, 4, stone, trim, slate, { floorH: fh * 0.92, wFrac: 0.42 });
    mansard(f, a, v0, b, v1 + 0.04, pt, 0.1, wc(slate), c.lit, c.seed + 3);
    floodWash(lot, FLOOD_CROWN_E, (bat) => {
      f.cyl(bat, (a + b) / 2, pt + 0.1, v1, 0.03, 0.08, wc(trim), 6);
      cone(c, (a + b) / 2, pt + 0.18, v1, 0.036, 0.05, wc(slate), 6, bat);
    });
  }
  const cw = 0.2;
  let ct = deck;
  floodWash(lot, FLOOD_WASH_E, () => {
    ct = block(c, -cw, v0 + 0.03, cw, v1 + 0.03, deck, 4, stone, trim, slate, { floorH: fh * 0.92, wFrac: 0.42 });
  });
  archFace(f, s, 0, v1 + 0.03, 0, 1, 0, 0.05, deck, deck + 0.16, wc(rgb('#473f3b')), 0, 0.017, 6);
  clockFace(f, 0, v1 + 0.03, 0, 1, deck + fh * 3.1, 0.032, c.lit > 0);
  const bw = 0.1;
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, -bw, v1 - 0.12, bw, v1 - 0.02, ct, 0.1 * ys, wc(stone), { top: wc(trim) }));
  pane(c, 0, v1 - 0.02, 0, 1, -0.03, 0.03, ct + 0.025, ct + 0.085 * ys, 280, 0.004);
  floodWash(lot, FLOOD_CROWN_E, (bat) => cone(c, 0, ct + 0.1 * ys, v1 - 0.07, bw * 1.3, 0.13 * ys, wc(slate), 4, bat));
  detail(f, () => {
    const n = Math.max(6, Math.round((u1 - u0) / 0.11));
    for (let i = 0; i < n; i++) {
      const u = u0 + ((i + 0.5) / n) * (u1 - u0);
      if (Math.abs(u) < cw + 0.02) continue;
      f.box(s, u, deck + fh * 3 - 0.005, v1 + 0.012, 0.012, 0.03, 0.012, wc(trim));
    }
  });
  for (const k of [-0.6, 0.6]) f.cyl(s, k * hu * 0.6, deck, hv - 0.1, 0.05, 0.02, wc(rgb('#d4cfbf')), 10);
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
  flagPole(f, 0, hv - 0.06, deck, 0.22, lot.civCol);
}

/* ------------------------------------------------------------------------------------------ */
/* 25. Vienna City Hall                                                                        */
/* ------------------------------------------------------------------------------------------ */
// Rathaus, Vienna (Friedrich von Schmidt, Gothic Revival). Verified: central tower 98 m (103.3 m with the Rathausmann
// statue), facade 152 x 127 m, open arcades on the ground floor, seven courtyards, four smaller towers beside the central
// one, brick masonry with stone cladding, Rathauspark in front. Not verified: stone and roof colours.
function buildViennaRathaus(lot: Lot): void {
  const c = ctx(lot, 347);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#9fb67c'), rgb('#8da66a'));
  hallFloodlights(c, deck, 4);
  const stone = rgb('#d6d1c0'), trim = rgb('#e6e1d0'), slate = rgb('#4f5963');
  const u0 = -hu + 0.07, u1 = hu - 0.07, v1 = hv - 0.2, v0 = -hv + 0.1;
  const fh = 0.1 * ys;
  const t = 0.18;
  const rings: [number, number, number, number][] = [[u0, v1 - t, u1, v1], [u0, v0, u1, v0 + t], [u0, v0 + t, u0 + t, v1 - t], [u1 - t, v0 + t, u1, v1 - t]];
  rings.forEach(([a, b, d, e], idx) => {
    let top = deck;
    if (idx === 0) {
      floodWash(lot, FLOOD_WASH_E, () => {
        top = block(c, a, b, d, e, deck, 3, stone, trim, slate, { floorH: fh, wFrac: 0.4, cornice: false });
      });
    } else {
      top = block(c, a, b, d, e, deck, 3, stone, trim, slate, { floorH: fh, wFrac: 0.4, cornice: false });
    }
    pitchedRoof(f, a, b, d, e, top, 0.08 * ys, wc(slate), { kind: 'hip', overhang: 0.008, seed: c.seed });
  });
  f.rbox(s, u0 + t + 0.004, v0 + t + 0.004, u1 - t - 0.004, v1 - t - 0.004, deck, 0.004, wc(rgb('#7ea15c')));
  // central tower and its four companions
  const ct = deck + fh * 3 + 0.025;
  const tw = 0.07;
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, -tw, v1 - 0.14, tw, v1 - 0.01, ct - 0.01, 0.2 * ys + 0.01, wc(stone), { top: wc(trim) }));
  windowRow(c, -tw, v1 - 0.14, tw, v1 - 0.01, ct + 0.04, ct + 0.17 * ys, { key: 300, pitch: 0.04, sides: [0], wFrac: 0.5, kind: 'point' });
  const tt = ct + 0.2 * ys;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.rbox(bat, -tw * 0.7, v1 - 0.12, tw * 0.7, v1 - 0.03, tt, 0.14 * ys, wc(trim), { top: wc(slate) });
    cone(c, 0, tt + 0.14 * ys, v1 - 0.075, tw * 0.8, 0.34 * ys, wc(slate), 4, bat);
  });
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.box(bat, 0, tt + 0.14 * ys + 0.34 * ys, v1 - 0.075, 0.012, 0.045, 0.012, wc(P.gold)), c.m);
  for (const k of [-1, 1]) {
    for (const [du, h] of [[0.2, 0.2], [0.34, 0.14]] as const) {
      const u = k * du * Math.min(1.4, hu / 0.5);
      floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, u - 0.035, v1 - 0.1, u + 0.035, v1 - 0.03, ct - 0.01, h * ys + 0.01, wc(stone), { top: wc(trim) }));
      floodWash(lot, FLOOD_CROWN_E, (bat) => cone(c, u, ct + h * ys, v1 - 0.065, 0.045, 0.12 * ys, wc(slate), 4, bat));
    }
  }
  for (const k of [-1, 1]) {
    const u = k * (u1 - 0.05);
    f.rbox(s, u - 0.05, v0 + 0.02, u + 0.05, v0 + 0.12, ct - 0.01, 0.12 * ys + 0.01, wc(stone), { top: wc(trim) });
    cone(c, u, ct + 0.12 * ys, v0 + 0.07, 0.065, 0.14 * ys, wc(slate), 4);
  }
  lantern(c, 0, deck + 0.06, v1 + 0.02);
  detail(f, () => {
    steps(c, 0.16, v1 + 0.004, v1 + 0.07, deck, 0.02, 2, stone);
    f.cyl(s, -hu * 0.45, deck, hv - 0.1, 0.045, 0.012, wc(trim), 10);
    f.cyl(s, -hu * 0.45, deck + 0.012, hv - 0.1, 0.034, 0.004, wc(rgb('#5a98b0')), 10);
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04], [0, hv - 0.05]]);
  for (const k of [-1, 1]) f.tree(k * (hu - 0.2), hv - 0.1, 0.5, lot.r(3963), false, 0.01);
}

/* ------------------------------------------------------------------------------------------ */
/* 26. Palazzo Pubblico, Siena                                                                 */
/* ------------------------------------------------------------------------------------------ */
// Palazzo Pubblico, Siena. Verified: stone lower storey with brick upper crenellated storeys, facade curving slightly
// inward to mirror the Piazza del Campo, campanile (Torre del Mangia) built 1325-1344 with a crown by Lippo Memmi.
// Not verified: tower height (about 87 m from memory), corbelled crown details.
function buildSiena(lot: Lot): void {
  const c = ctx(lot, 349);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#cdbfa6'), rgb('#a99c84'));
  hallFloodlights(c, deck, hu < 0.6 ? 2 : 4);
  const brick = rgb('#b4623f'), stone = rgb('#d9cdb4');
  const u0 = -hu + 0.08, u1 = hu - 0.08, vF = hv - 0.18, vB = vF - Math.max(0.3, hv * 0.55);
  const sag = 0.07;
  const N = 8;
  const fy = (u: number): number => vF - sag * (1 - Math.pow(u / (u1 + 0.001), 2));
  const front: Pt2[] = [];
  for (let i = 0; i <= N; i++) {
    const u = u0 + ((u1 - u0) * i) / N;
    front.push([u, fy(u)]);
  }
  const ringPts: Pt2[] = [...front, [u1, vB], [u0, vB]];
  const gH = 0.12 * ys, uH = 0.2 * ys;
  floodWash(lot, FLOOD_WASH_E, (bat) => {
    emitLoft(f, bat, ringPts, ringPts, deck, deck + gH, wc(stone), wc(rgb('#cfc4ac')), 0, false);
    emitLoft(f, bat, ringPts, ringPts, deck + gH, deck + gH + uH, wc(brick), wc(rgb('#8a8070')), 0, true);
  });
  for (let i = 0; i < N; i++) {
    const a = front[i], b = front[i + 1];
    const la = a[0] + (b[0] - a[0]) * 0.25, lb = a[0] + (b[0] - a[0]) * 0.75;
    const va = a[1] + (b[1] - a[1]) * 0.25, vb = a[1] + (b[1] - a[1]) * 0.75;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    archPane(c, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, -dz / len, dx / len, 0, len * 0.2, deck + 0.02, deck + gH * 0.88, 310 + i, 0.004);
    for (const lv of [0.2, 0.6]) paneBetween(c, la, va, lb, vb, deck + gH + uH * lv, deck + gH + uH * (lv + 0.22), 330 + i * 3 + Math.round(lv * 5), 0.004);
  }
  detail(f, () => {
    for (let i = 0; i < N; i++) {
      const a = front[i], b = front[i + 1];
      for (let k = 0; k < 3; k++) {
        const t = (k + 0.5) / 3;
        f.box(s, a[0] + (b[0] - a[0]) * t, deck + gH + uH, a[1] + (b[1] - a[1]) * t - 0.006, 0.014, 0.016, 0.012, wc(brick));
      }
    }
  });
  // the piazza: pale fan paving in nine wedges that fan out from the facade, with lamps that pool light on it at night
  detail(f, () => {
    const pv = vF + 0.13;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const ua = u0 + (u1 - u0) * t;
      const ub = Math.max(-hu + 0.03, Math.min(hu - 0.03, (u0 + (u1 - u0) * t) * 1.12));
      quadN(c, s, [ua - 0.005, deck + 0.004, fy(ua) + 0.01], [ub - 0.005, deck + 0.004, pv], [ub + 0.005, deck + 0.004, pv], [ua + 0.005, deck + 0.004, fy(ua) + 0.01], [0, 1, 0], wc(rgb('#a99c84')));
    }
  });
  for (let i = 0; i < 5; i++) {
    const lu = u0 + (u1 - u0) * ((i + 0.5) / 5), lv = vF + 0.09;
    lampPost(f, lu, lv, deck, 0.1, c.lit > 0);
    if (c.lit > 0) f.cyl(c.e, lu, deck + 0.0065, lv, 0.07, 0.002, GLOW, 10, 0.07, undefined, 0.5);
  }
  // Torre del Mangia
  const tu = u1 - 0.12, tv = vF - 0.07;
  const th = 0.78 * ys;
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, tu - 0.045, tv - 0.045, tu + 0.045, tv + 0.045, deck, th, wc(brick), { top: wc(stone) }));
  for (let k = 0; k < 6; k++) pane(c, tu, tv + 0.045, 0, 1, -0.008, 0.008, deck + 0.1 + k * 0.1 * ys, deck + 0.15 + k * 0.1 * ys, 350 + k, 0.004);
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.rbox(bat, tu - 0.062, tv - 0.062, tu + 0.062, tv + 0.062, deck + th - 0.07, 0.07, wc(stone));
    f.rbox(bat, tu - 0.05, tv - 0.05, tu + 0.05, tv + 0.05, deck + th, 0.07, wc(brick), { top: wc(rgb('#8a8070')) });
  });
  crenels(c, tu - 0.062, tv - 0.062, tu + 0.062, tv + 0.062, deck + th, wc(stone), 0.012);
  for (const k of [-0.3, 0.3]) archFace(f, s, tu, tv + 0.05, 0, 1, k * 0.1, 0.012, deck + th + 0.005, deck + th + 0.06, wc(rgb('#493e38')), 0, 0.004, 4);
  floodWash(lot, FLOOD_CROWN_E, (bat) => cone(c, tu, deck + th + 0.07, tv, 0.03, 0.08, wc(rgb('#7e8286')), 6, bat));
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 27. University of Virginia Rotunda and Lawn                                                 */
/* ------------------------------------------------------------------------------------------ */
// The Rotunda, University of Virginia (Jefferson, 1822-26; rebuilt by Stanford White after 1895). Verified: modelled on
// the Pantheon, 77 ft (23.5 m) tall and wide, tile dome from 1898-99. Not verified: the Lawn pavilions (modelled as
// brick colonnaded ranges from general knowledge), portico order, dome tone.
function buildUvaRotunda(lot: Lot): void {
  const c = ctx(lot, 353);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#a7b784'), rgb('#8fa06c'));
  const brick = rgb('#a94d37'), white = rgb('#f2eee3');
  const rv = -hv + 0.34, r = Math.min(0.3, hu * 0.32);
  const H = 0.28 * ys;
  f.cyl(s, 0, deck, rv, r, H, wc(brick), 16);
  f.cyl(s, 0, deck + H * 0.46, rv, r + 0.004, 0.012, wc(white), 16);
  f.cyl(s, 0, deck + H, rv, r + 0.008, 0.014, wc(white), 16);
  f.dome(s, 0, deck + H + 0.014, rv, r * 0.85, wc(rgb('#a9aca8')), 16, 4, 0.5);
  f.cyl(c.m, 0, deck + H + 0.014 + r * 0.4, rv, 0.016, 0.02, wc(rgb('#d8d5ca')), 6);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    if (Math.sin(a) > 0.55) continue;
    archPane(c, Math.cos(a) * r, rv + Math.sin(a) * r, Math.cos(a), Math.sin(a), 0, 0.018, deck + H * 0.12, deck + H * 0.4, 360 + i, 0.004);
    pane(c, Math.cos(a) * r, rv + Math.sin(a) * r, Math.cos(a), Math.sin(a), -0.014, 0.014, deck + H * 0.55, deck + H * 0.85, 370 + i, 0.004);
  }
  // portico toward the Lawn
  const pv = rv + r;
  f.rbox(s, -0.15, pv - 0.01, 0.15, pv + 0.1, deck, 0.02, wc(white));
  colonnade(c, -0.15, 0.15, pv + 0.08, deck + 0.02, H * 0.78, 6, 0.012, wc(white));
  f.rbox(s, -0.16, pv - 0.01, 0.16, pv + 0.095, deck + 0.02 + H * 0.78 + 0.008, 0.024, wc(white));
  f.gable(s, 0, deck + 0.02 + H * 0.78 + 0.032, pv + 0.04, 0.32, 0.1, 0.07, wc(white), false, 0.004);
  // the Lawn: two colonnaded ranges with pavilions, facing each other
  const lv0 = pv + 0.14, lv1 = hv - 0.1;
  const lu = Math.min(hu - 0.1, 0.5 + (hu - 0.5) * 0.5);
  for (const k of [-1, 1]) {
    const a = k < 0 ? -lu : lu - 0.12, b = k < 0 ? -lu + 0.12 : lu;
    if (lv1 - lv0 < 0.2) break;
    block(c, a, lv0, b, lv1, deck, 1, brick, white, rgb('#6c7479'), { floorH: 0.1 * ys, cornice: false, bayW: 0.09 });
    const cu = k < 0 ? b + 0.012 : a - 0.012;
    colonnade(c, cu - 0.005, cu + 0.005, lv0, deck, 0.1 * ys, 1, 0.006, wc(white), false);
    const n = Math.max(4, Math.round((lv1 - lv0) / 0.08));
    for (let i = 0; i < n; i++) f.cyl(s, cu, deck, lv0 + ((i + 0.5) / n) * (lv1 - lv0), 0.006, 0.1 * ys, wc(white), 5);
    for (const q of [0.25, 0.7]) {
      const pv0 = lv0 + (lv1 - lv0) * q;
      f.rbox(s, a - 0.012 * (k > 0 ? 1 : 0), pv0, b + 0.012 * (k < 0 ? 1 : 0), pv0 + 0.1, deck + 0.0, 0.13 * ys, wc(brick), { top: wc(rgb('#6c7479')) });
    }
  }
  for (const [u, v] of [[-0.2, (lv0 + lv1) / 2], [0.2, (lv0 + lv1) / 2], [0, lv1 - 0.04]] as const) if (lv1 - lv0 > 0.2) f.tree(u, v, 0.45, lot.r(3964), false, 0.01);
  detail(f, () => {
    steps(c, 0.14, pv + 0.1, pv + 0.17, deck, 0.02, 2, white);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(s, Math.cos(a) * r * 1.01, deck, rv + Math.sin(a) * r * 1.01, 0.012, H, 0.012, wc(white));
    }
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
  lantern(c, 0, deck + 0.04, pv + 0.12);
}

/* ------------------------------------------------------------------------------------------ */
/* 28. Moscow State University main building                                                   */
/* ------------------------------------------------------------------------------------------ */
// Main Building of Moscow State University (Rudnev, 1953). From memory, not verified (the encyclopaedia page could not be
// fetched): about 240 m with the spire and star, 36 floors, a central tower stepping inward in tiers with a clock, four
// wings and lower corner towers, pale stone. Colours and tier proportions are assumptions.
function buildMsu(lot: Lot): void {
  const c = ctx(lot, 359);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#bdb7a8'));
  const stone = rgb('#d3c8ac'), trim = rgb('#e8dfc8'), roof = rgb('#6b8c80');
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.1, v1 = hv - 0.14;
  const fh = 0.1 * ys;
  const cw = (u1 - u0) * 0.2;
  const wingD = Math.max(0.26, (v1 - v0) * 0.4);
  block(c, u0, v0, u1, v0 + wingD, deck, 4, stone, trim, roof, { floorH: fh, wFrac: 0.38 });
  for (const k of [-1, 1]) {
    const a = k < 0 ? u0 : u1 - 0.24, b = k < 0 ? u0 + 0.24 : u1;
    const top = block(c, a, v0 + wingD, b, v1, deck, 4, stone, trim, roof, { floorH: fh, wFrac: 0.38 });
    const mid = (a + b) / 2;
    f.rbox(s, mid - 0.07, v1 - 0.14, mid + 0.07, v1 - 0.02, top - 0.01, 0.2 * ys, wc(stone), { top: wc(trim) });
    f.rbox(s, mid - 0.045, v1 - 0.12, mid + 0.045, v1 - 0.04, top + 0.19 * ys, 0.1 * ys, wc(trim), { top: wc(roof) });
    cone(c, mid, top + 0.29 * ys, v1 - 0.08, 0.05, 0.12 * ys, wc(roof), 4);
  }
  // tiered central tower
  const base = deck + fh * 4 + 0.025;
  const tv = (v0 + v1) / 2;
  const tiers: [number, number][] = [[cw, 0.22], [cw * 0.78, 0.18], [cw * 0.58, 0.16], [cw * 0.4, 0.14]];
  let y = base;
  tiers.forEach(([w, h], i) => {
    const hh = h * ys;
    f.rbox(s, -w, tv - w * 0.8, w, tv + w * 0.8, y - (i ? 0.004 : 0.02), hh + (i ? 0.004 : 0.02), wc(i % 2 ? trim : stone), { top: wc(roof) });
    windowRow(c, -w, tv - w * 0.8, w, tv + w * 0.8, y + hh * 0.2, y + hh * 0.8, { key: 380 + i * 20, pitch: 0.05, wFrac: 0.5, sides: [0, 1, 3] });
    y += hh;
  });
  clockFace(f, 0, tv + cw * 0.4 * 0.8, 0, 1, y - 0.05, 0.022, c.lit > 0);
  cone(c, 0, y, tv, cw * 0.22, 0.34 * ys, wc(rgb('#7ea396')), 6, c.m);
  f.box(c.m, 0, y + 0.34 * ys, tv, 0.03, 0.04, 0.012, wc(P.gold));
  for (const k of [-1, 1]) {
    f.rbox(s, k * (cw + 0.08) - 0.045, tv - 0.05, k * (cw + 0.08) + 0.045, tv + 0.05, base - 0.01, 0.26 * ys, wc(stone), { top: wc(trim) });
    cone(c, k * (cw + 0.08), base + 0.25 * ys, tv, 0.045, 0.1 * ys, wc(roof), 4);
  }
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04], [0, hv - 0.05]]);
  f.rbox(s, -0.12, v1, 0.12, v1 + 0.08, deck, 0.02, wc(trim));
  detail(f, () => {
    steps(c, 0.11, v1 + 0.08, v1 + 0.14, deck, 0.02, 2, trim);
    for (const k of [-1, 1]) {
      f.box(s, k * cw * 0.65, base, tv + cw * 0.55, 0.016, 0.2 * ys, 0.016, wc(trim));
      f.cyl(s, k * 0.24, deck, hv - 0.08, 0.04, 0.012, wc(trim), 8);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 29. Bauhaus building, Dessau                                                                */
/* ------------------------------------------------------------------------------------------ */
// Bauhaus Dessau (Gropius, 1925-26). From memory, not verified (the page could not be fetched): white rendered flat-roofed
// wings in a pinwheel plan, a three-storey fully glazed workshop wing, a studio block with balconies, and an elevated
// bridge wing over the road. Heights and plan are simplified.
function buildBauhaus(lot: Lot): void {
  const c = ctx(lot, 367);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b9b6ac'));
  const white = rgb('#eeeae0'), trim = rgb('#d6d2c6');
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.1;
  const fh = 0.1 * ys;
  const ww = (u1 - u0) * 0.58;
  curtain(c, rectRing(u0, v0, u0 + ww, v0 + 0.3), deck, 0.3 * ys, 3, rgb('#e6e3d9'), rgb('#6c8ea4'), rgb('#e6e3d9'));
  const sx = u1 - 0.22;
  const st = block(c, sx, v0 + 0.1, u1, v0 + 0.34, deck, 5, white, trim, rgb('#9a9a96'), { floorH: fh, wFrac: 0.5, cornice: false });
  detail(f, () => {
    for (let k = 1; k < 5; k++) f.rbox(s, sx - 0.01, v0 + 0.34, sx + 0.12, v0 + 0.37, deck + k * fh - 0.006, 0.012, wc(trim));
  });
  void st;
  // bridge wing across the street gap and the vocational school wing
  const gapU0 = u0 + ww, gapU1 = sx;
  if (gapU1 - gapU0 > 0.06) block(c, gapU0, v0 + 0.02, gapU1, v0 + 0.2, deck + fh * 1.6, 2, white, trim, rgb('#9a9a96'), { floorH: fh, wFrac: 0.7, cornice: false, shopSides: [] });
  f.rbox(s, gapU0, v0, gapU1, v0 + 0.22, deck + 0.0, 0.004, wc(rgb('#4a4d52')));
  const vw = Math.min(0.22, (u1 - u0) * 0.22);
  block(c, u0, v0 + 0.3, u0 + vw, hv - 0.32, deck, 2, white, trim, rgb('#9a9a96'), { floorH: fh, wFrac: 0.7, cornice: false, bayW: 0.08 });
  // schoolyard markings
  const yu0 = u0 + vw + 0.1, yu1 = u1 - 0.05, yv0 = v0 + 0.5, yv1 = hv - 0.05;
  if (yu1 - yu0 > 0.3 && yv1 - yv0 > 0.2) {
    f.flat(s, yu0, yv0, yu1, yv1, deck + 0.0015, wc(rgb('#7a8f9c')));
    f.flat(s, yu0 + 0.02, yv0 + 0.02, yu1 - 0.02, yv0 + 0.026, deck + 0.003, CHALK);
    f.flat(s, yu0 + 0.02, yv1 - 0.026, yu1 - 0.02, yv1 - 0.02, deck + 0.003, CHALK);
    f.flat(s, yu0 + 0.02, yv0 + 0.026, yu0 + 0.026, yv1 - 0.026, deck + 0.003, CHALK);
    f.flat(s, yu1 - 0.026, yv0 + 0.026, yu1 - 0.02, yv1 - 0.026, deck + 0.003, CHALK);
    f.flat(s, (yu0 + yu1) / 2 - 0.003, yv0 + 0.026, (yu0 + yu1) / 2 + 0.003, yv1 - 0.026, deck + 0.003, CHALK);
  }
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
  lantern(c, u0 + 0.05, deck + 0.02, v0 + 0.32, 0.012);
}

/* ------------------------------------------------------------------------------------------ */
/* 30. Hospital de Sant Pau                                                                    */
/* ------------------------------------------------------------------------------------------ */
// Hospital de Sant Pau, Barcelona (Domenech i Montaner, Modernisme, 1901-1930). Verified: the largest Art Nouveau
// complex, 12 pavilions linked by underground galleries inside a green space. Not verified (page lacked it): brick and
// ceramic-tile colours, the clock-tower administration building, the rotated grid (the pavilions are laid on the lot grid).
function buildSantPau(lot: Lot): void {
  const c = ctx(lot, 373);
  const { f, s, hu, hv, ys, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#98b172')));
  const brick = rgb('#c4724a'), cream = rgb('#efe0c0');
  const fh = 0.1 * ys;
  const av1 = hv - 0.14, av0 = av1 - 0.26;
  const u0 = -hu + 0.07, u1 = hu - 0.07;
  const top = block(c, u0, av0, u1, av1, 0.008, 3, brick, cream, rgb('#5a8f93'), { floorH: fh, wFrac: 0.44 });
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(s, u0 + ((i + 0.5) / 6) * (u1 - u0), top + 0.002, av1 - 0.006, 0.02, 0.016, 0.01, wc(cream));
  });
  const tw = 0.08;
  f.rbox(s, -tw, av1 - 0.2, tw, av1 - 0.06, top - 0.01, 0.22 * ys, wc(brick), { top: wc(cream) });
  pane(c, 0, av1 - 0.06, 0, 1, -0.02, 0.02, top + 0.05, top + 0.15 * ys, 390, 0.004);
  clockFace(f, 0, av1 - 0.06, 0, 1, top + 0.18 * ys, 0.022, c.lit > 0);
  lathe(c, s, 0, av1 - 0.13, [[top + 0.21 * ys, 0.08], [top + 0.27 * ys, 0.07], [top + 0.36 * ys, 0.03], [top + 0.4 * ys, 0]], 8, (i, j) => wc((i + j) % 2 ? rgb('#2f86a0') : rgb('#efe6cf')));
  // pavilions on the lawn behind, with tiled domes
  const cols = hu > 0.8 ? 3 : 2, rows = hv > 0.8 ? 2 : 1;
  const domeCols: RGB[] = [rgb('#2f86a0'), rgb('#d8b24a'), rgb('#e9e4d2')];
  let n = 0;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const u = (i - (cols - 1) / 2) * ((u1 - u0) / cols), v = av0 - 0.2 - j * 0.38;
      if (v - 0.14 < -hv + 0.06) continue;
      const w = 0.12, d = 0.1;
      f.rbox(s, u - w, v - d, u + w, v + d, 0.008, 0.16 * ys, wc(brick), { top: wc(cream) });
      windowRow(c, u - w, v - d, u + w, v + d, 0.04, 0.12 * ys, { key: 400 + n * 10, pitch: 0.06, wFrac: 0.5, kind: 'arch' });
      f.cyl(s, u, 0.008 + 0.16 * ys, v, 0.06, 0.03, wc(cream), 8);
      bulb(c, u, 0.008 + 0.19 * ys, v, 0.07, 0.07, wc(domeCols[n % 3]), wc(domeCols[(n + 1) % 3]), 8, 0);
      n++;
    }
  }
  // emergency lane and ambulance at the front
  const eu = u1 - 0.14;
  for (const k of [-1, 1]) f.flat(s, eu + k * 0.07 - 0.003, av1 + 0.02, eu + k * 0.07 + 0.003, hv - 0.025, 0.0095, ROAD_YELLOW);
  f.flat(s, eu - 0.07, av1 + 0.02, eu + 0.07, hv - 0.025, 0.0085, wc(rgb('#a9a79f')));
  detail(f, () => {
    f.box(s, eu, 0.0095 + 0.012, hv - 0.07, 0.07, 0.04, 0.11, wc(WHITE));
    f.face(s, eu, hv - 0.015, 0, 1, -0.03, 0.03, 0.03, 0.04, wc(rgb('#d8241f')), 0, 0.003);
    f.box(s, eu - 0.0, 0.0095 + 0.052, hv - 0.07, 0.02, 0.006, 0.02, wc(rgb('#d8241f')));
  });
  const cu = -u1 + 0.14;
  f.flat(s, cu - 0.03, av1 + 0.02, cu + 0.03, av1 + 0.08, 0.0105, wc(WHITE));
  f.flat(s, cu - 0.008, av1 + 0.03, cu + 0.008, av1 + 0.07, 0.0115, wc(rgb('#d8241f')));
  f.flat(s, cu - 0.02, av1 + 0.042, cu + 0.02, av1 + 0.058, 0.0115, wc(rgb('#d8241f')));
  lamps(c, 0.008, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 31. Vitra Fire Station                                                                      */
/* ------------------------------------------------------------------------------------------ */
// Vitra Fire Station, Weil am Rhein (Zaha Hadid, 1991-93). Verified: exposed in-situ reinforced concrete, sharply angled
// planar surfaces, 852 m2, her first built project, built for the Vitra campus after a 1981 fire. Not verified:
// cantilever shape and bay layout (simplified to three splayed concrete blades with a glazed slit).
function buildVitraFire(lot: Lot): void {
  const c = ctx(lot, 379);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#a7a8a2'), rgb('#8d8f89'));
  const conc = wc(rgb('#bbbab3')), concDk = wc(rgb('#9c9b95'));
  const u0 = -hu + 0.08, u1 = hu - 0.08, v1 = hv - 0.28, v0 = v1 - Math.max(0.32, hv * 0.5);
  const H = 0.17 * ys;
  const y = deck;
  // three blades: floor-to-roof slabs whose roofs are tilted planes that overshoot the walls
  const blades: [number, number, number, number, number][] = [
    [u0, v0, u0 + (u1 - u0) * 0.45, v1, 1],
    [u0 + (u1 - u0) * 0.36, v0 + 0.05, u1, v1 - 0.06, -1],
    [u0 + (u1 - u0) * 0.2, v0 + 0.02, u1 - 0.1, v0 + 0.14, 0],
  ];
  blades.forEach(([a, b, d, e, lean], i) => {
    const h = H * (1 + 0.18 * i);
    f.rbox(s, a, b, d, e, y, h, i % 2 ? concDk : conc, { top: i % 2 ? conc : concDk });
    const prow = 0.1 * lean;
    // tilted roof wedge cantilevered past the front wall
    quadN(c, s, [a, y + h, e], [d, y + h, e], [d, y + h + 0.05, e + 0.1 + prow], [a, y + h + 0.012, e + 0.1], [0, 1, 0.4], concDk);
    triN(c, s, [a, y + h, e], [a, y + h + 0.012, e + 0.1], [a, y + h, e + 0.1 - 0.0], [-1, 0, 0], conc);
    triN(c, s, [d, y + h, e], [d, y + h + 0.05, e + 0.1 + prow], [d, y + h, e + 0.1], [1, 0, 0], conc);
  });
  // three red roll-up bay doors in the front blade, each with a lit vision panel, and a strip of windows above them
  const bw = (u1 - u0) * 0.45;
  const dgap = 0.016;
  const dw = (bw * 0.92 - dgap * 2) / 3;
  const red = wc(rgb('#c62f24'));
  for (let k = 0; k < 3; k++) {
    const da = u0 + bw * 0.04 + k * (dw + dgap), db = da + dw;
    f.face(s, 0, v1, 0, 1, da, db, y + 0.004, y + H * 0.62, red, 0, 0.014);
    pane(c, 0, v1, 0, 1, da + dw * 0.18, db - dw * 0.18, y + H * 0.4, y + H * 0.56, 410 + k, 0.02, rgb('#587084'));
    detail(f, () => {
      for (const q of [0.12, 0.2, 0.28]) f.face(s, 0, v1, 0, 1, da + 0.004, db - 0.004, y + H * q, y + H * q + 0.005, wc(rgb('#9e3028')), 0, 0.018);
    });
  }
  for (let k = 0; k < 4; k++) {
    const wa = u0 + bw * 0.05 + k * (bw * 0.9 / 4);
    pane(c, 0, v1, 0, 1, wa, wa + bw * 0.9 / 4 - 0.016, y + H * 0.7, y + H * 0.88, 420 + k, 0.012, rgb('#587084'));
  }
  // hose-drying tower: a tall concrete shaft with a red crown and a lit slit
  const tu0 = u1 - 0.1, tu1 = u1 - 0.02, tv0 = v1 - 0.055, tv1 = v1 + 0.035;
  const th = H * 2.5;
  f.rbox(s, tu0, tv0, tu1, tv1, y, th - 0.012, concDk, { top: conc });
  f.rbox(s, tu0 - 0.006, tv0 - 0.006, tu1 + 0.006, tv1 + 0.006, y + th - 0.05, 0.05, red, { top: wc(rgb('#9e3028')) });
  pane(c, (tu0 + tu1) / 2, tv1, 0, 1, -0.012, 0.012, y + th * 0.3, y + th * 0.78, 430, 0.006, rgb('#587084'));
  // engine apron: keep-clear line along the street and lanes from the doors
  const ay = deck + 0.0015;
  f.flat(s, u0, v1 + 0.11, u1, hv - 0.025, ay, wc(rgb('#a9a79f')));
  const w = u1 - u0;
  const dashes = Math.max(4, Math.round(w / 0.07));
  for (let i = 0; i < dashes; i += 2) f.flat(s, u0 + (i / dashes) * w, hv - 0.047, u0 + ((i + 1) / dashes) * w, hv - 0.028, ay + 0.0015, ROAD_YELLOW);
  detail(f, () => {
    for (const k of [0.15, 0.4]) for (const e of [-1, 1]) f.flat(s, u0 + w * k + e * 0.05 - 0.003, v1 + 0.12, u0 + w * k + e * 0.05 + 0.003, hv - 0.052, ay + 0.0015, ROAD_YELLOW);
    fireEngine(c, u0 + w * 0.15 + 0.0, hv - 0.2, ay);
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
  lantern(c, u0 + 0.05, y + 0.02, v1 + 0.0, 0.016);
}

/* ------------------------------------------------------------------------------------------ */
/* 32. Philadelphia Police Headquarters (the Roundhouse)                                       */
/* ------------------------------------------------------------------------------------------ */
// Philadelphia Police Headquarters, "the Roundhouse" (Geddes Brecher Qualls Cunningham, 1963). From memory, not verified
// (page could not be fetched): two interlocking curved concrete drums with ribbed precast panels, about six storeys.
// Heights and radii are assumptions.
function buildRoundhouse(lot: Lot): void {
  const c = ctx(lot, 383);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#aeb0ab'), rgb('#92948f'));
  const r1 = Math.min(0.28, hu * 0.3), r2 = r1 * 0.85;
  const cu1 = -r1 * 0.5, cu2 = r2 * 0.8, cv = -0.08;
  const h1 = 0.52 * ys, h2 = 0.42 * ys;
  curtain(c, regularRing(18, r1, r1, 0, cu1, cv), deck, h1, 5, rgb('#d8d6cf'), rgb('#5d7482'), rgb('#cfcdc6'));
  curtain(c, regularRing(16, r2, r2, 0.1, cu2 + r1 * 0.5, cv + 0.02), deck, h2, 4, rgb('#cdcbc4'), rgb('#5d7482'), rgb('#cfcdc6'));
  detail(f, () => {
    for (let i = 0; i < 18; i++) {
      const a = -(i / 18) * Math.PI * 2;
      f.box(s, cu1 + Math.cos(a) * (r1 + 0.008), deck, cv + Math.sin(a) * (r1 + 0.008), 0.012, h1, 0.012, wc(rgb('#cfcdc6')));
    }
    // police radio mast with cross-arms on the taller drum, and a blue lamp each side of the link's door
    const top = deck + h1;
    f.box(c.lot.f.b.m, cu1, top + 0.004, cv, 0.01, 0.085, 0.01, wc(rgb('#8a9096')));
    for (const [dy, w] of [[0.045, 0.06], [0.07, 0.04]]) f.box(c.lot.f.b.m, cu1, top + dy, cv, w, 0.006, 0.006, wc(rgb('#b6bcc2')));
    for (const k of [-1, 1]) {
      f.box(c.lot.f.b.m, k * 0.055, deck, cv + 0.132, 0.008, 0.06, 0.008, wc(rgb('#4a4e54')));
      f.box(c.lit > 0 ? c.lot.f.b.e : s, k * 0.055, deck + 0.061, cv + 0.132, 0.018, 0.02, 0.018, c.lit > 0 ? rgb('#4f8cff') : wc(PATROL_BLUE), c.lit > 0 ? { e: 2.7 } : {});
    }
  });
  f.rbox(s, -r1 - 0.2, cv - 0.12, r2 * 1.8 + r1 * 0.5, cv + 0.12, deck, 0.05, wc(rgb('#c8c6bf')), { top: wc(rgb('#9a9c98')) });
  // patrol bays on the forecourt
  const deckY = deck + 0.0015;
  const patrols = Math.min(4, Math.floor(hu / 0.22));
  const bu0 = -patrols * 0.06, bv0 = hv - 0.15;
  for (let i = 0; i < patrols; i++) {
    const u = bu0 + i * 0.12 + 0.06 - 0.0;
    f.flat(s, u - 0.054, bv0, u + 0.054, hv - 0.024, deckY, wc(PATROL_BLUE));
  }
  for (let i = 0; i <= patrols; i++) {
    const u = bu0 + i * 0.12;
    f.flat(s, u - 0.003 + 0.0, bv0 + 0.002, u + 0.003, hv - 0.026, deckY + 0.0015, CHALK);
  }
  detail(f, () => {
    for (let i = 0; i < patrols; i += 2) patrolCar(c, bu0 + i * 0.12 + 0.06, hv - 0.08, deckY);
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
  lantern(c, 0, deck + 0.05, cv + 0.12, 0.014);
}

/* ------------------------------------------------------------------------------------------ */
/* 33. Seattle Central Library                                                                 */
/* ------------------------------------------------------------------------------------------ */
// Seattle Central Library (Koolhaas / OMA with LMN, 2004). Verified: 11 floors, 60 m architectural height, glass and steel,
// several discrete floating platforms wrapped in a steel net around a glass skin, a red fourth floor. Not verified:
// the number of platforms (five modelled), the diamond pattern (drawn as diagonal bracing).
function buildSeattleLibrary(lot: Lot): void {
  const c = ctx(lot, 389);
  const { f, s, m, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b7b8b4'));
  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.1, v1 = hv - 0.14;
  const W = u1 - u0, D = v1 - v0;
  const plates: [number, number, number, number, number, RGB][] = [
    [0.0, 0.0, 0.8, 0.9, 0.12, rgb('#6f93a8')],
    [0.1, 0.05, 1.0, 0.8, 0.12, rgb('#7aa0a8')],
    [0.0, 0.1, 0.7, 0.88, 0.1, rgb('#c24a3f')],
    [0.28, 0.0, 0.95, 0.85, 0.12, rgb('#6f93a8')],
    [0.12, 0.12, 0.62, 0.72, 0.14, rgb('#7aa0a8')],
  ];
  let y = deck;
  plates.forEach(([a, b, d, e, h, col], i) => {
    const hh = h * ys * 1.5;
    const ua = u0 + W * a, ub = u0 + W * d, va = v0 + D * b, vb = v0 + D * e;
    const yy = curtain(c, rectRing(ua, va, ub, vb), y, hh, 2, rgb('#59636b'), col, rgb('#8c969c'));
    detail(f, () => {
      const n = Math.max(2, Math.round((ub - ua) / 0.16));
      for (let k = 0; k < n; k++) {
        const x0 = ua + ((ub - ua) * k) / n, x1 = ua + ((ub - ua) * (k + 1)) / n;
        emitStrut(f, m, [x0, y + 0.01, vb + 0.006], [x1, yy - 0.01, vb + 0.006], 0.0028, wc(rgb('#a5adb3')));
        emitStrut(f, m, [x1, y + 0.01, vb + 0.006], [x0, yy - 0.01, vb + 0.006], 0.0028, wc(rgb('#a5adb3')));
      }
    });
    y = yy + (i % 2 ? 0.006 : 0.004);
  });
  f.rbox(s, u0 + W * 0.16, v0 + D * 0.16, u0 + W * 0.5, v0 + D * 0.4, y - 0.002, 0.04, wc(rgb('#8c969c')));
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
  bench(f, 0.2, hv - 0.09, true, deck);
}

/* ------------------------------------------------------------------------------------------ */
/* 34. Royal Courts of Justice                                                                 */
/* ------------------------------------------------------------------------------------------ */
// Royal Courts of Justice, London (G. E. Street, opened 1882, Victorian Gothic Revival). Verified: Portland stone and red
// brick with granite, marble and red sandstone dressings, central arched doorway in a stepped-back centre, flanking
// lancet-windowed towers, a tall clock tower with a pyramidal roof at the east end of the Strand front, rose window and
// flèche on the gable, Great Hall behind. Not verified: facade length, tower count.
function buildRoyalCourts(lot: Lot): void {
  const c = ctx(lot, 397);
  const { f, s, hu, hv, ys, wc } = c;
  const deck = plaza(c, rgb('#b9b3a4'));
  const stone = rgb('#d6cfbc'), trim = rgb('#e8e1cf'), slate = rgb('#4e5862'), brick = rgb('#a24a3a');
  const u0 = -hu + 0.05, u1 = hu - 0.05, v1 = hv - 0.15, v0 = v1 - Math.max(0.4, hv * 0.75);
  const fh = 0.1 * ys;
  const top = block(c, u0, v0, u1, v1, deck, 3, stone, trim, slate, { floorH: fh, wFrac: 0.4, cornice: false });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.09 * ys, wc(slate), { kind: 'gable', ridgeU: true, overhang: 0.008, seed: c.seed });
  void brick;
  // central stepped-back gable and portal
  const cw = 0.2;
  f.rbox(s, -cw, v1 - 0.01, cw, v1 + 0.05, deck, fh * 3 + 0.1, wc(trim), { top: wc(stone) });
  f.tri(s, [-cw, deck + fh * 3 + 0.1, v1 + 0.051], [cw, deck + fh * 3 + 0.1, v1 + 0.051], [0, deck + fh * 3 + 0.26, v1 + 0.051], wc(trim));
  glazeRose(c, 0, v1 + 0.05, deck + fh * 3 + 0.1, 0.035);
  archFace(f, s, 0, v1 + 0.05, 0, 1, 0, 0.07, deck, deck + 0.22, wc(rgb('#463f3b')), 0, 0.004, 3);
  cone(c, 0, deck + fh * 3 + 0.26, v1 + 0.02, 0.012, 0.1, wc(slate), 4, c.m);
  steps(c, 0.1, v1 + 0.052, v1 + 0.12, deck, 0.03, 3, rgb('#d4cdbb'));
  for (const k of [-1, 1]) {
    const tu = k * (cw + 0.09);
    f.rbox(s, tu - 0.05, v1 - 0.06, tu + 0.05, v1 + 0.03, deck, fh * 3 + 0.18 * ys, wc(stone), { top: wc(trim) });
    windowRow(c, tu - 0.05, v1 - 0.06, tu + 0.05, v1 + 0.03, deck + 0.12, deck + fh * 3 + 0.1 * ys, { key: 440 + k * 6, pitch: 0.04, wFrac: 0.4, kind: 'point', sides: [0] });
    cone(c, tu, deck + fh * 3 + 0.18 * ys, v1 - 0.015, 0.058, 0.12 * ys, wc(slate), 4);
  }
  const ku = u1 - 0.08;
  f.rbox(s, ku - 0.06, v1 - 0.12, ku + 0.06, v1 - 0.0, top - 0.01, 0.3 * ys, wc(stone), { top: wc(trim) });
  windowRow(c, ku - 0.06, v1 - 0.12, ku + 0.06, v1, top + 0.05, top + 0.2 * ys, { key: 460, pitch: 0.05, wFrac: 0.4, kind: 'point', sides: [0, 1, 3] });
  clockFace(f, ku, v1, 0, 1, top + 0.23 * ys, 0.02, c.lit > 0);
  cone(c, ku, top + 0.3 * ys, v1 - 0.06, 0.085, 0.18 * ys, wc(slate), 4);
  detail(f, () => {
    for (let i = -2; i <= 2; i++) {
      const pu = i * (u1 - u0) * 0.22;
      if (Math.abs(pu) < cw + 0.02) continue;
      f.box(s, pu, deck, v1 + 0.006, 0.014, fh * 3, 0.012, wc(trim));
    }
    for (const k of [-1, 1]) f.box(s, k * 0.12, deck, v1 + 0.13, 0.02, 0.04, 0.02, wc(trim));
  });
  lamps(c, deck, [[-hu + 0.06, hv - 0.04], [hu - 0.06, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* 35. Gracie Mansion                                                                          */
/* ------------------------------------------------------------------------------------------ */
// Gracie Mansion, New York (Archibald Gracie, 1799, Federal style). Verified: two-storey wooden clapboard house with a
// porch along the south and east sides, cream with green shutters originally, on the highest point of Carl Schurz Park
// above Hell Gate, Susan B. Wagner wing (neo-Georgian, 1966). Not verified: roof shape (hip assumed).
function buildGracieMansion(lot: Lot): void {
  const c = ctx(lot, 401);
  const { f, s, m, hu, hv, ys, wc } = c;
  const deck = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#79a850')));
  const cream = rgb('#efe0b0'), green = rgb('#3f6a4a'), white = rgb('#f4f1e8');
  const w = Math.min(0.34, hu * 0.5), d = 0.17;
  const cv = -0.02;
  const fh = 0.11 * ys;
  const top = block(c, -w, cv - d, w, cv + d, deck, 2, cream, white, rgb('#6d6a62'), { floorH: fh, wFrac: 0.36, cornice: false, bayW: 0.1 });
  pitchedRoof(f, -w, cv - d, w, cv + d, top, 0.11 * ys, wc(rgb('#6d6a62')), { kind: 'hip', overhang: 0.016, seed: c.seed, chimney: true });
  detail(f, () => {
    for (const sd of sidesOf(-w, cv - d, w, cv + d)) {
      if (sd.d === 2) continue;
      const n = Math.max(2, Math.round(sd.w / 0.1));
      for (let i = 0; i < n; i++) {
        const t = -sd.w / 2 + ((i + 0.5) / n) * sd.w;
        for (const k of [-0.035, 0.035]) f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, t + k - 0.006, t + k + 0.006, deck + fh * 1.15, deck + fh * 1.75, wc(green), 0, 0.005);
      }
    }
  });
  // porch on the front and right
  const py = deck + 0.012;
  f.rbox(s, -w - 0.03, cv + d, w + 0.03, cv + d + 0.07, deck, 0.012, wc(white));
  f.rbox(s, -w - 0.03, cv + d - 0.0, w + 0.03, cv + d + 0.07, deck + fh * 1.0 + 0.012, 0.012, wc(white));
  for (let i = 0; i < 8; i++) f.cyl(s, -w + ((w * 2) * i) / 7, py, cv + d + 0.06, 0.006, fh * 1.0, wc(white), 5);
  archFace(f, s, 0, cv + d, 0, 1, 0, 0.022, py, py + 0.08, wc(green), 0, 0.005, 4);
  // annex wing
  block(c, w, cv - d * 0.8, w + 0.2, cv + d * 0.2, deck, 1, rgb('#b5503e'), white, rgb('#6d6a62'), { floorH: fh, cornice: false, bayW: 0.09 });
  // fence and drive
  detail(f, () => {
    const n = Math.max(6, Math.round(hu * 2 / 0.08));
    for (let i = 0; i < n; i++) {
      if (Math.abs(-hu + 0.06 + ((hu * 2 - 0.12) * i) / (n - 1)) < 0.08) continue;
      f.box(m, -hu + 0.06 + ((hu * 2 - 0.12) * i) / (n - 1), deck, hv - 0.04, 0.006, 0.03, 0.006, wc(white));
    }
  });
  f.flat(s, -0.05, cv + d + 0.08, 0.05, hv - 0.02, deck + 0.0015, wc(rgb('#c9bfa6')));
  f.tree(-hu + 0.15, hv - 0.2, 0.55, lot.r(3965), false, deck);
  f.tree(hu - 0.15, -hv + 0.2, 0.6, lot.r(3966), false, deck);
  lamps(c, deck, [[-0.08, hv - 0.04], [0.08, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Registry                                                                                    */
/* ------------------------------------------------------------------------------------------ */
export const GLOBAL_CIVIC_DESIGNS: readonly RealWorldDesign[] = [
  { id: 'pompidou_pipe_museum', structure: 'art_museum', label: 'Inside-out pipe museum', inspiredBy: 'Centre Pompidou, Paris', minEra: 4, build: buildPompidou },
  { id: 'dome_of_stars_museum', structure: 'art_museum', label: 'Star-dome island museum', inspiredBy: 'Louvre Abu Dhabi, Abu Dhabi', minEra: 5, minArea: 4, build: buildLouvreAbuDhabi },
  { id: 'pergamon_court_museum', structure: 'museum', label: 'Three-wing court museum', inspiredBy: 'Pergamon Museum, Berlin', minEra: 3, minArea: 4, build: buildPergamon },
  { id: 'rijks_gate_museum', structure: 'museum', label: 'Brick gate-passage museum', inspiredBy: 'Rijksmuseum, Amsterdam', minEra: 3, minArea: 4, build: buildRijks },
  { id: 'terracotta_nature_museum', structure: 'natural_history_museum', label: 'Terracotta twin-tower museum', inspiredBy: 'Natural History Museum, London', minEra: 3, build: buildNaturalHistory },
  { id: 'garnier_opera_house', structure: 'opera_house', label: 'Domed gilded opera house', inspiredBy: 'Palais Garnier, Paris', minEra: 3, build: buildGarnier },
  { id: 'fjord_ramp_opera', structure: 'opera_house', label: 'Marble ramp opera house', inspiredBy: 'Oslo Opera House, Oslo', minEra: 5, minArea: 4, build: buildOsloOpera },
  { id: 'albert_oval_hall', structure: 'arena', label: 'Brick oval concert hall', inspiredBy: 'Royal Albert Hall, London', minEra: 3, build: buildAlbertHall },
  { id: 'wembley_arch_stadium', structure: 'stadium', label: 'Great-arch stadium', inspiredBy: 'Wembley Stadium, London', minEra: 5, minArea: 4, build: buildWembley },
  { id: 'lattice_nest_stadium', structure: 'stadium', label: 'Steel-nest stadium', inspiredBy: 'Beijing National Stadium, Beijing', minEra: 5, minArea: 4, build: buildBirdsNest },
  { id: 'hollywood_shell_bowl', structure: 'amphitheater', label: 'Hillside shell bowl', inspiredBy: 'Hollywood Bowl, Los Angeles', minEra: 4, build: buildHollywoodBowl },
  { id: 'chartres_unequal_spires', structure: 'cathedral', label: 'Unequal-spire cathedral', inspiredBy: 'Chartres Cathedral, Chartres', minEra: 1, build: buildChartres },
  { id: 'basil_onion_domes', structure: 'cathedral', label: 'Striped onion-dome cathedral', inspiredBy: "Saint Basil's Cathedral, Moscow", minEra: 1, build: buildStBasil },
  { id: 'heaven_blue_hall', structure: 'shrine', label: 'Blue triple-roof temple', inspiredBy: 'Temple of Heaven, Beijing', minEra: 1, build: buildTempleOfHeaven },
  { id: 'golden_pond_pavilion', structure: 'shrine', label: 'Gold pavilion on a pond', inspiredBy: 'Kinkaku-ji, Kyoto', minEra: 1, build: buildKinkakuji },
  { id: 'smeaton_oak_lighthouse', structure: 'lighthouse', label: 'Oak-curve granite lighthouse', inspiredBy: "Smeaton's Tower (Eddystone Lighthouse), Plymouth", minEra: 1, build: buildEddystone },
  { id: 'needle_saucer_tower', structure: 'observation_tower', label: 'Hourglass saucer tower', inspiredBy: 'Space Needle, Seattle', minEra: 4, maxArea: 4, build: buildSpaceNeedle },
  { id: 'sphere_tv_tower', structure: 'observation_tower', label: 'Silver-sphere TV tower', inspiredBy: 'Berliner Fernsehturm, Berlin', minEra: 4, maxArea: 4, build: buildFernsehturm },
  { id: 'antwerp_dome_terminus', structure: 'train_station', label: 'Domed terminus with glass shed', inspiredBy: 'Antwerpen-Centraal, Antwerp', minEra: 3, build: buildAntwerp },
  { id: 'helsinki_granite_station', structure: 'train_station', label: 'Granite clock-tower station', inspiredBy: 'Helsinki Central Station, Helsinki', minEra: 3, build: buildHelsinki },
  { id: 'guimard_green_entrance', structure: 'metro_station', label: 'Green iron metro entrance', inspiredBy: 'Metro entrances by Hector Guimard, Paris', minEra: 3, build: buildGuimardMetro },
  { id: 'star_spire_metro_hall', structure: 'metro_station', label: 'Star-spire metro hall', inspiredBy: 'Komsomolskaya (Koltsevaya line), Moscow', minEra: 4, build: buildKomsomolskaya },
  { id: 'bayfront_clock_ferry', structure: 'ferry_terminal', label: 'Arcaded clock-tower ferry terminal', inspiredBy: 'Ferry Building, San Francisco', minEra: 3, build: buildFerryBuilding },
  { id: 'paris_renaissance_hall', structure: 'town_hall', label: 'Statued pavilion town hall', inspiredBy: 'Hotel de Ville, Paris', minEra: 3, build: buildHotelDeVille },
  { id: 'vienna_gothic_rathaus', structure: 'town_hall', label: 'Gothic five-tower town hall', inspiredBy: 'Rathaus, Vienna', minEra: 3, minArea: 4, build: buildViennaRathaus },
  { id: 'siena_curved_palazzo', structure: 'town_hall', label: 'Curved palazzo with slender tower', inspiredBy: 'Palazzo Pubblico, Siena', minEra: 1, build: buildSiena },
  { id: 'rotunda_lawn_university', structure: 'university', label: 'Rotunda and colonnaded lawn', inspiredBy: 'The Rotunda, University of Virginia, Charlottesville', minEra: 3, minArea: 4, build: buildUvaRotunda },
  { id: 'stepped_spire_university', structure: 'university', label: 'Stepped-tower university', inspiredBy: 'Main Building, Moscow State University, Moscow', minEra: 4, minArea: 4, build: buildMsu },
  { id: 'pinwheel_glass_school', structure: 'school', label: 'Pinwheel glass-wing school', inspiredBy: 'Bauhaus Building, Dessau', minEra: 4, build: buildBauhaus },
  { id: 'tiled_dome_pavilion_hospital', structure: 'hospital', label: 'Tiled-dome pavilion hospital', inspiredBy: 'Hospital de Sant Pau, Barcelona', minEra: 3, minArea: 4, build: buildSantPau },
  { id: 'concrete_blade_fire_station', structure: 'fire_station', label: 'Concrete-blade fire station', inspiredBy: 'Vitra Fire Station, Weil am Rhein', minEra: 5, build: buildVitraFire },
  { id: 'twin_drum_police_hq', structure: 'police_station', label: 'Twin-drum police headquarters', inspiredBy: 'Police Headquarters (the Roundhouse), Philadelphia', minEra: 4, build: buildRoundhouse },
  { id: 'floating_platform_library', structure: 'library', label: 'Floating-platform glass library', inspiredBy: 'Seattle Central Library, Seattle', minEra: 5, build: buildSeattleLibrary },
  { id: 'gothic_strand_courts', structure: 'courthouse', label: 'Gothic law courts with clock tower', inspiredBy: 'Royal Courts of Justice, London', minEra: 3, build: buildRoyalCourts },
  { id: 'federal_porch_manor', structure: 'mayors_manor', label: 'Clapboard porch manor', inspiredBy: 'Gracie Mansion, New York', minEra: 2, build: buildGracieMansion },
];
