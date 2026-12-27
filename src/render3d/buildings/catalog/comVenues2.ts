/**
 * 43 more shops, eateries and bars. Registered via this file's COM_VENUES2_CATALOG array.
 * Random salt band: 5100-5149.
 *
 * The first part of the file is a small parts kit (wall sides, shopfronts, awnings, glass roofs, props) that
 * comOffices3.ts also uses; every building composes its own massing from those parts. Light follows the catalog rules:
 * nothing emissive on a dark lot, day glass through `dayGlassTint`, windows 0.12-0.88, neon 0.9-2.0, lamps 2.5+.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  barrelRibU,
  barrelRibV,
  bench,
  car,
  detail,
  hash01,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  smokePuffs,
  weatherCol,
  windowRows,
  type Frame,
  type Lot,
  type PitchedRoofOpts,
} from '../kit.ts';
import { stratifiedIndex } from '../spatialVariety.ts';
import {
  COOL_LIT,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitStrut,
  rectRing,
  regularRing,
  type Pt2,
} from '../world/shared.ts';
import { doorTrimAt, dressed, winTrim, type WinTrimOpts } from './resTrim.ts';

/* ------------------------------------------------------------------------------------------ */
/* Parts kit                                                                                    */
/* ------------------------------------------------------------------------------------------ */
/** Top of the paved lot base. */
export const G = 0.008;
/** Upper storey height. */
export const FH = 0.112;

export interface C {
  lot: Lot;
  f: Frame;
  /** Usable half extents of the lot. */
  U: number;
  V: number;
  /** 1, 2 or 3 tiles across. */
  z: number;
  /** Size of props and signature features: 1, 1.5, 1.9. */
  s: number;
  lit: number;
  on: boolean;
  boarded: boolean;
  seed: number;
}
/** Local rectangle u0, v0, u1, v1. */
export type R = [number, number, number, number];

export function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const z = Math.max(1, Math.min(3, Math.round(Math.min(lot.hu, lot.hv) * 2)));
  return {
    lot, f: lot.f, U: lot.hu - 0.03, V: lot.hv - 0.03, z, s: [1, 1.5, 1.9][z - 1], lit, on: lit > 0, boarded,
    seed: lot.tx * prime + lot.ty * 37 + prime,
  };
}
/** Weathered colour. */
export const K = (c: C, hex: string): RGB => weatherCol(c.lot, rgb(hex));
/** Rectangle from fractions of the usable lot. */
export const rc = (c: C, a: number, b: number, d: number, e: number): R => [a * c.U, b * c.V, d * c.U, e * c.V];
export const grow = (r: R, d: number): R => [r[0] - d, r[1] - d, r[2] + d, r[3] + d];
/** Floors: one more on lots of four tiles and up. */
export const fl = (c: C, n: number): number => n + (c.z > 1 ? 1 : 0);
/** Anti-clustered pick for prop colours. */
export function pk<T>(c: C, arr: readonly T[], i: number, salt: number): T {
  return arr[stratifiedIndex(c.lot.tx + i, c.lot.ty, arr.length, salt)];
}

export function ground(c: C, hex: string): void {
  pad(c.f, -c.U - 0.01, -c.V - 0.01, c.U + 0.01, c.V + 0.01, K(c, hex), 0, G);
}
/** Flat paving or planting `n` thin steps above the base (overlapping patches need different `n`). */
export function patch(c: C, r: R, hex: string, n = 1): void {
  c.f.flat(c.f.b.s, r[0], r[1], r[2], r[3], G + n * 0.0025, K(c, hex));
}
export function bx(c: C, r: R, y: number, h: number, hex: string, top?: string): number {
  c.f.rbox(c.f.b.s, r[0], r[1], r[2], r[3], y, h, K(c, hex), top ? { top: K(c, top) } : {});
  return y + h;
}
export function mbx(c: C, r: R, y: number, h: number, hex: string): number {
  c.f.rbox(c.f.b.m, r[0], r[1], r[2], r[3], y, h, K(c, hex));
  return y + h;
}
export function cyl(c: C, u: number, v: number, y: number, r: number, h: number, hex: string, topR = r, seg = 10, cap?: string): number {
  c.f.cyl(c.f.b.s, u, y, v, r, h, K(c, hex), seg, topR, cap ? K(c, cap) : undefined);
  return y + h;
}
export function mcyl(c: C, u: number, v: number, y: number, r: number, h: number, hex: string, topR = r, seg = 10): number {
  c.f.cyl(c.f.b.m, u, y, v, r, h, K(c, hex), seg, topR);
  return y + h;
}
export function strut(c: C, a: V3, b: V3, th: number, hex: string, metal = false): void {
  emitStrut(c.f, metal ? c.f.b.m : c.f.b.s, a, b, th, K(c, hex));
}

/** One wall of a rectangle: 0 front (+v), 1 right (+u), 2 back, 3 left. `t` runs left to right seen from outside. */
export interface S { cu: number; cv: number; nu: number; nv: number; hw: number }
export function side(r: R, d: number): S {
  const um = (r[0] + r[2]) / 2, vm = (r[1] + r[3]) / 2;
  const hu = (r[2] - r[0]) / 2, hv = (r[3] - r[1]) / 2;
  if (d === 0) return { cu: um, cv: r[3], nu: 0, nv: 1, hw: hu };
  if (d === 1) return { cu: r[2], cv: vm, nu: 1, nv: 0, hw: hv };
  if (d === 2) return { cu: um, cv: r[1], nu: 0, nv: -1, hw: hu };
  return { cu: r[0], cv: vm, nu: -1, nv: 0, hw: hv };
}
/** Point `out` in front of a wall. */
export const at = (w: S, t: number, out: number, y: number): V3 => [w.cu + w.nu * out + w.nv * t, y, w.cv + w.nv * out - w.nu * t];
export function fc(c: C, w: S, a: number, b: number, y0: number, y1: number, col: RGB, off = 0.005): void {
  c.f.face(c.f.b.s, w.cu, w.cv, w.nu, w.nv, a, b, y0, y1, col, 0, off);
}
/** Box standing on a wall, from `o0` to `o1` in front of it. */
export function sb(c: C, w: S, a: number, b: number, o0: number, o1: number, y: number, h: number, hex: string, top?: string, metal = false): void {
  const p = at(w, a, o0, 0), q = at(w, b, o1, 0);
  c.f.rbox(metal ? c.f.b.m : c.f.b.s, Math.min(p[0], q[0]), Math.min(p[2], q[2]), Math.max(p[0], q[0]), Math.max(p[2], q[2]), y, h, K(c, hex), top ? { top: K(c, top) } : {});
}
/** Window pane: dark by day, warm at night when powered. */
export function pane(c: C, w: S, a: number, b: number, y0: number, y1: number, hex = '#466074', e = 0.6, off = 0.005, trim?: WinTrimOpts): void {
  c.f.face(c.f.b.g, w.cu, w.cv, w.nu, w.nv, a, b, y0, y1, dayGlassTint(K(c, hex), e < 0.23 ? COOL_LIT : WARM_LIT, c.on, 0.15), c.on ? e : 0, off);
  winTrim(c.f, w.cu, w.cv, w.nu, w.nv, a, b, y0, y1, off, trim);
}
const SHOPFRONT: WinTrimOpts = { noSill: true, noLintel: true, noJambs: true };
/** Neon face (0.9-2.0); dull paint when unpowered. */
export function neon(c: C, w: S, a: number, b: number, y0: number, y1: number, hex: string, off = 0.012, e = 1.3): void {
  const col = rgb(hex);
  c.f.face(c.on ? c.f.b.e : c.f.b.s, w.cu, w.cv, w.nu, w.nv, a, b, y0, y1, c.on ? col : shade(col, 0.5), c.on ? e : 0, off);
}
/** Glowing solid lamp; dull when unpowered. */
export function lamp(c: C, u: number, v: number, y: number, su: number, sy: number, sv: number, hex = '#ffd890', e = 2.7): void {
  const col = rgb(hex);
  if (c.on) c.f.box(c.f.b.e, u, y, v, su, sy, sv, col, { e });
  else c.f.box(c.f.b.s, u, y, v, su, sy, sv, shade(col, 0.55));
}
/** Sign board with block lettering. */
export function sign(c: C, w: S, a: number, b: number, y0: number, y1: number, board: string, ink: string, off = 0.008, e = 1.2): void {
  fc(c, w, a, b, y0, y1, K(c, board), off);
  const n = Math.max(3, Math.round((b - a) / ((y1 - y0) * 0.95)));
  const m = (b - a) * 0.08, cell = (b - a - 2 * m) / n, h = y1 - y0;
  for (let i = 0; i < n; i++) {
    const p = a + m + i * cell;
    neon(c, w, p + cell * 0.16, p + cell * 0.84, y0 + h * 0.2, y1 - h * (i % 3 === 1 ? 0.36 : 0.2), ink, off + 0.004, e);
  }
}
export function disc(c: C, w: S, t: number, y: number, r: number, hex: string, off = 0.006, e = 0, seg = 14): void {
  const on = e > 0 && c.on;
  const col = e > 0 && !on ? shade(rgb(hex), 0.55) : K(c, hex);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    c.f.tri(on ? c.f.b.e : c.f.b.s, at(w, t, off, y), at(w, t + Math.cos(a0) * r, off, y + Math.sin(a0) * r), at(w, t + Math.cos(a1) * r, off, y + Math.sin(a1) * r), col, on ? e : 0);
  }
}
/** Round-headed opening: glass (e > 0) or a solid recess. */
export function arch(c: C, w: S, t: number, y0: number, hw: number, h: number, hex: string, e = 0, off = 0.005): void {
  const glass = e > 0;
  const bat = glass ? c.f.b.g : c.f.b.s;
  const col = glass ? dayGlassTint(K(c, hex), WARM_LIT, c.on, 0.15) : K(c, hex);
  const ee = glass && c.on ? e : 0;
  const ys = y0 + h - hw;
  c.f.quad(bat, at(w, t - hw, off, y0), at(w, t + hw, off, y0), at(w, t + hw, off, ys), at(w, t - hw, off, ys), col, ee);
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI, a1 = ((i + 1) / 6) * Math.PI;
    c.f.tri(bat, at(w, t, off, ys), at(w, t + Math.cos(a0) * hw, off, ys + Math.sin(a0) * hw), at(w, t + Math.cos(a1) * hw, off, ys + Math.sin(a1) * hw), col, ee);
  }
}
/** Row of `n` arches with a trim surround. */
export function arches(c: C, w: S, a: number, b: number, n: number, y0: number, h: number, trim: string, glass: string, e = 0.55): void {
  const cell = (b - a) / n;
  const hw = Math.min(cell * 0.34, h * 0.46);
  for (let i = 0; i < n; i++) {
    const t = a + (i + 0.5) * cell;
    arch(c, w, t, y0, hw + Math.min(0.012, cell * 0.08), h + 0.01, trim, 0, 0.004);
    arch(c, w, t, y0, hw, h, glass, e, 0.007);
  }
}
/** Sloping awning, plain or striped. */
export function awn(c: C, w: S, a: number, b: number, y: number, depth: number, hexA: string, hexB = hexA, drop = 0.024): void {
  if (c.boarded) return;
  const n = hexA === hexB ? 1 : Math.max(3, Math.round((b - a) / 0.045));
  for (let i = 0; i < n; i++) {
    const p = a + ((b - a) * i) / n, q = a + ((b - a) * (i + 1)) / n;
    const col = K(c, i % 2 ? hexB : hexA);
    c.f.quad(c.f.b.s, at(w, p, depth, y), at(w, q, depth, y), at(w, q, 0.006, y + drop), at(w, p, 0.006, y + drop), col);
    fc(c, w, p, q, y - 0.012, y, shade(col, 0.86), depth);
  }
}
export function door(c: C, w: S, t: number, y: number, hw: number, h: number, hex: string, frame = '#e8dcc0'): void {
  fc(c, w, t - hw - 0.008, t + hw + 0.008, y, y + h + 0.008, K(c, frame), 0.008);
  fc(c, w, t - hw, t + hw, y, y + h, K(c, hex), 0.0105);
  doorTrimAt(c.f, w.cu + w.nv * t, w.cv - w.nu * t, w.nu, w.nv, y, hw * 2, h, K(c, hex), 0.0105, { trim: K(c, frame) });
}
export interface ShopO { fas: string; fr?: string; gl?: string; dr?: string; ris?: string; ink?: string; n?: number; aw?: [string, string?]; awd?: number }
/** Shopfront across a wall: stall riser, glazing, posts, door, fascia, optional lettering and awning. */
export function shop(c: C, w: S, a: number, b: number, y: number, gh: number, o: ShopO): void {
  const n = o.n ?? Math.max(3, Math.round((b - a) / 0.15));
  const cell = (b - a) / n, dI = n >> 1;
  const y1 = y + gh - 0.034;
  for (let i = 0; i < n; i++) {
    const p = a + i * cell;
    if (i === dI) {
      fc(c, w, p + 0.008, p + cell - 0.008, y + 0.004, y1, K(c, o.dr ?? '#6b4630'), 0.006);
      const t = p + cell / 2;
      doorTrimAt(c.f, w.cu + w.nv * t, w.cv - w.nu * t, w.nu, w.nv, y + 0.004, cell - 0.016, y1 - y - 0.004, K(c, o.dr ?? '#6b4630'), 0.0055, { hood: false });
    } else {
      fc(c, w, p + 0.006, p + cell - 0.006, y + 0.004, y + 0.032, K(c, o.ris ?? o.fas), 0.008);
      pane(c, w, p + 0.006, p + cell - 0.006, y + 0.034, y1, o.gl ?? '#4b6b80', 0.5 + 0.3 * hash01(c.seed, i, 5101), 0.0065, SHOPFRONT);
    }
  }
  detail(c.f, () => {
    for (let i = 0; i <= n; i++) sb(c, w, a + i * cell - 0.005, a + i * cell + 0.005, 0, 0.013, y, gh - 0.034, o.fr ?? o.fas);
  });
  sb(c, w, a - 0.006, b + 0.006, 0, 0.016, y + gh - 0.034, 0.034, o.fas);
  if (o.ink) {
    const m = (b - a) * 0.22, k = Math.max(4, Math.round((b - a - 2 * m) / 0.03));
    for (let i = 0; i < k; i++) {
      const p = a + m + ((b - a - 2 * m) * i) / k, q = (b - a - 2 * m) / k;
      neon(c, w, p + q * 0.15, p + q * 0.85, y + gh - 0.028, y + gh - (i % 3 === 1 ? 0.014 : 0.008), o.ink, 0.0195);
    }
  }
  if (o.aw) awn(c, w, a, b, y + gh - 0.062, o.awd ?? 0.075, o.aw[0], o.aw[1] ?? o.aw[0]);
}

export interface WallO {
  w: string;
  t?: string;
  g?: string;
  gh?: number;
  fh?: number;
  /** Sides whose ground floor is left clear (for a shopfront or arches). */
  open?: number[];
  /** Sides with no windows at all. */
  blind?: number[];
  bay?: number;
  wf?: number;
  wh?: number;
  top?: string;
  noCor?: boolean;
  noPl?: boolean;
  office?: boolean;
  plinth?: string;
}
/** Walls with plinth, window rows on every storey and a cornice. Returns the wall top. */
export function block(c: C, r: R, y: number, n: number, o: WallO): number {
  const f = c.f, fh = o.fh ?? FH, gh = o.gh ?? 0.14;
  const H = gh + (n - 1) * fh;
  const wall = K(c, o.w), trim = K(c, o.t ?? '#efe3c8');
  f.rbox(f.b.s, r[0], r[1], r[2], r[3], y, H, wall, { top: o.top ? K(c, o.top) : shade(wall, 0.85) });
  if (!o.noPl) f.rbox(f.b.s, r[0] - 0.0065, r[1] - 0.0065, r[2] + 0.0065, r[3] + 0.0065, y, 0.026, o.plinth ? K(c, o.plinth) : shade(trim, 0.72));
  const wh = o.wh ?? 0.062;
  const rows: number[] = [];
  for (let i = 0; i < n - 1; i++) rows.push(y + gh + 0.022 + i * fh);
  for (let d = 0; d < 4; d++) {
    if (o.blind?.includes(d)) continue;
    const len = d % 2 ? r[3] - r[1] : r[2] - r[0];
    if (len < 0.09) continue;
    const wo = {
      bays: Math.max(1, Math.round(len / (o.bay ?? 0.15))), wFrac: o.wf ?? 0.52, winH: wh, col: K(c, o.g ?? '#43566a'), lit: c.lit,
      sill: trim, lintel: null, mullion: null, office: o.office,
    };
    if (rows.length) windowRows(f, r[0], r[1], r[2], r[3], d, rows, c.seed + d * 7, wo);
    if (!o.open?.includes(d)) windowRows(f, r[0], r[1], r[2], r[3], d, [y + 0.046], c.seed + 31 + d, { ...wo, winH: Math.min(wh, gh - 0.08) });
  }
  if (!o.noCor) f.rbox(f.b.s, r[0] - 0.012, r[1] - 0.012, r[2] + 0.012, r[3] + 0.012, y + H - 0.024, 0.02, trim);
  return y + H;
}
/** Pitched roof. */
export function roof(c: C, r: R, y: number, h: number, hex: string, o: Omit<PitchedRoofOpts, 'trim' | 'gableWall'> & { wall?: string; trim?: string } = {}): number {
  const { wall, trim, ...rest } = o;
  return pitchedRoof(c.f, r[0], r[1], r[2], r[3], y, h, K(c, hex), { overhang: 0.028, ...rest, ...(wall ? { gableWall: K(c, wall) } : {}), ...(trim ? { trim: K(c, trim) } : {}) });
}
/** Flat roof: parapet, deck and (near only) a few vents. */
export function flatRoof(c: C, r: R, y: number, par: string, deck: string, h = 0.03, units = true): number {
  parapet(c.f, r[0], r[1], r[2], r[3], y, h, 0.018, K(c, par));
  c.f.flat(c.f.b.s, r[0] + 0.018, r[1] + 0.018, r[2] - 0.018, r[3] - 0.018, y + 0.0045, K(c, deck));
  if (units) detail(c.f, () => {
    const w = r[2] - r[0], d = r[3] - r[1];
    if (w < 0.2 || d < 0.2) return;
    c.f.box(c.f.b.s, r[0] + w * 0.3, y + 0.0045, r[1] + d * 0.26, Math.min(0.12, w * 0.24), 0.042, Math.min(0.08, d * 0.2), K(c, '#8f9aa3'), { top: K(c, '#5c6a75') });
    c.f.cyl(c.f.b.m, r[2] - w * 0.2, y + 0.0045, r[1] + d * 0.24, 0.016, 0.05, K(c, '#aab3ba'), 8);
  });
  return y + h;
}
/** Single-slope roof on wall infill; `d` is the side the high edge stands on. */
export function shed(c: C, r: R, y: number, h: number, hex: string, wall: string, d: number): number {
  const f = c.f, s = f.b.s, [u0, v0, u1, v1] = r;
  const hi = (u: number, v: number): number => {
    const t = d === 0 ? (v - v0) / (v1 - v0) : d === 2 ? (v1 - v) / (v1 - v0) : d === 1 ? (u - u0) / (u1 - u0) : (u1 - u) / (u1 - u0);
    return y + h * t;
  };
  const w = K(c, wall), t = 0.014, o = 0.02, col = K(c, hex);
  const P = (u: number, v: number, dy = 0): V3 => [u, hi(u, v) + dy, v];
  const B = (u: number, v: number): V3 => [u, y, v];
  const wallF = (a: [number, number], b: [number, number]): void => {
    const ha = hi(...a) - y, hb = hi(...b) - y;
    if (ha < 1e-4 && hb < 1e-4) return;
    if (ha < 1e-4) f.tri(s, B(...a), B(...b), P(...b), w);
    else if (hb < 1e-4) f.tri(s, B(...a), B(...b), P(...a), w);
    else f.quad(s, B(...a), B(...b), P(...b), P(...a), w);
  };
  wallF([u0, v1], [u1, v1]); wallF([u1, v1], [u1, v0]); wallF([u1, v0], [u0, v0]); wallF([u0, v0], [u0, v1]);
  const A = P(u0 - o, v1 + o, t), D = P(u1 + o, v1 + o, t), E = P(u1 + o, v0 - o, t), F = P(u0 - o, v0 - o, t);
  f.quad(s, A, D, E, F, col);
  const low = (p: V3): V3 => [p[0], p[1] - t * 1.3, p[2]];
  const edge = shade(col, 0.8);
  f.quad(s, low(A), low(D), D, A, edge); f.quad(s, low(D), low(E), E, D, edge);
  f.quad(s, low(E), low(F), F, E, edge); f.quad(s, low(F), low(A), A, F, edge);
  return y + h + t;
}
export const glassCol = (c: C, hex: string): RGB => dayGlassTint(K(c, hex), WARM_LIT, c.on, 0.15);
/** Glazed box: glass skin with posts, sill and head beams. */
export function glassBox(c: C, r: R, y: number, h: number, frame: string, gl = '#5f8ea0', e = 0.5, bay = 0.12): number {
  const f = c.f;
  f.rbox(f.b.g, r[0], r[1], r[2], r[3], y, h - 0.012, glassCol(c, gl), { e: c.on ? e : 0 });
  detail(f, () => {
    for (let d = 0; d < 4; d++) {
      const w = side(r, d), n = Math.max(1, Math.round((2 * w.hw) / bay));
      for (let i = 0; i <= n; i++) {
        const t = -w.hw + (2 * w.hw * i) / n;
        sb(c, w, t - 0.005, t + 0.005, -0.003, 0.006, y, h - 0.014, frame, undefined, true);
      }
    }
  });
  mbx(c, grow(r, 0.008), y, 0.014, frame);
  mbx(c, grow(r, 0.012), y + h - 0.016, 0.016, frame);
  return y + h;
}
/** Glazed gable roof with ribs and a ridge bar. */
export function glassGable(c: C, r: R, y: number, h: number, alongU: boolean, frame: string, gl = '#8fbcc8', e = 0.45): number {
  const f = c.f, g = f.b.g, [u0, v0, u1, v1] = r, um = (u0 + u1) / 2, vm = (v0 + v1) / 2, col = glassCol(c, gl), ee = c.on ? e : 0;
  const n = Math.max(2, Math.round((alongU ? u1 - u0 : v1 - v0) / 0.13));
  if (alongU) {
    f.quad(g, [u0, y, v1], [u1, y, v1], [u1, y + h, vm], [u0, y + h, vm], col, ee);
    f.quad(g, [u1, y, v0], [u0, y, v0], [u0, y + h, vm], [u1, y + h, vm], shade(col, 0.9), ee);
    f.tri(g, [u1, y, v1], [u1, y, v0], [u1, y + h, vm], shade(col, 0.95), ee);
    f.tri(g, [u0, y, v0], [u0, y, v1], [u0, y + h, vm], shade(col, 0.95), ee);
    mbx(c, [u0 - 0.006, vm - 0.007, u1 + 0.006, vm + 0.007], y + h - 0.004, 0.012, frame);
  } else {
    f.quad(g, [u0, y, v0], [u0, y, v1], [um, y + h, v1], [um, y + h, v0], shade(col, 0.9), ee);
    f.quad(g, [u1, y, v1], [u1, y, v0], [um, y + h, v0], [um, y + h, v1], col, ee);
    f.tri(g, [u0, y, v1], [u1, y, v1], [um, y + h, v1], shade(col, 0.95), ee);
    f.tri(g, [u1, y, v0], [u0, y, v0], [um, y + h, v0], shade(col, 0.95), ee);
    mbx(c, [um - 0.007, v0 - 0.006, um + 0.007, v1 + 0.006], y + h - 0.004, 0.012, frame);
  }
  detail(f, () => {
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (alongU) {
        const u = u0 + (u1 - u0) * t;
        strut(c, [u, y, v1], [u, y + h, vm], 0.0042, frame, true); strut(c, [u, y, v0], [u, y + h, vm], 0.0042, frame, true);
      } else {
        const v = v0 + (v1 - v0) * t;
        strut(c, [u1, y, v], [um, y + h, v], 0.0042, frame, true); strut(c, [u0, y, v], [um, y + h, v], 0.0042, frame, true);
      }
    }
  });
  return y + h;
}
/** Barrel roof with ribs; glass when `e` > 0. */
export function vault(c: C, r: R, y: number, rise: number, alongU: boolean, hex: string, rib: string, e = 0, end = hex, seg = 10): number {
  const f = c.f, bat = e > 0 ? f.b.g : f.b.s, ee = e > 0 && c.on ? e : 0;
  const col = e > 0 ? glassCol(c, hex) : K(c, hex), ec = e > 0 ? glassCol(c, end) : K(c, end);
  if (alongU) f.barrelU(bat, r[0], r[2], r[1], r[3], y, rise, col, seg, ee, ec);
  else f.barrelV(bat, r[0], r[2], r[1], r[3], y, rise, col, seg, ee, ec);
  const len = alongU ? r[2] - r[0] : r[3] - r[1], n = Math.max(2, Math.round(len / 0.24));
  for (let i = 0; i <= n; i++) {
    const p = (alongU ? r[0] : r[1]) + 0.008 + ((len - 0.016) * i) / n;
    if (alongU) barrelRibU(f, f.b.m, p - 0.006, p + 0.006, r[1], r[3], y, rise, K(c, rib), seg);
    else barrelRibV(f, f.b.m, r[0], r[2], p - 0.006, p + 0.006, y, rise, K(c, rib), seg);
  }
  return y + rise;
}
/** Ring-plan storeys with windows; masonry piers or curtain wall. Returns the roof top. */
export function mass(c: C, ring: (t: number) => Pt2[], y: number, H: number, wall: string, glass: string, o: { n?: number; masonry?: boolean; office?: boolean; top?: string; seed?: number } = {}): number {
  const office = o.office ?? false;
  return emitCurtainRingStack(
    c.f, ring, y, H, o.n ?? Math.max(2, Math.round(H / FH)), K(c, wall), dayGlassTint(K(c, glass), office ? COOL_LIT : WARM_LIT, c.on, 0.15), office ? COOL_LIT : WARM_LIT,
    c.on, c.seed + (o.seed ?? 0), K(c, o.top ?? wall), office, o.masonry ?? false
  );
}
/** Solid prism or frustum between two rings. */
export function loft(c: C, a: Pt2[], b: Pt2[], y0: number, y1: number, hex: string, top = hex, cap = true): number {
  emitLoft(c.f, c.f.b.s, a, b, y0, y1, K(c, hex), K(c, top), 0, cap);
  return y1;
}
export function glassLoft(c: C, a: Pt2[], b: Pt2[], y0: number, y1: number, hex: string, e = 0.5, cap = false): number {
  emitLoft(c.f, c.f.b.g, a, b, y0, y1, glassCol(c, hex), glassCol(c, hex), c.on ? e : 0, cap, c.on ? e : 0);
  return y1;
}
export const ringAt = (n: number, r: number, u = 0, v = 0, rot = 0, rv = r): Pt2[] => regularRing(n, r, rv, rot, u, v);
export { rectRing, type Pt2, type RGB, type V3 };

