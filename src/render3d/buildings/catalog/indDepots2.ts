/**
 * 40 more stores, depots and workshops: raised granaries, elevators, goods sheds, chair and piano works, chip and
 * satellite plants, sorting hubs, slips and smithies. Registered via this file's IND_DEPOTS2_CATALOG array.
 * Random salt band: 5250-5299. The parts kit (walls, windows, roofs, yard props) comes from `indWorks2.ts`; the few
 * extra props at the top are only used here.
 *
 * Coordinates: `k.u(x)` / `k.v(x)` / `k.r(...)` turn lot shares (-1..1) into local metres just inside the lot line, so
 * one builder fits 1x1, 2x2, 3x3 and the 2x1 freight depot. Heights go through `k.h()`.
 */
import { SIDE_N } from '../kit.ts';
import { archFace } from '../heroKit.ts';
import { crateStack, drums } from './civicTrim.ts';
import { COOL_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import {
  Y0, along, block, boat, box, cars, chimney, clock, cone, canopy, detail, door, doors, drumWins, edge, fan, fc, gable,
  gallery, glow, goods, ground, hash01, heap, hedge, hip, hoist, inset, keepColours, lamps, lathe, lorries, lorry,
  mk, monitor, pane, prism, regularRing, rgb, saw, shade, sign, slab4, solar, squareChimney, stackOf, strut,
  tank, track, tree, trees, vault, wagon, water, wb, wheel, wins, yardWall, zone,
  type K, type Lot, type Pt2, type R, type RGB, type Side, type V3,
} from './indWorks2.ts';

/* ---- extra parts ---- */

/** Arched opening or panel on a wall. */
function arch(k: K, side: Side, w: number, a: number, hw: number, y0: number, y1: number, hex: string, off = 0.008): void {
  const [nu, nv] = SIDE_N[side], flip = side === 1 || side === 2;
  archFace(k.f, k.f.b.s, side & 1 ? w : 0, side & 1 ? 0 : w, nu, nv, flip ? -a : a, hw, y0, y1, k.c(hex), 0, off, 6);
}
/** Quad seen from both sides (sails, sheets, thin screens). */
function sheet(k: K, a: V3, b: V3, c: V3, d: V3, col: RGB, bat: 's' | 'm' = 's'): void {
  k.f.quad(k.f.b[bat], a, b, c, d, col);
  k.f.quad(k.f.b[bat], d, c, b, a, shade(col, 0.86));
}
/** Post on a base. */
function post(k: K, u: number, v: number, y: number, h: number, w: number, hex: string): void {
  k.f.box(k.f.b.s, u, y, v, w, h, w, k.c(hex));
}
/** Chair of any size: yard samples and one giant shop sign. */
function chair(k: K, u: number, v: number, y: number, s: number, hex: string): void {
  const f = k.f, c = k.c(hex), t = s * 0.1;
  f.box(f.b.s, u, y + s * 0.45, v, s * 0.62, t, s * 0.6, c);
  for (const a of [-1, 1]) {
    f.box(f.b.s, u + a * s * 0.25, y, v + s * 0.24, t, s * 0.45, t, c);
    f.box(f.b.s, u + a * s * 0.25, y, v - s * 0.24, t, s * 0.45, t, c);
    f.box(f.b.s, u + a * s * 0.25, y + s * 0.55, v - s * 0.25, t * 0.9, s * 0.5, t * 0.8, c);
  }
  f.box(f.b.s, u, y + s * 1.05, v - s * 0.25, s * 0.64, s * 0.13, t, c);
  for (const a of [-0.11, 0, 0.11]) f.box(f.b.s, u + a * s, y + s * 0.55, v - s * 0.25, t * 0.45, s * 0.5, t * 0.45, c);
}
/** Lattice mast with guy-free tapering legs. */
function mast(k: K, u: number, v: number, y: number, h: number, w: number, hex: string): void {
  const n = Math.max(3, Math.round(h / 0.12)), p = (i: number, a: number, b: number): V3 => {
    const q = w * (1 - (0.82 * i) / n);
    return [u + a * q, y + (h * i) / n, v + b * q];
  };
  const C: Pt2[] = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (const [a, b] of C) strut(k, p(0, a, b), p(n, a, b), 0.0045, hex);
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
    const c = C[j], d = C[(j + 1) % 4];
    detail(k.f, () => strut(k, p(i, c[0], c[1]), p(i + 1, d[0], d[1]), 0.0028, hex));
    if (i) strut(k, p(i, c[0], c[1]), p(i, d[0], d[1]), 0.003, hex);
  }
  glow(k, u, y + h, v, 0.014, 0.014, 0.014, '#ff5a45', 3);
}
/** Dish aerial on a pedestal, tilted towards the street corner. */
function dish(k: K, u: number, v: number, y: number, r: number, h: number, hex: string): void {
  const f = k.f, c: V3 = [u + r * 0.12, y + h, v + r * 0.12], n = 14;
  f.cyl(f.b.s, u, y, v, r * 0.3, h * 0.72, k.c('#d5d8d6'), 8, r * 0.16);
  const ax: V3 = [0.5, 0.7, 0.5], e1: V3 = [0.707, 0, -0.707], e2: V3 = [-0.495, 0.714, -0.495];
  const p = (i: number, q: number, d: number): V3 => {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a) * q * r, z = Math.sin(a) * q * r;
    return [c[0] + e1[0] * x + e2[0] * z + ax[0] * d * r, c[1] + e2[1] * z + ax[1] * d * r, c[2] + e1[2] * x + e2[2] * z + ax[2] * d * r];
  };
  const rings: [number, number][] = [[0.04, -0.16], [0.55, -0.05], [1, 0.2]];
  for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) {
    const [q0, d0] = rings[j], [q1, d1] = rings[j + 1], col = shade(k.c(hex), j ? 1 : 0.92);
    f.quad(f.b.s, p(i, q0, d0), p(i, q1, d1), p(i + 1, q1, d1), p(i + 1, q0, d0), col);
    f.quad(f.b.s, p(i + 1, q0, d0 - 0.03), p(i + 1, q1, d1 - 0.03), p(i, q1, d1 - 0.03), p(i, q0, d0 - 0.03), shade(col, 0.8));
  }
  for (const i of [0, 5, 10]) strut(k, p(i, 0.96, 0.2), p(0, 0.01, 0.62), 0.004, '#8f979c');
  const t = p(0, 0.01, 0.62);
  glow(k, t[0], t[1] - 0.008, t[2], 0.018, 0.018, 0.018, '#ff6a50', 2.8);
}
/** Grazing or harnessed horse, side on. */
function horse(k: K, u: number, v: number, dir: 1 | -1, hex: string): void {
  if (k.dead) return;
  detail(k.f, () => {
    const b = k.f.b.s, c = k.c(hex);
    k.f.box(b, u, Y0 + 0.022, v, 0.044, 0.018, 0.014, c);
    for (const a of [-0.017, 0.017]) k.f.box(b, u + a, Y0, v, 0.006, 0.023, 0.011, shade(c, 0.8));
    k.f.box(b, u + dir * 0.024, Y0 + 0.032, v, 0.01, 0.024, 0.009, c);
    k.f.box(b, u + dir * 0.033, Y0 + 0.048, v, 0.019, 0.01, 0.0085, c);
  });
}

/* ============================================================================================ */
/* Granaries                                                                                    */
/* ============================================================================================ */

/** One clay grain bin: stones underneath, swelling body, hatch near the top, lift-off thatch cap. */
function clayBin(k: K, u: number, v: number, r: number, h: number, hex: string): void {
  const f = k.f;
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; f.box(f.b.s, u + Math.cos(a) * r * 0.55, Y0, v + Math.sin(a) * r * 0.55, 0.026, 0.024, 0.026, k.c('#7f766a')); }
  const y = lathe(k, u, v, Y0 + 0.022, [[r * 0.66, h * 0.2], [r * 0.95, h * 0.3], [r, h * 0.28], [r * 0.86, h * 0.22], [r * 0.6, 0]], hex, 12);
  const a = Math.PI / 4, q = r * 0.93;
  k.f.box(f.b.s, u + Math.cos(a) * q, Y0 + h * 0.76, v + Math.sin(a) * q, r * 0.3, r * 0.34, r * 0.3, k.c('#4d3524'));
  cone(k, u, v, y - h * 0.05, r * 1.24, h * 0.5, '#d2ab5c', 12);
  f.cyl(f.b.s, u, y + h * 0.4, v, r * 0.2, h * 0.09, k.c('#a57a3a'), 8, r * 0.07);
}
/** Hausa rumbu granaries: a family of clay bins under thatch caps in a walled compound. */
function buildRumbuGranaryCourt(lot: Lot): void {
  const k = mk(lot, 5250), f = k.f;
  ground(k, '#c08a56');
  yardWall(k, 0.062, '#b5774a', '#c98c5c', -0.18, 0.2);
  const cl = ['#b8744a', '#c4835a', '#ad6b43'], g = Math.sqrt(k.k);
  along(k.v(-0.88), k.v(0.12), 0.34 * g, (v, j) => along(k.u(-0.9), k.u(0.9), 0.31 * g, (u, i) => {
    const s = 0.86 + 0.24 * hash01(i + k.seed, j, 5250);
    clayBin(k, u, v, 0.108 * s * g, k.h(0.33) * s * (1.1 - j * 0.1), cl[(i + j) % 3]);
  }));
  // round entrance hut and store
  for (const [x, z, r] of [[-0.62, 0.62, 0.115], [0.66, 0.66, 0.1]]) {
    f.cyl(f.b.s, k.u(x), Y0, k.v(z), r, k.h(0.13), k.c('#c08458'), 14);
    cone(k, k.u(x), k.v(z), Y0 + k.h(0.12), r * 1.28, k.h(0.17), '#c99f50', 14);
    f.box(f.b.s, k.u(x) + r * 0.7, Y0, k.v(z) + r * 0.7, 0.05, 0.075, 0.05, k.c('#4d3524'));
    glow(k, k.u(x) + r * 0.7 + 0.027, Y0 + 0.02, k.v(z) + r * 0.7, 0.006, 0.034, 0.026, '#ffb766');
  }
  // threshing floor
  f.cyl(f.b.s, k.u(0.04), Y0, k.v(0.5), 0.13 * k.k, 0.008, k.c('#d9ac74'), 16);
  heap(k, k.u(0.0), k.v(0.48), 0.05 * k.k, 0.05, '#e0bb62');
  heap(k, k.u(0.12), k.v(0.56), 0.034 * k.k, 0.034, '#c9973f');
  detail(f, () => along(k.u(-0.3), k.u(0.4), 0.12, (u) => f.cyl(f.b.s, u, Y0, k.v(0.8), 0.018, 0.026, k.c('#a5653f'), 8, 0.012)));
  tree(k, k.u(0.9), k.v(0.3), 0.7);
  lamps(k, 0, -0.4, 0.3, 0.6);
}

/** Asturian hórreo: square timber store on four tapered posts, each capped by a broad flat stone so rats cannot climb. */
function horreo(k: K, u: number, v: number, s: number, hex: string): void {
  const f = k.f, ph = 0.09, y1 = Y0 + ph;
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = u + a * s * 0.82, z = v + b * s * 0.82;
    f.box(f.b.s, x, Y0, z, 0.044, 0.014, 0.044, k.c('#8d867a'));
    f.cyl(f.b.s, x, Y0 + 0.014, z, 0.023, ph - 0.014, k.c('#a08d72'), 6, 0.014);
    f.box(f.b.s, x, y1, z, 0.078, 0.012, 0.078, k.c('#9a958a'), { top: k.c('#b3ada0') });
  }
  const y2 = y1 + 0.012;
  for (const d of [-1, 1]) { box(k, [u - s, v + d * s * 0.82 - 0.013, u + s, v + d * s * 0.82 + 0.013], y2, 0.022, '#6b4a30'); box(k, [u + d * s * 0.82 - 0.012, v - s * 0.94, u + d * s * 0.82 + 0.012, v + s * 0.94], y2 + 0.002, 0.021, '#5f412a'); }
  const y3 = y2 + 0.025, g = s + 0.045, h = 0.115;
  box(k, [u - g, v - g, u + g, v + g], y3, 0.01, '#7f5a3a', '#94704c');
  box(k, [u - s, v - s, u + s, v + s], y3 + 0.01, h, hex);
  detail(f, () => { for (const side of [0, 1] as Side[]) { const [w, a0, a1] = edge([u - s, v - s, u + s, v + s], side); along(a0, a1, 0.032, (a) => fc(k, 's', side, w, a - 0.0015, a + 0.0015, y3 + 0.012, y3 + h, k.c('#54371f'), 0.003)); } });
  door(k, 0, v + s, u, 0.05, y3 + 0.01, 0.08, '#4d331f', false);
  // open gallery: rail and posts right round
  for (const side of [0, 1, 2, 3] as Side[]) {
    const [w, a0, a1] = edge([u - g + 0.005, v - g + 0.005, u + g - 0.005, v + g - 0.005], side), hz = (side & 1) === 1;
    box(k, hz ? [w - 0.004, a0, w + 0.004, a1] : [a0, w - 0.004, a1, w + 0.004], y3 + 0.042 + side * 0.0003, 0.007, '#8a6340');
    along(a0, a1, 0.09, (a) => post(k, hz ? w : a, hz ? a : w, y3 + 0.01, h, 0.008, '#8a6340'));
  }
  hip(k, [u - g, v - g, u + g, v + g], y3 + 0.01 + h, 0.1, '#c5663f', 0.026);
  // stone steps that stop short of the floor
  const e = u + g + 0.035;
  for (let i = 0; i < 4; i++) box(k, [e + i * 0.022, v - 0.045, e + (i + 1) * 0.022, v + 0.045], Y0, 0.1 - i * 0.025, '#a59c8a', '#bdb5a2');
}
function buildHorreoFarmstead(lot: Lot): void {
  const k = mk(lot, 5251);
  ground(k, '#7a9f50');
  zone(k, k.r(-0.98, -0.2, 0.98, 0.98), '#a39a80');
  const b = k.r(-0.94, -0.94, 0.5, -0.34), y = block(k, b, Y0, k.h(0.24), '#c3ae88', { floors: 2, bw: 0.17, wf: 0.36, hf: 0.42, frame: '#8d826c', hex: '#53748a', plinth: '#8d826c' });
  gable(k, b, y, k.h(0.14), '#c5663f', '#c3ae88', true, 0.03);
  arch(k, 0, b[3], k.u(-0.6), 0.05, Y0, 0.12, '#5b3a22');
  doors(k, 0, b[3], k.u(-0.4), k.u(0.44), 0.34, Y0, 0.085, '#3f6f8a');
  // wood gallery on the barn front
  canopy(k, 0, b[3], k.u(-0.4), k.u(0.46), Y0 + k.h(0.135), 0.075, '#7f5a3a', 0.16);
  const c = k.r(0.56, -0.86, 0.94, -0.46);
  gable(k, c, block(k, c, Y0, k.h(0.13), '#b09c78', { floors: 1, bw: 0.2, wf: 0.36 }), k.h(0.1), '#b85a36', '#b09c78', false, 0.024);
  along(k.u(-0.94), k.u(0.9), 0.62, (u, i) => horreo(k, u - 0.05, k.v(0.32), 0.125, i % 2 ? '#8f6540' : '#a0714a'));
  // maize cobs, hay, walnut trees
  goods(k, k.r(-0.9, 0.74, 0.7, 0.92), 'crates', 0.13, '#e0ab3a');
  tree(k, k.u(0.86), k.v(0.78), 0.6);
  trees(k, 2, 0.03, 0.55, 1, 0.24, 0.4);
  lamps(k, 0, -0.8, 0.5, 0.6);
}

/** Galician stone hórreo: long, narrow, slotted sides, stone pillars with projecting flat stones. */
function longHorreo(k: K, u0: number, u1: number, v: number, w: number): void {
  const f = k.f, n = Math.max(2, Math.round((u1 - u0) / 0.13)), y1 = Y0 + 0.085, gr = '#c6bfae';
  along(u0, u1, (u1 - u0) / n, (u) => {
    for (const d of [-1, 1]) f.box(f.b.s, u, Y0, v + d * w * 0.62, 0.026, 0.085, 0.022, k.c('#9c9484'));
    f.box(f.b.s, u, y1, v, 0.062, 0.012, w * 2 + 0.056, k.c('#8d8678'), { top: k.c('#c4bcab') });
  });
  const y2 = y1 + 0.012, h = 0.105;
  box(k, [u0, v - w, u1, v + w], y2, h, gr, '#8d8678');
  // timber or stone slats between stone piers
  const bay = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * bay + 0.012, b = u0 + (i + 1) * bay - 0.012;
    fc(k, 's', 0, v + w, a, b, y2 + 0.014, y2 + h - 0.012, k.c('#a39b8a'), 0.003);
    fc(k, 's', 2, v - w, a, b, y2 + 0.014, y2 + h - 0.012, k.c('#a39b8a'), 0.003);
    detail(f, () => along(a, b, 0.012, (m) => fc(k, 's', 0, v + w, m - 0.0018, m + 0.0018, y2 + 0.014, y2 + h - 0.012, k.c('#4b463e'), 0.0055)));
  }
  door(k, 1, u1, v, w * 1.1, y2 + 0.008, h * 0.78, '#7a4a2c', false);
  gable(k, [u0, v - w, u1, v + w], y2 + h, w * 0.95, '#bd6a45', gr, true, 0.02);
  const ry = y2 + h + w * 0.95;
  // lanterns hung under the street-side eave
  along(u0, u1, 0.34, (u) => glow(k, u, y2 + h - 0.034, v + w + 0.012, 0.02, 0.026, 0.016, '#ffc873', 2.75));
  for (const e of [u0 + 0.01, u1 - 0.01]) f.cyl(f.b.s, e, ry - 0.004, v, 0.013, 0.05, k.c('#c4bcab'), 6, 0.003);
  for (let i = 0; i < 3; i++) box(k, [u1 + 0.05 + i * 0.02, v - 0.03, u1 + 0.07 + i * 0.02, v + 0.03], Y0, 0.08 - i * 0.026, '#a9a190');
}
function buildGranaryRow(lot: Lot): void {
  keepColours(raiseGranaryRow)(lot);
}
function raiseGranaryRow(lot: Lot): void {
  const k = mk(lot, 5252), f = k.f;
  ground(k, '#7fa353');
  zone(k, k.r(-0.98, -0.3, 0.98, 0.72), '#b7ae9b');
  detail(f, () => along(k.u(-0.96), k.u(0.96), 0.16, (u) => fc2(k, u)));
  along(k.v(-0.94), k.v(0.62), 0.29, (v, i, n) => longHorreo(k, k.u(-0.92 + (i % 2) * 0.14), k.u(0.62 - (i % 2 ? 0 : 0.16) + (i === n - 1 ? 0.06 : 0)), v, 0.056));
  // lanterns on short posts down every paved aisle
  { const nr = Math.max(1, Math.round((k.v(0.62) - k.v(-0.94)) / 0.29)), sp = (k.v(0.62) - k.v(-0.94)) / nr;
    for (let i = 1; i <= nr; i++) along(k.u(-0.78), k.u(0.72), 0.42, (u) => { const v = k.v(-0.94) + sp * i; post(k, u, v, Y0, 0.085, 0.009, '#6b4a30'); glow(k, u, Y0 + 0.085, v, 0.022, 0.026, 0.022, '#ffc873', 2.75); box(k, [u - 0.015, v - 0.015, u + 0.015, v + 0.015], Y0 + 0.111, 0.007, '#6b4a30'); }); }
  // straw stooks round a pole
  along(k.u(-0.8), k.u(0.5), 0.26, (u) => { heap(k, u, k.v(0.84), 0.05, 0.1, '#dcb65a'); });
  box(k, [k.u(-0.98), k.v(0.94), k.u(0.55), k.v(0.98)], Y0, 0.03, '#a39b8a', '#bcb4a3');
  tree(k, k.u(0.86), k.v(-0.84), 0.65);
  tree(k, k.u(0.84), k.v(0.84), 0.5);
  lamps(k, 1, -0.4, 0.6, 0.6);
}
/** Joint line of the paved threshing floor. */
function fc2(k: K, u: number): void {
  zone(k, [u - 0.002, k.v(-0.3), u + 0.002, k.v(0.72)], '#8f8776', 2);
}

/** Norwegian farm store: narrow log ground floor, wider upper floor with a gallery, turf roof, all up on posts. */
function stabbur(k: K, u: number, v: number, s: number, hex: string, bell: boolean): void {
  const f = k.f, h1 = s * 0.8, h2 = s * 0.95;
  for (const a of [-0.8, 0, 0.8]) for (const b of [-0.8, 0.8]) { f.box(f.b.s, u + a * s, Y0, v + b * s, 0.036, 0.012, 0.036, k.c('#8d8a84')); f.cyl(f.b.s, u + a * s, Y0 + 0.012, v + b * s, 0.011, 0.045, k.c('#5f412a'), 6, 0.015); }
  const y1 = Y0 + 0.055;
  box(k, [u - s * 0.96, v - s * 0.96, u + s * 0.96, v + s * 0.96], y1, 0.016, '#4e3522');
  box(k, [u - s * 0.86, v - s * 0.86, u + s * 0.86, v + s * 0.86], y1 + 0.016, h1, hex);
  detail(f, () => { for (const side of [0, 1] as Side[]) { const [w, a0, a1] = edge([u - s * 0.86, v - s * 0.86, u + s * 0.86, v + s * 0.86], side); for (let y = y1 + 0.028; y < y1 + h1; y += 0.016) fc(k, 's', side, w, a0, a1, y, y + 0.003, k.c('#8a5f3c'), 0.003); } });
  door(k, 0, v + s * 0.86, u, s * 0.42, y1 + 0.016, h1 * 0.8, '#b5472f', false);
  glow(k, u + s * 0.42, y1 + 0.016 + h1 * 0.55, v + s * 0.86 + 0.008, 0.016, 0.024, 0.014, '#ffc873', 2.75);
  const y2 = y1 + 0.016 + h1, g = s * 1.14;
  box(k, [u - g, v - g, u + g, v + g], y2, 0.014, '#8a6340', '#b08a5c');
  box(k, [u - s, v - s, u + s, v + s], y2 + 0.014, h2, shadeHex(hex));
  for (const side of [0, 1] as Side[]) {
    const [w, a0, a1] = edge([u - g + 0.006, v - g + 0.006, u + g - 0.006, v + g - 0.006], side), hz = side === 1;
    box(k, hz ? [w - 0.005, a0, w + 0.005, a1] : [a0, w - 0.005, a1, w + 0.005], y2 + 0.014, h2 * 0.36 + side * 0.002, '#a8703f');
    along(a0, a1, s * 0.42, (a) => post(k, hz ? w : a, hz ? a : w, y2 + 0.014, h2, 0.015, '#8f6238'));
    pane(k, side, side ? u + s : v + s, (side ? v : u) - s * 0.26, (side ? v : u) + s * 0.26, y2 + 0.02 + h2 * 0.45, y2 + 0.014 + h2 * 0.86, side + 7);
  }
  gable(k, [u - g, v - g, u + g, v + g], y2 + 0.014 + h2, s * 0.85, '#6f9a45', shadeHex(hex), false, 0.03);
  const ry = y2 + 0.014 + h2 + s * 0.85;
  if (bell) {
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) post(k, u + a * 0.02, v + b * 0.02, ry - 0.02, 0.07, 0.008, '#5f412a');
    f.cyl(f.b.m, u, ry + 0.016, v, 0.014, 0.022, k.c('#c5923a'), 8, 0.006);
    hip(k, [u - 0.028, v - 0.028, u + 0.028, v + 0.028], ry + 0.05, 0.05, '#4e5f4a', 0.008);
  }
}
function shadeHex(hex: string): string {
  const n = parseInt(hex.slice(1), 16), q = (s: number): string => Math.min(255, Math.round(((n >> s) & 255) * 1.14)).toString(16).padStart(2, '0');
  return `#${q(16)}${q(8)}${q(0)}`;
}
function buildStabburYard(lot: Lot): void {
  const k = mk(lot, 5253), f = k.f;
  ground(k, '#7aa650');
  zone(k, k.r(-0.98, 0.06, 0.98, 0.42), '#b09a74');
  const cols = ['#b98452', '#c98a5a', '#a87c50'];
  along(k.u(-0.96), k.u(0.96), 0.52, (u, i) => stabbur(k, u, k.v(-0.02) - 0.12, 0.13, cols[i % 3], i === 0));
  // long hay barn with a ramp behind, on deep lots only
  if (k.hv > 0.8) {
    const b = k.r(-0.92, -0.94, 0.7, -0.52), y = block(k, b, Y0, k.h(0.2), '#bdb6a6', { floors: 1, bw: 0.2, wf: 0.4, hf: 0.4, frame: '#efe6d2' });
    gable(k, b, y, k.h(0.17), '#8f999c', '#bdb6a6', true, 0.03);
  }
  // hay-drying racks
  along(k.v(0.56), k.v(0.94), 0.13, (v) => {
    const a = k.u(-0.9), b = k.u(0.4);
    box(k, [a, v - 0.012, b, v + 0.012], Y0 + 0.022, 0.05, '#c9b255', '#dcc76a');
    along(a, b, 0.11, (u) => post(k, u, v + 0.016, Y0, 0.088, 0.007, '#7a5a3c'));
  });
  for (const [x, z] of [[0.64, 0.86], [0.88, 0.62], [0.86, -0.86]]) tree(k, k.u(x), k.v(z), 0.55, z < 0);
  detail(f, () => along(k.u(0.55), k.u(0.9), 0.08, (u) => box(k, [u - 0.03, k.v(0.46), u + 0.03, k.v(0.46) + 0.03], Y0, 0.034, '#c79a62')));
  lamps(k, 0, -0.7, 0.8, 0.6);
}

