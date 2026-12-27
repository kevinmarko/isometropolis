/**
 * Second-wave civic services: schools, hospitals, fire and police stations. Registered via CIVIC_SERVICES2_CATALOG.
 *
 * Every builder is authored in lot-relative coordinates: a, b in [-0.5, 0.5] across the lot (+b is the street) and
 * heights as on a 1x1 lot. The helpers below scale them to 1x1, 2x2 and 3x3. Yard markings are local copies of the
 * pool module's helpers (that module imports this file, so only its type is imported here). Salt band: 5800-5899.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import type { CivicStyleEntry } from '../civicStyleCatalog.ts';
import {
  FLOOR_H,
  P,
  beacon,
  brazier,
  car,
  clockFace,
  detail,
  flagPole,
  groundPlaza,
  hvac,
  lampPost,
  lawn,
  parapet,
  pitchedRoof,
  weatherCol,
  type Lot,
  type PitchedRoofOpts,
} from '../kit.ts';
import { bed, crateStack, doorTrim, drums, kitBlock, rail, roofBits, winTrim } from './civicTrim.ts';
import { hoop, ringBand, signBoard } from '../civicKit.ts';
import { archFace } from '../heroKit.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from '../world/shared.ts';

// ============================================================================
// SCALED DRAWING CONTEXT
// ============================================================================

type XY = readonly [number, number];

const GLASS = rgb('#5d8197');
const GLASS_DEEP = rgb('#4d7288');
const GLOW = rgb('#ffd98a');
const DOOR = rgb('#5a4636');
const DARK = rgb('#4a525c');
const CHALK = rgb('#ece8da');
const ROAD_YELLOW = rgb('#d8ac2e');
const FIRE_RED = rgb('#c2362a');
const PATROL_BLUE = rgb('#27487f');
const AMBU_RED = rgb('#d23834');
const WATER = rgb('#3f97bd');
const SIGN_BLUE = rgb('#cfe3ff');
const SIGN_ROSE = rgb('#ffe2dc');

interface C {
  lot: Lot;
  f: Lot['f'];
  s: Lot['f']['b']['s'];
  g: Lot['f']['b']['g'];
  m: Lot['f']['b']['m'];
  e: Lot['f']['b']['e'];
  hu: number;
  hv: number;
  /** Footprint width in tiles (1..3). */
  K: number;
  /** Vertical scale, so bigger lots also grow taller. */
  Hs: number;
  boarded: boolean;
  lit: number;
  on: boolean;
  seed: number;
  /** Paved deck height that everything stands on. */
  py: number;
  wc: (c: RGB) => RGB;
}

/** Pale stone for sills, lintels and door surrounds. */
const FRAME = rgb('#e2dac6');

function mk(lot: Lot, salt: number, ground: string, curb: string): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const { f, hu, hv } = lot;
  const wc = (col: RGB): RGB => weatherCol(lot, col);
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb(ground)), curb: wc(rgb(curb)), h: 0.008 });
  return {
    lot, f, s: f.b.s, g: f.b.g, m: f.b.m, e: f.b.e, hu, hv,
    K: hu * 2,
    Hs: 1 + (hu * 2 - 1) * 0.45,
    boarded, lit, on: lit > 0,
    seed: Math.floor(lot.r(salt) * 9000) + lot.tx * 3 + lot.ty * 7,
    py, wc,
  };
}

const X = (c: C, a: number): number => a * 2 * c.hu;
const Z = (c: C, b: number): number => b * 2 * c.hv;
const Y = (c: C, y: number): number => c.py + y * c.Hs;

/** Solid box between lot-relative corners; returns its top height. */
function box(c: C, a0: number, b0: number, a1: number, b1: number, y: number, h: number, col: RGB, top?: RGB): number {
  c.f.rbox(c.s, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, y), h * c.Hs, c.wc(col), top ? { top: c.wc(top) } : {});
  return y + h;
}

/** Glazed box (reflective by day, office-band glow when powered). */
function gbox(c: C, a0: number, b0: number, a1: number, b1: number, y: number, h: number, base: RGB = GLASS, e = 0.17): number {
  c.f.rbox(c.g, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, y), h * c.Hs, dayGlassTint(base, COOL_LIT, c.on, 0.14), { e: c.on ? e : 0 });
  return y + h;
}

/** Flat painted rectangle at height y, `lift` world units above it. */
function flat(c: C, a0: number, b0: number, a1: number, b1: number, y: number, col: RGB, lift = 0.0032): void {
  c.f.flat(c.s, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, y) + lift, c.wc(col));
}

/** Upright cylinder / cone (radius relative to lot width). */
function cyl(c: C, a: number, b: number, y: number, r: number, h: number, col: RGB, seg = 10, topR = r): number {
  c.f.cyl(c.s, X(c, a), Y(c, y), Z(c, b), r * c.K, h * c.Hs, c.wc(col), seg, topR * c.K);
  return y + h;
}

/** Dome whose height is r * hs in lot-relative units. */
function dome(c: C, a: number, b: number, y: number, r: number, col: RGB, hs = 1, seg = 10): number {
  c.f.dome(c.s, X(c, a), Y(c, y), Z(c, b), r * c.K, c.wc(col), seg, 4, (hs * c.Hs) / c.K);
  return y + r * hs;
}

/** Pitched roof; returns the ridge height. */
function roof(c: C, a0: number, b0: number, a1: number, b1: number, y: number, h: number, col: RGB, o: PitchedRoofOpts = {}): number {
  const top = pitchedRoof(c.f, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, y), h * c.Hs, c.wc(col), {
    overhang: 0.012,
    ...o,
    trim: o.trim ? c.wc(o.trim) : undefined,
    gableWall: o.gableWall ? c.wc(o.gableWall) : undefined,
  });
  return (top - c.py) / c.Hs;
}

interface Look {
  bare?: boolean;
  wall: RGB;
  trim: RGB;
  roof: RGB;
  bay?: number;
  wFrac?: number;
  winH?: number;
  office?: boolean;
  blind?: number[];
  piers?: boolean;
  dark?: boolean;
}

/** Windowed storeys without the kit's own clutter; returns the roof height. */
function blk(c: C, a0: number, b0: number, a1: number, b1: number, y: number, floors: number, st: Look, k = 0): number {
  const fh = FLOOR_H * c.Hs;
  // `bare` blocks stand against turrets and drums, where a corner pipe would be buried
  const top = kitBlock(st.bare ? { hu: 0, hv: 0 } : c, c.f, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, y), floors, {
    wall: c.wc(st.wall), trim: c.wc(st.trim), roof: c.wc(st.roof), bayW: (st.bay ?? 0.1) * c.K, wFrac: st.wFrac ?? 0.55,
    winH: fh * (st.winH ?? 0.62), floorH: fh, lit: st.dark ? 0 : c.lit, boarded: c.boarded, office: st.office, blind: st.blind, piers: st.piers,
    parapet: false, clutter: false, bands: false, cornice: false, entrance: false,
  }, c.seed + k * 11);
  return (top - c.py) / c.Hs;
}

/** Flat roof: bright parapet around a dark recessed membrane. */
function par(c: C, a0: number, b0: number, a1: number, b1: number, y: number, col: RGB, mem: RGB = rgb('#77716a')): void {
  parapet(c.f, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, y), 0.018 * c.Hs, 0.013, c.wc(col));
  c.f.flat(c.s, X(c, a0) + 0.017, Z(c, b0) + 0.017, X(c, a1) - 0.017, Z(c, b1) - 0.017, Y(c, y) + 0.0036, c.wc(mem));
  roofBits(c.f, X(c, a0) + 0.017, Z(c, b0) + 0.017, X(c, a1) - 0.017, Z(c, b1) - 0.017, Y(c, y) + 0.0036, c.wc(rgb('#b9bcbd')));
}

/** One glazed pane on a wall plane with outward normal (nu, nv). */
function pane(c: C, a: number, b: number, nu: number, nv: number, hw: number, y0: number, y1: number, e = 0.3, base: RGB = GLASS, off = 0.005): void {
  c.f.face(c.g, X(c, a), Z(c, b), nu, nv, -hw * c.K, hw * c.K, Y(c, y0), Y(c, y1), dayGlassTint(base, WARM_LIT, c.on, 0.15), c.on ? e : 0, off);
  winTrim(c.f, X(c, a), Z(c, b), nu, nv, -hw * c.K, hw * c.K, Y(c, y0), Y(c, y1), off, c.wc(FRAME), { ext: 0.005 });
}

/** `n` panes along a street-facing wall. */
function panes(c: C, a0: number, a1: number, b: number, y0: number, y1: number, n: number, e = 0.3, base: RGB = GLASS, off = 0.005): void {
  const cell = (a1 - a0) / n;
  for (let i = 0; i < n; i++) pane(c, a0 + cell * (i + 0.5), b, 0, 1, cell * 0.36, y0, y1, e, base, off);
}

/** Painted rectangle on a wall plane. */
function paint(c: C, a: number, b: number, nu: number, nv: number, hw: number, y0: number, y1: number, col: RGB, off = 0.006): void {
  c.f.face(c.s, X(c, a), Z(c, b), nu, nv, -hw * c.K, hw * c.K, Y(c, y0), Y(c, y1), c.wc(col), 0, off);
}

/** Door on a street-facing wall, optionally round-headed. */
function door(c: C, a: number, b: number, w: number, h: number, col: RGB = DOOR, arched = false, y = 0, off = 0.007): void {
  if (arched) archFace(c.f, c.s, X(c, a), Z(c, b), 0, 1, 0, (w / 2) * c.K, Y(c, y), Y(c, y + h), c.wc(col), 0, off);
  else paint(c, a, b, 0, 1, w / 2, y, y + h, col, off);
  doorTrim(c.f, X(c, a), Z(c, b), 0, 1, (w / 2) * c.K, Y(c, y), Y(c, y + h), off, { trim: c.wc(FRAME), jambs: !arched, leaf: arched ? undefined : c.wc(col) });
}

/** Steady wall lantern. */
function lantern(c: C, a: number, b: number, y: number, size = 0.017): void {
  if (c.on) c.f.box(c.e, X(c, a), Y(c, y), Z(c, b), size, size * 1.3, size, GLOW, { e: 2.75 });
  else c.f.box(c.s, X(c, a), Y(c, y), Z(c, b), size, size * 1.3, size, c.wc(rgb('#8b8478')));
}

/** Slim illuminated name strip standing proud of a street-facing wall. */
function sign(c: C, a0: number, a1: number, b: number, y: number, h: number, col: RGB): void {
  const bat = c.on ? c.e : c.s;
  c.f.rbox(bat, X(c, a0), Z(c, b) + 0.006, X(c, a1), Z(c, b) + 0.013, Y(c, y), h * c.Hs, c.on ? col : c.wc(shade(col, 0.6)), c.on ? { e: 2.6 } : {});
}

function lamp(c: C, a: number, b: number): void {
  if (!c.boarded) lampPost(c.f, X(c, a), Z(c, b), c.py, 0.09, c.on);
}

function tree(c: C, a: number, b: number, s: number, k: number, conifer = false): void {
  if (c.boarded) return;
  const size = s * (0.8 + 0.2 * c.K);
  // keep the whole crown inside the lot
  const keep = (v: number, half: number): number => Math.max(-half, Math.min(half, v));
  const mu = c.hu - 0.025 - 0.14 * size, mv = c.hv - 0.025 - 0.14 * size;
  c.f.tree(keep(X(c, a), mu), keep(Z(c, b), mv), size, c.lot.r(5850 + (k % 50)), conifer, c.py);
}

function flag(c: C, a: number, b: number, h = 0.2): void {
  if (!c.boarded) flagPole(c.f, X(c, a), Z(c, b), c.py, h * c.Hs, c.lot.civCol);
}

/** Convex prism from lot-relative points listed front-left, front-right, ... back-left. */
function prism(c: C, pts: readonly XY[], y0: number, y1: number, wall: RGB, top: RGB): void {
  const n = pts.length;
  const lo = Y(c, y0), hi = Y(c, y1);
  let ma = 0, mb = 0;
  for (const [a, b] of pts) {
    ma += a / n;
    mb += b / n;
  }
  for (let i = 0; i < n; i++) {
    const [a0, b0] = pts[i];
    const [a1, b1] = pts[(i + 1) % n];
    c.f.quad(c.s, [X(c, a0), lo, Z(c, b0)], [X(c, a1), lo, Z(c, b1)], [X(c, a1), hi, Z(c, b1)], [X(c, a0), hi, Z(c, b0)], c.wc(wall));
    c.f.tri(c.s, [X(c, ma), hi, Z(c, mb)], [X(c, a0), hi, Z(c, b0)], [X(c, a1), hi, Z(c, b1)], c.wc(top));
  }
}

/** Panes along one prism edge (p to q in the same winding as `prism`). */
function edgePanes(c: C, p: XY, q: XY, y0: number, y1: number, n: number, e = 0.3, off = 0.006): void {
  const du = X(c, q[0]) - X(c, p[0]), dv = Z(c, q[1]) - Z(c, p[1]);
  const len = Math.hypot(du, dv);
  if (len < 0.02) return;
  const nu = -dv / len, nv = du / len;
  const col = dayGlassTint(GLASS, WARM_LIT, c.on, 0.15);
  const cell = len / n;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    c.f.face(c.g, X(c, p[0]) + du * t, Z(c, p[1]) + dv * t, nu, nv, -cell * 0.3, cell * 0.3, Y(c, y0), Y(c, y1), col, c.on ? e : 0, off);
    winTrim(c.f, X(c, p[0]) + du * t, Z(c, p[1]) + dv * t, nu, nv, -cell * 0.3, cell * 0.3, Y(c, y0), Y(c, y1), off, c.wc(FRAME), { ext: 0.004 });
  }
}

/** Sloped quad given as lot-relative (a, y, b) corners, wound front-left, front-right, back-right, back-left. */
function slope(c: C, p: ReadonlyArray<readonly [number, number, number]>, col: RGB): void {
  const v = p.map(([a, y, b]) => [X(c, a), Y(c, y), Z(c, b)] as [number, number, number]);
  c.f.quad(c.s, v[0], v[1], v[2], v[3], c.wc(col));
}

function tri(c: C, p: ReadonlyArray<readonly [number, number, number]>, col: RGB): void {
  const v = p.map(([a, y, b]) => [X(c, a), Y(c, y), Z(c, b)] as [number, number, number]);
  c.f.tri(c.s, v[0], v[1], v[2], c.wc(col));
}

/** Leaning square-section timber / steel leg between two lot-relative points. */
function leg(c: C, a0: number, b0: number, y0: number, a1: number, b1: number, y1: number, t: number, col: RGB): void {
  const x0 = X(c, a0), z0 = Z(c, b0), x1 = X(c, a1), z1 = Z(c, b1);
  const lo = Y(c, y0), hi = Y(c, y1), k = c.wc(col), h = t / 2;
  c.f.quad(c.s, [x0 - h, lo, z0 + h], [x0 + h, lo, z0 + h], [x1 + h, hi, z1 + h], [x1 - h, hi, z1 + h], k);
  c.f.quad(c.s, [x0 + h, lo, z0 - h], [x0 - h, lo, z0 - h], [x1 - h, hi, z1 - h], [x1 + h, hi, z1 - h], k);
  c.f.quad(c.s, [x0 + h, lo, z0 + h], [x0 + h, lo, z0 - h], [x1 + h, hi, z1 - h], [x1 + h, hi, z1 + h], shade(k, 0.9));
  c.f.quad(c.s, [x0 - h, lo, z0 - h], [x0 - h, lo, z0 + h], [x1 - h, hi, z1 + h], [x1 - h, hi, z1 - h], shade(k, 0.9));
}

/** Crenellations along the four edges of a rectangle. */
function merlons(c: C, a0: number, b0: number, a1: number, b1: number, y: number, n: number, col: RGB): void {
  const k = c.wc(col);
  const w = 0.022 * (0.7 + 0.3 * c.K), h = 0.026 * c.Hs;
  const u0 = X(c, a0) + w / 2, u1 = X(c, a1) - w / 2, v0 = Z(c, b0) + w / 2, v1 = Z(c, b1) - w / 2;
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    c.f.box(c.s, u, Y(c, y), v0, w, h, w, k);
    c.f.box(c.s, u, Y(c, y), v1, w, h, w, k);
  }
  const nv = Math.max(2, Math.round((n * (v1 - v0)) / (u1 - u0)));
  for (let i = 1; i < nv; i++) {
    const v = v0 + ((v1 - v0) * i) / nv;
    c.f.box(c.s, u0, Y(c, y), v, w, h, w, k);
    c.f.box(c.s, u1, Y(c, y), v, w, h, w, k);
  }
}

// ============================================================================
// YARD MARKINGS
// ============================================================================

/** School playground: painted court, boundary and centre lines, hopscotch and a hoop. */
function court(c: C, a0: number, b0: number, a1: number, b1: number, col: RGB): void {
  const u0 = X(c, a0), v0 = Z(c, b0), u1 = X(c, a1), v1 = Z(c, b1);
  if (u1 - u0 < 0.18 || v1 - v0 < 0.12) return;
  const { f, s } = c;
  const yC = c.py + 0.003, yL = yC + 0.002, lw = 0.006;
  f.flat(s, u0, v0, u1, v1, yC, c.wc(col));
  f.flat(s, u0 + 0.015, v0 + 0.015, u1 - 0.015, v0 + 0.015 + lw, yL, CHALK);
  f.flat(s, u0 + 0.015, v1 - 0.015 - lw, u1 - 0.015, v1 - 0.015, yL, CHALK);
  f.flat(s, u0 + 0.015, v0 + 0.022, u0 + 0.015 + lw, v1 - 0.022, yL, CHALK);
  f.flat(s, u1 - 0.015 - lw, v0 + 0.022, u1 - 0.015, v1 - 0.022, yL, CHALK);
  detail(f, () => {
    const um = (u0 + u1) / 2;
    f.flat(s, um - 0.0025, v0 + 0.025, um + 0.0025, v1 - 0.025, yL, CHALK);
    if (u1 - u0 > 0.28 && v1 - v0 > 0.14) {
      for (let k = 0; k < 3; k++) {
        const su = u0 + 0.036 + k * 0.024;
        f.flat(s, su, (v0 + v1) / 2 - 0.02, su + 0.016, (v0 + v1) / 2 - 0.004, yL, ROAD_YELLOW);
      }
    }
  });
  hoop(f, (u0 + u1) / 2, v0 + 0.022, yC, 1);
}

/** Fire apron with keep-clear dashes and bay guide lines; a motor engine or (early ages) a hand pump stands on it. */
function fireYard(c: C, bays: readonly number[], hw: number, bFront: number, engine: 'motor' | 'cart' = 'motor'): void {
  const { f, s, m, hu, hv } = c;
  const vF = Z(c, bFront);
  const u0 = Math.max(-hu + 0.04, X(c, Math.min(...bays) - hw) - 0.02);
  const u1 = Math.min(hu - 0.04, X(c, Math.max(...bays) + hw) + 0.02);
  const y = c.py + 0.002;
  if (hv - 0.028 <= vF + 0.1) return;
  f.flat(s, u0, vF + 0.012, u1, hv - 0.026, y, c.wc(rgb('#a9a59b')));
  const n = Math.max(5, Math.round((u1 - u0) / 0.07));
  for (let i = 0; i < n; i += 2) {
    f.flat(s, u0 + ((u1 - u0) * i) / n, hv - 0.047, u0 + ((u1 - u0) * (i + 1)) / n, hv - 0.03, y + 0.002, ROAD_YELLOW);
  }
  detail(f, () => {
    for (const a of bays) {
      for (const side of [-1, 1]) {
        const u = X(c, a + side * hw);
        f.flat(s, u - 0.003, vF + 0.018, u + 0.003, hv - 0.054, y + 0.002, ROAD_YELLOW);
      }
    }
  });
  if (c.boarded) return;
  detail(f, () => {
    const eu = X(c, bays[0]);
    const ev = Math.min(hv - 0.1, vF + 0.07);
    if (engine === 'motor') {
      f.box(s, eu, y + 0.006, ev, 0.044, 0.038, 0.088, FIRE_RED);
      f.box(m, eu, y + 0.044, ev - 0.008, 0.02, 0.008, 0.068, P.steel);
      f.box(s, eu, y + 0.031, ev + 0.0375, 0.042, 0.014, 0.016, c.wc(P.white));
      f.box(c.g, eu, y + 0.029, ev + 0.048, 0.034, 0.012, 0.004, GLASS);
      if (c.on) f.box(c.e, eu, y + 0.0455, ev + 0.032, 0.026, 0.007, 0.008, rgb('#ff5a3c'), { e: 2.8 });
    } else {
      f.box(s, eu, y + 0.016, ev, 0.042, 0.022, 0.062, FIRE_RED);
      f.cyl(m, eu, y + 0.038, ev, 0.014, 0.022, P.gold, 8, 0.009);
      f.box(s, eu, y + 0.064, ev, 0.008, 0.006, 0.07, c.wc(P.wood));
      f.box(s, eu, y + 0.016, ev + 0.05, 0.006, 0.006, 0.036, c.wc(P.wood));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(s, eu + sx * 0.027, y + 0.002, ev + sz * 0.022, 0.008, 0.028, 0.028, c.wc(rgb('#5d4632')));
    }
    if (c.K >= 2 && bays.length > 1) car(f, X(c, bays[bays.length - 1]), ev, false, FIRE_RED, y + 0.002);
    const hyd = Math.min(hu - 0.05, u1 + 0.026);
    f.cyl(s, hyd, y, hv - 0.06, 0.009, 0.026, FIRE_RED, 6);
    f.cyl(m, hyd, y + 0.026, hv - 0.06, 0.011, 0.006, P.steel, 6, 0.004);
  });
}

/** Police patrol bays with white stall lines and parked cruisers. */
function policeYard(c: C, bFront: number): void {
  const { f, s, hu, hv } = c;
  const vF = Z(c, bFront);
  if (hv - 0.035 <= vF + 0.09) return;
  const y = c.py + 0.003;
  f.flat(s, -hu + 0.06, vF + 0.02, hu - 0.06, hv - 0.032, y, c.wc(P.asphalt));
  const n = Math.max(3, Math.min(6, Math.round((hu * 2 - 0.16) / 0.22)));
  const span = hu * 2 - 0.16;
  detail(f, () => {
    for (let i = 0; i <= n; i++) {
      const u = -hu + 0.08 + (span * i) / n;
      f.flat(s, u - 0.003, vF + 0.027, u + 0.003, hv - 0.04, y + 0.002, CHALK);
    }
  });
  if (c.boarded) return;
  detail(f, () => {
    const v = (vF + 0.027 + hv - 0.04) / 2;
    const u = -hu + 0.08 + span / (n * 2);
    car(f, u, v, false, PATROL_BLUE, y + 0.003);
    if (c.on) {
      f.box(c.e, u - 0.006, y + 0.039, v, 0.01, 0.007, 0.008, rgb('#6aa8ff'), { e: 2.75 });
      f.box(c.e, u + 0.006, y + 0.039, v, 0.01, 0.007, 0.008, AMBU_RED, { e: 2.75 });
    }
    car(f, hu - 0.08 - span / (n * 2), v, false, c.wc(P.white), y + 0.003);
  });
}

/** Hospital emergency lane with yellow edge lines and a waiting ambulance. */
function ambulanceLane(c: C, b0: number, b1: number): void {
  const { f, s, hu } = c;
  const v0 = Z(c, b0), v1 = Math.min(Z(c, b1), c.hv - 0.03);
  const u0 = -hu + 0.07, u1 = hu - 0.07;
  const y = c.py + 0.003;
  f.flat(s, u0, v0, u1, v1, y, c.wc(P.asphalt));
  f.flat(s, u0 + 0.01, v0 + 0.008, u1 - 0.01, v0 + 0.018, y + 0.002, ROAD_YELLOW);
  f.flat(s, u0 + 0.01, v1 - 0.018, u1 - 0.01, v1 - 0.008, y + 0.002, ROAD_YELLOW);
  if (c.boarded) return;
  detail(f, () => {
    const u = hu * 0.45;
    const v = (v0 + v1) / 2;
    f.box(s, u, y + 0.006, v, 0.09, 0.036, 0.04, c.wc(P.white));
    f.box(s, u - 0.058, y + 0.006, v, 0.026, 0.026, 0.038, c.wc(P.white));
    f.box(c.g, u - 0.0735, y + 0.016, v, 0.005, 0.012, 0.03, GLASS);
    f.box(s, u + 0.006, y + 0.02, v, 0.068, 0.007, 0.042, AMBU_RED);
    if (c.on) {
      f.box(c.e, u - 0.03, y + 0.042, v - 0.008, 0.012, 0.008, 0.012, AMBU_RED, { e: 2.75 });
      f.box(c.e, u - 0.03, y + 0.042, v + 0.008, 0.012, 0.008, 0.012, rgb('#5ca2ff'), { e: 2.75 });
    }
  });
}

