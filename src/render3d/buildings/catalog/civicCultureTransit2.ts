/**
 * 40 train stations, libraries, courthouses & post offices (second catalog wave).
 *
 * Stations keep the shared ground-station layout: rail on v = 0, platform on +v, headhouse behind the track.
 * The other three types face the street on +v with a forecourt, and scale width, depth and height with the lot.
 * Small helpers are copied here because this module may only take types from the pool module.
 * Reserved random salt band: 5900-5999.
 */
import type { CivicStyleEntry } from '../civicStyleCatalog.ts';
import { rgb, shade, type RGB } from '../../geoKit.ts';
import { hasAdjacentElevatedRoad } from '../../../sim/stationAlignment.ts';
import { emitElevatedSkybridgeStubs, emitLotRailSegment } from '../industrial.ts';
import { archFace } from '../heroKit.ts';
import {
  P,
  bench,
  car,
  clockFace,
  detail,
  flagPole,
  groundPlaza,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  weatherCol,
  type Lot,
} from '../kit.ts';
import { bed, crateStack, doorTrim, kitBlock, roofBits, winTrim } from './civicTrim.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from '../world/shared.ts';

const WARM = rgb('#ffd98a');
const LAMP = rgb('#fef08a');
const GOLD = rgb('#d7b14a');
const GLASS = rgb('#5b7e96');
const TEAL = rgb('#4a838e');
const DOOR = rgb('#4b545e');
const IRON = rgb('#555e69');
const ROOF_ZINC = rgb('#79858f');
const EDGE_YELLOW = rgb('#d8ac2e');
const SKIN = rgb('#d9a77f');
/** Top of the office window band: the only office level that leaves most windows lit after midnight. */
const NIGHT = 0.222;

/* -------------------------------------------------------------------------------------------- */
/* Context and shared helpers                                                                    */
/* -------------------------------------------------------------------------------------------- */

interface C {
  lot: Lot;
  f: Lot['f'];
  s: Lot['f']['b']['s'];
  e: Lot['f']['b']['e'];
  g: Lot['f']['b']['g'];
  m: Lot['f']['b']['m'];
  hu: number;
  hv: number;
  boarded: boolean;
  lit: number;
  on: boolean;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  seed: number;
  /** height factor for bigger footprints */
  k: number;
}

/** Pale stone for sills, lintels and door surrounds. */
const FRAME = rgb('#e2dac6');

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit,
    on: lit > 0,
    wc: (c: RGB) => weatherCol(lot, c),
    col: (hex: string) => weatherCol(lot, rgb(hex)),
    seed: lot.tx * prime + lot.ty * 41,
    k: lot.hu >= 1.25 ? 1.4 : lot.hu >= 0.75 ? 1.2 : 1,
  };
}

function side(c: C, salt: number): 1 | -1 {
  return c.lot.r(salt) < 0.5 ? -1 : 1;
}

/** Small warm lamp; drawn only on powered lots. */
function lantern(c: C, u: number, y: number, v: number, w = 0.016): void {
  if (c.on) c.f.box(c.e, u, y, v, w, 0.018, 0.009, WARM, { e: 2.75 });
}

/** Gridded glass wall (glass batch) with near-only mullions and transoms. */
function glassWall(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, bays: number, rows: number, mull: RGB, eOn = 0.18, base: RGB = GLASS, tint: RGB = COOL_LIT, off = 0.004): void {
  const { f, g, s, on, seed } = c;
  const bw = (t1 - t0) / bays, rh = (y1 - y0) / rows;
  const gl = dayGlassTint(base, tint, on, 0.14);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < bays; i++) {
      const lit = on && (i * 7 + r * 3 + seed) % 5 !== 0;
      f.face(g, cu, cv, nu, nv, t0 + i * bw + 0.003, t0 + (i + 1) * bw - 0.003, y0 + r * rh + 0.003, y0 + (r + 1) * rh - 0.003, gl, lit ? eOn : 0, off);
    }
  }
  detail(f, () => {
    for (let i = 0; i <= bays; i++) f.face(s, cu, cv, nu, nv, t0 + i * bw - 0.0025, t0 + i * bw + 0.0025, y0, y1, mull, 0, off + 0.0025);
    for (let r = 0; r <= rows; r++) f.face(s, cu, cv, nu, nv, t0, t1, y0 + r * rh - 0.0025, y0 + r * rh + 0.0025, mull, 0, off + 0.005);
  });
}

/** Single glazed rectangle with a pale frame. */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, frame: RGB, eOn = 0.3, off = 0.006): void {
  const { f, s, g, on } = c;
  f.face(s, cu, cv, nu, nv, -hw - 0.006, hw + 0.006, y0 - 0.006, y1 + 0.006, frame, 0, off);
  f.face(g, cu, cv, nu, nv, -hw, hw, y0, y1, dayGlassTint(GLASS, WARM_LIT, on, 0.14), on ? eOn : 0, off + 0.003);
  winTrim(f, cu, cv, nu, nv, -hw, hw, y0, y1, off + 0.003, frame, { ext: 0.0085 });
}

/** Round-headed window with a surround and a central mullion. */
function archWindow(c: C, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, frame: RGB, eOn = 0.3, off = 0.006): void {
  const { f, s, g, on } = c;
  archFace(f, s, cu, cv, nu, nv, 0, hw + 0.009, y0 - 0.006, y1 + 0.009, frame, 0, off);
  archFace(f, g, cu, cv, nu, nv, 0, hw, y0, y1, dayGlassTint(GLASS, WARM_LIT, on, 0.14), on ? eOn : 0, off + 0.003);
  detail(f, () => {
    f.face(s, cu, cv, nu, nv, -0.0025, 0.0025, y0, y1 - 0.004, frame, 0, off + 0.0055);
    if (y1 - y0 > 0.07) f.face(s, cu, cv, nu, nv, -hw, hw, y1 - hw - 0.0025, y1 - hw + 0.0025, frame, 0, off + 0.008);
  });
  winTrim(f, cu, cv, nu, nv, -hw, hw, y0, y1, off + 0.003, frame, { lintel: false, bars: 0, ext: 0.009 });
}

/** Round-arched doorway with a warm fanlight. */
function archDoor(c: C, u: number, v: number, y0: number, hw: number, h: number, trim: RGB, leaf: RGB = DOOR): void {
  const { f, s, e, on } = c;
  archFace(f, s, u, v, 0, 1, 0, hw + 0.012, y0, y0 + h + 0.012, trim, 0, 0.0075);
  archFace(f, s, u, v, 0, 1, 0, hw, y0, y0 + h, c.wc(leaf), 0, 0.0105);
  doorTrim(f, u, v, 0, 1, hw, y0, y0 + h, 0.0105, { trim: trim, jambs: false, leaf: c.wc(leaf) });
  if (on) archFace(f, e, u, v, 0, 1, 0, hw * 0.6, y0 + h * 0.45, y0 + h * 0.92, WARM, 2.7, 0.013);
}

/** Flat-headed door with a lit pane. */
function door(c: C, u: number, v: number, y0: number, hw: number, h: number, col: RGB, off = 0.0095): void {
  const { f, s, e, on } = c;
  f.face(s, u, v, 0, 1, -hw, hw, y0, y0 + h, c.wc(col), 0, off);
  doorTrim(f, u, v, 0, 1, hw, y0, y0 + h, off, { trim: c.wc(FRAME), leaf: c.wc(col) });
  if (on) f.face(e, u, v, 0, 1, -hw * 0.65, hw * 0.65, y0 + h * 0.4, y0 + h * 0.9, WARM, 2.7, off + 0.003);
}

/** Windows round a prism or drum built with `cyl(..., seg)`. */
function ringWindows(c: C, u: number, v: number, r: number, seg: number, y0: number, y1: number, frac: number, step: number, frame: RGB, arched = false): void {
  const ap = r * Math.cos(Math.PI / seg);
  const hw = r * Math.sin(Math.PI / seg) * frac;
  for (let i = 0; i < seg; i += step) {
    const a = ((i + 0.5) / seg) * Math.PI * 2;
    const nu = Math.cos(a), nv = Math.sin(a);
    if (arched) archWindow(c, u + nu * ap, v + nv * ap, nu, nv, hw, y0, y1, frame, 0.3, 0.003);
    else pane(c, u + nu * ap, v + nv * ap, nu, nv, hw, y0, y1, frame, 0.3, 0.003);
  }
}

/** Flat roof finish on a box whose top is at y: parapet plus recessed membrane. */
function flatRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number, rim: RGB, h = 0.016, deck: RGB = ROOF_ZINC): void {
  const { f, s, wc } = c;
  parapet(f, u0, v0, u1, v1, y, h, 0.014, rim);
  f.flat(s, u0 + 0.017, v0 + 0.017, u1 - 0.017, v1 - 0.017, y + 0.0035, wc(deck));
  roofBits(f, u0 + 0.017, v0 + 0.017, u1 - 0.017, v1 - 0.017, y + 0.0035, wc(rgb('#b9bcbd')));
}

/** Small roof plant box with a cap, grounded at y. */
function roofPlant(c: C, u: number, v: number, y: number, su: number, sv: number, col: RGB): void {
  const { f, s, m } = c;
  f.box(s, u, y, v, su, 0.035, sv, col);
  f.box(s, u, y + 0.035, v, su + 0.012, 0.007, sv + 0.012, shade(col, 1.12));
  detail(f, () => f.box(m, u, y + 0.008, v + sv / 2 + 0.003, su * 0.6, 0.018, 0.005, c.wc(IRON)));
}

/** A small standing figure. */
function person(c: C, u: number, v: number, y: number, coat: RGB): void {
  const { f, s, wc } = c;
  if (c.boarded) return;
  detail(f, () => {
    f.box(s, u, y, v, 0.01, 0.015, 0.008, rgb('#3f4650'));
    f.box(s, u, y + 0.015, v, 0.017, 0.022, 0.012, wc(coat));
    f.box(s, u, y + 0.037, v, 0.01, 0.011, 0.01, SKIN);
  });
}

/** A horse facing along +u (dir 1) or -u (dir -1). */
function horse(c: C, u: number, v: number, y: number, dir: 1 | -1, col: RGB): void {
  const { f, s, wc } = c;
  if (c.boarded) return;
  detail(f, () => {
    const body = wc(col);
    for (const du of [-0.022, 0.022]) for (const dv of [-0.007, 0.007]) f.box(s, u + du, y, v + dv, 0.007, 0.022, 0.005, shade(body, 0.7));
    f.box(s, u, y + 0.022, v, 0.062, 0.024, 0.024, body);
    f.box(s, u + dir * 0.032, y + 0.036, v, 0.014, 0.03, 0.013, shade(body, 0.95));
    f.box(s, u + dir * 0.043, y + 0.062, v, 0.028, 0.014, 0.015, shade(body, 0.88));
    f.box(s, u - dir * 0.035, y + 0.02, v, 0.008, 0.024, 0.008, shade(body, 0.6));
  });
}

/** Lit street lamp pair plus benches and passers-by along the front edge. */
function streetFront(c: C, y: number, spread: number, coats: readonly string[]): void {
  const { f, hu, hv, on, boarded } = c;
  if (boarded) return;
  const sp = Math.min(spread, hu - 0.06);
  for (const k of [-1, 1]) lampPost(f, k * sp, hv - 0.055, y, 0.1, on);
  bench(f, -sp * 0.6, hv - 0.05, true, y);
  coats.forEach((hex, i) => {
    const u = sp * (-0.3 + (i * 0.75) / Math.max(1, coats.length - 1));
    person(c, u, hv - 0.045 - (i % 2) * 0.035, y, rgb(hex));
  });
}

/** Trees filling the rear yard and side strips of larger lots. */
function gardenTrees(c: C, vB: number, hw: number, y: number, salt: number, conifer = false): void {
  const { f, hu, hv, lot, boarded } = c;
  if (boarded) return;
  if (vB + hv > 0.24) {
    const n = Math.max(2, Math.round(hu * 3));
    for (let i = 0; i < n; i++) {
      const u = -hu + 0.15 + ((2 * hu - 0.3) * i) / (n - 1);
      f.tree(u, -hv + 0.14, 0.5 + 0.1 * (i % 2), (lot.r(salt) + i * 0.23) % 1, conifer, y);
    }
  }
  if (hu - hw > 0.17) {
    for (const k of [-1, 1]) {
      for (let v = vB + 0.12; v < hv - 0.3; v += 0.34) f.tree(k * (hu - 0.11), v, 0.45, (lot.r(salt) + v + 2) % 1, conifer, y);
    }
  }
}

interface Site {
  /** half width of the main building */
  hw: number;
  vF: number;
  vB: number;
  vM: number;
  y: number;
}

/** Paved lot with the main building area set behind a forecourt. */
function site(c: C, paving: RGB, curb: RGB): Site {
  const { f, hu, hv, wc } = c;
  const y = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(paving), curb: wc(curb), h: 0.008 });
  const hw = Math.min(hu - 0.08, 0.42 + (hu - 0.5) * 0.75);
  const vF = hv - (0.17 + (hv - 0.5) * 0.3);
  const vB = Math.max(-hv + 0.08, vF - (0.55 + (hv - 0.5) * 0.7));
  return { hw, vF, vB, vM: (vF + vB) / 2, y };
}

/** Thin raised surface (lawn, earth, court paving) laid on the lot deck. */
function patch(c: C, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, h = 0.004): number {
  c.f.rbox(c.s, u0, v0, u1, v1, y, h, c.wc(col));
  return y + h;
}

/* -------------------------------------------------------------------------------------------- */
/* Station kit                                                                                   */
/* -------------------------------------------------------------------------------------------- */

interface Station {
  hw: number;
  hV0: number;
  hV1: number;
  vM: number;
  /** base height of the headhouse */
  y: number;
  pv0: number;
  pv1: number;
  pm: number;
}

const PLAT_Y = 0.064;

function station(c: C, platCol: RGB, yardCol: RGB): Station {
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);
  emitLotRailSegment(f, -hu, 0, hu, 0, 0.008, { ballastCol: wc(P.gravel), tieCol: wc(P.timber), ballastHalfW: 0.112 });
  f.rbox(s, -hu + 0.03, 0.13, hu - 0.03, hv - 0.04, 0.008, 0.056, wc(platCol));
  f.rbox(s, -hu + 0.03, 0.124, hu - 0.03, 0.13, 0.055, 0.007, wc(shade(platCol, 1.08)));
  f.rbox(s, -hu + 0.04, 0.137, hu - 0.04, 0.15, PLAT_Y, 0.003, EDGE_YELLOW);
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, -0.125, 0.008, 0.004, wc(yardCol));
  const hV1 = -0.14;
  const hV0 = Math.max(-hv + 0.05, hV1 - (0.34 + (hv - 0.5) * 0.45));
  const pv1 = Math.min(hv - 0.04, 0.46 + (hv - 0.5) * 0.2);
  const hw = Math.min(hu - 0.09, 0.42 + (hu - 0.5) * 0.75);
  return { hw, hV0, hV1, vM: (hV0 + hV1) / 2, y: 0.012, pv0: 0.13, pv1, pm: (0.15 + pv1) / 2 };
}

/** Benches, lamps, signal, travellers, station square and rear yard; finishes the elevated-road stubs. */
function stationLife(c: C, st: Station, salt: number): void {
  const { f, s, m, e, hu, hv, on, boarded, wc, lot } = c;
  if (!boarded) {
    const d = side(c, salt);
    bench(f, d * 0.2, st.pm + 0.04, true, PLAT_Y);
    if (hu >= 0.75) bench(f, -d * 0.55, st.pm + 0.04, true, PLAT_Y);
    for (const k of [-1, 1]) lampPost(f, k * (hu - 0.09), st.pm + 0.03, PLAT_Y, 0.095, on);
    person(c, d * 0.27, st.pm + 0.02, PLAT_Y, rgb('#b8483c'));
    person(c, -d * 0.12, st.pm - 0.03, PLAT_Y, rgb('#39679a'));
    person(c, -d * 0.09, st.pm - 0.01, PLAT_Y, rgb('#c99b3d'));
    detail(f, () => {
      const su = hu - 0.065;
      f.cyl(m, su, PLAT_Y, 0.165, 0.0045, 0.11, wc(IRON), 6);
      f.box(m, su, PLAT_Y + 0.075, 0.165, 0.016, 0.036, 0.012, wc(IRON));
      if (on) f.box(e, su - 0.009, PLAT_Y + 0.095, 0.165, 0.004, 0.01, 0.008, rgb('#64e888'), { e: 2.75 });
      f.box(s, -d * 0.2, PLAT_Y, st.pm + 0.02, 0.02, 0.016, 0.012, wc(rgb('#b87844')));
      f.box(s, -d * 0.175, PLAT_Y, st.pm + 0.026, 0.012, 0.022, 0.012, wc(rgb('#3a5c88')));
    });
    // station square on deeper lots
    if (hv - st.pv1 > 0.25) {
      const n = Math.max(2, Math.round(hu * 2));
      for (let i = 0; i < n; i++) {
        const u = -hu + 0.2 + ((2 * hu - 0.4) * i) / (n - 1);
        f.tree(u, st.pv1 + 0.14, 0.45, (lot.r(salt + 1) + i * 0.29) % 1, false, PLAT_Y);
        if (i + 1 < n) {
          const um = u + (2 * hu - 0.4) / (n - 1) / 2;
          car(f, um, hv - 0.12, true, wc(i % 2 ? rgb('#e3b42f') : rgb('#3c6ea8')), PLAT_Y);
          person(c, um + 0.07, st.pv1 + 0.1, PLAT_Y, rgb('#4f8a5c'));
        }
      }
    }
    // rear yard on deeper lots
    if (st.hV0 + hv > 0.26) {
      const n = Math.max(2, Math.round(hu * 3));
      for (let i = 0; i < n; i++) f.tree(-hu + 0.16 + ((2 * hu - 0.32) * i) / (n - 1), -hv + 0.14, 0.5, (lot.r(salt + 2) + i * 0.31) % 1, false, 0.012);
    }
    if (hu - st.hw > 0.16) for (const k of [-1, 1]) f.tree(k * (hu - 0.11), st.hV1 - 0.12, 0.42, lot.r(salt + 3), false, 0.012);
  }
  if (hasAdjacentElevatedRoad(lot.tiles, lot.tx, lot.ty, lot.w, lot.h)) emitElevatedSkybridgeStubs(lot, { baseY: 0.008, towerAlign: 'pos' });
}

/** Posts under a platform canopy. */
function canopyPosts(c: C, st: Station, span: number, n: number, yTop: number, col: RGB, th = 0.016): void {
  for (let i = 0; i < n; i++) c.f.box(c.s, -span + (2 * span * i) / (n - 1), PLAT_Y, st.pm, th, yTop - PLAT_Y, th, col);
}

/* -------------------------------------------------------------------------------------------- */
/* TRAIN STATIONS                                                                                */
/* -------------------------------------------------------------------------------------------- */

// Reference: Australian outback sidings: corrugated-iron shed with a skillion verandah, a raised water tank and a windmill. Generic.
function buildOutbackHalt(lot: Lot): void {
  const c = mk(lot, 601);
  const { f, s, m } = c;
  const d = side(c, 5900);
  const st = station(c, rgb('#c59a6f'), rgb('#bd7148'));
  const iron = c.col('#b9c1c4'), rib = c.col('#98a3a8'), red = c.col('#a94a36'), wood = c.col('#7d5a3c');
  const w = st.hw * 0.62, cu = -d * (st.hw - w);
  const top = st.y + 0.14 * c.k;
  f.rbox(s, cu - w, st.hV0, cu + w, st.hV1, st.y, top - st.y, iron);
  detail(f, () => {
    for (let i = 1; i < 14; i++) f.face(s, cu - w + (2 * w * i) / 14, st.hV1, 0, 1, -0.0035, 0.0035, st.y + 0.004, top - 0.004, rib, 0, 0.004);
  });
  pitchedRoof(f, cu - w, st.hV0, cu + w, st.hV1, top, 0.09 * c.k, red, { kind: 'gable', overhang: 0.02, trim: wood, gableWall: iron });
  for (const u of [-0.55, 0.55]) pane(c, cu + u * w, st.hV1, 0, 1, 0.028, st.y + 0.05, st.y + 0.105, wood, NIGHT, 0.008);
  for (const u of [-0.82, -0.28, 0.28, 0.82]) pane(c, cu + u * w, st.hV1, 0, 1, 0.018, st.y + 0.05, st.y + 0.105, wood, NIGHT, 0.008);
  for (const k of [-1, 1]) for (const v of [-0.075, 0.075]) pane(c, cu + k * w, st.vM + v, k, 0, 0.028, st.y + 0.05, st.y + 0.105, wood, NIGHT, 0.006);
  lantern(c, cu, st.y + 0.108, st.hV1 + 0.01);
  door(c, cu, st.hV1, st.y + 0.002, 0.03, 0.095, rgb('#4f7a5c'));
  // water tank on a braced stand
  const tu = d * (st.hw - 0.09), tv = st.vM, deck = 0.3 * c.k;
  for (const du of [-0.055, 0.055]) for (const dv of [-0.055, 0.055]) f.box(s, tu + du, st.y, tv + dv, 0.016, deck - st.y, 0.016, wood);
  f.box(s, tu, deck, tv, 0.15, 0.014, 0.15, wood);
  detail(f, () => {
    f.box(s, tu, deck * 0.5, tv + 0.063, 0.11, 0.008, 0.006, wood);
    f.box(s, tu + d * 0.063, deck * 0.5 - 0.012, tv, 0.006, 0.008, 0.11, wood);
  });
  f.cyl(s, tu, deck + 0.014, tv, 0.078, 0.12, c.col('#8e6b4a'), 12);
  for (const hy of [0.03, 0.09]) f.cyl(m, tu, deck + 0.014 + hy, tv, 0.081, 0.008, c.wc(IRON), 12);
  f.cyl(s, tu, deck + 0.134, tv, 0.085, 0.045, iron, 12, 0);
  // windmill
  const mu = -d * (c.hu - 0.09), mv = st.hV0 + 0.04, mh = 0.44 * c.k;
  f.box(m, mu, st.y, mv, 0.012, mh, 0.012, c.wc(IRON));
  detail(f, () => {
    for (const hy of [0.12, 0.24, 0.36]) f.box(m, mu, st.y + hy, mv, 0.04, 0.006, 0.04, c.wc(IRON));
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const p = (r: number, da: number): [number, number, number] => [mu + Math.cos(a + da) * r, st.y + mh + Math.sin(a + da) * r, mv + 0.014 + i * 0.0006];
    f.quad(s, p(0.012, -0.3), p(0.068, -0.2), p(0.068, 0.2), p(0.012, 0.3), i % 2 ? iron : red);
  }
  // verandah roof over the platform
  const vy = 0.19;
  canopyPosts(c, st, st.hw - 0.05, 4, vy, wood, 0.012);
  f.quad(s, [-st.hw, vy, st.pv1 - 0.02], [st.hw, vy, st.pv1 - 0.02], [st.hw, vy + 0.04, st.pv0 + 0.03], [-st.hw, vy + 0.04, st.pv0 + 0.03], red);
  f.face(s, 0, st.pv1 - 0.02, 0, 1, -st.hw, st.hw, vy - 0.014, vy, wood);
  for (const u of [-0.72, -0.24, 0.24, 0.72]) lantern(c, u * st.hw, vy - 0.032, st.pv1 - 0.013);
  if (!c.boarded) {
    detail(f, () => {
      // wool bales and milk cans
      for (let i = 0; i < 3; i++) f.box(s, -d * (st.hw * 0.55) + i * 0.042 - 0.042, PLAT_Y, st.pm - 0.035, 0.034, 0.03 + (i % 2) * 0.008, 0.03, c.col('#d9ccab'));
      for (let i = 0; i < 2; i++) f.cyl(m, d * (st.hw * 0.6) + i * 0.028, PLAT_Y, st.pm - 0.03, 0.011, 0.028, c.col('#aab4ba'), 8, 0.007);
    });
  }
  stationLife(c, st, 5902);
}

// Reference: wooden stations of the Russian and Siberian lines: painted logs, carved white window frames and a tented tower roof. Generic.
function buildRussianTimber(lot: Lot): void {
  const c = mk(lot, 607);
  const { f, s, m } = c;
  const d = side(c, 5904);
  const st = station(c, rgb('#b9a98c'), rgb('#86996a'));
  const teal = c.col('#4f8f86'), white = c.col('#f3efe2'), shingle = c.col('#7a4f3c'), wood = c.col('#a9774b');
  const top = st.y + 0.15 * c.k;
  f.rbox(s, -st.hw, st.hV0, st.hw, st.hV1, st.y, top - st.y, teal);
  detail(f, () => {
    for (let i = 1; i < 6; i++) f.face(s, 0, st.hV1, 0, 1, -st.hw, st.hw, st.y + i * 0.024 * c.k, st.y + i * 0.024 * c.k + 0.003, shade(teal, 0.8), 0, 0.003);
  });
  pitchedRoof(f, -st.hw, st.hV0, st.hw, st.hV1, top, 0.13 * c.k, shingle, { kind: 'gable', overhang: 0.022, trim: white, gableWall: teal });
  const n = Math.max(3, Math.floor(st.hw / 0.13));
  for (let i = 0; i < n; i++) {
    for (const k of [-1, 1]) {
      const u = k * (0.14 + ((st.hw - 0.21) * i) / Math.max(1, n - 1));
      pane(c, u, st.hV1, 0, 1, 0.022, st.y + 0.05, st.y + 0.11, white, 0.34, 0.008);
      detail(f, () => {
        f.tri(s, [u - 0.036, st.y + 0.119, st.hV1 + 0.012], [u + 0.036, st.y + 0.119, st.hV1 + 0.012], [u, st.y + 0.142, st.hV1 + 0.012], white);
        f.face(s, u, st.hV1, 0, 1, -0.032, 0.032, st.y + 0.032, st.y + 0.042, white, 0, 0.012);
      });
    }
  }
  // central tented tower
  const tb = top + 0.14 * c.k;
  f.rbox(s, -0.082, st.vM - 0.082, 0.082, st.hV1 + 0.012, st.y, tb - st.y, teal);
  f.rbox(s, -0.096, st.vM - 0.096, 0.096, st.hV1 + 0.024, tb, 0.018, white);
  const cz = (st.vM - 0.082 + st.hV1 + 0.012) / 2, dz = st.hV1 + 0.012 - (st.vM - 0.082);
  f.hip(s, 0, tb + 0.018, cz, 0.18, dz + 0.02, 0.2 * c.k, shingle);
  f.dome(m, 0, tb + 0.014 + 0.2 * c.k, cz, 0.018, GOLD, 8, 3, 1.4);
  f.cyl(m, 0, tb + 0.03 + 0.2 * c.k, cz, 0.0035, 0.045, GOLD, 4, 0.001);
  clockFace(f, 0, st.hV1 + 0.012, 0, 1, tb - 0.05, 0.028, c.on);
  archDoor(c, 0, st.hV1 + 0.012, st.y + 0.002, 0.034, 0.095, white, rgb('#8a4a36'));
  // carved timber platform shelter
  const vy = 0.175;
  canopyPosts(c, st, st.hw * 0.8, 3, vy, white, 0.014);
  pitchedRoof(f, -st.hw * 0.86, st.pv0 + 0.05, st.hw * 0.86, st.pv1 - 0.02, vy, 0.055, shingle, { kind: 'gable', overhang: 0.012, trim: white, gableWall: wood });
  detail(f, () => {
    const teeth = Math.round(st.hw * 22);
    for (let i = 0; i <= teeth; i++) {
      const u = -st.hw * 0.86 + (1.72 * st.hw * i) / teeth;
      f.tri(s, [u - 0.012, vy - 0.001, st.pv1 - 0.006], [u, vy - 0.02, st.pv1 - 0.006], [u + 0.012, vy - 0.001, st.pv1 - 0.006], white);
    }
    // samovar stall
    f.box(s, d * st.hw * 0.62, PLAT_Y, st.pm - 0.035, 0.08, 0.03, 0.035, wood);
    f.cyl(m, d * st.hw * 0.62, PLAT_Y + 0.03, st.pm - 0.035, 0.012, 0.028, c.col('#d08a42'), 8, 0.008);
  });
  stationLife(c, st, 5906);
}

// Reference: Indo-Saracenic termini (Chennai Egmore, Lahore): red brick with white bands, onion-capped turrets, a great central dome. Simplified.
function buildIndoSaracenic(lot: Lot): void {
  const c = mk(lot, 613);
  const { f, s, m } = c;
  const st = station(c, rgb('#cdb99a'), rgb('#c9a878'));
  const brick = c.col('#b4503c'), white = c.col('#f2ead8'), dome = c.col('#efe6d2');
  const top = st.y + 0.2 * c.k;
  f.rbox(s, -st.hw, st.hV0, st.hw, st.hV1, st.y, top - st.y, brick);
  for (const hy of [0.07, 0.13]) f.rbox(s, -st.hw - 0.004, st.hV0 - 0.004, st.hw + 0.004, st.hV1 + 0.004, st.y + hy * c.k, 0.01, white);
  flatRoof(c, -st.hw, st.hV0, st.hw, st.hV1, top, white, 0.024, rgb('#a8735c'));
  detail(f, () => {
    const n = Math.round(st.hw * 20);
    for (let i = 0; i <= n; i++) f.box(s, -st.hw + 0.02 + ((2 * st.hw - 0.04) * i) / n, top + 0.024, st.hV1 - 0.007, 0.012, 0.016, 0.01, white);
  });
  const first = 0.12 * c.k + 0.052;
  for (let i = 0; first + i * 0.12 < st.hw - 0.08; i++) for (const k of [-1, 1]) {
    const u = k * (first + i * 0.12);
    archWindow(c, u, st.hV1, 0, 1, 0.032, st.y + 0.02, st.y + 0.13 * c.k, white, 0.3, 0.008);
  }
  // corner turrets with chhatri domes
  const th = st.y + 0.34 * c.k;
  for (const k of [-1, 1]) for (const v of [st.hV1 - 0.028, st.hV0 + 0.04]) {
    const u = k * (st.hw - 0.028);
    f.cyl(s, u, st.y, v, 0.042, th - st.y, brick, 8);
    f.cyl(s, u, th, v, 0.052, 0.012, white, 8);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      f.cyl(s, u + Math.cos(a) * 0.028, th + 0.012, v + Math.sin(a) * 0.028, 0.006, 0.05, white, 5);
    }
    f.cyl(s, u, th + 0.062, v, 0.044, 0.009, white, 8);
    f.dome(s, u, th + 0.071, v, 0.034, dome, 8, 3, 1.3);
    f.cyl(m, u, th + 0.11, v, 0.003, 0.03, GOLD, 4, 0.001);
  }
  // central pavilion and dome
  const pt = st.y + 0.3 * c.k, pw = 0.12 * c.k;
  const zb = Math.max(st.hV0 + 0.02, st.vM - pw), zf = st.hV1 + 0.023;
  f.rbox(s, -pw, zb, pw, zf, st.y, pt - st.y, brick);
  f.rbox(s, -pw - 0.012, zb - 0.012, pw + 0.012, zf + 0.012, pt, 0.016, white);
  const zc = (zb + zf) / 2, r = Math.min(pw * 0.85, (zf - zb) / 2);
  f.cyl(s, 0, pt + 0.016, zc, r, 0.05, white, 16);
  ringWindows(c, 0, zc, r, 16, pt + 0.026, pt + 0.056, 0.55, 2, white);
  f.cyl(s, 0, pt + 0.066, zc, r * 1.08, 0.012, brick, 16);
  f.dome(s, 0, pt + 0.078, zc, r, dome, 16, 6, 1.2);
  f.cyl(m, 0, pt + 0.074 + r * 1.2, zc, 0.005, 0.07, GOLD, 4, 0.001);
  archDoor(c, 0, zf, st.y + 0.002, 0.055, 0.15 * c.k, white);
  clockFace(f, 0, zf, 0, 1, pt - 0.05, 0.028, c.on);
  // arcaded flat canopy
  const vy = 0.18;
  canopyPosts(c, st, st.hw * 0.9, 5, vy, white, 0.014);
  f.rbox(s, -st.hw * 0.94, st.pv0 + 0.04, st.hw * 0.94, st.pv1 - 0.02, vy, 0.022, white);
  flatRoof(c, -st.hw * 0.94, st.pv0 + 0.04, st.hw * 0.94, st.pv1 - 0.02, vy + 0.022, brick, 0.012, rgb('#a8735c'));
  stationLife(c, st, 5908);
}

