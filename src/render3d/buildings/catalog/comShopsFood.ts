/**
 * 35 shops, eateries & bars. Registered via this file's COM_SHOPS_FOOD_CATALOG array.
 *
 * Twelve Age I looks (timber, stucco, thatch, stone and tile), twelve Age II looks (brick, iron and glass, neon
 * signs) and eleven Age III looks (container, corten, glass-box and food-tech). Every design is a different
 * massing and roofline; small shared helpers below (shopfront, sign, awning, parasol set, barrel, crate) are only
 * parts, never whole buildings.
 *
 * Art-direction compliance (see BRIEF.md): merged vertex-colour batches only; every emissive vertex is gated on
 * `lot.lit` (zero when dark/boarded); daytime glass is `dayGlassTint` (never baked yellow); window glow stays in
 * the 0.12-0.88 bands, neon signs 0.9-2.0, steady accents 2.5+; fine props in `detail()`; random salts 3500-3549.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  awning,
  barrelRibV,
  chimneyStack,
  detail,
  lampPost,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  smokePuffs,
  stripedAwning,
  weatherCol,
  windowRows,
  type Lot,
} from '../kit.ts';
import { dayGlassTint, WARM_LIT } from '../world/shared.ts';
import { parasol } from '../civicKit.ts';
import { stratifiedIndex } from '../spatialVariety.ts';
import { doorTrimAt, dressed, winTrim, type WinTrimOpts } from './resTrim.ts';

type F = Lot['f'];
type Bat = F['b']['s'];

const Y0 = 0.008;
const STEEL = rgb('#6a727c');
const OAK = rgb('#9a6b3f');
const OAK_DARK = rgb('#6b4a2c');
const TRUNK = rgb('#6a4a30');
const WARM_SIGN = rgb('#ffdfa0');

/** Everything a builder needs from the lot, resolved once (lit is 0 on dark, boarded or burnt lots). */
interface C {
  lot: Lot;
  f: F;
  hu: number;
  hv: number;
  /** 1, 2 or 3 for a 1x1, 2x2 or 3x3 lot. */
  sz: number;
  lit: number;
  on: boolean;
  boarded: boolean;
  wc: (col: RGB) => RGB;
  seed: number;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    sz: Math.max(1, Math.min(3, Math.round(Math.min(lot.hu, lot.hv) * 2))),
    lit,
    on: lit > 0,
    boarded,
    wc: (col: RGB) => weatherCol(lot, col),
    seed: lot.tx * prime + lot.ty * 37,
  };
}

/** Weathered colour from a hex string. */
function K(c: C, hex: string): RGB {
  return c.wc(rgb(hex));
}

/** Spatially anti-clustered pick for a prop colour or sub-variant (salts in the 3500 band). */
function sp<T>(c: C, arr: readonly T[], i: number, j = 0, salt = 3501): T {
  return arr[stratifiedIndex(c.lot.tx + i, c.lot.ty + j, arr.length, salt)];
}

/** Paved lot base: a coloured pad filling the lot (top at Y0). */
function ground(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, K(c, hex), 0, Y0);
}

/** Flat paving / lawn patch lying `dy` (>= 0.002) above the lot base. Use a distinct dy for overlapping patches. */
function patch(c: C, u0: number, v0: number, u1: number, v1: number, hex: string, dy = 0.002): void {
  c.f.flat(c.f.b.s, u0, v0, u1, v1, Y0 + dy, K(c, hex));
}

/** Glazing pane on a wall plane: dark by day (warm tint only when powered), warm glow at night, zero when dark. */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, base: RGB, e = 0.6, off = 0.004, trim?: WinTrimOpts): void {
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(base, WARM_LIT, c.on, 0.15), c.on ? e : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off, trim);
}

/** Emissive solid (lantern, lamp, fire bowl); a dull unlit solid when the lot has no power. Steady accent band. */
function lamp(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, e = 2.6): void {
  if (c.on) c.f.box(c.f.b.e, u, y, v, su, sy, sv, col, { e });
  else c.f.box(c.f.b.s, u, y, v, su, sy, sv, shade(col, 0.55));
}

/** Neon-band face on a vertical plane (0.9-2.0); a dim painted face when unpowered. */
function neon(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, col: RGB, e = 1.25, off = 0.01): void {
  if (c.on) c.f.face(c.f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, col, e, off);
  else c.f.face(c.f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, shade(col, 0.5), 0, off);
}

/** Lettering strip: `n` ink blocks across [u0, u1] on the front (+v) plane at v = vf (+ off), lit as neon at night. */
function letters(c: C, u0: number, u1: number, vf: number, y0: number, y1: number, ink: RGB, n: number, off: number, e = 1.1): void {
  const w = u1 - u0;
  const cell = w / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell + cell * 0.16;
    const top = y1 - (y1 - y0) * (i % 3 === 1 ? 0.34 : 0.14);
    neon(c, 0, vf, 0, 1, a, a + cell * 0.68, y0 + (y1 - y0) * 0.12, top, ink, e, off);
  }
}

/** Painted sign board on the front plane with lit lettering. `off` is the board's offset from the wall plane. */
function frontSign(c: C, u0: number, u1: number, vf: number, y0: number, y1: number, board: RGB, ink: RGB, n: number, off = 0.006, e = 1.1): void {
  c.f.face(c.f.b.s, 0, vf, 0, 1, u0, u1, y0, y1, board, 0, off);
  letters(c, u0 + (u1 - u0) * 0.08, u1 - (u1 - u0) * 0.08, vf, y0 + (y1 - y0) * 0.1, y1 - (y1 - y0) * 0.1, ink, n, off + 0.004, e);
}

/** Front-facing (+v) polygon disc lying on the plane v. */
function disc(f: F, bat: Bat, u: number, y: number, v: number, r: number, col: RGB, seg = 10, e = 0): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    f.tri(bat, [u, y, v], [u + Math.cos(a0) * r, y + Math.sin(a0) * r, v], [u + Math.cos(a1) * r, y + Math.sin(a1) * r, v], col, e);
  }
}

/** Round-headed opening (rectangle + half disc) facing +v on the plane v, from y0, `hw` half width. */
function archFace(f: F, bat: Bat, u: number, y0: number, v: number, hw: number, rectH: number, col: RGB, seg = 6, e = 0): void {
  f.quad(bat, [u - hw, y0, v], [u + hw, y0, v], [u + hw, y0 + rectH, v], [u - hw, y0 + rectH, v], col, e);
  const cy = y0 + rectH;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI;
    const a1 = ((i + 1) / seg) * Math.PI;
    f.tri(bat, [u, cy, v], [u + Math.cos(a0) * hw, cy + Math.sin(a0) * hw, v], [u + Math.cos(a1) * hw, cy + Math.sin(a1) * hw, v], col, e);
  }
}

interface WallO {
  wall: RGB;
  trim: RGB;
  win: RGB;
  top?: RGB;
  gh?: number;
  fh?: number;
  /** The front (+v) ground floor is drawn by `shopfront`, so skip its windows. */
  shop?: boolean;
  cornice?: boolean;
  noPlinth?: boolean;
  bay?: number;
  wFrac?: number;
  winH?: number;
  plinth?: RGB;
  /** Cool office-band window glow (0.12-0.228) instead of warm residential. */
  office?: boolean;
  /** Skip windows on these local sides (0 front, 1 right, 2 back, 3 left). */
  blind?: number[];
}

/**
 * Walls with a plinth, window rows (kit windowRows: residential night schedule, dark by day) and a thin cornice.
 * Returns the top y. Roofs start at the returned y.
 */
function walls(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, o: WallO): number {
  const f = c.f;
  const fh = o.fh ?? FLOOR_H;
  const gh = o.gh ?? 0.13;
  const H = gh + (floors - 1) * fh;
  f.rbox(f.b.s, u0, v0, u1, v1, y, H, o.wall, { top: o.top ?? shade(o.wall, 0.8) });
  if (!o.noPlinth) f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y, 0.026, o.plinth ?? shade(o.trim, 0.78));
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
      col: o.win,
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

interface ShopO {
  glass: RGB;
  frame: RGB;
  fascia: RGB;
  rise: RGB;
  door: RGB;
  units?: number;
  doorI?: number;
  /** Lettering ink on the fascia (lit as neon at night). */
  ink?: RGB;
  letters?: number;
}

const SHOPFRONT: WinTrimOpts = { noSill: true, noLintel: true, noJambs: true };

/** Ground-floor shopfront on the front (+v) wall plane at v = vf: bulkhead, glazing, mullions, door and fascia. */
function shopfront(c: C, u0: number, u1: number, vf: number, y: number, gh: number, o: ShopO): void {
  const f = c.f;
  const s = f.b.s;
  const span = u1 - u0;
  const n = o.units ?? Math.max(2, Math.round(span / 0.2));
  const cell = span / n;
  const doorI = o.doorI ?? Math.floor(n / 2);
  const gy0 = y + 0.06;
  const gy1 = y + gh - 0.04;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell;
    const b = a + cell;
    if (i === doorI) {
      f.face(s, 0, vf, 0, 1, a + 0.014, b - 0.014, y + 0.03, gy1 - 0.004, o.door, 0, 0.005);
      doorTrimAt(f, (a + b) / 2, vf, 0, 1, y + 0.03, cell - 0.028, gy1 - 0.034 - y, o.door, 0.0042, { hood: false, step: true });
    } else {
      f.face(s, 0, vf, 0, 1, a + 0.008, b - 0.008, y + 0.03, gy0 - 0.002, o.rise, 0, 0.004);
      pane(c, 0, vf, 0, 1, a + 0.008, b - 0.008, gy0, gy1, o.glass, 0.45 + 0.35 * ((i * 37 + c.seed) % 10) / 10, 0.004, SHOPFRONT);
    }
  }
  for (let i = 0; i <= n; i++) {
    const a = u0 + i * cell;
    f.rbox(s, a - 0.004, vf, a + 0.004, vf + 0.009, y + 0.03, gy1 - y - 0.03, o.frame);
  }
  f.rbox(s, u0 - 0.004, vf, u1 + 0.004, vf + 0.012, y + gh - 0.036, 0.036, o.fascia);
  if (o.ink) letters(c, u0 + span * 0.2, u1 - span * 0.2, vf, y + gh - 0.03, y + gh - 0.008, o.ink, o.letters ?? 6, 0.0155);
}

/** Awning along a shopfront, sitting just under the fascia. Skipped on boarded lots. */
function shopAwning(c: C, u0: number, u1: number, vf: number, y: number, gh: number, a: RGB, b?: RGB, depth = 0.07): void {
  if (c.boarded) return;
  const d = Math.min(depth, c.hv - 0.03 - vf - 0.012);
  if (d < 0.02) return;
  const drop = 0.022;
  const ay = y + gh - 0.046 - drop;
  if (b) stripedAwning(c.f, 0, u0, u1, vf + 0.012, ay, d, a, b, drop);
  else awning(c.f, 0, u0, u1, vf + 0.012, ay, d, a, drop);
}

// ---- small props (all near-only) -------------------------------------------------------------------------

function crate(c: C, u: number, y: number, v: number, col: RGB, s = 0.028, h = 0.02): void {
  c.f.box(c.f.b.s, u, y, v, s, h, s * 0.78, col, { top: shade(col, 1.12) });
}

function barrel(c: C, u: number, y: number, v: number, r = 0.015, h = 0.032, col: RGB = OAK): void {
  c.f.cyl(c.f.b.s, u, y, v, r, h, col, 8, r, shade(col, 1.15));
  c.f.cyl(c.f.b.m, u, y + h * 0.22, v, r * 1.08, 0.004, STEEL, 8, r * 1.08);
}

function cafeTable(c: C, u: number, y: number, v: number, top: RGB, chairCol: RGB = OAK_DARK): void {
  const f = c.f;
  f.cyl(f.b.m, u, y, v, 0.003, 0.02, STEEL, 4);
  f.cyl(f.b.s, u, y + 0.02, v, 0.016, 0.004, top, 8);
  f.box(f.b.s, u - 0.027, y, v, 0.011, 0.013, 0.011, chairCol, { top: shade(chairCol, 1.2) });
  f.box(f.b.s, u + 0.027, y, v, 0.011, 0.013, 0.011, chairCol, { top: shade(chairCol, 1.2) });
}

function bushTree(c: C, u: number, y: number, v: number, r: number, leaf: RGB, trunkH = 0.05): void {
  const f = c.f;
  f.cyl(f.b.s, u, y, v, 0.008, trunkH, TRUNK, 6);
  f.ellipsoid(f.b.s, u, y + trunkH + r * 0.7, v, r, r * 0.85, r, leaf, 7, 4);
}

/** Short run of steady-glow bulbs between two points (string lights). Plain bulbs when unpowered. */
function bulbs(c: C, u0: number, v0: number, u1: number, v1: number, y: number, n: number, col: RGB = rgb('#ffe6a8')): void {
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const sag = Math.sin(t * Math.PI) * 0.012;
    lamp(c, u0 + (u1 - u0) * t, y - sag, v0 + (v1 - v0) * t, 0.007, 0.007, 0.007, col, 2.7);
  }
}

/** Thin pole of the given height in the metal batch (flag poles, sign posts, stair rails). */
function pole(c: C, u: number, y: number, v: number, h: number, col: RGB = STEEL, r = 0.004): void {
  c.f.cyl(c.f.b.m, u, y, v, r, h, col, 5);
}

/** A conical roof from `seg` alternating-colour wedges (kiosks, pavilions, parasols). Base ring at y, apex at y + h. */
function coneWedges(f: F, u: number, y: number, v: number, r: number, h: number, a: RGB, b: RGB, seg = 8): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    f.tri(f.b.s, [u + Math.cos(a1) * r, y, v + Math.sin(a1) * r], [u + Math.cos(a0) * r, y, v + Math.sin(a0) * r], [u, y + h, v], i % 2 === 0 ? a : b);
  }
}

/** Three-sided low rail (front, left, right) around a terrace; `gap` leaves an opening in the front rail. */
function rail3(c: C, u0: number, v0: number, u1: number, v1: number, h: number, col: RGB, gap = 0.1, y = Y0): void {
  const s = c.f.b.s;
  const th = 0.006;
  const um = (u0 + u1) / 2;
  c.f.rbox(s, u0, v1 - th, um - gap / 2, v1, y, h, col);
  c.f.rbox(s, um + gap / 2, v1 - th, u1, v1, y, h, col);
  c.f.rbox(s, u0, v0, u0 + th, v1, y, h, col);
  c.f.rbox(s, u1 - th, v0, u1, v1, y, h, col);
}

function planter(c: C, u: number, y: number, v: number, su = 0.04, sv = 0.02, leaf: RGB = rgb('#4f8a3c')): void {
  c.f.box(c.f.b.s, u, y, v, su, 0.016, sv, rgb('#a98563'));
  c.f.box(c.f.b.s, u, y + 0.016, v, su * 0.82, 0.012, sv * 0.8, leaf);
}

/** Front door with a small hood on the front plane v = vf. */
function frontDoor(c: C, u: number, vf: number, y: number, w: number, h: number, col: RGB, hood: RGB): void {
  const f = c.f;
  f.face(f.b.s, 0, vf, 0, 1, u - w / 2, u + w / 2, y + 0.03, y + 0.03 + h, col, 0, 0.0065);
  doorTrimAt(f, u, vf, 0, 1, y + 0.03, w, h, col, 0.0065, { hood: false, step: true });
  f.rbox(f.b.s, u - w / 2 - 0.012, vf, u + w / 2 + 0.012, vf + 0.03, y + 0.034 + h, 0.008, hood);
}

/** Glass wall panes with thin metal frames on one side of a rectangle: side 0 front (+v), 1 right (+u), 2 back, 3 left. `a0..a1` run along u (sides 0, 2) or v (sides 1, 3). */
function glassWall(c: C, side: number, plane: number, a0: number, a1: number, y0: number, y1: number, base: RGB, n: number, e = 0.5, frame: RGB = STEEL): void {
  const f = c.f;
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const p = a0 + i * step + 0.004, q = a0 + (i + 1) * step - 0.004;
    const [cu, cv, nu, nv, t0, t1] =
      side === 0 ? [0, plane, 0, 1, p, q] : side === 2 ? [0, plane, 0, -1, -q, -p] : side === 1 ? [plane, 0, 1, 0, -q, -p] : [plane, 0, -1, 0, p, q];
    pane(c, cu, cv, nu, nv, t0, t1, y0, y1, base, e, 0);
  }
  for (let i = 0; i <= n; i++) {
    const a = a0 + i * step;
    if (side === 0 || side === 2) f.rbox(f.b.m, a - 0.004, plane - 0.004, a + 0.004, plane + 0.004, y0, y1 - y0, frame);
    else f.rbox(f.b.m, plane - 0.004, a - 0.004, plane + 0.004, a + 0.004, y0, y1 - y0, frame);
  }
}

/** Tilted flat panel (PV, canopy slope) from a low edge to a high edge across u0..u1, in the chosen batch. */
function slopePanel(f: F, bat: Bat, u0: number, u1: number, vLow: number, yLow: number, vHigh: number, yHigh: number, col: RGB, e = 0): void {
  if (vHigh > vLow) f.quad(bat, [u0, yLow, vLow], [u1, yLow, vLow], [u1, yHigh, vHigh], [u0, yHigh, vHigh], col, e);
  else f.quad(bat, [u1, yLow, vLow], [u0, yLow, vLow], [u0, yHigh, vHigh], [u1, yHigh, vHigh], col, e);
}

/** Palm: tapered trunk and six drooping double-sided fronds. */
function palm(c: C, u: number, y: number, v: number, h: number, leaf: RGB): void {
  const f = c.f;
  f.cyl(f.b.s, u, y, v, 0.009, h, K(c, '#8a6a44'), 6, 0.005);
  const cy = y + h;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const C0: [number, number, number] = [u, cy, v];
    const T: [number, number, number] = [u + dx * 0.075, cy - 0.028, v + dz * 0.075];
    const S1: [number, number, number] = [u + dx * 0.035 - dz * 0.016, cy + 0.006, v + dz * 0.035 + dx * 0.016];
    const S2: [number, number, number] = [u + dx * 0.035 + dz * 0.016, cy + 0.006, v + dz * 0.035 - dx * 0.016];
    f.tri(f.b.s, C0, S1, T, leaf);
    f.tri(f.b.s, C0, T, S1, leaf);
    f.tri(f.b.s, C0, T, S2, shade(leaf, 0.9));
    f.tri(f.b.s, C0, S2, T, shade(leaf, 0.9));
  }
}

// ============================================================================
// AGE I (minEra 1): timber, stucco, thatch, stone, tile
// ============================================================================

/** 1. Ochre stucco corner café with a railed pavement terrace of coloured parasols. */
function buildPavementCafeParasols(lot: Lot): void {
  const c = mk(lot, 3511);
  const { f, hu, hv } = c;
  ground(c, '#b9ae98');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.84, v1 = -hv * 0.1;
  const trim = K(c, '#f5ead2');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: K(c, '#e4b676'), trim, win: K(c, '#4b5b6c'), shop: true });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#4b6a80'), frame: trim, fascia: K(c, '#2e5f48'), rise: K(c, '#6c4a35'), door: K(c, '#70503d'), ink: WARM_SIGN, letters: 7 });
  shopAwning(c, u0 + 0.04, u1 - 0.04, v1, Y0, 0.13, K(c, '#c8412f'), K(c, '#f1e6d0'));
  pitchedRoof(f, u0, v0, u1, v1, top, 0.1, K(c, '#c4683f'), { kind: 'hip', overhang: 0.03, trim });
  chimneyStack(f, u1 - 0.12, v0 + 0.14, top + 0.03, 0.08, K(c, '#a4473a'), 0.04, c.on);
  roofBoxes(c, u0 + 0.08, v0 + 0.08, u1 - 0.08, v1 - 0.08, top + 0.05);
  const tv0 = v1 + 0.105, tv1 = hv - 0.06;
  patch(c, -hu * 0.78, tv0 - 0.02, hu * 0.78, tv1, '#d6c9ac');
  const cols = 2 * c.sz, rows = c.sz;
  const PAR = [rgb('#c8412f'), rgb('#2c63c4'), rgb('#f0c24a'), rgb('#2e8a5a')];
  detail(f, () => {
    rail3(c, -hu * 0.78, tv0 - 0.02, hu * 0.78, tv1, 0.02, K(c, '#3d4650'), 0.12, Y0 + 0.002);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const u = -hu * 0.62 + (i + 0.5) * ((hu * 1.24) / cols);
        const v = tv0 + (j + 0.5) * ((tv1 - tv0 - 0.02) / rows);
        cafeTable(c, u, Y0 + 0.002, v, K(c, '#f4efe2'));
        parasol(f, u + 0.011, v + 0.007, Y0 + 0.002, sp(c, PAR, i, j));
      }
    }
    planter(c, -hu * 0.74, Y0 + 0.002, tv1 - 0.03, 0.045, 0.02);
    planter(c, hu * 0.74, Y0 + 0.002, tv1 - 0.03, 0.045, 0.02);
    lampPost(f, hu * 0.7, tv1 - 0.04, Y0 + 0.002, 0.1, c.on);
  });
}

