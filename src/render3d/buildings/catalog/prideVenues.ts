/**
 * The Gay Bar (eight looks) and the Naturist Campground. `buildGayBar` and `buildNaturistCamp` are the base designs of
 * the two structure types; PRIDE_VENUES_CATALOG holds the other seven gay bar looks. Random salt band: 5480-5539.
 *
 * The bars are ordinary, well-kept neighbourhood venues. The rainbow is an accent and sits somewhere different on each
 * one: six stripes, red on top, then orange, yellow, green, blue, violet. The camp shows no people at all: hedges, tents,
 * cabins, a sauna and towels on a line say what it is.
 *
 * The small parts in the first section (walls, shopfront, signs, festoons, awnings) are also used by nightVenues2.ts.
 * Light rules: `c.on` gates every glow, so dark, boarded and burnt lots emit nothing; windows stay in 0.23-0.88, neon in
 * 0.9-2.0, steady lamps at 2.5+.
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  FLOOR_H,
  awning,
  cornerTurret,
  detail,
  hvac,
  lampPost,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  smokePuffs,
  steppedGable,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import { doorTrim, wallKit, winTrim } from './civicTrim.ts';
import { WARM_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import type { CivicStyleEntry } from '../civicStyleCatalog.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared parts                                                                                */
/* ------------------------------------------------------------------------------------------ */
type F = Lot['f'];
type Bat = F['b']['s'];
/** A rectangle in local lot space: u0, v0, u1, v1 (the street is +v). */
export type Rect = [number, number, number, number];

export const Y0 = 0.008;
export const STEEL = rgb('#69727c');
export const DARK = rgb('#4a515b');
export const WARM = rgb('#ffdc96');
const LEAF = rgb('#4f8f3e');
const TRUNK = rgb('#6d4e34');

export interface C {
  lot: Lot;
  f: F;
  s: Bat;
  g: Bat;
  m: Bat;
  hu: number;
  hv: number;
  /** 1, 2 or 3 for a 1x1, 2x2 or 3x3 lot. */
  sz: number;
  lit: number;
  on: boolean;
  boarded: boolean;
  seed: number;
  /** Volumes drawn so far: nudges plinths and cornices so two wings that touch never share a plane. */
  n: number;
}

/** Resolves the lot once and lays the paved base. Authored colours are kept (the city grade would mute the flags). */
export function mk(lot: Lot, prime: number, groundHex: string): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  lot.f.plain = true;
  const c: C = {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    sz: Math.max(1, Math.min(3, Math.round(Math.min(lot.hu, lot.hv) * 2))),
    lit,
    on: lit > 0,
    boarded,
    seed: lot.tx * prime + lot.ty * 37,
    n: 0,
  };
  pad(lot.f, -lot.hu + 0.02, -lot.hv + 0.02, lot.hu - 0.02, lot.hv - 0.02, K(c, groundHex), 0, Y0);
  return c;
}

/** Weathered colour from a hex string. */
export function K(c: C, hex: string): RGB {
  return weatherCol(c.lot, rgb(hex));
}

/** Rectangle from fractions of the half extents. */
export function fr(c: C, a: number, b: number, d: number, e: number): Rect {
  return [a * c.hu, b * c.hv, d * c.hu, e * c.hv];
}

/** Flat patch of paving or lawn; give overlapping patches different `dy` (>= 0.002 apart). */
export function patch(c: C, r: Rect, hex: string, dy = 0.003): void {
  c.f.flat(c.s, r[0], r[1], r[2], r[3], Y0 + dy, K(c, hex));
}

/** Glazing: dark tinted glass by day, warm at night. */
export function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, base: RGB, e = 0.6, off = 0.004): void {
  c.f.face(c.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(base, WARM_LIT, c.on, 0.15), c.on ? e : 0, off);
  // a sill, a lintel and a glazing bar on anything window sized (shopfronts and glass walls carry their own frames)
  if (t1 - t0 >= 0.028 && t1 - t0 <= 0.1 && y1 - y0 >= 0.04 && y1 - y0 <= 0.13) {
    winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off, K(c, '#d8cfbc'), { ext: 0.004 });
  }
}

/** Steady lamp or lantern box; a dull solid when the power is off. */
export function lamp(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB = WARM, e = 2.6): void {
  if (c.on) c.f.box(c.f.b.e, u, y, v, su, sy, sv, col, { e });
  else c.f.box(c.s, u, y, v, su, sy, sv, shade(col, 0.6));
}

/** Neon tube as a solid bar. */
export function tube(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, e = 1.2): void {
  if (c.on) c.f.rbox(c.f.b.e, u0, v0, u1, v1, y, h, col, { e });
  else c.f.rbox(c.s, u0, v0, u1, v1, y, h, shade(col, 0.62));
}

/** Neon outline round a rectangle, just outside its walls. */
export function tubeRing(c: C, r: Rect, y: number, col: RGB, out = 0.014, h = 0.01): void {
  const [u0, v0, u1, v1] = [r[0] - out, r[1] - out, r[2] + out, r[3] + out];
  const t = 0.01;
  tube(c, u0, v1 - t, u1, v1, y, h, col);
  tube(c, u0, v0, u1, v0 + t, y, h, col);
  tube(c, u0, v0 + t, u0 + t, v1 - t, y, h, col);
  tube(c, u1 - t, v0 + t, u1, v1 - t, y, h, col);
}

/** Disc facing +v. */
export function disc(c: C, bat: Bat, u: number, y: number, v: number, r: number, col: RGB, seg = 12, e = 0): void {
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
    c.f.tri(bat, [u, y, v], [u + Math.cos(a) * r, y + Math.sin(a) * r, v], [u + Math.cos(b) * r, y + Math.sin(b) * r, v], col, e);
  }
}

/** Round-headed opening on the plane v, facing +v. */
export function arch(c: C, bat: Bat, u: number, y: number, v: number, hw: number, rectH: number, col: RGB, e = 0, seg = 8): void {
  c.f.quad(bat, [u - hw, y, v], [u + hw, y, v], [u + hw, y + rectH, v], [u - hw, y + rectH, v], col, e);
  const cy = y + rectH;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI, b = ((i + 1) / seg) * Math.PI;
    c.f.tri(bat, [u, cy, v], [u + Math.cos(a) * hw, cy + Math.sin(a) * hw, v], [u + Math.cos(b) * hw, cy + Math.sin(b) * hw, v], col, e);
  }
}

/** Arched window: a trim surround with glazing 2 mm in front. */
export function archWin(c: C, u: number, y: number, v: number, hw: number, rectH: number, trim: RGB, glass: RGB, e = 0.62): void {
  arch(c, c.s, u, y - 0.008, v + 0.003, hw + 0.01, rectH + 0.008, trim);
  arch(c, c.g, u, y, v + 0.0055, hw, rectH, dayGlassTint(glass, WARM_LIT, c.on, 0.15), c.on ? e : 0);
}

export interface WallO {
  wall: RGB;
  trim: RGB;
  win?: RGB;
  top?: RGB;
  /** Ground floor height. */
  gh?: number;
  fh?: number;
  /** The front ground floor is drawn by `shopfront`, so skip its windows. */
  shop?: boolean;
  cornice?: boolean;
  plinth?: RGB | null;
  bay?: number;
  wFrac?: number;
  winH?: number;
  /** Sides without windows (0 front, 1 right, 2 back, 3 left). */
  blind?: number[];
}

/** Walls with plinth, window rows and a thin cornice. Returns the top y. */
export function walls(c: C, r: Rect, y: number, floors: number, o: WallO): number {
  const { f, s } = c;
  const [u0, v0, u1, v1] = r;
  const fh = o.fh ?? FLOOR_H, gh = o.gh ?? 0.13;
  const H = gh + (floors - 1) * fh;
  const j = c.n++ % 5, po = 0.006 + j * 0.0016, co = 0.012 + j * 0.0016;
  f.rbox(s, u0, v0, u1, v1, y, H, o.wall, { top: o.top ?? shade(o.wall, 0.85) });
  if (o.plinth !== null) f.rbox(s, u0 - po, v0 - po, u1 + po, v1 + po, y, 0.026 + j * 0.0022, o.plinth ?? shade(o.trim, 0.75));
  const wh = o.winH ?? 0.06;
  const rows = Array.from({ length: floors - 1 }, (_, i) => y + gh + 0.018 + i * fh);
  for (let d = 0; d < 4; d++) {
    if (o.blind?.includes(d)) continue;
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    if (width < 0.09) continue;
    const wo = {
      bays: Math.max(1, Math.round(width / (o.bay ?? 0.15))),
      wFrac: o.wFrac ?? 0.56,
      winH: wh,
      col: o.win ?? rgb('#4c6074'),
      lit: c.lit,
      sill: o.trim,
      mullion: o.trim,
    };
    if (rows.length) windowRows(f, u0, v0, u1, v1, d, rows, c.seed + d * 7, wo);
    if (!(o.shop && d === 0)) windowRows(f, u0, v0, u1, v1, d, [y + 0.042], c.seed + 31 + d, { ...wo, winH: Math.max(0.03, Math.min(wh, gh - 0.078)) });
  }
  if (o.cornice !== false) f.rbox(s, u0 - co, v0 - co, u1 + co, v1 + co, y + H - 0.027 + j * 0.0014, 0.02, o.trim);
  wallKit(f, u0, v0, u1, v1, y, y + H, { pipe: shade(o.wall, 0.6), trim: o.trim, door: y < 0.05 && !o.blind?.includes(2) ? rgb('#4a3a34') : undefined, hu: c.hu, hv: c.hv });
  return y + H;
}

/** Flat roof edge: a bright parapet round the rectangle. */
export function edge(c: C, r: Rect, y: number, col: RGB, h = 0.03, th = 0.014): void {
  parapet(c.f, r[0], r[1], r[2], r[3], y, h, th, col);
}

/** Row of ink blocks that reads as lettering, on the plane v facing +v. */
export function letters(c: C, u0: number, u1: number, v: number, y0: number, y1: number, ink: RGB, n: number, e = 3.4): void {
  const cell = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell + cell * 0.16;
    const top = y1 - (y1 - y0) * (i % 3 === 1 ? 0.32 : 0.06);
    if (c.on) c.f.face(c.f.b.e, 0, v, 0, 1, a, a + cell * 0.68, y0, top, ink, e, 0);
    else c.f.face(c.s, 0, v, 0, 1, a, a + cell * 0.68, y0, top, shade(ink, 0.7), 0, 0);
  }
}

/** Sign board standing 8-14 mm off a front wall, with lettering. */
export function sign(c: C, u0: number, u1: number, vf: number, y: number, h: number, board: RGB, ink: RGB, n: number): void {
  c.f.rbox(c.s, u0, vf - 0.002, u1, vf + 0.014, y, h, board);
  letters(c, u0 + (u1 - u0) * 0.08, u1 - (u1 - u0) * 0.08, vf + 0.0165, y + h * 0.2, y + h * 0.84, ink, n);
}

/** Free-standing letter board on two legs, lettered on both faces. */
export function roofSign(c: C, u: number, v: number, y: number, w: number, h: number, board: RGB, ink: RGB, n: number, leg = 0.05): void {
  for (const k of [-1, 1]) c.f.box(c.m, u + k * w * 0.36, y, v, 0.012, leg, 0.012, DARK);
  c.f.rbox(c.s, u - w / 2, v - 0.01, u + w / 2, v + 0.01, y + leg, h, board, { top: shade(board, 1.2) });
  letters(c, u - w * 0.44, u + w * 0.44, v + 0.0125, y + leg + h * 0.18, y + leg + h * 0.86, ink, n);
}