/** Prairie country elevators: tall cribbed timber bodies with a cupola, a drive-through shed and a rail siding. */
function buildPrairieElevator(lot: Lot): void {
  const k = mk(lot, 5254);
  ground(k, '#b9a65e');
  zone(k, k.r(-0.98, -0.98, 0.98, -0.72), '#d0b04c');
  const tv = k.v(0.76);
  track(k, k.u(-0.99), k.u(0.99), tv, true);
  const cols: [string, string][] = [['#b5432f', '#5f6a72'], ['#d19a34', '#5a4a3a'], ['#3f7a5a', '#6b7680']];
  along(k.u(-0.98), k.u(0.98), 0.66, (u, i, n) => {
    const w = Math.min(0.14, (k.u(1) / n) * 0.42), [c, rf] = cols[i % 3], H = k.h(0.52 - (i % 2) * 0.05), vm = k.v(-0.14);
    const b: R = [u - w, vm - w * 1.05, u + w, vm + w * 1.05], y = box(k, b, Y0, H, c);
    detail(k.f, () => { for (const side of [0, 1] as Side[]) { const [p, a0, a1] = edge(b, side); for (let q = Y0 + 0.03; q < y - 0.01; q += 0.026) fc(k, 's', side, p, a0, a1, q, q + 0.003, shade(k.c(c), 0.72), 0.003); } });
    gable(k, b, y, w * 0.8, rf, c, false);
    const cb: R = [u - w * 0.5, vm - w * 0.8, u + w * 0.5, vm + w * 0.8], cy = block(k, cb, y + w * 0.15, w * 1.35, c, { floors: 1, bw: 0.12, wf: 0.5, hf: 0.42, frame: '#f0e6cc' });
    gable(k, cb, cy, w * 0.5, rf, c, false, 0.012);
    sign(k, 0, b[3], u - w * 0.78, u + w * 0.78, Y0 + H * 0.68, Y0 + H * 0.8, '#f0e6cc', '#3f3a34', 6);
    // drive shed with its ramp, annexe and loading spout to the siding
    const d: R = [u + w, vm - w * 0.7, u + w + 0.1, vm + w * 0.8], dy = box(k, d, Y0, 0.13, c);
    gable(k, d, dy, 0.05, rf, c, false, 0.012);
    door(k, 0, d[3], (d[0] + d[2]) / 2, 0.066, Y0, 0.095, '#4b3a2c');
    strut(k, [u - w * 0.4, Y0 + H * 0.5, b[3]], [u - w * 0.4, 0.13, tv - 0.02], 0.011, '#8f979c');
    door(k, 0, b[3], u + w * 0.35, 0.05, Y0, 0.08, '#4b3a2c');
    if (u - w - 0.13 > k.u(-0.98)) tank(k, u - w - 0.07, vm - 0.02, Y0, 0.056, H * 0.55, '#c3cacd', { roof: 'cone', metal: true, hoop: '#9aa3a8' });
  });
  along(k.u(-0.95), k.u(0.95), 0.2, (u, i) => { if (hash01(i, k.seed, 5254) < 0.75) wagon(k, u, tv, true, ['#8a4a34', '#6b7680', '#a5653f'][i % 3], 'box'); });
  detail(k.f, () => along(k.v(-0.94), k.v(-0.74), 0.045, (v) => zone(k, [k.u(-0.96), v - 0.006, k.u(0.96), v + 0.006], '#a98a34', 2)));
  goods(k, k.r(-0.4, 0.26, 0.9, 0.5), 'carts', 0.24, '#dcb65a');
  tree(k, k.u(-0.88), k.v(0.42), 0.5);
  lamps(k, 0, -0.9, 0.9, 0.7);
}

/** Row of slip-formed silos painted as one giant colour mural, with a tall headhouse. */
function buildPaintedSilos(lot: Lot): void {
  keepColours(raisePaintedSilos)(lot);
}
function raisePaintedSilos(lot: Lot): void {
  const k = mk(lot, 5255), f = k.f;
  ground(k, '#a7a394');
  zone(k, k.r(-0.98, 0.62, 0.98, 0.98), '#6f9a4a');
  zone(k, k.r(-0.98, 0.16, 0.98, 0.6), '#7d7c78');
  const H = k.h(0.52), r = 0.088 * Math.sqrt(k.k), u0 = k.u(-0.96), u1 = k.u(0.42), n = Math.max(3, Math.round((u1 - u0) / (r * 2))), st = (u1 - u0) / n;
  const pal = ['#e8743b', '#f2b33d', '#2f8f8a', '#24507a', '#d9485a', '#f1e3c4'];
  const rows = k.hv > 0.8 ? 3 : 2;
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const u = u0 + (i + 0.5) * st, v = k.v(0.1) - st * (j + 0.5);
    if (j) { f.cyl(f.b.s, u, Y0, v, st * 0.5, H, k.c('#d9d2c0'), 14); continue; }
    // rolling hills and a sun, one colour band at a time
    const wave = (q: number): number => 0.5 + 0.5 * Math.sin(i * 0.9 + q * 1.7);
    const cut = [0, 0.14 + 0.08 * wave(0), 0.32 + 0.1 * wave(1), 0.52 + 0.1 * wave(2), 0.76 + 0.08 * wave(3), 1];
    for (let q = 0; q < 5; q++) f.cyl(f.b.s, u, Y0 + H * cut[q], v, st * 0.5, H * (cut[q + 1] - cut[q]), k.c(pal[[2, 3, 4, 0, 1][q]]), 14, st * 0.5, k.c('#d9d2c0'));
  }
  const gy = Y0 + H, gv = k.v(0.1) - st * rows * 0.5;
  box(k, [u0 + 0.02, gv - st * 0.62, u1 + 0.02, gv + st * 0.62], gy - 0.002, k.h(0.075), '#efe6d0', '#8f8b80');
  wins(k, [u0 + 0.02, gv - st * 0.62, u1 + 0.02, gv + st * 0.62], [0, 2], gy, k.h(0.07), 1, { bw: 0.1, wf: 0.6 });
  const hh = k.r(0.44, -0.78, 0.8, 0.06), y = block(k, hh, Y0, k.h(0.78), '#efe6d0', { floors: 7, bw: 0.13, wf: 0.4, hf: 0.42, par: 0.02, sides: [0, 1, 2], trim: '#e8743b' });
  box(k, k.r(0.52, -0.6, 0.72, -0.2), y, k.h(0.08), '#2f8f8a');
  glow(k, k.u(0.62), y + k.h(0.08), k.v(-0.4), 0.016, 0.016, 0.016, '#ff5a45', 3);
  // tipping shed for lorries
  const t = k.r(0.4, 0.2, 0.94, 0.5), ty = Y0 + k.h(0.17);
  for (const a of [t[0] + 0.01, t[2] - 0.01]) for (const b of [t[1] + 0.01, t[3] - 0.01]) post(k, a, b, Y0, ty - Y0, 0.014, '#5f676d');
  vault(k, t, ty, 0.05, '#f2b33d', '#e8743b', true);
  gallery(k, [k.u(0.5), ty + 0.03, k.v(0.24)], [k.u(0.5), Y0 + k.h(0.48), hh[3]], 0.016, '#c9cfd2', false);
  if (!k.dead) detail(f, () => lorry(f, k.u(0.66), k.v(0.35), Y0, true, k.c('#d9485a'), k.c('#e9e3d2')));
  lorries(k, k.u(-0.9), k.u(0.3), k.v(0.38), 0.2, true);
  trees(k, 0, 0.09, -0.95, 0.95, 0.26, 0.46);
  lamps(k, 0, -0.8, 0.8, 0.5);
}

/** Smooth white grain domes with a conveyor bridge that feeds them through the crown. */
function buildDomeGrainStore(lot: Lot): void {
  keepColours(raiseDomeGrainStore)(lot);
}
function raiseDomeGrainStore(lot: Lot): void {
  const k = mk(lot, 5256), f = k.f;
  ground(k, '#8f9490');
  zone(k, k.r(-0.98, 0.5, 0.98, 0.98), '#6d9a4c');
  zone(k, k.r(-0.2, 0.5, 0.24, 0.98), '#7a7d7c', 2);
  const r = Math.min(k.u(0.47), k.v(0.62)), v = k.v(-0.28), H = r * 0.98, top = Y0 + 0.05 + H;
  for (const s of [-1, 1]) {
    const u = s * k.u(0.49);
    f.cyl(f.b.s, u, Y0, v, r, 0.05, k.c(s < 0 ? '#e0a83a' : '#3f8a9a'), 20);
    f.dome(f.b.s, u, Y0 + 0.05, v, r * 0.985, k.c('#f0eee6'), 20, 6, 1);
    f.cyl(f.b.s, u, top - 0.02, v, r * 0.16, 0.035, k.c(s < 0 ? '#e0a83a' : '#3f8a9a'), 12);
    // reclaim door and porthole hood
    box(k, [u - 0.05, v + r * 0.84, u + 0.05, v + r + 0.05], Y0, 0.1, '#d5d8d6', '#e0a83a');
    door(k, 0, v + r + 0.05, u, 0.066, Y0, 0.075, '#33566b');
  }
  // conveyor bridge on trestles, leg tower in the middle at the back
  const by = top + 0.05;
  box(k, [k.u(-0.6), v - 0.022, k.u(0.6), v + 0.022], by, 0.034, '#e0a83a', '#c98f2a');
  for (const s of [-1, 1]) post(k, s * k.u(0.49), v, top + 0.012, 0.04, 0.03, '#7f868a');
  const tw = k.r(-0.09, -0.98, 0.09, -0.74), ty = Y0 + H + 0.05 + k.h(0.17);
  mastFrame(k, tw, ty);
  strut(k, [0, ty - 0.03, tw[3] - 0.02], [0, by + 0.02, v - 0.02], 0.012, '#c9cfd2');
  box(k, inset(tw, -0.012), ty, 0.03, '#3f8a9a');
  glow(k, 0, ty + 0.03, (tw[1] + tw[3]) / 2, 0.016, 0.016, 0.016, '#ff5a45', 3);
  // intake shed and lorries
  const q = k.r(-0.16, 0.3, 0.2, 0.52);
  box(k, q, Y0, 0.13, '#d5d8d6', '#3f8a9a');
  door(k, 0, q[3], (q[0] + q[2]) / 2, 0.09, Y0, 0.095, '#33566b');
  lorries(k, k.u(-0.16), k.u(0.2), k.v(0.76), 0.12);
  hedge(k, k.r(-0.94, 0.9, -0.3, 0.95));
  hedge(k, k.r(0.34, 0.9, 0.94, 0.95));
  trees(k, 0, 0.16, -0.95, -0.35, 0.22, 0.46);
  trees(k, 0, 0.16, 0.35, 0.95, 0.22, 0.46);
  lamps(k, 0, -0.9, 0.9, 0.5);
}
/** Open steel tower: four legs, cross braces, a bucket leg up the middle. */
function mastFrame(k: K, r: R, h: number): void {
  const P: Pt2[] = [[r[0], r[3]], [r[2], r[3]], [r[2], r[1]], [r[0], r[1]]], n = Math.max(3, Math.round(h / 0.13));
  for (const [a, b] of P) k.f.box(k.f.b.m, a, Y0, b, 0.01, h - Y0, 0.01, k.c('#8f979c'));
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
    const a = P[j], b = P[(j + 1) % 4], y0 = Y0 + (i * (h - Y0)) / n, y1 = Y0 + ((i + 1) * (h - Y0)) / n;
    detail(k.f, () => strut(k, i % 2 ? [a[0], y0, a[1]] : [b[0], y0, b[1]], i % 2 ? [b[0], y1, b[1]] : [a[0], y1, a[1]], 0.0032, '#8f979c'));
  }
  k.f.box(k.f.b.m, (r[0] + r[2]) / 2, Y0, (r[1] + r[3]) / 2, 0.026, h - Y0, 0.026, k.c('#c9cfd2'));
}

/* ============================================================================================ */
/* Furniture mills                                                                              */
/* ============================================================================================ */

/** Windsor chair works: brick-and-flint bodging shops, open lathe shed, legs seasoning in stacks, chairs airing outside. */
function buildWindsorChairWorks(lot: Lot): void {
  const k = mk(lot, 5257), f = k.f;
  ground(k, '#7b9d52');
  zone(k, k.r(-0.98, -0.1, 0.7, 0.98), '#b59a70');
  const a = k.r(-0.94, -0.92, 0.28, -0.34), y = block(k, a, Y0, k.h(0.25), '#b7b0a0', { floors: 2, bw: 0.13, wf: 0.7, hf: 0.5, bars: 3, frame: '#f0e8d4', plinth: '#a5553c', bands: true, trim: '#a9553c' });
  gable(k, a, y, k.h(0.17), '#a9583c', '#b7b0a0', true, 0.024);
  for (const x of [a[0], a[2] - 0.028]) for (const z of [a[1], a[3] - 0.028]) box(k, [x - 0.0105, z - 0.0105, x + 0.0385, z + 0.0385], Y0, k.h(0.25) - 0.02, '#a9553c');
  squareChimney(k, k.u(-0.4), k.v(-0.8), Y0, k.h(0.56), 0.03, '#a9553c');
  doors(k, 0, a[3], a[0] + 0.03, a[2] - 0.03, 0.4, Y0, 0.088, '#3f6a4c');
  // open lathe shed
  const s = k.r(0.4, -0.84, 0.94, 0.2);
  for (const u of [s[0] + 0.01, s[2] - 0.01]) along(s[1], s[3], 0.2, (v) => post(k, u, v, Y0, k.h(0.13), 0.013, '#6b4a30'));
  gable(k, s, Y0 + k.h(0.13), k.h(0.12), '#c79a4f', '#9a7048', false, 0.03);
  detail(f, () => along(s[1] + 0.04, s[3] - 0.03, 0.14, (v) => { box(k, [s[0] + 0.05, v - 0.02, s[2] - 0.05, v + 0.02], Y0 + 0.03, 0.01, '#a57b4c'); heap(k, (s[0] + s[2]) / 2, v + 0.045, 0.026, 0.022, '#e6cb93'); }));
  glow(k, (s[0] + s[2]) / 2, Y0 + k.h(0.12), s[3] - 0.03, 0.03, 0.014, 0.014, '#ffd48a');
  // leg stacks laid crosswise in towers
  along(k.u(-0.9), k.u(0.3), 0.15, (u, i) => { for (let j = 0; j < 4 + (i % 3); j++) box(k, j % 2 ? [u - 0.034, k.v(-0.02), u + 0.034, k.v(-0.02) + 0.068] : [u - 0.038, k.v(-0.02) + 0.004, u + 0.038, k.v(-0.02) + 0.064], Y0 + j * 0.017, 0.016, j % 2 ? '#d9b37a' : '#c69a5e'); });
  const cc = ['#8a5a35', '#3f6a4c', '#c98f4f', '#2f3f4a', '#a5432f'];
  along(k.v(0.34), k.v(0.94), 0.12 * k.k * k.k, (v, j) => along(k.u(-0.9), k.u(0.6), 0.1 * k.k, (u, i) => { if (hash01(i + k.seed, j, 5257) > 0.2) detail(f, () => chair(k, u, v, Y0, 0.046, cc[(i + j) % 5])); }));
  chair(k, k.u(0.8), k.v(0.62), Y0 + 0.02, 0.17, '#a5432f');
  box(k, [k.u(0.8) - 0.075, k.v(0.62) - 0.075, k.u(0.8) + 0.075, k.v(0.62) + 0.075], Y0, 0.02, '#a59b88');
  trees(k, 2, 0.03, -0.9, 0.9, 0.3, 0.4);
  lamps(k, 0, -0.9, 0.9, 0.6);
}

/** Air-drying sheds: tall ventilated timber halls with slatted walls, steep roofs and long ridge vents. */
function buildTimberDryingSheds(lot: Lot): void {
  const k = mk(lot, 5258), f = k.f;
  f.plain = true; // honey-coloured timber as authored: the city grade turns the pale roofs navy
  ground(k, '#a08a64');
  zone(k, k.r(-0.98, 0.58, 0.98, 0.98), '#8d7a58');
  const cols = ['#cf8a5c', '#b89a6c', '#93ab86'];
  along(k.u(-0.98), k.u(0.98), 0.32, (u, i, n) => {
    const w = (k.u(1) / n) * 0.74, r: R = [u - w, k.v(-0.94), u + w, k.v(0.36 - (i % 2) * 0.12)], H = k.h(0.34 - (i % 2) * 0.04), hex = cols[i % 3];
    // plank piles seen between the slats
    box(k, inset(r, 0.02), Y0, H * 0.82, '#d2a868', '#d2a868');
    for (const side of [0, 1, 3] as Side[]) {
      const [p, a0, a1] = edge(r, side), m = Math.round(H / 0.036);
      for (let q = 0; q < m; q++) wb(k, side, side === 0 || side === 1 ? p - 0.007 : p + 0.007, a0, a1, Y0 + (q + 0.25) * (H / m), Y0 + (q + 0.78) * (H / m), 0.007, hex);
      along(a0 + 0.006, a1 - 0.006, side === 0 ? w : 0.16, (a) => post(k, side & 1 ? p : a, side & 1 ? a : p, Y0, H, 0.021, '#8a6544'));
    }
    const roof = i % 2 ? '#a9b3b0' : '#b97f5e', ty = gable(k, r, Y0 + H, k.h(0.17), roof, hex, false, 0.028, '#ead9b4');
    const v: R = [u - 0.026, r[1] + 0.06, u + 0.026, r[3] - 0.06];
    box(k, v, ty - 0.022, 0.044, '#c9a878');
    gable(k, v, ty + 0.022, 0.03, '#ead9b4', '#c9a878', false, 0.014);
    // lamps under the eaves and in the gable
    glow(k, u, Y0 + H + 0.012, r[3] + 0.012, 0.03, 0.03, 0.012, '#ffcf8a', 2.8);
    along(r[1] + 0.05, r[3] - 0.02, 0.22, (z) => glow(k, r[2] + 0.012, Y0 + H * 0.8, z, 0.012, 0.02, 0.03, '#ffcf8a', 2.7));
    door(k, 0, r[3] + 0.002, u, w * 0.8, Y0, k.h(0.14), '#7a5636', true, 0.012);
  });
  // stickered stacks and a log pile
  along(k.u(-0.94), k.u(0.5), 0.2, (u, i) => {
    const h = 0.05 + 0.02 * (i % 3), v = k.v(0.7);
    for (let q = 0; q < 4; q++) box(k, [u - 0.08, v - 0.045, u + 0.08, v + 0.045], Y0 + q * (h / 4 + 0.006), h / 4, q % 2 ? '#dcb67c' : '#cfa364');
  });
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4 - j; i++) f.hcylV(f.b.s, k.v(0.56), k.v(0.94), k.u(0.74) + (i + j / 2) * 0.034 - 0.05, Y0 + 0.017 + j * 0.029, 0.0165, k.c(i % 2 ? '#8a6240' : '#7a5535'), 8);
  lamps(k, 0, -0.9, 0.6, 0.5);
}

/** Piano factory: L-shaped brick ranges with a domed corner tower and tall workshop windows. */
function buildPianoFactory(lot: Lot): void {
  const k = mk(lot, 5259), f = k.f;
  ground(k, '#8b8478');
  zone(k, k.r(-0.3, -0.2, 0.98, 0.98), '#a2977f');
  const H = k.h(0.42), o = { floors: 4, bw: 0.12, wf: 0.62, hf: 0.66, arch: true, bars: 2, frame: '#efdfba', trim: '#e5cf9c', corn: true, piers: true, plinth: '#8d806a', top: '#5f6468' };
  const a = k.r(-0.92, -0.94, 0.94, -0.42), b = k.r(-0.92, -0.42, -0.4, 0.6);
  const y = block(k, a, Y0, H, '#a84a3a', { ...o, par: 0.022 });
  block(k, b, Y0, H - 0.004, '#b0523f', { ...o, sides: [1, 3], par: 0.022 });
  along(a[0] + 0.1, a[2] - 0.05, 0.32, (u) => monitor(k, [u - 0.09, a[1] + 0.05, u + 0.09, a[3] - 0.05], y - 0.001, 0.05, '#c9b48a', '#5a8a80', false));
  // corner tower
  const tu = k.u(-0.62), tv = k.v(0.58), tr = 0.155 * Math.sqrt(k.k), th = k.h(0.56);
  f.cyl(f.b.s, tu, Y0, tv, tr, th, k.c('#b0523f'), 8);
  drumWins(k, tu, tv, tr, 8, Y0 + 0.01, th - 0.02, 5, 0.54, 0.62);
  for (const q of [0.2, 0.4, 0.6, 0.8, 0.985]) f.cyl(f.b.s, tu, Y0 + th * q - 0.006, tv, tr + 0.009, 0.01, k.c('#e5cf9c'), 8);
  f.dome(f.b.s, tu, Y0 + th + 0.0005, tv, tr * 1.02, k.c('#4f8f84'), 8, 4, 1.05);
  lathe(k, tu, tv, Y0 + th + tr * 1.02, [[tr * 0.24, 0.05], [tr * 0.24, 0.012], [tr * 0.34, 0.05], [0.003, 0]], '#e5cf9c', 8);
  // rounded keyboard frieze over the works door: white naturals, black sharps
  const kv = a[3], k0 = k.u(-0.3), k1 = k.u(0.86), ky = Y0 + H * 0.27;
  wb(k, 0, kv - 0.004, k0, k1, ky - 0.022, ky + 0.024, 0.034, '#2f2a2a');
  along(k0 + 0.006, k1 - 0.006, 0.026, (m, i, n) => {
    const hw = (k1 - k0 - 0.012) / n / 2;
    fc(k, 's', 0, kv + 0.03, m - hw * 0.88, m + hw * 0.88, ky - 0.018, ky + 0.02, k.c('#f5efe0'), 0.003);
    if (![2, 6].includes(i % 7) && i < n - 1) fc(k, 's', 0, kv + 0.03, m + hw * 0.5, m + hw * 1.5, ky - 0.002, ky + 0.02, k.c('#26222a'), 0.006);
  });
  door(k, 0, kv, k.u(0.28), 0.11, Y0, 0.075, '#3f5a4a');
  chimney(k, k.u(0.76), k.v(-0.24), Y0, k.h(0.74), 0.042, '#a84a3a', '#e5cf9c');
  along(k.u(-0.2), k.u(0.6), 0.21, (u, i) => stackOf(k, [u - 0.075, k.v(0.02), u + 0.075, k.v(0.02) + 0.07], 0.05 + (i % 2) * 0.02, '#c9995c', true));
  lorries(k, k.u(-0.2), k.u(0.9), k.v(0.5), 0.16);
  trees(k, 0, 0.09, -0.2, 0.95, 0.26, 0.5);
  lamps(k, 0, -0.1, 0.9, 0.4);
}