/* ---- props ---- */
/** Chimney in the main batch (keeps the far silhouette); smokes on powered lots. */
export function chim(c: C, u: number, v: number, y: number, h: number, hex: string, w = 0.045, smoke = true): void {
  bx(c, [u - w / 2, v - w / 2, u + w / 2, v + w / 2], y, h, hex);
  bx(c, [u - w / 2 - 0.007, v - w / 2 - 0.007, u + w / 2 + 0.007, v + w / 2 + 0.007], y + h - 0.014, 0.016, '#d8c9a8');
  if (smoke && c.on) detail(c.f, () => smokePuffs(c.f, u, y + h + 0.01, v, 0.02, 3, rgb('#cfcbc3'), 6, 3));
}
export function tree(c: C, u: number, v: number, s = 0.8, conifer = false, y = G): void {
  c.f.tree(u, v, s, hash01(Math.round(u * 50) + c.seed, Math.round(v * 50), 5102), conifer, y);
}
export function bush(c: C, u: number, v: number, r: number, hex = '#4f8a3c', y = G): void {
  c.f.dome(c.f.b.s, u, y, v, r, K(c, hex), 7, 3, 0.95);
}
export function table(c: C, u: number, v: number, y: number, par?: string, k = 0.85 + c.s * 0.25): void {
  const f = c.f, s = f.b.s;
  f.cyl(f.b.m, u, y, v, 0.004 * k, 0.022 * k, K(c, '#5a626b'), 5);
  f.cyl(s, u, y + 0.022 * k, v, 0.02 * k, 0.005 * k, K(c, '#e9dfc8'), 8);
  for (const d of [-1, 1]) f.box(s, u + d * 0.034 * k, y, v, 0.014 * k, 0.017 * k, 0.014 * k, K(c, '#8a5a36'));
  if (par) {
    f.cyl(f.b.m, u, y + 0.027 * k, v, 0.0028 * k, 0.05 * k, K(c, '#8a8f94'), 4);
    f.cyl(s, u, y + 0.07 * k, v, 0.055 * k, 0.022 * k, K(c, par), 8, 0.003);
  }
}
/** Beer-hall tables with benches in rows running front to back. */
export function longTables(c: C, r: R, y: number, hex = '#c08a50', cloth?: string): void {
  if (c.boarded) return;
  const step = 0.15 * (0.6 + 0.4 * c.s), n = Math.max(1, Math.floor((r[2] - r[0]) / step)), k = 0.8 + 0.2 * c.s;
  const rows = r[3] - r[1] > 0.55 ? 2 : 1, len = (r[3] - r[1]) / rows - 0.04;
  detail(c.f, () => {
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
      const u = r[0] + ((i + 0.5) * (r[2] - r[0])) / n, v = r[1] + ((j + 0.5) * (r[3] - r[1])) / rows;
      c.f.box(c.f.b.s, u, y, v, 0.012 * k, 0.026 * k, len * 0.7, K(c, '#6b4630'));
      c.f.box(c.f.b.s, u, y + 0.026 * k, v, 0.034 * k, 0.006 * k, len, K(c, cloth && i % 2 ? cloth : hex));
      for (const d of [-1, 1]) c.f.box(c.f.b.s, u + d * 0.036 * k, y, v, 0.013 * k, 0.016 * k, len * 0.94, shade(K(c, hex), 0.8));
    }
  });
}
/** Raised rooflight on a flat roof. */
export function skylight(c: C, r: R, y: number, frame = '#e8e4d8', gl = '#7fa8b8', e = 0.5): void {
  bx(c, r, y, 0.02, frame);
  const w = r[2] - r[0], d = r[3] - r[1];
  glassGable(c, grow(r, -0.008), y + 0.02, Math.min(w, d) * 0.3, w > d, frame, gl, e);
}
/** Tables on a grid that fills a terrace. */
export function terrace(c: C, r: R, y: number, pars: string[] | null, step = 0.17 * (0.7 + 0.3 * c.s)): void {
  if (c.boarded) return;
  const nu = Math.max(1, Math.floor((r[2] - r[0]) / step)), nv = Math.max(1, Math.floor((r[3] - r[1]) / step));
  detail(c.f, () => {
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const u = r[0] + ((i + 0.5) * (r[2] - r[0])) / nu, v = r[1] + ((j + 0.5) * (r[3] - r[1])) / nv;
      table(c, u, v, y, pars ? pk(c, pars, i + j * 2, 5103) : undefined);
    }
  });
}
export function barrel(c: C, u: number, v: number, y: number, k = 1): void {
  c.f.cyl(c.f.b.s, u, y, v, 0.018 * k, 0.042 * k, K(c, '#9a6b3f'), 8, 0.018 * k, K(c, '#c49a62'));
  c.f.cyl(c.f.b.m, u, y + 0.012 * k, v, 0.0195 * k, 0.005 * k, K(c, '#5f6871'), 8);
}
export function crate(c: C, u: number, v: number, y: number, fill: string, k = 1): void {
  c.f.box(c.f.b.s, u, y, v, 0.044 * k, 0.022 * k, 0.034 * k, K(c, '#a5764a'), { top: K(c, fill) });
}
export function planter(c: C, r: R, y = G, pot = '#a9744f', leaf = '#4f8a3c'): void {
  bx(c, r, y, 0.022, pot);
  bx(c, grow(r, -0.007), y + 0.02, 0.018, leaf);
}
export function hedge(c: C, r: R, h = 0.035, hex = '#3f7a36', y = G): void {
  bx(c, r, y, h, hex, '#5a9a46');
}
/** String lights between two points. */
export function bulbs(c: C, a: V3, b: V3, n: number, hex = '#ffe0a0'): void {
  detail(c.f, () => {
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      lamp(c, a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * 0.018, 0.009, 0.009, 0.009, hex, 2.7);
    }
  });
}
/** Water basin with a raised coping. */
export function basin(c: C, r: R, cope = '#c9b994', water = '#3f93ab', w = 0.022): void {
  const [u0, v0, u1, v1] = r;
  bx(c, [u0, v0, u1, v0 + w], G, 0.016, cope); bx(c, [u0, v1 - w, u1, v1], G, 0.016, cope);
  bx(c, [u0, v0 + w, u0 + w, v1 - w], G, 0.016, cope); bx(c, [u1 - w, v0 + w, u1, v1 - w], G, 0.016, cope);
  c.f.flat(c.f.b.g, u0 + w, v0 + w, u1 - w, v1 - w, G + 0.007, K(c, water));
}
/** Open boat, bow towards +v (`alongU` turns it), hull length `len`. */
export function boat(c: C, u: number, v: number, y: number, len: number, hex: string, alongU = false, inside = '#c49a62'): void {
  const hull = (k: number): Pt2[] => {
    const b = len * 0.17 * k, l = (len / 2) * (0.86 + 0.14 * k);
    // decreasing-theta order, bow at +l
    const p: Pt2[] = [[0, l], [b, l * 0.45], [b, -l], [-b, -l], [-b, l * 0.45]];
    return p.map(([a, d]): Pt2 => (alongU ? [u + d, v - a] : [u + a, v + d]));
  };
  loft(c, hull(0.6), hull(1), y, y + len * 0.13, hex, hex);
  const y1 = y + len * 0.13 + 0.0025, well = hull(0.6);
  c.f.quad(c.f.b.s, [well[1][0], y1, well[1][1]], [well[2][0], y1, well[2][1]], [well[3][0], y1, well[3][1]], [well[4][0], y1, well[4][1]], K(c, inside));
  detail(c.f, () => {
    if (alongU) bx(c, [u - len * 0.08, v - len * 0.15, u - len * 0.02, v + len * 0.15], y + len * 0.13, 0.006, '#e6d3a8');
    else bx(c, [u - len * 0.15, v - len * 0.08, u + len * 0.15, v - len * 0.02], y + len * 0.13, 0.006, '#e6d3a8');
  });
}
export function lampAt(c: C, u: number, v: number, h = 0.12): void {
  if (!c.boarded) lampPost(c.f, u, v, G, h, c.on);
}
export { bench, car, detail };
/** Soft pool of light on a floor or deck; plain paving when unpowered. `e` 2.12-2.5, or 3.0-4.0 for the surface's own colour. */
export function glow(c: C, q: [V3, V3, V3, V3], hex: string, e = 2.3): void {
  c.f.quad(c.on ? c.f.b.e : c.f.b.s, ...q, K(c, hex), c.on ? e : 0);
}
export function glowFlat(c: C, r: R, y: number, hex: string, e = 2.3): void {
  glow(c, [[r[0], y, r[3]], [r[2], y, r[3]], [r[2], y, r[1]], [r[0], y, r[1]]], hex, e);
}
/** Raised kerb between an outer and an inner ring (both in regularRing order). */
export function rim(c: C, a: Pt2[], b: Pt2[], y0: number, y1: number, hex: string): void {
  const s = c.f.b.s, col = K(c, hex), dk = shade(col, 0.9);
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length, A = a[i], B = a[j], D = b[j], E = b[i];
    c.f.quad(s, [A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], col);
    c.f.quad(s, [A[0], y1, A[1]], [B[0], y1, B[1]], [D[0], y1, D[1]], [E[0], y1, E[1]], col);
    c.f.quad(s, [D[0], y0, D[1]], [E[0], y0, E[1]], [E[0], y1, E[1]], [D[0], y1, D[1]], dk);
  }
}
/** Raised slate courses on both slopes of a front-to-back gable from `roof` (default thickness), with ridge vents. */
function courses(c: C, r: R, y: number, h: number, ov: number, hex: string, n: number, vent: string): void {
  const f = c.f, um = (r[0] + r[2]) / 2, hw = (r[2] - r[0]) / 2 + ov, th = Math.min(0.014, h * 0.4), v0 = r[1] - ov + 0.004, v1 = r[3] + ov - 0.004;
  detail(f, () => {
    for (let i = 1; i < n; i++) for (const d of [-1, 1]) {
      const P = (k: number, v: number, up: number): V3 => [um + d * hw * (1 - k), y + th + h * k + up, v], k = i / n, q = k + 0.2 / n, col = K(c, hex);
      const a = P(k, v0, 0.0035), b = P(k, v1, 0.0035), e = P(q, v1, 0.0035), g = P(q, v0, 0.0035);
      if (d > 0) f.quad(f.b.s, b, a, g, e, col); else f.quad(f.b.s, a, b, e, g, col);
    }
  });
  for (let i = 0; i < 1 + c.z; i++) {
    const v = r[1] + ((i + 0.7) * (r[3] - r[1])) / (1.4 + c.z), k = 0.022 * c.s;
    bx(c, [um - k, v - k * 1.5, um + k, v + k * 1.5], y + h - 0.004, 0.036 * c.s, vent, '#f0e4c8');
  }
}
/** Slim posts under a roof edge. */
export function posts(c: C, r: R, y: number, h: number, hex: string, step = 0.2, th = 0.013, sides = [0, 1, 2, 3]): void {
  for (const d of sides) {
    const w = side(r, d), n = Math.max(1, Math.round((2 * w.hw) / step));
    for (let i = d % 2; i <= n - (d % 2); i++) sb(c, w, -w.hw + (2 * w.hw * i) / n - th / 2, -w.hw + (2 * w.hw * i) / n + th / 2, -th, 0, y, h, hex);
  }
}
export function rail(c: C, w: S, a: number, b: number, out: number, y: number, h: number, hex: string): void {
  detail(c.f, () => {
    sb(c, w, a, b, out - 0.005, out, y + h - 0.006, 0.006, hex);
    const n = Math.max(1, Math.round((b - a) / 0.05));
    for (let i = 0; i <= n; i++) sb(c, w, Math.max(a, a + ((b - a) * i) / n - 0.003), Math.min(b, a + ((b - a) * i) / n + 0.003), out - 0.004, out - 0.001, y, h - 0.006, hex);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Cocktail bars                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** Chamfered corner hotel with a copper corner dome, slate mansard and a brass half-moon marquee over the bar door. */
function brassRailHotelBar(lot: Lot): void {
  const c = mk(lot, 211), { f, U, V, s } = c;
  ground(c, '#a89a86');
  const u0 = -U * 0.92, u1 = U * 0.74, v0 = -V * 0.92, v1 = V * 0.66, ch = U * 0.42;
  const ring = (d: number): Pt2[] => [[u1 + d, v1 - ch], [u1 + d, v0 - d], [u0 - d, v0 - d], [u0 - d, v1 + d], [u1 - ch, v1 + d]];
  const y1 = loft(c, ring(0.012), ring(0.012), G, G + 0.15, '#7c3f34');
  loft(c, ring(0.024), ring(0.024), y1 - 0.02, y1 + 0.004, '#d9b25a');
  const w0: S = { cu: (u0 + u1 - ch) / 2, cv: v1 + 0.012, nu: 0, nv: 1, hw: (u1 - ch - u0) / 2 };
  const w1: S = { cu: u1 + 0.012, cv: (v0 + v1 - ch) / 2, nu: 1, nv: 0, hw: (v1 - ch - v0) / 2 };
  arches(c, w0, -w0.hw + 0.02, w0.hw - 0.01, 2 + c.z, G + 0.028, 0.096, '#d9b25a', '#4c5f6d', 0.7);
  arches(c, w1, -w1.hw + 0.01, w1.hw - 0.02, 2 + c.z, G + 0.028, 0.096, '#d9b25a', '#4c5f6d', 0.7);
  const top = mass(c, () => ring(0), y1, FH * fl(c, 2), '#e2c38f', '#4a6074', { masonry: true });
  // mansard and corner dome
  const m1 = loft(c, ring(0.014), ring(-0.05), top, top + 0.11, '#4d5f70', '#3f4f5e');
  for (const [w, k] of [[w0, 1 + c.z], [w1, 1 + c.z]] as [S, number][]) {
    for (let i = 0; i < k; i++) {
      const t = -w.hw + ((i + 0.5) * 2 * w.hw) / k;
      sb(c, w, t - 0.032, t + 0.032, -0.07, -0.012, top + 0.012, 0.066, '#e8d2a4', '#4d5f70');
      pane(c, w, t - 0.02, t + 0.02, top + 0.024, top + 0.068, '#4a6074', 0.6, -0.009);
    }
  }
  const du = u1 - ch * 0.5, dv = v1 - ch * 0.5, dr = ch * 0.4;
  cyl(c, du - dr * 0.4, dv - dr * 0.4, m1 - 0.09, dr, 0.15, '#e2c38f', dr, 12);
  f.dome(f.b.s, du - dr * 0.4, m1 + 0.06, dv - dr * 0.4, dr * 1.08, K(c, '#3f9c86'), 12, 4, 1.05);
  mcyl(c, du - dr * 0.4, dv - dr * 0.4, m1 + 0.05 + dr * 1.1, 0.008 * s, 0.05 * s, '#d9b25a', 0.002, 6);
  skylight(c, rc(c, -0.6, -0.6, 0.1, -0.2), m1, '#d9b25a');
  chim(c, -U * 0.72, V * 0.3, m1 - 0.01, 0.13, '#a4553f', 0.06, false);
  chim(c, U * 0.4, -V * 0.74, m1 - 0.01, 0.13, '#a4553f', 0.06);
  // brass marquee and rail at the chamfer
  const q = Math.SQRT1_2, mw: S = { cu: du, cv: dv, nu: q, nv: q, hw: ch * 0.7 };
  const mr = ch * 0.52;
  f.cyl(f.b.m, du + q * 0.01, G + 0.118, dv + q * 0.01, mr, 0.022, K(c, '#d9a63c'), 14);
  for (let i = -3; i <= 3; i++) {
    const a = Math.PI / 4 + (i / 3) * 1.25;
    lamp(c, du + Math.cos(a) * (mr + 0.004), dv + Math.sin(a) * (mr + 0.004), G + 0.122, 0.011, 0.011, 0.011, '#ffe2a0');
  }
  pane(c, mw, -ch * 0.3, ch * 0.3, G + 0.012, G + 0.108, '#5b4a40', 0.75, 0.02);
  // pavement terrace behind brass rails
  terrace(c, [-U * 0.92, V * 0.7, U * 0.3, V * 0.97], G, ['#8c2f39', '#2f5d45']);
  planter(c, [U * 0.8, -V * 0.8, U * 0.94, V * 0.0], G, '#7c3f34');
  lampAt(c, U * 0.9, V * 0.9);
  lampAt(c, U * 0.55, V * 0.94);
}

/** Red-brick bar range behind a white-ribbed cruciform glasshouse with a central dome and juniper beds. */
function conservatoryGinBar(lot: Lot): void {
  const c = mk(lot, 223), { f, U, V, s } = c;
  ground(c, '#b7a184');
  patch(c, rc(c, -0.96, 0.44, 0.96, 0.96), '#6a9c4c');
  const back = rc(c, -0.92, -0.94, 0.92, -0.5);
  const t = block(c, back, G, fl(c, 1), { w: '#a4483a', t: '#f0e2c0' });
  roof(c, back, t, 0.12, '#4f6474', { ridgeU: true, wall: '#a4483a', trim: '#f0e2c0' });
  chim(c, back[0] + 0.1, (back[1] + back[3]) / 2, t + 0.05, 0.16, '#8a3a2e');
  const nave = rc(c, -0.92, -0.42, 0.92, 0.16), hw = 0.12 + 0.02 * c.z;
  bx(c, grow(nave, 0.006), G, 0.03, '#a4483a');
  glassBox(c, nave, G + 0.03, hw, '#f4f1e6', '#6f9f9a', 0.6);
  glassGable(c, nave, G + 0.03 + hw, 0.1 * s, true, '#f4f1e6', '#93c2bb');
  // octagonal crossing with a glass dome
  const r = V * 0.4, cv = -V * 0.08, y0 = G;
  loft(c, ringAt(8, r + 0.008, 0, cv, Math.PI / 8), ringAt(8, r + 0.008, 0, cv, Math.PI / 8), y0, y0 + 0.03, '#a4483a');
  const y1 = glassLoft(c, ringAt(8, r, 0, cv, Math.PI / 8), ringAt(8, r, 0, cv, Math.PI / 8), y0 + 0.03, y0 + 0.2 + 0.03 * c.z, '#6f9f9a', 0.65);
  loft(c, ringAt(8, r + 0.014, 0, cv, Math.PI / 8), ringAt(8, r + 0.014, 0, cv, Math.PI / 8), y1 - 0.012, y1 + 0.006, '#f4f1e6');
  const col = dayGlassTint(K(c, '#93c2bb'), WARM_LIT, c.on, 0.15);
  f.dome(f.b.g, 0, y1 + 0.006, cv, r * 0.97, col, 16, 5, 0.85, c.on ? 0.55 : 0);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    for (let j = 0; j < 4; j++) {
      const p = (j / 4) * Math.PI * 0.47, q = ((j + 1) / 4) * Math.PI * 0.47, k = r * 0.985;
      strut(c, [Math.cos(a) * Math.cos(p) * k, y1 + 0.006 + Math.sin(p) * k * 0.86, cv + Math.sin(a) * Math.cos(p) * k], [Math.cos(a) * Math.cos(q) * k, y1 + 0.006 + Math.sin(q) * k * 0.86, cv + Math.sin(a) * Math.cos(q) * k], 0.005, '#f4f1e6', true);
    }
  }
  mcyl(c, 0, cv, y1 + r * 0.82, 0.024 * s, 0.03 * s, '#f4f1e6', 0.018 * s, 8);
  mcyl(c, 0, cv, y1 + r * 0.82 + 0.03 * s, 0.024 * s, 0.03 * s, '#d9a63c', 0.002, 8);
  // botanical beds either side of the path
  patch(c, rc(c, -0.12, 0.3, 0.12, 1), '#d8c39a', 2);
  for (const k of [-1, 1]) for (let i = 0; i < 1 + c.z; i++) {
    const u = k * U * (0.24 + (0.68 * (i + 0.5)) / (1 + c.z)), bw = Math.min(U * 0.09, (U * 0.3) / (1 + c.z));
    hedge(c, [u - bw, V * 0.54, u + bw, V * 0.86], 0.03, i % 2 ? '#4a7f56' : '#3f7a36');
    bush(c, u, V * 0.7, 0.04 * s, i % 2 ? '#7a6fb0' : '#6fa8a0', G + 0.03);
  }
  door(c, { cu: 0, cv: cv + r * Math.cos(Math.PI / 8), nu: 0, nv: 1, hw: 0.1 }, 0, G + 0.004, 0.035, 0.1, '#2f5d45', '#f4f1e6');
  lampAt(c, -U * 0.17, V * 0.92);
  lampAt(c, U * 0.17, V * 0.92);
}

/** Two timber boat sheds with gable balconies over slipways into a basin with rowing boats. */
function boathouseBar(lot: Lot): void {
  const c = mk(lot, 227), { U, V, s } = c;
  ground(c, '#9c8a6c');
  basin(c, rc(c, -0.96, 0.22, 0.96, 0.97), '#8c7350');
  const defs: [number, number, string, string][] = [[-0.92, -0.06, '#2f6d7d', '#f0e6d0'], [0.0, 0.86, '#b5483c', '#f0e6d0']];
  defs.forEach(([a, b, w, t], i) => {
    const r = rc(c, a, -0.92, b, i ? 0.02 : 0.12), n = fl(c, 1);
    const top = block(c, r, G, n + 1, { w, t, open: [0], blind: [i ? 3 : 1], gh: 0.15 });
    const span = r[2] - r[0];
    roof(c, r, top, span * 0.42, i ? '#cdbf9c' : '#b8ae96', { ridgeU: false, wall: w, trim: t, overhang: 0.035 });
    courses(c, r, top, span * 0.42, 0.035, i ? '#9c8c6c' : '#8a8068', 6, w);
    const w0 = side(r, 0);
    // boat door, slip and balcony
    pane(c, w0, -w0.hw * 0.62, w0.hw * 0.62, G + 0.012, G + 0.118, '#51798a', 0.7, 0.006);
    for (const k of [-0.62, 0, 0.62]) sb(c, w0, w0.hw * k - 0.007, w0.hw * k + 0.007, 0, 0.014, G, 0.124, t);
    sb(c, w0, -w0.hw * 0.7, w0.hw * 0.7, 0, 0.016, G + 0.122, 0.014, t);
    sb(c, w0, -w0.hw * 0.86, w0.hw * 0.86, 0, 0.09 * s, G + 0.15, 0.01, '#a97c4c');
    rail(c, w0, -w0.hw * 0.86, w0.hw * 0.86, 0.09 * s, G + 0.16, 0.032, t);
    disc(c, w0, 0, top + span * 0.16, span * 0.075, t, 0.006);
    disc(c, w0, 0, top + span * 0.16, span * 0.05, '#ffcf7a', 0.009, 2.6);
    const sl = V * 0.24;
    c.f.quad(c.f.b.s, [r[0] + span * 0.24, G + 0.008, r[3] + sl], [r[2] - span * 0.24, G + 0.008, r[3] + sl], [r[2] - span * 0.24, G + 0.024, r[3] + 0.004], [r[0] + span * 0.24, G + 0.024, r[3] + 0.004], K(c, '#c39a63'));
  });
  // jetty with bar tables and boats
  const jet = rc(c, -0.13, 0.26, 0.1, 0.9);
  bx(c, jet, G, 0.026, '#7a5534', '#b98a56');
  terrace(c, grow(jet, -0.01), G + 0.026, ['#e8b84a', '#f0e6d0'], 0.2 * s);
  const hues = ['#d24b3a', '#e8b84a', '#2f7d7d', '#f0e6d0'];
  for (let i = 0; i < 2 + c.z; i++) {
    const k = i % 2 ? 1 : -1;
    boat(c, k * U * (0.36 + 0.3 * ((i >> 1) % 2)), V * (0.58 + 0.12 * ((i >> 1) % 2)), G + 0.008, 0.2 * s, pk(c, hues, i, 5104));
  }
  strut(c, [jet[0] + 0.012, G + 0.02, V * 0.88], [jet[0] + 0.012, G + 0.15 * s, V * 0.88], 0.006, '#e8dcc0');
  strut(c, [jet[2] - 0.012, G + 0.02, V * 0.88], [jet[2] - 0.012, G + 0.15 * s, V * 0.88], 0.006, '#e8dcc0');
  bulbs(c, [jet[0] + 0.012, G + 0.15 * s, V * 0.88], [jet[0] + 0.012, G + 0.18, V * 0.16], 5 + c.z);
  bulbs(c, [jet[2] - 0.012, G + 0.15 * s, V * 0.88], [jet[2] - 0.012, G + 0.18, V * 0.06], 5 + c.z);
}

/** Midnight-blue drum with a slotted copper observatory dome, telescope and a terrace of star lamps. */
function observatoryLounge(lot: Lot): void {
  const c = mk(lot, 229), { f, U, V, s } = c;
  ground(c, '#8d8aa0');
  const cu = U * 0.12, cv = -V * 0.12, r = U * 0.6;
  // low lounge skirt with roof terrace
  const skirt = 0.13;
  loft(c, ringAt(20, U * 0.84, cu * 0.4, cv * 0.4), ringAt(20, U * 0.84, cu * 0.4, cv * 0.4), G, G + 0.02, '#6d6f92');
  const y1 = mass(c, () => ringAt(20, U * 0.82, cu * 0.4, cv * 0.4), G + 0.02, skirt, '#4a5790', '#6f8fb5', { top: '#c9a66a' });
  for (let i = 0; i < 20; i++) {
    const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2, k = U * 0.8;
    strut(c, [cu * 0.4 + Math.cos(a0) * k, y1 + 0.028, cv * 0.4 + Math.sin(a0) * k], [cu * 0.4 + Math.cos(a1) * k, y1 + 0.028, cv * 0.4 + Math.sin(a1) * k], 0.004, '#e6d9b8', true);
    if (i % 2 === 0) lamp(c, cu * 0.4 + Math.cos(a0) * k, cv * 0.4 + Math.sin(a0) * k, y1 + 0.03, 0.013, 0.013, 0.013, '#bfe0ff');
  }
  const y2 = mass(c, () => ringAt(18, r, cu, cv), y1, FH * fl(c, 1) + 0.06, '#3f4c86', '#7fa3c9', { masonry: true, top: '#3f4c86', seed: 9 });
  loft(c, ringAt(18, r + 0.02, cu, cv), ringAt(18, r + 0.02, cu, cv), y2 - 0.004, y2 + 0.022, '#d9b46a');
  const yd = y2 + 0.022;
  f.dome(f.b.s, cu, yd, cv, r * 0.98, K(c, '#4b9d8f'), 18, 6, 0.92);
  // slot towards the front-right with the telescope
  const ax = -0.3, az = Math.sqrt(1 - ax * ax);
  for (let j = 1; j < 6; j++) {
    const p = (j / 6) * Math.PI * 0.5, p1 = ((j + 1) / 6) * Math.PI * 0.5, k = r * 1.0, w = r * 0.13;
    const P = (pp: number, sgn: number): V3 => [cu + ax * Math.cos(pp) * k - sgn * az * w, yd + Math.sin(pp) * k * 0.94, cv + az * Math.cos(pp) * k + sgn * ax * w];
    f.quad(f.b.g, P(p, 1), P(p, -1), P(p1, -1), P(p1, 1), dayGlassTint(K(c, '#22304f'), WARM_LIT, c.on, 0.15), c.on ? 0.8 : 0);
    for (const sg of [-1, 1]) strut(c, P(p, sg), P(p1, sg), 0.008 * s, '#e6d9b8', true);
  }
  const e0: V3 = [cu + ax * r * 0.4, yd + r * 0.5, cv + az * r * 0.4], e1: V3 = [cu + ax * r * 1.2, yd + r * 1.06, cv + az * r * 1.2];
  strut(c, e0, e1, 0.032 * s, '#e8e2d2');
  strut(c, [e1[0] - ax * 0.03, e1[1] - 0.021, e1[2] - az * 0.03], [e1[0] + ax * 0.03, e1[1] + 0.021, e1[2] + az * 0.03], 0.042 * s, '#d9b46a');
  // entrance porch and star path
  const po: R = [-U * 0.16, V * 0.5, U * 0.16, V * 0.86];
  posts(c, po, G, 0.12, '#e6d9b8', 0.3, 0.018, [0]);
  bx(c, grow(po, 0.012), G + 0.12, 0.018, '#d9b46a');
  patch(c, [-U * 0.13, V * 0.5, U * 0.13, V * 0.99], '#39457c');
  for (const k of [-1, 1]) { bush(c, k * U * 0.86, V * 0.86, 0.06 * s); bush(c, k * U * 0.86, -V * 0.88, 0.07 * s, '#3f7a52'); }
  lampAt(c, -U * 0.4, V * 0.93);
  lampAt(c, U * 0.4, V * 0.93);
}

/** Silver airship tied up over a glass departure lounge, with a lattice mooring mast. */
function airshipLounge(lot: Lot): void {
  const c = mk(lot, 233), { f, U, V, s } = c;
  ground(c, '#8fa0a8');
  const pav = rc(c, -0.86, -0.7, 0.6, 0.42);
  bx(c, grow(pav, 0.04), G, 0.02, '#d2b98a');
  const y1 = glassBox(c, pav, G + 0.02, 0.17 + 0.03 * c.z, '#e2e6e6', '#5b93a8', 0.6);
  bx(c, grow(pav, 0.05), y1, 0.022, '#c8503c', '#b98a56');
  parapet(f, pav[0] - 0.05, pav[1] - 0.05, pav[2] + 0.05, pav[3] + 0.05, y1 + 0.022, 0.024, 0.012, K(c, '#e8edf0'));
  terrace(c, [pav[0], pav[1], pav[2], pav[3]], y1 + 0.022, ['#c8503c', '#e8b84a', '#e8edf0'], 0.24 * s);
  // mooring mast
  const mu = U * 0.8, mv = -V * 0.1, mh = y1 + 0.32 * s;
  const b = 0.055 * s;
  for (const [a, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) strut(c, [mu + a * b, G, mv + d * b], [mu + a * b * 0.25, mh, mv + d * b * 0.25], 0.0075, '#c8503c', true);
  for (let i = 1; i < 5; i++) { const k = b * (1 - (0.75 * i) / 5); mbx(c, [mu - k, mv - k, mu + k, mv + k], G + ((mh - G) * i) / 5, 0.007, '#e8edf0'); }
  lamp(c, mu, mv, mh, 0.022 * s, 0.022 * s, 0.022 * s, '#ff6a4a', 2.9);
  // airship
  const L = U * 0.78, au = mu - L - 0.02 * s, ry = 0.15 * s, ya = mh - 0.01;
  f.ellipsoid(f.b.m, au, ya, mv, L, ry, ry, K(c, '#cfd8dc'), 14, 10);
  f.ellipsoid(f.b.s, au, ya, mv, L * 0.5, ry * 1.012, ry * 1.012, K(c, '#c8503c'), 14, 8);
  for (const d of [-1, 1]) {
    strut(c, [au - L * 0.72, ya, mv + d * ry * 0.4], [au - L * 0.92, ya, mv + d * ry * 1.25], 0.014 * s, '#c8503c');
    strut(c, [au - L * 0.72, ya + d * ry * 0.4, mv], [au - L * 0.92, ya + d * ry * 1.25, mv], 0.014 * s, '#c8503c');
  }
  const gr: R = [au - L * 0.3, mv - ry * 0.34, au + L * 0.3, mv + ry * 0.34];
  f.rbox(f.b.g, gr[0], gr[1], gr[2], gr[3], ya - ry * 1.3, ry * 0.36, dayGlassTint(K(c, '#4f7f94'), WARM_LIT, c.on, 0.15), { e: c.on ? 0.8 : 0 });
  bx(c, grow(gr, -0.004), ya - ry * 1.42, ry * 0.13, '#8a5a36');
  for (const k of [-0.8, 0.8]) strut(c, [au + L * 0.3 * k, ya - ry * 0.95, mv], [au + L * 0.3 * k, y1 + 0.02, mv + ry * 0.3], 0.003, '#6a727a', true);
  sign(c, side(grow(pav, 0.05), 0), -U * 0.4, U * 0.4, y1 + 0.03, y1 + 0.03 + 0.05 * s, '#2e4a5c', '#ffd890', 0.004);
  planter(c, rc(c, -0.9, 0.66, -0.2, 0.8), G, '#d2b98a');
  planter(c, rc(c, 0.2, 0.66, 0.9, 0.8), G, '#d2b98a');
  tree(c, U * 0.84, V * 0.4, 0.7 * s);
  lampAt(c, 0, V * 0.9);
}

/** Turquoise lido with a curved white bar, cabana row and a stepped diving tower. */
function lidoPoolsideBar(lot: Lot): void {
  const c = mk(lot, 239), { f, U, V, s } = c;
  ground(c, '#d9b98a');
  // L-shaped changing-room range with a rounded bar at the corner
  const back = rc(c, -0.94, -0.94, 0.5, -0.52), wing = rc(c, -0.94, -0.52, -0.56, 0.62);
  const t = block(c, back, G, fl(c, 1), { w: '#f0a48c', t: '#fff4dc', g: '#3f7f94', top: '#d97c62' });
  flatRoof(c, back, t, '#fff4dc', '#d97c62');
  block(c, wing, G, 1, { w: '#f0a48c', t: '#fff4dc', open: [1], blind: [2], top: '#d97c62' });
  flatRoof(c, wing, G + 0.14, '#fff4dc', '#d97c62', 0.024, false);
  const w1 = side(wing, 1), n = 2 + 2 * c.z;
  for (let i = 0; i < n; i++) {
    const a = -w1.hw + (2 * w1.hw * i) / n, b = a + (2 * w1.hw) / n;
    fc(c, w1, a + 0.01, b - 0.01, G + 0.028, G + 0.104, K(c, ['#2f8f9d', '#e8b84a', '#d2543f'][i % 3]), 0.008);
  }
  // round bar tower
  const bu = U * 0.6, bv = -V * 0.6, br = U * 0.3;
  const y1 = mass(c, () => ringAt(16, br, bu, bv), G, 0.15 + FH * (fl(c, 1)), '#fff0d4', '#4f9db0', { top: '#fff0d4' });
  loft(c, ringAt(16, br + 0.035, bu, bv), ringAt(16, br + 0.035, bu, bv), y1, y1 + 0.018, '#2f8f9d');
  loft(c, ringAt(16, br * 0.5, bu, bv), ringAt(16, br * 0.5, bu, bv), y1 + 0.018, y1 + 0.07, '#fff0d4', '#2f8f9d');
  mbx(c, [bu - 0.006, bv - 0.006, bu + 0.006, bv + 0.006], y1 + 0.06, 0.12 * s, '#e8edf0');
  for (let i = 0; i < 3; i++) neon(c, { cu: bu, cv: bv + 0.01, nu: 0, nv: 1, hw: 0.1 }, -0.012 * s, 0.012 * s, y1 + 0.075 + i * 0.03 * s, y1 + 0.075 + (i * 0.03 + 0.024) * s, ['#ff6a8a', '#ffd35a', '#5fe0e8'][i], 0.006);
  // pool
  const pool = rc(c, -0.44, -0.18, 0.92, 0.6);
  basin(c, pool, '#fff4dc', '#35b3c9', 0.03);
  if (c.on) f.flat(f.b.e, pool[0] + 0.06, pool[1] + 0.06, pool[2] - 0.06, pool[3] - 0.06, G + 0.0095, K(c, '#1a93ad'), 3.3);
  else f.flat(f.b.s, pool[0] + 0.06, pool[1] + 0.06, pool[2] - 0.06, pool[3] - 0.06, G + 0.0095, K(c, '#1a93ad'));
  for (let i = 1; i < 2 + c.z; i++) {
    const v = pool[1] + ((pool[3] - pool[1]) * i) / (2 + c.z);
    detail(f, () => f.flat(f.b.s, pool[0] + 0.06, v - 0.004, pool[2] - 0.06, v + 0.004, G + 0.0125, K(c, '#1f6f86')));
  }
  for (const d of [0, 1, 2, 3]) {
    const w = side(grow(pool, -0.045), d), k = Math.max(2, Math.round(w.hw / 0.09));
    for (let i = 0; i < k; i++) { const p = at(w, -w.hw + ((i + 0.5) * 2 * w.hw) / k, 0, 0); lamp(c, p[0], p[2], G + 0.0075, 0.016, 0.008, 0.016, '#fff0c8', 2.7); }
  }
  // diving tower at the right end
  const du = U * 0.88, dv = V * 0.2;
  for (let i = 0; i < 3; i++) bx(c, [du - 0.09 * s + i * 0.01, dv - 0.03 * s, du + 0.02 * s, dv + 0.03 * s], G + (0.07 + i * 0.075) * s, 0.012, '#fff4dc', '#2f8f9d');
  bx(c, [du - 0.012 * s, dv - 0.036 * s, du + 0.028 * s, dv + 0.036 * s], G, 0.25 * s, '#f0a48c');
  terrace(c, rc(c, -0.5, 0.68, 0.94, 0.96), G, ['#d2543f', '#fff4dc', '#2f8f9d', '#e8b84a']);
  tree(c, -U * 0.78, V * 0.82, 0.7 * s);
}

/** Three concrete grain silos joined by a glazed link, capped with a rooftop glass bar. */
function siloCocktailBar(lot: Lot): void {
  const c = mk(lot, 241), { f, U, V, s } = c;
  ground(c, '#8f8578');
  const r = U * 0.3, H = 0.42 + 0.12 * c.z, cv = -V * 0.42;
  const us = [-U * 0.6, 0, U * 0.6];
  const cols = ['#d98a5a', '#e0b070', '#c96f52'];
  us.forEach((u, i) => {
    cyl(c, u, cv, G, r, H, cols[i], r, 18, '#8a6a52');
    for (let k = 1; k < 5; k++) mcyl(c, u, cv, G + (H * k) / 5, r + 0.004, 0.008, '#7a5a48', r + 0.004, 18);
    // tall slot windows
    for (let k = 0; k < 3; k++) {
      const w: S = { cu: u, cv: cv + r, nu: 0, nv: 1, hw: r };
      pane(c, w, -0.022 * s, 0.022 * s, G + 0.16 + k * (H - 0.18) / 3, G + 0.13 + (k + 1) * (H - 0.18) / 3, '#4a6a7c', 0.65, 0.006);
      pane(c, { cu: u + r, cv, nu: 1, nv: 0, hw: r }, -0.022 * s, 0.022 * s, G + 0.16 + k * (H - 0.18) / 3, G + 0.13 + (k + 1) * (H - 0.18) / 3, '#4a6a7c', 0.65, 0.006);
    }
  });
  const y1 = G + H;
  const bar = [-U * 0.88, cv - r * 0.8, U * 0.88, cv + r * 0.8] as R;
  bx(c, grow(bar, 0.02), y1, 0.018, '#2f3f4a', '#a97c4c');
  const y2 = glassBox(c, [bar[0], bar[1], U * 0.3, bar[3]], y1 + 0.018, 0.13, '#3a4a55', '#6da0b4', 2.38);
  bx(c, [bar[0] - 0.02, bar[1] - 0.02, U * 0.3 + 0.03, bar[3] + 0.02], y2, 0.016, '#d9a63c', '#6f8f5a');
  rail(c, side(grow(bar, 0.02), 0), U * 0.3, bar[2], 0, y1 + 0.018, 0.035, '#e8edf0');
  rail(c, side(grow(bar, 0.02), 1), -r * 0.8, r * 0.8, 0, y1 + 0.018, 0.035, '#e8edf0');
  detail(f, () => { table(c, U * 0.55, cv, y1 + 0.018, '#d2543f'); table(c, U * 0.78, cv, y1 + 0.018, '#e8b84a'); });
  // ground-floor lounge with saw-cut roof, vertical sign
  const lo = rc(c, -0.9, -0.12, 0.5, 0.42);
  const t = block(c, lo, G, 1, { w: '#54606a', t: '#d9a63c', open: [0], blind: [2], gh: 0.15 });
  shop(c, side(lo, 0), -side(lo, 0).hw + 0.03, side(lo, 0).hw - 0.03, G, 0.15, { fas: '#d9a63c', fr: '#3a4a55', gl: '#5f8ea0', ink: '#fff0c8' });
  flatRoof(c, lo, t, '#d9a63c', '#5d7f52', 0.026);
  const sg: S = { cu: us[2], cv: cv + r, nu: 0, nv: 1, hw: r };
  sb(c, sg, -0.03 * s, 0.03 * s, 0.01, 0.034, G + 0.18, H * 0.56, '#2f3f4a');
  for (let i = 0; i < 5; i++) neon(c, sg, -0.02 * s, 0.02 * s, G + 0.19 + (i * H * 0.53) / 5, G + 0.178 + ((i + 1) * H * 0.53) / 5, '#ff8a5a', 0.038);
  terrace(c, rc(c, -0.9, 0.52, 0.9, 0.95), G, ['#d2543f', '#e8b84a', '#e8edf0']);
  planter(c, rc(c, 0.62, 0.0, 0.92, 0.4), G, '#7a5a48');
}

/** Polished sleeping cars on a siding beside a glazed platform canopy. */
function sleeperCarBar(lot: Lot): void {
  const c = mk(lot, 251), { f, U, V, s } = c;
  ground(c, '#8a7f72');
  const tr = c.z === 1 ? 1 : 2;
  const cw = 0.15 * (0.85 + 0.15 * c.z), chh = 0.13 * (0.8 + 0.2 * c.z);
  const plat = rc(c, -0.95, -0.1, 0.95, 0.24);
  // station building
  const st = rc(c, -0.62, -0.94, 0.62, -0.34);
  const t = block(c, st, G, fl(c, 1), { w: '#b5553f', t: '#f0dcb0', open: [0] });
  arches(c, side(st, 0), -U * 0.6, U * 0.6, 3 + c.z, G + 0.03, 0.1, '#f0dcb0', '#4a6474', 0.6);
  roof(c, st, t, 0.13, '#4a6a62', { kind: 'hip', trim: '#f0dcb0' });
  const cl = rc(c, -0.13, -0.77, 0.13, -0.51);
  bx(c, cl, t, 0.24, '#b5553f');
  for (const d of [0, 1]) { disc(c, side(cl, d), 0, t + 0.185, 0.034 * s, '#fff0cc', 0.007, 2.75); }
  roof(c, cl, t + 0.24, 0.1, '#4a6a62', { kind: 'hip', trim: '#f0dcb0' });
  // platform and canopy
  bx(c, plat, G, 0.03, '#a98d68', '#cfae7c');
  const cy = G + 0.03 + 0.15;
  for (let i = 0; i <= 2 + c.z; i++) mcyl(c, -U * 0.86 + (i * U * 1.72) / (2 + c.z), V * 0.02, G + 0.03, 0.009, 0.15, '#2f5d55', 0.009, 6);
  f.quad(f.b.g, [-U * 0.93, cy + 0.035, V * 0.2], [U * 0.93, cy + 0.035, V * 0.2], [U * 0.93, cy, V * 0.02], [-U * 0.93, cy, V * 0.02], dayGlassTint(K(c, '#8fb8b8'), WARM_LIT, c.on, 0.15), 0);
  f.quad(f.b.g, [-U * 0.93, cy, V * 0.02], [U * 0.93, cy, V * 0.02], [U * 0.93, cy + 0.035, -V * 0.18], [-U * 0.93, cy + 0.035, -V * 0.18], dayGlassTint(K(c, '#8fb8b8'), WARM_LIT, c.on, 0.15), 0);
  for (const v of [V * 0.2, -V * 0.18]) mbx(c, [-U * 0.94, v - 0.007, U * 0.94, v + 0.007], cy + 0.026, 0.016, '#2f5d55');
  for (let i = 0; i < 3 + 2 * c.z; i++) lamp(c, -U * 0.8 + (i * U * 1.6) / (2 + 2 * c.z), V * 0.215, cy + 0.008, 0.016, 0.016, 0.016);
  // carriages
  for (let k = 0; k < tr; k++) {
    const cv = V * (tr === 1 ? 0.62 : 0.46 + k * 0.34);
    detail(f, () => { for (let i = 0; i < 9 * c.z; i++) f.box(f.b.s, -U * 0.94 + (i + 0.5) * ((U * 1.88) / (9 * c.z)), G, cv, 0.022, 0.006, cw * 1.3, K(c, '#6b4a30')); });
    for (const d of [-1, 1]) mbx(c, [-U * 0.95, cv + d * cw * 0.36 - 0.004, U * 0.95, cv + d * cw * 0.36 + 0.004], G + 0.004, 0.008, '#c0c6cc');
    const nC = c.z === 1 ? 2 : 3;
    for (let i = 0; i < nC; i++) {
      const L = (U * 1.86) / nC, u0 = -U * 0.93 + i * L + 0.012, u1 = u0 + L - 0.024;
      const r: R = [u0, cv - cw / 2, u1, cv + cw / 2], y = G + 0.034;
      const body = k ? '#7a2f3a' : '#24508a';
      bx(c, [u0 + 0.02, cv - cw * 0.3, u1 - 0.02, cv + cw * 0.3], G + 0.012, 0.024, '#4a4f55');
      bx(c, r, y, chh * 0.76, body);
      vault(c, r, y + chh * 0.76, chh * 0.32, true, '#d9d2c0', '#b8b0a0', 0, body, 6);
      for (const d of [0, 2]) {
        const w = side(r, d);
        sb(c, w, -w.hw + 0.004, w.hw - 0.004, 0, 0.004, y + chh * 0.22, 0.007, '#e0b24a');
        const m = Math.max(3, Math.round(L / 0.075));
        for (let q = 0; q < m; q++) pane(c, w, -w.hw + (q + 0.22) * ((2 * w.hw) / m), -w.hw + (q + 0.78) * ((2 * w.hw) / m), y + chh * 0.34, y + chh * 0.66, '#5a6a70', 2.5, 0.005);
      }
    }
  }
  detail(f, () => { for (let i = 0; i < 2 + 2 * c.z; i++) table(c, -U * 0.8 + (i * U * 1.6) / (1 + 2 * c.z), V * 0.13, G + 0.03, undefined); });
}

/** Three glass-and-travertine boxes slipped over each other, the top one flying out over a mirror pool. */
function cantileverSunsetBar(lot: Lot): void {
  const c = mk(lot, 257), { f, U, V, s } = c;
  ground(c, '#b59a78');
  basin(c, rc(c, -0.2, 0.3, 0.95, 0.95), '#e6d3ae', '#2f8fa8', 0.026);
  const h = 0.15 + 0.03 * c.z;
  const a = rc(c, -0.86, -0.9, 0.3, 0.1), b = rc(c, -0.5, -0.62, 0.82, 0.3), d = rc(c, -0.08, -0.9, 0.62, 0.78);
  const step = (r: R, y: number, wall: string): number => {
    bx(c, grow(r, 0.02), y, 0.02, wall);
    const t = glassBox(c, r, y + 0.02, h, '#3b444c', '#6aa0b2', 0.62);
    bx(c, grow(r, 0.024), t, 0.022, wall, '#a97c4c');
    return t + 0.022;
  };
  const y1 = step(a, G, '#e2b98a'), y2 = step(b, y1, '#d08a5a'), y3 = step(d, y2, '#e2b98a');
  const solid = rc(c, -0.86, -0.9, -0.52, -0.5);
  bx(c, solid, y1, y3 - y1 + 0.05, '#b5603f', '#8a4a34');
  // roof deck with fire bowl and parasols
  rail(c, side(grow(d, 0.024), 0), -U * 0.36, U * 0.36, 0, y3, 0.036, '#e8edf0');
  rail(c, side(grow(d, 0.024), 1), -V * 0.8, V * 0.8, 0, y3, 0.036, '#e8edf0');
  terrace(c, [d[0], d[1] + V * 0.5, d[2], d[3] - V * 0.3], y3, ['#e2543f', '#f0c04a', '#fff0d8'], 0.2 * s);
  mcyl(c, U * 0.27, V * 0.62, y3, 0.05 * s, 0.022 * s, '#5a4a40', 0.06 * s, 10);
  lamp(c, U * 0.27, V * 0.62, y3 + 0.022 * s, 0.05 * s, 0.018 * s, 0.05 * s, '#ff9a4a', 2.8);
  mcyl(c, U * 0.56, V * 0.7, G + 0.007, 0.014 * s, y2 - G, '#e8edf0', 0.014 * s, 8);
  terrace(c, [b[0] + 0.02, V * -0.55, d[0] - 0.04, b[3]], y2, ['#f0c04a'], 0.2 * s);
  // planted edge and steps
  planter(c, rc(c, -0.92, 0.24, -0.34, 0.38), G, '#d08a5a');
  terrace(c, rc(c, -0.92, 0.46, -0.26, 0.94), G, ['#e2543f', '#fff0d8']);
  sign(c, side(solid, 0), -U * 0.13, U * 0.13, y3 - 0.09 * s, y3 - 0.01, '#8a3f2c', '#ffd890', 0.008);
  tree(c, U * 0.84, -V * 0.8, 0.75 * s);
  if (c.on) f.flat(f.b.e, U * 0.1, V * 0.86, U * 0.8, V * 0.885, G + 0.011, rgb('#ffcf8a'), 2.6);
}

/* ------------------------------------------------------------------------------------------ */
/* Taprooms                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** Brick railway viaduct with tap rooms glazed into its arches and tracks running over the top. */
function railwayArchTap(lot: Lot): void {
  const c = mk(lot, 263), { f, U, V, s } = c;
  ground(c, '#8f8474');
  const v = rc(c, -0.97, -0.86, 0.97, -0.02), H = 0.27 + 0.05 * c.z, n = 1 + c.z;
  bx(c, v, G, H, '#a85a40', '#7a6f64');
  const w = side(v, 0), cell = (2 * w.hw) / n, aw = Math.min(cell * 0.4, H * 0.52);
  const cols = ['#2f6d5a', '#c8892e', '#2e5a86', '#8c2f39'];
  for (let i = 0; i < n; i++) {
    const t = -w.hw + (i + 0.5) * cell, col = pk(c, cols, i, 5105);
    arch(c, w, t, G, aw + 0.026, H * 0.84 + 0.026, '#e0c49a', 0, 0.004);
    arch(c, w, t, G + 0.03, aw, H * 0.84 - 0.03, '#5a7a88', 0.65, 0.008);
    sb(c, w, t - aw, t + aw, 0, 0.022, G + 0.125, 0.026, col);
    for (const k of [-1, -0.34, 0.34, 1]) sb(c, w, t + aw * k - 0.007, t + aw * k + 0.007, 0, 0.016, G, k * k === 1 ? 0.13 : H * 0.7, col);
    fc(c, w, t - aw * 0.3, t + aw * 0.3, G + 0.004, G + 0.12, K(c, '#6b4630'), 0.011);
    for (let k = -2; k <= 2; k++) neon(c, w, t + k * aw * 0.24 - aw * 0.08, t + k * aw * 0.24 + aw * 0.08, G + 0.129, G + 0.147, '#ffe0a0', 0.0255);
    awn(c, w, t - aw, t + aw, G + 0.098, 0.07 * s, col, '#f0e2c4');
  }
  for (let i = 0; i <= n; i++) sb(c, w, Math.max(-w.hw, -w.hw + i * cell - 0.03), Math.min(w.hw, -w.hw + i * cell + 0.03), 0, 0.03, G, H - 0.03, '#934a34');
  bx(c, [v[0] - 0.004, v[1] - 0.004, v[2] + 0.004, v[3] + 0.034], G + H - 0.032, 0.03, '#c98a62');
  const y1 = G + H;
  parapet(f, v[0], v[1], v[2], v[3], y1, 0.05, 0.028, K(c, '#a85a40'));
  // track bed, rails, signal, brew wagon
  f.flat(f.b.s, v[0] + 0.028, v[1] + 0.028, v[2] - 0.028, v[3] - 0.028, y1 + 0.004, K(c, '#6f665c'));
  const cv = (v[1] + v[3]) / 2;
  detail(f, () => { for (let i = 0; i < 10 * c.z; i++) f.box(f.b.s, v[0] + 0.05 + (i * (v[2] - v[0] - 0.1)) / (10 * c.z - 1), y1 + 0.004, cv, 0.022, 0.008, 0.17 * s, K(c, '#7d5a3c')); });
  for (const d of [-1, 1]) mbx(c, [v[0] + 0.03, cv + d * 0.055 * s - 0.004, v[2] - 0.03, cv + d * 0.055 * s + 0.004], y1 + 0.01, 0.01, '#c8ced4');
  for (let i = 0; i < 1 + c.z; i++) {
    const cw = (U * 1.7) / (1 + c.z), u = -U * 0.85 + (i + 0.5) * cw, L = Math.min(0.17 * s, cw * 0.44);
    bx(c, [u - L, cv - 0.06 * s, u + L, cv + 0.06 * s], y1 + 0.022, 0.026 * s, '#5a4438');
    f.hcylU(f.b.m, u - L * 0.92, u + L * 0.92, cv, y1 + 0.022 + 0.08 * s, 0.056 * s, K(c, i % 2 ? '#c8ced4' : '#d08a3c'), 10);
  }
  // yard: long tables, barrels, fermenter
  for (let i = 0; i < n; i++) barrel(c, v[0] + 0.08 + i * cell * 0.98, V * 0.16, G, 1.2);
  longTables(c, rc(c, -0.94, 0.3, 0.6, 0.94), G);
  mcyl(c, U * 0.8, V * 0.5, G + 0.03, 0.08 * s, 0.2 * s, '#cfd6da', 0.08 * s, 12);
  mcyl(c, U * 0.8, V * 0.5, G + 0.03 + 0.2 * s, 0.08 * s, 0.05 * s, '#dfe5e8', 0.02 * s, 12);
  bx(c, [U * 0.8 - 0.09 * s, V * 0.5 - 0.09 * s, U * 0.8 + 0.09 * s, V * 0.5 + 0.09 * s], G, 0.03, '#a89c88');
  lampAt(c, U * 0.62, V * 0.9);
}

/** Kentish oast house: round brick kilns with tall conical tile roofs and white timber cowls beside the stowage barn. */
function hopKilnTaproom(lot: Lot): void {
  const c = mk(lot, 269), { f, U, V, s } = c;
  ground(c, '#a88f68');
  patch(c, rc(c, -0.96, 0.3, -0.1, 0.96), '#6f9f4a');
  const barn = rc(c, -0.92, -0.86, 0.3, -0.1);
  const t = block(c, barn, G, fl(c, 1) + 1, { w: '#a9503a', t: '#efe3c8', open: [0], gh: 0.15 });
  shop(c, side(barn, 0), -side(barn, 0).hw + 0.04, side(barn, 0).hw - 0.04, G, 0.15, { fas: '#33463c', gl: '#57707a', ink: '#ffe6b0', aw: ['#5a7a3c'] });
  roof(c, barn, t, (barn[3] - barn[1]) * 0.42, '#b5603c', { ridgeU: true, kind: 'clipped_gable', wall: '#e8dcc0', trim: '#efe3c8' });
  const kiln = (u: number, v: number, r: number): void => {
    const h = 0.24 + 0.05 * c.z, w0: S = { cu: u, cv: v + r, nu: 0, nv: 1, hw: r };
    cyl(c, u, v, G, r, h, '#b05840', r, 16);
    cyl(c, u, v, G + h - 0.02, r + 0.01, 0.022, '#d9a884', r + 0.01, 16);
    const ch = r * 1.9;
    c.f.cyl(f.b.s, u, G + h, v, r + 0.02, ch, K(c, '#a84f34'), 16, r * 0.24);
    // white cowl with its vane
    const yc = G + h + ch;
    c.f.cyl(f.b.s, u, yc - 0.01, v, r * 0.3, r * 0.6, K(c, '#f6f1e4'), 10, 0.004);
    strut(c, [u, yc + r * 0.18, v], [u + r * 0.55, yc + r * 0.3, v], 0.007, '#f6f1e4');
    door(c, w0, 0, G, 0.03, 0.1, '#33463c');
    pane(c, w0, -0.022, 0.022, G + 0.16, G + 0.21, '#57707a', 0.6, 0.012);
    pane(c, { cu: u + r, cv: v, nu: 1, nv: 0, hw: r }, -0.022, 0.022, G + 0.12, G + 0.18, '#57707a', 0.6, 0.006);
  };
  kiln(U * 0.6, -V * 0.6, U * 0.31);
  kiln(U * 0.64, V * 0.08, U * 0.27);
  if (c.z > 1) kiln(U * 0.18, V * 0.2, U * 0.2);
  // hop garden: poles, wires and bines
  const n = 2 + c.z;
  for (let i = 0; i < n; i++) {
    const u = -U * 0.88 + (i * U * 0.7) / (n - 1);
    for (const v of [V * 0.42, V * 0.9]) strut(c, [u, G, v], [u, G + 0.15 * s, v], 0.005, '#7a5a3c');
    strut(c, [u, G + 0.15 * s, V * 0.42], [u, G + 0.15 * s, V * 0.9], 0.003, '#7a5a3c');
    for (let k = 0; k < 2 + c.z; k++) c.f.cyl(f.b.s, u, G + 0.004, V * (0.48 + (0.4 * k) / (1 + c.z)), 0.02, 0.14 * s, K(c, k % 2 ? '#6fa83c' : '#578f34'), 6, 0.009);
  }
  terrace(c, rc(c, 0.0, 0.5, 0.94, 0.95), G, ['#5a7a3c', '#efe3c8']);
  barrel(c, U * 0.32, -V * 0.02, G, 1.2); barrel(c, U * 0.32 + 0.05, -V * 0.02, G, 1.2);
}

/** Tall glass brewhall showing off rows of steel tanks, with a brick bar wing and a grain silo. */
function tankRoomTaproom(lot: Lot): void {
  const c = mk(lot, 271), { f, U, V, s } = c;
  ground(c, '#7f8890');
  const hall = rc(c, -0.92, -0.9, 0.42, -0.06), H = 0.34 + 0.06 * c.z;
  bx(c, grow(hall, 0.012), G, 0.02, '#d2a24a');
  // open glass front and right side; solid back and left; tanks behind the frames
  bx(c, [hall[0], hall[1], hall[2], hall[1] + 0.03], G + 0.02, H, '#e6e2d2');
  bx(c, [hall[0], hall[1] + 0.03, hall[0] + 0.03, hall[3]], G + 0.02, H, '#e6e2d2');
  glowFlat(c, [hall[0] + 0.032, hall[1] + 0.032, hall[2] - 0.014, hall[3] - 0.014], G + 0.0215, '#e8d2a4', 2.25);
  bx(c, grow(hall, 0.03), G + 0.02 + H, 0.026, '#d2a24a', '#5c7f8c');
  const n = 1 + c.z, r = Math.min((hall[2] - hall[0]) / (n * 2.5), (hall[3] - hall[1]) * 0.3);
  for (let i = 0; i < n; i++) {
    const u = hall[0] + 0.05 + ((i + 0.5) * (hall[2] - hall[0] - 0.06)) / n, v = hall[3] - r - 0.05;
    c.f.cyl(f.b.s, u, G + 0.022, v, r * 0.3, 0.058, K(c, '#c4ccd0'), 10, r);
    c.f.cyl(c.on ? f.b.e : f.b.s, u, G + 0.08, v, r, H - 0.16, K(c, '#eef1ee'), 14, r, undefined, c.on ? 3.2 : 0);
    c.f.dome(f.b.s, u, G + H - 0.08, v, r, K(c, '#eef3f5'), 14, 3, 0.5);
    for (const q of [0.3, 0.52, 0.74]) cyl(c, u, v, G + H * q, r + 0.005, 0.022, '#d8843a', r + 0.005, 14);
    lamp(c, u, v + r + 0.008, G + 0.04, 0.03, 0.01, 0.012, '#ffc46a', 2.7);
    lamp(c, u, v + r * 0.75, G + H - 0.012, r * 1.1, 0.01, 0.02, '#ffe0a8', 2.6);
  }
  for (const d of [0, 1]) {
    const w = side(hall, d), k = Math.max(3, Math.round((2 * w.hw) / 0.34));
    for (let i = 0; i <= k; i++) { const t = -w.hw + 0.009 + ((2 * w.hw - 0.018) * i) / k; sb(c, w, t - 0.006, t + 0.006, -0.012, 0.004, G + 0.02, H - 0.003, '#24303a', undefined, true); }
    for (const q of [0.52]) sb(c, w, -w.hw + 0.034, w.hw - 0.034, -0.01, -0.002, G + 0.02 + H * q, 0.009, '#24303a', undefined, true);
  }
  for (const k of [0.3, 0.7]) skylight(c, [hall[0] + (hall[2] - hall[0]) * k - 0.09 * s, hall[1] + 0.06, hall[0] + (hall[2] - hall[0]) * k + 0.09 * s, hall[3] - 0.06], G + 0.046 + H, '#d2a24a', '#7fa8b8', 2.25);
  pane(c, side([hall[0], hall[1], hall[2], hall[1] + 0.03], 0), -U * 0.62, U * 0.6, G + 0.05, G + H - 0.02, '#b8ccc8', 2.42, 0.006);
  // brick bar wing
  const bar = rc(c, -0.92, -0.04, 0.2, 0.42);
  const t = block(c, bar, G, 1, { w: '#b0563c', t: '#d2a24a', open: [0], blind: [2], gh: 0.16 });
  shop(c, side(bar, 0), -side(bar, 0).hw + 0.03, side(bar, 0).hw - 0.03, G, 0.16, { fas: '#24303a', gl: '#5f8ea0', ink: '#ffc46a', dr: '#d2a24a' });
  flatRoof(c, bar, t, '#d2a24a', '#a97c4c', 0.028, false);
  terrace(c, grow(bar, -0.03), t + 0.005, ['#d2a24a', '#2f8f9d'], 0.22 * s);
  // silo and pipe bridge
  const su = U * 0.7, sv = -V * 0.5, sr = U * 0.2;
  mcyl(c, su, sv, G + 0.07, sr * 0.3, 0.09, '#c9a24a', sr, 14);
  mcyl(c, su, sv, G + 0.16, sr, H, '#d8a63c', sr, 14);
  f.dome(f.b.m, su, G + 0.16 + H, sv, sr, K(c, '#e8c06a'), 14, 3, 0.6);
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mbx(c, [su + a * sr * 0.7 - 0.008, sv + b * sr * 0.7 - 0.008, su + a * sr * 0.7 + 0.008, sv + b * sr * 0.7 + 0.008], G, 0.18, '#24303a');
  f.hcylU(f.b.m, hall[2], su - sr * 0.9, sv, G + H * 0.8, 0.014 * s, K(c, '#d08a3c'), 8);
  terrace(c, rc(c, -0.9, 0.54, 0.94, 0.95), G, ['#2f8f9d', '#d2a24a', '#e8edf0']);
  for (let i = 0; i < 2 * c.z; i++) mcyl(c, U * 0.4 + (i % 4) * 0.055, V * (0.12 + 0.09 * (i >> 2)), G, 0.02, 0.045, '#c8d0d4', 0.02, 8);
}

/** Hexagonal timber halls grouped like comb cells, ringed by wildflowers and straw skeps. */
function skepGardenMeadery(lot: Lot): void {
  const c = mk(lot, 277), { f, U, V, s } = c;
  ground(c, '#b39a62');
  patch(c, rc(c, -0.96, -0.96, 0.96, 0.96), '#7aa348');
  const r = U * 0.36, dx = r * Math.sqrt(3);
  const cells: [number, number, number, string][] = [[-dx * 0.62, -V * 0.5, 0.2, '#e0a83a'], [dx * 0.52, -V * 0.5, 0.28, '#c98a2e'], [-dx * 0.05, V * 0.1, 0.16, '#efc05a']];
  cells.forEach(([u, v, h, col], i) => {
    const ring = ringAt(6, r, u, v, Math.PI / 6), H = h + 0.05 * (c.z - 1);
    loft(c, ringAt(6, r + 0.01, u, v, Math.PI / 6), ringAt(6, r + 0.01, u, v, Math.PI / 6), G, G + 0.024, '#8a7a5c');
    const t = mass(c, () => ring, G + 0.024, H, '#a8703c', '#5a7480', { masonry: true, top: '#7a4f2c', seed: i * 5 });
    loft(c, ringAt(6, r + 0.045, u, v, Math.PI / 6), ringAt(6, r + 0.045, u, v, Math.PI / 6), t - 0.002, t + 0.012, '#6b4526');
    const rh = r * 0.62;
    loft(c, ringAt(6, r + 0.045, u, v, Math.PI / 6), ringAt(6, r * 0.24, u, v, Math.PI / 6), t + 0.012, t + 0.012 + rh, col, col);
    glassLoft(c, ringAt(6, r * 0.2, u, v, Math.PI / 6), ringAt(6, r * 0.2, u, v, Math.PI / 6), t + 0.012 + rh, t + 0.05 + rh, '#8fb0a0', 0.8);
    loft(c, ringAt(6, r * 0.28, u, v, Math.PI / 6), ringAt(6, 0.006, u, v, Math.PI / 6), t + 0.05 + rh, t + 0.05 + rh + r * 0.24, '#6b4526', '#6b4526', false);
  });
  const fr = V * 0.1 + r * Math.cos(0);
  const w: S = { cu: -dx * 0.05, cv: fr * 0.999, nu: 0, nv: 1, hw: r };
  // porch at the lowest hall's front corner
  const po: R = [w.cu - 0.09 * s, fr - 0.05, w.cu + 0.09 * s, fr + 0.07 * s];
  posts(c, po, G, 0.115, '#6b4526', 0.4, 0.014, [0]);
  bx(c, grow(po, 0.014), G + 0.115, 0.014, '#e0a83a');
  lamp(c, w.cu, fr + 0.03 * s, G + 0.09, 0.02, 0.024, 0.02, '#ffd070');
  patch(c, [w.cu - 0.07 * s, fr - 0.03, w.cu + 0.07 * s, V * 0.99], '#d8b878', 2);
  // flower strips and skeps on stands
  const fl2 = ['#d85a7a', '#8a6fc0', '#f0d04a', '#e8edf0'];
  for (let i = 0; i < 4 * c.z; i++) {
    const k = i % 2 ? 1 : -1, u = k * U * (0.34 + 0.56 * hash01(c.seed, i, 5106)), v = V * (0.62 + 0.3 * hash01(c.seed, i, 5107));
    bush(c, u, v, 0.032 * s, fl2[i % 4]);
  }
  for (let i = 0; i < 2 + 2 * c.z; i++) {
    const right = i % 2 === 1, j = i >> 1;
    const u = right ? U * 0.86 : -U * 0.88, v = V * (0.02 + (0.5 * j) / (1 + c.z));
    bx(c, [u - 0.03 * s, v - 0.03 * s, u + 0.03 * s, v + 0.03 * s], G + 0.004, 0.028 * s, '#7a4f2c');
    f.dome(f.b.s, u, G + 0.004 + 0.028 * s, v, 0.034 * s, K(c, '#e2bd62'), 9, 4, 1.35);
  }
  tree(c, U * 0.84, -V * 0.84, 0.7 * s);
  barrel(c, w.cu + 0.14 * s, fr - 0.02, G + 0.006, 1.2);
}

/** Tapering white tower mill with a boat cap and four lattice sails, taproom wrapped round its foot. */
function windmillTap(lot: Lot): void {
  const c = mk(lot, 281), { f, U, V, s } = c;
  ground(c, '#a99470');
  patch(c, rc(c, -0.96, 0.4, 0.96, 0.96), '#73a04a');
  const mu = -U * 0.3, mv = -V * 0.34, r = U * 0.36, H = 0.42 + 0.16 * c.z;
  // taproom wings in an L
  const a = rc(c, 0.0, -0.9, 0.92, -0.36), b = rc(c, 0.46, -0.36, 0.92, 0.34);
  const t = block(c, a, G, fl(c, 1), { w: '#b4553c', t: '#f2e8d0' });
  roof(c, a, t, 0.13, '#7d4a34', { ridgeU: true, wall: '#b4553c', trim: '#f2e8d0' });
  block(c, b, G, fl(c, 1), { w: '#b4553c', t: '#f2e8d0', open: [3], blind: [2] });
  roof(c, [b[0], b[1] - V * 0.2, b[2], b[3]], t, 0.12, '#7d4a34', { ridgeU: false, wall: '#b4553c', trim: '#f2e8d0' });
  shop(c, side(b, 0), -side(b, 0).hw + 0.02, side(b, 0).hw - 0.02, G + 0.002, 0.138, { fas: '#2f5a4a', ink: '#ffe6b0', n: 3 });
  // tower
  loft(c, ringAt(12, r, mu, mv), ringAt(12, r * 0.92, mu, mv), G, G + 0.12, '#b4553c', '#b4553c', false);
  const y1 = loft(c, ringAt(12, r * 0.92, mu, mv), ringAt(12, r * 0.55, mu, mv), G + 0.12, G + H, '#f2e8d0');
  // stage
  loft(c, ringAt(12, r * 1.16, mu, mv), ringAt(12, r * 1.16, mu, mv), G + 0.15, G + 0.164, '#7a5534', '#b98a56');
  detail(f, () => {
    for (let i = 0; i < 12; i++) {
      const p = (i / 12) * Math.PI * 2, q = ((i + 1) / 12) * Math.PI * 2, k = r * 1.13;
      strut(c, [mu + Math.cos(p) * k, G + 0.2, mv + Math.sin(p) * k], [mu + Math.cos(q) * k, G + 0.2, mv + Math.sin(q) * k], 0.004, '#f2e8d0');
      strut(c, [mu + Math.cos(p) * k, G + 0.164, mv + Math.sin(p) * k], [mu + Math.cos(p) * k, G + 0.2, mv + Math.sin(p) * k], 0.004, '#f2e8d0');
    }
  });
  // cap
  f.ellipsoid(f.b.s, mu, y1, mv, r * 0.66, r * 0.42, r * 0.7, K(c, '#2f5a4a'), 12, 6);
  const hub: V3 = [mu, y1 + r * 0.12, mv + r * 0.86];
  strut(c, [mu, y1 + r * 0.1, mv], [hub[0], hub[1], hub[2] + 0.012], 0.018 * s, '#6b4a30');
  const L = Math.min(H * 0.72, r * 1.75, U * 0.66);
  for (let i = 0; i < 4; i++) {
    const p = Math.PI / 4 + 0.2 + (i * Math.PI) / 2, dx = Math.cos(p), dy = Math.sin(p);
    strut(c, hub, [hub[0] + dx * L, hub[1] + dy * L, hub[2]], 0.007 * s, '#6b4a30');
    // sail frame on one side of the stock
    const px = -dy, py = dx, w = L * 0.24;
    const P = (d: number, o: number): V3 => [hub[0] + dx * d + px * o, hub[1] + dy * d + py * o, hub[2] - 0.004];
    const col = K(c, '#f6f0de');
    f.quad(f.b.s, P(L * 0.22, 0.01), P(L, 0.01), P(L, w), P(L * 0.22, w), col);
    f.quad(f.b.s, P(L * 0.22, w), P(L, w), P(L, 0.01), P(L * 0.22, 0.01), shade(col, 0.9));
    detail(f, () => { for (let k = 0; k <= 4; k++) { const d = L * (0.22 + 0.78 * (k / 4)); strut(c, [P(d, 0)[0], P(d, 0)[1], hub[2] + 0.002], [P(d, w)[0], P(d, w)[1], hub[2] + 0.002], 0.003, '#8a6a48'); } });
  }
  const w0: S = { cu: mu, cv: mv + r, nu: 0, nv: 1, hw: r };
  door(c, w0, 0, G, 0.036, 0.1, '#2f5a4a', '#f2e8d0');
  for (let k = 0; k < 1 + c.z; k++) {
    const y = G + 0.22 + k * 0.12, rr = r * 0.92 - (r * 0.37 * (y - G - 0.12)) / (H - 0.12);
    if (y > y1 - 0.09) break;
    pane(c, { cu: mu + rr, cv: mv, nu: 1, nv: 0, hw: r }, -0.02, 0.02, y, y + 0.05, '#4b6272', 0.65, 0.004);
    pane(c, { cu: mu, cv: mv + rr, nu: 0, nv: 1, hw: r }, -0.02, 0.02, y, y + 0.05, '#4b6272', 0.65, 0.004);
  }
  patch(c, rc(c, -0.9, 0.44, 0.36, 0.92), '#cdb083', 2);
  terrace(c, rc(c, -0.86, 0.46, 0.34, 0.92), G + 0.005, ['#2f5a4a', '#e8b84a', '#f2e8d0']);
  for (let i = 0; i < 3; i++) barrel(c, U * 0.54 + i * 0.055, V * 0.5, G + 0.003, 1.2);
  tree(c, U * 0.8, V * 0.8, 0.7 * s);
}

/** Cask cellar dug into a turf mound: stone front, three great barrel-end doors and vent stacks in the grass. */
function turfCaskCellar(lot: Lot): void {
  const c = mk(lot, 283), { f, U, V, s } = c;
  ground(c, '#a3906e');
  const m = rc(c, -0.95, -0.95, 0.95, 0.12), H = 0.22 + 0.05 * c.z;
  const cu = 0, seg = 9;
  // turf mound: half-ellipse profile running front to back
  const pr = (i: number): [number, number] => { const a = (i / seg) * Math.PI; return [cu + Math.cos(a) * m[2], G + Math.sin(a) * H * 1.12]; };
  for (let i = 0; i < seg; i++) {
    const [ua, ya] = pr(i), [ub, yb] = pr(i + 1), bk = 0.72;
    const g = K(c, i % 2 ? '#6b9c44' : '#5f9040');
    f.quad(f.b.s, [ua, ya, m[3] - 0.03], [ua * bk, G + (ya - G) * 0.8, m[1]], [ub * bk, G + (yb - G) * 0.8, m[1]], [ub, yb, m[3] - 0.03], g);
    f.tri(f.b.s, [0, G, m[1]], [ub * bk, G + (yb - G) * 0.8, m[1]], [ua * bk, G + (ya - G) * 0.8, m[1]], K(c, '#4f7a38'));
  }
  // stepped stone front
  const n = 3, w: S = { cu: 0, cv: m[3], nu: 0, nv: 1, hw: m[2] };
  for (const [a, h] of [[0.94, 0.6], [0.72, 0.92], [0.44, 1.22]]) bx(c, [-U * a, m[3] - 0.034 - h * 0.004, U * a, m[3] - 0.004 + h * 0.003], G, H * h, '#c2a77a', '#e0cba0');
  const wf: S = { ...w, cv: m[3] + 0.0006 };
  const r = Math.min(U * 0.2, H * 0.4);
  for (let i = 0; i < n; i++) {
    const t = (i - 1) * U * 0.56, yr = G + r + 0.02;
    disc(c, wf, t, yr, r + 0.02, '#7a5a3c', 0.006, 0, 18);
    disc(c, wf, t, yr, r, i === 1 ? '#c98a4a' : '#b5763c', 0.01, 0, 18);
    for (const k of [-0.5, 0, 0.5]) fc(c, wf, t + r * k - 0.004, t + r * k + 0.004, yr - r * 0.8, yr + r * 0.8, K(c, '#7a4f2c'), 0.013);
    if (i === 1) { fc(c, wf, t - r * 0.4, t + r * 0.4, G + 0.02, yr + r * 0.3, K(c, '#2f5145'), 0.0155); pane(c, wf, t - r * 0.28, t + r * 0.28, yr - r * 0.1, yr + r * 0.2, '#5a7480', 0.75, 0.018); }
    else { pane(c, wf, t - r * 0.3, t + r * 0.3, yr - r * 0.25, yr + r * 0.25, '#5a7480', 0.7, 0.016); }
    lamp(c, t + r + 0.04, m[3] + 0.016, yr + r * 0.6, 0.018, 0.028, 0.018, '#ffce7a');
  }
  sign(c, wf, -U * 0.28, U * 0.28, G + H * 0.98, G + H * 1.14, '#2f5145', '#ffe0a0', 0.004);
  // vents, sheep-cropped turf details
  for (const [a, b] of [[-0.42, -0.4], [0.36, -0.62], [0.12, -0.2]]) {
    const y = G + Math.sin(Math.acos(a)) * H * 0.9;
    mcyl(c, a * U, b * V, y, 0.02 * s, 0.1 * s, '#b5763c', 0.02 * s, 8);
    mcyl(c, a * U, b * V, y + 0.1 * s, 0.034 * s, 0.024 * s, '#d9a05a', 0.004, 8);
  }
  // cask yard and trestle tables
  patch(c, rc(c, -0.95, 0.16, 0.95, 0.95), '#c4aa7e');
  for (let i = 0; i < 2 + c.z; i++) {
    const u = -U * 0.88 + i * 0.075 * s;
    f.hcylV(f.b.s, V * 0.24, V * 0.24 + 0.09 * s, u, G + 0.034 * s, 0.03 * s, K(c, '#a8703c'), 10);
    if (i) f.hcylV(f.b.s, V * 0.24, V * 0.24 + 0.09 * s, u - 0.0375 * s, G + 0.085 * s, 0.03 * s, K(c, '#c08a50'), 10);
  }
  terrace(c, rc(c, -0.5, 0.36, 0.94, 0.94), G + 0.004, ['#2f5145', '#d9a05a', '#efe3c8']);
  tree(c, -U * 0.84, V * 0.76, 0.75 * s);
}

/** Converted firehouse: red engine doors, tall hose-drying tower and a pole-sign bell. */
function firehouseTaproom(lot: Lot): void {
  const c = mk(lot, 293), { f, U, V, s } = c;
  ground(c, '#8a8d90');
  const m = rc(c, -0.6, -0.92, 0.92, 0.26);
  const t = block(c, m, G, fl(c, 1) + 1, { w: '#ad4334', t: '#f0dfb8', open: [0], gh: 0.18 });
  flatRoof(c, m, t, '#f0dfb8', '#7a5548', 0.034);
  const w0 = side(m, 0), n = 1 + c.z, cell = (2 * w0.hw) / n;
  skylight(c, [m[0] + (m[2] - m[0]) * 0.46, m[1] + (m[3] - m[1]) * 0.42, m[2] - 0.06, m[1] + (m[3] - m[1]) * 0.76], t + 0.004, '#f0dfb8');
  for (let i = 0; i < n; i++) {
    const p = -w0.hw + i * cell + 0.03, q = p + cell - 0.06;
    fc(c, w0, p - 0.012, q + 0.012, G, G + 0.15, K(c, '#f0dfb8'), 0.008);
    fc(c, w0, p, q, G + 0.004, G + 0.07, K(c, '#c8342a'), 0.0115);
    pane(c, w0, p, q, G + 0.072, G + 0.138, '#5f8494', 0.72, 0.0115);
    for (let k = 1; k < 4; k++) fc(c, w0, p + ((q - p) * k) / 4 - 0.004, p + ((q - p) * k) / 4 + 0.004, G + 0.004, G + 0.138, K(c, '#8f241e'), 0.0145);
    lamp(c, w0.cu + p - 0.016, w0.cv + 0.022, G + 0.13, 0.016, 0.026, 0.016, '#ff7a4a');
  }
  // crenellated centre gable with sign
  bx(c, [w0.cu - U * 0.3, m[3] - 0.03, w0.cu + U * 0.3, m[3] + 0.004], t, 0.1 * s, '#ad4334', '#f0dfb8');
  sign(c, { ...w0, cv: m[3] + 0.004 }, -U * 0.26, U * 0.26, t + 0.025 * s, t + 0.08 * s, '#2e3a44', '#ffd070', 0.006);
  // hose tower
  const tw = rc(c, -0.94, -0.62, -0.54, -0.22), H = t + 0.24 * s;
  bx(c, tw, G, H - G, '#9a3a2e');
  for (const d of [0, 1, 3]) {
    const w = side(tw, d);
    fc(c, w, -w.hw * 0.18, w.hw * 0.18, G + 0.05, H - 0.16 * s, K(c, '#f0dfb8'), 0.004);
    for (let k = 0; k < 3; k++) pane(c, w, -w.hw * 0.13, w.hw * 0.13, G + 0.08 + ((H - 0.3) * k) / 3, G + 0.05 + ((H - 0.3) * (k + 0.8)) / 3, '#4b6272', 0.6, 0.008);
    arch(c, w, -w.hw * 0.42, H - 0.12 * s, w.hw * 0.26, 0.09 * s, '#3a2f2c', 0, 0.005);
    arch(c, w, w.hw * 0.42, H - 0.12 * s, w.hw * 0.26, 0.09 * s, '#3a2f2c', 0, 0.005);
  }
  bx(c, grow(tw, 0.016), H - 0.012, 0.022, '#f0dfb8');
  roof(c, tw, H + 0.01, (tw[2] - tw[0]) * 0.6, '#4d6a62', { kind: 'hip', overhang: 0.03, trim: '#f0dfb8' });
  // apron, vintage engine used as an outdoor bar, tables
  patch(c, [m[0], m[3], m[2], V * 0.98], '#a3a6a8');
  for (let i = 0; i < n; i++) patch(c, [m[0] + (i + 0.5) * cell - 0.006, m[3] + 0.02, m[0] + (i + 0.5) * cell + 0.006, V * 0.94], '#e8c33c', 2);
  const eu = -U * 0.72, ev = V * 0.42, L = 0.17 * s, W = 0.055 * s;
  bx(c, [eu - W, ev - L, eu + W, ev + L * 0.55], G + 0.02 * s, 0.05 * s, '#d2352a');
  bx(c, [eu - W, ev + L * 0.1, eu + W, ev + L * 0.5], G + 0.07 * s, 0.045 * s, '#d2352a', '#f0dfb8');
  bx(c, [eu - W * 0.7, ev + L * 0.55, eu + W * 0.7, ev + L], G + 0.02 * s, 0.045 * s, '#d2352a');
  for (const a of [-1, 1]) for (const b of [-0.6, 0.7]) f.hcylU(f.b.s, eu + a * W - 0.01, eu + a * W + 0.01, ev + L * b, G + 0.022 * s, 0.022 * s, K(c, '#3a3d42'), 8);
  strut(c, [eu, G + 0.13 * s, ev - L], [eu, G + 0.13 * s, ev + L * 0.9], 0.008 * s, '#d9b25a', true);
  terrace(c, rc(c, -0.44, 0.44, 0.92, 0.95), G + 0.005, ['#c8342a', '#f0dfb8']);
  tree(c, -U * 0.8, -V * 0.8, 0.7 * s);
}

/** Saw-tooth tram depot with a preserved tram parked across the doors as the beer counter. */
function tramDepotTaproom(lot: Lot): void {
  const c = mk(lot, 307), { f, U, V, s } = c;
  ground(c, '#8d8478');
  const m = rc(c, -0.94, -0.92, 0.94, 0.02), h0 = 0.17 + 0.03 * c.z;
  const t = block(c, m, G, 1, { w: '#c9853e', t: '#f2e2bc', gh: h0, open: [0], wh: 0.07 });
  const n = 1 + c.z, cell = (m[2] - m[0]) / n;
  for (let i = 0; i < n; i++) {
    const u0 = m[0] + i * cell, u1 = u0 + cell, hh = cell * 0.36;
    // steep glazed face to the right, tiled slope to the left
    const a: V3[] = [[u0, t, m[1]], [u0, t, m[3]], [u1 - 0.02, t + hh, m[3]], [u1 - 0.02, t + hh, m[1]]];
    f.quad(f.b.s, a[0], a[1], a[2], a[3], K(c, '#7d4a3a'));
    f.quad(f.b.g, [u1, t, m[3]], [u1, t, m[1]], [u1 - 0.02, t + hh, m[1]], [u1 - 0.02, t + hh, m[3]], dayGlassTint(K(c, '#7fa8b4'), WARM_LIT, c.on, 0.15), c.on ? 0.6 : 0);
    f.tri(f.b.s, [u0, t, m[3]], [u1, t, m[3]], [u1 - 0.02, t + hh, m[3]], K(c, '#c9853e'));
    f.tri(f.b.s, [u1, t, m[1]], [u0, t, m[1]], [u1 - 0.02, t + hh, m[1]], K(c, '#c9853e'));
    mbx(c, [u1 - 0.028, m[1] - 0.008, u1 - 0.012, m[3] + 0.008], t + hh - 0.004, 0.014, '#f2e2bc');
    strut(c, [u0 + 0.004, t + 0.008, m[3] + 0.004], [u1 - 0.02, t + hh + 0.004, m[3] + 0.004], 0.007, '#f2e2bc');
    const w = side(m, 0), p = -w.hw + (i + 0.5) * cell;
    arch(c, w, p, G, Math.min(cell * 0.36, h0 * 0.76), h0 * 0.86, '#f2e2bc', 0, 0.004);
    arch(c, w, p, G, Math.min(cell * 0.32, h0 * 0.7), h0 * 0.8, '#567a86', 0.68, 0.008);
    disc(c, w, u1 - w.cu - cell * 0.27, t + hh * 0.34, 0.035 * s, '#f2e2bc', 0.005);
    disc(c, w, u1 - w.cu - cell * 0.27, t + hh * 0.34, 0.026 * s, '#ffcf7a', 0.008, 2.6);
  }
  // tram on rails across the front
  const cv = V * 0.36, L = Math.min(U * 0.62, 0.62), W = 0.075 * s;
  for (const d of [-1, 1]) mbx(c, [-U * 0.96, cv + d * W * 0.7 - 0.005, U * 0.96, cv + d * W * 0.7 + 0.005], G, 0.006, '#d2d6da');
  const r: R = [-U * 0.2 - L * 0.7, cv - W, -U * 0.2 + L * 0.7, cv + W], y = G + 0.03 * s;
  bx(c, grow(r, -0.02), G + 0.006, 0.03 * s, '#3f444a');
  bx(c, r, y, 0.07 * s, '#2f6f5c');
  f.rbox(f.b.g, r[0] + 0.006, r[1] + 0.006, r[2] - 0.006, r[3] - 0.006, y + 0.07 * s, 0.045 * s, dayGlassTint(K(c, '#5a7a86'), WARM_LIT, c.on, 0.15), { e: c.on ? 0.8 : 0 });
  for (const d of [0, 2]) { const w = side(r, d); for (let i = 0; i <= 6; i++) sb(c, w, -w.hw + (i * (2 * w.hw - 0.012)) / 6, -w.hw + (i * (2 * w.hw - 0.012)) / 6 + 0.012, -0.012, 0, y + 0.07 * s, 0.045 * s + 0.002, '#f2e2bc'); sb(c, w, -w.hw + 0.005, w.hw - 0.005, 0, 0.005, y + 0.03 * s, 0.012 * s, '#e0b24a'); }
  bx(c, grow(r, 0.012), y + 0.115 * s, 0.016 * s, '#f2e2bc', '#d9c48f');
  strut(c, [-U * 0.2, y + 0.13 * s, cv], [-U * 0.2 - 0.12 * s, y + 0.2 * s, cv], 0.005, '#3f444a', true);
  // wires, tables, kegs
  longTables(c, rc(c, -0.94, 0.58, 0.8, 0.96), G, '#c9853e');
  for (let i = 0; i < 3 + c.z; i++) barrel(c, U * 0.56 + (i % 3) * 0.055, cv - 0.02 + (i > 2 ? 0.06 : 0), G + 0.006, 1.2);
  lampAt(c, U * 0.9, V * 0.9); lampAt(c, -U * 0.9, V * 0.5);
}

/** Stepped brewpub with hop trellises climbing over a roof farm, timber fins and a rain tank. */
function hopFarmBrewpub(lot: Lot): void {
  const c = mk(lot, 311), { f, U, V, s } = c;
  ground(c, '#9aa08c');
  const n = fl(c, 2);
  const a = rc(c, -0.9, -0.92, 0.1, 0.36), b = rc(c, 0.1, -0.92, 0.9, 0.1);
  const lev = (r: R, k: number, y: number): number => {
    const H = 0.13 * k;
    mass(c, () => rectRing(...r), y, H, '#c98f56', '#6aa0a8', { top: '#d9b27c', n: k });
    detail(f, () => {
      for (const d of [0, 1]) { const w = side(r, d), m = Math.round((2 * w.hw) / 0.05); for (let i = 0; i <= m; i++) { const t = -w.hw + 0.012 + ((2 * w.hw - 0.024) * i) / m; sb(c, w, t - 0.004, t + 0.004, 0.002, 0.03, y + 0.13, H - 0.13, '#a96a38'); } }
    });
    return y + H + 0.03;
  };
  const ya = lev(a, n, G), yb = lev(b, n + 2, G);
  parapet(f, a[0], a[1], a[2], a[3], ya, 0.022, 0.014, K(c, '#f2ead2'));
  parapet(f, b[0], b[1], b[2], b[3], yb, 0.022, 0.014, K(c, '#f2ead2'));
  // hop trellis tunnels
  const trel = (r: R, y: number, k: number): void => {
    bx(c, grow(r, -0.02), y, 0.014, '#6b4a30', '#7a5a3a');
    for (let i = 0; i < k; i++) {
      const u = r[0] + 0.06 + ((i + 0.5) * (r[2] - r[0] - 0.12)) / k, h = 0.15 * s;
      for (const v of [r[1] + 0.05, r[3] - 0.05]) strut(c, [u, y, v], [u, y + h - 0.006, v], 0.0045, '#e8dcc0');
      strut(c, [u, y + h, r[1] + 0.05], [u, y + h, r[3] - 0.05], 0.006, '#e8dcc0');
      const m = 2 + 2 * c.z;
      for (let j = 0; j < m; j++) f.cyl(f.b.s, u, y + 0.012, r[1] + 0.07 + ((j + 0.5) * (r[3] - r[1] - 0.14)) / m, 0.03 * s * 0.8, h * 0.94, K(c, j % 2 ? '#7fb83e' : '#5f9a36'), 6, 0.012);
    }
  };
  trel([a[0], a[1], a[2], a[1] + (a[3] - a[1]) * 0.62], ya, 1 + c.z);
  trel(b, yb, 1 + c.z);
  terrace(c, [a[0] + 0.02, a[1] + (a[3] - a[1]) * 0.66, a[2] - 0.02, a[3] - 0.02], ya, ['#e8b84a', '#d2543f'], 0.2 * s);
  // copper brew kettles behind the corner glass
  const kv = V * 0.36, ku = U * 0.44;
  bx(c, rc(c, 0.14, 0.12, 0.88, 0.56), G, 0.02, '#c98f56', '#d9b27c');
  for (let i = 0; i < 1 + (c.z > 1 ? 1 : 0); i++) {
    const u = ku + (i - (c.z > 1 ? 0.5 : 0)) * U * 0.36, r = U * 0.14;
    f.cyl(f.b.m, u, G + 0.02, kv, r, 0.09 * s, K(c, '#c9713c'), 14);
    f.dome(f.b.m, u, G + 0.02 + 0.09 * s, kv, r, K(c, '#dd8a4e'), 14, 4, 0.7);
    mcyl(c, u, kv, G + 0.02 + 0.09 * s + r * 0.66, r * 0.16, 0.08 * s, '#c9713c', r * 0.1, 8);
  }
  const w0 = side(a, 0);
  sb(c, w0, -w0.hw + 0.02, w0.hw - 0.02, 0, 0.06 * s, G + 0.114, 0.014, '#e8b84a');
  sign(c, w0, -w0.hw * 0.7, w0.hw * 0.7, G + 0.142, G + 0.142 + 0.045 * s, '#33463c', '#ffe0a0', 0.036);
  terrace(c, rc(c, -0.92, 0.5, 0.06, 0.95), G, ['#e8b84a', '#f2ead2']);
  mcyl(c, U * 0.8, V * 0.8, G, 0.07 * s, 0.13 * s, '#7fa8b0', 0.07 * s, 12);
  planter(c, rc(c, 0.12, 0.72, 0.6, 0.86), G, '#c98f56', '#6fa83c');
}

/* ------------------------------------------------------------------------------------------ */
/* Bistros                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** L-plan canteen with roof monitors, three steaming kitchen stacks and a giant noodle bowl on the corner. */
function steamStackNoodles(lot: Lot): void {
  const c = mk(lot, 313), { f, U, V, s } = c;
  ground(c, '#a08c7a');
  const a = rc(c, -0.92, -0.92, 0.92, -0.2), b = rc(c, -0.92, -0.2, -0.2, 0.6), n = fl(c, 1);
  const t = block(c, a, G, n, { w: '#c8432e', t: '#f4dfa8', open: [0], gh: 0.16 });
  block(c, b, G, n, { w: '#c8432e', t: '#f4dfa8', open: [0, 1], blind: [2], gh: 0.16 });
  flatRoof(c, a, t, '#f4dfa8', '#7a4a3c', 0.03, false);
  flatRoof(c, b, t + 0.001, '#f4dfa8', '#7a4a3c', 0.03, false);
  shop(c, side([b[2], a[1], a[2], a[3]], 0), -U * 0.54, U * 0.54, G, 0.16, { fas: '#2c3a3a', gl: '#5a7a80', ink: '#ffd070', aw: ['#f0b840'] });
  shop(c, side(b, 0), -U * 0.34, U * 0.34, G, 0.16, { fas: '#2c3a3a', gl: '#5a7a80', ink: '#ffd070', aw: ['#f0b840'] });
  shop(c, side(b, 1), -V * 0.36, V * 0.32, G, 0.16, { fas: '#2c3a3a', gl: '#5a7a80' });
  skylight(c, rc(c, -0.76, -0.12, -0.36, 0.2), t + 0.004, '#f4dfa8');
  // kitchen with steel stacks
  const k = rc(c, 0.1, -0.84, 0.84, -0.4);
  bx(c, k, t, 0.075, '#2f8f86', '#5c6a70');
  for (let i = 0; i < 3; i++) {
    const u = k[0] + ((i + 0.5) * (k[2] - k[0])) / 3, v = (k[1] + k[3]) / 2, h = (0.2 - i * 0.03) * s;
    mcyl(c, u, v, t + 0.074, 0.032 * s, h, '#d0d8dc', 0.032 * s, 10);
    mcyl(c, u, v, t + 0.074 + h, 0.048 * s, 0.022 * s, '#f0b840', 0.01, 10);
    if (c.on) detail(f, () => smokePuffs(f, u, t + 0.074 + h + 0.03, v, 0.022 * s, 3, rgb('#eef0ee'), 6, 3));
  }
  // giant bowl on the front corner
  const bu = -U * 0.56, bv = V * 0.4, r = U * 0.22, y = t + 0.03;
  cyl(c, bu, bv, y - 0.024, r * 0.45, 0.04, '#e8c86a', r * 0.5, 12);
  f.cyl(f.b.s, bu, y + 0.014, bv, r * 0.5, r * 0.62, K(c, '#2f6fa8'), 16, r, K(c, '#f0d890'));
  cyl(c, bu, bv, y + 0.014 + r * 0.56, r * 1.03, r * 0.1, '#f6f0e0', r * 1.03, 16, '#f2d27a');
  const yb = y + 0.014 + r * 0.66;
  for (let i = 0; i < 4; i++) f.ellipsoid(f.b.s, bu + Math.cos(i * 1.7) * r * 0.42, yb, bv + Math.sin(i * 1.7) * r * 0.42, r * 0.34, r * 0.16, r * 0.3, K(c, i % 2 ? '#f6dc92' : '#e8b85c'), 8, 4);
  f.ellipsoid(f.b.s, bu + r * 0.1, yb + r * 0.12, bv + r * 0.1, r * 0.2, r * 0.12, r * 0.2, K(c, '#f8f4ea'), 8, 4);
  // chopsticks laid flat across the rim, never standing in the bowl
  for (const d of [0.48, 0.66]) strut(c, [bu + r * (d - 0.74), yb + 0.01 * s, bv + r * (d + 0.74)], [bu + r * (d + 0.74), yb + 0.01 * s, bv + r * (d - 0.74)], 0.0055 * s, '#8a3a24');
  // yard tables
  patch(c, rc(c, -0.14, -0.14, 0.92, 0.92), '#c9ad84');
  terrace(c, rc(c, -0.02, 0.06, 0.92, 0.92), G + 0.004, ['#c8432e', '#f0b840', '#2f8f86']);
  for (let i = 0; i < 2 + c.z; i++) crate(c, -U * 0.86 + i * 0.06, V * 0.74, G, i % 2 ? '#6fa83c' : '#e8e0c0', 1.2);
  lampAt(c, U * 0.92, V * 0.94);
}

/** Ochre trattoria around a paved court: arched loggia, vine pergola, well and cypresses. */
function trattoriaCourtyard(lot: Lot): void {
  const c = mk(lot, 317), { f, U, V, s } = c;
  ground(c, '#b9996c');
  const back = rc(c, -0.92, -0.92, 0.92, -0.42), L = rc(c, -0.92, -0.42, -0.46, 0.66), Rr = rc(c, 0.46, -0.42, 0.92, 0.3);
  const w = '#e0a04a', tr = '#f4e6c4', tile = '#b9603c', n = fl(c, 1);
  const tb = block(c, back, G, n + 1, { w, t: tr, g: '#3f5a50', open: [0] });
  roof(c, back, tb, 0.1, tile, { ridgeU: true, wall: w, trim: tr });
  chim(c, U * 0.5, -V * 0.7, tb + 0.05, 0.13, '#e0a04a');
  const tl = block(c, L, G, n, { w, t: tr, g: '#3f5a50', open: [1], blind: [2] });
  roof(c, [L[0], L[1] - 0.05, L[2], L[3]], tl, 0.08, tile, { ridgeU: false, wall: w, trim: tr });
  arches(c, side(L, 1), -V * 0.5, V * 0.5, 2 + c.z, G + 0.004, 0.115, tr, '#5f6a5a', 0.65);
  const t2 = block(c, Rr, G, 1, { w: '#c97a4a', t: tr, g: '#3f5a50', open: [3], blind: [2], gh: 0.15 });
  roof(c, [Rr[0], Rr[1] - 0.05, Rr[2], Rr[3]], t2, 0.075, tile, { ridgeU: false, wall: '#c97a4a', trim: tr });
  arches(c, side(Rr, 3), -V * 0.33, V * 0.33, 1 + c.z, G + 0.004, 0.115, tr, '#5f6a5a', 0.65);
  door(c, side(L, 0), 0, G, 0.032, 0.095, '#3f6a4a', tr);
  // shutters on the courtyard front
  arches(c, side(back, 0), -U * 0.4, U * 0.4, 1 + c.z, G + 0.004, 0.115, tr, '#5f6a5a', 0.7);
  patch(c, rc(c, -0.45, -0.41, 0.45, 0.95), '#d9bd8c');
  // vine pergola over the tables
  const p = rc(c, -0.34, -0.22, 0.34, 0.42), ph = 0.13;
  posts(c, p, G + 0.0025, ph, '#8a5f3b', 0.26 * s, 0.014);
  for (let i = 0; i <= 4 + 2 * c.z; i++) { const v = p[1] + ((p[3] - p[1]) * i) / (4 + 2 * c.z); f.rbox(f.b.s, p[0] - 0.02, v - 0.005, p[2] + 0.02, v + 0.005, G + ph + 0.002, 0.009, K(c, '#8a5f3b')); }
  for (let i = 0; i < 5 * c.z; i++) {
    const u = p[0] + (p[2] - p[0]) * hash01(c.seed, i, 5110), v = p[1] + (p[3] - p[1]) * hash01(c.seed, i, 5111);
    f.ellipsoid(f.b.s, u, G + ph + 0.018 + i * 0.0013, v, 0.05 * s, 0.014, 0.042 * s, K(c, i % 3 ? '#6b9a3c' : '#7a4a7a'), 7, 4);
  }
  terrace(c, grow(p, -0.02), G + 0.0025, null, 0.2 * s);
  bulbs(c, [p[0], G + ph, p[3]], [p[2], G + ph, p[3]], 5 + 2 * c.z);
  // well, cypresses, pots
  cyl(c, 0, V * 0.68, G + 0.0025, 0.05 * s, 0.045 * s, '#d8c49a', 0.05 * s, 10, '#3f6a78');
  for (const d of [-1, 1]) strut(c, [d * 0.045 * s, G + 0.04 * s, V * 0.68], [d * 0.045 * s, G + 0.12 * s, V * 0.68], 0.006, '#6b4630');
  bx(c, [-0.055 * s, V * 0.68 - 0.01, 0.055 * s, V * 0.68 + 0.01], G + 0.12 * s, 0.01, '#6b4630');
  for (const [a, b] of [[-0.84, 0.84], [-0.6, 0.86], [0.62, 0.5], [0.86, 0.5], [0.62, 0.84], [0.86, 0.84]]) {
    f.cyl(f.b.s, a * U, G, b * V, 0.03 * s, 0.2 * s, K(c, '#3f6f3a'), 7, 0.004);
  }
}

/** South Indian canteen: a deep pillared veranda under steep terracotta tiles, raised roof monitor, coconut and banana plants. */
function dosaCanteen(lot: Lot): void {
  const c = mk(lot, 331), { f, U, V, s } = c;
  ground(c, '#b88a5a');
  const o = rc(c, -0.84, -0.86, 0.84, 0.42), m = grow(o, -0.085 * (0.8 + 0.2 * c.z));
  bx(c, o, G, 0.034, '#c9bda4', '#dccfb2');
  const y = G + 0.034, h = 0.22;
  block(c, m, y, 1, { w: '#f2c94e', t: '#f6ecd0', g: '#4a5a50', gh: h, open: [0], noCor: true });
  const w0 = side(m, 0), k = 2 + 2 * c.z;
  door(c, w0, 0, y, 0.04, 0.125, '#2f7a6a', '#7a4a2c');
  for (let i = 0; i < k; i++) {
    const p = (i < k / 2 ? -1 : 1) * (0.075 + ((i % (k / 2)) + 0.5) * ((w0.hw - 0.09) / (k / 2)));
    fc(c, w0, p - 0.03, p + 0.03, y + 0.03, y + 0.13, K(c, '#2f7a6a'), 0.004);
    pane(c, w0, p - 0.022, p + 0.022, y + 0.037, y + 0.123, '#5a6a60', 0.7, 0.007);
  }
  // timber veranda pillars on the plinth edge
  posts(c, grow(o, -0.012), y, h - 0.02, '#7a3f24', 0.17 * (0.7 + 0.3 * c.s), 0.018);
  for (const d of [0, 1, 2, 3]) sb(c, side(grow(o, -0.012), d), -side(o, d).hw + 0.014, side(o, d).hw - 0.014, -0.019, 0.001, y + h - 0.022, 0.018, '#7a3f24');
  // two-tier tiled roof
  const r1 = grow(o, -0.002), mid = grow(o, -0.24 * (0.55 + 0.45 * c.z) * 0.9), hr = 0.13 * (0.7 + 0.3 * c.z);
  const nc = 6, tier = (q: number): R => [0, 1, 2, 3].map((i) => r1[i] + (mid[i] - r1[i]) * q) as R;
  for (let i = 0; i < nc; i++) { const ya = y + h - 0.004 + ((hr + 0.004) * i) / nc; loft(c, rectRing(...grow(tier(i / nc), i ? 0.005 : 0)), rectRing(...tier((i + 1) / nc)), ya, y + h - 0.004 + ((hr + 0.004) * (i + 1)) / nc, ['#b5532f', '#c76a40', '#a64a2c'][i % 3], '#8a4a34', i === nc - 1); }
  loft(c, rectRing(...grow(r1, 0.004)), rectRing(...grow(r1, 0.004)), y + h - 0.014, y + h - 0.003, '#7a3f24');
  const cl = grow(mid, 0.004), ch = 0.05;
  bx(c, cl, y + h + hr - 0.002, ch, '#f6ecd0');
  for (const d of [0, 1, 2, 3]) { const w = side(cl, d), q = Math.max(2, Math.round((2 * w.hw) / 0.09)); for (let i = 0; i < q; i++) pane(c, w, -w.hw + ((i + 0.18) * 2 * w.hw) / q, -w.hw + ((i + 0.82) * 2 * w.hw) / q, y + h + hr + 0.012, y + h + hr + 0.04, '#5a6a60', 0.6); }
  roof(c, cl, y + h + hr + ch - 0.002, (cl[3] - cl[1]) * 0.36, '#b5532f', { kind: 'hip', overhang: 0.035, trim: '#7a3f24' });
  // warm lamps under the beam and lamplight on the veranda floor
  for (const d of [0, 1]) {
    const w = side(grow(o, -0.03), d), q = 2 + 2 * c.z;
    for (let i = 0; i < q; i++) { const p = at(w, -w.hw + ((i + 0.5) * 2 * w.hw) / q, 0, 0); lamp(c, p[0], p[2], y + h - 0.05, 0.02, 0.026, 0.02, '#ffd08a', 2.7); }
  }
  glowFlat(c, [m[0], m[3] + 0.012, o[2] - 0.034, o[3] - 0.034], y + 0.002, '#e2cfa6', 2.3); glowFlat(c, [m[2] + 0.012, m[1], o[2] - 0.034, m[3] + 0.012], y + 0.002, '#e2cfa6', 2.3);
  sign(c, { ...side(o, 0), cv: o[3] + 0.004 }, -U * 0.2, U * 0.2, y + h - 0.036, y + h - 0.003 + 0.004, '#2f7a6a', '#ffe08a', 0.03);
  bx(c, rc(c, -0.14, 0.42, 0.14, 0.5), G, 0.017, '#c9bda4');
  // yard: tables with banana-leaf green tops, plants, palms
  for (const [a, b] of [[-0.86, 0.6], [0.88, 0.6], [0.92, -0.92]]) {
    const u = a * U, v = b * V, H = 0.26 * s;
    f.cyl(f.b.s, u, G, v, 0.012 * s, H, K(c, '#9a7a4c'), 6, 0.007 * s);
    for (let i = 0; i < 7; i++) {
      const p = (i / 7) * Math.PI * 2, L = Math.min(0.11 * s, c.U + 0.02 - Math.abs(u) + (Math.cos(p) * u > 0 ? 0 : 1), c.V + 0.02 - Math.abs(v) + (Math.sin(p) * v > 0 ? 0 : 1));
      strut(c, [u, G + H, v], [u + Math.cos(p) * L * 0.6, G + H + 0.016 * s, v + Math.sin(p) * L * 0.6], 0.008 * s, '#4f9038');
      strut(c, [u + Math.cos(p) * L * 0.6, G + H + 0.016 * s, v + Math.sin(p) * L * 0.6], [u + Math.cos(p) * L * 0.92, G + H - 0.03 * s, v + Math.sin(p) * L * 0.92], 0.006 * s, '#5fa342');
    }
  }
  terrace(c, rc(c, -0.66, 0.56, -0.18, 0.94), G, null); terrace(c, rc(c, 0.18, 0.56, 0.66, 0.94), G, null);
  for (let i = 0; i < 3 + c.z; i++) { const u = -U * 0.5 + (i * U) / (2 + c.z); f.cyl(f.b.s, u, G, V * 0.965 - 0.02, 0.02, 0.022, K(c, '#b5532f'), 8, 0.024); bush(c, u, V * 0.965 - 0.02, 0.022, '#6fb04a', G + 0.02); }
}

/** Tall gabled chop house with stacked mahogany bow windows and a big brick grill flue on the side wing. */
function mahoganyChopHouse(lot: Lot): void {
  const c = mk(lot, 337), { f, U, V, s } = c;
  ground(c, '#8f857a');
  const m = rc(c, -0.9, -0.9, 0.14, 0.5), wg = rc(c, 0.14, -0.9, 0.9, 0.12), n = fl(c, 2) + 1;
  const t = block(c, m, G, n, { w: '#8c3b30', t: '#ecd9ae', open: [0], gh: 0.16 });
  const w0 = side(m, 0), span = m[2] - m[0];
  roof(c, m, t, span * 0.5, '#c08a68', { ridgeU: false, wall: '#8c3b30', trim: '#ecd9ae' });
  courses(c, m, t, span * 0.5, 0.028, '#96644a', 8, '#8c3b30');
  // two bow-window stacks in dark timber
  const bn = c.z === 1 ? 1 : 2;
  for (let i = 0; i < bn; i++) {
    const cu = w0.cu + (bn === 1 ? 0 : (i - 0.5) * w0.hw), r = (w0.hw / bn) * 0.66;
    const ring = (q: number): Pt2[] => ringAt(10, r + q, cu, m[3] - 0.01, 0.31, (r + q) * 0.62);
    let y = G;
    for (let k = 0; k < n; k++) {
      const h = k ? FH : 0.16;
      loft(c, ring(0), ring(0), y, y + h * 0.3, '#7a4426');
      glassLoft(c, ring(-0.004), ring(-0.004), y + h * 0.3, y + h * 0.86, '#5a7280', 0.5 + 0.12 * (k % 3));
      loft(c, ring(0.008), ring(0.008), y + h * 0.86, y + h, k === 0 ? '#c89a3c' : '#7a4426');
      y += h;
    }
    loft(c, ring(0.012), ring(-r * 0.7), y, y + 0.05, '#4f8a7a');
  }
  if (bn === 2) door(c, w0, 0, G, 0.032, 0.11, '#5a2f1c', '#c89a3c');
  disc(c, w0, 0, t + span * 0.17, span * 0.09, '#ecd9ae', 0.007);
  disc(c, w0, 0, t + span * 0.17, span * 0.07, '#ffcf7a', 0.01, 2.6);
  // side grill wing with an open hearth flue
  const t2 = block(c, wg, G, 1, { w: '#a65a40', t: '#ecd9ae', open: [0], blind: [3], gh: 0.17 });
  shop(c, side(wg, 0), -side(wg, 0).hw + 0.02, side(wg, 0).hw - 0.02, G, 0.17, { fas: '#5a2f1c', gl: '#5a7280', ink: '#ffd890', aw: ['#7c2430', '#ecd9ae'] });
  flatRoof(c, wg, t2, '#ecd9ae', '#7a5548', 0.03, false);
  const ch = rc(c, 0.42, -0.62, 0.74, -0.34);
  const y1 = bx(c, ch, t2, 0.1, '#8c3b30'), ch2 = grow(ch, -(ch[2] - ch[0]) * 0.18);
  loft(c, rectRing(...ch), rectRing(...ch2), y1, y1 + 0.05, '#a65a40');
  bx(c, ch2, y1 + 0.05, t - t2 + 0.02, '#8c3b30');
  bx(c, grow(ch2, 0.012), y1 + 0.05 + t - t2 + 0.02, 0.02, '#ecd9ae');
  if (c.on) detail(f, () => smokePuffs(f, (ch2[0] + ch2[2]) / 2, y1 + 0.09 + t - t2, (ch2[1] + ch2[3]) / 2, 0.03, 3, rgb('#c8c2ba'), 6, 3));
  terrace(c, [wg[0] + 0.02, wg[3] - V * 0.32, ch[0] - 0.02, wg[3] - 0.03], t2 + 0.005, ['#7c2430']);
  // garden terrace with clipped box
  patch(c, rc(c, 0.2, 0.22, 0.94, 0.94), '#c0a684');
  terrace(c, rc(c, 0.24, 0.28, 0.9, 0.82), G + 0.003, ['#7c2430', '#ecd9ae']);
  hedge(c, rc(c, 0.2, 0.88, 0.94, 0.95), 0.04);
  hedge(c, rc(c, -0.9, 0.86, -0.1, 0.94), 0.04);
  lampAt(c, U * 0.06, V * 0.9, 0.13);
  tree(c, U * 0.82, V * 0.82, 0.55 * s);
}

/** Seafood grill under an upturned clinker boat hull, glazed all round, with a net-drying rack and rowing boats. */
function upturnedHullGrill(lot: Lot): void {
  const c = mk(lot, 347), { f, U, V, s } = c;
  ground(c, '#c9ae7c');
  const cv = -V * 0.24, L = U * 0.92, W = V * 0.56, y0 = G + 0.02, wh = 0.13 + 0.02 * c.z;
  bx(c, [-L * 0.86, cv - W * 0.9, L * 0.86, cv + W * 0.9], G, 0.02, '#8a6a48', '#c49a62');
  glassBox(c, [-L * 0.74, cv - W * 0.7, L * 0.74, cv + W * 0.7], y0, wh, '#f0ead8', '#5f94a4', 0.65);
  // hull: ribs along u, strakes across; pointed bow (+u), transom stern (-u)
  const H = W * 0.92, N = 12, M = 8;
  const wid = (t: number): number => (t < 0.5 ? 0.78 + 0.22 * Math.sin((t / 0.5) * Math.PI * 0.5) : Math.pow(Math.max(0, 1 - Math.pow((t - 0.5) / 0.5, 2.4)), 0.7));
  const P = (i: number, j: number): V3 => {
    const t = i / N, k = Math.max(0.02, wid(t)), a = (j / M) * Math.PI, sheer = 0.05 * s * Math.pow((t - 0.45) / 0.55, 2);
    return [-L + 2 * L * t, y0 + wh - 0.012 - sheer * 0.3 + Math.pow(Math.sin(a), 0.8) * H * (0.72 + 0.28 * k), cv + Math.cos(a) * W * k];
  };
  const cols = ['#24688a', '#2f7ea2'];
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const top = j === 0 || j === M - 1;
    f.quad(f.b.s, P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), K(c, top ? '#f0ead8' : cols[j % 2]));
  }
  for (let j = 0; j < M; j++) f.tri(f.b.s, [-L, y0 + wh, cv], P(0, j), P(0, j + 1), K(c, '#c8503c'));
  for (let i = 0; i < N; i++) { const a = P(i, M / 2), b = P(i + 1, M / 2); strut(c, [a[0], a[1] + 0.004, a[2]], [b[0], b[1] + 0.004, b[2]], 0.013 * s, '#c8503c'); }
  for (let i = 1; i < N; i += 2) { const p = P(i, 0), q = P(i, M); for (const e of [p, q]) strut(c, [e[0], G, cv + (e[2] - cv) * 0.94], [e[0], e[1] + 0.004, cv + (e[2] - cv) * 0.96], 0.008, '#8a5a36'); }
  // porthole lights on the front strakes
  for (let i = 0; i < 2 + c.z; i++) {
    const t = 0.18 + (i * 0.5) / (1 + c.z), ii = t * N, a = P(ii, 1.5);
    lamp(c, a[0], a[2] + 0.004, a[1], 0.03 * s, 0.03 * s, 0.03 * s, '#ffe2a0');
  }
  // deck, boats and net rack
  bx(c, rc(c, -0.7, 0.36, 0.44, 0.86), G, 0.018, '#8a6a48', '#c49a62');
  terrace(c, rc(c, -0.68, 0.38, 0.42, 0.84), G + 0.018, ['#c8503c', '#f0ead8', '#24688a']);
  boat(c, U * 0.68, V * 0.62, G, 0.26 * s, '#c8503c', false);
  boat(c, U * 0.88, V * 0.66, G, 0.22 * s, '#e8b84a', false);
  for (const d of [-0.94, -0.76]) strut(c, [U * d, G, V * 0.8], [U * d, G + 0.12 * s, V * 0.8], 0.006, '#6b4a30');
  strut(c, [-U * 0.95, G + 0.12 * s, V * 0.8], [-U * 0.75, G + 0.12 * s, V * 0.8], 0.005, '#6b4a30');
  detail(f, () => { for (let i = 0; i < 4; i++) strut(c, [-U * (0.93 - i * 0.055), G + 0.12 * s, V * 0.8], [-U * (0.93 - i * 0.055), G + 0.03, V * 0.83], 0.0035, '#2f8f86'); });
  lampAt(c, U * 0.5, V * 0.92);
}

/** Café with a rook-shaped corner tower facing a chequered square of giant chess pieces. */
function chessCafe(lot: Lot): void {
  const c = mk(lot, 349), { f, U, V, s } = c;
  ground(c, '#a9977c');
  const a = rc(c, -0.5, -0.92, 0.92, -0.32), n = fl(c, 1);
  const t = block(c, a, G, n, { w: '#3f7a5c', t: '#f2e6c8', open: [0], gh: 0.15 });
  shop(c, side(a, 0), -side(a, 0).hw + 0.12, side(a, 0).hw - 0.03, G, 0.15, { fas: '#5a2f24', gl: '#5a7480', ink: '#ffe0a0', aw: ['#f2e6c8', '#5a2f24'] });
  roof(c, a, t, 0.13, '#6a4a3c', { ridgeU: true, wall: '#3f7a5c', trim: '#f2e6c8', dormers: 2, lit: c.lit, seed: c.seed });
  // rook tower
  const ru = -U * 0.62, rv = -V * 0.5, r = U * 0.27, H = t + 0.1 + 0.05 * c.z;
  const cr = '#f0e2c0';
  loft(c, ringAt(16, r * 1.16, ru, rv), ringAt(16, r * 1.16, ru, rv), G, G + 0.04, cr);
  loft(c, ringAt(16, r * 1.14, ru, rv), ringAt(16, r * 0.92, ru, rv), G + 0.04, G + 0.09, cr);
  loft(c, ringAt(16, r * 0.9, ru, rv), ringAt(16, r * 0.8, ru, rv), G + 0.09, H, cr);
  loft(c, ringAt(16, r * 0.86, ru, rv), ringAt(16, r * 1.08, ru, rv), H, H + 0.05, cr);
  loft(c, ringAt(16, r * 1.08, ru, rv), ringAt(16, r * 1.08, ru, rv), H + 0.05, H + 0.09, cr, '#8a6a4a');
  for (let i = 0; i < 8; i++) {
    const p = (i / 8) * Math.PI * 2 + 0.2;
    f.cyl(f.b.s, ru + Math.cos(p) * r * 0.92, H + 0.088, rv + Math.sin(p) * r * 0.92, r * 0.2, 0.055 * s, K(c, cr), 6);
  }
  const wT: S = { cu: ru, cv: rv + r * 0.9, nu: 0, nv: 1, hw: r }, wR: S = { cu: ru + r * 0.9, cv: rv, nu: 1, nv: 0, hw: r };
  door(c, { ...wT, cv: rv + r * 1.16 }, 0, G, 0.034, 0.1, '#5a2f24', '#c8a45a');
  for (let k = 0; k < n; k++) for (const w of [wT, wR]) { if (k === 0 && w === wR) continue; arch(c, w, 0, G + 0.17 + k * FH - (k ? 0.01 : 0), 0.026, 0.066, '#4a6070', 0.7, 0.004); }
  // chequerboard
  const q = Math.min(U * 0.94, V * 0.6), bu = U * 0.94 - q * 2, bv = V * 0.94 - q * 2 > -V * 0.2 ? V * 0.94 - q * 2 : -V * 0.2;
  const bw = U * 0.94 - bu, bd = V * 0.94 - bv, N = 8;
  bx(c, [bu - 0.012, bv - 0.012, bu + bw + 0.012, bv + bd + 0.012], G, 0.006, '#5a2f24');
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    f.flat(f.b.s, bu + (bw * i) / N, bv + (bd * j) / N, bu + (bw * (i + 1)) / N, bv + (bd * (j + 1)) / N, G + 0.0085, (i + j) % 2 ? rgb('#4a3a34') : weatherCol(lot, rgb('#f0dca8')));
  }
  const piece = (i: number, j: number, kind: number, col: string): void => {
    const u = bu + (bw * (i + 0.5)) / N, v = bv + (bd * (j + 0.5)) / N, y = G + 0.0085, k = Math.min(bw, bd) / N;
    cyl(c, u, v, y, k * 0.36, k * 0.16, col, k * 0.3, 8);
    cyl(c, u, v, y + k * 0.16, k * 0.2, k * (kind ? 0.9 : 0.42), col, k * 0.13, 8);
    const yt = y + k * (kind ? 1.06 : 0.58);
    if (kind === 0) f.ellipsoid(f.b.s, u, yt + k * 0.12, v, k * 0.19, k * 0.19, k * 0.19, K(c, col), 7, 5);
    else if (kind === 1) { cyl(c, u, v, yt, k * 0.17, k * 0.22, col, k * 0.27, 8); f.ellipsoid(f.b.s, u, yt + k * 0.3, v, k * 0.12, k * 0.12, k * 0.12, K(c, col), 6, 4); }
    else { cyl(c, u, v, yt, k * 0.26, k * 0.3, col, k * 0.26, 8); }
  };
  const W = '#f4ead0', B = '#8a3428';
  ([[0, 1, 2, B], [3, 1, 1, B], [4, 2, 0, B], [6, 1, 0, B], [2, 3, 0, B], [7, 3, 2, B], [1, 5, 0, W], [3, 5, 0, W], [4, 4, 0, W], [5, 6, 1, W], [2, 7, 2, W], [6, 5, 0, W]] as [number, number, number, string][]).forEach((p) => piece(...p));
  terrace(c, [-U * 0.94, -V * 0.1, bu - 0.05, V * 0.94], G, ['#3f7a5c', '#f2e6c8']);
  lampAt(c, U * 0.94, bv - 0.04);
}

