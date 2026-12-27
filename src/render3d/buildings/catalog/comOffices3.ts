/**
 * 42 more stores, banks and offices. Registered via this file's COM_OFFICES3_CATALOG array.
 * Random salt band: 5150-5199. Built with the parts kit at the top of comVenues2.ts.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { shade, type GeoBatch } from '../../geoKit.ts';
import { hash01, smokePuffs, type Lot } from '../kit.ts';
import {
  G, FH, K, arch, arches, at, basin, bench, block, boat, bulbs, bush, bx, car, chim, crate, cyl, detail, disc, door, fc, fl, flatRoof, glassBox,
  glassCol, glassGable, glassLoft, glow, ground, grow, hedge, lamp, lampAt, loft, mass, mbx, mcyl, mk, neon, pane, patch, planter, posts,
  rc, rectRing, rim, ringAt, roof, sb, shed, shop, side, sign, skylight, stall, strut, terrace, tree, vault, type C, type Pt2, type R, type S, type V3,
} from './comVenues2.ts';
import { dressed } from './resTrim.ts';

/* ------------------------------------------------------------------------------------------ */
/* Extra parts for this file                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Surface of revolution round (cu, cv), from angle a0 to a1. Path runs up the outside, inwards over the top and down the inside. */
function lathe(c: C, cu: number, cv: number, path: [number, number][], n: number, hex: string, o: { a0?: number; a1?: number; hex2?: string; e?: number; glass?: boolean; lift?: (a: number) => number } = {}): void {
  const f = c.f, a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI * 2, bat: GeoBatch = o.glass ? f.b.g : f.b.s;
  const colA = o.glass ? glassCol(c, hex) : K(c, hex), colB = o.hex2 ? K(c, o.hex2) : colA, e = o.glass && c.on ? o.e ?? 0.4 : 0;
  const P = (r: number, y: number, i: number): V3 => { const a = a0 + ((a1 - a0) * i) / n; return [cu + Math.cos(a) * r, y + (o.lift ? o.lift(a) : 0), cv + Math.sin(a) * r]; };
  for (let k = 0; k + 1 < path.length; k++) for (let i = 0; i < n; i++) f.quad(bat, P(...path[k], i + 1), P(...path[k], i), P(...path[k + 1], i), P(...path[k + 1], i + 1), i % 2 ? colB : colA, e);
}
/** Facet `i` of a regular ring as a wall, facing out (or in). */
function facet(cu: number, cv: number, r: number, n: number, i: number, inward = false, a0 = 0, a1 = Math.PI * 2): S {
  const st = (a1 - a0) / n, a = a0 + (i + 0.5) * st, ap = r * Math.cos(st / 2), k = inward ? -1 : 1;
  return { cu: cu + Math.cos(a) * ap, cv: cv + Math.sin(a) * ap, nu: k * Math.cos(a), nv: k * Math.sin(a), hw: r * Math.sin(st / 2) };
}
/** Extrude a profile (left to right over the top, as seen from the +v end, or from the +u end with `alongU`). */
function extrude(c: C, prof: [number, number][], w0: number, w1: number, hex: string, wall: string, alongU = false, bat: GeoBatch = c.f.b.s): void {
  const f = c.f, P = (p: [number, number], w: number): V3 => (alongU ? [w, p[1], -p[0]] : [p[0], p[1], w]);
  const a = prof[0], b = prof[prof.length - 1], m: [number, number] = [(a[0] + b[0]) / 2, Math.min(a[1], b[1])], col = K(c, hex), wc = K(c, wall);
  for (let i = 0; i + 1 < prof.length; i++) {
    f.quad(bat, P(prof[i], w1), P(prof[i + 1], w1), P(prof[i + 1], w0), P(prof[i], w0), shade(col, i % 2 ? 0.94 : 1));
    f.tri(bat, P(m, w1), P(prof[i + 1], w1), P(prof[i], w1), wc); f.tri(bat, P(m, w0), P(prof[i], w0), P(prof[i + 1], w0), wc);
  }
}
/** Spoked wheel in the u-y plane (or v-y with `alongV`). */
function wheel(c: C, u: number, y: number, v: number, r: number, th: number, hex: string, spokes: number, n = 18, alongV = false, spoke = hex): void {
  const P = (a: number, k: number): V3 => (alongV ? [u, y + Math.sin(a) * r * k, v + Math.cos(a) * r * k] : [u + Math.cos(a) * r * k, y + Math.sin(a) * r * k, v]);
  for (let i = 0; i < n; i++) strut(c, P((i / n) * Math.PI * 2, 1), P(((i + 1) / n) * Math.PI * 2, 1), th, hex);
  for (let i = 0; i < spokes; i++) strut(c, alongV ? [u, y, v] : [u, y, v], P((i / spokes) * Math.PI * 2, 0.99), th * 0.5, spoke);
}
/** Straight ramp from y0 to y1, rising towards `d` (0 +v, 1 +u, 2 -v, 3 -u), solid down to the ground. */
function ramp(c: C, r: R, y0: number, y1: number, d: number, hex: string, deck: string): void {
  const f = c.f, [u0, v0, u1, v1] = r;
  const h = (u: number, v: number): number => y0 + (y1 - y0) * (d === 0 ? (v - v0) / (v1 - v0) : d === 2 ? (v1 - v) / (v1 - v0) : d === 1 ? (u - u0) / (u1 - u0) : (u1 - u) / (u1 - u0));
  const T = (u: number, v: number): V3 => [u, h(u, v), v], B = (u: number, v: number): V3 => [u, G, v], w = K(c, hex);
  f.quad(f.b.s, T(u0, v1), T(u1, v1), T(u1, v0), T(u0, v0), K(c, deck));
  for (const [a, b] of [[[u0, v1], [u1, v1]], [[u1, v1], [u1, v0]], [[u1, v0], [u0, v0]], [[u0, v0], [u0, v1]]] as [number, number][][]) {
    const ha = h(a[0], a[1]) - G, hb = h(b[0], b[1]) - G;
    if (ha < 0.003 && hb < 0.003) continue;
    if (ha < 0.003) f.tri(f.b.s, B(a[0], a[1]), B(b[0], b[1]), T(b[0], b[1]), w);
    else if (hb < 0.003) f.tri(f.b.s, B(a[0], a[1]), B(b[0], b[1]), T(a[0], a[1]), w);
    else f.quad(f.b.s, B(a[0], a[1]), B(b[0], b[1]), T(b[0], b[1]), T(a[0], a[1]), w);
  }
}
const CARS = ['#d9503c', '#f0b03c', '#3f8fb0', '#f2ead8', '#4f9a6a', '#d98a4a'];
/** Cars parked in a grid. */
function park(c: C, r: R, y: number, alongU = false, n = 99): void {
  if (c.boarded) return;
  const su = alongU ? 0.12 : 0.075, sv = alongU ? 0.075 : 0.15, nu = Math.max(1, Math.floor((r[2] - r[0]) / su)), nv = Math.max(1, Math.floor((r[3] - r[1]) / sv));
  let k = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) if (k < n && hash01(c.seed + i, j, 5150) > 0.4) { car(c.f, r[0] + ((i + 0.5) * (r[2] - r[0])) / nu, r[1] + ((j + 0.5) * (r[3] - r[1])) / nv, alongU, K(c, CARS[(i * 2 + j + c.lot.tx) % 6]), y); k++; }
}

/* ------------------------------------------------------------------------------------------ */
/* Boutique arcades                                                                             */
/* ------------------------------------------------------------------------------------------ */

/** Four shop blocks round crossing glazed streets, with a tall two-stage octagonal glass lantern over the crossing. */
function octagonLanternArcade(lot: Lot): void {
  const c = mk(lot, 503), { U, V, s } = c;
  ground(c, '#b3a28a');
  const n = fl(c, 2), st = '#e8cfa0', gu = 0.15, v0 = -0.94, a0 = -0.28, a1 = 0.02, v1 = 0.74;
  let t = 0;
  for (const [i, r] of [rc(c, -0.94, v0, -gu, a0), rc(c, gu, v0, 0.94, a0), rc(c, -0.94, a1, -gu, v1), rc(c, gu, a1, 0.94, v1)].entries()) {
    t = block(c, r, G, n, { w: st, t: '#fbf0d6', g: '#4a6272', gh: 0.15, open: [0, 1], blind: [[0, 1], [0, 3], [1, 2], [2, 3]][i], plinth: '#8f7a60' });
    flatRoof(c, r, t, '#fbf0d6', '#9c6f55', 0.03);
    if (i > 1) shop(c, side(r, 0), -side(r, 0).hw + 0.02, side(r, 0).hw - 0.02, G, 0.15, { fas: i === 2 ? '#2f5f58' : '#7c2f3c', gl: '#5f8290', ink: '#ffe6b0', aw: i === 2 ? ['#2f5f58', '#f4e8cc'] : ['#7c2f3c', '#f4e8cc'] });
    if (i % 2) shop(c, side(r, 1), -side(r, 1).hw + 0.02, side(r, 1).hw - 0.02, G, 0.15, { fas: i === 1 ? '#3f5a86' : '#7c2f3c', gl: '#5f8290', aw: i === 1 ? ['#3f5a86', '#f4e8cc'] : ['#7c2f3c', '#f4e8cc'] });
  }
  const fr = '#3f7a6c', A = rc(c, -0.892, a0, 0.892, a1), B = rc(c, -gu, v0 + 0.048, gu, v1 - 0.048), rise = 0.09 * s;
  for (const e of [[B[0], B[3] - 0.07, B[2], B[3]], [B[0], B[1], B[2], B[1] + 0.07], [A[2] - 0.07, A[1], A[2], A[3]], [A[0], A[1], A[0] + 0.07, A[3]]] as R[]) glassBox(c, grow(e, 0.0045), G, t - G - 0.006, fr, '#6f98a0', 0.6, 0.08);
  glassGable(c, grow(B, 0.019), t + 0.004, rise, false, fr, '#a4ccd0', 0.5); glassGable(c, grow(A, 0.019), t + 0.0045, rise * 0.96, true, fr, '#a4ccd0', 0.5);
  // portal
  const wf = side(B, 0); sb(c, wf, -wf.hw - 0.012, wf.hw + 0.012, 0.003, 0.03, G, t - G + 0.05 * s, '#fbf0d6'); arch(c, wf, 0, G, wf.hw * 0.78, Math.min(t - G - 0.02, 0.21), '#5f8290', 0.8, 0.034);
  neon(c, wf, -wf.hw * 0.7, wf.hw * 0.7, t + 0.006, t + 0.03 * s, '#ffdc90', 0.034, 1.2);
  // lantern
  const cv = ((a0 + a1) / 2) * V, r = 0.25 * U, q = Math.PI / 8, y = t + 0.002;
  loft(c, ringAt(8, r * 1.05, 0, cv, q), ringAt(8, r * 1.05, 0, cv, q), y, y + 0.05 * s, '#fbf0d6');
  glassLoft(c, ringAt(8, r * 0.94, 0, cv, q), ringAt(8, r * 0.94, 0, cv, q), y + 0.05 * s, y + 0.17 * s, '#a4ccd0', 0.7);
  for (let i = 0; i < 8; i++) { const a = q + (i / 8) * Math.PI * 2; strut(c, [Math.cos(a) * r * 0.95, y + 0.05 * s, cv + Math.sin(a) * r * 0.95], [Math.cos(a) * r * 0.95, y + 0.17 * s, cv + Math.sin(a) * r * 0.95], 0.007 * s, fr); }
  loft(c, ringAt(8, r * 1.08, 0, cv, q), ringAt(8, r * 0.42, 0, cv, q), y + 0.17 * s, y + 0.25 * s, '#4f9a84', '#4f9a84');
  glassLoft(c, ringAt(8, r * 0.36, 0, cv, q), ringAt(8, r * 0.36, 0, cv, q), y + 0.25 * s, y + 0.31 * s, '#c8e0d8', 0.8);
  loft(c, ringAt(8, r * 0.46, 0, cv, q), ringAt(8, 0.004, 0, cv, q), y + 0.31 * s, y + 0.4 * s, '#4f9a84'); mcyl(c, 0, cv, y + 0.395 * s, 0.003 * s, 0.05 * s, '#d9b25a', 0.001, 5);
  for (const d of [-0.8, -0.4, 0.4, 0.8]) planter(c, [d * U - 0.035, V * 0.88, d * U + 0.035, V * 0.95]);
  lampAt(c, -U * 0.2, V * 0.92); lampAt(c, U * 0.2, V * 0.92);
}

/** Sweeping half-round of shops behind a white colonnade, facing a round garden. */
function crescentBoutiques(lot: Lot): void {
  const c = mk(lot, 509), { U, V, s } = c;
  ground(c, '#b8a68c');
  const R1 = U * 0.94, R0 = U * 0.55, cv = V * 0.06, n = 10 + 4 * c.z, H = 0.15 + FH * (fl(c, 2) - 1), a0 = Math.PI, a1 = Math.PI * 2, y = G, w = '#f0dcb4', tr = '#fbf2dc';
  const o = { a0, a1 };
  lathe(c, 0, cv, [[R1, y], [R1, y + H]], n, w, o);
  lathe(c, 0, cv, [[R0, y + H], [R0, y + 0.135]], n, w, o); lathe(c, 0, cv, [[R0, y + 0.135], [R0 + 0.075, y + 0.135]], n, tr, o); lathe(c, 0, cv, [[R0 + 0.075, y + 0.135], [R0 + 0.075, y]], n, '#3f6a72', o);
  lathe(c, 0, cv, [[R0 + 0.01, y + 0.16], [R0 - 0.01, y + 0.16], [R0 - 0.01, y + 0.132], [R0 + 0.002, y + 0.132]], n, tr, o);
  lathe(c, 0, cv, [[R1 + 0.014, y + H - 0.012], [R1 + 0.014, y + H + 0.012], [(R0 + R1) / 2 + 0.03, y + H + 0.1 * s], [(R0 + R1) / 2 - 0.03, y + H + 0.1 * s], [R0 - 0.014, y + H + 0.012], [R0 - 0.014, y + H - 0.012]], n, '#6f8292', o);
  const cols = ['#c8503c', '#3f7a6c', '#d9a03c', '#5a5f9a', '#b85a7a'];
  for (let i = 0; i < n; i++) {
    const wi = facet(0, cv, R0, n, i, true, a0, a1), ws = facet(0, cv, R0 + 0.075, n, i, true, a0, a1), wo = facet(0, cv, R1, n, i, false, a0, a1), k = wi.hw;
    fc(c, ws, -ws.hw + 0.006, ws.hw - 0.006, y + 0.098, y + 0.128, K(c, cols[i % 5]), 0.004);
    pane(c, ws, -ws.hw * 0.72, ws.hw * (i % 3 === 1 ? 0.1 : 0.72), y + 0.02, y + 0.09, '#6a909a', 0.75, 0.004); if (i % 3 === 1) fc(c, ws, ws.hw * 0.2, ws.hw * 0.7, y + 0.002, y + 0.09, K(c, '#7a4a30'), 0.004);
    for (let j = 0; j < Math.round((H - 0.15) / FH); j++) { pane(c, wi, -k * 0.45, k * 0.45, y + 0.178 + j * FH, y + 0.236 + j * FH, '#4c6474', hash01(i, j + c.seed, 5151) > 0.3 ? 0.65 : 0.3, 0.004); }
    for (let j = 0; j <= Math.round((H - 0.15) / FH); j++) pane(c, wo, -wo.hw * 0.4, wo.hw * 0.4, y + 0.05 + j * FH, y + 0.11 + j * FH, '#4c6474', hash01(i, j + c.seed + 9, 5151) > 0.4 ? 0.6 : 0.3, 0.004);
    const a = a0 + (i / n) * Math.PI; if (i) cyl(c, Math.cos(a) * (R0 + 0.006), cv + Math.sin(a) * (R0 + 0.006), y, 0.012, 0.133, tr, 0.0105, 7);
  }
  // end pavilions with pyramid roofs
  for (const d of [-1, 1]) {
    const m = (d * (R0 + R1)) / 2, h: R = [m - (R1 - R0) / 2 - 0.012, cv - 0.03, m + (R1 - R0) / 2 + 0.012, V * 0.52];
    const t = block(c, h, y, fl(c, 2), { w, t: tr, g: '#4c6474', gh: 0.15, open: [0, 1, 3], plinth: '#a08e74' });
    roof(c, h, t, 0.17 * s, '#6f8292', { kind: 'hip', trim: tr }); mcyl(c, (h[0] + h[2]) / 2, (h[1] + h[3]) / 2, t + 0.17 * s, 0.004 * s, 0.05 * s, '#d9b25a', 0.002, 5);
    for (const q of [0, 1, 3]) arches(c, side(h, q), -side(h, q).hw + 0.012, side(h, q).hw - 0.012, 1 + c.z, y + 0.003, 0.118, tr, '#6a909a', 0.75);
  }
  // round garden, fountain, clipped trees
  const gr = R0 * 0.78; loft(c, ringAt(24, gr, 0, cv + V * 0.18), ringAt(24, gr, 0, cv + V * 0.18), G, G + 0.006, '#7fae4a', '#7fae4a');
  loft(c, ringAt(16, gr * 0.42, 0, cv + V * 0.18), ringAt(16, gr * 0.42, 0, cv + V * 0.18), G + 0.006, G + 0.022, tr, '#5aaabc'); cyl(c, 0, cv + V * 0.18, G + 0.022, 0.014 * s, 0.05 * s, tr, 0.008 * s, 8); cyl(c, 0, cv + V * 0.18, G + 0.022 + 0.05 * s, 0.012 * s, 0.014 * s, tr, 0.045 * s, 10);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.26; bush(c, Math.cos(a) * gr * 0.72, cv + V * 0.18 + Math.sin(a) * gr * 0.72, 0.034 * s, ['#c85a8a', '#f0c04a', '#5f9a45'][i % 3], G + 0.006); }
  terrace(c, rc(c, -0.42, 0.72, 0.42, 0.95), G, ['#c8503c', '#f4e8cc', '#3f7a6c']); for (const d of [-1, 1]) tree(c, d * U * 0.74, V * 0.77, 0.6 * s);
}

/** Huddle of small painted shops on a crooked lane roofed with floating umbrellas. */
function umbrellaLane(lot: Lot): void {
  const c = mk(lot, 521), { f, U, V, s } = c;
  ground(c, '#b59a78');
  const H: [number, number, number, number, number, string, string, boolean][] = [
    [-0.94, -0.94, -0.36, -0.36, 3, '#e8b45c', '#a8553a', false], [-0.34, -0.94, 0.3, -0.42, 2, '#6fa3b0', '#8a4a3a', true], [0.32, -0.94, 0.94, -0.3, 3, '#d9806a', '#5f7280', false],
    [-0.94, -0.12, -0.3, 0.6, 2, '#8fb07a', '#a8553a', true], [0.24, -0.06, 0.94, 0.56, 2, '#f0d8a0', '#8a4a3a', false],
  ];
  H.forEach(([a, b, d, e, n, wall, rf, ru], i) => {
    const r = rc(c, a, b, d, e), t = block(c, r, G, fl(c, n - 1), { w: wall, t: '#fbf0d8', g: '#46606c', gh: 0.145, open: i < 3 ? [0] : [0, i === 3 ? 1 : 3], noCor: true, plinth: '#8a7052' });
    roof(c, r, t, Math.min(r[2] - r[0], r[3] - r[1]) * (i === 2 ? 0.62 : 0.44), rf, { ridgeU: ru, wall, trim: '#fbf0d8' });
    const fas = ['#7c2f3c', '#2f5f68', '#3f5a86', '#c8702c', '#2f6a55'][i];
    shop(c, side(r, 0), -side(r, 0).hw + 0.015, side(r, 0).hw - 0.015, G, 0.145, { fas, gl: '#5f8290', ink: '#ffe9b8', aw: [fas, '#fbf0d8'], awd: 0.055 });
    if (i > 2) { const w = side(r, i === 3 ? 1 : 3); shop(c, w, -w.hw + 0.015, w.hw - 0.015, G, 0.145, { fas, gl: '#5f8290' }); }
    chim(c, r[0] + (r[2] - r[0]) * 0.22, (r[1] + r[3]) / 2 - 0.02, t + 0.02, 0.12 * s + 0.05, '#b8694a', 0.04, i === 0);
  });
  patch(c, rc(c, -0.28, -0.1, 0.22, 0.95), '#d6b98c', 1); patch(c, rc(c, -0.93, -0.34, 0.93, -0.13), '#d6b98c', 1);
  // umbrellas on wires over both arms of the lane
  const cols = ['#e2503f', '#f0b83c', '#3f9a86', '#d070a0', '#4a86c0', '#f08a3c'], ur = 0.05 * (0.6 + 0.4 * s), uy = G + 0.2;
  const um = (u: number, v: number, i: number): void => { const y = uy + ((i * 7) % 4) * 0.012; f.cyl(f.b.s, u, y, v, ur, ur * 0.6, K(c, cols[i % 6]), 8, 0.003); mcyl(c, u, v, y - ur * 0.8, 0.002, ur * 0.85, '#6b5a48', 0.002, 4); };
  const nv = Math.floor((V * 0.98) / (ur * 2.15)), nu = Math.max(1, Math.round((U * 0.44) / (ur * 2.2)));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) um(-U * 0.03 + (i - (nu - 1) / 2) * ur * 2.2, -V * 0.08 + ((j + 0.5) * V * 0.72) / nv + (i % 2) * ur * 0.4, i + j * 2);
  const nr = Math.floor((U * 1.7) / (ur * 2.3)); for (let i = 0; i < nr; i++) um(-U * 0.86 + ((i + 0.5) * U * 1.72) / nr, -V * 0.235, i * 5 + 1);
  bulbs(c, [-U * 0.26, uy - 0.03, V * 0.64], [U * 0.2, uy - 0.03, V * 0.64], 6 + c.z);
  terrace(c, rc(c, -0.92, 0.72, -0.32, 0.95), G, null); terrace(c, rc(c, 0.28, 0.68, 0.92, 0.95), G, null);
  tree(c, -U * 0.86, V * 0.72, 0.5 * s); if (c.on) lamp(c, 0, -V * 0.235, G + 0.15, 0.02, 0.02, 0.02);
}

/** Monumental open stair climbing between glass shop terraces to a high portal canopy. */
function grandStairGalleria(lot: Lot): void {
  const c = mk(lot, 523), { f, U, V, s } = c;
  ground(c, '#b8a88e');
  const L = 3, fh = 0.12 + 0.02 * c.z, wu = 0.26, top = G + L * fh, stone = '#e6d2a6';
  for (const d of [-1, 1]) for (let k = 0; k < L; k++) {
    const vf = 0.62 - k * 0.4, gp = wu + 0.014 / U, r = d < 0 ? rc(c, -0.94, -0.94, -gp, vf) : rc(c, gp, -0.94, 0.94, vf), y = G + k * fh;
    glassBox(c, r, y, fh - 0.018, '#b0763f', k === 1 ? '#7fa8a0' : '#6f9aac', 0.6 - k * 0.08, 0.13);
    bx(c, [r[0] - 0.014, r[1] - 0.008, r[2] + 0.014, r[3] + 0.022], y + fh - 0.018, 0.018, stone, '#c9b184');
    // planted terrace edge
    const g: R = [r[0] + 0.02, V * (vf - 0.4) + 0.05, r[2] - 0.02, r[3] - 0.02];
    if (k < L - 1) { hedge(c, [g[0], g[3] - 0.035, g[2], g[3]], 0.026, '#5f9a45', y + fh); for (let i = 0; i < 1 + c.z; i++) tree(c, g[0] + ((i + 0.5) * (g[2] - g[0])) / (1 + c.z), (g[1] + g[3]) / 2, 0.4 * s, false, y + fh); }
    else flatRoof(c, grow(r, -0.01), y + fh, stone, '#7f9a5c', 0.022);
    const w = side(r, 0); neon(c, w, -w.hw * 0.5, w.hw * 0.5, y + fh - 0.014, y + fh - 0.005, ['#ffb0a0', '#ffe0a0', '#a8e8e0'][k], 0.026, 1.1);
  }
  const n = 8 + 4 * c.z, v0 = -V * 0.42, v1 = V * 0.92;
  for (let i = 0; i < n; i++) { const a = v1 - ((v1 - v0) * i) / n; bx(c, [-U * wu + 0.001, v0, U * wu - 0.001, a], G + (i * (top - G)) / n, (top - G) / n, i % 2 ? '#e8c890' : '#d9b67c', i % 2 ? '#f0d8a8' : '#e4c690'); }
  bx(c, [-U * wu + 0.001, -V * 0.94, U * wu - 0.001, v0], G, top - G, '#d9b67c', '#e4c690');
  for (const d of [-1, 1]) detail(f, () => { for (let i = 0; i < 4; i++) { const p = i / 4, q = (i + 1) / 4, x = d * U * 0.06; strut(c, [x, G + 0.04 + (top - G) * p, v1 - (v1 - v0) * p], [x, G + 0.04 + (top - G) * q, v1 - (v1 - v0) * q], 0.004, '#8a5a34', true); strut(c, [x, G + (top - G) * q, v1 - (v1 - v0) * q], [x, G + 0.04 + (top - G) * q, v1 - (v1 - v0) * q], 0.003, '#8a5a34', true); } });
  // portal canopy at the head of the stair
  const ph = 0.2 * s, pr: R = [-U * 0.36, -V * 0.84, U * 0.36, -V * 0.36];
  posts(c, grow(pr, -0.03), top, ph, '#c8643c', 0.5, 0.03 * (0.6 + 0.4 * s), [0, 2]);
  bx(c, pr, top + ph, 0.03 * s, '#c8643c', '#e08a4c'); glassLoft(c, rectRing(...grow(pr, -0.05)), rectRing(...grow(pr, -0.09)), top + ph + 0.03 * s, top + ph + 0.06 * s, '#a4d0cc', 0.6, true);
  neon(c, side(pr, 0), -U * 0.26, U * 0.26, top + ph + 0.006 * s, top + ph + 0.024 * s, '#ffe0a8', 0.004, 1.3);
  for (const d of [-1, 1]) { bx(c, [d * U * 0.6 - 0.1 * s, V * 0.78, d * U * 0.6 + 0.1 * s, V * 0.9], G, 0.026, '#c9a878', '#6fa045'); lampAt(c, d * U * 0.36, V * 0.9); }
}

/** Swelling timber-lattice shell over a covered shopping street, open at both ends. */
function gridshellArcade(lot: Lot): void {
  const c = mk(lot, 541), { f, U, V, s } = c;
  ground(c, '#b7a78a');
  patch(c, rc(c, -0.96, -0.96, 0.96, 0.96), '#9ab45c'); patch(c, rc(c, -0.34, 0.5, 0.34, 0.96), '#dcc598', 2);
  const M = 12, N = 10, v0 = -V * 0.92, v1 = V * 0.74;
  const W = (t: number): number => U * (0.5 + 0.44 * Math.sin(Math.min(1, t * 1.02) * Math.PI * 0.86 + 0.12)), Hh = (t: number): number => s * (0.17 + 0.2 * Math.sin(t * Math.PI * 0.8 + 0.1)) + 0.03;
  const P = (i: number, j: number, k = 1): V3 => { const t = i / M, a = (j / N) * Math.PI, w = W(t) * k, h = Hh(t) * k; return [Math.cos(a) * w, G + 0.004 + Math.pow(Math.sin(a), 0.8) * h, v0 + (v1 - v0) * t]; };
  const gA = glassCol(c, '#a8cfc4'), gB = glassCol(c, '#8fbcb4'), e = c.on ? 2.35 : 0;
  for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { // split along the timber diagonal; matte skin, because a flat glossy pane flares white in the sun like a missing panel
    const col = (i + j) % 2 ? gA : gB, k = (i + j) % 2, q = [P(i + 1, j), P(i, j), P(i, j + 1), P(i + 1, j + 1)], b = c.on ? f.b.e : f.b.s; f.tri(b, q[0], q[1], q[2 + k], col, e); f.tri(b, q[k], q[2], q[3], shade(col, 0.95), e); }
  for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { if ((i + j) % 2) strut(c, P(i, j, 1.006), P(i + 1, j + 1, 1.006), 0.0055 * (0.7 + 0.3 * s), '#c8843c'); else strut(c, P(i + 1, j, 1.006), P(i, j + 1, 1.006), 0.0055 * (0.7 + 0.3 * s), '#c8843c'); }
  for (const i of [0, M]) for (let j = 0; j < N; j++) strut(c, P(i, j), P(i, j + 1), 0.013 * (0.6 + 0.4 * s), '#a8602c');
  // glazed end walls set back behind the arch, with a tall timber door frame
  for (const [i, d] of [[M, 1], [0, -1]]) { for (let j = 0; j < N; j++) { const a = P(i, j, 0.96), b = P(i, j + 1, 0.96), m: V3 = [0, G + 0.004, a[2]]; if (d > 0) f.tri(f.b.g, m, a, b, glassCol(c, '#6f9a94'), c.on ? 2.42 : 0); else f.tri(f.b.g, m, b, a, glassCol(c, '#6f9a94'), c.on ? 2.42 : 0); } }
  const wf: S = { cu: 0, cv: v1, nu: 0, nv: 1, hw: W(1) }; sb(c, wf, -0.09 * s, 0.09 * s, -0.01, 0.05 * s, G, 0.13 * s, '#c8843c', '#e0a860'); pane(c, wf, -0.07 * s, 0.07 * s, G + 0.004, G + 0.112 * s, '#5f8a88', 2.5, 0.05 * s + 0.003);
  for (const k of [0.4, 0.75]) for (const d of [-1, 1]) strut(c, [d * W(1) * k, G, v1 + 0.006], [d * W(1) * k, P(M, N * (0.5 - d * (k === 0.4 ? 0.37 : 0.23)))[1] * 0.92, v1 + 0.006], 0.007, '#a8602c');
  // garden round it
  for (const [a, b, h] of [[-0.86, 0.8, '#d070a0'], [-0.62, 0.86, '#f0c04a'], [0.62, 0.86, '#e2603f'], [0.86, 0.8, '#d070a0'], [-0.9, -0.88, '#5f9a45'], [0.9, -0.88, '#5f9a45']] as [number, number, string][]) bush(c, a * U, b * V, 0.045 * s, h, G + 0.0025);
  tree(c, -U * 0.84, V * 0.52, 0.55 * s); tree(c, U * 0.84, V * 0.52, 0.55 * s);
  detail(f, () => { for (const d of [-1, 1]) for (let i = 0; i < 1 + c.z; i++) bench(f, d * U * 0.24, V * (0.8 + i * 0.05), false); });
}

/** Two offset loops of boutiques joined by a ramp: coral ribbons round a sunken garden. */
function ribbonLoopWalk(lot: Lot): void {
  const c = mk(lot, 547), { f, U, V, s } = c;
  ground(c, '#b9a88e');
  const n = 24 + 4 * c.z, h = 0.14, A = { u: -U * 0.02, v: 0, r1: U * 0.93, r0: U * 0.56 }, B = { u: U * 0.14, v: -V * 0.16, r1: U * 0.74, r0: U * 0.42 }, y1 = G + h, co = '#e8735a';
  // lower loop with a gap at the front for the garden gate
  const g0 = Math.PI * 0.5 + 0.24, g1 = Math.PI * 2.5 - 0.24, o = { a0: g0, a1: g1 };
  lathe(c, A.u, A.v, [[A.r1 - 0.02, G], [A.r1 - 0.02, y1 - 0.03]], n, '#6f9aa4', { ...o, glass: true, e: 0.62 }); lathe(c, A.u, A.v, [[A.r0 + 0.02, y1 - 0.03], [A.r0 + 0.02, G]], n, '#6f9aa4', { ...o, glass: true, e: 0.62 });
  lathe(c, A.u, A.v, [[A.r1 - 0.02, y1 - 0.03], [A.r1, y1 - 0.03], [A.r1, y1 + 0.022], [A.r1 - 0.014, y1 + 0.022], [A.r1 - 0.014, y1]], n, co, o); lathe(c, A.u, A.v, [[A.r1 - 0.014, y1], [A.r0 + 0.014, y1]], n, '#e6cfa4', { ...o, hex2: '#d9c094' });
  lathe(c, A.u, A.v, [[A.r0 + 0.014, y1], [A.r0 + 0.014, y1 + 0.022], [A.r0, y1 + 0.022], [A.r0, y1 - 0.03], [A.r0 + 0.02, y1 - 0.03]], n, co, o);
  for (const [a, k] of [[g0, 1], [g1, -1]]) { const nu = Math.sin(a) * k, nv = -Math.cos(a) * k, m = (A.r0 + A.r1) / 2; const w: S = { cu: A.u + Math.cos(a) * m, cv: A.v + Math.sin(a) * m, nu, nv, hw: (A.r1 - A.r0) / 2 }; fc(c, w, -w.hw + 0.001, w.hw - 0.001, G, y1 + 0.004, K(c, '#f6ead0'), 0); pane(c, w, -w.hw * 0.6, w.hw * 0.6, G + 0.01, G + 0.095, '#6f9aa4', 0.8, 0.004); }
  detail(f, () => { for (let i = 0; i < n; i++) { const a = g0 + ((g1 - g0) * i) / n; for (const r of [A.r1 - 0.016, A.r0 + 0.016]) strut(c, [A.u + Math.cos(a) * r, G, A.v + Math.sin(a) * r], [A.u + Math.cos(a) * r, y1 - 0.03, A.v + Math.sin(a) * r], 0.004, '#f6ead0'); } });
  // upper loop, tilting gently
  const lift = (a: number): number => 0.022 * s * (1 - Math.sin(a)), y2 = y1 + 0.03, y3 = y2 + h - 0.02, L = { lift };
  lathe(c, B.u, B.v, [[B.r0 + 0.02, y2], [B.r1 - 0.02, y2], [B.r1 - 0.02, y3 - 0.03]], n, '#7fa8a4', { ...L, glass: true, e: 0.55 }); lathe(c, B.u, B.v, [[B.r0 + 0.02, y3 - 0.03], [B.r0 + 0.02, y2]], n, '#7fa8a4', { ...L, glass: true, e: 0.55 });
  lathe(c, B.u, B.v, [[B.r1 - 0.02, y3 - 0.03], [B.r1, y3 - 0.03], [B.r1, y3 + 0.03], [B.r1 - 0.016, y3 + 0.03], [B.r1 - 0.016, y3]], n, '#f6ead0', L); lathe(c, B.u, B.v, [[B.r1 - 0.016, y3], [B.r0 + 0.016, y3]], n, '#7fa050', { ...L, hex2: '#8fb05c' });
  lathe(c, B.u, B.v, [[B.r0 + 0.016, y3], [B.r0 + 0.016, y3 + 0.03], [B.r0, y3 + 0.03], [B.r0, y3 - 0.03], [B.r0 + 0.02, y3 - 0.03]], n, '#f6ead0', L); lathe(c, B.u, B.v, [[B.r1 + 0.004, y2 - 0.012], [B.r1 + 0.004, y2 + 0.012], [B.r1 - 0.02, y2 + 0.012]], n, co, L);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.2, u = B.u + Math.cos(a) * B.r0 * 1.12, v = B.v + Math.sin(a) * B.r0 * 1.12, d = Math.hypot(u - A.u, v - A.v); const yb = d > A.r0 && d < A.r1 ? y1 + 0.001 : G; cyl(c, u, v, yb, 0.011, y2 + lift(a) - yb - 0.001, '#f6ead0', 0.011, 7); }
  for (let i = 0; i < 5 + c.z; i++) { const a = (i / (5 + c.z)) * Math.PI * 2 + 0.5; f.dome(f.b.s, B.u + Math.cos(a) * (B.r0 + B.r1) / 2, y3 + lift(a) - 0.004, B.v + Math.sin(a) * (B.r0 + B.r1) / 2, 0.032 * s, K(c, i % 2 ? '#5f9a45' : '#e0a03c'), 7, 3, 0.9); }
  // garden, pond, gate
  loft(c, ringAt(20, A.r0 - 0.02, A.u, A.v), ringAt(20, A.r0 - 0.02, A.u, A.v), G, G + 0.004, '#86ae52', '#86ae52'); loft(c, ringAt(14, A.r0 * 0.4, A.u + U * 0.05, A.v), ringAt(14, A.r0 * 0.4, A.u + U * 0.05, A.v), G + 0.004, G + 0.012, '#d8c49a', '#5aaabc');
  tree(c, A.u - A.r0 * 0.55, A.v + A.r0 * 0.3, 0.7 * s); patch(c, [-U * 0.12, V * 0.5, U * 0.1, V * 0.97], '#e0caa0', 3);
  for (const [a, b] of [[-0.88, 0.88], [0.88, 0.88], [-0.88, -0.88]]) tree(c, a * U, b * V, 0.5 * s);
}

