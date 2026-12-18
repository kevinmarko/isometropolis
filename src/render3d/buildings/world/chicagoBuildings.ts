/**
 * `chicago_prairie` district theme (Chicago School & Prairie Skyline): 35 buildings (8 D1, 11 D2, 16 D3).
 * Registered in WORLD_STYLE_BUILDERS via this file's CHICAGO_ENTRIES array.
 *
 *  - D1 (8): Prairie School house, brick bungalow, greystone two-flat, balloon-frame cottage, Maxwell Street stalls,
 *    Wrigleyville tavern, Pullman rowhouses, Oak Park Queen Anne villa.
 *  - D2 (11): courtyard apartments, three-flat, Lincoln Park walk-up, Chicago-window loft, Gold Coast mansion,
 *    Astor Street townhouses, Fulton Market hall, jazz lounge, Reliance-style terracotta store, Sullivan ironwork
 *    corner store, light-court bank.
 *  - D3 (16): Willis, Hancock, Aon, Tribune, Wrigley, Board of Trade, Carbide & Carbon, 311 S Wacker, Two Prudential,
 *    Monadnock (offices); Aqua, Marina City, Lake Point, 860-880 Lake Shore Drive (apartments); Merchandise Mart;
 *    colonnaded bank tower.
 *
 * Contract: every vertex inside the lot, zero emissive when dark, far LOD keeps the crown, no coplanar faces.
 */