// Reference: Portuguese azulejo stations (Pinhao, Porto Sao Bento): white walls, blue-and-white tile pictures, terracotta hip roofs. Simplified.
function buildAzulejo(lot: Lot): void {
  const c = mk(lot, 617);
  const { f, s } = c;
  const d = side(c, 5910);
  const st = station(c, rgb('#d8cbb0'), rgb('#c8b48e'));
  const white = c.col('#f6f2e8'), blue = c.col('#2f62a8'), pale = c.col('#8fb2da'), tile = c.col('#bd6440'), stone = c.col('#d8b86a'), green = c.col('#3f6f58');
  const top = st.y + 0.17 * c.k;
  f.rbox(s, -st.hw, st.hV0, st.hw, st.hV1, st.y, top - st.y, white);
  pitchedRoof(f, -st.hw, st.hV0, st.hw, st.hV1, top, 0.09 * c.k, tile, { kind: 'hip', overhang: 0.026, trim: stone });
  for (const k of [-1, 1]) f.box(s, k * (st.hw - 0.008), st.y, st.hV1 + 0.002, 0.026, top - st.y - 0.01, 0.012, stone);
  // tile panels between the doors
  const n = Math.max(2, Math.floor((st.hw - 0.15) / 0.13) + 1);
  const pw = (st.hw - 0.15) / n;
  for (const k of [-1, 1]) for (let i = 0; i < n; i++) {
    const u = k * (0.12 + pw * (i + 0.5));
    f.face(s, u, st.hV1, 0, 1, -pw * 0.42, pw * 0.42, st.y + 0.012, st.y + 0.085 * c.k, blue, 0, 0.004);
    f.face(s, u, st.hV1, 0, 1, -pw * 0.34, pw * 0.34, st.y + 0.02, st.y + 0.085 * c.k - 0.008, white, 0, 0.007);
    detail(f, () => {
      for (let j = 0; j < 5; j++) {
        const t = -pw * 0.27 + (pw * 0.54 * j) / 4;
        f.face(s, u + t, st.hV1, 0, 1, -0.006, 0.006, st.y + 0.026, st.y + 0.04 + ((j * 7 + i) % 3) * 0.009, j % 2 ? blue : pale, 0, 0.01);
      }
    });
    pane(c, u, st.hV1, 0, 1, pw * 0.22, st.y + 0.1 * c.k, st.y + 0.14 * c.k, blue, 0.34, 0.006);
  }
  // central frontispiece with a curved gable and clock
  const cw = 0.11, ch = top + 0.07;
  f.rbox(s, -cw, st.hV1 - 0.09, cw, st.hV1 + 0.024, st.y, ch - st.y, white);
  f.rbox(s, -cw - 0.012, st.hV1 - 0.1, cw + 0.012, st.hV1 + 0.036, ch, 0.016, stone);
  f.rbox(s, -cw * 0.62, st.hV1 - 0.06, cw * 0.62, st.hV1 + 0.016, ch + 0.016, 0.05, white);
  f.dome(s, 0, ch + 0.066, st.hV1 - 0.022, 0.034, tile, 10, 3, 0.9);
  for (const k of [-1, 1]) f.cyl(s, k * (cw - 0.012), ch + 0.016, st.hV1 - 0.02, 0.012, 0.055, stone, 6, 0.002);
  clockFace(f, 0, st.hV1 + 0.024, 0, 1, ch - 0.04, 0.028, c.on);
  f.face(s, 0, st.hV1 + 0.024, 0, 1, -cw + 0.016, cw - 0.016, ch - 0.1, ch - 0.078, blue, 0, 0.004);
  archDoor(c, 0, st.hV1 + 0.024, st.y + 0.002, 0.042, 0.09, stone, rgb('#3f6f58'));
  // wrought-iron canopy with a scalloped valance
  const vy = 0.175;
  canopyPosts(c, st, st.hw * 0.85, 4, vy, green, 0.011);
  f.rbox(s, -st.hw * 0.92, st.pv0 + 0.04, st.hw * 0.92, st.pv1 - 0.02, vy, 0.012, green);
  pitchedRoof(f, -st.hw * 0.9, st.pv0 + 0.05, st.hw * 0.9, st.pv1 - 0.03, vy + 0.012, 0.03, c.col('#6f9a84'), { kind: 'hip', overhang: 0.004, trim: green });
  detail(f, () => {
    const teeth = Math.round(st.hw * 24);
    for (let i = 0; i < teeth; i++) {
      const u = -st.hw * 0.9 + (1.8 * st.hw * (i + 0.5)) / teeth;
      f.tri(s, [u - 0.014, vy, st.pv1 - 0.012], [u, vy - 0.018, st.pv1 - 0.012], [u + 0.014, vy, st.pv1 - 0.012], white);
    }
    for (let i = 0; i < 4; i++) {
      const u = d * (st.hw * 0.75 - i * 0.04);
      f.cyl(s, u, PLAT_Y, st.pv0 + 0.075, 0.012, 0.018, tile, 8, 0.015);
      f.dome(s, u, PLAT_Y + 0.018, st.pv0 + 0.075, 0.013, i % 2 ? c.col('#c9405a') : c.col('#5a9a4a'), 6, 2, 1.1);
    }
  });
  stationLife(c, st, 5912);
}

// Reference: King's Cross, London (1852): a yellow-brick front of two great arched train sheds with a clock tower between them. Simplified.
function buildTwinArch(lot: Lot): void {
  const c = mk(lot, 619);
  const { f, s, g, m, on } = c;
  const st = station(c, rgb('#b9b2a4'), rgb('#a89a80'));
  const brick = c.col('#d4ab63'), dark = c.col('#8a6a42'), stone = c.col('#eadfc0'), slate = c.col('#5f6f86');
  const spring = st.y + 0.16 * c.k;
  const hw = st.hw, gap = 0.064;
  const aw = (hw - gap) / 2;
  const rise = Math.min(aw * 0.72, 0.2 * c.k);
  for (const k of [-1, 1]) {
    const u = k * (gap + aw);
    f.rbox(s, u - aw, st.hV0, u + aw, st.hV1, st.y, spring - st.y, brick);
    f.barrelV(s, u - aw + 0.006, u + aw - 0.006, st.hV0 + 0.006, st.hV1 - 0.006, spring, rise, slate, 12, 0, brick);
    // great fanlight filling the arch
    const gl = dayGlassTint(GLASS, WARM_LIT, on, 0.14);
    const r = aw - 0.04, rr = rise - 0.03;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI, a1 = ((i + 1) / 8) * Math.PI;
      const v = st.hV1 + 0.002;
      f.tri(g, [u, spring, v], [u + Math.cos(a0) * r, spring + Math.sin(a0) * rr, v], [u + Math.cos(a1) * r, spring + Math.sin(a1) * rr, v], gl, on ? 0.3 : 0);
    }
    detail(f, () => {
      for (let i = 1; i < 6; i++) {
        const a = (i / 6) * Math.PI;
        const v = st.hV1 + 0.005 + i * 0.0001;
        const ex = u + Math.cos(a) * r, ey = spring + Math.sin(a) * rr;
        f.quad(s, [u - 0.004, spring, v], [ex - 0.003, ey, v], [ex + 0.003, ey, v], [u + 0.004, spring, v], dark);
      }
    });
    for (let i = 0; i < 3; i++) archDoor(c, u + (i - 1) * aw * 0.6, st.hV1, st.y + 0.002, aw * 0.18, 0.085, stone);
    f.rbox(s, u - aw + 0.006, st.hV1 - 0.008, u + aw - 0.006, st.hV1 + 0.016, spring - 0.022, 0.018, stone);
  }
  // clock tower between the sheds
  const th = spring + rise + 0.09;
  f.rbox(s, -gap, st.hV1 - 0.12, gap, st.hV1 + 0.022, st.y, th - st.y, brick);
  f.rbox(s, -gap - 0.01, st.hV1 - 0.13, gap + 0.01, st.hV1 + 0.032, th, 0.016, stone);
  f.rbox(s, -0.045, st.hV1 - 0.095, 0.045, st.hV1, th + 0.016, 0.07, stone);
  f.hip(s, 0, th + 0.086, st.hV1 - 0.048, 0.11, 0.115, 0.07, slate);
  f.cyl(m, 0, th + 0.15, st.hV1 - 0.048, 0.003, 0.045, GOLD, 4, 0.001);
  clockFace(f, 0, st.hV1, 0, 1, th + 0.052, 0.03, c.on);
  pane(c, 0, st.hV1 + 0.022, 0, 1, 0.02, spring, spring + 0.08, stone);
  // end piers
  for (const k of [-1, 1]) f.box(s, k * (hw - 0.012), st.y, st.hV1 + 0.004, 0.034, spring - st.y + 0.035, 0.026, dark);
  // short glazed platform canopy
  const vy = 0.165;
  canopyPosts(c, st, hw * 0.75, 4, vy, dark, 0.012);
  f.rbox(s, -hw * 0.82, st.pv0 + 0.06, hw * 0.82, st.pv1 - 0.03, vy, 0.01, stone);
  f.rbox(g, -hw * 0.82 + 0.012, st.pv0 + 0.072, hw * 0.82 - 0.012, st.pv1 - 0.042, vy + 0.01, 0.014, dayGlassTint(TEAL, COOL_LIT, on, 0.14), { e: on ? 0.16 : 0 });
  stationLife(c, st, 5914);
}

// Reference: British country junctions: a glazed timber signal box on a brick base, semaphore arms and a lattice footbridge. Generic.
function buildSignalJunction(lot: Lot): void {
  const c = mk(lot, 631);
  const { f, s, m, e, on } = c;
  const d = side(c, 5916);
  const st = station(c, rgb('#c4b59a'), rgb('#8d9a6c'));
  const brick = c.col('#a3503e'), cream = c.col('#efe4c4'), green = c.col('#3f6a52'), slate = c.col('#5a6678'), red = c.col('#c2362a');
  // low halt building
  const u0 = d > 0 ? -st.hw : -st.hw + 0.3, u1 = d > 0 ? st.hw - 0.3 : st.hw;
  const top = kitBlock(c, f, u0, st.hV0, u1, st.hV1, st.y, 1, { wall: brick, trim: cream, roof: slate, bayW: 0.1, floorH: 0.13 * c.k, lit: c.lit, boarded: c.boarded, parapet: false, clutter: false, entrance: false, cornice: false }, c.seed);
  pitchedRoof(f, u0, st.hV0, u1, st.hV1, top, 0.085, slate, { kind: 'gable', overhang: 0.018, trim: cream, gableWall: brick, chimney: { u: (u0 + u1) / 2 - 0.08, col: rgb('#8e4434'), h: 0.13 } });
  door(c, (u0 + u1) / 2, st.hV1, st.y + 0.002, 0.03, 0.09, rgb('#3f6a52'), 0.012);
  // signal box
  const bu = d * (st.hw - 0.11), bz0 = st.hV1 - 0.19, bz1 = st.hV1 - 0.002;
  const base = st.y + 0.17 * c.k;
  f.rbox(s, bu - 0.11, bz0, bu + 0.11, bz1, st.y, base - st.y, brick);
  f.rbox(s, bu - 0.12, bz0 - 0.01, bu + 0.12, bz1 + 0.01, base, 0.02, green);
  const ct = base + 0.02 + 0.11;
  f.rbox(s, bu - 0.108, bz0 + 0.002, bu + 0.108, bz1 - 0.002, base + 0.02, ct - base - 0.02, cream);
  glassWall(c, bu, bz1 - 0.002, 0, 1, -0.098, 0.098, base + 0.04, ct - 0.014, 5, 1, green, 0.3, GLASS, WARM_LIT);
  for (const k of [-1, 1]) glassWall(c, bu + k * 0.108, (bz0 + bz1) / 2, k, 0, -0.08, 0.08, base + 0.04, ct - 0.014, 4, 1, green, 0.3, GLASS, WARM_LIT);
  pitchedRoof(f, bu - 0.108, bz0 + 0.002, bu + 0.108, bz1 - 0.002, ct, 0.085, slate, { kind: 'hip', overhang: 0.028, trim: green });
  for (const k of [-1, 1]) f.cyl(m, bu + k * 0.04, ct + 0.08, (bz0 + bz1) / 2, 0.004, 0.04, red, 4, 0.001);
  archDoor(c, bu, bz1, st.y + 0.002, 0.026, 0.075, cream);
  clockFace(f, bu, bz1 + 0.01, 0, 1, base - 0.03, 0.018, on);
  // footbridge over the line
  const fu = -d * (st.hw - 0.1), deck = 0.24, pv = st.pm - 0.01;
  for (const v of [-0.155, pv]) {
    for (const k of [-1, 1]) f.box(m, fu + k * 0.035, v < 0 ? st.y : PLAT_Y, v, 0.012, deck - (v < 0 ? st.y : PLAT_Y), 0.012, green);
  }
  f.rbox(s, fu - 0.046, -0.172, fu + 0.046, pv + 0.018, deck, 0.016, green);
  for (const k of [-1, 1]) {
    f.rbox(s, fu + k * 0.046 - 0.004, -0.165, fu + k * 0.046 + 0.004, pv + 0.012, deck + 0.05, 0.008, cream);
    detail(f, () => {
      for (let i = 0; i <= 8; i++) f.box(m, fu + k * 0.046, deck + 0.016, -0.162 + ((pv + 0.17) * i) / 8, 0.005, 0.034, 0.005, cream);
    });
  }
  // stair flight down to the platform
  for (let i = 0; i < 6; i++) f.rbox(s, fu + d * (0.05 + i * 0.028), pv - 0.028, fu + d * (0.078 + i * 0.028), pv + 0.018, PLAT_Y, deck - PLAT_Y - i * 0.029, green);
  // semaphore signals
  for (const [su, sv] of [[c.hu - 0.06, -0.135], [-c.hu + 0.06, 0.19]] as Array<[number, number]>) {
    const y0 = sv > 0 ? PLAT_Y : st.y;
    f.box(m, su, y0, sv, 0.01, 0.34, 0.01, cream);
    const k = su > 0 ? -1 : 1;
    f.quad(s, [su + k * 0.006, y0 + 0.29, sv + 0.007], [su + k * 0.07, y0 + 0.31, sv + 0.007], [su + k * 0.07, y0 + 0.335, sv + 0.007], [su + k * 0.006, y0 + 0.315, sv + 0.007], red);
    f.quad(s, [su + k * 0.07, y0 + 0.31, sv - 0.006], [su + k * 0.006, y0 + 0.29, sv - 0.006], [su + k * 0.006, y0 + 0.315, sv - 0.006], [su + k * 0.07, y0 + 0.335, sv - 0.006], red);
    if (on) f.box(e, su, y0 + 0.34, sv, 0.014, 0.016, 0.014, rgb('#ff6a55'), { e: 2.75 });
  }
  stationLife(c, st, 5918);
}

/** Upturned-eave Chinese hip roof: tile slab, hip roof, ridge and lifted corner tips. */
function chineseRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, trim: RGB): number {
  const { f, s } = c;
  const o = 0.028;
  f.rbox(s, u0 - o, v0 - o, u1 + o, v1 + o, y, 0.012, trim, { top: shade(col, 0.82) });
  f.hip(s, (u0 + u1) / 2, y + 0.014, (v0 + v1) / 2, u1 - u0 + 2 * o - 0.012, v1 - v0 + 2 * o - 0.012, h, col);
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  for (const ku of [-1, 1]) for (const kv of [-1, 1]) {
    const cu = um + ku * ((u1 - u0) / 2 + o), cv = vm + kv * ((v1 - v0) / 2 + o);
    const tip: [number, number, number] = [cu, y + 0.052, cv];
    const a: [number, number, number] = [cu - ku * 0.05, y + 0.013, cv];
    const b: [number, number, number] = [cu, y + 0.013, cv - kv * 0.05];
    f.tri(s, a, tip, b, trim);
    f.tri(s, b, tip, a, trim);
  }
  const ridge = Math.max(0.02, (u1 - u0 - (v1 - v0)) / 2);
  f.rbox(s, um - ridge, vm - 0.008, um + ridge, vm + 0.008, y + 0.005 + h, 0.018, trim);
  return y + 0.014 + h;
}

// Reference: Beijing railway station (1959): a long cream hall with a raised central pavilion and twin clock towers under glazed tile roofs. Simplified.
function buildChinesePalace(lot: Lot): void {
  const c = mk(lot, 641);
  const { f, s, m } = c;
  const st = station(c, rgb('#c8c2b4'), rgb('#b8b0a0'));
  const cream = c.col('#efdfb8'), red = c.col('#b03a2e'), glaze = c.col('#c9932f'), trim = c.col('#3f7a5c');
  const top = st.y + 0.17 * c.k;
  f.rbox(s, -st.hw, st.hV0, st.hw, st.hV1, st.y, top - st.y, cream);
  chineseRoof(c, -st.hw + 0.02, st.hV0 + 0.02, st.hw - 0.02, st.hV1 - 0.02, top, 0.07, glaze, trim);
  // central pavilion with a double-eaved roof
  const pw = 0.13, ct = st.y + 0.27 * c.k;
  f.rbox(s, -pw, st.vM - 0.09, pw, st.hV1 + 0.018, st.y, ct - st.y, cream);
  const r1 = chineseRoof(c, -pw, st.vM - 0.09, pw, st.hV1 + 0.018, ct, 0.045, glaze, trim);
  f.rbox(s, -pw * 0.62, st.vM - 0.06, pw * 0.62, st.hV1 - 0.012, r1 - 0.035, 0.085, red);
  chineseRoof(c, -pw * 0.62, st.vM - 0.06, pw * 0.62, st.hV1 - 0.012, r1 + 0.05, 0.06, glaze, trim);
  glassWall(c, 0, st.hV1 + 0.018, 0, 1, -pw + 0.02, pw - 0.02, st.y + 0.11, ct - 0.02, 4, 1, red, 0.3, GLASS, WARM_LIT);
  for (const u of [-0.09, -0.03, 0.03, 0.09]) f.cyl(s, u, st.y, st.hV1 + 0.036, 0.009, 0.095, red, 8);
  f.rbox(s, -0.11, st.hV1 + 0.018, 0.11, st.hV1 + 0.05, st.y + 0.095, 0.014, trim);
  door(c, 0, st.hV1 + 0.018, st.y + 0.002, 0.024, 0.075, rgb('#7a2c24'), 0.006);
  // twin clock towers
  const tt = st.y + 0.34 * c.k;
  for (const k of [-1, 1]) {
    const u = k * (st.hw - 0.075);
    f.rbox(s, u - 0.064, st.hV1 - 0.14, u + 0.064, st.hV1 + 0.01, st.y, tt - st.y, cream);
    chineseRoof(c, u - 0.052, st.hV1 - 0.128, u + 0.052, st.hV1 - 0.002, tt, 0.075, glaze, trim);
    f.cyl(m, u, tt + 0.085, st.hV1 - 0.065, 0.004, 0.05, GOLD, 4, 0.001);
    clockFace(f, u, st.hV1 + 0.01, 0, 1, tt - 0.05, 0.028, c.on);
    pane(c, u, st.hV1 + 0.01, 0, 1, 0.026, st.y + 0.05, st.y + 0.14, red, 0.3, 0.004);
  }
  const n = Math.max(1, Math.floor((st.hw - 0.3) / 0.09) + 1);
  for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
    const u = k * (0.19 + i * 0.09);
    if (u * k < st.hw - 0.17) pane(c, u, st.hV1, 0, 1, 0.022, st.y + 0.04, st.y + 0.12 * c.k, red, 0.3, 0.006);
  }
  // red-columned platform canopy with a glazed tile roof
  const vy = 0.165;
  canopyPosts(c, st, st.hw * 0.86, 5, vy, red, 0.016);
  chineseRoof(c, -st.hw * 0.9, st.pv0 + 0.07, st.hw * 0.9, st.pv1 - 0.04, vy, 0.04, glaze, trim);
  if (!c.boarded && c.on) detail(f, () => {
    for (let i = 0; i < 4; i++) f.dome(c.e, -st.hw * 0.66 + i * st.hw * 0.44, vy - 0.045, st.pm + 0.03, 0.017, rgb('#ff8a52'), 8, 3, 1.3, 2.7);
  });
  stationLife(c, st, 5920);
}

// Reference: Helsinki Central (Eliel Saarinen, 1919): pink granite, a great arched entrance, a tall clock tower and stone lantern bearers. Simplified.
function buildGraniteNordic(lot: Lot): void {
  const c = mk(lot, 643);
  const { f, s, m, e, on } = c;
  const d = side(c, 5922);
  const st = station(c, rgb('#b3aaa4'), rgb('#9d948c'));
  const granite = c.col('#bfa095'), dk = c.col('#8f766e'), copper = c.col('#5fa38a'), stone = c.col('#ded0c0');
  const top = st.y + 0.18 * c.k;
  f.rbox(s, -st.hw, st.hV0, st.hw, st.hV1, st.y, top - st.y, granite);
  f.rbox(s, -st.hw - 0.006, st.hV0 - 0.006, st.hw + 0.006, st.hV1 + 0.006, st.y, 0.028, dk);
  pitchedRoof(f, -st.hw, st.hV0, st.hw, st.hV1, top, 0.05, copper, { kind: 'hip', overhang: 0.016, trim: stone });
  // great arch under a copper barrel roof
  const aw = 0.15, spring = st.y + 0.2 * c.k;
  f.rbox(s, -aw, st.hV0 + 0.02, aw, st.hV1 + 0.026, st.y, spring - st.y, granite);
  f.barrelV(s, -aw - 0.014, aw + 0.014, st.hV0 + 0.02, st.hV1 + 0.026, spring, aw * 0.9, copper, 12, 0, granite);
  archWindow(c, 0, st.hV1 + 0.026, 0, 1, aw - 0.035, st.y + 0.11, spring + aw * 0.68, stone, 0.3, 0.004);
  for (const u of [-0.06, 0, 0.06]) door(c, u, st.hV1 + 0.026, st.y + 0.002, 0.022, 0.082, rgb('#5a3f34'), 0.012);
  // lantern bearers
  for (const u of [-aw + 0.014, -aw + 0.064, aw - 0.064, aw - 0.014]) {
    const v = st.hV1 + 0.03;
    f.box(s, u, st.y, v, 0.03, 0.1, 0.024, stone);
    f.box(s, u, st.y + 0.1, v, 0.038, 0.028, 0.026, stone);
    f.box(s, u, st.y + 0.128, v, 0.018, 0.022, 0.016, stone);
    if (on) f.dome(e, u, st.y + 0.088, v + 0.022, 0.015, LAMP, 8, 3, 1.4, 2.75);
    else f.dome(s, u, st.y + 0.088, v + 0.022, 0.015, c.col('#b8b8ae'), 8, 3, 1.4);
  }
  // clock tower
  const tu = d * (st.hw - 0.085), th = st.y + 0.5 * c.k;
  f.rbox(s, tu - 0.07, st.hV1 - 0.15, tu + 0.07, st.hV1 + 0.012, st.y, th - st.y, granite);
  f.rbox(s, tu - 0.085, st.hV1 - 0.165, tu + 0.085, st.hV1 + 0.027, th, 0.022, stone);
  const zc = st.hV1 - 0.069;
  f.cyl(s, tu, th + 0.022, zc, 0.068, 0.085, granite, 8);
  ringWindows(c, tu, zc, 0.068, 8, th + 0.04, th + 0.085, 0.5, 1, stone);
  f.cyl(s, tu, th + 0.107, zc, 0.078, 0.012, stone, 8);
  f.dome(s, tu, th + 0.119, zc, 0.072, copper, 8, 4, 1.05);
  f.cyl(m, tu, th + 0.19, zc, 0.006, 0.055, copper, 6, 0.001);
  clockFace(f, tu, st.hV1 + 0.012, 0, 1, th - 0.065, 0.042, on);
  clockFace(f, tu + d * 0.07, zc, d, 0, th - 0.065, 0.042, on);
  // rows of tall narrow windows
  const n = Math.floor((st.hw - aw - 0.05) / 0.065);
  for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
    const u = k * (aw + 0.05 + i * 0.065);
    if (Math.abs(u - tu) > 0.095 && Math.abs(u) < st.hw - 0.03) pane(c, u, st.hV1, 0, 1, 0.017, st.y + 0.05, top - 0.028, stone, 0.3, 0.008);
  }
  // low arched platform canopy in copper
  const vy = 0.15;
  canopyPosts(c, st, st.hw * 0.8, 4, vy, dk, 0.02);
  f.barrelU(s, -st.hw * 0.86, st.hw * 0.86, st.pv0 + 0.06, st.pv1 - 0.03, vy, 0.045, copper, 8, 0, dk);
  stationLife(c, st, 5924);
}

// Reference: tensile-fabric transit canopies (Denver Union Station's platform hall): white membrane peaks hung from steel masts. Generic.
function buildTensile(lot: Lot): void {
  const c = mk(lot, 647);
  const { f, s, m, e, on } = c;
  const st = station(c, rgb('#c9ccd0'), rgb('#aeb4ba'));
  const white = c.col('#f7f6f2'), fold = c.col('#dfe3e8'), steel = c.col('#8d98a3'), terra = c.col('#c4764e');
  const top = st.y + 0.13 * c.k;
  f.rbox(s, -st.hw, st.hV0, st.hw, st.hV1, st.y, top - st.y, terra);
  glassWall(c, 0, st.hV1, 0, 1, -st.hw + 0.02, st.hw - 0.02, st.y + 0.014, top - 0.018, Math.round(st.hw * 14), 2, steel, NIGHT);
  const sh = (st.hV1 - st.hV0) / 2 - 0.02;
  for (const k of [-1, 1]) glassWall(c, k * st.hw, st.vM, k, 0, -sh, sh, st.y + 0.014, top - 0.018, 4, 2, steel, NIGHT);
  door(c, 0, st.hV1, st.y + 0.002, 0.028, 0.072, rgb('#3f5468'), 0.012);
  for (const k of [-1, 1]) lantern(c, k * 0.046, st.y + 0.074, st.hV1 + 0.015);
  flatRoof(c, -st.hw, st.hV0, st.hw, st.hV1, top, fold);
  const tent = (u: number, v: number, hw: number, hd: number, eave: number, peak: number): void => {
    const a: [number, number, number] = [u - hw, eave, v - hd], b: [number, number, number] = [u + hw, eave, v - hd];
    const d: [number, number, number] = [u - hw, eave, v + hd], g: [number, number, number] = [u + hw, eave, v + hd];
    const p: [number, number, number] = [u, peak, v];
    const q: [number, number, number][] = [[u, eave + (peak - eave) * 0.14, v + hd], [u + hw, eave + (peak - eave) * 0.14, v], [u, eave + (peak - eave) * 0.14, v - hd], [u - hw, eave + (peak - eave) * 0.14, v]];
    const ring: [number, number, number][] = [d, q[0], g, q[1], b, q[2], a, q[3]];
    for (let i = 0; i < 8; i++) {
      const x = ring[i], y = ring[(i + 1) % 8];
      f.tri(s, x, y, p, i % 2 ? fold : white);
      f.tri(s, y, x, p, fold);
    }
    f.cyl(m, u, peak - 0.012, v, 0.007, 0.06, steel, 6, 0.002);
    if (on) detail(f, () => f.box(e, u, peak - 0.075, v, 0.022, 0.012, 0.022, WARM, { e: 2.75 }));
  };
  const n = Math.max(2, Math.round(st.hw * 3.4));
  const w = st.hw / n;
  const depth = (st.pv1 - 0.155) / 2;
  const zc = st.pv0 + 0.025 + depth;
  for (let i = 0; i < n; i++) {
    const u = -st.hw + w * (2 * i + 1);
    tent(u, zc, w - 0.008, depth - 0.008, 0.19, 0.37 * c.k);
    f.box(m, u, PLAT_Y, zc, 0.012, 0.37 * c.k - PLAT_Y - 0.012, 0.012, steel);
    tent(u, st.vM, w - 0.008, (st.hV1 - st.hV0) / 2 - 0.02, top + 0.07, top + (i % 2 ? 0.17 : 0.23) * c.k);
    f.box(m, u, top, st.vM, 0.012, (i % 2 ? 0.17 : 0.23) * c.k - 0.012, 0.012, steel);
  }
  detail(f, () => {
    for (let i = 0; i <= n; i++) {
      const u = -st.hw + 2 * w * i;
      const cu = Math.max(-st.hw + 0.006, Math.min(st.hw - 0.006, u));
      f.box(m, cu, PLAT_Y, st.pv1 - 0.025, 0.008, 0.126, 0.008, steel);
      lantern(c, cu, 0.168, st.pv1 - 0.015);
    }
  });
  clockFace(f, 0, st.hV1 + 0.012, 0, 1, top - 0.01, 0.022, on);
  stationLife(c, st, 5926);
}