/* ------------------------------------------------------------------------------------------ */
/* Showrooms                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Glass drum wrapped in a white car ramp that spirals up to a display disc on the roof. */
function spiralRampShowroom(lot: Lot): void {
  const c = mk(lot, 557), { f, U, V, s } = c;
  ground(c, '#a8a294');
  const cu = U * 0.06, cv = -V * 0.1, r0 = U * 0.5, turns = 2 + (c.z > 1 ? 1 : 0), per = 24, N = turns * per, fh = 0.11 + 0.012 * c.z, y0 = G + 0.05, H = turns * fh + 0.07, R1 = (t: number): number => U * (0.86 - 0.14 * t);
  glassLoft(c, ringAt(24, r0, cu, cv), ringAt(24, r0, cu, cv), G, G + H + 0.05, '#7fb0bc', 2.36);
  detail(f, () => { for (let i = 0; i < 24; i += 2) { const a = (i / 24) * Math.PI * 2; strut(c, [cu + Math.cos(a) * (r0 + 0.002), G, cv + Math.sin(a) * (r0 + 0.002)], [cu + Math.cos(a) * (r0 + 0.002), G + H + 0.05, cv + Math.sin(a) * (r0 + 0.002)], 0.005, '#f2ead6'); } });
  const A = (i: number): number => Math.PI * 0.62 - (i / per) * Math.PI * 2, Y = (i: number): number => y0 + (i / per) * fh, P = (i: number, r: number, d: number): V3 => [cu + Math.cos(A(i)) * r, Y(i) + d, cv + Math.sin(A(i)) * r];
  const wh = K(c, '#f6ecd4'), dk = K(c, '#6a6460'), rd = K(c, '#e2543f');
  for (let i = 0; i < N; i++) {
    const a = R1(i / N), b = R1((i + 1) / N), j = i + 1;
    f.quad(f.b.s, P(i, a, -0.024), P(j, b, -0.024), P(j, b, 0.006), P(i, a, 0.006), wh); f.quad(f.b.s, P(i, a, 0.006), P(j, b, 0.006), P(j, b, 0.03), P(i, a, 0.03), rd); f.quad(f.b.s, P(j, b - 0.01, 0), P(i, a - 0.01, 0), P(i, a - 0.01, 0.03), P(j, b - 0.01, 0.03), wh);
    f.quad(f.b.s, P(i, a, 0.03), P(j, b, 0.03), P(j, b - 0.01, 0.03), P(i, a - 0.01, 0.03), rd); f.quad(f.b.s, P(i, a - 0.01, 0), P(j, b - 0.01, 0), P(j, r0, 0), P(i, r0, 0), dk);
    f.quad(f.b.s, P(j, b, -0.024), P(i, a, -0.024), P(i, r0, -0.024), P(j, r0, -0.024), shade(wh, 0.8));
  }
  for (let i = 1; i < N; i += 2) { const p = P(i, R1(i / N) - 0.005, 0.03); lamp(c, p[0], p[2], p[1], 0.013, 0.012, 0.013, '#ffe0a0', 2.8); }
  for (const [i, k] of [[0, 1], [N, -1]]) { const a = R1(i / N), p = P(i, a, -0.024), q = P(i, r0, -0.024), t = P(i, r0, 0), w = P(i, a, 0.03); if (k > 0) f.quad(f.b.s, q, p, w, t, wh); else f.quad(f.b.s, p, q, t, w, wh); }
  if (!c.boarded) for (let i = 3; i < N - 1; i += 4) { const r = (r0 + R1(i / N)) / 2 + 0.01, p = P(i, r, 0.002), al = Math.abs(Math.sin(A(i))) > 0.7; if (Math.min(Math.abs(Math.sin(A(i))), Math.abs(Math.cos(A(i)))) < 0.62) car(f, p[0], p[2], al, K(c, CARS[(i >> 2) % 6]), p[1] + 0.004); }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2, r = U * 0.7; cyl(c, cu + Math.cos(a) * r, cv + Math.sin(a) * r, G, 0.012 * s, 0.028, '#f6ecd4', 0.012 * s, 7); }
  // top disc
  const yt = G + H + 0.05; lathe(c, cu, cv, [[r0, yt - 0.02], [r0 * 1.16, yt], [r0 * 1.16, yt + 0.024], [0.001, yt + 0.024]], 24, '#f6ecd4'); lathe(c, cu, cv, [[r0 * 1.17, yt + 0.006], [r0 * 1.17, yt + 0.018]], 24, '#e2543f');
  loft(c, ringAt(20, r0 * 0.5, cu, cv), ringAt(20, r0 * 0.46, cu, cv), yt + 0.024, yt + 0.044, '#e2543f', '#f6ecd4'); car(f, cu, cv, true, K(c, '#f0b03c'), yt + 0.044);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; lamp(c, cu + Math.cos(a) * r0 * 0.8, cv + Math.sin(a) * r0 * 0.8, yt + 0.024, 0.014, 0.012, 0.014, '#fff0d0', 2.6); }
  ramp(c, [-U * 0.42 - 0.05 * s, V * 0.62, -U * 0.42 + 0.05 * s, V * 0.95], G + 0.001, y0 - 0.004, 2, '#d8ccb0', '#a8a49a');
  park(c, rc(c, 0.14, 0.8, 0.94, 0.96), G); hedge(c, rc(c, -0.95, 0.86, -0.66, 0.94));
  const py = 0.3 * s; mbx(c, [U * 0.88 - 0.008, V * 0.6 - 0.008, U * 0.88 + 0.008, V * 0.6 + 0.008], G, py, '#6f7a80'); const sg: R = [U * 0.88 - 0.05 * s, V * 0.6 + 0.009, U * 0.88 + 0.05 * s, V * 0.6 + 0.022]; bx(c, sg, G + py - 0.09 * s, 0.09 * s, '#e2543f'); disc(c, side(sg, 0), 0, G + py - 0.045 * s, 0.03 * s, '#ffe6b0', 0.004, 1.3);
}

/** Concert showroom shaped like a grand piano, lid propped open over brass strings, keyboard canopy to the street. */
function raisedLidPianoHall(lot: Lot): void {
  const c = mk(lot, 563), { f, U, V, s } = c;
  ground(c, '#b5a58c'); patch(c, rc(c, -0.95, 0.5, 0.95, 0.95), '#d8c49c');
  const O: Pt2[] = ([[0.86, 0.36], [0.86, -0.08], [0.78, -0.24], [0.6, -0.34], [0.4, -0.42], [0.26, -0.54], [0.2, -0.7], [0.08, -0.85], [-0.14, -0.93], [-0.44, -0.93], [-0.7, -0.88], [-0.86, -0.76], [-0.86, 0.36]] as Pt2[]).map(([a, b]): Pt2 => [a * U, b * V]);
  const H = 0.17 + 0.05 * c.z, body = '#5a3a34', t = mass(c, () => O, G, H, body, '#5f8088', { n: 2, top: '#e0b050' });
  const sc = (k: number): Pt2[] => O.map(([a, b]): Pt2 => [a * k - U * 0.1 * (1 - k), b * k - V * 0.26 * (1 - k)]);
  loft(c, sc(1.012), sc(1.012), t - 0.004, t + 0.03, '#6f4238', '#6f4238', false); loft(c, sc(0.95), sc(0.95), t + 0.0005, t + 0.012, '#d9a040', '#e8b850');
  // strings and iron frame
  detail(f, () => { for (let i = 0; i < 9 + 3 * c.z; i++) { const u = -U * 0.76 + (i * U * 1.42) / (9 + 3 * c.z), vb = u < U * 0.05 ? -V * 0.8 : u < U * 0.3 ? -V * 0.5 : -V * 0.22; strut(c, [u, t + 0.02, V * 0.24], [u - U * 0.03, t + 0.02, vb], 0.0028, '#fbe6a8', true); } });
  bx(c, [-U * 0.78, V * 0.18, U * 0.78, V * 0.25], t + 0.012, 0.02, '#8a5a34');
  // lid hinged on the straight side
  const lift = (u: number): number => t + 0.034 + (u + U * 0.86) * 0.42, th = 0.016 * s, C0: Pt2 = [-U * 0.1, -V * 0.26], lc = K(c, '#7a4a3c'), lu = K(c, '#a8644a');
  for (let i = 0; i < O.length; i++) {
    const a = O[i], b = O[(i + 1) % O.length], p = (q: Pt2, d: number): V3 => [q[0], lift(q[0]) + d, q[1]];
    f.tri(f.b.s, p(C0, th), p(a, th), p(b, th), lc); f.tri(f.b.s, p(C0, 0), p(b, 0), p(a, 0), lu); f.quad(f.b.s, p(a, 0), p(b, 0), p(b, th), p(a, th), K(c, '#e0b050'));
  }
  strut(c, [U * 0.8, t + 0.02, V * 0.3], [U * 0.62, lift(U * 0.62), V * 0.12], 0.008 * s, '#e0b050');
  // keyboard canopy across the front
  const kb: R = [-U * 0.84, V * 0.36, U * 0.84, V * 0.6], ky = G + 0.12 + 0.01 * c.z; bx(c, kb, ky, 0.03, '#6f4238', '#6f4238');
  const nk = 14 + 7 * (c.z - 1), kw = (U * 1.6) / nk; for (let i = 0; i < nk; i++) { const u = -U * 0.8 + i * kw; mbx(c, [u + 0.0015, V * 0.4, u + kw - 0.0015, V * 0.6 + 0.012], ky + 0.03, 0.01, '#fbf3e0'); if (i % 7 !== 2 && i % 7 !== 6 && i < nk - 1) mbx(c, [u + kw * 0.7, V * 0.4 + 0.001, u + kw * 1.3, V * 0.52], ky + 0.04, 0.009, '#4a3a3c'); }
  for (const d of [-1, 1]) { bx(c, [d * U * 0.84 - 0.02 * s, V * 0.36 + 0.001, d * U * 0.84 + 0.02 * s, V * 0.62], G, ky - G + 0.05, '#7a4a3c'); }
  const wf: S = { cu: 0, cv: V * 0.36, nu: 0, nv: 1, hw: U * 0.8 }; for (let i = 0; i < 4 + 2 * c.z; i++) { const k = 4 + 2 * c.z, a = -U * 0.78 + (i * U * 1.56) / k; pane(c, wf, a + 0.006, a + (U * 1.56) / k - 0.006, G + 0.01, ky - 0.004, '#6a909a', 0.8, 0.012); }
  neon(c, side(kb, 0), -U * 0.5, U * 0.5, ky + 0.006, ky + 0.022, '#ffe2a0', 0.004, 1.2);
  // stool-shaped seats and trees
  for (let i = 0; i < 2 + c.z; i++) { const u = -U * 0.5 + (i * U) / (1 + c.z); mcyl(c, u, V * 0.8, G + 0.0025, 0.006 * s, 0.02 * s, '#6f7a80', 0.006 * s, 6); cyl(c, u, V * 0.8, G + 0.0025 + 0.02 * s, 0.026 * s, 0.01 * s, '#b8402f', 0.026 * s, 10); }
  tree(c, U * 0.72, -V * 0.72, 0.8 * s); tree(c, U * 0.86, V * 0.82, 0.5 * s); hedge(c, rc(c, 0.4, -0.94, 0.62, -0.86));
}

/** Brick cycle works with sheds of north lights, a banked test track and a giant penny-farthing out front. */
function pennyFarthingWorks(lot: Lot): void {
  const c = mk(lot, 569), { f, U, V, s } = c;
  ground(c, '#8fa858');
  const m: R = rc(c, -0.92, -0.94, 0.92, -0.32), br = '#b5603f', t = block(c, m, G, fl(c, 1), { w: br, t: '#eed9ae', g: '#4a5f68', gh: 0.16, open: [0], plinth: '#7a5a48' });
  const k = 2 + c.z, sp = (m[2] - m[0]) / k;
  for (let i = 0; i < k; i++) { const a = m[0] + i * sp + 0.002, b = a + sp - 0.004, hh = 0.1 * s; extrude(c, [[a, t], [a + 0.004, t + hh], [b, t]], m[1] + 0.004, m[3] - 0.004, '#8a5a48', br); const e = c.on ? 0.5 : 0; f.quad(f.b.g, [a - 0.001, t + 0.012, m[1] + 0.03], [a - 0.001, t + 0.012, m[3] - 0.03], [a + 0.001, t + hh * 0.86, m[3] - 0.03], [a + 0.001, t + hh * 0.86, m[1] + 0.03], glassCol(c, '#8fb8c0'), e); }
  shop(c, side(m, 0), -side(m, 0).hw + 0.03, side(m, 0).hw - 0.03, G, 0.16, { fas: '#2f6a5a', gl: '#5f8290', ink: '#ffe6b0', aw: ['#e8b03c', '#f6ecd4'] });
  const tw: R = [m[0], m[3] - 0.15 * s, m[0] + 0.15 * s, m[3] + 0.02]; bx(c, tw, G, t - G + 0.16 * s, br); roof(c, tw, t + 0.16 * s, 0.09 * s, '#8a5a48', { kind: 'hip', trim: '#eed9ae' }); for (const d of [0, 1]) disc(c, side(tw, d), 0, t + 0.1 * s, 0.045 * s, '#fbf0d0', 0.004, 0.95); for (const d of [0, 1]) { const w = side(tw, d); strut(c, at(w, 0, 0.007, t + 0.1 * s), at(w, 0, 0.007, t + 0.134 * s), 0.003 * s, '#4a3a34'); strut(c, at(w, 0, 0.007, t + 0.1 * s), at(w, 0.022 * s, 0.007, t + 0.1 * s), 0.003 * s, '#4a3a34'); }
  // oval test track
  const oval = (q: number): Pt2[] => Array.from({ length: 28 }, (_, i): Pt2 => { const a = -(i / 28) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), e = 0.72; return [Math.sign(x) * Math.abs(x) ** e * (U * 0.93 - q), V * 0.34 + Math.sign(y) * Math.abs(y) ** e * (V * 0.59 - q)]; });
  const tq = 0.1 * (0.6 + 0.4 * s); loft(c, oval(0), oval(0), G, G + 0.012, '#c8703c', '#c8703c'); loft(c, oval(tq * 0.48), oval(tq * 0.48), G + 0.012, G + 0.0135, '#f6ecd4', '#f6ecd4'); loft(c, oval(tq * 0.54), oval(tq * 0.54), G + 0.0135, G + 0.015, '#c8703c', '#c8703c'); loft(c, oval(tq), oval(tq), G + 0.015, G + 0.018, '#86ae52', '#86ae52');
  // penny-farthing on a stone plinth
  const r = 0.17 * s, pu = -U * 0.06, pv = V * 0.32, py = G + 0.018; bx(c, [pu - r * 1.2, pv - 0.045 * s, pu + r * 2.05, pv + 0.045 * s], py, 0.03 * s, '#d8c49a', '#e8d8b4');
  const y = py + 0.03 * s + r + 0.006, r2 = r * 0.32, u2 = pu + r * 1.5, y2 = py + 0.03 * s + r2 + 0.005; wheel(c, pu, y, pv, r, 0.0085 * s, '#3f5a58', 14, 22, false, '#e8b03c'); wheel(c, u2, y2, pv, r2, 0.0075 * s, '#3f5a58', 8, 12, false, '#e8b03c');
  const fr: V3[] = [[pu + r * 0.05, y + r * 1.12, pv], [pu + r * 0.6, y + r * 0.98, pv], [pu + r * 1.1, y + r * 0.35, pv], [u2, y2, pv]]; for (let i = 0; i < 3; i++) strut(c, fr[i], fr[i + 1], 0.011 * s, '#c8402f'); strut(c, [pu, y, pv - 0.014 * s], [pu, y + r * 1.24, pv - 0.014 * s], 0.008 * s, '#c8402f'); strut(c, [pu, y, pv + 0.014 * s], [pu, y + r * 1.24, pv + 0.014 * s], 0.008 * s, '#c8402f');
  strut(c, [pu, y + r * 1.24, pv - r * 0.36], [pu, y + r * 1.24, pv + r * 0.36], 0.007 * s, '#3f5a58'); bx(c, [pu + r * 0.12, pv - 0.016 * s, pu + r * 0.5, pv + 0.016 * s], y + r * 1.13, 0.016 * s, '#8a5a34'); strut(c, [pu, y, pv - 0.04 * s], [pu, y, pv + 0.04 * s], 0.0098 * s, '#e8b03c');
  if (!c.boarded) detail(f, () => { for (let i = 0; i < 3 + c.z; i++) { const p = oval(tq * 0.26)[(i * 6 + 3) % 28], h = 0.014; for (const d of [-0.017, 0.017]) f.hcylV(f.b.m, p[1] - 0.002, p[1] + 0.002, p[0] + d, G + 0.012 + h, h, K(c, '#4a5258'), 8, true); strut(c, [p[0] - 0.017, G + 0.014 + h, p[1]], [p[0] + 0.012, G + 0.03 + h, p[1]], 0.003, CARS[i % 6]); f.box(f.b.s, p[0], G + 0.03 + h, p[1], 0.012, 0.028, 0.012, K(c, CARS[(i + 2) % 6])); } });
  for (const [a, b] of [[-0.9, 0.9], [0.9, 0.9]]) tree(c, a * U, b * V, 0.4 * s);
}

/** Inter-war motor showroom: curved corner, ramp up the side and a rooftop full of cars. */
function rooftopRampMotors(lot: Lot): void {
  const c = mk(lot, 571), { f, U, V, s } = c;
  ground(c, '#a39c8c');
  const m: R = rc(c, -0.92, -0.92, 0.5, 0.46), rr = 0.26 * U, H = 0.17 + FH * (fl(c, 2) - 1);
  const ring = (d: number): Pt2[] => { const p: Pt2[] = [[m[2] + d, m[1] - d], [m[0] - d, m[1] - d]]; for (let i = 0; i <= 6; i++) { const a = Math.PI - (i / 6) * (Math.PI / 2); p.push([m[0] + rr + Math.cos(a) * (rr + d), m[3] - rr + Math.sin(a) * (rr + d)]); } p.push([m[2] + d, m[3] + d]); return p; };
  const y1 = G + 0.15; loft(c, ring(-0.03), ring(-0.03), G, y1, '#4a6a70', '#4a6a70', false); glassLoft(c, ring(-0.012), ring(-0.012), G + 0.02, y1 - 0.02, '#8fb8bc', 2.42); loft(c, ring(-0.008), ring(-0.008), G, G + 0.02, '#c8503c', '#c8503c');
  loft(c, ring(0.02), ring(0.02), y1 - 0.02, y1 + 0.012, '#c8503c'); const t = mass(c, () => ring(0), y1 + 0.012, H - 0.162, '#f2dfb4', '#4f6a78', { n: Math.max(2, fl(c, 1)) });
  loft(c, ring(0.01), ring(0.01), t, t + 0.036, '#f2dfb4', '#f2dfb4', false); loft(c, ring(-0.012), ring(-0.012), t + 0.0005, t + 0.004, '#8f8a80', '#9a958a');
  for (let i = 0; i < 3; i++) loft(c, ring(0.013), ring(0.013), y1 + 0.03 + i * 0.012, y1 + 0.034 + i * 0.012, '#c8503c', '#c8503c', false);
  // side ramp to the roof
  const rp: R = [m[2] + 0.004, m[1] + 0.2 * V, U * 0.92, V * 0.94], ty = t + 0.004; {
    // the ramp stands on piers over a glazed street-level showroom; only its low toe is solid
    const [a0, vb, a1, va] = rp, w = K(c, '#f0d8a4'), sh = K(c, '#d8b880'), Yv = (v: number): number => G + 0.001 + ((ty - G - 0.001) * (va - v)) / (va - vb), nb = 5 + 2 * c.z, q = (A: V3, B: V3, D: V3, E: V3, col = w): void => f.quad(f.b.s, A, B, D, E, col);
    q([a0, G + 0.001, va], [a1, G + 0.001, va], [a1, ty, vb], [a0, ty, vb], K(c, '#8f8a84')); f.tri(f.b.s, [a0, G, vb], [a0, G, va], [a0, ty, vb], w);
    for (let i = 0; i < nb; i++) {
      const v1 = va + ((vb - va) * i) / nb, v2 = va + ((vb - va) * (i + 1)) / nb, h1 = Yv(v1), h2 = Yv(v2), pw = 0.012, rec = 0.03;
      if (h1 < G + 0.075) { if (h1 - G < 0.003) f.tri(f.b.s, [a1, G, v1], [a1, G, v2], [a1, h2, v2], w); else q([a1, G, v1], [a1, G, v2], [a1, h2, v2], [a1, h1, v1]); continue; }
      const p1 = v1 - pw, p2 = v2 + pw, t1 = Yv(p1) - 0.034, t2 = Yv(p2) - 0.034;
      q([a1, G, v1], [a1, G, p1], [a1, Yv(p1), p1], [a1, h1, v1]); q([a1, G, p2], [a1, G, v2], [a1, h2, v2], [a1, Yv(p2), p2]); q([a1, t1, p1], [a1, t2, p2], [a1, Yv(p2), p2], [a1, Yv(p1), p1]);
      q([a1, G, p2], [a1, t2, p2], [a1 - rec, t2, p2], [a1 - rec, G, p2], sh); q([a1, G, p1], [a1 - rec, G, p1], [a1 - rec, t1, p1], [a1, t1, p1], sh); q([a1 - rec, G, p1], [a1, G, p1], [a1, G + 0.012, p2], [a1 - rec, G + 0.012, p2], K(c, '#c8503c'));
      f.quad(f.b.g, [a1 - rec, G + 0.012, p1], [a1 - rec, G + 0.012, p2], [a1 - rec, t2, p2], [a1 - rec, t1, p1], glassCol(c, '#8fb8bc'), c.on ? 2.4 : 0);
      for (const y of [0.1, 0.21]) if (y < t1 - G - 0.03) fc(c, { cu: a1 - rec, cv: (p1 + p2) / 2, nu: 1, nv: 0, hw: (p1 - p2) / 2 }, -(p1 - p2) / 2, (p1 - p2) / 2, G + y, G + y + 0.01, K(c, '#c8503c'), 0.004);
    }
    // lane line and arrows painted on the slope: up on the right, down on the left
    const um = (a0 + a1) / 2, L = 5 + 2 * c.z, S = (u: number, v: number): V3 => [u, Yv(v) + 0.0025, v], pt = K(c, '#fbf0d4'); for (let i = 0; i < L; i++) { const v = va + ((vb - va) * (i + 0.3)) / L, d = ((va - vb) / L) * 0.42; q(S(um - 0.006, v), S(um + 0.006, v), S(um + 0.006, v - d), S(um - 0.006, v - d), pt); }
    for (const [k, d] of [[0.16, 1], [0.5, 1], [0.84, 1], [0.32, -1], [0.7, -1]]) { const u = um + d * (a1 - a0) * 0.24, v = va + (vb - va) * k, x = 0.028 * s, z = 0.045 * s * d; q(S(u - 0.007 * s, v + Math.abs(z)), S(u + 0.007 * s, v + Math.abs(z)), S(u + 0.007 * s, v - Math.abs(z) * 0.2), S(u - 0.007 * s, v - Math.abs(z) * 0.2), pt); if (d > 0) f.tri(f.b.s, S(u - x, v - z * 0.2), S(u + x, v - z * 0.2), S(u, v - z), pt); else f.tri(f.b.s, S(u - x, v + Math.abs(z)), S(u, v + Math.abs(z) * 1.8), S(u + x, v + Math.abs(z)), pt); }
  } bx(c, [m[2] + 0.004, m[1], U * 0.92, m[1] + 0.2 * V], G, ty - G, '#e4cc9c', '#9a958a');
  { const ho = K(c, '#c8503c'); for (const [u, o] of [[rp[2] - 0.012, 1], [rp[0] + 0.012, -1]]) { const a: V3 = [u, G + 0.001, rp[3]], b: V3 = [u, ty, rp[1]], x = 0.012 * o; const up = 0.032; const q = (p: V3, du: number, dy: number): V3 => [p[0] + du, p[1] + dy, p[2]]; if (o > 0) { f.quad(f.b.s, q(a, x + 0.001, 0), q(b, x + 0.001, 0), q(b, x + 0.001, up), q(a, x + 0.001, up), ho); f.quad(f.b.s, q(b, 0, 0), q(a, 0, 0), q(a, 0, up), q(b, 0, up), ho); f.quad(f.b.s, q(a, 0, up), q(a, x + 0.001, up), q(b, x + 0.001, up), q(b, 0, up), ho); } } }
  if (!c.boarded) for (const k of [0.5, 0.67]) { const v = rp[3] + (rp[1] - rp[3]) * k; car(f, (rp[0] + rp[2]) / 2 + (k > 0.5 ? 1 : -1) * (rp[2] - rp[0]) * 0.24, v, false, K(c, CARS[k > 0.5 ? 1 : 0]), G + (ty - G) * k + 0.018); }
  park(c, [m[0] + 0.08 * s, m[1] + 0.06, m[2] - 0.03, m[3] - 0.3 * s], ty, false); park(c, [m[0] + rr, m[3] - 0.16, m[2] - 0.03, m[3] - 0.04], ty);
  { const w = side([m[2] + 0.004, m[1], U * 0.92, m[1] + 0.2 * V], 1); pane(c, w, -w.hw + 0.02, w.hw - 0.02, G + 0.012, G + 0.13, '#8fb8bc', 2.4, 0.004); for (let q = 0; q < fl(c, 2) - 1; q++) pane(c, w, -w.hw + 0.02, w.hw - 0.02, G + 0.18 + q * FH, G + 0.24 + q * FH, '#4f6a78', 0.6, 0.004); }
  // corner pylon with a globe
  const pu = m[0] + rr * 0.62, pv = m[3] - rr * 0.62; loft(c, ringAt(12, 0.085 * s, pu, pv), ringAt(12, 0.075 * s, pu, pv), ty, ty + 0.13 * s, '#f2dfb4'); for (let i = 0; i < 3; i++) loft(c, ringAt(12, 0.088 * s, pu, pv), ringAt(12, 0.088 * s, pu, pv), ty + (0.03 + i * 0.03) * s, ty + (0.042 + i * 0.03) * s, '#c8503c');
  f.ellipsoid(f.b.s, pu, ty + 0.19 * s, pv, 0.07 * s, 0.07 * s, 0.07 * s, K(c, '#4a90a8'), 12, 8); f.ellipsoid(f.b.s, pu, ty + 0.19 * s, pv, 0.074 * s, 0.01 * s, 0.074 * s, K(c, '#f0c04a'), 12, 3); mcyl(c, pu, pv, ty + 0.255 * s, 0.004 * s, 0.07 * s, '#d9b25a', 0.001, 5);
  // fuel pumps and forecourt
  patch(c, rc(c, -0.95, 0.52, 0.48, 0.95), '#c8baa0'); for (let i = 0; i < 2 + c.z; i++) { const u = -U * 0.6 + i * 0.13 * s; bx(c, [u - 0.012 * s, V * 0.7 - 0.01 * s, u + 0.012 * s, V * 0.7 + 0.01 * s], G + 0.0025, 0.06 * s, '#c8503c'); if (c.on) lamp(c, u, V * 0.7, G + 0.0025 + 0.06 * s, 0.018 * s, 0.018 * s, 0.018 * s, '#fff0d0'); else bx(c, [u - 0.009 * s, V * 0.7 - 0.009 * s, u + 0.009 * s, V * 0.7 + 0.009 * s], G + 0.0025 + 0.06 * s, 0.018 * s, '#f2ead6'); }
  park(c, rc(c, -0.9, 0.78, 0.4, 0.94), G + 0.0025, true, 3 + c.z);
}

/** Lamp maker's trio of building-sized lanterns, square, six-sided and round, on a glazed plinth. */
function giantLanternShowroom(lot: Lot): void {
  const c = mk(lot, 577), { U, V, s } = c;
  ground(c, '#b3a48c'); const b: R = rc(c, -0.9, -0.86, 0.9, 0.5); patch(c, rc(c, -0.95, 0.54, 0.95, 0.95), '#d2bd94');
  const y = G + 0.14; glassBox(c, b, G, 0.125, '#8a6a3c', '#6f94a0', 0.7, 0.13); bx(c, grow(b, 0.016), G + 0.125, 0.015, '#d9a84c', '#a8b07a');
  skylight(c, rc(c, -0.6, 0.02, -0.2, 0.28), y, '#d9a84c', '#8fb8c0', 0.6); skylight(c, rc(c, -0.1, 0.02, 0.2, 0.28), y, '#d9a84c', '#8fb8c0', 0.6);
  const L = (n: number, u: number, v: number, r: number, h: number, frame: string, gl: string, rot: number, bulge: number): void => {
    const R = (k: number): Pt2[] => ringAt(n, r * k, u, v, rot); let q = y + 0.001;
    loft(c, R(1.08), R(1.08), q, q + 0.02 * s, frame); q += 0.02 * s; loft(c, R(0.8), R(0.92), q, q + 0.02 * s, frame); q += 0.02 * s;
    const m = q + h * 0.5; glassLoft(c, R(0.9), R(0.9 + bulge), q, m, gl, 0.75); glassLoft(c, R(0.9 + bulge), R(0.9 + bulge * 0.4), m, q + h, gl, 0.82);
    for (let i = 0; i < (n > 8 ? n / 2 : n); i++) { const a = rot + (i / (n > 8 ? n / 2 : n)) * Math.PI * 2, p = (k: number, yy: number): V3 => [u + Math.cos(a) * r * k, yy, v + Math.sin(a) * r * k]; strut(c, p(0.91, q), p(0.91 + bulge, m), 0.008 * s, frame); strut(c, p(0.91 + bulge, m), p(0.91 + bulge * 0.4, q + h), 0.008 * s, frame); }
    loft(c, R(0.95 + bulge), R(0.95 + bulge), m - 0.007 * s, m + 0.007 * s, frame); q += h; loft(c, R(1.05 + bulge * 0.4), R(0.5), q, q + 0.07 * s, frame); q += 0.07 * s; loft(c, R(0.42), R(0.42), q, q + 0.03 * s, '#e8d8b0'); loft(c, R(0.54), R(0.12), q + 0.03 * s, q + 0.055 * s, frame); q += 0.055 * s;
    const hr = r * 0.36; for (let i = 0; i < 8; i++) { const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2; strut(c, [u + Math.cos(a0) * hr, q + hr * 0.9 + Math.sin(a0) * hr, v], [u + Math.cos(a1) * hr, q + hr * 0.9 + Math.sin(a1) * hr, v], 0.006 * s, '#d9b25a'); }
  };
  L(4, -U * 0.44, -V * 0.36, 0.23 * U * 1.35, 0.2 * s, '#3f7a6c', '#f2c86a', Math.PI / 4, 0.1); L(6, U * 0.3, -V * 0.46, 0.25 * U, 0.29 * s, '#b8482f', '#f6dca0', Math.PI / 6, 0.06); L(14, U * 0.5, V * 0.16, 0.2 * U, 0.12 * s, '#4a6a94', '#f0b0a0', 0, 0.16);
  const w = side(b, 0); sign(c, w, -w.hw * 0.86, -w.hw * 0.14, G + 0.094, G + 0.122, '#8a6a3c', '#ffe6a8', 0.018); door(c, { ...w, cv: w.cv + 0.006 }, w.hw * 0.4, G, 0.045, 0.088, '#b8482f', '#d9a84c');
  for (let i = 0; i < 5 + 2 * c.z; i++) { const u = -U * 0.86 + (i * U * 1.72) / (4 + 2 * c.z), h = 0.08 + 0.05 * hash01(i, c.seed, 5152) * s; mcyl(c, u, V * 0.76, G + 0.0025, 0.004, h, '#6b5a48', 0.004, 5); lamp(c, u, V * 0.76, G + 0.0025 + h, 0.024, 0.026, 0.024, ['#ffd890', '#ffb8a0', '#fff0c8'][i % 3], 2.7); }
  hedge(c, rc(c, -0.94, 0.88, -0.2, 0.94)); hedge(c, rc(c, 0.2, 0.88, 0.94, 0.94));
}