/** Plywood mill: log pond, chain ladder, long peeling hall and the big cone of a waste-wood burner. */
function buildPlywoodMill(lot: Lot): void {
  const k = mk(lot, 5260), f = k.f;
  ground(k, '#94866a');
  const w = k.r(-0.96, 0.3, 0.36, 0.94);
  water(k, w, '#7a6a4e', '#4f8f9a');
  along(w[1] + 0.04, w[3] - 0.03, 0.045, (v, j) => along(w[0] + 0.03, w[2] - 0.03, 0.2, (u, i, n) => {
    if (hash01(i * 3 + k.seed, j, 5260) < 0.3) return;
    const L = ((w[2] - w[0]) / n) * 0.42;
    f.hcylU(f.b.s, u - L, u + L, v, Y0 + 0.015, 0.0135, k.c(j % 2 ? '#8f6540' : '#a27648'), 6);
  }));
  const a = k.r(-0.94, -0.72, 0.42, 0.06), y = block(k, a, Y0, k.h(0.2), '#4f8a6a', { floors: 1, bw: 0.17, wf: 0.84, hf: 0.36, frame: '#efe6cc', bars: 3, plinth: '#8d8674' });
  // bowstring roof with a long glazed ridge
  vault(k, a, y, k.h(0.12), '#c5ccca', '#4f8a6a', true, '#4f8a6a');
  box(k, [a[0] + 0.06, (a[1] + a[3]) / 2 - 0.035, a[2] - 0.06, (a[1] + a[3]) / 2 + 0.035], y + k.h(0.112), 0.034, '#efe6cc', '#6f7a78');
  wins(k, [a[0] + 0.06, (a[1] + a[3]) / 2 - 0.035, a[2] - 0.06, (a[1] + a[3]) / 2 + 0.035], [0, 2], y + k.h(0.112), 0.034, 1, { bw: 0.13, wf: 0.82, hf: 0.5 });
  gallery(k, [k.u(-0.4), Y0 + 0.02, w[1] + 0.1], [k.u(-0.4), Y0 + k.h(0.17), a[3] - 0.01], 0.022, '#c98f3a', false);
  door(k, 0, a[3], k.u(0.12), 0.12, Y0, 0.11, '#33463c');
  // conical burner with a mesh cap
  const bu = k.u(0.7), bv = k.v(-0.52), r = k.u(0.24), bh = k.h(0.46);
  f.cyl(f.b.m, bu, Y0, bv, r, bh, k.c('#a5644a'), 16, r * 0.42);
  for (const t of [0.24, 0.5, 0.76]) f.cyl(f.b.s, bu, Y0 + bh * t, bv, r * (1 - 0.58 * t) + 0.006, 0.01, k.c('#6b4436'), 16);
  f.dome(f.b.s, bu, Y0 + bh + 0.001, bv, r * 0.45, k.c('#5a4a44'), 12, 3, 0.8);
  glow(k, bu, Y0 + bh - 0.012, bv + r * 0.45, r * 0.4, 0.02, 0.01, '#ff8a3a');
  gallery(k, [a[2] - 0.02, y + 0.02, k.v(-0.5)], [bu - r * 0.5, Y0 + bh * 0.74, bv], 0.015, '#8f979c', false);
  // panel stacks
  along(k.v(-0.1), k.v(0.6), 0.15, (v, i) => along(k.u(0.54), k.u(0.96), 0.17, (u, j) => stackOf(k, [u - 0.055, v - 0.045, u + 0.055, v + 0.045], 0.04 + 0.018 * ((i + j) % 3), (i + j) % 2 ? '#dcb67c' : '#c99a5c', true)));
  lorries(k, k.u(0.5), k.u(0.95), k.v(0.82), 0.12);
  trees(k, 2, 0.06, -0.95, 0.4, 0.22, 0.6, true);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Mid-century furniture works under a zigzag folded roof, with a giant chair out front. */
function buildZigzagFurnitureWorks(lot: Lot): void {
  const k = mk(lot, 5261), f = k.f;
  ground(k, '#a39c8c');
  zone(k, k.r(-0.98, 0.34, 0.98, 0.98), '#74a052');
  zone(k, k.r(0.0, 0.34, 0.98, 0.72), '#7d7c78', 2);
  const r = k.r(-0.92, -0.92, 0.92, 0.14), H = k.h(0.17), n = Math.max(4, Math.round((r[2] - r[0]) / 0.19)), st = (r[2] - r[0]) / n, ri = k.h(0.13), y = Y0 + H;
  box(k, [r[0], r[1], r[2], r[3] - 0.03], Y0, H, '#c98a4c');
  const pal = ['#d9553a', '#e9b23c', '#2f8a8a', '#f0e6d0'];
  for (let i = 0; i < n; i++) {
    const a = r[0] + i * st, m = a + st / 2, b = a + st, v0 = r[1] - 0.02, v1 = r[3] + 0.045, e = 0.015;
    // glazed gable, coloured panel below
    f.tri(f.b.g, [a + 0.006, y, r[3] - 0.026], [b - 0.006, y, r[3] - 0.026], [m, y + ri - 0.012, r[3] - 0.026], k.c('#6fa3b8'), k.on ? 0.17 : 0);
    f.tri(f.b.g, [b - 0.006, y, r[1]], [a + 0.006, y, r[1]], [m, y + ri - 0.012, r[1]], k.c('#6fa3b8'), k.on ? 0.17 : 0);
    fc(k, 's', 0, r[3] - 0.03, a + 0.008, b - 0.008, Y0 + 0.006, Y0 + H * 0.42, k.c(pal[i % 4]), 0.005);
    pane(k, 0, r[3] - 0.03, a + 0.008, b - 0.008, Y0 + H * 0.46, Y0 + H * 0.96, i);
    slab4(k, [[a, y + e, v1], [m, y + ri + e, v1], [m, y + ri + e, v0], [a, y + e, v0]], 0.014, k.c('#f2ead6'));
    slab4(k, [[m, y + ri + e, v1], [b, y + e, v1], [b, y + e, v0], [m, y + ri + e, v0]], 0.014, shade(k.c('#f2ead6'), 0.84));
    post(k, a + 0.004, r[3] + 0.03, Y0, H, 0.011, '#5a4a3a');
  }
  wins(k, [r[0], r[1], r[2], r[3] - 0.03], [1, 3], Y0 + 0.01, H - 0.02, 1, { bw: 0.17, wf: 0.8, hf: 0.44 });
  const s = 0.24 * Math.sqrt(k.k), cu = k.u(-0.52), cv = k.v(0.64);
  f.cyl(f.b.s, cu, Y0, cv, s * 0.62, 0.012, k.c('#d8d0bd'), 16);
  chair(k, cu, cv, Y0 + 0.012, s, '#d9402f');
  lorries(k, k.u(0.1), k.u(0.94), k.v(0.5), 0.13);
  hedge(k, k.r(0.02, 0.8, 0.94, 0.86));
  trees(k, 0, 0.08, 0.02, 0.96, 0.24, 0.46);
  tree(k, k.u(-0.9), k.v(0.86), 0.5);
  tree(k, k.u(-0.14), k.v(0.86), 0.5);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Tall timber A-frame joinery hall: criss-cross rafters outside a glass tent, with moss roof bands and a log court. */
function buildTimberTentJoinery(lot: Lot): void {
  const k = mk(lot, 5262), f = k.f;
  ground(k, '#8fae68');
  zone(k, k.r(-0.98, 0.42, 0.98, 0.94), '#b8a585');
  const u0 = k.u(-0.92), u1 = k.u(0.6), v0 = k.v(-0.92), v1 = k.v(0.3), vm = (v0 + v1) / 2, H = k.h(0.52), W = (v1 - v0) / 2;
  const g = k.c('#7fb0bd'), on = k.on ? 0.15 : 0, P = (u: number, t: number, s: number, o = 0): V3 => [u, Y0 + t * H + o * 0.5, vm + s * (W * (1 - t) + o)];
  for (const [t0, t1] of [[0.02, 0.36], [0.36, 0.7], [0.7, 0.985]]) {
    const mid = t0 < 0.6 && t0 > 0.3, b = mid ? f.b.s : f.b.g, c = mid ? k.c('#356b38') : g, e = mid ? 0 : on;
    // glass goes in bay by bay so single bays light up at night
    along(u0, u1, mid ? u1 - u0 : 0.2, (m, i, q) => {
      const hw = (u1 - u0) / q / 2, a = m - hw, z = m + hw, l = e && hash01(i + k.seed, Math.round(t0 * 10), 5262) < 0.75 ? 0.13 + 0.08 * hash01(i, 3, 5262) : 0;
      f.quad(b, P(a, t0, 1), P(z, t0, 1), P(z, t1, 1), P(a, t1, 1), c, l);
      f.quad(b, P(z, t0, -1), P(a, t0, -1), P(a, t1, -1), P(z, t1, -1), c, l);
    });
  }
  for (const [u, s] of [[u1, 1], [u0, -1]]) {
    const a = P(u, 0.02, 1), b = P(u, 0.02, -1), c = P(u, 0.985, 0);
    if (s > 0) f.tri(f.b.g, a, b, c, g, on); else f.tri(f.b.g, b, a, c, g, on);
  }
  // diagrid
  const n = Math.max(4, Math.round((u1 - u0) / 0.2)), st = (u1 - u0) / n;
  for (const s of [1, -1]) for (let i = -2; i < n; i++) for (const q of [0, 1]) {
    // each rafter climbs across two bays; clip it at the gable ends
    let a = u0 + i * st, b = a + 2 * st, ta = 0, tb = 1;
    if (a < u0) { ta = (u0 - a) / (2 * st); a = u0; }
    if (b > u1) { tb = 1 - (b - u1) / (2 * st); b = u1; }
    if (tb - ta < 0.05) continue;
    const y0 = q ? 1 - ta : ta, y1 = q ? 1 - tb : tb;
    strut(k, P(a, y0, s, 0.012), P(b, y1, s, 0.012), 0.0085, '#c98d4d', true);
  }
  for (const u of [u0, u1]) for (const s of [1, -1]) strut(k, P(u, 0.0, s, 0.012), P(u, 1, s, 0.012), 0.011, '#a9713a', true);
  strut(k, [u0 - 0.01, Y0 + H + 0.012, vm], [u1 + 0.01, Y0 + H + 0.012, vm], 0.013, '#a9713a', true);
  for (const y of [0.3, 0.56]) strut(k, P(u1, y, 1, 0.004), P(u1, y, -1, 0.004), 0.007, '#c98d4d', true);
  door(k, 1, u1, vm, 0.11, Y0, k.h(0.13), '#8a5a35', true, 0.014);
  // low green-roofed machine wing
  const m = k.r(0.68, -0.92, 0.95, 0.24), my = block(k, m, Y0, k.h(0.13), '#c99a62', { floors: 1, bw: 0.15, wf: 0.8, hf: 0.5, sides: [0, 1], top: '#7aa24a', par: 0.012, trim: '#a9713a' });
  solar(k, inset(m, 0.03), my + 0.002);
  along(k.u(-0.9), k.u(0.5), 0.2, (u, i) => stackOf(k, [u - 0.07, k.v(0.5), u + 0.07, k.v(0.5) + 0.06], 0.04 + (i % 3) * 0.016, '#d9ae72', true));
  cars(k, k.u(-0.9), k.u(0.5), k.v(0.82), 0.068);
  trees(k, 1, 0.09, 0.45, 0.95, 0.2, 0.5);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/* ============================================================================================ */
/* Electronics plants                                                                           */
/* ============================================================================================ */

/** Radio works built like the sets it made: arched cabinet front, fabric grille, round dial, and a test mast behind. */
function buildRadioWorks(lot: Lot): void {
  const k = mk(lot, 5263), f = k.f;
  ground(k, '#989082');
  zone(k, k.r(-0.98, 0.44, 0.98, 0.98), '#74a052');
  zone(k, k.r(-0.14, 0.44, 0.14, 0.98), '#c2b596', 2);
  const c = k.r(-0.42, -0.5, 0.42, 0.2), w = c[2] - c[0], H = k.h(0.36), y = box(k, c, Y0, H, '#9a5a34');
  vault(k, c, y, w * 0.4, '#84492a', '#9a5a34', false, '#d9b46a', false);
  const wf = c[3];
  // cabinet mouldings
  for (const s of [-1, 1]) wb(k, 0, wf, s * w * 0.44 - 0.016, s * w * 0.44 + 0.016, Y0, y, 0.022, '#6f3d22');
  wb(k, 0, wf - 0.004, c[0] - 0.012, c[2] + 0.012, Y0, Y0 + 0.03, 0.038, '#5a321d');
  // grille: gold cloth behind upright bars under an arch
  arch(k, 0, wf, 0, w * 0.3, Y0 + H * 0.52, y + w * 0.27, '#e0b864', 0.006);
  for (let i = -3; i <= 3; i++) wb(k, 0, wf, i * w * 0.082 - 0.006, i * w * 0.082 + 0.006, Y0 + H * 0.52, y + w * (0.25 - Math.abs(i) * 0.028), 0.014, '#6f3d22');
  // tuning dial and knobs
  const dy = Y0 + H * 0.38, ds = Math.min(w * 0.15, H * 0.24);
  fc(k, 's', 0, wf, -ds * 1.5, ds * 1.5, dy - ds * 0.45, dy + ds * 0.45, k.c('#5a321d'), 0.006);
  fc(k, k.on ? 'e' : 's', 0, wf, -ds * 1.36, ds * 1.36, dy - ds * 0.33, dy + ds * 0.33, k.on ? rgb('#ffcf7a') : k.c('#cdbb92'), 0.0095, k.on ? 2.5 : 0);
  fc(k, 's', 0, wf, ds * 0.34, ds * 0.42, dy - ds * 0.33, dy + ds * 0.33, k.c('#c43a31'), 0.0125);
  for (const s of [-1, 1]) f.hcylV(f.b.s, wf - 0.01, wf + 0.026, s * w * 0.31, dy, w * 0.045, k.c('#2f2622'), 12);
  door(k, 0, wf, 0, 0.1, Y0 + 0.031, 0.06, '#2f4a4a');
  // workshop wings with ribbon windows
  for (const s of [-1, 1]) {
    const r: R = s < 0 ? k.r(-0.95, -0.46, -0.42, 0.06) : k.r(0.42, -0.46, 0.95, 0.06);
    block(k, r, Y0, k.h(0.24), '#d9c7a0', { floors: 2, bw: 0.12, wf: 0.84, hf: 0.5, sides: s < 0 ? [0, 2, 3] : [0, 1, 2], par: 0.018, trim: '#9a5a34', bands: true, top: '#7d8078', bars: 1 });
  }
  const b = k.r(-0.95, -0.94, 0.5, -0.56);
  saw(k, b, block(k, b, Y0, k.h(0.16), '#c9b48a', { floors: 1, bw: 0.13 }), 2, 0.06, '#8a9690', '#c9b48a');
  mast(k, k.u(0.76), k.v(-0.72), Y0, k.h(0.98), 0.07 * Math.sqrt(k.k), '#c9503a');
  hedge(k, k.r(-0.94, 0.5, -0.2, 0.56));
  hedge(k, k.r(0.2, 0.5, 0.94, 0.56));
  cars(k, k.u(-0.94), k.u(-0.2), k.v(0.34), 0.066);
  cars(k, k.u(0.2), k.u(0.94), k.v(0.34), 0.066);
  trees(k, 0, 0.1, -0.95, -0.2, 0.22, 0.5);
  trees(k, 0, 0.1, 0.2, 0.95, 0.22, 0.5);
  lamps(k, 0, -0.2, 0.2, 0.3);
}

/** Lamp works with a giant light bulb as its water-tower landmark. */
function buildLightBulbWorks(lot: Lot): void {
  const k = mk(lot, 5264), f = k.f;
  ground(k, '#9c9688');
  zone(k, k.r(-0.98, 0.52, 0.98, 0.98), '#7d7c78');
  const a = k.r(-0.3, -0.92, 0.94, 0.06), y = block(k, a, Y0, k.h(0.22), '#d8b04a', { floors: 2, bw: 0.12, wf: 0.8, hf: 0.56, bars: 2, frame: '#f3e9cf', plinth: '#6d6a62', bands: true, trim: '#f3e9cf' });
  saw(k, a, y, Math.max(3, Math.round((a[2] - a[0]) / 0.2)), k.h(0.09), '#5f7f86', '#d8b04a', 1);
  const o = k.r(-0.94, 0.0, -0.36, 0.42), oy = block(k, o, Y0, k.h(0.3), '#efe2c0', { floors: 3, bw: 0.11, wf: 0.86, hf: 0.46, par: 0.018, trim: '#d8b04a', top: '#857f70', bands: true });
  box(k, inset(o, 0.05), oy, 0.03, '#5f7f86');
  door(k, 0, o[3], (o[0] + o[2]) / 2, 0.08, Y0, 0.07, '#35545a');
  // tower: concrete ribs, screw cap, glass bulb with a bright filament
  const u = k.u(-0.62), v = k.v(-0.5), r = 0.13 * Math.sqrt(k.k), th = k.h(0.46);
  f.cyl(f.b.s, u, Y0, v, r * 0.72, th, k.c('#efe2c0'), 10);
  for (let i = 0; i < 10; i++) { const q = (i / 10) * Math.PI * 2; f.box(f.b.s, u + Math.cos(q) * r * 0.74, Y0, v + Math.sin(q) * r * 0.74, 0.014, th * 0.94, 0.014, k.c('#d8b04a')); }
  const cy = Y0 + th;
  for (let i = 0; i < 4; i++) f.cyl(f.b.m, u, cy + i * 0.026, v, r * (0.62 + (i % 2) * 0.1), 0.026, k.c(i % 2 ? '#c9a24a' : '#a8843a'), 14);
  const by = cy + 0.104, e = k.on ? 0.21 : 0, g = k.c('#f7edc4'), P: [number, number][] = [[0.56, 0], [0.74, 0.34], [1.06, 0.86], [1.16, 1.24], [1.06, 1.66], [0.72, 2.02], [0.34, 2.2], [0.001, 2.25]];
  for (let j = 0; j < P.length - 1; j++) for (let i = 0; i < 14; i++) {
    const p = (q: number, m: number): V3 => { const t = (q / 14) * Math.PI * 2; return [u + Math.cos(t) * r * P[m][0], by + P[m][1] * r, v - Math.sin(t) * r * P[m][0]]; };
    if (j < P.length - 2) f.quad(f.b.g, p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1), shade(g, 0.92 + 0.08 * (i % 2)), e);
    else f.tri(f.b.g, p(i, j), p(i + 1, j), p(0, j + 1), g, e);
  }
  // filament read through the glass as four small bright bars
  for (const [s, side] of [[1, 0], [1, 1]] as [number, Side][]) glow(k, u + (side ? r * 1.17 : 0) * s, by + r * 1.1, v + (side ? 0 : r * 1.17) * s, side ? 0.008 : r * 0.5, r * 0.16, side ? r * 0.5 : 0.008, '#ffe9a6', 2.8);
  chimney(k, k.u(0.8), k.v(0.2), Y0, k.h(0.6), 0.036, '#d8b04a', '#f3e9cf');
  goods(k, k.r(-0.2, 0.18, 0.66, 0.44), 'crates', 0.12, '#d2a868');
  lorries(k, k.u(-0.9), k.u(0.94), k.v(0.66), 0.14);
  trees(k, 0, 0.08, -0.95, 0.95, 0.28, 0.46);
  lamps(k, 0, -0.8, 0.8, 0.5);
}

/** Chip packaging plant shaped like a chip: black slab, gold pins, corner dot, on a circuit-board yard. */
function buildChipPackagingPlant(lot: Lot): void {
  const k = mk(lot, 5265), f = k.f;
  ground(k, '#1f6b4a');
  const q = Math.min(k.u(1), k.v(1)), a = k.r(-0.56, -0.6, 0.56, 0.28), H = k.h(0.24);
  // traces and solder pads
  const tr = '#d9b04a';
  along(k.u(-0.92), k.u(0.92), 0.17, (u, i) => {
    const e = k.v(0.54 + (i % 3) * 0.07);
    zone(k, [u - 0.006, a[3] + 0.06, u + 0.006, e], tr, 2);
    f.cyl(f.b.s, u, Y0, e, 0.018, 0.007, k.c('#efd384'), 10);
  });
  along(k.v(-0.9), k.v(0.2), 0.17, (v, i) => {
    const e = k.u(0.8 + (i % 2) * 0.1);
    for (const s of [-1, 1]) { zone(k, s > 0 ? [a[2] + 0.06, v - 0.006, e, v + 0.006] : [-e, v - 0.006, a[0] - 0.06, v + 0.006], tr, 2); f.cyl(f.b.s, s * e, Y0, v, 0.018, 0.007, k.c('#efd384'), 10); }
  });
  // raised slab, glass undercroft, gull-wing pins
  const y0 = Y0 + k.h(0.09), g = inset(a, 0.05);
  box(k, g, Y0, y0 - Y0, '#3b444a');
  wins(k, g, [0, 1, 2, 3], Y0 + 0.006, y0 - Y0 - 0.01, 1, { bw: 0.14, wf: 0.86, hf: 0.8, hex: '#7fb3c4' });
  box(k, a, y0, H, '#2b3036', '#3a4149');
  box(k, inset(a, 0.016), y0 + H, 0.012, '#343b42', '#474f58');
  for (const side of [0, 1, 2, 3] as Side[]) {
    const [w, a0, a1] = edge(a, side), sg = side < 2 ? 1 : -1, my = y0 + H * 0.36;
    along(a0 + 0.02, a1 - 0.02, 0.085, (m) => {
      const bx = (p0: number, p1: number, yy: number, h: number): void => { const lo = Math.min(p0, p1), hi = Math.max(p0, p1); box(k, side & 1 ? [lo, m - 0.014, hi, m + 0.014] : [m - 0.014, lo, m + 0.014, hi], yy, h, '#d9b04a', '#f0d27a', true); };
      bx(w, w + sg * 0.036, my, 0.014);
      bx(w + sg * 0.024, w + sg * 0.036, Y0 + 0.012, my - Y0 - 0.012);
      bx(w + sg * 0.024, w + sg * 0.062, Y0, 0.012);
    });
    // thin lit window slot
    fc(k, 'g', side, w, a0 + 0.03, a1 - 0.03, y0 + H * 0.66, y0 + H * 0.8, k.c('#6fb4c9'), 0.004, k.on ? 0.19 : 0);
  }
  const ry = y0 + H + 0.012;
  f.cyl(f.b.s, a[0] + 0.09 * k.k, ry, a[3] - 0.09 * k.k, 0.034 * k.k, 0.008, k.c('#e6ebe8'), 14);
  sign(k, 0, a[3], -q * 0.24, q * 0.24, y0 + H * 0.12, y0 + H * 0.3, '#2b3036', '#e6ebe8', 7, 0.008);
  box(k, [-q * 0.16, k.v(-0.16) - q * 0.16, q * 0.16, k.v(-0.16) + q * 0.16], ry, 0.03, '#b9c2c6', '#d5dcdf', true);
  along(a[0] + 0.12, a[2] - 0.08, 0.16, (u) => fan(k, u, a[1] + 0.07, ry, 0.026));
  // capacitor tanks and resistor sheds
  for (const [x, z, c] of [[-0.82, 0.62, '#3f7ab0'], [-0.62, 0.62, '#3f7ab0'], [0.86, 0.7, '#c9503a']] as [number, number, string][]) { const t = tank(k, k.u(x), k.v(z), Y0, 0.05, k.h(0.13), c, {}); f.cyl(f.b.m, k.u(x), t, k.v(z), 0.042, 0.004, k.c('#d5dcdf'), 12); }
  const rs = k.r(0.24, 0.62, 0.66, 0.82);
  box(k, rs, Y0, 0.07, '#e3cfa0');
  ['#a5432f', '#2f3f4a', '#d98a2f'].forEach((c, i) => { const u = rs[0] + (rs[2] - rs[0]) * (0.25 + i * 0.22); box(k, [u, rs[1] - 0.003, u + 0.02, rs[3] + 0.003], Y0, 0.073, c); });
  lorries(k, k.u(-0.4), k.u(0.16), k.v(0.82), 0.13);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Assembly plant of shifted trays: each floor slides over the one below and leaves a planted terrace. */
function buildStackedTrayPlant(lot: Lot): void {
  keepColours(raiseStackedTrayPlant)(lot);
}
function raiseStackedTrayPlant(lot: Lot): void {
  const k = mk(lot, 5266), f = k.f;
  ground(k, '#a4a59f');
  zone(k, k.r(-0.98, 0.56, 0.98, 0.98), '#74a052');
  const L: [number, number, number, number, string][] = [[-0.84, -0.84, 0.66, 0.36, '#ef7f3a'], [-0.6, -0.92, 0.92, 0.12, '#f2b83d'], [-0.92, -0.7, 0.36, 0.4, '#2f9a94'], [-0.5, -0.92, 0.8, 0.02, '#3f6fb0']], fh = k.h(0.135);
  let y = Y0;
  L.forEach(([a, b, c, d, hex], i) => {
    const r = k.r(a, b, c, d), g = inset(r, 0.03);
    box(k, g, y, fh, '#dfe3e0');
    wins(k, g, [0, 1, 2, 3], y + 0.004, fh - 0.018, 1, { bw: 0.13, wf: 0.92, hf: 0.86, hex: '#79aabd', frame: '#f5f3ea' });
    y += fh;
    // tray: slab with an upturned coloured lip
    box(k, r, y - 0.014, 0.018, '#f5f3ea', '#d9dcd6');
    for (const side of [0, 1, 2, 3] as Side[]) { const [w, a0, a1] = edge(r, side), lo = side < 2 ? w - 0.012 : w, e = side & 1 ? 0.012 : 0; box(k, side & 1 ? [lo, a0 + e, lo + 0.012, a1 - e] : [a0, lo, a1, lo + 0.012], y + 0.004, 0.026, hex); }
    y += 0.004;
    // planting on the part the next tray leaves open
    const n = L[i + 1];
    if (n) {
      if (n[0] > a) hedge2(k, k.r(a + 0.03, b + 0.06, Math.min(n[0], c) - 0.01, d - 0.06), y);
      if (n[2] < c) hedge2(k, k.r(n[2] + 0.03, b + 0.06, c - 0.04, d - 0.06), y);
    }
  });
  const top = k.r(-0.42, -0.8, 0.72, -0.1);
  solar(k, [top[0], top[1], top[0] + (top[2] - top[0]) * 0.55, top[3]], y);
  along(k.u(0.3), k.u(0.72), 0.13, (u) => fan(k, u, k.v(-0.5), y, 0.034));
  for (const x of [-0.86, -0.4]) f.cyl(f.b.s, k.u(x), Y0, k.v(0.35), 0.012, fh * 3 - 0.01, k.c('#f5f3ea'), 8);
  cars(k, k.u(-0.9), k.u(0.94), k.v(0.5), 0.068);
  hedge(k, k.r(-0.94, 0.68, 0.94, 0.73));
  trees(k, 0, 0.09, -0.95, 0.95, 0.24, 0.5);
  lamps(k, 0, -0.8, 0.8, 0.5);
}
/** Planted bed at any height. */
function hedge2(k: K, r: R, y: number): void {
  if (r[2] - r[0] < 0.02) return;
  k.f.rbox(k.f.b.s, r[0], r[1], r[2], r[3], y, 0.016, k.c('#4d8a3d'), { top: k.c('#6fae4a') });
  along(r[1], r[3], 0.13, (v) => k.f.cyl(k.f.b.s, (r[0] + r[2]) / 2, y + 0.016, v, 0.02, 0.034, k.c('#3f7f38'), 6, 0.006));
}

/** Sensor laboratory under one long rippling roof carried on slim masts clear of the glass boxes below. */
function buildRippleRoofSensorLab(lot: Lot): void {
  keepColours(raiseRippleRoofSensorLab)(lot);
}
function raiseRippleRoofSensorLab(lot: Lot): void {
  const k = mk(lot, 5267), f = k.f;
  ground(k, '#b3b5ad');
  zone(k, k.r(-0.98, 0.5, 0.98, 0.98), '#74a052');
  zone(k, k.r(-0.98, -0.98, 0.98, -0.86), '#74a052');
  const boxes: [number, number, number, number, number, string][] = [[-0.8, -0.72, -0.26, 0.14, 0.17, '#e4e7e2'], [-0.12, -0.72, 0.34, -0.1, 0.24, '#4f8fa8'], [0.48, -0.72, 0.82, 0.2, 0.15, '#e4e7e2']];
  for (const [a, b, c, d, h, hex] of boxes) block(k, k.r(a, b, c, d), Y0, k.h(h), hex, { floors: h > 0.2 ? 2 : 1, bw: 0.13, wf: 0.9, hf: 0.78, hex: '#7fb3c4', top: '#c9cdc6', frame: '#f5f3ea' });
  const u0 = k.u(-0.95), u1 = k.u(0.95), v0 = k.v(-0.84), v1 = k.v(0.36), n = Math.max(14, Math.round((u1 - u0) / 0.075)), base = Y0 + k.h(0.33), am = k.h(0.055), Y = (i: number, s: number): number => base + am * Math.sin((i / n) * Math.PI * 4 + s * 1.1) + (s ? 0 : k.h(0.05));
  for (let i = 0; i < n; i++) {
    const a = u0 + (i * (u1 - u0)) / n, b = u0 + ((i + 1) * (u1 - u0)) / n;
    slab4(k, [[a, Y(i, 1), v1], [b, Y(i + 1, 1), v1], [b, Y(i + 1, 0), v0], [a, Y(i, 0), v0]], 0.014, shade(k.c('#f4f3ec'), 0.96 + 0.05 * (i % 2)));
    // rooflights in every third strip
    if (i % 3 === 1) f.quad(f.b.g, at(a, b, 0.2, 0.8, 0.25), at(a, b, 0.8, 0.8, 0.25), at(a, b, 0.8, 0.8, 0.7), at(a, b, 0.2, 0.8, 0.7), k.c('#6fa9c0'), k.on ? 0.17 : 0);
    function at(p: number, q: number, x: number, _w: number, z: number): V3 {
      const l = Y(i, 1) + (Y(i + 1, 1) - Y(i, 1)) * x, m = Y(i, 0) + (Y(i + 1, 0) - Y(i, 0)) * x;
      return [p + (q - p) * x, l + (m - l) * z + 0.004, v1 + (v0 - v1) * z];
    }
  }
  for (const [v, s] of [[v1 - 0.03, 1], [v0 + 0.03, 0]]) for (let i = 1; i < n; i += 4) {
    const u = u0 + ((i + 0.5) * (u1 - u0)) / n, y = (Y(i, s) + Y(i + 1, s)) / 2 - 0.016;
    f.cyl(f.b.s, u, Y0, v, 0.008, y - Y0, k.c('#f4f3ec'), 8);
    detail(f, () => glow(k, u, Y0 + 0.004, v + 0.018, 0.012, 0.008, 0.012, '#ffe2a0', 2.6));
  }
  // round reflecting pool with sensor buoys
  const pu = k.u(-0.4), pv = k.v(0.7), pr = 0.12 * k.k;
  f.cyl(f.b.s, pu, Y0, pv, pr, 0.012, k.c('#d9dbd2'), 18);
  f.cyl(f.b.g, pu, Y0 + 0.0125, pv, pr * 0.88, 0.003, k.c('#4a93ac'), 18);
  for (let i = 0; i < 5; i++) { const q = i * 1.256; f.cyl(f.b.s, pu + Math.cos(q) * pr * 0.55, Y0 + 0.014, pv + Math.sin(q) * pr * 0.55, 0.008, 0.04, k.c('#ef7f3a'), 6, 0.003); }
  cars(k, k.u(0.1), k.u(0.94), k.v(0.62), 0.068);
  trees(k, 0, 0.09, 0.05, 0.95, 0.22, 0.5);
  tree(k, k.u(-0.88), k.v(0.84), 0.55);
  lamps(k, 0, -0.9, 0.9, 0.6);
}

/** Satellite assembly hall: a tall clean room with its great door open on a finished craft, and a ground station. */
function buildSatelliteHall(lot: Lot): void {
  keepColours(raiseSatelliteHall)(lot);
}
function raiseSatelliteHall(lot: Lot): void {
  const k = mk(lot, 5268), f = k.f;
  ground(k, '#a9aca8');
  zone(k, k.r(-0.98, 0.72, 0.98, 0.98), '#74a052');
  const r = k.r(-0.94, -0.92, 0.24, 0.02), H = k.h(0.52), t = 0.03, dw = (r[2] - r[0]) * 0.33, um = (r[0] + r[2]) / 2 + 0.02, c = '#eef0ec', dh = H * 0.8;
  // open box: back, sides, front piers and lintel
  box(k, [r[0], r[1], r[2], r[1] + t], Y0, H, c);
  box(k, [r[0], r[1] + t, r[0] + t, r[3]], Y0, H, c);
  box(k, [r[2] - t, r[1] + t, r[2], r[3]], Y0, H, c);
  box(k, [r[0] + t, r[3] - t, um - dw, r[3]], Y0, H, c);
  box(k, [um + dw, r[3] - t, r[2] - t, r[3]], Y0, H, c);
  box(k, [um - dw, r[3] - t, um + dw, r[3]], Y0 + dh, H - dh, c);
  zone(k, [r[0] + t, r[1] + t, r[2] - t, r[3] - t], '#dfe6e6', 1);
  fc(k, 'g', 0, r[1] + t, r[0] + t, r[2] - t, Y0 + 0.01, Y0 + H - 0.02, k.c('#a9cfd8'), 0.004, k.on ? 0.2 : 0);
  // roof with a sweeping blue leading edge
  slab4(k, [[r[0] - 0.02, Y0 + H + 0.022, r[3] + 0.05], [r[2] + 0.02, Y0 + H + k.h(0.1), r[3] + 0.05], [r[2] + 0.02, Y0 + H + k.h(0.1), r[1] - 0.012], [r[0] - 0.02, Y0 + H + 0.022, r[1] - 0.012]], 0.018, k.c('#2f6fa8'));
  f.quad(f.b.s, [r[0] + t, Y0 + H, r[3] - 0.002], [r[2] - t, Y0 + H, r[3] - 0.002], [r[2] - t, Y0 + H + k.h(0.088), r[3] - 0.002], [r[0] + t, Y0 + H + 0.004, r[3] - 0.002], k.c('#dfe3df'));
  wins(k, r, [1], Y0 + H * 0.12, H * 0.8, 4, { bw: 0.16, wf: 0.8, hf: 0.3, hex: '#6fa9c0' });
  for (const x of [r[0] + 0.02, r[0] + 0.05]) fc(k, 's', 0, r[3], x, x + 0.014, Y0, Y0 + H, k.c('#2f6fa8'), 0.004);
  // the craft: gold body on a trolley, wings of blue cells, small dish
  const sv = r[3] - 0.13, sy = Y0 + dh * 0.3, s = dw * 0.34;
  box(k, [um - s * 0.9, sv - s * 0.9, um + s * 0.9, sv + s * 0.9], Y0 + 0.004, 0.02, '#e2a52e');
  post(k, um, sv, Y0 + 0.024, sy - Y0 - 0.02, 0.018, '#8f979c');
  f.box(f.b.m, um, sy, sv, s * 1.1, s * 1.7, s * 1.1, k.c('#e0ab3a'));
  for (const q of [-1, 1]) for (const j of [0, 1]) { const x = um + q * (s * 1.05 + j * s * 0.72); f.box(f.b.s, x, sy + s * 0.3, sv + 0.004, s * 0.62, s * 1.1, 0.008, k.c('#27497c')); }
  f.cyl(f.b.s, um, sy + s * 1.7, sv, 0.006, s * 0.4, k.c('#dfe3df'), 6);
  f.cyl(f.b.s, um, sy + s * 2.1, sv, s * 0.14, s * 0.3, k.c('#f5f3ea'), 12, s * 0.62);
  glow(k, um - dw + 0.012, Y0 + dh - 0.02, r[3] + 0.004, 0.02, 0.012, 0.01, '#8fe0ff');
  glow(k, um + dw - 0.012, Y0 + dh - 0.02, r[3] + 0.004, 0.02, 0.012, 0.01, '#8fe0ff');
  // lab wing and ground-station dishes
  const l = k.r(0.24, -0.92, 0.94, -0.5), ly = block(k, l, Y0, k.h(0.26), '#dfe3df', { floors: 3, bw: 0.13, wf: 0.94, hf: 0.5, sides: [0, 1, 2], hex: '#6fa9c0', par: 0.014, trim: '#2f6fa8', top: '#a9aca8' });
  dish(k, k.u(0.62), k.v(0.12), Y0, Math.min(0.24, k.u(0.4)) * Math.sqrt(k.k), k.h(0.2), '#f4f3ec');
  dish(k, k.u(0.5), k.v(-0.7), ly, 0.07, 0.07, '#f4f3ec');
  dish(k, k.u(0.78), k.v(-0.7), ly, 0.07, 0.07, '#f4f3ec');
  zone(k, [um - dw, r[3], um + dw, k.v(0.7)], '#7d807e', 1);
  for (const q of [-1, 1]) zone(k, [um + q * dw * 0.6 - 0.005, r[3] + 0.01, um + q * dw * 0.6 + 0.005, k.v(0.7)], '#efc33c', 2);
  cars(k, k.u(-0.1), k.u(0.94), k.v(0.6), 0.068);
  trees(k, 0, 0.08, -0.95, 0.95, 0.24, 0.48);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/* ============================================================================================ */
/* Freight depots (1x1 to 3x3 and the wide 2x1)                                                 */
/* ============================================================================================ */

/** Victorian goods shed: the track runs in one end arch and out of the other, carts load under a valanced canopy. */
function buildThroughGoodsShed(lot: Lot): void {
  const k = mk(lot, 5269), f = k.f;
  ground(k, '#8d8676');
  zone(k, k.r(-0.98, 0.3, 0.98, 0.98), '#9c9078');
  const r = k.r(-0.72, -0.72, 0.66, 0.08), H = k.h(0.26), vt = (r[1] + r[3]) / 2 - 0.02;
  track(k, k.u(-0.99), r[0] - 0.02, vt, true);
  track(k, r[2] + 0.02, k.u(0.99), vt, true);
  const y = block(k, r, Y0, H, '#b08a5a', { floors: 1, sides: [0, 2], bw: 0.2, wf: 0.4, hf: 0.42, arch: true, bars: 1, frame: '#efe0ba', plinth: '#8a7350', corn: true, trim: '#efe0ba', piers: true });
  const ry = gable(k, r, y, k.h(0.17), '#5f6c78', '#b08a5a', true, 0.026);
  // smoke vent along the ridge
  const vn: R = [r[0] + 0.09, (r[1] + r[3]) / 2 - 0.028, r[2] - 0.09, (r[1] + r[3]) / 2 + 0.028];
  box(k, vn, ry - 0.026, 0.05, '#7a5a3c');
  gable(k, vn, ry + 0.024, 0.026, '#5f6c78', '#7a5a3c', true, 0.012);
  // end arches
  for (const side of [1, 3] as Side[]) {
    const w = side === 1 ? r[2] : r[0];
    arch(k, side, w, vt, 0.074, Y0, Y0 + H * 0.92, '#efe0ba', 0.005);
    arch(k, side, w, vt, 0.06, Y0, Y0 + H * 0.86, '#2f2a28', 0.009);
    glow(k, w + (side === 1 ? 0.012 : -0.012), Y0 + H * 0.96, vt, 0.012, 0.016, 0.03, '#ffd48a');
  }
  doors(k, 0, r[3], r[0] + 0.04, r[2] - 0.04, 0.3, Y0 + 0.03, 0.095, '#8a3f30', 0.1);
  // loading platform and canopy with a sawtooth valance
  wb(k, 0, r[3] - 0.003, r[0] + 0.004, r[2] - 0.004, Y0, Y0 + 0.03, 0.088, '#9a8c74', '#b5a88e');
  const cy = Y0 + k.h(0.165);
  canopy(k, 0, r[3] - 0.003, r[0] + 0.004, r[2] - 0.004, cy, 0.133, '#5f6c78', 0.2);
  along(r[0], r[2], 0.024, (a) => { f.tri(f.b.s, [a - 0.011, cy, r[3] + 0.131], [a, cy - 0.022, r[3] + 0.131], [a + 0.011, cy, r[3] + 0.131], k.c('#efe0ba')); });
  // clerk's office with a chimney
  const o = k.r(0.7, 0.06, 0.95, 0.5);
  gable(k, o, block(k, o, Y0, k.h(0.13), '#b08a5a', { floors: 1, bw: 0.12, frame: '#efe0ba' }), k.h(0.09), '#5f6c78', '#b08a5a', false);
  box(k, [o[0] + 0.02, o[1] + 0.03, o[0] + 0.05, o[1] + 0.06], Y0 + k.h(0.13), k.h(0.14), '#8a5a3c');
  wagon(k, k.u(0.86), vt, true, '#8a3f30', 'box');
  wagon(k, k.u(-0.86) + 0.01, vt, true, '#4f6a4c', 'open');
  goods(k, [r[0], k.v(0.44), k.u(0.6), k.v(0.84)], 'carts', 0.17, '#d9b37a');
  goods(k, [r[0], r[3] + 0.02, r[2], r[3] + 0.07], 'crates', 0.1);
  tree(k, k.u(-0.9), k.v(0.82), 0.5);
  tree(k, k.u(0.86), k.v(0.84), 0.5);
  trees(k, 2, 0.05, -0.9, 0.9, 0.3, 0.42);
  lamps(k, 0, -0.7, 0.7, 0.5);
}

/** Half-round wagon shed wrapped about a turntable, one stall per track. */
function buildRoundhouse(lot: Lot): void {
  const k = mk(lot, 5270), f = k.f;
  ground(k, '#8a8274');
  const cv = k.v(0.3), R1 = Math.min(k.u(0.96), k.v(1) + cv - 0.02), R0 = R1 * 0.56, tr = R1 * 0.3, H1 = k.h(0.19), H0 = k.h(0.29);
  const n = Math.max(7, Math.round((R1 * Math.PI) / 0.2)), P = (i: number, r: number, y: number): V3 => { const a = Math.PI * (2 - i / n); return [Math.cos(a) * r, y, cv + Math.sin(a) * r]; };
  const wall = k.c('#a5543a'), slate = k.c('#5f6c78'), trim = k.c('#e5cf9c');
  for (let i = 0; i < n; i++) {
    const y0 = Y0, a = P(i, R1, y0), b = P(i + 1, R1, y0), m = shade(wall, 0.94 + 0.06 * (i % 2));
    f.quad(f.b.s, a, b, P(i + 1, R1, Y0 + H1), P(i, R1, Y0 + H1), m);
    // roof: long outer slope, raised smoke louvre, short inner slope
    const rm = R1 * 0.72, e = 0.02;
    f.quad(f.b.s, P(i, R1 * 1.0, Y0 + H1), P(i + 1, R1 * 1.0, Y0 + H1), P(i + 1, rm, Y0 + H0 + e), P(i, rm, Y0 + H0 + e), shade(slate, 0.95 + 0.07 * (i % 2)));
    f.quad(f.b.s, P(i, rm, Y0 + H0 + e), P(i + 1, rm, Y0 + H0 + e), P(i + 1, R0 * 0.97, Y0 + H0 * 0.84), P(i, R0 * 0.97, Y0 + H0 * 0.84), shade(slate, 1.08 + 0.05 * (i % 2)));
    // inner face: pier, big door, glazed head
    const q = (t: number, y: number, r = R0): V3 => { const c = P(i, r, y), d = P(i + 1, r, y); return [c[0] + (d[0] - c[0]) * t, y, c[2] + (d[2] - c[2]) * t]; };
    f.quad(f.b.s, q(1, y0), q(0, y0), q(0, Y0 + H0 * 0.86), q(1, Y0 + H0 * 0.86), wall);
    const open = hash01(i + k.seed, 3, 5270) > 0.45, di = R0 - 0.005;
    f.quad(f.b.s, q(0.84, y0, di), q(0.16, y0, di), q(0.16, Y0 + H0 * 0.6, di), q(0.84, Y0 + H0 * 0.6, di), k.c(open ? '#2b2826' : '#3f6a5a'));
    f.quad(f.b.g, q(0.84, Y0 + H0 * 0.63, di), q(0.16, Y0 + H0 * 0.63, di), q(0.16, Y0 + H0 * 0.8, di), q(0.84, Y0 + H0 * 0.8, di), k.c('#6a94a6'), k.on ? 0.17 : 0);
    if (open && k.on) f.quad(f.b.e, q(0.74, y0 + H0 * 0.3, di - 0.004), q(0.26, y0 + H0 * 0.3, di - 0.004), q(0.26, Y0 + H0 * 0.54, di - 0.004), q(0.74, Y0 + H0 * 0.54, di - 0.004), rgb('#ffc070'), 2.6);
    // outer windows, smoke pots
    const w = (t: number, y: number): V3 => { const c = P(i, R1 + 0.003, y), d = P(i + 1, R1 + 0.003, y); return [c[0] + (d[0] - c[0]) * t, y, c[2] + (d[2] - c[2]) * t]; };
    f.quad(f.b.g, w(0.25, Y0 + H1 * 0.25), w(0.75, Y0 + H1 * 0.25), w(0.75, Y0 + H1 * 0.78), w(0.25, Y0 + H1 * 0.78), k.c('#6a94a6'), 0);
    const s = P(i + 0.5, rm * 1.05, Y0 + H0 - 0.02);
    f.cyl(f.b.s, s[0], s[1], s[2], 0.018, 0.065, k.c('#7a5a3c'), 8);
    f.cyl(f.b.s, s[0], s[1] + 0.065, s[2], 0.027, 0.014, k.c('#3f444a'), 8, 0.012);
    // stall road
    const g = P(i + 0.5, tr, Y0 + 0.007), h = P(i + 0.5, R0 - 0.01, Y0 + 0.007), t0 = Math.PI * (2 - (i + 0.5) / n), nx = -Math.sin(t0), nz = Math.cos(t0);
    for (const o of [-0.014, 0.014]) strut(k, [g[0] + nx * o, g[1], g[2] + nz * o], [h[0] + nx * o, h[1], h[2] + nz * o], 0.003, '#98a2ac');
  }
  // end walls
  for (const [i, s] of [[0, -1], [n, 1]] as [number, number][]) {
    const v: V3[] = [P(i, R1, Y0), P(i, R0, Y0), P(i, R0, Y0 + H0 * 0.85), P(i, R1 * 0.72, Y0 + H0 + 0.016), P(i, R1, Y0 + H1)];
    if (s < 0) { f.quad(f.b.s, v[1], v[0], v[4], v[3], wall); f.tri(f.b.s, v[1], v[3], v[2], wall); } else { f.quad(f.b.s, v[0], v[1], v[3], v[4], wall); f.tri(f.b.s, v[1], v[2], v[3], wall); }
    const um = (v[0][0] + v[1][0]) / 2;
    arch(k, 0, cv, um, Math.abs(v[0][0] - v[1][0]) * 0.2, Y0, Y0 + H1 * 0.72, '#3f6a5a', 0.004);
  }
  for (let i = 0; i <= n; i++) { const p = P(i, R0 - 0.004, Y0); f.box(f.b.s, p[0], Y0, p[2], 0.016, H0 * 0.84, 0.016, trim); }
  // turntable: pit, deck, a wagon being turned
  f.cyl(f.b.s, 0, Y0, cv, tr * 0.98, 0.008, k.c('#b5a88e'), 24);
  f.cyl(f.b.s, 0, Y0 + 0.009, cv, tr * 0.88, 0.004, k.c('#5a554c'), 24);
  box(k, [-tr * 0.86, cv - 0.03, tr * 0.86, cv + 0.03], Y0 + 0.013, 0.0105, '#7a5a3c', '#a57b4c');
  for (const o of [-0.014, 0.014]) box(k, [-tr * 0.86, cv + o - 0.003, tr * 0.86, cv + o + 0.003], Y0 + 0.0235, 0.006, '#98a2ac', undefined, true);
  wagon(k, 0, cv, true, '#c9503a', 'box');
  // approach road, water crane, coal
  track(k, cv + tr + 0.01, k.v(0.99), 0, false);
  for (const s of [-1, 1]) {
    along(R0 * 0.35, k.u(0.96), 0.2, (u, i) => { if (i % 2) stackOf(k, s > 0 ? [u - 0.05, k.v(0.74), u + 0.05, k.v(0.74) + 0.07] : [-u - 0.05, k.v(0.74), -u + 0.05, k.v(0.74) + 0.07], 0.045, '#8a6240', true); else heap(k, s * u, k.v(0.82), 0.055, 0.06, s > 0 ? '#3a3d42' : '#a08a68'); });
  }
  tank(k, k.u(0.86), k.v(-0.84), Y0, 0.05, 0.08, '#7a5a3c', { legs: 0.12, roof: 'cone', hoop: '#3f444a', roofHex: '#5f6c78' });
  if (k.hu > k.hv * 1.4) for (const s of [-1, 1]) { along(k.v(-0.9), k.v(0.5), 0.13, (v, i) => stackOf(k, s > 0 ? [k.u(0.74), v - 0.04, k.u(0.96), v + 0.04] : [k.u(-0.96), v - 0.04, k.u(-0.74), v + 0.04], 0.04 + (i % 3) * 0.02, i % 2 ? '#a57b4c' : '#c79a62', true)); }
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Railway ice house: tall insulated white timber house, icing platform at wagon-roof height, yellow reefers. */
function buildRailIceHouse(lot: Lot): void {
  keepColours(raiseRailIceHouse)(lot);
}
function raiseRailIceHouse(lot: Lot): void {
  const k = mk(lot, 5271), f = k.f;
  ground(k, '#9a917e');
  zone(k, k.r(-0.98, 0.62, 0.98, 0.98), '#7a9f50');
  const a = k.r(-0.94, -0.92, 0.0, -0.14), H = k.h(0.44), y = box(k, a, Y0, H, '#f0ece0');
  detail(f, () => { for (const side of [0, 1] as Side[]) { const [w, a0, a1] = edge(a, side); for (let q = Y0 + 0.02; q < y - 0.01; q += 0.022) fc(k, 's', side, w, a0, a1, q, q + 0.0025, k.c('#c9c9c0'), 0.003); } });
  for (const side of [0, 1] as Side[]) { const [w, a0, a1] = edge(a, side); along(a0, a1, 0.24, (m) => { fc(k, 's', side, w, m - 0.03, m + 0.03, Y0 + H * 0.7, Y0 + H * 0.88, k.c('#3f7a94'), 0.006); }); }
  const ry = gable(k, a, y, k.h(0.17), '#3f7a94', '#f0ece0', true, 0.03);
  along(a[0] + 0.06, a[2] - 0.06, 0.24, (u) => { const v: R = [u - 0.03, (a[1] + a[3]) / 2 - 0.03, u + 0.03, (a[1] + a[3]) / 2 + 0.03]; box(k, v, ry - 0.03, 0.06, '#f0ece0'); hip(k, v, ry + 0.03, 0.035, '#3f7a94', 0.012); });
  // ice block sign: a pale blue cube on the gable end
  const pv = k.v(0.1), tv = k.v(0.36), py = Y0 + 0.098;
  // icing platform on trestles, full width of the siding
  box(k, [k.u(-0.96), pv - 0.045, k.u(0.96), pv + 0.045], py, 0.012, '#8a6a48', '#a88a62');
  along(k.u(-0.95), k.u(0.95), 0.16, (u) => { for (const d of [-0.034, 0.034]) post(k, u, pv + d, Y0, py - Y0, 0.012, '#6b4a30'); strut(k, [u - 0.06, Y0 + 0.012, pv + 0.034], [u + 0.06, py - 0.01, pv + 0.034], 0.005, '#6b4a30', true); });
  along(k.u(-0.9), k.u(0.9), 0.085, (u, i) => { if (hash01(i, k.seed, 5271) > 0.35) f.box(f.b.s, u, py + 0.012, pv - 0.012, 0.036, 0.026, 0.026, k.c(i % 2 ? '#bfe4ee' : '#d9f0f4')); });
  canopyRoof(k, [k.u(-0.96), pv - 0.075, k.u(0.96), pv + 0.03], py + 0.1, '#3f7a94');
  gallery(k, [a[2] - 0.05, Y0 + H * 0.5, a[3]], [a[2] + 0.02, py + 0.03, pv - 0.05], 0.017, '#a88a62', false);
  track(k, k.u(-0.99), k.u(0.99), tv, true);
  along(k.u(-0.96), k.u(0.96), 0.195, (u, i) => { if (i % 5 === 4) return; wagon(k, u, tv, true, i % 2 ? '#e0a83a' : '#efbf4f', 'box'); });
  // compressor house with a brick stack, wood tank on the roof
  const m = k.r(0.16, -0.92, 0.94, -0.24), my = block(k, m, Y0, k.h(0.22), '#b0583c', { floors: 1, arch: true, bw: 0.15, wf: 0.6, hf: 0.66, par: 0.022, corn: true, trim: '#e5cf9c', frame: '#e5cf9c', top: '#77756c', bars: 2 });
  tank(k, (m[0] + m[2]) / 2 - 0.05, (m[1] + m[3]) / 2, my, 0.07 * Math.sqrt(k.k), 0.1, '#8f6540', { legs: 0.05, roof: 'cone', roofHex: '#3f7a94', hoop: '#3f444a' });
  chimney(k, k.u(0.8), k.v(-0.7), my - 0.004, k.h(0.46), 0.034, '#b0583c', '#e5cf9c');
  along(k.u(-0.9), k.u(0.6), 0.24, (u) => goods(k, [u - 0.05, k.v(0.68), u + 0.05, k.v(0.78)], 'carts', 0.2, '#d9f0f4'));
  trees(k, 0, 0.07, -0.95, 0.95, 0.3, 0.44);
  lamps(k, 0, -0.8, 0.8, 0.5);
}
/** Mono-pitch shelter roof on back posts. */
function canopyRoof(k: K, r: R, y: number, hex: string): void {
  slab4(k, [[r[0], y - 0.02, r[3]], [r[2], y - 0.02, r[3]], [r[2], y + 0.012, r[1]], [r[0], y + 0.012, r[1]]], 0.008, k.c(hex));
  along(r[0] + 0.01, r[2] - 0.01, 0.24, (u) => { post(k, u, r[1] + 0.012, Y0, y - Y0 - 0.002, 0.01, '#6b4a30'); detail(k.f, () => glow(k, u + 0.03, y - 0.022, (r[1] + r[3]) / 2, 0.022, 0.008, 0.022, '#ffd48a')); });
}

/** Post-war transfer platforms: rows of butterfly roofs on single concrete stems, tracks and lorry lanes between. */
function buildButterflyPlatforms(lot: Lot): void {
  const k = mk(lot, 5272), f = k.f;
  ground(k, '#8e8c86');
  const u0 = k.u(-0.96), u1 = k.u(0.7), n = Math.max(2, Math.round((k.v(0.7) - k.v(-0.96)) / 0.4)), sp = (k.v(0.7) - k.v(-0.96)) / n;
  const pal = ['#d9553a', '#e9b23c', '#2f8a8a', '#3f6fb0'];
  for (let i = 0; i < n; i++) {
    const v = k.v(-0.96) + (i + 0.32) * sp, w = sp * 0.27, y = Y0 + k.h(0.2), c = pal[i % 4];
    box(k, [u0 + 0.03, v - w * 0.6, u1 - 0.03, v + w * 0.6], Y0, 0.032, '#a5a29a', '#c4c0b4');
    for (const s of [-1, 1]) box(k, [u0 + 0.034, v + s * w * 0.56 - 0.005, u1 - 0.034, v + s * w * 0.56 + 0.005], Y0 + 0.004, 0.0305, '#efc33c');
    slab4(k, [[u0, y + 0.055, v + w * 1.15], [u1, y + 0.055, v + w * 1.15], [u1, y, v], [u0, y, v]], 0.012, k.c('#e9e3d2'));
    slab4(k, [[u0, y, v], [u1, y, v], [u1, y + 0.055, v - w * 1.15], [u0, y + 0.055, v - w * 1.15]], 0.012, shade(k.c('#e9e3d2'), 0.93));
    for (const s of [-1, 1]) box(k, [u0 - 0.002, v + s * w * 1.15 - 0.006, u1 + 0.002, v + s * w * 1.15 + 0.006], y + 0.036, 0.03, c);
    along(u0 + 0.03, u1 - 0.03, 0.25, (u) => {
      f.cyl(f.b.s, u, Y0 + 0.03, v, 0.011, y - Y0 - 0.042, k.c('#c4c0b4'), 8, 0.022);
      detail(f, () => glow(k, u + 0.06, y - 0.008, v + 0.03, 0.05, 0.006, 0.01, '#fff0c8', 2.6));
    });
    goods(k, [u0 + 0.05, v - w * 0.4, u1 - 0.05, v + w * 0.4], 'crates', 0.13, i % 2 ? '#c99a5c' : '#8fa3a8');
    const tv = v + sp * 0.5;
    if (i % 2 === 0) { track(k, k.u(-0.99), k.u(0.99), tv, true); along(u0 + 0.06, u1, 0.195, (u, j) => { if (hash01(j + k.seed, i, 5272) > 0.25) wagon(k, u, tv, true, ['#8a4a34', '#4f6a7a', '#6b7a4c'][j % 3], j % 3 === 1 ? 'open' : 'box'); }); }
    else lorries(k, u0 + 0.05, u1, tv, 0.17, true);
  }
  // control office on a stem, with a wrap-round window
  const o = k.r(0.76, -0.72, 0.96, 0.1), oy = Y0 + k.h(0.16);
  box(k, inset(o, 0.03), Y0, oy - Y0, '#d9553a');
  block(k, o, oy, k.h(0.13), '#e9e3d2', { floors: 1, bw: 0.11, wf: 0.92, hf: 0.6, top: '#8b8d88', par: 0.012, trim: '#d9553a' });
  strut(k, [(o[0] + o[2]) / 2, oy + k.h(0.13), o[1] + 0.05], [(o[0] + o[2]) / 2, oy + k.h(0.42), o[1] + 0.05], 0.005, '#c9cfd2');
  clock(k, 0, o[3], (o[0] + o[2]) / 2, oy - 0.034, 0.024, 0.004 - 0.03);
  zone(k, k.r(-0.98, 0.78, 0.98, 0.98), '#74a052');
  trees(k, 0, 0.05, -0.95, 0.95, 0.26, 0.42);
  lamps(k, 1, -0.2, 0.9, 0.5);
}

/** Marshalling yard ruled by a signal cabin that bridges the tracks on two legs. */
function buildSignalBridgeYard(lot: Lot): void {
  const k = mk(lot, 5273), f = k.f;
  ground(k, '#857d70');
  const v0 = k.v(-0.9), v1 = k.v(0.42), n = Math.max(3, Math.round((v1 - v0) / (0.13 * k.k))), T = (i: number): number => v0 + ((i + 0.5) * (v1 - v0)) / n;
  const cu = k.u(-0.1), cw = 0.1 * Math.sqrt(k.k), H = k.h(0.3);
  const cs = ['#8a4a34', '#4f6a7a', '#6b7a4c', '#c98f3a', '#7a4f6a'];
  for (let i = 0; i < n; i++) {
    track(k, k.u(-0.99), k.u(0.99), T(i), true);
    along(k.u(-0.96), k.u(0.96), 0.195, (u, j) => { if (hash01(j * 3 + k.seed, i * 7 + 1, 5273) > 0.36) wagon(k, u, T(i), true, cs[(i * 2 + (j >> 1)) % 5], (['box', 'open', 'tank'] as const)[(i + (j >> 1)) % 3]); });
  }
  // bridge legs and cabin
  for (const v of [v0 - 0.022, v1 + 0.022]) { box(k, [cu - cw * 0.8, v - 0.014, cu + cw * 0.8, v + 0.014], Y0, H, '#a5543a'); }
  const d: R = [cu - cw * 1.1, v0 - 0.036, cu + cw * 1.1, v1 + 0.06], y = Y0 + H;
  box(k, d, y, 0.02, '#5a4a3a', '#8a7a60');
  const c: R = [cu - cw * 0.95, v0 - 0.01, cu + cw * 0.95, v1 + 0.034], cy = block(k, c, y + 0.02, k.h(0.14), '#e9dcb8', { floors: 1, bw: 0.09, wf: 0.86, hf: 0.62, bars: 2, frame: '#3f6a5a' });
  for (const side of [0, 1, 3] as Side[]) { const [w, a0, a1] = edge(c, side); fc(k, 's', side, w, a0, a1, y + 0.021, y + 0.02 + k.h(0.03), k.c('#3f6a5a'), 0.006); }
  hip(k, c, cy, k.h(0.1), '#5f6c78', 0.035);
  // signal arms on the bridge
  for (let i = 0; i < n; i++) {
    const u = cu + cw * 1.1 - 0.008, v = T(i), s = i % 2;
    post(k, u, v, y + 0.02, 0.1, 0.007, '#f0ead8');
    f.box(f.b.s, u + 0.005, y + 0.095 + (s ? 0.004 : 0), v + 0.022, 0.004, 0.012, 0.042, k.c(s ? '#d9402f' : '#efc33c'));
    glow(k, u + 0.006, y + 0.08, v, 0.007, 0.01, 0.009, s ? '#ff4a3a' : '#5aff9a', 2.8);
  }
  // stair, brick yard office and floodlight masts
  for (let i = 0; i < 7; i++) box(k, [cu + cw * 0.8 + i * 0.022, v1 + 0.04, cu + cw * 0.8 + (i + 1) * 0.022, v1 + 0.075], Y0 + (H * (6 - i)) / 7.2, H / 7.2 + 0.008, '#7a5a3c', '#a57b4c');
  const o = k.r(-0.9, 0.62, -0.36, 0.92);
  gable(k, o, block(k, o, Y0, k.h(0.13), '#a5543a', { floors: 1, bw: 0.12, arch: true, frame: '#e5cf9c' }), k.h(0.09), '#5f6c78', '#a5543a');
  for (const x of [-0.92, 0.92]) { mast(k, k.u(x), v1 + 0.05, Y0, k.h(0.5), 0.022, '#8f979c'); for (const a of [-0.02, 0.02]) glow(k, k.u(x) + a, Y0 + k.h(0.5) - 0.012, v1 + 0.062, 0.016, 0.012, 0.01, '#fff0c8', 2.8); }
  lorries(k, k.u(-0.26), k.u(0.6), k.v(0.76), 0.13);
  tree(k, k.u(0.84), k.v(0.84), 0.5);
  tree(k, k.u(0.66), k.v(0.88), 0.42);
  lamps(k, 0, -0.3, 0.6, 0.4);
}

/** Swap-body exchange: coloured boxes on legs, lorries and rail under one solar wave on tree columns. */
function buildSolarWaveSwapDepot(lot: Lot): void {
  keepColours(raiseSolarWaveSwapDepot)(lot);
}
function raiseSolarWaveSwapDepot(lot: Lot): void {
  const k = mk(lot, 5274), f = k.f;
  ground(k, '#979b97');
  zone(k, k.r(-0.98, 0.66, 0.98, 0.98), '#74a052');
  const u0 = k.u(-0.95), u1 = k.u(0.95), v0 = k.v(-0.92), v1 = k.v(0.24), n = Math.max(12, Math.round((u1 - u0) / 0.085)), base = Y0 + k.h(0.25), am = k.h(0.07);
  const Y = (u: number): number => base + am * Math.sin(((u - u0) / (u1 - u0)) * Math.PI * 3) + ((u - u0) / (u1 - u0)) * k.h(0.08);
  for (let i = 0; i < n; i++) {
    const a = u0 + (i * (u1 - u0)) / n, b = u0 + ((i + 1) * (u1 - u0)) / n;
    slab4(k, [[a, Y(a), v1], [b, Y(b), v1], [b, Y(b), v0], [a, Y(a), v0]], 0.014, k.c('#e9ece6'));
    const m = Math.max(2, Math.round((v1 - v0) / 0.16)), L = (x: number, v: number): V3 => [a + (b - a) * x, Y(a) + (Y(b) - Y(a)) * x + 0.005, v];
    for (let j = 0; j < m; j++) { const p = v0 + ((j + 0.08) * (v1 - v0)) / m, q = v0 + ((j + 0.92) * (v1 - v0)) / m; f.quad(f.b.s, L(0.08, q), L(0.92, q), L(0.92, p), L(0.08, p), shade(k.c('#27497c'), 0.92 + 0.16 * ((i + j) % 2))); }
  }
  // branching timber columns
  along(u0 + 0.05, u1 - 0.05, 0.42, (u) => { for (const v of [v0 + (v1 - v0) * 0.2, v0 + (v1 - v0) * 0.8]) {
    const y = base - am - 0.01; strut(k, [u, Y0, v], [u, y * 0.6, v], 0.012, '#c98d4d', true);
    for (const d of [-0.11, 0.11]) { const x = Math.max(u0 + 0.02, Math.min(u1 - 0.02, u + d)); strut(k, [u, y * 0.6, v], [x, Y(x) - 0.014, v], 0.008, '#c98d4d', true); }
    glow(k, u, y * 0.6, v + 0.016, 0.02, 0.012, 0.008, '#fff0c8', 2.7);
  } });
  // swap bodies on folding legs, in two rows, and a rail siding between
  const cs = ['#d9553a', '#2f8a8a', '#e9b23c', '#3f6fb0', '#7fae4a'];
  const rows = Math.max(1, Math.round((v1 - v0) / 0.5));
  for (let r = 0; r < rows; r++) {
    const b0 = v0 + ((r + 0.24) * (v1 - v0)) / rows, tv = v0 + ((r + 0.72) * (v1 - v0)) / rows;
    along(u0 + 0.04, u1 - 0.04, 0.1, (u, i) => { if (hash01(i + k.seed, r + 5, 5274) < 0.2) return; for (const d of [-0.06, 0.06]) for (const e of [-0.024, 0.024]) post(k, u + e, b0 + d, Y0, 0.034, 0.006, '#59626b'); box(k, [u - 0.031, b0 - 0.08, u + 0.031, b0 + 0.08], Y0 + 0.034, 0.066, cs[(i + r) % 5]); });
    track(k, k.u(-0.99), k.u(0.99), tv, true);
    along(u0 + 0.06, u1 - 0.06, 0.195, (u, i) => { if (hash01(i + k.seed, r + 11, 5274) > 0.3) wagon(k, u, tv, true, cs[(i + 2) % 5], 'box'); });
  }
  // glass gatehouse, chargers and lorries out front
  const o = k.r(-0.92, 0.36, -0.56, 0.6);
  block(k, o, Y0, k.h(0.11), '#c98d4d', { floors: 1, bw: 0.1, wf: 0.9, hf: 0.74, top: '#7aa24a', par: 0.01, trim: '#e9ece6' });
  lorries(k, k.u(-0.46), k.u(0.94), k.v(0.48), 0.13);
  along(k.u(-0.46), k.u(0.94), 0.26, (u) => { post(k, u + 0.06, k.v(0.62), Y0, 0.05, 0.014, '#e9ece6'); glow(k, u + 0.06, Y0 + 0.036, k.v(0.62) + 0.009, 0.008, 0.008, 0.004, '#5affb0', 2.7); });
  trees(k, 0, 0.08, -0.95, 0.95, 0.26, 0.46);
  lamps(k, 0, -0.8, 0.8, 0.6);
}

/* ============================================================================================ */
/* Warehouses                                                                                   */
/* ============================================================================================ */

/** Silk Road caravanserai: blank outer walls, round corner towers, tall portal, arcaded store rooms round a court. */
function buildCaravanserai(lot: Lot): void {
  const k = mk(lot, 5275), f = k.f, c = '#d2a56c', c2 = '#bf9058';
  ground(k, '#c9a878');
  const r = k.r(-0.86, -0.88, 0.86, 0.66), H = k.h(0.21), t = 0.115 * Math.sqrt(k.k), y = Y0 + H, d = inset(r, t);
  zone(k, d, '#dcc096');
  box(k, [r[0], r[1], r[2], d[1]], Y0, H, c, '#dcb882');
  box(k, [r[0], d[1], d[0], d[3]], Y0, H, c, '#dcb882');
  box(k, [d[2], d[1], r[2], d[3]], Y0, H, c, '#dcb882');
  box(k, [r[0], d[3], r[2], r[3]], Y0, H, c, '#dcb882');
  // court arcades: the faces that show are the back and the left range
  along(d[0] + 0.01, d[2] - 0.01, 0.13, (u) => { arch(k, 0, d[1], u, 0.047, Y0 + 0.012, Y0 + H * 0.86, '#e6cd9e', 0.004); arch(k, 0, d[1], u, 0.037, Y0 + 0.012, Y0 + H * 0.76, '#6b4a30', 0.007); });
  along(d[1] + 0.01, d[3] - 0.01, 0.13, (v) => { arch(k, 1, d[0], v, 0.047, Y0 + 0.012, Y0 + H * 0.86, '#e6cd9e', 0.004); arch(k, 1, d[0], v, 0.037, Y0 + 0.012, Y0 + H * 0.76, '#6b4a30', 0.007); });
  // shallow store-room domes on every range
  const dm = (u: number, v: number): void => f.dome(f.b.s, u, y + 0.0005, v, t * 0.36, k.c('#e0bd88'), 10, 3, 0.62);
  along(r[0] + t, r[2] - t, 0.13, (u) => { dm(u, r[1] + t / 2); if (Math.abs(u) > k.u(0.2) + 0.03) dm(u, r[3] - t / 2); });
  along(d[1], d[3], 0.13, (v) => { dm(r[0] + t / 2, v); dm(r[2] - t / 2, v); });
  // corner and mid-wall towers
  const tw = (u: number, v: number, q: number): void => { f.cyl(f.b.s, u, Y0, v, q, H + 0.026, k.c(c2), 12, q * 0.9, k.c('#dcb882')); f.cyl(f.b.s, u, Y0 + H + 0.026, v, q * 0.98, 0.012, k.c('#e6cd9e'), 12); };
  for (const u of [r[0], r[2]]) for (const v of [r[1], r[3]]) tw(u, v, 0.052);
  for (const s of [-1, 1]) tw(s * k.u(0.5), r[3], 0.034);
  along(d[1], d[3], 0.4, (v) => { tw(r[2], v, 0.03); tw(r[0], v, 0.03); });
  // portal
  const pw = k.u(0.2), ph = k.h(0.34), p: R = [-pw, r[3] - 0.02, pw, r[3] + 0.05];
  box(k, p, Y0, ph, c2, '#dcb882');
  arch(k, 0, p[3], 0, pw * 0.72, Y0, Y0 + ph * 0.86, '#e6cd9e', 0.004);
  arch(k, 0, p[3], 0, pw * 0.58, Y0, Y0 + ph * 0.76, '#4a3324', 0.007);
  // turquoise tile border
  fc(k, 's', 0, p[3], -pw + 0.006, pw - 0.006, Y0 + ph * 0.9, Y0 + ph * 0.96, k.c('#2f8f94'), 0.004);
  for (const s of [-1, 1]) { fc(k, 's', 0, p[3], s * pw * 0.88 - 0.006, s * pw * 0.88 + 0.006, Y0, Y0 + ph * 0.89, k.c('#2f8f94'), 0.004); glow(k, s * pw * 0.88, Y0 + ph * 0.4, p[3] + 0.012, 0.014, 0.022, 0.012, '#ffb766'); }
  // well, bales and handcarts in the court
  const wv = (d[1] + d[3]) / 2;
  f.cyl(f.b.s, 0, Y0, wv, 0.05, 0.022, k.c('#b58a58'), 10);
  f.cyl(f.b.g, 0, Y0 + 0.0225, wv, 0.036, 0.002, k.c('#3f8296'), 10);
  for (const s of [-1, 1]) post(k, s * 0.044, wv, Y0 + 0.02, 0.06, 0.008, '#6b4a30');
  strut(k, [-0.05, Y0 + 0.084, wv], [0.05, Y0 + 0.084, wv], 0.005, '#6b4a30', true);
  goods(k, [d[0] + 0.07, d[1] + 0.05, d[2] - 0.03, wv - 0.06], 'crates', 0.12, '#a5432f');
  goods(k, [d[0] + 0.07, wv + 0.07, d[2] - 0.03, d[3] - 0.02], 'carts', 0.18, '#d9b37a');
  lamps(k, 0, -0.8, 0.8, 0.7);
  tree(k, k.u(-0.86), k.v(0.9), 0.5);
  tree(k, k.u(0.86), k.v(0.9), 0.5);
}

/** Row of Dutch canal storehouses: spout gables, shuttered loading doors stacked up the middle, hoist beams, quay. */
function buildSpoutGableStorehouses(lot: Lot): void {
  const k = mk(lot, 5276), f = k.f;
  ground(k, '#8f8576');
  const w = k.r(-0.98, 0.42, 0.98, 0.98), vb = k.v(-0.9), vf = k.v(0.12);
  water(k, w, '#8a7a66', '#3f7f8f');
  zone(k, [k.u(-0.98), vf, k.u(0.98), w[1] - 0.004], '#b09a80');
  const walls = ['#8f3f30', '#c98f4a', '#5f4a3f', '#a85a3c', '#d9c08a'], sh = ['#2f6a4f', '#8a2f2a', '#c9b27a', '#2f5a7a', '#3f6a4a'];
  const n = Math.max(3, Math.round((k.u(1) * 2) / 0.29)), st = (k.u(0.97) * 2) / n;
  for (let i = 0; i < n; i++) {
    const u0 = k.u(-0.97) + i * st, r: R = [u0 + 0.0055, vb, u0 + st - 0.0055, vf - (i % 2) * 0.012], um = (r[0] + r[2]) / 2, fl = 3 + ((i * 2 + k.seed) % 2), H = k.h(0.095) * fl + 0.03, hex = walls[(i + k.seed) % 5], g = sh[(i + k.seed) % 5];
    const y = box(k, r, Y0, H, hex), gh = st * 0.72;
    gable(k, r, y, gh, i % 2 ? '#b5563a' : '#5f5a58', hex, false, 0.004);
    // spout gable: stone-edged slopes ending in a narrow squared top
    const W = st / 2 - 0.0055, z = r[3] + 0.003, tp = gh * 0.93;
    f.quad(f.b.s, [um - W, y - 0.004, z], [um + W, y - 0.004, z], [um + W * 0.16, y + tp, z], [um - W * 0.16, y + tp, z], shade(k.c(hex), 1.06));
    for (const s of [-1, 1]) strut(k, [um + s * W, y, z], [um + s * W * 0.17, y + tp, z], 0.0062, '#efe2c4', true);
    box(k, [um - W * 0.22, r[3] - 0.03, um + W * 0.22, z + 0.01], y + tp - 0.012, 0.034, hex, '#efe2c4');
    box(k, [um - W * 0.3, r[3] - 0.034, um + W * 0.3, z + 0.014], y + tp + 0.022, 0.009, '#efe2c4');
    hoist(k, 0, z + 0.004, um, y + tp - 0.05, i % 2 ? '#b98a55' : '#8f6540', 0.07);
    // loading doors up the middle, arched shuttered windows either side
    const fh = (H - 0.02) / fl;
    for (let j = 0; j <= fl; j++) {
      const y0 = Y0 + 0.014 + j * fh, off = j === fl ? 0.0065 : 0.005;
      arch(k, 0, r[3], um, st * 0.1, y0, y0 + fh * 0.76, g, off + 0.002);
      if (j < fl) for (const s of [-1, 1]) {
        const a = um + s * st * 0.29;
        pane(k, 0, r[3], a - st * 0.055, a + st * 0.055, y0 + fh * 0.12, y0 + fh * 0.66, i * 9 + j * 2 + s, '#5f7f8a', 0.005);
        detail(f, () => { for (const q of [-1, 1]) fc(k, 's', 0, r[3], a + q * st * 0.085 - st * 0.028, a + q * st * 0.085 + st * 0.028, y0 + fh * 0.1, y0 + fh * 0.68, k.c(g), 0.009); });
      }
    }
    if (i === n - 1) wins(k, r, [1], Y0 + 0.02, H - 0.03, fl, { bw: 0.17, wf: 0.3, hf: 0.5, arch: true, frame: '#efe2c4' });
    glow(k, um + st * 0.17, Y0 + fh * 0.7, r[3] + 0.012, 0.012, 0.018, 0.012, '#ffd48a');
  }
  goods(k, [k.u(-0.9), vf + 0.04, k.u(0.9), w[1] - 0.02], 'barrels', 0.12, '#93683f');
  along(k.u(-0.9), k.u(0.9), 0.4, (u, i) => boat(k, u, (w[1] + w[3]) / 2 + (i % 2 ? 0.03 : -0.03), Y0 + 0.006, 0.24, 0.07, true, i % 2 ? '#5a3f2a' : '#2f4f4a', true));
  along(k.u(-0.95), k.u(0.95), 0.3, (u) => tree(k, u, w[1] - 0.022, 0.36));
}

/** Dock warehouse: five brick floors standing on a cast-iron colonnade round three sides of a basin. */
function buildColonnadeDock(lot: Lot): void {
  const k = mk(lot, 5277), f = k.f;
  ground(k, '#a39a88');
  const D = 0.2 * Math.sqrt(k.k), a = k.r(-0.96, -0.96, 0.96, 0), g = k.h(0.115), H = k.h(0.36), y0 = Y0 + g;
  const back: R = [a[0], a[1], a[2], a[1] + D * 1.15], lf: R = [a[0], back[3], a[0] + D, k.v(0.64)], rt: R = [a[2] - D * 0.92, back[3], a[2], k.v(0.2)];
  water(k, [lf[2] + 0.05, back[3] + 0.05, rt[0] - 0.05, k.v(0.97)], '#b5a88e', '#3f7f94');
  const o = { bw: 0.115, wf: 0.5, hf: 0.56, arch: true, bars: 1, frame: '#d9c49a', trim: '#d9c49a', corn: true };
  [back, lf, rt].forEach((r, i) => {
    const q = inset(r, 0.05);
    box(k, i ? [q[0], r[1] - 0.05, q[2], q[3]] : q, Y0, g, '#7a4a3a');
    const y = block(k, r, y0, H - i * 0.003, i ? '#a9543c' : '#b05c42', { ...o, floors: 4, sides: i ? [0, 1, 3] : [0, 1, 2, 3], top: '#5f5a56' });
    box(k, inset(r, -0.004), y0 + 0.001, 0.014, '#d9c49a');
    hip(k, inset(r, 0.018), y + 0.0015, k.h(0.075), '#5f6c78', 0.006);
  });
  // stout red columns round the quay
  const col = (u: number, v: number): void => { f.cyl(f.b.s, u, Y0, v, 0.015, g * 0.88, k.c('#c5432f'), 8); f.cyl(f.b.s, u, Y0 + g * 0.86, v, 0.021, g * 0.14, k.c('#d9c49a'), 8); };
  along(lf[2], rt[0], 0.12, (u) => col(u, back[3] - 0.017));
  along(lf[1], lf[3], 0.12, (v) => col(lf[2] - 0.017, v));
  along(lf[0], lf[2], D / 2, (u) => col(u, lf[3] - 0.017));
  along(rt[0], rt[2], D / 2, (u) => col(u, rt[3] - 0.017));
  along(back[1] + 0.02, rt[3] - 0.03, 0.12, (v) => { col(rt[2] - 0.017, v); });
  // loading bays with hoists
  for (const u of [-0.3, 0.26]) { const x = k.u(u); wb(k, 0, back[3], x - 0.034, x + 0.034, y0 + 0.02, y0 + H * 0.93, 0.012, '#3f6a5a'); hoist(k, 0, back[3] + 0.012, x, y0 + H * 0.95, '#b98a55', 0.08); }
  // pump tower with a pyramid cap and an iron swing bridge
  const p = k.r(0.72, 0.44, 0.96, 0.72), py = block(k, p, Y0, k.h(0.42), '#b05c42', { floors: 4, bw: 0.13, wf: 0.4, hf: 0.5, arch: true, corn: true, trim: '#d9c49a', frame: '#d9c49a', bands: true });
  hip(k, p, py, k.h(0.2), '#4f8f84', 0.016);
  clock(k, 0, p[3], (p[0] + p[2]) / 2, py - 0.05, 0.026);
  clock(k, 1, p[2], (p[1] + p[3]) / 2, py - 0.05, 0.026);
  const bv = k.v(0.8), b0 = lf[2] + 0.02, b1 = rt[0] - 0.02;
  box(k, [b0, bv - 0.026, b1, bv + 0.026], Y0 + 0.022, 0.012, '#5f676d', '#b98a55');
  for (const s of [-1, 1]) { strut(k, [b0, Y0 + 0.036, bv + s * 0.024], [(b0 + b1) / 2, Y0 + 0.085, bv + s * 0.024], 0.005, '#c5432f', true); strut(k, [(b0 + b1) / 2, Y0 + 0.085, bv + s * 0.024], [b1, Y0 + 0.036, bv + s * 0.024], 0.005, '#c5432f', true); }
  const wm = (back[3] + bv) / 2;
  along(b0 + 0.03, b1 - 0.03, 0.42, (u, i) => { boat(k, u, wm + (i % 2 ? 0.05 : -0.02), Y0 + 0.006, 0.26, 0.075, true, i % 2 ? '#2f4a5a' : '#7a3f2f', true); });
  goods(k, [lf[0] + 0.03, lf[3] + 0.03, lf[2], k.v(0.9)], 'barrels', 0.11, '#93683f');
  lamps(k, 0, -0.9, -0.6, 0.3);
  lamps(k, 0, 0.66, 0.95, 0.3);
}

/** Cold store whose panels fade from deep blue to ice white, stepping up like a glacier. */
function buildIceFadeColdStore(lot: Lot): void {
  keepColours(raiseIceFadeColdStore)(lot);
}
function raiseIceFadeColdStore(lot: Lot): void {
  const k = mk(lot, 5278), f = k.f;
  ground(k, '#8f9698');
  zone(k, k.r(-0.98, 0.62, 0.98, 0.98), '#74a052');
  const pal = ['#184a7a', '#22659c', '#3a86ba', '#5fa7cf', '#8cc6df', '#b8dfea', '#e4f3f5'];
  const S: [number, number, number, number, number][] = [[-0.94, -0.92, -0.42, 0.1, 0.56], [-0.42, -0.86, 0.06, 0.14, 0.44], [0.06, -0.92, 0.52, 0.04, 0.34], [0.52, -0.82, 0.94, 0.12, 0.25]];
  S.forEach(([a, b, c, d, h], i) => {
    const r = k.r(a, b, c, d), H = k.h(h), m = Math.max(4, Math.round(H / 0.055));
    for (let j = 0; j < m; j++) {
      const q = Math.min(6, Math.floor((j / m) * 6 + i * 0.35)), e = (j % 2) * 0.0025;
      box(k, inset(r, e), Y0 + (j * H) / m, H / m, pal[q], j === m - 1 ? '#dbe7ea' : pal[q]);
    }
    // vertical panel joints and a frosted cap rail
    detail(f, () => { for (const side of [0, 1] as Side[]) { const [w, a0, a1] = edge(r, side); along(a0, a1, 0.07, (x) => fc(k, 's', side, w, x - 0.0014, x + 0.0014, Y0, Y0 + H, k.c('#f2f7f7'), 0.0025)); } });
    box(k, inset(r, -0.006), Y0 + H - 0.004, 0.014, '#f2f7f7', '#c4d3d8');
    along(r[1] + 0.06, r[3] - 0.04, 0.16, (v) => along(r[0] + 0.03, r[2] - 0.03, 0.16, (u) => fan(k, u, v, Y0 + H + 0.01, 0.036, '#dfe8ea')));
    if (i === 0) for (const an of [0, Math.PI / 3, (2 * Math.PI) / 3]) { // snowflake sign, glowing ice blue after dark
      const cx = (r[0] + r[2]) / 2, cy = Y0 + H * 0.7, R0 = Math.min((r[2] - r[0]) * 0.36, H * 0.27), x = Math.sin(an) * R0, y = Math.cos(an) * R0, z = r[3] + 0.0085 + an * 0.0012;
      const ray = (p: V3, q: V3, w: number): void => emitStrut(f, k.on ? f.b.e : f.b.s, p, q, w, k.on ? rgb('#d5f1ff') : k.c('#ffffff'), k.on ? 3.8 : 0);
      ray([cx - x, cy - y, z], [cx + x, cy + y, z], 0.0085);
      for (const s of [-1, 1]) for (const p of [-0.6, 0.6]) { const o = an + s * p, bx = cx + s * x * 0.62, by = cy + s * y * 0.62; ray([bx, by, z], [bx + s * Math.sin(o) * R0 * 0.32, by + s * Math.cos(o) * R0 * 0.32, z], 0.0065); }
    }
  });
  // dock house with padded doors, lorries backed on
  const v = k.v(0.14), dk: R = [k.u(-0.92), v, k.u(0.92), v + 0.08];
  box(k, dk, Y0, 0.115, '#f2f7f7', '#c4d3d8');
  along(dk[0] + 0.02, dk[2] - 0.02, 0.13, (a, i) => { fc(k, 's', 0, dk[3], a - 0.042, a + 0.042, Y0 + 0.016, Y0 + 0.1, k.c('#22384a'), 0.004); fc(k, 's', 0, dk[3], a - 0.03, a + 0.03, Y0 + 0.022, Y0 + 0.088, k.c(i % 3 ? '#8cc6df' : '#f0b43a'), 0.007); glow(k, a, Y0 + 0.103, dk[3] + 0.007, 0.078, 0.014, 0.014, '#e6f6ff', 2.85); });
  lorries(k, dk[0] + 0.02, dk[2] - 0.02, dk[3] + 0.075, 0.13);
  hedge(k, k.r(-0.94, 0.66, 0.94, 0.7));
  trees(k, 0, 0.08, -0.95, 0.95, 0.24, 0.5, true);
  lamps(k, 0, -0.8, 0.8, 0.5);
}

/** High-bay store wrapped in planted screens, with a timber crown and a roof meadow. */
function buildLivingWallHighBay(lot: Lot): void {
  const k = mk(lot, 5279), f = k.f;
  ground(k, '#a8a898');
  zone(k, k.r(-0.98, 0.56, 0.98, 0.98), '#74a052');
  const r = k.r(-0.88, -0.88, 0.62, 0.02), H = k.h(0.56), y = box(k, r, Y0, H, '#55655a', '#6f9f48');
  // climbing-plant screens: panels at three depths, glazed slots between where the cranes show
  const gr = ['#4f8f3f', '#6fae4a', '#3f7a3c', '#86b94f', '#5a9a5a'];
  for (const side of [0, 1, 2, 3] as Side[]) {
    const [w, a0, a1] = edge(r, side);
    along(a0, a1, 0.15, (a, i, n) => {
      const hw = (a1 - a0) / n / 2, m = Math.max(3, Math.round(H / 0.12));
      if (i % 3 === 1) { fc(k, 'g', side, w, a - hw * 0.8, a + hw * 0.8, Y0 + 0.02, y - 0.03, k.c('#6fa3ad'), 0.004, k.on ? 0.18 : 0); for (let j = 1; j < m; j++) wb(k, side, w, a - hw * 0.82, a + hw * 0.82, Y0 + (j * H) / m - 0.004, Y0 + (j * H) / m + 0.004, 0.011, '#c98d4d'); return; }
      for (let j = 0; j < m; j++) { const h0 = hash01(i * 7 + side, j * 3 + k.seed, 5279); wb(k, side, w, a - hw * 0.94, a + hw * 0.94, Y0 + 0.03 + (j * (H - 0.04)) / m, Y0 + 0.024 + ((j + 1) * (H - 0.04)) / m, 0.012 + 0.016 * h0, gr[Math.floor(h0 * 4.99)]); }
    });
  }
  // timber crown: posts and a deep open frame above a meadow with trees
  const t = inset(r, -0.026), ch = k.h(0.11);
  for (const side of [0, 1, 2, 3] as Side[]) {
    const [w, a0, a1] = edge(t, side), lo = side < 2 ? w - 0.022 : w, e = side & 1 ? 0.022 : 0;
    box(k, side & 1 ? [lo, a0 + e, lo + 0.022, a1 - e] : [a0, lo, a1, lo + 0.022], y + ch, 0.022, '#c98d4d', '#dba968');
    box(k, side & 1 ? [lo, a0 + e, lo + 0.022, a1 - e] : [a0, lo, a1, lo + 0.022], y - 0.012, 0.018, '#c98d4d', '#dba968');
    along(a0, a1, 0.13, (a) => post(k, side & 1 ? lo + 0.011 : a, side & 1 ? a : lo + 0.011, y + 0.004, ch, 0.012, '#b57a3d'));
  }
  along(r[1] + 0.05, r[3] - 0.05, 0.24, (v, j) => along(r[0] + 0.05, r[2] - 0.05, 0.24, (u, i) => { if ((i + j) % 2) f.tree(u, v, 0.42, hash01(i, j, 5279), false, y); else f.cyl(f.b.s, u, y, v, 0.045, 0.012, k.c(i % 2 ? '#d98fb0' : '#efc33c'), 8, 0.02); }));
  // glazed timber office and docks
  const o: R = [r[2] + 0.032, k.v(-0.7), k.u(0.94), k.v(0.2)], oy = block(k, o, Y0, k.h(0.24), '#c98d4d', { floors: 3, bw: 0.12, wf: 0.84, hf: 0.6, sides: [0, 1, 2], top: '#6f9f48', par: 0.014, trim: '#dba968', frame: '#efe0c0' });
  solar(k, inset(o, 0.035), oy + 0.001);
  canopy(k, 0, r[3] + 0.028, r[0] + 0.02, r[2] - 0.03, Y0 + 0.125, 0.07, '#c98d4d', 0.26);
  doors(k, 0, r[3] + 0.026, r[0] + 0.02, r[2] - 0.03, 0.15, Y0, 0.085, '#e8e2d0');
  lorries(k, r[0] + 0.02, r[2] - 0.03, r[3] + 0.15, 0.15);
  cars(k, k.u(-0.9), k.u(0.9), k.v(0.68), 0.068);
  trees(k, 0, 0.08, -0.95, 0.95, 0.22, 0.5);
  lamps(k, 0, -0.8, 0.8, 0.5);
}

/* ============================================================================================ */
/* Logistics hubs                                                                               */
/* ============================================================================================ */

/** Carrier's depot of the horse age: vans below, stables upstairs, a long ramp up to the gallery, clock turret. */
function buildHorseVanDepot(lot: Lot): void {
  const k = mk(lot, 5280), f = k.f;
  ground(k, '#8d8474');
  zone(k, k.r(-0.5, -0.4, 0.98, 0.98), '#a5987f');
  const H = k.h(0.3), h1 = H * 0.48, br = '#b5603f', st = '#e5cf9c';
  const a = k.r(-0.94, -0.94, 0.94, -0.44), b = k.r(-0.94, -0.44, -0.52, 0.8);
  const o = { floors: 2, bw: 0.15, wf: 0.44, hf: 0.42, arch: true, frame: st, trim: st, plinth: '#8d806a' };
  const y = block(k, a, Y0, H, br, { ...o, sides: [1, 2] });
  const y2 = block(k, b, Y0, H - 0.003, '#ad5a3a', { ...o, sides: [0, 3] });
  gable(k, a, y, k.h(0.14), '#5f6c78', br, true, 0.02);
  gable(k, b, y2, k.h(0.12), '#5f6c78', '#ad5a3a', false, 0.02);
  // arched van bays below, half-doors for the horses above
  const vb = ['#2f6a5a', '#8a2f2a', '#2f4f7a'];
  along(a[0] + (b[2] - b[0]) + 0.02, a[2] - 0.02, 0.15, (u, i) => { arch(k, 0, a[3], u, 0.055, Y0, Y0 + h1 * 0.86, st, 0.009); arch(k, 0, a[3], u, 0.045, Y0, Y0 + h1 * 0.78, i % 3 ? '#3a2c24' : vb[i % 2], 0.0115); door(k, 0, a[3], u, 0.044, Y0 + h1 + 0.014, H * 0.34, '#2f6a5a', i % 2 === 0, 0.005); });
  along(b[1] + 0.05, b[3] - 0.03, 0.15, (v, i) => { arch(k, 1, b[2], v, 0.055, Y0, Y0 + h1 * 0.86, st, 0.009); arch(k, 1, b[2], v, 0.045, Y0, Y0 + h1 * 0.78, i % 3 === 1 ? vb[1] : '#3a2c24', 0.0115); door(k, 1, b[2], v, 0.044, Y0 + h1 + 0.014, H * 0.34, '#2f6a5a', i % 2 === 1, 0.005); });
  // gallery with railings
  const gy = Y0 + h1 + 0.002, gd = 0.062;
  box(k, [b[2], a[3], a[2], a[3] + gd], gy, 0.01, '#7a5a3c', '#a5855f');
  box(k, [b[2], a[3] + gd, b[2] + gd, b[3] - 0.02], gy, 0.0112, '#7a5a3c', '#a5855f');
  along(b[2] + gd, a[2], 0.15, (u) => { post(k, u, a[3] + gd - 0.008, Y0, h1, 0.009, '#3f444a'); });
  along(a[3] + gd, b[3] - 0.02, 0.15, (v) => { post(k, b[2] + gd - 0.008, v, Y0, h1, 0.009, '#3f444a'); });
  box(k, [b[2] + gd, a[3] + gd - 0.005, a[2], a[3] + gd - 0.001], gy + 0.034, 0.005, '#3f444a');
  box(k, [b[2] + gd - 0.005, a[3] + gd, b[2] + gd - 0.001, b[3] - 0.02], gy + 0.034, 0.0055, '#3f444a');
  // horse ramp down the right side
  const r0 = a[3] + gd, r1 = k.v(0.62), ru = a[2] - 0.1;
  slab4(k, [[ru, Y0 + 0.012, r1], [a[2], Y0 + 0.012, r1], [a[2], gy + 0.012, r0], [ru, gy + 0.012, r0]], 0.01, k.c('#a87c4c'));
  f.tri(f.b.s, [a[2] - 0.002, Y0, r1 - 0.01], [a[2] - 0.002, Y0, r0], [a[2] - 0.002, gy, r0], k.c(br));
  f.tri(f.b.s, [ru + 0.002, Y0, r0], [ru + 0.002, Y0, r1 - 0.01], [ru + 0.002, gy, r0], k.c(br));
  for (const u of [ru, a[2]]) strut(k, [u, Y0 + 0.045, r1], [u, gy + 0.045, r0], 0.0045, '#3f444a', true);
  // clock turret on the corner
  const c = k.r(-0.94, 0.52, -0.52, 0.8), tt = inset([b[0], c[1], b[2], b[3]], 0.02), ty = box(k, tt, y2 - 0.01, k.h(0.24), '#ad5a3a');
  box(k, inset(tt, -0.01), ty, 0.014, st);
  clock(k, 0, tt[3], (tt[0] + tt[2]) / 2, ty - 0.05, 0.034);
  clock(k, 1, tt[2], (tt[1] + tt[3]) / 2, ty - 0.05, 0.034);
  hip(k, tt, ty + 0.014, k.h(0.15), '#4f8f84', 0.02);
  // vans, horses, hay and trough
  const vc = ['#2f6a5a', '#a5432f', '#d9a33a', '#2f4f7a'];
  along(k.v(0.02), k.v(0.84), 0.2, (v, j) => along(k.u(-0.24), k.u(0.62), 0.27, (u, i) => {
    if (hash01(i + k.seed, j, 5280) < 0.2) return;
    box(k, [u - 0.05, v - 0.024, u + 0.03, v + 0.024], Y0 + 0.018, 0.05, vc[(i + j) % 4], '#efe2c4');
    detail(f, () => { for (const x of [-0.034, 0.016]) for (const s of [-1, 1]) f.hcylV(f.b.s, v + s * 0.026 - 0.003, v + s * 0.026 + 0.003, u + x, Y0 + 0.017, 0.0165, k.c('#4a3524'), 10); });
    horse(k, u + 0.075, v, 1, ['#6b4630', '#b58a5a', '#3f3029'][(i + j) % 3]);
  }));
  heap(k, k.u(0.76), k.v(0.84), 0.06, 0.07, '#dcb65a');
  lamps(k, 0, -0.4, 0.6, 0.45);
}

/** Streamlined motor-carrier terminal: curved prow with a finned pylon and lorries fanned round the apron. */
function buildDecoCarrierTerminal(lot: Lot): void {
  keepColours(raiseDecoCarrierTerminal)(lot);
}
function raiseDecoCarrierTerminal(lot: Lot): void {
  const k = mk(lot, 5281), f = k.f, cr = '#f3e6c8', rd = '#c5402f';
  ground(k, '#86847e');
  const cv = k.v(-0.3), R1 = Math.min(k.u(0.62), k.v(0.62)), n = 16, H = k.h(0.2);
  // half drum prow
  const half = (r: number, e = 0): Pt2[] => { const p: Pt2[] = []; for (let i = 0; i <= n; i++) { const t = Math.PI * (i / n); p.push([-Math.cos(t) * r, cv + Math.sin(t) * r - (i % n ? 0 : e)]); } return p; };
  prism(k, half(R1), Y0, H, cr, '#b8b3a5');
  for (const [q, h, c] of [[0.1, 0.012, rd], [0.86, 0.02, rd], [1.0, 0.016, cr]] as [number, number, string][]) prism(k, half(R1 + (q > 0.9 ? 0.05 : 0.007), q > 0.9 ? 0.008 : 0.004), Y0 + H * q, h, c, q > 0.9 ? '#e6d9b8' : c);
  const R2 = R1 * 0.6;
  prism(k, half(R2, 0.002), Y0 + H + 0.012, k.h(0.13), cr, '#c5402f');
  prism(k, half(R2 + 0.03, 0.004), Y0 + H + 0.012 + k.h(0.13), 0.014, rd, '#e6d9b8');
  // bays round the curve and a ribbon window upstairs
  const m = Math.max(5, Math.round((Math.PI * R1) / 0.17));
  for (let i = 0; i < m; i++) {
    const t = Math.PI * ((i + 0.5) / m), nu = -Math.cos(t), nv = Math.sin(t), p = R1 * Math.cos(Math.PI / n / 2) - 0.0005;
    f.face(f.b.s, nu * p, cv + nv * p, nu, nv, -0.045, 0.045, Y0 + 0.022, Y0 + H * 0.72, k.c('#35545a'), 0, 0.009);
    if (k.on) f.face(f.b.e, nu * p, cv + nv * p, nu, nv, -0.036, 0.036, Y0 + H * 0.42, Y0 + H * 0.66, rgb('#ffcf8a'), 2.6, 0.0125);
    if (!k.dead && hash01(i + k.seed, 2, 5281) > 0.22) {
      const cs = ['#c5402f', '#2f6a8a', '#e0a83a', '#3f7a5a'][i % 4], w = 0.026, q = (d: number, s: number): Pt2 => [nu * (R1 + d) - nv * s, cv + nv * (R1 + d) + nu * s];
      prism(k, [q(0.145, -w), q(0.145, w), q(0.03, w), q(0.03, -w)].reverse() as Pt2[], Y0 + 0.014, 0.054, cs, '#efe6d0');
      prism(k, [q(0.185, -w * 0.9), q(0.185, w * 0.9), q(0.15, w * 0.9), q(0.15, -w * 0.9)].reverse() as Pt2[], Y0 + 0.008, 0.042, '#efe6d0', cs);
    }
  }
  const wn = 12;
  for (let i = 1; i < wn - 1; i++) { const t = Math.PI * ((i + 0.5) / wn), p = R2 * Math.cos(Math.PI / n / 2); f.face(f.b.g, -Math.cos(t) * p, cv + Math.sin(t) * p, -Math.cos(t), Math.sin(t), -R2 * 0.115, R2 * 0.115, Y0 + H + 0.05, Y0 + H + 0.012 + k.h(0.1), k.c('#6fa3b8'), k.on && hash01(i, k.seed, 5281) < 0.8 ? 0.19 : 0, 0.008); }
  // long sorting shed behind with rounded roofs
  const b: R = [k.u(-0.94), k.v(-0.94), k.u(0.94), cv + 0.012], y = block(k, b, Y0, k.h(0.22), cr, { floors: 1, bw: 0.18, wf: 0.8, hf: 0.3, sides: [0, 1, 2, 3], bands: true, trim: rd, plinth: rd, top: '#a5a193' });
  along(b[0] + 0.01, b[2] - 0.01, 0.42, (u, _i, c) => { const w = (b[2] - b[0]) / c / 2 - 0.012; vault(k, [u - w, b[1] + 0.02, u + w, b[3] - 0.06], y + 0.0005, w * 0.42, '#6f9a96', cr, false, rd); });
  // pylon: three fins and a globe
  for (const [i, h] of [[-1, 0.74], [0, 0.86], [1, 0.74]]) box(k, [i * 0.036 - 0.01, cv + R2 * 0.32, i * 0.036 + 0.01, cv + R2 + (i ? 0.045 : 0.05)], Y0 + H * 0.5, k.h(h) - H * 0.5, i ? rd : cr);
  for (const q of [0.52, 0.6, 0.68]) box(k, [-0.056, cv + R2 * 0.4, 0.056, cv + R2 + 0.036], Y0 + k.h(q), 0.012, '#d9b04a');
  f.cyl(f.b.s, 0, Y0 + k.h(0.86), cv + R2 * 0.7, 0.012, 0.02, k.c('#d9b04a'), 8);
  f.dome(f.b.s, 0, Y0 + k.h(0.86) + 0.045, cv + R2 * 0.7, 0.032, k.c('#2f6a8a'), 12, 3, 1);
  glow(k, 0, Y0 + k.h(0.86) + 0.077, cv + R2 * 0.7, 0.014, 0.014, 0.014, '#ff6a4a', 3);
  // pumps, corner lawns
  for (const s of [-1, 1]) { hedge(k, s > 0 ? k.r(0.7, 0.78, 0.96, 0.96) : k.r(-0.96, 0.78, -0.7, 0.96), '#74a052', 0.012); tree(k, s * k.u(0.83), k.v(0.87), 0.55); for (const z of [0.2, 0.36]) box(k, [s * k.u(0.88) - 0.014, k.v(z) - 0.01, s * k.u(0.88) + 0.014, k.v(z) + 0.01], Y0, 0.05, rd, cr); }
  lamps(k, 0, -0.6, 0.6, 0.45);
}

/** Multi-storey freight hub: lorries drive up twin spiral drums to every deck. */
function buildSpiralRampHub(lot: Lot): void {
  const k = mk(lot, 5282), f = k.f;
  ground(k, '#8a8d8c');
  zone(k, k.r(-0.98, 0.7, 0.98, 0.98), '#74a052');
  const r = k.r(-0.92, -0.92, 0.44, 0.16), n = 4, fh = k.h(0.125), pal = ['#e8743b', '#f2b33d', '#2f8f8a', '#3f6fb0'];
  const core = inset(r, 0.085);
  for (let i = 0; i < n; i++) {
    const y = Y0 + i * fh;
    box(k, core, y, fh - 0.002, '#c9cdc9');
    if (i) box(k, r, y - 0.016, 0.016, '#e4e4da', '#9a9d9a');
    for (const side of [0, 1] as Side[]) {
      const [w, a0, a1] = edge(core, side);
      along(a0 + 0.01, a1 - 0.01, 0.12, (a, j) => { fc(k, 's', side, w, a - 0.04, a + 0.04, y + 0.004, y + fh * 0.66, k.c(pal[i]), 0.004); if ((j + i) % 2 === 0 && k.on) fc(k, 'e', side, w, a - 0.03, a + 0.03, y + fh * 0.3, y + fh * 0.58, rgb('#fff0c8'), 0.008, 2.5); });
      const [rw, b0, b1] = edge(r, side), lo = rw - 0.01;
      if (i) box(k, side & 1 ? [lo, b0, rw, b1 - 0.0101] : [b0, lo, b1, rw], y, 0.026, pal[i], '#efe9da');
      along(b0 + 0.02, b1 - 0.02, 0.24, (a) => post(k, side & 1 ? rw - 0.022 : a, side & 1 ? a : rw - 0.022, y, fh - 0.016, 0.014, '#b5b8b2'));
    }
    if (i && !k.dead) detail(f, () => { const v = (core[3] + r[3]) / 2 + 0.004; along(core[0], core[2], 0.2, (u, j) => { if (hash01(j + i * 5, k.seed, 5282) > 0.4) lorry(f, u, v, y + 0.0005, true, k.c(pal[(i + j) % 4]), k.c('#efe9da')); }); });
  }
  const ty = Y0 + n * fh;
  box(k, r, ty - 0.016, 0.016, '#e4e4da', '#8f9a92');
  solar(k, inset(r, 0.06), ty + 0.0005);
  // spiral drums
  const R0 = Math.min(k.u(0.25), k.v(0.27)), hx = (cu: number, cv: number, dir: 1 | -1, c: string): void => {
    const sg = 14, tot = Math.round(sg * (n - 0.5)), P = (i: number, q: number, dy = 0): V3 => { const t = dir * (i / sg) * Math.PI * 2 + Math.PI; return [cu + Math.cos(t) * R0 * q, Y0 + 0.018 + ((n - 0.1) * fh * i) / tot + dy, cv + Math.sin(t) * R0 * q]; };
    f.cyl(f.b.s, cu, Y0, cv, R0 * 0.34, ty - Y0 + k.h(0.07), k.c('#d5d8d2'), 14, R0 * 0.34, k.c(c));
    drumWins(k, cu, cv, R0 * 0.34, 14, ty - 0.004, k.h(0.065), 1, 0.8, 0.6);
    for (let i = 0; i < tot; i++) {
      const o0 = P(i, 1), o1 = P(i + 1, 1), n0 = P(i, 0.35), n1 = P(i + 1, 0.35), road = shade(k.c('#8b8e8c'), 0.96 + 0.06 * (i % 2)), lift = (p: V3, d: number): V3 => [p[0], p[1] + d, p[2]];
      if (dir > 0) { f.quad(f.b.s, o1, o0, n0, n1, road); f.quad(f.b.s, lift(o1, -0.016), lift(o0, -0.016), lift(o0, 0.024), lift(o1, 0.024), k.c(c)); f.quad(f.b.s, lift(o0, 0.0), lift(o1, 0.0), lift(o1, 0.024), lift(o0, 0.024), k.c('#e4e4da')); f.quad(f.b.s, lift(o0, -0.016), lift(o1, -0.016), lift(n1, -0.016), lift(n0, -0.016), shade(road, 0.7)); }
      else { f.quad(f.b.s, o0, o1, n1, n0, road); f.quad(f.b.s, lift(o0, -0.016), lift(o1, -0.016), lift(o1, 0.024), lift(o0, 0.024), k.c(c)); f.quad(f.b.s, lift(o1, 0.0), lift(o0, 0.0), lift(o0, 0.024), lift(o1, 0.024), k.c('#e4e4da')); f.quad(f.b.s, lift(o1, -0.016), lift(o0, -0.016), lift(n0, -0.016), lift(n1, -0.016), shade(road, 0.7)); }
    }
  };
  hx(k.u(0.71), k.v(-0.62), 1, '#e8743b');
  hx(k.u(0.71), k.v(-0.02), -1, '#2f8f8a');
  lorries(k, k.u(-0.9), k.u(0.4), k.v(0.38), 0.14);
  for (const s of [0.3, 0.6]) zone(k, k.r(-0.94, s - 0.006, 0.94, s + 0.006), '#efe9da', 2);
  hedge(k, k.r(-0.94, 0.72, 0.94, 0.76));
  trees(k, 0, 0.08, -0.95, 0.95, 0.24, 0.48);
  lamps(k, 0, -0.8, 0.8, 0.5);
}

/** Parcel sorting centre in the shape of a star: a glazed hub with loading arms on every side. */
function buildStarSortingCentre(lot: Lot): void {
  const k = mk(lot, 5283), f = k.f;
  ground(k, '#85888a');
  const n = 6, H = k.h(0.16), L = Math.min(k.u(0.94), k.v(0.94)), pal = ['#e8743b', '#f2b33d', '#5aa85a', '#2f8fa0', '#3f6fb0', '#b5508a'], hr = L * 0.33;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), w = L * 0.105, r1 = L * 0.97, q = (d: number, o: number): Pt2 => [c * d - s * o, s * d + c * o];
    const ring = (a: number, b: number, o: number): Pt2[] => [q(b, o), q(b, -o), q(a, -o), q(a, o)];
    // arm, coloured band, pitched rooflight
    prism(k, ring(hr * 0.7, r1, w), Y0, H, '#e6e2d6', '#a5aaa6');
    prism(k, ring(hr * 0.8, r1 + 0.006, w + 0.006), Y0 + H - 0.026, 0.03, pal[i], pal[i]);
    prism(k, ring(hr * 0.9, r1 - 0.02, w * 0.52), Y0 + H + 0.003, 0.026, '#8fb8c4', '#b9d6dc', ring(hr * 0.9, r1 - 0.03, w * 0.16), 'g');
    // docks down both flanks with vans nosed in
    for (const o of [-1, 1]) {
      const nu = -s * o, nv = c * o;
      along(hr * 1.24, r1 - 0.03, 0.1, (d, j) => {
        const p = q(d, w * o);
        f.face(f.b.s, p[0], p[1], nu, nv, -0.032, 0.032, Y0 + 0.012, Y0 + H * 0.62, k.c('#3a4a54'), 0, 0.004);
        if (j % 2 === 0 && k.on) f.face(f.b.e, p[0], p[1], nu, nv, -0.026, 0.026, Y0 + H * 0.64, Y0 + H * 0.7, rgb('#fff0c8'), 2.6, 0.006);
        const van = q(d, (w + 0.05) * o);
        if (k.dead || hash01(i * 5 + j, k.seed + o, 5283) < 0.4 || Math.hypot(van[0], van[1]) < Math.max(hr * 1.62, 0.29)) return;
        const vr = (h0: number, h1: number, x: number): Pt2[] => { const e = [q(d + x, (w + h1) * o), q(d - x, (w + h1) * o), q(d - x, (w + h0) * o), q(d + x, (w + h0) * o)]; return o > 0 ? e.reverse() : e; };
        prism(k, vr(0.012, 0.062, 0.02), Y0 + 0.006, 0.04, '#efece2', '#f7f5ee');
        prism(k, vr(0.064, 0.084, 0.018), Y0 + 0.006, 0.026, pal[i], pal[i]);
      });
    }
    // end wall window and number-free colour panel
    f.face(f.b.g, c * r1 * 0.9999, s * r1 * 0.9999, c, s, -w * 0.7, w * 0.7, Y0 + H * 0.2, Y0 + H * 0.68, k.c('#6fa3b8'), k.on ? 0.18 : 0, 0.004);
  }
  // hub: glazed drum, saucer roof, control cabin
  const sg = 18, h2 = k.h(0.26);
  f.cyl(f.b.s, 0, Y0, 0, hr, h2, k.c('#e6e2d6'), sg);
  drumWins(k, 0, 0, hr, sg, Y0 + H + 0.034, h2 - H - 0.04, 1, 0.86, 0.8, '#6fa3b8');
  lathe(k, 0, 0, Y0 + h2, [[hr * 1.02, 0.02], [hr * 1.2, 0.012], [hr * 1.2, 0.045 * k.k], [hr * 0.42, 0]], '#f3f0e6', sg);
  const cy = Y0 + h2 + 0.032 + 0.045 * k.k;
  f.cyl(f.b.s, 0, cy - 0.004, 0, hr * 0.36, k.h(0.12), k.c('#3f6fb0'), 12);
  drumWins(k, 0, 0, hr * 0.36, 12, cy + 0.01, k.h(0.1), 1, 0.86, 0.6);
  f.cyl(f.b.s, 0, cy + k.h(0.12) - 0.004, 0, hr * 0.44, 0.014, k.c('#f3f0e6'), 12);
  strut(k, [0, cy + k.h(0.12), 0], [0, cy + k.h(0.3), 0], 0.006, '#c9cfd2');
  glow(k, 0, cy + k.h(0.3), 0, 0.014, 0.014, 0.014, '#ff5a45', 3);
  // planted corners
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const u = a * k.u(0.88), v = b * k.v(0.88); box(k, [u - 0.045, v - 0.045, u + 0.045, v + 0.045], Y0, 0.012, '#c4c0b0', '#74a052'); f.tree(u, v, 0.55, hash01(a + 2, b + 2, 5283), false, Y0 + 0.012); }
  lamps(k, 0, -0.4, 0.4, 0.4);
}

/** Robotic parcel tower: a round rack of coloured bins behind glass, fed by a spiral belt from a low hall. */
function buildRobotParcelTower(lot: Lot): void {
  keepColours(raiseRobotParcelTower)(lot);
}
function raiseRobotParcelTower(lot: Lot): void {
  const k = mk(lot, 5284), f = k.f;
  ground(k, '#a5aaa8');
  zone(k, k.r(-0.98, 0.5, 0.98, 0.98), '#74a052');
  const u = k.u(-0.36), v = k.v(-0.34), r = Math.min(k.u(0.44), k.v(0.44)), sg = 20, fl = 9, H = k.h(0.86), fh = H / fl, y0 = Y0 + 0.05;
  const pal = ['#e8743b', '#f2b33d', '#5aa85a', '#2f8fa0', '#d95a7a', '#efe9da'];
  f.cyl(f.b.s, u, Y0, v, r * 1.04, 0.05, k.c('#4a5a66'), sg);
  f.cyl(f.b.s, u, y0, v, r * 0.9, H, k.c('#39454e'), sg);
  // bins: one coloured face per cell, a slot left dark where a parcel is out
  const ap = r * 0.9 * Math.cos(Math.PI / sg), hw = r * 0.9 * Math.sin(Math.PI / sg) * 0.86;
  for (let j = 0; j < fl; j++) for (let i = 0; i < sg; i++) {
    const h = hash01(i + k.seed, j * 7, 5284), t = ((i + 0.5) / sg) * Math.PI * 2, nu = Math.cos(t), nv = Math.sin(t);
    if (h < 0.14) continue;
    const lit = k.on && h > 0.8;
    f.face(lit ? f.b.g : f.b.s, u + nu * ap, v + nv * ap, nu, nv, -hw, hw, y0 + j * fh + fh * 0.16, y0 + (j + 1) * fh - fh * 0.12, k.c(pal[Math.floor(h * 37) % 6]), lit ? 0.2 : 0, 0.005);
  }
  // slim outer ribs, hoops and the climbing belt
  for (let i = 0; i < sg; i += 2) { const t = (i / sg) * Math.PI * 2; f.box(f.b.s, u + Math.cos(t) * r * 0.98, y0, v + Math.sin(t) * r * 0.98, 0.011, H, 0.011, k.c('#f4f2ea')); }
  const N = 48, turns = 2.5, P = (i: number): V3 => { const t = (i / N) * turns * Math.PI * 2 + 0.6; return [u + Math.cos(t) * r * 1.06, y0 + 0.02 + ((H - 0.05) * i) / N, v + Math.sin(t) * r * 1.06]; };
  for (let i = 0; i < N; i++) { strut(k, P(i), P(i + 1), 0.011, '#f2b33d', true); if (i % 4 === 2) { const p = P(i); detail(f, () => f.box(f.b.s, p[0], p[1] + 0.011, p[2], 0.024, 0.02, 0.024, k.c(pal[(i >> 2) % 5]))); } }
  const ty = y0 + H;
  f.cyl(f.b.s, u, ty, v, r * 1.12, 0.022, k.c('#f4f2ea'), sg);
  f.cyl(f.b.s, u, ty + 0.022, v, r * 0.66, k.h(0.07), k.c('#4a5a66'), 14);
  drumWins(k, u, v, r * 0.66, 14, ty + 0.03, k.h(0.056), 1, 0.86, 0.7);
  f.cyl(f.b.s, u, ty + 0.022 + k.h(0.07), v, r * 0.76, 0.014, k.c('#e8743b'), 14);
  glow(k, u, ty + 0.036 + k.h(0.07), v, 0.016, 0.016, 0.016, '#ff5a45', 3);
  // low sorting hall with a planted roof, robot carts on marked lanes
  const h = k.r(0.18, -0.92, 0.94, 0.12), hy = block(k, h, Y0, k.h(0.17), '#f4f2ea', { floors: 1, bw: 0.16, wf: 0.86, hf: 0.56, hex: '#6fa3b8', top: '#74a052', par: 0.014, trim: '#e8743b' });
  along(h[1] + 0.08, h[3] - 0.05, 0.2, (z) => box(k, [h[0] + 0.05, z - 0.03, h[2] - 0.05, z + 0.03], hy, 0.02, '#c9cdc9', '#8fb8c4'));
  const lv = k.v(0.3);
  for (const s of [-0.09, 0, 0.09]) zone(k, [k.u(-0.94), lv + s - 0.003, k.u(0.94), lv + s + 0.003], '#efe9da', 1);
  if (!k.dead) along(k.u(-0.9), k.u(0.9), 0.11, (x, i) => { const s = i % 2 ? 0.045 : -0.045; box(k, [x - 0.02, lv + s - 0.014, x + 0.02, lv + s + 0.014], Y0 + 0.005, 0.014, '#4a5a66'); if (hash01(i, k.seed, 5284) > 0.3) box(k, [x - 0.014, lv + s - 0.011, x + 0.014, lv + s + 0.011], Y0 + 0.019, 0.02, pal[i % 5]); });
  cars(k, k.u(-0.9), k.u(0.9), k.v(0.62), 0.07);
  hedge(k, k.r(-0.94, 0.74, 0.94, 0.78));
  trees(k, 0, 0.08, -0.95, 0.95, 0.22, 0.5);
  lamps(k, 0, -0.8, 0.8, 0.5);
}

/* ============================================================================================ */
/* Workshops                                                                                    */
/* ============================================================================================ */

/** Boat slip: a planked hull with bare ribs forward stands on a cradle under sheer-legs, slipway running into the water. */
function buildBoatSlip(lot: Lot): void {
  const k = mk(lot, 5285), f = k.f;
  ground(k, '#b09a74');
  const w = k.r(-0.98, 0.56, 0.98, 0.98);
  water(k, w, '#8a7a60', '#3f8a9f');
  // slip rails down the bank
  const hu = k.u(-0.24), L = (k.v(0.5) - k.v(-0.72)) / 2, vm = (k.v(0.5) + k.v(-0.72)) / 2, B = Math.min(0.17 * k.k, k.u(0.4)), D = B * 0.95, by = Y0 + 0.045;
  for (const s of [-1, 1]) strut(k, [hu + s * B * 0.42, Y0 + 0.024, vm - L], [hu + s * B * 0.42, Y0 + 0.018, k.v(0.88)], 0.009, '#6b4a30', true);
  along(vm - L * 0.86, vm + L * 0.86, 0.13, (v) => { box(k, [hu - B * 0.66, v - 0.01, hu + B * 0.66, v + 0.01], Y0 + 0.01, 0.026, '#7a5a3c'); for (const s of [-1, 1]) strut(k, [hu + s * B * 1.0, Y0 + 0.005, v], [hu + s * B * 0.7, by + D * 0.42, v], 0.006, '#8a6240', true); });
  // hull stations: v along, half beam and depth; planked aft, open frames forward
  const M = 12, S = (i: number): [number, number, number] => { const t = i / M, q = Math.pow(Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.84)), 0.62); return [vm - L + t * 2 * L, B * (i === M ? 0.03 : q), by + D + D * 0.34 * Math.pow(Math.abs(t - 0.42) / 0.58, 2)]; };
  const pt = (i: number, s: number, j: number): V3 => { const [v, b, top] = S(i), q = j / 3; return [hu + s * b * Math.sin((q * Math.PI) / 2 * 0.94 + 0.06), by + (top - by) * (1 - Math.cos((q * Math.PI) / 2)), v]; };
  for (let i = 0; i < M; i++) for (const s of [-1, 1]) for (let j = 0; j < 3; j++) {
    if (i > 7 && j > 0) continue;
    const a = pt(i, s, j), b = pt(i + 1, s, j), c = pt(i + 1, s, j + 1), d = pt(i, s, j + 1), col = shade(k.c(j === 2 ? '#e0583a' : '#e6b06c'), 0.96 + 0.09 * ((i + j) % 2));
    if (s > 0) { f.quad(f.b.s, b, a, d, c, col); f.quad(f.b.s, a, b, c, d, shade(col, 0.8)); } else { f.quad(f.b.s, a, b, c, d, col); f.quad(f.b.s, b, a, d, c, shade(col, 0.8)); }
  }
  for (let i = 7; i <= M; i++) for (const s of [-1, 1]) for (let j = 0; j < 3; j++) strut(k, pt(i, s, j), pt(i, s, j + 1), 0.0062, '#e0b87c', true);
  for (const s of [-1, 1]) for (let i = 7; i < M; i++) strut(k, pt(i, s, 3), pt(i + 1, s, 3), 0.006, '#a5733c', true);
  strut(k, [hu, by, vm - L], [hu, by, vm + L], 0.012, '#7a5230', true);
  const tr = [pt(0, 1, 1), pt(0, 1, 3), pt(0, -1, 3), pt(0, -1, 1)] as [V3, V3, V3, V3];
  f.quad(f.b.s, tr[0], tr[3], tr[2], tr[1], k.c('#a5733c'));
  // deck planks aft
  box(k, [hu - B * 0.6, vm - L * 0.8, hu + B * 0.6, vm + L * 0.1], by + D * 0.8, 0.008, '#d9ae72');
  // sheer-legs with a slung timber
  const sv = vm - L * 0.1, sh = k.h(0.52);
  for (const s of [-1, 1]) strut(k, [hu + s * B * 1.35, Y0, sv], [hu, Y0 + sh, sv + 0.03], 0.01, '#7a5a3c', true);
  strut(k, [hu, Y0 + sh, sv + 0.03], [hu, Y0 + sh * 0.68, sv + 0.03], 0.0028, '#3f3a34', true);
  strut(k, [hu, Y0 + sh * 0.67, sv - 0.07], [hu, Y0 + sh * 0.67, sv + 0.13], 0.01, '#c98f52', true);
  // sail loft with outside stair, steam-box and stores
  const h = k.r(0.32, -0.92, 0.94, -0.12), y = block(k, h, Y0, k.h(0.24), '#3f6f8a', { floors: 2, bw: 0.14, wf: 0.6, hf: 0.5, bars: 2, frame: '#f0ead8' });
  gable(k, h, y, k.h(0.16), '#8a4a34', '#3f6f8a', false, 0.026);
  door(k, 0, h[3], k.u(0.63), 0.12, Y0, 0.095, '#f0ead8');
  hoist(k, 0, h[3], k.u(0.63), y + k.h(0.05), '#e6dcc0', 0.07);
  if (hu - B * 1.4 > k.u(-0.94) + 0.08) along(k.v(-0.86), k.v(0.4), 0.17, (v, i) => stackOf(k, [k.u(-0.94), v - 0.06, k.u(-0.94) + 0.065, v + 0.06], 0.034 + (i % 3) * 0.016, i % 2 ? '#c99a5c' : '#a57b4c', false));
  box(k, k.r(0.34, 0.06, 0.62, 0.16), Y0 + 0.03, 0.03, '#8a6240');
  box(k, k.r(0.64, 0.02, 0.76, 0.2), Y0, 0.075, '#8f5a40', '#4a4038');
  glow(k, k.u(0.7), Y0 + 0.014, k.v(0.2) + 0.004, 0.026, 0.024, 0.006, '#ff9440');
  goods(k, k.r(0.34, 0.28, 0.94, 0.5), 'barrels', 0.12, '#93683f');
  // jetty and finished dinghies
  box(k, [k.u(0.4), k.v(0.5), k.u(0.52), k.v(0.96)], Y0 + 0.02, 0.012, '#a5855f');
  along(k.u(0.6), k.u(0.94), 0.17, (u, i) => boat(k, u, k.v(0.77), Y0 + 0.006, 0.13, 0.055, false, ['#e0b03a', '#c0452f', '#3f8a7a'][i % 3], false));
  lamps(k, 1, -0.6, 0.4, 0.5);
}

