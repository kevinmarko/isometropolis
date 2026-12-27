/**
 * Home looks modelled on real buildings: Casa Mila, Habitat 67, Marina City, Amsterdam canal houses, Singapore
 * Peranakan shophouses, Fallingwater, Villa Savoye and a Kyoto machiya. Massing, roofs and window glow are drawn at
 * every zoom; frames, railings, mullions and props go through detail(). Randomness comes only from lot.r(480)
 * (expanded with hash01(.., 481)); nothing is emissive when the lot is dark or boarded.
 */
import type { GeoBatch } from '../../geoKit.ts';
import {
  Frame,
  Lot,
  RGB,
  V3,
  WIN_DAY,
  detail,
  hash01,
  lawn,
  mix,
  pad,
  parapet,
  pitchedRoof,
  rgb,
  shade,
  steppedGable,
  weatherCol,
  windowRows,
} from '../kit.ts';
import type { RealWorldDesign } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Top of the ground pad: everything stands on this. */
const Y0 = 0.008;
const BOARD = rgb('#5b4a3a');
const WARM: RGB[] = ['#ffcf7a', '#ffe9b8', '#ffb060'].map(rgb);

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  e: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  rnd: (k: number) => number;
  seed: number;
}

function ctx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const base = Math.floor(lot.r(480) * 1e6);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    e: lot.f.b.e,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc,
    col: (hex: string): RGB => wc(rgb(hex)),
    rnd: (k: number): number => hash01(base, k, 481),
    seed: (base % 9973) + lot.tx * 11 + lot.ty,
  };
}

/** One window pane on a vertical plane: glows on some lit lots, boarded on dead ones. `k` picks its night schedule. */
function pane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, k: number, off = 0.0045, day: RGB = WIN_DAY): void {
  if (c.boarded) {
    c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(BOARD), 0, off);
  } else if (c.lit > 0 && c.rnd(k) < 0.12 + c.lit * 0.68) {
    const warm = WARM[k % WARM.length];
    c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, mix(day, warm, 0.1), 0.4 + c.rnd(k + 5003) * 0.4, off);
  } else {
    c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, day, 0, off);
  }
}

type P2 = [number, number];

/*
 * Plan polygons are listed with increasing angle (+u, then +v, then -u, then -v), which is what makes the walls face
 * outwards and the caps face up.
 */
function segNormal(a: P2, b: P2): { nu: number; nv: number; len: number; mu: number; mv: number } {
  const du = b[0] - a[0], dv = b[1] - a[1];
  const len = Math.hypot(du, dv) || 1;
  return { nu: dv / len, nv: -du / len, len: Math.hypot(du, dv), mu: (a[0] + b[0]) / 2, mv: (a[1] + b[1]) / 2 };
}

/** Outward walls of a plan polygon. */
function walls(f: Frame, bat: GeoBatch, pts: P2[], y0: number, y1: number, col: RGB): void {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) continue;
    f.quad(bat, [b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], col);
  }
}

/** Flat cap of a star-shaped plan polygon (fan from its middle). */
function cap(f: Frame, bat: GeoBatch, pts: P2[], cu: number, cv: number, y: number, col: RGB): void {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) continue;
    f.tri(bat, [cu, y, cv], [b[0], y, b[1]], [a[0], y, a[1]], col);
  }
}

/** Flat strip between two plan polygons with matching point counts (ledge tops). */
function strip(f: Frame, bat: GeoBatch, inner: P2[], outer: P2[], y: number, col: RGB): void {
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    const a = outer[i], b = inner[i], cc = inner[j], d = outer[j];
    // corners repeat a point, so emit the two halves apart and drop the one with no area
    for (const [p, q, r] of [[a, b, cc], [a, cc, d]]) {
      if (Math.abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) < 1e-7) continue;
      f.tri(bat, [p[0], y, p[1]], [q[0], y, q[1]], [r[0], y, r[1]], col);
    }
  }
}