/** Brunch house of six overlapping white petals opening from a glazed drum. */
function petalBrunchHouse(lot: Lot): void {
  const c = mk(lot, 353), { f, U, V, s } = c;
  ground(c, '#c2a98a');
  patch(c, rc(c, -0.96, -0.96, 0.96, 0.96), '#7dab56');
  const cu = 0, cv = -V * 0.06, R0 = U * 0.5, H = 0.2 + 0.05 * c.z;
  f.cyl(f.b.s, cu, G + 0.004, cv, U * 0.84, 0.008, K(c, '#d8bc94'), 24);
  loft(c, ringAt(18, R0 + 0.02, cu, cv), ringAt(18, R0 + 0.02, cu, cv), G + 0.012, G + 0.03, '#d98a6a');
  glassLoft(c, ringAt(18, R0, cu, cv), ringAt(18, R0 * 0.94, cu, cv), G + 0.03, G + 0.03 + H, '#6aa3ac', 2.36);
  for (let i = 0; i < 18; i++) {
    const p = -(i / 18) * Math.PI * 2;
    strut(c, [cu + Math.cos(p) * R0, G + 0.03, cv + Math.sin(p) * R0], [cu + Math.cos(p) * R0 * 0.94, G + 0.03 + H, cv + Math.sin(p) * R0 * 0.94], 0.006, '#f6f0e4', true);
  }
  // petals: rise from the drum, arch outwards and dip at the tip; drawn both sides
  const n = 6, y0 = G + 0.02 + H, SEG = 6;
  const cols = ['#f29a86', '#f6c0a0'];
  for (let i = 0; i < n; i++) {
    const p0 = (i / n) * Math.PI * 2 + 0.26, up = (i % 2) * 0.03 * s;
    const pt = (t: number, w: number): V3 => {
      const rr = U * (0.06 + 0.86 * t), hw = U * 0.34 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.86)) * w;
      const yy = y0 + up + 0.02 + Math.sin(t * Math.PI * 0.86) * 0.14 * s - Math.abs(w) * 0.03 * s * (0.3 + t);
      return [cu + Math.cos(p0) * rr - Math.sin(p0) * hw, yy, cv + Math.sin(p0) * rr + Math.cos(p0) * hw];
    };
    for (let k = 0; k < SEG; k++) for (const w of [-1, 0]) {
      const a = pt(k / SEG, w), b = pt((k + 1) / SEG, w), d = pt((k + 1) / SEG, w + 1), e = pt(k / SEG, w + 1);
      const col = K(c, cols[i % 2]);
      // translucent shells: lamplight from the drum fades out towards each tip
      f.quad(c.on ? f.b.e : f.b.s, e, d, b, a, w ? col : shade(col, 1.05), c.on ? 3.1 - 0.018 * k : 0);
      const lo = (q: V3): V3 => [q[0], q[1] - 0.008, q[2]];
      f.quad(c.on ? f.b.e : f.b.s, lo(a), lo(b), lo(d), lo(e), shade(col, 0.7), c.on ? 2.34 - 0.03 * k : 0);
    }
    const tip = pt(1, 0);
    lamp(c, tip[0], tip[2], tip[1] - 0.02, 0.014 * s, 0.012 * s, 0.014 * s, '#ffe6b0');
  }
  f.dome(f.b.g, cu, y0 + 0.05 * s, cv, U * 0.15, dayGlassTint(K(c, '#f0c85a'), WARM_LIT, c.on, 0.15), 12, 4, 0.9, c.on ? 2.4 : 0);
  door(c, { cu, cv: cv + R0, nu: 0, nv: 1, hw: R0 }, 0, G + 0.012, 0.05, 0.11, '#d98a6a', '#f6f0e4');
  patch(c, [-U * 0.1, V * 0.7, U * 0.1, V * 0.99], '#d8bc94', 2);
  for (const k of [-1, 1]) { tree(c, k * U * 0.84, V * 0.84, 0.6 * s); bush(c, k * U * 0.84, -V * 0.84, 0.06 * s, '#e07a9a'); bush(c, k * U * 0.66, -V * 0.9, 0.045 * s, '#f0c85a'); bush(c, k * U * 0.44, V * 0.9, 0.045 * s, '#e07a9a'); }
  terrace(c, [-U * 0.44, V * 0.5, -U * 0.14, V * 0.72], G + 0.012, null); terrace(c, [U * 0.14, V * 0.5, U * 0.44, V * 0.72], G + 0.012, null);
}