/** Projecting blade sign: a board standing out from the front wall, neon blocks on both faces. */
export function blade(c: C, u: number, vf: number, y: number, depth: number, h: number, board: RGB, cols: RGB[], n: number): void {
  c.f.rbox(c.s, u - 0.009, vf + 0.006, u + 0.009, vf + 0.006 + depth, y, h, board, { top: shade(board, 1.2) });
  c.f.box(c.m, u, y + h * 0.8, vf + 0.004, 0.006, 0.006, 0.012, DARK);
  const cell = (h * 0.9) / n;
  for (let i = 0; i < n; i++) {
    const yy = y + h * 0.05 + i * cell + cell * 0.12;
    const col = cols[(n - 1 - i) % cols.length];
    for (const k of [-1, 1]) tube(c, u + k * 0.0115 - 0.003, vf + 0.006 + depth * 0.18, u + k * 0.0115 + 0.003, vf + 0.006 + depth * 0.82, yy, cell * 0.76, col);
  }
}

export interface ShopO {
  frame: RGB;
  fascia: RGB;
  rise: RGB;
  door: RGB;
  glass?: RGB;
  units?: number;
  doorI?: number;
  ink?: RGB;
  letters?: number;
  /** Night glow: steady by default (these venues trade after dark), or a window-band value. */
  e?: number;
}

/** Ground-floor shopfront on the front wall plane: stall riser, glazing, mullions, door and lettered fascia. */
export function shopfront(c: C, u0: number, u1: number, vf: number, y: number, gh: number, o: ShopO): void {
  const { f, s } = c;
  const span = u1 - u0;
  const n = o.units ?? Math.max(3, Math.round(span / 0.14));
  const cell = span / n;
  const doorI = o.doorI ?? Math.floor(n / 2);
  const gy1 = y + gh - 0.038;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell, b = a + cell;
    if (i === doorI) {
      f.face(s, 0, vf, 0, 1, a + 0.01, b - 0.01, y + 0.004, gy1, o.door, 0, 0.0075);
      pane(c, 0, vf, 0, 1, a + 0.022, b - 0.022, y + 0.04, gy1 - 0.01, o.glass ?? rgb('#56707f'), 0.7, 0.0095);
    } else {
      f.face(s, 0, vf, 0, 1, a + 0.004, b - 0.004, y + 0.004, y + 0.038, o.rise, 0, 0.0075);
      pane(c, 0, vf, 0, 1, a + 0.004, b - 0.004, y + 0.038, gy1, o.glass ?? rgb('#56707f'), o.e ?? 2.55, 0.0055);
    }
  }
  for (let i = 0; i <= n; i++) f.rbox(s, u0 + i * cell - 0.004, vf, u0 + i * cell + 0.004, vf + 0.011, y, gy1 - y, o.frame);
  f.rbox(s, u0 - 0.008, vf, u1 + 0.008, vf + 0.014, y + gh - 0.038, 0.036, o.fascia);
  if (o.ink) letters(c, u0 + span * 0.18, u1 - span * 0.18, vf + 0.0165, y + gh - 0.031, y + gh - 0.009, o.ink, o.letters ?? 7);
}

/** Sloped awning in vertical colour bands (one or many colours) on the front wall. Folded away on boarded lots. */
export function bandAwning(c: C, u0: number, u1: number, vf: number, y: number, depth: number, cols: RGB[], reps = 1): void {
  if (c.boarded) return;
  const n = cols.length * reps, w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) awning(c.f, 0, u0 + i * w, u0 + (i + 1) * w, vf + 0.012, y, depth, cols[i % cols.length], 0.026);
}

/** Glass wall with metal mullions. Side 0 front, 1 right, 2 back, 3 left; `a0..a1` run along u (0, 2) or v (1, 3). */
export function glass(c: C, side: number, plane: number, a0: number, a1: number, y0: number, y1: number, n: number, base: RGB = rgb('#6f93a8'), frame: RGB = STEEL, e = 0.6): void {
  const { f } = c;
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const p = a0 + i * step + 0.004, q = a0 + (i + 1) * step - 0.004;
    if (side === 0) pane(c, 0, plane, 0, 1, p, q, y0, y1, base, e);
    else if (side === 2) pane(c, 0, plane, 0, -1, -q, -p, y0, y1, base, e);
    else if (side === 1) pane(c, plane, 0, 1, 0, -q, -p, y0, y1, base, e);
    else pane(c, plane, 0, -1, 0, p, q, y0, y1, base, e);
  }
  const d = side === 0 || side === 1 ? 1 : -1;
  const p0 = Math.min(plane, plane + d * 0.009), p1 = Math.max(plane, plane + d * 0.009);
  for (let i = 0; i <= n; i++) {
    const a = a0 + i * step;
    if (side === 0 || side === 2) f.rbox(c.m, a - 0.004, p0, a + 0.004, p1, y0, y1 - y0, frame);
    else f.rbox(c.m, p0, a - 0.004, p1, a + 0.004, y0, y1 - y0, frame);
  }
}

/** All four sides of a glass box plus a roof slab overhanging by `ov`. Returns the roof top. */
export function glassBox(c: C, r: Rect, y: number, h: number, bay: number, roof: RGB, o: { base?: RGB; frame?: RGB; ov?: number; e?: number } = {}): number {
  const core = shade(rgb('#5d6b78'), 1);
  c.f.rbox(c.s, r[0], r[1], r[2], r[3], y, h, core, { top: core });
  const nu = Math.max(2, Math.round((r[2] - r[0]) / bay)), nv = Math.max(2, Math.round((r[3] - r[1]) / bay));
  glass(c, 0, r[3], r[0], r[2], y + 0.006, y + h - 0.004, nu, o.base, o.frame, o.e);
  glass(c, 1, r[2], r[1], r[3], y + 0.006, y + h - 0.004, nv, o.base, o.frame, o.e);
  glass(c, 2, r[1], r[0], r[2], y + 0.006, y + h - 0.004, nu, o.base, o.frame, o.e);
  glass(c, 3, r[0], r[1], r[3], y + 0.006, y + h - 0.004, nv, o.base, o.frame, o.e);
  const ov = o.ov ?? 0.02;
  c.f.rbox(c.s, r[0] - ov, r[1] - ov, r[2] + ov, r[3] + ov, y + h, 0.014, roof, { top: shade(roof, 1.08) });
  return y + h + 0.014;
}

/** Door with a hood and a lamp each side. */
export function door(c: C, u: number, vf: number, y: number, w: number, h: number, col: RGB, hood: RGB): void {
  const { f, s } = c;
  f.face(s, 0, vf, 0, 1, u - w / 2 - 0.008, u + w / 2 + 0.008, y, y + h + 0.008, hood, 0, 0.0075);
  f.face(s, 0, vf, 0, 1, u - w / 2, u + w / 2, y + 0.002, y + h, col, 0, 0.0095);
  f.rbox(s, u - w / 2 - 0.016, vf - 0.002, u + w / 2 + 0.016, vf + 0.036, y + h + 0.009, 0.009, hood);
  doorTrim(f, u, vf, 0, 1, w / 2, y, y + h, 0.0095, { trim: hood, jambs: false, leaf: col });
  for (const k of [-1, 1]) lamp(c, u + k * (w / 2 + 0.02), y + h * 0.66, vf + 0.013, 0.01, 0.018, 0.012);
}

/** A sagging string of bulbs between two points. */
export function festoon(c: C, a: V3, b: V3, n: number, sag: number, cols: RGB[] = [WARM]): void {
  const m = n % 2 === 0 ? n + 1 : n;
  const at = (i: number): V3 => {
    const t = i / (m - 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t];
  };
  for (let i = 0; i < m; i++) {
    const p = at(i);
    if (i < m - 1) detail(c.f, () => emitStrut(c.f, c.m, p, at(i + 1), 0.0012, DARK));
    lamp(c, p[0], p[1] - 0.009, p[2], 0.009, 0.009, 0.009, cols[i % cols.length], 2.7);
  }
}

export function pole(c: C, u: number, y: number, v: number, h: number, col: RGB = DARK, r = 0.004): void {
  c.f.cyl(c.m, u, y, v, r, h, col, 5);
}

/** Round pavement table with two stools. */
export function table(c: C, u: number, y: number, v: number, top: RGB = rgb('#f1ead9'), stool: RGB = rgb('#7a5236')): void {
  detail(c.f, () => {
    c.f.cyl(c.m, u, y, v, 0.003, 0.024, DARK, 4);
    c.f.cyl(c.s, u, y + 0.024, v, 0.019, 0.004, top, 8);
    for (const k of [-1, 1]) c.f.box(c.s, u + k * 0.03, y, v, 0.014, 0.015, 0.014, stool, { top: shade(stool, 1.25) });
  });
}

/** Parasol over a table. */
export function shadeTable(c: C, u: number, y: number, v: number, col: RGB, r = 0.05): void {
  table(c, u, y, v);
  pole(c, u, y, v, 0.075, rgb('#8a6a48'), 0.003);
  c.f.cyl(c.s, u, y + 0.066, v, r, 0.022, col, 8, 0.004);
}

export function planter(c: C, u: number, y: number, v: number, su = 0.05, sv = 0.026, pot: RGB = rgb('#a9734d'), leaf: RGB = LEAF): void {
  c.f.box(c.s, u, y, v, su, 0.018, sv, pot);
  c.f.box(c.s, u, y + 0.018, v, su * 0.84, 0.016, sv * 0.8, leaf, { top: shade(leaf, 1.22) });
}

export function bush(c: C, u: number, y: number, v: number, r: number, leaf: RGB = LEAF, trunk = 0): void {
  if (trunk > 0) c.f.cyl(c.s, u, y, v, 0.008, trunk, TRUNK, 5);
  c.f.ellipsoid(c.s, u, y + trunk + r * 0.72, v, r, r * 0.82, r, leaf, 7, 4);
}

/** Roof plant: one air handler and a round vent. */
export function plant(c: C, u: number, v: number, y: number, k = 1): void {
  hvac(c.f, u, v, y, 0.075 * k, 0.055 * k, 0.034 * k, rgb('#c3c7c9'));
  detail(c.f, () => {
    c.f.cyl(c.m, u + 0.07 * k, y, v, 0.012 * k, 0.03 * k, STEEL, 6);
    c.f.cyl(c.m, u + 0.07 * k, y + 0.03 * k, v, 0.018 * k, 0.006, STEEL, 6);
  });
}

/** Chimney that also shows from far away, with an optional plume. */
export function stack(c: C, u: number, v: number, y: number, h: number, col: RGB, w = 0.05, smoke = false): void {
  c.f.box(c.s, u, y, v, w, h, w, col, { top: shade(col, 0.7) });
  c.f.box(c.s, u, y + h - 0.02, v, w + 0.012, 0.012, w + 0.012, shade(col, 1.18));
  detail(c.f, () => {
    c.f.cyl(c.s, u, y + h, v, w * 0.26, 0.018, rgb('#a85a42'), 6);
    if (smoke && c.on) smokePuffs(c.f, u, y + h + 0.02, v, w * 0.34, 3, rgb('#cfccc6'), 6, 3);
  });
}

