/**
 * 35 townhouses ('townhouse'). Registered via this file's RES_TOWNHOUSES_CATALOG array.
 *
 * Narrow-front attached rows: party walls to the sides, stoops and doors to the street (+v), a different roofline
 * for every house so a street of them reads as several buildings. 12 Age I (minEra 1), 12 Age II (minEra 2-3),
 * 11 Age III (minEra 4-5). Reserved random salt band: 3350-3399 (design index added to 3350).
 *
 * Invariants kept by every builder: merged vertex-colour batches only, everything inside the lot, no emissive on
 * boarded / unpowered lots (`c.lit` is 0 there), residential window glow only through `windowRows`
 * (0.23-0.88) and steady lanterns at 2.85, fine props inside `detail()`, no shared face planes.
 */
import { rgb, shade, type GeoBatch, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  balconyRow,
  bayStack,
  chimneyStack,
  detail,
  fence,
  hash01,
  lampPost,
  mix,
  pad,
  rowYs,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import { archFace } from '../heroKit.ts';
import { flowerPatch, groundRect, shrub } from '../homeVariants.ts';
import { WARM_LIT, dayGlassTint } from '../world/shared.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, wallWindows, winTrim } from './resTrim.ts';

type Fr = Lot['f'];
type Pt = [number, number];

const Y0 = 0.008;
const BAND = 3350;
const LANTERN = rgb('#ffd480');
const WOOD = rgb('#7a5a3e');
const GLASS_DAY = rgb('#4a5a6a');
const LEAF = rgb('#5a9440');
const LEAF_DARK = rgb('#3f7c35');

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
  seed: number;
  idx: number;
  rr: (k: number) => number;
}

function mk(lot: Lot, idx: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * (601 + idx * 2) + lot.ty * 43 + idx * 7;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (col: RGB) => weatherCol(lot, col),
    seed,
    idx,
    rr: (k: number) => hash01(seed + k * 19, k * 31 + 7, BAND + idx),
  };
}

function ground(c: C, col: RGB): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col), 0, Y0);
}

/** One house of the row. */
interface U {
  i: number;
  n: number;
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
  trim: RGB;
  r: number;
  doorU: number;
}

interface WinSpec {
  h?: number;
  w?: number;
  bays?: (u: U) => number;
  col?: RGB;
  sill?: RGB | null;
  lintel?: RGB | null;
  mullion?: RGB | null;
  ground?: boolean;
  upper?: boolean;
}

interface DoorSpec {
  w: number;
  h: number;
  col: RGB;
  frame?: RGB;
  pos?: (u: U) => number;
  steps?: number;
  stepCol?: RGB;
  lantern?: boolean;
}

interface RowSpec {
  ground: RGB;
  unitW: number;
  weights?: number[];
  v0f?: number;
  v1f?: number;
  inset?: number;
  padL?: number;
  padR?: number;
  gap?: number;
  floors: (i: number, n: number, r: number) => number;
  palette: RGB[];
  trim: RGB;
  base?: number;
  baseCol?: RGB;
  fh?: number;
  topCol?: RGB;
  /** Colour of a string course at every floor line above the ground floor. */
  bands?: RGB;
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

/** Steady porch lantern (a dull box when the lot is dark). */
function lantern(c: C, u: number, v: number, y: number): void {
  if (c.lit > 0 && !c.boarded) c.f.box(c.f.b.e, u, y, v, 0.018, 0.02, 0.018, LANTERN, { e: 2.85 });
  else c.f.box(c.f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#6d737c'));
}

function doorAt(c: C, u: U, d: DoorSpec, rise: number): void {
  const f = c.f, sb = f.b.s;
  const du = u.doorU, hw = d.w / 2;
  f.rbox(sb, du - hw - 0.008, u.v1, du + hw + 0.008, u.v1 + 0.008, u.y, d.h + 0.008, c.wc(d.frame ?? u.trim));
  f.rbox(sb, du - hw, u.v1 + 0.009, du + hw, u.v1 + 0.016, u.y, d.h, c.wc(d.col));
  doorTrimAt(f, du, u.v1, 0, 1, u.y, d.w, d.h, c.wc(d.col), 0.016, { trim: c.wc(d.frame ?? u.trim), hood: c.wc(shade(u.col, 0.6)) });
  if (d.steps) steps(c, du, hw + 0.016, u.v1 + 0.006, rise, d.steps, d.stepCol ?? u.trim);
  if (d.lantern !== false) lantern(c, du + hw + 0.024, u.v1 + 0.016, u.y + d.h - 0.006);
}

function windowsOf(c: C, u: U, s: RowSpec): void {
  const w = s.win ?? {};
  const wh = w.h ?? 0.052;
  const sillOff = Math.max(0.01, (u.fh - wh) / 2);
  const ys = rowYs(u.y, u.fl, u.fh, sillOff);
  const o = (bays: number) => ({ bays, wFrac: w.w ?? 0.6, winH: wh, lit: c.lit, col: w.col, sill: w.sill, lintel: w.lintel, mullion: w.mullion });
  for (let k = 0; k < u.fl; k++) {
    if (k === 0 && w.ground === false) continue;
    if (k > 0 && w.upper === false) continue;
    const sd = c.seed + u.i * 31 + k * 7;
    if (k === 0 && s.door) {
      const hw = s.door.w / 2 + 0.018;
      const parts: Array<[number, number]> = [[u.a, u.doorU - hw], [u.doorU + hw, u.b]];
      for (const [ra, rb] of parts) {
        if (rb - ra > 0.07) windowRows(c.f, ra, u.v0, rb, u.v1, 0, [ys[0]], sd, o(Math.max(1, Math.round((rb - ra) / 0.12))));
      }
    } else {
      windowRows(c.f, u.a, u.v0, u.b, u.v1, 0, [ys[k]], sd, o(w.bays ? w.bays(u) : Math.max(1, Math.round(u.w / 0.11))));
    }
  }
}

/** Builds the party-walled row: plinth, walls, windows, door, then the design's own roof and extras. */
function row(c: C, s: RowSpec): U[] {
  const { f, hu, hv } = c;
  const sb = f.b.s;
  ground(c, s.ground);
  const inset = s.inset ?? 0.03;
  const L = -hu + 0.02 + (s.padL ?? inset);
  const R = hu - 0.02 - (s.padR ?? inset);
  const n = Math.max(1, Math.round((R - L) / s.unitW));
  const gap = s.gap ?? 0;
  const wOff = Math.floor(c.rr(2) * (s.weights?.length ?? 1));
  const wts = Array.from({ length: n }, (_, i) => (s.weights ? s.weights[(i + wOff) % s.weights.length] : 1));
  const wsum = wts.reduce((p, q) => p + q, 0);
  const avail = R - L - gap * (n - 1);
  const v0 = hv * (s.v0f ?? -0.78);
  const v1 = hv * (s.v1f ?? 0.36);
  const base = s.base ?? 0.03;
  const fh = s.fh ?? FLOOR_H;
  const pal = s.palette;
  const off = Math.floor(c.rr(1) * pal.length);
  const out: U[] = [];
  let x = L;
  for (let i = 0; i < n; i++) {
    const w = (avail * wts[i]) / wsum;
    const a = x, b = x + w;
    x = b + gap;
    const r = c.rr(10 + i);
    const fl = s.floors(i, n, r);
    const col = c.wc(pal[(i + off) % pal.length]);
    const y = Y0 + base;
    const u: U = { i, n, a, b, w, m: (a + b) / 2, v0, v1, y, fl, fh, top: y + fl * fh, col, trim: c.wc(s.trim), r, doorU: 0 };
    u.doorU = a + w * (s.door?.pos ? s.door.pos(u) : i % 2 === 0 ? 0.3 : 0.7);
    if (base > 0.004) f.rbox(sb, a, v0, b, v1 + 0.006, Y0, base, c.wc(s.baseCol ?? shade(col, 0.78)), { top: c.wc(shade(s.baseCol ?? col, 0.9)) });
    if (s.body) s.body(c, u);
    else {
      f.rbox(sb, a, v0, b, v1, y, fl * fh, col, { top: c.wc(s.topCol ?? shade(col, 0.7)) });
      windowsOf(c, u, s);
      if (s.door) doorAt(c, u, s.door, base);
      if (s.bands) {
        for (let k = 1; k < fl; k++) f.rbox(sb, a + 0.002, v1 - 0.01, b - 0.002, v1 + 0.005, y + k * fh - 0.005, 0.01, c.wc(s.bands));
      }
    }
    if (s.roof) s.roof(c, u);
    if (s.extra) s.extra(c, u);
    out.push(u);
  }
  return out;
}

/** Front-facing flat quad on the wall plane v (outward +v), spanning u0..u1 and y0..y1. */
function fq(f: Fr, bat: GeoBatch, u0: number, u1: number, y0: number, y1: number, v: number, col: RGB, e = 0): void {
  f.face(bat, 0, v, 0, 1, u0, u1, y0, y1, col, e, 0);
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

/**
 * Flat roof deck drawn as two triangles. A flat quad of a pale neutral colour is re-tinted by the city roof grade
 * (it turns into a terracotta slab), so roofs that must keep their own colour are emitted as triangles.
 */
function deck(f: Fr, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  f.tri(f.b.s, [u0, y, v1], [u1, y, v1], [u1, y, v0], col);
  f.tri(f.b.s, [u0, y, v1], [u1, y, v0], [u0, y, v0], col);
}

/** Cone or drum tower: wall cylinder topped by a roof cone. */
function turret(f: Fr, u: number, v: number, y: number, r: number, h: number, wall: RGB, capH: number, cap: RGB, seg = 12): void {
  f.cyl(f.b.s, u, y, v, r, h, wall, seg, r, shade(wall, 0.9));
  f.cyl(f.b.s, u, y + h, v, r + 0.012, capH, cap, seg, 0);
}

/** Pairs of louvred shutters beside each window of a floor (call after windows; the panes sit at +0.004). */
function shutters(c: C, u: U, k: number, bays: number, wFrac: number, winH: number, col: RGB, vFace = u.v1): void {
  const bw = u.w / bays;
  const hw = (bw * wFrac) / 2;
  const sillOff = Math.max(0.01, (u.fh - winH) / 2);
  const y0 = u.y + k * u.fh + sillOff;
  for (let q = 0; q < bays; q++) {
    const cu = u.a + (q + 0.5) * bw;
    for (const sgn of [-1, 1]) {
      const e = cu + sgn * (hw + 0.011);
      fq(c.f, c.f.b.s, e - 0.0085, e + 0.0085, y0, y0 + winH, vFace + 0.005, col);
    }
  }
}

/** Dormer on a front roof slope that rises from `top` at the eave line (vEave) to `top + h` at vRidge. */
function dormer(c: C, cu: number, w: number, top: number, vEave: number, vRidge: number, h: number, wall: RGB, roof: RGB, seed: number, depth = 0.05): void {
  const f = c.f;
  const t = 0.42;
  const vd = vEave + (vRidge - vEave) * t;
  const yb = top + h * t;
  const dh = 0.06;
  f.rbox(f.b.s, cu - w / 2, vd - depth, cu + w / 2, vd, yb, dh, wall);
  windowRows(f, cu - w / 2, vd - depth, cu + w / 2, vd, 0, [yb + 0.01], seed, { bays: 1, wFrac: 0.6, winH: dh - 0.018, lit: c.lit });
  gableV(f, cu - w / 2 - 0.006, cu + w / 2 + 0.006, vd - depth, vd, yb + dh, 0.032, roof, wall, 0.006);
}

/** Wooden window box with a green top, near-only. */
function flowerBox(c: C, u: number, v: number, y: number, w: number, bloom?: RGB): void {
  detail(c.f, () => {
    c.f.box(c.f.b.s, u, y, v, w, 0.011, 0.014, c.wc(WOOD), { top: c.wc(LEAF) });
    if (bloom) for (const d of [-0.3, 0, 0.3]) c.f.box(c.f.b.s, u + d * w, y + 0.011, v, 0.007, 0.006, 0.007, c.wc(bloom));
  });
}

/** Round-headed door / window recess on the front plane. */
function archAt(c: C, u: number, vFace: number, hw: number, y0: number, y1: number, col: RGB, lit = false, k = 0): void {
  if (lit && c.lit > 0 && !c.boarded) {
    archFace(c.f, c.f.b.g, 0, vFace, 0, 1, u, hw, y0, y1, dayGlassTint(col, WARM_LIT, true, 0.15), 0.35 + 0.4 * hash01(c.seed + k, 5, 3360), 0.004);
  } else {
    archFace(c.f, c.f.b.s, 0, vFace, 0, 1, u, hw, y0, y1, col, 0, 0.004);
  }
}

/** A single bright pane of glass-or-lit-window on the front plane (used where windowRows cannot reach). */
function pane(c: C, u0: number, u1: number, y0: number, y1: number, v: number, k: number, day: RGB = GLASS_DAY): void {
  const on = c.lit > 0 && !c.boarded && hash01(c.seed + k * 13, k + 4, 3362) < Math.min(0.9, c.lit * 0.9);
  fq(c.f, c.f.b.g, u0, u1, y0, y1, v + 0.004, dayGlassTint(day, WARM_LIT, on, 0.15), on ? 0.42 + 0.3 * hash01(c.seed + k, 9, 3363) : 0);
  winTrim(c.f, 0, v, 0, 1, u0, u1, y0, y1, 0.004);
}

function mergons(f: Fr, a: number, b: number, v: number, y: number, n: number, col: RGB, depth = 0.012): void {
  const step = (b - a) / n;
  for (let k = 0; k < n; k += 2) f.rbox(f.b.s, a + k * step, v - depth, a + (k + 1) * step, v, y, 0.018, col, { top: shade(col, 1.08) });
}

/* ------------------------------------------------------------------------------------------ */
/* AGE I                                                                                        */
/* ------------------------------------------------------------------------------------------ */

// Lubeck Hanseatic merchant houses (Mengstrasse / Breite Strasse): red-brick gables stepping up to pinnacles, rows of
// pointed blind niches, a green copper roof behind the gable and a loading hoist at the top.
// Modelled from general knowledge of Hanseatic brick Gothic; no individual house is copied.
function buildLubeck(lot: Lot): void {
  const c = mk(lot, 0);
  const { f } = c;
  const sb = f.b.s;
  const stone = c.wc(rgb('#e4d8bf'));
  const copper = c.wc(rgb('#6fa690'));
  const niche = c.wc(rgb('#6a3a30'));
  row(c, {
    ground: rgb('#b8ac96'), unitW: 0.34, weights: [1, 0.9, 1.12], v0f: -0.8, v1f: 0.3,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#b0614a'), rgb('#a35541'), rgb('#bb6f52'), rgb('#9d4f3f')],
    trim: rgb('#e4d8bf'), base: 0.03, baseCol: rgb('#cbbfa6'), fh: 0.1, bands: rgb('#ddd0b6'),
    win: { h: 0.05, w: 0.5, bays: (u) => (u.w > 0.33 ? 2 : 1), sill: rgb('#e8dcc4') },
    door: { w: 0.05, h: 0.075, col: rgb('#5d3f2b'), frame: rgb('#e4d8bf'), steps: 2 },
    roof: (cc, u) => {
      const g = 0.02, stepsN = 4, sh = 0.04;
      const taper = (u.w / 2 - 0.035) / stepsN;
      for (let k = 0; k < stepsN; k++) {
        const half = u.w / 2 - 0.004 - k * taper;
        f.rbox(sb, u.m - half, u.v1 - g, u.m + half, u.v1, u.top + k * sh, sh, u.col, { top: stone });
      }
      const rows: Array<[number, number[], number]> = [[0, [-0.27, 0, 0.27], 0.07], [1, [-0.15, 0.15], 0.06], [2, [0], 0.055]];
      for (const [k, offs, hwf] of rows) {
        for (const o of offs) archAt(cc, u.m + o * u.w, u.v1, hwf * u.w, u.top + k * sh + 0.004, u.top + (k + 1) * sh - 0.004, niche);
      }
      gableV(f, u.a, u.b, u.v0, u.v1 - g, u.top, 0.15, copper, u.col, 0, false);
      const pin = u.top + stepsN * sh;
      f.rbox(sb, u.m - 0.012, u.v1 - g, u.m + 0.012, u.v1, pin, 0.02, u.col, { top: stone });
      detail(f, () => {
        for (const sgn of [-1, 1]) f.cyl(sb, u.m + sgn * (u.w / 2 - 0.02), u.top + 0.04, u.v1 - 0.01, 0.007, 0.034, stone, 5, 0);
        f.rbox(f.b.m, u.m - 0.004, u.v1, u.m + 0.004, u.v1 + 0.07, u.top + 0.09, 0.008, rgb('#6a4a35'));
        f.box(f.b.m, u.m, u.top + 0.07, u.v1 + 0.066, 0.004, 0.02, 0.004, rgb('#8a8f96'));
      });
    },
  });
}

// York jettied row (the Shambles): timber-framed upper floors that overhang the lane one storey at a time, black
// beams on cream plaster, clay-tile roofs alternating eave-on and gable-on. Modelled from general knowledge.
function buildYork(lot: Lot): void {
  const c = mk(lot, 1);
  const { f } = c;
  const sb = f.b.s;
  const timber = c.wc(rgb('#6e4f39'));
  const jet = 0.03;
  row(c, {
    ground: rgb('#a89e8a'), unitW: 0.3, weights: [1, 1.25, 0.85, 1.1], v0f: -0.8, v1f: 0.16,
    floors: (_i, _n, r) => (r > 0.4 ? 3 : 2),
    palette: [rgb('#efe6d0'), rgb('#e6d9b8'), rgb('#f0e0c0'), rgb('#e9dcc4')],
    trim: rgb('#6e4f39'), base: 0.02, fh: 0.1,
    body: (cc, u) => {
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, u.fh, u.col, { top: timber });
      windowRows(f, u.a, u.v0, u.b, u.v1, 0, [u.y + 0.025], cc.seed + u.i, { bays: 2, wFrac: 0.42, winH: 0.05, lit: cc.lit, col: rgb('#5a6a78'), mullion: rgb('#6e4f39') });
      f.rbox(sb, u.a + 0.02, u.v1 + 0.002, u.b - 0.02, u.v1 + 0.026, u.y + 0.034, 0.008, cc.wc(WOOD));
      for (let k = 1; k < u.fl; k++) {
        const vj = u.v1 + jet * k;
        const yk = u.y + k * u.fh;
        f.rbox(sb, u.a, u.v0, u.b, vj, yk, u.fh, u.col, { top: timber });
        windowRows(f, u.a, u.v0, u.b, vj, 0, [yk + 0.025], cc.seed + u.i * 5 + k, { bays: 2, wFrac: 0.5, winH: 0.05, lit: cc.lit, mullion: rgb('#6e4f39') });
        fq(f, sb, u.a, u.b, yk, yk + 0.014, vj + 0.006, timber);
        fq(f, sb, u.a, u.b, yk + u.fh - 0.012, yk + u.fh - 0.0005, vj + 0.006, timber);
        for (const p of [u.a + 0.012, u.m, u.b - 0.012]) fq(f, sb, p - 0.006, p + 0.006, yk + 0.014, yk + u.fh - 0.012, vj + 0.006, timber);
        detail(f, () => {
          for (const p of [u.a + 0.03, u.b - 0.03]) f.rbox(sb, p - 0.005, vj - jet, p + 0.005, vj, yk - 0.014, 0.014, timber);
        });
      }
      const dw = 0.045;
      f.rbox(sb, u.doorU - dw / 2, u.v1 + 0.005, u.doorU + dw / 2, u.v1 + 0.012, u.y, 0.072, cc.wc(rgb('#573f30')));
    },
    roof: (cc, u) => {
      const vTop = u.v1 + jet * (u.fl - 1);
      const tile = cc.wc(pickTile(cc, u.i));
      if (u.i % 2 === 0) {
        gableU(f, u.a, u.b, u.v0, vTop, u.top, 0.11, tile, 0.026);
        chimneyStack(f, u.a + 0.05, u.v0 + 0.12, u.top + 0.02, 0.1, cc.wc(rgb('#a8584a')), 0.04);
      } else {
        gableV(f, u.a, u.b, u.v0, vTop, u.top, 0.12, tile, u.col, 0.026);
        fq(f, sb, u.m - 0.004, u.m + 0.004, u.top, u.top + 0.12, vTop + 0.026 + 0.003, timber);
        chimneyStack(f, u.b - 0.05, u.v0 + 0.1, u.top + 0.02, 0.1, cc.wc(rgb('#a8584a')), 0.04);
      }
    },
  });
}

function pickTile(c: C, i: number): RGB {
  return [rgb('#b4573f'), rgb('#a8513d'), rgb('#bd6548')][(i + Math.floor(c.rr(3) * 3)) % 3];
}

// Old Delhi haveli row (Chandni Chowk lanes): red-sandstone and cream plaster, carved arched doors, projecting
// jharokha oriels under chhajja eaves, merlon parapets and chhatri kiosks on the roof.
function buildHaveli(lot: Lot): void {
  const c = mk(lot, 2);
  const { f } = c;
  const sb = f.b.s;
  const cream = c.wc(rgb('#ead9b2'));
  row(c, {
    ground: rgb('#c4b08c'), unitW: 0.38, weights: [1, 1.2, 0.9], v0f: -0.8, v1f: 0.28,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#c4694c'), rgb('#d3a76c'), rgb('#bd5a42'), rgb('#dcb98a')],
    trim: rgb('#ead9b2'), base: 0.025, baseCol: rgb('#a8553f'), fh: 0.095,
    win: { h: 0.048, w: 0.4, bays: () => 2, lintel: rgb('#ead9b2'), ground: false },
    roof: (cc, u) => {
      const arch = cc.wc(rgb('#573c29'));
      archAt(cc, u.m, u.v1, 0.03, u.y, u.y + 0.075, arch);
      f.rbox(sb, u.m - 0.045, u.v1 + 0.0015, u.m + 0.045, u.v1 + 0.003, u.y + 0.082, 0.01, cream);
      // chhajja eaves and a jharokha oriel
      pent(f, u.a, u.b, u.v1, u.y + u.fh + 0.012, u.v1 + 0.04, 0.015, cc.wc(shade(u.col, 0.85)));
      const ob = u.y + u.fh * 2;
      const ow = Math.min(0.15, u.w * 0.42);
      f.rbox(sb, u.m - ow / 2, u.v1, u.m + ow / 2, u.v1 + 0.04, ob, u.fh * 0.9, cream, { top: shade(cream, 0.8) });
      windowRows(f, u.m - ow / 2, u.v1, u.m + ow / 2, u.v1 + 0.04, 0, [ob + 0.022], cc.seed + u.i, { bays: 1, wFrac: 0.6, winH: 0.05, lit: cc.lit, col: rgb('#5a4a40') });
      f.dome(sb, u.m, ob + u.fh * 0.9, u.v1 + 0.02, ow * 0.54, cc.wc(rgb('#e4cf9c')), 10, 3, 0.7);
      // roof parapet of merlons, and a chhatri on every other house
      f.rbox(sb, u.a, u.v1 - 0.012, u.b, u.v1, u.top, 0.03, u.col, { top: cream });
      mergons(f, u.a, u.b, u.v1, u.top + 0.03, Math.max(4, Math.round(u.w / 0.05)), cream);
      f.rbox(sb, u.a, u.v0, u.a + 0.012, u.v1, u.top, 0.03, u.col, { top: cream });
      f.rbox(sb, u.b - 0.012, u.v0, u.b, u.v1, u.top, 0.03, u.col, { top: cream });
      f.rbox(sb, u.a + 0.012, u.v0, u.b - 0.012, u.v0 + 0.012, u.top, 0.03, u.col, { top: cream });
      f.flat(sb, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, u.v1 - 0.012, u.top + 0.004, cc.wc(rgb('#c9b793')));
      if (u.i % 2 === 0) {
        const cu = u.m, cv = u.v1 - 0.08, cy = u.top + 0.006;
        f.rbox(sb, cu - 0.042, cv - 0.042, cu + 0.042, cv + 0.042, cy, 0.008, cream);
        for (const [pu, pv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.rbox(sb, cu + pu * 0.034 - 0.005, cv + pv * 0.034 - 0.005, cu + pu * 0.034 + 0.005, cv + pv * 0.034 + 0.005, cy + 0.008, 0.05, cream);
        f.dome(sb, cu, cy + 0.058, cv, 0.05, cc.wc(rgb('#e8d5a4')), 10, 3);
        f.cyl(f.b.m, cu, cy + 0.098, cv, 0.004, 0.026, rgb('#d9b24a'), 5, 0.001);
      }
      detail(f, () => {
        if (!cc.boarded) shrub(f, u.a + 0.03, u.v1 + 0.06, 0.016, LEAF_DARK, 0.028, Y0);
      });
    },
  });
}

// Bergen Bryggen timber row: gable-front wooden merchant houses in ochre, red and white with a hoist in every
// gable, tall steep roofs and narrow alleys between the pairs.
function buildBryggen(lot: Lot): void {
  const c = mk(lot, 3);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#a89a7e'), unitW: 0.27, gap: 0.02, v0f: -0.82, v1f: 0.3, inset: 0.025,
    floors: (_i, _n, r) => (r > 0.45 ? 3 : 2),
    palette: [rgb('#d9a73e'), rgb('#bf5a44'), rgb('#ece4cf'), rgb('#c9862f'), rgb('#a7483a')],
    trim: rgb('#f4efe2'), base: 0.016, baseCol: rgb('#8b7a62'), fh: 0.1,
    win: { h: 0.044, w: 0.34, bays: () => 2, sill: rgb('#f4efe2'), lintel: rgb('#f4efe2') },
    door: { w: 0.04, h: 0.07, col: rgb('#5a3a28'), frame: rgb('#f4efe2'), steps: 1 },
    body: undefined,
    roof: (cc, u) => {
      const rh = 0.17;
      const roof = cc.wc(rgb('#b0583c'));
      gableV(f, u.a, u.b, u.v0, u.v1, u.top, rh, roof, u.col, 0.014);
      // clapboard lines on the walls and a loft hatch with a hoist beam in the gable
      detail(f, () => {
        const nb = Math.max(2, u.fl * 3);
        for (let k = 1; k < nb; k++) {
          const y = u.y + (k * (u.top - u.y)) / nb;
          fq(f, sb, u.a + 0.004, u.b - 0.004, y - 0.0015, y + 0.0015, u.v1 + 0.0026, cc.wc(shade(u.col, 0.88)));
        }
        fq(f, sb, u.m - 0.016, u.m + 0.016, u.top + 0.03, u.top + 0.08, u.v1 + 0.015 + 0.003, cc.wc(rgb('#5b3b2a')));
        f.rbox(f.b.m, u.m - 0.004, u.v1 + 0.015, u.m + 0.004, u.v1 + 0.085, u.top + 0.095, 0.008, rgb('#6a4a35'));
      });
      fq(f, sb, u.a + 0.014, u.a + 0.02, u.y, u.top, u.v1 + 0.003, cc.wc(rgb('#f1ead9')));
      fq(f, sb, u.b - 0.02, u.b - 0.014, u.y, u.top, u.v1 + 0.003, cc.wc(rgb('#f1ead9')));
      f.rbox(sb, u.m - 0.007, u.v0 - 0.012, u.m + 0.007, u.v1 + 0.012, u.top + rh - 0.003, 0.01, cc.wc(rgb('#efe6d0')));
    },
    extra: (cc, u) => {
      f.rbox(sb, u.m - 0.07, u.v1 + 0.026, u.m + 0.07, u.v1 + 0.06, Y0, 0.012, cc.wc(rgb('#8b7452')));
    },
  });
}

// Kyoto nagaya row (long wooden tenement): dark lattice (koshi) fronts, plastered upper storey with slatted mushiko
// windows, a tiled pent eave between the floors, one low continuous tiled roof stepping from house to house.
function buildNagaya(lot: Lot): void {
  const c = mk(lot, 4);
  const { f } = c;
  const sb = f.b.s;
  const wood = c.wc(rgb('#8a6244'));
  const plaster = c.wc(rgb('#dccfb2'));
  const tile = c.wc(rgb('#55463f'));
  row(c, {
    ground: rgb('#a8a08e'), unitW: 0.26, v0f: -0.8, v1f: 0.24, inset: 0.025,
    floors: () => 2,
    palette: [rgb('#dccfb2')],
    trim: rgb('#6a4a35'), base: 0.016, baseCol: rgb('#8f8678'), fh: 0.085,
    body: (cc, u) => {
      const h1 = u.fh * 1.05, h2 = u.fh * 0.8;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y, h1, wood, { top: plaster });
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y + h1, h2, plaster, { top: shade(plaster, 0.7) });
      fq(f, sb, u.a + 0.004, u.b - 0.004, u.y + 0.008, u.y + h1 - 0.008, u.v1 + 0.003, cc.wc(rgb('#cdbb94')));
      const ns = Math.max(5, Math.round((u.w - 0.03) / 0.017));
      for (let k = 0; k < ns; k++) {
        const x = u.a + 0.012 + (k + 0.5) * ((u.w - 0.024) / ns);
        fq(f, sb, x - 0.0035, x + 0.0035, u.y + 0.008, u.y + h1 - 0.008, u.v1 + 0.006, wood);
      }
      if (cc.lit > 0) fq(f, f.b.e, u.a + 0.02, u.b - 0.02, u.y + 0.022, u.y + h1 - 0.016, u.v1 + 0.0045, rgb('#e8c58a'), 0.5 + 0.3 * u.r);
      fq(f, sb, u.a + 0.008, u.b - 0.008, u.y + h1 + 0.014, u.y + h1 + h2 - 0.022, u.v1 + 0.003, cc.wc(rgb('#d4c5a2')));
      const wx = u.m, ww = Math.min(0.1, u.w * 0.42);
      pane(cc, wx - ww / 2, wx + ww / 2, u.y + h1 + 0.022, u.y + h1 + 0.062, u.v1 + 0.0015, u.i, rgb('#52473c'));
      for (let k = 0; k < 4; k++) fq(f, sb, wx - ww / 2 + (k + 0.5) * (ww / 4) - 0.0015, wx - ww / 2 + (k + 0.5) * (ww / 4) + 0.0015, u.y + h1 + 0.02, u.y + h1 + 0.064, u.v1 + 0.0075, wood);
      // door with a blue-grey noren curtain
      const dc = u.doorU;
      f.rbox(sb, dc - 0.016, u.v1 + 0.004, dc + 0.016, u.v1 + 0.01, u.y, 0.062, cc.wc(rgb('#5a3f2c')));
      fq(f, sb, dc - 0.014, dc + 0.014, u.y + 0.034, u.y + 0.062, u.v1 + 0.0125, cc.wc(rgb(u.i % 2 ? '#3d5a8c' : '#a64a3c')));
      pent(f, u.a, u.b, u.v1, u.y + h1 + 0.004, u.v1 + 0.05, 0.02, tile);
      f.rbox(sb, u.a, u.v1 + 0.044, u.b, u.v1 + 0.05, u.y + h1 - 0.018, 0.012, wood);
    },
    roof: (cc, u) => {
      const top = u.y + u.fh * 1.85 + 0.004 + u.r * 0.016;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, u.y + u.fh * 1.85, top - (u.y + u.fh * 1.85), u.col);
      gableU(f, u.a, u.b, u.v0, u.v1, top, 0.062, tile, 0.016, cc.wc(rgb('#cbbfa2')));
      f.rbox(sb, u.a + 0.003, (u.v0 + u.v1) / 2 - 0.008, u.b - 0.003, (u.v0 + u.v1) / 2 + 0.008, top + 0.06, 0.008, cc.wc(rgb('#9a8f80')));
      f.rbox(sb, u.a + u.w * 0.62, u.v0 + 0.05, u.a + u.w * 0.62 + 0.04, u.v0 + 0.09, top + 0.04, 0.07, cc.wc(rgb('#9a5a46')), { top: cc.wc(rgb('#4c3c30')) });
      detail(f, () => {
        for (const sgn of [-1, 1]) f.box(sb, sgn > 0 ? u.b - 0.012 : u.a + 0.012, top + 0.082, u.m * 0 + (u.v0 + u.v1) / 2, 0.016, 0.014, 0.05, tile);
      });
    },
  });
}