/* ------------------------------------------------------------------------------------------ */
/* Grocers                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Boom-town false front with a boardwalk porch, and a timber grain elevator standing behind. */
function seedGrainStore(lot: Lot): void {
  const c = mk(lot, 359), { U, V, s } = c;
  ground(c, '#b3925f');
  const m = rc(c, -0.9, -0.62, 0.3, 0.3), n = fl(c, 1);
  const t = block(c, m, G + 0.02, n, { w: '#c9893f', t: '#f0e2c0', open: [0], gh: 0.16, noCor: true });
  roof(c, m, t, (m[2] - m[0]) * 0.3, '#7a5a48', { ridgeU: false, wall: '#c9893f', trim: '#f0e2c0' });
  // stepped false front
  const w0 = side(m, 0), wf: S = { ...w0, cv: m[3] + 0.012 }, ft = t + (m[2] - m[0]) * 0.36;
  bx(c, [m[0] - 0.012, m[3] - 0.006, m[2] + 0.012, m[3] + 0.012], G + 0.02, t - G - 0.02 + 0.06, '#b8522f', '#f0e2c0');
  bx(c, [w0.cu - w0.hw * 0.62, m[3] - 0.0045, w0.cu + w0.hw * 0.62, m[3] + 0.0105], t + 0.06, ft - t - 0.06, '#b8522f', '#f0e2c0');
  bx(c, [w0.cu - w0.hw * 0.7, m[3] - 0.012, w0.cu + w0.hw * 0.7, m[3] + 0.024], ft, 0.018, '#f0e2c0');
  for (const k of [-1, 1]) bx(c, [w0.cu + k * w0.hw * 0.86 - w0.hw * 0.2, m[3] - 0.012, w0.cu + k * w0.hw * 0.86 + w0.hw * 0.18, m[3] + 0.024], t + 0.06, 0.014, '#f0e2c0');
  sign(c, wf, -w0.hw * 0.56, w0.hw * 0.56, t + 0.07, t + 0.07 + Math.min(0.09, (ft - t) * 0.5), '#3a4f3c', '#ffe6b0', 0.004);
  shop(c, wf, -w0.hw + 0.02, w0.hw - 0.02, G + 0.02, 0.15, { fas: '#3a4f3c', gl: '#5a7078' });
  if (n > 1) for (let i = 0; i < 1 + c.z; i++) { const p = -w0.hw + ((i + 0.5) * 2 * w0.hw) / (1 + c.z); fc(c, wf, p - 0.036, p + 0.036, G + 0.2, G + 0.27, K(c, '#f0e2c0'), 0.004); pane(c, wf, p - 0.027, p + 0.027, G + 0.207, G + 0.263, '#4b6070', 0.6, 0.007); }
  // boardwalk porch
  const po: R = [m[0] - 0.01, m[3] + 0.012, m[2] + 0.01, m[3] + 0.1 * s];
  bx(c, [m[0] - 0.02, m[1] - 0.02, m[2] + 0.02, po[3] + 0.01], G, 0.02, '#7a5a3c', '#b98f5c');
  posts(c, po, G + 0.02, 0.135, '#f0e2c0', 0.2 * s, 0.013, [0]);
  c.f.quad(c.f.b.s, [po[0], G + 0.152, po[3] + 0.012], [po[2], G + 0.152, po[3] + 0.012], [po[2], G + 0.19, po[1] + 0.004], [po[0], G + 0.19, po[1] + 0.004], K(c, '#7a5a48'));
  bx(c, [po[0], po[3] - 0.004, po[2], po[3] + 0.0125], G + 0.144, 0.011, '#f0e2c0');
  // grain elevator
  const e = rc(c, 0.4, -0.86, 0.9, -0.3), eh = 0.36 + 0.12 * c.z, hd = rc(c, 0.52, -0.86, 0.78, -0.3);
  bx(c, e, G, 0.03, '#8f8578');
  bx(c, e, G + 0.03, eh, '#a8432f');
  for (let i = 1; i < 7; i++) for (const d of [0, 1, 2, 3]) fc(c, side(e, d), -side(e, d).hw, side(e, d).hw, G + 0.03 + (eh * i) / 7, G + 0.036 + (eh * i) / 7, K(c, '#7c2f22'), 0.003);
  const et = G + 0.03 + eh, sl = (e[2] - e[0]) * 0.24;
  roof(c, e, et, (e[2] - e[0]) * 0.32, '#8f9aa0', { ridgeU: false, wall: '#a8432f', overhang: 0.02 });
  bx(c, hd, et + sl * 0.3, 0.14 * s, '#a8432f');
  roof(c, hd, et + sl * 0.3 + 0.14 * s, (hd[2] - hd[0]) * 0.36, '#8f9aa0', { ridgeU: false, wall: '#a8432f', overhang: 0.018 });
  pane(c, side(hd, 0), -0.02 * s, 0.02 * s, et + sl * 0.3 + 0.08 * s, et + sl * 0.3 + 0.12 * s, '#4b6070', 0.7, 0.006);
  strut(c, [e[0] + 0.04, G + eh * 0.72, e[3]], [e[0] + 0.02, G + 0.15, e[3] + 0.16 * s], 0.012 * s, '#8f9aa0', true);
  // farm cart, sacks and barrels under the spout
  const cu = e[0] + 0.05, cv = e[3] + 0.2 * s;
  bx(c, [cu - 0.05 * s, cv - 0.07 * s, cu + 0.05 * s, cv + 0.07 * s], G + 0.03 * s, 0.035 * s, '#8a5a36', '#e2bd62');
  for (const a of [-1, 1]) for (const b of [-1, 1]) c.f.hcylU(c.f.b.s, cu + a * 0.055 * s - 0.005, cu + a * 0.055 * s + 0.005, cv + b * 0.045 * s, G + 0.028 * s, 0.028 * s, K(c, '#5a3a24'), 8);
  for (let i = 0; i < 3 + 2 * c.z; i++) c.f.ellipsoid(c.f.b.s, m[0] + 0.05 + i * 0.055, G + 0.045, po[3] - 0.03, 0.02, 0.026, 0.018, K(c, i % 2 ? '#e6d3a0' : '#d2b67a'), 7, 4);
  for (let i = 0; i < c.z * 2; i++) { const u = -U * 0.84 + (i * U * 1.6) / (c.z * 2), v = V * 0.8; patch(c, [u, v - V * 0.13, u + U * 0.5 / c.z, v + V * 0.13], '#8a6238'); for (let k = 0; k < 3; k++) hedge(c, [u + 0.02, v - V * 0.1 + k * V * 0.075, u + U * 0.5 / c.z - 0.02, v - V * 0.07 + k * V * 0.075], 0.02, k % 2 ? '#7fae3c' : '#5f9a3a', G + 0.002); }
}