/** 2. English coaching inn: half-timber jettied front range over a carriage arch, two rear wings round a cobbled yard. */
function buildCoachingInnCourtyard(lot: Lot): void {
  const c = mk(lot, 3517);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a89f8a');
  const plaster = K(c, '#eadfc3'), beam = K(c, '#5a3e2a'), tile = K(c, '#b0583a'), win = K(c, '#46566a');
  const u0 = -hu * 0.86, u1 = hu * 0.86, vm = hv * 0.1, vf = hv * 0.6;
  const aw = Math.min(0.11, hu * 0.2);
  const gh = 0.15;
  const topL = walls(c, u0, vm, -aw, vf, Y0, 1, { wall: plaster, trim: beam, win, gh, cornice: false, blind: [1] });
  walls(c, aw, vm, u1, vf, Y0, 1, { wall: plaster, trim: beam, win, gh, cornice: false, blind: [3] });
  // jettied upper storey carried over the carriage arch
  const up0 = u0 - 0.02, up1 = u1 + 0.02, uv0 = vm - 0.018, uv1 = vf + 0.026;
  const uh = 0.115;
  f.rbox(s, up0, uv0, up1, uv1, topL, uh, plaster, { top: shade(plaster, 0.8) });
  const wo = { bays: Math.max(3, Math.round((up1 - up0) / 0.16)), wFrac: 0.5, winH: 0.06, col: win, lit: c.lit, sill: beam, lintel: null, mullion: null };
  for (const d of [0, 1, 2, 3]) windowRows(f, up0, uv0, up1, uv1, d, [topL + 0.024], c.seed + d, wo);
  // timber studs, sill beam and brace panels on the front of the jetty
  f.rbox(s, up0, uv1, up1, uv1 + 0.009, topL - 0.012, 0.016, beam);
  for (let i = 0; i <= 8; i++) {
    const a = up0 + 0.006 + (i / 8) * (up1 - up0 - 0.012);
    f.rbox(s, a - 0.004, uv1, a + 0.004, uv1 + 0.007, topL + 0.004, uh - 0.012, beam);
  }
  f.rbox(s, up0 - 0.004, uv1, up1 + 0.004, uv1 + 0.008, topL + uh - 0.016, 0.014, beam);
  // carriage-arch back wall in shadow plus lintel beam
  f.face(s, 0, vm + 0.004, 0, 1, -aw, aw, Y0 + 0.01, topL - 0.01, shade(beam, 0.75), 0, 0.002);
  f.rbox(s, -aw, vm, aw, vf + 0.012, topL - 0.024, 0.018, beam);
  // roofs: tall front gable, lower wings
  pitchedRoof(f, up0, uv0, up1, uv1, topL + uh, 0.15, tile, { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: plaster, trim: beam });
  const ww = Math.max(0.17, hu * 0.32);
  const wv0 = -hv * 0.82;
  for (const side of [-1, 1]) {
    const a = side < 0 ? u0 : u1 - ww;
    const topW = walls(c, a, wv0, a + ww, vm - 0.004, Y0, 1, { wall: plaster, trim: beam, win, gh: 0.14, cornice: false, blind: [side < 0 ? 1 : 3] });
    pitchedRoof(f, a, wv0, a + ww, vm - 0.004, topW, 0.07, tile, { kind: 'gable', ridgeU: false, overhang: 0.024, gableWall: plaster, trim: beam });
  }
  // cobbled yard, cart, well, hay
  patch(c, u0 + ww + 0.02, wv0, u1 - ww - 0.02, vm - 0.006, '#9b9483');
  patch(c, -aw, vm, aw, hv - 0.03, '#9b9483', 0.003);
  frontDoor(c, u1 - 0.2, vf, Y0, 0.05, 0.1, K(c, '#70503d'), beam);
  lamp(c, u1 - 0.12, Y0 + 0.1, vf + 0.014, 0.014, 0.022, 0.014, rgb('#ffd890'), 2.6);
  f.box(f.b.m, -aw - 0.035, Y0 + 0.16, vf + 0.04, 0.004, 0.006, 0.07, STEEL);
  f.box(s, -aw - 0.035, Y0 + 0.113, vf + 0.07, 0.006, 0.05, 0.05, shade(plaster, 1.05));
  detail(f, () => {
    f.box(s, 0.0, Y0 + 0.003, -hv * 0.3, 0.1, 0.02, 0.05, OAK_DARK, { top: OAK });
    f.box(s, 0.0, Y0 + 0.023, -hv * 0.3, 0.08, 0.02, 0.04, rgb('#d8b85a'));
    for (const du of [-0.04, 0.04]) f.box(s, du, Y0 + 0.003, -hv * 0.3 - 0.03, 0.012, 0.03, 0.006, OAK_DARK);
    f.cyl(s, hu * 0.05, Y0 + 0.003, -hv * 0.62, 0.025, 0.03, rgb('#8f877a'), 8, 0.025, rgb('#3a3f46'));
    for (let i = 0; i < c.sz; i++) barrel(c, -hu * 0.3 + i * 0.05, Y0 + 0.003, hv * 0.8);
  });
}

/** 3. Narrow red-brick green-grocer with a raised painted sign board and a bright crate display on the pavement. */
function buildGreenGrocerCrates(lot: Lot): void {
  const c = mk(lot, 3521);
  const { f, hu, hv } = c;
  ground(c, '#b3ad9f');
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.84, v1 = hv * 0.02;
  const brick = K(c, '#a3452f'), cream = K(c, '#efe3c6');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: brick, trim: cream, win: K(c, '#44566a'), shop: true, top: K(c, '#8a8479') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#4d6c72'), frame: K(c, '#2f6b3f'), fascia: K(c, '#2f6b3f'), rise: K(c, '#356241'), door: K(c, '#4d5852'), ink: rgb('#fff1c0'), letters: 8, units: Math.max(3, c.sz * 3) });
  shopAwning(c, u0 + 0.04, u1 - 0.04, v1, Y0, 0.13, K(c, '#2f9a52'), K(c, '#f4efe0'), 0.085);
  parapet(f, u0 - 0.011, v0 - 0.011, u1 + 0.011, v1 + 0.011, top, 0.04, 0.02, cream);
  // raised signboard parapet above the front
  f.rbox(f.b.s, u0 + 0.02, v1 - 0.016, u1 - 0.02, v1 + 0.004, top, 0.085, brick);
  f.face(f.b.s, 0, v1 + 0.004, 0, 1, u0 + 0.04, u1 - 0.04, top + 0.015, top + 0.07, K(c, '#2f6b3f'), 0, 0.004);
  letters(c, u0 + 0.07, u1 - 0.07, v1 + 0.004, top + 0.024, top + 0.062, rgb('#fff1c0'), 9, 0.0085);
  f.rbox(f.b.s, u0 + 0.02, v1 - 0.016, u1 - 0.02, v1 + 0.004, top + 0.085, 0.01, cream);
  roofBoxes(c, u0, v0, u1, v1, top);
  // crate display
  const CR = [rgb('#c8412f'), rgb('#e0912f'), rgb('#4e9a3c'), rgb('#e5c43a'), rgb('#7a3d8c')];
  const rows = c.sz, per = 3 * c.sz;
  detail(f, () => {
    for (let r = 0; r < rows; r++) {
      const v = v1 + 0.115 + r * 0.075;
      if (v > hv - 0.045) break;
      f.rbox(f.b.s, u0 + 0.02, v - 0.022, u1 - 0.02, v + 0.022, Y0, 0.018, K(c, '#7a5a3c'));
      for (let i = 0; i < per; i++) {
        const u = u0 + 0.06 + (i + 0.5) * ((u1 - u0 - 0.12) / per);
        crate(c, u, Y0 + 0.018, v, sp(c, CR, i, r), 0.034, 0.02);
        if ((i + r) % 2 === 0) crate(c, u, Y0 + 0.038, v, sp(c, CR, i + 2, r + 1), 0.026, 0.016);
      }
    }
    f.box(f.b.m, u1 - 0.03, Y0, hv - 0.05, 0.006, 0.07, 0.006, STEEL);
    f.box(f.b.s, u1 - 0.03, Y0 + 0.07, hv - 0.05, 0.045, 0.034, 0.004, K(c, '#4d5852'));
  });
}

/** Rooftop plant boxes and a vent stack on a flat roof (near-only). */
function roofBoxes(c: C, u0: number, v0: number, u1: number, v1: number, y: number): void {
  detail(c.f, () => {
    c.f.box(c.f.b.s, u0 + (u1 - u0) * 0.3, y, v0 + (v1 - v0) * 0.28, 0.07, 0.036, 0.05, rgb('#9a9a96'), { top: rgb('#b8b8b2') });
    c.f.cyl(c.f.b.m, u1 - (u1 - u0) * 0.22, y, v0 + (v1 - v0) * 0.3, 0.012, 0.05, STEEL, 6);
  });
}

/** 4. Gable-fronted butcher: white-tiled front, wide red-and-cream hanging awning, hook rail with carcasses, bull's-head board. */
function buildButcherHangingAwning(lot: Lot): void {
  const c = mk(lot, 3527);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b1a999');
  const u0 = -hu * 0.7, u1 = hu * 0.7, v0 = -hv * 0.84, v1 = hv * 0.0;
  const cream = K(c, '#efe4cc'), timber = K(c, '#6e4d38'), red = K(c, '#a8302a');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: K(c, '#e8d6b0'), trim: cream, win: K(c, '#48586a'), shop: true, gh: 0.14 });
  // white tiled ground floor panel behind the glazing
  f.face(s, 0, v1, 0, 1, u0 + 0.01, u1 - 0.01, Y0 + 0.03, Y0 + 0.14, K(c, '#f4f1ea'), 0, 0.002);
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.14, { glass: K(c, '#4d6572'), frame: timber, fascia: red, rise: K(c, '#f1eee6'), door: K(c, '#6e4e3c'), ink: rgb('#fff0c8'), letters: 7, units: Math.max(3, c.sz * 3) });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.14, red, cream, 0.095);
  // steep street gable with a bull's-head board and ridge vent
  const rt = pitchedRoof(f, u0, v0, u1, v1, top, 0.19, K(c, '#9a4a35'), { kind: 'gable', ridgeU: false, overhang: 0.03, gableWall: K(c, '#e8d6b0'), trim: cream });
  f.rbox(s, -0.028, (v0 + v1) / 2 - 0.03, 0.028, (v0 + v1) / 2 + 0.03, rt - 0.01, 0.026, cream, { top: timber });
  disc(f, s, 0, top + 0.07, v1 + 0.012, 0.04, red, 10);
  disc(f, s, 0, top + 0.07, v1 + 0.0165, 0.026, cream, 10);
  detail(f, () => {
    // hook rail with hanging joints, trestle with trays, chopping block and kerb planters
    const hy = Y0 + 0.085;
    f.rbox(f.b.m, u0 + 0.04, v1 + 0.05, u1 - 0.04, v1 + 0.056, hy, 0.005, STEEL);
    for (let i = 0; i < 3 * c.sz; i++) {
      const u = u0 + 0.07 + (i + 0.5) * ((u1 - u0 - 0.14) / (3 * c.sz));
      f.box(s, u, hy - 0.04, v1 + 0.053, 0.014, 0.04, 0.012, sp(c, [rgb('#b8453c'), rgb('#d27a6a'), rgb('#a3302c')], i), { top: rgb('#e8b0a0') });
    }
    f.box(s, 0, Y0, hv - 0.09, 0.1, 0.03, 0.04, K(c, '#7a5a3c'), { top: rgb('#e8e0d0') });
    f.cyl(s, u1 - 0.05, Y0, hv - 0.06, 0.02, 0.03, OAK, 8, 0.02, rgb('#d8c49a'));
    planter(c, u0 + 0.04, Y0, hv - 0.06, 0.045, 0.02);
  });
}

/** 5. Japanese-style tea house: raised veranda, deep hipped tile roof, shoji walls, red paper lanterns and a maple. */
function buildTeaHouseLanterns(lot: Lot): void {
  const c = mk(lot, 3533);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b4ad9c');
  patch(c, -hu * 0.9, hv * 0.38, hu * 0.9, hv - 0.04, '#c9c2ae');
  const u0 = -hu * 0.62, u1 = hu * 0.62, v0 = -hv * 0.6, v1 = hv * 0.26;
  const wood = K(c, '#8a5f3b'), plaster = K(c, '#f0e9d6'), roof = K(c, '#8a4a38');
  // raised veranda deck (engawa) and the room
  f.rbox(s, u0 - 0.07, v0 - 0.05, u1 + 0.07, v1 + 0.09, Y0, 0.03, wood, { top: K(c, '#b58a5e') });
  const wy = Y0 + 0.03, wh = 0.135;
  f.rbox(s, u0, v0, u1, v1, wy, wh, plaster, { top: shade(plaster, 0.8) });
  // dark timber frame grid with warm shoji panes on the front and sides
  const n = Math.max(3, Math.round((u1 - u0) / 0.13));
  for (let i = 0; i <= n; i++) {
    const a = u0 + (i / n) * (u1 - u0);
    f.rbox(s, a - 0.005, v1, a + 0.005, v1 + 0.008, wy, wh, K(c, '#74543d'));
    if (i < n) pane(c, 0, v1, 0, 1, a + 0.008, a + (u1 - u0) / n - 0.008, wy + 0.012, wy + wh - 0.012, K(c, '#d8d2bc'), 0.85, 0.004);
  }
  f.rbox(s, u0 - 0.005, v1, u1 + 0.005, v1 + 0.008, wy + wh - 0.012, 0.012, K(c, '#74543d'));
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1, d, [wy + 0.025], c.seed + d, { bays: 3, wFrac: 0.6, winH: 0.06, col: K(c, '#d8d2bc'), lit: c.lit, sill: null, lintel: null, mullion: null });
  // deep hipped roof with wide eaves
  const rt = pitchedRoof(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, wy + wh, 0.12, roof, { kind: 'hip', overhang: 0.05, trim: K(c, '#5a3a2a') });
  f.cyl(f.b.m, 0, rt - 0.006, (v0 + v1) / 2, 0.012, 0.03, K(c, '#c9b06a'), 6, 0.004);
  // paper lanterns hung from the front eave, stone path, gate and maple
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = u0 + 0.02 + (i + 0.5) * ((u1 - u0 - 0.04) / (2 + c.sz));
    f.cyl(f.b.s, u, wy + wh - 0.044, v1 + 0.05, 0.003, 0.04, K(c, '#6c503a'), 4);
    lamp(c, u, wy + wh - 0.08, v1 + 0.05, 0.03, 0.04, 0.03, rgb('#ff4a2a'), 2.6);
  }
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(s, 0, Y0 + 0.002, hv * 0.48 + i * 0.045, 0.045, 0.006, 0.03, rgb('#9a9a92'));
    f.box(s, -hu * 0.8, Y0, hv * 0.62, 0.03, 0.05, 0.03, rgb('#8f8f88'));
    f.box(s, -hu * 0.8, Y0 + 0.05, hv * 0.62, 0.046, 0.012, 0.046, rgb('#7a7a74'));
  });
  bushTree(c, hu * 0.74, Y0, hv * 0.56, 0.085, K(c, '#c4412f'), 0.06);
  bushTree(c, -hu * 0.74, Y0, -hv * 0.5, 0.075, K(c, '#4a8a42'), 0.05);
}

/** 6. Thatched cider house: golden thatch to the ground floor eaves, cob walls, barrel stacks, a cider press and an apple orchard. */
function buildThatchedCiderHouse(lot: Lot): void {
  const c = mk(lot, 3539);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a9a68c');
  patch(c, -hu * 0.92, -hv * 0.92, hu * 0.92, hv * 0.92, '#7fa152', 0.003);
  patch(c, -hu * 0.5, hv * 0.12, hu * 0.3, hv - 0.04, '#b9ad90', 0.005);
  const u0 = -hu * 0.74, u1 = hu * 0.5, v0 = -hv * 0.7, v1 = hv * 0.14;
  const cob = K(c, '#eee4cc'), beam = K(c, '#4f3826');
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: cob, trim: beam, win: K(c, '#46566a'), gh: 0.15, cornice: false, bay: 0.2, wFrac: 0.45 });
  frontDoor(c, u0 + (u1 - u0) * 0.62, v1, Y0, 0.05, 0.1, K(c, '#74543d'), beam);
  lamp(c, u0 + (u1 - u0) * 0.62 + 0.05, Y0 + 0.1, v1 + 0.012, 0.014, 0.022, 0.014, rgb('#ffd890'), 2.6);
  // deep thatch, rolled ridge and chimney
  const rt = pitchedRoof(f, u0, v0, u1, v1, top, 0.17, K(c, '#9a7a42'), { kind: 'hip', overhang: 0.035, trim: K(c, '#6e5528'), ridgeCap: true });
  f.rbox(s, u0 + 0.12, (v0 + v1) / 2 - 0.012, u1 - 0.12, (v0 + v1) / 2 + 0.012, rt - 0.004, 0.012, K(c, '#8c6a32'));
  chimneyStack(f, u0 + 0.1, (v0 + v1) / 2, top + 0.04, 0.15, K(c, '#8a7f70'), 0.05, c.on);
  // barrels, cider press, hay and orchard trees
  detail(f, () => {
    const bx = u1 + 0.1;
    for (let i = 0; i < 3; i++) barrel(c, bx + (i % 2) * 0.034, Y0 + 0.005, v1 - 0.12 + i * 0.03);
    barrel(c, bx + 0.017, Y0 + 0.037, v1 - 0.105, 0.015, 0.03);
    // press: two posts, cross beam, screw and tub
    const pu = -hu * 0.1, pv = hv * 0.55;
    f.box(s, pu - 0.035, Y0 + 0.005, pv, 0.01, 0.08, 0.01, OAK_DARK);
    f.box(s, pu + 0.035, Y0 + 0.005, pv, 0.01, 0.08, 0.01, OAK_DARK);
    f.box(s, pu, Y0 + 0.07, pv, 0.09, 0.012, 0.014, OAK_DARK);
    f.cyl(f.b.m, pu, Y0 + 0.02, pv, 0.004, 0.052, STEEL, 5);
    f.cyl(s, pu, Y0 + 0.005, pv, 0.03, 0.02, OAK, 8, 0.03, rgb('#c9a05a'));
  });
  const apples = [rgb('#c4412f'), rgb('#d98a2f')];
  for (let i = 0; i < 2 + c.sz; i++) {
    const tu = -hu * 0.8 + i * (hu * 1.6 / (1 + c.sz)) + 0.03;
    const tv = i % 2 === 0 ? -hv * 0.84 : hv * 0.74;
    if (Math.abs(tu) > hu - 0.12) continue;
    bushTree(c, tu, Y0 + 0.003, tv, 0.07, K(c, '#5e9a48'), 0.04);
    detail(f, () => {
      for (let k = 0; k < 3; k++) f.box(s, tu + (k - 1) * 0.035, Y0 + 0.07, tv + 0.04, 0.008, 0.008, 0.008, sp(c, apples, i, k));
    });
  }
}

/** 7. Village bakery: brick shop with a clipped-gable roof, a domed brick bread oven and a tall smoking flue. */
function buildVillageBakeryChimney(lot: Lot): void {
  const c = mk(lot, 3541);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b2a994');
  const u0 = -hu * 0.74, u1 = hu * 0.4, v0 = -hv * 0.76, v1 = hv * 0.08;
  const brick = K(c, '#a9503a'), cream = K(c, '#f1e5c8');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: brick, trim: cream, win: K(c, '#46566a'), shop: true });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#4d6572'), frame: cream, fascia: K(c, '#7a523a'), rise: K(c, '#8a6646'), door: K(c, '#6e4e3c'), ink: rgb('#ffe3a0'), letters: 5 });
  shopAwning(c, u0 + 0.04, u1 - 0.04, v1, Y0, 0.13, K(c, '#d9a23a'), K(c, '#f4ecd8'));
  pitchedRoof(f, u0, v0, u1, v1, top, 0.12, K(c, '#b85c3a'), { kind: 'clipped_gable', ridgeU: true, overhang: 0.03, gableWall: brick, trim: cream });
  // brick bread oven: drum, dome and a tall flue
  const r = Math.min(0.1, hu * 0.2), ou = u1 + r + 0.03, ov = -hv * 0.3;
  f.cyl(s, ou, Y0, ov, r, 0.12, K(c, '#9a4632'), 10, r, K(c, '#7c3a2a'));
  f.dome(s, ou, Y0 + 0.12, ov, r * 0.96, K(c, '#8a4030'), 10, 3, 0.8);
  const fu = ou - r * 0.2, fv = ov - r * 0.3;
  f.rbox(s, fu - 0.026, fv - 0.026, fu + 0.026, fv + 0.026, Y0 + 0.1, 0.36, K(c, '#8c4533'), { top: K(c, '#4a3a34') });
  f.rbox(s, fu - 0.034, fv - 0.034, fu + 0.034, fv + 0.034, Y0 + 0.43, 0.02, cream);
  if (c.on) smokePuffs(f, fu, Y0 + 0.45, fv, 0.022, 4);
  lamp(c, ou, Y0 + 0.025, ov + r + 0.004, 0.03, 0.02, 0.004, rgb('#ff9a40'), 2.6);
  // hanging loaf sign, racks of loaves, flour sacks
  f.box(f.b.m, u0 + 0.03, Y0 + 0.17, v1 + 0.035, 0.006, 0.006, 0.07, STEEL);
  f.ellipsoid(s, u0 + 0.03, Y0 + 0.145, v1 + 0.07, 0.016, 0.014, 0.03, rgb('#d9a050'), 7, 4);
  detail(f, () => {
    for (let k = 0; k < c.sz; k++) {
      const v = v1 + 0.11 + k * 0.07;
      if (v > hv - 0.05) break;
      f.rbox(s, u0 + 0.05, v - 0.02, u1 - 0.1, v + 0.02, Y0 + 0.002, 0.03, K(c, '#7a5a3c'));
      for (let i = 0; i < 5; i++) f.ellipsoid(s, u0 + 0.09 + i * ((u1 - u0 - 0.24) / 4), Y0 + 0.042, v, 0.014, 0.01, 0.012, sp(c, [rgb('#d9a050'), rgb('#c88a3c'), rgb('#e5b765')], i, k), 6, 3);
    }
    for (let i = 0; i < 3; i++) f.box(s, u1 + 0.05 + (i % 2) * 0.03, Y0 + 0.002, v1 + 0.09 + i * 0.025, 0.026, 0.03, 0.022, rgb('#efe6d2'));
  });
}

