/**
 * 35 detached houses ('house'). Registered via this file's RES_HOUSES_CATALOG array.
 *
 * 12 Age I vernaculars (no plate glass, no concrete), 12 Age II period houses and 11 Age III modern houses, each on a
 * 1x1 or 2x2 lot with a yard (lawn or earth), paths, fences and trees. House dimensions scale with `m` (capped at 0.62)
 * so a 2x2 lot keeps the same house in a bigger garden.
 *
 * Invariants (see tools/catalog700/BRIEF.md): merged vertex-colour batches only; every vertex inside the lot; zero
 * emissive when unpowered or boarded; day glass via dayGlassTint; >= 0.004 offsets for doors / trim proud of walls;
 * random salts 3300-3349 (design n uses 3300 + n).
 */
import { mix, rgb, shade, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  balconyRow,
  car,
  chimneyStack,
  detail,
  fence,
  flagPole,
  hash01,
  lampPost,
  lawn,
  mansard,
  pad,
  pitchedRoof,
  plinth,
  portico,
  weatherCol,
  windowRows,
  windowedBlock,
  type Lot,
} from '../kit.ts';
import { cropBed, flowerPatch, groundPath, groundRect, shrub, stepStones } from '../homeVariants.ts';
import { WARM_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import { archFace } from '../heroKit.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, wallWindows, winTrim } from './resTrim.ts';

type F = Lot['f'];

interface C {
  lot: Lot;
  f: F;
  hu: number;
  hv: number;
  /** House scale: min(hu, 0.62). */
  m: number;
  /** v shift that pushes the house back on big lots (0 on 1x1). */
  vs: number;
  big: boolean;
  boarded: boolean;
  lit: number;
  seed: number;
  /** Weathered colour from a hex string. */
  k: (hex: string) => RGB;
  /** Weathered colour from an RGB. */
  wc: (c: RGB) => RGB;
  rr: (q: number) => number;
  pk: <T>(arr: readonly T[], q: number) => T;
}

const Y0 = 0.008;
const WINDAY = rgb('#566f82');
const GLOW = rgb('#ffd480');
const ROSE = rgb('#e0607a');
const MARIGOLD = rgb('#f2c03c');
const LAVENDER = rgb('#a48ad8');
const DAISY = rgb('#f6f2e6');
const LEAF = rgb('#57903c');

function mk(lot: Lot, n: number, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 43;
  const salt = 3300 + n;
  const m = Math.min(lot.hu, lot.hv, 0.62);
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    m,
    vs: -(lot.hv - m) * 0.5,
    big: lot.hu > 0.75,
    boarded,
    lit: boarded ? 0 : lot.lit,
    seed,
    k: (hex: string) => weatherCol(lot, rgb(hex)),
    wc: (col: RGB) => weatherCol(lot, col),
    rr: (q: number) => hash01(seed + q * 19, q * 31 + 7, salt),
    pk: <T>(arr: readonly T[], q: number): T => stratifiedPick(arr, lot.tx + q * 5, lot.ty + q * 3, salt),
  };
}

/** Steady warm lantern (2.85 band); a dull grey housing when unpowered. */
function lantern(c: C, u: number, v: number, y: number): void {
  if (c.lit > 0 && !c.boarded) c.f.box(c.f.b.e, u, y, v, 0.018, 0.02, 0.018, GLOW, { e: 2.85 });
  else c.f.box(c.f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#4d535c'));
}

/** Small lit window block for walls that are not flat (round huts, domes): residential glow band when powered. */
function wnd(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number): void {
  if (c.lit > 0 && !c.boarded) c.f.box(c.f.b.e, u, y, v, su, sy, sv, mix(WINDAY, WARM_LIT, 0.15), { e: 0.5 + 0.3 * hash01(u * 91 + v * 37, y * 53, 3349) });
  else c.f.box(c.f.b.s, u, y, v, su, sy, sv, WINDAY);
}

/** Flat window pane on the plane through (cu, cv) with outward normal (nu, nv), optional frame plate behind it. */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, frame: RGB | null = null, day: RGB = WINDAY, underEaves = false): void {
  const f = c.f;
  if (Math.abs(nu) < 0.01) {
    t0 -= cu;
    t1 -= cu;
  }
  if (frame) f.face(f.b.s, cu, cv, nu, nv, t0 - 0.007, t1 + 0.007, y0 - 0.007, y1 + 0.009, frame, 0, 0.002);
  const on = c.lit > 0 && !c.boarded;
  const e = on ? 0.42 + 0.36 * hash01(cu * 31 + t0 * 17 + cv * 7 + c.seed, y0 * 53 + nu, 3349) : 0;
  f.face(f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(day, WARM_LIT, on, 0.15), e, 0.0045);
  winTrim(f, cu, cv, nu, nv, t0, t1, y0, y1, 0.0045, { trim: frame ?? undefined, noJambs: !!frame, noLintel: underEaves });
}

/** Front door proud of the +v wall at v = vEdge. */
function door(c: C, u: number, vEdge: number, y: number, w: number, h: number, col: RGB): void {
  c.f.rbox(c.f.b.s, u - w / 2, vEdge + 0.005, u + w / 2, vEdge + 0.013, y, h, col);
  doorTrimAt(c.f, u, vEdge, 0, 1, y, w, h, col, 0.013);
}

/** Stacked slabs (logs, stone courses, board-formed concrete): alternating colours with a 1.5 mm relief. */
function courseWalls(f: F, u0: number, v0: number, u1: number, v1: number, y: number, h: number, cols: RGB[], top: RGB, ch = 0.02): void {
  const n = Math.max(2, Math.round(h / ch));
  const hh = h / n;
  for (let i = 0; i < n; i++) {
    const o = i % 2 === 1 ? 0.0015 : 0;
    f.rbox(f.b.s, u0 - o, v0 - o, u1 + o, v1 + o, y + i * hh, hh, cols[i % cols.length], i === n - 1 ? { top } : {});
  }
}

function palm(c: C, u: number, v: number, h = 0.2): void {
  const f = c.f, s = f.b.s;
  f.cyl(s, u, Y0, v, 0.008, h, c.k('#8a6f4c'), 5, 0.006);
  f.dome(s, u, Y0 + h - 0.014, v, 0.05, c.k('#4f8f3a'), 7, 2, 0.45);
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      const du = Math.cos(a), dv = Math.sin(a);
      f.tri(s, [u + du * 0.01 - dv * 0.01, Y0 + h - 0.002, v + dv * 0.01 + du * 0.01], [u + du * 0.01 + dv * 0.01, Y0 + h - 0.002, v + dv * 0.01 - du * 0.01], [u + du * 0.075, Y0 + h - 0.03, v + dv * 0.075], c.k('#3f7f32'));
    }
  });
}

function birch(c: C, u: number, v: number, h = 0.14): void {
  const f = c.f;
  f.cyl(f.b.s, u, Y0, v, 0.006, h, c.k('#e8e4d8'), 5, 0.005);
  f.dome(f.b.s, u, Y0 + h - 0.02, v, 0.04, c.k('#8cb74a'), 6, 2, 0.9);
}

/** Corner trees that fill the bigger garden of a 2x2 lot. */
function bigTrees(c: C, conifer = false): void {
  if (!c.big) return;
  const { f, hu, hv } = c;
  f.tree(-hu * 0.8, hv * 0.76, 0.5, 0.13, conifer, Y0);
  f.tree(hu * 0.8, hv * 0.72, 0.46, 0.17, conifer, Y0);
  f.tree(-hu * 0.78, -hv * 0.8, 0.5, 0.21, conifer, Y0);
}

/** Sloped quad strip from a wall line down to a beam (lean-to / veranda roof). Upward facing. */
function leanTo(f: F, u0: number, u1: number, vWall: number, yWall: number, vOut: number, yOut: number, col: RGB): void {
  f.quad(f.b.s, [u0, yWall, vWall], [u0, yOut, vOut], [u1, yOut, vOut], [u1, yWall, vWall], col);
  // fascia board along the outer edge
  f.rbox(f.b.s, u0, vOut - 0.004, u1, vOut + 0.004, yOut - 0.012, 0.014, shade(col, 0.7));
}

/** Row of slim posts along u at v. */
function posts(f: F, u0: number, u1: number, v: number, y: number, h: number, n: number, col: RGB, w = 0.012): void {
  for (let i = 0; i < n; i++) {
    const pu = n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1);
    f.box(f.b.s, pu, y, v, w, h, w, col);
  }
}

/** Triangular teeth along a +v facing wall (painted zig-zag); `y` is the base, `h` the tooth height. */
function teeth(f: F, u0: number, u1: number, vFace: number, y: number, h: number, n: number, a: RGB, b: RGB): void {
  const tw = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const x0 = u0 + i * tw;
    f.tri(f.b.s, [x0, y, vFace], [x0 + tw, y, vFace], [x0 + tw / 2, y + h, vFace], i % 2 ? b : a);
  }
}

/** Near-only entry stoop steps + rail posts clear of the wall plane. */
function houseStoop(c: C, u: number, vEdge: number, y = Y0, w = 0.08, col: RGB = rgb('#e2dac8')): void {
  const f = c.f, sc = c.wc(col);
  detail(f, () => {
    f.rbox(f.b.s, u - w / 2, vEdge + 0.006, u + w / 2, vEdge + 0.026, y, 0.01, sc, { top: shade(sc, 1.08) });
    f.rbox(f.b.s, u - w / 2, vEdge + 0.026, u + w / 2, vEdge + 0.044, y, 0.005, shade(sc, 0.94), { top: sc });
    for (const sgn of [-1, 1]) f.box(f.b.m, u + sgn * (w / 2 - 0.004), y + 0.005, vEdge + 0.032, 0.005, 0.022, 0.005, c.wc(rgb('#4f5862')));
  });
}

/** Near-only hedged front garden strip (skipped when boarded). */
function houseHedge(c: C, u0: number, u1: number, v: number, d = 0.022): void {
  if (c.boarded || u1 - u0 < 0.06) return;
  const f = c.f;
  detail(f, () => {
    f.rbox(f.b.s, u0, v - d / 2, u1, v + d / 2, Y0, 0.022, c.wc(rgb('#3f7c35')), { top: c.wc(LEAF) });
    const n = Math.max(2, Math.floor((u1 - u0) / 0.08));
    for (let i = 0; i < n; i++) {
      const pu = u0 + ((i + 0.5) / n) * (u1 - u0);
      f.dome(f.b.s, pu, Y0 + 0.02, v, 0.013, c.wc(i % 2 ? LEAF : rgb('#3f7c35')), 5, 2, 0.9);
    }
  });
}

/** Near-only patio pergola on slim posts (height <= 0.04). */
function housePergola(c: C, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, h = 0.036): void {
  const f = c.f;
  detail(f, () => {
    for (const pu of [u0 + 0.006, u1 - 0.006]) {
      for (const pv of [v0 + 0.006, v1 - 0.006]) f.box(f.b.m, pu, y, pv, 0.006, h, 0.006, c.wc(rgb('#4f5862')));
    }
    const n = Math.max(3, Math.round((u1 - u0) / 0.04));
    for (let i = 0; i < n; i++) {
      const pu = u0 + (i / (n - 1)) * (u1 - u0);
      f.rbox(f.b.s, pu - 0.004, v0, pu + 0.004, v1, y + h, 0.005, col);
    }
  });
}

// ============================================================================
// AGE I (12)
// ============================================================================

/** 1. Ndebele painted homestead (Mpumalanga / Gauteng): bold geometric wall paintings, swept-earth yard, round thatched hut. Colours and motifs are generic, not a specific homestead. */
function buildNdebele(lot: Lot): void {
  const c = mk(lot, 0, 3301);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  const BLUE = k('#2f6fb5'), YEL = k('#f2c230'), RED = k('#d23b36'), GRN = k('#2f9a5a'), PINK = k('#f0a8bd');
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#b79566'), 0);
  const cream = k('#f8f1e2'), thatch = k('#c4a460');
  const u0 = -m * 0.84, u1 = m * 0.18, v0 = vs - m * 0.8, v1 = vs - m * 0.24, wh = 0.1;
  f.rbox(s, u0, v0, u1, v1, Y0, wh, cream, { top: thatch });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + wh + 0.004, 0.08, thatch, { kind: 'hip', overhang: 0.024, trim: k('#8a6f3c') });
  const vp = v1 + 0.007;
  f.face(s, 0, v1, 0, 1, u0 + 0.012, u1 - 0.012, Y0 + 0.008, Y0 + 0.026, BLUE, 0, 0.007);
  f.face(s, 0, v1, 0, 1, u0 + 0.012, u1 - 0.012, Y0 + wh - 0.02, Y0 + wh - 0.006, RED, 0, 0.007);
  const pu1 = u1 - 0.14;
  const nt = Math.max(3, Math.round((pu1 - u0 - 0.024) / 0.05));
  teeth(f, u0 + 0.012, pu1, vp, Y0 + 0.027, 0.02, nt, YEL, GRN);
  const wc = [0.3, 0.7].map((q) => u0 + (pu1 - u0) * q);
  for (const cu of wc) pane(c, cu, v1, 0, 1, cu - 0.026, cu + 0.026, Y0 + 0.05, Y0 + 0.074, YEL);
  const dx = u1 - 0.07;
  door(c, dx, v1, Y0, 0.05, 0.072, k('#573c2b'));
  f.face(s, dx, v1, 0, 1, -0.034, 0.034, Y0 + 0.074, Y0 + 0.082, YEL, 0, 0.011);
  lantern(c, u1 - 0.03, v1 + 0.016, Y0 + 0.07);
  // nested painted panels (red field, yellow, blue core) between the windows and beside the door
  const nest = (cu: number, cv: number, nu: number, nv: number, a: number, b: number, o: number): void => {
    const hw = (b - a) / 2, mid = (a + b) / 2;
    const tc = nu !== 0 ? 0 : mid;
    const cu2 = nu !== 0 ? cu : tc, cv2 = nu !== 0 ? mid : cv;
    f.face(s, cu2, cv2, nu, nv, -hw, hw, Y0 + 0.05, Y0 + 0.082, RED, 0, o);
    f.face(s, cu2, cv2, nu, nv, -hw + 0.008, hw - 0.008, Y0 + 0.057, Y0 + 0.075, YEL, 0, o + 0.002);
    if (hw > 0.03) f.face(s, cu2, cv2, nu, nv, -hw + 0.016, hw - 0.016, Y0 + 0.063, Y0 + 0.069, BLUE, 0, o + 0.004);
  };
  for (const [a, b] of [[u0 + 0.014, wc[0] - 0.04], [wc[0] + 0.04, wc[1] - 0.04], [wc[1] + 0.04, dx - 0.04]]) if (b - a > 0.03) nest(0, v1, 0, 1, a, b, 0.009);
  // side wall: window flanked by painted panels
  const sv = (v0 + v1) / 2;
  pane(c, u1, sv, 1, 0, -0.026, 0.026, Y0 + 0.05, Y0 + 0.074, YEL);
  for (const [a, b] of [[v0 + 0.02, sv - 0.045], [sv + 0.045, v1 - 0.02]]) if (b - a > 0.03) nest(u1, 0, 1, 0, a, b, 0.009);
  // painted courtyard wall with a decorated gate, and painted side walls
  const vw = hv - 0.1, wl = -hu + 0.06, wr = hu - 0.06, gx = dx;
  const wallCol = k('#f0d890');
  f.rbox(s, wl, vw - 0.011, gx - 0.07, vw + 0.011, Y0, 0.05, wallCol, { top: BLUE });
  f.rbox(s, gx + 0.07, vw - 0.011, wr, vw + 0.011, Y0, 0.05, wallCol, { top: BLUE });
  teeth(f, wl + 0.01, gx - 0.1, vw + 0.015, Y0 + 0.012, 0.024, Math.max(2, Math.round((gx - 0.1 - wl) / 0.05)), RED, GRN);
  teeth(f, gx + 0.1, wr - 0.01, vw + 0.015, Y0 + 0.012, 0.024, Math.max(2, Math.round((wr - gx - 0.1) / 0.05)), RED, GRN);
  f.rbox(s, wl, v0 - 0.02, wl + 0.022, vw - 0.011, Y0, 0.05, PINK, { top: YEL });
  f.rbox(s, wr - 0.022, v0 - 0.02, wr, vw - 0.011, Y0, 0.05, PINK, { top: YEL });
  for (const sg of [-1, 1]) {
    const pxc = gx + sg * 0.082;
    f.rbox(s, pxc - 0.015, vw - 0.02, pxc + 0.015, vw + 0.02, Y0, 0.075, sg < 0 ? RED : BLUE, { top: YEL });
    f.face(s, pxc, vw + 0.02, 0, 1, -0.009, 0.009, Y0 + 0.012, Y0 + 0.06, YEL, 0, 0.004);
    lantern(c, pxc, vw, Y0 + 0.075);
  }
  // round thatched hut with painted band, lit window and doorway
  const hr = m * 0.2, hx = m * 0.66, hz = vs - m * 0.52;
  f.cyl(s, hx, Y0, hz, hr, 0.07, k('#f6d9a0'), 12, hr, shade(k('#f6d9a0'), 0.85));
  f.cyl(s, hx, Y0 + 0.03, hz, hr + 0.003, 0.012, BLUE, 12, hr + 0.003);
  f.cyl(s, hx, Y0 + 0.064, hz, hr * 1.22, 0.085, thatch, 12, 0);
  f.rbox(s, hx - 0.014, hz + hr - 0.003, hx + 0.014, hz + hr + 0.009, Y0, 0.05, k('#573c2b'));
  wnd(c, hx + hr * 0.7, Y0 + 0.036, hz + hr * 0.7, 0.02, 0.02, 0.012);
  lantern(c, hx + 0.03, hz + hr + 0.012, Y0 + 0.052);
  // swept-earth yard patterns and the path
  groundRect(f, u0 - 0.03, v1 + 0.025, u1 + 0.06, vw - 0.035, k('#c9a274'), 1);
  groundRect(f, u0, v1 + 0.04, u1 + 0.03, vw - 0.06, k('#a98458'), 2);
  groundPath(f, dx, v1 + 0.012, gx, vw, 0.06, k('#e6cfa0'), 3);
  detail(f, () => {
    f.tree(-hu * 0.62, vs + m * 0.5, 0.45, 0.13, false, Y0);
    for (let i = 0; i < 3; i++) shrub(f, -m * 0.1 + i * 0.1, vw - 0.07 - (i % 2) * 0.04, 0.022, k('#5f8f4a'));
  });
  bigTrees(c);
}