/** Stone-fronted cheese shop cut into a limestone bluff, wheels of cheese racked by the cave mouth. */
function cheeseCaveGrocer(lot: Lot): void {
  const c = mk(lot, 367), { f, U, V, s } = c;
  ground(c, '#b09a72');
  // bluff in faceted tiers, turf on top
  const tier = (k: number, y0: number, y1: number, dv: number, hex: string, top: string): void => {
    const p: Pt2[] = [[U * 0.96 * k, -V * 0.06 - dv], [U * 0.97, -V * 0.5], [U * 0.92, -V * 0.97], [-U * 0.94, -V * 0.97], [-U * 0.97, -V * 0.42], [-U * 0.9 * k, V * 0.02 - dv], [-U * 0.36, -V * 0.1 - dv], [U * 0.4, V * 0.0 - dv]];
    // the notched front makes this ring slightly concave, so the turf is laid as one fan from the back
    const q = p.map(([a, b]): Pt2 => [a * 0.95, b * 0.95 - 0.012]);
    loft(c, p, q, y0, y1, hex, top);
  };
  const H = 0.2 + 0.06 * c.z;
  tier(1, G, G + H * 0.62, 0, '#c9a874', '#b8965f');
  tier(0.92, G + H * 0.62, G + H * 1.1, V * 0.14, '#b8925c', '#7aa348');
  tier(0.78, G + H * 1.1, G + H * 1.5, V * 0.34, '#c9a874', '#6b9a40');
  // masonry front let into the rock
  const m = rc(c, -0.62, -0.3, 0.36, 0.16);
  const t = block(c, m, G, fl(c, 1), { w: '#d8b98a', t: '#8a5f3b', g: '#4a5a50', open: [0], blind: [2], gh: 0.16, noCor: true });
  roof(c, m, t, 0.1, '#a8583a', { ridgeU: true, wall: '#d8b98a', trim: '#8a5f3b', overhang: 0.035 });
  arches(c, side(m, 0), -U * 0.47, U * 0.47, 2 + c.z, G + 0.004, 0.125, '#8a5f3b', '#5f6a50', 0.7);
  sign(c, side(m, 0), -U * 0.24, U * 0.24, G + 0.136, G + 0.136 + 0.03 + 0.008 * c.z, '#3f5a3c', '#ffe6a0', 0.03);
  // cave mouth with racks
  const cw: S = { cu: U * 0.64, cv: V * 0.0, nu: 0, nv: 1, hw: U * 0.24 };
  bx(c, [cw.cu - U * 0.25, -V * 0.3, cw.cu + U * 0.25, V * 0.0], G, H * 0.72, '#a8854e', '#7aa348');
  arch(c, cw, 0, G + 0.004, U * 0.19, Math.max(U * 0.2, H * 0.62), '#8a6a42', 0, 0.004);
  arch(c, cw, 0, G + 0.004, U * 0.155, Math.max(U * 0.165, H * 0.55), '#4a4038', 0.75, 0.008);
  const rack = (u: number, v: number, along: number): void => {
    for (let k = 0; k < 3; k++) {
      bx(c, [u - along, v - 0.024 * s, u + along, v + 0.024 * s], G + 0.012 + k * 0.045 * s, 0.006, '#7a5534');
      for (let i = 0; i < 3; i++) cyl(c, u - along + ((i + 0.5) * 2 * along) / 3, v, G + 0.018 + k * 0.045 * s, 0.02 * s, 0.02 * s, ['#f0c44a', '#e8a03a', '#f4e0a0'][(i + k) % 3], 0.02 * s, 9);
    }
    for (const d of [-1, 1]) bx(c, [u + d * along - 0.005, v - 0.02 * s, u + d * along + 0.005, v + 0.02 * s], G, 0.15 * s, '#5a3a24');
  };
  rack(U * 0.62, V * 0.24, 0.09 * s);
  if (c.z > 1) rack(U * 0.2, V * 0.4, 0.09 * s);
  // one giant display wheel with a wedge cut out
  const gu = -U * 0.72, gv = V * 0.58, gr = 0.1 * s;
  cyl(c, gu, gv, G, gr * 1.1, 0.024, '#7a5534', gr * 1.1, 14);
  for (let i = 0; i < 12; i++) {
    const a0 = 0.9 + (i / 12) * (Math.PI * 2 - 0.9), a1 = 0.9 + ((i + 1) / 12) * (Math.PI * 2 - 0.9), y0 = G + 0.024, y1 = y0 + gr * 0.75;
    const A = (a: number, y: number): V3 => [gu + Math.cos(a) * gr, y, gv + Math.sin(a) * gr];
    f.quad(f.b.s, A(a1, y0), A(a0, y0), A(a0, y1), A(a1, y1), K(c, '#e8a03a'));
    f.tri(f.b.s, [gu, y1, gv], A(a1, y1), A(a0, y1), K(c, '#f4cc5a'));
    if (i === 0) f.quad(f.b.s, [gu, y0, gv], [gu, y1, gv], A(a0, y1), A(a0, y0), K(c, '#f8e29a'));
    if (i === 11) f.quad(f.b.s, [gu, y0, gv], A(a1, y0), A(a1, y1), [gu, y1, gv], K(c, '#f8e29a'));
  }
  terrace(c, rc(c, -0.44, 0.5, 0.9, 0.94), G, ['#3f5a3c', '#e8a03a', '#f4ead0']);
  tree(c, -U * 0.5, -V * 0.7, 0.5 * s, true, G + H * 1.48); tree(c, U * 0.4, -V * 0.78, 0.6 * s, true, G + H * 1.48);
  bush(c, U * 0.9, V * 0.26, 0.05 * s); bush(c, -U * 0.88, V * 0.2, 0.06 * s);
}

/** Stone watermill turned flour grocer: a big oak wheel in its race, sluice and sack hoist gable. */
function millWheelGrocer(lot: Lot): void {
  const c = mk(lot, 373), { f, U, V, s } = c;
  ground(c, '#a3936f');
  patch(c, rc(c, -0.96, 0.34, 0.4, 0.96), '#74a34a');
  const m = rc(c, -0.88, -0.86, 0.34, 0.2), n = fl(c, 1) + 1;
  const t = block(c, m, G, n, { w: '#c4a06a', t: '#f0e4c4', g: '#46586a', open: [0], gh: 0.15, noCor: true, plinth: '#8a7452' });
  roof(c, m, t, (m[3] - m[1]) * 0.44, '#8a5040', { ridgeU: true, wall: '#c4a06a', trim: '#5f4028' });
  chim(c, m[0] + 0.12, (m[1] + m[3]) / 2, t + (m[3] - m[1]) * 0.3, 0.2, '#a88454');
  shop(c, side(m, 0), -side(m, 0).hw + 0.04, side(m, 0).hw - 0.04, G, 0.15, { fas: '#35566a', gl: '#5a7280', ink: '#ffe6b0', aw: ['#35566a', '#f0e4c4'] });
  // sack-hoist dormer
  const hd: R = [-U * 0.42, m[3] - 0.16 * s, -U * 0.42 + 0.17 * s, m[3] + 0.03];
  bx(c, hd, t - 0.03, 0.15 * s, '#7a5534');
  roof(c, hd, t - 0.03 + 0.15 * s, 0.075 * s, '#8a5040', { ridgeU: false, wall: '#7a5534', overhang: 0.018, trim: '#f0e4c4' });
  fc(c, side(hd, 0), -0.03 * s, 0.03 * s, t, t + 0.09 * s, K(c, '#35566a'), 0.005);
  strut(c, [(hd[0] + hd[2]) / 2, t + 0.122 * s, hd[3] - 0.01], [(hd[0] + hd[2]) / 2, t + 0.122 * s, hd[3] + 0.06 * s], 0.006, '#4a3020');
  strut(c, [(hd[0] + hd[2]) / 2, t + 0.122 * s, hd[3] + 0.056 * s], [(hd[0] + hd[2]) / 2, G + 0.22, hd[3] + 0.056 * s], 0.0025, '#d8c49a');
  f.ellipsoid(f.b.s, (hd[0] + hd[2]) / 2, G + 0.2, hd[3] + 0.056 * s, 0.02 * s, 0.026 * s, 0.02 * s, K(c, '#e6d3a0'), 7, 4);
  // race and wheel on the right
  const race: R = [m[2] + 0.02, -V * 0.96, m[2] + 0.02 + U * 0.34, V * 0.96];
  bx(c, [race[0], race[1], race[0] + 0.022, race[3]], G, 0.03, '#a88f64'); bx(c, [race[2] - 0.022, race[1], race[2], race[3]], G, 0.03, '#a88f64');
  f.flat(f.b.g, race[0] + 0.022, race[1], race[2] - 0.022, race[3], G + 0.01, K(c, '#4a9ab0'));
  detail(f, () => { for (let i = 0; i < 4 * c.z; i++) f.flat(f.b.s, race[0] + 0.03 + (i % 3) * 0.03, race[1] + 0.06 + (i * (race[3] - race[1] - 0.1)) / (4 * c.z), race[0] + 0.036 + (i % 3) * 0.03, race[1] + 0.12 + (i * (race[3] - race[1] - 0.1)) / (4 * c.z), G + 0.0125, K(c, '#bfe4ea')); });
  const wr = Math.min(V * 0.44, 0.2 + 0.08 * c.z), wu0 = race[0] + 0.045, wu1 = race[2] - 0.05, wy = G + wr + 0.022, wv = -V * 0.3, N = 14;
  for (const u of [wu0, wu1]) for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
    strut(c, [u, wy + Math.sin(a) * wr, wv + Math.cos(a) * wr], [u, wy + Math.sin(b) * wr, wv + Math.cos(b) * wr], 0.01 * s * 0.8, '#7a4f2c');
    if (i % 2 === 0) strut(c, [u, wy, wv], [u, wy + Math.sin(a) * wr, wv + Math.cos(a) * wr], 0.0075, '#8f6238');
  }
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, P = (u: number, r: number): V3 => [u, wy + Math.sin(a) * r, wv + Math.cos(a) * r];
    const q: [V3, V3, V3, V3] = [P(wu0, wr * 0.8), P(wu1, wr * 0.8), P(wu1, wr * 0.97), P(wu0, wr * 0.97)];
    f.quad(f.b.s, ...q, K(c, '#a8743f')); f.quad(f.b.s, q[3], q[2], q[1], q[0], K(c, '#8f6238'));
  }
  strut(c, [m[2] - 0.01, wy, wv], [race[2] + 0.02, wy, wv], 0.018, '#4a3020');
  bx(c, [race[2] - 0.004, wv - 0.05, race[2] + 0.05, wv + 0.05], G, wy - G + 0.02, '#c4a06a', '#e0c898');
  // slim timber launder: side walls above the water, on braced trestles, tipping onto the wheel
  const lm = (wu0 + wu1) / 2, lh = (wu1 - wu0) / 6 + 0.012, lv = wv - wr * 0.12, ly = wy + wr + 0.012;
  bx(c, [lm - lh, -V * 0.96 + 0.003, lm + lh, lv - 0.003], ly, 0.014, '#7a5534');
  for (const d of [-1, 1]) bx(c, [lm + d * lh - 0.005, -V * 0.96, lm + d * lh + 0.005, lv], ly - 0.003, 0.045, '#8f6238', '#b98f5c');
  f.flat(f.b.s, lm - lh + 0.006, -V * 0.96, lm + lh - 0.006, lv - 0.001, ly + 0.03, K(c, '#4a9ab0'));
  f.quad(f.b.s, [lm - lh + 0.006, ly + 0.014, lv - 0.001], [lm + lh - 0.006, ly + 0.014, lv - 0.001], [lm + lh - 0.006, ly + 0.03, lv - 0.001], [lm - lh + 0.006, ly + 0.03, lv - 0.001], K(c, '#bfe4ea'));
  for (const v of [-V * 0.92, (-V * 0.92 + wv - wr) / 2]) { for (const d of [-1, 1]) strut(c, [lm + d * lh * 2.2, G, v], [lm + d * lh, ly, v], 0.009, '#7a5534'); bx(c, [lm - lh * 1.7, v - 0.005, lm + lh * 1.7, v + 0.005], G + (ly - G) * 0.45, 0.01, '#7a5534'); }
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.52 - i * 0.085), b = a - Math.PI * 0.085, k = wr * 1.04 + 0.006, P = (q: number, u: number): V3 => [u, wy + Math.sin(q) * k, wv + Math.cos(q) * k], x = lh * 0.8;
    const q: [V3, V3, V3, V3] = [P(b, lm - x), P(b, lm + x), P(a, lm + x), P(a, lm - x)];
    f.quad(f.b.s, ...q, K(c, i % 2 ? '#a8d8e4' : '#d4eef2')); f.quad(f.b.s, q[3], q[2], q[1], q[0], K(c, '#a8d8e4'));
  }
  bx(c, [lm - lh * 0.7, wv + wr * 1.04, lm + lh * 0.7, wv + wr * 1.04 + 0.012], G + 0.012, wy - G, '#c4e8ee');
  for (const d of [-1, 0, 1]) f.ellipsoid(f.b.s, lm + d * lh, G + 0.018, wv + wr * 1.04 + 0.012 + (d ? 0 : 0.02), 0.022 * s, 0.009 * s, 0.022 * s, K(c, '#e6f6f8'), 7, 4);
  // bridge, garden, sacks
  bx(c, [race[0] - 0.02, V * 0.52, race[2] + 0.02, V * 0.74], G + 0.03, 0.014, '#7a5534', '#b98f5c');
  terrace(c, rc(c, -0.86, 0.44, 0.24, 0.9), G + 0.003, ['#35566a', '#f0e4c4']);
  for (let i = 0; i < 2 + c.z; i++) f.ellipsoid(f.b.s, -U * 0.84 + i * 0.05, G + 0.026, V * 0.28, 0.02, 0.026, 0.018, K(c, '#e6d3a0'), 7, 4);
  tree(c, U * 0.87, V * 0.42, 0.6 * s); tree(c, U * 0.87, -V * 0.86, 0.6 * s);
}