/** 8. Lantern-lit night market: two lanes of canopy stalls, a tiled back row, string lights and a neon gateway. */
function buildNightMarketStalls(lot: Lot): void {
  const c = mk(lot, 3547);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#7d7f84');
  patch(c, -hu * 0.9, -hv * 0.6, hu * 0.9, hv * 0.92, '#8f9094', 0.003);
  // back row of tiled shops
  const bv0 = -hv * 0.9, bv1 = -hv * 0.62;
  const topB = walls(c, -hu * 0.9, bv0, hu * 0.9, bv1, Y0, 1, { wall: K(c, '#d9c9a4'), trim: K(c, '#8a5a3a'), win: K(c, '#46566a'), shop: true, gh: 0.13, cornice: false });
  shopfront(c, -hu * 0.86, hu * 0.86, bv1, Y0, 0.13, { glass: K(c, '#4d6572'), frame: K(c, '#8a5a3a'), fascia: K(c, '#8c2f2a'), rise: K(c, '#5a3a28'), door: K(c, '#6e4e3c'), ink: rgb('#ffd890'), letters: 7, units: Math.max(4, c.sz * 4) });
  pitchedRoof(f, -hu * 0.9, bv0, hu * 0.9, bv1, topB, 0.08, K(c, '#9a5a42'), { kind: 'gable', ridgeU: true, overhang: 0.03, trim: K(c, '#d9c9a4') });
  // stalls in two lanes
  const CAN = [rgb('#c8412f'), rgb('#2f8a8a'), rgb('#e08a2f'), rgb('#7a4a9a'), rgb('#4e9a3c'), rgb('#e0b83a')];
  const n = 2 * c.sz + 1;
  const sv0 = -hv * 0.5, sv1 = hv * 0.72, step = (sv1 - sv0) / n;
  for (let k = 0; k < c.sz; k++) {
    for (const side of [-1, 1]) {
      const cu = side * (0.19 + 0.42 * k);
      if (Math.abs(cu) + 0.07 > hu - 0.03) continue;
      for (let i = 0; i < n; i++) {
        const v = sv0 + (i + 0.5) * step;
        const can = sp(c, CAN, i + k * 3, side > 0 ? 1 : 0);
        f.rbox(s, cu - 0.055, v - 0.05, cu + 0.055, v + 0.05, Y0 + 0.088, 0.01, can, { top: shade(can, 1.1) });
        const fu = cu - side * 0.055;
        f.rbox(s, Math.min(fu, fu - side * 0.006), v - 0.05, Math.max(fu, fu - side * 0.006), v + 0.05, Y0 + 0.074, 0.016, shade(can, 0.8));
        const cnt = cu - side * 0.04;
        f.box(s, cnt, Y0, v, 0.026, 0.034, 0.088, K(c, '#7a5a3c'), { top: K(c, '#c9a878') });
        lamp(c, cu, Y0 + 0.078, v, 0.012, 0.01, 0.012, rgb('#ffe2a0'), 2.6);
        detail(f, () => {
          for (const dv of [-0.046, 0.046]) f.box(f.b.m, cu + side * 0.05, Y0, v + dv, 0.005, 0.088, 0.005, STEEL);
          for (let g = 0; g < 3; g++) f.box(s, cnt, Y0 + 0.034, v - 0.03 + g * 0.03, 0.016, 0.012, 0.016, sp(c, CAN, g + i, k + 2, 3503));
        });
      }
    }
  }
  // string lights across the lane
  for (let i = 0; i < 2 + c.sz; i++) {
    const v = sv0 + (i + 0.5) * ((sv1 - sv0) / (2 + c.sz));
    bulbs(c, -0.17, v, 0.17, v, Y0 + 0.14, 5);
  }
  // neon gateway
  for (const side of [-1, 1]) f.box(f.b.m, side * 0.2, Y0, hv * 0.84, 0.014, 0.26, 0.014, K(c, '#8c2f2a'));
  f.rbox(s, -0.22, hv * 0.84 - 0.012, 0.22, hv * 0.84 + 0.012, Y0 + 0.24, 0.05, K(c, '#8c2f2a'));
  frontSign(c, -0.19, 0.19, hv * 0.84 + 0.012, Y0 + 0.245, Y0 + 0.285, K(c, '#684836'), rgb('#ff7a6a'), 6, 0.004, 1.3);
}

/** 9. Arcaded fruit market: limestone loggia of round arches with lanterns, crates of fruit and a clock pediment. */
function buildArcadedFruitMarket(lot: Lot): void {
  const c = mk(lot, 3553);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#bdb39c');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.12;
  const stone = K(c, '#e5d6b4'), tile = K(c, '#bd6a46');
  const H = 0.2;
  f.rbox(s, u0, v0, u1, v1, Y0, H, stone, { top: K(c, '#8a8070') });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.026, K(c, '#b8a98a'));
  const bays = Math.max(3, Math.round((u1 - u0) / 0.22));
  const bw = (u1 - u0) / bays;
  const dark = K(c, '#68584a');
  for (let i = 0; i < bays; i++) {
    const u = u0 + (i + 0.5) * bw;
    archFace(f, s, u, Y0 + 0.03, v1 + 0.004, bw * 0.34, 0.07, dark, 6);
    lamp(c, u, Y0 + 0.14, v1 + 0.012, 0.014, 0.022, 0.012, rgb('#ffd890'), 2.6);
    f.rbox(s, u + bw / 2 - 0.007, v1, u + bw / 2 + 0.007, v1 + 0.01, Y0 + 0.03, H - 0.05, K(c, '#f3e8ce'));
  }
  f.rbox(s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, Y0 + H - 0.026, 0.02, K(c, '#f3e8ce'));
  const rt = pitchedRoof(f, u0, v0, u1, v1, Y0 + H, 0.08, tile, { kind: 'hip', overhang: 0.03, trim: K(c, '#f3e8ce') });
  void rt;
  // clock pediment
  f.rbox(s, -0.13, v1 - 0.06, 0.13, v1 + 0.014, Y0 + H, 0.1, stone);
  pitchedRoof(f, -0.13, v1 - 0.06, 0.13, v1 + 0.014, Y0 + H + 0.1, 0.07, tile, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: stone, trim: K(c, '#f3e8ce') });
  // clock face on the pediment (steady glow band)
  const clockLit = c.on;
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
    f.tri(clockLit ? f.b.e : s, [0, Y0 + H + 0.05, v1 + 0.02], [Math.cos(a0) * 0.032, Y0 + H + 0.05 + Math.sin(a0) * 0.032, v1 + 0.02], [Math.cos(a1) * 0.032, Y0 + H + 0.05 + Math.sin(a1) * 0.032, v1 + 0.02], clockLit ? rgb('#efe6c8') : rgb('#cfc6ad'), clockLit ? 2.7 : 0);
  }
  const FR = [rgb('#c8412f'), rgb('#e08a2f'), rgb('#4e9a3c'), rgb('#e5c43a'), rgb('#8c2f5a')];
  detail(f, () => {
    for (let i = 0; i < bays; i++) {
      const u = u0 + (i + 0.5) * bw;
      for (let r = 0; r < c.sz; r++) {
        const v = v1 + 0.05 + r * 0.06;
        if (v > hv - 0.05) break;
        f.box(s, u, Y0, v, bw * 0.6, 0.026, 0.04, K(c, '#7a5a3c'), { top: sp(c, FR, i, r) });
        crate(c, u - bw * 0.15, Y0 + 0.026, v, sp(c, FR, i + 1, r), 0.03, 0.016);
        crate(c, u + bw * 0.15, Y0 + 0.026, v, sp(c, FR, i + 3, r), 0.03, 0.016);
      }
    }
  });
}

/** 10. Stone alehouse with slate dormer roof, an ale-stake with bush, and a hedged bowling green. */
function buildAlehouseBowls(lot: Lot): void {
  const c = mk(lot, 3557);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#aaa58f');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.84, v1 = -hv * 0.3;
  const stone = K(c, '#b7ad98'), trim = K(c, '#d9d0bb');
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: stone, trim, win: K(c, '#46566a'), gh: 0.15, cornice: false, bay: 0.2, wFrac: 0.5 });
  const rt = pitchedRoof(f, u0, v0, u1, v1, top, 0.13, K(c, '#6d7c8c'), { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: stone, trim, dormers: 2, lit: c.lit, seed: c.seed });
  f.rbox(s, -0.04, (v0 + v1) / 2 - 0.028, 0.04, (v0 + v1) / 2 + 0.028, rt - 0.01, 0.024, trim);
  for (const u of [u0 + 0.06, 0, u1 - 0.06]) chimneyStack(f, u, (v0 + v1) / 2, top + 0.06, 0.1, K(c, '#8a6a58'), 0.04, false);
  frontDoor(c, 0, v1, Y0, 0.06, 0.11, K(c, '#74543d'), trim);
  frontSign(c, -0.11, 0.11, v1 + 0.004, Y0 + 0.16, Y0 + 0.184, K(c, '#3b5a46'), rgb('#ffe29a'), 6, 0.004, 1.15);
  if (!c.boarded) stripedAwning(f, 0, -0.1, 0.1, v1 + 0.032, Y0 + 0.125, 0.055, rgb('#2e6f4e'), rgb('#f1e6d0'), 0.018);
  lamp(c, 0.07, Y0 + 0.11, v1 + 0.012, 0.014, 0.022, 0.014, rgb('#ffd890'), 2.6);
  // ale-stake with a leafy bush
  pole(c, u0 + 0.06, Y0, v1 + 0.06, 0.26, OAK_DARK, 0.006);
  f.ellipsoid(s, u0 + 0.06, Y0 + 0.265, v1 + 0.06, 0.03, 0.03, 0.03, K(c, '#4a8a3c'), 7, 4);
  // bowling green
  const gu0 = -hu * 0.76, gu1 = hu * 0.76, gv0 = v1 + 0.1, gv1 = hv - 0.05;
  patch(c, gu0, gv0, gu1, gv1, '#6fae4a', 0.003);
  patch(c, gu0 + 0.05, gv0 + 0.04, gu1 - 0.05, gv1 - 0.04, '#7cbb54', 0.005);
  rail3(c, gu0 - 0.01, gv0 - 0.01, gu1 + 0.01, gv1 + 0.005, 0.03, K(c, '#3f7c35'), 0.14, Y0 + 0.003);
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) f.cyl(s, -hu * 0.4 + i * 0.07, Y0 + 0.005, (gv0 + gv1) / 2, 0.007, 0.01, rgb('#56585e'), 6);
    f.box(s, gu1 - 0.05, Y0, gv0 - 0.035, 0.05, 0.014, 0.016, OAK_DARK, { top: OAK });
    cafeTable(c, hu * 0.45, Y0, v1 + 0.055, K(c, '#f1ece0'));
    planter(c, -0.07, Y0, v1 + 0.03, 0.034, 0.016);
    planter(c, 0.07, Y0, v1 + 0.03, 0.034, 0.016);
    barrel(c, gu0 + 0.03, Y0, v1 + 0.04);
  });
}

/** 11. Riverside smokehouse: steep A-frame of weathered shingle to the ground, louvred ridge vent, drying racks and a boat. */
function buildRiversideSmokehouse(lot: Lot): void {
  const c = mk(lot, 3559);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#9a9482');
  patch(c, -hu * 0.9, hv * 0.55, hu * 0.9, hv * 0.92, '#8a8068', 0.003);
  const w = Math.min(0.7, hu * 1.1), d = Math.min(0.62, hv * 1.2), vc = -hv * 0.2;
  const h = 0.32;
  f.gable(s, 0, Y0, vc, w, d, h, K(c, '#b48a5a'), false, 0);
  const vfront = vc + d / 2;
  f.face(s, 0, vfront, 0, 1, -0.032, 0.032, Y0, Y0 + 0.1, K(c, '#6e4e3c'), 0, 0.004);
  pane(c, 0, vfront, 0, 1, -0.045, 0.045, Y0 + 0.13, Y0 + 0.19, K(c, '#4d6572'), 0.6, 0.004);
  pane(c, 0, vfront, 0, 1, -0.026, 0.026, Y0 + 0.006, Y0 + 0.094, K(c, '#8a5a30'), 0.85, 0.0065);
  frontSign(c, -0.09, 0.09, vfront + 0.008, Y0 + 0.102, Y0 + 0.124, K(c, '#566470'), rgb('#ffe29a'), 5, 0.004, 1.1);
  if (!c.boarded) stripedAwning(f, 0, -0.08, 0.08, vfront + 0.01, Y0 + 0.082, 0.045, rgb('#3a6e82'), rgb('#f1ead8'), 0.018);
  f.rbox(f.b.s, -0.025, vc - d * 0.25, 0.025, vc + d * 0.25, Y0 + h - 0.002, 0.026, OAK_DARK, { top: shade(OAK_DARK, 1.2) });
  f.box(s, 0, Y0 + h + 0.024, vc - d * 0.2, 0.034, 0.05, 0.034, K(c, '#8a7f70'), { top: K(c, '#4a4640') });
  lamp(c, 0, Y0 + h + 0.074, vc - d * 0.2, 0.022, 0.008, 0.022, rgb('#ff7a3a'), 2.6);
  if (c.on) smokePuffs(f, 0, Y0 + h + 0.095, vc - d * 0.2, 0.02, 4);
  detail(f, () => {
    for (const sd of [-1, 1]) {
      const ru = sd * hu * 0.55;
      for (const dv of [-0.07, 0.07]) f.box(s, ru, Y0, hv * 0.6 + dv, 0.008, 0.11, 0.008, OAK_DARK);
      f.box(s, ru, Y0 + 0.1, hv * 0.6, 0.008, 0.008, 0.16, OAK_DARK);
      for (let i = 0; i < 5; i++) f.box(s, ru, Y0 + 0.055, hv * 0.6 - 0.06 + i * 0.03, 0.006, 0.04, 0.012, rgb('#c9d2d8'));
    }
    f.ellipsoid(s, hu * 0.2, Y0 + 0.02, hv * 0.8, 0.06, 0.02, 0.03, K(c, '#6a4a30'), 7, 3);
    cafeTable(c, 0.14, Y0, vfront + 0.065, K(c, '#f1ece0'));
    planter(c, -0.1, Y0, vfront + 0.04, 0.036, 0.016);
    barrel(c, -hu * 0.25, Y0, vfront + 0.06);
    barrel(c, -hu * 0.25 + 0.036, Y0, vfront + 0.06);
  });
}

/** 12. Timber longhouse mead hall: low plank walls, steep turf roof, carved dragon posts, shield row and a fire pit. */
function buildMeadHallLonghouse(lot: Lot): void {
  const c = mk(lot, 3563);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a39b82');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.52, v1 = hv * 0.26;
  const plank = K(c, '#7a5a3e'), wy = Y0, wh = 0.08;
  f.rbox(s, u0, v0, u1, v1, wy, wh, plank, { top: shade(plank, 0.8) });
  const turf = K(c, '#5e4a34');
  f.prismU(s, u0 - 0.03, u1 + 0.03, v0 - 0.05, v1 + 0.05, wy + wh, 0.21, turf, K(c, '#5a3e2a'));
  f.rbox(s, u0 - 0.024, (v0 + v1) / 2 - 0.008, u1 + 0.024, (v0 + v1) / 2 + 0.008, wy + wh + 0.205, 0.012, K(c, '#e2c06a'));
  for (const side of [-1, 1]) {
    const u = side * (hu * 0.8 + 0.01);
    f.box(s, u, wy + wh + 0.19, (v0 + v1) / 2, 0.012, 0.07, 0.012, K(c, '#74543d'));
    f.box(s, u + side * 0.008, wy + wh + 0.248, (v0 + v1) / 2, 0.028, 0.014, 0.012, K(c, '#74543d'));
  }
  // smoke louvre
  f.rbox(s, -0.03, (v0 + v1) / 2 - 0.02, 0.03, (v0 + v1) / 2 + 0.02, wy + wh + 0.215, 0.028, K(c, '#74543d'));
  if (c.on) smokePuffs(f, 0, wy + wh + 0.25, (v0 + v1) / 2, 0.02, 4);
  // door, lit doorway, shields
  f.face(s, 0, v1, 0, 1, -0.04, 0.04, wy + 0.004, wy + 0.074, K(c, '#6e4e3c'), 0, 0.004);
  pane(c, 0, v1, 0, 1, -0.028, 0.028, wy + 0.01, wy + 0.062, K(c, '#6a4a30'), 0.85, 0.009);
  for (const sd of [-1, 1]) lamp(c, sd * 0.062, wy + 0.04, v1 + 0.014, 0.012, 0.022, 0.012, rgb('#ff9a40'), 2.6);
  // firelit hall seen through two slit windows in the +u gable wall
  for (const q of [-0.045, 0.045]) pane(c, u1, (v0 + v1) / 2, 1, 0, q - 0.018, q + 0.018, wy + 0.026, wy + 0.062, K(c, '#6a4a30'), 0.6, 0.006);
  lamp(c, 0, wy + wh + 0.222, (v0 + v1) / 2 + 0.0225, 0.04, 0.014, 0.006, rgb('#ff9a40'), 2.6);
  const SH = [rgb('#b8382f'), rgb('#e0b83a'), rgb('#2c63c4'), rgb('#efe6d2')];
  const ns = 4 + c.sz * 2;
  for (let i = 0; i < ns; i++) {
    const u = u0 + 0.08 + (i + 0.5) * ((u1 - u0 - 0.16) / ns);
    if (Math.abs(u) < 0.07) continue;
    disc(f, s, u, wy + 0.045, v1 + 0.004, 0.019, sp(c, SH, i), 8);
  }
  // fire pit and woodpile
  f.cyl(s, hu * 0.3, Y0, hv * 0.62, 0.035, 0.014, rgb('#8f877a'), 8, 0.035, rgb('#68584a'));
  lamp(c, hu * 0.3, Y0 + 0.014, hv * 0.62, 0.02, 0.026, 0.02, rgb('#ff9a40'), 2.7);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(s, -hu * 0.45, Y0 + i * 0.012, hv * 0.62, 0.07, 0.012, 0.014, OAK_DARK);
    barrel(c, hu * 0.55, Y0, hv * 0.55);
    f.ellipsoid(s, -hu * 0.2, Y0 + 0.02, hv * 0.8, 0.05, 0.022, 0.026, K(c, '#6a4a30'), 7, 3);
  });
}

// ============================================================================
// AGE II (minEra 2-3): brick, iron and glass, painted fronts, neon signs
// ============================================================================