/** Country tractor dealer: big gambrel barn, lean-to parts store, windpump and a row of bright tractors. */
function tractorDealerBarn(lot: Lot): void {
  const c = mk(lot, 587), { f, U, V, s } = c;
  ground(c, '#b8925c'); patch(c, rc(c, -0.96, 0.36, 0.96, 0.96), '#cba86e');
  const u0 = -U * 0.66, u1 = U * 0.36, v0 = -V * 0.92, v1 = V * 0.22, wh = 0.13 + 0.04 * c.z, w = u1 - u0, um = (u0 + u1) / 2, rh = w * 0.42, red = '#b8402f', m: R = [u0, v0, u1, v1];
  bx(c, m, G, wh, red); bx(c, grow(m, 0.006), G, 0.022, '#c9b89a'); const t = G + wh;
  extrude(c, [[u0, t], [u0 + w * 0.15, t + rh * 0.64], [um, t + rh], [u1 - w * 0.15, t + rh * 0.64], [u1, t]], v0, v1, '#7f8f98', red);
  const o = 0.024, th = 0.014; extrude(c, [[u0 - o, t - 0.02], [u0 + w * 0.15 - 0.012, t + rh * 0.64 + th], [um, t + rh + th * 1.3], [u1 - w * 0.15 + 0.012, t + rh * 0.64 + th], [u1 + o, t - 0.02]], v0 - 0.012, v0 + 0.001, '#7f8f98', '#f6ecd4');
  // near roof skin and white barge boards
  const pf: [number, number][] = [[u0 - o, t - 0.02], [u0 + w * 0.15 - 0.012, t + rh * 0.64 + th], [um, t + rh + th * 1.3], [u1 - w * 0.15 + 0.012, t + rh * 0.64 + th], [u1 + o, t - 0.02]];
  for (let i = 0; i < 4; i++) { const a = pf[i], b = pf[i + 1]; f.quad(f.b.s, [a[0], a[1], v1 + 0.03], [b[0], b[1], v1 + 0.03], [b[0], b[1], v0 + 0.001], [a[0], a[1], v0 + 0.001], shade(K(c, '#8fa0aa'), [0.86, 0.95, 1.02, 0.94][i])); strut(c, [a[0], a[1] - 0.004, v1 + 0.026], [b[0], b[1] - 0.004, v1 + 0.026], 0.0085 * s * 0.8, '#fbf0d8'); }
  const wf = side(m, 0), dw = w * 0.2; fc(c, wf, -dw - 0.012, dw + 0.012, G, t - 0.008, K(c, '#fbf0d8'), 0.004); pane(c, wf, -dw, dw, G + 0.004, t - 0.02, '#6f8a90', 0.75, 0.007); for (const d of [-1, 1]) { strut(c, at(wf, d * dw * 0.98, 0.012, G + 0.01), at(wf, d * 0.004, 0.012, t - 0.026), 0.0045, '#fbf0d8'); }
  sb(c, wf, -w * 0.3, w * 0.3, 0, 0.012, t + 0.006, 0.05 * s, '#2f6a4a'); neon(c, wf, -w * 0.26, w * 0.26, t + 0.006 + 0.012 * s, t + 0.006 + 0.038 * s, '#ffe08a', 0.015, 1.2); pane(c, wf, -0.035 * s, 0.035 * s, t + rh * 0.5, t + rh * 0.5 + 0.06 * s, '#5a6a6c', 0.65, 0.004); for (const d of [-1, 1]) { pane(c, wf, d * w * 0.37 - 0.03, d * w * 0.37 + 0.03, G + 0.05, G + 0.11, '#5a6a6c', 0.7); }
  const wr = side(m, 1); for (let i = 0; i < 2 + c.z; i++) { const a = -wr.hw + ((i + 0.5) * 2 * wr.hw) / (2 + c.z); pane(c, wr, a - 0.03, a + 0.03, G + 0.056, G + 0.106, '#5a6a6c', 0.6); }
  for (let i = 0; i < 1 + c.z; i++) { const v = v0 + ((i + 0.5) * (v1 - v0)) / (1 + c.z); bx(c, [um - 0.03 * s, v - 0.03 * s, um + 0.03 * s, v + 0.03 * s], t + rh + 0.004, 0.045 * s, '#fbf0d8'); roof(c, [um - 0.03 * s, v - 0.03 * s, um + 0.03 * s, v + 0.03 * s], t + rh + 0.004 + 0.045 * s, 0.03 * s, '#2f6a4a', { kind: 'hip', overhang: 0.01 }); }
  // lean-to parts store
  const p: R = [u1 + 0.001, v0 + 0.04, U * 0.76, v1 - 0.06]; shed(c, p, bx(c, p, G, 0.11, '#e8c88c'), 0.05, '#8fa0aa', '#e8c88c', 3); const w0 = side(p, 0); door(c, w0, 0, G, 0.034, 0.088, '#2f6a4a'); for (let i = 0; i < 1 + c.z; i++) { const w1 = side(p, 1), a = -w1.hw + ((i + 0.5) * 2 * w1.hw) / (1 + c.z); pane(c, w1, a - 0.04, a + 0.04, G + 0.03, G + 0.086, '#6f8a90', 0.65); }
  // tractors
  const tr = (u: number, v: number, hex: string, k: number, y: number): void => { bx(c, [u - 0.014 * k, v - 0.008 * k, u + 0.014 * k, v + 0.05 * k], y + 0.02 * k, 0.022 * k, hex); bx(c, [u - 0.018 * k, v - 0.044 * k, u + 0.018 * k, v - 0.009 * k], y + 0.02 * k, 0.026 * k, hex); f.box(f.b.g, u, y + 0.046 * k, v - 0.026 * k, 0.03 * k, 0.026 * k, 0.03 * k, K(c, '#8fb0b8')); bx(c, [u - 0.019 * k, v - 0.046 * k, u + 0.019 * k, v - 0.006 * k], y + 0.072 * k, 0.005 * k, '#fbf0d8'); for (const d of [-1, 1]) { f.hcylU(f.b.s, u + d * 0.026 * k - 0.007 * k, u + d * 0.026 * k + 0.007 * k, v - 0.026 * k, y + 0.026 * k, 0.026 * k, K(c, '#4f4a48'), 10, true); f.hcylU(f.b.s, u + d * 0.026 * k - 0.0085 * k, u + d * 0.026 * k + 0.0085 * k, v - 0.026 * k, y + 0.026 * k, 0.012 * k, K(c, '#f0c04a'), 8, true); f.hcylU(f.b.s, u + d * 0.02 * k - 0.005 * k, u + d * 0.02 * k + 0.005 * k, v + 0.038 * k, y + 0.0145 * k, 0.0145 * k, K(c, '#4f4a48'), 8, true); } mcyl(c, u + 0.006 * k, v + 0.026 * k, y + 0.042 * k, 0.003 * k, 0.026 * k, '#6f7a80', 0.003 * k, 5); };
  if (!c.boarded) { const n = 4 + 2 * (c.z - 1), k = 0.75 + 0.3 * c.s; for (let i = 0; i < n; i++) tr(-U * 0.84 + (i * U * 1.5) / (n - 1), V * 0.66, ['#3f8a4a', '#d9402f', '#e8a02c', '#3f7ab0'][i % 4], k, G + 0.0025); }
  // windpump
  const pu = U * 0.84, pv = V * 0.2, ph = 0.36 * s, bs = 0.05 * s; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { strut(c, [pu + a * bs, G, pv + b * bs], [pu + a * 0.008, G + ph, pv + b * 0.008], 0.0045 * s, '#8f9aa0', true); } for (const k of [0.3, 0.6]) { const q = bs * (1 - k) + 0.008 * k; for (const [a, b, d, e] of [[-1, 1, 1, 1], [1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1]]) strut(c, [pu + a * q, G + ph * k, pv + b * q], [pu + d * q, G + ph * k, pv + e * q], 0.003 * s, '#8f9aa0', true); }
  const hr = Math.min(0.085 * s, U - pu + 0.01); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, b = a + 0.3, q = (x: number, k: number): V3 => [pu + Math.cos(x) * hr * k, G + ph + Math.sin(x) * hr * k, pv + 0.022 * s]; f.quad(f.b.s, q(a, 0.3), q(a, 1), q(b, 1), q(b, 0.3), K(c, i % 2 ? '#d9402f' : '#fbf0d8')); f.quad(f.b.s, q(b, 0.3), q(b, 1), q(a, 1), q(a, 0.3), K(c, '#c9b89a')); }
  strut(c, [pu, G + ph, pv + 0.022 * s], [pu, G + ph, pv - 0.08 * s], 0.005 * s, '#8f9aa0', true); f.box(f.b.s, pu, G + ph - 0.02 * s, pv - 0.09 * s, 0.004, 0.044 * s, 0.05 * s, K(c, '#d9402f'));
  tree(c, U * 0.84, -V * 0.8, 0.7 * s); for (let i = 0; i < 2 + c.z; i++) crate(c, U * 0.5 + i * 0.055, V * 0.3, G, '#e0bf5a', 1.1);
}

/* ------------------------------------------------------------------------------------------ */
/* Department stores                                                                            */
/* ------------------------------------------------------------------------------------------ */

/** Closed curve of `n` points, clockwise, radius given by angle. */
const curve = (n: number, fu: (a: number) => number, fv: (a: number) => number): Pt2[] => Array.from({ length: n }, (_, i): Pt2 => { const a = -(i / n) * Math.PI * 2; return [fu(a), fv(a)]; });

/** Stone wings gripping a huge glass drum with an escalator ribbon winding up it. */
function drumAtriumStore(lot: Lot): void {
  const c = mk(lot, 593), { f, U, V, s } = c;
  ground(c, '#b2a48e');
  const n = fl(c, 2), st = '#e2c08a', back = rc(c, -0.94, -0.94, 0.94, -0.2), left = rc(c, -0.94, -0.2, -0.36, 0.6);
  const t = block(c, back, G, n + 1, { w: st, t: '#fbeed0', g: '#4f6f7c', gh: 0.16, bay: 0.2, wf: 0.7, open: [0], plinth: '#8a7458' }); flatRoof(c, back, t, '#fbeed0', '#8f6f5a', 0.03);
  const t2 = block(c, left, G, n, { w: st, t: '#fbeed0', g: '#4f6f7c', gh: 0.16, bay: 0.2, wf: 0.7, open: [0], blind: [2], plinth: '#8a7458' }); flatRoof(c, left, t2, '#fbeed0', '#8f6f5a', 0.03);
  shop(c, side(left, 0), -side(left, 0).hw + 0.02, side(left, 0).hw - 0.02, G, 0.16, { fas: '#b8402f', gl: '#6f98a4', ink: '#ffe6b0' }); 
  // drum
  const r = U * 0.5, cu = U * 0.24, cv = V * 0.06, H = t - G + 0.14 * s, nn = 28;
  glassLoft(c, ringAt(nn, r, cu, cv), ringAt(nn, r, cu, cv), G, G + H, '#8fc0c8', 2.35);
  for (let q = 1; q * FH < H - 0.05; q++) lathe(c, cu, cv, [[r + 0.002, G + q * FH], [r + 0.002, G + q * FH + 0.013]], nn, '#4a5a62');
  for (let i = 0; i < nn; i += 2) { const a = (i / nn) * Math.PI * 2; strut(c, [cu + Math.cos(a) * (r + 0.004), G, cv + Math.sin(a) * (r + 0.004)], [cu + Math.cos(a) * (r + 0.004), G + H, cv + Math.sin(a) * (r + 0.004)], 0.0055 * (0.7 + 0.3 * s), '#fbeed0'); }
  // escalator ribbon
  const N = 40, turns = 1.6, A = (i: number): number => 1.9 - (i / N) * turns * Math.PI * 2, Y = (i: number): number => G + 0.05 + (i / N) * (H - 0.13), P = (i: number, k: number, d: number): V3 => [cu + Math.cos(A(i)) * k, Y(i) + d, cv + Math.sin(A(i)) * k], co = K(c, '#e2543f'), cy = K(c, '#f0b83c');
  for (let i = 0; i < N; i++) { f.quad(f.b.s, P(i, r + 0.03, 0), P(i + 1, r + 0.03, 0), P(i + 1, r + 0.03, 0.036 * s), P(i, r + 0.03, 0.036 * s), co); f.quad(f.b.s, P(i, r + 0.03, 0.036 * s), P(i + 1, r + 0.03, 0.036 * s), P(i + 1, r - 0.004, 0.036 * s), P(i, r - 0.004, 0.036 * s), cy); f.quad(f.b.s, P(i + 1, r + 0.03, 0), P(i, r + 0.03, 0), P(i, r - 0.004, 0), P(i + 1, r - 0.004, 0), co); }
  // crown
  const y = G + H; lathe(c, cu, cv, [[r + 0.02, y - 0.012], [r + 0.045, y + 0.004], [r + 0.045, y + 0.026], [r * 0.8, y + 0.026]], nn, '#fbeed0');
  glassLoft(c, ringAt(nn, r * 0.8, cu, cv), ringAt(nn, r * 0.12, cu, cv), y + 0.026, y + 0.026 + 0.11 * s, '#a8d4d4', 2.4, true); for (let i = 0; i < nn; i += 2) { const a = (i / nn) * Math.PI * 2; strut(c, [cu + Math.cos(a) * r * 0.8, y + 0.028, cv + Math.sin(a) * r * 0.8], [cu + Math.cos(a) * r * 0.12, y + 0.028 + 0.11 * s, cv + Math.sin(a) * r * 0.12], 0.004 * s, '#fbeed0'); }
  mcyl(c, cu, cv, y + 0.13 * s, 0.005 * s, 0.12 * s, '#d9b25a', 0.002, 6);
  const d: S = { cu, cv: cv + r, nu: 0, nv: 1, hw: r }; sb(c, d, -0.1 * s, 0.1 * s, -0.03, 0.07 * s, G + 0.105, 0.022, '#fbeed0'); neon(c, d, -0.085 * s, 0.085 * s, G + 0.109, G + 0.123, '#ffb0a0', 0.07 * s + 0.003, 1.4); pane(c, d, -0.08 * s, 0.08 * s, G + 0.002, G + 0.1, '#5a7c86', 0.85, 0.012);
  for (let i = 0; i < 3 + c.z; i++) planter(c, [-U * 0.86 + i * 0.16 * s, V * 0.82, -U * 0.86 + i * 0.16 * s + 0.09, V * 0.92]); tree(c, U * 0.84, V * 0.84, 0.6 * s); lampAt(c, U * 0.3, V * 0.88); lampAt(c, -U * 0.1, V * 0.74);
}

/** Edwardian drapers' palace: long arcaded fronts meeting in a domed corner clock tower with flags. */
function clockCornerStore(lot: Lot): void {
  const c = mk(lot, 599), { f, U, V, s } = c;
  ground(c, '#aea08c');
  const u1 = U * 0.8, v1 = V * 0.74, r = 0.2 * U, m: R = [-U * 0.94, -V * 0.94, u1 - r * 0.5, v1 - r * 0.5], n = fl(c, 2), w = '#d99a6a', tr = '#fbeed4';
  const A: R = [-U * 0.94, m[1], u1 - r * 0.2, v1], B: R = [m[0], m[1], u1, v1 - r * 0.2];
  // two overlapping bars make the corner recess for the tower
  const ring: Pt2[] = [[B[2], B[3] - r], [B[2], B[1]], [A[0], A[1]], [A[0], A[3]], [A[2] - r, A[3]]];
  loft(c, ring, ring, G, G + 0.15, '#6f3a30', '#6f3a30', false);
  const wa: S = { cu: (A[0] + A[2] - r) / 2, cv: v1, nu: 0, nv: 1, hw: (A[2] - r - A[0]) / 2 }, wb: S = { cu: u1, cv: (B[1] + B[3] - r) / 2, nu: 1, nv: 0, hw: (B[3] - r - B[1]) / 2 };
  for (const q of [wa, wb]) shop(c, q, -q.hw + 0.02, q.hw - 0.015, G, 0.15, { fas: '#6f3a30', fr: '#c89a4c', gl: '#6f929c', ink: '#ffe2a0', aw: ['#2f5f58', '#f6ecd4'] });
  const t = mass(c, () => ring, G + 0.15, FH * n + 0.02, w, '#4f6874', { masonry: true, top: '#8a6a58' });
  const gr = (d: number): Pt2[] => [[B[2] + d, B[3] - r], [B[2] + d, B[1] - d], [A[0] - d, A[1] - d], [A[0] - d, A[3] + d], [A[2] - r, A[3] + d]];
  loft(c, gr(0.02), gr(0.02), t - 0.006, t + 0.014, tr, '#8a6a58'); loft(c, gr(0.004), gr(-0.045), t + 0.014, t + 0.014 + 0.075, '#5f7280', '#7a8890');
  for (const q of [wa, wb]) for (let i = 0; i < 2 + c.z; i++) { const p = -q.hw + ((i + 0.5) * 2 * q.hw) / (2 + c.z); sb(c, q, p - 0.036, p + 0.036, -0.06, -0.002, t + 0.018, 0.062, tr, '#5f7280'); pane(c, q, p - 0.022, p + 0.022, t + 0.03, t + 0.07, '#4f6874', 0.6, 0.0015); strut(c, at(q, p, -0.03, t + 0.08), at(q, p, -0.03, t + 0.08 + 0.09 * s), 0.003, '#d9b25a', true); { const a = at(q, p, -0.03, t + 0.08 + 0.05 * s); f.box(f.b.s, a[0] + 0.021 * s, a[1], a[2], 0.04 * s, 0.03 * s, 0.003, K(c, ['#d9503c', '#f0b83c', '#3f8f80'][i % 3])); } }
  // tower
  const tu = u1 - r * 0.72, tv = v1 - r * 0.72, H = t - G + 0.13 * s, q = Math.PI / 12; cyl(c, tu, tv, G, r, 0.15, '#6f3a30', r, 12); for (let i = 0; i < n; i++) { const y = G + 0.15 + i * FH; for (let k = 0; k < 12; k++) { const a = q * 2 * k + q, fw: S = { cu: tu + Math.cos(a) * r * Math.cos(q), cv: tv + Math.sin(a) * r * Math.cos(q), nu: Math.cos(a), nv: Math.sin(a), hw: r * Math.sin(q) }; if (Math.cos(a) + Math.sin(a) > 0.1) pane(c, fw, -fw.hw * 0.62, fw.hw * 0.62, y + 0.024, y + 0.09, '#4f6874', 0.7, 0.004); } }
  loft(c, ringAt(12, r, tu, tv), ringAt(12, r, tu, tv), G + 0.15, G + H, w); loft(c, ringAt(12, r * 1.06, tu, tv), ringAt(12, r * 1.06, tu, tv), G + 0.142, G + 0.158, tr); loft(c, ringAt(12, r * 1.1, tu, tv), ringAt(12, r * 1.1, tu, tv), G + H, G + H + 0.022, tr);
  const y = G + H + 0.022, ck: R = [tu - r * 0.72, tv - r * 0.72, tu + r * 0.72, tv + r * 0.72]; bx(c, ck, y, 0.15 * s, tr); for (const d of [0, 1, 2, 3]) { const k = side(ck, d); disc(c, k, 0, y + 0.076 * s, Math.min(r * 0.6, 0.064 * s), '#c89a4c', 0.004); disc(c, k, 0, y + 0.076 * s, Math.min(r * 0.52, 0.056 * s), '#fff2cc', 0.006, 1); strut(c, at(k, 0, 0.0085, y + 0.076 * s), at(k, 0, 0.0085, y + 0.112 * s), 0.0025 * s, '#4a3a34'); strut(c, at(k, 0, 0.0085, y + 0.076 * s), at(k, 0.024 * s, 0.0085, y + 0.066 * s), 0.0025 * s, '#4a3a34'); }
  bx(c, grow(ck, 0.012), y + 0.15 * s, 0.014, '#c89a4c'); f.dome(f.b.s, tu, y + 0.15 * s + 0.014, tv, r * 0.74, K(c, '#4f9a84'), 12, 5, 1.15); cyl(c, tu, tv, y + 0.15 * s + 0.01 + r * 0.82, r * 0.18, 0.05 * s, tr, r * 0.16, 8); mcyl(c, tu, tv, y + 0.2 * s + r * 0.82, 0.006 * s, 0.09 * s, '#d9b25a', 0.001, 6);
  const dg: S = { cu: tu + r * 0.7071 * Math.cos(q), cv: tv + r * 0.7071 * Math.cos(q), nu: Math.SQRT1_2, nv: Math.SQRT1_2, hw: r * Math.sin(q) }; pane(c, dg, -dg.hw * 0.8, dg.hw * 0.8, G + 0.004, G + 0.11, '#6f929c', 0.85, r * 0.045);
  skylight(c, rc(c, -0.6, -0.6, 0.2, -0.3), t + 0.0895, tr, '#8fb8c0', 0.6);
  for (let i = 0; i < 2 + c.z; i++) lampAt(c, -U * 0.8 + (i * U * 1.4) / (1 + c.z), V * 0.92); tree(c, U * 0.9, V * 0.9, 0.45 * s);
}

/** High-tech store wearing its glass escalator tubes, bright ducts and trusses on the outside. */
function escalatorTubeStore(lot: Lot): void {
  const c = mk(lot, 601), { f, U, V, s } = c;
  ground(c, '#aaa396');
  const m: R = rc(c, -0.86, -0.92, 0.72, 0.28), n = 2 + c.z, fh = 0.125, H = n * fh, wf = side(m, 0), wr = side(m, 1);
  for (let i = 0; i < n; i++) { glassBox(c, m, G + i * fh, fh - 0.012, '#f2ead4', i % 2 ? '#6f98a8' : '#86aeb8', 0.5 - i * 0.04, 0.16); bx(c, grow(m, 0.02), G + (i + 1) * fh - 0.012, 0.012, '#f2ead4'); }
  const t = G + H; bx(c, grow(m, -0.01), t, 0.02, '#8f9a98', '#9aa87a');
  // exoskeleton
  for (const w of [wf, wr]) { const k = 3 + c.z; for (let i = 0; i <= k; i++) { const a = -w.hw + (2 * w.hw * i) / k; strut(c, at(w, a, 0.05, G), at(w, a, 0.05, t + 0.03), 0.009, '#f2ead4'); for (let j = 1; j <= n; j++) strut(c, at(w, a, 0, G + j * fh - 0.006), at(w, a, 0.05, G + j * fh - 0.006), 0.005, '#f2ead4'); if (w === wr && i < k) for (let j = 0; j < n; j++) strut(c, at(w, a, 0.05, G + (j + (i % 2 ? 1 : 0)) * fh), at(w, a + (2 * w.hw) / k, 0.05, G + (j + (i % 2 ? 0 : 1)) * fh), 0.0035, '#c8c2b0', true); } }
  // escalator tubes zig-zag over the front
  const tr = 0.032 * (0.7 + 0.3 * s), off = 0.09 + tr, gl = glassCol(c, '#f0a890'), e = c.on ? 0.8 : 0;
  const tube = (a: V3, b: V3): void => { const N = 7, dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L; const P = (o: V3, i: number): V3 => { const q = (i / N) * Math.PI * 2; return [o[0] + nx * Math.cos(q) * tr, o[1] + ny * Math.cos(q) * tr, o[2] + Math.sin(q) * tr]; }; for (let i = 0; i < N; i++) f.quad(f.b.g, ...(dx > 0 ? [P(a, i + 1), P(b, i + 1), P(b, i), P(a, i)] : [P(a, i), P(b, i), P(b, i + 1), P(a, i + 1)]) as [V3, V3, V3, V3], i % 2 ? gl : shade(gl, 0.92), e); const k = Math.max(2, Math.round(L / 0.15)); for (let j = 0; j <= k; j++) { const o: V3 = [a[0] + (dx * j) / k, a[1] + (dy * j) / k, a[2]]; for (let i = 0; i < N; i++) { const p = P(o, i), q = P(o, i + 1); strut(c, [p[0], p[1], o[2] + (p[2] - o[2]) * 1.06], [q[0], q[1], o[2] + (q[2] - o[2]) * 1.06], 0.004, '#d9402f'); } } };
  for (let i = 0; i < n; i++) { const d = i % 2 ? -1 : 1, y0 = G + i * fh + tr + 0.012, y1 = y0 + fh; const a: V3 = [-d * wf.hw * 0.76 + wf.cu, y0, m[3] + off], b: V3 = [d * wf.hw * 0.76 + wf.cu, i < n - 1 ? y1 : t + 0.02, m[3] + off]; tube(a, b); if (i < n - 1) bx(c, [b[0] - tr * 1.4, m[3] + 0.02, b[0] + tr * 1.4, m[3] + off + tr * 1.3], y1 - tr - 0.008, tr * 2.3, '#d9402f', '#f0c04a'); }
  // ducts up the side and on the roof
  const cols = ['#3f7ac0', '#3f9a5a', '#f0b83c', '#3f7ac0', '#3f9a5a'], kd = 2 + c.z; for (let i = 0; i < kd; i++) { const v = m[1] + ((i + 0.5) * (m[3] - m[1])) / kd, r = 0.026 * (0.7 + 0.3 * s), u = m[2] + 0.075 + r; cyl(c, u, v, G, r, H + 0.05 * s, cols[i % 5], r, 9); f.ellipsoid(f.b.s, u, G + H + 0.05 * s, v, r * 1.04, r * 1.04, r * 1.04, K(c, cols[i % 5]), 9, 5); f.hcylU(f.b.s, m[2] - 0.16 * s, u, v, G + H + 0.05 * s, r * 0.98, K(c, cols[i % 5]), 9, true); }
  for (let i = 0; i < 2 + c.z; i++) { const u = m[0] + 0.1 * s + i * 0.17 * s; if (u > m[2] - 0.3 * s) break; cyl(c, u, m[1] + 0.1 * s, t + 0.02, 0.028 * s, 0.08 * s, '#f2ead4', 0.028 * s, 9); cyl(c, u, m[1] + 0.1 * s, t + 0.02 + 0.08 * s, 0.03 * s, 0.03 * s, '#f2ead4', 0.055 * s, 9, '#5f6a70'); }
  skylight(c, [(m[0] + m[2]) / 2 - 0.16 * s, m[1] + 0.3 * s * (c.z > 1 ? 1 : 0.9), (m[0] + m[2]) / 2 + 0.12 * s, m[1] + 0.44 * s], t + 0.02, '#f2ead4', '#8fb8c0', 0.5);
  const cr: V3 = [m[0] + 0.12 * s, t + 0.02, m[3] - 0.14 * s]; mbx(c, [cr[0] - 0.012 * s, cr[2] - 0.012 * s, cr[0] + 0.012 * s, cr[2] + 0.012 * s], t + 0.02, 0.2 * s, '#e8b03c'); strut(c, [cr[0] - 0.06 * s, t + 0.2 * s, cr[2]], [cr[0] + 0.26 * s, t + 0.2 * s, cr[2]], 0.008 * s, '#e8b03c');
  // sunken forecourt
  terrace(c, rc(c, -0.9, 0.68, 0.9, 0.95), G, ['#3f7ac0', '#f0b83c', '#d9402f']); tree(c, U * 0.86, V * 0.5, 0.55 * s);
}

/** Moderne store with rounded bands and a palm-filled glass winter garden across its roof. */
function winterGardenStore(lot: Lot): void {
  const c = mk(lot, 607), { f, U, V, s } = c;
  ground(c, '#b3a58e');
  const m: R = rc(c, -0.92, -0.92, 0.92, 0.56), n = fl(c, 2), rr = 0.3 * U;
  const ring = (d: number): Pt2[] => { const p: Pt2[] = []; for (const [cu, cv, a] of [[m[2] - rr, m[3] - rr, Math.PI / 2], [m[2] - 0.03, m[1] + 0.03, 0], [m[0] + 0.03, m[1] + 0.03, -Math.PI / 2], [m[0] + rr, m[3] - rr, -Math.PI]]) { const q = Math.abs(cv - (m[3] - rr)) < 1e-6 ? rr : 0.03, k = q === rr ? 6 : 1; for (let i = 0; i <= k; i++) { const b = a - (i / k) * (Math.PI / 2); p.push([cu + Math.cos(b) * (q + d), cv + Math.sin(b) * (q + d)]); } } return p; };
  loft(c, ring(-0.027), ring(-0.027), G, G + 0.15, '#3f5f68', '#3f5f68', false); glassLoft(c, ring(-0.012), ring(-0.012), G + 0.022, G + 0.128, '#7fa8b0', 0.8); loft(c, ring(-0.006), ring(-0.006), G, G + 0.022, '#3f7a6c', '#3f7a6c');
  loft(c, ring(0.05), ring(0.05), G + 0.128, G + 0.146, '#f6e6c0', '#d9c79a'); const y = G + 0.146, t = mass(c, () => ring(0), y, FH * n, '#f0d8a4', '#4f7078', { n });
  for (let i = 0; i <= n; i++) loft(c, ring(0.014), ring(0.014), y + i * FH + (i ? -0.02 : 0.004), y + i * FH + (i ? -0.004 : 0.016), i === n ? '#3f7a6c' : '#e88a5a', '#d9c79a');
  loft(c, ring(0.004), ring(0.004), t, t + 0.022, '#f6e6c0', '#a8a07c');
  // winter garden
  const g: R = [m[0] + 0.12 * U, m[1] + 0.1 * V, m[2] - 0.12 * U, m[3] - 0.36 * V], yg = t + 0.022, wh = 0.09 * s; bx(c, grow(g, 0.012), yg, 0.02, '#3f7a6c'); glassBox(c, g, yg + 0.02, wh, '#fbf2dc', '#9ad0bc', 0.65, 0.1); vault(c, grow(g, 0.006), yg + 0.02 + wh, 0.13 * s, true, '#a8d8c8', '#fbf2dc', 0.6, '#9ad0bc', 12);
  const um = (g[0] + g[2]) / 2, vm = (g[1] + g[3]) / 2; cyl(c, um, vm, yg + 0.02 + wh + 0.1 * s, 0.11 * s, 0.06 * s, '#fbf2dc', 0.11 * s, 12); f.dome(f.b.g, um, yg + 0.02 + wh + 0.16 * s, vm, 0.115 * s, glassCol(c, '#a8d8c8'), 12, 4, 0.8, c.on ? 0.7 : 0); mcyl(c, um, vm, yg + wh + 0.265 * s, 0.004 * s, 0.05 * s, '#d9b25a', 0.001, 5);
  // roof terrace with palms, front pylon with neon stripe
  for (let i = 0; i < 4 + 2 * c.z; i++) { const u = -U * 0.66 + (i * U * 1.32) / (3 + 2 * c.z), v = m[3] - 0.2 * V, h = 0.09 * s; if (Math.abs(u) < 0.09 * s) continue; f.cyl(f.b.s, u, yg, v, 0.006 * s, h, K(c, '#9a7a4c'), 5, 0.004 * s); for (let k = 0; k < 6; k++) { const a = k * 1.047; strut(c, [u, yg + h, v], [u + Math.cos(a) * 0.045 * s, yg + h - 0.012 * s, v + Math.sin(a) * 0.045 * s], 0.005 * s, '#4f9a45'); } }
  const p: R = [-0.05 * s, m[3] - 0.05, 0.05 * s, m[3] + 0.058]; bx(c, p, G, t - G + 0.17 * s, '#f6e6c0'); const pw = side(p, 0); for (const d of [-0.028, 0, 0.028]) neon(c, pw, d * s - 0.005 * s, d * s + 0.005 * s, G + 0.17, t + 0.14 * s, '#ff9a80', 0.004, 1.2); door(c, pw, 0, G, 0.036 * s, 0.1, '#3f7a6c', '#e88a5a');
  terrace(c, rc(c, -0.92, 0.72, -0.16, 0.95), G, ['#e88a5a', '#f6ecd4']); for (let i = 0; i < 2 + c.z; i++) planter(c, [U * 0.18 + i * 0.13 * s, V * 0.8, U * 0.18 + i * 0.13 * s + 0.08, V * 0.9]);
}