/** Corner tea merchant with a giant spouting teapot over the chamfered door. */
function giantTeapotMerchant(lot: Lot): void {
  const c = mk(lot, 379), { f, U, V, s } = c;
  ground(c, '#a89a88');
  const u0 = -U * 0.9, u1 = U * 0.66, v0 = -V * 0.9, v1 = V * 0.44, ch = U * 0.34, n = fl(c, 2);
  const ring = (d: number): Pt2[] => [[u1 + d, v1 - ch], [u1 + d, v0 - d], [u0 - d, v0 - d], [u0 - d, v1 + d], [u1 - ch, v1 + d]];
  const y1 = loft(c, ring(0), ring(0), G, G + 0.15, '#2f5f58');
  const wA: S = { cu: (u0 + u1 - ch) / 2, cv: v1, nu: 0, nv: 1, hw: (u1 - ch - u0) / 2 }, wB: S = { cu: u1, cv: (v0 + v1 - ch) / 2, nu: 1, nv: 0, hw: (v1 - ch - v0) / 2 };
  for (const w of [wA, wB]) shop(c, w, -w.hw + 0.02, w.hw - 0.02, G, 0.15, { fas: '#c89a3c', fr: '#2f5f58', gl: '#5a7a80', ris: '#234842', ink: '#fff0c8', aw: ['#c8503c', '#f4e8cc'] });
  const t = mass(c, () => ring(-0.004), y1, FH * (n - 1) + 0.02, '#d98f5c', '#4a6274', { masonry: true, top: '#7a5548' });
  loft(c, ring(0.018), ring(0.018), t - 0.006, t + 0.014, '#f4e8cc', '#7a5548');
  flatRoof(c, [u0 + 0.004, v0 + 0.004, u1 - ch, v1 - 0.004], t + 0.014, '#f4e8cc', '#8a5a4a', 0.04);
  // teapot on the corner
  const pu = u1 - ch * 0.8, pv = v1 - ch * 0.8, r = U * 0.24, py = t + 0.014;
  cyl(c, pu, pv, py, r * 0.62, 0.03 * s, '#c89a3c', r * 0.5, 14);
  const by = py + 0.03 * s + r * 0.78;
  f.ellipsoid(f.b.s, pu, by, pv, r, r * 0.84, r, K(c, '#3f8fa8'), 14, 8);
  f.ellipsoid(f.b.s, pu, by, pv, r * 1.012, r * 0.2, r * 1.012, K(c, '#f4e8cc'), 14, 4);
  cyl(c, pu, pv, by + r * 0.72, r * 0.52, r * 0.1, '#c89a3c', r * 0.44, 12);
  f.dome(f.b.s, pu, by + r * 0.82, pv, r * 0.42, K(c, '#3f8fa8'), 12, 3, 0.6);
  f.ellipsoid(f.b.s, pu, by + r * 1.14, pv, r * 0.1, r * 0.1, r * 0.1, K(c, '#c89a3c'), 8, 5);
  strut(c, [pu + r * 0.6, by - r * 0.2, pv], [pu + r * 1.2, by + r * 0.24, pv], r * 0.13, '#3f8fa8');
  strut(c, [pu + r * 1.14, by + r * 0.18, pv], [pu + r * 1.42, by + r * 0.72, pv], r * 0.09, '#3f8fa8');
  if (c.on) detail(f, () => smokePuffs(f, pu + r * 1.42, by + r * 0.8, pv, 0.02 * s, 3, rgb('#eef0ee'), 6, 3));
  const hp: V3[] = [[pu - r * 0.86, by + r * 0.42, pv], [pu - r * 1.3, by + r * 0.44, pv], [pu - r * 1.44, by, pv], [pu - r * 1.2, by - r * 0.36, pv], [pu - r * 0.84, by - r * 0.4, pv]];
  for (let i = 0; i < 4; i++) strut(c, hp[i], hp[i + 1], r * 0.085, '#c89a3c');
  const q = Math.SQRT1_2, wc: S = { cu: u1 - ch / 2, cv: v1 - ch / 2, nu: q, nv: q, hw: ch * 0.7 };
  door(c, wc, 0, G + 0.004, 0.044, 0.105, '#7c2f28', '#c89a3c');
  // pavement: tea chests, tables, tree
  for (let i = 0; i < 2 + 2 * c.z; i++) { const u = u0 + 0.06 + (i >> 1) * 0.09, y = G + (i % 2) * 0.034; f.box(f.b.s, u, y, v1 + 0.14, 0.05, 0.034, 0.044, K(c, i % 2 ? '#b98850' : '#9a6c3c'), { top: K(c, '#c9a068') }); }
  terrace(c, rc(c, -0.5, 0.62, 0.9, 0.94), G, ['#c8503c', '#f4e8cc', '#2f5f58']);
  planter(c, rc(c, 0.78, -0.8, 0.92, 0.1), G, '#2f5f58');
  lampAt(c, U * 0.9, V * 0.36, 0.13);
}

/** White-tiled streamlined dairy with a rounded end and a roof-high milk bottle. */
function milkBottleDairy(lot: Lot): void {
  const c = mk(lot, 383), { f, U, V, s } = c;
  ground(c, '#8f9698');
  const hv = V * 0.4, cv = -V * 0.42, n = fl(c, 1), x1 = U * 0.5, r = hv;
  const ring = (d: number): Pt2[] => {
    const p: Pt2[] = [];
    for (let i = 0; i <= 8; i++) { const a = Math.PI / 2 - (i / 8) * Math.PI; p.push([x1 + Math.cos(a) * (r + d), cv + Math.sin(a) * (r + d)]); }
    p.push([-U * 0.92 - d, cv - r - d], [-U * 0.92 - d, cv + r + d]);
    return p;
  };
  loft(c, ring(0.012), ring(0.012), G, G + 0.026, '#2f6f9c');
  let y = G + 0.026;
  for (let k = 0; k < n; k++) {
    y = loft(c, ring(0), ring(0), y, y + 0.034, '#f6ecd6');
    glassLoft(c, ring(-0.004), ring(-0.004), y, y + 0.07, '#5f97ad', 0.6);
    for (let i = 0; i < 9 * c.z; i++) { const u = -U * 0.9 + (i * (x1 + U * 0.9)) / (9 * c.z); mbx(c, [u, cv + r - 0.006, u + 0.008, cv + r + 0.002], y, 0.07, '#f6ecd6'); mbx(c, [u, cv - r - 0.002, u + 0.008, cv - r + 0.006], y, 0.07, '#f6ecd6'); }
    y += 0.07;
    loft(c, ring(k === 0 ? 0.05 : 0.02), ring(k === 0 ? 0.05 : 0.02), y, y + 0.016, '#2f6f9c', '#f6ecd6');
    y += 0.016;
  }
  y = loft(c, ring(0), ring(0), y, y + 0.05, '#f6ecd6', '#5f8fae');
  loft(c, ring(0.01), ring(0.01), y - 0.03, y - 0.018, '#2f6f9c', '#2f6f9c', false);
  sign(c, { cu: -U * 0.2, cv: cv + r, nu: 0, nv: 1, hw: U * 0.7 }, -U * 0.5, U * 0.5, y + 0.004, y + 0.004 + 0.06 * s, '#2f6f9c', '#fff6e0', -0.02);
  bx(c, [-U * 0.7, cv + r - 0.034, U * 0.3, cv + r - 0.022], y, 0.066 * s, '#2f6f9c');
  // bottle on its own drum at the front
  const bu = U * 0.6, bv = V * 0.38, br = U * 0.19, H = y + 0.1 * s;
  cyl(c, bu, bv, G, br * 1.25, 0.03, '#2f6f9c', br * 1.25, 16);
  const col = K(c, '#fbf6ea');
  f.cyl(f.b.s, bu, G + 0.03, bv, br, H * 0.52, col, 16);
  f.cyl(f.b.s, bu, G + 0.03 + H * 0.52, bv, br, H * 0.24, col, 16, br * 0.46);
  f.cyl(f.b.s, bu, G + 0.03 + H * 0.76, bv, br * 0.46, H * 0.16, col, 14);
  f.cyl(f.b.m, bu, G + 0.03 + H * 0.92, bv, br * 0.58, H * 0.05, K(c, '#e8b84a'), 14, br * 0.52);
  f.cyl(f.b.s, bu, G + 0.03 + H * 0.2, bv, br * 1.012, H * 0.18, K(c, '#2f6f9c'), 16);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i - 1.5) * 0.4; lamp(c, bu + Math.cos(a) * br * 1.03, bv + Math.sin(a) * br * 1.03, G + 0.03 + H * 0.26, 0.018 * s, 0.026 * s, 0.018 * s, '#fff2c8'); }
  // milk float and churns
  const mu = -U * 0.5, mv = V * 0.5;
  bx(c, [mu - 0.12 * s, mv - 0.045 * s, mu + 0.08 * s, mv + 0.045 * s], G + 0.018 * s, 0.022 * s, '#f6ecd6');
  bx(c, [mu + 0.082 * s, mv - 0.043 * s, mu + 0.14 * s, mv + 0.043 * s], G + 0.018 * s, 0.075 * s, '#2f6f9c');
  bx(c, [mu - 0.12 * s, mv - 0.047 * s, mu + 0.142 * s, mv + 0.047 * s], G + 0.1 * s, 0.01 * s, '#f6ecd6');
  for (let i = 0; i < 3; i++) for (const d of [-1, 1]) mcyl(c, mu - 0.09 * s + i * 0.06 * s, mv + d * 0.02 * s, G + 0.04 * s, 0.014 * s, 0.034 * s, '#cfd8dc', 0.01 * s, 8);
  for (const a of [-0.08, 0.09]) for (const d of [-1, 1]) f.hcylV(f.b.s, mv + d * 0.045 * s - 0.004, mv + d * 0.045 * s + 0.004, mu + a * s, G + 0.018 * s, 0.018 * s, K(c, '#33383d'), 8);
  for (const d of [-0.115, 0.075]) strut(c, [mu + d * s, G + 0.04 * s, mv + 0.04 * s], [mu + d * s, G + 0.1 * s, mv + 0.04 * s], 0.004, '#2f6f9c', true);
  patch(c, rc(c, -0.95, 0.78, 0.95, 0.95), '#5f9a4a');
  for (let i = 0; i < 2 + c.z; i++) bush(c, -U * 0.8 + (i * U * 1.6) / (1 + c.z), V * 0.865, 0.04 * s, i % 2 ? '#4f8a3c' : '#7fb04a');
}

/** Rippling glulam roof over a refill store, with bright bulk hoppers standing outside the glass. */
function refillGrocer(lot: Lot): void {
  const c = mk(lot, 389), { f, U, V, s } = c;
  ground(c, '#b2a488');
  const m = rc(c, -0.84, -0.8, 0.84, 0.16), wh = 0.17 + 0.03 * c.z;
  bx(c, grow(m, 0.04), G, 0.016, '#c9a26c');
  glassBox(c, m, G + 0.016, wh, '#a8703c', '#6fa5a4', 2.38, 0.14);
  // wave roof
  const u0 = -U * 0.95, u1 = U * 0.95, va = -V * 0.93, vb = V * 0.38, N = 10 * c.z, amp = 0.045 * s, y = G + 0.016 + wh + amp + 0.01;
  const Y = (t: number): number => y + Math.sin(t * Math.PI * (2 + c.z)) * amp + 0.03 * s * Math.sin(t * Math.PI);
  const cA = K(c, '#5fa08a'), cB = K(c, '#d9a860');
  for (let i = 0; i < N; i++) {
    const p = i / N, q = (i + 1) / N, ua = u0 + (u1 - u0) * p, ub = u0 + (u1 - u0) * q, ya = Y(p), yb = Y(q), d = 0.02;
    f.quad(f.b.s, [ua, ya, vb], [ub, yb, vb], [ub, yb, va], [ua, ya, va], cA);
    f.quad(f.b.s, [ua, ya - d, va], [ub, yb - d, va], [ub, yb - d, vb], [ua, ya - d, vb], cB);
    f.quad(f.b.s, [ua, ya - d, vb], [ub, yb - d, vb], [ub, yb, vb], [ua, ya, vb], cB);
    f.quad(f.b.s, [ub, yb - d, va], [ua, ya - d, va], [ua, ya, va], [ub, yb, va], cB);
  }
  f.quad(f.b.s, [u0, Y(0) - 0.02, va], [u0, Y(0) - 0.02, vb], [u0, Y(0), vb], [u0, Y(0), va], cB);
  f.quad(f.b.s, [u1, Y(1) - 0.02, vb], [u1, Y(1) - 0.02, va], [u1, Y(1), va], [u1, Y(1), vb], cB);
  for (let i = 0; i <= 2 + c.z; i++) {
    const t = (0.05 + (0.9 * i) / (2 + c.z)), u = u0 + (u1 - u0) * t;
    strut(c, [u, G, V * 0.3], [u - 0.05 * s, Y(t - (0.05 * s) / (u1 - u0)) - 0.02, V * 0.33], 0.009, '#a8703c');
    strut(c, [u, G, V * 0.3], [u + 0.05 * s, Y(Math.min(1, t + (0.05 * s) / (u1 - u0))) - 0.02, V * 0.33], 0.009, '#a8703c');
  }
  // hoppers
  const hop = ['#e2543f', '#f0b840', '#3f9a86', '#4a7fc0', '#d98ab0'], k = 3 + c.z;
  for (let i = 0; i < k; i++) {
    const u = -U * 0.8 + (i * U * 1.6) / (k - 1), v = V * 0.6, r = Math.min(0.075 * s, (U * 0.64) / k);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mbx(c, [u + a * r * 0.66 - 0.004, v + b * r * 0.66 - 0.004, u + a * r * 0.66 + 0.004, v + b * r * 0.66 + 0.004], G, r * 1.55, '#4a5258');
    cyl(c, u, v, G + r * 0.7, r * 0.25, r * 0.9, hop[i % 5], r, 12);
    cyl(c, u, v, G + r * 1.6, r, r * 1.5, hop[i % 5], r, 12);
    cyl(c, u, v, G + r * 3.1, r * 1.05, r * 0.35, '#f4ecd8', r * 0.2, 12);
    pane(c, { cu: u, cv: v + r * 0.98, nu: 0, nv: 1, hw: r }, -r * 0.2, r * 0.2, G + r * 1.8, G + r * 2.8, '#e8dcb0', 0.7, 0.004);
  }
  // cycle racks and kitchen garden
  for (let i = 0; i < 2 * c.z; i++) { const u = -U * 0.86 + (i * U * 0.86) / (2 * c.z); hedge(c, [u, V * 0.8, u + (U * 0.6) / (2 * c.z), V * 0.94], 0.028, i % 2 ? '#7fae3c' : '#4f8a3c'); }
  detail(f, () => { for (let i = 0; i < 3 + 2 * c.z; i++) { const u = U * 0.2 + i * 0.05; if (u > U * 0.9) break; f.hcylU(f.b.m, u, u + 0.004, V * 0.84, G + 0.02, 0.02, K(c, '#4a5258'), 8, false); f.hcylU(f.b.m, u, u + 0.004, V * 0.84 + 0.05, G + 0.02, 0.02, K(c, '#4a5258'), 8, false); strut(c, [u + 0.002, G + 0.03, V * 0.84], [u + 0.002, G + 0.034, V * 0.84 + 0.05], 0.004, hop[i % 5]); } });
}

/* ------------------------------------------------------------------------------------------ */
/* Markets                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Market stall: counter of produce under a striped canopy on poles. */
export function stall(c: C, u: number, v: number, y: number, hexA: string, hexB = '#f6ecd6', k = 1, alongV = false): void {
  if (c.boarded) return;
  const w = 0.056 * k, d = 0.036 * k, h = 0.085 * k, P = (a: number, b: number, yy: number): V3 => (alongV ? [u + b, yy, v - a] : [u + a, yy, v + b]);
  const f = c.f, colA = K(c, hexA), colB = K(c, hexB);
  const bw = alongV ? d : w, bd = alongV ? w : d;
  detail(f, () => {
    bx(c, [u - bw, v - bd, u + bw, v + bd], y, 0.026 * k, '#a5764a');
    for (let i = 0; i < 3; i++) { const p = P((i - 1) * w * 0.62, 0, y); f.box(f.b.s, p[0], y + 0.026 * k, p[2], (alongV ? 1.5 * d : 0.5 * w), 0.009 * k, (alongV ? 0.5 * w : 1.5 * d), K(c, ['#d9503c', '#7fae3c', '#f0b03c', '#a06ab0', '#f2e2c0'][(i + Math.round((u + v) * 40) + 60) % 5])); }
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const p = P(a * w, b * d, y); bx(c, [p[0] - 0.003, p[2] - 0.003, p[0] + 0.003, p[2] + 0.003], y, h, '#7a5a3c'); }
  });
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = -w * 1.15 + (i * w * 2.3) / n, b = a + (w * 2.3) / n, col = i % 2 ? colB : colA;
    f.quad(f.b.s, P(a, d * 1.4, y + h), P(b, d * 1.4, y + h), P(b, 0, y + h + 0.03 * k), P(a, 0, y + h + 0.03 * k), col);
    f.quad(f.b.s, P(b, -d * 1.4, y + h), P(a, -d * 1.4, y + h), P(a, 0, y + h + 0.03 * k), P(b, 0, y + h + 0.03 * k), shade(col, 0.92));
  }
}
/** Rows of stalls that fill a rectangle. */
export function stalls(c: C, r: R, y: number, cols: string[], k = 0.8 + 0.2 * c.s, alongV = false): void {
  const su = (alongV ? 0.13 : 0.155) * k, sv = (alongV ? 0.155 : 0.16) * k;
  const nu = Math.max(1, Math.floor((r[2] - r[0]) / su)), nv = Math.max(1, Math.floor((r[3] - r[1]) / sv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) stall(c, r[0] + ((i + 0.5) * (r[2] - r[0])) / nu, r[1] + ((j + 0.5) * (r[3] - r[1])) / nv, y, cols[(i + j * 2) % cols.length], '#f6ecd6', k, alongV);
}

/** Food hall under a rippling tile-mosaic roof that floats on branching steel trees. */
function mosaicRippleMarket(lot: Lot): void {
  const c = mk(lot, 401), { f, U, V, s } = c;
  ground(c, '#b8a68a');
  const m = rc(c, -0.78, -0.82, 0.78, 0.46), wh = 0.16 + 0.03 * c.z;
  patch(c, rc(c, -0.96, -0.94, 0.96, 0.94), '#cbb794');
  glassBox(c, m, G + 0.0025, wh, '#7a5a40', '#6f9aa0', 0.66, 0.15);
  const u0 = -U * 0.96, u1 = U * 0.96, v0 = -V * 0.96, v1 = V * 0.74, N = 15 + 3 * c.z, M = 8 * c.z, amp = 0.05 * s, humps = 3;
  const base = G + wh + amp + 0.024;
  const Y = (a: number, b: number): number => base + amp * Math.sin(a * Math.PI * 2 * humps - Math.PI / 2 + b * 0.9) * (0.45 + 0.55 * b) + 0.03 * s * Math.sin(b * Math.PI);
  const P = (i: number, j: number, d = 0): V3 => [u0 + ((u1 - u0) * i) / N, Y(i / N, j / M) - d, v0 + ((v1 - v0) * j) / M];
  const pal = ['#e2543f', '#f08a3c', '#f3c244', '#8fb84a', '#3f9a7c', '#3f7fae', '#8f5a9a'].map((h) => K(c, h));
  const under = K(c, '#d9a868'), th = 0.016;
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    // big overlapping fruit-coloured discs across the tiles, with flecks
    const a = i / N, b = j / M;
    let k = Math.floor((a * 2.2 + Math.sin(b * 5 + a * 4) * 0.35 + 0.4) * 2.4);
    if (hash01(i + c.seed, j, 5112) > 0.78) k += 2;
    f.quad(f.b.s, P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j), pal[((k % 7) + 7) % 7]);
    f.quad(f.b.s, P(i, j, th), P(i + 1, j, th), P(i + 1, j + 1, th), P(i, j + 1, th), under);
  }
  for (let i = 0; i < N; i++) { f.quad(f.b.s, P(i, M, th), P(i + 1, M, th), P(i + 1, M), P(i, M), under); f.quad(f.b.s, P(i + 1, 0, th), P(i, 0, th), P(i, 0), P(i + 1, 0), under); }
  for (let j = 0; j < M; j++) { f.quad(f.b.s, P(N, j + 1, th), P(N, j, th), P(N, j), P(N, j + 1), under); f.quad(f.b.s, P(0, j, th), P(0, j + 1, th), P(0, j + 1), P(0, j), under); }
  // branching columns under each trough edge
  for (let k = 0; k < 4; k++) {
    const u = u0 + (u1 - u0) * (0.06 + (k * 0.88) / 3), v = V * 0.6, y0 = G + 0.0025, yk = G + wh * 0.55;
    strut(c, [u, y0, v], [u, yk, v], 0.013, '#7a5a40');
    for (const [a, b] of [[-0.09, 0.06], [0.09, 0.06], [-0.07, -0.08], [0.07, -0.08]]) {
      const uu = Math.max(u0 + 0.01, Math.min(u1 - 0.01, u + a * s)), vv = v + b * s;
      strut(c, [u, yk, v], [uu, Y((uu - u0) / (u1 - u0), Math.min(1, (vv - v0) / (v1 - v0))) - th - 0.004, Math.min(v1 - 0.01, vv)], 0.008, '#8f6a4a');
    }
  }
  if (c.on) for (let i = 0; i < 3 + 2 * c.z; i++) lamp(c, -U * 0.8 + (i * U * 1.6) / (2 + 2 * c.z), V * 0.52, G + wh * 0.8, 0.014, 0.012, 0.014);
  stalls(c, rc(c, -0.9, 0.62, 0.9, 0.95), G + 0.0025, ['#e2543f', '#3f9a7c', '#f0b03c']);
}

/** Two-tier round arcade with a tiled ring roof, market stalls shaded inside the old arena. */
function bullringMarket(lot: Lot): void {
  const c = mk(lot, 409), { f, U, V, s } = c;
  ground(c, '#b98f62');
  const R0 = Math.min(U, V) * 0.97, R1 = R0 * 0.66, n = 16 + 4 * c.z, h1 = 0.13, h2 = 0.1 + 0.02 * c.z, H = h1 + h2;
  const ring = (r: number): Pt2[] => ringAt(n, r, 0, 0, Math.PI / n);
  // sand and the inner floor
  loft(c, ring(R1 - 0.01), ring(R1 - 0.01), G, G + 0.005, '#e6c07a');
  const wall = '#f2e4cc', red = '#b8482f', brick = K(c, '#c4683f'), tile = K(c, '#c8683c'), tile2 = K(c, '#b0562f');
  const P = (r: number, i: number, y: number): V3 => { const a = ((i + 0.5) / n) * Math.PI * 2; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  for (let i = 0; i < n; i++) {
    const q = (rA: number, yA: number, rB: number, yB: number, col: RGB): void => f.quad(f.b.s, P(rA, i + 1, yA), P(rA, i, yA), P(rB, i, yB), P(rB, i + 1, yB), col);
    q(R0, G, R0, G + h1, K(c, wall)); q(R0 + 0.006, G, R0 + 0.006, G + 0.024, brick); q(R0 + 0.006, G + 0.024, R0, G + 0.026, brick);
    q(R0, G + h1, R0, G + H, brick);
    q(R0 + 0.006, G + h1 - 0.01, R0 + 0.006, G + h1 + 0.008, K(c, '#f7eedb')); q(R0 + 0.006, G + h1 + 0.008, R0, G + h1 + 0.01, K(c, '#f7eedb'));
    // roof slopes in to the arena
    q(R0 + 0.012, G + H - 0.004, R0 + 0.012, G + H + 0.022, K(c, '#f7eedb'));
    q(R0 + 0.012, G + H + 0.022, R0 - 0.014, G + H + 0.022, K(c, '#f7eedb'));
    q(R0 - 0.014, G + H + 0.022, R1 - 0.02, G + H - 0.055, i % 2 ? tile : tile2);
    const inn = (rA: number, yA: number, yB: number, col: RGB): void => f.quad(f.b.s, P(rA, i, yA), P(rA, i + 1, yA), P(rA, i + 1, yB), P(rA, i, yB), col);
    inn(R1 - 0.02, G + H - 0.07, G + H - 0.055, K(c, red));
    inn(R1, G, G + 0.06, K(c, red)); inn(R1, G + 0.06, G + H - 0.062, K(c, '#e8d2a8'));
    // facet arches, outside and in
    const a = ((i + 1) / n) * Math.PI * 2, ap = R0 * Math.cos(Math.PI / n), hw = R0 * Math.sin(Math.PI / n);
    const w: S = { cu: Math.cos(a) * ap, cv: Math.sin(a) * ap, nu: Math.cos(a), nv: Math.sin(a), hw };
    const aw = Math.min(0.045, hw * 0.62);
    arch(c, w, 0, G + 0.027, aw + 0.008, h1 - 0.044, '#c4683f', 0, 0.003);
    arch(c, w, 0, G + 0.027, aw, h1 - 0.053, '#5a5248', 0.6 + 0.2 * hash01(c.seed, i, 5113), 0.006);
    arch(c, w, 0, G + h1 + 0.018, aw * 0.8, h2 - 0.034, '#f2e4cc', 0, 0.003);
    arch(c, w, 0, G + h1 + 0.018, aw * 0.58, h2 - 0.044, '#5a5248', 0.5, 0.006);
    const ai = R1 * Math.cos(Math.PI / n), wi: S = { cu: Math.cos(a) * ai, cv: Math.sin(a) * ai, nu: -Math.cos(a), nv: -Math.sin(a), hw: R1 * Math.sin(Math.PI / n) };
    arch(c, wi, 0, G + 0.066, wi.hw * 0.6, H - 0.14, '#6f5a48', 0.55, 0.004);
  }
  // entrance block with a scrolled gable
  const gw = U * 0.24, g: R = [-gw, R0 * 0.8, gw, V * 0.985], gh = H + 0.035;
  bx(c, g, G, gh, wall, '#c8683c');
  const wf = side(g, 0);
  arch(c, wf, 0, G, gw * 0.52, Math.max(0.14, gw * 0.7), red, 0, 0.004); arch(c, wf, 0, G, gw * 0.4, Math.max(0.12, gw * 0.6), '#4f4238', 0.7, 0.007);
  sb(c, wf, -gw - 0.012, gw + 0.012, -0.05, 0.012, G + gh, 0.018, red);
  sb(c, wf, -gw * 0.62, gw * 0.62, -0.04, 0, G + gh + 0.018, 0.045 * s, wall, red); sb(c, wf, -gw * 0.3, gw * 0.3, -0.036, -0.004, G + gh + 0.018 + 0.045 * s, 0.035 * s, wall, red);
  disc(c, wf, 0, G + gh + 0.018 + 0.03 * s, 0.018 * s, '#e8b03c', 0.004);
  // stalls in rings with a shade sail mast
  const rr = R1 - 0.1 * s, ks = Math.max(5, Math.round((rr * 6.28) / (0.17 * (0.8 + 0.2 * c.s))));
  for (let i = 0; i < ks; i++) { const a = (i / ks) * Math.PI * 2 + 0.2; stall(c, Math.cos(a) * rr, Math.sin(a) * rr, G + 0.005, ['#d9503c', '#f0b03c', '#3f8f7a', '#3f7fae'][i % 4], '#f6ecd6', 0.8 + 0.2 * c.s); }
  if (c.z > 1) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; stall(c, Math.cos(a) * rr * 0.5, Math.sin(a) * rr * 0.5, G + 0.005, ['#f0b03c', '#d9503c', '#3f8f7a'][i % 3], '#f6ecd6', 1.1); }
  for (const [a, b] of [[-0.9, 0.9], [0.9, 0.9], [0.9, -0.9], [-0.9, -0.9]]) tree(c, a * U, b * V, 0.55 * s);
}

/** Medieval English butter-cross: an open octagonal stone arcade with a stone-slate roof and lantern, beside a jettied market row. */
function butterCrossMarket(lot: Lot): void {
  const c = mk(lot, 419), { f, U, V, s } = c;
  ground(c, '#a89c86');
  patch(c, rc(c, -0.95, -0.36, 0.5, 0.96), '#c2b292');
  // market row along the back and right side
  const b: R = rc(c, -0.94, -0.94, 0.94, -0.44), rt: R = rc(c, 0.52, -0.44, 0.94, 0.86), n = fl(c, 2);
  const tim = '#6b4a34', plas = '#f2e2bc';
  const tb = block(c, b, G, n, { w: plas, t: tim, g: '#52606a', open: [0], blind: [1], plinth: '#8a8070' });
  roof(c, b, tb, (b[3] - b[1]) * 0.5, '#a8603f', { ridgeU: true, wall: plas, trim: tim });
  const tr = block(c, rt, G, n - 1 || 1, { w: '#e8c890', t: tim, g: '#52606a', open: [1, 3], blind: [2], plinth: '#8a8070' });
  roof(c, [rt[0], rt[1] - 0.04, rt[2], rt[3]], tr, (rt[2] - rt[0]) * 0.5, '#94523a', { ridgeU: false, wall: '#e8c890', trim: tim });
  shop(c, side(b, 0), -side(b, 0).hw + 0.03, U * 0.48, G, 0.14, { fas: tim, gl: '#5a6a6e', dr: '#3f6a4a', aw: ['#4f8a5c', '#f4e8cc'] });
  shop(c, side(rt, 1), -side(rt, 1).hw + 0.03, side(rt, 1).hw - 0.03, G, 0.14, { fas: '#3f5f6a', gl: '#5a6a6e', dr: '#8a3f2c' });
  shop(c, side(rt, 3), -side(rt, 3).hw + 0.03, side(rt, 3).hw - 0.03, G, 0.14, { fas: '#8a3f2c', gl: '#5a6a6e', aw: ['#b8482f', '#f4e8cc'] });
  detail(f, () => {
    for (let i = 0; i <= 5 * c.z; i++) { const t = -side(b, 0).hw + 0.01 + (i * (side(b, 0).hw * 2 - 0.02)) / (5 * c.z); sb(c, side(b, 0), t - 0.0045, t + 0.0045, -0.003, 0.0065, G + 0.142, tb - G - 0.17, tim); }
  });
  chim(c, -U * 0.6, -V * 0.7, tb + 0.05, 0.16 * s, '#b0603f'); chim(c, U * 0.4, -V * 0.7, tb + 0.05, 0.16 * s, '#b0603f', 0.045, false);
  // the butter-cross
  const cu = -U * 0.24, cv = V * 0.3, r = Math.min(U, V) * 0.42, ph = 0.1 + 0.05 * c.s, st = '#d8c190', q = Math.PI / 8;
  for (let i = 0; i < 3; i++) loft(c, ringAt(8, r + 0.05 - i * 0.02, cu, cv, q), ringAt(8, r + 0.05 - i * 0.02, cu, cv, q), G + 0.0025 + i * 0.01, G + 0.0125 + i * 0.01, '#b8a888', '#cfc0a0');
  const y = G + 0.0325;
  for (let i = 0; i < 8; i++) {
    const a = q + (i / 8) * Math.PI * 2, pu = cu + Math.cos(a) * r * 0.93, pv = cv + Math.sin(a) * r * 0.93;
    cyl(c, pu, pv, y, 0.016 * s, ph, st, 0.013 * s, 6); cyl(c, cu + Math.cos(a) * r, cv + Math.sin(a) * r, y, 0.013 * s, ph * 0.7, st, 0.006 * s, 5);
    cyl(c, cu + Math.cos(a) * r * 0.97, cv + Math.sin(a) * r * 0.97, y + ph + 0.03, 0.012 * s, 0.05 * s, st, 0.003, 5);
    // pointed spandrels between the piers
    const a2 = a + Math.PI / 4, A = (t: number, yy: number): V3 => [cu + (Math.cos(a) * (1 - t) + Math.cos(a2) * t) * r * 0.95, yy, cv + (Math.sin(a) * (1 - t) + Math.sin(a2) * t) * r * 0.95];
    const col = K(c, st), yt = y + ph + 0.02, yb = y + ph * 0.55, ym = y + ph * 0.96;
    for (const [p, k, yp, yk] of [[0, 0.22, yb, y + ph * 0.86], [0.22, 0.5, y + ph * 0.86, ym], [0.5, 0.78, ym, y + ph * 0.86], [0.78, 1, y + ph * 0.86, yb]]) {
      f.quad(f.b.s, A(k, yk), A(p, yp), A(p, yt), A(k, yt), col); f.quad(f.b.s, A(p, yp), A(k, yk), A(k, yt), A(p, yt), shade(col, 0.7));
    }
  }
  const y2 = y + ph + 0.02;
  loft(c, ringAt(8, r * 1.05, cu, cv, q), ringAt(8, r * 1.05, cu, cv, q), y2, y2 + 0.012, '#c8b080');
  loft(c, ringAt(8, r * 1.0, cu, cv, q), ringAt(8, r * 0.3, cu, cv, q), y2 + 0.012, y2 + 0.012 + r * 0.62, '#7f8a84', '#7f8a84');
  const y3 = y2 + 0.012 + r * 0.62;
  cyl(c, cu, cv, y3 - 0.004, r * 0.26, 0.07 * s, st, r * 0.26, 8);
  for (let d = 0; d < 4; d++) { const nu = [0, 1, 0, -1][d], nv = [1, 0, -1, 0][d]; arch(c, { cu: cu + nu * r * 0.245, cv: cv + nv * r * 0.245, nu, nv, hw: 0.03 }, 0, y3 + 0.01 * s, 0.015 * s, 0.048 * s, '#5a5248', 0.8, 0.005); }
  cyl(c, cu, cv, y3 + 0.066 * s, r * 0.33, 0.09 * s, '#7f8a84', 0.004, 8);
  mcyl(c, cu, cv, y3 + 0.145 * s, 0.003 * s, 0.05 * s, '#d9b25a', 0.003 * s, 5); f.box(f.b.m, cu + 0.01 * s, y3 + 0.18 * s, cv, 0.034 * s, 0.012 * s, 0.004, K(c, '#d9b25a'));
  if (c.on) lamp(c, cu, cv, y + ph * 0.75, 0.02 * s, 0.018, 0.02 * s);
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.78; crate(c, cu + Math.cos(a) * r * 0.5, cv + Math.sin(a) * r * 0.5, y, ['#f3dc8a', '#e6d3a0', '#8fae4a', '#d9663c'][i], 0.9 + 0.3 * c.s); }
  stalls(c, rc(c, -0.94, 0.78, 0.46, 0.96), G + 0.0025, ['#4f8a5c', '#b8482f', '#e8b03c'], 0.75 + 0.15 * c.s);
}