/** 13. Viennese-style grand coffeehouse: tall arched glazing, glazed winter-garden porch and a copper mansard with a cupola. */
function buildViennaCoffeehouse(lot: Lot): void {
  const c = mk(lot, 3569);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b8b2a4');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.82, v1 = -hv * 0.06;
  const cream = K(c, '#eadfc8'), grey = K(c, '#8c8f94');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: cream, trim: grey, win: K(c, '#45566a'), shop: true, gh: 0.16, winH: 0.06 });
  // tall arched ground-floor windows
  const bays = Math.max(3, Math.round((u1 - u0) / 0.2));
  const bw = (u1 - u0) / bays;
  const gl = dayGlassTint(K(c, '#46606e'), WARM_LIT, c.on, 0.15);
  for (let i = 0; i < bays; i++) {
    const u = u0 + (i + 0.5) * bw;
    archFace(f, f.b.g, u, Y0 + 0.035, v1 + 0.004, bw * 0.33, 0.06, gl, 6, c.on ? 0.55 : 0);
    f.rbox(s, u + bw / 2 - 0.006, v1, u + bw / 2 + 0.006, v1 + 0.01, Y0 + 0.03, 0.12, grey);
  }
  f.rbox(s, u0, v1, u0 + 0.012, v1 + 0.01, Y0 + 0.03, 0.12, grey);
  f.rbox(s, u0 - 0.004, v1, u1 + 0.004, v1 + 0.012, Y0 + 0.15, 0.01, K(c, '#c9a452'));
  const mt = mansard(f, u0, v0, u1, v1, top, 0.1, K(c, '#4f8f86'), c.lit, c.seed);
  f.cyl(s, 0, mt, (v0 + v1) / 2, 0.05, 0.03, K(c, '#4f8f86'), 8, 0.05, K(c, '#5fa096'));
  f.dome(s, 0, mt + 0.03, (v0 + v1) / 2, 0.045, K(c, '#5fa096'), 8, 3, 1);
  f.cyl(f.b.m, 0, mt + 0.075, (v0 + v1) / 2, 0.004, 0.04, K(c, '#c9a452'), 5, 0.002);
  // winter-garden porch: glass walls and a glass pitched roof
  const pu = Math.min(0.22, hu * 0.4), pv = v1 + Math.min(0.12, hv * 0.3), py = Y0 + 0.01, ph = 0.1;
  f.rbox(s, -pu, v1 + 0.002, pu, pv, Y0, 0.01, K(c, '#6a6a6e'));
  pane(c, 0, pv, 0, 1, -pu + 0.008, pu - 0.008, py + 0.012, py + ph, K(c, '#4a6a78'), 0.6, 0.0);
  for (const sd of [-1, 1]) {
    f.face(f.b.g, sd * pu, 0, sd, 0, sd > 0 ? -pv : v1 + 0.004, sd > 0 ? -(v1 + 0.004) : pv, py + 0.012, py + ph, dayGlassTint(K(c, '#4a6a78'), WARM_LIT, c.on, 0.15), c.on ? 0.55 : 0, 0);
  }
  for (const du of [-pu, -pu / 3, pu / 3, pu]) f.rbox(f.b.m, du - 0.004, pv - 0.004, du + 0.004, pv + 0.004, py, ph, K(c, '#3d4650'));
  const ge = c.on ? 0.5 : 0;
  const rg = dayGlassTint(K(c, '#5a7a88'), WARM_LIT, c.on, 0.15);
  f.quad(f.b.g, [-pu, py + ph, pv], [pu, py + ph, pv], [pu, py + ph + 0.04, (pv + v1) / 2], [-pu, py + ph + 0.04, (pv + v1) / 2], rg, ge);
  f.quad(f.b.g, [pu, py + ph, v1 + 0.004], [-pu, py + ph, v1 + 0.004], [-pu, py + ph + 0.04, (pv + v1) / 2], [pu, py + ph + 0.04, (pv + v1) / 2], shade(rg, 0.92), ge);
  f.rbox(f.b.m, -pu, (pv + v1) / 2 - 0.004, pu, (pv + v1) / 2 + 0.004, py + ph + 0.037, 0.008, K(c, '#3d4650'));
  frontSign(c, -0.13, 0.13, v1 + 0.012, Y0 + 0.163, Y0 + 0.185, K(c, '#2e3a46'), rgb('#ffdfa0'), 6, 0.0, 1.1);
  detail(f, () => {
    for (let i = 0; i < 2 * c.sz; i++) {
      const u = -hu * 0.66 + (i + 0.5) * ((hu * 1.32) / (2 * c.sz));
      if (Math.abs(u) < pu + 0.04) continue;
      cafeTable(c, u, Y0 + 0.002, pv + 0.06, K(c, '#f1ece0'), K(c, '#6b4f3d'));
    }
    lampPost(f, hu * 0.7, hv - 0.06, Y0, 0.1, c.on);
  });
}

/** 14. Narrow Irish pub: dark-green gilt-lettered front, red-brick upper floors, flower boxes, gable chimneys and kegs. */
function buildIrishPubShopfront(lot: Lot): void {
  const c = mk(lot, 3571);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a9a69c');
  const u0 = -hu * 0.62, u1 = hu * 0.62, v0 = -hv * 0.84, v1 = hv * 0.08;
  const green = K(c, '#1f5a3e'), gold = rgb('#f0c860'), trim = K(c, '#e8dcc0');
  const top = walls(c, u0, v0, u1, v1, Y0, 3, { wall: K(c, '#8c3a2e'), trim, win: K(c, '#44566a'), shop: true });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#3f5a52'), frame: green, fascia: green, rise: K(c, '#2d684a'), door: K(c, '#684836'), ink: gold, letters: 8, units: Math.max(3, c.sz * 3) });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, green, trim, 0.065);
  // pilasters framing the pub front
  for (const u of [u0 + 0.014, u1 - 0.014]) f.rbox(s, u - 0.012, v1, u + 0.012, v1 + 0.014, Y0 + 0.03, 0.1, green);
  // window boxes under the upper-floor windows
  for (let r = 0; r < 2; r++) {
    const y = Y0 + 0.13 + 0.02 + r * FLOOR_H - 0.012;
    for (let i = 0; i < 2 * c.sz; i++) {
      const u = u0 + (i + 0.5) * ((u1 - u0) / (2 * c.sz));
      f.box(s, u, y, v1 + 0.016, 0.044, 0.014, 0.016, K(c, '#74543d'));
      f.box(s, u, y + 0.014, v1 + 0.016, 0.038, 0.01, 0.012, sp(c, [rgb('#d9453a'), rgb('#e5c43a'), rgb('#c05fa0')], i, r));
    }
  }
  const rt = pitchedRoof(f, u0, v0, u1, v1, top, 0.12, K(c, '#5b6878'), { kind: 'gable', ridgeU: false, overhang: 0.024, gableWall: K(c, '#8c3a2e'), trim });
  f.rbox(s, -0.024, (v0 + v1) / 2 - 0.024, 0.024, (v0 + v1) / 2 + 0.024, rt - 0.01, 0.022, trim);
  for (const u of [u0 + 0.05, u1 - 0.05]) chimneyStack(f, u, (v0 + v1) / 2, top + 0.04, 0.09, K(c, '#7a3a2e'), 0.04, false);
  // round hanging sign, lamp and kegs
  f.box(f.b.m, u1 - 0.06, Y0 + 0.17, v1 + 0.035, 0.006, 0.006, 0.07, STEEL);
  disc(f, s, u1 - 0.06, Y0 + 0.125, v1 + 0.07, 0.03, gold, 10);
  disc(f, s, u1 - 0.06, Y0 + 0.125, v1 + 0.074, 0.024, green, 10);
  lamp(c, u0 + 0.06, Y0 + 0.155, v1 + 0.02, 0.014, 0.02, 0.014, rgb('#ffd890'), 2.6);
  detail(f, () => {
    for (let i = 0; i < 3; i++) barrel(c, u1 + 0.05 + (i % 2) * 0.034, Y0, v1 + 0.07 + i * 0.03, 0.014, 0.03, K(c, '#8a8f96'));
    f.box(s, 0, Y0, v1 + 0.09, 0.03, 0.05, 0.004, K(c, '#4d5852'));
    cafeTable(c, -hu * 0.42, Y0, hv - 0.08, K(c, '#f1ece0'));
    planter(c, u0 + 0.04, Y0, hv - 0.07, 0.04, 0.018);
  });
}

/** 15. Wine bar with a barrel-end front: stacked oak barrel heads in iron hoops, arched cellar door and a vine-hung gable. */
function buildWineBarBarrelFront(lot: Lot): void {
  const c = mk(lot, 3573);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#aaa291');
  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.8, v1 = -hv * 0.04;
  const oak = K(c, '#7a5230'), cream = K(c, '#eadcc0');
  const gh = 0.15;
  f.rbox(s, u0, v0, u1, v1, Y0, gh, oak, { top: K(c, '#6a5a48') });
  const top1 = Y0 + gh;
  const topU = walls(c, u0, v0, u1, v1, top1, 1, { wall: cream, trim: K(c, '#8a5a3a'), win: K(c, '#44566a'), noPlinth: true, cornice: false, gh: 0.125, winH: 0.058 });
  const nb = Math.max(4, Math.round((u1 - u0) / 0.1));
  const bw = (u1 - u0) / nb;
  const mid = Math.floor(nb / 2);
  for (let i = 0; i < nb; i++) {
    if (Math.abs(i - mid) < 1 && nb > 4) continue;
    const u = u0 + (i + 0.5) * bw;
    for (const [k, y] of [[0, Y0 + 0.04], [1, Y0 + 0.108]] as const) {
      const r = Math.min(0.034, bw * 0.46);
      disc(f, s, u, y + (k ? 0 : 0.0), v1 + 0.004, r, K(c, '#4a4f58'), 10);
      disc(f, s, u, y, v1 + 0.0065, r * 0.84, sp(c, [K(c, '#b8844f'), K(c, '#a8733f'), K(c, '#c4925a')], i, k), 10);
    }
  }
  const du = (mid - nb / 2 + 0.5) * bw;
  archFace(f, s, du, Y0 + 0.02, v1 + 0.004, bw * 0.55, 0.06, K(c, '#684836'), 6);
  archFace(f, f.b.g, du, Y0 + 0.032, v1 + 0.0065, bw * 0.38, 0.05, dayGlassTint(K(c, '#6a4a30'), WARM_LIT, c.on, 0.2), 6, c.on ? 0.6 : 0);
  pitchedRoof(f, u0, v0, u1, v1, topU, 0.13, K(c, '#5b6878'), { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: cream, trim: K(c, '#8a5a3a') });
  // vertical blade sign
  f.box(f.b.m, u1 - 0.04, Y0 + 0.2, v1 + 0.02, 0.006, 0.006, 0.04, STEEL);
  if (c.on) f.box(f.b.e, u1 - 0.04, Y0 + 0.15, v1 + 0.04, 0.012, 0.1, 0.05, rgb('#ff5a7a'), { e: 1.3 });
  else f.box(s, u1 - 0.04, Y0 + 0.15, v1 + 0.04, 0.012, 0.1, 0.05, K(c, '#7a3a4a'));
  detail(f, () => {
    for (let i = 0; i < 2 * c.sz; i++) {
      const u = -hu * 0.5 + i * 0.12;
      f.cyl(s, u, Y0, v1 + 0.1, 0.02, 0.05, OAK, 8, 0.02, K(c, '#c4925a'));
      f.cyl(f.b.s, u - 0.032, Y0, v1 + 0.1, 0.01, 0.026, OAK_DARK, 6);
      f.cyl(f.b.s, u + 0.032, Y0, v1 + 0.1, 0.01, 0.026, OAK_DARK, 6);
    }
    for (let i = 0; i < 4; i++) f.box(s, u0 + 0.03 + i * 0.03, Y0 + 0.05 + (i % 2) * 0.12, v1 + 0.016, 0.012, 0.05, 0.008, K(c, '#4f8a3c'));
  });
}

/** 16. Open-sided brewery beer hall: gabled roof on timber posts over rows of long tables and benches, copper tanks at the back. */
function buildLongTableBeerHall(lot: Lot): void {
  const c = mk(lot, 3577);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a29c88');
  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.8, v1 = hv * 0.64;
  patch(c, u0, v0, u1, v1, '#b59a72', 0.003);
  const ph = 0.16;
  const post = K(c, '#5a3e2a');
  const np = Math.max(3, Math.round((v1 - v0) / 0.28));
  for (let i = 0; i < np; i++) {
    const v = v0 + 0.02 + (i / (np - 1)) * (v1 - v0 - 0.04);
    for (const u of [u0 + 0.012, u1 - 0.012]) f.box(s, u, Y0, v, 0.018, ph, 0.018, post);
  }
  for (const u of [u0 + 0.02, u1 - 0.02]) f.rbox(s, u - 0.012, v0 + 0.03, u + 0.012, v1, Y0 + 0.04, 0.03, K(c, '#9a9488'));
  f.rbox(s, u0, v0, u1, v0 + 0.03, Y0, ph, K(c, '#7a5a3e'), { top: K(c, '#6a4a30') });
  pitchedRoof(f, u0 - 0.01, v0, u1 + 0.01, v1, Y0 + ph, 0.11, K(c, '#9a4a32'), { kind: 'gable', ridgeU: false, overhang: 0.035, gableWall: K(c, '#e8dcc0'), trim: post });
  f.rbox(s, u0, v1 - 0.01, u1, v1 + 0.004, Y0 + ph - 0.016, 0.016, post);
  bulbs(c, u0 + 0.02, v1 - 0.03, u1 - 0.02, v1 - 0.03, Y0 + ph - 0.03, 5 + 2 * c.sz);
  bulbs(c, u0 + 0.02, v0 + 0.05, u1 - 0.02, v0 + 0.05, Y0 + ph - 0.03, 5 + 2 * c.sz);
  frontSign(c, -hu * 0.3, hu * 0.3, v1 + 0.004, Y0 + ph + 0.025, Y0 + ph + 0.065, K(c, '#2e3a46'), rgb('#ffdfa0'), 6, 0.004, 1.2);
  // copper brewing tanks and bar counter at the back
  for (let i = 0; i < 3; i++) {
    const u = -hu * 0.4 + i * hu * 0.4;
    f.cyl(f.b.m, u, Y0, v0 + 0.07, 0.035, 0.1, K(c, '#c9774a'), 8, 0.035, K(c, '#d98a5a'));
    f.cyl(f.b.m, u, Y0 + 0.1, v0 + 0.07, 0.035, 0.02, K(c, '#c9774a'), 8, 0.006);
  }
  f.rbox(s, u0 + 0.05, v0 + 0.11, u1 - 0.05, v0 + 0.14, Y0, 0.034, K(c, '#6a4a30'), { top: K(c, '#c9a878') });
  // long tables running toward the street
  const nt = Math.max(3, Math.round((u1 - u0) / 0.22));
  for (let i = 0; i < nt; i++) {
    const u = u0 + (i + 0.5) * ((u1 - u0) / nt);
    f.rbox(s, u - 0.022, v0 + 0.18, u + 0.022, v1 - 0.06, Y0 + 0.003 + 0.02, 0.008, K(c, '#d4aa72'));
    for (const dv of [0.06, 0.4]) f.rbox(s, u - 0.022, v0 + 0.18 + dv * (v1 - v0 - 0.24), u - 0.017, v0 + 0.19 + dv * (v1 - v0 - 0.24), Y0 + 0.003, 0.02, OAK_DARK);
    detail(f, () => {
      for (const sd of [-1, 1]) f.rbox(s, u + sd * 0.03 - 0.008, v0 + 0.2, u + sd * 0.03 + 0.008, v1 - 0.08, Y0 + 0.003, 0.014, K(c, '#8a6440'));
    });
    for (const dv of [-0.1, 0.12]) lamp(c, u, Y0 + ph - 0.075, (v0 + v1) / 2 + dv, 0.024, 0.032, 0.024, rgb('#ffd890'), 2.6);
  }
}

/** 17. Speakeasy behind a barber-and-laundry front: dark brick walk-up, red door lamp, zig-zag fire escape and a roof water tank. */
function buildSpeakeasyHiddenDoor(lot: Lot): void {
  const c = mk(lot, 3581);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#8f8f8c');
  const u0 = -hu * 0.58, u1 = hu * 0.52, v0 = -hv * 0.8, v1 = hv * 0.04;
  const brick = K(c, '#6f8a78'), trim = K(c, '#ece4cf');
  const top = walls(c, u0, v0, u1, v1, Y0, 3, { wall: brick, trim, win: K(c, '#3a4656'), shop: true, top: K(c, '#6a6560') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#566a72'), frame: K(c, '#d8d2c0'), fascia: K(c, '#5a7a80'), rise: K(c, '#8a8a84'), door: K(c, '#54545a'), units: 3, doorI: 0 });
  frontSign(c, u0 + 0.14, u1 - 0.06, v1 + 0.012, Y0 + 0.108, Y0 + 0.13, K(c, '#5a7a80'), rgb('#dfe8e0'), 6, 0.0035, 0.95);
  lamp(c, u0 + 0.03 + 0.03, Y0 + 0.11, v1 + 0.02, 0.014, 0.014, 0.014, rgb('#ff3a2a'), 2.6);
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, K(c, '#c8382f'), K(c, '#f4efe2'), 0.06);
  parapet(f, u0, v0, u1, v1, top, 0.028, 0.02, K(c, '#ece4cf'));
  // stepped brick parapet and a tall chimney give a distinct roofline
  f.rbox(s, u0 + 0.1, v1 - 0.03, u1 - 0.1, v1, top + 0.028, 0.03, K(c, '#ece4cf'));
  f.rbox(s, u0 + 0.2, v1 - 0.03, u1 - 0.2, v1, top + 0.058, 0.026, K(c, '#6f8a78'));
  chimneyStack(f, u1 - 0.08, v0 + 0.1, top, 0.1, K(c, '#8a4a3a'), 0.05, c.on);
  // barber pole
  const bx = u0 + 0.01, by = Y0 + 0.03;
  for (let i = 0; i < 8; i++) f.cyl(s, bx - 0.02, by + i * 0.014, v1 + 0.03, 0.007, 0.014, i % 2 ? rgb('#f2f0ea') : rgb('#c8382f'), 6);
  f.cyl(s, bx - 0.02, by + 0.112, v1 + 0.03, 0.009, 0.01, K(c, '#c9b06a'), 6);
  // fire escape up the right wall
  for (let fl = 0; fl < 3; fl++) {
    const y = Y0 + 0.13 + fl * FLOOR_H - 0.01;
    f.rbox(f.b.m, u1, v1 - 0.16, u1 + 0.04, v1 - 0.02, y, 0.006, K(c, '#4a525c'));
    if (fl < 2) for (let k = 0; k < 5; k++) f.rbox(f.b.m, u1 + 0.004, v1 - 0.15 + k * 0.026, u1 + 0.034, v1 - 0.136 + k * 0.026, y + 0.006 + k * (FLOOR_H / 5), 0.004, K(c, '#4a525c'));
  }
  f.rbox(f.b.m, u1 + 0.036, v1 - 0.16, u1 + 0.04, v1 - 0.02, Y0 + 0.13 + 2 * FLOOR_H - 0.004, 0.026, K(c, '#4a525c'));
  // wooden water tank on stilts
  const tu = -hu * 0.18, tv = (v0 + v1) / 2;
  for (const du of [-0.03, 0.03]) for (const dv of [-0.03, 0.03]) f.box(f.b.m, tu + du, top + 0.028, tv + dv, 0.006, 0.05, 0.006, K(c, '#4a525c'));
  f.cyl(s, tu, top + 0.078, tv, 0.045, 0.07, K(c, '#8a5f3b'), 8, 0.045, K(c, '#6a4a30'));
  f.cyl(s, tu, top + 0.148, tv, 0.047, 0.016, K(c, '#6a5442'), 8, 0.004);
  roofBoxes(c, u0, v0, u1, v1, top);
  detail(f, () => {
    cafeTable(c, 0.06, Y0, hv - 0.08, K(c, '#f1ece0'));
    planter(c, u0 + 0.05, Y0, hv - 0.07, 0.04, 0.018);
    lampPost(f, hu * 0.62, hv - 0.06, Y0, 0.1, c.on);
  });
}

/** 18. Pastel ice-cream parlour: mint-and-pink parapet front, candy awning and a giant rooftop cone sign with scoops. */
function buildIceCreamConeSign(lot: Lot): void {
  const c = mk(lot, 3583);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c0b8aa');
  const u0 = -hu * 0.7, u1 = hu * 0.7, v0 = -hv * 0.8, v1 = hv * 0.0;
  const pink = K(c, '#f4c0cc'), mint = K(c, '#bfe6d2'), cream = K(c, '#fbf1e0');
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: pink, trim: cream, win: K(c, '#4d6572'), shop: true, plinth: mint });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#5a7a82'), frame: mint, fascia: K(c, '#e87a9a'), rise: mint, door: K(c, '#7a4a5a'), ink: rgb('#ffffff'), letters: 8 });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, K(c, '#f07a9a'), cream, 0.08);
  parapet(f, u0, v0, u1, v1, top, 0.036, 0.02, mint);
  // giant cone sign on the roof: waffle cone, three scoops and a lit cherry
  const cu = u1 - 0.14, cv = (v0 + v1) / 2;
  f.cyl(s, cu, top, cv, 0.006, 0.14, K(c, '#d9a460'), 8, 0.034);
  f.cyl(s, cu, top + 0.14, cv, 0.038, 0.01, K(c, '#c4894a'), 8, 0.038);
  f.ellipsoid(s, cu, top + 0.17, cv, 0.04, 0.03, 0.04, K(c, '#f48fb1'), 8, 4);
  f.ellipsoid(s, cu, top + 0.205, cv, 0.032, 0.024, 0.032, K(c, '#8fe0c0'), 8, 4);
  lamp(c, cu, top + 0.227, cv, 0.014, 0.014, 0.014, rgb('#ff3a4a'), 2.6);
  roofBoxes(c, u0, v0, u1 - 0.3, v1, top);
  detail(f, () => {
    for (let i = 0; i < 2 * c.sz; i++) {
      const u = -hu * 0.55 + (i + 0.5) * ((hu * 1.1) / (2 * c.sz));
      const v = v1 + 0.14;
      if (v > hv - 0.05) break;
      cafeTable(c, u, Y0, v, K(c, '#f48fb1'), K(c, '#f4f0e6'));
      parasol(f, u + 0.011, v + 0.007, Y0, sp(c, [rgb('#f07a9a'), rgb('#7fd0b0'), rgb('#f4e08a')], i));
    }
    planter(c, -hu * 0.62, Y0, hv - 0.06, 0.05, 0.02, rgb('#6aa86a'));
  });
}