/** Store with a funfair on the roof: big wheel, carousel and helter-skelter under strings of lights. */
function rooftopFairStore(lot: Lot): void {
  const c = mk(lot, 613), { f, U, V, s } = c;
  ground(c, '#b2a088');
  const m: R = rc(c, -0.92, -0.92, 0.92, 0.6), n = fl(c, 2), t = block(c, m, G, n, { w: '#c8745a', t: '#fbeed0', g: '#4f6a78', gh: 0.16, bay: 0.22, wf: 0.66, open: [0, 1], plinth: '#7a5548' });
  for (const d of [0, 1]) { const w = side(m, d); shop(c, w, -w.hw + 0.02, w.hw - 0.02, G, 0.16, { fas: '#2f5f68', gl: '#6f98a4', ink: '#ffe2a0', aw: ['#f0b83c', '#fbf2dc'] }); for (let i = 0; i <= 3 + c.z; i++) { const a = -w.hw + 0.014 + (i * (2 * w.hw - 0.028)) / (3 + c.z); sb(c, w, a - 0.013, a + 0.013, 0, 0.012, G + 0.162, t - G - 0.19, '#fbeed0'); } }
  flatRoof(c, m, t, '#fbeed0', '#c8a878', 0.04, false); const y = t + 0.0045;
  // big wheel
  const r = 0.27 * s * (c.z === 1 ? 0.8 : 1), wu = -U * 0.36, wv = -V * 0.42, wy = y + r + 0.07 * s, N = 16; for (const d of [-0.02, 0.02]) wheel(c, wu, wy, wv + d * s, r, 0.006 * s, '#fbf2dc', 8, N, false, '#d9503c'); for (let i = 0; i < N; i += 2) { const a = (i / N) * Math.PI * 2, u = wu + Math.cos(a) * r, yy = wy + Math.sin(a) * r; strut(c, [u, yy, wv - 0.02 * s], [u, yy, wv + 0.02 * s], 0.004 * s, '#8a8f94'); f.box(f.b.s, u, yy - 0.048 * s, wv, 0.036 * s, 0.03 * s, 0.03 * s, K(c, ['#d9503c', '#f0b83c', '#3f9a86', '#4a86c0'][(i / 2) % 4])); f.box(f.b.s, u, yy - 0.014 * s, wv, 0.042 * s, 0.006 * s, 0.036 * s, K(c, '#fbf2dc')); } 
  for (const d of [-1, 1]) for (const e of [-1, 1]) strut(c, [wu, wy, wv + d * 0.034 * s], [wu + e * 0.13 * s, y, wv + d * 0.06 * s], 0.009 * s, '#2f5f68'); strut(c, [wu, wy, wv - 0.045 * s], [wu, wy, wv + 0.045 * s], 0.013 * s, '#f0b83c'); if (c.on) for (let i = 0; i < N; i++) { const a = ((i + 0.5) / N) * Math.PI * 2; lamp(c, wu + Math.cos(a) * r * 0.985, wv + 0.028 * s, wy + Math.sin(a) * r * 0.985 - 0.005 * s, 0.01 * s, 0.01 * s, 0.006 * s, '#ffd890', 2.7); }
  // carousel
  const cu = U * 0.46, cv = V * 0.12, cr = 0.15 * s; cyl(c, cu, cv, y, cr, 0.012 * s, '#d9503c', cr, 16, '#e8c890'); cyl(c, cu, cv, y + 0.012 * s, cr * 0.3, 0.085 * s, '#fbf2dc', cr * 0.3, 10); lathe(c, cu, cv, [[cr * 1.06, y + 0.09 * s], [cr * 1.06, y + 0.108 * s], [0.002, y + 0.18 * s]], 16, '#d9503c', { hex2: '#fbf2dc' }); lathe(c, cu, cv, [[0.002, y + 0.0899 * s], [cr * 1.06, y + 0.0899 * s]], 16, '#c8a060'); mcyl(c, cu, cv, y + 0.175 * s, 0.004 * s, 0.04 * s, '#d9b25a', 0.001, 5);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, u = cu + Math.cos(a) * cr * 0.76, v = cv + Math.sin(a) * cr * 0.76; mcyl(c, u, v, y + 0.012 * s, 0.0025 * s, 0.078 * s, '#d9b25a', 0.0025 * s, 4); f.box(f.b.s, u, y + (0.034 + 0.01 * (i % 2)) * s, v, 0.014 * s, 0.016 * s, 0.034 * s, K(c, ['#fbf2dc', '#8a5a3c', '#e8b03c', '#4a4a50'][i % 4])); if (c.on) lamp(c, cu + Math.cos(a + 0.39) * cr * 1.07, cv + Math.sin(a + 0.39) * cr * 1.07, y + 0.095 * s, 0.009 * s, 0.009 * s, 0.009 * s); }
  // helter-skelter
  const hu = U * 0.6, hv = -V * 0.58, hr = 0.062 * s, hh = 0.26 * s; for (let i = 0; i < 6; i++) { const k0 = 1 - i * 0.07, k1 = 1 - (i + 1) * 0.07; loft(c, ringAt(12, hr * k0, hu, hv), ringAt(12, hr * k1, hu, hv), y + (hh * i) / 6, y + (hh * (i + 1)) / 6, i % 2 ? '#fbf2dc' : '#d9503c', undefined, i === 5); } cyl(c, hu, hv, y + hh, hr * 0.8, 0.07 * s, '#f0b83c', 0.003, 12);
  const M = 34, P = (i: number, k: number, d: number): V3 => { const a = 0.6 - (i / M) * Math.PI * 5, q = hr * (1 - (1 - i / M) * 0.4) + k; return [hu + Math.cos(a) * q, y + hh * (0.96 - (i / M) * 0.94) + d, hv + Math.sin(a) * q]; }; for (let i = 0; i < M; i++) { const cc = K(c, '#3f8fc0'); f.quad(f.b.s, P(i, 0, 0), P(i, 0.026 * s, 0), P(i + 1, 0.026 * s, 0), P(i + 1, 0, 0), cc); f.quad(f.b.s, P(i + 1, 0, 0), P(i + 1, 0.026 * s, 0), P(i, 0.026 * s, 0), P(i, 0, 0), cc); f.quad(f.b.s, P(i, 0.026 * s, -0.004 * s), P(i + 1, 0.026 * s, -0.004 * s), P(i + 1, 0.026 * s, 0.013 * s), P(i, 0.026 * s, 0.013 * s), K(c, '#f0b83c')); f.quad(f.b.s, P(i + 1, 0.026 * s, -0.004 * s), P(i, 0.026 * s, -0.004 * s), P(i, 0.026 * s, 0.013 * s), P(i + 1, 0.026 * s, 0.013 * s), K(c, '#f0b83c')); }
  // kiosks, string lights, sign
  for (let i = 0; i < 2 + c.z; i++) stall(c, -U * 0.7 + i * 0.16 * s, V * 0.4, y, ['#d9503c', '#3f8fc0', '#f0b83c'][i % 3], '#fbf2dc', 0.7 + 0.2 * s); for (const a of [-0.84, 0.84]) bx(c, [a * U - 0.004, V * 0.52 - 0.004, a * U + 0.004, V * 0.52 + 0.004], y, 0.14 * s, '#8a5a3c'); bulbs(c, [-U * 0.84, y + 0.14 * s, V * 0.52], [U * 0.84, y + 0.14 * s, V * 0.52], 10 + 5 * c.z);
  const wf = side(m, 0); sign(c, wf, -U * 0.36, U * 0.36, t - 0.012, t + 0.05 * s, '#2f5f68', '#ffd890', 0.016, 1.3);
  tree(c, -U * 0.84, V * 0.84, 0.55 * s); tree(c, U * 0.84, V * 0.84, 0.55 * s); lampAt(c, 0, V * 0.86);
}

/** Free-form store whose floors ripple out as pale ribbons with planting between them. */
function rippleRibbonStore(lot: Lot): void {
  const c = mk(lot, 617), { f, U, V, s } = c;
  ground(c, '#b6a78e'); patch(c, rc(c, -0.96, -0.96, 0.96, 0.96), '#d3c29c');
  const n = 3 + c.z, fh = 0.115, N = 44, cv = -V * 0.06;
  const R = (k: number, d: number): Pt2[] => { const q = 1 - k * 0.055, sq = (x: number): number => Math.sign(x) * Math.abs(x) ** 0.72, w = (a: number): number => 1 + 0.075 * Math.sin(a * 5 + k * 0.9) + 0.03 * Math.sin(a * 3 - k * 1.3); return curve(N, (a) => sq(Math.cos(a)) * (U * 0.83 * q * w(a) + d), (a) => cv + sq(Math.sin(a)) * (V * 0.75 * q * w(a) + d)).map(([u, v]): Pt2 => [Math.max(-U, Math.min(U, u)), Math.max(-V, Math.min(V, v))]); };
  for (let k = 0; k < n; k++) {
    const y = G + 0.0025 + k * fh; glassLoft(c, R(k, -0.05), R(k + 0.4, -0.05), y, y + fh - 0.036, k % 2 ? '#7fa8a8' : '#6f98a8', 2.4 - (0.2 * k) / (n - 1));
    loft(c, R(k + 0.5, -0.012), R(k + 0.7, 0.014), y + fh - 0.036, y + fh - 0.018, '#e8c48a', '#e8c48a', false); loft(c, R(k + 0.7, 0.014), R(k + 0.8, 0.006), y + fh - 0.018, y + fh, '#fbeccb', k === n - 1 ? '#8fae5c' : '#d9c396');
    if (k < n - 1) { const p = R(k + 0.8, -0.018); for (let i = 1; i < N; i += 3) if (hash01(i, k + c.seed, 5153) > 0.35) f.dome(f.b.s, p[i][0], y + fh, p[i][1], 0.017 * (0.8 + 0.2 * s), K(c, i % 2 ? '#5f9a45' : '#8fb84a'), 6, 2, 1.1); }
  }
  const y = G + 0.0025 + n * fh; const ov = (k: number, q: number): Pt2[] => curve(20, (a) => -U * 0.05 + Math.cos(a) * U * k, (a) => cv - V * 0.05 + Math.sin(a) * V * q); loft(c, ov(0.36, 0.28), ov(0.36, 0.28), y, y + 0.02, '#fbeccb'); glassLoft(c, ov(0.33, 0.25), ov(0.12, 0.08), y + 0.02, y + 0.09 * s, '#a8d4c8', 2.35, true);
  for (const [a, b] of [[0.42, 0.18], [-0.48, 0.2], [0.44, -0.3], [-0.5, -0.34]]) tree(c, a * U, cv + b * V, 0.4 * s, false, y);
  const w: S = { cu: 0, cv: V * 0.74, nu: 0, nv: 1, hw: 0.1 * s }; bx(c, [-0.13 * s, V * 0.5, 0.13 * s, V * 0.8], G + 0.12, 0.014, '#e8735a'); for (const d of [-1, 1]) mcyl(c, d * 0.11 * s, V * 0.77, G + 0.0025, 0.005, 0.118, '#fbeccb', 0.005, 6); neon(c, { ...w, cv: V * 0.8 }, -0.09 * s, 0.09 * s, G + 0.122, G + 0.132, '#ffc0a8', 0.003, 1.3);
  for (const [a, b] of [[-0.86, 0.86], [0.86, 0.86], [0.88, -0.88], [-0.88, -0.88]]) tree(c, a * U, b * V, 0.5 * s, false, G + 0.0025); for (const d of [-1, 1]) { detail(f, () => bench(f, d * U * 0.4, V * 0.9, true)); }
}

/* ------------------------------------------------------------------------------------------ */
/* Banks                                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** Savings bank built as three stacks of giant milled coins over a glass hall. */
function coinStackBank(lot: Lot): void {
  const c = mk(lot, 619), { U, V, s } = c;
  ground(c, '#a9a08e'); const b: R = rc(c, -0.9, -0.88, 0.9, 0.52); const y = G + 0.15; glassBox(c, b, G, 0.13, '#5a5a50', '#6f98a0', 0.2, 0.13); bx(c, grow(b, 0.03), G + 0.13, 0.02, '#f2e4c0', '#a8b080');
  const stack = (u: number, v: number, r: number, n: number, hex: string, hi: string, sd: number): void => {
    const h = 0.056 * (0.75 + 0.25 * s);
    for (let i = 0; i < n; i++) {
      const du = (hash01(i, sd, 5154) - 0.5) * 0.05 * U, dv = (hash01(i, sd, 5155) - 0.5) * 0.05 * V, q = y + 0.0005 + i * h, N = 20;
      loft(c, ringAt(N, r, u + du, v + dv), ringAt(N, r, u + du, v + dv), q, q + h * 0.88, hex, hi); loft(c, ringAt(N, r * 0.93, u + du, v + dv), ringAt(N, r * 0.93, u + du, v + dv), q + h * 0.88, q + h, shadeHex(hex), shadeHex(hex), i === n - 1);
      for (let k = 0; k < N; k++) { const w = facet(u + du, v + dv, r, N, k); if (w.nu + w.nv > -0.4) { sb2(c, w, h * 0.12, h * 0.76, q, hi); if (i % 2 === 0) pane(c, w, -w.hw * 0.72, w.hw * 0.72, q + h * 0.2, q + h * 0.68, '#4f6a72', hash01(k, i + sd, 5156) > 0.35 ? 0.2 : 0.14, 0.003); } }
      if (i === n - 1) { const t = q + h; loft(c, ringAt(N, r * 0.78, u + du, v + dv), ringAt(N, r * 0.78, u + du, v + dv), t, t + 0.01, hi, hex); for (const [a, e] of [[-0.34, 0.12], [-0.06, 0.12], [0.22, 0.12]]) mbx(c, [u + du + a * r, v + dv - r * 0.42, u + du + (a + e) * r, v + dv + r * 0.42], t + 0.01, 0.012 * s, shadeHex(hex)); }
    }
  };
  stack(-U * 0.42, -V * 0.32, U * 0.4, 5 + 2 * c.z, '#d9a43c', '#f3cc6a', 1); stack(U * 0.46, -V * 0.42, U * 0.33, 3 + c.z, '#b9c0c0', '#dfe4e0', 2); stack(U * 0.38, V * 0.2, U * 0.24, 2 + (c.z > 1 ? 1 : 0), '#c8764a', '#e8a070', 3);
  const w = side(b, 0); sign(c, w, -w.hw * 0.42, w.hw * 0.42, G + 0.1, G + 0.127, '#5a5a50', '#ffe29a', 0.036, 1.1); door(c, { ...w, cv: w.cv + 0.004 }, 0, G, 0.05, 0.09, '#d9a43c', '#5a5a50');
  for (let i = 0; i < 4 + 2 * c.z; i++) { const u = -U * 0.84 + (i * U * 1.68) / (3 + 2 * c.z); if (Math.abs(u) < 0.09) continue; cyl(c, u, V * 0.8, G, 0.034 * (0.7 + 0.3 * s), 0.014, '#d9a43c', 0.034 * (0.7 + 0.3 * s), 12, '#f3cc6a'); cyl(c, u, V * 0.8, G + 0.014, 0.03 * (0.7 + 0.3 * s), 0.012, '#b9c0c0', 0.03 * (0.7 + 0.3 * s), 12, '#dfe4e0'); } tree(c, -U * 0.86, V * 0.64, 0.4 * s);
}
const shadeHex = (h: string): string => ({ '#d9a43c': '#a8782c', '#b9c0c0': '#8a9494', '#c8764a': '#9a5434' })[h] ?? h;
/** Pair of thin milling ribs at a facet edge. */
function sb2(c: C, w: S, a: number, b: number, q: number, hex: string): void { detail(c.f, () => fc(c, w, -w.hw, -w.hw * 0.78, q + a, q + b, K(c, hex), 0.0015)); }

/** Weatherboarded farmers' co-operative hall with a stepped front, deep porch, weighbridge hut and wheat-sheaf sign. */
function farmersCreditHall(lot: Lot): void {
  const c = mk(lot, 631), { f, U, V, s } = c;
  ground(c, '#b39464'); patch(c, rc(c, -0.96, 0.44, 0.96, 0.96), '#cbab74');
  const m: R = rc(c, -0.7, -0.92, 0.44, 0.24), n = fl(c, 1), t = block(c, m, G, n, { w: '#eedfb8', t: '#5f7a4a', g: '#4f6670', gh: 0.17, open: [0], noCor: true, plinth: '#9a8a72', wh: 0.08 }), um = (m[0] + m[2]) / 2, w = m[2] - m[0];
  roof(c, m, t, w * 0.34, '#6f8a5c', { ridgeU: false, wall: '#eedfb8', trim: '#fbf2dc' });
  detail(f, () => { for (let i = 1; i < Math.round((t - G) / 0.028); i++) sb(c, side(m, 1), -side(m, 1).hw, side(m, 1).hw, -0.002, 0.002, G + i * 0.028 - 0.0012, 0.0024, '#d3c194'); });
  // stepped false front
  const ft = (k: number, y: number, h: number): R => { const r: R = [um - w * k, m[3], um + w * k, m[3] + 0.034]; bx(c, r, y, h, '#f6e8c4', '#5f7a4a'); return r; };
  const F = ft(0.53, G, t - G + 0.05 * s); ft(0.36, t + 0.05 * s, 0.075 * s); const top = ft(0.19, t + 0.125 * s, 0.07 * s); const wf = side(F, 0);
  for (const [k, y] of [[0.54, t + 0.05 * s], [0.37, t + 0.125 * s], [0.2, t + 0.195 * s]]) bx(c, [um - w * k, m[3] - 0.008, um + w * k, m[3] + 0.044], y - 0.002, 0.014, '#5f7a4a');
  sign(c, wf, -w * 0.34, w * 0.34, t, t + 0.044 * s, '#5f7a4a', '#ffe6a0', 0.004, 1.1);
  // wheat sheaf emblem
  const ty = t + 0.13 * s, tw = side(top, 0); for (let i = -3; i <= 3; i++) { const q = at(tw, 0, 0.008, ty + 0.006 * s), e = at(tw, i * 0.011 * s, 0.008, ty + (0.052 - Math.abs(i) * 0.004) * s); strut(c, q, e, 0.003 * s, '#d9a43c'); f.ellipsoid(f.b.s, e[0], e[1], e[2], 0.005 * s, 0.009 * s, 0.004 * s, K(c, '#e8b84a'), 6, 4); } 
  // porch with columns, door, bench windows
  const pr: R = [um - w * 0.53, m[3] + 0.034, um + w * 0.53, m[3] + 0.034 + 0.13 * s]; bx(c, pr, G + 0.0025, 0.02, '#a8764a', '#c89a64'); posts(c, grow(pr, -0.006), G + 0.0225, 0.105, '#fbf2dc', 0.17 * (0.7 + 0.3 * s), 0.016, [0, 1, 3]); shed(c, [pr[0], pr[1] + 0.001, pr[2], pr[3]], G + 0.1275, 0.035, '#6f8a5c', '#fbf2dc', 2);
  door(c, wf, 0, G + 0.0225, 0.042, 0.095, '#5f7a4a', '#fbf2dc'); for (let i = 0; i < 2 + 2 * (c.z - 1); i++) { const k = 1 + (c.z - 1), d = i < k ? -1 : 1, p = d * (0.09 + ((i % k) + 0.4) * ((w * 0.5 - 0.1) / k)); fc(c, wf, p - 0.034, p + 0.034, G + 0.034, G + 0.112, K(c, '#5f7a4a'), 0.004); pane(c, wf, p - 0.026, p + 0.026, G + 0.041, G + 0.105, '#5a7078', 0.7, 0.007); }
  // bell cupola
  const cu: R = [um - 0.05 * s, -V * 0.5 - 0.05 * s, um + 0.05 * s, -V * 0.5 + 0.05 * s], cy = t + w * 0.34 - 0.02; bx(c, cu, cy, 0.05 * s, '#fbf2dc'); posts(c, cu, cy + 0.05 * s, 0.055 * s, '#fbf2dc', 0.2, 0.014 * s); cyl(c, um, -V * 0.5, cy + 0.062 * s, 0.022 * s, 0.03 * s, '#d9a43c', 0.01 * s, 9); roof(c, cu, cy + 0.105 * s, 0.07 * s, '#6f8a5c', { kind: 'hip', trim: '#fbf2dc', overhang: 0.014 }); chim(c, m[0] + 0.1, -V * 0.7, t + 0.03, w * 0.2 + 0.05, '#b8694a');
  // weighbridge hut and wagon with sacks
  const h: R = rc(c, 0.58, -0.7, 0.94, -0.3), ht = bx(c, h, G, 0.11, '#c8743f'); roof(c, h, ht, 0.09 * s, '#6f8a5c', { ridgeU: false, wall: '#c8743f', trim: '#fbf2dc' }); pane(c, side(h, 0), -0.03 * s, 0.03 * s, G + 0.04, G + 0.09, '#5a7078', 0.7); door(c, side(h, 1), 0, G, 0.03, 0.085, '#5f7a4a', '#fbf2dc'); bx(c, rc(c, 0.56, -0.2, 0.96, 0.3), G, 0.008, '#8a8a80', '#a8a294');
  const q = 0.8 + 0.25 * s, gu = U * 0.76, gv = V * 0.05; bx(c, [gu - 0.045 * q, gv - 0.09 * q, gu + 0.045 * q, gv + 0.09 * q], G + 0.044 * q, 0.022 * q, '#5f7a4a', '#c89a64'); for (const a of [-1, 1]) for (const e of [-1, 1]) f.hcylU(f.b.s, gu + a * 0.052 * q - 0.004, gu + a * 0.052 * q + 0.004, gv + e * 0.056 * q, G + 0.008 + 0.029 * q, 0.028 * q, K(c, '#8a4a34'), 10, true); for (let i = 0; i < 6; i++) f.ellipsoid(f.b.s, gu + ((i % 2) - 0.5) * 0.044 * q, G + 0.078 * q + (i % 3) * 0.001, gv + ((i >> 1) - 1) * 0.052 * q, 0.02 * q, 0.017 * q, 0.024 * q, K(c, i % 3 ? '#e6d3a0' : '#d3b97e'), 7, 4);
  for (let i = 0; i < 2 + c.z; i++) { const u = -U * 0.8 + i * 0.09 * s; f.hcylV(f.b.s, V * 0.72, V * 0.72 + 0.06, u, G + 0.0325, 0.03, K(c, '#e0bf5a'), 10, true); } tree(c, -U * 0.86, -V * 0.3, 0.8 * s); tree(c, U * 0.86, V * 0.8, 0.6 * s); hedge(c, rc(c, -0.1, 0.86, 0.6, 0.93), 0.03, '#d9b24a', G + 0.0025);
}

/** Circular banking hall ringed by columns under a shallow stepped dome, wings to the rear. */
function roundColonnadeBank(lot: Lot): void {
  const c = mk(lot, 641), { f, U, V, s } = c;
  ground(c, '#aca08c'); const st = '#ecd6a4', tr = '#fbeccc', b: R = rc(c, -0.94, -0.92, 0.94, -0.36), n = fl(c, 2), t = block(c, b, G, n, { w: st, t: tr, g: '#4f6470', gh: 0.17, plinth: '#8f7d62', open: [], bay: 0.2 }); flatRoof(c, b, t, tr, '#8a6f5c', 0.034); for (const d of [0, 1]) { const w = side(b, d), k = 2 + 2 * c.z; for (let i = 0; i <= k; i++) sb(c, w, Math.max(-w.hw, -w.hw + (2 * w.hw * i) / k - 0.011), Math.min(w.hw, -w.hw + (2 * w.hw * i) / k + 0.011), 0, 0.013, G + 0.027, t - G - 0.054, tr); }
  const cv = V * 0.08, r = U * 0.7, H = 0.2 + 0.05 * c.z, N = 24, y = G + 0.036; for (let i = 0; i < 3; i++) loft(c, ringAt(N * 1.5, r + 0.05 - i * 0.016, 0, cv), ringAt(N * 1.5, r + 0.05 - i * 0.016, 0, cv), G + i * 0.012, G + (i + 1) * 0.012, '#d3bd92', '#e2cca0');
  const ri = r * 0.8; loft(c, ringAt(N, ri, 0, cv), ringAt(N, ri, 0, cv), y, y + H, st, st, false); for (let i = 0; i < N; i++) { const w = facet(0, cv, ri, N, i); if (w.nv > -0.7) { if (i === N / 4 || i === N / 4 - 1) continue; pane(c, w, -w.hw * 0.52, w.hw * 0.52, y + 0.03, y + H * 0.74, '#4f6a78', i % 3 ? 0.22 : 0.16, 0.004); } const a = ((i + 0.5) / N) * Math.PI * 2, u = Math.cos(a) * r * 0.955, v = cv + Math.sin(a) * r * 0.955; if (v > b[3]) { cyl(c, u, v, y, 0.019 * (0.6 + 0.4 * s), 0.012, tr, 0.017 * (0.6 + 0.4 * s), 8); cyl(c, u, v, y + 0.012, 0.0145 * (0.6 + 0.4 * s), H - 0.024, tr, 0.0125 * (0.6 + 0.4 * s), 8); cyl(c, u, v, y + H - 0.012, 0.014 * (0.6 + 0.4 * s), 0.012, tr, 0.02 * (0.6 + 0.4 * s), 8); } }
  const dw: S = { cu: 0, cv: cv + ri, nu: 0, nv: 1, hw: 0.1 }; sb(c, dw, -0.055 * s, 0.055 * s, -0.03, 0.012, y, H * 0.8, tr); pane(c, dw, -0.04 * s, 0.04 * s, y + 0.002, y + H * 0.7, '#8a6a3c', 0.22, 0.016);
  const e = y + H; lathe(c, 0, cv, [[ri - 0.01, e], [r, e]], N, '#c8b080'); loft(c, ringAt(N, r, 0, cv), ringAt(N, r, 0, cv), e, e + 0.034, tr, '#c8b080'); loft(c, ringAt(N, r + 0.018, 0, cv), ringAt(N, r + 0.018, 0, cv), e + 0.034, e + 0.048, tr, '#d9c396');
  let q = e + 0.048; for (let i = 0; i < 3; i++) { loft(c, ringAt(N, ri * (0.98 - i * 0.07), 0, cv), ringAt(N, ri * (0.98 - i * 0.07), 0, cv), q, q + 0.02 * s, '#e2cca0', '#e2cca0'); q += 0.02 * s; } f.dome(f.b.s, 0, q - 0.002, cv, ri * 0.82, K(c, '#4f9a88'), N, 5, 0.52); cyl(c, 0, cv, q + ri * 0.41, ri * 0.2, 0.012 * s, tr, ri * 0.2, 12); f.dome(f.b.g, 0, q + ri * 0.41 + 0.012 * s, cv, ri * 0.17, glassCol(c, '#a8d0d0'), 10, 3, 0.8, c.on ? 0.22 : 0);
  if (c.on) for (const d of [-1, 1]) lamp(c, d * 0.085 * s, cv + r + 0.02, G + 0.1 * s, 0.022, 0.026, 0.022); for (const d of [-1, 1]) bx(c, [d * 0.085 * s - 0.008, cv + r + 0.012, d * 0.085 * s + 0.008, cv + r + 0.028], G, 0.1 * s, '#5a5a50'); neon(c, { cu: 0, cv: cv + r * Math.cos(Math.PI / N), nu: 0, nv: 1, hw: 0.1 }, -r * 0.12, r * 0.12, e + 0.008, e + 0.026, '#ffe29a', 0.012, 1);
  for (const [a, d] of [[-0.86, 0.82], [0.86, 0.82]]) tree(c, a * U, d * V, 0.55 * s); hedge(c, rc(c, -0.95, 0.0, -0.84, 0.5)); hedge(c, rc(c, 0.84, 0.0, 0.95, 0.5));
}

/** Granite strongroom bank: battlemented keep with corner turrets, slit windows and a portcullis door. */
function castellatedBank(lot: Lot): void {
  const c = mk(lot, 643), { f, U, V, s } = c;
  ground(c, '#a2988a'); const st = '#c8a884', hi = '#e2c8a0', m: R = rc(c, -0.8, -0.8, 0.8, 0.46), H = 0.17 + FH * (fl(c, 2) - 1), t = G + H;
  bx(c, m, G, H, st, '#8a7868'); bx(c, grow(m, 0.016), G, 0.045, '#a88a6c', '#b89a7a');
  const cren = (r: R, y: number, h: number, step: number): void => { for (let d = 0; d < 4; d++) { const w = side(r, d), n = Math.max(2, Math.round((2 * w.hw) / step)); for (let i = 0; i < n; i++) { const a = -w.hw + ((i + 0.22) * 2 * w.hw) / n, b = -w.hw + ((i + 0.78) * 2 * w.hw) / n; sb(c, w, a, b, -0.022, 0, y, h, hi); } } };
  bx(c, grow(m, 0.018), t, 0.022, hi, '#8a7868'); cren(grow(m, 0.017), t + 0.022, 0.034, 0.1); detail(f, () => { for (const d of [0, 1]) { const w = side(m, d), n = Math.round((2 * w.hw) / 0.05); for (let i = 0; i < n; i++) sb(c, w, -w.hw + ((i + 0.3) * 2 * w.hw) / n, -w.hw + ((i + 0.7) * 2 * w.hw) / n, 0, 0.014, t - 0.018, 0.018, hi); for (let i = 1; i < Math.round(H / 0.04); i++) sb(c, w, -w.hw, w.hw, -0.002, 0.0022, G + 0.045 + i * 0.04, 0.003, '#a88a6c'); } });
  for (const d of [0, 1, 2, 3]) { const w = side(m, d), k = 2 + c.z; for (let j = 0; j < fl(c, 2); j++) for (let i = 0; i < k; i++) { const a = -w.hw * 0.78 + ((i + 0.5) * w.hw * 1.56) / k; if (d === 0 && Math.abs(a) < 0.14 * s) continue; const y = G + 0.066 + j * FH; arch(c, w, a, y, 0.026, 0.078, hi, 0, 0.0045); arch(c, w, a, y + 0.004, 0.017, 0.066, '#4f6068', hash01(i, j + d * 7, 5157) > 0.3 ? 0.21 : 0.14, 0.0075); } }
  // turrets
  const r = 0.17 * U; for (const [a, b, k] of [[m[2], m[3], 0], [m[0], m[3], 0.1], [m[2], m[1], 0.05], [m[0], m[1], 0]] as [number, number, number][]) { const h = H + (0.09 + k) * s, y = G + h; loft(c, ringAt(12, r * 1.08, a, b), ringAt(12, r, a, b), G, G + 0.06, '#a88a6c'); loft(c, ringAt(12, r, a, b), ringAt(12, r, a, b), G + 0.06, y, st); loft(c, ringAt(12, r, a, b), ringAt(12, r * 1.16, a, b), y, y + 0.022 * s, hi, '#8a7868'); for (let i = 0; i < 12; i += 2) { const w = facet(a, b, r * 1.16, 12, i), p = at(w, -w.hw, -0.02, 0), q = at(w, w.hw, -0.02, 0), P = at(w, -w.hw * 0.9, 0, 0), Q = at(w, w.hw * 0.9, 0, 0), y2 = y + 0.022 * s, y3 = y2 + 0.032 * s; loft(c, [[Q[0], Q[2]], [P[0], P[2]], [p[0], p[2]], [q[0], q[2]]], [[Q[0], Q[2]], [P[0], P[2]], [p[0], p[2]], [q[0], q[2]]], y2, y3, hi); } for (const w of [facet(a, b, r, 12, 0), facet(a, b, r, 12, 2), facet(a, b, r, 12, 3)]) pane(c, w, -0.008, 0.008, G + h * 0.55, G + h * 0.55 + 0.06, '#4f6068', 0.2, 0.004); if (k === 0.1) { cyl(c, a, b, y + 0.022 * s, r * 0.72, 0.15 * s, '#5f7280', 0.004, 12); mcyl(c, a, b, y + 0.165 * s, 0.003 * s, 0.07 * s, '#d9b25a', 0.002, 5); f.box(f.b.s, a + 0.025 * s, y + 0.2 * s, b, 0.046 * s, 0.026 * s, 0.003, K(c, '#c8503c')); } }
  // central keep
  const kp: R = rc(c, -0.34, -0.52, 0.34, 0.02), kh = 0.13 * s; bx(c, kp, t + 0.022, kh, st, '#8a7868'); bx(c, grow(kp, 0.012), t + 0.022 + kh, 0.018, hi, '#8a7868'); cren(grow(kp, 0.011), t + 0.04 + kh, 0.03, 0.09); for (const d of [0, 1]) { const w = side(kp, d); for (let i = -1; i <= 1; i++) arch(c, w, i * w.hw * 0.56, t + 0.05, 0.02 * (0.6 + 0.4 * s), kh * 0.62, '#4f6068', 0.2, 0.005); }
  // gatehouse with portcullis
  const g: R = [-0.13 * s, m[3] - 0.02, 0.13 * s, m[3] + 0.08 * s], gh = Math.min(H - 0.03, 0.26 * s); bx(c, g, G, gh, hi, '#8a7868'); cren(grow(g, 0.0001), G + gh, 0.026, 0.07); const w = side(g, 0); arch(c, w, 0, G, 0.075 * s, 0.175 * s < gh - 0.02 ? 0.175 * s : gh - 0.02, '#8a6a4c', 0, 0.004); arch(c, w, 0, G, 0.06 * s, Math.min(0.155 * s, gh - 0.035), '#7a6a44', 0.22, 0.007); for (let i = -2; i <= 2; i++) strut(c, at(w, i * 0.021 * s, 0.011, G), at(w, i * 0.021 * s, 0.011, G + 0.1 * s), 0.003 * s, '#d9b25a', true); for (let i = 1; i < 4; i++) strut(c, at(w, -0.052 * s, 0.013, G + i * 0.027 * s), at(w, 0.052 * s, 0.013, G + i * 0.027 * s), 0.003 * s, '#d9b25a', true); if (c.on) for (const d of [-1, 1]) lamp(c, d * 0.1 * s, g[3] + 0.012, G + 0.1 * s, 0.016 * s, 0.024 * s, 0.016 * s);
  hedge(c, rc(c, -0.92, 0.76, -0.3, 0.88)); hedge(c, rc(c, 0.3, 0.76, 0.92, 0.88)); patch(c, [-0.13 * s, g[3] + 0.002, 0.13 * s, V * 0.97], '#c9b896');
}