/** Red cross on a white plate, proud of a street-facing wall. */
function cross(c: C, a: number, b: number, y: number, size = 0.05): void {
  const u = X(c, a), v = Z(c, b), mid = Y(c, y);
  const sz = size * (0.6 + 0.4 * c.Hs);
  const r = sz / 2, arm = sz * 0.17, back = sz * 0.62;
  c.f.rbox(c.s, u - back, v + 0.013, u + back, v + 0.02, mid - back, back * 2, c.wc(P.white));
  c.f.rbox(c.s, u - arm, v + 0.02, u + arm, v + 0.026, mid - r, sz, AMBU_RED);
  c.f.rbox(c.s, u - r, v + 0.02, u - arm - 0.001, v + 0.026, mid - arm, arm * 2, AMBU_RED);
  c.f.rbox(c.s, u + arm + 0.001, v + 0.02, u + r, v + 0.026, mid - arm, arm * 2, AMBU_RED);
}

// ============================================================================
// SCHOOLS
// ============================================================================

// Real reference: Yuelu Academy, Changsha (axial halls, white walls, grey tile eaves, stepped firewalls).
function schoolScholarAcademy(lot: Lot): void {
  const c = mk(lot, 5801, '#b7b2a4', '#8a857a');
  const white = rgb('#efece2'), tile = rgb('#59646f'), red = rgb('#a9412f'), stone = rgb('#c9c3b2');
  const look: Look = { wall: white, trim: stone, roof: tile, wFrac: 0.42 };
  const tips = (a0: number, b0: number, a1: number, b1: number, y: number): void => {
    for (const a of [a0 - 0.022, a1 + 0.022]) for (const b of [b0 - 0.018, b1 + 0.018]) box(c, a - 0.008, b - 0.008, a + 0.008, b + 0.008, y + 0.008, 0.022, tile);
  };
  // lecture hall with a double eave
  const h0 = blk(c, -0.23, -0.43, 0.23, -0.25, 0, 1, { ...look, winH: 0.7 }, 1);
  roof(c, -0.24, -0.44, 0.24, -0.24, h0, 0.045, tile, { kind: 'hip', trim: stone });
  tips(-0.24, -0.44, 0.24, -0.24, h0);
  const h1 = box(c, -0.16, -0.41, 0.16, -0.27, h0 + 0.02, 0.075, red);
  panes(c, -0.15, 0.15, -0.27, h0 + 0.045, h0 + 0.085, 5);
  roof(c, -0.19, -0.42, 0.19, -0.26, h1, 0.095, tile, { kind: 'hip', trim: stone });
  tips(-0.19, -0.42, 0.19, -0.26, h1);
  // side study ranges with horse-head walls at both ends
  for (const [a0, a1] of [[-0.43, -0.32], [0.32, 0.43]] as XY[]) {
    const t = blk(c, a0, -0.38, a1, 0.01, 0, 1, look, a0 < 0 ? 2 : 3);
    roof(c, a0, -0.38, a1, 0.01, t, 0.07, tile, { ridgeU: false, trim: stone, gableWall: white });
    for (const b of [-0.41, 0.028]) {
      for (let i = 0; i < 3; i++) {
        const w = (a1 - a0 + 0.02) / 2 - i * 0.022;
        const m = (a0 + a1) / 2;
        const y0 = i === 0 ? 0 : t + 0.012 + i * 0.027;
        const y1 = t + 0.039 + i * 0.027;
        box(c, m - w, b, m + w, b + 0.016, y0, y1 - y0, white);
        box(c, m - w - 0.005, b - 0.004, m + w + 0.005, b + 0.02, y1, 0.009, tile);
      }
    }
  }
  // gate hall and screen walls
  const gt = blk(c, -0.12, 0.02, 0.12, 0.1, 0, 1, { ...look, wall: red, blind: [0] }, 4);
  roof(c, -0.14, 0.01, 0.14, 0.11, gt, 0.08, tile, { kind: 'hip', trim: stone });
  tips(-0.14, 0.01, 0.14, 0.11, gt);
  door(c, 0, 0.1, 0.07, 0.095, rgb('#3f2c22'), true);
  sign(c, -0.05, 0.05, 0.1, 0.103, 0.018, GLOW);
  for (const a of [-0.09, -0.055, 0.055, 0.09]) cyl(c, a, 0.125, 0, 0.008, 0.11, red, 8);
  for (const [a0, a1] of [[-0.32, -0.13], [0.13, 0.32]] as XY[]) {
    box(c, a0, 0.05, a1, 0.068, 0, 0.075, white);
    box(c, a0 + 0.002, 0.045, a1 - 0.002, 0.073, 0.075, 0.012, tile);
  }
  // lotus pond
  box(c, -0.11, -0.18, 0.11, -0.04, 0, 0.012, stone);
  flat(c, -0.095, -0.165, 0.095, -0.055, 0.012, WATER);
  court(c, -0.3, 0.18, 0.3, 0.43, rgb('#7d8f86'));
  lantern(c, -0.13, 0.12, 0.09);
  lantern(c, 0.13, 0.12, 0.09);
  tree(c, -0.22, -0.12, 0.8, 1, true);
  tree(c, 0.22, -0.12, 0.8, 2, true);
  tree(c, -0.39, 0.27, 0.9, 3);
}

// Real reference: Ulugh Beg Madrasa, Samarkand (pishtaq portal, corner minarets, turquoise domes).
function schoolMadrasa(lot: Lot): void {
  const c = mk(lot, 5802, '#cdb996', '#9c8763');
  const brick = rgb('#d1ab74'), trim = rgb('#eddcb4'), blue = rgb('#2b6fa8'), turq = rgb('#38a8ad');
  const look: Look = { wall: brick, trim, roof: rgb('#b69a70'), wFrac: 0.4 };
  const back = blk(c, -0.36, -0.43, 0.36, -0.3, 0, 2, look, 1);
  par(c, -0.36, -0.43, 0.36, -0.3, back, trim);
  for (const [a0, a1] of [[-0.36, -0.245], [0.245, 0.36]] as XY[]) {
    const t = blk(c, a0, -0.29, a1, 0.01, 0, 2, { ...look, blind: [2] }, 2);
    par(c, a0, -0.29, a1, 0.01, t, trim);
    const fa = a0 < 0 ? a0 : 0.145;
    const t2 = blk(c, fa, 0.024, fa + 0.215, 0.11, 0, 2, look, 3);
    par(c, fa, 0.024, fa + 0.215, 0.11, t2, trim);
    for (let i = 0; i < 2; i++) door(c, fa + 0.055 + i * 0.105, 0.11, 0.06, 0.09, rgb('#3a5570'), true, 0.02, 0.009);
  }
  // pishtaq: tall portal frame with a tiled surround and deep pointed arch
  const top = box(c, -0.14, 0.02, 0.14, 0.135, 0, 0.38, brick);
  box(c, -0.15, 0.014, 0.15, 0.142, top, 0.026, blue, trim);
  for (const a of [-0.122, 0.122]) paint(c, a, 0.135, 0, 1, 0.012, 0.02, 0.36, turq, 0.006);
  paint(c, 0, 0.135, 0, 1, 0.105, 0.32, 0.362, blue, 0.006);
  door(c, 0, 0.135, 0.175, 0.29, blue, true, 0, 0.008);
  door(c, 0, 0.135, 0.13, 0.25, rgb('#24435f'), true, 0, 0.012);
  pane(c, 0, 0.135, 0, 1, 0.035, 0.03, 0.14, 0.34, GLASS_DEEP, 0.016);
  // minarets
  for (const a of [-0.41, 0.41]) {
    cyl(c, a, 0.09, 0, 0.036, 0.34, brick, 10, 0.03);
    cyl(c, a, 0.09, 0.2, 0.037, 0.022, blue, 10, 0.035);
    cyl(c, a, 0.09, 0.34, 0.042, 0.024, trim, 10);
    cyl(c, a, 0.09, 0.364, 0.024, 0.09, brick, 8);
    lantern(c, a, 0.118, 0.39);
    dome(c, a, 0.09, 0.454, 0.03, turq, 1.4, 8);
  }
  for (const a of [-0.29, 0.29]) {
    const d = cyl(c, a, -0.365, back, 0.062, 0.075, blue, 12);
    cyl(c, a, -0.365, d, 0.068, 0.012, trim, 12);
    const t = dome(c, a, -0.365, d + 0.012, 0.066, turq, 1.25, 12);
    cyl(c, a, -0.365, t - 0.006, 0.006, 0.045, P.gold, 5, 0.001);
  }
  box(c, -0.17, -0.24, 0.17, -0.04, 0, 0.008, trim);
  flat(c, -0.07, -0.19, 0.07, -0.09, 0.008, WATER);
  court(c, -0.3, 0.2, 0.3, 0.43, rgb('#a7704c'));
  lantern(c, -0.165, 0.15, 0.1);
  lantern(c, 0.165, 0.15, 0.1);
  tree(c, -0.17, -0.13, 0.7, 4, true);
  tree(c, 0.17, -0.13, 0.7, 5, true);
}

// Village school of round thatched classrooms around a shade tree.
function schoolRoundhouses(lot: Lot): void {
  const c = mk(lot, 5803, '#c99a6a', '#94704c');
  const mud = rgb('#c4713f'), lime = rgb('#f0e2c4'), thatch = rgb('#b9954f'), dry = rgb('#d2b269');
  const huts: Array<[number, number, number, number]> = [
    [-0.26, -0.26, 0.135, 0.13], [0.09, -0.31, 0.105, 0.11], [0.31, -0.08, 0.11, 0.15], [-0.32, 0.04, 0.085, 0.095], [0.04, -0.05, 0.068, 0.085],
  ];
  huts.forEach(([a, b, r, h], i) => {
    cyl(c, a, b, 0, r * 1.06, 0.016, rgb('#8d5a38'), 14);
    cyl(c, a, b, 0.016, r, h, mud, 14);
    cyl(c, a, b, 0.016 + h * 0.66, r * 1.025, h * 0.2, lime, 14);
    const eave = 0.016 + h;
    cyl(c, a, b, eave, r * 1.3, 0.035, thatch, 14, r * 1.06);
    cyl(c, a, b, eave + 0.035, r * 1.06, r * 0.95, dry, 14, r * 0.18);
    cyl(c, a, b, eave + 0.035 + r * 0.95, r * 0.24, r * 0.34, thatch, 8, 0);
    door(c, a, b + r, r * 0.55, h * 0.82, rgb('#4d3324'), true, 0.016, 0.005);
    for (const sx of [-1, 1]) pane(c, a + sx * r * 0.71, b + r * 0.71, sx * 0.707, 0.707, r * 0.2, 0.016 + h * 0.25, 0.016 + h * 0.62, 0.34 + i * 0.05, GLASS_DEEP, 0.003);
    if (i < 3) lantern(c, a + r * 0.46, b + r * 1.02, 0.07);
  });
  // bell post, stepping path and log seats under the shade tree
  box(c, -0.085, 0.085, -0.069, 0.101, 0, 0.14, P.wood);
  box(c, -0.085, 0.085, -0.03, 0.101, 0.14, 0.012, P.wood);
  cyl(c, -0.043, 0.093, 0.105, 0.014, 0.03, P.gold, 8, 0.008);
  for (let i = 0; i < 5; i++) flat(c, 0.02 + i * 0.015, 0.04 + i * 0.028, 0.06 + i * 0.015, 0.06 + i * 0.028, 0, rgb('#dcc597'));
  tree(c, -0.1, -0.08, 1.35, 6);
  court(c, -0.22, 0.18, 0.32, 0.43, rgb('#a4603f'));
  detail(c.f, () => {
    for (let i = 0; i < 4; i++) box(c, 0.2 + i * 0.045, 0.105, 0.232 + i * 0.045, 0.13, 0, 0.024, P.wood);
  });
  tree(c, 0.39, 0.28, 0.9, 7);
  tree(c, -0.39, 0.3, 0.8, 8);
}

// Half-timbered town school with a jettied upper floor, cross gables and a stair turret.
function schoolGuildJettied(lot: Lot): void {
  const c = mk(lot, 5804, '#aaa089', '#7e7460');
  const plaster = rgb('#efe2c0'), timber = rgb('#5d4130'), tile = rgb('#9c4a32'), stone = rgb('#b8ad98');
  const g = blk(c, -0.34, -0.36, 0.14, 0.0, 0, 1, { wall: stone, trim: plaster, roof: tile, wFrac: 0.42 }, 1);
  box(c, -0.37, -0.39, 0.17, 0.045, g, 0.018, timber);
  const uy = g + 0.018;
  const u = blk(c, -0.36, -0.38, 0.16, 0.035, uy, 2, { wall: plaster, trim: timber, roof: tile, bay: 0.104, wFrac: 0.46 }, 2);
  box(c, -0.372, -0.392, 0.172, 0.047, uy + FLOOR_H - 0.004, 0.012, timber);
  for (let i = 0; i <= 5; i++) {
    const a = -0.355 + i * 0.102;
    paint(c, a, 0.035, 0, 1, 0.006, uy, u, timber, 0.012);
  }
  for (const [a0, a1] of [[-0.35, -0.305], [0.107, 0.152]] as XY[]) {
    slope(c, [[a0, uy + 0.01, 0.052], [a0 + 0.012, uy + 0.01, 0.052], [a1 + 0.006, uy + 0.1, 0.052], [a1 - 0.006, uy + 0.1, 0.052]], timber);
  }
  roof(c, -0.36, -0.38, 0.16, 0.035, u, 0.19, tile, { ridgeU: true, gableWall: plaster, trim: timber });
  // two front cross gables, the school's signature
  for (const a of [-0.23, 0.03]) {
    const t = box(c, a - 0.075, -0.05, a + 0.075, 0.05, u, 0.055, plaster);
    pane(c, a, 0.05, 0, 1, 0.032, u + 0.008, t - 0.012, 0.4);
    roof(c, a - 0.08, -0.1, a + 0.08, 0.052, t, 0.09, tile, { ridgeU: false, gableWall: plaster, trim: timber });
  }
  // stair turret
  cyl(c, 0.27, -0.16, 0, 0.085, 0.4, plaster, 8);
  for (const y of [0.13, 0.27, 0.39]) cyl(c, 0.27, -0.16, y, 0.09, 0.014, timber, 8);
  cyl(c, 0.27, -0.16, 0.404, 0.11, 0.19, tile, 8, 0);
  for (const y of [0.06, 0.19, 0.31]) pane(c, 0.27, -0.16 + 0.083, 0, 1, 0.02, y, y + 0.045, 0.36);
  door(c, -0.1, 0.0, 0.085, 0.105, rgb('#4a3526'), true);
  sign(c, -0.17, -0.03, 0.0, 0.112, 0.016, GLOW);
  box(c, -0.3, -0.27, -0.255, -0.225, u, 0.23, rgb('#a0503c'));
  box(c, -0.307, -0.277, -0.248, -0.218, u + 0.23, 0.014, stone);
  court(c, -0.38, 0.17, 0.22, 0.43, rgb('#5f7f72'));
  lantern(c, 0.19, 0.0, 0.1);
  tree(c, 0.37, 0.12, 1.0, 9);
  tree(c, 0.37, -0.36, 0.8, 10);
  lamp(c, 0.32, 0.4);
}

// Real reference: collegiate-gothic public schools (gate tower with corner pinnacles, buttressed ranges).
function schoolGothicQuad(lot: Lot): void {
  const c = mk(lot, 5805, '#b4b0a6', '#817d74');
  const stone = rgb('#b9b3a4'), pale = rgb('#e8e1cc'), slate = rgb('#62707e');
  const look: Look = { wall: stone, trim: pale, roof: slate, wFrac: 0.44, winH: 0.72 };
  const back = blk(c, -0.43, -0.43, 0.43, -0.3, 0, 2, look, 1);
  roof(c, -0.43, -0.43, 0.43, -0.3, back, 0.11, slate, { gableWall: stone, trim: pale });
  for (const [a0, a1] of [[-0.43, -0.31], [0.31, 0.43]] as XY[]) {
    const t = blk(c, a0, -0.285, a1, 0.08, 0, 2, { ...look, blind: [2] }, a0 < 0 ? 2 : 3);
    roof(c, a0, -0.285, a1, 0.08, t, 0.1, slate, { ridgeU: false, gableWall: stone, trim: pale });
    const m = (a0 + a1) / 2;
    door(c, m, 0.08, 0.055, 0.1, DOOR, true);
    for (const sx of [-1, 1]) {
      box(c, m + sx * 0.052 - 0.008, 0.086, m + sx * 0.052 + 0.008, 0.108, 0, t * 0.66, pale);
      box(c, m + sx * 0.052 - 0.006, 0.086, m + sx * 0.052 + 0.006, 0.098, t * 0.66, t * 0.3, pale);
    }
  }
  // gate tower
  const tw = blk(c, -0.1, -0.04, 0.1, 0.11, 0, 4, { ...look, bay: 0.09, winH: 0.66 }, 4);
  box(c, -0.112, -0.052, 0.112, 0.122, tw, 0.022, pale);
  merlons(c, -0.108, -0.048, 0.108, 0.118, tw + 0.022, 4, pale);
  for (const a of [-0.104, 0.104]) for (const b of [-0.044, 0.114]) {
    cyl(c, a, b, 0, 0.022, tw + 0.07, pale, 6);
    cyl(c, a, b, tw + 0.07, 0.026, 0.08, slate, 6, 0);
  }
  door(c, 0, 0.11, 0.085, 0.13, rgb('#3a302a'), true, 0, 0.012);
  clockFace(c.f, 0, Z(c, 0.11) + 0.008, 0, 1, Y(c, tw - 0.055), 0.03 * c.Hs, c.on);
  for (const [a0, a1] of [[-0.3, -0.13], [0.13, 0.3]] as XY[]) {
    box(c, a0, 0.02, a1, 0.05, 0, 0.09, stone);
    merlons(c, a0 + 0.005, 0.02, a1 - 0.005, 0.05, 0.09, 3, pale);
  }
  lawn(c.f, X(c, -0.29), Z(c, -0.27), X(c, 0.29), Z(c, -0.07), c.wc(P.lawn), c.py);
  court(c, -0.34, 0.19, 0.34, 0.43, rgb('#64748a'));
  lantern(c, -0.066, 0.125, 0.09);
  lantern(c, 0.066, 0.125, 0.09);
  tree(c, -0.2, -0.17, 0.8, 11);
  tree(c, 0.2, -0.17, 0.8, 12);
  flag(c, 0.38, 0.2, 0.22);
}

// Trade school: brick workshops under north-light sawtooth roofs, an office block and a boiler chimney.
function schoolSawtoothTrade(lot: Lot): void {
  const c = mk(lot, 5806, '#a9a59c', '#75726b');
  const brick = rgb('#b35a3f'), pale = rgb('#e6d6b6'), metal = rgb('#7f909a'), dark = rgb('#8c4532');
  const t = blk(c, -0.43, -0.14, -0.15, 0.13, 0, 3, { wall: brick, trim: pale, roof: metal, bay: 0.093, piers: true }, 1);
  box(c, -0.44, -0.15, -0.14, 0.14, t, 0.018, pale);
  par(c, -0.44, -0.15, -0.14, 0.14, t + 0.018, pale);
  const gab = box(c, -0.33, 0.104, -0.25, 0.132, t + 0.018, 0.07, pale);
  clockFace(c.f, X(c, -0.29), Z(c, 0.132), 0, 1, Y(c, t + 0.056), 0.026 * c.Hs, c.on);
  box(c, -0.34, 0.098, -0.24, 0.138, gab, 0.012, dark);
  door(c, -0.29, 0.13, 0.08, 0.1, DOOR, true, 0, 0.01);
  const h = blk(c, -0.125, -0.41, 0.43, 0.09, 0, 1, { wall: brick, trim: pale, roof: metal, bay: 0.093, winH: 0.72, blind: [3] }, 2);
  const n = 4, d = 0.5 / n;
  for (let i = 0; i < n; i++) {
    const b0 = -0.41 + i * d, b1 = b0 + d - 0.008;
    slope(c, [[-0.125, h + 0.09, b1], [0.43, h + 0.09, b1], [0.43, h + 0.004, b0], [-0.125, h + 0.004, b0]], metal);
    paint(c, 0.1525, b1, 0, 1, 0.2775, h + 0.002, h + 0.09, dark, 0);
    panes(c, -0.11, 0.415, b1, h + 0.018, h + 0.075, 7, 0.19, GLASS, 0.004);
    tri(c, [[0.43, h + 0.002, b1], [0.43, h + 0.002, b0], [0.43, h + 0.09, b1]], brick);
    tri(c, [[-0.125, h + 0.002, b0], [-0.125, h + 0.002, b1], [-0.125, h + 0.09, b1]], brick);
  }
  door(c, 0.04, 0.09, 0.11, 0.095, rgb('#3f6b73'));
  door(c, 0.3, 0.09, 0.11, 0.095, rgb('#3f6b73'));
  // boiler chimney
  cyl(c, -0.3, -0.31, 0, 0.038, 0.66, dark, 10, 0.027);
  for (const y of [0.5, 0.63]) cyl(c, -0.3, -0.31, y, 0.035, 0.016, pale, 10, 0.034);
  cyl(c, -0.3, -0.31, 0.66, 0.032, 0.014, DARK, 10);
  box(c, -0.41, -0.4, -0.2, -0.23, 0, 0.1, brick, metal);
  // engineering yard: gear monument and timber stacks
  cyl(c, 0.38, 0.14, 0, 0.012, 0.05, DARK, 6);
  cyl(c, 0.38, 0.14, 0.05, 0.036, 0.02, P.gold, 8);
  for (let i = 0; i < 3; i++) box(c, 0.12, 0.11 + i * 0.022, 0.24, 0.126 + i * 0.022, 0, 0.022, P.woodLight);
  court(c, -0.36, 0.19, 0.3, 0.43, rgb('#55707c'));
  sign(c, -0.36, -0.22, 0.13, 0.115, 0.018, GLOW);
  lamp(c, 0.4, 0.4);
  flag(c, -0.41, 0.3);
}

// Real reference: Prairie School campus buildings (Hillside Home School): long brick bands under cantilevered plates.
function schoolPrairie(lot: Lot): void {
  const c = mk(lot, 5807, '#c6bd9f', '#8f8662');
  const brick = rgb('#c38a52'), limest = rgb('#eadfc0'), olive = rgb('#7d8c5e');
  const look: Look = { wall: brick, trim: limest, roof: olive, bay: 0.075, wFrac: 0.82, winH: 0.5 };
  const plate = (a0: number, b0: number, a1: number, b1: number, y: number): number => {
    box(c, a0, b0, a1, b1, y, 0.014, limest);
    return box(c, a0 + 0.016, b0 + 0.016, a1 - 0.016, b1 - 0.016, y + 0.014, 0.022, olive);
  };
  const low = blk(c, -0.42, -0.28, 0.2, 0.06, 0, 1, { ...look, winH: 0.66 }, 1);
  const p1 = plate(-0.465, -0.33, 0.235, 0.14, low);
  const up = blk(c, -0.3, -0.27, 0.08, -0.06, p1, 1, { ...look, bay: 0.063 }, 2);
  plate(-0.36, -0.33, 0.14, 0.01, up);
  const wing = blk(c, 0.25, -0.41, 0.42, -0.02, 0, 2, { ...look, blind: [3] }, 3);
  plate(0.215, -0.455, 0.46, 0.035, wing);
  box(c, -0.19, -0.23, -0.07, -0.13, p1, 0.27, brick);
  box(c, -0.205, -0.245, -0.055, -0.115, p1 + 0.27, 0.022, limest);
  box(c, -0.17, -0.21, -0.09, -0.15, p1 + 0.292, 0.014, DARK);
  // brick piers carrying the deep entry eave, with stone urns
  for (const a of [-0.42, -0.2, 0.02, 0.2]) box(c, a - 0.016, 0.1, a + 0.016, 0.128, 0, low, brick);
  for (const a of [-0.31, -0.09]) {
    box(c, a - 0.07, 0.11, a + 0.07, 0.145, 0, 0.032, brick, limest);
    detail(c.f, () => {
      for (const da of [-0.04, 0, 0.04]) box(c, a + da - 0.015, 0.118, a + da + 0.015, 0.137, 0.032, 0.022, P.hedge);
    });
  }
  door(c, 0.11, 0.06, 0.09, 0.1, rgb('#6a4a32'));
  sign(c, 0.06, 0.17, 0.06, 0.104, 0.014, GLOW);
  court(c, -0.4, 0.2, 0.26, 0.43, rgb('#8a6e5a'));
  box(c, 0.33, 0.13, 0.43, 0.33, 0, 0.018, limest);
  flat(c, 0.342, 0.142, 0.418, 0.318, 0.018, WATER);
  lantern(c, 0.2, 0.135, 0.075);
  lantern(c, -0.42, 0.135, 0.075);
  tree(c, 0.38, 0.4, 0.8, 13);
  tree(c, -0.4, -0.4, 0.8, 14);
}

