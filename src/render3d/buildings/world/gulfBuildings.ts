/**
 * `gulf_arabesque` district theme (Gulf Arabesque & Dubai Skyline): 35 buildings (8 D1, 11 D2, 16 D3).
 * Registered in WORLD_STYLE_BUILDERS via this file's GULF_ENTRIES array.
 *
 *  - D1 (8):  Al Bastakiya wind-tower courtyard house, Muharraq coral-stone house, Omani fortified house,
 *             Najdi mud-brick house, spice souk, coffee majlis, mashrabiya courtyard townhouse, palm-garden villa
 *  - D2 (11): Deira balcony block, Jumeirah arch apartments, Doha screen block, Muscat terrace apartments,
 *             Jumeirah townhouse row, Arabic villa compound, Souq Waqif market, dhow cafe, Gold Souk arcade,
 *             wind-tower mall, domed heritage bank
 *  - D3 (16): Burj Khalifa spire, Emirates Towers, Al Bahar Towers, Aldar HQ disc, Etihad Towers, Doha Tower,
 *             Kingdom Centre, Al Faisaliah, Capital Gate, Index Tower, Cayan twist, Princess Tower, Rose Tower,
 *             Almas Tower, Museum-of-the-Future torus, sail bank tower
 *
 * Contract: every vertex inside the lot, zero emissive when dark, powered lots always glow, far LOD keeps the crown
 * (fine screens, slots, merlons, palms and railings live in `detail`), no coplanar faces, no degenerate triangles.
 * Real references are named above each builder; heights and proportions are stylised for the iso view.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, pad, parapet } from '../kit.ts';
import type { WorldStyleBuilderEntry } from '../worldStyles.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  RED_BEACON,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import type { LotMetrics, Pt2 } from './shared.ts';
import { arches, awningStripes, balcony, bladeSign, door, floors, gableTri, lamp, panel } from './dressing.ts';
import type { Face } from './dressing.ts';

// ------------------------------------------------------------------ PALETTE (sand and stone lifted well above 22% luminance)

const SAND = rgb('#e6d3a8');
const SAND_LT = rgb('#f3e8cb');
const SAND_DK = rgb('#cdb283');
const CORAL = rgb('#e0d2b4');
const CORAL_DK = rgb('#c4b38f');
const MUD = rgb('#cfa371');
const MUD_DK = rgb('#b3875a');
const MUD_LT = rgb('#e0bd8c');
const WHITEWASH = rgb('#f7f2e6');
const TERRA = rgb('#d98f5e');
const TURQ = rgb('#33b8b0');
const TURQ_DK = rgb('#22909a');
const TILE_BLUE = rgb('#3a78b8');
const GOLD = rgb('#ecbc3e');
const GOLD_DK = rgb('#c99524');
const TEAK = rgb('#a2703f');
const TEAK_DK = rgb('#7d5230');
const PALM = rgb('#52a045');
const PALM_DK = rgb('#38793d');
const TRUNK = rgb('#8a6340');
const THATCH = rgb('#d8ba72');
const THATCH_DK = rgb('#b99a55');
const SLOT = rgb('#5a4838');
const PAVER = rgb('#dccdaa');
const PAVER_DK = rgb('#c9b78f');
const GLASS_BLUE = rgb('#5f9cc0');
const GLASS_TEAL = rgb('#4fa5ab');
const GLASS_GOLD = rgb('#c9a85a');
const GLASS_SILVER = rgb('#a2bfcf');
const GLASS_SKY = rgb('#76aed0');
const STEEL = rgb('#d0d7dc');
const STEEL_DK = rgb('#98a5ae');
const CHAMPAGNE = rgb('#ddd0b0');
const BRONZE = rgb('#b98f5a');
const CONCRETE = rgb('#d6d0c2');
const WATER = rgb('#4fb7cf');
const POOL_GLOW = rgb('#157f95');
const DIAMOND = rgb('#8fc4e0');
const SAIL_WHITE = rgb('#f4f1ea');
const GRASS = rgb('#6db35a');
const ROOF_PALE = rgb('#d9ccb0');
const LED_CYAN = rgb('#5fe6ff');
const LED_GOLD = rgb('#ffd062');
const LED_MAGENTA = rgb('#ff6fb5');

const OFF = 0.0028;

type RingFn = (t: number) => Pt2[];

// ------------------------------------------------------------------ SHARED PRIVATE HELPERS

/** Paved lot pad; everything else starts on its top (y = 0.01). */
function groundPad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/** Size factor so 1x1, 2x2 and 3x3 lots keep their proportions without breaking the density height bands. */
function sizeK(lot: Lot): number {
  return 0.86 + 0.14 * Math.min(lot.hu, 1.5);
}

/** Tower height factor: 2x2 lots are the reference (1.0). */
function towerK(lot: Lot): number {
  return 0.75 + 0.25 * Math.min(lot.hu, 1.5);
}

function rotRect(cu: number, cv: number, hw: number, hd: number, rot = 0): Pt2[] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return rectRing(-hw, -hd, hw, hd).map(([x, z]): Pt2 => [cu + x * c - z * s, cv + x * s + z * c]);
}

/** Warm masonry body (punched windows, wide piers) from a ring function. Returns the roof-cap top y. */
function masonryBody(
  f: Frame,
  m: LotMetrics,
  ring: RingFn,
  y: number,
  h: number,
  bands: number,
  wall: RGB,
  glass: RGB,
  roof: RGB,
  seedOff: number,
  lit: RGB = WARM_LIT
): number {
  return emitCurtainRingStack(f, ring, y, h, bands, m.wc(wall), m.wc(glass), lit, m.on, m.seed + seedOff, m.wc(roof), false, true);
}

/** Glass / metal tower shaft from a ring function (office schedule by default). */
function towerBody(
  f: Frame,
  m: LotMetrics,
  ring: RingFn,
  y: number,
  h: number,
  bands: number,
  spandrel: RGB,
  glass: RGB,
  seedOff: number,
  opts: { top?: RGB; lit?: RGB; office?: boolean } = {}
): number {
  return emitCurtainRingStack(
    f,
    ring,
    y,
    h,
    bands,
    m.wc(spandrel),
    m.wc(glass),
    opts.lit ?? COOL_LIT,
    m.on,
    m.seed + seedOff,
    m.wc(opts.top ?? spandrel),
    opts.office ?? true,
    false
  );
}

/** Roof parapet around a rect (outer skin flush with the wall below; no coplanar overlap). */
function roofParapet(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB): void {
  parapet(f, u0, v0, u1, v1, y, h, 0.018, col);
}

/** Merlons (stepped Gulf crenellation) around a rect, near-only. */
function merlons(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, step = 0.075, sz = 0.032, h = 0.034): void {
  detail(f, () => {
    const place = (u: number, v: number): void => f.box(f.b.s, u, y, v, sz, h, sz, col, { top: shade(col, 1.06) });
    const nu = Math.max(2, Math.round((u1 - u0 - sz) / step));
    const nv = Math.max(2, Math.round((v1 - v0 - sz) / step));
    for (let i = 0; i <= nu; i++) {
      const u = u0 + sz / 2 + ((u1 - u0 - sz) * i) / nu;
      place(u, v1 - sz / 2);
      place(u, v0 + sz / 2);
    }
    for (let j = 1; j < nv; j++) {
      const v = v0 + sz / 2 + ((v1 - v0 - sz) * j) / nv;
      place(u0 + sz / 2, v);
      place(u1 - sz / 2, v);
    }
  });
}

/** A kite-shaped leaf drawn on both sides (top lit, underside darker); winding fixed so the top always faces up. */
function sheet(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, top: RGB, under: RGB = shade(top, 0.72)): void {
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const [p, q, r, s] = ny >= 0 ? [a, b, c, d] : [a, d, c, b];
  f.quad(bat, p, q, r, s, top);
  const dn = 0.003;
  f.quad(bat, [s[0], s[1] - dn, s[2]], [r[0], r[1] - dn, r[2]], [q[0], q[1] - dn, q[2]], [p[0], p[1] - dn, p[2]], under);
}

/** One drooping palm frond. */
function frond(f: Frame, u: number, y: number, v: number, ang: number, len: number, col: RGB): void {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const w = len * 0.16;
  const base: V3 = [u, y, v];
  const mid: V3 = [u + ca * len * 0.5, y + len * 0.1, v + sa * len * 0.5];
  const tip: V3 = [u + ca * len, y - len * 0.26, v + sa * len];
  const l: V3 = [mid[0] - sa * w, mid[1], mid[2] + ca * w];
  const r: V3 = [mid[0] + sa * w, mid[1], mid[2] - ca * w];
  sheet(f, f.b.s, base, l, tip, r, col);
}

/** Date palm: slim trunk and a rosette of fronds. Near-only prop. */
function palm(f: Frame, u: number, v: number, h: number, seed = 0, y = 0.01): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.012, h, TRUNK, 6, 0.007);
    const yc = y + h;
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + seed * 0.83;
      frond(f, u, yc, v, a, h * 0.62, i % 2 === 0 ? PALM : PALM_DK);
    }
    f.cyl(f.b.s, u, yc - 0.004, v, 0.014, 0.014, PALM_DK, 6, 0.01);
  });
}

/** A palm on each front corner of a big lot (skips 1x1). */
function palmCorners(f: Frame, hu: number, hv: number, h = 0.15, seed = 0, y = 0.01): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.13;
  const ev = hv - 0.13;
  palm(f, -eu, ev, h, seed, y);
  palm(f, eu, ev, h * 0.9, seed + 2, y);
  palm(f, eu, -ev, h * 0.95, seed + 4, y);
}

/** Faces of an arbitrary box so ornament can be hung on it: front (+v) and right (+u) planes plus their t offsets. */
function boxFaces(u: number, v: number, su: number, sv: number): { fr: Face; tf: number; rt: Face; tr: number } {
  return {
    fr: { side: 0, plane: v + sv / 2, half: su / 2 },
    tf: u,
    rt: { side: 1, plane: u + su / 2, half: sv / 2 },
    tr: -v,
  };
}

/** Dark vent slots on the visible faces of a box (wind-tower louvres). Near-only. */
function slotsOn(f: Frame, u: number, v: number, su: number, sv: number, y0: number, y1: number, n: number, col: RGB): void {
  const b = boxFaces(u, v, su, sv);
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n - 0.5;
    const wf = (su / n) * 0.42;
    const wr = (sv / n) * 0.42;
    panel(f, b.fr, b.tf + k * su * 0.86 - wf / 2, b.tf + k * su * 0.86 + wf / 2, y0, y1, col, OFF * 1.6);
    panel(f, b.rt, b.tr + k * sv * 0.86 - wr / 2, b.tr + k * sv * 0.86 + wr / 2, y0, y1, col, OFF * 1.6);
  }
}

/** Barjeel (wind tower): shaft, vented head with louvre slots & timber slats, overhanging hip cap. Returns the top y. */
function windTower(f: Frame, u: number, v: number, s: number, y: number, h: number, wall: RGB, trim: RGB): number {
  const sb = f.b.s;
  const shaftH = h * 0.62;
  f.box(sb, u, y, v, s, shaftH, s, wall, { top: trim });
  const hy = y + shaftH;
  const headH = h * 0.32;
  const hs = s * 1.1;
  f.box(sb, u, hy, v, hs, headH, hs, shade(wall, 0.94), { top: trim });
  slotsOn(f, u, v, hs, hs, hy + headH * 0.14, hy + headH * 0.86, 3, SLOT);
  // Barjeel horizontal timber louvers across the wind-catcher vents and projecting tie poles
  detail(f, () => {
    const b = boxFaces(u, v, hs, hs);
    const yLo = hy + headH * 0.24;
    const yHi = hy + headH * 0.76;
    for (let j = 0; j < 2; j++) {
      const ly = j === 0 ? yLo : yHi;
      panel(f, b.fr, b.tf - hs * 0.43, b.tf + hs * 0.43, ly - 0.003, ly + 0.003, TEAK_DK, OFF * 2.4);
      panel(f, b.rt, b.tr - hs * 0.43, b.tr + hs * 0.43, ly - 0.003, ly + 0.003, TEAK_DK, OFF * 2.4);
    }
    for (const d of [-hs * 0.28, hs * 0.28]) {
      f.box(sb, u + d, hy - 0.006, v + hs * 0.56, 0.007, 0.007, 0.018, TRUNK);
      f.box(sb, u + hs * 0.56, hy - 0.006, v + d, 0.018, 0.007, 0.007, TRUNK);
    }
  });
  const cy = hy + headH;
  f.box(sb, u, cy, v, s * 1.32, 0.012, s * 1.32, trim, { top: shade(trim, 1.08) });
  f.hip(sb, u, cy + 0.012, v, s * 1.2, s * 1.2, h * 0.06, shade(trim, 0.92));
  return cy + 0.012 + h * 0.06;
}

/** Rooftop mashrabiya shade canopy: slim teak/stone posts with slatted pergola roof (near-only). */
function mashrabiyaCanopy(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, h: number, col: RGB = TEAK): void {
  detail(f, () => {
    const sb = f.b.s;
    const dk = shade(col, 0.78);
    for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      f.box(sb, cu + pu * hw * 0.85, y, cv + pv * hd * 0.85, 0.011, h, 0.011, dk);
    }
    f.rbox(sb, cu - hw, cv - hd, cu + hw, cv - hd + 0.014, y + h, 0.01, col);
    f.rbox(sb, cu - hw, cv + hd - 0.014, cu + hw, cv + hd, y + h, 0.01, col);
    const nS = Math.max(3, Math.round((hw * 2) / 0.036));
    for (let i = 0; i <= nS; i++) {
      const su = cu - hw * 0.9 + ((hw * 1.8) * i) / nS;
      f.box(sb, su, y + h + 0.002, cv, 0.009, 0.009, hd * 1.9, shade(col, 1.12));
    }
  });
}

/** Octagonal courtyard fountain with turquoise water basin and central finial spout (near-only). */
function courtyardFountain(f: Frame, u: number, v: number, y: number, r = 0.048, rim: RGB = SAND_LT): void {
  detail(f, () => {
    const sb = f.b.s;
    f.cyl(sb, u, y, v, r, 0.022, rim, 8, r, shade(rim, 0.9));
    f.cyl(sb, u, y + 0.022, v, r * 0.8, 0.004, WATER, 8, r * 0.8, WATER);
    f.cyl(sb, u, y + 0.026, v, r * 0.22, 0.026, SAND_DK, 8, r * 0.14, rim);
    f.dome(f.b.m, u, y + 0.052, v, r * 0.16, GOLD, 6, 2, 1.0);
  });
}

/** Near-only filigree crown collar & ribs around a tower spire (stays below mast top so far LOD matches). */
function spireCrownDetail(f: Frame, u: number, v: number, y: number, r: number, h: number, col: RGB = GOLD): void {
  detail(f, () => {
    f.cyl(f.b.m, u, y, v, r * 1.35, 0.012, col, 8, r * 1.15, shade(col, 1.1));
    f.cyl(f.b.m, u, y + h * 0.45, v, r * 1.05, 0.01, col, 8, r * 0.9, shade(col, 1.1));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      emitStrut(f, f.b.m, [u + Math.cos(a) * r * 1.25, y, v + Math.sin(a) * r * 1.25], [u, y + h * 0.48, v], 0.0032, STEEL_DK);
    }
  });
}

/** Lattice (mashrabiya) screen: timber frame with a chequer of dark openings. Near-only. */
function lattice(f: Frame, face: Face, t0: number, t1: number, y0: number, y1: number, frame: RGB, hole: RGB, cols: number, rows: number, out = OFF * 1.6): void {
  panel(f, face, t0, t1, y0, y1, frame, out);
  const cw = (t1 - t0) / cols;
  const ch = (y1 - y0) / rows;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      if ((i + j) % 2 !== 0) continue;
      panel(f, face, t0 + i * cw + cw * 0.18, t0 + (i + 1) * cw - cw * 0.18, y0 + j * ch + ch * 0.18, y0 + (j + 1) * ch - ch * 0.18, hole, out + 0.003);
    }
  }
}