/** Straight flight of steps climbing towards -v, one riser colour per step (lowest step first). */
export function steps(c: C, u0: number, u1: number, vTop: number, run: number, y: number, n: number, rise: number, risers: RGB[], tread: RGB): void {
  for (let i = 0; i < n; i++) {
    const v1 = vTop + run * (n - i);
    c.f.rbox(c.s, u0, vTop, u1, v1, y + i * rise, rise, risers[i % risers.length], { top: tread });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Flags                                                                                       */
/* ------------------------------------------------------------------------------------------ */
/** The six-stripe rainbow, top to bottom. */
const PRIDE = ['#e2312d', '#f28a1e', '#f8d92f', '#2c9b45', '#2757c4', '#7b36a3'].map(rgb);
/** The lesbian flag, top to bottom. */
const SAPPHIC = ['#d4380d', '#f39a4f', '#ffffff', '#d3679f', '#a01a5c'].map(rgb);

/**
 * A flag on a leaning staff. The staff starts at (u, y, v) and leans out by `lean` in +v over its height `h`; the cloth
 * hangs upright from the tip and flies towards `dir` along u, first colour on top. Drawn on both sides.
 */
function flag(c: C, u: number, y: number, v: number, h: number, lean: number, hoist: number, fly: number, dir: 1 | -1, cols: RGB[], chevron = false): void {
  const { f, s } = c;
  emitStrut(f, c.m, [u, y, v], [u, y + h, v + lean], 0.0035, rgb('#e9e4d6'));
  if (c.boarded) return;
  const segs = 4;
  // t: distance down from the staff's top; k: 0..1 along the fly, with a slow ripple across the cloth
  const at = (t: number, k: number, off: number): V3 => {
    const w = chevron ? 0 : Math.sin(k * Math.PI * 1.7) * fly * 0.12; // the chevron lies on flat cloth
    return [u + dir * (0.004 + k * fly), y + h - t - k * fly * 0.06, v + lean + w + off];
  };
  // lit softly in its own colours after dark, so the flag still says whose bar this is
  const bat = c.on ? f.b.e : s, glow = c.on ? 3.2 : 0;
  const both = (a: V3, b: V3, d: V3, e: V3, col: RGB): void => {
    f.quad(bat, a, b, d, e, col, glow);
    f.quad(bat, e, d, b, a, shade(col, 0.92), glow);
  };
  const n = cols.length, sh = hoist / n;
  for (let i = 0; i < n; i++) {
    const col = weatherCol(c.lot, cols[i]);
    for (let k = 0; k < segs; k++) both(at((i + 1) * sh, k / segs, 0), at((i + 1) * sh, (k + 1) / segs, 0), at(i * sh, (k + 1) / segs, 0), at(i * sh, k / segs, 0), col);
  }
  if (!chevron) return;
  // Progress chevron from the hoist: white, pink, light blue, brown, black, each nested over the next
  const chev = ['#1f1d1f', '#7a4a22', '#6fcdf0', '#f6a9c0', '#ffffff'].map(rgb);
  chev.forEach((raw, i) => {
    const reach = 0.52 - i * 0.092, half = (hoist / 2) * (1 - i * 0.18);
    const col = weatherCol(c.lot, raw);
    for (const side of [1, -1]) {
      const off = side * (0.0035 + i * 0.0022);
      const a = at(hoist / 2 - half, 0, off), b = at(hoist / 2 + half, 0, off), tip = at(hoist / 2, reach, off);
      // the glow keeps only a colour's hue, which would turn black white and brown orange: those two stay plain cloth
      const [cb, ce] = i < 2 ? [s, 0] : [bat, glow];
      if (side * dir > 0) f.tri(cb, b, tip, a, col, ce);
      else f.tri(cb, a, tip, b, col, ce);
    }
  });
}

/** Painted crossing: one bar per colour, laid side by side along u and running along v. */
function crossing(c: C, u0: number, v0: number, u1: number, v1: number, cols: RGB[]): void {
  const w = (u1 - u0) / cols.length;
  cols.forEach((col, i) => c.f.flat(c.s, u0 + i * w + w * 0.08, v0, u0 + (i + 1) * w - w * 0.08, v1, Y0 + 0.006, weatherCol(c.lot, col)));
}

/* ------------------------------------------------------------------------------------------ */
/* Gay bar: the base look                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Warm brick corner pub: a slate-capped turret on the corner, wide lit windows, a hanging sign and a rainbow flag over the door. */
export function buildGayBar(lot: Lot): void {
  const c = mk(lot, 101, '#b9ae9c');
  const { f, s } = c;
  const r = fr(c, -0.84, -0.84, 0.66, 0.46);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#b3583c'), cream = K(c, '#f1e4c9'), green = K(c, '#24594b'), slate = K(c, '#66727f');
  const floors = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: brick, trim: cream, gh: 0.14, shop: true, wFrac: 0.6 });
  shopfront(c, u0 + 0.03, u1 - 0.1, v1, Y0, 0.14, { frame: cream, fascia: green, rise: green, door: K(c, '#7a3b2c'), ink: WARM, letters: 8 });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.12, slate, { kind: 'hip', overhang: 0.026, trim: cream, dormers: 2, lit: c.lit, seed: c.seed });
  stack(c, u0 + 0.14, v0 + 0.16, top + 0.02, 0.12, shade(brick, 0.86), 0.05, true);
  cornerTurret(f, u1 - 0.01, v1 - 0.01, Y0, top - Y0 + 0.05, 0.11 + 0.02 * c.sz, shade(brick, 1.06), cream, K(c, '#4f8577'), c.lit, c.seed);
  // the rainbow: a flag on a leaning staff over the door
  flag(c, u0 + (u1 - u0) * 0.3, Y0 + 0.15, v1 + 0.016, 0.15, 0.1, 0.13, 0.2, 1, PRIDE);
  // hanging sign on an iron bracket
  const su = u0 + 0.06;
  f.rbox(c.m, su - 0.003, v1, su + 0.003, v1 + 0.085, Y0 + 0.215, 0.006, DARK);
  f.rbox(s, su - 0.006, v1 + 0.02, su + 0.006, v1 + 0.08, Y0 + 0.15, 0.058, K(c, '#e8c25a'));
  for (const k of [-1, 1]) f.face(s, su, v1 + 0.05, k, 0, -0.022, 0.022, Y0 + 0.158, Y0 + 0.2, green, 0, 0.0085);
  // pavement tables behind planters, lamps
  const tv = (v1 + c.hv) / 2 + 0.035;
  const n = 3 * c.sz;
  for (let i = 0; i < n; i++) table(c, u0 + 0.06 + (i + 0.5) * ((u1 - u0 - 0.16) / n), Y0, tv);
  for (let i = 0; i <= c.sz; i++) planter(c, u0 + 0.05 + i * ((u1 - u0 - 0.2) / c.sz), Y0, c.hv - 0.045, 0.07, 0.026);
  for (const q of [0, 1]) pole(c, u0 + 0.02 + q * (u1 - u0 - 0.14), Y0, c.hv - 0.045, 0.14, DARK, 0.004);
  if (!c.boarded) festoon(c, [u0 + 0.02, Y0 + 0.14, c.hv - 0.045], [u1 - 0.12, Y0 + 0.14, c.hv - 0.045], 9 * c.sz, 0.022);
  lampPost(f, c.hu - 0.08, c.hv - 0.07, Y0, 0.13, c.on);
  bush(c, c.hu - 0.09, Y0, -c.hv * 0.5, 0.065, K(c, '#5c9a48'), 0.06);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(s, c.hu - 0.07, Y0, -0.02 + i * 0.04, 0.015, 0.032, K(c, '#9aa3aa'), 8);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Seven more gay bar looks                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Old bus garage turned dance bar: a barrel-vaulted hall, a great fan window glazed in the six colours, a mirror ball on the ridge. */
function buildVaultDanceBar(lot: Lot): void {
  const c = mk(lot, 103, '#8f8c8e');
  const { f, s } = c;
  const r = fr(c, -0.72, -0.86, 0.72, 0.5);
  const [u0, v0, u1, v1] = r;
  const wall = K(c, '#75568c'), trim = K(c, '#efe6d6'), zinc = K(c, '#b9c0c6');
  const H = 0.13 + 0.03 * c.sz, rise = 0.17 + 0.09 * c.sz;
  f.rbox(s, u0, v0, u1, v1, Y0, H, wall, { top: zinc });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.026, shade(wall, 0.7));
  f.barrelV(s, u0, u1, v0, v1, Y0 + H, rise, zinc, 12, 0, wall);
  // standing seams across the vault
  const hw = (u1 - u0) / 2, ribs = 4 * c.sz;
  for (let k = 0; k <= ribs; k++) {
    const v = v0 + 0.012 + (k / ribs) * (v1 - v0 - 0.024);
    f.barrelV(s, u0 - 0.007, u1 + 0.007, v - 0.007, v + 0.007, Y0 + H, rise + 0.007, k === ribs ? trim : shade(zinc, 0.85), 12, 0, k === ribs ? trim : shade(zinc, 0.85));
  }
  // fan window: six wedges, one per stripe, red at the left
  const cy = Y0 + H + 0.012, fv = v1 + 0.0125;
  for (let i = 0; i < 6; i++) {
    const a = Math.PI - (i / 6) * Math.PI - 0.03, b = Math.PI - ((i + 1) / 6) * Math.PI + 0.03;
    const p = (t: number, k: number): V3 => [Math.cos(t) * hw * k, cy + Math.sin(t) * (rise - 0.012) * k, fv];
    // steady stained-glass light (the window schedule would switch single colours off)
    if (c.on) f.quad(f.b.e, p(b, 0.26), p(b, 0.84), p(a, 0.84), p(a, 0.26), PRIDE[i], 3.35);
    else f.quad(s, p(b, 0.26), p(b, 0.84), p(a, 0.84), p(a, 0.26), shade(weatherCol(lot, PRIDE[i]), 0.6));
  }
  // doors under a deep canopy with bulbs
  glass(c, 0, v1, -hw * 0.5, hw * 0.5, Y0 + 0.006, Y0 + 0.09, 4, undefined, trim, 0.84);
  f.rbox(s, -hw * 0.62, v1, hw * 0.62, v1 + 0.1, Y0 + 0.1, 0.022, trim, { top: shade(wall, 1.2) });
  letters(c, -hw * 0.5, hw * 0.5, v1 + 0.1025, Y0 + 0.104, Y0 + 0.119, rgb('#ff5fae'), 9);
  for (let i = 0; i < 5; i++) lamp(c, -hw * 0.5 + i * hw * 0.25, Y0 + 0.092, v1 + 0.07, 0.012, 0.007, 0.012);
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1, d, [Y0 + 0.05], c.seed + d, { bays: 4 * c.sz, wFrac: 0.5, winH: 0.05, col: rgb('#5a6c86'), lit: c.lit, sill: trim });
  // mirror ball on the ridge
  const by = Y0 + H + rise + 0.006, br = 0.036 + 0.01 * c.sz, bv = v1 - 0.12;
  pole(c, 0, by, bv, 0.03, DARK, 0.007);
  f.ellipsoid(c.m, 0, by + 0.026 + br, bv, br, br, br, K(c, '#dfe6ee'), 10, 6);
  detail(f, () => {
    for (let i = 0; i < 8; i++) lamp(c, Math.cos(i * 0.785) * (br + 0.001), by + 0.02 + br + (i % 2) * 0.018 - 0.009, bv + Math.sin(i * 0.785) * (br + 0.001), 0.008, 0.008, 0.008, rgb('#d8f0ff'));
    for (const k of [-1, 1]) for (let i = 0; i < 3; i++) pole(c, k * hw * 0.5, Y0, v1 + 0.12 + i * 0.035, 0.036, rgb('#d7b14a'), 0.004);
  });
  planter(c, -c.hu * 0.78, Y0, c.hv - 0.06, 0.09, 0.03);
  planter(c, c.hu * 0.78, Y0, c.hv - 0.06, 0.09, 0.03);
}