/** 2. Kerala nalukettu: four tile-roofed wings around an open central courtyard (nadumuttam) with a basil (tulasi) platform. */
function buildNalukettu(lot: Lot): void {
  const c = mk(lot, 1, 3307);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#78a050'), 0);
  const plaster = k('#efe4cf'), lat = k('#b3693f'), tile = k('#b5543a'), tim = k('#6e4930'), trim = k('#7d5538');
  const a = m * 0.78, t = m * 0.34;
  const bv0 = vs - a * 0.86, bv1 = vs + a * 0.86 - 0.04;
  const yb = Y0 + 0.014, wh = 0.095, ry = yb + wh + 0.004;
  f.rbox(s, -a - 0.01, bv0 - 0.01, a + 0.01, bv1 + 0.01, Y0, 0.014, lat, { top: shade(lat, 1.12) });
  f.rbox(s, -a, bv1 - t, a, bv1, yb, wh, plaster, { top: tile });
  f.rbox(s, -a, bv0, a, bv0 + t, yb, wh, plaster, { top: tile });
  f.rbox(s, -a, bv0 + t, -a + t, bv1 - t, yb, wh, plaster, { top: tile });
  f.rbox(s, a - t, bv0 + t, a, bv1 - t, yb, wh, plaster, { top: tile });
  const rh = t * 0.55;
  pitchedRoof(f, -a, bv0, a, bv0 + t, ry, rh, tile, { overhang: 0.03, trim, ridgeU: true, gableWall: plaster });
  pitchedRoof(f, -a, bv1 - t, a, bv1, ry, rh, tile, { overhang: 0.03, trim, ridgeU: true, gableWall: plaster });
  pitchedRoof(f, -a, bv0 + t, -a + t, bv1 - t, ry, rh * 0.9, shade(tile, 0.96), { overhang: 0.03, trim, ridgeU: false, gableWall: plaster });
  pitchedRoof(f, a - t, bv0 + t, a, bv1 - t, ry, rh * 0.9, shade(tile, 0.96), { overhang: 0.03, trim, ridgeU: false, gableWall: plaster });
  // outer windows
  const wo = { bays: 5, wFrac: 0.42, winH: 0.04, lit: c.lit, col: tim, sill: trim };
  windowRows(f, -a, bv1 - t, a, bv1, 0, [yb + 0.035], c.seed, wo);
  windowRows(f, -a, bv0, a, bv0 + t, 2, [yb + 0.035], c.seed + 3, wo);
  windowRows(f, -a, bv0 + t, -a + t, bv1 - t, 3, [yb + 0.035], c.seed + 5, { ...wo, bays: 2 });
  windowRows(f, a - t, bv0 + t, a, bv1 - t, 1, [yb + 0.035], c.seed + 7, { ...wo, bays: 2 });
  // entrance pavilion (poomukham): posts and a small gabled roof, door behind
  door(c, 0, bv1, yb, 0.05, 0.07, tim);
  f.rbox(s, -0.12, bv1 + 0.004, 0.12, bv1 + 0.1, yb, 0.012, lat);
  posts(f, -0.1, 0.1, bv1 + 0.09, yb + 0.012, 0.06, 4, tim);
  pitchedRoof(f, -0.12, bv1 + 0.012, 0.12, bv1 + 0.1, yb + 0.076, 0.05, tile, { kind: 'gable', ridgeU: false, overhang: 0.012, trim, gableWall: plaster });
  lantern(c, 0.09, bv1 + 0.088, yb + 0.05);
  // courtyard: basil platform and a stone pad
  const cv = (bv0 + t + bv1 - t) / 2;
  pad(f, -0.045, cv - 0.045, 0.045, cv + 0.045, k('#e9dcc0'), yb, 0.016);
  f.dome(s, 0, yb + 0.016, cv, 0.022, k('#4f8f3a'), 6, 2, 0.9);
  groundPath(f, 0, bv1 + 0.1, 0, hv - 0.03, 0.07, k('#cdb98f'));
  palm(c, -hu * 0.8, hv * 0.76, 0.22);
  palm(c, hu * 0.8, hv * 0.8, 0.19);
  houseStoop(c, 0, bv1 + 0.1, Y0, 0.09, k('#e9dcc0'));
  houseHedge(c, -hu * 0.65, -0.1, hv * 0.82);
  houseHedge(c, 0.1, hu * 0.65, hv * 0.82);
  bigTrees(c);
}

/** 3. Russian izba with carved trim: log walls, gable to the street, carved bargeboards and window casings, porch, well-crane. */
function buildIzba(lot: Lot): void {
  const c = mk(lot, 2, 3313);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#79a257'), 0);
  const logA = k('#b98a50'), logB = k('#a97b43'), blue = k('#3d86bd'), white = k('#f0ead8'), roof = k('#9a8c74'), stone = k('#8e8a82');
  const u0 = -m * 0.36, u1 = m * 0.36, v0 = vs - m * 0.62, v1 = vs + m * 0.3;
  const yb = Y0 + 0.014, wh = 0.125;
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.014, stone);
  courseWalls(f, u0, v0, u1, v1, yb, wh, [logA, logB], roof);
  const ov = 0.04;
  const top = pitchedRoof(f, u0, v0, u1, v1, yb + wh + 0.004, 0.16, roof, { kind: 'gable', ridgeU: false, overhang: ov, thickness: 0.02, gableWall: logA, trim: white });
  // carved bargeboards along the street rakes
  const rv = v1 + ov + 0.006;
  emitStrut(f, s, [u0 - ov, yb + wh + 0.004, rv], [0, top - 0.004, rv], 0.007, blue);
  emitStrut(f, s, [u1 + ov, yb + wh + 0.004, rv], [0, top - 0.004, rv], 0.007, blue);
  f.box(s, 0, top - 0.002, rv, 0.014, 0.03, 0.008, white);
  // casings: two ground windows and an attic window
  for (const cu of [-m * 0.2, m * 0.05]) pane(c, cu, v1, 0, 1, cu - 0.03, cu + 0.03, yb + 0.045, yb + 0.1, blue);
  pane(c, 0, v1, 0, 1, -0.022, 0.022, yb + wh + 0.035, yb + wh + 0.085, white);
  // porch (kryltso) with a gabled hood
  const pu0 = u1 - 0.05, pu1 = u1 + 0.12, pv0 = v1 - 0.2, pv1 = v1 + 0.03;
  f.rbox(s, pu0, pv0, pu1, pv1, Y0, 0.085, logA, { top: roof });
  pitchedRoof(f, pu0, pv0, pu1, pv1, Y0 + 0.089, 0.045, roof, { kind: 'gable', ridgeU: false, overhang: 0.014, trim: white, gableWall: logB });
  door(c, (pu0 + pu1) / 2, pv1, Y0, 0.05, 0.065, k('#573f30'));
  f.rbox(s, pu0 + 0.01, pv1, pu1 - 0.01, pv1 + 0.03, Y0, 0.01, stone);
  lantern(c, pu1 - 0.016, pv1 + 0.016, Y0 + 0.066);
  // brick stove chimney
  f.box(s, -m * 0.14, yb + wh - 0.02, vs - m * 0.22, 0.044, 0.26, 0.044, k('#a8553f'), { top: shade(k('#a8553f'), 0.8) });
  f.box(s, -m * 0.14, yb + wh + 0.24, vs - m * 0.22, 0.056, 0.012, 0.056, stone);
  // well with crane
  const wx = -hu * 0.62, wz = hv * 0.55;
  f.box(s, wx, Y0, wz, 0.07, 0.034, 0.07, logB, { top: k('#3d5f78') });
  f.box(s, wx + 0.04, Y0, wz, 0.008, 0.12, 0.008, logA);
  emitStrut(f, s, [wx + 0.04, Y0 + 0.115, wz], [wx - 0.045, Y0 + 0.14, wz], 0.003, logA);
  detail(f, () => {
    fence(f, -hu + 0.05, -hv * 0.2, hu - 0.05, hv - 0.05, 0.028, k('#c9b894'), 0.16, Y0);
    birch(c, hu * 0.7, -hv * 0.1, 0.15);
    birch(c, -hu * 0.74, -hv * 0.5, 0.17);
    for (const [pu, col] of [[-0.3, ROSE], [0.34, MARIGOLD]] as const) if (!c.boarded) flowerPatch(f, pu * hu * 2, hv * 0.62, 0.04, col, LEAF);
  });
  groundPath(f, (pu0 + pu1) / 2, pv1 + 0.034, 0.02, hv - 0.04, 0.06, k('#cdbd98'));
  bigTrees(c, true);
}

/** 4. Hebridean blackhouse: thick drystone walls with rounded corners, a thatch roof set inside the wall head, weighted ropes, peat stack. */
function buildBlackhouse(lot: Lot): void {
  const c = mk(lot, 3, 3319);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6f8148'), 0);
  const stone = k('#a29e94'), turf = k('#7d8c58'), thatch = k('#c4ab5e');
  const u0 = -m * 0.66, u1 = m * 0.66, v0 = vs - m * 0.42, v1 = vs + m * 0.4, r = 0.075, wh = 0.062;
  f.rbox(s, u0, v0 + r, u1, v1 - r, Y0, wh, stone, { top: turf });
  f.rbox(s, u0 + r, v0, u1 - r, v1, Y0, wh, stone, { top: turf });
  for (const [cu, cv] of [[u0 + r, v0 + r], [u1 - r, v0 + r], [u0 + r, v1 - r], [u1 - r, v1 - r]]) f.cyl(s, cu, Y0, cv, r, wh, stone, 8, r, turf);
  const top = pitchedRoof(f, u0 + 0.055, v0 + 0.055, u1 - 0.055, v1 - 0.055, Y0 + wh + 0.004, 0.085, thatch, { kind: 'hip', overhang: 0.012, thickness: 0.02, trim: shade(thatch, 0.92) });
  door(c, m * 0.28, v1, Y0, 0.044, 0.046, k('#4c3c30'));
  pane(c, 0, v1, 0, 1, -m * 0.3 - 0.022, -m * 0.3 + 0.022, Y0 + 0.02, Y0 + 0.044, k('#d8d2c4'));
  pane(c, u1, vs, 1, 0, -0.022, 0.022, Y0 + 0.02, Y0 + 0.044, k('#d8d2c4'));
  lantern(c, m * 0.28 + 0.04, v1 + 0.016, Y0 + 0.04);
  // lighter dry-stone course lines above the door and window
  f.face(s, 0, v1, 0, 1, u0 + r, u1 - r, Y0 + 0.05, Y0 + 0.056, shade(stone, 1.15), 0, 0.0025);
  f.face(s, 0, v1, 0, 1, u0 + r, -m * 0.3 - 0.03, Y0 + 0.008, Y0 + 0.014, shade(stone, 0.85), 0, 0.0025);
  f.face(s, 0, v1, 0, 1, -m * 0.3 + 0.03, m * 0.28 - 0.03, Y0 + 0.008, Y0 + 0.014, shade(stone, 0.85), 0, 0.0025);
  // stone gate piers with a lantern
  for (const sg of [-1, 1]) f.rbox(s, sg * 0.075 - 0.014, hv - 0.054, sg * 0.075 + 0.014, hv - 0.026, Y0, 0.045, stone, { top: shade(stone, 1.15) });
  lantern(c, 0.075, hv - 0.04, Y0 + 0.045);
  groundPath(f, m * 0.28, v1 + 0.012, 0, hv - 0.05, 0.05, k('#b3a88c'), 3);
  detail(f, () => {
    // rope-weight stones sit on the wall head all round
    for (let i = 0; i < 7; i++) {
      const q = u0 + r + ((u1 - u0 - 2 * r) * (i + 0.5)) / 7;
      f.box(s, q, Y0 + wh, v1 - 0.022, 0.016, 0.014, 0.016, k('#85827b'));
      f.box(s, q, Y0 + wh, v0 + 0.022, 0.016, 0.014, 0.016, k('#85827b'));
    }
    for (let i = 0; i < 4; i++) {
      const q = v0 + r + ((v1 - v0 - 2 * r) * (i + 0.5)) / 4;
      f.box(s, u0 + 0.022, Y0 + wh, q, 0.016, 0.014, 0.016, k('#85827b'));
      f.box(s, u1 - 0.022, Y0 + wh, q, 0.016, 0.014, 0.016, k('#85827b'));
    }
    if (c.lit > 0 && !c.boarded) chimneyStack(f, 0.04, 0.0, top - 0.02, 0.02, k('#8a8680'), 0.03, true);
    // low dry-stone yard wall with a gate gap
    const wl = k('#8f8c84');
    f.rbox(s, -hu + 0.04, -hv + 0.04, hu - 0.04, -hv + 0.058, Y0, 0.028, wl, { top: shade(wl, 1.15) });
    f.rbox(s, -hu + 0.04, -hv + 0.058, -hu + 0.058, hv - 0.04, Y0, 0.028, wl, { top: shade(wl, 1.15) });
    f.rbox(s, hu - 0.058, -hv + 0.058, hu - 0.04, hv - 0.04, Y0, 0.028, wl, { top: shade(wl, 1.15) });
    f.rbox(s, -hu + 0.058, hv - 0.058, -0.095, hv - 0.04, Y0, 0.028, wl, { top: shade(wl, 1.15) });
    f.rbox(s, 0.095, hv - 0.058, hu - 0.058, hv - 0.04, Y0, 0.028, wl, { top: shade(wl, 1.15) });
  });
  // peat stack, heather and sheep
  for (let i = 0; i < 3; i++) f.rbox(s, m * 0.52, vs - m * 0.78 + 0, m * 0.52 + 0.14, vs - m * 0.78 + 0.05, Y0 + i * 0.03, 0.03, shade(k('#6a5240'), 1 - i * 0.07));
  groundRect(f, -hu + 0.08, hv * 0.4, -hu * 0.2, hv - 0.1, k('#8e6f94'), 2);
  groundRect(f, hu * 0.25, hv * 0.55, hu - 0.1, hv - 0.1, k('#8e6f94'), 2);
  detail(f, () => {
    for (const [pu, pv] of [[-0.12, hv * 0.62], [0.2, hv * 0.46]]) {
      f.box(s, pu, Y0 + 0.01, pv, 0.04, 0.022, 0.02, k('#efece4'));
      f.box(s, pu + 0.026, Y0 + 0.012, pv, 0.016, 0.016, 0.014, k('#4c3c30'));
    }
  });
  bigTrees(c);
}

/** 5. Zakopane timber house (Tatra highlanders): log storey on stone, steep shingle roof, cross-gable with a carved sunburst, veranda. */
function buildZakopane(lot: Lot): void {
  const c = mk(lot, 4, 3323);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6f9a4e'), 0);
  const logA = k('#c28b4e'), logB = k('#b07c42'), shingle = k('#8d6d4c'), cream = k('#ecdfc2'), stone = k('#8e8a80');
  const u0 = -m * 0.7, u1 = m * 0.7, v0 = vs - m * 0.5, v1 = vs + m * 0.12;
  const yb = Y0 + 0.03, wh = 0.12;
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.03, stone);
  courseWalls(f, u0, v0, u1, v1, yb, wh, [logA, logB], shingle);
  pitchedRoof(f, u0, v0, u1, v1, yb + wh + 0.004, 0.17, shingle, { kind: 'gable', ridgeU: true, overhang: 0.04, thickness: 0.02, gableWall: logA, trim: cream });
  // street cross-gable with a sunburst
  const cu0 = -m * 0.22, cu1 = m * 0.22, cv1 = v1 + m * 0.2;
  f.rbox(f.b.s, cu0 - 0.008, v1 - 0.004, cu1 + 0.008, cv1 + 0.008, Y0, 0.03, stone);
  courseWalls(f, cu0, v1 - 0.002, cu1, cv1, yb, wh, [logA, logB], shingle);
  const crest = pitchedRoof(f, cu0, v1 - 0.002, cu1, cv1, yb + wh + 0.012, 0.15, shingle, { kind: 'gable', ridgeU: false, overhang: 0.03, thickness: 0.02, gableWall: logA, trim: cream });
  const vf = cv1 + 0.007, by = yb + wh + 0.02, R = (cu1 - cu0) * 0.34;
  for (let j = 0; j < 6; j++) {
    const a0 = (j / 6) * Math.PI, a1 = ((j + 1) / 6) * Math.PI;
    f.tri(s, [0, by, vf], [Math.cos(a0) * R, by + Math.sin(a0) * R, vf], [Math.cos(a1) * R, by + Math.sin(a1) * R, vf], j % 2 ? cream : k('#d9b36a'));
  }
  f.cyl(f.b.m, 0, crest - 0.004, cv1 - 0.04, 0.004, 0.05, k('#d9d4c4'), 5, 0.002);
  pane(c, 0, cv1, 0, 1, -0.03, 0.03, yb + 0.04, yb + 0.1, cream);
  pane(c, -m * 0.4, v1, 0, 1, -m * 0.4 - 0.028, -m * 0.4 + 0.028, yb + 0.045, yb + 0.1, cream);
  // veranda on the right of the cross-gable
  const vu0 = cu1 + 0.03, vu1 = u1 - 0.02, vv = v1 + m * 0.16;
  f.rbox(s, vu0, v1 + 0.004, vu1, vv, Y0, 0.012, k('#a98a62'));
  posts(f, vu0 + 0.012, vu1 - 0.012, vv - 0.012, Y0 + 0.012, 0.1, 4, k('#c9a56a'));
  leanTo(f, vu0, vu1, v1 + 0.006, yb + wh - 0.01, vv, yb + 0.1, shade(shingle, 1.04));
  door(c, (vu0 + vu1) / 2, v1, Y0 + 0.012, 0.05, 0.07, k('#5a3a24'));
  lantern(c, vu0 + 0.03, v1 + 0.02, yb + 0.07);
  f.box(s, u0 + 0.05, yb + wh - 0.03, v0 + 0.1, 0.05, 0.22, 0.05, stone, { top: shade(stone, 0.8) });
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.5, hu - 0.04, hv - 0.04, 0.03, k('#c9a56a'), 0.16, Y0);
    f.tree(-hu * 0.7, hv * 0.12, 0.6, 0.27, true, Y0);
    f.tree(hu * 0.72, -hv * 0.62, 0.55, 0.3, true, Y0);
  });
  groundPath(f, 0, cv1 + 0.01, 0, hv - 0.04, 0.07, k('#cdbd98'));
  if (!c.boarded) for (const [pu, col] of [[-0.55, ROSE], [0.45, DAISY]] as const) flowerPatch(f, pu * hu, hv * 0.66, 0.045, col, LEAF);
  bigTrees(c, true);
}

/** Saddle (boat) roof whose ends curve upward: Toraja tongkonan / alang barn. */
function saddleRoof(f: F, uc: number, vc: number, L: number, D: number, ye: number, yr: number, rise: number, col: RGB, endCol: RGB, n = 8): void {
  const s = f.b.s;
  const q = (u: number): number => {
    const t = Math.abs(u - uc) / L;
    return t * t;
  };
  for (let i = 0; i < n; i++) {
    const ua = uc - L + (2 * L * i) / n, ub = uc - L + (2 * L * (i + 1)) / n;
    const ya = ye + rise * 0.6 * q(ua), yb = ye + rise * 0.6 * q(ub);
    const ra = yr + rise * q(ua), rb = yr + rise * q(ub);
    f.quad(s, [ua, ya, vc + D], [ub, yb, vc + D], [ub, rb, vc], [ua, ra, vc], i % 2 ? shade(col, 0.95) : col);
    f.quad(s, [ub, yb, vc - D], [ua, ya, vc - D], [ua, ra, vc], [ub, rb, vc], shade(col, i % 2 ? 0.8 : 0.85));
  }
  const yeE = ye + rise * 0.6, yrE = yr + rise;
  f.tri(s, [uc + L, yeE, vc + D], [uc + L, yeE, vc - D], [uc + L, yrE, vc], endCol);
  f.tri(s, [uc - L, yeE, vc - D], [uc - L, yeE, vc + D], [uc - L, yrE, vc], endCol);
}

/** 6. Toraja tongkonan (Sulawesi): carved house on piles under a boat-shaped saddle roof, buffalo-horn post, rice barn opposite. */
function buildTongkonan(lot: Lot): void {
  const c = mk(lot, 5, 3329);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#7fa24f'), 0);
  const wood = k('#6b4630'), red = k('#a83a28'), blk = k('#4a3a32'), whiteC = k('#efe6d0'), yel = k('#e2b23a'), thatch = k('#c0a15e');
  const bu0 = -m * 0.5, bu1 = m * 0.5, bv0 = vs - m * 0.62, bv1 = vs - m * 0.2;
  const pile = 0.055, fy = Y0 + pile, wh = 0.07;
  for (const pu of [bu0 + 0.03, 0, bu1 - 0.03]) for (const pv of [bv0 + 0.03, bv1 - 0.03]) f.box(s, pu, Y0, pv, 0.014, pile, 0.014, wood);
  f.rbox(s, bu0 - 0.01, bv0 - 0.01, bu1 + 0.01, bv1 + 0.01, fy, 0.01, wood);
  f.rbox(s, bu0, bv0, bu1, bv1, fy + 0.01, wh, red, { top: wood });
  // carved front panel: black base, white teeth, yellow top band
  const vp = bv1 + 0.005;
  f.face(s, 0, bv1, 0, 1, bu0 + 0.012, bu1 - 0.012, fy + 0.014, fy + 0.026, blk, 0, 0.004);
  teeth(f, bu0 + 0.012, bu1 - 0.012, vp, fy + 0.026, 0.02, 12, whiteC, yel);
  f.face(s, 0, bv1, 0, 1, bu0 + 0.012, bu1 - 0.012, fy + wh - 0.004, fy + wh + 0.005, blk, 0, 0.004);
  door(c, -0.12, bv1, fy + 0.01, 0.04, 0.05, wood);
  pane(c, 0.14, bv1, 0, 1, 0.12, 0.16, fy + 0.034, fy + 0.058, yel);
  f.rbox(s, -0.15, bv1, -0.09, bv1 + 0.03, fy - 0.03, 0.01, wood);
  f.rbox(s, -0.15, bv1, -0.09, bv1 + 0.05, Y0, 0.012, wood);
  lantern(c, -0.06, bv1 + 0.014, fy + 0.05);
  lantern(c, 0.2, bv1 + 0.014, fy + 0.05);
  pane(c, bu0, (bv0 + bv1) / 2, -1, 0, -0.04, 0.04, fy + 0.034, fy + 0.058, yel);
  pane(c, bu1, (bv0 + bv1) / 2, 1, 0, -0.04, 0.04, fy + 0.034, fy + 0.058, yel);
  saddleRoof(f, 0, (bv0 + bv1) / 2, m * 0.7, (bv1 - bv0) / 2 + 0.06, fy + wh + 0.012, fy + wh + 0.045, 0.11, thatch, k('#b9482e'));
  // buffalo-horn post with stacked skulls
  const px = m * 0.62, pz = vs + m * 0.18;
  f.cyl(s, px, Y0, pz, 0.01, 0.23, wood, 6, 0.008);
  for (let i = 0; i < 5; i++) f.box(s, px, Y0 + 0.07 + i * 0.03, pz, 0.036 - i * 0.002, 0.012, 0.026, whiteC);
  // rice barn (alang) on four posts
  const au = -m * 0.5, av = vs + m * 0.3;
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(s, au + du * 0.07, Y0, av + dv * 0.035, 0.012, 0.07, 0.012, wood);
  f.rbox(s, au - 0.08, av - 0.045, au + 0.08, av + 0.045, Y0 + 0.07, 0.04, red, { top: wood });
  saddleRoof(f, au, av, 0.12, 0.07, Y0 + 0.118, Y0 + 0.14, 0.07, thatch, k('#b9482e'), 6);
  lantern(c, au + 0.09, av + 0.05, Y0 + 0.085);
  groundRect(f, hu * 0.2, -hv + 0.08, hu - 0.08, -hv * 0.3, k('#7f9446'), 2);
  detail(f, () => {
    cropBed(f, hu * 0.2, -hv + 0.08, hu - 0.08, -hv * 0.4, k('#6a4a30'), k('#7c9a3c'), 3);
    palm(c, hu * 0.78, hv * 0.7, 0.22);
    f.tree(-hu * 0.7, -hv * 0.7, 0.5, 0.16, false, Y0);
  });
  bigTrees(c);
}