// Real reference: Felix Candela-style concrete umbrella shells over glazed classrooms.
function schoolUmbrellaShells(lot: Lot): void {
  const c = mk(lot, 5808, '#d5d0c3', '#9d988c');
  const white = rgb('#f3efe4'), coral = rgb('#e0775a'), edge = rgb('#c9c2b0');
  let i = 0;
  for (const b of [-0.29, -0.005]) {
    for (const a of [-0.3, 0, 0.3]) {
      const h = 0.19 + ((i * 2) % 3) * 0.045;
      const col = i % 2 === 0 ? white : coral;
      gbox(c, a - 0.098, b - 0.098, a + 0.098, b + 0.098, 0, 0.14, GLASS, 0.15 + i * 0.01);
      detail(c.f, () => {
        for (const da of [-0.098, 0, 0.098]) box(c, a + da - 0.004, b + 0.098, a + da + 0.004, b + 0.106, 0, 0.14, edge);
      });
      box(c, a - 0.105, b - 0.105, a + 0.105, b + 0.105, 0.14, 0.012, edge);
      cyl(c, a, b, 0.152, 0.022, h - 0.152, edge, 8, 0.03);
      const w = 0.138, top = h + 0.085;
      const corners: XY[] = [[a - w, b + w], [a + w, b + w], [a + w, b - w], [a - w, b - w]];
      for (let k = 0; k < 4; k++) {
        const [p0a, p0b] = corners[k];
        const [p1a, p1b] = corners[(k + 1) % 4];
        tri(c, [[a, h, b], [p0a, top, p0b], [p1a, top, p1b]], k % 2 === 0 ? col : shade(col, 0.9));
        slope(c, [[p0a, top - 0.014, p0b], [p1a, top - 0.014, p1b], [p1a, top, p1b], [p0a, top, p0b]], shade(col, 0.82));
      }
      i++;
    }
  }
  for (const a of [-0.15, 0.15]) box(c, a - 0.02, -0.33, a + 0.02, 0.06, 0, 0.012, coral);
  door(c, 0, 0.093, 0.06, 0.1, coral, false, 0, 0.012);
  sign(c, -0.08, 0.08, 0.093, 0.116, 0.016, GLOW);
  court(c, -0.36, 0.19, 0.36, 0.43, rgb('#4f86a8'));
  lamp(c, -0.42, 0.3);
  lamp(c, 0.42, 0.3);
  // satchel benches and planter beds under the shells, a fence by the court
  detail(c.f, () => {
    for (const a of [-0.3, 0, 0.3]) {
      pane(c, a, -0.388, 0, -1, 0.05, 0.03, 0.1, 0.17, GLASS, 0.004);
      bed(c.f, X(c, a - 0.07), Z(c, -0.43), X(c, a + 0.07), Z(c, -0.405), Y(c, 0), c.wc(white), c.wc(rgb('#5f9a4a')));
    }
    rail(c.f, X(c, -0.36), X(c, -0.08), Y(c, 0), Z(c, 0.165), c.wc(coral));
    rail(c.f, X(c, 0.08), X(c, 0.36), Y(c, 0), Z(c, 0.165), c.wc(coral));
  });
}

// Cluster school of hexagonal classroom pods around a taller commons.
function schoolHexPods(lot: Lot): void {
  const c = mk(lot, 5809, '#b9bfae', '#868d7b');
  const cream = rgb('#e9dfc6'), white = rgb('#f4f1e8');
  const roofs = [rgb('#d9713f'), rgb('#3f8e8a'), rgb('#d8a93a'), rgb('#6a8f4a'), rgb('#a8506a')];
  const R = 0.128, S = 0.111;
  const hex = (a: number, b: number, r: number, s: number): XY[] => [
    [a - r / 2, b + s], [a + r / 2, b + s], [a + r, b], [a + r / 2, b - s], [a - r / 2, b - s], [a - r, b],
  ];
  const cells: Array<[number, number, number]> = [
    [-0.232, -0.31, 2], [0, -0.19, 3], [0.232, -0.31, 1], [-0.232, -0.075, 1], [0.232, -0.075, 2], [0, 0.045, 1],
  ];
  cells.forEach(([a, b, floors], i) => {
    const h = 0.02 + floors * 0.11;
    const pts = hex(a, b, R, S);
    prism(c, pts, 0, h, cream, rgb('#8d8a80'));
    prism(c, hex(a, b, R * 1.07, S * 1.07), h, h + 0.022, white, roofs[i % 5]);
    for (let fl = 0; fl < floors; fl++) {
      const y = 0.03 + fl * 0.11;
      for (const k of [5, 0, 1]) edgePanes(c, pts[k], pts[(k + 1) % 6], y, y + 0.065, 2, 0.28 + ((i + fl) % 4) * 0.08);
    }
    const t = cyl(c, a, b, h + 0.022, 0.05, 0.028, white, 6);
    cyl(c, a, b, t, 0.055, 0.035, roofs[i % 5], 6, 0);
  });
  door(c, 0, 0.045 + S, 0.07, 0.095, rgb('#35606a'), false, 0, 0.012);
  sign(c, -0.05, 0.05, 0.045 + S, 0.1, 0.016, GLOW);
  court(c, -0.38, 0.2, 0.38, 0.43, rgb('#b06a48'));
  tree(c, -0.37, 0.11, 0.8, 15);
  tree(c, 0.37, 0.11, 0.8, 16);
  lamp(c, 0.14, 0.18);
}

// Dense-city school with a running track and sports field on the roof.
function schoolRooftopTrack(lot: Lot): void {
  const c = mk(lot, 5810, '#c4c7c2', '#8b908d');
  const white = rgb('#f0eee8'), teal = rgb('#2f7f86'), clay = rgb('#c4533a'), green = rgb('#5da146');
  const top = blk(c, -0.42, -0.4, 0.42, 0.04, 0, 4, { wall: white, trim: teal, roof: rgb('#a9aba6'), bay: 0.084, wFrac: 0.76, office: true }, 1);
  box(c, -0.435, -0.415, 0.435, 0.055, top, 0.022, teal, rgb('#b8b5ac'));
  const ry = top + 0.022;
  // stadium-shaped track: two straights and two half rounds
  const loop = (ra: number, rb: number): XY[] => {
    const pts: XY[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = Math.PI / 2 - (Math.PI * i) / 8;
      pts.push([0.22 + Math.cos(t) * ra, -0.18 + Math.sin(t) * rb]);
    }
    for (let i = 0; i <= 8; i++) {
      const t = -Math.PI / 2 - (Math.PI * i) / 8;
      pts.push([-0.22 + Math.cos(t) * ra, -0.18 + Math.sin(t) * rb]);
    }
    return pts;
  };
  const band = (o: XY[], n: XY[], lift: number, col: RGB): void => {
    for (let i = 0; i < o.length; i++) {
      const j = (i + 1) % o.length;
      c.f.quad(c.s, [X(c, o[i][0]), Y(c, ry) + lift, Z(c, o[i][1])], [X(c, o[j][0]), Y(c, ry) + lift, Z(c, o[j][1])],
        [X(c, n[j][0]), Y(c, ry) + lift, Z(c, n[j][1])], [X(c, n[i][0]), Y(c, ry) + lift, Z(c, n[i][1])], c.wc(col));
    }
  };
  band(loop(0.19, 0.215), loop(0.11, 0.135), 0.004, clay);
  band(loop(0.164, 0.189), loop(0.156, 0.181), 0.007, CHALK);
  band(loop(0.138, 0.163), loop(0.13, 0.155), 0.007, CHALK);
  flat(c, -0.22, -0.31, 0.22, -0.05, ry, green, 0.004);
  flat(c, -0.006, -0.3, 0.006, -0.06, ry, CHALK, 0.007);
  detail(c.f, () => {
    for (const a of [-0.21, 0.21]) {
      box(c, a - 0.004, -0.215, a + 0.004, -0.205, ry, 0.035, white);
      box(c, a - 0.004, -0.155, a + 0.004, -0.145, ry, 0.035, white);
      box(c, a - 0.005, -0.216, a + 0.005, -0.144, ry + 0.035, 0.006, white);
    }
    for (let i = 0; i <= 12; i++) {
      const a = -0.43 + (0.86 * i) / 12;
      box(c, a - 0.002, -0.411, a + 0.002, -0.405, ry, 0.06, DARK);
      box(c, a - 0.002, 0.045, a + 0.002, 0.051, ry, 0.03, DARK);
    }
    box(c, -0.432, -0.41, 0.432, -0.406, ry + 0.056, 0.006, DARK);
  });
  // stair core with a tall slot window
  const core = box(c, 0.3, -0.01, 0.44, 0.09, 0, ry + 0.11, teal, white);
  pane(c, 0.37, 0.09, 0, 1, 0.03, 0.1, core - 0.035, 0.19);
  box(c, -0.2, 0.04, 0.08, 0.11, 0.125, 0.018, teal, white);
  panes(c, -0.17, 0.05, 0.04, 0.012, 0.105, 4, 0.2, GLASS, 0.012);
  sign(c, -0.14, 0.02, 0.11, 0.128, 0.013, SIGN_BLUE);
  court(c, -0.4, 0.17, 0.3, 0.43, rgb('#3d6e9a'));
  lamp(c, 0.4, 0.3);
  tree(c, -0.42, 0.13, 0.7, 17);
}

// ============================================================================
// HOSPITALS
// ============================================================================

// Real reference: Greek Asklepieion (tholos, healing stoa, sacred spring).
function hospAsklepion(lot: Lot): void {
  const c = mk(lot, 5811, '#c9bb96', '#978861');
  const marble = rgb('#eee8d8'), stone = rgb('#cfc4a8'), tile = rgb('#b9603f'), ochre = rgb('#d9a857');
  // long healing stoa at the back
  box(c, -0.44, -0.44, 0.44, -0.28, 0, 0.028, stone);
  box(c, -0.42, -0.43, 0.42, -0.405, 0.028, 0.18, ochre);
  for (let i = 0; i < 6; i++) door(c, -0.34 + i * 0.136, -0.405, 0.045, 0.095, rgb('#6a4b36'), false, 0.028, 0.004);
  for (let i = 0; i <= 8; i++) cyl(c, -0.4 + i * 0.1, -0.3, 0.028, 0.014, 0.18, marble, 8, 0.011);
  box(c, -0.43, -0.435, 0.43, -0.28, 0.208, 0.028, marble);
  roof(c, -0.43, -0.435, 0.43, -0.28, 0.236, 0.07, tile, { gableWall: marble, trim: marble });
  // round tholos temple
  const ta = -0.21, tb = -0.05;
  cyl(c, ta, tb, 0, 0.17, 0.018, stone, 16);
  cyl(c, ta, tb, 0.018, 0.155, 0.018, marble, 16);
  cyl(c, ta, tb, 0.036, 0.075, 0.17, ochre, 12);
  door(c, ta, tb + 0.077, 0.05, 0.11, rgb('#3f2f24'), true, 0.036, 0.004);
  for (let i = 0; i < 12; i++) {
    const t = ((i + 0.5) / 12) * Math.PI * 2;
    cyl(c, ta + Math.cos(t) * 0.133, tb + Math.sin(t) * 0.133, 0.036, 0.012, 0.18, marble, 7, 0.01);
  }
  cyl(c, ta, tb, 0.216, 0.15, 0.03, marble, 16);
  cyl(c, ta, tb, 0.246, 0.168, 0.115, tile, 16, 0.016);
  cyl(c, ta, tb, 0.361, 0.018, 0.045, P.gold, 8, 0.004);
  // abaton: the sleeping house for patients
  const t = blk(c, 0.08, -0.23, 0.42, -0.06, 0, 1, { wall: marble, trim: stone, roof: tile, wFrac: 0.4, winH: 0.7 }, 1);
  roof(c, 0.08, -0.23, 0.42, -0.06, t, 0.075, tile, { gableWall: marble, trim: stone });
  cross(c, 0.25, -0.06, 0.082, 0.036);
  door(c, 0.14, -0.06, 0.05, 0.085, rgb('#5a3d2c'), true);
  // sacred spring
  box(c, 0.07, 0.005, 0.38, 0.135, 0, 0.022, marble);
  flat(c, 0.09, 0.022, 0.36, 0.118, 0.022, WATER);
  if (c.on) c.f.flat(c.e, X(c, 0.2), Z(c, 0.055), X(c, 0.25), Z(c, 0.085), Y(c, 0.022) + 0.0055, rgb('#8fdcf0'), 2.55);
  // rod of Asclepius on a plinth
  box(c, -0.01, 0.06, 0.03, 0.1, 0, 0.03, stone);
  box(c, 0.006, 0.076, 0.014, 0.084, 0.03, 0.14, P.wood);
  for (let i = 0; i < 3; i++) box(c, i % 2 === 0 ? -0.004 : 0.012, 0.072, i % 2 === 0 ? 0.008 : 0.024, 0.088, 0.055 + i * 0.033, 0.013, rgb('#5d8a46'));
  ambulanceLane(c, 0.2, 0.42);
  brazier(c.f, X(c, -0.39), Z(c, 0.13), c.py, 1, c.on);
  brazier(c.f, X(c, -0.04), Z(c, 0.15), c.py, 1, c.on);
  tree(c, -0.41, -0.17, 1.0, 18, true);
  tree(c, 0.42, 0.16, 0.6, 19, true);
}

// Real reference: Nur al-Din Bimaristan, Damascus (striped portal under a honeycomb muqarnas dome, iwan court).
function hospBimaristan(lot: Lot): void {
  const c = mk(lot, 5812, '#c7b595', '#948363');
  const buff = rgb('#e2cfa6'), black = rgb('#5c5a58'), lead = rgb('#8b969c'), tile = rgb('#2f8f8a');
  const look: Look = { wall: buff, trim: black, roof: rgb('#bba985'), wFrac: 0.34, winH: 0.66 };
  const stripes = (a0: number, b0: number, a1: number, b1: number, from: number, n: number): void => {
    for (let i = 0; i < n; i++) ringBand(c.f, X(c, a0), Z(c, b0), X(c, a1), Z(c, b1), Y(c, from + i * 0.03), 0.009 * c.Hs, 0.008, c.wc(black));
  };
  // entrance range
  const fr = box(c, -0.4, -0.08, 0.4, 0.09, 0, 0.17, buff);
  stripes(-0.4, -0.08, 0.4, 0.09, 0.013, 2);
  stripes(-0.4, -0.08, 0.4, 0.09, 0.135, 1);
  for (let i = 0; i < 6; i++) {
    const a = i < 3 ? -0.34 + i * 0.08 : 0.18 + (i - 3) * 0.08;
    pane(c, a, 0.09, 0, 1, 0.018, 0.075, 0.125, 0.3 + i * 0.04, GLASS_DEEP, 0.01);
  }
  par(c, -0.4, -0.08, 0.4, 0.09, fr, buff, rgb('#a99a7a'));
  // portal and honeycomb dome
  const pt = box(c, -0.11, 0.03, 0.11, 0.13, 0, 0.29, buff);
  box(c, -0.12, 0.022, 0.12, 0.138, pt, 0.018, black, buff);
  for (let i = 0; i < 4; i++) paint(c, 0, 0.13, 0, 1, 0.108, 0.19 + i * 0.026, 0.199 + i * 0.026, black, 0.004);
  door(c, 0, 0.13, 0.13, 0.22, rgb('#4b3a2e'), true, 0, 0.009);
  door(c, 0, 0.13, 0.065, 0.12, rgb('#1f5f5c'), true, 0, 0.013);
  let y = fr;
  for (let i = 0; i < 7; i++) {
    const r = 0.11 - i * 0.0135;
    cyl(c, 0, -0.045, y, r, 0.04, i % 2 === 0 ? buff : shade(buff, 0.82), 8, r * 0.86);
    y += 0.04;
  }
  y = dome(c, 0, -0.045, y, 0.026, tile, 1.3, 8);
  cyl(c, 0, -0.045, y - 0.008, 0.004, 0.05, P.gold, 4, 0.001);
  // side wards, each with two small leaded domes
  for (const [a0, a1] of [[-0.41, -0.24], [0.24, 0.41]] as XY[]) {
    const t = blk(c, a0, -0.41, a1, -0.1, 0, 1, { ...look, blind: [2] }, a0 < 0 ? 1 : 2);
    par(c, a0, -0.41, a1, -0.1, t, buff, rgb('#a99a7a'));
    for (const b of [-0.33, -0.18]) {
      const d = cyl(c, (a0 + a1) / 2, b, t, 0.062, 0.028, buff, 8);
      dome(c, (a0 + a1) / 2, b, d, 0.058, lead, 0.9, 10);
    }
  }
  // great iwan at the back of the court
  const iw = box(c, -0.18, -0.44, 0.18, -0.34, 0, 0.26, buff);
  box(c, -0.19, -0.447, 0.19, -0.333, iw, 0.018, black, buff);
  door(c, 0, -0.34, 0.19, 0.22, rgb('#5b4636'), true, 0, 0.005);
  door(c, 0, -0.34, 0.11, 0.15, tile, true, 0, 0.009);
  box(c, -0.11, -0.28, 0.11, -0.14, 0, 0.02, black);
  flat(c, -0.09, -0.262, 0.09, -0.158, 0.02, WATER);
  cyl(c, 0, -0.21, 0.02, 0.014, 0.04, buff, 8);
  cross(c, -0.21, 0.09, 0.155, 0.032);
  ambulanceLane(c, 0.19, 0.42);
  lantern(c, -0.13, 0.142, 0.11);
  lantern(c, 0.13, 0.142, 0.11);
  tree(c, -0.18, -0.21, 0.7, 20, true);
  tree(c, 0.18, -0.21, 0.7, 21, true);
}

// Apothecary's house with a knot-garden of healing herbs and a glazed still-house.
function hospPhysicGarden(lot: Lot): void {
  const c = mk(lot, 5813, '#c3b68f', '#8d8260');
  const plaster = rgb('#efe4c6'), timber = rgb('#5f4433'), tile = rgb('#a4553a'), earth = rgb('#7d5c3e');
  const g = blk(c, -0.43, -0.4, -0.17, 0.02, 0, 1, { wall: rgb('#b7a98e'), trim: plaster, roof: tile, wFrac: 0.42 }, 1);
  box(c, -0.445, -0.415, -0.155, 0.035, g, 0.016, timber);
  const u = blk(c, -0.435, -0.405, -0.165, 0.025, g + 0.016, 1, { wall: plaster, trim: timber, roof: tile, wFrac: 0.44 }, 2);
  for (const a of [-0.43, -0.3, -0.17]) paint(c, a, 0.025, 0, 1, 0.006, g + 0.016, u, timber, 0.012);
  const rt = roof(c, -0.435, -0.405, -0.165, 0.025, u, 0.2, tile, { ridgeU: false, gableWall: plaster, trim: timber });
  pane(c, -0.3, 0.025, 0, 1, 0.028, u + 0.025, u + 0.085, 0.45, GLASS, 0.012);
  box(c, -0.38, -0.3, -0.34, -0.26, u, rt - u + 0.06, rgb('#9c5240'));
  box(c, -0.388, -0.308, -0.332, -0.252, rt + 0.06, 0.014, plaster);
  door(c, -0.3, 0.02, 0.07, 0.095, rgb('#3f5a3a'), true);
  cross(c, -0.22, 0.02, 0.075, 0.03);
  // nine herb beds
  const herbs = [rgb('#4f8a3c'), rgb('#8a6fb0'), rgb('#c9b23a'), rgb('#6ea06a'), rgb('#b8506a'), rgb('#3f7c35'), rgb('#d8823a'), rgb('#7a9f45'), rgb('#5f86a8')];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const a = -0.09 + i * 0.165, b = -0.22 + j * 0.115;
      box(c, a, b, a + 0.125, b + 0.08, 0, 0.022, earth);
      const col = herbs[(i * 3 + j) % 9];
      for (let k = 0; k < 3; k++) box(c, a + 0.012 + k * 0.036, b + 0.012, a + 0.04 + k * 0.036, b + 0.068, 0.022, 0.018 + ((i + j + k) % 3) * 0.008, col);
    }
  }
  cyl(c, 0.146, -0.012, 0, 0.012, 0.06, plaster, 6);
  cyl(c, 0.146, -0.012, 0.06, 0.026, 0.008, P.gold, 8);
  // glazed still-house with a brick back wall
  box(c, 0.13, -0.44, 0.43, -0.415, 0, 0.17, rgb('#a85a44'), plaster);
  gbox(c, 0.14, -0.41, 0.42, -0.29, 0, 0.11, GLASS, 0.2);
  roof(c, 0.14, -0.41, 0.42, -0.29, 0.11, 0.07, rgb('#8fb4bc'), { gableWall: rgb('#a8c8cc'), trim: plaster });
  // open drying shed with bunches hung from the beam
  for (const a of [-0.11, 0.09]) box(c, a - 0.008, -0.31, a + 0.008, -0.294, 0, 0.13, timber);
  box(c, -0.12, -0.32, 0.1, -0.285, 0.13, 0.014, timber);
  slope(c, [[-0.13, 0.145, -0.27], [0.11, 0.145, -0.27], [0.11, 0.215, -0.42], [-0.13, 0.215, -0.42]], rgb('#b89a58'));
  for (let i = 0; i < 5; i++) box(c, -0.085 + i * 0.038, -0.309, -0.065 + i * 0.038, -0.295, 0.072, 0.052, herbs[(i * 2) % 9]);
  ambulanceLane(c, 0.18, 0.42);
  lantern(c, -0.19, 0.035, 0.09);
  lamp(c, 0.43, 0.13);
  detail(c.f, () => {
    for (let i = 0; i <= 14; i++) box(c, -0.11 + i * 0.038, 0.14, -0.104 + i * 0.038, 0.148, 0, 0.045, timber);
    box(c, -0.11, 0.142, 0.43, 0.146, 0.03, 0.006, timber);
  });
  tree(c, 0.42, -0.21, 0.6, 22);
}

// Real reference: Renaissance cross-plan hospitals (Ospedale Maggiore, Milan; Santa Maria Nuova).
function hospCrossWard(lot: Lot): void {
  const c = mk(lot, 5814, '#bdb6a5', '#8a8373');
  const brick = rgb('#bd5f43'), stone = rgb('#ede3cb'), tile = rgb('#a84e35'), lead = rgb('#8d979d');
  const look: Look = { wall: brick, trim: stone, roof: tile, bay: 0.085, wFrac: 0.42, winH: 0.7 };
  const cb = -0.15;
  const arms: Array<[number, number, number, number, boolean, number]> = [
    [-0.09, -0.44, 0.09, -0.265, false, 0], [-0.09, -0.035, 0.09, 0.13, false, 2], [-0.435, -0.235, -0.115, -0.065, true, 1], [0.115, -0.235, 0.435, -0.065, true, 3],
  ];
  arms.forEach(([a0, b0, a1, b1, alongA, blind], i) => {
    const inner = i === 0 ? 0 : i === 1 ? 2 : i === 2 ? 1 : 3;
    const t = blk(c, a0, b0, a1, b1, 0, 2, { ...look, blind: [inner] }, blind + 1);
    roof(c, a0, b0, a1, b1, t, 0.095, tile, { ridgeU: alongA, gableWall: brick, trim: stone });
  });
  // crossing: octagonal drum and lantern
  const oct = (r: number): XY[] => {
    const k = r * 0.414;
    return [[-k, cb + r], [k, cb + r], [r, cb + k], [r, cb - k], [k, cb - r], [-k, cb - r], [-r, cb - k], [-r, cb + k]];
  };
  prism(c, oct(0.13), 0, 0.39, brick, stone);
  prism(c, oct(0.142), 0.39, 0.415, stone, stone);
  const o = oct(0.13);
  for (const k of [6, 7, 0, 1, 2]) edgePanes(c, o[k], o[(k + 1) % 8], 0.305, 0.365, 1, 0.34 + k * 0.03, 0.005);
  cyl(c, 0, cb, 0.415, 0.125, 0.085, tile, 8, 0.055);
  cyl(c, 0, cb, 0.5, 0.05, 0.07, stone, 8);
  for (const a of [-0.022, 0.022]) pane(c, a, cb + 0.048, 0, 1, 0.012, 0.512, 0.556, 0.5, GLASS_DEEP, 0.004);
  cyl(c, 0, cb, 0.57, 0.058, 0.012, stone, 8);
  const d = dome(c, 0, cb, 0.582, 0.05, lead, 1.2, 8);
  box(c, -0.003, cb - 0.003, 0.003, cb + 0.003, d - 0.006, 0.06, P.gold);
  box(c, -0.014, cb - 0.003, -0.004, cb + 0.003, d + 0.03, 0.006, P.gold);
  box(c, 0.004, cb - 0.003, 0.014, cb + 0.003, d + 0.03, 0.006, P.gold);
  // front arm: arched entrance
  door(c, 0, 0.13, 0.07, 0.11, rgb('#3f2d22'), true, 0, 0.012);
  cross(c, 0, 0.13, 0.17, 0.042);
  // cloister courts in the four angles
  for (const a of [-0.27, 0.27]) {
    for (const b of [-0.34, 0.045]) {
      lawn(c.f, X(c, a - 0.13), Z(c, b - 0.075), X(c, a + 0.13), Z(c, b + 0.075), c.wc(P.lawn), c.py);
      cyl(c, a, b, 0.008, 0.022, 0.02, stone, 8);
    }
    box(c, a - 0.155, 0.135, a + 0.155, 0.15, 0, 0.055, brick, stone);
  }
  ambulanceLane(c, 0.2, 0.42);
  lantern(c, -0.06, 0.142, 0.09);
  lantern(c, 0.06, 0.142, 0.09);
  tree(c, -0.34, -0.34, 0.75, 23);
  tree(c, 0.34, -0.34, 0.75, 24);
  tree(c, -0.34, 0.05, 0.75, 25);
}