/** Projecting timber oriel (rawshan) with lattice on its two visible faces and a little roof. */
function oriel(f: Frame, u: number, v: number, w: number, d: number, y: number, h: number, wood: RGB, hole: RGB): void {
  f.box(f.b.s, u, y, v + d / 2, w, h, d, wood, { top: shade(wood, 1.15) });
  const b = boxFaces(u, v + d / 2, w, d);
  const inset = 0.012;
  lattice(f, b.fr, b.tf - w / 2 + inset, b.tf + w / 2 - inset, y + 0.014, y + h - 0.014, shade(wood, 1.12), hole, Math.max(3, Math.round(w / 0.022)), 3);
  lattice(f, b.rt, b.tr - d / 2 + 0.008, b.tr + d / 2 - 0.008, y + 0.014, y + h - 0.014, shade(wood, 1.12), hole, 2, 3);
  f.box(f.b.s, u, y + h, v + d / 2, w + 0.016, 0.008, d + 0.016, shade(wood, 0.82), { top: shade(wood, 1.25) });
}

/** Dome on a short drum with a gold finial. Returns the top y. */
function domeAt(f: Frame, u: number, v: number, y: number, r: number, wall: RGB, domeCol: RGB, drumH = r * 0.5): number {
  const sb = f.b.s;
  f.cyl(sb, u, y, v, r * 1.04, drumH, wall, 14, r * 1.04, shade(wall, 1.05));
  const dy = y + drumH;
  f.dome(sb, u, dy + 0.002, v, r, domeCol, 14, 5, 1.0);
  const top = dy + 0.002 + r;
  f.cyl(f.b.m, u, top - 0.006, v, 0.007, r * 0.55, GOLD, 5, 0.003);
  f.dome(f.b.m, u, top + r * 0.28, v, 0.013, GOLD, 6, 2, 1);
  return top + r * 0.55;
}

/** A pointed-arch opening (dark leaf under a triangular head) on a face. Near-only. */
function pointedArch(f: Frame, face: Face, t: number, y: number, w: number, h: number, leaf: RGB, frame: RGB, out = OFF * 2): void {
  panel(f, face, t - w / 2 - 0.006, t + w / 2 + 0.006, y, y + h, frame, out);
  panel(f, face, t - w / 2, t + w / 2, y, y + h, leaf, out + 0.003);
  gableTri(f, face, t - w / 2 - 0.006, t + w / 2 + 0.006, y + h, w * 0.5, frame, out);
  gableTri(f, face, t - w / 2, t + w / 2, y + h, w * 0.42, leaf, out + 0.003);
}

/** Emissive band that is a plain solid band when the lot is dark (LED crowns, neon strips). */
function glowLoft(f: Frame, m: LotMetrics, bot: readonly Pt2[], top: readonly Pt2[], y0: number, y1: number, col: RGB, e: number, cap = true): void {
  if (m.on) emitLoft(f, f.b.e, bot, top, y0, y1, col, col, e, cap, e);
  else emitLoft(f, f.b.s, bot, top, y0, y1, shade(col, 0.8), shade(col, 0.9), 0, cap, 0);
}

/** Slim emissive pin (beacon or lamp head) that stays a dark post when the lot is unpowered. */
function lantern(f: Frame, m: LotMetrics, u: number, v: number, y: number, h: number, col: RGB): void {
  f.cyl(f.b.m, u, y, v, 0.006, h, STEEL_DK, 5, 0.004);
  if (m.on) f.box(f.b.e, u, y + h, v, 0.02, 0.02, 0.02, col, { e: 2.7 });
  else f.box(f.b.s, u, y + h, v, 0.02, 0.02, 0.02, shade(col, 0.7));
}

/** A row of warm string-light bulbs under a canopy (steady 2.5+ accent band); dark pegs when unpowered. Near-only. */
function bulbRow(f: Frame, m: LotMetrics, u0: number, u1: number, v: number, y: number, n: number): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const u = u0 + ((u1 - u0) * (i + 0.5)) / n;
      if (m.on) f.box(f.b.e, u, y, v, 0.02, 0.018, 0.02, LED_GOLD, { e: 2.7 });
      else f.box(f.b.s, u, y, v, 0.02, 0.018, 0.02, GOLD_DK);
    }
  });
}

/** Water tank + AC boxes on a flat roof (near-only; kept clear of crowns). */
function roofKit(f: Frame, u: number, v: number, y: number, seed: number): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.04, 0.06, WHITEWASH, 8, 0.04, STEEL);
    f.box(f.b.s, u + 0.1, y, v - 0.02 * (seed % 3), 0.07, 0.035, 0.05, STEEL, { top: shade(STEEL, 1.1) });
  });
}

/** Cone-roofed stack of spices (market stall goods). */
function spiceHeap(f: Frame, u: number, y: number, v: number, r: number, col: RGB): void {
  detail(f, () => {
    const apex: V3 = [u, y + r * 0.95, v];
    const pts: V3[] = [];
    for (let i = 0; i < 6; i++) {
      const a = -(i / 6) * Math.PI * 2;
      pts.push([u + Math.cos(a) * r, y, v + Math.sin(a) * r]);
    }
    for (let i = 0; i < 6; i++) f.tri(f.b.s, pts[i], pts[(i + 1) % 6], apex, shade(col, i % 2 === 0 ? 1.1 : 0.88));
  });
}

// ------------------------------------------------------------------ D1: LOW DENSITY (8)

const WIN_DARK = rgb('#4a7488');
const WIN_TEAL = rgb('#3f7f8c');

/** Round-ring merlons on a circular roof edge. Near-only. */
function ringMerlons(f: Frame, cu: number, cv: number, r: number, y: number, n: number, col: RGB, sz = 0.03): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      f.box(f.b.s, cu + Math.cos(a) * (r - sz * 0.6), y, cv + Math.sin(a) * (r - sz * 0.6), sz, 0.032, sz, col, { top: shade(col, 1.06) });
    }
  });
}

// Al Bastakiya (Al Fahidi historic district, Dubai): coral-and-gypsum courtyard house with a barjeel wind tower.
export function buildGulfBastakiya(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.4;
  const vA = m.v0 + 0.05;
  const vB = vA + m.d * 0.52;
  const vF = m.v1 - 0.045;
  const top = masonryBody(f, m, () => rectRing(-hw, vA, hw, vB), 0.01, 0.2 * k, 2, CORAL, WIN_DARK, ROOF_PALE, 0);
  roofParapet(f, -hw, vA, hw, vB, top, 0.026, SAND_LT);
  windTower(f, hw - 0.13, vB - 0.13, 0.12, top, 0.15 * k, SAND, SAND_LT);
  roofKit(f, -hw * 0.45, (vA + vB) / 2 - 0.05, top, 1);
  // courtyard: low walls, gate, paving, palm, well
  f.rbox(sb, -hw, vF - 0.03, hw, vF, 0.01, 0.1, CORAL, { top: SAND_LT });
  f.rbox(sb, -hw, vB, -hw + 0.03, vF - 0.03, 0.01, 0.1, CORAL, { top: SAND_LT });
  f.rbox(sb, hw - 0.03, vB, hw, vF - 0.03, 0.01, 0.1, CORAL, { top: SAND_LT });
  f.flat(sb, -hw + 0.03, vB, hw - 0.03, vF - 0.03, 0.0125, PAVER_DK);
  door(f, { side: 0, plane: vF, half: hw }, 0, 0.01, 0.06, 0.058, TEAK, SAND_LT, true);
  door(f, { side: 0, plane: vB, half: hw }, -hw * 0.3, 0.0125, 0.045, 0.07, TEAK_DK, SAND_LT, true);
  palm(f, -hw * 0.5, vB + (vF - vB) * 0.55, 0.15 * k, 1, 0.0125);
  detail(f, () => {
    f.cyl(sb, hw * 0.45, 0.0125, vB + (vF - vB) * 0.5, 0.035, 0.035, SAND_DK, 8, 0.035, WATER);
  });
  courtyardFountain(f, -hw * 0.12, vB + (vF - vB) * 0.48, 0.0125, 0.046, SAND_LT);
  mashrabiyaCanopy(f, 0, (vA + vB) / 2, hw * 0.28, (vB - vA) * 0.26, top, 0.065 * k, TEAK);
  lamp(f, hw * 0.15, 0.0125, vF - 0.06, m.on, 0.09);
  // second, shorter barjeel and a shaded arcade along the courtyard side of the house
  windTower(f, -hw + 0.13, vB - 0.13, 0.1, top, 0.09 * k, SAND_LT, TURQ_DK);
  const ay = 0.01 + 0.11 * k;
  f.rbox(sb, -hw + 0.03, vB + 0.005, hw - 0.03, vB + 0.06, ay, 0.014, TEAK, { top: TEAK_DK });
  detail(f, () => {
    const nC = 4;
    for (let i = 0; i <= nC; i++) f.box(sb, -hw + 0.04 + ((hw * 2 - 0.08) * i) / nC, 0.0125, vB + 0.05, 0.012, ay - 0.0125, 0.012, WHITEWASH);
    for (let i = 0; i < 6; i++) f.box(sb, -hw + 0.06 + ((hw * 2 - 0.12) * i) / 5, ay + 0.014, vB + 0.032, 0.01, 0.008, 0.06, TEAK);
  });
  palm(f, hw * 0.55, vB + (vF - vB) * 0.72, 0.12 * k, 31, 0.0125);
  if (lot.hu > 0.9) palm(f, -hw * 0.1, vB + (vF - vB) * 0.8, 0.1 * k, 32, 0.0125);
}

// Muharraq pearl-merchant house (Manama, Bahrain Pearling Path): coral-stone block with timber oriels and a crenellated roof.
export function buildGulfMuharraqCoral(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER_DK);
  const hw = m.w * 0.4;
  const hd = m.d * 0.33;
  const top = masonryBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, 0.25 * k, 2, CORAL_DK, WIN_DARK, SAND_LT, 11);
  // lime-plaster string course and plinth
  f.rbox(sb, -hw - 0.006, -hd - 0.006, hw + 0.006, hd + 0.006, 0.01, 0.03, SAND_LT);
  f.rbox(sb, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, 0.01 + 0.125 * k, 0.014, SAND_LT);
  merlons(f, -hw, -hd, hw, hd, top, SAND_LT);
  // stair bulkhead on the roof
  f.rbox(sb, hw - 0.17, -hd + 0.03, hw - 0.04, -hd + 0.16, top, 0.07, CORAL, { top: SAND_LT });
  const y2 = 0.01 + 0.125 * k + 0.02;
  oriel(f, -hw * 0.38, hd, Math.min(0.22, hw * 0.6), 0.05, y2, 0.11 * k, TEAK, SLOT);
  oriel(f, hw * 0.52, hd, Math.min(0.14, hw * 0.4), 0.045, y2, 0.11 * k, TEAK, SLOT);
  door(f, { side: 0, plane: hd, half: hw }, hw * 0.1, 0.01, 0.06, 0.09, TEAK_DK, SAND_LT, true);
  detail(f, () => {
    f.box(sb, -hw * 0.75, 0.01, hd + 0.05, 0.2, 0.03, 0.04, CORAL, { top: SAND_LT });
  });
  palm(f, hw + 0.0, hd + 0.06, 0.13 * k, 2);
  lamp(f, -hw * 0.05, 0.01, hd + 0.05, m.on, 0.09);
  // coral-block courses: alternating pale and dark bands, a stepped second volume and a terrace pergola
  for (const [by, bc] of [[0.01 + 0.04 * k, SAND_LT], [0.01 + 0.085 * k, CORAL], [0.01 + 0.19 * k, CORAL_DK]] as Array<[number, RGB]>) {
    f.rbox(sb, -hw - 0.004, -hd - 0.004, hw + 0.004, hd + 0.004, by, 0.01, bc);
  }
  const tw = masonryBody(f, m, () => rectRing(-hw * 0.55, -hd * 0.6, hw * 0.1, hd * 0.5), top, 0.1 * k, 2, CORAL, WIN_DARK, SAND_LT, 12);
  roofParapet(f, -hw * 0.55, -hd * 0.6, hw * 0.1, hd * 0.5, tw, 0.02, SAND_LT);
  detail(f, () => {
    for (const [pu, pv] of [[hw * 0.3, hd * 0.0], [hw * 0.85, hd * 0.0], [hw * 0.3, hd * 0.7], [hw * 0.85, hd * 0.7]]) f.box(sb, pu, top, pv, 0.012, 0.07, 0.012, TEAK_DK);
    f.rbox(sb, hw * 0.25, -0.02, hw * 0.9, hd * 0.75, top + 0.07, 0.01, THATCH);
  });
}

// Omani fortified house (Muscat / Nizwa vernacular): whitewashed block, round crenellated corner tower, studded gate.
export function buildGulfOmaniFort(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.4;
  const hd = m.d * 0.3;
  const vc = -m.d * 0.08;
  const top = masonryBody(f, m, () => rectRing(-hw, vc - hd, hw * 0.55, vc + hd), 0.01, 0.17 * k, 2, WHITEWASH, WIN_DARK, SAND_LT, 21);
  roofParapet(f, -hw, vc - hd, hw * 0.55, vc + hd, top, 0.03, WHITEWASH);
  // round tower at the front-right corner, taller than the house
  const tr = Math.min(0.13, m.w * 0.15);
  const tu = hw - tr;
  const tv = vc + hd - tr * 0.2;
  const ttop = masonryBody(f, m, () => regularRing(10, tr, tr, 0, tu, tv), 0.01, 0.28 * k, 3, WHITEWASH, WIN_DARK, SAND_LT, 22);
  f.cyl(sb, tu, ttop - 0.002, tv, tr * 1.12, 0.02, TERRA, 10, tr * 1.12, shade(TERRA, 1.1));
  ringMerlons(f, tu, tv, tr * 1.12, ttop + 0.018, 8, WHITEWASH);
  // enclosing wall with merlons and a studded gate
  const vF = m.v1 - 0.045;
  f.rbox(sb, -hw, vF - 0.03, tu - tr - 0.02, vF, 0.01, 0.1, WHITEWASH, { top: SAND_LT });
  f.rbox(sb, -hw, vc + hd, -hw + 0.03, vF - 0.03, 0.01, 0.1, WHITEWASH, { top: SAND_LT });
  merlons(f, -hw, vF - 0.03, tu - tr - 0.02, vF, 0.11, WHITEWASH, 0.07, 0.026, 0.026);
  door(f, { side: 0, plane: vF, half: hw }, -hw * 0.35, 0.01, 0.07, 0.06, TEAK_DK, TERRA, true);
  detail(f, () => {
    for (let i = 0; i < 3; i++) panel(f, { side: 0, plane: vF, half: hw }, -hw * 0.35 - 0.02 + i * 0.02, -hw * 0.35 - 0.012 + i * 0.02, 0.03, 0.036, GOLD_DK, OFF * 3.6);
  });
  f.flat(sb, -hw + 0.03, vc + hd, tu - tr - 0.02, vF - 0.03, 0.0125, PAVER_DK);
  palm(f, -hw * 0.45, vc + hd + (vF - vc - hd) * 0.5, 0.15 * k, 3, 0.0125);
  courtyardFountain(f, -hw * 0.12, vc + hd + (vF - vc - hd) * 0.52, 0.0125, 0.042, WHITEWASH);
  mashrabiyaCanopy(f, -hw * 0.22, vc, hw * 0.35, hd * 0.5, top + 0.002, 0.06 * k, TEAK);
  lantern(f, m, tu - tr - 0.05, vF - 0.06, 0.0125, 0.07, LED_GOLD);
}