/** 7. Malay kampung stilt house (rumah Melayu): timber on tall piles, steep tiled gable, open porch (serambi) with stairs. */
function buildKampung(lot: Lot): void {
  const c = mk(lot, 6, 3331);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#82a652'), 0);
  const plank = k('#b88650'), dark = k('#5b3a25'), tile = k('#b8573a'), trim = k('#6b4630');
  const u0 = -m * 0.46, u1 = m * 0.46, v0 = vs - m * 0.62, v1 = vs + m * 0.16;
  const fy = Y0 + 0.075, wh = 0.1;
  for (const pu of [u0 + 0.03, -m * 0.15, m * 0.15, u1 - 0.03]) for (const pv of [v0 + 0.03, (v0 + v1) / 2, v1 - 0.03]) f.box(s, pu, Y0, pv, 0.014, 0.075, 0.014, dark);
  f.rbox(s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, fy - 0.01, 0.012, trim);
  f.rbox(s, u0, v0, u1, v1, fy + 0.002, wh, plank, { top: trim });
  const top = pitchedRoof(f, u0, v0, u1, v1, fy + wh + 0.006, 0.14, tile, { kind: 'gable', ridgeU: false, overhang: 0.045, thickness: 0.018, gableWall: plank, trim: dark });
  for (const [cu, cv, nu, nv, hw] of [[-0.12, v1, 0, 1, 0.026], [0.1, v1, 0, 1, 0.026]] as const) pane(c, cu, cv, nu, nv, cu - hw, cu + hw, fy + 0.03, fy + 0.085, dark);
  for (const q of [0.3, 0.7]) pane(c, u1, v0 + (v1 - v0) * q, 1, 0, -0.022, 0.022, fy + 0.03, fy + 0.085, dark);
  pane(c, 0, v1, 0, 1, -0.022, 0.022, fy + wh + 0.03, fy + wh + 0.08, dark);
  // serambi porch with lower gable, posts and steps
  const pu0 = -m * 0.3, pu1 = m * 0.3, pv1 = v1 + m * 0.28;
  f.rbox(s, pu0, v1 + 0.006, pu1, pv1, fy - 0.01, 0.012, trim);
  posts(f, pu0 + 0.012, pu1 - 0.012, pv1 - 0.012, fy + 0.002, 0.075, 3, dark);
  pitchedRoof(f, pu0, v1 + 0.008, pu1, pv1, fy + 0.082, 0.055, tile, { kind: 'gable', ridgeU: false, overhang: 0.016, trim: dark, gableWall: plank });
  door(c, 0.0, v1 + 0.0, fy + 0.002, 0.044, 0.06, dark);
  for (let i = 0; i < 4; i++) f.rbox(s, -0.06, pv1 + i * 0.022, 0.06, pv1 + 0.022 + i * 0.022, Y0, 0.075 - i * 0.02, trim);
  lantern(c, pu1 - 0.02, pv1 - 0.004, fy + 0.07);
  void top;
  detail(f, () => {
    f.cyl(s, u0 + 0.08, Y0, v0 + 0.08, 0.02, 0.03, k('#a8573a'), 8, 0.016);
    f.box(s, u1 - 0.08, Y0, v0 + 0.1, 0.06, 0.016, 0.03, trim);
    fence(f, -hu + 0.05, hv * 0.5, hu - 0.05, hv - 0.05, 0.026, k('#c9b27a'), 0.14, Y0);
  });
  palm(c, -hu * 0.78, hv * 0.65, 0.24);
  palm(c, hu * 0.78, -hv * 0.4, 0.22);
  for (let i = 0; i < 3; i++) shrub(f, hu * 0.7 + i * 0.03, hv * 0.55 + i * 0.05, 0.026, k('#4f9a3a'), 0.05);
  groundPath(f, 0, pv1 + 0.09, 0, hv - 0.04, 0.07, k('#c9b88e'));
  bigTrees(c);
}

/** 8. Swahili coral-stone house (Stone Town): whitewashed flat-roofed block, carved teak door, baraza benches, pole ends under the parapet. */
function buildSwahili(lot: Lot): void {
  const c = mk(lot, 7, 3337);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#c9b98a'), 0);
  const coral = k('#efe6d2'), sand = k('#d9c9a4'), teak = k('#6b4528'), shutter = k('#4d7a8e');
  const u0 = -m * 0.52, u1 = m * 0.52, v0 = vs - m * 0.5, v1 = vs + m * 0.22;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 2, { wall: coral, trim: sand, roof: k('#c9bfa8'), win: shutter, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, bayW: 0.14, winH: 0.05, wFrac: 0.4, bands: true }, c.seed);
  // carved door in a heavy frame with brass studs
  const dw = 0.05;
  f.rbox(s, -dw - 0.014, v1 + 0.004, dw + 0.014, v1 + 0.012, Y0, 0.092, teak);
  f.rbox(s, -dw, v1 + 0.014, dw, v1 + 0.02, Y0, 0.078, k('#7a5232'));
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) f.box(f.b.m, -dw + 0.02 + i * 0.02, Y0 + 0.012 + j * 0.02, v1 + 0.022, 0.005, 0.005, 0.004, k('#d8b04a'));
  // barazas (stone benches) either side of the door
  for (const sg of [-1, 1]) f.rbox(s, sg * 0.1 - 0.05 + (sg > 0 ? 0.04 : -0.04), v1 + 0.004, sg * 0.1 + 0.05 + (sg > 0 ? 0.04 : -0.04), v1 + 0.044, Y0, 0.034, k('#e6dcc6'), { top: k('#f1ead8') });
  balconyRow(f, u0 + 0.06, u1 - 0.06, v1 + 0.006, Y0 + FLOOR_H + 0.028, 0.04, teak, teak, false, 0);
  lantern(c, dw + 0.03, v1 + 0.02, Y0 + 0.07);
  // mangrove-pole ends under the parapet
  for (let i = 0; i < 7; i++) f.box(s, u0 + 0.05 + ((u1 - u0 - 0.1) * i) / 6, top - 0.04, v1 + 0.016, 0.012, 0.012, 0.03, k('#5a3c24'));
  // stair-head with a little dome-less roof
  f.rbox(s, u0 + 0.05, v0 + 0.05, u0 + 0.16, v0 + 0.15, top, 0.05, coral, { top: sand });
  detail(f, () => {
    f.rbox(s, u1 - 0.14, v0 + 0.05, u1 - 0.04, v0 + 0.12, top, 0.02, shutter);
  });
  palm(c, hu * 0.78, hv * 0.62, 0.26);
  palm(c, -hu * 0.8, hv * 0.7, 0.2);
  for (const [pu, col] of [[-0.3, rgb('#e888a8')], [0.32, rgb('#f2e6a8')]] as const) shrub(f, pu * hu * 2, hv * 0.7, 0.03, col, 0.05);
  groundPath(f, 0, v1 + 0.05, 0, hv - 0.04, 0.09, k('#d6c79c'));
  bigTrees(c);
}

/** 9. Basque baserri: whitewashed farmhouse with oxblood timbering, one huge asymmetric front gable, wide eaves and a pelota fronton wall. */
function buildBaserri(lot: Lot): void {
  const c = mk(lot, 8, 3343);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6fa04c'), 0);
  const wall = k('#f2ead8'), red = k('#8a2f26'), tile = k('#c05a3a'), stone = k('#9a958a');
  const u0 = -m * 0.5, u1 = m * 0.5, v0 = vs - m * 0.6, v1 = vs + m * 0.28;
  const yb = plinth(f, u0, v0, u1, v1, Y0, 0.034, stone, 0.006);
  f.rbox(s, u0, v0, u1, v1, yb, 0.15, wall, { top: tile });
  const yw = yb + 0.15;
  // asymmetric roof: ridge off-centre, long low slope on the left
  const ur = u0 + (u1 - u0) * 0.64, yR = yw + 0.17, uL = u0 - 0.06, uR = u1 + 0.035, yL = yw - 0.014;
  const vv0 = v0 - 0.03, vv1 = v1 + 0.045;
  f.quad(s, [uL, yL, vv0], [uL, yL, vv1], [ur, yR, vv1], [ur, yR, vv0], tile);
  f.quad(s, [ur, yR, vv0], [ur, yR, vv1], [uR, yw, vv1], [uR, yw, vv0], shade(tile, 0.88));
  f.tri(s, [u0, yw, v1], [u1, yw, v1], [ur, yR - 0.012, v1], wall);
  f.tri(s, [u1, yw, v0], [u0, yw, v0], [ur, yR - 0.012, v0], wall);
  f.rbox(s, uL - 0.004, vv1 - 0.004, uR + 0.004, vv1 + 0.004, yw - 0.02, 0.012, k('#e8dcc0'));
  // red timber frame on the front
  const vf = v1 + 0.007;
  for (const pu of [u0 + 0.012, (u0 + u1) / 2, u1 - 0.012]) f.rbox(s, pu - 0.008, v1 + 0.004, pu + 0.008, vf + 0.004, yb, 0.15, red);
  f.rbox(s, u0, v1 + 0.004, u1, vf + 0.004, yb + 0.07, 0.014, red);
  emitStrut(f, s, [u0 + 0.014, yw, vf + 0.001], [ur - 0.01, yR - 0.02, vf + 0.001], 0.005, red);
  emitStrut(f, s, [u1 - 0.014, yw, vf + 0.001], [ur + 0.01, yR - 0.02, vf + 0.001], 0.005, red);
  archFace(f, s, 0, v1, 0, 1, -m * 0.2, 0.032, yb, yb + 0.078, k('#573c2b'), 0, 0.006, 6);
  pane(c, m * 0.22, v1, 0, 1, m * 0.22 - 0.026, m * 0.22 + 0.026, yb + 0.04, yb + 0.09, red);
  for (const q of [-0.22, 0.22]) pane(c, 0, v1, 0, 1, q * m - 0.026, q * m + 0.026, yw - 0.07, yw - 0.025, red);
  balconyRow(f, u0 + 0.08, u1 - 0.08, v1 + 0.006, yw - 0.1, 0.04, k('#6b4528'), k('#6b4528'), false, 0);
  pane(c, 0, v1, 0, 1, -0.024, 0.024, yw + 0.02, yw + 0.07, red);
  lantern(c, -m * 0.2 + 0.05, v1 + 0.02, yb + 0.07);
  f.box(s, u0 + 0.08, yw - 0.02, v0 + 0.1, 0.04, 0.2, 0.04, k('#9b4d3c'), { top: shade(k('#9b4d3c'), 0.8) });
  // pelota fronton wall and orchard
  f.rbox(s, -hu + 0.05, vs - m * 0.55, -hu + 0.085, vs + m * 0.1, Y0, 0.13, stone, { top: shade(stone, 1.1) });
  f.rbox(s, -hu + 0.05, vs - m * 0.55, -hu + 0.15, vs - m * 0.5, Y0, 0.14, stone, { top: shade(stone, 1.1) });
  groundPath(f, 0, v1 + 0.02, 0, hv - 0.04, 0.07, k('#cdbd98'));
  detail(f, () => {
    cropBed(f, u1 + 0.02, vs - m * 0.4, hu - 0.06, vs + m * 0.1, k('#7a5838'), k('#6fae4a'), 3);
    f.tree(hu * 0.7, hv * 0.62, 0.55, 0.15, false, Y0);
    f.tree(-hu * 0.55, hv * 0.7, 0.5, 0.18, false, Y0);
  });
  bigTrees(c);
}

/** 10. Apulian trulli: whitewashed drums under stepped dry-stone cones with pinnacles, a link house, drystone walls and olives. */
function buildTrulli(lot: Lot): void {
  const c = mk(lot, 9, 3347);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#a9a368'), 0);
  const white = k('#f4f1ea'), stone = k('#aaa9a0');
  const trullo = (u: number, v: number, r: number, wallH: number, tiers: number): void => {
    f.cyl(s, u, Y0, v, r, wallH, white, 12, r, shade(white, 0.85));
    const th = (0.036 + r * 0.55) / tiers;
    for (let i = 0; i < tiers; i++) {
      const ri = r * 1.12 * (1 - (i / tiers) * 0.9);
      f.cyl(s, u, Y0 + wallH - 0.004 + i * th, v, ri, th, shade(stone, 0.9 + (i % 2) * 0.1), 12, ri, shade(stone, 1.05));
    }
    const yt = Y0 + wallH - 0.004 + tiers * th;
    f.cyl(s, u, yt - 0.002, v, 0.01, 0.014, shade(stone, 1.1), 6, 0.006);
    f.dome(s, u, yt + 0.012, v, 0.011, white, 6, 2, 1);
    f.rbox(s, u - 0.016, v + r - 0.004, u + 0.016, v + r + 0.008, Y0, wallH * 0.8, k('#5a4030'));
    lantern(c, u + 0.03, v + r + 0.012, Y0 + wallH * 0.55);
    wnd(c, u - r * 0.55, Y0 + wallH * 0.4, v + r * 0.83, 0.018, 0.022, 0.012);
  };
  trullo(0, vs - m * 0.3, m * 0.33, 0.075, 7);
  trullo(m * 0.66, vs - m * 0.02, m * 0.21, 0.062, 5);
  trullo(-m * 0.64, vs - m * 0.04, m * 0.2, 0.06, 5);
  // flat-roofed link house in front of the main cone
  const lu0 = -m * 0.36, lu1 = m * 0.34, lv0 = vs + m * 0.12, lv1 = vs + m * 0.38;
  f.rbox(s, lu0, lv0, lu1, lv1, Y0, 0.065, white, { top: stone });
  f.rbox(s, lu0 - 0.008, lv0 - 0.008, lu1 + 0.008, lv1 + 0.008, Y0 + 0.065, 0.012, stone, { top: shade(stone, 1.1) });
  door(c, 0.0, lv1, Y0, 0.04, 0.05, k('#5a4030'));
  pane(c, -0.2, lv1, 0, 1, -0.222, -0.178, Y0 + 0.026, Y0 + 0.05, k('#3d6a8a'));
  pane(c, 0.2, lv1, 0, 1, 0.178, 0.222, Y0 + 0.026, Y0 + 0.05, k('#3d6a8a'));
  lantern(c, 0.05, lv1 + 0.016, Y0 + 0.046);
  detail(f, () => {
    const wl = k('#a8a69c');
    f.rbox(s, -hu + 0.04, -hv + 0.04, hu - 0.04, -hv + 0.058, Y0, 0.034, wl, { top: shade(wl, 1.12) });
    f.rbox(s, -hu + 0.04, -hv + 0.058, -hu + 0.058, hv - 0.04, Y0, 0.034, wl, { top: shade(wl, 1.12) });
    f.rbox(s, hu - 0.058, -hv + 0.058, hu - 0.04, hv - 0.04, Y0, 0.034, wl, { top: shade(wl, 1.12) });
    f.rbox(s, -hu + 0.058, hv - 0.058, -0.08, hv - 0.04, Y0, 0.034, wl, { top: shade(wl, 1.12) });
    f.rbox(s, 0.08, hv - 0.058, hu - 0.058, hv - 0.04, Y0, 0.034, wl, { top: shade(wl, 1.12) });
    f.tree(-hu * 0.55, hv * 0.72, 0.45, 0.1, false, Y0);
    f.tree(hu * 0.55, hv * 0.74, 0.42, 0.12, false, Y0);
    for (let i = 0; i < 3; i++) shrub(f, hu * 0.7 + i * 0.03, -hv * 0.6 + i * 0.05, 0.024, k('#6f8f4a'), 0.04);
  });
  stepStones(f, 0, lv1 + 0.02, 0, hv - 0.05, 4, k('#c9c3b0'));
  bigTrees(c);
}

/** 11. Mongolian ger compound: felt-covered gers with orange doors and stove pipes, a timber corral, a horse and an ovoo cairn. */
function buildGer(lot: Lot): void {
  const c = mk(lot, 10, 3349);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#98a05e'), 0);
  const felt = k('#f2efe6'), rope = k('#7a5a40'), wood = k('#8a5a36'), orange = k('#d9622b');
  const ger = (u: number, v: number, R: number): void => {
    f.cyl(s, u, Y0, v, R, 0.058, felt, 14, R, felt);
    f.cyl(s, u, Y0 + 0.026, v, R + 0.003, 0.007, rope, 14, R + 0.003);
    f.cyl(s, u, Y0 + 0.056, v, R * 1.07, 0.058, k('#b9b2a0'), 14, R * 0.2, k('#a8a18f'));
    f.cyl(s, u, Y0 + 0.112, v, R * 0.22, 0.01, wood, 8, R * 0.22);
    f.rbox(s, u - 0.02, v + R - 0.005, u + 0.02, v + R + 0.009, Y0, 0.046, orange);
    f.rbox(s, u - 0.026, v + R - 0.005, u + 0.026, v + R + 0.009, Y0 + 0.046, 0.007, k('#2f6fb5'));
    f.cyl(f.b.m, u + R * 0.3, Y0 + 0.1, v - R * 0.2, 0.004, 0.075, k('#7d848c'), 5);
    wnd(c, u + R * 0.78, Y0 + 0.03, v + R * 0.62, 0.016, 0.018, 0.006);
    if (c.lit > 0 && !c.boarded) {
      f.box(f.b.e, u, Y0 + 0.006, v + R + 0.0115, 0.022, 0.034, 0.004, mix(WINDAY, WARM_LIT, 0.5), { e: 0.7 });
      chimneyStack(f, u + R * 0.3, v - R * 0.2, Y0 + 0.175, 0.03, k('#7d848c'), 0.014, true);
    }
  };
  ger(-m * 0.12, vs - m * 0.3, m * 0.32);
  ger(m * 0.58, vs + m * 0.02, m * 0.2);
  ger(-m * 0.62, vs - m * 0.52, m * 0.16);
  lantern(c, -m * 0.12 + 0.05, vs - m * 0.3 + m * 0.32 + 0.014, Y0 + 0.05);
  // corral
  fence(f, -hu + 0.04, vs + m * 0.3, hu * 0.1, hv - 0.04, 0.034, wood, 0.12, Y0);
  detail(f, () => {
    const hx = -hu * 0.5, hz = hv * 0.66;
    f.box(f.b.s, hx, Y0 + 0.022, hz, 0.062, 0.03, 0.026, k('#7a4a2a'));
    f.box(f.b.s, hx + 0.038, Y0 + 0.036, hz, 0.022, 0.03, 0.018, k('#7a4a2a'));
    for (const [du, dv] of [[-0.024, -0.008], [-0.024, 0.008], [0.024, -0.008], [0.024, 0.008]]) f.box(f.b.s, hx + du, Y0, hz + dv, 0.006, 0.024, 0.006, k('#5a3a22'));
    f.cyl(s, hu * 0.6, Y0, vs + m * 0.5, 0.05, 0.03, k('#c9b25a'), 8, 0.02);
    // sheep in the corral and a two-wheeled cart
    for (const [su, sv] of [[-hu * 0.78, vs + m * 0.42], [-hu * 0.7, vs + m * 0.84], [-hu * 0.02, vs + m * 0.7]]) {
      f.box(s, su, Y0 + 0.01, sv, 0.032, 0.02, 0.02, k('#efece4'));
      f.box(s, su + 0.02, Y0 + 0.016, sv, 0.012, 0.012, 0.012, k('#4c3c30'));
    }
    f.box(s, hu * 0.25, Y0 + 0.016, vs - m * 0.55, 0.07, 0.016, 0.04, wood);
    for (const sg of [-1, 1]) f.box(s, hu * 0.25, Y0, vs - m * 0.55 + sg * 0.024, 0.026, 0.026, 0.006, k('#5a3a22'));
    // ovoo cairn with a blue prayer-flag pole
    f.cyl(s, -hu * 0.78, Y0, -hv * 0.7, 0.04, 0.05, k('#9a968c'), 7, 0.006);
    f.cyl(f.b.m, -hu * 0.78, Y0 + 0.04, -hv * 0.7, 0.003, 0.1, k('#d9d4c4'), 4);
    f.box(s, -hu * 0.78 + 0.016, Y0 + 0.12, -hv * 0.7, 0.03, 0.014, 0.003, k('#2f6fb5'));
  });
  groundPath(f, m * 0.58, vs + m * 0.02 + m * 0.2 + 0.01, hu * 0.3, hv - 0.04, 0.05, k('#b9a874'));
  bigTrees(c);
}