import type { GeoBatch, RGB } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, awning, cityWall, cornice, detail, farOnly, hvac, mansard, pad, parapet, pitchedRoof, waterTank } from '../kit.ts';
import { stratifiedIndex } from '../spatialVariety.ts';
import type { WorldStyleBuilderEntry } from '../worldStyles.ts';
import {
  COOL_LIT,
  dayGlassTint,
  RED_BEACON,
  WARM_LIT,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  emitWindowedBand,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import type { LotMetrics, Pt2 } from './shared.ts';
import {
  Face,
  arches,
  awningStripes,
  balcony,
  bladeSign,
  block,
  bush,
  door,
  fireEscape,
  front,
  lamp,
  panel,
  planter,
  right,
  sillLine,
} from './dressing.ts';

// ------------------------------------------------------------------ CHICAGO PALETTE

const BRICK = rgb('#b0583e'); // red common brick
const BRICK_DK = rgb('#8f4a39');
const BUFF = rgb('#dcc79a'); // cream "Chicago common" brick
const ROMAN = rgb('#b98a62'); // Roman brick of the Prairie School
const GREYSTONE = rgb('#b4b2a7');
const LIME = rgb('#e6dec8'); // Indiana limestone
const TERRA = rgb('#efe9d8'); // white terracotta
const TERRA_GREEN = rgb('#3f8264'); // Carbide & Carbon green
const SANDSTONE = rgb('#b78f6b');
const GOLD = rgb('#dcb44e');
const SLATE = rgb('#6f7a8c');
const TAR = rgb('#8a857b');
const ROOF_MEMBRANE = rgb('#464d56'); // recessed charcoal roof membrane (>22% luminance)
const MECH_DARK = rgb('#3c444e'); // lifted dark steel mechanical louver tone (>22% luminance)
const TILE = rgb('#bd6a46');
const IRON = rgb('#4f5967');
const STEEL_LT = rgb('#a5aeb9');
const GLASS = rgb('#5f8ba6');
const GLASS_PALE = rgb('#86aab4');
const GLASS_DK = rgb('#5f87a3');
const BRONZE_GL = rgb('#a89270');
const WOOD = rgb('#a97c50');
const CONCRETE = rgb('#c4bfb2');
const PAVE = rgb('#b3ada0');
const LAWN = rgb('#78b25a');
const DOOR_RED = rgb('#8e2f2a');
const DOOR_GREEN = rgb('#2f6a4a');
const DOOR_BLUE = rgb('#2d4f8e');
const COPPER = rgb('#62a891');
const NAVY = rgb('#27427e');
const LEAF = rgb('#4f9440');
const PAINTS: readonly RGB[] = [rgb('#c98e8b'), rgb('#8fae96'), rgb('#d2b36a'), rgb('#8aa4be')];
const AWN: readonly RGB[] = [rgb('#c43a31'), rgb('#2c63c4'), rgb('#e0a21c'), rgb('#2f8a52'), rgb('#8c48ac'), rgb('#e4dccb')];

// ------------------------------------------------------------------ SHARED HELPERS

interface Ctx {
  m: LotMetrics;
  f: Frame;
  W: number;
  D: number;
  hs: number;
  /** Gentle height factor for low-rise designs (0.85..1.1). */
  hl: number;
  wc: (c: RGB) => RGB;
  on: boolean;
  boarded: boolean;
}

function ctx(lot: Lot): Ctx {
  const m = lotMetrics(lot);
  const hs = Math.max(0.7, Math.min(1.3, m.heightScale / 1.64));
  return { m, f: lot.f, W: m.w, D: m.d, hs, hl: Math.min(1.1, Math.max(0.85, hs)), wc: m.wc, on: m.on, boarded: m.boarded };
}

/** Lot-wide paving or lawn, tops out at y = 0.01. */
function ground(lot: Lot, col: RGB): void {
  pad(lot.f, -lot.hu + 0.025, -lot.hv + 0.025, lot.hu - 0.025, lot.hv - 0.025, col, 0, 0.01);
}

const rect = (hw: number, hd: number) => (): Pt2[] => rectRing(-hw, -hd, hw, hd);
const rectAt = (cu: number, cv: number, hw: number, hd: number) => (): Pt2[] => rectRing(cu - hw, cv - hd, cu + hw, cv + hd);
/** Rectangle whose half extents scale from k0 at the foot to k1 at the crown. */
const taper = (hw: number, hd: number, k0: number, k1: number) => (t: number): Pt2[] => {
  const k = k0 + (k1 - k0) * t;
  return rectRing(-hw * k, -hd * k, hw * k, hd * k);
};

/** Rectangle with the four corners cut off by `c`, ordered like `rectRing` (outward normals). */
function chamferRing(hw: number, hd: number, c: number): Pt2[] {
  return [
    [hw - c, hd],
    [hw, hd - c],
    [hw, -hd + c],
    [hw - c, -hd],
    [-hw + c, -hd],
    [-hw, -hd + c],
    [-hw, hd - c],
    [-hw + c, hd],
  ];
}

/**
 * Half-mullion share of a bay on Chicago masonry (default 0.30 leaves a window only 40% of its bay; a night
 * measurement of the 16 tall designs gave the lowest lit-wall share of any theme, 0.135 to 0.18 for the stone towers).
 * 0.18 keeps the heavy piers and spandrels but gives a window 64% of the bay.
 */
const CHI_MULL = 0.18;

function spandrelH(fh: number, masonry: boolean): number {
  const s = masonry ? Math.max(0.03, Math.min(0.052, fh * 0.46)) : Math.max(0.02, Math.min(0.034, fh * 0.33));
  return Math.min(s, fh * 0.55);
}

/** Window bottom and height of every floor of a `levels` stack (aligns facade ornament with the panes). */
function rows(y0: number, h: number, n: number, masonry = true): Array<{ y: number; h: number }> {
  const fh = h / n;
  const sp = spandrelH(fh, masonry);
  return Array.from({ length: n }, (_, i) => ({ y: y0 + i * fh + sp, h: fh - sp }));
}

interface LevelOpts {
  office?: boolean;
  masonry?: boolean;
  topCol?: RGB;
  lit?: RGB;
  capH?: number;
}

/**
 * Walls of `n` floors between y0 and y0 + h: a solid spandrel and a mullioned glass band per floor (shared
 * `emitWindowedBand`, so near/far LOD and the lit-window schedule behave like every other district). The ring can
 * taper with height. Returns the top of the small solid cap, which carries `topCol` (the roof deck).
 */
function levels(
  f: Frame,
  ringFn: (t: number) => Pt2[],
  y0: number,
  h: number,
  n: number,
  wall: RGB,
  glass: RGB,
  m: LotMetrics,
  k: number,
  o: LevelOpts = {}
): number {
  const office = o.office ?? false;
  const masonry = o.masonry ?? !office;
  const fh = h / n;
  const sp = spandrelH(fh, masonry);
  const litCol = o.lit ?? (office ? COOL_LIT : WARM_LIT);
  const wallG = cityWall(f, wall);
  const seed = m.seed + k;
  let any = false;
  for (let i = 0; i < n; i++) {
    const ya = y0 + i * fh;
    const r0 = ringFn(i / n);
    const rm = ringFn((i + sp / fh) / n);
    const r1 = ringFn((i + 1) / n);
    emitLoft(f, f.b.s, r0, rm, ya, ya + sp, wallG, undefined, 0, false);
    const lit = emitWindowedBand(f, rm, r1, ya + sp, ya + fh, wallG, glass, litCol, m.on, i, n, seed, i === n - 1 && !any, office, masonry, masonry ? CHI_MULL : undefined);
    if (lit) any = true;
  }
  const yEnd = y0 + h;
  const capH = o.capH ?? Math.max(0.012, sp * 0.8);
  const rt = ringFn(1);
  emitLoft(f, f.b.s, rt, rt, yEnd, yEnd + capH, wallG, o.topCol ?? wallG, 0, true);
  return yEnd + capH;
}

/** Wooden water tank on a steel stand and a pair of air handlers: the Chicago roofscape. */
function roofKit(f: Frame, u: number, v: number, y: number, s = 1, units = 0): void {
  farOnly(f, () => f.box(f.b.s, u, y, v, 0.09 * s, 0.15 * s, 0.09 * s, WOOD, { top: shade(WOOD, 0.8) }));
  detail(f, () => {
    waterTank(f, u, v, y, s);
    for (let i = 0; i < units; i++) hvac(f, u - 0.14 * s * (i + 1), v + 0.02, y, 0.07, 0.05, 0.03);
  });
}

/** Neon tube sign: emissive 0.9-2.0 band when powered, a dull painted panel otherwise. */
function neon(f: Frame, face: Face, t0: number, t1: number, y0: number, y1: number, col: RGB, on: boolean, out = 0.006, e = 1.3): void {
  panel(f, face, t0, t1, y0, y1, on ? col : shade(col, 0.62), out, on ? e : 0, on ? f.b.e : f.b.s);
}

/** Vertical split mullions that turn a window into a Chicago window: wide fixed centre pane, narrow sashes. */
function chicagoWindows(f: Frame, face: Face, rws: ReadonlyArray<{ y: number; h: number }>, col: RGB, masonry = false): void {
  const half = face.half;
  const len = half * 2;
  const n = Math.max(1, Math.min(7, Math.round(len / 0.132)));
  const endPier = masonry ? Math.min(0.2, Math.max(0.12, 0.045 / len)) : Math.min(0.16, Math.max(0.055, 0.022 / len));
  const step = (1 - 2 * endPier) / n;
  const halfMul = n > 1 ? step * (masonry ? 0.3 : 0.16) : 0;
  detail(f, () => {
    for (let k = 0; k < n; k++) {
      const c0 = endPier + k * step;
      const c1 = c0 + step;
      const w0 = k === 0 ? c0 : c0 + halfMul;
      const w1 = k === n - 1 ? c1 : c1 - halfMul;
      const a = (w0 - 0.5) * len;
      const b = (w1 - 0.5) * len;
      const q = (b - a) * 0.22;
      for (const r of rws) {
        panel(f, face, a + q - 0.003, a + q + 0.003, r.y, r.y + r.h, col, 0.003);
        panel(f, face, b - q - 0.003, b - q + 0.003, r.y, r.y + r.h, col, 0.003);
      }
    }
  });
}

/** Elevated "L" structure: steel deck on trestle columns with rails and, optionally, a silver-and-red car. */
function elTrack(f: Frame, a0: number, a1: number, c: number, y: number, alongV: boolean, on: boolean, train: boolean): void {
  const len = a1 - a0;
  if (len < 0.3) return;
  const mid = (a0 + a1) / 2;
  const bx = (bat: GeoBatch, a: number, yy: number, b: number, sa: number, sy: number, sb: number, col: RGB, o: { top?: RGB; e?: number } = {}): void => {
    if (alongV) f.box(bat, b, yy, a, sb, sy, sa, col, o);
    else f.box(bat, a, yy, b, sa, sy, sb, col, o);
  };
  bx(f.b.s, mid, y - 0.026, c, len, 0.026, 0.07, IRON, { top: shade(IRON, 1.2) });
  detail(f, () => {
    for (const s of [-1, 1]) bx(f.b.m, mid, y, c + s * 0.022, len, 0.007, 0.006, STEEL_LT);
    const n = Math.max(2, Math.round(len / 0.36));
    for (let i = 0; i <= n; i++) {
      const a = a0 + 0.02 + ((len - 0.04) * i) / n;
      bx(f.b.s, a, 0.0, c - 0.026, 0.012, y - 0.026, 0.012, IRON);
      bx(f.b.s, a, 0.0, c + 0.026, 0.012, y - 0.026, 0.012, IRON);
      bx(f.b.s, a, y - 0.04, c, 0.014, 0.014, 0.075, shade(IRON, 1.12));
    }
  });
  if (train) {
    const ca = mid + len * 0.12;
    bx(f.b.s, ca, y + 0.008, c, Math.min(0.3, len * 0.55), 0.046, 0.054, rgb('#d3dae0'), { top: rgb('#eef1f3') });
    bx(f.b.s, ca, y + 0.016, c, Math.min(0.3, len * 0.55) + 0.004, 0.008, 0.058, rgb('#c93c34'));
    if (on) bx(f.b.e, ca, y + 0.03, c, Math.min(0.3, len * 0.55) * 0.9, 0.014, 0.058, rgb('#e9f4ff'), { e: 0.2 });
    else bx(f.b.s, ca, y + 0.03, c, Math.min(0.3, len * 0.55) * 0.9, 0.014, 0.058, rgb('#3d4d5c'));
  }
}

/** Plinth ring that stands 0.007 proud of the walls (water table). */
function waterTable(f: Frame, hw: number, hd: number, y: number, h: number, col: RGB): void {
  f.rbox(f.b.s, -hw - 0.007, -hd - 0.007, hw + 0.007, hd + 0.007, y, h, col, { top: shade(col, 1.06) });
}

/** String course proud of the walls. */
function belt(f: Frame, hw: number, hd: number, y: number, col: RGB, h = 0.011, out = 0.006): void {
  f.rbox(f.b.s, -hw - out, -hd - out, hw + out, hd + out, y, h, col, { top: shade(col, 1.06) });
}

/** Tower base: paving, kerb lamps and corner planters. Always emits a lamp when powered. */
function towerLife(lot: Lot, m: LotMetrics, pave: RGB): void {
  ground(lot, m.wc(pave));
  if (m.boarded) return;
  const { f, hu, hv } = lot;
  lamp(f, -hu + 0.07, 0.01, hv - 0.06, m.on, 0.13);
  lamp(f, hu - 0.07, 0.01, hv - 0.06, m.on, 0.13);
  if (hu >= 0.9) {
    for (const s of [-1, 1]) planter(f, s * (hu - 0.14), 0.01, hv - 0.1, LIME, LEAF, 0.04);
    for (const s of [-0.45, 0.45]) bush(f, s * hu, 0.01, hv - 0.075, 0.03, shade(LEAF, 0.9), 0.03);
  }
}

/** Tall radio mast with a beacon. Part of the silhouette, so it is never near-only. */
function mast(f: Frame, u: number, v: number, y: number, h: number, on: boolean, col: RGB = STEEL_LT): void {
  f.cyl(f.b.m, u, y, v, 0.009, h, col, 5, 0.004);
  emitSpireBeacon(f, u, v, y + h, 0.012, 0.045, on, RED_BEACON);
}

/** Lit crown glow: a steady architectural accent (2.5+), dark when the lot is unpowered. */
function glowBand(f: Frame, ring: Pt2[], y0: number, y1: number, col: RGB, on: boolean): void {
  emitLoft(f, on ? f.b.e : f.b.s, ring, ring, y0, y1, on ? col : shade(col, 0.7), undefined, on ? 2.6 : 0, false);
}

/** Round-topped conical roof or spire on a drum. */
function coneRoof(f: Frame, u: number, v: number, y: number, r: number, h: number, col: RGB, seg = 8): void {
  f.cyl(f.b.s, u, y, v, r, h, col, seg, 0.006, shade(col, 1.1));
}

const paint = (lot: Lot, salt: number): RGB => PAINTS[stratifiedIndex(lot.tx, lot.ty, PAINTS.length, salt)];

const dayGlass = (g: RGB, on: boolean): RGB => dayGlassTint(g, WARM_LIT, on, 0.15);

/** Lit fanlight over a front door (residential band): glass by day, a warm porch glow at night. */
function doorGlow(f: Frame, face: Face, t: number, y: number, w: number, h: number, on: boolean): void {
  panel(f, face, t - w * 0.3, t + w * 0.3, y + h * 0.3, y + h * 0.88, dayGlass(GLASS, on), 0.0105, on ? 0.7 : 0, f.b.g);
}

/** Wide cantilevered timber eave soffit & fascia slab under a Prairie roof (near only). */
function cantileverEaves(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, ov: number, timber: RGB, trim: RGB): void {
  detail(f, () => {
    f.rbox(f.b.s, u0 - ov, v0 - ov, u1 + ov, v1 + ov, y - 0.012, 0.009, timber, { top: trim });
  });
}

/** Horizontal terracotta or stone spandrel moldings & window sill bands across floors (near only). */
function spandrelMoldings(f: Frame, face: Face, rws: ReadonlyArray<{ y: number; h: number }>, col: RGB, tOff = 0, out = 0.0048): void {
  detail(f, () => {
    for (const r of rws) {
      panel(f, face, tOff - face.half + 0.012, tOff + face.half - 0.012, r.y - 0.008, r.y - 0.002, col, out);
    }
  });
}

/** Ornate stone arched portal with paired pilasters, keystone hood and glazed fanlight (near only). */
function ornateArchEntry(f: Frame, face: Face, t: number, y: number, w: number, h: number, doorCol: RGB, stoneCol: RGB, on: boolean, out = 0.0045): void {
  detail(f, () => {
    const pw = w * 0.16;
    panel(f, face, t - w * 0.62, t + w * 0.62, y, y + h + 0.018, stoneCol, out);
    panel(f, face, t - w * 0.62, t - w * 0.62 + pw, y, y + h + 0.014, shade(stoneCol, 1.08), out + 0.0025);
    panel(f, face, t + w * 0.62 - pw, t + w * 0.62, y, y + h + 0.014, shade(stoneCol, 1.08), out + 0.0025);
    panel(f, face, t - w * 0.42, t + w * 0.42, y, y + h * 0.72, doorCol, out + 0.0022);
    panel(f, face, t - w * 0.36, t + w * 0.36, y + h * 0.74, y + h + 0.006, dayGlassTint(GLASS, WARM_LIT, on, 0.15), out + 0.0028, on ? 0.65 : 0, f.b.g);
    panel(f, face, t - w * 0.68, t + w * 0.68, y + h + 0.018, y + h + 0.03, shade(stoneCol, 1.06), out + 0.003);
    panel(f, face, t - 0.01, t + 0.01, y + h + 0.014, y + h + 0.036, shade(stoneCol, 1.12), out + 0.0045);
  });
}

/** Inset dark roof membrane inside a parapet or roof rim. */
function roofMembrane(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, col: RGB = ROOF_MEMBRANE): void {
  if (hw > 0.04 && hd > 0.04) f.flat(f.b.s, cu - hw + 0.02, cv - hd + 0.02, cu + hw - 0.02, cv + hd - 0.02, y, col);
}

/** Modern glass tower recessed lobby curtain wall with slender mullions (dayGlassTint). */
function podiumLobby(f: Frame, cu: number, cv: number, hw: number, hd: number, y0: number, h: number, glassCol: RGB, litCol: RGB, trimCol: RGB, on: boolean): void {
  const gl = dayGlassTint(glassCol, litCol, on, 0.15);
  f.box(f.b.g, cu, y0, cv, hw * 1.92, h, hd * 1.92, gl, { e: on ? 0.2 : 0 });
  detail(f, () => {
    const n = Math.max(3, Math.round((hw * 2) / 0.14));
    for (let i = 0; i <= n; i++) {
      const u = cu - hw * 0.88 + (hw * 1.76 * i) / n;
      f.box(f.b.m, u, y0 + 0.002, cv + hd * 0.97 + 0.002, 0.008, h - 0.004, 0.008, trimCol);
      f.box(f.b.m, u, y0 + 0.002, cv - hd * 0.97 - 0.002, 0.008, h - 0.004, 0.008, trimCol);
    }
  });
}

// ------------------------------------------------------------------ SMALL SHAPES

/** Lean-to roof sloping along u: low edge at uLow, high edge at uHigh. */
function shedU(f: Frame, uLow: number, uHigh: number, v0: number, v1: number, yLow: number, yHigh: number, col: RGB, endCol: RGB): void {
  const s = f.b.s;
  if (uLow < uHigh) {
    f.quad(s, [uLow, yLow, v1], [uHigh, yHigh, v1], [uHigh, yHigh, v0], [uLow, yLow, v0], col);
    f.tri(s, [uLow, yLow, v1], [uHigh, yLow, v1], [uHigh, yHigh, v1], endCol);
    f.tri(s, [uHigh, yLow, v0], [uLow, yLow, v0], [uHigh, yHigh, v0], endCol);
  } else {
    f.quad(s, [uLow, yLow, v0], [uHigh, yHigh, v0], [uHigh, yHigh, v1], [uLow, yLow, v1], col);
    f.tri(s, [uHigh, yLow, v1], [uLow, yLow, v1], [uHigh, yHigh, v1], endCol);
    f.tri(s, [uLow, yLow, v0], [uHigh, yLow, v0], [uHigh, yHigh, v0], endCol);
  }
}

/** Lean-to roof sloping along v: low edge at vLow, high edge at vHigh. */
function shedV(f: Frame, vLow: number, vHigh: number, u0: number, u1: number, yLow: number, yHigh: number, col: RGB, endCol: RGB): void {
  const s = f.b.s;
  if (vLow < vHigh) {
    f.quad(s, [u0, yHigh, vHigh], [u1, yHigh, vHigh], [u1, yLow, vLow], [u0, yLow, vLow], col);
    f.tri(s, [u1, yLow, vHigh], [u1, yLow, vLow], [u1, yHigh, vHigh], endCol);
    f.tri(s, [u0, yLow, vLow], [u0, yLow, vHigh], [u0, yHigh, vHigh], endCol);
  } else {
    f.quad(s, [u0, yLow, vLow], [u1, yLow, vLow], [u1, yHigh, vHigh], [u0, yHigh, vHigh], col);
    f.tri(s, [u1, yLow, vLow], [u1, yLow, vHigh], [u1, yHigh, vHigh], endCol);
    f.tri(s, [u0, yLow, vHigh], [u0, yLow, vLow], [u0, yHigh, vHigh], endCol);
  }
}

/** Entry steps rising toward the wall at v = vWall (step 0 is the highest). */
function stoop(f: Frame, u: number, vWall: number, w: number, n: number, stepH: number, depth: number, col: RGB, topCol: RGB): void {
  for (let i = 0; i < n; i++) {
    f.box(f.b.s, u, 0.01, vWall + depth * (i + 0.5), w, stepH * (n - i), depth, col, { top: topCol });
  }
}

/** Iron area railing along u at v. */
function ironRail(f: Frame, u0: number, u1: number, v: number, h = 0.03, y = 0.01): void {
  if (u1 - u0 < 0.05) return;
  detail(f, () => {
    f.box(f.b.m, (u0 + u1) / 2, y + h, v, u1 - u0, 0.005, 0.006, IRON);
    const n = Math.max(1, Math.round((u1 - u0) / 0.07));
    for (let i = 0; i <= n; i++) f.box(f.b.m, u0 + ((u1 - u0) * i) / n, y, v, 0.005, h, 0.005, IRON);
  });
}

// ------------------------------------------------------------------ D1: LOW DENSITY (8)

// Prairie School house after Frank Lloyd Wright's Robie House (Hyde Park, 1910): long Roman-brick block, limestone belts,
// deep hipped eaves, low terrace walls with urns.
export function buildChiPrairieHouse(lot: Lot): void {
  const { m, f, W, D, hl, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(LAWN));
  const y0 = 0.012;
  const hw = W * 0.38;
  const hd = D * 0.2;
  waterTable(f, hw, hd, y0, 0.03, wc(LIME));
  const h2 = 0.2 * hl;
  const top = levels(f, rect(hw, hd), y0, h2, 2, wc(ROMAN), GLASS, m, 1, { topCol: wc(LIME) });
  belt(f, hw, hd, y0 + h2 / 2 + 0.004, wc(LIME));
  pitchedRoof(f, -hw, -hd, hw, hd, top, 0.07 * hl, wc(TILE), {
    kind: 'hip', overhang: 0.075, thickness: 0.016, trim: wc(LIME), chimney: { u: hw * 0.12, v: 0, col: wc(ROMAN), h: 0.11 },
  });
  cantileverEaves(f, -hw, -hd, hw, hd, top, 0.085, wc(WOOD), wc(LIME));
  const wcu = hw * 0.55;
  const wcv = hd + D * 0.09;
  const whw = hw * 0.36;
  const whd = D * 0.1;
  const wtop = levels(f, rectAt(wcu, wcv, whw, whd), y0, 0.1, 1, wc(ROMAN), GLASS, m, 2, { topCol: wc(LIME) });
  pitchedRoof(f, wcu - whw, wcv - whd, wcu + whw, wcv + whd, wtop, 0.04, wc(TILE), { kind: 'hip', overhang: 0.05, trim: wc(LIME) });
  cantileverEaves(f, wcu - whw, wcv - whd, wcu + whw, wcv + whd, wtop, 0.055, wc(WOOD), wc(LIME));
  sillLine(f, front(hw, hd), y0 + h2 * 0.5 + 0.008, wc(LIME), 0.009, 0.008);
  sillLine(f, right(hw, hd), y0 + h2 * 0.5 + 0.008, wc(LIME), 0.009, 0.008);
  if (m.boarded) return;
  door(f, front(hw, hd), -hw * 0.35, y0 + 0.034, 0.05, 0.062, wc(DOOR_RED), wc(LIME));
  doorGlow(f, front(hw, hd), -hw * 0.35, y0 + 0.034, 0.05, 0.062, on);
  for (const [a, b] of [[-hu + 0.05, -0.07], [0.07, hu - 0.05]]) {
    f.rbox(f.b.s, a, hv - 0.075, b, hv - 0.06, 0.01, 0.03, wc(LIME), { top: wc(LIME) });
  }
  planter(f, -hu + 0.065, 0.04, hv - 0.0675, wc(LIME), LEAF, 0.03);
  planter(f, hu - 0.065, 0.04, hv - 0.0675, wc(LIME), LEAF, 0.03);
  planter(f, -hw * 0.72, 0.012, hd + 0.036, wc(LIME), LEAF, 0.024);
  planter(f, hw * 0.05, 0.012, hd + 0.036, wc(LIME), LEAF, 0.024);
  pad(f, -0.045, hd + 0.01, 0.045, hv - 0.075, wc(CONCRETE), 0.01, 0.006);
  lamp(f, 0.12, 0.01, hv - 0.068, on, 0.1);
}

// Chicago bungalow: the 1910s-30s one-and-a-half storey brick house, side-gabled with a front dormer and a gabled stoop.
export function buildChiBrickBungalow(lot: Lot): void {
  const { m, f, W, D, hl, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(LAWN));
  const y0 = 0.012;
  const hw = W * 0.3;
  const hd = D * 0.3;
  const brick = wc(m.seed % 2 === 0 ? BRICK : BRICK_DK);
  waterTable(f, hw, hd, y0, 0.026, wc(LIME));
  const top = levels(f, rect(hw, hd), y0, 0.13 * hl, 1, brick, GLASS, m, 3, { topCol: brick });
  pitchedRoof(f, -hw, -hd, hw, hd, top, 0.1 * hl, wc(SLATE), {
    kind: 'gable', ridgeU: true, overhang: 0.035, gableWall: brick, trim: wc(LIME), dormers: 1, lit: m.boarded ? 0 : lot.lit, seed: m.seed + 4,
    chimney: { u: hw * 0.5, v: -hd * 0.25, col: wc(BRICK_DK), h: 0.1 },
  });
  cantileverEaves(f, -hw, -hd, hw, hd, top, 0.042, wc(WOOD), wc(LIME));
  sillLine(f, front(hw, hd), y0 + 0.032, wc(LIME), 0.008, 0.01);
  sillLine(f, right(hw, hd), y0 + 0.032, wc(LIME), 0.008, 0.01);
  if (m.boarded) return;
  const pu = -hw * 0.25;
  f.rbox(f.b.s, pu - 0.07, hd, pu + 0.07, hd + 0.09, y0, 0.03, wc(LIME), { top: wc(CONCRETE) });
  for (const s of [-1, 1]) f.box(f.b.s, pu + s * 0.062, y0 + 0.03, hd + 0.08, 0.016, 0.06, 0.016, brick, { top: wc(LIME) });
  f.gable(f.b.s, pu, y0 + 0.088, hd + 0.045, 0.16, 0.1, 0.045, wc(SLATE), false, 0.01);
  door(f, front(hw, hd), pu, y0 + 0.03, 0.04, 0.06, wc(DOOR_GREEN), wc(LIME));
  doorGlow(f, front(hw, hd), pu, y0 + 0.03, 0.04, 0.06, on);
  planter(f, pu + 0.12, 0.012, hd + 0.04, wc(LIME), LEAF, 0.024);
  planter(f, -hu + 0.08, 0.012, hv - 0.095, wc(LIME), LEAF, 0.024);
  const wood = rgb('#ece8dc');
  for (const [a, b] of [[-hu + 0.05, -0.07], [0.07, hu - 0.05]]) f.rbox(f.b.s, a, hv - 0.07, b, hv - 0.062, 0.01, 0.026, wood);
  pad(f, -0.04, hd + 0.09, 0.04, hv - 0.07, wc(CONCRETE), 0.01, 0.006);
  lamp(f, hu - 0.08, 0.01, hv - 0.07, on, 0.1);
}

// Greystone two-flat: Chicago's raised-basement limestone two-flat with a bay, bracketed cornice and tar roof with water tank.
export function buildChiGreystoneTwoFlat(lot: Lot): void {
  const { m, f, W, D, hl, wc, on } = ctx(lot);
  const { hv } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.34;
  const hd = D * 0.4;
  const stone = wc(rgb('#a9acb2'));
  waterTable(f, hw, hd, y0, 0.05, wc(rgb('#858890')));
  const h2 = 0.24 * hl;
  const y1 = y0 + 0.05;
  const roofCoat = wc(rgb('#d6d1c4'));
  const top = levels(f, rect(hw, hd), y1, h2, 2, stone, GLASS, m, 5, { topCol: roofCoat });
  const ct = cornice(f, -hw, -hd, hw, hd, top, wc(LIME), 0.022, 0.026);
  parapet(f, -hw, -hd, hw, hd, ct, 0.026, 0.018, wc(LIME));
  roofMembrane(f, 0, 0, hw, hd, ct + 0.003);
  roofKit(f, -hw * 0.45, -hd * 0.4, ct + 0.003, 0.85, 0);
  const bu = -hw * 0.4;
  const bw = hw * 0.5;
  const rws = rows(y1, h2, 2);
  // bay-front bulge in the same grey stone, capped with its own little cornice
  f.box(f.b.s, bu, y1, hd + 0.03, bw, h2 + 0.01, 0.06, stone, { top: stone });
  f.box(f.b.s, bu, y1 + h2 + 0.01, hd + 0.03, bw + 0.03, 0.016, 0.075, wc(LIME), { top: wc(LIME) });
  for (const r of rws) {
    f.box(f.b.g, bu, r.y + r.h * 0.05, hd + 0.0625, bw * 0.78, r.h * 0.9, 0.005, dayGlass(GLASS, on), { e: on ? 0.55 : 0 });
  }
  sillLine(f, front(hw, hd), y1 + h2 / 2 + 0.01, wc(LIME), 0.008, 0.01);
  sillLine(f, right(hw, hd), y1 + h2 / 2 + 0.01, wc(LIME), 0.008, 0.01);
  f.box(f.b.s, hw * 0.4, ct + 0.003, -hd * 0.3, 0.12, 0.03, 0.09, wc(rgb('#8d8f95')), { top: wc(rgb('#9ea1a8')) });
  if (m.boarded) return;
  ornateArchEntry(f, front(hw, hd), hw * 0.5, y1 + 0.003, 0.055, 0.075, wc(DOOR_BLUE), wc(LIME), on);
  stoop(f, hw * 0.5, hd + 0.0, 0.1, 3, 0.017, 0.03, wc(LIME), wc(CONCRETE));
  ironRail(f, -hw, hw * 0.5 - 0.07, hv - 0.06);
  ironRail(f, hw * 0.5 + 0.07, hw, hv - 0.06);
  lamp(f, hw * 0.5 + 0.1, 0.01, hd + 0.1, on, 0.1);
}

// Balloon-frame workers' cottage: the narrow gable-front clapboard house of 1880s Chicago, raised on a brick basement.
export function buildChiWorkersCottage(lot: Lot): void {
  const { m, f, W, D, hl, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(LAWN));
  const y0 = 0.012;
  const hw = W * 0.24;
  const hd = D * 0.3;
  const clap = wc(paint(lot, 3053));
  waterTable(f, hw, hd, y0, 0.04, wc(BRICK_DK));
  const y1 = y0 + 0.04;
  const top = levels(f, rect(hw, hd), y1, 0.12 * hl, 1, clap, GLASS, m, 6, { masonry: false, topCol: clap });
  const sh = wc(rgb('#7b6551'));
  pitchedRoof(f, -hw, -hd, hw, hd, top, 0.11 * hl, sh, {
    kind: 'gable', ridgeU: false, overhang: 0.03, gableWall: clap, trim: wc(LIME), chimney: { u: hw * 0.45, v: -hd * 0.3, col: wc(BRICK), h: 0.08 },
  });
  cantileverEaves(f, -hw, -hd, hw, hd, top, 0.034, wc(WOOD), wc(LIME));
  // clapboard courses in the spandrel
  for (const face of [front(hw, hd), right(hw, hd)]) {
    for (let i = 0; i < 3; i++) panel(f, face, -face.half + 0.01, face.half - 0.01, y1 + 0.007 + i * 0.011, y1 + 0.01 + i * 0.011, shade(clap, 0.8), 0.0035);
  }
  // kitchen lean-to
  const ku = -hw - 0.07;
  const wtop = levels(f, rectAt(ku, -hd * 0.1, 0.075, hd * 0.4), y1, 0.08, 1, clap, GLASS, m, 7, { masonry: false, topCol: clap });
  shedU(f, ku - 0.09, -hw + 0.012, -hd * 0.5 - 0.01, hd * 0.3 + 0.01, wtop, wtop + 0.03, sh, shade(clap, 0.85));
  if (m.boarded) return;
  door(f, front(hw, hd), 0, y1 + 0.003, 0.04, 0.062, wc(DOOR_GREEN), wc(LIME));
  doorGlow(f, front(hw, hd), 0, y1 + 0.003, 0.04, 0.062, on);
  stoop(f, 0, hd, 0.09, 3, 0.013, 0.026, wc(WOOD), wc(WOOD));
  const wh = rgb('#ece8dc');
  detail(f, () => {
    f.box(f.b.s, 0, 0.02, hv - 0.07, 2 * (hu - 0.08), 0.006, 0.006, wh);
    const n = Math.max(3, Math.round((hu - 0.08) / 0.045));
    for (let i = 0; i <= n * 2; i++) {
      const u = -(hu - 0.08) + ((hu - 0.08) * i) / n;
      if (Math.abs(u) > 0.05) f.box(f.b.s, u, 0.01, hv - 0.07, 0.008, 0.03, 0.006, wh);
    }
  });
  lamp(f, hu - 0.09, 0.01, hv - 0.075, on, 0.09);
}

// Maxwell Street Market (Near West Side): open-air pushcart and tarp stalls in front of a brick shop, bulb strings and a pole sign.
export function buildChiMaxwellMarket(lot: Lot): void {
  const { m, f, W, D, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(rgb('#968f86')));
  const y0 = 0.012;
  const sw = W * 0.44;
  const sd = D * 0.09;
  const cv = -hv + 0.04 + sd;
  const brick = wc(BRICK);
  const top = levels(f, rectAt(0, cv, sw, sd), y0, 0.16, 1, brick, GLASS, m, 8, { topCol: brick });
  shedV(f, cv + sd + 0.02, cv - sd, -sw - 0.01, sw + 0.01, top, top + 0.05, wc(rgb('#8f9ba5')), shade(brick, 0.9));
  panel(f, { side: 0, plane: cv + sd, half: sw }, -sw * 0.6, sw * 0.6, y0 + 0.1, y0 + 0.135, wc(rgb('#ece4d0')), 0.004);
  neon(f, { side: 0, plane: cv + sd, half: sw }, -sw * 0.35, sw * 0.35, y0 + 0.108, y0 + 0.127, rgb('#e23b32'), m.on, 0.008, 1.2);
  if (m.boarded) return;
  const n = Math.max(2, Math.floor((W - 0.1) / 0.34));
  const step = (W * 0.9) / n;
  const rowsV = [cv + sd + 0.15 + D * 0.02, cv + sd + 0.15 + D * 0.2];
  let k = 0;
  for (const v of rowsV) {
    for (let i = 0; i < n; i++, k++) {
      const u = -W * 0.45 + (i + 0.5) * step;
      const hwS = step * 0.4;
      if (v + 0.06 > hv - 0.08) continue;
      f.box(f.b.s, u, y0, v, hwS * 1.8, 0.032, 0.05, wc(WOOD), { top: wc(rgb('#d9cfae')) });
      const ci = stratifiedIndex(lot.tx + i, lot.ty + (v > 0 ? 1 : 0), AWN.length, 3052 + k);
      const ca = AWN[ci];
      awningStripes(f, { side: 0, plane: v - 0.04, half: hwS }, u - hwS, u + hwS, y0 + 0.075, ca, rgb('#f0ebdd'), 4, 0.09, 0.03);
      detail(f, () => {
        for (const s of [-1, 1]) {
          f.box(f.b.m, u + s * hwS * 0.95, y0, v + 0.05, 0.006, 0.075, 0.006, IRON);
          f.box(f.b.m, u + s * hwS * 0.95, y0, v - 0.04, 0.006, 0.105, 0.006, IRON);
        }
        for (let g = 0; g < 3; g++) f.box(f.b.s, u - hwS * 0.8 + g * hwS * 0.8, y0 + 0.032, v, 0.03, 0.018, 0.03, [AWN[0], AWN[2], AWN[3]][(g + k) % 3]);
        if (on) for (let g = 0; g < 3; g++) f.box(f.b.e, u - hwS * 0.7 + g * hwS * 0.7, y0 + 0.066, v + 0.052, 0.01, 0.01, 0.01, WARM_LIT, { e: 2.6 });
      });
    }
  }
  detail(f, () => {
    f.box(f.b.s, hu - 0.1, y0, hv - 0.12, 0.05, 0.03, 0.04, wc(WOOD), { top: wc(WOOD) });
    f.box(f.b.s, hu - 0.1, y0 + 0.03, hv - 0.12, 0.04, 0.026, 0.035, wc(rgb('#8a6a46')));
  });
  const pu = -hu + 0.1;
  f.box(f.b.m, pu, 0.01, hv - 0.1, 0.012, 0.3, 0.012, IRON);
  detail(f, () => {
    f.box(f.b.m, pu, 0.256, hv - 0.1, 0.128, 0.004, 0.018, IRON);
    f.box(f.b.m, pu, 0.33, hv - 0.1, 0.128, 0.004, 0.018, IRON);
  });
  f.box(on ? f.b.e : f.b.s, pu, 0.26, hv - 0.1, 0.12, 0.07, 0.014, on ? rgb('#ffb02e') : rgb('#c98d28'), { e: on ? 1.3 : 0 });
  lamp(f, hu - 0.06, 0.01, hv - 0.06, on, 0.12);
}

// Wrigleyville corner tavern: two-storey cream-brick bar with Cubs-blue awning, neon, rooftop bleachers and the Addison "L" alongside.
export function buildChiWrigleyTavern(lot: Lot): void {
  const { m, f, W, D, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const cu = -W * 0.06;
  const hw = W * 0.32;
  const hd = D * 0.3;
  const top = levels(f, rectAt(cu, 0, hw, hd), y0, 0.26, 2, wc(BUFF), GLASS, m, 9, { topCol: wc(ROOF_MEMBRANE) });
  parapet(f, cu - hw, -hd, cu + hw, hd, top, 0.035, 0.02, wc(LIME));
  roofMembrane(f, cu, 0, hw, hd, top + 0.003);
  spandrelMoldings(f, { side: 0, plane: hd, half: hw }, rows(y0, 0.26, 2), wc(LIME), cu);
  const fr: Face = { side: 0, plane: hd, half: hw };
  const rt: Face = { side: 1, plane: cu + hw, half: hd };
  // bleachers
  const bu0 = cu - hw * 0.72;
  const bu1 = cu + hw * 0.72;
  for (let i = 0; i < 3; i++) {
    const v1 = -0.03 - i * 0.05;
    f.rbox(f.b.s, bu0, v1 - 0.05, bu1, v1, top, 0.022 * (i + 1), wc(rgb('#2f58b8')), { top: wc(rgb('#f1f0ea')) });
  }
  roofKit(f, cu + hw * 0.5, hd * 0.45, top, 0.8, 0);
  if (m.boarded) return;
  detail(f, () => {
    for (let i = 0; i < 3; i++) for (let g = 0; g < 4; g++) {
      const u = bu0 + (g + 0.5) * ((bu1 - bu0) / 4);
      f.box(f.b.s, u, top + 0.022 * (i + 1), -0.055 - i * 0.05, 0.014, 0.014, 0.012, g % 2 === 0 ? rgb('#d94a3e') : rgb('#f4f4f0'));
    }
    f.box(f.b.m, cu, top + 0.003, 0.0, bu1 - bu0, 0.02, 0.005, IRON);
  });
  awning(f, 0, cu - hw * 0.9, cu + hw * 0.9, hd, y0 + 0.095, 0.05, wc(NAVY), 0.022);
  door(f, fr, cu - hw * 0.4, y0 + 0.012, 0.055, 0.08, wc(DOOR_RED), wc(LIME));
  doorGlow(f, fr, cu - hw * 0.4, y0 + 0.012, 0.055, 0.08, on);
  neon(f, fr, cu + hw * 0.1, cu + hw * 0.75, y0 + 0.135, y0 + 0.165, rgb('#ff4338'), on, 0.006, 1.3);
  bladeSign(f, rt, -0.05, y0 + 0.14, 0.13, rgb('#3d7bff'), on, 0.04, 1.4);
  elTrack(f, -hv + 0.1, hv - 0.1, hu - 0.09, 0.22, true, on, true);
  lamp(f, cu - hw - 0.05, 0.01, hd - 0.05, on, 0.1);
}

// Pullman rowhouses (1880s company town): four red-brick units alternating front-gable slate roofs and mansards.
export function buildChiPullmanRowhouse(lot: Lot): void {
  const { m, f, W, D, hl, wc, on } = ctx(lot);
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hwT = W * 0.46;
  const hd = D * 0.26;
  const gap = 0.004;
  const n = 4;
  const uw = (2 * hwT - gap * (n - 1)) / n;
  const bricks = [BRICK, BRICK_DK, BUFF, BRICK];
  const roofs = [SLATE, TILE, rgb('#5f7f88'), rgb('#7a4a3c')];
  for (let i = 0; i < n; i++) {
    const cu = -hwT + uw / 2 + i * (uw + gap);
    const brick = wc(bricks[i]);
    const nf = i % 2 === 0 ? 2 : 3;
    const top = levels(f, rectAt(cu, 0, uw / 2, hd), y0, (nf === 2 ? 0.2 : 0.29) * hl, nf, brick, GLASS, m, 10 + i, { topCol: brick });
    pitchedRoof(f, cu - uw / 2, -hd, cu + uw / 2, hd, top, (0.07 + 0.02 * (i % 3)) * hl, wc(roofs[i]), {
      kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: brick, trim: wc(LIME), ridgeCap: true,
      chimney: { u: cu + (i % 2 === 0 ? 1 : -1) * uw * 0.28, v: -hd * 0.3, col: wc(BRICK_DK), h: 0.09 },
    });
    sillLine(f, { side: 0, plane: hd, half: uw / 2 }, y0 + 0.09, wc(LIME), 0.008, 0.006);
    if (!m.boarded) {
      door(f, { side: 0, plane: hd, half: uw / 2 }, cu, y0 + 0.012, 0.04, 0.062, wc([DOOR_RED, DOOR_GREEN, DOOR_BLUE, DOOR_RED][i]), wc(LIME));
      stoop(f, cu, hd, 0.07, 2, 0.01, 0.024, wc(LIME), wc(CONCRETE));
      if (i % 2 === 0) planter(f, cu - uw * 0.25, 0.012, hd + 0.03, wc(LIME), LEAF, 0.018);
    }
  }
  if (!m.boarded) lamp(f, lot.hu - 0.07, 0.01, lot.hv - 0.06, on, 0.11);
}

// Oak Park Queen Anne villa (the Frank Lloyd Wright neighbourhood's Victorian stock): corner turret, cross gables, wraparound porch.
export function buildChiOakParkQueenAnne(lot: Lot): void {
  const { m, f, W, D, hl, wc, on } = ctx(lot);
  ground(lot, wc(LAWN));
  const y0 = 0.012;
  const cu = -W * 0.06;
  const cv = -D * 0.08;
  const hw = W * 0.31;
  const hd = D * 0.25;
  const body = wc(paint(lot, 3054));
  const body2 = wc(PAINTS[(stratifiedIndex(lot.tx, lot.ty, PAINTS.length, 3054) + 1) % PAINTS.length]);
  const roofC = wc(rgb('#5f7f88'));
  const top = levels(f, rectAt(cu, cv, hw, hd), y0, 0.3 * hl, 3, body, GLASS, m, 14, { masonry: false, topCol: body });
  pitchedRoof(f, cu - hw, cv - hd, cu + hw, cv + hd, top, 0.15 * hl, roofC, {
    kind: 'hip', overhang: 0.03, trim: wc(LIME), chimney: { u: cu - hw * 0.3, v: cv, col: wc(BRICK), h: 0.1 },
  });
  cantileverEaves(f, cu - hw, cv - hd, cu + hw, cv + hd, top, 0.038, wc(WOOD), wc(LIME));
  sillLine(f, { side: 0, plane: cv + hd, half: hw }, y0 + 0.1 * hl, wc(LIME), 0.008, 0.008);
  const wu = cu - hw * 0.38;
  const wv = cv + hd;
  const wtop = levels(f, rectAt(wu, wv, hw * 0.42, D * 0.08), y0, 0.27 * hl, 3, body2, GLASS, m, 15, { masonry: false, topCol: body2 });
  pitchedRoof(f, wu - hw * 0.42, wv - D * 0.08, wu + hw * 0.42, wv + D * 0.08, wtop, 0.12 * hl, roofC, { kind: 'gable', ridgeU: false, overhang: 0.025, gableWall: wc(rgb('#e3d7b8')) });
  const r = Math.min(hw, hd) * 0.33;
  const tu = cu + hw * 0.88;
  const tv = cv + hd * 0.95;
  const ttop = levels(f, () => regularRing(8, r, r, Math.PI / 8, tu, tv), y0, 0.4 * hl, 4, body2, GLASS, m, 16, { masonry: false, topCol: body2 });
  coneRoof(f, tu, tv, ttop, r * 1.2, 0.15, roofC, 8);
  if (m.boarded) return;
  const wood = wc(WOOD);
  const trimC = wc(LIME);
  f.rbox(f.b.s, cu + hw * 0.1, cv + hd, cu + hw + 0.07, cv + hd + 0.07, y0, 0.022, wood, { top: wc(CONCRETE) });
  f.rbox(f.b.s, cu + hw, cv - hd * 0.6, cu + hw + 0.07, cv + hd, y0, 0.022, wood, { top: wc(CONCRETE) });
  shedV(f, cv + hd + 0.075, cv + hd, cu + hw * 0.1, cu + hw + 0.075, y0 + 0.108, y0 + 0.125, roofC, shade(roofC, 0.85));
  shedU(f, cu + hw + 0.075, cu + hw, cv - hd * 0.6, cv + hd, y0 + 0.108, y0 + 0.125, roofC, shade(roofC, 0.85));
  for (let i = 0; i < 5; i++) f.box(f.b.s, cu + hw * 0.1 + 0.02 + i * ((hw * 0.9 + 0.04) / 4), y0 + 0.022, cv + hd + 0.062, 0.012, 0.086, 0.012, trimC);
  for (let i = 0; i < 3; i++) f.box(f.b.s, cu + hw + 0.062, y0 + 0.022, cv - hd * 0.6 + 0.02 + i * ((hd * 1.6 - 0.04) / 3), 0.012, 0.086, 0.012, trimC);
  const dU = cu + hw * 0.45;
  door(f, { side: 0, plane: cv + hd, half: hw }, dU, y0 + 0.024, 0.04, 0.06, wc(DOOR_RED), trimC);
  // warm porch lamp beside the door: a steady glow when powered, a dull brass box otherwise
  f.box(on ? f.b.e : f.b.s, dU + 0.045, y0 + 0.07, cv + hd + 0.012, 0.014, 0.02, 0.012, on ? rgb('#ffcf7a') : rgb('#8a7448'), { e: on ? 0.8 : 0 });
  lamp(f, lot.hu - 0.07, 0.01, lot.hv - 0.06, on, 0.1);
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (11)

// Courtyard apartment building (Chicago's 1910s-20s U-shaped courtyard buildings, e.g. Hyde Park and Logan Square): cream brick
// wings around a front garden court with a fountain, gate piers and rooftop tanks.
export function buildChiCourtyardApartments(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.46;
  const hd = D * 0.42;
  const ww = W * 0.19;
  const wd = D * 0.19;
  const H = 0.4 * Math.min(1.1, hs);
  const brick = wc(BUFF);
  const tops: number[] = [];
  tops.push(levels(f, rectAt(-hw + ww / 2, 0, ww / 2, hd), y0, H, 3, brick, GLASS, m, 20, { topCol: wc(TAR) }));
  tops.push(levels(f, rectAt(hw - ww / 2, 0, ww / 2, hd), y0, H, 3, brick, GLASS, m, 21, { topCol: wc(TAR) }));
  tops.push(levels(f, rectAt(0, -hd + wd / 2, hw - ww + 0.004, wd / 2), y0, H, 3, brick, GLASS, m, 22, { topCol: wc(TAR) }));
  const top = tops[0];
  parapet(f, -hw, -hd, -hw + ww, hd, top, 0.03, 0.018, wc(LIME));
  parapet(f, hw - ww, -hd, hw, hd, top, 0.03, 0.018, wc(LIME));
  parapet(f, -hw + ww, -hd, hw - ww, -hd + wd, top, 0.03, 0.018, wc(LIME));
  roofMembrane(f, -hw + ww / 2, 0, ww / 2, hd, top + 0.003);
  roofMembrane(f, hw - ww / 2, 0, ww / 2, hd, top + 0.003);
  roofMembrane(f, 0, -hd + wd / 2, hw - ww, wd / 2, top + 0.003);
  spandrelMoldings(f, front(hw, hd), rows(y0, H, 3), wc(LIME));
  roofKit(f, -hw + ww / 2, -hd * 0.3, top + 0.003, 1, 0);
  roofKit(f, hw - ww / 2, hd * 0.2, top + 0.003, 0.9, 1);
  // court garden
  const cu0 = -hw + ww + 0.02;
  const cu1 = hw - ww - 0.02;
  pad(f, cu0, -hd + wd + 0.02, cu1, hd + 0.03, wc(LAWN), 0.01, 0.006);
  pad(f, -0.04, -hd + wd + 0.02, 0.04, hv - 0.03, wc(CONCRETE), 0.016, 0.004);
  if (m.boarded) return;
  const cv = (-hd + wd + hd) / 2;
  detail(f, () => {
    for (const s of [-1, 1]) for (const k of [0.3, 0.75]) bush(f, s * (cu1 * 0.6), 0.02, -hd + wd + 0.1 + k * (hd - wd - 0.1), 0.04, shade(LEAF, 0.9), 0.03);
  });
  door(f, { side: 0, plane: -hd + wd, half: hw - ww }, 0, y0 + 0.01, 0.07, 0.09, wc(DOOR_GREEN), wc(LIME), true);
  for (const s of [-1, 1]) block(f, s * 0.12, 0.01, hv - 0.04, 0.034, 0.075, 0.034, wc(LIME), wc(CONCRETE));
  lamp(f, -0.12, 0.085, hv - 0.04, on, 0.05);
  lamp(f, 0.12, 0.085, hv - 0.04, on, 0.05);
  if (cu1 > 0.25) planter(f, 0, 0.02, cv * 0.6, wc(LIME), LEAF, 0.05);
  void hu;
}

// Chicago three-flat: the narrow red-brick three-storey with a full-height front bay and stacked wooden porches (shown on the side).
export function buildChiThreeFlat(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hv } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.26;
  const hd = D * 0.38;
  const brick = wc(BRICK);
  waterTable(f, hw, hd, y0, 0.04, wc(LIME));
  const y1 = y0 + 0.04;
  const H = 0.37 * Math.min(1.1, hs);
  const top = levels(f, rect(hw, hd), y1, H, 3, brick, GLASS, m, 23, { topCol: brick });
  // pitched front-gable roof (the street-facing gable most three-flats on the north side wear)
  pitchedRoof(f, -hw, -hd, hw, hd, top, 0.13 * Math.min(1.1, hs), wc(rgb('#5f7f88')), {
    kind: 'gable', ridgeU: false, overhang: 0.02, gableWall: brick, trim: wc(LIME), ridgeCap: true,
    chimney: { u: -hw * 0.5, v: -hd * 0.3, col: wc(BRICK_DK), h: 0.09 },
  });
  const rws = rows(y1, H, 3);
  spandrelMoldings(f, front(hw, hd), rws, wc(LIME));
  spandrelMoldings(f, right(hw, hd), rws, wc(LIME));
  f.box(f.b.s, 0, y1, hd + 0.025, hw * 0.7, H + 0.03, 0.05, wc(LIME), { top: wc(LIME) });
  for (const r of rws) f.box(f.b.g, 0, r.y + r.h * 0.05, hd + 0.0525, hw * 0.56, r.h * 0.9, 0.005, dayGlass(GLASS, on), { e: on ? 0.55 : 0 });
  if (m.boarded) return;
  // stacked back-style porches on the right wall, joined by white timber stairs
  const porch = wc(rgb('#f2eee2'));
  const pv0 = -hd * 0.1;
  const pv1 = hd * 0.85;
  for (let i = 0; i < 3; i++) {
    const y = rws[i].y - 0.012;
    f.rbox(f.b.s, hw, pv0, hw + 0.085, pv1, y, 0.01, wc(WOOD), { top: wc(WOOD) });
    detail(f, () => {
      f.box(f.b.s, hw + 0.08, y + 0.01, (pv0 + pv1) / 2, 0.006, 0.03, pv1 - pv0, porch);
    });
  }
  for (const v of [pv0 + 0.02, pv1 - 0.02]) f.box(f.b.s, hw + 0.075, y1, v, 0.014, rws[2].y + 0.07 - y1, 0.014, porch);
  for (let i = 0; i < 2; i++) {
    const ya = rws[i].y - 0.012 + 0.01;
    const yb = rws[i + 1].y - 0.012 + 0.01;
    const va = i % 2 === 0 ? pv0 + 0.03 : pv1 - 0.03;
    const vb = i % 2 === 0 ? pv1 - 0.03 : pv0 + 0.03;
    for (const uo of [hw + 0.092, hw + 0.108]) emitStrut(f, f.b.s, [uo, ya, va], [uo, yb, vb], 0.008, porch);
    for (let k = 1; k < 5; k++) {
      const t = k / 5;
      f.box(f.b.s, hw + 0.1, ya + (yb - ya) * t, va + (vb - va) * t, 0.024, 0.005, 0.014, porch);
    }
  }
  f.box(f.b.s, hw + 0.1, y1, pv1 - 0.03, 0.018, 0.02, 0.018, porch);
  door(f, front(hw, hd), -hw * 0.5, y1 + 0.004, 0.05, 0.07, wc(DOOR_BLUE), wc(LIME));
  stoop(f, -hw * 0.5, hd, 0.09, 3, 0.013, 0.026, wc(LIME), wc(CONCRETE));
  ironRail(f, -hw, -hw * 0.5 - 0.07, hv - 0.06);
  lamp(f, hw + 0.06, 0.01, hv - 0.06, on, 0.1);
}

// Lincoln Park walk-up: four-storey dark-brick apartment house with bowed bays, stone stoops, a bracketed cornice and iron fire escapes.
export function buildChiLincolnParkWalkup(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hv } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.43;
  const hd = D * 0.34;
  const brick = wc(rgb('#6e4a40'));
  const brown = wc(rgb('#a8806a'));
  waterTable(f, hw, hd, y0, 0.036, wc(LIME));
  const y1 = y0 + 0.036;
  const H = 0.42 * Math.min(1.1, hs);
  const top = levels(f, rect(hw, hd), y1, H, 4, brick, GLASS, m, 24, { topCol: wc(rgb('#4b5a5c')) });
  const ct = cornice(f, -hw, -hd, hw, hd, top, wc(LIME), 0.03, 0.03);
  // slate mansard storey instead of a flat tar roof
  mansard(f, -hw, -hd, hw, hd, ct, 0.1 * Math.min(1.1, hs), wc(rgb('#4b5a5c')), m.boarded ? 0 : lot.lit, m.seed + 24);
  const rws = rows(y1, H, 4);
  spandrelMoldings(f, front(hw, hd), rws, wc(LIME));
  // three projecting brownstone bays, full height, each with a bracketed copper cap
  for (const t of [-hw * 0.6, 0, hw * 0.6]) {
    f.box(f.b.s, t, y1, hd + 0.03, hw * 0.3, H * 0.9, 0.06, brown, { top: brown });
    for (const r of rws.slice(0, 4)) f.box(f.b.g, t, r.y + r.h * 0.05, hd + 0.0625, hw * 0.24, r.h * 0.9, 0.005, dayGlass(GLASS, on), { e: on ? 0.55 : 0 });
    f.box(f.b.s, t, y1 + H * 0.9, hd + 0.03, hw * 0.3 + 0.024, 0.02, 0.084, wc(COPPER), { top: shade(wc(COPPER), 1.1) });
  }
  if (m.boarded) return;
  fireEscape(f, right(hw, hd), hd * 0.2, y1, y1 + H, H / 4, 0.13);
  for (const t of [-hw * 0.3, hw * 0.3]) {
    door(f, front(hw, hd), t, y1 + 0.004, 0.045, 0.065, wc(t < 0 ? DOOR_RED : DOOR_GREEN), wc(LIME));
    stoop(f, t, hd + 0.04, 0.08, 3, 0.012, 0.022, wc(LIME), wc(CONCRETE));
  }
  ironRail(f, -hw, hw, hv - 0.05);
  lamp(f, hw - 0.05, 0.01, hv - 0.06, on, 0.1);
}

// Chicago-window loft block: a five-storey cream-brick warehouse converted to lofts, big three-part Chicago windows, loading canopy,
// rooftop wooden tank and a glass penthouse, with the elevated "L" running past the side.
export function buildChiLoftBlock(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.38;
  const hd = D * 0.33;
  const H = 0.5 * Math.min(1.1, hs);
  const wall = wc(BUFF);
  const top = levels(f, rect(hw, hd), y0, H, 5, wall, GLASS_PALE, m, 25, { masonry: false, topCol: wc(TAR) });
  const ct = cornice(f, -hw, -hd, hw, hd, top, wc(shade(BUFF, 0.85)), 0.026, 0.028);
  parapet(f, -hw, -hd, hw, hd, ct, 0.022, 0.016, wc(shade(BUFF, 0.85)));
  roofMembrane(f, 0, 0, hw, hd, ct + 0.003);
  const rws = rows(y0, H, 5, false);
  spandrelMoldings(f, front(hw, hd), rws, wc(LIME));
  spandrelMoldings(f, right(hw, hd), rws, wc(LIME));
  chicagoWindows(f, front(hw, hd), rws, wc(rgb('#3d4650')));
  chicagoWindows(f, right(hw, hd), rws, wc(rgb('#3d4650')));
  // glass penthouse set back from the cornice
  f.box(f.b.g, -hw * 0.3, ct + 0.003, -hd * 0.15, hw * 0.8, 0.07, hd * 0.9, dayGlassTint(GLASS, WARM_LIT, on, 0.15), { e: on ? 0.5 : 0 });
  f.rbox(f.b.s, -hw * 0.7, -hd * 0.6, hw * 0.1, hd * 0.3, ct + 0.073, 0.008, wc(LIME));
  roofKit(f, hw * 0.5, -hd * 0.3, ct + 0.003, 1.35, 1);
  if (m.boarded) return;
  ornateArchEntry(f, front(hw, hd), -hw * 0.2, y0 + 0.012, 0.06, 0.065, wc(IRON), wc(LIME), on);
  awning(f, 0, -hw * 0.5, hw * 0.1, hd, y0 + 0.085, 0.05, wc(IRON), 0.02);
  panel(f, front(hw, hd), -hw * 0.5, hw * 0.1, y0 + 0.012, y0 + 0.07, wc(rgb('#47505a')), 0.004);
  panel(f, right(hw, hd), -hd * 0.7, hd * 0.1, ct - 0.2, ct - 0.1, wc(rgb('#ebe4d2')), 0.004);
  panel(f, right(hw, hd), -hd * 0.55, -hd * 0.05, ct - 0.17, ct - 0.13, wc(rgb('#c0392f')), 0.0055);
  elTrack(f, -lot.hv + 0.1, lot.hv - 0.1, hu - 0.09, 0.24, true, on, false);
  lamp(f, hw + 0.06, 0.01, lot.hv - 0.06, on, 0.11);
}

// Gold Coast mansion: Richardsonian Romanesque in rusticated sandstone with a round turret, steep copper-green hip roof and a walled forecourt.
export function buildChiGoldCoastMansion(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(LAWN));
  const y0 = 0.012;
  const hw = W * 0.36;
  const hd = D * 0.28;
  const cv = -D * 0.08;
  const stone = wc(SANDSTONE);
  waterTable(f, hw, hd, y0, 0.034, wc(shade(SANDSTONE, 0.85)));
  const y1 = y0 + 0.034;
  const H = 0.34 * Math.min(1.1, hs);
  const top = levels(f, rectAt(0, cv, hw, hd), y1, H, 3, stone, GLASS, m, 26, { topCol: stone });
  belt(f, hw, hd, y1 + H / 3 + 0.004, wc(shade(SANDSTONE, 1.12)));
  const gTop = pitchedRoof(f, -hw, cv - hd, hw, cv + hd, top, 0.15 * hs, wc(rgb('#4f7f78')), {
    kind: 'hip', overhang: 0.03, trim: wc(LIME), dormers: 2, lit: m.boarded ? 0 : lot.lit, seed: m.seed + 30, chimney: { u: -hw * 0.5, v: cv, col: stone, h: 0.1 },
  });
  void gTop;
  const r = Math.min(hw, hd) * 0.3;
  const tu = -hw + r * 0.6;
  const tv = cv + hd - r * 0.4;
  const ttop = levels(f, () => regularRing(10, r, r, Math.PI / 10, tu, tv), y1, H + 0.04, 3, shade(stone, 1.05), GLASS, m, 27, { topCol: stone });
  coneRoof(f, tu, tv, ttop, r * 1.18, 0.15, wc(rgb('#4f7f78')), 10);
  if (m.boarded) return;
  const fr: Face = { side: 0, plane: cv + hd, half: hw };
  const px = hw * 0.35;
  f.rbox(f.b.s, px - 0.1, cv + hd, px + 0.1, cv + hd + 0.07, y0, 0.06, shade(stone, 1.1), { top: shade(stone, 1.1) });
  ornateArchEntry(f, fr, px, y0 + 0.06, 0.075, 0.085, wc(rgb('#584034')), wc(LIME), on);
  stoop(f, px, cv + hd + 0.07, 0.14, 2, 0.022, 0.03, wc(LIME), wc(CONCRETE));
  for (const [a, b] of [[-hu + 0.04, -0.12], [0.12, hu - 0.04]]) f.rbox(f.b.s, a, hv - 0.07, b, hv - 0.058, 0.01, 0.034, wc(LIME), { top: wc(LIME) });
  for (const s of [-1, 1]) block(f, s * 0.12, 0.01, hv - 0.064, 0.03, 0.07, 0.03, wc(LIME), wc(CONCRETE));
  pad(f, -0.1, cv + hd + 0.12, 0.1, hv - 0.07, wc(CONCRETE), 0.01, 0.006);
  lamp(f, -0.12, 0.08, hv - 0.064, on, 0.05);
  void hu;
}