/** Thin free-standing wall along an open plan path: both skins and a coping. */
function screenWall(f: Frame, bat: GeoBatch, pts: P2[], y0: number, h: number, th: number, col: RGB): void {
  const y1 = y0 + h;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const n = segNormal(a, b);
    const ou = (n.nu * th) / 2, ov = (n.nv * th) / 2;
    const ao: P2 = [a[0] + ou, a[1] + ov], bo: P2 = [b[0] + ou, b[1] + ov];
    const ai: P2 = [a[0] - ou, a[1] - ov], bi: P2 = [b[0] - ou, b[1] - ov];
    f.quad(bat, [bo[0], y0, bo[1]], [ao[0], y0, ao[1]], [ao[0], y1, ao[1]], [bo[0], y1, bo[1]], col);
    f.quad(bat, [ai[0], y0, ai[1]], [bi[0], y0, bi[1]], [bi[0], y1, bi[1]], [ai[0], y1, ai[1]], shade(col, 0.9));
    f.quad(bat, [ao[0], y1, ao[1]], [ai[0], y1, ai[1]], [bi[0], y1, bi[1]], [bo[0], y1, bo[1]], shade(col, 1.04));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Casa Mila, Barcelona: rippling limestone, stone floor lips, iron balconies, roof sculptures */
/* ------------------------------------------------------------------------------------------ */
function buildCasaMila(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const stone = c.col('#d3c4a2');
  const lip = c.col('#e6dabc');
  const atticCol = c.col('#efe9da');
  const iron = c.col('#34302c');
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, c.col('#d2c2a2'));

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = hv - 0.07;
  const ch = Math.min(u1 - u0, v1 - v0) * 0.24;
  // street faces: right side, chamfered corner, front. Left and back are plain party walls.
  const edges: [P2, P2][] = [
    [[u1, v0], [u1, v1 - ch]],
    [[u1, v1 - ch], [u1 - ch, v1]],
    [[u1 - ch, v1], [u0, v1]],
  ];
  const outline = (amp: number, out: number): P2[] => {
    const pts: P2[] = [];
    for (const [a, b] of edges) {
      const n = segNormal(a, b);
      const waves = Math.max(1, Math.round(n.len / 0.34));
      const steps = waves * 6;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const off = out + amp * Math.sin(t * waves * Math.PI * 2);
        pts.push([a[0] + (b[0] - a[0]) * t + n.nu * off, a[1] + (b[1] - a[1]) * t + n.nv * off]);
      }
    }
    const inset = Math.min(0, out);
    pts.push([u0 - inset, v1 + inset], [u0 - inset, v0 - inset], [u1 + inset, v0 - inset]);
    return pts;
  };

  const gH = 0.115, fh = 0.096, floors = 5;
  const wallPts = outline(0.016, 0);
  const lipPts = outline(0.021, 0.016);
  const wallTop = Y0 + gH + floors * fh;
  walls(f, s, wallPts, Y0, wallTop, stone);
  for (let k = 0; k <= floors; k++) {
    const y = Y0 + gH + k * fh - 0.012;
    // the lip only exists on the rippling street faces: the party walls stay flush
    for (let i = 0; i < lipPts.length; i++) {
      const j = (i + 1) % lipPts.length;
      const a = lipPts[i], b = lipPts[j];
      const flush = (q: number): boolean => Math.hypot(lipPts[q][0] - wallPts[q][0], lipPts[q][1] - wallPts[q][1]) < 1e-5;
      if ((flush(i) && flush(j)) || Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) continue;
      f.quad(s, [b[0], y, b[1]], [a[0], y, a[1]], [a[0], y + 0.016, a[1]], [b[0], y + 0.016, b[1]], lip);
    }
    strip(f, s, wallPts, lipPts, y + 0.016, shade(lip, 1.04));
  }

  // windows follow the ripple: one deep-set pane on every other segment
  for (let i = 0; i < wallPts.length; i++) {
    const a = wallPts[i], b = wallPts[(i + 1) % wallPts.length];
    const n = segNormal(a, b);
    if (n.len < 0.035) continue;
    const party = n.len > 0.2;
    const count = party ? Math.max(2, Math.round(n.len / 0.15)) : i % 2 === 0 ? 1 : 0;
    for (let j = 0; j < count; j++) {
      const tc = party ? -n.len / 2 + ((j + 0.5) * n.len) / count : 0;
      const hw = party ? 0.026 : n.len * 0.43;
      for (let k = 0; k < floors; k++) {
        const y = Y0 + gH + k * fh + 0.012;
        pane(c, n.mu, n.mv, n.nu, n.nv, tc - hw, tc + hw, y, y + 0.062, i * 31 + k + j * 7);
      }
      if (!party && i % 4 === 0) {
        // ground floor: tall dark openings between heavy stone piers
        pane(c, n.mu, n.mv, n.nu, n.nv, -n.len * 0.48, n.len * 0.48, Y0 + 0.012, Y0 + gH - 0.03, i * 31 + 900, 0.004, rgb('#3f3a36'));
      }
    }
    if (party) continue;
    detail(f, () => {
      // tangled wrought-iron balcony rails, a different shape on each floor
      for (let k = 1; k <= floors - 1; k++) {
        if ((i + k * 3) % 5 > 1) continue;
        const y = Y0 + gH + k * fh + 0.004;
        const lo = segNormal(lipPts[i], lipPts[(i + 1) % lipPts.length]);
        f.face(m, lo.mu, lo.mv, lo.nu, lo.nv, -lo.len / 2, lo.len / 2, y, y + 0.016 + 0.012 * c.rnd(i * 13 + k), iron, 0, 0.002);
        f.face(m, lo.mu, lo.mv, lo.nu, lo.nv, -lo.len * 0.18, lo.len * 0.18, y + 0.016, y + 0.036, shade(iron, 1.25), 0, 0.0036);
      }
    });
  }

  // arched iron doorway on the chamfered corner
  const cmu = u1 - ch / 2, cmv = v1 - ch / 2, d = Math.SQRT1_2;
  f.face(s, cmu, cmv, d, d, -0.045, 0.045, Y0, Y0 + 0.078, iron, 0, 0.024);
  f.face(s, cmu, cmv, d, d, -0.03, 0.03, Y0 + 0.078, Y0 + 0.097, iron, 0, 0.024);

  // whitewashed attic, set back behind the top stone lip
  const atticIn = outline(0.012, -0.04);
  const atticTop = wallTop + 0.07;
  strip(f, s, atticIn, wallPts, wallTop - 0.001, shade(lip, 0.94));
  walls(f, s, atticIn, wallTop - 0.001, atticTop, atticCol);
  cap(f, s, atticIn, (u0 + u1) / 2, (v0 + v1) / 2, atticTop, c.col('#cdbb98'));
  for (let i = 1; i < atticIn.length; i += 3) {
    const n = segNormal(atticIn[i], atticIn[(i + 1) % atticIn.length]);
    if (n.len < 0.035 || n.len > 0.2) continue;
    pane(c, n.mu, n.mv, n.nu, n.nv, -0.012, 0.012, wallTop + 0.018, wallTop + 0.046, i * 17 + 300);
  }

  // roof terrace: a rippling raised deck, two deep light courts, helmeted stair exits and clusters of chimneys
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, ru = (u1 - u0) / 2, rv = (v1 - v0) / 2;
  const k = Math.min(ru, rv);
  const terrace: P2[] = [];
  const squircle = (x: number): number => Math.sign(x) * Math.abs(x) ** 0.55;
  const spread = Math.max(0.76, 1 - 0.17 / k);
  const cornerLimit = ru + rv - ch - 0.09; // stay behind the chamfered street corner
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const wave = spread * (1 + 0.04 * Math.sin(a * 7));
    let du = squircle(Math.cos(a)) * ru * wave, dv = squircle(Math.sin(a)) * rv * wave;
    const over = du > 0 && dv > 0 ? Math.max(1, (du + dv) / cornerLimit) : 1;
    du /= over;
    dv /= over;
    terrace.push([cu + du, cv + dv]);
  }
  const deckY = atticTop + 0.024;
  walls(f, s, terrace, atticTop, deckY, atticCol);
  cap(f, s, terrace, cu, cv, deckY, c.col('#b4835f'));
  const glow = c.lit > 0;
  const court = (x: number, z: number, r: number, inner: string): void => {
    f.cyl(s, cu + x * ru, deckY, cv + z * rv, r, 0.022, atticCol, 12, r, c.col(inner));
    // at night the flats facing the court light the well from inside
    f.cyl(glow ? c.e : s, cu + x * ru, deckY, cv + z * rv, r * 0.7, 0.027, c.col('#43372f'), 10, r * 0.7, undefined, glow ? 0.26 : 0);
  };
  court(-0.3, 0.02, k * 0.25, '#c98f5a');
  court(0.3, -0.18, k * 0.2, '#7f9bb0');
  const g = Math.min(2.6, Math.max(1.2, k / 0.34));
  const gy = 1 + (g - 1) * 0.6;
  for (const [x, z] of [[-0.68, 0.14], [0.32, 0.4], [-0.16, -0.46]] as P2[]) {
    const x0 = cu + x * ru, z0 = cv + z * rv;
    f.cyl(s, x0, deckY, z0, 0.044 * g, 0.075 * gy, atticCol, 8, 0.024 * g);
    // the twisted neck of each stair exit is floodlit
    f.cyl(glow ? c.e : s, x0, deckY + 0.075 * gy, z0, 0.031 * g, 0.026 * gy, atticCol, 8, 0.02 * g, undefined, glow ? 0.42 : 0);
    f.dome(s, x0, deckY + 0.101 * gy, z0, 0.021 * g, c.col('#fbf8ee'), 8, 3, 1.6);
  }
  const stacks: P2[] = [[-0.6, 0.56], [0.0, 0.6], [0.62, 0.08], [-0.58, -0.52], [0.18, -0.62], [0.56, -0.54], [-0.02, 0.28], [0.62, 0.38]];
  stacks.forEach(([x, z], i) => {
    const x0 = cu + x * ru, z0 = cv + z * rv;
    const body = i % 2 ? c.col('#8d7352') : c.col('#f0e8d2');
    const n = i % 3 === 0 ? 3 : 2;
    for (let j = 0; j < n; j++) {
      const du = (j - (n - 1) / 2) * 0.034 * g;
      const h = (0.052 + c.rnd(i * 3 + j + 40) * 0.038) * gy;
      f.cyl(s, x0 + du, deckY, z0, 0.014 * g, h, body, 6, 0.01 * g);
      f.cyl(s, x0 + du, deckY + h, z0, 0.018 * g, 0.018 * gy, body, 6, 0.013 * g);
      f.cyl(s, x0 + du, deckY + h + 0.018 * gy, z0, 0.013 * g, 0.026 * gy, shade(body, 0.7), 6, 0);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Habitat 67, Montreal: stacked, staggered concrete boxes with roof gardens                   */
/* ------------------------------------------------------------------------------------------ */
function buildHabitat(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const concrete = c.col('#cdc3ae');
  const top = c.col('#bdb3a0');
  const green = c.col('#5f8f45');
  const frame = c.col('#6d675c');
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, c.col('#d2c2a2'));

  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = hv - 0.05;
  const nx = Math.max(3, Math.min(9, Math.round((u1 - u0) / 0.22)));
  const nz = Math.max(3, Math.min(6, Math.round((v1 - v0) / 0.28)));
  const cw = (u1 - u0) / nx, cd = (v1 - v0) / nz;
  const mh = 0.094;
  // three stepped peaks, climbing away from the street
  const height = (i: number, j: number): number => {
    const back = 1 - j / (nz - 1);
    const peak = i % 3 === 1 ? 2 : i % 3 === 2 ? 0 : 1;
    return Math.max(1, Math.min(8, 1 + Math.round(back * 4) + peak + (c.rnd(i * 11 + j) < 0.3 ? 1 : 0)));
  };
  const hollow = (i: number, j: number, k: number, h: number): boolean => k >= 1 && k < h - 1 && (i * 3 + j * 2 + k) % 4 === 0;

  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const h = height(i, j);
      const mu = u0 + (i + 0.5) * cw, mv = v0 + (j + 0.5) * cd;
      for (let k = 0; k < h; k++) {
        if (hollow(i, j, k, h)) continue;
        const odd = (i + j + k) % 2 === 1;
        const dir = (k >> 1) % 2 ? 1 : -1;
        const su = cw * (odd ? 0.94 : 0.74), sv = cd * (odd ? 0.68 : 0.92);
        const bu = mu + (odd ? 0 : dir * cw * 0.12), bv = mv + (odd ? dir * cd * 0.14 : 0);
        const y = Y0 + k * mh;
        f.box(s, bu, y, bv, su, mh, sv, concrete, { top });
        const key = i * 97 + j * 13 + k * 3;
        const w0 = y + 0.024, w1 = y + 0.07;
        pane(c, bu, bv + sv / 2, 0, 1, -su * 0.3, su * 0.22, w0, w1, key);
        pane(c, bu + su / 2, bv, 1, 0, -sv * 0.26, sv * 0.18, w0, w1, key + 1);
        pane(c, bu, bv - sv / 2, 0, -1, -su * 0.24, su * 0.24, w0, w1, key + 2);
        pane(c, bu - su / 2, bv, -1, 0, -sv * 0.2, sv * 0.2, w0, w1, key + 3);
        detail(f, () => {
          f.face(s, bu, bv + sv / 2, 0, 1, -su * 0.05, -su * 0.025, w0, w1, frame, 0, 0.006);
          f.face(s, bu + su / 2, bv, 1, 0, -sv * 0.05, -sv * 0.025, w0, w1, frame, 0, 0.006);
          f.face(s, bu, bv + sv / 2, 0, 1, -su * 0.33, su * 0.25, w0 - 0.008, w0 - 0.002, shade(concrete, 1.08), 0, 0.003);
        });
        const open = k === h - 1 || hollow(i, j, k + 1, h);
        const ty = y + mh;
        if (open) {
          // the roof of one home is the garden of another
          f.rbox(s, bu - su * 0.34, bv - sv * 0.32, bu + su * 0.06, bv + sv * 0.3, ty, 0.012, shade(green, 0.85), { top: green });
          detail(f, () => {
            parapet(f, bu - su / 2, bv - sv / 2, bu + su / 2, bv + sv / 2, ty, 0.02, 0.007, shade(concrete, 1.06));
            f.dome(s, bu - su * 0.18, ty + 0.01, bv - sv * 0.12, 0.022, shade(green, 0.9), 6, 2, 1.1);
          });
        } else if (!odd && -dir < 0) {
          f.rbox(s, bu - su * 0.36, bv + sv / 2 - 0.032, bu + su * 0.36, bv + sv / 2 - 0.006, ty, 0.014, shade(green, 0.85), { top: green });
        }
      }
    }
  }
  // lift towers poking above the stacks
  for (const [i, h] of [[1, 8], [nx - 1, 6]] as [number, number][]) {
    const u = u0 + i * cw, v = v0 + cd;
    const th = Math.min(h, 8) * mh + 0.06;
    f.box(s, u, Y0, v, 0.052, th, 0.052, shade(concrete, 0.86), { top });
    f.box(s, u, Y0 + th, v, 0.07, 0.022, 0.07, shade(concrete, 1.05), { top });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Marina City, Chicago: twin "corncob" towers, open car decks below, scalloped balconies above */
/* ------------------------------------------------------------------------------------------ */
function buildMarinaCity(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const concrete = c.col('#ded7c6');
  const deck = c.col('#c7bfac');
  const shadow = c.col('#5d574f');
  const cars: RGB[] = ['#c0453a', '#3d6fa8', '#e8e4da', '#3d4a45', '#d8a531'].map((h) => c.col(h));
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, c.col('#d2c2a2'));

  const R = Math.min(Math.min(hu, hv) * 0.43, 0.34);
  const tall = 1 + (R - 0.215) * 1.6;
  const du = hu - R - 0.055, dv = hv - R - 0.055;
  const petals = 16; // sixteen balconies to a floor
  const step = (Math.PI * 2) / petals;

  // low riverside base in front of and behind the towers
  f.rbox(s, -hu * 0.8, hv * 0.62, -hu * 0.08, hv * 0.88, Y0, 0.062, c.col('#b9b2a2'), { top: c.col('#8f897c') });
  for (let i = 0; i < 4; i++) pane(c, -hu * 0.8 + (i + 0.5) * hu * 0.18, hv * 0.88, 0, 1, -hu * 0.06, hu * 0.06, Y0 + 0.014, Y0 + 0.046, 800 + i);
  f.rbox(s, hu * 0.08, -hv * 0.88, hu * 0.8, -hv * 0.62, Y0, 0.05, c.col('#b9b2a2'), { top: c.col('#8f897c') });
  if (Math.min(hu, hv) > 0.7 && !c.boarded) {
    for (let i = 0; i < 6; i++) {
      const t = -0.72 + i * 0.29;
      f.tree(t * hu, hv * 0.42, 0.5, c.rnd(i + 30), false, Y0);
      f.tree(t * hu, -hv * 0.42, 0.5, c.rnd(i + 36), false, Y0);
    }
  }

  ([[-du, -dv * 0.18], [du, dv * 0.18]] as P2[]).forEach(([cu, cv], t) => {
    const petal: P2[] = [];
    for (let i = 0; i < petals; i++) {
      const a = i * step;
      for (const [fa, fr] of [[0, 0.83], [0.24, 0.99], [0.76, 0.99]] as P2[]) {
        petal.push([cu + Math.cos(a + fa * step) * R * fr, cv + Math.sin(a + fa * step) * R * fr]);
      }
    }
    // spiral car decks: open slabs round a dark core, parked noses showing
    const pPitch = 0.048 * tall;
    const decks = 6;
    f.cyl(s, cu, Y0, cv, R * 0.82, decks * pPitch - 0.004, shadow, 14);
    // the garage floors stay lit all night: a dim band round the core under every deck
    const garage: P2[] = [];
    for (let i = 0; i < 14; i++) garage.push([cu + Math.cos((i / 14) * Math.PI * 2) * R * 0.84, cv + Math.sin((i / 14) * Math.PI * 2) * R * 0.84]);
    if (c.lit > 0) {
      for (let k = 0; k < decks; k++) {
        const y = Y0 + k * pPitch;
        for (let i = 0; i < garage.length; i++) {
          const a = garage[i], b = garage[(i + 1) % garage.length];
          // low in the gap: the deck above hides the upper half from the camera
          f.quad(c.e, [b[0], y + 0.002, b[1]], [a[0], y + 0.002, a[1]], [a[0], y + 0.02, a[1]], [b[0], y + 0.02, b[1]], c.col('#80745f'), 0.38);
        }
      }
    }
    for (let k = 0; k < decks; k++) {
      const y = Y0 + k * pPitch;
      f.cyl(s, cu, y + pPitch - 0.013, cv, R * 0.97, 0.013, concrete, 18, R * 0.97, deck);
      detail(f, () => {
        for (let i = 0; i < 6; i++) {
          if (c.boarded || c.rnd(t * 200 + k * 7 + i) < 0.35) continue;
          const a = (i / 6) * Math.PI * 2 + k * 0.55;
          f.box(s, cu + Math.cos(a) * R * 0.87, y, cv + Math.sin(a) * R * 0.87, 0.032, 0.018, 0.032, cars[(i + k + t) % cars.length]);
        }
      });
    }
    const base = Y0 + decks * pPitch;
    const gap = 0.036;
    f.cyl(s, cu, base, cv, R * 0.42, gap, shadow, 10);
    const aY = base + gap;
    const pitch = 0.074 * tall;
    const floors = 9;
    const coreR = R * 0.8;
    f.cyl(s, cu, aY, cv, coreR, floors * pitch, c.col('#8c8578'), petals, coreR, concrete);
    const apothem = coreR * Math.cos(step / 2);
    const half = coreR * Math.sin(step / 2) * 0.82;
    for (let k = 0; k <= floors; k++) {
      const y = aY + k * pitch;
      walls(f, s, petal, y, y + 0.027, concrete);
      cap(f, s, petal, cu, cv, y + 0.027, k === floors ? deck : shade(concrete, 0.92));
      if (k === floors) break;
      for (let i = 0; i < petals; i++) {
        const a = (i + 0.5) * step;
        const nu = Math.cos(a), nv = Math.sin(a);
        pane(c, cu + nu * apothem, cv + nv * apothem, nu, nv, -half, half, y + 0.029, y + pitch - 0.006, t * 500 + k * 13 + i);
        // balcony lamps on the scalloped fronts, which the camera sees better than the recessed windows
        if (c.lit > 0 && c.rnd(t * 900 + k * 17 + i) < 0.28) {
          f.face(c.e, cu + nu * R * 0.981, cv + nv * R * 0.981, nu, nv, -R * 0.07, R * 0.07, y + 0.007, y + 0.02, c.col('#f0d7a4'), 0.62, 0.0025);
        }
      }
      if (k % 2 === 0) {
        detail(f, () => {
          for (let i = 0; i < petals; i += 2) {
            const a = (i + 0.5) * step;
            const nu = Math.cos(a), nv = Math.sin(a);
            f.face(m, cu + nu * R * 0.965, cv + nv * R * 0.965, nu, nv, -half, half, y + 0.027, y + 0.04, c.col('#7c776e'), 0, 0.002);
          }
        });
      }
    }
    // the lift core carries on above the roof
    const roofY = aY + floors * pitch + 0.027;
    f.cyl(s, cu, roofY, cv, R * 0.36, 0.085, concrete, 12, R * 0.36, deck);
    f.cyl(s, cu, roofY + 0.085, cv, R * 0.2, 0.03, shade(concrete, 0.86), 10, R * 0.2);
    if (c.lit > 0) {
      // floodlit crown and an aircraft beacon on the mast
      f.cyl(c.e, cu, roofY + 0.056, cv, R * 0.385, 0.017, concrete, 12, R * 0.385, concrete, 0.45);
      f.cyl(c.e, cu, roofY + 0.115 + (t === 0 ? 0.11 : 0.06), cv, 0.008, 0.014, rgb('#ff4a3c'), 5, 0.006, rgb('#ff4a3c'), 0.92);
    }
    // the masts are part of the skyline, so they stay at far zoom
    f.cyl(m, cu, roofY + 0.115, cv, 0.005, t === 0 ? 0.11 : 0.06, c.col('#8b9096'), 5, 0.003);
    detail(f, () => {
      f.box(s, cu + R * 0.55, roofY, cv, 0.04, 0.026, 0.05, c.col('#9a968c'));
    });
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Amsterdam canal houses: narrow brick fronts, each with its own gable and hoist beam         */
/* ------------------------------------------------------------------------------------------ */
/** Flat ornamental gable standing on the front wall; profile runs right foot -> top -> left foot. */
function gableSlab(f: Frame, um: number, vb: number, vf: number, y: number, prof: P2[], wall: RGB, coping: RGB): void {
  const s = f.b.s;
  for (let i = 0; i + 1 < prof.length; i++) {
    const [au, ay] = prof[i], [bu, by] = prof[i + 1];
    f.tri(s, [um, y, vf], [um + au, y + ay, vf], [um + bu, y + by, vf], wall);
    f.tri(s, [um, y, vb], [um + bu, y + by, vb], [um + au, y + ay, vb], wall);
    f.quad(s, [um + au, y + ay, vf], [um + au, y + ay, vb], [um + bu, y + by, vb], [um + bu, y + by, vf], coping);
  }
}

function canalHouse(c: Ctx, ua: number, ub: number, v0: number, v1: number, idx: number, kind: number, ends: [boolean, boolean]): void {
  const { f, s } = c;
  const bricks = ['#8c3a2a', '#5a2c24', '#a4533a', '#3d2f2d', '#7a3226', '#d8ccb0'];
  const wall = c.col(bricks[idx % bricks.length]);
  const white = c.col('#f2ede0');
  const roofCol = c.col(idx % 2 ? '#4c6c88' : '#a85a40');
  const door = c.col(['#1f4536', '#26303f', '#4a2320'][idx % 3]);
  const um = (ua + ub) / 2, w = ub - ua;
  const fh = 0.092;
  const floors = c.rnd(idx * 5 + 1) < 0.45 ? 4 : 3;
  const stoop = 0.032;
  const topY = Y0 + stoop + floors * fh + 0.012;
  f.rbox(s, ua, v0, ub, v1, Y0, topY - Y0, wall, { top: shade(roofCol, 0.8) });
  f.face(s, um, v1, 0, 1, -w / 2 + 0.002, w / 2 - 0.002, Y0, Y0 + stoop, c.col('#6e6862'), 0, 0.0028);

  const bays = w >= 0.2 ? 3 : 2;
  const bw = (w - 0.02) / bays;
  const doorBay = idx % 2 ? bays - 1 : 0;
  for (let k = 0; k < floors; k++) {
    const y = Y0 + stoop + k * fh + 0.016;
    const wh = 0.062 - k * 0.006; // windows shrink towards the top
    for (let b = 0; b < bays; b++) {
      const t = -w / 2 + 0.01 + (b + 0.5) * bw;
      const hw = bw * 0.33;
      if (k === 0 && b === doorBay) continue;
      f.face(s, um, v1, 0, 1, t - hw - 0.005, t + hw + 0.005, y - 0.006, y + wh + 0.006, white, 0, 0.0025);
      pane(c, um, v1, 0, 1, t - hw, t + hw, y, y + wh, idx * 41 + k * 7 + b);
      detail(f, () => {
        f.face(s, um, v1, 0, 1, t - 0.0018, t + 0.0018, y, y + wh, white, 0, 0.006);
        f.face(s, um, v1, 0, 1, t - hw, t + hw, y + wh * 0.62, y + wh * 0.62 + 0.0035, white, 0, 0.0072);
      });
    }
  }
  // door with fanlight, up a stoop of stone steps
  const dt = -w / 2 + 0.01 + (doorBay + 0.5) * bw;
  const dw = bw * 0.34;
  const dy = Y0 + stoop;
  f.face(s, um, v1, 0, 1, dt - dw - 0.006, dt + dw + 0.006, dy, dy + 0.082, white, 0, 0.0025);
  f.face(s, um, v1, 0, 1, dt - dw, dt + dw, dy, dy + 0.058, c.boarded ? c.wc(BOARD) : door, 0, 0.0045);
  pane(c, um, v1, 0, 1, dt - dw, dt + dw, dy + 0.061, dy + 0.076, idx * 41 + 99);
  for (let i = 0; i < 3; i++) {
    f.rbox(s, um + dt - dw, v1 + 0.003, um + dt + dw, v1 + 0.044 - i * 0.012, Y0 + i * (stoop / 3), stoop / 3, c.col('#bdb6a8'));
  }
  detail(f, () => {
    f.rbox(c.m, um + dt + dw + 0.002, v1 + 0.036, um + dt + dw + 0.006, v1 + 0.042, Y0, 0.058, c.col('#2b2a28'));
    f.face(s, um, v1, 0, 1, -w / 2 + 0.002, w / 2 - 0.002, topY - 0.012, topY - 0.003, white, 0, 0.0055);
  });
  windowRows(f, ua, v0, ub, v1, 2, [Y0 + 0.05, Y0 + 0.05 + fh, Y0 + 0.05 + 2 * fh], c.seed + idx, { bays: 2, lit: c.lit, winH: 0.05, col: c.boarded ? c.wc(BOARD) : undefined });
  const sideYs = [Y0 + 0.05 + fh, Y0 + 0.05 + 2 * fh];
  if (ends[0]) windowRows(f, ua, v0, ub, v1, 3, sideYs, c.seed + idx + 3, { bays: 3, lit: c.lit, winH: 0.046, col: c.boarded ? c.wc(BOARD) : undefined });
  if (ends[1]) windowRows(f, ua, v0, ub, v1, 1, sideYs, c.seed + idx + 5, { bays: 3, lit: c.lit, winH: 0.046, col: c.boarded ? c.wc(BOARD) : undefined });
  // the end walls of the block: stone string courses and the iron wall anchors that hold the floor beams
  detail(f, () => {
    const iron = c.col('#1f1e1d');
    for (const end of [0, 1]) {
      if (!ends[end]) continue;
      const out = end === 0 ? -1 : 1;
      const x = end === 0 ? ua : ub;
      const uA = Math.min(x - out * 0.002, x + out * 0.006), uB = Math.max(x - out * 0.002, x + out * 0.006);
      for (let k = 1; k < 3; k++) {
        const y = Y0 + 0.05 + k * fh - 0.024;
        f.rbox(s, uA, v0 + 0.012, uB, v1 - 0.012, y, 0.007, white);
        for (const t of [1 / 3, 2 / 3]) {
          const av = v0 + (v1 - v0) * t;
          f.rbox(s, uA, av - 0.0025, uB - (out > 0 ? 0.001 : 0), av + 0.0025, y + 0.02, 0.03, iron);
        }
      }
    }
  });

  // steep roof running back from the street, hidden behind the gable
  const rh = 0.085;
  const rv1 = v1 - 0.018;
  const x0 = ua + 0.004, x1 = ub - 0.004;
  f.quad(s, [x0, topY, v0], [x0, topY, rv1], [um, topY + rh, rv1], [um, topY + rh, v0], shade(roofCol, 0.9));
  f.quad(s, [x1, topY, rv1], [x1, topY, v0], [um, topY + rh, v0], [um, topY + rh, rv1], roofCol);
  f.tri(s, [x1, topY, v0], [x0, topY, v0], [um, topY + rh, v0], shade(wall, 0.9));

  const hw = w / 2 - 0.003;
  const vb = v1 - 0.022, vf = v1 + 0.003;
  let peak: number;
  if (kind === 0) {
    // step gable
    peak = steppedGable(f, ua + 0.003, ub - 0.003, v1, topY, 0.105, wall, white, 4) - 0.03;
  } else if (kind === 1) {
    // neck gable: tall narrow neck, white scroll shoulders, little pediment
    const nw = hw * 0.48;
    gableSlab(f, um, vb, vf, topY, [[nw, 0], [nw, 0.11], [0, 0.145], [-nw, 0.11], [-nw, 0]], wall, white);
    for (const sg of [-1, 1]) {
      gableSlab(f, um + sg * (nw + (hw - nw) / 2), v1 - 0.014, v1 + 0.0005, topY, sg > 0
        ? [[(hw - nw) / 2, 0], [(hw - nw) / 2, 0.008], [-(hw - nw) / 2, 0.062], [-(hw - nw) / 2, 0]]
        : [[(hw - nw) / 2, 0], [(hw - nw) / 2, 0.062], [-(hw - nw) / 2, 0.008], [-(hw - nw) / 2, 0]], white, white);
    }
    peak = topY + 0.145;
  } else if (kind === 2) {
    // bell gable
    const prof: P2[] = [[hw, 0], [hw * 0.66, 0.022], [hw * 0.5, 0.05], [hw * 0.47, 0.092], [hw * 0.28, 0.12], [0, 0.132]];
    for (let i = prof.length - 2; i >= 0; i--) prof.push([-prof[i][0], prof[i][1]]);
    gableSlab(f, um, vb, vf, topY, prof, wall, white);
    peak = topY + 0.132;
  } else if (kind === 3) {
    // spout gable
    gableSlab(f, um, vb, vf, topY, [[hw, 0], [0.022, 0.108], [0.022, 0.138], [-0.022, 0.138], [-0.022, 0.108], [-hw, 0]], wall, white);
    peak = topY + 0.138;
  } else {
    // cornice front: a straight white crown
    f.rbox(s, ua + 0.003, v1 - 0.022, ub - 0.003, v1 + 0.006, topY, 0.062, wall);
    f.rbox(s, ua + 0.001, v1 - 0.028, ub - 0.001, v1 + 0.02, topY + 0.062, 0.022, white);
    peak = topY + 0.075;
  }
  if (kind !== 4 && kind !== 0) pane(c, um, vf, 0, 1, -0.018, 0.018, topY + 0.028, topY + 0.07, idx * 41 + 77);
  if (kind === 0) pane(c, um, v1 + 0.004, 0, 1, -0.018, 0.018, topY + 0.012, topY + 0.046, idx * 41 + 77);
  detail(f, () => {
    // hoist beam with its hook: furniture goes in through the windows
    const hy = kind === 4 ? topY + 0.03 : peak - 0.04;
    f.rbox(s, um - 0.005, v1 - 0.006, um + 0.005, v1 + 0.048, hy, 0.01, c.col('#3a2c22'));
    f.rbox(c.m, um - 0.0025, v1 + 0.04, um + 0.0025, v1 + 0.045, hy - 0.018, 0.018, c.col('#2b2a28'));
  });
}

/** Walled gardens behind the row. */
function backGardens(c: Ctx, u0: number, u1: number, n: number, v0: number, v1: number): void {
  const { f, s } = c;
  if (v1 - v0 < 0.1) return;
  const w = (u1 - u0) / n;
  lawn(f, u0, v0, u1, v1, c.col('#6d9a48'), Y0);
  for (let i = 0; i <= n; i++) {
    const u = Math.max(u0 + 0.006, Math.min(u1 - 0.006, u0 + i * w));
    f.rbox(s, u - 0.006, v0, u + 0.006, v1 - 0.004, Y0 + 0.008, 0.05, c.col('#8a5240'));
  }
  if (c.boarded) return;
  for (let i = 0; i < n; i += 2) f.tree(u0 + (i + 0.5) * w, v0 + 0.1, 0.34, c.rnd(i + 20), false, Y0);
  detail(f, () => {
    for (let i = 1; i < n; i += 2) f.rbox(s, u0 + (i + 0.2) * w, v0 + 0.03, u0 + (i + 0.8) * w, v0 + 0.11, Y0 + 0.008, 0.062, c.col('#4f6458'), { top: c.col('#3c4348') });
  });
}

function buildAmsterdam(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  pad(f, -hu + 0.012, -hv + 0.012, hu - 0.012, hv - 0.012, c.col('#b4a089'));
  const u0 = -hu + 0.045, u1 = hu - 0.045;
  const n = Math.max(3, Math.round((u1 - u0) / 0.22));
  const w = (u1 - u0) / n;
  const depth = Math.min(2 * hv - 0.24, 0.46);
  const rows = 2 * hv >= 1.6 ? 2 : 1;
  const gardenBack = rows === 1 ? -hv + 0.04 : -hv + 0.07 + depth + 0.05;
  backGardens(c, u0, u1, n, gardenBack, hv - 0.13 - depth - 0.02);
  const start = Math.floor(c.rnd(2) * 5);
  for (let row = 0; row < rows; row++) {
    const v1 = row === 0 ? hv - 0.13 : -hv + 0.07 + depth;
    for (let i = 0; i < n; i++) {
      const idx = row * 20 + i;
      canalHouse(c, u0 + i * w, u0 + (i + 1) * w, v1 - depth, v1, idx + Math.floor(c.rnd(3) * 6), (start + i + row * 2) % 5, [i === 0, i === n - 1]);
    }
  }
  // brick quay: red posts, bicycles, elms
  f.rbox(s, -hu + 0.02, hv - 0.05, hu - 0.02, hv - 0.018, Y0, 0.006, c.col('#7d5348'));
  detail(f, () => {
    for (let u = u0 + w * 0.5; u < u1; u += w) f.cyl(s, u, Y0 + 0.006, hv - 0.034, 0.006, 0.036, c.col('#5e2a24'), 6, 0.005);
    if (c.boarded) return;
    for (let i = 0; i < n - 1; i += 2) {
      const u = u0 + (i + 1) * w;
      for (const d of [-0.02, 0.02]) f.rbox(c.m, u + d - 0.012, hv - 0.075, u + d + 0.012, hv - 0.07, Y0 + 0.004, 0.026, c.col('#26282b'));
      f.rbox(c.m, u - 0.025, hv - 0.0738, u + 0.025, hv - 0.0712, Y0 + 0.032, 0.005, c.col('#2f5d45'));
    }
  });
  if (!c.boarded) f.tree(-hu + 0.1, hv - 0.09, 0.32, c.rnd(4), false, Y0);
}

/* ------------------------------------------------------------------------------------------ */
/* Singapore Peranakan shophouses: pastel fronts, shuttered windows, tiles, five-foot way      */
/* ------------------------------------------------------------------------------------------ */
function shophouse(c: Ctx, ua: number, ub: number, v0: number, v1: number, idx: number, ends: [boolean, boolean]): void {
  const { f, s } = c;
  const walls_ = ['#86cdbb', '#f2a3b3', '#f6d977', '#82b7e0', '#c5aee2', '#f6b284', '#b4d886'];
  const shutters = ['#2c7561', '#a23f58', '#3f7a52', '#2d5a8a', '#6d4286', '#a4542e', '#45713a'];
  const wall = c.col(walls_[idx % walls_.length]);
  const accent = c.col(shutters[idx % shutters.length]);
  const white = c.col('#f6f1e4');
  const tileA = c.col(['#2f8f8a', '#c8455f', '#3866a8'][idx % 3]);
  const tileB = c.col(['#e8b53c', '#4c9a5a', '#e08aa0'][idx % 3]);
  const um = (ua + ub) / 2, w = ub - ua;
  const walk = 0.085;
  const gv = v1 - walk;
  const gH = 0.13, uH = 0.128;
  const upper = c.rnd(idx * 3 + 11) < 0.3 ? 2 : 1;
  const topY = Y0 + gH + upper * uH + 0.012;

  // ground floor set back behind the covered walkway
  f.rbox(s, ua, v0, ub, gv, Y0, gH, shade(wall, 0.9));
  f.rbox(s, ua, v0, ub, v1, Y0 + gH, topY - Y0 - gH, wall, { top: shade(wall, 0.8) });
  f.rbox(s, ua + 0.002, gv + 0.002, ub - 0.002, v1 - 0.002, Y0, 0.006, c.col('#b9a58c'));

  // carved half doors (pintu pagar) in front of the dark doorway, a shuttered window each side
  f.face(s, um, gv, 0, 1, -0.034, 0.034, Y0, Y0 + 0.098, white, 0, 0.0025);
  pane(c, um, gv, 0, 1, -0.027, 0.027, Y0, Y0 + 0.091, idx * 53 + 1, 0.0045, rgb('#3b2c24'));
  for (const sg of [-1, 1]) {
    f.face(s, um + sg * 0.0136, gv, 0, 1, -0.0122, 0.0122, Y0 + 0.012, Y0 + 0.062, c.boarded ? c.wc(BOARD) : accent, 0, 0.012);
    const t = sg * (w * 0.32);
    const hw = Math.min(0.026, w * 0.12);
    f.face(s, um, gv, 0, 1, t - hw - 0.005, t + hw + 0.005, Y0 + 0.042, Y0 + 0.102, white, 0, 0.0025);
    pane(c, um, gv, 0, 1, t - hw, t + hw, Y0 + 0.048, Y0 + 0.096, idx * 53 + 3 + sg);
    detail(f, () => {
      // glazed tile dado under each window
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 2; j++) {
          const x = t - hw - 0.004 + i * ((hw * 2 + 0.008) / 4);
          f.face(s, um, gv, 0, 1, x, x + (hw * 2 + 0.008) / 4 - 0.0015, Y0 + 0.01 + j * 0.014, Y0 + 0.022 + j * 0.014, (i + j) % 2 ? tileA : tileB, 0, 0.0036);
        }
      }
      f.face(s, um, gv, 0, 1, t - 0.0015, t + 0.0015, Y0 + 0.048, Y0 + 0.096, accent, 0, 0.0062);
    });
  }

  // upper floor: three tall windows with fanlights and open louvred shutters, white stucco between
  const bw = (w - 0.034) / 3;
  for (let k = 0; k < upper; k++) {
    const y = Y0 + gH + k * uH + 0.034;
    for (let b = 0; b < 3; b++) {
      const t = -w / 2 + 0.017 + (b + 0.5) * bw;
      const hw = bw * 0.22;
      f.face(s, um, v1, 0, 1, t - bw * 0.46, t + bw * 0.46, y - 0.005, y + 0.07, white, 0, 0.0025);
      pane(c, um, v1, 0, 1, t - hw, t + hw, y, y + 0.064, idx * 53 + 20 + k * 3 + b);
      f.face(s, um, v1, 0, 1, t - bw * 0.43, t - hw - 0.001, y, y + 0.064, accent, 0, 0.0055);
      f.face(s, um, v1, 0, 1, t + hw + 0.001, t + bw * 0.43, y, y + 0.064, accent, 0, 0.0055);
      f.tri(s, [um + t - bw * 0.4, y + 0.07, v1 + 0.0042], [um + t + bw * 0.4, y + 0.07, v1 + 0.0042], [um + t, y + 0.089, v1 + 0.0042], white);
      detail(f, () => {
        for (let i = 1; i < 4; i++) {
          const ly = y + i * 0.016;
          f.face(s, um, v1, 0, 1, t - bw * 0.42, t - hw - 0.002, ly, ly + 0.0025, white, 0, 0.007);
          f.face(s, um, v1, 0, 1, t + hw + 0.002, t + bw * 0.42, ly, ly + 0.0025, white, 0, 0.007);
        }
        f.face(s, um, v1, 0, 1, t - hw * 0.7, t + hw * 0.7, y - 0.022, y - 0.01, b % 2 ? tileB : tileA, 0, 0.004);
      });
    }
  }
  // stucco mouldings and pilasters
  f.rbox(s, ua + 0.002, v1 - 0.004, ub - 0.002, v1 + 0.012, Y0 + gH, 0.014, white);
  // its top sits just under the wall's own top face so the two never share a plane
  f.rbox(s, ua + 0.002, v1 - 0.004, ub - 0.002, v1 + 0.016, topY - 0.021, 0.018, white);
  for (const t of [-w / 2 + 0.008, w / 2 - 0.008]) {
    f.face(s, um, v1, 0, 1, t - 0.0062, t + 0.0062, Y0 + gH + 0.014, topY - 0.018, white, 0, 0.0036);
  }

  // clay-tile roof along the street, split by white fire walls
  const rh = 0.082;
  const tiles = c.col(idx % 3 === 0 ? '#a9492f' : '#bf6a47');
  f.prismU(s, ua + 0.007, ub - 0.007, v0 - 0.008, v1 + 0.012, topY, rh, tiles, shade(wall, 0.9));
  detail(f, () => {
    const vm = (v0 + v1) / 2 + 0.002;
    for (let i = 1; i < 5; i++) {
      const u = ua + 0.007 + (i * (w - 0.014)) / 5;
      f.quad(s, [u - 0.0025, topY + 0.0025, v1 + 0.012], [u + 0.0025, topY + 0.0025, v1 + 0.012], [u + 0.0025, topY + rh + 0.0025, vm], [u - 0.0025, topY + rh + 0.0025, vm], shade(tiles, 0.76));
    }
  });

  windowRows(f, ua, v0, ub, v1, 2, [Y0 + 0.05, Y0 + gH + 0.04], c.seed + idx, { bays: 2, lit: c.lit, winH: 0.05, col: c.boarded ? c.wc(BOARD) : undefined });
  const side = [Y0 + gH + 0.04];
  if (ends[0]) windowRows(f, ua, v0, ub, gv, 3, side, c.seed + idx + 3, { bays: 3, lit: c.lit, winH: 0.05, col: c.boarded ? c.wc(BOARD) : accent });
  if (ends[1]) windowRows(f, ua, v0, ub, gv, 1, side, c.seed + idx + 5, { bays: 3, lit: c.lit, winH: 0.05, col: c.boarded ? c.wc(BOARD) : accent });
  // the end walls of the row carry the street front round: white mouldings, a tile frieze and shuttered windows
  detail(f, () => {
    for (const end of [0, 1]) {
      if (!ends[end]) continue;
      const out = end === 0 ? -1 : 1;
      const x = end === 0 ? ua : ub;
      const uA = Math.min(x - out * 0.002, x + out * 0.006), uB = Math.max(x - out * 0.002, x + out * 0.006);
      f.rbox(s, uA, v0 + 0.004, uB, gv - 0.002, Y0 + gH, 0.012, white);
      f.rbox(s, uA, v0 + 0.004, uB, v1 - 0.006, topY - 0.021, 0.014, white);
      f.rbox(s, uA, v0 - 0.005, uB, v0 + 0.014, Y0, gH - 0.001, white);
      // face() runs along -out * v on these walls, so the offsets are mirrored for the +u end
      const vm = (v0 + gv) / 2, d = gv - v0;
      const n = Math.max(4, Math.floor((d - 0.04) / 0.022));
      const step = (d - 0.04) / n;
      for (let i = 0; i < n; i++) {
        const t = -(d - 0.04) / 2 + i * step;
        f.face(s, x, vm, out, 0, t, t + step - 0.002, Y0 + gH - 0.02, Y0 + gH - 0.006, i % 2 ? tileA : tileB, 0, 0.0036);
      }
      for (const t of [-d * 0.22, d * 0.22]) {
        f.face(s, x, vm, out, 0, t - 0.029, t + 0.029, Y0 + 0.032, Y0 + 0.094, white, 0, 0.0025);
        pane(c, x, vm, out, 0, t - 0.012, t + 0.012, Y0 + 0.038, Y0 + 0.088, idx * 53 + 60 + end + (t > 0 ? 2 : 0));
        for (const sh of [-1, 1]) f.face(s, x, vm, out, 0, t + sh * 0.02 - 0.0065, t + sh * 0.02 + 0.0065, Y0 + 0.038, Y0 + 0.088, accent, 0, 0.0055);
      }
    }
  });
}

function buildPeranakan(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  pad(f, -hu + 0.012, -hv + 0.012, hu - 0.012, hv - 0.012, c.col('#d2c2a2'));
  const u0 = -hu + 0.045, u1 = hu - 0.045;
  const n = Math.max(3, Math.round((u1 - u0) / 0.235));
  const w = (u1 - u0) / n;
  const depth = Math.min(2 * hv - 0.15, 0.5);
  const rows = 2 * hv >= 1.6 ? 2 : 1;
  const first = Math.floor(c.rnd(5) * 7);
  const white = c.col('#f6f1e4');
  if (rows === 1) {
    // low kitchen wings and air wells behind each shop
    const back = hv - 0.075 - depth - 0.012;
    for (let i = 0; i < n; i++) {
      const ua = u0 + i * w + 0.012, ub = u0 + (i + 0.62) * w;
      if (back - (-hv + 0.06) < 0.08) break;
      f.rbox(s, ua, -hv + 0.06, ub, back, Y0, 0.095, c.col('#e8e0cc'));
      f.prismU(s, ua - 0.006, ub + 0.006, -hv + 0.048, back, Y0 + 0.095, 0.04, c.col('#a9593c'));
      pane(c, ub, (back - hv + 0.06) / 2, 1, 0, -0.022, 0.022, Y0 + 0.032, Y0 + 0.072, 700 + i);
      pane(c, (ua + ub) / 2, -hv + 0.06, 0, -1, -0.022, 0.022, Y0 + 0.032, Y0 + 0.072, 720 + i);
    }
  }
  if (rows === 2) backGardens(c, u0, u1, n, -hv + 0.06 + depth + 0.04, hv - 0.075 - depth - 0.02);
  for (let row = 0; row < rows; row++) {
    const v1 = row === 0 ? hv - 0.075 : -hv + 0.06 + depth;
    const v0 = v1 - depth;
    for (let i = 0; i < n; i++) shophouse(c, u0 + i * w, u0 + (i + 1) * w, v0, v1, first + i + row * 3, [i === 0, i === n - 1]);
    for (let i = 0; i <= n; i++) {
      const u = Math.max(u0 + 0.012, Math.min(u1 - 0.012, u0 + i * w));
      f.rbox(s, u - 0.012, v1 - 0.022, u + 0.012, v1, Y0, 0.13, white);
      detail(f, () => f.rbox(s, u - 0.015, v1 - 0.024, u + 0.015, v1 + 0.003, Y0 + 0.108, 0.012, c.col('#d9c79a')));
      // fire wall between neighbours, standing proud of both roofs
      const left = Math.max(0, i - 1), right = Math.min(n - 1, i);
      const h = (j: number): number => Y0 + 0.13 + (c.rnd((first + j + row * 3) * 3 + 11) < 0.3 ? 2 : 1) * 0.128 + 0.012;
      const b = u0 + i * w;
      f.prismU(s, b - 0.007, b + 0.007, v0 - 0.01, v1 + 0.014, Math.max(h(left), h(right)), 0.1, white, white);
    }
  }
  detail(f, () => {
    if (c.boarded) return;
    for (let i = 0; i < n; i++) {
      const u = u0 + (i + 0.5) * w + 0.05;
      f.cyl(s, u, Y0, hv - 0.04, 0.012, 0.022, c.col('#b4623f'), 6, 0.016);
      f.dome(s, u, Y0 + 0.02, hv - 0.04, 0.019, c.col('#4f8a3a'), 6, 2, 1.1);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Fallingwater, Pennsylvania: ochre terraces cantilevered over a waterfall, stone chimney     */
/* ------------------------------------------------------------------------------------------ */
function buildFallingwater(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const k = Math.min(1.5, 2 * Math.min(hu, hv));
  const ochre = c.col('#e4c492');
  const red = c.col('#a4412e');
  const rock = c.col('#7b7263');
  const moss = c.col('#5d7a40');
  const water = c.col('#4f9db8');
  const foam = c.col('#e6f3f4');
  const stones = ['#8f8270', '#a19377', '#7b705f', '#ab9c82'].map((h) => c.col(h));
  lawn(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, c.col('#58803c'));
  const box = (bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, top?: RGB): void =>
    f.rbox(bat, u0 * k, v0 * k, u1 * k, v1 * k, y * k, h * k, col, top ? { top } : {});

  // rock shelf, the stream running over it, the fall and the plunge pool
  box(s, -0.44, -0.46, -0.16, 0.22, Y0 / k, 0.082, rock, moss);
  box(s, -0.16, -0.46, 0.2, 0.24, Y0 / k, 0.078, shade(rock, 0.92));
  box(s, 0.2, -0.46, 0.44, 0.16, Y0 / k, 0.086, rock, moss);
  const bed = Y0 + 0.078 * k;
  f.flat(s, -0.16 * k, -0.46 * k, 0.2 * k, 0.24 * k, bed + 0.002, water);
  f.flat(s, -0.32 * k, 0.24 * k, 0.36 * k, 0.46 * k, Y0 + 0.002, water);
  // two cascades: off the shelf onto a lower ledge, then into the pool. Floodlit after dark.
  const ledge = Y0 + 0.036 * k;
  box(s, -0.13, 0.24, 0.17, 0.33, Y0 / k, 0.036, shade(rock, 0.85), shade(water, 1.2));
  const sheet = shade(water, 1.45);
  const wet = c.lit > 0;
  f.face(wet ? c.e : s, 0.02 * k, 0.24 * k, 0, 1, -0.17 * k, 0.17 * k, ledge, bed + 0.002, sheet, wet ? 0.26 : 0, 0.003);
  f.face(wet ? c.e : s, 0.02 * k, 0.33 * k, 0, 1, -0.14 * k, 0.14 * k, Y0 + 0.002, ledge - 0.002, sheet, wet ? 0.26 : 0, 0.003);
  f.flat(wet ? c.e : s, -0.14 * k, 0.335 * k, 0.18 * k, 0.375 * k, Y0 + 0.005, foam, wet ? 0.3 : 0);
  // broad uneven ropes of white water
  for (const [u, w] of [[-0.115, 0.03], [-0.03, 0.052], [0.075, 0.022], [0.135, 0.036]]) {
    f.face(wet ? c.e : s, u * k, 0.24 * k, 0, 1, (-w / 2) * k, (w / 2) * k, ledge, bed, foam, wet ? 0.36 : 0, 0.0055);
    f.face(wet ? c.e : s, (u + 0.014) * k, 0.33 * k, 0, 1, (-w * 0.4) * k, (w * 0.4) * k, Y0 + 0.006, ledge - 0.003, foam, wet ? 0.36 : 0, 0.0055);
  }
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const u = (-0.11 + i * 0.062) * k;
      f.dome(s, u + 0.012 * k, Y0, 0.368 * k, (0.016 + c.rnd(i + 60) * 0.012) * k, foam, 6, 2, 0.6);
    }
  });
  for (const [u, v, r] of [[-0.33, 0.27, 0.07], [-0.26, 0.39, 0.045], [0.35, 0.23, 0.065], [0.32, 0.38, 0.04], [-0.4, 0.41, 0.04]]) {
    f.dome(s, u * k, Y0, v * k, r * k, rock, 7, 3, 0.8);
  }

  // glass wall with red steel frames on all four sides of a room
  const room = (u0: number, v0: number, u1: number, v1: number, y: number, h: number, key: number): void => {
    box(s, u0, v0, u1, v1, y, h, c.col('#5a3a2e'));
    const faces: [number, number, number, number, number][] = [
      [(u0 + u1) / 2, v1, 0, 1, u1 - u0],
      [u1, (v0 + v1) / 2, 1, 0, v1 - v0],
      [(u0 + u1) / 2, v0, 0, -1, u1 - u0],
      [u0, (v0 + v1) / 2, -1, 0, v1 - v0],
    ];
    faces.forEach(([cu, cv, nu, nv, len], side) => {
      const bays = Math.max(2, Math.round(len / 0.085));
      const bw = (len * k) / bays;
      for (let i = 0; i < bays; i++) {
        const t = -(len * k) / 2 + (i + 0.5) * bw;
        pane(c, cu * k, cv * k, nu, nv, t - bw * 0.43, t + bw * 0.43, (y + 0.006) * k, (y + h - 0.006) * k, key + side * 20 + i);
        detail(f, () => {
          f.face(m, cu * k, cv * k, nu, nv, t + bw * 0.43, t + bw * 0.5, y * k, (y + h) * k, red, 0, 0.0058);
          f.face(m, cu * k, cv * k, nu, nv, t - bw * 0.43, t + bw * 0.43, (y + h * 0.56) * k, (y + h * 0.6) * k, red, 0, 0.007);
        });
      }
    });
  };
  // a cantilevered tray: deck slab and a deep rounded upstand
  const tray = (u0: number, v0: number, u1: number, v1: number, y: number, rail: number): void => {
    box(s, u0, v0, u1, v1, y, 0.018, ochre, shade(ochre, 0.88));
    parapet(f, u0 * k, v0 * k, u1 * k, v1 * k, (y + 0.018) * k, rail * k, 0.016 * k, ochre);
    detail(f, () => parapet(f, (u0 + 0.004) * k, (v0 + 0.004) * k, (u1 - 0.004) * k, (v1 - 0.004) * k, (y + 0.018 + rail) * k, 0.006 * k, 0.01 * k, shade(ochre, 1.1)));
    // a line of light along the lower edge of each tray, so the cantilevers still read after dark
    if (c.lit > 0) {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, hu2 = (u1 - u0) / 2 - 0.008, hv2 = (v1 - v0) / 2 - 0.008;
      for (const [cu, cv, nu, nv, half] of [[um, v1, 0, 1, hu2], [u1, vm, 1, 0, hv2], [um, v0, 0, -1, hu2], [u0, vm, -1, 0, hv2]]) {
        f.face(c.e, cu * k, cv * k, nu, nv, -half * k, half * k, (y + 0.002) * k, (y + 0.01) * k, ochre, 0.44, 0.003);
      }
    }
  };

  // stone piers under the main floor
  box(s, -0.1, -0.16, -0.05, -0.02, 0.084, 0.064, stones[0]);
  box(s, 0.12, -0.16, 0.19, -0.02, 0.084, 0.064, stones[2]);
  tray(-0.17, -0.22, 0.31, 0.27, 0.148, 0.036);
  room(-0.09, -0.3, 0.25, 0.02, 0.168, 0.098, 100);
  tray(-0.41, -0.33, 0.13, 0.14, 0.266, 0.034);
  room(-0.28, -0.35, 0.05, -0.05, 0.286, 0.085, 200);
  box(s, -0.32, -0.39, 0.21, 0.005, 0.372, 0.024, ochre, shade(ochre, 0.86));
  tray(0.14, -0.24, 0.4, 0.06, 0.252, 0.024);

  // the stone chimney that pins it all together, laid in uneven courses
  const courses = 15;
  for (let i = 0; i < courses; i++) {
    const j = i % 2 ? 0.006 : 0;
    box(s, -0.055 - j, -0.425 - j, 0.075 + j, -0.255 + j, 0.07 + i * 0.03, 0.03, stones[(i * 3 + 1) % stones.length]);
  }
  box(s, -0.066, -0.436, 0.086, -0.244, 0.52, 0.016, stones[3]);
  // a second stone wall running up the side
  for (let i = 0; i < 8; i++) {
    box(s, -0.395, -0.31 + (i % 2) * 0.006, -0.33, -0.15, 0.07 + i * 0.03, 0.03, stones[(i + 2) % stones.length]);
  }

  const trees: [number, number, number, boolean][] = [[-0.38, -0.39, 0.46, true], [0.37, -0.39, 0.5, true], [0.28, -0.4, 0.34, false], [0.4, 0.26, 0.36, false], [-0.4, 0.05, 0.32, false]];
  trees.forEach(([u, v, size, conifer], i) => f.tree(u * k, v * k, size * k, c.rnd(i + 70), conifer, Y0 + (v < 0.18 ? 0.076 * k : 0)));
}

/* ------------------------------------------------------------------------------------------ */
/* Villa Savoye, Poissy: a white box on thin posts, ribbon windows, curved roof screens        */
/* ------------------------------------------------------------------------------------------ */
function buildVillaSavoye(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const k = Math.min(1.5, 2 * Math.min(hu, hv));
  const white = c.col('#f4f2ea');
  const green = c.col('#2f5b46');
  const gravel = c.col('#cfc3a8');
  const steel = c.col('#2f3336');
  lawn(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01);

  // gravel drive looping under the house
  const drive: P2[] = [[0.31 * k, -0.34 * k], [0.31 * k, 0.12 * k]];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    drive.push([Math.cos(a) * 0.31 * k, 0.12 * k + Math.sin(a) * 0.3 * k]);
  }
  drive.push([-0.31 * k, -0.34 * k]);
  cap(f, s, drive, 0, 0, Y0 + 0.002, gravel);
  f.flat(s, -0.07 * k, 0.43 * k, 0.07 * k, 0.488 * k, Y0 + 0.002, gravel);

  const bu = 0.37 * k, bv = 0.33 * k;
  const y1 = Y0 + 0.15 * k, y2 = y1 + 0.165 * k;

  // set-back ground floor: green walls with a curved glass nose
  const r = 0.245 * k;
  const nose: P2[] = [[r, -0.22 * k]];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    nose.push([Math.cos(a) * r, 0.02 * k + Math.sin(a) * r]);
  }
  nose.push([-r, -0.22 * k]);
  walls(f, s, nose, Y0, y1, green);
  for (let i = 1; i <= 8; i++) {
    const n = segNormal(nose[i], nose[i + 1]);
    pane(c, n.mu, n.mv, n.nu, n.nv, -n.len * 0.44, n.len * 0.44, Y0 + 0.022 * k, y1 - 0.018 * k, 40 + i);
    detail(f, () => f.face(m, n.mu, n.mv, n.nu, n.nv, n.len * 0.4, n.len * 0.48, Y0, y1, white, 0, 0.0062));
  }
  pane(c, r, -0.1 * k, 1, 0, -0.06 * k, 0.06 * k, Y0 + 0.03 * k, y1 - 0.02 * k, 61);

  // pilotis on a square grid
  const pu = bu - 0.028 * k, pv = bv - 0.028 * k;
  for (let i = 0; i < 5; i++) {
    const t = -1 + i * 0.5;
    f.cyl(s, t * pu, Y0, pv, 0.011 * k, y1 - Y0, white, 8);
    f.cyl(s, t * pu, Y0, -pv, 0.011 * k, y1 - Y0, white, 8);
    if (i > 0 && i < 4) {
      f.cyl(s, pu, Y0, t * pv, 0.011 * k, y1 - Y0, white, 8);
      f.cyl(s, -pu, Y0, t * pv, 0.011 * k, y1 - Y0, white, 8);
    }
  }

  // the white box and its unbroken ribbon of windows
  f.rbox(s, -bu, -bv, bu, bv, y1, y2 - y1, white, { top: c.col('#d9d6cc') });
  const w0 = y1 + 0.062 * k, w1 = y1 + 0.116 * k;
  const faces: [number, number, number, number, number][] = [[0, bv, 0, 1, bu], [bu, 0, 1, 0, bv], [0, -bv, 0, -1, bu], [-bu, 0, -1, 0, bv]];
  faces.forEach(([cu, cv, nu, nv, half], side) => {
    const len = (half - 0.025 * k) * 2;
    const bays = Math.max(6, Math.round(len / 0.085));
    const bw = len / bays;
    f.face(s, cu, cv, nu, nv, -len / 2 - 0.004, len / 2 + 0.004, w0 - 0.006, w1 + 0.006, steel, 0, 0.0025);
    for (let i = 0; i < bays; i++) {
      const t = -len / 2 + (i + 0.5) * bw;
      pane(c, cu, cv, nu, nv, t - bw * 0.47, t + bw * 0.47, w0, w1, 100 + side * 30 + i);
      detail(f, () => f.face(m, cu, cv, nu, nv, t + bw * 0.38, t + bw * 0.47, w0, w1, white, 0, 0.0062));
    }
    detail(f, () => f.face(s, cu, cv, nu, nv, -len / 2 - 0.006, len / 2 + 0.006, w0 - 0.014, w0 - 0.008, c.col('#d6d2c6'), 0, 0.004));
  });

  // roof garden: terrace, planters, the ramp, the stair drum and the curved sun screens
  parapet(f, -bu, -bv, bu, bv, y2, 0.018 * k, 0.012 * k, white);
  f.flat(s, -bu + 0.03 * k, -0.02 * k, 0.06 * k, bv - 0.03 * k, y2 + 0.002, c.col('#c6b49a'));
  f.rbox(s, -bu + 0.04 * k, bv - 0.1 * k, -0.08 * k, bv - 0.04 * k, y2, 0.022 * k, white, { top: c.col('#55803c') });
  f.rbox(s, bu - 0.1 * k, -0.02 * k, bu - 0.04 * k, bv - 0.08 * k, y2, 0.022 * k, white, { top: c.col('#6b9b47') });
  // ramp climbing to the sun deck
  const ru0 = 0.09 * k, ru1 = 0.17 * k, rv0 = -0.1 * k, rv1 = 0.24 * k, rh = 0.062 * k;
  f.quad(s, [ru0, y2 + 0.004, rv1], [ru1, y2 + 0.004, rv1], [ru1, y2 + rh, rv0], [ru0, y2 + rh, rv0], c.col('#bdb7a8'));
  f.tri(s, [ru1, y2, rv1], [ru1, y2, rv0], [ru1, y2 + rh, rv0], white);
  f.tri(s, [ru0, y2, rv0], [ru0, y2, rv1], [ru0, y2 + rh, rv0], white);
  const screen: P2[] = [[-0.3 * k, -0.05 * k]];
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI + (i / 6) * (Math.PI / 2);
    screen.push([-0.2 * k + Math.cos(a) * 0.1 * k, -0.15 * k + Math.sin(a) * 0.1 * k]);
  }
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    screen.push([(-0.2 + t * 0.32) * k, (-0.25 + Math.sin(t * Math.PI * 2) * 0.035) * k]);
  }
  screenWall(f, s, screen, y2, 0.085 * k, 0.014 * k, white);
  f.cyl(s, 0.21 * k, y2, -0.17 * k, 0.062 * k, 0.115 * k, white, 14, 0.062 * k, c.col('#cbc7bb'));
  // the framed view cut through the screen
  f.face(s, -0.3 * k - 0.007 * k, -0.1 * k, -1, 0, -0.028 * k, 0.028 * k, y2 + 0.032 * k, y2 + 0.064 * k, steel, 0, 0.003);
  detail(f, () => {
    f.cyl(s, -0.18 * k, y2, 0.1 * k, 0.028 * k, 0.022 * k, white, 10);
    f.dome(s, -0.18 * k, y2 + 0.022 * k, 0.1 * k, 0.026 * k, c.col('#55803c'), 8, 3, 0.8);
    for (let i = 0; i < 4; i++) f.dome(s, (-0.3 + i * 0.06) * k, y2 + 0.018 * k, bv - 0.07 * k, 0.022 * k, c.col('#4f8a3a'), 6, 2, 0.9);
  });
  if (!c.boarded) {
    f.tree(-0.42 * k, -0.4 * k, 0.4 * k, c.rnd(80), false, Y0);
    f.tree(0.42 * k, -0.4 * k, 0.36 * k, c.rnd(81), false, Y0);
    f.tree(-0.42 * k, 0.4 * k, 0.3 * k, c.rnd(82), false, Y0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Kyoto machiya: grey tile roofs, wooden lattice, slotted plaster window, noren, inuyarai    */
/* ------------------------------------------------------------------------------------------ */
function buildMachiya(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const k = Math.min(1.5, 2 * Math.min(hu, hv));
  const wood = c.col('#5a3b28');
  const woodDark = c.col('#3f2a1d');
  const plaster = c.col(c.rnd(1) < 0.5 ? '#e9dfc8' : '#d8b98a');
  const tile = c.col('#647a92');
  const indigo = c.col(['#3c5fa8', '#a8392f', '#3f7a5c'][Math.floor(c.rnd(2) * 3)]);
  const bamboo = c.col('#c2a66a');
  pad(f, -hu + 0.012, -hv + 0.012, hu - 0.012, hv - 0.012, c.col('#c4b69a'));

  const u0 = -0.4 * k, u1 = 0.4 * k, v0 = -0.04 * k, v1 = 0.36 * k;
  const gTop = Y0 + 0.158 * k, top = gTop + 0.095 * k;
  const um = (u0 + u1) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, gTop - Y0, wood);
  f.rbox(s, u0, v0, u1, v1 - 0.045 * k, gTop, top - gTop, plaster);

  // deep tiled eave over the ground floor
  const ev0 = v1 - 0.047 * k, ev1 = v1 + 0.042 * k, ey0 = gTop + 0.022 * k, ey1 = gTop - 0.008 * k;
  f.quad(s, [u0 - 0.01 * k, ey1, ev1], [u1 + 0.01 * k, ey1, ev1], [u1 + 0.01 * k, ey0, ev0], [u0 - 0.01 * k, ey0, ev0], tile);
  f.face(s, um, ev1, 0, 1, -(u1 - u0) / 2 - 0.01 * k, (u1 - u0) / 2 + 0.01 * k, ey1 - 0.012 * k, ey1, woodDark);
  for (const [u, sg] of [[u0 - 0.01 * k, -1], [u1 + 0.01 * k, 1]] as [number, number][]) {
    if (sg > 0) f.tri(s, [u, ey1, ev1], [u, ey1, ev0], [u, ey0, ev0], woodDark);
    else f.tri(s, [u, ey1, ev0], [u, ey1, ev1], [u, ey0, ev0], woodDark);
  }

  // koshi lattice windows either side of the doorway
  const lattice = (a: number, b: number, key: number): void => {
    const n = Math.max(2, Math.round((b - a) / (0.07 * k)));
    const w = (b - a) / n;
    for (let i = 0; i < n; i++) pane(c, a + (i + 0.5) * w, v1, 0, 1, -w * 0.47, w * 0.47, Y0 + 0.048 * k, Y0 + 0.108 * k, key + i, 0.0035, rgb('#8c8270'));
    detail(f, () => {
      const bars = Math.round((b - a) / (0.019 * k));
      for (let i = 0; i <= bars; i++) {
        const u = a + (i * (b - a)) / bars;
        f.face(s, u, v1, 0, 1, -0.0034 * k, 0.0034 * k, Y0 + 0.044 * k, Y0 + 0.112 * k, woodDark, 0, 0.0065);
      }
      f.face(s, (a + b) / 2, v1, 0, 1, -(b - a) / 2, (b - a) / 2, Y0 + 0.088 * k, Y0 + 0.093 * k, woodDark, 0, 0.008);
    });
    // inuyarai: the curved bamboo guard at the foot of the lattice
    const y0 = Y0 + 0.044 * k;
    f.quad(s, [a, Y0 + 0.03 * k, v1 + 0.032 * k], [b, Y0 + 0.03 * k, v1 + 0.032 * k], [b, y0, v1 + 0.004], [a, y0, v1 + 0.004], bamboo);
    f.quad(s, [a, Y0, v1 + 0.044 * k], [b, Y0, v1 + 0.044 * k], [b, Y0 + 0.03 * k, v1 + 0.032 * k], [a, Y0 + 0.03 * k, v1 + 0.032 * k], shade(bamboo, 0.9));
    detail(f, () => {
      for (let u = a + 0.014 * k; u < b; u += 0.028 * k) {
        f.quad(s, [u, Y0, v1 + 0.044 * k + 0.002], [u + 0.006 * k, Y0, v1 + 0.044 * k + 0.002], [u + 0.006 * k, Y0 + 0.03 * k, v1 + 0.032 * k + 0.002], [u, Y0 + 0.03 * k, v1 + 0.032 * k + 0.002], shade(bamboo, 0.68));
      }
    });
  };
  lattice(u0 + 0.03 * k, -0.07 * k, 10);
  lattice(0.17 * k, u1 - 0.03 * k, 30);

  // doorway under a split noren curtain
  pane(c, 0.05 * k, v1, 0, 1, -0.085 * k, 0.085 * k, Y0, Y0 + 0.108 * k, 50, 0.0035, rgb('#2f2119'));
  f.face(s, 0.05 * k, v1, 0, 1, -0.098 * k, 0.098 * k, Y0 + 0.108 * k, Y0 + 0.12 * k, woodDark, 0, 0.011);
  if (!c.boarded) {
    for (let i = 0; i < 3; i++) {
      const t = (i - 1) * 0.062 * k;
      f.face(s, 0.05 * k, v1, 0, 1, t - 0.029 * k, t + 0.029 * k, Y0 + 0.058 * k, Y0 + 0.108 * k, indigo, 0, 0.016);
    }
    detail(f, () => f.face(s, 0.05 * k, v1, 0, 1, -0.015 * k, 0.015 * k, Y0 + 0.072 * k, Y0 + 0.096 * k, c.col('#efe9da'), 0, 0.0175));
  }

  // mushiko-mado: low slotted windows in the thick upper plaster
  const uv = v1 - 0.045 * k;
  for (const [i, u] of [-0.22, 0.2].entries()) {
    f.face(s, u * k, uv, 0, 1, -0.11 * k, 0.11 * k, gTop + 0.028 * k, gTop + 0.078 * k, shade(plaster, 0.8), 0, 0.0025);
    for (let j = 0; j < 6; j++) {
      const t = (-0.083 + j * 0.0332) * k;
      pane(c, u * k, uv, 0, 1, t - 0.01 * k, t + 0.01 * k, gTop + 0.034 * k, gTop + 0.072 * k, 60 + i * 8 + j, 0.0045, rgb('#3a3430'));
    }
  }

  // side and rear windows
  windowRows(f, u0, v0, u1, v1 - 0.045 * k, 1, [Y0 + 0.052 * k], c.seed, { bays: 3, lit: c.lit, winH: 0.052 * k, col: c.boarded ? c.wc(BOARD) : undefined });
  windowRows(f, u0, v0, u1, v1 - 0.045 * k, 3, [Y0 + 0.052 * k], c.seed + 3, { bays: 3, lit: c.lit, winH: 0.052 * k, col: c.boarded ? c.wc(BOARD) : undefined });
  windowRows(f, u0, v0, u1, v1, 2, [Y0 + 0.052 * k], c.seed + 5, { bays: 5, lit: c.lit, winH: 0.052 * k, col: c.boarded ? c.wc(BOARD) : undefined });

  // kawara roof with tile ribs
  const rv1 = v1 - 0.045 * k, rh = 0.1 * k;
  pitchedRoof(f, u0, v0, u1, rv1, top, rh, tile, { kind: 'gable', ridgeU: true, overhang: 0.03 * k, trim: shade(tile, 0.75), gableWall: plaster });
  detail(f, () => {
    const ov = Math.min(0.03 * k, (rv1 - v0) * 0.25);
    const th = Math.min(0.014, rh * 0.4);
    const vm = (v0 + rv1) / 2;
    for (let u = u0 + 0.02 * k; u < u1; u += 0.052 * k) {
      f.quad(s, [u, top + th + 0.0025, rv1 + ov], [u + 0.01 * k, top + th + 0.0025, rv1 + ov], [u + 0.01 * k, top + rh + th + 0.0025, vm], [u, top + rh + th + 0.0025, vm], shade(tile, 1.18));
      f.quad(s, [u + 0.01 * k, top + th + 0.0025, v0 - ov], [u, top + th + 0.0025, v0 - ov], [u, top + rh + th + 0.0025, vm], [u + 0.01 * k, top + rh + th + 0.0025, vm], shade(tile, 1.1));
    }
  });

  // rear yard: white kura storehouse, a pocket garden with a stone lantern and a maple
  const ku0 = 0.1 * k, ku1 = 0.38 * k, kv0 = -0.43 * k, kv1 = -0.14 * k;
  const kTop = Y0 + 0.17 * k;
  f.rbox(s, ku0, kv0, ku1, kv1, Y0, kTop - Y0, c.col('#f0ece0'));
  f.rbox(s, ku0 - 0.006, kv0 - 0.006, ku1 + 0.006, kv1 + 0.006, Y0, 0.045 * k, c.col('#3b3a38'));
  pane(c, (ku0 + ku1) / 2, kv1, 0, 1, -0.025 * k, 0.025 * k, Y0 + 0.095 * k, Y0 + 0.13 * k, 90);
  pane(c, ku1, (kv0 + kv1) / 2, 1, 0, -0.025 * k, 0.025 * k, Y0 + 0.095 * k, Y0 + 0.13 * k, 91);
  pitchedRoof(f, ku0, kv0, ku1, kv1, kTop, 0.07 * k, tile, { kind: 'gable', ridgeU: false, overhang: 0.02 * k, gableWall: c.col('#f0ece0') });
  f.flat(s, -0.37 * k, -0.4 * k, 0.04 * k, -0.1 * k, Y0 + 0.002, c.col('#d6cfba'));
  f.dome(s, -0.28 * k, Y0, -0.3 * k, 0.055 * k, c.col('#5d7a40'), 8, 3, 0.45);
  f.dome(s, -0.02 * k, Y0, -0.36 * k, 0.035 * k, c.col('#7b756a'), 6, 2, 0.8);
  const lu = -0.1 * k, lv = -0.2 * k;
  f.cyl(s, lu, Y0, lv, 0.011 * k, 0.045 * k, c.col('#97948a'), 6);
  if (c.lit > 0) f.box(c.e, lu, Y0 + 0.045 * k, lv, 0.028 * k, 0.024 * k, 0.028 * k, rgb('#e8b870'), { e: 0.6 });
  else f.box(s, lu, Y0 + 0.045 * k, lv, 0.028 * k, 0.024 * k, 0.028 * k, c.col('#6f6a60'));
  f.cyl(s, lu, Y0 + 0.069 * k, lv, 0.028 * k, 0.018 * k, c.col('#97948a'), 6, 0);
  f.cyl(s, -0.28 * k, Y0, -0.3 * k, 0.01 * k, 0.09 * k, c.col('#5a4030'), 5);
  f.ellipsoid(s, -0.28 * k, Y0 + 0.13 * k, -0.3 * k, 0.085 * k, 0.05 * k, 0.085 * k, c.col(c.boarded ? '#6f6048' : '#c4492f'), 8, 4);
  detail(f, () => {
    // bamboo yard fence
    const post = (a: V3): void => f.box(s, a[0], a[1], a[2], 0.012 * k, 0.07 * k, 0.012 * k, shade(bamboo, 0.9));
    for (let i = 0; i <= 8; i++) post([-0.42 * k, Y0, (-0.43 + i * 0.045) * k]);
    for (let i = 1; i <= 10; i++) post([(-0.42 + i * 0.047) * k, Y0, -0.43 * k]);
  });
}

export const HOME_DESIGNS: RealWorldDesign[] = [
  { id: 'casa_mila', structure: 'apartment', label: 'Wavy stone apartments', inspiredBy: 'Casa Mila, Barcelona', minEra: 3, build: buildCasaMila },
  { id: 'habitat_67', structure: 'apartment', label: 'Stacked cube apartments', inspiredBy: 'Habitat 67, Montreal', minEra: 4, build: buildHabitat },
  { id: 'marina_city', structure: 'apartment', label: 'Twin round apartment towers', inspiredBy: 'Marina City, Chicago', minEra: 4, build: buildMarinaCity },
  { id: 'amsterdam_canal_houses', structure: 'townhouse', label: 'Gabled canal houses', inspiredBy: 'Canal houses, Amsterdam', minEra: 3, build: buildAmsterdam },
  { id: 'peranakan_shophouses', structure: 'townhouse', label: 'Pastel shophouses', inspiredBy: 'Peranakan shophouses, Singapore', minEra: 3, build: buildPeranakan },
  { id: 'fallingwater', structure: 'villa', label: 'Waterfall house', inspiredBy: 'Fallingwater, Mill Run', minEra: 4, build: buildFallingwater },
  { id: 'villa_savoye', structure: 'villa', label: 'White house on stilts', inspiredBy: 'Villa Savoye, Poissy', minEra: 4, build: buildVillaSavoye },
  { id: 'kyoto_machiya', structure: 'house', label: 'Wooden lattice townhouse', inspiredBy: 'Machiya, Kyoto', minEra: 3, build: buildMachiya },
];