// Reference: the World Trade Center Oculus (Santiago Calatrava, 2016): white steel ribs spreading like wings over a glazed hall. Simplified.
function buildOculus(lot: Lot): void {
  const c = mk(lot, 653);
  const { f, s, g, m, e, on } = c;
  const st = station(c, rgb('#d8d9d6'), rgb('#cfd2d2'));
  const white = c.col('#f8f8f5'), shadow = c.col('#cdd3da');
  const halfD = (st.hV1 - st.hV0) / 2;
  const zc = st.vM;
  const base = st.y + 0.035;
  f.rbox(s, -st.hw * 0.86, zc - halfD * 0.62, st.hw * 0.86, zc + halfD * 0.62, st.y, base - st.y, shadow);
  const n = Math.max(9, Math.round(st.hw * 22));
  const gl = dayGlassTint(GLASS, COOL_LIT, on, 0.14);
  const ridge = (t: number): number => base + (0.16 + 0.1 * Math.sin(t * Math.PI)) * c.k;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const u0 = -st.hw * 0.86 + 1.72 * st.hw * t0, u1 = -st.hw * 0.86 + 1.72 * st.hw * t1;
    for (const k of [-1, 1]) {
      const zf = zc + k * halfD * 0.62;
      const a: [number, number, number] = [u0, base, zf], b: [number, number, number] = [u1, base, zf];
      const hi1: [number, number, number] = [u1, ridge(t1), zc + k * 0.012], hi0: [number, number, number] = [u0, ridge(t0), zc + k * 0.012];
      if (k > 0) f.quad(g, a, b, hi1, hi0, gl, on ? 0.18 : 0);
      else f.quad(g, b, a, hi0, hi1, gl, on ? 0.18 : 0);
    }
  }
  // ribs rising past the spine and splaying outward
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = -st.hw * 0.86 + 1.72 * st.hw * t;
    const lean = (t - 0.5) * 0.09;
    const reach = ridge(t) + (0.04 + 0.13 * Math.sin(t * Math.PI)) * c.k;
    for (const k of [-1, 1]) {
      const zf = zc + k * halfD * 0.62;
      const foot = zf + k * (0.012 + ((halfD * 0.62 - 0.012) * (base - st.y)) / (ridge(t) - base));
      const p0: [number, number, number] = [u - 0.006, st.y, foot], p1: [number, number, number] = [u + 0.006, st.y, foot];
      const q0: [number, number, number] = [u - 0.005, ridge(t), zc + k * 0.024], q1: [number, number, number] = [u + 0.005, ridge(t), zc + k * 0.024];
      const tip: [number, number, number] = [u + lean, reach, zc - k * halfD * 0.55];
      f.quad(s, p0, p1, q1, q0, white);
      f.quad(s, p1, p0, q0, q1, shadow);
      f.tri(s, q0, q1, tip, white);
      f.tri(s, q1, q0, tip, shadow);
    }
  }
  f.rbox(m, -st.hw * 0.87, zc - 0.012, -st.hw * 0.87 + 0.03, zc + 0.012, base, 0.15 * c.k, white);
  f.rbox(m, st.hw * 0.87 - 0.03, zc - 0.012, st.hw * 0.87, zc + 0.012, base, 0.15 * c.k, white);
  door(c, 0, zc + halfD * 0.62, st.y + 0.001, 0.06, 0.032, rgb('#3f5f78'), 0.03);
  if (on) f.rbox(e, -st.hw * 0.8, st.hV1 - 0.012, st.hw * 0.8, st.hV1 - 0.004, st.y, 0.004, rgb('#cfe8ff'), { e: 2.75 });
  // paired wing canopies over the platform
  const vy = 0.165;
  canopyPosts(c, st, st.hw * 0.72, 3, vy, shadow, 0.014);
  const z0 = st.pv0 + 0.035, z1 = st.pv1 - 0.015, zm = st.pm;
  f.quad(s, [-st.hw * 0.9, vy + 0.05, z0], [-st.hw * 0.9, vy, zm], [st.hw * 0.9, vy, zm], [st.hw * 0.9, vy + 0.05, z0], white);
  f.quad(s, [-st.hw * 0.9, vy, zm], [-st.hw * 0.9, vy + 0.05, z1], [st.hw * 0.9, vy + 0.05, z1], [st.hw * 0.9, vy, zm], shadow);
  stationLife(c, st, 5928);
  // ticket totems, benches under the wings and planted beds at the ends
  detail(f, () => {
    for (const k of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const tu = k * (st.hw * 0.3 + i * 0.07);
        f.box(s, tu, st.y, z1 + 0.004, 0.022, 0.055, 0.016, c.col('#3f5f78'), { top: white, noBottom: true });
        f.face(s, tu, z1 + 0.012, 0, 1, -0.0075, 0.0075, st.y + 0.03, st.y + 0.046, c.col('#9ee8ff'), 0, 0.0025);
      }
      bed(f, k < 0 ? -st.hw * 0.86 : st.hw * 0.42, zc + halfD * 0.62 + 0.03, k < 0 ? -st.hw * 0.42 : st.hw * 0.86, zc + halfD * 0.62 + 0.062, st.y, white, c.col('#5f9a4a'));
    }
  });
}

/* -------------------------------------------------------------------------------------------- */
/* LIBRARIES                                                                                     */
/* -------------------------------------------------------------------------------------------- */

/** A closed book lying or standing, used for library signage. */
function openBook(c: C, u: number, v: number, y: number, cover: RGB): void {
  const { f, s, wc } = c;
  f.box(s, u, y, v, 0.026, 0.02, 0.026, wc(rgb('#d9cfba')));
  f.quad(s, [u - 0.05, y + 0.05, v + 0.008], [u - 0.002, y + 0.022, v + 0.008], [u - 0.002, y + 0.055, v - 0.012], [u - 0.05, y + 0.08, v - 0.012], wc(cover));
  f.quad(s, [u + 0.002, y + 0.022, v + 0.008], [u + 0.05, y + 0.05, v + 0.008], [u + 0.05, y + 0.08, v - 0.012], [u + 0.002, y + 0.055, v - 0.012], wc(shade(cover, 0.85)));
}

// Reference: medieval monastic libraries (St Gall's plan, the tower library of "The Name of the Rose"): an octagonal stone tower beside a cloister. Generic.
function buildScriptorium(lot: Lot): void {
  const c = mk(lot, 701);
  const { f, s, m } = c;
  const d = side(c, 5930);
  const L = site(c, rgb('#bfb5a0'), rgb('#9d9482'));
  const stone = c.col('#cdbd9a'), dk = c.col('#9d8b6c'), slate = c.col('#5d6b7d'), tile = c.col('#a85b3e');
  const r = Math.min(0.17 * c.k, L.hw * 0.46);
  const tu = d * (L.hw - r - 0.005), tv = L.vB + r + 0.02;
  const th = L.y + 0.42 * c.k;
  f.cyl(s, tu, L.y, tv, r, th - L.y, stone, 8);
  f.cyl(s, tu, L.y, tv, r + 0.01, 0.04, dk, 8);
  for (const hy of [0.15, 0.29]) f.cyl(s, tu, L.y + hy * c.k, tv, r + 0.008, 0.012, dk, 8);
  ringWindows(c, tu, tv, r, 8, L.y + 0.06, L.y + 0.12 * c.k, 0.22, 1, dk, true);
  ringWindows(c, tu, tv, r, 8, L.y + 0.19 * c.k, L.y + 0.26 * c.k, 0.22, 1, dk, true);
  ringWindows(c, tu, tv, r, 8, L.y + 0.32 * c.k, L.y + 0.39 * c.k, 0.32, 1, dk, true);
  f.cyl(s, tu, th, tv, r + 0.024, 0.02, dk, 8);
  f.cyl(s, tu, th + 0.02, tv, r + 0.012, 0.18 * c.k, slate, 8, 0);
  f.cyl(m, tu, th + 0.015 + 0.18 * c.k, tv, 0.004, 0.055, GOLD, 4, 0.001);
  // cloister garth with arcaded ranges on two sides
  const u0 = d > 0 ? -L.hw : -L.hw + 2 * r + 0.02, u1 = d > 0 ? L.hw - 2 * r - 0.02 : L.hw;
  const depth = Math.min(0.16 * c.k, (L.vF - L.vB) * 0.4);
  const h = L.y + 0.13 * c.k;
  f.rbox(s, u0, L.vB, u1, L.vB + depth, L.y, h - L.y, stone);
  pitchedRoof(f, u0, L.vB, u1, L.vB + depth, h, 0.075, tile, { kind: 'gable', overhang: 0.014, trim: dk, gableWall: stone });
  const na = Math.max(2, Math.floor((u1 - u0) / 0.085));
  for (let i = 0; i < na; i++) archWindow(c, u0 + ((u1 - u0) * (i + 0.5)) / na, L.vB + depth, 0, 1, 0.022, L.y + 0.03, h - 0.03, dk, 0.3, 0.004);
  const wu0 = d > 0 ? -L.hw : L.hw - depth, wu1 = wu0 + depth;
  const wh = h - 0.012;
  f.rbox(s, wu0 + 0.001, L.vB + depth + 0.02, wu1 - 0.001, L.vF, L.y, wh - L.y, stone);
  pitchedRoof(f, wu0 + 0.001, L.vB + depth + 0.02, wu1 - 0.001, L.vF, wh, 0.065, tile, { kind: 'gable', ridgeU: false, overhang: 0.012, trim: dk, gableWall: stone });
  const inner = d > 0 ? wu1 : wu0;
  const nb = Math.max(2, Math.floor((L.vF - L.vB - depth) / 0.09));
  for (let i = 0; i < nb; i++) {
    const v = L.vB + depth + 0.02 + ((L.vF - L.vB - depth - 0.02) * (i + 0.5)) / nb;
    archFace(f, s, inner, v, d, 0, 0, 0.026, L.y + 0.002, h - 0.038, c.wc(DOOR), 0, 0.004);
  }
  archDoor(c, (wu0 + wu1) / 2, L.vF, L.y, 0.03, 0.09, dk, rgb('#6e452c'));
  // garden beds, well and monks
  const gu = (inner + (d > 0 ? u1 : u0)) / 2, gv = (L.vB + depth + L.vF) / 2;
  const gw = Math.abs((d > 0 ? u1 : u0) - inner) / 2 - 0.035, gd = (L.vF - L.vB - depth) / 2 - 0.035;
  if (gw > 0.05 && gd > 0.04) {
    for (const ku of [-1, 1]) for (const kv of [-1, 1]) patch(c, gu + ku * gw * 0.55 - gw * 0.38, gv + kv * gd * 0.55 - gd * 0.36, gu + ku * gw * 0.55 + gw * 0.38, gv + kv * gd * 0.55 + gd * 0.36, L.y, rgb('#6f9a4c'), 0.008);
    f.cyl(s, gu, L.y, gv, 0.026, 0.028, dk, 8);
    detail(f, () => {
      for (const k of [-1, 1]) f.box(s, gu + k * 0.022, L.y + 0.028, gv, 0.006, 0.04, 0.006, c.col('#6e452c'));
      f.box(s, gu, L.y + 0.068, gv, 0.056, 0.007, 0.012, c.col('#6e452c'));
    });
  }
  streetFront(c, L.y, L.hw, ['#6b4a33', '#6b4a33', '#8a7a62']);
  gardenTrees(c, L.vB, L.hw, L.y, 5931);
}

// Reference: the manuscript libraries and Sankore mosque of Timbuktu: banco mud-brick, buttresses with pointed pinnacles and projecting toron beams. Generic.
function buildSahel(lot: Lot): void {
  const c = mk(lot, 709);
  const { f, s } = c;
  const d = side(c, 5932);
  const L = site(c, rgb('#d9b980'), rgb('#bd9a62'));
  const mud = c.col('#c4884f'), lightMud = c.col('#d9a86a'), wood = c.col('#5f432c'), blue = c.col('#356f8c');
  const h = L.y + 0.22 * c.k;
  f.rbox(s, -L.hw + 0.02, L.vB + 0.01, L.hw - 0.02, L.vF - 0.02, L.y, h - L.y, mud);
  flatRoof(c, -L.hw + 0.02, L.vB + 0.01, L.hw - 0.02, L.vF - 0.02, h, lightMud, 0.028, rgb('#a9774a'));
  const spike = (u: number, v: number, top: number, w: number): void => {
    f.box(s, u, L.y, v, w, top - L.y, w, lightMud);
    f.cyl(s, u, top, v, w * 0.55, 0.06, lightMud, 6, 0.004);
  };
  const n = Math.max(3, Math.round(L.hw * 7));
  for (let i = 0; i <= n; i++) spike(-L.hw + 0.02 + ((2 * L.hw - 0.04) * i) / n, L.vF - 0.014, h + (i % 2 ? 0.02 : 0.045), 0.036);
  // tapering tower
  const tu = d * (L.hw * 0.5), tv = L.vB + 0.15;
  const tw = 0.13 * c.k;
  let y = h;
  for (let i = 0; i < 3; i++) {
    const w = tw * (1 - i * 0.22);
    f.box(s, tu, y, tv, w * 2, 0.095 * c.k, w * 1.8, i % 2 ? lightMud : mud);
    detail(f, () => {
      for (const t of [-0.55, 0, 0.55]) {
        f.box(s, tu + t * w, y + 0.05 * c.k, tv + w * 0.9 + 0.018, 0.008, 0.008, 0.036, wood);
        f.box(s, tu + w + 0.018, y + 0.05 * c.k, tv + t * w * 0.8, 0.036, 0.008, 0.008, wood);
        f.box(s, tu - w - 0.018, y + 0.05 * c.k, tv + t * w * 0.8, 0.036, 0.008, 0.008, wood);
      }
    });
    y += 0.095 * c.k;
  }
  const ww = tw * 0.56;
  for (const ku of [-1, 1]) for (const kv of [-1, 1]) f.cyl(s, tu + ku * ww * 0.74, y, tv + kv * ww * 0.64, 0.018, 0.055, lightMud, 6, 0.003);
  f.cyl(s, tu, y, tv, 0.026, 0.09, mud, 6, 0.005);
  // toron beams, painted door and small high windows
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const u = -L.hw + 0.02 + ((2 * L.hw - 0.04) * (i + 0.5)) / n;
      if (Math.abs(u) > 0.09) f.box(s, u, h - 0.05, L.vF + 0.002, 0.009, 0.009, 0.044, wood);
    }
  });
  f.face(s, 0, L.vF - 0.02, 0, 1, -0.066, 0.066, L.y, L.y + 0.15, lightMud, 0, 0.004);
  door(c, 0, L.vF - 0.02, L.y, 0.046, 0.12, blue, 0.008);
  detail(f, () => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) f.face(s, -0.03 + i * 0.03, L.vF - 0.02, 0, 1, -0.004, 0.004, L.y + 0.012 + j * 0.011, L.y + 0.018 + j * 0.011, GOLD, 0, 0.0115);
  });
  // front windows sit between the buttresses, not behind them
  const step = (2 * L.hw - 0.04) / n;
  for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
    const u = -L.hw + 0.02 + step * (i + 0.5 + k * 0.2);
    if (Math.abs(u) > 0.115) pane(c, u, L.vF - 0.02, 0, 1, 0.022, L.y + 0.075, L.y + 0.13, wood, NIGHT, 0.004);
  }
  const ns = Math.max(3, Math.floor((L.vF - L.vB) / 0.13));
  for (const k of [-1, 1]) for (let i = 0; i < ns; i++) {
    pane(c, k * (L.hw - 0.02), L.vB + 0.07 + ((L.vF - L.vB - 0.16) * i) / (ns - 1), k, 0, 0.022, L.y + 0.075, L.y + 0.13, wood, NIGHT, 0.004);
  }
  for (let i = 0; i < 2; i++) {
    const w = tw * (1 - i * 0.22);
    const y0 = h + i * 0.095 * c.k + 0.012, y1 = h + i * 0.095 * c.k + 0.044 * c.k;
    for (const t of [-0.28, 0.28]) {
      pane(c, tu + t * w, tv + w * 0.9, 0, 1, w * 0.15, y0, y1, wood, NIGHT, 0.004);
      for (const k of [-1, 1]) pane(c, tu + k * w, tv + t * w * 0.8, k, 0, w * 0.15, y0, y1, wood, NIGHT, 0.004);
    }
  }
  for (const k of [-1, 1]) lantern(c, k * 0.09, L.y + 0.105, L.vF - 0.008);
  if (!c.boarded) {
    // date palms and clay jars
    for (const k of [-1, 1]) {
      const pu = k * (c.hu - 0.13), pv = c.hv - 0.14;
      f.cyl(s, pu, L.y, pv, 0.012, 0.19, wood, 6, 0.008);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tip: [number, number, number] = [pu + Math.cos(a) * 0.09, L.y + 0.17, pv + Math.sin(a) * 0.09];
        const l: [number, number, number] = [pu + Math.cos(a + 0.5) * 0.035, L.y + 0.205, pv + Math.sin(a + 0.5) * 0.035];
        const r: [number, number, number] = [pu + Math.cos(a - 0.5) * 0.035, L.y + 0.205, pv + Math.sin(a - 0.5) * 0.035];
        f.tri(s, l, tip, r, c.col('#5f8c3c'));
        f.tri(s, r, tip, l, c.col('#4c7432'));
      }
    }
    detail(f, () => {
      for (let i = 0; i < 3; i++) f.dome(s, -d * (0.13 + i * 0.036), L.y, L.vF + 0.028, 0.015, c.col('#a5532f'), 8, 3, 1.5);
    });
  }
  streetFront(c, L.y, Math.min(L.hw, c.hu - 0.22), ['#e9e2d0', '#356f8c', '#b0613a']);
  gardenTrees(c, L.vB, L.hw, L.y, 5933);
}

// Reference: the Library of Celsus at Ephesus: a two-storey columned facade with alternating pediments and statue niches. Simplified.
function buildCelsus(lot: Lot): void {
  const c = mk(lot, 719);
  const { f, s } = c;
  const L = site(c, rgb('#d9d0bc'), rgb('#b9ae95'));
  const marble = c.col('#efe6d0'), warm = c.col('#d8c59e'), shadow = c.col('#a8957a'), tile = c.col('#b96644');
  const base = L.y + 0.05;
  const fv = L.vF - 0.08;
  f.rbox(s, -L.hw, L.vB, L.hw, fv + 0.012, L.y, base - L.y, warm);
  const mh = base + 0.3 * c.k;
  f.rbox(s, -L.hw + 0.04, L.vB + 0.03, L.hw - 0.04, fv - 0.09, base, mh - base, warm);
  pitchedRoof(f, -L.hw + 0.04, L.vB + 0.03, L.hw - 0.04, fv - 0.09, mh, 0.085, tile, { kind: 'gable', ridgeU: false, overhang: 0.016, trim: marble, gableWall: marble });
  // screen wall and two orders of paired columns
  const s1 = base + 0.19 * c.k, s2 = s1 + 0.03 + 0.17 * c.k;
  f.rbox(s, -L.hw + 0.012, fv - 0.09, L.hw - 0.012, fv - 0.04, base, s2 - base, shadow);
  const bays = Math.max(3, Math.round(L.hw * 4));
  const bw = (2 * L.hw - 0.04) / bays;
  f.rbox(s, -L.hw + 0.006, fv - 0.095, L.hw - 0.006, fv - 0.001, s1, 0.03, marble);
  for (let i = 0; i < bays; i++) {
    const u = -L.hw + 0.02 + bw * (i + 0.5);
    for (const k of [-1, 1]) {
      const cu = u + k * bw * 0.34;
      f.cyl(s, cu, base, fv - 0.014, 0.014, s1 - base, marble, 8, 0.012);
      f.cyl(s, cu, s1 + 0.03, fv - 0.02, 0.012, s2 - s1 - 0.03, marble, 8, 0.01);
    }
    archDoor(c, u, fv - 0.04, base, bw * 0.17, 0.11 * c.k, marble);
    // statue in a niche above
    f.face(s, u, fv - 0.04, 0, 1, -bw * 0.17, bw * 0.17, s1 + 0.045, s2 - 0.022, warm, 0, 0.004);
    detail(f, () => {
      f.box(s, u, s1 + 0.03, fv - 0.026, 0.022, 0.05 * c.k, 0.014, marble);
      f.box(s, u, s1 + 0.03 + 0.05 * c.k, fv - 0.026, 0.012, 0.014, 0.011, marble);
    });
  }
  f.rbox(s, -L.hw + 0.004, fv - 0.096, L.hw - 0.004, fv + 0.004, s2, 0.03, marble);
  // alternating triangular and rounded pediments
  for (let i = 0; i < bays; i++) {
    const u = -L.hw + 0.02 + bw * (i + 0.5);
    const y = s2 + 0.03;
    if (i % 2 === (bays % 2 ? 1 : 0)) {
      f.gable(s, u, y, fv - 0.048, bw * 0.8, 0.075, 0.07, marble, false, 0.004);
    } else {
      f.barrelV(s, u - bw * 0.36, u + bw * 0.36, fv - 0.086, fv - 0.01, y, 0.045, marble, 8, 0, warm);
    }
  }
  // broad steps, braziers and readers
  for (let i = 0; i < 3; i++) f.rbox(s, -L.hw * 0.9 + i * 0.012, fv + 0.012, L.hw * 0.9 - i * 0.012, fv + 0.082 - i * 0.022, L.y + i * 0.013, 0.013, i % 2 ? marble : warm);
  if (c.on) for (const k of [-1, 1]) detail(f, () => {
    f.box(s, k * (L.hw - 0.022), L.y, fv + 0.052, 0.022, 0.06, 0.022, shadow);
    f.dome(c.e, k * (L.hw - 0.022), L.y + 0.06, fv + 0.052, 0.016, rgb('#ffb35a'), 8, 3, 1.5, 2.8);
  });
  streetFront(c, L.y, L.hw, ['#e8e2d2', '#8a3b46', '#46648a']);
  gardenTrees(c, L.vB, L.hw, L.y, 5934, true);
}

// Reference: Victorian chapter-house libraries (the Library of Parliament, Ottawa): a tall octagonal reading room with flying buttresses and a lantern. Simplified.
function buildOctagonLantern(lot: Lot): void {
  const c = mk(lot, 727);
  const { f, s, m, g, on } = c;
  const L = site(c, rgb('#c7c1b2'), rgb('#a39d8e'));
  const buff = c.col('#d0a86a'), stone = c.col('#ece0c0'), copper = c.col('#5f9f86'), brick = c.col('#9e5a42');
  const r = Math.min(0.25 * c.k, L.hw * 0.68, (L.vF - L.vB) / 2 - 0.015);
  const zc = L.vB + r + 0.02;
  const wall = L.y + 0.25 * c.k;
  f.cyl(s, 0, L.y, zc, r, wall - L.y, buff, 16);
  f.cyl(s, 0, L.y, zc, r + 0.012, 0.035, brick, 16);
  ringWindows(c, 0, zc, r, 16, L.y + 0.06, wall - 0.04, 0.55, 1, stone, true);
  f.cyl(s, 0, wall, zc, r + 0.014, 0.018, stone, 16);
  // flying buttresses and pinnacles
  for (let i = 0; i < 16; i += 2) {
    const a = (i / 16) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pu = ca * (r + 0.028), pv = zc + sa * (r + 0.028);
    if (Math.abs(pu) < c.hu - 0.05 && Math.abs(pv) < c.hv - 0.05) {
      f.box(s, pu, L.y, pv, 0.028, wall - L.y - 0.03, 0.028, stone);
      f.cyl(s, pu, wall - 0.03, pv, 0.019, 0.075, stone, 4, 0.002);
    }
  }
  // tiered roof with lantern
  const r2 = r * 0.62;
  f.cyl(s, 0, wall + 0.018, zc, r + 0.004, 0.11 * c.k, copper, 16, r2);
  const d0 = wall + 0.018 + 0.11 * c.k;
  f.cyl(s, 0, d0, zc, r2, 0.075, buff, 16);
  ringWindows(c, 0, zc, r2, 16, d0 + 0.016, d0 + 0.062, 0.55, 1, stone);
  f.cyl(s, 0, d0 + 0.075, zc, r2 + 0.012, 0.13 * c.k, copper, 16, r * 0.16);
  const lt = d0 + 0.075 + 0.13 * c.k;
  f.cyl(g, 0, lt, zc, r * 0.14, 0.055, dayGlassTint(GLASS, WARM_LIT, on, 0.14), 8, r * 0.14, undefined, on ? 0.4 : 0);
  f.cyl(s, 0, lt + 0.055, zc, r * 0.2, 0.06, copper, 8, 0);
  f.cyl(m, 0, lt + 0.11, zc, 0.003, 0.045, GOLD, 4, 0.001);
  // gabled entrance wing
  const ev0 = zc + r * 0.9, ev1 = L.vF;
  const ew = Math.min(0.13 * c.k, L.hw - 0.05);
  const eh = L.y + 0.16 * c.k;
  if (ev1 - ev0 > 0.03) {
    f.rbox(s, -ew, ev0, ew, ev1, L.y, eh - L.y, buff);
    pitchedRoof(f, -ew, ev0, ew, ev1, eh, 0.1, copper, { kind: 'gable', ridgeU: false, overhang: 0.014, trim: stone, gableWall: buff });
    archDoor(c, 0, ev1, L.y, 0.045, 0.11 * c.k, stone, rgb('#6e452c'));
    for (const k of [-1, 1]) {
      f.box(s, k * (ew + 0.002), L.y, ev1 - 0.006, 0.03, eh - L.y + 0.04, 0.03, stone);
      f.cyl(s, k * (ew + 0.002), eh + 0.04, ev1 - 0.006, 0.02, 0.06, copper, 4, 0.002);
      archWindow(c, k * ew * 0.66, ev1, 0, 1, 0.016, L.y + 0.04, L.y + 0.11, stone, 0.3, 0.006);
    }
  }
  if (!c.boarded) flagPole(f, -L.hw + 0.03, c.hv - 0.09, L.y, 0.24, c.lot.civCol);
  streetFront(c, L.y, L.hw, ['#3f4f70', '#8a5a3c', '#5a7a52']);
  gardenTrees(c, L.vB, L.hw, L.y, 5935);
}

