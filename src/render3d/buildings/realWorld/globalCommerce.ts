/**
 * 35 real-world offices, shops, industry & exchanges. Registered via this file's GLOBAL_COMMERCE_DESIGNS array.
 *
 * Render-only. Randomness comes from lot.r(3900..3902) and hash01(.., .., 3901). Nothing is emissive unless the lot is
 * powered and in use. Massing, roofs and crowns are drawn at every zoom; frames, railings and street furniture go
 * through detail(). Each builder carries a comment with the facts checked against its Wikipedia article (WebFetch) and
 * a `not verified:` list for the things taken from memory.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { archFace } from '../heroKit.ts';
import {
  Frame,
  Lot,
  P,
  RGB,
  awning,
  detail,
  flagPole,
  hash01,
  lampPost,
  mix,
  pad,
  pitchedRoof,
  rgb,
  shade,
  smokePuffs,
  weatherCol,
  windowedBlock,
} from '../kit.ts';
import {
  Pt2,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  rectRing,
  regularRing,
} from '../world/shared.ts';
import type { RealWorldDesign } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared pieces                                                                               */
/* ------------------------------------------------------------------------------------------ */
/** Top of the ground pad: everything stands on this. */
const Y = 0.008;
const GLASS = rgb('#56708a');
const WARM = rgb('#ffd48a');
const BOARD = rgb('#5b4a3a');
const DARK_DOOR = rgb('#4b392c');

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  area: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned, damaged or scorched. */
  lit: number;
  on: boolean;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  rnd: (k: number) => number;
  seed: number;
  /** Height multiplier from level, footprint and a little per-lot variation. */
  k: number;
}

function ctx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const base = Math.floor(lot.r(3900) * 1e6);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const half = Math.min(lot.hu, lot.hv);
  const level = lot.level <= 1 ? 0.88 : lot.level === 2 ? 0.95 : 1;
  const foot = half > 1.2 ? 1.16 : half > 0.7 ? 1.08 : 1;
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    area: lot.w * lot.h,
    boarded,
    lit,
    on: lit > 0,
    wc,
    col: (hex: string): RGB => wc(rgb(hex)),
    rnd: (k: number): number => hash01(base, k, 3901),
    seed: Math.floor(lot.r(3901) * 90000) + 17,
    k: level * foot * (0.96 + lot.r(3902) * 0.08),
  };
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

function ground(c: Ctx, col: RGB): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, col);
}

/** One window pane in the glass batch on a vertical plane: glows on some lit lots, boarded on dead ones. */
function pane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, k: number, off = 0.004, day: RGB = GLASS, office = false): void {
  if (c.boarded) c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(shade(BOARD, 0.85 + 0.3 * c.rnd(k))), 0, off);
  else if (c.on && c.rnd(k) < c.lit * 0.7) {
    const e = office ? 0.16 + 0.06 * c.rnd(k + 7001) : 0.34 + 0.36 * c.rnd(k + 7001);
    c.f.face(c.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(day, WARM_LIT, true, 0.14), e, off);
  } else c.f.face(c.g, cu, cv, nu, nv, t0, t1, y0, y1, shade(day, 0.94 + 0.12 * c.rnd(k + 5003)), 0, off);
}

/** Round-headed window. */
function arch(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, k: number, off = 0.004, day: RGB = GLASS, seg = 4): void {
  if (c.boarded) archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, c.wc(shade(BOARD, 0.85 + 0.3 * c.rnd(k))), 0, off, seg);
  else if (c.on && c.rnd(k) < c.lit * 0.7) archFace(c.f, c.g, cu, cv, nu, nv, t, hw, y0, y1, dayGlassTint(day, WARM_LIT, true, 0.14), 0.34 + 0.36 * c.rnd(k + 7001), off, seg);
  else archFace(c.f, c.g, cu, cv, nu, nv, t, hw, y0, y1, day, 0, off, seg);
}

/** Doorway: a dim warm spill when the lot is powered, planked over when dead. */
function door(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, off = 0.005, round = true): void {
  const col = c.boarded ? c.wc(BOARD) : c.on ? mix(DARK_DOOR, WARM, 0.35) : DARK_DOOR;
  const bat = !c.boarded && c.on ? c.e : c.s;
  const e = !c.boarded && c.on ? 0.34 : 0;
  if (round) archFace(c.f, bat, cu, cv, nu, nv, t, hw, y0, y1, col, e, off);
  else c.f.face(bat, cu, cv, nu, nv, t - hw, t + hw, y0, y1, col, e, off);
}

/** Small steady lamp (2.5+ band): glows on powered lots, dull glass otherwise. */
function lantern(c: Ctx, u: number, y: number, v: number, sz = 0.016): void {
  if (c.on) c.f.box(c.e, u, y, v, sz, sz * 1.3, sz, rgb('#ffcf7a'), { e: 2.6 });
  else c.f.box(c.s, u, y, v, sz, sz * 1.3, sz, rgb('#76736c'));
}

/** Neon / lit sign board (0.9..2.0 band) on a wall plane; dull painted board when dark. */
function sign(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, col: RGB, e = 0.95, off = 0.006): void {
  if (c.on) c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, col, e, off);
  else c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(shade(col, 0.62)), 0, off);
}

/** Thin lit outline line (steady accent) along a straight edge; plain trim when dark. */
function glowLine(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, th = 0.007): void {
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const su = Math.max(Math.abs(u1 - u0), th), sv = Math.max(Math.abs(v1 - v0), th);
  if (c.on) c.f.box(c.e, um, y, vm, su, th, sv, rgb('#ffe3a6'), { e: 2.6 });
  else c.f.box(c.s, um, y, vm, su, th, sv, col);
}

/** Glass colour of a lit hall: warm interior showing through when powered, plain day glass otherwise. */
function hallGlass(c: Ctx, day: RGB): RGB {
  return c.on ? dayGlassTint(day, WARM_LIT, true, 0.15) : day;
}

/** Set the emissive level of every vertex a drawing call added to `bat` since `start` (its emis length before). */
function glowSince(bat: GeoBatch, start: number, e: number): void {
  const dst = bat.sink ?? bat;
  for (let i = start; i < dst.emis.length; i++) dst.emis[i] = e;
}
const emisLen = (bat: GeoBatch): number => (bat.sink ?? bat).emis.length;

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

/** Rows x columns of window panes filling a wall region (tangent t0..t1, heights y0..y1). */
function grid(c: Ctx, sd: Side, t0: number, t1: number, y0: number, y1: number, cols: number, rows: number, key: number, o: { wf?: number; hf?: number; day?: RGB; office?: boolean; round?: boolean } = {}): void {
  const cw = (t1 - t0) / cols, rh = (y1 - y0) / rows;
  const wf = o.wf ?? 0.62, hf = o.hf ?? 0.66;
  for (let i = 0; i < cols; i++) {
    for (let r = 0; r < rows; r++) {
      const tc = t0 + (i + 0.5) * cw;
      const ya = y0 + r * rh + rh * (1 - hf) * 0.5;
      const k = key + sd.d * 131 + i * 7 + r * 29;
      if (o.round) arch(c, sd.cu, sd.cv, sd.nu, sd.nv, tc, cw * wf * 0.5, ya, ya + rh * hf, k, 0.004, o.day ?? GLASS, 4);
      else pane(c, sd.cu, sd.cv, sd.nu, sd.nv, tc - cw * wf * 0.5, tc + cw * wf * 0.5, ya, ya + rh * hf, k, 0.004, o.day ?? GLASS, o.office);
    }
  }
}

/** Trees and benches in the corners of a paved lot that a building does not use. */
function treeSpots(c: Ctx, spots: Array<[number, number]>, y = Y, avoid: Array<[number, number, number, number]> = []): void {
  if (c.boarded) return;
  spots.forEach(([u, v], i) => {
    if (Math.abs(u) > c.hu - 0.1 || Math.abs(v) > c.hv - 0.1) return;
    if (avoid.some(([a, b, cc, d]) => u > a - 0.08 && u < cc + 0.08 && v > b - 0.08 && v < d + 0.08)) return;
    c.f.tree(u, v, 0.42 + c.rnd(30 + i) * 0.1, c.rnd(40 + i), false, y);
  });
}

/** Four corner tree spots of the lot. */
function cornerSpots(c: Ctx, inset = 0.13): Array<[number, number]> {
  const eu = c.hu - inset, ev = c.hv - inset;
  return [[-eu, -ev], [eu, -ev], [-eu, ev], [eu, ev]];
}

/** A flat water basin: stone curb with the water sitting 2.5 mm over its top. */
function pool(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, curb: RGB): void {
  if (u1 - u0 < 0.06 || v1 - v0 < 0.06) return;
  c.f.rbox(c.s, u0, v0, u1, v1, y, 0.014, curb);
  c.f.flat(c.s, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, y + 0.0165, c.wc(rgb('#4d8aa0')));
}

/** Square tower plan scale: half width of a shaft on 1x1, 2x2 and 3x3 lots. */
function shaftHalf(c: Ctx): number {
  const half = Math.min(c.hu, c.hv);
  return half > 1.2 ? 0.66 : half > 0.7 ? 0.5 : 0.34;
}

/** Office curtain-wall stack on a ring. Returns the roof top y. */
function stack(c: Ctx, ringFn: (t: number) => Pt2[], y0: number, h: number, spandrel: RGB, glass: RGB, topCol: RGB, seed = 0, masonry = false): number {
  const bands = Math.max(2, Math.round(h / (masonry ? 0.115 : 0.1)));
  return emitCurtainRingStack(c.f, ringFn, y0, h, bands, c.wc(spandrel), c.wc(glass), WARM_LIT, c.on, c.seed + seed, c.wc(topCol), true, masonry);
}

const scaleRing = (ring: Pt2[], k: number, du = 0, dv = 0): Pt2[] => ring.map(([u, v]) => [u * k + du, v * k + dv] as Pt2);

/** Up-facing filled polygon (fan), wound so it always faces up. */
function flatPoly(c: Ctx, bat: GeoBatch, pts: Pt2[], y: number, col: RGB, e = 0): void {
  let cu = 0, cv = 0;
  for (const [u, v] of pts) { cu += u; cv += v; }
  cu /= pts.length; cv /= pts.length;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const cross = (a[1] - cv) * (b[0] - cu) - (a[0] - cu) * (b[1] - cv);
    if (cross > 0) c.f.tri(bat, [cu, y, cv], [a[0], y, a[1]], [b[0], y, b[1]], col, e);
    else c.f.tri(bat, [cu, y, cv], [b[0], y, b[1]], [a[0], y, a[1]], col, e);
  }
}

/** Regular polygon with each corner cut by `cut` (fraction of the edge); decreasing-angle order. */
function roundedPoly(n: number, r: number, rot: number, cut: number): Pt2[] {
  const v = regularRing(n, r, r, rot);
  const out: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const p = v[i], pr = v[(i + n - 1) % n], nx = v[(i + 1) % n];
    out.push([p[0] + (pr[0] - p[0]) * cut, p[1] + (pr[1] - p[1]) * cut]);
    out.push([p[0] + (nx[0] - p[0]) * cut, p[1] + (nx[1] - p[1]) * cut]);
  }
  return out;
}

/** Square with clipped corners, same winding as `rectRing`. */
function notched(w: number, cut: number): Pt2[] {
  return [[w, w - cut], [w, -w + cut], [w - cut, -w], [-w + cut, -w], [-w, -w + cut], [-w, w - cut], [-w + cut, w], [w - cut, w]];
}

/** Metal spire with a beacon, in the base batch so the far LOD keeps it. */
function mast(c: Ctx, u: number, v: number, y: number, h: number, r = 0.012): void {
  c.f.cyl(c.m, u, y, v, r, h, c.col('#c9d0d6'), 6, r * 0.25);
  if (c.on) emitSpireBeacon(c.f, u, v, y + h, 0.007, 0.03, true);
}

/* ------------------------------------------------------------------------------------------ */
/* Seagram Building, New York (Mies van der Rohe & Philip Johnson, 1958).                       */
/* Verified (Wikipedia): 38 storeys, roof 157 m, glass curtain wall with bronze mullions and    */
/* Muntz-metal spandrels, pink granite plaza set up three steps with two rectangular pools,    */
/* bronze-columned entrance arcade, louvred triple-height mechanical storey, low wings behind. */
/* not verified: the exact glass tint (modelled amber-grey), plaza proportions on the lot.      */
/* ------------------------------------------------------------------------------------------ */
function buildSeagram(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  const ru = clamp(hu * 0.52, 0.22, 0.6);
  const rv = Math.min(hv - 0.1, ru * 1.5);
  const vc = -(hv - rv - 0.09);
  const bronze = c.col('#9a6f3d');
  ground(c, c.col('#c9aaa2'));
  const front = vc + rv;
  const fd = hv - 0.05 - front;
  const poolRects: Array<[number, number, number, number]> = [];
  if (fd > 0.28) {
    const pd = Math.min(0.3, fd - 0.16);
    for (const s of [-1, 1]) {
      const u0 = s > 0 ? 0.1 : -(hu - 0.1), u1 = s > 0 ? hu - 0.1 : -0.1;
      pool(c, u0, front + 0.07, u1, front + 0.07 + pd, Y, c.col('#b9958d'));
      poolRects.push([u0, front + 0.07, u1, front + 0.07 + pd]);
    }
  }
  const lobbyH = 0.1;
  f.rbox(c.g, -ru + 0.045, vc - rv + 0.045, ru - 0.045, front - 0.045, Y, lobbyH, c.wc(rgb('#5f7480')), { e: c.on ? 0.17 : 0 });
  const nCol = Math.max(3, Math.round((ru * 2) / 0.16));
  for (let i = 0; i <= nCol; i++) f.box(c.m, -ru + 0.012 + (i / nCol) * (2 * ru - 0.024), Y, front - 0.012, 0.016, lobbyH, 0.016, bronze);
  const nSide = Math.max(2, Math.round((rv * 2) / 0.18));
  for (let i = 1; i < nSide; i++) for (const s of [-1, 1]) f.box(c.m, s * (ru - 0.012), Y, vc - rv + 0.012 + (i / nSide) * (2 * rv - 0.024), 0.016, lobbyH, 0.016, bronze);
  const H = 1.45 * c.k;
  const top = stack(c, () => rectRing(-ru, vc - rv, ru, vc + rv), Y + lobbyH, H, bronze, rgb('#8f8170'), rgb('#6a4a2c'), 1);
  const mh = 0.12;
  f.rbox(c.s, -ru + 0.035, vc - rv + 0.035, ru - 0.035, front - 0.035, top, mh, c.col('#8a6a46'), { top: c.col('#6f6a64') });
  detail(f, () => {
    for (let i = 1; i < 4; i++) f.face(c.s, 0, front - 0.035, 0, 1, -ru + 0.05, ru - 0.05, top + (mh * i) / 4, top + (mh * i) / 4 + 0.012, c.col('#4a3a2a'), 0, 0.003);
  });
  if (hu - ru > 0.3) {
    for (const s of [-1, 1]) {
      const u0 = s > 0 ? ru + 0.06 : -Math.min(hu - 0.08, ru + 0.4), u1 = s > 0 ? Math.min(hu - 0.08, ru + 0.4) : -ru - 0.06;
      stack(c, () => rectRing(u0, vc - rv * 0.55, u1, vc + rv * 0.25), Y, 0.25, c.col('#8e8a82'), rgb('#7d8a8e'), rgb('#6a6560'), 11 + s);
    }
  }
  treeSpots(c, cornerSpots(c), Y, [...poolRects, [-ru, vc - rv, ru, front]]);
  if (!c.boarded) lampPost(f, -ru * 0.5, hv - 0.07, Y, 0.09, c.on);
}