/** 12. Gassho-zukuri farmhouse (Shirakawa-go style): enormous steep thatched roof, lit shoji gable windows, paddy and a storehouse. */
function buildGassho(lot: Lot): void {
  const c = mk(lot, 11, 3353);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#7aa352'), 0);
  const wood = k('#6e5a40'), woodB = k('#7d6748'), thatch = k('#b8a25c'), paper = k('#e8dcb8'), stone = k('#8e8a80');
  const u0 = -m * 0.4, u1 = m * 0.4, v0 = vs - m * 0.6, v1 = vs + m * 0.14;
  const yb = Y0 + 0.016, wh = 0.17;
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.016, stone);
  courseWalls(f, u0, v0, u1, v1, yb, wh, [wood, woodB], thatch, 0.034);
  const roofH = (m * 0.4 + 0.035) * 1.6;
  pitchedRoof(f, u0, v0, u1, v1, yb + wh + 0.004, roofH, thatch, { kind: 'gable', ridgeU: false, overhang: 0.035, thickness: 0.032, gableWall: wood, trim: k('#8a7440') });
  // shoji windows on the street face: two storeys under the roof and three in the gable
  for (const cu of [-m * 0.22, 0, m * 0.22]) pane(c, cu, v1, 0, 1, cu - 0.03, cu + 0.03, yb + 0.05, yb + 0.13, k('#4c3c30'), paper);
  const gy = yb + wh + 0.006;
  pane(c, -m * 0.1, v1, 0, 1, -m * 0.1 - 0.022, -m * 0.1 + 0.022, gy + 0.02, gy + 0.07, k('#4c3c30'), paper);
  pane(c, m * 0.1, v1, 0, 1, m * 0.1 - 0.022, m * 0.1 + 0.022, gy + 0.02, gy + 0.07, k('#4c3c30'), paper);
  pane(c, 0, v1, 0, 1, -0.02, 0.02, gy + 0.105, gy + 0.15, k('#4c3c30'), paper);
  // little eave over the entrance and door
  leanTo(f, -0.1, 0.1, v1 + 0.006, yb + 0.15, v1 + 0.075, yb + 0.115, shade(thatch, 0.9));
  door(c, 0, v1, yb, 0.05, 0.085, k('#573f30'));
  lantern(c, 0.065, v1 + 0.02, yb + 0.07);
  // storehouse
  const ku = m * 0.78, kv = vs - m * 0.35;
  f.rbox(s, ku - 0.09, kv - 0.07, ku + 0.09, kv + 0.07, Y0, 0.065, k('#efe8d8'), { top: k('#6a6a66') });
  pitchedRoof(f, ku - 0.09, kv - 0.07, ku + 0.09, kv + 0.07, Y0 + 0.069, 0.05, k('#6a6a66'), { kind: 'gable', ridgeU: true, overhang: 0.016, trim: k('#e8e0cc'), gableWall: k('#efe8d8') });
  // paddy in front: water-coloured plot with green rows, stone path
  const pv0 = v1 + 0.1, pv1 = hv - 0.09;
  if (pv1 - pv0 > 0.1) {
    groundRect(f, -hu + 0.08, pv0, -0.09, pv1, k('#6f9fb0'), 1);
    cropBed(f, -hu + 0.1, pv0 + 0.015, -0.1, pv1 - 0.015, k('#6f9fb0'), k('#8fc050'), 3);
    groundRect(f, 0.09, pv0, hu - 0.08, pv1, k('#8fa050'), 1);
  }
  stepStones(f, 0, v1 + 0.08, 0, hv - 0.05, 5, k('#b9b4a4'));
  detail(f, () => {
    f.tree(-hu * 0.72, vs - m * 0.5, 0.55, 0.24, true, Y0);
    f.tree(hu * 0.7, hv * 0.65, 0.46, 0.17, false, Y0);
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.022, k('#8d7a58'), 0.18, Y0);
  });
  bigTrees(c, true);
}

// ============================================================================
// AGE II (12)
// ============================================================================

/** 13. American Foursquare: boxy two-storey with a hipped roof and hip dormer, full-width porch on brick piers. */
function buildFoursquare(lot: Lot): void {
  const c = mk(lot, 12, 3359);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const side = k('#c9d2a0'), trim = k('#f2ede0'), roof = k('#6c747d'), brick = k('#a4553f');
  const u0 = -m * 0.5, u1 = m * 0.5, v0 = vs - m * 0.55, v1 = vs + m * 0.1;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 2, { wall: side, trim, roof, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, parapet: false, winH: 0.052, bayW: 0.13 }, c.seed);
  const rt = pitchedRoof(f, u0, v0, u1, v1, top + 0.005, 0.12, roof, { kind: 'hip', overhang: 0.034, trim, lit: c.lit, seed: c.seed });
  // hip dormer on the front slope
  f.box(s, 0, top + 0.012, v1 - 0.05, 0.1, 0.05, 0.07, side, { top: roof });
  pane(c, 0, v1 - 0.015, 0, 1, -0.03, 0.03, top + 0.022, top + 0.056, trim);
  void rt;
  f.box(s, u1 - 0.1, top - 0.02, v0 + 0.12, 0.05, 0.2, 0.05, brick, { top: shade(brick, 0.8) });
  chimneyStack(f, u1 - 0.1, v0 + 0.12, top + 0.16, 0.04, brick, 0.042, false);
  // full-width porch
  const pv = v1 + m * 0.24;
  f.rbox(s, u0 - 0.02, v1 + 0.006, u1 + 0.02, pv, Y0, 0.024, k('#b9b3a4'));
  for (const pu of [u0, u0 + (u1 - u0) / 3, u0 + (2 * (u1 - u0)) / 3, u1]) {
    f.box(s, pu, Y0 + 0.024, pv - 0.016, 0.026, 0.026, 0.026, brick);
    f.box(s, pu, Y0 + 0.05, pv - 0.016, 0.016, 0.05, 0.016, trim);
  }
  pitchedRoof(f, u0 - 0.02, v1 + 0.008, u1 + 0.02, pv, Y0 + 0.104, 0.04, roof, { kind: 'hip', overhang: 0.012, trim });
  door(c, 0.0, v1, Y0 + 0.024, 0.05, 0.065, k('#7a3a2e'));
  // the porch roof sits right on top of these two, so they take no lintel
  pane(c, -0.17, v1, 0, 1, -0.2, -0.14, Y0 + 0.034, Y0 + 0.09, trim, WINDAY, true);
  pane(c, 0.17, v1, 0, 1, 0.14, 0.2, Y0 + 0.034, Y0 + 0.09, trim, WINDAY, true);
  lantern(c, 0.05, v1 + 0.02, Y0 + 0.07);
  groundPath(f, 0, pv + 0.01, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  houseStoop(c, 0, pv, Y0, 0.08, trim);
  houseHedge(c, u0, -0.12, pv + 0.045);
  houseHedge(c, 0.12, u1, pv + 0.045);
  detail(f, () => {
    fence(f, -hu + 0.04, pv + 0.06, hu - 0.04, hv - 0.04, 0.026, trim, 0.1, Y0);
    f.tree(-hu * 0.7, -hv * 0.2, 0.6, 0.24, false, Y0);
    if (!c.boarded) for (const [pu, col] of [[-0.28, ROSE], [0.28, MARIGOLD]] as const) flowerPatch(f, pu, pv + 0.035, 0.035, col, LEAF);
  });
  bigTrees(c);
}

/** 14. Shotgun house: one-room-wide gable-front house, long and narrow, bracketed porch, tin roof, side chimney. */
function buildShotgun(lot: Lot): void {
  const c = mk(lot, 13, 3361);
  const { f, hu, hv, m, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#7fa857'), 0);
  const wall = c.pk([k('#a8d4c0'), k('#f0c2c8'), k('#f2dc94'), k('#a8c4e0')], 0), trim = k('#fbf6ec'), tin = k('#aeb4ba'), accent = k('#3e7a68');
  const u0 = -m * 0.2, u1 = m * 0.2, v0 = -hv + 0.1, v1 = Math.min(hv - m * 0.4, m * 0.3 + (hv - m) * 0.5);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 1, { wall, trim, roof: tin, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, parapet: false, winH: 0.062, bayW: 0.14, wFrac: 0.4 }, c.seed);
  const rh = (u1 - u0) * 0.55;
  const rt = pitchedRoof(f, u0, v0, u1, v1, top + 0.004, rh, tin, { kind: 'gable', ridgeU: false, overhang: 0.028, trim, gableWall: wall });
  // fish-scale gable band
  const gy = top + 0.012;
  for (let i = 0; i < 5; i++) f.face(s, 0, v1, 0, 1, -0.07 + i * 0.028, -0.07 + (i + 1) * 0.028 - 0.002, gy, gy + 0.018, i % 2 ? accent : k('#e8d8b0'), 0, 0.006);
  pane(c, 0, v1, 0, 1, -0.018, 0.018, gy + 0.03, gy + 0.062, trim);
  // bracketed porch
  const pv = v1 + 0.15, pf = Y0 + 0.016;
  f.rbox(s, u0 - 0.03, v1 + 0.006, u1 + 0.03, pv, Y0, 0.016, k('#a98a62'));
  posts(f, u0 - 0.012, u1 + 0.012, pv - 0.012, pf, 0.07, 2, trim, 0.014);
  for (const pu of [u0 - 0.012, u1 + 0.012]) f.box(s, pu, pf + 0.056, pv - 0.012, 0.03, 0.016, 0.012, accent);
  leanTo(f, u0 - 0.03, u1 + 0.03, v1 + 0.008, top - 0.02, pv, pf + 0.09, shade(tin, 0.95));
  door(c, 0.0, v1, pf, 0.05, 0.068, accent);
  for (const q of [0.25, 0.6]) pane(c, u1, v0 + (v1 - v0) * q, 1, 0, -0.02, 0.02, Y0 + 0.04, Y0 + 0.095, accent);
  for (const q of [0.25, 0.6]) pane(c, u0, v0 + (v1 - v0) * q, -1, 0, -0.02, 0.02, Y0 + 0.04, Y0 + 0.095, accent);
  lantern(c, u1 + 0.0, pv - 0.004, pf + 0.07);
  f.box(s, u1 - 0.03, top - 0.02, v0 + 0.2, 0.04, 0.12, 0.04, k('#a4553f'));
  void rt;
  groundPath(f, 0, pv + 0.01, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.05, pv + 0.07, hu - 0.05, hv - 0.04, 0.026, trim, 0.1, Y0);
    f.tree(hu * 0.7, 0.0, 0.5, 0.2, false, Y0);
    f.box(s, -hu * 0.7, Y0, -hv * 0.4, 0.06, 0.03, 0.06, k('#8a7a62'));
  });
  bigTrees(c);
}

/** 15. Dogtrot cabin: two log pens with an open breezeway under one roof, stone end chimneys, full-width porch. */
function buildDogtrot(lot: Lot): void {
  const c = mk(lot, 14, 3371);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#7fa050'), 0);
  const logA = k('#b98a50'), logB = k('#a77a42'), stone = k('#8e8a80'), tin = k('#4d4745');
  const L = m * 0.72, w = m * 0.24, v0 = vs - m * 0.4, v1 = vs + m * 0.12, yb = Y0 + 0.014, wh = 0.1;
  f.rbox(s, -L, v0 - 0.008, L, v1 + 0.008, Y0, 0.014, stone);
  courseWalls(f, -L, v0, -L + 2 * w, v1, yb, wh, [logA, logB], tin);
  courseWalls(f, L - 2 * w, v0, L, v1, yb, wh, [logA, logB], tin);
  f.rbox(s, -L + 2 * w, v0, L - 2 * w, v1, yb, 0.004, k('#8a6a44'));
  pitchedRoof(f, -L - 0.01, v0, L + 0.01, v1, yb + wh + 0.004, 0.13, tin, { kind: 'gable', ridgeU: true, overhang: 0.034, trim: k('#d8cfbd'), gableWall: logA });
  for (const sg of [-1, 1]) {
    f.box(s, sg * (L + 0.05), Y0, (v0 + v1) / 2, 0.07, 0.19, 0.1, stone, { top: shade(stone, 0.85) });
    f.box(s, sg * (L + 0.05), Y0 + 0.19, (v0 + v1) / 2, 0.05, 0.1, 0.07, stone, { top: shade(stone, 0.85) });
    for (const wu of [sg * (L - 0.04), sg * (L - 2 * w + 0.04)]) pane(c, wu, v1, 0, 1, wu - 0.03, wu + 0.03, yb + 0.032, yb + 0.088, k('#4c3c30'));
  }
  // the open breezeway glows warm at night: lit back wall and hanging lamps
  f.face(f.b.g, 0, v0, 0, 1, -(L - 2 * w) + 0.02, L - 2 * w - 0.02, yb + 0.012, yb + 0.085, dayGlassTint(WINDAY, WARM_LIT, c.lit > 0 && !c.boarded, 0.15), c.lit > 0 && !c.boarded ? 0.62 : 0, 0.003);
  for (const lq of [-0.07, 0.07]) lantern(c, lq, (v0 + v1) / 2, yb + wh - 0.04);
  const pv = v1 + m * 0.2;
  f.rbox(s, -L, v1 + 0.012, L, pv, Y0, 0.014, k('#a98a62'));
  posts(f, -L + 0.02, L - 0.02, pv - 0.014, Y0 + 0.014, 0.1, 6, k('#7a5a3a'));
  leanTo(f, -L - 0.01, L + 0.01, v1 + 0.008, yb + wh + 0.01, pv + 0.01, yb + wh - 0.015, shade(tin, 0.95));
  door(c, -L + w, v1, Y0 + 0.014, 0.046, 0.065, k('#573f30'));
  door(c, L - w, v1, Y0 + 0.014, 0.046, 0.065, k('#573f30'));
  lantern(c, 0, pv - 0.01, yb + wh - 0.045);
  for (const sg of [-1, 1]) lantern(c, sg * (L - 0.05), pv - 0.01, yb + wh - 0.045);
  detail(f, () => {
    fence(f, -hu + 0.04, pv + 0.06, hu - 0.04, hv - 0.04, 0.034, k('#8a6a44'), 0.14, Y0);
    f.box(s, -L + 0.1, Y0 + 0.014, pv - 0.05, 0.04, 0.022, 0.03, k('#7a5a3a'));
    f.tree(-hu * 0.65, hv * 0.2, 0.62, 0.3, false, Y0);
    f.tree(hu * 0.7, -hv * 0.7, 0.55, 0.23, false, Y0);
  });
  groundPath(f, 0, pv + 0.01, 0, hv - 0.03, 0.07, k('#c9b88e'));
  bigTrees(c);
}

/** 16. Louisiana Creole cottage: raised on brick piers, steep roof sweeping low over a colonnetted gallery, end chimneys, louvred shutters. */
function buildCreole(lot: Lot): void {
  const c = mk(lot, 15, 3373);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6fa04c'), 0);
  const wall = k('#f0dc96'), trim = k('#f6f0e0'), shutA = k('#2a8f9a'), shutB = k('#e0a63a'), slate = k('#b9694a'), brick = k('#a4553f');
  const u0 = -m * 0.68, u1 = m * 0.68, v0 = vs - m * 0.36, v1 = vs + m * 0.1, fy = Y0 + 0.032, wh = 0.1;
  for (let i = 0; i < 6; i++) f.box(s, u0 + 0.03 + ((u1 - u0 - 0.06) * i) / 5, Y0, v1 - 0.03, 0.026, 0.032, 0.026, brick);
  f.rbox(s, u0, v0, u1, v1, fy, wh, wall, { top: slate });
  const yw = fy + wh;
  const gd = m * 0.22, vr = v0 + (v1 - v0) * 0.45, yR = yw + 0.1, yB = yw - 0.012, yK = yw + 0.012;
  f.quad(s, [u0 - 0.02, yw - 0.004, v0 - 0.02], [u0 - 0.02, yR, vr], [u1 + 0.02, yR, vr], [u1 + 0.02, yw - 0.004, v0 - 0.02], shade(slate, 0.82));
  f.quad(s, [u0 - 0.02, yR, vr], [u0 - 0.02, yK, v1], [u1 + 0.02, yK, v1], [u1 + 0.02, yR, vr], slate);
  f.quad(s, [u0 - 0.02, yK, v1], [u0 - 0.02, yB, v1 + gd], [u1 + 0.02, yB, v1 + gd], [u1 + 0.02, yK, v1], shade(slate, 1.06));
  f.rbox(s, u0 - 0.02, v1 + gd - 0.004, u1 + 0.02, v1 + gd + 0.004, yB - 0.014, 0.016, trim);
  for (const sg of [-1, 1]) {
    const ue = sg * (m * 0.68 + 0.02);
    f.tri(s, [ue, yw - 0.004, v0 - 0.02], [ue, yR, vr], [ue, yK, v1], shade(wall, 0.9));
    f.tri(s, [ue, yw - 0.004, v0 - 0.02], [ue, yK, v1], [ue, yw - 0.004, v1], shade(wall, 0.9));
    f.box(s, sg * (m * 0.68 - 0.04), yw - 0.01, vr - 0.02, 0.05, 0.17, 0.05, brick, { top: shade(brick, 0.8) });
  }
  const gy = Y0 + 0.012;
  f.rbox(s, u0, v1 + 0.006, u1, v1 + gd, gy - 0.004 + 0.02, 0.012, k('#a98a62'));
  posts(f, u0 + 0.014, u1 - 0.014, v1 + gd - 0.012, fy + 0.012, yB - fy - 0.012 - 0.014, 6, trim, 0.012);
  for (let i = 0; i < 4; i++) {
    const cu = u0 + (u1 - u0) * (0.125 + i * 0.25);
    pane(c, cu, v1, 0, 1, cu - 0.026, cu + 0.026, fy + 0.012, fy + 0.085, i % 2 ? shutB : shutA);
  }
  for (const lu of [-m * 0.4, 0, m * 0.4]) lantern(c, lu, v1 + gd - 0.01, yB - 0.036);
  stepStones(f, 0, v1 + gd + 0.01, 0, hv - 0.04, 4, k('#c9c3b0'));
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.6, hu - 0.04, hv - 0.04, 0.026, trim, 0.12, Y0);
    f.tree(-hu * 0.72, -hv * 0.6, 0.65, 0.3, false, Y0);
  });
  palm(c, hu * 0.74, hv * 0.4, 0.2);
  bigTrees(c);
}