// Reference: Bibliotheque Sainte-Genevieve, Paris (Labrouste, 1851): a long stone block, a tall arcade of windows over a plain base, an iron-vaulted roof. Simplified.
function buildIronHall(lot: Lot): void {
  const c = mk(lot, 733);
  const { f, s, m } = c;
  const L = site(c, rgb('#d2ccbe'), rgb('#aca696'));
  const lime = c.col('#e8dcc0'), trim = c.col('#f7f0dc'), lead = c.col('#70808f'), iron = c.col('#3f6b6a'), shadow = c.col('#b9a988');
  const w = Math.min(c.hu - 0.075, L.hw * 1.12);
  const vB = Math.max(L.vB, L.vF - 0.42 - (c.hv - 0.5) * 0.35);
  const plinth = L.y + 0.11 * c.k, top = plinth + 0.19 * c.k;
  f.rbox(s, -w, vB, w, L.vF, L.y, plinth - L.y, shadow);
  f.rbox(s, -w - 0.008, vB - 0.008, w + 0.008, L.vF + 0.008, plinth, 0.014, trim);
  f.rbox(s, -w, vB, w, L.vF, plinth + 0.014, top - plinth - 0.014, lime);
  f.rbox(s, -w - 0.014, vB - 0.014, w + 0.014, L.vF + 0.014, top, 0.028, trim);
  const vault = top + 0.028;
  f.barrelU(s, -w + 0.02, w - 0.02, vB + 0.025, L.vF - 0.025, vault, 0.12 * c.k, lead, 12, 0, lime);
  detail(f, () => {
    const vm = (vB + L.vF) / 2, rv = (L.vF - vB) / 2 - 0.025;
    const n = Math.max(4, Math.round(w * 9));
    for (let i = 0; i <= n; i++) {
      const u = -w + 0.035 + ((2 * w - 0.07) * i) / n;
      for (let j = 0; j < 8; j++) {
        const a0 = (j / 8) * Math.PI, a1 = ((j + 1) / 8) * Math.PI;
        const R = rv + 0.004, H = 0.12 * c.k + 0.004;
        f.quad(s, [u - 0.004, vault + Math.sin(a0) * H, vm + Math.cos(a0) * R], [u + 0.004, vault + Math.sin(a0) * H, vm + Math.cos(a0) * R], [u + 0.004, vault + Math.sin(a1) * H, vm + Math.cos(a1) * R], [u - 0.004, vault + Math.sin(a1) * H, vm + Math.cos(a1) * R], iron);
      }
    }
  });
  f.rbox(m, -w + 0.03, (vB + L.vF) / 2 - 0.008, w - 0.03, (vB + L.vF) / 2 + 0.008, vault + 0.12 * c.k - 0.002, 0.018, c.wc(IRON));
  const n = Math.max(4, Math.floor((2 * w - 0.06) / 0.105));
  const bw = (2 * w - 0.04) / n;
  for (let i = 0; i < n; i++) {
    const u = -w + 0.02 + bw * (i + 0.5);
    archWindow(c, u, L.vF, 0, 1, bw * 0.33, plinth + 0.04, top - 0.022, shadow, 0.3, 0.006);
    if (Math.abs(u) > 0.08) pane(c, u, L.vF, 0, 1, bw * 0.17, L.y + 0.04, plinth - 0.03, trim, 0.3, 0.004);
    detail(f, () => {
      for (let j = 0; j < 3; j++) f.face(s, u - bw * 0.22 + j * bw * 0.22, L.vF, 0, 1, -bw * 0.07, bw * 0.07, plinth + 0.022, plinth + 0.029, shadow, 0, 0.004);
    });
  }
  const nb = Math.max(2, Math.floor((L.vF - vB) / 0.12));
  for (const k of [-1, 1]) for (let i = 0; i < nb; i++) archWindow(c, k * w, vB + ((L.vF - vB) * (i + 0.5)) / nb, k, 0, 0.032, plinth + 0.04, top - 0.022, shadow, 0.3, 0.004);
  archDoor(c, 0, L.vF, L.y, 0.046, plinth - L.y - 0.02, trim, rgb('#34584c'));
  clockFace(f, 0, L.vF + 0.014, 0, 1, top + 0.014, 0.026, c.on);
  if (!c.boarded) for (const k of [-1, 1]) lampPost(f, k * 0.085, L.vF + 0.04, L.y, 0.085, c.on);
  streetFront(c, L.y, L.hw, ['#2f3e58', '#a4463c', '#6d7c4a', '#8a6a9a']);
  gardenTrees(c, vB, w, L.y, 5936);
}

// Reference: American university stack towers (Hoover Tower, Stanford): a tall slender shaft of small windows with an arcaded belvedere and red cap. Simplified.
function buildStackTower(lot: Lot): void {
  const c = mk(lot, 739);
  const { f, s, m } = c;
  const d = side(c, 5937);
  const L = site(c, rgb('#d8c9aa'), rgb('#b6a684'));
  const sand = c.col('#ecd7ad'), trim = c.col('#f7ebcd'), tile = c.col('#bd5a3c');
  const hwT = 0.12 * c.k;
  const tu = d * L.hw * 0.3, zc = L.vB + hwT + 0.05;
  const th = L.y + 0.62 * c.k;
  f.rbox(s, tu - hwT, zc - hwT, tu + hwT, zc + hwT, L.y, th - L.y, sand);
  const floors = 7;
  for (let i = 0; i < floors; i++) {
    const y0 = L.y + 0.19 * c.k + i * ((th - L.y - 0.22 * c.k) / floors);
    for (let j = -1; j <= 1; j++) {
      pane(c, tu + j * hwT * 0.55, zc + hwT, 0, 1, hwT * 0.13, y0, y0 + 0.03 * c.k, trim, 0.3, 0.004);
      for (const k of [-1, 1]) pane(c, tu + k * hwT, zc + j * hwT * 0.55, k, 0, hwT * 0.13, y0, y0 + 0.03 * c.k, trim, 0.3, 0.004);
    }
  }
  f.rbox(s, tu - hwT - 0.018, zc - hwT - 0.018, tu + hwT + 0.018, zc + hwT + 0.018, th, 0.022, trim);
  const bh = th + 0.022 + 0.1 * c.k, bw = hwT * 0.84;
  f.rbox(s, tu - bw, zc - bw, tu + bw, zc + bw, th + 0.022, bh - th - 0.022, sand);
  for (const [nu, nv] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as Array<[number, number]>) {
    for (const t of [-0.52, 0, 0.52]) archWindow(c, tu + nu * bw + nv * t * bw, zc + nv * bw - nu * t * bw, nu, nv, bw * 0.17, th + 0.038, bh - 0.02, trim, 0.4, 0.004);
  }
  f.rbox(s, tu - bw - 0.014, zc - bw - 0.014, tu + bw + 0.014, zc + bw + 0.014, bh, 0.018, trim);
  f.cyl(s, tu, bh + 0.018, zc, bw * 0.82, 0.04, sand, 12);
  f.dome(s, tu, bh + 0.058, zc, bw * 0.82, tile, 12, 5, 1.05);
  f.cyl(m, tu, bh + 0.05 + bw * 0.86, zc, 0.005, 0.06, GOLD, 4, 0.001);
  // low reading wings
  const wh = L.y + 0.14 * c.k;
  f.rbox(s, -L.hw, zc + hwT + 0.012, L.hw, L.vF, L.y, wh - L.y, sand);
  pitchedRoof(f, -L.hw, zc + hwT + 0.012, L.hw, L.vF, wh, 0.07, tile, { kind: 'hip', overhang: 0.018, trim });
  const n = Math.max(2, Math.floor((L.hw - 0.08) / 0.095));
  for (let i = 0; i < n; i++) for (const k of [-1, 1]) archWindow(c, k * (0.1 + ((L.hw - 0.12) * i) / Math.max(1, n - 1)), L.vF, 0, 1, 0.026, L.y + 0.03, wh - 0.026, trim, 0.3, 0.006);
  archDoor(c, 0, L.vF, L.y, 0.042, 0.1, trim, rgb('#7a4a30'));
  streetFront(c, L.y, L.hw, ['#b53a3a', '#e9e3d6', '#3f5f8a']);
  gardenTrees(c, L.vB, L.hw, L.y, 5938);
}

// Reference: Beinecke Rare Book Library, Yale (SOM, 1963): a grid of translucent marble panels in a granite frame, lifted on four corner piers. Simplified.
function buildMarbleLattice(lot: Lot): void {
  const c = mk(lot, 743);
  const { f, s, g, m, on } = c;
  const L = site(c, rgb('#d5d3cc'), rgb('#a9a79f'));
  const granite = c.col('#c6c2b8'), dk = c.col('#8e8b84');
  const w = Math.min(L.hw, 0.36 + (c.hu - 0.5) * 0.45);
  const depth = Math.min(L.vF - L.vB, w * 1.6);
  const v1 = L.vF - 0.01, v0 = v1 - depth, zc = (v0 + v1) / 2;
  const lift = L.y + 0.1, top = lift + 0.27 * c.k;
  for (const ku of [-1, 1]) for (const kv of [-1, 1]) {
    const u = ku * (w - 0.028), v = zc + kv * (depth / 2 - 0.028);
    f.cyl(s, u, L.y, v, 0.016, lift - L.y, dk, 4, 0.038);
  }
  // recessed glass lobby under the box
  f.rbox(g, -w * 0.55, zc - depth * 0.28, w * 0.55, zc + depth * 0.28, L.y, lift - L.y, dayGlassTint(GLASS, COOL_LIT, on, 0.14), { e: on ? 0.18 : 0 });
  f.rbox(s, -w, v0, w, v1, lift, top - lift, c.col('#e9cf9c'));
  const cell = (cu: number, cv: number, nu: number, nv: number, half: number, cols: number): void => {
    const cw = (2 * half) / cols, rows = 4, rh = (top - lift - 0.036) / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const tone = ((i * 3 + j * 5 + c.seed) % 4);
      const col = tone === 0 ? rgb('#f4e3bd') : tone === 1 ? rgb('#e2bd80') : tone === 2 ? rgb('#efd6a4') : rgb('#d6ad72');
      const t = -half + cw * i;
      f.face(g, cu, cv, nu, nv, t + 0.009, t + cw - 0.009, lift + 0.018 + rh * j + 0.009, lift + 0.018 + rh * (j + 1) - 0.009, c.wc(col), on ? 0.3 + tone * 0.06 : 0, 0.003);
    }
    for (let i = 0; i <= cols; i++) {
      const t = Math.max(-half + 0.007, Math.min(half - 0.007, -half + cw * i));
      f.face(s, cu, cv, nu, nv, t - 0.007, t + 0.007, lift, top, granite, 0, 0.006);
    }
    for (let j = 0; j <= rows; j++) f.face(s, cu, cv, nu, nv, -half, half, lift + 0.018 + rh * j - 0.007, lift + 0.018 + rh * j + 0.007, granite, 0, 0.009);
  };
  cell(0, v1, 0, 1, w, 5);
  cell(0, v0, 0, -1, w, 5);
  cell(w, zc, 1, 0, depth / 2, 4);
  cell(-w, zc, -1, 0, depth / 2, 4);
  flatRoof(c, -w - 0.006, v0 - 0.006, w + 0.006, v1 + 0.006, top, granite, 0.024, rgb('#a7a49c'));
  roofPlant(c, 0, zc, top + 0.0035, w * 0.6, depth * 0.3, granite);
  // sunken sculpture court beside the box, or behind it
  const cv = v0 - 0.12;
  if (cv - 0.09 > -c.hv + 0.05) {
    patch(c, -w * 0.8, cv - 0.08, w * 0.8, cv + 0.08, L.y, rgb('#eeece6'), 0.006);
    f.cyl(m, -w * 0.4, L.y + 0.006, cv, 0.045, 0.014, c.wc(IRON), 12);
    f.hip(s, w * 0.05, L.y + 0.006, cv, 0.08, 0.08, 0.075, granite);
    f.dome(s, w * 0.48, L.y + 0.006, cv, 0.042, granite, 12, 4, 1.6);
  }
  if (on) for (const k of [-1, 1]) f.rbox(c.e, k * w * 0.55 - 0.05, v1 + 0.02, k * w * 0.55 + 0.05, v1 + 0.032, L.y, 0.005, rgb('#ffe3ae'), { e: 2.75 });
  streetFront(c, L.y, L.hw, ['#2c3e66', '#c0453c', '#4f7b5a', '#d29a3a']);
  gardenTrees(c, v0 - 0.22, w, L.y, 5939);
}

// Reference: Kansas City Public Library's "Community Bookshelf" (2004): a facade of giant book spines. The titles here are plain colour bands.
function buildBookSpines(lot: Lot): void {
  const c = mk(lot, 751);
  const { f, s } = c;
  const L = site(c, rgb('#cfc7b8'), rgb('#aaa292'));
  const brick = c.col('#b08a6c'), stone = c.col('#e8dfcb'), shelf = c.col('#6b5240');
  const fv = L.vF - 0.07;
  const h = L.y + 0.24 * c.k;
  f.rbox(s, -L.hw, L.vB, L.hw, fv - 0.02, L.y, h - L.y, brick);
  flatRoof(c, -L.hw, L.vB, L.hw, fv - 0.02, h, stone);
  roofPlant(c, L.hw * 0.4, L.vB + 0.1, h + 0.0035, 0.14, 0.09, stone);
  const nb = Math.max(2, Math.floor((fv - L.vB) / 0.11));
  for (const k of [-1, 1]) for (let i = 0; i < nb; i++) pane(c, k * L.hw, L.vB + ((fv - 0.02 - L.vB) * (i + 0.5)) / nb, k, 0, 0.026, L.y + 0.08, h - 0.05, stone, 0.3, 0.004);
  f.rbox(s, -L.hw + 0.01, fv - 0.02, L.hw - 0.01, L.vF - 0.02, L.y, 0.046, shelf);
  const hues = ['#a8322e', '#2f5c8f', '#3f7a52', '#d09a2e', '#6b3f7a', '#d5c7a6', '#2d3f52', '#c9602e'];
  const n = Math.max(5, Math.floor((2 * L.hw - 0.02) / 0.115));
  const bw = (2 * L.hw - 0.02) / n;
  const gapAt = Math.floor(n / 2);
  for (let i = 0; i < n; i++) {
    const u = -L.hw + 0.01 + bw * (i + 0.5);
    const hv = L.y + (0.29 + ((i * 5 + 2) % 4) * 0.038) * c.k;
    const col = c.col(hues[(i * 3 + 1) % hues.length]);
    const y0 = i === gapAt ? L.y + 0.14 : L.y + 0.046;
    f.rbox(s, u - bw / 2 + 0.004, fv - 0.02, u + bw / 2 - 0.004, fv + 0.032 - (i % 3) * 0.008, y0, hv - y0, col, { top: c.col('#efe6cf') });
    const face = fv + 0.032 - (i % 3) * 0.008;
    f.face(s, u, face, 0, 1, -bw / 2 + 0.008, bw / 2 - 0.008, hv - 0.045, hv - 0.032, GOLD, 0, 0.003);
    f.face(s, u, face, 0, 1, -bw / 2 + 0.008, bw / 2 - 0.008, y0 + 0.022, y0 + 0.035, GOLD, 0, 0.003);
    f.face(s, u, face, 0, 1, -bw * 0.24, bw * 0.24, hv - 0.14 * c.k, hv - 0.07, c.col('#f4ecd8'), 0, 0.003);
    detail(f, () => {
      for (let j = 0; j < 3; j++) f.face(s, u, face, 0, 1, -bw * 0.16, bw * 0.16, hv - 0.125 * c.k + j * 0.016, hv - 0.119 * c.k + j * 0.016, col, 0, 0.0055);
    });
  }
  const du = -L.hw + 0.01 + bw * (gapAt + 0.5);
  glassWall(c, du, L.vF - 0.02, 0, 1, -bw * 0.42, bw * 0.42, L.y + 0.046, L.y + 0.125, 2, 1, shelf, 0.3, GLASS, WARM_LIT);
  f.rbox(s, du - bw * 0.55, fv + 0.03, du + bw * 0.55, L.vF + 0.026, L.y + 0.13, 0.012, stone);
  if (c.on) f.rbox(c.e, -L.hw + 0.03, L.vF - 0.019, du - bw * 0.6, L.vF - 0.009, L.y, 0.005, WARM, { e: 2.75 });
  if (!c.boarded) {
    for (const k of [-1, 1]) openBook(c, k * Math.min(L.hw - 0.06, 0.24), L.vF + 0.045, L.y, rgb(k > 0 ? '#2f5c8f' : '#a8322e'));
  }
  streetFront(c, L.y, L.hw, ['#c9453a', '#3a7aa8', '#e0a93a', '#5a8a58']);
  gardenTrees(c, L.vB, L.hw, L.y, 5940);
}

// Reference: Bibliotheca Alexandrina (Snohetta, 2001): a great tilted disc with rows of skylights, a reflecting pool and a planetarium sphere. Simplified.
function buildTiltedDisc(lot: Lot): void {
  const c = mk(lot, 757);
  const { f, s, g, m, on } = c;
  const d = side(c, 5941);
  const L = site(c, rgb('#d6cbb2'), rgb('#ab9f86'));
  const granite = c.col('#b9a68c'), alu = c.col('#c8d2da'), alu2 = c.col('#a9b8c6'), water = c.col('#4f93ad');
  const R = Math.min(c.hu - 0.09, (c.hv - 0.09) * 0.82);
  const zc = -c.hv + 0.07 + R;
  const lo = L.y + 0.06, hi = L.y + 0.34 * c.k;
  const yAt = (v: number): number => lo + (hi - lo) * (1 - (v - (zc - R)) / (2 * R));
  // reflecting pool in a crescent around the front
  f.cyl(s, 0, L.y, zc, R + 0.045, 0.01, c.col('#8f8676'), 24);
  f.cyl(g, 0, L.y + 0.011, zc, R + 0.03, 0.004, water, 24);
  const seg = 24;
  const pt = (i: number, r: number, lift: number): [number, number, number] => {
    const a = (i / seg) * Math.PI * 2;
    const v = zc + Math.sin(a) * r;
    return [Math.cos(a) * r, yAt(v) + lift, v];
  };
  const foot = (i: number): [number, number, number] => {
    const a = (i / seg) * Math.PI * 2;
    return [Math.cos(a) * R, L.y + 0.013, zc + Math.sin(a) * R];
  };
  for (let i = 0; i < seg; i++) {
    f.quad(s, foot(i + 1), foot(i), pt(i, R, 0), pt(i + 1, R, 0), i % 2 ? granite : shade(granite, 0.92));
    f.tri(s, [0, yAt(zc), zc], pt(i + 1, R, 0), pt(i, R, 0), alu2);
  }
  // sawtooth skylight strips stepping down the slope
  const rows = 8;
  for (let j = 0; j < rows; j++) {
    const v = zc - R + (2 * R * (j + 0.5)) / rows;
    const half = Math.sqrt(Math.max(0, R * R - (v - zc) * (v - zc))) - 0.035;
    if (half < 0.04) continue;
    const dv = (R / rows) * 0.62;
    const y0 = yAt(v - dv) + 0.004, y1 = yAt(v + dv) + 0.028;
    const n = Math.max(2, Math.round(half * 12));
    for (let i = 0; i < n; i++) {
      const u0 = -half + (2 * half * i) / n + 0.005, u1 = -half + (2 * half * (i + 1)) / n - 0.005;
      f.quad(s, [u0, y1, v + dv], [u1, y1, v + dv], [u1, y0, v - dv], [u0, y0, v - dv], alu);
      f.quad(g, [u0, yAt(v + dv) + 0.004, v + dv], [u1, yAt(v + dv) + 0.004, v + dv], [u1, y1, v + dv], [u0, y1, v + dv], dayGlassTint(TEAL, COOL_LIT, on, 0.14), on ? 0.2 : 0);
    }
  }
  // entrance slot in the high drum wall and a footbridge
  const pu = d * Math.min(c.hu - 0.14, R * 0.86), pv = Math.min(c.hv - 0.16, zc + R * 0.8);
  f.cyl(s, pu, L.y, pv, 0.05, 0.05, granite, 10, 0.035);
  f.dome(g, pu, L.y + 0.092, pv, 0.085 * Math.min(1.25, c.k), dayGlassTint(rgb('#44608a'), COOL_LIT, on, 0.14), 14, 5, 1, on ? 0.16 : 0);
  f.cyl(m, pu, L.y + 0.05, pv, 0.088 * Math.min(1.25, c.k), 0.042, alu2, 14, 0.088 * Math.min(1.25, c.k));
  const front = zc + R;
  if (c.hv - 0.04 - front > 0.02) f.rbox(s, -0.05, front - 0.04, 0.05, c.hv - 0.05, L.y + 0.016, 0.012, granite);
  door(c, 0, front + 0.001, L.y + 0.02, 0.026, 0.03, rgb('#3f5f78'), 0.006);
  if (on) for (let i = 1; i < 12; i++) {
    const a = (i / 12) * Math.PI;
    f.rbox(c.e, Math.cos(a) * (R + 0.02) - 0.006, zc + Math.sin(a) * (R + 0.02) - 0.006, Math.cos(a) * (R + 0.02) + 0.006, zc + Math.sin(a) * (R + 0.02) + 0.006, L.y + 0.016, 0.006, rgb('#bfe6ff'), { e: 2.6 });
  }
  streetFront(c, L.y, c.hu - 0.1, ['#f1ede2', '#b0603a', '#3c6a8a']);
}

// Reference: Bibliotheque nationale de France, Francois-Mitterrand (Perrault, 1996): four L-shaped glass towers, like open books, around a sunken garden on a timber deck. Simplified.
function buildOpenBooks(lot: Lot): void {
  const c = mk(lot, 761);
  const { f, s, on } = c;
  const L = site(c, rgb('#c3bfb6'), rgb('#98948b'));
  const deck = c.col('#b08556'), steel = c.col('#dfe6ea'), shade1 = c.col('#8b643e');
  const hw = c.hu - 0.07;
  const v0 = -c.hv + 0.07, v1 = c.hv - 0.14;
  const zc = (v0 + v1) / 2, hd = (v1 - v0) / 2;
  const base = L.y + 0.045;
  f.rbox(s, -hw, v0, hw, v1, L.y, base - L.y, deck);
  for (let i = 0; i < 3; i++) f.rbox(s, -hw * 0.7 + i * 0.01, v1, hw * 0.7 - i * 0.01, v1 + 0.066 - i * 0.022, L.y + i * 0.0145, 0.0145, i % 2 ? deck : shade1);
  patch(c, -hw * 0.4, zc - hd * 0.36, hw * 0.4, zc + hd * 0.36, base, rgb('#3f6238'), 0.006);
  if (!c.boarded) {
    const n = Math.max(2, Math.round(hw * 5));
    for (let i = 0; i < n; i++) f.tree(-hw * 0.3 + (0.6 * hw * i) / (n - 1), zc + (i % 2 ? 0.04 : -0.04), 0.35, (c.lot.r(5942) + i * 0.27) % 1, true, base + 0.006);
  }
  const th = 0.075, legU = Math.min(0.2 * c.k, hw * 0.46), legV = Math.min(0.2 * c.k, hd * 0.46);
  const hs = [0.52, 0.47, 0.44, 0.5];
  let q = 0;
  for (const ku of [-1, 1]) for (const kv of [-1, 1]) {
    const top = base + hs[q++] * c.k;
    const cu = ku * (hw - 0.015), cv = zc + kv * (hd - 0.015);
    const a0 = Math.min(cu, cu - ku * legU), a1 = Math.max(cu, cu - ku * legU);
    const b0 = Math.min(cv, cv - kv * th), b1 = Math.max(cv, cv - kv * th);
    const p0 = Math.min(cu, cu - ku * th), p1 = Math.max(cu, cu - ku * th);
    const q0 = Math.min(cv - kv * th, cv - kv * legV), q1 = Math.max(cv - kv * th, cv - kv * legV);
    for (const [u0, w0, u1, w1] of [[a0, b0, a1, b1], [p0, q0, p1, q1]] as Array<[number, number, number, number]>) {
      f.rbox(s, u0, w0, u1, w1, base, top - base, steel);
      const um = (u0 + u1) / 2, wm = (w0 + w1) / 2, au = (u1 - u0) / 2, av = (w1 - w0) / 2;
      const rows = 8;
      const bu = Math.max(2, Math.round(au * 30)), bv = Math.max(2, Math.round(av * 30));
      glassWall(c, um, w1, 0, 1, -au + 0.008, au - 0.008, base + 0.016, top - 0.016, bu, rows, steel, NIGHT);
      glassWall(c, um, w0, 0, -1, -au + 0.008, au - 0.008, base + 0.016, top - 0.016, bu, rows, steel, NIGHT);
      glassWall(c, u1, wm, 1, 0, -av + 0.008, av - 0.008, base + 0.016, top - 0.016, bv, rows, steel, NIGHT);
      glassWall(c, u0, wm, -1, 0, -av + 0.008, av - 0.008, base + 0.016, top - 0.016, bv, rows, steel, NIGHT);
      flatRoof(c, u0, w0, u1, w1, top, steel, 0.02);
    }
  }
  if (on) for (const k of [-1, 1]) f.rbox(c.e, k * hw * 0.5 - 0.035, v1 - 0.016, k * hw * 0.5 + 0.035, v1 - 0.006, base, 0.005, rgb('#d8ecff'), { e: 2.75 });
  // warm path lamps round the sunken garden and beside the steps
  for (const ku of [-1, 1]) for (const kv of [-1, 1]) {
    detail(f, () => f.box(s, ku * hw * 0.43, base, zc + kv * hd * 0.42, 0.007, 0.028, 0.007, c.wc(IRON)));
    lantern(c, ku * hw * 0.43, base + 0.028, zc + kv * hd * 0.42);
  }
  for (const k of [-1, 1]) {
    f.box(s, k * (hw * 0.7 + 0.028), L.y, v1 + 0.03, 0.01, 0.055, 0.01, c.wc(IRON));
    lantern(c, k * (hw * 0.7 + 0.028), L.y + 0.055, v1 + 0.03, 0.018);
  }
  streetFront(c, L.y, c.hu - 0.08, ['#2f3f66', '#c9493d', '#e6ded0', '#4f8a6a']);
}

/* -------------------------------------------------------------------------------------------- */
/* COURTHOUSES                                                                                   */
/* -------------------------------------------------------------------------------------------- */

/** Scales of justice (gilt) standing proud of the +v wall plane at `v`. */
function scales(c: C, u: number, y: number, v: number, col: RGB = GOLD): void {
  const { f, m } = c;
  detail(f, () => {
    f.box(m, u, y, v + 0.008, 0.007, 0.056, 0.005, col);
    f.box(m, u, y + 0.056, v + 0.008, 0.08, 0.007, 0.006, col);
    for (const k of [-1, 1]) {
      f.box(m, u + k * 0.036, y + 0.03, v + 0.008, 0.003, 0.026, 0.004, col);
      f.box(m, u + k * 0.036, y + 0.022, v + 0.008, 0.028, 0.008, 0.008, col);
    }
  });
}

/** Seated stone guardian lion on a plinth. */
function lion(c: C, u: number, v: number, y: number, col: RGB): void {
  const { f, s } = c;
  f.box(s, u, y, v, 0.05, 0.03, 0.05, shade(col, 0.85));
  f.box(s, u, y + 0.03, v - 0.006, 0.032, 0.036, 0.034, col);
  f.box(s, u, y + 0.066, v + 0.008, 0.028, 0.028, 0.026, shade(col, 1.06));
}

// Reference: English market halls with a moot (court) room raised on an open arcade, e.g. Thaxted Guildhall and the Titchfield Market Hall. Generic.
function buildMootHall(lot: Lot): void {
  const c = mk(lot, 801);
  const { f, s, m } = c;
  const d = side(c, 5950);
  const L = site(c, rgb('#b9ac93'), rgb('#948871'));
  const stone = c.col('#cbbd9c'), plaster = c.col('#f1e6c9'), beam = c.col('#5c3f2c'), tile = c.col('#a4533a'), lead = c.col('#6f7f8a');
  const w = Math.min(L.hw, 0.34 + (c.hu - 0.5) * 0.5);
  const v1 = L.vF - 0.02, v0 = Math.max(L.vB, v1 - w * 1.15);
  const sill = L.y + 0.14 * c.k, top = sill + 0.02 + 0.15 * c.k;
  const nu = Math.max(3, Math.round(w * 7)), nv = 3;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    if (i > 0 && i < nu && j > 0 && j < nv) continue;
    const u = -w + 0.022 + ((2 * w - 0.044) * i) / nu, v = v0 + 0.022 + ((v1 - v0 - 0.044) * j) / nv;
    f.box(s, u, L.y, v, 0.034, sill - L.y, 0.034, stone);
    f.box(s, u, sill - 0.022, v, 0.048, 0.02, 0.048, shade(stone, 0.9));
  }
  f.rbox(s, -w - 0.012, v0 - 0.012, w + 0.012, v1 + 0.012, sill, 0.022, beam);
  f.rbox(s, -w - 0.004, v0 - 0.004, w + 0.004, v1 + 0.004, sill + 0.022, top - sill - 0.022, plaster);
  const studs = Math.max(4, Math.round(w * 12));
  for (let i = 0; i <= studs; i++) {
    const u = -w + (2 * w * i) / studs;
    f.face(s, u, v1 + 0.004, 0, 1, -0.0045, 0.0045, sill + 0.022, top, beam, 0, 0.003);
  }
  for (let i = 0; i < studs; i += 2) pane(c, -w + (2 * w * (i + 0.5)) / studs, v1 + 0.004, 0, 1, (w / studs) * 0.62, sill + 0.06, top - 0.035, beam, 0.34, 0.009);
  const side2 = Math.max(3, Math.round((v1 - v0) * 8));
  for (const k of [-1, 1]) {
    for (let i = 0; i <= side2; i++) f.face(s, k * (w + 0.004), v0 + ((v1 - v0) * i) / side2, k, 0, -0.0045, 0.0045, sill + 0.022, top, beam, 0, 0.003);
    for (let i = 0; i < side2; i += 2) pane(c, k * (w + 0.004), v0 + ((v1 - v0) * (i + 0.5)) / side2, k, 0, ((v1 - v0) / side2) * 0.3, sill + 0.06, top - 0.035, beam, 0.34, 0.009);
  }
  const rt = pitchedRoof(f, -w - 0.004, v0 - 0.004, w + 0.004, v1 + 0.004, top, 0.17 * c.k, tile, { kind: 'gable', ridgeU: false, overhang: 0.024, trim: beam, gableWall: plaster });
  clockFace(f, 0, v1 + 0.03, 0, 1, top + 0.045 * c.k, 0.03, c.on);
  // bell cupola on the ridge
  const zc = (v0 + v1) / 2, cy = rt - 0.04;
  f.rbox(s, -0.045, zc - 0.045, 0.045, zc + 0.045, cy, 0.075, plaster);
  for (const k of [-1, 1]) for (const j of [-1, 1]) f.box(s, k * 0.034, cy + 0.075, zc + j * 0.034, 0.011, 0.055, 0.011, beam);
  f.cyl(m, 0, cy + 0.082, zc, 0.018, 0.03, GOLD, 8, 0.008);
  f.hip(s, 0, cy + 0.13, zc, 0.11, 0.11, 0.07, lead);
  f.cyl(m, 0, cy + 0.19, zc, 0.003, 0.045, GOLD, 4, 0.001);
  // stocks, stalls and townsfolk under and around the arcade
  if (!c.boarded) {
    detail(f, () => {
      for (const k of [-1, 1]) {
        const u = k * w * 0.42;
        f.box(s, u, L.y, zc, 0.09, 0.035, 0.05, c.col('#8a6240'));
        for (let i = 0; i < 4; i++) f.dome(s, u - 0.03 + i * 0.02, L.y + 0.035, zc, 0.011, c.col(i % 2 ? '#d98a2e' : '#8aa83a'), 6, 2, 1);
      }
      const su = d * Math.min(c.hu - 0.11, w + 0.08), sv = c.hv - 0.11;
      for (const k of [-1, 1]) f.box(s, su + k * 0.04, L.y, sv, 0.012, 0.05, 0.012, beam);
      f.box(s, su, L.y + 0.02, sv, 0.068, 0.018, 0.014, beam);
    });
  }
  if (c.on) for (const k of [-1, 1]) f.box(c.e, k * w * 0.5, sill - 0.03, zc, 0.022, 0.028, 0.022, WARM, { e: 2.75 });
  person(c, 0.02, zc + 0.04, L.y, rgb('#7a3b3b'));
  streetFront(c, L.y, L.hw, ['#4a6a48', '#8a5a34', '#6a5a7a']);
  gardenTrees(c, v0, w, L.y, 5951);
}

