/**
 * Second wave: 40 more shops, eateries and bars (ids `sf2_*`), registered via COM_SHOPS_FOOD2_CATALOG.
 *
 * Fourteen Age I looks, fourteen Age II looks and twelve Age III looks. Every design has its own massing and
 * signature prop; the helpers below are only parts (walls, shopfront, arches, lathe, tables), never whole buildings.
 *
 * Art rules (tools/catalog700/BRIEF2.md): merged vertex-colour batches only; every emissive vertex is gated on
 * `lot.lit`; daytime glass is `dayGlassTint`; window glow 0.12-0.88, neon 0.9-2.0, steady accents 2.5+; fine props
 * in `detail()`; random salts 5400-5499.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import type { GeoBatch } from '../../geoKit.ts';
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  FLOOR_H,
  awning,
  car,
  chimneyStack,
  detail,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  smokePuffs,
  stripedAwning,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import { dayGlassTint, emitStrut, WARM_LIT, COOL_LIT } from '../world/shared.ts';
import { stratifiedIndex } from '../spatialVariety.ts';
import { doorTrimAt, dressed, winTrim, type WinTrimOpts } from './resTrim.ts';

type F = Lot['f'];

const Y0 = 0.008;
const TAU = Math.PI * 2;
const STEEL = rgb('#6a727c');
const OAK = rgb('#9a6b3f');
const OAK_DARK = rgb('#6b4a2c');
const TRUNK = rgb('#6a4a30');

/** Everything a builder needs from the lot, resolved once (lit is 0 on dark, boarded or burnt lots). */
interface C {
  lot: Lot;
  f: F;
  hu: number;
  hv: number;
  /** 1, 2 or 3 for a 1x1, 2x2 or 3x3 lot. */
  sz: number;
  /** Gentle height factor for one-off landmarks on big lots. */
  k: number;
  lit: number;
  on: boolean;
  boarded: boolean;
  seed: number;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const sz = Math.max(1, Math.min(3, Math.round(Math.min(lot.hu, lot.hv) * 2)));
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    sz,
    k: 1 + (sz - 1) * 0.35,
    lit,
    on: lit > 0,
    boarded,
    seed: lot.tx * prime + lot.ty * 41,
  };
}

/** Weathered colour from a hex string. */
function K(c: C, hex: string): RGB {
  return weatherCol(c.lot, rgb(hex));
}

/** Spatially anti-clustered pick for a prop colour or sub-variant (salts in the 5400 band). */
function sp<T>(c: C, arr: readonly T[], i: number, j = 0, salt = 5450): T {
  return arr[stratifiedIndex(c.lot.tx + i, c.lot.ty + j, arr.length, salt)];
}

/** Paved lot base (top at Y0). */
function ground(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, K(c, hex), 0, Y0);
}

/** Flat patch `dy` above the lot base. Overlapping patches need distinct dy values. */
function patch(c: C, u0: number, v0: number, u1: number, v1: number, hex: string, dy = 0.002): void {
  c.f.flat(c.f.b.s, u0, v0, u1, v1, Y0 + dy, K(c, hex));
}

/** Glazing pane on a wall plane: dark by day, warm (or cool) glow at night, zero when unpowered. */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, base: RGB, e = 0.6, off = 0.004, tint: RGB = WARM_LIT, trim?: WinTrimOpts): void {
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(base, tint, c.on, 0.15), c.on ? e : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off, trim);
}

/** Glass quad with outward winding (domes, roofs, lathes). */
function glassQuad(c: C, a: V3, b: V3, d: V3, e: V3, base: RGB, glow = 0.4): void {
  c.f.quad(c.f.b.g, a, b, d, e, dayGlassTint(base, WARM_LIT, c.on, 0.15), c.on ? glow : 0);
}

/** Emissive solid (lantern, lamp, fire); a dull solid when unpowered. Steady accent band. */
function lamp(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, e = 2.6): void {
  if (c.on) c.f.box(c.f.b.e, u, y, v, su, sy, sv, col, { e });
  else c.f.box(c.f.b.s, u, y, v, su, sy, sv, shade(col, 0.55));
}

/** Neon-band face on a vertical plane (0.9-2.0); dim paint when unpowered. */
function neon(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, col: RGB, e = 1.25, off = 0.01): void {
  if (c.on) c.f.face(c.f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, col, e, off);
  else c.f.face(c.f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, shade(col, 0.5), 0, off);
}

/** Neon tube between two points. */
function tube(c: C, a: V3, b: V3, col: RGB, th = 0.0045, e = 1.3): void {
  if (c.on) emitStrut(c.f, c.f.b.e, a, b, th, col, e);
  else emitStrut(c.f, c.f.b.s, a, b, th, shade(col, 0.5));
}

/** Solid or metal beam between two points. */
function beam(c: C, a: V3, b: V3, th: number, col: RGB, bat: GeoBatch = c.f.b.s): void {
  emitStrut(c.f, bat, a, b, th, col);
}

/** Board on a vertical plane with `n` lit lettering blocks. */
function sign(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, board: RGB, ink: RGB, n: number, off = 0.006, e = 1.15): void {
  c.f.face(c.f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, board, 0, off);
  const m = (t1 - t0) * 0.07;
  const cell = (t1 - t0 - 2 * m) / n;
  const h = y1 - y0;
  for (let i = 0; i < n; i++) {
    const a = t0 + m + i * cell + cell * 0.16;
    neon(c, cu, cv, nu, nv, a, a + cell * 0.68, y0 + h * 0.2, y1 - h * (i % 3 === 1 ? 0.38 : 0.18), ink, e, off + 0.004);
  }
}

/** Front-facing (+v) disc on the plane v. */
function disc(c: C, u: number, y: number, v: number, r: number, col: RGB, seg = 10, bat: GeoBatch = c.f.b.s, e = 0): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU;
    const a1 = ((i + 1) / seg) * TAU;
    c.f.tri(bat, [u, y, v], [u + Math.cos(a0) * r, y + Math.sin(a0) * r, v], [u + Math.cos(a1) * r, y + Math.sin(a1) * r, v], col, e);
  }
}

/** Arched opening on a vertical plane (round or pointed head). `t` is the tangent centre, as in f.face. */
function arch(c: C, cu: number, cv: number, nu: number, nv: number, t: number, y0: number, hw: number, rectH: number, rise: number, col: RGB, o: { pointed?: boolean; off?: number; e?: number; bat?: GeoBatch } = {}): void {
  const f = c.f;
  const bat = o.bat ?? f.b.s;
  const off = o.off ?? 0.004;
  const e = o.e ?? 0;
  const tu = nv, tv = -nu;
  const pt = (a: number, y: number): V3 => [cu + nu * off + tu * (t + a), y, cv + nv * off + tv * (t + a)];
  const ys = y0 + rectH;
  if (rectH > 0.001) f.quad(bat, pt(-hw, y0), pt(hw, y0), pt(hw, ys), pt(-hw, ys), col, e);
  const head: Array<[number, number]> = o.pointed
    ? [[hw, 0], [hw * 0.74, rise * 0.62], [0, rise], [-hw * 0.74, rise * 0.62], [-hw, 0]]
    : Array.from({ length: 7 }, (_, i): [number, number] => [Math.cos((i / 6) * Math.PI) * hw, Math.sin((i / 6) * Math.PI) * rise]);
  for (let i = 0; i + 1 < head.length; i++) f.tri(bat, pt(0, ys), pt(head[i][0], ys + head[i][1]), pt(head[i + 1][0], ys + head[i + 1][1]), col, e);
}

/** Lit arched window: glass by day, glowing at night. */
function archWin(c: C, cu: number, cv: number, nu: number, nv: number, t: number, y0: number, hw: number, rectH: number, rise: number, base: RGB, pointed = false, off = 0.004, e = 0.6): void {
  arch(c, cu, cv, nu, nv, t, y0, hw, rectH, rise, dayGlassTint(base, WARM_LIT, c.on, 0.15), { pointed, off, e: c.on ? e : 0, bat: c.f.b.g });
}

/**
 * Surface of revolution: `prof` is [radius, y] from bottom to top (outward, then over the crown).
 * A radius of 0 closes to a point. `col` may vary by segment and band.
 */
function lathe(c: C, u: number, v: number, prof: ReadonlyArray<readonly [number, number]>, seg: number, col: RGB | ((i: number, j: number) => RGB), bat: GeoBatch = c.f.b.s, a0 = 0, e = 0): void {
  const f = c.f;
  const pt = (i: number, r: number, y: number): V3 => {
    const a = a0 + (i / seg) * TAU;
    return [u + Math.cos(a) * r, y, v + Math.sin(a) * r];
  };
  for (let j = 0; j + 1 < prof.length; j++) {
    const [r0, y0] = prof[j];
    const [r1, y1] = prof[j + 1];
    for (let i = 0; i < seg; i++) {
      const cc = typeof col === 'function' ? col(i, j) : col;
      if (r1 <= 0.0005) f.tri(bat, pt(i + 1, r0, y0), pt(i, r0, y0), [u, y1, v], cc, e);
      else if (r0 <= 0.0005) f.tri(bat, [u, y0, v], pt(i, r1, y1), pt(i + 1, r1, y1), cc, e);
      else f.quad(bat, pt(i + 1, r0, y0), pt(i, r0, y0), pt(i, r1, y1), pt(i + 1, r1, y1), cc, e);
    }
  }
}

/** Double-sided quad (sails, flags, tarps seen from both sides). */
function sheet(c: C, a: V3, b: V3, d: V3, e: V3, col: RGB, bat: GeoBatch = c.f.b.s): void {
  c.f.quad(bat, a, b, d, e, col);
  c.f.quad(bat, e, d, b, a, shade(col, 0.88));
}

/** Double-sided triangle (pennants, fins, tails). */
function flag(c: C, a: V3, b: V3, d: V3, col: RGB): void {
  c.f.tri(c.f.b.s, a, b, d, col);
  c.f.tri(c.f.b.s, d, b, a, shade(col, 0.88));
}

interface WallO {
  wall: RGB;
  trim: RGB;
  win?: RGB;
  top?: RGB;
  gh?: number;
  fh?: number;
  /** The front ground floor is drawn by `shopfront`, so skip its windows. */
  shop?: boolean;
  cornice?: boolean;
  plinth?: RGB | null;
  bay?: number;
  wFrac?: number;
  winH?: number;
  office?: boolean;
  /** Local sides without windows (0 front, 1 right, 2 back, 3 left). */
  blind?: number[];
}

/** Walls with a plinth, window rows and a thin cornice. Returns the top y. */
function walls(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, o: WallO): number {
  const f = c.f;
  const fh = o.fh ?? FLOOR_H;
  const gh = o.gh ?? 0.13;
  const H = gh + (floors - 1) * fh;
  f.rbox(f.b.s, u0, v0, u1, v1, y, H, o.wall, { top: o.top ?? shade(o.wall, 0.8) });
  if (o.plinth !== null) f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y, 0.026, o.plinth ?? shade(o.trim, 0.72));
  const rows: number[] = [];
  for (let i = 0; i < floors - 1; i++) rows.push(y + gh + 0.02 + i * fh);
  for (let d = 0; d < 4; d++) {
    if (o.blind?.includes(d)) continue;
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    if (width < 0.1) continue;
    const wo = {
      bays: Math.max(1, Math.round(width / (o.bay ?? 0.17))),
      wFrac: o.wFrac ?? 0.56,
      winH: o.winH ?? 0.058,
      col: o.win ?? rgb('#47586a'),
      lit: c.lit,
      sill: shade(o.trim, 1.02),
      lintel: null,
      mullion: null,
      office: o.office,
    };
    if (rows.length) windowRows(f, u0, v0, u1, v1, d, rows, c.seed + d * 7, wo);
    if (!(o.shop && d === 0)) windowRows(f, u0, v0, u1, v1, d, [y + 0.04], c.seed + 31 + d, { ...wo, winH: Math.max(0.03, Math.min(wo.winH, gh - 0.075)) });
  }
  if (o.cornice !== false) f.rbox(f.b.s, u0 - 0.011, v0 - 0.011, u1 + 0.011, v1 + 0.011, y + H - 0.026, 0.02, o.trim);
  return y + H;
}

const SHOPFRONT: WinTrimOpts = { noSill: true, noLintel: true, noJambs: true };

/** Ground-floor shopfront on the front (+v) wall plane: bulkhead, glazing, mullions, door, fascia with lettering. */
function shopfront(c: C, u0: number, u1: number, vf: number, y: number, gh: number, frame: RGB, fascia: RGB, ink: RGB | null = null): void {
  const f = c.f;
  const s = f.b.s;
  const span = u1 - u0;
  const n = Math.max(2, Math.round(span / 0.2));
  const cell = span / n;
  const doorI = Math.floor(n / 2);
  const gy0 = y + 0.058;
  const gy1 = y + gh - 0.04;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell;
    const b = a + cell;
    if (i === doorI) {
      f.face(s, 0, vf, 0, 1, a + 0.016, b - 0.016, y + 0.028, gy1 - 0.004, shade(frame, 0.7), 0, 0.005);
      doorTrimAt(f, (a + b) / 2, vf, 0, 1, y + 0.028, cell - 0.032, gy1 - 0.032 - y, shade(frame, 0.7), 0.0042, { hood: false, step: true });
    } else {
      f.face(s, 0, vf, 0, 1, a + 0.008, b - 0.008, y + 0.028, gy0 - 0.002, shade(frame, 0.85), 0, 0.004);
      pane(c, 0, vf, 0, 1, a + 0.008, b - 0.008, gy0, gy1, rgb('#4a6678'), 0.45 + 0.03 * ((i * 37 + c.seed) % 10), 0.004, WARM_LIT, SHOPFRONT);
    }
  }
  for (let i = 0; i <= n; i++) {
    const a = u0 + i * cell;
    f.rbox(s, a - 0.004, vf, a + 0.004, vf + 0.009, y + 0.028, gy1 - y - 0.028, frame);
  }
  f.rbox(s, u0 - 0.004, vf, u1 + 0.004, vf + 0.012, y + gh - 0.036, 0.036, fascia);
  if (ink) {
    const w = span * 0.6, k = 6;
    for (let i = 0; i < k; i++) {
      const a = u0 + span * 0.2 + (i * w) / k;
      neon(c, 0, vf, 0, 1, a + 0.004, a + (w / k) * 0.72, y + gh - 0.029, y + gh - (i % 3 === 1 ? 0.014 : 0.008), ink, 1.1, 0.0155);
    }
  }
}

/** Awning tucked under a shopfront fascia; torn away on boarded lots. */
function shopAwning(c: C, u0: number, u1: number, vf: number, y: number, a: RGB, b: RGB | null = null, depth = 0.07): void {
  if (c.boarded) return;
  const d = Math.min(depth, c.hv - 0.03 - vf);
  if (d < 0.02) return;
  if (b) stripedAwning(c.f, 0, u0, u1, vf + 0.012, y, d, a, b, 0.022);
  else awning(c.f, 0, u0, u1, vf + 0.012, y, d, a, 0.022);
}

// ---- small props -----------------------------------------------------------------------------------------

function crate(c: C, u: number, y: number, v: number, col: RGB, s = 0.028, h = 0.02): void {
  c.f.box(c.f.b.s, u, y, v, s, h, s * 0.78, col, { top: shade(col, 1.12) });
}

function barrel(c: C, u: number, y: number, v: number, r = 0.015, h = 0.032, col: RGB = OAK): void {
  c.f.cyl(c.f.b.s, u, y, v, r, h, col, 8, r, shade(col, 1.15));
  c.f.cyl(c.f.b.m, u, y + h * 0.3, v, r * 1.1, 0.004, STEEL, 8, r * 1.1);
}

function cafeTable(c: C, u: number, y: number, v: number, top: RGB, chair: RGB = OAK_DARK): void {
  const f = c.f;
  f.cyl(f.b.m, u, y, v, 0.003, 0.02, STEEL, 4);
  f.cyl(f.b.s, u, y + 0.02, v, 0.016, 0.004, top, 8);
  f.box(f.b.s, u - 0.027, y, v, 0.011, 0.013, 0.011, chair, { top: shade(chair, 1.2) });
  f.box(f.b.s, u + 0.027, y, v, 0.011, 0.013, 0.011, chair, { top: shade(chair, 1.2) });
}

/** Long trestle table with two benches, running along v. */
function trestle(c: C, u: number, y: number, v0: number, v1: number): void {
  const f = c.f;
  f.rbox(f.b.s, u - 0.02, v0, u + 0.02, v1, y + 0.022, 0.007, rgb('#c99f68'));
  for (const v of [v0 + 0.014, v1 - 0.014]) f.box(f.b.s, u, y, v, 0.028, 0.022, 0.008, OAK_DARK);
  for (const d of [-0.038, 0.038]) f.rbox(f.b.s, u + d - 0.008, v0, u + d + 0.008, v1, y, 0.014, rgb('#8a6440'));
}

function tree(c: C, u: number, y: number, v: number, r: number, leaf: RGB, trunkH = 0.05): void {
  const f = c.f;
  f.cyl(f.b.s, u, y, v, 0.009, trunkH + r * 0.3, TRUNK, 6);
  f.ellipsoid(f.b.s, u, y + trunkH + r * 0.75, v, r, r * 0.85, r, leaf, 7, 4);
}

function planter(c: C, u: number, y: number, v: number, su = 0.04, sv = 0.02, leaf: RGB = rgb('#4f8a3c')): void {
  c.f.box(c.f.b.s, u, y, v, su, 0.016, sv, rgb('#a98563'));
  c.f.box(c.f.b.s, u, y + 0.016, v, su * 0.8, 0.012, sv * 0.78, leaf);
}

/** String of steady bulbs. */
function bulbs(c: C, u0: number, v0: number, u1: number, v1: number, y: number, n: number, col: RGB = rgb('#ffe6a8')): void {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    lamp(c, u0 + (u1 - u0) * t, y - Math.sin(t * Math.PI) * 0.012, v0 + (v1 - v0) * t, 0.007, 0.007, 0.007, col, 2.7);
  }
}

/** Low three-sided railing (front with a gap, left, right) with no overlapping corners. */
function rail(c: C, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, gap = 0.1, h = 0.024): void {
  const s = c.f.b.s;
  const th = 0.006;
  const um = (u0 + u1) / 2;
  if (gap > 0) {
    c.f.rbox(s, u0, v1 - th, um - gap / 2, v1, y, h, col);
    c.f.rbox(s, um + gap / 2, v1 - th, u1, v1, y, h, col);
  } else c.f.rbox(s, u0, v1 - th, u1, v1, y, h, col);
  c.f.rbox(s, u0, v0, u0 + th, v1 - th, y, h, col);
  c.f.rbox(s, u1 - th, v0, u1, v1 - th, y, h, col);
}

/** Pointed boat hull lying along u (deck at y + h), with a flat deck. */
function hull(c: C, u: number, y: number, v: number, len: number, wid: number, h: number, col: RGB, deck: RGB): void {
  const f = c.f;
  const s = f.b.s;
  const a = len / 2, b = wid / 2, m = a * 0.55;
  const top: Array<[number, number]> = [[u + a, v], [u + m, v + b], [u - m, v + b], [u - a, v], [u - m, v - b], [u + m, v - b]];
  const low = top.map(([pu, pv]): [number, number] => [u + (pu - u) * 0.82, v + (pv - v) * 0.6]);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    f.quad(s, [low[j][0], y, low[j][1]], [low[i][0], y, low[i][1]], [top[i][0], y + h, top[i][1]], [top[j][0], y + h, top[j][1]], i % 3 === 1 ? col : shade(col, 0.88));
  }
  for (let i = 1; i < 5; i++) f.tri(s, [top[0][0], y + h, top[0][1]], [top[i + 1][0], y + h, top[i + 1][1]], [top[i][0], y + h, top[i][1]], deck);
}

// ============================================================================
// AGE I (minEra 1)
// ============================================================================

/** Silk Road caravanserai: four arcaded wings round a well court, a tall tiled iwan gate and domed corner turrets. */
function buildCaravanserai(lot: Lot): void {
  const c = mk(lot, 5401);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c2a97c');
  const x = hu * 0.82, z = hv * 0.82, w = Math.min(hu, hv) * 0.24, h = 0.13;
  const wall = K(c, '#d4ac72'), roof = K(c, '#b98d5a'), dark = K(c, '#5c4330'), tile = K(c, '#2f8f98');
  f.rbox(s, -x, -z, x, -z + w, Y0, h, wall, { top: roof });
  f.rbox(s, -x, -z + w, -x + w, z - w, Y0, h, wall, { top: roof });
  f.rbox(s, x - w, -z + w, x, z - w, Y0, h, wall, { top: roof });
  f.rbox(s, -x, z - w, x, z, Y0, h, wall, { top: roof });
  parapet(f, -x + 0.012, -z + 0.012, x - 0.012, z - 0.012, Y0 + h, 0.018, 0.012, K(c, '#e6c58c'));
  const n = 2 * c.sz + 1;
  const bw = (2 * x - 2 * w) / n;
  for (let i = 0; i < n; i++) {
    const t = -x + w + (i + 0.5) * bw;
    arch(c, 0, -z + w, 0, 1, t, Y0 + 0.004, bw * 0.34, 0.056, 0.042, dark, { pointed: true });
    arch(c, -x + w, 0, 1, 0, -(t * (z / x)), Y0 + 0.004, bw * 0.3 * (z / x), 0.056, 0.042, dark, { pointed: true });
    arch(c, x, 0, 1, 0, -(t * (z / x)), Y0 + 0.004, bw * 0.3 * (z / x), 0.056, 0.042, dark, { pointed: true });
    if (Math.abs(t) > hu * 0.3) archWin(c, 0, z, 0, 1, t, Y0 + 0.02, bw * 0.28, 0.046, 0.036, K(c, '#5a4630'), true);
  }
  // tall iwan gate with a turquoise tile frame
  const gw = Math.min(hu * 0.27, 0.34), gh = 0.26 * c.k;
  f.rbox(s, -gw, z - w * 0.6, gw, z + 0.014, Y0, gh, wall, { top: roof });
  f.face(s, 0, z + 0.014, 0, 1, -gw * 0.86, gw * 0.86, Y0 + 0.01, Y0 + gh - 0.02, tile, 0, 0.004);
  arch(c, 0, z + 0.014, 0, 1, 0, Y0 + 0.01, gw * 0.62, gh * 0.48, gh * 0.3, dark, { pointed: true, off: 0.008 });
  archWin(c, 0, z + 0.014, 0, 1, 0, Y0 + 0.012, gw * 0.3, gh * 0.3, gh * 0.18, K(c, '#8a5a30'), true, 0.012, 0.75);
  f.rbox(s, -gw - 0.012, z - w * 0.6 - 0.012, gw + 0.012, z + 0.024, Y0 + gh, 0.02, K(c, '#e6c58c'));
  for (const sx of [-1, 1]) lamp(c, sx * gw * 0.74, Y0 + gh * 0.34, z + 0.028, 0.016, 0.028, 0.012, rgb('#ffb050'), 2.6);
  // domed corner turrets
  const r = Math.min(hu, hv) * 0.11;
  for (const du of [-1, 1]) {
    for (const dv of [-1, 1]) {
      const tu = du * (x - r * 0.4), tv = dv * (z - r * 0.4);
      f.cyl(s, tu, Y0, tv, r, h + 0.055, K(c, '#c79c64'), 8, r, roof);
      lathe(c, tu, tv, [[r * 0.9, Y0 + h + 0.055], [r * 0.82, Y0 + h + 0.085], [r * 0.5, Y0 + h + 0.115], [0, Y0 + h + 0.135]], 8, tile);
    }
  }
  // court: paving, well, bales, camels and a striped awning stall
  patch(c, -x + w, -z + w, x - w, z - w, '#ad9468', 0.004);
  f.cyl(s, 0, Y0 + 0.004, 0, 0.045, 0.028, K(c, '#9a9084'), 8, 0.045, K(c, '#2c4a5a'));
  const BALE = [rgb('#b8463a'), rgb('#c9a24a'), rgb('#4a7a9a'), rgb('#8a5a7a'), rgb('#7a8a48')];
  detail(f, () => {
    const inX = x - w - 0.05, inZ = z - w - 0.05;
    for (let i = 0; i < 4 * c.sz; i++) {
      const bu = -inX + ((i % (2 * c.sz)) / Math.max(1, 2 * c.sz - 1)) * 2 * inX;
      const bv = i < 2 * c.sz ? -inZ : inZ * 0.55;
      crate(c, bu, Y0 + 0.004, bv, sp(c, BALE, i), 0.04, 0.028);
      if (i % 3 === 0) crate(c, bu, Y0 + 0.032, bv, sp(c, BALE, i + 2), 0.028, 0.02);
    }
    for (let i = 0; i < c.sz; i++) {
      const cu = -inX * 0.5 + i * inX * 0.55, cv = inZ * 0.05 + (i % 2) * 0.08;
      const fur = K(c, '#b98a55');
      f.box(s, cu, Y0 + 0.028, cv, 0.06, 0.026, 0.026, fur);
      f.ellipsoid(s, cu - 0.004, Y0 + 0.058, cv, 0.018, 0.016, 0.014, fur, 6, 4);
      f.box(s, cu + 0.036, Y0 + 0.048, cv, 0.01, 0.034, 0.01, fur);
      f.box(s, cu + 0.046, Y0 + 0.078, cv, 0.022, 0.012, 0.012, fur);
      for (const du of [-0.022, 0.022]) f.box(s, cu + du, Y0 + 0.004, cv, 0.008, 0.024, 0.022, shade(fur, 0.8));
    }
  });
}

/** Pueblo trading post: three stepped adobe terraces with roof beams, ladders, red chile strings and a brush ramada. */
function buildAdobeTradingPost(lot: Lot): void {
  const c = mk(lot, 5402);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c9a374');
  const u0 = -hu * 0.82, u1 = hu * 0.78, v0 = -hv * 0.82;
  const clay = [K(c, '#c4754a'), K(c, '#cf8456'), K(c, '#b86c45')];
  const lip = K(c, '#e0a878'), wood = K(c, '#6b4a2c'), dark = K(c, '#4a3020');
  const steps: Array<[number, number, number, number, number]> = [
    [u0, v0, u1, hv * 0.16, 0.13],
    [u0 + hu * 0.08, v0 + hv * 0.04, hu * 0.34, -hv * 0.14, 0.11],
    [u0 + hu * 0.16, v0 + hv * 0.08, -hu * 0.12, -hv * 0.42, 0.095],
  ];
  let y = Y0;
  steps.forEach(([a, b, d, e, h], i) => {
    f.rbox(s, a, b, d, e, y, h, clay[i], { top: shade(clay[i], 0.82) });
    parapet(f, a, b, d, e, y + h, 0.02, 0.018, lip);
    const nv = Math.max(3, Math.round((d - a) / 0.13));
    for (let k = 0; k < nv; k++) f.box(s, a + ((k + 0.5) * (d - a)) / nv, y + h - 0.03, e + 0.014, 0.016, 0.016, 0.03, wood);
    const nw = Math.max(1, Math.round((d - a) / 0.3));
    for (let k = 0; k < nw; k++) {
      const t = a + ((k + 0.5) * (d - a)) / nw;
      if (i === 0 && k === Math.floor(nw / 2)) {
        f.face(s, 0, e, 0, 1, t - 0.032, t + 0.032, y + 0.004, y + 0.09, dark, 0, 0.004);
        f.face(s, 0, e, 0, 1, t - 0.042, t + 0.042, y + 0.09, y + 0.102, wood, 0, 0.006);
      } else {
        pane(c, 0, e, 0, 1, t - 0.026, t + 0.026, y + 0.034, y + h - 0.042, rgb('#4a5a66'), 0.55, 0.004);
      }
    }
    y += h;
  });
  // side windows of the ground terrace
  pane(c, u1, 0, 1, 0, hv * 0.14, hv * 0.3, Y0 + 0.04, Y0 + 0.085, rgb('#4a5a66'), 0.5, 0.004);
  // ladders leaning on the two upper terraces
  const ladder = (lu: number, lv: number, ly: number, h: number): void => {
    for (const d of [-0.022, 0.022]) beam(c, [lu + d, ly, lv + 0.075], [lu + d, ly + h + 0.045, lv + 0.012], 0.004, wood);
    detail(f, () => {
      for (let k = 1; k < 6; k++) {
        const t = k / 6.5;
        f.box(s, lu, ly + (h + 0.045) * t, lv + 0.075 - 0.063 * t, 0.04, 0.005, 0.006, wood);
      }
    });
  };
  ladder(hu * 0.14, -hv * 0.14, Y0 + 0.13, 0.11);
  ladder(-hu * 0.42, -hv * 0.42, Y0 + 0.24, 0.095);
  chimneyStack(f, -hu * 0.5, v0 + hv * 0.14, y, 0.04, K(c, '#a8603e'), 0.05, c.on);
  // ramada of poles and brush in front of the door
  const rv0 = hv * 0.22, rv1 = hv * 0.62, ru0 = -hu * 0.7, ru1 = hu * 0.12;
  for (const pu of [ru0, (ru0 + ru1) / 2, ru1]) f.box(s, pu, Y0, rv1, 0.016, 0.11, 0.016, wood);
  for (const pu of [ru0, ru1]) f.box(s, pu, Y0, rv0, 0.016, 0.11, 0.016, wood);
  const nb = Math.max(6, Math.round((ru1 - ru0) / 0.075));
  for (let k = 0; k < nb; k++) {
    const a = ru0 - 0.015 + (k * (ru1 - ru0 + 0.03)) / nb;
    f.rbox(s, a, rv0 - 0.02, a + ((ru1 - ru0 + 0.03) / nb) * 0.66, rv1 + 0.02, Y0 + 0.11, 0.012, sp(c, [K(c, '#9a7c44'), K(c, '#a88a4c'), K(c, '#8a6e3c')], k));
  }
  const POT = [rgb('#c8643a'), rgb('#8f4a30'), rgb('#d8a060'), rgb('#3f7a80')];
  detail(f, () => {
    for (let i = 0; i < 3 * c.sz; i++) {
      const u = ru0 + 0.05 + (i * (ru1 - ru0 - 0.1)) / Math.max(1, 3 * c.sz - 1);
      for (let k = 0; k < 3; k++) f.ellipsoid(s, u, Y0 + 0.095 - k * 0.018, rv1 + 0.016, 0.01 - k * 0.0015, 0.012, 0.01, rgb('#b8261e'), 5, 3);
      crate(c, u, Y0, rv0 + 0.09, sp(c, [rgb('#e0a030'), rgb('#9a3a2a'), rgb('#6a8a38')], i), 0.036, 0.022);
    }
    for (let i = 0; i < 4 + c.sz; i++) {
      const u = hu * 0.28 + (i % 3) * 0.055 * c.sz, v = hv * 0.36 + Math.floor(i / 3) * 0.085;
      const col = sp(c, POT, i, 1);
      lathe(c, u, v, [[0.012, Y0], [0.026, Y0 + 0.022], [0.012, Y0 + 0.042], [0.016, Y0 + 0.05], [0, Y0 + 0.05]], 7, col);
    }
  });
  lamp(c, hu * 0.16, Y0 + 0.07, hv * 0.16 + 0.014, 0.018, 0.022, 0.012, rgb('#ffb050'), 2.6);
}