// Lyon traboule house: five storeys of ochre and rose plaster with louvred shutters, a through-passage arch to the
// courtyard stair, a shallow terracotta roof with corbelled eaves and a round stair turret at the back corner.
function buildLyon(lot: Lot): void {
  const c = mk(lot, 5);
  const { f } = c;
  const sb = f.b.s;
  const tile = c.wc(rgb('#b24a30'));
  row(c, {
    ground: rgb('#b9ab92'), unitW: 0.36, weights: [1, 0.86, 1.1], v0f: -0.8, v1f: 0.28,
    floors: (_i, _n, r) => 4 + (r > 0.5 ? 1 : 0),
    palette: [rgb('#dcab62'), rgb('#e0b498'), rgb('#cf8f66'), rgb('#e3c58a')],
    trim: rgb('#efe3c8'), base: 0.026, baseCol: rgb('#b6a58a'), fh: 0.092, bands: rgb('#efe3c8'),
    win: { h: 0.054, w: 0.42, bays: (u) => (u.w > 0.3 ? 2 : 1), lintel: rgb('#efe3c8') },
    door: { w: 0.05, h: 0.074, col: rgb('#4f6a52'), frame: rgb('#efe3c8'), steps: 1, pos: (u) => (u.i % 2 ? 0.74 : 0.26) },
    extra: (cc, u) => {
      const bays = u.w > 0.3 ? 2 : 1;
      for (let k = 1; k < u.fl; k++) shutters(cc, u, k, bays, 0.42, 0.054, cc.wc(rgb(u.i % 2 ? '#4f6a52' : '#7a5a44')));
      if (u.i === 1 || u.n === 1) {
        const px = u.a + u.w * (u.doorU > u.m ? 0.28 : 0.72);
        f.rbox(sb, px - 0.034, u.v1, px + 0.034, u.v1 + 0.006, u.y, 0.088, cc.wc(rgb('#efe3c8')));
        archAt(cc, px, u.v1 + 0.006, 0.026, u.y, u.y + 0.082, cc.wc(rgb('#3d3a36')));
      }
      // corbelled eave course (genoise) and low terracotta roof
      f.rbox(sb, u.a + 0.002, u.v1 - 0.004, u.b - 0.002, u.v1 + 0.016, u.top - 0.016, 0.012, cc.wc(rgb('#efe3c8')));
      const rh = 0.09;
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, tile, 0.03);
      f.rbox(sb, u.a + 0.002, (u.v0 + u.v1) / 2 - 0.009, u.b - 0.002, (u.v0 + u.v1) / 2 + 0.009, u.top + rh - 0.003, 0.012, cc.wc(rgb('#6a3022')));
      for (const q of u.w > 0.3 ? [0.27, 0.73] : [0.5]) dormer(cc, u.a + u.w * q, 0.055, u.top, u.v1 + 0.03, (u.v0 + u.v1) / 2, rh, u.col, tile, cc.seed + u.i * 4 + Math.round(q * 10));
      if (u.i === u.n - 1) {
        turret(f, u.b - 0.075, u.v0 + 0.075, u.y, 0.07, u.top - u.y + 0.03, cc.wc(rgb('#d6b078')), 0.07, tile, 12);
        fq(f, sb, u.b - 0.092, u.b - 0.082, u.y + 0.2, u.y + 0.26, u.v0 + 0.15, cc.wc(rgb('#3d3a36')));
      }
      chimneyStack(f, u.a + 0.05, u.v0 + 0.08, u.top + 0.02, 0.05, cc.wc(rgb('#c47458')), 0.034);
    },
  });
}

// Prague Baroque burgher house: pastel plaster, white pilaster strips and window hoods, an S-curved gable with
// volutes and a finial over a red hipped roof with curved dormers, rusticated portal.
function buildPrague(lot: Lot): void {
  const c = mk(lot, 6);
  const { f } = c;
  const sb = f.b.s;
  const white = c.wc(rgb('#f3ecdc'));
  row(c, {
    ground: rgb('#b3a58b'), unitW: 0.36, weights: [1.1, 0.9, 1], v0f: -0.8, v1f: 0.3,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#e8c6a0'), rgb('#c6dcc4'), rgb('#ebd88e'), rgb('#c4d2e8'), rgb('#e8b8b0')],
    trim: rgb('#f3ecdc'), base: 0.03, baseCol: rgb('#b9ab92'), fh: 0.097,
    win: { h: 0.054, w: 0.46, bays: (u) => (u.w > 0.33 ? 3 : 2), ground: true, sill: rgb('#f3ecdc') },
    door: { w: 0.05, h: 0.078, col: rgb('#5c3d2c'), frame: rgb('#f3ecdc'), steps: 1, pos: () => 0.5 },
    roof: (cc, u) => {
      const bays = u.w > 0.33 ? 3 : 2;
      const bw = u.w / bays;
      // triangular window hoods on the first floor and pilaster strips
      for (let q = 0; q < bays; q++) {
        const cu = u.a + (q + 0.5) * bw;
        const yy = u.y + u.fh + 0.025 + 0.054;
        f.tri(sb, [cu - bw * 0.3, yy + 0.004, u.v1 + 0.006], [cu + bw * 0.3, yy + 0.004, u.v1 + 0.006], [cu, yy + 0.026, u.v1 + 0.006], white);
      }
      for (const px of [u.a + 0.008, u.b - 0.008]) fq(f, sb, px - 0.007, px + 0.007, u.y, u.top, u.v1 + 0.003, white);
      // curved attic gable: raised wall, S-scrolls stepping in, pediment and ball finial
      const aw = u.w * 0.62, ah = 0.06;
      f.rbox(sb, u.m - aw / 2, u.v1 - 0.02, u.m + aw / 2, u.v1, u.top, ah, u.col, { top: white });
      for (const sgn of [-1, 1]) {
        f.rbox(sb, u.m + sgn * (aw / 2 + 0.014) - 0.016, u.v1 - 0.02, u.m + sgn * (aw / 2 + 0.014) + 0.016, u.v1, u.top, ah * 0.42, u.col, { top: white });
        f.cyl(sb, u.m + sgn * (aw / 2 + 0.006), u.top + ah * 0.42, u.v1 - 0.01, 0.014, ah * 0.35, white, 8, 0.008);
      }
      f.tri(sb, [u.m - aw / 2 - 0.004, u.top + ah, u.v1 - 0.008], [u.m + aw / 2 + 0.004, u.top + ah, u.v1 - 0.008], [u.m, u.top + ah + 0.046, u.v1 - 0.008], white);
      f.dome(sb, u.m, u.top + ah + 0.046, u.v1 - 0.01, 0.013, white, 8, 3);
      archAt(cc, u.m, u.v1, aw * 0.2, u.top + 0.012, u.top + ah - 0.008, cc.wc(rgb('#7a5a4a')));
      f.hip(sb, u.m, u.top, (u.v0 + u.v1 - 0.02) / 2, u.w + 0.02, u.v1 - 0.02 - u.v0, 0.085, cc.wc(rgb('#b5553f')));
      chimneyStack(f, u.a + 0.05, u.v0 + 0.08, u.top + 0.03, 0.05, cc.wc(rgb('#b86852')), 0.032);
    },
  });
}