/* ------------------------------------------------------------------------------------------ */
/* Lever House, New York (SOM, 1952). Verified: 21 office storeys + triple-height mechanical,   */
/* 94 m; 2nd storey on stainless-clad columns round a planted courtyard with a pool; slab over  */
/* the north quarter of the lot; blue-green heat-absorbing glass, stainless mullions, red-tile  */
/* third-floor terrace. not verified: slab ratio on the lot.                                    */
/* ------------------------------------------------------------------------------------------ */
function buildLeverHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#cfcbc2'));
  const steel = c.col('#c5cdd2');
  const pil = 0.1, wy = Y + pil, wh = 0.09;
  const U0 = -hu + 0.1, U1 = hu - 0.1, V0 = -hv + 0.08, V1 = hv - 0.12;
  const sd = clamp(hv * 0.3, 0.16, 0.34);
  const wt = 0.15;
  const glassC = c.wc(rgb('#4f8f8e'));
  const wing = (u0: number, v0: number, u1: number, v1: number): void => {
    f.rbox(c.g, u0, v0, u1, v1, wy, wh, glassC, { top: c.col('#a4553f'), e: c.on ? 0.16 : 0 });
    const n = Math.max(2, Math.round(Math.max(u1 - u0, v1 - v0) / 0.2));
    for (let i = 0; i <= n; i++) {
      if (u1 - u0 > v1 - v0) f.box(c.m, u0 + 0.01 + (i / n) * (u1 - u0 - 0.02), Y, v1 - 0.012, 0.014, pil, 0.014, steel);
      else f.box(c.m, u1 - 0.012, Y, v0 + 0.01 + (i / n) * (v1 - v0 - 0.02), 0.014, pil, 0.014, steel);
    }
  };
  wing(U0, V1 - wt, U1, V1);
  wing(U0, V0 + sd, U0 + wt, V1 - wt);
  wing(U1 - wt, V0 + sd, U1, V1 - wt);
  const cu0 = U0 + wt + 0.04, cu1 = U1 - wt - 0.04, cv0 = V0 + sd + 0.04, cv1 = V1 - wt - 0.04;
  if (cu1 - cu0 > 0.1 && cv1 - cv0 > 0.08) {
    f.rbox(c.s, cu0, cv0, cu1, cv1, Y, 0.006, c.col('#4f7a3c'), { top: c.col('#6aa448') });
    pool(c, (cu0 + cu1) / 2 - Math.min(0.2, (cu1 - cu0) * 0.3), (cv0 + cv1) / 2 - 0.05, (cu0 + cu1) / 2 + Math.min(0.2, (cu1 - cu0) * 0.3), (cv0 + cv1) / 2 + 0.05, Y + 0.006, c.col('#d6d2c8'));
  }
  const su = (hu - 0.1) * 0.9;
  const H = 1.3 * c.k;
  const top = stack(c, () => rectRing(-su, V0, su, V0 + sd), wy, H, rgb('#9fb6c4'), rgb('#3f8f90'), rgb('#7d8f99'), 2);
  f.rbox(c.s, -su * 0.5, V0 + 0.03, su * 0.5, V0 + sd - 0.03, top, 0.1, c.col('#8f9aa2'), { top: c.col('#6d7378') });
  detail(f, () => f.rbox(c.m, -su * 0.45, V0 + 0.045, su * 0.45, V0 + 0.055, top + 0.1, 0.012, c.col('#4c535b')));
  treeSpots(c, [[-hu + 0.13, hv - 0.07], [hu - 0.13, hv - 0.07]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Flatiron Building, New York (Burnham, 1902). Verified: 87 m, 22 storeys, scalene triangle    */
/* (prow ~6 ft wide at the north vertex, 86 ft base on 22nd St), 3-storey limestone base,       */
/* glazed terracotta above, arcade of double-height arches near the top, deep dentilled cornice.*/
/* not verified: colours of the terracotta (modelled cream).                                    */
/* ------------------------------------------------------------------------------------------ */
function buildFlatiron(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  const R = shaftHalf(c);
  const L = Math.min(2 * hv - 0.12, R * 2.6);
  const tu = Math.min(hu - 0.06, R * 0.62);
  const pv = L / 2, bv = -L / 2, cc = 0.05, pw = 0.04;
  const ring = (): Pt2[] => [[pw, pv], [tu, bv + cc], [tu - cc, bv], [-tu + cc, bv], [-tu, bv + cc], [-pw, pv]];
  ground(c, c.col('#bdb8ac'));
  const baseH = 0.32;
  let y = stack(c, ring, Y, baseH, rgb('#d8d0bc'), rgb('#5d7184'), rgb('#cbc3ae'), 1, true);
  y = stack(c, ring, y, 0.82 * c.k, rgb('#d9ccaa'), rgb('#62798c'), rgb('#cfc3a2'), 2, true);
  y = stack(c, ring, y, 0.22, rgb('#e2d6b8'), rgb('#4f6376'), rgb('#cfc3a2'), 3, true);
  const big = scaleRing(ring(), 1.07);
  emitLoft(f, c.s, big, big, y, y + 0.045, c.col('#e8ddc2'), c.col('#d3c7a8'), 0, true);
  const py = y + 0.045;
  stack(c, () => scaleRing(ring(), 0.6), py, 0.1, rgb('#d6cbae'), rgb('#5d7184'), rgb('#bdb396'), 4, true);
  // Ref: Flatiron Building, New York (Burnham, 1902) — triangular terracotta wedge with rusticated base & deep cornice.
  detail(f, () => {
    for (const s of [-1, 1]) f.box(c.s, s * tu * 0.9, Y, bv + 0.03, 0.02, 0.05, 0.02, c.col('#6a8f4a'));
    for (let i = -1; i <= 1; i++) f.box(c.s, i * tu * 0.45, Y + baseH, bv - 0.004, 0.012, 0.82 * c.k, 0.012, c.col('#d9ccaa'));
    f.box(c.s, 0, py + 0.1, 0, 0.06, 0.03, 0.06, c.col('#c4bda6'));
  });
  treeSpots(c, [[-hu + 0.12, hv - 0.12], [hu - 0.12, hv - 0.12]], Y, [[-tu, bv, tu, pv]]);
  lampPost(f, 0, pv + 0.0, Y, 0.09, c.on);
}

/* ------------------------------------------------------------------------------------------ */
/* Woolworth Building, New York (Cass Gilbert, 1913). Verified: 241 m; U-shaped ~30-storey base */
/* with a tower flush with Broadway, setbacks at floors 30/45/50, square shaft turning octagonal*/
/* above floor 50, corner turrets, glazed polychrome terracotta, pyramidal roof (green since    */
/* 1927) with a small octagonal pyramid and spire. not verified: terracotta colours.            */
/* ------------------------------------------------------------------------------------------ */
function buildWoolworth(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  const R = shaftHalf(c);
  ground(c, c.col('#bab5a8'));
  const bu = Math.min(hu - 0.07, R * 1.5), bv = Math.min(hv - 0.07, R * 1.5);
  const sr = R * 0.62;
  const stone = rgb('#d8d2bc'), glass = rgb('#6a8798');
  const y1 = stack(c, () => rectRing(-bu, -bv, bu, bv), Y, 0.5 * c.k, stone, glass, rgb('#c4bda6'), 1, true);
  const sv = bv - sr;
  const y2 = stack(c, () => rectRing(-sr, sv - sr, sr, sv + sr), y1, 0.5 * c.k, rgb('#cfd2c0'), glass, rgb('#b9bba8'), 2, true);
  const y3 = stack(c, () => rectRing(-sr * 0.86, sv - sr * 0.86, sr * 0.86, sv + sr * 0.86), y2, 0.28 * c.k, rgb('#d3d0b8'), glass, rgb('#b9bba8'), 3, true);
  const oct = (r: number): Pt2[] => regularRing(8, r, r, Math.PI / 8, 0, sv);
  const y4 = stack(c, () => oct(sr * 0.78), y3, 0.22 * c.k, rgb('#d2d4c0'), glass, rgb('#b9bba8'), 4, true);
  const copper = c.col('#5f9b86');
  const y5 = y4 + 0.26 * c.k;
  emitLoft(f, c.s, oct(sr * 0.8), oct(sr * 0.24), y4, y5, copper, copper, 0, true);
  const y6 = stack(c, () => oct(sr * 0.22), y5, 0.1, rgb('#c9cfb8'), glass, copper, 5, true);
  emitLoft(f, c.s, oct(sr * 0.26), oct(0.006), y6, y6 + 0.14, copper, copper, 0, true);
  for (const [du, dv, yy, r] of [[1, 1, y3, 0.016], [-1, 1, y3, 0.016], [1, -1, y3, 0.016], [-1, -1, y3, 0.016]] as Array<[number, number, number, number]>) {
    const tu = du * sr * 0.8, tv = sv + dv * sr * 0.8;
    f.cyl(c.s, tu, yy, tv, r, 0.07, c.col('#d3d0b8'), 6);
    emitLoft(f, c.s, regularRing(6, r * 1.2, r * 1.2, 0, tu, tv), regularRing(6, 0.003, 0.003, 0, tu, tv), yy + 0.07, yy + 0.12, copper, copper, 0, true);
  }
  f.cyl(c.s, 0, y6 + 0.14, sv, 0.003, 0.05, c.col('#d7b14a'), 4);
  door(c, 0, bv, 0, 1, 0, 0.05, Y, Y + 0.1, 0.006);
  // Ref: Woolworth Building, New York (Cass Gilbert, 1913) — Gothic terracotta tower with copper pyramid & corner pinnacles.
  detail(f, () => {
    for (const u of [-sr * 0.5, 0, sr * 0.5]) f.box(c.s, u, y1, bv + 0.009, 0.012, y2 - y1 - 0.004, 0.01, c.col('#e4dec8'));
    for (const s of [-1, 1]) f.box(c.s, s * (bu - 0.05), y1 + 0.002, bv - 0.06, 0.06, 0.018, 0.06, c.col('#6f9a52'));
  });
  treeSpots(c, cornerSpots(c, 0.1));
}

/* ------------------------------------------------------------------------------------------ */
/* Chrysler Building, New York (Van Alen, 1930). Verified: 319 m, 77 floors, setbacks at       */
/* floors 16/18/23/28/31, white brick with stainless ornaments, seven terraced stainless arches */
/* with triangular windows (sunburst), a needle, eagles on the 61st floor and car-hood corner   */
/* gargoyles on the 31st. not verified: window glow colour.                                     */
/* ------------------------------------------------------------------------------------------ */
function buildChrysler(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const R = shaftHalf(c);
  ground(c, c.col('#b8b3a6'));
  const brick = rgb('#d9d6cc'), glass = rgb('#6a7f92');
  const sq = (r: number) => (): Pt2[] => rectRing(-r, -r, r, r);
  let y = stack(c, sq(R), Y, 0.62 * c.k, brick, glass, rgb('#c2beb0'), 1, true);
  y = stack(c, sq(R * 0.86), y, 0.2 * c.k, brick, glass, rgb('#c2beb0'), 2, true);
  y = stack(c, sq(R * 0.72), y, 0.28 * c.k, brick, glass, rgb('#c2beb0'), 3, true);
  const yShaft = y;
  y = stack(c, sq(R * 0.58), y, 0.45 * c.k, brick, glass, rgb('#c2beb0'), 4, true);
  detail(f, () => {
    for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) f.box(c.m, du * R * 0.72, yShaft - 0.03, dv * R * 0.72, 0.03, 0.045, 0.03, c.col('#cfd6dc'));
  });
  const steel = c.col('#d5dce0');
  let r = R * 0.5;
  for (let i = 0; i < 5; i++) {
    const h = 0.075 * c.k;
    const bot = regularRing(8, r, r, Math.PI / 8), top = regularRing(8, r * 0.82, r * 0.82, Math.PI / 8);
    emitLoft(f, c.on ? c.e : c.m, bot, top, y, y + h, steel, shade(steel, 1.05), c.on ? 0.11 : 0, true);
    for (let k = 0; k < 8; k++) {
      const a = bot[k], b = bot[(k + 1) % 8], ta = top[k], tb = top[(k + 1) % 8];
      const mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2, tu = (ta[0] + tb[0]) / 2, tv = (ta[1] + tb[1]) / 2;
      const nl = Math.hypot(mu, mv) || 1, o = 0.004;
      const w = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.28;
      const du = (b[0] - a[0]) / (w * 3.5), dv = (b[1] - a[1]) / (w * 3.5);
      const base: [number, number, number] = [mu + (mu / nl) * o, y + h * 0.2, mv + (mv / nl) * o];
      const apex: [number, number, number] = [tu + (mu / nl) * o, y + h * 0.82, tv + (mv / nl) * o];
      const l: [number, number, number] = [base[0] - du * w, base[1], base[2] - dv * w];
      const rr: [number, number, number] = [base[0] + du * w, base[1], base[2] + dv * w];
      f.tri(c.g, l, rr, apex, c.on ? WARM : c.col('#43566a'), c.on ? 0.19 : 0);
      f.tri(c.g, rr, l, apex, c.on ? WARM : c.col('#43566a'), c.on ? 0.19 : 0);
    }
    y += h;
    r *= 0.78;
  }
  mast(c, 0, 0, y, 0.34 * c.k, 0.01);
  treeSpots(c, cornerSpots(c, 0.12));
}

/* ------------------------------------------------------------------------------------------ */
/* Edificio Telefonica, Gran Via, Madrid (Cardenas & Ignacio, 1929). Verified: 89 m, 14 floors,*/
/* American-style skyscraper with churrigueresque ornament, central tower, lit clock (blue since*/
/* 2013). not verified: stone colour, tower proportions.                                        */
/* ------------------------------------------------------------------------------------------ */
function buildTelefonica(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b4aea0'));
  const U = hu - 0.08, V = hv - 0.1;
  const floors = 8 + (c.area >= 4 ? 1 : 0);
  const wall = c.col('#cdb995'), trim = c.col('#e5d8bc');
  const top = windowedBlock(f, -U, -V, U, V, Y, floors, { wall, trim, roof: c.col('#8a847a'), shop: true, shopUnits: true, awning: c.col('#7a2a2a'), lit: c.lit, boarded: c.boarded, clutter: false, office: true, bayW: 0.11 }, c.seed);
  const tw = U * 0.42, tv = V * 0.5;
  const ty = windowedBlock(f, -tw, -tv, tw, tv, top, 4, { wall: shade(wall, 1.03), trim, roof: c.col('#8a847a'), lit: c.lit, boarded: c.boarded, clutter: false, office: true, entrance: false, bayW: 0.1 }, c.seed + 3);
  clockFaceSafe(c, 0, tv, 0, 1, ty - 0.1, 0.045);
  pitchedRoof(f, -tw, -tv, tw, tv, ty, 0.2, c.col('#5b6670'), { kind: 'hip', overhang: 0.02 });
  f.cyl(c.m, 0, ty + 0.2, 0, 0.006, 0.12, c.col('#c9d0d6'), 5, 0.002);
  for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    f.cyl(c.s, du * (U - 0.03), top, dv * (V - 0.03), 0.014, 0.07, trim, 5, 0.004);
  }
  arch(c, 0, V, 0, 1, 0, 0.06, Y + 0.02, Y + 0.14, 5, 0.007, GLASS, 5);
  if (c.on) f.box(c.e, 0, Y + 0.14, V + 0.01, 0.1, 0.012, 0.01, rgb('#ffe3a6'), { e: 2.6 });
  // Ref: Edificio Telefonica, Madrid (Cardenas, 1929) — stepped stone telecom tower with illuminated clock dial.
  detail(f, () => {
    for (let i = -2; i <= 2; i++) f.box(c.s, i * U * 0.36, Y + 0.15, V + 0.006, 0.014, top - Y - 0.18, 0.01, trim);
    f.rbox(c.s, -tw * 0.9, -tv * 0.9, tw * 0.9, tv * 0.9, top, 0.014, c.col('#8f969c'));
  });
}