/** Smithy and wheelwright's yard: forge glow under a stone hood, tyring platform, wheels leaning everywhere. */
function buildWheelwrightSmithy(lot: Lot): void {
  const k = mk(lot, 5286), f = k.f;
  ground(k, '#a08a66');
  zone(k, k.r(-0.98, -0.98, 0.98, -0.8), '#74a052');
  zone(k, k.r(0.56, -0.98, 0.98, 0.98), '#74a052', 2);
  // smithy: open front between stone piers, tall forge stack
  const a = k.r(-0.94, -0.8, -0.1, -0.08), H = k.h(0.17), t = 0.03;
  box(k, [a[0], a[1], a[2], a[1] + t], Y0, H, '#a8977a');
  box(k, [a[0], a[1] + t, a[0] + t, a[3]], Y0, H, '#a8977a');
  box(k, [a[2] - t, a[1] + t, a[2], a[3]], Y0, H, '#a8977a');
  along(a[0] + 0.02, a[2] - 0.02, (a[2] - a[0]) / 3, (u) => post(k, u, a[3] - 0.014, Y0, H, 0.022, '#6b4a30'));
  gable(k, a, Y0 + H, k.h(0.17), '#c79a4f', '#a8977a', true, 0.045);
  const fu = k.u(-0.5);
  box(k, [fu - 0.06, a[3] - 0.12, fu + 0.06, a[3] - 0.03], Y0, 0.045, '#7f7464', '#4a4038');
  glow(k, fu, Y0 + 0.045, a[3] - 0.07, 0.06, 0.012, 0.05, '#ff8a33', 3);
  squareChimney(k, k.u(-0.52), k.v(-0.5), Y0, k.h(0.58), 0.04, '#9a8a6c', '#c9b890');
  // two-storey wheel shop
  const b = k.r(0.06, -0.82, 0.76, -0.16), y = block(k, b, Y0, k.h(0.27), '#8f3f30', { floors: 2, bw: 0.13, wf: 0.62, hf: 0.5, bars: 2, frame: '#efe2c4', plinth: '#8d806a' });
  gable(k, b, y, k.h(0.17), '#7a6a58', '#8f3f30', true, 0.024);
  door(k, 0, b[3], k.u(0.26), 0.11, Y0, 0.1, '#3f5a4a');
  // giant sign wheel on the gable end, real wheels leaning on the front
  wheel(k, b[2] + 0.012, (b[1] + b[3]) / 2, y - 0.02, k.h(0.085), 'u', 0.016, '#d9a33a');
  const wr = 0.034;
  along(k.u(0.42), k.u(0.74), 0.085, (u) => wheel(k, u, b[3] + 0.022, Y0 + wr + 0.006, wr, 'v', 0.008, '#8a5a35'));
  // tyring platform: iron plate, ring of fire, wheel being shod
  const tu = k.u(-0.52), tv = k.v(0.36), tr = 0.085 * k.k;
  f.cyl(f.b.s, tu, Y0, tv, tr * 1.1, 0.014, k.c('#8d8474'), 18);
  f.cyl(f.b.s, tu, Y0 + 0.0145, tv, tr * 0.8, 0.006, k.c('#4a4c50'), 18);
  for (let i = 0; i < 10; i++) { const q = (i / 10) * Math.PI * 2; glow(k, tu + Math.cos(q) * tr * 0.95, Y0 + 0.014, tv + Math.sin(q) * tr * 0.95, 0.016, 0.012, 0.016, i % 2 ? '#ff7a2a' : '#ffb04a', 2.8); }
  for (let i = 0; i < 12; i++) { const p = (j: number): V3 => { const q = (j / 12) * Math.PI * 2; return [tu + Math.cos(q) * tr * 0.62, Y0 + 0.03, tv + Math.sin(q) * tr * 0.62]; }; strut(k, p(i), p(i + 1), 0.006, '#3f444a', true); if (i % 2 === 0) detail(f, () => strut(k, [tu, Y0 + 0.03, tv], p(i), 0.004, '#a5733c', true)); }
  // farm waggons for repair, elm planks, hub blocks
  along(k.u(0.0), k.u(0.9), 0.36, (u, i) => {
    const v = k.v(0.44), c = i % 2 ? '#2f6a8a' : '#c0452f';
    box(k, [u - 0.08, v - 0.034, u + 0.08, v + 0.034], Y0 + 0.036, 0.03, c, '#7a5a3c');
    for (const x of [-0.052, 0.052]) for (const s of [-1, 1]) wheel(k, u + x, v + s * 0.042, Y0 + 0.032, 0.026, 'v', 0.006, '#d9a33a');
  });
  along(k.u(-0.9), k.u(0.3), 0.2, (u, i) => stackOf(k, [u - 0.075, k.v(0.78), u + 0.075, k.v(0.78) + 0.05], 0.03 + (i % 3) * 0.014, i % 2 ? '#c99a5c' : '#a57b4c', true));
  horse(k, k.u(-0.06), k.v(0.12), -1, '#6b4630');
  tree(k, k.u(0.88), k.v(-0.6), 0.75);
  tree(k, k.u(0.84), k.v(0.84), 0.65);
  trees(k, 2, 0.03, -0.9, 0.5, 0.3, 0.4);
  lamps(k, 0, -0.4, 0.5, 0.6);
}