/** Steppe tea camp: one great felt yurt and two small ones with painted doors, a smoking samovar and prayer flags. */
function buildYurtTeaCamp(lot: Lot): void {
  const c = mk(lot, 5403);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#9aa066');
  patch(c, -hu * 0.8, -hv * 0.1, hu * 0.8, hv * 0.85, '#b3a272', 0.003);
  const felt = K(c, '#efe8d6'), roof = K(c, '#dcd1b4'), red = K(c, '#b3402e'), blue = K(c, '#2e5f8c');
  const yurt = (u: number, v: number, r: number, h: number, band: RGB, door: boolean): void => {
    lathe(c, u, v, [[r, Y0], [r, Y0 + h]], 12, felt);
    lathe(c, u, v, [[r * 1.02, Y0 + h * 0.66], [r * 1.02, Y0 + h * 0.86]], 12, band);
    lathe(c, u, v, [[r * 1.08, Y0 + h], [r * 0.74, Y0 + h * 1.42], [r * 0.24, Y0 + h * 1.78]], 12, (i) => (i % 2 ? roof : shade(roof, 0.93)));
    lathe(c, u, v, [[r * 0.24, Y0 + h * 1.78], [r * 0.2, Y0 + h * 1.95], [0, Y0 + h * 2.02]], 8, band);
    if (door) {
      const z = v + r * 1.01;
      f.rbox(s, u - r * 0.26, v + r * 0.86, u + r * 0.26, z + 0.016, Y0, h * 0.86, red, { top: shade(red, 0.8) });
      f.face(s, 0, z + 0.016, 0, 1, u - r * 0.2, u + r * 0.2, Y0 + 0.006, Y0 + h * 0.74, blue, 0, 0.004);
      pane(c, 0, z + 0.016, 0, 1, u - r * 0.1, u + r * 0.1, Y0 + h * 0.34, Y0 + h * 0.62, rgb('#8a6030'), 0.75, 0.008);
      lamp(c, u + r * 0.36, Y0 + h * 0.5, z + 0.008, 0.016, 0.026, 0.016, rgb('#ffb050'), 2.6);
    }
  };
  const R = Math.min(hu, hv) * 0.4;
  yurt(-hu * 0.24, -hv * 0.28, R, 0.12 * c.k, red, true);
  yurt(hu * 0.52, -hv * 0.5, R * 0.62, 0.09 * c.k, blue, true);
  yurt(hu * 0.54, hv * 0.24, R * 0.54, 0.08 * c.k, K(c, '#c99a2e'), true);
  if (c.sz >= 2) yurt(-hu * 0.66, hv * 0.3, R * 0.42, 0.08 * c.k, blue, true);
  if (c.sz >= 3) yurt(-hu * 0.1, hv * 0.62, R * 0.3, 0.075, red, false);
  // samovar stand with steam
  const su = hu * 0.1, sv = hv * 0.42;
  f.box(s, su, Y0, sv, 0.07, 0.03, 0.05, OAK_DARK, { top: OAK });
  lathe(c, su, sv, [[0.014, Y0 + 0.03], [0.026, Y0 + 0.052], [0.02, Y0 + 0.09], [0.008, Y0 + 0.104], [0, Y0 + 0.11]], 8, K(c, '#d8a23c'), f.b.m);
  if (c.on) smokePuffs(f, su, Y0 + 0.12, sv, 0.016, 3, rgb('#eceae4'), 6, 3);
  // prayer flags
  const FL = [rgb('#2c63c4'), rgb('#f2efe6'), rgb('#c8412f'), rgb('#3f8a48'), rgb('#e8c23c')];
  const p0: V3 = [-hu * 0.86, Y0 + 0.17, hv * 0.72], p1: V3 = [hu * 0.82, Y0 + 0.17, hv * 0.72];
  f.box(s, p0[0], Y0, p0[2], 0.01, 0.175, 0.01, OAK_DARK);
  f.box(s, p1[0], Y0, p1[2], 0.01, 0.175, 0.01, OAK_DARK);
  detail(f, () => {
    beam(c, p0, p1, 0.0018, OAK_DARK);
    const n = 9 + 5 * c.sz;
    for (let i = 0; i < n; i++) {
      const a = p0[0] + ((i + 0.2) / n) * (p1[0] - p0[0]);
      const b = a + (0.62 / n) * (p1[0] - p0[0]);
      sheet(c, [a, Y0 + 0.135, p0[2]], [b, Y0 + 0.135, p0[2]], [b, Y0 + 0.168, p0[2]], [a, Y0 + 0.168, p0[2]], sp(c, FL, i));
    }
    for (let i = 0; i < 2 + c.sz; i++) {
      const u = -hu * 0.62 + i * 0.17 * c.sz, v = hv * 0.5;
      if (Math.abs(u) > hu - 0.1) continue;
      patch(c, u - 0.05, v - 0.04, u + 0.05, v + 0.04, i % 2 ? '#a8443a' : '#3a5a80', 0.006 + i * 0.0007 * 3);
      f.box(s, u, Y0 + 0.012, v, 0.04, 0.016, 0.03, OAK, { top: rgb('#e8dcc0') });
    }
  });
}

/** Stilted harbour fish market: a plank pier over water, a blue-tarp shed, a giant silver fish sign, nets and boats. */
function buildStiltFishMarket(lot: Lot): void {
  const c = mk(lot, 5404);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a89c84');
  patch(c, -hu * 0.94, -hv * 0.06, hu * 0.94, hv * 0.94, '#3a7590', 0.003);
  const wood = K(c, '#8a6a46'), plank = K(c, '#b3905f'), tarp = K(c, '#2a78c0');
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.8, dv1 = hv * 0.44, deck = 0.06;
  for (let i = 0; i <= 3 * c.sz; i++) {
    const u = u0 + 0.02 + (i * (u1 - u0 - 0.04)) / (3 * c.sz);
    for (const v of [hv * 0.1, dv1 - 0.015]) f.cyl(s, u, Y0, v, 0.012, deck - Y0 + 0.002, OAK_DARK, 6);
  }
  f.rbox(s, u0, v0, u1, dv1, deck - 0.012, 0.022, wood, { top: plank });
  f.rbox(s, u0 + 0.02, v0 + 0.02, u1 - 0.02, -hv * 0.04, Y0, deck - 0.02, K(c, '#7a7468'));
  // shed: back wall, open front on posts, mono-pitch blue tarp roof
  const top = deck + 0.01;
  f.rbox(s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v0 + 0.07, top, 0.2, K(c, '#e4dccb'));
  const fv = -hv * 0.08;
  const np = 2 * c.sz + 2;
  for (let i = 0; i < np; i++) {
    const u = u0 + 0.04 + (i * (u1 - u0 - 0.08)) / (np - 1);
    f.box(s, u, top, fv, 0.018, 0.14, 0.018, OAK_DARK);
  }
  const nt = 4 * c.sz + 2;
  for (let i = 0; i < nt; i++) {
    const a = u0 + 0.01 + (i * (u1 - u0 - 0.02)) / nt, b = a + (u1 - u0 - 0.02) / nt;
    sheet(c, [a, top + 0.135, fv + 0.07], [b, top + 0.135, fv + 0.07], [b, top + 0.212, v0 + 0.03], [a, top + 0.212, v0 + 0.03], i % 2 ? tarp : K(c, '#3f95d4'));
  }
  // counters of ice and fish, lit hatches
  const FISH = [rgb('#c9d4dc'), rgb('#e0705a'), rgb('#8fa8b8'), rgb('#d9b060')];
  for (let i = 0; i < 2 * c.sz + 1; i++) {
    const u = u0 + 0.12 + (i * (u1 - u0 - 0.24)) / (2 * c.sz);
    f.box(s, u, top, fv - 0.055, 0.1, 0.04, 0.05, wood, { top: K(c, '#dcecf2') });
    pane(c, 0, v0 + 0.07, 0, 1, u - 0.04, u + 0.04, top + 0.06, top + 0.105, rgb('#4a6a78'), 0.65, 0.004);
    lamp(c, u, top + 0.112, fv - 0.04, 0.016, 0.014, 0.016, rgb('#ffe2a0'), 2.6);
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.ellipsoid(s, u - 0.033 + k * 0.022, top + 0.046, fv - 0.055 + ((k % 2) - 0.5) * 0.016, 0.008, 0.007, 0.02, sp(c, FISH, i, k), 5, 3);
    });
  }
  // the giant fish on two posts above the back of the roof
  const fy = 0.42 * c.k, fz = v0 + 0.05, fl = hu * 0.36;
  for (const d of [-0.45, 0.45]) f.box(f.b.m, d * fl, top + 0.2, fz, 0.012, fy - top - 0.2, 0.012, STEEL);
  const silver = K(c, '#b9cfe0');
  f.ellipsoid(s, 0, fy + 0.035, fz, fl, fl * 0.3, 0.045, silver, 12, 6);
  flag(c, [-fl * 0.86, fy + 0.035, fz], [-fl * 1.45, fy + 0.035 + fl * 0.34, fz], [-fl * 1.45, fy + 0.035 - fl * 0.26, fz], K(c, '#6f93b4'));
  flag(c, [-fl * 0.2, fy + 0.035 + fl * 0.26, fz], [-fl * 0.45, fy + 0.035 + fl * 0.56, fz], [fl * 0.22, fy + 0.035 + fl * 0.24, fz], K(c, '#6f93b4'));
  disc(c, fl * 0.62, fy + 0.05, fz + 0.046, 0.016, rgb('#f8f6ee'), 8);
  disc(c, fl * 0.64, fy + 0.05, fz + 0.05, 0.007, rgb('#1c232c'), 6);
  lamp(c, 0, fy - 0.035, fz + 0.03, 0.05, 0.012, 0.012, rgb('#7fe0ff'), 2.7);
  // boats and net racks
  hull(c, -hu * 0.42, Y0 + 0.004, hv * 0.7, hu * 0.56, 0.11, 0.045, K(c, '#c8412f'), K(c, '#d9b98a'));
  hull(c, hu * 0.46, Y0 + 0.004, hv * 0.64, hu * 0.46, 0.1, 0.04, K(c, '#2f8a78'), K(c, '#d9b98a'));
  detail(f, () => {
    for (const u of [u0 + 0.06, u1 - 0.2]) {
      f.box(s, u, deck + 0.01, hv * 0.3, 0.01, 0.1, 0.01, OAK_DARK);
      f.box(s, u + 0.14, deck + 0.01, hv * 0.3, 0.01, 0.1, 0.01, OAK_DARK);
      beam(c, [u, deck + 0.11, hv * 0.3], [u + 0.14, deck + 0.11, hv * 0.3], 0.004, OAK_DARK);
      for (let k = 1; k < 7; k++) beam(c, [u + k * 0.02, deck + 0.108, hv * 0.3], [u + k * 0.02 - 0.012, deck + 0.04, hv * 0.3], 0.0015, rgb('#6a8a80'));
    }
    for (let i = 0; i < 2 + c.sz; i++) barrel(c, -hu * 0.2 + i * 0.05, deck + 0.01, hv * 0.34, 0.017, 0.034);
  });
}

/** Windmill bakery: a tapering stone tower with four canvas sails beside a tiled bake shop with flour sacks. */
function buildWindmillBakery(lot: Lot): void {
  const c = mk(lot, 5405);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b7ab8c');
  const stone = K(c, '#e3d8c0'), cap = K(c, '#74503a'), trim = K(c, '#f4ead4');
  const tu = -hu * 0.36, tv = -hv * 0.26, r = Math.min(hu, hv) * 0.36, th = 0.36 * c.k;
  lathe(c, tu, tv, [[r, Y0], [r * 0.86, Y0 + th * 0.4], [r * 0.64, Y0 + th]], 12, (i) => (i % 2 ? stone : shade(stone, 0.95)));
  lathe(c, tu, tv, [[r * 0.72, Y0 + th], [r * 0.6, Y0 + th + 0.07], [r * 0.3, Y0 + th + 0.12], [0, Y0 + th + 0.14]], 12, cap);
  f.face(s, 0, tv + r, 0, 1, tu - r * 0.22, tu + r * 0.22, Y0 + 0.004, Y0 + 0.1, K(c, '#74503a'), 0, 0.004);
  pane(c, 0, tv + r * 0.82, 0, 1, tu - r * 0.14, tu + r * 0.14, Y0 + th * 0.52, Y0 + th * 0.68, rgb('#4a5a6a'), 0.6, 0.006);
  // sails: four arms in an X on the front of the cap
  const hy = Y0 + th * 0.93, sz = tv + r * 0.86;
  const L = Math.min(hu * 0.62, hv * 0.62, th * 0.82);
  beam(c, [tu, hy, tv + r * 0.4], [tu, hy, sz + 0.012], 0.014, OAK_DARK);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2 + 0.12;
    const dx = Math.cos(a), dy = Math.sin(a);
    const z = sz + 0.008 + k * 0.0015;
    const at = (d: number, off: number): V3 => [tu + dx * d - dy * off, hy + dy * d + dx * off, z];
    beam(c, at(0.01, 0), at(L, 0), 0.006, OAK_DARK);
    sheet(c, at(L * 0.24, 0.008), at(L * 0.98, 0.008), at(L * 0.98, L * 0.24), at(L * 0.24, L * 0.24), K(c, '#f1e8cf'));
    detail(f, () => {
      for (let i = 1; i < 5; i++) beam(c, at(L * (0.24 + i * 0.15), 0.008), at(L * (0.24 + i * 0.15), L * 0.24), 0.0022, OAK);
    });
  }
  // bake shop
  const u0 = hu * 0.06, u1 = hu * 0.82, v0 = -hv * 0.72, v1 = hv * 0.14;
  const wall = K(c, '#e8b878');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall, trim, shop: true });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.13, K(c, '#6b4028'), K(c, '#8c3a2a'), rgb('#ffe3a0'));
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0 + 0.072, K(c, '#d9942e'), K(c, '#fbf2dc'));
  pitchedRoof(f, u0, v0, u1, v1, top, 0.13, K(c, '#b4533a'), { kind: 'gable', ridgeU: true, overhang: 0.024, gableWall: wall, trim });
  chimneyStack(f, u1 - 0.1, v0 + 0.12, top + 0.04, 0.09, K(c, '#9a4a38'), 0.05, c.on);
  // oven mouth glow, sacks, bread racks
  lamp(c, u1 - 0.06, Y0 + 0.02, v1 + 0.016, 0.026, 0.02, 0.008, rgb('#ff8a30'), 2.6);
  detail(f, () => {
    for (let i = 0; i < 3 + 2 * c.sz; i++) {
      const u = -hu * 0.74 + (i % 4) * 0.065, v = hv * 0.42 + Math.floor(i / 4) * 0.09;
      f.ellipsoid(s, u, Y0 + 0.024, v, 0.028, 0.028, 0.022, K(c, '#efe4c8'), 7, 4);
      f.box(s, u, Y0 + 0.048, v, 0.012, 0.012, 0.012, K(c, '#c9b48a'));
    }
    for (let j = 0; j < c.sz; j++) {
      const v = v1 + 0.14 + j * 0.1;
      if (v > hv - 0.07) break;
      f.rbox(s, u0 + 0.04, v - 0.022, u1 - 0.08, v + 0.022, Y0, 0.03, K(c, '#7a5a3c'));
      for (let i = 0; i < 5; i++) f.ellipsoid(s, u0 + 0.08 + (i * (u1 - u0 - 0.16)) / 4.4, Y0 + 0.04, v, 0.015, 0.012, 0.018, sp(c, [rgb('#d9a050'), rgb('#c07a34'), rgb('#e8bc6c')], i, j), 6, 3);
    }
    tree(c, hu * 0.72, Y0, hv * 0.68, 0.075, K(c, '#5a9440'), 0.05);
  });
}

/** Hillside wine cellar: a grassy barrel mound with a stone front, lit arched cellar doors and rows of staked vines. */
function buildMoundCellar(lot: Lot): void {
  const c = mk(lot, 5406);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a7a27a');
  const turf = K(c, '#6c9444'), stone = K(c, '#c3b496'), dark = K(c, '#54402c');
  const x = hu * 0.82, v0 = -hv * 0.86, v1 = -hv * 0.04, rise = 0.27 * c.k;
  f.barrelV(s, -x, x, v0, v1, Y0, rise, turf, 10, 0, K(c, '#5c8038'));
  // stone front wall standing proud of the mound mouth, with a stepped crown
  f.rbox(s, -x * 0.74, v1 - 0.02, x * 0.74, v1 + 0.03, Y0, rise * 0.64, stone);
  f.rbox(s, -x * 0.4, v1 - 0.02, x * 0.4, v1 + 0.03, Y0 + rise * 0.64, rise * 0.48, stone);
  f.rbox(s, -x * 0.74 - 0.012, v1 - 0.03, x * 0.74 + 0.012, v1 + 0.042, Y0 + rise * 0.64 - 0.008, 0.016, K(c, '#e2d6ba'));
  f.rbox(s, -x * 0.4 - 0.012, v1 - 0.03, x * 0.4 + 0.012, v1 + 0.042, Y0 + rise * 1.12, 0.016, K(c, '#e2d6ba'));
  const nd = 2 * c.sz + 1;
  const bw = (x * 1.42) / nd;
  for (let i = 0; i < nd; i++) {
    const t = -x * 0.71 + (i + 0.5) * bw;
    arch(c, 0, v1 + 0.03, 0, 1, t, Y0 + 0.004, Math.min(0.075, bw * 0.4), rise * 0.26, rise * 0.22, dark);
    archWin(c, 0, v1 + 0.03, 0, 1, t, Y0 + 0.01, Math.min(0.05, bw * 0.27), rise * 0.2, rise * 0.17, K(c, '#7a5030'), false, 0.008, 0.75);
  }
  sign(c, 0, v1 + 0.03, 0, 1, -x * 0.24, x * 0.24, Y0 + rise * 0.76, Y0 + rise * 0.98, K(c, '#5c2838'), rgb('#ffd98a'), 6, 0.006, 1.1);
  for (const sx of [-1, 1]) lamp(c, sx * x * 0.66, Y0 + rise * 0.42, v1 + 0.042, 0.018, 0.03, 0.016, rgb('#ffb050'), 2.6);
  // vent chimney on the mound
  f.box(s, -x * 0.4, Y0 + rise * 0.6, v0 + (v1 - v0) * 0.4, 0.05, rise * 0.55, 0.05, stone, { top: dark });
  // vine rows, barrels and a tasting table
  const rows = 2 + 2 * c.sz;
  for (let i = 0; i < rows; i++) {
    const u = -hu * 0.84 + (i * hu * 1.68) / (rows - 1);
    if (Math.abs(u) < hu * 0.17) continue;
    f.rbox(s, u - 0.016, hv * 0.3, u + 0.016, hv * 0.86, Y0 + 0.022, 0.034, sp(c, [K(c, '#4f7c34'), K(c, '#5c8a38'), K(c, '#466e30')], i));
    detail(f, () => {
      for (let k = 0; k < 4; k++) {
        const v = hv * 0.31 + k * hv * 0.175;
        f.box(s, u, Y0, v, 0.008, 0.07, 0.008, OAK_DARK);
        f.ellipsoid(s, u + 0.017, Y0 + 0.034, v + 0.03, 0.01, 0.014, 0.01, rgb('#5a2a6a'), 5, 3);
      }
    });
  }
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) barrel(c, -x * 0.62 + i * 0.05, Y0, v1 + 0.095, 0.022, 0.044);
    barrel(c, -x * 0.595, Y0 + 0.044, v1 + 0.095, 0.02, 0.04);
  });
  cafeTable(c, hu * 0.02, Y0, hv * 0.52, K(c, '#e8dcc0'));
  cafeTable(c, x * 0.5, Y0, v1 + 0.11, K(c, '#e8dcc0'));
}

/** Kentish oast house inn: two round red-brick kilns with white wind cowls beside a weatherboard barn and hop poles. */
function buildOastHouseInn(lot: Lot): void {
  const c = mk(lot, 5407);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#aca187');
  const brick = K(c, '#a8462f'), tile = K(c, '#8c4630'), white = K(c, '#f1ede2');
  const r = Math.min(hu * 0.24, hv * 0.26), kh = 0.2 * c.k;
  for (let i = 0; i < 2; i++) {
    const u = -hu * 0.55 + i * r * 2.12, v = -hv * 0.5;
    lathe(c, u, v, [[r, Y0], [r, Y0 + kh]], 12, brick);
    lathe(c, u, v, [[r * 1.04, Y0 + kh], [r * 0.2, Y0 + kh + r * 1.5]], 12, (k) => (k % 2 ? tile : shade(tile, 0.92)));
    const cy = Y0 + kh + r * 1.5;
    lathe(c, u, v, [[r * 0.2, cy], [r * 0.27, cy + r * 0.24], [r * 0.14, cy + r * 0.5], [0, cy + r * 0.56]], 8, white);
    sheet(c, [u + r * 0.16, cy + r * 0.34, v], [u + r * 0.62, cy + r * 0.24, v + 0.001], [u + r * 0.62, cy + r * 0.5, v + 0.001], [u + r * 0.16, cy + r * 0.42, v], white);
    archWin(c, 0, v + r * 0.97, 0, 1, u, Y0 + kh * 0.3, r * 0.18, kh * 0.2, r * 0.18, rgb('#4a5a6a'), false, 0.006);
  }
  // weatherboard barn with half-hipped roof
  const u0 = -hu * 0.34, u1 = hu * 0.82, v0 = -hv * 0.3 + 0.06, v1 = hv * 0.26;
  const board = K(c, '#e8e0ce');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: board, trim: K(c, '#3f3a34'), shop: true });
  detail(f, () => {
    for (let k = 1; k < 9; k++) f.face(s, u1, 0, 1, 0, -v1 + 0.008, -v0 - 0.008, Y0 + k * 0.026 - 0.001, Y0 + k * 0.026 + 0.001, K(c, '#c4bba6'), 0, 0.002);
  });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, K(c, '#2f4a3a'), K(c, '#2f4a3a'), rgb('#ffd878'));
  pitchedRoof(f, u0, v0, u1, v1, top, 0.14, tile, { kind: 'clipped_gable', ridgeU: true, overhang: 0.024, gableWall: board, trim: white });
  chimneyStack(f, u1 - 0.12, (v0 + v1) / 2, top + 0.11, 0.07, brick, 0.05, c.on);
  lamp(c, u0 + 0.04, Y0 + 0.14, v1 + 0.022, 0.018, 0.026, 0.016, rgb('#ffb050'), 2.6);
  // hop garden poles with strings, tables and barrels
  const np = 2 + 2 * c.sz;
  for (let i = 0; i < np; i++) {
    const u = -hu * 0.84 + (i * hu * 0.7) / (np - 1);
    for (const v of [hv * 0.4, hv * 0.8]) f.box(s, u, Y0, v, 0.011, 0.15, 0.011, OAK_DARK);
    beam(c, [u, Y0 + 0.148, hv * 0.4], [u, Y0 + 0.148, hv * 0.8], 0.003, OAK_DARK);
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.ellipsoid(s, u, Y0 + 0.04 + (k % 3) * 0.035, hv * 0.46 + k * hv * 0.095, 0.02, 0.03, 0.02, sp(c, [K(c, '#6a9a3a'), K(c, '#8ab04a')], k, i), 6, 3);
    });
  }
  for (let i = 0; i < c.sz; i++) cafeTable(c, hu * 0.16 + i * hu * 0.2, Y0, hv * 0.62, K(c, '#e8dcc0'));
  detail(f, () => {
    for (let i = 0; i < 3; i++) barrel(c, hu * 0.62 + i * 0.042, Y0, hv * 0.4, 0.019, 0.04);
    barrel(c, hu * 0.641, Y0 + 0.04, hv * 0.4, 0.017, 0.036);
  });
}
/** Gatehouse tavern: twin drum towers with tall cone roofs flanking a lit archway under a crenellated bridge room. */
function buildGatehouseTavern(lot: Lot): void {
  const c = mk(lot, 5408);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a49e8e');
  const stone = K(c, '#bcb3a0'), trim = K(c, '#ddd5c2'), roof = K(c, '#3f6486'), dark = K(c, '#3c342c');
  const r = Math.min(hu * 0.26, hv * 0.36), th = 0.34 * c.k, tx = hu * 0.82 - r, tv = -hv * 0.12;
  for (const sx of [-1, 1]) {
    const u = sx * tx;
    lathe(c, u, tv, [[r, Y0], [r * 0.94, Y0 + th]], 12, (i) => (i % 2 ? stone : shade(stone, 0.93)));
    lathe(c, u, tv, [[r * 0.94, Y0 + th - 0.012], [r * 1.07, Y0 + th + 0.012], [r * 1.07, Y0 + th + 0.04], [r * 0.9, Y0 + th + 0.04]], 12, trim);
    lathe(c, u, tv, [[r * 0.98, Y0 + th + 0.035], [r * 0.5, Y0 + th + 0.035 + r * 0.95], [0, Y0 + th + 0.035 + r * 1.75]], 12, (i) => (i % 2 ? roof : shade(roof, 0.9)));
    const tip = Y0 + th + 0.035 + r * 1.75;
    f.box(f.b.m, u, tip - 0.01, tv, 0.006, 0.07, 0.006, STEEL);
    flag(c, [u + 0.003, tip + 0.06, tv], [u + 0.003, tip + 0.03, tv], [u + 0.065, tip + 0.045, tv], K(c, sx < 0 ? '#b8362e' : '#d8a22e'));
    for (const y of [Y0 + th * 0.3, Y0 + th * 0.66]) archWin(c, 0, tv + r * 0.99, 0, 1, u, y, r * 0.17, th * 0.1, r * 0.17, rgb('#4a5a6a'), false, 0.006);
  }
  // bridge range over the gate
  const bx = tx - r * 0.66, bz0 = tv - r * 0.62, bz1 = tv + r * 0.42, bh = th * 0.86;
  f.rbox(s, -bx, bz0, bx, bz1, Y0, bh, stone, { top: K(c, '#8a8272') });
  arch(c, 0, bz1, 0, 1, 0, Y0 + 0.004, bx * 0.54, bh * 0.3, bh * 0.22, dark);
  archWin(c, 0, bz1, 0, 1, 0, Y0 + 0.008, bx * 0.38, bh * 0.24, bh * 0.16, K(c, '#8a5828'), false, 0.008, 0.8);
  for (let k = 0; k < 4; k++) f.face(s, 0, bz1, 0, 1, -bx * 0.3 + k * bx * 0.2 - 0.003, -bx * 0.3 + k * bx * 0.2 + 0.003, Y0 + bh * 0.3, Y0 + bh * 0.55, dark, 0, 0.012);
  const nw = Math.max(2, Math.round((2 * bx) / 0.17));
  for (let i = 0; i < nw; i++) {
    const t = -bx + ((i + 0.5) * 2 * bx) / nw;
    pane(c, 0, bz1, 0, 1, t - 0.026, t + 0.026, Y0 + bh * 0.62, Y0 + bh * 0.82, rgb('#4a5a6a'), 0.55, 0.004);
  }
  const nm = Math.max(3, Math.round((2 * bx) / 0.09));
  for (let i = 0; i < nm; i++) {
    const t = -bx + ((i + 0.5) * 2 * bx) / nm;
    f.box(s, t, Y0 + bh, bz1 - 0.014, ((2 * bx) / nm) * 0.55, 0.034, 0.026, trim);
    f.box(s, t, Y0 + bh, bz0 + 0.014, ((2 * bx) / nm) * 0.55, 0.034, 0.026, trim);
  }
  sign(c, 0, bz1, 0, 1, -bx * 0.62, bx * 0.62, Y0 + bh * 0.85, Y0 + bh * 0.98, K(c, '#5a2a24'), rgb('#ffdc8a'), 7, 0.006, 1.1);
  for (const sx of [-1, 1]) lamp(c, sx * bx * 0.72, Y0 + bh * 0.3, bz1 + 0.014, 0.018, 0.032, 0.016, rgb('#ff9a30'), 2.7);
  patch(c, -bx * 0.8, bz1, bx * 0.8, hv * 0.92, '#8d877a', 0.003);
  detail(f, () => {
    for (let i = 0; i < 2 * c.sz; i++) {
      const sx = i % 2 ? 1 : -1;
      const u = sx * (hu * 0.52 - Math.floor(i / 2) * 0.16), v = hv * 0.56;
      cafeTable(c, u, Y0 + 0.004, v, K(c, '#c99f68'));
      barrel(c, u + 0.05, Y0, v + 0.11, 0.018, 0.036);
    }
  });
}

/** Rondavel beer yard: round thatched huts round a fire, a reed fence and rows of big clay brewing pots. */
function buildRondavelBeerYard(lot: Lot): void {
  const c = mk(lot, 5409);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b98e5e');
  const clay = K(c, '#d09a68'), thatch = K(c, '#a9843f'), band = K(c, '#7c3f28'), dark = K(c, '#4a2c1c');
  const R = Math.min(hu, hv) * 0.3;
  const huts: Array<[number, number, number]> = [[-hu * 0.46, -hv * 0.44, R], [hu * 0.3, -hv * 0.54, R * 0.92], [hu * 0.6, hv * 0.04, R * 0.7]];
  if (c.sz >= 2) huts.push([-hu * 0.66, hv * 0.16, R * 0.5]);
  huts.forEach(([u, v, r], i) => {
    const h = r * 0.62;
    lathe(c, u, v, [[r, Y0], [r, Y0 + h]], 12, i === 0 ? clay : shade(clay, 0.92 + 0.04 * i));
    lathe(c, u, v, [[r * 1.015, Y0 + 0.004], [r * 1.015, Y0 + h * 0.3]], 12, band);
    lathe(c, u, v, [[r * 1.22, Y0 + h * 0.86], [r * 0.82, Y0 + h + r * 0.38]], 12, (k) => (k % 2 ? thatch : shade(thatch, 0.9)));
    lathe(c, u, v, [[r * 0.9, Y0 + h + r * 0.34], [r * 0.34, Y0 + h + r * 0.95], [0, Y0 + h + r * 1.3]], 12, (k) => (k % 2 ? shade(thatch, 1.1) : thatch));
    f.cyl(s, u, Y0 + h + r * 1.24, v, r * 0.06, r * 0.22, dark, 6);
    arch(c, 0, v + r, 0, 1, u, Y0 + 0.004, r * 0.22, h * 0.56, h * 0.16, dark, { off: 0.006 });
    archWin(c, 0, v + r, 0, 1, u, Y0 + 0.006, r * 0.13, h * 0.42, h * 0.12, K(c, '#9a5a26'), false, 0.01, 0.8);
  });
  // reed fence round the back and sides
  const nf = 26 + 10 * c.sz;
  for (let i = 0; i < nf; i++) {
    const a = i / nf;
    const x = hu * 0.93, z = hv * 0.93;
    const [u, v] = a < 0.33 ? [-x, z - (a / 0.33) * 2 * z] : a < 0.67 ? [-x + ((a - 0.33) / 0.34) * 2 * x, -z] : [x, -z + ((a - 0.67) / 0.33) * 2 * z];
    f.box(s, u, Y0, v, 0.014, 0.07 + 0.012 * (i % 3), 0.014, i % 2 ? K(c, '#9a7a44') : K(c, '#b08e50'));
  }
  // fire with a cooking pot, pots of beer, log benches
  const fu = -hu * 0.04, fv = hv * 0.22;
  f.cyl(s, fu, Y0, fv, 0.05, 0.012, K(c, '#7a7066'), 10, 0.05, K(c, '#3a302a'));
  lamp(c, fu, Y0 + 0.012, fv, 0.03, 0.03, 0.03, rgb('#ff7a20'), 2.7);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU;
    beam(c, [fu + Math.cos(a) * 0.055, Y0, fv + Math.sin(a) * 0.055], [fu, Y0 + 0.11, fv], 0.004, OAK_DARK);
  }
  f.ellipsoid(s, fu, Y0 + 0.064, fv, 0.022, 0.02, 0.022, K(c, '#2e2a28'), 8, 4);
  if (c.on) smokePuffs(f, fu, Y0 + 0.13, fv, 0.02, 3);
  const np = 3 + 2 * c.sz;
  for (let i = 0; i < np; i++) {
    const u = -hu * 0.7 + (i * hu * 1.3) / (np - 1), v = hv * 0.68;
    lathe(c, u, v, [[0.018, Y0], [0.038, Y0 + 0.028], [0.034, Y0 + 0.054], [0.016, Y0 + 0.066], [0.022, Y0 + 0.076], [0, Y0 + 0.07]], 8, sp(c, [K(c, '#8a4a30'), K(c, '#a8603a'), K(c, '#6e3c2a')], i));
  }
  detail(f, () => {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + 0.6;
      f.box(s, fu + Math.cos(a) * 0.12, Y0, fv + Math.sin(a) * 0.12, 0.05, 0.022, 0.024, OAK, { top: rgb('#c49a68') });
    }
  });
}