// Astor Street townhouses (Gold Coast): three four-storey limestone and brick rowhouses with bays, iron balconies and mansards.
export function buildChiAstorTownhouses(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hwT = W * 0.45;
  const hd = D * 0.34;
  const fr = [0.34, 0.3, 0.36];
  const cols = [LIME, BRICK_DK, GREYSTONE];
  const lit = m.boarded ? 0 : lot.lit;
  let u = -hwT;
  for (let i = 0; i < 3; i++) {
    const uw = 2 * hwT * fr[i] - 0.003;
    const cu = u + uw / 2;
    u += 2 * hwT * fr[i];
    const H = (0.34 + i * 0.03 * (i % 2 === 0 ? 1 : -1)) * Math.min(1.1, hs);
    const wall = wc(cols[i]);
    const top = levels(f, rectAt(cu, 0, uw / 2, hd), y0, H, 4, wall, GLASS, m, 30 + i, { topCol: wall });
    mansard(f, cu - uw / 2, -hd, cu + uw / 2, hd, top, 0.08, wc(SLATE), lit, m.seed + i);
    const rws = rows(y0, H, 4);
    f.box(f.b.s, cu, y0, hd + 0.02, uw * 0.5, rws[2].y - y0 + 0.02, 0.04, shade(wall, 1.05), { top: shade(wall, 1.05) });
    for (const r of rws.slice(0, 3)) f.box(f.b.g, cu, r.y + r.h * 0.05, hd + 0.0425, uw * 0.4, r.h * 0.9, 0.005, dayGlass(GLASS, on), { e: on ? 0.55 : 0 });
    f.box(f.b.s, cu + uw / 2 - 0.02, top + 0.06, 0, 0.03, 0.07, 0.03, wc(BRICK_DK), { top: wc(LIME) });
    if (!m.boarded) {
      balcony(f, { side: 0, plane: hd, half: uw / 2 }, cu - uw * 0.3, uw * 0.2, rws[1].y, wc(LIME), IRON, 0.03);
      door(f, { side: 0, plane: hd, half: uw / 2 }, cu + uw * 0.33, y0 + 0.012, 0.04, 0.06, wc([DOOR_RED, DOOR_GREEN, DOOR_BLUE][i]), wc(LIME));
    }
  }
  if (!m.boarded) {
    lamp(f, -lot.hu + 0.07, 0.01, lot.hv - 0.06, on, 0.12);
    lamp(f, lot.hu - 0.07, 0.01, lot.hv - 0.06, on, 0.12);
  }
}