/** Women's bar: a green-tiled pub front under a tall mansard, flower boxes, and an awning edge in dark orange, white and dark rose. */
function buildTiledWomensBar(lot: Lot): void {
  const c = mk(lot, 107, '#c2b6a4');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.82, 0.3, 0.44);
  const [u0, v0, u1, v1] = r;
  const tile = K(c, '#2f7d74'), brick = K(c, '#d9b48c'), cream = K(c, '#f6ecd8');
  const floors = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: brick, trim: cream, gh: 0.145, shop: true, bay: 0.17 });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.145, { frame: K(c, '#e0b85c'), fascia: tile, rise: tile, door: K(c, '#a8475c'), ink: rgb('#ffe9c0'), letters: 7, doorI: 0 });
  bandAwning(c, u0 + 0.04, u1 - 0.02, v1, Y0 + 0.08, 0.075, SAPPHIC.map((k) => weatherCol(lot, k)), c.sz);
  const mt = mansard(f, u0, v0, u1, v1, top, 0.11, K(c, '#7d6a86'), c.lit, c.seed);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, mt - 0.012, 0.022, cream, { top: K(c, '#a99fae') });
  stack(c, u1 - 0.1, v0 + 0.12, mt, 0.09, brick, 0.05, true);
  // garden room on the right with a pitched glass roof
  const g: Rect = [u1 + 0.012, v0 + 0.1, c.hu * 0.86, v1 - 0.1];
  const gt = glassBox(c, g, Y0, 0.1, 0.09, cream, { frame: cream, ov: 0.008, e: 0.76 });
  f.gable(c.g, (g[0] + g[2]) / 2, gt, (g[1] + g[3]) / 2, g[2] - g[0], g[3] - g[1], 0.07, K(c, '#8fc0c4'), false, 0.004);
  // window boxes in bloom
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = u0 + 0.06 + (i + 0.5) * ((u1 - u0 - 0.12) / (3 * c.sz));
    f.box(s, u, Y0 + 0.147, v1 + 0.018, 0.07, 0.012, 0.022, cream);
    f.box(s, u, Y0 + 0.159, v1 + 0.018, 0.062, 0.012, 0.018, K(c, i % 2 ? '#e2688f' : '#f0924a'));
  }
  // side terrace
  patch(c, [u1 + 0.03, v1 - 0.06, c.hu * 0.9, c.hv - 0.05], '#d9c6a0');
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = u1 + 0.09 + (i % c.sz) * 0.24 + (i >= c.sz ? 0.06 : 0), v = v1 + (i >= c.sz ? 0.16 : 0.03);
    shadeTable(c, Math.min(u, c.hu - 0.09), Y0 + 0.003, Math.min(v, c.hv - 0.09), K(c, i % 2 ? '#f4ecdc' : '#c9557c'));
  }
  flag(c, u1 - 0.05, Y0 + 0.17, v1 + 0.016, 0.13, 0.1, 0.11, 0.17, 1, SAPPHIC);
  bush(c, c.hu - 0.1, Y0, -c.hv + 0.12, 0.07, K(c, '#5b9a4c'), 0.07);
  lampPost(f, u0 + 0.02, c.hv - 0.07, Y0, 0.13, c.on);
}

/** Drag cabaret: a little Art Deco theatre with a stepped cream front, a bulb-lined marquee, red drapes and rainbow risers up to the doors. */
function buildDragCabaret(lot: Lot): void {
  const c = mk(lot, 109, '#a79f98');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.86, 0.8, 0.3);
  const [u0, v0, u1, v1] = r;
  const cream = K(c, '#f0dfc2'), rose = K(c, '#c65a72'), gold = K(c, '#dcb24c'), red = K(c, '#a82a3c');
  const H = 0.26 + 0.05 * c.sz;
  f.rbox(s, u0, v0, u1, v1 - 0.04, Y0, H - 0.06, rose, { top: K(c, '#b9aaa8') });
  edge(c, [u0, v0, u1, v1 - 0.04], Y0 + H - 0.06, cream);
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1 - 0.04, d, [Y0 + 0.07], c.seed + d, { bays: 3 * c.sz, wFrac: 0.4, winH: 0.08, col: rgb('#55627a'), lit: c.lit, sill: cream });
  // stepped screen front: five fins, tallest in the middle
  const W = u1 - u0;
  for (const [k, hh] of [[0, 0.17], [1, 0.09], [2, 0]] as const) {
    const a = W * (0.1 + k * 0.197);
    f.rbox(s, -a, v1 - 0.04 - k * 0.002, a, v1 - k * 0.012, Y0, H + hh, k === 0 ? cream : k === 1 ? shade(cream, 0.94) : rose, { top: gold });
  }
  for (const k of [-1, 1]) for (const j of [0.13, 0.17, 0.21]) tube(c, k * W * j - 0.004, v1 - 0.012, k * W * j + 0.004, v1 - 0.003, Y0 + 0.2, H - 0.16, j === 0.17 ? rgb('#ffd05a') : rgb('#ff6f9f'));
  // vertical window with drapes under a gold sunburst star
  pane(c, 0, v1, 0, 1, -W * 0.06, W * 0.06, Y0 + 0.2, Y0 + H + 0.05, rgb('#6a5a70'), 2.55);
  for (const k of [-1, 1]) f.rbox(s, k > 0 ? W * 0.035 : -W * 0.064, v1, k > 0 ? W * 0.064 : -W * 0.035, v1 + 0.01, Y0 + 0.2, H - 0.15, red);
  const sy = Y0 + H + 0.215, sr = 0.05 + 0.012 * c.sz;
  pole(c, 0, Y0 + H + 0.16, v1 - 0.02, 0.05, gold, 0.006);
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + i * (Math.PI * 0.4), n = 0.42;
    for (const q of [-1, 1]) {
      const b = a + q * Math.PI * 0.2;
      const A: V3 = [0, sy + 0.02, v1 - 0.008], T: V3 = [Math.cos(a) * sr, sy + 0.02 + Math.sin(a) * sr, v1 - 0.014], N: V3 = [Math.cos(b) * sr * n, sy + 0.02 + Math.sin(b) * sr * n, v1 - 0.014];
      const col = shade(rgb('#ffd45e'), q > 0 ? 1 : 0.86);
      const bat = c.on ? f.b.e : s;
      if (q > 0) f.tri(bat, A, T, N, col, c.on ? 2.6 : 0);
      else f.tri(bat, A, N, T, col, c.on ? 2.6 : 0);
    }
  }
  // porch floor, marquee and doors
  const ph = 0.036;
  f.rbox(s, -W * 0.3, v1, W * 0.3, v1 + 0.07, Y0, ph, shade(cream, 0.9), { top: K(c, '#d9c9b2') });
  glass(c, 0, v1, -W * 0.2, W * 0.2, Y0 + ph + 0.002, Y0 + 0.125, 4, rgb('#76606a'), gold, 2.55);
  f.rbox(s, -W * 0.34, v1 + 0.004, W * 0.34, v1 + 0.12, Y0 + 0.14, 0.045, cream, { top: rose });
  letters(c, -W * 0.3, W * 0.3, v1 + 0.1225, Y0 + 0.149, Y0 + 0.176, rgb('#ff4f7e'), 10);
  const nb = 9 * c.sz;
  for (let i = 0; i < nb; i++) lamp(c, -W * 0.33 + (i * W * 0.66) / (nb - 1), Y0 + 0.13, v1 + 0.112, 0.011, 0.009, 0.011);
  // the rainbow: six shallow steps, violet at the pavement and red at the top
  const run = Math.min(0.021, (c.hv - 0.03 - v1 - 0.07) / 6);
  for (let i = 0; i < 6; i++) {
    const back = v1 + 0.07, front = back + run * (6 - i);
    f.rbox(s, -W * 0.18, back, W * 0.18, front, Y0 + i * 0.006, 0.006, weatherCol(lot, PRIDE[5 - i]), { top: weatherCol(lot, PRIDE[5 - i]) });
  }
  for (const k of [-1, 1]) {
    planter(c, k * W * 0.42, Y0, c.hv - 0.06, 0.09, 0.034, cream);
    detail(f, () => {
      f.rbox(s, k * W * 0.27 - 0.03, v1 + 0.135, k * W * 0.27 + 0.03, v1 + 0.143, Y0, 0.07, gold);
      f.face(s, k * W * 0.27, v1 + 0.143, 0, 1, -0.022, 0.022, Y0 + 0.01, Y0 + 0.06, rose, 0, 0.002);
    });
  }
  plant(c, -W * 0.25, v0 + 0.14, Y0 + H - 0.06);
  // a stage door and dressing-room windows behind, bins and a queue rail
  detail(f, () => {
    for (let i = 0; i < 3 * c.sz; i++) pane(c, u0 + (i + 0.5) * ((u1 - u0) / (3 * c.sz)), v0, 0, -1, -0.026, 0.026, Y0 + 0.11, Y0 + 0.17, rgb('#55627a'), 2.55);
    wallKit(f, u0, v0, u1, v1 - 0.04, Y0, Y0 + H - 0.06, { pipe: shade(rose, 0.65), trim: cream, door: red, hu: c.hu, hv: c.hv });
    for (const k of [-1, 1]) for (let i = 0; i < 3; i++) f.box(s, k * (W * 0.3 + i * 0.045), Y0, v1 + 0.05, 0.0085, 0.05, 0.0085, gold, { noBottom: true });
    for (const k of [-1, 1]) f.box(s, k * (W * 0.3 + 0.045), Y0 + 0.045, v1 + 0.05, 0.1, 0.0065, 0.0065, red);
  });
}