// Reference: Roman basilicas used as law courts (Basilica Ulpia, the basilica at Trier): a tall clerestoried nave, low aisles, an apse for the magistrate. Generic.
function buildBasilica(lot: Lot): void {
  const c = mk(lot, 809);
  const { f, s, m } = c;
  const d = side(c, 5952);
  const L = site(c, rgb('#d6c8a8'), rgb('#b2a382'));
  const brick = c.col('#c07a52'), marble = c.col('#efe5cc'), tile = c.col('#a94f36'), dk = c.col('#8c5238');
  const apse = Math.min(0.16 * c.k, (L.vF - L.vB) * 0.34);
  const u0 = d > 0 ? -L.hw : -L.hw + apse, u1 = d > 0 ? L.hw - apse : L.hw;
  const um = (u0 + u1) / 2;
  const v0 = L.vB, v1 = L.vF - 0.07, vm = (v0 + v1) / 2;
  const half = (v1 - v0) / 2, nave = half * 0.54;
  const aisle = L.y + 0.14 * c.k, high = L.y + 0.27 * c.k;
  f.rbox(s, u0, v0, u1, vm - nave, L.y, aisle - L.y, brick);
  f.rbox(s, u0, vm + nave, u1, v1, L.y, aisle - L.y, brick);
  f.rbox(s, u0, vm - nave, u1, vm + nave, L.y, high - L.y, brick);
  // lean-to aisle roofs
  for (const k of [-1, 1]) {
    const out = vm + k * (half + 0.016), inn = vm + k * nave;
    const a: [number, number, number] = [u0 - 0.012, aisle, out], b: [number, number, number] = [u1 + 0.012, aisle, out];
    const e: [number, number, number] = [u1 + 0.012, aisle + 0.06, inn], g: [number, number, number] = [u0 - 0.012, aisle + 0.06, inn];
    if (k > 0) f.quad(s, a, b, e, g, tile);
    else f.quad(s, b, a, g, e, tile);
    for (const u of [u0, u1]) {
      const p: [number, number, number] = [u, aisle, out], q: [number, number, number] = [u, aisle, inn], r: [number, number, number] = [u, aisle + 0.058, inn];
      f.tri(s, p, q, r, dk);
      f.tri(s, q, p, r, dk);
    }
  }
  pitchedRoof(f, u0, vm - nave, u1, vm + nave, high, 0.09 * c.k, tile, { kind: 'gable', ridgeU: true, overhang: 0.016, trim: marble, gableWall: marble });
  const n = Math.max(4, Math.floor((u1 - u0) / 0.11));
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * (i + 0.5)) / n;
    archWindow(c, u, vm + nave, 0, 1, 0.024, aisle + 0.07, high - 0.02, marble, 0.3, 0.004);
    archWindow(c, u, v1, 0, 1, 0.024, L.y + 0.05, aisle - 0.025, marble, 0.3, 0.004);
  }
  // apse with a half-cone roof
  const au = d > 0 ? u1 : u0, ar = Math.min(apse - 0.012, half * 0.72);
  f.cyl(s, au, L.y, vm, ar, aisle - L.y + 0.015, brick, 16);
  f.cyl(s, au, aisle + 0.015, vm, ar + 0.012, 0.014, marble, 16);
  f.cyl(s, au, aisle + 0.029, vm, ar + 0.008, 0.085, tile, 16, 0);
  for (let i = -1; i <= 1; i++) {
    const a = (d > 0 ? 0 : Math.PI) + i * 0.7;
    archWindow(c, au + Math.cos(a) * ar, vm + Math.sin(a) * ar, Math.cos(a), Math.sin(a), 0.017, L.y + 0.05, L.y + 0.11 * c.k, marble, 0.3, 0.004);
  }
  // colonnaded porch along the front
  const nc = Math.max(5, Math.floor((u1 - u0) / 0.085));
  for (let i = 0; i < nc; i++) f.cyl(s, u0 + 0.025 + ((u1 - u0 - 0.05) * i) / (nc - 1), L.y, L.vF - 0.014, 0.012, 0.12, marble, 8, 0.01);
  f.rbox(s, u0 + 0.004, v1 + 0.006, u1 - 0.004, L.vF + 0.004, L.y + 0.12, 0.024, marble);
  door(c, um, v1, L.y, 0.042, 0.09, rgb('#6e4a2e'), 0.012);
  // bronze equestrian on a plinth and litigants in togas
  if (!c.boarded) {
    const su = d > 0 ? u0 + 0.11 : u1 - 0.11, sv = c.hv - 0.1;
    f.box(s, su, L.y, sv, 0.09, 0.055, 0.05, marble);
    horse(c, su, sv, L.y + 0.055, d, rgb('#5d7a62'));
    detail(f, () => f.box(m, su, L.y + 0.101, sv, 0.016, 0.036, 0.012, c.wc(rgb('#5d7a62'))));
    person(c, um - 0.06, L.vF + 0.035, L.y, rgb('#ece6d6'));
    person(c, um + 0.04, L.vF + 0.05, L.y, rgb('#ece6d6'));
    person(c, um + 0.1, L.vF + 0.03, L.y, rgb('#8a2e3a'));
  }
  if (c.on) for (const k of [-1, 1]) f.box(c.e, um + k * 0.085, L.y + 0.08, v1 + 0.016, 0.014, 0.026, 0.012, rgb('#ffb45a'), { e: 2.75 });
  lampPost(f, d > 0 ? L.hw - 0.02 : -L.hw + 0.02, c.hv - 0.06, L.y, 0.1, c.on);
  gardenTrees(c, v0, L.hw, L.y, 5953, true);
}

// Reference: a Chinese county yamen (Pingyao): a red gatehouse with the petition drum, walled forecourt and a magistrate's hall behind. Generic.
function buildYamen(lot: Lot): void {
  const c = mk(lot, 811);
  const { f, s } = c;
  const d = side(c, 5954);
  const L = site(c, rgb('#bdb6a8'), rgb('#98927f'));
  const red = c.col('#a8322a'), grey = c.col('#586470'), trim = c.col('#3d6d5c'), white = c.col('#ece5d4'), brick = c.col('#9aa0a0');
  const w = L.hw;
  const hallD = Math.min(0.22 * c.k, (L.vF - L.vB) * 0.42);
  const hb = L.y + 0.035;
  f.rbox(s, -w * 0.82, L.vB, w * 0.82, L.vB + hallD, L.y, hb - L.y, white);
  const ht = hb + 0.14 * c.k;
  f.rbox(s, -w * 0.72, L.vB + 0.022, w * 0.72, L.vB + hallD - 0.05, hb, ht - hb, red);
  const nc = Math.max(4, Math.round(w * 9));
  for (let i = 0; i < nc; i++) f.cyl(s, -w * 0.72 + (1.44 * w * i) / (nc - 1), hb, L.vB + hallD - 0.02, 0.011, ht - hb, red, 8);
  chineseRoof(c, -w * 0.76, L.vB + 0.022, w * 0.76, L.vB + hallD - 0.014, ht, 0.11 * c.k, grey, trim);
  for (let i = 0; i < nc - 1; i++) pane(c, -w * 0.72 + (1.44 * w * (i + 0.5)) / (nc - 1), L.vB + hallD - 0.05, 0, 1, (w * 0.5) / (nc - 1), hb + 0.03, ht - 0.035, c.col('#d9b56a'), 0.3, 0.004);
  // gatehouse on the street
  const gw = Math.min(0.16 * c.k, w * 0.5), gd = 0.085;
  const gt = L.y + 0.15 * c.k;
  f.rbox(s, -gw, L.vF - gd, gw, L.vF, L.y, gt - L.y, red);
  const up = chineseRoof(c, -gw, L.vF - gd, gw, L.vF, gt, 0.05, grey, trim);
  f.rbox(s, -gw * 0.55, L.vF - gd + 0.012, gw * 0.55, L.vF - 0.012, up - 0.03, 0.08, red);
  chineseRoof(c, -gw * 0.55, L.vF - gd + 0.012, gw * 0.55, L.vF - 0.012, up + 0.05, 0.06, grey, trim);
  f.face(s, 0, L.vF - 0.012, 0, 1, -0.035, 0.035, up + 0.005, up + 0.038, c.col('#23324a'), 0, 0.004);
  f.face(s, 0, L.vF - 0.012, 0, 1, -0.022, 0.022, up + 0.016, up + 0.028, GOLD, 0, 0.007);
  door(c, 0, L.vF, L.y, 0.05, 0.1, rgb('#5e1f1c'), 0.006);
  for (const k of [-1, 1]) door(c, k * gw * 0.66, L.vF, L.y, 0.018, 0.075, rgb('#5e1f1c'), 0.006);
  // courtyard walls with tiled coping
  const wall = (u0: number, v0: number, u1: number, v1: number): void => {
    f.rbox(s, u0, v0, u1, v1, L.y, 0.075, brick);
    f.rbox(s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, L.y + 0.075, 0.016, grey);
  };
  for (const k of [-1, 1]) {
    wall(Math.min(k * gw + k * 0.012, k * w), L.vF - 0.05, Math.max(k * gw + k * 0.012, k * w), L.vF - 0.026);
    wall(Math.min(k * (w - 0.024), k * w), L.vB + hallD + 0.014, Math.max(k * (w - 0.024), k * w), L.vF - 0.062);
  }
  patch(c, -0.04, L.vB + hallD + 0.01, 0.04, L.vF - gd - 0.01, L.y, rgb('#d8d2c2'), 0.006);
  // lions, drum and lanterns
  for (const k of [-1, 1]) lion(c, k * gw * 0.72, L.vF + 0.055, L.y, c.col('#b9bcb8'));
  const du = d * (gw + 0.075), dv = L.vF + 0.04;
  for (const k of [-1, 1]) f.box(s, du + k * 0.034, L.y, dv, 0.01, 0.075, 0.012, c.col('#5c3f2c'));
  f.cyl(s, du, L.y + 0.03, dv, 0.026, 0.045, red, 10);
  f.cyl(s, du, L.y + 0.075, dv, 0.027, 0.006, white, 10);
  if (c.on) for (const k of [-1, 1]) f.dome(c.e, k * gw * 0.36, L.y + 0.094, L.vF + 0.022, 0.018, rgb('#ff7a48'), 8, 3, 1.3, 2.7);
  streetFront(c, L.y, L.hw, ['#2f3f62', '#d6c08a', '#4a4a56']);
  gardenTrees(c, L.vB, L.hw, L.y, 5955);
}

// Reference: American frontier courthouses: clapboard with a tall false front, a balcony porch, a hitching rail and a barred lock-up beside it. Generic.
function buildFrontierCourt(lot: Lot): void {
  const c = mk(lot, 821);
  const { f, s, m } = c;
  const d = side(c, 5956);
  const L = site(c, rgb('#c8a673'), rgb('#a5865a'));
  const board = c.col('#e3d5b4'), trim = c.col('#7a3f2e'), wood = c.col('#9a7048'), roof = c.col('#6f5848'), stone = c.col('#a79a88');
  const jailW = 0.11 * c.k;
  const w = L.hw - jailW - 0.012;
  const u = -d * (jailW + 0.012);
  const v1 = L.vF - 0.05, v0 = Math.max(L.vB, v1 - 0.34 * c.k);
  const mid = L.y + 0.14 * c.k, top = L.y + 0.29 * c.k;
  f.rbox(s, u - w, v0, u + w, v1 - 0.03, L.y, top - L.y, board);
  pitchedRoof(f, u - w, v0, u + w, v1 - 0.03, top, 0.1, roof, { kind: 'gable', ridgeU: false, overhang: 0.018, trim, gableWall: board });
  // stepped false front
  const fr = top + 0.07 * c.k;
  f.rbox(s, u - w - 0.008, v1 - 0.03, u + w + 0.008, v1, L.y, fr - L.y, board);
  f.rbox(s, u - w - 0.02, v1 - 0.038, u + w + 0.02, v1 + 0.008, fr, 0.018, trim);
  f.rbox(s, u - w * 0.55, v1 - 0.03, u + w * 0.55, v1, fr + 0.018, 0.065, board);
  f.rbox(s, u - w * 0.55 - 0.012, v1 - 0.038, u + w * 0.55 + 0.012, v1 + 0.008, fr + 0.083, 0.016, trim);
  f.face(s, u, v1, 0, 1, -w * 0.72, w * 0.72, fr - 0.052, fr - 0.012, trim, 0, 0.004);
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.face(s, u + (i - 2) * w * 0.22, v1, 0, 1, -w * 0.07, w * 0.07, fr - 0.043, fr - 0.021, c.col('#f4e9c8'), 0, 0.007);
    for (let i = 1; i < 11; i++) f.face(s, u, v1, 0, 1, -w, w, L.y + i * 0.022 * c.k, L.y + i * 0.022 * c.k + 0.0025, shade(board, 0.82), 0, 0.003);
  });
  scales(c, u, fr + 0.014, v1);
  for (const t of [-0.58, 0.58]) {
    pane(c, u + t * w, v1, 0, 1, 0.03, mid + 0.035, mid + 0.1, trim, 0.34, 0.007);
    pane(c, u + t * w, v1, 0, 1, 0.034, L.y + 0.035, L.y + 0.1, trim, 0.34, 0.007);
  }
  door(c, u, v1, L.y, 0.034, 0.1, rgb('#5a3424'), 0.01);
  door(c, u, v1, mid + 0.018, 0.026, 0.085, rgb('#5a3424'), 0.01);
  // porch with a balcony
  const pf = v1 + 0.072;
  for (const k of [-1, -0.34, 0.34, 1]) f.box(s, u + k * (w - 0.008), L.y, pf - 0.008, 0.012, mid - L.y, 0.012, wood);
  f.rbox(s, u - w - 0.006, v1 + 0.009, u + w + 0.006, pf, mid, 0.018, wood);
  f.rbox(s, u - w, pf - 0.008, u + w, pf - 0.002, mid + 0.058, 0.008, trim);
  detail(f, () => {
    for (let i = 0; i <= 10; i++) f.box(s, u - w + (2 * w * i) / 10, mid + 0.018, pf - 0.005, 0.006, 0.04, 0.005, trim);
  });
  // stone lock-up with a barred window
  const ju = d * (L.hw - jailW);
  const jt = L.y + 0.12 * c.k;
  f.rbox(s, ju - jailW, v0 + 0.03, ju + jailW, v1 - 0.01, L.y, jt - L.y, stone);
  flatRoof(c, ju - jailW, v0 + 0.03, ju + jailW, v1 - 0.01, jt, shade(stone, 0.85), 0.022, rgb('#776a5a'));
  pane(c, ju, v1 - 0.01, 0, 1, 0.036, L.y + 0.045, L.y + 0.085, shade(stone, 0.7), 0.3, 0.004);
  detail(f, () => {
    for (let i = -2; i <= 2; i++) f.face(s, ju + i * 0.015, v1 - 0.01, 0, 1, -0.0022, 0.0022, L.y + 0.045, L.y + 0.085, rgb('#34383e'), 0, 0.0095);
  });
  // hitching rail and horses
  if (!c.boarded) {
    const hr = c.hv - 0.085;
    for (const k of [-1, 0, 1]) f.box(s, u + k * w * 0.6, L.y, hr, 0.012, 0.045, 0.012, wood);
    f.rbox(s, u - w * 0.62, hr - 0.004, u + w * 0.62, hr + 0.004, L.y + 0.045, 0.008, wood);
    horse(c, u - w * 0.32, hr + 0.035, L.y, 1, rgb('#8a5a36'));
    horse(c, u + w * 0.36, hr + 0.035, L.y, -1, rgb('#3f3530'));
    detail(f, () => f.cyl(m, ju, L.y, v1 + 0.055, 0.024, 0.05, c.wc(rgb('#6a4a32')), 10));
  }
  lampPost(f, -d * (c.hu - 0.06), c.hv - 0.06, L.y, 0.11, c.on);
  person(c, u + 0.05, pf + 0.02, L.y, rgb('#394b63'));
  person(c, ju - d * 0.02, v1 + 0.03, L.y, rgb('#7a6a3a'));
  gardenTrees(c, v0, L.hw, L.y, 5957, true);
}

// Reference: American county courthouses on a town square (Romanesque/Classical, 1880s-1900s): a cross-shaped brick block, central tower, white cupola and statue. Generic.
function buildSquareCourt(lot: Lot): void {
  const c = mk(lot, 823);
  const { f, s, m } = c;
  const L = site(c, rgb('#cfc8b6'), rgb('#aaa390'));
  const brick = c.col('#b25a44'), stone = c.col('#ece2c8'), slate = c.col('#58687c'), copper = c.col('#5f9c84');
  const zc = L.vM;
  const depth = (L.vF - L.vB) / 2 - 0.01;
  const w = Math.min(L.hw, depth * 1.7);
  const aw = w * 0.4;
  patch(c, -c.hu + 0.05, -c.hv + 0.05, c.hu - 0.05, c.hv - 0.05, L.y, rgb('#739f50'), 0.005);
  const y = L.y + 0.005;
  patch(c, -0.06, zc + depth, 0.06, c.hv - 0.052, y, rgb('#d9d2c0'), 0.005);
  const wt = y + 0.2 * c.k;
  f.rbox(s, -w, zc - depth * 0.62, w, zc + depth * 0.62, y, wt - y, brick);
  f.rbox(s, -aw, zc - depth, aw, zc + depth, y, wt - y + 0.004, brick);
  f.rbox(s, -w - 0.006, zc - depth * 0.62 - 0.006, w + 0.006, zc + depth * 0.62 + 0.006, y, 0.045, stone);
  f.rbox(s, -aw - 0.012, zc - depth - 0.008, aw + 0.012, zc + depth + 0.008, y, 0.038, stone);
  pitchedRoof(f, -w, zc - depth * 0.62, w, zc + depth * 0.62, wt, 0.085, slate, { kind: 'hip', overhang: 0.016, trim: stone });
  pitchedRoof(f, -aw, zc - depth, aw, zc + depth, wt + 0.014, 0.1, slate, { kind: 'gable', ridgeU: false, overhang: 0.012, trim: stone, gableWall: stone });
  const nw = Math.max(1, Math.floor((w - aw) / 0.085));
  for (let i = 0; i < nw; i++) for (const k of [-1, 1]) {
    const u = k * (aw + ((w - aw) * (i + 0.5)) / nw);
    archWindow(c, u, zc + depth * 0.62, 0, 1, 0.022, y + 0.06, wt - 0.03, stone, 0.3, 0.008);
  }
  for (const t of [-0.6, 0.6]) archWindow(c, t * aw, zc + depth, 0, 1, 0.024, y + 0.06, wt - 0.028, stone, 0.3, 0.01);
  archDoor(c, 0, zc + depth, y, aw * 0.26, 0.13 * c.k, stone, rgb('#6e452c'));
  for (const k of [-1, 1]) for (const t of [-0.45, 0.45]) archWindow(c, k * w, zc + t * depth * 0.62, k, 0, 0.022, y + 0.06, wt - 0.03, stone, 0.3, 0.008);
  // central tower
  const tw = Math.min(0.11 * c.k, aw * 0.9);
  const th = wt + 0.23 * c.k;
  f.rbox(s, -tw, zc - tw, tw, zc + tw, wt, th - wt, brick);
  f.rbox(s, -tw - 0.014, zc - tw - 0.014, tw + 0.014, zc + tw + 0.014, th, 0.02, stone);
  clockFace(f, 0, zc + tw, 0, 1, th - 0.055, tw * 0.4, c.on);
  clockFace(f, tw, zc, 1, 0, th - 0.055, tw * 0.4, c.on);
  clockFace(f, -tw, zc, -1, 0, th - 0.055, tw * 0.4, c.on);
  const r = tw * 0.8, cb = th + 0.02;
  f.cyl(s, 0, cb, zc, r, 0.025, stone, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.cyl(s, Math.cos(a) * r * 0.82, cb + 0.025, zc + Math.sin(a) * r * 0.82, 0.007, 0.075, stone, 5);
  }
  f.cyl(s, 0, cb + 0.1, zc, r, 0.016, stone, 8);
  f.dome(s, 0, cb + 0.116, zc, r * 0.82, copper, 8, 4, 1.15);
  const tip = cb + 0.11 + r * 0.95;
  f.cyl(s, 0, tip, zc, 0.01, 0.02, stone, 6);
  f.box(m, 0, tip + 0.02, zc, 0.014, 0.038, 0.01, GOLD);
  f.box(m, 0, tip + 0.058, zc, 0.011, 0.012, 0.009, GOLD);
  f.box(m, 0.014, tip + 0.046, zc, 0.022, 0.006, 0.006, GOLD);
  if (!c.boarded) {
    flagPole(f, c.hu - 0.16, c.hv - 0.1, y, 0.25, c.lot.civCol);
    f.box(s, -c.hu + 0.14, y, c.hv - 0.1, 0.04, 0.05, 0.04, stone);
    detail(f, () => {
      f.cyl(m, -c.hu + 0.14, y + 0.05, c.hv - 0.1, 0.008, 0.055, c.wc(rgb('#4f7a66')), 6, 0.006);
      f.box(s, -c.hu + 0.14, y + 0.105, c.hv - 0.1, 0.012, 0.014, 0.012, c.wc(rgb('#4f7a66')));
    });
  }
  streetFront(c, y, w * 0.7, ['#3a4f7a', '#8a4a3a', '#5a6a4a']);
  gardenTrees(c, zc - depth, w, y, 5958);
}

// Reference: the Old Bailey (Central Criminal Court, London, 1907): a rusticated stone block and a great dome carrying a gilded figure of Justice. Simplified.
function buildCriminalDome(lot: Lot): void {
  const c = mk(lot, 827);
  const { f, s, m } = c;
  const L = site(c, rgb('#c9c4b8'), rgb('#a39e92'));
  const port = c.col('#e6dfcc'), rust = c.col('#c3b9a2'), lead = c.col('#7d8d98'), trim = c.col('#f5f0e0');
  const w = L.hw;
  const vB = Math.max(L.vB, L.vF - 0.6 - (c.hv - 0.5) * 0.4);
  const zc = (vB + L.vF) / 2;
  const base = L.y + 0.1 * c.k, top = base + 0.16 * c.k;
  f.rbox(s, -w, vB, w, L.vF - 0.014, L.y, base - L.y, rust);
  detail(f, () => {
    for (let i = 1; i < 4; i++) f.face(s, 0, L.vF - 0.014, 0, 1, -w, w, L.y + (i * (base - L.y)) / 4, L.y + (i * (base - L.y)) / 4 + 0.004, shade(rust, 0.78), 0, 0.003);
  });
  f.rbox(s, -w + 0.008, vB + 0.008, w - 0.008, L.vF - 0.022, base, top - base, port);
  f.rbox(s, -w - 0.008, vB - 0.008, w + 0.008, L.vF - 0.006, top, 0.022, trim);
  flatRoof(c, -w, vB, w, L.vF - 0.014, top + 0.022, trim, 0.026, rgb('#8d9298'));
  const n = Math.max(2, Math.floor((w - 0.17) / 0.085) + 1);
  for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
    const u = k * (0.17 + ((w - 0.22) * i) / Math.max(1, n - 1));
    archWindow(c, u, L.vF - 0.022, 0, 1, 0.022, base + 0.022, top - 0.024, rust, 0.3, 0.006);
    pane(c, u, L.vF - 0.014, 0, 1, 0.018, L.y + 0.03, base - 0.022, trim, 0.3, 0.007);
  }
  // central frontispiece with segmental pediment
  const fw = 0.13;
  f.rbox(s, -fw, L.vF - 0.08, fw, L.vF + 0.008, L.y, top - L.y + 0.05, port);
  f.barrelV(s, -fw - 0.012, fw + 0.012, L.vF - 0.08, L.vF + 0.016, top + 0.05, 0.065, trim, 12, 0, rust);
  for (const u of [-0.095, -0.055, 0.055, 0.095]) f.cyl(s, u, base, L.vF + 0.022, 0.011, top - base, trim, 8);
  f.rbox(s, -fw, L.vF + 0.009, fw, L.vF + 0.038, top + 0.024, 0.024, trim);
  archDoor(c, 0, L.vF + 0.008, L.y, 0.042, base - L.y + 0.03, trim, rgb('#4a3a30'));
  scales(c, 0, top - 0.055, L.vF + 0.014);
  // dome and gilded Justice
  const r = Math.min(0.17 * c.k, (L.vF - vB) * 0.34);
  const d0 = top + 0.026, dz = Math.min(zc, L.vF - 0.1 - r);
  f.cyl(s, 0, d0, dz, r, 0.13 * c.k, port, 16);
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    f.cyl(s, Math.cos(a) * r * 1.06, d0 + 0.03, dz + Math.sin(a) * r * 1.06, 0.009, 0.13 * c.k - 0.035, trim, 5);
  }
  ringWindows(c, 0, dz, r, 16, d0 + 0.045, d0 + 0.11 * c.k, 0.4, 2, rust);
  const d1 = d0 + 0.13 * c.k;
  f.cyl(s, 0, d1, dz, r * 1.14, 0.018, trim, 16);
  f.dome(s, 0, d1 + 0.018, dz, r, lead, 16, 6, 1.1);
  const lt = d1 + 0.01 + r * 1.1;
  f.cyl(s, 0, lt, dz, 0.035, 0.055, trim, 8);
  f.dome(m, 0, lt + 0.055, dz, 0.022, GOLD, 8, 3, 1);
  const jy = lt + 0.075;
  f.cyl(m, 0, jy, dz, 0.018, 0.055, GOLD, 8, 0.007);
  f.box(m, 0, jy + 0.055, dz, 0.012, 0.016, 0.012, GOLD);
  f.box(m, 0, jy + 0.044, dz, 0.082, 0.007, 0.007, GOLD);
  f.box(m, -0.043, jy + 0.022, dz, 0.014, 0.022, 0.008, GOLD);
  f.box(m, 0.043, jy + 0.044, dz, 0.005, 0.064, 0.005, GOLD);
  if (!c.boarded) for (const k of [-1, 1]) lampPost(f, k * 0.14, L.vF + 0.055, L.y, 0.09, c.on);
  streetFront(c, L.y, L.hw, ['#20242c', '#e8e2d4', '#20242c', '#8a3a44']);
  gardenTrees(c, vB, w, L.y, 5959);
}