// Tallinn merchant row: steep red-tile eaves over whitewashed and pastel stone houses with loft hoist dormers, closed
// at one end by a round town-wall tower with a pointed cap (cf. Viru Street and the Hellemann tower).
function buildTallinn(lot: Lot): void {
  const c = mk(lot, 7);
  const { f } = c;
  const sb = f.b.s;
  const stone = c.wc(rgb('#b4ae9f'));
  const towerR = Math.min(0.1, c.hu * 0.22);
  const left = c.rr(5) > 0.5;
  const tx = left ? -c.hu + 0.03 + towerR : c.hu - 0.03 - towerR;
  const ty = c.hv * 0.14;
  turret(f, tx, ty, Y0, towerR, 0.34, stone, 0.2, c.wc(rgb('#a8483a')), 14);
  detail(f, () => {
    for (let k = 0; k < 3; k++) f.rbox(sb, tx - 0.007, ty + towerR - 0.004, tx + 0.007, ty + towerR + 0.003, Y0 + 0.08 + k * 0.08, 0.034, c.wc(rgb('#45423d')));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      f.box(sb, tx + Math.cos(a) * (towerR + 0.006), Y0 + 0.335, ty + Math.sin(a) * (towerR + 0.006), 0.016, 0.014, 0.016, stone);
    }
  });
  row(c, {
    ground: rgb('#b0a690'), unitW: 0.3, weights: [1, 1.2, 0.85], v0f: -0.8, v1f: 0.22,
    padL: left ? towerR * 2 + 0.06 : 0.03, padR: left ? 0.03 : towerR * 2 + 0.06,
    floors: (_i, _n, r) => (r > 0.5 ? 3 : 2),
    palette: [rgb('#e9e0c8'), rgb('#d9b27a'), rgb('#dba7a0'), rgb('#c8d2b0')],
    trim: rgb('#f2ecdc'), base: 0.022, baseCol: rgb('#9a937f'), fh: 0.1,
    win: { h: 0.05, w: 0.46, bays: (u) => (u.w > 0.28 ? 2 : 1), sill: rgb('#f2ecdc') },
    door: { w: 0.048, h: 0.074, col: rgb('#5d4130'), frame: rgb('#f2ecdc'), steps: 1 },
    roof: (cc, u) => {
      const rh = 0.14;
      const red = cc.wc(rgb('#b4503c'));
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, red, 0.03, u.col);
      dormer(cc, u.m, 0.07, u.top, u.v1 + 0.03, (u.v0 + u.v1) / 2, rh, u.col, red, cc.seed + u.i);
      detail(f, () => {
        const vd = u.v1 + 0.03 + ((u.v0 + u.v1) / 2 - u.v1 - 0.03) * 0.42;
        f.rbox(f.b.m, u.m - 0.004, vd, u.m + 0.004, vd + 0.06, u.top + rh * 0.42 + 0.1, 0.008, rgb('#6a4a35'));
        chimneyStack(f, u.a + 0.06, u.v0 + 0.1, u.top + 0.04, 0.09, cc.wc(rgb('#b6a58f')), 0.04);
      });
    },
  });
}


// Valletta gallarija row: honey limestone fronts with enclosed timber balconies in green, blue, red and ochre on
// stone corbels, small pitched caps, flat parapeted roofs.
function buildValletta(lot: Lot): void {
  const c = mk(lot, 8);
  const { f } = c;
  const sb = f.b.s;
  const paints = [rgb('#1f9a5a'), rgb('#2a63c4'), rgb('#c0392b'), rgb('#e0a020')];
  row(c, {
    ground: rgb('#bba98a'), unitW: 0.36, weights: [1, 1.15, 0.9], v0f: -0.8, v1f: 0.26,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#dcc08a'), rgb('#d4b57c'), rgb('#e0c996')],
    trim: rgb('#ece0c0'), base: 0.03, baseCol: rgb('#b49e76'), fh: 0.098, bands: rgb('#ece0c0'),
    win: { h: 0.05, w: 0.4, bays: () => 2, lintel: rgb('#ece0c0'), upper: true },
    door: { w: 0.05, h: 0.08, col: rgb('#425469'), frame: rgb('#ece0c0'), steps: 2 },
    roof: (cc, u) => {
      const gw = Math.min(0.21, u.w * 0.62);
      const gy = u.y + u.fh * (u.fl > 3 ? 2 : 1) + 0.006;
      const paint = cc.wc(paints[(u.i + Math.floor(cc.rr(4) * 4)) % 4]);
      f.rbox(sb, u.m - gw / 2, u.v1 + 0.008, u.m + gw / 2, u.v1 + 0.09, gy, u.fh * 0.86, paint, { top: shade(paint, 0.8) });
      windowRows(f, u.m - gw / 2, u.v1 + 0.008, u.m + gw / 2, u.v1 + 0.09, 0, [gy + 0.02], cc.seed + u.i * 3, { bays: 2, wFrac: 0.7, winH: 0.045, lit: cc.lit, mullion: rgb('#f4f0e4') });
      f.prismU(sb, u.m - gw / 2 - 0.006, u.m + gw / 2 + 0.006, u.v1 + 0.006, u.v1 + 0.096, gy + u.fh * 0.86, 0.026, shade(paint, 1.1));
      detail(f, () => {
        for (const sx of [-0.4, 0, 0.4]) f.rbox(sb, u.m + sx * gw - 0.007, u.v1 + 0.008, u.m + sx * gw + 0.007, u.v1 + 0.07, gy - 0.026, 0.026, cc.wc(rgb('#b79c68')));
      });
      f.rbox(sb, u.a, u.v1 - 0.014, u.b, u.v1 + 0.004, u.top, 0.03, u.col, { top: cc.wc(rgb('#f0e6c8')) });
      // dark waterproofed roof with a painted stair-head and a water tank, so the roof does not read as a bare slab
      deck(f, u.a, u.v0, u.b, u.v1 - 0.014, u.top + 0.003, cc.wc(rgb('#5a524c')));
      f.rbox(sb, u.b - 0.11, u.v0 + 0.05, u.b - 0.03, u.v0 + 0.15, u.top + 0.003, 0.06, paint, { top: shade(paint, 0.8) });
      detail(f, () => f.cyl(sb, u.a + 0.05, u.top + 0.003, u.v0 + 0.1, 0.022, 0.05, cc.wc(rgb('#2a63c4')), 8, 0.02, cc.wc(rgb('#8fb4dc'))));
    },
  });
}

// Rothenburg ob der Tauber half-timber row: cream plaster in a dark oak frame with diagonal braces, steep red-tile
// eaves with two dormers per house, shutters and flower boxes.
function buildRothenburg(lot: Lot): void {
  const c = mk(lot, 9);
  const { f } = c;
  const sb = f.b.s;
  const oak = c.wc(rgb('#75563f'));
  row(c, {
    ground: rgb('#b0a48c'), unitW: 0.34, weights: [1, 1.1, 0.9], v0f: -0.8, v1f: 0.26,
    floors: (_i, _n, r) => (r > 0.4 ? 3 : 2),
    palette: [rgb('#eee3c8'), rgb('#e9d6ae'), rgb('#e4dcc8'), rgb('#f0dcc0')],
    trim: rgb('#75563f'), base: 0.03, baseCol: rgb('#a39a88'), fh: 0.1,
    win: { h: 0.05, w: 0.4, bays: () => 2, sill: rgb('#75563f') },
    door: { w: 0.05, h: 0.076, col: rgb('#5a3b2a'), frame: rgb('#75563f'), steps: 2 },
    roof: (cc, u) => {
      for (let k = 1; k < u.fl; k++) {
        const yk = u.y + k * u.fh;
        fq(f, sb, u.a, u.b, yk - 0.006, yk + 0.008, u.v1 + 0.0075, oak);
        for (const p of [u.a + 0.01, u.m, u.b - 0.01]) fq(f, sb, p - 0.0055, p + 0.0055, yk + 0.008, yk + u.fh - 0.006, u.v1 + 0.0075, oak);
        const bay = (u.w - 0.02) / 2;
        for (const s of [0, 1]) {
          const x0 = u.a + 0.01 + s * bay;
          f.quad(sb, [x0 + 0.008, yk + u.fh - 0.008, u.v1 + 0.0085], [x0 + 0.014, yk + u.fh - 0.008, u.v1 + 0.0085], [x0 + 0.018, yk + u.fh - 0.03, u.v1 + 0.0085], [x0 + 0.012, yk + u.fh - 0.03, u.v1 + 0.0085], oak);
        }
      }
      shutters(cc, u, 0, 2, 0.4, 0.05, cc.wc(rgb('#a8483a')));
      const red = cc.wc(rgb('#b0553d'));
      const rh = 0.15;
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, red, 0.03, u.col);
      for (const s of [0.28, 0.72]) dormer(cc, u.a + u.w * s, 0.06, u.top, u.v1 + 0.03, (u.v0 + u.v1) / 2, rh, u.col, red, cc.seed + u.i * 2 + Math.round(s * 10));
      for (const sx of [0.25, 0.75]) flowerBox(cc, u.a + u.w * sx, u.v1 + 0.012, u.y + u.fh + 0.022, 0.05, rgb('#d8506a'));
      chimneyStack(f, u.b - 0.05, u.v0 + 0.1, u.top + 0.02, 0.1, cc.wc(rgb('#a8584a')), 0.04);
    },
  });
}

// Edinburgh Royal Mile land: six-storey rubble-stone tenements, crow-stepped fire-gables standing up above the
// slate roofs, wallhead chimney stacks, a corbelled stair turret and a narrow close arch.
function buildRoyalMile(lot: Lot): void {
  const c = mk(lot, 10);
  const { f } = c;
  const sb = f.b.s;
  const slate = c.wc(rgb('#7b8692'));
  row(c, {
    ground: rgb('#a7a296'), unitW: 0.4, weights: [1, 0.85, 1.15], v0f: -0.8, v1f: 0.22,
    floors: (_i, _n, r) => 5 + (r > 0.55 ? 1 : 0),
    palette: [rgb('#9d988c'), rgb('#aba596'), rgb('#928d82'), rgb('#a39c8c')],
    trim: rgb('#d3cdbd'), base: 0.025, baseCol: rgb('#85807a'), fh: 0.082,
    win: { h: 0.044, w: 0.4, bays: (u) => (u.w > 0.34 ? 3 : 2), lintel: rgb('#c9c3b2') },
    door: { w: 0.044, h: 0.066, col: rgb('#45403b'), frame: rgb('#d3cdbd'), steps: 1, pos: (u) => (u.i % 2 ? 0.8 : 0.2) },
    roof: (cc, u) => {
      const rh = 0.09;
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, slate, 0.012, u.col);
      const span = u.v1 - u.v0;
      const nsteps = 5;
      for (const [wx, draw] of [[u.b - 0.016, true], [u.a + 0.004, u.i === 0]] as Array<[number, boolean]>) {
        if (!draw) continue;
        for (let k = 0; k < nsteps; k++) {
          const hh = 0.02 + rh * 0.9 * (1 - k / nsteps) + 0.02;
          f.rbox(sb, wx, u.v0 + (span * k) / nsteps, wx + 0.012, u.v0 + (span * (k + 1)) / nsteps, u.top, hh, u.col, { top: cc.wc(rgb('#d3cdbd')) });
        }
      }
      chimneyStack(f, u.m, u.v0 + 0.06, u.top + 0.02, 0.07, cc.wc(rgb('#8d887c')), 0.04);
      if (u.i === 1 || u.n === 1) {
        const px = u.a + u.w * 0.5;
        f.rbox(sb, px - 0.03, u.v1, px + 0.03, u.v1 + 0.006, u.y, 0.08, cc.wc(rgb('#d3cdbd')));
        archAt(cc, px, u.v1 + 0.006, 0.022, u.y, u.y + 0.074, cc.wc(rgb('#3d3a36')));
      }
      detail(f, () => {
        if (!cc.boarded) shrub(f, u.a + 0.03, u.v1 + 0.06, 0.014, LEAF_DARK, 0.024, Y0);
      });
      if (u.i === u.n - 1) {
        const tr = 0.04;
        const ty = u.top - 0.12;
        f.cyl(sb, u.b - tr - 0.004, ty, u.v1 + tr - 0.012, tr, 0.12 + 0.02, u.col, 8, tr, shade(u.col, 0.9));
        f.cyl(sb, u.b - tr - 0.004, ty + 0.14, u.v1 + tr - 0.012, tr + 0.008, 0.07, slate, 8, 0);
      }
    },
  });
}

// Bern arcaded sandstone houses (the Lauben): an open round-arched walkway under each house, red-and-white
// shuttered upper floors and wide, deep-eaved roofs with broad dormers.
function buildBern(lot: Lot): void {
  const c = mk(lot, 11);
  const { f } = c;
  const sb = f.b.s;
  const stone = c.wc(rgb('#bdb99c'));
  row(c, {
    ground: rgb('#a9a48f'), unitW: 0.38, weights: [1, 1.15, 0.9], v0f: -0.8, v1f: 0.2,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#c4bf9f'), rgb('#cdc3a2'), rgb('#bfc2a6'), rgb('#d2c8a8')],
    trim: rgb('#e6e0c8'), base: 0.016, baseCol: rgb('#8f8b79'), fh: 0.098,
    win: { h: 0.052, w: 0.42, bays: (u) => (u.w > 0.33 ? 3 : 2), lintel: rgb('#e6e0c8'), ground: false },
    roof: (cc, u) => {
      const nA = u.w > 0.33 ? 3 : 2;
      const bw = u.w / nA;
      const vf = u.v1 + 0.036;
      f.rbox(sb, u.a, u.v1, u.b, vf, u.y + 0.07, u.fh * 0.4, stone, { top: shade(stone, 1.05) });
      for (let q = 0; q <= nA; q++) {
        const px = u.a + q * bw;
        const x0 = Math.max(u.a, px - 0.012), x1 = Math.min(u.b, px + 0.012);
        f.rbox(sb, x0, u.v1 + 0.004, x1, vf, u.y, 0.07, cc.wc(rgb('#d9d3b8')), { top: stone });
      }
      for (let q = 0; q < nA; q++) {
        const cu = u.a + (q + 0.5) * bw;
        archAt(cc, cu, vf + 0.004, bw * 0.34, u.y + 0.004, u.y + 0.066, cc.wc(rgb('#4c3c30')));
      }
      shutters(cc, u, 1, nA, 0.42, 0.052, cc.wc(rgb('#c04a3c')), u.v1);
      shutters(cc, u, 2, nA, 0.42, 0.052, cc.wc(rgb('#f2eee4')), u.v1);
      const roof = cc.wc(rgb('#a65a42'));
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, 0.1, roof, 0.05, u.col);
      f.rbox(sb, u.m - 0.06, (u.v0 + u.v1) / 2 + 0.04, u.m + 0.06, (u.v0 + u.v1) / 2 + 0.09, u.top + 0.04, 0.06, u.col);
      windowRows(f, u.m - 0.06, (u.v0 + u.v1) / 2 + 0.04, u.m + 0.06, (u.v0 + u.v1) / 2 + 0.09, 0, [u.top + 0.05], cc.seed + u.i, { bays: 2, wFrac: 0.5, winH: 0.04, lit: cc.lit });
      f.prismU(sb, u.m - 0.07, u.m + 0.07, (u.v0 + u.v1) / 2 + 0.03, (u.v0 + u.v1) / 2 + 0.1, u.top + 0.1, 0.03, roof);
      chimneyStack(f, u.a + 0.05, u.v0 + 0.08, u.top + 0.04, 0.05, cc.wc(rgb('#a86852')), 0.034);
    },
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AGE II                                                                                       */
/* ------------------------------------------------------------------------------------------ */

// Philadelphia "trinity" rowhouses: tiny three-storey brick fronts one room wide, white marble steps, black shutters,
// a bracketed wood cornice and a stair bulkhead standing up on the flat roof.
function buildTrinity(lot: Lot): void {
  const c = mk(lot, 12);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#a5a095'), unitW: 0.22, weights: [1, 1.2, 0.9], v0f: -0.8, v1f: 0.3, inset: 0.025,
    floors: () => 3,
    palette: [rgb('#a8503f'), rgb('#b8654a'), rgb('#9e4a3c'), rgb('#b55a42')],
    trim: rgb('#efece4'), base: 0.034, baseCol: rgb('#e7e3da'), fh: 0.094, bands: rgb('#e7e3da'),
    win: { h: 0.05, w: 0.5, bays: () => 1, lintel: rgb('#efece4'), sill: rgb('#efece4') },
    door: { w: 0.042, h: 0.068, col: rgb('#395a46'), frame: rgb('#efece4'), steps: 3, stepCol: rgb('#f2efe8'), pos: (u) => (u.i % 2 ? 0.74 : 0.26) },
    roof: (cc, u) => {
      shutters(cc, u, 1, 1, 0.5, 0.05, cc.wc(rgb('#445261')));
      shutters(cc, u, 2, 1, 0.5, 0.05, cc.wc(rgb('#445261')));
      f.rbox(sb, u.a - 0.002, u.v1 - 0.014, u.b + 0.002, u.v1 + 0.016, u.top, 0.022, cc.wc(rgb('#efece4')), { top: cc.wc(rgb('#d9d4c6')) });
      // steep slate roof with a dormer and a ridge chimney (the flat grey lid read as a bare orange slab)
      const rh = 0.12;
      const slate = cc.wc(rgb(u.i % 2 ? '#45515e' : '#5a3d38'));
      const ridgeV = (u.v0 + u.v1 - 0.014) / 2;
      gableU(f, u.a, u.b, u.v0, u.v1 - 0.014, u.top, rh, slate, 0.012, u.col);
      dormer(cc, u.m, 0.07, u.top, u.v1 - 0.002, ridgeV, rh, u.col, slate, cc.seed + u.i);
      f.rbox(sb, u.b - 0.07, ridgeV - 0.03, u.b - 0.012, ridgeV + 0.03, u.top + 0.05, 0.12, cc.wc(rgb('#8a4a3a')), { top: cc.wc(rgb('#4c3c30')) });
      f.rbox(sb, u.m - 0.006, ridgeV - 0.5 * (u.v1 - u.v0) + 0.02, u.m + 0.006, ridgeV + 0.5 * (u.v1 - u.v0) - 0.02, u.top + rh - 0.003, 0.01, cc.wc(rgb('#d9d4c6')));
      detail(f, () => {
        for (let k = 0; k < 3; k++) f.rbox(sb, u.a + 0.02 + k * 0.06, u.v1 + 0.012, u.a + 0.034 + k * 0.06, u.v1 + 0.02, u.top - 0.004, 0.01, cc.wc(rgb('#efece4')));
      });
    },
  });
}

