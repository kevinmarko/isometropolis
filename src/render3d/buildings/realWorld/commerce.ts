/**
 * Shops and civic buildings modelled on real ones.
 *
 *  emporium → disc-clad store (Selfridges, Birmingham): rounded blue skin covered in aluminium discs
 *           → Tudor store (Liberty, London): stone shop floor, jettied black-and-white frame, gables, ship vane
 *  market   → arched market hall (Markthal, Rotterdam): an arch of homes over stalls, painted vault, cable-net ends
 *  tavern   → tiled pub (Crown Liquor Saloon, Belfast): many-coloured tiles on two sides, columned porch
 *  bank     → walled bank (Bank of England, London): windowless stone screen wall, taller block set back inside
 *  museum   → spiral museum (Guggenheim, New York): widening spiral rotunda, glass dome, smaller drum, rear slab
 *  library  → stacked library (Geisel, San Diego): glass floors that widen then step back, on slanted piers
 *
 * Window glass stays below e = 0.9 and nothing glows on dark, abandoned or damaged lots. Per-lot and per-pane
 * rolls use salts 520–539 only. Stacked faces are at least 0.002 apart.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { archFace } from '../heroKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  V3,
  awning,
  bench,
  cargoCrates,
  chimneyStack,
  cornice,
  detail,
  flagPole,
  groundPlaza,
  hash01,
  hvac,
  lampPost,
  mix,
  pad,
  parapet,
  pick,
  plinth,
  portico,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
} from '../kit.ts';
import { floodlight } from './offices.ts';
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
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged;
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
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 31,
  };
}

/** Ground level on top of the paved pad. */
const Y = 0.008;
const GLASS = rgb('#4d6276');
const GLOW = rgb('#ffe2ae');
const LAMP = rgb('#ffe7b0');

/** Window quad: lit panes glow below 0.9, dead lots get boards. */
function glaze(c: Ctx, a: V3, b: V3, cc: V3, d: V3, key: number, day: RGB = GLASS): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 521);
  if (c.boarded) c.f.quad(c.s, a, b, cc, d, c.wc(shade(P.wood, 0.7 + h * 0.3)));
  else if (c.lit > 0 && h < c.lit) c.f.quad(c.e, a, b, cc, d, mix(day, GLOW, 0.1), 0.42 + 0.42 * hash01(c.seed + key, key % 53, 522));
  else c.f.quad(c.s, a, b, cc, d, day);
}

/** Point on the wall plane through (cu, cv) with outward normal (nu, nv): tangent t, height y, `off` proud. */
function wp(cu: number, cv: number, nu: number, nv: number, t: number, y: number, off: number): V3 {
  return [cu + nu * off + nv * t, y, cv + nv * off - nu * t];
}

/** Rectangular window on a wall plane. */
function pane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS): void {
  glaze(c, wp(cu, cv, nu, nv, t0, y0, off), wp(cu, cv, nu, nv, t1, y0, off), wp(cu, cv, nu, nv, t1, y1, off), wp(cu, cv, nu, nv, t0, y1, off), key, day);
}

/** Round-headed window on a wall plane. */
function archPane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, key: number, off: number, day: RGB = GLASS): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 521);
  if (c.boarded) archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, c.wc(shade(P.wood, 0.7 + h * 0.3)), 0, off);
  else if (c.lit > 0 && h < c.lit) archFace(c.f, c.e, cu, cv, nu, nv, t, hw, y0, y1, mix(day, GLOW, 0.1), 0.45 + 0.38 * h, off);
  else archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, day, 0, off);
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

/** Small lantern: glows on powered lots, dull glass otherwise. */
function lantern(c: Ctx, u: number, y: number, v: number, sz = 0.016): void {
  if (c.lit > 0) c.f.box(c.e, u, y, v, sz, sz * 1.3, sz, LAMP, { e: 0.88 });
  else c.f.box(c.s, u, y, v, sz, sz * 1.3, sz, rgb('#7d8288'));
}