// Najdi mud-brick house (Diriyah / Riyadh heartland): rammed-earth walls, stepped corner horns, triangular window frieze.
export function buildGulfNajdiMud(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, SAND_DK);
  const hw = m.w * 0.38;
  const hd = m.d * 0.3;
  const vc = -m.d * 0.05;
  const top = masonryBody(f, m, () => rectRing(-hw, vc - hd, hw, vc + hd), 0.01, 0.24 * k, 2, MUD, WIN_TEAL, MUD_LT, 31);
  // palm-trunk beam ends under the parapet line and a triangular-window frieze
  const fr: Face = { side: 0, plane: vc + hd, half: hw };
  const rt: Face = { side: 1, plane: hw, half: hd };
  detail(f, () => {
    const n = Math.max(4, Math.round((hw * 2) / 0.07));
    for (let i = 0; i < n; i++) {
      const t = -hw + ((i + 0.5) * hw * 2) / n;
      panel(f, fr, t - 0.007, t + 0.007, top - 0.03, top - 0.016, TRUNK, OFF * 3);
      gableTri(f, fr, t - 0.016, t + 0.016, 0.01 + 0.24 * k * 0.5 + 0.002, 0.028, SLOT, OFF * 2);
    }
    const nr = Math.max(3, Math.round((hd * 2) / 0.07));
    for (let i = 0; i < nr; i++) {
      const t = -hd + ((i + 0.5) * hd * 2) / nr;
      panel(f, rt, t - 0.007, t + 0.007, top - 0.03, top - 0.016, TRUNK, OFF * 3);
    }
  });
  roofParapet(f, -hw, vc - hd, hw, vc + hd, top, 0.034, MUD_LT);
  // stepped corner horns
  for (const [cu, cv] of [[-hw, vc - hd], [hw, vc - hd], [-hw, vc + hd], [hw, vc + hd]]) {
    const ox = cu < 0 ? 0.03 : -0.03;
    const oz = cv < vc ? 0.03 : -0.03;
    const tcu = cu + ox * 0.92;
    const tcv = cv + oz * 0.92;
    emitLoft(f, sb, rotRect(tcu, tcv, 0.034, 0.034), rotRect(tcu, tcv, 0.02, 0.02), top + 0.034, top + 0.15 * k, MUD_DK, MUD_LT, 0, true);
    detail(f, () => {
      f.box(sb, tcu, top + 0.034 + 0.03, tcv + (oz > 0 ? 0.034 : -0.034) * 0.0, 0.012, 0.02, 0.012, SLOT);
    });
  }
  detail(f, () => {
    // triangular window cut-outs on the right wall and a lower frieze on the front
    for (let i = 0; i < 4; i++) {
      const t = -hd + ((i + 0.5) * hd * 2) / 4;
      gableTri(f, rt, t - 0.018, t + 0.018, 0.01 + 0.06 * k, 0.034, SLOT, OFF * 2);
    }
    const nT = Math.max(3, Math.round((hw * 2) / 0.1));
    for (let i = 0; i < nT; i++) {
      const t = -hw + ((i + 0.5) * hw * 2) / nT;
      gableTri(f, fr, t - 0.016, t + 0.016, 0.01 + 0.06 * k, 0.03, SLOT, OFF * 2);
    }
  });
  // single-storey wing with a walled yard
  const wu0 = -hw;
  const wu1 = hw;
  const vF = m.v1 - 0.045;
  f.rbox(sb, wu0, vF - 0.03, wu1, vF, 0.01, 0.09, MUD, { top: MUD_LT });
  f.rbox(sb, wu0, vc + hd, wu0 + 0.03, vF - 0.03, 0.01, 0.09, MUD, { top: MUD_LT });
  f.rbox(sb, wu1 - 0.03, vc + hd, wu1, vF - 0.03, 0.01, 0.09, MUD, { top: MUD_LT });
  door(f, { side: 0, plane: vF, half: hw }, hw * 0.3, 0.01, 0.06, 0.055, TEAK_DK, MUD_LT, false);
  f.flat(sb, wu0 + 0.03, vc + hd, wu1 - 0.03, vF - 0.03, 0.0125, SAND);
  palm(f, -hw * 0.45, vc + hd + (vF - vc - hd) * 0.5, 0.15 * k, 4, 0.0125);
  palm(f, hw * 0.1, vc + hd + (vF - vc - hd) * 0.6, 0.12 * k, 5, 0.0125);
  courtyardFountain(f, hw * 0.42, vc + hd + (vF - vc - hd) * 0.48, 0.0125, 0.04, MUD_LT);
  mashrabiyaCanopy(f, 0, vc, hw * 0.36, hd * 0.44, top + 0.002, 0.06 * k, TEAK_DK);
  lamp(f, -hw * 0.1, 0.0125, vF - 0.05, m.on, 0.08);
}

// Spice souk, Deira (Dubai): barasti palm-frond stalls with sacks and heaps of spice in front of a rendered shop row.
export function buildGulfSpiceSouk(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER_DK);
  const hw = m.w * 0.42;
  const vA = m.v0 + 0.04;
  const top = masonryBody(f, m, () => rectRing(-hw, vA, hw, vA + m.d * 0.26), 0.01, 0.16 * k, 2, SAND, WIN_DARK, ROOF_PALE, 41);
  roofParapet(f, -hw, vA, hw, vA + m.d * 0.26, top, 0.022, SAND_LT);
  const spice: readonly RGB[] = [rgb('#d6452a'), rgb('#e8b02a'), rgb('#9c5a2c'), rgb('#6aa04a'), rgb('#e98a2e')];
  const cloth: readonly RGB[] = [TURQ, TERRA, SAND_LT, TILE_BLUE];
  const n = lot.hu < 0.9 ? 3 : 4;
  const stallW = (hw * 2) / n;
  const sv = m.v1 - 0.04 - m.d * 0.27;
  for (let i = 0; i < n; i++) {
    const cu = -hw + (i + 0.5) * stallW;
    const sd = m.d * 0.2;
    const roofH = (0.07 + 0.012 * (i % 2)) * k;
    // counter, four posts and a barasti roof
    f.box(sb, cu, 0.01, sv, stallW * 0.78, 0.04, sd * 0.8, TEAK, { top: shade(TEAK, 1.2) });
    for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      f.box(sb, cu + pu * stallW * 0.4, 0.01, sv + pv * sd * 0.46, 0.01, 0.11 * k, 0.01, TEAK_DK);
    }
    f.gable(sb, cu, 0.01 + 0.11 * k, sv, stallW * 0.92, sd * 1.05, roofH, i % 2 === 0 ? THATCH : THATCH_DK, true, 0.012);
    // striped cloth valance on the front edge
    f.box(sb, cu, 0.01 + 0.095 * k, sv + sd * 0.49, stallW * 0.8, 0.02, 0.006, cloth[(i + Math.floor(lot.r(3101) * 4)) % cloth.length]);
    for (let j = 0; j < 3; j++) {
      spiceHeap(f, cu - stallW * 0.24 + j * stallW * 0.24, 0.05, sv, stallW * 0.1, spice[(i * 3 + j) % spice.length]);
    }
    detail(f, () => {
      f.box(sb, cu - stallW * 0.28, 0.01, sv + sd * 0.62, 0.045, 0.05, 0.045, THATCH_DK, { top: THATCH });
      f.box(sb, cu + stallW * 0.28, 0.01, sv + sd * 0.62, 0.045, 0.04, 0.045, SAND_DK, { top: SAND_LT });
    });
    lantern(f, m, cu, sv + sd * 0.5, 0.01 + 0.11 * k - 0.045, 0.025, LED_GOLD);
  }
  palm(f, -hw - 0.0, m.v1 - 0.06, 0.13 * k, 6);
}

// Coffee majlis (Doha, Souq Waqif): rendered hall with a pointed-arch porch, small dome and a glowing dallah sign.
export function buildGulfCoffeeMajlis(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.42;
  const vA = m.v0 + 0.05;
  const vB = vA + m.d * 0.46;
  const top = masonryBody(f, m, () => rectRing(-hw, vA, hw, vB), 0.01, 0.2 * k, 2, SAND, WIN_TEAL, SAND_LT, 51);
  f.rbox(sb, -hw - 0.006, vA - 0.006, hw + 0.006, vB + 0.006, top - 0.044, 0.016, TURQ);
  roofParapet(f, -hw, vA, hw, vB, top, 0.024, SAND_LT);
  domeAt(f, -hw * 0.4, (vA + vB) / 2, top, 0.115 * k, SAND_LT, TURQ_DK, 0.05);
  // porch: flat slab on slim columns with pointed-arch bays behind
  const pv1 = m.v1 - 0.045;
  const pv0 = vB + 0.01;
  const nCol = lot.hu < 0.9 ? 4 : 5;
  for (let i = 0; i < nCol; i++) {
    const cu = -hw + 0.03 + (i * (hw * 2 - 0.06)) / (nCol - 1);
    f.cyl(sb, cu, 0.01, pv1 - 0.02, 0.011, 0.1, WHITEWASH, 7);
  }
  f.rbox(sb, -hw, pv0, hw, pv1, 0.108, 0.018, SAND_LT, { top: SAND_DK });
  bulbRow(f, m, -hw + 0.05, hw - 0.05, (pv0 + pv1) / 2, 0.089, nCol + 1);
  const fr: Face = { side: 0, plane: vB, half: hw };
  detail(f, () => {
    for (let i = 0; i < 3; i++) pointedArch(f, fr, -hw * 0.6 + i * hw * 0.6, 0.01, 0.07, 0.07, WIN_TEAL, SAND_LT);
    // low majlis cushions and a coffee table under the porch
    for (let i = 0; i < 3; i++) f.box(sb, -hw * 0.5 + i * hw * 0.5, 0.01, pv1 - 0.08, 0.1, 0.022, 0.05, i % 2 === 0 ? TERRA : TILE_BLUE, { top: shade(TERRA, 1.2) });
  });
  // dallah (coffee pot) sign on a pole: steady architectural gold glow when powered (zero when !m.on)
  const du = hw - 0.06;
  const dv = pv1 - 0.02;
  f.cyl(f.b.m, du, 0.01, dv, 0.006, 0.26 * k, STEEL_DK, 5, 0.005);
  const sy = 0.01 + 0.26 * k;
  if (m.on) {
    f.ellipsoid(f.b.e, du, sy + 0.035, dv, 0.03, 0.035, 0.03, LED_GOLD, 8, 5, 2.75);
    f.box(f.b.e, du + 0.03, sy + 0.045, dv, 0.035, 0.012, 0.012, LED_GOLD, { e: 2.75 });
  } else {
    f.ellipsoid(f.b.s, du, sy + 0.035, dv, 0.03, 0.035, 0.03, GOLD_DK, 8, 5);
    f.box(f.b.s, du + 0.03, sy + 0.045, dv, 0.035, 0.012, 0.012, GOLD_DK);
  }
  f.dome(sb, du, sy + 0.068, dv, 0.014, GOLD_DK, 6, 2, 1);
  palm(f, -hw - 0.0, pv1 - 0.03, 0.13 * k, 7);
  // roof majlis tent on posts, rug and a water tank
  const tu = hw * 0.55;
  const tv = (vA + vB) / 2;
  detail(f, () => {
    for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(sb, tu + pu * hw * 0.3, top, tv + pv * (vB - vA) * 0.3, 0.012, 0.08 * k, 0.012, TEAK_DK);
    f.flat(sb, tu - hw * 0.28, tv - (vB - vA) * 0.28, tu + hw * 0.28, tv + (vB - vA) * 0.28, top + 0.0015, TERRA);
  });
  f.hip(sb, tu, top + 0.08 * k, tv, hw * 0.7, (vB - vA) * 0.7, 0.07 * k, TURQ);
  roofKit(f, -hw * 0.7, vB - 0.1, top, 3);
  // second forecourt palm
  if (lot.hu > 0.9) palm(f, hw, pv1 - 0.03, 0.12 * k, 8);
}

// Mashrabiya courtyard townhouse (Al Fahidi / Deira old town, Dubai): timber oriels, turquoise shutters, roof pergola.
export function buildGulfMashrabiyaTownhouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.33;
  const hd = m.d * 0.34;
  const vc = -m.d * 0.04;
  const top = masonryBody(f, m, () => rectRing(-hw, vc - hd, hw, vc + hd), 0.01, 0.27 * k, 2, SAND, WIN_DARK, SAND_LT, 61);
  const hv = vc + hd;
  roofParapet(f, -hw, vc - hd, hw, hv, top, 0.03, SAND_LT);
  const y2 = 0.01 + 0.135 * k + 0.012;
  oriel(f, -hw * 0.45, hv, hw * 0.7, 0.05, y2, 0.13 * k, TEAK, SLOT);
  oriel(f, hw * 0.45, hv, hw * 0.7, 0.05, y2, 0.13 * k, TEAK, SLOT);
  door(f, { side: 0, plane: hv, half: hw }, 0, 0.01, 0.07, 0.1, TURQ_DK, SAND_LT, true);
  // lattice-screened courtyard gate wall to the right
  const gu0 = hw + 0.01;
  const gu1 = m.u1 - 0.02;
  f.rbox(sb, gu0, hv - 0.2, gu1, hv - 0.17, 0.01, 0.12, SAND, { top: SAND_LT });
  const gf: Face = { side: 0, plane: hv - 0.17, half: 0 };
  lattice(f, gf, gu0 + 0.012, gu1 - 0.012, 0.045, 0.115, TEAK, SLOT, Math.max(3, Math.round((gu1 - gu0) / 0.024)), 3);
  // rooftop timber pergola
  detail(f, () => {
    for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(sb, pu * hw * 0.55, top, vc + pv * hd * 0.5, 0.012, 0.07, 0.012, TEAK_DK);
    for (let i = 0; i < 5; i++) f.box(sb, -hw * 0.55 + i * hw * 0.275, top + 0.07, vc, 0.012, 0.01, hd * 1.2, TEAK);
  });
  palm(f, gu0 + (gu1 - gu0) * 0.5, hv - 0.32 * 0, 0.13 * k, 8);
  courtyardFountain(f, gu0 + (gu1 - gu0) * 0.5, hv - 0.09, 0.01, 0.038, SAND_LT);
  lamp(f, -hw - 0.04, 0.01, hv - 0.03, m.on, 0.09);
}

// Palm-garden villa (Abu Dhabi): domed central hall, arched loggia wings, walled garden with pool and date palms.
export function buildGulfPalmVilla(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, GRASS);
  const hw = m.w * 0.42;
  const vA = m.v0 + 0.04;
  const vB = vA + m.d * 0.4;
  const cw = hw * 0.4;
  const topC = masonryBody(f, m, () => rectRing(-cw, vA, cw, vB), 0.01, 0.19 * k, 2, WHITEWASH, WIN_TEAL, SAND_LT, 71);
  roofParapet(f, -cw, vA, cw, vB, topC, 0.022, SAND_LT);
  domeAt(f, 0, (vA + vB) / 2, topC + 0.022, Math.min(cw * 0.78, 0.085 * k), SAND_LT, TURQ_DK, 0.045);
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? -hw : cw;
    const u1 = s < 0 ? -cw : hw;
    const tw = masonryBody(f, m, () => rectRing(u0, vA + 0.04, u1, vB - 0.02), 0.01, 0.13 * k, 2, WHITEWASH, WIN_TEAL, SAND_LT, 72 + s);
    roofParapet(f, u0, vA + 0.04, u1, vB - 0.02, tw, 0.02, SAND_LT);
    const wf: Face = { side: 0, plane: vB - 0.02, half: hw };
    detail(f, () => {
      const nA = 2;
      for (let i = 0; i < nA; i++) pointedArch(f, wf, (u0 + u1) / 2 - 0.05 + i * 0.1, 0.01, 0.05, 0.05, WIN_TEAL, TURQ);
    });
  }
  door(f, { side: 0, plane: vB, half: cw }, 0, 0.01, 0.07, 0.09, TEAK_DK, GOLD_DK, true);
  // garden: lawn, pool with coping, hedges and palms
  const gv0 = vB + 0.02;
  const gv1 = m.v1 - 0.04;
  f.flat(sb, -hw, gv0, hw, gv1, 0.0125, shade(GRASS, 1.08));
  const pw = Math.min(hw * 0.7, 0.4);
  const pz0 = gv0 + (gv1 - gv0) * 0.22;
  const pz1 = gv1 - (gv1 - gv0) * 0.2;
  f.rbox(sb, -pw, pz0, pw, pz1, 0.0, 0.02, STEEL, { top: STEEL });
  const wy = 0.0225;
  // dark water body with a row of under-water lamps (steady 2.5+ band): one flat glowing panel blows out at night
  f.flat(sb, -pw + 0.012, pz0 + 0.012, pw - 0.012, pz1 - 0.012, wy, shade(WATER, 0.78));
  if (m.on) {
    const nl = 3;
    for (let i = 0; i < nl; i++) {
      const lv = pz0 + 0.012 + ((pz1 - pz0 - 0.024) * (i + 0.5)) / nl;
      for (const lu of [-pw * 0.62, pw * 0.62]) f.box(f.b.e, lu, wy - 0.001, lv, 0.03, 0.003, 0.03, POOL_GLOW, { e: 2.5 });
    }
  }
  palm(f, -hw + 0.04, gv0 + 0.05, 0.16 * k, 9, 0.0125);
  palm(f, hw - 0.04, gv0 + 0.08, 0.14 * k, 10, 0.0125);
  palm(f, hw - 0.05, gv1 - 0.04, 0.12 * k, 11, 0.0125);
  detail(f, () => {
    f.box(sb, 0, 0.0125, gv1, hw * 2, 0.03, 0.025, PALM_DK, { top: PALM });
  });
  lamp(f, -pw - 0.04, 0.0125, (pz0 + pz1) / 2, m.on, 0.08);
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (11)