/** Glass banking pavilion over a pool with a golden faceted vault raised above it on slim columns. */
function floatingVaultBank(lot: Lot): void {
  const c = mk(lot, 647), { f, U, V, s } = c;
  ground(c, '#b0a690'); const p: R = rc(c, -0.94, -0.94, 0.94, 0.72); basin(c, p, '#d9c9a0', '#4a9aac', 0.024); const d: R = rc(c, -0.72, -0.74, 0.72, 0.4); bx(c, grow(d, 0.05), G, 0.026, '#e2d0a4', '#ecdcb4'); const y = G + 0.026, wh = 0.15 + 0.02 * c.z; glassBox(c, d, y, wh, '#c89a3c', '#86b4bc', 2.32, 0.15); bx(c, grow(d, 0.05), y + wh, 0.018, '#fbf0d0', '#9ab46a'); const t = y + wh + 0.018;
  // bridge to the door
  bx(c, [-0.09 * s, d[3] + 0.05, 0.09 * s, V * 0.97], G, 0.0255, '#e2d0a4', '#ecdcb4'); const w = side(d, 0); door(c, { ...w, cv: w.cv + 0.005 }, 0, y, 0.05 * s, 0.11, '#c89a3c', '#fbf0d0');
  // columns and vault
  const vh = 0.1 * s, r = U * 0.6, cv = (d[1] + d[3]) / 2; for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.39; strut(c, [Math.cos(a) * r * 0.8, t, cv + Math.sin(a) * r * 0.8], [Math.cos(a + 0.35) * r * 0.62, t + vh + 0.02 * s, cv + Math.sin(a + 0.35) * r * 0.62], 0.0085 * s, '#fbf0d0'); } glassLoft(c, ringAt(10, r * 0.26, 0, cv), ringAt(10, r * 0.26, 0, cv), t, t + vh + 0.02 * s, '#a8d0c8', 2.3);
  const N = 12, R = (k: number, o: number): Pt2[] => ringAt(N, r * k, 0, cv, o); const y0 = t + vh, ks: [number, number][] = [[0.5, 0], [0.92, 0.07], [1.02, 0.17], [0.94, 0.27], [0.56, 0.35]]; const cols = ['#c8902c', '#e8b444', '#f3cc6a', '#dba53a'];
  loft(c, R(0.02, 0), R(0.5, 0), y0 - 0.0005, y0, '#a8782c', '#a8782c', false);
  for (let k = 0; k < 4; k++) { const A = R(ks[k][0], (k * Math.PI) / N), B = R(ks[k + 1][0], ((k + 1) * Math.PI) / N), ya = y0 + ks[k][1] * s, yb = y0 + ks[k + 1][1] * s; for (let i = 0; i < N; i++) { const j = (i + 1) % N, q = i; f.tri(f.b.m, [A[i][0], ya, A[i][1]], [A[j][0], ya, A[j][1]], [B[q][0], yb, B[q][1]], K(c, cols[(i + k) % 4])); f.tri(f.b.m, [A[j][0], ya, A[j][1]], [B[j][0], yb, B[j][1]], [B[q][0], yb, B[q][1]], K(c, cols[(i + k + 2) % 4])); } }
  const yt = y0 + 0.35 * s, T = R(0.56, (4 * Math.PI) / N); loft(c, T, T, yt, yt + 0.012 * s, '#fbf0d0', '#e8b444'); glassLoft(c, R(0.36, 0), R(0.3, 0), yt + 0.012 * s, yt + 0.045 * s, '#a8d0c8', 2.3, true); if (c.on) for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; lamp(c, Math.cos(a) * r * 0.86, cv + Math.sin(a) * r * 0.86, t + 0.001, 0.02, 0.01, 0.02, '#ffd890', 2.7); }
  // vault wheel over the door
  const vw: S = { cu: 0, cv: cv + r, nu: 0, nv: 1, hw: r }; const yy = y0 + 0.17 * s; disc(c, vw, 0, yy, 0.075 * s, '#fbf0d0', 0.022, 0, 18); wheel(c, 0, yy, vw.cv + 0.032, 0.05 * s, 0.006 * s, '#8a6a2c', 6, 14); 
  for (const [a, b] of [[-0.86, 0.86], [0.86, 0.86]]) tree(c, a * U, b * V, 0.5 * s); for (const q of [-1, 1]) detail(f, () => bench(f, q * U * 0.46, V * 0.86, true));
  detail(f, () => { for (let i = 0; i < 5 * c.z; i++) { const v = -V * 0.8 + (i * V * 1.4) / (5 * c.z); for (const q of [-1, 1]) f.cyl(f.b.s, q * U * 0.85, G + 0.007, v, 0.018, 0.003, K(c, i % 3 ? '#6fa045' : '#e88aa0'), 7); } });
}

/* ------------------------------------------------------------------------------------------ */
/* Emporiums                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Secondhand bookshop in a former parish church: buttressed nave, square tower, book barrows and a giant open book. */
function oldChurchBookshop(lot: Lot): void {
  const c = mk(lot, 653), { f, U, V, s } = c;
  ground(c, '#86a052'); patch(c, rc(c, -0.3, 0.5, 0.3, 0.97), '#cdb88e'); patch(c, rc(c, 0.36, 0.14, 0.96, 0.96), '#cdb88e');
  const st = '#c9ac7c', tr = '#efdfb8', m: R = rc(c, -0.5, -0.94, 0.3, 0.3), wh = 0.16 + 0.05 * c.z, w = m[2] - m[0], t = bx(c, m, G, wh, st); bx(c, grow(m, 0.012), G, 0.03, '#a88e68'); roof(c, m, t, w * 0.62, '#5f7280', { ridgeU: false, wall: st, trim: tr });
  // buttresses and lancets
  for (const d of [1, 3]) { const q = side(m, d), k = 2 + c.z; for (let i = 0; i <= k; i++) { const a = -q.hw + 0.016 + (i * (2 * q.hw - 0.032)) / k; sb(c, q, a - 0.013, a + 0.013, 0, 0.05 * (0.6 + 0.4 * s), G, wh * 0.6, tr); sb(c, q, a - 0.0129, a + 0.0129, 0, 0.026 * (0.6 + 0.4 * s), G + wh * 0.6, wh * 0.26, tr); if (i < k) { const b = a + (q.hw * 2 - 0.032) / k / 2, hw = Math.min(0.03, (q.hw / k) * 0.42); arch(c, q, b, G + 0.05, hw + 0.007, wh - 0.066, tr, 0, 0.004); arch(c, q, b, G + 0.055, hw, wh - 0.078, ['#6f98a4', '#b88a5a', '#7fa07a'][i % 3], 0.75, 0.007); strut(c, at(q, b, 0.01, G + 0.055), at(q, b, 0.01, G + wh - 0.026), 0.0028, tr); } } }
  // aisle lean-to on the right with shopfront
  const al: R = [m[2] + 0.05 * (0.6 + 0.4 * s) + 0.002, -V * 0.86, U * 0.66, -V * 0.02]; const at0 = bx(c, al, G, 0.12, st); shed(c, al, at0, 0.06, '#5f7280', st, 3); const ar = side(al, 1); shop(c, ar, -ar.hw + 0.02, ar.hw - 0.02, G, 0.12, { fas: '#2f5f48', gl: '#6f929c', ink: '#ffe6b0' }); const af = side(al, 0); pane(c, af, -af.hw * 0.5, af.hw * 0.5, G + 0.03, G + 0.09, '#6f929c', 0.7);
  // tower on the left front, flat battlements, a banner
  const T = 0.3 * U, tw: R = [m[0] - T * 0.72, m[3] - T * 0.9, m[0] + T * 0.28, m[3] + T * 0.1], th = wh + w * 0.62 + 0.09 * s; bx(c, tw, G, th, '#d3b888', '#8a7a64'); for (const k of [0.36, 0.7]) bx(c, grow(tw, 0.008), G + th * k, 0.012, tr); bx(c, grow(tw, 0.014), G + th, 0.018, tr, '#8a7a64'); for (let d = 0; d < 4; d++) { const q = side(grow(tw, 0.013), d); for (let i = 0; i < 3; i++) sb(c, q, -q.hw + ((i + 0.2) * 2 * q.hw) / 3, -q.hw + ((i + 0.8) * 2 * q.hw) / 3, -0.02, 0, G + th + 0.018, 0.03, tr); const e = side(tw, d); for (const g of [-0.4, 0.4]) { arch(c, e, g * e.hw, G + th * 0.75, e.hw * 0.26, th * 0.17, '#5f6a68', 0.6, 0.005); } if (d < 2) disc(c, e, 0, G + th * 0.56, e.hw * 0.52, '#fff2cc', 0.005, 0.95); }
  const tq = side(tw, 0); fc(c, tq, -tq.hw * 0.44, tq.hw * 0.44, G + th * 0.12, G + th * 0.34, K(c, '#b8402f'), 0.012); fc(c, tq, -tq.hw * 0.28, tq.hw * 0.28, G + th * 0.2, G + th * 0.29, K(c, '#f6ecd4'), 0.0135);
  // west front: big window and book-red door
  const wf = side(m, 0), bw = w * 0.2; arch(c, wf, w * 0.1, G + 0.13, bw + 0.012, wh + w * 0.12, tr, 0, 0.004); arch(c, wf, w * 0.1, G + 0.137, bw, wh + w * 0.12 - 0.014, '#7fa4a4', 0.8, 0.007); for (const k of [-0.33, 0.33]) strut(c, at(wf, w * 0.1 + bw * k, 0.01, G + 0.14), at(wf, w * 0.1 + bw * k, 0.01, G + 0.12 + wh + w * 0.09), 0.004, tr); door(c, wf, w * 0.1, G, 0.05, 0.1, '#b8402f', tr); sb(c, wf, w * 0.1 - 0.08, w * 0.1 + 0.08, 0, 0.05, G + 0.112, 0.01, '#2f5f48');
  // giant open book sculpture and book barrows
  const bu = -U * 0.62, bv = V * 0.7, L = 0.15 * s; for (const d of [-1, 1]) { const A = (k: number, v: number, dy: number): V3 => [bu + d * k * L, G + 0.03 * s + 0.075 * s * k ** 0.6 * (1 - 0.2 * k) + dy, bv + v * L * 0.72]; const seg = [0.001, 0.3, 0.65, 1]; for (let i = 0; i < 3; i++) { const a = seg[i], b = seg[i + 1], q: V3[] = [A(a, 1, 0), A(b, 1, 0), A(b, -1, 0), A(a, -1, 0)]; if (d > 0) f.quad(f.b.m, q[0], q[1], q[2], q[3], K(c, '#fbf4e0')); else f.quad(f.b.m, q[1], q[0], q[3], q[2], K(c, '#f3e8cc')); const u: V3[] = [A(a, 1.06, -0.014 * s), A(b, 1.06, -0.014 * s), A(b, 1.06, 0), A(a, 1.06, 0)]; if (d > 0) f.quad(f.b.s, u[0], u[1], u[2], u[3], K(c, '#b8402f')); else f.quad(f.b.s, u[1], u[0], u[3], u[2], K(c, '#b8402f')); } const e: V3[] = [A(1.0, 1, -0.02 * s), A(1.0, -1, -0.02 * s), A(1.0, -1, 0), A(1.0, 1, 0)]; if (d > 0) f.quad(f.b.s, e[0], e[1], e[2], e[3], K(c, '#b8402f')); for (let j = 0; j < 5; j++) { const v = -0.7 + j * 0.32; const q: V3[] = [A(0.36, v + 0.05, 0.004), A(0.62, v + 0.05, 0.004), A(0.62, v - 0.05, 0.004), A(0.36, v - 0.05, 0.004)]; if (d > 0) f.quad(f.b.m, q[0], q[1], q[2], q[3], K(c, '#8a8478')); else f.quad(f.b.m, q[1], q[0], q[3], q[2], K(c, '#8a8478')); } } bx(c, [bu - 0.03 * s, bv - L * 0.5, bu + 0.03 * s, bv + L * 0.5], G, 0.03 * s, '#a88e68');
  const bc = ['#b8402f', '#3f6a94', '#e8b03c', '#4f8a5c', '#8a4a7a']; if (!c.boarded) detail(f, () => { for (let i = 0; i < 3 + 2 * c.z; i++) { const k3 = c.z > 1 ? 3 : 2, u = U * 0.46 + (i % k3) * 0.13 * s, v = V * 0.34 + Math.floor(i / k3) * 0.13 * s; if (v > V * 0.86) break; bx(c, [u - 0.05, v - 0.018, u + 0.05, v + 0.018], G + 0.0025, 0.03, '#8a5a34'); for (let k = 0; k < 7; k++) bx(c, [u - 0.046 + k * 0.0132, v - 0.014, u - 0.034 + k * 0.0132, v + 0.014], G + 0.0325, 0.014 + 0.006 * (k % 3), bc[(i + k) % 5]); } });
  tree(c, U * 0.84, V * 0.86, 0.7 * s); tree(c, -U * 0.86, -V * 0.72, 0.9 * s, true); tree(c, U * 0.86, -V * 0.8, 0.6 * s);
}

/** Courtyard caravanserai trading in carpets: tall pointed portal, vaulted cells on all sides, domed corners, rugs hung to air. */
function carpetCaravanserai(lot: Lot): void {
  const c = mk(lot, 659), { f, U, V, s } = c;
  ground(c, '#cda56c'); const br = '#d9a868', hi = '#eccb94', teal = '#2f8f94', o: R = rc(c, -0.92, -0.92, 0.92, 0.72), dp = 0.27, i0: R = rc(c, -0.92 + dp, -0.92 + dp, 0.92 - dp, 0.72 - dp), H = 0.15 + 0.03 * c.z, t = G + H;
  // four ranges
  for (const r of [[o[0], o[1], o[2], i0[1]], [o[0], i0[3], o[2], o[3]], [o[0], i0[1], i0[0], i0[3]], [i0[2], i0[1], o[2], i0[3]]] as R[]) bx(c, r, G, H, br, '#d3ab74');
  bx(c, [o[0] - 0.008, o[1] - 0.008, o[2] + 0.008, o[1] + 0.012], t, 0.03, hi); bx(c, [o[0] - 0.008, o[3] - 0.012, o[2] + 0.008, o[3] + 0.008], t, 0.03, hi); bx(c, [o[0] - 0.008, o[1] + 0.012, o[0] + 0.012, o[3] - 0.012], t, 0.03, hi); bx(c, [o[2] - 0.012, o[1] + 0.012, o[2] + 0.008, o[3] - 0.012], t, 0.03, hi);
  // pointed arch: glass or recess
  const parch = (w: S, a: number, y: number, hw: number, h: number, hex: string, e: number, off: number): void => { const bat = e ? f.b.g : f.b.s, col = e ? glassCol(c, hex) : K(c, hex), ee = e && c.on ? e : 0, ys = y + h - hw * 1.25; f.quad(bat, at(w, a - hw, off, y), at(w, a + hw, off, y), at(w, a + hw, off, ys), at(w, a - hw, off, ys), col, ee); const L: [number, number][] = [[1, 0], [0.86, 0.5], [0.5, 0.86], [0, 1.25], [-0.5, 0.86], [-0.86, 0.5], [-1, 0]]; for (let i = 0; i < 6; i++) f.tri(bat, at(w, a, off, ys), at(w, a + L[i][0] * hw, off, ys + L[i][1] * hw), at(w, a + L[i + 1][0] * hw, off, ys + L[i + 1][1] * hw), col, ee); };
  const row = (w: S, k: number, skip: number): void => { const cell = (2 * w.hw) / k, hw = Math.min(cell * 0.33, 0.055); for (let i = 0; i < k; i++) { const a = -w.hw + (i + 0.5) * cell; if (Math.abs(a) < skip) continue; parch(w, a, G + 0.004, hw + 0.009, H - 0.03, hi, 0, 0.004); parch(w, a, G + 0.004, hw, H - 0.045, '#7a5a40', 0.6, 0.007); } };
  const k = 5 + 2 * (c.z - 1), pw = 0.13 * s; row(side(o, 0), k + 2, pw + 0.05); row(side(o, 1), k + 1, 0); row({ ...side(i0, 2), nv: 1, cv: i0[1] }, k, 0); row({ ...side(i0, 3), nu: 1, cu: i0[0] }, k - 1, 0); row({ ...side(i0, 0), nv: -1 }, k, 0); row({ ...side(i0, 1), nu: -1 }, k - 1, 0);
  // brick domes along the ranges
  const nd = 4 + c.z, dr = Math.min(dp * V * 0.32, (U * 1.5) / nd / 2.3); for (let i = 0; i < nd; i++) { const u = o[0] + dp * U * 0.5 + (i * (o[2] - o[0] - dp * U)) / (nd - 1); for (const v of [o[1] + dp * V * 0.52, o[3] - dp * V * 0.52]) if (v < 0 || Math.abs(u) > pw + dr * 0.8) f.dome(f.b.s, u, t - 0.002, v, dr, K(c, '#dcb47c'), 10, 4, 0.72); } for (let i = 1; i < nd - 1; i++) { const v = o[1] + dp * V * 0.5 + (i * (o[3] - o[1] - dp * V)) / (nd - 1); for (const u of [o[0] + dp * U * 0.52, o[2] - dp * U * 0.52]) f.dome(f.b.s, u, t - 0.002, v, dr, K(c, '#dcb47c'), 10, 4, 0.72); }
  // portal with tiled frame
  const P: R = [-pw, o[3] - 0.13 * s, pw, o[3] + 0.05], ph = H + 0.13 * s; bx(c, P, G, ph, hi, '#d3ab74'); const w = side(P, 0); for (const [a, b, y0, y1] of [[-pw + 0.008, -pw + 0.03 * s, G + 0.02, G + ph - 0.01], [pw - 0.03 * s, pw - 0.008, G + 0.02, G + ph - 0.01], [-pw + 0.03 * s, pw - 0.03 * s, G + ph - 0.032 * s, G + ph - 0.01]]) fc(c, w, a, b, y0, y1, K(c, teal), 0.004); parch(w, 0, G, pw * 0.7, ph - 0.05 * s, '#f0d8a4', 0, 0.0055); parch(w, 0, G, pw * 0.58, ph - 0.075 * s, '#3f7f8a', 0, 0.0085); parch(w, 0, G, pw * 0.32, ph * 0.5, '#7a5a40', 0.8, 0.0115);
  detail(f, () => { for (let i = 0; i < 9; i++) { const a = -pw + 0.04 * s + (i * (2 * pw - 0.08 * s)) / 8; fc(c, w, a - 0.005 * s, a + 0.005 * s, G + ph - 0.026 * s, G + ph - 0.016 * s, K(c, i % 2 ? '#f0c04a' : '#fbf0d4'), 0.0055); } });
  for (const d of [-1, 1]) { cyl(c, d * pw, P[3] - 0.012, G, 0.018 * s, ph - 0.004, hi, 0.018 * s, 8); }
  // rugs: hung from parapets, laid on the court and outside
  const rug = ['#b8322c', '#2f4f8a', '#c8702c', '#7a2f5a', '#2f7a6a']; const hang = (q: S, a: number, i: number): void => { const h = 0.09 * (0.7 + 0.3 * s), hw = 0.034 * (0.7 + 0.3 * s), y1 = t + 0.018; fc(c, q, a - hw, a + hw, y1 - h, y1, K(c, rug[i % 5]), 0.0125); fc(c, q, a - hw * 0.66, a + hw * 0.66, y1 - h * 0.84, y1 - h * 0.16, K(c, rug[(i + 2) % 5]), 0.0145); fc(c, q, a - hw * 0.3, a + hw * 0.3, y1 - h * 0.62, y1 - h * 0.38, K(c, '#f0d890'), 0.0165); };
  if (!c.boarded) { const q1 = side(o, 1), q0 = side(o, 0); for (let i = 0; i < 3 + c.z; i++) hang(q1, -q1.hw * 0.8 + (i * q1.hw * 1.6) / (2 + c.z), i); for (let i = 0; i < 1 + c.z; i++) for (const d of [-1, 1]) hang(q0, d * (pw + 0.09 * s + i * ((q0.hw - pw - 0.12 * s) / (1 + c.z))), i + (d > 0 ? 2 : 0)); }
  const lay = (u: number, v: number, i: number, y: number): void => { if (c.boarded) return; const a = 0.062 * (0.65 + 0.35 * s), b = 0.04 * (0.65 + 0.35 * s); f.flat(f.b.m, u - a, v - b, u + a, v + b, y + 0.003, K(c, rug[i % 5])); f.flat(f.b.m, u - a * 0.8, v - b * 0.72, u + a * 0.8, v + b * 0.72, y + 0.0055, K(c, rug[(i + 2) % 5])); f.flat(f.b.m, u - a * 0.36, v - b * 0.3, u + a * 0.36, v + b * 0.3, y + 0.008, K(c, '#f0d890')); };
  const cu = (i0[0] + i0[2]) / 2, cv = (i0[1] + i0[3]) / 2; bx(c, [cu - 0.09 * s, cv - 0.05 * s, cu + 0.09 * s, cv + 0.05 * s], G, 0.02, hi, '#4aa0b0'); for (const [a, b, i] of [[-0.6, -0.55, 0], [0.6, -0.55, 1], [-0.6, 0.55, 2], [0.6, 0.55, 3], [0, -0.62, 4], [0, 0.62, 0]] as [number, number, number][]) lay(cu + (a * (i0[2] - i0[0])) / 2, cv + (b * (i0[3] - i0[1])) / 2, i, G);
  for (let i = 0; i < 2 + c.z; i++) for (const d of [-1, 1]) lay(d * U * (0.3 + (i * 0.6) / (1 + c.z)), V * 0.87, i + (d > 0 ? 1 : 0), G); for (const [a, b] of [[-0.3, 0], [0.3, 0]]) tree(c, cu + a * (i0[2] - i0[0]), cv + b, 0.42 * s); if (c.on) lamp(c, cu, cv + 0.07 * s, G + 0.07, 0.016, 0.02, 0.016);
}

/** Quayside ship-chandler: tarred sail loft, a full mast and yards as the sign, anchors, cordage and buoys. */
function shipChandlerEmporium(lot: Lot): void {
  const c = mk(lot, 661), { f, U, V, s } = c;
  ground(c, '#a98c66'); const q: R = rc(c, -0.96, 0.62, 0.96, 0.96); f.flat(f.b.g, q[0], q[1], q[2], q[3], G + 0.003, K(c, '#3f8fa2')); bx(c, [q[0], q[1] - 0.03, q[2], q[1]], G, 0.02, '#c8a878'); 
  const m: R = rc(c, -0.92, -0.92, 0.2, 0.3), n = fl(c, 2), t = block(c, m, G, n, { w: '#4f7a86', t: '#f2e6c8', g: '#4a5c64', gh: 0.16, open: [0], noCor: true, plinth: '#8a7458' }), w = m[2] - m[0]; roof(c, m, t, w * 0.5, '#8a5440', { ridgeU: false, wall: '#4f7a86', trim: '#f2e6c8' });
  const B: R = rc(c, 0.2, -0.92, 0.92, -0.16), tb = block(c, B, G, Math.max(1, n - 1), { w: '#d98a4c', t: '#f2e6c8', g: '#4a5c64', gh: 0.16, open: [0], blind: [3], noCor: true, plinth: '#8a7458' }); roof(c, [B[0] - 0.05, B[1], B[2], B[3]], tb, (B[3] - B[1]) * 0.44, '#5f7280', { ridgeU: true, wall: '#d98a4c', trim: '#f2e6c8' });
  detail(f, () => { for (let i = 1; i < Math.round((t - G) / 0.03); i++) sb(c, side(m, 1), -side(m, 1).hw, -side(m, 1).hw + (m[3] - B[3]), -0.002, 0.002, G + i * 0.03 - 0.0012, 0.0024, '#3f6570'); });
  shop(c, side(m, 0), -side(m, 0).hw + 0.03, side(m, 0).hw - 0.03, G, 0.16, { fas: '#b8402f', gl: '#5f8290', ink: '#ffe6b0' }); shop(c, side(B, 0), -side(B, 0).hw + 0.03, side(B, 0).hw - 0.03, G, 0.16, { fas: '#2f5f58', gl: '#5f8290', aw: ['#2f5f58', '#f2e6c8'] });
  // loft door, hoist and round window
  const wf = side(m, 0); fc(c, wf, -0.04 * s, 0.04 * s, t + 0.012, t + 0.012 + 0.09 * s, K(c, '#f2e6c8'), 0.004); fc(c, wf, -0.032 * s, 0.032 * s, t + 0.012, t + 0.004 + 0.09 * s, K(c, '#b8402f'), 0.007); disc(c, wf, 0, t + w * 0.32, 0.026 * s, '#ffe2a0', 0.005, 0.9); const um = (m[0] + m[2]) / 2; strut(c, [um, t + w * 0.42, m[3] - 0.02], [um, t + w * 0.42, m[3] + 0.09 * s], 0.007 * s, '#6b4630'); strut(c, [um, t + w * 0.42, m[3] + 0.08 * s], [um, G + 0.22, m[3] + 0.08 * s], 0.0025 * s, '#d8c49a'); f.ellipsoid(f.b.s, um, G + 0.2, m[3] + 0.08 * s, 0.03 * s, 0.022 * s, 0.022 * s, K(c, '#f2e6c8'), 8, 5);
  // mast with yards, half-furled sails and shrouds
  const mu = U * 0.5, mv = V * 0.26, mh = 0.62 * s; bx(c, [mu - 0.05 * s, mv - 0.05 * s, mu + 0.05 * s, mv + 0.05 * s], G, 0.03 * s, '#c8a878'); f.cyl(f.b.s, mu, G + 0.03 * s, mv, 0.014 * s, mh, K(c, '#9a6b3f'), 8, 0.007 * s); for (const [k, L] of [[0.42, 0.22], [0.66, 0.17], [0.86, 0.11]]) { const y = G + mh * k + 0.03 * s, x = Math.min(L * s, U - mu); strut(c, [mu - x, y, mv + 0.016 * s], [mu + x, y, mv + 0.016 * s], 0.006 * s, '#6b4630'); const h = 0.075 * s * (k < 0.5 ? 1.2 : 1), sg = 5; for (let i = 0; i < sg; i++) { const a = -x * 0.92 + (x * 1.84 * i) / sg, b = a + (x * 1.84) / sg, bl = (u: number): number => 0.03 * s * (1 - (u / x) ** 2) + 0.006 * s; const v0 = mv + 0.018 * s; const p: V3[] = [[mu + a, y - h, v0 + bl(a) * 0.4], [mu + b, y - h, v0 + bl(b) * 0.4], [mu + b, y - h * 0.45, v0 + bl(b)], [mu + a, y - h * 0.45, v0 + bl(a)], [mu + b, y - 0.004, v0], [mu + a, y - 0.004, v0]]; const sc = K(c, i % 2 ? '#f6ead0' : '#ecdcb8'); f.quad(f.b.s, p[0], p[1], p[2], p[3], sc); f.quad(f.b.s, p[3], p[2], p[4], p[5], sc); f.quad(f.b.s, p[1], p[0], p[3], p[2], shade(sc, 0.85)); f.quad(f.b.s, p[2], p[3], p[5], p[4], shade(sc, 0.85)); } } cyl(c, mu, mv, G + mh * 0.62, 0.012 * s, 0.014 * s, '#6b4630', 0.026 * s, 8);
  for (const [a, b] of [[-0.2, -0.05], [0.18, -0.05], [-0.18, 0.12], [0.18, 0.12]]) strut(c, [Math.min(U, mu + a * s), G, Math.min(V * 0.58, mv + b * s)], [mu, G + mh * 0.64, mv], 0.0022 * s, '#d8c49a'); f.box(f.b.s, mu + 0.036 * s, G + mh, mv, 0.066 * s, 0.032 * s, 0.003, K(c, '#d9402f'));
  // anchor, coils, buoys, barrels, boat
  const au = -U * 0.72, av = V * 0.47, a = 0.8 * s; strut(c, [au, G + 0.012, av], [au, G + 0.13 * a, av], 0.007 * a, '#5f6a70', true); strut(c, [au - 0.04 * a, G + 0.105 * a, av], [au + 0.04 * a, G + 0.105 * a, av], 0.005 * a, '#5f6a70', true); for (const d of [-1, 1]) { strut(c, [au, G + 0.014, av], [au + d * 0.045 * a, G + 0.03 * a, av], 0.0068 * a, '#5f6a70', true); strut(c, [au + d * 0.045 * a, G + 0.03 * a, av], [au + d * 0.058 * a, G + 0.055 * a, av], 0.006 * a, '#5f6a70', true); }
  for (let i = 0; i < 2 + c.z; i++) { const u = -U * 0.5 + i * 0.1 * s; if (u > U * 0.16) break; cyl(c, u, V * 0.47, G, 0.03 * a, 0.012 * a, '#d8b878', 0.03 * a, 10); cyl(c, u, V * 0.47, G + 0.012 * a, 0.026 * a, 0.011 * a, '#c8a466', 0.026 * a, 10, '#8a6a40'); } for (let i = 0; i < 3; i++) { const u = U * 0.76 + (i % 2) * 0.06 * s, v = V * (0.42 + 0.05 * i); f.ellipsoid(f.b.s, u, G + 0.026 * a, v, 0.026 * a, 0.026 * a, 0.026 * a, K(c, ['#e2502f', '#f0c04a', '#f2e6c8'][i]), 8, 5); }
  boat(c, -U * 0.4, V * 0.8, G + 0.004, 0.24 * s, '#b8402f', true); if (c.z > 1) boat(c, U * 0.36, V * 0.8, G + 0.004, 0.2 * s, '#f0b83c', true); lampAt(c, -U * 0.9, V * 0.54);
}

/** Crooked cluster of mismatched gables crowned by a giant globe in a brass ring, with a rooftop telescope and tethered balloon. */
function giantGlobeEmporium(lot: Lot): void {
  const c = mk(lot, 673), { f, U, V, s } = c;
  ground(c, '#ad9c86'); const n = fl(c, 2), core: R = rc(c, -0.46, -0.82, 0.42, 0.3);
  const t = block(c, core, G, n + 1, { w: '#7a5a86', t: '#f2dfae', g: '#4f6470', gh: 0.16, open: [0], plinth: '#5f4a58' }); flatRoof(c, core, t, '#f2dfae', '#8a6f5c', 0.03, false);
  const L: R = rc(c, -0.92, -0.62, -0.46, 0.48), tl = block(c, L, G, n, { w: '#d99a4c', t: '#5f4634', g: '#4f6470', gh: 0.16, open: [0], blind: [1], noCor: true, noPl: true }); roof(c, L, tl, (L[2] - L[0]) * 0.85, '#4f7a70', { ridgeU: false, wall: '#d99a4c', trim: '#5f4634' });
  const Rr: R = rc(c, 0.42, -0.9, 0.9, 0.12), trr = block(c, Rr, G, n - 1 || 1, { w: '#5f8f8a', t: '#f2dfae', g: '#4f6470', gh: 0.16, open: [0, 1], blind: [3], noCor: true, noPl: true }); flatRoof(c, Rr, trr, '#f2dfae', '#a87a5c', 0.03, false);
  shop(c, side(core, 0), -side(core, 0).hw + 0.02, side(core, 0).hw - 0.02, G, 0.16, { fas: '#4f3a5a', fr: '#d9b25a', gl: '#6f929c', ink: '#ffe29a', aw: ['#4f3a5a', '#e8c86a'] }); shop(c, side(L, 0), -side(L, 0).hw + 0.015, side(L, 0).hw - 0.015, G, 0.16, { fas: '#7a3f2c', gl: '#6f929c' }); for (const d of [0, 1]) shop(c, side(Rr, d), -side(Rr, d).hw + 0.015, side(Rr, d).hw - 0.015, G, 0.16, { fas: '#2f5f58', gl: '#6f929c', aw: d ? ['#2f5f58', '#f2dfae'] : undefined });
  // globe
  const gu = (core[0] + core[2]) / 2, gv = (core[1] + core[3]) / 2, r = 0.24 * U * (c.z === 1 ? 1.1 : 1.15), y = t + 0.0045; cyl(c, gu, gv, y, r * 0.62, 0.03 * s, '#8a5a34', r * 0.5, 12); cyl(c, gu, gv, y + 0.03 * s, r * 0.14, r * 0.36, '#d9b25a', r * 0.1, 8); const gy = y + 0.03 * s + r * 1.3; f.ellipsoid(f.b.s, gu, gy, gv, r, r, r, K(c, '#3f8fb0'), 16, 10);
  const land = (la: number, lo: number, a: number, b: number, hex: string): void => { const N = 8, P = (i: number, k: number): V3 => { const q = (i / N) * Math.PI * 2, A = la + Math.sin(q) * a * k, O = lo + (Math.cos(q) * b * k * (1 + 0.24 * Math.sin(q * 3))) / Math.cos(la); const R = r * 1.018; return [gu + Math.cos(A) * Math.cos(O) * R, gy + Math.sin(A) * R, gv + Math.cos(A) * Math.sin(O) * R]; }; const col = K(c, hex); for (let i = 0; i < N; i++) { f.tri(f.b.s, P(0, 0), P(i + 1, 0.55), P(i, 0.55), col); f.quad(f.b.s, P(i, 0.55), P(i + 1, 0.55), P(i + 1, 1), P(i, 1), col); } };
  land(0.5, 1.7, 0.42, 0.55, '#7fae4a'); land(-0.3, 1.3, 0.42, 0.3, '#d9b25a'); land(0.35, 0.4, 0.45, 0.42, '#c89a4c'); land(-0.42, 0.2, 0.3, 0.26, '#7fae4a'); land(0.2, 3.4, 0.5, 0.6, '#7fae4a'); land(0.3, 5.2, 0.4, 0.5, '#d9b25a'); f.dome(f.b.s, gu, gy + r * 0.9, gv, r * 0.42, K(c, '#fbf4e4'), 10, 3, 0.35);
  for (let i = 0; i < 18; i++) { const a0 = (i / 18) * Math.PI * 2, a1 = ((i + 1) / 18) * Math.PI * 2, q = (a: number): V3 => [gu + Math.cos(a) * r * 1.14 * 0.92, gy + Math.sin(a) * r * 1.14, gv - Math.cos(a) * r * 1.14 * 0.39]; strut(c, q(a0), q(a1), 0.008 * s, '#d9b25a', true); }
  // telescope on the right wing, spiky turret, weathervane
  const tu = (Rr[0] + Rr[2]) / 2, tv = Rr[3] - 0.16 * V; for (const a of [0, 2.1, 4.2]) strut(c, [tu, trr + 0.09 * s, tv], [tu + Math.cos(a) * 0.045 * s, trr + 0.004, tv + Math.sin(a) * 0.045 * s], 0.004 * s, '#6b4630'); strut(c, [tu - 0.06 * s, trr + 0.075 * s, tv - 0.02 * s], [tu + 0.05 * s, trr + 0.125 * s, tv + 0.02 * s], 0.016 * s, '#d9b25a'); strut(c, [tu + 0.04 * s, trr + 0.12 * s, tv + 0.017 * s], [tu + 0.12 * s, trr + 0.157 * s, tv + 0.044 * s], 0.022 * s, '#8a5a34');
  const qu = Rr[2] - 0.1 * s, qv = Rr[1] + 0.1 * s; cyl(c, qu, qv, trr, 0.075 * s, 0.12 * s, '#d9806a', 0.075 * s, 8); for (const [nu, nv] of [[1, 0], [0, 1]]) pane(c, { cu: qu + nu * 0.07 * s, cv: qv + nv * 0.07 * s, nu, nv, hw: 0.03 }, -0.017 * s, 0.017 * s, trr + 0.045 * s, trr + 0.095 * s, '#6f929c', 0.75, 0.0045 + 0.005 * s); cyl(c, qu, qv, trr + 0.12 * s, 0.092 * s, 0.17 * s, '#4f3a5a', 0.004, 8); mcyl(c, qu, qv, trr + 0.285 * s, 0.003 * s, 0.05 * s, '#d9b25a', 0.002, 5);
  // tethered striped balloon over the forecourt
  const bu = U * 0.66, bv = V * 0.58, by = G + 0.42 * s, br = 0.115 * s; for (let i = 0; i < 12; i++) { const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2, col = K(c, ['#e2543f', '#f6ead0', '#f0b83c'][i % 3]), P = (a: number, k: number): V3 => { const [R, h] = [[0.2, -1.05], [0.62, -0.62], [0.96, -0.1], [0.94, 0.36], [0.6, 0.78], [0.004, 0.96]][k]; return [bu + Math.cos(a) * R * br, by + h * br, bv + Math.sin(a) * R * br]; }; for (let k = 0; k < 5; k++) f.quad(f.b.s, P(a1, k), P(a0, k), P(a0, k + 1), P(a1, k + 1), col); } bx(c, [bu - 0.022 * s, bv - 0.022 * s, bu + 0.022 * s, bv + 0.022 * s], by - br * 1.05 - 0.075 * s, 0.032 * s, '#a8743f'); for (const [a, b] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) strut(c, [bu + a * 0.019 * s, by - br * 1.05 - 0.043 * s, bv + b * 0.019 * s], [bu + a * 0.016 * s, by - br * 1.03, bv + b * 0.016 * s], 0.0018 * s, '#6b4630'); strut(c, [bu, G, bv], [bu, by - br * 1.05 - 0.075 * s, bv], 0.0022 * s, '#d8c49a'); bx(c, [bu - 0.018 * s, bv - 0.018 * s, bu + 0.018 * s, bv + 0.018 * s], G, 0.016 * s, '#6b4630');
  // chess-set of oddities outside: urns, crates, tables
  for (let i = 0; i < 3 + 2 * c.z; i++) { const u = -U * 0.86 + (i * U * 1.2) / (2 + 2 * c.z), h = 0.03 + 0.02 * (i % 3); cyl(c, u, V * 0.78, G, 0.012 * (0.7 + 0.3 * s), h * 0.5, ['#3f8fb0', '#d9604a', '#e8b03c', '#5f9a6a'][i % 4], 0.024 * (0.7 + 0.3 * s), 8); cyl(c, u, V * 0.78, G + h * 0.5, 0.024 * (0.7 + 0.3 * s), h * 0.6, ['#3f8fb0', '#d9604a', '#e8b03c', '#5f9a6a'][i % 4], 0.01, 8); } lampAt(c, -U * 0.2, V * 0.9); lampAt(c, U * 0.34, V * 0.9);
}