// Radial-plan hospital: ward wings spoking out from an octagonal supervision hall.
function hospRadialStar(lot: Lot): void {
  const c = mk(lot, 5815, '#aeb39c', '#7f836e');
  const wall = rgb('#e6c98f'), stone = rgb('#f2ead6'), slate = rgb('#5d7186'), base = rgb('#9b8f7c');
  const cb = -0.11;
  [180, 232, 270, 308, 0].forEach((deg, i) => {
    const t = (deg * Math.PI) / 180;
    const da = Math.cos(t), db = Math.sin(t);
    const pa = -db * 0.058, pb = da * 0.058;
    const len = deg === 270 ? 0.325 : 0.355;
    const sa = da * 0.09, sb = cb + db * 0.09, ea = da * len, eb = cb + db * len;
    const pts: XY[] = [[sa + pa, sb + pb], [ea + pa, eb + pb], [ea - pa, eb - pb], [sa - pa, sb - pb]];
    prism(c, pts, 0, 0.035, base, base);
    prism(c, pts, 0.035, 0.22, wall, stone);
    for (const y of [0.06, 0.145]) {
      edgePanes(c, pts[0], pts[1], y, y + 0.05, 4, 0.27 + ((i * 2) % 5) * 0.06);
      edgePanes(c, pts[2], pts[3], y, y + 0.05, 4, 0.55);
      edgePanes(c, pts[1], pts[2], y, y + 0.05, 2, 0.33);
    }
    // ridged roof along the wing, a touch wider than the walls
    const wa = pa * 1.14, wb = pb * 1.14;
    const y0 = 0.22, y1 = 0.285;
    slope(c, [[sa + wa, y0, sb + wb], [ea + wa, y0, eb + wb], [ea, y1, eb], [sa, y1, sb]], slate);
    slope(c, [[sa, y1, sb], [ea, y1, eb], [ea - wa, y0, eb - wb], [sa - wa, y0, sb - wb]], shade(slate, 0.86));
    tri(c, [[ea + wa, y0, eb + wb], [ea - wa, y0, eb - wb], [ea, y1, eb]], stone);
    cyl(c, sa + (ea - sa) * 0.55, sb + (eb - sb) * 0.55, y1 - 0.008, 0.012, 0.03, stone, 6);
    cyl(c, sa + (ea - sa) * 0.55, sb + (eb - sb) * 0.55, y1 + 0.022, 0.018, 0.02, slate, 6, 0);
  });
  const oct = (r: number): XY[] => {
    const k = r * 0.414;
    return [[-k, cb + r], [k, cb + r], [r, cb + k], [r, cb - k], [k, cb - r], [-k, cb - r], [-r, cb - k], [-r, cb + k]];
  };
  prism(c, oct(0.125), 0, 0.37, wall, stone);
  prism(c, oct(0.14), 0.37, 0.395, stone, stone);
  const o = oct(0.125);
  for (let k = 0; k < 8; k++) edgePanes(c, o[k], o[(k + 1) % 8], 0.3, 0.352, 1, 0.3 + (k % 4) * 0.09, 0.005);
  cyl(c, 0, cb, 0.395, 0.13, 0.09, slate, 8, 0.045);
  cyl(c, 0, cb, 0.485, 0.042, 0.075, stone, 8);
  pane(c, 0, cb + 0.04, 0, 1, 0.015, 0.497, 0.545, 0.5, GLASS_DEEP, 0.004);
  cyl(c, 0, cb, 0.56, 0.055, 0.075, slate, 8, 0);
  // entrance pavilion
  const t = blk(c, -0.085, 0.02, 0.085, 0.13, 0, 2, { wall: stone, trim: base, roof: slate, bay: 0.085, blind: [2] }, 1);
  par(c, -0.085, 0.02, 0.085, 0.13, t, stone);
  door(c, 0, 0.13, 0.07, 0.095, rgb('#35606a'), false, 0, 0.012);
  cross(c, 0, 0.13, 0.165, 0.048);
  ambulanceLane(c, 0.2, 0.42);
  lamp(c, -0.2, 0.13);
  lamp(c, 0.2, 0.13);
  for (const [a, b, k] of [[-0.39, 0.06, 26], [0.39, 0.06, 27], [-0.39, -0.39, 28], [0.39, -0.39, 29]] as Array<[number, number, number]>) tree(c, a, b, 0.85, k);
}

// Arts-and-Crafts cottage hospital: tile-hung gables, a day-room veranda and tall ribbed chimneys.
function hospCottage(lot: Lot): void {
  const c = mk(lot, 5816, '#b7bd94', '#84885f');
  const brick = rgb('#aa5a42'), hung = rgb('#c97750'), tile = rgb('#7c4033'), white = rgb('#f4efe0');
  const g = blk(c, -0.37, -0.33, 0.1, -0.05, 0, 1, { wall: brick, trim: white, roof: tile, wFrac: 0.5, winH: 0.68 }, 1);
  const u = blk(c, -0.378, -0.338, 0.108, -0.042, g, 1, { wall: hung, trim: white, roof: tile, wFrac: 0.46, winH: 0.55 }, 2);
  roof(c, -0.378, -0.338, 0.108, -0.042, u, 0.15, tile, { gableWall: hung, trim: white, overhang: 0.02 });
  for (const a of [-0.25, -0.06]) {
    const t = box(c, a - 0.05, -0.09, a + 0.05, -0.028, u, 0.065, white);
    pane(c, a, -0.028, 0, 1, 0.03, u + 0.012, t - 0.01, 0.42);
    roof(c, a - 0.056, -0.14, a + 0.056, -0.026, t, 0.06, tile, { ridgeU: false, gableWall: white, trim: white });
  }
  const w = blk(c, 0.13, -0.39, 0.42, 0.075, 0, 2, { wall: brick, trim: white, roof: tile, wFrac: 0.46, blind: [3] }, 3);
  const wr = roof(c, 0.13, -0.39, 0.42, 0.075, w, 0.18, tile, { ridgeU: false, gableWall: white, trim: white, overhang: 0.02 });
  for (const a of [0.21, 0.275, 0.34]) paint(c, a, 0.075, 0, 1, 0.006, w, w + 0.075, rgb('#6a4a36'), 0.014);
  // tall chimneys
  for (const [a, b, h] of [[-0.33, -0.2, 0.52], [0.02, -0.2, 0.5], [0.28, -0.29, wr + 0.11]] as Array<[number, number, number]>) {
    box(c, a - 0.022, b - 0.022, a + 0.022, b + 0.022, 0, h, brick);
    box(c, a - 0.029, b - 0.029, a + 0.029, b + 0.029, h, 0.018, white);
    for (const da of [-0.01, 0.01]) cyl(c, a + da, b, h + 0.018, 0.007, 0.03, P.terracotta, 6);
  }
  // day-room veranda
  box(c, -0.36, -0.04, 0.09, 0.07, 0, 0.016, rgb('#c9b99a'));
  for (let i = 0; i <= 4; i++) box(c, -0.35 + i * 0.105, 0.052, -0.338 + i * 0.105, 0.064, 0.016, 0.085, white);
  slope(c, [[-0.375, 0.1, 0.085], [0.105, 0.1, 0.085], [0.105, 0.145, -0.042], [-0.375, 0.145, -0.042]], rgb('#8f4c3a'));
  detail(c.f, () => {
    for (const a of [-0.29, -0.19, 0.0]) {
      box(c, a - 0.022, -0.005, a + 0.022, 0.025, 0.016, 0.018, white);
      box(c, a - 0.022, -0.02, a + 0.022, -0.006, 0.016, 0.042, rgb('#4a7a5a'));
    }
  });
  door(c, -0.1, -0.042, 0.07, 0.092, rgb('#3f5f4a'), true, 0.016);
  cross(c, 0.275, 0.075, 0.165, 0.038);
  door(c, 0.275, 0.075, 0.07, 0.095, rgb('#3f5f4a'), true, 0, 0.012);
  for (let i = 0; i < 6; i++) box(c, -0.38 + i * 0.08, 0.11, -0.33 + i * 0.08, 0.145, 0, 0.022, i % 2 === 0 ? rgb('#c4506a') : rgb('#d9a83a'));
  ambulanceLane(c, 0.2, 0.42);
  lantern(c, 0.21, 0.09, 0.09);
  lamp(c, 0.4, 0.14);
  tree(c, -0.41, -0.42, 0.9, 30);
  tree(c, -0.02, -0.41, 0.8, 31);
}

// Tropical hospital on stilts: wrap-round verandas under one vast hipped roof with a louvred ridge vent.
function hospTropicalVeranda(lot: Lot): void {
  const c = mk(lot, 5817, '#a9b27a', '#7b8456');
  const white = rgb('#f3efe0'), green = rgb('#3f7a68'), iron = rgb('#c4553f'), wood = rgb('#a77e55');
  for (let i = 0; i <= 6; i++) for (const b of [-0.37, -0.14, 0.09]) box(c, -0.425 + i * 0.14, b - 0.012, -0.405 + i * 0.14, b + 0.008, 0, 0.085, rgb('#8d8778'));
  box(c, -0.44, -0.39, 0.44, 0.105, 0.085, 0.022, wood, rgb('#c29a6c'));
  const t = blk(c, -0.34, -0.31, 0.34, 0.015, 0.107, 2, { wall: white, trim: green, roof: iron, bay: 0.097, wFrac: 0.6, winH: 0.74 }, 1);
  const mid = 0.107 + FLOOR_H + 0.004;
  box(c, -0.425, -0.375, 0.425, -0.318, mid, 0.012, green);
  box(c, -0.425, 0.022, 0.425, 0.092, mid, 0.012, green);
  box(c, -0.425, -0.317, -0.348, 0.021, mid, 0.012, green);
  box(c, 0.348, -0.317, 0.425, 0.021, mid, 0.012, green);
  for (let i = 0; i <= 8; i++) {
    const a = -0.415 + i * 0.10375;
    box(c, a - 0.006, 0.078, a + 0.006, 0.09, 0.107, t - 0.107, white);
    box(c, a - 0.006, -0.372, a + 0.006, -0.36, 0.107, t - 0.107, white);
  }
  detail(c.f, () => {
    for (const y of [0.152, mid + 0.047]) box(c, -0.42, 0.093, 0.42, 0.099, y, 0.008, white);
    for (let i = 0; i <= 32; i++) {
      const a = -0.415 + i * 0.0259;
      box(c, a - 0.002, 0.0945, a + 0.002, 0.0975, 0.107, 0.045, white);
      box(c, a - 0.002, 0.0945, a + 0.002, 0.0975, mid + 0.012, 0.035, white);
    }
  });
  box(c, -0.438, -0.388, 0.438, 0.103, t, 0.014, white);
  const r = roof(c, -0.44, -0.39, 0.44, 0.105, t + 0.014, 0.17, iron, { kind: 'hip', trim: white, overhang: 0.02 });
  const v0 = r - 0.035;
  gbox(c, -0.14, -0.185, 0.14, -0.1, v0, 0.07, GLASS_DEEP, 0.3);
  for (let i = 0; i <= 4; i++) box(c, -0.148 + i * 0.07, -0.19, -0.132 + i * 0.07, -0.095, v0, 0.066, white);
  roof(c, -0.165, -0.205, 0.165, -0.08, v0 + 0.07, 0.06, iron, { kind: 'hip', trim: white });
  // front steps and ramp
  for (let i = 0; i < 4; i++) box(c, -0.09, 0.108 + i * 0.022, 0.09, 0.128 + i * 0.022, 0, 0.085 - i * 0.021, rgb('#cfc8b6'));
  door(c, 0, 0.015, 0.08, 0.09, green, false, 0.107, 0.012);
  cross(c, 0, 0.092, t - 0.035, 0.038);
  ambulanceLane(c, 0.22, 0.43);
  // palms
  for (const [a, b] of [[-0.41, 0.16], [0.41, 0.16], [0.26, 0.17]] as XY[]) {
    cyl(c, a, b, 0, 0.012, 0.27, rgb('#8a6b47'), 6, 0.008);
    for (let k = 0; k < 6; k++) {
      const q = (k / 6) * Math.PI * 2 + a * 9;
      const ea = Math.cos(q) * 0.075, eb = Math.sin(q) * 0.04;
      tri(c, [[a, 0.285, b], [a + ea - eb * 0.3, 0.245, b + eb + ea * 0.12], [a + ea + eb * 0.3, 0.245, b + eb - ea * 0.12]], rgb('#4f8f3f'));
      tri(c, [[a, 0.285, b], [a + ea + eb * 0.3, 0.245, b + eb - ea * 0.12], [a + ea - eb * 0.3, 0.245, b + eb + ea * 0.12]], rgb('#3f7a34'));
    }
  }
  lantern(c, -0.11, 0.11, 0.11);
  lantern(c, 0.11, 0.11, 0.11);
}

// Real reference: Prentice Women's Hospital, Chicago (quatrefoil concrete tower cantilevered over a podium).
function hospCloverleaf(lot: Lot): void {
  const c = mk(lot, 5818, '#b9b8b0', '#85847c');
  const conc = rgb('#cdc7b8'), dark = rgb('#8f8a7e'), lt = rgb('#e2ddd0');
  const p = blk(c, -0.43, -0.36, 0.43, 0.09, 0, 2, { wall: dark, trim: lt, roof: conc, bay: 0.094, wFrac: 0.82, winH: 0.5, office: true }, 1);
  box(c, -0.44, -0.37, 0.44, 0.1, p, 0.02, lt);
  par(c, -0.44, -0.37, 0.44, 0.1, p + 0.02, lt, rgb('#7d7a72'));
  const cb = -0.135;
  cyl(c, 0, cb, p + 0.02, 0.075, 0.118, conc, 10, 0.095);
  const y0 = p + 0.15;
  const lobes: Array<[number, number, number]> = [[-1, 1, 0], [1, 1, 1], [1, -1, 2], [-1, -1, 3]];
  for (const [sa, sb, i] of lobes) {
    const a = sa * 0.093, b = cb + sb * 0.093;
    const h = 0.36 + i * 0.006;
    cyl(c, a, b, y0 - 0.025 - i * 0.003, 0.08, 0.025, dark, 16, 0.118);
    cyl(c, a, b, y0, 0.118, h, conc, 16);
    cyl(c, a, b, y0 + h, 0.124, 0.016, lt, 16);
    cyl(c, a, b, y0 + h + 0.016, 0.09, 0.008, dark, 12);
    // rows of oval windows round the outward face of each lobe
    const out = Math.atan2(sb, sa);
    for (let row = 0; row < 4; row++) {
      for (let k = -2; k <= 2; k++) {
        const q = out + (k + (row % 2) * 0.5) * 0.52;
        const nu = Math.cos(q), nv = Math.sin(q);
        const u = X(c, a) + nu * 0.119 * c.K, v = Z(c, b) + nv * 0.119 * c.K;
        const y = Y(c, y0 + 0.05 + row * 0.085);
        const tu = nv, tv = -nu;
        const rw = 0.019 * c.K, rh = 0.027 * c.Hs;
        const col = dayGlassTint(GLASS_DEEP, WARM_LIT, c.on, 0.15);
        const e = c.on ? 0.24 + ((row * 3 + k + 9 + i) % 6) * 0.1 : 0;
        for (let s = 0; s < 8; s++) {
          const q0 = (s / 8) * Math.PI * 2, q1 = ((s + 1) / 8) * Math.PI * 2;
          c.f.tri(c.g, [u, y, v], [u + tu * Math.cos(q0) * rw, y + Math.sin(q0) * rh, v + tv * Math.cos(q0) * rw], [u + tu * Math.cos(q1) * rw, y + Math.sin(q1) * rh, v + tv * Math.cos(q1) * rw], col, e);
        }
      }
    }
  }
  box(c, -0.05, cb - 0.05, 0.05, cb + 0.05, y0 + 0.36, 0.11, dark, lt);
  detail(c.f, () => {
    hvac(c.f, X(c, -0.33), Z(c, -0.27), Y(c, p + 0.02) + 0.004, 0.09, 0.07, 0.04);
    hvac(c.f, X(c, 0.33), Z(c, -0.27), Y(c, p + 0.02) + 0.004, 0.09, 0.07, 0.04);
  });
  box(c, -0.17, 0.092, 0.17, 0.165, 0.11, 0.018, lt);
  for (const a of [-0.16, 0.16]) cyl(c, a, 0.155, 0, 0.008, 0.11, dark, 8);
  panes(c, -0.12, 0.12, 0.09, 0.012, 0.095, 4, 0.2, GLASS, 0.014);
  sign(c, -0.11, 0.11, 0.165, 0.11, 0.016, SIGN_ROSE);
  cross(c, 0.3, 0.09, 0.15, 0.046);
  ambulanceLane(c, 0.22, 0.43);
  lamp(c, -0.41, 0.17);
  tree(c, -0.31, 0.16, 0.75, 32);
}

// Real reference: Khoo Teck Puat Hospital, Singapore (stepped wings draped with planting around a water court).
function hospGardenTerrace(lot: Lot): void {
  const c = mk(lot, 5819, '#c3cbbd', '#8d998a');
  const white = rgb('#eef0e8'), fin = rgb('#9fb6b0'), leaf = rgb('#3f8a3f'), leafHi = rgb('#67ad48'), deck = rgb('#b88e62');
  const look: Look = { wall: white, trim: fin, roof: rgb('#aab5aa'), bay: 0.072, wFrac: 0.84, winH: 0.58, office: true };
  for (const side of [-1, 1]) {
    let y = 0;
    for (let i = 0; i < 4; i++) {
      const inner = side * (0.145 + i * 0.022);
      const outer = side * 0.43;
      const a0 = Math.min(inner, outer), a1 = Math.max(inner, outer);
      const b1 = 0.09 - i * 0.085;
      const t = blk(c, a0, -0.4, a1, b1, y, 1, look, i + (side < 0 ? 1 : 6));
      box(c, a0 - 0.012, -0.412, a1 + 0.012, b1 + 0.03, t, 0.016, white);
      // planter trough spilling greenery along each ledge
      box(c, a0 - 0.008, b1 + 0.004, a1 + 0.008, b1 + 0.028, t + 0.016, 0.018, fin);
      for (let k = 0; k < 5; k++) {
        const w = (a1 - a0) / 5;
        const la = a0 + k * w;
        box(c, la + 0.005, b1 + 0.006, la + w - 0.005, b1 + 0.026, t + 0.034, 0.012 + ((k + i) % 3) * 0.007, (k + i) % 2 === 0 ? leaf : leafHi);
        if ((k + i) % 2 === 0) paint(c, la + w / 2, b1 + 0.03, 0, 1, w * 0.3, t - 0.035 - (k % 2) * 0.02, t + 0.006, leaf, 0.004);
      }
      y = t + 0.016;
    }
    par(c, side < 0 ? -0.442 : 0.199, -0.412, side < 0 ? -0.199 : 0.442, -0.162, y, white, rgb('#5f9a44'));
  }
  // lift core linking the wings at the back
  const core = blk(c, -0.11, -0.43, 0.11, -0.28, 0, 4, { ...look, bay: 0.073 }, 12);
  box(c, -0.13, -0.44, 0.13, -0.265, core, 0.018, white);
  slope(c, [[-0.13, core + 0.04, -0.27], [0.13, core + 0.04, -0.27], [0.13, core + 0.095, -0.435], [-0.13, core + 0.095, -0.435]], rgb('#3f5f88'));
  for (const a of [-0.11, 0.11]) box(c, a - 0.006, -0.36, a + 0.006, -0.35, core + 0.018, 0.047, fin);
  // lagoon court with a timber boardwalk
  box(c, -0.125, -0.26, 0.125, 0.11, 0, 0.012, rgb('#8a9a7a'));
  flat(c, -0.11, -0.245, 0.11, 0.095, 0.012, WATER);
  box(c, -0.03, -0.25, 0.03, 0.1, 0.0125, 0.012, deck);
  for (const [a, b] of [[-0.075, -0.18], [0.07, -0.09], [-0.07, 0.03]] as XY[]) {
    cyl(c, a, b, 0.012, 0.032, 0.018, leaf, 8, 0.028);
    cyl(c, a, b, 0.03, 0.02, 0.022, leafHi, 8, 0.006);
  }
  box(c, -0.145, 0.092, 0.145, 0.15, 0.105, 0.016, deck, white);
  for (const a of [-0.135, 0.135]) cyl(c, a, 0.14, 0, 0.007, 0.105, white, 8);
  sign(c, -0.09, 0.09, 0.15, 0.106, 0.014, SIGN_ROSE);
  cross(c, -0.29, 0.09, 0.063, 0.038);
  ambulanceLane(c, 0.2, 0.42);
  lamp(c, -0.42, 0.14);
  lamp(c, 0.42, 0.14);
}