const PEACH = rgb('#efcaa8');
const PEACH_LT = rgb('#f7dfc6');
const ROOF_TILE = rgb('#d27a4f');
const BLUSH = rgb('#f0c2a0');
const WIN_SKY = rgb('#5c8fae');

/** Vertical timber slats over a gap (souk canopies, pergolas). Near-only. */
function slatCanopy(f: Frame, u0: number, u1: number, v0: number, v1: number, y: number, n: number, col: RGB): void {
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    f.box(f.b.s, u, y, (v0 + v1) / 2, 0.012, 0.012, v1 - v0, col, { top: shade(col, 1.15) });
  }
}

// Deira 1970s concrete apartment slab (Dubai): stacked cantilever balconies with coloured rails over a shop row.
export function buildGulfDeiraBalcony(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.36;
  const hd = m.d * 0.3;
  const bands = 5;
  const H = 0.46 * k;
  const top = towerBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, H, bands, CONCRETE, WIN_SKY, 81, { top: ROOF_PALE, lit: WARM_LIT, office: false });
  const rows = floors(0.01, H, bands, false);
  const fr: Face = { side: 0, plane: hd, half: hw };
  const rt: Face = { side: 1, plane: hw, half: hd };
  const rails = [TURQ, TERRA, WHITEWASH, TILE_BLUE];
  rows.forEach((row, i) => {
    if (i === 0) return;
    const rc = rails[(i + Math.floor(lot.r(3102) * 4)) % rails.length];
    for (const t of [-hw * 0.62, 0, hw * 0.62]) balcony(f, fr, t, 0.15 * k, row.y, CONCRETE, rc, 0.04);
    for (const t of [-hd * 0.45, hd * 0.45]) balcony(f, rt, t, 0.13 * k, row.y, CONCRETE, rc, 0.04);
  });
  awningStripes(f, fr, -hw * 0.9, hw * 0.9, 0.075, TURQ, WHITEWASH, 6, 0.05, 0.026);
  bladeSign(f, fr, hw * 0.82, 0.18, 0.09, TERRA, m.on, 0.04, 1.3);
  roofParapet(f, -hw, -hd, hw, hd, top, 0.028, WHITEWASH);
  roofKit(f, -hw * 0.5, 0, top, 2);
  mashrabiyaCanopy(f, 0, hd * 0.38, hw * 0.48, hd * 0.32, top + 0.002, 0.065 * k, TEAK);
  detail(f, () => {
    f.rbox(sb, hw - 0.17, -hd + 0.04, hw - 0.05, -hd + 0.14, top, 0.07, CONCRETE, { top: STEEL });
  });
  palmCorners(f, lot.hu, lot.hv, 0.16, 1);
  palm(f, -hw - 0.04, hd + 0.05, 0.13 * k, 1);
  lamp(f, hw + 0.04, 0.01, hd + 0.03, m.on, 0.1);
}

// Jumeirah arch apartments (Dubai, Madinat-style): pointed-arch arcade, arched window heads, turrets and a central dome.
export function buildGulfJumeirahArches(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.38;
  const hd = m.d * 0.26;
  const bands = 4;
  const H = 0.42 * k;
  const top = masonryBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, H, bands, PEACH, WIN_TEAL, ROOF_PALE, 91);
  const rows = floors(0.01, H, bands, true);
  const fr: Face = { side: 0, plane: hd, half: hw };
  const rt: Face = { side: 1, plane: hw, half: hd };
  rows.forEach((row, i) => {
    if (i === 0) return;
    arches(f, fr, row, PEACH_LT, 0.03);
    arches(f, rt, row, PEACH_LT, 0.03);
  });
  detail(f, () => {
    const nA = Math.max(3, Math.round((hw * 2) / 0.17));
    for (let i = 0; i < nA; i++) pointedArch(f, fr, -hw + ((i + 0.5) * hw * 2) / nA, 0.01, 0.075, 0.065, SLOT, SAND_LT);
  });
  f.rbox(sb, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, 0.01 + rows[1].y - 0.01 - 0.026, 0.014, SAND_LT);
  roofParapet(f, -hw, -hd, hw, hd, top, 0.026, SAND_LT);
  // central stair tower with a turquoise dome
  const cw = Math.min(0.11, hw * 0.3);
  const ct = masonryBody(f, m, () => rectRing(-cw, -hd * 0.6, cw, hd * 0.6), top, 0.13 * k, 2, PEACH, WIN_TEAL, ROOF_PALE, 92);
  domeAt(f, 0, 0, ct, Math.min(0.09, cw * 0.9), SAND_LT, TURQ, 0.04);
  // corner turrets
  const tr = 0.075;
  for (const s of [-1, 1]) {
    const tu = s * (hw - 0.02);
    const tv = hd - 0.02;
    const tt = masonryBody(f, m, () => regularRing(8, tr, tr, Math.PI / 8, tu, tv), 0.01, (H + 0.07) * 1, 5, PEACH_LT, WIN_TEAL, SAND_LT, 93 + s);
    domeAt(f, tu, tv, tt, tr * 0.9, SAND_LT, TURQ_DK, 0.025);
  }
  windTower(f, -hw * 0.45, -hd * 0.3, 0.09, top, 0.1 * k, PEACH, SAND_LT);
  palmCorners(f, lot.hu, lot.hv, 0.16, 3);
  palm(f, 0, hd + 0.07, 0.12 * k, 3);
  lamp(f, hw * 0.5, 0.01, hd + 0.04, m.on, 0.09);
}

// Doha screen block (Qatar contemporary "mashrabiya" skin): glass block veiled by vertical fins and a lattice shell.
export function buildGulfDohaScreenBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.34;
  const hd = m.d * 0.3;
  const bands = 6;
  const H = 0.52 * k;
  const top = towerBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.11 * k, H - 0.11 * k, bands - 1, STEEL, GLASS_TEAL, 101, { top: STEEL_DK, lit: COOL_LIT, office: false });
  // glazed podium with a canopy
  const pt = towerBody(f, m, () => rectRing(-hw - 0.05, -hd - 0.05, hw + 0.05, hd + 0.07), 0.01, 0.1 * k - 0.012, 2, SAND_LT, GLASS_BLUE, 102, { top: SAND_LT, lit: WARM_LIT, office: false });
  void pt;
  // screen skin: slim fins standing 0.04 proud of the front and right walls, tied by a header and a sill slab
  const sy0 = 0.11 * k + 0.02;
  const sy1 = top - 0.02;
  const so = 0.04;
  const nF = Math.max(6, Math.round((hw * 2) / 0.05));
  for (let i = 0; i <= nF; i++) {
    const u = -hw + (hw * 2 * i) / nF;
    f.box(sb, u, sy0, hd + so, 0.012, sy1 - sy0, 0.014, TURQ_DK, { top: TURQ });
  }
  const nR = Math.max(4, Math.round((hd * 2) / 0.05));
  for (let i = 0; i <= nR; i++) {
    const v = -hd + (hd * 2 * i) / nR;
    f.box(sb, hw + so, sy0, v, 0.014, sy1 - sy0, 0.012, TURQ_DK, { top: TURQ });
  }
  f.rbox(sb, -hw - 0.01, hd + so - 0.012, hw + so + 0.017, hd + so + 0.012, sy1, 0.022, WHITEWASH, { top: SAND_LT });
  f.rbox(sb, hw + so - 0.012, -hd - 0.01, hw + so + 0.012, hd + so - 0.012, sy1, 0.022, WHITEWASH, { top: SAND_LT });
  f.rbox(sb, -hw - 0.01, hd + so - 0.012, hw + so + 0.017, hd + so + 0.012, sy0 - 0.022, 0.022, WHITEWASH, { top: SAND_LT });
  detail(f, () => {
    // diagonal lattice across the front screen
    const bandsN = 5;
    const dy = (sy1 - sy0) / bandsN;
    const du = Math.min(0.14, (hw * 2) / 5);
    for (let b = 0; b < bandsN; b++) {
      for (let u = -hw; u < hw - 0.01; u += du) {
        emitStrut(f, f.b.s, [u, sy0 + b * dy, hd + so + 0.012], [Math.min(u + du, hw), sy0 + (b + 1) * dy, hd + so + 0.012], 0.0035, GOLD_DK);
      }
    }
  });
  // roof terrace with pergola
  roofParapet(f, -hw, -hd, hw, hd, top, 0.026, WHITEWASH);
  detail(f, () => {
    for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(sb, pu * hw * 0.6, top, pv * hd * 0.55, 0.012, 0.08, 0.012, TURQ_DK);
    f.rbox(sb, -hw * 0.66, -hd * 0.6, hw * 0.66, hd * 0.6, top + 0.08, 0.01, TURQ);
  });
  palmCorners(f, lot.hu, lot.hv, 0.15, 5);
  lamp(f, -hw, 0.01, hd + 0.11, m.on, 0.1);
}

// Muscat terraced apartments: whitewashed stepped terraces with arched loggias and a blue-tiled dome.
export function buildGulfMuscatTerraces(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const hw = m.w * 0.4;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const vBack = m.v0 + 0.05;
  const vFront = m.v1 - 0.06;
  const tiers = 4;
  let y = 0.01;
  const depth = vFront - vBack;
  for (let i = 0; i < tiers; i++) {
    const vF = vFront - (depth * 0.17 * i);
    const uW = hw - i * 0.025;
    const h = 0.1 * k;
    const wall = i % 2 === 0 ? WHITEWASH : PEACH_LT;
    const ty = masonryBody(f, m, () => rectRing(-uW, vBack, uW, vF), y, h, 2, wall, WIN_TEAL, ROOF_PALE, 111 + i);
    roofParapet(f, -uW, vBack, uW, vF, ty, 0.02, SAND_LT);
    const fr: Face = { side: 0, plane: vF, half: uW };
    detail(f, () => {
      const nA = Math.max(2, Math.round((uW * 2) / 0.17));
      for (let a = 0; a < nA; a++) pointedArch(f, fr, -uW + ((a + 0.5) * uW * 2) / nA, y + 0.012, 0.06, 0.05 * k, WIN_TEAL, TURQ, OFF * 2.2);
    });
    // terrace planters on the exposed front strip
    if (i < tiers - 1) {
      detail(f, () => {
        for (let p = 0; p < 3; p++) f.box(f.b.s, -uW + 0.1 + p * (uW * 2 - 0.2) * 0.5, ty, vF - 0.035 - 0.0, 0.07, 0.025, 0.035, TERRA, { top: PALM });
      });
    }
    y = ty + 0.02;
  }
  const topCy = (vBack + vFront - depth * 0.17 * (tiers - 1)) / 2;
  domeAt(f, 0, topCy - 0.04, y + 0.02, 0.1 * k, WHITEWASH, TILE_BLUE, 0.05);
  f.rbox(f.b.s, -0.12, topCy - 0.17, 0.12, topCy + 0.09, y, 0.02, SAND_LT, { top: SAND });
  palmCorners(f, lot.hu, lot.hv, 0.15, 7);
  lamp(f, hw - 0.02, 0.01, m.v1 - 0.03, m.on, 0.09);
}

// Jumeirah townhouse row (Dubai): three pastel units with crest parapets, a tiled hip roof and a roof wind tower.
export function buildGulfJumeirahRow(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.42;
  const vA = m.v0 + 0.05;
  const vB = vA + m.d * 0.5;
  const unitW = (hw * 2) / 3 - 0.012;
  const walls = [PEACH, SAND_LT, BLUSH];
  const heights = [0.34, 0.43, 0.38];
  for (let i = 0; i < 3; i++) {
    const cu = -hw + unitW / 2 + i * (unitW + 0.018);
    const u0 = cu - unitW / 2;
    const u1 = cu + unitW / 2;
    const h = heights[i] * k;
    const ty = masonryBody(f, m, () => rectRing(u0, vA, u1, vB), 0.01, h, i === 1 ? 3 : 2, walls[i], WIN_TEAL, ROOF_PALE, 121 + i);
    const fr: Face = { side: 0, plane: vB, half: hw };
    door(f, fr, cu, 0.01, 0.05, 0.075, i === 1 ? TURQ_DK : TEAK_DK, SAND_LT, true);
    f.rbox(sb, u0 - 0.006, vA - 0.006, u1 + 0.006, vB + 0.006, 0.01 + h * 0.5 - 0.01, 0.014, SAND_LT);
    if (i === 1) {
      f.hip(sb, cu, ty, (vA + vB) / 2, unitW + 0.02, vB - vA + 0.02, 0.1 * k, ROOF_TILE);
    } else if (i === 0) {
      roofParapet(f, u0, vA, u1, vB, ty, 0.03, SAND_LT);
      detail(f, () => gableTri(f, fr, u0 + 0.02, u1 - 0.02, ty + 0.03, 0.05, SAND_LT, OFF * 1.5));
    } else {
      roofParapet(f, u0, vA, u1, vB, ty, 0.026, SAND_LT);
      windTower(f, cu + unitW * 0.12, vA + 0.12, 0.08, ty, 0.1 * k, BLUSH, SAND_LT);
    }
    balcony(f, fr, cu, unitW * 0.5, 0.01 + h * 0.5 + 0.012, SAND_LT, TURQ_DK, 0.036);
    // front garden hedge and a palm
    detail(f, () => {
      f.box(sb, cu, 0.01, vB + 0.07, unitW * 0.8, 0.028, 0.03, PALM_DK, { top: PALM });
    });
  }
  palm(f, -hw + 0.03, vB + 0.12, 0.15 * k, 12);
  palm(f, hw - 0.03, vB + 0.12, 0.13 * k, 13);
  lamp(f, 0, 0.01, vB + 0.12, m.on, 0.09);
}