/** Clock dial helper: steady 2.5+ glow when lit. */
function clockFaceSafe(c: Ctx, cu: number, cv: number, nu: number, nv: number, y: number, r: number): void {
  const col = c.on ? rgb('#8fd0ff') : c.col('#c8d0d6');
  const seg = 10;
  const tu = nv, tv = -nu;
  const base: [number, number, number] = [cu + nu * 0.007, y, cv + nv * 0.007];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number): [number, number, number] => [base[0] + tu * Math.cos(a) * r, y + Math.sin(a) * r, base[2] + tv * Math.cos(a) * r];
    c.f.tri(c.on ? c.e : c.s, base, p(a0), p(a1), col, c.on ? 2.8 : 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Torre Glories (Torre Agbar), Barcelona (Nouvel, 2005). Verified: ~144 m, two concentric      */
/* concrete oval cylinders, glass louvres with painted sheet-metal strips in many colours, glass*/
/* and steel dome (bullet silhouette), LED night lighting. not verified: red-to-blue gradient.  */
/* ------------------------------------------------------------------------------------------ */
function buildAgbar(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const R = shaftHalf(c);
  ground(c, c.col('#b9b4a6'));
  const rx = R * 0.95, rz = R * 0.78;
  const oval = (t: number, k = 1): Pt2[] => regularRing(24, rx * k * (1 - 0.07 * t), rz * k * (1 - 0.07 * t), 0);
  const glass = rgb('#6f93b8');
  let y = stack(c, (t) => oval(t * 0.33), Y, 0.55 * c.k, rgb('#c0503a'), glass, rgb('#a84a3a'), 1);
  y = stack(c, (t) => oval(0.33 + t * 0.33), y, 0.5 * c.k, rgb('#a8467a'), glass, rgb('#8a3c66'), 2);
  y = stack(c, (t) => oval(0.66 + t * 0.34), y, 0.45 * c.k, rgb('#3d72b8'), glass, rgb('#2f5a94'), 3);
  const dome = [1, 0.88, 0.66, 0.38, 0.04];
  const gcol = c.wc(rgb('#7fa6c8'));
  for (let i = 0; i < dome.length - 1; i++) {
    emitLoft(f, c.g, oval(1, dome[i] * 0.93), oval(1, dome[i + 1] * 0.93), y + i * 0.045, y + (i + 1) * 0.045, gcol, shade(gcol, 1.05), c.on ? 0.17 : 0, i === dome.length - 2);
  }
  f.cyl(c.m, 0, y + 0.18, 0, 0.006, 0.06, c.col('#cfd6dc'), 5, 0.002);
  // Ref: Torre Glories / Agbar, Barcelona (Nouvel, 2005) — polychrome bullet tower with brise-soleil louvres & glass dome.
  detail(f, () => {
    const ring = oval(0.4, 1.02);
    for (let i = 0; i < 24; i += 3) {
      f.box(c.m, ring[i][0], Y, ring[i][1], 0.02, 0.06, 0.02, c.col('#aeb4b8'));
      f.box(c.m, ring[i][0] * 0.99, Y + 0.12, ring[i][1] * 0.99, 0.008, 1.3 * c.k, 0.008, c.col('#cfd6dc'));
    }
    f.rbox(c.s, -rx * 0.45, rz * 0.95, rx * 0.45, rz * 1.12, Y + 0.08, 0.014, c.col('#bfc5ca'));
  });
  treeSpots(c, cornerSpots(c, 0.11));
  pool(c, -R * 0.6, c.hv - 0.2, R * 0.6, c.hv - 0.11, Y, c.col('#c9c3b6'));
}

/* ------------------------------------------------------------------------------------------ */
/* Commerzbank Tower, Frankfurt (Foster, 1997). Verified: roof ~259 m (300 m with antenna), 56  */
/* storeys, rounded equilateral triangle ~60 m wide round a triangular atrium, nine sky gardens */
/* opening the atrium to one side at a time, first steel-framed skyscraper in Germany, antenna  */
/* with steam vents. not verified: garden spiral order (modelled as side 0,1,2,0).              */
/* ------------------------------------------------------------------------------------------ */
function buildCommerzbank(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const R = shaftHalf(c);
  ground(c, c.col('#b9b4a8'));
  const Rt = R * 1.3;
  const full = (): Pt2[] => roundedPoly(3, Rt, Math.PI / 2, 0.16);
  const glass = rgb('#86aebb'), steel = rgb('#c3ccd0');
  let y = stack(c, full, Y, 0.3, steel, rgb('#5f7f90'), rgb('#aab3b8'), 1);
  for (let i = 0; i < 4; i++) {
    y = stack(c, full, y, 0.26 * c.k, steel, glass, rgb('#aab3b8'), 2 + i);
    const side = i % 3;
    const rec = (): Pt2[] => {
      const r = full();
      for (const idx of [2 * side + 1, (2 * side + 2) % 6]) r[idx] = [r[idx][0] * 0.62, r[idx][1] * 0.62];
      return r;
    };
    const o = full();
    const a = o[2 * side + 1], b = o[(2 * side + 2) % 6];
    const rr = rec();
    const a2 = rr[2 * side + 1], b2 = rr[(2 * side + 2) % 6];
    const y0 = y;
    y = stack(c, rec, y, 0.17 * c.k, steel, rgb('#8fb8c2'), rgb('#aab3b8'), 9 + i);
    flatPoly(c, c.s, [a, b, b2, a2], y0 + 0.0025, c.col('#5c9a4a'));
  }
  y = stack(c, full, y, 0.22 * c.k, steel, glass, rgb('#aab3b8'), 20);
  mast(c, 0, 0, y, 0.3, 0.012);
  if (c.on) f.box(c.e, 0, y - 0.12, 0, 0.03, 0.05, 0.03, rgb('#ffd870'), { e: 2.6 });
  // Ref: Commerzbank Tower, Frankfurt (Foster, 1997) — rounded-triangle steel tower with spiral sky gardens & mast.
  detail(f, () => {
    for (const p of full()) f.box(c.m, p[0] * 1.005, Y, p[1] * 1.005, 0.01, y - Y, 0.01, c.col('#d0d6da'));
  });
  treeSpots(c, cornerSpots(c, 0.11));
}

/* ------------------------------------------------------------------------------------------ */
/* Salesforce Tower, San Francisco (Pelli Clarke Pelli, 2018). Verified: 326 m architectural,   */
/* 61 storeys, obelisk tapering to the top, glass and steel curtain wall with a lattice of white */
/* aluminium fins and sunshades, ornamental crown holding the LED sculpture "Day for Night"     */
/* (11,000 LEDs on the top floors). not verified: glass colour, crown fin layout.               */
/* ------------------------------------------------------------------------------------------ */
function buildSalesforce(lot: Lot): void {
  const c = ctx(lot);
  const { f } = c;
  const R = shaftHalf(c);
  ground(c, c.col('#bdb8ac'));
  const w = (t: number): number => R * (1 - 0.26 * Math.pow(t, 1.2));
  const H = 1.9 * c.k;
  const top = stack(c, (t) => notched(w(t), 0.1), Y, H, rgb('#e4e9ec'), rgb('#8cb0c8'), rgb('#c9d1d6'), 1);
  const wt = w(1) * 0.95;
  for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) f.box(c.m, du * wt * 0.9, top, dv * wt * 0.9, 0.014, 0.3, 0.014, c.col('#e4e9ec'));
  for (let i = 1; i <= 3; i++) f.rbox(c.m, -wt, -wt, wt, wt, top + i * 0.075, 0.008, c.col('#e4e9ec'));
  if (c.on) f.box(c.e, 0, top, 0, wt * 0.9, 0.28, wt * 0.9, rgb('#bcd8ff'), { e: 2.65 });
  else f.box(c.s, 0, top, 0, wt * 0.9, 0.28, wt * 0.9, c.col('#7d8a94'));
  f.rbox(c.m, -wt * 0.96, -wt * 0.96, wt * 0.96, wt * 0.96, top + 0.285, 0.015, c.col('#e4e9ec'));
  // Ref: Salesforce Tower, San Francisco (Pelli, 2018) — tapering glass obelisk with white fins & steady LED crown.
  detail(f, () => {
    const t = c.hv - 0.1;
    for (const s of [-1, 1]) f.box(c.s, s * (R + 0.08), Y, t, 0.07, 0.03, 0.05, c.col('#9ab08a'));
    for (const q of [-0.55, 0, 0.55]) {
      f.box(c.m, q * R * 0.85, Y, R * 0.98, 0.008, H * 0.96, 0.008, c.col('#edf1f4'));
      f.box(c.m, R * 0.98, Y, q * R * 0.85, 0.008, H * 0.96, 0.008, c.col('#edf1f4'));
    }
    for (let i = -2; i <= 2; i++) f.box(c.m, i * wt * 0.35, top, wt + 0.004, 0.006, 0.28, 0.006, c.col('#e4e9ec'));
  });
  treeSpots(c, cornerSpots(c, 0.11));
}

