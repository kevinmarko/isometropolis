/**
 * 40 townhouses ('townhouse'), second catalog wave. Registered via this file's RES_TOWNHOUSES2_CATALOG array.
 *
 * Terraces, rowhouses and merchant houses from cities the first wave did not cover, plus Age III infill.
 * 10 Age I (minEra 1), 16 Age II (minEra 2-3), 14 Age III (minEra 4-5). Reserved random salt band: 5100-5199.
 *
 * Invariants kept by every builder: merged vertex-colour batches only, everything inside the lot, no emissive on
 * boarded / unpowered lots (`c.lit` is 0 there), residential window glow in 0.23-0.88 and steady lanterns at 2.85,
 * fine props inside `detail()`, no shared face planes.
 */
import { rgb, shade, type GeoBatch, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  balconyRow,
  bayStack,
  detail,
  farOnly,
  hash01,
  lampPost,
  pad,
  rowYs,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import { archFace } from '../heroKit.ts';
import { groundRect, shrub } from '../homeVariants.ts';
import { WARM_LIT, dayGlassTint } from '../world/shared.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, winTrim } from './resTrim.ts';

type Fr = Lot['f'];
type Pt = [number, number];

const Y0 = 0.008;
const BAND = 5100;
const LANTERN = rgb('#ffd480');
const WOOD = rgb('#7a5a3e');
const GLASS_DAY = rgb('#4a5a6a');
const LEAF = rgb('#5a9440');
const LEAF_DARK = rgb('#3f7c35');
const IRON = rgb('#4a4f55');

/* ------------------------------------------------------------------------------------------ */
/* Shared machinery (small helpers, not a shared building)                                      */
/* ------------------------------------------------------------------------------------------ */

interface C {
  lot: Lot;
  f: Fr;
  hu: number;
  hv: number;
  boarded: boolean;
  /** Night-light probability, 0 on boarded / unpowered lots (nothing emissive is ever emitted then). */
  lit: number;
  wc: (c: RGB) => RGB;
  /** Weathered colour from a hex string. */
  k: (hex: string) => RGB;
  seed: number;
  rr: (k: number) => number;
}

function mk(lot: Lot, idx: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * (607 + idx * 2) + lot.ty * 47 + idx * 11;
  const wc = (col: RGB): RGB => weatherCol(lot, col);
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc,
    k: (hex: string) => wc(rgb(hex)),
    seed,
    rr: (k: number) => hash01(seed + k * 19, k * 31 + 7, BAND + idx),
  };
}

function ground(c: C, col: RGB): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col), 0, Y0);
}

/** Front-facing flat quad on the wall plane v (outward +v), spanning u0..u1 and y0..y1. */
function fq(f: Fr, bat: GeoBatch, u0: number, u1: number, y0: number, y1: number, v: number, col: RGB, e = 0): void {
  f.face(bat, 0, v, 0, 1, u0, u1, y0, y1, col, e, 0);
}

/** Convex front-facing polygon on plane v. Points are [u, y], counter-clockwise seen from the street. */
function poly(f: Fr, bat: GeoBatch, v: number, pts: Pt[], col: RGB, e = 0): void {
  for (let i = 1; i + 1 < pts.length; i++) {
    f.tri(bat, [pts[0][0], pts[0][1], v], [pts[i][0], pts[i][1], v], [pts[i + 1][0], pts[i + 1][1], v], col, e);
  }
}

/** Convex [u, y] profile extruded from v0 to v1 (counter-clockwise from the street). */
function extrudeV(f: Fr, pts: Pt[], v0: number, v1: number, face: RGB, edge: RGB, back = true): void {
  const s = f.b.s;
  poly(f, s, v1, pts, face);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const up = q[0] < p[0];
    f.quad(s, [p[0], p[1], v1], [p[0], p[1], v0], [q[0], q[1], v0], [q[0], q[1], v1], shade(edge, up ? 1.04 : 0.9));
  }
  if (back) {
    for (let i = 1; i + 1 < pts.length; i++) {
      f.tri(s, [pts[0][0], pts[0][1], v0], [pts[i + 1][0], pts[i + 1][1], v0], [pts[i][0], pts[i][1], v0], shade(face, 0.9));
    }
  }
}

/** Roof with its ridge along v (gable to the street). Overhang `ov` only reaches front and back. */
function gableV(f: Fr, a: number, b: number, v0: number, v1: number, y: number, h: number, col: RGB, gable: RGB, ov = 0, front = true): void {
  const s = f.b.s;
  const m = (a + b) / 2;
  f.quad(s, [a, y, v0 - ov], [a, y, v1 + ov], [m, y + h, v1 + ov], [m, y + h, v0 - ov], shade(col, 0.9));
  f.quad(s, [b, y, v1 + ov], [b, y, v0 - ov], [m, y + h, v0 - ov], [m, y + h, v1 + ov], col);
  if (front) f.tri(s, [a, y, v1 + ov], [b, y, v1 + ov], [m, y + h, v1 + ov], gable);
  f.tri(s, [b, y, v0 - ov], [a, y, v0 - ov], [m, y + h, v0 - ov], shade(gable, 0.9));
}

/** Roof with its ridge along u (eaves to the street). */
function gableU(f: Fr, a: number, b: number, v0: number, v1: number, y: number, h: number, col: RGB, ov = 0.02, end?: RGB): void {
  f.prismU(f.b.s, a, b, v0 - ov, v1 + ov, y, h, col, end);
}

/** Downward slope hanging off a wall plane (pent roof / awning): high edge on the wall, low edge out front. */
function pent(f: Fr, a: number, b: number, vWall: number, y: number, vOut: number, drop: number, col: RGB): void {
  f.quad(f.b.s, [a, y, vWall], [a, y - drop, vOut], [b, y - drop, vOut], [b, y, vWall], col);
}

/** Flat roof deck as two triangles (a pale flat quad would be re-tinted by the city roof grade). */
function deck(f: Fr, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  f.tri(f.b.s, [u0, y, v1], [u1, y, v1], [u1, y, v0], col);
  f.tri(f.b.s, [u0, y, v1], [u1, y, v0], [u0, y, v0], col);
}

/** Four-sided parapet whose pieces do not overlap each other. */
function parapetRing(f: Fr, a: number, b: number, v0: number, v1: number, y: number, h: number, col: RGB, top: RGB = col, th = 0.012): void {
  const s = f.b.s;
  f.rbox(s, a, v1 - th, b, v1, y, h, col, { top });
  f.rbox(s, a, v0, b, v0 + th, y, h, col, { top });
  f.rbox(s, a, v0 + th, a + th, v1 - th, y, h, col, { top });
  f.rbox(s, b - th, v0 + th, b, v1 - th, y, h, col, { top });
}

/** Masonry chimney, solid at every distance, with pots up close. */
function chimney(c: C, u: number, v: number, y: number, h: number, col: RGB, pots = 2, w = 0.036): void {
  const f = c.f;
  f.rbox(f.b.s, u - w / 2, v - w / 2, u + w / 2, v + w / 2, y, h, col, { top: shade(col, 0.75) });
  detail(f, () => {
    for (let k = 0; k < pots; k++) {
      const pu = u - w / 2 + ((k + 0.5) * w) / pots;
      f.cyl(f.b.s, pu, y + h, v, 0.0065, 0.018, c.k('#b86a4a'), 5);
    }
  });
}

/** Steady porch lantern (a dull box when the lot is dark). */
function lantern(c: C, u: number, v: number, y: number): void {
  if (c.lit > 0) c.f.box(c.f.b.e, u, y, v, 0.018, 0.02, 0.018, LANTERN, { e: 2.85 });
  else c.f.box(c.f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#6d737c'));
}

/** One pane of glass or lit window on the front plane v. */
function pane(c: C, u0: number, u1: number, y0: number, y1: number, v: number, k: number, day: RGB = GLASS_DAY): void {
  const on = c.lit > 0 && hash01(c.seed + k * 13, k + 4, BAND + 62) < Math.min(0.9, c.lit * 0.9);
  fq(c.f, c.f.b.g, u0, u1, y0, y1, v + 0.004, dayGlassTint(day, WARM_LIT, on, 0.15), on ? 0.42 + 0.3 * hash01(c.seed + k, 9, BAND + 63) : 0);
  winTrim(c.f, 0, v, 0, 1, u0, u1, y0, y1, 0.004);
}

/** Round-headed opening on the front plane. `glow` makes it a lit window now and then. */
function archAt(c: C, u: number, vFace: number, hw: number, y0: number, y1: number, col: RGB, glow = false, k = 0, off = 0.004): void {
  if (glow && c.lit > 0 && hash01(c.seed + k, 5, BAND + 60) < 0.75) {
    archFace(c.f, c.f.b.g, 0, vFace, 0, 1, u, hw, y0, y1, dayGlassTint(col, WARM_LIT, true, 0.15), 0.35 + 0.4 * hash01(c.seed + k, 6, BAND + 61), off);
  } else {
    archFace(c.f, c.f.b.s, 0, vFace, 0, 1, u, hw, y0, y1, col, 0, off);
  }
}

/** One house of the row. */
interface U {
  /** Index within its row, and number of houses in the row. */
  i: number;
  n: number;
  /** Row index: 0 is the street row, 1 the back row of a deep lot. */
  row: number;
  a: number;
  b: number;
  w: number;
  m: number;
  v0: number;
  v1: number;
  /** Y of the floor above the plinth. */
  y: number;
  fl: number;
  fh: number;
  /** Y of the wall top. */
  top: number;
  col: RGB;
  r: number;
  doorU: number;
  /** Free depth in front of the house (to the lot edge or the lane). */
  front: number;
}

interface WinSpec {
  h?: number;
  w?: number;
  bays?: (u: U) => number;
  col?: RGB;
  sill?: RGB;
  lintel?: RGB;
  mullion?: RGB;
  ground?: boolean;
  upper?: boolean;
  /** Windows on the exposed end walls (default true). */
  ends?: boolean;
}

interface DoorSpec {
  w: number;
  h: number;
  col: RGB;
  frame: RGB;
  pos?: (u: U) => number;
  steps?: number;
  stepCol?: RGB;
  lantern?: boolean;
  arched?: boolean;
}

interface RowSpec {
  ground: RGB;
  unitW: number;
  weights?: number[];
  /** Depth of a house (default 0.56). */
  depth?: number;
  /** Set back of the street row from the front lot edge (default 0.3). */
  setback?: number;
  padL?: number;
  padR?: number;
  gap?: number;
  floors: (i: number, n: number, r: number) => number;
  palette: RGB[];
  base?: number;
  baseCol?: RGB;
  fh?: number;
  topCol?: RGB;
  win?: WinSpec;
  door?: DoorSpec;
  /** Replaces the default plain wall + windows + door of one house. */
  body?: (c: C, u: U) => void;
  roof?: (c: C, u: U) => void;
  extra?: (c: C, u: U) => void;
}

function steps(c: C, du: number, half: number, vFront: number, rise: number, n: number, col: RGB): void {
  if (rise < 0.012 || n < 1) return;
  const d = 0.02;
  for (let k = 0; k < n; k++) {
    const h = (rise * (n - k)) / n;
    c.f.rbox(c.f.b.s, du - half, vFront + k * d, du + half, vFront + (k + 1) * d, Y0, h, c.wc(shade(col, 1 - k * 0.03)), { top: c.wc(shade(col, 1.08)) });
  }
}

function doorAt(c: C, u: U, d: DoorSpec, rise: number): void {
  const f = c.f, sb = f.b.s;
  const du = u.doorU, hw = d.w / 2;
  if (d.arched) {
    archAt(c, du, u.v1, hw + 0.009, u.y, u.y + d.h + 0.009, c.wc(d.frame), false, 0, 0.007);
    archAt(c, du, u.v1, hw, u.y, u.y + d.h, c.wc(d.col), false, 0, 0.01);
  } else {
    f.rbox(sb, du - hw - 0.008, u.v1, du + hw + 0.008, u.v1 + 0.008, u.y, d.h + 0.008, c.wc(d.frame));
    f.rbox(sb, du - hw, u.v1 + 0.009, du + hw, u.v1 + 0.016, u.y, d.h, c.wc(d.col));
    doorTrimAt(f, du, u.v1, 0, 1, u.y, d.w, d.h, c.wc(d.col), 0.016, { trim: c.wc(d.frame), hood: c.wc(shade(u.col, 0.6)) });
  }
  if (d.steps) steps(c, du, hw + 0.016, u.v1 + 0.018, rise, d.steps, d.stepCol ?? d.frame);
  if (d.lantern !== false) lantern(c, du + hw + 0.024, u.v1 + 0.016, u.y + d.h - 0.006);
}

/** Window rows on the front of one house (the ground floor flanks the door). */
function windowsOf(c: C, u: U, w: WinSpec, door?: DoorSpec): void {
  const wh = w.h ?? 0.052;
  const ys = rowYs(u.y, u.fl, u.fh, Math.max(0.01, (u.fh - wh) / 2));
  const o = (bays: number) => ({ bays, wFrac: w.w ?? 0.6, winH: wh, lit: c.lit, col: w.col, sill: w.sill, lintel: w.lintel, mullion: w.mullion });
  for (let k = 0; k < u.fl; k++) {
    if (k === 0 && w.ground === false) continue;
    if (k > 0 && w.upper === false) continue;
    const sd = c.seed + u.i * 31 + u.row * 97 + k * 7;
    if (k === 0 && door) {
      const hw = door.w / 2 + 0.018;
      for (const [ra, rb] of [[u.a, u.doorU - hw], [u.doorU + hw, u.b]]) {
        if (rb - ra > 0.07) windowRows(c.f, ra, u.v0, rb, u.v1, 0, [ys[0]], sd, o(Math.max(1, Math.round((rb - ra) / 0.12))));
      }
    } else {
      windowRows(c.f, u.a, u.v0, u.b, u.v1, 0, [ys[k]], sd, o(w.bays ? w.bays(u) : Math.max(1, Math.round(u.w / 0.11))));
    }
  }
}

/** Windows on the outer end walls of a row. */
function endWindows(c: C, u: U, w: WinSpec): void {
  const wh = w.h ?? 0.052;
  const ys = rowYs(u.y, u.fl, u.fh, Math.max(0.01, (u.fh - wh) / 2));
  const bays = Math.max(1, Math.round((u.v1 - u.v0) / 0.2));
  const o = { bays, wFrac: 0.3, winH: wh, lit: c.lit, col: w.col, sill: w.sill, lintel: w.lintel };
  if (u.i === 0) windowRows(c.f, u.a, u.v0, u.b, u.v1, 3, ys, c.seed + 401 + u.row, o);
  if (u.i === u.n - 1) windowRows(c.f, u.a, u.v0, u.b, u.v1, 1, ys, c.seed + 409 + u.row, o);
}

/**
 * Builds one terrace (two on deep lots, the second behind a rear lane): plinth, walls, windows, door, then the
 * design's own roof and extras.
 */
function row(c: C, s: RowSpec): U[] {
  const { f, hu, hv } = c;
  const sb = f.b.s;
  ground(c, s.ground);
  const L = -hu + 0.02 + (s.padL ?? 0.03);
  const R = hu - 0.02 - (s.padR ?? 0.03);
  const n = Math.max(1, Math.round((R - L) / s.unitW));
  const gap = s.gap ?? 0;
  const depth = s.depth ?? 0.56;
  const setback = s.setback ?? 0.3;
  const deep = hv > 0.8;
  const front1 = hv - setback;
  const rows: Array<[number, number, number]> = [[front1 - depth, front1, setback]];
  if (deep) {
    const back0 = -hv + 0.1;
    rows.push([back0, back0 + depth, front1 - depth - back0 - depth]);
  }
  const base = s.base ?? 0.03;
  const fh = s.fh ?? FLOOR_H;
  const pal = s.palette;
  const out: U[] = [];
  for (let q = rows.length - 1; q >= 0; q--) {
    const [v0, v1, front] = rows[q];
    const wOff = Math.floor(c.rr(2 + q) * (s.weights?.length ?? 1));
    const wts = Array.from({ length: n }, (_, i) => (s.weights ? s.weights[(i + wOff) % s.weights.length] : 1));
    const wsum = wts.reduce((p, x) => p + x, 0);
    const avail = R - L - gap * (n - 1);
    const off = Math.floor(c.rr(1) * pal.length) + q * 2;
    let x = L;
    for (let i = 0; i < n; i++) {
      const w = (avail * wts[i]) / wsum;
      const a = x, b = x + w;
      x = b + gap;
      const r = c.rr(10 + i + q * 8);
      const fl = s.floors(i, n, r);
      const col = c.wc(pal[(i + off) % pal.length]);
      const y = Y0 + base;
      const u: U = { i, n, row: q, a, b, w, m: (a + b) / 2, v0, v1, y, fl, fh, top: y + fl * fh, col, r, doorU: 0, front };
      u.doorU = a + w * (s.door?.pos ? s.door.pos(u) : i % 2 === 0 ? 0.3 : 0.7);
      if (base > 0.004) f.rbox(sb, a, v0, b, v1 + 0.006, Y0, base, c.wc(s.baseCol ?? shade(col, 0.78)), { top: c.wc(shade(s.baseCol ?? col, 0.9)) });
      if (s.body) s.body(c, u);
      else {
        f.rbox(sb, a, v0, b, v1, y, fl * fh, col, { top: c.wc(s.topCol ?? shade(col, 0.7)) });
        windowsOf(c, u, s.win ?? {}, s.door);
        if (s.win?.ends !== false) endWindows(c, u, s.win ?? {});
        if (s.door) doorAt(c, u, s.door, base);
      }
      if (s.roof) s.roof(c, u);
      if (s.extra) s.extra(c, u);
      out.push(u);
    }
  }
  return out;
}

/** Pairs of louvred shutters beside each window of floor k (panes sit at +0.004). */
function shutters(c: C, u: U, k: number, bays: number, wFrac: number, winH: number, col: RGB): void {
  const bw = u.w / bays;
  const hw = (bw * wFrac) / 2;
  const y0 = u.y + k * u.fh + Math.max(0.01, (u.fh - winH) / 2);
  for (let q = 0; q < bays; q++) {
    const cu = u.a + (q + 0.5) * bw;
    for (const sgn of [-1, 1]) {
      const e = cu + sgn * (hw + 0.01);
      fq(c.f, c.f.b.s, e - 0.008, e + 0.008, y0, y0 + winH, u.v1 + 0.005, col);
    }
  }
}

/** A dwarf palm or small street tree in a ring. */
function palm(c: C, u: number, v: number, h: number): void {
  const f = c.f;
  detail(f, () => {
    f.cyl(f.b.s, u, Y0, v, 0.007, h, c.k('#8a6a48'), 5, 0.005);
    const t = Y0 + h;
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const du = Math.cos(a) * 0.05, dv = Math.sin(a) * 0.05;
      f.tri(f.b.s, [u - dv * 0.25, t, v + du * 0.25], [u + du, t - 0.014, v + dv], [u, t + 0.018, v], c.k('#4f9a42'));
      f.tri(f.b.s, [u + du, t - 0.014, v + dv], [u + dv * 0.25, t, v - du * 0.25], [u, t + 0.018, v], c.k('#3f8a38'));
    }
  });
}

/** Washing strung between two points at height y. */
function laundry(c: C, u0: number, u1: number, v: number, y: number, k: number): void {
  const f = c.f;
  detail(f, () => {
    f.rbox(f.b.m, u0, v - 0.001, u1, v + 0.001, y, 0.002, IRON);
    const cols = ['#f2f0ea', '#d8605a', '#5a86c4', '#e8c45a'];
    const n = Math.max(2, Math.floor((u1 - u0) / 0.04));
    for (let q = 0; q < n; q++) {
      const x = u0 + ((q + 0.15) * (u1 - u0)) / n;
      const w = ((u1 - u0) / n) * 0.62;
      const h = 0.022 + 0.012 * hash01(c.seed + q, k, BAND + 64);
      fq(f, f.b.s, x, x + w, y - h, y, v + 0.0015, c.k(cols[(q + k) % cols.length]));
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AGE I                                                                                        */
/* ------------------------------------------------------------------------------------------ */

// Porto Ribeira: very narrow tiled and painted houses of unequal height over a granite quay arcade, iron balconies,
// washing, terracotta roofs with glazed stair lanterns. From general knowledge of the riverfront; no house is copied.
function buildPorto(lot: Lot): void {
  const c = mk(lot, 0);
  const { f } = c;
  const sb = f.b.s;
  const granite = c.k('#b7b2a6');
  row(c, {
    ground: rgb('#a9a498'), unitW: 0.23, weights: [1, 0.85, 1.2], depth: 0.5, base: 0,
    floors: (i, _n, r) => 3 + ((i + Math.floor(r * 3)) % 3),
    palette: [rgb('#3f74b8'), rgb('#e8b83c'), rgb('#c4503e'), rgb('#eceae0'), rgb('#4f9a72'), rgb('#d9825a')],
    fh: 0.09,
    body: (cc, u) => {
      const gh = 0.11;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, gh, granite);
      archAt(cc, u.m, u.v1, u.w * 0.34, u.y, u.y + 0.095, cc.k('#4a3a30'), u.i % 2 === 0, u.i);
      const y1 = u.y + gh;
      const hgt = (u.fl - 1) * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, hgt, u.col, { top: shade(u.col, 0.7) });
      windowRows(f, u.a, u.v0, u.b, u.v1, 0, rowYs(y1, u.fl - 1, u.fh, 0.018), cc.seed + u.i + u.row * 50, { bays: 2, wFrac: 0.5, winH: 0.056, lit: cc.lit, lintel: granite, sill: granite });
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(y1, u.fl - 1, u.fh, 0.022), cc.seed + 71, { bays: 2, wFrac: 0.28, winH: 0.046, lit: cc.lit });
      if (u.i % 2 === 0) {
        // glazed tile joints on the tiled fronts
        detail(f, () => {
          for (let q = 1; q < u.fl - 1; q++) fq(f, sb, u.a + 0.003, u.b - 0.003, y1 + q * u.fh - 0.004, y1 + q * u.fh + 0.002, u.v1 + 0.0075, cc.wc(rgb('#f2efe4')));
        });
      }
      balconyRow(f, u.a + 0.012, u.b - 0.012, u.v1, y1 + 0.006, 0.03, granite, IRON, true);
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.012, y1 + hgt - 0.012, 0.012, granite);
      const top = y1 + hgt;
      const tile = cc.k(u.i % 2 ? '#c05a3a' : '#a9492f');
      f.hip(sb, u.m, top, (u.v0 + u.v1) / 2, u.w, u.v1 - u.v0, 0.085, tile);
      // clarabóia: little glazed lantern over the stairwell
      f.rbox(sb, u.m - 0.028, u.v0 + 0.14, u.m + 0.028, u.v0 + 0.2, top + 0.01, 0.075, cc.k('#e8e4d8'));
      pane(cc, u.m - 0.022, u.m + 0.022, top + 0.055, top + 0.08, u.v0 + 0.2, u.i + 5);
      f.hip(sb, u.m, top + 0.085, u.v0 + 0.17, 0.066, 0.07, 0.024, tile);
    },
    extra: (cc, u) => {
      if (u.i % 2 === 1) laundry(cc, u.a + 0.012, u.b - 0.012, u.v1 + 0.04, u.y + 0.11 + u.fh * 1.1, u.i);
      if (u.row === 0) {
        detail(f, () => {
          f.cyl(sb, u.m, Y0, u.v1 + 0.11, 0.004, 0.045, IRON, 5);
          f.cyl(sb, u.m, Y0 + 0.045, u.v1 + 0.11, 0.04, 0.018, cc.k(u.i % 2 ? '#d8503c' : '#e8dcc0'), 8, 0);
        });
      }
    },
  });
}

// Krakow burgher houses (Main Square / Kanonicza): plastered three-storey fronts under a tall Renaissance "Polish
// attic" of blind arches and a crest of stone volutes and obelisks that hides the roof; carved stone portals.
function buildKrakow(lot: Lot): void {
  const c = mk(lot, 1);
  const { f } = c;
  const sb = f.b.s;
  const stone = c.k('#ded3b8');
  row(c, {
    ground: rgb('#b3a890'), unitW: 0.36, weights: [1, 1.15, 0.9], depth: 0.56,
    floors: () => 3,
    palette: [rgb('#e0b86a'), rgb('#c98a68'), rgb('#d8cfa8'), rgb('#a8b89a'), rgb('#d9a0a0')],
    base: 0.03, baseCol: rgb('#a39a86'), fh: 0.105,
    win: { h: 0.058, w: 0.44, bays: () => 2, lintel: stone, sill: stone },
    door: { w: 0.056, h: 0.074, col: rgb('#5a3c28'), frame: rgb('#e8dec4'), steps: 1, arched: true },
    roof: (cc, u) => {
      // recessed roof behind the attic wall
      deck(f, u.a, u.v0, u.b, u.v1 - 0.03, u.top + 0.004, cc.k('#6a5248'));
      gableV(f, u.a + 0.03, u.b - 0.03, u.v0 + 0.02, u.v1 - 0.06, u.top + 0.004, 0.05, cc.k('#8a4a3a'), stone);
      f.rbox(sb, u.a, u.v1 - 0.03, u.b, u.v1 + 0.012, u.top, 0.014, stone);
      const ay = u.top + 0.014, ah = 0.075;
      f.rbox(sb, u.a + 0.002, u.v1 - 0.022, u.b - 0.002, u.v1, ay, ah, u.col);
      const n = Math.max(4, Math.round(u.w / 0.07));
      for (let k = 0; k < n; k++) {
        const x = u.a + ((k + 0.5) * u.w) / n;
        archAt(cc, x, u.v1, (u.w / n) * 0.3, ay + 0.008, ay + ah - 0.012, cc.wc(shade(u.col, 0.55)));
      }
      f.rbox(sb, u.a, u.v1 - 0.028, u.b, u.v1 + 0.01, ay + ah, 0.012, stone);
      const cy = ay + ah + 0.012;
      // crest: alternating half-round shields and obelisks
      for (let k = 0; k <= n; k++) {
        const x = u.a + 0.012 + (k * (u.w - 0.024)) / n;
        f.cyl(sb, x, cy, u.v1 - 0.01, 0.007, 0.042, stone, 4, 0);
        if (k < n) {
          const xm = x + (u.w - 0.024) / (2 * n);
          const rw = (u.w - 0.024) / (2 * n) - 0.007;
          poly(f, sb, u.v1 - 0.004, [[xm - rw, cy], [xm + rw, cy], [xm + rw * 0.6, cy + 0.02], [xm, cy + 0.028], [xm - rw * 0.6, cy + 0.02]], stone);
        }
      }
      chimney(cc, u.a + 0.06, u.v0 + 0.08, u.top, 0.11, cc.k('#a86a50'));
    },
  });
}