// Arabic villa compound (Abu Dhabi): gated wall with gold-capped piers, pedimented villa and a domed majlis pavilion.
export function buildGulfArabicCompound(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, SAND_DK);
  const hw = m.w * 0.42;
  const vA = m.v0 + 0.06;
  const vB = vA + m.d * 0.34;
  const cw = hw * 0.5;
  const top = masonryBody(f, m, () => rectRing(-cw, vA, cw, vB), 0.01, 0.3 * k, 3, SAND_LT, WIN_TEAL, ROOF_PALE, 131);
  f.rbox(sb, -cw - 0.01, vA - 0.01, cw + 0.01, vB + 0.01, top - 0.05, 0.02, WHITEWASH);
  roofParapet(f, -cw, vA, cw, vB, top, 0.034, WHITEWASH);
  // pedimented portico on four columns
  const pc = Math.min(cw * 0.7, 0.2);
  for (const c of [-pc, -pc / 3, pc / 3, pc]) f.cyl(sb, c, 0.01, vB + 0.07, 0.014, 0.21 * k, WHITEWASH, 8, 0.014, SAND_LT);
  f.rbox(sb, -pc - 0.04, vB + 0.02, pc + 0.04, vB + 0.1, 0.01 + 0.21 * k, 0.02, SAND_LT);
  f.prismU(sb, -pc - 0.05, pc + 0.05, vB + 0.02, vB + 0.11, 0.01 + 0.23 * k + 0.004, 0.07, WHITEWASH, SAND);
  door(f, { side: 0, plane: vB, half: cw }, 0, 0.01, 0.07, 0.12, TEAK_DK, GOLD_DK, true);
  // domed majlis pavilion on the left
  const pu0 = -hw;
  const pu1 = -cw - 0.05;
  const pt = masonryBody(f, m, () => rectRing(pu0, vA + 0.05, pu1, vB - 0.02), 0.01, 0.17 * k, 2, SAND, WIN_TEAL, ROOF_PALE, 132);
  domeAt(f, (pu0 + pu1) / 2, (vA + vB) / 2 + 0.015, pt, Math.min(0.08, (pu1 - pu0) * 0.36), SAND_LT, TURQ_DK, 0.035);
  // garage wing on the right
  const gt = masonryBody(f, m, () => rectRing(cw + 0.05, vA + 0.05, hw, vB - 0.02), 0.01, 0.15 * k, 2, SAND, WIN_TEAL, ROOF_PALE, 133);
  roofParapet(f, cw + 0.05, vA + 0.05, hw, vB - 0.02, gt, 0.022, SAND_LT);
  // compound wall, gate piers and drive
  const vF = m.v1 - 0.045;
  const gap = 0.09;
  f.rbox(sb, -hw, vF - 0.03, -gap, vF, 0.01, 0.1, SAND, { top: SAND_LT });
  f.rbox(sb, gap, vF - 0.03, hw, vF, 0.01, 0.1, SAND, { top: SAND_LT });
  for (const s of [-1, 1]) {
    f.rbox(sb, s * (gap + 0.02) - 0.022, vF - 0.036, s * (gap + 0.02) + 0.022, vF + 0.008, 0.01, 0.15, SAND_LT, { top: WHITEWASH });
    f.dome(f.b.m, s * (gap + 0.02), 0.16, vF - 0.014, 0.022, GOLD, 6, 2, 1.1);
  }
  f.flat(sb, -gap + 0.012, vB + 0.1, gap - 0.012, vF - 0.03, 0.0125, PAVER);
  // fountain circle
  const fc = (vB + 0.1 + vF - 0.03) / 2;
  f.cyl(sb, 0, 0.0125, fc, 0.05, 0.025, STEEL, 12, 0.05, STEEL);
  if (m.on) f.cyl(f.b.e, 0, 0.0375, fc, 0.042, 0.003, POOL_GLOW, 12, 0.042, POOL_GLOW, 2.5);
  else f.cyl(sb, 0, 0.0375, fc, 0.042, 0.003, WATER, 12, 0.042, WATER);
  detail(f, () => {
    f.cyl(sb, 0, 0.0405, fc, 0.014, 0.024, SAND_LT, 8, 0.01, WHITEWASH);
    f.dome(f.b.m, 0, 0.0645, fc, 0.012, GOLD, 6, 2, 1);
  });
  palm(f, -hw + 0.06, vF - 0.1, 0.16 * k, 14, 0.01);
  palm(f, hw - 0.06, vF - 0.1, 0.14 * k, 15, 0.01);
  lamp(f, -gap - 0.08, 0.01, vF - 0.05, m.on, 0.1);
}

// Souq Waqif (Doha): two rendered shop blocks with exposed beams, a lantern-hung timber-slat alley and a minaret.
export function buildGulfSouqWaqif(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER_DK);
  const hw = m.w * 0.42;
  const g = Math.max(0.07, hw * 0.2);
  const vA = m.v0 + 0.05;
  const vF = m.v1 - 0.05;
  const topL = masonryBody(f, m, () => rectRing(-hw, vA, -g, vF), 0.01, 0.38 * k, 3, SAND, WIN_TEAL, ROOF_PALE, 141);
  const topR = masonryBody(f, m, () => rectRing(g, vA, hw, vF), 0.01, 0.28 * k, 2, MUD_LT, WIN_TEAL, ROOF_PALE, 142);
  const topB = masonryBody(f, m, () => rectRing(-g, vA, g, vA + m.d * 0.3), 0.01, 0.32 * k, 3, SAND_LT, WIN_TEAL, ROOF_PALE, 143);
  roofParapet(f, -hw, vA, -g, vF, topL, 0.022, SAND_LT);
  roofParapet(f, g, vA, hw, vF, topR, 0.022, SAND_LT);
  roofParapet(f, -g, vA, g, vA + m.d * 0.3, topB, 0.022, SAND_LT);
  // exposed timber beam ends and shop doors along the alley faces
  detail(f, () => {
    const nB = 5;
    for (let i = 0; i < nB; i++) {
      const v = vA + 0.04 + ((vF - vA - 0.08) * i) / (nB - 1);
      f.box(sb, -g + 0.007, 0.01 + 0.2 * k, v, 0.01, 0.014, 0.014, TRUNK);
      f.box(sb, g - 0.007, 0.01 + 0.15 * k, v, 0.01, 0.014, 0.014, TRUNK);
    }
  });
  // alley canopy: cross beams and slats, lanterns, lit shopfront strips
  const cy = 0.01 + 0.24 * k;
  f.rbox(sb, -g, vA + m.d * 0.3, g, vF - 0.025, cy, 0.012, TEAK, { top: TEAK });
  detail(f, () => slatCanopy(f, -g + 0.01, g - 0.01, vA + m.d * 0.3, vF - 0.025, cy + 0.012, 5, TEAK_DK));
  for (let i = 0; i < 3; i++) {
    const v = vA + m.d * 0.3 + 0.07 + i * ((vF - vA - m.d * 0.3 - 0.14) / 2);
    lantern(f, m, 0, v, cy - 0.05, 0.03, i % 2 === 0 ? LED_GOLD : TURQ);
  }
  // minaret of the neighbouring mosque
  const mu = -hw + 0.07;
  const mv = vA + 0.08;
  const mh = 0.62 * k;
  f.cyl(sb, mu, topL - 0.002, mv, 0.048, mh - topL, SAND_LT, 10, 0.036, SAND_LT);
  f.cyl(sb, mu, mh - 0.07, mv, 0.062, 0.016, TURQ_DK, 10, 0.062, TURQ);
  f.cyl(sb, mu, mh - 0.054, mv, 0.036, 0.05, SAND_LT, 10, 0.03, SAND);
  f.dome(sb, mu, mh - 0.004, mv, 0.032, TURQ_DK, 10, 3, 1.3);
  f.cyl(f.b.m, mu, mh + 0.036, mv, 0.004, 0.06, GOLD, 5, 0.002);
  lantern(f, m, mu, mv + 0.07, mh - 0.054, 0.0 + 0.012, LED_GOLD);
  palm(f, hw - 0.03, vF + 0.0, 0.14 * k, 16);
  lamp(f, 0, 0.0125, vF - 0.03, m.on, 0.08);
}

/** Wooden dhow hull between stem and stern: flared lofted ring, gunwale stripe and raised stem. */
function dhow(f: Frame, cu: number, cv: number, L: number, W: number, y: number, h: number, hull: RGB, stripe: RGB): void {
  const ring = (s: number): Pt2[] => [
    [cu + (L / 2) * s, cv],
    [cu + L * 0.25 * s, cv - (W / 2) * s],
    [cu - (L / 2) * s, cv - W * 0.4 * s],
    [cu - (L / 2) * s, cv + W * 0.4 * s],
    [cu + L * 0.25 * s, cv + (W / 2) * s],
  ];
  emitLoft(f, f.b.s, ring(0.55), ring(1), y, y + h, hull, shade(hull, 1.18), 0, true);
  emitLoft(f, f.b.s, ring(1.0), ring(1.03), y + h, y + h + 0.014, stripe, shade(stripe, 1.1), 0, false);
  emitStrut(f, f.b.s, [cu + (L / 2) * 1.03, y + h, cv], [cu + (L / 2) * 1.12, y + h + 0.1, cv], 0.011, TEAK_DK);
  emitStrut(f, f.b.s, [cu - (L / 2) * 1.0, y + h, cv], [cu - (L / 2) * 1.0, y + h + 0.045, cv], 0.016, TEAK_DK);
}

function sailTri(f: Frame, a: V3, b: V3, c: V3, col: RGB): void {
  f.tri(f.b.s, a, b, c, col);
  f.tri(f.b.s, [a[0], a[1], a[2] - 0.004], [c[0], c[1], c[2] - 0.004], [b[0], b[1], b[2] - 0.004], shade(col, 0.84));
}

// Waterside dhow cafe (Dubai Creek, Bur Dubai side): moored wooden dhow with a lateen sail beside a pergola cafe and pier.
export function buildGulfDhowCafe(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER_DK);
  const hw = m.w * 0.42;
  // quay water strip at the back with the dhow moored on it
  const wv0 = m.v0 + 0.05;
  const wv1 = wv0 + m.d * 0.34;
  f.flat(sb, -hw, wv0, hw, wv1, 0.0125, WATER);
  f.rbox(sb, -hw, wv1, hw, wv1 + 0.02, 0.01, 0.035, TEAK, { top: shade(TEAK, 1.2) });
  const L = hw * 1.5;
  const W = (wv1 - wv0) * 0.6;
  const hc = (wv0 + wv1) / 2;
  const hy = 0.0125;
  dhow(f, -0.02, hc, L, W, hy, 0.07 * k, TEAK, TURQ);
  const mu = -0.02 - L * 0.08;
  const deck = hy + 0.07 * k;
  emitStrut(f, f.b.m, [mu, deck, hc], [mu - L * 0.02, deck + 0.52 * k, hc], 0.007, STEEL_DK);
  emitStrut(f, f.b.s, [mu + L * 0.36, deck + 0.04, hc], [mu - L * 0.2, deck + 0.5 * k, hc], 0.005, TEAK_DK);
  sailTri(f, [mu + L * 0.36, deck + 0.04, hc], [mu - L * 0.2, deck + 0.5 * k, hc], [mu - L * 0.38, deck + 0.05, hc], SAIL_WHITE);
  lantern(f, m, mu + L * 0.3, hc, deck, 0.05, LED_GOLD);
  // cafe pavilion: sand block with a timber pergola terrace
  const cv0 = wv1 + 0.1;
  const cv1 = cv0 + m.d * 0.3;
  const top = masonryBody(f, m, () => rectRing(-hw, cv0, hw * 0.1, cv1), 0.01, 0.2 * k, 2, SAND, WIN_TEAL, ROOF_PALE, 151);
  f.rbox(sb, -hw - 0.006, cv0 - 0.006, hw * 0.1 + 0.006, cv1 + 0.006, top - 0.042, 0.016, TURQ);
  roofParapet(f, -hw, cv0, hw * 0.1, cv1, top, 0.024, SAND_LT);
  const px0 = hw * 0.1 + 0.02;
  const py = 0.01 + 0.15 * k;
  f.rbox(sb, px0, cv0, hw, cv1 + 0.06, py, 0.012, TEAK, { top: shade(TEAK, 1.3) });
  detail(f, () => {
    for (const [pu, pv] of [[px0 + 0.012, cv0 + 0.012], [hw - 0.012, cv0 + 0.012], [px0 + 0.012, cv1 + 0.048], [hw - 0.012, cv1 + 0.048]]) {
      f.box(sb, pu, 0.01, pv, 0.012, py - 0.01, 0.012, TEAK_DK);
    }
    for (let i = 0; i < 3; i++) {
      const u = px0 + 0.06 + i * ((hw - px0 - 0.12) / 2);
      f.box(sb, u, 0.01, (cv0 + cv1) / 2 + 0.03, 0.05, 0.03, 0.05, TERRA, { top: SAND_LT });
      f.box(sb, u, 0.04, (cv0 + cv1) / 2 + 0.03, 0.008, 0.05, 0.008, STEEL_DK);
    }
  });
  bulbRow(f, m, px0 + 0.03, hw - 0.03, (cv0 + cv1) / 2 + 0.03, py - 0.012, 4);
  palm(f, -hw + 0.03, m.v1 - 0.06, 0.14 * k, 17);
  lamp(f, hw - 0.04, 0.01, m.v1 - 0.06, m.on, 0.09);
}

// Gold Souk arcade (Deira, Dubai): lattice-canopied pointed-arch arcade, glowing gold shop strip and a crested gateway.
export function buildGulfGoldSouq(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.42;
  const hd = m.d * 0.28;
  const bands = 3;
  const H = 0.34 * k;
  const top = masonryBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, H, bands, SAND, WIN_TEAL, ROOF_PALE, 161, AMBER_LIT);
  roofParapet(f, -hw, -hd, hw, hd, top, 0.026, SAND_LT);
  const fr: Face = { side: 0, plane: hd, half: hw };
  const rows = floors(0.01, H, bands, true);
  arches(f, fr, rows[1], GOLD, 0.026);
  arches(f, fr, rows[2], GOLD, 0.026);
  // gold arcade: columns, arches and a glowing shop strip
  const av1 = hd + 0.12;
  f.rbox(sb, -hw, hd, hw, av1, 0.01 + 0.13 * k, 0.016, SAND_LT, { top: SAND_DK });
  const nC = Math.max(4, Math.round((hw * 2) / 0.16));
  for (let i = 0; i <= nC; i++) {
    const u = -hw + 0.02 + ((hw * 2 - 0.04) * i) / nC;
    f.cyl(sb, u, 0.01, av1 - 0.018, 0.011, 0.13 * k, GOLD, 7, 0.011, GOLD_DK);
  }
  const strip = (e: number): void => {
    if (m.on) f.box(f.b.e, 0, 0.01 + 0.13 * k + 0.016, av1 - 0.008, hw * 2 - 0.04, 0.026, 0.012, LED_GOLD, { e });
    else f.box(sb, 0, 0.01 + 0.13 * k + 0.016, av1 - 0.008, hw * 2 - 0.04, 0.026, 0.012, GOLD_DK);
  };
  strip(2.72);
  detail(f, () => {
    for (let i = 0; i < nC; i++) {
      const u = -hw + 0.02 + ((hw * 2 - 0.04) * (i + 0.5)) / nC;
      pointedArch(f, fr, u, 0.01, 0.06, 0.07 * k, m.on ? SLOT : SLOT, GOLD_DK);
    }
  });
  // crested gateway tower at the centre
  const gw = Math.min(0.17, hw * 0.28);
  const gt = masonryBody(f, m, () => rectRing(-gw, -hd * 0.8, gw, hd * 0.8), top, 0.15 * k, 2, SAND_LT, WIN_TEAL, SAND, 162, AMBER_LIT);
  domeAt(f, 0, 0, gt, gw * 0.62, SAND_LT, GOLD, 0.03);
  for (const s of [-1, 1]) detail(f, () => f.hip(sb, s * (hw - 0.05), top, 0, 0.07, 0.07, 0.06, GOLD));
  palm(f, -hw - 0.0, av1 + 0.04, 0.14 * k, 18);
  palm(f, hw - 0.0, av1 + 0.04, 0.14 * k, 19);
  lamp(f, 0, 0.01, m.v1 - 0.03, m.on, 0.09);
}