/** 17. Second Empire house: slate mansard with dormers, a taller mansard-capped entry tower, bracketed porch, iron-railed yard. */
function buildSecondEmpire(lot: Lot): void {
  const c = mk(lot, 16, 3389);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const wall = k('#d9c49a'), trim = k('#f0e8d4'), slate = k('#5c6a7c'), brown = k('#6e4a34');
  const u0 = -m * 0.54, u1 = m * 0.54, v0 = vs - m * 0.55, v1 = vs + m * 0.08;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 2, { wall, trim, roof: slate, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: true, parapet: false, winH: 0.055, bayW: 0.13 }, c.seed);
  mansard(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, top + 0.004, 0.1, slate, c.lit, c.seed);
  // entry tower
  const tu0 = -m * 0.17, tu1 = m * 0.17, tv1 = v1 + m * 0.14;
  const tt = windowedBlock(f, tu0, v1 - 0.02, tu1, tv1, Y0, 3, { wall, trim, roof: slate, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: true, parapet: false, winH: 0.05, bayW: 0.1 }, c.seed + 5);
  const tc = mansard(f, tu0 - 0.008, v1 - 0.028, tu1 + 0.008, tv1 + 0.008, tt + 0.004, 0.075, slate, c.lit, c.seed + 2);
  f.cyl(f.b.m, 0, tc, (v1 + tv1) / 2, 0.004, 0.05, k('#3c424a'), 4, 0.001);
  door(c, 0, tv1, Y0, 0.05, 0.068, brown);
  lantern(c, 0.05, tv1 + 0.02, Y0 + 0.07);
  // porch along the left of the tower
  const pu0 = u0 - 0.01, pu1 = tu0 - 0.02, pv = v1 + m * 0.12;
  f.rbox(s, pu0, v1 + 0.006, pu1, pv, Y0, 0.018, k('#b9b3a4'));
  posts(f, pu0 + 0.01, pu1, pv - 0.012, Y0 + 0.018, 0.075, 3, brown, 0.014);
  f.rbox(s, pu0, v1 + 0.006, pu1, pv, Y0 + 0.093, 0.012, brown, { top: slate });
  houseStoop(c, 0, tv1, Y0, 0.085, trim);
  houseHedge(c, pu0, tu0 - 0.04, pv + 0.04);
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.52, hu - 0.04, hv - 0.04, 0.034, k('#444b54'), 0.12, Y0);
    f.tree(hu * 0.7, -hv * 0.1, 0.62, 0.26, false, Y0);
    lampPost(f, 0.08, hv - 0.06, Y0, 0.08, c.lit > 0 && !c.boarded);
  });
  groundPath(f, 0, tv1 + 0.012, 0, hv - 0.04, 0.06, k('#cfc7b4'));
  if (!c.boarded) for (const [pu, col] of [[-0.3, ROSE], [0.3, LAVENDER]] as const) flowerPatch(f, pu, hv * 0.4, 0.04, col, LEAF);
  bigTrees(c);
}

/** 18. Carpenter Gothic cottage: board-and-batten walls, steep cross-gable with lacy bargeboard, pointed windows, finial. */
function buildCarpenterGothic(lot: Lot): void {
  const c = mk(lot, 17, 3391);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const wall = k('#b8bcae'), batten = k('#a4a89a'), trim = k('#f6f1e4'), roof = k('#6a5a50'), red = k('#9a3a32');
  const u0 = -m * 0.44, u1 = m * 0.44, v0 = vs - m * 0.5, v1 = vs + m * 0.12, yb = Y0, wh = 0.12;
  f.rbox(s, u0, v0, u1, v1, yb, wh, wall, { top: roof });
  for (let i = 1; i < 11; i++) {
    const bu = u0 + ((u1 - u0) * i) / 11;
    f.rbox(s, bu - 0.003, v1 + 0.0, bu + 0.003, v1 + 0.006, yb, wh, batten);
  }
  pitchedRoof(f, u0, v0, u1, v1, yb + wh + 0.004, 0.17, roof, { kind: 'gable', ridgeU: true, overhang: 0.03, trim, gableWall: wall });
  const cu0 = -m * 0.2, cu1 = m * 0.2, cv1 = v1 + m * 0.16;
  f.rbox(s, cu0, v1 - 0.004, cu1, cv1, yb, wh, wall, { top: roof });
  const crest = pitchedRoof(f, cu0, v1 - 0.004, cu1, cv1, yb + wh + 0.01, 0.19, roof, { kind: 'gable', ridgeU: false, overhang: 0.03, trim, gableWall: wall });
  // lacy bargeboard pendants
  const ry = yb + wh + 0.01, rv = cv1 + 0.034;
  for (let i = 0; i < 5; i++) {
    const t = (i + 0.5) / 5, du = (cu1 - cu0) / 2 + 0.03;
    for (const sg of [-1, 1]) f.tri(s, [sg * du * (1 - t) - 0.008, ry + 0.19 * t - 0.002, rv], [sg * du * (1 - t) + 0.008, ry + 0.19 * t - 0.002, rv], [sg * du * (1 - t), ry + 0.19 * t - 0.03, rv], trim);
  }
  f.cyl(f.b.m, 0, crest - 0.004, cv1 + 0.02, 0.004, 0.045, trim, 5, 0.001);
  // pointed windows
  const gw = (cu: number, y: number, h: number, vv: number): void => {
    pane(c, cu, vv, 0, 1, cu - 0.022, cu + 0.022, y, y + h, trim);
    f.tri(f.b.s, [cu - 0.029, y + h + 0.009, vv + 0.002], [cu + 0.029, y + h + 0.009, vv + 0.002], [cu, y + h + 0.04, vv + 0.002], trim);
    const on = c.lit > 0 && !c.boarded;
    f.tri(f.b.g, [cu - 0.022, y + h, vv + 0.0045], [cu + 0.022, y + h, vv + 0.0045], [cu, y + h + 0.032, vv + 0.0045], dayGlassTint(WINDAY, WARM_LIT, on, 0.15), on ? 0.5 : 0);
  };
  gw(0, yb + 0.04, 0.05, cv1);
  gw(-m * 0.32, yb + 0.04, 0.05, v1);
  gw(m * 0.32, yb + 0.04, 0.05, v1);
  // veranda with fretwork
  const vv = v1 + m * 0.12;
  f.rbox(s, cu1 + 0.01, v1 + 0.006, u1, vv, Y0, 0.014, k('#a98a62'));
  posts(f, cu1 + 0.02, u1 - 0.008, vv - 0.01, Y0 + 0.014, 0.085, 3, trim, 0.012);
  leanTo(f, cu1 + 0.01, u1, v1 + 0.008, yb + wh - 0.01, vv, yb + 0.1, shade(roof, 1.05));
  door(c, (cu1 + u1) / 2, v1, Y0 + 0.014, 0.056, 0.066, red);
  lantern(c, cu1 + 0.03, vv - 0.01, yb + 0.07);
  groundPath(f, 0, cv1 + 0.034, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.55, hu - 0.04, hv - 0.04, 0.034, trim, 0.1, Y0);
    f.tree(-hu * 0.7, -hv * 0.3, 0.58, 0.3, true, Y0);
  });
  bigTrees(c, true);
}

/** 19. Greek Revival temple-front house: white columned portico under a pediment, low side wings, green shutters. */
function buildGreekRevival(lot: Lot): void {
  const c = mk(lot, 18, 3407);
  const { f, hu, hv, m, vs, k } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const white = k('#f4f1ea'), grey = k('#7d848c'), shut = k('#355f48');
  const u0 = -m * 0.24, u1 = m * 0.24, v0 = vs - m * 0.55, v1 = vs + m * 0.1;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 2, { wall: white, trim: white, roof: grey, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, parapet: false, winH: 0.052, bayW: 0.12 }, c.seed);
  pitchedRoof(f, u0, v0, u1, v1, top + 0.004, 0.09, grey, { kind: 'gable', ridgeU: false, overhang: 0.02, trim: white, gableWall: white });
  for (const sg of [-1, 1]) {
    const w0 = sg > 0 ? u1 : -m * 0.62, w1 = sg > 0 ? m * 0.62 : u0;
    const wt = windowedBlock(f, w0, v0 + 0.06, w1, v1 - 0.04, Y0, 1, { wall: white, trim: white, roof: grey, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, parapet: false, winH: 0.05, bayW: 0.12 }, c.seed + sg * 3);
    pitchedRoof(f, w0, v0 + 0.06, w1, v1 - 0.04, wt + 0.004, 0.05, grey, { kind: 'hip', overhang: 0.016, trim: white });
  }
  portico(f, u0 - 0.03, u1 + 0.03, v1 + m * 0.2, m * 0.2, Y0, 0.19, 4, white, true, grey);
  door(c, 0, v1, Y0 + 0.035, 0.05, 0.075, shut);
  for (const cu of [-0.14, 0.14]) pane(c, cu, v1, 0, 1, cu - 0.022, cu + 0.022, Y0 + 0.06, Y0 + 0.115, shut);
  lantern(c, 0.04, v1 + 0.02, Y0 + 0.11);
  groundPath(f, 0, v1 + m * 0.2 + 0.035, 0, hv - 0.03, 0.07, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.62, hu - 0.04, hv - 0.04, 0.03, white, 0.12, Y0);
    f.tree(-hu * 0.72, hv * 0.1, 0.7, 0.3, false, Y0);
    f.tree(hu * 0.72, hv * 0.1, 0.7, 0.28, false, Y0);
  });
  bigTrees(c);
}

/** 20. Italianate cupola house: tall block, low hip roof on paired brackets, arched windows, belvedere cupola, porch. */
function buildItalianate(lot: Lot): void {
  const c = mk(lot, 19, 3413);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const wall = k('#dcb98a'), trim = k('#f2e6c8'), roof = k('#6e5a50'), brown = k('#6a3a2c');
  const u0 = -m * 0.42, u1 = m * 0.42, v0 = vs - m * 0.5, v1 = vs + m * 0.12;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 2, { wall, trim, roof, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, parapet: false, winH: 0.06, bayW: 0.14, wFrac: 0.4 }, c.seed);
  for (let i = 0; i < 8; i++) f.box(s, u0 + 0.02 + ((u1 - u0 - 0.04) * i) / 7, top - 0.016, v1 + 0.012, 0.014, 0.026, 0.02, brown);
  const rt = pitchedRoof(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, top + 0.004, 0.07, roof, { kind: 'hip', overhang: 0.034, trim: brown });
  const cu = m * 0.16;
  const ct = windowedBlock(f, -cu, (v0 + v1) / 2 - cu, cu, (v0 + v1) / 2 + cu, rt - 0.02, 1, { wall, trim, roof, lit: c.lit, boarded: c.boarded, entrance: false, clutter: false, cornice: false, parapet: false, winH: 0.05, bayW: 0.1, floorH: 0.085 }, c.seed + 9);
  pitchedRoof(f, -cu, (v0 + v1) / 2 - cu, cu, (v0 + v1) / 2 + cu, ct + 0.004, 0.06, roof, { kind: 'hip', overhang: 0.022, trim: brown });
  for (const q of [-0.27, 0.0, 0.27]) {
    const cx = q * m;
    archFace(f, s, 0, v1, 0, 1, cx, 0.024, Y0 + 0.03, Y0 + 0.09, k('#3d4a58'), 0, 0.0035, 6);
    archFace(f, f.b.g, 0, v1, 0, 1, cx, 0.02, Y0 + 0.032 + 0.105, Y0 + 0.09 + 0.105, dayGlassTint(WINDAY, WARM_LIT, c.lit > 0 && !c.boarded, 0.15), c.lit > 0 && !c.boarded ? 0.5 : 0, 0.0045, 6);
  }
  const pv = v1 + m * 0.14;
  f.rbox(s, -0.12, v1 + 0.006, 0.12, pv, Y0, 0.02, k('#b9b3a4'));
  posts(f, -0.1, 0.1, pv - 0.012, Y0 + 0.02, 0.08, 4, trim, 0.014);
  f.rbox(s, -0.12, v1 + 0.006, 0.12, pv, Y0 + 0.1, 0.012, brown, { top: roof });
  door(c, 0, v1, Y0 + 0.02, 0.046, 0.066, brown);
  lantern(c, 0.075, pv - 0.012, Y0 + 0.076);
  groundPath(f, 0, pv + 0.01, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  houseStoop(c, 0, pv, Y0, 0.09, trim);
  houseHedge(c, u0, -0.16, pv + 0.03);
  houseHedge(c, 0.16, u1, pv + 0.03);
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.56, hu - 0.04, hv - 0.04, 0.034, k('#444b54'), 0.12, Y0);
    f.tree(-hu * 0.72, 0.0, 0.6, 0.27, false, Y0);
  });
  bigTrees(c);
}

/** 21. Octagon house (Fowler): eight-sided two-storey body with a belvedere, shallow pyramid roof, ringed veranda posts. */
function buildOctagon(lot: Lot): void {
  const c = mk(lot, 20, 3419);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const wall = k('#e4d4b0'), trim = k('#f4ecd8'), roof = k('#66727e'), brown = k('#6a4a34');
  const cv = vs - m * 0.12, R = m * 0.62;
  const ring = (r: number): [number, number][] => Array.from({ length: 8 }, (_, i) => {
    const a = Math.PI / 2 + Math.PI / 8 - (i * Math.PI) / 4;
    return [Math.cos(a) * r, cv + Math.sin(a) * r];
  });
  const base = ring(R * 0.62), eave = ring(R * 0.7);
  const y0 = Y0 + 0.012, h = 0.2, y1 = y0 + h;
  f.rbox(s, -R * 0.66, cv - R * 0.66, R * 0.66, cv + R * 0.66, Y0, 0.012, k('#b9b3a4'));
  for (let i = 0; i < 8; i++) {
    const [ua, va] = base[i], [ub, vb] = base[(i + 1) % 8];
    f.quad(s, [ua, y0, va], [ub, y0, vb], [ub, y1, vb], [ua, y1, va], i % 2 ? shade(wall, 0.95) : wall);
    const mu = (ua + ub) / 2, mv = (va + vb) / 2, nl = Math.hypot(mu, mv - cv), nu = mu / nl, nv = (mv - cv) / nl;
    for (const [yy, hh] of [[y0 + 0.035, 0.05], [y0 + 0.035 + FLOOR_H, 0.05]]) pane(c, mu, mv, nu, nv, -0.026, 0.026, yy, yy + hh, trim);
    f.tri(s, [eave[i][0], y1 - 0.004, eave[i][1]], [eave[(i + 1) % 8][0], y1 - 0.004, eave[(i + 1) % 8][1]], [0, y1 + 0.075, cv], i % 2 ? shade(roof, 0.9) : roof);
  }
  // belvedere
  const bs = ring(R * 0.22);
  for (let i = 0; i < 8; i++) {
    const [ua, va] = bs[i], [ub, vb] = bs[(i + 1) % 8];
    f.quad(s, [ua, y1 + 0.06, va], [ub, y1 + 0.06, vb], [ub, y1 + 0.115, vb], [ua, y1 + 0.115, va], wall);
    f.tri(s, [ua, y1 + 0.115, va], [ub, y1 + 0.115, vb], [0, y1 + 0.17, cv], i % 2 ? shade(roof, 0.9) : roof);
  }
  const fu = (bs[0][0] + bs[1][0]) / 2, fv = (bs[0][1] + bs[1][1]) / 2;
  pane(c, fu, fv, 0, 1, -0.02, 0.02, y1 + 0.07, y1 + 0.105, trim);
  // veranda posts ring
  const vr = ring(R * 0.9);
  for (let i = 0; i < 8; i++) f.box(s, vr[i][0], Y0, vr[i][1], 0.012, 0.15, 0.012, trim);
  for (let i = 0; i < 8; i++) emitStrut(f, s, [vr[i][0], Y0 + 0.15, vr[i][1]], [vr[(i + 1) % 8][0], Y0 + 0.15, vr[(i + 1) % 8][1]], 0.0045, trim);
  const dv = (base[0][1] + base[1][1]) / 2;
  door(c, 0, dv, y0, 0.05, 0.07, brown);
  lantern(c, 0.06, dv + 0.016, y0 + 0.07);
  groundPath(f, 0, dv + 0.02, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.6, hu - 0.04, hv - 0.04, 0.03, trim, 0.1, Y0);
    f.tree(-hu * 0.75, -hv * 0.5, 0.6, 0.25, false, Y0);
    f.tree(hu * 0.75, -hv * 0.5, 0.6, 0.2, false, Y0);
  });
  bigTrees(c);
}

/** 22. Pennsylvania fieldstone farmhouse: five-bay stone block, pent roof between floors, end chimneys, summer-kitchen wing, springhouse. */
function buildPaFarmhouse(lot: Lot): void {
  const c = mk(lot, 21, 3421);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#78a050'), 0);
  const stoneA = k('#9b9488'), stoneB = k('#8a857a'), stoneC = k('#a8a094'), slate = k('#65727f'), trim = k('#f0eadc'), shut = k('#3a5a48');
  const u0 = -m * 0.5, u1 = m * 0.5, v0 = vs - m * 0.4, v1 = vs + m * 0.12, wh = 0.2;
  courseWalls(f, u0, v0, u1, v1, Y0, wh, [stoneA, stoneB, stoneC], slate, 0.025);
  const yw = Y0 + wh;
  pitchedRoof(f, u0, v0, u1, v1, yw + 0.004, 0.12, slate, { kind: 'gable', ridgeU: true, overhang: 0.024, trim, gableWall: stoneA });
  for (const sg of [-1, 1]) f.box(s, sg * (m * 0.5 - 0.03), yw - 0.02, (v0 + v1) / 2, 0.05, 0.25, 0.06, stoneB, { top: shade(stoneB, 0.8) });
  // pent roof between floors
  leanTo(f, u0, u1, v1 + 0.006, Y0 + 0.125, v1 + 0.05, Y0 + 0.105, shade(slate, 1.05));
  for (let i = 0; i < 5; i++) {
    const cu = u0 + (u1 - u0) * (0.1 + i * 0.2);
    if (i === 2) {
      door(c, cu, v1, Y0, 0.05, 0.085, k('#7a3a2e'));
      continue;
    }
    pane(c, cu, v1, 0, 1, cu - 0.022, cu + 0.022, Y0 + 0.04, Y0 + 0.09, shut);
  }
  for (let i = 0; i < 5; i++) {
    const cu = u0 + (u1 - u0) * (0.1 + i * 0.2);
    pane(c, cu, v1, 0, 1, cu - 0.022, cu + 0.022, Y0 + 0.14, Y0 + 0.185, shut);
  }
  lantern(c, 0.05, v1 + 0.02, Y0 + 0.09);
  // summer kitchen wing and springhouse
  const wu0 = u1, wu1 = u1 + 0.19 * (m / 0.5), wv0 = v0 + 0.06, wv1 = v0 + 0.32;
  if (wu1 < hu - 0.04) {
    courseWalls(f, wu0, wv0, wu1, wv1, Y0, 0.12, [stoneA, stoneB], slate, 0.025);
    pitchedRoof(f, wu0, wv0, wu1, wv1, Y0 + 0.124, 0.07, slate, { kind: 'gable', ridgeU: true, overhang: 0.016, trim, gableWall: stoneA });
  }
  f.rbox(s, -hu * 0.75, -hv + 0.06, -hu * 0.45, -hv + 0.2, Y0, 0.06, stoneB, { top: slate });
  groundPath(f, 0, v1 + 0.052, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, v1 + 0.1, hu - 0.04, hv - 0.04, 0.03, k('#c9b894'), 0.12, Y0);
    f.tree(-hu * 0.7, hv * 0.7, 0.55, 0.26, false, Y0);
    f.tree(hu * 0.7, hv * 0.72, 0.5, 0.18, false, Y0);
    cropBed(f, hu * 0.3, -hv + 0.08, hu - 0.08, -hv * 0.5, k('#7a5838'), k('#5f9a40'), 3);
  });
  bigTrees(c);
}