// Baltimore marble-stoop rowhouses: red brick under a slate mansard with dormers, broad white marble steps with
// iron rails and, on the ground floor, a painted window screen.
function buildBaltimore(lot: Lot): void {
  const c = mk(lot, 13);
  const { f } = c;
  const sb = f.b.s;
  const iron = c.wc(rgb('#5a626c'));
  row(c, {
    ground: rgb('#a8a49a'), unitW: 0.3, weights: [1, 1.1, 0.9], v0f: -0.8, v1f: 0.24,
    floors: () => 3,
    palette: [rgb('#a2493a'), rgb('#b05a44'), rgb('#9a4436'), rgb('#ad5240')],
    trim: rgb('#f0ece2'), base: 0.04, baseCol: rgb('#d7d3c6'), fh: 0.098,
    win: { h: 0.052, w: 0.42, bays: () => 2, lintel: rgb('#f0ece2'), sill: rgb('#f0ece2') },
    door: { w: 0.048, h: 0.07, col: rgb('#425870'), frame: rgb('#f0ece2'), steps: 4, stepCol: rgb('#f4f1ea'), pos: (u) => (u.i % 2 ? 0.76 : 0.24) },
    roof: (cc, u) => {
      f.rbox(sb, u.a - 0.002, u.v1 - 0.01, u.b + 0.002, u.v1 + 0.02, u.top, 0.016, cc.wc(rgb('#f0ece2')));
      mansardU(cc, u.a + 0.002, u.v0, u.b - 0.002, u.v1, u.top + 0.016, 0.08, cc.wc(rgb('#6f7b8a')), u.i);
      detail(f, () => {
        const sx = u.doorU;
        for (const sg of [-1, 1]) f.rbox(f.b.m, sx + sg * 0.042 - 0.002, u.v1 + 0.02, sx + sg * 0.042 + 0.002, u.v1 + 0.1, Y0 + 0.04, 0.026, iron);
        const wx = u.doorU > u.m ? u.a + u.w * 0.28 : u.a + u.w * 0.72;
        fq(f, sb, wx - 0.025, wx + 0.025, u.y + 0.02, u.y + 0.07, u.v1 + 0.009, cc.wc(rgb('#e8e2c8')));
        fq(f, sb, wx - 0.016, wx + 0.016, u.y + 0.03, u.y + 0.052, u.v1 + 0.011, cc.wc(u.i % 2 ? rgb('#4c8a52') : rgb('#6aa0c8')));
      });
    },
  });
}

/** Mansard roof (front and sides slopes) with a pair of dormers. */
function mansardU(c: C, a: number, v0: number, b: number, v1: number, y: number, h: number, col: RGB, i: number): void {
  const f = c.f, s = f.b.s;
  const ins = 0.03;
  f.quad(s, [a, y, v1], [b, y, v1], [b - ins, y + h, v1 - ins], [a + ins, y + h, v1 - ins], col);
  f.quad(s, [b, y, v0], [a, y, v0], [a + ins, y + h, v0 + ins], [b - ins, y + h, v0 + ins], shade(col, 0.88));
  f.quad(s, [b, y, v1], [b, y, v0], [b - ins, y + h, v0 + ins], [b - ins, y + h, v1 - ins], shade(col, 0.94));
  f.quad(s, [a, y, v0], [a, y, v1], [a + ins, y + h, v1 - ins], [a + ins, y + h, v0 + ins], shade(col, 0.88));
  f.flat(s, a + ins, v0 + ins, b - ins, v1 - ins, y + h, mix(shade(col, 0.8), rgb('#a8a296'), 0.3));
  const m = (a + b) / 2;
  const dw = Math.min(0.06, (b - a) * 0.3);
  const vd = v1 - ins * 0.5;
  f.rbox(s, m - dw / 2, vd - 0.03, m + dw / 2, vd + 0.002, y + h * 0.12, h * 0.6, shade(col, 1.05));
  windowRows(f, m - dw / 2, vd - 0.03, m + dw / 2, vd + 0.002, 0, [y + h * 0.2], c.seed + i, { bays: 1, wFrac: 0.6, winH: h * 0.4, lit: c.lit });
  f.prismU(s, m - dw / 2 - 0.004, m + dw / 2 + 0.004, vd - 0.032, vd + 0.004, y + h * 0.72, 0.02, shade(col, 1.15));
}

// Cape Town Bo-Kaap: flat-roofed Cape Georgian houses in saturated pink, teal, yellow, green and violet, each with
// a raised stoep with low side walls and steps, shuttered sashes and a shaped parapet.
function buildBoKaap(lot: Lot): void {
  const c = mk(lot, 14);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#bdb4a0'), unitW: 0.3, weights: [1, 0.9, 1.15], v0f: -0.78, v1f: 0.22,
    floors: (_i, _n, r) => (r > 0.6 ? 3 : 2),
    palette: [rgb('#e5688c'), rgb('#4bb0c4'), rgb('#f0c244'), rgb('#78bc58'), rgb('#a678c8'), rgb('#f08a4a')],
    trim: rgb('#f8f4ea'), base: 0.034, baseCol: rgb('#e6dfcf'), fh: 0.1,
    win: { h: 0.056, w: 0.44, bays: () => 2, sill: rgb('#f8f4ea'), lintel: rgb('#f8f4ea') },
    door: { w: 0.044, h: 0.07, col: rgb('#f8f4ea'), frame: rgb('#f8f4ea'), steps: 2, stepCol: rgb('#e6dfcf'), pos: (u) => (u.i % 2 ? 0.7 : 0.3) },
    roof: (cc, u) => {
      shutters(cc, u, 1, 2, 0.44, 0.056, cc.wc(shade(u.col, 0.7)));
      const sw = 0.022;
      for (const sx of [u.a + 0.012, u.b - 0.012 - sw]) f.rbox(sb, sx, u.v1 + 0.022, sx + sw, u.v1 + 0.1, Y0, 0.038, cc.wc(rgb('#e6dfcf')), { top: cc.wc(rgb('#f4efe2')) });
      f.rbox(sb, u.a, u.v1 - 0.012, u.b, u.v1 + 0.004, u.top, 0.028, u.col, { top: cc.wc(rgb('#f8f4ea')) });
      f.tri(sb, [u.m - 0.05, u.top + 0.028, u.v1 + 0.0035], [u.m + 0.05, u.top + 0.028, u.v1 + 0.0035], [u.m, u.top + 0.07, u.v1 + 0.0035], u.col);
      f.flat(sb, u.a, u.v0, u.b, u.v1 - 0.012, u.top + 0.003, cc.wc(rgb('#8f8a82')));
      f.rbox(sb, u.a + 0.02, u.v0 + 0.02, u.a + 0.05, u.v0 + 0.05, u.top + 0.003, 0.04, cc.wc(rgb('#b5524a')));
      detail(f, () => {
        if (!cc.boarded) flowerPatch(f, u.doorU > u.m ? u.a + 0.04 : u.b - 0.04, u.v1 + 0.06, 0.022, rgb('#e8708a'), LEAF, Y0);
      });
    },
  });
}

// Melbourne iron-lace terrace: cream-and-red polychrome brick, a bullnose verandah of cast-iron lace on every house,
// parapets with a central pediment and urns, projecting party walls and a tiled front path behind an iron fence.
function buildMelbourne(lot: Lot): void {
  const c = mk(lot, 15);
  const { f } = c;
  const sb = f.b.s;
  const iron = c.wc(rgb('#464e59'));
  row(c, {
    ground: rgb('#b3ab98'), unitW: 0.34, weights: [1, 1, 1], v0f: -0.8, v1f: 0.16, inset: 0.035,
    floors: (_i, _n, r) => (r > 0.7 ? 3 : 2),
    palette: [rgb('#c2704f'), rgb('#e0cfa6'), rgb('#b8644a'), rgb('#dccaa0')],
    trim: rgb('#f0e6c8'), base: 0.03, baseCol: rgb('#a89c86'), fh: 0.104, bands: rgb('#f0e6c8'),
    win: { h: 0.06, w: 0.42, bays: () => 2, lintel: rgb('#f0e6c8') },
    door: { w: 0.046, h: 0.08, col: rgb('#5e7a56'), frame: rgb('#f0e6c8'), steps: 0, pos: () => 0.5 },
    roof: (cc, u) => {
      // verandah: lace posts, frieze and a bullnose roof
      const vv = u.v1 + 0.075, vy = u.y + 0.082;
      f.quad(sb, [u.a - 0.008, vy + 0.014, u.v1 + 0.004], [u.a - 0.008, vy - 0.012, vv + 0.012], [u.b + 0.008, vy - 0.012, vv + 0.012], [u.b + 0.008, vy + 0.014, u.v1 + 0.004], cc.wc(rgb('#2f9f78')));
      detail(f, () => {
        for (const x of [u.a + 0.004, u.m, u.b - 0.004]) f.box(f.b.m, x, u.y, vv, 0.006, 0.08, 0.006, iron);
        const nn = Math.max(5, Math.round(u.w / 0.03));
        for (let k = 0; k < nn; k++) {
          const x = u.a + ((k + 0.5) * u.w) / nn;
          fq(f, f.b.m, x - 0.005, x + 0.005, vy - 0.026, vy - 0.006, vv + 0.002, iron);
        }
      });
      // parapet, pediment and urns
      f.rbox(sb, u.a + 0.001, u.v1 - 0.016, u.b - 0.001, u.v1 + 0.008, u.top, 0.034, u.col, { top: cc.wc(rgb('#f0e6c8')) });
      f.tri(sb, [u.m - 0.06, u.top + 0.034, u.v1 + 0.0085], [u.m + 0.06, u.top + 0.034, u.v1 + 0.0085], [u.m, u.top + 0.09, u.v1 + 0.0085], cc.wc(rgb('#f0e6c8')));
      for (const sx of [u.a + 0.03, u.b - 0.03]) f.cyl(sb, sx, u.top + 0.034, u.v1 - 0.004, 0.012, 0.024, cc.wc(rgb('#f0e6c8')), 8, 0.008);
      f.prismU(sb, u.a, u.b, u.v0, u.v1 - 0.016, u.top, 0.028, cc.wc(rgb('#4a5f52')), shade(u.col, 0.9));
      f.rbox(sb, u.a + 0.004, (u.v0 + u.v1) / 2 - 0.0075, u.b - 0.004, (u.v0 + u.v1) / 2 + 0.0075, u.top + 0.026, 0.006, cc.wc(rgb('#8c3a2c')));
      // projecting party wall
      f.rbox(sb, u.b - 0.006, u.v1 - 0.008, u.b + 0.002, u.v1 + 0.085, u.y, u.top - u.y + 0.04, cc.wc(rgb('#d6c7a0')));
      detail(f, () => {
        for (let k = 0; k < 4; k++) groundRect(f, u.m - 0.02 + (k % 2) * 0.02 - 0.01, u.v1 + 0.09 + k * 0.016, u.m + 0.01 + (k % 2) * 0.02, u.v1 + 0.104 + k * 0.016, cc.wc(k % 2 ? rgb('#a8483a') : rgb('#e6dcc0')), 2, Y0);
      });
    },
  });
}

// Edinburgh New Town terrace: one grey-cream ashlar "palace front" with projecting pavilions and a pedimented
// centre, a tall piano nobile, area railings over a basement, slate roof behind a balustrade.
function buildNewTown(lot: Lot): void {
  const c = mk(lot, 16);
  const { f } = c;
  const sb = f.b.s;
  const iron = c.wc(rgb('#4b525c'));
  const stoneL = rgb('#d2c9b0');
  const stoneH = c.wc(rgb('#ddd5be'));
  row(c, {
    ground: rgb('#a9a699'), unitW: 0.3, v0f: -0.8, v1f: 0.2, inset: 0.025,
    floors: () => 4,
    palette: [stoneL, rgb('#cdc4ab')],
    trim: rgb('#e8e0cc'), base: 0.05, baseCol: rgb('#a6a090'), fh: 0.092, bands: rgb('#e8e0cc'),
    win: { h: 0.06, w: 0.4, bays: () => 2, lintel: rgb('#e8e0cc') },
    door: { w: 0.044, h: 0.07, col: rgb('#394859'), frame: rgb('#e8e0cc'), steps: 3, stepCol: rgb('#c9c2ae'), pos: () => 0.5 },
    roof: (cc, u) => {
      const pav = u.i === 0 || u.i === u.n - 1 || (u.n >= 5 && u.i === Math.floor(u.n / 2)) || (u.n < 5 && u.i === Math.floor(u.n / 2));
      f.rbox(sb, u.a - 0.002, u.v1 - 0.012, u.b + 0.002, u.v1 + 0.016, u.top, 0.02, stoneH);
      f.rbox(sb, u.a, u.v1 - 0.008, u.b, u.v1 + 0.006, u.top + 0.02, 0.016, stoneH, { top: shade(stoneH, 1.04) });
      detail(f, () => {
        for (let k = 0; k < Math.max(3, Math.round(u.w / 0.04)); k++) {
          const x = u.a + 0.012 + k * ((u.w - 0.024) / Math.max(3, Math.round(u.w / 0.04) - 1));
          f.rbox(sb, x - 0.004, u.v1 - 0.004, x + 0.004, u.v1 + 0.004, u.top + 0.02, 0.014, stoneH);
        }
        f.rbox(f.b.s, u.a + 0.01, u.v1 + 0.032, u.b - 0.01, u.v1 + 0.062, Y0, 0.002, cc.wc(rgb('#444850')));
        fence(f, u.a + 0.005, u.v1 + 0.03, u.b - 0.005, u.v1 + 0.075, 0.034, iron, 0.05, Y0);
      });
      if (pav) f.tri(sb, [u.m - 0.08, u.top + 0.036, u.v1 + 0.008], [u.m + 0.08, u.top + 0.036, u.v1 + 0.008], [u.m, u.top + 0.08, u.v1 + 0.008], stoneH);
      f.prismU(sb, u.a, u.b, u.v0, u.v1 - 0.012, u.top + 0.0, 0.07, cc.wc(rgb('#76808c')));
      chimneyStack(f, u.b - 0.032, u.v0 + 0.1, u.top + 0.03, 0.08, cc.wc(rgb('#a8a090')), 0.04);
    },
  });
}

// Bath crescent segment (cf. the Royal Crescent): a curved honey-stone front of 3 floors that faces the street along
// a concave arc, a rusticated ground floor, giant half-columns on the upper floors, cornice and balustrade.
function buildCrescent(lot: Lot): void {
  const c = mk(lot, 17);
  const { f } = c;
  const sb = f.b.s;
  ground(c, rgb('#9fae7e'));
  const honey = c.wc(rgb('#e3bf7c'));
  const R = c.hu * 2.5, vc = c.hv * 0.3 + R;
  const nseg = Math.max(5, Math.round(c.hu * 12));
  const depth = 0.34 * c.hv + 0.1;
  const uMax = c.hu * 0.86;
  const pt = (r: number, k: number, um: number): Pt => {
    const a = -Math.asin(Math.min(0.95, um / r)) + (2 * Math.asin(Math.min(0.95, um / r)) * k) / nseg;
    return [r * Math.sin(a), vc - r * Math.cos(a)];
  };
  const ring = (rf: number, rb: number, um = uMax): Pt[] => {
    const fr: Pt[] = [], bk: Pt[] = [];
    for (let k = 0; k <= nseg; k++) {
      fr.push(pt(rf, k, um));
      bk.push(pt(rb, k, um));
    }
    return [...fr, ...bk.reverse()];
  };
  const bot = ring(R, R + depth);
  const y0 = Y0 + 0.026;
  const fh = 0.1;
  // solid honey-stone wall, then small sash windows set into every facet (two per bay, so night glow stays in panes)
  emitLoftBand(c, bot, y0, y0 + 3 * fh, honey);
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < nseg; i++) {
      const p0 = bot[i], p1 = bot[i + 1];
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      const tu = dx / len, tv = dz / len;
      const cu = (p0[0] + p1[0]) / 2, cv = (p0[1] + p1[1]) / 2;
      const wh = k === 0 ? 0.052 : 0.06;
      const yb = y0 + k * fh + (k === 0 ? 0.026 : 0.02);
      for (const t of [-0.26, 0.26]) {
        const on = c.lit > 0 && !c.boarded && hash01(c.seed + i * 7 + k * 3 + (t > 0 ? 1 : 0), k + 2, 3380) < Math.min(0.85, c.lit * 0.85 + 0.15);
        const pcx = cu + tu * len * t, pcz = cv + tv * len * t;
        const hw = Math.min(0.02, len * 0.12);
        f.face(f.b.g, pcx, pcz, -tv, tu, -hw, hw, yb, yb + wh, dayGlassTint(GLASS_DAY, WARM_LIT, on, 0.15), on ? 0.5 + 0.3 * hash01(c.seed + i, k, 3381) : 0, 0.004);
        f.face(sb, pcx, pcz, -tv, tu, -hw - 0.005, hw + 0.005, yb + wh, yb + wh + 0.006, c.wc(rgb('#f4ead0')), 0, 0.003);
      }
    }
  }
  const yt = y0 + 3 * fh;
  emitLoftBand(c, ring(R - 0.014, R + depth + 0.014, uMax + 0.01), yt, yt + 0.022, c.wc(rgb('#e8d8ac')));
  emitLoftBand(c, bot, yt + 0.022, yt + 0.044, honey);
  emitLoftBand(c, ring(R - 0.01, R + depth + 0.01, uMax + 0.008), Y0, y0, c.wc(rgb('#b8a478')));
  for (let k = 0; k < nseg; k++) {
    const o0 = pt(R, k, uMax), o1 = pt(R, k + 1, uMax), i1 = pt(R + depth, k + 1, uMax), i0 = pt(R + depth, k, uMax);
    const lead = c.wc(rgb('#5a626c'));
    f.tri(sb, [o0[0], yt + 0.0442, o0[1]], [o1[0], yt + 0.0442, o1[1]], [i1[0], yt + 0.0442, i1[1]], lead);
    f.tri(sb, [o0[0], yt + 0.0442, o0[1]], [i1[0], yt + 0.0442, i1[1]], [i0[0], yt + 0.0442, i0[1]], lead);
  }
  detail(f, () => {
    for (let k = 1; k < nseg; k++) {
      const [px, pv] = pt(R - 0.02, k, uMax);
      f.cyl(sb, px, y0 + fh, pv, 0.0075, 2 * fh, c.wc(rgb('#ecdcae')), 8, 0.0075);
    }
    for (let k = 0; k < nseg; k++) {
      const [px, pv] = pt(R - 0.05, k, uMax);
      f.box(f.b.m, px, Y0, pv, 0.004, 0.03, 0.004, c.wc(rgb('#474f58')));
    }
  });
}

/** Solid faceted band between two rings (outward normals as emitWindowedBand's rings expect). */
function emitLoftBand(c: C, ring: Pt[], y0: number, y1: number, col: RGB): void {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    c.f.quad(c.f.b.s, [ring[i][0], y0, ring[i][1]], [ring[j][0], y0, ring[j][1]], [ring[j][0], y1, ring[j][1]], [ring[i][0], y1, ring[i][1]], shade(col, i % 2 ? 0.95 : 1));
  }
}