// Madinat-style wind-tower mall (Dubai): sand mall block, glass barrel atrium and a ring of barjeel towers.
export function buildGulfWindTowerMall(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.42;
  const hd = m.d * 0.34;
  const bands = 3;
  const H = 0.36 * k;
  const top = masonryBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, H, bands, SAND, WIN_TEAL, ROOF_PALE, 171);
  roofParapet(f, -hw, -hd, hw, hd, top, 0.026, SAND_LT);
  f.rbox(sb, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, 0.01 + H / 3 - 0.016, 0.016, TURQ_DK);
  // glass barrel-vault atrium along the ridge
  f.rbox(sb, -hw * 0.5, -hd * 0.3, hw * 0.5, hd * 0.3, top, 0.012, STEEL);
  f.barrelU(f.b.g, -hw * 0.48, hw * 0.48, -hd * 0.28, hd * 0.28, top + 0.012, 0.06 * k, shade(GLASS_SKY, 1.05), 8, 0);
  // wind towers, tallest at the corners
  const hts = [0.2, 0.15, 0.17, 0.13];
  const pos: Array<[number, number]> = [[-hw + 0.1, hd - 0.1], [hw - 0.1, hd - 0.1], [-hw + 0.1, -hd + 0.1], [hw - 0.1, -hd + 0.1]];
  pos.forEach(([u, v], i) => windTower(f, u, v, 0.1, top, hts[i] * k, i % 2 === 0 ? SAND_LT : SAND, TURQ_DK));
  // portico entrance with a tiled canopy
  const fr: Face = { side: 0, plane: hd, half: hw };
  door(f, fr, 0, 0.01, 0.14, 0.1, TEAK, TURQ, true);
  f.rbox(sb, -0.15, hd, 0.15, hd + 0.07, 0.01 + 0.13, 0.014, TURQ, { top: TURQ_DK });
  detail(f, () => {
    f.box(sb, -0.14, 0.01, hd + 0.06, 0.012, 0.12, 0.012, SAND_LT);
    f.box(sb, 0.14, 0.01, hd + 0.06, 0.012, 0.12, 0.012, SAND_LT);
  });
  // glowing arcade sign strip (steady architectural glow)
  if (m.on) f.box(f.b.e, 0, 0.01 + H / 3 + 0.03, hd + 0.006, hw * 1.2, 0.03, 0.006, LED_CYAN, { e: 2.75 });
  else f.box(sb, 0, 0.01 + H / 3 + 0.03, hd + 0.006, hw * 1.2, 0.03, 0.006, TURQ_DK);
  mashrabiyaCanopy(f, 0, hd * 0.62, hw * 0.42, hd * 0.22, top + 0.002, 0.06 * k, TEAK);
  palmCorners(f, lot.hu, lot.hv, 0.16, 21);
  if (lot.hu > 0.9) palm(f, 0, hd + 0.18, 0.12 * k, 21);
  lamp(f, hw * 0.6, 0.01, hd + 0.1, m.on, 0.09);
}

// Domed heritage bank (Abu Dhabi): central drum and turquoise dome, four corner domelets, columned portal and merlons.
export function buildGulfDomedBank(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = sizeK(lot);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  const hw = m.w * 0.4;
  const hd = m.d * 0.34;
  const bands = 3;
  const H = 0.3 * k;
  const top = masonryBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, H, bands, SAND_LT, WIN_TEAL, ROOF_PALE, 181);
  f.rbox(sb, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, 0.01 + H / 3 - 0.016, 0.018, GOLD_DK);
  roofParapet(f, -hw, -hd, hw, hd, top, 0.026, WHITEWASH);
  merlons(f, -hw, -hd, hw, hd, top + 0.026, WHITEWASH, 0.09, 0.03, 0.026);
  // central banking hall: raised drum with windows and a large dome
  const cr = Math.min(hd * 0.7, hw * 0.36);
  const hallTop = masonryBody(f, m, () => regularRing(12, cr, cr, 0, 0, 0), top, 0.11 * k, 2, SAND_LT, WIN_TEAL, SAND, 182, WARM_LIT);
  domeAt(f, 0, 0, hallTop, cr * 0.98, WHITEWASH, TURQ_DK, 0.02);
  for (const [cu, cv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    domeAt(f, cu * (hw - 0.07), cv * (hd - 0.07), top + 0.026, 0.055, SAND_LT, GOLD_DK, 0.03);
  }
  // columned portal with a gold nameplate
  const fr: Face = { side: 0, plane: hd, half: hw };
  const pv1 = hd + 0.11;
  f.rbox(sb, -0.19, hd, 0.19, pv1, 0.01 + 0.17 * k, 0.02, SAND_LT, { top: SAND_DK });
  for (const c of [-0.17, -0.057, 0.057, 0.17]) f.cyl(sb, c, 0.01, pv1 - 0.02, 0.014, 0.17 * k, WHITEWASH, 8, 0.014, SAND_LT);
  f.prismU(sb, -0.2, 0.2, hd, pv1 + 0.01, 0.01 + 0.19 * k + 0.004, 0.06, SAND_LT, SAND);
  door(f, fr, 0, 0.01, 0.1, 0.12, TEAK_DK, GOLD_DK, true);
  if (m.on) f.box(f.b.e, 0, 0.01 + 0.215 * k, pv1 + 0.004, 0.16, 0.024, 0.006, LED_GOLD, { e: 2.75 });
  else f.box(sb, 0, 0.01 + 0.215 * k, pv1 + 0.004, 0.16, 0.024, 0.006, GOLD_DK);
  // steps
  f.rbox(sb, -0.22, pv1, 0.22, pv1 + 0.05, 0.01, 0.014, SAND_DK, { top: SAND });
  palm(f, -hw + 0.02, hd + 0.04, 0.14 * k, 22);
  palm(f, hw - 0.02, hd + 0.04, 0.14 * k, 23);
  lamp(f, -0.28, 0.01, pv1 + 0.02, m.on, 0.1);
  lamp(f, 0.28, 0.01, pv1 + 0.02, m.on, 0.1);
}

// ------------------------------------------------------------------ D3: HIGH DENSITY SKYLINE (16)

/** Paved tower plaza with palms and lamps. */
function plaza(f: Frame, lot: Lot, m: LotMetrics, seed: number): void {
  groundPad(f, lot.hu, lot.hv, PAVER);
  palmCorners(f, lot.hu, lot.hv, 0.15, seed);
  if (lot.hu >= 0.9) {
    lamp(f, -lot.hu + 0.2, 0.01, lot.hv - 0.06, m.on, 0.1);
    lamp(f, lot.hu - 0.2, 0.01, lot.hv - 0.06, m.on, 0.1);
  }
}

/** Tapering steel mast with a beacon (kept out of detail so the far LOD keeps the tip). */
function mast(f: Frame, m: LotMetrics, u: number, v: number, y: number, r: number, h: number): void {
  f.cyl(f.b.m, u, y, v, r, h, STEEL_DK, 6, r * 0.2);
  emitSpireBeacon(f, u, v, y + h, 0.011, 0.05, m.on, RED_BEACON);
}

function chamfered(hw: number, hd: number, c: number, cu = 0, cv = 0): Pt2[] {
  const p: Pt2[] = [
    [hw, hd - c],
    [hw, -hd + c],
    [hw - c, -hd],
    [-hw + c, -hd],
    [-hw, -hd + c],
    [-hw, hd - c],
    [-hw + c, hd],
    [hw - c, hd],
  ];
  return p.map(([x, z]): Pt2 => [x + cu, z + cv]);
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// Burj Khalifa (Dubai): Y-plan tower whose three wings peel away in a spiral of setbacks around a central core and needle.
export function buildGulfBurjSpire(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 1);
  const R = hu * 0.64;
  const ww = R * 0.2;
  const Hb = 1.58 * tk;
  const cuts = [0, 0.24, 0.46, 0.66, 0.84, 1];
  const coreR = R * 0.3;
  const coreH = Hb * 0.8;
  towerBody(f, m, () => regularRing(6, coreR, coreR, Math.PI / 6), 0.01, coreH, 10, STEEL, GLASS_SILVER, 201);
  const tops = [0.01, 0.01, 0.01];
  for (let j = 0; j < 5; j++) {
    const h = Hb * (cuts[j + 1] - cuts[j]);
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      const L = R * (1 - 0.15 * j - 0.04 * i);
      const ring = rotRect((Math.cos(a) * L) / 2, (Math.sin(a) * L) / 2, L / 2, ww, a);
      tops[i] = towerBody(f, m, () => ring, tops[i], h, Math.max(2, Math.round(h / 0.19)), STEEL, i === 1 ? GLASS_BLUE : GLASS_SILVER, 210 + j * 3 + i);
    }
  }
  const cr = coreR * 0.62;
  const coreTop = towerBody(f, m, () => regularRing(8, cr, cr, 0), 0.01 + coreH + 0.04, Hb - coreH - 0.04, 4, STEEL, GLASS_SILVER, 230);
  f.cyl(f.b.m, 0, coreTop, 0, cr * 0.7, 0.14 * tk, STEEL, 8, cr * 0.25);
  mast(f, m, 0, 0, coreTop + 0.14 * tk, cr * 0.22, 0.4 * tk);
  spireCrownDetail(f, 0, 0, coreTop + 0.14 * tk, cr * 0.26, 0.32 * tk, GOLD);
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
      f.cyl(f.b.s, Math.cos(a) * R * 0.9, 0.01, Math.sin(a) * R * 0.9, 0.05, 0.02, WATER, 10, 0.05);
    }
  });
}

// Emirates Towers (Dubai, Sheikh Zayed Road): two triangular-plan prisms of different height, pyramid crowns, shared podium.
export function buildGulfEmiratesTowers(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 2);
  const podTop = towerBody(f, m, () => rectRing(-hu * 0.72, -hu * 0.4, hu * 0.72, hu * 0.5), 0.01, 0.2, 2, SAND_LT, GLASS_BLUE, 241, { top: STEEL });
  const specs: Array<[number, number, number, number]> = [
    [-hu * 0.4, -hu * 0.1, 1.7 * tk, 0.26],
    [hu * 0.4, hu * 0.12, 1.35 * tk, 0.22],
  ];
  specs.forEach(([cu, cv, H, rr], idx) => {
    const r = rr * hu;
    const ring = regularRing(3, r, r, Math.PI / 6 + idx * 0.2, cu, cv);
    const top = towerBody(f, m, () => ring, podTop, H - podTop, Math.round((H - podTop) / 0.13), STEEL, idx === 0 ? GLASS_SKY : GLASS_SILVER, 242 + idx);
    const tip = regularRing(3, r * 0.1, r * 0.1, Math.PI / 6 + idx * 0.2, cu, cv);
    emitLoft(f, f.b.s, ring, tip, top, top + 0.17, STEEL_DK, STEEL, 0, true);
    glowLoft(f, m, regularRing(3, r + 0.014, r + 0.014, Math.PI / 6 + idx * 0.2, cu, cv), regularRing(3, r + 0.014, r + 0.014, Math.PI / 6 + idx * 0.2, cu, cv), top - 0.07, top - 0.03, LED_CYAN, 2.75, false);
    mast(f, m, cu, cv, top + 0.17, 0.014, idx === 0 ? 0.28 : 0.18);
    spireCrownDetail(f, cu, cv, top + 0.17, 0.018, idx === 0 ? 0.22 : 0.14, STEEL);
  });
}

// Al Bahar Towers (Abu Dhabi): twin round towers veiled by folding triangular sun-screen panels (a computerised mashrabiya).
export function buildGulfAlBahar(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 3);
  const specs: Array<[number, number, number, number]> = [
    [-hu * 0.3, hu * 0.0, 1.55 * tk, 0.3],
    [hu * 0.34, -hu * 0.1, 1.38 * tk, 0.27],
  ];
  specs.forEach(([cu, cv, H, rr], idx) => {
    const r = rr * hu;
    const body = towerBody(f, m, () => regularRing(12, r, r, 0, cu, cv), 0.01, H, 14, STEEL, GLASS_TEAL, 251 + idx);
    // screen frame rings every fourth floor stand proud of the glass
    for (let b = 0; b < 4; b++) {
      const y = 0.01 + (H * (b + 1)) / 5;
      emitLoft(f, f.b.s, regularRing(12, r + 0.035, r + 0.035, 0, cu, cv), regularRing(12, r + 0.035, r + 0.035, 0, cu, cv), y, y + 0.022, GOLD_DK, GOLD, 0, false);
    }
    detail(f, () => {
      const seg = 12;
      for (let b = 0; b < 5; b++) {
        const y0 = 0.01 + (H * b) / 5 + 0.03;
        const y1 = 0.01 + (H * (b + 1)) / 5 - 0.03;
        for (let i = 0; i < seg; i++) {
          const a0 = -(i / seg) * Math.PI * 2;
          const a1 = -((i + 1) / seg) * Math.PI * 2;
          const am = (a0 + a1) / 2;
          const rr2 = r + 0.034;
          const p0: V3 = [cu + Math.cos(a0) * rr2, y0, cv + Math.sin(a0) * rr2];
          const p1: V3 = [cu + Math.cos(a1) * rr2, y0, cv + Math.sin(a1) * rr2];
          const pt: V3 = [cu + Math.cos(am) * rr2, y1, cv + Math.sin(am) * rr2];
          f.tri(f.b.s, p0, p1, pt, i % 2 === 0 ? TURQ : GOLD);
        }
      }
    });
    mast(f, m, cu, cv, body, 0.015, 0.16);
    spireCrownDetail(f, cu, cv, body, 0.022, 0.12, GOLD);
    glowLoft(f, m, regularRing(12, r * 0.92, r * 0.92, 0, cu, cv), regularRing(12, r * 0.92, r * 0.92, 0, cu, cv), body - 0.001, body + 0.03, LED_GOLD, 2.72, false);
  });
}

// Aldar HQ (Abu Dhabi, "the coin"): a 23-storey glass disc with a stone podium ring and an LED rim.
export function buildGulfAldarDisc(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 4);
  const R = hu * 0.62;
  const podTop = towerBody(f, m, () => regularRing(24, R * 1.04, R * 1.04, 0), 0.01, 0.1, 2, SAND_LT, GLASS_BLUE, 261, { top: STEEL });
  const H = 1.16 * tk;
  const top = towerBody(f, m, () => regularRing(24, R * 0.9, R * 0.9, 0), podTop, H - podTop, 12, STEEL, GLASS_SILVER, 262);
  // chamfered coin edge, LED rim and a helipad disc
  emitLoft(f, f.b.s, regularRing(24, R * 0.9, R * 0.9, 0), regularRing(24, R * 0.8, R * 0.8, 0), top, top + 0.04, STEEL, STEEL, 0, true);
  glowLoft(f, m, regularRing(24, R * 0.905, R * 0.905, 0), regularRing(24, R * 0.905, R * 0.905, 0), top - 0.03, top - 0.003, LED_CYAN, 2.75, false);
  f.cyl(f.b.s, 0, top + 0.04, 0, R * 0.34, 0.012, WHITEWASH, 16, R * 0.34, TURQ);
  mast(f, m, R * 0.5, 0, top + 0.04, 0.012, 0.14);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(f.b.s, Math.cos(a) * R * 0.6, top + 0.04, Math.sin(a) * R * 0.6, 0.05, 0.03, 0.04, STEEL_DK, { top: STEEL });
    }
  });
}

// Etihad Towers (Abu Dhabi): five slender sail-profile towers of falling height on a curved podium.
export function buildGulfEtihadTowers(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 5);
  const hts = [1.95, 1.7, 1.5, 1.32, 1.18];
  const glass = [GLASS_SKY, GLASS_SILVER, GLASS_GOLD, GLASS_SILVER, GLASS_SKY];
  const tw = hu * 0.13;
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const cu = lerp(-hu * 0.62, hu * 0.62, t);
    const cv = -hu * 0.22 + Math.sin(t * Math.PI) * hu * 0.34;
    const H = hts[i] * tk;
    const top = towerBody(f, m, (s) => rotRect(cu, cv, tw * (1 - 0.22 * s), tw * 1.5 * (1 - 0.12 * s), -0.2 + t * 0.4), 0.01, H - 0.01, Math.round(H / 0.12), STEEL, glass[i], 271 + i);
    const bot = rotRect(cu, cv, tw * 0.78, tw * 1.32, -0.2 + t * 0.4);
    const tip = rotRect(cu, cv + tw * 0.9, tw * 0.5, tw * 0.1, -0.2 + t * 0.4);
    emitLoft(f, f.b.s, bot, tip, top, top + 0.14, STEEL_DK, STEEL, 0, true);
    if (i === 0) mast(f, m, cu, cv, top + 0.14, 0.012, 0.16);
  }
  // shared podium and sky bridge
  towerBody(f, m, () => rectRing(-hu * 0.78, -hu * 0.1, hu * 0.78, hu * 0.42), 0.01, 0.16, 2, SAND_LT, GLASS_BLUE, 277, { top: STEEL });
  f.rbox(f.b.s, -hu * 0.4, -hu * 0.05, hu * 0.4, hu * 0.1, 0.01 + 0.78 * tk, 0.05, STEEL, { top: STEEL_DK });
}