// Fulton Market food hall (Randolph Street meatpacking district): sawtooth-roofed brick hall with loading canopies, neon sign and a boiler stack.
export function buildChiFultonFoodHall(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(rgb('#9a958c')));
  const y0 = 0.012;
  const hw = W * 0.44;
  const hd = D * 0.36;
  const brick = wc(BRICK);
  const H = 0.26 * Math.min(1.1, hs);
  const top = levels(f, rect(hw, hd), y0, H, 2, brick, GLASS_PALE, m, 34, { topCol: wc(TAR) });
  belt(f, hw, hd, y0 + H / 2 + 0.004, wc(LIME));
  // sawtooth: gentle slope rising toward the street, glazed riser facing the street
  const n = 4;
  const L = (2 * hd - 0.04) / n;
  const rise = 0.075;
  for (let i = 0; i < n; i++) {
    const va = -hd + 0.02 + i * L;
    const vb = va + L;
    shedV(f, va, vb, -hw + 0.02, hw - 0.02, top, top + rise, wc(rgb('#8d99a3')), shade(brick, 0.9));
    f.quad(f.b.g, [-hw + 0.02, top, vb], [hw - 0.02, top, vb], [hw - 0.02, top + rise, vb], [-hw + 0.02, top + rise, vb], dayGlass(GLASS_PALE, on), on ? 0.19 : 0);
  }
  f.cyl(f.b.s, hw - 0.1, top, -hd + 0.1, 0.045, 0.2 + 0.1 * hs, wc(BRICK_DK), 10, 0.034, wc(LIME));
  if (m.boarded) return;
  const fr = front(hw, hd);
  for (const t of [-hw * 0.6, 0, hw * 0.6]) {
    panel(f, fr, t - 0.07, t + 0.07, y0 + 0.012, y0 + 0.085, wc(rgb('#8e98a2')), 0.004);
    awning(f, 0, t - 0.09, t + 0.09, hd, y0 + 0.1, 0.05, wc(IRON), 0.016);
  }
  neon(f, fr, -hw * 0.4, hw * 0.4, y0 + H - 0.05, y0 + H - 0.015, rgb('#ff4a3a'), on, 0.006, 1.3);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(f.b.s, hw * 0.3 + i * 0.05, 0.01, hv - 0.08, 0.04, 0.03, 0.04, wc(WOOD), { top: wc(rgb('#d8c88e')) });
    f.box(f.b.s, -hu + 0.2, 0.012, hv - 0.09, 0.16, 0.05, 0.06, wc(rgb('#e8e4d8')), { top: wc(rgb('#f4f1e8')) });
  });
  lamp(f, hu - 0.07, 0.01, hv - 0.06, on, 0.11);
}