/** Makers' emporium of oversized painted timber crates, stacked askew with a greenhouse on top and stairs between. */
function stackedCrateEmporium(lot: Lot): void {
  const c = mk(lot, 677), { f, U, V, s } = c;
  ground(c, '#b3a488'); patch(c, rc(c, -0.96, 0.5, 0.96, 0.96), '#d3bf96'); const h = 0.13 + 0.012 * c.z, wd = '#c8935a';
  const cr = (r: R, k: number, hex: string, front: 'g' | 's' | 'w'): number => {
    const y = G + k * (h + 0.012) + 0.001, e = 0.011; bx(c, grow(r, -0.008), y, h, hex, k > 2 ? '#8fae5c' : hex);
    for (const d of [0, 1, 2, 3]) { const w = side(r, d); sb(c, w, -w.hw, w.hw, -e, 0, y, 0.016, wd); sb(c, w, -w.hw, w.hw, -e, 0, y + h - 0.012, 0.016, wd); for (const q of [-1, 1]) sb(c, w, q * (w.hw - 0.008) - 0.0079, q * (w.hw - 0.008) + 0.0079, -e + 0.001, -0.001, y + 0.016, h - 0.028, wd); }
    for (const d of [0, 1]) { const w = side(grow(r, -0.008), d), n = Math.max(2, Math.round((2 * w.hw) / 0.15)), g = (2 * w.hw - 0.03) / n; for (let i = 0; i < n; i++) { const a = -w.hw + 0.015 + i * g; if (front === 'w' && i % 2) { for (let j = 0; j < 4; j++) fc(c, w, a + 0.006, a + g - 0.006, y + 0.024 + j * 0.024, y + 0.04 + j * 0.024, K(c, wd), 0.004); } else pane(c, w, a + g * 0.2, a + g * 0.8, y + 0.034, y + h - 0.03, front === 's' ? '#86aeb0' : '#6f98a8', 0.7 - 0.12 * ((i + k) % 3), 0.004); } if (front === 's') strut(c, at(w, -w.hw + 0.012, 0.0085, y + 0.018), at(w, w.hw - 0.012, 0.0085, y + h - 0.014), 0.0055, wd); } return y + h; };
  cr(rc(c, -0.92, -0.9, -0.06, 0.02), 0, '#d9604a', 'g'); cr(rc(c, 0.02, -0.82, 0.92, -0.08), 0, '#4a8a94', 'g'); cr(rc(c, -0.72, 0.08, 0.0, 0.52), 0, '#e8b03c', 's'); cr(rc(c, 0.3, 0.0, 0.88, 0.42), 0, '#6f9a5a', 'w');
  cr(rc(c, -0.78, -0.94, 0.34, -0.26), 1, '#f0dcae', 'w'); cr(rc(c, 0.42, -0.72, 0.96, 0.22), 1, '#e8804a', 's'); cr(rc(c, -0.92, -0.18, -0.36, 0.4), 1, '#5f86b0', 'g'); cr(rc(c, -0.2, -0.8, 0.62, -0.12), 2, '#d9604a', 'g'); if (c.z > 1) { cr(rc(c, -0.88, -0.74, -0.28, -0.3), 2, '#e8b03c', 's'); cr(rc(c, 0.1, -0.92, 0.72, -0.38), 3, '#4a8a94', 'w'); }
  const k = c.z > 1 ? 4 : 3, gr = c.z > 1 ? rc(c, 0.16, -0.86, 0.66, -0.44) : rc(c, -0.12, -0.72, 0.54, -0.2), y = G + k * (h + 0.012) - 0.0055; glassBox(c, gr, y, 0.07 * s, wd, '#9ad0bc', 0.6, 0.09); glassGable(c, grow(gr, 0.01), y + 0.07 * s, 0.07 * s, true, wd, '#a8d8c8', 0.55);
  // zig-zag outside stair on the front
  const st = 7, sy = G + h + 0.013; for (let i = 0; i < st; i++) bx(c, [U * 0.06 + (i * U * 0.2) / st, V * 0.1, U * 0.06 + ((i + 1) * U * 0.2) / st, V * 0.24], G, ((sy - G) * (i + 1)) / st - 0.002, '#a8743f', '#d3a468');
  // crane arm, workbenches, planters
  const cu = -U * 0.62, cv = -V * 0.52, ct = G + (c.z > 1 ? 3 : 2) * (h + 0.012); mbx(c, [cu - 0.012 * s, cv - 0.012 * s, cu + 0.012 * s, cv + 0.012 * s], ct - 0.01, 0.2 * s, '#e8b03c'); strut(c, [cu - 0.05 * s, ct + 0.18 * s, cv], [cu + 0.02 * s, ct + 0.18 * s, cv + 0.34 * V], 0.008 * s, '#e8b03c'); strut(c, [cu + 0.018 * s, ct + 0.18 * s, cv + 0.33 * V], [cu + 0.018 * s, ct + 0.05 * s, cv + 0.33 * V], 0.002 * s, '#6b5a48'); f.box(f.b.s, cu + 0.018 * s, ct + 0.02 * s, cv + 0.33 * V, 0.045 * s, 0.03 * s, 0.045 * s, K(c, wd), { top: K(c, '#e2b880') });
  for (let i = 0; i < 2 + 2 * c.z; i++) { const u = -U * 0.84 + (i * U * 1.66) / (1 + 2 * c.z); if (i % 2) stall(c, u, V * 0.76, G + 0.0025, ['#4a8a94', '#e8804a', '#6f9a5a'][i % 3], '#f6ead0', 0.75 + 0.25 * s); else { crate(c, u, V * 0.76, G + 0.0025, '#d3a468', 1.2); crate(c, u + 0.02, V * 0.76, G + 0.0025 + 0.0264, '#8fae5c', 1); } } tree(c, U * 0.86, V * 0.7, 0.5 * s, false, G + 0.0025);
}

/* ------------------------------------------------------------------------------------------ */
/* Office towers                                                                                */
/* ------------------------------------------------------------------------------------------ */

const TH = (c: C): number => [0.95, 1.3, 1.6][c.z - 1];

/** Early skyscraper on a U plan: twin brick shafts either side of a deep light court, joined by arched bridges. */
function lightCourtTower(lot: Lot): void {
  const c = mk(lot, 683), { U, V, s } = c;
  ground(c, '#aa9c88'); const H = TH(c), pod: R = rc(c, -0.9, -0.88, 0.9, 0.62), w = '#c8845a', tr = '#f2dfb4', yp = G + 0.17; bx(c, pod, G, 0.17, tr, '#8a6f5c'); bx(c, grow(pod, 0.012), yp - 0.022, 0.02, '#e2c890'); bx(c, grow(pod, 0.006), G, 0.024, '#8f7a60');
  for (const d of [0, 1]) { const q = side(pod, d); arches(c, q, -q.hw + 0.02, q.hw - 0.02, 3 + 2 * c.z, G + 0.026, 0.108, '#e2c890', '#5a7280', 0.2); }
  const shafts = [rc(c, -0.82, -0.8, -0.24, 0.5), rc(c, 0.24, -0.8, 0.82, 0.5)], back = rc(c, -0.24, -0.785, 0.24, -0.38), ys = yp + H * 0.74;
  const shaft = (r: R, y0: number, y1: number, sd: number): void => { mass(c, () => rectRing(...r), y0, y1 - y0, w, '#4c6474', { masonry: true, office: true, seed: sd, n: Math.max(2, Math.round((y1 - y0) / 0.105)), top: '#8a6f5c' }); for (const d of [0, 1, 3]) { const q = side(r, d), k = Math.max(2, Math.round((2 * q.hw) / 0.17)); for (let i = 0; i <= k; i++) { const a = -q.hw + (i * 2 * q.hw) / k; sb(c, q, Math.max(-q.hw, a - 0.008), Math.min(q.hw, a + 0.008), 0, 0.012, y0, y1 - y0 + 0.012, tr); } } };
  shafts.forEach((r, i) => shaft(r, yp, ys, i * 11)); mass(c, () => rectRing(back[0] - 0.002, back[1], back[2] + 0.002, back[3]), yp, ys - yp - 0.03, '#b87450', '#4c6474', { masonry: true, office: true, seed: 5, top: '#8a6f5c' });
  for (const r of shafts) { bx(c, grow(r, 0.024), ys, 0.022, tr, '#8a6f5c'); const u = grow(r, -0.04 * (0.7 + 0.3 * s)), y1 = yp + H * 0.92; shaft(u, ys + 0.022, y1, 23); bx(c, grow(u, 0.02), y1, 0.018, tr, '#8a6f5c');
    // open temple crown with copper roof
    const k = grow(u, -0.025 * s), y2 = y1 + 0.018, h = 0.085 * s; bx(c, grow(k, -0.03 * s), y2, h, '#d9a878'); posts(c, k, y2, h, tr, 0.075 * s, 0.013 * s); bx(c, grow(k, 0.012), y2 + h, 0.016, tr); roof(c, k, y2 + h + 0.016, 0.11 * s, '#4f9a84', { kind: 'hip', trim: '#e2c890' }); const um = (k[0] + k[2]) / 2, vm = (k[1] + k[3]) / 2; mcyl(c, um, vm, y2 + h + 0.12 * s, 0.005 * s, 0.09 * s, '#d9b25a', 0.001, 5); if (c.on) lamp(c, um, k[3] - 0.011, y2 + 0.004, 0.03 * s, 0.014, 0.012, '#ffd890', 2.6); }
  // bridges over the court
  const nb = 2 + c.z; for (let i = 0; i < nb; i++) { const y = yp + H * (0.14 + (i * 0.54) / Math.max(1, nb - 1)), b: R = [shafts[0][2] + 0.013, V * 0.16, shafts[1][0] - 0.013, V * 0.36]; bx(c, b, y, 0.07, '#e2c890', '#8a6f5c'); const q = side(b, 0); arches(c, q, -q.hw, q.hw, 2 + (c.z > 1 ? 1 : 0), y + 0.012, 0.045, tr, '#5a7280', 0.21); for (let j = 0; j < 4; j++) { const x = (j / 4) * q.hw; for (const d of [-1, 1]) bx(c, d > 0 ? [x, b[1] + 0.01, x + q.hw / 4 - 0.001, b[3] - 0.01] : [-x - q.hw / 4 + 0.001, b[1] + 0.01, -x, b[3] - 0.01], y - 0.012 - 0.045 * (j / 4) ** 2, 0.0115 + 0.045 * (j / 4) ** 2, tr); } }
  const pf = side(pod, 0); sb(c, pf, -0.1 * s, 0.1 * s, 0, 0.05 * s, G + 0.13, 0.018, '#4f9a84'); door(c, { ...pf, cv: pf.cv + 0.006 }, 0, G + 0.001, 0.05, 0.115, '#8a5a34', '#d9b25a'); for (const a of [-0.8, 0.8]) tree(c, a * U, V * 0.82, 0.5 * s); lampAt(c, -U * 0.3, V * 0.82); lampAt(c, U * 0.3, V * 0.82);
}

/** Floors hung on cables from a roof truss, leaving the plaza open round a single concrete core. */
function hungFloorTower(lot: Lot): void {
  const c = mk(lot, 691), { f, U, V, s } = c;
  ground(c, '#b2a894'); const H = TH(c) * 0.98, core: R = rc(c, -0.24, -0.34, 0.24, 0.14), b: R = rc(c, -0.72, -0.82, 0.72, 0.62), y0 = G + 0.3 * (0.6 + 0.4 * s), n = Math.max(5, Math.round((H - 0.36) / 0.105)), fh = (G + H - 0.14 - y0) / n, yt = y0 + n * fh;
  bx(c, core, G, H + 0.12 * s, '#d9b890', '#b89a78'); for (const d of [0, 1]) { const w = side(core, d); for (const k of [-0.5, 0, 0.5]) sb(c, w, k * w.hw * 1.2 - 0.004, k * w.hw * 1.2 + 0.004, 0, 0.004, G, y0 - G, '#b8946c'); } door(c, side(core, 0), 0, G, 0.05, 0.12, '#c8643c', '#fbeccb');
  for (let i = 0; i < n; i++) { const y = y0 + i * fh, gap = i === n >> 1; bx(c, grow(b, 0.012), y, 0.018, '#f2e2b8'); if (gap) { bx(c, grow(core, 0.05 * s), y + 0.018, fh - 0.018, '#c8643c'); for (const [a, e] of [[-0.55, 0.42], [0, 0.46], [0.5, 0.36], [0.55, -0.1], [0.55, -0.6]]) bush(c, a * U, e * V, 0.034 * s, '#5f9a45', y + 0.018); continue; } for (let k = 0; k < 4; k++) { const w = side(grow(b, -0.02), k), m = 3 + 2 * c.z, g = (2 * w.hw) / m; for (let j = 0; j < m; j++) pane(c, w, -w.hw + j * g + (j ? 0.003 : 0), -w.hw + (j + 1) * g - (j < m - 1 ? 0.003 : 0), y + 0.018, y + fh, j % 2 ? '#5f8c9c' : '#6f9caa', hash01(j + k * 9, i + c.seed, 5158) > 0.35 ? 0.2 : 0.13, 0); } }
  bx(c, grow(b, 0.012), yt, 0.018, '#f2e2b8', '#a8b07a');
  // cables, hat truss, mast
  const q = grow(b, 0.018); for (const d of [0, 1, 2, 3]) { const w = side(q, d), k = 2 + c.z; for (let i = 0; i <= k; i++) { const a = -w.hw + 0.02 + (i * (2 * w.hw - 0.04)) / k; strut(c, at(w, a, 0.002, y0), at(w, a, 0.002, yt + 0.1 * s), 0.0045 * (0.7 + 0.3 * s), '#c8643c', true); } const y2 = yt + 0.1 * s; strut(c, at(w, -w.hw, 0, y2), at(w, w.hw, 0, y2), 0.0115 * (0.6 + 0.4 * s), '#c8643c'); }
  const y2 = yt + 0.1 * s, cu = (core[0] + core[2]) / 2, cv = (core[1] + core[3]) / 2, ap = G + H + 0.12 * s; for (const [a, e] of [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]], [q[2], cv], [q[0], cv], [cu, q[3]], [cu, q[1]]]) { strut(c, [a, y2, e], [cu + Math.sign(a - cu) * (core[2] - cu) * 0.8 * (a === cu ? 0 : 1), ap - 0.02, cv + Math.sign(e - cv) * (core[3] - cv) * 0.8 * (e === cv ? 0 : 1)], 0.009 * (0.6 + 0.4 * s), '#c8643c'); strut(c, [a, y2, e], [cu, y2, cv], 0.007 * (0.6 + 0.4 * s), '#c8643c'); }
  cyl(c, cu, cv, ap, 0.05 * s, 0.05 * s, '#f2e2b8', 0.04 * s, 10); mcyl(c, cu, cv, ap + 0.05 * s, 0.012 * s, 0.3 * s, '#f2e2b8', 0.004 * s, 7); for (const k of [0.1, 0.17]) cyl(c, cu, cv, ap + k * s, 0.028 * s, 0.012 * s, '#c8643c', 0.028 * s, 9); lamp(c, cu, cv, ap + 0.35 * s, 0.014 * s, 0.014 * s, 0.014 * s, '#ff8060', 3);
  // plaza
  basin(c, rc(c, -0.9, 0.7, -0.16, 0.93), '#d9c49a', '#4a9aac'); for (let i = 0; i < 2 + c.z; i++) { planter(c, [U * 0.06 + i * 0.16 * s, V * 0.76, U * 0.06 + i * 0.16 * s + 0.09, V * 0.88]); } tree(c, U * 0.86, -V * 0.86, 0.45 * s); tree(c, -U * 0.86, V * 0.5, 0.45 * s); detail(f, () => { bench(f, -U * 0.5, V * 0.3, false); bench(f, U * 0.5, V * 0.3, false); });
}

/** Rounded-triangle office drums stacked with open, tree-filled courts between them. */
function skyCourtTower(lot: Lot): void {
  const c = mk(lot, 701), { f, U, V, s } = c;
  ground(c, '#b5a78e'); patch(c, rc(c, -0.96, -0.96, 0.96, 0.96), '#93ae58'); const H = TH(c) * 1.05, k = 3 + (c.z > 1 ? 1 : 0), cv = -V * 0.06, gap = 0.1 * (0.6 + 0.4 * s), bh = (H - gap * k) / k, N = 30;
  const R = (q: number, rot: number, d = 0): Pt2[] => curve(N, (a) => Math.cos(a) * (U * 0.78 * q * (1 + 0.13 * Math.cos(3 * (a - rot))) + d), (a) => cv + Math.sin(a) * (V * 0.78 * q * (1 + 0.13 * Math.cos(3 * (a - rot))) + d));
  loft(c, R(1.06, 0.5), R(1.06, 0.5), G + 0.0025, G + 0.016, '#e2cc9c', '#e2cc9c'); let y = G + 0.016; const cols = ['#c8704a', '#d98e54', '#e2aa64', '#ecc682'];
  for (let i = 0; i < k; i++) {
    const rot = 0.5 + i * 0.42, q = 1 - i * 0.07, core = ringAt(10, U * 0.26 * q, 0, cv); loft(c, core, core, y, y + gap, '#f2e2bc'); for (let j = 0; j < 6; j++) { const a = rot + (j / 6) * Math.PI * 2, p: V3 = [Math.cos(a) * U * 0.62 * q, y, cv + Math.sin(a) * V * 0.62 * q]; strut(c, p, [p[0], y + gap, p[2]], 0.009 * (0.6 + 0.4 * s), '#f2e2bc'); }
    if (i) for (let j = 0; j < 6; j++) { const a = rot + ((j + 0.5) / 6) * Math.PI * 2; f.dome(f.b.s, Math.cos(a) * U * 0.6 * q, y, cv + Math.sin(a) * V * 0.6 * q, gap * (0.38 + 0.1 * (j % 2)), K(c, j % 2 ? '#5f9a45' : '#8fb84a'), 7, 3, 1.3); }
    else for (const a of [0.9, 2.2]) { const w: S = { cu: Math.cos(a) * U * 0.25, cv: cv + Math.sin(a) * U * 0.25, nu: Math.cos(a), nv: Math.sin(a), hw: 0.05 }; pane(c, w, -0.03 * s, 0.03 * s, y, y + gap * 0.86, '#5f8c94', 0.22, 0.004, { noJambs: true, noSill: true, noLintel: true, bar: null }); }
    // lit paving along each open court, with downlights under the floor above
    if (i) { const qa = q + 0.07, ra = rot - 0.42, A = R(qa, ra, -0.004), B = R(qa, ra, -0.075 * (0.6 + 0.4 * s)); for (let j = 0; j < N; j++) { const b = (j + 1) % N; glow(c, [[A[j][0], y + 0.0025, A[j][1]], [A[b][0], y + 0.0025, A[b][1]], [B[b][0], y + 0.0025, B[b][1]], [B[j][0], y + 0.0025, B[j][1]]], '#e8c890', 2.3); } }
    { const Q = R(q, rot, -0.02); for (let j = 0; j < N; j += 3) lamp(c, Q[j][0], Q[j][1], y + gap - 0.014, 0.022, 0.013, 0.022, '#ffd890', 2.75); }
    y += gap; loft(c, R(q, rot, 0.022), R(q, rot, 0.022), y, y + 0.02, '#fbeccb', '#fbeccb'); mass(c, () => R(q, rot), y + 0.02, bh - 0.0705, cols[i % 4], '#5f8c9c', { office: true, seed: i * 13, n: Math.max(2, Math.round(bh / 0.1)) });
    const nf = 10; for (let j = 0; j < N; j += Math.round(N / nf)) { const p = R(q, rot, 0.006)[j]; strut(c, [p[0], y + 0.02, p[1]], [p[0], y + bh - 0.02, p[1]], 0.0062 * (0.7 + 0.3 * s), '#fbeccb'); } y += bh - 0.02; loft(c, R(q, rot, 0.022), R(q, rot, 0.022), y - 0.002, y + 0.02, '#fbeccb', i === k - 1 ? '#4f7f40' : '#557f42'); y += 0.02;
  }
  const q = 1 - (k - 1) * 0.07, rot = 0.5 + (k - 1) * 0.42; for (let j = 0; j < 5; j++) { const a = rot + (j / 5) * 6.28 + 0.3; tree(c, Math.cos(a) * U * 0.48 * q, cv + Math.sin(a) * V * 0.48 * q, 0.36 * s, false, y); } lathe(c, 0, cv, [[U * 0.3, y], [U * 0.3, y + 0.05 * s], [0.002, y + 0.09 * s]], 14, '#6fa0a4', { hex2: '#4f7fa0' });
  patch(c, [-0.07 * s, V * 0.5, 0.07 * s, V * 0.97], '#e2cc9c', 2); for (const [a, b] of [[-0.84, 0.84], [0.84, 0.84], [-0.86, -0.86], [0.86, -0.86]]) tree(c, a * U, b * V, 0.55 * s, false, G + 0.0025);
}

/** Slim office slab with two glazed lift shafts and zig-zag stair braces climbing its street face. */
function liftLadderTower(lot: Lot): void {
  const c = mk(lot, 709), { f, U, V, s } = c;
  ground(c, '#aca28f'); const H = TH(c), b: R = rc(c, -0.72, -0.86, 0.72, -0.02), y0 = G + 0.13, n = Math.max(6, Math.round((H - 0.13) / 0.11)), fh = (G + H - y0) / n, w = side(b, 0), t = G + H; const pod: R = rc(c, -0.92, -0.92, 0.92, 0.34); glassBox(c, pod, G, 0.118, '#d98a3c', '#6f98a4', 0.21, 0.14); bx(c, grow(pod, 0.012), G + 0.118, 0.014, '#f2e2bc', '#94ac5c');
  bx(c, b, y0, t - y0, '#3f7a88', '#8f8a78'); for (let i = 0; i < n; i++) { const y = y0 + i * fh; bx(c, grow(b, 0.014), y + (i ? 0 : 0.0025), 0.026, '#f2e2bc'); for (const d of [0, 1, 2, 3]) { const q = side(b, d), m = d % 2 ? 2 + c.z : 4 + 2 * c.z, g = (2 * q.hw) / m; for (let j = 0; j < m; j++) pane(c, q, -q.hw + j * g + 0.005, -q.hw + (j + 1) * g - 0.005, y + 0.034, y + fh - 0.008, (i + j) % 3 ? '#6f9caa' : '#8fb4b8', hash01(j + d * 11, i + c.seed, 5159) > 0.4 ? 0.205 : 0.13, 0.004); } } bx(c, grow(b, 0.014), t, 0.022, '#f2e2bc', '#8f8a78');
  // coloured end fins
  for (const d of [1, 3]) { const q = side(b, d); for (const [k, hex] of [[-0.42, '#d9603c'], [0, '#f0b83c'], [0.42, '#d9603c']] as [number, string][]) sb(c, q, k * q.hw - 0.014 * s, k * q.hw + 0.014 * s, 0.0141, 0.044, y0 + 0.003, t - y0 + (0.05 + (k ? 0 : 0.05)) * s, hex); }
  // lift shafts with cabins
  const sw = 0.062 * (0.65 + 0.35 * s), xs = [-w.hw * 0.62, w.hw * 0.62], o0 = 0.045, o1 = o0 + sw * 1.7; xs.forEach((x, k) => { const L: R = [x - sw, b[3] + o0, x + sw, b[3] + o1], h = t - G + 0.13 * s; for (const [a, e] of [[0, 1], [2, 1], [2, 3], [0, 3]] as const) bx(c, [L[a] - 0.006, L[e] - 0.006, L[a] + 0.006, L[e] + 0.006], G + 0.1325, h - 0.1325, '#d98a3c'); for (let i = 0; i <= n; i++) { const y = y0 + 0.006 + i * fh; for (const d of [0, 1, 3]) sb(c, side(L, d), -side(L, d).hw + 0.006, side(L, d).hw - 0.006, -0.004, 0.004, y, 0.01, '#d98a3c'); if (i) bx(c, [x - sw * 0.6, b[3] + 0.014, x + sw * 0.6, b[3] + o0], y, 0.01, '#f2e2bc'); } f.rbox(f.b.g, L[0] + 0.004, L[1] + 0.004, L[2] - 0.004, L[3] - 0.004, G + 0.1325, h - 0.1325, glassCol(c, '#a8d0d0'), { e: c.on ? 0.17 : 0 }); for (const j of [0.22 + k * 0.3, 0.72 - k * 0.12]) { const y = y0 + (t - y0) * j; bx(c, [L[0] + 0.0015, L[1] + 0.0015, L[2] - 0.0015, L[3] + 0.0085], y, 0.07, k ? '#f0b83c' : '#d9503c'); pane(c, side([L[0], L[1], L[2], L[3] + 0.0085], 0), -sw * 0.7, sw * 0.7, y + 0.02, y + 0.058, '#8fb8c0', 0.22, 0.003); } bx(c, grow(L, 0.01), G + h, 0.03, '#d98a3c', '#f2e2bc'); lamp(c, x, (L[1] + L[3]) / 2, G + h + 0.03, 0.02, 0.02, 0.02, '#ffb070', 2.8); });
  // stair braces between the shafts
  const xa = xs[0] + sw + 0.01, xb = xs[1] - sw - 0.01, zo = o0 + sw * 0.85; for (let i = 0; i < n; i++) { const y = y0 + 0.012 + i * fh, l = i % 2 === 0, a: V3 = at(w, l ? xa : xb, zo, y), e: V3 = at(w, l ? xb : xa, zo, y + fh); strut(c, a, e, 0.0095 * (0.6 + 0.4 * s), '#f2e2bc'); detail(f, () => strut(c, [a[0], a[1] + 0.036, a[2]], [e[0], e[1] + 0.036, e[2]], 0.003, '#d9603c', true)); }
  for (let i = 0; i < 2 + c.z; i++) { const u = b[0] + 0.1 * s + i * 0.14 * s; if (u > b[2] - 0.05) break; bx(c, [u - 0.04 * s, b[1] + 0.08 * s, u + 0.04 * s, b[1] + 0.17 * s], t + 0.022, 0.05 * s, '#d9c49a', '#7a8a8c'); }
  terrace(c, rc(c, -0.9, 0.5, -0.1, 0.94), G, ['#d9603c', '#f0b83c', '#f2e2bc']); for (const a of [0.3, 0.62, 0.9]) tree(c, a * U, V * 0.76, 0.48 * s);
}

/* ------------------------------------------------------------------------------------------ */
/* Business parks                                                                               */
/* ------------------------------------------------------------------------------------------ */

/** Round office pavilions scattered in an orchard and joined by raised timber walkways. */
function orchardPavilions(lot: Lot): void {
  const c = mk(lot, 719), { f, U, V, s } = c;
  ground(c, '#8fae55'); const P: [number, number, number, number, string][] = [[-0.46, -0.44, 0.44, 3, '#c8704a'], [0.52, -0.5, 0.36, 2, '#d9a04c'], [0.44, 0.34, 0.4, 2, '#4f8a88'], [-0.5, 0.5, 0.3, 1, '#c85a5a']], wy = G + 0.1335;
  P.forEach(([a, b, r0, n0, hex], k) => { const u = a * U, v = b * V, r = r0 * U, n = n0 + (c.z > 1 && n0 > 1 ? 1 : 0), N = 18; let y = G; loft(c, ringAt(N, r + 0.02, u, v), ringAt(N, r + 0.02, u, v), G, G + 0.008, '#dcc898', '#dcc898'); for (let i = 0; i < n; i++) { const q = r * (1 - 0.05 * ((i + k) % 2)), h = 0.13; glassLoft(c, ringAt(N, q * 0.93, u, v), ringAt(N, q * 0.93, u, v), y + (i ? 0 : 0.008), y + h - 0.022, i % 2 ? '#7faab0' : '#6f98a4', 2.32 - 0.06 * (i % 2)); for (let j = 0; j < N; j++) { const an = (j / N) * Math.PI * 2; if (j % 2 === 0) strut(c, [u + Math.cos(an) * q * 0.97, y + 0.008, v + Math.sin(an) * q * 0.97], [u + Math.cos(an + 0.17) * q * 0.97, y + h - 0.022, v + Math.sin(an + 0.17) * q * 0.97], 0.0055 * (0.7 + 0.3 * s), '#d9a868'); } loft(c, ringAt(N, q, u, v), ringAt(N, q * 1.03, u, v), y + h - 0.022, y + h, hex, i === n - 1 ? '#5f8a48' : '#dcc898'); y += h; } loft(c, ringAt(12, r * 0.38, u, v), ringAt(12, r * 0.38, u, v), y, y + 0.02, '#f2e2bc'); glassLoft(c, ringAt(12, r * 0.34, u, v), ringAt(12, r * 0.05, u, v), y + 0.02, y + 0.02 + 0.05 * s, '#a8d0c8', 2.25, true); rim(c, ringAt(N, r * 1.03 * (1 - 0.05 * ((n - 1 + k) % 2)), u, v), ringAt(N, r * 1.03 * (1 - 0.05 * ((n - 1 + k) % 2)) - 0.024, u, v), y, y + 0.026, '#fbeccb'); });
  const walk = (i: number, j: number): void => { const a = P[i], b = P[j], A: Pt2 = [a[0] * U, a[1] * V], B: Pt2 = [b[0] * U, b[1] * V], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, r0 = a[2] * U * 0.92, r1 = L - b[2] * U * 0.92, w = 0.034 * (0.65 + 0.35 * s); if (r1 - r0 < 0.02) return; const Q = (t: number, o: number, y: number): V3 => [A[0] + ux * t - uz * o, y, A[1] + uz * t + ux * o], de = K(c, '#d9a868'), ed = K(c, '#a8704a'); f.quad(f.b.s, Q(r0, w, wy), Q(r1, w, wy), Q(r1, -w, wy), Q(r0, -w, wy), de); f.quad(f.b.s, Q(r0, -w, wy - 0.014), Q(r1, -w, wy - 0.014), Q(r1, w, wy - 0.014), Q(r0, w, wy - 0.014), ed); f.quad(f.b.s, Q(r0, w, wy - 0.014), Q(r1, w, wy - 0.014), Q(r1, w, wy), Q(r0, w, wy), ed); f.quad(f.b.s, Q(r1, -w, wy - 0.014), Q(r0, -w, wy - 0.014), Q(r0, -w, wy), Q(r1, -w, wy), ed); for (const o of [-w, w]) strut(c, Q(r0, o, wy + 0.03), Q(r1, o, wy + 0.03), 0.0035, '#f2e2bc'); const k = Math.max(1, Math.round((r1 - r0) / 0.12)); for (let m = 0; m <= k; m++) for (const o of [-w, w]) strut(c, Q(r0 + ((r1 - r0) * m) / k, o, m % 2 ? G : wy), Q(r0 + ((r1 - r0) * m) / k, o, wy + 0.03), 0.004, '#a8704a'); }; walk(0, 1); walk(1, 2); walk(2, 3); walk(3, 0); walk(0, 2);
  const far = (u: number, v: number): boolean => P.every(([a, b, r]) => Math.hypot(u - a * U, v - b * V) > r * U + 0.07 * s); let q = 0; const st = 0.19 * s; for (let v = -V * 0.88; v < V * 0.95; v += st) for (let u = -U * 0.88; u < U * 0.95; u += st) if (far(u, v)) { tree(c, u, v, 0.42 * s); if (q++ % 2) detail(f, () => { for (let k = 0; k < 4; k++) f.dome(f.b.s, u + Math.cos(k * 1.7) * 0.045 * s, G, v + Math.sin(k * 1.7) * 0.045 * s, 0.007, K(c, '#d9402f'), 5, 2, 1); }); }
  patch(c, [-U * 0.1, V * 0.62, U * 0.06, V * 0.97], '#dcc898'); if (c.on) for (const [a, b] of [[-0.02, 0.8], [0.06, 0]]) lampAt(c, a * U + 0.05, b * V);
}