// Doha Tower / Burj Doha (Jean Nouvel): fluted cylinder wrapped in a layered diamond mashrabiya lattice with a rounded crown.
export function buildGulfDohaTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 6);
  const r = hu * 0.34;
  const H = 1.62 * tk;
  const n = 16;
  const top = towerBody(f, m, () => regularRing(n, r, r, 0), 0.01, H, 14, SAND_LT, DIAMOND, 281, { lit: COOL_LIT });
  for (let b = 0; b < 6; b++) {
    const y = 0.01 + (H * (b + 1)) / 7;
    emitLoft(f, f.b.s, regularRing(n, r + 0.03, r + 0.03, 0), regularRing(n, r + 0.03, r + 0.03, 0), y, y + 0.024, BRONZE, shade(BRONZE, 1.15), 0, false);
  }
  detail(f, () => {
    const groups = 6;
    for (let g = 0; g < groups; g++) {
      const y0 = 0.01 + (H * g) / groups;
      const y1 = 0.01 + (H * (g + 1)) / groups;
      for (let i = 0; i < n; i++) {
        const a0 = -(i / n) * Math.PI * 2;
        const a1 = -((i + 1) / n) * Math.PI * 2;
        const rr = r + 0.036;
        const A: V3 = [Math.cos(a0) * rr, y0, Math.sin(a0) * rr];
        const B: V3 = [Math.cos(a1) * rr, y1, Math.sin(a1) * rr];
        const C: V3 = [Math.cos(a1) * rr, y0, Math.sin(a1) * rr];
        const D: V3 = [Math.cos(a0) * rr, y1, Math.sin(a0) * rr];
        emitStrut(f, f.b.s, A, B, 0.004, GOLD_DK);
        emitStrut(f, f.b.s, C, D, 0.004, GOLD_DK);
      }
    }
  });
  emitLoft(f, f.b.s, regularRing(n, r, r, 0), regularRing(n, r * 0.84, r * 0.84, 0), top, top + 0.05, SAND_LT, STEEL, 0, true);
  f.dome(f.b.s, 0, top + 0.05, 0, r * 0.84, STEEL, 16, 4, 0.55);
  glowLoft(f, m, regularRing(n, r * 1.01, r * 1.01, 0), regularRing(n, r * 1.01, r * 1.01, 0), top - 0.05, top - 0.02, LED_GOLD, 2.75, false);
  mast(f, m, 0, 0, top + 0.05 + r * 0.46, 0.01, 0.12);
  spireCrownDetail(f, 0, 0, top + 0.05 + r * 0.46, 0.016, 0.1, GOLD);
}

// Kingdom Centre (Riyadh): slab tower crowned by a huge parabolic opening, bridged by a sky deck.
export function buildGulfKingdomCentre(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 7);
  const hw = hu * 0.52;
  const hd = hu * 0.19;
  const lowH = 0.55 * tk;
  let y = towerBody(f, m, () => rectRing(-hw, -hd, hw, hd), 0.01, lowH, 5, STEEL, GLASS_SKY, 291);
  // two legs frame a through-opening that widens toward the top (the parabolic arch)
  const steps = 5;
  const stepH = 0.23 * tk;
  const gaps = [0.36, 0.4, 0.46, 0.55, 0.68];
  let bridgeY = y;
  let topL = y;
  let topR = y;
  for (let s = 0; s < steps; s++) {
    const g = hw * gaps[s];
    topL = towerBody(f, m, () => rectRing(-hw, -hd, -g, hd), y, stepH, 2, STEEL, GLASS_SKY, 292 + s * 2);
    topR = towerBody(f, m, () => rectRing(g, -hd, hw, hd), y, stepH, 2, STEEL, GLASS_SKY, 293 + s * 2);
    y = topL;
    if (s === 3) bridgeY = y;
  }
  // sky-bridge bar spanning the opening between the legs, with a lit underside strip
  const g3 = hw * gaps[3];
  f.rbox(f.b.s, -g3 - 0.012, -hd * 0.85, g3 + 0.012, hd * 0.85, bridgeY - 0.05, 0.09, STEEL_DK, { top: STEEL });
  f.rbox(f.b.g, -g3 + 0.0, -hd * 0.85 - 0.006, g3 - 0.0, hd * 0.85 + 0.006, bridgeY - 0.035, 0.05, GLASS_SKY);
  if (m.on) f.box(f.b.e, 0, bridgeY - 0.056, 0, g3 * 2, 0.006, hd * 1.7, LED_MAGENTA, { e: 2.78 });
  else f.box(f.b.s, 0, bridgeY - 0.056, 0, g3 * 2, 0.006, hd * 1.7, TILE_BLUE);
  mast(f, m, -hw * 0.8, 0, topL, 0.01, 0.16);
  mast(f, m, hw * 0.8, 0, topR, 0.01, 0.12);
}

// Al Faisaliah Tower (Riyadh): tapering faceted shaft carrying a golden glass globe and a spire.
export function buildGulfFaisaliah(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 8);
  const w = hu * 0.3;
  const H = 1.32 * tk;
  const top = towerBody(f, m, (s) => chamfered(w * (1 - 0.34 * s), w * 0.82 * (1 - 0.34 * s), w * 0.3 * (1 - 0.3 * s)), 0.01, H, 12, CHAMPAGNE, GLASS_SILVER, 301);
  const gr = hu * 0.17;
  const gy = top + gr * 1.0 + 0.04;
  // slim struts from the shaft top to the globe
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    emitStrut(f, f.b.m, [a * w * 0.4, top, b * w * 0.3], [a * gr * 0.5, gy - gr * 0.5, b * gr * 0.5], 0.012, STEEL_DK);
  }
  f.ellipsoid(f.b.g, 0, gy, 0, gr, gr, gr, GLASS_GOLD, 12, 8, 0);
  f.cyl(f.b.s, 0, gy - 0.012, 0, gr * 1.02, 0.024, GOLD_DK, 12, gr * 1.02, GOLD);
  glowLoft(f, m, regularRing(12, gr * 1.03, gr * 1.03, 0), regularRing(12, gr * 1.03, gr * 1.03, 0), gy + 0.03, gy + 0.05, LED_GOLD, 2.75, false);
  mast(f, m, 0, 0, gy + gr * 0.95, 0.012, 0.3 * tk);
  spireCrownDetail(f, 0, 0, gy + gr * 0.95, 0.02, 0.24 * tk, GOLD);
}

// Capital Gate (Abu Dhabi): the "leaning tower", 18 degrees of incline with a diagrid skin and a cantilevered crown.
export function buildGulfCapitalGate(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 9);
  const hw = hu * 0.27;
  const hd = hu * 0.22;
  const H = 1.4 * tk;
  const lean = hu * 0.42;
  const ring: RingFn = (t) => rotRect(-lean / 2 + lean * t, 0, hw, hd, 0);
  const top = towerBody(f, m, ring, 0.01, H, 14, STEEL, GLASS_BLUE, 311);
  detail(f, () => {
    const N = 10;
    for (let k = 0; k < N; k++) {
      const t0 = k / N;
      const t1 = (k + 1) / N;
      const r0 = ring(t0);
      const r1 = ring(t1);
      const pt = (r: Pt2[], s: number): V3 => [lerp(r[3][0], r[0][0], s), 0, lerp(r[3][1], r[0][1], s) + 0.01];
      const y0 = 0.01 + H * t0;
      const y1 = 0.01 + H * t1;
      for (const [sa, sb2] of [[0.0, 0.5], [0.5, 1.0], [1.0, 0.5], [0.5, 0.0]]) {
        const A = pt(r0, sa);
        const B = pt(r1, sb2);
        A[1] = y0;
        B[1] = y1;
        if (Math.abs(sa - sb2) > 0.1) emitStrut(f, f.b.s, A, B, 0.0042, GOLD_DK);
      }
    }
  });
  // cantilevered crown hood
  const crown = ring(1);
  const cu = (crown[0][0] + crown[2][0]) / 2;
  f.rbox(f.b.s, cu - hw * 1.25, -hd * 1.25, cu + hw * 1.25, hd * 1.5, top - 0.002, 0.07, STEEL_DK, { top: STEEL });
  glowLoft(f, m, rectRing(cu - hw * 1.26, -hd * 1.26, cu + hw * 1.26, hd * 1.51), rectRing(cu - hw * 1.26, -hd * 1.26, cu + hw * 1.26, hd * 1.51), top + 0.02, top + 0.032, LED_CYAN, 2.75, false);
  mast(f, m, cu, 0, top + 0.068, 0.012, 0.12);
}

// Index Tower (DIFC, Dubai): slender glass blade with a vertical LED ribbon, a low side wing and a raked crown.
export function buildGulfIndexTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 10);
  const hw = hu * 0.24;
  const hd = hu * 0.27;
  const H = 1.45 * tk;
  const cu = -hu * 0.12;
  const top = towerBody(f, m, () => chamfered(hw, hd, hw * 0.22, cu, 0), 0.01, H, 13, STEEL, GLASS_SKY, 321);
  const wing = towerBody(f, m, () => rectRing(cu + hw + 0.005, -hd * 0.8, cu + hw + hu * 0.34, hd * 0.8), 0.01, 0.58 * tk, 5, STEEL, GLASS_TEAL, 322, { top: STEEL_DK });
  void wing;
  // raked crown: ring sheared toward the front
  const base = chamfered(hw, hd, hw * 0.22, cu, 0);
  const rake = chamfered(hw * 0.7, hd * 0.2, hw * 0.1, cu, hd * 0.75);
  emitLoft(f, f.b.s, base, rake, top, top + 0.16 * tk, STEEL_DK, STEEL, 0, true);
  // vertical LED ribbon on the front face (steady architectural glow, zero when !m.on)
  const ry0 = 0.05;
  const ry1 = top - 0.02;
  if (m.on) f.box(f.b.e, cu + hw * 0.55, ry0, hd + 0.01, 0.026, ry1 - ry0, 0.008, LED_MAGENTA, { e: 2.75 });
  else f.box(f.b.s, cu + hw * 0.55, ry0, hd + 0.01, 0.026, ry1 - ry0, 0.008, TILE_BLUE);
  mast(f, m, cu, hd * 0.75, top + 0.16 * tk, 0.012, 0.22);
  spireCrownDetail(f, cu, hd * 0.75, top + 0.16 * tk, 0.016, 0.16, STEEL);
}

// Cayan Tower / Infinity Tower (Dubai Marina): a 90-degree helical twist over its full height.
export function buildGulfCayanTwist(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 11);
  const hw = hu * 0.3;
  const hd = hu * 0.24;
  const H = 1.5 * tk;
  const top = towerBody(f, m, (t) => rotRect(0, 0, hw, hd, t * Math.PI * 0.5 - 0.2), 0.01, H, 16, STEEL, GLASS_BLUE, 331, { lit: WARM_LIT, office: false });
  const rot = Math.PI * 0.5 - 0.2;
  glowLoft(f, m, rotRect(0, 0, hw * 1.01, hd * 1.01, rot), rotRect(0, 0, hw * 1.01, hd * 1.01, rot), top - 0.05, top - 0.02, LED_CYAN, 2.72, false);
  f.rbox(f.b.s, -0.001 - hw * 0.4, -hd * 0.4, hw * 0.4, hd * 0.4, top + 0.001, 0.05, STEEL_DK, { top: STEEL });
  mast(f, m, 0, 0, top + 0.05, 0.012, 0.14);
  // low pool deck and cabanas
  detail(f, () => {
    f.box(f.b.s, hu * 0.62, 0.01, hu * 0.45, hu * 0.5, 0.012, hu * 0.3, TURQ, { top: WATER });
  });
}

// Princess Tower (Dubai Marina): chamfered slab with a long run of setback crown tiers and a needle spire.
export function buildGulfPrincess(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 12);
  const hw = hu * 0.34;
  const hd = hu * 0.3;
  let y = towerBody(f, m, () => chamfered(hw, hd, hw * 0.28), 0.01, 1.36 * tk, 14, CHAMPAGNE, GLASS_SILVER, 341, { lit: WARM_LIT });
  for (let i = 1; i <= 3; i++) {
    const s = 1 - 0.18 * i;
    y = towerBody(f, m, () => chamfered(hw * s, hd * s, hw * 0.28 * s), y, 0.14 * tk, 2, CHAMPAGNE, GLASS_SILVER, 345 + i, { lit: WARM_LIT });
  }
  f.cyl(f.b.m, 0, y, 0, hw * 0.12, 0.1 * tk, STEEL, 8, hw * 0.05);
  mast(f, m, 0, 0, y + 0.1 * tk, hw * 0.05, 0.34 * tk);
  spireCrownDetail(f, 0, 0, y + 0.1 * tk, hw * 0.08, 0.26 * tk, GOLD);
  glowLoft(f, m, chamfered(hw * 1.01, hd * 1.01, hw * 0.28), chamfered(hw * 1.01, hd * 1.01, hw * 0.28), 0.01 + 1.3 * tk, 0.01 + 1.32 * tk, LED_GOLD, 2.74, false);
}

// Rose Rayhaan (Dubai): slim oval tower narrowing to a pointed, ribbed crown and a long needle.
export function buildGulfRoseTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 13);
  const ru = hu * 0.2;
  const rv = hu * 0.3;
  const H = 1.4 * tk;
  const sc = (t: number): number => (t < 0.7 ? 1 : Math.max(0.28, 1 - 0.72 * Math.pow((t - 0.7) / 0.3, 1.4)));
  const top = towerBody(f, m, (t) => regularRing(16, ru * sc(t), rv * sc(t), 0), 0.01, H, 16, CHAMPAGNE, GLASS_SILVER, 351, { lit: WARM_LIT, office: false });
  emitLoft(f, f.b.s, regularRing(16, ru * 0.28, rv * 0.28, 0), regularRing(16, ru * 0.04, rv * 0.04, 0), top, top + 0.16, BRONZE, GOLD, 0, true);
  glowLoft(f, m, regularRing(16, ru * 0.3, rv * 0.3, 0), regularRing(16, ru * 0.3, rv * 0.3, 0), top - 0.05, top - 0.02, LED_MAGENTA, 2.76, false);
  mast(f, m, 0, 0, top + 0.16, 0.01, 0.34);
  spireCrownDetail(f, 0, 0, top + 0.16, 0.016, 0.24, GOLD);
}

// Almas Tower (Jumeirah Lakes Towers, Dubai): faceted "diamond" hexagon prism with a gem-cut sloping crown.
export function buildGulfAlmas(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 14);
  const ru = hu * 0.42;
  const rv = hu * 0.33;
  const H = 1.2 * tk;
  const top = towerBody(f, m, () => regularRing(6, ru, rv, 0), 0.01, H, 12, STEEL, DIAMOND, 361);
  const crownTop = regularRing(6, ru * 0.5, rv * 0.5, 0, ru * 0.12, 0);
  emitLoft(f, f.b.s, regularRing(6, ru, rv, 0), crownTop, top, top + 0.15 * tk, SAND_LT, GOLD, 0, true);
  emitLoft(f, f.b.s, crownTop, regularRing(6, ru * 0.12, rv * 0.12, 0, ru * 0.2, 0), top + 0.15 * tk, top + 0.26 * tk, GOLD, SAND_LT, 0, true);
  glowLoft(f, m, regularRing(6, ru * 1.01, rv * 1.01, 0), regularRing(6, ru * 1.01, rv * 1.01, 0), top - 0.05, top - 0.02, LED_GOLD, 2.74, false);
  mast(f, m, ru * 0.2, 0, top + 0.26 * tk, 0.011, 0.14);
  spireCrownDetail(f, ru * 0.2, 0, top + 0.26 * tk, 0.016, 0.1, GOLD);
  // prism facet ribs up the six corners
  const rib = regularRing(6, ru, rv, 0);
  for (const [px, pz] of rib) {
    f.box(f.b.s, px * 1.012, 0.01, pz * 1.012, 0.02, H, 0.02, GOLD, { top: GOLD });
  }
}