// Sana'a tower houses: basalt ground floor, fired-brick storeys ringed with white gypsum relief, half-moon qamariya
// fanlights over every window and a glazed mafraj room on the roof; a palm garden in front.
function buildSanaa(lot: Lot): void {
  const c = mk(lot, 2);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f4efe2');
  const basalt = c.k('#6e665c');
  const glass = c.k('#7a5a48');
  row(c, {
    ground: rgb('#c4ad84'), unitW: 0.27, gap: 0.025, depth: 0.42, setback: 0.3, base: 0,
    floors: (i, _n, r) => 4 + ((i + Math.floor(r * 2)) % 2),
    palette: [rgb('#b0734c'), rgb('#a56a48'), rgb('#bb8058'), rgb('#9e6342')],
    fh: 0.09,
    body: (cc, u) => {
      const gh = 0.1;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, gh, basalt);
      archAt(cc, u.m, u.v1, 0.034, u.y, u.y + 0.085, white, false, 0, 0.004);
      archAt(cc, u.m, u.v1, 0.026, u.y, u.y + 0.075, cc.k('#5a3a26'), false, 0, 0.007);
      lantern(cc, u.m + 0.052, u.v1 + 0.01, u.y + 0.06);
      const y1 = u.y + gh;
      for (let k = 0; k < u.fl - 1; k++) {
        const yk = y1 + k * u.fh;
        f.rbox(sb, u.a, u.v0, u.b, u.v1, yk, u.fh, u.col, { top: white });
        fq(f, sb, u.a, u.b, yk, yk + 0.009, u.v1 + 0.0065, white);
        for (let q = 0; q < 2; q++) {
          const x = u.a + (q + 0.5) * (u.w / 2);
          const hw = u.w * 0.12;
          fq(f, sb, x - hw - 0.007, x + hw + 0.007, yk + 0.018, yk + 0.063, u.v1 + 0.0025, white);
          pane(cc, x - hw, x + hw, yk + 0.024, yk + 0.058, u.v1 + 0.0012, u.i * 20 + k * 2 + q + u.row * 7, glass);
          archAt(cc, x, u.v1, hw + 0.007, yk + 0.063, yk + 0.063 + hw + 0.007, white, false, 0, 0.0025);
          archAt(cc, x, u.v1, hw * 0.8, yk + 0.065, yk + 0.065 + hw * 0.8, cc.k('#c8793a'), true, u.i + k * 3 + q, 0.008);
        }
        if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [yk + 0.024], cc.seed + k, { bays: 2, wFrac: 0.3, winH: 0.038, lit: cc.lit, col: glass, lintel: white });
        // zig-zag brick frieze
        detail(f, () => {
          if (k % 2 === 1) {
            const n = 7;
            for (let q = 0; q < n; q++) {
              const x = u.a + (q * u.w) / n;
              poly(f, sb, u.v1 + 0.009, [[x + 0.002, yk + 0.009], [x + u.w / n - 0.002, yk + 0.009], [x + u.w / (2 * n), yk + 0.02]], white);
            }
          }
        });
      }
    },
    roof: (cc, u) => {
      const top = u.y + 0.1 + (u.fl - 1) * u.fh;
      parapetRing(f, u.a, u.b, u.v0, u.v1, top, 0.028, white);
      for (const [x, v] of [[u.a + 0.012, u.v1 - 0.012], [u.b - 0.012, u.v1 - 0.012], [u.a + 0.012, u.v0 + 0.012], [u.b - 0.012, u.v0 + 0.012]]) f.cyl(sb, x, top + 0.028, v, 0.012, 0.03, white, 4, 0);
      deck(f, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, u.v1 - 0.012, top + 0.006, cc.k('#cbb58c'));
      // the mafraj: a smaller top room with big arched windows
      const a = u.a + 0.035, b = u.b - 0.06, v0 = u.v0 + 0.05, v1 = u.v0 + 0.24;
      f.rbox(sb, a, v0, b, v1, top + 0.006, 0.09, u.col);
      for (let q = 0; q < 2; q++) archAt(cc, a + (q + 0.5) * ((b - a) / 2), v1, (b - a) * 0.16, top + 0.022, top + 0.078, glass, true, u.i + q + 40);
      f.rbox(sb, a - 0.006, v0 - 0.006, b + 0.006, v1 + 0.006, top + 0.096, 0.012, white);
    },
    extra: (cc, u) => {
      if (u.row === 0 && u.i % 2 === 0) palm(cc, u.a + 0.05, u.v1 + 0.17, 0.14);
    },
  });
}

// Procida, Marina Corricella: pastel fishermen's houses with deep boat-store arches, outside stairs climbing to the
// first floor, arched loggias and white barrel-vault roofs; boats drawn up on the quay.
function buildProcida(lot: Lot): void {
  const c = mk(lot, 3);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f1ebdd');
  row(c, {
    ground: rgb('#a8a294'), unitW: 0.31, weights: [1, 1.1, 0.9], depth: 0.46, setback: 0.32, base: 0,
    floors: (i, _n, r) => 2 + ((i + Math.floor(r * 3)) % 3),
    palette: [rgb('#f0a8a0'), rgb('#f2d27a'), rgb('#a9d0cc'), rgb('#f4e6cc'), rgb('#e89a6a'), rgb('#c6b0d8')],
    fh: 0.098,
    body: (cc, u) => {
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, u.fl * u.fh, u.col, { top: white });
      const flip = u.i % 2 === 1;
      // boat store arch
      const bx = u.a + u.w * (flip ? 0.34 : 0.66);
      archAt(cc, bx, u.v1, u.w * 0.24, u.y, u.y + 0.088, white, false, 0, 0.004);
      archAt(cc, bx, u.v1, u.w * 0.19, u.y, u.y + 0.078, cc.k('#3f4a52'), false, 0, 0.007);
      // loggia arches on the first floor
      for (let q = 0; q < 2; q++) archAt(cc, u.a + u.w * (0.3 + 0.4 * q), u.v1, u.w * 0.13, u.y + u.fh + 0.012, u.y + u.fh + 0.082, cc.k('#5b6b78'), true, u.i * 3 + q + u.row * 11);
      if (u.fl > 2) windowRows(f, u.a, u.v0, u.b, u.v1, 0, rowYs(u.y + 2 * u.fh, u.fl - 2, u.fh, 0.022), cc.seed + u.i + u.row * 3, { bays: 2, wFrac: 0.36, winH: 0.052, lit: cc.lit, sill: white, lintel: white });
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, u.fl, u.fh, 0.025), cc.seed + 5, { bays: 2, wFrac: 0.26, winH: 0.045, lit: cc.lit });
      // the outside stair
      const n = 6;
      for (let k = 0; k < n; k++) {
        const x0 = flip ? u.b - 0.012 - (k + 1) * 0.022 : u.a + 0.012 + k * 0.022;
        f.rbox(sb, x0, u.v1 + 0.009, x0 + 0.022, u.v1 + 0.045, Y0, (u.fh * (k + 1)) / n, u.col, { top: white });
      }
      lantern(cc, bx, u.v1 + 0.012, u.y + 0.094);
    },
    roof: (cc, u) => {
      const top = u.y + u.fl * u.fh;
      f.barrelV(sb, u.a + 0.02, u.b - 0.02, u.v0 + 0.02, u.v1 - 0.02, top + 0.002, 0.055, white, 8, 0, cc.wc(shade(u.col, 0.92)));
      chimney(cc, u.a + 0.035, u.v1 - 0.06, top, 0.07, cc.wc(u.col), 1, 0.028);
    },
    extra: (cc, u) => {
      if (u.row !== 0 || u.i % 2 !== 0) return;
      const hullCols = ['#d8503c', '#2f6ab0', '#f2efe4', '#2f8a6a'];
      const col = cc.k(hullCols[(u.i / 2 + Math.floor(cc.rr(5) * 4)) % 4]);
      const bu = u.m, bv = u.v1 + 0.2;
      f.rbox(sb, bu - 0.05, bv - 0.022, bu + 0.035, bv + 0.022, Y0, 0.024, col, { top: cc.wc(WOOD) });
      f.tri(sb, [bu + 0.035, Y0 + 0.024, bv + 0.022], [bu + 0.075, Y0 + 0.024, bv], [bu + 0.035, Y0 + 0.024, bv - 0.022], cc.wc(WOOD));
      f.quad(sb, [bu + 0.035, Y0, bv + 0.022], [bu + 0.075, Y0 + 0.004, bv], [bu + 0.075, Y0 + 0.024, bv], [bu + 0.035, Y0 + 0.024, bv + 0.022], col);
      f.quad(sb, [bu + 0.075, Y0 + 0.004, bv], [bu + 0.035, Y0, bv - 0.022], [bu + 0.035, Y0 + 0.024, bv - 0.022], [bu + 0.075, Y0 + 0.024, bv], shade(col, 0.85));
    },
  });
}

// Huizhou lane houses (Anhui): lime-white walls, stepped "horse-head" fire gables with black tile caps between the
// houses, small high windows, carved stone door surrounds under little tiled hoods, a canal along the front.
function buildHuizhou(lot: Lot): void {
  const c = mk(lot, 4);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  const lime = c.k('#eeeae0');
  const tile = c.k('#4a4c52');
  const stone = c.k('#a8a498');
  row(c, {
    ground: rgb('#b4ae9e'), unitW: 0.33, weights: [1, 1.15, 0.9], depth: 0.52, setback: 0.32,
    floors: () => 2,
    palette: [rgb('#eeeae0'), rgb('#e8e4d8'), rgb('#f2efe6')],
    base: 0.022, baseCol: rgb('#8f8b80'), fh: 0.115,
    win: { h: 0.042, w: 0.24, bays: () => 2, ground: false, lintel: rgb('#5a5c62'), sill: rgb('#a8a498') },
    door: { w: 0.052, h: 0.082, col: rgb('#5a3424'), frame: rgb('#a8a498'), steps: 1, pos: () => 0.5 },
    roof: (cc, u) => {
      const d = u.doorU, hoodY = u.y + 0.092;
      f.rbox(sb, d - 0.046, u.v1, d + 0.046, u.v1 + 0.012, hoodY, 0.018, stone);
      pent(f, d - 0.056, d + 0.056, u.v1, hoodY + 0.036, u.v1 + 0.036, 0.018, tile);
      gableU(f, u.a + 0.008, u.b - 0.008, u.v0, u.v1, u.top, 0.07, tile, 0.018, lime);
      f.rbox(sb, u.a + 0.012, (u.v0 + u.v1) / 2 - 0.006, u.b - 0.012, (u.v0 + u.v1) / 2 + 0.006, u.top + 0.066, 0.014, cc.k('#2f3238'));
      // horse-head walls: three steps up toward the ridge on both sides
      const vm = (u.v0 + u.v1) / 2, half = (u.v1 - u.v0) / 2 + 0.012;
      const sides = u.i === u.n - 1 ? [u.a + 0.001, u.b - 0.015] : [u.a + 0.001];
      for (const x of sides) {
        for (let k = 0; k < 3; k++) {
          const hw = half * (1 - k * 0.3);
          const y = u.top + k * 0.038;
          f.rbox(sb, x, vm - hw, x + 0.014, vm + hw, y, 0.038, lime);
          for (const sgn of [-1, 1]) {
            const e0 = vm + sgn * hw, e1 = vm + sgn * (hw - half * 0.3);
            f.rbox(sb, x - 0.005, Math.min(e0, e1), x + 0.019, Math.max(e0, e1), y + 0.038, 0.01, tile);
            detail(f, () => f.rbox(sb, x, e0 - 0.008, x + 0.014, e0 + 0.008, y + 0.048, 0.014, tile));
          }
        }
        f.rbox(sb, x - 0.005, vm - half * 0.1, x + 0.019, vm + half * 0.1, u.top + 0.114, 0.012, tile);
      }
    },
    extra: (cc, u) => {
      if (u.row === 0 && u.i % 2 === 1) {
        f.cyl(f.b.m, u.a + 0.05, Y0, u.v1 + 0.07, 0.004, 0.1, IRON, 5);
        if (cc.lit > 0) f.dome(f.b.e, u.a + 0.05, Y0 + 0.1, u.v1 + 0.07, 0.018, rgb('#e8503c'), 7, 3, 1.1, 2.8);
        else f.dome(sb, u.a + 0.05, Y0 + 0.1, u.v1 + 0.07, 0.018, cc.k('#a83a2a'), 7, 3, 1.1);
      }
    },
  });
  // canal with stone embankment and an arched footbridge
  const v0 = hv - 0.12, v1 = hv - 0.035;
  deck(f, -hu + 0.03, v0, hu - 0.03, v1, Y0 + 0.004, c.k('#4f8a8a'));
  f.rbox(sb, -hu + 0.03, v0 - 0.012, hu - 0.03, v0, Y0, 0.016, stone);
  f.rbox(sb, -hu + 0.03, v1, hu - 0.03, v1 + 0.012, Y0, 0.016, stone);
  const bu = -hu * 0.35 + c.rr(6) * hu * 0.7;
  for (let k = 0; k < 4; k++) {
    const lift = [0.018, 0.038, 0.038, 0.018][k];
    const za = v0 - 0.024 + k * ((v1 - v0 + 0.036) / 4);
    f.rbox(sb, bu - 0.035, za, bu + 0.035, za + (v1 - v0 + 0.036) / 4, Y0 + lift - 0.012, 0.012, stone, { top: shade(stone, 1.1) });
  }
}

// Gdansk Long Market houses: tall narrow fronts with many-paned windows, gables of scrolls crowned by a figure, and
// the "przedproza" raised stone terraces with balustrades and gargoyle posts in front of each door.
function buildGdansk(lot: Lot): void {
  const c = mk(lot, 5);
  const { f } = c;
  const sb = f.b.s;
  const stone = c.k('#d8ccb0');
  row(c, {
    ground: rgb('#a79c88'), unitW: 0.26, weights: [1, 1.15, 0.9], depth: 0.52, setback: 0.33,
    floors: (_i, _n, r) => (r > 0.5 ? 5 : 4),
    palette: [rgb('#b8553f'), rgb('#d8a84e'), rgb('#6f8a72'), rgb('#c9b48c'), rgb('#8a5a72'), rgb('#4f7294')],
    base: 0.055, baseCol: rgb('#c4b89c'), fh: 0.094,
    win: { h: 0.064, w: 0.66, bays: (u) => (u.w > 0.27 ? 3 : 2), sill: rgb('#e4d9bc'), lintel: rgb('#e4d9bc'), mullion: rgb('#f2ecd8') },
    door: { w: 0.05, h: 0.074, col: rgb('#3f5a4a'), frame: rgb('#e4d9bc'), steps: 0, pos: () => 0.5 },
    roof: (cc, u) => {
      gableV(f, u.a, u.b, u.v0, u.v1 - 0.022, u.top, 0.12, cc.k('#a8503c'), u.col, 0, false);
      f.rbox(sb, u.a, u.v1 - 0.022, u.b, u.v1 + 0.012, u.top, 0.012, stone);
      const y = u.top + 0.012, w = u.w / 2;
      const kind = (u.i + Math.floor(cc.rr(4) * 3)) % 3;
      const profile: Pt[] = kind === 0
        ? [[u.m - w * 0.9, y], [u.m + w * 0.9, y], [u.m + w * 0.5, y + 0.075], [u.m + w * 0.3, y + 0.13], [u.m - w * 0.3, y + 0.13], [u.m - w * 0.5, y + 0.075]]
        : kind === 1
          ? [[u.m - w * 0.86, y], [u.m + w * 0.86, y], [u.m + w * 0.86, y + 0.045], [u.m + w * 0.36, y + 0.085], [u.m, y + 0.16], [u.m - w * 0.36, y + 0.085], [u.m - w * 0.86, y + 0.045]]
          : [[u.m - w * 0.9, y], [u.m + w * 0.9, y], [u.m + w * 0.74, y + 0.06], [u.m + w * 0.55, y + 0.105], [u.m, y + 0.14], [u.m - w * 0.55, y + 0.105], [u.m - w * 0.74, y + 0.06]];
      const peak = Math.max(...profile.map((p) => p[1]));
      extrudeV(f, profile, u.v1 - 0.022, u.v1, u.col, stone);
      archAt(cc, u.m, u.v1, w * 0.2, y + 0.022, y + 0.078, cc.k('#4a5a6a'), true, u.i + 30, 0.003);
      for (const sgn of [-1, 1]) f.cyl(sb, u.m + sgn * w * 0.82, y + 0.03, u.v1 - 0.011, 0.014, 0.03, stone, 6, 0);
      f.rbox(sb, u.m - 0.008, u.v1 - 0.02, u.m + 0.008, u.v1 - 0.002, peak, 0.012, stone);
      f.cyl(f.b.m, u.m, peak + 0.012, u.v1 - 0.011, 0.007, 0.038, cc.k('#d8b048'), 5, 0.002);
      // the raised front terrace
      const vt = u.v1 + 0.1;
      const d = u.doorU;
      f.rbox(sb, u.a + 0.006, u.v1 + 0.017, u.b - 0.006, vt, Y0, u.y - Y0, cc.k('#c4b89c'), { top: stone });
      steps(cc, d, 0.035, vt, u.y - Y0, 3, stone);
      for (const x of [u.a + 0.006, d + 0.044]) {
        const x1 = x < d ? d - 0.044 : u.b - 0.006;
        if (x1 - x > 0.02) {
          f.rbox(sb, x, vt - 0.01, x1, vt, u.y, 0.024, stone, { top: shade(stone, 1.08) });
          detail(f, () => {
            for (let q = x + 0.012; q < x1 - 0.006; q += 0.02) fq(f, sb, q - 0.003, q + 0.003, u.y + 0.002, u.y + 0.02, vt + 0.0015, cc.k('#6a6050'));
          });
        }
      }
      for (const x of [u.a + 0.018, u.b - 0.018]) {
        f.rbox(sb, x - 0.009, vt + 0.002, x + 0.009, vt + 0.02, Y0, 0.075, stone);
        detail(f, () => f.rbox(sb, x - 0.005, vt + 0.02, x + 0.005, vt + 0.045, Y0 + 0.052, 0.01, cc.k('#8a8272')));
      }
    },
  });
}

// Chefchaouen medina: lime-washed houses in a dozen blues with a deeper blue dado, horseshoe-arched studded doors
// under green tiled hoods, iron-grilled windows, flat roofs with stair rooms and lines of flower pots.
function buildChefchaouen(lot: Lot): void {
  const c = mk(lot, 6);
  const { f } = c;
  const sb = f.b.s;
  const dado = c.k('#2f68b8');
  const pot = c.k('#b4603c');
  const bloom = [c.k('#d8485a'), c.k('#e8a83c'), c.k('#5a9440')];
  row(c, {
    ground: rgb('#9fb4cc'), unitW: 0.29, weights: [1.2, 0.8, 1, 1.1], depth: 0.5, base: 0,
    floors: (i, _n, r) => 2 + ((i + Math.floor(r * 2)) % 2),
    palette: [rgb('#7fb0e4'), rgb('#a8cbee'), rgb('#eef2f4'), rgb('#5c94d4'), rgb('#c4daf2')],
    fh: 0.1,
    body: (cc, u) => {
      const h = u.fl * u.fh;
      const jog = u.i % 2 ? 0.035 : 0;
      const v1 = u.v1 - jog;
      f.rbox(sb, u.a, u.v0, u.b, v1, u.y, h, u.col, { top: shade(u.col, 0.8) });
      fq(f, sb, u.a, u.b, u.y, u.y + 0.05, v1 + 0.002, dado);
      const d = u.a + u.w * (u.i % 2 ? 0.66 : 0.34);
      archAt(cc, d, v1, 0.042, u.y, u.y + 0.098, cc.k('#f0f2f0'), false, 0, 0.004);
      archAt(cc, d, v1, 0.028, u.y, u.y + 0.082, cc.k(u.i % 3 ? '#1f4f8a' : '#6a4428'), false, 0, 0.0075);
      pent(f, d - 0.052, d + 0.052, v1, u.y + 0.125, v1 + 0.04, 0.022, cc.k('#3f8a5c'));
      lantern(cc, d + 0.052, v1 + 0.012, u.y + 0.07);
      for (let k = 1; k < u.fl; k++) {
        const wx = u.a + u.w * (k % 2 ? 0.62 : 0.36);
        const yk = u.y + k * u.fh + 0.03;
        fq(f, sb, wx - 0.03, wx + 0.03, yk - 0.007, yk + 0.05, v1 + 0.0025, dado);
        pane(cc, wx - 0.022, wx + 0.022, yk, yk + 0.043, v1 + 0.001, u.i * 9 + k + u.row * 5);
        detail(f, () => {
          for (const q of [-0.011, 0, 0.011]) fq(f, sb, wx + q - 0.0015, wx + q + 0.0015, yk - 0.002, yk + 0.045, v1 + 0.007, IRON);
        });
      }
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, v1, 1, rowYs(u.y, u.fl, u.fh, 0.03), cc.seed + 3, { bays: 2, wFrac: 0.24, winH: 0.042, lit: cc.lit, sill: dado });
      detail(f, () => {
        // flower pots hung in a grid beside the window
        for (let q = 0; q < 6; q++) {
          const px = u.a + u.w * (u.i % 2 ? 0.12 : 0.84) + (q % 2) * 0.022;
          const py = u.y + 0.055 + Math.floor(q / 2) * 0.035;
          f.box(sb, px, py, v1 + 0.009, 0.013, 0.012, 0.013, pot, { top: bloom[(q + u.i) % 3] });
        }
      });
      const top = u.y + h;
      parapetRing(f, u.a, u.b, u.v0, v1, top, 0.022, u.col, cc.k('#f0f4f6'));
      deck(f, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, v1 - 0.012, top + 0.005, cc.k('#8fa8c4'));
      f.rbox(sb, u.a + 0.03, u.v0 + 0.04, u.a + u.w * 0.55, u.v0 + 0.18, top + 0.005, 0.07, u.col, { top: cc.k('#f0f4f6') });
    },
    extra: (_cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        f.cyl(sb, u.i % 2 ? u.a + 0.05 : u.b - 0.05, Y0, u.v1 + 0.07, 0.018, 0.036, pot, 7, 0.024, bloom[u.i % 3]);
      });
    },
  });
}

// Hoi An tube-house shopfronts: ochre limewash, dark timber shop screens below, a shuttered timber gallery above, deep
// "yin-yang" tiled roofs with upturned ridge ends and strings of silk lanterns over the street.
function buildHoiAn(lot: Lot): void {
  const c = mk(lot, 7);
  const { f } = c;
  const sb = f.b.s;
  const wood = c.k('#6a4430');
  const tile = c.k('#7a5440');
  const silk = ['#e83a2a', '#f0a020', '#e8508a', '#f0d040'];
  row(c, {
    ground: rgb('#b8a888'), unitW: 0.3, weights: [1, 1.2, 0.85], depth: 0.54, setback: 0.32,
    floors: () => 2,
    palette: [rgb('#e8b040'), rgb('#f0c050'), rgb('#dc9c30'), rgb('#e8b858')],
    base: 0.022, baseCol: rgb('#8f8270'), fh: 0.1,
    body: (cc, u) => {
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, 2 * u.fh, u.col, { top: tile });
      // folding shop screens
      fq(f, sb, u.a + 0.022, u.b - 0.022, u.y, u.y + 0.082, u.v1 + 0.0025, wood);
      const n = 4;
      for (let q = 0; q < n; q++) {
        const x0 = u.a + 0.028 + (q * (u.w - 0.056)) / n;
        const x1 = x0 + (u.w - 0.056) / n - 0.006;
        if (q === 1 || q === 2) pane(cc, x0, x1, u.y + 0.012, u.y + 0.072, u.v1 + 0.001, u.i * 11 + q + u.row * 5, cc.k('#4a3a30'));
        else fq(f, sb, x0, x1, u.y + 0.012, u.y + 0.072, u.v1 + 0.005, cc.k('#8a5c3e'));
      }
      pent(f, u.a, u.b, u.v1, u.y + u.fh + 0.014, u.v1 + 0.055, 0.022, tile);
      // shuttered upper gallery
      windowRows(f, u.a, u.v0, u.b, u.v1, 0, [u.y + u.fh + 0.028], cc.seed + u.i + u.row * 4, { bays: 3, wFrac: 0.58, winH: 0.05, lit: cc.lit, col: rgb('#5a6a62'), lintel: wood, sill: wood });
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [u.y + 0.03, u.y + u.fh + 0.028], cc.seed + 9, { bays: 2, wFrac: 0.3, winH: 0.044, lit: cc.lit });
    },
    roof: (cc, u) => {
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, 0.12, tile, 0.03, u.col);
      const vm = (u.v0 + u.v1) / 2;
      f.rbox(sb, u.a + 0.004, vm - 0.008, u.b - 0.004, vm + 0.008, u.top + 0.116, 0.016, cc.k('#d8c8a8'));
      for (const [x, s] of [[u.a + 0.004, 1], [u.b - 0.004, -1]]) f.tri(sb, [x, u.top + 0.132, vm + 0.008], [x + s * 0.03, u.top + 0.132, vm + 0.008], [x, u.top + 0.158, vm + 0.008], cc.k('#d8c8a8'));
      // tile ribs on the front slope
      detail(f, () => {
        const n = Math.round(u.w / 0.045);
        const e = u.v1 + 0.03;
        for (let q = 1; q < n; q++) {
          const x = u.a + (q * u.w) / n;
          f.quad(sb, [x - 0.004, u.top + 0.004, e - 0.004], [x + 0.004, u.top + 0.004, e - 0.004], [x + 0.004, u.top + 0.12, vm + 0.012], [x - 0.004, u.top + 0.12, vm + 0.012], cc.k('#5f4032'));
        }
      });
      // lanterns under the eave
      const nl = 3;
      for (let q = 0; q < nl; q++) {
        const x = u.a + ((q + 0.5) * u.w) / nl;
        const y = u.y + u.fh - 0.038;
        const col = rgb(silk[(q + u.i) % silk.length]);
        if (cc.lit > 0) f.box(f.b.e, x, y, u.v1 + 0.052, 0.022, 0.026, 0.022, col, { e: 2.8 });
        else f.box(sb, x, y, u.v1 + 0.052, 0.022, 0.026, 0.022, cc.wc(shade(col, 0.6)));
      }
      detail(f, () => {
        if (u.i % 2 === 0) shrub(f, u.a + 0.035, u.v1 + 0.04, 0.022, cc.k('#d8408a'), 0.09, Y0);
      });
    },
  });
}