/** Piano bar: a slim stone house whose ground-floor awning is a run of piano keys, with a bowed upstairs window and a small flag. */
function buildPianoBar(lot: Lot): void {
  const c = mk(lot, 113, '#b2aca2');
  const { f, s } = c;
  const r = fr(c, -0.62, -0.84, 0.62, 0.4);
  const [u0, v0, u1, v1] = r;
  const stone = K(c, '#e6d8bb'), navy = K(c, '#34496f'), brass = K(c, '#d6ab4a');
  const floors = 3 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: stone, trim: K(c, '#f8f0de'), gh: 0.15, shop: true, blind: [0], bay: 0.16 });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.15, { frame: brass, fascia: navy, rise: navy, door: navy, ink: WARM, letters: 6, units: 4 * c.sz + 1, doorI: 4 * c.sz });
  // bowed window: a half drum over the shopfront with glazing bars
  const br = Math.min(0.2, (u1 - u0) * 0.3), by = Y0 + 0.152, bh = top - by - 0.03, bu = u0 + (u1 - u0) * 0.5;
  f.cyl(s, bu, by, v1 - 0.02, br, bh, shade(stone, 1.04), 14, br, navy);
  for (let k = 0; k < floors - 1; k++) {
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.14 + i * 0.144), b = Math.PI * (0.14 + (i + 1) * 0.144) - 0.05;
      const q = (t: number, y: number): V3 => [bu + Math.cos(t) * (br + 0.004), y, v1 - 0.02 + Math.sin(t) * (br + 0.004)];
      const y = by + 0.022 + k * FLOOR_H;
      f.quad(c.g, q(b, y), q(a, y), q(a, y + 0.066), q(b, y + 0.066), dayGlassTint(rgb('#5d7488'), WARM_LIT, c.on, 0.15), c.on ? 0.6 + 0.05 * i : 0);
    }
  }
  f.cyl(c.m, bu, by + bh, v1 - 0.02, br + 0.012, 0.012, brass, 14, br + 0.012);
  const mt = mansard(f, u0, v0, u1, v1, top, 0.12, K(c, '#5f6e80'), c.lit, c.seed);
  f.rbox(s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, mt - 0.012, 0.022, stone, { top: K(c, '#9aa2a8') });
  stack(c, u0 + 0.09, v0 + 0.1, mt, 0.1, stone, 0.05, true);
  stack(c, u1 - 0.09, v0 + 0.1, mt, 0.1, stone, 0.05, true);
  // keyboard canopy: white keys with black keys raised between them
  const kv0 = v1 + 0.016, kv1 = v1 + 0.13, ky = Y0 + 0.108, keys = 14 * c.sz, kw = (u1 - u0 - 0.02) / keys;
  if (!c.boarded) {
    for (let i = 0; i < keys; i++) f.rbox(s, u0 + 0.01 + i * kw + 0.0015, kv0, u0 + 0.01 + (i + 1) * kw - 0.0015, kv1, ky, 0.012, K(c, '#fbf7ec'));
    for (let i = 1; i < keys; i++) if (![0, 3].includes(i % 7)) f.rbox(s, u0 + 0.01 + i * kw - kw * 0.28, kv0, u0 + 0.01 + i * kw + kw * 0.28, kv0 + 0.07, ky + 0.012, 0.009, K(c, '#3a3d48'));
  }
  for (const u of [u0 + 0.01, u1 - 0.01]) pole(c, u, Y0, kv1 - 0.012, ky - Y0, brass);
  flag(c, u1 - 0.07, Y0 + 0.2, v1 + 0.01, 0.15, 0.09, 0.11, 0.17, 1, PRIDE);
  for (let i = 0; i < 2 * c.sz + 1; i++) table(c, u0 + 0.06 + i * ((u1 - u0 - 0.12) / (2 * c.sz)), Y0, c.hv - 0.07);
  for (const k of [-1, 1]) {
    bush(c, k * c.hu * 0.82, Y0, -c.hv * 0.1, 0.06, K(c, '#4f8d46'), 0.05);
    lampPost(f, k * c.hu * 0.84, c.hv - 0.1, Y0, 0.13, c.on);
  }
}

/** Bookshop café-bar: a step-gabled house with books shelved by colour in the window, a book barrow and a reading terrace. */
function buildBookshopBar(lot: Lot): void {
  const c = mk(lot, 127, '#bdb09a');
  const { f, s } = c;
  const r = fr(c, -0.56, -0.84, 0.36, 0.34);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#a65b43'), cream = K(c, '#f3e8d0'), blue = K(c, '#2f5f7c'), wood = K(c, '#8b6240');
  const floors = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, floors, { wall: brick, trim: cream, gh: 0.15, shop: true, cornice: false, bay: 0.16 });
  pitchedRoof(f, u0, v0, u1, v1 - 0.03, top, 0.17, K(c, '#b4684a'), { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: brick, trim: cream });
  steppedGable(f, u0, u1, v1, top, 0.185, brick, cream, 5);
  archWin(c, (u0 + u1) / 2, top + 0.03, v1 + 0.004, 0.036, 0.04, cream, rgb('#536c82'), 0.7);
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.15, { frame: cream, fascia: blue, rise: blue, door: blue, ink: WARM, letters: 9, units: 2 * c.sz + 1, doorI: 2 * c.sz, e: 0.82 });
  // the rainbow: books shelved by colour behind the glass, one shelf per stripe
  const bw = (u1 - u0 - 0.04) / (2 * c.sz + 1) * 2 * c.sz;
  for (let i = 0; i < 6; i++) {
    const y = Y0 + 0.106 - (i + 1) * 0.0112;
    f.rbox(s, u0 + 0.03, v1 + 0.002, u0 + 0.02 + bw - 0.01, v1 + 0.0085, y, 0.0088, weatherCol(lot, PRIDE[i]));
  }
  // lean-to reading room on the right
  const l: Rect = [u1 + 0.004, v0 + 0.08, c.hu * 0.86, v1 - 0.12];
  const lt = walls(c, l, Y0, 1, { wall: cream, trim: blue, gh: 0.12, bay: 0.11, wFrac: 0.7, blind: [3], cornice: false });
  f.quad(s, [l[0], lt + 0.003, l[3] + 0.02], [l[2] + 0.02, lt + 0.003, l[3] + 0.02], [l[2] + 0.02, lt + 0.007, l[1] - 0.02], [l[0], lt + 0.007, l[1] - 0.02], K(c, '#78a08c'));
  f.rbox(s, l[0] + 0.003, l[1] - 0.02, l[2] + 0.02, l[3] + 0.02, lt - 0.012, 0.01, blue);
  for (let i = 0; i < 2 * c.sz; i++) f.rbox(c.g, l[0] + 0.05, l[1] + 0.05 + i * ((l[3] - l[1] - 0.06) / (2 * c.sz)), l[2] - 0.04, l[1] + 0.05 + (i + 0.55) * ((l[3] - l[1] - 0.06) / (2 * c.sz)), lt + 0.001, 0.02, K(c, '#8fb7c6'));
  // terrace: timber deck with benches, festoon and a book barrow with an awning
  const dk: Rect = [u1 - 0.02, v1 - 0.08, c.hu * 0.9, c.hv - 0.05];
  f.rbox(s, dk[0] + 0.05, dk[1], dk[2], dk[3], Y0, 0.012, shade(wood, 0.8), { top: K(c, '#c49a68') });
  for (let i = 0; i < 2 * c.sz; i++) table(c, dk[0] + 0.12 + (i % c.sz) * 0.2, Y0 + 0.012, dk[1] + 0.06 + Math.floor(i / c.sz) * 0.12);
  for (const v of [dk[1] + 0.01, dk[3] - 0.012]) for (const u of [dk[0] + 0.06, dk[2] - 0.012]) pole(c, u, Y0 + 0.012, v, 0.13, wood, 0.005);
  festoon(c, [dk[0] + 0.06, Y0 + 0.14, dk[3] - 0.012], [dk[2] - 0.012, Y0 + 0.14, dk[3] - 0.012], 7, 0.018);
  festoon(c, [dk[2] - 0.012, Y0 + 0.14, dk[1] + 0.01], [dk[2] - 0.012, Y0 + 0.14, dk[3] - 0.012], 7, 0.018);
  const bu = u0 + 0.12;
  f.box(s, bu, Y0 + 0.024, c.hv - 0.1, 0.15, 0.022, 0.06, wood, { top: K(c, '#d9c39a') });
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.box(s, bu - 0.06 + i * 0.015, Y0 + 0.046, c.hv - 0.1, 0.01, 0.016 + (i % 3) * 0.003, 0.03, K(c, ['#b2483c', '#3f6f8e', '#d8b64e', '#57875a', '#efe6d2'][i % 5]));
    for (const k of [-1, 1]) f.cyl(c.m, bu + k * 0.055, Y0, c.hv - 0.068, 0.012, 0.024, DARK, 8);
  });
  flag(c, u0 + 0.05, Y0 + 0.2, v1 + 0.012, 0.13, 0.09, 0.11, 0.17, -1, PRIDE);
  bush(c, -c.hu * 0.78, Y0, -c.hv * 0.4, 0.07, K(c, '#5a9447'), 0.07);
}

/** Leafy patio bar: a low L of whitewashed rooms round a walled garden with a vine pergola, trees, lanterns and a striped path to the gate. */
function buildLeafyPatioBar(lot: Lot): void {
  const c = mk(lot, 131, '#c8b28c');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f3ead8'), terra = K(c, '#c4704a'), teal = K(c, '#2f7f86'), wood = K(c, '#8a6242');
  const a = fr(c, -0.88, -0.88, 0.88, -0.36), b = fr(c, -0.88, -0.36, -0.36, 0.4);
  const o: WallO = { wall: white, trim: terra, gh: 0.13, cornice: false, bay: 0.16, wFrac: 0.6 };
  const top = walls(c, a, Y0, 1, o);
  walls(c, [b[0], b[1] + 0.001, b[2], b[3]], Y0, 1, { ...o, gh: 0.124, blind: [2] });
  pitchedRoof(f, a[0], a[1], a[2], a[3], top, 0.1, terra, { kind: 'hip', ridgeU: true, overhang: 0.02, trim: white });
  edge(c, [b[0], b[1] + 0.03, b[2], b[3]], Y0 + 0.124, terra, 0.022);
  // patio paving and wall with a gate gap
  patch(c, [b[2] + 0.004, a[3] + 0.004, hu * 0.9, hv * 0.92], '#d9a679');
  const wh = 0.05, gu0 = hu * 0.12, gu1 = hu * 0.52;
  f.rbox(s, b[2], hv * 0.86, gu0, hv * 0.86 + 0.02, Y0, wh, white, { top: terra });
  f.rbox(s, gu1, hv * 0.86, hu * 0.88, hv * 0.86 + 0.02, Y0, wh, white, { top: terra });
  f.rbox(s, hu * 0.88 - 0.02, a[3], hu * 0.88, hv * 0.86, Y0, wh, white, { top: terra });
  // the rainbow: six painted bars of a path running in through the gate
  crossing(c, gu0 + 0.012, hv * 0.44, gu1 - 0.012, hv - 0.03, PRIDE);
  for (const u of [gu0, gu1]) {
    f.box(s, u, Y0, hv * 0.86 + 0.01, 0.034, 0.1, 0.034, white, { top: terra });
    lamp(c, u, Y0 + 0.1, hv * 0.86 + 0.01, 0.02, 0.026, 0.02);
  }
  // vine pergola along the back of the patio
  const p: Rect = [b[2] + 0.04, a[3] + 0.02, hu * 0.8, hv * 0.12];
  for (const u of [p[0], (p[0] + p[2]) / 2, p[2]]) f.box(s, u, Y0, p[3], 0.014, 0.13, 0.014, wood);
  f.rbox(s, p[0] - 0.02, p[3] - 0.008, p[2] + 0.02, p[3] + 0.008, Y0 + 0.13, 0.012, wood);
  const bars = 6 * c.sz;
  for (let i = 0; i < bars; i++) {
    const u = p[0] + (i + 0.5) * ((p[2] - p[0]) / bars);
    f.rbox(s, u - 0.005, p[1] - 0.014, u + 0.005, p[3] + 0.024, Y0 + 0.142, 0.008, wood);
    if (i % 3 !== 2) f.ellipsoid(s, u, Y0 + 0.156, p[1] + (p[3] - p[1]) * (0.3 + 0.4 * (i % 2)), 0.05, 0.02, 0.06, K(c, i % 2 ? '#5f9e4a' : '#4b8a40'), 7, 4);
  }
  // tables, trees, festoons
  for (let i = 0; i < 3 * c.sz; i++) table(c, p[0] + 0.05 + i * ((p[2] - p[0] - 0.08) / (3 * c.sz - 1)), Y0 + 0.003, (p[1] + p[3]) / 2, K(c, '#efe2c4'), teal);
  shadeTable(c, hu * 0.68, Y0 + 0.003, hv * 0.36, teal);
  shadeTable(c, hu * 0.68, Y0 + 0.003, hv * 0.68, K(c, '#e8b445'));
  if (!c.boarded) {
    festoon(c, [b[2] + 0.01, Y0 + 0.13, hv * 0.34], [hu * 0.87, Y0 + 0.12, hv * 0.34], 11, 0.024);
    pole(c, hu * 0.87, Y0, hv * 0.34, 0.12, wood, 0.005);
  }
  f.tree(-hu * 0.2, hv * 0.5, 0.34, 0.3, false, Y0);
  f.tree(hu * 0.72, hv * 0.12 + 0.08, 0.3, 0.7, false, Y0);
  for (let i = 0; i < 3; i++) planter(c, b[0] + 0.06 + i * 0.075, Y0, b[3] + 0.05, 0.06, 0.036, terra);
  sign(c, b[0] + 0.03, b[2] - 0.03, b[3], Y0 + 0.094, 0.028, teal, WARM, 5);
  tube(c, -hu * 0.1, a[3] + 0.006, hu * 0.7, a[3] + 0.012, Y0 + 0.108, 0.007, rgb('#ff8fb8'));
  stack(c, a[2] - 0.12, (a[1] + a[3]) / 2, top + 0.05, 0.08, white, 0.05, true);
}