// Reference: Le Corbusier's Chandigarh High Court (1955): a vaulted concrete parasol roof on tall piers, deep sun-breaker grid and painted entrance pylons. Simplified.
function buildParasolCourt(lot: Lot): void {
  const c = mk(lot, 829);
  const { f, s, g, on } = c;
  const d = side(c, 5960);
  const L = site(c, rgb('#c9b9a0'), rgb('#a6967c'));
  const conc = c.col('#b9b1a2'), concL = c.col('#d2cabb'), concD = c.col('#918a7d');
  const w = L.hw;
  const v1 = L.vF - 0.04, v0 = Math.max(L.vB, v1 - 0.45 - (c.hv - 0.5) * 0.4);
  const bl = v1 - 0.09;
  const top = L.y + 0.27 * c.k;
  f.rbox(s, -w + 0.03, v0 + 0.03, w - 0.03, bl, L.y, top - L.y, concD);
  // brise-soleil egg crate
  const cols = Math.max(6, Math.round(w * 14)), rows = 3;
  const bw = (2 * w - 0.06) / cols, rh = (top - L.y - 0.02) / rows;
  const gl = dayGlassTint(TEAL, COOL_LIT, on, 0.14);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    f.face(g, -w + 0.03 + bw * (i + 0.5), bl, 0, 1, -bw * 0.4, bw * 0.4, L.y + 0.012 + rh * j, L.y + rh * (j + 1), gl, on ? NIGHT : 0, 0.004);
  }
  for (let i = 0; i <= cols; i++) f.box(s, -w + 0.03 + bw * i, L.y, bl + 0.018, 0.008, top - L.y - 0.008, 0.034, concL);
  for (let j = 1; j <= rows; j++) f.rbox(s, -w + 0.034, bl + 0.004, w - 0.034, bl + 0.03, L.y + rh * j - 0.002, 0.008, concL);
  // three tall painted pylons at the portal
  const pu = d * w * 0.3, roofY = top + 0.075 * c.k;
  const hues = ['#c4432f', '#d8a62c', '#3f7a4e'];
  hues.forEach((hex, i) => {
    f.box(s, pu + (i - 1) * 0.085, L.y, v1 - 0.022, 0.03, roofY - L.y - 0.008, 0.085, c.col(hex), { top: conc });
  });
  door(c, pu - 0.042, bl, L.y + 0.008, 0.024, 0.09, rgb('#2f4a6a'), 0.04);
  door(c, pu + 0.042, bl, L.y + 0.008, 0.024, 0.09, rgb('#2f4a6a'), 0.04);
  // end fins carrying the parasol
  for (const k of [-1, 1]) {
    f.rbox(s, k * w - 0.028 * (k > 0 ? 1 : 0), v0, k * w + 0.028 * (k < 0 ? 1 : 0), v1, L.y, roofY - L.y - 0.008, conc);
  }
  // row of scalloped vaults
  const nv = Math.max(3, Math.round(w * 5));
  const vw = (2 * w + 0.03) / nv;
  for (let i = 0; i < nv; i++) {
    const a = -w - 0.015 + vw * i;
    f.barrelV(s, a, a + vw, v0 - 0.02, v1 + 0.028, roofY, 0.055 * c.k, i % 2 ? conc : concL, 8, 0, concD);
  }
  f.rbox(s, -w - 0.022, v0 - 0.026, w + 0.022, v1 + 0.034, roofY - 0.02, 0.02, concL);
  // office windows in the end walls, and lamps on the entrance pylons
  const ns = Math.max(3, Math.floor((v1 - v0) / 0.11));
  for (const k of [-1, 1]) for (let i = 0; i < ns; i++) for (let j = 0; j < 3; j++) {
    const y0 = L.y + 0.04 + j * ((top - L.y - 0.05) / 3);
    pane(c, k * w, v0 + ((v1 - v0) * (i + 0.5)) / ns, k, 0, ((v1 - v0) / ns) * 0.28, y0, y0 + 0.038 * c.k, concL, NIGHT, 0.004);
  }
  for (let i = 0; i < 3; i++) lantern(c, pu + (i - 1) * 0.085, L.y + 0.1, v1 + 0.027);
  // reflecting tank and ramp
  const tu = -d * w * 0.55;
  f.rbox(s, tu - w * 0.34, v1 + 0.034, tu + w * 0.34, c.hv - 0.09, L.y, 0.012, conc);
  f.rbox(g, tu - w * 0.34 + 0.012, v1 + 0.046, tu + w * 0.34 - 0.012, c.hv - 0.102, L.y + 0.012, 0.002, rgb('#4f93ad'));
  if (on) f.rbox(c.e, tu - 0.05, v1 + 0.064, tu + 0.05, v1 + 0.072, L.y + 0.014, 0.002, rgb('#bfe6ff'), { e: 2.6 });
  streetFront(c, L.y, L.hw, ['#e9e3d4', '#2c2f38', '#c2703a']);
  gardenTrees(c, v0, w, L.y, 5961);
}

// Reference: mid-century justice towers: a slender slab of courtrooms over a two-storey public podium (e.g. US federal centres of the 1960s-70s). Generic.
function buildJusticeTower(lot: Lot): void {
  const c = mk(lot, 839);
  const { f, s, m, on } = c;
  const d = side(c, 5962);
  const L = site(c, rgb('#d3d0c8'), rgb('#aeaba2'));
  const stone = c.col('#d9d2c2'), bronze = c.col('#8a6f4a'), dark = c.col('#55606c'), white = c.col('#eeeae0');
  const w = L.hw;
  const pod = L.y + 0.13 * c.k;
  f.rbox(s, -w, L.vB, w, L.vF - 0.05, L.y, pod - L.y, stone);
  glassWall(c, 0, L.vF - 0.05, 0, 1, -w + 0.02, w - 0.02, L.y + 0.012, pod - 0.02, Math.max(5, Math.round(w * 12)), 1, bronze, 0.2, GLASS, WARM_LIT);
  flatRoof(c, -w, L.vB, w, L.vF - 0.05, pod, white, 0.018);
  const tw = w * 0.45, tu = d * (w - tw - 0.02);
  const tv0 = L.vB + 0.035, tv1 = Math.min(L.vF - 0.12, tv0 + 0.26 * c.k);
  const th = pod + 0.6 * c.k;
  f.rbox(s, tu - tw, tv0, tu + tw, tv1, pod, th - pod, dark);
  const floors = Math.max(8, Math.round((th - pod) / 0.06));
  glassWall(c, tu, tv1, 0, 1, -tw + 0.008, tw - 0.008, pod + 0.03, th - 0.02, Math.max(4, Math.round(tw * 22)), floors, bronze, 0.18);
  glassWall(c, tu, tv0, 0, -1, -tw + 0.008, tw - 0.008, pod + 0.03, th - 0.02, Math.max(4, Math.round(tw * 22)), floors, bronze, 0.18);
  const half = (tv1 - tv0) / 2;
  for (const k of [-1, 1]) {
    f.rbox(s, tu + k * tw - 0.008 * (k > 0 ? 0 : 1), tv0 - 0.01, tu + k * tw + 0.008 * (k > 0 ? 1 : 0), tv0 + half * 0.7, pod, th - pod + 0.03, stone);
    f.rbox(s, tu + k * tw - 0.008 * (k > 0 ? 0 : 1), tv1 - half * 0.7, tu + k * tw + 0.008 * (k > 0 ? 1 : 0), tv1 + 0.01, pod, th - pod + 0.03, stone);
    glassWall(c, tu + k * tw, (tv0 + tv1) / 2, k, 0, -half * 0.28, half * 0.28, pod + 0.03, th - 0.02, 2, floors, bronze, 0.18);
  }
  flatRoof(c, tu - tw + 0.012, tv0, tu + tw - 0.012, tv1, th, white, 0.026);
  roofPlant(c, tu - tw * 0.3, (tv0 + tv1) / 2, th + 0.0035, tw * 0.7, half, stone);
  f.cyl(m, tu + tw * 0.45, th, (tv0 + tv1) / 2, 0.004, 0.13, c.wc(IRON), 6);
  // low courtroom block with skylights
  const cu = -d * (w * 0.5);
  f.rbox(s, cu - w * 0.38, L.vB + 0.04, cu + w * 0.38, L.vF - 0.12, pod + 0.0035, 0.075, stone);
  flatRoof(c, cu - w * 0.38, L.vB + 0.04, cu + w * 0.38, L.vF - 0.12, pod + 0.0785, bronze, 0.016);
  roofPlant(c, cu, L.vB + 0.12, pod + 0.082, w * 0.3, 0.07, white);
  // blade canopy and seal
  f.rbox(s, -0.17, L.vF - 0.05, 0.17, L.vF + 0.05, pod - 0.038, 0.016, white);
  for (const k of [-1, 1]) f.box(m, k * 0.15, L.y, L.vF + 0.038, 0.01, pod - 0.038 - L.y, 0.01, bronze);
  door(c, 0, L.vF - 0.05, L.y, 0.05, 0.075, rgb('#3f4a56'), 0.011);
  if (on) f.face(c.e, 0, L.vF + 0.05, 0, 1, -0.12, 0.12, pod - 0.034, pod - 0.026, WARM, 2.7, 0.003);
  f.rbox(s, -w * 0.85, c.hv - 0.11, -w * 0.45, c.hv - 0.07, L.y, 0.05, stone);
  scales(c, -w * 0.65, L.y + 0.05, c.hv - 0.095);
  if (!c.boarded) flagPole(f, w - 0.03, c.hv - 0.09, L.y, 0.26, c.lot.civCol);
  streetFront(c, L.y, L.hw, ['#2c3244', '#7a2f36', '#d0c8b6']);
  gardenTrees(c, L.vB, w, L.y, 5963);
}

// Reference: Supreme Court of Singapore (Foster + Partners, 2005): stone-clad blocks topped by a floating disc. Simplified.
function buildDiscCourt(lot: Lot): void {
  const c = mk(lot, 853);
  const { f, s, g, m, on } = c;
  const L = site(c, rgb('#d9d8d2'), rgb('#b0afa8'));
  const stone = c.col('#e7e2d4'), steel = c.col('#b5bec6'), steelD = c.col('#7f8a94');
  const w = L.hw;
  const v1 = L.vF - 0.04, v0 = Math.max(L.vB, v1 - 0.46 - (c.hv - 0.5) * 0.4);
  const zc = (v0 + v1) / 2;
  const top = L.y + 0.29 * c.k;
  const gap = 0.07;
  for (const k of [-1, 1]) {
    const u0 = k < 0 ? -w : gap, u1 = k < 0 ? -gap : w;
    f.rbox(s, u0, v0, u1, v1, L.y, top - L.y, stone);
    const bays = Math.max(3, Math.round((u1 - u0) * 12));
    for (let i = 0; i < bays; i++) pane(c, u0 + ((u1 - u0) * (i + 0.5)) / bays, v1, 0, 1, ((u1 - u0) / bays) * 0.2, L.y + 0.03, top - 0.035, steel, 0.22, 0.004);
    const sb = Math.max(3, Math.round((v1 - v0) * 10));
    for (let i = 0; i < sb; i++) pane(c, k * w, v0 + ((v1 - v0) * (i + 0.5)) / sb, k, 0, ((v1 - v0) / sb) * 0.2, L.y + 0.03, top - 0.035, steel, 0.22, 0.004);
    flatRoof(c, u0, v0, u1, v1, top, steel, 0.018);
  }
  f.rbox(s, -gap, v0 + 0.05, gap, v1 - 0.05, L.y, top - L.y - 0.02, steelD);
  glassWall(c, 0, v1 - 0.05, 0, 1, -gap + 0.006, gap - 0.006, L.y + 0.1, top - 0.03, 3, 5, steel, 0.22, GLASS, WARM_LIT);
  // stem and floating disc
  const dy = top + 0.12 * c.k;
  const r = Math.min(0.25 * c.k, (v1 - v0) * 0.56, w * 0.62);
  const dz = zc;
  f.cyl(s, 0, L.y + 0.02, dz, 0.05, dy - L.y - 0.02, steelD, 12);
  f.cyl(s, 0, dy, dz, r * 0.62, 0.035, steel, 24, r);
  f.cyl(g, 0, dy + 0.035, dz, r * 0.96, 0.045, dayGlassTint(TEAL, COOL_LIT, on, 0.14), 24, r * 0.96, undefined, on ? 0.22 : 0);
  f.cyl(s, 0, dy + 0.08, dz, r, 0.014, c.col('#eef1f3'), 24);
  f.cyl(s, 0, dy + 0.094, dz, r * 0.92, 0.04, steel, 24, r * 0.36);
  f.cyl(s, 0, dy + 0.134, dz, r * 0.36, 0.01, c.col('#eef1f3'), 16);
  f.cyl(m, 0, dy + 0.144, dz, 0.004, 0.07, steelD, 4, 0.001);
  if (on) for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    f.box(c.e, Math.cos(a) * (r - 0.012), dy + 0.096, dz + Math.sin(a) * (r - 0.012), 0.012, 0.008, 0.012, rgb('#d6ecff'), { e: 2.7 });
  }
  door(c, 0, v1 - 0.05, L.y + 0.004, 0.05, 0.08, rgb('#3f5468'), 0.011);
  f.rbox(s, -gap - 0.03, v1 - 0.05, gap + 0.03, v1 + 0.03, L.y + 0.09, 0.01, steel);
  for (let i = 0; i < 3; i++) f.rbox(s, -0.14 + i * 0.012, v1 + 0.002, 0.14 - i * 0.012, v1 + 0.066 - i * 0.02, L.y + i * 0.01, 0.01, i % 2 ? stone : steel);
  if (!c.boarded) flagPole(f, -w + 0.04, c.hv - 0.09, L.y, 0.26, c.lot.civCol);
  streetFront(c, L.y, L.hw, ['#1f2a40', '#b8433c', '#e6e2d8']);
  gardenTrees(c, v0, w, L.y, 5964);
}

// Reference: Bordeaux law courts (Richard Rogers, 1998): timber-clad pod courtrooms beside a glazed office wing under an undulating roof. Simplified.
function buildPodCourts(lot: Lot): void {
  const c = mk(lot, 857);
  const { f, s, m, on } = c;
  const L = site(c, rgb('#cdc9bf'), rgb('#a7a398'));
  const cedar = c.col('#b9814e'), cedarD = c.col('#8d5e38'), steel = c.col('#9fabb5'), zinc = c.col('#b9c4cc'), plinthCol = c.col('#8e9298');
  const w = L.hw;
  const back = L.vB + Math.min(0.2 * c.k, (L.vF - L.vB) * 0.36);
  const wingTop = L.y + 0.24 * c.k;
  // glazed office wing behind, with a wave roof
  f.rbox(s, -w + 0.02, L.vB + 0.015, w - 0.02, back, L.y, wingTop - L.y, steel);
  glassWall(c, 0, back, 0, 1, -w + 0.035, w - 0.035, L.y + 0.02, wingTop - 0.016, Math.max(6, Math.round(w * 16)), 4, steel, 0.18);
  const n = Math.max(12, Math.round(w * 30));
  const wave = (i: number): number => wingTop + 0.038 + 0.028 * Math.sin((i / n) * Math.PI * 5);
  for (let i = 0; i < n; i++) {
    const u0 = -w - 0.008 + ((2 * w + 0.016) * i) / n, u1 = -w - 0.008 + ((2 * w + 0.016) * (i + 1)) / n;
    f.quad(s, [u0, wave(i), back + 0.03], [u1, wave(i + 1), back + 0.03], [u1, wave(i + 1), L.vB], [u0, wave(i), L.vB], i % 2 ? zinc : shade(zinc, 0.93));
    f.quad(s, [u0, wave(i) - 0.014, back + 0.03], [u1, wave(i + 1) - 0.014, back + 0.03], [u1, wave(i + 1), back + 0.03], [u0, wave(i), back + 0.03], plinthCol);
  }
  detail(f, () => {
    for (let i = 0; i <= 6; i++) f.box(m, -w + 0.03 + ((2 * w - 0.06) * i) / 6, wingTop, back - 0.02, 0.008, wave((i * n) / 6) - wingTop - 0.004, 0.008, steel);
  });
  // timber pods on stilts
  const count = c.hu >= 1.25 ? 4 : 3;
  const r = Math.min((w / count) * 0.86, (L.vF - back - 0.05) / 2, 0.2);
  const zc = back + 0.035 + r;
  for (let i = 0; i < count; i++) {
    const u = -w + (w / count) * (2 * i + 1);
    const h = (0.25 + (i % 2) * 0.07) * c.k;
    const y0 = L.y + 0.06;
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + Math.PI / 4;
      f.box(m, u + Math.cos(a) * r * 0.5, L.y, zc + Math.sin(a) * r * 0.5, 0.014, y0 - L.y, 0.014, c.wc(IRON));
    }
    // barrel-shaped pod: belly then taper
    f.cyl(s, u, y0, zc, r * 0.7, h * 0.42, cedar, 14, r);
    f.cyl(s, u, y0 + h * 0.42, zc, r, h * 0.58, cedar, 14, r * 0.42);
    f.cyl(s, u, y0 + h * 0.42 - 0.005, zc, r + 0.004, 0.01, cedarD, 14);
    f.cyl(s, u, y0 + h, zc, r * 0.46, 0.014, zinc, 14);
    f.cyl(c.g, u, y0 + h + 0.014, zc, r * 0.26, 0.022, dayGlassTint(GLASS, WARM_LIT, on, 0.14), 10, r * 0.26, undefined, on ? 0.4 : 0);
    f.cyl(s, u, y0 + h + 0.036, zc, r * 0.32, 0.008, zinc, 10);
  }
  if (on) for (let i = 0; i < count; i++) f.box(c.e, -w + (w / count) * (2 * i + 1), L.y, zc, 0.04, 0.008, 0.04, rgb('#ffd9a0'), { e: 2.75 });
  // entrance bridge, pool and public
  f.rbox(s, -0.06, L.vF - 0.01, 0.06, c.hv - 0.09, L.y, 0.012, plinthCol);
  for (const k of [-1, 1]) {
    const a = Math.min(k * 0.08, k * w), b = Math.max(k * 0.08, k * w);
    f.rbox(c.g, a, L.vF + 0.008, b, c.hv - 0.105, L.y, 0.005, rgb('#4f93ad'));
  }
  if (on) for (const k of [-1, 1]) f.box(c.e, k * 0.07, L.y + 0.012, L.vF + 0.04, 0.012, 0.012, 0.012, LAMP, { e: 2.75 });
  streetFront(c, L.y, L.hw, ['#25304a', '#c25a3c', '#dcd6c8', '#4a7a66']);
  gardenTrees(c, L.vB, w, L.y, 5965);
}

/* -------------------------------------------------------------------------------------------- */
/* POST OFFICES                                                                                  */
/* -------------------------------------------------------------------------------------------- */

/** Pillar postbox. */
function postBox(c: C, u: number, v: number, y: number, hex = '#c2362a'): void {
  const { f, s } = c;
  const col = c.col(hex);
  f.cyl(s, u, y, v, 0.014, 0.046, col, 8);
  f.cyl(s, u, y + 0.046, v, 0.017, 0.006, shade(col, 0.75), 8);
  f.dome(s, u, y + 0.052, v, 0.014, col, 8, 2, 0.6);
  detail(f, () => f.box(s, u, y + 0.03, v + 0.0135, 0.014, 0.004, 0.003, rgb('#22262c')));
}

/** Envelope emblem standing proud of a +v wall plane. */
function envelope(c: C, u: number, v: number, y: number, hw: number, h: number): void {
  const { f, s } = c;
  const paper = c.col('#f6f2e4'), line = c.col('#b8382c');
  f.face(s, u, v, 0, 1, -hw, hw, y, y + h, paper, 0, 0.005);
  const z = v + 0.008;
  f.quad(s, [u - hw, y + h - 0.005, z], [u - hw, y + h, z], [u, y + h * 0.5, z], [u, y + h * 0.5 - 0.005, z], line);
  f.quad(s, [u, y + h * 0.5 - 0.005, z + 0.0006], [u, y + h * 0.5, z + 0.0006], [u + hw, y + h, z + 0.0006], [u + hw, y + h - 0.005, z + 0.0006], line);
}

/** Small mail van pointing along +u (dir 1) or -u (dir -1). */
function mailVan(c: C, u: number, v: number, y: number, dir: 1 | -1, hex = '#c2362a'): void {
  const { f, s, g } = c;
  if (c.boarded) return;
  detail(f, () => {
    const body = c.col(hex);
    f.box(s, u, y + 0.008, v, 0.075, 0.038, 0.042, body);
    f.box(s, u + dir * 0.0475, y + 0.008, v, 0.026, 0.026, 0.04, shade(body, 0.9));
    f.box(g, u + dir * 0.05, y + 0.034, v, 0.018, 0.012, 0.036, GLASS);
    f.face(s, u, v + 0.021, 0, 1, -0.036, 0.036, y + 0.02, y + 0.028, c.col('#f2d24a'), 0, 0.002);
    for (const du of [-0.026, 0.034]) for (const dv of [-0.018, 0.018]) f.box(s, u + du, y, v + dv, 0.015, 0.012, 0.007, rgb('#33373d'));
  });
}

/** Sack of mail. */
function sack(c: C, u: number, v: number, y: number, hex = '#b7a074'): void {
  const { f, s } = c;
  f.cyl(s, u, y, v, 0.015, 0.024, c.col(hex), 8, 0.011);
  f.cyl(s, u, y + 0.024, v, 0.005, 0.01, c.col('#8a754e'), 6, 0.008);
}

// Reference: English coaching-inn post houses: timber framing over a carriage arch, a post-horn sign and a mail coach. Generic.
function buildPostHouse(lot: Lot): void {
  const c = mk(lot, 901);
  const { f, s, m } = c;
  const d = side(c, 5970);
  const L = site(c, rgb('#b3a489'), rgb('#8f8269'));
  const plaster = c.col('#efe2c2'), beam = c.col('#4f3626'), brick = c.col('#a8563c'), thatch = c.col('#b8904e'), green = c.col('#2f5c44');
  const w = L.hw;
  const v1 = L.vF - 0.045, v0 = Math.max(L.vB, v1 - 0.32 * c.k);
  const g1 = L.y + 0.12 * c.k, top = g1 + 0.014 + 0.11 * c.k;
  const au = d * w * 0.42, ah = 0.075 * c.k;
  f.rbox(s, -w, v0, au - ah, v1 - 0.012, L.y, g1 - L.y, brick);
  f.rbox(s, au + ah, v0, w, v1 - 0.012, L.y, g1 - L.y, brick);
  f.rbox(s, -w - 0.006, v0 - 0.006, w + 0.006, v1 + 0.012, g1, 0.016, beam);
  f.rbox(s, -w, v0, w, v1 + 0.006, g1 + 0.016, top - g1 - 0.016, plaster);
  const n = Math.max(6, Math.round(w * 14));
  for (let i = 0; i <= n; i++) f.face(s, -w + (2 * w * i) / n, v1 + 0.006, 0, 1, -0.0045, 0.0045, g1 + 0.016, top, beam, 0, 0.003);
  for (let i = 0; i < n; i += 2) {
    const u = -w + (2 * w * (i + 0.5)) / n;
    pane(c, u, v1 + 0.006, 0, 1, (w / n) * 0.6, g1 + 0.045, top - 0.026, beam, 0.34, 0.009);
  }
  const nw = Math.max(1, Math.round((w * 1.2) / 0.14));
  for (let i = 0; i < nw * 3; i++) {
    const u = -w + 0.07 + ((2 * w - 0.14) * i) / Math.max(1, nw * 3 - 1);
    if (Math.abs(u - au) > ah + 0.04 && Math.abs(u + d * w * 0.3) > 0.065 && Math.abs(u) < w - 0.05) pane(c, u, v1 - 0.012, 0, 1, 0.022, L.y + 0.035, g1 - 0.028, beam, 0.34, 0.005);
  }
  pitchedRoof(f, -w, v0, w, v1 + 0.006, top, 0.15 * c.k, thatch, { kind: 'gable', overhang: 0.03, trim: beam, gableWall: plaster });
  const chu = -d * w * 0.55, chv = (v0 + v1) / 2 - 0.03;
  f.box(s, chu, top, chv, 0.05, 0.21 * c.k, 0.05, brick);
  f.box(s, chu, top + 0.21 * c.k, chv, 0.064, 0.012, 0.064, beam);
  // carriage arch posts and door
  for (const k of [-1, 1]) f.box(s, au + k * (ah - 0.008), L.y, v1 - 0.01, 0.018, g1 - L.y, 0.022, beam);
  door(c, -d * w * 0.3, v1 - 0.012, L.y, 0.03, g1 - L.y - 0.03, green, 0.008);
  // hanging post-horn sign
  const su = -d * (w - 0.035), sv = L.vF + 0.035;
  f.box(s, su, L.y, sv, 0.014, 0.21 * c.k, 0.014, beam);
  f.box(s, su + d * 0.032, L.y + 0.2 * c.k - 0.004, sv, 0.066, 0.01, 0.01, beam);
  f.box(s, su + d * 0.038, L.y + 0.2 * c.k - 0.064, sv, 0.052, 0.052, 0.008, green);
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(m, su + d * 0.038 + Math.cos(a) * 0.014, L.y + 0.2 * c.k - 0.04 + Math.sin(a) * 0.012, sv + 0.0062, 0.007, 0.007, 0.003, GOLD);
    }
  });
  // mail coach and pair
  if (!c.boarded) {
    const cu = d * w * 0.15, cv = c.hv - 0.085;
    f.box(s, cu, L.y + 0.03, cv, 0.085, 0.05, 0.048, c.col('#8e2f28'));
    f.box(s, cu, L.y + 0.08, cv, 0.095, 0.01, 0.054, c.col('#2c2420'));
    detail(f, () => {
      for (const du of [-0.034, 0.034]) for (const k of [-1, 1]) f.cyl(s, cu + du, L.y, cv + k * 0.029, 0.02, 0.012, c.col('#3f2f22'), 8);
      for (const du of [-0.034, 0.034]) f.box(s, cu + du, L.y + 0.012, cv, 0.008, 0.018, 0.066, c.col('#3f2f22'));
      for (const k of [-1, 1]) f.face(s, cu, cv + k * 0.024, 0, k, -0.02, 0.02, L.y + 0.048, L.y + 0.07, c.col('#e9d9a8'), 0, 0.002);
      sack(c, cu - 0.018, cv, L.y + 0.09);
      sack(c, cu + 0.022, cv, L.y + 0.09, '#9d8a62');
    });
    horse(c, cu + d * 0.11, cv - 0.018, L.y, d, rgb('#7d4e2e'));
    horse(c, cu + d * 0.11, cv + 0.018, L.y, d, rgb('#4a3a30'));
  }
  if (c.on) for (const k of [-1, 1]) f.box(c.e, au + k * (ah + 0.025), L.y + 0.08, v1 - 0.002, 0.016, 0.024, 0.014, WARM, { e: 2.75 });
  lampPost(f, -d * (c.hu - 0.06), c.hv - 0.17, L.y, 0.1, c.on);
  person(c, au - 0.02, v1 + 0.04, L.y, rgb('#8a2f2a'));
  person(c, -d * w * 0.3 + 0.05, v1 + 0.04, L.y, rgb('#4a5a78'));
  gardenTrees(c, v0, w, L.y, 5971);
}

// Reference: Pony Express relay stations (1860-61): a squared-log cabin, an open stable and a corral with a fresh horse waiting. Generic.
function buildPonyRelay(lot: Lot): void {
  const c = mk(lot, 907);
  const { f, s, m } = c;
  const d = side(c, 5972);
  const L = site(c, rgb('#c49a68'), rgb('#a37c4e'));
  const log = c.col('#8c5c38'), chink = c.col('#c9b492'), shake = c.col('#6d5a4a'), post = c.col('#6a4a30'), stone = c.col('#998d7c');
  const w = L.hw;
  const cw = w * 0.5, cu = -d * (w - cw);
  const v1 = L.vB + Math.min(0.34 * c.k, (L.vF - L.vB) * 0.66), v0 = L.vB + 0.02;
  const top = L.y + 0.14 * c.k;
  f.rbox(s, cu - cw, v0, cu + cw, v1, L.y, top - L.y, log);
  for (let i = 1; i < 6; i++) f.face(s, cu, v1, 0, 1, -cw, cw, L.y + (i * (top - L.y)) / 6, L.y + (i * (top - L.y)) / 6 + 0.005, chink, 0, 0.003);
  detail(f, () => {
    for (let i = 0; i < 6; i++) for (const k of [-1, 1]) f.box(s, cu + k * (cw + 0.01), L.y + (i * (top - L.y)) / 6 + 0.003, v1 - 0.016, 0.02, (top - L.y) / 6 - 0.006, 0.022, shade(log, 0.85));
  });
  pitchedRoof(f, cu - cw, v0, cu + cw, v1, top, 0.11 * c.k, shake, { kind: 'gable', overhang: 0.034, trim: post, gableWall: log });
  door(c, cu, v1, L.y, 0.032, 0.095, rgb('#4f3a28'), 0.008);
  for (const k of [-1, 1]) pane(c, cu + k * cw * 0.6, v1, 0, 1, 0.026, L.y + 0.05, L.y + 0.095, post, 0.34, 0.008);
  // stone chimney
  const chu = cu - d * (cw + 0.012);
  f.box(s, chu, L.y, (v0 + v1) / 2, 0.052, 0.3 * c.k, 0.075, stone);
  f.box(s, chu, L.y + 0.3 * c.k, (v0 + v1) / 2, 0.062, 0.014, 0.085, shade(stone, 0.8));
  // open stable
  const sw = w * 0.46, su = d * (w - sw);
  const st = L.y + 0.115 * c.k;
  f.rbox(s, su - sw, v0, su + sw, v0 + 0.03, L.y, st - L.y, log);
  for (let i = 0; i <= 3; i++) f.box(s, su - sw + 0.012 + ((2 * sw - 0.024) * i) / 3, L.y, v1 - 0.022, 0.018, st - L.y - 0.012, 0.018, post);
  f.quad(s, [su - sw - 0.012, st - 0.012, v1 + 0.012], [su + sw + 0.012, st - 0.012, v1 + 0.012], [su + sw + 0.012, st + 0.06, v0 - 0.008], [su - sw - 0.012, st + 0.06, v0 - 0.008], shake);
  horse(c, su - sw * 0.4, (v0 + v1) / 2, L.y, 1, rgb('#9a6236'));
  horse(c, su + sw * 0.42, (v0 + v1) / 2 + 0.01, L.y, -1, rgb('#d8cfc0'));
  // corral fence, trough, rider and flag
  const fv = L.vF + 0.02;
  const rail = (u0: number, u1: number): void => {
    const n = Math.max(2, Math.round((u1 - u0) / 0.085));
    for (let i = 0; i <= n; i++) f.box(s, u0 + ((u1 - u0) * i) / n, L.y, fv, 0.012, 0.06, 0.012, post);
    for (const hy of [0.026, 0.048]) f.rbox(s, u0, fv - 0.003, u1, fv + 0.003, L.y + hy, 0.007, post);
  };
  rail(Math.min(su - sw, su + sw), Math.max(su - sw, su + sw));
  f.rbox(s, su - 0.06, v1 + 0.045, su + 0.06, v1 + 0.08, L.y, 0.032, post);
  f.rbox(c.g, su - 0.052, v1 + 0.052, su + 0.052, v1 + 0.073, L.y + 0.032, 0.002, rgb('#4f93ad'));
  if (!c.boarded) {
    const ru = cu + d * cw * 0.3, rv = c.hv - 0.11;
    horse(c, ru, rv, L.y, d, rgb('#3f2f26'));
    detail(f, () => {
      f.box(s, ru, L.y + 0.046, rv, 0.022, 0.03, 0.03, c.col('#b8382c'));
      f.box(s, ru, L.y + 0.076, rv, 0.012, 0.012, 0.012, SKIN);
      f.box(s, ru, L.y + 0.088, rv, 0.024, 0.005, 0.022, post);
      f.box(m, ru - d * 0.018, L.y + 0.03, rv + 0.017, 0.026, 0.022, 0.01, c.col('#7a5a34'));
    });
    flagPole(f, cu - d * cw * 0.7, c.hv - 0.09, L.y, 0.24, c.lot.civCol);
    for (let i = 0; i < 3; i++) sack(c, cu - d * cw * 0.1 + i * 0.033, v1 + 0.035, L.y);
  }
  if (c.on) f.box(c.e, cu + d * cw * 0.3, L.y + 0.092, v1 + 0.01, 0.016, 0.022, 0.014, rgb('#ffc76a'), { e: 2.75 });
  lampPost(f, d * (c.hu - 0.06), c.hv - 0.06, L.y, 0.09, c.on);
  gardenTrees(c, v0, w, L.y, 5973, true);
}