// Jazz lounge: a black-and-gold Deco corner club (Bronzeville / South Loop 1930s) with a stepped parapet, fins, marquee and a tall neon blade.
export function buildChiJazzLounge(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const cu = -W * 0.05;
  const hw = W * 0.32;
  const hd = D * 0.3;
  const H = 0.38 * Math.min(1.1, hs);
  const dark = wc(rgb('#626a78'));
  const top = levels(f, rectAt(cu, 0, hw, hd), y0, H, 3, wc(rgb('#d6ccb2')), GLASS, m, 35, { masonry: true, topCol: wc(ROOF_MEMBRANE) });
  f.rbox(f.b.s, cu - hw - 0.006, -hd - 0.006, cu + hw + 0.006, hd + 0.006, y0, 0.13, dark, { top: dark });
  for (let i = 0; i < 3; i++) {
    const k = 1 - i * 0.2;
    f.rbox(f.b.s, cu - hw * k, -hd * k, cu + hw * k, hd * k, top + i * 0.022, 0.022, wc(i % 2 === 0 ? LIME : GOLD), { top: wc(i % 2 === 0 ? LIME : GOLD) });
  }
  roofMembrane(f, cu, 0, hw * 0.6, hd * 0.6, top + 0.068);
  const fr: Face = { side: 0, plane: hd, half: hw };
  for (let i = 0; i < 4; i++) {
    const t = cu - hw * 0.75 + i * hw * 0.5;
    f.box(f.b.s, t, y0 + 0.13, hd + 0.006, 0.026, H - 0.07, 0.012, wc(GOLD), { top: wc(GOLD) });
  }
  roofKit(f, cu - hw * 0.5, -hd * 0.4, top + 0.066, 0.8, 0);
  if (m.boarded) return;
  f.rbox(f.b.s, cu - hw * 0.4, hd, cu + hw * 0.4, hd + 0.07, y0 + 0.11, 0.012, wc(GOLD), { top: wc(rgb('#f0d98a')) });
  door(f, fr, cu, y0 + 0.012, 0.06, 0.09, wc(rgb('#543a47')), wc(GOLD), false, 0.009);
  neon(f, fr, cu - hw * 0.35, cu + hw * 0.35, y0 + 0.124, y0 + 0.138, rgb('#ff5ab4'), on, 0.009, 1.4);
  bladeSign(f, { side: 1, plane: cu + hw, half: hd }, -hd * 0.8, y0 + 0.2, 0.2, rgb('#ff2fa0'), on, 0.05, 1.5);
  detail(f, () => {
    f.box(f.b.s, cu + hw + 0.06, 0.01, hd - 0.04, 0.07, 0.016, 0.034, wc(rgb('#2d3a52')));
    f.box(f.b.s, cu + hw + 0.06, 0.026, hd - 0.04, 0.062, 0.018, 0.026, wc(rgb('#c0392f')));
  });
  lamp(f, -hu + 0.07, 0.01, hv - 0.06, on, 0.1);
}

// Reliance Building (Burnham & Root / Atwood, 1895): white terracotta skin, glass-dominated Chicago windows, three-sided oriel bays, thin cornice.
export function buildChiRelianceStore(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.4;
  const hd = D * 0.34;
  const H = 0.6 * Math.min(1.1, hs);
  const base = 0.1;
  f.rbox(f.b.s, -hw - 0.005, -hd - 0.005, hw + 0.005, hd + 0.005, y0, base, wc(rgb('#6b6f78')), { top: wc(rgb('#6b6f78')) });
  const y1 = y0 + base;
  const top = levels(f, rect(hw, hd), y1, H, 7, wc(TERRA), GLASS_PALE, m, 36, { masonry: false, topCol: wc(TAR) });
  const ct = cornice(f, -hw, -hd, hw, hd, top, wc(TERRA), 0.05, 0.022);
  // roof deck: terracotta parapet around a recessed dark roof membrane, with a stair bulkhead and a tank
  parapet(f, -hw, -hd, hw, hd, ct, 0.03, 0.02, wc(TERRA));
  roofMembrane(f, 0, 0, hw, hd, ct + 0.003);
  f.box(f.b.s, -hw * 0.45, ct + 0.003, -hd * 0.2, 0.16, 0.05, 0.1, wc(TERRA), { top: wc(rgb('#8d8a84')) });
  roofKit(f, hw * 0.4, -hd * 0.2, ct + 0.003, 0.9, 1);
  const rws = rows(y1, H, 7, false);
  spandrelMoldings(f, front(hw, hd), rws, wc(LIME));
  spandrelMoldings(f, right(hw, hd), rws, wc(LIME));
  const nb = 3;
  // oriel bays: a terracotta frame with one pane per floor, divided by pier mullions (not one big lit slab)
  const paneE = on ? 0.14 : 0;
  const paneCol = shade(dayGlass(GLASS, on), 0.85);
  for (let i = 0; i < nb; i++) {
    const t = -hw * 0.66 + i * hw * 0.66;
    f.box(f.b.s, t, rws[1].y - 0.004, hd + 0.02, hw * 0.44, rws[6].y + rws[6].h - rws[1].y + 0.008, 0.04, wc(TERRA));
    for (let k = 1; k < 7; k++) {
      for (const sg of [-1, 0, 1]) {
        f.box(f.b.g, t + sg * hw * 0.125, rws[k].y + rws[k].h * 0.08, hd + 0.0425, hw * 0.1, rws[k].h * 0.84, 0.005, paneCol, { e: paneE });
      }
    }
  }
  for (let i = 0; i < 2; i++) {
    const v = -hd * 0.45 + i * hd * 0.9;
    f.box(f.b.s, hw + 0.02, rws[1].y - 0.004, v, 0.04, rws[6].y + rws[6].h - rws[1].y + 0.008, hd * 0.44, wc(TERRA));
    for (let k = 1; k < 7; k++) {
      for (const sg of [-1, 1]) {
        f.box(f.b.g, hw + 0.0425, rws[k].y + rws[k].h * 0.08, v + sg * hd * 0.1, 0.005, rws[k].h * 0.84, hd * 0.14, paneCol, { e: paneE });
      }
    }
  }
  if (m.boarded) return;
  for (const t of [-hw * 0.55, 0, hw * 0.55]) awningStripes(f, front(hw, hd), t - hw * 0.25, t + hw * 0.25, y0 + 0.085, wc(AWN[1]), wc(AWN[5]), 4, 0.045);
  ornateArchEntry(f, front(hw, hd), 0, y0 + 0.012, 0.065, 0.065, wc(IRON), wc(TERRA), on);
  lamp(f, lot.hu - 0.07, 0.01, lot.hv - 0.06, on, 0.12);
}

// Carson Pirie Scott (Sullivan, 1899-1904): ornate green-bronze cast-iron base, white terracotta Chicago-window floors and a round corner tower entrance.
export function buildChiIronworkCornerStore(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.38;
  const hd = D * 0.34;
  const iron = wc(rgb('#5d7c68'));
  const base = 0.14;
  f.rbox(f.b.s, -hw - 0.006, -hd - 0.006, hw + 0.006, hd + 0.006, y0, base, iron, { top: shade(iron, 1.1) });
  const y1 = y0 + base;
  const H = 0.4 * Math.min(1.1, hs);
  const top = levels(f, rect(hw, hd), y1, H, 4, wc(TERRA), GLASS_PALE, m, 37, { masonry: false, topCol: wc(TAR) });
  const ct = cornice(f, -hw, -hd, hw, hd, top, wc(TERRA), 0.03, 0.026);
  parapet(f, -hw, -hd, hw, hd, ct, 0.024, 0.016, wc(TERRA));
  roofMembrane(f, 0, 0, hw, hd, ct + 0.003);
  roofKit(f, -hw * 0.4, -hd * 0.3, ct + 0.003, 0.9, 1);
  const rws = rows(y1, H, 4, false);
  spandrelMoldings(f, front(hw, hd), rws, wc(LIME));
  spandrelMoldings(f, right(hw, hd), rws, wc(LIME));
  chicagoWindows(f, front(hw, hd), rws, wc(rgb('#8a9aa0')));
  chicagoWindows(f, right(hw, hd), rws, wc(rgb('#8a9aa0')));
  const r = Math.min(hw, hd) * 0.3;
  const tu = hw - r * 0.35;
  const tv = hd - r * 0.35;
  const ttop = levels(f, () => regularRing(12, r, r, 0, tu, tv), y0 + base + 0.0, H + 0.05, 5, wc(TERRA), GLASS_PALE, m, 38, { masonry: false, topCol: wc(TERRA) });
  coneRoof(f, tu, tv, ttop, r * 0.95, 0.07, wc(COPPER), 12);
  if (m.boarded) return;
  const fr = front(hw, hd);
  ornateArchEntry(f, fr, 0, y0 + 0.012, 0.06, 0.07, wc(IRON), wc(GOLD), on);
  for (let i = 0; i < 6; i++) {
    const t = -hw * 0.9 + i * hw * 0.28;
    if (Math.abs(t + hw * 0.09) < 0.045) continue;
    panel(f, fr, t, t + hw * 0.18, y0 + 0.02, y0 + 0.11, wc(rgb('#3c4c57')), 0.004);
    panel(f, fr, t - 0.004, t + hw * 0.18 + 0.004, y0 + 0.11, y0 + 0.118, wc(GOLD), 0.0055);
  }
  panel(f, right(hw, hd), -hd * 0.8, hd * 0.2, y0 + 0.02, y0 + 0.11, wc(rgb('#3c4c57')), 0.004);
  lamp(f, lot.hu - 0.07, 0.01, lot.hv - 0.06, on, 0.12);
}