// Sibiu "houses with eyes": long low Saxon houses under steep roofs pierced by half-shut eyelid dormers, pastel
// fronts with white window frames and a tall carriage gate.
function buildSibiu(lot: Lot): void {
  const c = mk(lot, 8);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f4efe0');
  row(c, {
    ground: rgb('#aaa08a'), unitW: 0.42, weights: [1, 1.15, 0.9], depth: 0.56,
    floors: () => 2,
    palette: [rgb('#b8d09a'), rgb('#e8c060'), rgb('#e0a088'), rgb('#a8c4d8'), rgb('#e4d4a8')],
    base: 0.03, baseCol: rgb('#958c78'), fh: 0.098,
    win: { h: 0.052, w: 0.36, bays: (u) => (u.w > 0.4 ? 3 : 2), ground: false, lintel: rgb('#f4efe0'), sill: rgb('#f4efe0') },
    door: { w: 0.092, h: 0.084, col: rgb('#6a4a30'), frame: rgb('#f4efe0'), arched: true, pos: (u) => (u.i % 2 ? 0.7 : 0.3) },
    roof: (cc, u) => {
      windowRows(f, u.doorU > u.m ? u.a : u.doorU + 0.07, u.v0, u.doorU > u.m ? u.doorU - 0.07 : u.b, u.v1, 0, [u.y + 0.028], cc.seed + u.i + 3, { bays: 2, wFrac: 0.42, winH: 0.05, lit: cc.lit, lintel: white, sill: white });
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.012, u.top - 0.012, 0.012, white);
      const rh = 0.22, ov = 0.026;
      const tile = cc.k(u.i % 2 ? '#a8553c' : '#8f5a40');
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, tile, ov, u.col);
      const vm = (u.v0 + u.v1) / 2;
      const ve = u.v1 + ov;
      const at = (t: number): [number, number] => [u.top + rh * t, ve + (vm - ve) * t];
      const eyes = u.w > 0.4 ? [0.28, 0.72] : [0.5];
      for (const q of eyes) {
        const cu = u.a + u.w * q;
        const [yb, vb] = at(0.34);
        const vf = vb + 0.012;
        const hw = 0.055;
        const lid: Pt[] = [[cu - hw, yb], [cu + hw, yb], [cu + hw * 0.55, yb + 0.024], [cu, yb + 0.032], [cu - hw * 0.55, yb + 0.024]];
        extrudeV(f, lid, vb - 0.07, vf, cc.wc(shade(tile, 1.12)), cc.wc(shade(tile, 0.92)), false);
        pane(cc, cu - 0.026, cu + 0.026, yb + 0.006, yb + 0.017, vf - 0.002, u.i * 4 + Math.round(q * 10) + u.row, cc.k('#2f3a44'));
      }
      chimney(cc, u.a + 0.07, vm - 0.05, u.top + rh * 0.6, 0.11, white, 1, 0.032);
    },
    extra: (cc, u) => {
      if (u.row === 0) detail(f, () => f.rbox(sb, u.a + 0.03, u.v1 + 0.04, u.a + 0.12, u.v1 + 0.06, Y0, 0.022, cc.wc(WOOD)));
    },
  });
}

// Bologna portico houses: upper storeys in red and ochre plaster carried out over the pavement on tall timber posts
// and struts, with a slender medieval brick tower standing at one end of the block.
function buildBologna(lot: Lot): void {
  const c = mk(lot, 9);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  const post = c.k('#7a5236');
  const brick = c.k('#a85a3e');
  const left = c.rr(5) > 0.5;
  const tw = 0.13;
  const tu = left ? -hu + 0.035 + tw / 2 : hu - 0.035 - tw / 2;
  const tv = hv - 0.62;
  const th = 0.7;
  f.rbox(sb, tu - tw / 2, tv - tw / 2, tu + tw / 2, tv + tw / 2, Y0, th, brick);
  f.rbox(sb, tu - tw / 2 - 0.008, tv - tw / 2 - 0.008, tu + tw / 2 + 0.008, tv + tw / 2 + 0.008, Y0 + th, 0.02, c.k('#c9b698'));
  parapetRing(f, tu - tw / 2, tu + tw / 2, tv - tw / 2, tv + tw / 2, Y0 + th + 0.02, 0.028, brick, c.k('#c9b698'), 0.016);
  for (const y of [0.3, 0.46, 0.62]) archAt(c, tu, tv + tw / 2, 0.015, y, y + 0.05, c.k('#3a2c24'), y > 0.6, 3);
  row(c, {
    ground: rgb('#b09a80'), unitW: 0.3, weights: [1, 1.2, 0.9], depth: 0.5, setback: 0.28, base: 0,
    padL: left ? tw + 0.04 : 0.03, padR: left ? 0.03 : tw + 0.04,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#c4543a'), rgb('#e09a48'), rgb('#d8784a'), rgb('#e8bc68'), rgb('#b84a40')],
    fh: 0.098,
    body: (cc, u) => {
      const gh = 0.14, over = 0.11;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - over, u.y, gh, cc.wc(shade(u.col, 0.7)));
      fq(f, sb, u.m - 0.03, u.m + 0.03, u.y, u.y + 0.08, u.v1 - over + 0.0025, cc.k('#4a3628'));
      pane(cc, u.a + 0.025, u.m - 0.05, u.y + 0.025, u.y + 0.08, u.v1 - over, u.i + u.row * 13);
      lantern(cc, u.m + 0.05, u.v1 - over + 0.012, u.y + 0.09);
      const y1 = u.y + gh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, (u.fl - 1) * u.fh, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      for (const x of [u.a + 0.014, u.b - 0.014]) {
        f.rbox(sb, x - 0.008, u.v1 - 0.018, x + 0.008, u.v1 - 0.002, Y0, gh, post);
        f.quad(sb, [x - 0.006, y1 - 0.045, u.v1 - 0.0025], [x + 0.006, y1 - 0.045, u.v1 - 0.0025], [x + (x < u.m ? 0.05 : -0.038), y1, u.v1 - 0.0025], [x + (x < u.m ? 0.038 : -0.05), y1, u.v1 - 0.0025], post);
      }
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.008, y1, 0.014, post);
      windowRows(f, u.a, u.v0, u.b, u.v1, 0, rowYs(y1, u.fl - 1, u.fh, 0.024), cc.seed + u.i + u.row * 6, { bays: 2, wFrac: 0.4, winH: 0.058, lit: cc.lit, lintel: rgb('#e8d8b4'), sill: rgb('#e8d8b4') });
      for (let k = 1; k < u.fl; k++) shutters(cc, { ...u, y: y1 - u.fh }, k, 2, 0.4, 0.058, cc.k(u.i % 2 ? '#4f6a48' : '#8a5a3a'));
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(y1, u.fl - 1, u.fh, 0.028), cc.seed + 8, { bays: 2, wFrac: 0.28, winH: 0.048, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + 0.14 + (u.fl - 1) * u.fh;
      const tile = cc.k(u.i % 2 ? '#b8583a' : '#c46a44');
      f.rbox(sb, u.a, u.v0, u.b, u.v1 + 0.02, top, 0.012, post);
      gableU(f, u.a, u.b, u.v0 + 0.004, u.v1, top + 0.012, 0.08, tile, 0.024, u.col);
      chimney(cc, u.b - 0.05, u.v0 + 0.1, top + 0.02, 0.085, cc.wc(u.col));
    },
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AGE II                                                                                       */
/* ------------------------------------------------------------------------------------------ */

// Singapore Art Deco shophouses (Jalan Besar / Keong Saik): a columned "five-foot way" under each house, streamlined
// sun ledges, ribbon windows, stepped centre parapets with a date panel and a flagpole.
function buildSingDeco(lot: Lot): void {
  const c = mk(lot, 10);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f6f3ea');
  row(c, {
    ground: rgb('#aeaaa0'), unitW: 0.32, weights: [1, 1.2, 0.9], depth: 0.54, base: 0.016, baseCol: rgb('#8f8b82'), fh: 0.105,
    floors: () => 3,
    palette: [rgb('#bfe0cc'), rgb('#f2e2b4'), rgb('#f0c4b4'), rgb('#c4daec'), rgb('#e8e4d6')],
    body: (cc, u) => {
      const gh = 0.115, way = 0.085;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - way, u.y, gh, cc.wc(shade(u.col, 0.8)));
      fq(f, sb, u.m - 0.028, u.m + 0.028, u.y, u.y + 0.085, u.v1 - way + 0.0025, cc.k('#3f4a44'));
      for (const x of [u.a + 0.03, u.b - 0.075]) pane(cc, x, x + 0.045, u.y + 0.028, u.y + 0.078, u.v1 - way, u.i * 3 + Math.round(x * 20) + u.row);
      for (const x of [u.a + 0.012, u.b - 0.012]) f.rbox(sb, x - 0.011, u.v1 - 0.022, x + 0.011, u.v1 - 0.001, u.y, gh, white);
      lantern(cc, u.m, u.v1 - way + 0.014, u.y + 0.092);
      const y1 = u.y + gh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, 2 * u.fh, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      for (let k = 0; k < 2; k++) {
        const yk = y1 + k * u.fh;
        windowRows(f, u.a + 0.018, u.v0, u.b - 0.018, u.v1, 0, [yk + 0.03], cc.seed + u.i + k * 13 + u.row * 5, { bays: 4, wFrac: 0.82, winH: 0.052, lit: cc.lit, col: rgb('#52697a') });
        f.rbox(sb, u.a + 0.006, u.v1 + 0.006, u.b - 0.006, u.v1 + 0.04, yk + 0.088, 0.008, white);
        if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [yk + 0.03], cc.seed + k + 21, { bays: 2, wFrac: 0.3, winH: 0.048, lit: cc.lit });
      }
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.012, y1, 0.012, white);
    },
    roof: (cc, u) => {
      const top = u.y + 0.115 + 2 * u.fh;
      deck(f, u.a, u.v0, u.b, u.v1 - 0.02, top + 0.004, cc.k('#7e6a5c'));
      gableU(f, u.a + 0.02, u.b - 0.02, u.v0 + 0.04, u.v1 - 0.14, top + 0.004, 0.055, cc.k('#b4563c'), 0.012, cc.wc(u.col));
      f.rbox(sb, u.a + 0.002, u.v1 - 0.02, u.b - 0.002, u.v1 + 0.004, top, 0.036, u.col, { top: white });
      const w1 = u.w * 0.3, w2 = u.w * 0.17;
      f.rbox(sb, u.m - w1, u.v1 - 0.02, u.m + w1, u.v1 + 0.004, top + 0.036, 0.036, u.col, { top: white });
      f.rbox(sb, u.m - w2, u.v1 - 0.02, u.m + w2, u.v1 + 0.004, top + 0.072, 0.032, u.col, { top: white });
      fq(f, sb, u.m - w2 * 0.6, u.m + w2 * 0.6, top + 0.046, top + 0.066, u.v1 + 0.0065, white);
      // speed lines and flagpole
      detail(f, () => {
        for (const y of [top + 0.01, top + 0.022]) fq(f, sb, u.a + 0.01, u.m - w1 - 0.006, y, y + 0.005, u.v1 + 0.0065, white);
        for (const y of [top + 0.01, top + 0.022]) fq(f, sb, u.m + w1 + 0.006, u.b - 0.01, y, y + 0.005, u.v1 + 0.0065, white);
      });
      f.cyl(f.b.m, u.m, top + 0.104, u.v1 - 0.008, 0.0045, 0.075, IRON, 5, 0.0025);
      f.tri(sb, [u.m + 0.004, top + 0.15, u.v1 - 0.008], [u.m + 0.05, top + 0.163, u.v1 - 0.008], [u.m + 0.004, top + 0.176, u.v1 - 0.008], cc.k('#d8503c'));
    },
  });
}

// Penang Straits-eclectic shophouses (George Town): arched five-foot way, three tall louvred windows with fanlights on
// white pilasters, green ceramic dado, clay roofs with raised jack-roof vents and curved gable-end walls.
function buildPenang(lot: Lot): void {
  const c = mk(lot, 11);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f4efe0');
  row(c, {
    ground: rgb('#a8a090'), unitW: 0.34, weights: [1, 1.1, 0.92], depth: 0.56, base: 0.016, baseCol: rgb('#8a8478'), fh: 0.115,
    floors: () => 2,
    palette: [rgb('#4fb8b0'), rgb('#f0b060'), rgb('#f2e4c0'), rgb('#e8848c'), rgb('#8fb46a'), rgb('#7fa8d8')],
    body: (cc, u) => {
      const gh = 0.115, way = 0.09;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - way, u.y, gh, cc.wc(shade(u.col, 0.85)));
      const bw = u.w / 3;
      fq(f, sb, u.a + bw + 0.008, u.a + 2 * bw - 0.008, u.y, u.y + 0.09, u.v1 - way + 0.0025, cc.k('#5a3424'));
      for (const q of [0, 2]) {
        const x = u.a + q * bw;
        pane(cc, x + 0.022, x + bw - 0.022, u.y + 0.036, u.y + 0.082, u.v1 - way, u.i * 5 + q + u.row);
        fq(f, sb, x + 0.012, x + bw - 0.012, u.y + 0.004, u.y + 0.03, u.v1 - way + 0.0025, cc.k('#2f8a68'));
      }
      lantern(cc, u.a + bw - 0.004, u.v1 - way + 0.014, u.y + 0.07);
      // five-foot way piers and a segmental arch band
      for (const x of [u.a + 0.012, u.b - 0.012]) f.rbox(sb, x - 0.012, u.v1 - 0.026, x + 0.012, u.v1 - 0.001, u.y, gh, white);
      const xa = u.a + 0.024, xb = u.b - 0.024;
      poly(f, sb, u.v1 - 0.003, [[xa, u.y + 0.075], [xa + 0.06, u.y + gh], [xa, u.y + gh]], white);
      poly(f, sb, u.v1 - 0.003, [[xb, u.y + 0.075], [xb, u.y + gh], [xb - 0.06, u.y + gh]], white);
      const y1 = u.y + gh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, u.fh + 0.02, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.016, y1, 0.014, white);
      for (let q = 0; q < 3; q++) {
        const x = u.a + (q + 0.5) * bw;
        fq(f, sb, x - 0.036, x + 0.036, y1 + 0.022, y1 + 0.098, u.v1 + 0.0022, white);
        pane(cc, x - 0.027, x + 0.027, y1 + 0.026, y1 + 0.092, u.v1 + 0.0004, u.i * 7 + q + u.row * 3, cc.wc(shade(u.col, 0.45)));
        archAt(cc, x, u.v1, 0.036, y1 + 0.098, y1 + 0.128, white, false, 0, 0.003);
        archAt(cc, x, u.v1, 0.026, y1 + 0.099, y1 + 0.12, cc.k('#3f6a70'), true, u.i + q * 7, 0.008);
        detail(f, () => {
          for (let s = 1; s < 4; s++) fq(f, sb, x - 0.025, x + 0.025, y1 + 0.026 + s * 0.016, y1 + 0.029 + s * 0.016, u.v1 + 0.008, white);
        });
      }
      for (const x of [u.a + 0.008, u.a + bw, u.a + 2 * bw, u.b - 0.008]) fq(f, sb, x - 0.006, x + 0.006, y1 + 0.014, y1 + u.fh + 0.02, u.v1 + 0.0065, white);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [y1 + 0.035], cc.seed + 31, { bays: 2, wFrac: 0.26, winH: 0.052, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + 0.115 + u.fh + 0.02;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 + 0.02, top, 0.014, white);
      const tile = cc.k(u.i % 2 ? '#b85c3c' : '#a84e36');
      const rh = 0.12;
      gableU(f, u.a + 0.014, u.b - 0.014, u.v0, u.v1, top + 0.014, rh, tile, 0.012, u.col);
      const vm = (u.v0 + u.v1) / 2;
      // jack roof over the ridge
      f.rbox(sb, u.a + 0.07, vm - 0.05, u.b - 0.07, vm + 0.05, top + 0.014 + rh * 0.6, rh * 0.52, cc.k('#e0d4bc'));
      gableU(f, u.a + 0.06, u.b - 0.06, vm - 0.05, vm + 0.05, top + 0.014 + rh * 1.12, 0.045, tile, 0.022);
      // rounded party-wall gable ends
      const walls = u.i === u.n - 1 ? [u.a + 0.001, u.b - 0.015] : [u.a + 0.001];
      const half = (u.v1 - u.v0) / 2;
      for (const x of walls) {
        f.rbox(sb, x, u.v0, x + 0.014, u.v1, top + 0.014, 0.02, white);
        f.rbox(sb, x, vm - half * 0.55, x + 0.014, vm + half * 0.55, top + 0.034, 0.055, white);
        f.barrelU(sb, x, x + 0.014, vm - half * 0.24, vm + half * 0.24, top + 0.089, half * 0.24, white, 8, 0, white);
      }
    },
  });
}

// Georgetown (Guyana) Demerara houses: white and pastel clapboard cottages raised on slim posts, sloped "Demerara"
// jalousie shutters propped open, long front stairs, red zinc roofs and a lookout cupola.
function buildDemerara(lot: Lot): void {
  const c = mk(lot, 12);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f6f4ec');
  const red = c.k('#b4483a');
  const green = c.k('#2f7a56');
  row(c, {
    ground: rgb('#8fa478'), unitW: 0.4, gap: 0.05, depth: 0.4, setback: 0.36, base: 0,
    floors: (_i, _n, r) => (r > 0.6 ? 2 : 1),
    palette: [rgb('#f2efe4'), rgb('#cfe4dc'), rgb('#f0dcc0'), rgb('#dce4f0')],
    fh: 0.11,
    body: (cc, u) => {
      const stilt = 0.11;
      for (const x of [u.a + 0.015, u.m, u.b - 0.015]) {
        for (const v of [u.v0 + 0.02, (u.v0 + u.v1) / 2, u.v1 - 0.016]) f.rbox(sb, x - 0.008, v - 0.008, x + 0.008, v + 0.008, Y0, stilt, white);
      }
      const y1 = Y0 + stilt;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, 0.016, green);
      const y2 = y1 + 0.016;
      f.rbox(sb, u.a + 0.008, u.v0 + 0.008, u.b - 0.008, u.v1 - 0.008, y2, u.fl * u.fh, u.col);
      const vf = u.v1 - 0.008;
      for (let k = 0; k < u.fl; k++) {
        const yk = y2 + k * u.fh;
        detail(f, () => {
          for (let q = 1; q < 5; q++) fq(f, sb, u.a + 0.012, u.b - 0.012, yk + q * 0.02, yk + q * 0.02 + 0.0025, vf + 0.0018, cc.wc(shade(u.col, 0.86)));
        });
        const xs = k === 0 ? [u.a + u.w * 0.22, u.a + u.w * 0.78] : [u.a + u.w * 0.22, u.m, u.a + u.w * 0.78];
        xs.forEach((x, q) => {
          fq(f, sb, x - 0.034, x + 0.034, yk + 0.024, yk + 0.09, vf + 0.0028, white);
          pane(cc, x - 0.027, x + 0.027, yk + 0.03, yk + 0.084, vf + 0.0004, u.i * 8 + k * 3 + q + u.row);
          // propped Demerara shutter
          f.quad(sb, [x - 0.036, yk + 0.05, vf + 0.04], [x + 0.036, yk + 0.05, vf + 0.04], [x + 0.036, yk + 0.092, vf + 0.006], [x - 0.036, yk + 0.092, vf + 0.006], green);
        });
      }
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b - 0.008, u.v1, 1, rowYs(y2, u.fl, u.fh, 0.03), cc.seed + 4, { bays: 2, wFrac: 0.3, winH: 0.052, lit: cc.lit, sill: white, lintel: white });
      // door and stair
      fq(f, sb, u.m - 0.024, u.m + 0.024, y2, y2 + 0.082, vf + 0.005, cc.k('#7a4a30'));
      lantern(cc, u.m + 0.036, vf + 0.014, y2 + 0.066);
      const n = 6;
      for (let k = 0; k < n; k++) f.rbox(sb, u.m - 0.035, u.v1 + 0.004 + k * 0.022, u.m + 0.035, u.v1 + 0.026 + k * 0.022, Y0, (stilt + 0.012) * (1 - k / n), white, { top: cc.wc(rgb('#c8b890')) });
    },
    roof: (cc, u) => {
      const top = Y0 + 0.126 + u.fl * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, top, 0.012, white);
      if (u.i % 2 === 0) {
        gableV(f, u.a, u.b, u.v0, u.v1, top + 0.012, 0.12, red, u.col, 0.02);
        archAt(cc, u.m, u.v1 + 0.02, 0.022, top + 0.035, top + 0.085, green, false, 0, 0.003);
      } else {
        f.hip(sb, u.m, top + 0.012, (u.v0 + u.v1) / 2, u.w, u.v1 - u.v0, 0.09, red);
        const vm = (u.v0 + u.v1) / 2;
        f.rbox(sb, u.m - 0.048, vm - 0.048, u.m + 0.048, vm + 0.048, top + 0.06, 0.09, white);
        pane(cc, u.m - 0.03, u.m + 0.03, top + 0.1, top + 0.134, vm + 0.048, u.i + 44);
        f.hip(sb, u.m, top + 0.15, vm, 0.13, 0.13, 0.065, red);
        f.cyl(f.b.m, u.m, top + 0.213, vm, 0.004, 0.035, IRON, 4, 0.001);
      }
    },
    extra: (cc, u) => {
      if (u.row === 0 && u.i % 2 === 0) palm(cc, u.a + 0.03, u.v1 + 0.19, 0.19);
    },
  });
}

// St. John's "Jellybean Row" (Gower Street): flat-roofed clapboard houses in saturated colours stepping down a hill,
// each with a two-storey square bay, white corner boards, bracketed cornice and a little hooded door.
function buildJellybean(lot: Lot): void {
  const c = mk(lot, 13);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f8f6f0');
  row(c, {
    ground: rgb('#8e9488'), unitW: 0.29, depth: 0.5, setback: 0.3, base: 0,
    floors: (_i, _n, r) => (r > 0.7 ? 3 : 2),
    palette: [rgb('#d8382e'), rgb('#f0c030'), rgb('#2f7ac0'), rgb('#3f9a5a'), rgb('#8a4aa0'), rgb('#e8782a'), rgb('#28a0a8'), rgb('#e86a98')],
    fh: 0.102,
    body: (cc, u) => {
      // hill step: every house sits on its own stone footing
      const lift = 0.012 + ((u.n - 1 - u.i) * 0.085) / Math.max(1, u.n - 1);
      f.rbox(sb, u.a, u.v0, u.b, u.v1 + 0.006, Y0, lift, cc.k('#77756c'));
      const y = Y0 + lift;
      const h = u.fl * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y, h, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      const flip = u.i % 2 === 1;
      const bc = u.a + u.w * (flip ? 0.68 : 0.32);
      const d = u.a + u.w * (flip ? 0.24 : 0.76);
      const bw = u.w * 0.44;
      f.rbox(sb, bc - bw / 2, u.v1, bc + bw / 2, u.v1 + 0.045, y, h - 0.02, u.col);
      f.rbox(sb, bc - bw / 2 - 0.008, u.v1, bc + bw / 2 + 0.008, u.v1 + 0.054, y + h - 0.02, 0.012, white);
      for (let k = 0; k < u.fl; k++) {
        windowRows(f, bc - bw / 2, u.v1, bc + bw / 2, u.v1 + 0.045, 0, [y + k * u.fh + 0.024], cc.seed + u.i * 3 + k + u.row * 7, { bays: 2, wFrac: 0.56, winH: 0.052, lit: cc.lit, sill: white, lintel: white });
        if (k > 0) windowRows(f, d - 0.04, u.v0, d + 0.04, u.v1, 0, [y + k * u.fh + 0.024], cc.seed + u.i * 5 + k, { bays: 1, wFrac: 0.56, winH: 0.052, lit: cc.lit, sill: white, lintel: white });
      }
      f.rbox(sb, d - 0.027, u.v1, d + 0.027, u.v1 + 0.007, y, 0.08, white);
      fq(f, sb, d - 0.02, d + 0.02, y, y + 0.072, u.v1 + 0.0095, cc.wc(shade(u.col, 0.5)));
      f.prismU(sb, d - 0.035, d + 0.035, u.v1, u.v1 + 0.032, y + 0.086, 0.022, white);
      steps(cc, d, 0.03, u.v1 + 0.012, lift, 3, rgb('#9a968a'));
      lantern(cc, d + 0.034, u.v1 + 0.012, y + 0.05);
      for (const x of [u.a + 0.006, u.b - 0.006]) fq(f, sb, x - 0.005, x + 0.005, y, y + h, u.v1 + 0.0065, white);
      // cornice on brackets, flat roof with a stair hatch
      f.rbox(sb, u.a, u.v1 - 0.01, u.b, u.v1 + 0.018, y + h, 0.02, white);
      detail(f, () => {
        for (let q = 0; q < 5; q++) {
          const x = u.a + ((q + 0.5) * u.w) / 5;
          f.rbox(sb, x - 0.005, u.v1, x + 0.005, u.v1 + 0.012, y + h - 0.014, 0.014, white);
        }
      });
      deck(f, u.a, u.v0, u.b, u.v1 - 0.01, y + h + 0.006, cc.k('#55585c'));
      f.rbox(sb, u.a + 0.05, u.v0 + 0.08, u.a + 0.12, u.v0 + 0.17, y + h + 0.006, 0.05, u.col, { top: white });
      chimney(cc, u.b - 0.05, u.v0 + 0.07, y + h, 0.075, cc.k('#9a5040'), 2);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(y, u.fl, u.fh, 0.028), cc.seed + 2, { bays: 2, wFrac: 0.26, winH: 0.048, lit: cc.lit, sill: white, lintel: white });
    },
  });
}