// Ring-shaped healing clinic: every room looks into one round garden.
function hospRingClinic(lot: Lot): void {
  const c = mk(lot, 5820, '#d0d2c4', '#97a08c');
  const white = rgb('#f2f0e8'), wood = rgb('#bd8a58'), rim = rgb('#e3e0d4'), sedum = rgb('#77a84c');
  const n = 24, cb = -0.11;
  const pt = (i: number, r: number): XY => {
    const t = -(i * Math.PI * 2) / n;
    return [Math.cos(t) * r, cb + Math.sin(t) * r];
  };
  const RO = 0.335, RI = 0.19;
  const lo = 0.115, hi = 0.245;
  const ringWall = (p: XY, q: XY, y0: number, y1: number, col: RGB): void => slope(c, [[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], col);
  const gap = (i: number): boolean => i === 17 || i === 18;
  for (let i = 0; i < n; i++) {
    const o0 = pt(i, RO), o1 = pt(i + 1, RO), i0 = pt(i, RI), i1 = pt(i + 1, RI);
    if (!gap(i)) {
      ringWall(o0, o1, 0, lo, wood);
      ringWall(i1, i0, 0, lo, wood);
      edgePanes(c, o0, o1, 0.018, 0.095, 2, 0.26 + ((i * 5) % 7) * 0.08);
      edgePanes(c, i1, i0, 0.018, 0.095, 1, 0.5);
    }
    ringWall(o0, o1, lo, hi, white);
    ringWall(i1, i0, lo, hi, white);
    edgePanes(c, o0, o1, lo + 0.03, hi - 0.03, 2, 0.3 + ((i * 3) % 6) * 0.09);
    edgePanes(c, i1, i0, lo + 0.03, hi - 0.03, 1, 0.44);
    slope(c, [[o0[0], hi, o0[1]], [o1[0], hi, o1[1]], [i1[0], hi, i1[1]], [i0[0], hi, i0[1]]], rim);
    const so0 = pt(i, RO - 0.03), so1 = pt(i + 1, RO - 0.03), si0 = pt(i, RI + 0.028), si1 = pt(i + 1, RI + 0.028);
    slope(c, [[so0[0], hi + 0.012, so0[1]], [so1[0], hi + 0.012, so1[1]], [si1[0], hi + 0.012, si1[1]], [si0[0], hi + 0.012, si0[1]]], i % 3 === 0 ? shade(sedum, 1.14) : sedum);
    ringWall(so0, so1, hi, hi + 0.012, sedum);
    ringWall(si1, si0, hi, hi + 0.012, sedum);
  }
  // soffit edge and end walls at the entrance passage
  for (const i of [17, 19]) {
    const o = pt(i, RO), q = pt(i, RI);
    if (i === 17) ringWall(o, q, 0, lo, wood);
    else ringWall(q, o, 0, lo, wood);
  }
  for (let i = 0; i < 6; i++) {
    const s = pt(i * 4 + 1, 0.262);
    cyl(c, s[0], s[1], hi + 0.012, 0.022, 0.026, white, 8);
    dome(c, s[0], s[1], hi + 0.038, 0.02, rgb('#8fc0d0'), 0.8, 8);
  }
  // garden court
  cyl(c, 0, cb, 0, 0.165, 0.012, rgb('#8cb45c'), 20);
  cyl(c, 0.04, cb + 0.02, 0.012, 0.06, 0.008, rim, 14);
  cyl(c, 0.04, cb + 0.02, 0.02, 0.048, 0.003, WATER, 14);
  tree(c, -0.055, cb - 0.035, 1.5, 33);
  // entrance canopy
  box(c, -0.11, 0.19, 0.11, 0.27, 0.12, 0.016, wood, white);
  for (const a of [-0.1, 0.1]) cyl(c, a, 0.26, 0, 0.007, 0.12, white, 8);
  sign(c, -0.075, 0.075, 0.27, 0.121, 0.014, SIGN_ROSE);
  box(c, -0.022, 0.215, 0.022, 0.235, 0.136, 0.05, white);
  cross(c, 0, 0.228, 0.164, 0.026);
  ambulanceLane(c, 0.3, 0.45);
  for (const [a, b, k] of [[-0.39, 0.17, 34], [0.39, 0.17, 35], [-0.38, -0.4, 36], [0.38, -0.4, 37]] as Array<[number, number, number]>) tree(c, a, b, 0.85, k);
  lamp(c, -0.22, 0.24);
  lamp(c, 0.22, 0.24);
}

// ============================================================================
// FIRE STATIONS
// ============================================================================

// Real reference: the Vigiles barracks of Rome and Ostia (night watch, pump carts, water stores).
function fireVigiles(lot: Lot): void {
  const c = mk(lot, 5821, '#c2ad87', '#8f7c5a');
  const ochre = rgb('#d9a55c'), red = rgb('#a9432f'), stone = rgb('#e3d7ba'), tile = rgb('#b5613c');
  const g = blk(c, -0.42, -0.36, 0.12, 0.02, 0, 1, { wall: red, trim: stone, roof: tile, wFrac: 0.3, blind: [0], winH: 0.5 }, 1);
  const u = blk(c, -0.424, -0.364, 0.124, 0.024, g, 1, { wall: ochre, trim: stone, roof: tile, wFrac: 0.34, winH: 0.55 }, 2);
  roof(c, -0.424, -0.364, 0.124, 0.024, u, 0.085, tile, { kind: 'hip', trim: stone, overhang: 0.02 });
  const bays = [-0.33, -0.15, 0.03];
  for (const a of bays) {
    door(c, a, 0.02, 0.135, g - 0.01, stone, true, 0, 0.008);
    door(c, a, 0.02, 0.105, g - 0.028, rgb('#4a3224'), true, 0, 0.012);
  }
  // square watch tower with an open lookout and signal brazier
  const t = box(c, 0.21, -0.32, 0.39, -0.14, 0, 0.46, ochre);
  box(c, 0.2, -0.33, 0.4, -0.13, 0.17, 0.022, red);
  for (const y of [0.08, 0.26, 0.36]) pane(c, 0.3, -0.14, 0, 1, 0.02, y, y + 0.055, 0.42, GLASS_DEEP, 0.005);
  box(c, 0.195, -0.335, 0.405, -0.125, t, 0.022, stone);
  for (const a of [0.22, 0.38]) for (const b of [-0.31, -0.15]) box(c, a - 0.016, b - 0.016, a + 0.016, b + 0.016, t + 0.022, 0.1, stone);
  brazier(c.f, X(c, 0.3), Z(c, -0.23), Y(c, t + 0.022), 1.1, c.on);
  box(c, 0.195, -0.335, 0.405, -0.125, t + 0.122, 0.02, stone);
  roof(c, 0.2, -0.33, 0.4, -0.13, t + 0.142, 0.085, tile, { kind: 'hip', trim: stone });
  // cistern, amphorae and a rack of leather buckets
  cyl(c, 0.3, 0.03, 0, 0.085, 0.045, stone, 14);
  cyl(c, 0.3, 0.03, 0.045, 0.068, 0.003, WATER, 14);
  for (const a of [0.18, 0.425]) box(c, a - 0.006, -0.08, a + 0.006, -0.068, 0, 0.08, P.wood);
  box(c, 0.17, -0.08, 0.435, -0.068, 0.08, 0.009, P.wood);
  detail(c.f, () => {
    for (let i = 0; i < 6; i++) cyl(c, 0.2 + i * 0.04, -0.074, 0.048, 0.012, 0.03, rgb('#8a5434'), 7, 0.015);
    for (let i = 0; i < 4; i++) {
      cyl(c, -0.44 + 0.0, -0.28 + i * 0.07, 0, 0.01, 0.05, tile, 7, 0.015);
      cyl(c, -0.44, -0.28 + i * 0.07, 0.05, 0.007, 0.016, tile, 7);
    }
  });
  sign(c, -0.27, -0.03, 0.024, g + 0.004, 0.013, GLOW);
  fireYard(c, bays, 0.072, 0.04, 'cart');
  lantern(c, -0.425, 0.045, 0.085);
  lantern(c, 0.125, 0.045, 0.085);
  tree(c, 0.42, -0.4, 0.8, 38, true);
  flag(c, 0.4, 0.17, 0.2);
}

// Real reference: Edo-period hinomi-yagura fire lookouts and kura storehouses.
function fireEdoLookout(lot: Lot): void {
  const c = mk(lot, 5822, '#bcae8f', '#877a5e');
  const plaster = rgb('#f1ede1'), tile = rgb('#525d6b'), wood = rgb('#6b4630'), lacquer = rgb('#b23b2e');
  const g = blk(c, -0.42, -0.36, 0.0, -0.01, 0, 2, { wall: plaster, trim: wood, roof: tile, bay: 0.14, wFrac: 0.3, winH: 0.45, blind: [0] }, 1);
  roof(c, -0.44, -0.38, 0.02, 0.01, g, 0.14, tile, { gableWall: plaster, trim: tile, overhang: 0.02 });
  // namako wall: dark tiled dado with white diagonal joints
  paint(c, -0.21, -0.01, 0, 1, 0.21, 0.028, 0.085, rgb('#4c525c'), 0.008);
  for (let i = 0; i < 9; i++) {
    const a = -0.4 + i * 0.044;
    slope(c, [[a, 0.03, 0.0], [a + 0.008, 0.03, 0.0], [a + 0.034, 0.083, 0.0], [a + 0.026, 0.083, 0.0]], plaster);
  }
  for (const a of [-0.31, -0.11]) {
    door(c, a, -0.01, 0.13, 0.13, lacquer, false, 0, 0.015);
    door(c, a, -0.01, 0.105, 0.115, wood, false, 0, 0.019);
  }
  for (const a of [-0.31, -0.11]) pane(c, a, -0.01, 0, 1, 0.03, 0.155, 0.2, 0.36, GLASS_DEEP, 0.014);
  box(c, -0.435, -0.02, 0.015, 0.035, 0.135, 0.016, tile);
  // open timber lookout tower
  const ta = 0.24, tb = -0.2;
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) leg(c, ta + sa * 0.14, tb + sb * 0.14, 0, ta + sa * 0.065, tb + sb * 0.065, 0.66, 0.02, wood);
  for (const [y, r] of [[0.16, 0.122], [0.34, 0.101], [0.52, 0.081]]) {
    box(c, ta - r, tb + r - 0.006, ta + r, tb + r + 0.006, y, 0.012, wood);
    box(c, ta - r, tb - r - 0.006, ta + r, tb - r + 0.006, y, 0.012, wood);
    box(c, ta - r - 0.006, tb - r + 0.008, ta - r + 0.006, tb + r - 0.008, y, 0.012, wood);
    box(c, ta + r - 0.006, tb - r + 0.008, ta + r + 0.006, tb + r - 0.008, y, 0.012, wood);
  }
  box(c, ta - 0.095, tb - 0.095, ta + 0.095, tb + 0.095, 0.66, 0.02, wood);
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) box(c, ta + sa * 0.078 - 0.008, tb + sb * 0.078 - 0.008, ta + sa * 0.078 + 0.008, tb + sb * 0.078 + 0.008, 0.68, 0.115, wood);
  for (const sb of [-1, 1]) box(c, ta - 0.068, tb + sb * 0.078 - 0.004, ta + 0.068, tb + sb * 0.078 + 0.004, 0.715, 0.01, lacquer);
  cyl(c, ta, tb, 0.715, 0.028, 0.048, P.gold, 8, 0.016);
  lantern(c, ta + 0.078, tb + 0.092, 0.73);
  roof(c, ta - 0.115, tb - 0.115, ta + 0.115, tb + 0.115, 0.795, 0.09, tile, { kind: 'hip', trim: wood });
  // matoi fire standard and ladders against the storehouse
  box(c, 0.065, 0.02, 0.075, 0.03, 0, 0.29, wood);
  dome(c, 0.07, 0.025, 0.29, 0.026, plaster, 1.1, 8);
  box(c, 0.052, 0.014, 0.088, 0.036, 0.25, 0.018, lacquer);
  detail(c.f, () => {
    for (const a of [0.0, 0.025]) leg(c, 0.025 + a, -0.12, 0, 0.025 + a, -0.19, 0.25, 0.007, wood);
    for (let i = 1; i < 7; i++) box(c, 0.025, -0.12 - i * 0.01 - 0.003, 0.05, -0.12 - i * 0.01 + 0.003, i * 0.035, 0.005, wood);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3 - i; k++) cyl(c, 0.34 + k * 0.035 + i * 0.017, 0.02, i * 0.03, 0.016, 0.03, rgb('#9b744a'), 8);
  });
  fireYard(c, [-0.31, -0.11], 0.075, 0.04, 'cart');
  sign(c, -0.25, -0.17, 0.035, 0.108, 0.02, GLOW);
  lantern(c, -0.425, 0.05, 0.09);
  tree(c, 0.4, -0.4, 0.9, 39, true);
  tree(c, 0.4, 0.14, 0.8, 40);
}

// Village bucket brigade: a thatched pump barn with its doors flung open, a well and a bell gallows.
function firePumpBarn(lot: Lot): void {
  const c = mk(lot, 5823, '#a9a06c', '#77704a');
  const board = rgb('#9b5f3e'), frame = rgb('#e8ddc0'), thatch = rgb('#c2a153'), stone = rgb('#aaa394');
  box(c, -0.4, -0.39, 0.17, 0.015, 0, 0.022, stone);
  const g = blk(c, -0.39, -0.38, 0.16, 0.005, 0.022, 1, { wall: board, trim: frame, roof: thatch, bay: 0.14, wFrac: 0.26, winH: 0.4, blind: [0] }, 1);
  for (let i = 0; i < 12; i++) paint(c, -0.375 + i * 0.047, 0.005, 0, 1, 0.003, 0.022, g - 0.004, shade(board, 0.72), 0.004);
  // steep thatch in two pitches
  const e0 = g - 0.012;
  box(c, -0.415, -0.405, 0.185, 0.03, g, 0.016, shade(thatch, 0.84));
  roof(c, -0.43, -0.42, 0.2, 0.045, e0 + 0.028, 0.27, thatch, { kind: 'clipped_gable', gableWall: board, trim: shade(thatch, 0.8), overhang: 0.016 });
  // hay-loft gablet with hoist
  const h = box(c, -0.17, -0.06, -0.05, 0.035, g + 0.016, 0.1, frame);
  door(c, -0.11, 0.035, 0.06, 0.075, rgb('#5a3a28'), false, g + 0.02, 0.006);
  roof(c, -0.19, -0.12, -0.03, 0.055, h, 0.07, thatch, { ridgeU: false, gableWall: frame, trim: shade(thatch, 0.8) });
  // open engine doors
  const bays = [-0.27, 0.04];
  for (const a of bays) {
    door(c, a, 0.005, 0.15, 0.135, rgb('#2f251f'), false, 0.022, 0.008);
    for (const s of [-1, 1]) box(c, a + s * 0.083 - 0.007, 0.012, a + s * 0.083 + 0.007, 0.07, 0, 0.155, rgb('#b84a34'), frame);
    pane(c, a, 0.005, 0, 1, 0.022, 0.1, 0.135, 0.45, GLASS_DEEP, 0.012);
  }
  // well with its windlass roof
  const wa = 0.32, wb = -0.13;
  cyl(c, wa, wb, 0, 0.075, 0.065, stone, 12);
  cyl(c, wa, wb, 0.065, 0.055, 0.003, rgb('#2c6a85'), 12);
  for (const s of [-1, 1]) box(c, wa + s * 0.066 - 0.008, wb - 0.008, wa + s * 0.066 + 0.008, wb + 0.008, 0.065, 0.13, P.wood);
  box(c, wa - 0.055, wb - 0.005, wa + 0.055, wb + 0.005, 0.15, 0.01, P.wood);
  roof(c, wa - 0.095, wb - 0.065, wa + 0.095, wb + 0.065, 0.195, 0.065, thatch, { gableWall: board, trim: frame });
  // bell gallows
  for (const a of [0.25, 0.4]) box(c, a - 0.01, -0.36, a + 0.01, -0.34, 0, 0.3, P.wood);
  box(c, 0.23, -0.362, 0.42, -0.338, 0.3, 0.022, P.wood);
  cyl(c, 0.325, -0.35, 0.225, 0.038, 0.06, P.gold, 10, 0.018);
  box(c, 0.321, -0.354, 0.329, -0.346, 0.285, 0.015, DARK);
  detail(c.f, () => {
    for (let i = 0; i < 4; i++) cyl(c, 0.21 + i * 0.045, 0.02, 0, 0.013, 0.032, FIRE_RED, 7, 0.017);
  });
  fireYard(c, bays, 0.085, 0.07, 'cart');
  lantern(c, -0.125, 0.02, 0.11);
  lantern(c, 0.165, 0.02, 0.11);
  tree(c, 0.39, 0.1, 0.9, 41);
  tree(c, -0.43, 0.3, 0.8, 42);
}

// French chateau-style fire hall: conical end turrets, a steep slate pavilion roof and a clock gable.
function fireChateau(lot: Lot): void {
  const c = mk(lot, 5824, '#bcb7ab', '#88837a');
  const stone = rgb('#e8dcbd'), trim = rgb('#f6f0dc'), slate = rgb('#4f7390'), red = rgb('#b23a2e');
  const g = blk(c, -0.31, -0.36, 0.31, 0.0, 0, 1, { wall: stone, trim, roof: slate, wFrac: 0.4, blind: [0], winH: 0.66, bare: true }, 1);
  ringBand(c.f, X(c, -0.31), Z(c, -0.36), X(c, 0.31), Z(c, 0), Y(c, g - 0.012), 0.016 * c.Hs, 0.012, c.wc(trim));
  const u = blk(c, -0.31, -0.36, 0.31, 0.0, g + 0.008, 1, { wall: stone, trim, roof: slate, bay: 0.103, wFrac: 0.42, winH: 0.74, bare: true }, 2);
  box(c, -0.325, -0.375, 0.325, 0.015, u, 0.018, trim);
  const r = roof(c, -0.32, -0.37, 0.32, 0.01, u + 0.018, 0.22, slate, { kind: 'hip', trim, overhang: 0.016 });
  for (const a of [-0.2, 0.2]) box(c, a - 0.006, -0.186, a + 0.006, -0.174, r - 0.012, 0.07, P.gold);
  // central clock gable
  const d = box(c, -0.075, -0.07, 0.075, 0.022, u + 0.018, 0.115, stone);
  clockFace(c.f, 0, Z(c, 0.022) + 0.004, 0, 1, Y(c, u + 0.085), 0.034 * c.Hs, c.on);
  roof(c, -0.088, -0.16, 0.088, 0.034, d, 0.12, slate, { ridgeU: false, gableWall: trim, trim });
  // corner turrets
  for (const a of [-0.36, 0.36]) {
    const h = cyl(c, a, -0.025, 0, 0.076, u + 0.075, stone, 12);
    cyl(c, a, -0.025, g - 0.012, 0.083, 0.02, trim, 12);
    for (const y of [g + 0.045, u + 0.012]) pane(c, a, -0.025 + 0.074, 0, 1, 0.018, y, y + 0.05, 0.44, GLASS_DEEP, 0.007);
    cyl(c, a, -0.025, h, 0.09, 0.018, trim, 12);
    cyl(c, a, -0.025, h + 0.018, 0.088, 0.25, slate, 12, 0);
    cyl(c, a, -0.025, h + 0.262, 0.005, 0.045, P.gold, 4, 0.001);
    door(c, a, -0.025 + 0.074, 0.04, 0.08, DOOR, true, 0, 0.008);
  }
  const bays = [-0.2, 0, 0.2];
  for (const a of bays) {
    door(c, a, 0.0, 0.17, g - 0.012, trim, true, 0, 0.008);
    door(c, a, 0.0, 0.14, g - 0.028, red, true, 0, 0.012);
    for (const s of [-1, 1]) paint(c, a + s * 0.028, 0, 0, 1, 0.017, 0.045, 0.068, rgb('#f3e3b0'), 0.016);
  }
  sign(c, -0.12, 0.12, 0.012, g + 0.004, 0.015, GLOW);
  fireYard(c, bays, 0.092, 0.03);
  lantern(c, -0.1, 0.022, 0.09);
  lantern(c, 0.1, 0.022, 0.09);
  tree(c, -0.41, -0.33, 0.9, 43);
  tree(c, 0.41, -0.33, 0.9, 44);
  flag(c, 0.41, 0.15, 0.24);
}

// Wedge-shaped corner firehouse with a rounded prow and a cupola lookout on a triangular lot.
function fireFlatiron(lot: Lot): void {
  const c = mk(lot, 5825, '#b3b0aa', '#807d77');
  const brick = rgb('#a94a38'), stone = rgb('#eadfc4'), copper = rgb('#6ea594'), dark = rgb('#4b3a34');
  const tip = -0.035;
  const pts: XY[] = [[-0.43, 0.03], [0.34, 0.03], [0.34, tip - 0.09], [-0.43, -0.43]];
  const grow = (d: number): XY[] => [[-0.43 - d, 0.03 + d], [0.34 + d, 0.03 + d], [0.34 + d, tip - 0.09 - d], [-0.43 - d, -0.43 - d]];
  prism(c, pts, 0, 0.155, brick, stone);
  prism(c, grow(0.012), 0.155, 0.175, stone, stone);
  prism(c, pts, 0.175, 0.43, brick, stone);
  prism(c, grow(0.022), 0.43, 0.458, stone, stone);
  prism(c, [[-0.4, -0.005], [0.31, -0.005], [0.31, -0.13], [-0.4, -0.385]], 0.458, 0.47, rgb('#77716a'), rgb('#77716a'));
  for (const y of [0.205, 0.315]) {
    edgePanes(c, pts[0], pts[1], y, y + 0.072, 7, y > 0.25 ? 0.52 : 0.33);
    edgePanes(c, pts[2], pts[3], y, y + 0.072, 6, 0.44);
    edgePanes(c, pts[3], pts[0], y, y + 0.072, 4, 0.61);
    for (let i = 0; i < 7; i++) paint(c, -0.375 + i * 0.11, 0.03, 0, 1, 0.038, y + 0.078, y + 0.09, stone, 0.009);
  }
  // rounded prow
  const pa = 0.34, pb = -0.047;
  cyl(c, pa, pb, 0, 0.082, 0.462, brick, 14);
  cyl(c, pa, pb, 0.155, 0.091, 0.022, stone, 14);
  cyl(c, pa, pb, 0.43, 0.096, 0.042, stone, 14);
  for (const y of [0.205, 0.315]) {
    for (const q of [-0.6, 0.15, 0.9]) {
      const nu = Math.cos(q), nv = Math.sin(q);
      c.f.face(c.g, X(c, pa) + nu * 0.082 * c.K, Z(c, pb) + nv * 0.082 * c.K, nu, nv, -0.018 * c.K, 0.018 * c.K, Y(c, y), Y(c, y + 0.072), dayGlassTint(GLASS, WARM_LIT, c.on, 0.15), c.on ? 0.38 : 0, 0.007);
    }
  }
  // octagonal cupola
  const k = cyl(c, pa - 0.01, pb, 0.472, 0.064, 0.085, stone, 8);
  pane(c, pa - 0.01, pb + 0.061, 0, 1, 0.018, 0.492, 0.54, 0.5, GLASS_DEEP, 0.004);
  cyl(c, pa - 0.01, pb, k, 0.075, 0.015, dark, 8);
  const d = dome(c, pa - 0.01, pb, k + 0.015, 0.062, copper, 1.15, 10);
  cyl(c, pa - 0.01, pb, d - 0.008, 0.005, 0.055, P.gold, 4, 0.001);
  const bays = [-0.3, -0.09, 0.12];
  for (const a of bays) {
    door(c, a, 0.03, 0.165, 0.14, stone, true, 0, 0.008);
    door(c, a, 0.03, 0.135, 0.122, rgb('#c2362a'), true, 0, 0.012);
    for (const s of [-1, 0, 1]) paint(c, a + s * 0.036, 0.03, 0, 1, 0.012, 0.052, 0.074, rgb('#f3e3b0'), 0.016);
  }
  sign(c, -0.2, 0.02, 0.044, 0.157, 0.015, GLOW);
  detail(c.f, () => {
    hvac(c.f, X(c, -0.29), Z(c, -0.18), Y(c, 0.47) + 0.002, 0.1, 0.07, 0.04);
    hvac(c.f, X(c, -0.08), Z(c, -0.11), Y(c, 0.47) + 0.002, 0.07, 0.06, 0.035);
  });
  fireYard(c, bays, 0.095, 0.05);
  lantern(c, -0.41, 0.05, 0.1);
  lantern(c, 0.23, 0.05, 0.1);
  tree(c, 0.03, -0.38, 1.0, 45);
  tree(c, 0.26, -0.37, 0.85, 46);
  flag(c, 0.43, 0.14, 0.22);
}

// Cast-iron and glass engine shed: three arched glazed bays between brick piers, with a hose tower behind.
function fireIronShed(lot: Lot): void {
  const c = mk(lot, 5826, '#a8a59f', '#76736d');
  const brick = rgb('#b76c46'), stone = rgb('#e7dbc0'), iron = rgb('#3f6b5c'), pale = rgb('#9fc6cf');
  const spans: XY[] = [[-0.43, -0.215], [-0.195, 0.02], [0.04, 0.255]];
  box(c, -0.44, -0.4, 0.265, -0.38, 0, 0.16, brick, stone);
  for (const a of [-0.43, -0.205, 0.03, 0.255]) {
    box(c, a - 0.016, -0.375, a + 0.016, 0.03, 0, 0.165, brick);
    box(c, a - 0.022, -0.38, a + 0.022, 0.036, 0.165, 0.018, stone);
    lantern(c, a, 0.048, 0.112);
  }
  const bays: number[] = [];
  spans.forEach(([a0, a1], i) => {
    const am = (a0 + a1) / 2;
    bays.push(am);
    const y = 0.158, rise = 0.13 + (i === 1 ? 0.035 : 0);
    const col = dayGlassTint(pale, COOL_LIT, c.on, 0.14);
    c.f.barrelV(c.g, X(c, a0 + 0.012), X(c, a1 - 0.012), Z(c, -0.369), Z(c, 0.02), Y(c, y), rise * c.Hs, col, 10, c.on ? 0.15 + i * 0.02 : 0, col);
    // iron arch ribs and ridge ventilator
    const vault = (a1 - a0) / 2 - 0.012, grow = 1 + 0.005 / vault;
    const half = vault * grow, high = rise * grow;
    for (const b of [-0.32, -0.19, -0.06, 0.024]) {
      for (let s = 0; s < 10; s++) {
        const t0 = (s / 10) * Math.PI, t1 = ((s + 1) / 10) * Math.PI;
        slope(c, [
          [am + Math.cos(t0) * half, y + Math.sin(t0) * high, b + 0.012],
          [am + Math.cos(t0) * half, y + Math.sin(t0) * high, b],
          [am + Math.cos(t1) * half, y + Math.sin(t1) * high, b],
          [am + Math.cos(t1) * half, y + Math.sin(t1) * high, b + 0.012],
        ], iron);
      }
    }
    box(c, am - 0.02, -0.3, am + 0.02, -0.05, y + rise - 0.006, 0.026, iron, stone);
    box(c, am - 0.012, 0.018, am + 0.012, 0.034, y + rise - 0.02, 0.055, stone);
    // red engine doors under a glazed transom
    door(c, am, 0.012, (a1 - a0) - 0.045, 0.122, FIRE_RED, false, 0, 0.004);
    for (const s of [-1, 1]) paint(c, am + s * 0.042, 0.012, 0, 1, 0.03, 0.062, 0.096, rgb('#f0dca0'), 0.008);
    pane(c, am, 0.012, 0, 1, (a1 - a0) / 2 - 0.022, 0.128, 0.156, 0.19, pale, 0.004);
  });
  // hose tower
  const t = blk(c, 0.29, -0.35, 0.43, -0.21, 0, 5, { wall: brick, trim: stone, roof: iron, bay: 0.07, wFrac: 0.34, winH: 0.5 }, 3);
  box(c, 0.275, -0.365, 0.445, -0.195, t, 0.022, stone);
  for (const a of [0.29, 0.43]) for (const b of [-0.35, -0.21]) box(c, a - 0.008, b - 0.008, a + 0.008, b + 0.008, t + 0.022, 0.085, iron);
  cyl(c, 0.36, -0.28, t + 0.03, 0.03, 0.045, P.gold, 8, 0.016);
  roof(c, 0.275, -0.365, 0.445, -0.195, t + 0.107, 0.13, iron, { kind: 'hip', trim: stone });
  fireYard(c, bays, 0.097, 0.04);
  sign(c, -0.17, -0.0, 0.03, 0.166, 0.014, GLOW);
  tree(c, 0.38, -0.02, 0.9, 47);
  tree(c, 0.38, -0.42, 0.7, 48);
  flag(c, 0.36, 0.13, 0.23);
}