/** Lake tea pavilion: an open hexagonal two-tier pavilion in a lily pond, reached by a red zigzag bridge. */
function buildZigzagTeaPavilion(lot: Lot): void {
  const c = mk(lot, 5410);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#97a472');
  patch(c, -hu * 0.88, -hv * 0.86, hu * 0.88, hv * 0.62, '#3c7486', 0.003);
  const stone = K(c, '#b9b4a6'), red = K(c, '#b4362a'), tile = K(c, '#3d6a58'), gold = K(c, '#d8ac48');
  f.rbox(s, -hu * 0.92, -hv * 0.9, hu * 0.92, -hv * 0.86, Y0, 0.022, stone);
  f.rbox(s, -hu * 0.92, -hv * 0.86, -hu * 0.88, hv * 0.62, Y0, 0.022, stone);
  f.rbox(s, hu * 0.88, -hv * 0.86, hu * 0.92, hv * 0.62, Y0, 0.022, stone);
  const r = Math.min(hu, hv) * 0.46, cv = -hv * 0.22, deck = Y0 + 0.042, h = 0.15 * c.k;
  lathe(c, 0, cv, [[r * 1.06, Y0], [r * 1.06, deck], [0, deck]], 6, stone);
  const pts = Array.from({ length: 6 }, (_, i): [number, number] => [Math.cos((i / 6) * TAU) * r * 0.82, cv + Math.sin((i / 6) * TAU) * r * 0.82]);
  for (const [u, v] of pts) f.cyl(s, u, deck, v, 0.015, h, red, 6);
  for (let i = 0; i < 6; i++) {
    const a = pts[i], b = pts[(i + 1) % 6];
    beam(c, [a[0], deck + h - 0.016, a[1]], [b[0], deck + h - 0.016, b[1]], 0.008, gold);
    if (i !== 1) beam(c, [a[0], deck + 0.038, a[1]], [b[0], deck + 0.038, b[1]], 0.006, red);
  }
  const t1 = deck + h;
  lathe(c, 0, cv, [[r * 1.16, t1], [r * 0.8, t1 + r * 0.14], [r * 0.46, t1 + r * 0.34]], 6, (i) => (i % 2 ? tile : shade(tile, 0.88)));
  lathe(c, 0, cv, [[r * 0.42, t1 + r * 0.3], [r * 0.42, t1 + r * 0.5]], 6, K(c, '#e8dcc0'));
  const t2 = t1 + r * 0.5;
  lathe(c, 0, cv, [[r * 0.68, t2], [r * 0.3, t2 + r * 0.2], [0, t2 + r * 0.5]], 6, (i) => (i % 2 ? tile : shade(tile, 0.88)));
  lathe(c, 0, cv, [[0.012, t2 + r * 0.46], [0.02, t2 + r * 0.56], [0, t2 + r * 0.66]], 6, gold);
  for (const [u, v] of pts) {
    const du = u * 1.34, dv = cv + (v - cv) * 1.34;
    beam(c, [du, t1 + 0.004, dv], [du * 1.06, t1 + 0.03, cv + (dv - cv) * 1.06], 0.006, gold);
    lamp(c, du * 0.94, t1 - 0.044, cv + (dv - cv) * 0.94, 0.024, 0.032, 0.024, rgb('#ff5028'), 2.6);
  }
  // tea tables under the roof
  cafeTable(c, -r * 0.3, deck, cv, K(c, '#e8dcc0'), red);
  cafeTable(c, r * 0.3, deck, cv + r * 0.16, K(c, '#e8dcc0'), red);
  // zigzag bridge to the front bank
  const z0 = cv + r * 0.88;
  const step = (hv * 0.7 - z0) / 3;
  const zig: Array<[number, number, number, number]> = [
    [-0.05, z0, 0.05, z0 + step], [-0.05, z0 + step, 0.2 * hu + 0.05, z0 + step + 0.07], [0.2 * hu - 0.05, z0 + step + 0.07, 0.2 * hu + 0.05, hv * 0.72],
  ];
  zig.forEach(([a, b, d, e], i) => {
    f.rbox(s, a, b, d, e, Y0 + 0.018 + i * 0.0015, 0.018, K(c, '#a8603e'));
    detail(f, () => {
      for (const u of [a + 0.008, d - 0.008]) {
        f.box(s, u, Y0 + 0.036, b + 0.01, 0.009, 0.038, 0.009, red);
        f.box(s, u, Y0 + 0.036, e - 0.01, 0.009, 0.038, 0.009, red);
      }
    });
  });
  // lilies, lotus, willow and front garden
  detail(f, () => {
    for (let i = 0; i < 6 + 4 * c.sz; i++) {
      const sx = i % 2 ? 1 : -1;
      const u = sx * (hu * 0.62 + ((i * 7) % 5) * hu * 0.045), v = -hv * 0.74 + ((i * 5) % 9) * hv * 0.14;
      lathe(c, u, v, [[0.026, Y0 + 0.005], [0, Y0 + 0.008]], 7, K(c, '#4f8a42'));
      if (i % 3 === 0) f.ellipsoid(s, u, Y0 + 0.018, v, 0.012, 0.012, 0.012, sp(c, [rgb('#f0a0b8'), rgb('#f8f0e8')], i), 6, 3);
    }
  });
  tree(c, -hu * 0.68, Y0, hv * 0.76, 0.085, K(c, '#8ab04a'), 0.06);
  tree(c, hu * 0.72, Y0, hv * 0.76, 0.07, K(c, '#6a9a42'), 0.05);
}

/** Roman snack bar: red-dado walls, a tiled colonnade, and an L-shaped stone counter with sunken food jars. */
function buildThermopolium(lot: Lot): void {
  const c = mk(lot, 5411);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b5a58a');
  const plaster = K(c, '#ead9b0'), dado = K(c, '#a8362a'), stone = K(c, '#d6cbb4'), terra = K(c, '#c2603a'), col = K(c, '#f0e8d4');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.84, v1 = -hv * 0.26, h = 0.21;
  f.rbox(s, u0, v0, u1, v1, Y0, h, plaster, { top: shade(plaster, 0.8) });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, h * 0.34, dado);
  const nd = 2 * c.sz + 1;
  for (let i = 0; i < nd; i++) {
    const t = u0 + ((i + 0.5) * (u1 - u0)) / nd;
    arch(c, 0, v1 + 0.006, 0, 1, t, Y0 + 0.004, 0.042, 0.09, 0.034, K(c, '#4a2e20'));
    archWin(c, 0, v1 + 0.006, 0, 1, t, Y0 + 0.008, 0.028, 0.074, 0.024, K(c, '#8a5a30'), false, 0.008, 0.7);
  }
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, 0.09, terra, { kind: 'hip', overhang: 0.028, trim: stone });
  // colonnade and its lean-to roof
  const pv = hv * 0.2, nc = 3 + 2 * c.sz;
  for (let i = 0; i < nc; i++) {
    const u = u0 + 0.03 + (i * (u1 - u0 - 0.06)) / (nc - 1);
    f.box(s, u, Y0, pv, 0.036, 0.012, 0.036, stone);
    f.cyl(s, u, Y0 + 0.012, pv, 0.015, 0.128, col, 8, 0.012);
    f.box(s, u, Y0 + 0.14, pv, 0.038, 0.012, 0.038, stone);
  }
  f.rbox(s, u0, pv - 0.022, u1, pv + 0.022, Y0 + 0.152, 0.022, stone);
  const nt = Math.round((u1 - u0) / 0.07);
  for (let i = 0; i < nt; i++) {
    const a = u0 + (i * (u1 - u0)) / nt, b = a + (u1 - u0) / nt;
    sheet(c, [a, Y0 + 0.176, pv + 0.045], [b, Y0 + 0.176, pv + 0.045], [b, Y0 + 0.205, v1 + 0.036], [a, Y0 + 0.205, v1 + 0.036], i % 2 ? terra : shade(terra, 0.86));
  }
  // the counter with its jars
  const cz = hv * 0.46;
  f.rbox(s, -hu * 0.6, cz - 0.055, hu * 0.42, cz + 0.055, Y0, 0.062, stone, { top: K(c, '#c2b498') });
  f.rbox(s, hu * 0.42, cz - 0.16, hu * 0.42 + 0.1, cz + 0.055, Y0, 0.062, stone, { top: K(c, '#c2b498') });
  f.face(s, 0, cz + 0.055, 0, 1, -hu * 0.6 + 0.01, hu * 0.42 - 0.01, Y0 + 0.014, Y0 + 0.046, dado, 0, 0.004);
  const nj = 3 + 3 * c.sz;
  for (let i = 0; i < nj; i++) {
    const u = -hu * 0.54 + (i * hu * 0.9) / (nj - 1);
    lathe(c, u, cz, [[0.03, Y0 + 0.0625], [0.03, Y0 + 0.07], [0.018, Y0 + 0.07]], 8, terra);
    lathe(c, u, cz, [[0.018, Y0 + 0.066], [0, Y0 + 0.066]], 8, sp(c, [K(c, '#4a2418'), K(c, '#8a7a30'), K(c, '#6a2a3a')], i));
  }
  lamp(c, hu * 0.47, Y0 + 0.064, cz - 0.1, 0.024, 0.026, 0.024, rgb('#ffb050'), 2.6);
  for (const sx of [-1, 1]) lamp(c, sx * hu * 0.7, Y0 + 0.11, pv, 0.02, 0.026, 0.02, rgb('#ffb050'), 2.6);
  detail(f, () => {
    for (let i = 0; i < 4 + 2 * c.sz; i++) {
      const u = -hu * 0.82 + i * 0.048, v = hv * 0.74;
      lathe(c, u, v, [[0.006, Y0], [0.022, Y0 + 0.04], [0.016, Y0 + 0.066], [0.008, Y0 + 0.084], [0.012, Y0 + 0.094], [0, Y0 + 0.09]], 7, K(c, i % 2 ? '#c2703e' : '#a85a32'));
    }
    planter(c, hu * 0.66, Y0, hv * 0.68, 0.07, 0.03);
    planter(c, hu * 0.66, Y0, hv * 0.46, 0.05, 0.03);
  });
}

/** Boat-roof alehouse: low flint walls roofed with an upturned ship's hull, with anchor, ropes and mast lantern. */
function buildHullRoofAlehouse(lot: Lot): void {
  const c = mk(lot, 5412);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b6ae94');
  const flint = K(c, '#8f9498'), trim = K(c, '#e8e0cc'), tar = K(c, '#3c4a52'), keel = K(c, '#c8a060');
  const x = hu * 0.82, zm = -hv * 0.22, zw = hv * 0.36, wh = 0.13, rise = 0.24 * c.k;
  // walls in three pieces so the ends come to a blunt point like the hull above
  f.rbox(s, -x * 0.64, zm - zw, x * 0.64, zm + zw, Y0, wh, flint, { top: shade(flint, 0.8) });
  for (const sx of [-1, 1]) {
    const a = sx * x * 0.64, b = sx * x * 0.86;
    f.rbox(s, Math.min(a, b), zm - zw * 0.66, Math.max(a, b), zm + zw * 0.66, Y0, wh - 0.001, shade(flint, 0.92));
  }
  // the upturned hull: stations along u, pointed at both ends
  const st = [-1, -0.82, -0.52, -0.18, 0.18, 0.52, 0.82, 1];
  const wid = [0.06, 0.55, 0.92, 1.05, 1.05, 0.92, 0.55, 0.06];
  const prof: Array<[number, number]> = [[1.12, 0], [0.92, 0.52], [0.52, 0.86], [0, 1]];
  const pt = (i: number, j: number, side: number): V3 => [st[i] * x * 1.02, Y0 + wh + prof[j][1] * rise * (0.55 + 0.45 * Math.min(1, wid[i])), zm + side * prof[j][0] * zw * wid[i]];
  for (let i = 0; i + 1 < st.length; i++) {
    for (let j = 0; j + 1 < prof.length; j++) {
      const col = j % 2 ? shade(tar, 1.18) : tar;
      f.quad(s, pt(i, j, 1), pt(i + 1, j, 1), pt(i + 1, j + 1, 1), pt(i, j + 1, 1), col);
      f.quad(s, pt(i + 1, j, -1), pt(i, j, -1), pt(i, j + 1, -1), pt(i + 1, j + 1, -1), col);
    }
    beam(c, pt(i, 3, 1), pt(i + 1, 3, 1), 0.011, keel);
    beam(c, pt(i, 0, 1), pt(i + 1, 0, 1), 0.009, trim);
    beam(c, pt(i, 0, -1), pt(i + 1, 0, -1), 0.009, trim);
  }
  for (const i of [0, st.length - 1]) {
    for (let j = 0; j + 1 < prof.length; j++) {
      const a = pt(i, j, 1), b = pt(i, j, -1), d = pt(i, j + 1, -1), e = pt(i, j + 1, 1);
      // the top band closes to a point on the ridge, so it is a triangle there
      if (j + 2 === prof.length) flag(c, i === 0 ? b : a, i === 0 ? a : b, e, keel);
      else if (i === 0) sheet(c, b, a, e, d, keel);
      else sheet(c, a, b, d, e, keel);
    }
  }
  // door, windows, port lanterns
  const front = zm + zw;
  f.face(s, 0, front, 0, 1, -0.045, 0.045, Y0 + 0.004, Y0 + 0.11, K(c, '#8c3a2a'), 0, 0.005);
  const nw = c.sz + 1;
  for (let i = 0; i < nw; i++) {
    for (const sx of [-1, 1]) {
      const t = sx * (0.1 + (i * (x * 0.58 - 0.1)) / nw + 0.02);
      pane(c, 0, front, 0, 1, t - 0.028, t + 0.028, Y0 + 0.042, Y0 + 0.096, rgb('#6a6458'), 0.75, 0.005);
    }
  }
  lamp(c, 0.07, Y0 + 0.08, front + 0.016, 0.016, 0.026, 0.016, rgb('#ffb050'), 2.6);
  // mast with a lantern and a pennant
  const my = Y0 + wh + rise;
  f.cyl(s, x * 0.18, my - 0.04, zm, 0.009, 0.22, OAK_DARK, 6);
  lamp(c, x * 0.18, my + 0.18, zm, 0.026, 0.032, 0.026, rgb('#ffd070'), 2.7);
  flag(c, [x * 0.18, my + 0.168, zm], [x * 0.18, my + 0.116, zm], [x * 0.18 + 0.11, my + 0.142, zm], K(c, '#b8362e'));
  // anchor on the forecourt, rope bollards, tables
  const au = -hu * 0.56, av = hv * 0.56;
  f.box(s, au, Y0, av, 0.09, 0.022, 0.07, K(c, '#9a9488'));
  beam(c, [au, Y0 + 0.022, av], [au, Y0 + 0.13, av], 0.009, tar);
  beam(c, [au - 0.03, Y0 + 0.11, av], [au + 0.03, Y0 + 0.11, av], 0.006, tar);
  beam(c, [au - 0.055, Y0 + 0.06, av], [au, Y0 + 0.024, av], 0.008, tar);
  beam(c, [au + 0.055, Y0 + 0.06, av], [au, Y0 + 0.024, av], 0.008, tar);
  for (let i = 0; i < 1 + c.sz; i++) cafeTable(c, -hu * 0.14 + i * 0.22, Y0, hv * 0.52, K(c, '#e8dcc0'));
  detail(f, () => {
    for (let i = 0; i < 4 + 2 * c.sz; i++) {
      const u = -hu * 0.8 + (i * hu * 1.6) / (3 + 2 * c.sz);
      f.cyl(s, u, Y0, hv * 0.84, 0.012, 0.04, OAK_DARK, 6, 0.012, trim);
    }
    barrel(c, hu * 0.66, Y0, hv * 0.44, 0.022, 0.044);
    barrel(c, hu * 0.72, Y0, hv * 0.56, 0.022, 0.044);
  });
}

/** Granary shop on staddle stones: a weatherboard loft raised off the ground, stone steps and produce trestles. */
function buildStaddleGranary(lot: Lot): void {
  const c = mk(lot, 5413);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a7a67c');
  patch(c, -hu * 0.7, -hv * 0.1, hu * 0.7, hv * 0.9, '#b9a982', 0.003);
  const u0 = -hu * 0.7, u1 = hu * 0.7, v0 = -hv * 0.8, v1 = hv * 0.04;
  const board = K(c, '#8c5a3a'), stone = K(c, '#c9c3b2'), trim = K(c, '#efe6d0');
  const lift = 0.085;
  const nx = 2 + c.sz * 2;
  for (let i = 0; i < nx; i++) {
    const u = u0 + 0.05 + (i * (u1 - u0 - 0.1)) / (nx - 1);
    for (const v of [v0 + 0.05, (v0 + v1) / 2, v1 - 0.05]) {
      f.cyl(s, u, Y0, v, 0.022, lift - 0.028, stone, 8, 0.015);
      lathe(c, u, v, [[0.045, Y0 + lift - 0.028], [0.034, Y0 + lift - 0.008], [0, Y0 + lift - 0.002]], 8, stone);
    }
  }
  const y = Y0 + lift;
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, y - 0.002, 0.022, K(c, '#5a3c28'));
  const h = 0.2 * c.k;
  f.rbox(s, u0, v0, u1, v1, y + 0.02, h, board, { top: shade(board, 0.8) });
  const nb = Math.max(8, Math.round((u1 - u0) / 0.055));
  for (let i = 1; i < nb; i++) {
    const t = u0 + (i * (u1 - u0)) / nb;
    f.face(s, 0, v1, 0, 1, t - 0.0025, t + 0.0025, y + 0.022, y + 0.018 + h, shade(board, 0.7), 0, 0.002);
  }
  f.face(s, 0, v1, 0, 1, -0.055, 0.055, y + 0.022, y + 0.138, K(c, '#3f6a4a'), 0, 0.006);
  pane(c, 0, v1, 0, 1, -0.034, 0.034, y + 0.072, y + 0.122, rgb('#4a6068'), 0.7, 0.009);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < c.sz; k++) {
      const t = sx * (0.14 + k * 0.2 + 0.04);
      if (Math.abs(t) > u1 - 0.07) continue;
      f.face(s, 0, v1, 0, 1, t - 0.055, t + 0.055, y + 0.05, y + 0.135, trim, 0, 0.004);
      pane(c, 0, v1, 0, 1, t - 0.044, t + 0.044, y + 0.06, y + 0.125, rgb('#4a6068'), 0.55, 0.007);
    }
  }
  sign(c, 0, v1, 0, 1, -u1 * 0.5, u1 * 0.5, y + 0.15, y + 0.188, K(c, '#2f4f3a'), rgb('#ffe2a0'), 8, 0.006, 1.1);
  pitchedRoof(f, u0, v0, u1, v1, y + 0.02 + h, 0.13, K(c, '#66707c'), { kind: 'clipped_gable', ridgeU: true, overhang: 0.03, gableWall: board, trim });
  lamp(c, 0.085, y + 0.11, v1 + 0.014, 0.016, 0.024, 0.016, rgb('#ffb050'), 2.6);
  // steps up to the door
  for (let k = 0; k < 4; k++) f.rbox(s, -0.07, v1 + 0.008 + (3 - k) * 0.034 - 0.001, 0.07, v1 + 0.008 + (4 - k) * 0.034, Y0, (lift + 0.012) * ((k + 1) / 4), stone);
  // trestles of produce and a handcart
  const PR = [rgb('#c8412f'), rgb('#e08a2f'), rgb('#4e9a3c'), rgb('#e5c43a'), rgb('#7a3d8c')];
  const tv = hv * 0.55;
  for (const sx of [-1, 1]) {
    const a = sx < 0 ? -hu * 0.78 : hu * 0.22, b = a + hu * 0.56;
    f.rbox(s, a, tv - 0.045, b, tv + 0.045, Y0 + 0.028, 0.012, OAK);
    f.box(s, a + 0.02, Y0, tv, 0.014, 0.028, 0.07, OAK_DARK);
    f.box(s, b - 0.02, Y0, tv, 0.014, 0.028, 0.07, OAK_DARK);
    detail(f, () => {
      const n = 4 * c.sz;
      for (let i = 0; i < n; i++) {
        const u = a + 0.03 + (i * (b - a - 0.06)) / Math.max(1, n - 1);
        crate(c, u, Y0 + 0.04, tv + ((i % 2) - 0.5) * 0.03, sp(c, PR, i, sx + 1), 0.036, 0.018);
      }
    });
  }
  detail(f, () => {
    const cu = hu * 0.68, cv = hv * 0.82;
    f.box(s, cu, Y0 + 0.024, cv, 0.1, 0.028, 0.055, K(c, '#3f6a8a'), { top: rgb('#d8a84a') });
    for (const d of [-0.033, 0.033]) disc(c, cu, Y0 + 0.028, cv + d, 0.028, OAK_DARK, 8);
    tree(c, -hu * 0.76, Y0, hv * 0.8, 0.075, K(c, '#5e9a48'), 0.04);
  });
}

/** Canal floating market: longboats heaped with fruit at a stone quay, with a red-roofed stilt jetty behind. */
function buildFloatingMarket(lot: Lot): void {
  const c = mk(lot, 5414);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b0a58c');
  patch(c, -hu * 0.9, -hv * 0.34, hu * 0.9, hv * 0.86, '#4a8078', 0.003);
  const stone = K(c, '#c2b8a2'), wood = K(c, '#8a5c38'), roof = K(c, '#b0452e');
  f.rbox(s, -hu * 0.94, hv * 0.86, hu * 0.94, hv * 0.94, Y0, 0.026, stone);
  f.rbox(s, -hu * 0.94, -hv * 0.34, -hu * 0.9, hv * 0.86, Y0, 0.026, stone);
  f.rbox(s, hu * 0.9, -hv * 0.34, hu * 0.94, hv * 0.86, Y0, 0.026, stone);
  // stilt hall at the back
  const v0 = -hv * 0.88, v1 = -hv * 0.3, deck = Y0 + 0.05, x = hu * 0.86;
  f.rbox(s, -x, v0, x, v1, Y0, 0.05, wood, { top: K(c, '#b58a5a') });
  const np = 2 + 2 * c.sz;
  for (let i = 0; i < np; i++) {
    const u = -x + 0.025 + (i * (2 * x - 0.05)) / (np - 1);
    for (const v of [v0 + 0.03, v1 - 0.03]) f.box(s, u, deck, v, 0.02, 0.13 * c.k, 0.02, wood);
  }
  const eave = deck + 0.13 * c.k;
  pitchedRoof(f, -x, v0, x, v1, eave, 0.15, roof, { kind: 'gable', ridgeU: true, overhang: 0.024, gableWall: K(c, '#e8d8b0'), trim: K(c, '#e8c258') });
  for (const sx of [-1, 1]) flag(c, [sx * (x + 0.02), eave + 0.14, (v0 + v1) / 2], [sx * (x - 0.05), eave + 0.155, (v0 + v1) / 2], [sx * (x + 0.02), eave + 0.21, (v0 + v1) / 2], K(c, '#e8c258'));
  for (let i = 0; i < np - 1; i++) {
    const u = -x + 0.025 + ((i + 0.5) * (2 * x - 0.05)) / (np - 1);
    f.box(s, u, deck, (v0 + v1) / 2, 0.1, 0.038, 0.06, K(c, '#6e4a30'), { top: sp(c, [rgb('#d8a030'), rgb('#4e9a3c'), rgb('#c8412f')], i) });
    lamp(c, u, eave - 0.04, v1 - 0.02, 0.022, 0.028, 0.022, rgb('#ff6030'), 2.6);
  }
  // boats
  const FR = [rgb('#e8b020'), rgb('#d8502a'), rgb('#6aa83a'), rgb('#c02a58'), rgb('#f0e0a0')];
  const lanes = 1 + c.sz;
  for (let j = 0; j < lanes; j++) {
    const v = -hv * 0.06 + (j * hv * 0.72) / Math.max(1, lanes - 1);
    for (let i = 0; i < c.sz + 1; i++) {
      const len = Math.min(0.44, (hu * 1.6) / (c.sz + 1));
      const u = -hu * 0.82 + ((i + 0.5) * hu * 1.64) / (c.sz + 1) + (j % 2 ? 0.045 : -0.045);
      const y = Y0 + 0.004;
      hull(c, u, y, v, len, 0.13, 0.04, sp(c, [K(c, '#8a4a2c'), K(c, '#3f6a5a'), K(c, '#7a3a50')], i, j), K(c, '#c49a66'));
      for (let k = 0; k < 3; k++) {
        const pu = u - len * 0.2 + k * len * 0.17;
        lathe(c, pu, v, [[0.026, y + 0.0405], [0.018, y + 0.058], [0, y + 0.072]], 7, sp(c, FR, i + k, j));
      }
      detail(f, () => {
        const pu = u + len * 0.34;
        f.box(s, pu, y + 0.04, v, 0.022, 0.035, 0.02, sp(c, FR, i + 2, j + 1));
        lathe(c, pu, v, [[0.026, y + 0.082], [0, y + 0.102]], 8, K(c, '#e0c47a'));
      });
    }
  }
}
// ============================================================================
// AGE II (minEra 2-3)
// ============================================================================

/** Programmatic roadside stand: a giant enamel coffee pot with a door in its belly, a spout, a handle and a lid. */
function buildCoffeePotStand(lot: Lot): void {
  const c = mk(lot, 5415);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b4aa98');
  const enamel = K(c, '#c8382e'), white = K(c, '#f4efe0'), chrome = K(c, '#c4ccd2'), dark = K(c, '#2c3438');
  const R = Math.min(hu, hv) * 0.46, cu = -hu * 0.12, cv = -hv * 0.22, H = R * 1.55;
  lathe(c, cu, cv, [[R * 1.06, Y0], [R * 1.06, Y0 + 0.03]], 14, chrome, f.b.m);
  lathe(c, cu, cv, [[R, Y0 + 0.03], [R * 0.78, Y0 + H]], 14, (i) => (i % 2 ? enamel : shade(enamel, 0.92)));
  lathe(c, cu, cv, [[R * 0.82, Y0 + H - 0.008], [R * 0.82, Y0 + H + 0.024]], 14, chrome, f.b.m);
  lathe(c, cu, cv, [[R * 0.8, Y0 + H + 0.024], [R * 0.6, Y0 + H + R * 0.3], [R * 0.28, Y0 + H + R * 0.44], [0, Y0 + H + R * 0.47]], 14, white);
  lathe(c, cu, cv, [[R * 0.08, Y0 + H + R * 0.44], [R * 0.17, Y0 + H + R * 0.56], [R * 0.12, Y0 + H + R * 0.7], [0, Y0 + H + R * 0.72]], 10, dark);
  // spout on the left, D-handle on the right
  const sp0: V3 = [cu - R * 0.82, Y0 + H * 0.34, cv], sp1: V3 = [cu - R * 1.26, Y0 + H * 0.82, cv], sp2: V3 = [cu - R * 1.42, Y0 + H * 1.04, cv];
  beam(c, sp0, sp1, R * 0.13, enamel);
  beam(c, sp1, sp2, R * 0.08, shade(enamel, 0.9));
  const h0: V3 = [cu + R * 0.8, Y0 + H * 0.88, cv], h1: V3 = [cu + R * 1.38, Y0 + H * 0.8, cv], h2: V3 = [cu + R * 1.38, Y0 + H * 0.36, cv], h3: V3 = [cu + R * 0.9, Y0 + H * 0.24, cv];
  beam(c, h0, h1, R * 0.085, dark);
  beam(c, h1, h2, R * 0.085, dark);
  beam(c, h2, h3, R * 0.085, dark);
  // door porch and serving windows
  const z = cv + R * 1.02;
  f.rbox(s, cu - R * 0.26, cv + R * 0.7, cu + R * 0.26, z, Y0, H * 0.5, white, { top: chrome });
  f.face(s, 0, z, 0, 1, cu - R * 0.17, cu + R * 0.17, Y0 + 0.006, Y0 + H * 0.42, dark, 0, 0.004);
  pane(c, 0, z, 0, 1, cu - R * 0.11, cu + R * 0.11, Y0 + H * 0.2, Y0 + H * 0.37, rgb('#4a6472'), 0.65, 0.008);
  if (!c.boarded) stripedAwning(f, 0, cu - R * 0.34, cu + R * 0.34, z + 0.004, Y0 + H * 0.5, 0.05, enamel, white, 0.02);
  for (const k of [-2, 2]) {
    const a = Math.PI / 2 - (k * TAU) / 14 + Math.PI / 14;
    const nx = Math.cos(a), nv = Math.sin(a);
    const rr = R * 0.9 * Math.cos(Math.PI / 14);
    pane(c, cu + nx * rr, cv + nv * rr, nx, nv, -R * 0.13, R * 0.13, Y0 + H * 0.42, Y0 + H * 0.66, rgb('#4a6472'), 0.6, 0.012);
  }
  neon(c, 0, z, 0, 1, cu - R * 0.22, cu + R * 0.22, Y0 + H * 0.55, Y0 + H * 0.62, rgb('#ffdd90'), 1.2, -R * 0.02);
  if (c.on) smokePuffs(f, sp2[0], sp2[1] + 0.02, sp2[2], 0.022 * c.k, 3, rgb('#eeece6'));
  // counter annex with stools and giant cups on the kerb
  const a0 = hu * 0.48, a1 = hu * 0.84, av0 = hv * 0.06, av1 = hv * 0.38;
  f.rbox(s, a0, av0, a1, av1, Y0, 0.11, white, { top: chrome });
  f.rbox(s, a0 - 0.014, av0 - 0.014, a1 + 0.014, av1 + 0.014, Y0 + 0.11, 0.018, enamel);
  pane(c, 0, av1, 0, 1, a0 + 0.025, a1 - 0.025, Y0 + 0.045, Y0 + 0.095, rgb('#4a6472'), 0.6, 0.004);
  detail(f, () => {
    for (let i = 0; i < 2 + 2 * c.sz; i++) {
      const u = a1 - 0.04 - i * 0.07, v = av1 + 0.07;
      f.cyl(f.b.m, u, Y0, v, 0.004, 0.026, STEEL, 5);
      f.cyl(s, u, Y0 + 0.026, v, 0.015, 0.008, enamel, 8);
    }
    for (let i = 0; i < 1 + c.sz; i++) {
      const u = -hu * 0.7 + i * 0.16, v = hv * 0.68;
      lathe(c, u, v, [[0.024, Y0], [0.036, Y0 + 0.055], [0.028, Y0 + 0.055]], 10, white);
      lathe(c, u, v, [[0.028, Y0 + 0.048], [0, Y0 + 0.048]], 10, K(c, '#4a2a18'));
      beam(c, [u + 0.03, Y0 + 0.042, v], [u + 0.052, Y0 + 0.032, v], 0.005, white);
      beam(c, [u + 0.052, Y0 + 0.032, v], [u + 0.027, Y0 + 0.016, v], 0.005, white);
    }
    cafeTable(c, hu * 0.14, Y0, hv * 0.72, white, enamel);
    lampPost(f, hu * 0.74, hv * 0.78, Y0, 0.11, c.on);
  });
}