// Reference: Persian chapar khaneh relay posts: a walled mud-brick square with round corner towers and a tiled arched portal. Generic.
function buildChaparKhaneh(lot: Lot): void {
  const c = mk(lot, 911);
  const { f, s } = c;
  const L = site(c, rgb('#d8ba86'), rgb('#b89862'));
  const mud = c.col('#c89660'), light = c.col('#e0b880'), tile = c.col('#1f8f9a'), blue = c.col('#27528f');
  const half = Math.min(L.hw, (L.vF - L.vB) / 2);
  const w = L.hw, v0 = L.vB + 0.02, v1 = L.vF - 0.02;
  const th = Math.min(0.11 * c.k, half * 0.55);
  const wall = L.y + 0.13 * c.k;
  f.rbox(s, -w, v0, w, v0 + th + 0.02, L.y, wall - L.y + 0.02, mud);
  for (const k of [-1, 1]) f.rbox(s, Math.min(k * w, k * (w - th)), v0 + th + 0.02, Math.max(k * w, k * (w - th)), v1 - th, L.y, wall - L.y, mud);
  for (const k of [-1, 1]) f.rbox(s, Math.min(k * w, k * 0.075), v1 - th, Math.max(k * w, k * 0.075), v1, L.y, wall - L.y + 0.008, mud);
  patch(c, -w + th, v0 + th + 0.02, w - th, v1 - th, L.y, rgb('#d9c299'), 0.005);
  // vaulted room domes along the back range
  const nd = Math.max(3, Math.round(w * 6));
  for (let i = 0; i < nd; i++) f.dome(s, -w * 0.78 + (1.56 * w * i) / (nd - 1), wall + 0.02, v0 + (th + 0.02) / 2, Math.min(th * 0.45, (w * 0.7) / nd), light, 10, 3, 1);
  for (let i = 0; i < nd; i++) archFace(f, s, -w * 0.78 + (1.56 * w * i) / (nd - 1), v0 + th + 0.02, 0, 1, 0, Math.min(0.035, (w * 0.6) / nd), L.y + 0.005, L.y + 0.095, c.col('#5f432c'), 0, 0.004);
  // corner towers
  for (const ku of [-1, 1]) for (const v of [v0 + 0.045, v1 - 0.045]) {
    const u = ku * (w - 0.045);
    f.cyl(s, u, L.y, v, 0.062, wall - L.y + 0.075, light, 12, 0.05);
    f.cyl(s, u, wall + 0.075, v, 0.058, 0.014, mud, 12);
    f.dome(s, u, wall + 0.089, v, 0.042, light, 10, 3, 1);
    detail(f, () => f.cyl(s, u, wall + 0.03, v, 0.056, 0.008, tile, 12, 0.055));
  }
  // tiled portal
  const pt = L.y + 0.25 * c.k;
  f.rbox(s, -0.11, v1 - th - 0.012, 0.11, v1 + 0.016, L.y, pt - L.y, light);
  f.rbox(s, -0.12, v1 - th - 0.02, 0.12, v1 + 0.024, pt, 0.016, mud);
  f.face(s, 0, v1 + 0.016, 0, 1, -0.092, 0.092, L.y, pt - 0.018, tile, 0, 0.003);
  archFace(f, s, 0, v1 + 0.016, 0, 1, 0, 0.068, L.y, pt - 0.04, blue, 0, 0.0065);
  archDoor(c, 0, v1 + 0.016, L.y, 0.042, (pt - L.y) * 0.6, light, rgb('#4a2f20'));
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.face(s, -0.08 + i * 0.02, v1 + 0.016, 0, 1, -0.005, 0.005, pt - 0.035, pt - 0.025, i % 2 ? GOLD : light, 0, 0.0065);
  });
  for (const k of [-1, 1]) for (let i = 0; i < 2; i++) {
    const u = k * (0.17 + i * 0.12);
    if (Math.abs(u) < w - 0.14) archFace(f, s, u, v1, 0, 1, 0, 0.03, L.y + 0.02, L.y + 0.1, c.col('#9a6a40'), 0, 0.004);
  }
  // wind catcher
  const wu = side(c, 5974) * w * 0.45, wh = wall + 0.2 * c.k;
  f.box(s, wu, wall + 0.015, v0 + (th + 0.02) / 2, 0.072, wh - wall, 0.066, light);
  detail(f, () => {
    for (const du of [-0.018, 0, 0.018]) f.face(s, wu + du, v0 + (th + 0.02) / 2 + 0.033, 0, 1, -0.005, 0.005, wh - 0.06, wh - 0.008, c.col('#5f432c'), 0, 0.003);
  });
  f.box(s, wu, wh + 0.015, v0 + (th + 0.02) / 2, 0.086, 0.012, 0.08, mud);
  // camels at the gate and lamps
  if (!c.boarded) {
    for (const k of [-1, 1]) {
      const u = k * Math.min(w * 0.6, c.hu - 0.16), v = c.hv - 0.1;
      const hide = c.col('#b98a52');
      detail(f, () => {
        for (const du of [-0.024, 0.024]) for (const dv of [-0.008, 0.008]) f.box(s, u + du, L.y, v + dv, 0.007, 0.038, 0.006, shade(hide, 0.75));
        f.box(s, u, L.y + 0.038, v, 0.068, 0.028, 0.028, hide);
        f.dome(s, u, L.y + 0.066, v, 0.018, hide, 8, 3, 1.3);
        f.box(s, u - k * 0.04, L.y + 0.05, v, 0.014, 0.05, 0.012, shade(hide, 0.95));
        f.box(s, u - k * 0.052, L.y + 0.1, v, 0.032, 0.016, 0.016, shade(hide, 0.9));
        sack(c, u + k * 0.022, v + 0.022, L.y + 0.03, '#a8432f');
      });
    }
  }
  if (c.on) for (const k of [-1, 1]) f.box(c.e, k * 0.132, L.y + 0.095, v1 + 0.02, 0.016, 0.026, 0.014, rgb('#ffb45a'), { e: 2.75 });
  person(c, 0.06, v1 + 0.05, L.y, rgb('#2f6a5a'));
  gardenTrees(c, v0, w, L.y, 5975);
}

// Reference: dovecote towers used for pigeon post (Persian and Norman pigeon towers, Mamluk relay lofts). Generic.
function buildPigeonTower(lot: Lot): void {
  const c = mk(lot, 919);
  const { f, s, m } = c;
  const d = side(c, 5976);
  const L = site(c, rgb('#c5b597'), rgb('#a09274'));
  const rose = c.col('#c98864'), cream = c.col('#efe2c6'), slate = c.col('#59708a'), dark = c.col('#4a3226'), tile = c.col('#a8503a');
  const r = Math.min(0.18 * c.k, L.hw * 0.46, (L.vF - L.vB) * 0.4);
  const tu = d * (L.hw - r - 0.02), tv = L.vB + r + 0.03;
  const top = L.y + 0.42 * c.k;
  f.cyl(s, tu, L.y, tv, r * 1.1, top - L.y, rose, 16, r * 0.88);
  const at = (y: number): number => r * 1.1 - (r * 0.22 * (y - L.y)) / (top - L.y);
  for (const q of [0.33, 0.62]) {
    const y = L.y + (top - L.y) * q;
    f.cyl(s, tu, y, tv, at(y) + 0.014, 0.014, cream, 16, at(y + 0.014) + 0.012);
  }
  // rows of pigeon holes
  detail(f, () => {
    for (const q of [0.42, 0.51, 0.72, 0.81, 0.9]) {
      const y = L.y + (top - L.y) * q;
      for (let i = 0; i < 16; i += 1) {
        const a = ((i + 0.5) / 16) * Math.PI * 2;
        const ap = at(y) * Math.cos(Math.PI / 16) + 0.001;
        f.face(s, tu + Math.cos(a) * ap, tv + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -r * 0.07, r * 0.07, y, y + 0.022, dark, 0, 0.003);
      }
    }
  });
  f.cyl(s, tu, top, tv, r * 1.02, 0.022, cream, 16);
  f.cyl(s, tu, top + 0.022, tv, r * 0.58, 0.085, cream, 8);
  ringWindows(c, tu, tv, r * 0.58, 8, top + 0.04, top + 0.085, 0.5, 1, dark);
  f.cyl(s, tu, top + 0.107, tv, r * 0.76, 0.12 * c.k, slate, 16, 0);
  f.cyl(m, tu, top + 0.1 + 0.12 * c.k, tv, 0.004, 0.06, GOLD, 4, 0.001);
  archDoor(c, tu, tv + at(L.y + 0.05) - 0.002, L.y, 0.036, 0.095, cream, rgb('#6e452c'));
  // post counter house
  const hw = (2 * L.hw - 2 * r * 1.1 - 0.07) / 2;
  const hu = -d * (L.hw - hw);
  const hh = L.y + 0.14 * c.k;
  const hv0 = L.vB + 0.04, hv1 = Math.min(L.vF - 0.04, hv0 + 0.3 * c.k);
  f.rbox(s, hu - hw, hv0, hu + hw, hv1, L.y, hh - L.y, cream);
  pitchedRoof(f, hu - hw, hv0, hu + hw, hv1, hh, 0.085, tile, { kind: 'gable', overhang: 0.02, trim: dark, gableWall: cream });
  glassWall(c, hu, hv1, 0, 1, -hw * 0.68, hw * 0.3, L.y + 0.045, hh - 0.04, 3, 1, dark, 0.34, GLASS, WARM_LIT);
  door(c, hu + hw * 0.66, hv1, L.y, 0.024, 0.085, rgb('#2f5c44'), 0.008);
  f.quad(s, [hu - hw * 0.76, hh - 0.014, hv1 + 0.004], [hu - hw * 0.76, hh - 0.038, hv1 + 0.05], [hu + hw * 0.38, hh - 0.038, hv1 + 0.05], [hu + hw * 0.38, hh - 0.014, hv1 + 0.004], c.col('#b23a30'));
  envelope(c, hu + hw * 0.66, hv1, L.y + 0.096, 0.032, 0.036);
  // pigeons in flight and on the ground
  detail(f, () => {
    const bird = c.col('#e8e8ee');
    const flight: Array<[number, number, number]> = [[r * 1.5, 0.05, 0.02], [-r * 1.25, 0.12, 0.06], [r * 0.6, 0.2, r * 1.2]];
    for (const [du, dy, dv] of flight) {
      const u = Math.max(-c.hu + 0.09, Math.min(c.hu - 0.09, tu + du)), y = top + dy * 0.6, v = tv + dv;
      f.tri(s, [u - 0.03, y + 0.012, v], [u, y, v + 0.007], [u, y, v - 0.007], bird);
      f.tri(s, [u + 0.03, y + 0.012, v], [u, y, v - 0.007], [u, y, v + 0.007], bird);
    }
    for (let i = 0; i < 5; i++) f.box(s, hu - hw * 0.6 + i * 0.045, L.y, L.vF + 0.03 + (i % 2) * 0.02, 0.018, 0.012, 0.01, i % 2 ? bird : c.col('#8f99a8'));
  });
  postBox(c, hu + hw * 0.1, L.vF + 0.015, L.y);
  person(c, hu - hw * 0.2, hv1 + 0.07, L.y, rgb('#3f5a8a'));
  streetFront(c, L.y, L.hw, ['#8a5a34', '#5a7a5a']);
  gardenTrees(c, L.vB, L.hw, L.y, 5977);
}

// Reference: colonial-era tropical general post offices (Kolkata, Rangoon, Colombo): two storeys of deep verandahs around a white block with a central clock. Generic.
function buildVerandahPost(lot: Lot): void {
  const c = mk(lot, 929);
  const { f, s, m } = c;
  const L = site(c, rgb('#d3c6a8'), rgb('#ab9e80'));
  const white = c.col('#f4efe0'), ochre = c.col('#e0b668'), shutter = c.col('#3f7a5c'), tile = c.col('#b55a3c'), shade1 = c.col('#c9bd9c');
  const w = L.hw;
  const v1 = L.vF - 0.01, v0 = Math.max(L.vB, v1 - 0.44 * c.k), inner = v1 - 0.085;
  const base = L.y + 0.035, f1 = base + 0.125 * c.k, f2 = f1 + 0.018 + 0.12 * c.k;
  f.rbox(s, -w, v0, w, v1, L.y, base - L.y, shade1);
  f.rbox(s, -w + 0.022, v0 + 0.022, w - 0.022, inner, base, f2 - base, ochre);
  f.rbox(s, -w, inner + 0.002, w, v1, f1, 0.018, white);
  f.rbox(s, -w - 0.01, v0 - 0.008, w + 0.01, v1 + 0.008, f2, 0.022, white);
  pitchedRoof(f, -w, v0, w, v1, f2 + 0.022, 0.1 * c.k, tile, { kind: 'hip', overhang: 0.02, trim: white });
  const n = Math.max(6, Math.round(w * 14));
  for (let i = 0; i <= n; i++) {
    const u = -w + 0.014 + ((2 * w - 0.028) * i) / n;
    f.cyl(s, u, base, v1 - 0.014, 0.0095, f1 - base, white, 6);
    f.cyl(s, u, f1 + 0.018, v1 - 0.014, 0.008, f2 - f1 - 0.018, white, 6);
  }
  for (let i = 0; i < n; i++) {
    const u = -w + 0.014 + ((2 * w - 0.028) * (i + 0.5)) / n;
    pane(c, u, inner, 0, 1, (w / n) * 0.42, f1 + 0.032, f2 - 0.028, shutter, 0.34, 0.004);
    pane(c, u, inner, 0, 1, (w / n) * 0.42, base + 0.02, f1 - 0.028, shutter, 0.34, 0.004);
  }
  f.rbox(s, -w + 0.004, v1 - 0.006, w - 0.004, v1 - 0.0008, f1 + 0.058, 0.007, shutter);
  detail(f, () => {
    for (let i = 0; i <= n * 3; i++) f.box(s, -w + 0.014 + ((2 * w - 0.028) * i) / (n * 3), f1 + 0.018, v1 - 0.003, 0.004, 0.04, 0.004, shutter);
  });
  const nb = Math.max(2, Math.round((inner - v0) * 8));
  for (const k of [-1, 1]) for (let i = 0; i < nb; i++) pane(c, k * (w - 0.022), v0 + 0.03 + ((inner - v0 - 0.04) * (i + 0.5)) / nb, k, 0, 0.022, f1 + 0.032, f2 - 0.03, shutter, 0.3, 0.004);
  // central clock pediment and porte-cochere
  const cw = 0.12;
  const ct = f2 + 0.14 * c.k;
  f.rbox(s, -cw, v1 - 0.07, cw, v1 + 0.026, f2 + 0.022, ct - f2 - 0.022, white);
  f.gable(s, 0, ct, v1 - 0.022, cw * 2 + 0.03, 0.11, 0.07, white, false, 0.006);
  clockFace(f, 0, v1 + 0.026, 0, 1, f2 + 0.022 + (ct - f2 - 0.022) * 0.5, Math.min(0.045, (ct - f2 - 0.022) * 0.42), c.on);
  envelope(c, 0, v1 + 0.028, ct + 0.012, 0.032, 0.026);
  const pv = v1 + 0.07;
  for (const k of [-1, 1]) f.cyl(s, k * (cw - 0.008), L.y, pv - 0.01, 0.012, f1 - L.y, white, 8);
  f.rbox(s, -cw - 0.008, v1 + 0.004, cw + 0.008, pv + 0.004, f1, 0.022, white);
  door(c, 0, inner, base, 0.04, 0.09, rgb('#5a3424'), 0.009);
  // palms, post boxes, cycle postmen
  if (!c.boarded) {
    for (const k of [-1, 1]) {
      const u = k * (c.hu - 0.13), v = c.hv - 0.13;
      f.cyl(s, u, L.y, v, 0.012, 0.21, c.col('#8a6a48'), 6, 0.008);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const tip: [number, number, number] = [u + Math.cos(a) * 0.1, L.y + 0.185, v + Math.sin(a) * 0.1];
        const l: [number, number, number] = [u + Math.cos(a + 0.5) * 0.04, L.y + 0.232, v + Math.sin(a + 0.5) * 0.04];
        const rr: [number, number, number] = [u + Math.cos(a - 0.5) * 0.04, L.y + 0.232, v + Math.sin(a - 0.5) * 0.04];
        f.tri(s, l, tip, rr, c.col('#4f8a3c'));
        f.tri(s, rr, tip, l, c.col('#3f6e30'));
      }
    }
    flagPole(f, -w + 0.02, c.hv - 0.06, L.y, 0.27, c.lot.civCol);
    detail(f, () => {
      for (let i = 0; i < 3; i++) {
        const u = w * 0.3 + i * 0.05;
        for (const du of [-0.014, 0.014]) f.box(m, u + du, L.y, v1 + 0.075, 0.018, 0.018, 0.004, rgb('#33373d'));
        f.box(m, u, L.y + 0.012, v1 + 0.075, 0.03, 0.004, 0.0025, c.col('#b8382c'));
      }
    });
  }
  postBox(c, -cw - 0.05, v1 + 0.045, L.y);
  postBox(c, cw + 0.04, v1 + 0.045, L.y);
  streetFront(c, L.y, c.hu - 0.2, ['#f0ead8', '#b8803a', '#2f4a6a', '#a43a4a']);
  gardenTrees(c, v0, w, L.y, 5978);
}

// Reference: 19th-century post and telegraph exchanges: stepped brick gables, a lattice telegraph mast with crossarms and wires to street poles. Generic.
function buildTelegraph(lot: Lot): void {
  const c = mk(lot, 937);
  const { f, s, m, e, on } = c;
  const d = side(c, 5979);
  const L = site(c, rgb('#c6c0b0'), rgb('#9f998a'));
  const brick = c.col('#9e4c3c'), stone = c.col('#e8ddc2'), slate = c.col('#53606e'), iron = c.col('#4a535e'), wood = c.col('#7a5638');
  const w = L.hw * 0.7, u = -d * (L.hw - w);
  const v1 = L.vF - 0.03, v0 = Math.max(L.vB, v1 - 0.36 * c.k);
  const top = kitBlock(c, f, u - w, v0, u + w, v1, L.y, 2, { wall: brick, trim: stone, roof: slate, bayW: 0.11, floorH: 0.11 * c.k, lit: c.lit, boarded: c.boarded, parapet: false, clutter: false, entrance: false, cornice: false }, c.seed);
  pitchedRoof(f, u - w, v0, u + w, v1, top, 0.13 * c.k, slate, { kind: 'gable', overhang: 0.004, trim: stone, gableWall: brick });
  // stepped gables at both ends
  const zc = (v0 + v1) / 2, hd = (v1 - v0) / 2;
  for (const k of [-1, 1]) {
    const x = u + k * (w + 0.01);
    for (let i = 0; i < 4; i++) {
      const half = hd * (1 - i * 0.25) + 0.006;
      f.box(s, x, top + 0.002 + i * 0.038 * c.k, zc, 0.022, 0.038 * c.k, half * 2, brick);
      for (const j of [-1, 1]) f.box(s, x, top + 0.002 + (i + 1) * 0.038 * c.k, zc + j * (half - hd * 0.125), 0.03, 0.009, hd * 0.25 + 0.006, stone);
    }
  }
  archDoor(c, u, v1, L.y, 0.036, 0.09, stone, rgb('#3f5a48'));
  f.rbox(s, u - w * 0.6, v1 - 0.002, u + w * 0.6, v1 + 0.016, L.y + 0.1 * c.k + 0.008, 0.026, c.col('#2f4a3c'));
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.face(s, u + (i - 4) * w * 0.12, v1 + 0.016, 0, 1, -w * 0.036, w * 0.036, L.y + 0.1 * c.k + 0.015, L.y + 0.1 * c.k + 0.028, GOLD, 0, 0.003);
  });
  // lattice telegraph mast
  const mu = d * (L.hw - 0.11), mv = L.vB + 0.14, mh = 0.72 * c.k;
  const leg = 0.085;
  const pt = (ku: number, kv: number, t: number): [number, number, number] => {
    const sp = leg * (1 - t * 0.75);
    return [mu + ku * sp, L.y + mh * t, mv + kv * sp];
  };
  const bar = (a: [number, number, number], b: [number, number, number], wdt = 0.006): void => {
    f.quad(m, [a[0] - wdt / 2, a[1], a[2]], [a[0] + wdt / 2, a[1], a[2]], [b[0] + wdt / 2, b[1], b[2]], [b[0] - wdt / 2, b[1], b[2]], iron);
    f.quad(m, [a[0] + wdt / 2, a[1], a[2]], [a[0] - wdt / 2, a[1], a[2]], [b[0] - wdt / 2, b[1], b[2]], [b[0] + wdt / 2, b[1], b[2]], iron);
    f.quad(m, [a[0], a[1], a[2] - wdt / 2], [a[0], a[1], a[2] + wdt / 2], [b[0], b[1], b[2] + wdt / 2], [b[0], b[1], b[2] - wdt / 2], iron);
    f.quad(m, [a[0], a[1], a[2] + wdt / 2], [a[0], a[1], a[2] - wdt / 2], [b[0], b[1], b[2] - wdt / 2], [b[0], b[1], b[2] + wdt / 2], iron);
  };
  for (const ku of [-1, 1]) for (const kv of [-1, 1]) bar(pt(ku, kv, 0), pt(ku, kv, 1), 0.009);
  detail(f, () => {
    for (let i = 1; i <= 5; i++) {
      const t = i / 6, sp = leg * (1 - t * 0.75);
      f.rbox(m, mu - sp, mv + sp - 0.002, mu + sp, mv + sp + 0.002, L.y + mh * t, 0.005, iron);
      f.rbox(m, mu - sp, mv - sp - 0.002, mu + sp, mv - sp + 0.002, L.y + mh * t, 0.005, iron);
      bar(pt(-1, 1, (i - 1) / 6), pt(1, 1, t), 0.004);
      bar(pt(1, -1, (i - 1) / 6), pt(-1, -1, t), 0.004);
    }
  });
  for (const [t, half] of [[0.86, 0.09], [0.96, 0.072], [1.06, 0.054]] as Array<[number, number]>) {
    f.box(s, mu, L.y + mh * t, mv, half * 2, 0.008, 0.01, wood);
    detail(f, () => {
      for (const k of [-1, -0.45, 0.45, 1]) f.box(s, mu + k * (half - 0.006), L.y + mh * t + 0.008, mv, 0.009, 0.014, 0.009, c.col('#bfe6dc'));
    });
  }
  f.box(m, mu, L.y + mh, mv, 0.012, mh * 0.08, 0.012, iron);
  if (on) f.box(e, mu, L.y + mh * 1.08, mv, 0.016, 0.018, 0.016, rgb('#ff6a55'), { e: 2.75 });
  // street poles and wires
  const poleTop = L.y + 0.27;
  for (let i = 0; i < 2; i++) {
    const pu = d * (L.hw * 0.2 + i * L.hw * 0.62), pv = c.hv - 0.09;
    f.box(s, pu, L.y, pv, 0.012, poleTop - L.y, 0.012, wood);
    f.box(s, pu, poleTop - 0.022, pv, 0.06, 0.007, 0.018, wood);
    detail(f, () => {
      for (const k of [-1, 1]) {
        const a: [number, number, number] = [mu + k * 0.04, L.y + mh * 0.86, mv];
        const b: [number, number, number] = [pu + k * 0.022, poleTop - 0.014, pv];
        f.quad(s, a, [a[0], a[1] + 0.0035, a[2]], [b[0], b[1] + 0.0035, b[2]], b, rgb('#3a3f46'));
        f.quad(s, b, [b[0], b[1] + 0.0035, b[2]], [a[0], a[1] + 0.0035, a[2]], a, rgb('#3a3f46'));
      }
    });
  }
  postBox(c, u + w * 0.62, v1 + 0.045, L.y);
  streetFront(c, L.y, L.hw, ['#2c3a58', '#7a4a34', '#c9c0a8']);
  gardenTrees(c, v0, L.hw, L.y, 5980);
}

// Reference: railway mail terminals: a long saw-tooth-roofed sorting hall with a loading dock, mail sacks and a sack conveyor. Generic.
function buildSortingHall(lot: Lot): void {
  const c = mk(lot, 941);
  const { f, s, g, m, on } = c;
  const d = side(c, 5981);
  const L = site(c, rgb('#b9b5aa'), rgb('#94908a'));
  const brick = c.col('#b9684a'), stone = c.col('#e6dcc4'), slate = c.col('#66747f'), iron = c.col('#4a5560'), dockC = c.col('#8f8d86');
  const w = L.hw;
  const v1 = L.vF - 0.085, v0 = L.vB + 0.01;
  const dock = L.y + 0.04;
  const top = dock + 0.21 * c.k;
  f.rbox(s, -w, v0, w, v1, L.y, top - L.y, brick);
  f.rbox(s, -w - 0.007, v0 - 0.007, w + 0.007, v1 + 0.007, top - 0.022, 0.028, stone);
  // saw-tooth north lights turned to the street, stopping short of the office tower
  const ou = d * (w - 0.08);
  const ta = d > 0 ? -w + 0.004 : ou + 0.09, tb = d > 0 ? ou - 0.09 : w - 0.004;
  const n = Math.max(3, Math.round((v1 - v0) * 8));
  const tw = (v1 - v0) / n;
  const gl = dayGlassTint(TEAL, COOL_LIT, on, 0.14);
  const panes = Math.max(3, Math.round((tb - ta) / 0.11));
  for (let i = 0; i < n; i++) {
    const va = v0 + tw * i + 0.004, vb = v0 + tw * (i + 1) - 0.004;
    const y0 = top + 0.006, y1 = top + 0.006 + Math.min(tw * 0.6, 0.08 * c.k);
    f.quad(s, [ta, y1, vb], [tb, y1, vb], [tb, y0, va], [ta, y0, va], i % 2 ? slate : shade(slate, 0.9));
    f.face(s, (ta + tb) / 2, vb, 0, 1, -(tb - ta) / 2, (tb - ta) / 2, y0, y1, stone);
    for (let j = 0; j < panes; j++) {
      const pw = (tb - ta) / panes;
      f.face(g, ta + pw * (j + 0.5), vb, 0, 1, -pw * 0.42, pw * 0.42, y0 + 0.007, y1 - 0.007, gl, on ? NIGHT : 0, 0.004);
    }
    f.tri(s, [tb, y0, vb], [tb, y0, va], [tb, y1, vb], brick);
    f.tri(s, [ta, y0, va], [ta, y0, vb], [ta, y1, vb], brick);
  }
  // dock, roller doors and canopy
  f.rbox(s, -w, v1 + 0.008, w, v1 + 0.06, L.y, dock - L.y, dockC);
  const doors = Math.max(3, Math.round(w * 5.5));
  for (let i = 0; i < doors; i++) {
    const u = -w + (2 * w * (i + 0.5)) / doors;
    const hw = (w / doors) * 0.66;
    f.face(s, u, v1, 0, 1, -hw - 0.008, hw + 0.008, dock, dock + 0.104 * c.k, stone, 0, 0.003);
    f.face(s, u, v1, 0, 1, -hw, hw, dock, dock + 0.096 * c.k, c.col(i % 2 ? '#3f5c7a' : '#b8382c'), 0, 0.006);
    detail(f, () => {
      for (let j = 1; j < 5; j++) f.face(s, u, v1, 0, 1, -hw, hw, dock + j * 0.019 * c.k, dock + j * 0.019 * c.k + 0.0025, stone, 0, 0.009);
    });
  }
  const cy = dock + 0.115 * c.k;
  f.quad(s, [-w - 0.012, cy, v1 + 0.078], [w + 0.012, cy, v1 + 0.078], [w + 0.012, cy + 0.026, v1 + 0.008], [-w - 0.012, cy + 0.026, v1 + 0.008], iron);
  for (const k of [-1, 1]) f.box(m, k * (w - 0.012), L.y, v1 + 0.072, 0.01, cy - L.y, 0.01, iron);
  for (let i = 0; i < doors; i++) lantern(c, -w + (2 * w * (i + 0.5)) / doors, cy - 0.016, v1 + 0.083);
  // clerestory above the dock canopy, and windows down both end walls
  const nc = Math.max(5, Math.round(w * 13));
  for (let i = 0; i < nc; i++) pane(c, -w + (2 * w * (i + 0.5)) / nc, v1, 0, 1, (w / nc) * 0.6, cy + 0.036, top - 0.032, stone, NIGHT, 0.004);
  const ns = Math.max(3, Math.floor((v1 - v0) / 0.11));
  for (const k of [-1, 1]) for (let i = 0; i < ns; i++) {
    pane(c, k * w, v0 + ((v1 - v0) * (i + 0.5)) / ns, k, 0, ((v1 - v0) / ns) * 0.28, dock + 0.05, dock + 0.13 * c.k, stone, NIGHT, 0.004);
  }
  // office tower at one end with envelope sign
  const ot = top + 0.19 * c.k;
  f.rbox(s, ou - 0.074, v1 - 0.16, ou + 0.074, v1 - 0.012, top, ot - top, brick);
  f.rbox(s, ou - 0.086, v1 - 0.172, ou + 0.086, v1, ot, 0.018, stone);
  envelope(c, ou, v1 - 0.012, ot - 0.08, 0.048, 0.052);
  for (const t of [-0.038, 0, 0.038]) pane(c, ou + t, v1 - 0.012, 0, 1, 0.011, top + 0.028, top + 0.075, stone, NIGHT, 0.004);
  for (const k of [-1, 1]) for (const v of [-0.12, -0.055]) pane(c, ou + k * 0.074, v1 + v, k, 0, 0.018, top + 0.095 * c.k, top + 0.14 * c.k, stone, NIGHT, 0.004);
  f.hip(s, ou, ot + 0.018, v1 - 0.086, 0.15, 0.15, 0.06, slate);
  // chimney
  const chu = -d * (w - 0.05);
  f.cyl(s, chu, top, v0 + 0.05, 0.026, 0.26 * c.k, brick, 10, 0.02);
  f.cyl(s, chu, top + 0.26 * c.k, v0 + 0.05, 0.027, 0.018, stone, 10);
  // sacks, hand carts, conveyor and vans
  if (!c.boarded) {
    detail(f, () => {
      for (let i = 0; i < 7; i++) sack(c, -w * 0.82 + (i % 4) * 0.03 + Math.floor(i / 4) * 0.015, v1 + 0.032, dock + Math.floor(i / 4) * 0.026);
      for (const k of [-0.2, 0.35]) {
        f.box(s, k * w, dock + 0.012, v1 + 0.036, 0.055, 0.02, 0.03, c.col('#6a4a30'));
        for (const du of [-0.02, 0.02]) f.box(s, k * w + du, dock, v1 + 0.036, 0.012, 0.012, 0.036, iron);
        sack(c, k * w, v1 + 0.036, dock + 0.032, '#c2b08a');
      }
    });
    f.quad(m, [d * w * 0.55, L.y + 0.012, c.hv - 0.06], [d * w * 0.55 + 0.04, L.y + 0.012, c.hv - 0.06], [d * w * 0.55 + 0.04, dock + 0.004, v1 + 0.062], [d * w * 0.55, dock + 0.004, v1 + 0.062], iron);
    for (let i = 0; i < 2; i++) sack(c, d * w * 0.55 + 0.02, v1 + 0.085 + i * 0.035, dock - 0.012 - i * 0.012);
  }
  mailVan(c, -w * 0.45, c.hv - 0.07, L.y, 1);
  mailVan(c, w * 0.05, c.hv - 0.07, L.y, -1);
  person(c, -w * 0.62, v1 + 0.038, dock, rgb('#3a5a80'));
  lampPost(f, -c.hu + 0.06, c.hv - 0.05, L.y, 0.1, on);
  gardenTrees(c, v0, w, L.y, 5982);
}