/** Converted riverside mill: brick office ranges round a weir pond, tall chimney, bell turret and iron footbridge. */
function millPondOffices(lot: Lot): void {
  const c = mk(lot, 727), { f, U, V, s } = c;
  ground(c, '#8aa552'); const n = fl(c, 2), br = '#b8683f', tr = '#eed8a8', A: R = rc(c, -0.94, -0.94, 0.94, -0.42), B: R = rc(c, -0.94, -0.42, -0.5, 0.7);
  const t = block(c, A, G, n + 1, { w: br, t: tr, g: '#4f6670', gh: 0.13, bay: 0.13, wf: 0.6, office: true, plinth: '#7a5a48', wh: 0.07 }); roof(c, A, t, (A[3] - A[1]) * 0.36, '#5f7280', { ridgeU: true, wall: br, trim: tr }); const t2 = block(c, B, G, n, { w: '#c87a4c', t: tr, g: '#4f6670', gh: 0.13, bay: 0.13, wf: 0.6, office: true, blind: [2], plinth: '#7a5a48', wh: 0.07 }); roof(c, [B[0], B[1] - 0.04, B[2], B[3]], t2, (B[2] - B[0]) * 0.4, '#5f7280', { ridgeU: false, wall: '#c87a4c', trim: tr });
  for (let i = 0; i < 2 + 2 * c.z; i++) { const u = A[0] + 0.12 + (i * (A[2] - A[0] - 0.24)) / (1 + 2 * c.z), v = A[3] - (A[3] - A[1]) * 0.24, y = t + (A[3] - A[1]) * 0.36 * 0.48 + 0.016; f.quad(f.b.g, [u - 0.035, y - 0.03 * 0.72 + 0.004, v + 0.03], [u + 0.035, y - 0.03 * 0.72 + 0.004, v + 0.03], [u + 0.035, y + 0.03 * 0.72 + 0.006, v - 0.03], [u - 0.035, y + 0.03 * 0.72 + 0.006, v - 0.03], glassCol(c, '#8fb8c0'), c.on ? 0.2 : 0); }
  // stair tower with bell turret
  const T: R = [B[2] - 0.02, A[3] - 0.02, B[2] + 0.15 * s, A[3] + 0.15 * s], th = t - G + 0.1 * s; bx(c, T, G, th, br); for (const k of [0.4, 0.75]) bx(c, grow(T, 0.007), G + th * k, 0.012, tr); bx(c, grow(T, 0.014), G + th, 0.018, tr); for (const d of [0, 1]) { const w = side(T, d); for (let i = 0; i < n + 1; i++) arch(c, w, 0, G + 0.05 + i * 0.12, 0.022 * s, 0.085, '#4f6670', 0.2, 0.0085); } const k0 = grow(T, -0.035 * s); posts(c, k0, G + th + 0.018, 0.07 * s, '#fbeccb', 0.2, 0.012 * s); cyl(c, (T[0] + T[2]) / 2, (T[1] + T[3]) / 2, G + th + 0.034 * s, 0.022 * s, 0.03 * s, '#d9a43c', 0.01 * s, 8); roof(c, k0, G + th + 0.018 + 0.07 * s, 0.1 * s, '#4f9a84', { kind: 'hip', trim: '#fbeccb', overhang: 0.018 });
  // round chimney
  const cu = U * 0.74, cv = -V * 0.3, ch = t - G + 0.34 * s; bx(c, [cu - 0.06 * s, cv - 0.06 * s, cu + 0.06 * s, cv + 0.06 * s], G, 0.12 * s, br, tr); loft(c, ringAt(12, 0.046 * s, cu, cv), ringAt(12, 0.029 * s, cu, cv), G + 0.12 * s, G + ch, '#c87a4c'); for (const k of [0, 0.022]) loft(c, ringAt(12, (0.036 + k * 0.3) * s, cu, cv), ringAt(12, (0.036 + k * 0.3) * s, cu, cv), G + ch - (0.05 - k) * s, G + ch - (0.038 - k) * s, tr); 
  // pond with weir, bridge, rowing boat
  const O: Pt2[] = curve(22, (a) => U * 0.24 + Math.cos(a) * U * 0.62 * (1 + 0.07 * Math.sin(2 * a + 1)), (a) => V * 0.36 + Math.sin(a) * V * 0.42 * (1 + 0.06 * Math.cos(3 * a))); const inn = O.map(([u, v]): Pt2 => [U * 0.24 + (u - U * 0.24) * 0.94, V * 0.36 + (v - V * 0.36) * 0.94]); loft(c, O, O, G, G + 0.014, '#cdb488', '#cdb488', false); { const gl = K(c, '#4a9aa8'), rm = K(c, '#d8c49a'); for (let i = 0; i < O.length; i++) { const j = (i + 1) % O.length; f.quad(f.b.s, [O[i][0], G + 0.014, O[i][1]], [O[j][0], G + 0.014, O[j][1]], [inn[j][0], G + 0.014, inn[j][1]], [inn[i][0], G + 0.014, inn[i][1]], rm); f.tri(f.b.g, [U * 0.24, G + 0.012, V * 0.36], [inn[i][0], G + 0.012, inn[i][1]], [inn[j][0], G + 0.012, inn[j][1]], gl); } }
  const N = 8, bw = 0.036 * s, bv = V * 0.36, by = (q: number): number => G + 0.016 + Math.sin(q * Math.PI) * 0.06 * s, X = (q: number): number => -U * 0.44 + q * U * 1.36; for (let i = 0; i < N; i++) { const p = i / N, q = (i + 1) / N; f.quad(f.b.s, [X(p), by(p), bv + bw], [X(q), by(q), bv + bw], [X(q), by(q), bv - bw], [X(p), by(p), bv - bw], K(c, '#c89a64')); f.quad(f.b.s, [X(p), by(p) - 0.012, bv - bw], [X(q), by(q) - 0.012, bv - bw], [X(q), by(q) - 0.012, bv + bw], [X(p), by(p) - 0.012, bv + bw], K(c, '#2f6a5a')); for (const d of [-1, 1]) { strut(c, [X(p), by(p) - 0.004, bv + d * bw], [X(q), by(q) - 0.004, bv + d * bw], 0.006, '#2f6a5a'); strut(c, [X(p), by(p) + 0.034 * s, bv + d * bw], [X(q), by(q) + 0.034 * s, bv + d * bw], 0.004, '#2f6a5a'); strut(c, [X(p), by(p), bv + d * bw], [X(q), by(q) + 0.034 * s, bv + d * bw], 0.0026, '#2f6a5a'); } }
  boat(c, U * 0.34, V * 0.62, G + 0.013, 0.15 * s, '#c8503c', true); detail(f, () => { for (let i = 0; i < 4 * c.z; i++) { const a = i * 1.9, r = 0.55 + 0.25 * hash01(i, c.seed, 5160); const u = U * 0.24 + Math.cos(a) * U * 0.6 * r, v = V * 0.36 + Math.sin(a) * V * 0.4 * r; if (Math.abs(v - bv) < bw * 1.6) continue; f.cyl(f.b.s, u, G + 0.0125, v, 0.013 * s, 0.003, K(c, i % 3 ? '#6fa045' : '#f0a8b8'), 7); } });
  for (const [a, b] of [[-0.3, 0.84], [0.88, 0.88], [0.92, 0.02], [-0.76, 0.86]]) tree(c, a * U, b * V, 0.6 * s);
}

/** Mid-century garden offices: long glass fingers under butterfly roofs, planted courts between, joined by a stone spine. */
function gardenFingerOffices(lot: Lot): void {
  const c = mk(lot, 733), { f, U, V, s } = c;
  ground(c, '#8fae58'); const k = 2 + (c.z > 1 ? 1 : 0), sp: R = rc(c, -0.94, -0.94, 0.94, -0.62), h = 0.15 + 0.02 * c.z; bx(c, sp, G, h + 0.05, '#c89a6a', '#a8906c'); bx(c, grow(sp, 0.016), G + h + 0.05, 0.018, '#fbeccb', '#a89c7c'); detail(f, () => { const w = side(sp, 1); for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) sb(c, w, -w.hw + (i + (j % 2) * 0.5) * w.hw * 0.44 + 0.004, -w.hw + (i + 0.8 + (j % 2) * 0.5) * w.hw * 0.44, 0, 0.004, G + 0.02 + j * 0.034, 0.024, j % 2 ? '#b8875a' : '#dcb484'); });
  const cell = (U * 1.88) / k, fw = cell * 0.44, ends = [0.62, 0.12, 0.38], hues = ['#f0c98a', '#e8dcb8', '#dda878'];
  patch(c, rc(c, -0.95, -0.6, 0.95, 0.72), '#ddc79a'); patch(c, rc(c, -0.95, 0.72, 0.95, 0.96), '#c9b088', 2);
  for (let i = 0; i < k; i++) { const u0 = -U * 0.94 + i * cell + (i === k - 1 ? cell - fw : i * ((cell - fw) / Math.max(1, k - 1))), r: R = [u0, -V * 0.62, u0 + fw, V * ends[i]], um = u0 + fw / 2, y = G + 0.02; bx(c, grow(r, 0.02), G, 0.02, '#e2cc9c'); 
    for (const d of [0, 1, 3]) { const w = side(r, d), m = Math.max(2, Math.round((2 * w.hw) / 0.12)), g = (2 * w.hw) / m; for (let j = 0; j < m; j++) { pane(c, w, -w.hw + j * g + 0.004, -w.hw + (j + 1) * g - 0.004, y + 0.002, y + h - 0.03, '#6f9caa', hash01(j + i * 7, d + c.seed, 5161) > 0.3 ? 2.36 : 2.2, 0.003); } } bx(c, r, y, h - 0.03, '#3f6f78');
    // butterfly roof: two slopes falling to a central gutter
    const hi = h + 0.052 * s, lo = h - 0.028, o = 0.045, A: [number, number][] = [[r[0] - o, y + hi], [um, y + lo], [r[2] + o, y + hi]], th = 0.018, v0 = r[1] + 0.02, v1 = r[3] + 0.06, cr = K(c, hues[i]), un = K(c, '#d98a4c'); for (let q = 0; q < 2; q++) { const a = A[q], b = A[q + 1]; f.quad(f.b.s, [a[0], a[1], v1], [b[0], b[1], v1], [b[0], b[1], v0], [a[0], a[1], v0], q ? cr : shade(cr, 0.93)); f.quad(f.b.s, [a[0], a[1] - th, v0], [b[0], b[1] - th, v0], [b[0], b[1] - th, v1], [a[0], a[1] - th, v1], un); f.quad(f.b.s, [a[0], a[1] - th, v1], [b[0], b[1] - th, v1], [b[0], b[1], v1], [a[0], a[1], v1], un); f.quad(f.b.s, [b[0], b[1] - th, v0], [a[0], a[1] - th, v0], [a[0], a[1], v0], [b[0], b[1], v0], un); } f.quad(f.b.s, [A[2][0], A[2][1] - th, v1], [A[2][0], A[2][1] - th, v0], [A[2][0], A[2][1], v0], [A[2][0], A[2][1], v1], un); f.quad(f.b.s, [A[0][0], A[0][1] - th, v0], [A[0][0], A[0][1] - th, v1], [A[0][0], A[0][1], v1], [A[0][0], A[0][1], v0], un);
    // raised rooflights along both slopes
    { const Z = (u: number): number => y + lo + (Math.abs(u - um) / (fw / 2 + o)) * (hi - lo), nl = 2 + c.z, hl = (v1 - v0) / nl; for (let q = 0; q < nl; q++) for (const d of [-1, 1]) { const ua = um + d * fw * 0.2 - fw * 0.1, ub = ua + fw * 0.2, va = v0 + (q + 0.28) * hl, vb = v0 + (q + 0.72) * hl, yy = Math.max(Z(ua), Z(ub)) + 0.012; bx(c, [ua - 0.008, va - 0.008, ub + 0.008, vb + 0.008], Math.min(Z(ua), Z(ub)) - 0.006, yy - Math.min(Z(ua), Z(ub)) + 0.006, '#fbeccb'); f.flat(f.b.g, ua, va, ub, vb, yy + 0.003, glassCol(c, '#7fb0c0'), c.on ? 2.25 : 0); } }
    // clerestory glass filling the gap to the roof
    const cl = glassCol(c, '#8fb8c0'), e = c.on ? 2.26 : 0, yb = y + h - 0.03, Y = (u: number): number => y + lo - th + (Math.abs(u - um) / (fw / 2 + o)) * (hi - lo); f.quad(f.b.g, [r[2], yb, r[3]], [r[2], yb, r[1] + 0.02], [r[2], Y(r[2]), r[1] + 0.02], [r[2], Y(r[2]), r[3]], cl, e); f.quad(f.b.g, [r[0], yb, r[1] + 0.02], [r[0], yb, r[3]], [r[0], Y(r[0]), r[3]], [r[0], Y(r[0]), r[1] + 0.02], cl, e); f.tri(f.b.g, [um, yb, r[3]], [r[2], yb, r[3]], [r[2], Y(r[2]), r[3]], cl, e); f.tri(f.b.g, [r[0], yb, r[3]], [um, yb, r[3]], [r[0], Y(r[0]), r[3]], cl, e);
    for (const d of [-1, 1]) for (let q = 0; q <= 2 + c.z; q++) { const v = r[1] + 0.05 + (q * (v1 - 0.015 - r[1] - 0.05)) / (2 + c.z), uu = um + d * (fw / 2 + 0.028); strut(c, [uu, G + 0.02, v], [uu, Y(uu) - 0.001, v], 0.0055, '#fbeccb'); }
    // court to the right with pool, trees
    if (i < k - 1) { const nx = -U * 0.94 + (i + 1) * cell + (i + 1 === k - 1 ? cell - fw : (i + 1) * ((cell - fw) / Math.max(1, k - 1))), g0 = r[2] + 0.06, g1 = nx - 0.06, gm = (g0 + g1) / 2; if (g1 - g0 > 0.05) { if (i % 2) basin(c, [g0, -V * 0.42, g1, V * 0.1], '#f0e0b8', '#4a9aac', 0.016); else for (let q = 0; q < 2 + c.z; q++) hedge(c, [g0, -V * 0.5 + q * 0.13 * s, g1, -V * 0.5 + q * 0.13 * s + 0.07 * s], 0.026, q % 2 ? '#d9708a' : '#4f8a3c'); for (const z of [0.3, 0.58]) { loft(c, ringAt(10, 0.05 * s, gm, z * V), ringAt(10, 0.05 * s, gm, z * V), G + 0.0025, G + 0.018, '#f0e0b8', '#4f8a3c'); tree(c, gm, z * V, 0.5 * s, false, G + 0.018); } } }
  }
  const w: S = { cu: -U * 0.2, cv: V * 0.86, nu: 0, nv: 1, hw: 0.2 * s }; bx(c, [w.cu - 0.17 * s, V * 0.84, w.cu + 0.17 * s, V * 0.86], G, 0.06 * s, '#c89a6a', '#fbeccb'); sign(c, w, -0.14 * s, 0.14 * s, G + 0.014 * s, G + 0.05 * s, '#3f6f78', '#ffe2a0', 0.004, 1); for (const z of [-0.78, -0.52, 0.1]) tree(c, z * U, V * (z > 0 ? 0.84 : 0.88), 0.45 * s); park(c, rc(c, 0.2, 0.78, 0.94, 0.96), G);
}

/** Offices under one continuous meadow: planted roofs ramp up from the lawn to a tall glass bluff, cut by a zig-zag path. */
function meadowRoofCampus(lot: Lot): void {
  const c = mk(lot, 739), { f, U, V, s } = c;
  ground(c, '#93b058'); const n = 3, H = 0.38 * (0.62 + 0.38 * s); const cols = ['#a8964a', '#b8a656', '#9c9048'];
  for (let i = 0; i < n; i++) {
    const v0 = -V * 0.92 + i * V * 0.56, v1 = v0 + V * 0.5, hh = H * (1 - i * 0.24), u0 = -U * 0.94 + i * U * 0.06, u1 = U * (0.9 - i * 0.12), N = 8, hy = (q: number): number => G + 0.004 + hh * (q * q * (3 - 2 * q)), X = (q: number): number => u0 + (u1 - u0) * q, g = K(c, cols[i]), sl = K(c, '#fbeccb'), gl = glassCol(c, '#7fb0b0'), e = c.on ? 2.22 : 0;
    for (let k = 0; k < N; k++) {
      const p = k / N, q = (k + 1) / N, a = hy(p), b = hy(q), th = 0.026; f.quad(f.b.s, [X(p), a, v1 + 0.02], [X(q), b, v1 + 0.02], [X(q), b, v0], [X(p), a, v0], shade(g, k % 2 ? 0.96 : 1));
      const lo = (y: number): number => Math.max(G, y - th); if (b - G > 0.01) { f.quad(f.b.s, [X(p), lo(a), v1 + 0.02], [X(q), lo(b), v1 + 0.02], [X(q), b, v1 + 0.02], [X(p), a, v1 + 0.02], sl); f.quad(f.b.s, [X(q), lo(b), v0], [X(p), lo(a), v0], [X(p), a, v0], [X(q), b, v0], sl); }
      if (lo(b) - G > 0.02) { const la = Math.max(lo(a), G + 0.001); f.quad(f.b.g, [X(p), G, v1 - 0.012], [X(q), G, v1 - 0.012], [X(q), lo(b), v1 - 0.012], [X(p), la, v1 - 0.012], k % 2 ? gl : shade(gl, 0.93), e); f.quad(f.b.g, [X(q), G, v0 + 0.012], [X(p), G, v0 + 0.012], [X(p), la, v0 + 0.012], [X(q), lo(b), v0 + 0.012], gl, e); strut(c, [X(q), G, v1 - 0.006], [X(q), lo(b), v1 - 0.006], 0.0055, '#d9a868'); f.quad(f.b.s, [X(p), lo(a), v1 - 0.012], [X(p), lo(a), v1 + 0.02], [X(p), lo(a) + 0.0001, v1 + 0.02], [X(p), lo(a) + 0.0001, v1 - 0.012], sl); }
    }
    // bright kerb round all four edges, so the planted roof stands clear of the lawn
    const ks: [number, number][] = [[v1 + 0.02, -1], [v0, 1]], kw = 0.026, kh = 0.02;
    for (let k = 0; k < N; k++) {
      const p = k / N, q = (k + 1) / N, a = hy(p), b = hy(q);
      for (const [vo, d] of ks) {
        const vi = vo + d * kw, F = (A: V3, B: V3, D: V3, E: V3): void => (d < 0 ? f.quad(f.b.s, A, B, D, E, sl) : f.quad(f.b.s, B, A, E, D, sl));
        F([X(p), a, vo], [X(q), b, vo], [X(q), b + kh, vo], [X(p), a + kh, vo]); F([X(p), a + kh, vo], [X(q), b + kh, vo], [X(q), b + kh, vi], [X(p), a + kh, vi]); F([X(q), b, vi], [X(p), a, vi], [X(p), a + kh, vi], [X(q), b + kh, vi]);
      }
      // flower drifts follow the slope
      if (k > 0) for (let m = 0; m < 2; m++) {
        const ln = (v1 - v0 - 0.06) / 2, c0 = v0 + 0.04 + ln * (m + 0.05 + 0.4 * hash01(k * 2 + m, i + c.seed, 5165)), w = ln * (0.28 + 0.2 * hash01(k * 2 + m, i + c.seed, 5166)), s0 = 0.12, s1 = 0.88, Y = (z: number): number => a + (b - a) * z + 0.003, Z = (z: number): number => X(p) + (X(q) - X(p)) * z;
        f.quad(f.b.s, [Z(s0), Y(s0), c0 + w * 0.6], [Z(s1), Y(s1), c0 + w], [Z(s1), Y(s1), c0], [Z(s0), Y(s0), c0 + w * 0.1], K(c, ['#d970a0', '#f0c04a', '#e2703c', '#6f9a4a', '#fbf0d4'][(k + m * 2 + i) % 5]));
      }
    }
    bx(c, [u1 - 0.026, v0 + kw, u1 + 0.001, v1 + 0.02 - kw], hy(1) - 0.012, 0.032, '#fbeccb'); bx(c, [u0 - 0.004, v0, u0 + 0.022, v1 + 0.02], G, 0.026, '#fbeccb');
    // glass bluff at the high end with floor lines and balconies
    const w: S = { cu: u1, cv: (v0 + v1) / 2, nu: 1, nv: 0, hw: (v1 - v0) / 2 - 0.012 }, top = hy(1) - 0.026, m = Math.max(1, Math.round((top - G) / 0.11)); fc(c, w, -w.hw - 0.032, w.hw + 0.012, top, hy(1), sl, 0.0001); for (let j = 0; j < m; j++) { const y = G + ((top - G) * j) / m, h = (top - G) / m; for (let k = 0; k < 2 + c.z; k++) { const g0 = (2 * w.hw) / (2 + c.z); pane(c, w, -w.hw + k * g0 + 0.003, -w.hw + (k + 1) * g0 - 0.003, y + 0.012, y + h - 0.001, k % 2 ? '#6f9caa' : '#7fb0b0', hash01(k + i * 5, j + c.seed, 5162) > 0.3 ? 2.34 : 2.16, -0.001); } sb(c, w, -w.hw + 0.003, w.hw - 0.003, -0.01, 0.026, y, 0.012, '#fbeccb', '#d9a868'); }
    // meadow flowers, rooflights, trees and the path
    for (let k = 0; k < 2 + c.z; k++) { const q = 0.5 + (k * 0.42) / (1 + c.z), y = hy(q), u = X(q), v = (v0 + v1) / 2 + (k % 2 ? 0.1 : -0.1) * V; cyl(c, u, v, y - 0.03, 0.03 * s, 0.045, '#fbeccb', 0.03 * s, 10, '#a8d0d0'); }
    detail(f, () => { for (let k = 0; k < 8 * c.z; k++) { const q = 0.08 + (0.86 * (k + 0.55 * hash01(k, i + c.seed, 5163))) / (8 * c.z), v = v0 + 0.03 + (v1 - v0 - 0.04) * hash01(k, i + c.seed, 5164); f.dome(f.b.s, X(q), hy(q) - 0.003, v, 0.011 * s, K(c, ['#f0c04a', '#d970a0', '#fbf0d4', '#e2703c'][k % 4]), 5, 2, 0.9); } }); tree(c, X(0.24), (v0 + v1) / 2, 0.42 * s, false, hy(0.24) - 0.004);
  }
  for (let i = 0; i < 4; i++) { const u = -U * 0.7 + i * U * 0.42; f.quad(f.b.s, [u, G + 0.003, V * 0.9], [u + U * 0.44, G + 0.003, V * (i % 2 ? 0.9 : 0.78)], [u + U * 0.44, G + 0.003, V * (i % 2 ? 0.84 : 0.72)], [u, G + 0.003, V * 0.84], K(c, '#e2cc9c')); } for (const a of [-0.86, 0.3, 0.9]) tree(c, a * U, V * 0.88, 0.48 * s); lampAt(c, U * 0.6, V * 0.8);
}

/* ------------------------------------------------------------------------------------------ */
/* Data centers                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/** Roof chiller: box with round fans. */
function chiller(c: C, r: R, y: number, h: number, hex = '#d9d2bc'): void { bx(c, r, y, h, hex, '#8a9494'); const w = r[2] - r[0], d = r[3] - r[1], n = Math.max(1, Math.round(w / d)); for (let i = 0; i < n; i++) { const u = r[0] + ((i + 0.5) * w) / n, v = (r[1] + r[3]) / 2, q = Math.min(w / n, d) * 0.4; cyl(c, u, v, y + h, q, 0.012, '#6f7c80', q, 10, '#4f5c62'); } }
/** Row of small status lights. */
function leds(c: C, w: S, a: number, b: number, y: number, n: number, off = 0.006, hex = '#7ff0d0'): void { for (let i = 0; i < n; i++) { const p = a + ((i + 0.3) * (b - a)) / n, q = p + ((b - a) / n) * 0.4; neon(c, w, p, q, y, y + 0.009, i % 4 === 2 ? '#ffd07a' : hex, off, 1.3); } }

/** Windowless server hall behind sun-graded vertical louvres, with chillers on the roof and standby generators alongside. */
function louvredDataHall(lot: Lot): void {
  const c = mk(lot, 743), { f, U, V, s } = c;
  ground(c, '#a89f90'); const m: R = rc(c, -0.9, -0.9, 0.52, 0.5), H = 0.26 + 0.07 * c.z, t = bx(c, m, G + 0.04, H, '#4a6f7c', '#a8a08c'); bx(c, grow(m, 0.012), G, 0.04, '#c8b490'); const pal = ['#2f7f9a', '#3f9a94', '#6fae7a', '#b8bc5c', '#ecc04a', '#ee9a44', '#e2703c'];
  for (const d of [0, 1]) { const w = side(m, d), n = Math.round((2 * w.hw) / 0.034); for (let i = 0; i <= n; i++) { const a = -w.hw + 0.006 + (i * (2 * w.hw - 0.012)) / n, k = d ? 1 - (i / n) * 0.35 : i / n, h = (H - 0.03) * (0.72 + 0.28 * Math.sin(i * 0.33 + d)); sb(c, w, a - 0.005, a + 0.005, 0.004, 0.036, G + 0.0523, h, pal[Math.min(6, Math.floor(k * 6.99))]); } sb(c, w, -w.hw, w.hw, 0, 0.012, t - 0.035, 0.012, '#f2e2bc');
    // colour-matched light: a strip along the plinth and a wash up the wall behind the fins
    const g = 14 + 6 * c.z, quad = (a: number, b: number, y0: number, y1: number, o0: number, o1: number, hex: string, e: number): void => glow(c, [at(w, a, o0, y0), at(w, b, o0, y0), at(w, b, o1, y1), at(w, a, o1, y1)], hex, e); for (let i = 0; i < g; i++) { const a = -w.hw + 0.004 + (i * (2 * w.hw - 0.008)) / g, b = a + (2 * w.hw - 0.008) / g, z = (i + 0.5) / g, hex = pal[Math.min(6, Math.floor((d ? 1 - z * 0.35 : z) * 6.99))]; quad(a, b, G + 0.012, G + 0.034, 0.0145, 0.0145, hex, 3.55); quad(a, b, G + 0.05, G + 0.05 + H * 0.3, 0.002, 0.002, hex, 3.3); quad(a, b, G + 0.05 + H * 0.3, G + 0.05 + H * 0.62, 0.002, 0.002, hex, 3.13); } }
  bx(c, grow(m, 0.006), t - 0.012, 0.03, '#f2e2bc', '#a8a08c'); const y = t + 0.018, nu = 1 + c.z, nv = 1 + c.z; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const w = (m[2] - m[0] - 0.1) / nu, d = (m[3] - m[1] - 0.1) / nv, u = m[0] + 0.05 + i * w, v = m[1] + 0.05 + j * d; chiller(c, [u + w * 0.08, v + d * 0.18, u + w * 0.92, v + d * 0.74], y, 0.05 * (0.7 + 0.3 * s)); }
  // entrance lodge, generator row with stacks, pipework
  const L: R = rc(c, 0.02, 0.5, 0.52, 0.78); glassBox(c, L, G, 0.12, '#e2703c', '#6f98a4', 2.35, 0.12); bx(c, grow(L, 0.02), G + 0.12, 0.016, '#f2e2bc'); leds(c, { ...side(grow(L, 0.02), 0) }, -U * 0.22, U * 0.22, G + 0.1235, 8, 0.003);
  const ng = 2 + c.z; for (let i = 0; i < ng; i++) { const v = -V * 0.86 + (i * V * 1.3) / ng, d = (V * 1.3) / ng - 0.03, g: R = [U * 0.64, v, U * 0.92, v + d]; bx(c, g, G, 0.09, i % 2 ? '#ecc04a' : '#d9d2bc', '#8a9494'); cyl(c, g[2] - 0.03, v + d / 2, G + 0.09, 0.014 * s, 0.1 * s, '#8a9494', 0.014 * s, 8); detail(f, () => { const w = side(g, 1); for (let q = 0; q < 4; q++) fc(c, w, -d * 0.38, d * 0.38, G + 0.018 + q * 0.016, G + 0.027 + q * 0.016, K(c, '#6f7c80'), 0.002); }); strut(c, [g[0], G + 0.064, v + d * 0.43], [m[2] + 0.0375, G + 0.064, v + d * 0.43], 0.008, '#3f9a94', true); }
  for (const [x, z] of [[-0.8, 0.8], [-0.5, 0.86], [-0.2, 0.8]]) tree(c, x * U, z * V, 0.45 * s); park(c, rc(c, 0.62, 0.62, 0.94, 0.96), G); leds(c, side(m, 0), -U * 0.68, U * 0.68, t - 0.05, 12 + 6 * c.z, 0.038);
}

/** Servers that heat glasshouses: a compact hall piping warm water into rows of tomato greenhouses. */
function greenhouseDataCentre(lot: Lot): void {
  const c = mk(lot, 751), { f, U, V, s } = c;
  ground(c, '#96a866'); const m: R = rc(c, -0.92, -0.92, 0.92, -0.34), H = 0.22 + 0.05 * c.z, t = bx(c, m, G, H, '#e8dcb8', '#a8b07a'); const wf = side(m, 0), wr = side(m, 1); for (const w of [wf, wr]) { const k = w === wf ? 4 + 2 * c.z : 1 + c.z, g = (2 * w.hw) / k; for (let i = 0; i < k; i++) { const a = -w.hw + i * g; fc(c, w, a + 0.01, a + g - 0.01, G + 0.02, G + H - 0.05, K(c, ['#3f7f8a', '#4f9a94', '#5f8fa4'][i % 3]), 0.004); detail(f, () => { for (let j = 0; j < 6; j++) fc(c, w, a + 0.02, a + g - 0.02, G + 0.036 + (j * (H - 0.1)) / 6, G + 0.044 + (j * (H - 0.1)) / 6, K(c, '#dfe8d8'), 0.0065); }); } leds(c, w, -w.hw * 0.9, w.hw * 0.9, G + H - 0.034, 8 + 4 * c.z, 0.005); } bx(c, grow(m, 0.012), t - 0.01, 0.024, '#e2703c', '#a8b07a');
  const nc = 2 + c.z; for (let i = 0; i < nc; i++) { const w = (m[2] - m[0]) / nc, u = m[0] + i * w; chiller(c, [u + w * 0.14, m[1] + 0.07, u + w * 0.86, m[3] - 0.08], t + 0.014, 0.045 * (0.7 + 0.3 * s)); }
  // greenhouses
  const ng = 2 + c.z, gw = (U * 1.84) / ng, gv0 = -V * 0.2, gv1 = V * 0.7; for (let i = 0; i < ng; i++) { const u = -U * 0.92 + i * gw, r: R = [u + 0.014, gv0, u + gw - 0.014, gv1], h = 0.085 * (0.7 + 0.3 * s); glassBox(c, r, G, h, '#f2ead0', '#94c89a', 0.55, 0.11); glassGable(c, grow(r, 0.004), G + h, gw * 0.3, false, '#f2ead0', '#b0dcc0', 0.6);
    // hot pipe hoops from hall to house
    const um = (r[0] + r[2]) / 2; for (const [d, hex] of [[-0.03, '#e2503f'], [0.03, '#3f7ac0']] as [number, string][]) { const x = um + d * (0.7 + 0.3 * s), yy = G + h + gw * 0.3 + 0.045 * s; strut(c, [x, G + H * 0.55, m[3]], [x, G + H * 0.55, m[3] + 0.03], 0.009 * (0.7 + 0.3 * s), hex); strut(c, [x, G + H * 0.55, m[3] + 0.03], [x, yy, m[3] + 0.03], 0.0072 * (0.7 + 0.3 * s), hex); strut(c, [x, yy, m[3] + 0.03], [x, yy, gv0 + 0.05], 0.009 * (0.7 + 0.3 * s), hex); strut(c, [x, yy, gv0 + 0.05], [x, G + h + gw * 0.2, gv0 + 0.05], 0.0072 * (0.7 + 0.3 * s), hex); } }
  // heat store, vegetable beds and crates
  const hu = U * 0.8, hv = V * 0.86; for (let i = 0; i < 4 + 3 * c.z; i++) { const u = -U * 0.92 + (i * U * 1.36) / (4 + 3 * c.z); bx(c, [u, V * 0.8, u + (U * 1.36) / (4 + 3 * c.z) - 0.02, V * 0.94], G, 0.014, '#7a5a3c', i % 2 ? '#5f9a45' : '#8fb84a'); detail(f, () => { for (let j = 0; j < 3; j++) f.dome(f.b.s, u + 0.02 + (j % 2) * 0.02, G + 0.014, V * (0.825 + j * 0.045), 0.009 * s, K(c, i % 2 ? '#d9402f' : '#e8a03c'), 5, 2, 1); }); } cyl(c, hu, hv - 0.005, G, 0.055 * s, 0.15 * s, '#e2703c', 0.055 * s, 14, '#f2ead0'); for (const k of [0.3, 0.7]) cyl(c, hu, hv - 0.005, G + 0.15 * s * k, 0.0575 * s, 0.01, '#f2ead0', 0.0575 * s, 14);
}