// Real reference: Brick Expressionist civic buildings (Hamburg Kontorhaus style): finned clinker tower, curved flank.
function fireExpressionist(lot: Lot): void {
  const c = mk(lot, 5827, '#b4afa6', '#817c73');
  const clinker = rgb('#98432f'), rib = rgb('#c2654a'), cream = rgb('#e6d5ae'), green = rgb('#4f8272');
  const g = blk(c, -0.4, -0.36, 0.1, 0.01, 0, 2, { wall: clinker, trim: cream, roof: rib, bay: 0.083, wFrac: 0.62, winH: 0.5, blind: [0, 1] }, 1);
  box(c, -0.41, -0.37, 0.1, 0.022, g, 0.018, cream);
  par(c, -0.41, -0.37, 0.1, 0.022, g + 0.018, rib, green);
  // rounded flank
  cyl(c, 0.1, -0.175, 0, 0.183, g - 0.004, clinker, 20);
  for (const y of [0.098, g - 0.03]) cyl(c, 0.1, -0.175, y, 0.19, 0.016, cream, 20);
  cyl(c, 0.1, -0.175, g - 0.004, 0.196, 0.03, rib, 20);
  cyl(c, 0.1, -0.175, g + 0.026, 0.165, 0.008, green, 20);
  for (let k = 0; k < 7; k++) {
    const q = 0.4 + k * 0.36;
    const nu = Math.cos(q), nv = Math.sin(q);
    c.f.face(c.g, X(c, 0.1) + nu * 0.183 * c.K, Z(c, -0.175) + nv * 0.183 * c.K, nu, nv, -0.016 * c.K, 0.016 * c.K, Y(c, 0.125), Y(c, 0.19), dayGlassTint(GLASS, WARM_LIT, c.on, 0.15), c.on ? 0.26 + (k % 3) * 0.17 : 0, 0.007);
  }
  // stepped tower with vertical brick fins
  const t = box(c, 0.22, -0.38, 0.43, -0.13, 0, 0.56, clinker);
  for (let i = 0; i < 5; i++) {
    const a = 0.238 + i * 0.0435;
    box(c, a - 0.007, -0.13, a + 0.007, -0.108 + (i === 2 ? 0.012 : 0), 0, 0.59 + (2 - Math.abs(i - 2)) * 0.035, rib, cream);
  }
  for (const a of [0.26, 0.303, 0.347, 0.39]) pane(c, a, -0.13, 0, 1, 0.012, 0.2, 0.5, 0.19, GLASS_DEEP, 0.005);
  box(c, 0.255, -0.35, 0.4, -0.16, t, 0.11, clinker, cream);
  box(c, 0.285, -0.32, 0.37, -0.19, t + 0.11, 0.09, rib, cream);
  box(c, 0.31, -0.29, 0.345, -0.22, t + 0.2, 0.075, green, cream);
  for (const y of [t + 0.025, t + 0.07]) pane(c, 0.3275, -0.16, 0, 1, 0.052, y, y + 0.022, 0.55, GLASS_DEEP, 0.004);
  // round window over the bays and pointed brick surrounds
  const bays = [-0.29, -0.11, 0.07];
  for (const a of bays) {
    tri(c, [[a - 0.085, 0.118, 0.03], [a + 0.085, 0.118, 0.03], [a, 0.19, 0.03]], cream);
    tri(c, [[a - 0.062, 0.12, 0.034], [a + 0.062, 0.12, 0.034], [a, 0.172, 0.034]], clinker);
    door(c, a, 0.01, 0.14, 0.116, green, false, 0, 0.009);
    for (const s of [-1, 0, 1]) paint(c, a + s * 0.038, 0.01, 0, 1, 0.012, 0.07, 0.096, cream, 0.014);
    box(c, a - 0.092, 0.012, a - 0.078, 0.036, 0, 0.13, rib, cream);
  }
  box(c, 0.153, 0.012, 0.167, 0.036, 0, 0.13, rib, cream);
  sign(c, 0.262, 0.388, -0.098, 0.13, 0.02, GLOW);
  door(c, 0.325, -0.096, 0.06, 0.095, DOOR, true, 0, 0.007);
  fireYard(c, bays, 0.09, 0.045);
  lantern(c, 0.21, -0.1, 0.09);
  lantern(c, 0.43, -0.1, 0.09);
  tree(c, 0.38, 0.05, 0.85, 49);
  flag(c, -0.43, 0.14, 0.23);
}

// Forest ranger fire station: log cabin, tall braced lookout cab and a water tank among pines.
function fireRangerLookout(lot: Lot): void {
  const c = mk(lot, 5828, '#8f9a5e', '#656e41');
  const log = rgb('#9a6b41'), chink = rgb('#d4bd8e'), green = rgb('#3f6b47'), stone = rgb('#9c968a'), steel = rgb('#7d858c');
  const g = blk(c, -0.42, -0.34, -0.08, -0.04, 0, 1, { wall: log, trim: chink, roof: green, bay: 0.11, wFrac: 0.4, winH: 0.62 }, 1);
  for (let i = 1; i < 4; i++) ringBand(c.f, X(c, -0.42), Z(c, -0.34), X(c, -0.08), Z(c, -0.04), Y(c, i * 0.033), 0.006 * c.Hs, 0.011, c.wc(chink));
  roof(c, -0.43, -0.36, -0.07, -0.02, g, 0.16, green, { gableWall: log, trim: chink, overhang: 0.022 });
  box(c, -0.445, -0.25, -0.4, -0.17, 0, g + 0.2, stone);
  box(c, -0.452, -0.258, -0.393, -0.162, g + 0.2, 0.016, chink);
  // engine shed
  const s = box(c, -0.05, -0.34, 0.19, -0.03, 0, 0.165, log);
  slope(c, [[-0.065, s + 0.012, -0.01], [0.205, s + 0.012, -0.01], [0.205, s + 0.08, -0.36], [-0.065, s + 0.08, -0.36]], green);
  slope(c, [[-0.065, s - 0.006, -0.01], [0.205, s - 0.006, -0.01], [0.205, s + 0.012, -0.01], [-0.065, s + 0.012, -0.01]], chink);
  for (const [a, sa] of [[0.19, 1], [-0.05, -1]] as XY[]) {
    const bFront = sa > 0 ? -0.03 : -0.34, bBack = sa > 0 ? -0.34 : -0.03;
    tri(c, [[a, s, bFront], [a, s, bBack], [a, s + (sa > 0 ? 0.076 : 0.012), sa > 0 ? -0.34 : -0.03]], log);
  }
  door(c, 0.07, -0.03, 0.18, 0.13, FIRE_RED, false, 0, 0.006);
  for (const a of [0.03, 0.11]) pane(c, a, -0.03, 0, 1, 0.025, 0.08, 0.112, 0.4, GLASS_DEEP, 0.01);
  // lookout tower on splayed legs
  const ta = 0.32, tb = -0.26;
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) leg(c, ta + sa * 0.11, tb + sb * 0.11, 0, ta + sa * 0.07, tb + sb * 0.07, 0.56, 0.015, steel);
  for (const [y, r] of [[0.19, 0.096], [0.38, 0.083]]) {
    box(c, ta - r, tb + r - 0.004, ta + r, tb + r + 0.004, y, 0.009, steel);
    box(c, ta - r, tb - r - 0.004, ta + r, tb - r + 0.004, y, 0.009, steel);
    leg(c, ta - r, tb + r, y - 0.18, ta + r, tb + r, y, 0.007, steel);
  }
  box(c, ta - 0.118, tb - 0.118, ta + 0.118, tb + 0.118, 0.56, 0.02, log, chink);
  gbox(c, ta - 0.08, tb - 0.08, ta + 0.08, tb + 0.08, 0.58, 0.09, GLASS, 0.34);
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) box(c, ta + sa * 0.078 - 0.008, tb + sb * 0.078 - 0.008, ta + sa * 0.078 + 0.008, tb + sb * 0.078 + 0.008, 0.58, 0.086, chink);
  detail(c.f, () => {
    for (const k of [-1, 1]) {
      box(c, ta - 0.112, tb + k * 0.112 - 0.003, ta + 0.112, tb + k * 0.112 + 0.003, 0.61, 0.006, chink);
      box(c, ta + k * 0.112 - 0.003, tb - 0.105, ta + k * 0.112 + 0.003, tb + 0.105, 0.61, 0.006, chink);
    }
  });
  roof(c, ta - 0.11, tb - 0.11, ta + 0.11, tb + 0.11, 0.67, 0.09, green, { kind: 'hip', trim: chink });
  if (c.on) beacon(c.f, X(c, ta), Z(c, tb), Y(c, 0.755), 0.03);
  // water tank on stilts and a woodpile
  for (const a of [0.3, 0.4]) for (const b of [-0.04, 0.05]) box(c, a - 0.007, b - 0.007, a + 0.007, b + 0.007, 0, 0.11, P.wood);
  cyl(c, 0.35, 0.005, 0.11, 0.078, 0.11, log, 14);
  for (const y of [0.13, 0.19]) cyl(c, 0.35, 0.005, y, 0.081, 0.008, DARK, 14);
  cyl(c, 0.35, 0.005, 0.22, 0.086, 0.05, green, 14, 0);
  detail(c.f, () => {
    for (let i = 0; i < 3; i++) for (let k = 0; k < 4 - i; k++) box(c, 0.23 + k * 0.03 + i * 0.015, -0.42, 0.256 + k * 0.03 + i * 0.015, -0.395, i * 0.022, 0.022, i % 2 === 0 ? log : chink);
  });
  fireYard(c, [0.07, -0.19], 0.11, -0.01);
  door(c, -0.25, -0.04, 0.07, 0.095, rgb('#6a3b28'), false, 0, 0.016);
  sign(c, -0.31, -0.19, -0.04, 0.105, 0.016, GLOW);
  lantern(c, -0.36, -0.02, 0.085);
  for (const [a, b, k] of [[-0.39, 0.1, 50], [-0.39, 0.25, 51], [0.39, 0.18, 52], [0.4, 0.31, 53]] as Array<[number, number, number]>) tree(c, a, b, 0.75, k, true);
  for (const [a, k] of [[-0.3, 54], [0.09, 55]] as XY[]) tree(c, a, -0.43, 0.55, k, true);
  flag(c, -0.27, 0.2, 0.21);
}

// Folded-plate fire station: a zigzag red metal roof that rises and falls over glazed engine bays.
function fireFoldedRoof(lot: Lot): void {
  const c = mk(lot, 5829, '#c6c4bd', '#908d86');
  const red = rgb('#c8402f'), deep = rgb('#8f2f28'), conc = rgb('#d8d4c8'), dark = rgb('#4f5660');
  const n = 4, a0 = -0.43, w = 0.76 / n, yl = 0.17, b0 = -0.37, b1 = 0.035;
  box(c, a0 + 0.008, b0 + 0.008, a0 + 0.76 - 0.008, b1 - 0.025, 0, yl, conc);
  const bays: number[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = a0 + i * w, x1 = x0 + w, xm = x0 + w * 0.68;
    const hf = 0.34 - i * 0.022, hb = 0.215 + i * 0.022;
    slope(c, [[x0, yl, b1], [xm, hf, b1], [xm, hb, b0], [x0, yl, b0]], red);
    slope(c, [[xm, hf, b1], [x1, yl, b1], [x1, yl, b0], [xm, hb, b0]], deep);
    tri(c, [[x0, yl, b1 - 0.018], [x1, yl, b1 - 0.018], [xm, hf - 0.012, b1 - 0.018]], conc);
    tri(c, [[x1, yl, b0], [x0, yl, b0], [xm, hb, b0]], conc);
    // glazed gable and bay door
    const col = dayGlassTint(GLASS, COOL_LIT, c.on, 0.14);
    c.f.tri(c.g, [X(c, x0 + 0.03), Y(c, yl + 0.008), Z(c, b1 - 0.012)], [X(c, x1 - 0.022), Y(c, yl + 0.008), Z(c, b1 - 0.012)], [X(c, xm - 0.004), Y(c, hf - 0.035), Z(c, b1 - 0.012)], col, c.on ? 0.14 + i * 0.022 : 0);
    const am = (x0 + x1) / 2;
    bays.push(am);
    door(c, am, b1 - 0.025, w - 0.03, 0.135, dark, false, 0, 0.004);
    for (const y of [0.025, 0.063, 0.101]) pane(c, am, b1 - 0.025, 0, 1, w / 2 - 0.026, y, y + 0.022, 0.19, GLASS, 0.008);
    box(c, x0 - 0.006, b1 - 0.025, x0 + 0.006, b1, 0, yl, red);
  }
  box(c, a0 + 0.754, b1 - 0.025, a0 + 0.766, b1, 0, yl, red);
  // leaning hose blade
  const t0 = 0.36, t1 = 0.43;
  box(c, t0, -0.34, t1, -0.2, 0, 0.3, conc);
  slope(c, [[t0, 0.3, -0.2], [t1, 0.3, -0.2], [t1, 0.66, -0.29], [t0, 0.6, -0.29]], red);
  slope(c, [[t1, 0.3, -0.34], [t0, 0.3, -0.34], [t0, 0.6, -0.29], [t1, 0.66, -0.29]], deep);
  tri(c, [[t1, 0.3, -0.2], [t1, 0.3, -0.34], [t1, 0.66, -0.29]], red);
  tri(c, [[t0, 0.3, -0.34], [t0, 0.3, -0.2], [t0, 0.6, -0.29]], deep);
  for (const y of [0.07, 0.15, 0.23]) pane(c, 0.395, -0.2, 0, 1, 0.02, y, y + 0.045, 0.19, GLASS, 0.005);
  // crew quarters annex
  const q = blk(c, 0.345, -0.16, 0.445, 0.05, 0, 1, { wall: conc, trim: dark, roof: conc, bay: 0.07, wFrac: 0.7, office: true }, 2);
  par(c, 0.345, -0.16, 0.445, 0.05, q, red);
  door(c, 0.395, 0.05, 0.05, 0.09, red, false, 0, 0.012);
  sign(c, 0.355, 0.435, 0.05, 0.1, 0.018, SIGN_ROSE);
  detail(c.f, () => {
    for (let i = 0; i < 4; i++) box(c, -0.4 + i * 0.19, -0.43, -0.29 + i * 0.19, -0.39, 0, 0.04, conc, dark);
  });
  fireYard(c, bays, w / 2 - 0.006, 0.05);
  lamp(c, 0.42, 0.14);
  flag(c, -0.43, 0.14, 0.22);
  // kit lockers and gas bottles by the annex, crew-room windows at the back
  detail(c.f, () => {
    for (let i = 0; i < n; i++) for (const da of [0.3, 0.7]) pane(c, a0 + i * w + w * da, b0 + 0.008, 0, -1, 0.02, 0.05, 0.105, 0.17, GLASS, 0.004);
    drums(c.f, X(c, 0.3), Y(c, 0), Z(c, -0.4), 4, c.wc(red), true);
    crateStack(c.f, X(c, 0.38), Y(c, 0), Z(c, -0.4), 3, c.wc(dark));
  });
}

// Drone-response fire hub: low engine hall beside a launch mast carrying three stacked drone decks.
function fireDroneHub(lot: Lot): void {
  const c = mk(lot, 5830, '#c3c7c6', '#8c9291');
  const white = rgb('#eef0ee'), red = rgb('#d2443a'), dark = rgb('#4f5a66'), solar = rgb('#365c8c'), steel = rgb('#98a1a8');
  box(c, -0.43, -0.37, 0.1, 0.02, 0, 0.175, white);
  box(c, -0.44, -0.38, 0.11, 0.032, 0.175, 0.04, red);
  par(c, -0.44, -0.38, 0.11, 0.032, 0.215, white, rgb('#7d848a'));
  const bays = [-0.33, -0.165, 0.0];
  for (const a of bays) {
    door(c, a, 0.02, 0.142, 0.145, dark, false, 0, 0.004);
    for (const y of [0.04, 0.078, 0.116]) pane(c, a, 0.02, 0, 1, 0.058, y, y + 0.02, 0.19, GLASS, 0.008);
  }
  // tilted solar strips
  for (let i = 0; i < 3; i++) {
    const b = -0.33 + i * 0.11;
    slope(c, [[-0.4, 0.23, b + 0.075], [0.07, 0.23, b + 0.075], [0.07, 0.272, b], [-0.4, 0.272, b]], solar);
    for (let k = 0; k <= 4; k++) box(c, -0.4 + k * 0.115, b - 0.002, -0.39 + k * 0.115, b + 0.008, 0.216, 0.054, steel);
  }
  // launch mast and decks
  const ma = 0.27, mb = -0.21;
  cyl(c, ma, mb, 0, 0.065, 0.22, white, 14);
  cyl(c, ma, mb, 0.22, 0.04, 0.55, dark, 10, 0.032);
  const decks: Array<[number, number, number]> = [[0.27, -0.075, 0.075], [0.45, 0.06, -0.06], [0.63, -0.05, -0.05]];
  decks.forEach(([y, da, db], i) => {
    const a = ma + da, b = mb + db;
    box(c, Math.min(ma, a), Math.min(mb, b), Math.max(ma, a) + 0.006, Math.max(mb, b) + 0.006, y - 0.028, 0.02, steel);
    cyl(c, a, b, y - 0.008, 0.108, 0.018, white, 18);
    cyl(c, a, b, y + 0.01, 0.092, 0.003, dark, 18);
    cyl(c, a, b, y + 0.013, 0.042, 0.003, ROAD_YELLOW, 12);
    cyl(c, a, b, y + 0.016, 0.028, 0.003, dark, 12);
    if (!c.boarded) {
      box(c, a - 0.022, b - 0.015, a + 0.022, b + 0.015, y + 0.03, 0.018, red);
      box(c, a - 0.052, b - 0.003, a + 0.052, b + 0.003, y + 0.04, 0.006, dark);
      for (const s of [-1, 1]) {
        cyl(c, a + s * 0.05, b, y + 0.046, 0.022, 0.004, white, 8);
        box(c, a + s * 0.016 - 0.003, b - 0.003, a + s * 0.016 + 0.003, b + 0.003, y + 0.019, 0.011, dark);
      }
    }
    if (c.on) c.f.box(c.e, X(c, a), Y(c, y + 0.018) + 0.002, Z(c, b + 0.085), 0.014, 0.008, 0.014, i === 1 ? rgb('#6aa8ff') : rgb('#ff6a4a'), { e: 2.7 });
  });
  cyl(c, ma, mb, 0.77, 0.008, 0.09, steel, 5);
  if (c.on) beacon(c.f, X(c, ma), Z(c, mb), Y(c, 0.86), 0.02);
  const q = blk(c, 0.15, -0.09, 0.42, 0.04, 0, 1, { wall: white, trim: red, roof: white, bay: 0.068, wFrac: 0.78, office: true }, 2);
  par(c, 0.15, -0.09, 0.42, 0.04, q, red);
  door(c, 0.285, 0.04, 0.055, 0.09, dark, false, 0, 0.012);
  sign(c, -0.25, -0.08, 0.032, 0.182, 0.022, SIGN_ROSE);
  fireYard(c, bays, 0.075, 0.045);
  lamp(c, 0.42, 0.15);
  tree(c, 0.41, -0.41, 0.7, 55);
}

// ============================================================================
// POLICE STATIONS
// ============================================================================

/** Barred window: a lit pane with three iron bars proud of it. */
function barred(c: C, a: number, b: number, y: number, hw = 0.028, h = 0.055): void {
  pane(c, a, b, 0, 1, hw, y, y + h, 0.36, GLASS_DEEP, 0.006);
  detail(c.f, () => {
    for (const k of [-0.55, 0, 0.55]) paint(c, a + k * hw, b, 0, 1, 0.0028, y - 0.004, y + h + 0.004, DARK, 0.011);
  });
}

// Frontier constables' post inside a palisade of sharpened logs.
function policeStockade(lot: Lot): void {
  const c = mk(lot, 5831, '#b79d73', '#86704d');
  const log = rgb('#8c5f3b'), pale = rgb('#c99c66'), shingle = rgb('#6f6a5c'), chink = rgb('#dcc69a');
  const stake = (a: number, b: number, k: number): void => {
    const h = 0.125 + (k % 3) * 0.008;
    cyl(c, a, b, 0, 0.0165, h, k % 2 === 0 ? log : shade(log, 1.14), 5);
    cyl(c, a, b, h, 0.0165, 0.032, pale, 5, 0);
  };
  for (let i = 0; i <= 23; i++) stake(-0.43 + (i * 0.86) / 23, -0.43, i);
  for (let i = 1; i <= 14; i++) {
    stake(-0.43, -0.43 + i * 0.037, i);
    stake(0.43, -0.43 + i * 0.037, i + 1);
  }
  for (let i = 0; i < 8; i++) {
    stake(-0.43 + i * 0.0445, 0.125, i);
    stake(0.43 - i * 0.0445, 0.125, i + 2);
  }
  // blockhouse with a jettied fighting floor
  const g = blk(c, -0.28, -0.31, 0.08, -0.07, 0, 1, { wall: log, trim: chink, roof: shingle, bay: 0.12, wFrac: 0.2, winH: 0.4 }, 1);
  box(c, -0.315, -0.345, 0.115, -0.035, g, 0.018, pale);
  const u = blk(c, -0.31, -0.34, 0.11, -0.04, g + 0.018, 1, { wall: shade(log, 1.12), trim: chink, roof: shingle, bay: 0.105, wFrac: 0.3, winH: 0.42 }, 2);
  for (let i = 1; i < 3; i++) ringBand(c.f, X(c, -0.31), Z(c, -0.34), X(c, 0.11), Z(c, -0.04), Y(c, g + 0.018 + i * 0.036), 0.005 * c.Hs, 0.01, c.wc(chink));
  const r = roof(c, -0.31, -0.34, 0.11, -0.04, u, 0.17, shingle, { kind: 'hip', trim: pale, overhang: 0.022 });
  cyl(c, -0.1, -0.19, r - 0.012, 0.004, 0.06, DARK, 4);
  door(c, -0.1, -0.07, 0.08, 0.1, rgb('#43301f'), false, 0, 0.012);
  // corner watch platform
  const ta = 0.28, tb = -0.27;
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) leg(c, ta + sa * 0.09, tb + sb * 0.09, 0, ta + sa * 0.072, tb + sb * 0.072, 0.31, 0.022, log);
  leg(c, ta - 0.085, tb + 0.1, 0.04, ta + 0.074, tb + 0.08665, 0.27, 0.01, pale);
  box(c, ta - 0.1, tb - 0.1, ta + 0.1, tb + 0.1, 0.31, 0.022, pale);
  for (const k of [-1, 1]) {
    box(c, ta - 0.1, tb + k * 0.092 - 0.006, ta + 0.1, tb + k * 0.092 + 0.006, 0.332, 0.05, log);
    box(c, ta + k * 0.092 - 0.006, tb - 0.084, ta + k * 0.092 + 0.006, tb + 0.084, 0.332, 0.05, log);
  }
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) box(c, ta + sa * 0.075 - 0.007, tb + sb * 0.075 - 0.007, ta + sa * 0.075 + 0.007, tb + sb * 0.075 + 0.007, 0.332, 0.14, log);
  roof(c, ta - 0.11, tb - 0.11, ta + 0.11, tb + 0.11, 0.47, 0.09, shingle, { kind: 'hip', trim: pale });
  brazier(c.f, X(c, ta), Z(c, tb), Y(c, 0.332), 0.8, c.on);
  // gate posts and lintel
  for (const a of [-0.1, 0.1]) box(c, a - 0.018, 0.108, a + 0.018, 0.142, 0, 0.21, log, pale);
  box(c, -0.14, 0.11, 0.14, 0.14, 0.21, 0.022, log, pale);
  box(c, -0.045, 0.141, 0.045, 0.15, 0.175, 0.03, PATROL_BLUE, pale);
  lantern(c, -0.1, 0.155, 0.11);
  lantern(c, 0.1, 0.155, 0.11);
  policeYard(c, 0.15);
  tree(c, 0.3, -0.04, 0.9, 56, true);
  flag(c, -0.36, 0.02, 0.3);
}