// Old Tbilisi houses (Abanotubani / Betlemi): brick ground floors, full-width carved timber galleries in turquoise
// and brown on two levels, tin roofs, and an iron spiral stair climbing outside.
function buildTbilisi(lot: Lot): void {
  const c = mk(lot, 14);
  const { f, hu } = c;
  const sb = f.b.s;
  const paints = [rgb('#2f9a9a'), rgb('#f0ead8'), rgb('#8a5a3a'), rgb('#4a7ab0')];
  const units = row(c, {
    ground: rgb('#b0a086'), unitW: 0.36, weights: [1, 1.15, 0.9], depth: 0.48, padR: 0.13,
    floors: (_i, _n, r) => (r > 0.5 ? 3 : 2),
    palette: [rgb('#b86a4a'), rgb('#d8b47c'), rgb('#a85c44'), rgb('#c89068')],
    base: 0.022, baseCol: rgb('#8a8070'), fh: 0.106,
    win: { h: 0.058, w: 0.42, bays: () => 3, ground: false, ends: true },
    door: { w: 0.052, h: 0.082, col: rgb('#4a3020'), frame: rgb('#d8ccb0'), arched: true, pos: (u) => (u.i % 2 ? 0.74 : 0.26) },
    roof: (cc, u) => {
      for (const s of [-1, 1]) archAt(cc, u.m + s * u.w * 0.12 + (u.doorU > u.m ? -0.06 : 0.06), u.v1, 0.022, u.y + 0.018, u.y + 0.08, cc.k('#4a5a66'), true, u.i + s + 5);
      const paint = cc.wc(paints[(u.i + Math.floor(cc.rr(4) * 4)) % 4]);
      const out = 0.075;
      for (let k = 1; k < u.fl; k++) {
        const yk = u.y + k * u.fh;
        f.rbox(sb, u.a + 0.004, u.v1 - 0.001, u.b - 0.004, u.v1 + out, yk - 0.004, 0.01, paint);
        f.rbox(sb, u.a + 0.004, u.v1 + out - 0.008, u.b - 0.004, u.v1 + out, yk + 0.006, 0.028, paint, { top: cc.wc(shade(paint, 1.15)) });
        const n = 3;
        for (let q = 0; q <= n; q++) {
          const x = u.a + 0.01 + (q * (u.w - 0.02)) / n;
          f.rbox(sb, x - 0.005, u.v1 + out - 0.012, x + 0.005, u.v1 + out - 0.0085, yk + 0.006, u.fh - 0.012, paint);
        }
        // carved frieze: scalloped points under the floor above
        const fy = yk + u.fh - 0.006;
        fq(f, sb, u.a + 0.006, u.b - 0.006, fy - 0.012, fy, u.v1 + out - 0.007, paint);
        detail(f, () => {
          const m = 12;
          for (let q = 0; q < m; q++) {
            const x = u.a + 0.008 + (q * (u.w - 0.016)) / m;
            const w = (u.w - 0.016) / m;
            poly(f, sb, u.v1 + out - 0.0045, [[x + w / 2, fy - 0.026], [x + w - 0.001, fy - 0.012], [x + 0.001, fy - 0.012]], paint);
            fq(f, sb, x + w / 2 - 0.0016, x + w / 2 + 0.0016, yk + 0.008, yk + 0.032, u.v1 + out + 0.0018, cc.wc(shade(paint, 0.65)));
          }
        });
      }
      const top = u.top;
      f.rbox(sb, u.a, u.v1 - 0.002, u.b, u.v1 + out + 0.012, top - 0.004, 0.012, paint);
      gableU(f, u.a, u.b, u.v0, u.v1 + 0.06, top + 0.008, 0.085, cc.k(u.i % 2 ? '#9a4a3a' : '#7a8890'), 0.02, u.col);
      chimney(cc, u.a + 0.06, u.v0 + 0.1, top + 0.02, 0.085, cc.k('#a85c44'), 1);
      if (u.i % 2 === 0) detail(f, () => shrub(f, u.b - 0.03, u.v1 + 0.1, 0.022, LEAF_DARK, 0.11, Y0));
    },
  });
  // spiral stair at the open end
  for (const u of units.filter((x) => x.i === x.n - 1)) {
    const su = Math.min(u.b + 0.062, hu - 0.08), sv = u.v1 - 0.05;
    const h = u.fh * (u.fl - 1) + u.y - Y0;
    f.cyl(f.b.m, su, Y0, sv, 0.008, h + 0.05, IRON, 6);
    const n = 9 * (u.fl - 1);
    for (let k = 0; k < n; k++) {
      const a = (k / 9) * Math.PI * 2;
      f.box(f.b.m, su + Math.cos(a) * 0.026, Y0 + ((k + 0.5) * h) / n, sv + Math.sin(a) * 0.026, 0.028, 0.006, 0.028, c.k('#5a6a70'));
    }
  }
}

// Plovdiv National Revival houses (Old Town): rough stone ground walls, a painted upper storey jutting out on curved
// struts, white painted window surrounds and a wave-shaped "yoke" eave line.
function buildPlovdiv(lot: Lot): void {
  const c = mk(lot, 15);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f4eedc');
  const stone = c.k('#a89e8c');
  row(c, {
    ground: rgb('#968c7a'), unitW: 0.4, weights: [1, 1.1, 0.92], depth: 0.5, setback: 0.32, base: 0,
    floors: () => 2,
    palette: [rgb('#2f5a94'), rgb('#c88a30'), rgb('#a8443a'), rgb('#3f7a68'), rgb('#8a5a84')],
    fh: 0.125,
    body: (cc, u) => {
      const gh = 0.11;
      f.rbox(sb, u.a + 0.01, u.v0, u.b - 0.01, u.v1 - 0.03, u.y, gh, stone);
      detail(f, () => {
        for (let k = 0; k < 9; k++) {
          const cell = (u.w - 0.05) / 3;
          const x = u.a + 0.025 + (k % 3) * cell + hash01(cc.seed + k, u.i, BAND + 65) * (cell - 0.032);
          const y = u.y + 0.008 + Math.floor(k / 3) * 0.03;
          fq(f, sb, x, x + 0.028, y, y + 0.017, u.v1 - 0.03 + 0.0018, cc.wc(shade(stone, 0.85 + 0.3 * hash01(k, u.i, BAND + 66))));
        }
      });
      archAt(cc, u.m, u.v1 - 0.03, 0.038, u.y, u.y + 0.095, white, false, 0, 0.004);
      archAt(cc, u.m, u.v1 - 0.03, 0.029, u.y, u.y + 0.086, cc.k('#5a3a24'), false, 0, 0.007);
      lantern(cc, u.m + 0.055, u.v1 - 0.016, u.y + 0.065);
      const y1 = u.y + gh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, u.fh, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      // curved struts carrying the jetty
      for (const x of [u.a + 0.02, u.b - 0.032]) {
        f.rbox(sb, x, u.v1 - 0.03, x + 0.012, u.v1 - 0.004, y1 - 0.016, 0.016, cc.wc(WOOD));
        f.rbox(sb, x, u.v1 - 0.03, x + 0.012, u.v1 - 0.018, y1 - 0.05, 0.034, cc.wc(WOOD));
      }
      // central bay pushes further
      const bw = u.w * 0.42;
      f.rbox(sb, u.m - bw / 2, u.v1, u.m + bw / 2, u.v1 + 0.05, y1, u.fh, u.col);
      for (const [x0, x1, vf, bays] of [[u.a, u.m - bw / 2, u.v1, 1], [u.m - bw / 2, u.m + bw / 2, u.v1 + 0.05, 2], [u.m + bw / 2, u.b, u.v1, 1]] as const) {
        const cw = (x1 - x0) / bays;
        for (let q = 0; q < bays; q++) {
          const x = x0 + (q + 0.5) * cw;
          const hw = Math.min(0.026, cw * 0.3);
          fq(f, sb, x - hw - 0.008, x + hw + 0.008, y1 + 0.026, y1 + 0.094, vf + 0.0018, white);
          pane(cc, x - hw, x + hw, y1 + 0.033, y1 + 0.087, vf - 0.0002, u.i * 13 + q + Math.round(x0 * 30) + u.row);
          archAt(cc, x, vf, hw + 0.008, y1 + 0.094, y1 + 0.111, white, false, 0, 0.003);
          detail(f, () => fq(f, sb, x - 0.002, x + 0.002, y1 + 0.033, y1 + 0.087, vf + 0.0065, white));
        }
      }
      fq(f, sb, u.a, u.m - bw / 2, y1 + 0.004, y1 + 0.013, u.v1 + 0.007, white);
      fq(f, sb, u.m + bw / 2, u.b, y1 + 0.004, y1 + 0.013, u.v1 + 0.007, white);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [y1 + 0.035], cc.seed + 6, { bays: 2, wFrac: 0.28, winH: 0.056, lit: cc.lit, sill: white, lintel: white });
    },
    roof: (cc, u) => {
      const y1 = u.y + 0.11 + u.fh;
      const vf = u.v1 + 0.05;
      // wavy crown over the bay
      const bw = u.w * 0.42;
      const prof: Pt[] = [[u.m - bw / 2, y1], [u.m + bw / 2, y1], [u.m + bw * 0.34, y1 + 0.028], [u.m + bw * 0.14, y1 + 0.052], [u.m, y1 + 0.072], [u.m - bw * 0.14, y1 + 0.052], [u.m - bw * 0.34, y1 + 0.028]];
      extrudeV(f, prof, vf - 0.03, vf + 0.004, u.col, white);
      archAt(cc, u.m, vf + 0.004, 0.016, y1 + 0.008, y1 + 0.04, white, false, 0, 0.003);
      f.rbox(sb, u.a, u.v0, u.b, vf - 0.031, y1, 0.012, white);
      f.hip(sb, u.m, y1 + 0.012, (u.v0 + u.v1) / 2, u.w, u.v1 - u.v0 + 0.02, 0.085, cc.k('#b0583c'));
      chimney(cc, u.a + 0.07, u.v0 + 0.1, y1 + 0.02, 0.085, white, 1);
    },
  });
}

// Buenos Aires "casa chorizo": one tall storey of ornate stucco to the street with French doors and a balustraded,
// urned parapet, then a long single file of rooms beside an open tiled patio with a vine pergola.
function buildChorizo(lot: Lot): void {
  const c = mk(lot, 16);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f2ecdc');
  row(c, {
    ground: rgb('#aaa294'), unitW: 0.42, depth: 0.66, setback: 0.2, base: 0.03, baseCol: rgb('#8a8274'), fh: 0.155,
    floors: () => 1,
    palette: [rgb('#e8d09a'), rgb('#e0b4a4'), rgb('#c8d4c0'), rgb('#d8c4a0'), rgb('#bccad8')],
    body: (cc, u) => {
      const left = u.i % 2 === 0;
      const front = u.v1 - 0.16;
      const split = u.a + u.w * 0.5;
      f.rbox(sb, u.a, front, u.b, u.v1, u.y, u.fh, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      // the long wing of rooms behind
      const wa = left ? u.a : split, wb = left ? split : u.b;
      f.rbox(sb, wa, u.v0, wb, front, u.y, u.fh - 0.025, cc.wc(shade(u.col, 0.93)), { top: cc.k('#b0583c') });
      const side = left ? 1 : 3;
      windowRows(f, wa, u.v0 + 0.02, wb, front - 0.02, side, [u.y + 0.016], cc.seed + u.i + u.row * 9, { bays: 4, wFrac: 0.4, winH: 0.076, lit: cc.lit, col: rgb('#4a6a58'), lintel: white });
      // patio
      const pa = left ? split + 0.005 : u.a + 0.005, pb = left ? u.b - 0.005 : split - 0.005;
      deck(f, pa, u.v0 + 0.02, pb, front - 0.002, u.y + 0.004, cc.k('#c87a54'));
      detail(f, () => {
        const n = 7;
        const dv = (front - u.v0 - 0.04) / n;
        for (let k = 0; k < n; k += 2) deck(f, pa + 0.02, u.v0 + 0.02 + k * dv, pb - 0.02, u.v0 + 0.02 + (k + 1) * dv, u.y + 0.006, cc.k('#e8dcc0'));
      });
      const pmid = (u.v0 + front) / 2;
      for (const x of [pa + 0.012, pb - 0.012]) for (const v of [pmid - 0.09, pmid + 0.09]) f.rbox(sb, x - 0.005, v - 0.005, x + 0.005, v + 0.005, u.y + 0.006, 0.11, cc.wc(WOOD));
      for (let k = 0; k < 5; k++) f.rbox(sb, pa + 0.004, pmid - 0.1 + k * 0.047, pb - 0.004, pmid - 0.088 + k * 0.047, u.y + 0.116, 0.008, cc.k(k % 2 ? '#4f8a3a' : '#7a5a3e'));
      f.rbox(sb, left ? u.b - 0.014 : u.a, u.v0, left ? u.b : u.a + 0.014, front - 0.004, u.y, 0.1, white);
      // street front: tall French doors
      for (let q = 0; q < 3; q++) {
        const x = u.a + ((q + 0.5) * u.w) / 3;
        const door = q === (left ? 2 : 0);
        fq(f, sb, x - 0.038, x + 0.038, u.y + 0.004, u.y + 0.125, u.v1 + 0.0025, white);
        if (door) {
          fq(f, sb, x - 0.026, x + 0.026, u.y + 0.004, u.y + 0.112, u.v1 + 0.005, cc.k('#4a3424'));
          lantern(cc, x + 0.046, u.v1 + 0.012, u.y + 0.09);
        } else {
          pane(cc, x - 0.024, x + 0.024, u.y + 0.014, u.y + 0.112, u.v1, u.i * 3 + q + u.row * 17);
          balconyRow(f, x - 0.038, x + 0.038, u.v1, u.y + 0.006, 0.024, white, IRON, true);
        }
        poly(f, sb, u.v1 + 0.0065, [[x - 0.04, u.y + 0.128], [x + 0.04, u.y + 0.128], [x, u.y + 0.148]], white);
      }
    },
    roof: (cc, u) => {
      const top = u.y + u.fh;
      f.rbox(sb, u.a, u.v1 - 0.03, u.b, u.v1 + 0.02, top, 0.016, white);
      f.rbox(sb, u.a + 0.004, u.v1 - 0.022, u.b - 0.004, u.v1 - 0.002, top + 0.016, 0.01, white);
      for (let k = 0; k < 9; k++) {
        const x = u.a + 0.02 + (k * (u.w - 0.04)) / 8;
        f.rbox(sb, x - 0.0055, u.v1 - 0.017, x + 0.0055, u.v1 - 0.007, top + 0.026, 0.032, white);
      }
      f.rbox(sb, u.a + 0.004, u.v1 - 0.022, u.b - 0.004, u.v1 - 0.002, top + 0.058, 0.01, white);
      for (const x of [u.a + 0.016, u.m, u.b - 0.016]) f.cyl(sb, x, top + 0.068, u.v1 - 0.012, 0.008, 0.02, white, 6, 0.014);
      deck(f, u.a + 0.004, u.v1 - 0.155, u.b - 0.004, u.v1 - 0.032, top + 0.004, cc.k('#8a7a6a'));
      detail(f, () => f.cyl(sb, u.doorU, top + 0.004, u.v1 - 0.1, 0.022, 0.04, cc.k('#9aa4a8'), 8));
    },
  });
}

// Asmara rationalist houses (1930s): pale ochre and terracotta render, a rounded corner drum with wrapping ribbon
// windows, thin concrete sun ledges, a vertical fin and flat roofs.
function buildAsmara(lot: Lot): void {
  const c = mk(lot, 17);
  const { f } = c;
  const sb = f.b.s;
  const cream = c.k('#f2ead4');
  row(c, {
    ground: rgb('#b4a68c'), unitW: 0.42, gap: 0.035, depth: 0.46, setback: 0.32,
    floors: (i, _n, r) => 2 + ((i + Math.floor(r * 2)) % 2),
    palette: [rgb('#e0b060'), rgb('#cf7a54'), rgb('#e8cc90'), rgb('#9cbcb0')],
    base: 0.024, baseCol: rgb('#8a7c68'), fh: 0.104,
    body: (cc, u) => {
      const h = u.fl * u.fh;
      const left = u.i % 2 === 0;
      const rad = Math.min(u.w * 0.27, 0.11);
      const du = left ? u.a + rad + 0.004 : u.b - rad - 0.004;
      const ba = left ? du : u.a, bb = left ? u.b : du;
      f.rbox(sb, ba, u.v0, bb, u.v1, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.72)) });
      // rounded stair drum, a storey taller
      f.cyl(sb, du, u.y, u.v1, rad, h + 0.06, cream, 14, rad, cc.wc(shade(cream, 0.85)));
      for (let k = 0; k < u.fl; k++) {
        const yk = u.y + k * u.fh;
        const n = 14;
        for (let q = 1; q < n / 2; q++) {
          const a0 = (q / n) * Math.PI * 2, a1 = ((q + 1) / n) * Math.PI * 2;
          const r2 = rad + 0.0035;
          const p0: Pt = [du + Math.cos(a0) * r2, u.v1 + Math.sin(a0) * r2], p1: Pt = [du + Math.cos(a1) * r2, u.v1 + Math.sin(a1) * r2];
          const on = cc.lit > 0 && hash01(cc.seed + q + k * 9, u.i, BAND + 67) < 0.5;
          f.quad(f.b.g, [p1[0], yk + 0.03, p1[1]], [p0[0], yk + 0.03, p0[1]], [p0[0], yk + 0.078, p0[1]], [p1[0], yk + 0.078, p1[1]], dayGlassTint(cc.k('#4a6070'), WARM_LIT, on, 0.15), on ? 0.5 : 0);
        }
        const x0 = left ? du + rad + 0.012 : u.a + 0.014, x1 = left ? u.b - 0.014 : du - rad - 0.012;
        windowRows(f, x0, u.v0, x1, u.v1, 0, [yk + 0.03], cc.seed + u.i + k * 5 + u.row * 3, { bays: 2, wFrac: 0.8, winH: 0.046, lit: cc.lit, col: rgb('#4a6070') });
        f.rbox(sb, x0 - 0.008, u.v1, x1 + 0.008, u.v1 + 0.034, yk + 0.082, 0.009, cream);
      }
      if (u.i === u.n - 1 && !left) return;
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, u.fl, u.fh, 0.03), cc.seed + 8, { bays: 2, wFrac: 0.4, winH: 0.046, lit: cc.lit });
    },
    roof: (cc, u) => {
      const left = u.i % 2 === 0;
      const rad = Math.min(u.w * 0.27, 0.11);
      const du = left ? u.a + rad + 0.004 : u.b - rad - 0.004;
      const top = u.y + u.fl * u.fh;
      f.cyl(sb, du, top + 0.06, u.v1, rad + 0.012, 0.012, cc.wc(shade(u.col, 0.9)), 14, rad + 0.012, cream);
      // vertical fin on the drum
      f.rbox(sb, du - 0.007, u.v1 + rad - 0.01, du + 0.007, u.v1 + rad + 0.022, u.y + 0.1, top + 0.11 - u.y - 0.1, cc.wc(shade(u.col, 1.05)));
      const fx = left ? u.b - u.w * 0.2 : u.a + u.w * 0.2;
      f.rbox(sb, fx - 0.03, u.v1, fx + 0.03, u.v1 + 0.008, u.y, 0.084, cream);
      fq(f, sb, fx - 0.021, fx + 0.021, u.y, u.y + 0.076, u.v1 + 0.0105, cc.k('#5a3a2c'));
      lantern(cc, fx + 0.04, u.v1 + 0.012, u.y + 0.055);
      parapetRing(f, left ? du + rad + 0.014 : u.a, left ? u.b : du - rad - 0.014, u.v0, u.v1, top, 0.026, u.col, cream);
      f.rbox(sb, u.m - 0.05, u.v0 + 0.06, u.m + 0.06, u.v0 + 0.17, top, 0.055, cream, { top: cc.wc(shade(u.col, 0.8)) });
      detail(f, () => palm(cc, fx, u.v1 + 0.16, 0.13));
    },
  });
}

// Napier Art Deco terrace (Emerson / Tennyson Street): low two-storey shopfront houses in pastels under one
// continuous street verandah, each with its own sunburst or zigzag parapet.
function buildNapier(lot: Lot): void {
  const c = mk(lot, 18);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f8f4e8');
  const accents = [rgb('#2f8a86'), rgb('#d8704a'), rgb('#7a6ab0'), rgb('#4a86b8'), rgb('#c8a030')];
  row(c, {
    ground: rgb('#a8a498'), unitW: 0.33, weights: [1, 1.25, 0.85], depth: 0.52, base: 0.014, baseCol: rgb('#8a867a'), fh: 0.108,
    floors: () => 2,
    palette: [rgb('#f4d8c0'), rgb('#cce4d4'), rgb('#f4e8b0'), rgb('#d8d0ec'), rgb('#f2c8c8')],
    body: (cc, u) => {
      const ac = cc.wc(accents[(u.i + Math.floor(cc.rr(4) * 5)) % 5]);
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, 2 * u.fh, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      pane(cc, u.a + 0.02, u.m - 0.032, u.y + 0.02, u.y + 0.076, u.v1, u.i * 3 + u.row);
      pane(cc, u.m + 0.032, u.b - 0.02, u.y + 0.02, u.y + 0.076, u.v1, u.i * 3 + 1 + u.row);
      fq(f, sb, u.m - 0.024, u.m + 0.024, u.y, u.y + 0.078, u.v1 + 0.0025, ac);
      // street verandah on posts
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.075, u.y + 0.09, 0.012, white, { top: ac });
      fq(f, sb, u.a + 0.002, u.b - 0.002, u.y + 0.093, u.y + 0.099, u.v1 + 0.077, ac);
      f.cyl(f.b.m, u.a + 0.012, Y0, u.v1 + 0.066, 0.004, u.y + 0.09 - Y0, IRON, 5);
      lantern(cc, u.m, u.v1 + 0.04, u.y + 0.07);
      windowRows(f, u.a + 0.02, u.v0, u.b - 0.02, u.v1, 0, [u.y + u.fh + 0.022], cc.seed + u.i + u.row * 5, { bays: 3, wFrac: 0.66, winH: 0.058, lit: cc.lit, sill: white, lintel: white, mullion: white });
      for (const x of [u.a + 0.009, u.b - 0.009]) f.rbox(sb, x - 0.007, u.v1, x + 0.007, u.v1 + 0.009, u.y + 0.103, 2 * u.fh - 0.103, ac);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, 2, u.fh, 0.03), cc.seed + 7, { bays: 2, wFrac: 0.28, winH: 0.048, lit: cc.lit });
    },
    roof: (cc, u) => {
      const ac = cc.wc(accents[(u.i + Math.floor(cc.rr(4) * 5)) % 5]);
      const top = u.y + 2 * u.fh;
      const v0 = u.v1 - 0.022, v1 = u.v1 + 0.006;
      deck(f, u.a, u.v0, u.b, v0, top + 0.004, cc.k('#8a5c4c'));
      f.rbox(sb, u.a + 0.001, v0, u.b - 0.001, v1, top, 0.022, u.col, { top: white });
      const y = top + 0.022, w = u.w / 2 - 0.012;
      const kind = u.i % 3;
      if (kind === 0) {
        extrudeV(f, [[u.m - w * 0.7, y], [u.m + w * 0.7, y], [u.m + w * 0.5, y + 0.052], [u.m, y + 0.085], [u.m - w * 0.5, y + 0.052]], v0, v1, u.col, white);
        for (let k = 0; k < 5; k++) {
          const a = ((k + 0.5) / 5) * Math.PI;
          const dx = Math.cos(a) * w * 0.46, dy = Math.sin(a) * 0.05;
          poly(f, sb, v1 + 0.0025, [[u.m - 0.006, y + 0.008], [u.m + 0.006, y + 0.008], [u.m + dx, y + 0.008 + dy]], ac);
        }
      } else if (kind === 1) {
        for (let k = 0; k < 4; k++) {
          const x = u.m - w + (k * 2 * w) / 4;
          extrudeV(f, [[x + 0.002, y], [x + w / 2 - 0.002, y], [x + w / 4, y + 0.062]], v0, v1, u.col, white);
          poly(f, sb, v1 + 0.0025, [[x + w * 0.14, y + 0.006], [x + w * 0.36, y + 0.006], [x + w / 4, y + 0.032]], ac);
        }
      } else {
        f.rbox(sb, u.m - w * 0.66, v0, u.m + w * 0.66, v1, y, 0.03, u.col, { top: white });
        f.rbox(sb, u.m - w * 0.36, v0, u.m + w * 0.36, v1, y + 0.03, 0.028, u.col, { top: white });
        f.rbox(sb, u.m - w * 0.12, v0, u.m + w * 0.12, v1, y + 0.058, 0.04, ac, { top: white });
        for (const dy of [0.008, 0.019]) fq(f, sb, u.m - w * 0.56, u.m + w * 0.56, y + dy, y + dy + 0.005, v1 + 0.0025, ac);
      }
      chimney(cc, u.b - 0.05, u.v0 + 0.08, top, 0.065, cc.wc(u.col), 2);
    },
  });
}

// Brighton Regency bow-front houses: cream stucco or black glazed tiles, full-height curved bays, and first-floor iron
// verandahs under concave tent roofs painted verdigris.
function buildBrighton(lot: Lot): void {
  const c = mk(lot, 19);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#f8f4e6');
  const verdigris = c.k('#5fa890');
  row(c, {
    ground: rgb('#a9a598'), unitW: 0.34, depth: 0.5, setback: 0.34, base: 0.034, baseCol: rgb('#c4bca8'), fh: 0.108,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#f0e4c4'), rgb('#3a3e46'), rgb('#eed8b0'), rgb('#f4eee0'), rgb('#c8dcd8')],
    body: (cc, u) => {
      const h = u.fl * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      const flip = u.i % 2 === 1;
      const bc = u.a + u.w * (flip ? 0.66 : 0.34), bw = u.w * 0.6;
      bayStack(f, bc, u.v1, u.y, u.fl, u.fh, bw, 0.062, u.col, white, white, cc.lit, cc.seed + u.i * 7 + u.row);
      const d = u.a + u.w * (flip ? 0.2 : 0.8);
      f.rbox(sb, d - 0.03, u.v1, d + 0.03, u.v1 + 0.008, u.y, 0.08, white);
      fq(f, sb, d - 0.021, d + 0.021, u.y, u.y + 0.072, u.v1 + 0.0105, cc.k(['#c83a30', '#2f5aa0', '#e0a820'][u.i % 3]));
      archAt(cc, d, u.v1, 0.022, u.y + 0.084, u.y + 0.104, cc.k('#4a5a68'), true, u.i, 0.004);
      steps(cc, d, 0.033, u.v1 + 0.012, 0.034, 2, rgb('#d8d0bc'));
      lantern(cc, d + 0.038, u.v1 + 0.012, u.y + 0.05);
      for (let k = 1; k < u.fl; k++) windowRows(f, d - 0.046, u.v0, d + 0.046, u.v1, 0, [u.y + k * u.fh + 0.024], cc.seed + u.i * 3 + k, { bays: 1, wFrac: 0.56, winH: 0.064, lit: cc.lit, sill: white, lintel: white });
      // verandah across the first floor with a concave tent roof
      const yk = u.y + u.fh;
      const vo = u.v1 + 0.085;
      f.rbox(sb, u.a + 0.006, u.v1 + 0.066, u.b - 0.006, vo, yk - 0.004, 0.008, white);
      detail(f, () => {
        f.rbox(f.b.m, u.a + 0.006, vo - 0.003, u.b - 0.006, vo, yk + 0.028, 0.004, IRON);
        for (let q = 0; q <= 12; q++) {
          const x = u.a + 0.008 + (q * (u.w - 0.016)) / 12;
          fq(f, f.b.m, x - 0.0012, x + 0.0012, yk + 0.004, yk + 0.028, vo - 0.004, IRON);
        }
      });
      for (const x of [u.a + 0.01, u.b - 0.01]) f.rbox(f.b.m, x - 0.002, vo - 0.0065, x + 0.002, vo - 0.0025, yk + 0.004, u.fh - 0.028, IRON);
      const ry = yk + u.fh - 0.006;
      const vm = u.v1 + 0.068;
      f.quad(sb, [u.a + 0.006, ry - 0.012, vm], [u.b - 0.006, ry - 0.012, vm], [u.b - 0.006, ry + 0.016, u.v1 + 0.04], [u.a + 0.006, ry + 0.016, u.v1 + 0.04], verdigris);
      f.quad(sb, [u.a + 0.006, ry - 0.02, vo + 0.008], [u.b - 0.006, ry - 0.02, vo + 0.008], [u.b - 0.006, ry - 0.012, vm], [u.a + 0.006, ry - 0.012, vm], cc.wc(shade(verdigris, 1.12)));
      const top = u.y + h;
      f.rbox(sb, u.a, u.v1 - 0.016, u.b, u.v1 + 0.008, top, 0.012, white);
      parapetRing(f, u.a, u.b, u.v0, u.v1 - 0.018, top, 0.03, u.col, white);
      gableU(f, u.a + 0.014, u.b - 0.014, u.v0 + 0.03, u.v1 - 0.05, top + 0.004, 0.06, cc.k('#6a7078'), 0.008);
      chimney(cc, u.a + 0.05, (u.v0 + u.v1) / 2, top, 0.11, cc.wc(u.col), 3, 0.05);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, u.fl, u.fh, 0.028), cc.seed + 2, { bays: 2, wFrac: 0.26, winH: 0.056, lit: cc.lit });
    },
  });
}