/** 19. Jazz cellar: navy brick walk-up with a railed cellar light-well, piano-key awning and a neon JAZZ roof sign. */
function buildJazzCellarClub(lot: Lot): void {
  const c = mk(lot, 3587);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#8d8d90');
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.8, v1 = -hv * 0.02;
  const brick = K(c, '#7f93b2'), trim = K(c, '#e4e0d4');
  const top = walls(c, u0, v0, u1, v1, Y0, 3, { wall: brick, trim, win: K(c, '#3a4a60'), gh: 0.15, plinth: K(c, '#4c5772') });
  parapet(f, u0, v0, u1, v1, top, 0.028, 0.02, K(c, '#f2efe6'));
  // cellar light-well with area railing, glass-block grate and a door up a short stoop
  patch(c, u0 + 0.04, v1 + 0.012, -0.06, v1 + 0.075, '#4a505c', 0.003);
  for (let i = 0; i < 6; i++) f.flat(f.b.s, u0 + 0.05 + i * ((-0.06 - u0 - 0.1) / 5), v1 + 0.012, u0 + 0.054 + i * ((-0.06 - u0 - 0.1) / 5), v1 + 0.075, Y0 + 0.005, K(c, '#6b7280'));
  rail3(c, u0 + 0.03, v1 + 0.01, -0.05, v1 + 0.08, 0.03, K(c, '#4d5666'), 0.0001, Y0 + 0.002);
  f.face(s, 0, v1, 0, 1, u0 + 0.06, -0.08, Y0 + 0.008, Y0 + 0.022, K(c, '#4a505c'), 0, 0.0075);
  for (let k = 0; k < 3; k++) f.rbox(s, 0.0, v1 + 0.02 + k * 0.02, 0.1, v1 + 0.04 + k * 0.02, Y0, 0.036 - k * 0.012, K(c, '#a8a49a'));
  f.face(s, 0, v1, 0, 1, 0.02, 0.08, Y0 + 0.05, Y0 + 0.13, K(c, '#4a505c'), 0, 0.0065);
  if (!c.boarded) stripedAwning(f, 0, -0.01, 0.12, v1 + 0.01, Y0 + 0.13, 0.075, rgb('#4a505c'), rgb('#f2f0ea'), 0.022);
  // bold neon band across the front, vertical blade sign and rooftop JAZZ board
  neon(c, 0, v1, 0, 1, u0 + 0.05, u1 - 0.05, Y0 + 0.107, Y0 + 0.14, rgb('#ff4aa8'), 1.3, 0.009);
  f.box(f.b.m, u1 - 0.05, Y0 + 0.3, v1 + 0.02, 0.006, 0.006, 0.05, STEEL);
  lamp(c, u1 - 0.05, Y0 + 0.14, v1 + 0.05, 0.012, 0.2, 0.05, rgb('#ff4aa8'), 1.3);
  f.rbox(s, -0.24, v1 - 0.034, 0.24, v1 - 0.01, top + 0.0, 0.11, K(c, '#464d68'), { top: K(c, '#7e88a4') });
  letters(c, -0.2, 0.2, v1 - 0.01, top + 0.03, top + 0.085, rgb('#6ae0ff'), 4, 0.004, 1.3);
  roofBoxes(c, u0, v0, u1, v1 - 0.05, top);
  detail(f, () => {
    f.cyl(f.b.m, u1 - 0.1, Y0, v1 + 0.07, 0.003, 0.05, STEEL, 4);
    f.cyl(s, u1 - 0.1, Y0 + 0.05, v1 + 0.07, 0.02, 0.006, K(c, '#c8382f'), 8);
    cafeTable(c, u1 - 0.1, Y0, hv - 0.08, K(c, '#f2f0ea'));
    planter(c, u0 + 0.05, Y0, hv - 0.06, 0.04, 0.018);
    lampPost(f, hu * 0.64, hv - 0.06, Y0, 0.1, c.on);
  });
}

/** 20. Corner bodega: orange-brick walk-up with a green canopy, fruit buckets, window air-conditioners and a painted side-wall ad. */
function buildCornerBodegaWalkup(lot: Lot): void {
  const c = mk(lot, 3589);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#9c9c98');
  const u0 = -hu * 0.7, u1 = hu * 0.7, v0 = -hv * 0.82, v1 = hv * 0.0;
  const top = walls(c, u0, v0, u1, v1, Y0, 3, { wall: K(c, '#d9814f'), trim: K(c, '#f1e6cc'), win: K(c, '#3f4f60'), shop: true, blind: [1], top: K(c, '#6c6a66') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#566e78'), frame: K(c, '#1f6f45'), fascia: K(c, '#1f6f45'), rise: K(c, '#4b4e54'), door: K(c, '#54545a'), ink: rgb('#ffe27a'), letters: 7, units: Math.max(3, c.sz * 3), doorI: 0 });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, K(c, '#1f6f45'), K(c, '#f4efe2'), 0.07);
  // corner blade sign
  f.box(f.b.m, u1 + 0.012, Y0 + 0.17, v1 + 0.02, 0.024, 0.006, 0.006, STEEL);
  lamp(c, u1 + 0.03, Y0 + 0.12, v1 + 0.02, 0.012, 0.1, 0.05, rgb('#ffcf3a'), 2.6);
  neon(c, 0, v1, 0, 1, u1 - 0.17, u1 - 0.07, Y0 + 0.07, Y0 + 0.095, rgb('#ff4a3a'), 1.3, 0.0065);
  parapet(f, u0, v0, u1, v1, top, 0.03, 0.02, K(c, '#f1e6cc'));
  // painted ad on the blind right wall
  const AD = [rgb('#f2d24a'), rgb('#c8382f'), rgb('#f4f0e6')];
  for (let i = 0; i < 3; i++) f.face(s, u1, 0, 1, 0, -(v1 - 0.06), -(v0 + 0.06), Y0 + 0.2 + i * 0.07, Y0 + 0.2 + i * 0.07 + 0.06, sp(c, AD, i), 0, 0.006);
  roofBoxes(c, u0, v0, u1, v1, top);
  // window air-conditioners and a fire escape
  for (let r = 0; r < 2; r++) {
    const y = Y0 + 0.13 + 0.02 + r * FLOOR_H - 0.004;
    f.box(s, u0 + (u1 - u0) * (0.2 + 0.4 * r), y, v1 + 0.012, 0.034, 0.024, 0.02, K(c, '#c9ccd0'));
  }
  detail(f, () => {
    const FR = [rgb('#c8412f'), rgb('#e0912f'), rgb('#4e9a3c'), rgb('#e5c43a')];
    for (let i = 0; i < 3 * c.sz; i++) {
      const u = u0 + 0.08 + i * 0.05;
      if (u > u1 - 0.08) break;
      f.cyl(s, u, Y0, v1 + 0.04, 0.016, 0.02, K(c, '#4a5a68'), 6);
      f.ellipsoid(s, u, Y0 + 0.028, v1 + 0.04, 0.014, 0.012, 0.014, sp(c, FR, i), 6, 3);
    }
    f.box(s, u1 - 0.04, Y0, v1 + 0.06, 0.07, 0.04, 0.03, K(c, '#6a4a30'), { top: K(c, '#d9c9a4') });
    f.box(f.b.m, u1 - 0.04, Y0, hv - 0.06, 0.06, 0.02, 0.012, STEEL);
  });
}

/** 21. Whisky distillery tavern: whitewashed stone, slate roofs, a pagoda-roofed malt kiln and two copper pot stills in the yard. */
function buildWhiskyDistilleryTavern(lot: Lot): void {
  const c = mk(lot, 3593);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a7a392');
  const white = K(c, '#f1ede2'), slate = K(c, '#5a6270'), trim = K(c, '#dcd6c6');
  const u0 = -hu * 0.84, u1 = hu * 0.0, v0 = -hv * 0.8, v1 = hv * 0.0;
  const top = walls(c, u0, v0, u1, v1, Y0, 2, { wall: white, trim, win: K(c, '#44566a'), cornice: true, bay: 0.2 });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.13, slate, { kind: 'gable', ridgeU: true, overhang: 0.026, gableWall: white, trim });
  frontDoor(c, u0 + 0.14, v1, Y0, 0.05, 0.1, K(c, '#684836'), trim);
  frontSign(c, u0 + 0.3, u0 + 0.62, v1 + 0.004, Y0 + 0.1, Y0 + 0.13, K(c, '#485362'), rgb('#f0c860'), 5, 0.004, 1.0);
  if (!c.boarded) stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.01, Y0 + 0.092, 0.055, rgb('#2c5f4e'), rgb('#f1ede2'), 0.018);
  // malt kiln tower with pagoda roof and vent
  const ku0 = hu * 0.1, ku1 = Math.min(hu * 0.62, ku0 + 0.34), kv0 = -hv * 0.7, kv1 = -hv * 0.18;
  const kt = walls(c, ku0, kv0, ku1, kv1, Y0, 3, { wall: white, trim, win: K(c, '#44566a'), cornice: false, wFrac: 0.4, bay: 0.2 });
  const kr = pitchedRoof(f, ku0, kv0, ku1, kv1, kt, 0.16, slate, { kind: 'hip', overhang: 0.03, trim });
  const km = (ku0 + ku1) / 2, kvm = (kv0 + kv1) / 2;
  f.rbox(s, km - 0.025, kvm - 0.025, km + 0.025, kvm + 0.025, kr - 0.012, 0.035, K(c, '#74543d'));
  f.hip(s, km, kr + 0.023, kvm, 0.06, 0.06, 0.04, slate);
  // pot stills in the yard
  for (let i = 0; i < Math.min(2, c.sz + 1); i++) {
    const u = ku0 + 0.08 + i * 0.14, v = hv * 0.4;
    if (u + 0.05 > hu - 0.03) continue;
    f.box(s, u, Y0, v, 0.1, 0.02, 0.08, K(c, '#8f877a'));
    f.ellipsoid(f.b.m, u, Y0 + 0.07, v, 0.04, 0.05, 0.04, K(c, '#c9774a'), 8, 5);
    f.cyl(f.b.m, u, Y0 + 0.11, v, 0.015, 0.06, K(c, '#c9774a'), 8, 0.008);
    f.box(f.b.m, u + 0.03, Y0 + 0.165, v, 0.05, 0.008, 0.008, K(c, '#b8683f'));
  }
  detail(f, () => {
    for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) barrel(c, -hu * 0.55 + i * 0.034 + r * 0.017, Y0 + r * 0.03, hv * 0.6, 0.015, 0.03, i % 2 ? OAK : OAK_DARK);
    cafeTable(c, u0 + 0.14, Y0, hv - 0.1, K(c, '#f1ede2'));
    planter(c, u0 + 0.05, Y0, hv - 0.08, 0.04, 0.018);
    lampPost(f, hu * 0.8, hv - 0.06, Y0, 0.1, c.on);
  });
}

/** 22. Sake brewery taproom: black-and-white lattice storehouse walls, a heavy tile roof, noren door curtain and a cedar ball. */
function buildSakeKuraTaproom(lot: Lot): void {
  const c = mk(lot, 3599);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b0a994');
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.78, v1 = hv * 0.0;
  const gh = 0.14;
  f.rbox(s, u0, v0, u1, v1, Y0, gh, K(c, '#eee8da'), { top: K(c, '#8a8478') });
  const wy = Y0 + gh;
  f.rbox(s, u0, v0, u1, v1, wy, 0.11, K(c, '#f1ede2'), { top: K(c, '#8a8070') });
  // white plaster lattice on the dark lower wall (front face)
  const nv = Math.max(6, Math.round((u1 - u0) / 0.07));
  for (let i = 0; i <= nv; i++) {
    const u = u0 + 0.01 + (i / nv) * (u1 - u0 - 0.02);
    f.face(s, 0, v1, 0, 1, u - 0.003, u + 0.003, Y0 + 0.03, wy - 0.01, K(c, '#4e5864'), 0, 0.004);
  }
  for (const y of [Y0 + 0.06, Y0 + 0.095]) f.face(s, 0, v1, 0, 1, u0 + 0.01, u1 - 0.01, y, y + 0.006, K(c, '#4e5864'), 0, 0.006);
  for (const d of [0, 1, 2, 3]) {
    const width = d % 2 === 0 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, [wy + 0.025], c.seed + d, { bays: Math.max(2, Math.round(width / 0.2)), wFrac: 0.5, winH: 0.06, col: K(c, '#46566a'), lit: c.lit, sill: K(c, '#8a6a4a'), lintel: null, mullion: null });
  }
  // low eave roof over the ground floor and the main tile roof
  if (!c.boarded) awning(f, 0, u0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + gh - 0.04, 0.075, K(c, '#454c52'), 0.04);
  pitchedRoof(f, u0, v0, u1, v1, wy + 0.11, 0.17, K(c, '#454c52'), { kind: 'hip', overhang: 0.04, trim: K(c, '#f1ede2'), ridgeCap: true });
  // noren curtain over the door, cedar ball, barrels and a stone lantern
  f.face(s, 0, v1, 0, 1, -0.04, 0.04, Y0 + 0.085, Y0 + 0.125, K(c, '#2a4a8a'), 0, 0.008);
  f.face(s, 0, v1, 0, 1, -0.012, 0.012, Y0 + 0.095, Y0 + 0.115, K(c, '#f4f0e6'), 0, 0.0105);
  f.face(s, 0, v1, 0, 1, -0.03, 0.03, Y0 + 0.03, Y0 + 0.082, K(c, '#6a4a30'), 0, 0.008);
  lamp(c, u0 + 0.06, Y0 + 0.12, v1 + 0.02, 0.016, 0.026, 0.016, rgb('#ffcf80'), 2.6);
  f.cyl(s, u1 - 0.06, Y0 + gh - 0.01, v1 + 0.03, 0.002, 0.034, K(c, '#74543d'), 4);
  f.ellipsoid(s, u1 - 0.06, Y0 + gh - 0.05, v1 + 0.03, 0.028, 0.028, 0.028, K(c, '#4f7a3a'), 8, 4);
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) {
      barrel(c, u0 + 0.06 + i * 0.036, Y0, v1 + 0.1, 0.017, 0.034, K(c, '#c9a05a'));
      f.cyl(s, u0 + 0.06 + i * 0.036, Y0 + 0.015, v1 + 0.1, 0.0185, 0.004, K(c, '#2a4a8a'), 8, 0.0185);
    }
    f.box(s, u1 - 0.1, Y0, hv - 0.07, 0.024, 0.03, 0.024, K(c, '#8f8f88'));
    f.box(s, u1 - 0.1, Y0 + 0.03, hv - 0.07, 0.03, 0.014, 0.03, K(c, '#7a7a74'));
    f.box(s, u1 - 0.1, Y0 + 0.044, hv - 0.07, 0.04, 0.01, 0.04, K(c, '#8f8f88'));
  });
}

/** 23. Octagonal crêpe kiosk: lit serving windows, a red-and-cream striped conical roof, checker plaza, tables and trees. */
function buildCrepeKioskPlaza(lot: Lot): void {
  const c = mk(lot, 3601);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#bfb8a8');
  const nx = 2 * c.sz + 2;
  const cw = (2 * hu - 0.12) / nx, ch = (2 * hv - 0.12) / nx;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nx; j++) {
    if ((i + j) % 2) continue;
    patch(c, -hu + 0.06 + i * cw, -hv + 0.06 + j * ch, -hu + 0.06 + (i + 1) * cw, -hv + 0.06 + (j + 1) * ch, '#d8d0bc', 0.0025);
  }
  const r = Math.min(0.24, Math.min(hu, hv) * 0.46), ku = 0, kv = -hv * 0.12, bh = 0.12;
  f.cyl(s, ku, Y0, kv, r, bh, K(c, '#f1e6cc'), 8, r, K(c, '#8a7a60'));
  f.cyl(s, ku, Y0, kv, r * 1.06, 0.022, K(c, '#6a4a30'), 8, r * 1.06);
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
    const ax = Math.cos(a0) * r, az = Math.sin(a0) * r, bx = Math.cos(a1) * r, bz = Math.sin(a1) * r;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, ml = Math.hypot(mx, mz);
    const nxu = mx / ml * 0.005, nzu = mz / ml * 0.005;
    const A: [number, number] = [mx + (ax - mx) * 0.7 + nxu, mz + (az - mz) * 0.7 + nzu];
    const B: [number, number] = [mx + (bx - mx) * 0.7 + nxu, mz + (bz - mz) * 0.7 + nzu];
    const gl = dayGlassTint(K(c, '#5a7a88'), WARM_LIT, c.on, 0.15);
    f.quad(f.b.g, [ku + B[0], Y0 + 0.03, kv + B[1]], [ku + A[0], Y0 + 0.03, kv + A[1]], [ku + A[0], Y0 + 0.108, kv + A[1]], [ku + B[0], Y0 + 0.108, kv + B[1]], gl, c.on ? 0.8 : 0);
  }
  coneWedges(f, ku, Y0 + bh, kv, r + 0.04, 0.14, K(c, '#c8412f'), K(c, '#f4ecd8'), 8);
  f.cyl(f.b.m, ku, Y0 + bh + 0.135, kv, 0.004, 0.04, K(c, '#c9a452'), 5, 0.002);
  lamp(c, ku, Y0 + bh + 0.178, kv, 0.012, 0.012, 0.012, rgb('#ffdfa0'), 2.6);
  // covered serving counter with a striped awning on the street side
  f.box(s, 0, Y0 + 0.056, kv + r + 0.012, 0.16, 0.014, 0.05, K(c, '#8a6440'), { top: K(c, '#d4aa7a') });
  if (!c.boarded) stripedAwning(f, 0, -0.08, 0.08, kv + r + 0.045, Y0 + 0.092, 0.04, rgb('#c8412f'), rgb('#f4ecd8'), 0.02);
  lamp(c, 0, Y0 + 0.07, kv + r + 0.028, 0.1, 0.008, 0.006, rgb('#ffd890'), 2.6);
  // lantern strings between corner poles
  const lpu = hu * 0.66, lpv = hv * 0.72;
  for (const pu2 of [-lpu, lpu]) for (const pv2 of [-lpv, lpv]) pole(c, pu2, Y0, pv2, 0.2, STEEL, 0.005);
  bulbs(c, -lpu, lpv, lpu, lpv, Y0 + 0.2, 4 + 2 * c.sz);
  bulbs(c, -lpu, -lpv, lpu, -lpv, Y0 + 0.2, 4 + 2 * c.sz);
  bulbs(c, -lpu, -lpv, -lpu, lpv, Y0 + 0.2, 4 + 2 * c.sz);
  bulbs(c, lpu, -lpv, lpu, lpv, Y0 + 0.2, 4 + 2 * c.sz);
  const n = 3 + c.sz * 2;
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.4;
      const tu = Math.cos(a) * (r + 0.11 + 0.1 * (c.sz - 1)), tv = kv + Math.sin(a) * (r + 0.11 + 0.1 * (c.sz - 1));
      if (Math.abs(tu) > hu - 0.08 || Math.abs(tv) > hv - 0.08) continue;
      cafeTable(c, tu, Y0 + 0.0025, tv, K(c, '#f4efe2'));
      parasol(f, tu + 0.011, tv + 0.007, Y0 + 0.0025, sp(c, [rgb('#c8412f'), rgb('#2c63c4'), rgb('#f0c24a')], i));
    }
  });
  bushTree(c, -hu * 0.78, Y0, -hv * 0.74, 0.07, K(c, '#5e9a48'), 0.05);
  bushTree(c, hu * 0.78, Y0, -hv * 0.74, 0.07, K(c, '#6aa84e'), 0.05);
}