/** 23. Normandy tower cottage: brick and half-timber walls, steep hip roof, round entry tower with a slate cone, tall chimney. */
function buildNormandy(lot: Lot): void {
  const c = mk(lot, 22, 3433);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6aa448'), 0);
  const brick = k('#b0634a'), stucco = k('#eadcc0'), timber = k('#5e4230'), slate = k('#66727f');
  const u0 = -m * 0.5, u1 = m * 0.46, v0 = vs - m * 0.5, v1 = vs + m * 0.1, wh = 0.18;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.075, brick);
  f.rbox(s, u0, v0, u1, v1, Y0 + 0.075, wh - 0.075, stucco, { top: slate });
  const yw = Y0 + wh;
  pitchedRoof(f, u0, v0, u1, v1, yw + 0.004, 0.17, slate, { kind: 'hip', overhang: 0.03, trim: timber });
  const vf = v1 + 0.006;
  f.rbox(s, u0, v1 + 0.003, u1, vf + 0.004, Y0 + 0.075, 0.012, timber);
  for (const q of [0.0, 0.33, 0.66, 1.0]) f.rbox(s, u0 + (u1 - u0) * q - 0.008 + (q === 1 ? -0.008 : q === 0 ? 0.008 : 0), v1 + 0.003, u0 + (u1 - u0) * q + 0.008 + (q === 1 ? -0.008 : q === 0 ? 0.008 : 0), vf + 0.004, Y0 + 0.087, wh - 0.087, timber);
  emitStrut(f, s, [u0 + 0.02, Y0 + 0.09, vf + 0.001], [u0 + (u1 - u0) * 0.33 - 0.01, yw - 0.01, vf + 0.001], 0.005, timber);
  emitStrut(f, s, [u1 - 0.02, Y0 + 0.09, vf + 0.001], [u0 + (u1 - u0) * 0.66 + 0.01, yw - 0.01, vf + 0.001], 0.005, timber);
  pane(c, u0 + (u1 - u0) * 0.5, v1, 0, 1, u0 + (u1 - u0) * 0.5 - 0.03, u0 + (u1 - u0) * 0.5 + 0.03, Y0 + 0.1, Y0 + 0.15, timber);
  pane(c, 0, v1, 0, 1, u1 - 0.1 - 0.025, u1 - 0.1 + 0.025, Y0 + 0.03, Y0 + 0.06, timber);
  // round tower with conical roof
  const tx = -m * 0.2, tz = v1 + 0.03, tr = m * 0.15;
  f.cyl(s, tx, Y0, tz, tr, 0.24, brick, 10, tr, shade(brick, 0.8));
  f.cyl(s, tx, Y0 + 0.236, tz, tr * 1.22, 0.2, slate, 10, 0);
  f.cyl(f.b.m, tx, Y0 + 0.43, tz, 0.004, 0.045, k('#d8cfc0'), 4, 0.001);
  f.rbox(s, tx - 0.026, tz + tr - 0.004, tx + 0.026, tz + tr + 0.01, Y0, 0.075, k('#573c2b'));
  wnd(c, tx + 0.04, Y0 + 0.15, tz + tr * 0.96, 0.02, 0.04, 0.008);
  wnd(c, tx - 0.05, Y0 + 0.15, tz + tr * 0.92, 0.02, 0.04, 0.008);
  lantern(c, tx + 0.06, tz + tr + 0.0, Y0 + 0.06);
  f.box(s, u1 - 0.07, yw - 0.02, v0 + 0.1, 0.05, 0.27, 0.05, brick, { top: shade(brick, 0.8) });
  groundPath(f, tx, tz + tr + 0.02, 0.0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.62, hu - 0.04, hv - 0.04, 0.03, k('#a89878'), 0.12, Y0);
    f.tree(hu * 0.72, hv * 0.2, 0.6, 0.28, false, Y0);
    f.tree(-hu * 0.75, -hv * 0.6, 0.55, 0.2, false, Y0);
  });
  bigTrees(c);
}

/** 24. Falu-red Swedish stuga: ochre-red boards with white corners and frames, glazed veranda, outbuilding, flagpole, birches. */
function buildStuga(lot: Lot): void {
  const c = mk(lot, 23, 3449);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#7fae56'), 0);
  const red = k('#a8402f'), white = k('#f6f1e6'), roof = k('#505a64');
  const u0 = -m * 0.4, u1 = m * 0.4, v0 = vs - m * 0.45, v1 = vs + m * 0.1, wh = 0.12;
  f.rbox(s, u0, v0, u1, v1, Y0, wh, red, { top: roof });
  for (const cu of [u0, u1]) for (const cv of [v0, v1]) f.rbox(s, cu - 0.007, cv - 0.007, cu + 0.007, cv + 0.007, Y0, wh - 0.005, white);
  const top = pitchedRoof(f, u0, v0, u1, v1, Y0 + wh + 0.004, 0.11, roof, { kind: 'gable', ridgeU: true, overhang: 0.03, trim: white, gableWall: red });
  for (const cu of [-m * 0.22, m * 0.22]) pane(c, cu, v1, 0, 1, cu - 0.024, cu + 0.024, Y0 + 0.04, Y0 + 0.095, white);
  for (const q of [0.3, 0.7]) pane(c, u1, v0 + (v1 - v0) * q, 1, 0, -0.022, 0.022, Y0 + 0.04, Y0 + 0.095, white);
  // glazed veranda
  const vu0 = -m * 0.1, vu1 = m * 0.12, vv = v1 + m * 0.14;
  f.rbox(s, vu0, v1 + 0.004, vu1, vv, Y0, 0.1, white, { top: roof });
  pane(c, (vu0 + vu1) / 2, vv, 0, 1, vu0 + 0.012, vu1 - 0.012, Y0 + 0.014, Y0 + 0.085, white);
  pane(c, vu1, (v1 + vv) / 2, 1, 0, -0.025, 0.025, Y0 + 0.014, Y0 + 0.085, white);
  lantern(c, vu1 + 0.02, vv, Y0 + 0.07);
  // outbuilding (bod) with turf-ridge roof and a flagpole
  f.rbox(s, -hu * 0.78, -hv + 0.08, -hu * 0.78 + 0.16, -hv + 0.2, Y0, 0.06, red, { top: roof });
  pitchedRoof(f, -hu * 0.78, -hv + 0.08, -hu * 0.78 + 0.16, -hv + 0.2, Y0 + 0.064, 0.04, roof, { kind: 'gable', ridgeU: true, overhang: 0.014, trim: white, gableWall: red });
  flagPole(f, hu * 0.6, hv * 0.5, Y0, 0.24, k('#2a6fb5'));
  void top;
  groundPath(f, (vu0 + vu1) / 2, vv + 0.01, 0.0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.6, hu - 0.04, hv - 0.04, 0.03, white, 0.12, Y0);
    birch(c, -hu * 0.7, hv * 0.3, 0.18);
    birch(c, hu * 0.72, -hv * 0.3, 0.2);
    birch(c, hu * 0.6, hv * 0.15, 0.16);
  });
  if (!c.boarded) flowerPatch(f, -0.3 * hu, hv * 0.72, 0.04, DAISY, LEAF);
  bigTrees(c);
}

// ============================================================================
// AGE III (11)
// ============================================================================

/** Glass wall panel (glass batch, day-tinted, warm glow when powered). */
function glass(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, base: RGB = WINDAY): void {
  if (Math.abs(nu) < 0.01) {
    t0 -= cu;
    t1 -= cu;
  }
  const on = c.lit > 0 && !c.boarded;
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(base, WARM_LIT, on, 0.15), on ? 0.42 + 0.3 * hash01(cu * 13 + t0 * 29 + c.seed, y0 * 47, 3349) : 0, 0.0045);
}

/** A window wall split into a grid of small dim panes over a dark frame plate (no single big glowing slab). */
function paneGrid(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, nx: number, ny: number, base: RGB = WINDAY, frame: RGB = rgb('#3c424a')): void {
  const f = c.f;
  if (Math.abs(nu) < 0.01) {
    t0 -= cu;
    t1 -= cu;
  }
  const on = c.lit > 0 && !c.boarded;
  f.face(f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, frame, 0, 0.0055);
  const w = (t1 - t0) / nx, h = (y1 - y0) / ny, g = 0.004;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const e = on ? 0.26 + 0.14 * hash01(i * 7 + j * 3 + cu * 13 + cv * 5 + c.seed, y0 * 47 + nu, 3349) : 0;
      f.face(f.b.g, cu, cv, nu, nv, t0 + i * w + g, t0 + (i + 1) * w - g, y0 + j * h + g, y0 + (j + 1) * h - g, dayGlassTint(base, WARM_LIT, on, 0.14), e, 0.0075);
    }
  }
}

/** 25. Ranch rambler: long low hip-roofed house, brick planter, picture window, carport with a period car. */
function buildRanch(lot: Lot): void {
  const c = mk(lot, 24, 3457);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#6fa84c'), 0);
  const siding = k('#e6d8b8'), brick = k('#a65a42'), roof = k('#7a6a60'), trim = k('#f4eee0');
  const u0 = -m * 0.78, u1 = m * 0.3, v0 = vs - m * 0.4, v1 = vs + m * 0.1, wh = 0.085;
  f.rbox(s, u0, v0, u1, v1, Y0, wh, siding, { top: roof });
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0, 0.03, brick);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + wh + 0.004, 0.075, roof, { kind: 'hip', overhang: 0.042, trim });
  f.box(s, -m * 0.5, Y0 + wh - 0.02, v0 + 0.12, 0.05, 0.19, 0.05, brick, { top: shade(brick, 0.8) });
  glass(c, -m * 0.3, v1, 0, 1, -m * 0.3 - 0.11, -m * 0.3 + 0.11, Y0 + 0.036, Y0 + 0.076);
  pane(c, -m * 0.68, v1, 0, 1, -m * 0.68 - 0.026, -m * 0.68 + 0.026, Y0 + 0.04, Y0 + 0.076, trim);
  door(c, m * 0.08, v1, Y0, 0.046, 0.066, k('#2f7a8a'));
  lantern(c, m * 0.08 + 0.04, v1 + 0.02, Y0 + 0.066);
  f.rbox(s, -m * 0.55, v1 + 0.006, -m * 0.05, v1 + 0.04, Y0, 0.024, brick, { top: k('#5f9a40') });
  // carport: flat roof on slim steel posts, car beneath
  const cu0 = u1 + 0.006, cu1 = Math.min(hu - 0.05, u1 + m * 0.5);
  f.rbox(s, cu0, v0 + 0.02, cu1, v1 + 0.04, Y0, 0.006, k('#bdb8ac'));
  f.rbox(s, cu0, v0 + 0.02, cu1 + 0.02, v1 + 0.06, Y0 + 0.088, 0.012, trim, { top: k('#9a948a') });
  for (const [pu, pv] of [[cu1 - 0.006, v1 + 0.05], [cu1 - 0.006, v0 + 0.04], [cu0 + 0.0, v1 + 0.05]]) f.box(f.b.m, pu, Y0, pv, 0.008, 0.088, 0.008, k('#4a5058'));
  car(f, (cu0 + cu1) / 2, (v0 + v1) / 2 + 0.02, false, rgb('#2f8a8a'), Y0 + 0.006);
  // driveway and walk
  f.flat(s, cu0 + 0.01, v1 + 0.06, cu1 - 0.01, hv - 0.03, Y0 + 0.002, k('#b5b0a4'));
  groundPath(f, m * 0.08, v1 + 0.02, m * 0.0, hv - 0.04, 0.05, k('#d8d2c4'), 4);
  wallWindows(lot, u0, (v0 + v1) / 2, -1, 0, -(v1 - v0) / 2 + 0.02, (v1 - v0) / 2 - 0.02, 3, Y0 + 0.04, 0.038, 0.034, false, { trim });
  wallWindows(lot, 0, v0, 0, -1, -u1 + 0.03, -u0 - 0.12, 3, Y0 + 0.04, 0.042, 0.034, false, { trim });
  detail(f, () => {
    f.face(s, 0, v0, 0, -1, -u0 - 0.09, -u0 - 0.048, Y0, Y0 + 0.062, k('#2f7a8a'), 0, 0.006);
    f.flat(s, u0 + 0.03, v0 - 0.08, u1 - 0.05, v0 - 0.008, Y0 + 0.0025, k('#c9c2b0'));
    f.box(s, -m * 0.5, Y0 + wh + 0.17, v0 + 0.12, 0.062, 0.012, 0.062, k('#d8d2c4'));
    f.box(f.b.m, -m * 0.5, Y0 + wh + 0.19 - 0.02, v0 + 0.12, 0.003, 0.05, 0.003, k('#6a7078'));
    f.tree(-hu * 0.72, hv * 0.72, 0.5, 0.15, false, Y0);
    f.box(s, hu * 0.6, Y0, hv - 0.06, 0.008, 0.04, 0.008, k('#8a8f96'));
    f.box(s, hu * 0.6, Y0 + 0.04, hv - 0.06, 0.03, 0.016, 0.018, k('#c43a31'));
  });
  bigTrees(c);
}

/** 26. Eichler atrium house: post-and-beam wrap around an open atrium, deep flat roof with beam ends, glass walls, privacy front wall and carport. */
function buildEichler(lot: Lot): void {
  const c = mk(lot, 25, 3461);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#78a850'), 0);
  const wood = k('#c98a52'), fascia = k('#f4ecd6'), gl = k('#6a8a98'), roofC = k('#4f5358'), mullion = k('#4c3c30');
  const a = m * 0.62, t = m * 0.3, v0 = vs - m * 0.55, v1 = vs + m * 0.3, wh = 0.14, yb = Y0 + 0.01;
  f.rbox(s, -a, v0, a, v1, Y0, 0.01, k('#b5b0a4'));
  // wings: back (full), left and right (between), front screen wall with an entry slot
  f.rbox(s, -a, v0, a, v0 + t, yb, wh, wood);
  f.rbox(s, -a, v0 + t, -a + t, v1 - t * 0.5, yb, wh, wood);
  f.rbox(s, a - t, v0 + t, a, v1 - t * 0.5, yb, wh, wood);
  f.rbox(s, -a, v1 - t * 0.5, -0.07, v1, yb, wh, wood);
  f.rbox(s, 0.07, v1 - t * 0.5, a, v1, yb, wh, wood);
  // atrium glass facing the court
  const cx0 = -a + t, cx1 = a - t, cz0 = v0 + t, cz1 = v1 - t * 0.5;
  glass(c, 0, cz0, 0, 1, cx0 + 0.02, cx1 - 0.02, yb + 0.012, yb + wh - 0.014, gl);
  glass(c, cx0, (cz0 + cz1) / 2, 1, 0, -(cz1 - cz0) / 2 + 0.02, (cz1 - cz0) / 2 - 0.02, yb + 0.012, yb + wh - 0.014, gl);
  glass(c, cx1, (cz0 + cz1) / 2, -1, 0, -(cz1 - cz0) / 2 + 0.02, (cz1 - cz0) / 2 - 0.02, yb + 0.012, yb + wh - 0.014, gl);
  f.rbox(s, cx0 + 0.05, cz0 + 0.05, cx1 - 0.05, cz1 - 0.05, yb, 0.004, k('#cfc7b4'));
  f.dome(s, 0, yb + 0.004, (cz0 + cz1) / 2, 0.06, k('#4f8f3a'), 7, 3, 1.0);
  f.cyl(s, 0, yb + 0.004, (cz0 + cz1) / 2, 0.006, 0.05, k('#6a4a30'), 5, 0.005);
  // exterior glazing clerestory strip on the street screen
  // street screen: floor-to-eave glass between posts on both sides of the entry, plus a clerestory above the door
  for (const sg of [-1, 1]) {
    const gc = sg * (0.07 + a) * 0.5;
    glass(c, gc, v1, 0, 1, gc - (a - 0.07) * 0.42, gc + (a - 0.07) * 0.42, yb + 0.03, yb + wh - 0.03, gl);
    for (const q of [-0.2, 0.2]) f.box(s, gc + (a - 0.07) * q * 2, yb + 0.03, v1 + 0.0055, 0.008, wh - 0.06, 0.004, mullion);
  }
  glass(c, 0, v1 - t * 0.5, 0, 1, -0.06, 0.06, yb + wh - 0.05, yb + wh - 0.012, gl);
  // outer end glazing on both wings
  for (const sg of [-1, 1]) glass(c, sg * a, (cz0 + cz1) / 2, sg, 0, -0.06, 0.06, yb + 0.04, yb + wh - 0.03, gl);
  // roof slab with exposed beam ends
  f.rbox(s, -a - 0.04, v0 - 0.03, a + 0.04, v1 + 0.04, yb + wh, 0.012, fascia, { top: roofC });
  for (let i = 0; i < 9; i++) f.box(s, -a + (a * 2 * i) / 8, yb + wh - 0.012, v1 + 0.026, 0.012, 0.012, 0.02, k('#6a4a30'));
  f.rbox(s, -0.035, v1 - t * 0.5 + 0.0, 0.035, v1 - t * 0.5 + 0.006, yb, 0.08, k('#2f7a8a'));
  lantern(c, 0.05, v1 - t * 0.5 + 0.02, yb + 0.07);
  car(f, -a * 0.55, hv - 0.06, true, rgb('#e8e0cc'), Y0);
  stepStones(f, 0, v1 + 0.08, 0, hv - 0.05, 3, k('#c9c3b0'));
  detail(f, () => {
    f.tree(a * 0.8, hv * 0.66, 0.5, 0.17, false, Y0);
    f.tree(-hu * 0.78, -hv * 0.7, 0.5, 0.2, false, Y0);
    shrub(f, 0.15, v1 + 0.1, 0.03, k('#6fae4a'), 0.05);
  });
  bigTrees(c);
}

/** 27. Usonian house: L-plan of brick and board-and-batten under flat cantilevered roofs, clerestory ribbon, hearth chimney, carport. */
function buildUsonian(lot: Lot): void {
  const c = mk(lot, 26, 3463);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#78a850'), 0);
  const brick = k('#b0583a'), board = k('#c19a6c'), fascia = k('#efe4c8'), roofC = k('#53565b'), gl = k('#6a8a98');
  const wh = 0.115, yb = Y0 + 0.01;
  const lu0 = -m * 0.7, lu1 = m * 0.45, lv0 = vs - m * 0.1, lv1 = vs + m * 0.2;
  const bu0 = m * 0.15, bu1 = m * 0.45, bv0 = vs - m * 0.62, bv1 = lv0;
  f.rbox(s, lu0 - 0.01, bv0 - 0.01, lu1 + 0.01, lv1 + 0.01, Y0, 0.01, k('#b5b0a4'));
  // brick living wing; taller board-and-batten bedroom wing behind it
  f.rbox(s, lu0, lv0, lu1, lv1, yb, wh, brick);
  f.rbox(s, bu0, bv0, bu1, bv1, yb, wh + 0.035, board);
  for (let i = 1; i < 12; i++) f.rbox(s, bu1, bv0 + ((bv1 - bv0) * i) / 12 - 0.0025, bu1 + 0.005, bv0 + ((bv1 - bv0) * i) / 12 + 0.0025, yb, wh + 0.03, shade(board, 0.85));
  // street glazing: clerestory ribbon plus two picture windows, entry sidelight
  glass(c, (lu0 + lu1) / 2, lv1, 0, 1, lu0 + 0.03, lu1 - 0.03, yb + wh - 0.036, yb + wh - 0.01, gl);
  for (const [a0, a1] of [[0.0, 0.1], [0.12, 0.21]]) glass(c, (a0 + a1) / 2, lv1, 0, 1, a0, a1, yb + 0.018, yb + 0.07, gl);
  glass(c, lu0 + 0.3, lv1, 0, 1, lu0 + 0.3 + 0.032, lu0 + 0.3 + 0.05, yb + 0.012, yb + 0.07, gl);
  // bedroom wing windows on its street-side end
  for (const q of [0.28, 0.72]) glass(c, bu1 + 0.006, bv0 + (bv1 - bv0) * q, 1, 0, -0.026, 0.026, yb + 0.05, yb + 0.1, gl);
  glass(c, lu1, (lv0 + lv1) / 2, 1, 0, -0.04, 0.04, yb + 0.03, yb + 0.08, gl);
  // stepped, overhanging flat roofs
  f.rbox(s, lu0 - 0.05, lv0 - 0.04, lu1 + 0.05, lv1 + 0.1, yb + wh, 0.012, fascia, { top: roofC });
  f.rbox(s, bu0 - 0.05, bv0 - 0.05, bu1 + 0.05, bv1 + 0.02, yb + wh + 0.035, 0.012, fascia, { top: shade(roofC, 1.1) });
  f.box(s, lu0 + 0.14, yb + wh, lv0 + 0.1, 0.07, 0.17, 0.06, brick, { top: shade(brick, 0.8) });
  door(c, lu0 + 0.3, lv1, yb, 0.046, 0.066, k('#2f6a7a'));
  lantern(c, lu0 + 0.34, lv1 + 0.02, yb + 0.066);
  // carport cantilevered off the end, slim piers
  const cu0 = lu1 + 0.0, cu1 = Math.min(hu - 0.04, lu1 + 0.18);
  if (cu1 - cu0 > 0.08) {
    f.rbox(s, cu0, lv0 - 0.02, cu1, lv1 + 0.06, yb + wh - 0.03, 0.012, fascia, { top: roofC });
    f.box(f.b.m, cu1 - 0.006, yb, lv1 + 0.05, 0.008, wh - 0.03, 0.008, k('#4a5058'));
  }
  groundPath(f, lu0 + 0.3, lv1 + 0.03, lu0 + 0.3, hv - 0.03, 0.06, k('#d8d2c4'));
  detail(f, () => {
    f.tree(-hu * 0.75, hv * 0.62, 0.5, 0.18, false, Y0);
    f.tree(hu * 0.7, -hv * 0.6, 0.55, 0.25, false, Y0);
    for (let i = 0; i < 4; i++) shrub(f, -m * 0.4 + i * 0.12, lv1 + 0.1, 0.026, k('#5f8f4a'), 0.04);
  });
  bigTrees(c);
}