/** Giant-doughnut bakery: a low stucco shop with a colossal glazed, sprinkled doughnut standing on its roof. */
function buildDoughnutBakery(lot: Lot): void {
  const c = mk(lot, 5416);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#8e9096');
  const wall = K(c, '#f2e6cc'), trim = K(c, '#e8708a'), dough = K(c, '#d99a4c'), glaze = K(c, '#f088b0');
  const u0 = -hu * 0.76, u1 = hu * 0.76, v0 = -hv * 0.8, v1 = hv * 0.04, gh = 0.16;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall, trim, gh, shop: true, top: K(c, '#a8a49a'), cornice: false });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, gh, K(c, '#4a8a86'), trim, rgb('#fff4d0'));
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0 + 0.098, trim, wall, 0.08);
  parapet(f, u0, v0, u1, v1, top, 0.028, 0.02, trim);
  // the doughnut: a torus standing in the u-y plane
  const R = Math.min(hu * 0.46, 0.5 * c.k * 0.62), r = R * 0.34;
  const vc = v1 - r - 0.04, yc = top + 0.04 + R + r * 0.7;
  const nA = 20, nB = 10;
  const pt = (i: number, j: number): V3 => {
    const a = (i / nA) * TAU, b = (j / nB) * TAU;
    const rr = R + Math.cos(b) * r;
    return [Math.cos(a) * rr, yc + Math.sin(a) * rr, vc + Math.sin(b) * r];
  };
  for (let i = 0; i < nA; i++) {
    for (let j = 0; j < nB; j++) {
      const drip = (i % 3 === 0 ? 1 : 0) + (i % 7 === 0 ? 1 : 0);
      const iced = j >= 1 - (drip > 0 ? 1 : 0) && j <= 3 + drip * 0.5;
      f.quad(s, pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1), iced ? glaze : j % 2 ? dough : shade(dough, 0.94));
    }
  }
  const SPR = [rgb('#f8f4e8'), rgb('#38b0d8'), rgb('#f0d030'), rgb('#6ac84a'), rgb('#c83a3a')];
  detail(f, () => {
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * TAU, d = ((i % 3) - 1) * r * 0.42;
      const rr = R + d, z = vc + Math.sqrt(Math.max(0, r * r - d * d)) + 0.004;
      const u = Math.cos(a) * rr, y = yc + Math.sin(a) * rr;
      const dx = i % 2 ? 0.014 : 0.004, dy = i % 2 ? 0.004 : 0.014;
      f.box(s, u, y - dy / 2, z, dx, dy, 0.008, SPR[i % SPR.length]);
    }
  });
  for (const sx of [-1, 1]) {
    beam(c, [sx * R * 0.55, top, vc], [sx * R * 0.55, yc - R * 0.72, vc], 0.012, STEEL, f.b.m);
    lamp(c, sx * R * 0.9, top + 0.008, v1 - 0.03, 0.03, 0.014, 0.022, rgb('#fff0c0'), 2.7);
  }
  // drive-up bits: hot-light sign, tables, delivery van and bike rack
  const pu = hu * 0.72, pv = hv * 0.68;
  f.box(f.b.m, pu, Y0, pv, 0.012, 0.15, 0.012, STEEL);
  f.box(s, pu, Y0 + 0.15, pv, 0.12, 0.06, 0.02, K(c, '#3a4a5a'));
  neon(c, pu, pv + 0.01, 0, 1, -0.045, 0.045, Y0 + 0.165, Y0 + 0.195, rgb('#ff5a50'), 1.4, 0.006);
  for (let i = 0; i < 1 + c.sz; i++) cafeTable(c, -hu * 0.62 + i * 0.2, Y0, hv * 0.48, wall, trim);
  detail(f, () => {
    car(f, hu * 0.16, hv * 0.66, true, trim, Y0);
    planter(c, -hu * 0.8, Y0, hv * 0.76, 0.06, 0.03);
  });
}

/** Lobster shack: blue plank walls hung with striped buoys, a great red lobster on the roof, traps and a jetty. */
function buildLobsterShack(lot: Lot): void {
  const c = mk(lot, 5417);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b9ad90');
  patch(c, -hu * 0.94, hv * 0.62, hu * 0.94, hv * 0.94, '#3c7894', 0.003);
  const plank = K(c, '#4f86a0'), white = K(c, '#f2eee2'), red = K(c, '#d23a26'), shingle = K(c, '#7a756c');
  const u0 = -hu * 0.74, u1 = hu * 0.42, v0 = -hv * 0.72, v1 = hv * 0.02, h = 0.19;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: plank, trim: white, gh: h, cornice: false, shop: true });
  const nb = Math.max(8, Math.round((u1 - u0) / 0.05));
  for (let i = 1; i < nb; i++) {
    const t = u0 + (i * (u1 - u0)) / nb;
    f.face(s, 0, v1, 0, 1, t - 0.002, t + 0.002, Y0 + 0.03, top - 0.002, shade(plank, 0.75), 0, 0.002);
  }
  // serving hatches
  const nh = c.sz + 1;
  for (let i = 0; i < nh; i++) {
    const t = u0 + ((i + 0.5) * (u1 - u0)) / nh;
    const w = Math.min(0.11, ((u1 - u0) / nh) * 0.34);
    f.face(s, 0, v1, 0, 1, t - w - 0.012, t + w + 0.012, Y0 + 0.052, Y0 + 0.14, white, 0, 0.004);
    pane(c, 0, v1, 0, 1, t - w, t + w, Y0 + 0.062, Y0 + 0.13, rgb('#5a6a68'), 0.75, 0.007);
    f.rbox(s, t - w - 0.02, v1, t + w + 0.02, v1 + 0.034, Y0 + 0.044, 0.012, white);
    shopAwning(c, t - w - 0.02, t + w + 0.02, v1, Y0 + 0.146, red, white, 0.06);
  }
  const rt = pitchedRoof(f, u0, v0, u1, v1, top, 0.14, shingle, { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: plank, trim: white });
  // the lobster: body, tail fan, claws and feelers, lying on the ridge
  const lu = (u0 + u1) / 2, lv = (v0 + v1) / 2, L = Math.min(hu * 0.5, 0.34 * c.k + 0.04), ly = rt + L * 0.2;
  f.box(f.b.m, lu, rt - 0.02, lv, 0.022, L * 0.14 + 0.03, 0.022, STEEL);
  f.ellipsoid(s, lu, ly, lv, L * 0.36, L * 0.15, L * 0.17, red, 10, 5);
  f.ellipsoid(s, lu - L * 0.34, ly + L * 0.02, lv, L * 0.17, L * 0.11, L * 0.13, shade(red, 0.88), 8, 4);
  f.ellipsoid(s, lu - L * 0.55, ly + L * 0.07, lv, L * 0.13, L * 0.08, L * 0.11, red, 8, 4);
  for (const d of [-1, 0, 1]) flag(c, [lu - L * 0.62, ly + L * 0.1, lv], [lu - L * 0.92, ly + L * 0.16 + Math.abs(d) * 0.012, lv + d * L * 0.2 - L * 0.07], [lu - L * 0.92, ly + L * 0.2, lv + d * L * 0.2 + L * 0.07], shade(red, 0.82));
  for (const d of [-1, 1]) {
    const elbow: V3 = [lu + L * 0.38, ly + L * 0.2, lv + d * L * 0.27];
    const claw: V3 = [lu + L * 0.56, ly + L * 0.46, lv + d * L * 0.3];
    beam(c, [lu + L * 0.18, ly, lv + d * L * 0.1], elbow, L * 0.035, red);
    beam(c, elbow, claw, L * 0.035, red);
    f.ellipsoid(s, claw[0] + L * 0.05, claw[1] + L * 0.05, claw[2], L * 0.13, L * 0.11, L * 0.07, red, 8, 4);
    beam(c, [claw[0] + L * 0.08, claw[1] + L * 0.12, claw[2]], [claw[0] + L * 0.24, claw[1] + L * 0.2, claw[2]], L * 0.028, shade(red, 0.9));
    detail(f, () => {
      beam(c, [lu + L * 0.34, ly + L * 0.08, lv + d * L * 0.04], [lu + L * 0.8, ly + L * 0.56, lv + d * L * 0.12], 0.002, shade(red, 0.8));
      for (let k = 0; k < 3; k++) beam(c, [lu - L * 0.1 + k * L * 0.14, ly - L * 0.06, lv + d * L * 0.12], [lu - L * 0.14 + k * L * 0.16, ly - L * 0.14, lv + d * L * 0.3], L * 0.014, shade(red, 0.8));
    });
    lamp(c, lu + L * 0.3, ly + L * 0.11, lv + d * L * 0.09, 0.012, 0.012, 0.012, rgb('#ffe060'), 2.7);
  }
  const BU = [rgb('#e0b020'), rgb('#d8402a'), rgb('#f4f0e4'), rgb('#2f9a7a')];
  detail(f, () => {
    for (let i = 0; i < 4 + 2 * c.sz; i++) {
      const u = u1 + 0.016, v = v0 + 0.05 + (i * (v1 - v0 - 0.1)) / (3 + 2 * c.sz);
      const y = Y0 + 0.07 + (i % 2) * 0.05;
      f.ellipsoid(s, u, y, v, 0.015, 0.03, 0.015, sp(c, BU, i), 6, 4);
      f.box(s, u, y + 0.03, v, 0.003, 0.025, 0.003, OAK_DARK);
    }
    for (let i = 0; i < 2 + c.sz; i++) {
      const u = hu * 0.66, v = -hv * 0.6 + i * 0.1;
      for (let k = 0; k < 2 - (i % 2); k++) {
        f.box(s, u, Y0 + k * 0.042, v, 0.1, 0.038, 0.066, K(c, '#8a7048'), { top: K(c, '#5a4830') });
        f.face(s, u + 0.05, v, 1, 0, -0.022, 0.022, Y0 + k * 0.042 + 0.008, Y0 + k * 0.042 + 0.03, K(c, '#2c2a26'), 0, 0.002);
      }
    }
  });
  // jetty and picnic tables
  f.rbox(s, -hu * 0.18, hv * 0.56, hu * 0.1, hv * 0.9, Y0 + 0.01, 0.016, K(c, '#9a7a52'));
  for (const v of [hv * 0.72, hv * 0.88]) for (const u of [-hu * 0.18, hu * 0.1]) f.cyl(s, u, Y0, v, 0.014, 0.05, OAK_DARK, 6);
  hull(c, hu * 0.54, Y0 + 0.004, hv * 0.78, hu * 0.46, 0.1, 0.04, white, K(c, '#c49a66'));
  for (let i = 0; i < c.sz; i++) trestle(c, -hu * 0.54 + i * 0.16, Y0, hv * 0.2, hv * 0.48);
  cafeTable(c, hu * 0.42, Y0, hv * 0.34, white, red);
}

/** Beer garden: an octagonal copper-roofed bandstand among chestnut trees and long tables, with a serving hut. */
function buildBandstandBeerGarden(lot: Lot): void {
  const c = mk(lot, 5418);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c6b48c');
  const stone = K(c, '#d4cbb4'), iron = K(c, '#2f4a44'), copper = K(c, '#54a08c'), gold = K(c, '#d8ac48');
  const r = Math.min(hu, hv) * 0.36, cv = -hv * 0.34, deck = Y0 + 0.055, h = 0.16 * c.k;
  lathe(c, 0, cv, [[r, Y0], [r, deck - 0.012], [r * 1.07, deck - 0.012], [r * 1.07, deck], [0, deck]], 8, stone, s, Math.PI / 8);
  const posts = Array.from({ length: 8 }, (_, i): [number, number] => {
    const a = Math.PI / 8 + (i / 8) * TAU;
    return [Math.cos(a) * r * 0.86, cv + Math.sin(a) * r * 0.86];
  });
  for (const [u, v] of posts) f.cyl(f.b.m, u, deck, v, 0.008, h, iron, 6);
  for (let i = 0; i < 8; i++) {
    const a = posts[i], b = posts[(i + 1) % 8];
    beam(c, [a[0], deck + h - 0.012, a[1]], [b[0], deck + h - 0.012, b[1]], 0.007, iron, f.b.m);
    if (i !== 1) detail(f, () => beam(c, [a[0], deck + 0.036, a[1]], [b[0], deck + 0.036, b[1]], 0.0035, iron, f.b.m));
    lamp(c, (a[0] + b[0]) / 2, deck + h - 0.038, (a[1] + b[1]) / 2, 0.012, 0.018, 0.012, rgb('#ffdc90'), 2.6);
  }
  const t = deck + h;
  lathe(c, 0, cv, [[r * 1.08, t], [r * 0.94, t + r * 0.16], [r * 0.56, t + r * 0.46], [r * 0.14, t + r * 0.62]], 8, (i) => (i % 2 ? copper : shade(copper, 0.86)), s, Math.PI / 8);
  lathe(c, 0, cv, [[r * 0.14, t + r * 0.6], [r * 0.14, t + r * 0.78], [r * 0.2, t + r * 0.78], [0, t + r * 0.96]], 8, gold, s, Math.PI / 8);
  // band stools and a double bass inside
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(s, -r * 0.4 + i * r * 0.4, deck, cv - r * 0.15, 0.014, 0.024, OAK, 8);
    f.ellipsoid(s, r * 0.36, deck + 0.04, cv + r * 0.2, 0.022, 0.038, 0.012, K(c, '#8a4a22'), 8, 4);
    f.box(s, r * 0.36, deck + 0.074, cv + r * 0.2, 0.006, 0.045, 0.006, OAK_DARK);
  });
  // serving hut with keg wall
  const k0 = -hu * 0.88, k1 = -hu * 0.42, kv0 = hv * 0.0, kv1 = hv * 0.3;
  const top = walls(c, k0, kv0, k1, kv1, Y0, 1, { wall: K(c, '#8a5c38'), trim: K(c, '#e8d8b0'), gh: 0.13, cornice: false, shop: true, blind: [3] });
  pane(c, 0, kv1, 0, 1, k0 + 0.03, k1 - 0.03, Y0 + 0.055, Y0 + 0.11, rgb('#6a5a40'), 0.75, 0.004);
  f.rbox(s, k0 + 0.02, kv1, k1 - 0.02, kv1 + 0.026, Y0 + 0.042, 0.012, K(c, '#e8d8b0'));
  pitchedRoof(f, k0, kv0, k1, kv1, top, 0.08, K(c, '#3f6a48'), { kind: 'hip', overhang: 0.026, trim: K(c, '#e8d8b0') });
  detail(f, () => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) f.hcylU(s, k1 + 0.02, k1 + 0.07, kv0 + 0.04 + j * 0.048 + i * 0.024, Y0 + 0.024 + i * 0.04, 0.022, i % 2 ? OAK : K(c, '#a87a48'), 8);
  });
  // tables, trees and lantern strings
  const nt = 2 + 2 * c.sz;
  for (let i = 0; i < nt; i++) {
    const u = -hu * 0.28 + (i * hu * 1.02) / (nt - 1);
    trestle(c, u, Y0, hv * 0.26, hv * 0.8);
  }
  for (const [u, v] of [[-hu * 0.7, -hv * 0.64], [hu * 0.7, -hv * 0.62], [hu * 0.76, -hv * 0.06], [-hu * 0.68, hv * 0.66]]) tree(c, u, Y0, v, Math.min(0.13, hu * 0.2), K(c, '#4f8a38'), 0.075);
  for (const u of [-hu * 0.34, hu * 0.82]) for (const v of [hv * 0.22, hv * 0.84]) f.box(f.b.m, u, Y0, v, 0.008, 0.15, 0.008, iron);
  bulbs(c, -hu * 0.34, hv * 0.22, hu * 0.82, hv * 0.22, Y0 + 0.148, 6 + 3 * c.sz);
  bulbs(c, -hu * 0.34, hv * 0.84, hu * 0.82, hv * 0.84, Y0 + 0.148, 6 + 3 * c.sz);
}

/** Water-tower brewpub: a tall brick shaft carrying a banded steel tank, with a glazed taproom wrapped at its foot. */
function buildWaterTowerBrewpub(lot: Lot): void {
  const c = mk(lot, 5419);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a8a096');
  const brick = K(c, '#a44c34'), trim = K(c, '#e4d8c0'), tank = K(c, '#a8b4bc'), hoop = K(c, '#4a5660'), roof = K(c, '#3e4c58');
  const tu = -hu * 0.34, tv = -hv * 0.36, r = Math.min(hu, hv) * 0.3, sh = 0.4 * c.k;
  lathe(c, tu, tv, [[r * 0.86, Y0], [r * 0.72, Y0 + sh]], 8, (i) => (i % 2 ? brick : shade(brick, 0.9)), s, Math.PI / 8);
  lathe(c, tu, tv, [[r * 0.72, Y0 + sh - 0.012], [r * 1.14, Y0 + sh + 0.014], [r * 1.14, Y0 + sh + 0.03], [r, Y0 + sh + 0.03]], 12, hoop);
  const th = r * 1.15, ty = Y0 + sh + 0.03;
  lathe(c, tu, tv, [[r, ty], [r, ty + th]], 12, (i) => (i % 2 ? tank : shade(tank, 0.92)), f.b.m);
  for (const k of [0.14, 0.5, 0.86]) lathe(c, tu, tv, [[r * 1.03, ty + th * k - 0.007], [r * 1.03, ty + th * k + 0.007]], 12, hoop, f.b.m);
  lathe(c, tu, tv, [[r * 1.12, ty + th], [r * 0.1, ty + th + r * 0.62], [0, ty + th + r * 0.66]], 12, (i) => (i % 2 ? roof : shade(roof, 1.14)));
  lamp(c, tu, ty + th + r * 0.66, tv, 0.02, 0.026, 0.02, rgb('#ff5040'), 2.7);
  for (let i = 0; i < 3; i++) archWin(c, 0, tv + r * 0.78, 0, 1, tu, Y0 + sh * (0.42 + i * 0.19), r * 0.13, sh * 0.06, r * 0.13, rgb('#4a5a6a'), false, 0.03 - i * 0.008);
  const rr = r * 1.14;
  detail(f, () => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU, b = ((i + 1) / 12) * TAU;
      f.box(f.b.m, tu + Math.cos(a) * rr, ty, tv + Math.sin(a) * rr, 0.005, 0.034, 0.005, hoop);
      beam(c, [tu + Math.cos(a) * rr, ty + 0.034, tv + Math.sin(a) * rr], [tu + Math.cos(b) * rr, ty + 0.034, tv + Math.sin(b) * rr], 0.0028, hoop, f.b.m);
    }
  });
  // taproom wing
  const u0 = -hu * 0.1, u1 = hu * 0.84, v0 = -hv * 0.66, v1 = hv * 0.18;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: brick, trim, gh: 0.17, cornice: false, shop: true, top: K(c, '#8a8478') });
  const n = Math.max(2, Math.round((u1 - u0) / 0.19));
  for (let i = 0; i < n; i++) {
    const t = u0 + ((i + 0.5) * (u1 - u0)) / n;
    const hw = ((u1 - u0) / n) * 0.34;
    arch(c, 0, v1, 0, 1, t, Y0 + 0.022, hw + 0.012, 0.078, 0.052, trim);
    archWin(c, 0, v1, 0, 1, t, Y0 + 0.026, hw, 0.074, 0.042, K(c, '#4a5a62'), false, 0.008, 0.65);
  }
  parapet(f, u0, v0, u1, v1, top, 0.03, 0.022, trim);
  sign(c, 0, v1, 0, 1, u0 + 0.06, u1 - 0.06, top - 0.012, top + 0.03, K(c, '#2e3a44'), rgb('#ffc860'), 7, 0.008, 1.2);
  chimneyStack(f, u1 - 0.1, v0 + 0.1, top, 0.09, brick, 0.05, c.on);
  detail(f, () => {
    f.box(s, u0 + 0.2, top, v0 + 0.14, 0.09, 0.035, 0.07, K(c, '#9aa0a4'), { top: K(c, '#c0c6c8') });
  });
  // fermenters in the side yard, patio tables
  for (let i = 0; i < 1 + c.sz; i++) {
    const u = -hu * 0.74 + i * 0.13, v = hv * 0.2;
    f.cyl(f.b.m, u, Y0 + 0.03, v, 0.046, 0.11, K(c, '#cdd2d6'), 10, 0.046, K(c, '#e4e8ea'));
    lathe(c, u, v, [[0.046, Y0 + 0.14], [0, Y0 + 0.175]], 10, K(c, '#cdd2d6'), f.b.m);
    f.cyl(f.b.m, u, Y0, v, 0.012, 0.03, hoop, 6);
  }
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = -hu * 0.5 + i * hu * 0.36, v = hv * 0.56;
    cafeTable(c, u, Y0, v, trim);
    detail(f, () => barrel(c, u + 0.02, Y0, v + 0.11, 0.018, 0.036));
  }
  for (const u of [-hu * 0.66, hu * 0.66]) f.box(f.b.m, u, Y0, hv * 0.76, 0.008, 0.14, 0.008, hoop);
  bulbs(c, -hu * 0.66, hv * 0.76, hu * 0.66, hv * 0.76, Y0 + 0.138, 8 + 4 * c.sz);
}

/** Firehouse taproom: old red engine doors rolled up onto lit fermenters, a stone-trimmed hall and a hose tower. */
function buildFirehouseTaproom(lot: Lot): void {
  const c = mk(lot, 5420);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#9d9c98');
  const brick = K(c, '#c0603a'), stone = K(c, '#ead9b6'), red = K(c, '#b82a22'), roof = K(c, '#4f5c6a'), dark = K(c, '#2a2420');
  const u0 = -hu * 0.42, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.08, gh = 0.18, fh = 0.12;
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: brick, trim: stone, gh, fh, shop: true, top: K(c, '#7a746c') });
  const bays = 1 + c.sz;
  const bw = (u1 - u0) / bays;
  for (let i = 0; i < bays; i++) {
    const t = u0 + (i + 0.5) * bw, hw = Math.min(0.13, bw * 0.38);
    arch(c, 0, v1, 0, 1, t, Y0 + 0.004, hw + 0.016, 0.09, 0.066, stone);
    arch(c, 0, v1, 0, 1, t, Y0 + 0.006, hw, 0.09, 0.052, dark, { off: 0.008 });
    archWin(c, 0, v1, 0, 1, t, Y0 + 0.008, hw * 0.86, 0.086, 0.044, K(c, '#6a4a34'), false, 0.011, 0.75);
    f.face(s, 0, v1, 0, 1, t - 0.004, t + 0.004, Y0 + 0.008, Y0 + 0.13, red, 0, 0.015);
    // door leaves swung open
    for (const sx of [-1, 1]) f.box(s, t + sx * (hw + 0.008), Y0 + 0.004, v1 + 0.034, 0.014, 0.11, 0.05, red);
    detail(f, () => {
      for (const d of [-0.5, 0.5]) {
        const u = t + d * hw * 0.8;
        f.cyl(f.b.m, u, Y0, v1 + 0.026, 0.02, 0.06, K(c, '#c98a54'), 8, 0.02);
        f.dome(f.b.m, u, Y0 + 0.06, v1 + 0.026, 0.02, K(c, '#d8a066'), 8, 3, 0.7);
      }
    });
  }
  parapet(f, u0, v0, u1, v1, top, 0.035, 0.024, stone);
  f.rbox(s, u0 + bw * 0.3, v1 - 0.024, u1 - bw * 0.3, v1 + 0.006, top + 0.035, 0.05, brick);
  sign(c, 0, v1 + 0.006, 0, 1, u0 + bw * 0.38, u1 - bw * 0.38, top + 0.044, top + 0.076, stone, rgb('#d83a28'), 7, 0.004, 1.15);
  detail(f, () => {
    f.cyl(f.b.m, u1 - 0.14, top, v0 + 0.14, 0.035, 0.05, K(c, '#b8c0c6'), 8, 0.035);
    f.box(s, u0 + 0.14, top, v0 + 0.16, 0.08, 0.03, 0.06, K(c, '#8a9094'));
  });
  // hose tower
  const hx0 = -hu * 0.84, hx1 = u0, hz0 = -hv * 0.6, hz1 = -hv * 0.1;
  const hh = 0.5 * c.k;
  const mu = (hx0 + hx1) / 2, mv = (hz0 + hz1) / 2, hw = (hx1 - hx0) / 2, hd = (hz1 - hz0) / 2;
  f.rbox(s, hx0, hz0, hx1 - 0.002, hz1, Y0, hh, shade(brick, 1.06), { top: stone });
  for (const y of [Y0 + hh * 0.56, Y0 + hh * 0.79]) pane(c, 0, hz1, 0, 1, mu - 0.028, mu + 0.028, y, y + 0.06, rgb('#4a5a6a'), 0.55, 0.004);
  f.rbox(s, hx0 - 0.012, hz0 - 0.012, hx1 + 0.012, hz1 + 0.012, Y0 + hh, 0.022, stone);
  const by = Y0 + hh + 0.022;
  for (const sx of [-1, 1]) for (const sv of [-1, 1]) f.box(s, mu + sx * (hw - 0.02), by, mv + sv * (hd - 0.02), 0.022, 0.08, 0.022, stone);
  lathe(c, mu, mv, [[0.03, by + 0.014], [0.022, by + 0.04], [0, by + 0.056]], 8, K(c, '#c9a040'), f.b.m);
  lathe(c, mu, mv, [[Math.max(hw, hd) * 1.42, by + 0.078], [0, by + 0.078 + hw * 1.2]], 4, roof, s, Math.PI / 4);
  lamp(c, mu, by + 0.074 + hw * 1.2, mv, 0.016, 0.022, 0.016, rgb('#ff5040'), 2.7);
  // pavement: hydrant, benches, tables
  patch(c, u0, v1, u1, hv * 0.56, '#b4aea2', 0.003);
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = u0 + 0.06 + (i * (u1 - u0 - 0.12)) / Math.max(1, 2 * c.sz - 1);
    cafeTable(c, u, Y0 + 0.003, hv * 0.46, stone, red);
  }
  detail(f, () => {
    f.cyl(s, -hu * 0.68, Y0, hv * 0.5, 0.015, 0.042, red, 8);
    f.dome(s, -hu * 0.68, Y0 + 0.042, hv * 0.5, 0.017, K(c, '#d8b840'), 8, 3, 0.8);
    for (let i = 0; i < 3 + c.sz; i++) barrel(c, -hu * 0.74 + i * 0.045, Y0, hv * 0.14, 0.019, 0.042);
    lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.13, c.on);
    tree(c, -hu * 0.66, Y0, hv * 0.76, 0.07, K(c, '#5a9440'), 0.05);
  });
}
/** Parlour-car bar: two plum-and-cream Pullman carriages with clerestory roofs beside a canopied platform. */
function buildPullmanBar(lot: Lot): void {
  const c = mk(lot, 5421);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#9a948a');
  const cream = K(c, '#f0e2bc'), roof = K(c, '#d8d4c8'), steel = K(c, '#7a828a'), tie = K(c, '#5a4434'), brass = K(c, '#d0a048');
  const carriage = (v: number, x: number, body: RGB): void => {
    patch(c, -hu * 0.94, v - 0.082, hu * 0.94, v + 0.082, '#7a7268', 0.003);
    const nt = Math.round((hu * 1.86) / 0.07);
    for (let i = 0; i < nt; i++) f.box(s, -hu * 0.92 + ((i + 0.5) * hu * 1.84) / nt, Y0 + 0.003, v, 0.024, 0.008, 0.15, tie);
    for (const d of [-0.045, 0.045]) f.rbox(f.b.m, -hu * 0.93, v + d - 0.005, hu * 0.93, v + d + 0.005, Y0 + 0.011, 0.01, steel);
    const y = Y0 + 0.058;
    for (const sx of [-0.64, -0.46, 0.46, 0.64]) for (const d of [-0.05, 0.05]) disc(c, sx * x, Y0 + 0.043, v + d, 0.022, K(c, '#2c2c30'), 8);
    f.rbox(s, -x * 0.96, v - 0.05, x * 0.96, v + 0.05, Y0 + 0.04, 0.02, K(c, '#34343a'));
    f.rbox(s, -x, v - 0.075, x, v + 0.075, y, 0.055, body);
    f.rbox(s, -x, v - 0.072, x, v + 0.072, y + 0.055, 0.062, cream);
    const nw = Math.max(5, Math.round((2 * x) / 0.085));
    for (let i = 0; i < nw; i++) {
      const t = -x + 0.02 + ((i + 0.5) * (2 * x - 0.04)) / nw;
      const w = ((2 * x - 0.04) / nw) * 0.34;
      pane(c, 0, v + 0.072, 0, 1, t - w, t + w, y + 0.063, y + 0.107, rgb('#4a5a68'), 0.55 + 0.04 * (i % 3), 0.004);
      pane(c, 0, v - 0.072, 0, -1, -t - w, -t + w, y + 0.063, y + 0.107, rgb('#4a5a68'), 0.6, 0.004);
    }
    f.face(s, 0, v + 0.075, 0, 1, -x + 0.01, x - 0.01, y + 0.036, y + 0.042, brass, 0, 0.004);
    f.barrelU(s, -x - 0.012, x + 0.012, v - 0.082, v + 0.082, y + 0.117, 0.032, roof, 8, 0, shade(roof, 0.8));
    f.rbox(s, -x * 0.74, v - 0.032, x * 0.74, v + 0.032, y + 0.138, 0.03, body, { top: roof });
    for (const d of [-0.032, 0.032]) {
      const sgn = d < 0 ? -1 : 1;
      for (let i = 0; i < nw - 1; i++) {
        const t = -x * 0.7 + ((i + 0.5) * x * 1.4) / (nw - 1);
        pane(c, 0, v + d, 0, sgn, sgn * t - 0.016, sgn * t + 0.016, y + 0.152, y + 0.163, rgb('#6a5a40'), 0.7, 0.003);
      }
    }
  };
  const x = hu * 0.86;
  carriage(-hv * 0.6, x, K(c, '#6a2440'));
  carriage(-hv * 0.14, x * 0.86, K(c, '#24564a'));
  // platform, steps and canopy
  const p0 = hv * 0.1, p1 = hv * 0.62;
  f.rbox(s, -hu * 0.9, p0, hu * 0.9, p1, Y0, 0.038, K(c, '#c9bfae'), { top: K(c, '#d8cfbc') });
  const deck = Y0 + 0.038;
  const np = 2 + 2 * c.sz;
  for (let i = 0; i < np; i++) f.cyl(f.b.m, -hu * 0.8 + (i * hu * 1.6) / (np - 1), deck, p0 + 0.08, 0.007, 0.15, K(c, '#2e4a40'), 6);
  const nc = Math.round((hu * 1.72) / 0.09);
  for (let i = 0; i < nc; i++) {
    const a = -hu * 0.86 + (i * hu * 1.72) / nc, b = a + (hu * 1.72) / nc;
    sheet(c, [a, deck + 0.142, p0 + 0.01], [a + (b - a) / 2, deck + 0.142, p0 + 0.15], [b, deck + 0.142, p0 + 0.01], [a + (b - a) / 2, deck + 0.175, p0 + 0.04], i % 2 ? K(c, '#e8dcc0') : K(c, '#2e4a40'));
  }
  for (let i = 0; i < np - 1; i++) lamp(c, -hu * 0.8 + ((i + 0.5) * hu * 1.6) / (np - 1), deck + 0.108, p0 + 0.08, 0.02, 0.028, 0.02, rgb('#ffd078'), 2.6);
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.62 + (i * hu * 1.24) / Math.max(1, 2 * c.sz - 1);
    cafeTable(c, u, deck, p0 + (p1 - p0) * 0.66, K(c, '#f4efe2'), K(c, '#6a2440'));
  }
  // station sign with a cocktail glass
  const su = hu * 0.6, sv = hv * 0.78;
  for (const d of [-0.09, 0.09]) f.box(f.b.m, su + d, Y0, sv, 0.01, 0.1, 0.01, steel);
  f.rbox(s, su - 0.12, sv - 0.012, su + 0.12, sv + 0.012, Y0 + 0.1, 0.075, K(c, '#2a2438'));
  tube(c, [su - 0.09, Y0 + 0.162, sv + 0.02], [su - 0.02, Y0 + 0.162, sv + 0.02], rgb('#ff5a9a'));
  tube(c, [su - 0.09, Y0 + 0.158, sv + 0.02], [su - 0.055, Y0 + 0.13, sv + 0.02], rgb('#ff5a9a'));
  tube(c, [su - 0.02, Y0 + 0.158, sv + 0.02], [su - 0.055, Y0 + 0.13, sv + 0.02], rgb('#ff5a9a'));
  tube(c, [su - 0.055, Y0 + 0.128, sv + 0.02], [su - 0.055, Y0 + 0.11, sv + 0.02], rgb('#ff5a9a'));
  for (let i = 0; i < 4; i++) neon(c, su, sv + 0.012, 0, 1, i * 0.024, i * 0.024 + 0.016, Y0 + 0.122, Y0 + 0.152, rgb('#7ae8ff'), 1.3, 0.006);
  detail(f, () => {
    planter(c, -hu * 0.74, Y0, hv * 0.76, 0.08, 0.035);
    planter(c, -hu * 0.4, Y0, hv * 0.76, 0.08, 0.035);
    for (let k = 0; k < 2; k++) f.rbox(s, -0.07, p1 + k * 0.024, 0.07, p1 + (k + 1) * 0.024, Y0, 0.028 - k * 0.012, K(c, '#c9bfae'));
  });
}