/** Rooftop terrace bar: three glassy floors with a deck on top, six parasols in flag order and a Progress flag at the prow. */
function buildPrideRooftopTerrace(lot: Lot): void {
  const c = mk(lot, 137, '#b7b9b8');
  const { f, s } = c;
  const r = fr(c, -0.78, -0.8, 0.78, 0.56);
  const [u0, v0, u1, v1] = r;
  const white = K(c, '#ece9e2'), wood = K(c, '#b98a58'), dark = K(c, '#5b6674');
  const floors = 3 + (c.sz > 1 ? 1 : 0);
  f.rbox(s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0, 0.13, dark);
  glass(c, 0, v1 - 0.03, u0 + 0.04, u1 - 0.04, Y0 + 0.008, Y0 + 0.122, 5 * c.sz, rgb('#6d8ea2'), white, 0.84);
  glass(c, 1, u1 - 0.03, v0 + 0.04, v1 - 0.04, Y0 + 0.008, Y0 + 0.122, 4 * c.sz, rgb('#6d8ea2'), white, 0.7);
  const top = walls(c, r, Y0 + 0.13, floors - 1, { wall: white, trim: dark, gh: FLOOR_H, plinth: null, cornice: false, bay: 0.2, wFrac: 0.8, winH: 0.064 });
  // timber fins on the street face
  for (let i = 0; i < 9 * c.sz; i++) {
    const u = u0 + 0.02 + i * ((u1 - u0 - 0.04) / (9 * c.sz - 1));
    f.rbox(s, u - 0.004, v1 + 0.006, u + 0.004, v1 + 0.022, Y0 + 0.132, top - Y0 - 0.136, wood);
  }
  // deck, glass balustrade, stair hut and bar
  f.rbox(s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.03, top - 0.002, 0.014, shade(wood, 0.8), { top: K(c, '#cfa673') });
  const dy = top + 0.012, gh = 0.036, gl = K(c, '#a8c9d6');
  f.rbox(c.g, u0 - 0.014, v1 + 0.018, u1 + 0.014, v1 + 0.024, dy, gh, gl);
  f.rbox(c.g, u1 + 0.008, v0 - 0.014, u1 + 0.014, v1 + 0.018, dy, gh, gl);
  f.rbox(c.g, u0 - 0.014, v0 - 0.014, u0 - 0.008, v1 + 0.018, dy, gh, gl);
  f.rbox(s, u0 + 0.02, v0 + 0.01, u0 + 0.02 + (u1 - u0) * 0.42, v0 + 0.16, dy, 0.1, white, { top: K(c, '#8fae7a') });
  glass(c, 0, v0 + 0.16, u0 + 0.05, u0 + (u1 - u0) * 0.42 - 0.01, dy + 0.03, dy + 0.088, 3, undefined, dark, 0.86);
  f.rbox(s, u0 + 0.04, v0 + 0.19, u0 + (u1 - u0) * 0.42, v0 + 0.216, dy, 0.032, dark, { top: K(c, '#e6d3ae') });
  tube(c, u0 + 0.045, v0 + 0.217, u0 + (u1 - u0) * 0.42 - 0.005, v0 + 0.221, dy + 0.012, 0.007, rgb('#7fe6ff'));
  // the rainbow: one parasol per stripe along the front, red first
  for (let i = 0; i < 6; i++) shadeTable(c, u0 + 0.07 + i * ((u1 - u0 - 0.14) / 5), dy, v1 - 0.055 - (i % 2) * 0.05, weatherCol(lot, PRIDE[i]), 0.044 + 0.014 * c.sz);
  for (let i = 0; i < 3 * c.sz; i++) planter(c, u1 - 0.03, dy, v0 + 0.05 + i * 0.09, 0.034, 0.07, white);
  flag(c, u1 - 0.1, dy, v0 + 0.05, 0.27, 0.0, 0.15, 0.2, -1, PRIDE, true);
  // street level
  door(c, -0.02, v1 - 0.03, Y0, 0.08, 0.09, wood, dark);
  sign(c, u0 + 0.06, u0 + 0.3, v1 + 0.022, Y0 + 0.14, 0.034, dark, rgb('#8fe8ff'), 6);
  for (const k of [-1, 1]) for (let i = 0; i < c.sz; i++) planter(c, k * (0.18 + i * 0.3), Y0, c.hv - 0.07, 0.1, 0.04, dark);
}

export const PRIDE_VENUES_CATALOG: readonly CivicStyleEntry[] = [
  { id: 'gay_bar_vault_dance', label: 'Fan-Window Dance Bar', style: 'Converted barrel-vaulted garage', fn: buildVaultDanceBar, structure: 'gay_bar', minEra: 3 },
  { id: 'gay_bar_tiled_womens', label: 'Garden Room Lesbian Bar', style: 'Glazed-tile pub front with a mansard', fn: buildTiledWomensBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_drag_cabaret', label: 'Starlight Drag Cabaret', style: 'Art Deco pocket theatre', fn: buildDragCabaret, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_piano', label: 'Ivory Keys Piano Bar', style: 'Stone townhouse with a bowed window', fn: buildPianoBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_bookshop', label: 'Bookshop Café-Bar', style: 'Step-gabled brick shophouse', fn: buildBookshopBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_leafy_patio', label: 'Leafy Patio Bar', style: 'Whitewashed garden courtyard', fn: buildLeafyPatioBar, structure: 'gay_bar', minEra: 2 },
  { id: 'gay_bar_rooftop_terrace', label: 'Six Parasols Terrace Bar', style: 'Contemporary glass and timber', fn: buildPrideRooftopTerrace, structure: 'gay_bar', minEra: 3 },
];

/* ------------------------------------------------------------------------------------------ */
/* Naturist campground                                                                         */
/* ------------------------------------------------------------------------------------------ */
const TOWELS = ['#e8604c', '#f2c14e', '#3f9fb8', '#f4efe2', '#7fb069', '#d98cb3'];
const TENTS = ['#d9653f', '#2f8296', '#e2aa38', '#5a9a5c', '#efe3c6'];

type Cell = (c: C, u: number, v: number, k: number) => void;

/** Ridge tent with an open porch; the flap glows softly at night. */
const campTent: Cell = (c, u, v, k) => {
  const { f, s } = c;
  const col = K(c, TENTS[k % TENTS.length]);
  const inward = u > 0 ? -1 : 1;
  f.rbox(s, u - 0.1, v - 0.085, u + 0.1, v + 0.085, Y0 + 0.004, 0.004, K(c, '#c9b48a'));
  f.gable(s, u, Y0 + 0.008, v, 0.17, 0.14, 0.11, col, true, 0.006);
  const ex = u + inward * 0.0925;
  const tri = (hw: number, h: number, x: number, bat: Bat, colr: RGB, e: number): void => {
    const A: V3 = [x, Y0 + 0.009, v - hw], B: V3 = [x, Y0 + 0.009, v + hw], T: V3 = [x, Y0 + 0.009 + h, v];
    if (inward > 0) f.tri(bat, B, A, T, colr, e);
    else f.tri(bat, A, B, T, colr, e);
  };
  tri(0.034, 0.06, ex + inward * 0.002, c.g, dayGlassTint(rgb('#6b5a48'), WARM_LIT, c.on, 0.15), c.on ? 0.7 : 0);
  detail(f, () => {
    f.box(s, u + inward * 0.12, Y0 + 0.004, v + 0.05, 0.022, 0.018, 0.018, K(c, '#4f86a8'));
    bush(c, u - inward * 0.11, Y0 + 0.003, v - 0.1, 0.03, K(c, '#5a9a48'));
  });
};

/** Small timber cabin with a porch, a stove pipe and a towel over the rail. */
const campCabin: Cell = (c, u, v, k) => {
  const { f, s } = c;
  const wood = K(c, k % 2 ? '#a8774a' : '#8f6a4a'), trim = K(c, '#f0e6d0');
  const roof = K(c, ['#5f8a70', '#a85a42', '#6f7f8c'][k % 3]);
  f.rbox(s, u - 0.1, v - 0.1, u + 0.1, v + 0.1, Y0 + 0.003, 0.014, K(c, '#c8a372'));
  f.rbox(s, u - 0.09, v - 0.09, u + 0.09, v + 0.04, Y0 + 0.017, 0.1, wood);
  f.face(s, u, v + 0.04, 0, 1, -0.022, 0.018, Y0 + 0.018, Y0 + 0.088, trim, 0, 0.004);
  f.face(s, u, v + 0.04, 0, 1, -0.017, 0.013, Y0 + 0.018, Y0 + 0.083, roof, 0, 0.0065);
  pane(c, u, v + 0.04, 0, 1, 0.035, 0.075, Y0 + 0.05, Y0 + 0.085, rgb('#54697a'), 0.74);
  pane(c, u + 0.09, v - 0.025, 1, 0, -0.03, 0.03, Y0 + 0.05, Y0 + 0.085, rgb('#54697a'), 0.66);
  f.gable(s, u, Y0 + 0.117, v, 0.19, 0.2, 0.07, roof, false, 0.012);
  for (const q of [-1, 1]) f.box(s, u + q * 0.088, Y0 + 0.017, v + 0.09, 0.01, 0.1, 0.01, trim);
  detail(f, () => {
    f.rbox(s, u + 0.025, v + 0.088, u + 0.083, v + 0.094, Y0 + 0.042, 0.006, trim);
    f.rbox(s, u + 0.036, v + 0.085, u + 0.066, v + 0.098, Y0 + 0.028, 0.0215, K(c, TOWELS[k % TOWELS.length]));
    f.cyl(c.m, u - 0.05, Y0 + 0.14, v - 0.05, 0.009, 0.075, DARK, 6);
  });
  lamp(c, u - 0.045, Y0 + 0.07, v + 0.048, 0.013, 0.018, 0.013); // porch lantern
};