// Lancashire mill-town terrace: plain red brick two-up two-downs, slate roofs, big shared chimney stacks full of pots,
// back-yard walls with privies and washing across the back lane.
function buildLancashire(lot: Lot): void {
  const c = mk(lot, 20);
  const { f } = c;
  const sb = f.b.s;
  const sill = c.k('#d4ccb8');
  const brickD = c.k('#8a4236');
  row(c, {
    ground: rgb('#8c8880'), unitW: 0.22, depth: 0.34, setback: 0.2,
    floors: () => 2,
    palette: [rgb('#a8503e'), rgb('#9c4838'), rgb('#b05a44')],
    base: 0.02, baseCol: rgb('#77736a'), fh: 0.095,
    win: { h: 0.05, w: 0.54, bays: () => 1, sill: rgb('#d4ccb8'), lintel: rgb('#d4ccb8') },
    door: { w: 0.044, h: 0.072, col: rgb('#3f5a48'), frame: rgb('#d4ccb8'), steps: 1, pos: (u) => (u.i % 2 ? 0.74 : 0.26) },
    roof: (cc, u) => {
      const tints = ['#3f6a52', '#8a2f2a', '#2f4a78', '#5a5a60'];
      const d = u.doorU;
      fq(f, sb, d - 0.019, d + 0.019, u.y + 0.004, u.y + 0.07, u.v1 + 0.0185, cc.k(tints[(u.i + Math.floor(cc.rr(3) * 4)) % 4]));
      const rh = 0.09;
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, cc.k('#5c626e'), 0.018, u.col);
      const vm = (u.v0 + u.v1) / 2;
      f.rbox(sb, u.a + 0.001, vm - 0.006, u.b - 0.001, vm + 0.006, u.top + rh - 0.003, 0.01, cc.k('#a8503e'));
      // party-wall stack with four pots
      const x = u.a + 0.03;
      f.rbox(sb, x - 0.022, vm - 0.022, x + 0.022, vm + 0.022, u.top + rh * 0.55, 0.095, brickD, { top: sill });
      detail(f, () => {
        for (const [du, dv] of [[-0.011, -0.01], [0.011, -0.01], [-0.011, 0.01], [0.011, 0.01]]) f.cyl(sb, x + du, u.top + rh * 0.55 + 0.095, vm + dv, 0.0065, 0.022, cc.k('#c87850'), 5);
      });
      // rear outrigger and yard
      const yb = Math.max(u.v0 - 0.13, -cc.hv + 0.035);
      const out = Math.min(0.09, u.v0 - yb - 0.012);
      f.rbox(sb, u.a + 0.002, u.v0 - out, u.a + u.w * 0.5, u.v0, Y0, 0.11, u.col, { top: cc.k('#5c626e') });
      if (u.v0 - out - yb > 0.004) f.rbox(sb, u.a + 0.002, yb, u.a + 0.014, u.v0 - out, Y0, 0.05, brickD);
      f.rbox(sb, u.a + 0.002, yb - 0.012, u.b - 0.002, yb, Y0, 0.05, brickD);
      f.rbox(sb, u.b - 0.06, yb, u.b - 0.012, yb + 0.045, Y0, 0.065, brickD, { top: cc.k('#5c626e') });
      laundry(cc, u.a + u.w * 0.52, u.b - 0.006, u.v0 - 0.035, 0.085, u.i);
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      if (u.i === 0) lampPost(f, u.a + 0.02, u.v1 + 0.14, Y0, 0.13, cc.lit > 0);
      detail(f, () => fq(f, sb, u.doorU - 0.025, u.doorU + 0.025, Y0, Y0 + 0.012, u.v1 + 0.042, sill));
    },
  });
}

// Port of Spain gingerbread houses (Queen's Park Savannah): tall steep cross-gables dripping with white fretwork
// bargeboards and finials, deep verandahs on turned posts, one with a pointed turret.
function buildGingerbread(lot: Lot): void {
  const c = mk(lot, 21);
  const { f } = c;
  const sb = f.b.s;
  const white = c.k('#fbf8ee');
  row(c, {
    ground: rgb('#8ca070'), unitW: 0.42, gap: 0.05, depth: 0.4, setback: 0.36,
    floors: () => 2,
    palette: [rgb('#f0d890'), rgb('#e8a8b4'), rgb('#a8d0c0'), rgb('#c0b4e0'), rgb('#f0b888')],
    base: 0.045, baseCol: rgb('#b0a490'), fh: 0.105,
    win: { h: 0.064, w: 0.34, bays: () => 3, sill: rgb('#fbf8ee'), lintel: rgb('#fbf8ee') },
    door: { w: 0.048, h: 0.08, col: rgb('#6a3a2c'), frame: rgb('#fbf8ee'), pos: () => 0.5, steps: 3 },
    roof: (cc, u) => {
      const roof = cc.k(u.i % 2 ? '#8a3a34' : '#4a6a78');
      const rh = 0.17;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.top, 0.01, white);
      const y = u.top + 0.01;
      gableU(f, u.a + 0.01, u.b - 0.01, u.v0, u.v1, y, rh * 0.7, roof, 0.012, u.col);
      const gw = u.w * 0.56;
      const gm = u.i % 2 ? u.b - gw / 2 - 0.008 : u.a + gw / 2 + 0.008;
      const vm = (u.v0 + u.v1) / 2;
      gableV(f, gm - gw / 2, gm + gw / 2, vm, u.v1 + 0.006, y + 0.004, rh, roof, u.col, 0.02);
      const vf = u.v1 + 0.026;
      archAt(cc, gm, vf, 0.024, y + 0.028, y + 0.09, white, false, 0, 0.003);
      archAt(cc, gm, vf, 0.016, y + 0.034, y + 0.082, cc.k('#4a5a6a'), true, u.i, 0.006);
      // fretwork bargeboards
      for (const s of [-1, 1]) {
        const x0 = gm + s * (gw / 2);
        const q0: [number, number, number] = [x0, y + 0.004, vf + 0.004], q1: [number, number, number] = [gm, y + 0.004 + rh, vf + 0.004];
        const q2: [number, number, number] = [gm, y + rh - 0.014, vf + 0.004], q3: [number, number, number] = [x0 - s * 0.012, y + 0.004, vf + 0.004];
        if (s > 0) f.quad(sb, q3, q0, q1, q2, white);
        else f.quad(sb, q0, q3, q2, q1, white);
        detail(f, () => {
          for (let k = 1; k < 7; k++) {
            const t = k / 7;
            const x = x0 + (gm - x0) * t, yy = y + 0.004 + rh * t - 0.012;
            poly(f, sb, vf + 0.0065, [[x, yy - 0.018], [x + 0.006, yy - 0.002], [x - 0.006, yy - 0.002]], white);
          }
        });
      }
      f.cyl(sb, gm, y + rh - 0.006, vf - 0.006, 0.006, 0.055, white, 5, 0.001);
      // verandah
      const vo = u.v1 + 0.09;
      const ey = u.y + u.fh;
      pent(f, u.a, u.b, u.v1, ey + 0.012, vo + 0.008, 0.028, roof);
      f.rbox(sb, u.a, vo - 0.006, u.b, vo + 0.002, ey - 0.028, 0.008, white);
      for (const q of [0.04, 0.32, 0.68, 0.96]) f.rbox(sb, u.a + u.w * q - 0.004, vo - 0.006, u.a + u.w * q + 0.004, vo + 0.002, Y0, ey - 0.028 - Y0, white);
      detail(f, () => {
        for (let k = 0; k < 14; k++) {
          const x = u.a + ((k + 0.5) * u.w) / 14;
          poly(f, sb, vo + 0.0045, [[x, ey - 0.042], [x + 0.008, ey - 0.028], [x - 0.008, ey - 0.028]], white);
        }
      });
      if (u.i % 2 === 0) {
        const tu = u.b - 0.075, tv = u.v1 - 0.07;
        f.cyl(sb, tu, y, tv, 0.056, 0.1, u.col, 8, 0.056);
        pane(cc, tu - 0.018, tu + 0.018, y + 0.04, y + 0.08, tv + 0.052, u.i + 50);
        f.cyl(sb, tu, y + 0.1, tv, 0.072, 0.13, roof, 8, 0);
        f.cyl(f.b.m, tu, y + 0.22, tv, 0.004, 0.04, IRON, 4, 0.001);
      }
    },
    extra: (cc, u) => {
      if (u.row === 0) detail(f, () => shrub(f, u.a + 0.03, u.v1 + 0.16, 0.03, cc.k('#d8486a'), 0.045, Y0));
    },
  });
}

// Macau pastel arcade houses (Largo do Senado): arcaded ground floor, mint and butter-yellow stucco with white
// mouldings, round-headed windows with green shutters, over a black-and-white wave mosaic pavement.
function buildMacau(lot: Lot): void {
  const c = mk(lot, 22);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  const white = c.k('#fbf7ea');
  row(c, {
    ground: rgb('#dcd8cc'), unitW: 0.36, weights: [1, 1.15, 0.9], depth: 0.5, setback: 0.34, base: 0,
    floors: (_i, _n, r) => (r > 0.55 ? 3 : 2),
    palette: [rgb('#a8dcc0'), rgb('#f6dc80'), rgb('#f0b0a0'), rgb('#b0cce8'), rgb('#f4ead0')],
    fh: 0.11,
    body: (cc, u) => {
      const gh = 0.125, way = 0.075;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - way, u.y, gh, cc.wc(shade(u.col, 0.8)));
      for (const q of [0.28, 0.72]) {
        const x = u.a + u.w * q;
        fq(f, sb, x - 0.033, x + 0.033, u.y, u.y + 0.09, u.v1 - way + 0.0025, cc.k('#4a3a30'));
        pane(cc, x - 0.022, x + 0.022, u.y + 0.025, u.y + 0.08, u.v1 - way + 0.001, u.i * 5 + Math.round(q * 4) + u.row);
      }
      lantern(cc, u.m, u.v1 - way + 0.013, u.y + 0.08);
      // two round arches in the street face
      const n = 2, bw = u.w / n;
      for (let q = 0; q <= n; q++) {
        const x = Math.min(u.b - 0.011, Math.max(u.a + 0.011, u.a + q * bw));
        f.rbox(sb, x - 0.011, u.v1 - 0.022, x + 0.011, u.v1 - 0.001, u.y, gh - 0.014, white);
      }
      for (let q = 0; q < n; q++) {
        const xa = u.a + q * bw + 0.02, xb = u.a + (q + 1) * bw - 0.02, xm = (xa + xb) / 2;
        const yt = u.y + gh - 0.014, hw = (xb - xa) / 2;
        for (let k = 0; k < 6; k++) {
          const a0 = (k / 6) * Math.PI, a1 = ((k + 1) / 6) * Math.PI;
          const p0: Pt = [xm + Math.cos(a0) * hw, yt - 0.056 + Math.sin(a0) * 0.05], p1: Pt = [xm + Math.cos(a1) * hw, yt - 0.056 + Math.sin(a1) * 0.05];
          poly(f, sb, u.v1 - 0.003, [[p1[0], p1[1]], [p0[0], p0[1]], [p0[0], yt], [p1[0], yt]], white);
        }
      }
      f.rbox(sb, u.a, u.v1 - way, u.b, u.v1 + 0.001, u.y + gh - 0.014, 0.014, white);
      const y1 = u.y + gh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, (u.fl - 1) * u.fh + 0.02, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.014, y1, 0.012, white);
      for (let k = 0; k < u.fl - 1; k++) {
        const yk = y1 + k * u.fh;
        for (let q = 0; q < 3; q++) {
          const x = u.a + ((q + 0.5) * u.w) / 3;
          archAt(cc, x, u.v1, 0.03, yk + 0.02, yk + 0.099, white, false, 0, 0.0025);
          archAt(cc, x, u.v1, 0.022, yk + 0.024, yk + 0.09, cc.k('#4a5a68'), true, u.i * 9 + q + k * 3 + u.row, 0.005);
          for (const s of [-1, 1]) fq(f, sb, x + s * 0.032 - 0.006, x + s * 0.032 + 0.006, yk + 0.024, yk + 0.07, u.v1 + 0.0075, cc.k('#2f7a58'));
        }
        if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [yk + 0.028], cc.seed + k, { bays: 2, wFrac: 0.28, winH: 0.054, lit: cc.lit, sill: white, lintel: white });
      }
    },
    roof: (cc, u) => {
      const top = u.y + 0.125 + (u.fl - 1) * u.fh + 0.02;
      f.rbox(sb, u.a, u.v1 - 0.02, u.b, u.v1 + 0.016, top, 0.014, white);
      const y = top + 0.014;
      extrudeV(f, [[u.m - u.w * 0.28, y], [u.m + u.w * 0.28, y], [u.m + u.w * 0.16, y + 0.04], [u.m, y + 0.056], [u.m - u.w * 0.16, y + 0.04]], u.v1 - 0.018, u.v1, u.col, white);
      f.cyl(f.b.m, u.m, y + 0.056, u.v1 - 0.009, 0.006, 0.022, white, 5, 0.001);
      f.hip(sb, u.m, top, (u.v0 + u.v1 - 0.02) / 2, u.w - 0.006, u.v1 - 0.022 - u.v0, 0.07, cc.k(u.i % 2 ? '#c4643e' : '#b05034'));
    },
  });
  // wave mosaic
  const z0 = hv - 0.2, z1 = hv - 0.04;
  detail(f, () => {
    const L = -hu + 0.04, R = hu - 0.04;
    const n = Math.round((R - L) / 0.08);
    const w = (R - L) / n;
    for (let band = 0; band < 2; band++) {
      const zm = z0 + 0.04 + band * ((z1 - z0) / 2);
      for (let i = 0; i < n; i++) {
        const x = L + i * w;
        const y = Y0 + 0.004;
        const lift = i % 2 ? 0.02 : -0.02;
        f.quad(sb, [x, y, zm - lift + 0.012], [x + w, y, zm + lift + 0.012], [x + w, y, zm + lift - 0.012], [x, y, zm - lift - 0.012], c.k('#3a3c42'));
      }
    }
  });
}

// Milan "casa di ringhiera": a horseshoe block of ochre plaster around a shared court, with continuous iron-railed
// galleries on every floor facing in, and a low terracotta roof on each wing.
function buildRinghiera(lot: Lot): void {
  const c = mk(lot, 23);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  ground(c, rgb('#aca494'));
  const cols = ['#e0b058', '#d89060', '#e4c478', '#c87c5c'];
  const wall = c.k(cols[Math.floor(c.rr(1) * 4)]);
  const trim = c.k('#f0e6c8');
  const tile = c.k('#b4563a');
  const slab = c.k('#a8a294');
  const units = hu > 0.8 ? 2 : 1;
  const uw = (2 * hu - 0.08) / units;
  for (let q = 0; q < units; q++) {
    const a = -hu + 0.04 + q * uw, b = a + uw - (units > 1 && q === 0 ? 0.04 : 0);
    const v0 = -hv + 0.05, v1 = hv - 0.14;
    const wing = 0.19, back = 0.21;
    const fl = 3 + ((q + Math.floor(c.rr(2) * 2)) % 2);
    const fh = 0.1;
    const h = fl * fh;
    f.rbox(sb, a, v0, b, v0 + back, Y0, h + 0.03, wall);
    f.rbox(sb, a, v0 + back, a + wing, v1, Y0, h, c.wc(shade(wall, 0.94)));
    f.rbox(sb, b - wing, v0 + back, b, v1, Y0, h, c.wc(shade(wall, 0.94)));
    const ia = a + wing, ib = b - wing, iv = v0 + back;
    for (let k = 0; k < fl; k++) {
      const y = Y0 + k * fh + 0.022;
      windowRows(f, ia, v0, ib, iv, 0, [y], c.seed + q * 40 + k, { bays: Math.max(2, Math.round((ib - ia) / 0.1)), wFrac: 0.42, winH: 0.062, lit: c.lit, lintel: rgb('#f0e6c8') });
      windowRows(f, a, iv, ia, v1, 1, [y], c.seed + q * 40 + k + 11, { bays: 4, wFrac: 0.36, winH: 0.062, lit: c.lit });
      windowRows(f, ib, iv, b, v1, 3, [y], c.seed + q * 40 + k + 23, { bays: 4, wFrac: 0.36, winH: 0.062, lit: c.lit });
      windowRows(f, a, v0 + back, a + wing, v1, 0, [y], c.seed + q * 40 + k + 31, { bays: 1, wFrac: 0.5, winH: 0.062, lit: c.lit, lintel: rgb('#f0e6c8'), sill: rgb('#f0e6c8') });
      windowRows(f, b - wing, v0 + back, b, v1, 0, [y], c.seed + q * 40 + k + 37, { bays: 1, wFrac: 0.5, winH: 0.062, lit: c.lit, lintel: rgb('#f0e6c8'), sill: rgb('#f0e6c8') });
      if (q === units - 1) windowRows(f, a, v0, b, v1, 1, [y], c.seed + k + 51, { bays: 4, wFrac: 0.3, winH: 0.056, lit: c.lit });
      if (k > 0) {
        const gy = Y0 + k * fh;
        const d = 0.04;
        f.rbox(sb, ia, iv, ib, iv + d, gy, 0.008, slab);
        f.rbox(sb, ia, iv + d, ia + d, v1, gy, 0.008, slab);
        f.rbox(sb, ib - d, iv + d, ib, v1, gy, 0.008, slab);
        f.rbox(f.b.m, ia + d, iv + d - 0.003, ib - d, iv + d, gy + 0.03, 0.005, IRON);
        f.rbox(f.b.m, ia + d - 0.003, iv + d, ia + d, v1, gy + 0.03, 0.005, IRON);
        f.rbox(f.b.m, ib - d, iv + d, ib - d + 0.003, v1, gy + 0.03, 0.005, IRON);
        detail(f, () => {
          for (let v = iv + 0.06; v < v1 - 0.01; v += 0.05) {
            f.rbox(f.b.m, ia + d - 0.003, v, ia + d, v + 0.004, gy + 0.008, 0.022, IRON);
            f.rbox(f.b.m, ib - d, v, ib - d + 0.003, v + 0.004, gy + 0.008, 0.022, IRON);
          }
        });
      }
    }
    f.rbox(sb, a, v0, b, v0 + back + 0.012, Y0 + h + 0.03, 0.012, trim);
    gableU(f, a, b, v0, v0 + back, Y0 + h + 0.042, 0.075, tile, 0.01, wall);
    for (const [x0, x1] of [[a, a + wing], [b - wing, b]]) {
      f.rbox(sb, x0, v0 + back + 0.014, x1, v1 + 0.012, Y0 + h, 0.012, trim);
      gableV(f, x0, x1, v0 + back + 0.026, v1, Y0 + h + 0.012, 0.06, tile, wall, 0.012);
    }
    // gate wall with an arched carriage door closes the court
    const gm = (ia + ib) / 2;
    f.rbox(sb, ia + 0.004, v1 - 0.03, ib - 0.004, v1 - 0.006, Y0, 0.12, wall, { top: trim });
    archAt(c, gm, v1 - 0.006, 0.05, Y0, Y0 + 0.102, trim, false, 0, 0.004);
    archAt(c, gm, v1 - 0.006, 0.039, Y0, Y0 + 0.091, c.k('#4a3424'), false, 0, 0.007);
    lantern(c, gm + 0.066, v1 + 0.008, Y0 + 0.08);
    lantern(c, gm, iv + 0.05, Y0 + 0.09);
    chimney(c, a + 0.07, v0 + 0.07, Y0 + h + 0.05, 0.09, wall);
    detail(f, () => {
      shrub(f, gm - 0.03, (iv + v1) / 2, 0.028, LEAF, 0.06, Y0);
      f.cyl(sb, gm + 0.05, Y0, iv + 0.12, 0.018, 0.025, c.k('#8a8478'), 8);
    });
  }
}

// Zanzibar Stone Town merchant row: weathered coral-stone lime plaster, long stone "baraza" benches, heavy carved
// arched doors, latticed timber oriels on brackets and rusty corrugated-iron roofs.
function buildZanzibar(lot: Lot): void {
  const c = mk(lot, 24);
  const { f } = c;
  const sb = f.b.s;
  const carved = c.k('#5a3822');
  const lime = c.k('#e8e0cc');
  row(c, {
    ground: rgb('#c0b090'), unitW: 0.36, weights: [1, 1.2, 0.85], depth: 0.52, setback: 0.3, base: 0,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#ece6d4'), rgb('#ddd0b0'), rgb('#e8dcc8'), rgb('#d4c4a4')],
    fh: 0.103,
    win: { h: 0.06, w: 0.3, bays: (u) => (u.w > 0.32 ? 3 : 2), ground: false, lintel: rgb('#8a6a48'), sill: rgb('#8a6a48') },
    door: { w: 0.066, h: 0.09, col: rgb('#5a3822'), frame: rgb('#c8a868'), arched: true, pos: (u) => (u.i % 2 ? 0.68 : 0.32), lantern: false },
    roof: (cc, u) => {
      const d = u.doorU;
      detail(f, () => {
        fq(f, sb, d - 0.002, d + 0.002, u.y, u.y + 0.066, u.v1 + 0.012, cc.k('#c8a868'));
        for (const s of [-0.017, 0.017]) for (let k = 0; k < 4; k++) fq(f, sb, d + s - 0.004, d + s + 0.004, u.y + 0.01 + k * 0.015, u.y + 0.018 + k * 0.015, u.v1 + 0.012, cc.k('#d8b048'));
      });
      lantern(cc, d + 0.056, u.v1 + 0.012, u.y + 0.08);
      // baraza benches either side of the door
      for (const [x0, x1] of [[u.a + 0.01, d - 0.05], [d + 0.05, u.b - 0.01]]) {
        if (x1 - x0 > 0.03) f.rbox(sb, x0, u.v1 + 0.007, x1, u.v1 + 0.05, Y0, 0.035, lime, { top: cc.wc(rgb('#b0a488')) });
        if (x1 - x0 > 0.07) pane(cc, (x0 + x1) / 2 - 0.02, (x0 + x1) / 2 + 0.02, u.y + 0.045, u.y + 0.09, u.v1, u.i * 6 + Math.round(x0 * 10) + u.row);
      }
      // latticed oriel on brackets
      const oy = u.y + u.fh * 1 + 0.008;
      const om = u.doorU > u.m ? u.a + u.w * 0.36 : u.a + u.w * 0.64;
      const ow = u.w * 0.5;
      const oh = u.fh * 0.9;
      f.rbox(sb, om - ow / 2, u.v1 + 0.007, om + ow / 2, u.v1 + 0.062, oy, oh, carved);
      windowRows(f, om - ow / 2, u.v1 + 0.007, om + ow / 2, u.v1 + 0.062, 0, [oy + 0.028], cc.seed + u.i * 3, { bays: 3, wFrac: 0.74, winH: 0.046, lit: cc.lit, col: rgb('#3a2c24') });
      detail(f, () => {
        for (let k = 1; k < 10; k++) {
          const x = om - ow / 2 + (k * ow) / 10;
          fq(f, sb, x - 0.0014, x + 0.0014, oy + 0.028, oy + 0.074, u.v1 + 0.069, cc.k('#a87c50'));
        }
        for (const x of [om - ow / 2 + 0.012, om + ow / 2 - 0.012]) f.rbox(sb, x - 0.006, u.v1, x + 0.006, u.v1 + 0.045, oy - 0.022, 0.022, carved);
      });
      pent(f, om - ow / 2 - 0.012, om + ow / 2 + 0.012, u.v1, oy + oh + 0.03, u.v1 + 0.08, 0.03, cc.k('#8a5c44'));
      const top = u.top;
      parapetRing(f, u.a, u.b, u.v0, u.v1, top, 0.022, u.col, lime);
      const rust = cc.k(u.i % 2 ? '#a86844' : '#8a7a70');
      gableU(f, u.a + 0.02, u.b - 0.02, u.v0 + 0.03, u.v1 - 0.05, top + 0.004, 0.075, rust, 0.02);
      detail(f, () => {
        // weather streaks
        for (let k = 0; k < 4; k++) {
          const x = u.a + 0.02 + hash01(cc.seed + k, u.i, BAND + 68) * (u.w - 0.05);
          fq(f, sb, x, x + 0.007, top - 0.07, top - 0.004, u.v1 + 0.0015, cc.wc(shade(u.col, 0.82)));
        }
      });
    },
  });
}