// Rookery-style light-court bank: granite-arched base, tan brick floors around a glass-roofed court (Burnham & Root's Rookery, 1888).
export function buildChiLightCourtBank(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  ground(lot, wc(PAVE));
  const y0 = 0.012;
  const hw = W * 0.42;
  const hd = D * 0.36;
  const t = Math.min(hw, hd) * 0.38;
  const H = 0.4 * Math.min(1.1, hs);
  const wall = wc(rgb('#c4a06e'));
  const base = 0.09;
  const g = wc(rgb('#9b968b'));
  f.rbox(f.b.s, -hw - 0.006, -hd - 0.006, hw + 0.006, hd + 0.006, y0, base, g, { top: g });
  const y1 = y0 + base;
  const parts: Array<[number, number, number, number]> = [
    [0, hd - t / 2, hw, t / 2],
    [0, -hd + t / 2, hw - t + 0.004, t / 2],
    [-hw + t / 2, 0, t / 2, hd - t + 0.004],
    [hw - t / 2, 0, t / 2, hd - t + 0.004],
  ];
  let top = y1;
  parts.forEach(([cu, cv, ww, dd], i) => {
    top = levels(f, rectAt(cu, cv, ww, dd), y1, H, 3, wall, GLASS, m, 40 + i, { topCol: wc(TAR) });
  });
  // glass court roof (gable, ridge along u) inside the ring
  const cu0 = -hw + t + 0.01;
  const cu1 = hw - t - 0.01;
  const cv0 = -hd + t + 0.01;
  const cv1 = hd - t - 0.01;
  if (cu1 > cu0 && cv1 > cv0) {
    const rg = 0.06;
    const vm = (cv0 + cv1) / 2;
    const gc = shade(dayGlass(GLASS_PALE, on), 0.7);
    const e = on ? 0.12 : 0;
    f.quad(f.b.g, [cu0, y1 + H * 0.72, cv1], [cu1, y1 + H * 0.72, cv1], [cu1, y1 + H * 0.72 + rg, vm], [cu0, y1 + H * 0.72 + rg, vm], gc, e);
    f.quad(f.b.g, [cu1, y1 + H * 0.72, cv0], [cu0, y1 + H * 0.72, cv0], [cu0, y1 + H * 0.72 + rg, vm], [cu1, y1 + H * 0.72 + rg, vm], shade(gc, 0.92), e);
    f.tri(f.b.s, [cu0, y1 + H * 0.72, cv0], [cu0, y1 + H * 0.72, cv1], [cu0, y1 + H * 0.72 + rg, vm], wc(wall));
    f.tri(f.b.s, [cu1, y1 + H * 0.72, cv1], [cu1, y1 + H * 0.72, cv0], [cu1, y1 + H * 0.72 + rg, vm], wc(wall));
    f.rbox(f.b.s, cu0, cv0, cu1, cv1, y1 + H * 0.72 - 0.014, 0.012, wc(IRON));
  }
  parapet(f, -hw, hd - t, hw, hd, top, 0.03, 0.016, wc(LIME));
  parapet(f, -hw, -hd, hw, -hd + t, top, 0.03, 0.016, wc(LIME));
  parapet(f, -hw, -hd + t, -hw + t, hd - t, top, 0.03, 0.016, wc(LIME));
  parapet(f, hw - t, -hd + t, hw, hd - t, top, 0.03, 0.016, wc(LIME));
  roofMembrane(f, 0, hd - t / 2, hw, t / 2, top + 0.003);
  roofKit(f, -hw * 0.65, -hd + t * 0.5, top + 0.003, 0.85, 1);
  spandrelMoldings(f, front(hw, hd), rows(y1, H, 3), wc(LIME));
  if (m.boarded) return;
  const fr = front(hw, hd);
  arches(f, fr, { y: y0 + 0.02, h: base - 0.02 }, wc(LIME), 0.03, 1);
  ornateArchEntry(f, fr, 0, y0 + 0.012, 0.075, 0.072, wc(rgb('#7a5a2c')), wc(GOLD), on);
  neon(f, fr, -0.1, 0.1, y1 + 0.004, y1 + 0.03, rgb('#f6c64a'), on, 0.006, 1.1);
  lamp(f, lot.hu - 0.07, 0.01, lot.hv - 0.06, on, 0.12);
  lamp(f, -lot.hu + 0.07, 0.01, lot.hv - 0.06, on, 0.12);
}

// ------------------------------------------------------------------ D3: SKYLINE (16)

/** Thin darker pilasters at the four chamfered corners of a slab so the cut corners read in daylight. */
function cornerPosts(f: Frame, hw: number, hd: number, c: number, y0: number, y1: number, col: RGB): void {
  const h = y1 - y0 - 0.06;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    const u = sx * (hw - c * 0.5 + 0.0);
    const v = sz * (hd - c * 0.5 + 0.0);
    emitStrut(f, f.b.s, [u + sx * 0.006, y0 + 0.05, v + sz * 0.006], [u + sx * 0.006, y0 + 0.05 + h, v + sz * 0.006], c * 0.12, col);
  }
}

/** Setback stage rooftop mechanical box (kept in the silhouette). */
function penthouse(f: Frame, u: number, v: number, y: number, su: number, sv: number, h: number, col: RGB): void {
  f.box(f.b.s, u, y, v, su, h, sv, col, { top: shade(col, 1.12) });
}

// Willis (Sears) Tower (SOM, 1973): nine square tubes of black steel and bronze glass dropping out at 50, 66, 90 and 108 floors; two masts.
export function buildChiWillisTower(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, CONCRETE);
  const y0 = 0.012;
  const hw = Math.min(W, D) * 0.34;
  const s = (2 * hw) / 3;
  const grid = [[108, 90, 66], [90, 108, 50], [90, 66, 50]];
  const fl: Record<number, [number, number]> = { 50: [0.4, 5], 66: [0.58, 7], 90: [0.79, 9], 108: [1, 11] };
  const Hmax = 2.0 * hs;
  const dark = wc(rgb('#667587'));
  podiumLobby(f, 0, 0, hw * 0.96, hw * 0.96, y0, 0.065, GLASS_DK, COOL_LIT, wc(STEEL_LT), on);
  grid.forEach((row, r) => row.forEach((k, c) => {
    const [frac, n] = fl[k];
    const cu = -hw + s * (c + 0.5);
    const cv = -hw + s * (r + 0.5);
    const h = Hmax * frac;
    const top = levels(f, rectAt(cu, cv, s / 2 - 0.004, s / 2 - 0.004), y0, h, n, dark, GLASS_DK, m, 50 + r * 3 + c, { office: true, topCol: wc(ROOF_MEMBRANE) });
    if (h > 0.6) for (const t of [0.36, 0.7]) {
      f.rbox(f.b.s, cu - s / 2 - 0.003, cv - s / 2 - 0.003, cu + s / 2 + 0.003, cv + s / 2 + 0.003, y0 + h * t, 0.04, wc(MECH_DARK), { top: wc(STEEL_LT) });
      detail(f, () => f.rbox(f.b.s, cu - s / 2 - 0.005, cv - s / 2 - 0.005, cu + s / 2 + 0.005, cv + s / 2 + 0.005, y0 + h * t - 0.005, 0.005, wc(STEEL_LT)));
    }
    detail(f, () => {
      f.rbox(f.b.s, cu - s * 0.22, cv - s * 0.22, cu + s * 0.22, cv + s * 0.22, top, 0.016, wc(MECH_DARK), { top: wc(STEEL_LT) });
    });
    if (k === 108) mast(f, cu, cv, top + 0.016, 0.16 + (c === 0 ? 0.04 : 0), on);
  }));
}

// John Hancock Center (SOM, 1969): tapered black tower with giant exterior X-bracing and two roof antennas.
export function buildChiHancockCenter(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, CONCRETE);
  const hw = W * 0.28;
  const hd = D * 0.2;
  const podium = 0.08;
  f.rbox(f.b.s, -hw * 1.5, -hd * 1.9, hw * 1.5, hd * 1.9, 0.012, podium, wc(LIME), { top: wc(LIME) });
  podiumLobby(f, 0, 0, hw * 1.46, hd * 1.84, 0.018, podium - 0.012, GLASS_DK, COOL_LIT, wc(STEEL_LT), on);
  const y0 = 0.012 + podium + 0.002;
  const H = 1.9 * hs;
  const k1 = 0.64;
  const top = levels(f, taper(hw, hd, 1, k1), y0, H, 16, wc(rgb('#454d59')), GLASS_DK, m, 60, { office: true, topCol: wc(ROOF_MEMBRANE) });
  const secs = 5;
  const o = 0.012;
  for (let i = 0; i < secs; i++) {
    const t0 = i / secs;
    const t1 = (i + 1) / secs;
    const ka = 1 + (k1 - 1) * t0;
    const kb = 1 + (k1 - 1) * t1;
    const ya = y0 + H * t0;
    const yb = y0 + H * t1;
    f.rbox(f.b.s, -hw * kb - 0.008, -hd * kb - 0.008, hw * kb + 0.008, hd * kb + 0.008, yb - 0.012, 0.022, wc(MECH_DARK), { top: wc(STEEL_LT) });
    for (const sg of [-1, 1]) {
      emitStrut(f, f.b.s, [-sg * hw * ka, ya, hd * ka + o], [sg * hw * kb, yb, hd * kb + o], 0.01, wc(STEEL_LT));
      emitStrut(f, f.b.s, [-sg * hw * ka, ya, -hd * ka - o], [sg * hw * kb, yb, -hd * kb - o], 0.01, wc(STEEL_LT));
      emitStrut(f, f.b.s, [hw * ka + o, ya, -sg * hd * ka], [hw * kb + o, yb, sg * hd * kb], 0.01, wc(STEEL_LT));
      emitStrut(f, f.b.s, [-hw * ka - o, ya, -sg * hd * ka], [-hw * kb - o, yb, sg * hd * kb], 0.01, wc(STEEL_LT));
    }
  }
  detail(f, () => {
    f.rbox(f.b.s, -hw * k1 * 0.6, -hd * k1 * 0.6, hw * k1 * 0.6, hd * k1 * 0.6, top, 0.02, wc(MECH_DARK), { top: wc(STEEL_LT) });
  });
  mast(f, -hw * 0.3, 0, top + 0.02, 0.22, on);
  mast(f, hw * 0.3, 0, top + 0.02, 0.16, on);
}

// Aon Center (Standard Oil Building, 1973): a very tall, slender white tower with chamfered corners and a plain mechanical crown.
// Plan shape and cladding simplified; not verified against drawings.
export function buildChiAonCenter(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const hw = W * 0.36;
  const hd = D * 0.3;
  const y0 = 0.012;
  const H = 2.0 * hs;
  const ch = Math.min(0.09, hw * 0.14);
  const top = levels(f, () => chamferRing(hw, hd, ch), y0, H, 18, wc(rgb('#e8eaec')), GLASS, m, 70, { office: true, topCol: wc(ROOF_MEMBRANE) });
  podiumLobby(f, 0, 0, hw * 0.88, hd * 0.88, y0, 0.07, GLASS, COOL_LIT, wc(STEEL_LT), on);
  // the four chamfers read as darker faces
  cornerPosts(f, hw, hd, ch, y0, y0 + H, wc(rgb('#c4c9cf')));
  penthouse(f, 0, 0, top, hw * 1.0, hd * 1.0, 0.07, wc(rgb('#d4d8dc')));
  penthouse(f, hw * 0.2, -hd * 0.2, top + 0.07, hw * 0.4, hd * 0.4, 0.05, wc(ROOF_MEMBRANE));
  detail(f, () => {
    for (const face of [front(hw, hd), right(hw, hd)]) {
      for (let i = 0; i < 6; i++) {
        const t = -face.half * 0.7 + i * face.half * 0.28;
        panel(f, face, t, t + 0.016, y0 + 0.05, y0 + H, wc(rgb('#7f8791')), 0.004);
      }
    }
  });
  mast(f, 0, 0, top + 0.12, 0.1, on);
}

// Tribune Tower (Howells & Hood, 1925): Gothic limestone shaft with a buttressed crown of corner pinnacles, flying buttresses and a central lantern.
export function buildChiTribuneTower(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const hw = W * 0.28;
  const hd = D * 0.26;
  const y0 = 0.012;
  const stone = wc(rgb('#dfd5b6'));
  const H1 = 1.15 * hs;
  const top1 = levels(f, rect(hw, hd), y0, H1, 12, stone, GLASS, m, 80, { topCol: wc(ROOF_MEMBRANE) });
  const rws = rows(y0, H1, 12);
  spandrelMoldings(f, front(hw, hd), rws.slice(1, 11), wc(LIME));
  ornateArchEntry(f, front(hw, hd), 0, y0 + 0.012, 0.08, 0.095, wc(rgb('#584034')), wc(LIME), on);
  arches(f, front(hw, hd), rws[11], wc(shade(LIME, 0.9)), 0.03);
  arches(f, right(hw, hd), rws[11], wc(shade(LIME, 0.9)), 0.03);
  const h2 = hw * 0.8;
  const d2 = hd * 0.8;
  const H2 = 0.24 * hs;
  const top2 = levels(f, rect(h2, d2), top1 + 0.002, H2, 3, stone, GLASS, m, 81, { topCol: stone });
  const cr = Math.min(h2, d2) * 0.42;
  const top3 = levels(f, () => regularRing(8, cr, cr, Math.PI / 8), top2 + 0.002, 0.14, 2, wc(shade(LIME, 1.04)), GLASS, m, 82, { topCol: wc(COPPER) });
  coneRoof(f, 0, 0, top3, cr * 1.05, 0.22, wc(COPPER), 8);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pu = sx * (h2 - 0.03);
      const pv = sz * (d2 - 0.03);
      f.cyl(f.b.s, pu, top2 + 0.002, pv, 0.026, 0.14, stone, 6, 0.02);
      coneRoof(f, pu, pv, top2 + 0.142, 0.03, 0.08, wc(COPPER), 6);
      emitStrut(f, f.b.s, [pu, top2 + 0.1, pv], [sx * cr * 0.8, top2 + 0.2, sz * cr * 0.8], 0.007, wc(LIME));
    }
  }
  mast(f, 0, 0, top3 + 0.22, 0.08, on, GOLD);
}

// Wrigley Building (Graham, Anderson, Probst & White, 1924): twin white terracotta towers joined by an arcade, each with a clock stage, lantern and copper dome.
export function buildChiWrigleyBuilding(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const hw = W * 0.4;
  const hd = D * 0.24;
  const y0 = 0.012;
  const white = wc(rgb('#f3efe3'));
  const base = levels(f, rect(hw, hd), y0, 0.3, 3, white, GLASS, m, 90, { topCol: wc(ROOF_MEMBRANE) });
  spandrelMoldings(f, front(hw, hd), rows(y0, 0.3, 3), wc(TERRA));
  ornateArchEntry(f, front(hw, hd), 0, y0 + 0.012, 0.08, 0.09, wc(rgb('#584034')), wc(LIME), on);
  const ua = -hw * 0.5;
  const ub = hw * 0.5;
  const wa = hw * 0.3;
  const ta = levels(f, rectAt(ua, 0, wa, hd * 0.9), base + 0.002, 1.2 * hs, 9, white, GLASS, m, 91, { topCol: white });
  const tb = levels(f, rectAt(ub, 0, wa, hd * 0.9), base + 0.002, 0.98 * hs, 8, white, GLASS, m, 92, { topCol: white });
  // clock stage, lantern, copper dome and finial on each tower; the dials (and only the dials) carry the glow
  const crown = (u: number, yt: number, mastH: number): void => {
    const cs = Math.min(wa, hd * 0.9) * 1.04;
    const sh = 0.2;
    f.box(f.b.s, u, yt + 0.002, 0, cs * 2, sh, cs * 2, white, { top: wc(LIME) });
    const d = Math.min(cs * 1.3, 0.15);
    const dy = yt + 0.002 + (sh - d) / 2;
    const dc = on ? rgb('#f4ecd0') : wc(rgb('#efe6c8'));
    const bat = on ? f.b.e : f.b.s;
    const e = on ? 2.6 : 0; // clock dials: steady 2.5+ accent band (the 0.9-2.0 band flickers)
    f.box(bat, u, dy, cs + 0.004, d, d, 0.006, dc, { e });
    f.box(bat, u + cs + 0.004, dy, 0, 0.006, d, d, dc, { e });
    f.box(bat, u, dy, -cs - 0.004, d, d, 0.006, dc, { e });
    f.box(bat, u - cs - 0.004, dy, 0, 0.006, d, d, dc, { e });
    // dark hands and a hub on the street dial
    f.box(f.b.s, u, dy + d * 0.5, cs + 0.0085, 0.008, d * 0.4, 0.003, wc(IRON));
    f.box(f.b.s, u + d * 0.12, dy + d * 0.5, cs + 0.0085, d * 0.3, 0.008, 0.003, wc(IRON));
    const lr = cs * 0.62;
    const ly = yt + 0.002 + sh;
    f.cyl(f.b.s, u, ly, 0, lr, 0.1, white, 8, lr * 0.95, wc(LIME));
    f.dome(f.b.s, u, ly + 0.1, 0, lr * 0.95, wc(COPPER), 8, 3, 1.0);
    mast(f, u, 0, ly + 0.1 + lr * 0.95, mastH, on, GOLD);
  };
  crown(ua, ta, 0.1);
  crown(ub, tb, 0.07);
  if (m.boarded) return;
  for (let i = 0; i < 6; i++) f.cyl(f.b.s, -hw * 0.1 + i * hw * 0.1, y0, hd + 0.03, 0.012, 0.2, white, 6);
  f.rbox(f.b.s, -hw * 0.12, hd, hw * 0.52, hd + 0.05, y0 + 0.2, 0.02, wc(LIME));
}