/** Dutch wind sawmill: thatched octagonal smock mill on a stage, rising out of a long tarred saw shed by a log canal. */
function buildWindSawmill(lot: Lot): void {
  const k = mk(lot, 5287), f = k.f;
  ground(k, '#83a657');
  const w = k.r(-0.98, 0.48, 0.98, 0.9);
  water(k, w, '#7a6a4e', '#4a8a9a');
  zone(k, k.r(-0.98, -0.02, 0.98, 0.46), '#b09a74');
  const s = k.r(-0.92, -0.72, 0.92, -0.14), H = k.h(0.16), y = block(k, s, Y0, H, '#3f5a48', { floors: 1, bw: 0.17, wf: 0.5, hf: 0.46, frame: '#f0ead8', bars: 2, plinth: '#8a5a40' });
  gable(k, s, y, k.h(0.13), '#b5563a', '#3f5a48', true, 0.024);
  // mill: brick-red base above the ridge, stage, thatched smock, boat cap
  const u = k.u(-0.08), v = (s[1] + s[3]) / 2, r = Math.min(0.175, k.u(0.38)) * Math.sqrt(k.k), y1 = Y0 + k.h(0.27), y2 = y1 + k.h(0.36), oct = (q: number): Pt2[] => regularRing(8, q, q, Math.PI / 8, u, v);
  prism(k, oct(r), Y0, y1 - Y0, '#3f5a48', '#3f5a48', oct(r * 0.96));
  prism(k, oct(r * 1.42), y1, 0.012, '#8a6240', '#b08a5a');
  for (const p of oct(r * 1.38)) { post(k, p[0], p[1], y1 + 0.012, 0.036, 0.008, '#f0ead8'); strut(k, [u + (p[0] - u) * 0.72, y1 - 0.07, v + (p[1] - v) * 0.72], [p[0], y1, p[1]], 0.006, '#8a6240', true); }
  const rg = oct(r * 1.38);
  for (let i = 0; i < 8; i++) strut(k, [rg[i][0], y1 + 0.046, rg[i][1]], [rg[(i + 1) % 8][0], y1 + 0.046, rg[(i + 1) % 8][1]], 0.0032, '#f0ead8', true);
  prism(k, oct(r * 0.93), y1 + 0.012, y2 - y1 - 0.012, '#a58a5a', '#a58a5a', oct(r * 0.58));
  prism(k, oct(r * 0.66), y2, 0.016, '#f0ead8');
  lathe(k, u, v, y2 + 0.016, [[r * 0.66, r * 0.22], [r * 0.62, r * 0.24], [r * 0.4, r * 0.18], [0.004, 0]], '#3f5a48', 10);
  // sails: four stocks, lattice and part-set cloth, facing the street
  const hy = y2 + r * 0.24, hv = v + r * 0.98, sl = Math.min(k.h(0.33), hy - y1 - 0.055), tilt = 0.42;
  strut(k, [u, hy - 0.01, v], [u, hy, hv + 0.012], 0.014, '#5a3f2a', true);
  for (let i = 0; i < 4; i++) {
    const t = tilt + (i * Math.PI) / 2, c = Math.cos(t), sn = Math.sin(t), P = (d: number, o: number, z = 0): V3 => [u + c * d - sn * o, hy + sn * d + c * o, hv + z];
    strut(k, P(0, 0), P(sl, 0), 0.0068, '#c0452f', true);
    const W = sl * 0.23;
    sheet(k, P(sl * 0.2, 0.004, -0.004), P(sl * 0.98, 0.004, -0.004), P(sl * 0.98, W, -0.004), P(sl * 0.2, W, -0.004), k.c('#f0e6cc'));
    for (const d of [0.2, 0.4, 0.6, 0.8, 0.98]) strut(k, P(sl * d, 0, 0.001), P(sl * d, W, 0.001), 0.003, '#7a5a3c', true);
    strut(k, P(sl * 0.2, W, 0.001), P(sl * 0.98, W, 0.001), 0.003, '#7a5a3c', true);
  }
  f.hcylV(f.b.s, hv + 0.004, hv + 0.022, u, hy, 0.015, k.c('#e0b03a'), 8);
  // log canal, slip crane, sawn stacks and the miller's house
  along(w[1] + 0.045, w[3] - 0.035, 0.042, (z, j) => along(w[0] + 0.03, w[2] - 0.03, 0.22, (x, i, n) => { if (hash01(i + k.seed, j * 3, 5287) > 0.42) { const l = ((w[2] - w[0]) / n) * 0.42; f.hcylU(f.b.s, x - l, x + l, z, Y0 + 0.015, 0.013, k.c(j % 2 ? '#8f6540' : '#a27648'), 6); } }));
  strut(k, [k.u(0.4), Y0 + 0.02, w[1] + 0.09], [k.u(0.4), Y0 + H * 0.6, s[3]], 0.02, '#8a6240', true);
  along(k.u(-0.92), k.u(0.24), 0.18, (x, i) => stackOf(k, [x - 0.068, k.v(0.12), x + 0.068, k.v(0.12) + 0.075], 0.04 + (i % 3) * 0.02, i % 2 ? '#dcb67c' : '#c99a5c', true));
  const h = k.r(0.58, 0.02, 0.9, 0.34);
  gable(k, h, block(k, h, Y0, k.h(0.12), '#3f7a5a', { floors: 1, bw: 0.11, frame: '#f0ead8', bars: 1 }), k.h(0.11), '#b5563a', '#3f7a5a', false);
  trees(k, 2, 0.06, -0.95, 0.95, 0.3, 0.46);
  lamps(k, 0, -0.8, 0.8, 0.7);
}