// Valparaiso hill houses (Cerro Alegre): corrugated-iron cladding in loud colours, steep little gables, each house
// higher than the last up a retaining wall, a public stair and an "ascensor" funicular car at the side.
function buildValpo(lot: Lot): void {
  const c = mk(lot, 25);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  ground(c, rgb('#a0967e'));
  const white = c.k('#f4f0e4');
  const cols = ['#e8b020', '#d8483a', '#2f8ab8', '#5a9a50', '#a85aa0', '#e8782a'];
  const tiers = hv > 0.8 ? 3 : 2;
  const L = -hu + 0.03, R = hu - 0.17;
  const n = Math.max(2, Math.round((R - L) / 0.3));
  const w = (R - L) / n;
  const dz = (2 * hv - 0.12) / tiers;
  const off = Math.floor(c.rr(1) * 6);
  for (let t = 0; t < tiers; t++) {
    const base = 0.012 + (tiers - 1 - t) * 0.13;
    const v0 = -hv + 0.04 + t * dz, v1 = v0 + dz - 0.1;
    // retaining terrace
    f.rbox(sb, L, v0, R, v0 + dz - 0.04, Y0, base, c.k(t % 2 ? '#8a8070' : '#968c7c'), { top: c.k('#b0a690') });
    for (let i = 0; i < n; i++) {
      const a = L + i * w + 0.008, b = L + (i + 1) * w - 0.008, m = (a + b) / 2;
      const col = c.k(cols[(off + i + t * 2) % 6]);
      const r = c.rr(12 + i + t * 8);
      const fl = r > 0.55 ? 2 : 1;
      const y = Y0 + base;
      const h = 0.1 * fl + 0.02;
      const front = v1 - (i % 2 ? 0.035 : 0);
      f.rbox(sb, a, v0 + 0.02, b, front, y, h, col);
      detail(f, () => {
        for (let k = 1; k < 12; k++) {
          const x = a + (k * (b - a)) / 12;
          fq(f, sb, x - 0.0016, x + 0.0016, y + 0.004, y + h - 0.004, front + 0.0016, c.wc(shade(col, 0.82)));
        }
      });
      const s = c.seed + i * 17 + t * 71;
      windowRows(f, a, v0, b, front, 0, rowYs(y, fl, 0.1, 0.035), s, { bays: 2, wFrac: 0.48, winH: 0.052, lit: c.lit, sill: rgb('#f4f0e4'), lintel: rgb('#f4f0e4') });
      if (i === n - 1) windowRows(f, a, v0 + 0.02, b, front, 1, rowYs(y, fl, 0.1, 0.035), s + 3, { bays: 2, wFrac: 0.26, winH: 0.048, lit: c.lit });
      for (const x of [a + 0.005, b - 0.005]) fq(f, sb, x - 0.005, x + 0.005, y, y + h, front + 0.0065, white);
      const roof = c.k((i + t) % 2 ? '#7a8288' : '#a85a44');
      if ((i + t) % 3 === 2) {
        gableU(f, a - 0.004, b + 0.004, v0 + 0.02, front, y + h, 0.08, roof, 0.016, col);
        f.rbox(sb, m - 0.035, front - 0.07, m + 0.035, front - 0.015, y + h + 0.012, 0.055, col);
        pane(c, m - 0.018, m + 0.018, y + h + 0.028, y + h + 0.056, front - 0.015, i + t * 9);
        gableV(f, m - 0.042, m + 0.042, front - 0.07, front - 0.015, y + h + 0.067, 0.032, roof, col, 0.008);
      } else {
        gableV(f, a - 0.004, b + 0.004, v0 + 0.02, front, y + h, 0.1, roof, col, 0.018);
        archAt(c, m, front + 0.018, 0.018, y + h + 0.016, y + h + 0.06, c.k('#4a5a6a'), true, i + t * 5, 0.003);
      }
      lantern(c, m, front + 0.012, y + 0.085);
    }
  }
  // the public stair and the ascensor beside it
  const s0 = hu - 0.15, s1 = hu - 0.095;
  const top = 0.012 + (tiers - 1) * 0.13 + 0.012;
  const nst = 6 * tiers;
  const za = -hv + 0.04, zb = hv - 0.08;
  for (let k = 0; k < nst; k++) f.rbox(sb, s0, za + (k * (zb - za)) / nst, s1, za + ((k + 1) * (zb - za)) / nst, Y0, top * (1 - k / nst), c.k('#c8bca0'), { top: c.k(k % 2 ? '#e8dcc0' : '#d8c8a8') });
  const r0 = hu - 0.085, r1 = hu - 0.03;
  for (const x of [r0 + 0.006, r1 - 0.012]) f.quad(f.b.m, [x, Y0 + 0.012, zb], [x + 0.006, Y0 + 0.012, zb], [x + 0.006, top + 0.012, za], [x, top + 0.012, za], IRON);
  const cz = za + (zb - za) * (0.35 + 0.3 * c.rr(6));
  const cy = Y0 + 0.012 + top * (1 - (cz - za) / (zb - za));
  f.rbox(sb, r0, cz - 0.04, r1, cz + 0.04, cy, 0.075, c.k('#c8362e'));
  pane(c, r0 + 0.01, r1 - 0.01, cy + 0.032, cy + 0.062, cz + 0.04, 77);
  f.rbox(sb, r0 - 0.005, cz - 0.047, r1 + 0.005, cz + 0.047, cy + 0.075, 0.014, white);
}

/* ------------------------------------------------------------------------------------------ */
/* AGE III                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Deck of tilted PV modules: high edge at the back (v0), low edge at the front (v1). */
function pvSlope(c: C, a: number, b: number, v0: number, v1: number, yHi: number, yLo: number): void {
  const f = c.f;
  const pv = c.k('#2f4a78');
  const n = Math.max(2, Math.round((b - a) / 0.08));
  for (let q = 0; q < n; q++) {
    const x0 = a + (q * (b - a)) / n + 0.003, x1 = a + ((q + 1) * (b - a)) / n - 0.003;
    f.quad(f.b.m, [x0, yHi + 0.004, v0 + 0.01], [x0, yLo + 0.004, v1 - 0.01], [x1, yLo + 0.004, v1 - 0.01], [x1, yHi + 0.004, v0 + 0.01], shade(pv, q % 2 ? 1.12 : 0.95));
  }
}

// Moriyama House (Ryue Nishizawa, Tokyo 2005): a scatter of thin white steel boxes of different heights, one room
// each, with big square windows, roof terraces, ladders and small trees in the gaps.
function buildMoriyama(lot: Lot): void {
  const c = mk(lot, 26);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  ground(c, rgb('#b8b4a6'));
  const nx = hu > 0.8 ? 5 : 3, nz = hv > 0.8 ? 4 : 2;
  const cw = (2 * hu - 0.1) / nx, cd = (2 * hv - 0.12) / nz;
  const off = Math.floor(c.rr(1) * 5);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const kind = (i * 2 + j * 3 + off) % 5;
      const x0 = -hu + 0.05 + i * cw, z0 = -hv + 0.05 + j * cd;
      const s = c.seed + i * 13 + j * 57;
      if (kind === 4 && !(i === 0 && j === 0)) {
        // courtyard gap: a tree, a bench and stepping slabs
        detail(f, () => {
          f.cyl(sb, x0 + cw * 0.5, Y0, z0 + cd * 0.45, 0.006, 0.09, c.k('#6a5038'), 5);
          f.ellipsoid(sb, x0 + cw * 0.5, Y0 + 0.13, z0 + cd * 0.45, 0.06, 0.055, 0.06, c.k('#5a9a48'), 8, 4);
          f.rbox(sb, x0 + cw * 0.25, z0 + cd * 0.72, x0 + cw * 0.65, z0 + cd * 0.8, Y0, 0.022, c.k('#8a6a48'));
        });
        continue;
      }
      const w = cw * (0.66 + 0.18 * hash01(s, 1, BAND + 70));
      const d = cd * (0.62 + 0.2 * hash01(s, 2, BAND + 70));
      const a = x0 + (cw - w) * 0.4, v0 = z0 + (cd - d) * 0.5, b = a + w, v1 = v0 + d;
      const fl = 1 + ((kind + i) % 3);
      const fh = 0.105;
      const h = fl * fh;
      const wall = c.k(kind === 1 ? '#e8e8e4' : '#f6f5f0');
      f.rbox(sb, a, v0, b, v1, Y0, h, wall, { top: c.k('#c8c8c4') });
      for (let k = 0; k < fl; k++) {
        const y = Y0 + k * fh;
        const big = hash01(s + k, 3, BAND + 70) > 0.5;
        const ww = Math.min(w * (big ? 0.6 : 0.34), 0.13);
        const wx = a + w * (0.3 + 0.4 * hash01(s + k, 4, BAND + 70));
        const u0 = Math.max(a + 0.012, wx - ww / 2), u1 = Math.min(b - 0.012, wx + ww / 2);
        fq(f, sb, u0 - 0.006, u1 + 0.006, y + 0.02, y + 0.09, v1 + 0.0015, c.k('#8a9096'));
        pane(c, u0, u1, y + 0.026, y + 0.084, v1 - 0.0012, i * 7 + j * 3 + k);
        windowRows(f, a, v0, b, v1, 1, [y + 0.032], s + k * 5, { bays: 1, wFrac: big ? 0.3 : 0.5, winH: 0.05, lit: c.lit });
      }
      parapetRing(f, a, b, v0, v1, Y0 + h, 0.016, wall, wall, 0.006);
      if ((kind + j) % 2 === 0) {
        detail(f, () => {
          // roof terrace rail and ladder
          for (const x of [a + 0.02, a + 0.05]) f.rbox(f.b.m, x - 0.002, v1 + 0.005, x + 0.002, v1 + 0.009, Y0, h + 0.03, IRON);
          for (let y = Y0 + 0.02; y < h; y += 0.025) f.rbox(f.b.m, a + 0.022, v1 + 0.006, a + 0.048, v1 + 0.008, y, 0.003, IRON);
          f.cyl(sb, b - 0.035, Y0 + h, v0 + 0.035, 0.016, 0.024, c.k('#8a8478'), 7, 0.02, c.k('#4f8a3a'));
        });
      }
      if (i === Math.floor(nx / 2) && j === nz - 1) lantern(c, (a + b) / 2, v1 + 0.012, Y0 + 0.094);
    }
  }
  lantern(c, -hu + 0.09, hv - 0.055, Y0 + 0.02);
}

// BedZED (Bill Dunster, Beddington 2002): south-glazed sun spaces, curved planted roofs and rows of big bright
// rotating wind cowls.
function buildBedzed(lot: Lot): void {
  const c = mk(lot, 27);
  const { f } = c;
  const sb = f.b.s;
  const cowls = ['#e0342c', '#f0c020', '#2f8ad0', '#3fae58', '#e87820'];
  row(c, {
    ground: rgb('#a0a890'), unitW: 0.33, depth: 0.56, setback: 0.24, fh: 0.1,
    floors: () => 3,
    palette: [rgb('#b0603e'), rgb('#c07046'), rgb('#a85a3a')],
    base: 0.02, baseCol: rgb('#8a847a'),
    body: (cc, u) => {
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - 0.09, u.y, 3 * u.fh, u.col, { top: cc.k('#5a6a48') });
      // two-storey glazed sun space leaning back
      const y0 = u.y, y1 = u.y + 2 * u.fh + 0.03;
      const vb = u.v1 + 0.01, vt = u.v1 - 0.055;
      const on = (k: number): boolean => cc.lit > 0 && hash01(cc.seed + k, u.i, BAND + 71) < cc.lit * 0.7;
      const n = 3;
      for (let q = 0; q < n; q++) {
        const x0 = u.a + 0.012 + (q * (u.w - 0.024)) / n, x1 = x0 + (u.w - 0.024) / n - 0.006;
        for (let k = 0; k < 2; k++) {
          const ya = y0 + 0.008 + k * ((y1 - y0) / 2), yb = ya + (y1 - y0) / 2 - 0.012;
          const va = vb + (vt - vb) * ((ya - y0) / (y1 - y0)), vz = vb + (vt - vb) * ((yb - y0) / (y1 - y0));
          const lit = on(q + k * 3 + u.row * 9);
          f.quad(f.b.g, [x0, ya, va], [x1, ya, va], [x1, yb, vz], [x0, yb, vz], dayGlassTint(cc.k('#7aa8c0'), WARM_LIT, lit, 0.15), lit ? 0.4 : 0);
        }
      }
      for (const x of [u.a + 0.004, u.b - 0.012]) f.rbox(sb, x, u.v1 - 0.09, x + 0.008, u.v1 + 0.012, u.y, 0.014, cc.k('#b8a888'));
      f.rbox(sb, u.a, u.v1 - 0.09, u.b, u.v1 - 0.05, y1, 0.012, cc.k('#c8b490'));
      windowRows(f, u.a, u.v0, u.b, u.v1 - 0.09, 0, [u.y + 2 * u.fh + 0.035], cc.seed + u.i + u.row * 3, { bays: 2, wFrac: 0.6, winH: 0.048, lit: cc.lit, col: rgb('#4a6a7a') });
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1 - 0.09, 1, rowYs(u.y, 3, u.fh, 0.028), cc.seed + 4, { bays: 2, wFrac: 0.3, winH: 0.048, lit: cc.lit });
      // door in the side of the sun space
      fq(f, sb, u.doorU - 0.022, u.doorU + 0.022, u.y, u.y + 0.072, u.v1 + 0.0155, cc.k('#5a4230'));
      lantern(cc, u.doorU + 0.036, u.v1 + 0.02, u.y + 0.06);
    },
    roof: (cc, u) => {
      const top = u.y + 3 * u.fh;
      const va = u.v0, vb = u.v1 - 0.09;
      f.barrelU(sb, u.a + 0.002, u.b - 0.002, va, vb, top, 0.065, cc.k(u.i % 2 ? '#6a9a48' : '#7aa850'), 10, 0, u.col);
      const vm = va + (vb - va) * 0.62;
      const col = cc.wc(rgb(cowls[(u.i + u.row * 2 + Math.floor(cc.rr(3) * 5)) % 5]));
      const ry = top + 0.052;
      f.cyl(sb, u.m, ry, vm, 0.016, 0.06, col, 8);
      f.cyl(sb, u.m, ry + 0.06, vm, 0.036, 0.052, col, 10, 0.026, cc.wc(shade(col, 1.15)));
      f.rbox(sb, u.m - 0.006, vm - 0.075, u.m + 0.006, vm - 0.028, ry + 0.072, 0.03, col);
      f.tri(sb, [u.m + 0.002, ry + 0.072, vm - 0.075], [u.m + 0.002, ry + 0.132, vm - 0.088], [u.m + 0.002, ry + 0.102, vm - 0.06], col);
      f.tri(sb, [u.m - 0.002, ry + 0.102, vm - 0.06], [u.m - 0.002, ry + 0.132, vm - 0.088], [u.m - 0.002, ry + 0.072, vm - 0.075], col);
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        groundRect(f, u.a + 0.02, u.v1 + 0.07, u.b - 0.02, u.v1 + 0.19, cc.k('#5f9a44'), 2, Y0);
        shrub(f, u.m, u.v1 + 0.13, 0.028, LEAF_DARK, 0.04, Y0 + 0.006);
      });
    },
  });
}

// Quinta Monroy (Elemental / Aravena, Iquique 2004): "half a good house" - identical concrete-block halves with gaps
// that residents have filled in their own colours and materials.
function buildQuinta(lot: Lot): void {
  const c = mk(lot, 28);
  const { f } = c;
  const sb = f.b.s;
  const block = c.k('#c2beb4');
  const infill = ['#e8a02c', '#2f8aa8', '#d0503c', '#7ab04a', '#e878a0', '#8a6a4a', '#f0d858'];
  row(c, {
    ground: rgb('#c4ae88'), unitW: 0.4, depth: 0.46, setback: 0.3, base: 0, fh: 0.108,
    floors: () => 3,
    palette: [rgb('#c2beb4')],
    body: (cc, u) => {
      const half = u.a + u.w * 0.5;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, u.fh, block);
      f.rbox(sb, u.a, u.v0, half, u.v1, u.y + u.fh, 2 * u.fh, block, { top: cc.k('#8a8e92') });
      f.rbox(sb, u.a, u.v1, u.b, u.v1 + 0.008, u.y + u.fh - 0.008, 0.012, cc.k('#9a968c'));
      for (let k = 0; k < 3; k++) {
        const y = u.y + k * u.fh;
        windowRows(f, u.a, u.v0, half, u.v1, 0, [y + 0.038], cc.seed + u.i * 3 + k + u.row * 8, { bays: 1, wFrac: 0.5, winH: 0.046, lit: cc.lit, lintel: rgb('#8a867c') });
      }
      pane(cc, half + u.w * 0.24, u.b - 0.03, u.y + 0.036, u.y + 0.08, u.v1, u.i * 5 + u.row);
      fq(f, sb, half + 0.03, half + 0.074, u.y, u.y + 0.078, u.v1 + 0.0025, cc.k('#5a4638'));
      lantern(cc, half + 0.092, u.v1 + 0.012, u.y + 0.062);
      // the self-built half: one or two added storeys, never the same twice
      const pick = (k: number): RGB => cc.wc(rgb(infill[(u.i * 2 + k * 3 + u.row + Math.floor(cc.rr(4) * 7)) % 7]));
      const tall = hash01(cc.seed + u.i, u.row, BAND + 72) > 0.4 ? 2 : 1;
      for (let k = 0; k < tall; k++) {
        const y = u.y + (k + 1) * u.fh;
        const set = 0.012 + 0.05 * hash01(cc.seed + k, u.i, BAND + 73);
        const col = pick(k);
        f.rbox(sb, half, u.v0 + 0.02, u.b - 0.006 - k * 0.012, u.v1 - set, y, u.fh - 0.006, col, { top: shade(col, 0.7) });
        windowRows(f, half, u.v0 + 0.02, u.b - 0.006 - k * 0.012, u.v1 - set, 0, [y + 0.028 + 0.008 * k], cc.seed + u.i * 7 + k, { bays: 1 + ((u.i + k) % 2), wFrac: 0.56, winH: 0.052 - 0.01 * k, lit: cc.lit, sill: rgb('#f0ece0') });
        detail(f, () => {
          for (let q = 1; q < 7; q++) {
            const x = half + (q * (u.b - half - 0.02)) / 7;
            fq(f, sb, x - 0.0015, x + 0.0015, y + 0.004, y + 0.022, u.v1 - set + 0.0016, shade(col, 0.8));
          }
        });
      }
      if (tall === 1) laundry(cc, half + 0.01, u.b - 0.01, u.v1 - 0.05, u.y + 2 * u.fh + 0.06, u.i);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, [u.y + 0.038], cc.seed + 2, { bays: 2, wFrac: 0.3, winH: 0.046, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + 3 * u.fh;
      const half = u.a + u.w * 0.5;
      gableV(f, u.a, half, u.v0, u.v1, top, 0.05, cc.k('#9aa0a4'), block, 0.012);
      detail(f, () => f.cyl(sb, u.a + u.w * 0.12, top + 0.012, u.v0 + 0.09, 0.026, 0.05, cc.k('#2a5a9a'), 8));
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        // outside stair up the party wall
        const half = u.a + u.w * 0.5;
        for (let k = 0; k < 6; k++) f.rbox(f.b.m, half + 0.11 + k * 0.012, u.v1 + 0.012, half + 0.122 + k * 0.012, u.v1 + 0.045, Y0, (u.fh * (k + 1)) / 6, cc.k('#7a7e84'));
      });
    },
  });
}

// Goldsmith Street (Mikhail Riches, Norwich 2019): Passivhaus terraces of cream brick with lopsided low roofs of dark
// pantiles, sun shades over deep windows, coloured porches and a planted back alley.
function buildGoldsmith(lot: Lot): void {
  const c = mk(lot, 29);
  const { f } = c;
  const sb = f.b.s;
  const tile = c.k('#4a4e58');
  row(c, {
    ground: rgb('#aeaa9a'), unitW: 0.27, depth: 0.44, setback: 0.3, base: 0.016, baseCol: rgb('#8a8678'), fh: 0.104,
    floors: (i, n) => (i === 0 || i === n - 1 ? 3 : 2),
    palette: [rgb('#e8d8b4'), rgb('#e2d0a8'), rgb('#ecdfc0')],
    body: (cc, u) => {
      const h = u.fl * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      const d = u.a + u.w * (u.i % 2 ? 0.72 : 0.28), o = u.a + u.w * (u.i % 2 ? 0.3 : 0.7);
      for (let k = 0; k < u.fl; k++) {
        const y = u.y + k * u.fh;
        for (const [x, wk] of k === 0 ? [[o, 0.07]] : [[o, 0.07], [d, 0.05]]) {
          fq(f, sb, x - wk / 2 - 0.006, x + wk / 2 + 0.006, y + 0.018, y + 0.084, u.v1 + 0.0015, cc.k('#5a5e66'));
          pane(cc, x - wk / 2, x + wk / 2, y + 0.022, y + 0.078, u.v1 - 0.0012, u.i * 9 + k + Math.round(x * 40) + u.row);
          f.rbox(sb, x - wk / 2 - 0.012, u.v1 + 0.006, x + wk / 2 + 0.012, u.v1 + 0.034, y + 0.086, 0.006, tile);
        }
      }
      const paint = cc.k(['#2f6a6a', '#b4503c', '#c89a2c', '#3f5a8a'][(u.i + Math.floor(cc.rr(3) * 4)) % 4]);
      fq(f, sb, d - 0.022, d + 0.022, u.y, u.y + 0.076, u.v1 + 0.0025, paint);
      f.rbox(sb, d - 0.038, u.v1 + 0.006, d + 0.038, u.v1 + 0.045, u.y + 0.082, 0.01, paint);
      lantern(cc, d + 0.032, u.v1 + 0.012, u.y + 0.052);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, u.fl, u.fh, 0.028), cc.seed + 5, { bays: 2, wFrac: 0.24, winH: 0.05, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + u.fl * u.fh;
      // lopsided pitch: a short steep front, a long low back that lets winter sun reach the next street
      const vr = u.v1 - 0.12, rh = 0.085;
      f.quad(sb, [u.a, top, u.v1 + 0.016], [u.b, top, u.v1 + 0.016], [u.b, top + rh, vr], [u.a, top + rh, vr], tile);
      f.quad(sb, [u.b, top, u.v0 - 0.012], [u.a, top, u.v0 - 0.012], [u.a, top + rh, vr], [u.b, top + rh, vr], cc.wc(shade(tile, 1.18)));
      f.tri(sb, [u.a, top, u.v0 - 0.012], [u.a, top, u.v1 + 0.016], [u.a, top + rh, vr], u.col);
      f.tri(sb, [u.b, top, u.v1 + 0.016], [u.b, top, u.v0 - 0.012], [u.b, top + rh, vr], u.col);
      f.rbox(sb, u.a + 0.002, vr - 0.006, u.b - 0.002, vr + 0.006, top + rh - 0.003, 0.01, cc.k('#e8e4da'));
      chimney(cc, u.a + 0.045, vr - 0.06, top + 0.04, 0.075, u.col, 1, 0.026);
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        f.rbox(sb, u.a + 0.006, u.v1 + 0.13, u.b - 0.05, u.v1 + 0.148, Y0, 0.036, cc.wc(rgb('#d8c8a0')));
        shrub(f, u.a + 0.05, u.v1 + 0.19, 0.03, LEAF, 0.05, Y0);
      });
    },
  });
}

// Accordia (Cambridge, 2006; Feilden Clegg Bradley and others): flat-topped buff-brick terraces with tall slab-like
// chimneys, deep slot windows, bronze panels and timber rooms set back on roof courtyards.
function buildAccordia(lot: Lot): void {
  const c = mk(lot, 30);
  const { f } = c;
  const sb = f.b.s;
  const bronze = c.k('#8a6a3e');
  const coping = c.k('#e8e2d0');
  row(c, {
    ground: rgb('#a8a496'), unitW: 0.36, depth: 0.54, setback: 0.28, base: 0.012, baseCol: rgb('#8a8070'), fh: 0.11,
    floors: () => 2,
    palette: [rgb('#d4b884'), rgb('#c8aa78'), rgb('#dcc28e')],
    body: (cc, u) => {
      const h = 2 * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.75)) });
      const flip = u.i % 2 === 1;
      const X = (t: number): number => u.a + u.w * (flip ? 1 - t : t);
      const span = (t0: number, t1: number): [number, number] => [Math.min(X(t0), X(t1)), Math.max(X(t0), X(t1))];
      const [g0, g1] = span(0.06, 0.5);
      pane(cc, g0, g1, u.y + 0.008, u.y + 0.092, u.v1, u.i * 3 + u.row);
      detail(f, () => {
        for (let q = 1; q < 3; q++) fq(f, sb, g0 + (q * (g1 - g0)) / 3 - 0.002, g0 + (q * (g1 - g0)) / 3 + 0.002, u.y + 0.008, u.y + 0.092, u.v1 + 0.0062, bronze);
      });
      const [d0, d1] = span(0.62, 0.78);
      fq(f, sb, d0, d1, u.y, u.y + 0.092, u.v1 + 0.0025, bronze);
      lantern(cc, X(0.86), u.v1 + 0.01, u.y + 0.07);
      for (const [t0, t1] of [[0.1, 0.18], [0.3, 0.52], [0.72, 0.9]]) {
        const [x0, x1] = span(t0, t1);
        fq(f, sb, x0 - 0.005, x1 + 0.005, u.y + u.fh + 0.008, u.y + u.fh + 0.098, u.v1 + 0.0015, bronze);
        pane(cc, x0, x1, u.y + u.fh + 0.012, u.y + u.fh + 0.092, u.v1 - 0.0012, u.i * 11 + Math.round(t0 * 10) + u.row * 4);
      }
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, 2, u.fh, 0.025), cc.seed + 3, { bays: 3, wFrac: 0.2, winH: 0.064, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + 2 * u.fh;
      const flip = u.i % 2 === 1;
      parapetRing(f, u.a, u.b, u.v0, u.v1, top, 0.03, u.col, coping);
      deck(f, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, u.v1 - 0.012, top + 0.006, cc.k('#b09468'));
      // timber garden room
      const a = flip ? u.a + 0.02 : u.a + u.w * 0.34, b = a + u.w * 0.56;
      const v0 = u.v0 + 0.03, v1 = u.v0 + 0.27;
      f.rbox(sb, a, v0, b, v1, top + 0.006, 0.095, cc.k('#a87c4c'));
      pane(cc, a + 0.02, b - 0.02, top + 0.016, top + 0.086, v1, u.i + 60 + u.row);
      f.rbox(sb, a - 0.008, v0 - 0.008, b + 0.008, v1 + 0.02, top + 0.101, 0.012, coping);
      // the tall chimney blade
      const cx = flip ? u.b - 0.05 : u.a + 0.02;
      f.rbox(sb, cx, u.v0 + 0.08, cx + 0.03, u.v0 + 0.2, top, 0.23, u.col, { top: coping });
      f.rbox(sb, cx - 0.004, u.v0 + 0.076, cx + 0.034, u.v0 + 0.204, top + 0.23, 0.012, coping);
      detail(f, () => shrub(f, u.m, u.v1 - 0.09, 0.024, LEAF, 0.038, top + 0.006));
    },
  });
}