/** Resample an open or closed polyline into `n` equal-length steps (returns n + 1 points). */
function resample(pts: [number, number][], n: number): [number, number][] {
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  const out: [number, number][] = [];
  let k = 1;
  for (let i = 0; i <= n; i++) {
    const want = (i / n) * total;
    while (k < pts.length - 1 && acc[k] < want) k++;
    const span = acc[k] - acc[k - 1] || 1;
    const t = Math.max(0, Math.min(1, (want - acc[k - 1]) / span));
    out.push([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t]);
  }
  return out;
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Bilinear point on a planar quad (a, b along s; d, c above them) pushed `off` along the quad's normal. */
function onQuad(a: V3, b: V3, cc: V3, d: V3, s: number, t: number, off: number): V3 {
  const p = lerp3(lerp3(a, b, s), lerp3(d, cc, s), t);
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [p[0] + (nx / len) * off, p[1] + (ny / len) * off, p[2] + (nz / len) * off];
}

/* ------------------------------------------------------------------------------------------ */
/* Disc-clad department store (Selfridges, Birmingham)                                         */
/* ------------------------------------------------------------------------------------------ */
/** [height fraction, plan scale]: bulging foot, pinched waist, swelling belly, rounded shoulder. */
const BLOB_PROFILE: [number, number][] = [
  [0, 0.95], [0.1, 0.9], [0.22, 0.875], [0.34, 0.9], [0.46, 0.955], [0.58, 0.995],
  [0.7, 1], [0.8, 0.975], [0.88, 0.925], [0.95, 0.84], [1, 0.72],
];

function buildDiscStore(lot: Lot): void {
  const c = ctx(lot, 83);
  const { f, s, g, m, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const wide = hu > 0.7;
  const uo = wide ? 0.1 : 0;
  const ru = hu - (wide ? 0.18 : 0.07);
  const rv = hv - 0.085;
  const vo = -0.015;
  const area = lot.w * lot.h;
  const H = 0.44 + 0.03 * Math.min(3, lot.level) + (area >= 4 ? 0.16 : area >= 2 ? 0.05 : 0);

  const phase = lot.r(520) * Math.PI * 2;
  const raw: [number, number][] = [];
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const wob = 0.945 + 0.055 * Math.cos(2 * a + phase);
    raw.push([Math.sign(ca) * Math.pow(Math.abs(ca), 0.62) * ru * wob, Math.sign(sa) * Math.pow(Math.abs(sa), 0.62) * rv * wob]);
  }
  let per = 0;
  for (let i = 1; i < raw.length; i++) per += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
  const seg = Math.max(24, Math.min(44, Math.round(per / 0.1)));
  const outline = resample(raw, seg);

  const ringPt = (j: number, y: number, k: number): V3 => [uo + outline[j % seg][0] * k, y, vo + outline[j % seg][1] * k];
  const at = (j: number, i: number): V3 => ringPt(j, Y + BLOB_PROFILE[i][0] * H, BLOB_PROFILE[i][1]);
  const bands = BLOB_PROFILE.length - 1;

  const jFront = Math.round(seg * 0.25);
  const around = (j: number, centre: number): number => {
    const d = Math.abs(j - centre) % seg;
    return Math.min(d, seg - d);
  };
  /** Organic glazed openings, as ellipses in (segment, band) space. */
  const isWindow = (j: number, i: number): boolean => {
    if (i <= 1 && around(j, jFront) <= 2) return true;
    const oval = (cj: number, ci: number, rj: number, ri: number): boolean => (around(j, cj) / rj) ** 2 + ((i - ci) / ri) ** 2 <= 1;
    return oval(jFront + Math.round(seg * 0.07), 5, 2.4, 1.6) || oval(Math.round(seg * 0.02), 3, 2, 1.4) || oval(Math.round(seg * 0.52), 6, 2, 1.2);
  };

  const blue = wc(rgb('#1f3d9c'));
  const discA = wc(rgb('#dde3ea'));
  const discB = wc(rgb('#bfc8d6'));
  const facets: { q: [V3, V3, V3, V3]; j: number; i: number }[] = [];
  for (let i = 0; i < bands; i++) {
    for (let j = 0; j < seg; j++) {
      const q: [V3, V3, V3, V3] = [at(j + 1, i), at(j, i), at(j, i + 1), at(j + 1, i + 1)];
      if (isWindow(j, i)) glaze(c, q[0], q[1], q[2], q[3], i * seg + j, rgb('#5b7894'));
      else {
        // a faint wash at night keeps the blue curves readable
        floodlight(f, c.lit > 0, 0.045, (bat) => f.quad(bat, q[0], q[1], q[2], q[3], shade(blue, 0.92 + 0.12 * (i / bands))));
        facets.push({ q, j, i });
      }
    }
  }

  const disc = (bat: GeoBatch, q: [V3, V3, V3, V3], sc: number, tc: number, R: number, col: RGB): void => {
    const [a, b, cc, d] = q;
    const wLen = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const hLen = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) || 1;
    const rs = Math.min(0.22, R / wLen), rt = Math.min(0.44, R / hLen);
    const pts: V3[] = [];
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2;
      pts.push(onQuad(a, b, cc, d, sc + Math.cos(ang) * rs, tc + Math.sin(ang) * rt, 0.004));
    }
    f.quad(bat, pts[0], pts[1], pts[2], pts[3], col);
    f.quad(bat, pts[0], pts[3], pts[4], pts[5], col);
  };
  detail(f, () => floodlight(f, c.lit > 0, 0.075, (bat) => {
    for (const { q, j, i } of facets) {
      const shift = i % 2 === 0 ? 0 : 0.08;
      for (const [k, sc] of [0.24, 0.7].entries()) {
        // a run-down store has lost some of its discs
        if (c.boarded && hash01(c.seed + j * 7 + k, i, 523) < 0.4) continue;
        disc(bat, q, sc + shift, 0.5, 0.022, (i + j + k) % 3 === 0 ? discB : discA);
      }
    }
  }, m));

  // domed roof cap
  const top = Y + H;
  const kTop = BLOB_PROFILE[bands][1];
  const roof = wc(rgb('#aeb4bc'));
  for (let j = 0; j < seg; j++) {
    f.quad(s, ringPt(j + 1, top, kTop), ringPt(j, top, kTop), ringPt(j, top + 0.03, kTop * 0.7), ringPt(j + 1, top + 0.03, kTop * 0.7), roof);
    f.tri(s, [uo, top + 0.045, vo], ringPt(j + 1, top + 0.03, kTop * 0.7), ringPt(j, top + 0.03, kTop * 0.7), shade(roof, 1.07));
  }
  f.ellipsoid(g, uo, top + 0.04, vo, ru * 0.26, 0.035, rv * 0.2, wc(rgb('#8fb4cc')), 10, 4);
  hvac(f, uo - ru * 0.34, vo - rv * 0.2, top + 0.02, 0.08, 0.06, 0.05, wc(P.hvac));
  hvac(f, uo + ru * 0.3, vo + rv * 0.18, top + 0.02, 0.06, 0.07, 0.045, wc(P.hvac));

  // curved entrance canopy
  const ci = 2;
  const canopy = wc(rgb('#d5dbe3'));
  for (let j = jFront - 2; j < jFront + 2; j++) {
    const a = at(j, ci), b = at(j + 1, ci);
    floodlight(f, c.lit > 0, 0.09, (bat) => f.quad(bat, [b[0], b[1] - 0.012, b[2] + 0.055], [a[0], a[1] - 0.012, a[2] + 0.055], a, b, canopy));
    f.quad(s, [a[0], a[1] - 0.024, a[2] + 0.055], [a[0], a[1] - 0.012, a[2] + 0.055], [b[0], b[1] - 0.012, b[2] + 0.055], [b[0], b[1] - 0.024, b[2] + 0.055], shade(canopy, 0.7));
  }

  if (wide) {
    // glazed footbridge to a stair drum
    const bx0 = -hu + 0.1, bx1 = uo - ru * 0.82, by = Y + H * 0.36, bv = vo + rv * 0.2;
    f.cyl(s, bx0, Y, bv, 0.065, H * 0.36 + 0.08, wc(P.concrete[2]), 10);
    f.rbox(s, bx0, bv - 0.045, bx1, bv + 0.045, by, 0.014, canopy);
    f.rbox(g, bx0, bv - 0.038, bx1, bv + 0.038, by + 0.014, 0.048, wc(rgb('#8fb4cc')));
    f.rbox(s, bx0, bv - 0.045, bx1, bv + 0.045, by + 0.062, 0.01, canopy);
  }

  detail(f, () => {
    for (const side of [-1, 1]) {
      const pu = side * (hu - 0.075);
      f.box(s, pu, Y, hv - 0.065, 0.06, 0.022, 0.05, wc(P.limestone[1]));
      f.box(s, pu, Y + 0.022, hv - 0.065, 0.048, 0.016, 0.038, wc(P.hedge));
    }
    bench(f, hu * 0.45, hv - 0.04, true, Y);
  });
  lampPost(f, -hu * 0.45, hv - 0.04, Y, 0.09, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Timber-framed department store (Liberty, London)                                            */
/* ------------------------------------------------------------------------------------------ */
function buildTudorStore(lot: Lot): void {
  const c = ctx(lot, 89);
  const { f, s, g, m, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + 0.055, u1 = hu - 0.055, v0 = -hv + 0.055, v1 = hv - 0.1;
  const stone = wc(rgb('#d8d2c2'));
  const plaster = wc(rgb('#f0eadb'));
  const timber = wc(rgb('#2c231e'));
  const tileCol = wc(pick([rgb('#8e4a34'), rgb('#7c4030'), rgb('#9a5538')], lot.r(524)));
  const area = lot.w * lot.h;
  const G = 0.14;
  const floors = area >= 4 || lot.level >= 2 ? 3 : 2;
  const yU = Y + G + 0.012;
  const H = floors * FLOOR_H;
  const top = yU + H;
  const court = Math.min(hu, hv) > 0.7;

  // stone shop floor with a string course; the timber storeys jetty out over it
  f.rbox(s, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, Y, G, stone);
  for (const side of sidesOf(u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012)) {
    const bays = Math.max(2, Math.round(side.w / 0.17));
    const bw = side.w / bays;
    for (let i = 0; i < bays; i++) {
      const t = -side.w / 2 + (i + 0.5) * bw;
      const door = side.d === 0 && i === Math.floor(bays / 2);
      if (door) {
        archFace(f, s, side.cu, side.cv, side.nu, side.nv, t, bw * 0.42, Y, Y + 0.118, shade(stone, 0.82), 0, 0.004);
        archFace(f, s, side.cu, side.cv, side.nu, side.nv, t, bw * 0.3, Y, Y + 0.104, wc(rgb('#3d271b')), 0, 0.0065);
        continue;
      }
      pane(c, side.cu, side.cv, side.nu, side.nv, t - bw * 0.36, t + bw * 0.36, Y + 0.028, Y + 0.106, side.d * 40 + i);
      detail(f, () => {
        f.face(s, side.cu, side.cv, side.nu, side.nv, t - 0.003, t + 0.003, Y + 0.028, Y + 0.106, timber, 0, 0.0065);
        f.face(s, side.cu, side.cv, side.nu, side.nv, t - bw * 0.36, t + bw * 0.36, Y + 0.088, Y + 0.093, timber, 0, 0.0065);
        f.face(s, side.cu, side.cv, side.nu, side.nv, t - bw * 0.4, t + bw * 0.4, Y + 0.018, Y + 0.028, shade(stone, 0.85), 0, 0.0055);
      });
    }
  }
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y + G - 0.012, 0.024, shade(stone, 0.93));

  // plaster storeys with the black frame
  floodlight(f, c.lit > 0, 0.032, (bat) => f.rbox(bat, u0, v0, u1, v1, yU, H, plaster, { top: wc(rgb('#77756f')) }));
  let key = 200;
  for (const side of sidesOf(u0, v0, u1, v1)) {
    const { cu, cv, nu, nv, w } = side;
    const bays = Math.max(3, Math.round(w / 0.095));
    const bw = w / bays;
    for (let k = 0; k <= floors; k++) {
      const by = Math.min(yU + k * FLOOR_H, top - 0.012);
      f.face(s, cu, cv, nu, nv, -w / 2, w / 2, by, by + 0.012, timber, 0, 0.0045);
    }
    for (let i = 0; i <= bays; i++) {
      const t = -w / 2 + i * bw;
      f.face(s, cu, cv, nu, nv, Math.max(-w / 2, t - 0.0045), Math.min(w / 2, t + 0.0045), yU, top, timber, 0, 0.003);
    }
    for (let k = 0; k < floors; k++) {
      const fy = yU + k * FLOOR_H;
      for (let i = 0; i < bays; i++) {
        const t = -w / 2 + (i + 0.5) * bw;
        key++;
        if ((i + k) % 3 === 0) {
          // curved braces read as chevrons from across the street
          detail(f, () => {
            const rise = (i + k) % 2 === 0 ? 1 : -1;
            const a = t - rise * bw * 0.46, b = t + rise * bw * 0.46;
            const y0 = fy + 0.012, y1 = fy + FLOOR_H;
            f.quad(s, wp(cu, cv, nu, nv, a - 0.005, y0, 0.0036), wp(cu, cv, nu, nv, a + 0.005, y0, 0.0036), wp(cu, cv, nu, nv, b + 0.005, y1, 0.0036), wp(cu, cv, nu, nv, b - 0.005, y1, 0.0036), timber);
          });
          continue;
        }
        pane(c, cu, cv, nu, nv, t - bw * 0.34, t + bw * 0.34, fy + 0.032, fy + 0.087, key, 0.006);
        detail(f, () => {
          f.face(s, cu, cv, nu, nv, t - 0.002, t + 0.002, fy + 0.032, fy + 0.087, timber, 0, 0.0085);
          f.face(s, cu, cv, nu, nv, t - bw * 0.34, t + bw * 0.34, fy + 0.066, fy + 0.07, timber, 0, 0.0085);
        });
      }
    }
  }

  const depth = court ? 0.38 : v1 - v0;
  const rh = Math.min(0.14, depth * 0.24 + 0.03);

  /** Pitched tile roof over a rect, ridge along u or v, with plaster gable ends. */
  const range = (a0: number, b0: number, a1: number, b1: number, alongU: boolean): void => {
    const ov = 0.012;
    const y = top + 0.002;
    if (alongU) {
      const bm = (b0 + b1) / 2;
      f.quad(s, [a0, y, b1 + ov], [a1, y, b1 + ov], [a1, y + rh, bm], [a0, y + rh, bm], tileCol);
      f.quad(s, [a1, y, b0 - ov], [a0, y, b0 - ov], [a0, y + rh, bm], [a1, y + rh, bm], shade(tileCol, 0.86));
      f.tri(s, [a1, y, b1], [a1, y, b0], [a1, y + rh, bm], plaster);
      f.tri(s, [a0, y, b0], [a0, y, b1], [a0, y + rh, bm], plaster);
      f.face(s, a1, bm, 1, 0, -0.005, 0.005, y, y + rh - 0.01, timber, 0, 0.003);
      f.face(s, a0, bm, -1, 0, -0.005, 0.005, y, y + rh - 0.01, timber, 0, 0.003);
      // the ridge tiles run just past the gable ends so their end faces never lie in the gable wall
      f.rbox(s, a0 - 0.006, bm - 0.006, a1 + 0.006, bm + 0.006, y + rh - 0.004, 0.01, shade(tileCol, 0.72));
    } else {
      const am = (a0 + a1) / 2;
      f.quad(s, [a0 - ov, y, b0], [a0 - ov, y, b1], [am, y + rh, b1], [am, y + rh, b0], shade(tileCol, 0.92));
      f.quad(s, [a1 + ov, y, b1], [a1 + ov, y, b0], [am, y + rh, b0], [am, y + rh, b1], tileCol);
      f.tri(s, [a0, y, b1], [a1, y, b1], [am, y + rh, b1], plaster);
      f.tri(s, [a1, y, b0], [a0, y, b0], [am, y + rh, b0], plaster);
    }
  };

  if (court) {
    range(u0, v1 - depth, u1, v1, true);
    range(u0, v0, u1, v0 + depth, true);
    range(u0, v0 + depth, u0 + depth, v1 - depth, false);
    range(u1 - depth, v0 + depth, u1, v1 - depth, false);
    // glazed roofs over the light wells
    const wellU = (u1 - u0) / 2 - depth - 0.05, wellV = (v1 - v0) / 2 - depth - 0.04;
    const vm = (v0 + v1) / 2;
    if (wellU > 0.1 && wellV > 0.06) {
      // narrow glass ridges with dark gutters, not two flat panes that read as pools
      const span = wellU * 1.86;
      const ridges = Math.max(4, Math.min(12, Math.round(span / 0.11)));
      const rw = span / ridges;
      for (let i = 0; i < ridges; i++) {
        const u = -span / 2 + (i + 0.5) * rw;
        floodlight(f, c.lit > 0, 0.055, (bat) => f.gable(bat, u, top + 0.003, vm, rw * 0.84, wellV * 1.8, 0.055, wc(rgb(i % 2 ? '#7899a6' : '#88aab6')), false, 0), g);
        detail(f, () => f.box(s, u, top + 0.056, vm, 0.007, 0.007, wellV * 1.8 + 0.012, plaster));
      }
    }
  } else range(u0, v0, u1, v1, true);

  // gabled oriel bays along the street front
  const fw = u1 - u0;
  const n = Math.max(2, Math.round(fw / 0.34));
  const gw = Math.min(0.22, (fw / n) * 0.72);
  const gh = Math.min(gw * 0.8, rh * 0.98);
  const vf = v1 + 0.032;
  const vb = court ? v1 - depth / 2 : (v0 + v1) / 2;
  for (let i = 0; i < n; i++) {
    const uc = u0 + ((i + 0.5) / n) * fw;
    const a = uc - gw / 2, b = uc + gw / 2;
    floodlight(f, c.lit > 0, 0.045, (bat) => f.rbox(bat, a, v1, b, vf, yU, H + 0.002, plaster));
    for (let k = 0; k <= floors; k++) {
      const by = Math.min(yU + k * FLOOR_H, top - 0.012);
      f.face(s, uc, vf, 0, 1, -gw / 2, gw / 2, by, by + 0.012, timber, 0, 0.0045);
    }
    for (const t of [-gw / 2 + 0.005, gw / 2 - 0.005]) f.face(s, uc, vf, 0, 1, t - 0.005, t + 0.005, yU, top, timber, 0, 0.003);
    for (let k = 0; k < floors; k++) {
      const fy = yU + k * FLOOR_H;
      pane(c, uc, vf, 0, 1, -gw * 0.34, gw * 0.34, fy + 0.026, fy + 0.09, 500 + i * 7 + k, 0.006);
      detail(f, () => {
        for (const t of [-gw * 0.115, gw * 0.115]) f.face(s, uc, vf, 0, 1, t - 0.002, t + 0.002, fy + 0.026, fy + 0.09, timber, 0, 0.0085);
        f.face(s, uc, vf, 0, 1, -gw * 0.34, gw * 0.34, fy + 0.066, fy + 0.07, timber, 0, 0.0085);
      });
    }
    const y = top + 0.002;
    floodlight(f, c.lit > 0, 0.045, (bat) => f.tri(bat, [a, y, vf], [b, y, vf], [uc, y + gh, vf], plaster));
    const el = a - 0.014, er = b + 0.014, ay = y + gh + 0.012, ev = vf + 0.012;
    f.quad(s, [el, y, vb], [el, y, ev], [uc, ay, ev], [uc, ay, vb], shade(tileCol, 0.96));
    f.quad(s, [er, y, ev], [er, y, vb], [uc, ay, vb], [uc, ay, ev], shade(tileCol, 1.06));
    // bargeboards, tie beam and king post
    f.quad(s, [a, y, vf + 0.0025], [a + 0.018, y, vf + 0.0025], [uc, y + gh - 0.016, vf + 0.0025], [uc, y + gh, vf + 0.0025], timber);
    f.quad(s, [b - 0.018, y, vf + 0.0025], [b, y, vf + 0.0025], [uc, y + gh, vf + 0.0025], [uc, y + gh - 0.016, vf + 0.0025], timber);
    f.face(s, uc, vf, 0, 1, -gw * 0.42, gw * 0.42, y, y + 0.009, timber, 0, 0.0025);
    f.face(s, uc, vf, 0, 1, -0.004, 0.004, y, y + gh - 0.016, timber, 0, 0.0025);
    pane(c, uc, vf, 0, 1, -gw * 0.17, gw * 0.17, y + 0.014, y + gh * 0.45, 600 + i, 0.0048);
  }

  // clustered brick chimneys and the gilded ship weathervane on the ridge
  const ridgeV = court ? v1 - depth / 2 : (v0 + v1) / 2;
  const ridgeY = top + 0.002 + rh;
  const brick = wc(P.bricks[3]);
  for (const cu of [u0 + 0.1, u1 - 0.1]) {
    f.box(s, cu, ridgeY - 0.06, ridgeV - 0.05, 0.085, 0.07, 0.04, brick);
    for (let k = -1; k <= 1; k++) chimneyStack(f, cu + k * 0.026, ridgeV - 0.05, ridgeY + 0.01, 0.07, brick, 0.018);
  }
  const tu = (u0 + u1) / 2;
  f.box(s, tu, ridgeY - 0.04, ridgeV, 0.07, 0.085, 0.07, plaster);
  for (const side of sidesOf(tu - 0.035, ridgeV - 0.035, tu + 0.035, ridgeV + 0.035)) {
    f.face(s, side.cu, side.cv, side.nu, side.nv, -0.035, 0.035, ridgeY + 0.033, ridgeY + 0.045, timber, 0, 0.003);
  }
  f.cyl(s, tu, ridgeY + 0.045, ridgeV, 0.056, 0.055, wc(P.slate), 4, 0);
  // the mast and hull stay at far zoom; the sails are near-only
  const vaneY = ridgeY + 0.095, hy = vaneY + 0.06, gold = wc(P.gold);
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    f.box(bat, tu, vaneY, ridgeV, 0.006, 0.06, 0.006, gold);
    f.box(bat, tu, hy, ridgeV, 0.06, 0.012, 0.012, gold);
  }, m);
  detail(f, () => floodlight(f, c.lit > 0, 0.115, (bat) => {
    f.box(bat, tu + 0.03, hy + 0.012, ridgeV, 0.014, 0.012, 0.012, gold);
    f.box(bat, tu, hy + 0.012, ridgeV, 0.004, 0.052, 0.004, gold);
    for (const [du, w, hh] of [[-0.019, 0.022, 0.03], [0.009, 0.024, 0.042]]) {
      for (const dir of [1, -1]) f.face(bat, tu + du, ridgeV + dir * 0.0032, 0, dir, -w / 2, w / 2, hy + 0.02, hy + 0.02 + hh, shade(gold, 1.1), 0, 0);
    }
  }, m));

  // flower baskets and door lanterns
  lantern(c, tu - 0.1, Y + 0.095, v1 + 0.004);
  lantern(c, tu + 0.1, Y + 0.095, v1 + 0.004);
  detail(f, () => {
    const blooms = [rgb('#c8466a'), rgb('#e8c23a'), rgb('#8a4aa0'), rgb('#e8e2d2')];
    const m2 = Math.max(3, Math.round(fw / 0.18));
    for (let i = 0; i < m2; i++) {
      const pu = u0 + ((i + 0.5) / m2) * fw;
      if (Math.abs(pu - tu) < 0.1) continue;
      f.box(s, pu, Y, v1 + 0.035, 0.06, 0.018, 0.028, wc(P.wood));
      for (let k = -1; k <= 1; k++) f.box(s, pu + k * 0.018, Y + 0.018, v1 + 0.035, 0.015, 0.015, 0.018, c.boarded ? wc(P.hedge) : pick(blooms, hash01(c.seed + i, k + 2, 525)));
    }
  });
  lampPost(f, hu - 0.05, hv - 0.04, Y, 0.09, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Arched market hall with homes (Markthal, Rotterdam)                                         */
/* ------------------------------------------------------------------------------------------ */
const ARCH_N = 2.6;
const MURAL: RGB[] = ['#d2452f', '#ee8a2c', '#f2c63c', '#5f9e3c', '#8fbf45', '#b8325c', '#e9663a', '#7a3f8c'].map(rgb);

function buildArchMarket(lot: Lot): void {
  const c = ctx(lot, 97);
  const { f, s, m, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const W = hu - 0.072;
  const vA = -hv + 0.055, vB = hv - 0.075;
  const D = vB - vA;
  const H = Math.max(0.52, Math.min(0.92, W * 1.28));
  const Wi = W * 0.66, Hi = H * 0.83;

  const arch = (w: number, h: number, n: number): [number, number][] => {
    const raw: [number, number][] = [];
    for (let i = 0; i <= 90; i++) {
      const a = Math.PI * (1 - i / 90);
      const ca = Math.cos(a), sa = Math.sin(a);
      raw.push([Math.sign(ca) * Math.pow(Math.abs(ca), 2 / ARCH_N) * w, Math.pow(Math.abs(sa), 2 / ARCH_N) * h]);
    }
    return resample(raw, n);
  };
  const N = Math.max(12, Math.min(22, Math.round((2 * H + 1.6 * W) / 0.095)));
  const outer = arch(W, H, N);
  const inner = arch(Wi, Hi, N);

  const stone = wc(rgb('#9aa0a6'));
  const bays = Math.max(5, Math.min(18, Math.round(D / 0.1)));
  const bw = D / bays;

  // outer skin of homes
  for (let i = 0; i < N; i++) {
    const [ax, ay] = outer[i], [bx, by] = outer[i + 1];
    const q: [V3, V3, V3, V3] = [[ax, Y + ay, vB], [bx, Y + by, vB], [bx, Y + by, vA], [ax, Y + ay, vA]];
    f.quad(s, q[0], q[1], q[2], q[3], shade(stone, 0.96 + 0.08 * Math.sin((i / (N - 1)) * Math.PI)));
    const ground = i === 0 || i === N - 1;
    for (let k = 0; k < bays; k++) {
      const h = hash01(c.seed + i * 13, k, 526);
      if (!ground && h < 0.1) continue;
      // q runs from vB (t = 0) to vA (t = 1)
      const t0 = (k + (ground ? 0.1 : 0.2)) / bays, t1 = (k + (ground ? 0.9 : h > 0.7 ? 0.9 : 0.74)) / bays;
      const s0 = ground ? 0.12 : 0.22, s1 = ground ? 0.88 : 0.8;
      glaze(c, onQuad(...q, s0, t0, 0.004), onQuad(...q, s1, t0, 0.004), onQuad(...q, s1, t1, 0.004), onQuad(...q, s0, t1, 0.004), i * 31 + k, rgb('#3f5366'));
    }
  }

  // both arch ends: the stone ring with its own small windows
  const rim = wc(rgb('#d9dcdf'));
  for (const dir of [1, -1]) {
    const v = dir > 0 ? vB : vA;
    for (let i = 0; i < N; i++) {
      const o0: V3 = [outer[i][0], Y + outer[i][1], v], o1: V3 = [outer[i + 1][0], Y + outer[i + 1][1], v];
      const i0: V3 = [inner[i][0], Y + inner[i][1], v], i1: V3 = [inner[i + 1][0], Y + inner[i + 1][1], v];
      const q: [V3, V3, V3, V3] = dir > 0 ? [i0, i1, o1, o0] : [o0, o1, i1, i0];
      f.quad(s, q[0], q[1], q[2], q[3], shade(stone, 0.88));
      const tLo = dir > 0 ? 0 : 0.9, tHi = dir > 0 ? 0.1 : 1;
      floodlight(f, c.lit > 0, 0.09, (bat) => f.quad(bat, onQuad(...q, 0, tLo, 0.003), onQuad(...q, 1, tLo, 0.003), onQuad(...q, 1, tHi, 0.003), onQuad(...q, 0, tHi, 0.003), rim));
      glaze(c, onQuad(...q, 0.2, 0.34, 0.004), onQuad(...q, 0.8, 0.34, 0.004), onQuad(...q, 0.8, 0.72, 0.004), onQuad(...q, 0.2, 0.72, 0.004), 900 + dir * 50 + i, rgb('#3f5366'));
    }
  }

  // painted vault inside
  const chunks = Math.max(4, Math.min(10, Math.round(D / 0.17)));
  for (let i = 0; i < N; i++) {
    const [ax, ay] = inner[i], [bx, by] = inner[i + 1];
    const sky = Math.abs(i + 0.5 - N / 2) < N * 0.13;
    for (let k = 0; k < chunks; k++) {
      const z0 = vA + (k / chunks) * D, z1 = vA + ((k + 1) / chunks) * D;
      const h = hash01(c.seed + i * 7, k * 3, 527);
      const col = wc(sky && h < 0.7 ? rgb('#4f93c9') : pick(MURAL, h));
      const q: [V3, V3, V3, V3] = [[ax, Y + ay, z0], [bx, Y + by, z0], [bx, Y + by, z1], [ax, Y + ay, z1]];
      // steady, so the painting never blinks like a window
      if (c.lit > 0) f.quad(c.e, q[0], q[1], q[2], q[3], col, 0.115);
      else f.quad(s, q[0], q[1], q[2], q[3], col);
      if (hash01(c.seed + i, k * 11, 528) < 0.45) {
        detail(f, () => {
          const fruit = wc(pick(MURAL, hash01(c.seed + i * 3, k, 529)));
          const pts: V3[] = [];
          for (let j = 0; j < 6; j++) {
            const a = (j / 6) * Math.PI * 2;
            pts.push(onQuad(...q, 0.5 + Math.cos(a) * 0.36, 0.5 + Math.sin(a) * 0.3, 0.004));
          }
          const bat = c.lit > 0 ? c.e : s;
          const glow = c.lit > 0 ? 0.118 : 0;
          f.quad(bat, pts[0], pts[1], pts[2], pts[3], fruit, glow);
          f.quad(bat, pts[0], pts[3], pts[4], pts[5], fruit, glow);
        });
      }
    }
  }

  // cable-net glazing across both ends, drawn as the cables only so the vault stays visible
  detail(f, () => {
    const cable = wc(rgb('#c3cad1'));
    const widthAt = (y: number): number => Wi * Math.pow(Math.max(0, 1 - Math.pow(y / Hi, ARCH_N)), 1 / ARCH_N);
    const heightAt = (x: number): number => Hi * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / Wi, ARCH_N)), 1 / ARCH_N);
    const cols = Math.max(5, Math.round((Wi * 2) / 0.085));
    const rows = Math.max(3, Math.round(Hi / 0.085));
    for (const dir of [1, -1]) {
      const v = dir > 0 ? vB - 0.014 : vA + 0.014;
      for (let k = 1; k < cols; k++) {
        const x = -Wi + (k / cols) * Wi * 2;
        if (c.boarded && hash01(c.seed + k, dir + 3, 530) < 0.4) continue;
        f.face(m, x, v, 0, dir, -0.0018, 0.0018, Y + 0.07, Y + heightAt(x) - 0.004, cable);
      }
      for (let k = 1; k < rows; k++) {
        const y = (k / rows) * Hi;
        if (y < 0.07) continue;
        const w = widthAt(y) - 0.004;
        f.face(m, 0, v, 0, dir, -w, w, Y + y - 0.0018, Y + y + 0.0018, cable, 0, 0.0016);
      }
    }
  });

  // stalls on the market floor
  const lanes = Wi > 0.55 ? [-0.66, -0.22, 0.22, 0.66] : [-0.52, 0.52];
  const stalls = Math.max(3, Math.min(8, Math.round(D / 0.22)));
  const sw = Math.min(0.13, Wi * 0.44);
  lanes.forEach((lane, li) => {
    const u = lane * Wi;
    for (let k = 0; k < stalls; k++) {
      const v = vA + ((k + 0.5) / stalls) * D;
      const aw = wc(pick(P.awnings, hash01(c.seed + li * 5, k, 531)));
      f.box(s, u, Y, v, sw, 0.035, 0.09, wc(P.woodLight), { top: wc(P.wood) });
      if (c.boarded) continue;
      f.hip(s, u, Y + 0.082, v, sw + 0.025, 0.115, 0.03, aw);
      lantern(c, u, Y + 0.062, v, 0.014);
      detail(f, () => {
        for (const du of [-1, 1]) f.box(s, u + du * (sw / 2 - 0.006), Y + 0.035, v - 0.036, 0.007, 0.047, 0.007, wc(P.timber));
        for (let j = -1; j <= 1; j++) f.box(s, u + j * sw * 0.28, Y + 0.035, v + 0.012, sw * 0.2, 0.012, 0.05, pick(MURAL, hash01(c.seed + k * 3 + j, li, 532)));
      });
    }
  });

  // shop awnings along both long sides
  if (!c.boarded) {
    const a0 = wc(pick(P.awnings, lot.r(533))), a1 = wc(pick(P.awnings, lot.r(534)));
    const ay = Y + Math.min(0.095, outer[1][1] * 0.95);
    const runs = Math.max(2, Math.round(D / 0.26));
    for (let k = 0; k < runs; k++) {
      const p0 = vA + (k / runs) * D + 0.015, p1 = vA + ((k + 1) / runs) * D - 0.015;
      awning(f, 1, p0, p1, W, ay, 0.045, k % 2 ? a0 : a1);
      awning(f, 3, p0, p1, -W, ay, 0.045, k % 2 ? a1 : a0);
    }
  }
  // flat roof strip of vents along the crown
  detail(f, () => {
    for (let k = 1; k < bays; k += 3) hvac(f, 0, vA + k * bw, Y + H - 0.004, 0.06, 0.045, 0.028, wc(P.hvac));
  });
  lampPost(f, -hu + 0.07, hv - 0.04, Y, 0.09, c.lit > 0);
  lampPost(f, hu - 0.07, hv - 0.04, Y, 0.09, c.lit > 0);
  if (!c.boarded) cargoCrates(f, Wi * 0.6, hv - 0.045, Y, c.seed, { count: 2, scale: 0.6, barrels: false });
}