/** Barrel sauna: a timber drum on cradles with a lit porthole door, a smoking flue and a plunge tub. */
const campSauna: Cell = (c, u, v) => {
  const { f, s } = c;
  const wood = K(c, '#b27c4a'), y = Y0 + 0.076, R = 0.066;
  f.rbox(s, u - 0.12, v - 0.13, u + 0.13, v + 0.15, Y0 + 0.003, 0.004, K(c, '#cbbfa6'));
  for (const d of [-0.075, 0.035]) f.box(s, u - 0.03, Y0 + 0.007, v + d, 0.1, 0.018, 0.024, K(c, '#6e4c32'));
  f.hcylV(s, v - 0.11, v + 0.07, u - 0.03, y, R, wood, 12);
  disc(c, s, u - 0.03, y, v + 0.0725, R - 0.001, shade(wood, 1.12), 12);
  for (const d of [-0.085, -0.02, 0.045]) f.hcylV(c.m, v + d - 0.004, v + d + 0.004, u - 0.03, y, R + 0.003, STEEL, 12, false);
  f.face(s, u - 0.03, v + 0.07, 0, 1, -0.026, 0.026, y - 0.05, y + 0.038, K(c, '#7a5232'), 0, 0.0055);
  pane(c, u - 0.03, v + 0.07, 0, 1, -0.015, 0.015, y - 0.005, y + 0.027, rgb('#7c6a52'), 0.84, 0.0085);
  f.cyl(c.m, u - 0.03, y + R - 0.01, v - 0.06, 0.012, 0.085, DARK, 7);
  f.cyl(c.m, u - 0.03, y + R + 0.075, v - 0.06, 0.018, 0.008, STEEL, 7);
  if (c.on) smokePuffs(f, u - 0.03, y + R + 0.1, v - 0.06, 0.018, 3, rgb('#e4e1da'));
  f.cyl(s, u + 0.085, Y0 + 0.007, v + 0.03, 0.036, 0.042, wood, 10, 0.036, K(c, '#5fb4c6'));
  detail(f, () => {
    f.cyl(c.m, u + 0.085, Y0 + 0.02, v + 0.03, 0.038, 0.005, STEEL, 10, 0.038);
    for (let i = 0; i < 4; i++) f.box(s, u - 0.03, Y0 + 0.007, v + 0.09 + i * 0.014, 0.05, 0.003, 0.009, K(c, '#d8bf95'));
  });
};

/** Sun lawn: loungers with towels, a parasol and a side table. */
const campLawn: Cell = (c, u, v, k) => {
  const { f, s } = c;
  patch(c, [u - 0.18, v - 0.17, u + 0.18, v + 0.17], '#94c65a', 0.005);
  for (let i = 0; i < 4; i++) {
    const lu = u - 0.12 + i * 0.08, lv = v + (i % 2 ? 0.045 : -0.03);
    f.box(s, lu, Y0 + 0.006, lv, 0.044, 0.014, 0.1, K(c, '#f5efe2'));
    f.box(s, lu, Y0 + 0.02, lv + 0.008, 0.032, 0.004, 0.08, K(c, TOWELS[(i + k) % TOWELS.length]));
    f.quad(s, [lu - 0.02, Y0 + 0.021, lv - 0.03], [lu + 0.02, Y0 + 0.021, lv - 0.03], [lu + 0.02, Y0 + 0.048, lv - 0.056], [lu - 0.02, Y0 + 0.048, lv - 0.056], K(c, '#f5efe2'));
    f.quad(s, [lu + 0.02, Y0 + 0.019, lv - 0.0305], [lu - 0.02, Y0 + 0.019, lv - 0.0305], [lu - 0.02, Y0 + 0.046, lv - 0.0565], [lu + 0.02, Y0 + 0.046, lv - 0.0565], K(c, '#d9cfba'));
  }
  pole(c, u, Y0 + 0.005, v - 0.09, 0.1, rgb('#e8e0cc'));
  f.cyl(s, u, Y0 + 0.092, v - 0.09, 0.07, 0.026, K(c, k % 2 ? '#3f9fb8' : '#f0b64a'), 8, 0.004);
};

/** Washing line: two posts and a row of bright towels, with a laundry basket. */
const campLine: Cell = (c, u, v, k) => {
  const { f, s } = c;
  patch(c, [u - 0.16, v - 0.1, u + 0.16, v + 0.1], '#86b84f', 0.005);
  for (const q of [-1, 1]) {
    f.box(s, u + q * 0.15, Y0 + 0.005, v, 0.012, 0.115, 0.012, K(c, '#8a6242'));
    f.box(s, u + q * 0.15, Y0 + 0.12, v, 0.012, 0.01, 0.06, K(c, '#8a6242'));
  }
  f.rbox(c.m, u - 0.148, v - 0.0015, u + 0.148, v + 0.0015, Y0 + 0.112, 0.003, rgb('#d8d4c8'));
  for (let i = 0; i < 5; i++) {
    const tu = u - 0.112 + i * 0.056;
    f.rbox(s, tu - 0.021, v - 0.004, tu + 0.021, v + 0.004, Y0 + 0.056 - (i % 2) * 0.01, 0.061 + (i % 2) * 0.01, K(c, TOWELS[(i + k) % TOWELS.length]));
  }
  detail(f, () => f.cyl(s, u + 0.06, Y0 + 0.005, v + 0.05, 0.02, 0.022, K(c, '#c79a5e'), 8, 0.024));
};

/** Two or three trees with a hammock slung between them. */
const campHammock: Cell = (c, u, v, k) => {
  const { f, s } = c;
  f.tree(u - 0.11, v - 0.03, 0.36, 0.2 + 0.17 * (k % 5), false, Y0);
  f.tree(u + 0.12, v + 0.03, 0.34, 0.9 - 0.17 * (k % 5), k % 3 === 0, Y0);
  const col = K(c, TOWELS[(k * 2 + 1) % TOWELS.length]);
  const A: V3 = [u - 0.09, Y0 + 0.062, v + 0.02], B: V3 = [u, Y0 + 0.034, v + 0.045], D: V3 = [u + 0.1, Y0 + 0.062, v + 0.07];
  for (const [p, q] of [[A, B], [B, D]] as const) {
    f.quad(s, [p[0], p[1], p[2] + 0.018], [q[0], q[1], q[2] + 0.018], [q[0], q[1], q[2] - 0.018], [p[0], p[1], p[2] - 0.018], col);
  }
};

/** Pétanque court: raked gravel in a timber frame, with bowls and a bench. */
const campPetanque: Cell = (c, u, v) => {
  const { f, s } = c;
  f.rbox(s, u - 0.17, v - 0.1, u + 0.17, v + 0.1, Y0 + 0.003, 0.014, K(c, '#8a6242'));
  f.rbox(s, u - 0.158, v - 0.088, u + 0.158, v + 0.088, Y0 + 0.004, 0.0155, K(c, '#e3d2a8'));
  detail(f, () => {
    [[-0.06, 0.02], [-0.03, -0.03], [0.02, 0.01], [0.05, -0.01], [0.03, 0.04]].forEach(([a, b], i) => f.ellipsoid(c.m, u + a, Y0 + 0.027, v + b, 0.009, 0.009, 0.009, i === 2 ? rgb('#e6b43c') : rgb('#aab2ba'), 6, 4));
    f.box(s, u, Y0 + 0.003, v - 0.135, 0.1, 0.02, 0.022, K(c, '#a8774a'));
  });
};

/** Vegetable beds and a little greenhouse. */
const campGarden: Cell = (c, u, v) => {
  const { f, s } = c;
  for (let i = 0; i < 3; i++) {
    f.box(s, u - 0.05, Y0 + 0.003, v - 0.09 + i * 0.075, 0.18, 0.018, 0.045, K(c, '#8a6242'), { top: K(c, '#6e4f38') });
    detail(f, () => {
      for (let j = 0; j < 5; j++) f.ellipsoid(s, u - 0.12 + j * 0.035, Y0 + 0.03, v - 0.09 + i * 0.075, 0.013, 0.013, 0.013, K(c, ['#6fae4a', '#8cc152', '#c94f3c'][(i + j) % 3]), 5, 4);
    });
  }
  f.box(c.g, u + 0.11, Y0 + 0.003, v, 0.09, 0.07, 0.16, dayGlassTint(rgb('#9cc4c8'), WARM_LIT, c.on, 0.1), { e: c.on ? 0.4 : 0 });
  f.gable(c.g, u + 0.11, Y0 + 0.073, v, 0.09, 0.16, 0.04, K(c, '#b4d6da'), false, 0.004);
};

/** Open-sided camp kitchen: a shingled roof on posts over long tables. */
const campKitchen: Cell = (c, u, v) => {
  const { f, s } = c;
  f.rbox(s, u - 0.17, v - 0.13, u + 0.17, v + 0.13, Y0 + 0.003, 0.01, K(c, '#cdbb98'));
  for (const a of [-0.145, 0, 0.145]) for (const b of [-0.105, 0.105]) f.box(s, u + a, Y0 + 0.013, v + b, 0.014, 0.11, 0.014, K(c, '#7d583a'));
  f.gable(s, u, Y0 + 0.123, v, 0.33, 0.25, 0.085, K(c, '#8a9a6a'), true, 0.016);
  for (const b of [-0.04, 0.05]) f.box(s, u, Y0 + 0.013, v + b, 0.22, 0.026, 0.034, K(c, '#c49a68'));
  for (const a of [-0.07, 0.07]) lamp(c, u + a, Y0 + 0.1, v + 0.105, 0.014, 0.018, 0.018);
};

/** Lily pond with a jetty and reeds. */
const campPond: Cell = (c, u, v) => {
  const { f, s } = c;
  f.cyl(s, u, Y0, v, 0.17, 0.006, K(c, '#b9ab88'), 14);
  f.cyl(s, u, Y0, v, 0.152, 0.009, K(c, '#4fa3b8'), 14);
  f.rbox(s, u - 0.02, v + 0.03, u + 0.02, v + 0.18, Y0 + 0.004, 0.014, K(c, '#c49a68'));
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.cyl(s, u + Math.cos(i * 1.9) * 0.09, Y0 + 0.009, v - 0.03 + Math.sin(i * 1.9) * 0.07, 0.018, 0.002, K(c, '#5aa050'), 6);
    for (let i = 0; i < 5; i++) f.cyl(s, u - 0.14 + i * 0.016, Y0 + 0.004, v - 0.075 - i * 0.012, 0.003, 0.05 + (i % 2) * 0.014, K(c, '#7c9a4a'), 4);
  });
};

/** Volleyball court across two cells: sand, lines and a net. */
function campVolley(c: C, u: number, v: number): void {
  const { f, s } = c;
  patch(c, [u - 0.38, v - 0.18, u + 0.38, v + 0.18], '#ead7a4', 0.004);
  for (const q of [-1, 1]) {
    c.f.flat(s, u - 0.33, v + q * 0.14 - 0.004, u + 0.33, v + q * 0.14 + 0.004, Y0 + 0.007, K(c, '#fbf8ef'));
    c.f.flat(s, u + q * 0.33 - 0.004, v - 0.136, u + q * 0.33 + 0.004, v + 0.136, Y0 + 0.007, K(c, '#fbf8ef'));
    pole(c, u, Y0 + 0.004, v + q * 0.165, 0.11, rgb('#e6e2d6'), 0.005);
  }
  f.rbox(s, u - 0.0015, v - 0.162, u + 0.0015, v + 0.162, Y0 + 0.07, 0.036, K(c, '#f4f2ea'));
  f.ellipsoid(s, u + 0.14, Y0 + 0.018, v + 0.05, 0.014, 0.014, 0.014, K(c, '#f0b64a'), 7, 5);
}