/* ------------------------------------------------------------------------------------------ */
/* Hearst Tower, New York (Foster, 2006) on the 1928 Hearst Magazine Building (Urban/Post).    */
/* Verified: 182 m, 46 storeys; six-storey landmark limestone base with six sculpture pylons and */
/* an entrance arch; clerestory above; tower is a glass-and-metal skin on a steel diagrid split */
/* into four-storey tiers. not verified: pylon count in the model (6), tower set-back depths.   */
/* ------------------------------------------------------------------------------------------ */
function buildHearst(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b4aea2'));
  const U = hu - 0.08, V = hv - 0.1;
  const stone = c.col('#d9cdb6');
  const top = windowedBlock(f, -U, -V, U, V, Y, 4, { wall: stone, trim: c.col('#e8dfca'), roof: c.col('#8d8a84'), lit: c.lit, boarded: c.boarded, clutter: false, office: true, entrance: false, bayW: 0.13, cornice: false }, c.seed);
  const nP = 6;
  for (let i = 0; i < nP; i++) {
    const u = -U + 0.05 + (i / (nP - 1)) * (2 * U - 0.1);
    f.box(c.s, u, Y, V + 0.01, 0.03, top - Y + 0.05, 0.02, c.col('#e2d8c2'));
    detail(f, () => f.box(c.s, u, top + 0.05, V + 0.01, 0.022, 0.03, 0.016, c.col('#cfc5ae')));
  }
  door(c, 0, V, 0, 1, 0, 0.05, Y + 0.01, Y + 0.17, 0.007);
  const tu = U * 0.62, tv0 = -V * 0.55, tv1 = V - 0.04;
  const cler = stack(c, () => rectRing(-tu - 0.03, tv0 - 0.03, tu + 0.03, tv1), top + 0.012, 0.12, rgb('#aab4ba'), rgb('#7fa4b6'), rgb('#9aa4aa'), 1);
  const Ht = 1.25 * c.k;
  const ty = stack(c, () => rectRing(-tu, tv0, tu, tv1 - 0.03), cler, Ht, rgb('#c3ccd0'), rgb('#6f98b0'), rgb('#9aa4aa'), 2);
  const tiers = 6, nD = clamp(Math.round((2 * tu) / ((Ht / tiers) * 0.9)), 3, 5);
  const dy = Ht / tiers;
  const strut = c.col('#dfe5e8');
  const faces: Array<[number, number, number, number, number, number]> = [
    [-tu, tv1 - 0.03, tu, tv1 - 0.03, 0, 1],
    [tu, tv1 - 0.03, tu, tv0, 1, 0],
    [tu, tv0, -tu, tv0, 0, -1],
    [-tu, tv0, -tu, tv1 - 0.03, -1, 0],
  ];
  for (const [au, av, bu, bv, nu, nv] of faces) {
    for (let j = 0; j < tiers; j++) {
      for (let i = 0; i < nD; i++) {
        const s0 = i / nD, s1 = (i + 1) / nD;
        const P0 = (s: number, yy: number): [number, number, number] => [au + (bu - au) * s + nu * 0.009, yy, av + (bv - av) * s + nv * 0.009];
        const y0 = cler + j * dy, y1 = y0 + dy;
        emitStrut(f, c.m, P0(s0, y0), P0(s1, y1), 0.0055, strut);
        emitStrut(f, c.m, P0(s1, y0), P0(s0, y1), 0.0055, strut);
      }
    }
  }
  f.rbox(c.s, -tu * 0.6, tv0 + 0.05, tu * 0.6, tv1 - 0.1, ty, 0.06, c.col('#8f969c'), { top: c.col('#6f757a') });
  treeSpots(c, [[-hu + 0.1, hv - 0.06], [hu - 0.1, hv - 0.06]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Bank of America Tower (One Bryant Park), New York (Cook+Fox, 2009). Verified: 55 floors,     */
/* 366-370 m to the spire, faceted tapering glass with diagonal planes and a chamfered corner, */
/* seven-storey base over the whole plot with the landmarked Sondheim Theatre front (granite    */
/* and red brick), oxidised-bamboo entrance canopy, spire lit by LEDs. not verified: facet map. */
/* ------------------------------------------------------------------------------------------ */
function buildBryantPark(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#bdb7ab'));
  const U = hu - 0.07, V = hv - 0.07;
  const pod = stack(c, () => rectRing(-U, -V, U, V), Y, 0.3, rgb('#9fb0ba'), rgb('#5c7686'), rgb('#8a9aa4'), 1);
  const brickW = Math.min(0.3, U * 0.5);
  f.rbox(c.s, -U - 0.012, V - 0.12, -U + brickW, V + 0.012, Y, 0.2, c.col('#9a5a46'), { top: c.col('#6d6760') });
  door(c, 0, V, 0, 1, 0, 0.05, Y + 0.01, Y + 0.12, 0.007);
  f.rbox(c.s, -0.1, V, 0.1, V + 0.04, Y + 0.13, 0.012, c.col('#8a7a52'));
  const ru = Math.min(U * 0.78, shaftHalf(c) * 1.1), vf = Math.min(V * 0.8, ru * 1.3);
  const ring = (t: number): Pt2[] => {
    const k = 1 - 0.2 * t, cut = 0.02 + 0.3 * ru * t;
    const u = ru * k, v = vf * k;
    return [[u - cut, v], [u, v - cut], [u + 0.02, 0], [u, -v], [-u, -v], [-u - 0.02, 0], [-u, v]];
  };
  const H = 1.8 * c.k;
  const top = stack(c, ring, pod, H, rgb('#b9c6cd'), rgb('#7fa0b6'), rgb('#9aa8b0'), 2);
  mast(c, -ru * 0.3, -vf * 0.3, top, 0.42 * c.k, 0.014);
  // Ref: One Bryant Park, New York (Cook+Fox, 2009) — faceted crystal diagrid tower with rooftop spire.
  detail(f, () => {
    for (const s of [-1, 1]) f.box(c.s, s * (U - 0.08), pod, V - 0.12, 0.12, 0.018, 0.08, c.col('#78a45c'));
    f.box(c.m, 0, top, 0, ru * 0.6, 0.025, vf * 0.5, c.col('#9aa8b0'));
  });
  treeSpots(c, [[hu - 0.12, hv - 0.06], [hu - 0.12, -hv + 0.12]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Shared shop pieces                                                                          */
/* ------------------------------------------------------------------------------------------ */
const AW = ['#2f6d46', '#8c2f39', '#2c4f8c', '#c99a2e', '#e4d8bd'].map(rgb);

/** Awnings along a side's wall, one per bay. */
function awningRow(c: Ctx, side: number, t0: number, t1: number, edge: number, y: number, cols: RGB[], n: number): void {
  if (c.boarded) return;
  const w = (t1 - t0) / n;
  for (let i = 0; i < n; i++) awning(c.f, side, t0 + i * w + 0.006, t0 + (i + 1) * w - 0.006, edge, y, 0.05, c.wc(cols[i % cols.length]), 0.024);
}

/** Round cafe table with two chairs (near-only). */
function tableSet(c: Ctx, u: number, v: number, y: number): void {
  c.f.cyl(c.s, u, y + 0.012, v, 0.014, 0.004, c.col('#e8e0cc'), 6);
  c.f.box(c.m, u, y, v, 0.004, 0.012, 0.004, c.col('#3a3d42'));
  c.f.box(c.s, u - 0.026, y, v, 0.012, 0.016, 0.012, c.col('#8a6a46'));
  c.f.box(c.s, u + 0.026, y, v, 0.012, 0.016, 0.012, c.col('#8a6a46'));
}

/* ------------------------------------------------------------------------------------------ */
/* Harrods, Knightsbridge, London (Stephens, 1894-1905). Verified: Victorian-style department   */
/* store, 87-135 Brompton Road, opened 1905 on a 5-acre site, Grade II* listed. not verified:   */
/* buff terracotta cladding, corner domes, green awnings, the outline lights at night (all from */
/* general knowledge).                                                                          */
/* ------------------------------------------------------------------------------------------ */
function buildHarrods(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#a8a39a'));
  const U = hu - 0.07, V = hv - 0.14;
  const floors = 4 + (c.area >= 4 ? 1 : 0);
  const top = windowedBlock(f, -U, -V, U, V, Y, floors, { wall: c.col('#c98b62'), trim: c.col('#efe2c4'), roof: c.col('#9a5a40'), shop: true, awning: c.col('#2f6d46'), lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.1 }, c.seed);
  awningRow(c, 0, -U + 0.03, U - 0.03, V, Y + 0.09, [AW[0]], Math.max(3, Math.round(U / 0.14)));
  // darker terracotta frieze band round the top floor
  f.rbox(c.s, -U - 0.03, -V - 0.03, U + 0.03, V + 0.03, top - 0.075, 0.05, c.col('#a9593c'), { top: c.col('#c9886a') });
  for (const s of [-1, 1]) {
    const pu = s * (U - 0.1);
    f.rbox(c.s, pu - 0.09, V - 0.14, pu + 0.09, V - 0.01, top, 0.06, c.col('#e0c9a0'), { top: c.col('#9a948a') });
    f.dome(c.s, pu, top + 0.06, V - 0.075, 0.07, c.col('#7fa392'), 10, 4, 0.9);
    f.cyl(c.m, pu, top + 0.12, V - 0.075, 0.004, 0.05, c.col('#d7b14a'), 4, 0.001);
    // rear corner pavilions, a little taller than the front pair
    f.rbox(c.s, pu - 0.08, -V + 0.01, pu + 0.08, -V + 0.15, top, 0.09, c.col('#e0c9a0'), { top: c.col('#9a948a') });
    f.dome(c.s, pu, top + 0.09, -V + 0.08, 0.065, c.col('#7fa392'), 10, 4, 0.9);
    f.cyl(c.m, pu, top + 0.15, -V + 0.08, 0.004, 0.05, c.col('#d7b14a'), 4, 0.001);
  }
  // raised central attic so the roofline steps up in the middle
  f.rbox(c.s, -U * 0.34, -V * 0.45, U * 0.34, V * 0.15, top, 0.1, c.col('#d9a77e'), { top: c.col('#9a948a') });
  f.gable(c.s, 0, top + 0.1, -V * 0.15, U * 0.68, V * 0.6, 0.06, c.col('#a9593c'), true, 0.01);
  f.gable(c.s, 0, top, V - 0.07, 0.34, 0.12, 0.09, c.col('#c9b087'), true, 0.01);
  glowLine(c, -U, V + 0.03, U, V + 0.03, top - 0.062, c.col('#efe2c4'));
  for (const s of [-1, 1]) glowLine(c, s * U, V + 0.015, s * U, V + 0.015, Y + 0.02, c.col('#efe2c4'), 0.007);
  door(c, 0, V, 0, 1, 0, 0.06, Y + 0.012, Y + 0.1, 0.007, false);
  if (!c.boarded) flagPole(f, U * 0.5, V - 0.05, top, 0.14, c.lot.civCol);
  // Ref: Harrods, London (Stephens, 1905) — buff terracotta store with copper domes & outline lights.
  detail(f, () => {
    for (let i = -3; i <= 3; i++) f.box(c.s, i * U * 0.25, Y + 0.11, V + 0.012, 0.014, top - Y - 0.18, 0.008, c.col('#efe2c4'));
  });
  treeSpots(c, [[-hu + 0.1, hv - 0.06], [hu - 0.1, hv - 0.06]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Galeries Lafayette Haussmann, Paris (Chanut, 1912). Verified: neo-Byzantine glass-and-steel  */
/* dome 43 m high, Art Nouveau staircases, ~70,000 m2, rooftop terrace with a bar. not verified:*/
/* stained-glass colours (modelled amber), dome diameter.                                       */
/* ------------------------------------------------------------------------------------------ */
function buildGaleriesLafayette(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b0aaa0'));
  const U = hu - 0.07, V = hv - 0.1;
  const top = windowedBlock(f, -U, -V, U, V, Y, 5 + (c.area >= 4 ? 1 : 0), { wall: c.col('#dccfb2'), trim: c.col('#efe6d0'), roof: c.col('#7f8a8a'), shop: true, shopUnits: true, lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.1 }, c.seed);
  const r = Math.min(U, V) * 0.5;
  const drumH = 0.1;
  f.cyl(c.s, 0, top, 0, r, drumH, c.col('#e8dcc0'), 14, r * 0.98, c.col('#d8cba8'));
  const amber = c.wc(rgb('#c8a24e'));
  f.dome(c.g, 0, top + drumH, 0, r * 0.94, amber, 14, 6, 1.0, c.on ? 0.15 : 0);
  f.cyl(c.m, 0, top + drumH + r * 0.94, 0, 0.012, 0.07, c.col('#d7b14a'), 5, 0.002);
  detail(f, () => {
    for (let i = 0; i < 14; i += 2) {
      const a = (i / 14) * Math.PI * 2;
      f.box(c.s, Math.cos(a) * r * 0.99, top, Math.sin(a) * r * 0.99, 0.014, drumH + 0.012, 0.014, c.col('#efe6d0'));
    }
    // Ref: Galeries Lafayette Haussmann, Paris (Chanut, 1912) — neo-Byzantine stained-glass dome & rooftop terrace.
    for (let i = -2; i <= 2; i++) f.box(c.s, i * U * 0.34, Y + 0.11, V + 0.006, 0.014, top - Y - 0.16, 0.01, c.col('#efe6d0'));
    for (const s of [-1, 1]) f.rbox(c.s, s * (U * 0.3), V - 0.16, s * (U * 0.68), V - 0.04, top, 0.02, c.col('#74a254'));
  });
  for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    f.cyl(c.s, du * (U - 0.07), top, dv * (V - 0.07), 0.05, 0.06, c.col('#e0d3b6'), 8);
    f.dome(c.s, du * (U - 0.07), top + 0.06, dv * (V - 0.07), 0.05, c.col('#6c8f84'), 8, 3, 0.9);
  }
  door(c, 0, V, 0, 1, 0, 0.07, Y + 0.012, Y + 0.12, 0.007);
  treeSpots(c, [[-hu + 0.1, hv - 0.06], [hu - 0.1, hv - 0.06]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Selfridges, Oxford Street, London (Burnham with Atkinson et al., 1909). Verified: designed by */
/* Daniel Burnham, steel-cage frame, built in phases from the Duke Street corner, polychrome    */
/* "Queen of Time" sculpture over the entrance (Bayes), rooftop gardens/cafes in the 1920s-30s. */
/* not verified: eight giant Ionic columns, Portland stone, bay count.                          */
/* ------------------------------------------------------------------------------------------ */
function buildSelfridgesLondon(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#a9a49b'));
  const U = hu - 0.08, V = hv - 0.16;
  const stone = c.col('#e0d8c4');
  const floors = 5;
  const top = windowedBlock(f, -U, -V, U, V, Y, floors, { wall: stone, trim: c.col('#eee6d2'), roof: c.col('#7b8d86'), shop: true, shopUnits: true, lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.1, bands: false }, c.seed);
  const nCol = clamp(Math.round(U * 4), 4, 8);
  const y0 = Y + 0.17, y1 = top - 0.07;
  for (let i = 0; i < nCol; i++) {
    const u = -U * 0.82 + (i / (nCol - 1)) * U * 1.64;
    f.cyl(c.s, u, y0, V + 0.04, 0.02, y1 - y0, c.col('#efe8d6'), 8, 0.019, c.col('#d9d1bc'));
  }
  f.rbox(c.s, -U * 0.9, V + 0.012, U * 0.9, V + 0.07, y1, 0.05, c.col('#eee6d2'), { top: c.col('#bdb6a4') });
  f.rbox(c.s, -U * 0.9, V - 0.01, U * 0.9, V + 0.07, y0 - 0.025, 0.025, c.col('#d9d1bc'));
  // central pediment over the entablature and a rooftop plant room with louvres
  f.gable(c.s, 0, y1 + 0.05, V + 0.015, U * 0.62, 0.11, 0.075, c.col('#eee6d2'), false, 0);
  f.rbox(c.s, -U * 0.55, -V * 0.5, -U * 0.1, V * 0.1, top, 0.055, c.col('#b9b4a8'), { top: c.col('#8f8b82') });
  f.rbox(c.s, U * 0.15, -V * 0.6, U * 0.5, -V * 0.15, top, 0.04, c.col('#aaa59a'), { top: c.col('#8f8b82') });
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(c.m, -U * 0.5 + i * U * 0.1, top + 0.02, V * 0.1 + 0.002, 0.04, 0.008, 0.004, c.col('#4c535b'));
    f.cyl(c.m, U * 0.35, top + 0.04, -V * 0.35, 0.012, 0.05, c.col('#c9d0d6'), 6, 0.01);
  });
  door(c, 0, V, 0, 1, 0, 0.07, Y + 0.012, Y + 0.14, 0.008, false);
  sign(c, 0, V + 0.075, 0, 1, -0.05, 0.05, Y + 0.145, Y + 0.17, rgb('#e8c870'), 0.95, 0.002);
  clockDial(c, 0, V + 0.075, y0 + 0.07, 0.03);
  for (const pu of [-U * 0.7, U * 0.3]) f.cyl(c.m, pu, top, V - 0.05, 0.005, 0.14, c.col('#f2f0ea'), 5, 0.003);
  treeSpots(c, [[-hu + 0.1, hv - 0.06], [hu - 0.1, hv - 0.06]]);
}

/** Round gilded dial on a front wall (steady glow when lit). */
function clockDial(c: Ctx, u: number, v: number, y: number, r: number): void {
  const col = c.on ? rgb('#ffd980') : c.col('#c9a24a');
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
    c.f.tri(c.on ? c.e : c.s, [u, y, v + 0.004], [u + Math.cos(a0) * r, y + Math.sin(a0) * r, v + 0.004], [u + Math.cos(a1) * r, y + Math.sin(a1) * r, v + 0.004], col, c.on ? 2.7 : 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* La Boqueria (Mercat de Sant Josep), La Rambla, Barcelona. Verified: metal roof built in 1914,*/
/* entrance from La Rambla, Ciutat Vella. not verified: the entrance arch and sign, gable-roof  */
/* hall shape, stall layout (modelled from memory).                                             */
/* ------------------------------------------------------------------------------------------ */
function buildBoqueria(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b3ab9c'));
  const U = hu - 0.09, V = hv - 0.07;
  const wallH = 0.15;
  f.rbox(c.s, -U, -V, U, V, Y, wallH, c.col('#d6c7a4'), { top: c.col('#bdb293') });
  for (const sd of sidesOf(-U, -V, U, V)) {
    if (sd.d === 0) continue;
    const n = clamp(Math.round(sd.w / 0.14), 3, 14);
    grid(c, sd, -sd.w / 2 + 0.04, sd.w / 2 - 0.04, Y + 0.03, Y + wallH - 0.03, n, 1, 100, { wf: 0.5, round: true });
  }
  const rh = Math.min(0.22, U * 0.5);
  f.gable(c.s, 0, Y + wallH, 0, 2 * U + 0.03, 2 * V + 0.03, rh, c.col('#6b8a82'), false, 0.012);
  f.rbox(c.g, -U * 0.22, -V + 0.1, U * 0.22, V - 0.1, Y + wallH + rh * 0.62, 0.07, c.wc(rgb('#6f8f96')), { top: c.col('#4f6a64'), e: c.on ? 0.12 : 0 });
  const front: Side = sidesOf(-U, -V, U, V)[0];
  arch(c, 0, V, 0, 1, 0, Math.min(0.13, U * 0.4), Y + 0.015, Y + wallH + 0.08, 8, 0.006, rgb('#7d9aa3'), 6);
  sign(c, 0, V, 0, 1, -0.12, 0.12, Y + wallH + 0.09, Y + wallH + 0.115, rgb('#ffcf5a'), 0.95, 0.007);
  const nAw = Math.max(3, Math.round((2 * V) / 0.16));
  for (const [side, edge] of [[1, U], [3, -U]] as Array<[number, number]>) awningRow(c, side, -V + 0.03, V - 0.03, edge, Y + 0.1, AW, nAw);
  // lit stalls: a lantern over every awning bay on both long sides
  for (const edge of [U + 0.045, -U - 0.045]) for (let i = 0; i < nAw; i++) lantern(c, edge, Y + 0.135, -V + 0.03 + ((i + 0.5) / nAw) * (2 * V - 0.06), 0.012);
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(c.s, -U * 0.6 + i * U * 0.24, Y, V + 0.05, 0.05, 0.025, 0.035, c.col(i % 2 ? '#c9552f' : '#6a9a3a'));
  });
  void front;
  treeSpots(c, [[-hu + 0.08, hv - 0.04], [hu - 0.08, hv - 0.04]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Mercado de San Miguel, Madrid (Alfonso Dubé, 1916). Verified: inaugurated 13 May 1916,       */
/* wrought iron and glass over two floors (1,764 m2), marble, granite, metal and glass.        */
/* not verified: facade proportions, colours.                                                   */
/* ------------------------------------------------------------------------------------------ */
function buildSanMiguel(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b9b1a2'));
  const U = hu - 0.1, V = hv - 0.1;
  const gh = 0.24;
  const iron = c.col('#3f5a50');
  f.rbox(c.s, -U - 0.01, -V - 0.01, U + 0.01, V + 0.01, Y, 0.04, c.col('#a9a398'));
  f.rbox(c.g, -U, -V, U, V, Y + 0.04, gh, hallGlass(c, c.wc(rgb('#9fc2c8'))), { top: iron, e: c.on ? 0.3 : 0 });
  const nU = clamp(Math.round((2 * U) / 0.11), 4, 22), nV = clamp(Math.round((2 * V) / 0.11), 4, 22);
  for (let i = 0; i <= nU; i++) for (const v of [-V, V]) f.box(c.m, -U + (i / nU) * 2 * U, Y + 0.04, v + (v > 0 ? 0.006 : -0.006), 0.01, gh, 0.01, iron);
  for (let i = 1; i < nV; i++) for (const u of [-U, U]) f.box(c.m, u + (u > 0 ? 0.006 : -0.006), Y + 0.04, -V + (i / nV) * 2 * V, 0.01, gh, 0.01, iron);
  f.gable(c.g, 0, Y + 0.04 + gh, 0, 2 * U, 2 * V, 0.16, c.wc(rgb('#8fb4bc')), true, 0.01);
  f.rbox(c.m, -U * 0.98, -0.004, U * 0.98, 0.004, Y + 0.04 + gh + 0.16, 0.012, iron);
  for (const s of [-1, 1]) {
    f.rbox(c.s, s * U - 0.03, V - 0.03, s * U + 0.03, V + 0.01, Y + 0.04, gh + 0.06, c.col('#d4cdbd'), { top: c.col('#a9a398') });
  }
  door(c, 0, V, 0, 1, 0, 0.06, Y + 0.045, Y + 0.2, 0.01);
  // Ref: Mercado de San Miguel, Madrid (Dube, 1916) — wrought-iron & glass market hall with corner limestone piers.
  detail(f, () => {
    for (let i = 0; i < 4; i++) tableSet(c, -U * 0.6 + i * U * 0.4, hv - 0.04, Y);
    for (const s of [-1, 1]) {
      f.cyl(c.m, s * (U - 0.01), Y + 0.04 + gh, V - 0.01, 0.012, 0.06, iron, 6, 0.004);
      f.rbox(c.s, s * (U + 0.01), -V * 0.5, s * (U + 0.055), V * 0.5, Y + 0.16, 0.014, c.col('#7a3b34'));
    }
    for (let i = -2; i <= 2; i++) f.box(c.m, i * U * 0.35, Y + 0.04 + gh + 0.16, 0, 0.008, 0.025, 0.008, iron);
  });
  treeSpots(c, [[-hu + 0.06, -hv + 0.1], [hu - 0.06, -hv + 0.1]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Katz's Delicatessen, Houston Street, New York. Verified: corner of Houston and Ludlow, the   */
/* storefront facade on Houston dates from 1946-49, side sign "Katz's, that's all!".            */
/* not verified: brick tenement, fire escape, neon blade sign, rooftop water tank (all memory). */
/* ------------------------------------------------------------------------------------------ */
function buildKatzDeli(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#7d7a74'));
  const U = hu - 0.2, V = hv - 0.2;
  const brick = c.col('#a4473a');
  const top = windowedBlock(f, -U, -V, U, V, Y, 3, { wall: brick, trim: c.col('#d9cdb2'), roof: c.col('#3f464e'), shop: true, shopUnits: true, lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.1 }, c.seed);
  // a broad striped awning over the shopfront, with the neon sign band riding above it
  awningRow(c, 0, -U + 0.02, U - 0.02, V, Y + 0.115, [rgb('#c8372d'), rgb('#efe6d0')], Math.max(4, Math.round(U / 0.07)));
  sign(c, 0, V, 0, 1, -U * 0.85, U * 0.85, Y + 0.17, Y + 0.215, rgb('#ff4a3a'), 0.95, 0.018);
  sign(c, U, 0, 1, 0, -V * 0.7, V * 0.7, Y + 0.17, Y + 0.2, rgb('#ff4a3a'), 0.95, 0.028);
  sign(c, U, V - 0.05, 1, 0, -0.04, 0.04, Y + 0.1, Y + 0.3, rgb('#ff4a3a'), 0.95, 0.021);
  const fe = c.col('#3d4248');
  const fx = U + 0.03;
  for (let fl = 1; fl < 4; fl++) {
    const y = Y + 0.04 + fl * 0.105;
    f.box(c.m, fx + 0.02, y, -V * 0.1, 0.04, 0.008, 0.18, fe);
    emitStrut(f, c.m, [fx + 0.04, y, -V * 0.1 - 0.08], [fx + 0.04, y - 0.105, -V * 0.1 + 0.08], 0.004, fe);
  }
  const wy = top;
  for (const [du, dv] of [[-0.06, -0.05], [0.06, -0.05], [-0.06, 0.05], [0.06, 0.05]]) f.box(c.m, du, wy, dv, 0.008, 0.05, 0.008, fe);
  f.cyl(c.s, 0, wy + 0.05, 0, 0.07, 0.09, c.col('#8a6a46'), 10, 0.07, c.col('#6a4f36'));
  emitLoft(f, c.s, regularRing(10, 0.08, 0.08), regularRing(10, 0.004, 0.004), wy + 0.14, wy + 0.2, c.col('#6a4f36'), c.col('#6a4f36'), 0, true);
  // Ref: Katz's Delicatessen, New York (1949 front) — brick corner tenement with neon signs, fire escape & water tower.
  detail(f, () => {
    f.rbox(c.s, -U + 0.04, -V + 0.04, -U + 0.14, -V + 0.14, wy, 0.035, c.col('#9aa0a6'));
    for (let i = -1; i <= 1; i++) f.box(c.m, i * U * 0.6, Y, V + 0.08, 0.012, 0.032, 0.012, fe);
  });
  treeSpots(c, [[-hu + 0.08, hv - 0.06]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Cafe Central, Palais Ferstel, Vienna. Verified: ground floor of the former Bank and Stock    */
/* Exchange building by Heinrich von Ferstel, Herrengasse 14, café opened 1876. not verified:   */
/* neo-Gothic detailing, pointed arcade, steep slate roof (from memory).                        */
/* ------------------------------------------------------------------------------------------ */
function buildCafeCentral(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#aaa59a'));
  const U = hu - 0.1, V = hv - 0.1;
  const wall = c.col('#d9caa6');
  const top = windowedBlock(f, -U, -V, U, V, Y, 3, { wall, trim: c.col('#ece0c2'), roof: c.col('#6a7480'), shop: true, awning: c.col('#7a2a2a'), lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.11 }, c.seed);
  pitchedRoof(f, -U, -V, U, V, top, 0.17, c.col('#5f6c7a'), { kind: 'hip', overhang: 0.02 });
  for (const s of [-1, 1]) {
    f.cyl(c.s, s * (U - 0.03), top, V - 0.03, 0.035, 0.1, wall, 8);
    emitLoft(f, c.s, regularRing(8, 0.04, 0.04, 0, s * (U - 0.03), V - 0.03), regularRing(8, 0.004, 0.004, 0, s * (U - 0.03), V - 0.03), top + 0.1, top + 0.22, c.col('#5f6c7a'), c.col('#5f6c7a'), 0, true);
    f.cyl(c.m, s * (U - 0.03), top + 0.22, V - 0.03, 0.004, 0.05, c.col('#d7b14a'), 4, 0.001);
  }
  for (let i = 0; i < 5; i++) {
    const u = -U * 0.8 + i * U * 0.4;
    arch(c, 0, V, 0, 1, u, 0.035, Y + 0.05, Y + 0.14, 20 + i, 0.009, GLASS, 5);
  }
  glowLine(c, -U * 0.5, V + 0.02, U * 0.5, V + 0.02, Y + 0.17, c.col('#d7b14a'));
  // Ref: Cafe Central, Palais Ferstel, Vienna (1876) — neo-Gothic stone arcades, corner turrets & steep slate roof.
  detail(f, () => {
    for (let i = 0; i < 3; i++) tableSet(c, -U * 0.5 + i * U * 0.5, hv - 0.05, Y);
    for (let i = -2; i <= 2; i++) f.box(c.s, i * U * 0.38, Y + 0.02, V + 0.006, 0.014, top - Y - 0.04, 0.01, c.col('#ece0c2'));
    f.rbox(c.m, -U * 0.72, hv - 0.09, U * 0.72, hv - 0.08, Y + 0.02, 0.012, c.col('#4c535b'));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Cafe de Flore, Boulevard Saint-Germain, Paris. Verified: corner of Boulevard Saint-Germain   */
/* and Rue Saint-Benoit, 6th arrondissement, at least two floors above the shopfront. not       */
/* verified: green awnings, rattan terrace, cream stone, mansard roof.                          */
/* ------------------------------------------------------------------------------------------ */
function buildCafeFlore(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b0aaa0'));
  const U = hu - 0.14, V = hv - 0.16;
  const top = windowedBlock(f, -U, -V, U, V, Y, 4, { wall: c.col('#e3d6b8'), trim: c.col('#f2e9d2'), roof: c.col('#6f747a'), shop: true, shopUnits: false, awning: c.col('#2f5d45'), awningSides: [0, 1], lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.1 }, c.seed);
  // flat zinc roof with a round corner turret (not the steep roof of Cafe Central)
  const tr = Math.min(0.075, U * 0.3), tcu = U - tr * 0.7, tcv = V - tr * 0.7;
  f.cyl(c.s, tcu, top, tcv, tr, 0.13, c.col('#eadfc4'), 10, tr);
  f.cyl(c.m, tcu, top + 0.13, tcv, tr * 1.12, 0.012, c.col('#2f5d45'), 10, tr * 1.12);
  emitLoft(f, c.s, regularRing(10, tr * 1.06, tr * 1.06, 0, tcu, tcv), regularRing(10, 0.004, 0.004, 0, tcu, tcv), top + 0.142, top + 0.25, c.col('#4f7f66'), c.col('#4f7f66'), 0, true);
  f.cyl(c.m, tcu, top + 0.25, tcv, 0.004, 0.05, c.col('#d7b14a'), 4, 0.001);
  f.box(c.s, -U * 0.45, top, -V * 0.35, 0.03, 0.1, 0.03, c.col('#a4473a'));
  f.box(c.s, -U * 0.1, top, -V * 0.35, 0.03, 0.08, 0.03, c.col('#a4473a'));
  sign(c, 0, V, 0, 1, -U * 0.55, U * 0.55, Y + 0.115, Y + 0.14, rgb('#f4e9cf'), 0.95, 0.016);
  door(c, U * 0.7, V, 0, 1, 0, 0.03, Y + 0.012, Y + 0.09, 0.008, false);
  // Ref: Cafe de Flore, Paris — Saint-Germain corner cafe with green awnings, rattan terrace & round turret.
  detail(f, () => {
    for (let i = 0; i < 4; i++) tableSet(c, -U * 0.7 + i * U * 0.45, V + 0.065, Y);
    f.box(c.m, hu - 0.07, Y, hv - 0.07, 0.03, 0.09, 0.03, c.col('#2f5d45'));
    for (let i = -2; i <= 2; i++) f.box(c.s, i * U * 0.34, Y + 0.14, V + 0.005, 0.012, top - Y - 0.16, 0.008, c.col('#f2e9d2'));
    f.rbox(c.s, -U * 0.7, -V * 0.1, -U * 0.2, V * 0.45, top, 0.025, c.col('#6ea052'));
  });
  lantern(c, -U + 0.02, Y + 0.1, V + 0.012);
}

/* ------------------------------------------------------------------------------------------ */
/* Ye Olde Trip to Jerusalem, Nottingham. Verified: built against the sandstone of Castle Rock,*/
/* rock-cut caves behind, 17th-century timber-framed range, brick and timber with clay-tiled   */
/* roofs, Z-shaped plan with a taller 3-storey 18th-century corner; the 1189 date is unproven. */
/* not verified: whitewash, chimney positions.                                                  */
/* ------------------------------------------------------------------------------------------ */
function buildTripInn(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#9c9588'));
  const U = hu - 0.08;
  const cliffD = Math.min(0.3, hv * 0.55);
  const sand = c.col('#b08f5c');
  const b0 = -hv + 0.05;
  f.rbox(c.s, -U, b0, U, b0 + cliffD, Y, 0.34, sand, { top: c.col('#8f7a52') });
  f.rbox(c.s, -U * 0.7, b0, U * 0.45, b0 + cliffD * 0.7, Y + 0.34, 0.14, shade(sand, 0.94), { top: c.col('#7f8a58') });
  f.rbox(c.s, -U * 0.4, b0, U * 0.1, b0 + cliffD * 0.5, Y + 0.48, 0.1, shade(sand, 0.9), { top: c.col('#7f8a58') });
  const v0 = b0 + cliffD + 0.02, V = hv - 0.1;
  const wall = c.col('#eee8d8');
  const wl = windowedBlock(f, -U, v0, U * 0.35, V, Y, 2, { wall, trim: c.col('#5a4636'), roof: c.col('#8a5a3c'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, parapet: false, bayW: 0.12, shop: true }, c.seed);
  pitchedRoof(f, -U, v0, U * 0.35, V, wl, 0.13, c.col('#a24d38'), { kind: 'gable', ridgeU: true, overhang: 0.025, chimney: true });
  const tw = windowedBlock(f, U * 0.4, v0, U, V - 0.05, Y, 3, { wall: c.col('#d8c7a6'), trim: c.col('#5a4636'), roof: c.col('#8a5a3c'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, parapet: false, bayW: 0.12 }, c.seed + 5);
  pitchedRoof(f, U * 0.4, v0, U, V - 0.05, tw, 0.12, c.col('#a24d38'), { kind: 'hip', overhang: 0.02 });
  door(c, -U * 0.4, V, 0, 1, 0, 0.035, Y + 0.012, Y + 0.1, 0.012, false);
  // Ref: Ye Olde Trip to Jerusalem, Nottingham — whitewashed half-timbered inn carved into sandstone cliff.
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(c.s, -U + 0.05 + i * (U * 1.3 / 6), Y + 0.04, V + 0.011, 0.012, 0.18, 0.006, c.col('#4a382a'));
    f.box(c.m, -U * 0.1, Y + 0.17, V + 0.04, 0.012, 0.012, 0.05, c.col('#3d4248'));
    f.box(c.s, -U * 0.1, Y + 0.12, V + 0.06, 0.05, 0.045, 0.006, c.col('#e8d9a8'));
    f.rbox(c.s, -U * 0.65, b0 + 0.02, U * 0.4, b0 + cliffD * 0.65, Y + 0.34, 0.014, c.col('#c2b290'));
  });
  lantern(c, -U * 0.6, Y + 0.12, V + 0.015);
}

/* ------------------------------------------------------------------------------------------ */
/* Burlington Arcade, London (Samuel Ware, 1819). Verified: built 1818, opened 1819, 196 yards  */
/* (179 m) from Piccadilly to Burlington Gardens, top-lit walkway, about 40 two-storey shops,   */
/* Piccadilly facade of 1911 with sculptures, beadles in top hats. not verified: the glazed     */
/* ridge roof shape, cream Regency fronts.                                                      */
/* ------------------------------------------------------------------------------------------ */
function buildBurlingtonArcade(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#a8a398'));
  const U = hu - 0.08, V = hv - 0.08, a = clamp(hu * 0.17, 0.1, 0.2);
  const rowTop = Y + 0.025 + 0.15 * 1.5 + 0.0;
  let top = rowTop;
  for (const s of [-1, 1]) {
    const u0 = s > 0 ? a : -U, u1 = s > 0 ? U : -a;
    top = windowedBlock(f, u0, -V, u1, V, Y, 2, { wall: c.col('#e6d9b8'), trim: c.col('#f2e9d2'), roof: c.col('#7a8088'), shop: true, shopUnits: true, shopSides: [s > 0 ? 3 : 1], awningSides: [s > 0 ? 3 : 1], lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.11, blind: [s > 0 ? 1 : 3, 0, 2] }, c.seed + s);
    pitchedRoof(f, u0, -V, u1, V, top, 0.06, c.col('#5e6872'), { kind: 'hip', overhang: 0.008 });
  }
  const gs = emisLen(c.g);
  f.gable(c.g, 0, top - 0.02, 0, 2 * a, 2 * V - 0.03, 0.1, hallGlass(c, c.wc(rgb('#a9cbd2'))), false, 0);
  if (c.on) glowSince(c.g, gs, 0.28);
  glowLine(c, 0, -V, 0, V, top + 0.08, c.col('#4c535b'));
  detail(f, () => {
    for (const s of [-1, 1]) for (const v of [-V * 0.55, V * 0.35]) f.box(c.s, s * (a + (U - a) * 0.5), top + 0.02, v, 0.03, 0.07, 0.03, c.col('#8a4a38'));
    for (let i = 0; i <= 8; i++) f.box(c.m, 0, top - 0.02, -V + (i / 8) * 2 * V, 2 * a, 0.006, 0.006, c.col('#4c535b'));
  });
  f.rbox(c.s, -a - 0.02, V - 0.05, a + 0.02, V + 0.012, Y + 0.17, 0.1, c.col('#efe6d0'), { top: c.col('#bdb6a4') });
  arch(c, 0, V, 0, 1, 0, a * 0.8, Y + 0.01, Y + 0.17, 7, 0.006, rgb('#d9c07a'), 6);
  sign(c, 0, V + 0.012, 0, 1, -a * 0.6, a * 0.6, Y + 0.19, Y + 0.22, rgb('#e8c870'), 0.95, 0.004);
  // Ref: Burlington Arcade, London (Ware, 1819) — Regency two-storey shopping arcade under a glazed ridge vault.
  detail(f, () => {
    f.box(c.s, a + 0.05, Y, V + 0.03, 0.02, 0.07, 0.02, c.col('#3b404d'));
    for (const s of [-1, 1]) f.box(c.s, s * (a + 0.06), Y + 0.02, V + 0.019, 0.016, 0.22, 0.01, c.col('#f2e9d2'));
    f.rbox(c.s, -a - 0.025, V - 0.06, a + 0.025, V + 0.016, Y + 0.272, 0.016, c.col('#f2e9d2'));
  });
  lantern(c, -a - 0.03, Y + 0.12, V + 0.01);
}

/* ------------------------------------------------------------------------------------------ */
/* Galleria Vittorio Emanuele II, Milan (Mengoni, 1877). Verified: two glass-vaulted arcades    */
/* crossing in an octagon, vaults ~14.5 m wide and 8.5 m high, glass dome ~37.5 m across, four- */
/* storey double arcade, triumphal-arch entrance. not verified: arm lengths, facade colours.    */
/* ------------------------------------------------------------------------------------------ */
function buildGalleriaVittorio(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b4aea2'));
  const U = hu - 0.07, V = hv - 0.07, a = clamp(hu * 0.13, 0.1, 0.18);
  let top = 0;
  for (const [u0, u1, v0, v1] of [[a, U, a, V], [-U, -a, a, V], [a, U, -V, -a], [-U, -a, -V, -a]] as Array<[number, number, number, number]>) {
    top = windowedBlock(f, u0, v0, u1, v1, Y, 4, { wall: c.col('#e0d2ae'), trim: c.col('#f0e6cc'), roof: c.col('#8a8f94'), shop: true, shopUnits: u0 > 0 && v0 > 0, lit: c.lit, boarded: c.boarded, clutter: false, bayW: 0.11 }, c.seed + Math.round(u0 * 7 + v0 * 13));
  }
  const gl = c.wc(rgb('#a7ccd4'));
  const rise = a * 0.9, spring = top - 0.1;
  f.barrelU(c.g, -U, U, -a, a, spring, rise, gl, 8, c.on ? 0.16 : 0, shade(gl, 0.9));
  f.barrelV(c.g, -a * 0.96, a * 0.96, -V, V, spring - 0.012, rise, shade(gl, 0.95), 8, c.on ? 0.16 : 0, shade(gl, 0.9));
  const dr = a * 1.5;
  f.cyl(c.s, 0, spring + 0.004, 0, dr, 0.05, c.col('#e8dcc0'), 8, dr * 0.98, c.col('#cfc3a4'));
  f.dome(c.g, 0, spring + 0.054, 0, dr * 0.95, shade(gl, 1.04), 8, 5, 0.8, c.on ? 0.2 : 0);
  f.cyl(c.m, 0, spring + 0.054 + dr * 0.76, 0, 0.008, 0.07, c.col('#4c535b'), 5, 0.002);
  f.rbox(c.s, -a - 0.1, V - 0.06, a + 0.1, V + 0.012, Y, top - Y + 0.06, c.col('#efe6d0'), { top: c.col('#bdb6a4') });
  arch(c, 0, V + 0.012, 0, 1, 0, a * 0.8, Y + 0.01, top - 0.1, 9, 0.006, rgb('#f0d68a'), 8);
  sign(c, 0, V + 0.012, 0, 1, -a, a, top - 0.06, top - 0.03, rgb('#e8c870'), 0.95, 0.004);
  detail(f, () => {
    for (let i = 0; i <= 8; i++) {
      const u = -U + (i / 8) * 2 * U;
      f.box(c.m, u, spring, 0, 0.006, 0.006, 2 * a, c.col('#4c535b'));
    }
    // Ref: Galleria Vittorio Emanuele II, Milan (Mengoni, 1877) — cruciform glass-vaulted arcade & octagonal dome.
    for (const s of [-1, 1]) f.box(c.s, s * (a + 0.09), Y + 0.02, V + 0.012, 0.022, top - Y, 0.014, c.col('#f0e6cc'));
    f.cyl(c.s, 0, spring + 0.054 + dr * 0.72, 0, 0.028, 0.03, c.col('#efe6d0'), 8);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Apple Fifth Avenue, New York (Bohlin Cywinski Jackson, 2006). Verified: transparent glass    */
/* cube 9.8 m a side on the plaza of the General Motors Building (1968), 62 circular frosted    */
/* skylights set in the stone floor, 18 reflective sky lenses, honey locust trees, low          */
/* fountains, store below ground. The logo is not modelled. not verified: tower proportions.    */
/* ------------------------------------------------------------------------------------------ */
function buildGlassCubeStore(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#cfcac0'));
  const tu = clamp(hu * 0.55, 0.2, 0.6);
  const back = -hv + 0.08;
  const H = 1.25 * c.k;
  const top = stack(c, () => rectRing(-tu, back, tu, back + 0.26), Y, H, rgb('#e6e3da'), rgb('#9fb4be'), rgb('#cfcbc0'), 1, true);
  f.rbox(c.s, -tu * 0.5, back + 0.06, tu * 0.5, back + 0.2, top, 0.05, c.col('#bfc3c6'), { top: c.col('#8f969c') });
  const s = clamp(Math.min(hu, hv) * 0.72, 0.3, 0.9), cv = Math.min(hv - 0.3 + s * 0.2, back + 0.26 + 0.05 + s / 2);
  const glass = c.wc(rgb('#cfe6ec'));
  f.rbox(c.g, -s / 2, cv - s / 2, s / 2, cv + s / 2, Y, s, hallGlass(c, glass), { top: c.col('#dfe9ec'), e: c.on ? 0.26 : 0 });
  // bright roof edges and a lit spiral stair at the heart of the cube
  for (const [u0, v0, u1, v1] of [[-s / 2, cv - s / 2, s / 2, cv - s / 2], [-s / 2, cv + s / 2, s / 2, cv + s / 2], [-s / 2, cv - s / 2, -s / 2, cv + s / 2], [s / 2, cv - s / 2, s / 2, cv + s / 2]]) glowLine(c, u0, v0, u1, v1, Y + s, c.col('#aeb4b8'), 0.01);
  f.cyl(c.on ? c.e : c.m, 0, Y, cv, 0.03, s * 0.92, c.on ? rgb('#ffe9c0') : c.col('#aeb4b8'), 8, 0.03, undefined, c.on ? 0.6 : 0);
  detail(f, () => {
    for (let i = 0; i <= 3; i++) {
      const t = -s / 2 + (i / 3) * s;
      f.box(c.m, t, Y, cv + s / 2 + 0.005, 0.006, s, 0.006, c.col('#aeb4b8'));
      f.box(c.m, t, Y + s, cv, 0.006, 0.006, s, c.col('#aeb4b8'));
      f.box(c.m, -s / 2 - 0.005, Y, cv + t, 0.006, s, 0.006, c.col('#aeb4b8'));
    }
  });
  const ring: Array<[number, number]> = [];
  for (let i = -2; i <= 2; i++) for (let j = 0; j < 2; j++) ring.push([i * 0.13, cv + s / 2 + 0.12 + j * 0.1]);
  ring.forEach(([u, v], i) => {
    if (Math.abs(u) > hu - 0.08 || v > hv - 0.06) return;
    if (c.on) f.cyl(c.g, u, Y + 0.003, v, 0.025, 0.003, rgb('#eaf4f6'), 8, 0.025, undefined, 0.17);
    else f.cyl(c.s, u, Y + 0.003, v, 0.025, 0.003, c.col('#dde4e6'), 8);
    if (i % 3 === 0) f.cyl(c.m, u + 0.06, Y, v, 0.02, 0.012, c.col('#c9d0d6'), 8);
  });
  pool(c, -hu + 0.1, cv - 0.1, -s / 2 - 0.08, cv + 0.1, Y, c.col('#d6d2c8'));
  pool(c, s / 2 + 0.08, cv - 0.1, hu - 0.1, cv + 0.1, Y, c.col('#d6d2c8'));
  treeSpots(c, [[-hu + 0.1, hv - 0.08], [hu - 0.1, hv - 0.08], [-hu + 0.1, cv + 0.25], [hu - 0.1, cv + 0.25]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Autostadt Car Towers, Wolfsburg (Gunter Henn, 2000). Verified: two glass silos (AutoTurme)   */
/* each 60 m tall for new cars, cars lifted at 1.5 m/s, a 700 m tunnel to the Volkswagen plant. */
/* not verified: floors per tower, glass tint, pavilion layout.                                 */
/* ------------------------------------------------------------------------------------------ */
function buildCarTowers(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b4b1aa'));
  const r = clamp(hu * 0.22, 0.1, 0.28);
  const H = 1.5 * c.k;
  const du = Math.min(hu - r - 0.07, r * 2.1);
  const levels = 12, lh = H / levels;
  const vc = -0.05 * hv;
  const glass = c.wc(rgb('#8fbccf'));
  for (const s of [-1, 1]) {
    const cu = s * du;
    const ringAt = (k: number): Pt2[] => regularRing(14, r * k, r * k, 0, cu, vc);
    // a lit band every other level (window-band glow), the rest plain glass, so the tower reads as floors not a neon tube
    for (let l = 0; l < levels; l++) {
      const lit = c.on && (l + (s > 0 ? 1 : 0)) % 2 === 0;
      emitLoft(f, c.g, ringAt(1), ringAt(1), Y + l * lh + 0.006, Y + (l + 1) * lh - 0.004, lit ? hallGlass(c, glass) : glass, c.col('#aab4ba'), lit ? 0.16 : 0, l === levels - 1);
    }
    for (let l = 0; l <= levels; l++) emitLoft(f, c.m, ringAt(1.04), ringAt(1.04), Y + l * lh - 0.004, Y + l * lh + 0.006, c.col('#9aa4aa'), c.col('#9aa4aa'), 0, false);
    detail(f, () => {
      for (let l = 0; l < levels; l++) {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + l * 0.5;
          f.box(c.s, cu + Math.cos(a) * r * 1.03, Y + l * lh + 0.012, vc + Math.sin(a) * r * 1.03, 0.035, 0.03, 0.035, c.wc(P.cars[(i + l) % P.cars.length]));
        }
      }
    });
  }
  f.rbox(c.s, -du, vc - 0.02, du, vc + 0.02, Y, 0.05, c.col('#aab4ba'));
  pool(c, -hu + 0.1, hv - 0.3, hu - 0.1, hv - 0.12, Y, c.col('#c9c9c3'));
  lampPost(f, -du, hv - 0.06, Y, 0.09, c.on);
  lampPost(f, du, hv - 0.06, Y, 0.09, c.on);
}

/* ------------------------------------------------------------------------------------------ */
/* Raffles Hotel, Singapore. Verified: colonial style, 3 floors, opened 1887, main building done*/
/* 1899, Palm Court wing 1894, Long Bar (Singapore Sling) moved to an adjoining arcade 1989-91. */
/* not verified: white walls, arcaded verandahs, roof colour (slate-grey modelled).             */
/* ------------------------------------------------------------------------------------------ */
function buildRaffles(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#b9b09a'));
  const U = hu - 0.08, V = hv - 0.2;
  const white = c.col('#f1ece0');
  const top = windowedBlock(f, -U, -V, U, V, Y, 3, { wall: white, trim: c.col('#ffffff'), roof: c.col('#6f7a78'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, parapet: false, bayW: 0.11, win: c.col('#3f6a5a') }, c.seed);
  pitchedRoof(f, -U, -V, U, V, top, 0.16, c.col('#6f7a78'), { kind: 'hip', overhang: 0.03, dormers: 3, lit: c.lit });
  const nC = clamp(Math.round(U * 7), 5, 14);
  for (const lv of [0, 1]) {
    const y = Y + lv * 0.115;
    for (let i = 0; i <= nC; i++) f.cyl(c.s, -U + 0.02 + (i / nC) * (2 * U - 0.04), y, V + 0.07, 0.01, 0.105, white, 6);
    f.rbox(c.s, -U, V + 0.01, U, V + 0.09, y + 0.105, 0.012, c.col('#e6dfd0'), { top: c.col('#6f7a78') });
  }
  f.gable(c.s, 0, top, V - 0.1, 0.3, 0.2, 0.1, c.col('#6f7a78'), false, 0.012);
  door(c, 0, V + 0.09, 0, 1, 0, 0.05, Y + 0.012, Y + 0.1, 0.008, false);
  sign(c, 0, V + 0.09, 0, 1, -0.1, 0.1, Y + 0.108, Y + 0.13, rgb('#ffd890'), 0.95, 0.012);
  flagPole(f, 0, V - 0.12, top + 0.06, 0.14, c.lot.civCol);
  treeSpots(c, [[-U + 0.05, hv - 0.07], [U - 0.05, hv - 0.07], [-U * 0.45, hv - 0.07], [U * 0.45, hv - 0.07]]);
  // Ref: Raffles Hotel, Singapore (1899) — white colonial verandah arcades with hipped slate roof & palm court.
  detail(f, () => {
    lampPost(f, -U * 0.2, hv - 0.06, Y, 0.09, c.on);
    lampPost(f, U * 0.2, hv - 0.06, Y, 0.09, c.on);
    f.rbox(c.m, -U, V + 0.078, U, V + 0.088, Y + 0.115, 0.024, c.col('#e6dfd0'));
    for (const s of [-1, 1]) f.rbox(c.s, s * U * 0.45 - 0.05, V + 0.02, s * U * 0.45 + 0.05, V + 0.08, top, 0.024, c.col('#6f7a78'));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Guinness Storehouse, Dublin (1902). Verified: built 1902 as a fermentation plant, Chicago    */
/* School style, first multi-storey steel-framed building in Ireland, seven floors around a     */
/* glass atrium shaped like a pint, Gravity Bar on the 7th floor. not verified: brick colour,   */
/* the glass crown of the bar.                                                                  */
/* ------------------------------------------------------------------------------------------ */
function buildGuinnessStorehouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#9d988e'));
  const U = hu - 0.09, V = hv - 0.09;
  const top = windowedBlock(f, -U, -V, U, V, Y, 6, { wall: c.col('#b9784f'), trim: c.col('#8a9096'), roof: c.col('#7a766f'), lit: c.lit, boarded: c.boarded, clutter: false, shop: true, awning: c.col('#3d3d3d'), bayW: 0.12, wFrac: 0.7, piers: true }, c.seed);
  const r = Math.min(U, V) * 0.45;
  f.cyl(c.g, 0, top, 0, r, 0.075, c.wc(rgb('#8fb6c4')), 12, r, c.col('#5a5f66'), c.on ? 0.17 : 0);
  f.cyl(c.m, 0, top + 0.075, 0, r * 1.06, 0.01, c.col('#c9d0d6'), 12, r * 1.06);
  const pr = r * 0.5;
  emitLoft(f, c.g, regularRing(10, pr * 0.6, pr * 0.6), regularRing(10, pr, pr), top + 0.085, top + 0.27, c.wc(rgb('#4c3628')), c.col('#4c3628'), c.on ? 0.14 : 0, false);
  emitLoft(f, c.s, regularRing(10, pr, pr), regularRing(10, pr * 0.98, pr * 0.98), top + 0.27, top + 0.3, c.col('#f2ead8'), c.col('#f6efe0'), 0, true);
  f.rbox(c.s, -U + 0.02, -V + 0.02, U - 0.02, V - 0.02, top, 0.014, c.col('#9aa0a6'));
  // Ref: Guinness Storehouse, Dublin (1902) — Chicago-style brick & steel frame crowned by pint-shaped Gravity Bar.
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const pu = -U + 0.1 + i * (2 * U - 0.2) / 3;
      f.box(c.m, pu, Y, V + 0.012, 0.012, top - Y, 0.012, c.col('#3d4248'));
      f.box(c.s, pu, Y + 0.01, V + 0.02, 0.028, 0.11, 0.018, c.col('#8a9096'));
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(c.m, Math.cos(a) * r * 1.02, top + 0.014, Math.sin(a) * r * 1.02, 0.008, 0.06, 0.008, c.col('#c9d0d6'));
    }
  });
  door(c, 0, V, 0, 1, 0, 0.05, Y + 0.012, Y + 0.12, 0.008, false);
  treeSpots(c, [[-hu + 0.08, hv - 0.05], [hu - 0.08, hv - 0.05]]);
}

/* ------------------------------------------------------------------------------------------ */
/* AEG Turbine Hall, Berlin-Moabit (Behrens & Bernhard, 1909). Verified: main hall 25.6 m wide, */
/* 25 m high, 123 m long (207 m after 1939), 22 steel frames every 9 m, large glass windows     */
/* between steel columns on both sides leaning inward at the top, concrete gable ends with      */
/* metal-strapped piers. not verified: the polygonal gable outline, roof skylight.              */
/* ------------------------------------------------------------------------------------------ */
function buildTurbineHall(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#a29e96'));
  const U = Math.min(hu - 0.12, 0.34 + (hu - 0.5) * 0.4), V = hv - 0.08;
  const H = 0.34;
  const conc = c.col('#c3c0b6');
  f.rbox(c.g, -U + 0.04, -V + 0.04, U - 0.04, V - 0.06, Y, H, hallGlass(c, c.wc(rgb('#8fb0b8'))), { top: c.col('#6f6f6a'), e: c.on ? 0.3 : 0 });
  const n = clamp(Math.round((2 * V) / 0.13), 4, 18);
  for (let i = 0; i <= n; i++) for (const s of [-1, 1]) f.box(c.m, s * (U - 0.04 + 0.006), Y, -V + 0.04 + (i / n) * (2 * V - 0.1), 0.012, H, 0.012, c.col('#4c535b'));
  f.rbox(c.s, -U, V - 0.06, U, V, Y, H + 0.05, conc, { top: c.col('#a8a59c') });
  const pw = 0.075;
  for (const s of [-1, 1]) {
    const u0 = s > 0 ? U - pw : -U, u1 = s > 0 ? U : -U + pw;
    f.rbox(c.s, u0 - 0.004, V - 0.065, u1 + 0.004, V + 0.012, Y, H + 0.08, c.col('#a9a69c'), { top: c.col('#8d8a82') });
    detail(f, () => {
      for (let i = 1; i < 5; i++) f.face(c.m, (u0 + u1) / 2, V + 0.012, 0, 1, -pw / 2, pw / 2, Y + i * 0.07, Y + i * 0.07 + 0.006, c.col('#4c535b'), 0, 0.003);
    });
  }
  const mid = (U - pw) * 0.82;
  if (c.boarded || !c.on) pane(c, 0, V, 0, 1, -mid, mid, Y + 0.05, Y + H + 0.03, 3, 0.005, rgb('#8fb0b8'), true);
  else f.face(c.g, 0, V, 0, 1, -mid, mid, Y + 0.05, Y + H + 0.03, hallGlass(c, rgb('#8fb0b8')), 0.3, 0.005);
  f.tri(c.s, [-U, Y + H + 0.05, V], [U, Y + H + 0.05, V], [0, Y + H + 0.17, V], conc);
  f.gable(c.s, 0, Y + H + 0.05, -0.03, 2 * U, 2 * V - 0.1, 0.12, c.col('#7a7c80'), false, 0.0);
  f.rbox(c.g, -U * 0.25, -V * 0.8, U * 0.25, V * 0.8, Y + H + 0.17, 0.03, hallGlass(c, c.wc(rgb('#9fc2c8'))), { top: c.col('#6f6f6a'), e: c.on ? 0.3 : 0 });
  lantern(c, 0, Y + H + 0.18, V + 0.0, 0.016);
  detail(f, () => {
    for (const s of [-1, 1]) lampPost(f, s * (U + 0.03), hv - 0.05, Y, 0.09, c.on);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Zollverein Shaft XII, Essen (Schupp & Kremmer, 1932). Verified: simple functional Bauhaus /  */
/* New Objectivity design, cubic reinforced-concrete buildings and steel trusses, a Doppelbock  */
/* (twin-strut) winding tower, up to 12,000 t a day, closed 1986. not verified: cream concrete  */
/* tone, rust-brown steel, bridge and chimney layout.                                           */
/* ------------------------------------------------------------------------------------------ */
function buildZollverein(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#8f8b84'));
  const U = hu - 0.08, V = hv - 0.08;
  const cream = c.col('#8c5a48');
  const hallV0 = -V * 0.15, hallV1 = V;
  f.rbox(c.s, -U, hallV0, U * 0.15, hallV1, Y, 0.34, cream, { top: c.col('#8d8a84') });
  for (const sd of sidesOf(-U, hallV0, U * 0.15, hallV1)) {
    if (sd.d === 2 || sd.d === 1) continue;
    grid(c, sd, -sd.w / 2 + 0.03, sd.w / 2 - 0.03, Y + 0.05, Y + 0.3, clamp(Math.round(sd.w / 0.12), 3, 12), 2, 40, { wf: 0.8, hf: 0.7, office: true });
  }
  f.rbox(c.s, U * 0.3, V * 0.1, U, V * 0.7, Y, 0.2, c.col('#a98a70'), { top: c.col('#8d8a84') });
  grid(c, sidesOf(U * 0.3, V * 0.1, U, V * 0.7)[0], U * 0.3 - (U * 0.3 + U) / 2 + 0.03, (U - U * 0.3) / 2 - 0.03, Y + 0.05, Y + 0.17, 3, 1, 60, { office: true });
  const rust = c.col('#b0694a');
  const tv0 = -V * 0.75, tv1 = -V * 0.3, tb = Math.min(0.15, U * 0.4);
  const yT = Y + 0.8 * c.k;
  for (const v of [tv0, tv1]) {
    for (const s of [-1, 1]) emitStrut(f, c.m, [s * tb, Y, v], [s * tb * 0.35, yT, v], 0.007, rust);
    emitStrut(f, c.m, [-tb * 0.35, yT, v], [tb * 0.35, yT, v], 0.008, rust);
    emitStrut(f, c.m, [-tb * 0.78, Y + (yT - Y) * 0.35, v], [tb * 0.78, Y + (yT - Y) * 0.35, v], 0.005, rust);
    emitStrut(f, c.m, [-tb * 0.78, Y + (yT - Y) * 0.35, v], [tb * 0.35, yT, v], 0.004, rust);
    emitStrut(f, c.m, [tb * 0.78, Y + (yT - Y) * 0.35, v], [-tb * 0.35, yT, v], 0.004, rust);
  }
  emitStrut(f, c.m, [-tb * 0.35, yT, tv0], [-tb * 0.35, yT, tv1], 0.006, rust);
  emitStrut(f, c.m, [tb * 0.35, yT, tv0], [tb * 0.35, yT, tv1], 0.006, rust);
  const wm = (tv0 + tv1) / 2;
  for (const du of [-tb * 0.18, tb * 0.18]) f.hcylV(c.m, tv0 + 0.01, tv1 - 0.01, du, yT + 0.03, 0.04, c.col('#59606a'), 10);
  void wm;
  emitStrut(f, c.m, [tb * 0.35, yT - 0.12, wm], [U * 0.3, Y + 0.2, V * 0.1], 0.01, c.col('#6b747c'));
  f.rbox(c.s, U * 0.55, -V * 0.6, U * 0.7, -V * 0.45, Y, 0.65, c.col('#a89f90'), { top: c.col('#7d786f') });
  lantern(c, 0, yT + 0.08, tv0, 0.018);
  for (const v of [tv0, tv1]) for (const s of [-1, 1]) lantern(c, s * tb * 0.35, yT - 0.02, v, 0.012);
  if (c.on) f.box(c.e, -U + 0.1, Y + 0.34, hallV1 + 0.004, 0.03, 0.02, 0.01, rgb('#ffe3a6'), { e: 2.6 });
  detail(f, () => {
    // ladder rungs up the headframe legs, rail ties in the yard, a roof vent on the hall
    for (const v of [tv0, tv1]) for (let i = 1; i <= 5; i++) f.box(c.m, 0, Y + ((yT - Y) * i) / 6, v, tb * (1.5 - 1.15 * (i / 6)), 0.005, 0.005, rust);
    for (let i = 0; i < 5; i++) f.box(c.s, -U * 0.4 + i * 0.06, Y, V * 0.82, 0.012, 0.006, 0.07, c.col('#59514a'));
    f.box(c.m, -U * 0.5, Y + 0.34, hallV0 * 0.2 + hallV1 * 0.5, 0.05, 0.03, 0.05, c.col('#59606a'));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Hoover Building, Perivale (Wallis, Gilbert & Partners, 1933). Verified: Art Deco, Grade II*, */
/* palatial facade of huge columns and recessed glass bay windows, sunburst pattern over the    */
/* central entrance beneath the "Hoover" lettering, two towers bookending the facade with       */
/* staircases, steel windows. not verified: white concrete, turquoise and red tiles.            */
/* ------------------------------------------------------------------------------------------ */
function buildHooverBuilding(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#9fb08a'));
  const U = hu - 0.06, V = hv - 0.26;
  const white = c.col('#ece6d6');
  const top = windowedBlock(f, -U, -V, U, V, Y, 3, { wall: white, trim: c.col('#d6cfbd'), roof: c.col('#8d8a84'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, bayW: 0.12, piers: true, office: true }, c.seed);
  const pw = Math.min(0.22, U * 0.3);
  f.rbox(c.s, -pw, V - 0.005, pw, V + 0.05, Y, top - Y + 0.06, white, { top: c.col('#d6cfbd') });
  f.face(c.s, 0, V + 0.05, 0, 1, -pw * 0.9, -pw * 0.45, Y + 0.02, top, c.col('#3aa6a0'), 0, 0.003);
  f.face(c.s, 0, V + 0.05, 0, 1, pw * 0.45, pw * 0.9, Y + 0.02, top, c.col('#c8472f'), 0, 0.003);
  door(c, 0, V + 0.05, 0, 1, 0, pw * 0.3, Y + 0.012, Y + 0.12, 0.004, false);
  const cy = Y + 0.2;
  for (let i = 0; i < 5; i++) {
    const a0 = Math.PI * (i / 5), a1 = Math.PI * ((i + 1) / 5);
    const r = pw * 0.55;
    const col = c.on ? WARM : c.col('#4c6a72');
    f.tri(c.g, [0, cy, V + 0.064], [Math.cos(a0) * r, cy + Math.sin(a0) * r, V + 0.064], [Math.cos(a1) * r, cy + Math.sin(a1) * r, V + 0.064], i % 2 ? col : shade(col, 0.9), c.on ? 0.2 : 0);
  }
  sign(c, 0, V + 0.05, 0, 1, -pw * 0.5, pw * 0.5, top - 0.05, top - 0.02, rgb('#f3ead2'), 0.95, 0.006);
  for (const s of [-1, 1]) {
    const tu = s * (U - 0.06);
    f.rbox(c.s, tu - 0.06, V - 0.03, tu + 0.06, V + 0.04, Y, top - Y + 0.1, white, { top: c.col('#d6cfbd') });
    pane(c, tu, V + 0.04, 0, 1, -0.012, 0.012, Y + 0.05, top + 0.05, 77 + s, 0.004, rgb('#7fa0b0'), true);
  }
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(c.m, -U + 0.04 + (i * (2 * U - 0.08)) / 5, Y, hv - 0.06, 0.006, 0.03, 0.006, c.col('#4c535b'));
  });
  treeSpots(c, [[-hu + 0.1, hv - 0.1], [hu - 0.1, hv - 0.1]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Boots Factory D10, Beeston (Owen Williams, 1935-38). Verified: Grade I listed, built 1935-38 */
/* beside D6 (1932). not verified (from memory): reinforced-concrete mushroom columns, glass    */
/* curtain walls on both long faces, five storeys, glazed roof atrium, rounded stair towers.    */
/* ------------------------------------------------------------------------------------------ */
function buildBootsD10(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#aeb0aa'));
  const U = hu - 0.12, V = hv - 0.14;
  const top = stack(c, () => rectRing(-U, -V, U, V), Y, 0.5 * c.k, rgb('#e9e6de'), rgb('#7fa8a6'), rgb('#d6d3ca'), 1);
  f.rbox(c.g, -U * 0.6, -V * 0.5, U * 0.6, V * 0.5, top, 0.035, c.wc(rgb('#6f948f')), { top: c.col('#56706c') });
  detail(f, () => {
    for (let i = 0; i <= 4; i++) f.box(c.m, -U * 0.6 + (i / 4) * 1.2 * U, top + 0.035, 0, 0.008, 0.008, V * 1.0, c.col('#3f4a48'));
    // Ref: Boots Factory D10, Beeston (Owen Williams, 1938) — mushroom-column concrete frame with full glass bays & atrium.
    for (let i = -2; i <= 2; i++) f.box(c.s, i * U * 0.36, Y, V + 0.006, 0.012, top - Y, 0.01, c.col('#d6d3ca'));
    f.rbox(c.s, -U * 0.72, -V * 0.62, U * 0.72, V * 0.62, top, 0.012, c.col('#bfbcb2'));
  });
  if (c.on) {
    // a few whole floors lit: warm ribbons on the long front and back
    for (const [fl, sd] of [[1, 1], [3, 1], [2, -1], [4, -1]]) {
      const y0 = Y + fl * 0.09 + 0.02;
      f.face(c.g, 0, sd * V, 0, sd, -U * 0.5, U * 0.5, y0, y0 + 0.04, dayGlassTint(rgb('#7fa8a6'), WARM_LIT, true, 0.5), 0.2, 0.02);
    }
  }
  for (const s of [-1, 1]) {
    f.cyl(c.s, s * (U - 0.01), Y, V - 0.01, 0.07, top - Y + 0.05, c.col('#e2dfd6'), 10, 0.07, c.col('#bfbcb2'));
    pane(c, s * (U - 0.01) + 0.0, V + 0.062, 0, 1, -0.012, 0.012, Y + 0.06, top - 0.04, 31 + s, 0.0, rgb('#7fa8a6'), true);
  }
  f.rbox(c.s, -0.14, V, 0.14, V + 0.08, Y + 0.1, 0.012, c.col('#f2efe6'), { top: c.col('#d6d3ca') });
  door(c, 0, V, 0, 1, 0, 0.07, Y + 0.012, Y + 0.098, 0.006, false);
  f.rbox(c.s, U * 0.4, -V - 0.07, U * 0.4 + 0.05, -V, Y, 0.75, c.col('#b3a89a'), { top: c.col('#8d8680') });
  lantern(c, 0, Y + 0.115, V + 0.07);
  treeSpots(c, [[-hu + 0.07, -hv + 0.1], [hu - 0.07, -hv + 0.1], [-hu + 0.07, hv - 0.06], [hu - 0.07, hv - 0.06]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Royal Albert Dock warehouses, Liverpool (Hartley & Hardwick, 1846). The Wikipedia page for  */
/* "Albert Dock" was only a disambiguation, so nothing was fetched. Taken from memory (not      */
/* verified): five-storey brick warehouses round a dock basin on cast-iron Doric columns, with */
/* a covered ground-floor colonnade; modelled as a U of three wings on the water.               */
/* ------------------------------------------------------------------------------------------ */
function buildAlbertDock(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#8f8d86'));
  const U = hu - 0.07, V = hv - 0.07, d = clamp(hu * 0.3, 0.26, 0.4);
  const brick = c.col('#8a4a38'), trim = c.col('#b9a88c');
  const fl = 4;
  const opt = (blind: number[]) => ({ wall: brick, trim, roof: c.col('#6f6a64'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, bayW: 0.12, wFrac: 0.55, blind });
  const top = windowedBlock(f, -U, -V, U, -V + d, Y, fl, opt([]), c.seed);
  windowedBlock(f, -U, -V + d, -U + d, V, Y, fl, opt([2]), c.seed + 3);
  windowedBlock(f, U - d, -V + d, U, V, Y, fl, opt([2]), c.seed + 5);
  const cu0 = -U + d, cu1 = U - d, cv0 = -V + d + 0.07, cv1 = V - 0.09;
  if (cu1 - cu0 > 0.12 && cv1 - cv0 > 0.1) f.rbox(c.s, cu0 + 0.03, cv0, cu1 - 0.03, cv1, Y, 0.003, c.wc(rgb('#3f6f84')));
  const nC = clamp(Math.round((cu1 - cu0) / 0.1), 3, 14);
  for (let i = 0; i <= nC; i++) f.cyl(c.m, cu0 + (i / nC) * (cu1 - cu0), Y, -V + d + 0.025, 0.012, 0.1, c.col('#4a4a4c'), 6);
  const nV = clamp(Math.round((cv1 - cv0 + 0.1) / 0.12), 2, 10);
  for (let i = 0; i <= nV; i++) for (const u of [cu0 - 0.002, cu1 + 0.002]) f.cyl(c.m, u + (u < 0 ? 0.0 : 0.0), Y, -V + d + 0.1 + (i / nV) * (V - 0.1 - (-V + d + 0.1)), 0.011, 0.1, c.col('#4a4a4c'), 6);
  // Ref: Royal Albert Dock, Liverpool (1846) — U-shaped brick warehouses on cast-iron Doric columns around a basin.
  detail(f, () => {
    f.rbox(c.s, -0.04, V - 0.05, 0.04, V, Y, 0.02, c.col('#b0a898'));
    for (let i = 0; i < 4; i++) f.box(c.s, -cu1 * 0.6 + i * 0.12, Y + 0.003, cv1 - 0.03, 0.05, 0.03, 0.02, c.col(['#c43a31', '#2f4a7a', '#c9a23a', '#3d8a52'][i]));
    for (const u of [-U + d * 0.5, U - d * 0.5]) f.gable(c.s, u, top, V - 0.08, d * 0.7, 0.14, 0.05, brick, false, 0.008);
    for (const s of [-1, 1]) f.cyl(c.m, s * (U - d - 0.04), Y, V - 0.04, 0.014, 0.032, c.col('#4a4a4c'), 6);
  });
  lantern(c, -U + 0.03, Y + 0.11, V + 0.0);
  void top;
}

/* ------------------------------------------------------------------------------------------ */
/* Gladstone Pottery Museum, Longton, Stoke-on-Trent. Verified: Grade II* listed works with     */
/* bottle ovens (fewer than 50 survive in the city), each wrapped in an outer hovel, a compound */
/* steam engine house, slip and saggar workshops, courtyard. not verified: bottle profile,      */
/* brick colour, kiln heights.                                                                  */
/* ------------------------------------------------------------------------------------------ */
function buildBottleKilns(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#7d7568'));
  const U = hu - 0.07, V = hv - 0.07, d = 0.16;
  const brick = c.col('#9a5a40'), roof = c.col('#8f4a38');
  const opt = (blind: number[]) => ({ wall: brick, trim: c.col('#c9b89a'), roof: c.col('#6f6a64'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, parapet: false, bayW: 0.12, wFrac: 0.5, blind });
  const t1 = windowedBlock(f, -U, -V, U, -V + d, Y, 2, opt([]), c.seed);
  pitchedRoof(f, -U, -V, U, -V + d, t1, 0.08, roof, { kind: 'gable', ridgeU: true, overhang: 0.02 });
  const t2 = windowedBlock(f, -U, -V + d, -U + d, V - 0.02, Y, 2, opt([2]), c.seed + 3);
  pitchedRoof(f, -U, -V + d, -U + d, V - 0.02, t2, 0.07, roof, { kind: 'gable', ridgeU: false, overhang: 0.02 });
  const t3 = windowedBlock(f, U - d, -V + d, U, V * 0.3, Y, 1, opt([2]), c.seed + 5);
  pitchedRoof(f, U - d, -V + d, U, V * 0.3, t3, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.02 });
  const n = c.area >= 4 ? 3 : 2;
  const r = clamp(hu * 0.1, 0.07, 0.12), H = 0.42 * c.k;
  for (let i = 0; i < n; i++) {
    const ku = -((n - 1) * r * 1.2) + i * r * 2.4 + 0.04, kv = -V + d + r * 1.5 + (i % 2) * r * 1.5;
    const prof: Array<[number, number]> = [[1.0, 0], [1.08, 0.28], [0.9, 0.58], [0.5, 0.82], [0.3, 0.88], [0.32, 1.0]];
    for (let k = 1; k < prof.length; k++) {
      const [r0, y0] = prof[k - 1], [r1, y1] = prof[k];
      const ring = (q: number): Pt2[] => regularRing(10, r * q, r * q, 0, ku, kv);
      emitLoft(f, c.s, ring(r0), ring(r1), Y + y0 * H, Y + y1 * H, k % 2 ? brick : shade(brick, 0.92), c.col('#4a3a32'), 0, k === prof.length - 1);
    }
    for (const y of [0.22, 0.5]) emitLoft(f, c.m, regularRing(10, r * 1.1, r * 1.1, 0, ku, kv), regularRing(10, r * 1.1, r * 1.1, 0, ku, kv), Y + y * H, Y + y * H + 0.008, c.col('#4c535b'), c.col('#4c535b'), 0, false);
    if (i === 0 && c.on) smokePuffs(f, ku, Y + H + 0.02, kv, 0.03, 3);
  }
  f.rbox(c.s, -0.1, V - 0.015, 0.1, V, Y, 0.1, c.col('#8a8f94'));
  door(c, U - d * 0.5, -V + d, 0, 1, 0, 0.03, Y + 0.012, Y + 0.08, 0.018, false);
  // Ref: Gladstone Pottery Museum, Stoke-on-Trent — cobbled pottery yard with banded brick bottle kilns & workshops.
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(c.s, -U * 0.35 + i * 0.14, Y, V - 0.12, 0.04, 0.025, 0.035, c.col('#c29f6e'));
    f.box(c.m, -0.12, Y, V - 0.018, 0.012, 0.09, 0.012, c.col('#4c535b'));
  });
  lantern(c, U - d, Y + 0.09, -V + d + 0.0);
}

/* ------------------------------------------------------------------------------------------ */
/* Beurs van Berlage, Amsterdam (1896-1903). Verified: red-brick facade, stone piers, lintels   */
/* and corbels, iron-and-glass roofs over three large multi-storey halls, clock tower about     */
/* 40 m tall over the main entrance. not verified: stone band layout, tower cap.                */
/* ------------------------------------------------------------------------------------------ */
function buildBeurs(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#a8a398'));
  const U = hu - 0.07, V = hv - 0.2;
  const brick = c.col('#9a4f3c'), stone = c.col('#d6cfbb');
  const top = windowedBlock(f, -U, -V, U, V, Y, 3, { wall: brick, trim: stone, roof: c.col('#7a766f'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, bayW: 0.12, wFrac: 0.5, piers: true, parapet: false }, c.seed);
  const w = (2 * U - 0.06) / 3;
  for (let i = 0; i < 3; i++) {
    const u = -U + 0.03 + (i + 0.5) * w;
    f.gable(c.g, u, top, 0, w - 0.01, 2 * V - 0.08, 0.1 + (i === 1 ? 0.03 : 0), c.wc(rgb('#a4c4cc')), false, 0.0);
    f.gable(c.m, u, top - 0.002, 0, w - 0.012, 2 * V - 0.082, 0.1 + (i === 1 ? 0.03 : 0) - 0.002, c.col('#4c535b'), false, 0.0);
  }
  const tw = 0.1, tv1 = hv - 0.08, tv0 = V - 0.02, tu = -U + 0.15;
  const tt = windowedBlock(f, tu - tw, tv0, tu + tw, tv1, Y, 6 + (c.area >= 4 ? 1 : 0), { wall: brick, trim: stone, roof: c.col('#7a766f'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, bayW: 0.1, wFrac: 0.4, parapet: false }, c.seed + 9);
  clockDial(c, tu, tv1, tt - 0.12, 0.034);
  pitchedRoof(f, tu - tw, tv0, tu + tw, tv1, tt, 0.16, c.col('#4f5862'), { kind: 'hip', overhang: 0.016 });
  f.cyl(c.m, tu, tt + 0.16, (tv0 + tv1) / 2, 0.004, 0.07, c.col('#d7b14a'), 4, 0.001);
  arch(c, U * 0.25, V, 0, 1, 0, 0.07, Y + 0.012, Y + 0.14, 9, 0.016, GLASS, 5);
  door(c, U * 0.25, V, 0, 1, 0, 0.045, Y + 0.012, Y + 0.12, 0.02, true);
  // Ref: Beurs van Berlage, Amsterdam (1903) — red-brick stock exchange with glazed hall roofs & corner clock tower.
  detail(f, () => {
    for (let i = -2; i <= 2; i++) f.box(c.s, i * U * 0.36, Y, V + 0.008, 0.018, top - Y, 0.012, stone);
    for (let i = -1; i <= 1; i++) f.box(c.s, U * 0.25 + i * 0.14, Y + 0.01, V + 0.01, 0.016, 0.14, 0.014, stone);
    f.rbox(c.s, -U + 0.03, -V + 0.03, U - 0.03, V - 0.03, top, 0.014, stone);
  });
  treeSpots(c, [[hu - 0.08, hv - 0.06], [-hu + 0.08, -hv + 0.06]]);
}

/* ------------------------------------------------------------------------------------------ */
/* Federal Reserve Bank of New York (York & Sawyer, 1924). Verified: moved in 1924, 33 Liberty  */
/* Street, public design competition won by York and Sawyer, gold vault 80 ft below the street. */
/* not verified (memory): Florentine palazzo style, rusticated stone, iron grilles, storeys.    */
/* ------------------------------------------------------------------------------------------ */
function buildFedPalazzo(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#9e9a90'));
  const U = hu - 0.08, V = hv - 0.08;
  const H = 0.62 * c.k + 0.2;
  const stone = c.col('#cdbfa0');
  f.rbox(c.s, -U, -V, U, V, Y, H, stone, { top: c.col('#8d8a84') });
  f.rbox(c.s, -U - 0.008, -V - 0.008, U + 0.008, V + 0.008, Y, 0.035, c.col('#a89c82'));
  for (const sd of sidesOf(-U, -V, U, V)) {
    const cols = clamp(Math.round(sd.w / 0.13), 3, 14);
    grid(c, sd, -sd.w / 2 + 0.03, sd.w / 2 - 0.03, Y + 0.05, Y + 0.2, cols, 1, 10, { wf: 0.55, hf: 0.95, round: true, day: rgb('#3a4a58') });
    grid(c, sd, -sd.w / 2 + 0.03, sd.w / 2 - 0.03, Y + 0.23, H - 0.1, cols, Math.max(2, Math.round((H - 0.33) / 0.1)), 20, { wf: 0.5, hf: 0.6, office: true });
    const cw = (sd.w - 0.06) / cols;
    detail(f, () => {
      for (let i = 0; i < cols; i++) for (const q of [-0.5, 0, 0.5]) f.face(c.m, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.03 + (i + 0.5) * cw + q * cw * 0.42 - 0.002, -sd.w / 2 + 0.03 + (i + 0.5) * cw + q * cw * 0.42 + 0.002, Y + 0.05, Y + 0.2, c.col('#3c4248'), 0, 0.007);
    });
  }
  for (const y of [Y + 0.22, H - 0.1]) f.rbox(c.s, -U - 0.012, -V - 0.012, U + 0.012, V + 0.012, y - 0.012, 0.014, c.col('#e0d4b6'));
  f.rbox(c.s, -U - 0.02, -V - 0.02, U + 0.02, V + 0.02, Y + H - 0.07, 0.04, c.col('#e0d4b6'), { top: c.col('#a79f8d') });
  const T = Math.min(U, V) * 0.5;
  f.rbox(c.s, -T, -T, T, T, Y + H, 0.18, shade(stone, 1.03), { top: c.col('#8d8a84') });
  grid(c, sidesOf(-T, -T, T, T)[0], -T + 0.03, T - 0.03, Y + H + 0.04, Y + H + 0.15, 3, 1, 50, { office: true });
  // Ref: Federal Reserve Bank of New York (York & Sawyer, 1924) — rusticated Florentine stone palazzo with wrought grilles.
  detail(f, () => {
    for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) f.box(c.s, du * U, Y + 0.035, dv * V, 0.03, H - 0.1, 0.03, c.col('#b9ac8e'));
    f.rbox(c.s, -U + 0.04, -V + 0.04, U - 0.04, V - 0.04, Y + H, 0.016, c.col('#cfc2a4'));
  });
  door(c, 0, V, 0, 1, 0, 0.05, Y + 0.012, Y + 0.17, 0.012, true);
  lantern(c, -0.12, Y + 0.18, V + 0.012);
  lantern(c, 0.12, Y + 0.18, V + 0.012);
}

/* ------------------------------------------------------------------------------------------ */
/* Palais Brongniart (Bourse), Paris (Brongniart & Labarre, 1808-26). Verified: neoclassical    */
/* rectangular Roman-temple plan with a giant Corinthian colonnade around a vaulted arcaded     */
/* chamber, inaugurated 1826, side wings added 1901-05 making a cruciform plan. not verified:   */
/* column count (modelled 12 x 7), stairs, attic.                                               */
/* ------------------------------------------------------------------------------------------ */
function buildPeristyleBourse(lot: Lot): void {
  const c = ctx(lot);
  const { f, hu, hv } = c;
  ground(c, c.col('#aaa59a'));
  const U = hu - 0.07, V = hv - 0.07;
  const stone = c.col('#e0d7c0');
  f.rbox(c.s, -U, -V, U, V, Y, 0.02, c.col('#b8b0a0'));
  f.rbox(c.s, -U + 0.02, -V + 0.02, U - 0.02, V - 0.02, Y + 0.02, 0.02, c.col('#c9c1ae'));
  const cu = U - 0.1, cv = V - 0.1;
  const cella = windowedBlock(f, -cu + 0.06, -cv + 0.06, cu - 0.06, cv - 0.06, Y + 0.04, 3, { wall: stone, trim: c.col('#f0e8d2'), roof: c.col('#8a8f94'), lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, cornice: false, parapet: false, bayW: 0.1, wFrac: 0.45, office: true }, c.seed);
  const y0 = Y + 0.04, h = cella - y0 - 0.03;
  const nL = clamp(Math.round((2 * cv) / 0.12), 4, 12), nS = clamp(Math.round((2 * cu) / 0.12), 3, 9);
  const colr = Math.min(0.02, (2 * cu) / nS * 0.2);
  for (let i = 0; i <= nS; i++) for (const v of [-cv, cv]) f.cyl(c.s, -cu + (i / nS) * 2 * cu, y0, v, colr, h, c.col('#efe8d6'), 8, colr * 0.9, c.col('#d4cbb6'));
  for (let i = 1; i < nL; i++) for (const u of [-cu, cu]) f.cyl(c.s, u, y0, -cv + (i / nL) * 2 * cv, colr, h, c.col('#efe8d6'), 8, colr * 0.9, c.col('#d4cbb6'));
  f.rbox(c.s, -cu - 0.03, -cv - 0.03, cu + 0.03, cv + 0.03, y0 + h, 0.04, stone, { top: c.col('#bdb6a4') });
  f.rbox(c.s, -cu + 0.02, -cv + 0.02, cu - 0.02, cv - 0.02, y0 + h + 0.04, 0.05, c.col('#d8cfb8'), { top: c.col('#9a968c') });
  const sy = y0 + h + 0.09;
  f.rbox(c.m, -cu * 0.4 - 0.014, -cv * 0.5 - 0.014, cu * 0.4 + 0.014, cv * 0.5 + 0.014, sy, 0.012, c.col('#4c535b'));
  f.rbox(c.g, -cu * 0.4, -cv * 0.5, cu * 0.4, cv * 0.5, sy, 0.03, c.wc(rgb('#6f8f96')), { top: c.col('#56706c'), e: c.on ? 0.12 : 0 });
  detail(f, () => {
    for (let i = 0; i <= 6; i++) f.box(c.m, -cu * 0.4 + (i / 6) * 0.8 * cu, sy + 0.03, 0, 0.008, 0.008, cv * 1.0, c.col('#3f464e'));
    for (let i = 1; i < 3; i++) f.box(c.m, 0, sy + 0.03, -cv * 0.5 + (i / 3) * cv, cu * 0.8, 0.008, 0.008, c.col('#3f464e'));
  });
  door(c, 0, cv - 0.06, 0, 1, 0, 0.05, y0 + 0.01, y0 + 0.14, 0.008, true);
  f.cyl(c.m, cu * 0.6, y0 + h + 0.09, cv - 0.04, 0.005, 0.14, c.col('#f2f0ea'), 5, 0.003);
  lantern(c, -0.12, y0 + 0.02, cv + 0.0);
}

export const GLOBAL_COMMERCE_DESIGNS: readonly RealWorldDesign[] = [
  { id: 'seagram_bronze_slab', structure: 'office_tower', label: 'Bronze glass slab on a pink granite plaza', inspiredBy: 'Seagram Building, New York', minEra: 4, build: buildSeagram },
  { id: 'lever_house_floating_slab', structure: 'office_tower', label: 'Blue-green slab over a courtyard podium', inspiredBy: 'Lever House, New York', minEra: 4, build: buildLeverHouse },
  { id: 'flatiron_wedge_tower', structure: 'office_tower', label: 'Terracotta wedge tower', inspiredBy: 'Flatiron Building, New York', minEra: 3, build: buildFlatiron },
  { id: 'woolworth_gothic_tower', structure: 'office_tower', label: 'Gothic tower with a copper pyramid roof', inspiredBy: 'Woolworth Building, New York', minEra: 3, build: buildWoolworth },
  { id: 'chrysler_steel_crown_tower', structure: 'office_tower', label: 'Steel-crowned deco tower', inspiredBy: 'Chrysler Building, New York', minEra: 3, build: buildChrysler },
  { id: 'telefonica_gran_via_tower', structure: 'office_tower', label: 'Baroque telephone tower with a clock', inspiredBy: 'Edificio Telefonica, Madrid', minEra: 3, build: buildTelefonica },
  { id: 'agbar_bullet_tower', structure: 'office_tower', label: 'Coloured oval bullet tower', inspiredBy: 'Torre Glories (Torre Agbar), Barcelona', minEra: 5, build: buildAgbar },
  { id: 'commerzbank_sky_garden_tower', structure: 'office_tower', label: 'Triangular tower with sky gardens', inspiredBy: 'Commerzbank Tower, Frankfurt', minEra: 5, build: buildCommerzbank },
  { id: 'salesforce_tapered_obelisk', structure: 'office_tower', label: 'Tapering obelisk with a light crown', inspiredBy: 'Salesforce Tower, San Francisco', minEra: 5, build: buildSalesforce },
  { id: 'hearst_diagrid_tower', structure: 'office_tower', label: 'Diagrid tower on a stone base', inspiredBy: 'Hearst Tower, New York', minEra: 5, build: buildHearst },
  { id: 'bryant_park_crystal_tower', structure: 'office_tower', label: 'Faceted crystal tower with a spire', inspiredBy: 'Bank of America Tower (One Bryant Park), New York', minEra: 5, build: buildBryantPark },
  { id: 'harrods_terracotta_store', structure: 'emporium', label: 'Terracotta store with domes and lights', inspiredBy: 'Harrods, London', minEra: 3, build: buildHarrods },
  { id: 'lafayette_glass_dome_store', structure: 'department_store', label: 'Department store under a stained-glass dome', inspiredBy: 'Galeries Lafayette Haussmann, Paris', minEra: 3, build: buildGaleriesLafayette },
  { id: 'selfridges_colonnade_store', structure: 'department_store', label: 'Giant-column Oxford Street store', inspiredBy: 'Selfridges, London', minEra: 3, build: buildSelfridgesLondon },
  { id: 'boqueria_iron_market', structure: 'market', label: 'Iron-roofed market hall with an arched gate', inspiredBy: 'La Boqueria, Barcelona', minEra: 3, build: buildBoqueria },
  { id: 'san_miguel_glass_market', structure: 'market', label: 'Iron and glass tapas market', inspiredBy: 'Mercado de San Miguel, Madrid', minEra: 3, build: buildSanMiguel },
  { id: 'katz_neon_deli', structure: 'grocer', label: 'Brick deli with neon and a water tank', inspiredBy: "Katz's Delicatessen, New York", minEra: 3, build: buildKatzDeli },
  { id: 'cafe_central_vienna', structure: 'bistro', label: 'Palace coffee house with a steep roof', inspiredBy: 'Cafe Central, Vienna', minEra: 3, build: buildCafeCentral },
  { id: 'cafe_flore_corner', structure: 'bistro', label: 'Green-awning corner cafe', inspiredBy: 'Cafe de Flore, Paris', minEra: 3, build: buildCafeFlore },
  { id: 'rock_hewn_trip_inn', structure: 'tavern', label: 'Whitewashed inn against a sandstone cliff', inspiredBy: 'Ye Olde Trip to Jerusalem, Nottingham', minEra: 1, maxEra: 3, build: buildTripInn },
  { id: 'burlington_glazed_arcade', structure: 'boutique_arcade', label: 'Glass-roofed Regency shopping arcade', inspiredBy: 'Burlington Arcade, London', minEra: 2, minArea: 4, build: buildBurlingtonArcade },
  { id: 'milan_galleria_cross', structure: 'boutique_arcade', label: 'Cross-vaulted glass galleria with a dome', inspiredBy: 'Galleria Vittorio Emanuele II, Milan', minEra: 3, minArea: 4, build: buildGalleriaVittorio },
  { id: 'fifth_avenue_glass_cube', structure: 'showroom', label: 'Glass cube store on a sunken plaza', inspiredBy: 'Apple Fifth Avenue, New York', minEra: 5, build: buildGlassCubeStore },
  { id: 'autostadt_car_towers', structure: 'showroom', label: 'Twin glass towers of parked cars', inspiredBy: 'Autostadt Car Towers, Wolfsburg', minEra: 5, build: buildCarTowers },
  { id: 'raffles_veranda_hotel_bar', structure: 'cocktail_bar', label: 'White colonial hotel with verandahs', inspiredBy: 'Raffles Hotel, Singapore', minEra: 3, build: buildRaffles },
  { id: 'guinness_pint_storehouse', structure: 'taproom', label: 'Brick storehouse with a pint-glass crown', inspiredBy: 'Guinness Storehouse, Dublin', minEra: 3, build: buildGuinnessStorehouse },
  { id: 'aeg_turbine_hall', structure: 'factory', label: 'Glass-sided steel turbine hall', inspiredBy: 'AEG Turbine Hall, Berlin', minEra: 3, build: buildTurbineHall },
  { id: 'zollverein_winding_tower', structure: 'factory', label: 'Twin-frame winding tower colliery', inspiredBy: 'Zollverein Shaft XII, Essen', minEra: 4, build: buildZollverein },
  { id: 'hoover_deco_factory', structure: 'factory', label: 'Art Deco factory with a sunburst door', inspiredBy: 'Hoover Building, London', minEra: 3, build: buildHooverBuilding },
  { id: 'boots_d10_glass_works', structure: 'factory', label: 'Glass-walled concrete works', inspiredBy: 'Boots Factory D10, Beeston', minEra: 4, build: buildBootsD10 },
  { id: 'albert_dock_warehouses', structure: 'warehouse', label: 'Brick warehouses round a dock basin', inspiredBy: 'Albert Dock, Liverpool', minEra: 2, minArea: 4, build: buildAlbertDock },
  { id: 'stoke_bottle_kiln_works', structure: 'workshop', label: 'Pottery yard with bottle kilns', inspiredBy: 'Gladstone Pottery Museum, Stoke-on-Trent', minEra: 2, build: buildBottleKilns },
  { id: 'berlage_brick_exchange', structure: 'stock_exchange', label: 'Brick exchange with a clock tower', inspiredBy: 'Beurs van Berlage, Amsterdam', minEra: 3, build: buildBeurs },
  { id: 'fed_palazzo_bank', structure: 'bank', label: 'Rusticated palazzo bank with grilles', inspiredBy: 'Federal Reserve Bank of New York, New York', minEra: 3, build: buildFedPalazzo },
  { id: 'brongniart_peristyle_bourse', structure: 'stock_exchange', label: 'Temple exchange ringed by columns', inspiredBy: 'Palais Brongniart, Paris', minEra: 2, build: buildPeristyleBourse },
];