// Chicago Board of Trade (Holabird & Root, 1930): Art Deco stepped limestone tower under a pyramid roof and a Ceres statue.
export function buildChiBoardOfTrade(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const hw = W * 0.36;
  const hd = D * 0.3;
  const y0 = 0.012;
  const stone = wc(rgb('#d9d0b6'));
  const t1 = levels(f, rect(hw, hd), y0, 0.5 * hs, 5, stone, GLASS, m, 100, { topCol: wc(ROOF_MEMBRANE) });
  spandrelMoldings(f, front(hw, hd), rows(y0, 0.5 * hs, 5), wc(LIME));
  belt(f, hw, hd, t1 - 0.03, wc(GOLD), 0.014, 0.008);
  const t2 = levels(f, rect(hw * 0.7, hd * 0.7), t1 + 0.002, 0.46 * hs, 5, stone, GLASS, m, 101, { topCol: wc(ROOF_MEMBRANE) });
  belt(f, hw * 0.7, hd * 0.7, t2 - 0.03, wc(GOLD), 0.014, 0.008);
  const t3 = levels(f, rect(hw * 0.45, hd * 0.45), t2 + 0.002, 0.4 * hs, 4, stone, GLASS, m, 102, { topCol: stone });
  const py = 0.2;
  const pb = rectRing(-hw * 0.45, -hd * 0.45, hw * 0.45, hd * 0.45);
  const pt = rectRing(-0.03, -0.03, 0.03, 0.03);
  emitLoft(f, f.b.s, pb, pt, t3 + 0.002, t3 + 0.002 + py, wc(rgb('#a9b8c3')), wc(rgb('#d6dfe5')), 0, true);
  const sy = t3 + 0.002 + py;
  f.box(f.b.s, 0, sy, 0, 0.06, 0.02, 0.06, wc(GOLD), { top: wc(GOLD) });
  f.cyl(f.b.s, 0, sy + 0.02, 0, 0.016, 0.11, wc(rgb('#dfe5ea')), 6, 0.01);
  f.box(f.b.s, 0, sy + 0.1, 0, 0.07, 0.012, 0.012, wc(rgb('#dfe5ea')));
  f.dome(f.b.s, 0, sy + 0.13, 0, 0.014, wc(rgb('#dfe5ea')), 6, 2);
  emitSpireBeacon(f, 0, 0, sy + 0.15, 0.01, 0.04, on, RED_BEACON);
  if (!m.boarded) {
    ornateArchEntry(f, front(hw, hd), 0, y0 + 0.012, 0.085, 0.1, wc(rgb('#6b5328')), wc(GOLD), on);
    for (const s of [-1, 1]) f.box(f.b.s, s * hw * 0.5, y0, hd + 0.02, 0.05, 0.14, 0.04, wc(LIME), { top: wc(GOLD) });
  }
}

// Carbide & Carbon Building (Burnham Brothers, 1929): dark-green terracotta shaft with gold-leaf setbacks and a gold crown.
export function buildChiCarbideCarbon(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, CONCRETE);
  const hw = W * 0.34;
  const hd = D * 0.28;
  const y0 = 0.012;
  const green = wc(TERRA_GREEN);
  const gold = wc(GOLD);
  const t1 = levels(f, rect(hw, hd), y0, 0.78 * hs, 8, green, GLASS, m, 110, { topCol: wc(ROOF_MEMBRANE) });
  spandrelMoldings(f, front(hw, hd), rows(y0, 0.78 * hs, 8), gold);
  ornateArchEntry(f, front(hw, hd), 0, y0 + 0.012, 0.075, 0.085, wc(IRON), gold, on);
  belt(f, hw, hd, t1 - 0.025, gold, 0.012, 0.006);
  const t2 = levels(f, rect(hw * 0.76, hd * 0.76), t1 + 0.002, 0.6 * hs, 6, green, GLASS, m, 111, { topCol: green });
  belt(f, hw * 0.76, hd * 0.76, t2 - 0.025, gold, 0.012, 0.006);
  const t3 = levels(f, rect(hw * 0.52, hd * 0.52), t2 + 0.002, 0.28 * hs, 3, green, GLASS, m, 112, { topCol: green });
  f.rbox(f.b.s, -hw * 0.5, -hd * 0.5, hw * 0.5, hd * 0.5, t3 + 0.002, 0.1, gold, { top: gold });
  const cb = rectRing(-hw * 0.46, -hd * 0.46, hw * 0.46, hd * 0.46);
  const ct = rectRing(-0.04, -0.04, 0.04, 0.04);
  emitLoft(f, f.b.s, cb, ct, t3 + 0.102, t3 + 0.2, wc(shade(GOLD, 0.92)), gold, 0, true);
  mast(f, 0, 0, t3 + 0.2, 0.12, on, GOLD);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(f.b.s, sx * hw * 0.47, t3 + 0.102, sz * hd * 0.47, 0.03, 0.05, 0.03, gold, { top: gold });
}

// 311 South Wacker Drive (Kohn Pedersen Fox, 1990): granite tower stepping up to a lit, colonnaded cylindrical crown.
export function buildChi311Wacker(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, CONCRETE);
  const hw = W * 0.3;
  const hd = D * 0.3;
  const y0 = 0.012;
  const gr = wc(rgb('#d6d1c4'));
  const t1 = levels(f, rect(hw, hd), y0, 1.08 * hs, 13, gr, GLASS, m, 120, { office: true, topCol: wc(ROOF_MEMBRANE) });
  podiumLobby(f, 0, 0, hw * 0.96, hd * 0.96, y0, 0.085, GLASS_PALE, WARM_LIT, wc(LIME), on);
  const t2 = levels(f, rect(hw * 0.82, hd * 0.82), t1 + 0.002, 0.3 * hs, 3, gr, GLASS, m, 121, { office: true, topCol: wc(ROOF_MEMBRANE) });
  const t3 = levels(f, rect(hw * 0.62, hd * 0.62), t2 + 0.002, 0.2 * hs, 2, gr, GLASS, m, 122, { office: true, topCol: wc(rgb('#e4e0d4')) });
  const r = Math.min(hw, hd) * 0.5;
  const ring = regularRing(16, r, r, 0);
  glowBand(f, ring, t3 + 0.002, t3 + 0.2, rgb('#fff1c8'), on);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.cyl(f.b.s, Math.cos(a) * r * 1.08, t3 + 0.002, Math.sin(a) * r * 1.08, 0.012, 0.2, wc(rgb('#efece2')), 5);
  }
  f.cyl(f.b.s, 0, t3 + 0.202, 0, r * 1.2, 0.016, wc(rgb('#efece2')), 16);
  f.dome(f.b.s, 0, t3 + 0.218, 0, r * 0.8, wc(rgb('#b9c4cc')), 12, 3, 0.6);
  mast(f, 0, 0, t3 + 0.218 + r * 0.48, 0.1, on);
}

// Two Prudential Plaza (Loebl Schlossman & Hackl, 1990): slim granite tower with stacked setbacks, an octagonal lantern and a tall steel spire.
export function buildChiTwoPrudential(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, CONCRETE);
  const hw = W * 0.27;
  const hd = D * 0.24;
  const y0 = 0.012;
  const gr = wc(rgb('#cbc5b8'));
  const t1 = levels(f, rect(hw, hd), y0, 1.15 * hs, 14, gr, GLASS, m, 130, { office: true, topCol: wc(ROOF_MEMBRANE) });
  podiumLobby(f, 0, 0, hw * 0.96, hd * 0.96, y0, 0.08, GLASS_PALE, COOL_LIT, wc(STEEL_LT), on);
  const t2 = levels(f, rect(hw * 0.84, hd * 0.84), t1 + 0.002, 0.18 * hs, 2, gr, GLASS, m, 131, { office: true, topCol: wc(ROOF_MEMBRANE) });
  const t3 = levels(f, rect(hw * 0.62, hd * 0.62), t2 + 0.002, 0.14 * hs, 2, gr, GLASS, m, 132, { office: true, topCol: gr });
  const r = Math.min(hw, hd) * 0.42;
  const t4 = levels(f, () => regularRing(8, r, r, Math.PI / 8), t3 + 0.002, 0.14, 2, wc(rgb('#dfe3e6')), GLASS_PALE, m, 133, { office: true, topCol: wc(rgb('#dfe3e6')) });
  f.cyl(f.b.m, 0, t4, 0, r * 0.5, 0.5 * hs, wc(STEEL_LT), 6, 0.006);
  emitSpireBeacon(f, 0, 0, t4 + 0.5 * hs, 0.012, 0.05, on, RED_BEACON);
}

// Monadnock Building (Burnham & Root, 1891): the plain load-bearing brick slab with continuous bay windows and a flared cornice; the "L" rattles past.
export function buildChiMonadnock(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  towerLife(lot, m, PAVE);
  const hw = W * 0.4;
  const hd = D * 0.16;
  const y0 = 0.012;
  const brick = wc(rgb('#b0705a'));
  const H = 1.1 * hs;
  f.rbox(f.b.s, -hw - 0.016, -hd - 0.016, hw + 0.016, hd + 0.016, y0, 0.07, wc(shade(rgb('#b0705a'), 0.85)), { top: wc(shade(rgb('#b0705a'), 0.85)) });
  const y1 = y0 + 0.07;
  const top = levels(f, rect(hw, hd), y1, H, 13, brick, GLASS, m, 140, { topCol: wc(ROOF_MEMBRANE) });
  const rws = rows(y1, H, 13);
  spandrelMoldings(f, front(hw, hd), rws.slice(1), wc(shade(brick, 0.88)));
  for (const t of [-hw * 0.6, 0, hw * 0.6]) {
    f.box(f.b.s, t, y1 + rws[1].y - y1, hd + 0.018, hw * 0.34, rws[12].y + rws[12].h - rws[1].y, 0.036, brick, { top: brick });
    // discrete panes per floor (three sashes between mullions) instead of one continuous lit bar
    for (const r of rws.slice(1)) {
      for (const sg of [-1, 0, 1]) f.box(f.b.g, t + sg * hw * 0.095, r.y + r.h * 0.1, hd + 0.0385, hw * 0.07, r.h * 0.78, 0.005, dayGlass(GLASS, on), { e: on ? 0.2 : 0 });
    }
  }
  const flare = emitLoft;
  flare(f, f.b.s, rectRing(-hw, -hd, hw, hd), rectRing(-hw - 0.03, -hd - 0.03, hw + 0.03, hd + 0.03), top, top + 0.05, brick, wc(brick), 0, false);
  f.rbox(f.b.s, -hw - 0.03, -hd - 0.03, hw + 0.03, hd + 0.03, top + 0.05, 0.016, wc(shade(rgb('#b0705a'), 1.15)), { top: wc(ROOF_MEMBRANE) });
  roofKit(f, hw * 0.5, 0, top + 0.066, 1.1, 1);
  if (!m.boarded) {
    elTrack(f, -hv + 0.1, hv - 0.1, hu - 0.09, 0.26, true, on, true);
    ornateArchEntry(f, front(hw, hd), 0, y1 + 0.004, 0.075, 0.095, wc(rgb('#5a3f34')), wc(LIME), on);
  }
}

/** Plan outline whose edge swells and recedes: the free-form balcony slabs of the Aqua tower. */
function waveRing(hw: number, hd: number, amp: number, phase: number): Pt2[] {
  const out: Pt2[] = [];
  const N = 8;
  const corners: Array<[number, number, number, number]> = [
    [hw, hd, 1, 0],
    [hw, -hd, 0, -1],
    [-hw, -hd, -1, 0],
    [-hw, hd, 0, 1],
  ];
  const nexts: Array<[number, number]> = [[hw, -hd], [-hw, -hd], [-hw, hd], [hw, hd]];
  corners.forEach(([x, z, nx, nz], e) => {
    const [x2, z2] = nexts[e];
    for (let i = 0; i < N; i++) {
      const s = i / N;
      const bump = amp * Math.sin(Math.PI * s) * (0.5 + 0.5 * Math.sin(phase + 7 * s + e * 2.1));
      // outward normal of the edge from corner e to e+1
      const ex = x2 - x;
      const ez = z2 - z;
      const len = Math.hypot(ex, ez);
      const onx = ez / len;
      const onz = -ex / len;
      out.push([x + ex * s + onx * bump + 0 * nx, z + ez * s + onz * bump + 0 * nz]);
    }
  });
  return out;
}

// Aqua (Studio Gang, 2009): a glass tower wrapped in undulating white concrete balcony slabs, on a green-roofed podium.
export function buildChiAquaTower(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const hw = W * 0.2;
  const hd = D * 0.28;
  const y0 = 0.012;
  const pw = W * 0.36;
  const pd = D * 0.38;
  f.rbox(f.b.s, -pw, -pd, pw, pd, y0, 0.07, wc(LIME), { top: wc(rgb('#76b05a')) });
  podiumLobby(f, 0, 0, pw * 0.94, pd * 0.94, y0, 0.062, GLASS_PALE, COOL_LIT, wc(STEEL_LT), on);
  parapet(f, -pw, -pd, pw, pd, y0 + 0.07, 0.022, 0.016, wc(rgb('#f2f0e8')));
  const ys = y0 + 0.075;
  const H = 1.7 * hs;
  const n = 15;
  const wall = wc(rgb('#f1f2f0'));
  const top = levels(f, rect(hw, hd), ys, H, n, wall, GLASS, m, 150, { topCol: wc(ROOF_MEMBRANE) });
  const fh = H / n;
  for (let k = 1; k < n; k++) {
    const ring = waveRing(hw + 0.004, hd + 0.004, 0.06, k * 1.7 + lot.tx);
    emitLoft(f, f.b.s, ring, ring, ys + k * fh + 0.004, ys + k * fh + 0.016, wall, wc(rgb('#fbfbf8')), 0, true);
  }
  parapet(f, -hw, -hd, hw, hd, top, 0.026, 0.016, wc(rgb('#f6f6f2')));
  detail(f, () => f.rbox(f.b.s, -hw * 0.5, -hd * 0.3, hw * 0.5, hd * 0.2, top + 0.003, 0.004, wc(rgb('#4fb4cc'))));
  mast(f, hw * 0.6, -hd * 0.6, top, 0.08, on);
}

/** Petal-edged ring: the scalloped balconies of Marina City. */
function petalRing(r: number, amp: number, cu: number, cv: number): Pt2[] {
  const N = 32;
  const out: Pt2[] = [];
  for (let i = 0; i < N; i++) {
    const a = -(i / N) * Math.PI * 2;
    const rr = r + amp * Math.abs(Math.cos(4 * a));
    out.push([cu + Math.cos(a) * rr, cv + Math.sin(a) * rr]);
  }
  return out;
}

// Marina City (Bertrand Goldberg, 1964-67): two "corn cob" towers, parking ramp decks below and petal balconies above, on the river.
export function buildChiMarinaCity(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hv } = lot;
  towerLife(lot, m, CONCRETE);
  const y0 = 0.012;
  const r = Math.min(W * 0.17, D * 0.17);
  const concrete = wc(rgb('#d5d0c2'));
  [-1, 1].forEach((sgn, idx) => {
    const cu = sgn * W * 0.23;
    const cv = -D * 0.04;
    const decks = 6;
    f.cyl(f.b.s, cu, y0, cv, r * 0.4, decks * 0.045 + 0.02, concrete, 12);
    for (let i = 0; i < decks; i++) {
      const ring = regularRing(20, r * 1.04, r * 1.04, 0, cu, cv);
      emitLoft(f, f.b.s, ring, ring, y0 + 0.015 + i * 0.045, y0 + 0.03 + i * 0.045, concrete, wc(rgb('#bdb8aa')), 0, true);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.cyl(f.b.s, cu + Math.cos(a) * r * 0.96, y0, cv + Math.sin(a) * r * 0.96, 0.008, decks * 0.045 + 0.02, wc(IRON), 5);
    }
    const yb = y0 + decks * 0.045 + 0.03;
    const H = (idx === 0 ? 1.0 : 0.9) * hs;
    const nF = 13;
    const top = levels(f, () => regularRing(16, r * 0.86, r * 0.86, 0, cu, cv), yb, H, nF, wc(rgb('#e0dccf')), GLASS, m, 160 + idx, { topCol: wc(rgb('#bdb8aa')) });
    const fh = H / nF;
    for (let k = 1; k < nF; k += 2) {
      const ring = petalRing(r * 0.86, 0.05, cu, cv);
      emitLoft(f, f.b.s, ring, ring, yb + k * fh + 0.004, yb + k * fh + 0.016, wc(rgb('#f2efe6')), wc(rgb('#fbfaf5')), 0, true);
    }
    f.cyl(f.b.s, cu, top, cv, r * 0.35, 0.06, wc(rgb('#cfd3d6')), 10, r * 0.3, wc(rgb('#e4e7ea')));
    if (idx === 0) mast(f, cu, cv, top + 0.06, 0.08, on);
  });
  pad(f, -W * 0.44, hv - 0.34, W * 0.44, hv - 0.1, wc(rgb('#3f7fa8')), 0.01, 0.006);
  f.box(f.b.g, 0, y0, -D * 0.04, W * 0.3, 0.065, D * 0.2, dayGlassTint(GLASS, WARM_LIT, on, 0.15), { e: on ? 0.2 : 0 });
  if (!m.boarded) detail(f, () => {
    for (const u of [-W * 0.2, W * 0.15]) f.box(f.b.s, u, 0.016, hv - 0.22, 0.09, 0.016, 0.034, rgb('#f2f0e8'), { top: rgb('#d94a3e') });
  });
}