/** Wharf market: narrow boats with awnings moored in a basin, brick warehouse with hoist, hump-backed footbridge. */
function canalBasinMarket(lot: Lot): void {
  const c = mk(lot, 421), { f, U, V, s } = c;
  ground(c, '#a68f74');
  const w: R = rc(c, -0.94, -0.94, 0.94, -0.42), n = fl(c, 2), br = '#b86a48';
  const t = block(c, w, G, n, { w: br, t: '#e8d8b4', g: '#4f5f66', open: [0], blind: [2], plinth: '#7a6a5c', gh: 0.15 });
  const k = 2 + c.z, sp = (w[2] - w[0]) / k;
  for (let i = 0; i < k; i++) roof(c, [w[0] + i * sp + (i ? 0.012 : 0), w[1], w[0] + (i + 1) * sp - (i < k - 1 ? 0.012 : 0), w[3]], t, Math.min(sp * 0.42, 0.15 * s), '#5f7482', { ridgeU: false, wall: br, trim: '#e8d8b4', overhang: 0.008 });
  const wf = side(w, 0);
  arches(c, wf, -wf.hw + 0.02, wf.hw - 0.02, k * 2 - 1, G + 0.004, 0.125, '#e8d8b4', '#5a5248', 0.7);
  for (let i = 0; i < k; i += 2) {
    const tt = -wf.hw + (i + 0.5) * sp;
    sb(c, wf, tt - 0.03 * s, tt + 0.03 * s, 0, 0.05 * s, t - 0.012, 0.045 * s, '#3f6a5a', '#5f7482');
    strut(c, at(wf, tt, 0.04 * s, t - 0.012), at(wf, tt, 0.04 * s, G + 0.2), 0.0025, '#d8c49a'); f.ellipsoid(f.b.s, at(wf, tt, 0.04 * s, 0)[0], G + 0.18, at(wf, tt, 0.04 * s, 0)[2], 0.018 * s, 0.022 * s, 0.018 * s, K(c, '#e6d3a0'), 7, 4);
  }
  // basin
  const b: R = rc(c, -0.92, -0.12, 0.92, 0.8);
  basin(c, b, '#cdb994', '#3f8f9c', 0.026);
  patch(c, rc(c, -0.94, -0.41, 0.94, -0.13), '#c2a67e');
  detail(f, () => { for (let i = 0; i < 7 * c.z; i++) { const u = b[0] + 0.05 + hash01(c.seed, i, 5114) * (b[2] - b[0] - 0.14), v = b[1] + 0.04 + hash01(c.seed, i, 5115) * (b[3] - b[1] - 0.07); f.flat(f.b.s, u, v, u + 0.05, v + 0.005, G + 0.0085 + (i % 5) * 0.0002, K(c, '#8fd0d4')); } });
  const nb = 2 + c.z, hulls = ['#b8402f', '#2f6a5a', '#35568a', '#7a3f6a', '#c8852f'], aw = ['#f0b03c', '#e8e0cc', '#d9503c', '#7fae3c', '#4a90b0'];
  const uu = b[0] + 0.04, bw = U * 1.3 - 0.06, L = Math.min(V * 0.74, 0.62), pitch = bw / nb, hb = Math.min(0.05, pitch * 0.3), v0 = b[1] + 0.045;
  for (let i = 0; i < nb; i++) {
    const u = uu + (i + 0.5) * pitch, v1 = v0 + L, y = G + 0.0075;
    const hull = (d: number): Pt2[] => [[u, v1 + d], [u + hb + d, v1 - 0.07], [u + hb + d, v0 - d], [u - hb - d, v0 - d], [u - hb - d, v1 - 0.07]];
    loft(c, hull(-0.006), hull(0), y, y + 0.03, hulls[i % 5], '#c49a62'); loft(c, hull(0.003), hull(0.003), y + 0.022, y + 0.028, '#f4e0a8');
    const cab: R = [u - hb * 0.74, v0 + 0.015, u + hb * 0.74, v0 + L * 0.34];
    bx(c, cab, y + 0.03, 0.045, hulls[(i + 2) % 5], '#d9cba8'); mcyl(c, u - hb * 0.3, v0 + L * 0.12, y + 0.075, 0.006, 0.03, '#3f474d', 0.006, 6);
    for (const d of [1, 3]) pane(c, side(cab, d), -L * 0.07, L * 0.07, y + 0.044, y + 0.064, '#5a7078', 0.7);
    for (let j = 0; j < 3; j++) { const vv = v0 + L * (0.43 + j * 0.13); crate(c, u, vv, y + 0.03, ['#d9503c', '#7fae3c', '#f0b03c', '#e0803c', '#8a5a9a'][(i + j) % 5], hb * 24); }
    const y2 = y + 0.11, va = v0 + L * 0.37, vb = v0 + L * 0.8, cA = K(c, aw[i % 5]);
    if (!c.boarded) { f.quad(f.b.s, [u + hb * 1.2, y2 - 0.022, vb], [u + hb * 1.2, y2 - 0.022, va], [u, y2, va], [u, y2, vb], cA); f.quad(f.b.s, [u - hb * 1.2, y2 - 0.022, va], [u - hb * 1.2, y2 - 0.022, vb], [u, y2, vb], [u, y2, va], shade(cA, 0.88)); }
    for (const vv of [va + 0.004, vb - 0.004]) for (const d of [-1, 1]) bx(c, [u + d * hb * 0.9 - 0.003, vv - 0.003, u + d * hb * 0.9 + 0.003, vv + 0.003], y + 0.03, 0.06, '#7a5a3c');
  }
  // hump-backed bridge over the right arm
  const bu0 = U * 0.5, bu1 = U * 0.5 + 0.16 * s * 0.8, N = 8, bv0 = b[1] - 0.05, bv1 = b[3] + 0.05, rise = 0.09 + 0.02 * c.z;
  const HY = (t: number): number => G + 0.006 + Math.sin(t * Math.PI) * rise, br2 = K(c, '#c07a54');
  for (let i = 0; i < N; i++) {
    const p = i / N, q = (i + 1) / N, va = bv0 + (bv1 - bv0) * p, vb = bv0 + (bv1 - bv0) * q, lo = (t: number): number => Math.max(G + 0.001, HY(t) - 0.045 - 0.02 * Math.abs(t - 0.5));
    f.quad(f.b.s, [bu0, HY(q), vb], [bu1, HY(q), vb], [bu1, HY(p), va], [bu0, HY(p), va], K(c, '#d8c49a'));
    for (const [u, o] of [[bu1, 1], [bu0, -1]]) {
      const a: V3 = [u, lo(p), va], d: V3 = [u, lo(q), vb], e: V3 = [u, HY(q) + 0.022, vb], g: V3 = [u, HY(p) + 0.022, va];
      if (o > 0) { f.quad(f.b.s, d, a, g, e, br2); f.quad(f.b.s, [u - 0.012, g[1] - 0.022, va], [u - 0.012, e[1] - 0.022, vb], [u - 0.012, e[1], vb], [u - 0.012, g[1], va], br2); f.quad(f.b.s, [u - 0.012, e[1], vb], e, g, [u - 0.012, g[1], va], K(c, '#e8d8b4')); }
      else { f.quad(f.b.s, a, d, e, g, br2); f.quad(f.b.s, [u + 0.012, e[1] - 0.022, vb], [u + 0.012, g[1] - 0.022, va], [u + 0.012, g[1], va], [u + 0.012, e[1], vb], br2); f.quad(f.b.s, e, [u + 0.012, e[1], vb], [u + 0.012, g[1], va], g, K(c, '#e8d8b4')); }
    }
  }
  for (let i = 0; i < 3 * c.z; i++) { barrel(c, -U * 0.86 + i * 0.05, -V * 0.3, G + 0.0025, 1); }
  for (const u of [-0.8, 0.9]) lampAt(c, u * U, V * 0.9, 0.13);
  for (let i = 0; i < 2 + c.z; i++) planter(c, [-U * 0.6 + i * 0.16 * s, V * 0.87, -U * 0.6 + i * 0.16 * s + 0.09, V * 0.95]);
}

/** Twin iron-and-glass halls with raised lanterns and a glazed street between them, among beds of cut flowers. */
function twinPavilionFlowers(lot: Lot): void {
  const c = mk(lot, 431), { f, U, V, s } = c;
  ground(c, '#b3a286');
  const fr = '#1f5a46', wh = 0.15 + 0.03 * c.z;
  for (const d of [-1, 1]) {
    const h: R = d < 0 ? rc(c, -0.95, -0.92, -0.17, 0.4) : rc(c, 0.17, -0.92, 0.95, 0.4);
    bx(c, grow(h, 0.006), G, 0.034, '#c4704a');
    glassBox(c, h, G + 0.034, wh, fr, '#86b4a8', 0.55, 0.11);
    const y = G + 0.034 + wh, m = grow(h, -Math.min(h[2] - h[0], h[3] - h[1]) * 0.22);
    loft(c, rectRing(...grow(h, 0.016)), rectRing(...m), y, y + 0.09 * s, '#cfe0da', '#cfe0da');
    // iron ribs over the glazed skirt
    const g0 = grow(h, 0.016);
    for (const d of [0, 1, 2, 3]) { const a = side(g0, d), b = side(m, d), k = 4 + 2 * c.z; for (let i = 0; i < k; i++) { const q = -1 + (2 * i) / k; strut(c, at(a, q * a.hw, 0, y + 0.002), at(b, q * b.hw, 0, y + 0.09 * s + 0.002), i % k ? 0.0045 : 0.009, fr); } }
    for (const d of [0, 1]) sb(c, side(g0, d), -side(g0, d).hw, side(g0, d).hw, 0, 0.006, y - 0.008, 0.016, '#f4ead0');
    glassBox(c, grow(m, -0.004), y + 0.09 * s - 0.002, 0.06 * s, fr, '#a8d0c4', 0.7, 0.09);
    roof(c, grow(m, 0.004), y + 0.15 * s, 0.07 * s, '#dbe6de', { kind: 'hip', trim: '#f4ead0' });
    { const a = grow(m, 0.032), l = (a[3] - a[1] - (a[2] - a[0])) / 2 + 0.006; if (l > 0.016) bx(c, [(a[0] + a[2]) / 2 - 0.012, (a[1] + a[3]) / 2 - l, (a[0] + a[2]) / 2 + 0.012, (a[1] + a[3]) / 2 + l], y + 0.22 * s + 0.005, 0.023, '#f4ead0'); }
    const w = side(h, 0);
    for (const t of [0]) { sb(c, w, t - 0.07 * s, t + 0.07 * s, 0, 0.02, G + 0.0342, wh * 0.86, '#e8dcc0'); arch(c, w, t, G + 0.036, 0.05 * s, wh * 0.78, '#5a7a74', 0.75, 0.024); }
    mcyl(c, (h[0] + h[2]) / 2, (h[1] + h[3]) / 2, y + 0.22 * s, 0.004 * s, 0.06 * s, '#d9b25a', 0.0015, 5);
  }
  const g: R = rc(c, -0.17, -0.86, 0.17, 0.46);
  patch(c, g, '#d9c6a0');
  vault(c, grow(g, -0.008), G + 0.05 + wh, U * 0.2, false, '#a8cfd0', fr, 0.5, '#a8cfd0', 10);
  for (const v of [g[3] - 0.014, g[1] + 0.014]) for (const d of [-1, 1]) bx(c, [d * (U * 0.17 - 0.016) - 0.007, v - 0.007, d * (U * 0.17 - 0.016) + 0.007, v + 0.007], G + 0.0025, wh + 0.045, fr);
  neon(c, { cu: 0, cv: g[3], nu: 0, nv: 1, hw: U * 0.17 }, -U * 0.12, U * 0.12, G + 0.02 + wh, G + 0.045 + wh, '#ffd0dc', 0.004, 1.1);
  // flower beds in colour stripes and barrows
  const cols = ['#e2503f', '#f3c244', '#d070b0', '#f6f0e0', '#8a62b8', '#f08a3c'], n = 6 + 3 * c.z, bw = (U * 1.86) / n;
  for (let i = 0; i < n; i++) {
    const u = -U * 0.93 + i * bw;
    if (Math.abs(u + bw / 2) < U * 0.12) continue;
    bx(c, [u + 0.006, V * 0.56, u + bw - 0.006, V * 0.76], G, 0.016, '#7a5a3c', '#4f8a3c');
    detail(f, () => { for (let j = 0; j < 4; j++) f.dome(f.b.s, u + bw / 2 + ((j % 2) - 0.5) * bw * 0.3, G + 0.016, V * (0.59 + j * 0.047), Math.min(0.018 * s, bw * 0.28), K(c, cols[i % 6]), 6, 2, 0.8); });
  }
  stalls(c, rc(c, -0.92, 0.8, -0.14, 0.97), G, ['#d070b0', '#2f7a66', '#f3c244'], 0.7 + 0.15 * c.s); stalls(c, rc(c, 0.14, 0.8, 0.92, 0.97), G, ['#f3c244', '#e2503f', '#2f7a66'], 0.7 + 0.15 * c.s);
}

/** Honeycomb of hexagonal canopies at stepped heights: planted, timber and solar cells over an open market floor. */
function honeycombCanopyMarket(lot: Lot): void {
  const c = mk(lot, 433), { f, U, V, s } = c;
  ground(c, '#b7a78c');
  patch(c, rc(c, -0.96, -0.96, 0.96, 0.96), '#d0bf9c');
  const nx = Math.max(3, 1 + c.z), r = (U * 1.94) / (1.732 * (nx + 0.5)), dx = r * 1.732, dy = r * 1.5;
  const ny = Math.max(2, Math.floor((V * 1.94 - r * 2) / dy) + 1), u0 = -((nx - 0.5) * dx) / 2, v0 = -((ny - 1) * dy) / 2;
  let k = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
    const u = u0 + (i + (j % 2 ? 0.5 : 0)) * dx, v = v0 + j * dy;
    const kind = (i * 2 + j * 3) % 5, front = j === ny - 1;
    if (front && i === (nx >> 1)) { planterHex(c, u, v, r * 0.7); continue; }
    const y = G + 0.15 + 0.03 * c.z + ((i * 3 + j * 5 + (i & j)) % 4) * 0.034 * s + (ny - 1 - j) * 0.03;
    const hex = (q: number): Pt2[] => ringAt(6, r * q, u, v, Math.PI / 6);
    cyl(c, u, v, G + 0.0025, 0.03 * s, y - G - 0.05 * s, '#b07a48', 0.024 * s, 6);
    loft(c, hex(0.12), hex(0.94), y - 0.055 * s, y, '#c89058', '#c89058', false);
    loft(c, hex(0.965), hex(0.965), y, y + 0.02, kind === 2 ? '#f0c14a' : '#e8d8b4', kind === 0 || kind === 3 ? '#3f7440' : kind === 1 ? '#3f5f8a' : kind === 2 ? '#f0b83c' : '#e4d2a8');
    if (kind === 0 || kind === 3) rim(c, hex(0.985), hex(0.985 - 0.05 / r), y + 0.012, y + 0.05, '#fbf0d6');
    if (kind === 1) { loft(c, hex(0.8), hex(0.8), y + 0.02, y + 0.025, '#8fb0c8', '#35598c'); detail(f, () => { for (let q = -1; q <= 1; q++) bx(c, [u - r * 0.62, v + q * r * 0.3 - 0.003, u + r * 0.62, v + q * r * 0.3 + 0.003], y + 0.0252, 0.002, '#b8ccd8'); }); }
    else if (kind === 0 || kind === 3) { for (let q = 0; q < 4; q++) { const a = q * 1.7 + k; f.dome(f.b.s, u + Math.cos(a) * r * 0.45, y + 0.02, v + Math.sin(a) * r * 0.45, r * (0.16 + 0.05 * (q % 3)), K(c, ['#2f6a3a', '#5f9a45', '#e07ab0', '#f0c04a'][q]), 6, 3, 0.9); } }
    else if (kind === 4) glassLoft(c, hex(0.62), hex(0.12), y + 0.02, y + 0.07 * s, '#8fc4cc', 2.3, true);
    // lamplit paving under the canopy and a lantern at each front corner
    { const p = ringAt(6, r * 0.93, u, v, Math.PI / 6); for (let q = 0; q < 6; q++) { const a = p[q], b = p[(q + 1) % 6]; c.f.tri(c.on ? f.b.e : f.b.s, [u, G + 0.0052, v], [a[0], G + 0.0052, a[1]], [b[0], G + 0.0052, b[1]], K(c, '#dcc394'), c.on ? 2.3 : 0); } }
    for (const q of [0, 1, 2, 3]) { const p = hex(0.9)[(q + 5) % 6]; lamp(c, p[0], p[1], y - 0.03 * s, 0.016 * s, 0.02 * s, 0.016 * s, '#ffd890', 2.7); }
    // glazed kiosks on the back rows, stalls to the front
    if (j < ny - 1 && (i + j) % 2 === 0) { const q = ringAt(6, r * 0.6, u, v, Math.PI / 6); glassLoft(c, q, q, G + 0.0025, G + 0.105, '#7fa8a4', 2.4, false); loft(c, ringAt(6, r * 0.64, u, v, Math.PI / 6), ringAt(6, r * 0.64, u, v, Math.PI / 6), G + 0.105, G + 0.12, ['#d9604a', '#3f8f80', '#e8a83c'][k % 3]); }
    else for (const d of [-1, 1]) stall(c, u + d * r * 0.42, v + r * 0.1, G + 0.0025, ['#e2543f', '#3f9a7c', '#f0b03c'][(k + (d > 0 ? 1 : 0)) % 3], '#f6ecd6', Math.min(1.3, r * 4.4));
  }
}
function planterHex(c: C, u: number, v: number, r: number): void {
  loft(c, ringAt(6, r, u, v, Math.PI / 6), ringAt(6, r, u, v, Math.PI / 6), G + 0.0025, G + 0.024, '#c89058', '#6fa045');
  tree(c, u, v, 0.6 * c.s, false, G + 0.024);
}

/* ------------------------------------------------------------------------------------------ */
/* Taverns                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Whitewashed roadside inn round a stable yard, with a thatched main house, carriage arch and a hanging sign post. */
function waysideInn(lot: Lot): void {
  const c = mk(lot, 439), { f, U, V, s } = c;
  ground(c, '#ab8a62');
  const m: R = rc(c, -0.94, -0.92, -0.3, 0.6), w: R = rc(c, -0.3, -0.92, 0.94, -0.38), n = fl(c, 1) + (c.z > 2 ? 1 : 0), wh = '#f4ead2', th = '#c39a55';
  const tm = block(c, m, G, n, { w: wh, t: '#c8a878', g: '#4c5a5e', gh: 0.15, noCor: true, plinth: '#6a5a48', open: [0], blind: [2] });
  const rh = (m[2] - m[0]) * 0.6;
  roof(c, m, tm, rh, th, { ridgeU: false, wall: wh, trim: '#a67f42', overhang: 0.045, thickness: 0.034 });
  bx(c, [(m[0] + m[2]) / 2 - 0.03, m[1] + 0.01, (m[0] + m[2]) / 2 + 0.03, m[3] - 0.01], tm + rh + 0.012, 0.026, '#a67f42');
  const tw = block(c, w, G, Math.max(1, n - 1) + (c.z === 1 ? 0 : 0), { w: '#e8c48c', t: '#8a6240', g: '#4c5a5e', gh: 0.16, noCor: true, plinth: '#6a5a48', open: [0], blind: [3] });
  roof(c, [w[0] - 0.05, w[1], w[2], w[3]], tw, (w[3] - w[1]) * 0.5, '#a85a3c', { ridgeU: true, wall: '#e8c48c', trim: '#6b4630' });
  // carriage arch, stable doors with open tops
  const wf = side(w, 0), k = 2 + c.z;
  arch(c, wf, -wf.hw * 0.62, G, 0.055, 0.135, '#8a6240', 0, 0.004); arch(c, wf, -wf.hw * 0.62, G, 0.044, 0.12, '#5a4638', 0.6, 0.007);
  for (let i = 0; i < k; i++) {
    const t = -wf.hw * 0.62 + 0.1 + ((i + 0.5) * (wf.hw * 1.62 - 0.12)) / k;
    fc(c, wf, t - 0.032, t + 0.032, G, G + 0.115, K(c, '#8a6240'), 0.004); fc(c, wf, t - 0.026, t + 0.026, G + 0.002, G + 0.06, K(c, '#3f6a5a'), 0.007); pane(c, wf, t - 0.026, t + 0.026, G + 0.064, G + 0.109, '#5a4a40', 0.5, 0.007);
  }
  // front: door, bow bench, windows
  const mf = side(m, 0);
  door(c, mf, 0, G, 0.034, 0.1, '#7a2f26', '#6b4630'); sb(c, mf, -0.06, 0.06, 0, 0.055, G + 0.114, 0.012, '#6b4630', th);
  for (const d of [-1, 1]) { pane(c, mf, d * mf.hw * 0.62 - 0.035, d * mf.hw * 0.62 + 0.035, G + 0.045, G + 0.1, '#5a6460', 0.75, 0.006); sb(c, mf, d * mf.hw * 0.62 - 0.045, d * mf.hw * 0.62 + 0.045, 0, 0.016, G + 0.034, 0.01, '#c4503c'); pane(c, mf, d * mf.hw * 0.3 - 0.03, d * mf.hw * 0.3 + 0.03, tm + 0.03, tm + 0.085, '#5a6460', 0.65, 0.006); }
  chim(c, m[0] + 0.09, m[1] + 0.14, tm + 0.03, rh + 0.06, '#b8694a', 0.06); chim(c, w[2] - 0.1, (w[1] + w[3]) / 2, tw + 0.05, 0.16 * s, '#b8694a', 0.045, false);
  // yard: trough, cart, hay, sign post
  patch(c, rc(c, -0.28, -0.34, 0.94, 0.58), '#c3a273');
  const cu = U * 0.6, cv = V * 0.12, q = 0.8 + 0.25 * c.s;
  bx(c, [cu - 0.09 * q, cv - 0.04 * q, cu + 0.09 * q, cv + 0.04 * q], G + 0.04 * q, 0.03 * q, '#8a4a34', '#e3c25a');
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.hcylV(f.b.s, cv + b * 0.046 * q - 0.004, cv + b * 0.046 * q + 0.004, cu + a * 0.055 * q, G + 0.031 * q, 0.028 * q, K(c, '#5a3a26'), 10, true);
  strut(c, [cu - 0.09 * q, G + 0.05 * q, cv], [cu - 0.19 * q, G + 0.02, cv], 0.007, '#6b4630');
  bx(c, [U * 0.1, V * 0.3, U * 0.1 + 0.12 * q, V * 0.3 + 0.04 * q], G, 0.028, '#a89c86', '#5aa0b0');
  for (let i = 0; i < 2 + c.z; i++) f.hcylU(f.b.s, U * 0.86 - 0.07 - (i % 2) * 0.01, U * 0.86, -V * 0.26 + i * 0.062, G + 0.03, 0.028, K(c, '#e0bf5a'), 9, true);
  const su = -U * 0.06, sv = V * 0.86;
  bx(c, [su - 0.008, sv - 0.008, su + 0.008, sv + 0.008], G, 0.25 * s, '#6b4630'); bx(c, [su, sv - 0.005, su + 0.085 * s, sv + 0.005], G + 0.235 * s, 0.009, '#6b4630');
  const sg: R = [su + 0.018 * s, sv - 0.004, su + 0.082 * s, sv + 0.004]; bx(c, sg, G + 0.15 * s, 0.075 * s, '#2f5f58');
  disc(c, side(sg, 0), 0, G + 0.187 * s, 0.022 * s, '#ffd27a', 0.004, 1.2);
  terrace(c, rc(c, -0.92, 0.66, -0.2, 0.95), G, null); longTables(c, rc(c, 0.12, 0.64, 0.92, 0.95), G);
  tree(c, U * 0.86, V * 0.5, 0.75 * s);
}

/** Alpine refuge on a rocky knoll: stone base, log storey, deep snow-shedding roof weighted with stones, sun deck on props. */
function mountainHutTavern(lot: Lot): void {
  const c = mk(lot, 443), { f, U, V, s } = c;
  ground(c, '#8fa05c');
  const hh = 0.09 * s;
  const R3 = (k: number, sd: number): Pt2[] => Array.from({ length: 11 }, (_, i): Pt2 => { const a = -(i / 11) * Math.PI * 2, r = k * (0.9 + 0.1 * hash01(i, c.seed + sd, 5116)); return [Math.max(-U, Math.min(U, Math.cos(a) * r * U * 1.18)), Math.max(-V, Math.min(V * 0.62, -V * 0.18 + Math.sin(a) * r * V))]; });
  const a0 = R3(0.98, 1), a1 = R3(0.86, 1);
  // broken rock and turf: every facet its own colour, so the slope never reads as one band
  const crag = (lo: Pt2[], hi: Pt2[], y0: number, y1: number, sd: number): void => lo.forEach((p, i) => {
    const j = (i + 1) % lo.length, m = (a: Pt2, b: Pt2): Pt2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = lo[j], P = hi[i], Q = hi[j], b = m(p, q), t0 = m(P, Q);
    const pal = ['#8a7450', '#6f8a3c', '#9a8560', '#7f6a48', '#83983f'], col = (k: number): RGB => K(c, pal[Math.floor(hash01(i * 2 + k, c.seed + sd, 5117) * 4.99)]), V = (a: Pt2, yy: number): V3 => [a[0], yy, a[1]];
    f.tri(f.b.s, V(p, y0), V(b, y0), V(P, y1), col(0)); f.quad(f.b.s, V(b, y0), V(q, y0), V(t0, y1), V(P, y1), col(1)); f.tri(f.b.s, V(q, y0), V(Q, y1), V(t0, y1), col(2));
  });
  const b0 = a1.map(([u, v]): Pt2 => [u * 0.95, v * 0.95]), b1 = R3(0.74, 1), ym = G + hh * 0.55;
  loft(c, a1, a1, ym - 0.002, ym, '#83983f', '#83983f'); loft(c, b1, b1, G + hh - 0.007, G + hh - 0.005, '#93ae5c', '#93ae5c');
  crag(a0, a1, G, ym - 0.002, 1); crag(b0, b1, ym, G + hh - 0.007, 2);
  a1.forEach(([u, v], i) => { if (i % 2 === 0 && v > -V * 0.5) f.ellipsoid(f.b.s, Math.max(0.03 * s - U, Math.min(U - 0.03 * s, u)), ym, v, 0.03 * s, 0.02 * s, 0.026 * s, K(c, i % 4 ? '#a59a84' : '#8c8068'), 6, 4); });
  const y = G + hh, h: R = rc(c, -0.6, -0.72, 0.5, 0.06), n = fl(c, 1);
  const y1 = bx(c, h, y - 0.02, 0.11, '#b0a694');
  const wf = side(h, 0);
  arches(c, wf, -wf.hw + 0.02, wf.hw - 0.02, 1 + 2 * c.z, y + 0.004, 0.07, '#d8ccb4', '#5a5248', 0.7);
  const up = grow(h, 0.02), t = block(c, up, y1, n, { w: '#a8693c', t: '#e6c48a', g: '#54606a', gh: 0.115, noCor: true, noPl: true });
  detail(f, () => { for (let i = 1; i < Math.round((t - y1) / 0.03); i++) for (const d of [0, 1]) sb(c, side(up, d), -side(up, d).hw, side(up, d).hw, 0, 0.002, y1 + i * 0.03 - 0.0015, 0.003, '#7a4826'); });
  const rf = (up[2] - up[0]) * 0.34;
  roof(c, up, t, rf, '#7f8a90', { ridgeU: false, wall: '#a8693c', trim: '#6b4226', overhang: 0.07, thickness: 0.03 });
  const um = (up[0] + up[2]) / 2, hw = (up[2] - up[0]) / 2 + 0.05;
  for (let i = 0; i < 3 * c.z; i++) for (const d of [-1, 1]) for (const k of [0.35, 0.72]) {
    const v = up[1] + ((i + 0.5) * (up[3] - up[1])) / (3 * c.z), yy = t + 0.03 + rf * (1 - (k * hw) / hw);
    f.ellipsoid(f.b.s, um + d * k * hw, yy + 0.004, v, 0.016, 0.011, 0.014, K(c, '#c8c2b4'), 6, 3);
  }
  pane(c, { ...side(up, 0), cv: up[3] }, -0.03 * s, 0.03 * s, t + rf * 0.2, t + rf * 0.2 + 0.05 * s, '#54606a', 0.75, 0.004);
  // balcony with flower boxes
  sb(c, side(up, 0), -side(up, 0).hw, side(up, 0).hw, 0, 0.05, y1 + 0.006, 0.01, '#8a5530'); rail(c, side(up, 0), -side(up, 0).hw, side(up, 0).hw, 0.05, y1 + 0.016, 0.034, '#6b4226');
  detail(f, () => { for (let i = 0; i < 4 * c.z; i++) { const tt = -side(up, 0).hw + ((i + 0.5) * 2 * side(up, 0).hw) / (4 * c.z), p = at(side(up, 0), tt, 0.056, 0); f.box(f.b.s, p[0], y1 + 0.03, p[2], 0.04, 0.014, 0.012, K(c, i % 2 ? '#e2503f' : '#f06a8a')); } });
  chim(c, um - 0.1 * s, up[1] + 0.12, t + rf * 0.4, rf * 0.6 + 0.12, '#b0a694', 0.06);
  // sun deck on timber props down to the lawn
  const dk: R = rc(c, -0.62, 0.1, 0.52, 0.56);
  bx(c, dk, y - 0.012, 0.012, '#8a5530', '#c08a50'); posts(c, grow(dk, -0.008), G, hh - 0.012, '#6b4226', 0.2, 0.014, [0, 1, 3]);
  rail(c, side(dk, 0), -side(dk, 0).hw, side(dk, 0).hw, 0, y, 0.034, '#6b4226'); rail(c, side(dk, 1), -side(dk, 1).hw, side(dk, 1).hw, 0, y, 0.034, '#6b4226');
  terrace(c, grow(dk, -0.02), y, ['#d9503c', '#f4e8cc']);
  // steps, path, wood stack, signpost, spruces
  const nst = 6; for (let i = 0; i < nst; i++) bx(c, [U * 0.56, V * 0.24 + i * 0.026 * s, U * 0.56 + 0.1 * s, V * 0.24 + (i + 1) * 0.026 * s], G, hh * (1 - i / nst), '#b8ae9a');
  patch(c, [U * 0.56, V * 0.24 + nst * 0.026 * s, U * 0.56 + 0.1 * s, V * 0.98], '#c9b48a');
  detail(f, () => { for (let j = 0; j < 3; j++) for (let i = 0; i < 4 - j; i++) f.hcylV(f.b.s, V * 0.7, V * 0.7 + 0.07 * s, -U * 0.8 + (i + j * 0.5) * 0.028, G + 0.013 + j * 0.022, 0.0125, K(c, i % 2 ? '#b98850' : '#9a6c3c'), 7, true); });
  const pu = U * 0.4, pv = V * 0.86; bx(c, [pu - 0.006, pv - 0.006, pu + 0.006, pv + 0.006], G, 0.16 * s, '#6b4226');
  for (let i = 0; i < 3; i++) bx(c, [pu - (i % 2 ? 0.07 : 0.01) * s, pv + 0.0065, pu + (i % 2 ? 0.01 : 0.07) * s, pv + 0.011], G + (0.08 + i * 0.026) * s, 0.018 * s, '#e8b83c');
  for (const [a, b, k] of [[-0.86, 0.82, 0.8], [-0.55, 0.88, 0.6], [0.84, 0.84, 0.75], [0.82, -0.8, 0.85], [-0.82, -0.82, 0.8], [0.9, 0.35, 0.55]]) tree(c, a * U, b * V, k * s, true, G);
}