/** 28. Brutalist concrete house: board-formed volumes, an upper box cantilevered on a single column, slit windows, stair monolith. */
function buildBrutalistHouse(lot: Lot): void {
  const c = mk(lot, 27, 3467);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#8a9a64'), 0);
  const cA = k('#c4c0b6'), cB = k('#b2aea4'), cap = k('#d4d0c6'), gl = k('#5c7080');
  const u0 = -m * 0.62, u1 = m * 0.5, v0 = vs - m * 0.5, v1 = vs + m * 0.05, h1 = 0.1;
  courseWalls(f, u0, v0, u1, v1, Y0, h1, [cA, cB], cap, 0.02);
  const up0 = -m * 0.3, up1 = m * 0.62, uv0 = vs - m * 0.3, uv1 = vs + m * 0.3, y2 = Y0 + h1;
  courseWalls(f, up0, uv0, Math.min(up1, hu - 0.05), uv1, y2, 0.11, [cB, cA], cap, 0.02);
  const ur = Math.min(up1, hu - 0.05);
  f.box(s, ur - 0.05, Y0, uv1 - 0.04, 0.05, h1, 0.05, cA, { top: cap });
  f.rbox(s, up0 - 0.006, uv0 - 0.006, ur + 0.006, uv1 + 0.006, y2 + 0.11, 0.012, cap);
  for (const q of [0.15, 0.4, 0.65]) glass(c, 0, v1, 0, 1, u0 + (u1 - u0) * q - 0.008, u0 + (u1 - u0) * q + 0.008, Y0 + 0.02, Y0 + 0.085, gl);
  glass(c, (up0 + ur) / 2, uv1, 0, 1, (up0 + ur) / 2 - 0.07, (up0 + ur) / 2 + 0.07, y2 + 0.025, y2 + 0.09, gl);
  door(c, u0 + 0.08, v1, Y0, 0.05, 0.07, k('#444b54'));
  lantern(c, u0 + 0.14, v1 + 0.02, Y0 + 0.07);
  // stair monolith and skylights
  f.rbox(s, u0 + 0.02, v0 + 0.03, u0 + 0.11, v0 + 0.12, Y0 + h1, 0.12, cA, { top: cap });
  f.box(s, ur - 0.1, y2 + 0.122, (uv0 + uv1) / 2, 0.06, 0.03, 0.06, gl);
  groundRect(f, u0, v1 + 0.04, u1, hv - 0.06, k('#b9b3a4'), 1);
  housePergola(c, up0 + 0.04, uv0 + 0.04, ur - 0.04, uv1 - 0.04, y2 + 0.122, cap, 0.034);
  houseStoop(c, u0 + 0.08, v1, Y0, 0.075, cap);
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.cyl(s, -m * 0.1 + i * 0.05, Y0, v1 + 0.1, 0.008, 0.07 + (i % 3) * 0.02, k('#6f9a50'), 5, 0.002);
    f.tree(hu * 0.7, hv * 0.62, 0.5, 0.2, false, Y0);
  });
  bigTrees(c);
}

/** 29. Passive-house cube: compact timber-clad cube, deep-set triple glazing, louvred shutters, green roof with tilted PV. */
function buildPassiveCube(lot: Lot): void {
  const c = mk(lot, 28, 3469);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#78a850'), 0);
  const larch = k('#b98d5b'), render = k('#efece4'), gl = k('#4c6a80'), pv = k('#355996'), cap = k('#f2efe8');
  const u0 = -m * 0.4, u1 = m * 0.4, v0 = vs - m * 0.42, v1 = vs + m * 0.3, h = 0.21;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.09, render);
  f.rbox(s, u0, v0, u1, v1, Y0 + 0.09, h - 0.09, larch, { top: k('#6f8f55') });
  for (let i = 1; i < 14; i++) f.rbox(s, u0 + ((u1 - u0) * i) / 14 - 0.002, v1, u0 + ((u1 - u0) * i) / 14 + 0.002, v1 + 0.005, Y0 + 0.09, h - 0.09, shade(larch, 0.88));
  // parapet frame round the green roof
  const yt = Y0 + h;
  for (const [a0, b0, a1, b1] of [[u0, v0, u1, v0 + 0.014], [u0, v1 - 0.014, u1, v1], [u0, v0, u0 + 0.014, v1], [u1 - 0.014, v0, u1, v1]]) f.rbox(s, a0, b0, a1, b1, yt, 0.016, cap);
  // tilted PV rows
  for (let i = 0; i < 3; i++) {
    const z0 = v0 + 0.07 + i * 0.1;
    f.quad(s, [u0 + 0.06, yt + 0.012, z0], [u0 + 0.06, yt + 0.05, z0 + 0.06], [u1 - 0.06, yt + 0.05, z0 + 0.06], [u1 - 0.06, yt + 0.012, z0], pv);
    f.quad(s, [u1 - 0.06, yt + 0.012, z0], [u1 - 0.06, yt + 0.05, z0 + 0.06], [u0 + 0.06, yt + 0.05, z0 + 0.06], [u0 + 0.06, yt + 0.012, z0], shade(pv, 0.7));
  }
  // deep reveal windows: dark reveal frames then glass
  for (const [cu, y] of [[-0.12, Y0 + 0.02], [0.12, Y0 + 0.02], [-0.12, Y0 + 0.12], [0.12, Y0 + 0.12]]) {
    f.rbox(s, cu - 0.05, v1 + 0.002, cu + 0.05, v1 + 0.02, y - 0.006, 0.075, k('#444b54'));
    glass(c, cu, v1 + 0.02, 0, 1, cu - 0.04, cu + 0.04, y, y + 0.062, gl);
    // louvred shutter: slats
    for (let j = 0; j < 4; j++) f.rbox(s, cu - 0.05, v1 + 0.024, cu - 0.032, v1 + 0.03, y + 0.004 + j * 0.016, 0.008, k('#d8d2c4'));
  }
  lantern(c, 0.0, v1 + 0.02, Y0 + 0.08);
  f.box(f.b.m, u1 - 0.06, yt, v0 + 0.06, 0.02, 0.05, 0.02, k('#9aa0a6'));
  groundPath(f, 0, v1 + 0.03, 0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    f.tree(-hu * 0.75, hv * 0.62, 0.45, 0.14, false, Y0);
    f.tree(hu * 0.72, -hv * 0.5, 0.55, 0.26, false, Y0);
    for (let i = 0; i < 3; i++) shrub(f, -0.2 + i * 0.2, v1 + 0.1, 0.028, k('#5f8f4a'), 0.04);
  });
  bigTrees(c);
}

/** Steel shipping-container body: corrugated sides (rib strips), darker roof, in the metal batch. */
function containerBox(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB): void {
  const f = c.f;
  f.rbox(f.b.m, u0, v0, u1, v1, y, h, col, { top: shade(col, 0.82) });
  const along = u1 - u0 >= v1 - v0;
  const n = Math.max(3, Math.round((along ? u1 - u0 : v1 - v0) / 0.04));
  detail(f, () => {
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (along) {
        const uu = u0 + (u1 - u0) * t;
        f.rbox(f.b.m, uu - 0.0025, v1, uu + 0.0025, v1 + 0.004, y + 0.006, h - 0.012, shade(col, 0.88));
      } else {
        const vv = v0 + (v1 - v0) * t;
        f.rbox(f.b.m, u1, vv - 0.0025, u1 + 0.004, vv + 0.0025, y + 0.006, h - 0.012, shade(col, 0.88));
      }
    }
  });
}

/** 30. Container home: three stacked shipping containers (one cantilevered across), cut-in glass, steel stair and roof deck. */
function buildContainerHome(lot: Lot): void {
  const c = mk(lot, 29, 3471);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#8aa860'), 0);
  const rust = k('#b8502f'), teal = k('#2f7d86'), cream = k('#e0ddd5'), gl = k('#4c6a80'), wood = k('#a98a62');
  const ch = 0.075, cw = m * 0.28;
  const a0 = vs - m * 0.5;
  containerBox(c, -m * 0.6, a0, m * 0.1, a0 + cw, Y0, ch, rust);
  containerBox(c, -m * 0.6, a0 + cw + 0.01, m * 0.1, a0 + 2 * cw + 0.01, Y0, ch, teal);
  const bv1 = a0 + 2 * cw + 0.01;
  // upper container turned across and cantilevered over the front
  containerBox(c, -m * 0.35, a0 + 0.02, m * 0.45, a0 + 0.02 + cw, Y0 + ch, ch, cream);
  void bv1;
  paneGrid(c, -m * 0.25, a0 + cw + 0.01 + cw, 0, 1, -m * 0.25 - 0.12, -m * 0.25 + 0.12, Y0 + 0.012, Y0 + 0.062, 4, 2, gl);
  paneGrid(c, -m * 0.05, a0 + 0.02 + cw, 0, 1, -m * 0.05 - 0.12, -m * 0.05 + 0.1, Y0 + ch + 0.012, Y0 + ch + 0.062, 4, 2, gl);
  paneGrid(c, -m * 0.6, a0 + cw / 2, -1, 0, -0.03, 0.03, Y0 + 0.014, Y0 + 0.06, 2, 2, gl);
  door(c, m * 0.0, a0 + 2 * cw + 0.01, Y0, 0.046, 0.06, k('#3c424a'));
  lantern(c, m * 0.05, a0 + 2 * cw + 0.03, Y0 + 0.06);
  // roof deck on the lower containers with railing
  const rv0 = a0 + cw + 0.03, rv1 = a0 + 2 * cw - 0.0;
  void rv0; void rv1;
  // steel stair and timber deck at the front
  f.rbox(s, m * 0.14, a0 + cw, m * 0.45, a0 + 2 * cw + 0.12, Y0, 0.012, wood);
  for (let i = 0; i < 5; i++) f.rbox(f.b.m, m * 0.16, a0 + 2 * cw + 0.12 - i * 0.012, m * 0.2 + 0.0, a0 + 2 * cw + 0.12 - i * 0.012 + 0.012, Y0 + 0.012 + i * 0.014, 0.014, k('#6a7078'));
  groundRect(f, -hu + 0.08, a0 + 2 * cw + 0.06, -m * 0.1, hv - 0.06, k('#bdb7a8'), 1);
  lampPost(f, m * 0.5, a0 + 2 * cw + 0.16, Y0, 0.08, c.lit > 0 && !c.boarded);
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.box(f.b.m, -m * 0.35 + i * 0.1, Y0 + ch + 0.0, a0 + 0.02 + cw + 0.0, 0.004, 0.02, 0.004, k('#4a5058'));
    f.tree(hu * 0.7, hv * 0.55, 0.5, 0.18, false, Y0);
    f.tree(-hu * 0.72, -hv * 0.72, 0.5, 0.24, false, Y0);
    if (!c.boarded) {
      flowerPatch(f, -hu * 0.55, hv * 0.62, 0.04, MARIGOLD, LEAF);
      flowerPatch(f, -hu * 0.2, hv * 0.74, 0.035, ROSE, LEAF);
    }
    f.box(s, -hu * 0.5, Y0, hv * 0.3, 0.09, 0.028, 0.034, wood);
    f.box(s, -hu * 0.5, Y0 + 0.028, hv * 0.3 - 0.012, 0.09, 0.02, 0.008, wood);
    for (let i = 0; i < 3; i++) f.rbox(s, hu * 0.55, hv * 0.1 + i * 0.07, hu * 0.55 + 0.1, hv * 0.1 + i * 0.07 + 0.05, Y0, 0.02, k('#7a5838'), { top: k('#6fae4a') });
  });
  bigTrees(c);
}

/** 31. Earthship: bermed earth walls, adobe curves, tilted greenhouse glass, turf roof with vent hats, cistern and wind turbine. */
function buildEarthship(lot: Lot): void {
  const c = mk(lot, 30, 3473);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#b5a574'), 0);
  const earth = k('#7a5b3a'), turf = k('#6f9a48'), adobe = k('#c79a6b'), gl = k('#6a8f9a');
  const u0 = -m * 0.62, u1 = m * 0.62, v0 = vs - m * 0.55, v1 = vs + m * 0.12;
  // berm: stepped earth mounds wrapping three sides
  f.rbox(s, u0 - 0.04, v0 - 0.03, u1 + 0.04, v0 + 0.14, Y0, 0.17, earth, { top: turf });
  f.rbox(s, u0 - 0.04, v0 + 0.14, u0 + 0.1, v1 - 0.02, Y0, 0.12, earth, { top: turf });
  f.rbox(s, u1 - 0.1, v0 + 0.14, u1 + 0.04, v1 - 0.02, Y0, 0.12, earth, { top: turf });
  // living space: adobe back wall, sloping glass, turf roof sloping down to the front
  f.rbox(s, u0 + 0.1, v0 + 0.14, u1 - 0.1, v1, Y0, 0.07, adobe);
  const yR = Y0 + 0.17, yE = Y0 + 0.12;
  f.quad(s, [u0 + 0.1, yE, v1 - 0.0], [u0 + 0.1, yR, v0 + 0.14], [u1 - 0.1, yR, v0 + 0.14], [u1 - 0.1, yE, v1 - 0.0], turf);
  // tilted glazing: four panes from the roof edge down and out to the sill
  const n = 8, gw = (u1 - u0 - 0.2) / n;
  const on = c.lit > 0 && !c.boarded;
  const gy0 = Y0 + 0.07, gv0 = v1 + 0.1;
  for (let i = 0; i < n; i++) {
    const a = u0 + 0.1 + i * gw, b = a + gw - 0.008;
    for (let j = 0; j < 2; j++) {
      const s0 = 0.04 + j * 0.48, s1 = s0 + 0.44;
      const ya = gy0 + (yE - gy0) * s0, yb2 = gy0 + (yE - gy0) * s1, va = gv0 - (gv0 - v1) * s0, vb = gv0 - (gv0 - v1) * s1;
      f.quad(f.b.g, [a, ya, va], [b, ya, va], [b, yb2, vb], [a, yb2, vb], dayGlassTint(gl, WARM_LIT, on, 0.15), on ? 0.26 + 0.05 * ((i + j) % 3) : 0);
    }
    f.rbox(f.b.m, a - 0.003, v1 + 0.098, a + 0.003, v1 + 0.104, Y0 + 0.068, 0.006, k('#4a5058'));
  }
  f.rbox(s, u0 + 0.1, v1 + 0.1, u1 - 0.1, v1 + 0.116, Y0, 0.07, adobe, { top: k('#d8b080') });
  lantern(c, u1 - 0.14, v1 + 0.13, Y0 + 0.08);
  // vent hats, cistern, wind turbine, planter
  for (const pu of [-0.15, 0.15]) f.cyl(s, pu, yR - 0.004, v0 + 0.2, 0.014, 0.03, k('#8a8f96'), 6, 0.01);
  f.cyl(s, u1 - 0.05, Y0 + 0.012, v0 + 0.1, 0.045, 0.14, k('#9aa0a6'), 10, 0.045);
  f.cyl(f.b.m, u0 + 0.0, Y0 + 0.17, v0 + 0.06, 0.005, 0.2, k('#d8d4c8'), 5, 0.004);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.6;
    emitStrut(f, f.b.m, [u0, Y0 + 0.37, v0 + 0.06], [u0 + Math.cos(a) * 0.07, Y0 + 0.37 + Math.sin(a) * 0.07, v0 + 0.06], 0.004, k('#e8e4d8'));
  }
  groundPath(f, 0, v1 + 0.13, 0, hv - 0.04, 0.07, k('#cdb98f'));
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.cyl(s, u0 + 0.16 + i * 0.12, Y0 + 0.07, v1 + 0.04, 0.012, 0.03, k('#4f9a3a'), 5, 0.004);
    for (let i = 0; i < 4; i++) f.cyl(s, -hu * 0.7 + i * 0.05, Y0, hv * 0.75, 0.01, 0.05 + (i % 2) * 0.03, k('#5f9a4a'), 5, 0.003);
  });
  bigTrees(c);
}

/** 32. Tiny-house cluster: three tiny houses on wheels around a shared fire pit with festoon lamps, decks and raised beds. */
function buildTinyCluster(lot: Lot): void {
  const c = mk(lot, 31, 3477);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#7aa850'), 0);
  f.rbox(s, -m * 0.7, vs - m * 0.5, m * 0.7, vs + m * 0.55, Y0, 0.004, k('#b9b3a4'));
  const tiny = (u: number, v: number, along: boolean, wall: RGB, roof: RGB, shed: boolean): void => {
    const L = 0.2, W = 0.1, H = 0.1, yb = Y0 + 0.02;
    const su = along ? L : W, sv = along ? W : L;
    f.rbox(s, u - su / 2, v - sv / 2, u + su / 2, v + sv / 2, yb, H, wall, { top: roof });
    if (shed) {
      f.quad(s, [u - su / 2 - 0.01, yb + H + 0.022, v - sv / 2 - 0.01], [u - su / 2 - 0.01, yb + H, v + sv / 2 + 0.01], [u + su / 2 + 0.01, yb + H, v + sv / 2 + 0.01], [u + su / 2 + 0.01, yb + H + 0.022, v - sv / 2 - 0.01], roof);
    } else {
      pitchedRoof(f, u - su / 2, v - sv / 2, u + su / 2, v + sv / 2, yb + H + 0.003, 0.045, roof, { kind: 'gable', ridgeU: along, overhang: 0.012, trim: k('#e8e4d8'), gableWall: wall });
    }
    for (const [dx, dz] of [[-0.35, 0], [0.35, 0]]) f.hcylV(f.b.s, v - 0.02 + (along ? 0 : dz * L), v + 0.02 + (along ? 0 : dz * L), u + (along ? dx * L : 0), Y0 + 0.012, 0.012, k('#3e454d'), 6, true);
    // window and door on the side that faces the fire pit
    const nz = v > vs ? -1 : 1;
    const fv = v + nz * (sv / 2);
    const wOn = c.lit > 0 && !c.boarded;
    f.face(f.b.g, u - 0.04, fv, 0, nz, -0.03, 0.03, yb + 0.04, yb + 0.08, dayGlassTint(WINDAY, WARM_LIT, wOn, 0.15), wOn ? 0.55 : 0, 0.0045);
    f.rbox(s, u + 0.04 - 0.014, nz > 0 ? fv + 0.005 : fv - 0.013, u + 0.04 + 0.014, nz > 0 ? fv + 0.013 : fv - 0.005, yb, 0.07, k('#444b54'));
    f.rbox(s, u + 0.02, nz > 0 ? fv : fv - 0.05, u + 0.07, nz > 0 ? fv + 0.05 : fv, Y0, 0.02, k('#a98a62'));
  };
  tiny(-m * 0.34, vs - m * 0.34, true, k('#e2b23a'), k('#4a5058'), true);
  tiny(m * 0.34, vs - m * 0.3, true, k('#8fb59a'), k('#6a7078'), false);
  tiny(0.0, vs + m * 0.4, true, k('#4a4f58'), k('#8a8f96'), true);
  // fire pit with a steady glow, festoon posts, picnic table
  const px = 0, pz = vs + m * 0.02;
  f.cyl(s, px, Y0 + 0.004, pz, 0.04, 0.016, k('#8a857a'), 8, 0.04, k('#4c3c30'));
  if (c.lit > 0 && !c.boarded) f.box(f.b.e, px, Y0 + 0.016, pz, 0.026, 0.02, 0.026, rgb('#ff9a40'), { e: 2.6 });
  else f.box(f.b.s, px, Y0 + 0.016, pz, 0.026, 0.012, 0.026, k('#4c3c30'));
  for (const [qu, qv] of [[-0.14, vs - 0.1], [0.16, vs - 0.06], [0.0, vs + 0.2]]) lampPost(f, qu, qv, Y0, 0.075, c.lit > 0 && !c.boarded);
  detail(f, () => {
    f.box(s, m * 0.3, Y0, vs + m * 0.2, 0.09, 0.03, 0.04, k('#a98a62'));
    for (let i = 0; i < 3; i++) f.rbox(s, -hu + 0.07, hv * 0.3 + i * 0.07, -hu + 0.2, hv * 0.3 + i * 0.07 + 0.05, Y0, 0.02, k('#7a5838'), { top: k('#6fae4a') });
    f.tree(hu * 0.75, hv * 0.65, 0.45, 0.17, false, Y0);
  });
  bigTrees(c);
}