/** Deco cocktail ziggurat: black-and-gold setbacks with gold fins, a sunburst crown, roof terraces and a bright marquee. */
function buildDecoZigguratLounge(lot: Lot): void {
  const c = mk(lot, 5422);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b8b0a2');
  const black = K(c, '#3a3c4c'), gold = K(c, '#e0b450'), jade = K(c, '#2f7a6c');
  const k = c.k;
  const tiers: Array<[number, number, number, number]> = [
    [hu * 0.76, -hv * 0.8, hv * 0.3, 0.17],
    [hu * 0.56, -hv * 0.72, hv * 0.14, 0.16 * k],
    [hu * 0.36, -hv * 0.62, -hv * 0.04, 0.15 * k],
    [hu * 0.18, -hv * 0.5, -hv * 0.2, 0.13 * k],
  ];
  let y = Y0;
  tiers.forEach(([x, z0, z1, h], i) => {
    f.rbox(s, -x, z0, x, z1, y, h, black, { top: shade(black, 1.35) });
    const n = Math.max(1, Math.round((2 * x) / 0.14));
    for (let j = 0; j < n; j++) {
      const t = -x + ((j + 0.5) * 2 * x) / n;
      pane(c, 0, z1, 0, 1, t - (x / n) * 0.5, t + (x / n) * 0.5, y + (i === 0 ? 0.034 : 0.024), y + h - 0.042, rgb('#3f5468'), 0.55 + 0.05 * ((j + i) % 4), 0.004);
    }
    for (let j = 0; j <= n; j++) {
      const t = -x + (j * 2 * x) / n;
      f.rbox(s, t - 0.007, z1, t + 0.007, z1 + 0.014, y, h + 0.012, gold);
    }
    for (const sx of [-1, 1]) {
      const d = z1 - z0;
      for (let j = 0; j < 2; j++) {
        const q = (j - 0.5) * d * 0.42;
        pane(c, sx * x, (z0 + z1) / 2, sx, 0, q - d * 0.12, q + d * 0.12, y + 0.03, y + h - 0.045, rgb('#3f5468'), 0.5, 0.004);
      }
    }
    f.rbox(s, -x - 0.012, z0 - 0.012, x + 0.012, z1 + 0.018, y + h - 0.02, 0.014, gold);
    neon(c, 0, z1 + 0.018, 0, 1, -x, x, y + h - 0.018, y + h - 0.01, rgb('#ffc860'), 1.2, 0.003);
    y += h;
  });
  // sunburst crown
  const cv = (tiers[3][1] + tiers[3][2]) / 2, fr = Math.min(hu * 0.26, 0.15 * k + 0.02);
  for (let i = 0; i < 7; i++) {
    const a = ((i + 0.5) / 7) * Math.PI;
    const z = cv + (i % 2) * 0.004;
    const tip: V3 = [Math.cos(a) * fr, y + Math.sin(a) * fr * 1.35, z];
    flag(c, [-0.022, y, z], [0.022, y, z], tip, i % 2 ? gold : jade);
    lamp(c, tip[0], tip[1] - 0.006, tip[2], 0.012, 0.012, 0.012, rgb('#ffe090'), 2.7);
  }
  f.cyl(f.b.m, 0, y, cv - 0.012, 0.006, fr * 1.9, gold, 6, 0.002);
  // entrance marquee and blade sign
  const z = tiers[0][2];
  f.rbox(s, -hu * 0.34, z + 0.003, hu * 0.34, z + 0.085, Y0 + 0.096, 0.042, jade, { top: gold });
  sign(c, 0, z + 0.085, 0, 1, -hu * 0.32, hu * 0.32, Y0 + 0.1, Y0 + 0.134, K(c, '#f4ecd4'), rgb('#ff4a6a'), 9, 0.004, 1.35);
  for (let i = 0; i < 6 + 3 * c.sz; i++) lamp(c, -hu * 0.32 + ((i + 0.5) * hu * 0.64) / (6 + 3 * c.sz), Y0 + 0.088, z + 0.076, 0.008, 0.008, 0.008, rgb('#fff0b0'), 2.7);
  const bu = tiers[1][0] + 0.05, bz = tiers[1][2] - 0.02;
  f.rbox(s, bu - 0.014, bz - 0.014, bu + 0.014, bz + 0.026, tiers[0][3], 0.22 * k, black, { top: gold });
  for (let i = 0; i < 6; i++) neon(c, bu, bz + 0.026, 0, 1, -0.01, 0.01, tiers[0][3] + 0.04 + i * 0.028 * k, tiers[0][3] + 0.04 + i * 0.028 * k + 0.019 * k, rgb('#70e8d8'), 1.35, 0.004);
  // terraces and street
  detail(f, () => {
    const ty = Y0 + tiers[0][3];
    for (const sx of [-1, 1]) {
      planter(c, sx * hu * 0.66, ty, -hv * 0.5, 0.05, 0.08, jade);
      cafeTable(c, sx * hu * 0.65, ty, -hv * 0.1, K(c, '#f4ecd4'), black);
    }
    for (let i = 0; i < 4; i++) {
      const u = (i < 2 ? -1 : 1) * (hu * 0.16 + (i % 2) * hu * 0.22);
      f.cyl(f.b.m, u, Y0, z + 0.14, 0.006, 0.036, gold, 6);
      if (i % 2 === 0) beam(c, [u, Y0 + 0.032, z + 0.14], [u + Math.sign(u) * hu * 0.22, Y0 + 0.032, z + 0.14], 0.004, K(c, '#a82a3a'));
    }
    car(f, -hu * 0.5, hv * 0.72, true, K(c, '#8a2438'), Y0);
    car(f, hu * 0.46, hv * 0.72, true, K(c, '#e8e0c8'), Y0);
  });
  for (const sx of [-1, 1]) {
    f.cyl(s, sx * hu * 0.78, Y0, hv * 0.46, 0.03, 0.04, black, 8, 0.036);
    lathe(c, sx * hu * 0.78, hv * 0.46, [[0.022, Y0 + 0.04], [0.03, Y0 + 0.08], [0, Y0 + 0.14]], 8, K(c, '#3f7c3a'));
  }
}

/** Sternwheeler bar: a moored paddle steamer with lit saloon decks, twin black funnels, a wheelhouse and a red wheel. */
function buildPaddleSteamerBar(lot: Lot): void {
  const c = mk(lot, 5423);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b2a88e');
  patch(c, -hu * 0.95, -hv * 0.92, hu * 0.95, hv * 0.4, '#3a7088', 0.003);
  const white = K(c, '#f4f1e8'), red = K(c, '#b83428'), black = K(c, '#26282c'), deckc = K(c, '#c49a66'), gold = K(c, '#d8ac48');
  const zc = -hv * 0.24, wid = Math.min(hv * 0.72, 0.56 * c.k);
  const cu = hu * 0.1, len = hu * 1.48, y1 = Y0 + 0.07;
  hull(c, cu, Y0 + 0.004, zc, len, wid, y1 - Y0 - 0.004, white, deckc);
  f.face(s, 0, zc + wid / 2, 0, 1, cu - len * 0.27, cu + len * 0.27, Y0 + 0.052, Y0 + 0.064, red, 0, 0.001);
  // two decks of saloons with galleries
  const decks: Array<[number, number, number, number]> = [[len * 0.34, wid * 0.32, y1, 0.11], [len * 0.27, wid * 0.25, y1 + 0.124, 0.09]];
  decks.forEach(([x, w, y, h], i) => {
    f.rbox(s, cu - x, zc - w, cu + x, zc + w, y, h, white);
    const n = Math.max(4, Math.round((2 * x) / 0.1));
    for (let j = 0; j < n; j++) {
      const t = cu - x + ((j + 0.5) * 2 * x) / n;
      archWin(c, 0, zc + w, 0, 1, t, y + 0.022, (x / n) * 0.56, h * 0.42, h * 0.17, rgb('#5a5a58'), false, 0.004, 0.75);
    }
    for (const sx of [-1, 1]) pane(c, cu + sx * x, zc, sx, 0, -w * 0.66, w * 0.66, y + 0.026, y + h - 0.03, rgb('#5a5a58'), 0.6, 0.004);
    f.rbox(s, cu - x - 0.04, zc - w - 0.035, cu + x + 0.04, zc + w + 0.035, y + h, 0.014, i ? red : white, { top: deckc });
    detail(f, () => {
      const nr = n * 2;
      for (let j = 0; j <= nr; j++) f.box(s, cu - x - 0.032 + (j * (2 * x + 0.064)) / nr, y + h + 0.014, zc + w + 0.029, 0.005, 0.03, 0.005, white);
      f.rbox(s, cu - x - 0.036, zc + w + 0.026, cu + x + 0.036, zc + w + 0.032, y + h + 0.044, 0.005, gold);
    });
  });
  const ry = y1 + 0.124 + 0.09 + 0.014;
  // wheelhouse and funnels
  f.rbox(s, cu + len * 0.08, zc - wid * 0.14, cu + len * 0.2, zc + wid * 0.14, ry, 0.066, white);
  pane(c, 0, zc + wid * 0.14, 0, 1, cu + len * 0.095, cu + len * 0.185, ry + 0.024, ry + 0.052, rgb('#4a5a68'), 0.6, 0.004);
  lathe(c, cu + len * 0.14, zc, [[wid * 0.2, ry + 0.066], [0, ry + 0.105]], 8, red);
  const fh = 0.2 * c.k;
  for (const d of [-1, 1]) {
    const u = cu - len * 0.1, v = zc + d * wid * 0.13;
    f.cyl(s, u, ry, v, 0.026, fh, black, 10);
    lathe(c, u, v, [[0.029, ry + fh * 0.62], [0.029, ry + fh * 0.76]], 10, red);
    lathe(c, u, v, [[0.027, ry + fh - 0.006], [0.042, ry + fh + 0.022], [0.028, ry + fh + 0.022]], 10, gold);
  }
  if (c.on) smokePuffs(f, cu - len * 0.1, ry + fh + 0.03, zc, 0.026 * c.k, 4, rgb('#b8b4ae'));
  // sternwheel
  const wu = cu - len / 2 - 0.02, wr = Math.min(hu * 0.95 + wu, 0.115 * c.k), wy = Y0 + wr + 0.004;
  const zz = wid * 0.3;
  const np = 10;
  for (let i = 0; i < np; i++) {
    const a = (i / np) * TAU;
    const pu = wu + Math.cos(a) * wr * 0.93, py = wy + Math.sin(a) * wr * 0.93;
    for (const d of [-1, 1]) beam(c, [wu, wy, zc + d * zz], [pu, py, zc + d * zz], 0.0045, red);
    beam(c, [pu, py, zc - zz - 0.006], [pu, py, zc + zz + 0.006], 0.008, shade(red, 0.85));
  }
  beam(c, [wu, wy, zc - zz - 0.02], [wu, wy, zc + zz + 0.02], 0.009, black);
  // gangway, quay, lamps and bunting
  f.rbox(s, -hu * 0.94, hv * 0.4, hu * 0.94, hv * 0.46, Y0, 0.03, K(c, '#bcb3a0'));
  sheet(c, [-0.045, Y0 + 0.04, hv * 0.48], [0.045, Y0 + 0.04, hv * 0.48], [0.045, y1 + 0.006, zc + wid / 2 - 0.02], [-0.045, y1 + 0.006, zc + wid / 2 - 0.02], deckc);
  sign(c, cu, zc + decks[0][1] + 0.035, 0, 1, -len * 0.2, len * 0.2, y1 + 0.108, y1 + 0.142, red, rgb('#ffe2a0'), 8, 0.004, 1.15);
  const top1 = ry + 0.12 * c.k + 0.09;
  f.box(f.b.m, cu + len * 0.3, y1, zc, 0.009, top1 - y1, 0.009, STEEL);
  beam(c, [cu + len * 0.3, top1, zc], [cu + len * 0.49, y1 + 0.004, zc], 0.0018, black);
  detail(f, () => {
    const FL = [rgb('#d8402a'), rgb('#f0c030'), rgb('#2c63c4'), rgb('#f4f0e4')];
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const u = cu + len * (0.3 + 0.19 * t), y = top1 + (y1 - top1) * t;
      flag(c, [u - 0.012, y, zc], [u + 0.012, y - 0.012, zc], [u - 0.004, y - 0.036, zc], FL[i % FL.length]);
    }
  });
  for (let i = 0; i < 1 + 2 * c.sz; i++) lampPost(f, -hu * 0.8 + (i * hu * 1.6) / (2 * c.sz), hv * 0.86, Y0, 0.1, c.on);
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.6 + (i * hu * 1.2) / Math.max(1, 2 * c.sz - 1);
    if (Math.abs(u) > 0.09) cafeTable(c, u, Y0, hv * 0.66, white, red);
  }
}

/** Gasholder food hall: a ring of iron columns and lattice hoops round a drum of stalls under a glazed dome. */
function buildGasholderFoodHall(lot: Lot): void {
  const c = mk(lot, 5424);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a7a096');
  const iron = K(c, '#8a3a2c'), brick = K(c, '#b8865c'), trim = K(c, '#eadfc4'), zinc = K(c, '#98a4aa');
  const R = Math.min(hu, hv) * 0.9, r = R * 0.74, cv = 0, h = 0.19 * c.k, H = 0.44 * c.k;
  patch(c, -R * 0.99, -R * 0.99, R * 0.99, R * 0.99, '#b7ac98', 0.003);
  const seg = 16;
  lathe(c, 0, cv, [[r, Y0], [r, Y0 + h]], seg, brick, s, Math.PI / seg);
  lathe(c, 0, cv, [[r * 1.035, Y0 + h - 0.016], [r * 1.035, Y0 + h + 0.014], [r * 0.94, Y0 + h + 0.014]], seg, trim, s, Math.PI / seg);
  const ap = r * Math.cos(Math.PI / seg), hw = r * Math.sin(Math.PI / seg) * 0.66;
  for (let i = 0; i < seg; i++) {
    const a = ((i + 1) / seg) * TAU;
    const nx = Math.cos(a), nv = Math.sin(a);
    archWin(c, nx * ap, cv + nv * ap, nx, nv, 0, Y0 + 0.02, hw, h * 0.5, hw * 0.8, i % 4 === 3 ? K(c, '#8a5a30') : K(c, '#4a6272'), false, 0.006, 0.7);
  }
  // dome with a lantern
  const dy = Y0 + h + 0.014, rise = 0.12 * c.k;
  lathe(c, 0, cv, [[r * 0.94, dy], [r * 0.72, dy + rise * 0.55]], seg, (i) => (i % 2 ? zinc : shade(zinc, 0.9)), s, Math.PI / seg);
  const gl = dayGlassTint(K(c, '#5a8290'), WARM_LIT, c.on, 0.15);
  lathe(c, 0, cv, [[r * 0.72, dy + rise * 0.55], [r * 0.4, dy + rise * 0.9]], seg, gl, f.b.g, Math.PI / seg, c.on ? 0.4 : 0);
  lathe(c, 0, cv, [[r * 0.4, dy + rise * 0.9], [r * 0.16, dy + rise]], seg, zinc, s, Math.PI / seg);
  lathe(c, 0, cv, [[r * 0.16, dy + rise], [r * 0.16, dy + rise + 0.045], [r * 0.2, dy + rise + 0.045], [0, dy + rise + 0.09]], 8, trim);
  lamp(c, 0, dy + rise + 0.087, cv, 0.018, 0.028, 0.018, rgb('#ffdc90'), 2.6);
  // the guide frame: columns, hoops and diagonal bracing
  const nc = 10 + 2 * (c.sz - 1);
  const col = Array.from({ length: nc }, (_, i): [number, number] => {
    const a = (i / nc) * TAU + 0.16;
    return [Math.cos(a) * R * 0.94, cv + Math.sin(a) * R * 0.94];
  });
  col.forEach(([u, v]) => {
    f.cyl(f.b.m, u, Y0, v, 0.016, H, iron, 6, 0.011);
    f.box(f.b.m, u, Y0 + H, v, 0.03, 0.018, 0.03, trim);
  });
  for (let i = 0; i < nc; i++) {
    const a = col[i], b = col[(i + 1) % nc];
    for (const y of [H * 0.66, H - 0.008]) beam(c, [a[0], Y0 + y, a[1]], [b[0], Y0 + y, b[1]], 0.0065, iron, f.b.m);
    detail(f, () => {
      beam(c, [a[0], Y0 + H * 0.66, a[1]], [b[0], Y0 + H - 0.01, b[1]], 0.0028, iron, f.b.m);
      beam(c, [b[0], Y0 + H * 0.66, b[1]], [a[0], Y0 + H - 0.01, a[1]], 0.0028, iron, f.b.m);
    });
    if (i % 2 === 0) lamp(c, a[0] * 0.95, Y0 + H * 0.56, cv + (a[1] - cv) * 0.95, 0.014, 0.022, 0.014, rgb('#ffc870'), 2.6);
  }
  // entrance porch and stalls in the yard corners
  const pz = cv + ap;
  f.rbox(s, -R * 0.24, pz - 0.03, R * 0.24, pz + 0.05, Y0, 0.13, brick, { top: trim });
  arch(c, 0, pz + 0.05, 0, 1, 0, Y0 + 0.004, R * 0.14, 0.06, 0.042, K(c, '#3a2a22'));
  archWin(c, 0, pz + 0.05, 0, 1, 0, Y0 + 0.008, R * 0.1, 0.05, 0.032, K(c, '#8a5a30'), false, 0.008, 0.75);
  sign(c, 0, pz + 0.05, 0, 1, -R * 0.2, R * 0.2, Y0 + 0.11, Y0 + 0.128, K(c, '#2e3a44'), rgb('#ffd878'), 7, 0.006, 1.2);
  const CAN = [rgb('#d8502a'), rgb('#2f8a8a'), rgb('#e0a82f'), rgb('#5a8a3c')];
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b], i) => {
    const u = a * (hu * 0.82), v = b * (hv * 0.82);
    f.box(s, u, Y0, v, 0.07 * c.k, 0.036, 0.05 * c.k, OAK, { top: rgb('#d8b878') });
    f.box(f.b.m, u, Y0 + 0.036, v, 0.006, 0.05, 0.006, STEEL);
    lathe(c, u, v, [[0.058 * c.k, Y0 + 0.082], [0, Y0 + 0.082 + 0.035 * c.k]], 8, weatherCol(c.lot, sp(c, CAN, i)));
  });
}

/** Clocktower food hall: a long arched brick hall with a glazed roof lantern and a tall clock tower at one end. */
function buildClocktowerFoodHall(lot: Lot): void {
  const c = mk(lot, 5425);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b6ae9c');
  const brick = K(c, '#b35a3c'), stone = K(c, '#eadcbc'), slate = K(c, '#4f6470'), dark = K(c, '#34281e');
  const tw = Math.min(hu * 0.19, hv * 0.26);
  const u0 = -hu * 0.86 + tw * 2, u1 = hu * 0.84, v0 = -hv * 0.7, v1 = hv * 0.22, h = 0.19 * (1 + (c.sz - 1) * 0.2);
  f.rbox(s, u0, v0, u1, v1, Y0, h, brick, { top: slate });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.028, stone);
  const n = Math.max(3, Math.round((u1 - u0) / 0.18));
  for (let i = 0; i < n; i++) {
    const t = u0 + ((i + 0.5) * (u1 - u0)) / n, w = ((u1 - u0) / n) * 0.33;
    arch(c, 0, v1, 0, 1, t, Y0 + 0.03, w + 0.012, h * 0.45, w + 0.014, stone);
    archWin(c, 0, v1, 0, 1, t, Y0 + 0.032, w, h * 0.45, w, K(c, '#4a5a64'), false, 0.008, 0.65);
    f.rbox(s, t + (u1 - u0) / n / 2 - 0.009, v1, t + (u1 - u0) / n / 2 + 0.009, v1 + 0.014, Y0 + 0.028, h - 0.05, stone);
  }
  for (const q of [-0.22, 0.22]) archWin(c, u1, (v0 + v1) / 2, 1, 0, q * (v1 - v0), Y0 + 0.03, (v1 - v0) * 0.13, h * 0.45, (v1 - v0) * 0.13, K(c, '#4a5a64'), false, 0.006, 0.6);
  const rt = pitchedRoof(f, u0, v0, u1, v1, Y0 + h, 0.14, slate, { kind: 'gable', ridgeU: true, overhang: 0.022, gableWall: brick, trim: stone });
  // lantern clerestory riding on the ridge
  const vm = (v0 + v1) / 2, lw = Math.min(0.09, hv * 0.16), l0 = u0 + (u1 - u0) * 0.12, l1 = u1 - (u1 - u0) * 0.12;
  f.rbox(s, l0, vm - lw, l1, vm + lw, rt - 0.075, 0.11, stone);
  const nl = Math.round((l1 - l0) / 0.08);
  for (let i = 0; i < nl; i++) {
    const t = l0 + ((i + 0.5) * (l1 - l0)) / nl;
    pane(c, 0, vm + lw, 0, 1, t - 0.028, t + 0.028, rt - 0.012, rt + 0.024, rgb('#4a6472'), 0.7, 0.004);
  }
  pitchedRoof(f, l0, vm - lw, l1, vm + lw, rt + 0.035, 0.06, K(c, '#5a9a86'), { kind: 'hip', overhang: 0.018, trim: stone });
  // clock tower
  const tu = u0 - tw, tv = v1 - tw + 0.04, th = 0.5 * c.k;
  f.rbox(s, tu - tw, tv - tw, tu + tw - 0.002, tv + tw, Y0, th, shade(brick, 1.05), { top: stone });
  for (const y of [Y0 + h, Y0 + th * 0.68]) f.rbox(s, tu - tw - 0.012, tv - tw - 0.012, tu + tw + 0.01, tv + tw + 0.012, y, 0.016, stone);
  arch(c, 0, tv + tw, 0, 1, tu, Y0 + 0.004, tw * 0.48, 0.07, tw * 0.48, dark);
  archWin(c, 0, tv + tw, 0, 1, tu, Y0 + 0.008, tw * 0.32, 0.062, tw * 0.32, K(c, '#8a5a30'), false, 0.008, 0.75);
  archWin(c, 0, tv + tw, 0, 1, tu, Y0 + th * 0.46, tw * 0.22, th * 0.12, tw * 0.22, K(c, '#4a5a64'), false, 0.006);
  const cy = Y0 + th * 0.85, cr = tw * 0.62;
  disc(c, tu, cy, tv + tw + 0.005, cr, stone, 14);
  disc(c, tu, cy, tv + tw + 0.009, cr * 0.82, c.on ? rgb('#f4ecd0') : rgb('#d8d0b8'), 14, c.on ? f.b.e : s, c.on ? 2.7 : 0);
  f.rbox(s, tu - 0.003, tv + tw + 0.01, tu + 0.003, tv + tw + 0.014, cy, cr * 0.66, dark);
  f.rbox(s, tu, tv + tw + 0.015, tu + cr * 0.5, tv + tw + 0.019, cy - 0.003, 0.006, dark);
  lathe(c, tu, tv, [[tw * 1.45, Y0 + th + 0.002], [tw * 0.6, Y0 + th + tw * 0.9], [0, Y0 + th + tw * 2.5]], 4, slate, s, Math.PI / 4);
  f.box(f.b.m, tu, Y0 + th + tw * 2.4, tv, 0.006, 0.055, 0.006, K(c, '#d8ac48'));
  // stalls under striped canopies along the front
  const CA = [rgb('#c8412f'), rgb('#2f7a58'), rgb('#d89a28'), rgb('#3a64a0')];
  const ns = 2 * c.sz + 1;
  for (let i = 0; i < ns; i++) {
    const t = u0 + ((i + 0.5) * (u1 - u0)) / ns, w = Math.min(0.085, ((u1 - u0) / ns) * 0.4);
    const sv = hv * 0.6;
    const col = weatherCol(c.lot, sp(c, CA, i));
    f.box(s, t, Y0, sv, w * 2, 0.034, 0.055, OAK, { top: rgb('#d8c090') });
    for (const d of [-1, 1]) f.box(f.b.m, t + d * w * 0.9, Y0 + 0.034, sv - 0.022, 0.006, 0.06, 0.006, STEEL);
    sheet(c, [t - w, Y0 + 0.078, sv + 0.05], [t + w, Y0 + 0.078, sv + 0.05], [t + w, Y0 + 0.106, sv - 0.04], [t - w, Y0 + 0.106, sv - 0.04], col);
    detail(f, () => {
      for (let k = 0; k < 3; k++) crate(c, t - w * 0.55 + k * w * 0.55, Y0 + 0.034, sv + 0.006, sp(c, CA, i + k, 1), 0.03, 0.016);
    });
  }
}
/** Gambrel-barn brewery: a red barn with a double-pitch roof and white braced doors, a grain silo and hop trellises. */
function buildGambrelBarnBrewery(lot: Lot): void {
  const c = mk(lot, 5426);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b3a484');
  const red = K(c, '#a93226'), white = K(c, '#f2ecdc'), roof = K(c, '#54606a'), steel = K(c, '#bcc4c8');
  const u0 = -hu * 0.78, u1 = hu * 0.3, v0 = -hv * 0.8, v1 = hv * 0.12, wh = 0.17 * (1 + (c.sz - 1) * 0.2);
  const um = (u0 + u1) / 2, w = (u1 - u0) / 2;
  const y = Y0 + wh;
  f.rbox(s, u0, v0, u1, v1, Y0, wh, red, { top: shade(red, 0.8) });
  const rise = 0.2 * c.k;
  const prof: Array<[number, number]> = [[w, 0], [w * 0.68, rise * 0.64], [0, rise]];
  // gable ends
  for (const [zf, sgn] of [[v1, 1], [v0, -1]] as const) {
    const P2 = (du: number, dy: number): V3 => [um + du * sgn, y + dy, zf];
    f.quad(s, P2(-w, 0), P2(w, 0), P2(w * 0.68, rise * 0.64), P2(-w * 0.68, rise * 0.64), red);
    f.tri(s, P2(-w * 0.68, rise * 0.64), P2(w * 0.68, rise * 0.64), P2(0, rise), red);
  }
  // double-pitch roof slabs, lifted just clear of the gables, with a white bargeboard
  const lift = 0.008, ov = 0.026;
  for (let j = 0; j < 2; j++) {
    const [a, ya] = prof[j], [b, yb] = prof[j + 1];
    const col = j ? shade(roof, 1.18) : roof;
    const ea = j === 0 ? 0.022 : 0;
    f.quad(s, [um + a + ea, y + ya + lift, v1 + ov], [um + a + ea, y + ya + lift, v0 - ov], [um + b, y + yb + lift, v0 - ov], [um + b, y + yb + lift, v1 + ov], col);
    f.quad(s, [um - a - ea, y + ya + lift, v0 - ov], [um - a - ea, y + ya + lift, v1 + ov], [um - b, y + yb + lift, v1 + ov], [um - b, y + yb + lift, v0 - ov], col);
    for (const sx of [-1, 1]) beam(c, [um + sx * a, y + ya + lift - 0.004, v1 + ov], [um + sx * b, y + yb + lift - 0.004, v1 + ov], 0.008, white);
  }
  // cupola with vane
  const cv = (v0 + v1) / 2;
  f.box(s, um, y + rise - 0.01, cv, 0.08, 0.07, 0.08, white);
  lathe(c, um, cv, [[0.07, y + rise + 0.06], [0, y + rise + 0.12]], 4, roof, s, Math.PI / 4);
  f.box(f.b.m, um, y + rise + 0.11, cv, 0.005, 0.05, 0.005, STEEL);
  flag(c, [um, y + rise + 0.155, cv], [um + 0.05, y + rise + 0.142, cv], [um, y + rise + 0.132, cv], K(c, '#2c2c30'));
  // braced doors, hayloft window and sign
  const dw = w * 0.32;
  for (const sx of [-1, 1]) {
    const t = um + sx * (dw + 0.006);
    f.face(s, 0, v1, 0, 1, t - dw, t + dw, Y0 + 0.004, Y0 + wh * 0.78, white, 0, 0.004);
    f.face(s, 0, v1, 0, 1, t - dw + 0.012, t + dw - 0.012, Y0 + 0.016, Y0 + wh * 0.78 - 0.012, shade(red, 0.86), 0, 0.007);
    beam(c, [t - dw + 0.008, Y0 + 0.014, v1 + 0.013], [t + dw - 0.008, Y0 + wh * 0.76, v1 + 0.013], 0.005, white);
    beam(c, [t - dw + 0.008, Y0 + wh * 0.76, v1 + 0.02], [t + dw - 0.008, Y0 + 0.014, v1 + 0.02], 0.005, white);
  }
  pane(c, 0, v1, 0, 1, um - 0.042, um + 0.042, y + rise * 0.14, y + rise * 0.48, rgb('#5a5a50'), 0.75, 0.004);
  sign(c, 0, v1, 0, 1, um - w * 0.5, um + w * 0.5, Y0 + wh * 0.83, y + 0.008, white, rgb('#e8502a'), 7, 0.006, 1.15);
  for (const sx of [-1, 1]) {
    pane(c, 0, v1, 0, 1, um + sx * w * 0.82 - 0.028, um + sx * w * 0.82 + 0.028, Y0 + wh * 0.3, Y0 + wh * 0.62, rgb('#4a5a64'), 0.6, 0.004);
    lamp(c, um + sx * w * 0.66, Y0 + wh * 0.66, v1 + 0.014, 0.016, 0.024, 0.014, rgb('#ffb850'), 2.6);
  }
  // silo
  const su = hu * 0.62, sv = -hv * 0.46, sr = Math.min(hu, hv) * 0.19, sh = 0.42 * c.k;
  lathe(c, su, sv, [[sr, Y0], [sr, Y0 + sh]], 12, (i) => (i % 2 ? steel : shade(steel, 0.9)), f.b.m);
  for (let k = 1; k < 4; k++) lathe(c, su, sv, [[sr * 1.03, Y0 + (sh * k) / 4 - 0.006], [sr * 1.03, Y0 + (sh * k) / 4 + 0.006]], 12, roof, f.b.m);
  lathe(c, su, sv, [[sr * 1.05, Y0 + sh], [sr * 0.78, Y0 + sh + sr * 0.56], [0, Y0 + sh + sr * 0.82]], 12, K(c, '#8c969c'), f.b.m);
  beam(c, [su - sr * 0.7, Y0 + sh, sv], [um + w * 0.6, y + rise * 0.6, sv], 0.008, STEEL, f.b.m);
  // hop trellis and the yard
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = hu * 0.42 + (i % 2) * hu * 0.34, v = -hv * 0.06 + Math.floor(i / 2) * hv * 0.34;
    for (const d of [-0.05, 0.05]) f.box(s, u + d, Y0, v, 0.012, 0.13, 0.012, OAK_DARK);
    beam(c, [u - 0.064, Y0 + 0.128, v], [u + 0.064, Y0 + 0.128, v], 0.005, OAK_DARK);
    detail(f, () => {
      for (const d of [-0.05, 0.05]) for (let k = 0; k < 3; k++) f.ellipsoid(s, u + d, Y0 + 0.035 + k * 0.034, v, 0.021, 0.024, 0.021, sp(c, [K(c, '#6a9a3a'), K(c, '#8ab04a'), K(c, '#578232')], k, i), 6, 3);
    });
  }
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = -hu * 0.66 + (i * hu * 1.0) / (1 + c.sz);
    trestle(c, u, Y0, hv * 0.34, hv * 0.72);
  }
  detail(f, () => {
    for (let i = 0; i < 3; i++) barrel(c, u0 + 0.05 + i * 0.044, Y0, v1 + 0.08, 0.02, 0.042);
    barrel(c, u0 + 0.072, Y0 + 0.042, v1 + 0.08, 0.018, 0.038);
  });
}