// Washington DC Queen Anne rowhouses (Capitol Hill / Logan Circle): pressed red brick with brownstone trim, a round
// corner turret with a conical slate cap, a polygonal bay and a shingled front gable in turn, small porches.
function buildDcTurret(lot: Lot): void {
  const c = mk(lot, 18);
  const { f } = c;
  const sb = f.b.s;
  const slate = c.wc(rgb('#6f7d8c'));
  const stone = rgb('#c4a98a');
  row(c, {
    ground: rgb('#a7a396'), unitW: 0.36, weights: [1, 1.1, 0.95], v0f: -0.8, v1f: 0.16,
    floors: () => 3,
    palette: [rgb('#a24a3a'), rgb('#b0583f'), rgb('#9a4234')],
    trim: stone, base: 0.034, baseCol: rgb('#b09478'), fh: 0.1, bands: stone,
    win: { h: 0.054, w: 0.46, bays: () => 2, lintel: stone, sill: stone },
    door: { w: 0.046, h: 0.072, col: rgb('#3f5a48'), frame: stone, steps: 3, stepCol: rgb('#c9b9a0'), pos: (u) => (u.i % 3 === 2 ? 0.5 : 0.8) },
    roof: (cc, u) => {
      const kind = u.i % 3;
      if (kind === 0) {
        const tr = 0.062, tx = u.a + tr + 0.014;
        f.cyl(sb, tx, u.y, u.v1 + 0.012, tr, u.top - u.y - 0.004, u.col, 12, tr, shade(u.col, 0.9));
        for (let k = 0; k < u.fl; k++) {
          for (const an of [-0.62, 0, 0.62]) {
            const px = tx + Math.sin(an) * (tr + 0.004), pv = u.v1 + 0.012 + Math.cos(an) * (tr + 0.004);
            const w = 0.014;
            const yb = u.y + k * u.fh + 0.03;
            const tu = Math.cos(an), tv = -Math.sin(an);
            const on = cc.lit > 0 && !cc.boarded && hash01(cc.seed + k * 5 + Math.round(an * 10), u.i, 3365) < cc.lit;
            f.quad(f.b.g, [px - tu * w, yb, pv - tv * w], [px + tu * w, yb, pv + tv * w], [px + tu * w, yb + 0.05, pv + tv * w], [px - tu * w, yb + 0.05, pv - tv * w], dayGlassTint(GLASS_DAY, WARM_LIT, on, 0.15), on ? 0.5 : 0);
          }
        }
        f.cyl(sb, tx, u.top - 0.004, u.v1 + 0.012, tr + 0.012, 0.114, slate, 12, 0);
        gableU(f, tx + 0.04, u.b, u.v0, u.v1, u.top, 0.08, slate, 0.02, u.col);
      } else if (kind === 1) {
        bayStack(f, u.a + u.w * 0.3, u.v1 + 0.002, u.y + 0.004, u.fl, u.fh, Math.min(0.2, u.w * 0.5), 0.07, u.col, stone, slate, cc.lit, cc.seed + u.i, 0);
        gableV(f, u.a, u.b, u.v0, u.v1, u.top, 0.13, slate, cc.wc(rgb('#d8c7a4')), 0.01);
        for (let k = 0; k < 3; k++) {
          const hw = (u.w / 2) * 0.85 * (1 - (0.02 + 0.03 * k) / 0.13);
          fq(f, sb, u.m - hw, u.m + hw, u.top + 0.02 + 0.03 * k, u.top + 0.026 + 0.03 * k, u.v1 + 0.0125, cc.wc(rgb('#a07a4a')));
        }
      } else {
        gableU(f, u.a, u.b, u.v0, u.v1, u.top, 0.09, slate, 0.025, u.col);
        const pv = u.v1 + 0.06;
        f.rbox(sb, u.a + 0.02, u.v1 + 0.016, u.a + 0.2, pv, u.y + 0.06, 0.008, cc.wc(rgb('#e8e0cc')));
        detail(f, () => {
          for (const x of [u.a + 0.026, u.a + 0.194]) f.box(sb, x, u.y, pv - 0.008, 0.008, 0.062, 0.008, cc.wc(rgb('#e8e0cc')));
        });
      }
      chimneyStack(f, u.b - 0.04, u.v0 + 0.1, u.top + 0.02, 0.1, cc.wc(rgb('#8a4a3a')), 0.04);
    },
  });
}

// Georgetown Federal row: Flemish-bond brick and painted fronts, white lintels, fanlit doors, black shutters, a steep
// gable roof with two dormers and a pair of tall chimneys rising at every party wall.
function buildGeorgetown(lot: Lot): void {
  const c = mk(lot, 19);
  const { f } = c;
  row(c, {
    ground: rgb('#b6ada0'), unitW: 0.3, weights: [1, 0.9, 1.1], v0f: -0.8, v1f: 0.22,
    floors: () => 3,
    palette: [rgb('#a8503f'), rgb('#e0ce98'), rgb('#b5614a'), rgb('#bec4c8')],
    trim: rgb('#f2efe6'), base: 0.034, baseCol: rgb('#a89c8a'), fh: 0.1,
    win: { h: 0.058, w: 0.4, bays: () => 2, lintel: rgb('#f2efe6'), sill: rgb('#f2efe6') },
    door: { w: 0.044, h: 0.066, col: rgb('#394a5c'), frame: rgb('#f2efe6'), steps: 3, pos: () => 0.5 },
    roof: (cc, u) => {
      for (let k = 1; k < u.fl; k++) shutters(cc, u, k, 2, 0.4, 0.058, cc.wc(rgb('#454f5c')));
      shutters(cc, u, 0, 1, 0.4, 0.058, cc.wc(rgb('#454f5c')));
      archAt(cc, u.doorU, u.v1, 0.02, u.y + 0.076, u.y + 0.096, cc.wc(rgb('#d8d4c6')));
      const slate = cc.wc(rgb('#6c7886'));
      const rh = 0.14;
      gableU(f, u.a, u.b, u.v0, u.v1, u.top, rh, slate, 0.012, u.col);
      for (const s of [0.27, 0.73]) dormer(cc, u.a + u.w * s, 0.06, u.top, u.v1 + 0.012, (u.v0 + u.v1) / 2, rh, cc.wc(rgb('#f2efe6')), slate, cc.seed + u.i * 3 + Math.round(s * 9), 0.05);
      for (const x of [u.a + 0.03, u.b - 0.03]) chimneyStack(f, x, (u.v0 + u.v1) / 2 - 0.02, u.top + 0.03, 0.09, cc.wc(rgb('#9a4a3c')), 0.036);
      detail(f, () => {
        if (!cc.boarded) for (const sx of [u.a + 0.04, u.b - 0.04]) shrub(f, sx, u.v1 + 0.055, 0.014, LEAF_DARK, 0.024, Y0);
      });
    },
  });
}

// Brussels Art Nouveau houses (cf. Horta, Hankar): asymmetric cream stone fronts, a curved bow bay on one side,
// sinuous iron balconies and round-headed window pairs, a sgraffito frieze and a wavy crowning gable.
function buildBrussels(lot: Lot): void {
  const c = mk(lot, 20);
  const { f } = c;
  const sb = f.b.s;
  const iron = c.wc(rgb('#44524b'));
  row(c, {
    ground: rgb('#b4ab98'), unitW: 0.38, weights: [1.1, 0.9, 1], v0f: -0.8, v1f: 0.22,
    floors: () => 3,
    palette: [rgb('#e6dcc0'), rgb('#dcd0b0'), rgb('#e9d8b8')],
    trim: rgb('#a8b8a8'), base: 0.034, baseCol: rgb('#8e978c'), fh: 0.102,
    win: { ground: false, upper: false },
    door: { w: 0.05, h: 0.076, col: rgb('#4a6a58'), frame: rgb('#a8b8a8'), steps: 2, pos: (u) => (u.i % 2 ? 0.2 : 0.8) },
    roof: (cc, u) => {
      const bw = Math.min(0.17, u.w * 0.44);
      const bx = u.doorU > u.m ? u.a + bw / 2 + 0.01 : u.b - bw / 2 - 0.01;
      // curved bay approximated with a drum
      f.cyl(sb, bx, u.y + 0.02, u.v1 + 0.02, bw / 2, u.fh * 2, cc.wc(shade(u.col, 0.96)), 10, bw / 2, cc.wc(rgb('#a8b8a8')));
      for (let k = 1; k <= 2; k++) {
        for (const an of [-0.5, 0, 0.5]) {
          const px = bx + Math.sin(an) * (bw / 2 + 0.004), pv = u.v1 + 0.02 + Math.cos(an) * (bw / 2 + 0.004);
          const tu = Math.cos(an), tv = -Math.sin(an), w = 0.015, yb = u.y + 0.02 + (k - 1) * u.fh + 0.03;
          const on = cc.lit > 0 && !cc.boarded && hash01(cc.seed + k * 5 + Math.round(an * 10), u.i, 3366) < cc.lit;
          f.quad(f.b.g, [px - tu * w, yb, pv - tv * w], [px + tu * w, yb, pv + tv * w], [px + tu * w, yb + 0.05, pv + tv * w], [px - tu * w, yb + 0.05, pv - tv * w], dayGlassTint(GLASS_DAY, WARM_LIT, on, 0.15), on ? 0.5 : 0);
        }
      }
      // arched window pair on the plain side, first and second floors
      const ax = u.doorU > u.m ? u.a + u.w * 0.62 + bw * 0.0 : u.a + u.w * 0.38;
      for (let k = 0; k < 3; k++) {
        const yb = u.y + k * u.fh + 0.024;
        const hw = 0.021;
        for (const dx of [-0.026, 0.026]) {
          if (k === 0 && Math.abs(ax + dx - u.doorU) < 0.05) continue;
          if (Math.abs(ax + dx - bx) < bw / 2 + hw) continue;
          if (cc.lit > 0 && hash01(cc.seed + k * 3 + (dx > 0 ? 1 : 0), u.i, 3367) < cc.lit) archAt(cc, ax + dx, u.v1, hw, yb, yb + 0.062, cc.wc(rgb('#6a7a8a')), true, k + u.i);
          else archAt(cc, ax + dx, u.v1, hw, yb, yb + 0.062, cc.wc(rgb('#5a6a7a')));
        }
      }
      // whiplash balcony and sgraffito frieze
      detail(f, () => {
        const by = u.y + u.fh + 0.004;
        f.rbox(f.b.m, ax - 0.05, u.v1 + 0.002, ax + 0.05, u.v1 + 0.026, by, 0.004, iron);
        for (let k = 0; k < 7; k++) {
          const x = ax - 0.045 + k * 0.015;
          f.box(f.b.m, x, by + 0.004, u.v1 + 0.024 + Math.sin(k * 1.4) * 0.004, 0.004, 0.024 + (k % 2) * 0.008, 0.004, iron);
        }
      });
      const fy = u.top - 0.03;
      fq(f, sb, u.a + 0.01, u.b - 0.01, fy, fy + 0.022, u.v1 + 0.0035, cc.wc(rgb('#c9964a')));
      for (let k = 0; k < Math.max(4, Math.round(u.w / 0.05)); k++) {
        const x = u.a + 0.02 + k * ((u.w - 0.04) / Math.max(3, Math.round(u.w / 0.05) - 1));
        f.tri(sb, [x - 0.012, fy + 0.002, u.v1 + 0.0055], [x + 0.012, fy + 0.002, u.v1 + 0.0055], [x, fy + 0.02, u.v1 + 0.0055], cc.wc(rgb('#4f8a6a')));
      }
      // wavy crowning gable: an S-curve built of three rising blocks plus a copper roof behind
      f.rbox(sb, u.a + 0.01, u.v1 - 0.018, u.m - 0.02, u.v1, u.top, 0.02, u.col, { top: cc.wc(rgb('#a8b8a8')) });
      f.rbox(sb, u.m - 0.02, u.v1 - 0.018, u.m + 0.04, u.v1, u.top, 0.05, u.col, { top: cc.wc(rgb('#a8b8a8')) });
      f.cyl(sb, u.m + 0.07, u.top, u.v1 - 0.009, 0.026, 0.04, u.col, 10, 0.026, cc.wc(rgb('#a8b8a8')));
      f.rbox(sb, u.m + 0.095, u.v1 - 0.018, u.b - 0.01, u.v1, u.top, 0.016, u.col, { top: cc.wc(rgb('#a8b8a8')) });
      const bh = 0.1;
      const slate = cc.wc(rgb('#435454'));
      const vr = (u.v0 + u.v1 - 0.018) / 2;
      gableU(f, u.a, u.b, u.v0, u.v1 - 0.018, u.top, bh, slate, 0.0, u.col);
      f.rbox(sb, u.a + 0.002, vr - 0.008, u.b - 0.002, vr + 0.008, u.top + bh - 0.003, 0.01, cc.wc(rgb('#3c424a')));
      for (const q of [0.3, 0.7]) dormer(cc, u.a + u.w * q, 0.06, u.top, u.v1 - 0.018, vr, bh, u.col, cc.wc(rgb('#4fa088')), cc.seed + u.i * 3 + Math.round(q * 10));
    },
  });
}

// Riga Art Nouveau row (Alberta iela): tall five-storey fronts in blue, ochre, green and coral, symmetrical with a
// monumental portal, stone mask roundels, a giant arched top window and a central crown gable with a spire.
function buildRiga(lot: Lot): void {
  const c = mk(lot, 21);
  const { f } = c;
  const sb = f.b.s;
  const cream = c.wc(rgb('#eee4cc'));
  row(c, {
    ground: rgb('#b0a894'), unitW: 0.42, weights: [1, 1.1, 0.95], v0f: -0.8, v1f: 0.22,
    floors: () => 5,
    palette: [rgb('#4a8cba'), rgb('#d6a63a'), rgb('#7eab80'), rgb('#cf7462'), rgb('#9aa4cc')],
    trim: rgb('#eee4cc'), base: 0.03, baseCol: rgb('#9c968a'), fh: 0.084, bands: rgb('#eee4cc'),
    win: { h: 0.048, w: 0.4, bays: (u) => (u.w > 0.38 ? 3 : 2), lintel: rgb('#eee4cc'), upper: true },
    door: { w: 0.056, h: 0.07, col: rgb('#45403b'), frame: rgb('#eee4cc'), steps: 2, pos: () => 0.5 },
    roof: (cc, u) => {
      for (const sgn of [-1, 1]) {
        f.rbox(sb, u.doorU + sgn * 0.044 - 0.007, u.v1 + 0.004, u.doorU + sgn * 0.044 + 0.007, u.v1 + 0.02, u.y, 0.075, cream);
      }
      const bays = u.w > 0.38 ? 3 : 2;
      for (let q = 0; q < bays; q++) {
        const cu = u.a + ((q + 0.5) * u.w) / bays;
        f.box(sb, cu, u.y + 4 * u.fh + 0.004, u.v1 + 0.005, 0.016, 0.016, 0.006, cream);
      }
      archAt(cc, u.m, u.v1 + 0.014, 0.04, u.top - 0.07, u.top - 0.008, cc.wc(rgb('#5a6a7a')), true, u.i);
      const roof = cc.wc(rgb('#5f7d8a'));
      f.rbox(sb, u.a, u.v1 - 0.016, u.b, u.v1 + 0.004, u.top, 0.022, cream);
      mansardU(cc, u.a + 0.004, u.v0, u.b - 0.004, u.v1 - 0.016, u.top + 0.022, 0.07, roof, u.i);
      f.rbox(sb, u.m - 0.07, u.v1 - 0.016, u.m + 0.07, u.v1, u.top + 0.022, 0.05, u.col, { top: cream });
      f.tri(sb, [u.m - 0.07, u.top + 0.072, u.v1 - 0.0155], [u.m + 0.07, u.top + 0.072, u.v1 - 0.0155], [u.m, u.top + 0.12, u.v1 - 0.0155], cream);
      f.cyl(f.b.m, u.m, u.top + 0.116, u.v1 - 0.02, 0.006, 0.07, rgb('#c9a24a'), 6, 0);
      chimneyStack(f, u.a + 0.04, u.v0 + 0.08, u.top + 0.03, 0.06, cc.wc(rgb('#b86a54')), 0.034);
    },
  });
}

// Vienna Biedermeier row: smooth pastel plaster with pilaster strips, a carriage arch (Einfahrt) in every house,
// plain window hoods on the first floor, a low hipped roof with hip dormers and a corner lantern.
function buildVienna(lot: Lot): void {
  const c = mk(lot, 22);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#bcb39f'), unitW: 0.36, weights: [1, 1.15, 0.9], v0f: -0.8, v1f: 0.26,
    floors: (_i, _n, r) => (r > 0.5 ? 3 : 2),
    palette: [rgb('#ecd9a0'), rgb('#dcc8b0'), rgb('#cfd8b8'), rgb('#e8cfc0')],
    trim: rgb('#f6f0e0'), base: 0.022, baseCol: rgb('#a8a08e'), fh: 0.102, bands: rgb('#f6f0e0'),
    win: { h: 0.056, w: 0.42, bays: () => 3, lintel: rgb('#f6f0e0') },
    roof: (cc, u) => {
      const gx = u.i % 2 ? u.b - 0.06 : u.a + 0.06;
      f.rbox(sb, gx - 0.042, u.v1, gx + 0.042, u.v1 + 0.006, u.y, 0.09, cc.wc(rgb('#f6f0e0')));
      archAt(cc, gx, u.v1 + 0.006, 0.033, u.y, u.y + 0.082, cc.wc(rgb('#4c3c30')));
      f.tri(sb, [gx - 0.01, u.y + 0.082, u.v1 + 0.0075], [gx + 0.01, u.y + 0.082, u.v1 + 0.0075], [gx, u.y + 0.092, u.v1 + 0.0075], cc.wc(rgb('#a8a08e')));
      for (const px of [u.a + 0.006, u.b - 0.006]) fq(f, sb, px - 0.006, px + 0.006, u.y, u.top, u.v1 + 0.003, cc.wc(rgb('#f6f0e0')));
      for (let q = 0; q < 3; q++) {
        const cu = u.a + ((q + 0.5) * u.w) / 3;
        f.rbox(sb, cu - 0.019, u.v1 + 0.004, cu + 0.019, u.v1 + 0.012, u.y + u.fh + 0.082, 0.006, cc.wc(rgb('#f6f0e0')));
      }
      const roof = cc.wc(rgb(u.i % 2 ? '#b85c42' : '#76808c'));
      f.hip(sb, u.m, u.top, (u.v0 + u.v1) / 2, u.w + 0.03, u.v1 - u.v0 + 0.04, 0.085, roof);
      f.hip(sb, u.m, u.top + 0.02, u.v1 - 0.03, 0.06, 0.06, 0.04, roof);
      if (u.i === 0) lampPost(f, u.a + 0.02, cc.hv * 0.76 - 0.06, Y0, 0.1, cc.lit > 0 && !cc.boarded);
      chimneyStack(f, u.b - 0.05, u.v0 + 0.08, u.top + 0.03, 0.05, cc.wc(rgb('#b86852')), 0.034);
    },
  });
}