// Reference: Googie drive-up post offices of the American 1950s-60s: an upswept butterfly roof, a glass front, a tall lit pylon sign and kerbside mail drops. Generic.
function buildGoogieDriveUp(lot: Lot): void {
  const c = mk(lot, 947);
  const { f, s, m, on } = c;
  const d = side(c, 5983);
  const L = site(c, rgb('#8d9096'), rgb('#c9c6bc'));
  const turq = c.col('#2fa8a4'), coral = c.col('#e0634a'), cream = c.col('#f4eedc'), steel = c.col('#b8c0c8'), stone = c.col('#c9a882');
  const w = L.hw * 0.76, u = -d * (L.hw - w);
  const v1 = L.vF - 0.1, v0 = Math.max(L.vB, v1 - 0.32 * c.k);
  const top = L.y + 0.14 * c.k;
  f.rbox(s, u - w + 0.02, v0 + 0.02, u + w - 0.02, v1 - 0.02, L.y, top - L.y, cream);
  glassWall(c, u, v1 - 0.02, 0, 1, -w + 0.04, w * 0.56, L.y + 0.012, top - 0.006, Math.max(4, Math.round(w * 11)), 2, steel, 0.26, GLASS, WARM_LIT);
  // stone feature wall
  f.rbox(s, u + w * 0.62, v0, u + w * 0.62 + 0.045, v1 + 0.01, L.y, top - L.y + 0.075 * c.k, stone);
  detail(f, () => {
    for (let i = 1; i < 6; i++) f.face(s, u + w * 0.62 + 0.0225, v1 + 0.01, 0, 1, -0.0225, 0.0225, L.y + i * 0.032, L.y + i * 0.032 + 0.004, shade(stone, 0.75), 0, 0.003);
  });
  // butterfly roof: two planes rising from a central valley
  const low = top + 0.012, high = top + 0.11 * c.k, um = u - w * 0.08;
  for (const [ea, eb] of [[u - w - 0.012, um], [um, u + w + 0.012]] as Array<[number, number]>) {
    const ya = ea < um - 0.001 ? high : low, yb = ea < um - 0.001 ? low : high;
    f.quad(s, [ea, ya + 0.016, v1 + 0.055], [eb, yb + 0.016, v1 + 0.055], [eb, yb + 0.016, v0 - 0.01], [ea, ya + 0.016, v0 - 0.01], turq);
    f.quad(s, [ea, ya, v0 - 0.01], [eb, yb, v0 - 0.01], [eb, yb, v1 + 0.055], [ea, ya, v1 + 0.055], cream);
    f.quad(s, [ea, ya, v1 + 0.055], [eb, yb, v1 + 0.055], [eb, yb + 0.016, v1 + 0.055], [ea, ya + 0.016, v1 + 0.055], coral);
    f.quad(s, [eb, yb, v0 - 0.01], [ea, ya, v0 - 0.01], [ea, ya + 0.016, v0 - 0.01], [eb, yb + 0.016, v0 - 0.01], coral);
  }
  for (const k of [-1, 1]) {
    f.quad(s, [u + k * (w + 0.012), high, v0 - 0.01], [u + k * (w + 0.012), high, v1 + 0.055], [u + k * (w + 0.012), high + 0.016, v1 + 0.055], [u + k * (w + 0.012), high + 0.016, v0 - 0.01], coral);
    f.quad(s, [u + k * (w + 0.012), high, v1 + 0.055], [u + k * (w + 0.012), high, v0 - 0.01], [u + k * (w + 0.012), high + 0.016, v0 - 0.01], [u + k * (w + 0.012), high + 0.016, v1 + 0.055], coral);
    f.box(m, u + k * (w - 0.01), L.y, v1 + 0.03, 0.011, high - L.y - 0.012, 0.011, steel);
  }
  if (on) f.rbox(c.e, u - w + 0.05, v1 - 0.016, u + w * 0.5, v1 - 0.008, L.y, 0.006, rgb('#9ee8ff'), { e: 2.75 });
  // tall pylon with envelope and starburst
  const pu = d * (L.hw - 0.05), pv = L.vF - 0.02, ph = L.y + 0.5 * c.k;
  f.box(m, pu, L.y, pv, 0.022, ph - L.y, 0.022, steel);
  f.box(s, pu, ph - 0.2 * c.k, pv + 0.016, 0.11, 0.085, 0.012, turq);
  envelope(c, pu, pv + 0.022, ph - 0.2 * c.k + 0.014, 0.042, 0.056);
  f.box(s, pu, ph - 0.2 * c.k - 0.07, pv + 0.016, 0.085, 0.05, 0.012, coral);
  if (on) for (let i = 0; i < 4; i++) f.box(c.e, pu - 0.03 + i * 0.02, ph - 0.2 * c.k - 0.052, pv + 0.0235, 0.012, 0.012, 0.003, WARM, { e: 2.8 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cx = pu, cy = ph + 0.025;
    const r = i % 2 ? 0.038 : 0.062;
    const zz = pv + i * 0.0006;
    const p0: [number, number, number] = [cx + Math.cos(a - 0.22) * 0.012, cy + Math.sin(a - 0.22) * 0.012, zz];
    const p1: [number, number, number] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r, zz];
    const p2: [number, number, number] = [cx + Math.cos(a + 0.22) * 0.012, cy + Math.sin(a + 0.22) * 0.012, zz];
    f.tri(s, p0, p1, p2, coral);
    f.tri(s, p2, p1, p0, coral);
  }
  // drive-through lane: arrows, kerbside drops and cars
  const lane = c.hv - 0.085;
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.rbox(s, -c.hu + 0.1 + i * ((2 * c.hu - 0.25) / 4), lane - 0.004, -c.hu + 0.16 + i * ((2 * c.hu - 0.25) / 4), lane + 0.004, L.y, 0.002, rgb('#f1e9c8'));
    for (const k of [0, 1]) {
      const bu = u + (k - 0.5) * w * 0.7, bv = lane - 0.062;
      f.box(s, bu, L.y, bv, 0.012, 0.022, 0.012, c.col('#33465c'));
      f.box(s, bu, L.y + 0.022, bv, 0.034, 0.028, 0.028, c.col('#2f5c9a'));
      f.dome(s, bu, L.y + 0.05, bv, 0.015, c.col('#2f5c9a'), 8, 2, 0.6);
    }
  });
  if (!c.boarded) {
    car(f, u - w * 0.45, lane, true, c.col('#e0b83a'), L.y + 0.002);
    car(f, u + w * 0.5, lane, true, c.col('#8fc4c0'), L.y + 0.002);
  }
  person(c, u - w * 0.1, v1 + 0.03, L.y, rgb('#c94a5a'));
  lampPost(f, -d * (c.hu - 0.055), c.hv - 0.17, L.y, 0.12, on);
  gardenTrees(c, v0, L.hw, L.y, 5984);
  // parcels on a trolley, post boxes by the glass wall and planted beds
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      f.box(s, u - w * 0.82 + i * 0.045, L.y, v1 + 0.028, 0.03, 0.046, 0.026, c.col('#c9342c'), { top: c.col('#e0634a'), noBottom: true });
      f.face(s, u - w * 0.82 + i * 0.045, v1 + 0.041, 0, 1, -0.009, 0.009, L.y + 0.03, L.y + 0.035, cream, 0, 0.0025);
    }
    crateStack(f, u + w * 0.12, L.y, v1 + 0.022, 4, c.col('#c49a64'));
    bed(f, u - w, v0 - 0.05, u + w * 0.55, v0 - 0.012, L.y, cream, c.col('#5f9a4a'));
    for (let i = 0; i < 5; i++) f.face(s, u - w + 0.02, v0 + 0.05 + i * ((v1 - v0 - 0.1) / 4), -1, 0, -0.016, 0.016, L.y + 0.04, L.y + 0.09, c.col('#45606f'), 0, 0.004);
  });
}

// Reference: postal telecom towers (BT Tower, London; 1960s General Post Office microwave towers): a tall drum shaft, stacked dish galleries and a low post hall. Simplified.
function buildRadioTower(lot: Lot): void {
  const c = mk(lot, 953);
  const { f, s, g, m, e, on } = c;
  const d = side(c, 5985);
  const L = site(c, rgb('#cac8c0'), rgb('#a5a39b'));
  const conc = c.col('#c3c6c8'), dark = c.col('#56636f'), white = c.col('#edeeea'), red = c.col('#c2362a'), steel = c.col('#9aa4ad');
  const r = Math.min(0.11 * c.k, L.hw * 0.34);
  const tu = d * (L.hw - r - 0.055), tv = L.vB + r + 0.08;
  const shaft = L.y + 0.55 * c.k;
  f.cyl(s, tu, L.y, tv, r * 0.72, shaft - L.y, dark, 16);
  const floors = 11;
  for (let i = 0; i < floors; i++) {
    const y = L.y + 0.07 + (i * (shaft - L.y - 0.09)) / floors;
    f.cyl(s, tu, y, tv, r * 0.82, 0.012, white, 16);
    f.cyl(g, tu, y + 0.012, tv, r * 0.75, 0.018, dayGlassTint(TEAL, COOL_LIT, on, 0.14), 16, r * 0.75, undefined, on && i % 3 !== 0 ? 0.2 : 0);
  }
  // dish galleries
  let y = shaft;
  for (let i = 0; i < 3; i++) {
    const rr = r * (1.28 - i * 0.14);
    f.cyl(s, tu, y, tv, rr, 0.014, white, 20);
    f.cyl(s, tu, y + 0.014, tv, r * 0.5, 0.062, conc, 12);
    for (let j = 0; j < 6; j++) {
      const a = (j / 6) * Math.PI * 2 + i * 0.5;
      const du = Math.cos(a), dv = Math.sin(a);
      f.box(m, tu + du * rr * 0.68, y + 0.014, tv + dv * rr * 0.68, 0.008, 0.02, 0.008, steel);
      f.dome(s, tu + du * rr * 0.7, y + 0.03, tv + dv * rr * 0.7, r * 0.24, white, 8, 2, 0.5);
    }
    y += 0.078;
  }
  f.cyl(s, tu, y, tv, r * 1.14, 0.014, white, 20);
  f.cyl(g, tu, y + 0.014, tv, r * 1.08, 0.055, dayGlassTint(GLASS, WARM_LIT, on, 0.14), 20, r * 1.08, undefined, on ? 0.32 : 0);
  f.cyl(s, tu, y + 0.069, tv, r * 1.18, 0.018, red, 20);
  f.cyl(s, tu, y + 0.087, tv, r * 0.5, 0.05, conc, 12);
  f.cyl(m, tu, y + 0.137, tv, 0.012, 0.07, red, 6, 0.008);
  f.cyl(m, tu, y + 0.207, tv, 0.007, 0.07, white, 6, 0.005);
  f.cyl(m, tu, y + 0.277, tv, 0.005, 0.06, red, 6, 0.002);
  if (on) f.box(e, tu, y + 0.337, tv, 0.014, 0.014, 0.014, rgb('#ff5a48'), { e: 2.75 });
  // low post hall
  const hallR = tu - d * (r + 0.02);
  const a0 = d > 0 ? -L.hw : hallR, a1 = d > 0 ? hallR : L.hw;
  const h = L.y + 0.14 * c.k;
  const v1 = L.vF - 0.02, v0 = L.vB + 0.03;
  f.rbox(s, a0, v0, a1, v1, L.y, h - L.y, white);
  glassWall(c, (a0 + a1) / 2, v1, 0, 1, -(a1 - a0) / 2 + 0.018, (a1 - a0) / 2 - 0.018, L.y + 0.014, h - 0.052, Math.max(4, Math.round((a1 - a0) * 11)), 1, steel, 0.26, GLASS, WARM_LIT);
  f.face(s, (a0 + a1) / 2, v1, 0, 1, -(a1 - a0) / 2 + 0.012, (a1 - a0) / 2 - 0.012, h - 0.045, h - 0.012, red, 0, 0.004);
  envelope(c, (a0 + a1) / 2, v1 + 0.006, h - 0.044, 0.034, 0.031);
  flatRoof(c, a0, v0, a1, v1, h, steel, 0.018);
  roofPlant(c, (a0 + a1) / 2, (v0 + v1) / 2, h + 0.0035, (a1 - a0) * 0.34, (v1 - v0) * 0.3, conc);
  f.rbox(s, (a0 + a1) / 2 - 0.09, v1 + 0.004, (a0 + a1) / 2 + 0.09, v1 + 0.052, L.y + 0.1 * c.k, 0.012, red);
  door(c, tu, tv + r * 0.72, L.y, 0.022, 0.06, rgb('#3f4a56'), 0.005);
  mailVan(c, tu - d * 0.03, c.hv - 0.085, L.y, d);
  postBox(c, (a0 + a1) / 2 + 0.14, v1 + 0.045, L.y);
  streetFront(c, L.y, L.hw, ['#35405a', '#d8d2c2', '#8a4a58']);
  gardenTrees(c, v0, L.hw, L.y, 5986);
}

// Reference: drone parcel depots and locker walls: rooftop landing pads, delivery drones, a robot courier and a lit locker bank. Generic near-future.
function buildDroneHub(lot: Lot): void {
  const c = mk(lot, 967);
  const { f, s, m, on } = c;
  const d = side(c, 5987);
  const L = site(c, rgb('#d7dade'), rgb('#aeb4bc'));
  const white = c.col('#f3f5f4'), dark = c.col('#3d4a58'), orange = c.col('#f08a2c'), steel = c.col('#a8b2bc');
  const r = Math.min(0.24 * c.k, L.hw * 0.66, (L.vF - L.vB) / 2 - 0.015);
  const tu = -d * (L.hw - r), tv = L.vB + r + 0.02;
  const h = L.y + 0.2 * c.k;
  f.cyl(s, tu, L.y, tv, r * 0.9, 0.04, dark, 20);
  f.cyl(s, tu, L.y + 0.04, tv, r * 0.9, h - L.y - 0.04, white, 20, r);
  ringWindows(c, tu, tv, r * 0.94, 20, L.y + 0.07, L.y + 0.11 * c.k, 0.66, 1, steel);
  f.cyl(s, tu, h, tv, r * 1.04, 0.02, orange, 20);
  f.cyl(s, tu, h + 0.02, tv, r * 0.96, 0.008, dark, 20);
  const pad1 = (u: number, v: number, y: number, pr: number): void => {
    f.cyl(s, u, y, v, pr, 0.01, white, 16);
    f.cyl(s, u, y + 0.01, v, pr * 0.78, 0.005, dark, 16);
    f.rbox(s, u - pr * 0.3, v - pr * 0.08, u + pr * 0.3, v + pr * 0.08, y + 0.015, 0.003, orange);
    if (on) for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(c.e, u + Math.cos(a) * pr * 0.9, y + 0.01, v + Math.sin(a) * pr * 0.9, 0.009, 0.007, 0.009, rgb('#7fe8ff'), { e: 2.75 });
    }
  };
  // stacked pads on a mast
  const mt = h + 0.22 * c.k;
  f.cyl(m, tu, h + 0.028, tv, 0.018, mt - h - 0.028, steel, 8);
  pad1(tu, tv, mt, r * 0.6);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.6;
    pad1(tu + Math.cos(a) * r * 0.55, tv + Math.sin(a) * r * 0.55, h + 0.028, r * 0.3);
  }
  const drone = (u: number, y: number, v: number): void => {
    f.box(s, u, y, v, 0.032, 0.016, 0.032, white);
    f.box(s, u, y - 0.022, v, 0.026, 0.022, 0.026, c.col('#b8894e'));
    for (const ku of [-1, 1]) for (const kv of [-1, 1]) {
      f.box(m, u + ku * 0.022, y + 0.007, v + kv * 0.022, 0.012, 0.004, 0.012, dark);
      f.cyl(s, u + ku * 0.029, y + 0.012, v + kv * 0.029, 0.017, 0.002, steel, 8);
    }
  };
  drone(tu + r * 0.1, mt + 0.085, tv);
  detail(f, () => {
    drone(tu - r * 0.7, h + 0.13 * c.k, tv + r * 0.5);
    drone(tu + d * (r + 0.02), h + 0.07 * c.k, tv + 0.03);
  });
  // locker wall under a green canopy
  const hallIn = tu + d * (r + 0.02);
  const a0 = d > 0 ? hallIn : -L.hw, a1 = d > 0 ? L.hw : hallIn;
  const lv = L.vF - 0.12;
  if (a1 - a0 > 0.08) {
    f.rbox(s, a0, lv - 0.07, a1, lv, L.y, 0.12, dark);
    const cols = Math.max(3, Math.round((a1 - a0) / 0.048));
    for (let i = 0; i < cols; i++) for (let j = 0; j < 3; j++) {
      const u = a0 + ((a1 - a0) * (i + 0.5)) / cols;
      f.face(s, u, lv, 0, 1, -((a1 - a0) / cols) * 0.4, ((a1 - a0) / cols) * 0.4, L.y + 0.01 + j * 0.036, L.y + 0.04 + j * 0.036, (i + j * 2) % 5 === 0 ? orange : white, 0, 0.004);
    }
    f.rbox(s, a0 - 0.008, lv - 0.078, a1 + 0.008, lv + 0.045, L.y + 0.135, 0.012, white);
    f.rbox(s, a0 + 0.004, lv - 0.066, a1 - 0.004, lv + 0.032, L.y + 0.147, 0.008, c.col('#5f8c48'));
    for (const u of [a0 + 0.004, a1 - 0.004]) f.box(m, u, L.y, lv + 0.034, 0.007, 0.135, 0.007, steel);
    if (on) f.face(c.e, (a0 + a1) / 2, lv + 0.045, 0, 1, -(a1 - a0) / 2, (a1 - a0) / 2, L.y + 0.138, L.y + 0.144, rgb('#7fe8ff'), 2.75, 0.003);
  }
  archDoor(c, tu, tv + r * 0.95, L.y, 0.042, 0.1, orange, dark);
  // delivery robots
  if (!c.boarded) detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const u = -L.hw * 0.6 + i * L.hw * 0.55, v = c.hv - 0.11 - (i % 2) * 0.03;
      f.box(s, u, L.y + 0.008, v, 0.038, 0.028, 0.03, white, { top: orange });
      for (const k of [-1, 1]) f.box(s, u + k * 0.012, L.y, v, 0.01, 0.01, 0.036, dark);
      f.box(m, u + 0.014, L.y + 0.036, v, 0.003, 0.028, 0.003, dark);
    }
  });
  streetFront(c, L.y, L.hw, ['#3a6ab0', '#e2603a', '#4a8a6a']);
  gardenTrees(c, L.vB, L.hw, L.y, 5988);
}

export const CIVIC_CULTURE_TRANSIT2_CATALOG: readonly CivicStyleEntry[] = [
  { id: 'ct2_tr_outback_halt', label: 'Outback Tin Siding with Water Tank', style: 'Australian Bush Vernacular', fn: buildOutbackHalt, structure: 'train_station', minEra: 1 },
  { id: 'ct2_tr_russian_timber', label: 'Carved Siberian Timber Station', style: 'Russian Wooden', fn: buildRussianTimber, structure: 'train_station', minEra: 1 },
  { id: 'ct2_tr_indo_saracenic', label: 'Domed Indo-Saracenic Terminus', style: 'Indo-Saracenic', fn: buildIndoSaracenic, structure: 'train_station', minEra: 2 },
  { id: 'ct2_tr_azulejo', label: 'Blue Azulejo Tile Station', style: 'Portuguese Azulejo', fn: buildAzulejo, structure: 'train_station', minEra: 2 },
  { id: 'ct2_tr_twin_arch', label: 'Twin-Arch Yellow Brick Terminus', style: 'Victorian Railway', fn: buildTwinArch, structure: 'train_station', minEra: 2 },
  { id: 'ct2_tr_signal_junction', label: 'Signal Box Junction with Footbridge', style: 'Edwardian Railway', fn: buildSignalJunction, structure: 'train_station', minEra: 2 },
  { id: 'ct2_tr_chinese_palace', label: 'Twin-Tower Pagoda-Roof Station', style: 'Chinese National Revival', fn: buildChinesePalace, structure: 'train_station', minEra: 3 },
  { id: 'ct2_tr_granite_nordic', label: 'Granite Lantern-Bearer Station', style: 'National Romantic', fn: buildGraniteNordic, structure: 'train_station', minEra: 3 },
  { id: 'ct2_tr_tensile_canopy', label: 'White Tent-Roof Transit Hall', style: 'Tensile Contemporary', fn: buildTensile, structure: 'train_station', minEra: 4 },
  { id: 'ct2_tr_winged_oculus', label: 'Winged White-Rib Transit Hub', style: 'Neo-Futurist', fn: buildOculus, structure: 'train_station', minEra: 5 },
  { id: 'ct2_lb_scriptorium', label: 'Cloister Scriptorium Tower Library', style: 'Medieval Monastic', fn: buildScriptorium, structure: 'library', minEra: 1 },
  { id: 'ct2_lb_sahel_manuscripts', label: 'Mud-Brick Manuscript Library', style: 'Sahelian Banco', fn: buildSahel, structure: 'library', minEra: 1 },
  { id: 'ct2_lb_celsus_facade', label: 'Columned Roman Facade Library', style: 'Roman Ephesian', fn: buildCelsus, structure: 'library', minEra: 1 },
  { id: 'ct2_lb_octagon_lantern', label: 'Octagonal Lantern Reading Room', style: 'High Victorian Gothic', fn: buildOctagonLantern, structure: 'library', minEra: 2 },
  { id: 'ct2_lb_iron_vault_hall', label: 'Iron-Vaulted Arcade Library', style: 'Rationalist Iron and Stone', fn: buildIronHall, structure: 'library', minEra: 2 },
  { id: 'ct2_lb_stack_tower', label: 'Campus Book-Stack Tower', style: 'Mission Collegiate', fn: buildStackTower, structure: 'library', minEra: 3 },
  { id: 'ct2_lb_marble_lattice', label: 'Glowing Marble Rare-Book Box', style: 'Mid-Century Modern', fn: buildMarbleLattice, structure: 'library', minEra: 4 },
  { id: 'ct2_lb_giant_spines', label: 'Giant Bookshelf Library', style: 'Pop Architecture', fn: buildBookSpines, structure: 'library', minEra: 4 },
  { id: 'ct2_lb_tilted_disc', label: 'Tilted Sun-Disc Library', style: 'Contemporary Landscape', fn: buildTiltedDisc, structure: 'library', minEra: 5 },
  { id: 'ct2_lb_open_books', label: 'Four Open-Book Towers Library', style: 'French Contemporary', fn: buildOpenBooks, structure: 'library', minEra: 5 },
  { id: 'ct2_ct_moot_hall', label: 'Arcaded Moot Hall Court', style: 'English Market Vernacular', fn: buildMootHall, structure: 'courthouse', minEra: 1 },
  { id: 'ct2_ct_roman_basilica', label: 'Roman Basilica Law Court', style: 'Roman Imperial', fn: buildBasilica, structure: 'courthouse', minEra: 1 },
  { id: 'ct2_ct_yamen', label: "Magistrate's Yamen Gatehouse", style: 'Chinese Imperial', fn: buildYamen, structure: 'courthouse', minEra: 1 },
  { id: 'ct2_ct_frontier_false_front', label: 'Frontier False-Front Courthouse', style: 'Western Frontier', fn: buildFrontierCourt, structure: 'courthouse', minEra: 1 },
  { id: 'ct2_ct_square_cupola', label: 'Town-Square County Courthouse', style: 'American Civic', fn: buildSquareCourt, structure: 'courthouse', minEra: 2 },
  { id: 'ct2_ct_justice_dome', label: 'Golden-Justice Domed Court', style: 'Edwardian Baroque', fn: buildCriminalDome, structure: 'courthouse', minEra: 3 },
  { id: 'ct2_ct_parasol_high_court', label: 'Parasol-Roof High Court', style: 'Corbusian Modern', fn: buildParasolCourt, structure: 'courthouse', minEra: 4 },
  { id: 'ct2_ct_justice_tower', label: 'Justice Tower over Public Podium', style: 'International Style', fn: buildJusticeTower, structure: 'courthouse', minEra: 4 },
  { id: 'ct2_ct_floating_disc', label: 'Floating-Disc Supreme Court', style: 'High-Tech Classical', fn: buildDiscCourt, structure: 'courthouse', minEra: 5 },
  { id: 'ct2_ct_timber_pods', label: 'Timber-Pod Law Courts', style: 'Organic High-Tech', fn: buildPodCourts, structure: 'courthouse', minEra: 5 },
  { id: 'ct2_po_coaching_house', label: 'Thatched Coaching Post House', style: 'English Timber Frame', fn: buildPostHouse, structure: 'post_office', minEra: 1 },
  { id: 'ct2_po_pony_relay', label: 'Pony Relay Log Station', style: 'Frontier Log', fn: buildPonyRelay, structure: 'post_office', minEra: 1 },
  { id: 'ct2_po_chapar_khaneh', label: 'Walled Courier Caravan Post', style: 'Persian Chapar Khaneh', fn: buildChaparKhaneh, structure: 'post_office', minEra: 1 },
  { id: 'ct2_po_pigeon_tower', label: 'Pigeon Post Loft Tower', style: 'Medieval Dovecote', fn: buildPigeonTower, structure: 'post_office', minEra: 1 },
  { id: 'ct2_po_tropical_verandah', label: 'Tropical Verandah General Post Office', style: 'Colonial Verandah', fn: buildVerandahPost, structure: 'post_office', minEra: 2 },
  { id: 'ct2_po_telegraph_exchange', label: 'Telegraph Mast Post Exchange', style: 'Victorian Telegraph', fn: buildTelegraph, structure: 'post_office', minEra: 2 },
  { id: 'ct2_po_sawtooth_sorting', label: 'Saw-Tooth Mail Sorting Terminal', style: 'Industrial Brick', fn: buildSortingHall, structure: 'post_office', minEra: 3 },
  { id: 'ct2_po_googie_drive_up', label: 'Butterfly-Roof Drive-Up Post', style: 'Googie', fn: buildGoogieDriveUp, structure: 'post_office', minEra: 4 },
  { id: 'ct2_po_radio_tower', label: 'Postal Radio Tower Exchange', style: 'Space Age Telecom', fn: buildRadioTower, structure: 'post_office', minEra: 4 },
  { id: 'ct2_po_drone_hub', label: 'Drone-Pad Parcel Depot', style: 'Near-Future Logistics', fn: buildDroneHub, structure: 'post_office', minEra: 5 },
];