/** Western mercantile: a tall stepped false front, deep plank porch, hitching rail, stacked goods and a covered wagon. */
function buildFalseFrontMercantile(lot: Lot): void {
  const c = mk(lot, 5427);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c2a678');
  const wood = K(c, '#b07a48'), dark = K(c, '#6a452a'), paint = K(c, '#2f6a70'), cream = K(c, '#f0e2c0'), tin = K(c, '#8a9298');
  const u0 = -hu * 0.8, u1 = hu * 0.44, v0 = -hv * 0.82, v1 = -hv * 0.02, h = 0.17;
  const um = (u0 + u1) / 2, w = (u1 - u0) / 2;
  f.rbox(s, u0, v0, u1, v1, Y0, h, wood, { top: shade(wood, 0.8) });
  pitchedRoof(f, u0 + 0.01, v0, u1 - 0.01, v1 - 0.05, Y0 + h, 0.1, tin, { kind: 'gable', ridgeU: false, overhang: 0.02, gableWall: wood, trim: dark });
  // the false front with its stepped crown
  const fz0 = v1 - 0.03, fz1 = v1 + 0.008, fh = h + 0.11;
  f.rbox(s, u0 - 0.008, fz0, u1 + 0.008, fz1, Y0, fh, paint);
  f.rbox(s, um - w * 0.56, fz0, um + w * 0.56, fz1, Y0 + fh, 0.07, paint);
  f.rbox(s, u0 - 0.026, fz0 - 0.012, um - w * 0.56, fz1 + 0.02, Y0 + fh, 0.018, cream);
  f.rbox(s, um + w * 0.56, fz0 - 0.012, u1 + 0.026, fz1 + 0.02, Y0 + fh, 0.018, cream);
  f.rbox(s, um - w * 0.56 - 0.014, fz0 - 0.012, um + w * 0.56 + 0.014, fz1 + 0.02, Y0 + fh + 0.07, 0.022, cream);
  sign(c, 0, fz1, 0, 1, um - w * 0.5, um + w * 0.5, Y0 + fh - 0.035, Y0 + fh + 0.052, cream, rgb('#c8402a'), 6, 0.006, 1.1);
  // shopfront windows and door
  f.face(s, 0, fz1, 0, 1, um - 0.045, um + 0.045, Y0 + 0.02, Y0 + 0.125, cream, 0, 0.004);
  f.face(s, 0, fz1, 0, 1, um - 0.033, um + 0.033, Y0 + 0.022, Y0 + 0.115, dark, 0, 0.007);
  for (const sx of [-1, 1]) {
    const t = um + sx * w * 0.6;
    f.face(s, 0, fz1, 0, 1, t - w * 0.3, t + w * 0.3, Y0 + 0.04, Y0 + 0.128, cream, 0, 0.004);
    pane(c, 0, fz1, 0, 1, t - w * 0.26, t + w * 0.26, Y0 + 0.05, Y0 + 0.118, rgb('#5a6460'), 0.65, 0.007);
    f.face(s, 0, fz1, 0, 1, t - 0.003, t + 0.003, Y0 + 0.05, Y0 + 0.118, cream, 0, 0.01);
  }
  pane(c, u0, (v0 + v1) / 2, -1, 0, -0.04, 0.04, Y0 + 0.055, Y0 + 0.115, rgb('#5a6460'), 0.55, 0.004);
  pane(c, u1, (v0 + v1) / 2, 1, 0, -0.04, 0.04, Y0 + 0.055, Y0 + 0.115, rgb('#5a6460'), 0.55, 0.004);
  // porch
  const pz = Math.min(hv * 0.42, fz1 + 0.17);
  f.rbox(s, u0 - 0.01, fz1, u1 + 0.01, pz, Y0, 0.022, K(c, '#c8a070'), { top: K(c, '#d8b684') });
  const np = 2 + 2 * c.sz;
  for (let i = 0; i < np; i++) f.box(s, u0 + 0.012 + (i * (u1 - u0 - 0.024)) / (np - 1), Y0 + 0.022, pz - 0.016, 0.014, 0.125, 0.014, cream);
  const nr = Math.round((u1 - u0) / 0.075);
  for (let i = 0; i < nr; i++) {
    const a = u0 - 0.016 + (i * (u1 - u0 + 0.032)) / nr, b = a + (u1 - u0 + 0.032) / nr;
    sheet(c, [a, Y0 + 0.143, pz + 0.012], [b, Y0 + 0.143, pz + 0.012], [b, Y0 + 0.176, fz1 + 0.008], [a, Y0 + 0.176, fz1 + 0.008], i % 2 ? tin : shade(tin, 0.84));
  }
  lamp(c, um + 0.07, Y0 + 0.096, fz1 + 0.018, 0.018, 0.028, 0.016, rgb('#ffb850'), 2.6);
  // hitching rail, goods, wagon and water tower
  const hz = pz + 0.07;
  for (const a of [u0 + 0.05, um - 0.12, um + 0.12, u1 - 0.05]) f.box(s, a, Y0, hz, 0.012, 0.06, 0.012, dark);
  beam(c, [u0 + 0.05, Y0 + 0.055, hz], [um - 0.12, Y0 + 0.055, hz], 0.005, dark);
  beam(c, [um + 0.12, Y0 + 0.055, hz], [u1 - 0.05, Y0 + 0.055, hz], 0.005, dark);
  detail(f, () => {
    for (let i = 0; i < 2 * c.sz + 1; i++) {
      const u = u0 + 0.045 + i * 0.05;
      if (u > um - 0.08) break;
      barrel(c, u, Y0 + 0.022, fz1 + 0.04, 0.02, 0.042);
    }
    for (let i = 0; i < 3; i++) f.ellipsoid(s, um + w * 0.44 + i * 0.045, Y0 + 0.044, fz1 + 0.05, 0.026, 0.024, 0.022, cream, 7, 4);
    crate(c, u1 - 0.04, Y0 + 0.022, fz1 + 0.1, wood, 0.05, 0.04);
  });
  const wu = hu * 0.66, wv = hv * 0.52, wl = Math.min(0.19, hu * 0.24);
  f.rbox(s, wu - 0.055, wv - wl / 2, wu + 0.055, wv + wl / 2, Y0 + 0.035, 0.038, K(c, '#8a5a34'), { top: dark });
  f.barrelV(s, wu - 0.062, wu + 0.062, wv - wl * 0.44, wv + wl * 0.44, Y0 + 0.073, 0.075, cream, 8, 0, shade(cream, 0.7));
  for (const d of [-0.062, 0.062]) {
    for (const q of [-0.32, 0.32]) {
      const sgn = d < 0 ? -1 : 1;
      const cy = Y0 + 0.034, cz = wv + q * wl;
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * TAU, a1 = ((i + 1) / 8) * TAU;
        flag(c, [wu + d + sgn * 0.001, cy, cz], [wu + d + sgn * 0.001, cy + Math.sin(a0) * 0.033, cz + Math.cos(a0) * 0.033], [wu + d + sgn * 0.001, cy + Math.sin(a1) * 0.033, cz + Math.cos(a1) * 0.033], dark);
      }
    }
  }
  const tu = hu * 0.66, tv = -hv * 0.52, r = Math.min(hu, hv) * 0.16, ly = 0.22 * c.k;
  for (const du of [-1, 1]) for (const dv of [-1, 1]) beam(c, [tu + du * r, Y0, tv + dv * r], [tu + du * r * 0.66, Y0 + ly, tv + dv * r * 0.66], 0.008, dark);
  lathe(c, tu, tv, [[r, Y0 + ly], [r, Y0 + ly + r * 1.3]], 10, (i) => (i % 2 ? wood : shade(wood, 0.86)));
  lathe(c, tu, tv, [[r * 1.03, Y0 + ly + r * 0.3], [r * 1.03, Y0 + ly + r * 0.42]], 10, tin);
  lathe(c, tu, tv, [[r * 1.14, Y0 + ly + r * 1.3], [0, Y0 + ly + r * 1.95]], 10, tin);
}

/** Dairy bar beside a giant milk bottle, with a tiled counter, striped parasols and a black-and-white cow. */
function buildMilkBottleDairy(lot: Lot): void {
  const c = mk(lot, 5428);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#bdb8aa');
  patch(c, -hu * 0.9, hv * 0.3, hu * 0.9, hv * 0.92, '#86aa58', 0.003);
  const milk = K(c, '#f4f2ea'), blue = K(c, '#2f68b0'), red = K(c, '#d03a30'), tile = K(c, '#bfe0e8');
  const bu = -hu * 0.46, bv = -hv * 0.3, r = Math.min(hu, hv) * 0.3, H = r * 3.1;
  lathe(c, bu, bv, [[r, Y0], [r * 1.02, Y0 + H * 0.56], [r * 0.82, Y0 + H * 0.69], [r * 0.5, Y0 + H * 0.8], [r * 0.46, Y0 + H * 0.93]], 14, milk);
  lathe(c, bu, bv, [[r * 0.56, Y0 + H * 0.92], [r * 0.56, Y0 + H]], 14, red);
  lathe(c, bu, bv, [[r * 0.56, Y0 + H], [r * 0.3, Y0 + H + r * 0.1], [0, Y0 + H + r * 0.13]], 14, shade(red, 1.15));
  lathe(c, bu, bv, [[r * 1.04, Y0 + H * 0.26], [r * 1.045, Y0 + H * 0.47]], 14, blue);
  const ap = r * 1.045 * Math.cos(Math.PI / 14) + 0.003;
  for (let k = 2; k <= 4; k++) {
    const a = ((k + 0.5) / 14) * TAU;
    neon(c, bu + Math.cos(a) * ap, bv + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -r * 0.13, r * 0.13, Y0 + H * 0.31, Y0 + H * 0.42, rgb('#fff4d0'), 1.15, 0.003);
  }
  f.face(s, 0, bv + r * 0.99, 0, 1, bu - r * 0.22, bu + r * 0.22, Y0 + 0.004, Y0 + Math.min(0.1, H * 0.2), blue, 0, 0.012);
  // tiled dairy bar
  const u0 = -hu * 0.08, u1 = hu * 0.84, v0 = -hv * 0.74, v1 = hv * 0.06;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: tile, trim: milk, gh: 0.16, cornice: false, shop: true, top: K(c, '#8a9aa0'), plinth: blue });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.16, milk, blue, rgb('#fff4d0'));
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0 + 0.098, red, milk, 0.085);
  f.rbox(s, u0 - 0.03, v0 - 0.02, u1 + 0.03, v1 + 0.04, top, 0.028, milk);
  f.rbox(s, u0 - 0.016, v0 - 0.008, u1 + 0.016, v1 + 0.025, top + 0.028, 0.012, red);
  neon(c, 0, v1 + 0.04, 0, 1, u0, u1, top + 0.008, top + 0.018, rgb('#70d8ff'), 1.25, 0.004);
  // ice-cream scoop sign on the roof
  const su = u1 - 0.12, sv = (v0 + v1) / 2;
  lathe(c, su, sv, [[0.012, top + 0.04], [0.05, top + 0.1]], 10, K(c, '#d8a058'));
  f.ellipsoid(s, su, top + 0.12, sv, 0.052, 0.04, 0.052, K(c, '#f8c0c8'), 10, 5);
  f.ellipsoid(s, su, top + 0.165, sv, 0.04, 0.03, 0.04, K(c, '#f4e8c0'), 10, 5);
  // counter, parasols, crates of bottles and the cow
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.02 + (i * hu * 0.78) / Math.max(1, 2 * c.sz - 1);
    const v = hv * 0.54 + (i % 2) * hv * 0.14;
    cafeTable(c, u, Y0 + 0.003, v, milk, blue);
    detail(f, () => {
      f.cyl(f.b.m, u + 0.012, Y0 + 0.003, v + 0.012, 0.003, 0.09, STEEL, 5);
      lathe(c, u + 0.012, v + 0.012, [[0.058, Y0 + 0.085], [0, Y0 + 0.115]], 8, (k) => (k % 2 ? milk : weatherCol(c.lot, sp(c, [rgb('#d03a30'), rgb('#2f68b0'), rgb('#e0a028')], i))));
    });
  }
  const mu = -hu * 0.56, mv = hv * 0.58;
  f.box(s, mu, Y0 + 0.04, mv, 0.11, 0.052, 0.054, milk);
  f.box(s, mu + 0.072, Y0 + 0.07, mv, 0.044, 0.04, 0.04, milk);
  f.box(s, mu + 0.098, Y0 + 0.068, mv, 0.014, 0.022, 0.032, K(c, '#e8a8a0'));
  for (const du of [-0.036, 0.036]) for (const dv of [-0.016, 0.016]) f.box(s, mu + du, Y0 + 0.003, mv + dv, 0.014, 0.038, 0.012, K(c, '#2a2a2c'));
  f.face(s, mu, mv + 0.027, 0, 1, -0.038, -0.006, Y0 + 0.05, Y0 + 0.082, K(c, '#2a2a2c'), 0, 0.002);
  f.face(s, mu, mv + 0.027, 0, 1, 0.016, 0.04, Y0 + 0.062, Y0 + 0.09, K(c, '#2a2a2c'), 0, 0.002);
  detail(f, () => {
    for (let i = 0; i < 6; i++) lathe(c, u1 - 0.03 - (i % 3) * 0.03, v1 + 0.11 + Math.floor(i / 3) * 0.03, [[0.01, Y0], [0.01, Y0 + 0.028], [0.005, Y0 + 0.04], [0, Y0 + 0.042]], 6, milk);
    tree(c, hu * 0.76, Y0, hv * 0.74, 0.07, K(c, '#5a9440'), 0.045);
  });
}
// ============================================================================
// AGE III (minEra 4-5)
// ============================================================================

/** Gridshell market: a rolling timber lattice roof, glazed and planked in a diamond weave, over lanes of stalls. */
function buildGridshellMarket(lot: Lot): void {
  const c = mk(lot, 5429);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#bab4a6');
  const timber = K(c, '#d8a862'), leafy = K(c, '#e8e0c8'), dark = K(c, '#8a6a40');
  const x = hu * 0.9, z = hv * 0.7, cv = -hv * 0.16;
  const nu = 8 + 4 * c.sz, nv = 6 + 2 * c.sz;
  const base = 0.14, rise = 0.19 * c.k;
  const pt = (i: number, j: number): V3 => {
    const a = i / nu, b = j / nv;
    const wave = 0.55 + 0.45 * Math.sin(a * Math.PI * (c.sz >= 2 ? 3 : 2) - Math.PI * 0.5);
    const arc = Math.sin(b * Math.PI);
    return [-x + a * 2 * x, Y0 + base * (0.45 + 0.55 * arc) + rise * wave * arc, cv - z + b * 2 * z];
  };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = pt(i, j + 1), b = pt(i + 1, j + 1), d = pt(i + 1, j), e = pt(i, j);
      if ((i + j) % 3 === 0) {
        glassQuad(c, a, b, d, e, K(c, '#6a9098'), 0.45);
        f.quad(s, e, d, b, a, dark);
      } else {
        sheet(c, a, b, d, e, (i + j) % 2 ? leafy : shade(leafy, 0.92));
      }
    }
  }
  const lift = (p: V3): V3 => [p[0], p[1] + 0.015, p[2]];
  for (let i = 0; i <= nu; i += 2) for (let j = 0; j < nv; j++) beam(c, lift(pt(i, j)), lift(pt(i, j + 1)), 0.0065, timber);
  for (const j of [0, Math.round(nv / 2), nv]) for (let i = 0; i < nu; i++) beam(c, lift(pt(i, j)), lift(pt(i + 1, j)), 0.008, timber);
  // splayed tree columns along both eaves
  const np = 2 + c.sz;
  for (let k = 0; k < np; k++) {
    const i = Math.round((k * nu) / (np - 1));
    for (const j of [0, nv]) {
      const p = pt(i, j);
      const bu = Math.max(-x + 0.02, Math.min(x - 0.02, p[0]));
      beam(c, [bu, Y0, p[2]], [p[0], p[1] - 0.004, p[2]], 0.012, dark);
    }
  }
  // stalls under the shell and out front
  const PR = [rgb('#d8402a'), rgb('#e8a020'), rgb('#4e9a3c'), rgb('#8a3a8c'), rgb('#e8d050'), rgb('#2f8a9a')];
  const nl = 2 + 2 * c.sz;
  for (let i = 0; i < nl; i++) {
    const u = -x * 0.82 + (i * x * 1.64) / (nl - 1);
    for (const [v, dv] of [[cv - z * 0.45, 0], [cv + z * 0.4, 1]]) {
      f.box(s, u, Y0, v, 0.085, 0.036, 0.06, K(c, '#9a6b3f'), { top: sp(c, PR, i, dv) });
      lamp(c, u, Y0 + 0.094, v, 0.014, 0.012, 0.014, rgb('#ffe2a0'), 2.6);
      detail(f, () => {
        f.box(f.b.m, u, Y0 + 0.036, v - 0.026, 0.006, 0.072, 0.006, STEEL);
        for (let k = 0; k < 3; k++) crate(c, u - 0.028 + k * 0.028, Y0 + 0.036, v + 0.006, sp(c, PR, i + k, dv + 1), 0.024, 0.014);
      });
    }
  }
  sign(c, 0, hv * 0.8, 0, 1, -hu * 0.26, hu * 0.26, Y0 + 0.078, Y0 + 0.128, K(c, '#2e4a38'), rgb('#e8ffb0'), 7, 0.004, 1.25);
  for (const u of [-hu * 0.24, hu * 0.24]) f.box(f.b.m, u, Y0, hv * 0.8 - 0.004, 0.012, 0.09, 0.008, STEEL);
  detail(f, () => {
    for (const u of [-hu * 0.72, -hu * 0.5, hu * 0.5, hu * 0.72]) planter(c, u, Y0, hv * 0.82, 0.08, 0.04);
    for (let i = 0; i < c.sz + 1; i++) cafeTable(c, -hu * 0.6 + i * 0.13, Y0, hv * 0.66, K(c, '#f0e8d4'));
  });
}

/** Pillow-dome market: a cluster of translucent bubble domes ringed with ribs, with airlock doors and grow beds. */
function buildBubbleDomeMarket(lot: Lot): void {
  const c = mk(lot, 5430);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#8fa070');
  patch(c, -hu * 0.9, hv * 0.24, hu * 0.9, hv * 0.9, '#c8c4b8', 0.003);
  const frame = K(c, '#f0f2ee'), plinth = K(c, '#a8aca8');
  const R = Math.min(hu, hv) * 0.5;
  const domes: Array<[number, number, number, string]> = [
    [-hu * 0.3, -hv * 0.32, R, '#8ac4c8'], [hu * 0.47, -hv * 0.42, R * 0.72, '#b8d8a0'], [hu * 0.46, hv * 0.16, R * 0.54, '#e0c8a0'],
  ];
  if (c.sz >= 3) domes.push([-hu * 0.7, hv * 0.3, R * 0.4, '#b0c0e0']);
  const seg = 14;
  domes.forEach(([u, v, r, tint], di) => {
    const h = r * (di === 0 ? 0.92 : 0.84);
    lathe(c, u, v, [[r, Y0], [r, Y0 + 0.045]], seg, plinth);
    const prof: Array<[number, number]> = [0, 0.26, 0.52, 0.74, 0.9].map((t): [number, number] => {
      const a = (t * Math.PI) / 2;
      return [Math.cos(a) * r, Y0 + 0.045 + Math.sin(a) * h];
    });
    prof.push([0, Y0 + 0.045 + h]);
    const g = dayGlassTint(K(c, tint), WARM_LIT, c.on, 0.15);
    lathe(c, u, v, prof, seg, (i, j) => shade(g, (i + j) % 2 ? 1.0 : 0.86), f.b.g, 0, c.on ? 0.34 : 0);
    // ribs sit just outside the pillows
    for (let j = 1; j < prof.length - 1; j++) {
      const [rr, y] = prof[j];
      lathe(c, u, v, [[rr * 1.018, y - 0.004], [rr * 1.006, y + 0.006]], seg, frame);
    }
    detail(f, () => {
      for (let i = 0; i < seg; i += 2) {
        const a = (i / seg) * TAU;
        for (let j = 0; j + 1 < prof.length; j++) {
          const [r0, y0] = prof[j], [r1, y1] = prof[j + 1];
          beam(c, [u + Math.cos(a) * (r0 + 0.008), y0 + 0.003, v + Math.sin(a) * (r0 + 0.008)], [u + Math.cos(a) * (r1 + 0.008), y1 + 0.003, v + Math.sin(a) * (r1 + 0.008)], 0.0032, frame);
        }
      }
    });
    f.cyl(s, u, Y0 + 0.038 + h, v, r * 0.13, 0.03, frame, 8, r * 0.1);
    lamp(c, u, Y0 + 0.068 + h, v, 0.02, 0.014, 0.02, rgb('#a0f0ff'), 2.6);
    if (di < 2) {
      const z = v + r * 1.04;
      f.rbox(s, u - r * 0.24, v + r * 0.84, u + r * 0.24, z, Y0, 0.085, frame, { top: plinth });
      pane(c, 0, z, 0, 1, u - r * 0.16, u + r * 0.16, Y0 + 0.008, Y0 + 0.064, rgb('#4a7078'), 0.7, 0.004);
      neon(c, 0, z, 0, 1, u - r * 0.18, u + r * 0.18, Y0 + 0.07, Y0 + 0.08, rgb('#70ffb0'), 1.2, 0.004);
    }
  });
  const GR = [rgb('#4e9a3c'), rgb('#6ab04a'), rgb('#c8402a'), rgb('#8a4a9a')];
  const nb = 2 + c.sz;
  for (let i = 0; i < nb; i++) {
    const u = -hu * 0.66 + (i * hu * 1.0) / (nb - 1);
    f.rbox(s, u - 0.05, hv * 0.56, u + 0.05, hv * 0.8, Y0, 0.026, K(c, '#8a6a44'));
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.ellipsoid(s, u + ((k % 2) - 0.5) * 0.036, Y0 + 0.036, hv * (0.595 + k * 0.055), 0.02, 0.018, 0.02, sp(c, GR, i + k, 1), 6, 3);
    });
  }
  for (const u of [hu * 0.56, hu * 0.74]) {
    f.box(f.b.m, u, Y0, hv * 0.66, 0.008, 0.1, 0.008, STEEL);
    f.box(s, u, Y0 + 0.1, hv * 0.66, 0.11, 0.008, 0.08, K(c, '#2a3f66'), { top: K(c, '#3a5a8a') });
    lamp(c, u, Y0 + 0.088, hv * 0.66, 0.016, 0.01, 0.016, rgb('#ffe8b0'), 2.6);
  }
}

/** Rooftop car-park café: an open two-deck car park with an outdoor cinema screen, string lights and a café pod. */
function buildCarParkRooftopCafe(lot: Lot): void {
  const c = mk(lot, 5431);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#86888c');
  const conc = K(c, '#c2c0b8'), edge = K(c, '#e8a030'), dark = K(c, '#3a3e44'), pod = K(c, '#2f8a80');
  const x = hu * 0.82, z0 = -hv * 0.82, z1 = hv * 0.5, fh = 0.11;
  const decks = 2 + (c.sz >= 3 ? 1 : 0);
  const np = 3 + c.sz;
  for (let d = 1; d <= decks; d++) {
    const y = Y0 + d * fh;
    f.rbox(s, -x, z0, x, z1, y - 0.02, 0.02, conc, { top: shade(conc, 0.82) });
    for (let i = 0; i < np; i++) {
      const u = -x + 0.02 + (i * (2 * x - 0.04)) / (np - 1);
      for (const v of [z0 + 0.02, z1 - 0.02]) f.box(s, u, y - fh, v, 0.026, fh - 0.02, 0.026, conc);
    }
    f.face(s, 0, z1, 0, 1, -x, x, y - 0.018, y - 0.004, edge, 0, 0.004);
    for (let i = 0; i < np - 1; i++) lamp(c, -x + 0.02 + ((i + 0.5) * (2 * x - 0.04)) / (np - 1), y - 0.032, z1 - 0.07, 0.05, 0.01, 0.014, rgb('#d8f0ff'), 2.55);
    if (d < decks) {
      f.rbox(s, -x, z1 - 0.012, x, z1, y, 0.026, conc);
    }
  }
  const CARS = [rgb('#c83a30'), rgb('#2c63c4'), rgb('#e8e4d8'), rgb('#e0a828'), rgb('#3f8a58')];
  detail(f, () => {
    for (let d = 0; d < decks; d++) {
      const n = 3 * c.sz;
      for (let i = 0; i < n; i++) {
        if ((i + d) % 4 === 1) continue;
        car(f, -x + 0.09 + (i * (2 * x - 0.18)) / Math.max(1, n - 1), z1 - 0.13, false, sp(c, CARS, i, d), Y0 + d * fh);
      }
    }
  });
  // stair tower
  const top = Y0 + decks * fh;
  f.rbox(s, x + 0.004, z0, hu * 0.94, z0 + hv * 0.34, Y0, top - Y0 + 0.11, dark, { top: conc });
  for (let k = 0; k < 4; k++) pane(c, 0, z0 + hv * 0.34, 0, 1, x + 0.02, hu * 0.92, Y0 + 0.04 + k * ((top - Y0) / 3.4), Y0 + 0.07 + k * ((top - Y0) / 3.4), rgb('#4a7a84'), 0.65, 0.004);
  // roof deck: cinema screen, café pod, seats and lights
  const sw = hu * 0.44, sy = top + 0.05, sh = 0.17 * c.k;
  for (const sx of [-1, 1]) f.box(f.b.m, -hu * 0.3 + sx * sw * 0.9, top, z0 + 0.06, 0.012, 0.052, 0.012, STEEL);
  f.rbox(s, -hu * 0.3 - sw, z0 + 0.045, -hu * 0.3 + sw, z0 + 0.07, sy, sh, dark);
  const SC = [rgb('#f0a0a8'), rgb('#a0d8f0'), rgb('#f4e0a0')];
  for (let i = 0; i < 3; i++) neon(c, -hu * 0.3, z0 + 0.07, 0, 1, -sw * 0.9 + i * sw * 0.6, -sw * 0.9 + (i + 1) * sw * 0.6, sy + 0.016, sy + sh - 0.016, SC[i], 1.05, 0.004);
  const pu0 = hu * 0.3, pu1 = x - 0.02, pv0 = z0 + 0.04, pv1 = -hv * 0.22;
  f.rbox(s, pu0, pv0, pu1, pv1, top, 0.1, pod, { top: K(c, '#e8e4d8') });
  glassWall(c, pv1, pu0 + 0.02, pu1 - 0.02, top + 0.028, top + 0.078);
  f.rbox(s, pu0 - 0.02, pv0 - 0.01, pu1 + 0.02, pv1 + 0.05, top + 0.1, 0.016, K(c, '#f4f0e4'));
  neon(c, 0, pv1 + 0.05, 0, 1, pu0, pu1, top + 0.103, top + 0.112, rgb('#ff6ab0'), 1.3, 0.004);
  rail(c, -x, z0, x, z1, top, dark, 0, 0.028);
  for (let row = 0; row < 2 + (c.sz > 1 ? 1 : 0); row++) {
    for (let i = 0; i < 3 * c.sz; i++) {
      const u = -hu * 0.7 + (i * hu * 0.8) / Math.max(1, 3 * c.sz - 1), v = -hv * 0.3 + row * hv * 0.24;
      f.box(s, u, top, v, 0.036, 0.016, 0.024, sp(c, CARS, i, row));
      detail(f, () => f.box(s, u, top + 0.016, v + 0.012, 0.036, 0.022, 0.006, sp(c, CARS, i, row)));
    }
  }
  const poles: Array<[number, number]> = [[-x + 0.03, z1 - 0.03], [x - 0.03, z1 - 0.03], [x - 0.03, pv1 + 0.08], [-x + 0.03, pv1 + 0.08]];
  for (const [u, v] of poles) f.box(f.b.m, u, top, v, 0.008, 0.13, 0.008, STEEL);
  bulbs(c, poles[0][0], poles[0][1], poles[1][0], poles[1][1], top + 0.128, 8 + 4 * c.sz);
  bulbs(c, poles[3][0], poles[3][1], poles[2][0], poles[2][1], top + 0.128, 8 + 4 * c.sz);
  // street: entry barrier and coffee cart
  detail(f, () => {
    f.box(s, -hu * 0.5, Y0, hv * 0.66, 0.02, 0.06, 0.02, edge);
    beam(c, [-hu * 0.5, Y0 + 0.052, hv * 0.66], [-hu * 0.14, Y0 + 0.052, hv * 0.66], 0.006, edge);
    f.box(s, hu * 0.42, Y0 + 0.016, hv * 0.72, 0.09, 0.05, 0.05, pod, { top: rgb('#f4f0e4') });
    for (const d of [-0.03, 0.03]) disc(c, hu * 0.42 + d, Y0 + 0.02, hv * 0.72 + 0.029, 0.018, dark, 8);
    planter(c, hu * 0.72, Y0, hv * 0.72, 0.08, 0.04);
  });
}

/** Flat glazed wall along u on the front plane, with thin steel mullions. */
function glassWall(c: C, v: number, a0: number, a1: number, y0: number, y1: number): void {
  const n = Math.max(2, Math.round((a1 - a0) / 0.1));
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) pane(c, 0, v, 0, 1, a0 + i * step + 0.004, a0 + (i + 1) * step - 0.004, y0, y1, rgb('#4a7078'), 0.6, 0.004);
  for (let i = 0; i <= n; i++) c.f.rbox(c.f.b.m, a0 + i * step - 0.0035, v, a0 + i * step + 0.0035, v + 0.008, y0, y1 - y0, STEEL);
}

/** Sky-pod bar: a slender white stem carrying a saucer lounge with a glowing belly ring above a garden plaza. */
function buildSkyPodBar(lot: Lot): void {
  const c = mk(lot, 5432);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c4c2ba');
  const white = K(c, '#eef0ee'), shell = K(c, '#b8c4cc'), dark = K(c, '#384450'), leaf = K(c, '#5a9444');
  const R = Math.min(hu, hv) * 0.62, H = 0.56 * c.k, cv = -hv * 0.16;
  const r0 = R * 0.16;
  lathe(c, 0, cv, [[r0 * 2.1, Y0], [r0 * 1.15, Y0 + 0.1], [r0, Y0 + H]], 12, white);
  for (let k = 0; k < 5; k++) pane(c, 0, cv + r0 * 1.16, 0, 1, -r0 * 0.3, r0 * 0.3, Y0 + 0.13 + (k * (H - 0.2)) / 5, Y0 + 0.13 + (k * (H - 0.2)) / 5 + 0.04, rgb('#4a7a90'), 0.6, 0.006);
  const y = Y0 + H;
  const seg = 18;
  lathe(c, 0, cv, [[r0, y - 0.04], [R * 0.66, y + 0.03], [R, y + 0.075]], seg, (i) => (i % 2 ? shell : shade(shell, 0.92)));
  const gl = dayGlassTint(K(c, '#4a7088'), WARM_LIT, c.on, 0.15);
  lathe(c, 0, cv, [[R * 0.97, y + 0.075], [R * 0.93, y + 0.165]], seg, (i) => (i % 2 ? gl : shade(gl, 0.88)), f.b.g, 0, c.on ? 0.62 : 0);
  const ring = c.on ? rgb('#50e8ff') : shade(rgb('#50e8ff'), 0.45);
  lathe(c, 0, cv, [[R, y + 0.062], [R * 1.035, y + 0.072], [R, y + 0.082]], seg, ring, c.on ? f.b.e : s, 0, c.on ? 1.3 : 0);
  detail(f, () => {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU;
      beam(c, [Math.cos(a) * (R * 0.97 + 0.008), y + 0.075, cv + Math.sin(a) * (R * 0.97 + 0.008)], [Math.cos(a) * (R * 0.93 + 0.008), y + 0.165, cv + Math.sin(a) * (R * 0.93 + 0.008)], 0.004, white);
    }
  });
  lathe(c, 0, cv, [[R * 1.04, y + 0.163], [R * 1.04, y + 0.18], [R * 0.82, y + 0.215], [R * 0.36, y + 0.24], [0, y + 0.248]], seg, white);
  lathe(c, 0, cv, [[R * 0.34, y + 0.232], [R * 0.3, y + 0.27], [0, y + 0.29]], 10, dark);
  f.box(f.b.m, 0, y + 0.285, cv, 0.007, 0.11, 0.007, STEEL);
  lamp(c, 0, y + 0.392, cv, 0.016, 0.02, 0.016, rgb('#ff4a60'), 2.7);
  // lift shaft strut, stays and entry pavilion
  for (const a of [Math.PI * 0.75, Math.PI * 1.25, Math.PI * 0.25, Math.PI * 1.75]) beam(c, [Math.cos(a) * R * 0.86, Y0, cv + Math.sin(a) * R * 0.86], [Math.cos(a) * R * 0.66, y + 0.03, cv + Math.sin(a) * R * 0.66], 0.006, shell, f.b.m);
  const ez = cv + r0 * 2.3;
  f.rbox(s, -R * 0.34, cv + r0 * 1.4, R * 0.34, ez, Y0, 0.09, white, { top: shell });
  glassWall(c, ez, -R * 0.28, R * 0.28, Y0 + 0.006, Y0 + 0.066);
  sign(c, 0, ez, 0, 1, -R * 0.26, R * 0.26, Y0 + 0.07, Y0 + 0.088, dark, rgb('#ff6ad0'), 6, 0.01, 1.35);
  // plaza: pool ring, seating under the pod, planting
  patch(c, -hu * 0.86, hv * 0.46, hu * 0.86, hv * 0.62, '#3c8098', 0.004);
  for (let i = 0; i < 3 + 2 * c.sz; i++) lamp(c, -hu * 0.8 + (i * hu * 1.6) / (2 + 2 * c.sz), Y0 + 0.004, hv * 0.64, 0.016, 0.014, 0.016, rgb('#80f0ff'), 2.6);
  for (let i = 0; i < 2 * c.sz + 2; i++) {
    const u = -hu * 0.66 + (i * hu * 1.32) / (2 * c.sz + 1);
    cafeTable(c, u, Y0, hv * 0.76, white, dark);
  }
  for (const [u, v] of [[-hu * 0.74, -hv * 0.74], [hu * 0.74, -hv * 0.74], [-hu * 0.78, hv * 0.16], [hu * 0.78, hv * 0.16]]) {
    f.cyl(s, u, Y0, v, 0.04, 0.026, white, 8, 0.046);
    lathe(c, u, v, [[0.03, Y0 + 0.026], [0.044, Y0 + 0.06], [0, Y0 + 0.11]], 8, leaf);
  }
}