// Quebec stone row (Vieux-Quebec): grey fieldstone houses under steep bell-cast roofs in red and green tin, big
// wall dormers, stone firewalls standing above the roofs, painted doors and shutters.
function buildQuebec(lot: Lot): void {
  const c = mk(lot, 23);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#aaa498'), unitW: 0.34, weights: [1, 1.1, 0.9], v0f: -0.8, v1f: 0.24,
    floors: (_i, _n, r) => (r > 0.5 ? 3 : 2),
    palette: [rgb('#9a958a'), rgb('#a8a294'), rgb('#908b80')],
    trim: rgb('#d0cabb'), base: 0.03, baseCol: rgb('#837e74'), fh: 0.1,
    win: { h: 0.054, w: 0.42, bays: () => 2, lintel: rgb('#d0cabb') },
    door: { w: 0.046, h: 0.072, col: rgb('#a83a34'), frame: rgb('#d0cabb'), steps: 2, pos: (u) => (u.i % 2 ? 0.74 : 0.26) },
    roof: (cc, u) => {
      for (let k = 0; k < u.fl; k++) shutters(cc, u, k, 2, 0.42, 0.054, cc.wc(rgb(u.i % 2 ? '#3f6a8c' : '#3f7a58')));
      const tin = cc.wc(rgb(u.i % 2 ? '#a8453a' : '#5f8f78'));
      const h1 = 0.1, h2 = 0.04;
      const vm = (u.v0 + u.v1) / 2, hd = (u.v1 - u.v0) / 2, vk = hd * 0.35;
      const e = 0.026;
      f.quad(sb, [u.a, u.top, u.v1 + e], [u.b, u.top, u.v1 + e], [u.b, u.top + h1, vm + vk], [u.a, u.top + h1, vm + vk], tin);
      f.quad(sb, [u.a, u.top + h1, vm + vk], [u.b, u.top + h1, vm + vk], [u.b, u.top + h1 + h2, vm], [u.a, u.top + h1 + h2, vm], shade(tin, 1.06));
      f.quad(sb, [u.b, u.top, u.v0 - e], [u.a, u.top, u.v0 - e], [u.a, u.top + h1, vm - vk], [u.b, u.top + h1, vm - vk], shade(tin, 0.88));
      f.quad(sb, [u.b, u.top + h1, vm - vk], [u.a, u.top + h1, vm - vk], [u.a, u.top + h1 + h2, vm], [u.b, u.top + h1 + h2, vm], shade(tin, 0.94));
      for (const x of u.i === 0 ? [u.b - 0.014, u.a] : [u.b - 0.014]) {
        f.rbox(sb, x, u.v0, x + 0.014, u.v1 - 0.01, u.top, h1 + h2 + 0.02, cc.wc(rgb('#a29c90')), { top: cc.wc(rgb('#d0cabb')) });
      }
      for (const s of [0.27, 0.73]) {
        const cu = u.a + u.w * s;
        const vd = vm + vk + 0.004 + (u.v1 - vm - vk) * 0.1;
        const yb = u.top + h1 * 0.32;
        f.rbox(sb, cu - 0.027, vd - 0.04, cu + 0.027, vd, yb, 0.06, cc.wc(rgb('#e8e2d0')));
        windowRows(f, cu - 0.027, vd - 0.04, cu + 0.027, vd, 0, [yb + 0.01], cc.seed + u.i * 2 + Math.round(s * 9), { bays: 1, wFrac: 0.6, winH: 0.04, lit: cc.lit });
        gableV(f, cu - 0.033, cu + 0.033, vd - 0.04, vd, yb + 0.06, 0.03, tin, cc.wc(rgb('#e8e2d0')), 0.008);
      }
      chimneyStack(f, u.b - 0.04, vm, u.top + h1 + h2 - 0.02, 0.05, cc.wc(rgb('#a29c90')), 0.034);
    },
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AGE III                                                                                      */
/* ------------------------------------------------------------------------------------------ */

// Brutalist stacked maisonettes (cf. Robin Hood Gardens, Park Hill): board-formed concrete on piloti, two-storey
// maisonettes stepped back so every one has a roof terrace with planters, deep punched windows, a stair tower.
function buildBrutalist(lot: Lot): void {
  const c = mk(lot, 24);
  const { f } = c;
  const sb = f.b.s;
  const dark = c.wc(rgb('#6e6c68'));
  row(c, {
    ground: rgb('#a3a29c'), unitW: 0.44, weights: [1, 1.1, 0.95], v0f: -0.84, v1f: 0.3, inset: 0.025,
    floors: () => 4,
    palette: [rgb('#c0beb6'), rgb('#b6b4ac'), rgb('#c8c6be')],
    trim: rgb('#d4d2ca'), base: 0, fh: 0.095,
    body: (cc, u) => {
      const y = Y0, fh = u.fh;
      const step = u.i % 2 === 0 ? 0.15 : 0.08;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - 0.14, y, 0.1, dark);
      for (const x of [u.a + 0.018, u.b - 0.018]) f.rbox(sb, x - 0.016, u.v1 - 0.04, x + 0.016, u.v1, y, 0.1, u.col);
      if (u.w > 0.3) f.rbox(sb, u.m - 0.014, u.v1 - 0.04, u.m + 0.014, u.v1, y, 0.1, u.col);
      const y1 = y + 0.1;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, 2 * fh, u.col, { top: cc.wc(rgb('#9a9890')) });
      const y2 = y1 + 2 * fh;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - step, y2, 2 * fh, shade(u.col, 0.95), { top: cc.wc(rgb('#52504c')) });
      for (let k = 0; k < 4; k++) {
        const yy = (k < 2 ? y1 + k * fh : y2 + (k - 2) * fh) + 0.022;
        const vf = k < 2 ? u.v1 : u.v1 - step;
        const bays = Math.max(1, Math.round(u.w / 0.15));
        windowRows(f, u.a, u.v0, u.b, vf, 0, [yy], cc.seed + u.i * 9 + k, { bays, wFrac: 0.5, winH: 0.05, lit: cc.lit, col: rgb('#3f4a54'), sill: rgb('#e0ded6') });
      }
      // board-formed ribs, terrace planters, balcony slab and orange doors
      detail(f, () => {
        for (let k = 1; k < 4; k++) fq(f, sb, u.a, u.b, y1 + k * 0.05 * 2 - 0.002, y1 + k * 0.1 + 0.0015, u.v1 + 0.0026, cc.wc(rgb('#aeaca4')));
      });
      f.rbox(sb, u.a + 0.01, u.v1 - step + 0.02, u.b - 0.01, u.v1 - step + 0.05, y2, 0.026, cc.wc(rgb('#b0aea6')), { top: cc.wc(LEAF) });
      f.rbox(sb, u.a - 0.0, u.v1 - 0.012, u.b, u.v1 + 0.0, y1 + 2 * fh, 0.026, cc.wc(rgb('#b0aea6')), { top: cc.wc(rgb('#5a5855')) });
      // stepped terrace decks in a dark value, with a rust-orange planter wall on every other house
      deck(f, u.a + 0.004, u.v1 - step + 0.052, u.b - 0.004, u.v1 - 0.012, y1 + 2 * fh + 0.003, cc.wc(rgb('#46443f')));
      deck(f, u.a + 0.004, u.v0 + 0.02, u.b - 0.004, u.v1 - step - 0.012, y2 + 2 * fh + 0.003, cc.wc(rgb('#474440')));
      f.rbox(sb, u.a + 0.002, u.v0 + 0.004, u.b - 0.002, u.v0 + 0.018, y2 + 2 * fh, 0.03, cc.wc(rgb('#7a7873')), { top: cc.wc(rgb('#52504c')) });
      f.rbox(sb, u.a + 0.004, u.v1 - step - 0.026, u.b - 0.004, u.v1 - step - 0.012, y2 + 2 * fh, 0.024, cc.wc(rgb(u.i % 2 ? '#b2552f' : '#7a7873')), { top: cc.wc(LEAF) });
      f.rbox(sb, u.doorU - 0.02, u.v1 - 0.04, u.doorU + 0.02, u.v1 - 0.036, y, 0.072, cc.wc(rgb('#d9782f')));
      if (u.i === u.n - 1) {
        f.rbox(sb, u.b - 0.07, u.v0 + 0.02, u.b - 0.01, u.v0 + 0.12, y2 + 2 * fh, 0.11, cc.wc(rgb('#a8a69e')), { top: cc.wc(rgb('#8a8880')) });
        fq(f, sb, u.b - 0.052, u.b - 0.046, y2 + 2 * fh + 0.01, y2 + 2 * fh + 0.1, u.v0 + 0.12 + 0.002, cc.wc(rgb('#3e454d')));
      } else {
        f.rbox(sb, u.a + 0.06, u.v0 + 0.04, u.a + 0.13, u.v0 + 0.12, y2 + 2 * fh, 0.03, cc.wc(rgb('#9a9890')));
      }
    },
  });
}

// London modern mews house: dark London stock brick, a full-width timber garage door, steel-framed glazing above, a
// glass rooflight and a planted roof terrace behind a glass balustrade, on a cobbled lane.
function buildMews(lot: Lot): void {
  const c = mk(lot, 25);
  const { f } = c;
  const sb = f.b.s, gb = f.b.g;
  row(c, {
    ground: rgb('#8e8a84'), unitW: 0.5, weights: [1, 0.8], v0f: -0.8, v1f: 0.3, inset: 0.025,
    floors: () => 2,
    palette: [rgb('#9a7a6c'), rgb('#8f7466'), rgb('#a48576')],
    trim: rgb('#d9d4c8'), base: 0.0, fh: 0.108,
    body: (cc, u) => {
      const y = Y0;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y, 0.108, u.col, { top: cc.wc(rgb('#7c6a60')) });
      const gw = u.w * 0.74;
      f.rbox(sb, u.m - gw / 2 - 0.008, u.v1, u.m + gw / 2 + 0.008, u.v1 + 0.006, y, 0.088, cc.wc(rgb('#d9d4c8')));
      f.rbox(sb, u.m - gw / 2, u.v1 + 0.007, u.m + gw / 2, u.v1 + 0.013, y, 0.08, cc.wc(rgb('#9a6a42')));
      for (let k = 1; k < 7; k++) fq(f, sb, u.m - gw / 2, u.m + gw / 2, y + k * 0.011, y + k * 0.011 + 0.0025, u.v1 + 0.0145, cc.wc(rgb('#7e5434')));
      const y1 = y + 0.108;
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, 0.108, shade(u.col, 1.04), { top: cc.wc(rgb('#d9d4c8')) });
      windowRows(f, u.a + 0.02, u.v0, u.b - 0.02, u.v1, 0, [y1 + 0.022], cc.seed + u.i, { bays: 2, wFrac: 0.9, winH: 0.074, lit: Math.min(1, cc.lit * 1.4), col: rgb('#6a8296'), mullion: rgb('#3c424a') });
      const yt = y1 + 0.108;
      f.rbox(sb, u.a, u.v1 - 0.016, u.b, u.v1, yt, 0.02, cc.wc(rgb('#d9d4c8')), { top: cc.wc(rgb('#efece4')) });
      deck(f, u.a, u.v0, u.b, u.v1 - 0.016, yt + 0.002, cc.wc(rgb('#5f8a48')));
      f.rbox(gb, u.a + 0.05, u.v0 + 0.06, u.m - 0.01, u.v0 + 0.2, yt + 0.003, 0.02, dayRoofGlass(cc), { e: cc.lit > 0 && !cc.boarded ? 0.26 : 0 });
      f.rbox(sb, u.a + 0.04, u.v0 + 0.05, u.a + 0.05, u.v0 + 0.21, yt + 0.003, 0.012, cc.wc(rgb('#3c424a')));
      f.rbox(sb, u.m + 0.03, u.v1 - 0.12, u.b - 0.03, u.v1 - 0.03, yt + 0.003, 0.012, cc.wc(rgb('#6e5a48')), { top: cc.wc(LEAF) });
      f.rbox(sb, u.m + 0.04, u.v0 + 0.05, u.b - 0.04, u.v0 + 0.14, yt + 0.003, 0.05, cc.wc(rgb('#3c424a')), { top: cc.wc(rgb('#d9d4c8')) });
      detail(f, () => {
        f.rbox(gb, u.a + 0.012, u.v1 - 0.012, u.b - 0.012, u.v1 - 0.008, yt + 0.02, 0.026, dayRoofGlass(cc));
        for (let k = 0; k < 6; k++) groundRect(f, u.a + 0.02 + k * 0.07, u.v1 + 0.06, u.a + 0.075 + k * 0.07, u.v1 + 0.085, cc.wc(k % 2 ? rgb('#7e7a74') : rgb('#9a968e')), 2, Y0);
      });
      lantern(cc, u.m + gw / 2 + 0.03, u.v1 + 0.014, y + 0.07);
      for (const wy of [y + 0.032, y1 + 0.028]) wallWindows(lot, u.m, u.v0, 0, -1, -u.w * 0.42, u.w * 0.42, 3, wy, 0.04, 0.05);
      detail(f, () => {
        f.face(sb, u.m, u.v0, 0, -1, -u.w * 0.42, u.w * 0.42, y1 - 0.006, y1 + 0.006, cc.wc(rgb('#d9d4c8')), 0, 0.005);
        f.cyl(f.b.m, u.m + u.w * 0.2, yt + 0.02, u.v1 - 0.05, 0.008, 0.05, cc.wc(rgb('#3c424a')), 6, 0.008, cc.wc(rgb('#8a8f96')));
      });
    },
  });
}

function dayRoofGlass(c: C): RGB {
  return dayGlassTint(c.wc(rgb('#6a8fa8')), WARM_LIT, c.lit > 0 && !c.boarded, 0.15);
}

// Berlin Baugruppe co-housing: five storeys of white render, ochre, timber and grey fronts, each house with its own
// pattern of deep loggias and glass balconies, a shared rooftop terrace with pergola and planting.
function buildBaugruppe(lot: Lot): void {
  const c = mk(lot, 26);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#aeaaa0'), unitW: 0.4, weights: [1, 1.2, 0.9], v0f: -0.82, v1f: 0.22,
    floors: (_i, _n, r) => (r > 0.5 ? 5 : 4),
    palette: [rgb('#ece8de'), rgb('#d8b672'), rgb('#c4a47c'), rgb('#aeb4b8'), rgb('#e6d2c8')],
    trim: rgb('#f4f2ec'), base: 0.02, baseCol: rgb('#8a8880'), fh: 0.09,
    win: { h: 0.06, w: 0.7, bays: (u) => (u.w > 0.4 ? 3 : 2), col: rgb('#52687a') },
    door: { w: 0.05, h: 0.074, col: rgb('#d9782f'), frame: rgb('#f4f2ec'), steps: 1, pos: (u) => (u.i % 2 ? 0.22 : 0.78) },
    roof: (cc, u) => {
      const slab = cc.wc(rgb('#e8e5dc'));
      for (let k = 1; k < u.fl; k++) {
        const on = hash01(cc.seed + u.i * 7 + k, 3, 3370 + cc.idx) < 0.5;
        if (!on) continue;
        const side = (u.i + k) % 2 === 0;
        const x0 = side ? u.a + 0.02 : u.m + 0.01, x1 = side ? u.m - 0.01 : u.b - 0.02;
        balconyRow(f, x0, x1, u.v1, u.y + k * u.fh - 0.004, 0.034, slab, cc.wc(rgb('#9fc0d0')), false);
      }
      f.rbox(sb, u.a - 0.002, u.v1 - 0.012, u.b + 0.002, u.v1 + 0.004, u.top, 0.026, slab);
      // every house gets its own roof: sedum meadow, timber terrace or gravel with solar panels; the back parapet steps up
      const kind = u.i % 3;
      const roofY = u.top + 0.003;
      deck(f, u.a, u.v0, u.b, u.v1 - 0.012, roofY, cc.wc(rgb(kind === 0 ? '#5f9a48' : kind === 1 ? '#a0794a' : '#4f545c')));
      f.rbox(sb, u.a + 0.002, u.v0 + 0.004, u.b - 0.002, u.v0 + 0.018, u.top, 0.03 + 0.024 * kind, slab);
      if (kind === 2) {
        for (let q = 0; q < 3; q++) {
          const x0 = u.a + 0.03 + q * ((u.w - 0.06) / 3);
          f.quad(sb, [x0, roofY + 0.004, u.v0 + 0.14], [x0 + (u.w - 0.06) / 3 - 0.008, roofY + 0.004, u.v0 + 0.14], [x0 + (u.w - 0.06) / 3 - 0.008, roofY + 0.04, u.v0 + 0.06], [x0, roofY + 0.04, u.v0 + 0.06], cc.wc(rgb('#305082')));
        }
      }
      const gx0 = u.a + 0.04, gx1 = u.b - 0.04, gv0 = u.v1 - 0.12, gv1 = u.v1 - 0.03;
      if (kind !== 2) f.rbox(sb, gx0, gv0, gx1, gv1, u.top + 0.006, 0.006, cc.wc(rgb('#8a6a44')));
      for (const x of [gx0, gx1 - 0.008]) for (const v of [gv0, gv1 - 0.008]) f.rbox(f.b.m, x, v, x + 0.008, v + 0.008, u.top + 0.01, 0.045, cc.wc(rgb('#e6e2d8')));
      f.rbox(f.b.m, gx0, gv0, gx1, gv1, u.top + 0.055, 0.006, cc.wc(rgb('#e6e2d8')));
      if (kind !== 2) f.rbox(sb, u.a + 0.03, u.v0 + 0.03, u.a + 0.12, u.v0 + 0.1, u.top + 0.01, 0.012, cc.wc(rgb('#6e5a48')), { top: cc.wc(LEAF) });
      if (u.i === 1 || u.n === 1) f.rbox(sb, u.b - 0.09, u.v0 + 0.04, u.b - 0.03, u.v0 + 0.12, u.top + 0.003, 0.08, slab, { top: cc.wc(rgb('#9c9a94')) });
      detail(f, () => {
        // glazed rooftop sunroom box on middle house + front planter shrub
        if (u.i === 1 || u.n === 1) f.rbox(f.b.g, u.a + 0.04, u.v0 + 0.05, u.b - 0.11, u.v0 + 0.12, u.top + 0.012, 0.036, dayRoofGlass(cc), { e: cc.lit > 0 && !cc.boarded ? 0.3 : 0 });
        if (!cc.boarded) shrub(f, u.doorU > u.m ? u.a + 0.04 : u.b - 0.04, u.v1 + 0.05, 0.015, LEAF, 0.025, Y0);
      });
    },
  });
}

// Vancouver laneway lots: a craftsman-style front house with a gabled porch, a back garden with a tree and, on the
// back lane, a small cedar-clad laneway house under a shed roof with its own door.
function buildLaneway(lot: Lot): void {
  const c = mk(lot, 27);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#9fae84'), unitW: 0.5, weights: [1, 1], v0f: -0.04, v1f: 0.36, inset: 0.03,
    floors: () => 2,
    palette: [rgb('#7e9aa8'), rgb('#d2c3a0'), rgb('#9aae86'), rgb('#c4a090')],
    trim: rgb('#f2eee2'), base: 0.03, baseCol: rgb('#a8a49a'), fh: 0.1,
    win: { h: 0.054, w: 0.42, bays: () => 2, sill: rgb('#f2eee2'), lintel: rgb('#f2eee2') },
    door: { w: 0.044, h: 0.07, col: rgb('#a83f34'), frame: rgb('#f2eee2'), steps: 3, pos: (u) => (u.i % 2 ? 0.7 : 0.3) },
    roof: (cc, u) => {
      gableV(f, u.a, u.b, u.v0, u.v1, u.top, 0.12, cc.wc(rgb('#6f7a84')), u.col, 0.02);
      f.rbox(sb, u.a + 0.02, u.v1 + 0.016, u.a + u.w * 0.55, u.v1 + 0.085, u.y + 0.074, 0.008, cc.wc(rgb('#f2eee2')));
      f.prismU(sb, u.a + 0.012, u.a + u.w * 0.55 + 0.012, u.v1 + 0.012, u.v1 + 0.09, u.y + 0.082, 0.03, cc.wc(rgb('#6f7a84')));
      detail(f, () => {
        for (const x of [u.a + 0.026, u.a + u.w * 0.55 - 0.006]) f.box(sb, x, u.y, u.v1 + 0.078, 0.01, 0.076, 0.01, cc.wc(rgb('#f2eee2')));
      });
      // laneway house at the back
      const cv0 = c.hv * -0.96 + 0.02, cv1 = cv0 + 0.2;
      const ca = u.a + 0.04, cb = u.b - 0.04;
      const cedar = cc.wc(rgb('#b98a5a'));
      f.rbox(sb, ca, cv0, cb, cv1, Y0, 0.16, cedar, { top: shade(cedar, 0.7) });
      f.tri(sb, [cb, Y0 + 0.16, cv1], [cb, Y0 + 0.16, cv0], [cb, Y0 + 0.22, cv0], cedar);
      f.tri(sb, [ca, Y0 + 0.16, cv0], [ca, Y0 + 0.16, cv1], [ca, Y0 + 0.22, cv0], cedar);
      pent(f, ca, cb, cv0, Y0 + 0.22, cv1 + 0.014, 0.06, cc.wc(rgb('#8a949c')));
      windowRows(f, ca, cv0, cb, cv1, 0, [Y0 + 0.03, Y0 + 0.1], cc.seed + u.i * 11, { bays: 2, wFrac: 0.5, winH: 0.05, lit: cc.lit, col: rgb('#4a5a6a') });
      detail(f, () => {
        for (let k = 1; k < 6; k++) fq(f, sb, ca + 0.004, cb - 0.004, Y0 + k * 0.026, Y0 + k * 0.026 + 0.002, cv1 + 0.0035, shade(cedar, 0.82));
        f.tree(u.m, (cv1 + u.v0) / 2 + 0.02, 0.05, 0.1, false, Y0);
      });
    },
  });
}