/** 24. Victorian iron-and-glass market hall: brick aisles, a tall brick nave under a glazed barrel vault with iron ribs and an arched end window. */
function buildIronGlassMarketHall(lot: Lot): void {
  const c = mk(lot, 3607);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#aea894');
  const brick = K(c, '#a24a36'), trim = K(c, '#e4d8bc');
  const v0 = -hv * 0.84, v1 = hv * 0.34;
  const nw = Math.min(0.3, hu * 0.42);
  // aisles with market windows and doors
  const aw0 = -hu * 0.86, aw1 = hu * 0.86;
  for (const sd of [-1, 1]) {
    const a = sd < 0 ? aw0 : nw, b = sd < 0 ? -nw : aw1;
    const t = walls(c, a, v0, b, v1, Y0, 1, { wall: brick, trim, win: K(c, '#46566a'), gh: 0.14, cornice: true, bay: 0.2, wFrac: 0.5, blind: [sd < 0 ? 1 : 3] });
    parapet(f, a - 0.011, v0 - 0.011, b + 0.011, v1 + 0.011, t, 0.02, 0.02, trim);
    f.rbox(s, (a + b) / 2 - 0.03, v1, (a + b) / 2 + 0.03, v1 + 0.012, Y0 + 0.03, 0.09, K(c, '#684836'));
  }
  // nave
  const Hn = 0.3;
  f.rbox(s, -nw, v0, nw, v1, Y0, Hn, brick, { top: K(c, '#6a6560') });
  f.rbox(s, -nw - 0.008, v0 - 0.008, nw + 0.008, v1 + 0.008, Y0, 0.032, K(c, '#6a4a3a'));
  f.rbox(s, -nw - 0.01, v0 - 0.01, nw + 0.01, v1 + 0.01, Y0 + Hn - 0.024, 0.02, trim);
  archFace(f, f.b.g, 0, Y0 + 0.07, v1 + 0.004, nw * 0.7, 0.07, dayGlassTint(K(c, '#4a6a78'), WARM_LIT, c.on, 0.15), 8, c.on ? 0.3 : 0);
  f.rbox(s, -nw * 0.7, v1, nw * 0.7, v1 + 0.01, Y0 + 0.03, 0.04, K(c, '#684836'));
  const gl = dayGlassTint(K(c, '#6a8a98'), WARM_LIT, c.on, 0.15);
  f.barrelV(f.b.g, -nw, nw, v0, v1, Y0 + Hn, 0.1, gl, 8, c.on ? 0.26 : 0, K(c, '#6a6560'));
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const v = v0 + 0.03 + (i / 4) * (v1 - v0 - 0.06);
      barrelRibV(f, f.b.m, -nw, nw, v - 0.006, v + 0.006, Y0 + Hn, 0.1, K(c, '#3d4650'), 8);
    }
    const FR = [rgb('#c8412f'), rgb('#e0912f'), rgb('#4e9a3c'), rgb('#e5c43a')];
    for (let i = 0; i < 4 + 2 * c.sz; i++) {
      const u = -hu * 0.8 + (i + 0.5) * ((hu * 1.6) / (4 + 2 * c.sz));
      if (v1 + 0.08 > hv - 0.04) break;
      crate(c, u, Y0, v1 + 0.08, sp(c, FR, i), 0.034, 0.02);
      crate(c, u, Y0 + 0.02, v1 + 0.08, sp(c, FR, i + 2), 0.026, 0.016);
    }
  });
}

// ============================================================================
// AGE III (minEra 4-5): glass box, container, corten, food-tech
// ============================================================================

/** 25. Glass-box kopitiam: a glazed cube under a broad flat cantilevered roof with a framed green roof, timber slats and marble tables. */
function buildGlassBoxKopitiam(lot: Lot): void {
  const c = mk(lot, 3611);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b9b8b2');
  const u0 = -hu * 0.62, u1 = hu * 0.62, v0 = -hv * 0.6, v1 = hv * 0.14, h = 0.17;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.012, K(c, '#8a8a88'), { top: K(c, '#c9c6bd') });
  const nf = Math.max(4, Math.round((u1 - u0) / 0.2));
  glassWall(c, 0, v1, u0, u1, Y0 + 0.012, Y0 + h, K(c, '#4a6e7c'), nf, 0.8);
  glassWall(c, 2, v0, u0, u1, Y0 + 0.012, Y0 + h, K(c, '#4a6e7c'), nf, 0.8);
  glassWall(c, 1, u1, v0, v1, Y0 + 0.012, Y0 + h, K(c, '#4a6e7c'), 4, 0.8);
  glassWall(c, 3, u0, v0, v1, Y0 + 0.012, Y0 + h, K(c, '#4a6e7c'), 4, 0.8);
  // broad roof slab, timber soffit slats and a framed green roof
  const ry = Y0 + h;
  f.rbox(s, u0 - 0.1, v0 - 0.06, u1 + 0.1, v1 + 0.15, ry, 0.022, K(c, '#e8e6e0'), { top: K(c, '#d8d6d0') });
  parapet(f, u0 - 0.1, v0 - 0.06, u1 + 0.1, v1 + 0.15, ry + 0.022, 0.026, 0.02, K(c, '#f6f4ee'));
  f.flat(s, u0 - 0.08, v0 - 0.04, u1 + 0.08, v1 + 0.13, ry + 0.0245, K(c, '#d8d2c0'));
  f.flat(s, u0 + 0.04, v0 + 0.02, u1 - 0.04, v1 + 0.04, ry + 0.0275, K(c, '#4f8a4a'));
  for (let i = 0; i < nf - 1; i++) lamp(c, u0 + (i + 1) * ((u1 - u0) / nf), Y0 + h - 0.045, (v0 + v1) / 2, 0.026, 0.02, 0.026, rgb('#ffd890'), 2.6);
  for (const du of [u0 - 0.06, u1 + 0.06]) for (const dv of [v1 + 0.11]) f.box(f.b.m, du, Y0, dv, 0.012, h, 0.012, K(c, '#4a525c'));
  if (!c.boarded) stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.02, Y0 + h - 0.034, 0.07, rgb('#1f6f6f'), rgb('#f4f0e4'), 0.018);
  roofBoxes(c, u0, v0, u1, v1, ry + 0.024);
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.box(s, u0 + (i + 0.5) * ((u1 - u0) / 9), ry - 0.016, v1 + 0.12, 0.008, 0.016, 0.06, K(c, '#b58a5c'));
    for (let i = 0; i < 6; i++) f.box(s, u1 + 0.07, Y0 + 0.012, v0 + 0.04 + i * ((v1 - v0 - 0.08) / 5), 0.006, 0.15, 0.012, K(c, '#b58a5c'));
    f.box(s, 0, ry + 0.0235, (v0 + v1) / 2, 0.08, 0.03, 0.05, K(c, '#b8b8b2'));
    for (let i = 0; i < 2 * c.sz; i++) {
      const u = u0 + 0.08 + i * ((u1 - u0 - 0.16) / Math.max(1, 2 * c.sz - 1));
      cafeTable(c, u, Y0, v1 + 0.075, K(c, '#f1ede6'), K(c, '#6b4f3d'));
    }
    planter(c, u0 - 0.04, Y0, v1 + 0.06, 0.04, 0.018);
    lampPost(f, hu * 0.72, hv - 0.06, Y0, 0.1, c.on);
  });
  frontSign(c, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, v1 + 0.15, ry + 0.003, ry + 0.021, K(c, '#1f6f6f'), rgb('#ffffff'), 8, 0.005, 1.3);
}

/** 26. Bubble-tea tower: slim pastel three-storey shop with round windows and a giant lidded cup and straw on the roof. */
function buildBubbleTeaTower(lot: Lot): void {
  const c = mk(lot, 3613);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#bdbab4');
  const u0 = -hu * 0.42, u1 = hu * 0.42, v0 = -hv * 0.7, v1 = hv * 0.0;
  const top = walls(c, u0, v0, u1, v1, Y0, 3, { wall: K(c, '#f6cfd8'), trim: K(c, '#bfe6dc'), win: K(c, '#5a7a8a'), shop: true, blind: [0], top: K(c, '#e8e4dc') });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.13, { glass: K(c, '#5a8a92'), frame: K(c, '#7ccbb4'), fascia: K(c, '#e87aa0'), rise: K(c, '#7ccbb4'), door: K(c, '#7a4a5a'), ink: rgb('#ffffff'), letters: 5, units: 3 });
  shopAwning(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.13, K(c, '#7ccbb4'), K(c, '#f8f4ea'), 0.07);
  // round feature windows on the front of each upper floor
  for (let r = 0; r < 2; r++) {
    const y = Y0 + 0.13 + 0.05 + r * FLOOR_H + 0.02;
    disc(f, s, 0, y, v1 + 0.004, 0.036, K(c, '#7ccbb4'), 12);
    disc(f, f.b.g, 0, y, v1 + 0.0065, 0.028, dayGlassTint(K(c, '#5a8a92'), WARM_LIT, c.on, 0.15), 12, c.on ? 0.6 : 0);
  }
  parapet(f, u0, v0, u1, v1, top, 0.026, 0.02, K(c, '#bfe6dc'));
  // giant cup: striped body, lid dome, straw, dark pearls through a glass belt
  const cv = (v0 + v1) / 2;
  f.cyl(s, 0, top, cv, 0.04, 0.15, K(c, '#fbe3e6'), 12, 0.06);
  f.cyl(s, 0, top + 0.05, cv, 0.048, 0.03, K(c, '#e87aa0'), 12, 0.054);
  f.cyl(s, 0, top + 0.15, cv, 0.066, 0.012, K(c, '#f4f0e8'), 12, 0.066);
  f.dome(s, 0, top + 0.162, cv, 0.06, K(c, '#f4eadc'), 10, 3, 0.45);
  f.cyl(f.b.m, 0.012, top + 0.15, cv, 0.006, 0.12, K(c, '#f0c24a'), 6);
  for (let i = 0; i < 5; i++) f.ellipsoid(s, -0.018 + (i % 3) * 0.018, top + 0.012 + (i > 2 ? 0.014 : 0), cv + 0.045 + (i % 2) * 0.004, 0.007, 0.007, 0.007, K(c, '#6b4f3d'), 5, 3);
  roofBoxes(c, u0, v0, u1, v1, top);
  // vertical neon and queue stanchions
  lamp(c, u1 + 0.014, Y0 + 0.2, v1 - 0.02, 0.012, 0.16, 0.05, rgb('#3ae0d0'), 1.3);
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      pole(c, -0.1 + i * 0.1, Y0, v1 + 0.12, 0.03, STEEL, 0.004);
      if (i) f.box(s, -0.15 + i * 0.1, Y0 + 0.024, v1 + 0.12, 0.1, 0.004, 0.004, K(c, '#c8382f'));
    }
    cafeTable(c, u0 - 0.07, Y0, hv - 0.08, K(c, '#f8f4ea'));
    planter(c, u1 + 0.06, Y0, hv - 0.07, 0.04, 0.018);
  });
}

/** 27. Food-truck court: rows of colourful serving trucks with awnings, picnic tables, a container bar and string lights on poles. */
function buildFoodTruckCourt(lot: Lot): void {
  const c = mk(lot, 3617);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#6e7076');
  patch(c, -hu * 0.9, -hv * 0.9, hu * 0.9, hv * 0.9, '#8a8478', 0.003);
  const TR = [rgb('#c8412f'), rgb('#2f8a8a'), rgb('#e0a82f'), rgb('#7a4a9a'), rgb('#4e9a3c'), rgb('#e87a9a')];
  const per = c.sz + 2, rows = c.sz;
  for (let r = 0; r < rows; r++) {
    const v = -hv * 0.7 + r * 0.55;
    for (let i = 0; i < per; i++) {
      const u = -hu * 0.74 + (i + 0.5) * ((hu * 1.4) / per);
      const col = sp(c, TR, i, r);
      f.rbox(s, u - 0.09, v - 0.04, u + 0.04, v + 0.04, Y0 + 0.012, 0.085, col, { top: shade(col, 1.15) });
      f.rbox(s, u + 0.04, v - 0.04, u + 0.085, v + 0.04, Y0 + 0.012, 0.055, shade(col, 0.9), { top: shade(col, 1.05) });
      pane(c, 0, v + 0.04, 0, 1, u - 0.076, u - 0.022, Y0 + 0.042, Y0 + 0.08, K(c, '#3a4a58'), 0.8, 0.004);
      neon(c, 0, v + 0.04, 0, 1, u - 0.012, u + 0.034, Y0 + 0.04, Y0 + 0.088, rgb('#ffcf7a'), 1.3, 0.006);
      if (!c.boarded) awning(f, 0, u - 0.082, u - 0.016, v + 0.04, Y0 + 0.078, 0.034, shade(col, 0.8), 0.014);
      detail(f, () => {
        f.box(s, u - 0.055, Y0, v, 0.02, 0.02, 0.07, rgb('#54545a'));
        f.box(s, u + 0.06, Y0, v, 0.02, 0.02, 0.07, rgb('#54545a'));
      });
    }
  }
  // open pavilion with a lit serving counter and pendant lamps
  const pw = Math.min(0.2, hu * 0.4), pv0 = hv * 0.2, pv1 = hv * 0.2 + 0.28, py = Y0 + 0.14;
  for (const pu2 of [-pw, pw]) for (const pv2 of [pv0, pv1]) f.box(s, pu2, Y0, pv2, 0.012, 0.14, 0.012, K(c, '#6a4a30'));
  f.rbox(s, -pw - 0.03, pv0 - 0.03, pw + 0.03, pv1 + 0.03, py, 0.016, K(c, '#c8412f'), { top: K(c, '#e8e0cc') });
  frontSign(c, -pw, pw, pv1 + 0.03, py + 0.002, py + 0.014, K(c, '#2e3a46'), rgb('#ffdfa0'), 5, 0.004, 1.2);
  f.box(s, 0, Y0 + 0.003, pv0 + 0.05, pw * 2 - 0.04, 0.04, 0.04, K(c, '#8a6440'), { top: K(c, '#d4aa7a') });
  lamp(c, 0, Y0 + 0.124, pv0 + 0.04, pw * 2 - 0.08, 0.008, 0.008, rgb('#ffd890'), 2.6);
  for (let i = 0; i < 3; i++) lamp(c, -pw * 0.6 + i * pw * 0.6, Y0 + 0.098, (pv0 + pv1) / 2 + 0.03, 0.018, 0.024, 0.018, rgb('#ffd890'), 2.6);
  // string-light poles and bulbs
  const pu = hu * 0.72, pl0 = -hv * 0.2, pl1 = hv * 0.5;
  for (const su of [-pu, pu]) for (const sv of [pl0, pl1]) pole(c, su, Y0, sv, 0.2, STEEL, 0.005);
  bulbs(c, -pu, pl0, pu, pl0, Y0 + 0.2, 4 + 2 * c.sz);
  bulbs(c, -pu, pl1, pu, pl1, Y0 + 0.2, 4 + 2 * c.sz);
  // container bar on the right
  const bu = hu * 0.74;
  f.rbox(s, bu - 0.08, hv * 0.1 - 0.0, bu + 0.08, hv * 0.1 + 0.2, Y0 + 0.012, 0.07, K(c, '#2f6f8a'), { top: K(c, '#4a8aa8') });
  lamp(c, bu, Y0 + 0.052, hv * 0.1 + 0.2 + 0.004, 0.1, 0.014, 0.004, rgb('#ffdfa0'), 1.2);
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) {
      const u = -pw * 0.7 + i * ((pw * 1.4) / (1 + c.sz));
      const v = pv0 + 0.16 + (i % 2) * 0.06;
      f.box(s, u, Y0 + 0.004, v, 0.06, 0.016, 0.026, K(c, '#b58a5c'), { top: K(c, '#d4aa7a') });
      f.box(s, u, Y0 + 0.004, v - 0.026, 0.06, 0.01, 0.012, K(c, '#8a6440'));
      f.box(s, u, Y0 + 0.004, v + 0.026, 0.06, 0.01, 0.012, K(c, '#8a6440'));
    }
  });
}

/** 28. Rooftop cocktail terrace: a concrete-and-glass mid-rise topped by a framed deck with pergola, cabanas, a lit pool and fire bowls. */
function buildGlassRooftopTerrace(lot: Lot): void {
  const c = mk(lot, 3623);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b4b4b0');
  const u0 = -hu * 0.66, u1 = hu * 0.66, v0 = -hv * 0.76, v1 = hv * 0.06;
  const floors = c.sz >= 3 ? 5 : 4;
  const top = walls(c, u0, v0, u1, v1, Y0, floors, { wall: K(c, '#9a9ea4'), trim: K(c, '#e8e8e4'), win: K(c, '#46606e'), shop: true, office: true, top: K(c, '#7a7e84'), bay: 0.15, wFrac: 0.7, winH: 0.06 });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#4a6e7c'), frame: K(c, '#e4e8e8'), fascia: K(c, '#4d5666'), rise: K(c, '#6a7078'), door: K(c, '#4a5262'), ink: rgb('#ffb86a'), letters: 7 });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, K(c, '#3a6e7c'), K(c, '#f4f2ec'), 0.065);
  f.rbox(s, u0 + 0.0, v1, u1 - 0.0, v1 + 0.07, Y0 + 0.15, 0.012, K(c, '#e8e8e4'));
  // roof terrace: bright parapet, timber deck, pool, pergola, cabanas, fire bowls, palms
  parapet(f, u0 - 0.011, v0 - 0.011, u1 + 0.011, v1 + 0.011, top, 0.04, 0.02, K(c, '#f6f4ee'));
  f.flat(s, u0 + 0.022, v0 + 0.022, u1 - 0.022, v1 - 0.022, top + 0.003, K(c, '#b58a5c'));
  const pu0 = u0 + 0.08, pu1 = pu0 + Math.min(0.24, (u1 - u0) * 0.4), pv0 = v0 + 0.07, pv1 = pv0 + 0.1;
  if (c.on) f.flat(f.b.e, pu0, pv0, pu1, pv1, top + 0.0055, rgb('#4ad0e8'), 2.6);
  else f.flat(s, pu0, pv0, pu1, pv1, top + 0.0055, K(c, '#3a8aa0'));
  const gu0 = u1 - 0.3, gu1 = u1 - 0.06, gv0 = v1 - 0.2, gv1 = v1 - 0.06;
  for (const [pu, pv] of [[gu0, gv0], [gu1, gv0], [gu0, gv1], [gu1, gv1]]) f.box(s, pu, top, pv, 0.01, 0.1, 0.01, K(c, '#f0ede6'));
  for (let i = 0; i < 5; i++) f.rbox(s, gu0 - 0.01, gv0 + i * ((gv1 - gv0) / 4) - 0.004, gu1 + 0.01, gv0 + i * ((gv1 - gv0) / 4) + 0.004, top + 0.1, 0.008, K(c, '#b58a5c'));
  f.rbox(s, gu0 + 0.01, gv0 + 0.02, gu1 - 0.01, gv0 + 0.045, top + 0.003, 0.03, K(c, '#4d5666'), { top: K(c, '#c9a878') });
  lamp(c, u0 + 0.05, top + 0.003, v1 - 0.05, 0.024, 0.016, 0.024, rgb('#ff8a3a'), 2.7);
  lamp(c, u1 - 0.05, top + 0.003, v0 + 0.05, 0.024, 0.016, 0.024, rgb('#ff8a3a'), 2.7);
  for (let i = 0; i < 2; i++) {
    const cu = pu0 + 0.04 + i * 0.08, cv = pv1 + 0.06;
    f.box(s, cu, top + 0.003, cv, 0.05, 0.03, 0.04, K(c, '#f4f0e8'), { top: K(c, '#e8e0d0') });
    f.box(s, cu, top + 0.033, cv, 0.06, 0.012, 0.05, K(c, '#f8f6f0'));
  }
  palm(c, u0 + 0.05, top + 0.003, v1 - 0.1, 0.1, K(c, '#4a9a4a'));
  palm(c, u1 - 0.05, top + 0.003, v1 - 0.32, 0.08, K(c, '#5aa85a'));
  detail(f, () => {
    cafeTable(c, -hu * 0.35, Y0, hv - 0.09, K(c, '#f4f0e8'));
    cafeTable(c, hu * 0.35, Y0, hv - 0.09, K(c, '#f4f0e8'));
    planter(c, 0, Y0, hv - 0.07, 0.05, 0.02);
    lampPost(f, hu * 0.65, hv - 0.06, Y0, 0.1, c.on);
  });
}