/* ------------------------------------------------------------------------------------------ */
/* Tiled Victorian pub (Crown Liquor Saloon, Belfast)                                          */
/* ------------------------------------------------------------------------------------------ */
/** Flat three-pointed crown on a wall plane. */
function crownShape(c: Ctx, cu: number, cv: number, y: number, w: number, h: number, col: RGB, off: number): void {
  const { f, m } = c;
  f.face(m, cu, cv, 0, 1, -w / 2, w / 2, y, y + h * 0.4, col, 0, off);
  for (const k of [-1, 0, 1]) {
    const t = k * w * 0.34;
    f.tri(m, wp(cu, cv, 0, 1, t - w * 0.16, y + h * 0.4, off), wp(cu, cv, 0, 1, t + w * 0.16, y + h * 0.4, off), wp(cu, cv, 0, 1, t * 1.18, y + h * (k === 0 ? 1.1 : 0.95), off), col);
  }
}

function buildTiledPub(lot: Lot): void {
  const c = ctx(lot, 101);
  const { f, s, m, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u1 = hu - 0.075;
  const u0 = Math.max(-hu + 0.055, u1 - 1.2);
  const v1 = hv - 0.13;
  const v0 = Math.max(-hv + 0.055, v1 - 0.6);
  const G = 0.16;
  const fh = 0.11;
  const floors = 2;
  const top = Y + G + floors * fh;

  const green = wc(rgb('#1f6b4f'));
  const amber = wc(rgb('#d69b35'));
  const cream = wc(rgb('#ecdcb0'));
  const ox = wc(rgb('#8e2f26'));
  const teal = wc(rgb('#2c8a8c'));
  const gold = wc(P.gold);
  const render = wc(pick([rgb('#e6d3ac'), rgb('#e9dcc0'), rgb('#dcc9a4')], lot.r(535)));
  const wood = wc(rgb('#4a2a1c'));

  floodlight(f, c.lit > 0, 0.04, (bat) => f.rbox(bat, u0, v0, u1, v1, Y, G, wc(rgb('#a8763c'))));
  const sides = sidesOf(u0, v0, u1, v1);
  const fw = u1 - u0;
  const frontBays = 5; // five tiled bays whatever the width
  const doorU = u0 + fw / 2;

  // many-coloured tiled front on the two street elevations
  for (const side of sides.slice(0, 2)) {
    const { cu, cv, nu, nv, w, d } = side;
    const bays = d === 0 ? frontBays : Math.max(2, Math.round(w / 0.22));
    const bw = w / bays;
    for (let i = 0; i < bays; i++) {
      const t = -w / 2 + (i + 0.5) * bw;
      const hw = Math.min(0.062, bw * 0.34);
      // dado panel
      f.face(s, cu, cv, nu, nv, t - hw - 0.006, t + hw + 0.006, Y + 0.008, Y + 0.042, green, 0, 0.003);
      detail(f, () => {
        for (let k = -1; k <= 1; k++) {
          const x = t + k * hw * 0.66, y = Y + 0.025;
          f.quad(s, wp(cu, cv, nu, nv, x - 0.011, y, 0.0055), wp(cu, cv, nu, nv, x, y - 0.012, 0.0055), wp(cu, cv, nu, nv, x + 0.011, y, 0.0055), wp(cu, cv, nu, nv, x, y + 0.012, 0.0055), k === 0 ? ox : amber);
        }
      });
      if (d === 0 && i === Math.floor(bays / 2)) {
        archFace(f, s, cu, cv, nu, nv, t, hw + 0.008, Y + 0.043, Y + 0.12, teal, 0, 0.003);
        f.face(s, cu, cv, nu, nv, t - hw * 0.8, t + hw * 0.8, Y, Y + 0.086, wood, 0, 0.0075);
        pane(c, cu, cv, nu, nv, t - hw * 0.6, t + hw * 0.6, Y + 0.09, Y + 0.108, 31, 0.0075, rgb('#7e9a9c'));
        continue;
      }
      archFace(f, s, cu, cv, nu, nv, t, hw + 0.01, Y + 0.045, Y + 0.12, i % 2 ? cream : teal, 0, 0.003);
      // frosted, etched glass
      archPane(c, cu, cv, nu, nv, t, hw - 0.004, Y + 0.05, Y + 0.11, d * 50 + i, 0.0055, rgb('#8aa2a8'));
      detail(f, () => {
        f.face(s, cu, cv, nu, nv, t - 0.0025, t + 0.0025, Y + 0.05, Y + 0.104, wood, 0, 0.008);
        f.face(s, cu, cv, nu, nv, t - hw + 0.004, t + hw - 0.004, Y + 0.076, Y + 0.08, wood, 0, 0.008);
      });
    }
    // fascia sign board
    f.face(s, cu, cv, nu, nv, -w / 2, w / 2, Y + 0.123, Y + 0.152, ox, 0, 0.007);
    f.face(c.lit > 0 ? c.e : s, cu, cv, nu, nv, -w * 0.34, w * 0.34, Y + 0.131, Y + 0.144, gold, c.lit > 0 ? 0.115 : 0, 0.0095);
    detail(f, () => {
      const n = Math.max(4, Math.round((w * 0.6) / 0.034));
      for (let k = 0; k < n; k++) {
        const x = -w * 0.3 + ((k + 0.5) / n) * w * 0.6;
        f.face(s, cu, cv, nu, nv, x - 0.008, x + 0.008, Y + 0.134, Y + 0.141, ox, 0, 0.012);
      }
    });
    // tiled pilasters between the bays
    const bands: [number, number, RGB][] = [[0, 0.045, ox], [0.045, 0.072, amber], [0.072, 0.095, teal], [0.095, 0.122, amber]];
    for (let i = 0; i <= bays; i++) {
      const t = Math.max(-w / 2 + 0.011, Math.min(w / 2 - 0.011, -w / 2 + i * bw));
      for (const [a, b, col] of bands) f.face(s, cu, cv, nu, nv, t - 0.011, t + 0.011, Y + a, Y + b, col, 0, 0.0095);
      detail(f, () => {
        f.face(s, cu, cv, nu, nv, t - 0.005, t + 0.005, Y + 0.052, Y + 0.065, cream, 0, 0.012);
        f.face(s, cu, cv, nu, nv, t - 0.005, t + 0.005, Y + 0.102, Y + 0.115, green, 0, 0.012);
      });
    }
  }
  // plain painted back and left walls
  for (const side of sides.slice(2)) {
    f.face(s, side.cu, side.cv, side.nu, side.nv, -side.w / 2, side.w / 2, Y, Y + G, shade(render, 0.86), 0, 0.002);
    const n = Math.max(2, Math.round(side.w / 0.22));
    for (let i = 0; i < n; i++) {
      const t = -side.w / 2 + ((i + 0.5) / n) * side.w;
      pane(c, side.cu, side.cv, side.nu, side.nv, t - 0.03, t + 0.03, Y + 0.05, Y + 0.115, 80 + side.d * 10 + i);
    }
  }

  // painted upper floors: three windows to the front, one in the end gable
  f.rbox(s, u0, v0, u1, v1, Y + G, floors * fh, render, { top: wc(P.slateDark) });
  cornice(f, u0, v0, u1, v1, Y + G - 0.004, cream, 0.018, 0.024);
  for (const side of sides) {
    const { cu, cv, nu, nv, w, d } = side;
    const n = d === 0 ? 3 : d === 1 ? 1 : Math.max(2, Math.round(w / 0.22));
    const hw = d < 2 ? 0.036 : 0.026;
    for (let k = 0; k < floors; k++) {
      const fy = Y + G + k * fh;
      for (let i = 0; i < n; i++) {
        const t = -w / 2 + ((i + 0.5) / n) * w;
        f.face(s, cu, cv, nu, nv, t - hw - 0.01, t + hw + 0.01, fy + 0.022, fy + 0.095, cream, 0, 0.003);
        pane(c, cu, cv, nu, nv, t - hw, t + hw, fy + 0.028, fy + 0.087, 100 + d * 30 + k * 11 + i, 0.0055);
        detail(f, () => {
          f.face(s, cu, cv, nu, nv, t - 0.003, t + 0.003, fy + 0.028, fy + 0.087, cream, 0, 0.008);
          f.face(s, cu, cv, nu, nv, t - hw - 0.016, t + hw + 0.016, fy + 0.015, fy + 0.023, shade(cream, 0.85), 0, 0.0065);
        });
      }
    }
    // a pair of tall pilasters frames the gable windows
    if (d === 1) {
      for (const k of [-1, 1]) f.face(s, cu, cv, nu, nv, k * w * 0.3 - 0.014, k * w * 0.3 + 0.014, Y + G + 0.016, top - 0.03, cream, 0, 0.0045);
    }
  }
  cornice(f, u0, v0, u1, v1, top - 0.027, cream, 0.022, 0.025);
  parapet(f, u0, v0, u1, v1, top, 0.032, 0.018, render);
  f.hip(s, (u0 + u1) / 2, top + 0.002, (v0 + v1) / 2, u1 - u0 - 0.07, v1 - v0 - 0.07, 0.11, wc(rgb('#8a5a52')));
  chimneyStack(f, u0 + 0.09, (v0 + v1) / 2, top + 0.02, 0.11, shade(render, 0.9), 0.04, c.lit > 0);
  chimneyStack(f, u1 - 0.09, v0 + 0.09, top + 0.02, 0.1, shade(render, 0.9), 0.038);
  // painted name board on the parapet, and an urn on each corner
  f.face(s, doorU, v1, 0, 1, -fw * 0.24, fw * 0.24, top + 0.005, top + 0.028, ox, 0, 0.004);
  detail(f, () => {
    // THE CROWN BAR, as blocks with gaps between the words
    for (let i = 0; i < 13; i++) {
      if (i === 3 || i === 9) continue;
      const x = -fw * 0.21 + (i * fw * 0.42) / 13;
      f.face(s, doorU, v1, 0, 1, x, x + (fw * 0.42) / 13 - 0.006, top + 0.011, top + 0.022, gold, 0, 0.0062);
    }
  });
  for (const u of [u0 + 0.01, u1 - 0.01]) {
    for (const v of [v0 + 0.01, v1 - 0.01]) f.cyl(s, u, top + 0.033, v, 0.007, 0.024, cream, 6, 0.014);
  }

  // two-column porch over the door
  const pv = v1 + 0.052;
  for (const k of [-1, 1]) {
    const u = doorU + k * 0.062;
    f.box(s, u, Y, pv, 0.032, 0.014, 0.032, cream);
    f.cyl(s, u, Y + 0.014, pv, 0.012, 0.092, wc(rgb('#d9a8a0')), 8); // pink marble
    f.box(s, u, Y + 0.1, pv, 0.028, 0.01, 0.028, gold);
  }
  floodlight(f, c.lit > 0, 0.08, (bat) => f.rbox(bat, doorU - 0.082, v1, doorU + 0.082, pv + 0.018, Y + 0.11, 0.024, cream));
  f.rbox(s, doorU - 0.09, v1, doorU + 0.09, pv + 0.024, Y + 0.134, 0.01, shade(cream, 0.9));
  crownShape(c, doorU, pv + 0.018, Y + 0.113, 0.034, 0.018, gold, 0.0025);

  // crown mosaic let into the pavement
  detail(f, () => {
    const cv = v1 + 0.095, r = 0.03;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2;
      f.tri(s, [doorU, Y + 0.003, cv], [doorU + Math.cos(b) * r, Y + 0.003, cv + Math.sin(b) * r], [doorU + Math.cos(a) * r, Y + 0.003, cv + Math.sin(a) * r], green);
    }
    f.flat(s, doorU - 0.018, cv, doorU + 0.018, cv + 0.01, Y + 0.0055, gold);
    for (const k of [-1, 0, 1]) f.tri(s, [doorU + k * 0.012 - 0.006, Y + 0.0055, cv], [doorU + k * 0.012 + 0.006, Y + 0.0055, cv], [doorU + k * 0.013, Y + 0.0055, cv - 0.014], gold);
  });

  // gas lamps on brackets, hanging baskets and a corner sign
  for (const u of [u0 + 0.02, u1 - 0.02]) {
    f.box(m, u, Y + 0.185, v1 + 0.022, 0.005, 0.005, 0.044, P.steelDark);
    lantern(c, u, Y + 0.158, v1 + 0.042, 0.02);
  }
  detail(f, () => {
    for (let i = 0; i < frontBays - 1; i++) {
      const u = u0 + ((i + 1) / frontBays) * fw;
      if (Math.abs(u - doorU) < 0.13) continue;
      f.box(s, u, Y + 0.17, v1 + 0.034, 0.028, 0.018, 0.028, wood);
      f.box(s, u, Y + 0.188, v1 + 0.034, 0.036, 0.018, 0.036, c.boarded ? wc(P.hedge) : pick([rgb('#c8466a'), rgb('#d8503a'), rgb('#7a58b0')], hash01(c.seed + i, 1, 536)));
    }
    f.box(m, u1 + 0.025, Y + 0.25, v1 - 0.02, 0.05, 0.005, 0.005, P.steelDark);
    f.box(s, u1 + 0.038, Y + 0.208, v1 - 0.02, 0.006, 0.04, 0.036, green);
    f.face(s, u1 + 0.041, v1 - 0.02, 1, 0, -0.012, 0.012, Y + 0.218, Y + 0.238, gold, 0, 0.002);
  });

  // spare ground becomes a beer yard
  const yardW = u0 - (-hu + 0.04);
  const table = (u: number, v: number, k: number): void => {
    f.cyl(s, u, Y, v, 0.038, 0.028, wc(P.woodLight), 8);
    if (c.boarded) return;
    detail(f, () => f.box(m, u, Y + 0.028, v, 0.005, 0.062, 0.005, P.steelDark));
    f.cyl(s, u, Y + 0.082, v, 0.062, 0.03, wc(pick([green, ox, cream], hash01(c.seed + k, 7, 537))), 8, 0);
  };
  if (yardW > 0.2) {
    const cols = Math.max(1, Math.floor(yardW / 0.22));
    const rows = Math.max(2, Math.floor((hv * 2 - 0.2) / 0.28));
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) table(-hu + 0.04 + ((i + 0.5) / cols) * yardW, -hv + 0.1 + ((j + 0.5) / rows) * (hv * 2 - 0.2), i * 9 + j);
    }
  }
  const backD = v0 - (-hv + 0.04);
  if (backD > 0.18) {
    const rows = Math.max(1, Math.min(4, Math.floor(backD / 0.3)));
    if (rows > 1) {
      // a deep yard becomes a boarded beer garden with a hedge along the back
      const d0 = -hv + 0.18, d1 = v0 - 0.12;
      f.flat(s, u0, d0, u1, d1, Y + 0.002, wc(rgb('#9a7450')));
      detail(f, () => {
        for (let i = 1; i < 9; i++) f.flat(s, u0, d0 + (i / 9) * (d1 - d0), u1, d0 + (i / 9) * (d1 - d0) + 0.006, Y + 0.0045, wc(rgb('#7c5a3c')));
      });
      f.rbox(s, u0, -hv + 0.04, u1 - 0.14, -hv + 0.085, Y, 0.05, wc(P.hedge));
      if (c.lit > 0) for (const t of [0.1, 0.5, 0.9]) lantern(c, u0 + t * fw, Y + 0.09, (d0 + d1) / 2, 0.014);
      detail(f, () => {
        for (const t of [0.1, 0.5, 0.9]) f.box(m, u0 + t * fw, Y, (d0 + d1) / 2, 0.006, 0.09, 0.006, P.steelDark);
      });
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < 3; i++) table(u0 + ((i + 0.5) / 3) * fw + (j % 2 ? 0.06 : -0.06) * (rows > 1 ? 1 : 0), -hv + 0.04 + ((j + 0.5) / rows) * backD, 40 + i + j * 3);
    }
    f.tree(u1 - 0.06, -hv + 0.11, 0.45, lot.r(538));
    if (!c.boarded) cargoCrates(f, u0 + 0.08, v0 - 0.06, Y, c.seed + 3, { count: 3, scale: 0.7, barrels: true });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Walled stone bank (Bank of England, London)                                                 */