// Real reference: English village lock-ups ("blind houses"), round with a stone cone, beside the pillory.
function policeLockup(lot: Lot): void {
  const c = mk(lot, 5832, '#9fae6a', '#737e4a');
  const stone = rgb('#b4aa94'), pale = rgb('#d6ccb2'), slate = rgb('#6d7278'), brick = rgb('#b5644a'), thatch = rgb('#bd9c55');
  const a = -0.23, b = -0.21;
  cyl(c, a, b, 0, 0.172, 0.022, rgb('#8e8674'), 18);
  cyl(c, a, b, 0.022, 0.15, 0.2, stone, 18);
  cyl(c, a, b, 0.222, 0.168, 0.022, pale, 18);
  cyl(c, a, b, 0.244, 0.158, 0.1, stone, 18, 0.11);
  cyl(c, a, b, 0.344, 0.11, 0.09, slate, 18, 0.045);
  cyl(c, a, b, 0.434, 0.045, 0.028, pale, 10);
  dome(c, a, b, 0.462, 0.04, stone, 1.2, 10);
  door(c, a, b + 0.151, 0.085, 0.14, pale, true, 0.022, 0.004);
  door(c, a, b + 0.151, 0.064, 0.122, rgb('#44332a'), true, 0.022, 0.008);
  barred(c, a, b + 0.151, 0.092, 0.015, 0.026);
  // constable's cottage
  const g = blk(c, 0.02, -0.39, 0.42, -0.1, 0, 1, { wall: brick, trim: pale, roof: thatch, bay: 0.13, wFrac: 0.4, winH: 0.6 }, 1);
  roof(c, 0.0, -0.41, 0.44, -0.08, g, 0.19, thatch, { kind: 'clipped_gable', gableWall: brick, trim: shade(thatch, 0.8), overhang: 0.018 });
  for (const da of [0.09, 0.31]) {
    const t = box(c, da - 0.05, -0.13, da + 0.05, -0.075, g - 0.005, 0.085, pale);
    pane(c, da, -0.075, 0, 1, 0.028, g + 0.02, t - 0.014, 0.44);
    roof(c, da - 0.058, -0.2, da + 0.058, -0.072, t, 0.055, thatch, { ridgeU: false, gableWall: pale, trim: shade(thatch, 0.8) });
  }
  box(c, 0.36, -0.28, 0.41, -0.23, 0, 0.45, brick);
  box(c, 0.352, -0.288, 0.418, -0.222, 0.45, 0.016, pale);
  door(c, 0.2, -0.1, 0.07, 0.095, rgb('#2f4d73'), false, 0, 0.012);
  // police house lantern bracket and sign
  box(c, 0.263, -0.096, 0.27, -0.06, 0.12, 0.008, DARK);
  lantern(c, 0.267, -0.062, 0.088);
  sign(c, 0.14, 0.26, -0.1, 0.103, 0.016, SIGN_BLUE);
  // pillory and stocks on a plank stage
  box(c, -0.11, -0.01, 0.13, 0.11, 0, 0.022, P.woodLight);
  for (const pa of [-0.07, 0.03]) box(c, pa - 0.008, 0.035, pa + 0.008, 0.051, 0.022, 0.15, P.wood);
  box(c, -0.085, 0.032, 0.045, 0.054, 0.13, 0.038, P.wood);
  for (const pa of [-0.05, -0.022, 0.006]) paint(c, pa, 0.054, 0, 1, 0.007, 0.141, 0.158, rgb('#1f1a16'), 0.004);
  box(c, 0.062, 0.055, 0.122, 0.075, 0.022, 0.042, P.wood);
  // village green details
  box(c, 0.39, 0.03, 0.402, 0.042, 0, 0.14, P.wood);
  box(c, 0.34, 0.032, 0.405, 0.04, 0.115, 0.022, rgb('#ece4cc'));
  detail(c.f, () => {
    for (let i = 0; i < 9; i++) box(c, -0.44 + i * 0.04, 0.085, -0.428 + i * 0.04, 0.097, 0, 0.045, pale);
  });
  policeYard(c, 0.14);
  tree(c, -0.4, -0.4, 1.1, 57);
  tree(c, 0.34, -0.02, 0.75, 58);
  lamp(c, -0.12, 0.13);
}

// City-gate guardhouse: two drum towers, an arched passage with its portcullis and a guard room over it.
function policeGatehouse(lot: Lot): void {
  const c = mk(lot, 5833, '#aeaaa0', '#7d7970');
  const stone = rgb('#c2b597'), pale = rgb('#e6dcc0'), tile = rgb('#a9472f'), dim = rgb('#8f8570');
  for (const a of [-0.235, 0.235]) {
    cyl(c, a, -0.1, 0, 0.148, 0.045, dim, 16, 0.136);
    cyl(c, a, -0.1, 0.045, 0.128, 0.34, stone, 16);
    cyl(c, a, -0.1, 0.385, 0.148, 0.035, pale, 16);
    for (let k = 0; k < 8; k++) {
      const q = (k / 8) * Math.PI * 2;
      box(c, a + Math.cos(q) * 0.128 - 0.016, -0.1 + Math.sin(q) * 0.128 - 0.016, a + Math.cos(q) * 0.128 + 0.016, -0.1 + Math.sin(q) * 0.128 + 0.016, 0.42, 0.04, pale);
    }
    cyl(c, a, -0.1, 0.42, 0.1, 0.22, tile, 16, 0);
    cyl(c, a, -0.1, 0.63, 0.006, 0.06, P.gold, 4, 0.001);
    for (const y of [0.11, 0.24]) barred(c, a, -0.1 + 0.128, y, 0.016, 0.06);
  }
  // guard room bridging the passage
  box(c, -0.12, -0.17, 0.12, -0.03, 0.175, 0.025, pale);
  const g = blk(c, -0.11, -0.165, 0.11, -0.035, 0.2, 1, { wall: stone, trim: pale, roof: tile, bay: 0.07, wFrac: 0.4, winH: 0.66 }, 1);
  roof(c, -0.115, -0.17, 0.115, -0.03, g, 0.13, tile, { gableWall: stone, trim: pale });
  for (const a of [-0.094, 0.094]) box(c, a - 0.016, -0.15, a + 0.016, -0.04, 0, 0.175, pale);
  box(c, -0.078, -0.168, 0.078, -0.15, 0, 0.175, rgb('#3c352e'));
  tri(c, [[-0.078, 0.175, -0.04], [-0.078, 0.11, -0.04], [-0.03, 0.175, -0.04]], pale);
  tri(c, [[0.078, 0.11, -0.04], [0.078, 0.175, -0.04], [0.03, 0.175, -0.04]], pale);
  detail(c.f, () => {
    for (let i = -3; i <= 3; i++) box(c, i * 0.022 - 0.0028, -0.064, i * 0.022 + 0.0028, -0.058, 0.09, 0.085, DARK);
    for (const y of [0.11, 0.14]) box(c, -0.076, -0.056, 0.076, -0.052, y, 0.006, DARK);
  });
  box(c, -0.04, -0.033, 0.04, -0.026, 0.21, 0.05, PATROL_BLUE, P.gold);
  // curtain walls out to the lot edge and a rear guard range
  for (const [a0, a1] of [[-0.445, -0.37], [0.37, 0.445]] as XY[]) {
    box(c, a0, -0.13, a1, -0.07, 0, 0.16, stone, pale);
    merlons(c, a0, -0.13, a1, -0.07, 0.16, 2, pale);
  }
  const rear = blk(c, -0.34, -0.43, 0.34, -0.29, 0, 1, { wall: dim, trim: pale, roof: tile, bay: 0.11, wFrac: 0.34, winH: 0.6 }, 2);
  roof(c, -0.34, -0.43, 0.34, -0.29, rear, 0.09, tile, { gableWall: dim, trim: pale });
  lantern(c, -0.097, -0.012, 0.09);
  lantern(c, 0.097, -0.012, 0.09);
  policeYard(c, 0.08);
  tree(c, -0.4, -0.33, 0.8, 59);
  tree(c, 0.4, -0.33, 0.8, 60);
  flag(c, 0.42, 0.08, 0.3);
}

// Real reference: Jordan's Desert Patrol forts (Wadi Rum): square crenellated compound with corner towers.
function policeDesertFort(lot: Lot): void {
  const c = mk(lot, 5834, '#dcc08c', '#a98f5f');
  const sand = rgb('#e3bd82'), pale = rgb('#f4e0b4'), shadow = rgb('#b68b5a'), door2 = rgb('#3f6f68');
  const walls: Array<[number, number, number, number]> = [[-0.33, 0.0, 0.33, 0.05], [-0.33, -0.405, 0.33, -0.355], [-0.395, -0.34, -0.345, -0.015], [0.345, -0.34, 0.395, -0.015]];
  for (const [a0, b0, a1, b1] of walls) {
    box(c, a0, b0, a1, b1, 0, 0.17, sand, pale);
    merlons(c, a0, b0, a1, b1, 0.17, b1 - b0 < 0.1 ? 8 : 1, pale);
  }
  for (const [a0, b0] of [[-0.44, -0.44], [0.3, -0.44], [-0.44, -0.04], [0.3, -0.04]] as XY[]) {
    const t = box(c, a0, b0, a0 + 0.14, b0 + 0.13, 0, 0.29, sand);
    box(c, a0 - 0.006, b0 - 0.006, a0 + 0.146, b0 + 0.136, t, 0.018, shadow, pale);
    merlons(c, a0, b0, a0 + 0.14, b0 + 0.13, t + 0.018, 3, pale);
    for (const da of [0.04, 0.1]) paint(c, a0 + da, b0 + 0.13, 0, 1, 0.008, 0.19, 0.245, rgb('#4a3826'), 0.004);
    pane(c, a0 + 0.07, b0 + 0.13, 0, 1, 0.022, 0.08, 0.13, 0.4, GLASS_DEEP, 0.005);
  }
  // gatehouse with a painted pointed arch
  const gt = box(c, -0.11, -0.02, 0.11, 0.072, 0, 0.27, pale);
  box(c, -0.12, -0.03, 0.12, 0.082, gt, 0.018, shadow, pale);
  merlons(c, -0.11, -0.02, 0.11, 0.072, gt + 0.018, 3, sand);
  door(c, 0, 0.072, 0.125, 0.18, shadow, true, 0, 0.006);
  door(c, 0, 0.072, 0.095, 0.155, door2, true, 0, 0.01);
  box(c, -0.05, 0.074, 0.05, 0.08, 0.2, 0.038, PATROL_BLUE, pale);
  sign(c, -0.034, 0.034, 0.081, 0.212, 0.012, SIGN_BLUE);
  // inner keep and radio mast
  const k = blk(c, -0.17, -0.31, 0.11, -0.15, 0, 2, { wall: pale, trim: shadow, roof: sand, bay: 0.092, wFrac: 0.36, winH: 0.6 }, 1);
  par(c, -0.17, -0.31, 0.11, -0.15, k, sand, shadow);
  dome(c, -0.03, -0.23, k + 0.004, 0.072, rgb('#f7efd8'), 0.9, 12);
  cyl(c, 0.21, -0.25, 0, 0.006, 0.55, DARK, 5, 0.004);
  for (const y of [0.4, 0.48]) box(c, 0.185, -0.253, 0.235, -0.247, y, 0.007, DARK);
  if (c.on) beacon(c.f, X(c, 0.21), Z(c, -0.25), Y(c, 0.55), 0.018);
  // resting camels
  if (!c.boarded) {
    detail(c.f, () => {
      for (const [ca, cb] of [[-0.25, -0.1], [0.2, -0.09]] as XY[]) {
        const tan = rgb('#a9743f');
        box(c, ca - 0.045, cb - 0.018, ca + 0.035, cb + 0.018, 0.022, 0.038, tan);
        dome(c, ca - 0.008, cb, 0.06, 0.022, tan, 1.1, 7);
        box(c, ca + 0.035, cb - 0.009, ca + 0.05, cb + 0.009, 0.04, 0.055, tan);
        box(c, ca + 0.035, cb - 0.01, ca + 0.072, cb + 0.01, 0.095, 0.022, tan);
        for (const la of [-0.033, 0.02]) box(c, ca + la, cb - 0.012, ca + la + 0.012, cb + 0.012, 0, 0.022, shadow);
      }
    });
  }
  policeYard(c, 0.1);
  flag(c, 0.14, 0.02, 0.45);
  lantern(c, -0.085, 0.085, 0.09);
  lantern(c, 0.085, 0.085, 0.09);
}

// Western frontier sheriff's office with a tall false front, next to its stone jailhouse.
function policeFrontier(lot: Lot): void {
  const c = mk(lot, 5835, '#c29a6a', '#906f48');
  const plank = rgb('#c08a55'), trim = rgb('#f0e2c2'), rust = rgb('#8f4a32'), stone = rgb('#a9a094'), tin = rgb('#7f8d94');
  const g = blk(c, -0.41, -0.31, -0.02, -0.03, 0, 1, { wall: plank, trim, roof: tin, bay: 0.11, wFrac: 0.42, winH: 0.66, blind: [0] }, 1);
  roof(c, -0.41, -0.31, -0.02, -0.045, g, 0.13, tin, { ridgeU: false, gableWall: plank, trim: rust });
  // false front with a stepped head
  box(c, -0.425, -0.035, -0.005, -0.008, 0, 0.27, plank);
  box(c, -0.435, -0.042, 0.005, -0.001, 0.27, 0.018, trim);
  box(c, -0.33, -0.034, -0.1, -0.009, 0.288, 0.075, plank);
  box(c, -0.342, -0.04, -0.088, -0.003, 0.363, 0.016, trim);
  for (let i = 0; i < 10; i++) paint(c, -0.4 + i * 0.04, -0.008, 0, 1, 0.0025, 0.01, 0.262, shade(plank, 0.75), 0.003);
  signBoard(c.f, X(c, -0.215), Z(c, -0.008), 0, 1, -0.14 * c.K, 0.14 * c.K, Y(c, 0.19), Y(c, 0.25), trim, rust, 7, 0.008);
  // five-point star badge
  const star: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const q = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? 0.034 : 0.014;
    star.push([-0.215 + Math.cos(q) * r, 0.322 + Math.sin(q) * r]);
  }
  for (let i = 0; i < 10; i++) tri(c, [[-0.215, 0.322, -0.004], [star[i][0], star[i][1], -0.004], [star[(i + 1) % 10][0], star[(i + 1) % 10][1], -0.004]], P.gold);
  door(c, -0.215, -0.008, 0.085, 0.12, rust, false, 0, 0.008);
  for (const a of [-0.34, -0.09]) pane(c, a, -0.008, 0, 1, 0.042, 0.04, 0.11, 0.46, GLASS, 0.008);
  // boardwalk and porch
  box(c, -0.43, -0.004, 0.0, 0.092, 0, 0.018, rgb('#a5784c'));
  for (const a of [-0.42, -0.29, -0.14, -0.015]) box(c, a - 0.006, 0.072, a + 0.006, 0.084, 0.018, 0.12, trim);
  slope(c, [[-0.435, 0.14, 0.1], [0.005, 0.14, 0.1], [0.005, 0.175, -0.002], [-0.435, 0.175, -0.002]], rust);
  // stone jail
  const j = box(c, 0.05, -0.37, 0.42, -0.06, 0, 0.19, stone);
  box(c, 0.038, -0.382, 0.432, -0.048, j, 0.024, rgb('#c6bdae'));
  par(c, 0.038, -0.382, 0.432, -0.048, j + 0.024, rgb('#c6bdae'), rgb('#6f6a62'));
  for (const a of [0.11, 0.36]) barred(c, a, -0.06, 0.075, 0.032, 0.062);
  door(c, 0.235, -0.06, 0.09, 0.13, rgb('#3f3a34'), false, 0, 0.008);
  barred(c, 0.235, -0.054, 0.082, 0.018, 0.028);
  sign(c, 0.19, 0.28, -0.06, 0.145, 0.018, SIGN_BLUE);
  // water tower behind
  for (const a of [-0.015, 0.035]) for (const b of [-0.43, -0.38]) box(c, a - 0.006, b - 0.006, a + 0.006, b + 0.006, 0, 0.36, rust);
  cyl(c, 0.01, -0.405, 0.36, 0.055, 0.14, plank, 12);
  for (const y of [0.38, 0.47]) cyl(c, 0.01, -0.405, y, 0.058, 0.008, DARK, 12);
  cyl(c, 0.01, -0.405, 0.5, 0.064, 0.055, tin, 12, 0);
  // hitching rail, horses and trough
  for (const a of [0.08, 0.24]) box(c, a - 0.006, 0.05, a + 0.006, 0.062, 0, 0.07, P.wood);
  box(c, 0.07, 0.052, 0.25, 0.06, 0.07, 0.009, P.wood);
  box(c, 0.29, 0.04, 0.41, 0.09, 0, 0.038, P.wood);
  flat(c, 0.3, 0.048, 0.4, 0.082, 0.038, WATER);
  if (!c.boarded) {
    detail(c.f, () => {
      for (const [ha, col] of [[0.115, rgb('#7a4a2c')], [0.205, rgb('#3f3833')]] as Array<[number, RGB]>) {
        box(c, ha - 0.017, -0.04, ha + 0.017, 0.028, 0.035, 0.038, col);
        box(c, ha - 0.01, 0.022, ha + 0.01, 0.042, 0.058, 0.04, col);
        box(c, ha - 0.009, 0.028, ha + 0.009, 0.064, 0.09, 0.022, col);
        for (const lb of [-0.033, 0.014]) box(c, ha - 0.012, lb, ha + 0.012, lb + 0.009, 0, 0.035, col);
      }
    });
  }
  policeYard(c, 0.11);
  lantern(c, -0.29, 0.092, 0.1);
  lantern(c, -0.14, 0.092, 0.1);
  tree(c, 0.4, -0.43, 0.6, 61);
}

// Real reference: Norman Shaw's New Scotland Yard (banded red brick and Portland stone, corner tourelles).
function policeBandedYard(lot: Lot): void {
  const c = mk(lot, 5836, '#b0aca4', '#7f7b73');
  const brick = rgb('#ab4532'), stone = rgb('#ede4ce'), slate = rgb('#556273'), granite = rgb('#9a958c');
  box(c, -0.375, -0.33, 0.375, 0.03, 0, 0.028, granite);
  const g = blk(c, -0.37, -0.325, 0.37, 0.025, 0.028, 2, { wall: stone, trim: granite, roof: slate, bay: 0.092, wFrac: 0.4, winH: 0.58, blind: [] }, 1);
  const u = blk(c, -0.37, -0.325, 0.37, 0.025, g, 2, { wall: brick, trim: stone, roof: slate, bay: 0.092, wFrac: 0.42, winH: 0.56 }, 2);
  const fh = FLOOR_H + 0.0;
  for (const y of [g - 0.014, g + fh * 0.93, u - 0.016]) ringBand(c.f, X(c, -0.37), Z(c, -0.325), X(c, 0.37), Z(c, 0.025), Y(c, y), 0.016 * c.Hs, 0.014, c.wc(stone));
  box(c, -0.388, -0.343, 0.388, 0.043, u, 0.018, stone);
  const r = roof(c, -0.372, -0.327, 0.372, 0.027, u + 0.018, 0.17, slate, { kind: 'hip', trim: stone, overhang: 0.01 });
  // tall banded chimneys
  for (const a of [-0.24, -0.11, 0.11, 0.24]) {
    box(c, a - 0.02, -0.17, a + 0.02, -0.125, u, r - u + 0.07, brick);
    for (const y of [r - 0.01, r + 0.035]) box(c, a - 0.025, -0.175, a + 0.025, -0.12, y, 0.012, stone);
    box(c, a - 0.027, -0.177, a + 0.027, -0.118, r + 0.07, 0.018, stone);
  }
  // great front gable
  const t = box(c, -0.11, -0.03, 0.11, 0.045, u + 0.018, 0.09, brick);
  for (const a of [-0.055, 0, 0.055]) pane(c, a, 0.045, 0, 1, 0.018, u + 0.036, u + 0.092, 0.43);
  box(c, -0.118, -0.036, 0.118, 0.053, t, 0.014, stone);
  tri(c, [[-0.11, t + 0.014, 0.047], [0.11, t + 0.014, 0.047], [0, t + 0.13, 0.047]], brick);
  tri(c, [[0.11, t + 0.014, -0.032], [-0.11, t + 0.014, -0.032], [0, t + 0.13, -0.032]], brick);
  slope(c, [[-0.12, t + 0.014, 0.053], [0, t + 0.142, 0.053], [0, t + 0.142, -0.04], [-0.12, t + 0.014, -0.04]], stone);
  slope(c, [[0, t + 0.142, 0.053], [0.12, t + 0.014, 0.053], [0.12, t + 0.014, -0.04], [0, t + 0.142, -0.04]], shade(stone, 0.88));
  // corner tourelles with domed caps
  for (const a of [-0.38, 0.38]) {
    for (const b of [-0.32, 0.02]) {
      cyl(c, a, b, 0.14, 0.03, 0.06, stone, 12, 0.064);
      cyl(c, a, b, 0.2, 0.062, u - 0.11, brick, 12);
      for (const y of [g - 0.012, u - 0.004, u + 0.09]) cyl(c, a, b, y, 0.069, 0.018, stone, 12);
      const d = dome(c, a, b, u + 0.108, 0.063, slate, 1.45, 12);
      cyl(c, a, b, d - 0.012, 0.012, 0.035, stone, 8);
      cyl(c, a, b, d + 0.023, 0.004, 0.04, P.gold, 4, 0.001);
    }
  }
  door(c, 0, 0.025, 0.14, 0.15, stone, true, 0.028, 0.012);
  door(c, 0, 0.025, 0.105, 0.128, rgb('#2f3f5a'), true, 0.028, 0.018);
  for (const a of [-0.11, 0.11]) {
    box(c, a - 0.006, 0.075, a + 0.006, 0.087, 0, 0.1, DARK);
    if (c.on) c.f.box(c.e, X(c, a), Y(c, 0.1), Z(c, 0.081), 0.022, 0.026, 0.022, rgb('#6fa2ff'), { e: 2.7 });
    else c.f.box(c.s, X(c, a), Y(c, 0.1), Z(c, 0.081), 0.022, 0.026, 0.022, c.wc(rgb('#3d5a86')));
  }
  sign(c, -0.07, 0.07, 0.036, g - 0.052, 0.02, SIGN_BLUE);
  policeYard(c, 0.1);
  flag(c, -0.43, 0.1, 0.3);
}