/** Power-hungry computing works: brick data block fed by a pair of hyperbolic cooling towers with drifting vapour. */
function coolingTowerDataWorks(lot: Lot): void {
  const c = mk(lot, 757), { f, U, V, s } = c;
  ground(c, '#a89c86'); const m: R = rc(c, -0.92, -0.2, 0.92, 0.6), n = fl(c, 1) + 1, H = 0.13 * n + 0.06, t = bx(c, m, G, H, '#a8603f', '#94866c'); bx(c, grow(m, 0.01), G, 0.03, '#7a5a48'); for (const d of [0, 1, 3]) { const w = side(m, d), k = d ? 2 + c.z : 4 + 2 * c.z, g = (2 * w.hw) / k; for (let i = 0; i < k; i++) { const a = -w.hw + (i + 0.5) * g; if (d === 0 && i <= 2 + c.z) continue; fc(c, w, a - g * 0.32, a + g * 0.32, G + 0.05, G + H - 0.05, K(c, '#e2cc9c'), 0.003); for (let j = 0; j < n + 2; j++) fc(c, w, a - g * 0.27, a + g * 0.27, G + 0.062 + (j * (H - 0.12)) / (n + 2), G + 0.062 + ((j + 0.62) * (H - 0.12)) / (n + 2), K(c, '#4f7a84'), 0.006); neon(c, w, a - 0.012, a + 0.012, G + H - 0.042, G + H - 0.032, '#7ff0d0', 0.004, 1.3); } for (let i = 0; i <= k; i++) if (d || i < 3 || i > 2 + c.z) sb(c, w, Math.max(-w.hw, -w.hw + i * g - 0.01), Math.min(w.hw, -w.hw + i * g + 0.01), 0, 0.014, G + 0.031, H - 0.031, '#b87450'); } bx(c, grow(m, 0.016), t, 0.024, '#e2cc9c', '#94866c');
  // office corner
  const w0 = side(m, 0), g0 = (2 * w0.hw) / (4 + 2 * c.z); for (let j = 0; j < n; j++) pane(c, w0, -w0.hw + 0.016, -w0.hw + g0 - 0.012, G + 0.05 + j * 0.13, G + 0.13 + j * 0.13, '#6f9caa', 2.36, 0.004);
  // glazed entrance lobby, and a tall window on to the server racks
  { const a = -w0.hw + g0 * 1.5, h = 0.13 + 0.02 * c.z, e: R = [w0.cu + a - g0 * 0.42, m[3] + 0.013, w0.cu + a + g0 * 0.42, m[3] + 0.1 * V]; glassBox(c, e, G, h, '#f2e2bc', '#7fb0b8', 2.38, 0.07); bx(c, grow(e, 0.018), G + h, 0.016, '#f2e2bc', '#e2703c'); }
  { const a = -w0.hw + g0 * 2 + 0.018, b = -w0.hw + g0 * (3 + c.z) - 0.018, y0 = G + 0.045, y1 = G + H - 0.055, q = 3 * (1 + c.z), rw = (b - a - 0.02) / q; fc(c, w0, a - 0.012, b + 0.012, y0 - 0.012, y1 + 0.012, K(c, '#f2e2bc'), 0.003); pane(c, w0, a, b, y0, y1, '#7fb0b8', 2.2, 0.006);
    for (let i = 0; i < q; i++) { const p = a + 0.01 + (i + 0.12) * rw, r = p + rw * 0.76; fc(c, w0, p, r, y0 + 0.004, y1 - 0.03, K(c, '#34525c'), 0.0085); leds(c, w0, p + 0.003, r - 0.003, y0 + 0.016, 3, 0.011); for (let j = 1; j < 3 + n; j++) leds(c, w0, p + 0.003, r - 0.003, y0 + 0.016 + (j * (y1 - y0 - 0.055)) / (2 + n), 3, 0.011, j % 2 ? '#8fd8ff' : '#7ff0d0'); } }
  // cooling towers
  const r = U * 0.3, prof = (h: number, hh: number): number => r * (0.62 + 0.38 * ((1 - h / hh) ** 2) + 0.08 * Math.max(0, h / hh - 0.7) * 3.3); [[-0.48, 0.62], [0.46, 0.54]].forEach(([a, k]) => { const cu = a * U, cv = -V * 0.56, rr = Math.min(1, (V * 0.42) / r), HH = (k * (0.55 + 0.45 * s) + 0.12) * 0.75, N = 20, L = 7; for (let i = 0; i < 10; i++) { const x = (i / 10) * Math.PI * 2; for (const d of [-0.16, 0.16]) strut(c, [cu + Math.cos(x + d) * r * rr * 0.99, G, cv + Math.sin(x + d) * r * rr * 0.99], [cu + Math.cos(x) * prof(0, 1) * rr * 0.97, G + 0.06, cv + Math.sin(x) * prof(0, 1) * rr * 0.97], 0.007 * (0.7 + 0.3 * s), '#d9c8a0'); } for (let i = 0; i < L; i++) { const h0 = i / L, h1 = (i + 1) / L; loft(c, ringAt(N, prof(h0, 1) * rr, cu, cv), ringAt(N, prof(h1, 1) * rr, cu, cv), G + 0.05 + HH * h0, G + 0.05 + HH * h1, i === L - 1 ? '#fbf0d4' : '#ecdcb4', '#c8b890', false); } const rt = prof(1, 1) * rr; lathe(c, cu, cv, [[rt, G + 0.05 + HH], [rt * 0.9, G + 0.05 + HH], [rt * 0.86, G + 0.05 + HH * 0.9]], N, '#c8b48a'); loft(c, ringAt(N, rt * 0.87, cu, cv), ringAt(N, rt * 0.87, cu, cv), G + 0.05 + HH * 0.9 - 0.001, G + 0.05 + HH * 0.9, '#7a8a8c', '#7a8a8c'); if (c.on) smokePuffs(f, cu, G + 0.06 + HH, cv, Math.min(0.036, 0.03 * s), 3, K(c, '#f2f0e8'), 6, 3); });
  // pipes over the roof, chillers
  for (const a of [-0.48, 0.46]) { const x = a * U, y = t + 0.06; f.hcylV(f.b.s, -V * 0.3, V * 0.3, x, y, 0.022 * (0.6 + 0.4 * s), K(c, a < 0 ? '#e2703c' : '#3f7ac0'), 9, true); for (const v of [0, 0.2]) bx(c, [x - 0.03, v * V - 0.006, x + 0.03, v * V + 0.006], t + 0.024, 0.02, '#8a9494'); } for (let i = 0; i < 1 + c.z; i++) { const u = -U * 0.3 + (i * U * 0.56) / (1 + c.z); chiller(c, [u, V * 0.06, u + (U * 0.46) / (1 + c.z), V * 0.36], t + 0.024, 0.04 * (0.7 + 0.3 * s)); }
  park(c, rc(c, -0.9, 0.74, 0.1, 0.96), G); hedge(c, rc(c, 0.2, 0.84, 0.94, 0.92)); tree(c, U * 0.88, V * 0.76, 0.45 * s);
}

/** Lake of floating server barges cooled by the water, moored to a round control pavilion by pontoons. */
function lakeBargeDataCentre(lot: Lot): void {
  const c = mk(lot, 761), { f, U, V, s } = c;
  ground(c, '#a8b06a'); const p: R = rc(c, -0.96, -0.96, 0.96, 0.8); basin(c, p, '#d9c49a', '#3f8fa8', 0.026); const wy = G + 0.0075;
  detail(f, () => { for (let i = 0; i < 12 * c.z; i++) { const u = p[0] + 0.05 + hash01(i, c.seed, 5165) * (p[2] - p[0] - 0.16), v = p[1] + 0.05 + hash01(i, c.seed, 5166) * (p[3] - p[1] - 0.1); f.flat(f.b.s, u, v, u + 0.05, v + 0.004, wy + 0.0005 + (i % 9) * 0.0001, K(c, '#9ad4dc')); } });
  const L = Math.min(U * 0.62, 0.62), pal = ['#f2e2bc', '#e2703c', '#ecc04a', '#4f9a94']; const barge = (u0: number, v0: number, u1: number, v1: number, i: number): void => { const r = (v1 - v0) / 2, h = 0.1 * (0.7 + 0.3 * s); bx(c, [u0, v0, u1, v1], wy, 0.026, '#8a6f58', '#cdb488'); for (const d of [0, 1]) { const w = side([u0, v0, u1, v1], d); sb(c, w, -w.hw, w.hw, 0, 0.006, wy + 0.012, 0.009, '#e2703c'); } const hu: R = [u0 + 0.03, v0 + r * 0.24, u1 - 0.03, v1 - r * 0.24], y = wy + 0.026; bx(c, hu, y, h * 0.55, pal[i % 4]); f.barrelU(f.b.s, hu[0], hu[2], hu[1], hu[3], y + h * 0.55, h * 0.6, K(c, pal[i % 4]), 10, 0, K(c, '#5f8a94')); const w1 = side(hu, 1), w0 = side(hu, 0); pane(c, w1, -w1.hw * 0.5, w1.hw * 0.5, y + 0.008, y + h * 0.5, '#6f9caa', 0.21, 0.003); leds(c, w0, -w0.hw * 0.9, w0.hw * 0.9, y + h * 0.3, 5 + 2 * c.z, 0.004); for (let k = 0; k < 2 + c.z; k++) { const u = hu[0] + 0.05 + (k * (hu[2] - hu[0] - 0.1)) / (1 + c.z); f.box(f.b.m, u, y + h * 1.13, (v0 + v1) / 2, 0.05 * (0.7 + 0.3 * s), 0.018, 0.04 * (0.7 + 0.3 * s), K(c, '#35598c'), { top: K(c, '#3f6fae') }); } };
  const rows = 2 + c.z, dv = (V * 1.6) / rows, x0 = -U * 0.86; for (let i = 0; i < rows; i++) { const v = -V * 0.88 + i * dv; barge(x0, v + 0.012, x0 + L, v + dv - 0.04, i); } const nr = 1 + (c.z > 1 ? 1 : 0); for (let i = 0; i < nr; i++) { const w = Math.min(L, U * 0.66), v = -V * 0.88 + i * dv; barge(U * 0.86 - w, v + 0.012, U * 0.86, v + dv - 0.04, i + 2); }
  // spine pontoon and round control pavilion
  const sx = x0 + L + 0.02, sw = 0.05 * (0.6 + 0.4 * s); bx(c, [sx, -V * 0.88, sx + sw, V * 0.8 + 0.01], wy, 0.02, '#a8764a', '#d9a868'); const cu = U * 0.46, cv = V * 0.34, r = U * 0.34; bx(c, [sx + sw, cv - 0.02, cu, cv + 0.02], wy, 0.019, '#a8764a', '#d9a868'); loft(c, ringAt(20, r * 1.12, cu, cv), ringAt(20, r * 1.12, cu, cv), wy, wy + 0.024, '#cdb488', '#e2cc9c'); let y = wy + 0.024; glassLoft(c, ringAt(20, r * 0.86, cu, cv), ringAt(20, r * 0.94, cu, cv), y, y + 0.12, '#7fb0b4', 0.22); loft(c, ringAt(20, r * 1.08, cu, cv), ringAt(20, r * 1.08, cu, cv), y + 0.12, y + 0.142, '#f2e2bc', '#8fb05c'); y += 0.142; glassLoft(c, ringAt(16, r * 0.5, cu, cv), ringAt(16, r * 0.58, cu, cv), y, y + 0.08 * s, '#8fc0bc', 0.22); lathe(c, cu, cv, [[r * 0.72, y + 0.08 * s], [r * 0.72, y + 0.1 * s], [0.002, y + 0.13 * s]], 16, '#e2703c'); mcyl(c, cu, cv, y + 0.128 * s, 0.006 * s, 0.16 * s, '#f2e2bc', 0.002, 6); lamp(c, cu, cv, y + 0.285 * s, 0.014 * s, 0.014 * s, 0.014 * s, '#8ff0d8', 3);
  // shore path, reeds, trees
  patch(c, rc(c, -0.96, 0.82, 0.96, 0.96), '#dcc898'); detail(f, () => { for (let i = 0; i < 6 * c.z; i++) { const u = p[0] + 0.045 + (i % 5) * 0.014, v = V * 0.74 - Math.floor(i / 5) * 0.02; strut(c, [u, G + 0.004, v], [u + 0.004, G + 0.05 + 0.015 * (i % 3), v], 0.0026, '#7fa04a'); } }); for (const a of [-0.8, -0.1, 0.84]) tree(c, a * U, V * 0.88, 0.42 * s);
}

/** Former telephone exchange, now servers: ribbed brick block with a giant rotary dial, lattice mast and cable drums. */
function dialExchangeDataCentre(lot: Lot): void {
  const c = mk(lot, 769), { f, U, V, s } = c;
  ground(c, '#a89a84'); const n = fl(c, 2), m: R = rc(c, -0.92, -0.9, 0.92, 0.42), br = '#c88a58', tr = '#f6e4b8', t = block(c, m, G, n, { w: br, t: tr, g: '#4f6670', gh: 0.17, bay: 0.17, wf: 0.42, wh: 0.076, office: true, plinth: '#7a5a48' }); for (const d of [0, 1]) { const w = side(m, d), k = Math.round((2 * w.hw) / 0.17); for (let i = 0; i <= k; i++) sb(c, w, Math.max(-w.hw, -w.hw + (i * 2 * w.hw) / k - 0.013), Math.min(w.hw, -w.hw + (i * 2 * w.hw) / k + 0.013), 0, 0.018, G + 0.028, t - G + 0.004, tr); } flatRoof(c, m, t, br, '#94806a', 0.032, false);
  // stepped centre bay with the dial
  const cw = Math.min(U * 0.42, 0.26 * s), B: R = [-cw, m[3] - 0.24 * V, cw, m[3] + 0.06], bh = t - G + 0.2 * s; bx(c, B, G, bh, tr, '#94806a'); bx(c, [B[0] + 0.05 * s, B[1] + 0.02, B[2] - 0.05 * s, B[3] - 0.02], G + bh, 0.05 * s, br, '#94806a'); bx(c, [B[0] + 0.1 * s, B[1] + 0.04, B[2] - 0.1 * s, B[3] - 0.04], G + bh + 0.05 * s, 0.04 * s, tr, '#94806a'); const w = side(B, 0), r = Math.min(cw * 0.84, (bh - 0.13 - 0.03 * s) / 2), dy = G + bh - r - 0.03 * s; disc(c, w, 0, dy, r, '#3f6a74', 0.004, 0, 24); disc(c, w, 0, dy, r * 0.93, '#ecc04a', 0.007, 0, 24); disc(c, w, 0, dy, r * 0.42, '#f6e4b8', 0.01, 0, 18); disc(c, w, 0, dy, r * 0.3, '#ffdc90', 0.0125, 0.95, 16); for (let i = 0; i < 10; i++) { const a = 0.9 + (i / 11.6) * Math.PI * 2, x = Math.cos(a) * r * 0.68, yy = dy + Math.sin(a) * r * 0.68; disc(c, w, x, yy, r * 0.135, '#3f6a74', 0.01, 0, 10); disc(c, w, x, yy, r * 0.09, '#fff0c8', 0.0125, 1.1, 8); } strut(c, at(w, r * 0.62, 0.016, dy - r * 0.62), at(w, r * 0.86, 0.016, dy - r * 0.86), 0.008 * s, '#d9603c'); door(c, w, 0, G, 0.045 * s, Math.min(0.12, (dy - r - G) * 0.8), '#3f6a74', '#d9b25a'); if (c.on) for (const d of [-1, 1]) lamp(c, d * cw * 0.7, B[3] + 0.014, G + 0.1, 0.02, 0.04, 0.02);
  // lattice mast with dishes
  const mu = U * 0.56, mv = -V * 0.5, mh = 0.56 * s, b0 = 0.07 * s, y = t + 0.0045, Q = (k: number, i: number): V3 => { const q = b0 * (1 - k) + 0.01 * s * k, [a, b] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][i % 4]; return [mu + a * q, y + mh * k, mv + b * q]; }; for (let i = 0; i < 4; i++) strut(c, Q(0, i), Q(1, i), 0.0055 * s, '#d9503c'); for (let k = 0; k < 6; k++) for (let i = 0; i < 4; i++) { strut(c, Q(k / 6, i), Q((k + 1) / 6, i + 1), 0.0032 * s, k % 2 ? '#f6e4b8' : '#d9503c', true); strut(c, Q((k + 1) / 6, i), Q((k + 1) / 6, i + 1), 0.0032 * s, '#f6e4b8', true); } lamp(c, mu, mv, y + mh, 0.02 * s, 0.024 * s, 0.02 * s, '#ff7a5a', 3); for (const [k, d] of [[0.45, 1], [0.62, -1], [0.62, 1]]) { const q = b0 * (1 - k) + 0.01; f.hcylV(f.b.s, mv + q + 0.0043, mv + q + 0.0043 + 0.02 * s, mu + d * 0.02 * s, y + mh * k, 0.036 * s, K(c, '#f6ecd4'), 12, true); }
  for (let i = 0; i < 1 + c.z; i++) { const u = -U * 0.8 + (i * U * 0.9) / (1 + c.z); chiller(c, [u, -V * 0.76, u + (U * 0.72) / (1 + c.z), -V * 0.46], y, 0.05 * (0.7 + 0.3 * s)); } skylight(c, rc(c, -0.74, -0.24, -0.3, -0.02), y, tr, '#8fb8c0', 0.2);
  // cable drums in the yard
  for (let i = 0; i < 2 + 2 * c.z; i++) { const u = -U * 0.84 + (i % (1 + c.z)) * 0.15 * s, v = V * (0.68 + 0.18 * Math.floor(i / (1 + c.z))), q = 0.8 * (0.6 + 0.4 * s); if (u > -0.06) continue; for (const d of [-0.026, 0.026]) f.hcylU(f.b.s, u + d * q - 0.004, u + d * q + 0.004, v, G + 0.042 * q, 0.042 * q, K(c, '#b98850'), 12, true); f.hcylU(f.b.s, u - 0.022 * q, u + 0.022 * q, v, G + 0.042 * q, 0.028 * q, K(c, ['#d9503c', '#3f7a94', '#4f9a6a'][i % 3]), 10, false); } tree(c, U * 0.84, V * 0.76, 0.6 * s); hedge(c, rc(c, 0.2, 0.84, 0.66, 0.92));
}

/** Pyramid of hexagonal server tubes lying on their sides like honeycomb, each glowing at the mouth. */
function honeycombServerStack(lot: Lot): void {
  const c = mk(lot, 773), { f, U, V, s } = c;
  ground(c, '#b3a68c'); patch(c, rc(c, -0.96, 0.52, 0.96, 0.96), '#d6c49a'); const nb = 3 + c.z, r = (U * 1.86) / nb / 1.7321, dx = r * 1.7321, y0 = G + 0.03 + r, pal = ['#ecb83c', '#e2903c', '#4f8f94', '#f0cc6a', '#c8683c']; bx(c, rc(c, -0.94, -0.94, 0.94, 0.5), G, 0.03, '#8a7a64', '#c8b48a');
  const rows = Math.min(nb, 3 + (c.z > 1 ? 1 : 0)); let k = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < nb - j; i++, k++) {
    const u = -((nb - j - 1) * dx) / 2 + i * dx, y = y0 + j * r * 1.5 + 0.0005, v1 = V * (0.4 - 0.13 * ((i * 2 + j * 3) % 3) - j * 0.06), v0 = -V * (0.92 - 0.06 * ((i + j) % 3)), q = r * 0.982, hex = pal[(i * 2 + j) % 5], P = (a: number, m: number, v: number): V3 => [u + Math.cos(a) * q * m, y + Math.sin(a) * q * m, v];
    for (let n = 0; n < 6; n++) {
      const a = Math.PI / 6 + (n * Math.PI) / 3, b = a + Math.PI / 3, col = K(c, hex); f.quad(f.b.s, P(b, 1, v1), P(a, 1, v1), P(a, 1, v0), P(b, 1, v0), shade(col, [0.98, 1, 0.94, 0.86, 0.8, 0.9][n]));
      f.quad(f.b.s, P(a, 1, v1), P(b, 1, v1), P(b, 0.84, v1), P(a, 0.84, v1), K(c, '#fbeccb')); f.quad(f.b.s, P(a, 0.84, v1), P(b, 0.84, v1), P(b, 0.84, v1 - 0.03), P(a, 0.84, v1 - 0.03), shade(col, 0.8)); f.tri(f.b.g, [u, y, v1 - 0.03], P(a, 0.84, v1 - 0.03), P(b, 0.84, v1 - 0.03), glassCol(c, '#6fa4ac'), c.on ? 2.08 : 0); f.tri(f.b.s, [u, y, v0], P(b, 1, v0), P(a, 1, v0), shade(col, 0.8));
    }
    const w: S = { cu: u, cv: v1 - 0.03, nu: 0, nv: 1, hw: r }; for (let n = -1; n <= 1; n++) { sb(c, w, -q * 0.6, q * 0.6, 0, 0.006, y + n * q * 0.36 - 0.003, 0.006, '#fbeccb'); neon(c, w, -q * 0.42 + (n + 1) * q * 0.1, -q * 0.1 + (n + 1) * q * 0.16, y + n * q * 0.36 + 0.008, y + n * q * 0.36 + 0.02, ['#7ff0d0', '#ffd07a', '#8fd8ff'][(n + 1 + k) % 3], 0.003, 1.4); }
    // planted ledges and fans on the free tops
    if (j === rows - 1) { const vv = (v0 + v1) / 2; cyl(c, u, vv, y + q * 0.94, 0.028 * s, 0.05 * s, '#fbeccb', 0.034 * s, 10, '#5f6c70'); }
  }
  for (const d of [-1, 1]) for (let i = 0; i < rows; i++) { const u = d * ((nb - i) * dx) / 2 - d * 0.25 * dx, y = y0 + i * r * 1.5 + r * 0.72; if (i < rows - 1 || rows < nb) detail(f, () => { for (let q = 0; q < 2 + c.z; q++) f.dome(f.b.s, u, y - 0.006, -V * 0.72 + (q * V * 0.9) / (2 + c.z), 0.022 * s, K(c, q % 2 ? '#5f9a45' : '#8fb84a'), 6, 2, 0.9); }); }
  // hexagon entrance kiosk and paving
  const ku = U * 0.02, kv = V * 0.72, kr = 0.085 * s, R = (m: number): Pt2[] => ringAt(6, kr * m, ku, kv); glassLoft(c, R(0.9), R(0.9), G + 0.0025, G + 0.11, '#7fb0b0', 2.35); loft(c, R(1.12), R(1.12), G + 0.11, G + 0.128, '#ecb83c', '#8fb05c'); for (const [a, b] of [[-0.8, 0.74], [-0.5, 0.82], [0.5, 0.82], [0.8, 0.74]]) { loft(c, ringAt(6, 0.05 * s, a * U, b * V), ringAt(6, 0.05 * s, a * U, b * V), G + 0.0025, G + 0.022, '#c8683c', '#6fa045'); tree(c, a * U, b * V, 0.4 * s, false, G + 0.022); }
}


/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  octagonLanternArcade: 'sign bench planter cafe',
  crescentBoutiques: 'lamp cafe planter sign',
  umbrellaLane: 'crates sign pots bench',
  grandStairGalleria: 'planter bench sign lamp',
  gridshellArcade: 'cafe planter bike sign',
  ribbonLoopWalk: 'bench planter cafe',
  spiralRampShowroom: 'bollards planter sign lamp',
  raisedLidPianoHall: 'planter lamp bench bike',
  pennyFarthingWorks: 'bike rack crates sign',
  rooftopRampMotors: 'bollards sign lamp bins',
  giantLanternShowroom: 'planter lamp sign bench',
  tractorDealerBarn: 'hay pallets barrel sign',
  drumAtriumStore: 'planter bench rack bollards',
  clockCornerStore: 'lamp bench sign bike',
  escalatorTubeStore: 'planter rack bollards bench',
  winterGardenStore: 'pots planter bench sign',
  rooftopFairStore: 'parasol planter rack bench',
  rippleRibbonStore: 'planter bench bollards rack',
  coinStackBank: 'bollards planter bench',
  farmersCreditHall: 'hay crates bench sign',
  roundColonnadeBank: 'topiary lamp urn bench',
  castellatedBank: 'barrel lamp bench',
  floatingVaultBank: 'bollards bench planter lamp',
  oldChurchBookshop: 'bench cafe sign birdbath',
  carpetCaravanserai: 'urn crates cart pots',
  shipChandlerEmporium: 'barrel crates fish sign',
  giantGlobeEmporium: 'lamp bench planter sign',
  stackedCrateEmporium: 'crates pallets cart sign',
  lightCourtTower: 'planter bench bollards',
  hungFloorTower: 'planter bench bollards',
  skyCourtTower: 'planter bench rack',
  liftLadderTower: 'bollards planter bench',
  orchardPavilions: 'picnic bench rack',
  millPondOffices: 'bench picnic rack',
  gardenFingerOffices: 'rack bench picnic planter',
  meadowRoofCampus: 'picnic rack bench parasol',
  louvredDataHall: 'bollards sign pallets bins',
  greenhouseDataCentre: 'butt pallets bins crates',
  coolingTowerDataWorks: 'bollards pallets bins sign',
  lakeBargeDataCentre: 'barrel pallets bollards',
  dialExchangeDataCentre: 'lamp bench bollards sign',
  honeycombServerStack: 'bollards sign pallets bins',
};

/* ------------------------------------------------------------------------------------------ */
/* Registry                                                                                     */
/* ------------------------------------------------------------------------------------------ */
export const COM_OFFICES3_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  { name: 'octagonLanternArcade', label: 'Octagon-Lantern Shopping Arcade', style: 'Victorian Cross-Plan Glazed Streets', fn: octagonLanternArcade, structures: ['boutique_arcade'], minEra: 2 },
  { name: 'crescentBoutiques', label: 'Crescent Colonnade Boutiques', style: 'Regency Half-Round Terrace', fn: crescentBoutiques, structures: ['boutique_arcade'], minEra: 2 },
  { name: 'umbrellaLane', label: 'Umbrella-Lane Boutiques', style: 'Painted Lane Shops under Umbrellas', fn: umbrellaLane, structures: ['boutique_arcade'], minEra: 2 },
  { name: 'grandStairGalleria', label: 'Grand-Stair Shopping Terraces', style: 'Stepped Glass Terraces and Portal', fn: grandStairGalleria, structures: ['boutique_arcade', 'department_store'], minEra: 4 },
  { name: 'gridshellArcade', label: 'Timber-Gridshell Arcade', style: 'Lattice Timber Shell', fn: gridshellArcade, structures: ['boutique_arcade'], minEra: 5 },
  { name: 'ribbonLoopWalk', label: 'Ribbon-Loop Boutique Walk', style: 'Offset Ring Pavilions', fn: ribbonLoopWalk, structures: ['boutique_arcade'], minEra: 4 },
  { name: 'spiralRampShowroom', label: 'Spiral-Ramp Car Showroom', style: 'Helical Ramp round a Glass Drum', fn: spiralRampShowroom, structures: ['showroom'], minEra: 4 },
  { name: 'raisedLidPianoHall', label: 'Raised-Lid Grand Piano Hall', style: 'Piano-Shaped Recital Showroom', fn: raisedLidPianoHall, structures: ['showroom'], minEra: 3 },
  { name: 'pennyFarthingWorks', label: 'Penny-Farthing Cycle Works', style: 'Victorian Brick Works and Test Track', fn: pennyFarthingWorks, structures: ['showroom'], minEra: 2 },
  { name: 'rooftopRampMotors', label: 'Rooftop-Ramp Motor Showroom', style: 'Inter-War Curved Garage', fn: rooftopRampMotors, structures: ['showroom'], minEra: 2 },
  { name: 'giantLanternShowroom', label: 'Giant-Lantern Lamp Showroom', style: 'Trio of Building-Size Lanterns', fn: giantLanternShowroom, structures: ['showroom'], minEra: 4 },
  { name: 'tractorDealerBarn', label: "Tractor Dealer's Gambrel Barn", style: 'Red Prairie Barn and Windpump', fn: tractorDealerBarn, structures: ['showroom'], minEra: 2 },
  { name: 'drumAtriumStore', label: 'Glass-Drum Department Store', style: 'Stone Wings and Escalator Drum', fn: drumAtriumStore, structures: ['department_store'], minEra: 4 },
  { name: 'clockCornerStore', label: 'Clock-Corner Department Store', style: 'Edwardian Drapers with Domed Clock', fn: clockCornerStore, structures: ['department_store', 'emporium'], minEra: 2 },
  { name: 'escalatorTubeStore', label: 'Escalator-Tube Department Store', style: 'High-Tech Exposed Services', fn: escalatorTubeStore, structures: ['department_store'], minEra: 4 },
  { name: 'winterGardenStore', label: 'Winter-Garden Department Store', style: 'Moderne Bands with Rooftop Palm House', fn: winterGardenStore, structures: ['department_store'], minEra: 3 },
  { name: 'rooftopFairStore', label: 'Rooftop-Fairground Department Store', style: 'Brick Store with Big Wheel', fn: rooftopFairStore, structures: ['department_store', 'emporium'], minEra: 3 },
  { name: 'rippleRibbonStore', label: 'Rippling-Ribbon Department Store', style: 'Free-Form Planted Floors', fn: rippleRibbonStore, structures: ['department_store', 'showroom'], minEra: 5 },
  { name: 'coinStackBank', label: 'Coin-Stack Savings Bank', style: 'Postmodern Giant Coins', fn: coinStackBank, structures: ['bank'], minEra: 4 },
  { name: 'farmersCreditHall', label: "Farmers' Credit Union Hall", style: 'Stepped-Front Clapboard Hall', fn: farmersCreditHall, structures: ['bank'], minEra: 1 },
  { name: 'roundColonnadeBank', label: 'Round-Colonnade Rotunda Bank', style: 'Neoclassical Circular Banking Hall', fn: roundColonnadeBank, structures: ['bank'], minEra: 1 },
  { name: 'castellatedBank', label: 'Castellated Strongroom Bank', style: 'Granite Keep with Turrets', fn: castellatedBank, structures: ['bank'], minEra: 2 },
  { name: 'floatingVaultBank', label: 'Floating Golden Vault Bank', style: 'Faceted Vault over a Glass Pavilion', fn: floatingVaultBank, structures: ['bank'], minEra: 5 },
  { name: 'oldChurchBookshop', label: 'Old-Church Bookshop Emporium', style: 'Converted Gothic Revival Church', fn: oldChurchBookshop, structures: ['emporium'], minEra: 2 },
  { name: 'carpetCaravanserai', label: 'Caravanserai Carpet Emporium', style: 'Persian Courtyard Caravanserai', fn: carpetCaravanserai, structures: ['emporium'], minEra: 1 },
  { name: 'shipChandlerEmporium', label: "Ship-Chandler's Emporium", style: 'Quayside Sail Loft and Mast', fn: shipChandlerEmporium, structures: ['emporium'], minEra: 1 },
  { name: 'giantGlobeEmporium', label: 'Giant-Globe Curiosity Emporium', style: 'Mismatched Victorian Gables', fn: giantGlobeEmporium, structures: ['emporium'], minEra: 2 },
  { name: 'stackedCrateEmporium', label: "Stacked-Crate Makers' Emporium", style: 'Painted Timber Crate Stack', fn: stackedCrateEmporium, structures: ['emporium', 'boutique_arcade'], minEra: 5 },
  { name: 'lightCourtTower', label: 'Bridged Light-Court Tower', style: 'Twin-Shaft Early Skyscraper', fn: lightCourtTower, structures: ['office_tower'], minEra: 2 },
  { name: 'hungFloorTower', label: 'Hung-Floor Mast Tower', style: 'Cable-Hung Floors on One Core', fn: hungFloorTower, structures: ['office_tower'], minEra: 3 },
  { name: 'skyCourtTower', label: 'Open Sky-Courtyard Tower', style: 'Stacked Drums with Tree Courts', fn: skyCourtTower, structures: ['office_tower'], minEra: 5 },
  { name: 'liftLadderTower', label: 'Glass-Lift Ladder Tower', style: 'Slab with External Lifts and Stairs', fn: liftLadderTower, structures: ['office_tower'], minEra: 4 },
  { name: 'orchardPavilions', label: 'Orchard-Pavilion Office Park', style: 'Round Pavilions and Tree Walkways', fn: orchardPavilions, structures: ['business_park'], minEra: 4 },
  { name: 'millPondOffices', label: 'Mill-Pond Office Works', style: 'Converted Brick Mill', fn: millPondOffices, structures: ['business_park'], minEra: 2 },
  { name: 'gardenFingerOffices', label: 'Garden-Finger Offices', style: 'Mid-Century Butterfly Roofs', fn: gardenFingerOffices, structures: ['business_park'], minEra: 3 },
  { name: 'meadowRoofCampus', label: 'Meadow-Roof Hillside Campus', style: 'Ramped Green Roofs and Glass Bluffs', fn: meadowRoofCampus, structures: ['business_park'], minEra: 5 },
  { name: 'louvredDataHall', label: 'Colour-Louvred Data Hall', style: 'Sun-Graded Vertical Fins', fn: louvredDataHall, structures: ['data_center'], minEra: 3 },
  { name: 'greenhouseDataCentre', label: 'Greenhouse-Heating Data Center', style: 'Server Hall with Tomato Glasshouses', fn: greenhouseDataCentre, structures: ['data_center'], minEra: 4 },
  { name: 'coolingTowerDataWorks', label: 'Cooling-Tower Data Works', style: 'Brick Block and Hyperbolic Towers', fn: coolingTowerDataWorks, structures: ['data_center'], minEra: 3 },
  { name: 'lakeBargeDataCentre', label: 'Floating-Barge Data Center', style: 'Lake-Cooled Server Barges', fn: lakeBargeDataCentre, structures: ['data_center'], minEra: 5 },
  { name: 'dialExchangeDataCentre', label: 'Old Telephone-Exchange Data Center', style: 'Ribbed Brick with Giant Rotary Dial', fn: dialExchangeDataCentre, structures: ['data_center'], minEra: 3 },
  { name: 'honeycombServerStack', label: 'Honeycomb Server Stack', style: 'Stacked Hexagonal Tubes', fn: honeycombServerStack, structures: ['data_center'], minEra: 5 },
], YARDS);