// Seoul dagagu multi-household houses: four floors of brick tile over an open pilotis carport, a steel outside stair,
// small balconies with laundry racks, blue roof water tanks, a satellite dish and a rooftop shed.
function buildDagagu(lot: Lot): void {
  const c = mk(lot, 28);
  const { f } = c;
  const sb = f.b.s;
  const steel = c.wc(rgb('#7a828c'));
  row(c, {
    ground: rgb('#a3a39d'), unitW: 0.42, weights: [1, 1.15, 0.9], v0f: -0.84, v1f: 0.26, inset: 0.025,
    floors: () => 3,
    palette: [rgb('#c2745a'), rgb('#d2bc98'), rgb('#b9886e'), rgb('#cfc9bc')],
    trim: rgb('#e6e1d4'), base: 0, fh: 0.095,
    body: (cc, u) => {
      const y1 = Y0 + 0.095;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - 0.1, Y0, 0.095, cc.wc(rgb('#8a8680')));
      f.rbox(sb, u.a + 0.004, u.v1 - 0.1, u.b - 0.004, u.v1 - 0.012, Y0, 0.002, cc.wc(rgb('#3d3a36')));
      for (const x of [u.a + 0.02, u.m, u.b - 0.02]) f.rbox(sb, x - 0.012, u.v1 - 0.032, x + 0.012, u.v1, Y0, 0.095, cc.wc(rgb('#b8b4ac')));
      f.rbox(sb, u.a, u.v0, u.b, u.v1, y1, 3 * u.fh, u.col, { top: cc.wc(rgb('#8a8c90')) });
      for (let k = 0; k < 3; k++) {
        windowRows(f, u.a, u.v0, u.b, u.v1, 0, [y1 + k * u.fh + 0.026], cc.seed + u.i * 5 + k, { bays: 3, wFrac: 0.5, winH: 0.05, lit: cc.lit, col: rgb('#5a7080'), sill: rgb('#e6e1d4') });
      }
      detail(f, () => {
        // parked car under the pilotis
        const cu = u.i % 2 ? u.a + 0.12 : u.b - 0.12;
        f.rbox(sb, cu - 0.05, u.v1 - 0.09, cu + 0.05, u.v1 - 0.05, Y0, 0.016, cc.wc(rgb(u.i % 2 ? '#c8ccd2' : '#4f6a8c')));
        f.rbox(sb, cu - 0.03, u.v1 - 0.085, cu + 0.03, u.v1 - 0.055, Y0 + 0.016, 0.014, cc.wc(rgb('#44525e')));
        // outside steel stair
        const sx = u.i % 2 ? u.b - 0.016 : u.a + 0.016;
        for (let k = 0; k < 9; k++) f.rbox(f.b.m, sx - 0.012, u.v1 + 0.004 + k * 0.001, sx + 0.012, u.v1 + 0.026 + k * 0.001, y1 + k * 0.026, 0.006, steel);
        // balcony laundry racks
        for (let k = 1; k < 3; k++) {
          const bx = u.i % 2 ? u.a + 0.06 : u.b - 0.06;
          f.rbox(f.b.m, bx - 0.035, u.v1 + 0.002, bx + 0.035, u.v1 + 0.022, y1 + k * u.fh, 0.004, steel);
          f.rbox(sb, bx - 0.03, u.v1 + 0.02, bx + 0.03, u.v1 + 0.024, y1 + k * u.fh + 0.004, 0.02, cc.wc(rgb('#e8e2d0')));
        }
      });
      const top = y1 + 3 * u.fh;
      f.rbox(sb, u.a, u.v1 - 0.012, u.b, u.v1, top, 0.026, cc.wc(rgb('#e6e1d4')), { top: cc.wc(rgb('#d4d0c4')) });
      // blue waterproof sheet roof stepped in two levels, with a lime-green terrace strip in front
      deck(f, u.a, u.v0, u.b, u.v1 - 0.012, top + 0.003, cc.wc(rgb(u.i % 2 ? '#2f6f9a' : '#a8402e')));
      f.rbox(sb, u.a + 0.02, u.v1 - 0.1, u.b - 0.02, u.v1 - 0.04, top + 0.003, 0.012, cc.wc(rgb('#d8d2c0')), { top: cc.wc(rgb('#6aa84a')) });
      f.rbox(sb, u.a + 0.002, u.v0 + 0.004, u.b - 0.002, u.v0 + 0.014, top, 0.03, cc.wc(rgb('#e6e1d4')));
      for (const x of [u.a + 0.06, u.a + 0.11]) f.cyl(sb, x, top + 0.003, u.v0 + 0.07, 0.022, 0.05, cc.wc(rgb('#4f86c0')), 8, 0.02, cc.wc(rgb('#8fb4dc')));
      f.rbox(sb, u.b - 0.1, u.v0 + 0.05, u.b - 0.03, u.v0 + 0.12, top + 0.003, 0.06, cc.wc(rgb('#d8d2c0')), { top: cc.wc(rgb('#a8452e')) });
      f.dome(sb, u.m, top + 0.003, u.v0 + 0.2, 0.02, cc.wc(rgb('#e8e8e4')), 8, 3, 0.5);
    },
  });
}

// Los Angeles small-lot homes: three-storey stucco boxes in white, grey and sand that step in and out, a street-facing
// garage door, a wood-panelled middle floor, roof decks with glass rails and pergolas, a palm in the drive gap.
function buildSmallLot(lot: Lot): void {
  const c = mk(lot, 29);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#b3b0a6'), unitW: 0.36, gap: 0.07, v0f: -0.8, v1f: 0.2, inset: 0.04,
    floors: () => 3,
    palette: [rgb('#f0eee8'), rgb('#bcbcb8'), rgb('#e0cfae'), rgb('#d2d4d2')],
    trim: rgb('#e8e4da'), base: 0, fh: 0.095,
    body: (cc, u) => {
      const y = Y0, fh = u.fh;
      const o2 = u.i % 2 ? 0.04 : 0.0;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - 0.02, y, fh, u.col, { top: cc.wc(rgb('#6a6c70')) });
      const gw = u.w * 0.72;
      f.rbox(sb, u.m - gw / 2, u.v1 - 0.02, u.m + gw / 2, u.v1 - 0.012, y, 0.08, cc.wc(rgb('#6e7480')));
      for (let k = 1; k < 7; k++) fq(f, sb, u.m - gw / 2, u.m + gw / 2, y + k * 0.011, y + k * 0.011 + 0.0025, u.v1 - 0.0115, cc.wc(rgb('#8a909c')));
      f.rbox(sb, u.a, u.v0, u.b, u.v1 + o2, y + fh, fh, shade(u.col, 0.97), { top: cc.wc(rgb('#6a6c70')) });
      fq(f, sb, u.a + 0.01, u.b - 0.01, y + fh + 0.01, y + 2 * fh - 0.01, u.v1 + o2 + 0.003, cc.wc(rgb('#b88a58')));
      windowRows(f, u.a + 0.02, u.v0, u.b - 0.02, u.v1 + o2, 0, [y + fh + 0.024], cc.seed + u.i, { bays: 2, wFrac: 0.7, winH: 0.05, lit: cc.lit, col: rgb('#4a6074') });
      f.rbox(sb, u.a + 0.03, u.v0, u.b - 0.03, u.v1 - 0.05, y + 2 * fh, fh, u.col, { top: cc.wc(rgb('#8a8c90')) });
      windowRows(f, u.a + 0.03, u.v0, u.b - 0.03, u.v1 - 0.05, 0, [y + 2 * fh + 0.022], cc.seed + u.i * 3, { bays: 2, wFrac: 0.75, winH: 0.056, lit: cc.lit, col: rgb('#4a6074') });
      const top = y + 3 * fh;
      f.rbox(sb, u.a + 0.03, u.v0, u.b - 0.03, u.v1 - 0.05, top, 0.006, cc.wc(rgb('#e8e4da')));
      f.rbox(f.b.g, u.a + 0.034, u.v1 - 0.09, u.b - 0.034, u.v1 - 0.086, top + 0.006, 0.026, dayRoofGlass(cc));
      for (const x of [u.a + 0.05, u.b - 0.058]) f.rbox(f.b.m, x, u.v0 + 0.06, x + 0.008, u.v0 + 0.068, top + 0.006, 0.05, cc.wc(rgb('#3c424a')));
      f.rbox(f.b.m, u.a + 0.05, u.v0 + 0.06, u.b - 0.05, u.v0 + 0.068, top + 0.056, 0.006, cc.wc(rgb('#e8e4da')));
      if (u.i < u.n - 1) {
        const px = u.b + 0.035;
        f.cyl(sb, px, Y0, u.v1 + 0.02, 0.006, 0.14, cc.wc(rgb('#8a6a4a')), 5, 0.005);
        f.dome(sb, px, Y0 + 0.14, u.v1 + 0.02, 0.035, cc.wc(rgb('#4f8a3c')), 8, 3, 0.55);
      }
      lantern(cc, u.a + 0.018, u.v1 - 0.01, y + 0.06);
      for (const wy of [y + 0.03, y + fh + 0.026, y + 2 * fh + 0.024]) wallWindows(lot, u.m, u.v0, 0, -1, -u.w * 0.4, u.w * 0.4, 2, wy, 0.042, 0.044);
      detail(f, () => {
        f.box(sb, u.m + u.w * 0.12, top + 0.006, u.v0 + 0.13, 0.05, 0.028, 0.038, cc.wc(rgb('#c9ccd0')), { top: cc.wc(rgb('#8a9096')) });
        f.face(sb, u.m, u.v1 + o2, 0, 1, -u.w * 0.42, u.w * 0.42, y + fh - 0.006, y + fh + 0.006, cc.wc(rgb('#e8e4da')), 0, 0.006);
      });
    },
  });
}

// Melbourne infill townhouses: charcoal and red brick ground floors with timber batten screens, a cantilevered upper
// box in zinc or timber over the entry, a skillion roof sloping to the street, planter boxes and a rooftop pergola.
function buildInfill(lot: Lot): void {
  const c = mk(lot, 30);
  const { f } = c;
  const sb = f.b.s;
  row(c, {
    ground: rgb('#a8a49a'), unitW: 0.42, weights: [1, 1.1, 0.9], v0f: -0.82, v1f: 0.2, inset: 0.025,
    floors: () => 2,
    palette: [rgb('#7e5a50'), rgb('#6c7078'), rgb('#8a6a58')],
    trim: rgb('#d8d4c8'), base: 0, fh: 0.1,
    body: (cc, u) => {
      const y = Y0;
      const cant = u.i % 2 ? 0.05 : 0.03;
      f.rbox(sb, u.a, u.v0, u.b, u.v1 - 0.03, y, 0.1, u.col, { top: cc.wc(rgb('#5a5e64')) });
      const sx0 = u.i % 2 ? u.a + 0.03 : u.m, sx1 = u.i % 2 ? u.m : u.b - 0.03;
      f.rbox(sb, sx0, u.v1 - 0.03, sx1, u.v1 - 0.02, y, 0.085, cc.wc(rgb('#b88a5a')));
      for (let k = 0; k < 8; k++) {
        const x = sx0 + 0.008 + k * ((sx1 - sx0 - 0.016) / 7);
        fq(f, sb, x - 0.003, x + 0.003, y + 0.004, y + 0.081, u.v1 - 0.0165, cc.wc(rgb('#8a6038')));
      }
      const y1 = y + 0.1;
      const upper = u.i % 2 ? cc.wc(rgb('#9ca4ac')) : cc.wc(rgb('#c09a6a'));
      f.rbox(sb, u.a, u.v0, u.b, u.v1 + cant, y1, 0.105, upper, { top: cc.wc(rgb('#6e747a')) });
      windowRows(f, u.a + 0.03, u.v0, u.b - 0.03, u.v1 + cant, 0, [y1 + 0.024], cc.seed + u.i, { bays: 2, wFrac: 0.78, winH: 0.06, lit: cc.lit, col: rgb('#506a7e'), mullion: rgb('#3c424a') });
      detail(f, () => {
        for (let k = 1; k < 10; k++) {
          const x = u.a + k * (u.w / 10);
          fq(f, sb, x - 0.0025, x + 0.0025, y1 + 0.006, y1 + 0.1, u.v1 + cant + 0.0065, shade(upper, 0.78));
        }
        f.rbox(sb, u.a + 0.02, u.v1 + 0.0, u.a + 0.08, u.v1 + 0.026, y, 0.016, cc.wc(rgb('#6e5a48')), { top: cc.wc(LEAF) });
      });
      const top = y1 + 0.105;
      const vOut = u.v1 + cant + 0.012;
      const sloped = (t0: number, t1: number, col: RGB, lift = 0): void => {
        const yA = top + 0.07 * (1 - t0) + lift, yB = top + 0.07 * (1 - t1) + lift;
        const vA = u.v0 + (vOut - u.v0) * t0, vB = u.v0 + (vOut - u.v0) * t1;
        f.quad(sb, [u.a, yA, vA], [u.a, yB, vB], [u.b, yB, vB], [u.b, yA, vA], col);
      };
      const zinc = cc.wc(rgb(u.i % 2 ? '#3c4650' : '#4a3f3a'));
      sloped(0, 0.4, zinc);
      sloped(0.6, 1, zinc);
      // a long roof-light between the two runs
      const yAt = (t: number): number => top + 0.07 * (1 - t);
      const vAt = (t: number): number => u.v0 + (vOut - u.v0) * t;
      f.quad(f.b.g, [u.a + 0.03, yAt(0.4), vAt(0.4)], [u.a + 0.03, yAt(0.6), vAt(0.6)], [u.b - 0.03, yAt(0.6), vAt(0.6)], [u.b - 0.03, yAt(0.4), vAt(0.4)], dayRoofGlass(cc));
      detail(f, () => {
        // standing-seam ribs along the fall
        for (let k = 1; k < 12; k++) {
          const x = u.a + k * (u.w / 12);
          for (const [t0, t1] of [[0, 0.4], [0.6, 1]] as const) {
            const yA = top + 0.07 * (1 - t0) + 0.003, yB = top + 0.07 * (1 - t1) + 0.003;
            const vA = u.v0 + (vOut - u.v0) * t0, vB = u.v0 + (vOut - u.v0) * t1;
            f.quad(sb, [x - 0.0016, yA, vA], [x - 0.0016, yB, vB], [x + 0.0016, yB, vB], [x + 0.0016, yA, vA], shade(zinc, 1.45));
          }
        }
      });
      f.tri(sb, [u.b, top, u.v1 + cant + 0.012], [u.b, top, u.v0], [u.b, top + 0.07, u.v0], upper);
      f.tri(sb, [u.a, top, u.v0], [u.a, top, u.v1 + cant + 0.012], [u.a, top + 0.07, u.v0], upper);
      f.rbox(f.b.m, u.a + 0.03, u.v0 + 0.03, u.a + 0.036, u.v0 + 0.036, top + 0.07, 0.03, cc.wc(rgb('#3c424a')));
      lantern(cc, sx0 - 0.014, u.v1 - 0.01, y + 0.06);
    },
  });
}

// CLT timber rowhouses: blond cross-laminated timber panels with visible joints, big glazed fronts with timber
// sun-screens, deep timber balconies, sedum roofs inside a timber upstand and a stair penthouse.
function buildClt(lot: Lot): void {
  const c = mk(lot, 31);
  const { f } = c;
  const sb = f.b.s;
  const joint = c.wc(rgb('#a07a4a'));
  row(c, {
    ground: rgb('#aeb09c'), unitW: 0.36, weights: [1, 1.1, 0.9], v0f: -0.82, v1f: 0.2,
    floors: (_i, _n, r) => (r > 0.6 ? 4 : 3),
    palette: [rgb('#dcb682'), rgb('#d0a674'), rgb('#e2c394')],
    trim: rgb('#f0e6cc'), base: 0.022, baseCol: rgb('#bdbab0'), fh: 0.098,
    win: { h: 0.07, w: 0.8, bays: () => 2, col: rgb('#5a7488') },
    door: { w: 0.046, h: 0.072, col: rgb('#4f7a5a'), frame: rgb('#f0e6cc'), steps: 1, pos: (u) => (u.i % 2 ? 0.76 : 0.24) },
    roof: (cc, u) => {
      detail(f, () => {
        for (let k = 1; k < 6; k++) {
          const x = u.a + k * (u.w / 6);
          fq(f, sb, x - 0.0018, x + 0.0018, u.y, u.top, u.v1 + 0.0026, joint);
        }
      });
      const by = u.y + u.fh * 1 + 0.004;
      f.rbox(sb, u.a + 0.02, u.v1, u.m + 0.03, u.v1 + 0.05, by, 0.008, cc.wc(rgb('#b88e5a')), { top: cc.wc(rgb('#c9a06a')) });
      detail(f, () => {
        for (const x of [u.a + 0.026, u.m + 0.024]) f.box(sb, x, Y0 + 0.022, u.v1 + 0.044, 0.008, by - Y0 - 0.022, 0.008, cc.wc(rgb('#b88e5a')));
        f.rbox(f.b.g, u.a + 0.02, u.v1 + 0.046, u.m + 0.03, u.v1 + 0.05, by + 0.008, 0.026, dayGlassTint(cc.wc(rgb('#9cc2d4')), WARM_LIT, cc.lit > 0 && !cc.boarded, 0.15));
      });
      f.rbox(sb, u.a - 0.002, u.v0 + 0.002, u.b + 0.002, u.v1 + 0.002, u.top, 0.022, cc.wc(rgb('#c9a06a')), { top: cc.wc(rgb('#e4c492')) });
      f.rbox(sb, u.a + 0.012, u.v0 + 0.012, u.b - 0.012, u.v1 - 0.012, u.top + 0.012, 0.012, cc.wc(rgb('#5f9a52')), { top: cc.wc(rgb('#6aa65a')) });
      f.rbox(sb, u.b - 0.09, u.v0 + 0.04, u.b - 0.03, u.v0 + 0.12, u.top + 0.024, 0.06, cc.wc(rgb('#cfa670')), { top: cc.wc(rgb('#a07a4a')) });
    },
  });
}