/* ------------------------------------------------------------------------------------------ */
/** Roof of a wide bank: a planted court in the middle, glazed saucer domes over the halls, chimney rows. */
function bankRoof(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, pale: RGB): void {
  const { f, s, g, wc } = c;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const w = u1 - u0, d = v1 - v0;
  const cw = w * 0.17, cd = d * 0.3;
  // court: raised stone rim round a lawn
  f.rbox(s, um - cw, vm - cd, um + cw, vm - cd + 0.022, y, 0.035, pale);
  f.rbox(s, um - cw, vm + cd - 0.022, um + cw, vm + cd, y, 0.035, pale);
  f.rbox(s, um - cw, vm - cd + 0.022, um - cw + 0.022, vm + cd - 0.022, y, 0.035, pale);
  f.rbox(s, um + cw - 0.022, vm - cd + 0.022, um + cw, vm + cd - 0.022, y, 0.035, pale);
  f.flat(s, um - cw + 0.022, vm - cd + 0.022, um + cw - 0.022, vm + cd - 0.022, y + 0.004, wc(P.lawnDark));
  detail(f, () => {
    for (const sv of [-1, 1]) f.tree(um, vm + sv * cd * 0.45, 0.22, hash01(c.seed, sv + 2, 524), false, y + 0.006);
  });
  // a pair of domed banking halls either side
  const r = Math.min(w * 0.13, d * 0.27);
  for (const su of [-1, 1]) {
    const du = um + su * w * 0.32;
    f.cyl(s, du, y, vm, r * 1.12, 0.03, pale, 16);
    floodlight(f, c.lit > 0, 0.06, (bat) => f.dome(bat, du, y + 0.03, vm, r, wc(rgb('#7fa0ac')), 16, 4, 0.55), g);
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        f.box(s, du + Math.cos(a) * r * 1.02, y + 0.03, vm + Math.sin(a) * r * 1.02, 0.014, 0.022, 0.014, pale);
      }
    });
    f.cyl(s, du, y + 0.03 + r * 0.53, vm, r * 0.14, 0.045, pale, 8);
  }
  for (const v of [v0 + 0.035, v1 - 0.035]) {
    for (let i = 0; i < 6; i++) f.box(s, u0 + 0.06 + (i / 5) * (w - 0.12), y, v, 0.05, 0.052, 0.028, pale, { top: wc(rgb('#6c6658')) });
  }
  flagPole(f, um, v0 + 0.09, y, 0.14, c.lot.civCol);
}