// Museum of the Future (Dubai): an elliptical steel torus on a green mound, its facade cut by lit calligraphy slits.
export function buildGulfFutureTorus(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  const sb = f.b.s;
  groundPad(f, lot.hu, lot.hv, PAVER);
  // green mound ringed by a bright kerb
  f.cyl(sb, 0, 0.01, 0, hu * 0.62, 0.07, STEEL, 24, hu * 0.62, SAND_LT);
  f.cyl(sb, 0, 0.08, 0, hu * 0.56, 0.012, GRASS, 24, hu * 0.56, shade(GRASS, 1.1));
  const a0 = hu * 0.5;
  const a1 = hu * 0.27;
  const ry0 = 0.6 * tk;
  const ry1 = 0.34 * tk;
  const cy = 0.095 + ry0;
  const d = hu * 0.17;
  const N = 28;
  const ell = (a: number, ry: number, i: number): [number, number] => [Math.cos((i / N) * Math.PI * 2) * a, cy + Math.sin((i / N) * Math.PI * 2) * ry];
  const col = STEEL;
  for (let i = 0; i < N; i++) {
    const j = i + 1;
    const [ou0, oy0] = ell(a0, ry0, i);
    const [ou1, oy1] = ell(a0, ry0, j);
    const [iu0, iy0] = ell(a1, ry1, i);
    const [iu1, iy1] = ell(a1, ry1, j);
    const sh = i % 2 === 0 ? 1 : 0.94;
    // front annulus, back annulus, outer wall, inner wall
    f.quad(sb, [ou0, oy0, d], [ou1, oy1, d], [iu1, iy1, d], [iu0, iy0, d], shade(col, sh));
    f.quad(sb, [iu0, iy0, -d], [iu1, iy1, -d], [ou1, oy1, -d], [ou0, oy0, -d], shade(col, 0.82 * sh));
    f.quad(sb, [ou0, oy0, -d], [ou1, oy1, -d], [ou1, oy1, d], [ou0, oy0, d], shade(STEEL_DK, 1.15 * sh));
    // inner ring: a steady glowing band by night, plain steel when the lot is dark
    if (m.on && i % 2 === 0) f.quad(f.b.e, [iu0, iy0, d - 0.006], [iu1, iy1, d - 0.006], [iu1, iy1, -d + 0.006], [iu0, iy0, -d + 0.006], i % 4 === 0 ? LED_CYAN : LED_GOLD, 2.5);
    else f.quad(sb, [iu0, iy0, d], [iu1, iy1, d], [iu1, iy1, -d], [iu0, iy0, -d], shade(STEEL_DK, 1.05 * sh));
    // calligraphy slits on the front face (office window band when lit)
    {
      const mu0 = lerp(ou0, iu0, 0.3);
      const my0 = lerp(oy0, iy0, 0.3);
      const mu1 = lerp(ou1, iu1, 0.3);
      const my1 = lerp(oy1, iy1, 0.3);
      const nu0 = lerp(ou0, iu0, 0.75);
      const ny0 = lerp(oy0, iy0, 0.75);
      const nu1 = lerp(ou1, iu1, 0.75);
      const ny1 = lerp(oy1, iy1, 0.75);
      const e = m.on ? 0.17 + 0.05 * ((i * 7) % 4) / 3 : 0;
      f.quad(f.b.g, [mu0, my0, d + 0.004], [mu1, my1, d + 0.004], [nu1, ny1, d + 0.004], [nu0, ny0, d + 0.004], dayGlassTint(GLASS_BLUE, WARM_LIT, m.on, 0.15), e);
    }
  }
  // entrance pavilion
  towerBody(f, m, () => rectRing(-hu * 0.3, hu * 0.5, hu * 0.3, hu * 0.74), 0.01, 0.14, 2, SAND_LT, GLASS_TEAL, 371, { top: STEEL });
  mast(f, m, a0 * 0.0, 0, cy + ry0, 0.012, 0.0 + 0.1 * tk);
}

// Sail-shaped bank tower (Dubai, after the Burj Al Arab silhouette): D-plan glass body behind a curved white sail fin.
export function buildGulfSailBank(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const tk = towerK(lot);
  const hu = Math.min(lot.hu, 1.5);
  plaza(f, lot, m, 15);
  const ru = hu * 0.36;
  const rv = hu * 0.36;
  const vc = hu * 0.2;
  const dShape = (a: number, b: number, c: number): Pt2[] => {
    const p: Pt2[] = [];
    for (let i = 0; i <= 6; i++) {
      const th = (i / 6) * Math.PI;
      p.push([Math.cos(th) * a, c - Math.sin(th) * b]);
    }
    return p;
  };
  const dRing: RingFn = () => dShape(ru, rv, vc);
  const H = 1.3 * tk;
  towerBody(f, m, dRing, 0.01, H, 12, STEEL, GLASS_SKY, 381);
  // curved sail fin on the flat (+v) side, rising toward one end
  const n = 8;
  const vs = vc + 0.045;
  for (let i = 0; i < n; i++) {
    const s0 = i / n;
    const s1 = (i + 1) / n;
    const u0 = lerp(-ru * 1.08, ru * 1.08, s0);
    const u1 = lerp(-ru * 1.08, ru * 1.08, s1);
    const v0 = vs + 0.09 * Math.sin(s0 * Math.PI);
    const v1 = vs + 0.09 * Math.sin(s1 * Math.PI);
    const h0 = 0.12 + (1.72 * tk - 0.12) * Math.pow(s0, 1.5) + 0.35 * tk * (1 - s0);
    const h1 = 0.12 + (1.72 * tk - 0.12) * Math.pow(s1, 1.5) + 0.35 * tk * (1 - s1);
    f.quad(f.b.s, [u0, 0.12, v0], [u1, 0.12, v1], [u1, h1, v1], [u0, h0, v0], i % 2 === 0 ? SAIL_WHITE : shade(SAIL_WHITE, 0.95));
    f.quad(f.b.s, [u0, h0, v0 - 0.004], [u1, h1, v1 - 0.004], [u1, 0.12, v1 - 0.004], [u0, 0.12, v0 - 0.004], shade(SAIL_WHITE, 0.8));
  }
  // the sail is floodlit at night: slim vertical LED ribs on its street face (neon band, never a whole lit panel)
  if (m.on) {
    for (let i = 0; i < n; i++) {
      const s0 = i / n;
      const s1 = (i + 1) / n;
      const u0 = lerp(-ru * 1.08, ru * 1.08, s0);
      const u1 = lerp(-ru * 1.08, ru * 1.08, s1);
      const v0 = vs + 0.09 * Math.sin(s0 * Math.PI);
      const v1 = vs + 0.09 * Math.sin(s1 * Math.PI);
      const h0 = 0.12 + (1.72 * tk - 0.12) * Math.pow(s0, 1.5) + 0.35 * tk * (1 - s0);
      const h1 = 0.12 + (1.72 * tk - 0.12) * Math.pow(s1, 1.5) + 0.35 * tk * (1 - s1);
      const ua = lerp(u0, u1, 0.42);
      const ub = lerp(u0, u1, 0.58);
      const va = lerp(v0, v1, 0.42) + 0.004;
      const vb = lerp(v0, v1, 0.58) + 0.004;
      const ta = lerp(h0, h1, 0.42) - 0.03;
      const tb = lerp(h0, h1, 0.58) - 0.03;
      f.quad(f.b.e, [ua, 0.16, va], [ub, 0.16, vb], [ub, tb, vb], [ua, ta, va], i % 2 === 0 ? LED_CYAN : LED_MAGENTA, 2.74);
    }
  }
  const tipH = 0.12 + (1.72 * tk - 0.12);
  emitStrut(f, f.b.m, [ru * 1.08, 0.12, vs], [ru * 1.08, tipH + 0.02, vs], 0.012, STEEL_DK);
  emitSpireBeacon(f, ru * 1.08, vs, tipH + 0.02, 0.012, 0.05, m.on, RED_BEACON);
  spireCrownDetail(f, ru * 1.08, vs, tipH - 0.08, 0.018, 0.08, STEEL);
}

// ------------------------------------------------------------------ REGISTRY

const T = 'gulf_arabesque' as const;

export const GULF_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  // D1 (8)
  { name: 'gulfBastakiya', label: 'Al Bastakiya Wind-Tower Courtyard House', city: 'Dubai', density: 1, skyscraper: false, theme: T, fn: buildGulfBastakiya, st: 'house' },
  { name: 'gulfMuharraqCoral', label: 'Muharraq Coral-Stone Pearl House', city: 'Manama', density: 1, skyscraper: false, theme: T, fn: buildGulfMuharraqCoral, st: 'house' },
  { name: 'gulfOmaniFort', label: 'Omani Fortified Tower House', city: 'Muscat', density: 1, skyscraper: false, theme: T, fn: buildGulfOmaniFort, st: 'house' },
  { name: 'gulfNajdiMud', label: 'Najdi Mud-Brick House', city: 'Riyadh', density: 1, skyscraper: false, theme: T, fn: buildGulfNajdiMud, st: 'house' },
  { name: 'gulfSpiceSouk', label: 'Deira Spice Souk Palm-Frond Stalls', city: 'Dubai', density: 1, skyscraper: false, theme: T, fn: buildGulfSpiceSouk, st: 'market' },
  { name: 'gulfCoffeeMajlis', label: 'Qatari Coffee Majlis & Dallah Sign', city: 'Doha', density: 1, skyscraper: false, theme: T, fn: buildGulfCoffeeMajlis, st: 'tavern' },
  { name: 'gulfMashrabiyaTownhouse', label: 'Mashrabiya Oriel Courtyard Townhouse', city: 'Dubai', density: 1, skyscraper: false, theme: T, fn: buildGulfMashrabiyaTownhouse, st: 'townhouse' },
  { name: 'gulfPalmVilla', label: 'Palm-Garden Domed Villa', city: 'Abu Dhabi', density: 1, skyscraper: false, theme: T, fn: buildGulfPalmVilla, st: 'villa' },
  // D2 (11)
  { name: 'gulfDeiraBalcony', label: 'Deira 1970s Balcony Apartment Slab', city: 'Dubai', density: 2, skyscraper: false, theme: T, fn: buildGulfDeiraBalcony, st: 'apartment' },
  { name: 'gulfJumeirahArches', label: 'Jumeirah Pointed-Arch Apartments', city: 'Dubai', density: 2, skyscraper: false, theme: T, fn: buildGulfJumeirahArches, st: 'apartment' },
  { name: 'gulfDohaScreenBlock', label: 'Doha Lattice-Screen Apartment Block', city: 'Doha', density: 2, skyscraper: false, theme: T, fn: buildGulfDohaScreenBlock, st: 'apartment' },
  { name: 'gulfMuscatTerraces', label: 'Muscat Whitewashed Terrace Apartments', city: 'Muscat', density: 2, skyscraper: false, theme: T, fn: buildGulfMuscatTerraces, st: 'apartment' },
  { name: 'gulfJumeirahRow', label: 'Jumeirah Pastel Townhouse Row', city: 'Dubai', density: 2, skyscraper: false, theme: T, fn: buildGulfJumeirahRow, st: 'townhouse' },
  { name: 'gulfArabicCompound', label: 'Arabic Villa Compound with Majlis Dome', city: 'Abu Dhabi', density: 2, skyscraper: false, theme: T, fn: buildGulfArabicCompound, st: 'villa' },
  { name: 'gulfSouqWaqif', label: 'Souq Waqif Timber-Alley Market', city: 'Doha', density: 2, skyscraper: false, theme: T, fn: buildGulfSouqWaqif, st: 'market' },
  { name: 'gulfDhowCafe', label: 'Creekside Dhow Cafe', city: 'Dubai', density: 2, skyscraper: false, theme: T, fn: buildGulfDhowCafe, st: 'tavern' },
  { name: 'gulfGoldSouq', label: 'Gold Souk Arcade', city: 'Dubai', density: 2, skyscraper: false, theme: T, fn: buildGulfGoldSouq, st: 'emporium' },
  { name: 'gulfWindTowerMall', label: 'Wind-Tower Souk Mall', city: 'Dubai', density: 2, skyscraper: false, theme: T, fn: buildGulfWindTowerMall, st: 'emporium' },
  { name: 'gulfDomedBank', label: 'Domed Heritage Bank', city: 'Abu Dhabi', density: 2, skyscraper: false, theme: T, fn: buildGulfDomedBank, st: 'bank' },
  // D3 (16)
  { name: 'gulfBurjSpire', label: 'Burj Khalifa Stepped Y-Spire', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfBurjSpire, st: 'office_tower' },
  { name: 'gulfEmiratesTowers', label: 'Emirates Towers Twin Prisms', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfEmiratesTowers, st: 'office_tower' },
  { name: 'gulfAlBahar', label: 'Al Bahar Folding-Screen Towers', city: 'Abu Dhabi', density: 3, skyscraper: true, theme: T, fn: buildGulfAlBahar, st: 'office_tower', silhouette: 'round' },
  { name: 'gulfAldarDisc', label: 'Aldar HQ Coin Disc', city: 'Abu Dhabi', density: 3, skyscraper: true, theme: T, fn: buildGulfAldarDisc, st: 'office_tower', silhouette: 'round' },
  { name: 'gulfEtihadTowers', label: 'Etihad Towers Five-Sail Cluster', city: 'Abu Dhabi', density: 3, skyscraper: true, theme: T, fn: buildGulfEtihadTowers, st: 'office_tower' },
  { name: 'gulfDohaTower', label: 'Doha Tower Lattice Cylinder', city: 'Doha', density: 3, skyscraper: true, theme: T, fn: buildGulfDohaTower, st: 'office_tower', silhouette: 'round' },
  { name: 'gulfKingdomCentre', label: 'Kingdom Centre Sky-Bridge Arch', city: 'Riyadh', density: 3, skyscraper: true, theme: T, fn: buildGulfKingdomCentre, st: 'office_tower' },
  { name: 'gulfFaisaliah', label: 'Al Faisaliah Golden Globe Tower', city: 'Riyadh', density: 3, skyscraper: true, theme: T, fn: buildGulfFaisaliah, st: 'office_tower' },
  { name: 'gulfCapitalGate', label: 'Capital Gate Leaning Diagrid Tower', city: 'Abu Dhabi', density: 3, skyscraper: true, theme: T, fn: buildGulfCapitalGate, st: 'office_tower' },
  { name: 'gulfIndexTower', label: 'Index Tower LED-Ribbon Blade', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfIndexTower, st: 'office_tower' },
  { name: 'gulfCayanTwist', label: 'Cayan Infinity Twisting Tower', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfCayanTwist, st: 'apartment' },
  { name: 'gulfPrincess', label: 'Princess Tower Needle Residences', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfPrincess, st: 'apartment' },
  { name: 'gulfRoseTower', label: 'Rose Tower Pointed Oval Hotel', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfRoseTower, st: 'apartment', silhouette: 'round' },
  { name: 'gulfAlmas', label: 'Almas Diamond Prism Tower', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfAlmas, st: 'apartment', silhouette: 'round' },
  { name: 'gulfFutureTorus', label: 'Museum of the Future Steel Torus', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfFutureTorus, st: 'emporium' },
  { name: 'gulfSailBank', label: 'Sail-Fin Bank Tower', city: 'Dubai', density: 3, skyscraper: true, theme: T, fn: buildGulfSailBank, st: 'bank' },
];