// Solar sawtooth row: pale rendered houses under a sawtooth roof of tilted PV panels (glass faces toward the street)
// with north-light glazing at the back of every tooth, plus a rainwater tank and a coloured front door.
function buildSolarRow(lot: Lot): void {
  const c = mk(lot, 32);
  const { f } = c;
  const sb = f.b.s;
  const pv = c.wc(c.lit > 0 ? mix(rgb('#2f4a78'), rgb('#ffe19c'), 0.05) : rgb('#2f4a78'));
  row(c, {
    ground: rgb('#b0ae9e'), unitW: 0.34, weights: [1, 1.1, 0.9], v0f: -0.82, v1f: 0.22,
    floors: (_i, _n, r) => (r > 0.5 ? 3 : 2),
    palette: [rgb('#eeebe0'), rgb('#e2ddd0'), rgb('#f0e6d2'), rgb('#dfe4e0')],
    trim: rgb('#f6f4ee'), base: 0.022, baseCol: rgb('#a8a698'), fh: 0.1,
    win: { h: 0.058, w: 0.6, bays: () => 2, col: rgb('#52687a') },
    door: { w: 0.046, h: 0.072, col: rgb('#e0a02f'), frame: rgb('#f6f4ee'), steps: 1, pos: (u) => (u.i % 2 ? 0.74 : 0.26) },
    roof: (cc, u) => {
      const teeth = 3, h = 0.06;
      const depth = (u.v1 - u.v0 - 0.01) / teeth;
      f.rbox(sb, u.a - 0.002, u.v1 - 0.012, u.b + 0.002, u.v1 + 0.004, u.top, 0.016, cc.wc(rgb('#f6f4ee')));
      for (let k = 0; k < teeth; k++) {
        const va = u.v0 + k * depth, vb = va + depth;
        const y = u.top + 0.016;
        f.quad(f.b.g, [u.a + 0.004, y + h, va], [u.a + 0.004, y, vb], [u.b - 0.004, y, vb], [u.b - 0.004, y + h, va], shade(pv, 0.95 + 0.04 * (k % 2)));
        f.face(f.b.g, (u.a + u.b) / 2, va, 0, -1, -(u.b - u.a) / 2 + 0.004, (u.b - u.a) / 2 - 0.004, y, y + h, dayGlassTint(cc.wc(rgb('#a6c8d6')), WARM_LIT, cc.lit > 0 && !cc.boarded, 0.15), cc.lit > 0 && !cc.boarded ? 0.35 : 0, 0);
        f.tri(sb, [u.b - 0.004, y, vb], [u.b - 0.004, y, va], [u.b - 0.004, y + h, va], cc.wc(rgb('#e2ddd0')));
        f.tri(sb, [u.a + 0.004, y, va], [u.a + 0.004, y, vb], [u.a + 0.004, y + h, va], cc.wc(rgb('#e2ddd0')));
      }
      f.cyl(sb, u.b - 0.03, Y0, u.v0 + 0.03, 0.018, 0.08, cc.wc(rgb('#7e8a92')), 8, 0.018, cc.wc(rgb('#a8b2b8')));
      detail(f, () => {
        if (!cc.boarded) shrub(f, u.doorU > u.m ? u.a + 0.04 : u.b - 0.04, u.v1 + 0.06, 0.015, LEAF, 0.026, Y0);
      });
    },
  });
}

// Green-wall row: three-storey fronts clothed in modular living walls on steel trellis with planted floor-edge
// troughs, window cut-outs, a sedum roof inside a bright parapet, a cistern and tree pits at the kerb.
function buildGreenWall(lot: Lot): void {
  const c = mk(lot, 33);
  const { f } = c;
  const sb = f.b.s;
  const greens = [rgb('#2f8f2a'), rgb('#45a02f'), rgb('#2a7a35'), rgb('#5aa83a'), rgb('#3a9a3a')];
  row(c, {
    ground: rgb('#b0b0a4'), unitW: 0.36, weights: [1, 1.1, 0.9], v0f: -0.82, v1f: 0.22,
    floors: (_i, _n, r) => (r > 0.5 ? 4 : 3),
    palette: [rgb('#3f8f2f'), rgb('#4a9a35'), rgb('#3a8a40')],
    trim: rgb('#f2f0e6'), base: 0.022, baseCol: rgb('#a8a69a'), fh: 0.098,
    win: { h: 0.056, w: 0.5, bays: () => 2, col: rgb('#506a7a') },
    door: { w: 0.046, h: 0.072, col: rgb('#d8d4c8'), frame: rgb('#f2f0e6'), steps: 1, pos: (u) => (u.i % 2 ? 0.76 : 0.24) },
    roof: (cc, u) => {
      detail(f, () => {
        for (let k = 1; k < u.fl; k++) {
          const yb = u.y + k * u.fh - 0.03;
          for (let q = 0; q < 6; q++) {
            const x0 = u.a + 0.01 + q * ((u.w - 0.02) / 6);
            const g = greens[(q + k + u.i) % greens.length];
            fq(f, sb, x0 + 0.002, x0 + (u.w - 0.02) / 6 - 0.002, yb, yb + 0.03, u.v1 + 0.0065, cc.wc(shade(g, 0.9 + 0.12 * hash01(cc.seed + q, k, 3383))));
          }
          f.rbox(sb, u.a + 0.006, u.v1 + 0.004, u.b - 0.006, u.v1 + 0.026, yb - 0.006, 0.012, cc.wc(rgb('#6e5a48')), { top: cc.wc(greens[k % greens.length]) });
        }
        flowerPatch(f, u.m, u.v1 + 0.075, 0.03, rgb('#e8708a'), LEAF, Y0);
      });
      // living-wall columns up the front (solid, so they stay visible from far away)
      for (const [x0, x1] of [[u.a + 0.008, u.a + 0.036], [u.m - 0.026, u.m + 0.026], [u.b - 0.036, u.b - 0.008]] as const) {
        fq(f, sb, x0, x1, u.y + 0.014, u.top - 0.01, u.v1 + 0.0035, cc.wc(greens[(u.i + Math.abs(Math.round(x0 * 40))) % greens.length]));
      }
      // bright parapet, then a sedum roof deck with planters and a vent
      f.rbox(sb, u.a + 0.001, u.v1 - 0.012, u.b - 0.001, u.v1 + 0.002, u.top, 0.034, cc.wc(rgb('#f2f0e6')), { top: cc.wc(rgb('#ffffff')) });
      f.rbox(sb, u.a + 0.001, u.v0 + 0.003, u.b - 0.001, u.v0 + 0.015, u.top, 0.034, cc.wc(rgb('#f2f0e6')), { top: cc.wc(rgb('#ffffff')) });
      deck(f, u.a + 0.001, u.v0 + 0.015, u.b - 0.001, u.v1 - 0.012, u.top + 0.02, cc.wc(rgb('#4aa83a')));
      f.rbox(sb, u.a + 0.03, u.v0 + 0.08, u.b - 0.03, u.v0 + 0.15, u.top + 0.02, 0.014, cc.wc(rgb('#2a7a35')), { top: cc.wc(rgb('#6bc04a')) });
      f.rbox(sb, u.a + 0.03, u.v1 - 0.1, u.m - 0.01, u.v1 - 0.04, u.top + 0.02, 0.012, cc.wc(rgb('#7a5a3a')), { top: cc.wc(rgb('#8fcf5a')) });
      f.cyl(sb, u.b - 0.05, u.top + 0.02, u.v0 + 0.05, 0.022, 0.05, cc.wc(rgb('#c8d2d6')), 8, 0.022, cc.wc(rgb('#e4ecee')));
      shrub(f, u.m, u.v1 + 0.13, 0.016, LEAF_DARK, 0.04, Y0);
    },
  });
}

// Modular prefab row: factory-built boxes in orange, blue, yellow and green stacked with offsets and visible seams
// and corrugated cladding, a stair core, rooftop PV rails and a site crane setting the last module.
function buildModular(lot: Lot): void {
  const c = mk(lot, 34);
  const { f } = c;
  const sb = f.b.s;
  const cols = [rgb('#e0873a'), rgb('#3f8cc0'), rgb('#e8c84a'), rgb('#6aa86a'), rgb('#cf5a52')];
  row(c, {
    ground: rgb('#a6a69c'), unitW: 0.36, weights: [1, 1, 1], v0f: -0.82, v1f: 0.22,
    floors: () => 3,
    palette: cols,
    trim: rgb('#e8e8e2'), base: 0.016, baseCol: rgb('#8e8e88'), fh: 0.095,
    body: (cc, u) => {
      const y = Y0 + 0.016;
      for (let k = 0; k < 3; k++) {
        const col = cc.wc(cols[(u.i + k * 2 + Math.floor(cc.rr(7) * 5)) % 5]);
        const off = k === 1 ? (u.i % 2 ? 0.03 : -0.03) : 0;
        const a = u.a + Math.max(0, off), b = u.b + Math.min(0, off);
        const vf = u.v1 + (k === 2 ? -0.05 : 0);
        f.rbox(sb, a, u.v0, b, vf, y + k * u.fh, u.fh - 0.004, col, { top: cc.wc(rgb('#8a8c8e')) });
        windowRows(f, a, u.v0, b, vf, 0, [y + k * u.fh + 0.022], cc.seed + u.i * 4 + k, { bays: 2, wFrac: 0.55, winH: 0.052, lit: cc.lit, col: rgb('#47607a'), sill: rgb('#e8e8e2') });
        detail(f, () => {
          for (let q = 1; q < 8; q++) {
            const x = a + (q * (b - a)) / 8;
            fq(f, sb, x - 0.0015, x + 0.0015, y + k * u.fh + 0.006, y + k * u.fh + u.fh - 0.01, vf + 0.0026, shade(col, 0.84));
          }
        });
        f.rbox(sb, a - 0.0, u.v0, b, vf + 0.004, y + k * u.fh + u.fh - 0.004, 0.004, cc.wc(rgb('#5a5e62')));
      }
      const top = y + 3 * u.fh;
      detail(f, () => {
        for (let q = 0; q < 3; q++) f.rbox(f.b.g, u.a + 0.03, u.v0 + 0.04 + q * 0.06, u.b - 0.03, u.v0 + 0.08 + q * 0.06, top + 0.004 + q * 0.004, 0.006, dayRoofGlass(cc));
      });
      const dc = u.doorU;
      f.rbox(sb, dc - 0.02, u.v1 + 0.002, dc + 0.02, u.v1 + 0.008, y, 0.07, cc.wc(rgb('#f2f0ea')));
      lantern(cc, dc + 0.034, u.v1 + 0.01, y + 0.06);
      if (u.i === u.n - 1) {
        f.rbox(f.b.m, u.b - 0.05, u.v0 + 0.03, u.b - 0.042, u.v0 + 0.038, top, 0.1, cc.wc(rgb('#e8b830')));
        f.rbox(f.b.m, u.b - 0.14, u.v0 + 0.03, u.b - 0.04, u.v0 + 0.038, top + 0.1, 0.008, cc.wc(rgb('#e8b830')));
        f.rbox(sb, u.b - 0.15, u.v0 + 0.02, u.b - 0.11, u.v0 + 0.06, top + 0.06, 0.036, cc.wc(rgb('#e0873a')));
      }
    },
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Catalog                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  lubeck_hanseatic_gables: 'barrel cart crates bench',
  york_jettied_shambles: 'barrel sign crates pots',
  delhi_haveli_row: 'urn pots cart bench',
  bergen_bryggen_timber: 'barrel crates fish bench',
  kyoto_nagaya_lattice: 'pots bike bench topiary',
  lyon_traboule_ochre: 'pots bench bike cafe',
  prague_baroque_burgher: 'lamp bench planter cafe',
  tallinn_merchant_row: 'barrel lamp bench cart',
  valletta_gallarija_row: 'pots bench urn lamp',
  rothenburg_fachwerk_row: 'well flowers barrel bench',
  edinburgh_royal_mile_land: 'bins lamp bollards bench',
  bern_arcade_lauben_row: 'cafe flowers bike pump',
  philadelphia_trinity_row: 'bins pots bench bike',
  baltimore_marble_stoop_row: 'pots bins bench bike lamp',
  bokaap_stoep_row: 'pots bench bins urn',
  melbourne_iron_lace_terrace: 'flowers mail bins pots',
  edinburgh_new_town_terrace: 'lamp bollards topiary bins',
  bath_crescent_segment: 'lamp topiary bench bollards',
  dc_queen_anne_turret_row: 'flowers lamp bench bike',
  georgetown_federal_row: 'topiary lamp bins bench',
  brussels_art_nouveau_house: 'lamp planter bike',
  riga_art_nouveau_row: 'lamp bench planter bollards',
  vienna_biedermeier_row: 'lamp cafe planter bench',
  quebec_stone_dormer_row: 'barrel lamp flowers bench',
  brutalist_stacked_maisonettes: 'planter bike bins rack',
  london_mews_modern: 'planter bike bins pots rack',
  berlin_baugruppe_row: 'rack veg bench sandbox bins',
  vancouver_laneway_lot: 'veg bike bins bbq swing',
  seoul_dagagu_pilotis: 'vending bike bins pots',
  la_small_lot_homes: 'bins planter bike bbq rocks',
  melbourne_skillion_infill: 'bins bike planter veg butt',
  clt_timber_rowhouses: 'veg rack bench butt picnic',
  solar_sawtooth_row: 'rack veg planter bins',
  green_wall_row: 'planter bench rack veg',
  modular_prefab_row: 'bins bike planter picnic',
};

export const RES_TOWNHOUSES_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  // Age I (12)
  { id: 'lubeck_hanseatic_gables', label: 'Lubeck Brick Stepped-Gable Merchant Houses', style: 'Hanseatic Brick Gothic', fn: buildLubeck, structures: ['townhouse'], minEra: 1 },
  { id: 'york_jettied_shambles', label: 'York Jettied Timber Row', style: 'Medieval Jettied Lane', fn: buildYork, structures: ['townhouse'], minEra: 1 },
  { id: 'delhi_haveli_row', label: 'Old Delhi Sandstone Haveli Row', style: 'Mughal Haveli', fn: buildHaveli, structures: ['townhouse'], minEra: 1 },
  { id: 'bergen_bryggen_timber', label: 'Bergen Bryggen Gabled Timber Row', style: 'Norwegian Wharf Timber', fn: buildBryggen, structures: ['townhouse'], minEra: 1 },
  { id: 'kyoto_nagaya_lattice', label: 'Kyoto Lattice-Front Nagaya Row', style: 'Japanese Nagaya', fn: buildNagaya, structures: ['townhouse'], minEra: 1 },
  { id: 'lyon_traboule_ochre', label: 'Lyon Traboule Ochre Tenements', style: 'Lyonnais Renaissance', fn: buildLyon, structures: ['townhouse'], minEra: 1 },
  { id: 'prague_baroque_burgher', label: 'Prague Baroque Burgher Houses', style: 'Bohemian Baroque', fn: buildPrague, structures: ['townhouse'], minEra: 1 },
  { id: 'tallinn_merchant_row', label: 'Tallinn Merchant Row with Wall Tower', style: 'Baltic Hanseatic', fn: buildTallinn, structures: ['townhouse'], minEra: 1 },
  { id: 'valletta_gallarija_row', label: 'Valletta Gallarija Balcony Row', style: 'Maltese Baroque', fn: buildValletta, structures: ['townhouse'], minEra: 1 },
  { id: 'rothenburg_fachwerk_row', label: 'Rothenburg Half-Timber Dormer Row', style: 'Franconian Fachwerk', fn: buildRothenburg, structures: ['townhouse'], minEra: 1 },
  { id: 'edinburgh_royal_mile_land', label: 'Edinburgh Royal Mile Crow-Step Tenements', style: 'Scots Baronial Land', fn: buildRoyalMile, structures: ['townhouse'], minEra: 1 },
  { id: 'bern_arcade_lauben_row', label: 'Bern Sandstone Arcade Row', style: 'Swiss Lauben Arcade', fn: buildBern, structures: ['townhouse'], minEra: 1 },
  // Age II (12)
  { id: 'philadelphia_trinity_row', label: 'Philadelphia Trinity Brick Row', style: 'Philadelphia Trinity', fn: buildTrinity, structures: ['townhouse'], minEra: 2 },
  { id: 'baltimore_marble_stoop_row', label: 'Baltimore Marble-Stoop Mansard Row', style: 'Baltimore Rowhouse', fn: buildBaltimore, structures: ['townhouse'], minEra: 2 },
  { id: 'bokaap_stoep_row', label: 'Cape Town Bo-Kaap Stoep Row', style: 'Cape Georgian', fn: buildBoKaap, structures: ['townhouse'], minEra: 2 },
  { id: 'melbourne_iron_lace_terrace', label: 'Melbourne Iron-Lace Verandah Terrace', style: 'Victorian Terrace', fn: buildMelbourne, structures: ['townhouse'], minEra: 2 },
  { id: 'edinburgh_new_town_terrace', label: 'Edinburgh New Town Palace-Front Terrace', style: 'Scottish Georgian', fn: buildNewTown, structures: ['townhouse'], minEra: 2 },
  { id: 'bath_crescent_segment', label: 'Bath Curved Honey-Stone Crescent', style: 'Palladian Crescent', fn: buildCrescent, structures: ['townhouse'], minEra: 3 },
  { id: 'dc_queen_anne_turret_row', label: 'Washington Queen Anne Turret Row', style: 'Victorian Queen Anne', fn: buildDcTurret, structures: ['townhouse'], minEra: 3 },
  { id: 'georgetown_federal_row', label: 'Georgetown Federal Brick Row', style: 'American Federal', fn: buildGeorgetown, structures: ['townhouse'], minEra: 2 },
  { id: 'brussels_art_nouveau_house', label: 'Brussels Art Nouveau Bow-Bay Houses', style: 'Belgian Art Nouveau', fn: buildBrussels, structures: ['townhouse'], minEra: 3 },
  { id: 'riga_art_nouveau_row', label: 'Riga Art Nouveau Crown-Gable Row', style: 'Latvian Jugendstil', fn: buildRiga, structures: ['townhouse'], minEra: 3 },
  { id: 'vienna_biedermeier_row', label: 'Vienna Biedermeier Carriage-Arch Row', style: 'Viennese Biedermeier', fn: buildVienna, structures: ['townhouse'], minEra: 2 },
  { id: 'quebec_stone_dormer_row', label: 'Quebec Fieldstone Bell-Roof Row', style: 'Quebecois Vernacular', fn: buildQuebec, structures: ['townhouse'], minEra: 2 },
  // Age III (11)
  { id: 'brutalist_stacked_maisonettes', label: 'Brutalist Stepped Concrete Maisonettes', style: 'Brutalist Housing', fn: buildBrutalist, structures: ['townhouse'], minEra: 4 },
  { id: 'london_mews_modern', label: 'London Modern Brick Mews House', style: 'Contemporary Mews', fn: buildMews, structures: ['townhouse'], minEra: 4 },
  { id: 'berlin_baugruppe_row', label: 'Berlin Baugruppe Co-Housing Row', style: 'German Co-Housing', fn: buildBaugruppe, structures: ['townhouse'], minEra: 4 },
  { id: 'vancouver_laneway_lot', label: 'Vancouver Craftsman and Laneway House', style: 'Pacific Laneway Infill', fn: buildLaneway, structures: ['townhouse'], minEra: 4 },
  { id: 'seoul_dagagu_pilotis', label: 'Seoul Dagagu Pilotis Multi-Household Row', style: 'Korean Dagagu', fn: buildDagagu, structures: ['townhouse'], minEra: 4 },
  { id: 'la_small_lot_homes', label: 'Los Angeles Small-Lot Stucco Homes', style: 'California Small-Lot', fn: buildSmallLot, structures: ['townhouse'], minEra: 4 },
  { id: 'melbourne_skillion_infill', label: 'Melbourne Skillion Batten Infill', style: 'Australian Contemporary Infill', fn: buildInfill, structures: ['townhouse'], minEra: 5 },
  { id: 'clt_timber_rowhouses', label: 'Mass-Timber CLT Rowhouses', style: 'Mass Timber Housing', fn: buildClt, structures: ['townhouse'], minEra: 5 },
  { id: 'solar_sawtooth_row', label: 'Solar Sawtooth PV Row', style: 'Solar Housing', fn: buildSolarRow, structures: ['townhouse'], minEra: 5 },
  { id: 'green_wall_row', label: 'Living Green-Wall Rowhouses', style: 'Biophilic Housing', fn: buildGreenWall, structures: ['townhouse'], minEra: 5 },
  { id: 'modular_prefab_row', label: 'Modular Prefab Stacked Row', style: 'Modular Housing', fn: buildModular, structures: ['townhouse'], minEra: 5 },
], YARDS);