/** Craft mews: two rows of little workshops face a cobbled lane, each with its own door colour and outside stair. */
function buildCraftMews(lot: Lot): void {
  const k = mk(lot, 5288), f = k.f;
  ground(k, '#9a8f80');
  const lane = k.r(-0.4, -0.7, 0.28, 0.98);
  zone(k, lane, '#b5a68e');
  detail(f, () => along(lane[1], lane[3], 0.05, (v) => zone(k, [lane[0], v - 0.0015, lane[2], v + 0.0015], '#93866f', 2)));
  const H = k.h(0.25), cs = ['#2f6a8a', '#c0452f', '#d9a33a', '#3f7a5a', '#7a4f8a', '#d9774a'], br = ['#b5694a', '#a5573c', '#c28a5a'];
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? k.u(-0.94) : lane[2], u1 = s < 0 ? lane[0] : k.u(0.94), fs: Side = s < 0 ? 1 : 3, fw = s < 0 ? u1 : u0;
    along(k.v(-0.7), k.v(0.86), 0.25, (v, i, n) => {
      const hw = (k.v(0.86) - k.v(-0.7)) / n / 2, r: R = [u0, v - hw + 0.001, u1, v + hw - 0.001], h = H + (i % 2) * 0.022, hex = br[(i + (s > 0 ? 1 : 0)) % 3], c = cs[(i * 2 + (s > 0 ? 1 : 0)) % 6];
      const y = box(k, r, Y0, h, hex);
      gable(k, r, y, hw * 1.15, i % 2 ? '#5f6c78' : '#8a5a48', hex, true, 0.006);
      // glazed studio slope and a stack on every other roof
      if (i % 2 === 0) { const e = (r[2] - r[0]) * 0.2; f.quad(f.b.g, [r[0] + e, y + hw * 0.26, r[3] - hw * 0.2], [r[2] - e, y + hw * 0.26, r[3] - hw * 0.2], [r[2] - e, y + hw * 1.0, r[3] - hw * 0.84], [r[0] + e, y + hw * 1.0, r[3] - hw * 0.84], k.c('#7fb0c4'), k.on ? 0.17 : 0); }
      else squareChimney(k, (u0 + u1) / 2, r[1] + 0.028, y - 0.01, hw * 1.15 + 0.06, 0.018, '#8a4f3a');
      arch(k, fs, fw, v - hw * 0.32, hw * 0.36, Y0, Y0 + h * 0.46, '#e5cf9c', 0.004);
      arch(k, fs, fw, v - hw * 0.32, hw * 0.29, Y0, Y0 + h * 0.42, c, 0.007);
      door(k, fs, fw, v + hw * 0.5, hw * 0.34, Y0, h * 0.36, c, true, 0.005);
      for (const q of [-0.45, 0.4]) pane(k, fs, fw, v + hw * q - hw * 0.24, v + hw * q + hw * 0.24, Y0 + h * 0.6, Y0 + h * 0.86, i * 3 + (q > 0 ? 1 : 0) + (s > 0 ? 40 : 0));
      // hanging board
      const bx = fw + (s < 0 ? 0.024 : -0.024);
      f.box(f.b.s, bx, Y0 + h * 0.49, v + hw * 0.12, 0.036, 0.03, 0.005, k.c(c));
      if (r[3] > k.v(0.84)) wins(k, r, [0], Y0 + 0.01, h - 0.01, 2, { bw: 0.13, wf: 0.52, hf: 0.5, frame: '#e5cf9c', bars: 2 });
      if (s > 0) wins(k, r, [1], Y0 + 0.01, h - 0.01, 2, { bw: 0.12, wf: 0.5, hf: 0.5, frame: '#e5cf9c', bars: 1 });
    });
  }
  // end hall closes the lane with an arched studio window
  const e = k.r(-0.94, -0.95, 0.94, -0.7), ey = block(k, e, Y0, k.h(0.36), '#b5694a', { floors: 3, bw: 0.13, wf: 0.56, hf: 0.54, sides: [1, 2, 3], frame: '#e5cf9c', corn: true, trim: '#e5cf9c' });
  gable(k, e, ey, k.h(0.09), '#5f6c78', '#b5694a', true, 0.016);
  const cu = (lane[0] + lane[2]) / 2, aw = (lane[2] - lane[0]) * 0.34;
  arch(k, 0, e[3], cu, aw * 1.14, Y0 + 0.02, Y0 + k.h(0.33), '#e5cf9c', 0.004);
  const [nu, nv] = SIDE_N[0];
  archFace(f, f.b.g, 0, e[3], nu, nv, cu, aw, Y0 + 0.03, Y0 + k.h(0.31), k.c('#7fb0c4'), k.on ? 0.19 : 0, 0.008, 6);
  for (const q of [-0.5, 0, 0.5]) wb(k, 0, e[3], cu + q * aw - 0.003, cu + q * aw + 0.003, Y0 + 0.03, Y0 + k.h(q ? 0.25 : 0.3), 0.013, '#e5cf9c');
  // festoon over the lane, tubs, bench work outside
  along(k.v(-0.5), k.v(0.8), 0.3, (v) => { const y = Y0 + H * 0.92; strut(k, [lane[0], y, v], [cu, y - 0.03, v], 0.0018, '#3f3a34'); strut(k, [cu, y - 0.03, v], [lane[2], y, v], 0.0018, '#3f3a34'); along(lane[0], lane[2], 0.05, (u) => { const q = 1 - Math.abs(u - cu) / (cu - lane[0]); glow(k, u, y - 0.03 * q - 0.012, v, 0.008, 0.009, 0.008, '#ffd48a', 2.7); }); });
  along(k.v(-0.5), k.v(0.8), 0.25, (v, i) => { const u = i % 2 ? lane[0] + 0.045 : lane[2] - 0.045; f.cyl(f.b.s, u, Y0, v, 0.017, 0.022, k.c('#a5653f'), 8, 0.021); f.cyl(f.b.s, u, Y0 + 0.022, v, 0.022, 0.036, k.c('#4f8f3f'), 7, 0.006); });
  goods(k, [cu - 0.07, k.v(-0.4), cu + 0.07, k.v(0.8)], 'crates', 0.22, '#c99a5c');
  lamps(k, 0, -0.9, 0.9, 0.9);
}