/** 33. Barndominium: tall metal barn gable with a glazed gable end, rolling barn door, lean-to porches, cedar and charcoal siding. */
function buildBarndominium(lot: Lot): void {
  const c = mk(lot, 32, 3479);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#8aae58'), 0);
  const char = k('#5b636c'), cedar = k('#b2804f'), roof = k('#c2c8cc'), gl = k('#4c6a80'), dark = k('#3c424a'), eave = k('#e6e2d8');
  const u0 = -m * 0.32, u1 = m * 0.32, v0 = vs - m * 0.55, v1 = vs + m * 0.3, wh = 0.15;
  f.rbox(s, u0, v0, u1, v1, Y0, wh, char, { top: roof });
  for (let i = 1; i < 12; i++) f.rbox(s, u0 + ((u1 - u0) * i) / 12 - 0.0015, v1, u0 + ((u1 - u0) * i) / 12 + 0.0015, v1 + 0.005, Y0, wh, shade(char, 0.85));
  const top = pitchedRoof(f, u0, v0, u1, v1, Y0 + wh + 0.004, 0.14, roof, { kind: 'gable', ridgeU: false, overhang: 0.024, trim: eave, gableWall: char });
  void top;
  // glazed gable end and a rolling barn door on a rail
  const gy = Y0 + wh + 0.008;
  glass(c, 0, v1, 0, 1, -0.07, 0.07, gy + 0.01, gy + 0.075, gl);
  f.rbox(s, -0.12, v1 + 0.008, 0.01, v1 + 0.016, Y0 + 0.002, 0.098, cedar);
  f.rbox(s, -0.16, v1 + 0.016, 0.1, v1 + 0.022, Y0 + 0.102, 0.01, dark);
  glass(c, m * 0.2, v1, 0, 1, m * 0.2 - 0.04, m * 0.2 + 0.04, Y0 + 0.03, Y0 + 0.1, gl);
  lantern(c, 0.04, v1 + 0.03, Y0 + 0.1);
  // lean-to porches (right) and a lean-to shed (left)
  const pw = Math.min(0.16, hu - 0.05 - u1);
  if (pw > 0.06) {
    f.rbox(s, u1, v0 + 0.14, u1 + pw, v1 - 0.02, Y0, 0.012, k('#a98a62'));
    f.quad(s, [u1, Y0 + 0.13, v0 + 0.14], [u1, Y0 + 0.13, v1 - 0.02], [u1 + pw, Y0 + 0.1, v1 - 0.02], [u1 + pw, Y0 + 0.1, v0 + 0.14], roof);
    for (let i = 0; i < 3; i++) f.box(s, u1 + pw - 0.012, Y0 + 0.012, v0 + 0.16 + ((v1 - v0 - 0.2) * i) / 2, 0.014, 0.088, 0.014, cedar);
  }
  f.rbox(s, -hu * 0.72, v1 - 0.1, u0 - 0.01, v1 + 0.12, Y0, 0.07, cedar, { top: roof });
  // gravel apron, truck and water tank
  groundRect(f, -hu + 0.06, v1 + 0.03, hu - 0.06, hv - 0.04, k('#bdb7a8'), 1);
  car(f, hu * 0.45, hv * 0.62, true, rgb('#b8382f'), Y0);
  f.cyl(f.b.m, -hu * 0.62, Y0, v0 + 0.1, 0.035, 0.1, k('#9aa0a6'), 8, 0.035);
  detail(f, () => {
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.03, k('#8a6a44'), 0.2, Y0);
    f.tree(hu * 0.7, -hv * 0.6, 0.55, 0.22, false, Y0);
  });
  bigTrees(c);
}

/** 34. 3D-printed dome house: layered extruded concrete rings forming two joined domes, porthole windows, glowing oculus. */
function buildPrintedDome(lot: Lot): void {
  const c = mk(lot, 33, 3481);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#c4b48a'), 0);
  const clay = k('#d9cfc0'), gl = k('#5f8fa0');
  const dome = (u: number, v: number, R: number, H: number, layers: number): number => {
    const lh = H / layers;
    for (let i = 0; i < layers; i++) {
      const t = (i + 0.5) / layers, r = R * Math.sqrt(Math.max(0.05, 1 - t * t));
      f.cyl(s, u, Y0 + i * lh, v, r, lh, shade(clay, i % 2 ? 0.93 : 1), 16, r, shade(clay, 0.88));
    }
    return Y0 + H;
  };
  const R1 = m * 0.46, cz = vs - m * 0.12;
  const top = dome(0, cz, R1, 0.27, 14);
  // oculus glass drum on top
  const on = c.lit > 0 && !c.boarded;
  f.cyl(f.b.g, 0, top - 0.004, cz, R1 * 0.2, 0.016, dayGlassTint(gl, WARM_LIT, on, 0.15), 10, R1 * 0.2, dayGlassTint(gl, WARM_LIT, on, 0.15), on ? 0.6 : 0);
  // small second dome and a connecting vestibule
  const R2 = m * 0.26, ux = m * 0.62, uz = cz + m * 0.12;
  dome(ux, uz, R2, 0.16, 9);
  f.rbox(s, R1 * 0.6, cz + 0.02, ux - R2 * 0.6, uz + 0.04, Y0, 0.055, shade(clay, 0.96), { top: shade(clay, 0.9) });
  // entrance vestibule on the front of the main dome
  const vz = cz + R1 * 0.88;
  f.rbox(s, -0.04, vz - 0.02, 0.04, vz + 0.045, Y0, 0.075, shade(clay, 0.97), { top: shade(clay, 0.9) });
  door(c, 0, vz + 0.045 - 0.0 - 0.005 + 0.0, Y0, 0.036, 0.058, k('#444b54'));
  lantern(c, 0.05, vz + 0.06, Y0 + 0.06);
  // portholes on the dome flanks
  for (const [a, y] of [[0.5, 0.1], [-0.5, 0.1], [0.9, 0.17], [-0.9, 0.17]]) {
    const rr = R1 * Math.sqrt(Math.max(0.05, 1 - ((y / 0.27) * (y / 0.27)))) + 0.002;
    wnd(c, Math.sin(a) * rr, Y0 + y, cz + Math.cos(a) * rr, 0.022, 0.022, 0.012);
  }
  wnd(c, ux, Y0 + 0.07, uz + R2 * 0.9, 0.02, 0.02, 0.012);
  groundPath(f, 0, vz + 0.06, 0, hv - 0.04, 0.06, k('#d6c9a4'));
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.cyl(s, -hu * 0.7 + i * 0.07, Y0, hv * 0.62 + (i % 2) * 0.05, 0.012, 0.05 + (i % 3) * 0.025, k('#6f9a60'), 5, 0.006);
    f.box(s, hu * 0.7, Y0, hv * 0.5, 0.05, 0.036, 0.04, k('#5f6870'));
    f.box(f.b.g, hu * 0.7, Y0 + 0.036, hv * 0.5, 0.05, 0.004, 0.04, k('#355996'));
  });
  bigTrees(c);
}

/** 35. Modern farmhouse: white board-and-batten gable with black standing-seam roof and dormers, wrap porch, garage wing with solar sawtooth roof. */
function buildModernFarmhouse(lot: Lot): void {
  const c = mk(lot, 34, 3491);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, k('#78a850'), 0);
  const white = k('#f4f2ec'), black = k('#4c545d'), blk2 = k('#3c424a'), wood = k('#a98a62'), pvc = k('#355996');
  const u0 = -m * 0.62, u1 = m * 0.1, v0 = vs - m * 0.48, v1 = vs + m * 0.12, wh = 0.2;
  f.rbox(s, u0, v0, u1, v1, Y0, wh, white, { top: black });
  for (let i = 1; i < 12; i++) f.rbox(s, u0 + ((u1 - u0) * i) / 12 - 0.0015, v1, u0 + ((u1 - u0) * i) / 12 + 0.0015, v1 + 0.005, Y0, wh, shade(white, 0.9));
  pitchedRoof(f, u0, v0, u1, v1, Y0 + wh + 0.004, 0.13, black, { kind: 'gable', ridgeU: true, overhang: 0.03, trim: white, gableWall: white, dormers: 2, lit: c.lit, seed: c.seed });
  for (const cu of [u0 + 0.12, (u0 + u1) / 2 + 0.06]) {
    pane(c, cu, v1, 0, 1, cu - 0.03, cu + 0.03, Y0 + 0.04, Y0 + 0.12, blk2);
    pane(c, cu, v1, 0, 1, cu - 0.03, cu + 0.03, Y0 + 0.12 + 0.04, Y0 + 0.12 + 0.09, blk2);
  }
  door(c, u1 - 0.07, v1, Y0, 0.05, 0.075, blk2);
  lantern(c, u1 - 0.03, v1 + 0.016, Y0 + 0.08);
  f.box(s, u0 + 0.05, Y0 + wh - 0.02, v0 + 0.1, 0.04, 0.2, 0.04, k('#7a7f86'), { top: blk2 });
  chimneyStack(f, u0 + 0.05, v0 + 0.1, Y0 + wh + 0.16, 0.04, k('#7a7f86'), 0.036, false);
  // porch across the front
  const pv = v1 + m * 0.16;
  f.rbox(s, u0 + 0.03, v1 + 0.006, u1 - 0.0, pv, Y0, 0.014, wood);
  posts(f, u0 + 0.05, u1 - 0.014, pv - 0.012, Y0 + 0.014, 0.1, 4, blk2, 0.012);
  leanTo(f, u0 + 0.03, u1, v1 + 0.008, Y0 + 0.125, pv, Y0 + 0.118, black);
  // garage wing with sawtooth solar roof
  const gu0 = u1 + 0.03, gu1 = Math.min(hu - 0.04, m * 0.66), gv0 = vs - m * 0.3, gv1 = vs + m * 0.1, gwh = 0.09;
  if (gu1 - gu0 > 0.1) {
    f.rbox(s, gu0, gv0, gu1, gv1, Y0, gwh, white, { top: black });
    f.rbox(s, gu0 + 0.02, gv1 + 0.0, gu1 - 0.02, gv1 + 0.006, Y0, 0.07, blk2);
    const teeth_n = 3, tw = (gv1 - gv0) / teeth_n;
    for (let i = 0; i < teeth_n; i++) {
      const z0 = gv0 + i * tw, z1 = z0 + tw;
      f.quad(s, [gu0, Y0 + gwh, z1], [gu1, Y0 + gwh, z1], [gu1, Y0 + gwh + 0.05, z0 + tw * 0.08], [gu0, Y0 + gwh + 0.05, z0 + tw * 0.08], pvc);
      f.quad(s, [gu1, Y0 + gwh, z0], [gu0, Y0 + gwh, z0], [gu0, Y0 + gwh + 0.05, z0 + tw * 0.08], [gu1, Y0 + gwh + 0.05, z0 + tw * 0.08], white);
    }
    f.tri(s, [gu1, Y0 + gwh, gv0], [gu1, Y0 + gwh, gv1], [gu1, Y0 + gwh + 0.05, gv0 + 0.01], white);
  }
  groundPath(f, u1 - 0.07, pv + 0.01, 0.0, hv - 0.03, 0.06, k('#cfc7b4'));
  detail(f, () => {
    fence(f, -hu + 0.04, pv + 0.07, hu - 0.04, hv - 0.04, 0.034, white, 0.12, Y0);
    f.tree(-hu * 0.75, -hv * 0.2, 0.6, 0.27, false, Y0);
    if (!c.boarded) for (const [pu, col] of [[-0.3, LAVENDER], [0.1, DAISY]] as const) flowerPatch(f, pu, pv + 0.04, 0.035, col, LEAF);
  });
  bigTrees(c);
}

// ============================================================================
// CATALOG
// ============================================================================

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  ndebele_painted_homestead: 'urn wood coop',
  kerala_nalukettu_courtyard: 'well urn veg',
  russian_izba_carved: 'wood veg bench barrel',
  hebridean_blackhouse: 'fish barrel wood cart',
  zakopane_highland_house: 'wood bench hay birdbath',
  toraja_tongkonan: 'urn coop wood veg',
  malay_kampung_stilt_house: 'urn wash coop fish',
  stone_town_carved_door_house: 'urn bench pots bike',
  basque_baserri_farmhouse: 'hay veg wood cart coop barrel',
  apulian_trulli_cluster: 'urn veg bench well pots',
  mongolian_ger_compound: 'cart barrel wood pallets',
  gassho_thatch_farmhouse: 'wood veg well barrel',
  american_foursquare: 'bench mail veg swing bins flowers',
  shotgun_house: 'bench wash mail pots bins doghouse veg',
  dogtrot_log_cabin: 'wood firewood well coop',
  creole_raised_cottage: 'bench pots veg wash',
  second_empire_mansard_house: 'urn bench birdbath flowers lamp',
  carpenter_gothic_cottage: 'birdbath bench flowers mail veg',
  greek_revival_temple_house: 'urn topiary bench birdbath flowers',
  italianate_cupola_house: 'birdbath topiary bench flowers lamp',
  octagon_house: 'bench veg swing flowers',
  pennsylvania_stone_farmhouse: 'well wood coop veg hay',
  normandy_tower_cottage: 'well veg flowers bench barrel',
  falu_red_stuga: 'wood bench flowers veg butt mail',
  ranch_rambler_carport: 'bbq swing mail bins bike picnic',
  post_beam_atrium_house: 'picnic bbq planter bike rocks',
  usonian_brick_house: 'planter rocks bench mail bins bbq',
  brutalist_concrete_house: 'rocks planter bike bench bins',
  passive_house_cube: 'veg bike butt bins planter',
  container_home_stack: 'bbq bike planter picnic bins',
  earthship_berm_house: 'veg butt coop wood rocks',
  tiny_house_cluster: 'bike wash veg barrel',
  barndominium_metal_barn: 'hay pallets wood doghouse bbq mail',
  printed_dome_house: 'planter bike bench veg rocks',
  modern_farmhouse_sawtooth_solar: 'veg swing picnic mail bins',
};

export const RES_HOUSES_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  // Age I (12)
  { id: 'ndebele_painted_homestead', label: 'Ndebele Painted-Wall Homestead', style: 'Southern African Vernacular', fn: buildNdebele, structures: ['house'], minEra: 1 },
  { id: 'kerala_nalukettu_courtyard', label: 'Kerala Nalukettu Courtyard House', style: 'Malabar Courtyard House', fn: buildNalukettu, structures: ['house'], minEra: 1 },
  { id: 'russian_izba_carved', label: 'Russian Izba with Carved Trim', style: 'Russian Log Vernacular', fn: buildIzba, structures: ['house'], minEra: 1 },
  { id: 'hebridean_blackhouse', label: 'Hebridean Drystone Blackhouse', style: 'Scottish Island Vernacular', fn: buildBlackhouse, structures: ['house'], minEra: 1 },
  { id: 'zakopane_highland_house', label: 'Zakopane Sunburst Timber House', style: 'Tatra Highland Timber', fn: buildZakopane, structures: ['house'], minEra: 1 },
  { id: 'toraja_tongkonan', label: 'Toraja Boat-Roof Tongkonan', style: 'Sulawesi Vernacular', fn: buildTongkonan, structures: ['house'], minEra: 1 },
  { id: 'malay_kampung_stilt_house', label: 'Malay Kampung Stilt House', style: 'Malay Timber Vernacular', fn: buildKampung, structures: ['house'], minEra: 1 },
  { id: 'stone_town_carved_door_house', label: 'Stone Town Carved-Door House', style: 'Swahili Coast', fn: buildSwahili, structures: ['house'], minEra: 1 },
  { id: 'basque_baserri_farmhouse', label: 'Basque Baserri Farmhouse', style: 'Basque Vernacular', fn: buildBaserri, structures: ['house'], minEra: 1 },
  { id: 'apulian_trulli_cluster', label: 'Apulian Trulli Cluster', style: 'Southern Italian Drystone', fn: buildTrulli, structures: ['house'], minEra: 1 },
  { id: 'mongolian_ger_compound', label: 'Mongolian Ger Compound', style: 'Steppe Nomadic', fn: buildGer, structures: ['house'], minEra: 1 },
  { id: 'gassho_thatch_farmhouse', label: 'Gassho Steep-Thatch Farmhouse', style: 'Japanese Alpine Farmhouse', fn: buildGassho, structures: ['house'], minEra: 1 },
  // Age II (12)
  { id: 'american_foursquare', label: 'American Foursquare House', style: 'Early 20th-Century American', fn: buildFoursquare, structures: ['house'], minEra: 3 },
  { id: 'shotgun_house', label: 'Bracketed Shotgun House', style: 'Southern Vernacular', fn: buildShotgun, structures: ['house'], minEra: 2 },
  { id: 'dogtrot_log_cabin', label: 'Dogtrot Log Cabin', style: 'Frontier Log Vernacular', fn: buildDogtrot, structures: ['house'], minEra: 2 },
  { id: 'creole_raised_cottage', label: 'Creole Gallery Cottage', style: 'Louisiana Creole', fn: buildCreole, structures: ['house'], minEra: 2 },
  { id: 'second_empire_mansard_house', label: 'Second Empire Mansard House', style: 'Second Empire Victorian', fn: buildSecondEmpire, structures: ['house'], minEra: 3 },
  { id: 'carpenter_gothic_cottage', label: 'Carpenter Gothic Cottage', style: 'Gothic Revival', fn: buildCarpenterGothic, structures: ['house'], minEra: 2 },
  { id: 'greek_revival_temple_house', label: 'Greek Revival Temple-Front House', style: 'Greek Revival', fn: buildGreekRevival, structures: ['house'], minEra: 2 },
  { id: 'italianate_cupola_house', label: 'Italianate Cupola House', style: 'Italianate', fn: buildItalianate, structures: ['house'], minEra: 3 },
  { id: 'octagon_house', label: 'Octagon House with Belvedere', style: 'Octagon Mode', fn: buildOctagon, structures: ['house'], minEra: 3 },
  { id: 'pennsylvania_stone_farmhouse', label: 'Pennsylvania Fieldstone Farmhouse', style: 'Mid-Atlantic Stone Farm', fn: buildPaFarmhouse, structures: ['house'], minEra: 2 },
  { id: 'normandy_tower_cottage', label: 'Normandy Round-Tower Cottage', style: 'Norman Revival', fn: buildNormandy, structures: ['house'], minEra: 3 },
  { id: 'falu_red_stuga', label: 'Falu-Red Swedish Stuga', style: 'Swedish Country', fn: buildStuga, structures: ['house'], minEra: 2 },
  // Age III (11)
  { id: 'ranch_rambler_carport', label: 'Ranch Rambler with Carport', style: 'Postwar Ranch', fn: buildRanch, structures: ['house'], minEra: 4 },
  { id: 'post_beam_atrium_house', label: 'Post-and-Beam Atrium House', style: 'California Modern Tract', fn: buildEichler, structures: ['house'], minEra: 4 },
  { id: 'usonian_brick_house', label: 'Usonian Cantilever House', style: 'Usonian', fn: buildUsonian, structures: ['house'], minEra: 4 },
  { id: 'brutalist_concrete_house', label: 'Board-Formed Concrete House', style: 'Brutalist Residential', fn: buildBrutalistHouse, structures: ['house'], minEra: 4 },
  { id: 'passive_house_cube', label: 'Passive-House Timber Cube', style: 'Passive House', fn: buildPassiveCube, structures: ['house'], minEra: 5 },
  { id: 'container_home_stack', label: 'Shipping-Container Home', style: 'Upcycled Modular', fn: buildContainerHome, structures: ['house'], minEra: 5 },
  { id: 'earthship_berm_house', label: 'Earthship Bermed Greenhouse Home', style: 'Off-Grid Earthship', fn: buildEarthship, structures: ['house'], minEra: 4 },
  { id: 'tiny_house_cluster', label: 'Tiny-House Fire-Pit Cluster', style: 'Tiny-House Village', fn: buildTinyCluster, structures: ['house'], minEra: 5 },
  { id: 'barndominium_metal_barn', label: 'Metal Barndominium', style: 'Rural Contemporary', fn: buildBarndominium, structures: ['house'], minEra: 4 },
  { id: 'printed_dome_house', label: '3D-Printed Layered Dome House', style: 'Additive Manufacturing', fn: buildPrintedDome, structures: ['house'], minEra: 5 },
  { id: 'modern_farmhouse_sawtooth_solar', label: 'Modern Farmhouse with Solar Sawtooth', style: 'Modern Farmhouse', fn: buildModernFarmhouse, structures: ['house'], minEra: 5 },
], YARDS);