// McGrath Road (Peter Barber Architects, Stratford 2019): brown-brick houses round a court with huge round arches,
// stepping crenellated roof terraces and arched doors.
function buildMcgrath(lot: Lot): void {
  const c = mk(lot, 31);
  const { f } = c;
  const sb = f.b.s;
  const dark = c.k('#3f3430');
  const cop = c.k('#d8b490');
  row(c, {
    ground: rgb('#b0907a'), unitW: 0.3, depth: 0.5, setback: 0.3, base: 0, fh: 0.108,
    floors: () => 3,
    palette: [rgb('#9a5a42'), rgb('#a86448'), rgb('#8a4e3a')],
    body: (cc, u) => {
      const h1 = 2 * u.fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, h1, u.col, { top: cop });
      const hw = u.w * 0.34;
      // great arch: two brick orders around a recessed window
      archAt(cc, u.m, u.v1, hw + 0.016, u.y, u.y + 0.19, cc.wc(shade(u.col, 1.25)), false, 0, 0.0025);
      archAt(cc, u.m, u.v1, hw, u.y, u.y + 0.175, cc.wc(shade(u.col, 0.68)), false, 0, 0.0045);
      archAt(cc, u.m, u.v1, hw * 0.66, u.y + u.fh + 0.008, u.y + 0.158, cc.k('#5a6a78'), true, u.i + u.row * 5, 0.007);
      const d = u.m + (u.i % 2 ? hw * 0.34 : -hw * 0.34);
      archAt(cc, d, u.v1, 0.027, u.y, u.y + 0.082, dark, false, 0, 0.007);
      pane(cc, 2 * u.m - d - 0.024, 2 * u.m - d + 0.024, u.y + 0.026, u.y + 0.074, u.v1 + 0.003, u.i * 4 + 2);
      lantern(cc, u.m, u.v1 + 0.016, u.y + 0.082);
      // upper storey stepped back, alternately left and right
      const a = u.i % 2 ? u.a : u.a + u.w * 0.28, b = u.i % 2 ? u.b - u.w * 0.28 : u.b;
      f.rbox(sb, a, u.v0, b, u.v1 - 0.12, u.y + h1, u.fh, u.col, { top: cop });
      for (let q = 0; q < 2; q++) archAt(cc, a + (q + 0.5) * ((b - a) / 2), u.v1 - 0.12, (b - a) * 0.13, u.y + h1 + 0.022, u.y + h1 + 0.09, cc.k('#5a6a78'), true, u.i * 3 + q + 20, 0.004);
      parapetRing(f, a, b, u.v0, u.v1 - 0.12, u.y + h1 + u.fh, 0.018, u.col, cop, 0.012);
      const n = 5;
      for (let q = 0; q < n; q += 2) f.rbox(sb, a + (q * (b - a)) / n, u.v1 - 0.132, a + ((q + 1) * (b - a)) / n, u.v1 - 0.12, u.y + h1 + u.fh + 0.018, 0.022, u.col, { top: cop });
      // crenellated front of the terrace
      const m = 6;
      f.rbox(sb, u.a, u.v1 - 0.014, u.b, u.v1, u.y + h1, 0.022, u.col, { top: cop });
      for (let q = 0; q < m; q += 2) f.rbox(sb, u.a + ((q + 0.5) * u.w) / m, u.v1 - 0.014, u.a + ((q + 1.5) * u.w) / m, u.v1, u.y + h1 + 0.022, 0.024, u.col, { top: cop });
      chimney(cc, (a + b) / 2, u.v0 + 0.07, u.y + h1 + u.fh, 0.085, u.col, 2, 0.044);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, 2, u.fh, 0.03), cc.seed + 6, { bays: 2, wFrac: 0.26, winH: 0.052, lit: cc.lit });
      detail(f, () => shrub(f, u.i % 2 ? u.b - 0.04 : u.a + 0.04, u.v1 - 0.06, 0.02, LEAF, 0.045, u.y + h1));
    },
  });
}

// Cite Manifeste (Lacaton and Vassal, Mulhouse 2005): a plain concrete ground floor carrying cheap horticultural
// greenhouses - clear polycarbonate rooms under shallow arched roofs, with plants and roof vents.
function buildMulhouse(lot: Lot): void {
  const c = mk(lot, 32);
  const { f } = c;
  const sb = f.b.s;
  const conc = c.k('#b4b2aa');
  const alu = c.k('#d8dcde');
  row(c, {
    ground: rgb('#a4a894'), unitW: 0.36, depth: 0.56, setback: 0.28, base: 0, fh: 0.11,
    floors: () => 2,
    palette: [rgb('#b4b2aa')],
    body: (cc, u) => {
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, 0.115, conc, { top: cc.k('#8a8880') });
      const n = 3;
      for (let q = 0; q < n; q++) {
        const x0 = u.a + 0.016 + (q * (u.w - 0.032)) / n, x1 = x0 + (u.w - 0.032) / n - 0.01;
        if ((q + u.i) % 3 === 0) fq(f, sb, x0, x1, u.y, u.y + 0.092, u.v1 + 0.0025, cc.k(['#e8a030', '#3f8a9a', '#c0503c'][u.i % 3]));
        else pane(cc, x0, x1, u.y + 0.008, u.y + 0.092, u.v1, u.i * 6 + q + u.row);
      }
      lantern(cc, u.a + 0.014, u.v1 + 0.012, u.y + 0.09);
      // greenhouse storey: translucent panels on an aluminium frame
      const y = u.y + 0.115;
      const gh = 0.11;
      const solid = u.v0 + (u.v1 - u.v0) * 0.45;
      f.rbox(sb, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, solid, y, gh, cc.k('#dcd4c4'));
      windowRows(f, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, solid, 1, [y + 0.03], cc.seed + u.i, { bays: 1, wFrac: 0.3, winH: 0.05, lit: cc.lit });
      const tint = (k: number): { col: RGB; e: number } => {
        const on = cc.lit > 0 && hash01(cc.seed + k, u.i + u.row, BAND + 74) < cc.lit * 0.75;
        return { col: dayGlassTint(cc.k(k % 2 ? '#c4dcdc' : '#d0e4e0'), WARM_LIT, on, 0.15), e: on ? 0.36 : 0 };
      };
      const vf = u.v1 - 0.01;
      const m = 5;
      for (let q = 0; q < m; q++) {
        const x0 = u.a + 0.012 + (q * (u.w - 0.024)) / m, x1 = u.a + 0.012 + ((q + 1) * (u.w - 0.024)) / m;
        const t = tint(q);
        fq(f, f.b.g, x0 + 0.002, x1 - 0.002, y + 0.004, y + gh, vf, t.col, t.e);
        fq(f, f.b.m, x1 - 0.002, x1 + 0.002, y, y + gh, vf + 0.0016, alu);
      }
      for (const [x, s] of [[u.a + 0.012, -1], [u.b - 0.012, 1]]) {
        const t = tint(7 + s);
        f.face(f.b.g, x, (solid + vf) / 2, s, 0, -(vf - solid) / 2 + 0.004, (vf - solid) / 2 - 0.004, y + 0.004, y + gh, t.col, t.e, 0);
      }
      fq(f, f.b.m, u.a + 0.012, u.b - 0.012, y + gh * 0.45, y + gh * 0.45 + 0.004, vf + 0.0032, alu);
      detail(f, () => {
        for (let q = 0; q < 3; q++) shrub(f, u.a + u.w * (0.22 + 0.28 * q), vf - 0.06, 0.028, q % 2 ? LEAF : LEAF_DARK, 0.06 + 0.02 * ((q + u.i) % 2), y);
      });
      f.rbox(sb, u.a, u.v0, u.b, u.v1 + 0.006, y + gh, 0.012, alu);
    },
    roof: (cc, u) => {
      const y = u.y + 0.115 + 0.11 + 0.012;
      const spans = 2;
      const sw = (u.w - 0.008) / spans;
      for (let k = 0; k < spans; k++) {
        const a = u.a + 0.004 + k * sw;
        f.barrelV(f.b.g, a, a + sw, u.v0 + 0.006, u.v1 - 0.004, y, 0.05, dayGlassTint(cc.k('#d4e6e4'), WARM_LIT, cc.lit > 0, 0.14), 8, cc.lit > 0 ? 0.26 : 0, cc.k('#c0d4d4'));
        detail(f, () => f.rbox(f.b.m, a + sw / 2 - 0.02, u.v0 + 0.14, a + sw / 2 + 0.02, u.v0 + 0.2, y + 0.048, 0.016, alu));
      }
    },
  });
}

// Rooftop "pop-up" extensions on an old brick terrace (Rotterdam / London): Victorian bays and cornices below, bold
// new rooms of zinc, timber and glass perched on top, each house different.
function buildPopup(lot: Lot): void {
  const c = mk(lot, 33);
  const { f } = c;
  const sb = f.b.s;
  const stone = c.k('#e8dcc4');
  row(c, {
    ground: rgb('#a49c8c'), unitW: 0.3, depth: 0.52, setback: 0.3, base: 0.026, baseCol: rgb('#8a8070'), fh: 0.1,
    floors: () => 3,
    palette: [rgb('#96503c'), rgb('#a45c42'), rgb('#8a4a3c'), rgb('#a86a4a')],
    win: { h: 0.058, w: 0.46, bays: () => 2, lintel: rgb('#e8dcc4'), sill: rgb('#e8dcc4'), mullion: rgb('#f4f0e4') },
    door: { w: 0.048, h: 0.08, col: rgb('#2f4a5a'), frame: rgb('#e8dcc4'), steps: 2, arched: true },
    roof: (cc, u) => {
      const top = u.top;
      f.rbox(sb, u.a, u.v1 - 0.004, u.b, u.v1 + 0.016, top, 0.018, stone);
      parapetRing(f, u.a, u.b, u.v0, u.v1 - 0.006, top, 0.028, u.col, stone);
      deck(f, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, u.v1 - 0.018, top + 0.006, cc.k('#6a6862'));
      const kind = (u.i + u.row + Math.floor(cc.rr(4) * 4)) % 4;
      const a = u.a + 0.022, b = u.b - 0.022, v0 = u.v0 + 0.04, v1 = u.v1 - 0.11;
      const y = top + 0.006;
      const glass = (x0: number, x1: number, y0: number, y1: number, v: number, k: number): void => pane(cc, x0, x1, y0, y1, v, k, cc.k('#5f8098'));
      if (kind === 0) {
        // gabled zinc attic with a glazed end
        const zinc = cc.k('#8a9aa4');
        f.rbox(sb, a, v0, b, v1, y, 0.085, zinc);
        gableV(f, a, b, v0, v1, y + 0.085, 0.075, cc.wc(shade(zinc, 0.85)), zinc);
        glass(a + 0.024, b - 0.024, y + 0.012, y + 0.084, v1, u.i);
        const m = (a + b) / 2;
        poly(f, f.b.g, v1 + 0.0025, [[a + 0.04, y + 0.092], [b - 0.04, y + 0.092], [m, y + 0.14]], cc.k('#5f8098'));
      } else if (kind === 1) {
        // timber box pushed to the front, with a tilted skylight
        const wood = cc.k('#c89258');
        f.rbox(sb, a, v0 + 0.05, b - 0.04, v1 + 0.06, y, 0.125, wood);
        glass(a + 0.016, b - 0.056, y + 0.026, y + 0.106, v1 + 0.06, u.i + 3);
        f.rbox(sb, a - 0.008, v0 + 0.042, b - 0.032, v1 + 0.072, y + 0.125, 0.012, cc.k('#4a4e54'));
      } else if (kind === 2) {
        // white curved roof room
        const white = cc.k('#f2f0e8');
        f.rbox(sb, a, v0, b, v1, y, 0.07, white);
        f.barrelV(sb, a, b, v0, v1, y + 0.07, 0.065, cc.k('#e0e4e6'), 10, 0, white);
        for (let q = 0; q < 2; q++) glass(a + 0.016 + q * ((b - a) / 2), a + (q + 1) * ((b - a) / 2) - 0.016, y + 0.012, y + 0.068, v1, u.i * 2 + q);
      } else {
        // corten studio with a roof deck and parasol
        const rust = cc.k('#b4663a');
        f.rbox(sb, a, v0, a + (b - a) * 0.62, v1, y, 0.14, rust, { top: cc.wc(shade(rust, 0.7)) });
        glass(a + 0.016, a + (b - a) * 0.62 - 0.016, y + 0.05, y + 0.114, v1, u.i + 9);
        f.cyl(f.b.m, b - 0.04, y, v1 - 0.03, 0.003, 0.09, IRON, 5);
        f.cyl(sb, b - 0.04, y + 0.09, v1 - 0.03, 0.045, 0.024, cc.k('#e8c040'), 8, 0);
      }
      chimney(cc, u.a + 0.02, (u.v0 + u.v1) / 2, top + 0.02, 0.09, u.col, 2, 0.03);
    },
  });
}

/** A house-shaped (pentagon) volume with its gable ends facing +/-v. */
function houseBarV(c: C, a: number, b: number, v0: number, v1: number, y: number, wallH: number, roofH: number, col: RGB, k: number): void {
  const f = c.f;
  const m = (a + b) / 2;
  const prof: Pt[] = [[a, y], [b, y], [b, y + wallH], [m, y + wallH + roofH], [a, y + wallH]];
  extrudeV(f, prof, v0, v1, col, col);
  const gw = (b - a) * 0.36;
  const on = c.lit > 0 && hash01(c.seed + k, 3, BAND + 75) < c.lit * 0.85;
  fq(f, f.b.s, m - gw - 0.008, m + gw + 0.008, y + 0.008, y + wallH + 0.004, v1 + 0.0016, c.k('#f4f1e8'));
  fq(f, f.b.g, m - gw, m + gw, y + 0.014, y + wallH - 0.002, v1 + 0.0032, dayGlassTint(c.k('#6a8ea4'), WARM_LIT, on, 0.15), on ? 0.45 : 0);
  poly(f, f.b.g, v1 + 0.0032, [[m - gw * 0.7, y + wallH + 0.012], [m + gw * 0.7, y + wallH + 0.012], [m, y + wallH + roofH * 0.68]], dayGlassTint(c.k('#6a8ea4'), WARM_LIT, on, 0.15), on ? 0.4 : 0);
}

// VitraHaus (Herzog and de Meuron, Weil am Rhein 2010), shrunk to house scale: long pitched-roof "house" shapes
// stacked and crossed on one another, dark render outside, pale glazed gable ends.
function buildVitra(lot: Lot): void {
  const c = mk(lot, 34);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  ground(c, rgb('#9aa084'));
  const tones = ['#5a5c64', '#66605a', '#4f5a66'];
  const col = (k: number): RGB => c.k(tones[(k + Math.floor(c.rr(1) * 3)) % 3]);
  const sets = hu > 0.8 ? 2 : 1;
  for (let q = 0; q < sets; q++) {
    const cx = sets === 1 ? 0 : (q - 0.5) * hu;
    const half = sets === 1 ? hu - 0.05 : hu / 2 - 0.04;
    const w = half * 0.62;
    const v0 = -hv + 0.07, v1 = hv - 0.14;
    const shift = (c.rr(3 + q) - 0.5) * 0.04;
    // two ground bars running front to back
    houseBarV(c, cx - half + 0.01, cx - half + 0.01 + w, v0, v1 - 0.14 - shift, Y0, 0.11, 0.075, col(q), q * 7 + 1);
    houseBarV(c, cx + half - w - 0.01, cx + half - 0.01, v0 + 0.12, v1 + shift, Y0, 0.11, 0.075, col(q + 1), q * 7 + 2);
    for (const [a, z0, z1, k] of [[cx - half + 0.01, v0, v1 - 0.14 - shift, 1], [cx + half - w - 0.01, v0 + 0.12, v1 + shift, 2]]) {
      const bays = Math.max(3, Math.round((z1 - z0) / 0.17));
      const o = { bays, wFrac: 0.42, winH: 0.062, lit: c.lit, col: rgb('#6a8ea4'), sill: rgb('#f4f1e8') };
      windowRows(f, a, z0, a + w, z1, 1, [Y0 + 0.026], c.seed + q * 19 + k, o);
      windowRows(f, a, z0, a + w, z1, 3, [Y0 + 0.026], c.seed + q * 23 + k, o);
      // pale ridge capping and a rooflight on each slope
      f.rbox(sb, a + w / 2 - 0.007, z0 - 0.004, a + w / 2 + 0.007, z1 + 0.004, Y0 + 0.181, 0.01, c.k('#d8d4c8'));
    }
    // a crossing bar (ridge along u) bridging them
    const yb = Y0 + 0.155;
    const za = v0 + (v1 - v0) * 0.36, zb = za + Math.min(0.26, (v1 - v0) * 0.4);
    const ua = cx - half + 0.004, ub = cx + half - 0.004;
    const cc = col(q + 2);
    f.rbox(sb, ua, za, ub, zb, yb, 0.11, cc);
    f.rbox(sb, ua + 0.006, (za + zb) / 2 - 0.007, ub - 0.006, (za + zb) / 2 + 0.007, yb + 0.176, 0.01, c.k('#d8d4c8'));
    gableU(f, ua, ub, za, zb, yb + 0.11, 0.07, cc, 0, cc);
    for (const [x, s] of [[ua, -1], [ub, 1]]) {
      const on = c.lit > 0 && hash01(c.seed + q * 3 + s, 4, BAND + 76) < c.lit * 0.85;
      f.face(f.b.g, x, (za + zb) / 2, s, 0, -(zb - za) * 0.36, (zb - za) * 0.36, yb + 0.014, yb + 0.102, dayGlassTint(c.k('#6a8ea4'), WARM_LIT, on, 0.15), on ? 0.42 : 0, 0.003);
    }
    windowRows(f, ua + 0.04, za, ub - 0.04, zb, 0, [yb + 0.03], c.seed + q * 11, { bays: 3, wFrac: 0.5, winH: 0.052, lit: c.lit, col: rgb('#6a8ea4'), sill: rgb('#f4f1e8') });
    // the top house, turned back again
    const tw = w * 0.92;
    const tx = cx + (c.rr(5 + q) - 0.5) * half * 0.6;
    houseBarV(c, tx - tw / 2, tx + tw / 2, v0 + 0.02, v1 - 0.03, Y0 + 0.335, 0.095, 0.075, col(q), q * 7 + 3);
    f.rbox(sb, tx - 0.04, za + 0.03, tx + 0.04, zb - 0.03, yb + 0.16, 0.03, c.k('#3f444c'));
    deck(f, cx - 0.05, v1 - 0.12, cx + 0.05, hv - 0.035, Y0 + 0.004, c.k('#d8d0bc'));
    f.rbox(sb, cx - half + 0.02, hv - 0.075, cx - 0.075, hv - 0.05, Y0, 0.03, c.k('#6a7a58'), { top: c.k('#5a9440') });
    f.rbox(sb, cx + 0.075, hv - 0.075, cx + half - 0.02, hv - 0.05, Y0, 0.03, c.k('#6a7a58'), { top: c.k('#5a9440') });
    lantern(c, cx, hv - 0.11, Y0 + 0.05);
    f.cyl(f.b.m, cx, Y0, hv - 0.11, 0.004, 0.05, IRON, 5);
  }
  detail(f, () => {
    for (const x of [-hu + 0.1, hu - 0.1]) palm(c, x, hv - 0.11, 0.07);
  });
}

// Ho Chi Minh City tube houses: very narrow, very tall, every front different - pierced breeze-block screens, deep
// planted balconies, roof pergolas and water tanks.
function buildHcmc(lot: Lot): void {
  const c = mk(lot, 35);
  const { f } = c;
  const sb = f.b.s;
  const screens = ['#f4f0e4', '#d0704c', '#5aa89a', '#e8c46a'];
  row(c, {
    ground: rgb('#a8a49a'), unitW: 0.21, weights: [1, 1.2, 0.85, 1.05], depth: 0.52, setback: 0.28, base: 0, fh: 0.108,
    floors: (i, _n, r) => 4 + ((i * 2 + Math.floor(r * 3)) % 3),
    palette: [rgb('#f4ecd8'), rgb('#a8d0c4'), rgb('#f0c48a'), rgb('#e8e8e4'), rgb('#e8a898'), rgb('#b8c8e0')],
    body: (cc, u) => {
      const h = u.fl * u.fh;
      const back = u.v1 - 0.045;
      f.rbox(sb, u.a, u.v0, u.b, back, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      // side fins frame the front
      for (const x of [u.a, u.b - 0.01]) f.rbox(sb, x, back, x + 0.01, u.v1, u.y, h, u.col);
      // shop shutter at street level
      fq(f, sb, u.a + 0.018, u.b - 0.018, u.y, u.y + 0.086, back + 0.0025, cc.k('#6a7880'));
      lantern(cc, u.m, back + 0.014, u.y + 0.092);
      const a = u.a + 0.01, b = u.b - 0.01;
      for (let k = 1; k < u.fl; k++) {
        const y = u.y + k * u.fh;
        f.rbox(sb, a, back, b, u.v1 + 0.012, y, 0.008, cc.k('#d8d4c8'));
        const kind = (k + u.i * 2 + u.row) % 3;
        if (kind === 0) {
          // breeze-block screen over a glowing room
          const scr = cc.wc(rgb(screens[(u.i + k) % 4]));
          pane(cc, a + 0.008, b - 0.008, y + 0.016, y + 0.098, back, u.i * 13 + k + u.row * 40);
          detail(f, () => {
            const n = Math.max(3, Math.round((b - a) / 0.034));
            for (let q = 0; q <= n; q++) {
              const x = a + (q * (b - a - 0.006)) / n;
              fq(f, sb, x, x + 0.006, y + 0.008, y + u.fh - 0.001, u.v1 + 0.0015, scr);
            }
            for (let q = 0; q < 4; q++) fq(f, sb, a, b, y + 0.022 + q * 0.024, y + 0.027 + q * 0.024, u.v1 + 0.0032, scr);
          });
          farOnly(f, () => fq(f, sb, a, b, y + 0.008, y + 0.04, u.v1, scr));
        } else {
          pane(cc, a + 0.016, b - 0.016, y + 0.012, y + (kind === 1 ? 0.092 : 0.076), back, u.i * 17 + k + u.row * 40);
          f.rbox(sb, a + 0.002, u.v1 + 0.004, b - 0.002, u.v1 + 0.012, y + 0.008, 0.028, kind === 1 ? cc.wc(shade(u.col, 0.82)) : cc.k('#5a6068'));
          detail(f, () => {
            for (let q = 0; q < 3; q++) {
              const x = a + ((q + 0.5) * (b - a)) / 3;
              if ((q + k + u.i) % 3) shrub(f, x, u.v1 - 0.006, 0.016, q % 2 ? LEAF : LEAF_DARK, 0.036, y + 0.036);
            }
            if (kind === 2) fq(f, sb, a + 0.02, a + 0.032, y + u.fh - 0.05, y + u.fh, u.v1 + 0.006, cc.k('#4f9a42'));
          });
        }
      }
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, back, 1, rowYs(u.y, u.fl, u.fh, 0.03), cc.seed + 7, { bays: 2, wFrac: 0.2, winH: 0.046, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + u.fl * u.fh;
      parapetRing(f, u.a, u.b, u.v0, u.v1 - 0.045, top, 0.022, u.col, cc.k('#e8e4da'));
      const a = u.a + 0.018, b = u.b - 0.018;
      if (u.i % 2 === 0) {
        for (const x of [a, b - 0.008]) for (const v of [u.v1 - 0.18, u.v1 - 0.07]) f.rbox(sb, x, v, x + 0.008, v + 0.008, top, 0.08, cc.k('#e8e4da'));
        for (let k = 0; k < 5; k++) f.rbox(sb, a - 0.008, u.v1 - 0.19 + k * 0.03, b + 0.008, u.v1 - 0.18 + k * 0.03, top + 0.08, 0.008, cc.k(k % 2 ? '#4f9a42' : '#e8e4da'));
      } else {
        f.rbox(sb, a, u.v1 - 0.2, b, u.v1 - 0.08, top, 0.07, u.col);
        gableU(f, a - 0.006, b + 0.006, u.v1 - 0.2, u.v1 - 0.08, top + 0.07, 0.045, cc.k('#b4503c'), 0.012);
      }
      f.cyl(f.b.m, u.m, top + 0.03, u.v0 + 0.09, 0.032, 0.085, cc.k('#c8d0d4'), 10);
      for (const s of [-0.02, 0.02]) f.rbox(sb, u.m + s - 0.004, u.v0 + 0.086, u.m + s + 0.004, u.v0 + 0.094, top, 0.03, IRON);
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        const x = u.m + (u.i % 2 ? 0.02 : -0.02);
        f.box(sb, x, Y0 + 0.012, u.v1 + 0.09, 0.022, 0.024, 0.06, cc.k(['#c8362e', '#2f5aa0', '#3a3e44'][u.i % 3]));
        for (const s of [-0.026, 0.026]) f.box(sb, x, Y0, u.v1 + 0.09 + s, 0.012, 0.012, 0.018, cc.k('#26282c'));
      });
    },
  });
}

// Vauban solar settlement (Rolf Disch, Freiburg): timber houses in strong colours under one huge oversailing roof of
// photovoltaic panels on slim struts, with balconies facing south.
function buildVauban(lot: Lot): void {
  const c = mk(lot, 36);
  const { f } = c;
  const sb = f.b.s;
  const timber = c.k('#b8854e');
  const cols = ['#c8362e', '#e89020', '#2f7ab8', '#e8c828', '#5a9a3a', '#8a3a7a', '#28988a'];
  row(c, {
    ground: rgb('#94a47c'), unitW: 0.26, depth: 0.46, setback: 0.32, base: 0.016, baseCol: rgb('#8a8678'), fh: 0.104,
    floors: () => 3,
    palette: [rgb('#c8362e')],
    body: (cc, u) => {
      const col = cc.wc(rgb(cols[(u.i * 3 + u.row * 2 + Math.floor(cc.rr(1) * 7)) % 7]));
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, 3 * u.fh, col, { top: timber });
      for (let k = 0; k < 3; k++) {
        const y = u.y + k * u.fh;
        windowRows(f, u.a + 0.012, u.v0, u.b - 0.012, u.v1, 0, [y + 0.018], cc.seed + u.i * 5 + k + u.row * 9, { bays: 2, wFrac: 0.7, winH: 0.068, lit: cc.lit, col: rgb('#52707e'), lintel: rgb('#e8e4d8') });
        if (k > 0) balconyRow(f, u.a + 0.008, u.b - 0.008, u.v1, y - 0.004, 0.05, timber, cc.wc(shade(timber, 1.12)), false);
      }
      f.rbox(sb, u.a, u.v1, u.a + 0.008, u.v1 + 0.056, u.y, 3 * u.fh, timber);
      fq(f, sb, u.doorU - 0.022, u.doorU + 0.022, u.y, u.y + 0.08, u.v1 + 0.008, timber);
      lantern(cc, u.doorU + 0.036, u.v1 + 0.014, u.y + 0.062);
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, 3, u.fh, 0.028), cc.seed + 2, { bays: 2, wFrac: 0.3, winH: 0.05, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + 3 * u.fh;
      const va = u.v0 - 0.06, vb = u.v1 + 0.1;
      const yHi = top + 0.13, yLo = top + 0.04;
      for (const x of [u.a + 0.03, u.b - 0.036]) {
        f.rbox(f.b.m, x, u.v0 + 0.04, x + 0.006, u.v0 + 0.046, top, 0.1, IRON);
        f.rbox(f.b.m, x, u.v1 - 0.05, x + 0.006, u.v1 - 0.044, top, 0.05, IRON);
      }
      const eave = cc.k('#e8e4d8');
      f.quad(sb, [u.a, yHi, va], [u.a, yLo, vb], [u.b, yLo, vb], [u.b, yHi, va], cc.k('#8a9096'));
      f.quad(sb, [u.a, yHi - 0.012, va], [u.b, yHi - 0.012, va], [u.b, yLo - 0.012, vb], [u.a, yLo - 0.012, vb], timber);
      fq(f, sb, u.a, u.b, yLo - 0.012, yLo, vb, eave);
      f.face(sb, (u.a + u.b) / 2, va, 0, -1, -u.w / 2, u.w / 2, yHi - 0.012, yHi, eave, 0, 0);
      pvSlope(cc, u.a, u.b, va, vb, yHi, yLo);
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        shrub(f, u.a + 0.06, u.v1 + 0.17, 0.032, LEAF, 0.055, Y0);
        for (const s of [0, 0.022]) f.rbox(f.b.m, u.b - 0.09 + s, u.v1 + 0.12, u.b - 0.082 + s, u.v1 + 0.17, Y0, 0.03, cc.k('#3a3e44'));
      });
    },
  });
}

