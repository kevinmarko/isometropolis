/**
 * 65 looks for nightlife venues, lofts and craft markets. Registered via this file's NIGHT_VENUES2_CATALOG array.
 * Random salt band: 5400-5479.
 *
 * Each type had one look before this file, so every design here keeps the type's idea (a jazz club, an izakaya, a rooftop
 * bar, ...) and changes the building: footprint, roofline and one signature feature. Neon is an accent on real
 * architecture. The small parts (walls, shopfront, signs, festoons) come from prideVenues.ts, never a whole building.
 *
 * Izakaya looks follow real Japanese pub types and town-building forms. Signs are abstract blocks of light, never imitation
 * writing. There are no torii, shrine ropes or other shrine parts; the cedar ball is the sake brewers' trade sign, a custom
 * said to come from Omiwa Shrine. Card rooms cover several playing traditions, each in its own kind of house.
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  FLOOR_H,
  balconyRow,
  barrelRibV,
  car,
  detail,
  lampPost,
  mansard,
  orientedFrame,
  pitchedRoof,
  smokePuffs,
  waterTank,
  windowRows,
  type Lot,
} from '../kit.ts';
import { WARM_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import type { CivicStyleEntry } from '../civicStyleCatalog.ts';
import { bed, crateStack, downpipe, drums, rail, wallKit } from './civicTrim.ts';
import {
  DARK,
  K,
  STEEL,
  WARM,
  Y0,
  arch,
  archWin,
  bandAwning,
  blade,
  bush,
  disc,
  door,
  edge,
  festoon,
  fr,
  glass,
  glassBox,
  lamp,
  letters,
  mk,
  pane,
  patch,
  plant,
  planter,
  pole,
  roofSign,
  shadeTable,
  shopfront,
  sign,
  stack,
  steps,
  table,
  tube,
  walls,
  type C,
  type Rect,
} from './prideVenues.ts';

/**
 * A nightclub lot is always 2x1 along X. When its street is at a short end the lot frame is turned a quarter, which leaves
 * a deep, narrow plot; these designs are drawn wide, so they turn back to the long side (the back one if only that has a
 * street).
 */
function longSide(fn: (lot: Lot) => void): (lot: Lot) => void {
  return (lot) => {
    if (lot.hu >= lot.hv) return fn(lot);
    const street = (y: number): boolean => {
      for (let i = 0; i < lot.w; i++) if (lot.tiles[y]?.[lot.tx + i]?.structure === 'road') return true;
      return false;
    };
    fn({ ...lot, ...orientedFrame(lot, street(lot.ty - 1) && !street(lot.ty + lot.h) ? 2 : 0) });
  };
}

/** Neon colours. */
const N = {
  pink: rgb('#ff4fae'),
  cyan: rgb('#49e4ff'),
  amber: rgb('#ffb238'),
  red: rgb('#ff4a3d'),
  violet: rgb('#a878ff'),
  green: rgb('#5cf59a'),
  blue: rgb('#5b8dff'),
  white: rgb('#fff0cf'),
};
const LANTERN = rgb('#ff5030');
const PAPER = rgb('#ffe2b0');

/* ------------------------------------------------------------------------------------------ */
/* Parts used by several designs in this file                                                  */
/* ------------------------------------------------------------------------------------------ */

/** Paper lantern: a glowing drum with dark caps. */
function lantern(c: C, u: number, y: number, v: number, col: RGB = LANTERN, k = 1): void {
  const { f } = c;
  if (c.on) f.cyl(f.b.e, u, y, v, 0.013 * k, 0.034 * k, col, 7, 0.013 * k, undefined, 2.6);
  else f.cyl(c.s, u, y, v, 0.013 * k, 0.034 * k, shade(col, 0.7), 7);
  f.cyl(c.m, u, y + 0.034 * k, v, 0.009 * k, 0.005 * k, DARK, 6);
}

/** Tag for neon and light panels that must keep their own hue after dark (lower neon tags bleach towards lamplight). */
const HUE = 3.7;

/** Batch and tag for cloth, paint or water that glows softly in its own colour after dark; plain matter with the power off. */
function wash(c: C, e = 3.14): [C['s'], number] {
  return c.on ? [c.f.b.e, e] : [c.s, 0];
}

/** Square canvas canopy, glowing from the lamp under it. */
function canopy(c: C, u: number, y: number, v: number, q: number, h: number, col: RGB, e = 3.12): void {
  const [bat, k] = wash(c, e), top: V3 = [u, y + h, v];
  const p: V3[] = [[u - q, y, v + q], [u + q, y, v + q], [u + q, y, v - q], [u - q, y, v - q]];
  for (let i = 0; i < 4; i++) c.f.tri(bat, p[i], p[(i + 1) % 4], top, shade(col, [1, 0.88, 0.8, 0.94][i]), k);
}

/** Row of bare bulbs along u, for the underside of an eave. */
function bulbs(c: C, u0: number, u1: number, y: number, v: number, n: number, q = 0.014, col: RGB = WARM): void {
  for (let i = 0; i < n; i++) lamp(c, n === 1 ? (u0 + u1) / 2 : u0 + (i / (n - 1)) * (u1 - u0), y, v, q, q, q, col, 2.7);
}

/** Flat shape on a front (side 0) or right (side 1) wall plane, between a and b along the wall. */
function onWall(c: C, side: number, plane: number, a: number, b: number, y0: number, y1: number, col: RGB, e: number, off: number): void {
  const [bat, k] = e > 0 ? wash(c, e) : [c.s, 0];
  if (side === 0) c.f.face(bat, 0, plane, 0, 1, a, b, y0, y1, col, k, off);
  else c.f.face(bat, plane, 0, 1, 0, -b, -a, y0, y1, col, k, off);
}

/** Glazed front of a room in use: panes of uneven brightness between mullions, over a dark sill band. */
function roomGlass(c: C, side: number, plane: number, a0: number, a1: number, y0: number, y1: number, n: number, base: RGB, frame: RGB): void {
  const w = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const a = a0 + i * w + 0.004, b = a + w - 0.008, e = [2.42, 2.28, 2.5, 2.33, 2.22][(i * 3 + side * 2) % 5];
    if (side === 0) pane(c, 0, plane, 0, 1, a, b, y0 + 0.022, y1, base, e);
    else pane(c, plane, 0, 1, 0, -b, -a, y0 + 0.022, y1, base, e);
  }
  onWall(c, side, plane, a0, a1, y0, y0 + 0.0215, shade(base, 0.45), 0, 0.004);
  for (let i = 0; i <= n; i++) {
    const a = a0 + i * w;
    if (side === 0) c.f.rbox(c.m, a - 0.004, plane, a + 0.004, plane + 0.009, y0, y1 - y0, frame);
    else c.f.rbox(c.m, plane, a - 0.004, plane + 0.009, a + 0.004, y0, y1 - y0, frame);
  }
}

/** Old flat roof in use: stair hatch, a row of rooflights, vents and a timber sitting-out deck. Works on one-tile lots too. */
function oldRoof(c: C, r: Rect, y: number, frame: RGB): void {
  const { f, s } = c;
  const W = r[2] - r[0], D = r[3] - r[1], n = 2 * c.sz;
  for (let i = 0; i < n; i++) {
    const u = r[0] + ((i + 0.5) / n) * W, v = r[1] + D * 0.52;
    f.box(s, u, y, v, Math.min(0.16, W / n - 0.04), 0.026, 0.11, frame);
    f.flat(c.g, u - Math.min(0.068, W / n / 2 - 0.032), v - 0.043, u + Math.min(0.068, W / n / 2 - 0.032), v + 0.043, y + 0.029, dayGlassTint(rgb('#86a8b6'), WARM_LIT, c.on, 0.1), c.on ? 0.7 : 0);
  }
  const hu = r[0] + W * (c.sz > 1 ? 0.6 : 0.5), hv = r[1] + D * 0.2;
  f.box(s, hu, y, hv, 0.12, 0.085, 0.09, frame);
  f.box(s, hu, y + 0.085, hv, 0.138, 0.008, 0.108, DARK);
  f.face(s, hu, hv + 0.045, 0, 1, -0.026, 0.026, y + 0.004, y + 0.068, K(c, '#5b6b78'), 0, 0.003);
  lamp(c, hu, y + 0.073, hv + 0.05, 0.016, 0.008, 0.01);
  const du = r[0] + Math.max(0.17, W * 0.18), dv = r[1] + D * 0.82, dw = 0.12, dh = Math.min(0.09, D * 0.13);
  f.rbox(s, du - dw, dv - dh, du + dw, dv + dh, y, 0.009, K(c, '#8f6b48'), { top: K(c, '#c29562') });
  table(c, du - 0.03, y + 0.009, dv);
  planter(c, du + dw - 0.02, y + 0.009, dv, 0.026, dh * 1.6);
  planter(c, du, y, dv - dh - 0.022, dw * 1.7, 0.026);
  for (let i = 0; i < 1 + c.sz; i++) f.cyl(c.m, r[0] + W * (0.68 + (i * 0.22) / c.sz), y, r[1] + D * (0.8 - (i % 2) * 0.07), 0.014, 0.034 + (i % 2) * 0.014, STEEL, 7, 0.018);
}

/** Split shop curtain (noren) hung over a door. */
function noren(c: C, u0: number, u1: number, vf: number, y: number, h: number, col: RGB): void {
  const n = Math.max(3, Math.round((u1 - u0) / 0.034)), w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) c.f.rbox(c.s, u0 + i * w + 0.0015, vf, u0 + (i + 1) * w - 0.0015, vf + 0.006, y - (i % 2) * 0.003, h, shade(col, i % 2 ? 1 : 1.12));
  c.f.rbox(c.m, u0 - 0.008, vf - 0.001, u1 + 0.008, vf + 0.0075, y + h, 0.005, DARK);
}

/** Close-set timber lattice (koshi) in front of a softly lit wall. */
function lattice(c: C, u0: number, u1: number, vf: number, y0: number, y1: number, wood: RGB, e = 2.52, gap = 0.02): void {
  pane(c, 0, vf, 0, 1, u0, u1, y0, y1, rgb('#8a7a62'), e, 0.004);
  const n = Math.max(3, Math.round((u1 - u0) / gap));
  for (let i = 0; i <= n; i++) {
    const u = u0 + (i / n) * (u1 - u0);
    c.f.rbox(c.s, u - 0.0035, vf, u + 0.0035, vf + 0.012, y0, y1 - y0, wood);
  }
  for (const y of [y0 - 0.006, y1]) c.f.rbox(c.s, u0 - 0.006, vf, u1 + 0.006, vf + 0.0145, y, 0.007, wood);
}

/** Single-slope roof from the front eave up to the back (or down, if yb < yf), with real thickness. */
function shed(c: C, r: Rect, yf: number, yb: number, col: RGB, ov = 0.02, th = 0.012): void {
  const { f, s } = c;
  const [u0, v0, u1, v1] = [r[0] - ov, r[1] - ov, r[2] + ov, r[3] + ov];
  const lo = shade(col, 0.8);
  f.quad(s, [u0, yf + th, v1], [u1, yf + th, v1], [u1, yb + th, v0], [u0, yb + th, v0], col);
  f.quad(s, [u0, yb, v0], [u1, yb, v0], [u1, yf, v1], [u0, yf, v1], lo);
  f.quad(s, [u0, yf, v1], [u1, yf, v1], [u1, yf + th, v1], [u0, yf + th, v1], lo);
  f.quad(s, [u1, yb, v0], [u0, yb, v0], [u0, yb + th, v0], [u1, yb + th, v0], lo);
  f.quad(s, [u1, yf, v1], [u1, yb, v0], [u1, yb + th, v0], [u1, yf + th, v1], lo);
  f.quad(s, [u0, yb, v0], [u0, yf, v1], [u0, yf + th, v1], [u0, yb + th, v0], lo);
}

/** Wall wedge that closes the side of a shed roof between a flat wall top and the slope. */
function wedge(c: C, r: Rect, y: number, yb: number, col: RGB): void {
  const { f, s } = c;
  f.tri(s, [r[2], y, r[3]], [r[2], y, r[1]], [r[2], yb, r[1]], col);
  f.tri(s, [r[0], y, r[1]], [r[0], y, r[3]], [r[0], yb, r[1]], col);
  f.quad(s, [r[2], y, r[1]], [r[0], y, r[1]], [r[0], yb, r[1]], [r[2], yb, r[1]], col);
}

/** North-light roof: `n` teeth along v, glazed faces towards the street. `tint` colours the light per tooth. */
function sawtooth(c: C, r: Rect, y: number, n: number, rise: number, roof: RGB, tint?: RGB[], e = 0.7): void {
  const { f, s } = c;
  const [u0, v0, u1, v1] = r;
  const d = (v1 - v0) / n;
  for (let i = 0; i < n; i++) {
    const a = v0 + i * d + 0.002, b = v0 + (i + 1) * d - 0.002;
    f.quad(s, [u1, y, a], [u0, y, a], [u0, y + rise, b], [u1, y + rise, b], shade(roof, i % 2 ? 0.95 : 1.03));
    f.quad(s, [u0, y, b], [u1, y, b], [u1, y + rise, b], [u0, y + rise, b], shade(roof, 0.7));
    f.tri(s, [u1, y, b], [u1, y, a], [u1, y + rise, b], shade(roof, 0.8));
    f.tri(s, [u0, y, a], [u0, y, b], [u0, y + rise, b], shade(roof, 0.8));
    const m = Math.max(2, Math.round((u1 - u0) / 0.16)), w = (u1 - u0) / m;
    for (let k = 0; k < m; k++) {
      const p = u0 + k * w + 0.008, q = p + w - 0.016;
      if (tint) {
        const col = tint[i % tint.length];
        if (c.on) f.face(f.b.e, 0, b, 0, 1, p, q, y + 0.01, y + rise - 0.01, col, 2.55, 0.003);
        else f.face(s, 0, b, 0, 1, p, q, y + 0.01, y + rise - 0.01, shade(col, 0.55), 0, 0.003);
      } else pane(c, 0, b, 0, 1, p, q, y + 0.01, y + rise - 0.01, rgb('#86aabb'), e, 0.003);
    }
  }
}

/** Iron fire escape zigzagging down the front wall. */
function fireEscape(c: C, u: number, vf: number, y0: number, floors: number, fh: number, w = 0.13, col: RGB = DARK): void {
  const { f } = c;
  for (let i = 0; i < floors; i++) {
    const y = y0 + i * fh;
    f.rbox(c.m, u - w / 2, vf + 0.006, u + w / 2, vf + 0.05, y, 0.005, col);
    detail(f, () => {
      f.rbox(c.m, u - w / 2, vf + 0.0465, u + w / 2, vf + 0.05, y + 0.028, 0.004, col);
      for (const q of [-1, 0, 1]) f.box(c.m, u + q * (w / 2 - 0.003), y + 0.005, vf + 0.048, 0.004, 0.024, 0.004, col);
      if (i > 0) emitStrut(f, c.m, [u + (i % 2 ? -1 : 1) * w * 0.36, y - fh + 0.005, vf + 0.03], [u + (i % 2 ? 1 : -1) * w * 0.36, y, vf + 0.03], 0.0045, col);
    });
  }
}

/** Half-drum corner tower on the front right, with ribbon windows. Returns nothing; walls behind stay plain. */
function drum(c: C, u: number, v: number, r: number, y: number, h: number, floors: number, wall: RGB, trim: RGB, glassE = 0.7): void {
  const { f } = c;
  f.cyl(c.s, u, y, v, r, h, wall, 18, r, trim);
  const fh = h / floors;
  for (let i = 0; i < floors; i++) {
    const a = y + i * fh + fh * 0.32, b = y + i * fh + fh * 0.84;
    for (let k = 0; k < 12; k++) {
      const t0 = -Math.PI * 0.42 + (k / 12) * Math.PI * 1.42, t1 = -Math.PI * 0.42 + ((k + 1) / 12) * Math.PI * 1.42;
      const p = (t: number, yy: number): V3 => [u + Math.cos(t) * (r + 0.004), yy, v + Math.sin(t) * (r + 0.004)];
      f.quad(c.g, p(t1, a), p(t0, a), p(t0, b), p(t1, b), dayGlassTint(rgb('#6a879c'), WARM_LIT, c.on, 0.15), c.on ? glassE : 0);
    }
    f.cyl(c.s, u, y + i * fh + fh * 0.88, v, r + 0.01, fh * 0.09, trim, 18);
  }
}

/** Timber bench or box seat. */
function seat(c: C, u: number, v: number, su: number, sv: number, col: RGB, y = Y0): void {
  detail(c.f, () => c.f.box(c.s, u, y, v, su, 0.018, sv, col, { top: shade(col, 1.2) }));
}

/** Stacked bottle crates. */
function crates(c: C, u: number, v: number, n: number, cols: RGB[], y = Y0): void {
  detail(c.f, () => {
    for (let i = 0; i < n; i++) c.f.box(c.s, u + (i % 3) * 0.034, y + Math.floor(i / 3) * 0.0225, v, 0.03, 0.022, 0.026, cols[i % cols.length]);
  });
}

/* ========================================================================================== */
/* JAZZ CLUBS                                                                                  */
/* ========================================================================================== */

/** 1. Harlem-type brownstone: a tall stoop to the parlour floor, and railed steps down to the club in the basement. */
function buildJazzCellar(lot: Lot): void {
  const c = mk(lot, 211, '#aaa498');
  const { f, s } = c;
  const r = fr(c, -0.7, -0.84, 0.7, 0.24);
  const [u0, v0, u1, v1] = r;
  const stone = K(c, '#a56a4c'), trim = K(c, '#d7a27c'), iron = K(c, '#434a55');
  const lift = 0.07;
  f.rbox(s, u0, v0, u1, v1, Y0, lift, shade(stone, 0.86));
  const fl = 3 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0 + lift, fl, { wall: stone, trim, gh: 0.12, bay: 0.17, wFrac: 0.44, winH: 0.068, plinth: null });
  // heavy bracketed cornice
  f.rbox(s, u0 - 0.026, v1 - 0.02, u1 + 0.026, v1 + 0.032, top - 0.006, 0.026, trim, { top: shade(trim, 1.12) });
  for (let i = 0; i < 8 * c.sz; i++) f.box(s, u0 + 0.02 + i * ((u1 - u0 - 0.04) / (8 * c.sz - 1)), top - 0.034, v1 + 0.016, 0.012, 0.028, 0.02, shade(trim, 0.9));
  edge(c, [u0, v0, u1, v1 - 0.022], top, stone, 0.024);
  // basement windows glow behind the area railings
  for (let i = 0; i < 4 * c.sz; i++) {
    const u = u0 + (i + 0.5) * ((u1 - u0) / (4 * c.sz));
    pane(c, 0, v1, 0, 1, u - 0.034, u + 0.034, Y0 + 0.014, Y0 + 0.056, rgb('#6a6f86'), 2.55);
  }
  // the stoop
  const su = u0 + (u1 - u0) * 0.7, sw = 0.075;
  steps(c, su - sw, su + sw, v1, Math.min(0.03, (c.hv - 0.05 - v1) / 7), Y0, 6, lift / 6 + 0.001, [trim], shade(trim, 1.1));
  door(c, su, v1, Y0 + lift + 0.008, 0.06, 0.088, K(c, '#5f2f35'), trim);
  // area with steps down and a sign over the cellar door
  const gv = v1 + 0.13;
  detail(f, () => {
    for (let i = 0; i <= 10; i++) f.box(c.m, u0 + 0.01 + i * ((su - sw - 0.02 - u0) / 10), Y0, gv, 0.004, 0.05, 0.004, iron);
    f.rbox(c.m, u0 + 0.008, gv - 0.003, su - sw - 0.008, gv + 0.003, Y0 + 0.05, 0.005, iron);
    for (const q of [-1, 1]) emitStrut(f, c.m, [su + q * (sw - 0.004), Y0 + 0.05, v1 + 0.17], [su + q * (sw - 0.004), Y0 + lift + 0.05, v1 + 0.01], 0.003, iron);
  });
  f.rbox(s, u0 + 0.03, v1 + 0.005, u0 + 0.03 + (u1 - u0) * 0.36, v1 + 0.09, Y0 + 0.068, 0.01, K(c, '#2f5a7a'), { top: K(c, '#3f7aa0') });
  tube(c, u0 + 0.034, v1 + 0.0905, u0 + 0.026 + (u1 - u0) * 0.36, v1 + 0.0945, Y0 + 0.069, 0.008, N.blue);
  blade(c, u0 + 0.05, v1, Y0 + 0.2, 0.1, 0.24, K(c, '#33405c'), [N.blue, N.amber], 5);
  waterTank(f, u0 + 0.17, v0 + 0.18, top, 0.9);
  plant(c, u1 - 0.18, v0 + 0.16, top);
  oldRoof(c, r, top, trim);
  // party walls run up through the roof between the houses of the row
  for (let i = 1; i < c.sz; i++) f.rbox(s, u0 + (i / c.sz) * (u1 - u0) - 0.009, v0 + 0.016, u0 + (i / c.sz) * (u1 - u0) + 0.009, v1 - 0.04, top - 0.01, 0.034, stone, { top: trim });
  bush(c, c.hu * 0.82, Y0, c.hv * 0.6, 0.07, K(c, '#5c9748'), 0.08);
  lampPost(f, -c.hu * 0.84, c.hv * 0.82, Y0, 0.14, c.on);
}

/** 2. New Orleans corner house: a cast-iron gallery wraps two storeys of the street and side fronts, ferns hanging from it. */
function buildJazzGallery(lot: Lot): void {
  const c = mk(lot, 223, '#b3a48e');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.82, 0.54, 0.42);
  const [u0, v0, u1, v1] = r;
  const wall = K(c, '#e59a6b'), trim = K(c, '#fbf1dc'), iron = K(c, '#2f6a62'), shutter = K(c, '#2f7a68');
  const fl = 2 + (c.sz > 1 ? 1 : 0), fh = 0.125;
  const top = walls(c, r, Y0, fl, { wall, trim, gh: 0.14, fh, bay: 0.16, wFrac: 0.36, winH: 0.084, blind: [0, 1] });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.13, K(c, '#74818c'), { kind: 'hip', overhang: 0.02, trim, dormers: 2, lit: c.lit, seed: c.seed });
  for (const q of [0.14, 0.86]) stack(c, u0 + (u1 - u0) * q, v0 + 0.1, top + 0.03, 0.12, K(c, '#a8553f'), 0.05);
  // gallery on slender posts over the pavement, front and right
  const d = Math.min(0.105, c.hv - v1 - 0.06), du = Math.min(0.105, c.hu - u1 - 0.04);
  const nu = 4 * c.sz + 1, nv = 4 * c.sz;
  for (let k = 0; k < fl; k++) {
    const y = Y0 + 0.14 + k * fh - 0.008;
    if (k < fl - 1 || fl === 2) {
      f.rbox(s, u0, v1, u1 + du, v1 + d, y, 0.009, trim, { top: k === fl - 1 ? iron : K(c, '#b98a5c') });
      f.rbox(s, u1, v0 + 0.1, u1 + du, v1, y, 0.009, trim, { top: k === fl - 1 ? iron : K(c, '#b98a5c') });
    } else {
      f.rbox(s, u0, v1, u1 + du, v1 + d, y, 0.009, trim, { top: iron });
      f.rbox(s, u1, v0 + 0.1, u1 + du, v1, y, 0.009, trim, { top: iron });
    }
    const base = k === 0 ? Y0 : y - fh + 0.009;
    for (let i = 0; i <= nu; i++) f.box(c.m, u0 + 0.006 + i * ((u1 + du - u0 - 0.012) / nu), base, v1 + d - 0.006, 0.007, y - base, 0.007, iron);
    for (let i = 0; i < nv; i++) f.box(c.m, u1 + du - 0.006, base, v0 + 0.106 + i * ((v1 + d - v0 - 0.112) / nv), 0.007, y - base, 0.007, iron);
    if (k === fl - 1) continue;
    // lacework railing: rails with a diamond trellis
    const ry = y + 0.009;
    f.rbox(c.m, u0, v1 + d - 0.008, u1 + du, v1 + d - 0.004, ry + 0.036, 0.005, iron);
    f.rbox(c.m, u1 + du - 0.008, v0 + 0.1, u1 + du - 0.004, v1 + d - 0.008, ry + 0.036, 0.005, iron);
    detail(f, () => {
      const m = 12 * c.sz, w = (u1 + du - u0) / m;
      for (let i = 0; i < m; i++) emitStrut(f, c.m, [u0 + i * w, i % 2 ? ry + 0.036 : ry, v1 + d - 0.006], [u0 + (i + 1) * w, i % 2 ? ry : ry + 0.036, v1 + d - 0.006], 0.0022, iron);
      const m2 = 10 * c.sz, w2 = (v1 + d - v0 - 0.11) / m2;
      for (let i = 0; i < m2; i++) emitStrut(f, c.m, [u1 + du - 0.006, i % 2 ? ry + 0.036 : ry, v0 + 0.1 + i * w2], [u1 + du - 0.006, i % 2 ? ry : ry + 0.036, v0 + 0.1 + (i + 1) * w2], 0.0022, iron);
    });
    // hanging ferns under the upper deck
    for (let i = 0; i < 3 * c.sz; i++) f.ellipsoid(s, u0 + 0.1 + i * ((u1 - u0) / (3 * c.sz)), y - 0.026, v1 + d - 0.03, 0.024, 0.018, 0.024, K(c, '#5f9d48'), 6, 4);
  }
  // full-height French doors with shutters on every floor, lamps hung from the gallery edge, a trumpet-gold hanging sign
  for (let k = 0; k < fl; k++) {
    const y = k === 0 ? Y0 + 0.004 : Y0 + 0.143 + (k - 1) * fh, h = k === 0 ? 0.112 : 0.1;
    for (const [side, plane, a, b, n] of [[0, v1, u0, u1, 3 * c.sz + 1], [1, u1, v0 + 0.08, v1, 3 * c.sz]] as const) {
      const w = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const m = a + (i + 0.5) * w;
        onWall(c, side, plane, m - 0.054, m + 0.054, y, y + h, shutter, 0, 0.003);
        if (side === 0) pane(c, 0, plane, 0, 1, m - 0.031, m + 0.031, y + 0.002, y + h - 0.006, rgb('#6b6a62'), k === 0 ? 2.5 : [2.4, 2.28, 2.45][(i + k) % 3], 0.0055);
        else pane(c, plane, 0, 1, 0, -m - 0.031, -m + 0.031, y + 0.002, y + h - 0.006, rgb('#6b6a62'), k === 0 ? 2.5 : [2.28, 2.45, 2.35][(i + k) % 3], 0.0055);
        const ly = Y0 + 0.1 + k * fh;
        if (side === 0) lamp(c, m, ly, v1 + d - 0.022, 0.017, 0.026, 0.017);
        else lamp(c, u1 + du - 0.022, ly, m, 0.017, 0.026, 0.017);
      }
    }
  }
  sign(c, u0 + (u1 - u0) * 0.3, u0 + (u1 - u0) * 0.7, v1 + d - 0.0035, Y0 + 0.1, 0.034, K(c, '#7a2f45'), N.amber, 8);
  for (let i = 0; i < 2 * c.sz; i++) table(c, u0 + 0.1 + i * 0.24, Y0, v1 + d * 0.5);
  lampPost(f, c.hu - 0.06, c.hv - 0.06, Y0, 0.15, c.on);
}

/** 3. Streamline Moderne supper club: a drum corner, speed lines in neon and a porthole wall under a tall fin. */
function buildJazzStreamline(lot: Lot): void {
  const c = mk(lot, 227, '#b4b2ac');
  const { f, s } = c;
  const r = fr(c, -0.84, -0.8, 0.42, 0.5);
  const [u0, v0, u1, v1] = r;
  const cream = K(c, '#f1e8d3'), teal = K(c, '#3f8f94'), band = K(c, '#d9694f');
  const fl = 2 + (c.sz > 1 ? 1 : 0), H = 0.13 + (fl - 1) * 0.12;
  f.rbox(s, u0, v0, u1, v1, Y0, H, cream, { top: K(c, '#b8c4c0') });
  edge(c, r, Y0 + H, teal, 0.02);
  const rad = 0.36 * c.hu * 1.0, cu = u1 + 0.02, cv = v1 - rad + 0.03;
  drum(c, cu, cv, rad, Y0, H + 0.05, fl, cream, teal, 2.55);
  f.cyl(s, cu, Y0 + H + 0.05, cv, rad * 0.62, 0.05, cream, 16, rad * 0.62, teal);
  tubeRingRound(c, cu, cv, rad + 0.012, Y0 + H + 0.034, N.cyan);
  // speed lines along the front, portholes between them
  for (const y of [Y0 + 0.045, Y0 + H - 0.03]) f.rbox(s, u0 - 0.006, v1, u1 - rad * 0.5, v1 + 0.008, y, 0.01, band);
  tube(c, u0, v1 + 0.004, u1 - rad * 0.55, v1 + 0.0115, Y0 + H - 0.05, 0.007, N.pink);
  const span = u1 - rad * 0.6 - u0;
  for (let i = 0; i < 4 * c.sz; i++) {
    const u = u0 + 0.06 + (i + 0.5) * ((span - 0.12) / (4 * c.sz));
    disc(c, s, u, Y0 + H * 0.62, v1 + 0.003, 0.034, teal, 14);
    disc(c, c.g, u, Y0 + H * 0.62, v1 + 0.0055, 0.026, dayGlassTint(rgb('#6d8799'), WARM_LIT, c.on, 0.15), 14, c.on ? 2.55 : 0);
  }
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1, d, [Y0 + 0.05, Y0 + 0.17], c.seed + d, { bays: 3 * c.sz, wFrac: 0.6, winH: 0.05, col: rgb('#577082'), lit: c.lit, sill: teal });
  door(c, u0 + span * 0.3, v1, Y0, 0.09, 0.085, band, teal);
  // tall fin with stacked light
  const fu = u0 + span * 0.62;
  f.rbox(s, fu - 0.014, v1 - 0.12, fu + 0.014, v1 + 0.06, Y0 + 0.09, H + 0.16, teal, { top: cream });
  for (let i = 0; i < 6; i++) for (const q of [-1, 1]) tube(c, fu + q * 0.0165 - 0.0025, v1 - 0.06, fu + q * 0.0165 + 0.0025, v1 + 0.044, Y0 + H + 0.02 + i * 0.034, 0.014, i % 2 ? N.pink : N.cyan);
  plant(c, u0 + 0.2, v0 + 0.2, Y0 + H);
  for (let i = 0; i < 2 * c.sz; i++) planter(c, u0 + 0.12 + i * 0.26, Y0, c.hv - 0.06, 0.12, 0.03, cream);
}

/** Neon hoop round a drum. */
function tubeRingRound(c: C, u: number, v: number, r: number, y: number, col: RGB, e = 1.2): void {
  if (c.on) c.f.cyl(c.f.b.e, u, y, v, r, 0.009, col, 18, r, undefined, e);
  else c.f.cyl(c.s, u, y, v, r, 0.009, shade(col, 0.6), 18);
}

/** 4. Swing ballroom: a wide lattice-vault dance hall behind a stepped brick front with a marquee. */
function buildSwingBallroom(lot: Lot): void {
  const c = mk(lot, 229, '#a8a094');
  const { f, s } = c;
  const r = fr(c, -0.86, -0.86, 0.86, 0.36);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#c98a55'), cream = K(c, '#f4e7cb'), roof = K(c, '#7f9a94'), maroon = K(c, '#8e3550');
  const H = 0.15, rise = 0.16 + 0.1 * c.sz;
  f.rbox(s, u0, v0, u1, v1, Y0, H, brick);
  f.barrelV(s, u0, u1, v0, v1 - 0.05, Y0 + H, rise, roof, 14, 0, brick);
  for (let i = 0; i <= 3 * c.sz; i++) {
    const v = v0 + 0.03 + i * ((v1 - v0 - 0.15) / (3 * c.sz));
    barrelRibV(f, s, u0, u1, v - 0.01, v + 0.01, Y0 + H, rise, shade(roof, 0.82), 14);
  }
  // roof lantern along the ridge
  f.rbox(s, -0.07, v0 + 0.12, 0.07, v1 - 0.2, Y0 + H + rise - 0.02, 0.06, cream, { top: roof });
  glass(c, 1, 0.07, v0 + 0.14, v1 - 0.22, Y0 + H + rise + 0.004, Y0 + H + rise + 0.032, 4 * c.sz, undefined, cream, 0.7);
  // stepped front
  const W = u1 - u0;
  [[0.5, 0.06], [0.38, 0.14], [0.24, 0.24]].forEach(([w, h], i) => {
    f.rbox(s, -W * w + i * 0.002, v1 - 0.05 - i * 0.003, W * w - i * 0.002, v1 + i * 0.006, Y0, H + h * (0.7 + 0.3 * c.sz), i % 2 ? cream : brick, { top: cream });
  });
  const Ht = H + 0.24 * (0.7 + 0.3 * c.sz), fv = v1 + 0.012;
  for (const q of [-0.13, 0, 0.13]) archWin(c, q * W, Y0 + 0.2, fv, 0.034, Ht - 0.29, cream, rgb('#6a7288'), 0.8);
  tube(c, -W * 0.22, fv + 0.001, W * 0.22, fv + 0.008, Y0 + Ht - 0.03, 0.008, N.amber);
  // marquee
  f.rbox(s, -W * 0.26, v1 + 0.008, W * 0.26, v1 + 0.13, Y0 + 0.115, 0.04, maroon, { top: cream });
  letters(c, -W * 0.23, W * 0.23, v1 + 0.1325, Y0 + 0.122, Y0 + 0.149, N.white, 11);
  for (let i = 0; i < 8 * c.sz; i++) lamp(c, -W * 0.25 + (i + 0.5) * ((W * 0.5) / (8 * c.sz)), Y0 + 0.106, v1 + 0.118, 0.01, 0.008, 0.01);
  glass(c, 0, fv, -W * 0.2, W * 0.2, Y0 + 0.006, Y0 + 0.1, 6, undefined, K(c, '#d8ac50'), 2.55);
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1 - 0.06, d, [Y0 + 0.045], c.seed + d, { bays: 5 * c.sz, wFrac: 0.5, winH: 0.07, col: rgb('#56697b'), lit: c.lit, sill: cream });
  for (const q of [-1, 1]) {
    f.rbox(s, q * W * 0.4 - 0.04, v1 + 0.005, q * W * 0.4 + 0.04, v1 + 0.013, Y0 + 0.03, 0.09, maroon);
    planter(c, q * W * 0.4, Y0, c.hv - 0.07, 0.12, 0.034, cream);
  }
}

/** 5. Loft session rooms: a brick workshop with big steel windows, a sawtooth roof and a zigzag fire escape. */
function buildJazzLoftSessions(lot: Lot): void {
  const c = mk(lot, 233, '#9d9a94');
  const { f, s } = c;
  const r = fr(c, -0.78, -0.86, 0.5, 0.48);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#b5644a'), trim = K(c, '#e6d3b0'), green = K(c, '#3f6f5a');
  const fl = 3;
  const top = walls(c, r, Y0, fl, { wall: brick, trim, gh: 0.13, bay: 0.21, wFrac: 0.76, winH: 0.074, shop: true, cornice: false });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.13, { frame: green, fascia: green, rise: green, door: K(c, '#c7803a'), ink: N.amber, letters: 6, doorI: 1 });
  sawtooth(c, [u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004], top, 3 + c.sz, 0.075, K(c, '#8e9aa2'));
  fireEscape(c, u0 + (u1 - u0) * 0.3, v1, Y0 + 0.138, fl - 1, FLOOR_H, 0.17);
  // painted double bass on the blind side: body, waist, neck, on a warm panel
  const pv = (v0 + v1) / 2, face = u1;
  f.rbox(s, face, pv - 0.13, face + 0.006, pv + 0.13, Y0 + 0.05, top - Y0 - 0.075, K(c, '#e9b44c'));
  const on = (dv: number, y: number, hw: number, hh: number, col: RGB, off: number): void => f.face(s, face, pv + dv, 1, 0, -hw, hw, Y0 + y - hh, Y0 + y + hh, col, 0, off);
  const dark = K(c, '#6a3b2c');
  on(0, 0.115, 0.05, 0.034, dark, 0.008);
  on(0, 0.158, 0.03, 0.016, dark, 0.0095);
  on(0, 0.192, 0.042, 0.022, dark, 0.008);
  on(0, 0.25, 0.008, 0.05, dark, 0.0095);
  on(0.07, 0.24, 0.02, 0.014, K(c, '#2f6f86'), 0.008);
  on(-0.085, 0.2, 0.014, 0.05, K(c, '#c5503f'), 0.008);
  // yard with crates and a covered loading dock
  f.rbox(s, u1 + 0.012, v0 + 0.02, c.hu * 0.9, v0 + 0.22, Y0, 0.035, K(c, '#c6bca8'));
  f.rbox(s, u1 + 0.008, v0 + 0.02, c.hu * 0.92, v0 + 0.26, Y0 + 0.13, 0.009, green);
  for (const v of [v0 + 0.04, v0 + 0.25]) pole(c, c.hu * 0.9, Y0, v, 0.13, DARK, 0.005);
  crates(c, u1 + 0.05, v0 + 0.1, 6, [K(c, '#b98a55'), K(c, '#8f6a48')], Y0 + 0.035);
  blade(c, u1 - 0.03, v1, Y0 + 0.15, 0.09, 0.19, K(c, '#3a4560'), [N.amber, N.pink], 4);
  bush(c, c.hu * 0.8, Y0, c.hv * 0.45, 0.07, K(c, '#619a4a'), 0.07);
  for (let i = 0; i < 2 * c.sz; i++) table(c, u0 + 0.12 + i * 0.22, Y0, c.hv - 0.08);
}

/** 6. A recital club shaped like a concert grand: one straight side, one curved side, and a raised lid over a glass hall. */
function buildGrandPianoClub(lot: Lot): void {
  const c = mk(lot, 239, '#c4c0b8');
  const { f, s } = c;
  const { hu, hv } = c;
  const black = K(c, '#4a5060'), gold = K(c, '#dcb45a'), white = K(c, '#f6f1e4');
  // plan: keyboard at the street, straight left side, S-curve on the right, narrow tail at the back
  const L = -hu * 0.78, R = hu * 0.78, vf = hv * 0.42, vb = -hv * 0.86;
  const pts: [number, number][] = [[L, vf], [R, vf]];
  const m = 9;
  for (let i = 0; i <= m; i++) {
    const t = i / m, k = t * t * (3 - 2 * t);
    pts.push([R - (R - L) * 0.58 * k, vf - 0.1 * hv - (vf - 0.1 * hv - vb - 0.12 * hv) * t]);
  }
  pts.push([L + (R - L) * 0.3, vb], [L + (R - L) * 0.1, vb], [L, vb + 0.1 * hv]);
  const prism = (y: number, h: number, col: RGB, top: RGB | null, bat = s, e = 0, k = 1): void => {
    const cu = (L + R) / 2 - 0.1 * hu, cv = (vf + vb) / 2;
    const q = pts.map(([u, v]) => [cu + (u - cu) * k, cv + (v - cv) * k] as [number, number]);
    for (let i = 0; i < q.length; i++) {
      const [a, b] = q[i], [d, g] = q[(i + 1) % q.length];
      f.quad(bat, [a, y, b], [d, y, g], [d, y + h, g], [a, y + h, b], col, e);
      if (top) f.tri(bat, [cu, y + h, cv], [a, y + h, b], [d, y + h, g], top, e);
    }
  };
  prism(Y0, 0.03, K(c, '#8a8f98'), K(c, '#b9bcc0'), s, 0, 1.02);
  prism(Y0 + 0.03, 0.1, dayGlassTint(rgb('#7c94a4'), WARM_LIT, c.on, 0.15), null, c.g, c.on ? 2.55 : 0, 0.95);
  prism(Y0 + 0.13, 0.085, black, gold);
  tube(c, L + 0.02, vf + 0.001, R - 0.02, vf + 0.007, Y0 + 0.136, 0.007, N.amber);
  // strings over the soundboard
  detail(f, () => {
    for (let i = 0; i < 7; i++) emitStrut(f, c.m, [L + 0.08 + i * 0.09 * hu * 2 * 0.8, Y0 + 0.221, vf - 0.06], [L + 0.08 + i * 0.045 * hu * 2 * 0.6, Y0 + 0.221, vb + 0.16 * hv + i * 0.05 * hv], 0.002, white);
  });
  // the raised lid, hinged on the straight side and held by a prop
  const hy = Y0 + 0.222, rise = 0.3 * (0.75 + 0.25 * c.sz), far = 0.62;
  const lid = pts.map(([u, v]): V3 => {
    const k = (u - L) / (R - L);
    return [L + (u - L) * (1 - far * 0.35), hy + k * rise, v - 0.004];
  });
  const cc: V3 = [0, 0, 0];
  for (const p of lid) for (let i = 0; i < 3; i++) cc[i] += p[i] / lid.length;
  const up = (p: V3, d: number): V3 => [p[0] - d * 0.4, p[1] + d, p[2]];
  for (let i = 0; i < lid.length; i++) {
    const a = lid[i], b = lid[(i + 1) % lid.length];
    f.tri(s, up(cc, 0.012), up(a, 0.012), up(b, 0.012), black);
    f.tri(s, cc, b, a, gold);
    f.quad(s, a, b, up(b, 0.012), up(a, 0.012), gold);
  }
  emitStrut(f, c.m, [R * 0.72, hy - 0.006, -hv * 0.05], [R * 0.56, hy + rise * 0.8, -hv * 0.05], 0.006, gold);
  // keyboard canopy over the doors
  const keys = 14 * c.sz, kw = (R - L - 0.06) / keys;
  f.rbox(s, L + 0.01, vf + 0.001, R - 0.01, vf + 0.13, Y0 + 0.112, 0.014, black);
  for (let i = 0; i < keys; i++) f.rbox(s, L + 0.03 + i * kw + 0.0015, vf + 0.012, L + 0.03 + (i + 1) * kw - 0.0015, vf + 0.126, Y0 + 0.126, 0.009, white);
  for (let i = 1; i < keys; i++) if (![0, 3].includes(i % 7)) f.rbox(s, L + 0.03 + i * kw - kw * 0.28, vf + 0.012, L + 0.03 + i * kw + kw * 0.28, vf + 0.074, Y0 + 0.135, 0.008, black);
  for (const u of [L + 0.03, R - 0.03]) f.cyl(c.m, u, Y0, vf + 0.112, 0.01, 0.112, gold, 8);
  // round stool fountain-bench and planting
  f.cyl(s, 0, Y0, hv * 0.84, 0.05, 0.022, black, 14, 0.05, K(c, '#a8433f'));
  for (const q of [-1, 1]) planter(c, q * hu * 0.6, Y0, hv * 0.86, 0.14, 0.036, white);
  bush(c, hu * 0.74, Y0, -hv * 0.62, 0.085, K(c, '#5b9a4e'), 0.07);
  bush(c, hu * 0.42, Y0, -hv * 0.8, 0.065, K(c, '#74ab54'), 0.05);
}

/** 7. Bandshell garden: a shell stage facing rows of benches under strings of light, with a small bar pavilion. */
function buildBandshellGarden(lot: Lot): void {
  const c = mk(lot, 241, '#8fb765');
  const { f, s } = c;
  const { hu, hv } = c;
  const cream = K(c, '#f5ead2'), coral = K(c, '#e07a5f'), wood = K(c, '#a87850');
  // stage and nested shell ribs, opening towards the street
  const R0 = 0.52 * hu, bv = -hv * 0.75;
  f.cyl(s, 0, Y0, bv + 0.34 * hv, R0 * 1.02, 0.03, wood, 20, R0 * 1.02, K(c, '#cfa06c'));
  const ribs = 5;
  for (let k = 0; k < ribs; k++) {
    const rr = R0 * (0.52 + 0.12 * k), v0 = bv + k * 0.085 * hv, v1 = v0 + 0.085 * hv + 0.012;
    f.barrelV(s, -rr, rr, v0, v1, Y0 + 0.02, rr * 0.92, k % 2 ? cream : coral, 14);
    // inner face of each rib and the ring between ribs
    const n = 14, r2 = rr - 0.012;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI, b = ((i + 1) / n) * Math.PI;
      const p = (t: number, q: number, v: number): V3 => [Math.cos(t) * q, Y0 + 0.02 + Math.sin(t) * q * 0.92, v];
      f.quad(s, p(b, r2, v1), p(b, r2, v0), p(a, r2, v0), p(a, r2, v1), shade(cream, 0.96));
      f.quad(s, p(a, r2, v1), p(a, rr, v1), p(b, rr, v1), p(b, r2, v1), k === ribs - 1 ? K(c, '#dba94a') : cream);
      if (k === 0) f.tri(s, [0, Y0 + 0.02, v0 + 0.004], p(a, r2, v0 + 0.004), p(b, r2, v0 + 0.004), K(c, '#e8b765'));
    }
  }
  const ve = bv + ribs * 0.085 * hv + 0.012, re = R0;
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    lamp(c, Math.cos(a) * re * 0.995, Y0 + 0.02 + Math.sin(a) * re * 0.915, ve + 0.004, 0.012, 0.012, 0.008);
  }
  // piano, stands and stage lip
  f.box(s, -R0 * 0.3, Y0 + 0.03, bv + 0.3 * hv, 0.09, 0.034, 0.06, K(c, '#4a4f5c'));
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(s, R0 * (0.1 + 0.18 * i), Y0 + 0.03, bv + (0.36 - 0.06 * i) * hv, 0.02, 0.03, 0.014, K(c, '#4a4f5c'));
  });
  // paths, benches in curved rows
  patch(c, [-0.05, -hv * 0.1, 0.05, hv - 0.03], '#dcc89c');
  for (let j = 0; j < 2 + c.sz; j++) {
    const v = -hv * 0.02 + j * (hv * 0.62) / (2 + c.sz);
    for (const q of [-1, 1]) f.rbox(s, q > 0 ? 0.075 : -hu * 0.52, v, q > 0 ? hu * 0.52 : -0.075, v + 0.03, Y0, 0.022, K(c, j % 2 ? '#3f8f94' : '#e8b24a'));
  }
  // bar pavilion on the right, festoons overhead
  const b = fr(c, 0.62, -0.1, 0.92, 0.6);
  f.rbox(s, b[0], b[1], b[2], b[3], Y0, 0.04, coral, { top: K(c, '#e8cfa0') });
  for (const u of [b[0] + 0.01, b[2] - 0.01]) for (const v of [b[1] + 0.01, b[3] - 0.01]) f.box(s, u, Y0 + 0.04, v, 0.012, 0.085, 0.012, cream);
  pitchedRoof(f, b[0], b[1], b[2], b[3], Y0 + 0.125, 0.05, K(c, '#3f8f94'), { kind: 'hip', overhang: 0.02, trim: cream });
  tube(c, b[0] - 0.006, b[1] + 0.03, b[0] - 0.001, b[3] - 0.03, Y0 + 0.03, 0.007, N.pink);
  for (const q of [-1, 1]) pole(c, q * hu * 0.58, Y0, hv * 0.66, 0.17, wood, 0.006);
  if (!c.boarded) {
    festoon(c, [-hu * 0.58, Y0 + 0.17, hv * 0.66], [hu * 0.58, Y0 + 0.17, hv * 0.66], 13, 0.04);
    for (const q of [-1, 1]) festoon(c, [q * hu * 0.58, Y0 + 0.17, hv * 0.66], [q * R0 * 0.8, Y0 + 0.02 + R0 * 0.56, ve], 11, 0.03);
  }
  // hedge and gate
  for (const q of [-1, 1]) f.rbox(s, q > 0 ? 0.1 : -hu * 0.92, hv * 0.86, q > 0 ? hu * 0.92 : -0.1, hv * 0.93, Y0, 0.045, K(c, '#4f8f40'), { top: K(c, '#6fae50') });
  for (const q of [-1, 1]) f.box(s, q * 0.085, Y0, hv * 0.895, 0.022, 0.16, 0.022, cream);
  f.rbox(s, -0.12, hv * 0.895 - 0.01, 0.12, hv * 0.895 + 0.01, Y0 + 0.16, 0.036, coral);
  letters(c, -0.1, 0.1, hv * 0.895 + 0.0125, Y0 + 0.166, Y0 + 0.19, N.white, 6);
  f.tree(-hu * 0.78, -hv * 0.62, 0.5, 0.3, false, Y0);
  f.tree(hu * 0.78, -hv * 0.68, 0.46, 0.8, false, Y0);
  f.tree(-hu * 0.8, hv * 0.36, 0.4, 0.5, false, Y0);
}

/** 8. Mississippi Delta blues juke joint: a weatherboard hall on brick piers, tin gable, deep porch and a bottle tree in the yard. */
function buildJukeJoint(lot: Lot): void {
  const c = mk(lot, 251, '#b99a6c');
  const { f, s } = c;
  const { hu, hv } = c;
  const board = K(c, '#6fa3a8'), trim = K(c, '#f3e3bf'), tin = K(c, '#b3b7b4'), rust = K(c, '#b8693f');
  const r = fr(c, -0.62, -0.84, 0.42, 0.24);
  const [u0, v0, u1, v1] = r;
  const lift = 0.032;
  for (let i = 0; i < 4; i++) for (const v of [v0 + 0.03, (v0 + v1) / 2, v1 - 0.03]) f.box(s, u0 + 0.03 + i * ((u1 - u0 - 0.06) / 3), Y0, v, 0.034, lift, 0.034, K(c, '#a4553f'));
  const top = walls(c, r, Y0 + lift, 1, { wall: board, trim, gh: 0.14, bay: 0.2, wFrac: 0.4, winH: 0.056, cornice: false, plinth: null, blind: [0] });
  detail(f, () => {
    // clapboard shadow lines on the two visible sides
    for (let i = 1; i < 7; i++) {
      f.face(s, 0, v1, 0, 1, u0 + 0.004, u1 - 0.004, Y0 + lift + i * 0.02 - 0.0015, Y0 + lift + i * 0.02 + 0.0015, shade(board, 0.75), 0, 0.0015);
    }
  });
  const rt = pitchedRoof(f, u0, v0, u1, v1, top, 0.15, tin, { kind: 'gable', ridgeU: false, overhang: 0.03, trim: rust, gableWall: board });
  stack(c, u0 + 0.12, v0 + 0.14, top + 0.03, 0.12, K(c, '#7d8288'), 0.03, true);
  // porch: deck, posts and a lower tin roof
  const pv = Math.min(v1 + 0.12, hv - 0.12);
  f.rbox(s, u0, v1, u1, pv, Y0, lift, K(c, '#8c6a48'), { top: K(c, '#b88d60') });
  for (let i = 0; i <= 3; i++) f.box(s, u0 + 0.012 + i * ((u1 - u0 - 0.024) / 3), Y0 + lift, pv - 0.014, 0.012, 0.11, 0.012, trim);
  shed(c, [u0, v1 + 0.016, u1, pv], Y0 + lift + 0.11, Y0 + lift + 0.134, rust, 0.012, 0.008);
  bulbs(c, u0 + 0.05, u1 - 0.05, Y0 + lift + 0.086, pv + 0.002, 5 * c.sz + 1, 0.015);
  door(c, (u0 + u1) / 2, v1, Y0 + lift, 0.06, 0.082, K(c, '#c9473c'), trim);
  // the door stands open on the lit room; one or two windows each side
  pane(c, 0, v1, 0, 1, (u0 + u1) / 2 - 0.03, (u0 + u1) / 2 + 0.012, Y0 + lift + 0.004, Y0 + lift + 0.08, rgb('#6a5a48'), 2.55, 0.0115);
  for (const q of c.sz > 1 ? [0.12, 0.3, 0.7, 0.88] : [0.2, 0.8]) pane(c, 0, v1, 0, 1, u0 + (u1 - u0) * q - 0.042, u0 + (u1 - u0) * q + 0.042, Y0 + lift + 0.022, Y0 + lift + 0.086, rgb('#6a6d66'), 2.5);
  // hand-painted sign on the gable, with one neon guitar-pick arrow
  f.rbox(s, u0 + 0.07, v1 + 0.004, u1 - 0.07, v1 + 0.012, top + 0.014, 0.042, trim);
  letters(c, u0 + 0.09, u1 - 0.09, v1 + 0.0145, top + 0.021, top + 0.049, N.red, 8);
  lamp(c, (u0 + u1) / 2, rt - 0.052, v1 + 0.02, 0.022, 0.014, 0.022);
  steps(c, (u0 + u1) / 2 - 0.05, (u0 + u1) / 2 + 0.05, pv, 0.022, Y0, 3, lift / 3 - 0.001, [K(c, '#8c6a48')], K(c, '#b88d60'));
  // Bottle tree: bare branches tipped with glass, most of it blue. The custom has West African roots and was kept up by Black
  // families in the South, the bottles said to catch harmful spirits. So it stands on its own: plain glass, not party lights.
  const bu = hu * 0.7, bv = hv * 0.36;
  f.cyl(s, bu, Y0, bv, 0.015, 0.18, K(c, '#7a5a40'), 6, 0.008);
  const glassCol = ['#2f6fe0', '#3a86ee', '#2f6fe0', '#57b26a', '#2a5fd0', '#e0a83a'].map((h) => K(c, h));
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4, y = Y0 + 0.09 + (i % 3) * 0.042, q = 0.1 - (i % 3) * 0.02;
    const e: V3 = [bu + Math.cos(a) * q, y + 0.05, bv + Math.sin(a) * q];
    emitStrut(f, s, [bu, y, bv], e, 0.004, K(c, '#7a5a40'));
    f.cyl(c.g, e[0], e[1] - 0.004, e[2], 0.009, 0.026, glassCol[i % 6], 6, 0.009, glassCol[i % 6]);
    f.cyl(c.g, e[0], e[1] + 0.022, e[2], 0.004, 0.012, glassCol[i % 6], 5);
  }
  // yard: a parked pickup, a picnic table, washtub and grass
  patch(c, [-hu * 0.94, -hv * 0.94, -hu * 0.68, hv * 0.9], '#93ac5c');
  patch(c, [hu * 0.48, -hv * 0.94, hu * 0.94, hv * 0.05], '#93ac5c');
  car(f, hu * 0.72, -hv * 0.12, false, K(c, '#c25540'), Y0 + 0.003);
  seat(c, hu * 0.7, hv * 0.74, 0.12, 0.05, K(c, '#a87c50'));
  f.tree(hu * 0.72, -hv * 0.66, 0.5, 0.6, false, Y0);
  f.tree(-hu * 0.8, hv * 0.5, 0.42, 0.2, false, Y0);
  // party lights run from the porch to their own pole beside the picnic table
  pole(c, hu * 0.56, Y0, hv * 0.86, 0.19, K(c, '#7a5a40'), 0.006);
  if (!c.boarded) festoon(c, [u1, Y0 + lift + 0.106, pv - 0.014], [hu * 0.56, Y0 + 0.19, hv * 0.86], 11, 0.03);
}

/* ========================================================================================== */
/* IZAKAYA                                                                                     */
/* ========================================================================================== */

/** 9. Standing bars (tachinomi) under an old brick railway arch, each arch a bar of its own. */
function buildArchStandingBars(lot: Lot): void {
  const c = mk(lot, 257, '#93908a');
  const { f, s } = c;
  const { hu, hv } = c;
  const brick = K(c, '#a8583f'), stone = K(c, '#d8c6a4'), wood = K(c, '#8a5f3e');
  const u0 = -hu + 0.03, u1 = hu - 0.03, v0 = -hv * 0.8, v1 = hv * 0.22, H = 0.27;
  f.rbox(s, u0, v0, u1, v1, Y0, H, brick, { top: K(c, '#a39d92') });
  // corbelled parapet, track bed with rails and line posts
  f.rbox(s, u0, v1 - 0.028, u1, v1 + 0.014, Y0 + H, 0.036, brick, { top: stone });
  f.rbox(s, u0, v0 - 0.014, u1, v0 + 0.028, Y0 + H, 0.036, brick, { top: stone });
  f.rbox(s, u0, v1, u1, v1 + 0.02, Y0 + H - 0.02, 0.014, stone);
  const rows = [(v0 * 0.7 + v1 * 0.3), (v0 * 0.3 + v1 * 0.7)];
  for (const tv of rows) {
    for (const q of [-1, 1]) f.rbox(c.m, u0, tv + q * 0.028 - 0.003, u1, tv + q * 0.028 + 0.003, Y0 + H + 0.006, 0.007, STEEL);
    detail(f, () => {
      const n = 14 * c.sz;
      for (let i = 0; i < n; i++) f.box(s, u0 + (i + 0.5) * ((u1 - u0) / n), Y0 + H, tv, 0.02, 0.006, 0.09, K(c, '#7b6a58'));
    });
  }
  for (let i = 0; i < 1 + c.sz; i++) {
    const u = u0 + 0.12 + i * ((u1 - u0 - 0.24) / c.sz);
    pole(c, u, Y0 + H + 0.036, v1 - 0.01, 0.13, STEEL, 0.005);
    f.rbox(c.m, u - 0.003, v0 + 0.02, u + 0.003, v1 - 0.006, Y0 + H + 0.16, 0.006, STEEL);
  }
  // arches: each a lit bar behind a counter
  const n = 3 * c.sz, w = (u1 - u0) / n;
  const curtain = ['#35508a', '#a53d35', '#4c7a5a'];
  for (let i = 0; i < n; i++) {
    const u = u0 + (i + 0.5) * w, hw = w * 0.37;
    arch(c, s, u, Y0, v1 + 0.004, hw + 0.016, 0.11, stone);
    arch(c, c.g, u, Y0 + 0.002, v1 + 0.007, hw, 0.108, dayGlassTint(rgb('#75604c'), WARM_LIT, c.on, 0.15), c.on ? 2.55 : 0);
    // counter, bottle shelf, curtain, lanterns
    f.rbox(s, u - hw, v1 + 0.012, u + hw * 0.4, v1 + 0.05, Y0, 0.042, wood, { top: K(c, '#c99f68') });
    f.rbox(s, u - hw + 0.004, v1 + 0.0085, u + hw - 0.004, v1 + 0.014, Y0 + 0.108, 0.005, wood);
    noren(c, u - hw * 0.8, u + hw * 0.8, v1 + 0.02, Y0 + 0.082, 0.026, K(c, curtain[i % 3]));
    for (const q of [-1, 1]) lantern(c, u + q * (hw + 0.026), Y0 + 0.1, v1 + 0.03);
    // standing barrels in front
    detail(f, () => f.cyl(s, u + hw * 0.5, Y0, v1 + 0.15, 0.024, 0.044, K(c, '#a5743f'), 9, 0.024, K(c, '#d5ab74')));
  }
  crates(c, u0 + 0.03, hv * 0.8, 6, [K(c, '#d8b13a'), K(c, '#c4503c')]);
  crates(c, u1 - 0.1, hv * 0.74, 3, [K(c, '#4f7fa8')]);
  for (let i = 0; i < c.sz; i++) lampPost(f, -hu * 0.3 + i * 0.7, hv * 0.86, Y0, 0.14, c.on);
}

/** 10. Kappo counter house: a quiet single-storey sukiya-style room, cedar lattice, deep tiled eaves and a pocket garden. */
function buildKappoHouse(lot: Lot): void {
  const c = mk(lot, 263, '#a8a59b');
  const { f, s } = c;
  const { hu, hv } = c;
  const plaster = K(c, '#dcc59c'), cedar = K(c, '#8f6444'), tile = K(c, '#66717b');
  const r = fr(c, -0.72, -0.76, 0.62, 0.02);
  const [u0, v0, u1, v1] = r;
  f.rbox(s, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.05, Y0, 0.018, K(c, '#b9b4a8'));
  const y = Y0 + 0.018, H = 0.145;
  f.rbox(s, u0, v0, u1, v1, y, H, plaster);
  const n = 5 * c.sz;
  for (let i = 0; i <= n; i++) f.rbox(s, u0 + i * ((u1 - u0) / n) - 0.005, v1, u0 + i * ((u1 - u0) / n) + 0.005, v1 + 0.007, y, H, cedar);
  for (let i = 0; i <= 3 * c.sz; i++) f.rbox(s, u1, v0 + i * ((v1 - v0) / (3 * c.sz)) - 0.005, u1 + 0.007, v0 + i * ((v1 - v0) / (3 * c.sz)) + 0.005, y, H, cedar);
  lattice(c, u0 + 0.02, u0 + (u1 - u0) * 0.58, v1 + 0.007, y + 0.012, y + 0.104, cedar);
  const du = u0 + (u1 - u0) * 0.76;
  pane(c, 0, v1, 0, 1, du - 0.05, du + 0.05, y + 0.004, y + 0.1, rgb('#cabd9c'), 2.55, 0.009);
  noren(c, du - 0.05, du + 0.05, v1 + 0.014, y + 0.066, 0.034, K(c, '#7f3340'));
  // two roofs: a deep lower eave and a hipped main roof with a pale ridge
  pitchedRoof(f, u0, v0, u1, v1, y + H, 0.12, tile, { kind: 'hip', overhang: 0.032, trim: cedar });
  f.rbox(s, u0 + (v1 - v0) * 0.5 - 0.004, (v0 + v1) / 2 - 0.012, u1 - (v1 - v0) * 0.5 + 0.004, (v0 + v1) / 2 + 0.012, y + H + 0.132, 0.02, K(c, '#8b949c'), { top: K(c, '#c5cacb') });
  shed(c, [u0 + 0.02, v1 + 0.032, u1 - 0.02, v1 + 0.052], y + H - 0.024, y + H - 0.014, shade(tile, 1.12), 0.01, 0.007);
  // paper lanterns under the eave, and low lattice windows down the side
  for (const q of [0.06, 0.32, 0.62, 0.9]) lantern(c, u0 + (u1 - u0) * q, y + 0.072, v1 + 0.046, PAPER, 1.15);
  for (let i = 0; i < 3 * c.sz; i += 2) {
    const v = v0 + (i + 0.5) * ((v1 - v0) / (3 * c.sz));
    pane(c, u1, v, 1, 0, -0.055, 0.055, y + 0.03, y + 0.092, rgb('#8a7a62'), 2.36);
    for (let k = -2; k <= 2; k++) f.rbox(s, u1, v + k * 0.024 - 0.003, u1 + 0.01, v + k * 0.024 + 0.003, y + 0.028, 0.066, cedar);
  }
  // garden: stepping stones, a round basin, bamboo and a clipped pine behind a low bamboo fence
  patch(c, [-hu * 0.92, v1 + 0.13, hu * 0.92, hv * 0.9], '#7f9a5c');
  const p0 = du;
  for (let i = 0; i < 4 + c.sz; i++) f.cyl(s, p0 + (i % 2 ? 0.02 : -0.014), Y0 + 0.002, v1 + 0.15 + i * ((hv * 0.86 - v1 - 0.15) / (4 + c.sz)), 0.026, 0.008, K(c, '#c2c0b6'), 7);
  const gv = hv * 0.86;
  for (const [a, b] of [[-hu * 0.92, p0 - 0.07], [p0 + 0.07, hu * 0.92]]) {
    f.rbox(s, a, gv - 0.004, b, gv + 0.004, Y0 + 0.02, 0.05, K(c, '#c5a765'));
    detail(f, () => {
      for (let i = 0; i <= Math.round((b - a) / 0.05); i++) f.box(s, a + i * ((b - a) / Math.round((b - a) / 0.05)), Y0, gv, 0.007, 0.08, 0.012, K(c, '#a5854a'));
    });
  }
  for (const q of [-1, 1]) f.box(s, p0 + q * 0.066, Y0, gv, 0.014, 0.15, 0.014, cedar);
  shed(c, [p0 - 0.07, gv - 0.03, p0 + 0.07, gv + 0.02], Y0 + 0.15, Y0 + 0.165, tile, 0.012, 0.009);
  lantern(c, p0, Y0 + 0.098, gv + 0.002, PAPER, 1.2);
  // clipped azaleas along the path
  for (const [a, b, q] of [[-0.16, 0.4, 0.045], [-0.24, 0.52, 0.034], [0.15, 0.66, 0.04]]) f.ellipsoid(s, p0 + a, Y0 + q * 0.66, v1 + (gv - v1) * b, q, q * 0.7, q, K(c, '#5f9148'), 8, 4);
  // standing paper lamps (andon)
  for (const q of [-1, 1]) {
    lamp(c, p0 + q * 0.09, Y0 + 0.006, v1 + 0.14, 0.026, 0.044, 0.026, PAPER);
    f.box(s, p0 + q * 0.09, Y0 + 0.05, v1 + 0.14, 0.032, 0.006, 0.032, cedar);
    lamp(c, p0 + q * 0.06, Y0 + 0.005, v1 + (gv - v1) * (q > 0 ? 0.55 : 0.78), 0.018, 0.026, 0.018, PAPER);
  }
  f.cyl(s, -hu * 0.12, Y0, v1 + 0.2, 0.03, 0.03, K(c, '#8d8f8a'), 9, 0.034, K(c, '#6aa7b8'));
  // pine: layered pads on a bent trunk
  const tu = -hu * 0.66, tv = (v1 + gv) / 2 + 0.04;
  f.cyl(s, tu, Y0, tv, 0.012, 0.13, K(c, '#6f4f38'), 6, 0.008);
  for (const [a, b, h, q] of [[0.03, 0.01, 0.075, 0.06], [-0.035, 0.0, 0.105, 0.055], [0.01, -0.01, 0.14, 0.05]]) f.ellipsoid(s, tu + a, Y0 + h, tv + b, q, 0.018, q * 0.9, K(c, '#4d7d48'), 8, 4);
  for (let i = 0; i < 9; i++) {
    const bu = hu * 0.72 + (i % 3) * 0.035, bv = -hv * 0.66 + Math.floor(i / 3) * 0.05;
    f.cyl(s, bu, Y0, bv, 0.004, 0.2 + (i % 4) * 0.02, K(c, '#8fae4e'), 5);
    f.ellipsoid(s, bu, Y0 + 0.2, bv, 0.026, 0.036, 0.026, K(c, i % 2 ? '#86b554' : '#6fa048'), 5, 4);
  }
}

/** 11. Yakitori lane: two rows of tiny grill bars face each other across a narrow alley, smoke rising from the flues. */
function buildYakitoriLane(lot: Lot): void {
  const c = mk(lot, 269, '#8a857c');
  const { f, s } = c;
  const { hu, hv } = c;
  const woods = ['#a0714a', '#7f5a42', '#b68658', '#8c6a52'];
  const roofs = ['#6f7d84', '#8a5a48', '#5f7f78', '#7d7468'];
  const n = 3 * c.sz, v0 = -hv * 0.9, v1 = hv * 0.8, d = (v1 - v0) / n, gap = 0.13;
  patch(c, [-gap, v0, gap, hv - 0.03], '#b5aa96');
  // the grills light the lane floor
  if (c.on) f.flat(f.b.e, -gap * 0.62, v0 + 0.03, gap * 0.62, hv * 0.86, Y0 + 0.006, rgb('#c08a52'), 3.2);
  for (const q of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const a = v0 + i * d + 0.004, b = a + d - 0.008;
      const two = (i + (q > 0 ? 1 : 0)) % 2 === 0, h = two ? 0.225 : 0.13;
      const far = hu * (0.84 + 0.06 * ((i * 3 + (q > 0 ? 1 : 0)) % 2));
      const ua = q > 0 ? gap : -far, ub = q > 0 ? far : -gap;
      const col = K(c, woods[(i * 2 + (q > 0 ? 1 : 0)) % 4]), roof = K(c, roofs[(i + (q > 0 ? 2 : 0)) % 4]);
      f.rbox(s, ua, a, ub, b, Y0, h, col);
      pitchedRoof(f, ua, a, ub, b, Y0 + h, 0.055, roof, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: col, trim: shade(col, 0.8) });
      // alley front: open grill counter with light, eave and lanterns
      const x = q > 0 ? gap : -gap, nu = -q;
      pane(c, x, (a + b) / 2, nu, 0, -(b - a) * 0.38, (b - a) * 0.38, Y0 + 0.036, Y0 + 0.088, rgb('#8a6e52'), 2.55);
      f.rbox(s, Math.min(x, x + nu * 0.03), a + 0.02, Math.max(x, x + nu * 0.03), b - 0.02, Y0, 0.034, shade(col, 0.8), { top: K(c, '#d0a874') });
      f.rbox(s, Math.min(x, x + nu * 0.045), a + 0.01, Math.max(x, x + nu * 0.045), b - 0.01, Y0 + 0.094, 0.006, roof);
      for (const k of [0.25, 0.75]) lantern(c, x + nu * 0.042, Y0 + 0.048, a + (b - a) * k, LANTERN, 1.12);
      if (two) pane(c, x, (a + b) / 2, nu, 0, -(b - a) * 0.17, (b - a) * 0.17, Y0 + 0.145, Y0 + 0.182, rgb('#8a6e52'), 2.2);
      // outer wall windows
      pane(c, q > 0 ? far : -far, (a + b) / 2, q, 0, -(b - a) * 0.14, (b - a) * 0.14, Y0 + 0.052, Y0 + 0.086, rgb('#5a6672'), 0.3);
      // flue with smoke
      const fu = (ua + ub) / 2 + q * 0.06, fv = a + (b - a) * 0.7;
      f.cyl(c.m, fu, Y0 + h + 0.03, fv, 0.013, 0.09, STEEL, 7);
      f.cyl(c.m, fu, Y0 + h + 0.12, fv, 0.02, 0.008, DARK, 7);
      if (c.on && i % 2 === 0) smokePuffs(f, fu, Y0 + h + 0.14, fv, 0.018, 3, rgb('#d8d5cf'), 6, 3);
      // street gable of the front pair
      if (i === n - 1) {
        lattice(c, ua + 0.03, ub - 0.03, b, Y0 + 0.03, Y0 + 0.09, shade(col, 0.7));
        sign(c, ua + 0.05, ub - 0.05, b, Y0 + 0.108, 0.02, shade(col, 0.6), q > 0 ? N.amber : N.red, 4);
      }
    }
  }
  // lantern line across the mouth of the lane, stools along it
  for (const q of [-1, 1]) f.box(s, q * (gap + 0.012), Y0, hv * 0.88, 0.014, 0.19, 0.014, K(c, '#7a4a36'));
  f.rbox(s, -gap - 0.019, hv * 0.88 - 0.005, gap + 0.019, hv * 0.88 + 0.005, Y0 + 0.19, 0.008, K(c, '#7a4a36'));
  for (let i = 0; i < 6; i++) lantern(c, -gap * 0.85 + i * gap * 0.34, Y0 + 0.134, hv * 0.88, i % 2 ? PAPER : LANTERN, 1.36);
  detail(f, () => {
    for (let i = 0; i < 4 * c.sz; i++) f.cyl(s, (i % 2 ? 1 : -1) * 0.048, Y0 + 0.003, v0 + 0.08 + i * ((v1 - v0 - 0.12) / (4 * c.sz)), 0.011, 0.02, K(c, '#c9564a'), 7);
  });
}

/** 12. Sake house in a storehouse (kura): thick white plaster, a dark tiled dado with raised white joints, cedar ball and barrel wall. */
function buildSakeKura(lot: Lot): void {
  const c = mk(lot, 271, '#b3aea2');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f5f1e6'), tile = K(c, '#5e6872'), cedar = K(c, '#93683f');
  const r = fr(c, -0.74, -0.8, 0.26, 0.34);
  const [u0, v0, u1, v1] = r;
  const H = 0.29 + 0.03 * c.sz, dado = 0.12;
  f.rbox(s, u0, v0, u1, v1, Y0, H, white);
  f.rbox(s, u0 - 0.007, v0 - 0.007, u1 + 0.007, v1 + 0.007, Y0, dado, tile, { top: white });
  // raised diagonal joints on the two visible faces
  detail(f, () => {
    const joint = (a: V3, b: V3): void => emitStrut(f, s, a, b, 0.0028, white);
    const nu = Math.round((u1 - u0) / 0.06), nv = Math.round((v1 - v0) / 0.06), wu = (u1 - u0) / nu, wv = (v1 - v0) / nv;
    for (let j = 0; j < 2; j++) {
      const ya = Y0 + 0.006 + j * 0.055, yb = ya + 0.055;
      for (let i = 0; i < nu; i++) {
        const a = u0 + i * wu;
        joint([a, ya, v1 + 0.008], [a + wu, yb, v1 + 0.008]);
        joint([a, yb, v1 + 0.0085], [a + wu, ya, v1 + 0.0085]);
      }
      for (let i = 0; i < nv; i++) {
        const a = v0 + i * wv;
        joint([u1 + 0.008, ya, a], [u1 + 0.008, yb, a + wv]);
        joint([u1 + 0.0085, yb, a], [u1 + 0.0085, ya, a + wv]);
      }
    }
  });
  const rt = pitchedRoof(f, u0, v0, u1, v1, Y0 + H, 0.13, tile, { kind: 'gable', ridgeU: false, overhang: 0.035, gableWall: white, trim: K(c, '#e8e2d2') });
  f.rbox(s, (u0 + u1) / 2 - 0.018, v0 - 0.03, (u0 + u1) / 2 + 0.018, v1 + 0.03, rt - 0.006, 0.022, K(c, '#858e96'), { top: K(c, '#c4c9ca') });
  // small shuttered loft windows with thick plaster frames
  const um = (u0 + u1) / 2;
  for (const y of [Y0 + H - 0.09, Y0 + H + 0.016]) {
    f.rbox(s, um - 0.044, v1, um + 0.044, v1 + 0.014, y - 0.008, 0.066, K(c, '#ddd8ca'));
    pane(c, 0, v1 + 0.014, 0, 1, um - 0.026, um + 0.026, y + 0.004, y + 0.046, rgb('#5c6670'), 0.8, 0.003);
  }
  pane(c, u1, (v0 + v1) / 2, 1, 0, -0.03, 0.03, Y0 + H - 0.09, Y0 + H - 0.045, rgb('#5c6670'), 0.7);
  // deep door with curtain, eave and the cedar ball of a new brewing season
  pane(c, 0, v1 + 0.007, 0, 1, um - 0.06, um + 0.06, Y0 + 0.004, Y0 + 0.1, rgb('#8a7352'), 2.55);
  noren(c, um - 0.066, um + 0.066, v1 + 0.016, Y0 + 0.066, 0.036, K(c, '#33508a'));
  shed(c, [um - 0.13, v1 + 0.02, um + 0.13, v1 + 0.075], Y0 + 0.136, Y0 + 0.158, tile, 0.01, 0.009);
  pole(c, um + 0.1, Y0 + 0.118, v1 + 0.062, 0.018, DARK, 0.002);
  f.ellipsoid(s, um + 0.1, Y0 + 0.094, v1 + 0.062, 0.028, 0.028, 0.028, K(c, '#7c8a4c'), 9, 6);
  // tasting room wing: low roof, lattice front
  const w: Rect = [u1 + 0.02, v0 + 0.1, hu * 0.88, v1 - 0.06];
  f.rbox(s, w[0], w[1], w[2], w[3], Y0, 0.11, K(c, '#e4d3ac'));
  lattice(c, w[0] + 0.02, w[2] - 0.02, w[3], Y0 + 0.02, Y0 + 0.092, cedar);
  pitchedRoof(f, w[0], w[1], w[2], w[3], Y0 + 0.11, 0.075, tile, { kind: 'gable', ridgeU: true, overhang: 0.022, gableWall: K(c, '#e4d3ac'), trim: cedar });
  // wall of straw-wrapped barrels on a stand
  const bn = 3 * c.sz;
  f.rbox(s, w[0] + 0.02, w[3] + 0.09, w[0] + 0.02 + bn * 0.064, w[3] + 0.15, Y0, 0.012, cedar);
  for (let k = 0; k < 2; k++) for (let i = 0; i < bn - k; i++) {
    const bu = w[0] + 0.052 + (i + k * 0.5) * 0.064, by = Y0 + 0.012 + k * 0.052;
    f.cyl(s, bu, by, w[3] + 0.12, 0.028, 0.05, K(c, '#efe4c6'), 10, 0.028, K(c, '#d8b878'));
    f.cyl(s, bu, by + 0.018, w[3] + 0.12, 0.0295, 0.012, K(c, ['#c1463a', '#3b67a6', '#3f8a5c'][(i + k) % 3]), 10);
  }
  for (const q of [-1, 1]) lamp(c, um + q * 0.12, Y0, v1 + 0.12, 0.028, 0.05, 0.028, PAPER);
  bush(c, -hu * 0.82, Y0, hv * 0.72, 0.06, K(c, '#5f9048'));
  bush(c, hu * 0.76, Y0, -hv * 0.74, 0.08, K(c, '#c9603c'), 0.07);
}

/** 13. Harbour seafood izakaya: a corrugated fish shed with glowing live tanks, glass floats and crate tables outside. */
function buildHarbourIzakaya(lot: Lot): void {
  const c = mk(lot, 277, '#9aa09e');
  const { f, s } = c;
  const { hu, hv } = c;
  const tin = K(c, '#7fa6b4'), roof = K(c, '#4f7f93'), wood = K(c, '#a37a50'), red = K(c, '#c44a38');
  const r = fr(c, -0.86, -0.84, 0.7, 0.14);
  const [u0, v0, u1, v1] = r;
  const H = 0.17;
  f.rbox(s, u0, v0, u1, v1, Y0, H, tin);
  detail(f, () => {
    for (let i = 0; i < 16 * c.sz; i++) f.rbox(s, u0 + (i + 0.5) * ((u1 - u0) / (16 * c.sz)) - 0.003, v1, u0 + (i + 0.5) * ((u1 - u0) / (16 * c.sz)) + 0.003, v1 + 0.0035, Y0 + 0.115, H - 0.116, shade(tin, 1.14));
  });
  const yb = Y0 + H + 0.12;
  wedge(c, r, Y0 + H, yb, tin);
  shed(c, r, Y0 + H, yb, roof, 0.03, 0.012);
  detail(f, () => {
    for (let i = 1; i < 8 * c.sz; i++) {
      const u = u0 + i * ((u1 - u0) / (8 * c.sz));
      emitStrut(f, s, [u, Y0 + H + 0.012 - 0.03, v1 + 0.03 + 0.0], [u, yb + 0.012, v0 - 0.03], 0.003, shade(roof, 1.2));
    }
  });
  // open front: live tanks on the left, bar on the right
  pane(c, 0, v1, 0, 1, u0 + 0.03, u1 - 0.03, Y0 + 0.012, Y0 + 0.108, rgb('#7e7464'), 2.55);
  const nt = 2 * c.sz, tw = ((u1 - u0) * 0.46) / nt;
  for (let i = 0; i < nt; i++) {
    const a = u0 + 0.03 + i * tw;
    f.rbox(s, a, v1 + 0.008, a + tw - 0.012, v1 + 0.082, Y0, 0.026, K(c, '#8b9498'));
    if (c.on) f.rbox(f.b.e, a + 0.003, v1 + 0.011, a + tw - 0.015, v1 + 0.079, Y0 + 0.026, 0.046, rgb('#4fc8dc'), { e: 2.55 });
    else f.rbox(c.g, a + 0.003, v1 + 0.011, a + tw - 0.015, v1 + 0.079, Y0 + 0.026, 0.046, K(c, '#4a8a99'));
    f.rbox(s, a, v1 + 0.008, a + tw - 0.012, v1 + 0.082, Y0 + 0.072, 0.006, K(c, '#8b9498'));
    detail(f, () => {
      for (let k = 0; k < 3; k++) f.ellipsoid(s, a + tw * (0.2 + 0.24 * k), Y0 + 0.038 + (k % 2) * 0.016, v1 + 0.081, 0.012, 0.005, 0.0025, K(c, k % 2 ? '#e8703f' : '#f0ede2'), 6, 4);
    });
  }
  const cu = u0 + (u1 - u0) * 0.56;
  f.rbox(s, cu, v1 + 0.02, u1 - 0.03, v1 + 0.06, Y0, 0.044, wood, { top: K(c, '#d8b27e') });
  noren(c, cu + 0.02, u1 - 0.06, v1 + 0.03, Y0 + 0.088, 0.03, K(c, '#2f6fa0'));
  // big carved fish above the eave
  const fy = Y0 + H + 0.1, fu = u0 + (u1 - u0) * 0.4, fk = 0.75 + 0.25 * c.sz;
  for (const q of [-1, 1]) f.box(c.m, fu + q * 0.09 * fk, Y0 + H - 0.01, v1 - 0.02, 0.008, 0.11, 0.008, DARK);
  f.ellipsoid(s, fu, fy + 0.03 * fk, v1 - 0.018, 0.15 * fk, 0.05 * fk, 0.022, red, 14, 8);
  f.ellipsoid(s, fu, fy + 0.018 * fk, v1 - 0.014, 0.13 * fk, 0.032 * fk, 0.024, K(c, '#f4e6cc'), 14, 8);
  for (const q of [1, -1]) {
    const A: V3 = [fu + 0.13 * fk, fy + 0.03 * fk, v1 - 0.018], B: V3 = [fu + 0.21 * fk, fy + 0.085 * fk, v1 - 0.018], D: V3 = [fu + 0.21 * fk, fy - 0.022 * fk, v1 - 0.018];
    if (q > 0) f.tri(s, A, D, B, red);
    else f.tri(s, A, B, D, red);
  }
  lamp(c, fu - 0.1 * fk, fy + 0.034 * fk, v1 + 0.004, 0.012, 0.012, 0.006, N.white);
  // glass floats in nets hung from the eave, lanterns
  for (let i = 0; i < 4 * c.sz; i++) lamp(c, cu + 0.02 + i * ((u1 - cu - 0.06) / (4 * c.sz)), Y0 + 0.128, v1 + 0.04, 0.022, 0.022, 0.022, i % 2 ? rgb('#7fe0c8') : LANTERN);
  // crate tables on the quay, ice boxes, a coil of rope
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = -hu * 0.62 + i * ((hu * 1.3) / (3 * c.sz)), v = hv * 0.62 + (i % 2) * 0.08;
    f.box(s, u, Y0, v, 0.06, 0.034, 0.05, K(c, i % 2 ? '#d8b13a' : '#3f78a8'), { top: K(c, '#e6cfa0') });
    for (const q of [-1, 1]) seat(c, u + q * 0.054, v, 0.024, 0.024, K(c, '#d5653f'));
  }
  for (let i = 0; i < 4; i++) f.box(s, hu * 0.82, Y0 + (i % 2) * 0.03, -hv * 0.5 + Math.floor(i / 2) * 0.09, 0.07, 0.028, 0.07, K(c, '#eef2f2'));
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(s, hu * 0.82, Y0 + i * 0.009, hv * 0.16, 0.03 - i * 0.003, 0.009, K(c, '#cfa95e'), 10);
  });
}

/** 14. Kyoto-type townhouse (machiya) turned pub: a low lattice front, a court garden behind it and a taller rear house. */
function buildMachiyaIzakaya(lot: Lot): void {
  const c = mk(lot, 281, '#a39e94');
  const { f, s } = c;
  const { hu, hv } = c;
  const wood = K(c, '#80583f'), clay = K(c, '#c9a878'), tile = K(c, '#6a757e');
  const u0 = -hu * 0.76, u1 = hu * 0.76;
  // front house, ridge along the street
  const a: Rect = [u0, hv * 0.06, u1, hv * 0.56], H = 0.19;
  f.rbox(s, a[0], a[1], a[2], a[3], Y0, H, clay);
  const du = u0 + (u1 - u0) * 0.68;
  lattice(c, u0 + 0.02, du - 0.07, a[3], Y0 + 0.016, Y0 + 0.098, wood, 2.52, 0.016);
  pane(c, 0, a[3], 0, 1, du - 0.05, du + 0.05, Y0 + 0.003, Y0 + 0.098, rgb('#a0855f'), 2.55);
  noren(c, du - 0.054, du + 0.054, a[3] + 0.01, Y0 + 0.056, 0.044, K(c, '#a8602f'));
  lattice(c, du + 0.07, u1 - 0.02, a[3], Y0 + 0.016, Y0 + 0.098, wood, 2.52, 0.016);
  shed(c, [u0, a[3] + 0.012, u1, a[3] + 0.07], Y0 + 0.108, Y0 + 0.13, tile, 0.012, 0.008);
  // low upper storey with slotted clay windows
  for (let k = 0; k < 2 * c.sz; k++) {
    const m = u0 + (k + 0.5) * ((u1 - u0) / (2 * c.sz)), w = (u1 - u0) / (2 * c.sz) * 0.36;
    pane(c, 0, a[3], 0, 1, m - w, m + w, Y0 + 0.142, Y0 + 0.176, rgb('#5e564c'), 0.8);
    for (let i = 0; i <= 7; i++) f.rbox(s, m - w + i * ((2 * w) / 7) - 0.006, a[3], m - w + i * ((2 * w) / 7) + 0.006, a[3] + 0.007, Y0 + 0.14, 0.038, K(c, '#e2cfa6'));
  }
  pitchedRoof(f, a[0], a[1], a[2], a[3], Y0 + H, 0.095, tile, { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: clay, trim: wood });
  // rear house, taller, and a side passage that closes the court
  const b: Rect = [u0, -hv * 0.86, u1, -hv * 0.4], H2 = 0.27;
  f.rbox(s, b[0], b[1], b[2], b[3], Y0, H2, K(c, '#ead9b4'));
  for (const d of [0, 1, 3]) windowRows(f, b[0], b[1], b[2], b[3], d, [Y0 + 0.04, Y0 + 0.17], c.seed + d, { bays: d === 0 ? 4 * c.sz : 2, wFrac: 0.6, winH: 0.06, col: rgb('#65665f'), lit: c.lit, mullion: wood, sill: wood });
  pitchedRoof(f, b[0], b[1], b[2], b[3], Y0 + H2, 0.11, shade(tile, 1.08), { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: K(c, '#ead9b4'), trim: wood });
  const p: Rect = [u0, b[3], u0 + 0.12, a[1]];
  f.rbox(s, p[0] + 0.003, p[1], p[2], p[3], Y0, 0.11, clay);
  shed(c, [p[0] + 0.01, p[1] + 0.03, p[2], p[3] - 0.03], Y0 + 0.11, Y0 + 0.118, tile, 0.008, 0.008);
  // the court: moss, stones, a maple and a paper lamp
  patch(c, [p[2], b[3], u1, a[1]], '#7f9d58');
  bush(c, u1 - 0.12, Y0, (b[3] + a[1]) / 2, 0.075, K(c, '#c9583a'), 0.12);
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.cyl(s, p[2] + 0.05 + i * 0.05, Y0 + 0.002, (b[3] + a[1]) / 2 + (i % 2) * 0.03 - 0.015, 0.018, 0.007, K(c, '#bdbcb2'), 7);
  });
  lamp(c, p[2] + 0.05, Y0, a[1] - 0.05, 0.026, 0.044, 0.026, PAPER);
  // street edge: lantern by the door, curved bamboo guard, bench, bicycle-width of paving
  lantern(c, du + 0.062, Y0 + 0.054, a[3] + 0.05, PAPER, 1.1);
  lantern(c, du - 0.062, Y0 + 0.054, a[3] + 0.05, PAPER, 1.1);
  detail(f, () => {
    for (let i = 0; i < 12 * c.sz; i++) {
      const u = u0 + 0.02 + i * ((du - 0.09 - u0) / (12 * c.sz));
      emitStrut(f, s, [u, Y0, a[3] + 0.06], [u, Y0 + 0.05, a[3] + 0.018], 0.0025, K(c, '#c8a862'));
    }
  });
  seat(c, u1 - 0.12, a[3] + 0.13, 0.12, 0.03, K(c, '#b0835a'));
  planter(c, -hu * 0.6, Y0, hv * 0.84, 0.1, 0.034, K(c, '#7e8a90'));
}

/** 15. Pencil building of izakaya: five tiny pubs stacked on a sliver of land, an outside stair and one lit sign box per floor. */
function buildPencilIzakaya(lot: Lot): void {
  const c = mk(lot, 283, '#a2a19c');
  const { f, s } = c;
  const { hu, hv } = c;
  const tileW = K(c, '#d8cbb2'), dark = K(c, '#59616c');
  const r = fr(c, -0.5, -0.78, 0.3, 0.44);
  const [u0, v0, u1, v1] = r;
  const fl = 5 + (c.sz > 1 ? 2 : 0), fh = 0.1;
  const H = 0.12 + (fl - 1) * fh;
  f.rbox(s, u0, v0, u1, v1, Y0, H, tileW, { top: K(c, '#a7aeb0') });
  edge(c, r, Y0 + H, tileW, 0.024);
  const tones = [N.red, N.amber, N.white, N.green, N.cyan, N.pink, N.amber];
  for (let i = 0; i < fl; i++) {
    const y = Y0 + (i === 0 ? 0 : 0.12 + (i - 1) * fh), h = i === 0 ? 0.12 : fh;
    f.rbox(s, u0 - 0.005, v1, u1 + 0.005, v1 + 0.012, y + h - 0.02, 0.016, dark);
    if (i % 2 === 0) lattice(c, u0 + 0.02, u1 - 0.07, v1, y + 0.022, y + h - 0.028, K(c, '#8f6844'), i === 0 ? 2.55 : 0.8);
    else glass(c, 0, v1, u0 + 0.02, u1 - 0.07, y + 0.02, y + h - 0.026, 3 * c.sz, rgb('#6b7a82'), dark, 0.8);
    // sign box per floor on the corner, stacked in a column
    f.rbox(s, u1 + 0.01, v1 - 0.012, u1 + 0.064, v1 + 0.022, y + 0.022 + (i === 0 ? 0.034 : 0), h - 0.036 - (i === 0 ? 0.034 : 0), dark);
    const y0 = y + 0.028 + (i === 0 ? 0.034 : 0), hh = h - 0.048 - (i === 0 ? 0.034 : 0);
    tube(c, u1 + 0.015, v1 + 0.0225, u1 + 0.059, v1 + 0.0265, y0, hh, tones[i]);
    tube(c, u1 + 0.0645, v1 - 0.008, u1 + 0.0685, v1 + 0.018, y0, hh, tones[i]);
    windowRows(f, u0, v0, u1, v1, 3, [y + 0.035], c.seed + i, { bays: 3 * c.sz, wFrac: 0.4, winH: 0.04, col: rgb('#5d6a76'), lit: c.lit });
  }
  // outside stair on the right: landings and diagonal flights
  const su0 = u1 + 0.004, su1 = Math.min(u1 + 0.17, hu - 0.05), sv0 = v0 + 0.05, sv1 = v1 - 0.1;
  for (let i = 1; i < fl; i++) {
    const y = Y0 + 0.12 + (i - 1) * fh, end = i % 2 === 0;
    f.rbox(c.m, su0, end ? sv0 : sv1 - 0.08, su1, end ? sv0 + 0.08 : sv1, y - 0.006, 0.006, STEEL);
    const a: V3 = [(su0 + su1) / 2, y - (i === 1 ? 0.12 : fh), end ? sv1 - 0.08 : sv0 + 0.08], b: V3 = [(su0 + su1) / 2, y, end ? sv0 + 0.08 : sv1 - 0.08];
    f.quad(s, [su0 + 0.02, a[1], a[2]], [su1 - 0.01, a[1], a[2]], [su1 - 0.01, b[1], b[2]], [su0 + 0.02, b[1], b[2]], shade(dark, 1.3));
    f.quad(s, [su0 + 0.02, b[1], b[2]], [su1 - 0.01, b[1], b[2]], [su1 - 0.01, a[1], a[2]], [su0 + 0.02, a[1], a[2]], shade(dark, 1.3));
    emitStrut(f, c.m, [su1 - 0.008, a[1] + 0.034, a[2]], [su1 - 0.008, b[1] + 0.034, b[2]], 0.003, K(c, '#c8543e'));
    f.rbox(c.m, su1 - 0.01, end ? sv0 : sv1 - 0.08, su1 - 0.005, end ? sv0 + 0.08 : sv1, y + 0.03, 0.005, K(c, '#c8543e'));
  }
  for (const v of [sv0 + 0.004, sv1 - 0.004]) f.box(c.m, su1 - 0.0075, Y0, v, 0.008, 0.12 + (fl - 2) * fh + 0.034, 0.008, STEEL);
  // rooftop: tank, air units, a lantern string
  waterTank(f, u0 + 0.1, v0 + 0.13, Y0 + H, 0.85);
  plant(c, u1 - 0.12, v0 + 0.3, Y0 + H, 0.9);
  for (let i = 0; i < 3; i++) lantern(c, u0 + 0.05 + i * ((u1 - u0 - 0.1) / 2), Y0 + 0.066, v1 + 0.036);
  noren(c, u0 + 0.05, u1 - 0.1, v1 + 0.016, Y0 + 0.066, 0.028, K(c, '#9e3b34'));
  // neighbouring low bar on the left gives the sliver its scale
  const w: Rect = [-hu * 0.9, v0 + 0.06, u0 - 0.012, v1 - 0.05];
  f.rbox(s, w[0], w[1], w[2], w[3], Y0, 0.11, K(c, '#8c6548'));
  shed(c, w, Y0 + 0.11, Y0 + 0.15, K(c, '#5f8a8c'), 0.012, 0.01);
  wedge(c, w, Y0 + 0.11, Y0 + 0.15, K(c, '#8c6548'));
  pane(c, 0, w[3], 0, 1, w[0] + 0.02, w[2] - 0.02, Y0 + 0.03, Y0 + 0.09, rgb('#8d7656'), 2.55);
  crates(c, w[0] + 0.04, w[3] + 0.06, 6, [K(c, '#d8b13a'), K(c, '#c4503c')]);
  for (let i = 0; i < 2 * c.sz; i++) table(c, -hu * 0.4 + i * 0.26, Y0, hv * 0.8, K(c, '#e2c79a'), K(c, '#c9564a'));
}

const PASS_1: CivicStyleEntry[] = [
  { id: 'jazz_brownstone_cellar', label: 'Brownstone Cellar Jazz Room', style: 'Brownstone row house', fn: buildJazzCellar, structure: 'jazz_club', minEra: 2 },
  { id: 'jazz_iron_gallery', label: 'Iron Gallery Jazz House', style: 'New Orleans cast-iron gallery house', fn: buildJazzGallery, structure: 'jazz_club', minEra: 2 },
  { id: 'jazz_streamline_supper', label: 'Porthole Supper Club', style: 'Streamline Moderne', fn: buildJazzStreamline, structure: 'jazz_club', minEra: 2 },
  { id: 'jazz_swing_ballroom', label: 'Swing Ballroom', style: 'Vaulted dance hall with a stepped brick front', fn: buildSwingBallroom, structure: 'jazz_club', minEra: 2 },
  { id: 'jazz_loft_sessions', label: 'Loft Session Rooms', style: 'Brick workshop with a sawtooth roof', fn: buildJazzLoftSessions, structure: 'jazz_club', minEra: 3 },
  { id: 'jazz_grand_piano', label: 'Raised Lid Recital Club', style: 'Contemporary, shaped like a concert grand', fn: buildGrandPianoClub, structure: 'jazz_club', minEra: 4 },
  { id: 'jazz_bandshell_garden', label: 'Bandshell Jazz Garden', style: 'Garden bandshell', fn: buildBandshellGarden, structure: 'jazz_club', minEra: 2 },
  { id: 'jazz_delta_juke', label: 'Tin Roof Juke Joint', style: 'Mississippi Delta blues juke joint', fn: buildJukeJoint, structure: 'jazz_club', minEra: 2 },
  { id: 'izakaya_arch_standing', label: 'Railway Arch Standing Bars', style: 'Tachinomi bars under a brick viaduct', fn: buildArchStandingBars, structure: 'izakaya_alley', minEra: 2 },
  { id: 'izakaya_kappo_counter', label: 'Kappo Counter House', style: 'Sukiya-style restaurant with a pocket garden', fn: buildKappoHouse, structure: 'izakaya_alley', minEra: 2 },
  { id: 'izakaya_yakitori_lane', label: 'Yakitori Smoke Lane', style: 'Post-war yokocho of grill bars', fn: buildYakitoriLane, structure: 'izakaya_alley', minEra: 2 },
  { id: 'izakaya_sake_kura', label: 'Cedar Ball Sake House', style: 'Kura storehouse with a namako tile dado', fn: buildSakeKura, structure: 'izakaya_alley', minEra: 2 },
  { id: 'izakaya_harbour_tanks', label: 'Harbour Seafood Izakaya', style: 'Quayside fish shed with live tanks', fn: buildHarbourIzakaya, structure: 'izakaya_alley', minEra: 2 },
  { id: 'izakaya_machiya', label: 'Lattice Townhouse Izakaya', style: 'Kyoto machiya with a court garden', fn: buildMachiyaIzakaya, structure: 'izakaya_alley', minEra: 2 },
  { id: 'izakaya_pencil_stack', label: 'Pencil Building Izakaya Stack', style: 'Tokyo multi-tenant pencil building', fn: buildPencilIzakaya, structure: 'izakaya_alley', minEra: 3 },
];

/** Extruded outline (convex or star-shaped round its centre), points counter-clockwise seen from above with +v towards you. */
function prism(c: C, pts: [number, number][], y: number, h: number, col: RGB, top?: RGB, bat = c.s, e = 0): void {
  const { f } = c;
  let mu = 0, mv = 0;
  for (const [a, b] of pts) {
    mu += a / pts.length;
    mv += b / pts.length;
  }
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = pts[i], [d, g] = pts[(i + 1) % pts.length];
    f.quad(bat, [a, y, b], [d, y, g], [d, y + h, g], [a, y + h, b], col, e);
    if (top) f.tri(c.s, [mu, y + h, mv], [a, y + h, b], [d, y + h, g], top);
  }
}

/** Palm tree. */
function palm(c: C, u: number, v: number, y: number, h: number, k = 1): void {
  const { f, s } = c;
  f.cyl(s, u, y, v, 0.009 * k, h, K(c, '#a07c52'), 6, 0.006 * k);
  const leaf = K(c, '#5fa348');
  for (let i = 0; i < 7; i++) {
    const a = i * 0.898, dx = Math.cos(a), dz = Math.sin(a), q = 0.075 * k;
    const o: V3 = [u, y + h, v], m1: V3 = [u + dx * q * 0.55 - dz * 0.014 * k, y + h + 0.016 * k, v + dz * q * 0.55 + dx * 0.014 * k], m2: V3 = [u + dx * q * 0.55 + dz * 0.014 * k, y + h + 0.016 * k, v + dz * q * 0.55 - dx * 0.014 * k], t: V3 = [u + dx * q, y + h - 0.02 * k, v + dz * q];
    f.quad(s, o, m1, t, m2, leaf);
    f.quad(s, o, m2, t, m1, shade(leaf, 0.8));
  }
}

/** Glass balustrade on up to four sides of a deck (0 front, 1 right, 2 back, 3 left). */
function balustrade(c: C, r: Rect, y: number, sides: number[] = [0, 1, 3], h = 0.036): void {
  const { f } = c;
  const [u0, v0, u1, v1] = r, gl = K(c, '#a5c8d4'), th = 0.005;
  if (sides.includes(0)) f.rbox(c.g, u0, v1 - th, u1, v1, y, h, gl);
  if (sides.includes(2)) f.rbox(c.g, u0, v0, u1, v0 + th, y, h, gl);
  if (sides.includes(1)) f.rbox(c.g, u1 - th, v0 + th, u1, v1 - th, y, h, gl);
  if (sides.includes(3)) f.rbox(c.g, u0, v0 + th, u0 + th, v1 - th, y, h, gl);
}

/** Bar counter with a lit front edge. */
function bar(c: C, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, glow: RGB): void {
  c.f.rbox(c.s, u0, v0, u1, v1, y, 0.032, col, { top: K(c, '#ecd6ac') });
  tube(c, u0 + 0.006, v1 + 0.0005, u1 - 0.006, v1 + 0.005, y + 0.012, 0.007, glow);
}

/** Playing-card suit facing +v: 0 spade, 1 heart, 2 diamond, 3 club. */
function suit(c: C, u: number, y: number, v: number, q: number, kind: number, col: RGB, e = 0): void {
  const { f } = c;
  const bat = e > 0 ? f.b.e : c.s;
  if (kind === 2) {
    f.quad(bat, [u, y - q, v], [u + q * 0.72, y, v], [u, y + q, v], [u - q * 0.72, y, v], col, e);
    return;
  }
  if (kind === 1) {
    f.tri(bat, [u - q * 0.86, y + q * 0.2, v], [u, y - q, v], [u + q * 0.86, y + q * 0.2, v], col, e);
    for (const k of [-1, 1]) disc(c, bat, u + k * q * 0.44, y + q * 0.34, v + 0.0003, q * 0.46, col, 9, e);
    return;
  }
  const lobes: [number, number][] = kind === 0 ? [[-0.42, -0.24], [0.42, -0.24]] : [[-0.46, -0.16], [0.46, -0.16], [0, 0.46]];
  if (kind === 0) f.tri(bat, [u - q * 0.82, y - q * 0.1, v], [u + q * 0.82, y - q * 0.1, v], [u, y + q, v], col, e);
  for (const [a, b] of lobes) disc(c, bat, u + a * q, y + b * q, v + 0.0003, q * 0.44, col, 9, e);
  f.tri(bat, [u - q * 0.3, y - q, v], [u + q * 0.3, y - q, v], [u, y, v], col, e);
}

/** Billiard ball; `spot` adds the white number patch facing the street corner. */
function ball(c: C, u: number, y: number, v: number, q: number, col: RGB, spot = false, stripe = false): void {
  const { f, s } = c;
  f.ellipsoid(s, u, y + q, v, q, q, q, col, 12, 8);
  if (stripe) f.cyl(s, u, y + q * 0.62, v, q * 1.0, q * 0.76, K(c, '#f8f4e8'), 12, q * 1.0);
  if (!spot) return;
  const d = q * 0.4;
  f.ellipsoid(s, u + d, y + q + d * 0.7, v + d, q * 0.52, q * 0.52, q * 0.52, K(c, '#fbf8ee'), 10, 7);
  for (const k of [-1, 1]) f.ellipsoid(s, u + d * 1.55 - k * 0.0, y + q + d * (1.05 + k * 0.42), v + d * 1.55, q * 0.17, q * 0.17, q * 0.17, K(c, '#33363f'), 7, 5);
}

/** Billiard table: timber body, coloured cloth, a few balls. */
function poolTable(c: C, u: number, v: number, y: number, su: number, sv: number, felt: RGB): void {
  const { f, s } = c;
  f.box(s, u, y, v, su, 0.034, sv, K(c, '#7a4d32'), { top: K(c, '#96643f') });
  f.box(s, u, y + 0.03, v, su - 0.018, 0.0065, sv - 0.018, felt);
  detail(f, () => {
    [[-0.22, 0.12], [0.12, -0.16], [0.26, 0.2], [0.02, 0.1]].forEach(([a, b], i) => f.ellipsoid(s, u + a * su, y + 0.0405, v + b * sv, 0.005, 0.005, 0.005, rgb(['#f4f1e6', '#d8432f', '#e8b83a', '#3558b0'][i]), 5, 4));
  });
}

/* ========================================================================================== */
/* ROOFTOP BARS                                                                                */
/* ========================================================================================== */

/** 16. A Victorian-style glasshouse full of citrus trees on top of a brick warehouse. */
function buildRooftopGlasshouse(lot: Lot): void {
  const c = mk(lot, 307, '#aaa79f');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.82, 0.8, 0.58);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#ad6a50'), cream = K(c, '#f2e7d0'), green = K(c, '#3f7d6c');
  const fl = 3 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, fl, { wall: brick, trim: cream, gh: 0.13, shop: true, bay: 0.19, wFrac: 0.62, winH: 0.07, top: K(c, '#c9b08a') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { frame: green, fascia: green, rise: green, door: cream, ink: N.white, letters: 9 });
  edge(c, r, top, cream, 0.03);
  // glasshouse: glazed walls, two glass slopes with white ribs, a raised ridge vent
  const g: Rect = [u0 + 0.09, v0 + 0.07, u1 - 0.09, v0 + (v1 - v0) * 0.62], h = 0.085, ri = 0.1 + 0.03 * c.sz;
  const vm = (g[1] + g[3]) / 2, y = top + h;
  f.rbox(s, g[0], g[1], g[2], g[3], top, 0.022, cream);
  const nu = 5 * c.sz, nv = 3 * c.sz;
  const pale = rgb('#a9d2cf');
  glass(c, 0, g[3], g[0], g[2], top + 0.022, y, nu, pale, cream, 2.52);
  glass(c, 1, g[2], g[1], g[3], top + 0.022, y, nv, pale, cream, 2.52);
  glass(c, 3, g[0], g[1], g[3], top + 0.022, y, nv, pale, cream, 0.8);
  const slope = dayGlassTint(pale, WARM_LIT, c.on, 0.1), e = c.on ? 0.8 : 0;
  for (let i = 0; i < nu; i++) {
    const a = g[0] + (i / nu) * (g[2] - g[0]) + 0.004, b = g[0] + ((i + 1) / nu) * (g[2] - g[0]) - 0.004;
    f.quad(c.g, [a, y, g[3]], [b, y, g[3]], [b, y + ri, vm], [a, y + ri, vm], shade(slope, i % 2 ? 1.08 : 1), e);
    f.quad(c.g, [b, y, g[1]], [a, y, g[1]], [a, y + ri, vm], [b, y + ri, vm], slope, e);
  }
  f.tri(c.g, [g[2], y, g[3]], [g[2], y, g[1]], [g[2], y + ri, vm], slope, e);
  f.tri(c.g, [g[0], y, g[1]], [g[0], y, g[3]], [g[0], y + ri, vm], slope, e);
  for (let i = 0; i <= nu; i++) {
    const a = g[0] + (i / nu) * (g[2] - g[0]);
    emitStrut(f, s, [a, y, g[3]], [a, y + ri, vm], 0.0042, cream);
    emitStrut(f, s, [a, y, g[1]], [a, y + ri, vm], 0.0042, cream);
  }
  f.rbox(s, g[0] - 0.008, g[3] - 0.004, g[2] + 0.008, g[3] + 0.012, y - 0.004, 0.01, cream);
  f.rbox(s, g[0] + 0.05, vm - 0.026, g[2] - 0.05, vm + 0.026, y + ri - 0.008, 0.028, cream, { top: green });
  // front terrace with citrus in tubs and tables
  const tv = (g[3] + v1) / 2;
  for (let i = 0; i < 4 * c.sz; i++) {
    const u = u0 + 0.08 + i * ((u1 - u0 - 0.16) / (4 * c.sz - 1));
    if (i % 2) table(c, u, top, tv + 0.01);
    else {
      f.cyl(s, u, top, tv, 0.02, 0.026, K(c, '#bf6e48'), 8, 0.024);
      bush(c, u, top + 0.026, tv, 0.032, K(c, '#5d9b45'), 0.02);
      detail(f, () => {
        for (let k = 0; k < 3; k++) f.box(s, u + Math.cos(k * 2) * 0.03, top + 0.064, tv + Math.sin(k * 2 + 0.6) * 0.03, 0.009, 0.009, 0.009, K(c, '#f0962e'));
      });
    }
  }
  if (!c.boarded) festoon(c, [u0 + 0.02, top + 0.09, v1 - 0.02], [u1 - 0.02, top + 0.09, v1 - 0.02], 11 * c.sz, 0.02);
  for (const u of [u0 + 0.02, u1 - 0.02]) pole(c, u, top, v1 - 0.02, 0.092, cream, 0.004);
  blade(c, u1 - 0.05, v1, Y0 + 0.17, 0.08, 0.2, green, [N.green, N.white], 4);
  for (const q of [-1, 1]) planter(c, q * c.hu * 0.6, Y0, c.hv - 0.07, 0.14, 0.036, cream);
}

/** 17. Tropical Deco hotel: a bowed white front with eyebrow ledges, and palms and striped cabanas on the roof. */
function buildPalmDeckBar(lot: Lot): void {
  const c = mk(lot, 311, '#d5c7a8');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f8f3e8'), mint = K(c, '#7fcbb8'), pink = K(c, '#f09a94');
  const w = hu * 0.72, v0 = -hv * 0.84, vb = hv * 0.08, bow = hv * 0.42;
  const base: [number, number][] = [[-w, v0]];
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI - (i / 14) * Math.PI;
    base.push([Math.cos(a) * w, vb + Math.sin(a) * bow]);
  }
  base.push([w, v0]);
  // every wall moves out by the same `k`, so bands and windows stay parallel to the wall behind them
  const outline = (k: number): [number, number][] => base.map((p, i) => {
    const n = base.length, a = base[(i + n - 1) % n], b = base[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const n1 = [(a[1] - p[1]) / l1, (p[0] - a[0]) / l1], n2 = [(p[1] - b[1]) / l2, (b[0] - p[0]) / l2];
    const m = k / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * m, p[1] + (n1[1] + n2[1]) * m];
  });
  const fl = 3 + (c.sz > 1 ? 1 : 0), fh = 0.112;
  const H = fl * fh + 0.02;
  prism(c, outline(0), Y0, H, white, K(c, '#e2c79c'));
  prism(c, outline(0.007), Y0, 0.026, pink, pink);
  for (let i = 0; i < fl; i++) {
    const y = Y0 + i * fh;
    // ribbon windows round the bow
    const ring = outline(0.004);
    for (let k = 1; k < ring.length - 2; k++) {
      const [a, b] = ring[k], [d, g] = ring[k + 1];
      const p = 0.1;
      f.quad(c.g, [a + (d - a) * p, y + 0.036, b + (g - b) * p], [d - (d - a) * p, y + 0.036, g - (g - b) * p], [d - (d - a) * p, y + 0.092, g - (g - b) * p], [a + (d - a) * p, y + 0.092, b + (g - b) * p], dayGlassTint(rgb('#6794a4'), WARM_LIT, c.on, 0.15), c.on ? (i === 0 ? 2.55 : 0.4 + 0.44 * ((k * 5 + i * 3) % 7) / 7) : 0);
    }
    windowRows(f, -w, v0, w, vb, 1, [y + 0.036], c.seed + i, { bays: 3 * c.sz, wFrac: 0.7, winH: 0.056, col: rgb('#6794a4'), lit: c.lit });
    windowRows(f, -w, v0, w, vb, 3, [y + 0.036], c.seed + i + 9, { bays: 3 * c.sz, wFrac: 0.7, winH: 0.056, col: rgb('#6794a4'), lit: c.lit });
    prism(c, outline(0.028), y + 0.098, 0.01, i % 2 ? mint : pink, i % 2 ? mint : pink);
  }
  // roof: parapet ring, palms, cabanas, bar
  const top = Y0 + H;
  const o = outline(0), q2 = outline(-0.014);
  for (let i = 0; i < o.length; i++) {
    const j = (i + 1) % o.length;
    f.quad(s, [o[i][0], top, o[i][1]], [o[j][0], top, o[j][1]], [o[j][0], top + 0.026, o[j][1]], [o[i][0], top + 0.026, o[i][1]], white);
    f.quad(s, [q2[j][0], top, q2[j][1]], [q2[i][0], top, q2[i][1]], [q2[i][0], top + 0.026, q2[i][1]], [q2[j][0], top + 0.026, q2[j][1]], white);
    f.quad(s, [o[i][0], top + 0.026, o[i][1]], [o[j][0], top + 0.026, o[j][1]], [q2[j][0], top + 0.026, q2[j][1]], [q2[i][0], top + 0.026, q2[i][1]], mint);
  }
  for (let i = 0; i < 5; i++) palm(c, Math.cos(Math.PI * (0.1 + 0.2 * i)) * w * 0.8, vb + Math.sin(Math.PI * (0.1 + 0.2 * i)) * bow * 0.72, top, 0.15 + (i % 2) * 0.03, 1.15);
  for (let i = 0; i < 1 + c.sz; i++) {
    const u = -w * 0.62 + i * ((w * 1.24) / c.sz), v = v0 + 0.13;
    f.box(s, u, top, v, 0.13, 0.024, 0.09, white, { top: K(c, '#f3c9b8') });
    for (const a of [-0.06, 0.06]) for (const b of [-0.04, 0.04]) pole(c, u + a, top, v + b, 0.095, white, 0.003);
    for (let k = 0; k < 4; k++) f.rbox(s, u - 0.074 + k * 0.037, v - 0.055, u - 0.074 + (k + 1) * 0.037, v + 0.055, top + 0.095, 0.011, k % 2 ? white : pink);
  }
  bar(c, -w * 0.4, -hv * 0.2, w * 0.4, -hv * 0.2 + 0.034, top, mint, N.pink);
  // tall central fin and entrance canopy
  f.rbox(s, -0.02, vb + bow - 0.05, 0.02, vb + bow + 0.034, Y0 + 0.12, H + 0.06, pink, { top: white });
  for (const k of [-1, 1]) tube(c, k * 0.0225 - 0.0025, vb + bow - 0.02, k * 0.0225 + 0.0025, vb + bow + 0.02, Y0 + 0.2, H - 0.06, N.pink);
  f.rbox(s, -0.13, vb + bow - 0.02, 0.13, vb + bow + 0.1, Y0 + 0.088, 0.013, mint, { top: white });
  tube(c, -0.12, vb + bow + 0.1005, 0.12, vb + bow + 0.106, Y0 + 0.091, 0.007, N.cyan);
  for (const k of [-1, 1]) {
    palm(c, k * (hu - 0.105), hv * 0.66, Y0, 0.2, 1);
    planter(c, k * hu * 0.5, Y0, hv * 0.84, 0.13, 0.036, white);
  }
}

/** 18. Four planted terraces stepping down towards the street, a small bar on each level. */
function buildStepTerraceBar(lot: Lot): void {
  const c = mk(lot, 313, '#b5b1a8');
  const { f, s } = c;
  const { hu, hv } = c;
  const stone = K(c, '#e3d3b6'), wood = K(c, '#a97b50'), deck = K(c, '#cfa878');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.86, v1 = hv * 0.64;
  const n = 4, fh = 0.118;
  for (let i = 0; i < n; i++) {
    const b = v1 - i * ((v1 - v0) * 0.2), a = u0 + i * hu * 0.1;
    const y = Y0 + i * fh;
    f.rbox(s, a, v0 + i * 0.002, u1 - i * 0.002, b, y, fh, i % 2 ? shade(stone, 0.94) : stone, { top: deck });
    glass(c, 0, b, a + 0.03, u1 - 0.03, y + 0.02, y + fh - 0.026, 5 * c.sz, rgb('#6f8f9f'), wood, i === 0 ? 2.55 : 0.8);
    windowRows(f, a, v0, u1 - i * 0.002, b, 1, [y + 0.034], c.seed + i, { bays: Math.max(2, Math.round((b - v0) / 0.16)), wFrac: 0.6, winH: 0.055, col: rgb('#627b8b'), lit: c.lit });
    f.rbox(s, a - 0.008, b - 0.03, u1 + 0.008, b + 0.012, y + fh - 0.014, 0.03, stone, { top: shade(stone, 1.06) });
    // planting trough along every edge
    const m = Math.round((u1 - a) / 0.07);
    for (let k = 0; k < m; k++) {
      const u = a + (k + 0.5) * ((u1 - a) / m);
      f.ellipsoid(s, u, y + fh + 0.02, b - 0.008, 0.034, 0.018 + (k % 3) * 0.004, 0.022, K(c, ['#5f9f48', '#7ab356', '#4d8b40'][(k + i) % 3]), 6, 4);
    }
    if (i < n - 1) {
      const back = v1 - (i + 1) * ((v1 - v0) * 0.2);
      for (let k = 0; k < 2 * c.sz; k++) {
        const u = a + hu * 0.1 + 0.08 + k * ((u1 - a - hu * 0.1 - 0.16) / Math.max(1, 2 * c.sz - 1));
        shadeTable(c, u, y + fh, (b + back) / 2 - 0.012, K(c, ['#e8785c', '#f3e6c8', '#e6b448'][(k + i) % 3]), Math.min(0.05, (b - back) * 0.3));
      }
    }
  }
  const top = Y0 + n * fh, tb = v1 - (n - 1) * ((v1 - v0) * 0.2);
  // top pavilion with a floating roof
  const p: Rect = [u0 + hu * 0.5, v0 + 0.05, u1 - 0.06, Math.min(tb - 0.12, v0 + 0.05 + hv * 0.4)];
  glassBox(c, p, top, 0.085, 0.09, wood, { frame: wood, ov: 0.04, e: 2.52 });
  f.tree(u0 + hu * 0.4, v0 + 0.09, 0.34, 0.4, false, top);
  door(c, u0 + 0.12, v1, Y0, 0.07, 0.084, wood, stone);
  blade(c, u1 - 0.03, v1, Y0 + 0.03, 0.07, 0.17, K(c, '#5b6a66'), [N.amber], 4);
  for (let i = 0; i < 2 * c.sz; i++) planter(c, -hu * 0.5 + i * (hu / Math.max(1, 2 * c.sz - 1)), Y0, hv - 0.06, 0.13, 0.034, stone);
}

/** 19. A giant timber water tank turned into a round bar, high on steel legs over a brick building. */
function buildWaterTowerBar(lot: Lot): void {
  const c = mk(lot, 317, '#a29d95');
  const { f, s } = c;
  const r = fr(c, -0.76, -0.8, 0.76, 0.54);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#9f5a44'), trim = K(c, '#dcc7a0'), wood = K(c, '#a5713f'), steel = K(c, '#5b6671');
  const fl = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, fl, { wall: brick, trim, gh: 0.14, shop: true, bay: 0.18, wFrac: 0.6, winH: 0.066, top: K(c, '#b99f7c') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.14, { frame: K(c, '#3a5060'), fascia: K(c, '#3a5060'), rise: K(c, '#3a5060'), door: wood, ink: N.amber, letters: 8 });
  edge(c, r, top, trim, 0.026);
  const q = 0.19 * (0.6 + 0.4 * c.sz) + 0.02, cu = u0 + (u1 - u0) * 0.42, cv = v0 + (v1 - v0) * 0.42, leg = 0.17;
  // braced legs
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, b = a + Math.PI / 2;
    const x = cu + Math.cos(a) * q * 0.86, z = cv + Math.sin(a) * q * 0.86, x2 = cu + Math.cos(b) * q * 0.86, z2 = cv + Math.sin(b) * q * 0.86;
    f.box(s, x, top, z, 0.02, leg, 0.02, steel);
    emitStrut(f, c.m, [x, top + 0.01, z], [x2, top + leg - 0.01, z2], 0.004, steel);
    emitStrut(f, c.m, [x2, top + 0.01, z2], [x, top + leg - 0.01, z], 0.004, steel);
  }
  // ring balcony, tank with lit slots, hoops and a cone roof
  const ty = top + leg, th = 0.17 + 0.03 * c.sz;
  f.cyl(s, cu, ty, cv, q + 0.06, 0.014, steel, 18, q + 0.06, K(c, '#c79d6a'));
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    detail(f, () => f.box(c.m, cu + Math.cos(a) * (q + 0.055), ty + 0.014, cv + Math.sin(a) * (q + 0.055), 0.004, 0.034, 0.004, steel));
  }
  f.cyl(c.m, cu, ty + 0.045, cv, q + 0.058, 0.005, steel, 18);
  f.cyl(s, cu, ty + 0.014, cv, q, th, wood, 18, q * 0.96);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, b = a + 0.46;
    const p = (t: number, y: number): V3 => [cu + Math.cos(t) * (q + 0.004), y, cv + Math.sin(t) * (q + 0.004)];
    if (c.on) f.quad(f.b.e, p(b, ty + 0.05), p(a, ty + 0.05), p(a, ty + 0.11), p(b, ty + 0.11), N.white, 2.52);
    else f.quad(c.g, p(b, ty + 0.05), p(a, ty + 0.05), p(a, ty + 0.11), p(b, ty + 0.11), K(c, '#5b6b74'));
  }
  for (const k of [0.12, 0.8]) f.cyl(c.m, cu, ty + 0.014 + th * k, cv, q + 0.007, 0.007, steel, 18);
  f.cyl(s, cu, ty + 0.014 + th, cv, q + 0.03, 0.1 + 0.02 * c.sz, K(c, '#6c7f84'), 18, 0.012);
  f.cyl(c.m, cu, ty + 0.1 + th + 0.02 * c.sz, cv, 0.008, 0.05, steel, 6, 0.003);
  if (c.on) f.cyl(f.b.e, cu, ty + 0.006 + th, cv, q + 0.033, 0.007, N.amber, 18, q + 0.033, undefined, 1.2);
  // spiral of steps up to the tank and a terrace under it
  for (let i = 0; i < 12; i++) {
    const a = -0.6 + i * 0.3;
    f.box(c.m, u1 - 0.14 + Math.cos(a) * 0.045, top + 0.008 + i * (leg / 12), v0 + 0.16 + Math.sin(a) * 0.045, 0.045, 0.005, 0.045, steel);
  }
  pole(c, u1 - 0.14, top, v0 + 0.16, leg + 0.04, steel, 0.006);
  f.rbox(c.m, cu + q * 0.7, v0 + 0.13, u1 - 0.1, v0 + 0.19, ty + 0.003, 0.008, steel);
  for (let i = 0; i < 3 * c.sz; i++) table(c, u0 + 0.1 + i * ((u1 - u0 - 0.2) / (3 * c.sz - 1)), top, v1 - 0.06);
  bar(c, u1 - 0.17, v1 - 0.24, u1 - 0.05, v1 - 0.21, top, wood, N.amber);
  for (const k of [-1, 1]) lampPost(f, k * c.hu * 0.72, c.hv - 0.07, Y0, 0.14, c.on);
}

/** 20. Cantilevered sky deck: a slim tower whose top two floors slide out over the street on a raking strut. */
function buildSkyDeckBar(lot: Lot): void {
  const c = mk(lot, 331, '#b4b7ba');
  const { f, s } = c;
  const { hu, hv } = c;
  const grey = K(c, '#8f9caa'), white = K(c, '#eceae4'), copper = K(c, '#cf8557');
  const r = fr(c, -0.56, -0.82, 0.4, 0.06);
  const [u0, v0, u1, v1] = r;
  const fl = 5 + c.sz - 1;
  const top = walls(c, r, Y0, fl, { wall: grey, trim: white, gh: 0.14, shop: true, bay: 0.13, wFrac: 0.66, winH: 0.068, cornice: false });
  for (let i = 0; i <= 4 * c.sz; i++) f.rbox(s, u0 + i * ((u1 - u0) / (4 * c.sz)) - 0.005, v1 + 0.006, u0 + i * ((u1 - u0) / (4 * c.sz)) + 0.005, v1 + 0.018, Y0 + 0.14, top - Y0 - 0.14, white);
  // sliding top volume
  const d: Rect = [u0 - 0.03, v0 + 0.12, Math.min(hu * 0.72, u1 + 0.16), hv * 0.78];
  f.rbox(s, d[0], d[1], d[2], d[3], top, 0.02, copper);
  if (c.on) f.flat(f.b.e, d[0] + 0.05, v1 + 0.06, d[2] - 0.05, d[3] - 0.03, top + 0.0225, rgb('#6fdcf0'), 2.52);
  const gt = glassBox(c, [d[0] + 0.012, d[1] + 0.012, d[2] - 0.012, d[3] - 0.1], top + 0.02, 0.1, 0.1, white, { frame: white, ov: 0.012, e: 2.52 });
  balustrade(c, d, top + 0.02, [0, 1, 3], 0.04);
  for (let i = 0; i < 2 * c.sz + 1; i++) table(c, d[0] + 0.07 + i * ((d[2] - d[0] - 0.14) / (2 * c.sz)), top + 0.023, d[3] - 0.05);
  tube(c, d[0] + 0.004, d[3] + 0.0005, d[2] - 0.004, d[3] + 0.006, top + 0.006, 0.008, N.cyan);
  tube(c, d[2] + 0.0005, d[1] + 0.004, d[2] + 0.006, d[3] - 0.004, top + 0.006, 0.008, N.cyan);
  // open roof deck above
  const rd: Rect = [d[0] + 0.012, d[1] + 0.012, d[2] - 0.012, d[3] - 0.1];
  balustrade(c, rd, gt, [0, 1, 2, 3], 0.036);
  const W = rd[2] - rd[0], D = rd[3] - rd[1], wood = K(c, '#b98a5c');
  f.flat(s, rd[0] + 0.008, rd[1] + 0.008, rd[2] - 0.008, rd[3] - 0.008, gt + 0.003, wood);
  detail(f, () => {
    const n = Math.round(W / 0.07);
    for (let i = 1; i < n; i++) f.flat(s, rd[0] + (i / n) * W - 0.002, rd[1] + 0.01, rd[0] + (i / n) * W + 0.002, rd[3] - 0.01, gt + 0.0052, shade(wood, 0.78));
  });
  // bar hut against the back, planters and sofas across the middle, two strings of bulbs
  const bw = W * 0.46, b0 = rd[0] + W * 0.12, bz = rd[1] + 0.05;
  f.rbox(s, b0, bz, b0 + bw, bz + 0.09, gt, 0.105, copper);
  f.rbox(s, b0 - 0.018, bz - 0.018, b0 + bw + 0.018, bz + 0.125, gt + 0.105, 0.012, white, { top: K(c, '#7fae58') });
  pane(c, b0 + bw / 2, bz + 0.09, 0, 1, -bw / 2 + 0.02, bw / 2 - 0.02, gt + 0.036, gt + 0.094, rgb('#7e7664'), 2.55);
  bar(c, b0 + 0.01, bz + 0.125, b0 + bw - 0.01, bz + 0.155, gt, copper, N.pink);
  const mv = rd[1] + D * 0.58, sn = 1 + c.sz;
  for (let i = 0; i < sn; i++) {
    const u = rd[0] + ((i + 0.5) / sn) * W;
    planter(c, u, gt, mv - 0.07, (W / sn) * 0.72, 0.04, white);
    seat(c, u - 0.045, mv, 0.03, 0.08, i % 2 ? copper : K(c, '#3f8f98'), gt);
    seat(c, u + 0.045, mv, 0.03, 0.08, i % 2 ? copper : K(c, '#3f8f98'), gt);
    f.box(s, u, gt, mv, 0.03, 0.014, 0.05, white);
    lamp(c, u, gt + 0.014, mv, 0.012, 0.016, 0.012);
  }
  for (const u of [rd[0] + 0.03, rd[2] - 0.03]) for (const v of [rd[1] + D * 0.36, rd[3] - 0.03]) pole(c, u, gt, v, 0.13, DARK, 0.004);
  if (!c.boarded) {
    festoon(c, [rd[0] + 0.03, gt + 0.13, rd[1] + D * 0.36], [rd[2] - 0.03, gt + 0.13, rd[3] - 0.03], 13, 0.035);
    festoon(c, [rd[2] - 0.03, gt + 0.13, rd[1] + D * 0.36], [rd[0] + 0.03, gt + 0.13, rd[3] - 0.03], 13, 0.03);
  }
  for (let i = 0; i < 2 * c.sz; i++) shadeTable(c, rd[0] + 0.1 + i * ((rd[2] - rd[0] - 0.18) / (2 * c.sz - 1)), gt, rd[3] - 0.08, i % 2 ? white : copper, 0.05);
  f.rbox(s, u0 + 0.05, v0 + 0.02, u0 + 0.22, v0 + 0.12, top, 0.19, grey, { top: white });
  pole(c, u0 + 0.13, top + 0.19, v0 + 0.07, 0.12, STEEL, 0.005);
  lamp(c, u0 + 0.13, top + 0.31, v0 + 0.07, 0.014, 0.014, 0.014, N.red, 1.6);
  // raking struts down to the plaza
  for (const u of [u0 + 0.05, u1 - 0.05]) emitStrut(f, s, [u, Y0 + 0.2, v1 + 0.01], [u, top, d[3] - 0.09], 0.012, copper);
  // plaza: canopy entrance, trees in grilles, steps of light
  glass(c, 0, v1, u0 + 0.03, u1 - 0.03, Y0 + 0.03, Y0 + 0.118, 4 * c.sz, rgb('#7391a1'), white, 2.55);
  f.rbox(s, u0, v1, u1, v1 + 0.13, Y0 + 0.122, 0.012, copper, { top: white });
  f.tree(hu * 0.74, -hv * 0.5, 0.52, 0.35, false, Y0);
  f.tree(hu * 0.74, hv * 0.24, 0.44, 0.7, false, Y0);
  f.tree(-hu * 0.8, hv * 0.4, 0.42, 0.1, false, Y0);
  for (let i = 0; i < 4 * c.sz; i++) lamp(c, u0 + i * ((u1 - u0) / (4 * c.sz - 1)), Y0 + 0.001, hv * 0.86, 0.05, 0.006, 0.012, rgb('#cfeefa'), 2.52);
}

/** 21. A three-deck car park whose top level has become a bar: containers, a mural ramp and big umbrellas. */
function buildCarParkRoofBar(lot: Lot): void {
  const c = mk(lot, 337, '#8f9294');
  const { f, s } = c;
  const { hu, hv } = c;
  const conc = K(c, '#cfcac0'), yellow = K(c, '#efb832'), teal = K(c, '#2f929a');
  const r = fr(c, -0.88, -0.86, 0.6, 0.6);
  const [u0, v0, u1, v1] = r;
  const lv = 3, fh = 0.108;
  for (let i = 0; i < lv; i++) {
    const y = Y0 + i * fh;
    // deck slab with a solid front guard, columns, cars nose-out
    f.rbox(s, u0, v0, u1, v1, y + fh - 0.012, 0.012, conc, { top: i === lv - 1 ? K(c, '#a9a59d') : K(c, '#b9b5ac') });
    f.rbox(s, u0 - 0.004, v1 - 0.012, u1 + 0.004, v1 + 0.006, y + fh - 0.02, 0.05, conc, { top: i % 2 ? yellow : teal });
    f.rbox(s, u1 - 0.012, v0, u1 + 0.006, v1 - 0.012, y + fh - 0.02, 0.05, conc, { top: i % 2 ? yellow : teal });
    f.rbox(s, u0 - 0.006, v0, u0 + 0.012, v1 - 0.012, y + fh - 0.02, 0.05, conc);
    // strip light under the front and right edges, and the light it throws on the parking floor
    tube(c, u0 + 0.01, v1 - 0.004, u1 - 0.01, v1 + 0.0085, y + fh - 0.028, 0.0075, rgb('#fff0c8'), 2.5);
    tube(c, u1 - 0.004, v0 + 0.01, u1 + 0.0085, v1 - 0.016, y + fh - 0.028, 0.0075, rgb('#fff0c8'), 2.5);
    if (c.on) {
      f.flat(f.b.e, u0 + 0.02, v1 - 0.17, u1 - 0.18, v1 - 0.014, y + 0.0035, rgb('#b9a98a'), 3.2);
      f.flat(f.b.e, u1 - 0.17, v0 + 0.07, u1 - 0.014, v1 - 0.014, y + 0.0035, rgb('#b9a98a'), 3.2);
    }
    const n = 3 * c.sz;
    for (let k = 0; k <= n; k++) {
      const u = u0 + 0.02 + k * ((u1 - u0 - 0.04) / n);
      f.box(s, u, y, v1 - 0.035, 0.022, fh - 0.012, 0.03, shade(conc, 0.92));
      f.box(s, u1 - 0.035, y, v0 + 0.02 + k * ((v1 - v0 - 0.08) / n), 0.03, fh - 0.012, 0.022, shade(conc, 0.92));
      if (k < n) {
        car(f, u + (u1 - u0) / n / 2, v1 - 0.1, false, K(c, ['#c94c3d', '#e9e5da', '#3f6da0', '#e0b13c', '#5f7f6a'][(k * 2 + i) % 5]), y);
      }
    }
    f.rbox(s, u0 + 0.05, v0 + 0.02, u1 - 0.08, v0 + 0.06, y, fh - 0.012, shade(conc, 0.7));
  }
  // painted ramp climbing the right side
  const x0 = u1 + 0.02, x1 = hu * 0.9;
  f.quad(s, [x0, Y0 + 0.004, v1], [x1, Y0 + 0.004, v1], [x1, Y0 + fh, v0 + 0.03], [x0, Y0 + fh, v0 + 0.03], K(c, '#a5a29b'));
  f.tri(s, [x1, Y0, v1], [x1, Y0, v0 + 0.03], [x1, Y0 + fh, v0 + 0.03], teal);
  f.quad(s, [x1 - 0.0005, Y0 + 0.004, v1], [x1 - 0.0005, Y0 + 0.034, v1], [x1 - 0.0005, Y0 + fh + 0.03, v0 + 0.03], [x1 - 0.0005, Y0 + fh, v0 + 0.03], yellow);
  f.quad(s, [x1, Y0 + 0.004, v1], [x1, Y0 + fh, v0 + 0.03], [x1, Y0 + fh + 0.03, v0 + 0.03], [x1, Y0 + 0.034, v1], yellow);
  // the bar on top
  const top = Y0 + lv * fh;
  const cont = (u: number, v: number, w: number, y: number, col: RGB): void => {
    f.rbox(s, u, v, u + w, v + 0.11, y, 0.1, col, { top: shade(col, 1.12) });
    onWall(c, 0, v + 0.11, u + 0.004, u + w - 0.004, y + 0.004, y + 0.096, col, 3.2, 0.002);
    pane(c, 0, v + 0.11, 0, 1, u + 0.03, u + w - 0.03, y + 0.034, y + 0.086, rgb('#7e7664'), 2.6);
    f.rbox(s, u + 0.02, v + 0.11, u + w - 0.02, v + 0.14, y, 0.032, K(c, '#c59a66'), { top: K(c, '#e6cfa0') });
    tube(c, u + 0.024, v + 0.1405, u + w - 0.024, v + 0.145, y + 0.012, 0.008, N.amber, 2.6);
    f.quad(s, [u + 0.02, y + 0.093, v + 0.138], [u + w - 0.02, y + 0.093, v + 0.138], [u + w - 0.02, y + 0.1, v + 0.112], [u + 0.02, y + 0.1, v + 0.112], shade(col, 1.2));
  };
  const cw = (u1 - u0) * 0.36;
  cont(u0 + 0.05, v0 + 0.05, cw, top, K(c, '#e0664c'));
  cont(u0 + 0.08 + cw, v0 + 0.05, cw, top, teal);
  cont(u0 + 0.05 + cw * 0.5, v0 + 0.052, cw, top + 0.1005, yellow);
  for (let i = 0; i < 3 * c.sz; i++) shadeTable(c, u0 + 0.12 + i * ((u1 - u0 - 0.24) / (3 * c.sz - 1)), top, v1 - 0.12 - (i % 2) * 0.09, [teal, yellow, K(c, '#f3ead6')][i % 3], 0.06);
  for (const [u, v] of [[u0 + 0.03, v1 - 0.03], [u1 - 0.03, v1 - 0.03]]) pole(c, u, top, v, 0.15, DARK, 0.005);
  if (!c.boarded) festoon(c, [u0 + 0.03, top + 0.15, v1 - 0.03], [u1 - 0.03, top + 0.15, v1 - 0.03], 13, 0.035, [WARM, N.pink, WARM, N.cyan]);
  roofSign(c, u0 + (u1 - u0) * 0.5, v0 + 0.13, top + 0.2, cw * 0.95, 0.075, K(c, '#3e4a58'), N.pink, 6, 0.03);
  // the rest of the deck: old bay lines, a strip of artificial grass with long tables, and bulbs strung over it
  const m0 = v0 + (v1 - v0) * 0.4, m1 = v0 + (v1 - v0) * 0.72;
  for (let i = 0; i <= 4 * c.sz; i++) f.flat(s, u0 + 0.05 + i * ((u1 - u0 - 0.106) / (4 * c.sz)), v1 - 0.28, u0 + 0.056 + i * ((u1 - u0 - 0.106) / (4 * c.sz)), v1 - 0.05, top + 0.003, K(c, '#f0ece0'));
  f.flat(s, u0 + 0.08, m0, u1 - 0.08, m1 - 0.03, top + 0.004, K(c, '#7da65a'));
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = u0 + 0.08 + (i + 0.5) * ((u1 - u0 - 0.16) / (2 * c.sz)), v = (m0 + m1) / 2 - 0.015;
    f.box(s, u, top, v, 0.05, 0.03, (m1 - m0) * 0.52, K(c, '#c59a66'), { top: K(c, '#e6cfa0') });
    for (const k of [-1, 1]) seat(c, u + k * 0.045, v, 0.02, (m1 - m0) * 0.52, [teal, yellow][i % 2], top);
    for (const k of [-1, 1]) lamp(c, u, top + 0.03, v + k * (m1 - m0) * 0.14, 0.014, 0.018, 0.014);
  }
  for (const u of [u0 + 0.03, u1 - 0.03]) for (const v of [m0, m1]) pole(c, u, top, v, 0.17, DARK, 0.005);
  if (!c.boarded) for (const [a, b] of [[m0, m1], [m1, m0], [m0, m0], [m1, m1]]) festoon(c, [u0 + 0.03, top + 0.17, a], [u1 - 0.03, top + 0.17, b], 15, 0.04, [WARM, WARM, N.amber]);
  planter(c, hu * 0.2, Y0, hv * 0.84, 0.2, 0.034, conc);
}

/** 22. Moroccan riad: plain earth-coloured walls round a tiled court, with a shaded roof terrace of sails and lanterns. */
function buildRiadTerrace(lot: Lot): void {
  const c = mk(lot, 347, '#d0b48c');
  const { f, s } = c;
  const r = fr(c, -0.82, -0.84, 0.82, 0.62);
  const [u0, v0, u1, v1] = r;
  const wall = K(c, '#dc9a6e'), pale = K(c, '#f3e2c4'), blue = K(c, '#2f7f9f'), cedar = K(c, '#8a5a38');
  const t = (u1 - u0) * 0.3, H = 0.25 + 0.03 * (c.sz - 1), top = Y0 + H;
  const cu0 = u0 + t, cu1 = u1 - t, cv0 = v0 + (v1 - v0) * 0.3, cv1 = v1 - (v1 - v0) * 0.3;
  const deck = K(c, '#cf8a62');
  for (const [i, q] of ([[u0, cv1, u1, v1], [u0, v0, u1, cv0], [u0, cv0, cu0, cv1], [cu1, cv0, u1, cv1]] as Rect[]).entries()) f.rbox(s, q[0], q[1], q[2], q[3], Y0, H, wall, { top: i < 2 ? deck : shade(deck, 1.03) });
  edge(c, r, top, pale, 0.03);
  // court: tiled floor, eight-sided basin, arcade
  patch(c, [cu0, cv0, cu1, cv1], '#e9dfc8');
  f.cyl(s, 0, Y0 + 0.003, (cv0 + cv1) / 2, 0.055, 0.014, blue, 8, 0.055, pale);
  f.cyl(s, 0, Y0 + 0.003, (cv0 + cv1) / 2, 0.043, 0.0165, K(c, '#5fb8c4'), 8);
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = cu0 + (i + 0.5) * ((cu1 - cu0) / (2 + c.sz));
    arch(c, c.g, u, Y0 + 0.01, cv0 + 0.004, 0.026, 0.06, dayGlassTint(rgb('#7d6a56'), WARM_LIT, c.on, 0.15), c.on ? 2.55 : 0);
    arch(c, c.g, u, Y0 + 0.145, cv0 + 0.004, 0.022, 0.04, dayGlassTint(rgb('#7d6a56'), WARM_LIT, c.on, 0.15), c.on ? 0.8 : 0);
  }
  f.rbox(s, cu0, cv0, cu1, cv0 + 0.03, Y0 + 0.124, 0.01, cedar);
  for (const q of [-1, 1]) bush(c, q * (cu1 - 0.04), Y0 + 0.003, cv1 - 0.05, 0.03, K(c, '#5f9c48'), 0.06);
  // rim round the opening
  const rim = 0.012;
  f.rbox(s, cu0 - rim, cv1, cu1 + rim, cv1 + rim, top, 0.03, pale);
  f.rbox(s, cu0 - rim, cv0 - rim, cu1 + rim, cv0, top, 0.03, pale);
  f.rbox(s, cu0 - rim, cv0, cu0, cv1, top, 0.03, pale);
  f.rbox(s, cu1, cv0, cu1 + rim, cv1, top, 0.03, pale);
  // front: tall arched doorway with a tile surround, few small screened windows
  arch(c, s, 0, Y0, v1 + 0.004, 0.075, 0.105, blue, 0, 10);
  arch(c, s, 0, Y0, v1 + 0.0065, 0.062, 0.1, pale, 0, 10);
  arch(c, s, 0, Y0, v1 + 0.009, 0.045, 0.08, cedar, 0, 10);
  arch(c, c.g, 0, Y0 + 0.076, v1 + 0.0115, 0.036, 0.006, dayGlassTint(rgb('#8a7358'), WARM_LIT, c.on, 0.15), c.on ? 2.55 : 0, 10);
  for (let i = 0; i < 2 * c.sz; i++) for (const q of [-1, 1]) archWin(c, q * (0.16 + i * 0.16), Y0 + 0.15, v1, 0.02, 0.034, pale, rgb('#6b6a60'), 0.8);
  for (let i = 0; i < 3 * c.sz; i++) pane(c, u1, v0 + 0.1 + i * ((v1 - v0 - 0.2) / (3 * c.sz - 1)), 1, 0, -0.02, 0.02, Y0 + 0.15, Y0 + 0.195, rgb('#6b6a60'), 0.7);
  for (const q of [-1, 1]) lamp(c, q * 0.105, Y0 + 0.09, v1 + 0.018, 0.018, 0.034, 0.018, rgb('#ffc46a'));
  // sails over low seating, lanterns on the parapet
  const sail = (a: V3, b: V3, d: V3, col: RGB): void => {
    // canvas glows from the lanterns under it
    const [bat, k] = wash(c, 3.1);
    f.tri(bat, a, b, d, col, k);
    f.tri(bat, a, d, b, shade(col, 0.82), k);
    for (const p of [a, b, d]) pole(c, p[0], top, p[2], p[1] - top, cedar, 0.004);
  };
  const sv = (cv1 + v1) / 2;
  sail([u0 + 0.04, top + 0.13, v1 - 0.04], [u0 + (u1 - u0) * 0.48, top + 0.09, v1 - 0.03], [u0 + 0.05, top + 0.1, cv0], K(c, '#f6e8ca'));
  sail([u0 + (u1 - u0) * 0.52, top + 0.09, v1 - 0.03], [u1 - 0.04, top + 0.14, v1 - 0.05], [u1 - 0.05, top + 0.1, cv0], K(c, '#e2744f'));
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = u0 + 0.1 + i * ((u1 - u0 - 0.2) / (3 * c.sz - 1));
    f.box(s, u, top, sv, 0.09, 0.016, 0.05, K(c, i % 2 ? '#2f7f9f' : '#c9473f'), { top: K(c, i % 2 ? '#4ba3bf' : '#e2744f') });
    f.cyl(c.m, u, top, sv + 0.05, 0.016, 0.018, K(c, '#d7a84a'), 8);
  }
  for (let i = 0; i < 5; i++) lamp(c, u0 + 0.02 + i * ((u1 - u0 - 0.04) / 4), top + 0.03, v1 - 0.008, 0.014, 0.022, 0.014, rgb('#ffc46a'));
  // lanterns hung along the front hem of each sail
  for (const [a, b, ya, yb] of [[u0 + 0.04, u0 + (u1 - u0) * 0.48, 0.13, 0.09], [u0 + (u1 - u0) * 0.52, u1 - 0.04, 0.09, 0.14]]) for (const q of c.sz > 1 ? [0.2, 0.4, 0.6, 0.8] : [0.33, 0.67]) {
    lantern(c, a + (b - a) * q, top + ya + (yb - ya) * q - 0.052, v1 - 0.03, rgb('#ffc46a'), 1.1);
  }
  // lamps round the court rim
  const rl = rgb('#ffc46a'), nr = 2 * c.sz + 1;
  for (let i = 0; i < nr; i++) {
    const u = cu0 + (i / (nr - 1)) * (cu1 - cu0), v = cv0 + (i / (nr - 1)) * (cv1 - cv0);
    lamp(c, u, top + 0.03, cv0 - rim / 2, 0.016, 0.024, 0.016, rl);
    lamp(c, u, top + 0.03, cv1 + rim / 2, 0.016, 0.024, 0.016, rl);
    if (i > 0 && i < nr - 1) for (const q of [-1, 1]) lamp(c, q * (cu1 + rim / 2), top + 0.03, v, 0.016, 0.024, 0.016, rl);
  }
  // rugs with floor cushions and a lantern each, behind and beside the court
  const nook = (u: number, v: number, k: number): void => {
    const [bat, e] = wash(c, 3.14), a = K(c, k % 2 ? '#2f7f9f' : '#b8433a');
    f.flat(bat, u - 0.09, v - 0.055, u + 0.09, v + 0.055, top + 0.004, a, e);
    f.flat(bat, u - 0.07, v - 0.036, u + 0.07, v + 0.036, top + 0.0065, K(c, '#e9c27a'), e);
    for (const q of [-1, 1]) f.box(s, u + q * 0.066, top, v, 0.03, 0.022, 0.07, k % 2 ? K(c, '#e2744f') : blue, { top: k % 2 ? K(c, '#ee9a70') : K(c, '#4ba3bf') });
    f.cyl(c.m, u, top, v, 0.018, 0.018, K(c, '#d7a84a'), 8);
    lamp(c, u, top + 0.018, v, 0.016, 0.03, 0.016, rl);
  };
  for (let i = 0; i < 2 * c.sz; i++) nook(u0 + 0.14 + i * ((u1 - u0 - 0.28) / (2 * c.sz - 1)), cv0 - 0.09, i);
  if (c.sz > 1) for (const q of [-1, 1]) nook(q * (cu1 + u1) / 2, (cv0 + cv1) / 2 - 0.08, q > 0 ? 1 : 0);
  bar(c, u0 + 0.1, v0 + 0.06, u0 + 0.1 + (u1 - u0) * 0.4, v0 + 0.095, top, blue, N.amber);
  f.rbox(s, u1 - 0.24, v0 + 0.04, u1 - 0.06, v0 + 0.16, top, 0.1, wall, { top: pale });
  palm(c, c.hu - 0.1, c.hv - 0.11, Y0, 0.24, 1);
  for (let i = 0; i < 3; i++) f.cyl(s, -c.hu * 0.6 + i * 0.09, Y0, c.hv * 0.8, 0.022, 0.034 + i * 0.006, K(c, '#c46f48'), 8, 0.028);
}

/* ========================================================================================== */
/* KARAOKE TOWERS                                                                              */
/* ========================================================================================== */

/** 23. Tower in the shape of a stage microphone: a tapering ribbed shaft, a gold collar and a mesh ball head. */
function buildMicrophoneTower(lot: Lot): void {
  const c = mk(lot, 349, '#a9a6b0');
  const { f, s } = c;
  const { hu, hv } = c;
  const steel = K(c, '#8791a6'), gold = K(c, '#e0b24a'), mesh = K(c, '#dbe2ea');
  const q0 = 0.2 * (0.55 + 0.45 * c.sz), q1 = q0 * 1.32, fl = 4 + c.sz, fh = 0.105, y0 = Y0 + 0.13, cv = -hv * 0.12;
  // podium
  f.cyl(s, 0, Y0, cv, q1 * 1.5, 0.13, K(c, '#6e5b86'), 20, q1 * 1.5, K(c, '#b7a6c9'));
  for (let i = 0; i < 12; i++) {
    const a = -0.5 + i * 0.36, b = a + 0.28;
    const p = (t: number, y: number): V3 => [Math.cos(t) * (q1 * 1.5 + 0.004), y, cv + Math.sin(t) * (q1 * 1.5 + 0.004)];
    f.quad(c.g, p(b, Y0 + 0.02), p(a, Y0 + 0.02), p(a, Y0 + 0.092), p(b, Y0 + 0.092), dayGlassTint(rgb('#75829a'), WARM_LIT, c.on, 0.15), c.on ? 2.55 : 0);
  }
  tubeRingRound(c, 0, cv, q1 * 1.5 + 0.012, Y0 + 0.108, N.pink);
  // shaft: one lit room band per floor
  const H = fl * fh;
  f.cyl(s, 0, y0, cv, q0, H, steel, 20, q1, steel);
  for (let i = 0; i < fl; i++) {
    const y = y0 + i * fh, rr = (t: number): number => q0 + (q1 - q0) * ((t - y0) / H) + 0.01;
    for (let k = 0; k < 20; k++) {
      if (k % 5 === 4) continue;
      const a = (k / 20) * Math.PI * 2 + 0.03, b = ((k + 1) / 20) * Math.PI * 2 - 0.03;
      const p = (t: number, yy: number): V3 => [Math.cos(t) * rr(yy), yy, cv + Math.sin(t) * rr(yy)];
      const lit = c.on && (k * 7 + i * 5 + c.seed) % 9 < 6;
      f.quad(c.g, p(b, y + 0.03), p(a, y + 0.03), p(a, y + 0.082), p(b, y + 0.082), dayGlassTint(rgb('#5d6f8c'), WARM_LIT, lit, 0.15), lit ? 0.45 + 0.06 * ((k + i) % 7) : 0);
    }
    f.cyl(s, 0, y + 0.092, cv, rr(y + 0.092) + 0.006, 0.01, shade(steel, 1.22), 20);
  }
  for (const a of [0.2, 1.37]) for (let i = 0; i < 6; i++) {
    const y = y0 + 0.08 + i * (H / 7), q = q0 + (q1 - q0) * ((y - y0) / H) + 0.014;
    lamp(c, Math.cos(a) * q, y, cv + Math.sin(a) * q, 0.022, H / 11, 0.022, i % 2 ? N.cyan : N.pink, 1.3);
  }
  // collar and head
  const cy = y0 + H, R = q1 * 1.42;
  f.cyl(s, 0, cy, cv, q1 + 0.02, 0.05, gold, 20, q1 + 0.036, gold);
  tubeRingRound(c, 0, cv, q1 + 0.044, cy + 0.03, N.amber);
  const [hb, he] = wash(c, 3.08);
  f.ellipsoid(hb, 0, cy + 0.04 + R * 0.88, cv, R, R * 0.96, R, mesh, 20, 12, he);
  for (let k = 1; k < 8; k++) {
    const a = -Math.PI / 2 + (k / 8) * Math.PI;
    f.cyl(c.m, 0, cy + 0.04 + R * 0.88 + Math.sin(a) * R * 0.96 - 0.003, cv, Math.cos(a) * R + 0.005, 0.006, K(c, '#8d98a8'), 20);
  }
  detail(f, () => {
    for (let k = 0; k < 10; k++) for (let j = 1; j < 7; j++) {
      const a = (k / 10) * Math.PI * 2, b0 = -Math.PI / 2 + (j / 8) * Math.PI, b1 = b0 + Math.PI / 8;
      const p = (b: number): V3 => [Math.cos(a) * Math.cos(b) * (R + 0.003), cy + 0.04 + R * 0.88 + Math.sin(b) * (R * 0.96 + 0.003), cv + Math.sin(a) * Math.cos(b) * (R + 0.003)];
      emitStrut(f, c.m, p(b0), p(b1), 0.0032, K(c, '#8d98a8'));
    }
  });
  f.cyl(s, 0, cy + 0.04 + R * 0.88 - 0.014, cv, R + 0.012, 0.028, gold, 20, R + 0.012);
  tubeRingRound(c, 0, cv, R + 0.024, cy + 0.04 + R * 0.88 - 0.0045, N.amber);
  // cable curling across the plaza
  const cab: V3[] = [];
  for (let i = 0; i <= 10; i++) cab.push([q1 * 1.4 + (hu * 0.86 - q1 * 1.4) * (i / 10), Y0 + 0.012, hv * 0.62 + Math.sin(i * 0.9) * hv * 0.16]);
  for (let i = 0; i < 10; i++) emitStrut(f, s, cab[i], cab[i + 1], 0.01, K(c, '#5a5168'));
  f.rbox(s, -0.12, cv + q1 * 1.5 - 0.02, 0.12, hv * 0.72, Y0 + 0.1, 0.012, gold);
  for (const q of [-1, 1]) {
    pole(c, q * 0.105, Y0, hv * 0.7, 0.1, gold, 0.006);
    planter(c, q * hu * 0.66, Y0, hv * 0.86, 0.13, 0.036, K(c, '#6e5b86'));
  }
}

/** 24. Singing rooms as big coloured boxes, stacked and pushed out in turn, a picture window in each. */
function buildStackedBoxKaraoke(lot: Lot): void {
  const c = mk(lot, 353, '#b2b0ae');
  const { f, s } = c;
  const { hu, hv } = c;
  const cols = ['#e2604f', '#f0b23e', '#3f9fb0', '#ece6d8', '#8a63b0', '#4fa36a', '#e88bab'];
  const w = hu * 0.98, d = hv * 0.98, n = 5 + c.sz, h = 0.135;
  const shifts = [[0, 0], [0.22, -0.1], [-0.2, 0.12], [0.12, 0.18], [-0.24, -0.08], [0.18, 0.06], [-0.06, 0.1], [0.1, -0.12]];
  let y = Y0;
  for (let i = 0; i < n; i++) {
    const [a, b] = shifts[i], cu = -hu * 0.06 + a * hu, cv = -hv * 0.18 + b * hv, k = i === 0 ? 1.18 : 1 - (i % 2) * 0.1;
    const q: Rect = [cu - (w * k) / 2, cv - (d * k) / 2, cu + (w * k) / 2, cv + (d * k) / 2];
    const col = K(c, i === 0 ? '#6d7683' : cols[(i - 1) % cols.length]);
    f.rbox(s, q[0], q[1], q[2], q[3], y, h, col, { top: shade(col, 1.1) });
    // deep picture frames, front and right
    const m = 0.03;
    f.rbox(s, q[0] + m - 0.012, q[3], q[2] - m + 0.012, q[3] + 0.01, y + 0.018, h - 0.036, shade(col, 0.72));
    pane(c, 0, q[3] + 0.01, 0, 1, q[0] + m, q[2] - m, y + 0.028, y + h - 0.028, rgb('#68809a'), i === 0 ? 2.55 : 0.84, 0.003);
    f.rbox(s, q[2], q[1] + m * 2 - 0.01, q[2] + 0.01, q[3] - m * 2 + 0.01, y + 0.026, h - 0.052, shade(col, 0.72));
    pane(c, q[2] + 0.01, cv, 1, 0, -(d * k) / 2 + m * 2, (d * k) / 2 - m * 2, y + 0.034, y + h - 0.034, rgb('#68809a'), 0.6 + 0.04 * i, 0.003);
    detail(f, () => {
      for (let g = 1; g < 3 * c.sz; g++) f.rbox(c.m, q[0] + m + g * ((q[2] - q[0] - 2 * m) / (3 * c.sz)) - 0.003, q[3] + 0.0135, q[0] + m + g * ((q[2] - q[0] - 2 * m) / (3 * c.sz)) + 0.003, q[3] + 0.0165, y + 0.028, h - 0.056, DARK);
    });
    if (i > 0) tube(c, q[0] + 0.004, q[3] + 0.0005, q[2] - 0.004, q[3] + 0.0065, y + 0.003, 0.007, [N.pink, N.cyan, N.amber][i % 3]);
    y += h + 0.0015;
    if (i === n - 1) {
      edge(c, q, y - 0.0015, K(c, '#f2ede2'), 0.024);
      roofSign(c, cu, q[3] - 0.05, y, w * 0.62, 0.07, K(c, '#43485a'), N.pink, 5, 0.045);
      plant(c, cu - 0.05, q[1] + 0.12, y);
    }
  }
  door(c, -hu * 0.06, -hv * 0.18 + d * 0.59 + 0.013, Y0, 0.08, 0.09, K(c, '#e2604f'), K(c, '#ece6d8'));
  for (const q of [-1, 1]) bush(c, q * hu * 0.82, Y0, hv * 0.7, 0.07, K(c, '#5d9c4a'), 0.08);
  for (let i = 0; i < 3 * c.sz; i++) f.box(s, -hu * 0.4 + i * ((hu * 0.8) / (3 * c.sz - 1)), Y0, hv * 0.84, 0.05, 0.026, 0.05, K(c, cols[i % 7]));
}

/** 25. Equaliser tower: the street front is seven sound bars of different heights, lit green to amber to red. */
function buildEqualiserTower(lot: Lot): void {
  const c = mk(lot, 359, '#a7abb2');
  const { f, s } = c;
  const { hu, hv } = c;
  const slate = K(c, '#727d8e'), pale = K(c, '#d8dde2');
  const n = 7, w = (hu * 1.56) / n, u0 = -hu * 0.78, v0 = -hv * 0.8, v1 = hv * 0.34;
  const hs = [0.52, 0.76, 0.98, 0.7, 0.88, 0.6, 0.44].map((h) => h * (0.85 + 0.15 * c.sz));
  hs.forEach((h, i) => {
    const a = u0 + i * w, b = a + w - 0.004;
    const back = v0 + (i % 2) * 0.03, front = v1 + (i % 2) * 0.016;
    f.rbox(s, a, back, b, front, Y0, h, i % 2 ? slate : shade(slate, 1.12), { top: pale });
    f.rbox(s, a + 0.004, back + 0.004, b - 0.004, front - 0.004, Y0 + h, 0.012, pale, { top: K(c, '#98a1ad') });
    // segments
    const m = Math.floor((h - 0.18) / 0.052);
    for (let k = 0; k < m; k++) {
      const col = k > m * 0.8 ? N.red : k > m * 0.55 ? N.amber : N.green;
      const y = Y0 + 0.165 + k * 0.052;
      tube(c, a + 0.014, front + 0.0005, b - 0.014, front + 0.0075, y, 0.026, shade(col, 0.55), 0.9);
    }
    const last = i === n - 1 || hs[i + 1] < h;
    if (last) {
      const ys: number[] = [];
      for (let y = Y0 + (i === n - 1 ? 0.05 : hs[i + 1] + 0.04); y < Y0 + h - 0.07; y += FLOOR_H) ys.push(y);
      if (ys.length) windowRows(f, a, back + 0.05, b, front - 0.05, 1, ys, c.seed + i, { bays: 3 * c.sz, wFrac: 0.62, winH: 0.058, col: rgb('#62748a'), lit: c.lit });
    }
  });
  // glazed lobby and canopy, plaza of record-like discs
  glass(c, 0, v1 + 0.016, u0 + 0.02, -u0 - 0.024, Y0 + 0.012, Y0 + 0.108, 7 * c.sz, rgb('#7c93a8'), pale, 2.55);
  f.rbox(s, u0 - 0.01, v1 + 0.017, -u0 + 0.006, v1 + 0.13, Y0 + 0.118, 0.016, pale, { top: K(c, '#b3bbc6') });
  sign(c, -hu * 0.36, hu * 0.36, v1 + 0.13, Y0 + 0.112, 0.036, K(c, '#454c5e'), N.cyan, 9);
  for (let i = 0; i < 3; i++) {
    const u = -hu * 0.5 + i * hu * 0.5;
    f.cyl(s, u, Y0, hv * 0.8, 0.062, 0.004, K(c, '#5b6270'), 16);
    f.cyl(s, u, Y0, hv * 0.8, 0.042, 0.0065, K(c, '#7b8392'), 16);
    f.cyl(s, u, Y0, hv * 0.8, 0.02, 0.009, K(c, ['#e2604f', '#f0b23e', '#4fa36a'][i]), 12);
  }
  for (const q of [-1, 1]) f.tree(q * hu * 0.86, hv * 0.62, 0.36, 0.4 + q * 0.2, false, Y0);
}

/** 26. Korean corner singing-room block (noraebang): five storeys, a round glass stair, and a wrap-round light box for every tenant. */
function buildNoraebangCorner(lot: Lot): void {
  const c = mk(lot, 367, '#a9a49c');
  const { f, s } = c;
  const { hu, hv } = c;
  const tile = K(c, '#d9cdb8'), dark = K(c, '#5c6570');
  const r = fr(c, -0.8, -0.8, 0.5, 0.36);
  const [u0, v0, u1, v1] = r;
  const fl = 5 + (c.sz > 1 ? 1 : 0), fh = 0.12, H = fl * fh;
  f.rbox(s, u0, v0, u1, v1, Y0, H, tile, { top: K(c, '#8fae98') });
  edge(c, r, Y0 + H, tile, 0.03);
  const q = 0.13 * (0.7 + 0.3 * c.sz), cu = u1 - 0.01, cv = v1 - 0.01;
  f.cyl(s, cu, Y0, cv, q, H + 0.06, dark, 16, q, K(c, '#c5ccd0'));
  const tones = [N.amber, N.pink, N.cyan, N.green, N.violet, N.red];
  for (let i = 0; i < fl; i++) {
    const y = Y0 + i * fh;
    glass(c, 0, v1, u0 + 0.02, cu - q - 0.01, y + 0.02, y + 0.072, 4 * c.sz, rgb('#6b7f8e'), dark, i === 0 ? 2.55 : 0.4 + 0.44 * ((i * 3 + c.seed) % 5) / 5);
    glass(c, 1, u1, v0 + 0.03, cv - q - 0.01, y + 0.02, y + 0.072, 4 * c.sz, rgb('#6b7f8e'), dark, 0.5 + 0.06 * i);
    // tenant light boxes wrapping both faces
    const b = y + 0.082, col = tones[i % 6], board = shade(K(c, ['#f2e2b8', '#f3cdd8', '#cfe8ee', '#d3ead3', '#ddd3ee', '#f2d0c6'][i % 6]), 1);
    f.rbox(s, u0 - 0.004, v1 - 0.002, cu - q * 0.8, v1 + 0.02, b, 0.03, board);
    f.rbox(s, u1 - 0.002, v0 + 0.02, u1 + 0.02, cv - q * 0.8, b, 0.03, board);
    letters(c, u0 + 0.03, cu - q - 0.02, v1 + 0.0225, b + 0.006, b + 0.025, col, 6 + (i % 3));
    for (let k = 0; k < 5; k++) tube(c, u1 + 0.0205, v0 + 0.06 + k * ((cv - q - v0 - 0.12) / 5), u1 + 0.0245, v0 + 0.06 + (k + 0.62) * ((cv - q - v0 - 0.12) / 5), b + 0.006, 0.018, col);
    // stair drum: glass bands with a visible spiral of light
    for (let k = 0; k < 9; k++) {
      const a = -Math.PI * 0.45 + k * Math.PI * 0.155, a2 = a + Math.PI * 0.13;
      const p = (t: number, yy: number): V3 => [cu + Math.cos(t) * (q + 0.004), yy, cv + Math.sin(t) * (q + 0.004)];
      f.quad(c.g, p(a2, y + 0.014), p(a, y + 0.014), p(a, y + 0.1), p(a2, y + 0.1), dayGlassTint(rgb('#86a8b8'), WARM_LIT, c.on, 0.15), c.on ? 2.52 : 0);
      emitStrut(f, c.m, [cu + Math.cos(a) * (q + 0.008), y + 0.014 + k * 0.0095, cv + Math.sin(a) * (q + 0.008)], [cu + Math.cos(a2) * (q + 0.008), y + 0.014 + (k + 1) * 0.0095, cv + Math.sin(a2) * (q + 0.008)], 0.004, K(c, '#d9654f'));
    }
  }
  tubeRingRound(c, cu, cv, q + 0.012, Y0 + H + 0.03, N.pink);
  // rooftop: green waterproofing, tank, lattice billboard
  f.cyl(s, u0 + 0.12, Y0 + H, v0 + 0.13, 0.05, 0.07, K(c, '#d8b23c'), 12, 0.05, K(c, '#f0cf62'));
  plant(c, u0 + 0.28, v0 + 0.12, Y0 + H);
  roofSign(c, u0 + (cu - q - u0) * 0.5, v1 - 0.06, Y0 + H, (cu - q - u0) * 0.8, 0.09, dark, N.cyan, 6, 0.06);
  // pavement stall under an orange tent (pojangmacha)
  const su = hu * 0.2, sv = hv * 0.76;
  f.rbox(s, su - 0.12, sv - 0.05, su + 0.12, sv + 0.05, Y0, 0.03, K(c, '#c79a66'));
  f.barrelU(s, su - 0.14, su + 0.14, sv - 0.07, sv + 0.07, Y0 + 0.062, 0.05, K(c, '#ea7f35'), 8, 0, K(c, '#ea7f35'));
  for (const a of [-0.135, 0.135]) for (const b of [-0.062, 0.062]) pole(c, su + a, Y0, sv + b, 0.064, STEEL, 0.003);
  lamp(c, su, Y0 + 0.056, sv, 0.12, 0.008, 0.014);
  lampPost(f, -hu * 0.6, hv * 0.8, Y0, 0.14, c.on);
}

/** 27. Jukebox house: a round-headed front with rings of coloured light, a turning record in the arch and a chrome grille. */
function buildJukeboxKaraoke(lot: Lot): void {
  const c = mk(lot, 373, '#aea59c');
  const { f, s } = c;
  const { hu, hv } = c;
  const walnut = K(c, '#a0633f'), chrome = K(c, '#d5dbe0'), cream = K(c, '#f4e6c6');
  const w = hu * 0.72, v0 = -hv * 0.8, v1 = hv * 0.42, spring = 0.34 + 0.12 * (c.sz - 1);
  const outline = (k: number, z: number): V3[] => {
    const a: V3[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = (i / 14) * Math.PI;
      a.push([Math.cos(t) * (w - k), Y0 + spring + Math.sin(t) * (w - k) * 0.92, z]);
    }
    return a;
  };
  f.rbox(s, -w, v0, w, v1, Y0, spring, walnut);
  f.barrelV(s, -w, w, v0, v1, Y0 + spring, w * 0.92, K(c, '#8f8a96'), 14, 0, walnut);
  // front plate and concentric tubes, each ring a little prouder
  const tones = [N.red, N.amber, N.green, N.cyan];
  tones.forEach((col, j) => {
    const k0 = 0.016 + j * 0.034 * (0.7 + 0.3 * c.sz), k1 = k0 + 0.018 * (0.7 + 0.3 * c.sz), z = v1 + 0.004 + j * 0.001;
    const a = outline(k0, z), b = outline(k1, z);
    const bat = c.on ? f.b.e : s, cc = c.on ? col : shade(col, 0.6), e = c.on ? 1.25 : 0;
    for (let i = 0; i < 14; i++) f.quad(bat, b[i], a[i], a[i + 1], b[i + 1], cc, e);
    for (const q of [-1, 1]) f.face(bat, 0, z, 0, 1, q > 0 ? w - k1 : -w + k0, q > 0 ? w - k0 : -w + k1, Y0 + 0.15, Y0 + spring, cc, e, 0);
  });
  // record in the arch
  const R = w * 0.44, cy = Y0 + spring + w * 0.08;
  disc(c, s, 0, cy, v1 + 0.01, R, K(c, '#4b4f5c'), 20);
  disc(c, s, 0, cy, v1 + 0.0115, R * 0.78, K(c, '#5d6270'), 20);
  disc(c, s, 0, cy, v1 + 0.013, R * 0.56, K(c, '#4b4f5c'), 20);
  if (c.on) disc(c, f.b.e, 0, cy, v1 + 0.0145, R * 0.34, N.red, 16, 2.52);
  else disc(c, s, 0, cy, v1 + 0.0145, R * 0.34, K(c, '#c4473d'), 16);
  disc(c, s, 0, cy, v1 + 0.016, R * 0.07, cream, 10);
  // chrome grille and selector windows over the doors
  for (let i = 0; i < 9 * c.sz; i++) {
    const u = -w * 0.5 + i * ((w * 1.0) / (9 * c.sz - 1));
    f.rbox(c.m, u - 0.006, v1, u + 0.006, v1 + 0.012, Y0 + 0.16, spring - w * 0.42 - 0.16 > 0.03 ? spring - w * 0.42 - 0.16 : 0.03, chrome);
  }
  f.rbox(s, -w * 0.62, v1 + 0.002, w * 0.62, v1 + 0.09, Y0 + 0.118, 0.026, chrome, { top: cream });
  letters(c, -w * 0.5, w * 0.5, v1 + 0.0925, Y0 + 0.122, Y0 + 0.14, N.red, 9);
  glass(c, 0, v1, -w * 0.5, w * 0.5, Y0 + 0.006, Y0 + 0.108, 5 * c.sz, rgb('#87796a'), chrome, 2.55);
  for (const q of [-1, 1]) {
    f.rbox(s, q > 0 ? w - 0.05 : -w - 0.012, v1 - 0.03, q > 0 ? w + 0.012 : -w + 0.05, v1 + 0.03, Y0, 0.12, chrome, { top: cream });
    planter(c, q * hu * 0.6, Y0, hv * 0.84, 0.12, 0.036, walnut);
  }
  for (let i = 0; i < Math.floor(spring / 0.12); i++) for (const d of [1, 3]) windowRows(f, -w, v0, w, v1, d, [Y0 + 0.04 + i * 0.12], c.seed + d + i, { bays: 4 * c.sz, wFrac: 0.56, winH: 0.06, col: rgb('#607186'), lit: c.lit, sill: cream });
  for (let i = 0; i <= 2 * c.sz + 1; i++) {
    const v = v0 + 0.03 + i * ((v1 - v0 - 0.06) / (2 * c.sz + 1));
    barrelRibV(f, s, -w, w, v - 0.012, v + 0.012, Y0 + spring, w * 0.92, i === 2 * c.sz + 1 ? cream : chrome, 14);
  }
}

/** 28. Twin slabs joined by two glowing bridges, a curtain of vertical light on one slab and balconies on the other. */
function buildTwinSlabKaraoke(lot: Lot): void {
  const c = mk(lot, 379, '#a5a8ad');
  const { f, s } = c;
  const { hu, hv } = c;
  const a: Rect = [-hu * 0.82, -hv * 0.8, -hu * 0.2, hv * 0.3], b: Rect = [hu * 0.24, -hv * 0.7, hu * 0.82, hv * 0.46];
  const ca = K(c, '#7d86a0'), cb = K(c, '#e4ddd0'), dark = K(c, '#565e6e');
  const fa = 7 + c.sz, fb = 5 + c.sz;
  const ta = walls(c, a, Y0, fa, { wall: ca, trim: shade(ca, 1.25), gh: 0.14, bay: 0.13, wFrac: 0.6, blind: [0], cornice: false });
  const tb = walls(c, b, Y0, fb, { wall: cb, trim: K(c, '#c9bfae'), gh: 0.14, shop: true, bay: 0.15, wFrac: 0.62, winH: 0.066, cornice: false });
  edge(c, a, ta, shade(ca, 1.35), 0.03);
  edge(c, b, tb, K(c, '#f7f2e8'), 0.03);
  // light curtain on the taller slab: thin rods of varied length
  const n = 11 * c.sz, tone = [N.violet, N.pink, N.cyan];
  f.rbox(s, a[0] + 0.004, a[3], a[2] - 0.004, a[3] + 0.008, Y0 + 0.145, ta - Y0 - 0.15, dark);
  for (let i = 0; i < n; i++) {
    const u = a[0] + 0.02 + i * ((a[2] - a[0] - 0.04) / (n - 1)), k = ((i * 7 + 3) % 10) / 10;
    tube(c, u - 0.004, a[3] + 0.0085, u + 0.004, a[3] + 0.0145, Y0 + 0.17 + k * 0.16, (ta - Y0 - 0.2) - k * 0.3, tone[i % 3], 1.25);
  }
  // balconies on the lower slab
  for (let i = 1; i < fb; i++) {
    const y = Y0 + 0.14 + (i - 1) * FLOOR_H;
    f.rbox(s, b[0] + (i % 2) * 0.06, b[3], b[2] - ((i + 1) % 2) * 0.06, b[3] + 0.05, y - 0.004, 0.009, K(c, '#f7f2e8'));
    f.rbox(c.g, b[0] + (i % 2) * 0.06, b[3] + 0.045, b[2] - ((i + 1) % 2) * 0.06, b[3] + 0.05, y + 0.005, 0.026, K(c, ['#e8849a', '#7cc4cf', '#efc261'][i % 3]));
  }
  // bridges
  for (const [k, col] of [[3, N.pink], [fb - 1, N.cyan]] as const) {
    const y = Y0 + 0.14 + (k - 1) * FLOOR_H + 0.004, v = -hv * (k === 3 ? 0.12 : 0.36);
    f.rbox(s, a[2], v - 0.06, b[0], v + 0.06, y, 0.012, dark);
    f.rbox(s, a[2], v - 0.06, b[0], v + 0.06, y + 0.084, 0.012, dark, { top: K(c, '#c9ced6') });
    f.rbox(s, a[2], v - 0.05, b[0], v + 0.05, y + 0.012, 0.072, K(c, '#8fa0b0'));
    pane(c, (a[2] + b[0]) / 2, v + 0.05, 0, 1, -(b[0] - a[2]) / 2 + 0.006, (b[0] - a[2]) / 2 - 0.006, y + 0.016, y + 0.08, rgb('#7fa3b6'), 2.52);
    tube(c, a[2] + 0.004, v + 0.0605, b[0] - 0.004, v + 0.066, y + 0.002, 0.008, col);
  }
  // roofs, lobby between the slabs, sign
  plant(c, a[0] + 0.14, a[1] + 0.14, ta);
  plant(c, b[0] + 0.14, b[1] + 0.14, tb);
  roofSign(c, (b[0] + b[2]) / 2, b[3] - 0.06, tb, (b[2] - b[0]) * 0.86, 0.08, dark, N.amber, 4, 0.05);
  const l: Rect = [a[2] + 0.016, -hv * 0.5, b[0] - 0.016, hv * 0.36];
  glassBox(c, l, Y0, 0.12, 0.09, K(c, '#c9ced6'), { ov: 0.001, e: 2.55 });
  f.rbox(s, l[0] - 0.05, a[3] + 0.02, l[2] + 0.02, hv * 0.62, Y0 + 0.126, 0.012, dark, { top: K(c, '#8790a2') });
  tube(c, l[0] - 0.04, hv * 0.62 + 0.0005, l[2] + 0.01, hv * 0.62 + 0.006, Y0 + 0.128, 0.008, N.violet);
  for (const q of [a, b]) glass(c, 0, q[3] + (q === a ? 0 : 0), q[0] + 0.03, q[2] - 0.03, Y0 + 0.03, Y0 + 0.115, 3 * c.sz, rgb('#74879a'), dark, 2.55);
  f.tree(-hu * 0.62, hv * 0.68, 0.4, 0.3, false, Y0);
  f.tree(hu * 0.7, hv * 0.76, 0.34, 0.6, false, Y0);
}

const PASS_2: CivicStyleEntry[] = [
  { id: 'rooftop_glasshouse', label: 'Citrus Glasshouse Rooftop Bar', style: 'Brick warehouse with a glasshouse on top', fn: buildRooftopGlasshouse, structure: 'rooftop_bar', minEra: 3 },
  { id: 'rooftop_palm_deck', label: 'Palm Deck Rooftop Bar', style: 'Tropical Deco with a bowed front', fn: buildPalmDeckBar, structure: 'rooftop_bar', minEra: 3 },
  { id: 'rooftop_step_terraces', label: 'Four Terraces Garden Bar', style: 'Stepped and planted terraces', fn: buildStepTerraceBar, structure: 'rooftop_bar', minEra: 4 },
  { id: 'rooftop_water_tower', label: 'Water Tower Bar', style: 'Converted rooftop water tank', fn: buildWaterTowerBar, structure: 'rooftop_bar', minEra: 3 },
  { id: 'rooftop_sky_deck', label: 'Cantilever Sky Deck Bar', style: 'Slim tower with a sliding glass top', fn: buildSkyDeckBar, structure: 'rooftop_bar', minEra: 4 },
  { id: 'rooftop_car_park', label: 'Top Deck Car Park Bar', style: 'Reused multi-storey car park', fn: buildCarParkRoofBar, structure: 'rooftop_bar', minEra: 4 },
  { id: 'rooftop_riad_terrace', label: 'Riad Terrace Lounge', style: 'Moroccan riad courtyard house', fn: buildRiadTerrace, structure: 'rooftop_bar', minEra: 3 },
  { id: 'karaoke_microphone', label: 'Microphone Karaoke Tower', style: 'Tower shaped like a stage microphone', fn: buildMicrophoneTower, structure: 'karaoke_tower', minEra: 4 },
  { id: 'karaoke_stacked_boxes', label: 'Stacked Song Boxes', style: 'Shifted colour-box stack', fn: buildStackedBoxKaraoke, structure: 'karaoke_tower', minEra: 4 },
  { id: 'karaoke_equaliser', label: 'Equaliser Tower', style: 'Seven slim slabs lit like sound bars', fn: buildEqualiserTower, structure: 'karaoke_tower', minEra: 4 },
  { id: 'karaoke_noraebang_corner', label: 'Noraebang Corner Block', style: 'Korean mixed-tenant corner building', fn: buildNoraebangCorner, structure: 'karaoke_tower', minEra: 3 },
  { id: 'karaoke_jukebox', label: 'Jukebox Karaoke House', style: 'Round-headed front like a classic jukebox', fn: buildJukeboxKaraoke, structure: 'karaoke_tower', minEra: 3 },
  { id: 'karaoke_twin_slabs', label: 'Duet Towers Karaoke', style: 'Twin slabs with sky bridges', fn: buildTwinSlabKaraoke, structure: 'karaoke_tower', minEra: 4 },
];

/* ========================================================================================== */
/* POOL HALLS                                                                                  */
/* ========================================================================================== */

/** 29. Brick hall with a clerestory monitor roof and a giant eight-ball over the door. */
function buildEightBallHall(lot: Lot): void {
  const c = mk(lot, 383, '#9f9b94');
  const { f, s } = c;
  const r = fr(c, -0.84, -0.84, 0.84, 0.52);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#b0604a'), trim = K(c, '#ead6b0'), green = K(c, '#2f8a5f');
  const top = walls(c, r, Y0, 2, { wall: brick, trim, gh: 0.13, fh: 0.1, shop: true, bay: 0.2, wFrac: 0.64, winH: 0.05, top: K(c, '#a9a296') });
  shopfront(c, u0 + 0.03, u1 - 0.03, v1, Y0, 0.13, { frame: green, fascia: green, rise: green, door: trim, ink: N.white, letters: 8 });
  edge(c, r, top, trim, 0.024);
  // monitor roof
  const m: Rect = [u0 + 0.1, v0 + 0.08, u1 - 0.1, v0 + (v1 - v0) * 0.62];
  f.rbox(s, m[0], m[1], m[2], m[3], top, 0.075, trim);
  glass(c, 0, m[3], m[0] + 0.01, m[2] - 0.01, top + 0.026, top + 0.068, 6 * c.sz, rgb('#86a6b4'), green, 0.8);
  glass(c, 1, m[2], m[1] + 0.01, m[3] - 0.01, top + 0.026, top + 0.068, 3 * c.sz, rgb('#86a6b4'), green, 0.8);
  pitchedRoof(f, m[0], m[1], m[2], m[3], top + 0.075, 0.07, K(c, '#7f8f98'), { kind: 'gable', ridgeU: true, overhang: 0.025, trim: green, gableWall: trim });
  // stepped parapet carrying the ball
  const q = 0.1 + 0.03 * (c.sz - 1);
  f.rbox(s, -q * 1.9, v1 - 0.05, q * 1.9, v1 + 0.016, top - 0.004, 0.05, brick, { top: trim });
  f.rbox(s, -q * 1.1, v1 - 0.052, q * 1.1, v1 + 0.018, top + 0.046, 0.03, trim);
  ball(c, 0, top + 0.072, v1 - 0.03, q, K(c, '#3d4048'), true);
  tube(c, -q * 1.8, v1 + 0.0165, q * 1.8, v1 + 0.0225, top + 0.018, 0.012, N.green);
  // crossed cues on the side wall
  for (const k of [-1, 1]) emitStrut(f, s, [u1 + 0.02, Y0 + 0.05, (v0 + v1) / 2 - k * 0.1], [u1 + 0.02, top - 0.012, (v0 + v1) / 2 + k * 0.1], 0.006, trim);
  for (const k of [-1, 1]) planter(c, k * c.hu * 0.6, Y0, c.hv - 0.07, 0.12, 0.034, green);
  lampPost(f, 0.16, c.hv - 0.07, Y0, 0.14, c.on);
}

/** 30. Edwardian snooker club: two shaped gables, a bay over the porch and a long glazed lantern lighting the tables. */
function buildSnookerClub(lot: Lot): void {
  const c = mk(lot, 389, '#a8a095');
  const { f, s } = c;
  const r = fr(c, -0.8, -0.84, 0.8, 0.44);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#a94f3f'), stone = K(c, '#f0dfbf'), slate = K(c, '#6d7f8c'), wood = K(c, '#6e4632');
  const fl = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, fl, { wall: brick, trim: stone, gh: 0.135, bay: 0.16, wFrac: 0.5, winH: 0.074 });
  // stone banding
  for (let i = 0; i < fl; i++) f.rbox(s, u0 - 0.003, v0 - 0.003, u1 + 0.003, v1 + 0.003, Y0 + 0.125 + i * FLOOR_H, 0.009, stone);
  pitchedRoof(f, u0, v0, u1, v1, top, 0.09, slate, { kind: 'hip', overhang: 0.022, trim: stone });
  // shaped gables on the front
  const w = (u1 - u0) * 0.15;
  for (const k of [-1, 1]) {
    const u = k * (u1 - w - 0.02);
    prismGable(c, u, w, v1 - 0.12, v1 + 0.02, top - 0.03, brick, stone);
    disc(c, c.g, u, top + 0.035, v1 + 0.0245, 0.022, dayGlassTint(rgb('#6d8290'), WARM_LIT, c.on, 0.15), 12, c.on ? 0.8 : 0);
  }
  // roof lantern over the match hall
  const ly = top + 0.07, lw = (u1 - u0) * 0.24, lv = (v0 + v1) / 2;
  f.rbox(s, -lw, lv - 0.07, lw, lv + 0.07, top + 0.02, 0.05, stone);
  glassBox(c, [-lw + 0.006, lv - 0.064, lw - 0.006, lv + 0.064], ly, 0.05, 0.07, slate, { frame: stone, e: 2.52 });
  pitchedRoof(f, -lw + 0.006, lv - 0.064, lw - 0.006, lv + 0.064, ly + 0.064, 0.04, slate, { kind: 'hip', overhang: 0.012, trim: stone });
  // porch with columns and a bay above
  f.rbox(s, -0.1, v1, 0.1, v1 + 0.09, Y0 + 0.118, 0.018, stone);
  for (const k of [-1, 1]) f.cyl(s, k * 0.084, Y0, v1 + 0.074, 0.011, 0.118, stone, 10, 0.009);
  door(c, 0, v1, Y0, 0.075, 0.09, wood, stone);
  f.rbox(s, -0.07, v1 + 0.002, 0.07, v1 + 0.06, Y0 + 0.136, 0.085, stone, { top: slate });
  glass(c, 0, v1 + 0.06, -0.064, 0.064, Y0 + 0.15, Y0 + 0.208, 4, rgb('#6d8290'), stone, 0.8);
  sign(c, -0.09, 0.09, v1 + 0.09, Y0 + 0.121, 0.013, K(c, '#24674a'), N.amber, 7);
  for (const k of [-1, 1]) stack(c, k * (u1 - 0.05), v0 + 0.08, top, 0.17, brick, 0.05);
  // front hedge and gate piers
  const gv = c.hv - 0.07;
  for (const k of [-1, 1]) {
    f.rbox(s, k > 0 ? 0.13 : -c.hu + 0.06, gv - 0.02, k > 0 ? c.hu - 0.06 : -0.13, gv + 0.02, Y0, 0.045, K(c, '#5b9447'));
    f.box(s, k * 0.11, Y0, gv, 0.03, 0.07, 0.03, brick, { top: stone });
    f.ellipsoid(s, k * 0.11, Y0 + 0.082, gv, 0.014, 0.014, 0.014, K(c, k > 0 ? '#d8432f' : '#f4f1e6'), 8, 6);
  }
}

/** Curved (Dutch) gable slab on the front plane. */
function prismGable(c: C, u: number, w: number, v0: number, v1: number, y: number, wall: RGB, cope: RGB): void {
  const { f, s } = c;
  const prof: [number, number][] = [[1, 0], [1, 0.05], [0.72, 0.062], [0.62, 0.1], [0.3, 0.124], [0.2, 0.146], [0, 0.152]];
  const pts: [number, number][] = [...prof.map(([a, b]) => [u + a * w, y + b] as [number, number]), ...prof.slice(0, -1).reverse().map(([a, b]) => [u - a * w, y + b] as [number, number])];
  for (let i = 1; i < pts.length - 1; i++) {
    f.tri(s, [pts[0][0], pts[0][1], v1], [pts[i][0], pts[i][1], v1], [pts[i + 1][0], pts[i + 1][1], v1], wall);
    f.tri(s, [pts[0][0], pts[0][1], v0], [pts[i + 1][0], pts[i + 1][1], v0], [pts[i][0], pts[i][1], v0], wall);
  }
  for (let i = 0; i < pts.length - 1; i++) f.quad(s, [pts[i][0], pts[i][1], v1 + 0.004], [pts[i][0], pts[i][1], v0], [pts[i + 1][0], pts[i + 1][1], v0], [pts[i + 1][0], pts[i + 1][1], v1 + 0.004], cope);
}

/** 31. Modern hall on a triangular plan, with a full rack of fifteen balls sitting on its roof. */
function buildRackRoofHall(lot: Lot): void {
  const c = mk(lot, 397, '#adb0ae');
  const { f, s } = c;
  const { hu, hv } = c;
  const felt = K(c, '#2f9a70'), white = K(c, '#f2efe6'), wood = K(c, '#b57c48');
  // apex to the back, wide glazed base to the street
  const b = hu * 0.86, vb = hv * 0.56, va = -hv * 0.86, H = 0.2 + 0.03 * (c.sz - 1);
  const tri: [number, number][] = [[-b, vb], [b, vb], [hu * 0.1, va], [-hu * 0.1, va]];
  prism(c, tri, Y0, H, white);
  const big = tri.map(([a, d]) => [a * 1.05, d > 0 ? d + 0.03 : d - 0.02] as [number, number]);
  prism(c, big, Y0 + H, 0.04, wood, felt);
  glass(c, 0, vb, -b + 0.03, b - 0.03, Y0 + 0.016, Y0 + H - 0.016, 8 * c.sz, rgb('#7ba0aa'), wood, 2.55);
  // slot windows on the slanted right side
  const [p0, p1] = [tri[1], tri[2]];
  const n = 6 * c.sz, len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), nx = -(p1[1] - p0[1]) / len, nz = (p1[0] - p0[0]) / len, o = 0.004;
  const sg = nx > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = (i + 0.2) / n, d = (i + 0.72) / n;
    const pt = (k: number, y: number): V3 => [p0[0] + (p1[0] - p0[0]) * k + nx * o * sg, y, p0[1] + (p1[1] - p0[1]) * k + nz * o * sg];
    f.quad(c.g, pt(a, Y0 + 0.05), pt(d, Y0 + 0.05), pt(d, Y0 + H - 0.04), pt(a, Y0 + H - 0.04), dayGlassTint(rgb('#6d8f9a'), WARM_LIT, c.on, 0.15), c.on ? 0.8 : 0);
  }
  tube(c, -b, vb + 0.031, b, vb + 0.037, Y0 + H + 0.014, 0.012, N.green);
  // the rack
  const top = Y0 + H + 0.04, q = Math.min(hu, hv) * 0.105;
  const cols = ['#f0c23c', '#3558b0', '#d8432f', '#7b4fa8', '#ee7f2e', '#2f8f5b', '#9a3f45', '#454952', '#f0c23c', '#3558b0', '#d8432f', '#7b4fa8', '#ee7f2e', '#2f8f5b', '#9a3f45'];
  let k = 0;
  const rowV = (i: number): number => -hv * 0.42 + i * q * 1.74;
  for (let i = 0; i < 5; i++) for (let j = 0; j <= i; j++) {
    ball(c, (j - i / 2) * q * 2.02, top, rowV(i), q, K(c, cols[(k * 4 + 7) % 15]), false, k % 2 === 1);
    k++;
  }
  const a0: V3 = [0, top + 0.012, rowV(0) - q * 2.3], a1: V3 = [-q * 6.1, top + 0.012, rowV(4) + q * 1.25], a2: V3 = [q * 6.1, top + 0.012, rowV(4) + q * 1.25];
  for (const [x, z] of [[a0, a1], [a1, a2], [a2, a0]] as [V3, V3][]) emitStrut(f, s, x, z, 0.012, wood);
  // forecourt
  f.tree(-hu * 0.72, -hv * 0.44, 0.52, 0.3, false, Y0);
  f.tree(hu * 0.74, -hv * 0.5, 0.46, 0.7, false, Y0);
  for (let i = 0; i < 3 * c.sz; i++) shadeTable(c, -hu * 0.6 + i * ((hu * 1.2) / (3 * c.sz - 1)), Y0, hv * 0.82, i % 2 ? white : felt, 0.05);
}

/** 32. Upstairs billiard parlour: shops below, a tall arched-window hall above, and an outside stair to it. */
function buildUpstairsBilliards(lot: Lot): void {
  const c = mk(lot, 401, '#aaa69c');
  const { f, s } = c;
  const r = fr(c, -0.84, -0.84, 0.6, 0.5);
  const [u0, v0, u1, v1] = r;
  const wall = K(c, '#e6b765'), trim = K(c, '#fbf3df'), teal = K(c, '#2e7f86');
  const g = 0.13, H = 0.19 + 0.03 * (c.sz - 1);
  f.rbox(s, u0, v0, u1, v1, Y0, g + H, wall, { top: K(c, '#8f887c') });
  const n = 3 * c.sz, w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w;
    shopfront(c, a + 0.018, a + w - 0.018, v1, Y0, g, { frame: trim, fascia: K(c, ['#c9503f', '#2e7f86', '#5d7f45'][i % 3]), rise: teal, door: trim, units: 2, doorI: i % 2 });
    if (i !== 1) bandAwning(c, a + 0.02, a + w - 0.02, v1, Y0 + g - 0.036, 0.05, [K(c, ['#d8604c', '#3f98a0', '#75a052'][i % 3]), trim], 2);
    archWin(c, a + w / 2, Y0 + g + 0.035, v1, w * 0.28, H * 0.5, trim, rgb('#617b8c'), [2.45, 2.3, 2.5][i % 3]);
  }
  const m = 3 * c.sz;
  for (let i = 0; i < m; i++) {
    const v = v0 + (i + 0.5) * ((v1 - v0) / m);
    pane(c, u1, v, 1, 0, -0.036, 0.036, Y0 + g + 0.035, Y0 + g + H * 0.74, rgb('#617b8c'), 0.72);
  }
  f.rbox(s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, Y0 + g + 0.002, 0.014, trim);
  f.rbox(s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.024, Y0 + g + H - 0.014, 0.022, trim, { top: K(c, '#a39b8d') });
  edge(c, r, Y0 + g + H + 0.008, wall, 0.026);
  // curved centre pediment with a cue-and-ball sign
  const top = Y0 + g + H + 0.008, um = (u0 + u1) / 2;
  f.barrelV(s, um - 0.15, um + 0.15, v1 - 0.04, v1 + 0.02, top, 0.11, trim, 12, 0, trim);
  disc(c, s, um, top + 0.05, v1 + 0.022, 0.034, K(c, '#d8432f'), 16);
  tube(c, um - 0.12, v1 + 0.0205, um + 0.12, v1 + 0.026, top + 0.008, 0.009, N.red);
  // outside stair on the right, up to a landing and door
  const x0 = u1 + 0.018, x1 = Math.min(c.hu - 0.05, u1 + 0.1), sn = 9, run = (v1 - v0) * 0.55 / sn;
  for (let i = 0; i < sn; i++) f.rbox(s, x0, v1 - 0.02 - (i + 1) * run, x1, v1 - 0.02 - i * run, Y0 + i * ((g + 0.01) / sn), (g + 0.01) / sn + 0.004, teal, { top: K(c, '#8fc0bd') });
  const lv = v1 - 0.02 - sn * run;
  f.rbox(s, x0, lv - 0.13, x1, lv, Y0 + g + 0.002, 0.014, teal, { top: K(c, '#8fc0bd') });
  for (const a of [lv - 0.122, lv - 0.012]) f.box(c.m, x1 - 0.006, Y0, a, 0.008, g + 0.05, 0.008, DARK);
  emitStrut(f, c.m, [x1 - 0.004, Y0 + 0.05, v1 - 0.03], [x1 - 0.004, Y0 + g + 0.05, lv], 0.004, DARK);
  f.rbox(c.m, x1 - 0.006, lv - 0.13, x1 - 0.002, lv, Y0 + g + 0.05, 0.005, DARK);
  plant(c, u0 + 0.16, v0 + 0.14, top);
  // long glazed lanterns: billiard halls were lit from the roof, over the tables
  const W = u1 - u0, D = v1 - v0, ry = top - 0.008;
  for (const q of c.sz > 1 ? [0.42, 0.7] : [0.55]) {
    const v = v0 + D * q, a = u0 + W * 0.12, b = u1 - W * 0.12;
    f.rbox(s, a, v - 0.07, b, v + 0.07, ry, 0.04, trim);
    glass(c, 0, v + 0.07, a + 0.01, b - 0.01, ry + 0.01, ry + 0.034, 5 * c.sz, undefined, teal, 2.4);
    f.quad(c.g, [a, ry + 0.041, v + 0.078], [b, ry + 0.041, v + 0.078], [b, ry + 0.075, v], [a, ry + 0.075, v], dayGlassTint(rgb('#86a8b6'), WARM_LIT, c.on, 0.1), c.on ? 2.2 : 0);
    f.quad(c.g, [b, ry + 0.041, v - 0.078], [a, ry + 0.041, v - 0.078], [a, ry + 0.075, v], [b, ry + 0.075, v], dayGlassTint(rgb('#86a8b6'), WARM_LIT, c.on, 0.1), c.on ? 2.2 : 0);
    f.tri(s, [b, ry + 0.041, v + 0.078], [b, ry + 0.041, v - 0.078], [b, ry + 0.075, v], trim);
    f.tri(s, [a, ry + 0.041, v - 0.078], [a, ry + 0.041, v + 0.078], [a, ry + 0.075, v], trim);
    for (let i = 0; i <= 4 * c.sz; i++) emitStrut(f, s, [a + (i / (4 * c.sz)) * (b - a), ry + 0.042, v + 0.079], [a + (i / (4 * c.sz)) * (b - a), ry + 0.077, v], 0.003, trim);
  }
  f.box(s, u0 + W * 0.5, ry, v0 + D * 0.16, 0.13, 0.08, 0.1, wall, { top: trim });
  f.face(s, u0 + W * 0.5, v0 + D * 0.16 + 0.05, 0, 1, -0.026, 0.026, ry + 0.004, ry + 0.066, teal, 0, 0.003);
  stack(c, u1 - 0.1, v0 + 0.1, top, 0.12, K(c, '#b0604a'));
  lampPost(f, c.hu * 0.8, c.hv * 0.8, Y0, 0.15, c.on);
}

/** 33. Roadside pool barn: a corrugated half-round hall with a timber false front, a gravel lot and pickups. */
function buildPoolBarn(lot: Lot): void {
  const c = mk(lot, 409, '#c0ad8c');
  const { f, s } = c;
  const { hu, hv } = c;
  const tin = K(c, '#a9b7bd'), wood = K(c, '#a5643f'), cream = K(c, '#f1e4c6'), red = K(c, '#c94a3a');
  const w = hu * 0.66, cu = -hu * 0.2, v0 = -hv * 0.86, v1 = hv * 0.18, H = 0.08, rise = 0.2 + 0.05 * (c.sz - 1);
  f.rbox(s, cu - w, v0, cu + w, v1, Y0, H, K(c, '#b99f7c'));
  f.barrelV(s, cu - w, cu + w, v0, v1, Y0 + H, rise, tin, 12, 0, wood);
  for (let i = 0; i < 5 * c.sz; i++) {
    const v = v0 + 0.02 + i * ((v1 - v0 - 0.05) / (5 * c.sz - 1));
    barrelRibV(f, s, cu - w, cu + w, v - 0.006, v + 0.006, Y0 + H, rise, K(c, '#8fa0a8'), 12);
  }
  // false front
  const t = Y0 + H + rise;
  f.rbox(s, cu - w - 0.02, v1 + 0.001, cu + w + 0.02, v1 + 0.03, Y0, H + rise * 0.62, wood, { top: cream });
  f.rbox(s, cu - w * 0.58, v1 + 0.003, cu + w * 0.58, v1 + 0.028, Y0 + H + rise * 0.62, rise * 0.46, wood, { top: cream });
  for (let i = 0; i < 9 * c.sz; i++) f.rbox(s, cu - w - 0.014 + i * ((2 * w + 0.02) / (9 * c.sz - 1)), v1 + 0.03, cu - w - 0.008 + i * ((2 * w + 0.02) / (9 * c.sz - 1)), v1 + 0.0335, Y0 + 0.002, H + rise * 0.6, shade(wood, 0.8));
  f.rbox(s, cu - w * 0.5, v1 + 0.026, cu + w * 0.5, v1 + 0.042, t - rise * 0.34, rise * 0.34, cream);
  letters(c, cu - w * 0.44, cu + w * 0.44, v1 + 0.0445, t - rise * 0.28, t - rise * 0.06, N.red, 5);
  for (const k of [-1, 1]) pane(c, cu, v1 + 0.0335, 0, 1, k > 0 ? w * 0.34 : -w * 0.86, k > 0 ? w * 0.86 : -w * 0.34, Y0 + 0.028, Y0 + 0.118, rgb('#6f7a78'), 2.5);
  door(c, cu, v1 + 0.0335, Y0, 0.08, 0.09, red, cream);
  // porch roof on posts
  const pv = v1 + 0.125;
  shed(c, [cu - w, v1 + 0.036, cu + w, pv], Y0 + 0.156, Y0 + 0.172, K(c, '#8fa0a8'), 0.002, 0.008);
  bulbs(c, cu - w + 0.04, cu + w - 0.04, Y0 + 0.137, pv - 0.012, 6 * c.sz, 0.016);
  tube(c, cu - w, v1 + 0.0345, cu + w, v1 + 0.041, Y0 + H + rise * 0.56, 0.009, N.cyan, HUE);
  for (let i = 0; i <= 3 * c.sz; i++) f.box(s, cu - w + 0.02 + i * ((2 * w - 0.04) / (3 * c.sz)), Y0, pv - 0.012, 0.012, 0.156, 0.012, wood);
  for (let i = 0; i < 3; i++) stack(c, cu - w * 0.3 + i * w * 0.3, v0 + 0.12 + i * 0.06, t - 0.03, 0.05, K(c, '#7d8c94'), 0.03);
  // roadside pole sign with a cue ball
  const pu = hu - 0.1, sv = hv - 0.12;
  for (const k of [-0.045, 0.045]) pole(c, pu + k, Y0, sv, 0.27, STEEL, 0.006);
  f.rbox(s, pu - 0.075, sv - 0.014, pu + 0.075, sv + 0.014, Y0 + 0.2, 0.07, red);
  letters(c, pu - 0.065, pu + 0.065, sv + 0.0165, Y0 + 0.212, Y0 + 0.256, N.white, 4);
  ball(c, pu, Y0 + 0.272, sv, 0.036, K(c, '#f7f3e6'));
  // pickups on gravel
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.62 + i * 0.17, v = hv - 0.1, col = K(c, ['#c94a3a', '#4f86a8', '#e6d3a0', '#6b8f5a'][i % 4]);
    f.box(s, u, Y0 + 0.008, v, 0.042, 0.018, 0.092, col);
    f.box(s, u, Y0 + 0.026, v - 0.012, 0.038, 0.02, 0.032, shade(col, 1.15));
    f.box(c.m, u, Y0, v - 0.026, 0.044, 0.014, 0.018, DARK);
    f.box(c.m, u, Y0, v + 0.028, 0.044, 0.014, 0.018, DARK);
  }
  f.tree(hu * 0.78, -hv * 0.55, 0.5, 0.4, false, Y0);
  bush(c, hu * 0.8, Y0, hv * 0.05, 0.05, K(c, '#8aa552'));
}

/** 34. Contemporary cue club: leaning timber fins round a glass hall, a green roof and a court table outside. */
function buildCueClub(lot: Lot): void {
  const c = mk(lot, 419, '#b3b3ab');
  const { f, s } = c;
  const { hu, hv } = c;
  const wood = K(c, '#cf9a62'), conc = K(c, '#dedad0'), felt = K(c, '#2f86a0');
  const r = fr(c, -0.78, -0.8, 0.52, 0.36);
  const [u0, v0, u1, v1] = r;
  const H = 0.23 + 0.05 * (c.sz - 1);
  f.rbox(s, u0, v0, u1, v1, Y0, H, K(c, '#7a8d95'));
  roomGlass(c, 0, v1, u0 + 0.01, u1 - 0.01, Y0 + 0.012, Y0 + H - 0.012, 6 * c.sz, rgb('#7fa3ae'), conc);
  roomGlass(c, 1, u1, v0 + 0.01, v1 - 0.01, Y0 + 0.012, Y0 + H - 0.012, 6 * c.sz, rgb('#7fa3ae'), conc);
  // the room behind: tables with a long lamp over each
  for (const [side, plane, a0, a1] of [[0, v1, u0, u1], [1, u1, v0, v1]] as const) {
    const n = 2 * c.sz, w = (a1 - a0) / n;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i + 0.5) * w, q = w * 0.34;
      onWall(c, side, plane, a - q, a + q, Y0 + 0.054, Y0 + 0.074, K(c, '#6b4630'), 0, 0.006);
      onWall(c, side, plane, a - q, a + q, Y0 + 0.074, Y0 + 0.08, felt, 3.3, 0.006);
      for (const k of [-0.75, 0.75]) onWall(c, side, plane, a + k * q - 0.007, a + k * q + 0.007, Y0 + 0.0345, Y0 + 0.054, K(c, '#6b4630'), 0, 0.006);
      onWall(c, side, plane, a - q * 0.72, a + q * 0.72, Y0 + 0.132, Y0 + 0.146, K(c, '#2f7f6a'), 3.12, 0.006);
      onWall(c, side, plane, a - 0.002, a + 0.002, Y0 + 0.146, Y0 + H - 0.013, DARK, 0, 0.006);
    }
  }
  // roof slab with planting
  const o = 0.075, ry = Y0 + H;
  f.rbox(s, u0 - 0.03, v0 - 0.02, u1 + o, v1 + o, ry, 0.03, conc);
  f.rbox(s, u0 - 0.01, v0, u1 + o - 0.02, v1 + o - 0.02, ry + 0.028, 0.008, K(c, '#7fae58'));
  for (let i = 0; i < 9 * c.sz; i++) f.ellipsoid(s, u0 + 0.05 + ((i * 0.377) % 1) * (u1 - u0 - 0.02), ry + 0.036, v0 + 0.06 + ((i * 0.618) % 1) * (v1 - v0 - 0.04), 0.03, 0.014, 0.024, K(c, ['#5f9f48', '#93b55a', '#c98a9a'][i % 3]), 6, 4);
  // cues: slim raking fins, light tips
  const n = 9 * c.sz;
  for (let i = 0; i <= n; i++) {
    const u = u0 + i * ((u1 + o - 0.02 - u0) / n), d = (i % 2 ? 1 : -1) * 0.028;
    const x = Math.min(u1 + o - 0.012, Math.max(u0 - 0.02, u + d));
    emitStrut(f, s, [u, Y0, v1 + 0.052], [x, ry + 0.002, v1 + 0.052], 0.008, wood);
  }
  for (let i = 1; i <= n; i++) {
    const v = v1 + 0.04 - i * ((v1 + 0.04 - v0) / n), d = (i % 2 ? 1 : -1) * 0.028;
    emitStrut(f, s, [u1 + 0.052, Y0, v], [u1 + 0.052, ry + 0.002, Math.max(v0, v + d)], 0.008, wood);
  }
  const sk: Rect = [u0 + 0.12, v0 + 0.1, u0 + 0.12 + (u1 - u0) * 0.4, v0 + 0.1 + (v1 - v0) * 0.3];
  glassBox(c, sk, ry + 0.03, 0.05, 0.08, conc, { frame: wood, e: 2.52 });
  // court with an outdoor table under a canopy light
  poolTable(c, hu * 0.24, hv * 0.76, Y0, 0.19, 0.1, felt);
  for (const k of [-0.13, 0.13]) pole(c, hu * 0.24 + k, Y0, hv * 0.76, 0.12, wood, 0.005);
  f.rbox(s, hu * 0.24 - 0.14, hv * 0.76 - 0.02, hu * 0.24 + 0.14, hv * 0.76 + 0.02, Y0 + 0.12, 0.01, conc);
  lamp(c, hu * 0.24, Y0 + 0.114, hv * 0.76, 0.2, 0.006, 0.02);
  sign(c, -hu * 0.8, -hu * 0.36, hv * 0.76, Y0, 0.075, K(c, '#4d5a62'), N.cyan, 5);
  f.tree(hu * 0.8, hv * 0.66, 0.42, 0.4, false, Y0);
  f.tree(hu * 0.8, -hv * 0.62, 0.5, 0.8, false, Y0);
}

/* ========================================================================================== */
/* CARD ROOMS                                                                                  */
/* ========================================================================================== */

/** 35. Shanghai lane-house mahjong parlour: grey brick with red bands, stone gate frame, tiled roof and stepped party walls. */
function buildMahjongParlour(lot: Lot): void {
  const c = mk(lot, 421, '#aea89c');
  const { f, s } = c;
  const { hu, hv } = c;
  const grey = K(c, '#a7aca8'), red = K(c, '#b9543f'), tile = K(c, '#5f6d78'), stone = K(c, '#efe4cd'), jade = K(c, '#2f8f72');
  const r = fr(c, -0.8, -0.82, 0.8, 0.14);
  const [u0, v0, u1, v1] = r;
  const fl = 2 + (c.sz > 1 ? 1 : 0), n = 2 * c.sz;
  const top = walls(c, r, Y0, fl, { wall: grey, trim: red, gh: 0.13, bay: 0.17, wFrac: 0.54, winH: 0.066, cornice: false });
  for (let i = 0; i < fl; i++) for (const y of [0.03, 0.112]) f.rbox(s, u0 - 0.0025, v0 - 0.0025, u1 + 0.0025, v1 + 0.0025, Y0 + y + (i === 0 ? 0 : 0.13 - 0.02 + (i - 1) * FLOOR_H), 0.008, red);
  const rh = 0.12, vm = (v0 + v1) / 2;
  f.gable(s, 0, top, vm, u1 - u0, v1 - v0, rh, tile, true, 0.024);
  for (const k of [0, 1]) f.tri(s, k ? [u1, top, v1] : [u0, top, v0], k ? [u1, top, v0] : [u0, top, v1], [k ? u1 : u0, top + rh, vm], grey);
  // stepped horse-head party walls between the houses
  for (let i = 0; i <= n; i++) {
    const u = Math.min(u1 + 0.004, Math.max(u0 - 0.004, u0 + (i / n) * (u1 - u0)));
    [[1, 0.055], [0.66, 0.1], [0.32, 0.15]].forEach(([k, h], j) => {
      f.rbox(s, u - 0.012, vm - (v1 - v0 + 0.05) / 2 * k, u + 0.012, vm + (v1 - v0 + 0.05) / 2 * k, top - 0.03 + j * 0.001, h + 0.03, grey, { top: grey });
      f.rbox(s, u - 0.018, vm - (v1 - v0 + 0.06) / 2 * k, u + 0.018, vm + (v1 - v0 + 0.06) / 2 * k, top + h, 0.01, tile);
    });
  }
  // walled front yards, each with a stone-framed gate
  const yv = hv * 0.56;
  for (let i = 0; i < n; i++) {
    const a = u0 + (i / n) * (u1 - u0) + 0.004, b = u0 + ((i + 1) / n) * (u1 - u0) - 0.004, m = (a + b) / 2;
    f.rbox(s, a, yv - 0.02, b, yv, Y0, 0.1, grey, { top: tile });
    f.rbox(s, a, v1 + 0.002, a + 0.014, yv - 0.02, Y0, 0.1, grey, { top: tile });
    if (i === n - 1) f.rbox(s, b - 0.014, v1 + 0.002, b, yv - 0.02, Y0, 0.1, grey, { top: tile });
    f.rbox(s, m - 0.056, yv - 0.026, m + 0.056, yv + 0.012, Y0, 0.13, stone, { top: tile });
    f.tri(s, [m - 0.06, Y0 + 0.13, yv + 0.013], [m + 0.06, Y0 + 0.13, yv + 0.013], [m, Y0 + 0.168, yv + 0.013], stone);
    f.tri(s, [m + 0.06, Y0 + 0.13, yv - 0.02], [m - 0.06, Y0 + 0.13, yv - 0.02], [m, Y0 + 0.168, yv - 0.02], stone);
    f.quad(s, [m + 0.06, Y0 + 0.13, yv + 0.013], [m + 0.06, Y0 + 0.13, yv - 0.02], [m, Y0 + 0.168, yv - 0.02], [m, Y0 + 0.168, yv + 0.013], tile);
    f.quad(s, [m - 0.06, Y0 + 0.13, yv - 0.02], [m - 0.06, Y0 + 0.13, yv + 0.013], [m, Y0 + 0.168, yv + 0.013], [m, Y0 + 0.168, yv - 0.02], tile);
    f.face(s, 0, yv + 0.012, 0, 1, m - 0.036, m + 0.036, Y0 + 0.004, Y0 + 0.104, K(c, i % 2 ? '#7a3b30' : '#4e4a48'), 0, 0.003);
    detail(f, () => {
      for (const k of [-1, 1]) f.box(c.m, m + k * 0.008, Y0 + 0.054, yv + 0.017, 0.006, 0.01, 0.004, K(c, '#d9b04c'));
    });
    bush(c, a + 0.05, Y0, (v1 + yv) / 2, 0.036, K(c, '#5d9b4a'), 0.06);
  }
  // parlour sign: a giant nine-of-circles tile
  const su = hu * 0.72, sv = hv * 0.76;
  f.rbox(s, su - 0.05, sv - 0.016, su + 0.05, sv + 0.012, Y0 + 0.028, 0.13, K(c, '#fbf6e6'));
  f.rbox(s, su - 0.05, sv - 0.032, su + 0.05, sv - 0.0165, Y0 + 0.028, 0.13, jade);
  f.box(s, su, Y0, sv - 0.01, 0.12, 0.028, 0.06, K(c, '#7c4a34'));
  for (let i = 0; i < 9; i++) {
    const col = [N.green, N.red, N.blue][Math.floor(i / 3)];
    disc(c, c.on ? f.b.e : s, su - 0.027 + (i % 3) * 0.027, Y0 + 0.058 + Math.floor(i / 3) * 0.035, sv + 0.0145, 0.0095, c.on ? col : shade(col, 0.6), 10, c.on ? 1.2 : 0);
  }
  // tables in the lane
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.68 + i * 0.3, v = hv * 0.8;
    f.box(s, u, Y0, v, 0.012, 0.03, 0.012, DARK);
    f.box(s, u, Y0 + 0.03, v, 0.062, 0.006, 0.062, K(c, '#7a4a34'), { top: jade });
    for (const [a, b] of [[0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]]) seat(c, u + a, v + b, 0.02, 0.02, K(c, '#b98a5c'));
    if (!c.boarded) lantern(c, u, Y0 + 0.1, v, N.amber, 0.8);
    pole(c, u - 0.045, Y0, v - 0.045, 0.136, DARK, 0.003);
    emitStrut(f, c.m, [u - 0.045, Y0 + 0.135, v - 0.045], [u, Y0 + 0.135, v], 0.003, DARK);
  }
}

/** 36. Bridge club in a garden villa: white render, bow windows, a wide verandah and a parterre laid out as the four suits. */
function buildBridgeClub(lot: Lot): void {
  const c = mk(lot, 431, '#86ad5c');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f8f2e4'), roof = K(c, '#8a6a58'), sage = K(c, '#7da08a');
  const r = fr(c, -0.7, -0.82, 0.7, 0.02);
  const [u0, v0, u1, v1] = r;
  const fl = 2 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, fl, { wall: white, trim: sage, gh: 0.125, shop: true, bay: 0.18, wFrac: 0.44, winH: 0.07 });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.12, roof, { kind: 'hip', overhang: 0.034, trim: white });
  for (const k of [-1, 1]) {
    const u = k * (u1 - 0.12), q = 0.075;
    f.cyl(s, u, Y0, v1, q, 0.13 + (fl - 1) * FLOOR_H - 0.02, white, 14);
    for (let i = 0; i < fl; i++) for (let j = 0; j < 5; j++) {
      const a = 0.25 + j * 0.54, b = a + 0.44, y = Y0 + 0.036 + i * FLOOR_H;
      const p = (t: number, yy: number): V3 => [u + Math.cos(t) * (q + 0.004), yy, v1 + Math.sin(t) * (q + 0.004)];
      f.quad(c.g, p(b, y), p(a, y), p(a, y + 0.064), p(b, y + 0.064), dayGlassTint(rgb('#6f8b98'), WARM_LIT, c.on, 0.15), c.on ? (i ? 0.6 : 2.55) : 0);
    }
    f.cyl(s, u, Y0 + 0.11 + (fl - 1) * FLOOR_H, v1, q + 0.014, 0.05, roof, 14, 0.02);
    stack(c, k * (u1 - 0.08), v0 + 0.1, top + 0.02, 0.13, K(c, '#c08a6a'));
  }
  // verandah between the bows
  const vw = u1 - 0.2, vd = v1 + 0.11;
  if (vw > 0.05) {
    f.rbox(s, -vw, v1, vw, vd, Y0, 0.012, K(c, '#c9b290'));
    shed(c, [-vw, v1 + 0.002, vw, vd], Y0 + 0.108, Y0 + 0.132, sage, 0.001, 0.008);
    for (let i = 0; i <= 3 * c.sz; i++) f.box(s, -vw + 0.012 + i * ((2 * vw - 0.024) / (3 * c.sz)), Y0 + 0.012, vd - 0.012, 0.009, 0.096, 0.009, white);
    glass(c, 0, v1, -vw + 0.02, vw - 0.02, Y0 + 0.022, Y0 + 0.098, 4 * c.sz, rgb('#6f8b98'), white, 2.55);
  }
  // gravel garden with suit-shaped beds, box edging
  patch(c, [-hu * 0.86, hv * 0.36, hu * 0.86, hv * 0.88], '#e3d2ac');
  const beds = ['#3d6e4f', '#d1493f', '#e0664a', '#4c7f58'];
  for (let i = 0; i < 4; i++) {
    const u = -hu * 0.63 + i * hu * 0.42, v = hv * 0.64, q = Math.min(hu * 0.17, 0.13), col = K(c, beds[i]);
    suitBed(c, u, v, q, i, col);
  }
  f.rbox(s, -hu * 0.9, hv * 0.9, -0.07, hv * 0.9 + 0.022, Y0, 0.036, K(c, '#4f8a45'));
  f.rbox(s, 0.07, hv * 0.9, hu * 0.9, hv * 0.9 + 0.022, Y0, 0.036, K(c, '#4f8a45'));
  f.tree(-hu + 0.085, hv * 0.14, 0.36, 0.2, false, Y0);
  f.tree(hu - 0.085, hv * 0.14, 0.4, 0.6, false, Y0);
  for (const k of [-1, 1]) lampPost(f, k * 0.07, hv * 0.87, Y0, 0.12, c.on);
}

/** Low clipped bed in the shape of a card suit, seen from above. */
function suitBed(c: C, u: number, v: number, q: number, kind: number, col: RGB): void {
  const { f, s } = c;
  const h = 0.02, dome = (a: number, b: number, k: number, j: number): void => f.cyl(s, u + a * q, Y0, v + b * q, q * k, h + j * 0.0014, col, 12);
  if (kind === 2) {
    prism(c, [[u - q * 0.7, v], [u, v + q], [u + q * 0.7, v], [u, v - q]], Y0, h, col, shade(col, 1.12));
    return;
  }
  if (kind === 1) {
    prism(c, [[u - q * 0.82, v - q * 0.16], [u, v + q], [u + q * 0.82, v - q * 0.16], [u, v - q * 0.3]], Y0, h, col, col);
    dome(-0.42, -0.34, 0.45, 1);
    dome(0.42, -0.34, 0.45, 2);
    return;
  }
  if (kind === 0) {
    prism(c, [[u - q * 0.82, v + q * 0.1], [u, v + q * 0.24], [u + q * 0.82, v + q * 0.1], [u, v - q]], Y0, h, col, col);
    dome(-0.42, 0.24, 0.42, 1);
    dome(0.42, 0.24, 0.42, 2);
  } else {
    dome(-0.46, 0.14, 0.42, 1);
    dome(0.46, 0.14, 0.42, 2);
    dome(0, -0.5, 0.42, 3);
  }
  prism(c, [[u - q * 0.26, v + q], [u + q * 0.26, v + q], [u + q * 0.06, v], [u - q * 0.06, v]], Y0, h + 0.006, col, col);
}

/** 37. Caribbean domino hall: a bright timber house on posts, jalousie shutters, fretwork verandah and tables under a tree. */
function buildDominoHall(lot: Lot): void {
  const c = mk(lot, 433, '#cdb98f');
  const { f, s } = c;
  const { hu, hv } = c;
  const aqua = K(c, '#4fb7b0'), yellow = K(c, '#f5cd5c'), white = K(c, '#fdf7e8'), coral = K(c, '#ef7a5a'), tin = K(c, '#c9574a');
  const w = hu * 0.72, cu = -hu * 0.12, v0 = -hv * 0.84, v1 = hv * 0.02, lift = 0.05, base = Y0 + lift, H = 0.15;
  const pd = 0.115, pv = v1 + pd, n = 4 * c.sz;
  for (let i = 0; i <= n; i++) for (const v of [pv - 0.02, (v0 + v1) / 2, v0 + 0.03]) f.box(s, cu - w + 0.02 + i * ((2 * w - 0.04) / n), Y0, v, 0.026, lift, 0.026, K(c, '#b7a98c'));
  f.rbox(s, cu - w, v0, cu + w, pv, base - 0.004, 0.014, K(c, '#c98f5c'));
  f.rbox(s, cu - w + 0.014, v0 + 0.014, cu + w - 0.014, v1, base + 0.01, H, aqua);
  // clapboard lines and shutters, front and right
  for (let i = 1; i < 6; i++) f.rbox(s, cu - w + 0.012, v0 + 0.012, cu + w - 0.012, v1 + 0.002, base + 0.01 + i * 0.02, 0.003, shade(aqua, 0.86));
  for (let i = 0; i < n; i++) {
    const u = cu - w + (i + 0.5) * ((2 * w) / n);
    f.face(s, 0, v1, 0, 1, u - 0.046, u + 0.046, base + 0.0125, base + 0.118, i % 2 ? yellow : white, 0, 0.0045);
    pane(c, 0, v1, 0, 1, u - 0.024, u + 0.024, base + 0.014, base + 0.112, rgb('#7a7563'), 2.5, 0.0065);
    lamp(c, u, base + H - 0.052, pv - 0.012, 0.018, 0.024, 0.018);
  }
  const m = 3 * c.sz;
  for (let i = 0; i < m; i++) {
    const v = v0 + (i + 0.5) * ((v1 - v0) / m);
    f.face(s, cu + w - 0.014, v, 1, 0, -0.044, 0.044, base + 0.04, base + 0.11, yellow, 0, 0.0045);
    pane(c, cu + w - 0.014, v, 1, 0, -0.022, 0.022, base + 0.046, base + 0.104, rgb('#7a7563'), 0.8, 0.0065);
  }
  // steep hip roof, separate verandah roof with fretwork
  const ry = base + 0.01 + H;
  pitchedRoof(f, cu - w + 0.014, v0 + 0.014, cu + w - 0.014, v1, ry, 0.15, tin, { kind: 'hip', overhang: 0.03, trim: white });
  shed(c, [cu - w, v1 + 0.034, cu + w, pv], ry - 0.034, ry - 0.006, shade(tin, 1.15), 0.004, 0.008);
  for (let i = 0; i <= n; i++) f.box(s, cu - w + 0.012 + i * ((2 * w - 0.024) / n), base + 0.01, pv - 0.01, 0.01, H - 0.042, 0.01, white);
  detail(f, () => {
    const k = 10 * c.sz, q = (2 * w - 0.03) / k;
    for (let i = 0; i < k; i++) f.tri(s, [cu - w + 0.015 + i * q, ry - 0.036, pv - 0.004], [cu - w + 0.015 + (i + 0.5) * q, ry - 0.054, pv - 0.004], [cu - w + 0.015 + (i + 1) * q, ry - 0.036, pv - 0.004], white);
  });
  const gap = 0.07;
  for (const k of [-1, 1]) f.rbox(s, k > 0 ? cu + gap : cu - w + 0.01, pv - 0.013, k > 0 ? cu + w - 0.01 : cu - gap, pv - 0.007, base + 0.036, 0.007, white);
  steps(c, cu - gap, cu + gap, pv, 0.024, Y0, 4, (lift + 0.01) / 4, [yellow, coral], white);
  // giant domino as the sign on the roof slope front
  const dw = 0.17, dy = ry + 0.02, dv = v1 + 0.01;
  f.rbox(s, cu - dw, dv, cu + dw, dv + 0.022, dy, 0.1, K(c, '#fdf9ec'));
  f.rbox(s, cu - 0.003, dv + 0.022, cu + 0.003, dv + 0.0245, dy + 0.012, 0.076, DARK);
  onWall(c, 0, dv + 0.022, cu - dw + 0.003, cu + dw - 0.003, dy + 0.003, dy + 0.097, K(c, '#fdf9ec'), 3.32, 0.001);
  const pip = (a: number, b: number): void => disc(c, s, cu + a, dy + 0.05 + b, dv + 0.0245, 0.013, K(c, '#3c4048'), 10);
  for (const [a, b] of [[-0.12, 0.028], [-0.05, 0.028], [-0.12, -0.028], [-0.05, -0.028], [-0.085, 0], [0.05, 0.028], [0.085, 0], [0.12, -0.028]]) pip(a, b);
  // shade tree with domino tables
  f.tree(hu - 0.115, hv * 0.4, 0.5, 0.35, false, Y0);
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = -hu * 0.66 + i * ((hu * 1.36) / (3 * c.sz - 1)), v = hv * 0.82;
    if (Math.abs(u - cu) < 0.1) continue;
    f.box(s, u, Y0, v, 0.012, 0.03, 0.012, white);
    f.box(s, u, Y0 + 0.03, v, 0.07, 0.006, 0.07, [coral, yellow, aqua][i % 3]);
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.box(s, u - 0.02 + k * 0.013, Y0 + 0.036, v + (k % 2) * 0.008 - 0.004, 0.011, 0.004, 0.007, white);
    });
    for (const [a, b] of [[0.055, 0], [-0.055, 0], [0, 0.055], [0, -0.055]]) seat(c, u + a, v + b, 0.022, 0.022, white);
  }
  // bulbs from the verandah to the shade tree, and along over the tables
  const fy = Y0 + 0.19, ps: V3[] = [[-hu * 0.8, fy, hv * 0.68], [0, fy, hv * 0.68], [hu - 0.115, fy, hv * 0.62]];
  for (const p of ps.slice(0, 2)) pole(c, p[0], Y0, p[2], 0.19, white, 0.005);
  if (!c.boarded) {
    for (let i = 0; i < 2; i++) festoon(c, ps[i], ps[i + 1], 7 + 4 * c.sz, 0.03);
    festoon(c, [cu + w - 0.02, base + H - 0.03, pv], ps[2], 9, 0.02);
    festoon(c, [cu - gap, base + H - 0.03, pv], ps[1], 7, 0.02);
  }
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = -hu * 0.66 + i * ((hu * 1.36) / (3 * c.sz - 1));
    if (Math.abs(u - cu) >= 0.1) lamp(c, u + 0.022, Y0 + 0.036, hv * 0.82 + 0.022, 0.012, 0.018, 0.012);
  }
  palm(c, -hu + 0.11, hv * 0.4, Y0, 0.26, 1.05);
}

/** 38. Riverside poker room: three round pavilions built like stacks of chips, linked by a low glass hall. */
function buildPokerChips(lot: Lot): void {
  const c = mk(lot, 439, '#a7adb0');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f5f0e4'), dark = K(c, '#5b6877');
  const hall: Rect = [-hu * 0.7, -hv * 0.5, hu * 0.7, hv * 0.36];
  const ht = glassBox(c, hall, Y0, 0.124, 0.1, white, { frame: white, ov: 0.03, e: 2.55 });
  const chip = (u: number, v: number, q: number, n: number, col: RGB): void => {
    const h = 0.05;
    f.cyl(s, u, Y0, v, q * 0.86, n * h - 0.012, dark, 20);
    for (let i = 0; i < n; i++) {
      const y = Y0 + i * h + 0.004;
      f.cyl(s, u, y, v, q, h - 0.01, i % 2 ? col : shade(col, 1.12), 20);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + (i % 2) * 0.2, b = a + 0.34;
        const p = (t: number, yy: number): V3 => [u + Math.cos(t) * (q + 0.003), yy, v + Math.sin(t) * (q + 0.003)];
        f.quad(s, p(b, y + 0.003), p(a, y + 0.003), p(a, y + h - 0.013), p(b, y + h - 0.013), white);
      }
      if (c.on && i < n - 1 && i % 2 === 0) f.cyl(f.b.e, u, y + h - 0.01, v, q * 0.9, 0.009, N.amber, 20, q * 0.9, undefined, 0.9);
    }
    const t = Y0 + n * h - 0.006;
    f.cyl(s, u, t, v, q * 0.74, 0.006, white, 20);
    f.cyl(s, u, t, v, q * 0.6, 0.009, col, 20);
    f.cyl(s, u, t, v, q * 0.2, 0.012, white, 14);
  };
  chip(-hu * 0.52, -hv * 0.48, hu * 0.4, 9 + c.sz, K(c, '#d4493c'));
  chip(hu * 0.44, -hv * 0.52, hu * 0.36, 6 + c.sz, K(c, '#3c6fc0'));
  chip(hu * 0.56, hv * 0.24, hu * 0.31, 4 + c.sz, K(c, '#2f9a68'));
  // porch with a fan of four cards
  const pu = -hu * 0.24, pv = hv * 0.36;
  f.rbox(s, pu - 0.13, pv + 0.031, pu + 0.13, pv + 0.13, Y0 + 0.116, 0.014, dark, { top: white });
  tube(c, pu - 0.125, pv + 0.1305, pu + 0.125, pv + 0.136, Y0 + 0.119, 0.008, N.red);
  for (const k of [-1, 1]) pole(c, pu + k * 0.115, Y0, pv + 0.115, 0.116, white, 0.005);
  for (let i = 0; i < 4; i++) {
    const a = 0.42 - i * 0.28, z = ht + 0.0, w = 0.042, h = 0.13, v = pv - 0.03 + i * 0.005;
    const o: [number, number] = [pu + (i - 1.5) * 0.034, z];
    const pt = (x: number, y: number, d: number): V3 => [o[0] + x * Math.cos(a) - y * Math.sin(a), o[1] + 0.012 + Math.max(0, x * Math.sin(a) + y * Math.cos(a) + w * 0.42), v + d];
    f.quad(s, pt(-w, 0, 0), pt(w, 0, 0), pt(w, h, 0), pt(-w, h, 0), white);
    f.quad(s, pt(w, 0, -0.002), pt(-w, 0, -0.002), pt(-w, h, -0.002), pt(w, h, -0.002), K(c, '#c9574a'));
    const m = pt(0, h * 0.52, 0);
    const col = i % 2 ? N.red : K(c, '#3a4252');
    suit(c, m[0], m[1], v + 0.0012, 0.024, i, c.on && i % 2 ? col : i % 2 ? K(c, '#d4392f') : col, c.on && i % 2 ? 1.1 : 0);
  }
  // water edge and trees
  for (let i = 0; i < 2 * c.sz; i++) f.tree(-hu * 0.8 + i * 0.22, hv * 0.72, 0.36, 0.2 + i * 0.2, false, Y0);
  patch(c, [hu * 0.02, hv * 0.72, hu * 0.88, hv * 0.88], '#6fb4c8');
  for (let i = 0; i < 3; i++) lamp(c, hu * (0.15 + i * 0.3), Y0 + 0.004, hv * 0.8, 0.05, 0.004, 0.012, N.cyan, 2.52);
}

/** 39. Viennese tarock café: a corner house with a ribbed dome, tall windows and marble tables under a glass canopy. */
function buildTarockCafe(lot: Lot): void {
  const c = mk(lot, 443, '#b0aba0');
  const { f, s } = c;
  const { hu, hv } = c;
  const cream = K(c, '#f2dfae'), white = K(c, '#fffaf0'), copper = K(c, '#74b09a'), wood = K(c, '#7a4b34');
  const r = fr(c, -0.8, -0.8, 0.5, 0.38);
  const [u0, v0, u1, v1] = r;
  const fl = 3 + (c.sz > 1 ? 1 : 0);
  const top = walls(c, r, Y0, fl, { wall: cream, trim: white, gh: 0.145, shop: true, bay: 0.14, wFrac: 0.46, winH: 0.074 });
  mansard(f, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, top, 0.09, K(c, '#7d8a90'), c.lit, c.seed);
  shopfront(c, u0 + 0.02, u1 - 0.13, v1, Y0, 0.145, { frame: wood, fascia: wood, rise: wood, door: white, ink: N.amber, letters: 8 });
  // pilasters
  for (let i = 0; i <= 4 * c.sz; i++) {
    const u = u0 + 0.01 + i * ((u1 - u0 - 0.14) / (4 * c.sz));
    f.rbox(s, u - 0.008, v1, u + 0.008, v1 + 0.009, Y0 + 0.15, top - Y0 - 0.18, white);
  }
  for (const k of [0.25, 0.6]) stack(c, u0 + (u1 - u0) * k, v0 + 0.1, top + 0.085, 0.1, cream, 0.05);
  glassBox(c, [u0 + 0.16, v0 + 0.2, u1 - 0.22, v1 - 0.2], top + 0.09, 0.03, 0.08, K(c, '#8fa9a0'), { ov: 0.006, e: 2.3 });
  roofBits(c, [u0 + 0.18, v0 + 0.22, u1 - 0.24, v1 - 0.22], top + 0.134, white);
  // corner drum with copper dome and a gilt star finial
  const q = 0.13 * (0.75 + 0.25 * c.sz), cu = u1 - 0.02, cv = v1 - 0.02;
  drum(c, cu, cv, q, Y0, top - Y0 + 0.03, fl, cream, white, 2.42);
  const dy = top + 0.03;
  f.cyl(s, cu, dy, cv, q + 0.016, 0.014, white, 18);
  tubeRingRound(c, cu, cv, q + 0.02, dy + 0.0025, N.amber);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI / 2, b = ((i + 1) / 6) * Math.PI / 2;
    f.cyl(s, cu, dy + 0.014 + Math.sin(a) * q * 1.25, cv, q * Math.cos(a), (Math.sin(b) - Math.sin(a)) * q * 1.25, i % 2 ? copper : shade(copper, 1.06), 16, Math.max(0.004, q * Math.cos(b)));
  }
  f.cyl(s, cu, dy + 0.01 + q * 1.22, cv, 0.022, 0.04, white, 8, 0.018);
  f.cyl(s, cu, dy + 0.05 + q * 1.22, cv, 0.024, 0.03, copper, 8, 0.004);
  lamp(c, cu, dy + 0.082 + q * 1.22, cv, 0.014, 0.014, 0.014, N.amber);
  // glass canopy and terrace
  const cd = v1 + 0.13;
  f.rbox(c.g, u0 + 0.02, v1 + 0.016, u1 - 0.15, cd, Y0 + 0.121, 0.006, K(c, '#b5d3cf'));
  f.rbox(s, u0 + 0.016, cd, u1 - 0.146, cd + 0.006, Y0 + 0.117, 0.014, copper);
  const n = 3 * c.sz;
  for (let i = 0; i <= n; i++) f.box(s, u0 + 0.03 + i * ((u1 - u0 - 0.19) / n), Y0, cd - 0.006, 0.007, 0.118, 0.007, copper);
  for (let i = 0; i < n; i++) table(c, u0 + 0.1 + i * ((u1 - u0 - 0.24) / Math.max(1, n - 1)), Y0, v1 + 0.075, white, wood);
  for (let i = 0; i < n + 1; i++) planter(c, u0 + 0.06 + i * ((u1 - u0 - 0.12) / n), Y0, cd + 0.03, 0.09, 0.028, white);
  // advertising column with card suits
  const lu = hu * 0.8, lv = hv * 0.76;
  f.cyl(s, lu, Y0, lv, 0.036, 0.13, copper, 12, 0.036, copper);
  f.cyl(s, lu, Y0 + 0.02, lv, 0.038, 0.088, white, 12);
  f.cyl(s, lu, Y0 + 0.13, lv, 0.046, 0.03, copper, 12, 0.01);
  suit(c, lu, Y0 + 0.064, lv + 0.0395, 0.022, 1, K(c, '#d4392f'));
  f.tree(hu * 0.82, -hv * 0.4, 0.5, 0.5, false, Y0);
}

/** 40. Village whist-drive hall: tin-roofed timber hall with a bellcote, a porch, bunting and trestle tables on the green. */
function buildWhistHall(lot: Lot): void {
  const c = mk(lot, 449, '#88b05c');
  const { f, s } = c;
  const { hu, hv } = c;
  const wall = K(c, '#e9ddc0'), green = K(c, '#4a8a68'), roof = K(c, '#b5573f'), white = K(c, '#fdf8ea');
  const w = hu * 0.42, v0 = -hv * 0.84, v1 = hv * 0.36, H = 0.14 + 0.03 * (c.sz - 1), cu = -hu * 0.3, rh = w * 0.72;
  f.rbox(s, cu - w, v0, cu + w, v1, Y0, H, wall);
  f.rbox(s, cu - w - 0.006, v0 - 0.006, cu + w + 0.006, v1 + 0.006, Y0, 0.026, K(c, '#a5583f'));
  for (let i = 0; i < 10 * c.sz; i++) f.rbox(s, cu + w, v0 + 0.02 + i * ((v1 - v0 - 0.04) / (10 * c.sz - 1)) - 0.003, cu + w + 0.0035, v0 + 0.02 + i * ((v1 - v0 - 0.04) / (10 * c.sz - 1)) + 0.003, Y0 + 0.026, H - 0.028, shade(wall, 0.86));
  windowRows(f, cu - w, v0, cu + w, v1, 1, [Y0 + 0.05], c.seed, { bays: 4 * c.sz, wFrac: 0.42, winH: 0.066, col: rgb('#66808a'), lit: c.lit, sill: green, mullion: white, off: 0.007 } as never);
  windowRows(f, cu - w, v0, cu + w, v1, 3, [Y0 + 0.05], c.seed + 3, { bays: 4 * c.sz, wFrac: 0.42, winH: 0.066, col: rgb('#66808a'), lit: c.lit, sill: green });
  pitchedRoof(f, cu - w, v0, cu + w, v1, Y0 + H, rh, roof, { kind: 'gable', ridgeU: false, overhang: 0.028, trim: white, gableWall: wall });
  // tall gable window, porch
  arch(c, s, cu, Y0 + H - 0.02, v1 + 0.003, 0.05, 0.05, green, 0);
  arch(c, c.g, cu, Y0 + H - 0.012, v1 + 0.0055, 0.038, 0.042, dayGlassTint(rgb('#6d8792'), WARM_LIT, c.on, 0.15), c.on ? 0.84 : 0);
  f.rbox(s, cu - 0.08, v1 + 0.007, cu + 0.08, v1 + 0.11, Y0, 0.095, wall);
  pitchedRoof(f, cu - 0.08, v1 + 0.03, cu + 0.08, v1 + 0.11, Y0 + 0.095, 0.05, roof, { kind: 'gable', ridgeU: false, overhang: 0.014, trim: white, gableWall: green });
  door(c, cu, v1 + 0.11, Y0, 0.07, 0.078, green, white);
  // bellcote at the street end of the ridge
  const by = Y0 + H + rh - 0.01, bv = v1 - 0.09;
  f.box(s, cu, by - 0.02, bv, 0.07, 0.05, 0.07, white);
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(s, cu + a * 0.026, by + 0.03, bv + b * 0.026, 0.01, 0.045, 0.01, green);
  f.cyl(s, cu, by + 0.036, bv, 0.02, 0.028, K(c, '#d9aa4a'), 10, 0.01);
  f.hip(s, cu, by + 0.075, bv, 0.09, 0.09, 0.05, roof);
  // lean-to tea kitchen on the back right, chimney
  f.rbox(s, cu + w + 0.005, v0 + 0.02, cu + w + 0.18, v0 + 0.22, Y0, 0.1, wall, { top: roof });
  pane(c, cu + w + 0.09, v0 + 0.22, 0, 1, -0.05, 0.05, Y0 + 0.034, Y0 + 0.078, rgb('#66808a'), 0.8);
  stack(c, cu + w + 0.14, v0 + 0.06, Y0 + 0.1, 0.1, K(c, '#a5583f'), 0.04);
  // trestle tables on the green, bunting, notice board with suits
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = hu * 0.52, v = -hv * 0.02 + i * ((hv * 0.64) / Math.max(1, 2 * c.sz - 1));
    f.box(s, u, Y0 + 0.03, v, 0.2, 0.006, 0.06, K(c, i % 2 ? '#d8e6ee' : '#f4d9c9'));
    for (const k of [-0.07, 0.07]) f.box(s, u + k, Y0, v, 0.008, 0.03, 0.05, K(c, '#8a5f40'));
    for (const k of [-1, 1]) seat(c, u, v + k * 0.055, 0.19, 0.02, K(c, '#b98a5c'));
  }
  const p0: V3 = [hu * 0.2, Y0 + 0.17, hv * 0.86], p1: V3 = [hu * 0.88, Y0 + 0.17, hv * 0.86];
  for (const p of [p0, p1]) pole(c, p[0], Y0, p[2], 0.174, white, 0.004);
  for (let i = 0; i < 9; i++) {
    const a = i / 9, b = (i + 0.8) / 9, y = (t: number): number => p0[1] - 0.03 * 4 * t * (1 - t);
    const A: V3 = [p0[0] + a * (p1[0] - p0[0]), y(a), p0[2]], B: V3 = [p0[0] + b * (p1[0] - p0[0]), y(b), p0[2]], D: V3 = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2 - 0.034, p0[2]];
    const col = K(c, ['#d8503f', '#fdf8ea', '#3f7fb0', '#f0bd45'][i % 4]);
    f.tri(s, A, D, B, col);
    f.tri(s, A, B, D, col);
  }
  const nu = -hu * 0.76, nv = hv * 0.78;
  for (const k of [-0.05, 0.05]) f.box(s, nu + k, Y0, nv, 0.009, 0.12, 0.009, green);
  f.rbox(s, nu - 0.064, nv + 0.005, nu + 0.064, nv + 0.013, Y0 + 0.05, 0.064, white);
  suit(c, nu - 0.03, Y0 + 0.082, nv + 0.0145, 0.02, 2, K(c, '#d4392f'));
  suit(c, nu + 0.03, Y0 + 0.082, nv + 0.0145, 0.02, 3, K(c, '#3a4252'));
  f.tree(hu - 0.115, -hv * 0.62, 0.5, 0.3, false, Y0);
  patch(c, [cu - 0.04, v1 + 0.112, cu + 0.04, hv * 0.94], '#d9c6a0');
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) f.ellipsoid(s, cu + k * 0.066, Y0 + 0.01, v1 + 0.14 + i * 0.04, 0.02, 0.014, 0.018, K(c, ['#e58aa0', '#f0c24a', '#c8d8f0'][i]), 6, 4);
}

/* ========================================================================================== */
/* NIGHTCLUBS (2x1)                                                                            */
/* ========================================================================================== */

/** 41. Old power station: a tall turbine hall with full-height windows and two chimneys washed in coloured light. */
function buildPowerStationClub(lot: Lot): void {
  const c = mk(lot, 457, '#9c9a96');
  const { f, s } = c;
  const { hu, hv } = c;
  const brick = K(c, '#a5604a'), stone = K(c, '#e2cfac'), dark = K(c, '#5f646c');
  const u0 = -hu * 0.66, u1 = hu * 0.36, v0 = -hv * 0.8, v1 = hv * 0.38, H = 0.4;
  f.rbox(s, u0, v0, u1, v1, Y0, H, brick, { top: K(c, '#8f8d88') });
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.034, stone);
  const n = 6, w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    archWin(c, u0 + (i + 0.5) * w, Y0 + 0.11, v1, w * 0.27, 0.18, stone, rgb('#69808c'), i % 2 ? 2.45 : 2.32);
    f.rbox(s, u0 + i * w - 0.012, v1, u0 + i * w + 0.012, v1 + 0.018, Y0 + 0.034, H - 0.05, brick, { top: stone });
  }
  f.rbox(s, u1 - 0.012, v1, u1 + 0.012, v1 + 0.018, Y0 + 0.034, H - 0.05, brick, { top: stone });
  f.rbox(s, u0 - 0.018, v0 - 0.018, u1 + 0.018, v1 + 0.024, Y0 + H - 0.016, 0.03, stone);
  // roof monitor
  const m: Rect = [u0 + 0.1, v0 + 0.12, u1 - 0.1, v1 - 0.1];
  f.rbox(s, m[0], m[1], m[2], m[3], Y0 + H + 0.012, 0.06, dark);
  glass(c, 0, m[3], m[0] + 0.01, m[2] - 0.01, Y0 + H + 0.024, Y0 + H + 0.066, 12, rgb('#86a6b4'), dark, 2.4);
  f.rbox(s, m[0] - 0.015, m[1] - 0.015, m[2] + 0.015, m[3] + 0.015, Y0 + H + 0.072, 0.012, dark, { top: K(c, '#a6adb2') });
  // chimneys with rings of light
  for (const [i, u] of [u1 + 0.17, u1 + 0.41].entries()) {
    const v = -hv * 0.42;
    f.box(s, u, Y0, v, 0.17, 0.16, 0.17, brick, { top: stone });
    f.cyl(s, u, Y0 + 0.16, v, 0.062, 0.72, brick, 14, 0.044);
    f.cyl(s, u, Y0 + 0.82, v, 0.0545, 0.03, stone, 14, 0.0537);
    for (let k = 0; k < 4; k++) {
      const y = Y0 + 0.28 + k * 0.14, q = 0.062 - 0.018 * ((y - Y0 - 0.16) / 0.72) + 0.004;
      tubeRingRound(c, u, v, q, y, i ? N.cyan : N.pink, HUE);
    }
  }
  // boiler annex: main entrance with rig lights
  const a: Rect = [u1 + 0.03, -hv * 0.12, hu * 0.92, v1 + 0.02];
  f.rbox(s, a[0], a[1], a[2], a[3], Y0, 0.19, dark, { top: K(c, '#a6adb2') });
  glass(c, 0, a[3], a[0] + 0.02, a[2] - 0.02, Y0 + 0.01, Y0 + 0.11, 6, rgb('#77808c'), stone, 2.55);
  sign(c, a[0] + 0.03, a[2] - 0.03, a[3], Y0 + 0.124, 0.052, K(c, '#474d5a'), N.pink, 5);
  f.rbox(s, a[0], a[3] + 0.015, a[2], a[3] + 0.1, Y0 + 0.112, 0.01, stone);
  // queue barriers and bollard lights
  for (let i = 0; i < 9; i++) lamp(c, -hu * 0.84 + i * 0.2, Y0, hv * 0.82, 0.018, 0.05, 0.018, i % 2 ? N.pink : N.cyan, HUE);
  f.tree(-hu * 0.84, -hv * 0.4, 0.5, 0.3, false, Y0);
}

/** 42. Disco dome: a mirrored geodesic hall between two low swept wings. */
function buildMirrorDome(lot: Lot): void {
  const c = mk(lot, 461, '#a6a4ac');
  const { f, s } = c;
  const { hu, hv } = c;
  const plum = K(c, '#8a5a9a'), pale = K(c, '#e6dcea'), gold = K(c, '#dcae52');
  // wings: two rows of falling roof planes
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) {
    const a = 0.24 + i * 0.22, b = a + 0.216, h = 0.23 - i * 0.05;
    const q: Rect = k > 0 ? [a, -hv * (0.74 - i * 0.08), b, hv * (0.44 - i * 0.06)] : [-b, -hv * (0.74 - i * 0.08), -a, hv * (0.44 - i * 0.06)];
    f.rbox(s, q[0], q[1], q[2], q[3], Y0, h, plum, { top: i % 2 ? pale : shade(pale, 0.9) });
    glass(c, 0, q[3], q[0] + 0.012, q[2] - 0.012, Y0 + 0.03, Y0 + h - 0.04, 3, rgb('#7b7f96'), gold, i === 0 ? 2.55 : 0.8);
    tube(c, q[0] + 0.004, q[3] + 0.0005, q[2] - 0.004, q[3] + 0.007, Y0 + h - 0.018, 0.009, [N.pink, N.violet, N.cyan][i], HUE);
    if (k > 0 && i === 2) for (let j = 0; j < 4; j++) pane(c, q[2], q[1] + 0.07 + j * 0.13, 1, 0, -0.04, 0.04, Y0 + 0.035, Y0 + 0.09, rgb('#7b7f96'), 0.8);
  }
  // drum and mirrored dome
  const R = 0.36, cv = -hv * 0.06, dy = Y0 + 0.16;
  f.cyl(s, 0, Y0, cv, R, 0.16, plum, 24);
  f.cyl(s, 0, dy - 0.014, cv, R + 0.014, 0.02, gold, 24, R + 0.014, gold);
  const seg = 20, rings = 7, tones = ['#dfe9f2', '#b8cbe0', '#f6f1fb', '#a9b8d6', '#d6c4e6', '#c4e0e6'];
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2, p = (j / rings) * Math.PI * 0.46, q = ((j + 1) / rings) * Math.PI * 0.46;
    const P = (t: number, e: number): V3 => [Math.cos(t) * Math.cos(e) * R, dy + 0.006 + Math.sin(e) * R * 0.96, cv + Math.sin(t) * Math.cos(e) * R];
    const h = (i * 7 + j * 11 + c.seed) % 23, lit = c.on && h < 5;
    f.quad(lit ? f.b.e : s, P(b, p), P(a, p), P(a, q), P(b, q), lit ? [N.pink, N.cyan, N.white, N.violet, N.amber][h] : K(c, tones[(i * 5 + j * 3) % 6]), lit ? 3.6 : 0);
  }
  f.cyl(s, 0, dy + Math.sin(Math.PI * 0.46) * R * 0.96, cv, 0.06, 0.03, gold, 12, 0.03);
  pole(c, 0, dy + R * 0.98, cv, 0.09, gold, 0.005);
  // entrance portal
  const ev = cv + R;
  f.rbox(s, -0.12, ev - 0.06, 0.12, ev + 0.05, Y0, 0.15, pale, { top: gold });
  arch(c, c.g, 0, Y0 + 0.004, ev + 0.053, 0.07, 0.056, dayGlassTint(rgb('#7b7f96'), WARM_LIT, c.on, 0.15), c.on ? 2.55 : 0, 10);
  tube(c, -0.115, ev + 0.0505, 0.115, ev + 0.056, Y0 + 0.136, 0.009, N.pink, HUE);
  for (let i = 0; i < 6; i++) for (const k of [-1, 1]) lamp(c, k * (0.17 + i * 0.12), Y0 + 0.001, hv * 0.84, 0.04, 0.005, 0.04, i % 2 ? N.pink : N.cyan, 3.5);
  for (const k of [-1, 1]) f.tree(k * hu * 0.88, hv * 0.36, 0.4, 0.5, false, Y0);
}

/** 43. Converted picture palace: a stepped Deco tower with a lit fin, a big marquee and a long plain auditorium. */
function buildCinemaClub(lot: Lot): void {
  const c = mk(lot, 463, '#aaa59b');
  const { f, s } = c;
  const { hu, hv } = c;
  const cream = K(c, '#f0dfba'), red = K(c, '#c14b43'), blue = K(c, '#3f6d9a'), brick = K(c, '#b87a58');
  // auditorium
  const a: Rect = [-hu * 0.24, -hv * 0.84, hu * 0.92, hv * 0.36];
  f.rbox(s, a[0], a[1], a[2], a[3], Y0, 0.3, brick);
  pitchedRoof(f, a[0], a[1], a[2], a[3], Y0 + 0.3, 0.09, K(c, '#7b8b94'), { kind: 'gable', ridgeU: true, overhang: 0.012, trim: cream, gableWall: brick });
  for (let i = 0; i < 6; i++) {
    const u = a[0] + 0.12 + i * ((a[2] - a[0] - 0.18) / 5);
    f.rbox(s, u - 0.016, a[3], u + 0.016, a[3] + 0.02, Y0, 0.27, cream);
    if (i < 5) {
      const m = u + (a[2] - a[0] - 0.18) / 10;
      // painted wall panels, dancers' ribbon of colour along the wall
      onWall(c, 0, a[3], m - 0.065, m + 0.065, Y0 + 0.1, Y0 + 0.24, K(c, ['#3f6d9a', '#e08a4a', '#c14b43', '#4a9a8a', '#8a5aa8'][i]), 3.14, 0.004);
      tube(c, m - 0.05, a[3] + 0.0045, m + 0.05, a[3] + 0.0095, Y0 + 0.13 + (i % 3) * 0.034, 0.012, [N.amber, N.cyan, N.pink][i % 3], HUE);
    }
  }
  windowRows(f, a[0], a[1], a[2], a[3], 1, [Y0 + 0.05, Y0 + 0.17], c.seed, { bays: 4, wFrac: 0.4, winH: 0.06, col: rgb('#5f7686'), lit: c.lit, sill: cream });
  // stepped front tower
  const t0 = -hu * 0.9, t1 = -hu * 0.18, tv = hv * 0.5;
  [[0, 0.34], [0.09, 0.44], [0.19, 0.54]].forEach(([k, h], i) => {
    f.rbox(s, t0 + k, -hv * 0.7 + i * 0.03, t1 - k, tv - i * 0.012, Y0, h, i % 2 ? shade(cream, 0.94) : cream, { top: blue });
    f.rbox(s, t0 + k - 0.006, -hv * 0.7 + i * 0.03 - 0.006, t1 - k + 0.006, tv - i * 0.012 + 0.006, Y0 + h - 0.026, 0.012, red);
  });
  const cu = (t0 + t1) / 2;
  for (const k of [-1, 1]) for (let i = 0; i < 2; i++) pane(c, cu + k * (0.12 + i * 0.1), tv - (i ? 0 : 0) + 0.001, 0, 1, -0.026, 0.026, Y0 + 0.19, Y0 + 0.29, rgb('#5f7686'), 2.4, 0.004);
  f.rbox(s, cu - 0.024, tv - 0.08, cu + 0.024, tv + 0.05, Y0 + 0.17, 0.5, red, { top: cream });
  for (let i = 0; i < 7; i++) tube(c, cu - 0.017, tv + 0.0505, cu + 0.017, tv + 0.057, Y0 + 0.2 + i * 0.065, 0.044, i % 2 ? N.amber : N.pink, HUE);
  for (const k of [-1, 1]) tube(c, cu + k * 0.027 - 0.0025, tv - 0.06, cu + k * 0.027 + 0.0025, tv + 0.046, Y0 + 0.62, 0.014, N.cyan, HUE);
  // marquee over the doors
  const md = Math.min(hv - 0.05, tv + 0.16);
  f.rbox(s, t0 + 0.03, tv - 0.01, t1 - 0.03, md, Y0 + 0.118, 0.05, red, { top: cream });
  f.rbox(s, t0 + 0.05, md, t1 - 0.05, md + 0.004, Y0 + 0.127, 0.032, K(c, '#fff6de'));
  letters(c, t0 + 0.07, t1 - 0.07, md + 0.006, Y0 + 0.132, Y0 + 0.154, N.red, 9);
  if (c.on) f.rbox(f.b.e, t0 + 0.05, tv + 0.01, t1 - 0.05, md - 0.02, Y0 + 0.114, 0.004, WARM, { e: 2.52 });
  glass(c, 0, tv, t0 + 0.05, t1 - 0.05, Y0 + 0.01, Y0 + 0.106, 7, rgb('#80755f'), red, 2.55);
  for (let i = 0; i < 4; i++) planter(c, hu * 0.02 + i * 0.25, Y0, hv * 0.76, 0.16, 0.036, blue);
  // stage-door windows, rain pipes and casks behind the auditorium
  detail(f, () => {
    for (let i = 0; i < 5; i++) pane(c, a[0] + 0.12 + i * ((a[2] - a[0] - 0.18) / 4), a[1], 0, -1, -0.022, 0.022, Y0 + 0.15, Y0 + 0.21, rgb('#5f7686'), 2.4);
    wallKit(f, a[0], a[1], a[2], a[3], Y0, Y0 + 0.3, { pipe: shade(brick, 0.6), trim: cream, door: blue, hu, hv, front: false });
    drums(f, hu * 0.7, Y0, hv * 0.52, 3, K(c, '#8c6a44'), true);
  });
}

/** 44. Warehouse rave hall: four saw-tooth roof lights, each lit in its own colour, loading doors and a container bar. */
function buildSawtoothClub(lot: Lot): void {
  const c = mk(lot, 467, '#9b9da0');
  const { f, s } = c;
  const { hu, hv } = c;
  const wall = K(c, '#93a0aa'), conc = K(c, '#d5d2ca'), orange = K(c, '#e88a3c');
  // teeth face right (+u): built bay by bay
  const u0 = -hu * 0.92, u1 = hu * 0.62, v0 = -hv * 0.84, v1 = hv * 0.42, H = 0.21, rise = 0.13;
  f.rbox(s, u0, v0, u1, v1, Y0, H, wall);
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.05, conc);
  const n = 5, d = (u1 - u0) / n, tone = [N.pink, N.amber, N.green, N.cyan, N.violet];
  for (let i = 0; i < n; i++) {
    const a = u0 + i * d + 0.001, b = u0 + (i + 1) * d - 0.001, y = Y0 + H;
    f.quad(s, [a, y, v1], [b, y + rise, v1], [b, y + rise, v0], [a, y, v0], K(c, i % 2 ? '#b9c2c6' : '#a8b2b8'));
    f.tri(s, [a, y, v1], [b, y, v1], [b, y + rise, v1], wall);
    f.tri(s, [b, y, v0], [a, y, v0], [b, y + rise, v0], wall);
    f.quad(s, [b, y, v1], [b, y, v0], [b, y + rise, v0], [b, y + rise, v1], conc);
    for (let k = 0; k < 4; k++) {
      const p = v0 + 0.02 + k * ((v1 - v0 - 0.03) / 4), q = p + (v1 - v0 - 0.03) / 4 - 0.012;
      f.quad(c.on ? f.b.e : c.g, [b + 0.003, y + 0.014, q], [b + 0.003, y + 0.014, p], [b + 0.003, y + rise - 0.014, p], [b + 0.003, y + rise - 0.014, q], c.on ? tone[i] : K(c, '#7f9fb0'), c.on ? 3.6 : 0);
    }
    // coloured edge light on the street side of the slope, and a loading door per bay
    if (c.on) emitStrut(f, f.b.e, [a + 0.01, y + 0.008, v1 + 0.006], [b - 0.004, y + rise - 0.004, v1 + 0.006], 0.004, tone[i], HUE);
    else emitStrut(f, s, [a + 0.01, y + 0.008, v1 + 0.006], [b - 0.004, y + rise - 0.004, v1 + 0.006], 0.004, shade(tone[i], 0.55));
    f.face(s, 0, v1, 0, 1, a + d * 0.2, b - d * 0.2, Y0 + 0.004, Y0 + 0.14, i === 2 ? orange : K(c, '#6f7d88'), 0, 0.0085);
    detail(f, () => {
      for (let k = 1; k < 6; k++) f.face(s, 0, v1, 0, 1, a + d * 0.2, b - d * 0.2, Y0 + k * 0.022, Y0 + k * 0.022 + 0.003, K(c, '#54606a'), 0, 0.0105);
    });
    if (i === 2) pane(c, 0, v1, 0, 1, a + d * 0.3, b - d * 0.3, Y0 + 0.006, Y0 + 0.11, rgb('#7b7564'), 2.55, 0.0125);
    lamp(c, (a + b) / 2, Y0 + 0.155, v1 + 0.012, 0.03, 0.01, 0.018, WARM);
  }
  const mid = u0 + 2.5 * d;
  sign(c, mid - 0.13, mid + 0.13, v1, Y0 + 0.17, 0.05, K(c, '#454c58'), N.pink, 5);
  // yard: container bar, bass-bin wall, benches
  const y0 = u1 + 0.05;
  f.rbox(s, y0, -hv * 0.7, hu * 0.92, -hv * 0.4, Y0, 0.12, orange, { top: shade(orange, 1.15) });
  pane(c, (y0 + hu * 0.92) / 2, -hv * 0.4, 0, 1, -0.1, 0.1, Y0 + 0.045, Y0 + 0.1, rgb('#7b7564'), 2.55);
  f.rbox(s, y0, -hv * 0.7, hu * 0.92, -hv * 0.4, Y0 + 0.1215, 0.12, K(c, '#4a94a8'), { top: K(c, '#6fb4c4') });
  for (let i = 0; i < 3; i++) table(c, y0 + 0.05 + (i % 2) * 0.13, Y0, -hv * 0.1 + i * 0.13);
  for (let i = 0; i < 4; i++) f.box(s, -hu * 0.8 + i * 0.4, Y0, hv * 0.8, 0.2, 0.024, 0.03, i % 2 ? orange : conc);
  for (let i = 0; i < 2; i++) stack(c, u0 + 0.06, v0 + 0.08 + i * 0.12, Y0 + H + 0.02, 0.16, K(c, '#7f8b94'), 0.036);
  // back-wall windows, a fire door, kegs and a queue rail
  detail(f, () => {
    for (let i = 0; i < n; i++) pane(c, u0 + (i + 0.5) * d, v0, 0, -1, -d * 0.2, d * 0.2, Y0 + 0.09, Y0 + 0.16, rgb('#7b7564'), 2.55);
    wallKit(f, u0, v0, u1, v1, Y0, Y0 + H, { pipe: K(c, '#5f6a72'), trim: conc, door: orange, hu, hv });
    drums(f, u1 + 0.03, Y0, hv * 0.3, 4, K(c, '#aab4b8'), false);
    rail(f, u0 + 0.1, mid - 0.12, Y0, v1 + 0.085, K(c, '#454c58'));
    rail(f, mid + 0.12, u1 - 0.1, Y0, v1 + 0.085, K(c, '#454c58'));
  });
}

/** 45. Whitewashed island beach club: open court with a dance floor, pool, palms, day beds and a curved bar wall. */
function buildBeachClub(lot: Lot): void {
  const c = mk(lot, 479, '#ecdcb4');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#fdfaf1'), wood = K(c, '#c0905c'), blue = K(c, '#3f8fc0'), thatch = K(c, '#d3ad68');
  const cubo = (u0: number, v0: number, u1: number, v1: number, h: number): void => {
    f.rbox(s, u0, v0, u1, v1, Y0, h, white, { top: K(c, '#f0e6d2') });
    edge(c, [u0, v0, u1, v1], Y0 + h, white, 0.018, 0.012);
  };
  const v0 = -hv * 0.88;
  cubo(-hu * 0.92, v0, -hu * 0.52, -hv * 0.1, 0.24);
  cubo(-hu * 0.52 + 0.002, v0 + 0.02, hu * 0.1, -hv * 0.38, 0.15);
  cubo(hu * 0.1 + 0.002, v0 + 0.004, hu * 0.42, -hv * 0.2, 0.2);
  for (let i = 0; i < 4; i++) arch(c, c.g, -hu * 0.44 + i * 0.15, Y0 + 0.004, -hv * 0.38 + 0.004, 0.046, 0.05, dayGlassTint(rgb('#7d7a68'), WARM_LIT, c.on, 0.15), c.on ? 2.55 : 0);
  for (const [u, v] of [[-hu * 0.8, -hv * 0.1], [-hu * 0.64, -hv * 0.1]]) archWin(c, u, Y0 + 0.13, v, 0.026, 0.036, blue, rgb('#69828f'), 2.4);
  door(c, -hu * 0.72, -hv * 0.1, Y0, 0.07, 0.085, blue, white);
  pane(c, hu * 0.26, -hv * 0.2, 0, 1, -0.1, 0.1, Y0 + 0.02, Y0 + 0.11, rgb('#7d7a68'), 2.55);
  // flat roof terrace on the tall block: day beds under a reed shade
  const ru = -hu * 0.72, rv = -hv * 0.5, rt = Y0 + 0.24;
  for (const a of [-0.13, 0.13]) for (const b of [-0.1, 0.02]) f.box(s, ru + a, rt, rv + b, 0.01, 0.1, 0.01, wood);
  f.rbox(s, ru - 0.15, rv - 0.12, ru + 0.15, rv + 0.04, rt + 0.1, 0.01, thatch);
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.rbox(s, ru - 0.146 + i * 0.0345, rv - 0.124, ru - 0.13 + i * 0.0345, rv + 0.044, rt + 0.108, 0.006, shade(thatch, 0.84));
  });
  for (const k of [-1, 1]) {
    f.box(s, ru + k * 0.065, rt, rv + 0.06, 0.08, 0.022, 0.13, wood, { top: k > 0 ? K(c, '#f2b98a') : white });
    lamp(c, ru + k * 0.125, rt + 0.078, rv + 0.034, 0.014, 0.022, 0.014);
  }
  // roof terrace over the arcade with a thatched DJ booth
  for (const k of [-0.09, 0.09]) for (const q of [-0.05, 0.05]) f.box(s, -hu * 0.2 + k, Y0 + 0.15, -hv * 0.62 + q, 0.01, 0.1, 0.01, wood);
  f.hip(s, -hu * 0.2, Y0 + 0.25, -hv * 0.62, 0.28, 0.2, 0.09, thatch);
  f.rbox(s, -hu * 0.2 - 0.07, -hv * 0.62 + 0.03, -hu * 0.2 + 0.07, -hv * 0.62 + 0.055, Y0 + 0.15, 0.04, wood);
  // dance floor with light squares
  const fx = -hu * 0.4, fz = -hv * 0.16, q = 0.085;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    const k = (i * 3 + j * 5) % 7, col = [N.pink, N.cyan, N.violet, N.amber][k % 4], u = fx + i * q, v = fz + j * q;
    if (c.on && k < 4) f.rbox(f.b.e, u, v, u + q - 0.006, v + q - 0.006, Y0, 0.008, col, { e: 3.5 });
    else f.rbox(s, u, v, u + q - 0.006, v + q - 0.006, Y0, 0.008, (i + j) % 2 ? wood : shade(wood, 1.15));
  }
  // pool with loungers and round thatch umbrellas
  const p: Rect = [hu * 0.26, hv * 0.06, hu * 0.88, hv * 0.62];
  f.rbox(s, p[0] - 0.02, p[1] - 0.02, p[2] + 0.02, p[3] + 0.02, Y0, 0.01, white);
  if (c.on) f.flat(f.b.e, p[0], p[1], p[2], p[3], Y0 + 0.0125, rgb('#2ea6c6'), 3.26);
  else f.flat(s, p[0], p[1], p[2], p[3], Y0 + 0.0125, K(c, '#4fc0d8'));
  for (let i = 0; i < 5; i++) {
    const u = hu * 0.28 + i * 0.14, v = hv * 0.8;
    f.box(s, u, Y0 + 0.01, v, 0.036, 0.012, 0.09, white, { top: i % 2 ? blue : K(c, '#f2b98a') });
    if (i % 2) {
      pole(c, u, Y0, v, 0.12, wood, 0.005);
      f.cyl(s, u, Y0 + 0.11, v, 0.068, 0.04, thatch, 10, 0.006);
    }
  }
  for (const [u, v, h] of [[hu * 0.56, -hv * 0.52, 0.34], [hu * 0.76, -hv * 0.7, 0.42], [hu * 0.86, -hv * 0.3, 0.3], [-hu * 0.88, hv * 0.2, 0.32], [-hu * 0.6, hv * 0.72, 0.26], [hu * 0.08, hv * 0.72, 0.28]] as const) palm(c, u, v, Y0, h, 1.15);
  if (!c.boarded) festoon(c, [-hu * 0.5, Y0 + 0.16, hv * 0.5], [hu * 0.12, Y0 + 0.16, hv * 0.5], 14, 0.04, [WARM, N.pink]);
  for (const u of [-hu * 0.5, hu * 0.12]) pole(c, u, Y0, hv * 0.5, 0.165, wood, 0.005);
  // low white wall and gate to the street
  for (const [a, b] of [[-hu * 0.94, -hu * 0.3], [-hu * 0.12, hu * 0.94]]) f.rbox(s, a, hv * 0.89, b, hv * 0.89 + 0.02, Y0, 0.04, white);
  for (const u of [-hu * 0.3, -hu * 0.12]) f.box(s, u, Y0, hv * 0.89 + 0.01, 0.034, 0.1, 0.034, white, { top: blue });
}

/** 46. Superclub: a tilted-looking stack with a glass cube of coloured light floating on a dark ribbed base. */
function buildCubeClub(lot: Lot): void {
  const c = mk(lot, 487, '#a3a6ac');
  const { f, s } = c;
  const { hu, hv } = c;
  const base = K(c, '#667081'), pale = K(c, '#dfe2e6');
  const b: Rect = [-hu * 0.9, -hv * 0.8, hu * 0.8, hv * 0.44];
  f.rbox(s, b[0], b[1], b[2], b[3], Y0, 0.2, base, { top: K(c, '#aeb6c0') });
  edge(c, b, Y0 + 0.2, pale, 0.02);
  for (let i = 0; i <= 30; i++) f.rbox(s, b[0] + i * ((b[2] - b[0] - 0.012) / 30), b[3], b[0] + i * ((b[2] - b[0] - 0.012) / 30) + 0.012, b[3] + (i % 3 ? 0.008 : 0.018), Y0 + 0.124, 0.076, shade(base, i % 2 ? 1.2 : 1.05));
  for (let i = 0; i < 8; i++) f.rbox(s, b[2], b[1] + 0.03 + i * 0.075, b[2] + 0.01, b[1] + 0.05 + i * 0.075, Y0, 0.2, shade(base, 1.2));
  glass(c, 0, b[3], b[0] + 0.03, b[2] - 0.03, Y0 + 0.01, Y0 + 0.112, 14, rgb('#7a8592'), pale, 2.55);
  // light cube: panels in a drifting colour field
  const q: Rect = [-hu * 0.52, -hv * 0.68, hu * 0.16, hv * 0.6], y = Y0 + 0.23, H = 0.4;
  f.rbox(s, q[0] + 0.06, q[1] + 0.06, q[2] - 0.06, b[3] - 0.04, Y0 + 0.2, 0.03, base);
  f.rbox(s, q[0], q[1], q[2], q[3], y, H, K(c, '#8b97b0'), { top: pale });
  const field = (i: number, j: number): RGB => {
    const k = Math.sin(i * 0.7 + j * 0.5 + c.seed) + Math.cos(j * 0.9 - i * 0.3);
    return k > 0.9 ? N.pink : k > 0.1 ? N.violet : k > -0.8 ? N.blue : N.cyan;
  };
  const cells = (side: number, a0: number, a1: number, n: number): void => {
    const w = (a1 - a0) / n, m = 5, h = (H - 0.03) / m;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const lo = a0 + i * w + 0.004, hi = a0 + (i + 1) * w - 0.004, yy = y + 0.015 + j * h + 0.004, col = field(i + side * 5, j);
      const bat = c.on ? f.b.e : s, cc = c.on ? shade(col, 0.6) : K(c, ['#a5b8d8', '#c0b5e0', '#e0b8d4', '#a8d4dc'][(i * 2 + j * 3 + side) % 4]), e = c.on ? 3.42 + 0.1 * ((i + j) % 3) : 0;
      if (side === 0) f.face(bat, 0, q[3], 0, 1, lo, hi, yy, yy + h - 0.008, cc, e, 0.004);
      else f.face(bat, q[2], (q[1] + q[3]) / 2, 1, 0, lo, hi, yy, yy + h - 0.008, cc, e, 0.004);
    }
  };
  cells(0, q[0] + 0.012, q[2] - 0.012, 7);
  cells(1, -(q[3] - q[1]) / 2 + 0.012, (q[3] - q[1]) / 2 - 0.012, 7);
  edge(c, q, y + H, pale, 0.024);
  // roof: a plant row behind a louvred screen, and rooflights over the dance hall
  const rm = (q[0] + q[2]) / 2, rz = q[1] + 0.13;
  for (const k of [-1, 0, 1]) plant(c, rm + k * 0.18, rz, y + H);
  f.rbox(s, q[0] + 0.05, rz + 0.055, q[2] - 0.05, rz + 0.065, y + H, 0.05, K(c, '#8b97b0'));
  for (let i = 0; i < 3; i++) {
    const v = rz + 0.16 + i * 0.125;
    f.rbox(s, q[0] + 0.09, v - 0.035, q[2] - 0.09, v + 0.035, y + H, 0.016, base);
    if (c.on) f.flat(f.b.e, q[0] + 0.1, v - 0.026, q[2] - 0.1, v + 0.026, y + H + 0.019, [N.violet, N.pink, N.blue][i], 3.4);
    else f.flat(c.g, q[0] + 0.1, v - 0.026, q[2] - 0.1, v + 0.026, y + H + 0.019, K(c, '#7f9fb0'));
  }
  // terrace on the base, ramped steps, light masts
  const tz = Y0 + 0.2;
  bar(c, hu * 0.3, -hv * 0.6, hu * 0.62, -hv * 0.52, tz, K(c, '#e0668f'), N.pink);
  for (let i = 0; i < 4; i++) shadeTable(c, hu * 0.28 + i * 0.14, tz, -hv * 0.12 + (i % 2) * 0.12, i % 2 ? pale : K(c, '#e0668f'), 0.055);
  sign(c, hu * 0.3, hu * 0.72, b[3] + 0.018, Y0 + 0.13, 0.058, K(c, '#4a5264'), N.cyan, 5);
  for (let i = 0; i < 5; i++) {
    const u = -hu * 0.84 + i * hu * 0.42;
    pole(c, u, Y0, hv * 0.84, 0.18, STEEL, 0.006);
    lamp(c, u, Y0 + 0.18, hv * 0.84, 0.02, 0.05, 0.02, i % 2 ? N.cyan : N.pink, HUE);
  }
}

/** 47. Container yard club: stacked shipping containers round an open dance yard under a lighting truss and canopy. */
function buildContainerClub(lot: Lot): void {
  const c = mk(lot, 491, '#a09c93');
  const { f, s } = c;
  const { hu, hv } = c;
  const cols = ['#d9583f', '#2f8fa8', '#efb23c', '#5f9f5a', '#8a5fae', '#e8e0cd'].map((h) => K(c, h));
  let j = 0;
  const box = (u0: number, v0: number, u1: number, v1: number, y: number, k: number): void => {
    const col = cols[k % 6], o = (j++ % 4) * 0.0007;
    f.rbox(s, u0 + o, v0 + o, u1 - o, v1 - o, y, 0.118, col, { top: shade(col, 1.1) });
    const long = u1 - u0 > v1 - v0;
    detail(f, () => {
      const n = 9;
      for (let i = 0; i < n; i++) {
        if (long) f.rbox(s, u0 + 0.02 + i * ((u1 - u0 - 0.04) / (n - 1)) - 0.004, v1, u0 + 0.02 + i * ((u1 - u0 - 0.04) / (n - 1)) + 0.004, v1 + 0.004, y + 0.012, 0.094, shade(col, 0.84));
        else f.rbox(s, u1, v0 + 0.02 + i * ((v1 - v0 - 0.04) / (n - 1)) - 0.004, u1 + 0.004, v0 + 0.02 + i * ((v1 - v0 - 0.04) / (n - 1)) + 0.004, y + 0.012, 0.094, shade(col, 0.84));
      }
    });
  };
  const win = (u: number, v: number, w: number, y: number, e = 2.55): void => pane(c, u, v, 0, 1, -w, w, y + 0.03, y + 0.095, rgb('#7b7a6a'), e, 0.0065);
  const h = 0.1195, V = -hv * 0.84;
  // back wall, three high at the left
  for (let i = 0; i < 4; i++) box(-hu * 0.92 + i * 0.46, V, -hu * 0.92 + i * 0.46 + 0.45, V + 0.17, Y0, i);
  for (let i = 0; i < 3; i++) box(-hu * 0.92 + i * 0.5, V, -hu * 0.92 + i * 0.5 + 0.45, V + 0.17, Y0 + h, i + 3);
  box(-hu * 0.8, V, -hu * 0.8 + 0.45, V + 0.17, Y0 + 2 * h, 2);
  win(-hu * 0.8 + 0.22, V + 0.17, 0.17, Y0 + 2 * h, 0.86);
  win(-hu * 0.18, V + 0.17, 0.17, Y0 + h, 0.86);
  win(hu * 0.3, V + 0.17, 0.17, Y0 + h, 0.7);
  // wings coming forward
  box(-hu * 0.92, V + 0.18, -hu * 0.92 + 0.17, V + 0.64, Y0, 5);
  box(-hu * 0.92, V + 0.18, -hu * 0.92 + 0.17, V + 0.64, Y0 + h, 0);
  box(hu * 0.92 - 0.17, V + 0.18, hu * 0.92, V + 0.64, Y0, 4);
  win(-hu * 0.92 + 0.085, V + 0.64, 0.055, Y0, 2.55);
  win(-hu * 0.92 + 0.085, V + 0.64, 0.055, Y0 + h, 0.86);
  win(hu * 0.92 - 0.085, V + 0.64, 0.055, Y0, 2.55);
  // bars in the ground-floor boxes
  for (const u of [-hu * 0.42, hu * 0.02, hu * 0.46]) {
    win(u, V + 0.17, 0.15, Y0);
    f.rbox(s, u - 0.16, V + 0.182, u + 0.16, V + 0.21, Y0, 0.034, K(c, '#c79a66'));
  }
  // roof terrace on the right wing
  const ty = Y0 + h;
  balustrade(c, [hu * 0.92 - 0.17, V + 0.18, hu * 0.92, V + 0.64], ty, [0, 1, 3]);
  for (let i = 0; i < 3; i++) table(c, hu * 0.92 - 0.085, ty, V + 0.27 + i * 0.13);
  // truss over the yard, a tensile canopy and moving-head lights
  const a = -hu * 0.66, b = hu * 0.66, z0 = V + 0.24, z1 = hv * 0.5, ry = Y0 + 0.34;
  for (const u of [a, b]) for (const v of [z0, z1]) {
    f.box(c.m, u, Y0, v, 0.03, ry - Y0, 0.03, K(c, '#c3cad0'));
    f.box(s, u, Y0, v, 0.06, 0.03, 0.06, K(c, '#cfcac0'));
  }
  for (const v of [z0, z1]) {
    for (const d of [0, 0.034]) f.rbox(c.m, a, v - 0.005, b, v + 0.005, ry + d, 0.008, K(c, '#c3cad0'));
    detail(f, () => {
      for (let i = 0; i < 16; i++) emitStrut(f, c.m, [a + (i / 16) * (b - a), i % 2 ? ry + 0.036 : ry + 0.004, v], [a + ((i + 1) / 16) * (b - a), i % 2 ? ry + 0.004 : ry + 0.036, v], 0.003, K(c, '#aab3ba'));
    });
    for (let i = 0; i < 8; i++) lamp(c, a + 0.08 + i * ((b - a - 0.16) / 7), ry - 0.024, v, 0.026, 0.022, 0.026, [N.pink, N.cyan, N.amber, N.violet][i % 4], HUE);
  }
  const n = 6, zm = (z0 + z1) / 2, cv = K(c, '#fbf4e4');
  for (let i = 0; i < n; i++) {
    const p = a + (i / n) * (b - a), q = a + ((i + 1) / n) * (b - a), m = (p + q) / 2;
    if (i % 2) continue;
    const lo = ry + 0.044, hi = ry + 0.12;
    for (const [A, B, D] of [[[p, lo, z1], [q, lo, z1], [m, hi, zm]], [[q, lo, z1], [q, lo, z0], [m, hi, zm]], [[q, lo, z0], [p, lo, z0], [m, hi, zm]], [[p, lo, z0], [p, lo, z1], [m, hi, zm]]] as [V3, V3, V3][]) {
      f.tri(s, A, B, D, i % 4 ? cv : shade(cols[2], 1.05));
      f.tri(s, A, D, B, shade(cv, 0.8));
    }
  }
  // floor and gate
  patch(c, [a + 0.04, z0 + 0.04, b - 0.04, z1 - 0.04], '#7f7a86');
  for (let i = 0; i < 5; i++) lamp(c, a + 0.16 + i * ((b - a - 0.32) / 4), Y0 + 0.004, zm, 0.08, 0.004, 0.08, [N.violet, N.pink, N.cyan][i % 3], 3.5);
  const gv = hv * 0.86;
  for (const k of [-1, 1]) box(k > 0 ? 0.16 : -0.6, gv - 0.03, k > 0 ? 0.6 : -0.16, gv + 0.03, Y0, k > 0 ? 1 : 2);
  f.rbox(c.m, -0.17, gv - 0.012, 0.17, gv + 0.012, Y0 + 0.17, 0.05, K(c, '#525b66'));
  letters(c, -0.14, 0.14, gv + 0.0145, Y0 + 0.18, Y0 + 0.21, N.pink, 5);
  for (const k of [-1, 1]) f.box(c.m, k * 0.15, Y0, gv, 0.014, 0.17, 0.014, K(c, '#c3cad0'));
}

const PASS_3: CivicStyleEntry[] = [
  { id: 'pool_eight_ball', label: 'Eight-Ball Pool Hall', style: 'Brick hall with a giant ball over the door', fn: buildEightBallHall, structure: 'pool_hall', minEra: 2 },
  { id: 'pool_snooker_club', label: 'Lantern Roof Snooker Club', style: 'Edwardian brick with shaped gables', fn: buildSnookerClub, structure: 'pool_hall', minEra: 2 },
  { id: 'pool_rack_roof', label: 'Rack Roof Pool Hall', style: 'Triangular hall with racked balls on the roof', fn: buildRackRoofHall, structure: 'pool_hall', minEra: 4 },
  { id: 'pool_upstairs_parlour', label: 'Upstairs Billiard Parlour', style: 'Arched hall over a row of shops', fn: buildUpstairsBilliards, structure: 'pool_hall', minEra: 2 },
  { id: 'pool_tin_barn', label: 'Tin Barn Pool Bar', style: 'Half-round roadside hall with a false front', fn: buildPoolBarn, structure: 'pool_hall', minEra: 2 },
  { id: 'pool_cue_club', label: 'Timber Fin Cue Club', style: 'Glass hall behind leaning timber fins', fn: buildCueClub, structure: 'pool_hall', minEra: 4 },
  { id: 'card_mahjong_lane', label: 'Lane House Mahjong Parlour', style: 'Shanghai shikumen lane houses', fn: buildMahjongParlour, structure: 'card_room', minEra: 2 },
  { id: 'card_bridge_villa', label: 'Four Suits Bridge Club', style: 'Garden villa with suit-shaped beds', fn: buildBridgeClub, structure: 'card_room', minEra: 2 },
  { id: 'card_domino_verandah', label: 'Verandah Domino Hall', style: 'Caribbean timber house on posts', fn: buildDominoHall, structure: 'card_room', minEra: 2 },
  { id: 'card_poker_chips', label: 'Chip Stack Poker Room', style: 'Round pavilions like stacks of chips', fn: buildPokerChips, structure: 'card_room', minEra: 4 },
  { id: 'card_tarock_cafe', label: 'Corner Dome Tarock Café', style: 'Viennese coffee house with a copper dome', fn: buildTarockCafe, structure: 'card_room', minEra: 2 },
  { id: 'card_whist_hall', label: 'Whist Drive Village Hall', style: 'Timber village hall with a bellcote', fn: buildWhistHall, structure: 'card_room', minEra: 2 },
  { id: 'nightclub_power_station', label: 'Turbine Hall Club', style: 'Converted power station with twin chimneys', fn: longSide(buildPowerStationClub), structure: 'nightclub', minEra: 4 },
  { id: 'nightclub_mirror_dome', label: 'Mirror Dome Disco', style: 'Mirrored dome between swept wings', fn: longSide(buildMirrorDome), structure: 'nightclub', minEra: 3 },
  { id: 'nightclub_picture_palace', label: 'Picture Palace Club', style: 'Converted Deco cinema', fn: longSide(buildCinemaClub), structure: 'nightclub', minEra: 3 },
  { id: 'nightclub_sawtooth', label: 'Five Colours Warehouse Club', style: 'Saw-tooth works lit bay by bay', fn: longSide(buildSawtoothClub), structure: 'nightclub', minEra: 3 },
  { id: 'nightclub_beach_court', label: 'White Island Beach Club', style: 'Whitewashed open-air court with a pool', fn: longSide(buildBeachClub), structure: 'nightclub', minEra: 3 },
  { id: 'nightclub_light_cube', label: 'Light Cube Superclub', style: 'Cube of coloured panels on a ribbed base', fn: longSide(buildCubeClub), structure: 'nightclub', minEra: 4 },
  { id: 'nightclub_container_yard', label: 'Container Yard Club', style: 'Stacked containers round a covered yard', fn: longSide(buildContainerClub), structure: 'nightclub', minEra: 4 },
];

/* ========================================================================================== */
/* LOFT APARTMENTS                                                                             */
/* ========================================================================================== */

/** Rooflights and plant that keep a big flat roof from reading as a bare sheet (nothing on one-tile lots). */
function roofBits(c: C, r: Rect, y: number, frame: RGB): void {
  if (c.sz < 2) return;
  const { f, s } = c;
  const nu = Math.max(1, Math.round((r[2] - r[0]) / 0.42)), nv = Math.max(1, Math.round((r[3] - r[1]) / 0.42)), du = (r[2] - r[0]) / nu, dv = (r[3] - r[1]) / nv;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = r[0] + (i + 0.5) * du, v = r[1] + (j + 0.5) * dv, k = (i * 2 + j * 3 + Math.round(y * 10)) % 4;
    if (k === 0) plant(c, u, v, y);
    else if (k === 3) {
      f.box(s, u, y, v, 0.2, 0.014, 0.16, K(c, '#7fae58'));
      for (const q of [-0.06, 0, 0.06]) bush(c, u + q, y + 0.01, v, 0.026, K(c, '#5f9f48'));
    } else {
      f.box(s, u, y, v, 0.18, 0.024, 0.12, frame);
      f.flat(c.g, u - 0.078, v - 0.048, u + 0.078, v + 0.048, y + 0.027, dayGlassTint(rgb('#86a8b6'), WARM_LIT, c.on, 0.1), c.on ? 0.7 : 0);
    }
  }
}

/** 48. Riverside cotton mill: long window bays, an end stair tower with a tank house and corner finials. */
function buildMillLofts(lot: Lot): void {
  const c = mk(lot, 499, '#a5a49c');
  const { f, s } = c;
  const { hu, hv } = c;
  const r = fr(c, -0.86, -0.84, 0.86, 0.44);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#b5694c'), stone = K(c, '#ead9b8'), teal = K(c, '#3d7f86');
  const fl = 4 + c.sz, fh = 0.112;
  const tw = 0.24 + 0.04 * (c.sz - 1);
  const top = walls(c, [u0, v0, u1 - tw * 0.5, v1], Y0, fl, { wall: brick, trim: stone, gh: 0.13, fh, bay: 0.125, wFrac: 0.7, winH: 0.076, win: rgb('#5b7888'), top: K(c, '#a8a297') });
  const nb = Math.round((u1 - tw * 0.5 - u0) / 0.25);
  for (let i = 0; i <= nb; i++) {
    const u = u0 + 0.008 + i * ((u1 - tw - u0 - 0.016) / nb);
    f.rbox(s, u - 0.012, v1, u + 0.012, v1 + 0.014, Y0 + 0.032, top - Y0 - 0.03, shade(brick, 1.08), { top: stone });
  }
  edge(c, [u0, v0, u1 - tw * 0.5, v1], top, stone, 0.032);
  // roof flats set back behind a deck
  const p: Rect = [u0 + 0.1, v0 + 0.1, u1 - tw - 0.08, v0 + (v1 - v0) * 0.6];
  roofBits(c, p, glassBox(c, p, top, 0.09, 0.11, K(c, '#7d8b92'), { frame: teal, e: 0.72 }), stone);
  for (let i = 0; i < 2 * c.sz; i++) shadeTable(c, p[0] + 0.06 + i * ((p[2] - p[0] - 0.12) / (2 * c.sz - 1)), top, v1 - 0.09, i % 2 ? stone : teal, 0.045);
  // stair tower
  const t: Rect = [u1 - tw, v1 - tw + 0.03, u1, v1 + 0.03], th = top - Y0 + 0.17;
  f.rbox(s, t[0], t[1], t[2], t[3], Y0, th, brick);
  for (let i = 0; i < fl + 1; i++) {
    archWin(c, (t[0] + t[2]) / 2, Y0 + 0.15 + i * fh, t[3], 0.026, 0.036, stone, rgb('#5b7888'), 0.7);
    pane(c, t[2], (t[1] + t[3]) / 2, 1, 0, -0.024, 0.024, Y0 + 0.15 + i * fh, Y0 + 0.206 + i * fh, rgb('#5b7888'), 0.6);
  }
  f.rbox(s, t[0] - 0.016, t[1] - 0.016, t[2] + 0.016, t[3] + 0.016, Y0 + th - 0.012, 0.03, stone);
  for (const a of [t[0] + 0.012, t[2] - 0.012]) for (const b of [t[1] + 0.012, t[3] - 0.012]) f.cyl(s, a, Y0 + th + 0.018, b, 0.017, 0.05, stone, 8, 0.002);
  f.hip(s, (t[0] + t[2]) / 2, Y0 + th + 0.018, (t[1] + t[3]) / 2, tw - 0.05, tw - 0.05, 0.1, teal);
  door(c, (t[0] + t[2]) / 2, t[3], Y0, 0.08, 0.1, teal, stone);
  // mill race and trees along the front
  patch(c, [-hu + 0.06, hv * 0.74, hu - 0.06, hv * 0.88], '#74aebf');
  f.rbox(s, -hu + 0.05, hv * 0.72, hu - 0.05, hv * 0.735, Y0, 0.016, stone);
  f.rbox(s, (t[0] + t[2]) / 2 - 0.05, hv * 0.7, (t[0] + t[2]) / 2 + 0.05, hv * 0.92, Y0, 0.022, K(c, '#b98a5c'));
  for (let i = 0; i < 2 * c.sz; i++) f.tree(-hu * 0.76 + i * 0.3, hv * 0.6, 0.3, 0.2 + i * 0.13, false, Y0);
}

/** 49. Garment works round an open court: three brick ranges with coloured balconies and a tree in the middle. */
function buildCourtLofts(lot: Lot): void {
  const c = mk(lot, 503, '#aeab9f');
  const { f, s } = c;
  const { hu, hv } = c;
  const brick = K(c, '#d8a26c'), trim = K(c, '#fbf0d8'), dark = K(c, '#4f6470');
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.88, v1 = hv * 0.66, d = Math.min(hu * 0.54, 0.34);
  const fl = 3 + c.sz, o = { wall: brick, trim, gh: 0.13, bay: 0.13, wFrac: 0.66, winH: 0.07, win: rgb('#56707f'), top: K(c, '#b9b2a2') };
  const top = walls(c, [u0, v0, u1, v0 + d], Y0, fl + 1, { ...o, blind: [] });
  walls(c, [u0, v0 + d + 0.001, u0 + d, v1], Y0, fl, { ...o, blind: [2] });
  walls(c, [u1 - d, v0 + d + 0.001, u1, v1], Y0, fl - 1, { ...o, blind: [2] });
  edge(c, [u0, v0, u1, v0 + d], top, trim, 0.028);
  edge(c, [u0, v0 + d + 0.001, u0 + d, v1], top - FLOOR_H, trim, 0.028);
  edge(c, [u1 - d, v0 + d + 0.001, u1, v1], top - 2 * FLOOR_H, trim, 0.028);
  // balconies facing the street on both wings, a deck on the low wing
  for (let i = 1; i < fl; i++) balconyRow(f, u0 + 0.05, u0 + d - 0.05, v1 + 0.002, Y0 + 0.128 + (i - 1) * FLOOR_H, 0.05, trim, K(c, ['#d8604c', '#3f98a0', '#e6b448'][i % 3]), false);
  for (let i = 1; i < fl - 1; i++) balconyRow(f, u1 - d + 0.05, u1 - 0.05, v1 + 0.002, Y0 + 0.128 + (i - 1) * FLOOR_H, 0.05, trim, K(c, ['#3f98a0', '#e6b448', '#d8604c'][i % 3]), false);
  const wy = top - 2 * FLOOR_H;
  for (let i = 0; i < 2 * c.sz; i++) shadeTable(c, u1 - d / 2, wy, v0 + d + 0.12 + i * ((v1 - v0 - d - 0.22) / Math.max(1, 2 * c.sz - 1)), i % 2 ? trim : K(c, '#d8604c'), 0.055);
  waterTank(f, u0 + 0.16, v0 + 0.15, top, 0.9);
  stack(c, u1 - 0.1, v0 + 0.1, top, 0.24, brick, 0.055);
  roofBits(c, [u0 + 0.03, v0 + d + 0.05, u0 + d - 0.03, v1 - 0.06], top - FLOOR_H, trim);
  plant(c, 0, v0 + 0.14, top);
  // court: paving, tree, benches, gate arch between the wings
  const cw = u1 - u0 - 2 * d;
  patch(c, [u0 + d + 0.01, v0 + d + 0.02, u1 - d - 0.01, v1], '#d6c7a4');
  f.tree(0, (v0 + d + v1) / 2, Math.min(0.62, 0.42 + 0.1 * (c.sz - 1)), 0.4, false, Y0);
  f.cyl(s, 0, Y0, (v0 + d + v1) / 2, 0.05, 0.02, trim, 12);
  if (c.sz > 1) for (const k of [-1, 1]) for (let i = 0; i < c.sz; i++) {
    bush(c, k * cw * 0.3, Y0, v0 + d + 0.16 + i * 0.3, 0.055, K(c, '#6ba552'));
    planter(c, k * cw * 0.22, Y0, v1 - 0.14 - i * 0.3, 0.14, 0.04, trim);
  }
  const gx = cw / 2 - 0.004;
  f.rbox(s, -gx, v1 - 0.034, gx, v1 - 0.01, Y0 + 0.126, 0.034, dark);
  letters(c, -gx * 0.8, gx * 0.8, v1 - 0.0075, Y0 + 0.132, Y0 + 0.153, N.amber, 7);
  for (const k of [-1, 1]) f.rbox(s, k > 0 ? gx - 0.02 : -gx, v1 - 0.032, k > 0 ? gx : -gx + 0.02, v1 - 0.012, Y0, 0.126, dark);
  for (let i = 0; i < 3 * c.sz; i++) planter(c, u0 + 0.1 + i * ((u1 - u0 - 0.2) / (3 * c.sz - 1)), Y0, hv - 0.07, 0.11, 0.034, dark);
}

/** 50. Grain silos turned into homes: a bank of concrete drums with cut-in windows, a bridge house on top and an old conveyor. */
function buildSiloLofts(lot: Lot): void {
  const c = mk(lot, 509, '#a9a8a2');
  const { f, s } = c;
  const { hu, hv } = c;
  const conc = K(c, '#e3ddd0'), rust = K(c, '#c4693f'), dark = K(c, '#54616b');
  const n = c.sz === 1 ? 3 : c.sz * 2, q = (hu * 1.6) / n / 2, H = 0.56 + 0.14 * c.sz, fl = Math.floor(H / 0.115);
  const rows = c.sz === 1 ? 1 : c.sz;
  for (let k = 0; k < rows; k++) for (let i = 0; i < n; i++) {
    const u = -hu * 0.8 + q + i * q * 2 - (c.sz === 1 ? 0.02 : 0.03), v = hv * 0.02 - k * q * 2 - (c.sz === 1 ? hv * 0.16 : 0);
    f.cyl(s, u, Y0, v, q, H, i % 2 ? conc : shade(conc, 0.95), 18, q, K(c, '#bdb6a8'));
    f.cyl(s, u, Y0 + H - 0.03, v, q + 0.008, 0.02, conc, 18);
    if (k > 0) continue;
    for (let j = 0; j < fl; j++) {
      const y = Y0 + 0.03 + j * 0.115;
      // front opening on every floor, side slots on the end drum
      for (const [a, w, on] of [[Math.PI / 2, 0.42, true], [Math.PI / 2 + 0.75, 0.13, j % 2 === 0], [Math.PI / 2 - 0.75, 0.13, j % 2 === 1], [0.05, 0.4, i === n - 1]] as [number, number, boolean][]) {
        if (!on) continue;
        const lit = c.on && (i * 5 + j * 3 + Math.round(a * 4) + c.seed) % 8 < 5;
        for (let m = 0; m < 2; m++) {
          const t0 = a - w + m * w, t1 = t0 + w - 0.03, p = (t: number, yy: number): V3 => [u + Math.cos(t) * (q + 0.005), yy, v + Math.sin(t) * (q + 0.005)];
          f.quad(c.g, p(t1, y), p(t0, y), p(t0, y + 0.074), p(t1, y + 0.074), dayGlassTint(rgb('#57727f'), WARM_LIT, lit || (c.on && j === 0), 0.15), c.on && j === 0 ? 2.55 : lit ? 0.4 + 0.08 * ((i + j) % 6) : 0);
        }
        if (w > 0.4 && j > 0) {
          f.box(s, u, y - 0.012, v + q * 0.93 + 0.028, q * 0.86, 0.008, 0.056, dark);
          f.rbox(c.g, u - q * 0.43, v + q * 0.93 + 0.051, u + q * 0.43, v + q * 0.93 + 0.055, y - 0.004, 0.03, K(c, i % 2 ? '#e0a45c' : '#9fc4cc'));
        }
      }
    }
  }
  // bridge house along the top
  const bv = hv * 0.02 - (c.sz === 1 ? hv * 0.16 : 0), ty = Y0 + H;
  const b: Rect = [-hu * 0.8 - 0.01, bv - q * 0.72, hu * 0.72, bv + q * 0.5];
  glassBox(c, b, ty + 0.002, 0.095, 0.11, rust, { frame: rust, ov: 0.03, e: 0.78 });
  f.rbox(s, b[0] + 0.12, b[1] + 0.03, b[0] + 0.3, b[3] - 0.03, ty + 0.111, 0.1, rust, { top: shade(rust, 1.15) });
  // elevator tower on the right with the sloping conveyor
  const x0 = hu * 0.72, x1 = hu * 0.9;
  f.rbox(s, x0 - 0.026, bv - 0.112, x1, bv + 0.08, Y0, H + 0.2, dark, { top: rust });
  for (let j = 0; j < fl + 1; j++) for (const [cu, cv, nu, nv] of [[(x0 + x1) / 2 - 0.01, bv + 0.08, 0, 1], [x1, bv - 0.01, 1, 0]] as const) pane(c, cu, cv, nu, nv, -0.03, 0.03, Y0 + 0.04 + j * 0.115, Y0 + 0.1 + j * 0.115, rgb('#6f8f9c'), 0.5 + (j % 3) * 0.12);
  const a: V3 = [x1 - 0.08, Y0 + H * 0.62, bv + 0.09], e: V3 = [x1 - 0.08, Y0 + 0.05, hv * 0.8];
  emitStrut(f, s, a, e, 0.03, rust);
  for (const k of [0.35, 0.75]) pole(c, x1 - 0.08, Y0, a[2] + (e[2] - a[2]) * k, (a[1] + (e[1] - a[1]) * k) - Y0, dark, 0.006);
  // lobby garden
  for (let i = 0; i < 2 * c.sz; i++) {
    f.tree(-hu * 0.74 + i * 0.28, hv * 0.68, 0.34, 0.3 + i * 0.17, false, Y0);
    planter(c, -hu * 0.62 + i * 0.28, Y0, hv * 0.88, 0.15, 0.036, rust);
  }
}

/** 51. Cast-iron warehouse lofts: tall columned fronts in two colours, fire escapes and roof gardens with tanks. */
function buildCastIronLofts(lot: Lot): void {
  const c = mk(lot, 521, '#a19f99');
  const { f, s } = c;
  const { hu, hv } = c;
  const n = Math.max(2, 2 * c.sz - (c.sz > 2 ? 1 : 0)), w = (hu * 1.76) / n, v0 = -hv * 0.86, v1 = hv * 0.52;
  const cols = ['#f0e3c8', '#6fa3a8', '#d98468', '#a9b98a', '#e3bd68'];
  for (let k = 0; k < n; k++) {
    const a = -hu * 0.88 + k * w, b = a + w - 0.004, wall = K(c, cols[k % 5]), trim = shade(wall, 1.18), fl = 4 + (k % 2) + (c.sz - 1), fh = 0.118;
    const back = v0 + (k % 2) * 0.05, H = 0.14 + (fl - 1) * fh, top = Y0 + H;
    f.rbox(s, a, back, b, v1, Y0, H, shade(wall, 0.85), { top: K(c, '#a49d92') });
    // floors of paired columns with big glass between
    const m = Math.max(3, Math.round(w / 0.12)), cell = (b - a) / m;
    for (let i = 0; i < fl; i++) {
      const y = Y0 + (i === 0 ? 0 : 0.14 + (i - 1) * fh), h = i === 0 ? 0.14 : fh;
      for (let j = 0; j < m; j++) {
        const lit = c.on && (i * 5 + j * 3 + k * 7 + c.seed) % 9 < 5;
        f.face(c.g, 0, v1, 0, 1, a + j * cell + 0.01, a + (j + 1) * cell - 0.01, y + 0.018, y + h - 0.03, dayGlassTint(rgb('#577180'), WARM_LIT, lit || (c.on && i === 0), 0.15), c.on && i === 0 ? 2.55 : lit ? 0.42 + 0.07 * ((i + j) % 6) : 0, 0.004);
      }
      for (let j = 0; j <= m; j++) f.box(s, Math.min(b - 0.0095, Math.max(a + 0.0095, a + j * cell)), y, v1 + 0.009, 0.014, h - 0.02, 0.018, trim);
      f.rbox(s, a + 0.0013, v1 - 0.002, b - 0.0013, v1 + 0.026, y + h - 0.022, 0.02, wall, { top: trim });
    }
    f.rbox(s, a + 0.001, v1 - 0.03, b - 0.001, v1 + 0.044, top - 0.002, 0.026, trim, { top: wall });
    f.tri(s, [a + w * 0.3, top + 0.024, v1 + 0.03], [b - w * 0.3, top + 0.024, v1 + 0.03], [(a + b) / 2, top + 0.066, v1 + 0.03], trim);
    f.tri(s, [b - w * 0.3, top + 0.024, v1 + 0.029], [a + w * 0.3, top + 0.024, v1 + 0.029], [(a + b) / 2, top + 0.066, v1 + 0.029], shade(wall, 0.9));
    if (k % 2 === 0) fireEscape(c, (a + b) / 2, v1 + 0.02, Y0 + 0.136, fl - 1, fh, Math.min(0.17, w * 0.5), DARK);
    const rows = Array.from({ length: fl - 1 }, (_, i) => Y0 + 0.16 + i * fh);
    windowRows(f, a, back, b, v1, 1, k === n - 1 ? [Y0 + 0.045, ...rows] : rows.slice(-1), c.seed + k, { bays: 4 * c.sz, wFrac: 0.44, winH: 0.066, col: rgb('#577180'), lit: c.lit, sill: trim });
    // roof: tank or garden
    if (k % 2) waterTank(f, (a + b) / 2, back + 0.15, top, 1);
    else {
      f.rbox(s, a + 0.04, back + 0.05, b - 0.04, back + 0.22, top, 0.012, K(c, '#7fae58'));
      for (let i = 0; i < 3; i++) bush(c, a + 0.08 + i * ((w - 0.16) / 2), top + 0.01, back + 0.13, 0.034, K(c, ['#5f9f48', '#86b356', '#c98a9a'][i]));
      table(c, (a + b) / 2, top, v1 - 0.12);
    }
    roofBits(c, [a + 0.05, back + 0.32, b - 0.05, v1 - 0.22], top, trim);
    parapet3(c, [a, back, b, v1 - 0.032], top, trim);
  }
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = -hu * 0.76 + i * ((hu * 1.52) / (3 * c.sz - 1));
    if (i % 2) car(f, u, hv * 0.86, true, K(c, ['#c94c3d', '#3f6da0', '#e0b13c'][i % 3]), Y0);
    else f.tree(u, hv * 0.78, 0.3, 0.2 + i * 0.1, false, Y0);
  }
}

/** Low parapet on the back and sides only; the front has its own cornice. */
function parapet3(c: C, r: Rect, y: number, col: RGB): void {
  const { f, s } = c, th = 0.012, h = 0.022;
  f.rbox(s, r[0], r[1], r[2], r[1] + th, y, h, col);
  f.rbox(s, r[0], r[1] + th, r[0] + th, r[3], y, h, col);
  f.rbox(s, r[2] - th, r[1] + th, r[2], r[3], y, h, col);
}

/** 52. Old printworks with two new glass storeys on top, the block turned slightly out over the street. */
function buildPrintworksLofts(lot: Lot): void {
  const c = mk(lot, 523, '#a8a7a3');
  const { f, s } = c;
  const { hu, hv } = c;
  const r = fr(c, -0.84, -0.84, 0.72, 0.5);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#8f5a4e'), stone = K(c, '#e8d6b4'), zinc = K(c, '#a9b8be'), gold = K(c, '#d8a24a');
  const fl = 3 + (c.sz > 1 ? 1 : 0), fh = 0.118;
  const top = walls(c, r, Y0, fl, { wall: brick, trim: stone, gh: 0.14, fh, shop: true, bay: 0.2, wFrac: 0.72, winH: 0.074, win: rgb('#5b7580') });
  shopfront(c, u0 + 0.02, u1 - 0.02, v1, Y0, 0.14, { frame: gold, fascia: K(c, '#54606a'), rise: K(c, '#54606a'), door: gold, ink: N.white, letters: 10, units: 4 * c.sz });
  edge(c, r, top, stone, 0.026);
  // ghost sign on the side wall
  f.face(s, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) * 0.3, (v1 - v0) * 0.3, top - 0.052, top - 0.03, K(c, '#e6c98f'), 0, 0.018);
  // glazed storeys, cantilevered to the front right
  const g: Rect = [u0 + (u1 - u0) * 0.24, v0 + 0.06, Math.min(hu - 0.05, u1 + 0.13), v1 - 0.12];
  let y = top + 0.03;
  f.rbox(s, g[0] + 0.03, g[1] + 0.03, u1 - 0.03, g[3] - 0.03, top, 0.03, K(c, '#54606a'));
  const nf = 2 + (c.sz > 2 ? 1 : 0);
  for (let i = 0; i < nf; i++) {
    const o = i % 2 ? 0.05 : 0;
    const q: Rect = [g[0] + o, g[1], g[2] - o * 0.6, g[3] + o];
    f.rbox(s, q[0] - 0.012, q[1] - 0.012, q[2] + 0.012, q[3] + 0.012, y, 0.013, zinc);
    y = glassBox(c, q, y + 0.013, 0.1, 0.1, zinc, { frame: zinc, ov: 0.013, e: 0.55 + 0.2 * i });
    if (i === 0) balustrade(c, [q[0] - 0.012, q[3] - 0.02, q[2] + 0.012, q[3] + 0.013], y - 0.001, [], 0.03);
  }
  roofBits(c, [g[0] + 0.1, g[1] + 0.28, g[2] - 0.1, g[3] - 0.05], y, K(c, '#dfe5e6'));
  const mid: Rect = [g[0] + 0.05, g[1], g[2] - 0.03, g[3] + 0.05];
  for (let i = 0; i < 3 * c.sz; i++) f.quad(c.g, [mid[0] + 0.05 + i * 0.1, y + 0.004, mid[1] + 0.2], [mid[0] + 0.13 + i * 0.1, y + 0.004, mid[1] + 0.2], [mid[0] + 0.13 + i * 0.1, y + 0.05, mid[1] + 0.1], [mid[0] + 0.05 + i * 0.1, y + 0.05, mid[1] + 0.1], K(c, '#4f6f9c'));
  // terrace and old press-room chimney
  for (let i = 0; i < 2 * c.sz; i++) shadeTable(c, u0 + 0.09 + i * 0.22, top, v1 - 0.065, i % 2 ? stone : gold, 0.045);
  bush(c, u0 + 0.08, top, v0 + (v1 - v0) * 0.5, 0.045, K(c, '#6ba552'));
  f.cyl(s, u0 + 0.09, top, v0 + 0.1, 0.034, 0.34, brick, 12, 0.026);
  f.cyl(s, u0 + 0.09, top + 0.33, v0 + 0.1, 0.034, 0.02, stone, 12);
  for (let i = 0; i < 2 * c.sz; i++) f.tree(-hu * 0.7 + i * ((hu * 1.4) / (2 * c.sz - 1)), hv * 0.76, 0.34, 0.25 + i * 0.2, false, Y0);
}

/** 53. Canal warehouses: tall narrow gables with hoist beams and loading-door balconies along a quay. */
function buildCanalLofts(lot: Lot): void {
  const c = mk(lot, 541, '#b3aa98');
  const { f, s } = c;
  const { hu, hv } = c;
  const n = 3 * c.sz - (c.sz > 1 ? 1 : 0), w = (hu * 1.78) / n, v0 = -hv * 0.86, v1 = hv * 0.36;
  const wallC = ['#b5553f', '#e7d3a4', '#7f4c46', '#cf8a4e', '#98a4a0'], doorC = ['#2f7f6a', '#b8433a', '#3f6fa0', '#e0b04a', '#7f4c46'];
  for (let k = 0; k < n; k++) {
    const a = -hu * 0.89 + k * w, b = a + w - 0.003, cu = (a + b) / 2, hw = (b - a) / 2, wall = K(c, wallC[k % 5]), trim = K(c, '#fbf2de'), dc = K(c, doorC[k % 5]);
    const fl = 4 + ((k * 2 + 1) % 3 === 0 ? 1 : 0) + (c.sz > 1 ? 1 : 0), H = 0.02 + fl * 0.105, front = v1 - (k % 2) * 0.01, rh = Math.min(0.24, hw * 1.5), top = Y0 + H;
    f.rbox(s, a, v0, b, front, Y0, H, wall);
    f.gable(s, cu, top, (v0 + front) / 2, b - a, front - v0, rh, K(c, k % 2 ? '#8a5648' : '#6d7a84'), false, 0);
    // gable wall with a stepped or bell top standing above the roof
    const prof: [number, number][] = k % 2 ? [[1, 0], [1, 0.12], [0.74, 0.12], [0.74, 0.42], [0.48, 0.42], [0.48, 0.74], [0.22, 0.74], [0.22, 1.1]] : [[1, 0], [0.94, 0.16], [0.66, 0.32], [0.42, 0.62], [0.34, 0.92], [0.18, 1.08]];
    for (let i = 0; i < prof.length - 1; i++) {
      const [x0, y0] = prof[i], [x1, y1] = prof[i + 1];
      if (y1 - y0 > 1e-6) {
        f.quad(s, [cu - x0 * hw, top + y0 * rh, front + 0.008], [cu + x0 * hw, top + y0 * rh, front + 0.008], [cu + x1 * hw, top + y1 * rh, front + 0.008], [cu - x1 * hw, top + y1 * rh, front + 0.008], wall);
        f.quad(s, [cu + x0 * hw, top + y0 * rh, front - 0.014], [cu - x0 * hw, top + y0 * rh, front - 0.014], [cu - x1 * hw, top + y1 * rh, front - 0.014], [cu + x1 * hw, top + y1 * rh, front - 0.014], shade(wall, 0.85));
      }
      f.quad(s, [cu + x0 * hw, top + y0 * rh, front + 0.01], [cu + x0 * hw, top + y0 * rh, front - 0.016], [cu + x1 * hw, top + y1 * rh, front - 0.016], [cu + x1 * hw, top + y1 * rh, front + 0.01], trim);
      f.quad(s, [cu - x0 * hw, top + y0 * rh, front - 0.016], [cu - x0 * hw, top + y0 * rh, front + 0.01], [cu - x1 * hw, top + y1 * rh, front + 0.01], [cu - x1 * hw, top + y1 * rh, front - 0.016], trim);
    }
    const [tx, ty] = prof[prof.length - 1];
    f.rbox(s, cu - tx * hw - 0.005, front - 0.017, cu + tx * hw + 0.005, front + 0.012, top + ty * rh, 0.012, trim);
    f.rbox(s, cu - 0.004, front, cu + 0.004, front + 0.07, top + rh * 0.8, 0.012, K(c, '#6e4632'));
    f.box(c.m, cu, top + rh * 0.8 - 0.05, front + 0.062, 0.003, 0.05, 0.003, DARK);
    // loading doors with balcony up the middle, windows each side
    for (let i = 0; i < fl; i++) {
      const y = Y0 + 0.02 + i * 0.105;
      const lit = (k * 3 + i * 5 + c.seed) % 8 < 5;
      f.face(s, cu, front, 0, 1, -hw * 0.3, hw * 0.3, y, y + 0.084, dc, 0, 0.004);
      pane(c, cu, front, 0, 1, -hw * 0.2, hw * 0.2, y + 0.014, y + 0.076, rgb('#5d7480'), i === 0 ? 2.55 : lit ? 0.8 : 0.35, 0.0065);
      for (const q of [-1, 1]) pane(c, cu + q * hw * 0.64, front, 0, 1, -hw * 0.2, hw * 0.2, y + 0.022, y + 0.074, rgb('#5d7480'), i === 0 ? 2.55 : lit ? 0.45 : 0.7);
      if (i > 0) {
        f.rbox(s, cu - hw * 0.4, front, cu + hw * 0.4, front + 0.034, y - 0.01, 0.007, trim);
        f.rbox(c.m, cu - hw * 0.4, front + 0.031, cu + hw * 0.4, front + 0.034, y + 0.02, 0.005, DARK);
      }
    }
    pane(c, cu, front + 0.0065, 0, 1, -hw * 0.14, hw * 0.14, top + rh * 0.32, top + rh * 0.6, rgb('#5d7480'), 0.7);
  }
  windowRows(f, -hu * 0.89, v0, -hu * 0.89 + n * w - 0.003, v1, 1, [Y0 + 0.05, Y0 + 0.155, Y0 + 0.26, Y0 + 0.365], c.seed, { bays: 3 * c.sz, wFrac: 0.36, winH: 0.062, col: rgb('#5d7480'), lit: c.lit, sill: K(c, '#fbf2de') });
  // quay and water with a barge
  const qz = hv * 0.68;
  f.rbox(s, -hu + 0.04, qz - 0.012, hu - 0.04, qz, Y0, 0.012, K(c, '#e8dcc4'));
  patch(c, [-hu + 0.045, qz, hu - 0.045, hv - 0.045], '#5fa3b8', 0.004);
  for (let i = 0; i < c.sz; i++) {
    const u = -hu * 0.4 + i * 0.86, v = (qz + hv - 0.045) / 2;
    f.box(s, u, Y0 + 0.004, v, 0.34, 0.026, 0.06, K(c, i % 2 ? '#3f6fa0' : '#b8433a'), { top: K(c, '#c79a66') });
    f.box(s, u - 0.04, Y0 + 0.03, v, 0.17, 0.024, 0.042, K(c, '#fbf2de'), { top: K(c, '#2f7f6a') });
    pane(c, u - 0.04, v + 0.021, 0, 1, -0.07, 0.07, Y0 + 0.036, Y0 + 0.048, rgb('#5d7480'), 0.7);
  }
  for (let i = 0; i < 3 * c.sz; i++) {
    const u = -hu * 0.8 + i * ((hu * 1.6) / (3 * c.sz - 1));
    if (i % 2) lampPost(f, u, qz - 0.045, Y0, 0.12, c.on);
    else f.tree(u, qz - 0.07, 0.26, 0.2 + i * 0.12, false, Y0);
  }
}

/* ========================================================================================== */
/* GALLERY LOFTS                                                                               */
/* ========================================================================================== */

/** 54. Daylight gallery: white halls under rows of saw-tooth roof lights with one tall glazed entrance bay. */
function buildDaylightGallery(lot: Lot): void {
  const c = mk(lot, 547, '#bcbab2');
  const { f, s } = c;
  const { hu, hv } = c;
  const white = K(c, '#f6f3ea'), grey = K(c, '#a8b2b6'), yellow = K(c, '#f0bd38');
  const r = fr(c, -0.86, -0.86, 0.4, 0.42);
  const H = 0.24 + 0.05 * (c.sz - 1);
  f.rbox(s, r[0], r[1], r[2], r[3], Y0, H, white);
  sawtooth(c, r, Y0 + H, 3 + c.sz, 0.09, grey, undefined, 0.8);
  // big poster and slot windows in the blank front
  f.rbox(s, r[0] + 0.06, r[3], r[0] + 0.06 + (r[2] - r[0]) * 0.32, r[3] + 0.006, Y0 + 0.06, H - 0.1, K(c, '#e2584a'));
  disc(c, s, r[0] + 0.06 + (r[2] - r[0]) * 0.16, Y0 + 0.01 + H / 2, r[3] + 0.0085, Math.min(0.06, H * 0.26), yellow, 16);
  const ga = r[0] + 0.1 + (r[2] - r[0]) * 0.36, gb = r[2] - 0.03, gn = 4 * c.sz, art = ['#e2584a', '#3f8fc0', '#f0bd38', '#5f9f6a', '#8a5fae'].map((h) => K(c, h));
  roomGlass(c, 0, r[3], ga, gb, Y0 + 0.012, Y0 + 0.11, gn, rgb('#7fa0ae'), grey);
  // pictures on the walls behind the glass
  for (let i = 0; i < gn; i++) if (i % 3 < 2) onWall(c, 0, r[3], ga + (i + 0.24) * ((gb - ga) / gn), ga + (i + 0.76) * ((gb - ga) / gn), Y0 + 0.054, Y0 + 0.054 + (i % 2 ? 0.03 : 0.04), art[i % 5], 3.24, 0.006);
  // entrance bay: taller glass lantern on the right
  const g: Rect = [r[2] + 0.004, -hv * 0.6, hu * 0.84, hv * 0.52];
  glassBox(c, g, Y0, H + 0.13, 0.11, white, { frame: white, ov: 0.03, e: 2.36 });
  // inside the lantern: sill, upper gallery floor, tall canvases above and below it
  for (const [side, plane, a0, a1] of [[0, g[3], g[0], g[2]], [1, g[2], g[1], g[3]]] as const) {
    const n = Math.max(2, Math.round((a1 - a0) / 0.11)), w = (a1 - a0) / n, my = Y0 + (H + 0.13) * 0.52;
    onWall(c, side, plane, a0 + 0.005, a1 - 0.005, Y0 + 0.007, Y0 + 0.026, K(c, '#6d7c84'), 0, 0.0055);
    onWall(c, side, plane, a0 + 0.005, a1 - 0.005, my, my + 0.014, K(c, '#6d7c84'), 0, 0.0055);
    for (let i = 0; i < n; i++) {
      const p = a0 + (i + 0.2) * w, q = a0 + (i + 0.8) * w, k = i + side * 2;
      if (k % 3 !== 1) onWall(c, side, plane, p, q, my + 0.045, my + 0.045 + (k % 2 ? 0.055 : 0.075), art[k % 5], 3.24, 0.0055);
      if (k % 3 !== 2 && side === 1) onWall(c, side, plane, p, q, Y0 + 0.055, Y0 + 0.055 + (k % 2 ? 0.065 : 0.045), art[(k + 2) % 5], 3.24, 0.0055);
    }
  }
  f.rbox(s, g[0] + 0.05, g[1] + 0.1, g[2] - 0.05, g[3] - 0.12, Y0 + H + 0.144, 0.05, yellow);
  sign(c, g[0] + 0.02, g[2] - 0.02, g[3] + 0.007, Y0 + 0.13, 0.032, K(c, '#4b545a'), N.white, 5);
  // sculpture court: three bent hoops and a cube
  for (let i = 0; i < 2 + c.sz; i++) {
    const u = -hu * 0.66 + i * 0.22, v = hv * 0.74, q = 0.05 + (i % 2) * 0.02;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI, b = ((k + 1) / 8) * Math.PI;
      emitStrut(f, s, [u + Math.cos(a) * q, Y0 + Math.sin(a) * q * 1.7, v], [u + Math.cos(b) * q, Y0 + Math.sin(b) * q * 1.7, v], 0.011, K(c, ['#e2584a', '#f0bd38', '#3f8fc0'][i % 3]));
    }
  }
  f.tree(hu * 0.74, hv * 0.78, 0.34, 0.5, false, Y0);
  f.tree(hu * 0.66, -hv * 0.8, 0.4, 0.2, false, Y0);
  if (c.sz > 1) patch(c, [-hu * 0.86, hv * 0.52, hu * 0.24, hv * 0.92], '#d9d5ca');
}

/** 55. Weathering-steel cubes piled at right angles, each with one enormous picture window. */
function buildCortenGallery(lot: Lot): void {
  const c = mk(lot, 557, '#b7b2a7');
  const { f, s } = c;
  const { hu, hv } = c;
  const steel = K(c, '#bd6638'), dark = K(c, '#8f4a2f'), pale = K(c, '#ece4d4');
  const h = 0.2 + 0.05 * (c.sz - 1);
  const cube = (a: number, b: number, d: number, e: number, y: number, col: RGB, front: number, right: number): void => {
    const q: Rect = [a * hu, b * hv, d * hu, e * hv];
    f.rbox(s, q[0], q[1], q[2], q[3], y, h, col, { top: shade(col, 1.16) });
    detail(f, () => {
      const m = Math.round((q[2] - q[0]) / 0.09);
      for (let i = 1; i < m; i++) f.rbox(s, q[0] + (i / m) * (q[2] - q[0]) - 0.0015, q[3] - 0.004, q[0] + (i / m) * (q[2] - q[0]) + 0.0015, q[3] + 0.0035, y + 0.003, h - 0.006, shade(col, 0.76));
    });
    const wu = (q[2] - q[0]) * 0.34 * front, wv = (q[3] - q[1]) * 0.34 * right;
    if (front) {
      f.rbox(s, (q[0] + q[2]) / 2 - wu - 0.012, q[3] - 0.002, (q[0] + q[2]) / 2 + wu + 0.012, q[3] + 0.03, y + h * 0.16, h * 0.7, pale);
      pane(c, (q[0] + q[2]) / 2, q[3] + 0.03, 0, 1, -wu, wu, y + h * 0.16 + 0.012, y + h * 0.86 - 0.012, rgb('#7598a6'), y < 0.1 ? 2.55 : 0.84);
    }
    if (right) {
      f.rbox(s, q[2] - 0.002, (q[1] + q[3]) / 2 - wv - 0.012, q[2] + 0.03, (q[1] + q[3]) / 2 + wv + 0.012, y + h * 0.2, h * 0.62, pale);
      pane(c, q[2] + 0.03, (q[1] + q[3]) / 2, 1, 0, -wv, wv, y + h * 0.2 + 0.012, y + h * 0.82 - 0.012, rgb('#7598a6'), 0.72);
    }
  };
  const g = 0.0015;
  cube(-0.84, -0.84, 0.06, 0.4, Y0, dark, 1, 0);
  cube(0.12, -0.7, 0.78, 0.14, Y0, steel, 1, 1);
  cube(-0.6, -0.76, 0.5, -0.06, Y0 + h + g, steel, 1, 1);
  cube(-0.78, -0.62, -0.06, 0.52, Y0 + 2 * (h + g), K(c, '#cf7a45'), 1, 1);
  if (c.sz > 1) cube(-0.5, -0.8, 0.3, -0.2, Y0 + 3 * (h + g), dark, 1, 1);
  // glazed link, canopy, reflecting pool, sculptures
  glass(c, 0, -hv * 0.1, hu * 0.066, hu * 0.114, Y0 + 0.01, Y0 + h - 0.01, 1, rgb('#9cc0ca'), pale, 2.55);
  patch(c, [hu * 0.16, hv * 0.44, hu * 0.86, hv * 0.86], '#6fb0c2');
  f.rbox(s, hu * 0.14, hv * 0.42, hu * 0.88, hv * 0.44, Y0, 0.014, pale);
  f.rbox(s, hu * 0.14, hv * 0.86, hu * 0.88, hv * 0.88, Y0, 0.014, pale);
  f.ellipsoid(s, hu * 0.5, Y0 + 0.05, hv * 0.65, 0.055, 0.048, 0.055, K(c, '#e6ebee'), 14, 9);
  for (let i = 0; i < 2 * c.sz; i++) f.cyl(s, -hu * 0.68 + i * 0.2, Y0, hv * 0.76, 0.024 + (i % 2) * 0.01, 0.1 + (i % 3) * 0.05, K(c, ['#ece4d4', '#bd6638', '#7c8a90'][i % 3]), 4, 0.01);
  f.tree(hu * 0.82, -hv * 0.84 + 0.02, 0.26, 0.4, false, Y0);
  // slot windows in the back of the weathered steel, a bench and gravel beds
  detail(f, () => {
    for (let i = 0; i < 3; i++) pane(c, hu * (-0.66 + i * 0.22), -hv * 0.84, 0, -1, -0.012, 0.012, Y0 + h * 0.25, Y0 + h * 0.8, rgb('#7598a6'), 0.72);
    for (let i = 0; i < 2; i++) pane(c, -hu * 0.84, hv * (-0.56 + i * 0.5), -1, 0, -0.026, 0.026, Y0 + h * 0.3, Y0 + h * 0.75, rgb('#7598a6'), 0.72);
    rail(f, -hu * 0.42, -hu * 0.1, Y0, hv * 0.9, K(c, '#8f4a2f'));
    bed(f, -hu * 0.8, hv * 0.62, -hu * 0.46, hv * 0.68, Y0, pale, K(c, '#8fae6a'));
    bed(f, hu * 0.78, -hv * 0.4, hu * 0.9, hv * 0.1, Y0, pale, K(c, '#8fae6a'));
  });
}

/** 56. Brick kunsthalle with blind arches and a plain white box cantilevered through its roof. */
function buildKunsthalle(lot: Lot): void {
  const c = mk(lot, 563, '#b2aea4');
  const { f, s } = c;
  const { hu, hv } = c;
  const r = fr(c, -0.84, -0.84, 0.74, 0.32);
  const [u0, v0, u1, v1] = r;
  const brick = K(c, '#cf8f5c'), stone = K(c, '#f5e8cc'), white = K(c, '#fbfaf5'), roof = K(c, '#7f9a94');
  const H = 0.27 + 0.05 * (c.sz - 1), top = Y0 + H, n = 2 * c.sz + 1, w = (u1 - u0) / n;
  f.rbox(s, u0, v0, u1, v1, Y0, H, brick);
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.03, stone);
  for (let i = 0; i < n; i++) archWin(c, u0 + (i + 0.5) * w, Y0 + 0.05, v1, w * 0.3, H * 0.42, stone, i % 2 === 0 ? rgb('#c99a72') : rgb('#66808c'), i % 2 ? 2.55 : 0.75);
  for (let i = 0; i < 2 * c.sz; i++) {
    const v = v0 + (i + 0.5) * ((v1 - v0) / (2 * c.sz));
    pane(c, u1, v, 1, 0, -0.05, 0.05, Y0 + 0.07, Y0 + H * 0.66, rgb('#66808c'), 0.8);
    f.rbox(s, u1, v - 0.062, u1 + 0.012, v + 0.062, Y0 + H * 0.66, 0.014, stone);
  }
  f.rbox(s, u0 - 0.016, v0 - 0.016, u1 + 0.016, v1 + 0.016, top - 0.026, 0.024, stone);
  pitchedRoof(f, u0, v0, u1, v1, top + 0.004, 0.09, roof, { kind: 'hip', overhang: 0.004, trim: stone });
  // white box
  const b: Rect = [u0 + (u1 - u0) * 0.42, v0 + (v1 - v0) * 0.26, Math.min(hu - 0.04, u1 + 0.07), Math.min(hv * 0.7, v1 + 0.19)], by = top + 0.02, bh = 0.17 + 0.04 * (c.sz - 1);
  f.rbox(s, b[0], b[1], b[2], b[3], by, bh, white, { top: K(c, '#dcdcd4') });
  edge(c, b, by + bh, white, 0.018);
  roofBits(c, [b[0] + 0.06, b[1] + 0.06, b[2] - 0.06, b[3] - 0.06], by + bh, K(c, '#aab4b8'));
  f.rbox(s, b[0] + 0.03, b[3], b[2] - 0.03, b[3] + 0.005, by + 0.026, bh - 0.05, K(c, '#8d9aa0'));
  pane(c, (b[0] + b[2]) / 2, b[3] + 0.005, 0, 1, -(b[2] - b[0]) / 2 + 0.038, (b[2] - b[0]) / 2 - 0.038, by + 0.034, by + bh - 0.032, rgb('#7fa3b0'), 2.52, 0.003);
  if (c.on) f.flat(f.b.e, b[0] + 0.03, v1 + 0.03, b[2] - 0.03, b[3] - 0.02, by - 0.003, N.white, 0.6);
  // steps, banners and lawn sculptures
  f.rbox(s, u0 + 0.1, v1 + 0.009, u1 - 0.1, v1 + 0.07, Y0, 0.012, stone);
  for (let i = 0; i < c.sz + 1; i++) f.rbox(s, u0 + 0.004 + i * w * 2, v1 + 0.0005, u0 + 0.024 + i * w * 2, v1 + 0.03, Y0 + 0.1, H * 0.5, K(c, ['#c9473f', '#2f7f9f', '#e6b448', '#6b9f5a'][i % 4]));
  patch(c, [-hu * 0.9, hv * 0.66, hu * 0.9, hv * 0.9], '#8bb45f');
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.7 + i * 0.36;
    f.cyl(s, u, Y0, hv * 0.78, 0.026, 0.026, stone, 8);
    f.ellipsoid(s, u, Y0 + 0.055, hv * 0.78, 0.02 + (i % 2) * 0.016, 0.034, 0.02, K(c, i % 2 ? '#c9774a' : '#8d9aa0'), 9, 6);
  }
  f.tree(hu * 0.78, hv * 0.78, 0.36, 0.3, false, Y0);
  // rain pipes, a service door and high windows at the back, and benches facing the lawn sculptures
  detail(f, () => {
    wallKit(f, u0, v0, u1, v1, Y0, top - 0.03, { pipe: shade(brick, 0.6), trim: stone, door: K(c, '#4a3a34'), hu, hv, front: false });
    for (let i = 0; i < n - 1; i++) pane(c, u0 + (i + 0.5) * w, v0, 0, -1, -w * 0.2, w * 0.2, Y0 + H * 0.45, Y0 + H * 0.72, rgb('#66808c'), 0.8);
    for (let i = 0; i < 2 * c.sz; i++) bed(f, -hu * 0.56 + i * 0.36, hv * 0.76, -hu * 0.56 + i * 0.36 + 0.1, hv * 0.81, Y0, stone, K(c, '#5f9a4a'));
    rail(f, -hu * 0.3, hu * 0.3, Y0, hv * 0.93, K(c, '#8a6a45'));
  });
}

/** 57. Boiler-house sculpture hall: gabled brick shell, tall end window, square chimney and a gantry with a hanging mobile. */
function buildBoilerGallery(lot: Lot): void {
  const c = mk(lot, 569, '#aba79c');
  const { f, s } = c;
  const { hu, hv } = c;
  const brick = K(c, '#a65b48'), stone = K(c, '#ead8b6'), blue = K(c, '#3f7fae'), slate = K(c, '#75848c');
  const n = c.sz, w = (hu * 1.24) / n, v0 = -hv * 0.86, v1 = hv * 0.36, H = 0.25 + 0.03 * (c.sz - 1);
  for (let k = 0; k < n; k++) {
    const a = -hu * 0.88 + k * w, b = a + w - 0.004, cu = (a + b) / 2, hw = (b - a) / 2, rh = Math.min(0.24, hw * 0.66), back = v0 + k * 0.004;
    f.rbox(s, a, back, b, v1, Y0, H, brick);
    f.gable(s, cu, Y0 + H, (back + v1) / 2, b - a, v1 - back, rh, slate, false, 0.001);
    f.tri(s, [a, Y0 + H, v1 + 0.0014], [b, Y0 + H, v1 + 0.0014], [cu, Y0 + H + rh, v1 + 0.0014], brick);
    f.tri(s, [b, Y0 + H, back - 0.002], [a, Y0 + H, back - 0.002], [cu, Y0 + H + rh, back - 0.002], brick);
    for (const q of [-1, 1]) emitStrut(f, s, [cu + q * hw * 0.98, Y0 + H + 0.008, v1 + 0.0085], [cu, Y0 + H + rh + 0.006, v1 + 0.0085], 0.011, stone);
    // tall end window in three lights, sculpture silhouettes inside
    for (let i = -1; i <= 1; i++) archWin(c, cu + i * hw * 0.44, Y0 + 0.03, v1, hw * 0.17, H * (i ? 0.62 : 0.86), stone, rgb('#7898a4'), 2.55);
    const mz0 = back + (v1 - back) * 0.18, mz1 = v1 - 0.12, mw = hw * 0.24, my = Y0 + H + rh - mw * 0.66;
    f.rbox(s, cu - mw, mz0, cu + mw, mz1, my, 0.075, blue);
    glass(c, 1, cu + mw, mz0 + 0.01, mz1 - 0.01, my + mw * 0.5, my + 0.066, 4 * c.sz, rgb('#86a6b4'), blue, 0.8);
    f.gable(s, cu, my + 0.075, (mz0 + mz1) / 2, mw * 2, mz1 - mz0, mw * 0.6, slate, false, 0.012);
  }
  windowRows(f, -hu * 0.88, v0, -hu * 0.88 + n * w - 0.004, v1, 1, [Y0 + 0.06], c.seed, { bays: 3 * c.sz, wFrac: 0.5, winH: H * 0.56, col: rgb('#6f8d9a'), lit: c.lit, sill: stone, mullion: stone });
  // chimney with a painted spiral
  const x = hu * 0.68, z = -hv * 0.5;
  f.box(s, x, Y0, z, 0.15, 0.1, 0.15, brick, { top: stone });
  f.cyl(s, x, Y0 + 0.1, z, 0.074, 0.62 + 0.14 * c.sz, brick, 4, 0.05);
  const ch = 0.62 + 0.14 * c.sz, cr = (y: number): number => 0.086 - 0.024 * ((y - 0.1) / ch);
  for (let i = 0; i < 4; i++) {
    const y = 0.2 + i * (0.14 + 0.03 * c.sz);
    f.cyl(s, x, Y0 + y, z, cr(y), 0.03, i % 2 ? stone : blue, 4, cr(y + 0.03));
  }
  // gantry with a mobile
  const gx = hu * 0.62, gz0 = hv * 0.06, gz1 = hv * 0.8, gy = Y0 + 0.27;
  for (const v of [gz0, gz1]) for (const q of [-1, 1]) emitStrut(f, s, [gx + q * 0.09, Y0, v], [gx + q * 0.016, gy, v], 0.01, blue);
  f.rbox(s, gx - 0.018, gz0 - 0.03, gx + 0.018, gz1 + 0.03, gy - 0.002, 0.022, blue);
  const mv = (gz0 + gz1) / 2;
  f.box(c.m, gx, gy - 0.07, mv, 0.003, 0.07, 0.003, DARK);
  emitStrut(f, c.m, [gx - 0.07, gy - 0.085, mv], [gx + 0.07, gy - 0.062, mv], 0.003, DARK);
  for (const [a, h, col] of [[-0.07, -0.14, '#e2584a'], [0.02, -0.12, '#f0bd38'], [0.07, -0.11, '#3f3f48']] as const) f.ellipsoid(s, gx + a, gy + h, mv, 0.026, 0.016, 0.014, K(c, col), 8, 5);
  // yard pieces
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.7 + i * 0.3;
    f.box(s, u, Y0, hv * 0.7, 0.08, 0.016, 0.08, stone);
    if (i % 2) f.box(s, u, Y0 + 0.016, hv * 0.7, 0.04, 0.09, 0.04, K(c, '#c9774a'), { rotY: 0.6 });
    else f.cyl(s, u, Y0 + 0.016, hv * 0.7, 0.034, 0.08, K(c, '#7f9a94'), 5, 0.012);
  }
  glass(c, 3, -hu * 0.88, v0 + 0.1, v1 - 0.1, Y0 + 0.04, Y0 + H * 0.7, 4 * c.sz, rgb('#6f8d9a'), stone, 0.6);
  f.tree(-hu * 0.8, hv * 0.86 - 0.02, 0.24, 0.4, false, Y0);
  // rain pipes off the gable ends, coal-yard casks and a timber rail
  detail(f, () => {
    downpipe(f, -hu * 0.88 - 0.008, v1 - 0.02, Y0, Y0 + H, slate);
    downpipe(f, -hu * 0.88 - 0.008, v0 + 0.02, Y0, Y0 + H, slate);
    for (let i = 0; i < 3 * c.sz; i++) pane(c, -hu * 0.8 + i * 0.13, v0, 0, -1, -0.022, 0.022, Y0 + 0.06, Y0 + 0.14, rgb('#6f8d9a'), 0.6);
    drums(f, hu * 0.36, Y0, hv * 0.86, 4, K(c, '#8c6a44'), true);
    rail(f, -hu * 0.5, hu * 0.2, Y0, hv * 0.92, K(c, '#5b4638'));
  });
}

/** 58. Pinwheel of four sharp-roofed pavilions round a paved court, no two at the same height. */
function buildPinwheelGallery(lot: Lot): void {
  const c = mk(lot, 571, '#8fb064');
  const { f, s } = c;
  const { hu, hv } = c;
  const wall = K(c, '#f4eee0'), cedar = K(c, '#b98050'), zinc = [K(c, '#93a4ac'), K(c, '#a7b5b8'), K(c, '#8597a2'), K(c, '#9caeb4')];
  patch(c, [-hu * 0.88, -hv * 0.88, hu * 0.88, hv * 0.88], '#cfcabd');
  const arm = (u0: number, v0: number, u1: number, v1: number, h: number, rise: number, hi: 'l' | 'r' | 'b' | 'f', k: number): void => {
    const top = Y0 + h, col = zinc[k];
    f.rbox(s, u0, v0, u1, v1, Y0, h, k % 2 ? cedar : wall);
    // one-way pitched roof: corner heights
    const y = (u: number, v: number): number => top + rise * (hi === 'l' ? (u1 - u) / (u1 - u0) : hi === 'r' ? (u - u0) / (u1 - u0) : hi === 'b' ? (v1 - v) / (v1 - v0) : (v - v0) / (v1 - v0));
    const P = (u: number, v: number, d = 0): V3 => [u, y(u, v) + d, v];
    const w = k % 2 ? cedar : wall, side = (a: [number, number], b: [number, number]): void => {
      const ya = y(...a) - top, yb = y(...b) - top;
      if (ya > 1e-6 && yb > 1e-6) f.quad(s, [a[0], top, a[1]], [b[0], top, b[1]], P(...b), P(...a), w);
      else if (yb > 1e-6) f.tri(s, [a[0], top, a[1]], [b[0], top, b[1]], P(...b), w);
      else if (ya > 1e-6) f.tri(s, [a[0], top, a[1]], [b[0], top, b[1]], P(...a), w);
    };
    side([u0, v1], [u1, v1]);
    side([u1, v1], [u1, v0]);
    side([u1, v0], [u0, v0]);
    side([u0, v0], [u0, v1]);
    f.quad(s, P(u0, v1, 0.001), P(u1, v1, 0.001), P(u1, v0, 0.001), P(u0, v0, 0.001), col);
    // skylight strip
    const m = (a: number, b: number, t: number): number => a + (b - a) * t;
    f.quad(c.g, P(m(u0, u1, 0.3), m(v0, v1, 0.7), 0.005), P(m(u0, u1, 0.7), m(v0, v1, 0.7), 0.005), P(m(u0, u1, 0.7), m(v0, v1, 0.3), 0.005), P(m(u0, u1, 0.3), m(v0, v1, 0.3), 0.005), dayGlassTint(rgb('#86a8b6'), WARM_LIT, c.on, 0.1), c.on ? 0.8 : 0);
    const e = 2.52;
    glass(c, 0, v1, u0 + (u1 - u0) * 0.14, u1 - (u1 - u0) * 0.14, Y0 + 0.012, Y0 + h * 0.74, Math.max(2, Math.round((u1 - u0) / 0.12)), rgb('#7f9fac'), k % 2 ? wall : cedar, e);
    glass(c, 1, u1, v0 + (v1 - v0) * 0.2, v1 - (v1 - v0) * 0.2, Y0 + 0.03, Y0 + h * 0.7, Math.max(2, Math.round((v1 - v0) / 0.14)), rgb('#7f9fac'), k % 2 ? wall : cedar, 0.8);
  };
  const z = c.sz - 1;
  arm(-hu * 0.84, -hv * 0.84, hu * 0.14, -hv * 0.28, 0.27 + 0.06 * z, 0.16 + 0.05 * z, 'l', 0);
  arm(hu * 0.26, -hv * 0.84, hu * 0.84, hv * 0.12, 0.2 + 0.05 * z, 0.15 + 0.04 * z, 'b', 1);
  arm(-hu * 0.12, hv * 0.24, hu * 0.84, hv * 0.8, 0.13 + 0.02 * z, 0.1 + 0.03 * z, 'r', 2);
  arm(-hu * 0.84, -hv * 0.16, -hu * 0.26, hv * 0.8, 0.16 + 0.03 * z, 0.12 + 0.04 * z, 'f', 3);
  // court with one tall sculpture and a round pool
  f.cyl(s, 0, Y0, 0, 0.09 * (0.6 + 0.4 * c.sz), 0.01, wall, 16, undefined, K(c, '#6fb4c8'));
  for (let i = 0; i < 7; i++) f.box(s, Math.sin(i * 0.9) * 0.01, Y0 + 0.01 + i * 0.048, Math.cos(i * 0.9) * 0.01, 0.04 - i * 0.003, 0.047, 0.04 - i * 0.003, K(c, i % 2 ? '#e2584a' : '#f0bd38'), { rotY: i * 0.35 });
  f.tree(hu * 0.86 - 0.02, hv * 0.9 - 0.02, 0.2, 0.4, false, Y0);
}

/** 59. Mural studios: three roller-shutter workshops painted in giant patterns, an outside gallery stair and a roof studio. */
function buildMuralStudios(lot: Lot): void {
  const c = mk(lot, 577, '#a3a29e');
  const { f, s } = c;
  const { hu, hv } = c;
  const r = fr(c, -0.84, -0.84, 0.66, 0.42);
  const [u0, v0, u1, v1] = r;
  const wall = K(c, '#e9e3d6'), dark = K(c, '#5b6770');
  const fl = 2 + (c.sz > 1 ? 1 : 0), fh = 0.15, H = fl * fh + 0.01, top = Y0 + H;
  f.rbox(s, u0, v0, u1, v1, Y0, H, wall, { top: K(c, '#b3aea4') });
  edge(c, r, top, dark, 0.022);
  // ground floor shutters, half-open studio on each third bay
  const n = 3 * c.sz, w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w + 0.02, b = a + w - 0.04;
    if (i % 3 === 1) glass(c, 0, v1, a, b, Y0 + 0.004, Y0 + 0.116, 3, rgb('#7a98a4'), dark, 2.55);
    else {
      f.face(s, 0, v1, 0, 1, a, b, Y0 + 0.004, Y0 + 0.116, K(c, i % 3 ? '#3f98a0' : '#efb63c'), 0, 0.004);
      detail(f, () => {
        for (let k = 1; k < 7; k++) f.face(s, 0, v1, 0, 1, a, b, Y0 + k * 0.016, Y0 + k * 0.016 + 0.002, shade(K(c, i % 3 ? '#3f98a0' : '#efb63c'), 0.75), 0, 0.006);
      });
    }
    f.rbox(s, a - 0.006, v1, b + 0.006, v1 + 0.022, Y0 + 0.117, 0.012, dark);
  }
  // mural above: overlapping waves, sun and leaves as flat colour shapes
  const my = Y0 + fh, mh = H - fh - 0.012, C6 = ['#e2584a', '#f0bd38', '#3f8fc0', '#5fa86a', '#e88bab', '#7a5fae'];
  f.face(s, 0, v1, 0, 1, u0 + 0.012, u1 - 0.012, my, my + mh, K(c, '#fbe3b8'), 0, 0.004);
  const m = 4 * c.sz, mw = (u1 - u0 - 0.024) / m;
  for (let i = 0; i < m; i++) {
    const a = u0 + 0.012 + i * mw, b = a + mw, y1 = my + mh * (0.34 + 0.4 * ((i * 5 + 2) % 7) / 7);
    f.quad(s, [a, my + 0.002, v1 + 0.0062], [b, my + 0.002, v1 + 0.0062], [b, my + mh * (0.34 + 0.4 * (((i + 1) * 5 + 2) % 7) / 7), v1 + 0.0062], [a, y1, v1 + 0.0062], K(c, C6[i % 6]));
    if (i % 2 === 0) disc(c, s, a + mw * 0.6, my + mh * 0.74, v1 + 0.0084, Math.min(mw * 0.36, mh * 0.22), K(c, C6[(i + 1) % 6]), 14);
  }
  const vm = (v0 + v1) / 2, dv = (v1 - v0) / 2 - 0.014;
  for (let i = 0; i < 5; i++) f.quad(s, [u1 + 0.004 + i * 0.0004, Y0 + 0.02, vm + dv - i * dv * 0.38], [u1 + 0.004 + i * 0.0004, Y0 + 0.02, vm + dv - (i + 0.96) * dv * 0.38], [u1 + 0.004 + i * 0.0004, top - 0.03, vm + dv - (i + 1.0) * dv * 0.385], [u1 + 0.004 + i * 0.0004, top - 0.03, vm + dv - (i + 0.04) * dv * 0.385], K(c, C6[(i * 2 + 1) % 6]));
  // roof studio with a saw-tooth light and a deck
  const p: Rect = [u0 + 0.06, v0 + 0.06, u0 + 0.06 + (u1 - u0) * 0.6, v0 + (v1 - v0) * 0.62];
  f.rbox(s, p[0], p[1], p[2], p[3], top, 0.1, dark);
  glass(c, 0, p[3], p[0] + 0.02, p[2] - 0.02, top + 0.012, top + 0.088, 4 * c.sz, rgb('#7a98a4'), wall, 0.84);
  sawtooth(c, p, top + 0.1, 1 + c.sz, 0.07, K(c, '#aab4b8'), undefined, 0.8);
  roofBits(c, [p[2] + 0.05, v0 + 0.06, u1 - 0.04, v1 - 0.16], top, dark);
  for (let i = 0; i < 2 * c.sz; i++) {
    // easels on the deck
    const u = p[0] + 0.1 + i * 0.24, v = v1 - 0.09;
    for (const q of [-0.02, 0.02]) emitStrut(f, c.m, [u + q, top, v + 0.012], [u, top + 0.075, v], 0.003, K(c, '#a5744a'));
    f.rbox(s, u - 0.024, v + 0.006, u + 0.024, v + 0.01, top + 0.026, 0.04, K(c, C6[(i * 2) % 6]));
  }
  // steel stair on the right going up the painted wall
  const x0 = u1 + 0.02, x1 = Math.min(hu - 0.045, u1 + 0.09), sn = 10, run = (v1 - v0) * 0.62 / sn, sh = fh;
  for (let i = 0; i < sn; i++) f.rbox(c.m, x0, v1 - (i + 1) * run, x1, v1 - i * run - 0.004, Y0 + 0.006 + i * (sh / sn), 0.007, dark);
  const lz = v1 - sn * run;
  f.rbox(c.m, x0, lz - 0.13, x1, lz, Y0 + sh, 0.008, dark);
  for (const v of [lz - 0.12, lz - 0.01]) f.box(c.m, x1 - 0.006, Y0, v, 0.007, sh, 0.007, dark);
  emitStrut(f, c.m, [x1 - 0.003, Y0 + 0.045, v1], [x1 - 0.003, Y0 + sh + 0.045, lz], 0.004, dark);
  // yard: paint-splashed blocks and a tree
  for (let i = 0; i < 4 * c.sz; i++) f.box(s, -hu * 0.78 + i * ((hu * 1.4) / (4 * c.sz - 1)), Y0, hv * 0.76 + (i % 2) * 0.05, 0.05, 0.034 + (i % 3) * 0.014, 0.05, K(c, C6[(i * 5) % 6]), { rotY: i * 0.5 });
  f.tree(hu * 0.8, hv * 0.76, 0.36, 0.3, false, Y0);
  // studio windows and a back door on the quiet side, paint drums in the yard
  detail(f, () => {
    for (let i = 0; i < 3 * c.sz; i++) for (let j = 0; j < fl; j++) pane(c, u0 + (i + 0.5) * w, v0, 0, -1, -w * 0.22, w * 0.22, Y0 + 0.045 + j * fh, Y0 + 0.11 + j * fh, rgb('#7a98a4'), 0.84);
    wallKit(f, u0, v0, u1, v1, Y0, top, { pipe: dark, trim: dark, hu, hv });
    drums(f, -hu * 0.84, Y0, hv * 0.62, 3, K(c, '#e2584a'), true);
    drums(f, -hu * 0.64, Y0, hv * 0.62, 2, K(c, '#3f8fc0'), true);
    crateStack(f, hu * 0.4, Y0, hv * 0.6, 3, K(c, '#c49a64'));
  });
}

/* ========================================================================================== */
/* CRAFT MARKETS                                                                               */
/* ========================================================================================== */

/** 60. Victorian iron market hall: glass fan-window ends, a raised ridge and a corner clock turret. */
function buildIronMarket(lot: Lot): void {
  const c = mk(lot, 587, '#b1aa9c');
  const { f, s } = c;
  const { hu, hv } = c;
  const green = K(c, '#3f8a72'), cream = K(c, '#f8edd2'), red = K(c, '#c25843'), slate = K(c, '#92a5ae');
  const n = c.sz, w = (hu * 1.72) / n, v0 = -hv * 0.86, v1 = hv * 0.44, H = 0.14;
  for (let k = 0; k < n; k++) {
    const a = -hu * 0.86 + k * w, b = a + w, cu = (a + b) / 2, hw = w / 2 - 0.004, rise = Math.min(0.3, hw * 0.62), d = k * 0.003;
    f.rbox(s, a + 0.002, v0 + d, b - 0.002, v1, Y0, H, red);
    f.barrelV(s, cu - hw, cu + hw, v0 + d, v1 - 0.004, Y0 + H, rise, slate, 14, 0, cream);
    // fan window
    const seg = 10, z = v1 + 0.002, R = 0.88;
    for (let i = 0; i < seg; i++) {
      const p = (i / seg) * Math.PI + 0.03, q = ((i + 1) / seg) * Math.PI - 0.03;
      const P = (t: number, m: number): V3 => [cu + Math.cos(t) * hw * m, Y0 + H + 0.004 + Math.sin(t) * rise * m, z];
      f.quad(c.g, P(p, 0.34), P(p, R), P(q, R), P(q, 0.34), dayGlassTint(rgb('#86adb4'), WARM_LIT, c.on, 0.1), c.on ? 2.52 : 0);
    }
    disc(c, s, cu, Y0 + H + rise * 0.12, z + 0.002, rise * 0.2, green, 12);
    barrelRibV(f, s, cu - hw, cu + hw, v1 - 0.006, v1 + 0.014, Y0 + H, rise, green, 14);
    for (let i = 0; i < 3 * c.sz; i++) {
      const v = v0 + 0.05 + i * ((v1 - v0 - 0.14) / (3 * c.sz - 1));
      barrelRibV(f, s, cu - hw, cu + hw, v - 0.007, v + 0.007, Y0 + H, rise, cream, 14);
    }
    // ridge ventilator
    f.rbox(s, cu - hw * 0.18, v0 + 0.05, cu + hw * 0.18, v1 - 0.06, Y0 + H + rise - 0.008, 0.045, cream);
    f.gable(s, cu, Y0 + H + rise + 0.037, (v0 + v1) / 2 - 0.005, hw * 0.36, v1 - v0 - 0.11, 0.04, green, false, 0.012);
    shopfront(c, a + 0.016, b - 0.016, v1, Y0, H, { frame: green, fascia: green, rise: green, door: cream, ink: k === 0 ? N.amber : undefined, letters: 8 });
    bandAwning(c, a + 0.03, b - 0.03, v1, Y0 + 0.112, 0.07, [cream, red], 3);
  }
  windowRows(f, -hu * 0.86, v0, -hu * 0.86 + n * w - 0.002, v1, 1, [Y0 + 0.04], c.seed, { bays: 4 * c.sz, wFrac: 0.6, winH: 0.074, col: rgb('#6f8f98'), lit: c.lit, sill: cream, mullion: cream });
  // clock turret on the front right corner
  const tu = hu - 0.1, tv = hv * 0.5, th = 0.42 + 0.06 * c.sz;
  f.box(s, tu, Y0, tv, 0.13, th, 0.13, red);
  for (const y of [0.13, th - 0.13, th - 0.012]) f.box(s, tu, Y0 + y, tv, 0.148, 0.016, 0.148, cream);
  for (const [a, b] of [[0, 1], [1, 0]]) {
    const bat = c.on ? f.b.e : s;
    f.face(s, tu + a * 0.065, tv + b * 0.065, a, b, -0.045, 0.045, Y0 + th - 0.108, Y0 + th - 0.018, green, 0, 0.003);
    f.face(bat, tu + a * 0.065, tv + b * 0.065, a, b, -0.033, 0.033, Y0 + th - 0.096, Y0 + th - 0.03, c.on ? PAPER : cream, c.on ? 2.52 : 0, 0.0055);
    f.face(s, tu + a * 0.065, tv + b * 0.065, a, b, -0.003, 0.003, Y0 + th - 0.065, Y0 + th - 0.036, DARK, 0, 0.0085);
    f.face(s, tu + a * 0.065, tv + b * 0.065, a, b, 0.003, 0.021, Y0 + th - 0.065, Y0 + th - 0.059, DARK, 0, 0.0085);
  }
  f.hip(s, tu, Y0 + th + 0.004, tv, 0.15, 0.15, 0.14, green);
  pole(c, tu, Y0 + th + 0.14, tv, 0.06, cream, 0.003);
  stalls(c, -hu * 0.74, hu * 0.5, hv * 0.78, 3 * c.sz, [red, green, K(c, '#e6b448')], cream);
}

/** Row of small market stalls with striped tops and a few goods. */
function stalls(c: C, u0: number, u1: number, v: number, n: number, cols: RGB[], pale: RGB, w = 0.13): void {
  const { f, s } = c;
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? (u0 + u1) / 2 : u0 + i * ((u1 - u0) / (n - 1)), col = cols[i % cols.length];
    f.box(s, u, Y0, v, w - 0.02, 0.032, 0.05, K(c, '#c79a66'));
    for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(s, u + a * (w / 2 - 0.006), Y0, v + b * 0.034, 0.005, 0.085, 0.005, pale);
    const m = 4, q = w / m;
    for (let k = 0; k < m; k++) {
      const a = u - w / 2 + k * q, b = a + q, cc = k % 2 ? pale : col;
      f.quad(s, [a, Y0 + 0.083, v + 0.045], [b, Y0 + 0.083, v + 0.045], [b, Y0 + 0.112, v], [a, Y0 + 0.112, v], cc);
      f.quad(s, [b, Y0 + 0.083, v - 0.045], [a, Y0 + 0.083, v - 0.045], [a, Y0 + 0.112, v], [b, Y0 + 0.112, v], cc);
    }
    f.tri(s, [u + w / 2, Y0 + 0.083, v + 0.045], [u + w / 2, Y0 + 0.083, v - 0.045], [u + w / 2, Y0 + 0.112, v], col);
    f.tri(s, [u - w / 2, Y0 + 0.083, v - 0.045], [u - w / 2, Y0 + 0.083, v + 0.045], [u - w / 2, Y0 + 0.112, v], col);
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.box(s, u - 0.036 + k * 0.024, Y0 + 0.032, v + 0.008, 0.014, 0.012 + (k % 2) * 0.008, 0.02, K(c, ['#4f8fb0', '#d8733f', '#e8d9b8', '#8a5fae'][(k + i) % 4]));
    });
    if (c.on) f.box(f.b.e, u, Y0 + 0.074, v, 0.05, 0.006, 0.008, WARM, { e: 2.52 });
  }
}

/** 61. Tram depot market: long brick shed with three glazed gable tracks, an old tram as the coffee stall out front. */
function buildTramShedMarket(lot: Lot): void {
  const c = mk(lot, 593, '#a5a29a');
  const { f, s } = c;
  const { hu, hv } = c;
  const brick = K(c, '#c4784e'), stone = K(c, '#f1e2c0'), blue = K(c, '#33678a'), roof = K(c, '#86959c');
  const n = 3 + (c.sz > 1 ? c.sz - 1 : 0), w = (hu * 1.76) / n, v0 = -hv * 0.88, v1 = hv * 0.14, H = 0.17 + 0.03 * (c.sz - 1), rh = Math.min(0.16, w * 0.36);
  for (let k = 0; k < n; k++) {
    const a = -hu * 0.88 + k * w + 0.001, b = a + w - 0.002, cu = (a + b) / 2;
    f.rbox(s, a, v0, b, v1, Y0, H, brick);
    f.quad(s, [b, Y0 + H, v1], [b, Y0 + H, v0], [cu, Y0 + H + rh, v0], [cu, Y0 + H + rh, v1], roof);
    f.quad(s, [a, Y0 + H, v0], [a, Y0 + H, v1], [cu, Y0 + H + rh, v1], [cu, Y0 + H + rh, v0], shade(roof, 1.08));
    f.tri(s, [b, Y0 + H, v0], [a, Y0 + H, v0], [cu, Y0 + H + rh, v0], brick);
    f.tri(s, [a, Y0 + H, v1], [b, Y0 + H, v1], [cu, Y0 + H + rh, v1], brick);
    // rooflights both slopes
    const e = c.on ? 0.8 : 0, g = dayGlassTint(rgb('#8fb3bd'), WARM_LIT, c.on, 0.1), hw = (b - a) / 2;
    for (let i = 0; i < 2 * c.sz; i++) {
      const z0 = v0 + 0.06 + i * ((v1 - v0 - 0.08) / (2 * c.sz)), z1 = z0 + (v1 - v0 - 0.08) / (2 * c.sz) - 0.04;
      for (const q of [-1, 1]) {
        const p = (t: number, z: number): V3 => [cu + q * hw * (1 - t), Y0 + H + rh * t + 0.0045, z];
        if (q > 0) f.quad(c.g, p(0.3, z1), p(0.3, z0), p(0.78, z0), p(0.78, z1), g, e);
        else f.quad(c.g, p(0.3, z0), p(0.3, z1), p(0.78, z1), p(0.78, z0), g, e);
      }
    }
    for (const q of [-1, 1]) emitStrut(f, s, [cu + q * hw * 0.97, Y0 + H + 0.004, v1 + 0.003], [cu, Y0 + H + rh + 0.004, v1 + 0.003], 0.009, stone);
    arch(c, s, cu, Y0, v1 + 0.003, hw * 0.74, H * 0.62, stone, 0, 10);
    arch(c, c.g, cu, Y0 + 0.004, v1 + 0.0055, hw * 0.62, H * 0.6, dayGlassTint(rgb('#7f9aa0'), WARM_LIT, c.on, 0.1), c.on ? 2.55 : 0, 10);
    f.rbox(s, cu - 0.004, v1 + 0.006, cu + 0.004, v1 + 0.012, Y0, H * 0.62 + hw * 0.55, blue);
    f.rbox(s, cu - hw * 0.62, v1 + 0.006, cu + hw * 0.62, v1 + 0.0125, Y0 + H * 0.58, 0.01, blue);
    disc(c, s, cu, Y0 + H + rh * 0.42, v1 + 0.0085, Math.min(0.024, rh * 0.2), blue, 12);
    // rails in the yard
    for (const q of [-0.018, 0.018]) f.rbox(c.m, cu + q - 0.002, v1 + 0.02, cu + q + 0.002, hv * 0.94, Y0, 0.0045, STEEL);
  }
  windowRows(f, -hu * 0.88, v0, -hu * 0.88 + n * w - 0.001, v1, 1, [Y0 + 0.05], c.seed, { bays: 3 * c.sz, wFrac: 0.56, winH: H * 0.5, col: rgb('#6f8b96'), lit: c.lit, sill: stone, mullion: stone });
  // old tram on the first track
  const tu = -hu * 0.88 + w * 0.5, tv = hv * 0.56, L = 0.27;
  f.box(s, tu, Y0 + 0.012, tv, 0.078, 0.036, L, K(c, '#c9473f'));
  f.box(s, tu, Y0 + 0.048, tv, 0.074, 0.034, L - 0.02, stone);
  for (const q of [-1, 1]) pane(c, tu + q * 0.037, tv, q, 0, -L / 2 + 0.024, L / 2 - 0.024, Y0 + 0.053, Y0 + 0.077, rgb('#6f8b96'), 2.55, 0.003);
  pane(c, tu, tv + L / 2 - 0.01, 0, 1, -0.028, 0.028, Y0 + 0.053, Y0 + 0.077, rgb('#6f8b96'), 2.55, 0.003);
  f.box(s, tu, Y0 + 0.082, tv, 0.082, 0.012, L + 0.01, stone, { top: K(c, '#8fa0a8') });
  lamp(c, tu, Y0 + 0.028, tv + L / 2, 0.014, 0.012, 0.008);
  stalls(c, tu + w, hu * 0.76, hv * 0.4, Math.max(2, 3 * c.sz - 1), [blue, K(c, '#e6a83c'), K(c, '#c9473f')], stone);
  stalls(c, tu + w, hu * 0.76, hv * 0.76, Math.max(2, 3 * c.sz - 1), [K(c, '#5f9f5a'), blue, K(c, '#e6a83c')], stone);
}

/** 62. Pottery yard: a great brick bottle kiln with low studio ranges round it and rows of pots drying outside. */
function buildPotteryYard(lot: Lot): void {
  const c = mk(lot, 599, '#c2a987');
  const { f, s } = c;
  const { hu, hv } = c;
  const brick = K(c, '#b5644a'), wall = K(c, '#f3e6cb'), tile = K(c, '#a5583f'), blue = K(c, '#3f79a8');
  const kiln = (u: number, v: number, k: number): void => {
    // bottle outline in stacked rings
    const prof: [number, number][] = [[0.17, 0], [0.19, 0.08], [0.195, 0.16], [0.18, 0.24], [0.14, 0.32], [0.09, 0.4], [0.062, 0.48], [0.054, 0.6], [0.064, 0.62], [0.062, 0.65]];
    for (let i = 0; i < prof.length - 1; i++) f.cyl(s, u, Y0 + prof[i][1] * k, v, prof[i][0] * k, (prof[i + 1][1] - prof[i][1]) * k, i % 2 ? brick : shade(brick, 1.08), 16, prof[i + 1][0] * k, i === prof.length - 2 ? DARK : undefined);
    for (const y of [0.09, 0.22]) f.cyl(s, u, Y0 + y * k, v, 0.2 * k, 0.012, K(c, '#6c5a55'), 16);
    const z = v + 0.186 * k;
    f.rbox(s, u - 0.05 * k, z - 0.05 * k, u + 0.05 * k, z + 0.024, Y0, 0.12 * k, brick, { top: tile });
    pane(c, u, z + 0.024, 0, 1, -0.032 * k, 0.032 * k, Y0 + 0.006, Y0 + 0.088 * k, rgb('#7d5a44'), 2.55);
    if (c.on) smokePuffs(f, u, Y0 + 0.66 * k, v, 0.03 * k, 3, rgb('#dedad0'));
  };
  const kk = 0.92 + 0.2 * (c.sz - 1);
  kiln(-hu * 0.1, -hv * 0.06, kk);
  if (c.sz > 1) kiln(hu * 0.42, hv * 0.16, 0.8);
  if (c.sz > 2) kiln(-hu * 0.52, hv * 0.22, 0.9);
  // studio ranges, back and right
  const d = 0.17 + 0.05 * (c.sz - 1), H = 0.13;
  const back: Rect = [-hu * 0.88, -hv * 0.88, hu * 0.88, -hv * 0.88 + d], right: Rect = [hu * 0.88 - d, back[3] + 0.002, hu * 0.88, hv * 0.36];
  f.rbox(s, back[0], back[1], back[2], back[3], Y0, H + 0.1, wall);
  pitchedRoof(f, back[0], back[1], back[2], back[3], Y0 + H + 0.1, 0.08, tile, { kind: 'gable', ridgeU: true, overhang: 0.012, trim: wall, gableWall: wall });
  if (c.sz === 1 || c.sz > 1) {
    f.rbox(s, right[0], right[1], right[2], right[3], Y0, H, wall);
    pitchedRoof(f, right[0], right[1] + 0.012, right[2], right[3], Y0 + H, 0.07, tile, { kind: 'gable', ridgeU: false, overhang: 0.01, trim: wall, gableWall: wall });
  }
  glass(c, 0, back[3], back[0] + 0.03, right[0] - 0.03, Y0 + 0.13, Y0 + 0.205, 6 * c.sz, rgb('#7594a0'), blue, 0.84);
  pane(c, (right[0] + right[2]) / 2, right[3], 0, 1, -d * 0.36, d * 0.36, Y0 + 0.014, Y0 + 0.1, rgb('#7594a0'), 2.55);
  for (let i = 0; i < 3 * c.sz; i++) pane(c, right[2], right[1] + 0.07 + i * ((right[3] - right[1] - 0.14) / (3 * c.sz - 1)), 1, 0, -0.036, 0.036, Y0 + 0.045, Y0 + 0.1, rgb('#7594a0'), 0.8);
  // drying racks with pots, giant glazed jar as the sign
  for (let i = 0; i < 2 * c.sz; i++) {
    const u = -hu * 0.68 + i * 0.34, v = hv * 0.6;
    for (const y of [0.012, 0.05]) f.box(s, u, Y0 + y, v, 0.2, 0.006, 0.05, K(c, '#a5744a'));
    for (const a of [-0.096, 0.096]) f.box(s, u + a, Y0, v, 0.007, 0.06, 0.044, K(c, '#8a5f40'));
    for (let k = 0; k < 5; k++) for (const y of [0.018, 0.056]) f.cyl(s, u - 0.076 + k * 0.038, Y0 + y, v, 0.01, 0.022, K(c, ['#e8d3b0', '#3f79a8', '#c9774a', '#7fa88a', '#f3e6cb'][(k + i + (y > 0.03 ? 2 : 0)) % 5]), 7, 0.013);
  }
  const ju = hu * 0.72, jv = hv * 0.7;
  for (const [y, q, q2, h, col] of [[0, 0.03, 0.062, 0.05, blue], [0.05, 0.062, 0.058, 0.03, wall], [0.08, 0.058, 0.026, 0.05, blue], [0.13, 0.026, 0.036, 0.02, wall]] as [number, number, number, number, RGB][]) f.cyl(s, ju, Y0 + y, jv, q, h, col, 14, q2, DARK);
  for (let i = 0; i < 5 * c.sz; i++) f.cyl(s, -hu * 0.78 + i * ((hu * 1.24) / (5 * c.sz - 1)), Y0, hv * 0.82 + (i % 2) * 0.03, 0.018, 0.034, K(c, ['#c9774a', '#3f79a8', '#e8d3b0'][i % 3]), 8, 0.024);
  if (!c.boarded) festoon(c, [-hu * 0.84, Y0 + 0.17, hv * 0.44], [hu * 0.88 - d, Y0 + 0.17, hv * 0.34], 9 * c.sz, 0.03);
  pole(c, -hu * 0.84, Y0, hv * 0.44, 0.175, DARK, 0.005);
}

/** 63. Makers' barns: big gambrel-roofed timber barns with hay doors, a wind pump and stalls on the grass. */
function buildMakersBarns(lot: Lot): void {
  const c = mk(lot, 601, '#93b562');
  const { f, s } = c;
  const { hu, hv } = c;
  const cols = [K(c, '#b8473a'), K(c, '#4a7f8c'), K(c, '#d9a441')], white = K(c, '#fbf5e6'), roof = K(c, '#8a979c');
  const n = c.sz, v0 = -hv * 0.86, v1 = hv * 0.24, w = Math.min(hu * 1.12, (hu * 1.5) / n);
  for (let k = 0; k < n; k++) {
    const a = -hu * 0.88 + k * (w + 0.03), b = a + w, wall = cols[k % 3], H = 0.13 + 0.02 * c.sz, h = Math.min(0.32, w * 0.42), front = v1 - (k % 2) * 0.14, cu = (a + b) / 2, hw = w / 2;
    f.rbox(s, a, v0, b, front, Y0, H, wall);
    // gambrel with the gable to the street
    const top = Y0 + H, yk = top + h * 0.62, yr = top + h, k0 = hw * 0.62, ov = 0.02, z0 = v0 - 0.012, z1 = front + ov;
    f.quad(s, [b + 0.012, top - 0.012, z1], [b + 0.012, top - 0.012, z0], [cu + k0, yk, z0], [cu + k0, yk, z1], roof);
    f.quad(s, [a - 0.012, top - 0.012, z0], [a - 0.012, top - 0.012, z1], [cu - k0, yk, z1], [cu - k0, yk, z0], shade(roof, 0.92));
    f.quad(s, [cu + k0, yk, z1], [cu + k0, yk, z0], [cu, yr, z0], [cu, yr, z1], shade(roof, 1.1));
    f.quad(s, [cu - k0, yk, z0], [cu - k0, yk, z1], [cu, yr, z1], [cu, yr, z0], shade(roof, 1.04));
    for (const [z, dir] of [[front, 1], [v0, -1]] as const) {
      const L: V3 = [a, top, z], R: V3 = [b, top, z], KR: V3 = [cu + k0, yk - 0.002, z], KL: V3 = [cu - k0, yk - 0.002, z], T: V3 = [cu, yr - 0.002, z];
      if (dir > 0) {
        f.quad(s, L, R, KR, KL, wall);
        f.tri(s, KL, KR, T, wall);
      } else {
        f.quad(s, R, L, KL, KR, wall);
        f.tri(s, KR, KL, T, wall);
      }
    }
    for (const [p, q] of [[[b + 0.012, top - 0.012], [cu + k0, yk]], [[cu + k0, yk], [cu, yr]], [[cu, yr], [cu - k0, yk]], [[cu - k0, yk], [a - 0.012, top - 0.012]]] as [number, number][][]) emitStrut(f, s, [p[0], p[1], z1 - 0.004], [q[0], q[1], z1 - 0.004], 0.01, white);
    // big doors open onto a lit floor, X-braced leaves
    pane(c, cu, front, 0, 1, -hw * 0.34, hw * 0.34, Y0 + 0.004, Y0 + H * 0.86, rgb('#8a7350'), 2.55);
    for (const q of [-1, 1]) {
      const x0 = cu + q * hw * 0.36, x1 = cu + q * hw * 0.74, lo = Math.min(x0, x1), hi = Math.max(x0, x1);
      f.rbox(s, lo, front, hi, front + 0.007, Y0 + 0.004, H * 0.84, white);
      f.rbox(s, lo + 0.008, front + 0.006, hi - 0.008, front + 0.0095, Y0 + 0.012, H * 0.84 - 0.016, wall);
      emitStrut(f, s, [lo + 0.01, Y0 + 0.016, front + 0.0095], [hi - 0.01, Y0 + H * 0.82, front + 0.0095], 0.005, white);
      emitStrut(f, s, [hi - 0.01, Y0 + 0.016, front + 0.0105], [lo + 0.01, Y0 + H * 0.82, front + 0.0105], 0.005, white);
    }
    f.rbox(s, cu - 0.045, front, cu + 0.045, front + 0.007, top + h * 0.2, h * 0.38, white);
    pane(c, cu, front + 0.007, 0, 1, -0.036, 0.036, top + h * 0.2 + 0.008, top + h * 0.58 - 0.008, rgb('#6f8b90'), 0.84);
    if (k === n - 1) windowRows(f, a, v0, b, front, 1, [Y0 + 0.045], c.seed, { bays: 3 * c.sz, wFrac: 0.4, winH: 0.056, col: rgb('#6f8b90'), lit: c.lit, sill: white, mullion: white });
    f.box(s, cu, yr - 0.014, v0 + (front - v0) * 0.5, 0.06, 0.05, 0.06, white);
    f.hip(s, cu, yr + 0.036, v0 + (front - v0) * 0.5, 0.078, 0.078, 0.05, wall);
  }
  // wind pump on a lattice tower
  const px = hu - 0.12, pz = -hv * 0.62, ph = 0.44;
  for (const a of [-1, 1]) for (const b of [-1, 1]) emitStrut(f, s, [px + a * 0.05, Y0, pz + b * 0.05], [px + a * 0.008, Y0 + ph, pz + b * 0.008], 0.007, K(c, '#8a979c'));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, b = a + 0.36, q = 0.085, y = Y0 + ph + 0.01, z = pz + 0.03;
    f.quad(s, [px + Math.cos(a) * 0.02, y + Math.sin(a) * 0.02, z], [px + Math.cos(a) * q, y + Math.sin(a) * q, z], [px + Math.cos(b) * q, y + Math.sin(b) * q, z + 0.008], [px + Math.cos(b) * 0.02, y + Math.sin(b) * 0.02, z + 0.004], i % 2 ? white : cols[0]);
  }
  f.rbox(s, px - 0.004, pz - 0.09, px + 0.004, pz + 0.03, Y0 + ph + 0.004, 0.01, DARK);
  f.rbox(s, px - 0.003, pz - 0.14, px + 0.003, pz - 0.08, Y0 + ph - 0.02, 0.055, cols[0]);
  // path, stalls, hay bales
  patch(c, [-hu * 0.9, hv * 0.36, hu * 0.9, hv * 0.9], '#dcc79c');
  stalls(c, -hu * 0.72, hu * 0.72, hv * 0.66, 3 * c.sz, cols, white, 0.14);
  for (let i = 0; i < 3; i++) f.hcylU(s, hu * 0.5 + i * 0.075, hu * 0.5 + i * 0.075 + 0.06, hv * 0.24 + 0.046, Y0 + 0.032, 0.032, K(c, '#e6c86a'), 10);
  f.tree(hu - 0.12, -hv * 0.1, 0.4, 0.3, false, Y0);
}

/** 64. Mediterranean arcade market: cream arcades round an open court packed with big canvas umbrellas. */
function buildArcadeMarket(lot: Lot): void {
  const c = mk(lot, 607, '#d4bf97');
  const { f, s } = c;
  const { hu, hv } = c;
  const cream = K(c, '#f6e3b8'), terra = K(c, '#cf7a50'), white = K(c, '#fffaf0'), blue = K(c, '#3f88a8');
  const d = 0.2 + 0.05 * (c.sz - 1), H = 0.24, u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.88, v1 = hv * 0.6;
  const back: Rect = [u0, v0, u1, v0 + d], left: Rect = [u0, v0 + d + 0.002, u0 + d, v1];
  f.rbox(s, back[0], back[1], back[2], back[3], Y0, H + 0.05, cream);
  pitchedRoof(f, back[0], back[1], back[2], back[3], Y0 + H + 0.05, 0.07, terra, { kind: 'hip', overhang: 0.02, trim: white });
  f.rbox(s, left[0], left[1], left[2], left[3], Y0, H - 0.05, cream);
  pitchedRoof(f, left[0], left[1] + 0.02, left[2], left[3], Y0 + H - 0.05, 0.06, terra, { kind: 'hip', overhang: 0.018, trim: white });
  const na = 4 * c.sz, aw = (u1 - left[2] - 0.02) / na;
  for (let i = 0; i < na; i++) {
    const u = left[2] + 0.02 + (i + 0.5) * aw;
    arch(c, c.g, u, Y0 + 0.004, back[3] + 0.004, Math.min(0.05, aw * 0.38), 0.06, dayGlassTint(rgb('#8a7352'), WARM_LIT, c.on, 0.1), c.on ? 2.55 : 0);
    f.face(s, 0, back[3], 0, 1, u - 0.026, u + 0.026, Y0 + 0.16, Y0 + 0.23, blue, 0, 0.004);
    pane(c, u, back[3], 0, 1, -0.014, 0.014, Y0 + 0.165, Y0 + 0.225, rgb('#6f848a'), [2.4, 2.25, 2.45][i % 3], 0.0065);
  }
  const nl = 3 * c.sz;
  for (let i = 0; i < nl; i++) {
    const v = left[1] + 0.03 + (i + 0.5) * ((v1 - left[1] - 0.04) / nl), hw = Math.min(0.045, (v1 - left[1]) / nl * 0.36), x = left[2] + 0.004;
    const g = dayGlassTint(rgb('#8a7352'), WARM_LIT, c.on, 0.1), e = c.on ? 2.55 : 0, yb = Y0 + 0.08;
    f.quad(c.g, [x, Y0 + 0.004, v + hw], [x, Y0 + 0.004, v - hw], [x, yb, v - hw], [x, yb, v + hw], g, e);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI, b = ((k + 1) / 6) * Math.PI;
      f.tri(c.g, [x, yb, v], [x, yb + Math.sin(a) * hw, v + Math.cos(a) * hw], [x, yb + Math.sin(b) * hw, v + Math.cos(b) * hw], g, e);
    }
    f.rbox(s, left[2], v - hw - 0.006, left[2] + 0.02, v + hw + 0.006, Y0 + 0.13, 0.008, i % 2 ? blue : terra);
  }
  archWin(c, (left[0] + left[2]) / 2, Y0 + 0.02, v1, d * 0.24, 0.07, white, rgb('#7d8a86'), 2.55);
  for (let i = 0; i < 3 * c.sz; i++) pane(c, u1, back[1] + 0.05 + i * ((d - 0.1) / (3 * c.sz - 1)), 1, 0, -0.012, 0.012, Y0 + 0.15, Y0 + 0.21, rgb('#6f848a'), 0.7);
  // bell tower at the inner corner
  const bu = left[2] - 0.03, bv = back[3] - 0.03, th = H + 0.3;
  f.box(s, bu, Y0, bv, 0.13, th, 0.13, cream);
  for (const y of [H + 0.12, th - 0.01]) f.box(s, bu, Y0 + y, bv, 0.15, 0.014, 0.15, white);
  archWin(c, bu, Y0 + H + 0.16, bv + 0.065, 0.028, 0.05, white, rgb('#6f848a'), 2.55);
  pane(c, bu + 0.065, bv, 1, 0, -0.026, 0.026, Y0 + H + 0.16, Y0 + H + 0.235, rgb('#6f848a'), 2.55);
  f.hip(s, bu, Y0 + th + 0.004, bv, 0.16, 0.16, 0.08, terra);
  // umbrellas over trestles, each a square canvas
  const cu0 = left[2] + 0.1, cv0 = back[3] + 0.11, nu = 1 + c.sz * 2 - (c.sz === 1 ? 1 : 0), nv = nu, su = (u1 - cu0 - 0.08) / Math.max(1, nu - 1), sv = (hv - 0.135 - cv0) / Math.max(1, nv - 1);
  const cols = [white, terra, blue, K(c, '#edbf52')];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = cu0 + i * su, v = cv0 + j * sv, q = Math.min(0.105, Math.min(su, sv) * 0.44), col = cols[(i * 2 + j * 3) % 4], y = Y0 + 0.105 + ((i + j) % 2) * 0.012;
    pole(c, u, Y0, v, y + 0.04 - Y0, K(c, '#a5744a'), 0.004);
    canopy(c, u, y, v, q, 0.045, col, 3.15);
    f.box(s, u, Y0, v, q * 1.5, 0.03, 0.05, K(c, '#c79a66'));
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.box(s, u + (k - 1.5) * q * 0.36, Y0 + 0.03, v, 0.018, 0.014, 0.024, K(c, ['#5f9f5a', '#d8733f', '#e6b448', '#8a5fae'][(k + i + j) % 4]));
    });
    if (c.on) f.box(f.b.e, u, y - 0.008, v, 0.04, 0.006, 0.04, WARM, { e: 2.52 });
  }
  // strings of bulbs from the bell tower to a mast in the court and on to its corners
  const mu = cu0 + (Math.ceil(nu / 2) - 0.5) * su, mv = cv0 + (Math.floor(nv / 2) - 0.5) * sv, my = Y0 + 0.27, wood = K(c, '#a5744a');
  const ends: V3[] = [[mu, my, mv], [hu * 0.9, Y0 + 0.21, hv * 0.93], [left[2] + 0.05, Y0 + 0.21, hv * 0.93], [hu * 0.93, Y0 + 0.21, back[3] + 0.06]];
  for (const p of ends) pole(c, p[0], Y0, p[2], p[1] - Y0, wood, 0.006);
  if (!c.boarded) {
    festoon(c, [bu + 0.07, Y0 + H + 0.13, bv + 0.07], ends[0], 5 + 4 * c.sz, 0.03);
    for (const p of ends.slice(1)) festoon(c, ends[0], p, 5 + 5 * c.sz, 0.03);
  }
}

/** 65. Container makers' village: small coloured units on two levels round a timber stage with a slatted shade roof. */
function buildMakersVillage(lot: Lot): void {
  const c = mk(lot, 613, '#b8b3a6');
  const { f, s } = c;
  const { hu, hv } = c;
  const cols = ['#3f98a0', '#e8a33c', '#d8604c', '#f1ead9', '#6b9f5a', '#8a78b0'].map((h) => K(c, h)), wood = K(c, '#c0905c'), white = K(c, '#fbf6ea');
  const L = 0.3, W = 0.15, h = 0.105;
  let k = 0;
  const unit = (u: number, v: number, along: boolean, y: number): void => {
    const col = cols[(k * 5 + 1) % 6], su = along ? L : W, sv = along ? W : L, o = (k % 3) * 0.0008;
    k++;
    f.box(s, u, y, v, su - o, h, sv - o, col, { top: shade(col, 1.12) });
    const vf = v + (sv - o) / 2, uf = u + (su - o) / 2;
    if (along) {
      pane(c, u - 0.03, vf, 0, 1, -0.085, 0.085, y + 0.02, y + 0.086, rgb('#7d8f8e'), y > Y0 + 0.05 ? 0.84 : 2.55);
      f.rbox(s, u - 0.125, vf, u + 0.065, vf + 0.05, y + 0.09, 0.006, k % 2 ? white : wood);
      f.face(s, u + 0.1, vf, 0, 1, -0.022, 0.022, y + 0.004, y + 0.086, white, 0, 0.004);
    } else {
      pane(c, uf, v, 1, 0, -0.085, 0.085, y + 0.02, y + 0.086, rgb('#7d8f8e'), y > Y0 + 0.05 ? 0.84 : 2.55);
      pane(c, u, vf, 0, 1, -0.045, 0.045, y + 0.014, y + 0.086, rgb('#7d8f8e'), y > Y0 + 0.05 ? 0.6 : 2.55);
    }
  };
  // back row and left column, upper units bridging the gaps
  const x0 = -hu * 0.9, z0 = -hv * 0.9, nu = Math.floor((hu * 1.8) / (L + 0.02)), nl = Math.floor((hv * 1.5 - W) / (L + 0.02));
  const step = (hu * 1.8 - L) / Math.max(1, nu - 1);
  for (let i = 0; i < nu; i++) unit(x0 + L / 2 + i * step, z0 + W / 2, true, Y0);
  for (let i = 0; i < nl; i++) unit(x0 + W / 2, z0 + W + 0.03 + L / 2 + i * (L + 0.02), false, Y0);
  const y2 = Y0 + h + 0.0015;
  for (let i = 0; i < nu - 1; i += 2) unit(x0 + L / 2 + (i + 0.4) * step, z0 + W / 2, true, y2);
  if (nu > 1 || c.sz === 1) unit(hu * 0.9 - L / 2, z0 + W / 2 + 0.002, true, y2 + 0.0015);
  for (let i = 0; i < nl; i += 2) unit(x0 + W / 2 + 0.002, z0 + W + 0.05 + L / 2 + i * (L + 0.02), false, y2);
  if (c.sz > 1) for (let i = 0; i < 2 * (c.sz - 1); i++) unit(hu * 0.86 - W / 2, z0 + W + 0.12 + L / 2 + i * (L + 0.06), false, Y0);
  // slatted shade roof over a stage
  const p: Rect = [x0 + W + 0.12, z0 + W + 0.12, (c.sz > 1 ? hu * 0.86 - W - 0.14 : hu * 0.84), hv * 0.36], ry = Y0 + 0.2 + 0.03 * (c.sz - 1);
  f.rbox(s, p[0] + 0.02, p[1] + 0.02, p[2] - 0.02, p[3] - 0.02, Y0, 0.016, wood);
  for (const u of [p[0] + 0.012, p[2] - 0.012]) for (const v of [p[1] + 0.012, p[3] - 0.012]) f.box(s, u, Y0, v, 0.016, ry - Y0, 0.016, white);
  for (const v of [p[1] + 0.012, p[3] - 0.012]) f.rbox(s, p[0], v - 0.008, p[2], v + 0.008, ry, 0.016, white);
  const ns = 9 * c.sz;
  for (let i = 0; i < ns; i++) {
    const u = p[0] + (i + 0.5) * ((p[2] - p[0]) / ns);
    f.rbox(s, u - (p[2] - p[0]) / ns * 0.3, p[1] - 0.02, u + (p[2] - p[0]) / ns * 0.3, p[3] + 0.02, ry + 0.017, 0.01, cols[(i * 2) % 6]);
  }
  if (!c.boarded) for (const v of [p[1] + 0.05, p[3] - 0.05]) festoon(c, [p[0] + 0.02, ry - 0.004, v], [p[2] - 0.02, ry - 0.004, v], 6 * c.sz, 0.024);
  for (let i = 0; i < 2 * c.sz; i++) table(c, p[0] + 0.08 + i * ((p[2] - p[0] - 0.16) / (2 * c.sz - 1)), Y0 + 0.016, (p[1] + p[3]) / 2);
  // stalls and a planted front
  stalls(c, -hu * 0.36, hu * 0.74, hv * 0.62, 3 * c.sz - 1, [cols[0], cols[2], cols[1]], white, 0.13);
  for (let i = 0; i < 3 * c.sz; i++) planter(c, -hu * 0.74 + i * ((hu * 1.48) / (3 * c.sz - 1)), Y0, hv * 0.88, 0.15, 0.036, wood);
  f.tree(-hu * 0.72, hv * 0.68, 0.36, 0.4, false, Y0);
}

const PASS_4: CivicStyleEntry[] = [
  { id: 'loft_cotton_mill', label: 'Millrace Lofts', style: 'Riverside mill with a stair tower', fn: buildMillLofts, structure: 'loft_apartments', minEra: 2 },
  { id: 'loft_garment_court', label: 'Garment Court Lofts', style: 'Three brick ranges round a court', fn: buildCourtLofts, structure: 'loft_apartments', minEra: 2 },
  { id: 'loft_grain_silos', label: 'Grain Silo Lofts', style: 'Converted concrete grain silos', fn: buildSiloLofts, structure: 'loft_apartments', minEra: 4 },
  { id: 'loft_cast_iron', label: 'Cast-Iron Lofts', style: 'Columned iron fronts with fire escapes', fn: buildCastIronLofts, structure: 'loft_apartments', minEra: 2 },
  { id: 'loft_printworks', label: 'Printworks Lofts', style: 'Brick printworks with new glass storeys', fn: buildPrintworksLofts, structure: 'loft_apartments', minEra: 4 },
  { id: 'loft_canal_gables', label: 'Canal Warehouse Lofts', style: 'Narrow gabled warehouses on a quay', fn: buildCanalLofts, structure: 'loft_apartments', minEra: 2 },
  { id: 'gallery_daylight', label: 'Daylight Gallery', style: 'White halls under saw-tooth roof lights', fn: buildDaylightGallery, structure: 'gallery_loft', minEra: 3 },
  { id: 'gallery_corten_cubes', label: 'Rust Cube Gallery', style: 'Stacked weathering-steel cubes', fn: buildCortenGallery, structure: 'gallery_loft', minEra: 4 },
  { id: 'gallery_kunsthalle', label: 'White Box Kunsthalle', style: 'Arched brick hall with a white box on top', fn: buildKunsthalle, structure: 'gallery_loft', minEra: 4 },
  { id: 'gallery_boiler_house', label: 'Boiler House Sculpture Hall', style: 'Gabled brick works with a square chimney', fn: buildBoilerGallery, structure: 'gallery_loft', minEra: 2 },
  { id: 'gallery_pinwheel', label: 'Pinwheel Pavilions Gallery', style: 'Four sharp-roofed pavilions round a court', fn: buildPinwheelGallery, structure: 'gallery_loft', minEra: 4 },
  { id: 'gallery_mural_studios', label: 'Mural Studios', style: 'Painted roller-shutter workshops', fn: buildMuralStudios, structure: 'gallery_loft', minEra: 3 },
  { id: 'craft_iron_hall', label: 'Clock Turret Craft Hall', style: 'Victorian iron and glass market hall', fn: buildIronMarket, structure: 'craft_market', minEra: 2 },
  { id: 'craft_tram_shed', label: 'Tram Shed Makers Market', style: 'Brick tram depot with a parked tram', fn: buildTramShedMarket, structure: 'craft_market', minEra: 2 },
  { id: 'craft_bottle_kiln', label: 'Bottle Kiln Pottery Yard', style: 'Potteries with brick bottle kilns', fn: buildPotteryYard, structure: 'craft_market', minEra: 2 },
  { id: 'craft_makers_barns', label: 'Makers Barns', style: 'Gambrel barns with a wind pump', fn: buildMakersBarns, structure: 'craft_market', minEra: 2 },
  { id: 'craft_arcade_court', label: 'Umbrella Court Market', style: 'Mediterranean arcades round a court', fn: buildArcadeMarket, structure: 'craft_market', minEra: 2 },
  { id: 'craft_container_village', label: 'Container Makers Village', style: 'Two-level containers under a slatted shade', fn: buildMakersVillage, structure: 'craft_market', minEra: 4 },
];

export const NIGHT_VENUES2_CATALOG: readonly CivicStyleEntry[] = [...PASS_1, ...PASS_2, ...PASS_3, ...PASS_4];