// Japanese koban police box: rounded two-storey booth, big red lamp, radio mast and a yard full of bicycles.
function policeKoban(lot: Lot): void {
  const c = mk(lot, 5837, '#bdbcb4', '#85847c');
  const tile = rgb('#a9603f'), white = rgb('#f3f1ea'), navy = rgb('#284a7c'), deck = rgb('#7d8790');
  const g = blk(c, -0.24, -0.28, 0.14, -0.02, 0, 1, { wall: tile, trim: white, roof: deck, bay: 0.12, wFrac: 0.7, winH: 0.72, blind: [0, 3] }, 1);
  cyl(c, -0.24, -0.15, 0, 0.13, g - 0.004, tile, 20);
  box(c, -0.29, -0.31, 0.17, 0.015, g, 0.02, navy);
  cyl(c, -0.24, -0.15, g - 0.002, 0.155, 0.026, navy, 20);
  const uy = g + 0.026;
  const u = blk(c, -0.23, -0.27, 0.12, -0.04, uy, 1, { wall: white, trim: navy, roof: deck, bay: 0.09, wFrac: 0.66, winH: 0.58, blind: [3], office: true }, 2);
  cyl(c, -0.23, -0.155, uy, 0.112, u - uy - 0.004, white, 20);
  for (const q of [1.75, 2.45, 3.15, 3.85]) {
    const nu = Math.cos(q), nv = Math.sin(q);
    c.f.face(c.g, X(c, -0.23) + nu * 0.112 * c.K, Z(c, -0.155) + nv * 0.112 * c.K, nu, nv, -0.022 * c.K, 0.022 * c.K, Y(c, uy + 0.028), Y(c, u - 0.028), dayGlassTint(GLASS, COOL_LIT, c.on, 0.14), c.on ? 0.18 : 0, 0.005);
  }
  // oversailing roof, tipped toward the street
  slope(c, [[-0.36, u + 0.014, 0.04], [0.19, u + 0.014, 0.04], [0.19, u + 0.075, -0.31], [-0.36, u + 0.075, -0.31]], navy);
  slope(c, [[-0.36, u + 0.002, 0.04], [0.19, u + 0.002, 0.04], [0.19, u + 0.014, 0.04], [-0.36, u + 0.014, 0.04]], white);
  for (const a of [-0.2, 0.08]) box(c, a - 0.006, -0.22, a + 0.006, -0.208, u, 0.055, white);
  cyl(c, 0.07, -0.24, u + 0.04, 0.006, 0.3, DARK, 5);
  for (const y of [u + 0.24, u + 0.29]) box(c, 0.04, -0.243, 0.1, -0.237, y, 0.007, white);
  if (c.on) beacon(c.f, X(c, 0.07), Z(c, -0.24), Y(c, u + 0.34), 0.018);
  // glazed door, red globe lamp and sign
  door(c, -0.05, -0.02, 0.14, 0.105, navy, false, 0, 0.006);
  panes(c, -0.11, 0.01, -0.02, 0.008, 0.094, 2, 0.21, GLASS, 0.01);
  box(c, -0.055, -0.018, -0.045, 0.028, uy + 0.086, 0.007, DARK);
  if (c.on) c.f.dome(c.e, X(c, -0.05), Y(c, uy + 0.05), Z(c, 0.032), 0.028 * (0.6 + 0.4 * c.K), rgb('#ff4638'), 10, 4, 1.1, 2.6);
  else c.f.dome(c.s, X(c, -0.05), Y(c, uy + 0.05), Z(c, 0.032), 0.028 * (0.6 + 0.4 * c.K), c.wc(rgb('#8f3a34')), 10, 4, 1.1);
  sign(c, -0.13, 0.03, 0.015, g + 0.003, 0.015, SIGN_BLUE);
  // neighbourhood map board and bicycle stands
  for (const a of [0.22, 0.38]) box(c, a - 0.006, -0.12, a + 0.006, -0.108, 0, 0.13, DARK);
  box(c, 0.205, -0.116, 0.395, -0.106, 0.055, 0.09, white, navy);
  for (let i = 0; i < 9; i++) paint(c, 0.23 + (i % 3) * 0.07, -0.106, 0, 1, 0.026, 0.065 + Math.floor(i / 3) * 0.025, 0.082 + Math.floor(i / 3) * 0.025, i % 4 === 0 ? rgb('#6a9a4a') : rgb('#9ab0c4'), 0.004);
  box(c, 0.19, -0.43, 0.43, -0.25, 0.12, 0.014, white, navy);
  for (const a of [0.2, 0.42]) for (const b of [-0.42, -0.27]) box(c, a - 0.005, b - 0.005, a + 0.005, b + 0.005, 0, 0.12, DARK);
  detail(c.f, () => {
    for (let i = 0; i < 6; i++) {
      const a = 0.215 + i * 0.038;
      for (const b of [-0.39, -0.3]) box(c, a - 0.004, b - 0.018, a + 0.004, b + 0.018, 0, 0.036, DARK);
      box(c, a - 0.003, -0.373, a + 0.003, -0.317, 0.028, 0.007, i % 2 === 0 ? navy : white);
      box(c, a - 0.008, -0.315, a + 0.008, -0.307, 0.036, 0.008, DARK);
    }
    for (let i = 0; i < 6; i++) cyl(c, -0.4 + i * 0.075, -0.4, 0, 0.033, 0.03, P.hedge, 8, 0.022);
  });
  policeYard(c, 0.08);
  tree(c, -0.41, 0.0, 0.85, 62);
  tree(c, 0.39, 0.0, 0.75, 63);
  lamp(c, 0.17, 0.08);
}

// Real reference: inverted-pyramid civic halls (Tempe Municipal Building): each floor oversails the one below.
function policeInvertedPyramid(lot: Lot): void {
  const c = mk(lot, 5838, '#c2bdb1', '#8a867c');
  const conc = rgb('#cfc5b0'), dark = rgb('#8f8676'), bronze = rgb('#8a6a45'), solar = rgb('#3d5a80');
  const cb = -0.15;
  // sunken court around the base
  box(c, -0.3, cb - 0.21, 0.3, cb + 0.21, 0, 0.01, dark);
  lawn(c.f, X(c, -0.28), Z(c, cb - 0.19), X(c, 0.28), Z(c, cb + 0.19), c.wc(P.lawnDark), c.py + 0.01);
  const sizes: XY[] = [[0.15, 0.1], [0.215, 0.14], [0.28, 0.18], [0.345, 0.225], [0.41, 0.27]];
  let y = 0.018;
  for (let i = 0; i < 4; i++) {
    const [ha, hb] = sizes[i];
    const [na, nb] = sizes[i + 1];
    gbox(c, -ha, cb - hb, ha, cb + hb, y, 0.066, bronze, 0.14 + i * 0.022);
    detail(c.f, () => {
      const n = 3 + i * 2;
      for (let k = 0; k <= n; k++) {
        const a = -ha + (2 * ha * k) / n;
        box(c, a - 0.003, cb + hb, a + 0.003, cb + hb + 0.006, y, 0.066, conc);
      }
    });
    const y0 = y + 0.066, y1 = y0 + 0.046;
    // sloped soffit fascia from this floor's edge out to the next one
    const lo: XY[] = [[-ha, cb + hb], [ha, cb + hb], [ha, cb - hb], [-ha, cb - hb]];
    const hi: XY[] = [[-na, cb + nb], [na, cb + nb], [na, cb - nb], [-na, cb - nb]];
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      slope(c, [[lo[k][0], y0, lo[k][1]], [lo[j][0], y0, lo[j][1]], [hi[j][0], y1, hi[j][1]], [hi[k][0], y1, hi[k][1]]], k % 2 === 0 ? conc : shade(conc, 0.86));
    }
    slope(c, [[-na, y1, cb + nb], [na, y1, cb + nb], [na, y1, cb - nb], [-na, y1, cb - nb]], dark);
    y = y1;
  }
  box(c, -0.41, cb - 0.27, 0.41, cb + 0.27, y, 0.03, conc);
  par(c, -0.41, cb - 0.27, 0.41, cb + 0.27, y + 0.03, conc, rgb('#77716a'));
  const ry = y + 0.034;
  for (let i = 0; i < 4; i++) slope(c, [[-0.34, ry + 0.01, cb - 0.16 + i * 0.1 + 0.06], [-0.04, ry + 0.01, cb - 0.16 + i * 0.1 + 0.06], [-0.04, ry + 0.04, cb - 0.16 + i * 0.1], [-0.34, ry + 0.04, cb - 0.16 + i * 0.1]], solar);
  box(c, 0.04, cb - 0.17, 0.2, cb - 0.03, ry, 0.06, dark, conc);
  detail(c.f, () => hvac(c.f, X(c, 0.29), Z(c, cb + 0.1), Y(c, ry) + 0.002, 0.11, 0.08, 0.045));
  cyl(c, 0.3, cb - 0.14, ry, 0.007, 0.22, DARK, 6, 0.004);
  if (c.on) beacon(c.f, X(c, 0.3), Z(c, cb - 0.14), Y(c, ry + 0.22), 0.02);
  // entrance bridge across the court
  box(c, -0.07, cb + 0.1, 0.07, 0.17, 0.02, 0.018, conc);
  for (const a of [-0.068, 0.068]) box(c, a - 0.004, cb + 0.215, a + 0.004, 0.168, 0.038, 0.028, dark);
  door(c, 0, cb + 0.1, 0.09, 0.05, rgb('#2f3f5a'), false, 0.038, 0.008);
  sign(c, -0.06, 0.06, 0.17, 0.022, 0.015, SIGN_BLUE);
  for (const a of [-0.11, 0.11]) lantern(c, a, 0.15, 0.05);
  policeYard(c, 0.18);
  lamp(c, -0.41, 0.15);
  lamp(c, 0.41, 0.15);
  flag(c, -0.4, -0.02, 0.3);
}

// Modern command tower: a low precinct beside a slim stem carrying a glazed operations pod.
function policeCommandPod(lot: Lot): void {
  const c = mk(lot, 5839, '#c5c8c9', '#8d9193');
  const white = rgb('#eceeec'), navy = rgb('#28406a'), slate = rgb('#56616e'), sky = rgb('#7fb4dc');
  const g = blk(c, -0.43, -0.4, 0.05, -0.02, 0, 2, { wall: slate, trim: white, roof: white, bay: 0.08, wFrac: 0.8, winH: 0.46, office: true }, 1);
  box(c, -0.44, -0.41, 0.06, -0.008, g, 0.03, white);
  par(c, -0.44, -0.41, 0.06, -0.008, g + 0.03, navy, rgb('#848b92'));
  // wedge-shaped briefing room on the roof
  const w = g + 0.034;
  slope(c, [[-0.38, w + 0.04, -0.12], [-0.14, w + 0.04, -0.12], [-0.14, w + 0.11, -0.34], [-0.38, w + 0.11, -0.34]], navy);
  paint(c, -0.26, -0.12, 0, 1, 0.12, w, w + 0.04, white, 0);
  tri(c, [[-0.14, w, -0.12], [-0.14, w, -0.34], [-0.14, w + 0.04, -0.12]], white);
  tri(c, [[-0.14, w, -0.34], [-0.14, w + 0.11, -0.34], [-0.14, w + 0.04, -0.12]], white);
  tri(c, [[-0.38, w, -0.34], [-0.38, w, -0.12], [-0.38, w + 0.04, -0.12]], white);
  tri(c, [[-0.38, w + 0.11, -0.34], [-0.38, w, -0.34], [-0.38, w + 0.04, -0.12]], white);
  paint(c, -0.26, -0.34, 0, -1, 0.12, w, w + 0.11, white, 0);
  panes(c, -0.36, -0.16, -0.12, w + 0.006, w + 0.032, 4, 0.18);
  detail(c.f, () => hvac(c.f, X(c, -0.04), Z(c, -0.28), Y(c, w) + 0.002, 0.09, 0.07, 0.04));
  // stem and pod
  const a = 0.25, b = -0.19;
  cyl(c, a, b, 0, 0.085, 0.05, slate, 12, 0.062);
  cyl(c, a, b, 0.05, 0.05, 0.54, white, 12, 0.042);
  paint(c, a, b + 0.049, 0, 1, 0.01, 0.07, 0.56, navy, 0.004);
  cyl(c, a, b, 0.57, 0.05, 0.075, white, 12, 0.16);
  cyl(c, a, b, 0.645, 0.162, 0.016, navy, 12);
  const col = dayGlassTint(GLASS_DEEP, COOL_LIT, c.on, 0.14);
  for (let k = 0; k < 12; k++) {
    const q = ((k + 0.5) / 12) * Math.PI * 2;
    const nu = Math.cos(q), nv = Math.sin(q);
    const ap = 0.155 * c.K;
    c.f.face(c.g, X(c, a) + nu * ap, Z(c, b) + nv * ap, nu, nv, -ap * 0.25, ap * 0.25, Y(c, 0.665), Y(c, 0.735), col, c.on ? 0.14 + (k % 4) * 0.02 : 0, 0);
  }
  cyl(c, a, b, 0.661, 0.13, 0.078, slate, 12);
  cyl(c, a, b, 0.739, 0.17, 0.018, white, 12);
  cyl(c, a, b, 0.757, 0.14, 0.032, navy, 12, 0.07);
  cyl(c, a, b, 0.789, 0.035, 0.03, white, 10);
  cyl(c, a, b, 0.819, 0.006, 0.17, DARK, 5, 0.003);
  dome(c, a + 0.075, b, 0.779, 0.026, white, 0.9, 8);
  if (c.on) beacon(c.f, X(c, a), Z(c, b), Y(c, 0.985), 0.018);
  // glazed public entrance
  box(c, -0.3, -0.035, -0.06, 0.07, 0.115, 0.02, navy, white);
  gbox(c, -0.27, -0.019, -0.09, 0.03, 0, 0.108, GLASS, 0.21);
  for (const x of [-0.27, -0.18, -0.09]) box(c, x - 0.004, 0.03, x + 0.004, 0.038, 0, 0.115, white);
  sign(c, -0.26, -0.1, 0.07, 0.117, 0.016, SIGN_BLUE);
  box(c, -0.42, 0.04, -0.34, 0.075, 0, 0.19, navy, sky);
  for (const y of [0.1, 0.13, 0.16]) paint(c, -0.38, 0.075, 0, 1, 0.026, y, y + 0.012, sky, 0.004);
  policeYard(c, 0.09);
  tree(c, 0.4, 0.04, 0.75, 64);
  lamp(c, 0.05, 0.09);
}

// Smart precinct shaped as a wedge: a solar roof sweeping from the ground up over a glazed front.
function policeSolarWedge(lot: Lot): void {
  const c = mk(lot, 5840, '#c8ccc3', '#90958b');
  const white = rgb('#eef0ea'), solar = rgb('#2f4f7d'), solarLt = rgb('#4f75a8'), blue = rgb('#2b62b4'), timber = rgb('#bd9060');
  const a0 = -0.42, a1 = 0.25, bf = -0.02, bk = -0.43, hf = 0.37, hb = 0.04;
  slope(c, [[a0, hf, bf], [a1, hf, bf], [a1, hb, bk], [a0, hb, bk]], white);
  slope(c, [[a0, 0, bf], [a1, 0, bf], [a1, hf, bf], [a0, hf, bf]], timber);
  slope(c, [[a1, 0, bk], [a0, 0, bk], [a0, hb, bk], [a1, hb, bk]], white);
  for (const [a, sa] of [[a1, 1], [a0, -1]] as XY[]) {
    const near = sa > 0 ? bf : bk, far = sa > 0 ? bk : bf;
    const yn = sa > 0 ? hf : hb, yf = sa > 0 ? hb : hf;
    tri(c, [[a, 0, near], [a, 0, far], [a, yn, near]], shade(white, 0.9));
    tri(c, [[a, 0, far], [a, yf, far], [a, yn, near]], shade(white, 0.9));
  }
  // solar field riding just above the slope
  const at = (t: number): [number, number] => [bk + (bf - bk) * t, hb + (hf - hb) * t + 0.007];
  for (let row = 0; row < 4; row++) {
    const [b0, y0] = at(0.08 + row * 0.22);
    const [b1, y1] = at(0.08 + row * 0.22 + 0.18);
    for (let k = 0; k < 5; k++) {
      const x0 = a0 + 0.025 + k * 0.127;
      slope(c, [[x0, y1, b1], [x0 + 0.115, y1, b1], [x0 + 0.115, y0, b0], [x0, y0, b0]], (row + k) % 3 === 0 ? solarLt : solar);
    }
  }
  // three glazed storeys with floor plates
  for (let fl = 0; fl < 3; fl++) {
    const y = 0.022 + fl * 0.112;
    for (let k = 0; k < 7; k++) pane(c, a0 + 0.05 + k * 0.095, bf, 0, 1, 0.039, y, y + 0.082, 0.14 + ((k + fl * 2) % 5) * 0.018, GLASS, 0.007);
    box(c, a0 - 0.004, bf, a1 + 0.004, bf + 0.02, y + 0.09, 0.012, white);
  }
  box(c, a0 - 0.012, bf - 0.006, a1 + 0.012, bf + 0.03, hf, 0.024, blue, white);
  // blue signal blade
  const t = box(c, 0.29, -0.3, 0.35, -0.08, 0, 0.55, blue, white);
  box(c, 0.3, -0.2, 0.34, -0.18, t, 0.09, white);
  if (c.on) beacon(c.f, X(c, 0.32), Z(c, -0.19), Y(c, t + 0.09), 0.022);
  for (let i = 0; i < 5; i++) paint(c, 0.32, -0.08, 0, 1, 0.018, 0.2 + i * 0.06, 0.225 + i * 0.06, white, 0.004);
  const q = blk(c, 0.27, -0.06, 0.44, 0.07, 0, 1, { wall: white, trim: blue, roof: white, bay: 0.085, wFrac: 0.74, office: true }, 1);
  par(c, 0.27, -0.06, 0.44, 0.07, q, blue, rgb('#848b92'));
  door(c, 0.355, 0.07, 0.07, 0.092, blue, false, 0, 0.012);
  // entrance canopy and sign
  box(c, -0.2, bf + 0.022, 0.04, 0.09, 0.112, 0.014, timber, white);
  for (const a of [-0.19, 0.03]) box(c, a - 0.005, 0.078, a + 0.005, 0.088, 0, 0.112, white);
  sign(c, -0.16, 0.0, 0.09, 0.11, 0.016, SIGN_BLUE);
  detail(c.f, () => {
    for (let i = 0; i < 4; i++) {
      const a = 0.31 + (i % 2) * 0.07;
      const b = -0.42 + Math.floor(i / 2) * 0.055;
      box(c, a, b, a + 0.035, b + 0.022, 0, 0.05, white, blue);
    }
  });
  policeYard(c, 0.1);
  tree(c, 0.41, -0.22, 0.75, 65);
  lamp(c, -0.42, 0.09);
}

// ============================================================================
// REGISTRY
// ============================================================================

export const CIVIC_SERVICES2_CATALOG: readonly CivicStyleEntry[] = [
  { id: 'cs2_school_scholar_academy', label: 'Tiled-Eave Scholar Academy', style: 'Chinese Shuyuan', fn: schoolScholarAcademy, structure: 'school', minEra: 1, maxEra: 3 },
  { id: 'cs2_school_madrasa', label: 'Tiled-Portal Madrasa School', style: 'Timurid Madrasa', fn: schoolMadrasa, structure: 'school', minEra: 1 },
  { id: 'cs2_school_roundhouses', label: 'Thatched Roundhouse School', style: 'African Vernacular', fn: schoolRoundhouses, structure: 'school', minEra: 1, maxEra: 3 },
  { id: 'cs2_school_guild_jettied', label: 'Half-Timbered Guild School', style: 'Late Medieval Timber Frame', fn: schoolGuildJettied, structure: 'school', minEra: 1 },
  { id: 'cs2_school_gothic_tower', label: 'Gothic Gate-Tower School', style: 'Collegiate Gothic', fn: schoolGothicQuad, structure: 'school', minEra: 2 },
  { id: 'cs2_school_sawtooth_trade', label: 'Sawtooth-Roof Trade School', style: 'Industrial Technical School', fn: schoolSawtoothTrade, structure: 'school', minEra: 2 },
  { id: 'cs2_school_prairie', label: 'Prairie Eaves School', style: 'Prairie School', fn: schoolPrairie, structure: 'school', minEra: 3 },
  { id: 'cs2_school_umbrella_shells', label: 'Concrete Umbrella School', style: 'Thin-Shell Modern', fn: schoolUmbrellaShells, structure: 'school', minEra: 4 },
  { id: 'cs2_school_hex_pods', label: 'Honeycomb Cluster School', style: 'Cluster Modern', fn: schoolHexPods, structure: 'school', minEra: 4 },
  { id: 'cs2_school_rooftop_track', label: 'Rooftop Running-Track School', style: 'Vertical Campus', fn: schoolRooftopTrack, structure: 'school', minEra: 5 },
  { id: 'cs2_hosp_asklepion', label: 'Healing Temple and Sacred Spring', style: 'Greek Asklepieion', fn: hospAsklepion, structure: 'hospital', minEra: 1, maxEra: 3 },
  { id: 'cs2_hosp_bimaristan', label: 'Honeycomb-Dome Bimaristan', style: 'Zengid Islamic', fn: hospBimaristan, structure: 'hospital', minEra: 1 },
  { id: 'cs2_hosp_physic_garden', label: 'Apothecary House and Physic Garden', style: 'Apothecary Vernacular', fn: hospPhysicGarden, structure: 'hospital', minEra: 1, maxEra: 3 },
  { id: 'cs2_hosp_cross_ward', label: 'Cross-Plan Lantern Hospital', style: 'Lombard Renaissance', fn: hospCrossWard, structure: 'hospital', minEra: 2 },
  { id: 'cs2_hosp_radial_star', label: 'Radial Star-Plan Hospital', style: 'Victorian Radial Plan', fn: hospRadialStar, structure: 'hospital', minEra: 2 },
  { id: 'cs2_hosp_cottage', label: 'Gabled Cottage Hospital', style: 'Arts and Crafts', fn: hospCottage, structure: 'hospital', minEra: 2 },
  { id: 'cs2_hosp_tropical_veranda', label: 'Stilted Veranda Hospital', style: 'Tropical Colonial', fn: hospTropicalVeranda, structure: 'hospital', minEra: 2 },
  { id: 'cs2_hosp_cloverleaf', label: 'Cloverleaf Tower Hospital', style: 'Expressive Brutalism', fn: hospCloverleaf, structure: 'hospital', minEra: 4 },
  { id: 'cs2_hosp_garden_terrace', label: 'Hanging-Garden Terrace Hospital', style: 'Biophilic Tropical', fn: hospGardenTerrace, structure: 'hospital', minEra: 5 },
  { id: 'cs2_hosp_ring_clinic', label: 'Ring Garden Clinic', style: 'Contemporary Healing', fn: hospRingClinic, structure: 'hospital', minEra: 5 },
  { id: 'cs2_fire_vigiles', label: 'Roman Watchmen Barracks', style: 'Roman Vigiles', fn: fireVigiles, structure: 'fire_station', minEra: 1, maxEra: 3 },
  { id: 'cs2_fire_edo_lookout', label: 'Edo Watchtower Firehouse', style: 'Edo Japanese', fn: fireEdoLookout, structure: 'fire_station', minEra: 1, maxEra: 3 },
  { id: 'cs2_fire_pump_barn', label: 'Thatched Pump Barn', style: 'Village Vernacular', fn: firePumpBarn, structure: 'fire_station', minEra: 1, maxEra: 3 },
  { id: 'cs2_fire_chateau', label: 'Chateau Turret Fire Hall', style: 'Chateauesque', fn: fireChateau, structure: 'fire_station', minEra: 2 },
  { id: 'cs2_fire_flatiron', label: 'Flatiron Corner Firehouse', style: 'Wedge Commercial Brick', fn: fireFlatiron, structure: 'fire_station', minEra: 2 },
  { id: 'cs2_fire_iron_shed', label: 'Iron-and-Glass Engine Shed', style: 'Victorian Iron and Glass', fn: fireIronShed, structure: 'fire_station', minEra: 2 },
  { id: 'cs2_fire_expressionist', label: 'Clinker Brick Tower Firehouse', style: 'Brick Expressionism', fn: fireExpressionist, structure: 'fire_station', minEra: 3 },
  { id: 'cs2_fire_ranger_lookout', label: 'Forest Ranger Fire Lookout', style: 'National Park Rustic', fn: fireRangerLookout, structure: 'fire_station', minEra: 3 },
  { id: 'cs2_fire_folded_roof', label: 'Zigzag Red-Roof Fire Station', style: 'Folded Plate Modern', fn: fireFoldedRoof, structure: 'fire_station', minEra: 4 },
  { id: 'cs2_fire_drone_hub', label: 'Drone Response Fire Hub', style: 'Smart City', fn: fireDroneHub, structure: 'fire_station', minEra: 5 },
  { id: 'cs2_police_stockade', label: 'Log Stockade Constable Post', style: 'Frontier Palisade', fn: policeStockade, structure: 'police_station', minEra: 1, maxEra: 3 },
  { id: 'cs2_police_lockup', label: 'Village Lock-Up and Pillory', style: 'English Vernacular', fn: policeLockup, structure: 'police_station', minEra: 1, maxEra: 3 },
  { id: 'cs2_police_gatehouse', label: 'Twin-Tower Gate Guardhouse', style: 'Medieval Gatehouse', fn: policeGatehouse, structure: 'police_station', minEra: 1 },
  { id: 'cs2_police_desert_fort', label: 'Desert Patrol Fort', style: 'Levantine Desert Post', fn: policeDesertFort, structure: 'police_station', minEra: 2 },
  { id: 'cs2_police_frontier', label: 'Sheriff Office and Stone Jail', style: 'Western False Front', fn: policeFrontier, structure: 'police_station', minEra: 2 },
  { id: 'cs2_police_banded_yard', label: 'Striped-Brick Police Headquarters', style: 'Queen Anne Revival', fn: policeBandedYard, structure: 'police_station', minEra: 2 },
  { id: 'cs2_police_koban', label: 'Corner Koban Police Box', style: 'Japanese Koban', fn: policeKoban, structure: 'police_station', minEra: 3 },
  { id: 'cs2_police_inverted_pyramid', label: 'Upside-Down Pyramid Precinct', style: 'Inverted Modernism', fn: policeInvertedPyramid, structure: 'police_station', minEra: 4 },
  { id: 'cs2_police_command_pod', label: 'Command Pod Tower Precinct', style: 'High-Tech Civic', fn: policeCommandPod, structure: 'police_station', minEra: 5 },
  { id: 'cs2_police_solar_wedge', label: 'Solar Wedge Precinct', style: 'Net-Zero Civic', fn: policeSolarWedge, structure: 'police_station', minEra: 5 },
];