// Borneo-Sporenburg (Amsterdam, West 8 plan, 1990s): tall narrow self-commissioned houses packed wall to wall on the
// water, each in a different material with a double-height window, and a timber jetty.
function buildBorneo(lot: Lot): void {
  const c = mk(lot, 37);
  const { f, hu, hv } = c;
  const sb = f.b.s;
  const mats = ['#6a3a34', '#b87a44', '#e8e6e0', '#3f4c58', '#a85440', '#8a9aa0', '#c8a878'];
  const units = row(c, {
    ground: rgb('#a8a498'), unitW: 0.24, weights: [1, 1.25, 0.82, 1.1], depth: 0.5, setback: 0.3, base: 0.02, baseCol: rgb('#77746c'), fh: 0.1,
    floors: (i, _n, r) => 3 + ((i + Math.floor(r * 2)) % 2),
    palette: [rgb('#6a3a34')],
    body: (cc, u) => {
      const kind = (u.i * 2 + u.row + Math.floor(cc.rr(1) * 7)) % 7;
      const col = cc.wc(rgb(mats[kind]));
      const h = u.fl * u.fh + ((u.i * 3) % 4) * 0.014;
      const trim = cc.k(kind === 2 ? '#3f444a' : '#f0ece2');
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, h, col, { top: cc.wc(shade(col, 0.72)) });
      const layout = (u.i + u.row) % 3;
      const gx0 = layout === 2 ? u.a + 0.018 : u.a + u.w * 0.4, gx1 = layout === 2 ? u.a + u.w * 0.6 : u.b - 0.018;
      const g0 = layout === 1 ? u.y + u.fh + 0.008 : u.y + 0.008, g1 = layout === 1 ? u.y + u.fh * 3 - 0.012 : u.y + 2 * u.fh - 0.012;
      fq(f, sb, gx0 - 0.007, gx1 + 0.007, g0 - 0.006, g1 + 0.006, u.v1 + 0.0015, trim);
      const rows = 3;
      for (let k = 0; k < rows; k++) pane(cc, gx0, gx1, g0 + (k * (g1 - g0)) / rows + 0.002, g0 + ((k + 1) * (g1 - g0)) / rows - 0.002, u.v1 - 0.0012, u.i * 9 + k + u.row * 30);
      for (let k = 0; k < u.fl; k++) {
        const y = u.y + k * u.fh;
        if (y + 0.08 <= g0 || y + 0.02 >= g1) pane(cc, u.a + 0.03, u.b - 0.03, y + 0.028, y + 0.074, u.v1, u.i * 4 + k + 100);
        else if (gx0 - u.a > 0.07) pane(cc, u.a + 0.022, gx0 - 0.022, y + 0.028, y + 0.074, u.v1, u.i * 4 + k + 130);
      }
      if (kind === 1 || kind === 6) {
        detail(f, () => {
          for (let q = 1; q < 9; q++) fq(f, sb, u.a + (q * u.w) / 9 - 0.0016, u.a + (q * u.w) / 9 + 0.0016, u.y + h - u.fh * 0.6, u.y + h - 0.006, u.v1 + 0.0032, cc.wc(shade(col, 0.72)));
        });
      }
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1, 1, rowYs(u.y, u.fl, u.fh, 0.028), cc.seed + 3, { bays: 3, wFrac: 0.22, winH: 0.048, lit: cc.lit });
      const top = u.y + h;
      parapetRing(f, u.a, u.b, u.v0, u.v1, top, 0.018, col, trim, 0.01);
      if (u.i % 3 === 0) {
        f.rbox(sb, u.a + 0.02, u.v0 + 0.03, u.b - 0.02, u.v0 + 0.2, top, 0.07, trim);
        pane(cc, u.a + 0.035, u.b - 0.035, top + 0.014, top + 0.058, u.v0 + 0.2, u.i + 200);
      } else if (u.i % 3 === 1) {
        detail(f, () => {
          for (let q = 0; q < 3; q++) shrub(f, u.a + u.w * (0.25 + 0.25 * q), u.v1 - 0.06, 0.018, q % 2 ? LEAF : LEAF_DARK, 0.04, top);
        });
      } else {
        f.hip(sb, u.m, top + 0.002, u.v0 + 0.14, u.w * 0.6, 0.14, 0.035, cc.k('#7a98a8'));
      }
      lantern(cc, u.a + 0.014, u.v1 + 0.012, u.y + 0.07);
    },
  });
  // canal frontage with a jetty and boats
  const w0 = hv - 0.22, w1 = hv - 0.03;
  deck(f, -hu + 0.03, w0, hu - 0.03, w1, Y0 + 0.004, c.k('#3f7a94'));
  f.rbox(sb, -hu + 0.03, w0 - 0.022, hu - 0.03, w0, Y0, 0.022, c.k('#b8b4a8'));
  for (const u of units.filter((x) => x.row === 0 && x.i % 2 === 0)) {
    f.rbox(sb, u.a + 0.03, w0, u.a + 0.11, w0 + 0.07, Y0 + 0.008, 0.01, c.k('#a87c4c'));
    const bx = u.b - 0.06;
    f.rbox(sb, bx - 0.055, w0 + 0.085, bx + 0.035, w0 + 0.13, Y0 + 0.006, 0.02, c.k(u.i % 4 ? '#f2efe6' : '#c8362e'), { top: c.k('#a87c4c') });
    f.tri(sb, [bx + 0.035, Y0 + 0.026, w0 + 0.13], [bx + 0.058, Y0 + 0.026, w0 + 0.1075], [bx + 0.035, Y0 + 0.026, w0 + 0.085], c.k('#a87c4c'));
  }
}

// Weathering-steel infill: rusted corten houses linked by glass stair slots, with saw-cut shed roofs that tip left and
// right alternately and black steel outside stairs.
function buildCorten(lot: Lot): void {
  const c = mk(lot, 38);
  const { f } = c;
  const sb = f.b.s;
  const steel = c.k('#34383e');
  row(c, {
    ground: rgb('#a09c92'), unitW: 0.36, depth: 0.5, setback: 0.32, base: 0.02, baseCol: rgb('#8a867e'), fh: 0.108,
    floors: () => 3,
    palette: [rgb('#b0603a'), rgb('#9c5434'), rgb('#c07040')],
    body: (cc, u) => {
      const slot = 0.07;
      const left = u.i % 2 === 0;
      const a = left ? u.a : u.a + slot, b = left ? u.b - slot : u.b;
      const h = 3 * u.fh;
      f.rbox(sb, a, u.v0, b, u.v1, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.7)) });
      // plate joints
      detail(f, () => {
        for (let k = 1; k < 4; k++) fq(f, sb, a + (k * (b - a)) / 4 - 0.0015, a + (k * (b - a)) / 4 + 0.0015, u.y + 0.004, u.y + h - 0.004, u.v1 + 0.0015, cc.wc(shade(u.col, 0.78)));
      });
      // glass stair slot
      const s0 = left ? b : u.a, s1 = left ? u.b : a;
      f.rbox(sb, s0, u.v0 + 0.02, s1, u.v1 - 0.06, u.y, h - 0.03, steel);
      for (let k = 0; k < 6; k++) pane(cc, s0 + 0.01, s1 - 0.01, u.y + 0.008 + k * 0.048, u.y + 0.05 + k * 0.048, u.v1 - 0.06, u.i * 7 + k + u.row * 20);
      // big offset windows with black steel boxes
      for (let k = 0; k < 3; k++) {
        const y = u.y + k * u.fh;
        const ww = (b - a) * (k === 1 ? 0.62 : 0.4);
        const x = k === 1 ? (a + b) / 2 : (k + u.i) % 2 ? a + ww / 2 + 0.024 : b - ww / 2 - 0.024;
        f.rbox(sb, x - ww / 2 - 0.008, u.v1 + 0.0032, x + ww / 2 + 0.008, u.v1 + 0.022, y + 0.084, 0.008, steel);
        fq(f, sb, x - ww / 2 - 0.006, x + ww / 2 + 0.006, y + 0.02, y + 0.084, u.v1 + 0.003, steel);
        pane(cc, x - ww / 2, x + ww / 2, y + 0.026, y + 0.078, u.v1 + 0.0004, u.i * 3 + k + u.row * 11);
      }
      lantern(cc, (s0 + s1) / 2, u.v1 - 0.04, u.y + 0.09);
      if (u.i === u.n - 1) windowRows(f, a, u.v0, b, u.v1, 1, rowYs(u.y, 3, u.fh, 0.03), cc.seed + 5, { bays: 2, wFrac: 0.3, winH: 0.046, lit: cc.lit });
      // shed roof tipping left or right
      const top = u.y + h;
      const rise = 0.085;
      const hiL = left ? rise : 0.012, hiR = left ? 0.012 : rise;
      const prof: Pt[] = [[a, top], [b, top], [b, top + hiR], [a, top + hiL]];
      extrudeV(f, prof, u.v0, u.v1, u.col, u.col);
      f.quad(sb, [a - 0.004, top + hiL + 0.006, u.v1 + 0.012], [b + 0.004, top + hiR + 0.006, u.v1 + 0.012], [b + 0.004, top + hiR + 0.006, u.v0 - 0.004], [a - 0.004, top + hiL + 0.006, u.v0 - 0.004], cc.k('#c8ccd0'));
    },
    extra: (cc, u) => {
      const left = u.i % 2 === 0;
      const x = left ? u.b - 0.035 : u.a + 0.035;
      // open steel stair in front of the slot
      for (let k = 0; k < 9; k++) f.rbox(f.b.m, x - 0.028, u.v1 + 0.085 - k * 0.011, x + 0.028, u.v1 + 0.096 - k * 0.011, u.y + (k + 1) * (u.fh / 9) - 0.006, 0.005, steel);
      f.rbox(f.b.m, x - 0.028, u.v1 - 0.058, x + 0.028, u.v1 - 0.003, u.y + u.fh, 0.005, steel);
      detail(f, () => {
        for (const s of [-0.028, 0.025]) f.rbox(f.b.m, x + s, u.v1 - 0.006, x + s + 0.003, u.v1 - 0.003, u.y + u.fh + 0.005, 0.03, steel);
      });
      if (u.row === 0) detail(f, () => shrub(f, left ? u.a + 0.06 : u.b - 0.06, u.v1 + 0.15, 0.028, cc.k('#c8a85a'), 0.07, Y0));
    },
  });
}

// 3D-printed earth terrace: walls laid down in rippling ribbed coils (after printed-clay pilots such as TECLA), each
// house a rounded bay with an oval window, a domed skylight and a planted roof.
function buildPrinted(lot: Lot): void {
  const c = mk(lot, 39);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#a8a67e'), unitW: 0.34, depth: 0.46, setback: 0.34, base: 0, fh: 0.115,
    floors: (i, _n, r) => (i % 2 === 0 && r > 0.25 ? 3 : 2),
    palette: [rgb('#c8845a'), rgb('#d4966a'), rgb('#bc7850'), rgb('#d8a878')],
    body: (cc, u) => {
      const h = u.fl * u.fh;
      const bulge = 0.085;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - 0.03, u.y, h, u.col, { top: cc.wc(shade(u.col, 0.8)) });
      // curved front in printed coils; every coil a little in or out
      const seg = 8;
      const coils = u.fl * 5;
      const ch = h / coils;
      const curve = (t: number, out: number): Pt => [u.a + 0.006 + t * (u.w - 0.012), u.v1 - 0.03 + Math.sin(t * Math.PI) * (bulge + out)];
      for (let k = 0; k < coils; k++) {
        const out = k % 2 ? 0.006 : -0.001;
        const col = cc.wc(shade(u.col, k % 2 ? 1.08 : 0.92));
        for (let q = 0; q < seg; q++) {
          const p = curve(q / seg, out), r = curve((q + 1) / seg, out);
          f.quad(sb, [p[0], u.y + k * ch, p[1]], [r[0], u.y + k * ch, r[1]], [r[0], u.y + (k + 1) * ch, r[1]], [p[0], u.y + (k + 1) * ch, p[1]], col);
        }
      }
      // the coping is the top coil pushed forward, so its facets stay parallel to the coil's
      const top = (coils - 1) % 2 ? 0.006 : -0.001;
      const lip = (t: number): Pt => { const q = curve(t, top); return [q[0], q[1] + 0.008]; };
      for (let q = 0; q < seg; q++) {
        const p = lip(q / seg), r = lip((q + 1) / seg);
        f.quad(sb, [p[0], u.y + h + 0.006, p[1]], [r[0], u.y + h + 0.006, r[1]], [r[0], u.y + h + 0.006, u.v1 - 0.032], [p[0], u.y + h + 0.006, u.v1 - 0.032], cc.k('#f0d8b4'));
        f.quad(sb, [p[0], u.y + h - 0.004, p[1]], [r[0], u.y + h - 0.004, r[1]], [r[0], u.y + h + 0.006, r[1]], [p[0], u.y + h + 0.006, p[1]], cc.k('#f0d8b4'));
      }
      // oval windows and a tall slot door set just proud of the curve
      const vf = u.v1 - 0.03 + bulge + 0.01;
      for (let k = 0; k < u.fl; k++) {
        const y = u.y + k * u.fh;
        if (k === 0) {
          archAt(cc, u.m, vf, 0.04, u.y, u.y + 0.098, cc.k('#f0d8b4'), false, 0, 0);
          archAt(cc, u.m, vf, 0.029, u.y, u.y + 0.086, cc.k('#5a3c2a'), false, 0, 0.003);
          lantern(cc, u.m + 0.055, vf - 0.002, u.y + 0.064);
          continue;
        }
        const cy = y + 0.055;
        const ring = (rx: number, ry: number): Pt[] => Array.from({ length: 10 }, (_, i) => [u.m + Math.cos((i / 10) * Math.PI * 2) * rx, cy + Math.sin((i / 10) * Math.PI * 2) * ry] as Pt);
        poly(f, sb, vf, ring(0.056, 0.04), cc.k('#f0d8b4'));
        const on = cc.lit > 0 && hash01(cc.seed + k, u.i + u.row, BAND + 77) < cc.lit * 0.85;
        poly(f, f.b.g, vf + 0.003, ring(0.044, 0.03), dayGlassTint(cc.k('#5a7888'), WARM_LIT, on, 0.15), on ? 0.45 : 0);
      }
      if (u.i === u.n - 1) windowRows(f, u.a, u.v0, u.b, u.v1 - 0.03, 1, rowYs(u.y, u.fl, u.fh, 0.032), cc.seed + 4, { bays: 2, wFrac: 0.24, winH: 0.05, lit: cc.lit });
    },
    roof: (cc, u) => {
      const top = u.y + u.fl * u.fh;
      parapetRing(f, u.a, u.b, u.v0, u.v1 - 0.032, top, 0.024, u.col, cc.k('#f0d8b4'));
      deck(f, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, u.v1 - 0.044, top + 0.006, cc.k('#7aa450'));
      const dv = u.v0 + 0.14;
      f.cyl(sb, u.m, top + 0.006, dv, 0.06, 0.03, u.col, 12, 0.055, cc.k('#f0d8b4'));
      f.dome(f.b.g, u.m, top + 0.036, dv, 0.042, dayGlassTint(cc.k('#8ab0c0'), WARM_LIT, cc.lit > 0, 0.15), 10, 3, 0.8, cc.lit > 0 ? 0.34 : 0);
    },
    extra: (cc, u) => {
      if (u.row !== 0) return;
      detail(f, () => {
        for (let k = 0; k < 3; k++) f.cyl(sb, u.m - 0.02 + k * 0.014, Y0, u.v1 + 0.12 + k * 0.035, 0.026, 0.006, cc.k('#d8c4a0'), 8);
        shrub(f, u.a + 0.035, u.v1 + 0.11, 0.026, cc.k('#8aa05a'), 0.05, Y0);
      });
    },
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Catalog                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  t2_porto_ribeira: 'cafe crates fish barrel',
  t2_krakow_attic: 'lamp bench cart flowers',
  t2_sanaa_gypsum: 'urn crates veg bench',
  t2_procida_corricella: 'fish barrel crates pots',
  t2_huizhou_horsehead: 'urn pots bench bike',
  t2_gdansk_terraces: 'lamp bench cafe crates',
  t2_chefchaouen_blue: 'urn pots crates bench',
  t2_hoi_an_lantern: 'pots bike crates topiary',
  t2_sibiu_eyes: 'lamp bench cart flowers',
  t2_bologna_portico: 'cafe bike planter lamp',
  t2_singapore_deco: 'pots bike bins lamp',
  t2_penang_straits: 'pots urn bench bike',
  t2_demerara_stilt: 'wash butt veg bench',
  t2_jellybean_row: 'bins wash bench mail',
  t2_tbilisi_gallery: 'pots bench wash cafe',
  t2_plovdiv_revival: 'bench urn flowers lamp',
  t2_buenos_aires_chorizo: 'cafe pots lamp bins',
  t2_asmara_drum: 'cafe lamp bike planter',
  t2_napier_deco: 'lamp planter bench sign',
  t2_brighton_verandah: 'flowers bench bins bike',
  t2_lancashire_backs: 'wash bins coop bike',
  t2_port_of_spain_fretwork: 'pots bench butt veg',
  t2_macau_arcade: 'cafe crates lamp bike',
  t2_milan_ringhiera: 'bike cafe pots bins',
  t2_zanzibar_baraza: 'urn bike crates bench',
  t2_valparaiso_ascensor: 'bench pots lamp wash',
  t2_moriyama_boxes: 'planter bike bench rocks',
  t2_bedzed_cowls: 'veg butt rack bins',
  t2_iquique_half_houses: 'wash crates bike veg pots',
  t2_norwich_passive: 'veg butt rack bins swing',
  t2_cambridge_chimney_blades: 'rack veg bench bins',
  t2_london_great_arches: 'planter lamp bike bench',
  t2_mulhouse_greenhouse: 'veg butt bike picnic',
  t2_rooftop_popups: 'cafe planter rack vending',
  t2_stacked_gable_bars: 'bike planter bench rack bins',
  t2_saigon_tube: 'vending bike pots parasol',
  t2_freiburg_solar_canopy: 'rack veg sandbox bench',
  t2_amsterdam_self_build_quay: 'planter bike bench bins',
  t2_corten_stair_infill: 'bike planter bins rocks',
  t2_printed_coil_terrace: 'veg planter bike bench',
};

export const RES_TOWNHOUSES2_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  // Age I (10)
  { id: 't2_porto_ribeira', label: 'Porto Riverside Tile-Front Houses', style: 'Portuguese Riverfront', fn: buildPorto, structures: ['townhouse'], minEra: 1 },
  { id: 't2_krakow_attic', label: 'Krakow Renaissance Attic-Crest Houses', style: 'Polish Renaissance', fn: buildKrakow, structures: ['townhouse'], minEra: 1 },
  { id: 't2_sanaa_gypsum', label: "Sana'a Gypsum-Lace Tower Houses", style: 'Yemeni Tower House', fn: buildSanaa, structures: ['townhouse'], minEra: 1 },
  { id: 't2_procida_corricella', label: 'Procida Boat-Arch Fishing Houses', style: 'Neapolitan Harbour', fn: buildProcida, structures: ['townhouse'], minEra: 1 },
  { id: 't2_huizhou_horsehead', label: 'Huizhou Horse-Head-Wall Canal Lane', style: 'Huizhou Vernacular', fn: buildHuizhou, structures: ['townhouse'], minEra: 1 },
  { id: 't2_gdansk_terraces', label: 'Gdansk Stoop-Terrace Gable Houses', style: 'Gdansk Mannerist', fn: buildGdansk, structures: ['townhouse'], minEra: 1 },
  { id: 't2_chefchaouen_blue', label: 'Chefchaouen Blue-Wash Medina Houses', style: 'Moroccan Medina', fn: buildChefchaouen, structures: ['townhouse'], minEra: 1 },
  { id: 't2_hoi_an_lantern', label: 'Hoi An Lantern Shop-Houses', style: 'Vietnamese Merchant Port', fn: buildHoiAn, structures: ['townhouse'], minEra: 1 },
  { id: 't2_sibiu_eyes', label: 'Sibiu Eyelid-Dormer Houses', style: 'Transylvanian Saxon', fn: buildSibiu, structures: ['townhouse'], minEra: 1 },
  { id: 't2_bologna_portico', label: 'Bologna Timber-Portico Houses and Tower', style: 'Emilian Portico', fn: buildBologna, structures: ['townhouse'], minEra: 1 },
  // Age II (16)
  { id: 't2_singapore_deco', label: 'Singapore Deco Five-Foot-Way Shophouses', style: 'Singapore Art Deco', fn: buildSingDeco, structures: ['townhouse'], minEra: 3 },
  { id: 't2_penang_straits', label: 'Penang Jack-Roof Shophouses', style: 'Straits Eclectic', fn: buildPenang, structures: ['townhouse'], minEra: 2 },
  { id: 't2_demerara_stilt', label: 'Demerara Stilt-and-Shutter Houses', style: 'Guyanese Timber', fn: buildDemerara, structures: ['townhouse'], minEra: 2 },
  { id: 't2_jellybean_row', label: 'Newfoundland Jellybean Hill Row', style: 'Newfoundland Clapboard', fn: buildJellybean, structures: ['townhouse'], minEra: 2 },
  { id: 't2_tbilisi_gallery', label: 'Tbilisi Carved-Gallery Houses', style: 'Old Tbilisi', fn: buildTbilisi, structures: ['townhouse'], minEra: 2 },
  { id: 't2_plovdiv_revival', label: 'Plovdiv Jutting Revival Houses', style: 'Bulgarian National Revival', fn: buildPlovdiv, structures: ['townhouse'], minEra: 2 },
  { id: 't2_buenos_aires_chorizo', label: 'Buenos Aires Patio Chorizo Houses', style: 'Italianate Criollo', fn: buildChorizo, structures: ['townhouse'], minEra: 2 },
  { id: 't2_asmara_drum', label: 'Asmara Rounded-Tower Modern Houses', style: 'Eritrean Rationalism', fn: buildAsmara, structures: ['townhouse'], minEra: 3 },
  { id: 't2_napier_deco', label: 'Napier Sunburst-Parapet Terrace', style: 'Pacific Art Deco', fn: buildNapier, structures: ['townhouse'], minEra: 3 },
  { id: 't2_brighton_verandah', label: 'Brighton Bow-Front Canopy Houses', style: 'English Regency Seaside', fn: buildBrighton, structures: ['townhouse'], minEra: 2 },
  { id: 't2_lancashire_backs', label: 'Lancashire Back-Yard Mill Terrace', style: 'Northern Industrial Terrace', fn: buildLancashire, structures: ['townhouse'], minEra: 2 },
  { id: 't2_port_of_spain_fretwork', label: 'Trinidad Gingerbread Fretwork Houses', style: 'Caribbean Gingerbread', fn: buildGingerbread, structures: ['townhouse'], minEra: 3 },
  { id: 't2_macau_arcade', label: 'Macau Wave-Pavement Arcade Houses', style: 'Macanese Portuguese', fn: buildMacau, structures: ['townhouse'], minEra: 2 },
  { id: 't2_milan_ringhiera', label: 'Milan Railing-Gallery Courtyard House', style: 'Lombard Ringhiera', fn: buildRinghiera, structures: ['townhouse'], minEra: 2 },
  { id: 't2_zanzibar_baraza', label: 'Zanzibar Bench-and-Oriel Merchant Row', style: 'Swahili Coral Town', fn: buildZanzibar, structures: ['townhouse'], minEra: 2 },
  { id: 't2_valparaiso_ascensor', label: 'Valparaiso Stair-and-Funicular Houses', style: 'Chilean Hill Port', fn: buildValpo, structures: ['townhouse'], minEra: 3 },
  // Age III (14)
  { id: 't2_moriyama_boxes', label: 'Tokyo Scattered White-Box House', style: 'Japanese Minimal Cluster', fn: buildMoriyama, structures: ['townhouse'], minEra: 5 },
  { id: 't2_bedzed_cowls', label: 'Zero-Carbon Wind-Cowl Terrace', style: 'Eco-Village', fn: buildBedzed, structures: ['townhouse'], minEra: 5 },
  { id: 't2_iquique_half_houses', label: 'Chilean Half-and-Infill Houses', style: 'Incremental Housing', fn: buildQuinta, structures: ['townhouse'], minEra: 4 },
  { id: 't2_norwich_passive', label: 'Norwich Lopsided-Roof Passive Terrace', style: 'Passive-House Terrace', fn: buildGoldsmith, structures: ['townhouse'], minEra: 5 },
  { id: 't2_cambridge_chimney_blades', label: 'Cambridge Chimney-Blade Courtyard Terrace', style: 'Contemporary Brick Terrace', fn: buildAccordia, structures: ['townhouse'], minEra: 4 },
  { id: 't2_london_great_arches', label: 'London Great-Arch Brick Houses', style: 'New London Vernacular', fn: buildMcgrath, structures: ['townhouse'], minEra: 4 },
  { id: 't2_mulhouse_greenhouse', label: 'Mulhouse Greenhouse-Loft Houses', style: 'Greenhouse Housing', fn: buildMulhouse, structures: ['townhouse'], minEra: 4 },
  { id: 't2_rooftop_popups', label: 'Brick Terrace with Rooftop Pop-Ups', style: 'Rooftop Infill', fn: buildPopup, structures: ['townhouse'], minEra: 4 },
  { id: 't2_stacked_gable_bars', label: 'Crossed Stacked-Gable Houses', style: 'Stacked House Forms', fn: buildVitra, structures: ['townhouse'], minEra: 4 },
  { id: 't2_saigon_tube', label: 'Saigon Breeze-Block Tube Houses', style: 'Vietnamese Tube House', fn: buildHcmc, structures: ['townhouse'], minEra: 4 },
  { id: 't2_freiburg_solar_canopy', label: 'Freiburg Solar-Canopy Timber Houses', style: 'Plus-Energy Settlement', fn: buildVauban, structures: ['townhouse'], minEra: 5 },
  { id: 't2_amsterdam_self_build_quay', label: 'Amsterdam Self-Build Quay Houses', style: 'Dutch Waterfront Infill', fn: buildBorneo, structures: ['townhouse'], minEra: 4 },
  { id: 't2_corten_stair_infill', label: 'Weathered-Steel Shed-Roof Infill', style: 'Corten Infill', fn: buildCorten, structures: ['townhouse'], minEra: 4 },
  { id: 't2_printed_coil_terrace', label: '3D-Printed Ribbed-Clay Terrace', style: 'Printed Earth', fn: buildPrinted, structures: ['townhouse'], minEra: 5 },
], YARDS);