/** 29. Tiki bar: a steep thatched palapa on bamboo posts, carved totems, fire torches, a rattan bar and palms on a sand lot. */
function buildTikiBarPalapa(lot: Lot): void {
  const c = mk(lot, 3629);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#c9b98a');
  patch(c, -hu * 0.9, -hv * 0.9, hu * 0.9, hv * 0.9, '#dccb98', 0.003);
  const pu = hu * 0.52, pv0 = -hv * 0.5, pv1 = hv * 0.22, ph = 0.14;
  const bamboo = K(c, '#c4a45a');
  for (const u of [-pu, pu]) for (const v of [pv0, pv1]) f.cyl(s, u, Y0, v, 0.012, ph, bamboo, 6);
  f.rbox(s, -pu - 0.012, pv0 - 0.012, pu + 0.012, pv1 + 0.012, Y0 + ph - 0.016, 0.014, K(c, '#8a6a3a'));
  f.hip(s, 0, Y0 + ph - 0.002, (pv0 + pv1) / 2, (pu + 0.06) * 2, (pv1 - pv0) + 0.12, 0.17, K(c, '#7a5a2c'));
  for (let i = 0; i < 6 + 2 * c.sz; i++) f.box(s, -pu - 0.04 + (i + 0.5) * ((2 * pu + 0.08) / (6 + 2 * c.sz)), Y0 + ph - 0.056, pv1 + 0.066, 0.016, 0.034, 0.008, i % 2 ? K(c, '#d8b45e') : K(c, '#8a6a32'));
  bulbs(c, -pu, pv1 + 0.085, pu, pv1 + 0.085, Y0 + ph - 0.02, 5 + 2 * c.sz);
  f.rbox(s, -pu - 0.06, pv1 + 0.052, pu + 0.06, pv1 + 0.06, Y0 + ph - 0.036, 0.034, K(c, '#9a7a3a'));
  f.cyl(f.b.m, 0, Y0 + ph + 0.165, (pv0 + pv1) / 2, 0.004, 0.04, K(c, '#8a6a3a'), 5, 0.002);
  // rattan bar with stools and back shelf
  f.rbox(s, -pu + 0.04, pv0 + 0.1, pu - 0.04, pv0 + 0.14, Y0 + 0.003, 0.04, K(c, '#8a6440'), { top: K(c, '#d4b07a') });
  f.rbox(s, -pu + 0.04, pv0 + 0.03, pu - 0.04, pv0 + 0.045, Y0 + 0.06, 0.012, K(c, '#8a6440'));
  for (let i = 0; i < 3 + c.sz; i++) {
    const u = -pu + 0.08 + i * ((2 * pu - 0.16) / (2 + c.sz));
    f.cyl(s, u, Y0 + 0.003, pv0 + 0.18, 0.011, 0.028, K(c, '#6a4a30'), 6, 0.011, K(c, '#d4b07a'));
    lamp(c, u, Y0 + ph - 0.04, pv0 + 0.1, 0.012, 0.016, 0.012, rgb('#ffcf80'), 2.6);
  }
  // totems and torches
  const TT = [K(c, '#7a4a2a'), K(c, '#b8382f'), K(c, '#e0b83a'), K(c, '#2f6f5a')];
  for (const [i, tu] of [[0, -pu - 0.1], [1, pu + 0.1]] as const) {
    for (let k = 0; k < 4; k++) f.box(s, tu, Y0 + 0.003 + k * 0.04, pv1 + 0.02, 0.036 - (k % 2) * 0.006, 0.04, 0.032, TT[(k + i) % 4], { top: shade(TT[(k + i) % 4], 1.15) });
    f.box(s, tu, Y0 + 0.056, pv1 + 0.0375, 0.026, 0.01, 0.004, rgb('#5a4538'));
    f.box(s, tu, Y0 + 0.096, pv1 + 0.0375, 0.026, 0.01, 0.004, rgb('#5a4538'));
  }
  for (let i = 0; i < 2 + c.sz; i++) {
    const tu = -hu * 0.74 + i * ((hu * 1.48) / (1 + c.sz));
    pole(c, tu, Y0, hv * 0.62, 0.12, K(c, '#8a6a3a'), 0.004);
    lamp(c, tu, Y0 + 0.12, hv * 0.62, 0.03, 0.046, 0.03, rgb('#ff9a40'), 2.7);
  }
  palm(c, -hu * 0.72, Y0 + 0.003, -hv * 0.7, 0.2, K(c, '#4a9a4a'));
  palm(c, hu * 0.72, Y0 + 0.003, hv * 0.5, 0.16, K(c, '#5aa85a'));
  detail(f, () => {
    f.ellipsoid(s, hu * 0.1, Y0 + 0.012, hv * 0.72, 0.1, 0.02, 0.026, K(c, '#c4412f'), 8, 3);
    for (let i = 0; i < 4; i++) f.box(s, -hu * 0.2 + i * 0.012, Y0 + 0.003, hv * 0.5, 0.01, 0.02, 0.01, K(c, '#8a6a3a'));
  });
}

/** 30. Community food co-op: timber-clad store under a glass greenhouse roof with PV rows, raised garden beds and rainwater tanks. */
function buildFoodCoopGreenhouse(lot: Lot): void {
  const c = mk(lot, 3631);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b5b4a8');
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.8, v1 = hv * 0.06, gh = 0.15;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: K(c, '#c4a070'), trim: K(c, '#f0ece0'), win: K(c, '#4a6e72'), shop: true, gh, cornice: false, top: K(c, '#9a9a96') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, gh, { glass: K(c, '#4a7a78'), frame: K(c, '#4c724c'), fascia: K(c, '#3a7a4a'), rise: K(c, '#8a6a44'), door: K(c, '#426246'), ink: rgb('#e8ffd0'), letters: 6, units: Math.max(3, c.sz * 3) });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, gh, K(c, '#4a9a5a'), undefined, 0.06);
  parapet(f, u0, v0, u1, v1, top, 0.026, 0.02, K(c, '#f0ece0'));
  // glass greenhouse and PV rows on the roof
  const gu0 = u0 + 0.08, gu1 = u0 + (u1 - u0) * 0.58, gv0 = v0 + 0.08, gv1 = v1 - 0.08;
  const gl = dayGlassTint(K(c, '#7aa8a0'), WARM_LIT, c.on, 0.15), ge = c.on ? 0.26 : 0;
  const gm = (gv0 + gv1) / 2, gr = 0.08, gy = top + 0.003;
  f.quad(f.b.g, [gu0, gy, gv1], [gu1, gy, gv1], [gu1, gy + gr, gm], [gu0, gy + gr, gm], gl, ge);
  f.quad(f.b.g, [gu1, gy, gv0], [gu0, gy, gv0], [gu0, gy + gr, gm], [gu1, gy + gr, gm], shade(gl, 0.92), ge);
  f.tri(f.b.g, [gu0, gy, gv0], [gu0, gy, gv1], [gu0, gy + gr, gm], shade(gl, 0.9), ge);
  f.tri(f.b.g, [gu1, gy, gv1], [gu1, gy, gv0], [gu1, gy + gr, gm], shade(gl, 0.9), ge);
  f.rbox(f.b.m, gu0 + 0.004, gm - 0.005, gu1 - 0.004, gm + 0.005, gy + gr - 0.004, 0.01, K(c, '#e8ecec'));
  for (let i = 0; i < 2; i++) {
    const pv = v0 + 0.1 + i * 0.1;
    slopePanel(f, f.b.g, u1 - 0.34, u1 - 0.06, pv, top + 0.012, pv + 0.07, top + 0.05, K(c, '#2a3f66'));
  }
  // raised beds, rainwater tanks, bike rack
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) {
      const u = u0 + 0.08 + i * 0.12;
      if (u + 0.05 > hu - 0.04) break;
      f.box(s, u, Y0, v1 + 0.1, 0.1, 0.022, 0.05, K(c, '#8a6440'));
      f.box(s, u, Y0 + 0.022, v1 + 0.1, 0.09, 0.012, 0.04, sp(c, [K(c, '#4e9a3c'), K(c, '#6aa84e'), K(c, '#8a6a3a')], i));
    }
    for (let k = 0; k < 3; k++) f.box(f.b.m, u1 - 0.04 + k * 0.012, Y0, v1 + 0.08, 0.004, 0.02, 0.03, STEEL);
  });
  for (const du of [0, 0.07]) f.cyl(f.b.m, u1 - 0.07 - du, Y0, v0 + 0.07, 0.03, 0.12, K(c, '#7a8a96'), 8, 0.03, K(c, '#9aa8b2'));
}

/** 31. Convenience store with a fuel-station style forecourt canopy: red-banded flat canopy on columns, lit soffit, EV chargers and a price totem. */
function buildConvenienceForecourt(lot: Lot): void {
  const c = mk(lot, 3637);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#6c6e72');
  const u0 = -hu * 0.62, u1 = hu * 0.62, v0 = -hv * 0.86, v1 = -hv * 0.36;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: K(c, '#f1efe8'), trim: K(c, '#c8382f'), win: K(c, '#46566a'), shop: true, cornice: false, top: K(c, '#9a9a96') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { glass: K(c, '#4a6e7c'), frame: K(c, '#d8dcdc'), fascia: K(c, '#c8382f'), rise: K(c, '#5a5f66'), door: K(c, '#4a5262'), ink: rgb('#ffffff'), letters: 8, units: Math.max(3, c.sz * 3) });
  parapet(f, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, top, 0.03, 0.02, K(c, '#2c5aa8'));
  roofBoxes(c, u0, v0, u1, v1, top);
  // forecourt canopy
  const cu0 = -hu * 0.74, cu1 = hu * 0.74, cv0 = -hv * 0.24, cv1 = hv * 0.54, cy = Y0 + 0.17;
  f.rbox(s, cu0, cv0, cu1, cv1, cy, 0.022, K(c, '#f4f2ec'), { top: K(c, '#d8d6d0') });
  f.rbox(s, cu0 - 0.004, cv0 - 0.004, cu1 + 0.004, cv1 + 0.004, cy, 0.01, K(c, '#c8382f'));
  for (const [pu, pv] of [[cu0 + 0.05, cv0 + 0.05], [cu1 - 0.05, cv0 + 0.05], [cu0 + 0.05, cv1 - 0.05], [cu1 - 0.05, cv1 - 0.05]]) f.box(s, pu, Y0, pv, 0.018, 0.17, 0.018, K(c, '#f0eee8'));
  lamp(c, (cu0 + cu1) / 2, cy - 0.005, cv0 + (cv1 - cv0) * 0.3, (cu1 - cu0) * 0.8, 0.004, 0.02, rgb('#e8f4ff'), 2.6);
  lamp(c, (cu0 + cu1) / 2, cy - 0.005, cv0 + (cv1 - cv0) * 0.7, (cu1 - cu0) * 0.8, 0.004, 0.02, rgb('#e8f4ff'), 2.6);
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = cu0 + 0.14 + i * ((cu1 - cu0 - 0.28) / (1 + c.sz));
    const v = (cv0 + cv1) / 2;
    f.box(s, u, Y0, v, 0.026, 0.07, 0.02, K(c, '#e8e8e4'), { top: K(c, '#c8382f') });
    lamp(c, u, Y0 + 0.05, v + 0.012, 0.012, 0.012, 0.004, rgb('#5aff9a'), 2.6);
    f.flat(s, u - 0.04, v - 0.06, u - 0.036, v + 0.1, Y0 + 0.003, K(c, '#f0eee8'));
  }
  // price totem
  const tu = hu * 0.8, tv = hv * 0.7;
  f.box(s, tu, Y0, tv, 0.016, 0.26, 0.012, K(c, '#e8e8e4'));
  f.box(s, tu, Y0 + 0.2, tv, 0.06, 0.1, 0.016, K(c, '#2c5aa8'));
  neon(c, 0, tv + 0.008, 0, 1, tu - 0.025, tu + 0.025, Y0 + 0.26, Y0 + 0.285, rgb('#ff4a3a'), 1.3, 0.003);
  neon(c, 0, tv + 0.008, 0, 1, tu - 0.025, tu + 0.025, Y0 + 0.225, Y0 + 0.25, rgb('#ffdf6a'), 1.3, 0.003);
  neon(c, 0, tv + 0.008, 0, 1, tu - 0.025, tu + 0.025, Y0 + 0.2, Y0 + 0.215, rgb('#5aff9a'), 1.3, 0.003);
  detail(f, () => {
    f.box(s, u1 + 0.05, Y0, v1 + 0.04, 0.05, 0.05, 0.03, K(c, '#9fd0e8'));
    f.box(s, u0 + 0.06, Y0, v1 + 0.04, 0.03, 0.04, 0.02, K(c, '#2c5aa8'));
    lampPost(f, -hu * 0.8, hv - 0.06, Y0, 0.1, c.on);
  });
}

/** Shipping-container block with ribbed front and a darker top, for taproom stacks. */
function containerBox(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, ribs = true): void {
  const f = c.f;
  f.rbox(f.b.m, u0, v0, u1, v1, y, h, col, { top: shade(col, 0.85) });
  if (!ribs) return;
  const n = Math.max(3, Math.round((u1 - u0) / 0.034));
  for (let i = 0; i < n; i++) {
    const a = u0 + 0.01 + (i + 0.5) * ((u1 - u0 - 0.02) / n);
    f.face(f.b.m, 0, v1, 0, 1, a - 0.005, a + 0.005, y + 0.008, y + h - 0.008, shade(col, 0.8), 0, 0.003);
  }
}

/** 32. Container taproom: stacked, ribbed shipping containers with an open hatch bar, rooftop deck, stairs, fermenters and picnic tables. */
function buildContainerTaproomDeck(lot: Lot): void {
  const c = mk(lot, 3643);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#8f8f8a');
  patch(c, -hu * 0.9, -hv * 0.9, hu * 0.9, hv * 0.9, '#a09a8a', 0.003);
  const ch = 0.085, vA0 = -hv * 0.5, vA1 = vA0 + 0.2;
  const uA0 = -hu * 0.64, uA1 = 0, uB1 = hu * 0.64;
  const hatchMid = (uA1 + uB1) / 2;
  containerBox(c, uA0, vA0, uA1, vA1, Y0, ch, K(c, '#a8402f'));
  containerBox(c, uA1, vA0, uB1, vA1, Y0, ch, K(c, '#2f7a7a'), false);
  neon(c, 0, vA1, 0, 1, uA0 + 0.04, uA1 - 0.04, Y0 + 0.036, Y0 + 0.058, rgb('#ffcf7a'), 1.3, 0.008);
  // open hatch bar on the second container: dark opening, lit bar glass, lit counter, flap awning
  f.face(f.b.m, 0, vA1, 0, 1, uA1 + 0.04, uB1 - 0.04, Y0 + 0.012, Y0 + ch - 0.012, K(c, '#485362'), 0, 0.003);
  pane(c, 0, vA1, 0, 1, uA1 + 0.05, uB1 - 0.05, Y0 + 0.024, Y0 + ch - 0.024, K(c, '#7a5a3a'), 0.85, 0.0055);
  f.box(s, hatchMid, Y0, vA1 + 0.022, uB1 - uA1 - 0.12, 0.034, 0.028, K(c, '#8a6440'), { top: K(c, '#d4aa7a') });
  lamp(c, hatchMid, Y0 + ch - 0.032, vA1 + 0.012, uB1 - uA1 - 0.14, 0.008, 0.006, rgb('#ffd890'), 2.6);
  if (!c.boarded) awning(f, 0, uA1 + 0.03, uB1 - 0.03, vA1 + 0.004, Y0 + ch - 0.014 - 0.02, 0.05, K(c, '#e0a82f'), 0.02);
  // upper container, cantilevered toward the street
  containerBox(c, uA0, vA0 + 0.0, uA0 + 0.18, vA0 + 0.46, Y0 + ch, ch, K(c, '#d9a23a'), false);
  f.face(f.b.m, 0, vA0 + 0.46, 0, 1, uA0 + 0.03, uA0 + 0.15, Y0 + ch + 0.02, Y0 + ch + 0.066, K(c, '#485362'), 0, 0.003);
  pane(c, 0, vA0 + 0.46, 0, 1, uA0 + 0.04, uA0 + 0.14, Y0 + ch + 0.026, Y0 + ch + 0.06, K(c, '#7a5a3a'), 0.8, 0.0055);
  f.rbox(f.b.m, uA0 + 0.004, vA0 + 0.004, uA0 + 0.014, vA0 + 0.46, Y0 + ch - 0.004, 0.006, K(c, '#4a525c'));
  for (const u of [uA0 + 0.02, uA0 + 0.16]) f.box(f.b.m, u, Y0, vA0 + 0.44, 0.012, ch, 0.012, K(c, '#4a525c'));
  // timber deck in front of the bar with string lights
  const du1 = uB1 + 0.04, dv1 = vA1 + 0.3;
  patch(c, uA0, vA1, du1, dv1, '#b58a5c', 0.0055);
  for (const pu2 of [uA0 + 0.02, du1 - 0.02]) pole(c, pu2, Y0, dv1, 0.2, STEEL, 0.005);
  bulbs(c, uA0 + 0.02, dv1, du1 - 0.02, dv1, Y0 + 0.2, 6 + 2 * c.sz);
  bulbs(c, uA0 + 0.02, dv1, uA0 + 0.02, vA0 + 0.46, Y0 + 0.2, 3);
  // roof deck over the bar with rail, tables and a stair
  const dy = Y0 + ch;
  f.rbox(s, uA1 - 0.02, vA0 - 0.02, uB1 + 0.0, vA1 + 0.04, dy, 0.01, K(c, '#b58a5c'), { top: K(c, '#c9a070') });
  detail(f, () => {
    rail3(c, uA1 - 0.02, vA0 - 0.02, uB1, vA1 + 0.04, 0.03, K(c, '#3d4650'), 0.06, dy + 0.01);
    for (let i = 0; i < 2; i++) cafeTable(c, uA1 + 0.1 + i * 0.12, dy + 0.01, (vA0 + vA1) / 2, K(c, '#e8e0d0'));
    for (let k = 0; k < 5; k++) f.box(s, uB1 + 0.012 + (k % 2) * 0.02, Y0 + k * 0.016, vA1 - 0.04 + 0.0, 0.03, 0.016, 0.02, K(c, '#a09a8a'));
  });
  bulbs(c, uA1 - 0.02, vA1 + 0.04, uB1, vA1 + 0.04, dy + 0.05, 5);
  // fermenters beside the containers
  for (let i = 0; i < 2; i++) {
    const u = hu * 0.74 + i * 0.07;
    f.cyl(f.b.m, u, Y0 + 0.02, vA0 - 0.09, 0.026, 0.1, K(c, '#c9ccd0'), 8, 0.026, K(c, '#e0e2e4'));
    f.cyl(f.b.m, u, Y0 + 0.0, vA0 - 0.09, 0.004, 0.02, K(c, '#c9ccd0'), 5, 0.004);
  }
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) {
      const u = uA0 + 0.1 + i * 0.16, v = vA1 + 0.12 + (i % 2) * 0.1;
      f.box(s, u, Y0 + 0.006, v, 0.07, 0.016, 0.03, K(c, '#8a6440'), { top: K(c, '#d4aa7a') });
      f.box(s, u, Y0 + 0.006, v - 0.03, 0.07, 0.01, 0.012, K(c, '#6a4a30'));
      f.box(s, u, Y0 + 0.006, v + 0.03, 0.07, 0.01, 0.012, K(c, '#6a4a30'));
    }
  });
}

/** 33. Corten taproom: a mono-pitch rust-steel shed with a glazed street front, fascia sign, a fenced fermenter yard and a timber patio with fire pit. */
function buildCortenTaproomShed(lot: Lot): void {
  const c = mk(lot, 3647);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#a9a8a2');
  const u0 = -hu * 0.62, u1 = hu * 0.4, v0 = -hv * 0.8, v1 = -hv * 0.1, hf = 0.14, hb = 0.3, y = Y0;
  const wall = K(c, '#b0643a'), side = K(c, '#9a5430'), roof = K(c, '#7a8088');
  f.quad(s, [u0, y, v1], [u1, y, v1], [u1, y + hf, v1], [u0, y + hf, v1], wall);
  f.quad(s, [u1, y, v0], [u0, y, v0], [u0, y + hb, v0], [u1, y + hb, v0], shade(wall, 0.9));
  f.quad(s, [u1, y, v1], [u1, y, v0], [u1, y + hb, v0], [u1, y + hf, v1], side);
  f.quad(s, [u0, y, v0], [u0, y, v1], [u0, y + hf, v1], [u0, y + hb, v0], shade(side, 0.92));
  f.quad(s, [u0 - 0.02, y + hf, v1 + 0.04], [u1 + 0.02, y + hf, v1 + 0.04], [u1 + 0.02, y + hb + 0.012, v0], [u0 - 0.02, y + hb + 0.012, v0], roof);
  f.rbox(f.b.m, u0 - 0.02, v1 + 0.03, u1 + 0.02, v1 + 0.04, y + hf - 0.022, 0.022, K(c, '#566270'));
  glassWall(c, 0, v1 + 0.003, u0 + 0.03, u1 - 0.03, y + 0.03, y + 0.1, K(c, '#4a6a78'), Math.max(3, Math.round((u1 - u0) / 0.16)), 0.6, K(c, '#566270'));
  f.face(s, 0, v1, 0, 1, u0 + 0.03, u1 - 0.03, y + 0.1, y + hf - 0.026, K(c, '#566270'), 0, 0.004);
  letters(c, u0 + 0.1, u1 - 0.1, v1, y + 0.104, y + hf - 0.032, rgb('#ffdfa0'), 7, 0.0075, 1.1);
  if (!c.boarded) stripedAwning(f, 0, u0 + 0.03, u1 - 0.03, v1 + 0.01, y + 0.088, 0.055, rgb('#b0643a'), rgb('#f0e6d2'), 0.018);
  // side clerestory glow band and roof vent
  pane(c, u1, 0, 1, 0, -(v1 - 0.06), -(v0 + 0.06), y + 0.2, y + 0.26, K(c, '#4a6a78'), 0.5, 0.004);
  f.box(s, (u0 + u1) / 2, y + hb + 0.012, v0 + 0.08, 0.08, 0.03, 0.05, K(c, '#9a9ea4'), { top: K(c, '#d8dcd8') });
  // fermenter yard on the right with catwalk
  const yu = hu * 0.62;
  for (let i = 0; i < 3; i++) {
    const v = -hv * 0.55 + i * 0.13;
    f.cyl(f.b.m, yu, Y0 + 0.03, v, 0.04, 0.12, K(c, '#c9ccd0'), 8, 0.04, K(c, '#e0e2e4'));
    f.cyl(f.b.m, yu, Y0, v, 0.034, 0.03, K(c, '#c9ccd0'), 8, 0.004);
  }
  rail3(c, hu * 0.46, -hv * 0.65, hu * 0.82, hv * 0.0, 0.028, K(c, '#566270'), 0.1, Y0);
  // timber patio, fire pit and tables
  patch(c, u0, v1 + 0.05, u1 + 0.12, hv - 0.05, '#a9835a', 0.004);
  lamp(c, u1 - 0.1, Y0 + 0.004, hv * 0.5, 0.036, 0.02, 0.036, rgb('#ff8a3a'), 2.7);
  detail(f, () => {
    for (let i = 0; i < 2 + c.sz; i++) cafeTable(c, u0 + 0.1 + i * 0.13, Y0 + 0.004, hv * 0.4 + (i % 2) * 0.08, K(c, '#c8c4bc'), K(c, '#6b4f3d'));
    f.cyl(f.b.s, u1 - 0.1, Y0 + 0.004, hv * 0.5, 0.034, 0.012, K(c, '#6a6a68'), 8, 0.034, K(c, '#565656'));
    planter(c, u0 + 0.04, Y0 + 0.004, hv - 0.07, 0.045, 0.02);
  });
}