/** Granite lighthouse with a keeper's cottage pub on a sea-washed rock, slipway and lobster pots. */
function lighthouseKeepersTavern(lot: Lot): void {
  const c = mk(lot, 449), { f, U, V, s } = c;
  ground(c, '#5f9fae');
  c.f.flat(f.b.g, -U, -V, U, V, G + 0.003, K(c, '#3f8fa6'));
  const rock = (k: number): Pt2[] => Array.from({ length: 13 }, (_, i): Pt2 => { const a = -(i / 13) * Math.PI * 2 + 0.2, r = k * (0.86 + 0.14 * hash01(i, c.seed, 5117)), sq = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.7; return [Math.max(-U, Math.min(U, Math.cos(a) * r * U * sq)), Math.max(-V, Math.min(V, -V * 0.06 + Math.sin(a) * r * V * 0.92 * sq))]; });
  const y = G + 0.05;
  loft(c, rock(1).map(([u, v]): Pt2 => [u * 0.99, v * 0.99]), rock(0.9), G, y - 0.02, '#8a7f6c', '#a2967e'); loft(c, rock(0.87), rock(0.82), y - 0.02, y, '#a2967e', '#86a45a');
  // cottage row
  const h: R = rc(c, -0.72, -0.62, 0.3, -0.12), n = fl(c, 1), t = block(c, h, y, n, { w: '#f6eedc', t: '#2f6a8a', g: '#4c6070', gh: 0.135, noCor: true, plinth: '#5a6a74', open: [0] });
  roof(c, h, t, (h[3] - h[1]) * 0.46, '#5f7280', { ridgeU: true, wall: '#f6eedc', trim: '#e8e0cc' });
  chim(c, h[0] + 0.07, (h[1] + h[3]) / 2, t + 0.04, (h[3] - h[1]) * 0.46 + 0.04, '#d8ccb4', 0.055);
  const sn: R = [h[0] + 0.04, h[3], h[2] - 0.14, h[3] + 0.13 * s];
  shop(c, side(h, 0), h[2] - 0.14 - (h[0] + h[2]) / 2 + 0.01, side(h, 0).hw - 0.02, y, 0.13, { fas: '#c8402f', gl: '#5a7480', n: 1, dr: '#c8402f' });
  shed(c, [sn[0], sn[1], sn[2], sn[3]], bx(c, sn, y, 0.09, '#f6eedc'), 0.045, '#5f7280', '#f6eedc', 2);
  for (const d of [0, 1]) { const w = side(sn, d), k = d ? 1 : 1 + 2 * c.z; for (let i = 0; i < k; i++) { const tt = -w.hw + ((i + 0.5) * 2 * w.hw) / k; pane(c, w, tt - 0.028, tt + 0.028, y + 0.028, y + 0.075, '#5a7480', 0.75); sb(c, w, tt - 0.034, tt + 0.034, 0, 0.007, y + 0.02, 0.007, '#2f6a8a'); } }
  // tower
  const tu = U * 0.5, tv = -V * 0.42, r = 0.1 * s, H = 0.42 * s + 0.06, bands = 5;
  loft(c, ringAt(14, r * 1.25, tu, tv), ringAt(14, r * 1.12, tu, tv), y, y + 0.05 * s, '#b8ac96');
  for (let i = 0; i < bands; i++) { const a = i / bands, b = (i + 1) / bands, rr = (k: number): number => r * (1.06 - 0.4 * k + 0.1 * k * k); loft(c, ringAt(14, rr(a), tu, tv), ringAt(14, rr(b), tu, tv), y + 0.05 * s + H * a, y + 0.05 * s + H * b, i % 2 ? '#c8402f' : '#f6eedc', undefined, i === bands - 1); }
  const yt = y + 0.05 * s + H;
  for (let i = 0; i < 3; i++) for (const d of [0, 1]) pane(c, d ? { cu: tu + r * (0.98 - i * 0.12), cv: tv, nu: 1, nv: 0, hw: r } : { cu: tu, cv: tv + r * (0.98 - i * 0.12), nu: 0, nv: 1, hw: r }, -0.012 * s, 0.012 * s, y + 0.05 * s + H * (0.12 + i * 0.4), y + 0.05 * s + H * (0.12 + i * 0.4) + 0.03 * s, '#4c6070', 0.7, 0.004);
  loft(c, ringAt(14, r * 0.76, tu, tv), ringAt(14, r * 1.02, tu, tv), yt - 0.004, yt + 0.014 * s, '#e8e0cc', '#8a96a0');
  detail(f, () => { for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832; strut(c, [tu + Math.cos(a) * r * 0.97, yt + 0.014 * s, tv + Math.sin(a) * r * 0.97], [tu + Math.cos(a) * r * 0.97, yt + 0.04 * s, tv + Math.sin(a) * r * 0.97], 0.003, '#2f3f4a'); const b = ((i + 1) / 14) * 6.2832; strut(c, [tu + Math.cos(a) * r * 0.97, yt + 0.04 * s, tv + Math.sin(a) * r * 0.97], [tu + Math.cos(b) * r * 0.97, yt + 0.04 * s, tv + Math.sin(b) * r * 0.97], 0.003, '#2f3f4a'); } });
  glassLoft(c, ringAt(10, r * 0.55, tu, tv), ringAt(10, r * 0.55, tu, tv), yt + 0.014 * s, yt + 0.075 * s, '#d8e4c8', 0.85, false);
  lamp(c, tu, tv, yt + 0.028 * s, 0.03 * s, 0.03 * s, 0.03 * s, '#fff0b0', 3);
  f.dome(f.b.s, tu, yt + 0.075 * s, tv, r * 0.66, K(c, '#c8402f'), 12, 4, 0.8); mcyl(c, tu, tv, yt + 0.075 * s + r * 0.5, 0.004 * s, 0.05 * s, '#d9b25a', 0.001, 5);
  // quay, boats, pots, pub tables
  terrace(c, rc(c, -0.62, 0.22, 0.4, 0.6), y, ['#2f6a8a', '#f4e8cc', '#c8402f']);
  const sl: R = [U * 0.62, V * 0.28, U * 0.62 + 0.13 * s, V * 0.96];
  bx(c, sl, G + 0.005, 0.02, '#c2b292'); boat(c, (sl[0] + sl[2]) / 2, V * 0.62, G + 0.026, 0.22 * s, '#2f6a8a');
  detail(f, () => { for (let i = 0; i < 2 + 2 * c.z; i++) f.hcylU(f.b.s, -U * 0.7 + (i >> 1) * 0.055, -U * 0.7 + (i >> 1) * 0.055 + 0.045, V * 0.62 - (i % 2) * 0.04, y + 0.014, 0.0155, K(c, i % 3 ? '#b98850' : '#3f8f80'), 7, true); });
  if (c.z > 1) boat(c, -U * 0.72, V * 0.88, G + 0.004, 0.2 * s, '#e0a83c', true);
}

/** Tavern cabins wrapped round a giant oak, linked by stairs and rope walks above a beer garden. */
function treehouseTavern(lot: Lot): void {
  const c = mk(lot, 457), { f, U, V, s } = c;
  ground(c, '#7f9a4c');
  patch(c, rc(c, -0.95, 0.1, 0.95, 0.95), '#c4a673');
  const bark = '#7a5538', tu = 0, tv = -V * 0.22, H = 0.42 * s;
  // trunk with buttress roots
  loft(c, ringAt(9, 0.13 * s, tu, tv), ringAt(9, 0.075 * s, tu, tv), G, G + 0.09 * s, bark, bark, false); loft(c, ringAt(9, 0.075 * s, tu, tv), ringAt(9, 0.055 * s, tu, tv), G + 0.09 * s, G + H, bark);
  for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.3; strut(c, [tu + Math.cos(a) * 0.06 * s, G + 0.06 * s, tv + Math.sin(a) * 0.06 * s], [tu + Math.cos(a) * 0.17 * s, G + 0.015 * s, tv + Math.sin(a) * 0.17 * s], 0.016 * s, bark); }
  // crown: lobed canopy at several heights
  const lob: [number, number, number, number, string][] = [[0, 0, 0.1, 0.24, '#5f9a3f'], [-0.5, -0.12, 0.02, 0.17, '#4f8a38'], [0.52, -0.16, 0.03, 0.17, '#6fa845'], [0.1, -0.44, -0.01, 0.17, '#4f8a38'], [-0.2, 0.32, 0.05, 0.14, '#79b04a'], [0.32, 0.26, 0.07, 0.13, '#5f9a3f'], [0.02, -0.06, 0.2, 0.17, '#83b850']];
  for (const [a, b, d, r, h] of lob) f.ellipsoid(f.b.s, tu + a * U * 0.86, G + H + d * s, tv + b * V, Math.min(r * s, U * 0.98 - Math.abs(tu + a * U * 0.86)), r * s * 0.66, Math.min(r * s, V * 0.98 - Math.abs(tv + b * V)), K(c, h), 9, 6);
  for (const [a, b] of [[-0.5, -0.12], [0.52, -0.16], [0.32, 0.26]]) strut(c, [tu, G + H * 0.72, tv], [tu + a * U * 0.7, G + H, tv + b * V * 0.8], 0.02 * s, bark);
  // cabins on stilts
  const cab = (r: R, y: number, wall: string, rf: string, ridgeU: boolean): void => {
    bx(c, grow(r, 0.034), y - 0.014, 0.014, '#8a5a36', '#c08a50'); posts(c, grow(r, 0.02), G, y - G - 0.014, bark, 0.2 * s, 0.015);
    for (const d of [0, 1]) { const w = side(grow(r, 0.034), d); rail(c, w, -w.hw, w.hw, 0, y, 0.032, '#6b4630'); }
    const t = block(c, r, y, 1, { w: wall, t: '#e8d0a0', g: '#54645a', gh: 0.115, noCor: true, noPl: true, bay: 0.12 });
    roof(c, r, t, Math.min(r[2] - r[0], r[3] - r[1]) * 0.5, rf, { ridgeU, wall, trim: '#6b4630', overhang: 0.034 });
  };
  const y1 = G + 0.12 * s, y2 = G + 0.19 * s;
  const A: R = rc(c, -0.86, -0.4, -0.38, 0.18), B: R = rc(c, 0.36, -0.62, 0.86, -0.02), D: R = rc(c, -0.18, 0.06, 0.225, 0.42);
  cab(A, y1, '#c98a4c', '#b0553a', false); cab(B, y2, '#a8693c', '#4f7a68', false); cab(D, y1 - 0.03 * s, '#d9a45c', '#b0553a', true);
  // plank walks between them
  const walk = (a: V3, b: V3): void => { const n = 8; for (let i = 0; i < n; i++) { const p = i / n, q = (i + 0.8) / n, sag = (t: number): number => -Math.sin(t * Math.PI) * 0.014 * s; const P = (t: number, dv: number, dy: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + sag(t) + dy, a[2] + (b[2] - a[2]) * t + dv]; const w = 0.022 * s; f.quad(f.b.s, P(p, w, 0), P(q, w, 0), P(q, -w, 0), P(p, -w, 0), K(c, '#c08a50')); f.quad(f.b.s, P(p, -w, -0.004), P(q, -w, -0.004), P(q, w, -0.004), P(p, w, -0.004), K(c, '#8a5a36')); } for (const d of [-1, 1]) detail(f, () => { for (let i = 0; i < 4; i++) { const p = i / 4, q = (i + 1) / 4, sg = (t: number): number => 0.034 * s - Math.sin(t * Math.PI) * 0.018 * s; strut(c, [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p + sg(p), a[2] + (b[2] - a[2]) * p + d * 0.022 * s], [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + sg(q), a[2] + (b[2] - a[2]) * q + d * 0.022 * s], 0.003, '#d8c49a'); } }); };
  walk([A[2] + 0.034, y1 - 0.004, V * 0.13], [D[0] - 0.034, y1 - 0.034 * s, V * 0.13]); walk([D[2] + 0.034, y1 - 0.034 * s, V * 0.1 - 0.03], [B[0] - 0.034, y2 - 0.004, V * 0.1 - 0.03]);
  // stairs up to the middle cabin
  const st = 7, yD = y1 - 0.03 * s; for (let i = 0; i < st; i++) bx(c, [-0.045 * s, D[3] + 0.036 + i * 0.024 * s, 0.045 * s, D[3] + 0.036 + (i + 1) * 0.024 * s], G + 0.0025, (yD - G - 0.0025) * (1 - (i + 0.5) / st), '#a8743f', '#c99a5c');
  if (c.on) detail(f, () => { for (let i = 0; i < 6 * c.z; i++) { const a = i * 2.4, r = (0.1 + 0.12 * hash01(i, c.seed, 5118)) * s; lamp(c, tu + Math.cos(a) * r, Math.min(tv + Math.sin(a) * r, V * 0.9), G + H - 0.13 * s - 0.03 * (i % 3), 0.012, 0.014, 0.012); } });
  longTables(c, rc(c, -0.92, 0.55, -0.24, 0.93), G + 0.0025); longTables(c, rc(c, 0.26, 0.42, 0.92, 0.93), G + 0.0025, '#c08a50', '#d9503c');
  bulbs(c, [-U * 0.9, G + 0.14, V * 0.93], [U * 0.9, G + 0.14, V * 0.93], 9 + 4 * c.z);
  for (const d of [-0.9, 0, 0.9]) bx(c, [d * U - 0.005, V * 0.93 - 0.005, d * U + 0.005, V * 0.93 + 0.005], G, 0.14, '#6b4630');
  for (const [a, b] of [[-0.88, -0.86], [0.9, -0.9]]) tree(c, a * U, b * V, 0.6 * s);
}

/** Stone packhorse bridge carrying a crooked tavern across a millstream. */
function bridgeHouseTavern(lot: Lot): void {
  const c = mk(lot, 461), { f, U, V, s } = c;
  ground(c, '#84a04e');
  // stream runs front to back through the middle
  const sw = U * 0.44;
  bx(c, [-sw - 0.03, -V, -sw, V], G, 0.016, '#a89c84'); bx(c, [sw, -V, sw + 0.03, V], G, 0.016, '#a89c84');
  f.flat(f.b.g, -sw, -V, sw, V, G + 0.006, K(c, '#4a9aa8'));
  detail(f, () => { for (let i = 0; i < 8 * c.z; i++) { const u = -sw + 0.02 + hash01(c.seed, i, 5119) * (sw * 2 - 0.06), v = V * (0.42 + 0.5 * hash01(c.seed, i, 5120)); f.flat(f.b.s, u, v, u + 0.007, v + 0.05, G + 0.0078 + (i % 7) * 0.0002, K(c, '#bfe4e6')); } });
  for (let i = 0; i < 5 * c.z; i++) f.ellipsoid(f.b.s, (i % 2 ? 1 : -1) * (sw - 0.02 - 0.02 * (i % 3)), G + 0.012 * s, -V * 0.9 + (i * V * 1.8) / (5 * c.z), 0.02 * s, 0.01 * s, 0.016 * s, K(c, '#b0a690'), 6, 3);
  // twin-arched stone bridge
  const v0 = -V * 0.56, v1 = V * 0.2, by = G + 0.13 * s, st = '#c0b294', N = 10, ue = U * 0.7;
  for (const [v, o] of [[v1, 1], [v0, -1]]) {
    const arcY = (u: number): number => { const k = Math.abs(Math.abs(u) - sw / 2) / (sw * 0.44); return k >= 1 ? G : G + 0.105 * s * Math.sqrt(1 - k * k); };
    const M = N * 4;
    for (let i = 0; i < M; i++) { const a = -ue + (2 * ue * i) / M, b = -ue + (2 * ue * (i + 1)) / M, p: V3 = [a, arcY(a), v], q: V3 = [b, arcY(b), v], r: V3 = [b, by, v], t: V3 = [a, by, v]; if (o > 0) f.quad(f.b.s, p, q, r, t, K(c, st)); else f.quad(f.b.s, q, p, t, r, K(c, st)); }
  }
  for (const d of [-1, 0, 1]) { const w = d ? 0 : sw * 0.06; if (!d) bx(c, [-w, v0 + 0.004, w, v1 + 0.05 * s], G, 0.075 * s, '#ada088', '#c8bca0'); }
  f.flat(f.b.s, -ue, v0, ue, v1, by, K(c, '#c8bca0'));
  for (const d of [-1, 1]) f.face(f.b.s, d * ue, (v0 + v1) / 2, d, 0, -(v1 - v0) / 2, (v1 - v0) / 2, G, by, K(c, st));
  // tavern on the bridge: jettied, crooked chimneys, three roofs
  const n = fl(c, 1), y = by + 0.001, bH: R = [-ue + 0.02, v0 + 0.03, ue - 0.02, v1 - 0.085 * s];
  const t = block(c, bH, y, n, { w: '#f0dcae', t: '#6b4630', g: '#506068', gh: 0.13, noCor: true, plinth: '#8a7f6c', open: [0] });
  const wf = side(bH, 0);
  shop(c, wf, -wf.hw + 0.03, wf.hw - 0.03, y, 0.128, { fas: '#7a3f2c', gl: '#5a6a70', dr: '#2f5f58', ink: '#ffe0a0' });
  const jt: R = [bH[0] - 0.012, bH[1] - 0.012, bH[2] + 0.012, bH[3] + 0.026], ju = block(c, jt, t, 1, { w: '#e8c07c', t: '#6b4630', g: '#506068', gh: 0.1, noCor: true, plinth: '#6b4630', wh: 0.05 });
  detail(f, () => { for (const d of [0, 1]) { const w = side(jt, d), k = Math.round((2 * w.hw) / 0.075); for (let i = 0; i <= k; i++) sb(c, w, -w.hw + (i * (2 * w.hw - 0.008)) / k, -w.hw + 0.008 + (i * (2 * w.hw - 0.008)) / k, 0, 0.0045, t + 0.026, 0.07, '#6b4630'); } });
  roof(c, jt, ju, (jt[3] - jt[1]) * 0.42, '#8a5a44', { ridgeU: true, wall: '#e8c07c', trim: '#5a3a28' });
  const dw = 0.15 * s;
  for (const d of [-0.5, 0.5]) { const g: R = [d * ue - dw / 2, (jt[1] + jt[3]) / 2, d * ue + dw / 2, jt[3] + 0.012]; bx(c, g, ju - 0.004, 0.06 * s, '#f0dcae'); roof(c, g, ju - 0.004 + 0.06 * s, 0.075 * s, '#a86a4c', { ridgeU: false, wall: '#f0dcae', trim: '#5a3a28', overhang: 0.016 }); pane(c, side(g, 0), -0.03 * s, 0.03 * s, ju + 0.012 * s, ju + 0.048 * s, '#506068', 0.7); }
  chim(c, -ue + 0.09, (jt[1] + jt[3]) / 2 - 0.02, ju + 0.05, 0.2 * s, '#b0a690', 0.06); chim(c, ue - 0.12, (jt[1] + jt[3]) / 2 - 0.02, ju + 0.05, 0.17 * s, '#b0a690', 0.05, false);
  // parapet walk in front and ramps at both ends
  bx(c, [-ue, v1 - 0.014, ue, v1], by, 0.03, st, '#d8ccb0');
  for (const d of [-1, 1]) {
    const k = 6; for (let i = 0; i < k; i++) { const a = ue + ((U * 0.97 - ue) * i) / k, b = ue + ((U * 0.97 - ue) * (i + 1)) / k; bx(c, d > 0 ? [a, v0, b, v1] : [-b, v0, -a, v1], G, (by - G) * (1 - (i + 1) / (k + 1)), st, '#d0c4a4'); }
    patch(c, d > 0 ? [sw + 0.05, V * 0.28, U * 0.96, V * 0.95] : [-U * 0.96, V * 0.28, -sw - 0.05, V * 0.95], '#c4aa78');
  }
  terrace(c, [-U * 0.94, V * 0.34, -sw - 0.05, V * 0.94], G + 0.0025, ['#b8482f', '#f4e8cc']); terrace(c, [sw + 0.05, V * 0.34, U * 0.94, V * 0.94], G + 0.0025, ['#2f5f58', '#f4e8cc']);
  for (const [a, b] of [[-0.86, -0.82], [0.84, -0.84], [-0.62, -0.88]]) tree(c, a * U, b * V, 0.7 * s);
  if (!c.boarded) boat(c, sw * 0.42, V * 0.66, G + 0.0085, 0.18 * s, '#b8482f');
}

/** Contemporary gastropub: black-stained twin gables with full-height glass ends, brick spine chimney and kitchen garden. */
function glassGableGastropub(lot: Lot): void {
  const c = mk(lot, 463), { f, U, V, s } = c;
  ground(c, '#a8a08c');
  patch(c, rc(c, -0.96, 0.4, 0.96, 0.96), '#c6b48e');
  const h1: R = rc(c, -0.92, -0.92, -0.18, 0.34), h2: R = rc(c, 0.1, -0.7, 0.92, 0.12), wh = 0.13 + 0.05 * c.z;
  const house = (r: R, wall: string, rf: string, rise: number): void => {
    const y = G, t = y + wh, um = (r[0] + r[2]) / 2;
    bx(c, r, y, wh, wall);
    roof(c, r, t, rise, rf, { ridgeU: false, wall, trim: '#e8c890', overhang: 0.03, thickness: 0.026 });
    const w = side(r, 0), hw = w.hw - 0.018, gl = glassCol(c, '#6f98a4'), e = c.on ? 0.72 : 0, o = 0.006;
    // full gable of glass with timber mullions
    f.quad(f.b.g, at(w, -hw, o, y + 0.01), at(w, hw, o, y + 0.01), at(w, hw, o, t), at(w, -hw, o, t), gl, e);
    f.tri(f.b.g, at(w, -hw, o, t), at(w, hw, o, t), at(w, 0, o, t + rise * (hw / w.hw) - 0.004), gl, e);
    const k = 4 + 2 * (c.z - 1);
    for (let i = 0; i <= k; i++) { const tt = -hw + (2 * hw * i) / k, top = t + (rise - 0.012) * (1 - Math.abs(tt) / w.hw); strut(c, at(w, tt, o + 0.004, y), at(w, tt, o + 0.004, top), 0.0055, '#d9a45c'); }
    sb(c, w, -hw, hw, o, o + 0.008, y + 0.105, 0.012, '#d9a45c'); sb(c, w, -hw, hw, o, o + 0.0085, t - 0.009, 0.012, '#d9a45c');
    const w1 = side(r, 1), m = 2 + c.z; for (let i = 0; i < m; i++) { const tt = -w1.hw + ((i + 0.5) * 2 * w1.hw) / m; pane(c, w1, tt - 0.04, tt + 0.04, y + 0.02, y + wh - 0.03, '#5f8490', i % 2 ? 0.7 : 0.5, 0.004); }
    detail(f, () => { const q = Math.round((2 * w1.hw) / 0.035); for (let i = 0; i < q; i++) sb(c, w1, -w1.hw + ((i + 0.4) * 2 * w1.hw) / q, -w1.hw + ((i + 0.4) * 2 * w1.hw) / q + 0.004, -0.003, 0.0065, y, wh - 0.006, shade2(wall)); });
    for (let i = 0; i < 1 + c.z; i++) { const v = r[1] + ((i + 0.6) * (r[3] - r[1])) / (1.2 + c.z), L = 0.5 * (r[2] - um), a = um + L * 0.55, b = um + L * 1.25, Y = (u: number): number => t + 0.026 + rise * (1 - (u - um) / (r[2] - um)) + 0.007; f.quad(f.b.g, [b, Y(b), v + 0.035 * s], [b, Y(b), v - 0.035 * s], [a, Y(a), v - 0.035 * s], [a, Y(a), v + 0.035 * s], glassCol(c, '#7fa8b4'), c.on ? 0.55 : 0); }
  };
  const shade2 = (h: string): string => (h === '#4f5f62' ? '#6a7c80' : '#d89a5c');
  house(h1, '#4f5f62', '#59686c', (h1[2] - h1[0]) * 0.55); house(h2, '#b8743f', '#8f4a34', (h2[2] - h2[0]) * 0.42);
  // brick spine with tall chimney
  const sp: R = rc(c, -0.18, -0.6, 0.1, 0.02); const ts = bx(c, sp, G, wh * 0.86, '#b8583c'); flatRoof(c, sp, ts, '#c87050', '#8f9a84', 0.02, false);
  chim(c, -U * 0.04, -V * 0.3, ts, 0.3 * s, '#b8583c', 0.085 * (0.7 + 0.3 * s));
  const ws = side(sp, 0); door(c, ws, 0, G, Math.min(0.05, ws.hw * 0.6), 0.11, '#2f6a58', '#e8c890'); sb(c, ws, -ws.hw + 0.006, ws.hw - 0.006, 0, 0.07, G + 0.125, 0.008, '#d9a45c');
  // garden: raised beds, oven, tables, hanging lights
  for (let i = 0; i < 2 + 2 * c.z; i++) { const u = U * 0.14 + i * ((U * 0.78) / (2 + 2 * c.z)); planter(c, [u, V * 0.2, u + (U * 0.6) / (2 + 2 * c.z), V * 0.34], G, '#a9744f', i % 2 ? '#8fb84a' : '#4f8a3c'); }
  const ou = U * 0.84, ov = V * 0.56; bx(c, [ou - 0.05 * s, ov - 0.045 * s, ou + 0.05 * s, ov + 0.045 * s], G + 0.0025, 0.04 * s, '#b8583c'); f.dome(f.b.s, ou, G + 0.0025 + 0.04 * s, ov, 0.044 * s, K(c, '#f0e2c4'), 10, 4, 0.9); mcyl(c, ou, ov - 0.02 * s, G + 0.07 * s, 0.008 * s, 0.06 * s, '#4a5258', 0.008 * s, 6);
  longTables(c, rc(c, -0.9, 0.48, -0.1, 0.92), G + 0.0025, '#c99a5c'); terrace(c, rc(c, 0, 0.46, 0.66, 0.92), G + 0.0025, ['#e8a83c', '#f4e8cc']);
  bulbs(c, [-U * 0.9, G + 0.13, V * 0.46], [U * 0.66, G + 0.13, V * 0.46], 8 + 3 * c.z);
}

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  brassRailHotelBar: 'lamp planter sign bench',
  conservatoryGinBar: 'pots cafe planter sign',
  boathouseCocktailBar: 'barrel parasol bench sign',
  observatoryLounge: 'telescope bench planter lamp',
  airshipMooringLounge: 'crates cafe lamp sign',
  lidoPoolsideBar: 'parasol bench planter sign',
  siloCocktailBar: 'barrel cafe planter sign',
  sleeperCarBar: 'cafe lamp barrel sign',
  cantileverSunsetBar: 'parasol planter bench',
  railwayArchTap: 'barrel picnic sign crates',
  hopKilnTaproom: 'barrel cart picnic sign',
  tankRoomTaproom: 'barrel pallets picnic bike',
  skepGardenMeadery: 'flowers barrel picnic birdbath',
  windmillBreweryTap: 'barrel cart picnic sign',
  turfCaskCellar: 'barrel cart bench sign',
  firehouseTaproom: 'picnic barrel bike sign',
  tramDepotTaproom: 'barrel picnic bike lamp',
  hopFarmBrewpub: 'barrel hay picnic cart',
  steamStackNoodles: 'crates bike bench sign',
  trattoriaCourtyard: 'pots urn cafe sign',
  dosaCanteen: 'pots bike bench sign',
  mahoganyChopHouse: 'lamp sign planter bench',
  upturnedHullGrill: 'fish barrel picnic firewood',
  chessCafe: 'cafe parasol bench planter',
  petalBrunchHouse: 'parasol flowers planter bike',
  seedGrainStore: 'cart crates barrel hay',
  cheeseCaveGrocer: 'barrel crates produce cart',
  millWheelGrocer: 'cart crates produce sign',
  giantTeapotMerchant: 'cafe crates planter sign',
  milkBottleDairy: 'cart crates bike sign',
  refillGrocer: 'produce butt bike crates',
  mosaicRippleMarket: 'produce crates bench sign',
  bullringMarket: 'crates produce cart bins',
  butterCrossMarket: 'produce crates cart barrel',
  canalBasinMarket: 'barrel crates produce pallets',
  twinPavilionFlowers: 'flowers pots bench sign',
  honeycombCanopyMarket: 'produce crates cafe bike',
  waysideInn: 'barrel bench picnic sign',
  mountainHutTavern: 'firewood picnic bench barrel',
  lighthouseKeepersTavern: 'fish barrel picnic rocks',
  treehouseTavern: 'picnic barrel swing sign',
  bridgeHouseTavern: 'barrel cafe lamp sign',
  glassGableGastropub: 'picnic planter cafe sign',
};

/* ------------------------------------------------------------------------------------------ */
/* Registry                                                                                     */
/* ------------------------------------------------------------------------------------------ */
export const COM_VENUES2_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  { name: 'brassRailHotelBar', label: 'Brass-Rail Hotel Bar', style: 'Edwardian Corner Hotel', fn: brassRailHotelBar, structures: ['cocktail_bar'], minEra: 2 },
  { name: 'conservatoryGinBar', label: 'Conservatory Gin Bar', style: 'Victorian Domed Glasshouse', fn: conservatoryGinBar, structures: ['cocktail_bar', 'bistro'], minEra: 2 },
  { name: 'boathouseCocktailBar', label: 'Boathouse Cocktail Bar', style: 'Twin-Gable Rowing Boathouse', fn: boathouseBar, structures: ['cocktail_bar', 'tavern'], minEra: 2 },
  { name: 'observatoryLounge', label: 'Observatory Lounge', style: 'Copper-Dome Observatory', fn: observatoryLounge, structures: ['cocktail_bar'], minEra: 3 },
  { name: 'airshipMooringLounge', label: 'Moored Airship Lounge', style: 'Aerodrome Mast and Glass Pavilion', fn: airshipLounge, structures: ['cocktail_bar'], minEra: 4 },
  { name: 'lidoPoolsideBar', label: 'Lido Poolside Bar', style: 'Seaside Moderne Lido', fn: lidoPoolsideBar, structures: ['cocktail_bar'], minEra: 2 },
  { name: 'siloCocktailBar', label: 'Triple-Silo Sky Bar', style: 'Converted Grain Silos', fn: siloCocktailBar, structures: ['cocktail_bar', 'taproom'], minEra: 4 },
  { name: 'sleeperCarBar', label: 'Sleeper-Car Cocktail Bar', style: 'Railway Siding Dining Cars', fn: sleeperCarBar, structures: ['cocktail_bar', 'bistro'], minEra: 3 },
  { name: 'cantileverSunsetBar', label: 'Cantilever Sunset Bar', style: 'Stacked Glass and Travertine', fn: cantileverSunsetBar, structures: ['cocktail_bar'], minEra: 4 },
  { name: 'railwayArchTap', label: 'Railway-Arch Brewery Tap', style: 'Brick Viaduct Arches', fn: railwayArchTap, structures: ['taproom'], minEra: 2 },
  { name: 'hopKilnTaproom', label: 'Hop-Kiln Taproom', style: 'Kentish Oast House', fn: hopKilnTaproom, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'tankRoomTaproom', label: 'Glass Tank-Room Taproom', style: 'Showcase Brewhall', fn: tankRoomTaproom, structures: ['taproom'], minEra: 4 },
  { name: 'skepGardenMeadery', label: 'Skep-Garden Meadery', style: 'Hexagonal Timber Honey Halls', fn: skepGardenMeadery, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'windmillBreweryTap', label: 'Windmill Brewery Tap', style: 'Tower Mill with Brick Wings', fn: windmillTap, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'turfCaskCellar', label: 'Turf-Mound Cask Cellar', style: 'Earth-Sheltered Stone Cellar', fn: turfCaskCellar, structures: ['taproom'], minEra: 2 },
  { name: 'firehouseTaproom', label: 'Engine House Taproom', style: 'Converted Brick Fire Station', fn: firehouseTaproom, structures: ['taproom'], minEra: 3 },
  { name: 'tramDepotTaproom', label: 'Tram-Depot Taproom', style: 'Saw-Tooth Tram Shed', fn: tramDepotTaproom, structures: ['taproom'], minEra: 3 },
  { name: 'hopFarmBrewpub', label: 'Rooftop Hop-Farm Brewpub', style: 'Timber-Fin Urban Farm', fn: hopFarmBrewpub, structures: ['taproom', 'bistro'], minEra: 5 },
  { name: 'steamStackNoodles', label: 'Steam-Stack Noodle Canteen', style: 'Corner Canteen with Giant Bowl', fn: steamStackNoodles, structures: ['bistro'], minEra: 3 },
  { name: 'trattoriaCourtyard', label: 'Trattoria Courtyard', style: 'Italian Loggia and Vine Pergola', fn: trattoriaCourtyard, structures: ['bistro', 'tavern'], minEra: 1 },
  { name: 'dosaCanteen', label: 'Tiled-Veranda Dosa Canteen', style: 'South Indian Pillared Veranda House', fn: dosaCanteen, structures: ['bistro'], minEra: 1 },
  { name: 'mahoganyChopHouse', label: 'Mahogany Chop House', style: 'Victorian Bow-Window Grill', fn: mahoganyChopHouse, structures: ['bistro', 'tavern'], minEra: 2 },
  { name: 'upturnedHullGrill', label: 'Upturned-Hull Seafood Grill', style: 'Boat-Hull Roof Pavilion', fn: upturnedHullGrill, structures: ['bistro'], minEra: 3 },
  { name: 'chessCafe', label: 'Rook-Tower Chess Café', style: 'Chequerboard Square Coffeehouse', fn: chessCafe, structures: ['bistro'], minEra: 2 },
  { name: 'petalBrunchHouse', label: 'Petal-Canopy Brunch House', style: 'Thin-Shell Flower Pavilion', fn: petalBrunchHouse, structures: ['bistro'], minEra: 5 },
  { name: 'seedGrainStore', label: 'Seed-and-Grain Store', style: 'False-Front Store with Grain Elevator', fn: seedGrainStore, structures: ['grocer', 'market'], minEra: 1 },
  { name: 'cheeseCaveGrocer', label: 'Cheese-Cave Grocer', style: 'Limestone Bluff Cheese Cellar', fn: cheeseCaveGrocer, structures: ['grocer'], minEra: 1 },
  { name: 'millWheelGrocer', label: 'Mill-Wheel Flour Grocer', style: 'Stone Watermill', fn: millWheelGrocer, structures: ['grocer', 'market'], minEra: 1 },
  { name: 'giantTeapotMerchant', label: 'Giant-Teapot Tea Merchant', style: 'Victorian Corner Tea Dealer', fn: giantTeapotMerchant, structures: ['grocer', 'bistro'], minEra: 2 },
  { name: 'milkBottleDairy', label: 'Milk-Bottle Dairy Shop', style: 'Streamline White-Tile Dairy', fn: milkBottleDairy, structures: ['grocer'], minEra: 3 },
  { name: 'refillGrocer', label: 'Wave-Roof Refill Grocer', style: 'Glulam Zero-Waste Store', fn: refillGrocer, structures: ['grocer'], minEra: 5 },
  { name: 'mosaicRippleMarket', label: 'Mosaic Ripple-Roof Food Hall', style: 'Undulating Tile-Mosaic Canopy', fn: mosaicRippleMarket, structures: ['market'], minEra: 4 },
  { name: 'bullringMarket', label: 'Old Bullring Arcade Market', style: 'Spanish Brick and Lime Arena', fn: bullringMarket, structures: ['market'], minEra: 1 },
  { name: 'butterCrossMarket', label: 'Butter-Cross Market', style: 'English Octagonal Stone Arcade', fn: butterCrossMarket, structures: ['market', 'grocer'], minEra: 1 },
  { name: 'canalBasinMarket', label: 'Canal-Boat Basin Market', style: 'Brick Wharf and Narrowboats', fn: canalBasinMarket, structures: ['market'], minEra: 1 },
  { name: 'twinPavilionFlowers', label: 'Twin-Pavilion Flower Market', style: 'Cast-Iron and Glass Halls', fn: twinPavilionFlowers, structures: ['market'], minEra: 2 },
  { name: 'honeycombCanopyMarket', label: 'Honeycomb-Canopy Market', style: 'Hexagonal Timber and Solar Canopies', fn: honeycombCanopyMarket, structures: ['market', 'grocer'], minEra: 5 },
  { name: 'waysideInn', label: 'Thatched Wayside Inn', style: 'Whitewashed Inn with Stable Yard', fn: waysideInn, structures: ['tavern'], minEra: 1 },
  { name: 'mountainHutTavern', label: 'Mountain-Hut Tavern', style: 'Alpine Stone and Log Refuge', fn: mountainHutTavern, structures: ['tavern', 'bistro'], minEra: 1 },
  { name: 'lighthouseKeepersTavern', label: "Lighthouse-Keeper's Tavern", style: 'Banded Lighthouse on a Sea Rock', fn: lighthouseKeepersTavern, structures: ['tavern'], minEra: 1 },
  { name: 'treehouseTavern', label: 'Great-Oak Treehouse Tavern', style: 'Stilted Cabins in an Oak Crown', fn: treehouseTavern, structures: ['tavern'], minEra: 1 },
  { name: 'bridgeHouseTavern', label: 'Bridge-House Tavern', style: 'Timber House on a Stone Bridge', fn: bridgeHouseTavern, structures: ['tavern'], minEra: 1 },
  { name: 'glassGableGastropub', label: 'Glass-Gable Gastropub', style: 'Contemporary Twin Barns', fn: glassGableGastropub, structures: ['tavern', 'bistro'], minEra: 4 },
], YARDS);