/** Fabrication lab under folded weathering-steel plates, creased like paper and split by glass. */
function buildFoldedSteelLab(lot: Lot): void {
  const k = mk(lot, 5289), f = k.f;
  ground(k, '#a39f92');
  zone(k, k.r(-0.98, 0.46, 0.98, 0.98), '#74a052');
  const u0 = k.u(-0.92), u1 = k.u(0.92), v0 = k.v(-0.9), v1 = k.v(0.2), n = Math.max(3, Math.round((u1 - u0) / 0.3)), st = (u1 - u0) / n, rust = ['#b5592f', '#9c4a28', '#c76a38', '#8a4226'];
  // zigzag ridge: tall and low points alternate front to back, so every plate twists
  const top = (i: number, b: number): number => Y0 + k.h((i + b) % 2 ? 0.5 : 0.2) - (i % 3) * k.h(0.035);
  const P = (i: number, b: number, y?: number): V3 => [u0 + i * st, y ?? top(i, b), b ? v0 : v1];
  for (let i = 0; i < n; i++) {
    const a = P(i, 0), b = P(i + 1, 0), c = P(i + 1, 1), d = P(i, 1), m: V3 = [u0 + (i + 0.5) * st, (a[1] + b[1] + c[1] + d[1]) / 4 + (i % 2 ? 0.05 : -0.02) * k.k, (v0 + v1) / 2];
    // four facets meeting at a crease point
    [[a, b], [b, c], [c, d], [d, a]].forEach(([p, q], j) => f.tri(f.b.s, p, q, m, k.c(rust[(i + j) % 4])));
    // front and back walls: steel shard over glass
    const g = k.c('#6fa3b8'), lo = Y0 + k.h(0.112), z = v1;
    f.quad(f.b.s, [a[0], lo, z], [b[0], lo, z], [b[0], b[1], z], [a[0], a[1], z], k.c(rust[(i + 1) % 4]));
    f.quad(f.b.g, [a[0] + 0.004, Y0, z - 0.012], [b[0] - 0.004, Y0, z - 0.012], [b[0] - 0.004, lo + 0.004, z - 0.012], [a[0] + 0.004, lo + 0.004, z - 0.012], g, k.on ? 0.79 + i * 0.007 : 0);
    f.quad(f.b.s, P(i + 1, 1, Y0), P(i, 1, Y0), d, c, k.c(rust[(i + 2) % 4]));
    post(k, a[0] + 0.0085, z - 0.0075, Y0, lo - Y0, 0.012, '#3f3a38');
    // tall glass blade in every steel front
    const hi = Math.max(a[1], b[1]), bu = a[1] > b[1] ? a[0] + st * 0.16 : b[0] - st * 0.16;
    fc(k, 'g', 0, z, bu - st * 0.075, bu + st * 0.075, lo + 0.02, lo + (hi - lo) * 0.7, dayGlassTint(k.c('#7fb8cc'), COOL_LIT, k.on, 0.15), 0.004, k.on ? 0.793 + i * 0.007 : 0);
    // light line in the fold between steel and glass
    if (k.on) k.f.rbox(f.b.e, a[0] + 0.02, z - 0.008, b[0] - 0.006, z + 0.004, lo - 0.009, 0.008, rgb('#ffd9a0'), { e: 2.7 });
  }
  for (const [i, s] of [[0, -1], [n, 1]]) {
    const a = P(i, 0), d = P(i, 1), x = a[0];
    if (s > 0) f.quad(f.b.s, [x, Y0, v1], [x, Y0, v0], d, a, k.c('#a5502c')); else f.quad(f.b.s, [x, Y0, v0], [x, Y0, v1], a, d, k.c('#a5502c'));
  }
  wins(k, [u0, v0 + 0.05, u1, v1 - 0.05], [1, 3], Y0 + 0.01, k.h(0.13), 1, { bw: 0.16, wf: 0.8, hf: 0.7, frame: '#3f3a38' });
  door(k, 0, v1, 0, 0.1, Y0, 0.085, '#e0a83a', true, 0.006);
  // robot arm testing outdoors on a round pad, and finished steel shards as yard sculpture
  const pu = k.u(-0.6), pv = k.v(0.42), or = '#f08a2a', q = k.k;
  f.cyl(f.b.s, pu, Y0, pv, 0.09 * q, 0.01, k.c('#d5d2c4'), 16);
  f.cyl(f.b.s, pu, Y0 + 0.01, pv, 0.034 * q, 0.03 * q, k.c('#3f444a'), 12);
  strut(k, [pu, Y0 + 0.035 * q, pv], [pu + 0.04 * q, Y0 + 0.14 * q, pv], 0.013 * q, or, true);
  strut(k, [pu + 0.04 * q, Y0 + 0.14 * q, pv], [pu + 0.13 * q, Y0 + 0.11 * q, pv + 0.02 * q], 0.01 * q, or, true);
  strut(k, [pu + 0.13 * q, Y0 + 0.11 * q, pv + 0.02 * q], [pu + 0.135 * q, Y0 + 0.055 * q, pv + 0.02 * q], 0.006 * q, '#3f444a', true);
  glow(k, pu + 0.135 * q, Y0 + 0.045 * q, pv + 0.02 * q, 0.016 * q, 0.012, 0.016 * q, '#8fe0ff', 3);
  along(k.u(0.16), k.u(0.92), 0.24, (u, i) => {
    const v = k.v(0.62), h = (0.09 + 0.035 * (i % 3)) * q, w = 0.036 * q, t: V3 = [u + (i % 2 ? w : -w) * 0.7, Y0 + h, v - w * 0.4], b: V3[] = [[u - w, Y0, v + w], [u + w, Y0, v + w], [u + w * 0.6, Y0, v - w], [u - w * 0.6, Y0, v - w]];
    b.forEach((p, j) => f.tri(f.b.s, p, b[(j + 1) % 4], t, k.c(rust[(i + j) % 4])));
  });
  cars(k, k.u(-0.1), k.u(0.92), k.v(0.38), 0.068);
  trees(k, 0, 0.08, -0.95, 0.95, 0.24, 0.48);
  lamps(k, 0, -0.9, 0.9, 0.6);
  // plate racks, gas bottles and offcut crates beside the testing pad
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.box(f.b.s, k.u(-0.14) + i * 0.022, Y0, k.v(0.62), 0.007, 0.07 - (i % 2) * 0.012, 0.085, k.c(rust[i % 4]), { noBottom: true });
    f.rbox(f.b.m, k.u(-0.14) - 0.012, k.v(0.62) - 0.046, k.u(-0.14) + 0.1, k.v(0.62) + 0.046, Y0, 0.0085, k.c('#3f444a'));
    drums(f, k.u(-0.9), Y0, k.v(0.72), 4, k.c('#c8455c'), true);
    crateStack(f, k.u(-0.62), Y0, k.v(0.82), 3, k.c('#b98a55'));
  });
}