/** 34. Vertical-farm market tower: a glazed produce market at the base and a six-storey grow tower with magenta LED bands, PV and a wind vane. */
function buildVerticalFarmMarketTower(lot: Lot): void {
  const c = mk(lot, 3653);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#b8b8b0');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.1, gh = 0.14;
  const top = walls(c, u0, v0, u1, v1, Y0, 1, { wall: K(c, '#e4e8e2'), trim: K(c, '#8a6a44'), win: K(c, '#46666e'), shop: true, gh, cornice: false, top: K(c, '#7a8a6a') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, gh, { glass: K(c, '#4a7a78'), frame: K(c, '#8a6a44'), fascia: K(c, '#4a8a4a'), rise: K(c, '#8a6a44'), door: K(c, '#426246'), ink: rgb('#d8ffb8'), letters: 7, units: Math.max(3, c.sz * 3) });
  shopAwning(c, u0 + 0.03, u1 - 0.03, v1, Y0, gh, K(c, '#6ab04a'), K(c, '#f4f0e4'), 0.065);
  parapet(f, u0, v0, u1, v1, top, 0.026, 0.02, K(c, '#f0ece0'));
  // grow tower
  const tu0 = -hu * 0.32, tu1 = hu * 0.32, tv0 = -hv * 0.6, tv1 = -hv * 0.1, nF = c.sz >= 3 ? 8 : 6, fh = 0.1;
  let y = top + 0.026;
  f.rbox(s, tu0, tv0, tu1, tv1, y, nF * fh, K(c, '#dcd6e6'), { top: K(c, '#9aa88a') });
  const rowsY: number[] = [];
  for (let k = 0; k < nF; k++) {
    f.rbox(s, tu0 - 0.008, tv0 - 0.008, tu1 + 0.008, tv1 + 0.008, y + k * fh + 0.004, 0.012, K(c, '#f0f0ec'));
    neon(c, 0, tv1 + 0.008, 0, 1, tu0, tu1, y + k * fh + 0.006, y + k * fh + 0.012, rgb('#ff6ad0'), 1.3, 0.003);
    rowsY.push(y + k * fh + 0.034);
  }
  for (const d of [0, 1, 2, 3]) {
    const width = d % 2 === 0 ? tu1 - tu0 : tv1 - tv0;
    windowRows(f, tu0, tv0, tu1, tv1, d, rowsY, c.seed + d * 9, { bays: Math.max(2, Math.round(width / 0.12)), wFrac: 0.55, winH: 0.05, col: K(c, '#6a4a78'), lit: c.lit, sill: null, lintel: null, mullion: null });
  }
  y += nF * fh;
  f.rbox(s, tu0 - 0.008, tv0 - 0.008, tu1 + 0.008, tv1 + 0.008, y, 0.014, K(c, '#f0f0ec'), { top: K(c, '#6a9a5a') });
  pole(c, 0, y + 0.014, (tv0 + tv1) / 2, 0.1, K(c, '#e8ecec'), 0.006);
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI * 2;
    f.box(f.b.m, Math.sin(a) * 0.03, y + 0.11 + Math.cos(a) * 0.03, (tv0 + tv1) / 2 + 0.014, 0.006, 0.05, 0.004, K(c, '#f0f0ec'));
  }
  slopePanel(f, f.b.g, tu0 + 0.02, tu1 - 0.02, tv0 + 0.06, y + 0.016, tv0 + 0.13, y + 0.04, K(c, '#2a3f66'));
  detail(f, () => {
    const PR = [rgb('#c8412f'), rgb('#e0912f'), rgb('#4e9a3c'), rgb('#7a3d8c')];
    for (let i = 0; i < 3 + c.sz; i++) {
      const u = u0 + 0.1 + i * ((u1 - u0 - 0.2) / (2 + c.sz));
      if (v1 + 0.08 > hv - 0.04) break;
      crate(c, u, Y0, v1 + 0.08, sp(c, PR, i), 0.034, 0.02);
    }
  });
}

/** 35. Dark-kitchen drone hub: a graphite podium with delivery bays, lockers and a neon band under an octagonal tower with a lit drone landing pad. */
function buildDarkKitchenDroneHub(lot: Lot): void {
  const c = mk(lot, 3659);
  const { f, hu, hv } = c;
  const s = f.b.s;
  ground(c, '#76787e');
  const u0 = -hu * 0.76, u1 = hu * 0.76, v0 = -hv * 0.78, v1 = hv * 0.1, ph = 0.13;
  f.rbox(s, u0, v0, u1, v1, Y0, ph, K(c, '#5c626a'), { top: K(c, '#8a8e94') });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.026, K(c, '#3a3f46'));
  // roller bays, lit slot windows and neon band on the front
  const nb = Math.max(3, c.sz * 3);
  for (let i = 0; i < nb; i++) {
    const a = u0 + 0.03 + i * ((u1 - u0 - 0.06) / nb), b = a + (u1 - u0 - 0.06) / nb - 0.012;
    f.face(s, 0, v1, 0, 1, a, b, Y0 + 0.03, Y0 + 0.088, sp(c, [K(c, '#c9ccd0'), K(c, '#4a9a8a'), K(c, '#e07a4a')], i), 0, 0.004);
    pane(c, 0, v1, 0, 1, a + 0.01, b - 0.01, Y0 + 0.092, Y0 + 0.102, K(c, '#5a8a9a'), 0.45, 0.004);
  }
  neon(c, 0, v1, 0, 1, u0 + 0.02, u1 - 0.02, Y0 + 0.112, Y0 + 0.122, rgb('#ff4aa8'), 1.3, 0.006);
  for (const d of [1, 3, 2]) {
    const width = d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, [Y0 + 0.05], c.seed + d, { bays: Math.max(2, Math.round(width / 0.16)), wFrac: 0.4, winH: 0.03, col: K(c, '#46566a'), lit: c.lit, sill: null, lintel: null, mullion: null, office: true });
  }
  parapet(f, u0, v0, u1, v1, Y0 + ph, 0.026, 0.02, K(c, '#c9ccd0'));
  // octagonal tower with glazed bands
  const r = Math.min(0.2, hu * 0.4), tu = hu * 0.1, tv = (v0 + v1) / 2 - 0.04, ty = Y0 + ph + 0.026;
  f.cyl(s, tu, ty, tv, r, 0.2, K(c, '#6a727c'), 8, r, K(c, '#8a9098'));
  for (const [y0, y1] of [[ty + 0.03, ty + 0.085], [ty + 0.12, ty + 0.175]]) {
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
      const ax = Math.cos(a0) * r, az = Math.sin(a0) * r, bx = Math.cos(a1) * r, bz = Math.sin(a1) * r;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, ml = Math.hypot(mx, mz);
      const nx = (mx / ml) * 0.005, nz = (mz / ml) * 0.005;
      const A: [number, number] = [mx + (ax - mx) * 0.72 + nx, mz + (az - mz) * 0.72 + nz];
      const B: [number, number] = [mx + (bx - mx) * 0.72 + nx, mz + (bz - mz) * 0.72 + nz];
      f.quad(f.b.g, [tu + B[0], y0, tv + B[1]], [tu + A[0], y0, tv + A[1]], [tu + A[0], y1, tv + A[1]], [tu + B[0], y1, tv + B[1]], dayGlassTint(K(c, '#5a7a8a'), WARM_LIT, c.on, 0.15), c.on ? 0.3 : 0);
    }
  }
  // drone landing pad: disc, painted H, rim lights and parked drones
  const py = ty + 0.2;
  f.cyl(s, tu, py, tv, r + 0.03, 0.012, K(c, '#e4e6e8'), 12, r + 0.03, K(c, '#d0d4d8'));
  const hy = py + 0.0135;
  for (const du of [-0.04, 0.04]) f.flat(s, tu + du - 0.006, tv - 0.05, tu + du + 0.006, tv + 0.05, hy, K(c, '#e8b83a'));
  f.flat(s, tu - 0.04, tv - 0.006, tu + 0.04, tv + 0.006, hy + 0.0025, K(c, '#e8b83a'));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    lamp(c, tu + Math.cos(a) * (r + 0.024), py + 0.012, tv + Math.sin(a) * (r + 0.024), 0.008, 0.008, 0.008, rgb('#6ae8ff'), 2.7);
  }
  detail(f, () => {
    for (const [du, dv] of [[-0.09, 0.07], [0.1, -0.08]]) {
      f.box(f.b.m, tu + du, hy + 0.0025, tv + dv, 0.022, 0.01, 0.022, K(c, '#4d5666'));
      for (const [ru, rv] of [[-0.016, -0.016], [0.016, -0.016], [-0.016, 0.016], [0.016, 0.016]]) f.cyl(f.b.m, tu + du + ru, hy + 0.012, tv + dv + rv, 0.011, 0.002, K(c, '#9aa4ae'), 6);
    }
    for (let i = 0; i < 4 + c.sz; i++) {
      const u = u0 + 0.06 + i * 0.05;
      if (u > u1 - 0.06) break;
      f.box(s, u, Y0, v1 + 0.04, 0.034, 0.05, 0.02, sp(c, [K(c, '#e07a4a'), K(c, '#4a9a8a'), K(c, '#e5c43a')], i));
    }
  });
  if (c.on) for (let i = 0; i < 3 + c.sz; i++) lamp(c, u0 + 0.06 + i * 0.05, Y0 + 0.058, v1 + 0.052, 0.006, 0.006, 0.004, rgb('#ffffff'), 2.6);
}

// ============================================================================
// REGISTRY
// ============================================================================

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  pavementCafeParasols: 'planter sign bike bins',
  coachingInnCourtyard: 'barrel cart sign bench',
  greenGrocerCrates: 'produce crates sign cart',
  butcherHangingAwning: 'sign crates bench bike',
  teaHouseLanterns: 'parasol bench planter sign',
  thatchedCiderHouse: 'barrel cart picnic veg',
  villageBakeryChimney: 'firewood sign cafe crates',
  nightMarketStalls: 'crates cart bins bike',
  arcadedFruitMarket: 'produce crates cart sign',
  alehouseBowls: 'barrel picnic bench sign',
  riversideSmokehouse: 'fish barrel firewood picnic',
  meadHallLonghouse: 'barrel firewood picnic cart',
  viennaCoffeehouse: 'cafe sign planter lamp',
  irishPubShopfront: 'barrel bench sign lamp',
  wineBarBarrelFront: 'barrel cafe planter sign',
  longTableBeerHall: 'barrel picnic sign bike',
  speakeasyHiddenDoor: 'crates bins barrel lamp',
  iceCreamConeSign: 'parasol bench sign bike',
  jazzCellarClub: 'lamp sign bench bins',
  cornerBodegaWalkup: 'produce crates vending bins',
  whiskyDistilleryTavern: 'barrel pallets sign cart',
  sakeKuraTaproom: 'barrel sign bench urn',
  crepeKioskPlaza: 'cafe parasol sign bike',
  ironGlassMarketHall: 'produce crates cart bench',
  glassBoxKopitiam: 'cafe vending planter sign',
  bubbleTeaTower: 'sign bench bike planter',
  foodTruckCourt: 'picnic bins parasol sign',
  glassRooftopTerrace: 'planter cafe bike sign',
  tikiBarPalapa: 'parasol picnic planter sign',
  foodCoopGreenhouse: 'veg produce butt bike',
  convenienceForecourt: 'vending bins rack sign',
  containerTaproomDeck: 'picnic barrel pallets bike',
  cortenTaproomShed: 'picnic barrel pallets sign',
  verticalFarmMarketTower: 'produce crates rack pallets',
  darkKitchenDroneHub: 'pallets bins bike vending',
};

export const COM_SHOPS_FOOD_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  // Age I
  { name: 'pavementCafeParasols', label: 'Pavement Café with Parasols', style: 'Ochre Stucco Terrace Café', fn: buildPavementCafeParasols, structures: ['bistro'], minEra: 1 },
  { name: 'coachingInnCourtyard', label: 'Half-Timber Coaching Inn', style: 'English Jettied Coaching Inn', fn: buildCoachingInnCourtyard, structures: ['tavern'], minEra: 1 },
  { name: 'greenGrocerCrates', label: 'Green-Grocer with Crate Display', style: 'Brick Victorian Greengrocer', fn: buildGreenGrocerCrates, structures: ['grocer', 'market'], minEra: 1 },
  { name: 'butcherHangingAwning', label: 'Gabled Butcher with Hook Awning', style: 'Tiled Gable-Front Butcher', fn: buildButcherHangingAwning, structures: ['market', 'grocer'], minEra: 1 },
  { name: 'teaHouseLanterns', label: 'Paper-Lantern Tea House', style: 'Raised Timber Tea Pavilion', fn: buildTeaHouseLanterns, structures: ['bistro', 'tavern'], minEra: 1 },
  { name: 'thatchedCiderHouse', label: 'Thatched Cider House', style: 'Cob and Thatch Orchard Inn', fn: buildThatchedCiderHouse, structures: ['tavern'], minEra: 1 },
  { name: 'villageBakeryChimney', label: 'Village Bakery with Bread-Oven Flue', style: 'Brick Oven Bakehouse', fn: buildVillageBakeryChimney, structures: ['bistro', 'grocer'], minEra: 1 },
  { name: 'nightMarketStalls', label: 'Lantern-Lit Night Market Stalls', style: 'Canopy Stall Lanes', fn: buildNightMarketStalls, structures: ['market'], minEra: 1 },
  { name: 'arcadedFruitMarket', label: 'Arcaded Fruit Market', style: 'Limestone Loggia Market', fn: buildArcadedFruitMarket, structures: ['market', 'grocer'], minEra: 1 },
  { name: 'alehouseBowls', label: 'Stone Alehouse with Bowling Green', style: 'Village Alehouse and Green', fn: buildAlehouseBowls, structures: ['tavern'], minEra: 1 },
  { name: 'riversideSmokehouse', label: 'Riverside Fish Smokehouse', style: 'Timber A-Frame Smokehouse', fn: buildRiversideSmokehouse, structures: ['grocer', 'market'], minEra: 1 },
  { name: 'meadHallLonghouse', label: 'Timber Longhouse Mead Hall', style: 'Turf-Roof Longhouse', fn: buildMeadHallLonghouse, structures: ['tavern'], minEra: 1 },
  // Age II
  { name: 'viennaCoffeehouse', label: 'Viennese Grand Coffeehouse', style: 'Mansard Winter-Garden Café', fn: buildViennaCoffeehouse, structures: ['bistro'], minEra: 2 },
  { name: 'irishPubShopfront', label: 'Gilt-Fronted Irish Pub', style: 'Painted Victorian Pub Front', fn: buildIrishPubShopfront, structures: ['tavern'], minEra: 2 },
  { name: 'wineBarBarrelFront', label: 'Barrel-Front Wine Bar', style: 'Cooperage Wine Cellar', fn: buildWineBarBarrelFront, structures: ['taproom', 'cocktail_bar'], minEra: 2 },
  { name: 'longTableBeerHall', label: 'Open Long-Table Beer Hall', style: 'Timber Pavilion Beer Hall', fn: buildLongTableBeerHall, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'speakeasyHiddenDoor', label: 'Barber-Front Speakeasy', style: 'Prohibition Brick Walk-Up', fn: buildSpeakeasyHiddenDoor, structures: ['cocktail_bar', 'tavern'], minEra: 3 },
  { name: 'iceCreamConeSign', label: 'Pastel Ice-Cream Parlour with Cone Sign', style: 'Candy Soda-Fountain Parlour', fn: buildIceCreamConeSign, structures: ['bistro', 'grocer'], minEra: 2 },
  { name: 'jazzCellarClub', label: 'Neon Jazz Cellar Club', style: 'Navy Brick Basement Club', fn: buildJazzCellarClub, structures: ['cocktail_bar', 'taproom'], minEra: 3 },
  { name: 'cornerBodegaWalkup', label: 'Corner Bodega Walk-Up', style: 'Tenement Corner Store', fn: buildCornerBodegaWalkup, structures: ['grocer', 'market'], minEra: 3 },
  { name: 'whiskyDistilleryTavern', label: 'Whisky Distillery Tavern', style: 'Highland Malt-Kiln Distillery', fn: buildWhiskyDistilleryTavern, structures: ['tavern', 'taproom'], minEra: 2 },
  { name: 'sakeKuraTaproom', label: 'Sake Kura Taproom', style: 'Lattice-Wall Storehouse Brewery', fn: buildSakeKuraTaproom, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'crepeKioskPlaza', label: 'Octagonal Crêpe Kiosk Plaza', style: 'Striped-Roof Kiosk Square', fn: buildCrepeKioskPlaza, structures: ['bistro'], minEra: 2 },
  { name: 'ironGlassMarketHall', label: 'Iron-and-Glass Market Hall', style: 'Victorian Barrel-Vault Market', fn: buildIronGlassMarketHall, structures: ['market', 'grocer'], minEra: 3 },
  // Age III
  { name: 'glassBoxKopitiam', label: 'Glass-Box Kopitiam Coffee Shop', style: 'Cantilevered Green-Roof Glass Box', fn: buildGlassBoxKopitiam, structures: ['bistro'], minEra: 4 },
  { name: 'bubbleTeaTower', label: 'Bubble-Tea Tower with Giant Cup', style: 'Pastel Pop Shop Tower', fn: buildBubbleTeaTower, structures: ['bistro'], minEra: 4 },
  { name: 'foodTruckCourt', label: 'Food-Truck Court', style: 'Pop-Up Truck Plaza', fn: buildFoodTruckCourt, structures: ['bistro', 'market'], minEra: 4 },
  { name: 'glassRooftopTerrace', label: 'Rooftop Cocktail Terrace Tower', style: 'Glass Mid-Rise Sky Bar', fn: buildGlassRooftopTerrace, structures: ['cocktail_bar'], minEra: 4 },
  { name: 'tikiBarPalapa', label: 'Thatched Tiki Bar', style: 'Polynesian Palapa Bar', fn: buildTikiBarPalapa, structures: ['cocktail_bar', 'tavern'], minEra: 4 },
  { name: 'foodCoopGreenhouse', label: 'Food Co-op with Greenhouse Roof', style: 'Timber and Glass Community Grocer', fn: buildFoodCoopGreenhouse, structures: ['grocer'], minEra: 5 },
  { name: 'convenienceForecourt', label: 'Convenience Store with Forecourt Canopy', style: 'Roadside Canopy Mini-Mart', fn: buildConvenienceForecourt, structures: ['grocer', 'market'], minEra: 4 },
  { name: 'containerTaproomDeck', label: 'Shipping-Container Taproom', style: 'Stacked Container Beer Bar', fn: buildContainerTaproomDeck, structures: ['taproom'], minEra: 4 },
  { name: 'cortenTaproomShed', label: 'Corten Steel Taproom', style: 'Mono-Pitch Rust-Steel Brewpub', fn: buildCortenTaproomShed, structures: ['taproom'], minEra: 4 },
  { name: 'verticalFarmMarketTower', label: 'Vertical-Farm Market Tower', style: 'Grow-Light Urban Farm', fn: buildVerticalFarmMarketTower, structures: ['market', 'grocer'], minEra: 5 },
  { name: 'darkKitchenDroneHub', label: 'Dark-Kitchen Drone Hub', style: 'Delivery Hub with Landing Pad', fn: buildDarkKitchenDroneHub, structures: ['bistro', 'grocer'], minEra: 5 },
], YARDS);