function buildWalledBank(lot: Lot): void {
  const c = ctx(lot, 103);
  const { f, s, m, hu, hv, wc } = c;
  f.plain = true; // a stone monument: its walls, roof and floodlit trim keep the authored colours
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + 0.055, u1 = hu - 0.055, v0 = -hv + 0.055, v1 = hv - 0.095;
  const area = lot.w * lot.h;
  const stone = wc(rgb('#dcd5c2'));
  const pale = wc(rgb('#ece7d8'));
  const dark = wc(rgb('#aaa28d'));
  const lead = wc(rgb('#7f8589'));
  const bronze = wc(rgb('#4a3b28'));
  const Hw = area >= 4 ? 0.27 : 0.215;
  const ledge = Y + Hw * 0.46;
  const wallTop = Y + Hw;

  // the windowless screen wall
  floodlight(f, c.lit > 0, 0.032, (bat) => f.rbox(bat, u0, v0, u1, v1, Y, Hw, stone, { top: lead }));
  plinth(f, u0, v0, u1, v1, Y, 0.034, dark, 0.012);
  floodlight(f, c.lit > 0, 0.065, (bat) => f.rbox(bat, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, ledge, 0.014, pale));
  const colY = ledge + 0.014;
  const colH = wallTop - 0.022 - colY;
  for (const side of sidesOf(u0, v0, u1, v1)) {
    const { cu, cv, nu, nv, w, d } = side;
    const bays = Math.max(3, Math.round(w / 0.115) | 1);
    const bw = (w - 0.036) / bays;
    for (let i = 0; i <= bays; i++) {
      const t = -w / 2 + 0.018 + i * bw;
      const p = wp(cu, cv, nu, nv, t, colY, 0.006);
      floodlight(f, c.lit > 0, 0.07, (bat) => f.cyl(bat, p[0], colY, p[2], 0.0105, colH, pale, 6));
      detail(f, () => f.box(s, p[0], colY + colH - 0.012, p[2], 0.027, 0.012, 0.027, shade(pale, 1.03)));
    }
    for (let i = 0; i < bays; i++) {
      const t = -w / 2 + 0.018 + (i + 0.5) * bw;
      // blind niches: stone, never glass
      archFace(f, s, cu, cv, nu, nv, t, bw * 0.24, colY + 0.01, colY + colH * 0.86, dark, 0, 0.003);
    }
    detail(f, () => {
      for (let y = Y + 0.05; y < ledge - 0.008; y += 0.019) f.face(s, cu, cv, nu, nv, -w / 2, w / 2, y, y + 0.0045, dark, 0, 0.0025);
    });
    if (d === 0) {
      archFace(f, s, cu, cv, nu, nv, 0, 0.046, Y + 0.034, ledge - 0.002, pale, 0, 0.0048);
      archFace(f, s, cu, cv, nu, nv, 0, 0.033, Y + 0.034, ledge - 0.014, c.boarded ? wc(shade(P.wood, 0.8)) : bronze, 0, 0.0072);
      detail(f, () => {
        f.face(s, cu, cv, nu, nv, -0.0025, 0.0025, Y + 0.034, ledge - 0.03, wc(P.gold), 0, 0.0095);
      });
    }
  }
  cornice(f, u0, v0, u1, v1, wallTop - 0.022, pale, 0.024, 0.026);
  f.flat(s, u0 + 0.026, v0 + 0.026, u1 - 0.026, v1 - 0.026, wallTop + 0.0068, lead);
  // balustrade
  const bY = wallTop + 0.004;
  parapet(f, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, bY + 0.024, 0.008, 0.016, pale);
  detail(f, () => {
    for (const side of sidesOf(u0, v0, u1, v1)) {
      const n = Math.max(3, Math.round(side.w / (area >= 4 ? 0.05 : 0.046)));
      for (let i = 0; i <= n; i++) {
        const p = wp(side.cu, side.cv, side.nu, side.nv, -side.w / 2 + (i / n) * side.w, bY, -0.001);
        f.box(s, p[0], bY, p[2], 0.011, 0.025, 0.011, stone);
      }
    }
  });

  // steps and door lamps
  f.rbox(s, -0.075, v1 + 0.012, 0.075, v1 + 0.032, Y, 0.022, pale);
  f.rbox(s, -0.088, v1 + 0.032, 0.088, v1 + 0.05, Y, 0.012, shade(pale, 0.94));
  for (const k of [-1, 1]) lantern(c, k * 0.068, Y + 0.072, v1 + 0.018);

  // the taller block set back inside the wall
  const bu0 = u0 + 0.095, bu1 = u1 - 0.095, bv0 = v0 + 0.09, bv1 = v1 - 0.15;
  const floors = area >= 4 ? 4 : lot.level >= 2 ? 3 : 2;
  const bTop = windowedBlock(f, bu0, bv0, bu1, bv1, wallTop + 0.004, floors, {
    wall: pale,
    trim: stone,
    roof: lead,
    bayW: 0.095,
    wFrac: 0.48,
    floorH: 0.098,
    lit: c.lit,
    boarded: c.boarded,
    office: true,
    entrance: false,
    clutter: false,
  }, c.seed);

  // eight-column portico over the entrance
  const pw = Math.min(area >= 4 ? 0.46 : 0.25, (bu1 - bu0) * 0.38);
  // the shared portico draws into the solid batch, so floodlight it through a frame that points that batch elsewhere
  floodlight(f, c.lit > 0, 0.07, (bat) => {
    const lamp = new Frame({ ...f.b, s: bat }, f.cx, f.cz, f.y0, f.rot);
    portico(lamp, -pw, pw, bv1 + 0.066, 0.06, wallTop + 0.007, Math.min(0.21, floors * 0.098 - 0.09), 8, wc(rgb('#f3efe4')), true, stone);
  });

  // attic storey and lead roof
  const au0 = bu0 + 0.07, au1 = bu1 - 0.07, av0 = bv0 + 0.06, av1 = bv1 - 0.07;
  if (au1 - au0 > 0.16 && av1 - av0 > 0.14) {
    const aTop = windowedBlock(f, au0, av0, au1, av1, bTop, 1, {
      wall: stone,
      trim: pale,
      roof: lead,
      bayW: 0.095,
      lit: c.lit,
      boarded: c.boarded,
      office: true,
      entrance: false,
      clutter: false,
      parapet: false,
    }, c.seed + 9);
    if (au1 - au0 > 0.7 && av1 - av0 > 0.45) bankRoof(c, au0, av0, au1, av1, aTop, pale);
    else {
      f.hip(s, (au0 + au1) / 2, aTop + 0.002, (av0 + av1) / 2, au1 - au0 + 0.01, av1 - av0 + 0.01, 0.06, lead);
      flagPole(f, 0, (av0 + av1) / 2, aTop + 0.055, 0.08, lot.civCol);
      detail(f, () => {
        for (const su of [-1, 1]) f.box(s, (au0 + au1) / 2 + su * (au1 - au0) * 0.34, aTop, av0 + 0.035, 0.03, 0.07, 0.03, stone, { top: dark });
      });
    }
  }

  // little round temple with a gilded figure on one corner of the wall
  const tu = u0 + 0.055, tv = v1 - 0.055;
  floodlight(f, c.lit > 0, 0.08, (bat) => {
    f.cyl(bat, tu, bY, tv, 0.047, 0.016, pale, 12);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.cyl(bat, tu + Math.cos(a) * 0.034, bY + 0.016, tv + Math.sin(a) * 0.034, 0.0065, 0.062, wc(rgb('#f3efe4')), 5);
    }
    f.cyl(bat, tu, bY + 0.078, tv, 0.047, 0.014, pale, 12);
  });
  f.dome(s, tu, bY + 0.092, tv, 0.038, lead, 10, 3, 0.9);
  floodlight(f, c.lit > 0, 0.115, (bat) => f.cyl(bat, tu, bY + 0.124, tv, 0.008, 0.026, wc(P.gold), 5, 0.004), m);
  detail(f, () => f.box(m, tu, bY + 0.15, tv, 0.026, 0.006, 0.006, wc(P.gold)));

  lampPost(f, hu - 0.07, hv - 0.04, Y, 0.095, c.lit > 0);
  lampPost(f, -hu + 0.07, hv - 0.04, Y, 0.095, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Spiral museum (Solomon R. Guggenheim Museum, New York)                                      */
/* ------------------------------------------------------------------------------------------ */
function buildSpiralMuseum(lot: Lot): void {
  const c = ctx(lot, 107);
  const { f, s, g, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#bdb8ae')), curb: wc(P.limestone[1]), h: 0.01 });

  const k = Math.min(hu, hv);
  const ky = Math.min(1.2, k);
  const white = wc(rgb('#eee9dc'));
  const ledgeCol = wc(rgb('#d9d3c4'));
  const slot = rgb('#2c3844');

  // the rotunda: one spiral band that climbs and widens
  const cu = 0.36 * k, cv = 0.3 * k;
  const r0 = 0.41 * k, dr = 0.029 * k, rec = 0.01 * k;
  const turns = 3;
  const pitch = 0.13 * ky, bandH = 0.074 * ky;
  const yb = deck + 0.12 * ky;
  const Ht = yb + pitch * (turns + 1) + bandH;
  const seg = 40;
  const ang = (q: number): number => -Math.PI / 2 + q * Math.PI * 2;
  const pt = (q: number, r: number, y: number): V3 => [cu + Math.cos(ang(q)) * r, y, cv + Math.sin(ang(q)) * r];
  const wallBat = c.lit > 0 ? c.e : s;
  const wallGlow = c.lit > 0 ? 0.06 : 0;
  const wall = (q0: number, q1: number, ra: number, rb: number, y0a: number, y0b: number, y1a: number, y1b: number, col: RGB): void => {
    // the ramp's wedge starts with no height at one end: a triangle there, not a quad
    if (y1a - y0a < 1e-6) f.tri(wallBat, pt(q1, rb, y0b), pt(q0, ra, y0a), pt(q1, rb, y1b), col, wallGlow);
    else f.quad(wallBat, pt(q1, rb, y0b), pt(q0, ra, y0a), pt(q0, ra, y1a), pt(q1, rb, y1b), col, wallGlow);
  };
  const R = (q: number): number => r0 + dr * q;

  for (let j = 0; j < seg; j++) {
    const q0 = j / seg, q1 = (j + 1) / seg;
    // glazed lobby, then the wedge of concrete up to where the ramp starts
    const l0 = R(q0) - 0.04 * k, l1 = R(q1) - 0.04 * k;
    glaze(c, pt(q1, l1, deck), pt(q0, l0, deck), pt(q0, l0, yb - 0.02), pt(q1, l1, yb - 0.02), j, rgb('#4f6a80'));
    wall(q0, q1, l0, l1, yb - 0.02, yb - 0.02, yb, yb, ledgeCol);
    wall(q0, q1, R(q0) - rec, R(q1) - rec, yb, yb, yb + pitch * q0, yb + pitch * q1, white);

    for (let t = 0; t <= turns; t++) {
      const a = t + q0, b = t + q1;
      const ya = yb + pitch * a, yz = yb + pitch * b;
      if (t === turns) {
        wall(a, b, R(a), R(b), ya, yz, Ht, Ht, white);
        f.tri(s, [cu, Ht, cv], pt(b, R(b), Ht), pt(a, R(a), Ht), ledgeCol);
        continue;
      }
      wall(a, b, R(a), R(b), ya, yz, ya + bandH, yz + bandH, shade(white, 0.97 + 0.02 * t));
      f.quad(s, pt(a, R(a), ya + bandH), pt(a, R(a) - rec, ya + bandH), pt(b, R(b) - rec, yz + bandH), pt(b, R(b), yz + bandH), ledgeCol);
      glaze(c, pt(b, R(b) - rec, yz + bandH), pt(a, R(a) - rec, ya + bandH), pt(a, R(a) - rec, ya + pitch), pt(b, R(b) - rec, yz + pitch), 100 + t * seg + j, slot);
    }
  }
  // close the two steps where the spiral begins and ends (both at the back)
  f.quad(s, pt(1, R(0) - rec, yb), pt(1, R(1) - rec, yb), pt(1, R(1) - rec, yb + pitch), pt(1, R(0) - rec, yb + pitch), ledgeCol);
  f.quad(s, pt(turns + 1, R(turns), yb + pitch * (turns + 1)), pt(turns + 1, R(turns + 1), yb + pitch * (turns + 1)), pt(turns + 1, R(turns + 1), Ht), pt(turns + 1, R(turns), Ht), ledgeCol);

  // glass dome over the open centre
  const rd = 0.28 * k;
  f.cyl(s, cu, Ht - 0.004, cv, rd * 1.1, 0.022, white, 12);
  if (c.lit > 0) f.cyl(c.e, cu, Ht + 0.018, cv, rd * 1.02, 0.02, mix(GLASS, GLOW, 0.2), 12, rd * 1.02, undefined, 0.62);
  else f.cyl(s, cu, Ht + 0.018, cv, rd * 1.02, 0.02, c.boarded ? wc(P.wood) : slot, 12);
  f.dome(g, cu, Ht + 0.038, cv, rd, c.boarded ? wc(rgb('#5d6a70')) : rgb('#a9c8d6'), 12, 4, 0.42);
  detail(f, () => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(m, cu + Math.cos(a) * rd * 0.98, Ht + 0.036, cv + Math.sin(a) * rd * 0.98, 0.012, 0.016, 0.012, white);
    }
    f.cyl(m, cu, Ht + 0.036 + rd * 0.4, cv, 0.03 * k, 0.022, white, 8);
  });

  // flat bridge band along the street, with the glazed entrance tucked under it
  const slabY = yb - 0.05;
  const mu = -0.54 * k, mv = 0.28 * k;
  floodlight(f, c.lit > 0, 0.045, (bat) => {
    f.rbox(bat, mu, 0.44 * k, cu, 0.8 * k, slabY, 0.052, white);
    f.cyl(bat, mu, slabY, 0.62 * k, 0.18 * k, 0.0555, white, 20);
  });
  f.rbox(s, mu, 0.44 * k, cu, 0.7 * k, deck, slabY - deck, wc(rgb('#8f8a80')));
  const entryW = cu - mu;
  const doors = Math.max(6, Math.round(entryW / 0.11));
  for (let i = 0; i < doors; i++) {
    const t = -entryW / 2 + ((i + 0.5) / doors) * entryW;
    pane(c, (mu + cu) / 2, 0.7 * k, 0, 1, t - (entryW / doors) * 0.4, t + (entryW / doors) * 0.4, deck + 0.004, slabY - 0.008, 400 + i, 0.004, rgb('#4f6a80'));
  }

  // the smaller round building
  const mr = 0.27 * k, mh = 0.35 * ky;
  f.cyl(s, mu, deck, mv, mr * 0.9, 0.11 * ky, wc(rgb('#8f8a80')), 24);
  floodlight(f, c.lit > 0, 0.04, (bat) => f.cyl(bat, mu, deck + 0.11 * ky, mv, mr, mh - 0.11 * ky, white, 24));
  f.cyl(s, mu, deck + mh - 0.002, mv, mr * 1.07, 0.026, ledgeCol, 24);
  f.cyl(s, mu, deck + mh + 0.024, mv, mr * 0.62, 0.04, white, 20, mr * 0.62, wc(rgb('#a8a49a')));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.11;
    const nu = Math.cos(a), nv = Math.sin(a);
    // just outside the 24-sided wall
    for (const [wy, hw] of [[0.17, 0.022], [0.265, 0.016]]) {
      archPane(c, mu + nu * mr, mv + nv * mr, nu, nv, 0, hw * k, deck + wy * ky, deck + (wy + 0.045) * ky, 500 + i * 3 + Math.round(wy * 10), 0.004, slot);
    }
  }

  // plain limestone slab block behind
  const au0 = -0.82 * k, au1 = 0.04 * k, av0 = -0.86 * k, av1 = -0.42 * k;
  const aH = 1.1 * ky;
  const lime = wc(rgb('#d3c6a8'));
  f.rbox(s, au0, av0, au1, av1, deck, aH, lime, { top: wc(P.flatRoof[0]) });
  parapet(f, au0, av0, au1, av1, deck + aH, 0.018, 0.02, shade(lime, 1.06));
  for (const side of sidesOf(au0, av0, au1, av1)) {
    const n = Math.max(2, Math.round(side.w / 0.17));
    for (let i = 0; i < n; i++) {
      const t = -side.w / 2 + ((i + 0.5) / n) * side.w;
      pane(c, side.cu, side.cv, side.nu, side.nv, t - 0.014, t + 0.014, deck + 0.08, deck + aH - 0.07, 600 + side.d * 12 + i, 0.004, slot);
    }
    detail(f, () => {
      for (let y = deck + 0.11; y < deck + aH - 0.05; y += 0.11 * ky) f.face(s, side.cu, side.cv, side.nu, side.nv, -side.w / 2, side.w / 2, y, y + 0.004, shade(lime, 0.8), 0, 0.0065);
    });
  }
  hvac(f, au0 + 0.14 * k, (av0 + av1) / 2, deck + aH, 0.12 * k, 0.1 * k, 0.05, wc(P.hvac));

  // forecourt
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const u = (-0.5 + i * 0.34) * k;
      f.box(s, u, deck, hv - 0.09, 0.09 * k, 0.026, 0.04, ledgeCol);
      f.box(s, u, deck + 0.026, hv - 0.09, 0.07 * k, 0.02, 0.028, wc(P.hedge));
    }
    bench(f, -0.7 * k, -0.15 * k, false, deck);
    bench(f, -0.7 * k, -0.3 * k, false, deck);
  });
  f.tree(hu - 0.14, -hv + 0.14, 0.6, lot.r(539));
  f.tree(hu - 0.36, -hv + 0.14, 0.52, lot.r(538));
  f.tree(hu - 0.14, -hv + 0.36, 0.5, lot.r(537));
  flagPole(f, hu - 0.07, hv - 0.07, deck, 0.2, lot.civCol);
  lampPost(f, -hu + 0.08, hv - 0.06, deck, 0.1, c.lit > 0);
  lampPost(f, 0.8 * k, hv - 0.06, deck, 0.1, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Stacked concrete library (Geisel Library, San Diego)                                        */
/* ------------------------------------------------------------------------------------------ */
function buildStackedLibrary(lot: Lot): void {
  const c = ctx(lot, 109);
  const { f, s, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#c2baa8')), curb: wc(P.concrete[1]) });

  const R = Math.min(hu, hv) - 0.045;
  const k = R / 0.455;
  const ky = Math.min(2.4, 0.2 + 0.8 * k); // grows nearly with the plan, so big lots are not squashed
  const concrete = wc(rgb('#c9c1b1'));
  const light = wc(rgb('#ddd6c6'));
  const shadow = wc(rgb('#8f8879'));
  const glass = rgb('#3c5262');

  const square = (half: number, y: number, h: number, col: RGB, topCol: RGB = col): void => f.rbox(s, -half, -half, half, half, y, h, col, { top: topCol });
  const glazedRing = (half: number, y0: number, y1: number, key: number): void => {
    for (const side of sidesOf(-half, -half, half, half)) {
      const n = Math.max(4, Math.min(14, Math.round(side.w / 0.085)));
      const bw = side.w / n;
      for (let i = 0; i < n; i++) {
        const t = -side.w / 2 + (i + 0.5) * bw;
        pane(c, side.cu, side.cv, side.nu, side.nv, t - bw * 0.45, t + bw * 0.45, y0, y1, key + side.d * 20 + i, 0.004, glass);
      }
    }
  };

  // low podium with its terrace
  const ph = 0.07 * ky;
  const pod = R * 0.92;
  square(pod, deck, ph, concrete, shade(concrete, 0.92));
  glazedRing(pod, deck + 0.018, deck + ph - 0.022, 20);
  parapet(f, -pod - 0.004, -pod - 0.004, pod + 0.004, pod + 0.004, deck + ph - 0.004, 0.022, 0.016, light);
  const podTop = deck + ph;

  // recessed core, then floors that widen and step back in again
  const yT = podTop + 0.105 * ky; // the open forum level: arms and a narrow core, nothing else
  const th = 0.087 * ky;
  const slab = 0.026 * ky;
  const core = R * 0.36;
  square(core, podTop, yT - podTop, shadow);
  glazedRing(core, podTop + 0.008, yT - 0.012, 120);
  const halves = [0.55, 0.72, 0.9, 0.75, 0.55].map((h) => h * R);
  halves.forEach((half, i) => {
    const y = yT + i * th;
    const next = halves[i + 1] ?? 0;
    const inner = half - 0.016;
    floodlight(f, c.lit > 0, 0.05, (bat) => f.rbox(bat, -half, -half, half, half, y, slab, light));
    square(inner, y + slab, th - slab - 0.0025, shadow);
    glazedRing(inner, y + slab, y + th - 0.014, 200 + i * 100);
    // roof edge wherever the floor above is narrower
    if (next < half) square(half, y + th - 0.014, 0.014, concrete, i === 4 ? wc(P.flatRoof[0]) : concrete);
    detail(f, () => {
      for (const side of sidesOf(-inner, -inner, inner, inner)) {
        const n = Math.max(2, Math.round(side.w / 0.17));
        for (let j = 0; j <= n; j++) {
          const t = Math.max(-side.w / 2 + 0.004, Math.min(side.w / 2 - 0.004, -side.w / 2 + (j / n) * side.w));
          f.face(s, side.cu, side.cv, side.nu, side.nv, t - 0.004, t + 0.004, y + slab, y + th - 0.014, light, 0, 0.0065);
        }
      }
    });
  });

  // sixteen concrete piers, four a side, splay out at about 45 degrees from the narrow waist to the widest floor
  // [position along the face at the foot, and at the top], as shares of R
  const offsets: [number, number][] = [[-0.34, -0.57], [-0.13, -0.2], [0.13, 0.2], [0.34, 0.57]];
  const wT = Math.min(0.11, 0.058 * k), dp = Math.min(0.09, 0.052 * k);
  const reach = R * 0.97;
  const waist = R * Math.max(0.42, Math.min(0.5, 0.97 - (yT + 2 * th - podTop) / R));
  const legs: [number, number][] = [
    [waist, podTop],
    [reach, yT + 2 * th],
    [reach, yT + 3 * th - 0.006],
  ];
  for (const [d, [nu, nv]] of ([[0, 1], [1, 0], [0, -1], [-1, 0]] as [number, number][]).entries()) {
    for (const [foot, head] of offsets) {
      // a point at distance r out from the middle (+ `out` across the pier's depth): the piers spread a little as they rise
      const at = (r: number, out: number, tt: number, y: number): V3 => {
        const along = R * (foot + ((head - foot) * (r - waist)) / (reach - waist)) + tt;
        return [nu * (r + out) + nv * along, y, nv * (r + out) - nu * along];
      };
      const col = d % 2 ? concrete : shade(concrete, 1.04);
      // uplit piers carry the shape of the building at night
      floodlight(f, c.lit > 0, 0.085, (bat) => {
        for (let i = 0; i < legs.length - 1; i++) {
          const [r0, y0] = legs[i], [r1, y1] = legs[i + 1];
          const h = wT / 2, p = dp / 2;
          f.quad(bat, at(r0, p, -h, y0), at(r0, p, h, y0), at(r1, p, h, y1), at(r1, p, -h, y1), col);
          f.quad(bat, at(r0, -p, h, y0), at(r0, -p, -h, y0), at(r1, -p, -h, y1), at(r1, -p, h, y1), shadow);
          f.quad(bat, at(r0, p, h, y0), at(r0, -p, h, y0), at(r1, -p, h, y1), at(r1, p, h, y1), shade(col, 0.88));
          f.quad(bat, at(r0, -p, -h, y0), at(r0, p, -h, y0), at(r1, p, -h, y1), at(r1, -p, -h, y1), shade(col, 0.88));
        }
      });
      const [rr, ry] = legs[legs.length - 1];
      f.quad(s, at(rr, dp / 2, -wT / 2, ry), at(rr, dp / 2, wT / 2, ry), at(rr, -dp / 2, wT / 2, ry), at(rr, -dp / 2, -wT / 2, ry), light);
    }
  }

  // roof plant
  const roofY = yT + 5 * th;
  parapet(f, -halves[4], -halves[4], halves[4], halves[4], roofY, 0.014, 0.016, light);
  square(R * 0.2, roofY, 0.045 * ky, concrete, shadow);
  hvac(f, R * 0.34, -R * 0.3, roofY, R * 0.2, R * 0.16, 0.035, wc(P.hvac));
  hvac(f, -R * 0.34, R * 0.28, roofY, R * 0.18, R * 0.2, 0.03, wc(P.hvac));

  // front steps up to the terrace
  const room = hv - 0.025 - pod;
  const stepW = R * 0.26;
  for (let i = 0; i < 3; i++) {
    // each step starts a little further out so their hidden back faces never share a plane
    const d0 = pod + 0.006 + i * 0.002, d1 = pod + room * (1 - i * 0.28);
    if (d1 > d0 + 0.004) f.rbox(s, -stepW + i * 0.004, d0, stepW - i * 0.004, d1, deck, (ph * (i + 1)) / 4, shade(light, 0.95 - i * 0.03));
  }
  for (const side of [-1, 1]) {
    lantern(c, side * (stepW + 0.025), deck + 0.045, hv - 0.04, 0.018);
    detail(f, () => f.box(s, side * (stepW + 0.025), deck, hv - 0.04, 0.008, 0.045, 0.008, P.steelDark));
  }

  // wide lots get pools and trees beside the tower
  const spare = hu - R - 0.05;
  if (spare > 0.2) {
    for (const side of [-1, 1]) {
      const um = side * (R + 0.04 + spare / 2);
      f.rbox(s, um - spare * 0.36, -hv * 0.55, um + spare * 0.36, hv * 0.15, deck, 0.012, light);
      f.flat(s, um - spare * 0.36 + 0.018, -hv * 0.55 + 0.018, um + spare * 0.36 - 0.018, hv * 0.15 - 0.018, deck + 0.0145, wc(P.water));
      f.tree(um, hv * 0.55, 0.55, lot.r(side > 0 ? 536 : 535), true);
      f.tree(um, -hv * 0.78, 0.5, lot.r(side > 0 ? 534 : 533));
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
export const COMMERCE_DESIGNS: RealWorldDesign[] = [
  { id: 'disc_clad_store', structure: 'emporium', label: 'Silver disc department store', inspiredBy: 'Selfridges, Birmingham', minEra: 4, build: buildDiscStore },
  { id: 'tudor_department_store', structure: 'emporium', label: 'Timber-framed department store', inspiredBy: 'Liberty, London', minEra: 3, build: buildTudorStore },
  { id: 'arched_market_hall', structure: 'market', label: 'Arched market hall with homes', inspiredBy: 'Markthal, Rotterdam', minEra: 4, build: buildArchMarket },
  { id: 'tiled_corner_pub', structure: 'tavern', label: 'Tiled Victorian pub', inspiredBy: 'Crown Liquor Saloon, Belfast', minEra: 3, build: buildTiledPub },
  { id: 'walled_stone_bank', structure: 'bank', label: 'Walled stone bank', inspiredBy: 'Bank of England, London', minEra: 3, build: buildWalledBank },
  { id: 'spiral_museum', structure: 'museum', label: 'Spiral museum', inspiredBy: 'Solomon R. Guggenheim Museum, New York', minEra: 4, minArea: 4, build: buildSpiralMuseum },
  { id: 'stacked_concrete_library', structure: 'library', label: 'Stacked concrete library', inspiredBy: 'Geisel Library, San Diego', minEra: 4, build: buildStackedLibrary },
];