export const IND_DEPOTS2_CATALOG: readonly ComIndVariantEntry[] = [
  // Granaries
  { name: 'rumbuGranaryCourt', label: 'Clay Rumbu Granary Court', style: 'Hausa Clay Granaries (Sahel)', fn: buildRumbuGranaryCourt, structures: ['granary'], minEra: 1 },
  { name: 'horreoFarmstead', label: 'Asturian Hórreo Farmstead', style: 'Asturian Raised Timber Granary', fn: buildHorreoFarmstead, structures: ['granary'], minEra: 1 },
  { name: 'stoneHorreoRow', label: 'Row of Stone Hórreos', style: 'Galician Raised Stone Granaries', fn: buildGranaryRow, structures: ['granary'], minEra: 1 },
  { name: 'stabburYard', label: 'Turf-Roof Stabbur Yard', style: 'Norwegian Farm Storehouses', fn: buildStabburYard, structures: ['granary'], minEra: 1 },
  { name: 'prairieElevator', label: 'Prairie Siding Grain Elevators', style: 'North American Timber Elevator', fn: buildPrairieElevator, structures: ['granary'], minEra: 2 },
  { name: 'paintedSilos', label: 'Painted Mural Silos', style: 'Slip-Formed Silos with Mural', fn: buildPaintedSilos, structures: ['granary'], minEra: 3 },
  { name: 'domeGrainStore', label: 'Twin-Dome Grain Store', style: 'Monolithic Concrete Domes', fn: buildDomeGrainStore, structures: ['granary'], minEra: 4 },
  // Furniture mills
  { name: 'windsorChairWorks', label: 'Windsor Chair Works', style: 'Chiltern Brick and Flint', fn: buildWindsorChairWorks, structures: ['furniture_mill'], minEra: 1 },
  { name: 'timberDryingSheds', label: 'Slatted Timber-Drying Sheds', style: 'Ventilated Timber Halls', fn: buildTimberDryingSheds, structures: ['furniture_mill'], minEra: 1 },
  { name: 'pianoFactory', label: 'Keyboard-Frieze Piano Factory', style: 'Brick Works with Domed Corner Tower', fn: buildPianoFactory, structures: ['furniture_mill'], minEra: 2 },
  { name: 'plywoodMill', label: 'Log-Pond Plywood Mill', style: 'Bowstring Hall and Cone Burner', fn: buildPlywoodMill, structures: ['furniture_mill'], minEra: 3 },
  { name: 'zigzagFurnitureWorks', label: 'Zigzag-Roof Furniture Works', style: 'Mid-Century Folded Plate', fn: buildZigzagFurnitureWorks, structures: ['furniture_mill'], minEra: 3 },
  { name: 'timberTentJoinery', label: 'Timber-Lattice Joinery Hall', style: 'Mass-Timber A-Frame', fn: buildTimberTentJoinery, structures: ['furniture_mill'], minEra: 5 },
  // Electronics plants
  { name: 'radioCabinetWorks', label: 'Cabinet-Front Radio Works', style: 'Novelty Deco Works', fn: buildRadioWorks, structures: ['electronics_plant'], minEra: 3 },
  { name: 'lightBulbWorks', label: 'Giant-Bulb Lamp Works', style: 'Deco Works with Bulb Tower', fn: buildLightBulbWorks, structures: ['electronics_plant'], minEra: 3 },
  { name: 'chipPackagingPlant', label: 'Chip-Shaped Packaging Plant', style: 'High-Tech Black Slab', fn: buildChipPackagingPlant, structures: ['electronics_plant'], minEra: 4 },
  { name: 'stackedTrayPlant', label: 'Stacked-Tray Device Plant', style: 'Offset Terraced Floors', fn: buildStackedTrayPlant, structures: ['electronics_plant'], minEra: 4 },
  { name: 'rippleRoofSensorLab', label: 'Ripple-Roof Sensor Lab', style: 'Free-Standing Wave Roof', fn: buildRippleRoofSensorLab, structures: ['electronics_plant'], minEra: 4 },
  { name: 'satelliteHall', label: 'Satellite Assembly Hall', style: 'Clean-Room Hall and Ground Station', fn: buildSatelliteHall, structures: ['electronics_plant'], minEra: 5 },
  // Freight depots
  { name: 'throughGoodsShed', label: 'Drive-Through Railway Goods Shed', style: 'Victorian Stone Goods Shed', fn: buildThroughGoodsShed, structures: ['freight_depot'], minEra: 2 },
  { name: 'wagonRoundhouse', label: 'Turntable Wagon Roundhouse', style: 'Brick Half-Roundhouse', fn: buildRoundhouse, structures: ['freight_depot'], minEra: 2 },
  { name: 'railIceHouse', label: 'Railway Ice House', style: 'Timber Ice House and Icing Platform', fn: buildRailIceHouse, structures: ['freight_depot', 'warehouse'], minEra: 2 },
  { name: 'butterflyPlatforms', label: 'Butterfly-Roof Transfer Platforms', style: 'Post-War Concrete Platforms', fn: buildButterflyPlatforms, structures: ['freight_depot'], minEra: 3 },
  { name: 'signalBridgeYard', label: 'Signal-Bridge Marshalling Yard', style: 'Brick Signal Cabin over Tracks', fn: buildSignalBridgeYard, structures: ['freight_depot'], minEra: 3 },
  { name: 'solarWaveSwapDepot', label: 'Solar-Wave Swap-Body Depot', style: 'Timber Tree Columns, Solar Roof', fn: buildSolarWaveSwapDepot, structures: ['freight_depot', 'logistics_hub'], minEra: 5 },
  // Warehouses
  { name: 'caravanserai', label: 'Silk Road Caravanserai', style: 'Central Asian Brick Caravanserai', fn: buildCaravanserai, structures: ['warehouse'], minEra: 1 },
  { name: 'spoutGableStorehouses', label: 'Spout-Gable Canal Storehouses', style: 'Dutch Canal Pakhuizen', fn: buildSpoutGableStorehouses, structures: ['warehouse'], minEra: 1 },
  { name: 'colonnadeDock', label: 'Iron-Colonnade Dock Warehouse', style: 'Victorian Fireproof Dock', fn: buildColonnadeDock, structures: ['warehouse'], minEra: 2 },
  { name: 'iceFadeColdStore', label: 'Ice-Fade Cold Store', style: 'Stepped Colour-Fade Panels', fn: buildIceFadeColdStore, structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'livingWallHighBay', label: 'Living-Wall High-Bay Store', style: 'Planted Automated Store', fn: buildLivingWallHighBay, structures: ['warehouse'], minEra: 5 },
  // Logistics hubs
  { name: 'horseVanDepot', label: 'Horse-Van Carrier Depot', style: 'Two-Storey Railway Stables', fn: buildHorseVanDepot, structures: ['logistics_hub'], minEra: 2 },
  { name: 'decoCarrierTerminal', label: 'Curved-Prow Carrier Terminal', style: 'Streamline Moderne', fn: buildDecoCarrierTerminal, structures: ['logistics_hub'], minEra: 3 },
  { name: 'spiralRampHub', label: 'Spiral-Ramp Freight Hub', style: 'Multi-Storey Logistics Decks', fn: buildSpiralRampHub, structures: ['logistics_hub'], minEra: 4 },
  { name: 'starSortingCentre', label: 'Star-Shaped Sorting Centre', style: 'Six-Arm Parcel Hub', fn: buildStarSortingCentre, structures: ['logistics_hub'], minEra: 4 },
  { name: 'robotParcelTower', label: 'Robot Parcel Tower', style: 'Round Automated Rack', fn: buildRobotParcelTower, structures: ['logistics_hub'], minEra: 5 },
  // Workshops
  { name: 'boatSlip', label: 'Sheer-Legs Boat Slip', style: 'Timber Boatbuilder\'s Slip', fn: buildBoatSlip, structures: ['workshop'], minEra: 1 },
  { name: 'wheelwrightSmithy', label: 'Wheelwright and Smithy Yard', style: 'Stone and Thatch Smithy', fn: buildWheelwrightSmithy, structures: ['workshop'], minEra: 1 },
  { name: 'windSawmill', label: 'Smock-Mill Wind Sawmill', style: 'Dutch Wind Sawmill', fn: buildWindSawmill, structures: ['workshop', 'furniture_mill'], minEra: 1 },
  { name: 'craftMews', label: 'Craftsmen\'s Mews', style: 'Brick Workshop Lane', fn: buildCraftMews, structures: ['workshop'], minEra: 2 },
  { name: 'foldedSteelLab', label: 'Folded-Steel Fabrication Lab', style: 'Weathering-Steel Origami', fn: buildFoldedSteelLab, structures: ['workshop'], minEra: 4 },
];