/** Swimming pool across two cells, with stone coping, a ladder and loungers. */
function campPool(c: C, u: number, v: number): void {
  const { f, s } = c;
  f.rbox(s, u - 0.37, v - 0.18, u + 0.37, v + 0.18, Y0, 0.012, K(c, '#e6dcc4'));
  f.rbox(s, u - 0.29, v - 0.1, u + 0.29, v + 0.1, Y0 + 0.001, 0.014, K(c, '#fbf6ea'));
  const [a, b] = [0.274, 0.084];
  if (c.on) f.flat(f.b.e, u - a, v - b, u + a, v + b, Y0 + 0.0175, rgb('#3fb2cc'), 3.2);
  else f.flat(s, u - a, v - b, u + a, v + b, Y0 + 0.0175, K(c, '#4a9fb3'));
  for (let i = 0; i < 4; i++) {
    const lu = u - 0.24 + i * 0.16;
    f.box(s, lu, Y0 + 0.012, v - 0.145, 0.09, 0.013, 0.036, K(c, '#f8f3e6'));
    f.box(s, lu, Y0 + 0.025, v - 0.145, 0.07, 0.004, 0.026, K(c, TOWELS[i % TOWELS.length]));
  }
  detail(f, () => {
    for (const q of [0, 0.026]) pole(c, u + 0.22 + q, Y0 + 0.013, v + 0.094, 0.032, rgb('#e2e6ea'), 0.003);
    for (let i = 0; i < 5; i++) f.box(s, u - 0.3 + i * 0.15, Y0 + 0.012, v + 0.15, 0.05, 0.02, 0.022, K(c, '#5f9e4c'));
  });
}

/**
 * Naturist campground: a quiet holiday camp for adults behind tall clipped hedges. A gate with a timber screen and a sun
 * emblem, then a grid of small places round a campfire. Small lots hold a tent, a cabin, a sauna, a sun lawn and a washing
 * line; bigger ones gain a pool, hammocks, a pétanque court, a garden, a camp kitchen, a pond and a volleyball court.
 */
export function buildNaturistCamp(lot: Lot): void {
  const c = mk(lot, 139, '#86b552');
  const { f, s, hu, hv } = c;
  // --- clipped hedge round the whole edge, darker foot and bright trimmed top, open only at the gate ---
  const t = 0.045, o = 0.024, hh = 0.12;
  const hedge = K(c, '#549a4a'), hedgeTop = K(c, '#74b458');
  const gate = 0.085;
  const run = (r: Rect, h: number): void => f.rbox(s, r[0], r[1], r[2], r[3], Y0, h, hedge, { top: hedgeTop });
  run([-hu + o, hv - o - t, -gate - 0.02, hv - o], hh);
  run([gate + 0.02, hv - o - t, hu - o, hv - o], hh);
  run([-hu + o, -hv + o, hu - o, -hv + o + t], hh);
  run([-hu + o, -hv + o + t, -hu + o + t, hv - o - t], hh);
  run([hu - o - t, -hv + o + t, hu - o, hv - o - t], hh);
  // taller clipped piers at the corners and along the runs
  const pier = (u: number, v: number): void => f.box(s, u, Y0, v, t + 0.012, hh + 0.016, t + 0.012, shade(hedge, 1.06), { top: shade(hedgeTop, 1.08) });
  const eu = hu - o - t / 2 - 0.004, ev = hv - o - t / 2 - 0.004;
  const pu = Math.max(1, Math.round(hu * 2)), pv = Math.max(1, Math.round(hv * 2));
  for (let i = 0; i <= pu; i++) {
    const u = -eu + (2 * eu * i) / pu;
    pier(u, -ev);
    if (Math.abs(u) > 0.18) pier(u, ev);
  }
  for (let i = 1; i < pv; i++) for (const q of [-1, 1]) pier(q * eu, -ev + (2 * ev * i) / pv);

  // --- gate: posts, a beam with a sun emblem, and a timber screen set back so nobody can see in ---
  const wood = K(c, '#a9764a'), gv = hv - o - t / 2;
  for (const q of [-1, 1]) {
    f.box(s, q * gate, Y0, gv, 0.026, 0.2, 0.026, wood);
    lamp(c, q * gate, Y0 + 0.2, gv, 0.018, 0.022, 0.018);
  }
  f.rbox(s, -gate + 0.013, gv - 0.01, gate - 0.013, gv + 0.01, Y0 + 0.168, 0.018, wood);
  const sy = Y0 + 0.236, sun = K(c, '#ffc23a');
  f.box(s, 0, Y0 + 0.186, gv, 0.13, 0.1, 0.014, shade(wood, 0.72), { top: wood });
  disc(c, s, 0, sy, gv + 0.0105, 0.026, sun, 12);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    f.tri(s, [Math.cos(a - 0.2) * 0.03, sy + Math.sin(a - 0.2) * 0.03, gv + 0.0105], [Math.cos(a) * 0.046, sy + Math.sin(a) * 0.046, gv + 0.0105], [Math.cos(a + 0.2) * 0.03, sy + Math.sin(a + 0.2) * 0.03, gv + 0.0105], sun);
  }
  const scv = gv - 0.085;
  for (let i = 0; i < 9; i++) f.box(s, -0.1 + i * 0.025, Y0 + 0.003, scv, 0.021, 0.115 + (i % 2) * 0.006, 0.01, shade(wood, i % 2 ? 1.08 : 0.96));

  // --- the camp: an even number of columns so the path runs up the middle ---
  const iu = hu - o - t - 0.012, iv0 = -hv + o + t + 0.012, iv1 = scv - 0.02;
  const cols = 2 * Math.max(1, Math.round(hu * 2)), rows = Math.max(2, Math.round((iv1 - iv0) / 0.44));
  const cw = (2 * iu) / cols, ch = (iv1 - iv0) / rows;
  const fireRow = rows > 2 ? Math.floor(rows / 2) : 1;
  const fv = iv0 + fireRow * ch;
  const sand = K(c, '#d8c394');
  f.flat(s, -0.03, fv, 0.03, iv1 + 0.01, Y0 + 0.0075, sand);
  if (rows > 3) f.flat(s, -0.024, iv0 + ch * 0.6, 0.024, fv, Y0 + 0.0075, sand);
  f.cyl(s, 0, Y0 + 0.001, fv, 0.085, 0.0095, sand, 14);
  for (let i = 0; i < 8; i++) f.cyl(s, Math.cos(i * 0.785) * 0.034, Y0 + 0.01, fv + Math.sin(i * 0.785) * 0.034, 0.01, 0.013, K(c, '#8f8a80'), 5);
  f.box(s, 0, Y0 + 0.01, fv, 0.044, 0.01, 0.011, K(c, '#5c4028'));
  if (c.on) {
    f.cyl(f.b.e, 0, Y0 + 0.019, fv, 0.021, 0.045, rgb('#ff7a24'), 6, 0.003, undefined, 1.05);
    f.cyl(f.b.e, 0, Y0 + 0.022, fv, 0.012, 0.052, rgb('#ffd45a'), 5, 0.002, undefined, 1.05);
    smokePuffs(f, 0, Y0 + 0.09, fv, 0.017, 3, rgb('#dedad0'));
  }
  detail(f, () => {
    for (const a of [0.5, 2.64, 3.9, 5.5]) f.box(s, Math.cos(a) * 0.066, Y0 + 0.01, fv + Math.sin(a) * 0.066, 0.03, 0.013, 0.014, K(c, '#8f6a44'));
  });

  const centre = (i: number, j: number): [number, number] => {
    const u = -iu + (i + 0.5) * cw;
    // big camps are laid out loosely, not on a ruled grid
    const loose = cols >= 6 ? 1 : 0;
    return [
      u + Math.sign(u) * Math.min(0.012, cw * 0.03) + loose * (lot.r(5500 + ((i * 3 + j * 5) % 9)) - 0.5) * cw * 0.12,
      iv0 + (j + 0.5) * ch + loose * (lot.r(5509 + ((i * 5 + j * 2) % 9)) - 0.5) * ch * 0.12,
    ];
  };
  const free = new Set<string>();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) free.add(`${i},${j}`);
  const take = (i: number, j: number): boolean => free.delete(`${i},${j}`);
  const pair = (i: number, j: number, draw: (c: C, u: number, v: number) => void): void => {
    if (!free.has(`${i},${j}`) || !free.has(`${i + 1},${j}`)) return;
    take(i, j);
    take(i + 1, j);
    const [a, v] = centre(i, j), [b] = centre(i + 1, j);
    draw(c, (a + b) / 2, v);
  };
  if (cols >= 4 && rows >= 3) pair(cols / 2, rows - 2, campPool);
  if (cols >= 6 && rows >= 6) pair(0, rows - 3, campVolley);
  if (cols >= 8 && rows >= 8) pair(cols / 2 + 1, 1, campPool);
  // front of the camp: lawn and washing line; back: tents, cabins and the sauna; the extras come in as the lot grows
  const place = (i: number, j: number, cell: Cell, k: number): void => {
    if (!take(i, j)) return;
    const [u, v] = centre(i, j);
    cell(c, u, v, k);
  };
  const L = cols / 2 - 1, R = cols / 2, last = rows - 1;
  place(L, last, campLawn, 0);
  if (rows === 2 && cols === 2) {
    // one tile: the washing line shares the sauna's corner
    const [u, v] = centre(R, last);
    take(R, last);
    campSauna(c, u, v - 0.02, 0);
    campLine(c, u - 0.0, iv0 + ch * 0.98 - 0.02, 1);
    const [a, b] = centre(R, 0);
    take(R, 0);
    campCabin(c, a + 0.03, b - 0.06, 1);
    place(L, 0, campTent, 0);
  } else {
    place(R, last, campLine, 1);
    place(0, 0, campSauna, 0);
    const extras: Cell[] = [campCabin, campTent, campHammock, campCabin, campTent, campHammock, campTent];
    if (cols * rows >= 24) extras.splice(3, 0, campPetanque, campGarden);
    if (cols * rows >= 32) extras.splice(1, 0, campKitchen, campPond);
    // back to front, spiralling out from the path so the camp fills evenly
    const left = [...free].map((q) => q.split(',').map(Number)).sort((p, q) => p[1] - q[1] || Math.abs(p[0] - L - 0.5) - Math.abs(q[0] - L - 0.5) || p[0] - q[0]);
    const once = new Set<Cell>([campKitchen, campPond, campPetanque, campGarden]);
    const used = new Set<Cell>();
    let n = Math.floor(lot.r(5520) * 3);
    left.forEach(([i, j], k) => {
      let cell = extras[n++ % extras.length];
      while (once.has(cell) && used.has(cell)) cell = extras[n++ % extras.length];
      used.add(cell);
      place(i, j, cell, k + n);
    });
  }
  // low lamps along the path and by the fire
  for (let v = fv + 0.16, i = 0; v < iv1; v += 0.3, i++) {
    const u = i % 2 ? 0.042 : -0.042;
    pole(c, u, Y0 + 0.006, v, 0.03, DARK, 0.004);
    lamp(c, u, Y0 + 0.036, v, 0.013, 0.013, 0.013);
  }
  // shade trees in the back corners, more of them along the back of bigger camps
  const trees = Math.max(2, cols);
  for (let i = 0; i < trees; i++) {
    if (Math.abs(i - (trees - 1) / 2) < 0.6 && trees > 2) continue;
    f.tree(-iu + 0.045 + (i / (trees - 1)) * (2 * iu - 0.09), iv0 + 0.035, 0.44 + 0.1 * lot.r(5530 + (i % 8)), lot.r(5531 + (i % 8)), i % 3 === 1, Y0);
  }
  // shrubs along the inside of the hedge
  detail(f, () => {
    const m = Math.round(hu * 6);
    for (let i = 0; i < m; i++) {
      const u = -iu + 0.05 + (i + lot.r(5521 + (i % 8)) * 0.6) * ((2 * iu - 0.1) / m);
      bush(c, u, Y0, iv0 + 0.012, 0.024, K(c, i % 3 ? '#58964a' : '#d98cb3'));
    }
  });
}