/** Spiral garden lounge: round glass floors, each turned and stepped in, with green terraces winding to the top. */
function buildSpiralGardenLounge(lot: Lot): void {
  const c = mk(lot, 5433);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b4b8a8');
  const white = K(c, '#f2f2ec'), leaf = K(c, '#5c9a3e'), wood = K(c, '#b88a54');
  const R = Math.min(hu, hv) * 0.66, fh = 0.108, n = 4 + (c.sz - 1);
  const seg = 16;
  let y = Y0;
  for (let k = 0; k < n; k++) {
    const t = k / n;
    const r = R * (1 - t * 0.5);
    const a = k * 1.7;
    const u = Math.cos(a) * R * 0.09 * (k ? 1 : 0), v = -hv * 0.12 + Math.sin(a) * R * 0.09 * (k ? 1 : 0);
    const gl = dayGlassTint(K(c, k % 2 ? '#4a7a80' : '#54708c'), WARM_LIT, c.on, 0.15);
    lathe(c, u, v, [[r * 0.84, y], [r * 0.84, y + fh - 0.022]], seg, (i) => (i % 2 ? gl : shade(gl, 0.86)), f.b.g, 0, c.on ? 0.4 + 0.08 * (k % 3) : 0);
    detail(f, () => {
      for (let i = 0; i < seg; i++) {
        const b = (i / seg) * TAU;
        beam(c, [u + Math.cos(b) * r * 0.845, y, v + Math.sin(b) * r * 0.845], [u + Math.cos(b) * r * 0.845, y + fh - 0.022, v + Math.sin(b) * r * 0.845], 0.0045, white);
      }
    });
    lathe(c, u, v, [[r * 0.84, y + fh - 0.022], [r, y + fh - 0.022], [r, y + fh], [r * 0.92, y + fh]], seg, white);
    lathe(c, u, v, [[r * 0.92, y + fh], [0, y + fh]], seg, k % 2 ? wood : K(c, '#d8cfb8'));
    // planting sweeps a third of the rim, turned further each floor
    const start = Math.round((k * seg) / 3);
    for (let i = 0; i < 6; i++) {
      const b = ((start + i + 0.5) / seg) * TAU;
      const pu = u + Math.cos(b) * r * 0.9, pv = v + Math.sin(b) * r * 0.9;
      f.ellipsoid(s, pu, y + fh + 0.014, pv, 0.03 + 0.006 * (i % 2), 0.022, 0.03, i % 3 === 2 ? shade(leaf, 1.18) : leaf, 6, 3);
    }
    detail(f, () => {
      for (let i = 0; i < 3; i++) {
        const b = ((start + 8 + i * 2) / seg) * TAU;
        cafeTable(c, u + Math.cos(b) * r * 0.78, y + fh, v + Math.sin(b) * r * 0.78, white, wood);
      }
    });
    const b = ((start + 7) / seg) * TAU;
    lamp(c, u + Math.cos(b) * r * 0.93, y + fh, v + Math.sin(b) * r * 0.93, 0.016, 0.03, 0.016, rgb('#ffc870'), 2.6);
    y += fh;
  }
  // crown: a leaf-shaped canopy on a mast
  const r = R * 0.34;
  f.cyl(f.b.m, 0, y, -hv * 0.12, 0.012, 0.12, white, 8);
  lathe(c, 0, -hv * 0.12, [[0.012, y + 0.095], [r, y + 0.135], [r * 0.5, y + 0.15], [0, y + 0.156]], seg, (i) => (i % 2 ? white : K(c, '#9ac86a')));
  lamp(c, 0, y + 0.154, -hv * 0.12, 0.022, 0.016, 0.022, rgb('#c8ff90'), 2.6);
  // entrance and street garden
  const ez = -hv * 0.12 + R * 0.86;
  f.rbox(s, -0.08, ez - 0.05, 0.08, ez + 0.02, Y0, 0.082, white);
  pane(c, 0, ez + 0.02, 0, 1, -0.055, 0.055, Y0 + 0.006, Y0 + 0.064, rgb('#4a6a78'), 0.75, 0.004);
  neon(c, 0, ez + 0.02, 0, 1, -0.06, 0.06, Y0 + 0.069, Y0 + 0.078, rgb('#b0ff70'), 1.25, 0.004);
  for (const sx of [-1, 1]) {
    tree(c, sx * hu * 0.72, Y0, hv * 0.74, 0.075, leaf, 0.05);
    tree(c, sx * hu * 0.76, Y0, -hv * 0.74, 0.085, shade(leaf, 0.85), 0.06);
    detail(f, () => planter(c, sx * hu * 0.34, Y0, hv * 0.8, 0.12, 0.04));
  }
}
/** Robot automat: a glossy cube walled in lit vending lockers, with a big screen, a gantry arm and a parcel dock. */
function buildAutomatMart(lot: Lot): void {
  const c = mk(lot, 5434);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#9a9ea6');
  const white = K(c, '#eef0f2'), dark = K(c, '#2c3444'), accent = K(c, '#f0602c');
  const u0 = -hu * 0.8, u1 = hu * 0.52, v0 = -hv * 0.78, v1 = hv * 0.18, h = 0.25 * (1 + (c.sz - 1) * 0.3);
  f.rbox(s, u0, v0, u1, v1, Y0, h, white, { top: K(c, '#b8bcc4') });
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.024, dark);
  f.face(s, 0, v1, 0, 1, u0 + 0.014, u1 - 0.014, Y0 + 0.032, Y0 + h * 0.74, dark, 0, 0.004);
  const cols = Math.max(5, Math.round((u1 - u0) / 0.09)), rows = 2 + c.sz;
  const G = [rgb('#ffb050'), rgb('#70e0ff'), rgb('#90f080'), rgb('#ff78a8'), rgb('#fff0a0')];
  const cw = (u1 - u0 - 0.05) / cols, ch = (h * 0.74 - 0.052) / rows;
  const door = Math.floor(cols / 2);
  for (let i = 0; i < cols; i++) {
    if (i === door) continue;
    for (let j = 0; j < rows; j++) {
      const a = u0 + 0.025 + i * cw, y = Y0 + 0.042 + j * ch;
      pane(c, 0, v1, 0, 1, a + 0.005, a + cw - 0.005, y + 0.004, y + ch - 0.004, sp(c, G, i, j), 0.3 + 0.1 * ((i + j) % 4), 0.008, COOL_LIT);
    }
  }
  pane(c, 0, v1, 0, 1, u0 + 0.028 + door * cw, u0 + 0.022 + (door + 1) * cw, Y0 + 0.034, Y0 + h * 0.6, rgb('#4a7890'), 0.75, 0.008);
  sign(c, 0, v1, 0, 1, u0 + 0.04, u1 - 0.04, Y0 + h * 0.79, Y0 + h * 0.96, accent, rgb('#ffffff'), 8, 0.006, 1.2);
  for (const sx of [0, 1]) {
    const nu = sx ? 1 : -1;
    for (let j = 0; j < 2; j++) pane(c, sx ? u1 : u0, (v0 + v1) / 2, nu, 0, -(v1 - v0) * 0.34, (v1 - v0) * 0.34, Y0 + 0.05 + j * h * 0.36, Y0 + 0.05 + j * h * 0.36 + h * 0.2, rgb('#4a7890'), 0.55, 0.004);
  }
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.028, 0.02, accent);
  // giant screen and roof drone dock
  const top = Y0 + h, su = u0 + (u1 - u0) * 0.33, sw = (u1 - u0) * 0.24, sh = 0.15 * c.k;
  for (const d of [-0.7, 0.7]) f.box(f.b.m, su + d * sw, top, v0 + 0.07, 0.012, 0.05, 0.012, STEEL);
  f.rbox(s, su - sw, v0 + 0.055, su + sw, v0 + 0.085, top + 0.05, sh, dark);
  for (let i = 0; i < 4; i++) neon(c, su, v0 + 0.085, 0, 1, -sw * 0.9 + i * sw * 0.45, -sw * 0.9 + i * sw * 0.45 + sw * 0.4, top + 0.066, top + 0.05 + sh - 0.016 - (i % 2) * sh * 0.3, G[i], 1.15, 0.004);
  const du = u0 + (u1 - u0) * 0.76, dv = (v0 + v1) / 2;
  f.cyl(s, du, top, dv, 0.075, 0.014, dark, 10, 0.075);
  detail(f, () => {
    f.box(f.b.m, du, top + 0.03, dv, 0.03, 0.014, 0.03, white);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      beam(c, [du, top + 0.04, dv], [du + a * 0.035, top + 0.042, dv + b * 0.035], 0.003, STEEL, f.b.m);
      f.cyl(f.b.m, du + a * 0.035, top + 0.044, dv + b * 0.035, 0.018, 0.002, white, 7);
    }
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    lamp(c, du + Math.cos(a) * 0.064, top + 0.014, dv + Math.sin(a) * 0.064, 0.008, 0.008, 0.008, rgb('#70ffb0'), 2.6);
  }
  // side gantry with a robot arm over a conveyor
  const g0 = u1 + 0.05, g1 = hu * 0.9;
  for (const v of [v0 + 0.04, v1 - 0.04]) for (const u of [g0, g1]) f.box(f.b.m, u, Y0, v, 0.012, 0.19, 0.012, accent);
  for (const u of [g0, g1]) beam(c, [u, Y0 + 0.188, v0 + 0.04], [u, Y0 + 0.188, v1 - 0.04], 0.007, accent, f.b.m);
  beam(c, [g0, Y0 + 0.198, (v0 + v1) / 2], [g1, Y0 + 0.198, (v0 + v1) / 2], 0.007, STEEL, f.b.m);
  const am = (g0 + g1) / 2;
  beam(c, [am, Y0 + 0.19, (v0 + v1) / 2], [am + 0.02, Y0 + 0.11, (v0 + v1) / 2 + 0.03], 0.008, white, f.b.m);
  beam(c, [am + 0.02, Y0 + 0.11, (v0 + v1) / 2 + 0.03], [am - 0.01, Y0 + 0.074, (v0 + v1) / 2 + 0.05], 0.006, white, f.b.m);
  f.rbox(s, g0 + 0.022, v0 + 0.02, g1 - 0.022, v1 - 0.02, Y0 + 0.03, 0.016, dark);
  const PK = [rgb('#c89a5c'), rgb('#f0602c'), rgb('#70a0d0')];
  detail(f, () => {
    for (let i = 0; i < 4 + c.sz; i++) crate(c, am, Y0 + 0.046, v0 + 0.07 + (i * (v1 - v0 - 0.14)) / (3 + c.sz), sp(c, PK, i), 0.035, 0.022);
  });
  // forecourt: standing tables, bollard lights, delivery bots
  for (let i = 0; i < 3 + 2 * c.sz; i++) {
    const u = -hu * 0.8 + (i * hu * 1.6) / (2 + 2 * c.sz);
    f.cyl(f.b.m, u, Y0, hv * 0.8, 0.007, 0.038, STEEL, 6);
    lamp(c, u, Y0 + 0.038, hv * 0.8, 0.016, 0.012, 0.016, rgb('#ffffff'), 2.55);
  }
  detail(f, () => {
    for (let i = 0; i < 1 + c.sz; i++) {
      const u = -hu * 0.56 + i * 0.2, v = hv * 0.52;
      f.box(s, u, Y0 + 0.014, v, 0.06, 0.04, 0.045, white, { top: accent });
      for (const d of [-0.018, 0.018]) disc(c, u + d, Y0 + 0.014, v + 0.026, 0.012, dark, 8);
      f.box(f.b.m, u + 0.02, Y0 + 0.054, v, 0.004, 0.032, 0.004, STEEL);
    }
    cafeTable(c, hu * 0.34, Y0, hv * 0.5, white, accent);
  });
}

/** A-frame brewhouse: a tall glass prow under steep dark roof slopes, copper kettles glowing inside, deck in front. */
function buildAframeBrewhouse(lot: Lot): void {
  const c = mk(lot, 5435);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a8a892');
  const roof = K(c, '#3f5460'), timber = K(c, '#c89458'), dark = K(c, '#3c2c20'), copper = K(c, '#d0804c');
  const x = Math.min(hu * 0.56, 0.62), v0 = -hv * 0.82, v1 = hv * 0.08, H = 0.46 * c.k;
  const um = -hu * 0.16;
  const L = um - x, R = um + x, T = Y0 + H;
  // roof slopes with standing seams
  f.quad(s, [R + 0.03, Y0, v1 + 0.04], [R + 0.03, Y0, v0 - 0.03], [um, T + 0.02, v0 - 0.03], [um, T + 0.02, v1 + 0.04], roof);
  f.quad(s, [L - 0.03, Y0, v0 - 0.03], [L - 0.03, Y0, v1 + 0.04], [um, T + 0.02, v1 + 0.04], [um, T + 0.02, v0 - 0.03], shade(roof, 0.88));
  detail(f, () => {
    const n = 5 + 2 * c.sz;
    for (let i = 0; i <= n; i++) {
      const v = v0 - 0.02 + (i * (v1 - v0 + 0.05)) / n;
      const run = x + 0.03, up = T + 0.02 - Y0, len = Math.hypot(run, up);
      const ox = (up / len) * 0.008, oy = (run / len) * 0.008;
      for (const sx of [-1, 1]) beam(c, [um + sx * (run + ox), Y0 + oy, v], [um + sx * ox, T + 0.02 + oy, v], 0.0035, shade(roof, 1.4), f.b.m);
    }
  });
  for (const sx of [-1, 1]) beam(c, [um + sx * (x + 0.03), Y0 + 0.01, v1 + 0.04], [um, T + 0.03, v1 + 0.04], 0.012, timber);
  beam(c, [um, T + 0.022, v0 - 0.03], [um, T + 0.022, v1 + 0.04], 0.012, timber);
  // glazed front gable in horizontal tiers, set just inside the barge boards
  const tiers = 4;
  const edge = (t: number): number => x * (1 - t);
  // back gable
  f.tri(s, [um + x, Y0, v0], [um - x, Y0, v0], [um, T, v0], shade(timber, 0.8));
  for (let k = 0; k < tiers; k++) {
    const y0 = Y0 + (H * k) / tiers, t0 = k / tiers, t1 = (k + 1) / tiers, y1 = Y0 + H * t1;
    const g = dayGlassTint(K(c, k % 2 ? '#5a7c88' : '#4c6c7c'), WARM_LIT, c.on, 0.15);
    if (k < tiers - 1) f.quad(f.b.g, [um - edge(t0), y0, v1], [um + edge(t0), y0, v1], [um + edge(t1), y1, v1], [um - edge(t1), y1, v1], g, c.on ? 0.62 - k * 0.06 : 0);
    else f.tri(f.b.g, [um - edge(t0), y0, v1], [um + edge(t0), y0, v1], [um, y1, v1], g, c.on ? 0.4 : 0);
    if (k > 0) f.rbox(s, um - edge(t0), v1, um + edge(t0), v1 + 0.012, y0 - 0.005, 0.01, timber);
  }
  for (const q of [-0.36, 0.36]) beam(c, [um + q * x, Y0, v1 + 0.014], [um + q * x, Y0 + H * (1 - Math.abs(q)), v1 + 0.014], 0.006, timber);
  // copper kettles standing proud on the deck line, with swan-neck flues
  for (const sx of [-1, 1]) {
    const u = um + sx * x * 0.62, v = v1 + 0.085, r = 0.052 * c.k;
    lathe(c, u, v, [[r * 0.8, Y0 + 0.02], [r, Y0 + 0.05], [r, Y0 + 0.11], [r * 0.6, Y0 + 0.14], [r * 0.2, Y0 + 0.16], [0, Y0 + 0.17]], 10, copper, f.b.m);
    beam(c, [u, Y0 + 0.16, v], [u - sx * 0.05, Y0 + 0.2, v - 0.04], 0.007, copper, f.b.m);
    f.cyl(f.b.m, u, Y0, v, r * 0.5, 0.022, STEEL, 8);
    lamp(c, u, Y0 + 0.07, v + r + 0.004, 0.018, 0.018, 0.006, rgb('#ffb060'), 2.6);
  }
  sign(c, um, v1 + 0.012, 0, 1, -x * 0.34, x * 0.34, Y0 + H * 0.25 + 0.012, Y0 + H * 0.25 + 0.05, dark, rgb('#ffcc60'), 6, 0.012, 1.3);
  // tank farm
  const tu = hu * 0.68;
  for (let i = 0; i < 2 + c.sz; i++) {
    const v = -hv * 0.66 + i * Math.min(0.17, (hv * 1.0) / (1 + c.sz));
    const r = Math.min(0.062, hu * 0.12), th = 0.17 * c.k;
    f.cyl(f.b.m, tu, Y0 + 0.035, v, r, th, K(c, '#d4d8da'), 10, r, K(c, '#e8ecee'));
    lathe(c, tu, v, [[r, Y0 + 0.035 + th], [0, Y0 + 0.035 + th + r * 0.55]], 10, K(c, '#c4ccd0'), f.b.m);
    f.cyl(f.b.m, tu, Y0, v, r * 0.3, 0.035, STEEL, 6);
    lamp(c, tu, Y0 + 0.035 + th * 0.6, v + r + 0.003, 0.012, 0.02, 0.004, rgb('#80ff90'), 2.55);
  }
  // timber deck with tables and festoon lights
  const dz = hv * 0.3;
  f.rbox(s, -hu * 0.86, dz, hu * 0.86, hv * 0.86, Y0, 0.02, K(c, '#a87c4c'), { top: K(c, '#c09460') });
  for (let i = 0; i < 2 + 2 * c.sz; i++) {
    const u = -hu * 0.68 + (i * hu * 1.36) / (1 + 2 * c.sz);
    cafeTable(c, u, Y0 + 0.02, hv * (i % 2 ? 0.68 : 0.5), K(c, '#e8dcc0'), dark);
  }
  for (const u of [-hu * 0.82, hu * 0.82]) f.box(f.b.m, u, Y0 + 0.02, hv * 0.8, 0.008, 0.13, 0.008, STEEL);
  bulbs(c, -hu * 0.82, hv * 0.8, hu * 0.82, hv * 0.8, Y0 + 0.148, 8 + 4 * c.sz);
  detail(f, () => {
    tree(c, hu * 0.74, Y0 + 0.02, hv * 0.42, 0.06, K(c, '#4a7c34'), 0.04);
    for (let i = 0; i < 3; i++) barrel(c, -hu * 0.8 + i * 0.044, Y0 + 0.02, hv * 0.38, 0.019, 0.042);
  });
}
/** Offset-box lounge: three glazed boxes stacked and slid off each other, with planted roof terraces and neon edges. */
function buildOffsetCubeLounge(lot: Lot): void {
  const c = mk(lot, 5436);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b8b4ae');
  const k = 1 + (c.sz - 1) * 0.3;
  const skins = [K(c, '#c8674a'), K(c, '#e8e4da'), K(c, '#3f6a78')];
  const trim = K(c, '#f4f2ec'), deck = K(c, '#a8845c'), leaf = K(c, '#58923e');
  const GL = [rgb('#4a6a7c'), rgb('#56788a'), rgb('#446474')];
  const boxes: Array<[number, number, number, number, number, RGB]> = [
    [-hu * 0.72, -hv * 0.72, hu * 0.42, hv * 0.18, 0.17 * k, rgb('#ff5a80')],
    [-hu * 0.3, -hv * 0.8, hu * 0.78, hv * 0.04, 0.16 * k, rgb('#60e0ff')],
    [-hu * 0.6, -hv * 0.62, hu * 0.24, hv * 0.34, 0.155 * k, rgb('#ffc050')],
  ];
  let y = Y0;
  boxes.forEach(([a, b, d, e, h, glow], i) => {
    f.rbox(s, a, b, d, e, y, h - 0.02, skins[i], { top: shade(skins[i], 0.85) });
    const n = Math.max(3, Math.round((d - a) / 0.11));
    const w = (d - a - 0.04) / n;
    for (let j = 0; j < n; j++) pane(c, 0, e, 0, 1, a + 0.02 + j * w + 0.005, a + 0.02 + (j + 1) * w - 0.005, y + 0.026, y + h - 0.05, GL[i], 0.45 + 0.07 * ((j + i) % 4), 0.004);
    for (let j = 0; j <= n; j++) f.rbox(s, a + 0.02 + j * w - 0.005, e, a + 0.02 + j * w + 0.005, e + 0.012, y + 0.02, h - 0.064, trim);
    for (const sx of [-1, 1]) pane(c, sx < 0 ? a : d, (b + e) / 2, sx, 0, -(e - b) * 0.32, (e - b) * 0.32, y + 0.034, y + h - 0.056, GL[i], 0.55, 0.004);
    f.rbox(s, a - 0.012, b - 0.012, d + 0.012, e + 0.018, y + h - 0.02, 0.02, trim);
    tube(c, [a - 0.012, y + h - 0.01, e + 0.023], [d + 0.012, y + h - 0.01, e + 0.023], glow);
    y += h;
  });
  // terraces: glass-railed ledges left by each slide
  const t1 = Y0 + boxes[0][4], t2 = t1 + boxes[1][4], t3 = t2 + boxes[2][4];
  const terrace = (a: number, b: number, d: number, e: number, ty: number): void => {
    if (d - a < 0.06 || e - b < 0.04) return;
    f.flat(s, a, b, d, e, ty + 0.0015, deck);
    detail(f, () => {
      f.rbox(f.b.m, a, e - 0.006, d, e, ty + 0.0015, 0.026, STEEL);
      const n = Math.max(1, Math.round((d - a) / 0.14));
      for (let j = 0; j < n; j++) {
        const u = a + ((j + 0.5) * (d - a)) / n;
        if (j % 2) planter(c, u, ty + 0.0015, (b + e) / 2, 0.05, 0.035, leaf);
        else cafeTable(c, u, ty + 0.0015, (b + e) / 2, trim);
      }
    });
    lamp(c, a + 0.02, ty + 0.0015, e - 0.022, 0.016, 0.026, 0.016, rgb('#ffd078'), 2.6);
  };
  terrace(boxes[0][0], boxes[0][1] + 0.01, boxes[1][0] - 0.02, boxes[0][3], t1);
  terrace(boxes[2][2] + 0.02, boxes[1][1] + 0.02, boxes[1][2], boxes[1][3], t2);
  // roof garden with a pergola
  const [a3, b3, d3, e3] = boxes[2];
  f.rbox(s, a3 + 0.02, b3 + 0.02, d3 - 0.02, b3 + 0.08, t3, 0.026, leaf);
  for (const u of [a3 + 0.04, (a3 + d3) / 2, d3 - 0.04]) for (const v of [b3 + 0.11, e3 - 0.04]) f.box(f.b.m, u, t3, v, 0.009, 0.09, 0.009, trim);
  for (let i = 0; i < 6 + 2 * c.sz; i++) {
    const u = a3 + 0.03 + (i * (d3 - a3 - 0.06)) / (5 + 2 * c.sz);
    f.rbox(f.b.m, u - 0.006, b3 + 0.095, u + 0.006, e3 - 0.025, t3 + 0.09, 0.01, trim);
  }
  bulbs(c, a3 + 0.04, e3 - 0.015, d3 - 0.04, e3 - 0.015, t3 + 0.088, 6 + 2 * c.sz);
  cafeTable(c, (a3 + d3) / 2 - 0.06, t3, e3 - 0.09, trim);
  // vertical neon glass, entrance, street
  const bu = boxes[1][2] - 0.03, bz = boxes[1][3];
  const ny = Y0 + boxes[0][4] + 0.02;
  tube(c, [bu - 0.028, ny + 0.12 * k, bz + 0.03], [bu + 0.028, ny + 0.12 * k, bz + 0.03], rgb('#ff70c0'), 0.006);
  tube(c, [bu - 0.028, ny + 0.114 * k, bz + 0.03], [bu, ny + 0.066 * k, bz + 0.03], rgb('#ff70c0'), 0.006);
  tube(c, [bu + 0.028, ny + 0.114 * k, bz + 0.03], [bu, ny + 0.066 * k, bz + 0.03], rgb('#ff70c0'), 0.006);
  tube(c, [bu, ny + 0.062 * k, bz + 0.03], [bu, ny + 0.022, bz + 0.03], rgb('#ff70c0'), 0.006);
  for (const v of [hv * 0.34, hv * 0.52]) f.box(f.b.m, hu * 0.58, Y0, v, 0.012, 0.11, 0.012, STEEL);
  f.rbox(s, hu * 0.36, hv * 0.3, hu * 0.8, hv * 0.56, Y0 + 0.11, 0.014, skins[0], { top: trim });
  lamp(c, hu * 0.58, Y0 + 0.098, hv * 0.43, 0.04, 0.012, 0.04, rgb('#fff0c0'), 2.6);
  for (let i = 0; i < 2 + 2 * c.sz; i++) {
    const u = -hu * 0.76 + (i * hu * 1.3) / (1 + 2 * c.sz);
    cafeTable(c, u, Y0, hv * (i % 2 ? 0.76 : 0.6), trim, skins[2]);
  }
  for (const u of [-hu * 0.82, hu * 0.82]) tree(c, u, Y0, hv * 0.76, 0.06, leaf, 0.05);
}

/** Yokocho alley: two rows of tiny stacked bars across a lantern-strung lane, crowded with vertical neon signs. */
function buildYokochoAlley(lot: Lot): void {
  const c = mk(lot, 5437);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#62646a');
  const WALL = [K(c, '#c8a878'), K(c, '#7a8a94'), K(c, '#a85a48'), K(c, '#d8d0bc'), K(c, '#5c7a68'), K(c, '#b88a40')];
  const NEON = [rgb('#ff4a7a'), rgb('#4ae0ff'), rgb('#ffd040'), rgb('#70ff90'), rgb('#c878ff'), rgb('#ff7a30')];
  const AW = [rgb('#b8342a'), rgb('#24485c'), rgb('#3a6a40'), rgb('#e0a020')];
  const n = 2 + 2 * c.sz;
  const x = hu * 0.9, bw = (2 * x) / n;
  const rowsZ: Array<[number, number, number]> = [[-hv * 0.86, -hv * 0.28, 0], [hv * 0.28, hv * 0.72, 1]];
  if (c.sz >= 3) rowsZ.push([-hv * 0.12, hv * 0.04, 2]);
  rowsZ.forEach(([z0, z1, row]) => {
    for (let i = 0; i < n; i++) {
      const a = -x + i * bw + 0.004, b = a + bw - 0.008;
      const pick = stratifiedIndex(lot.tx + i, lot.ty + row, 6, 5460);
      const h = row === 0 ? 0.24 + 0.05 * (pick % 3) : row === 2 ? 0.17 + 0.03 * (pick % 2) : 0.12 + 0.012 * (pick % 2);
      const wall = WALL[pick];
      f.rbox(s, a, z0, b, z1, Y0, h, wall, { top: shade(wall, 0.72) });
      f.face(s, 0, z1, 0, 1, a + 0.014, b - 0.014, Y0 + 0.006, Y0 + 0.082, K(c, '#3a2a20'), 0, 0.004);
      pane(c, 0, z1, 0, 1, a + 0.022, b - 0.022, Y0 + 0.028, Y0 + 0.072, rgb('#7a5a3a'), 0.7, 0.008);
      if (row !== 1) {
        pane(c, 0, z1, 0, 1, a + 0.026, b - 0.026, Y0 + 0.135, Y0 + 0.182, rgb('#4a5a6a'), 0.4 + 0.08 * (pick % 4), 0.004);
        if (h > 0.27) pane(c, 0, z1, 0, 1, a + 0.026, b - 0.026, Y0 + 0.22, Y0 + 0.262, rgb('#4a5a6a'), 0.5, 0.004);
      }
      if (!c.boarded) awning(f, 0, a + 0.006, b - 0.006, z1 + 0.008, Y0 + 0.088, 0.045, weatherCol(lot, AW[(pick + i) % 4]), 0.022);
      // vertical blade sign
      const su = i % 2 ? a + 0.012 : b - 0.012;
      const sy = Y0 + (row === 1 ? 0.11 : 0.115);
      const sh = row === 1 ? 0.07 : h - 0.11;
      f.rbox(s, su - 0.005, z1 + 0.012, su + 0.005, z1 + 0.05, sy, sh, K(c, '#1f2430'));
      const col = NEON[(pick + row * 2) % 6];
      const cells = Math.max(2, Math.round(sh / 0.032));
      for (let q = 0; q < cells; q++) {
        const y0 = sy + 0.006 + (q * (sh - 0.01)) / cells, y1 = y0 + ((sh - 0.01) / cells) * 0.66;
        neon(c, su + 0.005, z1 + 0.031, 1, 0, -0.013, 0.013, y0, y1, col, 1.3, 0.003);
        neon(c, su - 0.005, z1 + 0.031, -1, 0, -0.013, 0.013, y0, y1, col, 1.3, 0.003);
        neon(c, su, z1 + 0.05, 0, 1, -0.003, 0.003, y0, y1, col, 1.3, 0.003);
      }
      // rooftop clutter and lantern
      lamp(c, (a + b) / 2, Y0 + 0.092, z1 + 0.058, 0.024, 0.03, 0.024, rgb(pick % 2 ? '#ff4830' : '#ffd890'), 2.6);
      detail(f, () => {
        if (pick % 3 === 0) {
          f.cyl(f.b.m, (a + b) / 2, Y0 + h, (z0 + z1) / 2, 0.026, 0.04, K(c, '#a8b0b4'), 8);
        } else if (pick % 3 === 1) {
          f.box(s, (a + b) / 2, Y0 + h, (z0 + z1) / 2, 0.06, 0.026, 0.045, K(c, '#c4c8c8'), { top: K(c, '#8a9094') });
        } else {
          f.box(f.b.m, a + 0.03, Y0 + h, z0 + 0.03, 0.005, 0.07, 0.005, STEEL);
          beam(c, [a + 0.012, Y0 + h + 0.06, z0 + 0.03], [a + 0.048, Y0 + h + 0.06, z0 + 0.03], 0.0025, STEEL, f.b.m);
        }
        for (let q = 0; q < 2; q++) f.cyl(s, a + bw * (0.3 + q * 0.3), Y0, z1 + 0.072, 0.01, 0.026, K(c, '#a8342a'), 6);
      });
    }
  });
  // the gate over the lane mouth and strung lanterns
  const gz = hv * 0.84;
  for (const sx of [-1, 1]) f.box(s, sx * hu * 0.5, Y0, gz, 0.022, 0.24, 0.022, K(c, '#b83228'));
  f.rbox(s, -hu * 0.54, gz - 0.016, hu * 0.54, gz + 0.016, Y0 + 0.232, 0.062, K(c, '#24202c'));
  sign(c, 0, gz + 0.016, 0, 1, -hu * 0.46, hu * 0.46, Y0 + 0.24, Y0 + 0.288, K(c, '#24202c'), rgb('#ffb030'), 7, 0.004, 1.45);
  f.rbox(s, -hu * 0.57, gz - 0.024, hu * 0.57, gz + 0.024, Y0 + 0.294, 0.014, K(c, '#b83228'));
  for (let j = 0; j < 2 + c.sz; j++) {
    const u = -x * 0.72 + (j * x * 1.44) / (1 + c.sz);
    beam(c, [u, Y0 + 0.19, -hv * 0.28], [u, Y0 + 0.126, hv * 0.28], 0.0018, K(c, '#2a2a30'));
    for (let q = 1; q < 4; q++) {
      const t = q / 4;
      lamp(c, u, Y0 + 0.19 - 0.064 * t - 0.028, -hv * 0.28 + hv * 0.56 * t, 0.018, 0.024, 0.018, rgb('#ff5a34'), 2.6);
    }
  }
}