/** Plan of a three-winged "Y" with blunt nosed wings (Lake Point Tower). */
function yRing(R: number, w: number, rot: number): Pt2[] {
  const pts: Pt2[] = [];
  const rn = w / Math.sin(Math.PI / 3);
  for (let j = 0; j < 3; j++) {
    const a = rot - (j * 2 * Math.PI) / 3;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz;
    const pz = dx;
    pts.push([dx * R + px * w, dz * R + pz * w]);
    pts.push([dx * (R + w * 0.5), dz * (R + w * 0.5)]);
    pts.push([dx * R - px * w, dz * R - pz * w]);
    const an = a - Math.PI / 3;
    pts.push([Math.cos(an) * rn, Math.sin(an) * rn]);
  }
  return pts;
}

// Lake Point Tower (Schipporeit & Heinrich, 1968): Y-plan curtain-wall tower in bronze-tinted glass on a landscaped podium.
export function buildChiLakePointTower(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const R = Math.min(W, D) * 0.3;
  const w = R * 0.4;
  const y0 = 0.012;
  const pr = yRing(R * 1.15, w * 1.25, Math.PI / 2);
  emitLoft(f, f.b.s, pr, pr, y0, y0 + 0.07, wc(LIME), wc(rgb('#79b25c')), 0, true);
  podiumLobby(f, 0, 0, R * 0.9, R * 0.9, y0, 0.062, BRONZE_GL, WARM_LIT, wc(IRON), on);
  const ys = y0 + 0.072;
  const H = 1.5 * hs;
  const ring = yRing(R, w, Math.PI / 2);
  const top = levels(f, () => ring, ys, H, 14, wc(rgb('#b3a58a')), BRONZE_GL, m, 170, { topCol: wc(ROOF_MEMBRANE) });
  const c = Math.min(W, D) * 0.1;
  penthouse(f, 0, 0, top, c, c, 0.07, wc(rgb('#a39c8e')));
  mast(f, 0, 0, top + 0.07, 0.08, on);
}

// 860-880 North Lake Shore Drive (Mies van der Rohe, 1951): two black steel-and-glass slabs set at right angles, lobbies recessed behind pilotis.
export function buildChiLakeShoreDrive(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, CONCRETE);
  const y0 = 0.012;
  const lift = 0.09;
  const steel = wc(rgb('#7b8596'));
  const slabs: Array<[number, number, number, number, number, number]> = [
    [-W * 0.15, -D * 0.12, W * 0.25, D * 0.1, 1.45, 0],
    [W * 0.27, D * 0.1, W * 0.1, D * 0.26, 1.33, 1],
  ];
  for (const [cu, cv, sw, sd, hh, k] of slabs) {
    const top = levels(f, rectAt(cu, cv, sw, sd), y0 + lift, hh * hs, 13, steel, GLASS, m, 180 + k, { topCol: wc(rgb('#8a8f96')) });
    // pale mullion lines up both long faces
    detail(f, () => {
      const nm = Math.max(3, Math.round((sw * 2) / 0.1));
      for (let i = 1; i < nm; i++) {
        const t = cu - sw + (sw * 2 * i) / nm;
        panel(f, { side: 0, plane: cv + sd, half: sw }, t - 0.003, t + 0.003, y0 + lift + 0.02, top - 0.03, wc(rgb('#d3d9e0')), 0.004);
      }
    });
    const ncol = Math.max(3, Math.round((sw * 2) / 0.3));
    for (let i = 0; i <= ncol; i++) {
      const u = cu - sw + 0.015 + ((sw * 2 - 0.03) * i) / ncol;
      f.box(f.b.s, u, y0, cv + sd - 0.02, 0.016, lift, 0.016, steel);
      f.box(f.b.s, u, y0, cv - sd + 0.02, 0.016, lift, 0.016, steel);
    }
    f.box(f.b.g, cu, y0, cv, sw * 2 - 0.06, lift * 0.95, sd * 2 - 0.08, dayGlassTint(GLASS, COOL_LIT, on, 0.15), { e: on ? 0.5 : 0 });
    parapet(f, cu - sw, cv - sd, cu + sw, cv + sd, top, 0.02, 0.014, wc(rgb('#7b828c')));
    roofMembrane(f, cu, cv, sw, sd, top + 0.003);
    if (k === 0) roofKit(f, cu + sw * 0.4, cv, top + 0.003, 1, 0);
    else penthouse(f, cu, cv, top + 0.003, 0.12, 0.2, 0.06, wc(rgb('#7b828c')));
  }
}

// Merchandise Mart (Graham, Anderson, Probst & White, 1930): a vast Art Deco limestone block with a stepped central tower, the "L" passing the front.
export function buildChiMerchandiseMart(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  const { hu, hv } = lot;
  towerLife(lot, m, PAVE);
  const hw = W * 0.45;
  const hd = D * 0.28;
  const y0 = 0.012;
  const stone = wc(rgb('#d9ceb2'));
  const t1 = levels(f, rect(hw, hd), y0, 0.9 * hs, 8, stone, GLASS, m, 190, { topCol: wc(ROOF_MEMBRANE) });
  parapet(f, -hw, -hd, hw, hd, t1, 0.028, 0.018, wc(LIME));
  roofMembrane(f, 0, 0, hw, hd, t1 + 0.003);
  spandrelMoldings(f, front(hw, hd), rows(y0, 0.9 * hs, 8), wc(LIME));
  const t2 = levels(f, rect(hw * 0.34, hd * 0.7), t1 + 0.002, 0.5 * hs, 5, stone, GLASS, m, 191, { topCol: stone });
  const t3 = levels(f, rect(hw * 0.2, hd * 0.45), t2 + 0.002, 0.24 * hs, 3, stone, GLASS, m, 192, { topCol: stone });
  f.rbox(f.b.s, -hw * 0.14, -hd * 0.3, hw * 0.14, hd * 0.3, t3 + 0.002, 0.05, wc(GOLD), { top: wc(GOLD) });
  mast(f, 0, 0, t3 + 0.052, 0.1, on, GOLD);
  roofKit(f, hw * 0.7, 0, t1 + 0.003, 1.2, 1);
  if (m.boarded) return;
  ornateArchEntry(f, front(hw, hd), 0, y0 + 0.012, 0.08, 0.09, wc(IRON), wc(GOLD), on);
  for (let i = 0; i < 6; i++) f.box(f.b.s, -hw * 0.75 + i * hw * 0.3, y0, hd + 0.016, 0.034, 0.22, 0.03, wc(LIME), { top: wc(LIME) });
  f.rbox(f.b.s, -hw * 0.9, hd, hw * 0.9, hd + 0.03, y0 + 0.22, 0.02, wc(GOLD));
  elTrack(f, -hu + 0.1, hu - 0.1, hv - 0.075, 0.2, false, on, true);
}

// Colonnaded bank tower (LaSalle Street's neoclassical banks, e.g. Continental Illinois, 1924): a Corinthian colonnade and pediment under a limestone tower and copper pyramid.
export function buildChiColonnadeBank(lot: Lot): void {
  const { m, f, W, D, hs, wc, on } = ctx(lot);
  towerLife(lot, m, LIME);
  const hw = W * 0.36;
  const hd = D * 0.3;
  const y0 = 0.012;
  const stone = wc(rgb('#dad2ba'));
  const t1 = levels(f, rect(hw, hd), y0, 0.38 * hs, 3, stone, GLASS, m, 200, { topCol: wc(ROOF_MEMBRANE) });
  spandrelMoldings(f, front(hw, hd), rows(y0, 0.38 * hs, 3), wc(LIME));
  const t2 = levels(f, rect(hw * 0.68, hd * 0.68), t1 + 0.002, 0.95 * hs, 9, stone, GLASS, m, 201, { topCol: wc(ROOF_MEMBRANE) });
  const t3 = levels(f, rect(hw * 0.5, hd * 0.5), t2 + 0.002, 0.2 * hs, 2, stone, GLASS, m, 202, { topCol: wc(COPPER) });
  const pb = rectRing(-hw * 0.5, -hd * 0.5, hw * 0.5, hd * 0.5);
  const pt = rectRing(-0.025, -0.025, 0.025, 0.025);
  emitLoft(f, f.b.s, pb, pt, t3 + 0.002, t3 + 0.2, wc(COPPER), wc(shade(COPPER, 1.1)), 0, true);
  mast(f, 0, 0, t3 + 0.2, 0.1, on, GOLD);
  const n = 8;
  const colH = 0.26;
  for (let i = 0; i < n; i++) {
    const u = -hw * 0.82 + (i * hw * 1.64) / (n - 1);
    f.cyl(f.b.s, u, y0 + 0.02, hd + 0.05, 0.02, colH, wc(rgb('#eee8d6')), 8);
    f.box(f.b.s, u, y0 + 0.02 + colH, hd + 0.05, 0.05, 0.012, 0.05, wc(LIME));
  }
  const ey = y0 + 0.032 + colH;
  f.rbox(f.b.s, -hw * 0.9, hd + 0.0, hw * 0.9, hd + 0.08, ey, 0.03, wc(LIME), { top: wc(LIME) });
  f.gable(f.b.s, 0, ey + 0.03, hd + 0.04, hw * 1.8, 0.08, 0.07, wc(rgb('#cfc7ae')), false, 0.004);
  f.rbox(f.b.s, -hw * 0.9, hd, hw * 0.9, hd + 0.08, y0, 0.02, wc(LIME), { top: wc(CONCRETE) });
  if (!m.boarded) ornateArchEntry(f, front(hw, hd), 0, y0 + 0.01, 0.085, 0.12, wc(rgb('#6b5328')), wc(GOLD), on);
}

// ------------------------------------------------------------------ REGISTRY

const e = (
  name: string,
  label: string,
  density: 1 | 2 | 3,
  st: WorldStyleBuilderEntry['st'],
  fn: (lot: Lot) => void,
  silhouette?: WorldStyleBuilderEntry['silhouette']
): WorldStyleBuilderEntry => ({ name, label, city: 'Chicago', density, skyscraper: density === 3, theme: 'chicago_prairie', fn, st, ...(silhouette ? { silhouette } : {}) });

export const CHICAGO_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  e('chiPrairieHouse', 'Prairie School Hipped-Eave House', 1, 'house', buildChiPrairieHouse),
  e('chiBrickBungalow', 'Chicago Brick Bungalow', 1, 'house', buildChiBrickBungalow),
  e('chiGreystoneTwoFlat', 'Greystone Bay-Front Two-Flat', 1, 'house', buildChiGreystoneTwoFlat),
  e('chiWorkersCottage', "Balloon-Frame Workers' Cottage", 1, 'house', buildChiWorkersCottage),
  e('chiMaxwellMarket', 'Maxwell Street Tarp Stall Market', 1, 'market', buildChiMaxwellMarket),
  e('chiWrigleyTavern', 'Wrigleyville Rooftop-Bleacher Tavern', 1, 'tavern', buildChiWrigleyTavern),
  e('chiPullmanRowhouse', 'Pullman Brick Rowhouse Row', 1, 'townhouse', buildChiPullmanRowhouse),
  e('chiOakParkQueenAnne', 'Oak Park Queen Anne Turret Villa', 1, 'villa', buildChiOakParkQueenAnne),
  e('chiCourtyardApartments', 'Courtyard Garden Apartment Building', 2, 'apartment', buildChiCourtyardApartments),
  e('chiThreeFlat', 'Chicago Three-Flat with Back Porches', 2, 'apartment', buildChiThreeFlat),
  e('chiLincolnParkWalkup', 'Lincoln Park Bay-Front Walk-Up', 2, 'apartment', buildChiLincolnParkWalkup),
  e('chiLoftBlock', 'Chicago-Window Warehouse Loft Block', 2, 'apartment', buildChiLoftBlock),
  e('chiGoldCoastMansion', 'Gold Coast Romanesque Mansion', 2, 'villa', buildChiGoldCoastMansion),
  e('chiAstorTownhouses', 'Astor Street Limestone Townhouses', 2, 'townhouse', buildChiAstorTownhouses),
  e('chiFultonFoodHall', 'Fulton Market Sawtooth Food Hall', 2, 'market', buildChiFultonFoodHall),
  e('chiJazzLounge', 'Bronzeville Deco Jazz Lounge', 2, 'tavern', buildChiJazzLounge),
  e('chiRelianceStore', 'Reliance-Style White Terracotta Store', 2, 'emporium', buildChiRelianceStore),
  e('chiIronworkCornerStore', 'Sullivan Ironwork Corner Department Store', 2, 'emporium', buildChiIronworkCornerStore),
  e('chiLightCourtBank', 'Rookery Light-Court Bank', 2, 'bank', buildChiLightCourtBank),
  e('chiWillisTower', 'Bundled-Tube Black Supertall (Willis)', 3, 'office_tower', buildChiWillisTower),
  e('chiHancockCenter', 'X-Braced Tapered Obelisk (Hancock)', 3, 'office_tower', buildChiHancockCenter),
  e('chiAonCenter', 'Chamfered White Slab Tower (Aon)', 3, 'office_tower', buildChiAonCenter),
  e('chiTribuneTower', 'Gothic Buttressed Crown Tower (Tribune)', 3, 'office_tower', buildChiTribuneTower, 'stepped'),
  e('chiWrigleyBuilding', 'Twin White Terracotta Clock Towers (Wrigley)', 3, 'office_tower', buildChiWrigleyBuilding),
  e('chiBoardOfTrade', 'Deco Pyramid Tower with Ceres Statue', 3, 'office_tower', buildChiBoardOfTrade, 'stepped'),
  e('chiCarbideCarbon', 'Green Terracotta Gold-Crown Tower', 3, 'office_tower', buildChiCarbideCarbon, 'stepped'),
  e('chi311Wacker', 'Lit Rotunda Crown Tower (311 Wacker)', 3, 'office_tower', buildChi311Wacker, 'stepped'),
  e('chiTwoPrudential', 'Spired Granite Setback Tower (Prudential)', 3, 'office_tower', buildChiTwoPrudential, 'stepped'),
  e('chiMonadnock', 'Monadnock Brick Bay-Window Slab', 3, 'office_tower', buildChiMonadnock),
  e('chiAquaTower', 'Wavy-Balcony Glass Tower (Aqua)', 3, 'apartment', buildChiAquaTower),
  e('chiMarinaCity', 'Corn-Cob Twin Towers (Marina City)', 3, 'apartment', buildChiMarinaCity),
  e('chiLakePointTower', 'Y-Plan Bronze Glass Tower (Lake Point)', 3, 'apartment', buildChiLakePointTower),
  e('chiLakeShoreDrive', 'Mies Black Steel Twin Slabs (Lake Shore Drive)', 3, 'apartment', buildChiLakeShoreDrive),
  e('chiMerchandiseMart', 'Merchandise Mart Deco Mega-Block', 3, 'emporium', buildChiMerchandiseMart),
  e('chiColonnadeBank', 'Colonnaded LaSalle Street Bank Tower', 3, 'bank', buildChiColonnadeBank, 'stepped'),
];