/** Geodesic taproom: a faceted glass-and-timber dome with a steel frame, an entry tunnel and a ring of beer benches. */
function buildGeodesicTaproom(lot: Lot): void {
  const c = mk(lot, 5438);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#8c9a6c');
  patch(c, -hu * 0.88, -hv * 0.1, hu * 0.88, hv * 0.9, '#b8ac90', 0.003);
  const frame = K(c, '#eef0ec'), ply = K(c, '#d8a860'), base = K(c, '#6a6e70');
  const R = Math.min(hu, hv) * 0.64, cu = -hu * 0.12, cv = -hv * 0.2;
  const seg = 10;
  const bands: Array<[number, number]> = [[1, 0.0], [0.93, 0.36], [0.74, 0.66], [0.44, 0.89], [0.0, 1.0]];
  const vert = (i: number, j: number): V3 => {
    const [r, h] = bands[j];
    const a = ((i + (j % 2) * 0.5) / seg) * TAU;
    return [cu + Math.cos(a) * R * r, Y0 + 0.055 + h * R * 0.86, cv + Math.sin(a) * R * r];
  };
  lathe(c, cu, cv, [[R * 1.02, Y0], [R * 1.02, Y0 + 0.055], [R * 0.96, Y0 + 0.055]], seg, base);
  const facet = (a: V3, b: V3, d: V3, n: number): void => {
    if (n % 3 === 0) f.tri(s, a, b, d, n % 2 ? ply : shade(ply, 0.88));
    else f.tri(f.b.g, a, b, d, dayGlassTint(K(c, n % 2 ? '#5a8494' : '#6c98a4'), WARM_LIT, c.on, 0.15), c.on ? 0.3 + 0.1 * (n % 4) : 0);
  };
  const apex: V3 = [cu, Y0 + 0.055 + R * 0.86, cv];
  const edges: Array<[V3, V3]> = [];
  for (let j = 0; j < bands.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      if (j === bands.length - 2) {
        facet(vert(i + 1, j), vert(i, j), apex, i);
        edges.push([vert(i, j), apex], [vert(i, j), vert(i + 1, j)]);
        continue;
      }
      // alternate rows are offset half a step, which makes the triangle lattice
      const odd = j % 2;
      const lo0 = vert(i, j), lo1 = vert(i + 1, j);
      const up = vert(odd ? i + 1 : i, j + 1), upPrev = vert(odd ? i : i - 1, j + 1);
      facet(lo1, lo0, up, i + j * 2);
      facet(lo0, upPrev, up, i + j * 2 + 1);
      edges.push([lo0, lo1], [lo0, up], [lo0, upPrev]);
    }
  }
  // steel sits proud of the facets along the dome's radial direction
  const out = (p: V3): V3 => {
    const dx = p[0] - cu, dy = p[1] - Y0 - 0.055, dz = p[2] - cv;
    const k = 0.012 / (Math.hypot(dx, dy, dz) || 1);
    return [p[0] + dx * k, p[1] + dy * k, p[2] + dz * k];
  };
  for (const [a, b] of edges) beam(c, out(a), out(b), 0.005, frame, f.b.m);
  f.cyl(f.b.m, cu, apex[1] - 0.004, cv, 0.05, 0.035, base, 8, 0.03);
  lamp(c, cu, apex[1] + 0.031, cv, 0.026, 0.02, 0.026, rgb('#ffd070'), 2.7);
  // entry tunnel
  const z = cv + R * 1.14;
  f.barrelV(s, cu - 0.09, cu + 0.09, cv + R * 0.82, z, Y0, 0.13, ply, 8, 0, shade(ply, 0.8));
  arch(c, 0, z, 0, 1, cu, Y0 + 0.004, 0.06, 0.03, 0.06, K(c, '#3a2c20'), { off: 0.004 });
  archWin(c, 0, z, 0, 1, cu, Y0 + 0.006, 0.042, 0.026, 0.044, K(c, '#8a6030'), false, 0.008, 0.75);
  neon(c, 0, z, 0, 1, cu - 0.055, cu + 0.055, Y0 + 0.104, Y0 + 0.116, rgb('#ffd050'), 1.35, 0.012);
  // kegs, serving hatch trailer and benches
  const ku = hu * 0.68, kv = -hv * 0.5;
  f.rbox(s, ku - 0.1, kv - 0.08, ku + 0.1, kv + 0.08, Y0 + 0.028, 0.12, K(c, '#b8442c'), { top: frame });
  for (const d of [-0.055, 0.055]) disc(c, ku + d, Y0 + 0.03, kv + 0.084, 0.026, K(c, '#2a2a2c'), 8);
  pane(c, 0, kv + 0.08, 0, 1, ku - 0.07, ku + 0.07, Y0 + 0.07, Y0 + 0.125, rgb('#6a5a40'), 0.7, 0.004);
  if (!c.boarded) stripedAwning(f, 0, ku - 0.085, ku + 0.085, kv + 0.084, Y0 + 0.126, 0.055, rgb('#f0c040'), rgb('#f4f0e4'), 0.02);
  detail(f, () => {
    for (let i = 0; i < 6; i++) barrel(c, ku - 0.06 + (i % 3) * 0.06, Y0, -hv * 0.2 + Math.floor(i / 3) * 0.06, 0.022, 0.044, rgb('#b0b6ba'));
  });
  const nt = 2 + c.sz;
  for (let i = 0; i < nt; i++) {
    const u = -hu * 0.72 + (i * hu * 1.44) / (nt - 1);
    if (Math.abs(u - cu) < 0.14) continue;
    trestle(c, u, Y0 + 0.003, hv * 0.52, hv * 0.84);
  }
  cafeTable(c, hu * 0.66, Y0, hv * 0.24, frame);
  for (const [u, v] of [[-hu * 0.78, -hv * 0.78], [hu * 0.78, -hv * 0.8], [-hu * 0.8, hv * 0.32]]) tree(c, u, Y0, v, 0.07, K(c, '#4f8438'), 0.05);
}
/** Solar drive-in: a butterfly panel canopy over charging bays and a round-ended chrome diner pod with a tall sign. */
function buildSolarDriveIn(lot: Lot): void {
  const c = mk(lot, 5439);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#70747c');
  const white = K(c, '#eef2f0'), mint = K(c, '#4cc0a8'), panel = K(c, '#2a4478'), dark = K(c, '#2c343c');
  // diner pod at the back: a box with rounded ends
  const x = hu * 0.5, zm = -hv * 0.58, d = Math.min(hv * 0.24, hu * 0.24), h = 0.15;
  f.rbox(s, -x, zm - d, x, zm + d, Y0, h, white);
  for (const sx of [-1, 1]) {
    lathe(c, sx * x, zm, [[d * 0.996, Y0], [d * 0.996, Y0 + h - 0.001]], 14, mint);
    lathe(c, sx * x, zm, [[d * 1.07, Y0 + h - 0.001], [d * 1.07, Y0 + h + 0.024], [d * 0.7, Y0 + h + 0.045], [0, Y0 + h + 0.05]], 14, white);
  }
  f.rbox(s, -x, zm - d * 1.07, x, zm + d * 1.07, Y0 + h - 0.002, 0.03, white, { top: K(c, '#d0d8d4') });
  glassWall(c, zm + d, -x + 0.02, x - 0.02, Y0 + 0.036, Y0 + 0.112);
  neon(c, 0, zm + d * 1.07, 0, 1, -x, x, Y0 + h + 0.004, Y0 + h + 0.018, rgb('#50ffd0'), 1.3, 0.004);
  sign(c, 0, zm + d * 0.3, 0, 1, -x * 0.56, x * 0.56, Y0 + h + 0.05, Y0 + h + 0.105, dark, rgb('#ffe070'), 7, 0.004, 1.25);
  f.rbox(s, -x * 0.56, zm + d * 0.3 - 0.016, x * 0.56, zm + d * 0.3, Y0 + h + 0.028, 0.077, dark);
  // butterfly canopy over the bays
  const cx = hu * 0.88, c0 = -hv * 0.18, cm = hv * 0.18, c1 = hv * 0.56;
  const yo = Y0 + 0.215, yi = Y0 + 0.15;
  const np = 2 + c.sz;
  for (let i = 0; i < np; i++) {
    const u = -cx + 0.08 + (i * (2 * cx - 0.16)) / (np - 1);
    f.box(f.b.m, u, Y0, cm, 0.022, yi - Y0 - 0.004, 0.022, white);
    beam(c, [u, yi - 0.012, cm], [u, yo - 0.014, c0 + 0.03], 0.007, white, f.b.m);
    beam(c, [u, yi - 0.012, cm], [u, yo - 0.014, c1 - 0.03], 0.007, white, f.b.m);
  }
  const nt = 4 + 3 * c.sz;
  for (let i = 0; i < nt; i++) {
    const a = -cx + (i * 2 * cx) / nt, b = a + (2 * cx) / nt - 0.008;
    sheet(c, [a, yi, cm], [b, yi, cm], [b, yo, c0], [a, yo, c0], i % 2 ? panel : shade(panel, 1.25));
    sheet(c, [a, yo, c1], [b, yo, c1], [b, yi, cm], [a, yi, cm], i % 2 ? shade(panel, 1.25) : panel);
    lamp(c, (a + b) / 2, yi - 0.014, cm + 0.02, 0.03, 0.007, 0.012, rgb('#e8fff8'), 2.55);
  }
  beam(c, [-cx, yo + 0.002, c1], [cx, yo + 0.002, c1], 0.0075, mint);
  beam(c, [-cx, yo + 0.002, c0], [cx, yo + 0.002, c0], 0.0075, mint);
  // chargers, painted bays and cars
  const n = 2 * c.sz + 1;
  const CARS = [rgb('#e8502c'), rgb('#2c80d8'), rgb('#f0f0ec'), rgb('#38a868'), rgb('#e8b020')];
  for (let i = 0; i <= n; i++) f.flat(s, -cx + 0.04 + (i * (2 * cx - 0.08)) / n - 0.004, c0 + 0.04, -cx + 0.04 + (i * (2 * cx - 0.08)) / n + 0.004, c1 - 0.02, Y0 + 0.002, K(c, '#e8e8e0'));
  for (let i = 0; i < n; i++) {
    const u = -cx + 0.04 + ((i + 0.5) * (2 * cx - 0.08)) / n;
    f.box(s, u + 0.05, Y0, cm + 0.035, 0.02, 0.07, 0.016, white, { top: mint });
    lamp(c, u + 0.05, Y0 + 0.046, cm + 0.046, 0.01, 0.014, 0.004, rgb('#40ff80'), 2.6);
    if (i % 3 !== 2) detail(f, () => car(f, u - 0.012, cm + 0.05 + (i % 2) * 0.04, false, sp(c, CARS, i), Y0 + 0.002));
  }
  // tall roadside sign with a charging bolt
  const su = hu * 0.74, sv = -hv * 0.66;
  f.box(f.b.m, su, Y0, sv, 0.022, 0.34 * c.k, 0.022, white);
  const sy = Y0 + 0.34 * c.k;
  lathe(c, su, sv, [[0.02, sy - 0.01], [0.085, sy + 0.02], [0.085, sy + 0.075], [0, sy + 0.09]], 10, mint);
  tube(c, [su + 0.02, sy + 0.09, sv + 0.092], [su - 0.018, sy + 0.048, sv + 0.092], rgb('#ffe850'), 0.007);
  tube(c, [su - 0.018, sy + 0.048, sv + 0.092], [su + 0.018, sy + 0.048, sv + 0.092], rgb('#ffe850'), 0.007);
  tube(c, [su + 0.018, sy + 0.048, sv + 0.092], [su - 0.022, sy + 0.004, sv + 0.092], rgb('#ffe850'), 0.007);
  // picnic strip
  patch(c, -hu * 0.92, hv * 0.66, hu * 0.92, hv * 0.92, '#88a860', 0.004);
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = -hu * 0.66 + (i * hu * 1.32) / (1 + c.sz);
    cafeTable(c, u, Y0 + 0.004, hv * 0.79, white, mint);
    detail(f, () => planter(c, u + 0.12 * (i % 2 ? -1 : 1), Y0 + 0.004, hv * 0.84, 0.05, 0.03));
  }
}

/** Sports tavern: a stepped dark block with a dim multi-panel pitch video wall, floodlight masts and a roof terrace. */
function buildSportsScreenTavern(lot: Lot): void {
  const c = mk(lot, 5440);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a09a90');
  const wall = K(c, '#39506c'), side = K(c, '#a8503c'), trim = K(c, '#eceae2'), gold = K(c, '#f0b830');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.82, v1 = -hv * 0.02;
  const gh = 0.15, uh = 0.2 * (1 + (c.sz - 1) * 0.3);
  const t = walls(c, u0, v0, u1, v1, Y0, 1, { wall: side, trim, gh, cornice: false, shop: true });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, gh, trim, K(c, '#1f6a44'), rgb('#ffe070'));
  const b0 = u0 + hu * 0.06, b1 = u1 - hu * 0.42;
  f.rbox(s, b0, v0 + 0.02, b1, v1 - 0.01, t, uh, wall, { top: shade(wall, 0.8) });
  // the video wall: six dim office-band panels in a dark frame, so it reads as a TV rather than a lamp
  const z = v1 - 0.01;
  const su0 = b0 + 0.03, su1 = b1 - 0.03, sy0 = t + 0.022, sy1 = t + uh - 0.024;
  const um = (su0 + su1) / 2, ym = (sy0 + sy1) / 2;
  f.face(s, 0, z, 0, 1, su0 - 0.012, su1 + 0.012, sy0 - 0.012, sy1 + 0.012, K(c, '#16181c'), 0, 0.004);
  const cols = 3, gap = 0.014;
  const pw = (su1 - su0 - (cols - 1) * gap) / cols;
  for (let i = 0; i < cols; i++) {
    const a = su0 + i * (pw + gap);
    for (let j = 0; j < 2; j++) {
      const y0 = j ? ym + gap / 2 : sy0, y1 = j ? sy1 : ym - gap / 2;
      neon(c, 0, z, 0, 1, a, a + pw, y0, y1, (i + j) % 2 ? rgb('#1c5a34') : rgb('#22683a'), 0.14, 0.007);
    }
  }
  // pitch markings kept inside the panels: halfway line, goal boxes, ball and two small score chips
  const line = rgb('#9fb4a0');
  neon(c, 0, z, 0, 1, um - 0.003, um + 0.003, sy0 + 0.008, ym - gap / 2 - 0.004, line, 0.16, 0.011);
  neon(c, 0, z, 0, 1, um - 0.003, um + 0.003, ym + gap / 2 + 0.004, sy1 - 0.028, line, 0.16, 0.011);
  for (const [ga, gb] of [[su0 + 0.008, su0 + pw * 0.45], [su1 - pw * 0.45, su1 - 0.008]]) {
    neon(c, 0, z, 0, 1, ga, gb, sy0 + 0.028, sy0 + 0.034, line, 0.16, 0.011);
  }
  disc(c, um + (su1 - su0) * 0.22, ym + gap / 2 + 0.022, z + 0.015, 0.011, rgb('#d0d4cc'), 10, c.on ? f.b.e : s, c.on ? 0.17 : 0);
  for (const sx of [-1, 1]) neon(c, 0, z, 0, 1, um + sx * 0.03 - 0.018, um + sx * 0.03 + 0.018, sy1 - 0.022, sy1 - 0.008, sx < 0 ? rgb('#b84c40') : rgb('#4878b8'), 0.17, 0.011);
  f.rbox(s, b0 - 0.012, v0 + 0.008, b1 + 0.012, v1 + 0.004, t + uh, 0.018, gold);
  // scarf-striped side tower with round windows
  f.rbox(s, b1 + 0.02, v0 + 0.02, u1 - 0.02, v0 + (v1 - v0) * 0.56, t, uh + 0.07, side, { top: trim });
  const tz = v0 + (v1 - v0) * 0.56;
  for (let i = 0; i < 3; i++) f.face(s, 0, tz, 0, 1, b1 + 0.02, u1 - 0.02, t + 0.03 + i * uh * 0.34, t + 0.05 + i * uh * 0.34, i % 2 ? gold : trim, 0, 0.004);
  const ru = (b1 + u1) / 2;
  disc(c, ru, t + uh + 0.016, tz + 0.006, 0.038, trim, 12);
  disc(c, ru, t + uh + 0.016, tz + 0.01, 0.028, rgb('#ffe8a0'), 12, c.on ? f.b.e : s, c.on ? 2.6 : 0);
  // roof terrace in front of the tower, floodlights at the corners
  parapet(f, u0, v0, u1, v1, t, 0.03, 0.016, trim);
  detail(f, () => {
    for (let i = 0; i < c.sz + 1; i++) cafeTable(c, b1 + 0.07 + i * ((u1 - b1 - 0.14) / Math.max(1, c.sz)), t, v1 - 0.09, trim, gold);
  });
  const top = t + uh + 0.018;
  for (const u of [b0 + 0.03, b1 - 0.03]) {
    f.box(f.b.m, u, top, v0 + 0.06, 0.012, 0.13, 0.012, STEEL);
    f.box(s, u, top + 0.13, v0 + 0.06, 0.09, 0.045, 0.02, K(c, '#4a525c'));
    for (let i = 0; i < 6; i++) lamp(c, u - 0.028 + (i % 3) * 0.028, top + 0.137 + Math.floor(i / 3) * 0.018, v0 + 0.073, 0.016, 0.012, 0.006, rgb('#f4f8ff'), 2.7);
  }
  // fan zone: barriers, goal and benches
  const gz = hv * 0.7;
  for (const sx of [-1, 1]) f.box(s, hu * 0.34 + sx * 0.13, Y0, gz, 0.012, 0.11, 0.012, trim);
  f.rbox(s, hu * 0.34 - 0.136, gz - 0.006, hu * 0.34 + 0.136, gz + 0.006, Y0 + 0.11, 0.012, trim);
  detail(f, () => {
    for (let i = 0; i < 7; i++) beam(c, [hu * 0.34 - 0.12 + i * 0.04, Y0 + 0.11, gz - 0.008], [hu * 0.34 - 0.12 + i * 0.04, Y0, gz - 0.085], 0.0016, trim);
    f.ellipsoid(s, hu * 0.34 - 0.04, Y0 + 0.018, gz + 0.07, 0.018, 0.018, 0.018, rgb('#f4f4f0'), 8, 4);
    planter(c, hu * 0.74, Y0, hv * 0.82, 0.07, 0.035);
  });
  const SC = [rgb('#c83a30'), rgb('#2c63c4'), rgb('#f0b830')];
  for (let i = 0; i < 1 + c.sz; i++) {
    const u = -hu * 0.68 + i * hu * 0.22;
    trestle(c, u, Y0, hv * 0.28, hv * 0.72);
    detail(f, () => flag(c, [u, Y0 + 0.15, hv * 0.8], [u, Y0 + 0.11, hv * 0.8], [u + 0.07, Y0 + 0.13, hv * 0.8], sp(c, SC, i)));
    f.box(f.b.m, u, Y0, hv * 0.8, 0.006, 0.155, 0.006, STEEL);
  }
}
// ============================================================================
// REGISTRY
// ============================================================================

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  sf2_caravanserai: 'urn crates cart pots',
  sf2_adobeTradingPost: 'urn crates cart barrel',
  sf2_yurtTeaCamp: 'firewood urn bench crates',
  sf2_stiltFishMarket: 'fish barrel crates sign',
  sf2_windmillBakery: 'cart crates cafe sign',
  sf2_moundCellar: 'barrel crates bench sign',
  sf2_oastHouseInn: 'barrel cart picnic sign',
  sf2_gatehouseTavern: 'barrel sign bench crates',
  sf2_rondavelBeerYard: 'picnic barrel firewood urn',
  sf2_zigzagTeaPavilion: 'parasol urn bench planter',
  sf2_thermopolium: 'urn crates cafe pots',
  sf2_hullRoofAlehouse: 'barrel fish picnic sign',
  sf2_staddleGranary: 'produce cart barrel bench',
  sf2_floatingMarket: 'crates produce barrel',
  sf2_coffeePotStand: 'cafe sign bench bins',
  sf2_doughnutBakery: 'cafe sign bike bins',
  sf2_lobsterShack: 'fish picnic barrel sign',
  sf2_bandstandBeerGarden: 'picnic barrel parasol lamp',
  sf2_waterTowerBrewpub: 'picnic barrel pallets sign',
  sf2_firehouseTaproom: 'barrel picnic bike sign',
  sf2_pullmanBar: 'cafe lamp sign bench',
  sf2_decoZigguratLounge: 'lamp planter sign cafe',
  sf2_paddleSteamerBar: 'barrel crates cafe sign',
  sf2_gasholderFoodHall: 'picnic bike planter sign',
  sf2_clocktowerFoodHall: 'cafe bench planter sign',
  sf2_gambrelBarnBrewery: 'barrel pallets picnic cart',
  sf2_falseFrontMercantile: 'crates barrel cart sign',
  sf2_milkBottleDairy: 'cart crates bike sign',
  sf2_gridshellMarket: 'produce crates cafe bike',
  sf2_bubbleDomeMarket: 'produce crates planter sign',
  sf2_carParkRooftopCafe: 'parasol vending bollards bike',
  sf2_skyPodBar: 'planter bench lamp sign',
  sf2_spiralGardenLounge: 'planter parasol bench sign',
  sf2_automatMart: 'vending bins bike sign',
  sf2_aframeBrewhouse: 'picnic firewood barrel sign',
  sf2_offsetCubeLounge: 'planter cafe lamp bench',
  sf2_yokochoAlley: 'crates vending bins sign',
  sf2_geodesicTaproom: 'picnic barrel planter bike',
  sf2_solarDriveIn: 'picnic bins sign bench',
  sf2_sportsScreenTavern: 'picnic barrel sign bike',
};

export const COM_SHOPS_FOOD2_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  // Age I
  { name: 'sf2_caravanserai', label: 'Caravanserai Courtyard Bazaar', style: 'Silk Road Arcaded Caravanserai', fn: buildCaravanserai, structures: ['market'], minEra: 1 },
  { name: 'sf2_adobeTradingPost', label: 'Terraced Adobe Trading Post', style: 'Pueblo Adobe with Brush Ramada', fn: buildAdobeTradingPost, structures: ['grocer', 'market'], minEra: 1 },
  { name: 'sf2_yurtTeaCamp', label: 'Felt-Yurt Tea Camp', style: 'Steppe Yurt Tea House', fn: buildYurtTeaCamp, structures: ['bistro'], minEra: 1 },
  { name: 'sf2_stiltFishMarket', label: 'Stilt-Pier Market with Giant Fish', style: 'Harbour Plank-Pier Fish Market', fn: buildStiltFishMarket, structures: ['market', 'grocer'], minEra: 1 },
  { name: 'sf2_windmillBakery', label: 'Windmill Bakehouse', style: 'Stone Tower Mill and Bakery', fn: buildWindmillBakery, structures: ['grocer', 'bistro'], minEra: 1 },
  { name: 'sf2_moundCellar', label: 'Hillside Wine-Cellar Tavern', style: 'Turf-Mound Vineyard Cellar', fn: buildMoundCellar, structures: ['tavern'], minEra: 1 },
  { name: 'sf2_oastHouseInn', label: 'Twin-Kiln Oast House Inn', style: 'Kentish Oast and Hop Garden', fn: buildOastHouseInn, structures: ['tavern'], minEra: 1 },
  { name: 'sf2_gatehouseTavern', label: 'Twin-Tower Gatehouse Tavern', style: 'Castle Gatehouse with Bridge Room', fn: buildGatehouseTavern, structures: ['tavern'], minEra: 1 },
  { name: 'sf2_rondavelBeerYard', label: 'Rondavel Beer Yard', style: 'Thatched Round-Hut Brewing Yard', fn: buildRondavelBeerYard, structures: ['tavern'], minEra: 1 },
  { name: 'sf2_zigzagTeaPavilion', label: 'Lily-Pond Tea Pavilion', style: 'Hexagonal Pavilion on a Zigzag Bridge', fn: buildZigzagTeaPavilion, structures: ['bistro'], minEra: 1 },
  { name: 'sf2_thermopolium', label: 'Colonnaded Hot-Food Counter', style: 'Roman Thermopolium', fn: buildThermopolium, structures: ['bistro', 'grocer'], minEra: 1 },
  { name: 'sf2_hullRoofAlehouse', label: 'Upturned-Boat Alehouse', style: 'Ship-Hull Roof on Flint Walls', fn: buildHullRoofAlehouse, structures: ['tavern'], minEra: 1 },
  { name: 'sf2_staddleGranary', label: 'Staddle-Stone Granary Grocer', style: 'Raised Weatherboard Granary', fn: buildStaddleGranary, structures: ['grocer', 'market'], minEra: 1 },
  { name: 'sf2_floatingMarket', label: 'Canal Floating Market', style: 'Longboats and Stilt Jetty', fn: buildFloatingMarket, structures: ['market', 'grocer'], minEra: 1 },
  // Age II
  { name: 'sf2_coffeePotStand', label: 'Giant Coffee-Pot Roadside Café', style: 'Programmatic Enamel-Pot Stand', fn: buildCoffeePotStand, structures: ['bistro', 'grocer'], minEra: 3 },
  { name: 'sf2_doughnutBakery', label: 'Giant Doughnut Bakery', style: 'Rooftop-Doughnut Drive-Up', fn: buildDoughnutBakery, structures: ['bistro', 'grocer'], minEra: 3 },
  { name: 'sf2_lobsterShack', label: 'Lobster Shack on the Jetty', style: 'Blue Plank Seafood Shack', fn: buildLobsterShack, structures: ['grocer', 'market'], minEra: 2 },
  { name: 'sf2_bandstandBeerGarden', label: 'Bandstand Beer Garden', style: 'Chestnut-Shade Garden with Copper Bandstand', fn: buildBandstandBeerGarden, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'sf2_waterTowerBrewpub', label: 'Water-Tower Brewpub', style: 'Converted Brick Water Tower', fn: buildWaterTowerBrewpub, structures: ['taproom'], minEra: 2 },
  { name: 'sf2_firehouseTaproom', label: 'Old Firehouse Taproom', style: 'Converted Engine House with Hose Tower', fn: buildFirehouseTaproom, structures: ['taproom'], minEra: 2 },
  { name: 'sf2_pullmanBar', label: 'Parlour-Carriage Cocktail Bar', style: 'Parked Pullman Cars and Platform', fn: buildPullmanBar, structures: ['cocktail_bar'], minEra: 3 },
  { name: 'sf2_decoZigguratLounge', label: 'Black-and-Gold Deco Lounge', style: 'Deco Ziggurat with Sunburst Crown', fn: buildDecoZigguratLounge, structures: ['cocktail_bar'], minEra: 3 },
  { name: 'sf2_paddleSteamerBar', label: 'Paddle-Steamer Saloon', style: 'Moored Sternwheeler Bar', fn: buildPaddleSteamerBar, structures: ['cocktail_bar', 'tavern'], minEra: 2 },
  { name: 'sf2_gasholderFoodHall', label: 'Gasholder Food Hall', style: 'Iron Guide-Frame Rotunda Market', fn: buildGasholderFoodHall, structures: ['market', 'bistro'], minEra: 3 },
  { name: 'sf2_clocktowerFoodHall', label: 'Clocktower Food Hall', style: 'Arched Brick Market with Clock Tower', fn: buildClocktowerFoodHall, structures: ['market'], minEra: 2 },
  { name: 'sf2_gambrelBarnBrewery', label: 'Red Barn Hop Brewery', style: 'Gambrel Barn with Grain Silo', fn: buildGambrelBarnBrewery, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'sf2_falseFrontMercantile', label: 'False-Front Mercantile', style: 'Frontier General Store', fn: buildFalseFrontMercantile, structures: ['grocer', 'market'], minEra: 2 },
  { name: 'sf2_milkBottleDairy', label: 'Milk-Bottle Dairy Bar', style: 'Giant Bottle and Tiled Creamery Counter', fn: buildMilkBottleDairy, structures: ['grocer', 'bistro'], minEra: 3 },
  // Age III
  { name: 'sf2_gridshellMarket', label: 'Timber Gridshell Market', style: 'Wave-Lattice Roof Market', fn: buildGridshellMarket, structures: ['market'], minEra: 5 },
  { name: 'sf2_bubbleDomeMarket', label: 'Bubble-Dome Garden Market', style: 'Air-Pillow Biodome Market', fn: buildBubbleDomeMarket, structures: ['market', 'grocer'], minEra: 5 },
  { name: 'sf2_carParkRooftopCafe', label: 'Car-Park Rooftop Cinema Café', style: 'Parking-Deck Reuse with Screen', fn: buildCarParkRooftopCafe, structures: ['bistro'], minEra: 4 },
  { name: 'sf2_skyPodBar', label: 'Saucer Sky-Pod Bar', style: 'Stem-and-Saucer Lounge', fn: buildSkyPodBar, structures: ['cocktail_bar'], minEra: 4 },
  { name: 'sf2_spiralGardenLounge', label: 'Spiral Garden Lounge', style: 'Stepped Round Terraces', fn: buildSpiralGardenLounge, structures: ['cocktail_bar', 'bistro'], minEra: 5 },
  { name: 'sf2_automatMart', label: 'Robot Automat Mart', style: 'Vending-Wall Cube with Robot Gantry', fn: buildAutomatMart, structures: ['grocer'], minEra: 4 },
  { name: 'sf2_aframeBrewhouse', label: 'Glass A-Frame Brewhouse', style: 'Alpine A-Frame with Copper Kettles', fn: buildAframeBrewhouse, structures: ['taproom'], minEra: 4 },
  { name: 'sf2_offsetCubeLounge', label: 'Stacked-Box Cocktail Lounge', style: 'Offset Cubes with Roof Terraces', fn: buildOffsetCubeLounge, structures: ['cocktail_bar'], minEra: 5 },
  { name: 'sf2_yokochoAlley', label: 'Neon Yokocho Alley', style: 'Stacked Tiny Bars and Lanterns', fn: buildYokochoAlley, structures: ['tavern', 'bistro'], minEra: 4 },
  { name: 'sf2_geodesicTaproom', label: 'Geodesic Dome Taproom', style: 'Faceted Glass Beer Dome', fn: buildGeodesicTaproom, structures: ['taproom'], minEra: 4 },
  { name: 'sf2_solarDriveIn', label: 'Solar Charge-and-Dine Drive-In', style: 'Butterfly-Canopy Diner Pod', fn: buildSolarDriveIn, structures: ['bistro', 'grocer'], minEra: 5 },
  { name: 'sf2_sportsScreenTavern', label: 'Big-Screen Sports Tavern', style: 'Video-Wall Fan Pub', fn: buildSportsScreenTavern, structures: ['tavern'], minEra: 4 },
], YARDS);
