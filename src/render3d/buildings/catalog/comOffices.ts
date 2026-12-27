/**
 * 35 offices, business parks & data centres. Registered via this file's COM_OFFICES_CATALOG array.
 *
 * Mid-rises (5-9 floors) and towers (12+), campuses with landscaping and data halls with cooling plant, none themed
 * to a real skyline. Curtain walls go through emitCurtainRingStack (mullions near, ribbons far); office windows glow
 * in the 0.12-0.228 band, beacons and signs use 0.9-2.0, steady accents 2.5+; a dark (unpowered or boarded) lot emits
 * nothing. All randomness is lot.r(3600..3649) or stratifiedPick inside the same salt band.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { AVIATION_BEACON_EMIS } from '../../materials3d.ts';
import {
  FLOOR_H,
  P,
  bench,
  car,
  cornice,
  detail,
  fence,
  flagPole,
  fountain,
  hvac,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  rgb,
  rowYs,
  shade,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
  type Frame,
  type Lot,
  type RGB,
} from '../kit.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import {
  COOL_LIT,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitStrut,
  regularRing,
  type Pt2,
} from '../world/shared.ts';
import { doorTrimAt, dressed } from './resTrim.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared private helpers                                                                      */
/* ------------------------------------------------------------------------------------------ */
const Y0 = 0.008;
/** Office window glow (materials3d office schedule band 0.12..0.228). */
const GLOW = 0.19;
/** Steady architectural accents (2.5+, never flickers). */
const ACCENT = 2.8;

interface C {
  lot: Lot;
  f: Frame;
  hu: number;
  hv: number;
  /** Smaller half extent of the lot. */
  a: number;
  on: boolean;
  boarded: boolean;
  wc: (c: RGB) => RGB;
  seed: number;
  /** Height multiplier from level and footprint. */
  k: number;
  /** Half width of a typical shaft (tower stays slim, spare land becomes plaza). */
  R: number;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const area = lot.w * lot.h;
  const foot = area >= 9 ? 1.28 : area >= 4 ? 1.14 : 1;
  const lv = lot.level <= 1 ? 0.88 : lot.level === 2 ? 0.96 : 1.04;
  const a = Math.min(lot.hu, lot.hv);
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    a,
    on: !boarded && lot.lit > 0,
    boarded,
    wc: (c: RGB) => weatherCol(lot, c),
    seed: lot.tx * prime + lot.ty * 37 + prime,
    k: foot * lv,
    R: Math.min(a * 0.6, 0.72),
  };
}

/** Floors for this lot: `base` floors at level 2 on a single tile, scaled by level and footprint. */
const floorsOf = (c: C, base: number, min = 3): number => Math.max(min, Math.round(base * c.k));
const col = (c: C, hex: string): RGB => c.wc(rgb(hex));
/** Weathered curtain glass with the faint lit-tint that keeps it reflective by day. */
const glassOf = (c: C, hex: string, tint: RGB = COOL_LIT): RGB => dayGlassTint(c.wc(rgb(hex)), tint, c.on, 0.15);

/** Rectangle ring (decreasing-theta winding) centred at (cu, cv), optionally rotated about its centre. */
function rect(cu: number, cv: number, hw: number, hd: number, rot = 0): Pt2[] {
  const base: Pt2[] = [[hw, hd], [hw, -hd], [-hw, -hd], [-hw, hd]];
  const cs = Math.cos(rot), sn = Math.sin(rot);
  return base.map(([x, z]): Pt2 => [cu + x * cs - z * sn, cv + x * sn + z * cs]);
}

/** Paved lot pad. */
function ground(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, col(c, hex), 0, Y0);
}

/** Curtain-wall shaft (one band per floor). Returns the roof top y. */
function shaft(
  c: C,
  ring: (t: number) => Pt2[],
  y: number,
  H: number,
  frameHex: string,
  glassHex: string,
  o: { tint?: RGB; top?: string; seed?: number; masonry?: boolean; floors?: number } = {}
): number {
  const bands = o.floors ?? Math.max(2, Math.round(H / 0.1));
  return emitCurtainRingStack(
    c.f,
    ring,
    y,
    H,
    bands,
    col(c, frameHex),
    glassOf(c, glassHex, o.tint ?? COOL_LIT),
    o.tint ?? COOL_LIT,
    c.on,
    c.seed + (o.seed ?? 0),
    o.top ? col(c, o.top) : undefined,
    true,
    o.masonry ?? false
  );
}

/** Wall box with window rows on all four faces; returns the roof y. */
function winBox(
  c: C,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  wallHex: string,
  glassHex: string,
  o: { roofHex?: string; bays?: number; winH?: number; mullion?: string; sides?: number[]; seed?: number; sill?: string } = {}
): number {
  const { f } = c;
  const H = floors * FLOOR_H + 0.02;
  const wall = col(c, wallHex);
  f.rbox(f.b.s, u0, v0, u1, v1, y, H, wall, { top: col(c, o.roofHex ?? '#8b8c8a') });
  const rows = rowYs(y + 0.008, floors, FLOOR_H, 0.024);
  windowsAround(
    f,
    u0,
    v0,
    u1,
    v1,
    rows,
    c.seed + (o.seed ?? 0),
    {
      lit: c.on ? c.lot.lit : 0,
      winH: o.winH ?? 0.052,
      col: col(c, glassHex),
      office: true,
      bays: o.bays,
      mullion: o.mullion ? col(c, o.mullion) : null,
      sill: o.sill ? col(c, o.sill) : null,
    },
    o.sides ?? [0, 1, 2, 3]
  );
  return y + H;
}

/** Glazed lobby on the front (+v) wall plane `v`, with a flat canopy. `lobbyHex` glass, canopy in the metal batch. */
function lobby(c: C, v: number, halfW: number, y: number, h: number, canopyHex = '#9aa3ad', glassHex = '#4d6f86'): void {
  const { f } = c;
  f.face(f.b.g, 0, v, 0, 1, -halfW, halfW, y + 0.004, y + h, glassOf(c, glassHex, WARM_LIT), c.on ? GLOW : 0, 0.008);
  f.rbox(f.b.m, -halfW - 0.02, v + 0.004, halfW + 0.02, v + 0.075, y + h, 0.011, col(c, canopyHex));
  doorTrimAt(f, 0, v, 0, 1, y + 0.004, 0.07, Math.min(0.08, h - 0.014), rgb('#33414e'), 0.008, { trim: col(c, '#dfe2de'), hood: false, step: true });
  detail(f, () => {
    f.rbox(f.b.m, -halfW - 0.022, v + 0.068, halfW + 0.022, v + 0.077, y + h + 0.003, 0.005, col(c, '#eceee8'));
    for (const t of [-halfW, 0, halfW]) f.box(f.b.m, t, y + 0.004, v + 0.012, 0.006, h - 0.004, 0.0065, col(c, '#4c535b'));
  });
}

/** Flat-roof crown dressing: perimeter parapet, recessed dark roof membrane, articulated plant penthouse, cooling tower & units. */
function roofPlant(
  c: C,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  o: { par?: string; plant?: string; plantH?: number; units?: number; seed?: number; noParapet?: boolean } = {}
): number {
  const { f } = c;
  const w = u1 - u0, d = v1 - v0;
  if (!o.noParapet && w > 0.18 && d > 0.18) {
    parapet(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, y, 0.02, 0.014, col(c, o.par ?? '#e8e6e0'));
    f.flat(f.b.s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, y + 0.0025, col(c, '#464d56'));
  }
  const ph = o.plantH ?? 0.06;
  let top = y;
  if (w > 0.26 && d > 0.26) {
    const pw = w * 0.26, pd = d * 0.22;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2 - d * 0.1;
    f.rbox(f.b.s, cu - pw, cv - pd, cu + pw, cv + pd, y + 0.0025, ph, col(c, o.plant ?? '#aeb4ba'), { top: col(c, '#d4d8dc') });
    f.rbox(f.b.s, cu - pw * 0.6, cv - pd * 0.6, cu + pw * 0.6, cv + pd * 0.6, y + 0.0025 + ph, 0.018, col(c, '#c4c9ce'), { top: col(c, '#e4e7ea') });
    detail(f, () => {
      for (let i = 0; i < 3; i++) {
        const ly = y + 0.014 + i * (ph * 0.24);
        if (ly + 0.006 < y + ph) f.face(f.b.m, cu, cv + pd, 0, 1, -pw * 0.72, pw * 0.72, ly, ly + 0.005, col(c, '#5c646d'), 0, 0.003);
      }
      if (w > 0.36 && d > 0.32) {
        const ctu = u0 + w * 0.22, ctv = v0 + d * 0.28;
        f.cyl(f.b.s, ctu, y + 0.0025, ctv, 0.032, 0.036, col(c, '#c4c8cb'), 8, 0.032, col(c, '#4c535b'));
      }
    });
    top = y + 0.0025 + ph;
  }
  const n = o.units ?? 2;
  for (let i = 0; i < n; i++) {
    const uu = u0 + w * (0.2 + 0.6 * ((i + 0.5) / n));
    hvac(f, uu, v0 + d * 0.78, y + 0.0025, Math.min(0.09, w * 0.14), Math.min(0.07, d * 0.1), 0.034 + 0.008 * (i % 2), col(c, '#c4c8cb'));
  }
  return top;
}

/** Aviation beacon on a short mast. Emissive only on a powered lot. */
function beaconAt(c: C, u: number, v: number, y: number, mast = 0.06): void {
  const { f } = c;
  f.cyl(f.b.m, u, y, v, 0.0045, mast, col(c, '#8b939c'), 5, 0.003);
  if (c.on) f.box(f.b.e, u, y + mast, v, 0.018, 0.018, 0.018, rgb('#ff5a3c'), { e: AVIATION_BEACON_EMIS });
  else f.box(f.b.m, u, y + mast, v, 0.018, 0.018, 0.018, col(c, '#8a3a2c'));
}

type Rect4 = [number, number, number, number];

/** Paved forecourt: trees, planters, lamps and a bench wherever the footprint `keep` leaves room. */
function plaza(c: C, keep: Rect4, pavingHex = '#bdb6a8', o: { trees?: boolean; conifer?: boolean } = {}): void {
  const { f, hu, hv } = c;
  ground(c, pavingHex);
  const eu = hu - 0.13, ev = hv - 0.13;
  const spots: Pt2[] = [[-eu, ev], [eu, ev], [-eu, -ev], [eu, -ev]];
  if (hu > 0.8) spots.push([-eu * 0.5, ev], [eu * 0.5, ev]);
  if (hv > 0.8) spots.push([-eu, 0], [eu, 0]);
  spots.forEach(([u, v], i) => {
    if (u > keep[0] - 0.12 && u < keep[2] + 0.12 && v > keep[1] - 0.12 && v < keep[3] + 0.12) return;
    detail(f, () => f.box(f.b.s, u, Y0, v, 0.1, 0.018, 0.1, col(c, '#cfc7b4'), { top: col(c, '#4c8a3c') }));
    if (o.trees !== false && !c.boarded) f.tree(u, v, 0.5 + 0.06 * (i % 3), (i * 0.37 + 0.11) % 1, !!o.conifer, Y0 + 0.018);
  });
  if (!c.boarded && keep[3] < hv - 0.16) {
    lampPost(f, keep[0] + 0.05, hv - 0.07, Y0, 0.09, c.on);
    lampPost(f, keep[2] - 0.05, hv - 0.07, Y0, 0.09, c.on);
    bench(f, (keep[0] + keep[2]) * 0.25, hv - 0.08, true, Y0);
  }
}

/** A roof terrace: white-framed parapet with a planted bed and shrubs, so it never merges into the grass. */
function gardenRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number): void {
  const { f } = c;
  if (u1 - u0 < 0.1 || v1 - v0 < 0.1) return;
  parapet(f, u0, v0, u1, v1, y, 0.018, 0.012, col(c, '#f1efe8'));
  f.rbox(f.b.s, u0 + 0.014, v0 + 0.014, u1 - 0.014, v1 - 0.014, y, 0.008, col(c, '#4f8a3e'), { top: col(c, '#69a84c') });
  detail(f, () => {
    const n = Math.max(1, Math.min(4, Math.floor((u1 - u0) / 0.09)));
    for (let i = 0; i < n; i++) {
      const uu = u0 + (u1 - u0) * ((i + 0.5) / n);
      f.dome(f.b.s, uu, y + 0.008, (v0 + v1) / 2, 0.028, col(c, i % 2 ? '#3f7c35' : '#5c9a42'), 6, 2, 1.1);
    }
  });
}

const entry = (
  name: string,
  label: string,
  style: string,
  fn: (lot: Lot) => void,
  structures: ComIndVariantEntry['structures'],
  minEra: number
): ComIndVariantEntry => ({ name, label, style, fn, structures, minEra });

type V3 = [number, number, number];
/** Quad / triangle in local (u, y, v) coordinates, re-ordered if needed so its normal faces `out`. */
function oq(f: Frame, bat: Frame['b']['s'], pts: V3[], out: V3, colr: RGB, e = 0): void {
  const [a, b, c2, d] = pts;
  if (pts.length === 3) {
    const t: V3 = [
      (b[1] - a[1]) * (c2[2] - a[2]) - (b[2] - a[2]) * (c2[1] - a[1]),
      (b[2] - a[2]) * (c2[0] - a[0]) - (b[0] - a[0]) * (c2[2] - a[2]),
      (b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]),
    ];
    if (t[0] * out[0] + t[1] * out[1] + t[2] * out[2] >= 0) f.tri(bat, a, b, c2, colr, e);
    else f.tri(bat, a, c2, b, colr, e);
    return;
  }
  const n: V3 = [
    (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]),
    (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]),
    (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]),
  ];
  if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0) f.quad(bat, a, b, c2, d, colr, e);
  else f.quad(bat, a, d, c2, b, colr, e);
}

/** Thin flat strut lying on a facet (a quad `th` wide, `off` proud of the plane with outward normal `nrm`). */
function stripOn(f: Frame, bat: Frame['b']['s'], a: V3, b: V3, nrm: [number, number], th: number, off: number, colr: RGB): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  // in-plane perpendicular = direction x outward normal (normal has no vertical part)
  let px = dy * nrm[1] - dz * 0, py = dz * nrm[0] - dx * nrm[1], pz = dx * 0 - dy * nrm[0];
  const pl = Math.hypot(px, py, pz) || 1;
  px = (px / pl) * th; py = (py / pl) * th; pz = (pz / pl) * th;
  const ou = nrm[0] * off, ov = nrm[1] * off;
  oq(
    f,
    bat,
    [
      [a[0] - px + ou, a[1] - py, a[2] - pz + ov],
      [b[0] - px + ou, b[1] - py, b[2] - pz + ov],
      [b[0] + px + ou, b[1] + py, b[2] + pz + ov],
      [a[0] + px + ou, a[1] + py, a[2] + pz + ov],
    ],
    [nrm[0], 0, nrm[1]],
    colr
  );
}

/* ------------------------------------------------------------------------------------------ */
/* 1-6: terracotta, brutalist, zig-zag, twisting, hex-grid, sloped-top                          */
/* ------------------------------------------------------------------------------------------ */

/** 1. Terracotta ribbon mid-rise: continuous terracotta spandrel bands with strip glazing, stone base, setback top. */
function buildTerracottaRibbon(lot: Lot): void {
  const c = mk(lot, 101);
  const { f, hu, hv } = c;
  const w = Math.min(hu * 0.78, 0.72), d = Math.min(hv * 0.6, 0.5);
  plaza(c, [-w, -d, w, d], '#c6bda9');
  const baseH = FLOOR_H * 1.3;
  const stone = col(c, '#d6c8aa');
  f.rbox(f.b.s, -w - 0.012, -d - 0.012, w + 0.012, d + 0.012, Y0, baseH, stone, { top: col(c, '#bfb190') });
  windowsAround(f, -w - 0.012, -d - 0.012, w + 0.012, d + 0.012, [Y0 + 0.04], c.seed, {
    lit: c.on ? lot.lit : 0, winH: 0.06, col: col(c, '#4b6272'), office: true, bays: Math.max(3, Math.round(w * 6)), sill: col(c, '#a89a7c'),
  });
  lobby(c, d + 0.012, 0.1, Y0, baseH * 0.85, '#b4593d');
  const n = floorsOf(c, 6) + Math.floor(lot.r(3601) * 2);
  const H = n * 0.1;
  const y1 = Y0 + baseH;
  const top = shaft(c, () => rect(0, 0, w, d), y1, H, '#d27a58', '#3f6a82', { masonry: true, tint: WARM_LIT, top: '#b4633f', seed: 11 });
  detail(f, () => {
    for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      f.rbox(f.b.s, su * w - 0.017, sv * d - 0.017, su * w + 0.017, sv * d + 0.017, y1, H - 0.012, col(c, '#a9573c'));
    }
  });
  const cTop = cornice(f, -w, -d, w, d, top, col(c, '#d98d6b'), 0.016, 0.028);
  const pw = w * 0.6, pd = d * 0.58;
  const pTop = shaft(c, () => rect(0, 0, pw, pd), cTop, 0.2, '#d27a58', '#3f6a82', { masonry: true, tint: WARM_LIT, top: '#b4633f', seed: 29 });
  roofPlant(c, -pw, -pd, pw, pd, pTop, { par: '#e6c3a8', units: 2 });
  hvac(f, w * 0.72, -d * 0.3, cTop, 0.1, 0.06, 0.05);
  flagPole(f, -w * 0.82, d * 0.7, cTop, 0.15, col(c, '#2f6d9c'));
}

/** 2. Brutalist concrete slab on pilotis with deep egg-crate sun-shades and stair cores. */
function buildBrutalistSlab(lot: Lot): void {
  const c = mk(lot, 103);
  const { f, hu, hv } = c;
  const w = Math.min(hu * 0.86, 0.86), d = Math.min(hv * 0.4, 0.36);
  plaza(c, [-w, -d - 0.06, w, d + 0.06], '#b9b3a6');
  const concrete = col(c, '#cfc9bc');
  const pil = 0.11;
  const n = floorsOf(c, 7);
  const y = Y0 + pil;
  // pilotis: two rows of heavy square piers with a glazed lobby set back between them
  const cols = Math.max(3, Math.round(w / 0.2));
  for (let i = 0; i < cols; i++) {
    const pu = -w + 0.04 + (i / (cols - 1)) * (2 * w - 0.08);
    for (const pv of [-d + 0.035, d - 0.035]) f.box(f.b.s, pu, Y0, pv, 0.05, pil + 0.004, 0.05, concrete);
  }
  f.rbox(f.b.g, -w * 0.45, -d + 0.07, w * 0.45, d - 0.07, Y0, pil - 0.004, glassOf(c, '#4d6f86', WARM_LIT), { e: c.on ? GLOW : 0 });
  const roofY = winBox(c, -w, -d, w, d, y, n, '#cfc9bc', '#3c4d5a', { roofHex: '#a39d92', winH: 0.04, bays: Math.max(5, Math.round(w * 9)), seed: 5 });
  // deep horizontal shade slabs on both long faces, one per floor, with vertical fins making an egg-crate
  for (let i = 0; i < n; i++) {
    const sy = y + 0.008 + i * FLOOR_H + 0.066;
    f.rbox(f.b.s, -w, d - 0.002, w, d + 0.05, sy, 0.014, concrete, { top: col(c, '#dad5c9') });
    f.rbox(f.b.s, -w, -d - 0.05, w, -d + 0.002, sy, 0.014, concrete, { top: col(c, '#dad5c9') });
  }
  detail(f, () => {
    const fins = Math.max(6, Math.round(w * 2 / 0.16));
    for (let i = 0; i <= fins; i++) {
      const fu = -w + 0.01 + (i / fins) * (2 * w - 0.02);
      f.rbox(f.b.s, fu - 0.005, d - 0.007, fu + 0.005, d + 0.04, y + 0.004, n * FLOOR_H, shade(concrete, 0.94));
      f.rbox(f.b.s, fu - 0.005, -d - 0.04, fu + 0.005, -d + 0.007, y + 0.004, n * FLOOR_H, shade(concrete, 0.94));
    }
  });
  // heavy parapet, stair cores at both ends, tank
  parapet(f, -w, -d, w, d, roofY, 0.03, 0.03, col(c, '#bdb7aa'));
  for (const s of [-1, 1]) {
    f.rbox(f.b.s, s * (w - 0.11) - 0.07, -d * 0.55, s * (w - 0.11) + 0.07, d * 0.55, roofY, 0.1, concrete, { top: col(c, '#e2ddd1') });
  }
  hvac(f, 0, 0, roofY, 0.14, 0.09, 0.05);
  f.rbox(f.b.s, -w * 0.3, -d * 0.4, w * 0.12, d * 0.4, roofY, 0.032, col(c, '#b2ada1'), { top: col(c, '#7a8c6c') });
  detail(f, () => {
    f.box(f.b.s, 0, Y0, d + 0.07, 0.3, 0.012, 0.05, col(c, '#d9d4c8'));
    f.box(f.b.s, 0, Y0, d + 0.115, 0.3, 0.006, 0.04, col(c, '#e4dfd3'));
  });
}

/** 3. Zig-zag stepped glass: stacked rectangular blocks shifting left and right, planted terraces where each one steps back. */
function buildZigZagGlass(lot: Lot): void {
  const c = mk(lot, 107);
  const R = c.R;
  const segN = 4;
  const total = floorsOf(c, 13, 8);
  const segF = Math.max(2, Math.round(total / segN));
  plaza(c, [-R, -R * 0.85, R, R * 0.85], '#c5c9cb');
  // glazed 2-floor podium
  const pw = Math.min(R * 1.28, c.hu - 0.1), pd = Math.min(R * 1.0, c.hv - 0.1);
  const podTop = shaft(c, () => rect(0, 0, pw, pd), Y0, 0.2, '#dfe4e7', '#4f8fb0', { seed: 2 });
  lobby(c, pd, 0.12, Y0 + 0.002, 0.14, '#dfe4e7');
  let y = podTop;
  let prev: Rect4 = [-pw, -pd, pw, pd];
  const hd = R * 0.78;
  for (let i = 0; i < segN; i++) {
    const hw = R * (0.7 - i * 0.04);
    const cu = (i % 2 === 0 ? -1 : 1) * R * 0.3 * (i === 0 ? 0.9 : 1);
    const H = segF * 0.1;
    // planted terrace on whatever the block below leaves exposed
    const lo = prev;
    const up: Rect4 = [cu - hw, -hd, cu + hw, hd];
    if (i === 0) {
      gardenRoof(c, lo[0] + 0.02, up[3] + 0.03, lo[2] - 0.02, lo[3] - 0.02, y);
    } else {
      if (up[0] - lo[0] > 0.1) gardenRoof(c, lo[0] + 0.01, lo[1] + 0.01, up[0] - 0.01, lo[3] - 0.01, y);
      if (lo[2] - up[2] > 0.1) gardenRoof(c, up[2] + 0.01, lo[1] + 0.01, lo[2] - 0.01, lo[3] - 0.01, y);
    }
    y = shaft(c, () => rect(cu, 0, hw, hd), y, H, '#d8dde1', '#4f8fb0', { seed: 20 + i * 7, top: '#e8ebed' });
    prev = up;
  }
  roofPlant(c, prev[0], prev[1], prev[2], prev[3], y, { par: '#f4f4f0', units: 3 });
  beaconAt(c, prev[0] + 0.08, prev[1] + 0.08, y + 0.02);
  detail(c.f, () => {
    for (const s of [-1, 1]) c.f.cyl(c.f.b.m, s * (pw * 0.45), Y0, pd + 0.09, 0.008, 0.032, col(c, '#5c646d'), 6);
  });
}

/** 4. Twisting tower: a square floor plate that rotates and tapers as it climbs, on a round glazed podium. */
function buildTwistingTower(lot: Lot): void {
  const c = mk(lot, 109);
  const { f } = c;
  const hw0 = Math.min(c.R * 0.95, (c.a - 0.06) / 1.4143);
  const rp = Math.min(hw0 * 1.38, c.a - 0.05);
  plaza(c, [-rp, -rp, rp, rp], '#c2c6c8', { conifer: true });
  const podTop = shaft(c, () => regularRing(16, rp, rp), Y0, 0.2, '#e2e6e9', '#6aa2c0', { seed: 3 });
  lobby(c, rp, 0.11, Y0 + 0.002, 0.13, '#dfe4e7');
  f.cyl(f.b.s, 0, podTop, 0, rp * 0.97, 0.008, col(c, '#f0f1ee'), 16);
  const n = floorsOf(c, 15, 10);
  const H = n * 0.1;
  const twist = 0.95 + lot.r(3604) * 0.3;
  const ring = (t: number): Pt2[] => rect(0, 0, hw0 * (1 - 0.2 * t), hw0 * (1 - 0.2 * t), twist * t);
  const top = shaft(c, ring, podTop + 0.008, H, '#e6eaee', '#5a97b8', { seed: 9, top: '#eef0f0' });
  const hw1 = hw0 * 0.8;
  f.cyl(f.b.s, 0, top, 0, hw1 * 0.74, 0.012, col(c, '#cfd4d8'), 8);
  roofPlant(c, -hw1 * 0.6, -hw1 * 0.6, hw1 * 0.6, hw1 * 0.6, top + 0.012, { noParapet: true, units: 1, plantH: 0.04 });
  beaconAt(c, 0, 0, top + 0.05, 0.08);
  detail(f, () => {
    f.cyl(f.b.m, 0.05, top + 0.012, -0.05, 0.022, 0.028, col(c, '#b4bac0'), 8, 0.022, col(c, '#4c535b'));
  });
}

/** 5. Hex-grid facade: a six-sided glass tower wrapped in a honeycomb steel diagrid, with a stepped crown. */
function buildHexGridTower(lot: Lot): void {
  const c = mk(lot, 113);
  const { f } = c;
  const r = Math.min(c.R * 0.98, c.a - 0.07);
  plaza(c, [-r * 1.2, -r, r * 1.2, r], '#c0c4c6');
  const podR = Math.min(r * 1.28, c.a - 0.05);
  const podTop = shaft(c, () => regularRing(6, podR, podR, Math.PI / 3), Y0, 0.2, '#d9dde0', '#5c93b3', { seed: 4 });
  const n = floorsOf(c, 14, 9);
  const H = n * 0.1;
  const taper = (t: number): number => r * (1 - 0.12 * Math.max(0, (t - 0.88) / 0.12));
  const y0 = podTop + 0.006;
  const top = shaft(c, (t) => regularRing(6, taper(t), taper(t), Math.PI / 3), y0, H, '#e4e8eb', '#4f8aac', { seed: 12, top: '#e9ecee' });
  // honeycomb of flat steel strips laid on every facet (near only)
  detail(f, () => {
    const ring = regularRing(6, r, r, Math.PI / 3);
    const cw = r / 3;
    const ch = cw * 1.1547;
    const steelHex = col(c, '#f3f5f6');
    for (let i = 0; i < 6; i++) {
      const a = ring[i], b = ring[(i + 1) % 6];
      const ex = b[0] - a[0], ez = b[1] - a[1];
      const len = Math.hypot(ex, ez);
      const nrm: [number, number] = [-ez / len, ex / len];
      const at = (s: number, yy: number): V3 => [a[0] + ex * s, yy, a[1] + ez * s];
      const rows = Math.floor((H * 0.86) / (ch * 0.75));
      const cols = Math.round(len / cw);
      const dw = 1 / cols;
      for (let j = 0; j < rows; j++) {
        const yb = y0 + 0.03 + j * ch * 0.75;
        for (let k = 0; k < cols; k++) {
          const sx = (k + 0.5 * ((j % 2) ? 1 : 0)) * dw;
          const s0 = sx, sm = sx + dw / 2, s1 = sx + dw;
          if (s1 > 0.985) continue;
          stripOn(f, f.b.m, at(s0, yb + ch * 0.25), at(s0, yb + ch * 0.75), nrm, 0.0028, 0.007, steelHex);
          stripOn(f, f.b.m, at(s0, yb + ch * 0.75), at(sm, yb + ch), nrm, 0.0028, 0.007, steelHex);
          stripOn(f, f.b.m, at(sm, yb + ch), at(s1, yb + ch * 0.75), nrm, 0.0028, 0.007, steelHex);
        }
      }
    }
  });
  const rc = taper(1);
  f.cyl(f.b.s, 0, top, 0, rc * 0.7, 0.05, col(c, '#d3d8dc'), 6, rc * 0.62, col(c, '#eceeef'));
  beaconAt(c, 0, 0, top + 0.05, 0.09);
}

/** 6. Sloped-top tower: a slender slab sheared into a glazed atrium crown that falls toward the street. */
function buildSlopedTopTower(lot: Lot): void {
  const c = mk(lot, 127);
  const { f } = c;
  const hw = Math.min(c.R * 0.92, c.hu - 0.12), hd = Math.min(c.R * 0.62, c.hv - 0.14);
  plaza(c, [-hw, -hd, hw, hd], '#c4c0b4');
  const podW = Math.min(hw * 1.22, c.hu - 0.06), podD = Math.min(hd * 1.45, c.hv - 0.07);
  const podTop = Y0 + FLOOR_H * 2.2;
  f.rbox(f.b.s, -podW, -podD, podW, podD, Y0, FLOOR_H * 2.2, col(c, '#d9d4c6'), { top: col(c, '#b8b3a5') });
  windowsAround(f, -podW, -podD, podW, podD, rowYs(Y0 + 0.01, 2, FLOOR_H, 0.028), c.seed, {
    lit: c.on ? lot.lit : 0, winH: 0.06, col: col(c, '#46657a'), office: true, bays: Math.round(podW * 8), sill: col(c, '#a9a393'),
  });
  lobby(c, podD, 0.12, Y0, 0.15, '#8d99a3');
  const n = floorsOf(c, 12, 7);
  const H = n * 0.1;
  const top = shaft(c, () => rect(0, 0, hw, hd), podTop, H, '#c9d1d7', '#4d82a4', { seed: 14, top: '#d8dde1' });
  // wedge crown: tall at the back, dropping to the roof line at the front
  const hb = 0.36;
  const sideC = col(c, '#d6dbdf');
  const glass = glassOf(c, '#3f8fc0', COOL_LIT);
  oq(f, f.b.g, [[-hw, top + hb, -hd], [hw, top + hb, -hd], [hw, top, hd], [-hw, top, hd]], [0, 1, 1], glass, c.on ? 0.16 : 0);
  oq(f, f.b.s, [[-hw, top, -hd], [-hw, top + hb, -hd], [-hw, top, hd]], [-1, 0, 0], sideC);
  oq(f, f.b.s, [[hw, top, -hd], [hw, top + hb, -hd], [hw, top, hd]], [1, 0, 0], shade(sideC, 0.9));
  oq(f, f.b.s, [[-hw, top, -hd], [hw, top, -hd], [hw, top + hb, -hd], [-hw, top + hb, -hd]], [0, 0, -1], shade(sideC, 0.86));
  emitStrut(f, f.b.m, [-hw, top + hb, -hd], [-hw, top, hd], 0.006, col(c, '#f1f3f4'));
  emitStrut(f, f.b.m, [hw, top + hb, -hd], [hw, top, hd], 0.006, col(c, '#f1f3f4'));
  emitStrut(f, f.b.m, [0, top + hb, -hd], [0, top, hd], 0.005, col(c, '#f1f3f4'));
  // the crown's high edge is a steady LED fascia when powered (the sloped glass alone goes black when its pane drops out)
  if (c.on) f.rbox(f.b.e, -hw, -hd - 0.014, hw, -hd, top + hb - 0.006, 0.014, rgb('#d6f1ff'), { e: ACCENT });
  else f.rbox(f.b.m, -hw, -hd - 0.014, hw, -hd, top + hb - 0.006, 0.014, col(c, '#f1f3f4'));
  parapet(f, -podW, -podD, podW, podD, podTop, 0.02, 0.014, col(c, '#e9e6dd'));
  f.flat(f.b.s, -podW + 0.02, -podD + 0.02, podW - 0.02, podD - 0.02, podTop + 0.0025, col(c, '#464d56'));
  for (const hu2 of [-0.5, 0.5]) hvac(f, hu2 * podW, (hd + podD) / 2, podTop + 0.0025, 0.09, 0.05, 0.04);
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * (podW * 0.65), podTop + 0.0025, (hd + podD) * 0.45, 0.026, 0.032, col(c, '#c4c8cb'), 8, 0.026, col(c, '#4c535b'));
  });
  beaconAt(c, 0, -hd + 0.02, top + hb + 0.01, 0.07);
}

/* ------------------------------------------------------------------------------------------ */
/* 7-12: green terraces, cross-braced, brick & timber, twin towers, obelisk, streamline          */
/* ------------------------------------------------------------------------------------------ */

/** Water basin with stone coping (coping is four thin boxes so the water surface is never covered). */
function pool(c: C, u0: number, v0: number, u1: number, v1: number, y: number, waterHex = '#5aa8c4'): void {
  const { f } = c;
  const th = 0.012;
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.012, col(c, waterHex));
  const stone = col(c, '#d8d2c2');
  f.rbox(f.b.s, u0 - th, v0 - th, u1 + th, v0, y, 0.02, stone);
  f.rbox(f.b.s, u0 - th, v1, u1 + th, v1 + th, y, 0.02, stone);
  f.rbox(f.b.s, u0 - th, v0, u0, v1, y, 0.02, stone);
  f.rbox(f.b.s, u1, v0, u1 + th, v1, y, 0.02, stone);
}

/** 7. Green-terraced office: five stacked floor plates stepping back toward the street, each with a planted roof garden. */
function buildGreenTerracedOffice(lot: Lot): void {
  const c = mk(lot, 131);
  const { f, hu, hv } = c;
  const hw = Math.min(c.R * 1.05, hu - 0.12), D = Math.min(c.R * 1.1, hv - 0.14);
  plaza(c, [-hw, -D, hw, D], '#c6c4b6');
  const steps = 5;
  const fl = Math.max(2, Math.round(c.k * 2.4));
  let y = Y0;
  let prevFront = D;
  let prevHw = hw;
  for (let i = 0; i < steps; i++) {
    const front = -D + 2 * D * (1 - 0.17 * i);
    const hwi = hw * (1 - 0.025 * i);
    if (i > 0 && prevFront - front > 0.1) {
      gardenRoof(c, -prevHw + 0.02, front + 0.012, prevHw - 0.02, prevFront - 0.012, y);
      detail(f, () => {
        const nt = Math.max(2, Math.floor(prevHw / 0.16));
        for (let k = 0; k < nt; k++) {
          const tu = -prevHw + 0.07 + (k / (nt - 1)) * (2 * prevHw - 0.14);
          f.tree(tu, (front + prevFront) / 2, 0.34, (k * 0.31 + i * 0.17) % 1, k % 3 === 0, y + 0.008);
        }
      });
    }
    y = shaft(c, () => rect(0, (-D + front) / 2, hwi, (front + D) / 2), y, fl * 0.1, '#ebe8de', '#5c9aa6', { seed: 40 + i * 5, top: '#f4f2ea', tint: WARM_LIT });
    prevFront = front;
    prevHw = hwi;
  }
  roofPlant(c, -prevHw, -D, prevHw, prevFront, y, { par: '#f6f4ec', units: 2 });
  lobby(c, D, 0.12, Y0, 0.1, '#6b8f4c');
}

/** 8. Cross-braced tower: a slender glass shaft wrapped in giant steel X-braces, one pair per four floors. */
function buildCrossBracedTower(lot: Lot): void {
  const c = mk(lot, 137);
  const { f, hu } = c;
  const hw = Math.min(c.R * 0.74, hu - 0.14), hd = hw * 0.95;
  plaza(c, [-hw * 1.3, -hd * 1.3, hw * 1.3, hd * 1.3], '#c3c4c0');
  const pw = Math.min(hw * 1.4, c.hu - 0.06), pd = Math.min(hd * 1.4, c.hv - 0.06);
  const podTop = shaft(c, () => rect(0, 0, pw, pd), Y0, 0.2, '#d4d9dd', '#4a7d9c', { seed: 6 });
  lobby(c, pd, 0.12, Y0 + 0.002, 0.14, '#6a737c');
  const G = 4;
  const per = Math.max(3, Math.round(floorsOf(c, 16, 12) / G));
  const gH = per * 0.1;
  const H = gH * G;
  const top = shaft(c, () => rect(0, 0, hw, hd), podTop, H, '#dde1e4', '#3f7396', { seed: 15, top: '#e8ebed' });
  const steel = col(c, '#5c6670');
  const ring = rect(0, 0, hw, hd);
  for (let i = 0; i < 4; i++) {
    const a = ring[i], b = ring[(i + 1) % 4];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez);
    const nrm: [number, number] = [-ez / len, ex / len];
    const at = (s: number, yy: number): V3 => [a[0] + ex * s, yy, a[1] + ez * s];
    for (let g = 0; g < G; g++) {
      const y0 = podTop + g * gH + 0.012, y1 = podTop + (g + 1) * gH - 0.012;
      stripOn(f, f.b.m, at(0.03, y0), at(0.97, y1), nrm, 0.0075, 0.011, steel);
      stripOn(f, f.b.m, at(0.97, y0), at(0.03, y1), nrm, 0.0075, 0.011, steel);
    }
    for (let g = 0; g <= G; g++) {
      const yy = podTop + g * gH + (g === G ? -0.01 : 0.002);
      stripOn(f, f.b.m, at(0.0, yy + 0.005), at(1.0, yy + 0.005), nrm, 0.0085, 0.011, steel);
    }
  }
  roofPlant(c, -hw, -hd, hw, hd, top, { par: '#e9ece8', units: 2 });
  f.cyl(f.b.m, 0, top, 0, 0.006, 0.17, col(c, '#d8dcdf'), 5, 0.003);
  beaconAt(c, 0, 0, top + 0.17, 0.02);
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * (hw * 0.6), Y0, pd + 0.085, 0.007, 0.03, col(c, '#5c646d'), 6);
  });
}

/** 9. Brick-and-timber creative office: a converted brick loft with a timber-clad attic floor, boiler chimney and beer-garden yard. */
function buildBrickTimberCreative(lot: Lot): void {
  const c = mk(lot, 139);
  const { f, hu, hv } = c;
  const w = Math.min(hu * 0.8, 0.78), d = Math.min(hv * 0.46, 0.4);
  ground(c, '#b9ab94');
  const n = floorsOf(c, 4, 3);
  const brick = col(c, '#a85a44');
  const roofY = windowedBlock(f, -w, -d, w, d, Y0, n, {
    wall: brick, trim: col(c, '#d9cdb4'), roof: col(c, '#6f6b66'), win: col(c, '#3a4a58'), bayW: 0.17, wFrac: 0.74, winH: 0.07,
    piers: true, lit: c.on ? lot.lit : 0, boarded: c.boarded, office: true, clutter: false, cornice: true,
  }, c.seed);
  // timber-clad attic floor under a standing-seam gable
  const tw = w * 0.86, td = d * 0.8;
  const timber = col(c, '#b98b58');
  f.rbox(f.b.s, -tw, -td, tw, td, roofY, 0.12, timber, { top: col(c, '#8d6a44') });
  windowsAround(f, -tw, -td, tw, td, [roofY + 0.034], c.seed + 3, { lit: c.on ? lot.lit : 0, winH: 0.06, col: col(c, '#3a4a58'), office: true, bays: Math.round(tw * 6) });
  pitchedRoof(f, -tw, -td, tw, td, roofY + 0.12, 0.11, col(c, '#7c8790'), { kind: 'gable', overhang: 0.022, gableWall: timber, ridgeU: true, trim: col(c, '#e4dccb') });
  // tall brick boiler chimney
  f.cyl(f.b.s, w - 0.09, roofY, -d + 0.09, 0.034, 0.34, shade(brick, 0.92), 8, 0.027, col(c, '#d9cdb4'));
  f.cyl(f.b.s, w - 0.09, roofY + 0.34, -d + 0.09, 0.034, 0.014, col(c, '#d9cdb4'), 8);
  // timber pergola with festoon lights, tables and bike hoops in the yard
  const py0 = d + 0.08, py1 = Math.min(hv - 0.1, d + 0.3);
  if (py1 - py0 > 0.08) {
    const pu0 = -w * 0.5, pu1 = w * 0.55;
    for (const pu of [pu0, pu1]) for (const pv of [py0, py1]) f.box(f.b.s, pu, Y0, pv, 0.016, 0.12, 0.016, timber);
    f.rbox(f.b.s, pu0 - 0.01, py0 - 0.01, pu1 + 0.01, py0 + 0.006, Y0 + 0.12, 0.012, timber);
    f.rbox(f.b.s, pu0 - 0.01, py1 - 0.006, pu1 + 0.01, py1 + 0.01, Y0 + 0.12, 0.012, timber);
    if (c.on) for (let i = 0; i < 4; i++) f.box(f.b.e, pu0 + ((i + 0.5) / 4) * (pu1 - pu0), Y0 + 0.108, (py0 + py1) / 2, 0.016, 0.014, 0.016, rgb('#ffe4a0'), { e: ACCENT });
    detail(f, () => {
      for (const tu of [pu0 * 0.6, pu1 * 0.55]) f.box(f.b.s, tu, Y0, (py0 + py1) / 2, 0.1, 0.03, 0.045, col(c, '#8a6240'));
      for (let i = 0; i < 3; i++) f.box(f.b.m, -w + 0.06 + i * 0.03, Y0, d + 0.04, 0.012, 0.03, 0.03, col(c, '#4c535b'));
    });
  }
  if (!c.boarded) {
    lampPost(f, -w + 0.04, hv - 0.06, Y0, 0.09, c.on);
    f.tree(w - 0.08, hv - 0.12, 0.55, 0.3, false, Y0);
  }
}

/** 10. Bridge-linked twin towers: two glass slabs of different heights joined by lit sky-bridges, on a shared podium. */
function buildBridgeTwinTowers(lot: Lot): void {
  const c = mk(lot, 149);
  const { f } = c;
  const hwT = c.R * 0.4, hdT = hwT * 1.25, off = c.R * 0.64;
  plaza(c, [-off - hwT, -hdT, off + hwT, hdT], '#c4c7c8');
  const pu = Math.min(off + hwT + 0.04, c.hu - 0.04), pv = Math.min(hdT + 0.05, c.hv - 0.05);
  const podTop = shaft(c, () => rect(0, 0, pu, pv), Y0, 0.2, '#d6dbde', '#4a7f9f', { seed: 8 });
  lobby(c, pv, 0.14, Y0 + 0.002, 0.14, '#7d8790');
  const nA = floorsOf(c, 13, 9), nB = nA + 3;
  const topA = shaft(c, () => rect(-off, 0, hwT, hdT), podTop, nA * 0.1, '#dfe3e6', '#4e8cb0', { seed: 21, top: '#e9ecee' });
  const topB = shaft(c, () => rect(off, 0, hwT, hdT), podTop, nB * 0.1, '#dfe3e6', '#4a85a8', { seed: 33, top: '#e9ecee' });
  const x0 = -off + hwT - 0.012, x1 = off - hwT + 0.012;
  for (const lvl of [Math.max(3, Math.round(nA * 0.45)), nA - 1]) {
    const by = podTop + lvl * 0.1;
    f.rbox(f.b.g, x0, -hdT * 0.5, x1, hdT * 0.5, by, 0.092, glassOf(c, '#6aa6c4', WARM_LIT), { e: c.on ? GLOW : 0 });
    f.rbox(f.b.m, x0 - 0.006, -hdT * 0.56, x1 + 0.006, hdT * 0.56, by - 0.012, 0.014, col(c, '#e3e7ea'));
    f.rbox(f.b.m, x0 - 0.006, -hdT * 0.56, x1 + 0.006, hdT * 0.56, by + 0.092, 0.012, col(c, '#e3e7ea'));
  }
  roofPlant(c, -off - hwT, -hdT, -off + hwT, hdT, topA, { par: '#eef0f0', units: 1, plantH: 0.05 });
  // helipad on the taller tower
  f.cyl(f.b.s, off, topB, 0, hwT * 0.86, 0.012, col(c, '#58636d'), 16, hwT * 0.86, col(c, '#69747e'));
  f.cyl(f.b.s, off, topB + 0.012, 0, hwT * 0.62, 0.004, col(c, '#f2efe6'), 16);
  f.box(f.b.s, off, topB + 0.016, 0, hwT * 0.36, 0.004, hwT * 0.1, col(c, '#d63a30'));
  beaconAt(c, -off, 0, topA + 0.05, 0.08);
  if (c.on) for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) f.box(f.b.e, off + du * hwT * 0.9, topB + 0.012, dv * hwT * 0.9, 0.012, 0.01, 0.012, rgb('#ffd27a'), { e: ACCENT });
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * (pu * 0.6), Y0, pv + 0.085, 0.007, 0.03, col(c, '#5c646d'), 6);
  });
}

/** 11. Tapered obelisk: a stone-clad office shaft narrowing to a pyramidion, standing in a reflecting-pool forecourt. */
function buildTaperedObelisk(lot: Lot): void {
  const c = mk(lot, 151);
  const { f } = c;
  const hw0 = Math.min(c.R * 0.6, c.a - 0.2), hw1 = hw0 * 0.44;
  plaza(c, [-hw0 * 1.5, -hw0 * 1.5, hw0 * 1.5, hw0 * 1.5], '#cfc8b6');
  for (let i = 0; i < 3; i++) {
    const s = Math.min(hw0 * (1.9 - i * 0.28), c.a - 0.05);
    f.rbox(f.b.s, -s, -s, s, s, Y0 + i * 0.016, 0.016, col(c, i % 2 ? '#e2dac8' : '#d6cdb7'), { top: col(c, '#e8e1d0') });
  }
  const y0 = Y0 + 0.048;
  const n = floorsOf(c, 17, 12);
  const H = n * 0.1;
  const top = shaft(c, (t) => { const h = hw0 + (hw1 - hw0) * t; return rect(0, 0, h, h); }, y0, H, '#ddd5c2', '#46596a', { masonry: true, tint: WARM_LIT, seed: 17, top: '#e6dfcf' });
  const apex = 0.2;
  const stone = col(c, '#e8e1d1');
  const P0: V3 = [-hw1, top, -hw1], P1: V3 = [hw1, top, -hw1], P2: V3 = [hw1, top, hw1], P3: V3 = [-hw1, top, hw1];
  const A: V3 = [0, top + apex, 0];
  oq(f, f.b.s, [P3, P2, A], [0, 1, 1], stone);
  oq(f, f.b.s, [P2, P1, A], [1, 1, 0], shade(stone, 0.92));
  oq(f, f.b.s, [P1, P0, A], [0, 1, -1], shade(stone, 0.84));
  oq(f, f.b.s, [P0, P3, A], [-1, 1, 0], shade(stone, 0.9));
  if (c.on) f.cyl(f.b.e, 0, top + apex - 0.02, 0, 0.012, 0.05, rgb('#ffe9a8'), 6, 0.004, undefined, ACCENT);
  else f.cyl(f.b.m, 0, top + apex - 0.02, 0, 0.012, 0.05, col(c, '#cdb26a'), 6, 0.004);
  // twin reflecting pools flanking the approach + lobby canopy
  lobby(c, hw0 * 1.15, 0.1, Y0 + 0.048, 0.11, '#cfc8b6');
  const px = Math.min(hw0 * 1.2, c.hu - 0.18);
  if (c.hv - hw0 * 1.5 > 0.2) {
    for (const s of [-1, 1]) pool(c, s * px - 0.05, hw0 * 1.1, s * px + 0.05, c.hv - 0.14, Y0, '#62b0cc');
  }
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.15, Y0 + 0.048, hw0 * 1.28, 0.008, 0.034, col(c, '#9a9382'), 6);
  });
}

/** Rounded-end ring: a stadium outline (decreasing-theta winding), `n` segments per cap. */
function stadium(cu: number, cv: number, hw: number, hd: number, rx: number, n = 4): Pt2[] {
  const pts: Pt2[] = [];
  for (let i = 0; i <= n; i++) {
    const ang = Math.PI / 2 - (i / n) * Math.PI;
    pts.push([cu + (hw - rx) + rx * Math.cos(ang), cv + hd * Math.sin(ang)]);
  }
  for (let i = 0; i <= n; i++) {
    const ang = -Math.PI / 2 - (i / n) * Math.PI;
    pts.push([cu - (hw - rx) + rx * Math.cos(ang), cv + hd * Math.sin(ang)]);
  }
  return pts;
}

/** 12. Streamline Moderne office: cream rounded-end block with horizontal speed-line bands and a neon pylon. */
function buildStreamlineOffice(lot: Lot): void {
  const c = mk(lot, 157);
  const { f, hu, hv } = c;
  const hw = Math.min(hu * 0.84, 0.84), hd = Math.min(hv * 0.42, 0.36);
  plaza(c, [-hw, -hd, hw, hd], '#c9c2b2');
  const n = floorsOf(c, 6, 4);
  const H = n * 0.1;
  const top = shaft(c, () => stadium(0, 0, hw, hd, hd, 4), Y0, H, '#e2d6bb', '#35566e', { masonry: true, tint: WARM_LIT, seed: 19, top: '#cfc5ae' });
  const upper = shaft(c, () => stadium(0, 0, hw * 0.6, hd * 0.66, hd * 0.66, 4), top, 0.2, '#e2d6bb', '#35566e', { masonry: true, tint: WARM_LIT, seed: 31, top: '#cfc5ae' });
  // navy speed-line stripes along the straight run
  const sl = hw - hd;
  for (const k of [1, Math.round(n * 0.33), Math.round(n * 0.66), n - 1]) {
    const sy = Y0 + k * 0.1 + 0.004;
    f.rbox(f.b.s, -sl, hd + 0.002, sl, hd + 0.012, sy, 0.024, col(c, '#233f60'));
    f.rbox(f.b.s, -sl, -hd - 0.012, sl, -hd - 0.002, sy, 0.024, col(c, '#233f60'));
  }
  // stacked-disc entrance canopy
  f.cyl(f.b.s, 0, Y0 + 0.11, hd + 0.06, 0.11, 0.012, col(c, '#f5f0e4'), 12);
  f.cyl(f.b.s, 0, Y0 + 0.122, hd + 0.06, 0.08, 0.01, col(c, '#e9e2d2'), 12);
  f.cyl(f.b.m, hu * 0.0 + 0.07, Y0, hd + 0.1, 0.006, 0.11, col(c, '#8d949a'), 5);
  f.cyl(f.b.m, -0.07, Y0, hd + 0.1, 0.006, 0.11, col(c, '#8d949a'), 5);
  roofPlant(c, -hw * 0.5, -hd * 0.5, hw * 0.5, hd * 0.5, upper, { par: '#f6f1e5', units: 2, noParapet: true });
  // vertical architectural pylon light stripe standing at the +u end
  const sx = hw + 0.035;
  f.rbox(f.b.s, sx - 0.012, -0.014, sx + 0.012, 0.014, Y0, H + 0.04, col(c, '#f5f0e4'));
  if (c.on) f.rbox(f.b.e, sx - 0.0045, 0.014, sx + 0.0045, 0.0205, Y0 + 0.12, H - 0.16, rgb('#ff6a4a'), { e: 2.7 });
  flagPole(f, -hw * 0.5, hd - 0.04, top, 0.12, col(c, '#2d4a6c'));
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.12, Y0, hd + 0.12, 0.007, 0.03, col(c, '#8d949a'), 6);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 13-19: cantilever, atrium courtyard, sail crown, double skin, solar fins, ziggurat, lantern    */
/* ------------------------------------------------------------------------------------------ */

/** 13. Cantilevered box tower: a slim core carrying two glass boxes that jut out in opposite directions on steel props. */
function buildCantileverBoxTower(lot: Lot): void {
  const c = mk(lot, 163);
  const { f } = c;
  const R = c.R;
  const hwc = R * 0.5, hdc = R * 0.6, ext = Math.min(R * 0.72, c.hu - hwc - 0.1);
  plaza(c, [-hwc - ext, -hdc, hwc + ext, hdc], '#c5c6c2');
  const n = floorsOf(c, 14, 10);
  const top = shaft(c, () => rect(0, 0, hwc, hdc), Y0, n * 0.1, '#dfe2e4', '#4a86ab', { seed: 7, top: '#eceeef' });
  const hdb = hdc + 0.04;
  const yA = Y0 + 0.2, yB = Y0 + 0.6;
  shaft(c, () => rect((-hwc * 0.3 + hwc + ext) / 2, 0, (hwc + ext + hwc * 0.3) / 2, hdb), yA, 0.3, '#cfd5d9', '#5d9bbd', { seed: 12, top: '#e9ecee' });
  shaft(c, () => rect((-hwc - ext + hwc * 0.3) / 2, 0, (hwc * 0.3 + hwc + ext) / 2, hdb), yB, 0.3, '#cfd5d9', '#5d9bbd', { seed: 24, top: '#e9ecee' });
  const steel = col(c, '#6c7680');
  for (const sv of [-hdc, hdc]) {
    emitStrut(f, f.b.m, [hwc, yA - 0.17, sv], [hwc + ext - 0.03, yA, sv], 0.007, steel);
    emitStrut(f, f.b.m, [-hwc, yB - 0.17, sv], [-hwc - ext + 0.03, yB, sv], 0.007, steel);
  }
  roofPlant(c, -hwc, -hdc, hwc, hdc, top, { par: '#eceeef', units: 1 });
  beaconAt(c, hwc * 0.5, -hdc * 0.5, top + 0.04, 0.06);
  lobby(c, hdc, 0.1, Y0 + 0.002, 0.1, '#7d8790');
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.14, Y0, hdc + 0.09, 0.007, 0.03, steel, 6);
  });
}

/** 14. Atrium courtyard office: four wings round a glass-vaulted atrium, the side wings a few floors lower. */
function buildAtriumCourtyardOffice(lot: Lot): void {
  const c = mk(lot, 167);
  const { f } = c;
  const hw = Math.min(c.R * 1.12, c.hu - 0.1), hd = Math.min(c.R * 1.06, c.hv - 0.1);
  const t = Math.max(0.13, c.R * 0.36);
  plaza(c, [-hw, -hd, hw, hd], '#c9c5b6');
  const n = floorsOf(c, 9, 6);
  const nSide = Math.max(3, n - 2);
  const topN = shaft(c, () => rect(0, hd - t / 2, hw, t / 2), Y0, n * 0.1, '#e6e0d2', '#5d8aa5', { seed: 3, top: '#efeadc', tint: WARM_LIT });
  shaft(c, () => rect(0, -hd + t / 2, hw, t / 2), Y0, n * 0.1, '#e6e0d2', '#5d8aa5', { seed: 9, top: '#efeadc', tint: WARM_LIT });
  const topE = shaft(c, () => rect(hw - t / 2, 0, t / 2, hd - t), Y0, nSide * 0.1, '#e6e0d2', '#5d8aa5', { seed: 15, top: '#efeadc', tint: WARM_LIT });
  shaft(c, () => rect(-hw + t / 2, 0, t / 2, hd - t), Y0, nSide * 0.1, '#e6e0d2', '#5d8aa5', { seed: 21, top: '#efeadc', tint: WARM_LIT });
  // glass barrel vault over the atrium
  f.barrelV(f.b.g, -hw + t, hw - t, -hd + t, hd - t, topE, 0.09, glassOf(c, '#9cc8dc', WARM_LIT), 8, c.on ? GLOW : 0, col(c, '#d5dade'));
  for (const sv of [-1, 0, 1]) f.rbox(f.b.m, -hw + t, sv * (hd - t) - 0.005, hw - t, sv * (hd - t) + 0.005, topE - 0.002, 0.004, col(c, '#e6eaec'));
  roofPlant(c, -hw * 0.8, hd - t, hw * 0.8, hd, topN, { par: '#f3efe3', units: 2, plantH: 0.04 });
  lobby(c, hd, 0.12, Y0 + 0.002, 0.1, '#8d8a80');
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.16, Y0, hd + 0.09, 0.007, 0.03, col(c, '#7a8288'), 6);
  });
}

/** 15. Sail-crown tower: a stadium-plan glass tower topped by a curved white sail fin with an LED edge. */
function buildSailCrownTower(lot: Lot): void {
  const c = mk(lot, 173);
  const { f } = c;
  const hw = Math.min(c.R * 0.86, c.hu - 0.1), hd = Math.min(c.R * 0.58, c.hv - 0.12);
  plaza(c, [-hw, -hd * 1.2, hw, hd * 1.2], '#c4c7c9');
  const podTop = shaft(c, () => stadium(0, 0, Math.min(hw * 1.25, c.hu - 0.06), Math.min(hd * 1.5, c.hv - 0.06), Math.min(hd * 1.5, c.hv - 0.06), 4), Y0, 0.2, '#e4e8eb', '#5b9ab9', { seed: 5 });
  const n = floorsOf(c, 14, 10);
  const top = shaft(c, () => rect(0, 0, hw, hd), podTop, n * 0.1, '#e8ebee', '#3f86ad', { seed: 13, top: '#f1f3f4' });
  const N = 12, sail = 0.42, ux = hw * 0.92, tk = 0.013;
  const hs = (s: number): number => {
    const k = s < 0.35 ? Math.pow(Math.sin((s / 0.35) * Math.PI * 0.5), 0.8) : 1 - 0.82 * Math.pow((s - 0.35) / 0.65, 1.5);
    return Math.max(0.02, sail * k);
  };
  const white = col(c, '#f6f8f9');
  for (let i = 0; i < N; i++) {
    const u0 = -ux + (2 * ux * i) / N, u1 = -ux + (2 * ux * (i + 1)) / N;
    const h0 = hs(i / N), h1 = hs((i + 1) / N);
    oq(f, f.b.s, [[u0, top, tk], [u1, top, tk], [u1, top + h1, tk], [u0, top + h0, tk]], [0, 0, 1], white);
    oq(f, f.b.s, [[u0, top, -tk], [u1, top, -tk], [u1, top + h1, -tk], [u0, top + h0, -tk]], [0, 0, -1], shade(white, 0.88));
    oq(f, f.b.s, [[u0, top + h0, tk], [u1, top + h1, tk], [u1, top + h1, -tk], [u0, top + h0, -tk]], [0, 1, 0], shade(white, 1.04));
    if (c.on) oq(f, f.b.e, [[u0, top + h0 + 0.012, tk * 0.6], [u1, top + h1 + 0.012, tk * 0.6], [u1, top + h1 + 0.012, -tk * 0.6], [u0, top + h0 + 0.012, -tk * 0.6]], [0, 1, 0], rgb('#bfe6ff'), ACCENT);
  }
  oq(f, f.b.s, [[-ux, top, tk], [-ux, top, -tk], [-ux, top + hs(0), -tk], [-ux, top + hs(0), tk]], [-1, 0, 0], shade(white, 0.9));
  oq(f, f.b.s, [[ux, top, tk], [ux, top, -tk], [ux, top + hs(1), -tk], [ux, top + hs(1), tk]], [1, 0, 0], shade(white, 0.9));
  parapet(f, -hw, -hd, hw, hd, top, 0.02, 0.014, col(c, '#eef0f2'));
  f.flat(f.b.s, -hw + 0.018, -hd + 0.018, hw - 0.018, hd - 0.018, top + 0.0025, col(c, '#464d56'));
  hvac(f, -hw * 0.5, hd * 0.55, top + 0.0025, 0.09, 0.05, 0.04);
  hvac(f, hw * 0.5, hd * 0.55, top + 0.0025, 0.09, 0.05, 0.04);
  detail(f, () => {
    f.cyl(f.b.m, hw * 0.65, top + 0.0025, -hd * 0.55, 0.028, 0.034, col(c, '#c4c8cb'), 8, 0.028, col(c, '#4c535b'));
  });
  lobby(c, Math.min(hd * 1.5, c.hv - 0.06) - 0.002, 0.1, Y0, 0.12, '#8a949c');
}

/** 16. Double-skin tower: a glazed core wrapped in a ventilated outer skin of louvre blades and maintenance ledges. */
function buildDoubleSkinTower(lot: Lot): void {
  const c = mk(lot, 179);
  const { f } = c;
  const hw = Math.min(c.R * 0.84, c.hu - 0.17), hd = Math.min(c.R * 0.84, c.hv - 0.17);
  plaza(c, [-hw - 0.1, -hd - 0.1, hw + 0.1, hd + 0.1], '#c2c5c3');
  const n = floorsOf(c, 13, 9);
  const H = n * 0.1;
  // two-storey glazed podium wider than the louvred shaft
  const pw = Math.min(hw + 0.1, c.hu - 0.04), pd = Math.min(hd + 0.1, c.hv - 0.04);
  const podTop = Y0 + FLOOR_H * 2;
  f.rbox(f.b.s, -pw, -pd, pw, pd, Y0, FLOOR_H * 2, col(c, '#8e9aa2'), { top: col(c, '#c4cbd0') });
  windowsAround(f, -pw, -pd, pw, pd, rowYs(Y0 + 0.01, 2, FLOOR_H, 0.026), c.seed + 3, {
    lit: c.on ? lot.lit : 0, winH: 0.06, col: col(c, '#3f6f8a'), office: true, bays: Math.max(4, Math.round(pw * 9)), sill: col(c, '#6f7b83'),
  });
  const y0 = podTop + 0.004;
  const top = shaft(c, () => rect(0, 0, hw, hd), y0, H, '#cfd6da', '#3f7f9c', { seed: 11, top: '#e3e7e9' });
  const blade = col(c, '#7d8d96');
  const ledge = col(c, '#98a4ab');
  const bw = 0.004;
  const nu = Math.max(4, Math.round((2 * hw) / 0.075));
  const nv = Math.max(4, Math.round((2 * hd) / 0.075));
  for (let i = 0; i < nu; i++) {
    const u = -hw + 0.02 + ((2 * hw - 0.04) * (i + 0.5)) / nu;
    f.rbox(f.b.s, u - bw, hd + 0.012, u + bw, hd + 0.05, y0 + 0.03, H - 0.04, blade);
    f.rbox(f.b.s, u - bw, -hd - 0.05, u + bw, -hd - 0.012, y0 + 0.03, H - 0.04, blade);
  }
  for (let i = 0; i < nv; i++) {
    const v = -hd + 0.02 + ((2 * hd - 0.04) * (i + 0.5)) / nv;
    f.rbox(f.b.s, hw + 0.012, v - bw, hw + 0.05, v + bw, y0 + 0.03, H - 0.04, blade);
    f.rbox(f.b.s, -hw - 0.05, v - bw, -hw - 0.012, v + bw, y0 + 0.03, H - 0.04, blade);
  }
  for (let k = 1; k < Math.floor(n / 3) + 1; k++) {
    const ly = y0 + k * 0.3;
    if (ly > y0 + H - 0.05) break;
    f.rbox(f.b.s, -hw - 0.056, -hd - 0.056, hw + 0.056, hd + 0.056, ly, 0.008, ledge, { top: col(c, '#cdd5da') });
  }
  f.rbox(f.b.s, -hw - 0.056, -hd - 0.056, hw + 0.056, hd + 0.056, y0 + H - 0.012, 0.012, ledge);
  // roof: PV table and plant
  roofPlant(c, -hw, -hd, hw, hd, top, { par: '#e9eded', units: 2 });
  lobby(c, pd, 0.1, Y0, 0.1, '#9aa5ac');
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.14, Y0, pd + 0.09, 0.007, 0.03, ledge, 6);
  });
}

/** 17. Solar-fin tower: a glass slab whose street and sun sides carry a sloped photovoltaic louvre on every floor. */
function buildSolarFinTower(lot: Lot): void {
  const c = mk(lot, 181);
  const { f } = c;
  const hw = Math.min(c.R * 0.7, c.hu - 0.16), hd = Math.min(c.R * 0.62, c.hv - 0.16);
  plaza(c, [-hw - 0.08, -hd, hw + 0.08, hd + 0.08], '#c3c6c2');
  const n = floorsOf(c, 12, 8);
  const y0 = Y0;
  const top = shaft(c, () => rect(0, 0, hw, hd), y0, n * 0.1, '#d5dbdf', '#4a7ea0', { seed: 8, top: '#e6e9eb' });
  const pv = col(c, '#3d63ad');
  for (let i = 1; i < n; i++) {
    const y = y0 + i * 0.1 - 0.02;
    oq(f, f.b.m, [[-hw + 0.01, y, hd + 0.003], [hw - 0.01, y, hd + 0.003], [hw - 0.01, y + 0.03, hd + 0.062], [-hw + 0.01, y + 0.03, hd + 0.062]], [0, 1, 1], i % 2 ? pv : shade(pv, 0.93));
    oq(f, f.b.m, [[hw + 0.003, y, -hd + 0.01], [hw + 0.003, y, hd - 0.01], [hw + 0.062, y + 0.03, hd - 0.01], [hw + 0.062, y + 0.03, -hd + 0.01]], [1, 1, 0], i % 2 ? pv : shade(pv, 0.93));
  }
  parapet(f, -hw, -hd, hw, hd, top, 0.018, 0.012, col(c, '#eef0f2'));
  f.flat(f.b.s, -hw + 0.016, -hd + 0.016, hw - 0.016, hd - 0.016, top + 0.0025, col(c, '#464d56'));
  // roof PV rows on stands + small vertical wind turbine + cooling tower
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    const v = -hd * 0.55 + r * hd * 0.5;
    oq(f, f.b.m, [[-hw * 0.8, top + 0.012, v - 0.05], [hw * 0.8, top + 0.012, v - 0.05], [hw * 0.8, top + 0.052, v + 0.05], [-hw * 0.8, top + 0.052, v + 0.05]], [0, 1, 0.4], pv);
    f.rbox(f.b.s, -hw * 0.8, v - 0.05, hw * 0.8, v + 0.05, top + 0.0025, 0.012, col(c, '#b9bec2'));
  }
  f.cyl(f.b.m, hw * 0.7, top, hd * 0.8, 0.006, 0.12, col(c, '#d8dcdf'), 6);
  f.cyl(f.b.m, hw * 0.7, top + 0.04, hd * 0.8, 0.02, 0.05, col(c, '#eef0f1'), 6, 0.016);
  beaconAt(c, -hw * 0.8, hd * 0.8, top, 0.08);
  detail(f, () => {
    f.cyl(f.b.m, -hw * 0.65, top + 0.0025, hd * 0.72, 0.024, 0.032, col(c, '#c4c8cb'), 8, 0.024, col(c, '#4c535b'));
  });
  lobby(c, hd, 0.11, Y0 + 0.002, 0.1, '#7a8a94');
}

/** 18. Stepped ziggurat: five masonry terraces with planted ledges, a processional stair and a gilded pavilion crown. */
function buildSteppedZiggurat(lot: Lot): void {
  const c = mk(lot, 191);
  const { f } = c;
  const S = Math.min(c.a - 0.08, c.R * 1.3);
  plaza(c, [-S, -S, S, S], '#cdc3a8');
  const T = 5;
  const tf = Math.max(2, Math.round(c.k * 2));
  let y = Y0;
  const s = (i: number): number => S * (1 - 0.17 * i);
  for (let i = 0; i < T; i++) {
    const fl = i === 0 ? tf + 1 : tf;
    const next = winBox(c, -s(i), -s(i), s(i), s(i), y, fl, i % 2 ? '#dccfaa' : '#d3c39b', '#4a5a66', { roofHex: '#b8a982', winH: 0.04, bays: Math.max(6, Math.round(s(i) * 15)), seed: 60 + i, sill: '#9c8d68' });
    if (i < T - 1) {
      const d = s(i) - s(i + 1);
      if (d > 0.07) {
        gardenRoof(c, -s(i) + 0.016, s(i + 1) + 0.014, -s(i) + 0.016 + (s(i) * 2 - 0.14) * 0.4, s(i) - 0.016, next);
        gardenRoof(c, s(i) - 0.016 - (s(i) * 2 - 0.14) * 0.4, s(i + 1) + 0.014, s(i) - 0.016, s(i) - 0.016, next);
        // processional stair between the two planted ledges
        const dd = (s(i) - s(i + 1) - 0.03) / 4;
        const th = (fl + 0) * FLOOR_H * 0.5;
        for (let j = 0; j < 4; j++) {
          const vv = s(i + 1) + 0.015 + j * dd;
          f.rbox(f.b.s, -0.05, vv, 0.05, vv + dd, next - 0.02, Math.max(0.01, th * (1 - (j + 0.5) / 4)) * 0.4 + 0.012, col(c, '#e6dcc0'));
        }
      }
    }
    y = next;
  }
  // gilded pavilion crown
  const ps = s(T - 1) * 0.5;
  for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.cyl(f.b.s, pu * ps * 0.78, y, pv * ps * 0.78, 0.014, 0.1, col(c, '#efe6cd'), 8);
  f.rbox(f.b.s, -ps, -ps, ps, ps, y + 0.1, 0.016, col(c, '#d2a63c'), { top: col(c, '#e6c360') });
  if (c.on) f.cyl(f.b.e, 0, y + 0.116, 0, 0.022, 0.05, rgb('#ffdc8a'), 6, 0.006, undefined, ACCENT);
  else f.cyl(f.b.m, 0, y + 0.116, 0, 0.022, 0.05, col(c, '#d2a63c'), 6, 0.006);
  lobby(c, s(0), 0.1, Y0, 0.1, '#8a7a55');
  detail(f, () => {
    for (const sg of [-1, 1]) f.cyl(f.b.m, sg * 0.14, Y0, s(0) + 0.09, 0.007, 0.032, col(c, '#8a7a55'), 6);
  });
}

/** 19. Glass lantern tower: an octagonal tower crowned by a three-floor glass lantern edged in steady LED strips. */
function buildGlassLanternTower(lot: Lot): void {
  const c = mk(lot, 193);
  const { f } = c;
  const w = Math.min(c.R * 0.8, c.a - 0.1);
  plaza(c, [-w * 1.25, -w * 1.25, w * 1.25, w * 1.25], '#c6c8c4');
  const cut = w * 0.34;
  const ring: Pt2[] = [[w, w - cut], [w, -w + cut], [w - cut, -w], [-w + cut, -w], [-w, -w + cut], [-w, w - cut], [-w + cut, w], [w - cut, w]];
  const podW = Math.min(w * 1.3, c.a - 0.05);
  const podTop = shaft(c, () => rect(0, 0, podW, podW), Y0, 0.2, '#d9dde0', '#5a8fae', { seed: 4 });
  const n = floorsOf(c, 12, 8);
  const top = shaft(c, () => ring, podTop, n * 0.1, '#dfe3e6', '#4a86a6', { seed: 18, top: '#e9ecee' });
  const lw = w * 0.66, lh = 0.3;
  f.rbox(f.b.g, -lw, -lw, lw, lw, top, lh, glassOf(c, '#5f93ad', COOL_LIT), { e: c.on ? 0.2 : 0 });
  const led = c.on ? rgb('#d6f1ff') : col(c, '#aab4bb');
  const bat = c.on ? f.b.e : f.b.m;
  const e = c.on ? ACCENT : 0;
  const mull = col(c, '#3a4650');
  for (const [pu, pv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.rbox(f.b.m, pu * lw - 0.007 + (pu > 0 ? 0.004 : -0.004), pv * lw - 0.007 + (pv > 0 ? 0.004 : -0.004), pu * lw + 0.007 + (pu > 0 ? 0.004 : -0.004), pv * lw + 0.007 + (pv > 0 ? 0.004 : -0.004), top, lh + 0.01, mull);
  for (const k of [0.5]) f.rbox(f.b.m, -lw - 0.003, -lw - 0.003, lw + 0.003, lw + 0.003, top + k * lh, 0.007, mull);
  f.rbox(bat, -lw - 0.003, -lw - 0.003, lw + 0.003, lw + 0.003, top + 0.002, 0.004, led, { e });
  // second steady LED ring under the cap so the lantern crown still reads when its glass faces drop out late at night
  f.rbox(bat, -lw - 0.003, -lw - 0.003, lw + 0.003, lw + 0.003, top + lh - 0.014, 0.004, led, { e });
  f.rbox(f.b.m, -lw - 0.012, -lw - 0.012, lw + 0.012, lw + 0.012, top + lh + 0.004, 0.012, col(c, '#e4e8ea'));
  f.cyl(f.b.m, 0, top + lh + 0.016, 0, 0.005, 0.1, col(c, '#d0d5d9'), 5, 0.003);
  beaconAt(c, 0, 0, top + lh + 0.116, 0.02);
  lobby(c, podW, 0.12, Y0 + 0.002, 0.14, '#7d8790');
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.16, Y0, podW + 0.09, 0.007, 0.032, col(c, '#7d8790'), 6);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 20-25: postmodern gable, stacked drums, mass timber, needle, containers, pinwheel               */
/* ------------------------------------------------------------------------------------------ */

/** 20. Postmodern gabled-top tower: rose granite shaft with punched windows, a classical portico and a copper-green gable crown. */
function buildPostmodernGabledTower(lot: Lot): void {
  const c = mk(lot, 197);
  const { f } = c;
  const w = Math.min(c.hu * 0.62, 0.52), d = Math.min(c.hv * 0.5, 0.42);
  plaza(c, [-w - 0.1, -d, w + 0.1, d + 0.12], '#cdbfb2');
  const n = floorsOf(c, 10, 7);
  const rose = '#d9a898';
  const roofY = windowedBlock(c.f, -w, -d, w, d, Y0, n, {
    wall: col(c, rose), trim: col(c, '#f1e3d2'), roof: col(c, '#9a8478'), win: col(c, '#3a4a58'), bayW: 0.13, wFrac: 0.5, winH: 0.055,
    lit: c.on ? lot.lit : 0, boarded: c.boarded, office: true, clutter: false, cornice: true, entrance: false,
  }, c.seed);
  pitchedRoof(f, -w, -d, w, d, roofY, 0.3, col(c, '#5f9488'), { kind: 'gable', ridgeU: false, overhang: 0.022, gableWall: col(c, rose), trim: col(c, '#f1e3d2') });
  f.box(f.b.g, 0, roofY + 0.07, d + 0.004, 0.07, 0.07, 0.006, glassOf(c, '#6b8fa4', WARM_LIT), { e: c.on ? GLOW : 0 });
  // classical portico: four columns under an entablature and pediment block
  const pz = d + 0.06;
  f.rbox(f.b.s, -0.2, d, 0.2, d + 0.11, Y0, 0.012, col(c, '#e8dccb'));
  for (const cu of [-0.15, -0.05, 0.05, 0.15]) f.cyl(f.b.s, cu, Y0 + 0.012, pz, 0.014, 0.2, col(c, '#f1e3d2'), 8, 0.012, col(c, '#e4d6c3'));
  f.rbox(f.b.s, -0.2, d, 0.2, d + 0.11, Y0 + 0.212, 0.02, col(c, '#f1e3d2'), { top: col(c, '#d6c6b4') });
  f.face(f.b.g, 0, d, 0, 1, -0.11, 0.11, Y0 + 0.012, Y0 + 0.2, glassOf(c, '#46657a', WARM_LIT), c.on ? GLOW : 0, 0.008);
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.23, Y0, d + 0.13, 0.007, 0.032, col(c, '#8a7a68'), 6);
    hvac(f, -w * 0.45, -d * 0.45, roofY + 0.04, 0.08, 0.05, 0.035);
  });
}

/** 21. Stacked-drum tower: five round floor drums, each a different size and shifted off-centre, divided by white slab rims. */
function buildStackedDrumTower(lot: Lot): void {
  const c = mk(lot, 199);
  const { f } = c;
  const R = c.R;
  plaza(c, [-R, -R, R, R], '#c5c8c6');
  const radii = [0.95, 0.78, 0.88, 0.68, 0.56];
  const offs = [0, 0.22, -0.18, 0.16, -0.08];
  const per = Math.max(2, Math.round(c.k * 2.6));
  let y = Y0;
  for (let i = 0; i < radii.length; i++) {
    const r = R * radii[i], cu = R * offs[i];
    y = shaft(c, () => regularRing(14, r, r, 0, cu, 0), y, per * 0.1, i % 2 ? '#e6e9ec' : '#d8dde1', i % 2 ? '#4f8cae' : '#5b97b6', { seed: 10 + i * 9, top: '#eef0f1' });
    if (i < radii.length - 1) {
      f.cyl(f.b.s, cu, y, 0, r + 0.018, 0.012, col(c, '#f4f5f4'), 14);
      y += 0.012;
    }
  }
  roofPlant(c, R * offs[4] - 0.14, -0.14, R * offs[4] + 0.14, 0.14, y, { noParapet: true, units: 1, plantH: 0.04 });
  beaconAt(c, R * offs[4], 0, y + 0.04, 0.07);
  lobby(c, R * radii[0], 0.11, Y0 + 0.002, 0.11, '#8d969e');
  detail(f, () => {
    f.cyl(f.b.m, R * offs[4] + 0.06, y, -0.04, 0.022, 0.028, col(c, '#b4bac0'), 8, 0.022, col(c, '#4c535b'));
  });
}

/** 22. Mass-timber mid-rise: glulam grid, CLT slab edges, stepped balconies and a planted, PV-topped roof. */
function buildMassTimberMidrise(lot: Lot): void {
  const c = mk(lot, 211);
  const { f } = c;
  const w = Math.min(c.hu * 0.72, 0.66), d = Math.min(c.hv * 0.42, 0.38);
  plaza(c, [-w, -d, w, d], '#c9c1ad');
  const n = floorsOf(c, 8, 6);
  const roofY = winBox(c, -w, -d, w, d, Y0, n, '#d2ac78', '#374752', { roofHex: '#8c7d62', winH: 0.062, bays: Math.max(5, Math.round(w * 9)), seed: 71 });
  const glulam = col(c, '#a47a48');
  const edge = col(c, '#ead3a8');
  const cols = Math.max(5, Math.round(w * 9));
  for (let i = 0; i <= cols; i++) {
    const u = -w + (2 * w * i) / cols;
    f.rbox(f.b.s, u - 0.006, d + 0.002, u + 0.006, d + 0.014, Y0 + 0.004, n * FLOOR_H, glulam);
    f.rbox(f.b.s, u - 0.006, -d - 0.014, u + 0.006, -d - 0.002, Y0 + 0.004, n * FLOOR_H, glulam);
  }
  for (let k = 1; k <= n; k++) {
    f.rbox(f.b.s, -w - 0.013, -d - 0.006, w + 0.013, d + 0.006, Y0 + k * FLOOR_H - 0.012, 0.012, edge);
  }
  for (let k = 2; k < n; k += 2) {
    const bu = (k % 4 === 0 ? -1 : 1) * w * 0.4;
    f.rbox(f.b.s, bu - w * 0.28, d + 0.014, bu + w * 0.28, d + 0.07, Y0 + k * FLOOR_H - 0.012, 0.012, edge, { top: col(c, '#d9b98a') });
    detail(f, () => f.rbox(f.b.m, bu - w * 0.28, d + 0.066, bu + w * 0.28, d + 0.07, Y0 + k * FLOOR_H, 0.03, col(c, '#7a8288')));
  }
  gardenRoof(c, -w + 0.02, -d + 0.02, w * 0.1, d - 0.02, roofY);
  const pv = col(c, '#3d63ad');
  for (let r = 0; r < 2; r++) {
    const v = -d * 0.5 + r * d * 0.9;
    oq(f, f.b.m, [[w * 0.25, roofY + 0.012, v - 0.04], [w * 0.88, roofY + 0.012, v - 0.04], [w * 0.88, roofY + 0.05, v + 0.04], [w * 0.25, roofY + 0.05, v + 0.04]], [0, 1, 0.4], pv);
    f.rbox(f.b.s, w * 0.25, v - 0.04, w * 0.88, v + 0.04, roofY, 0.012, col(c, '#b9bec2'));
  }
  lobby(c, d, 0.1, Y0 + 0.002, 0.1, '#8a6a44');
}

/** 23. Needle tower with observation pod: a slim concrete shaft carrying a glazed saucer and spire above a low office wing. */
function buildNeedleObservationTower(lot: Lot): void {
  const c = mk(lot, 223);
  const { f } = c;
  const a = c.a;
  plaza(c, [-a * 0.7, -a * 0.8, a * 0.7, a * 0.2], '#c7c4ba');
  const wingTop = shaft(c, () => rect(0, -a * 0.42, a * 0.62, a * 0.28), Y0, 0.3, '#d8d8d2', '#4c7692', { seed: 5, top: '#e6e6e0' });
  roofPlant(c, -a * 0.62, -a * 0.7, a * 0.62, -a * 0.14, wingTop, { par: '#efefe9', units: 2 });
  const H = 1.25 + 0.15 * c.k;
  f.cyl(f.b.s, 0, Y0, a * 0.1, a * 0.3, 0.05, col(c, '#d4d1c6'), 12, a * 0.25);
  f.cyl(f.b.s, 0, Y0 + 0.05, a * 0.1, 0.085, H, col(c, '#dcd9ce'), 10, 0.06);
  const yp = Y0 + H * 0.82;
  const cv = a * 0.1;
  f.cyl(f.b.s, 0, yp, cv, 0.07, 0.045, col(c, '#eceae2'), 16, 0.2);
  f.cyl(f.b.g, 0, yp + 0.045, cv, 0.2, 0.05, glassOf(c, '#7fb3cc', WARM_LIT), 16, 0.2, undefined, c.on ? GLOW : 0);
  if (c.on) f.cyl(f.b.e, 0, yp + 0.043, cv, 0.205, 0.006, rgb('#fff0c8'), 16, 0.205, undefined, ACCENT);
  else f.cyl(f.b.m, 0, yp + 0.043, cv, 0.205, 0.006, col(c, '#c9b88c'), 16);
  f.cyl(f.b.s, 0, yp + 0.095, cv, 0.2, 0.024, col(c, '#eceae2'), 16, 0.12, col(c, '#cfcdc4'));
  f.cyl(f.b.m, 0, yp + 0.119, cv, 0.02, 0.22, col(c, '#d5d9dc'), 6, 0.004);
  beaconAt(c, 0, cv, yp + 0.339, 0.03);
  lobby(c, -a * 0.14, 0.12, Y0 + 0.002, 0.14);
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.16, Y0, -a * 0.05, 0.007, 0.032, col(c, '#8b939c'), 6);
  });
}

/** 24. Container creative office: three or four storeys of coloured shipping containers, offset like blocks, with a roof deck. */
function buildContainerOffice(lot: Lot): void {
  const c = mk(lot, 227);
  const { f, hu } = c;
  const Lc = 0.34, Wc = 0.1, Hc = 0.088;
  const m = Math.max(1, Math.min(4, Math.floor((2 * (hu - 0.06) - Lc / 2) / Lc)));
  const levels = c.k > 1.1 ? 5 : 4;
  const pool2 = ['#c4533a', '#2f6fa3', '#d99a2b', '#3f8f6a', '#e6e1d4', '#7a4f8c'].map((h) => col(c, h));
  plaza(c, [-(m * Lc) / 2 - 0.1, -0.12, (m * Lc) / 2 + 0.1, 0.12], '#c2b9a2');
  for (let lv = 0; lv < levels; lv++) {
    const shift = lv % 2 ? Lc / 4 : -Lc / 4;
    for (let r = 0; r < 2; r++) {
      const v0 = r === 0 ? -0.11 : 0.01;
      for (let i = 0; i < m; i++) {
        const cu = shift + (i - (m - 1) / 2) * Lc;
        const paint = stratifiedPick(pool2, c.lot.tx + i * 3 + r, c.lot.ty + lv * 5, 3624);
        const y = Y0 + lv * Hc;
        f.rbox(f.b.m, cu - Lc / 2 + 0.002, v0, cu + Lc / 2 - 0.002, v0 + Wc, y, Hc - 0.002, paint, { top: shade(paint, 1.12) });
        const vf = r === 0 ? v0 : v0 + Wc;
        const vn = r === 0 ? -1 : 1;
        f.face(f.b.g, cu, vf, 0, vn, -Lc * 0.32, Lc * 0.32, y + 0.022, y + 0.062, glassOf(c, '#4a7690', WARM_LIT), c.on && (i + lv + r) % 3 !== 2 ? GLOW : 0, 0.004);
      }
    }
  }
  const ty = Y0 + levels * Hc;
  const dw = (m * Lc) / 2;
  f.rbox(f.b.s, -dw * 0.7, -0.1, dw * 0.7, 0.1, ty, 0.01, col(c, '#a87b4c'), { top: col(c, '#c4975f') });
  f.rbox(f.b.s, dw * 0.72, -0.1, dw * 0.72 + 0.07, 0.1, ty, 0.03, col(c, '#4f8a3e'), { top: col(c, '#69a84c') });
  // glazed roof-top studio on the deck
  f.rbox(f.b.g, -dw * 0.34, -0.065, dw * 0.34, 0.065, ty + 0.01, 0.062, glassOf(c, '#4a7690', WARM_LIT), { e: c.on ? GLOW : 0 });
  f.rbox(f.b.m, -dw * 0.34 - 0.008, -0.073, dw * 0.34 + 0.008, 0.073, ty + 0.072, 0.008, col(c, '#4c535b'));
  // street-side timber deck with festoon lights
  const dk = Math.min(0.2, c.hv - 0.07);
  f.rbox(f.b.s, -dw * 0.62, 0.125, dw * 0.62, dk, Y0, 0.012, col(c, '#a87b4c'), { top: col(c, '#c4975f') });
  for (const su of [-1, 1]) f.box(f.b.m, su * dw * 0.6, Y0 + 0.012, dk - 0.012, 0.005, 0.07, 0.005, col(c, '#4c535b'));
  const bulb = c.on ? f.b.e : f.b.m;
  for (let i = 0; i < 7; i++) f.box(bulb, -dw * 0.6 + (i / 6) * dw * 1.2, Y0 + 0.07 - Math.sin((i / 6) * Math.PI) * 0.012, dk - 0.012, 0.005, 0.006, 0.005, c.on ? rgb('#ffd98a') : col(c, '#8a8f94'), c.on ? { e: ACCENT } : {});
  if (c.on) for (let i = 0; i < 4; i++) f.box(f.b.e, -dw * 0.55 + i * dw * 0.37, ty + 0.1, 0, 0.014, 0.012, 0.014, rgb('#ffe4a0'), { e: ACCENT });
  for (const su of [-dw * 0.7, dw * 0.7]) f.box(f.b.m, su, ty, 0, 0.012, 0.1, 0.012, col(c, '#4c535b'));
  f.rbox(f.b.m, -dw * 0.7, -0.01, dw * 0.7, 0.01, ty + 0.1, 0.008, col(c, '#4c535b'));
  emitStrut(f, f.b.m, [-dw - 0.02, Y0, 0.15], [-dw + 0.1, Y0 + levels * Hc, 0.15], 0.006, col(c, '#59626b'));
  detail(f, () => {
    hvac(f, -dw * 0.56, -0.02, ty + 0.01, 0.06, 0.04, 0.03, col(c, '#c4c8cb'));
    for (const s of [-1, 1]) f.cyl(f.b.m, s * (dw * 0.5), Y0, dk + 0.02, 0.006, 0.028, col(c, '#4c535b'), 6);
  });
}

/** 25. Notched pinwheel tower: four glass wings of different heights spiralling out from a taller core. */
function buildPinwheelTower(lot: Lot): void {
  const c = mk(lot, 229);
  const R = c.R;
  plaza(c, [-R * 1.05, -R * 1.05, R * 1.05, R * 1.05], '#c6c7c2');
  const n = floorsOf(c, 12, 8);
  const drop = [0, 3, 1, 5];
  const spec: Array<{ cu: number; cv: number; hw: number; hd: number }> = [];
  for (let k = 0; k < 4; k++) {
    let cu = 0.6 * R, cv = 0.6 * R;
    for (let q = 0; q < k; q++) [cu, cv] = [-cv, cu];
    spec.push({ cu, cv, hw: k % 2 ? 0.3 * R : 0.45 * R, hd: k % 2 ? 0.45 * R : 0.3 * R });
  }
  spec.forEach((s, k) => {
    const nk = Math.max(3, n - drop[k]);
    const top = shaft(c, () => rect(s.cu, s.cv, s.hw, s.hd), Y0, nk * 0.1, '#dde1e4', k % 2 ? '#4f8cae' : '#5b98b8', { seed: 5 + k * 13, top: '#eaedee' });
    if (k > 0) gardenRoof(c, s.cu - s.hw + 0.02, s.cv - s.hd + 0.02, s.cu + s.hw - 0.02, s.cv + s.hd - 0.02, top);
  });
  const topC = shaft(c, () => rect(0, 0, 0.3 * R, 0.3 * R), Y0, (n + 2) * 0.1, '#d3d9dd', '#3f7ea4', { seed: 66, top: '#e6e9eb' });
  roofPlant(c, -0.3 * R, -0.3 * R, 0.3 * R, 0.3 * R, topC, { par: '#eef0f0', units: 1, plantH: 0.04 });
  beaconAt(c, 0, 0, topC + 0.04, 0.08);
  detail(c.f, () => {
    c.f.cyl(c.f.b.m, 0.06, topC, -0.06, 0.022, 0.028, col(c, '#b4bac0'), 8, 0.022, col(c, '#4c535b'));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 26-31: business parks                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** Asphalt bay with painted stalls and a few parked cars. */
function parking(c: C, u0: number, v0: number, u1: number, v1: number, tag = 0): void {
  const { f } = c;
  if (u1 - u0 < 0.12 || v1 - v0 < 0.08) return;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.004, col(c, '#6d7176'));
  const n = Math.max(2, Math.floor((u1 - u0) / 0.07));
  const step = (u1 - u0) / n;
  for (let i = 0; i <= n; i++) f.rbox(f.b.s, u0 + i * step - 0.0015, v0 + 0.005, u0 + i * step + 0.0015, v1 - 0.005, Y0 + 0.004, 0.002, col(c, '#ecebe4'));
  if (c.boarded) return;
  for (let i = 0; i < n; i++) {
    if ((i * 7 + tag + c.lot.tx) % 3 === 0) continue;
    const cc = stratifiedPick(P.cars, c.lot.tx + i, c.lot.ty + tag, 3626);
    car(f, u0 + (i + 0.5) * step, (v0 + v1) / 2, false, c.wc(cc), Y0 + 0.006);
  }
}

/** 26. Tilt-up campus: reveal-scored concrete panel buildings with teal parapet bands, dock doors and a striped car park. */
function buildTiltUpCampus(lot: Lot): void {
  const c = mk(lot, 233);
  const { f, hu, hv } = c;
  ground(c, '#bdb8a9');
  const two = hu > 0.9;
  const dep = Math.min(hv * 0.5, 0.5);
  const bv0 = -hv + 0.08, bv1 = bv0 + dep;
  const spans: Array<[number, number]> = two ? [[-hu + 0.1, -0.05], [0.07, hu - 0.1]] : [[-hu + 0.08, hu - 0.08]];
  const teal = lot.r(3626) > 0.5 ? '#2f8f8a' : '#c0643a';
  spans.forEach(([u0, u1], k) => {
    const h = FLOOR_H * (k === 0 ? 2.1 : 1.7);
    const conc = col(c, '#cbc6ba');
    f.rbox(f.b.s, u0, bv0, u1, bv1, Y0, h, conc, { top: col(c, '#a6a195') });
    f.rbox(f.b.s, u0 - 0.004, bv0 - 0.004, u1 + 0.004, bv1 + 0.004, Y0 + h - 0.05, 0.03, col(c, teal));
    parapet(f, u0, bv0, u1, bv1, Y0 + h, 0.022, 0.014, col(c, '#e2ded2'));
    windowRows(f, u0, bv0, u1, bv1, 0, [Y0 + 0.05], c.seed + k, { lit: c.on ? lot.lit : 0, winH: 0.058, col: col(c, '#46647a'), office: true, bays: Math.max(3, Math.round((u1 - u0) / 0.14)), sill: col(c, '#a6a195') });
    detail(f, () => {
      const g = Math.max(3, Math.round((u1 - u0) / 0.11));
      for (let i = 1; i < g; i++) {
        const gu = u0 + ((u1 - u0) * i) / g;
        f.rbox(f.b.s, gu - 0.0025, bv1, gu + 0.0025, bv1 + 0.009, Y0 + 0.012, h - 0.07, col(c, '#8c887d'));
      }
    });
    hvac(f, (u0 + u1) / 2, (bv0 + bv1) / 2, Y0 + h, Math.min(0.12, (u1 - u0) * 0.2), 0.06, 0.04);
    // dock doors on the +u end of the last building
    if (k === spans.length - 1) {
      for (let i = 0; i < 3; i++) {
        const dv = bv0 + 0.06 + i * ((bv1 - bv0 - 0.12) / 2);
        f.face(f.b.s, u1, dv, 1, 0, -0.025, 0.025, Y0 + 0.004, Y0 + 0.062, col(c, '#e07a2a'), 0, 0.005);
        f.rbox(f.b.s, u1, dv - 0.03, u1 + 0.025, dv + 0.03, Y0, 0.016, col(c, '#9d998d'));
      }
    }
    f.rbox(f.b.m, (u0 + u1) / 2 - 0.08, bv1 + 0.004, (u0 + u1) / 2 + 0.08, bv1 + 0.06, Y0 + 0.09, 0.01, col(c, '#8d949a'));
  });
  parking(c, -hu + 0.1, bv1 + 0.1, hu - 0.1, Math.min(hv - 0.1, bv1 + 0.3), 1);
  if (!c.boarded) {
    lampPost(f, -hu + 0.07, hv - 0.07, Y0, 0.09, c.on);
    lampPost(f, hu - 0.07, hv - 0.07, Y0, 0.09, c.on);
    f.tree(0, hv - 0.09, 0.5, 0.3, false, Y0);
  }
}

/** 27. Courtyard research campus: four stone wings with hipped copper roofs round a lawn, fountain and crossing paths. */
function buildCourtyardResearchCampus(lot: Lot): void {
  const c = mk(lot, 239);
  const { f, hu, hv } = c;
  const hw = hu - 0.1, hd = hv - 0.1;
  const t = Math.max(0.12, Math.min(0.2, hu * 0.3));
  ground(c, '#bfb9a6');
  const fl = Math.max(2, Math.round(c.k * 2.4));
  const wing = (u0: number, v0: number, u1: number, v1: number, seed: number, rh = 0.1): void => {
    const roofY = winBox(c, u0, v0, u1, v1, Y0, fl, '#dcd2b8', '#43607a', { roofHex: '#8c8a80', winH: 0.06, bays: Math.max(2, Math.round(Math.max(u1 - u0, v1 - v0) / 0.13)), seed, sill: '#b7aa8a' });
    pitchedRoof(f, u0, v0, u1, v1, roofY, rh, col(c, '#5f9a8c'), { kind: 'hip', overhang: 0.016, trim: col(c, '#ece4cf') });
  };
  wing(-hw, hd - t, hw, hd, 80);
  wing(-hw, -hd, hw, -hd + t, 90);
  wing(hw - t, -hd + t + 0.004, hw, hd - t - 0.004, 100, 0.082);
  wing(-hw, -hd + t + 0.004, -hw + t, hd - t - 0.004, 110, 0.082);
  // courtyard lawn, crossing paths and fountain
  const iu0 = -hw + t + 0.016, iu1 = hw - t - 0.016, iv0 = -hd + t + 0.016, iv1 = hd - t - 0.016;
  if (iu1 - iu0 > 0.1 && iv1 - iv0 > 0.1) {
    f.rbox(f.b.s, iu0, iv0, iu1, iv1, Y0, 0.006, col(c, '#5a9a42'), { top: col(c, '#6aa84c') });
    f.rbox(f.b.s, -0.02, iv0, 0.02, iv1, Y0 + 0.006, 0.002, col(c, '#d9d0b8'));
    f.rbox(f.b.s, iu0, -0.02 + 0.0, iu1, 0.02, Y0 + 0.0085, 0.002, col(c, '#d9d0b8'));
    fountain(f, 0, 0, Math.min(0.07, (iu1 - iu0) * 0.18), Y0 + 0.011, c.on, true);
    if (!c.boarded) for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.tree(su * (iu1 - 0.07), sv * (iv1 - 0.07), 0.42, 0.3, false, Y0 + 0.006);
  }
  lobby(c, hd + 0.002, 0.12, Y0 + 0.002, 0.11, '#6a9a8c');
  detail(f, () => {
    for (const s of [-1, 1]) bench(f, s * 0.14, (iv0 + iv1) * 0.5, true, Y0 + 0.008);
    hvac(f, -hw + t * 0.5, -hd + t * 0.5, Y0 + fl * FLOOR_H + 0.06, 0.06, 0.04, 0.03);
  });
}

/** 28. Lakeside campus: two glass pavilions across a pond, joined by a sky-bridge and a timber footbridge. */
function buildLakesideCampus(lot: Lot): void {
  const c = mk(lot, 241);
  const { f, hu, hv } = c;
  ground(c, '#86b866');
  const gap = Math.max(0.16, hu * 0.36);
  const bu = hu - 0.09;
  const bv0 = -hv * 0.74, bv1 = hv * 0.12;
  const fl = Math.max(3, Math.round(c.k * 3));
  const mkB = (u0: number, u1: number, seed: number): void => {
    shaft(c, () => rect((u0 + u1) / 2, (bv0 + bv1) / 2, (u1 - u0) / 2, (bv1 - bv0) / 2), Y0, fl * 0.1, '#e9e6dc', '#5a9ab4', { seed, top: '#6fa356', tint: WARM_LIT });
  };
  mkB(-bu, -gap, 8);
  mkB(gap, bu, 16);
  // pond between the pavilions, widening toward the street
  const pu = gap * 0.9;
  f.rbox(f.b.s, -pu, bv0, pu, hv - 0.12, Y0, 0.006, col(c, '#4ea5c8'), { top: col(c, '#5cb4d6') });
  // glass sky-bridge at second floor and timber footbridge near the front
  const by = Y0 + 0.2;
  f.rbox(f.b.g, -gap - 0.012, -hv * 0.34 - 0.05, gap + 0.012, -hv * 0.34 + 0.05, by, 0.09, glassOf(c, '#7db1c8', WARM_LIT), { e: c.on ? GLOW : 0 });
  f.rbox(f.b.m, -gap - 0.02, -hv * 0.34 - 0.056, gap + 0.02, -hv * 0.34 + 0.056, by - 0.008, 0.01, col(c, '#e3e7ea'));
  const fy = hv * 0.52;
  f.rbox(f.b.s, -pu - 0.04, fy - 0.035, pu + 0.04, fy + 0.035, Y0 + 0.01, 0.012, col(c, '#b58a58'), { top: col(c, '#caa06c') });
  detail(f, () => {
    for (const sv of [-1, 1]) f.rbox(f.b.m, -pu - 0.04, fy + sv * 0.033 - 0.002, pu + 0.04, fy + sv * 0.033 + 0.002, Y0 + 0.022, 0.03, col(c, '#7a8288'));
  });
  if (!c.boarded) {
    for (const [tu, tv] of [[-hu + 0.07, hv - 0.1], [hu - 0.07, hv - 0.1], [-pu - 0.06, hv * 0.35], [pu + 0.06, hv * 0.3]]) f.tree(tu, tv, 0.5, Math.abs(Math.sin(tu * 7 + tv)) * 0.99, false, Y0);
    lampPost(f, -gap + 0.02, bv1 + 0.06, Y0, 0.09, c.on);
    lampPost(f, gap - 0.02, bv1 + 0.06, Y0, 0.09, c.on);
  }
}

/** 29. Hillside startup campus: three timber-and-glass pavilions on stepped terraces rising toward the back, linked by stairs. */
function buildHillsideStartup(lot: Lot): void {
  const c = mk(lot, 251);
  const { f, hu, hv } = c;
  ground(c, '#8dbb6b');
  const dep = (2 * hv - 0.16) / 3;
  const u0 = -hu + 0.08, u1 = hu - 0.08;
  for (let i = 0; i < 3; i++) {
    const vF = hv - 0.08 - i * dep;
    const h = 0.02 + i * 0.1;
    f.rbox(f.b.s, u0, vF - dep, u1, vF, Y0, h, col(c, '#cdc6b4'), { top: col(c, '#74ac55') });
    const W = u1 - u0;
    const cu = (i % 2 ? 1 : -1) * W * 0.25;
    const fl = i === 2 ? 3 : 2;
    shaft(c, () => rect(cu, vF - dep * 0.55, W * 0.18, dep * 0.36), Y0 + h, fl * 0.1, '#c79d6a', i % 2 ? '#5a8fa5' : '#4f859d', { seed: 30 + i * 11, top: '#6fa356', tint: WARM_LIT });
    if (i > 0) {
      const hPrev = 0.02 + (i - 1) * 0.1;
      for (let j = 0; j < 4; j++) f.rbox(f.b.s, -0.05, vF + j * 0.04, 0.05, vF + (j + 1) * 0.04, Y0 + hPrev, 0.1 * (1 - (j + 0.5) / 4), col(c, '#e2dccb'));
    }
    if (!c.boarded) f.tree(-cu * 0.9, vF - dep * 0.2, 0.42, 0.3 + i * 0.2, false, Y0 + h);
  }
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.07, Y0 + 0.02, hv - 0.09, 0.007, 0.028, col(c, '#6a737c'), 6);
  });
}

/** 30. Glass loop campus: a three-storey glass ring in eight facets round a lawn, a round pond and a green roof. */
function buildGlassLoopCampus(lot: Lot): void {
  const c = mk(lot, 257);
  const { f } = c;
  const t = Math.max(0.075, c.a * 0.17);
  const Rc = c.a - 0.1 - t;
  ground(c, '#b6c3a8');
  const fl = Math.max(3, Math.round(c.k * 3));
  const seg = Rc * Math.sin(Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const th = (k * Math.PI) / 4;
    shaft(c, () => rect(Rc * Math.cos(th), Rc * Math.sin(th), t, seg + 0.03, th), Y0, fl * 0.1, '#eceae2', k % 2 ? '#5aa0b8' : '#4f94ae', { seed: 12 + k * 7, top: '#6fa356', tint: WARM_LIT });
  }
  const ri = Rc - t - 0.03;
  if (ri > 0.1) {
    f.cyl(f.b.s, 0, Y0, 0, ri, 0.008, col(c, '#5fa044'), 16, ri, col(c, '#70b052'));
    f.cyl(f.b.s, 0, Y0 + 0.008, 0, ri * 0.45, 0.006, col(c, '#d8d2c0'), 14);
    f.cyl(f.b.s, 0, Y0 + 0.014, 0, ri * 0.38, 0.004, col(c, '#5cb0d2'), 14, ri * 0.38, col(c, '#68bcdc'));
    if (!c.boarded) for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      f.tree(Math.cos(a) * ri * 0.75, Math.sin(a) * ri * 0.75, 0.4, 0.3 + k * 0.1, false, Y0 + 0.008);
    }
  }
  if (!c.boarded) lampPost(f, 0.12, c.hv - 0.07, Y0, 0.09, c.on);
  detail(f, () => {
    for (const k of [0, 2, 4, 6]) {
      const th = (k * Math.PI) / 4;
      hvac(f, Rc * Math.cos(th), Rc * Math.sin(th), Y0 + fl * 0.1, 0.05, 0.04, 0.028);
    }
  });
}

/** 31. Village-style campus: brick and timber office cottages round a green, with a clock tower and a lane. */
function buildVillageCampus(lot: Lot): void {
  const c = mk(lot, 263);
  const { f, hu, hv } = c;
  ground(c, '#b9b08f');
  const bw = (2 * hu - 0.22) / 3 - 0.02;
  const bd = Math.min(0.24, hv * 0.46);
  const walls = ['#a85a44', '#d9c8a2', '#8c4d3a', '#e2d6b8'];
  const roofs = ['#6e5a50', '#8a4d3a', '#5d6670'];
  const place = (u0: number, v0: number, ww: number, dd: number, i: number): void => {
    const wall = stratifiedPick(walls, c.lot.tx + i, c.lot.ty, 3631);
    const rf = stratifiedPick(roofs, c.lot.tx, c.lot.ty + i, 3632);
    const top = windowedBlock(f, u0, v0, u0 + ww, v0 + dd, Y0, 2, {
      wall: col(c, wall), trim: col(c, '#efe6d2'), roof: col(c, '#8b8c8a'), win: col(c, '#3d4c5a'), bayW: 0.1, wFrac: 0.55, winH: 0.06,
      lit: c.on ? lot.lit : 0, boarded: c.boarded, office: true, clutter: false, cornice: false, parapet: false,
    }, c.seed + i * 5);
    pitchedRoof(f, u0, v0, u0 + ww, v0 + dd, top, 0.1, col(c, rf), { kind: 'gable', ridgeU: i % 2 === 0, overhang: 0.018, gableWall: col(c, wall), trim: col(c, '#efe6d2') });
    f.cyl(f.b.s, u0 + ww * 0.8, top, v0 + dd * 0.3, 0.014, 0.05, shade(col(c, '#a85a44'), 0.95), 6, 0.012);
  };
  const vb = -hv + 0.08;
  place(-hu + 0.08, vb, bw, bd, 0);
  place(hu - 0.08 - bw, vb, bw, bd, 1);
  const vf = hv - 0.08 - bd;
  place(-hu + 0.08, vf, bw, bd, 2);
  place(hu - 0.08 - bw, vf, bw, bd, 3);
  // clock tower at the back centre
  const tw = 0.065;
  const tTop = Y0 + 0.36;
  f.rbox(f.b.s, -tw, vb + 0.02, tw, vb + 0.02 + 2 * tw, Y0, 0.36, col(c, '#b9674d'), { top: col(c, '#8c4d3a') });
  f.face(c.on ? f.b.e : f.b.s, 0, vb + 0.02 + 2 * tw, 0, 1, -0.032, 0.032, Y0 + 0.26, Y0 + 0.32, c.on ? rgb('#fff1c9') : col(c, '#efe6d2'), c.on ? ACCENT : 0, 0.004);
  f.hip(f.b.s, 0, tTop, vb + 0.02 + tw, 2 * tw + 0.02, 2 * tw + 0.02, 0.14, col(c, '#5d6670'));
  // the green
  const gu = hu - 0.12, gv0 = -hv + 0.08 + bd + 0.04;
  const gv1 = vf - 0.04;
  if (gv1 - gv0 > 0.08) {
    f.rbox(f.b.s, -gu * 0.6, gv0, gu * 0.6, gv1, Y0, 0.006, col(c, '#5a9a42'), { top: col(c, '#6aa84c') });
    if (!c.boarded) {
      f.tree(0, (gv0 + gv1) / 2, 0.6, 0.4, false, Y0 + 0.006);
      bench(f, -gu * 0.35, gv1 - 0.03, true, Y0 + 0.006);
      lampPost(f, gu * 0.5, gv1 - 0.03, Y0 + 0.006, 0.09, c.on);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 32-35: data centres                                                                          */
/* ------------------------------------------------------------------------------------------ */

/** A dry-cooler: low frame with a dark fan ring on top. */
function cooler(c: C, u: number, v: number, y: number, s = 1): void {
  const { f } = c;
  f.rbox(f.b.m, u - 0.05 * s, v - 0.035 * s, u + 0.05 * s, v + 0.035 * s, y, 0.045 * s, col(c, '#c4cacf'), { top: col(c, '#e0e4e6') });
  detail(f, () => {
    for (const du of [-0.025, 0.025]) f.cyl(f.b.m, u + du * s, y + 0.045 * s, v, 0.02 * s, 0.006, col(c, '#4c535b'), 8, 0.018 * s);
  });
}

/** 32. Chiller-yard colocation shed: a windowless precast hall with a blue band, fenced cooling yard, generators and a fuel tank. */
function buildChillerYardShed(lot: Lot): void {
  const c = mk(lot, 269);
  const { f, hu, hv } = c;
  ground(c, '#aaaeb0');
  const v0 = -hv + 0.08, v1 = Math.min(-hv + 0.08 + hv * 0.7, hv * 0.05);
  const u0 = -hu + 0.08, u1 = hu - 0.08;
  const h = FLOOR_H * 2.1;
  const wall = col(c, '#d4d7d8');
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: col(c, '#9ea3a5') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + h - 0.045, 0.026, col(c, '#2f6fa8'));
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.034, 0.024, col(c, '#eceae4'));
  // office-band slot windows and a glazed door on the front wall
  const sw = Math.max(3, Math.round((u1 - u0) / 0.2));
  for (let i = 0; i < sw; i++) {
    const wu = u0 + 0.06 + ((u1 - u0 - 0.12) * (i + 0.5)) / sw;
    if (Math.abs(wu - (u0 + u1) / 2) < 0.07) continue;
    f.face(f.b.g, wu, v1, 0, 1, -0.03, 0.03, Y0 + 0.112, Y0 + 0.134, glassOf(c, '#4d6f86', WARM_LIT), c.on && (i + c.lot.tx) % 4 !== 3 ? GLOW : 0, 0.007);
  }
  f.face(f.b.g, (u0 + u1) / 2, v1, 0, 1, -0.045, 0.045, Y0 + 0.004, Y0 + 0.095, glassOf(c, '#4d6f86', WARM_LIT), c.on ? GLOW : 0, 0.009);
  f.rbox(f.b.m, (u0 + u1) / 2 - 0.06, v1 + 0.004, (u0 + u1) / 2 + 0.06, v1 + 0.05, Y0 + 0.1, 0.008, col(c, '#59626b'));
  detail(f, () => {
    const n = Math.max(3, Math.round((u1 - u0) / 0.09));
    for (let i = 0; i < n; i++) {
      const lu = u0 + 0.03 + ((u1 - u0 - 0.06) * (i + 0.5)) / n;
      f.face(f.b.s, lu, v1, 0, 1, -0.02, 0.02, Y0 + 0.03, Y0 + 0.1, col(c, '#7c868e'), 0, 0.004);
    }
  });
  // steady status LED strip on the front wall
  if (c.on) f.face(f.b.e, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + h - 0.075, Y0 + h - 0.066, rgb('#7cf0b0'), ACCENT, 0.006);
  hvac(f, (u0 + u1) / 2, (v0 + v1) / 2, Y0 + h, 0.16, 0.08, 0.05);
  // cooling yard: rows of dry coolers, generators, fuel tank, fenced with a gate gap
  const yv0 = v1 + 0.05, yv1 = hv - 0.06;
  if (yv1 - yv0 > 0.1) {
    const cols2 = Math.max(2, Math.round((u1 - u0) / 0.13));
    const rows = yv1 - yv0 > 0.42 ? 3 : yv1 - yv0 > 0.3 ? 2 : 1;
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols2; i++) {
      if (r === rows - 1 && i === Math.floor(cols2 / 2) && cols2 > 3) continue;
      cooler(c, u0 + 0.075 + ((u1 - u0 - 0.15) * i) / Math.max(1, cols2 - 1), yv0 + 0.058 + r * 0.11, Y0, 1.25);
    }
    fence(f, u0 - 0.01, yv0 - 0.02, u1 + 0.01, hv - 0.04, 0.03, col(c, '#8a9299'), 0.1, Y0);
    f.hcylU(f.b.s, u1 - 0.22, u1 - 0.04, yv1 - 0.04, Y0 + 0.04, 0.035, col(c, '#e6e2d6'), 8);
    for (const gu of [u0 + 0.09, u0 + 0.23]) {
      f.rbox(f.b.s, gu - 0.06, yv1 - 0.07, gu + 0.06, yv1 - 0.01, Y0, 0.05, col(c, '#58709a'), { top: col(c, '#6d86b2') });
      f.cyl(f.b.m, gu + 0.04, Y0 + 0.05, yv1 - 0.04, 0.005, 0.07, col(c, '#363c42'), 5);
    }
  }
  if (!c.boarded) lampPost(f, u1 - 0.02, hv - 0.06, Y0, 0.09, c.on);
}

/** 33. Tower data centre: a windowless multi-storey data hall with louvre bands, LED corner strips and a rooftop cooling-tower plant. */
function buildTowerDataCentre(lot: Lot): void {
  const c = mk(lot, 271);
  const { f } = c;
  const w = Math.min(c.R * 0.9, c.hu - 0.12), d = Math.min(c.R * 0.75, c.hv - 0.12);
  plaza(c, [-w, -d, w, d], '#b3b6b6', { trees: false });
  const n = floorsOf(c, 8, 6);
  const H = n * 0.105 + 0.02;
  const wall = col(c, '#d1d5d8');
  f.rbox(f.b.s, -w, -d, w, d, Y0, H, wall, { top: col(c, '#8d9296') });
  const lv = col(c, '#6c7882');
  for (let k = 0; k < n; k++) {
    const y = Y0 + k * 0.105 + 0.03;
    f.face(f.b.s, 0, d, 0, 1, -w * 0.78, w * 0.78, y, y + 0.05, lv, 0, 0.004);
    f.face(f.b.s, w, 0, 1, 0, -d * 0.78, d * 0.78, y, y + 0.05, lv, 0, 0.004);
    f.face(f.b.s, -w, 0, -1, 0, -d * 0.78, d * 0.78, y, y + 0.05, lv, 0, 0.004);
  }
  if (c.on) for (const sgn of [-1, 1]) f.rbox(f.b.e, sgn * (w - 0.02) - 0.008, d + 0.002, sgn * (w - 0.02) + 0.008, d + 0.01, Y0 + 0.02, H - 0.04, rgb('#7cf0b0'), { e: ACCENT });
  const ry = Y0 + H;
  parapet(f, -w, -d, w, d, ry, 0.026, 0.016, col(c, '#eceae4'));
  f.flat(f.b.s, -w + 0.02, -d + 0.02, w - 0.02, d - 0.02, ry + 0.0025, col(c, '#464d56'));
  // cooling-tower row, chiller plant and exhaust stacks
  const nt = Math.max(2, Math.round(w / 0.14));
  for (let i = 0; i < nt; i++) {
    const tu = -w + 0.1 + ((2 * w - 0.2) * i) / Math.max(1, nt - 1);
    f.rbox(f.b.s, tu - 0.05, -d * 0.3 - 0.05, tu + 0.05, -d * 0.3 + 0.05, ry + 0.0025, 0.06, col(c, '#c4cacf'), { top: col(c, '#e0e4e6') });
    f.cyl(f.b.m, tu, ry + 0.0625, -d * 0.3, 0.036, 0.012, col(c, '#4c535b'), 8, 0.03);
  }
  f.rbox(f.b.s, -w * 0.5, d * 0.25, w * 0.5, d * 0.7, ry + 0.0025, 0.05, col(c, '#b9bec2'), { top: col(c, '#d8dcde') });
  for (const su of [-w * 0.8, w * 0.8]) f.cyl(f.b.m, su, ry + 0.0025, d * 0.5, 0.016, 0.16, col(c, '#98a2aa'), 8, 0.012);
  lobby(c, d, 0.1, Y0 + 0.002, 0.09, '#6a7882');
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.14, Y0, d + 0.085, 0.007, 0.028, col(c, '#5c646d'), 6);
  });
  // fenced generator yard beside the hall
  if (c.hu - w > 0.14) {
    for (const sv of [-0.07, 0.07]) f.rbox(f.b.s, w + 0.03, sv - 0.04, Math.min(c.hu - 0.04, w + 0.15), sv + 0.04, Y0, 0.05, col(c, '#58709a'), { top: col(c, '#6d86b2') });
  }
}

/** 34. Berm data centre: a concrete vault under a grass roof with earth berms on three sides, vent stacks and a vault door. */
function buildBermDataCentre(lot: Lot): void {
  const c = mk(lot, 277);
  const { f, hu, hv } = c;
  ground(c, '#a9ad9f');
  const w = hu - 0.3 > 0.15 ? hu - 0.3 : hu - 0.16, d = Math.min(hv * 0.5, 0.42);
  const vc = -hv * 0.2;
  const h = 0.2;
  const conc = col(c, '#cfcfc8');
  f.rbox(f.b.s, -w, vc - d, w, vc + d, Y0, h, conc, { top: col(c, '#5f9a48') });
  parapet(f, -w, vc - d, w, vc + d, Y0 + h, 0.018, 0.012, col(c, '#ecebe4'));
  const grass = col(c, '#58944a');
  const grassTop = col(c, '#78ae5a');
  const bk = Math.min(0.16, hu - w - 0.03);
  if (bk > 0.06) {
    for (const s of [-1, 1]) {
      const bot = rect(s * (w + bk / 2), vc, bk / 2, d);
      const top = rect(s * (w + bk * 0.2), vc, bk * 0.2, d - 0.05);
      emitLoft(f, f.b.s, bot, top, Y0, Y0 + h * 0.72, grass, grassTop, 0, true);
    }
  }
  const bb = Math.min(0.14, hv + vc - d - 0.04);
  if (bb > 0.05) emitLoft(f, f.b.s, rect(0, vc - d - bb / 2, w, bb / 2), rect(0, vc - d - bb * 0.2, w - 0.05, bb * 0.2), Y0, Y0 + h * 0.72, grass, grassTop, 0, true);
  // concrete portal, vault door, glazed entrance, vent stacks and a small PV row
  const fv = vc + d;
  f.rbox(f.b.s, -0.2, fv, 0.2, fv + 0.03, Y0, h - 0.03, col(c, '#e0e0d8'), { top: col(c, '#f0efe8') });
  f.face(f.b.m, -0.07, fv + 0.03, 0, 1, -0.05, 0.05, Y0 + 0.004, Y0 + 0.11, col(c, '#8e98a1'), 0, 0.004);
  f.face(f.b.g, 0.1, fv + 0.03, 0, 1, -0.06, 0.06, Y0 + 0.004, Y0 + 0.1, glassOf(c, '#4d6f86', WARM_LIT), c.on ? GLOW : 0, 0.006);
  if (c.on) f.face(f.b.e, 0, fv + 0.03, 0, 1, -0.18, 0.18, Y0 + h - 0.045, Y0 + h - 0.038, rgb('#7cf0b0'), ACCENT, 0.008);
  for (let i = 0; i < 3; i++) {
    const su = -w * 0.5 + i * w * 0.5;
    f.cyl(f.b.m, su, Y0 + h, vc + d * 0.5, 0.022, 0.09, col(c, '#98a2aa'), 8, 0.018, col(c, '#c4cacd'));
  }
  // rooftop plant hall with louvred front and lit control-room slots
  const px = w * 0.36, pz0 = vc - d * 0.8, pz1 = vc + d * 0.1;
  f.rbox(f.b.s, -px, pz0, px, pz1, Y0 + h, 0.1, col(c, '#d9dcd8'), { top: col(c, '#9ea5a8') });
  f.rbox(f.b.m, -px - 0.006, pz0 - 0.006, px + 0.006, pz1 + 0.006, Y0 + h + 0.09, 0.016, col(c, '#59626b'));
  for (let i = 0; i < 5; i++) {
    const lu = -px + 0.03 + ((2 * px - 0.06) * (i + 0.5)) / 5;
    f.face(f.b.m, lu, pz1, 0, 1, -0.022, 0.022, Y0 + h + 0.014, Y0 + h + 0.05, col(c, '#6c767d'), 0, 0.004);
    f.face(f.b.g, lu, pz1, 0, 1, -0.022, 0.022, Y0 + h + 0.058, Y0 + h + 0.078, glassOf(c, '#4d6f86', WARM_LIT), c.on && i !== 2 ? GLOW : 0, 0.008);
  }
  for (let i = 0; i < 4; i++) {
    f.face(f.b.g, -0.165 + i * 0.07, fv + 0.03, 0, 1, -0.018, 0.018, Y0 + 0.14, Y0 + 0.16, glassOf(c, '#4d6f86', WARM_LIT), c.on ? GLOW : 0, 0.012);
  }
  const pv = col(c, '#3d63ad');
  for (let i = 0; i < 3; i++) {
    const pv0 = fv + 0.1 + i * 0.07;
    if (pv0 + 0.05 > hv - 0.04) break;
    oq(f, f.b.m, [[-w * 0.7, Y0 + 0.012, pv0], [w * 0.7, Y0 + 0.012, pv0], [w * 0.7, Y0 + 0.05, pv0 + 0.04], [-w * 0.7, Y0 + 0.05, pv0 + 0.04]], [0, 1, 0.5], pv);
    f.rbox(f.b.s, -w * 0.7, pv0, w * 0.7, pv0 + 0.04, Y0 + 0.004, 0.008, col(c, '#b9bec2'));
  }
  detail(f, () => {
    for (const s of [-1, 1]) f.cyl(f.b.m, s * 0.22, Y0, fv + 0.04, 0.007, 0.03, col(c, '#59626b'), 6);
    // condenser fans on the plant hall, a ladder up its back and cable trays across the roof
    for (let i = 0; i < 3; i++) {
      const u = -px * 0.62 + i * px * 0.62;
      f.box(f.b.s, u, Y0 + h + 0.106, (pz0 + pz1) / 2, 0.052, 0.022, 0.07, col(c, '#c4cacd'), { top: col(c, '#8d949a') });
      f.cyl(f.b.m, u, Y0 + h + 0.128, (pz0 + pz1) / 2, 0.019, 0.005, col(c, '#3f464e'), 8);
    }
    for (const s of [-1, 1]) f.rbox(f.b.m, s * (px + 0.02) - 0.006, pz0, s * (px + 0.02) + 0.006, pz1, Y0 + h, 0.012, col(c, '#7a838a'));
    // fence posts and rail along the front, with a gap at the portal
    for (const s of [-1, 1]) {
      const a = s * 0.24, b = s * (hu - 0.05);
      for (let i = 0; i <= 5; i++) f.box(f.b.m, a + ((b - a) * i) / 5, Y0, hv - 0.035, 0.007, 0.046, 0.007, col(c, '#6c767d'));
      for (const y of [0.024, 0.04]) f.rbox(f.b.m, Math.min(a, b), hv - 0.0365, Math.max(a, b), hv - 0.0335, Y0 + y, 0.004, col(c, '#8e98a1'));
      f.box(f.b.s, s * (hu - 0.06), Y0, hv - 0.09, 0.008, 0.13, 0.008, col(c, '#59626b'));
      f.box(f.b.s, s * (hu - 0.06), Y0 + 0.13, hv - 0.09, 0.028, 0.012, 0.018, col(c, '#e8e8e0'));
    }
  });
}

/** 35. Liquid-cooling pods: rows of white immersion-cooling pods with coolant manifolds, view slots and dry-cooler banks. */
function buildLiquidCoolingPods(lot: Lot): void {
  const c = mk(lot, 281);
  const { f, hu, hv } = c;
  ground(c, '#b4b8ba');
  // hero element: a long pod hall at the back with two cooling towers on its roof
  const hu0 = -hu + 0.1, hu1 = hu - 0.1;
  const hv0 = -hv + 0.08, hv1 = -hv + 0.08 + Math.min(0.3, hv * 0.6);
  const hh = 0.17;
  f.rbox(f.b.s, hu0, hv0, hu1, hv1, Y0, hh, col(c, '#dfe3e5'), { top: col(c, '#aeb4b8') });
  f.rbox(f.b.s, hu0 - 0.004, hv0 - 0.004, hu1 + 0.004, hv1 + 0.004, Y0 + hh - 0.05, 0.028, col(c, '#2f78c0'));
  parapet(f, hu0, hv0, hu1, hv1, Y0 + hh, 0.03, 0.022, col(c, '#eef0f1'));
  const slots = Math.max(4, Math.round((hu1 - hu0) / 0.17));
  for (let i = 0; i < slots; i++) {
    const lu = hu0 + 0.07 + ((hu1 - hu0 - 0.14) * (i + 0.5)) / slots;
    f.face(f.b.g, lu, hv1, 0, 1, -0.035, 0.035, Y0 + 0.05, Y0 + 0.088, glassOf(c, '#6fb4cc', COOL_LIT), c.on && (i + lot.tx) % 5 !== 4 ? GLOW : 0, 0.007);
    if (c.on) f.face(f.b.e, lu, hv1, 0, 1, -0.035, 0.035, Y0 + 0.03, Y0 + 0.037, rgb('#5fd8ff'), ACCENT, 0.012);
  }
  const tu = Math.min(0.2, (hu1 - hu0) * 0.24);
  for (const sx of [-1, 1]) {
    const tcx = sx * tu, tcz = (hv0 + hv1) / 2;
    f.cyl(f.b.s, tcx, Y0 + hh, tcz, 0.085, 0.17, col(c, '#cfd5d8'), 12, 0.065);
    f.cyl(f.b.m, tcx, Y0 + hh + 0.17, tcz, 0.07, 0.014, col(c, '#4c535b'), 12, 0.07, col(c, '#2b3036'));
    detail(f, () => f.cyl(f.b.m, tcx, Y0 + hh + 0.184, tcz, 0.012, 0.03, col(c, '#8d949a'), 5, 0.008));
  }
  // pods grouped in a tight bay in front of the hall
  const cols2 = Math.max(2, Math.min(4, Math.floor((2 * hu - 0.2) / 0.27)));
  const rows = hv > 0.8 ? 3 : 2;
  const pw = 0.22, pd = 0.12, ph = 0.085;
  const startV = hv1 + 0.07 + pd / 2;
  for (let r = 0; r < rows; r++) {
    const pv = startV + r * (pd + 0.045);
    if (pv + pd / 2 > hv - 0.2) break;
    for (let i = 0; i < cols2; i++) {
      const pu = (i - (cols2 - 1) / 2) * 0.27;
      f.rbox(f.b.s, pu - pw / 2, pv - pd / 2, pu + pw / 2, pv + pd / 2, Y0, ph, col(c, '#e8ecee'), { top: col(c, '#c7ccd0') });
      f.rbox(f.b.s, pu - pw / 2 - 0.004, pv - pd / 2 - 0.004, pu + pw / 2 + 0.004, pv + pd / 2 + 0.004, Y0, 0.012, col(c, '#8e98a1'));
      f.face(f.b.g, pu, pv + pd / 2, 0, 1, -pw * 0.35, pw * 0.35, Y0 + 0.03, Y0 + 0.062, glassOf(c, '#6fb4cc', COOL_LIT), c.on ? GLOW : 0, 0.004);
      if (c.on) f.face(f.b.e, pu, pv + pd / 2, 0, 1, -pw * 0.3, pw * 0.3, Y0 + 0.018, Y0 + 0.024, rgb('#5fd8ff'), ACCENT, 0.007);
      f.hcylU(f.b.m, pu - pw * 0.4, pu + pw * 0.4, pv, Y0 + ph + 0.012, 0.01, col(c, '#3f86c8'), 6);
    }
    f.hcylU(f.b.m, -(cols2 * 0.27) / 2, (cols2 * 0.27) / 2, pv - pd / 2 - 0.02, Y0 + 0.014, 0.008, col(c, '#2f78c0'), 6);
  }
  // dry-cooler bank across the front
  const cv = hv - 0.12;
  const nb = Math.max(2, Math.floor((2 * hu - 0.2) / 0.12));
  for (let i = 0; i < nb; i++) cooler(c, -hu + 0.1 + 0.05 + (i * (2 * hu - 0.3)) / Math.max(1, nb - 1), cv, Y0, 0.9);
  if (!c.boarded) lampPost(f, -hu + 0.07, hv - 0.06, Y0, 0.09, c.on);
}

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  terracottaRibbonMidrise: 'planter bench rack lamp',
  brutalistSunshadeSlab: 'planter bench bollards',
  zigZagTerraceGlassTower: 'planter bench bollards',
  twistingGlassTower: 'planter bench bollards lamp',
  hexGridDiagridTower: 'planter bench bollards',
  slopedAtriumCrownTower: 'planter bench rack',
  greenTerracedOffice: 'rack planter bench cafe',
  crossBracedExoTower: 'bollards planter bench',
  brickTimberLoftOffice: 'rack cafe planter bins bench',
  skyBridgeTwinTowers: 'planter bench bollards cafe',
  taperedStoneObelisk: 'bollards lamp bench',
  streamlineModerneOffice: 'lamp planter bench',
  cantileverBoxTower: 'planter bench rack',
  atriumCourtyardOffice: 'bench cafe planter rack',
  sailCrownTower: 'planter bollards bench',
  doubleSkinLouvreTower: 'planter bench rack',
  solarFinTower: 'rack planter bench',
  steppedZigguratOffice: 'planter bench lamp',
  glassLanternTower: 'planter bollards lamp bench',
  postmodernGabledTower: 'urn planter bench lamp',
  stackedDrumTower: 'planter bench bollards',
  massTimberMidrise: 'rack planter bench cafe',
  needleObservationTower: 'bench bollards sign planter',
  containerCreativeOffice: 'rack cafe pallets bench',
  pinwheelWingTower: 'planter bench bollards',
  tiltUpConcreteCampus: 'bollards rack bench bins',
  courtyardResearchCampus: 'bench rack picnic planter',
  lakesideBridgeCampus: 'bench picnic rack',
  hillsideTerraceStartup: 'picnic rack bench parasol',
  glassLoopCampus: 'bench rack planter cafe',
  villageGreenCampus: 'picnic bench rack planter',
  chillerYardColoShed: 'pallets bins bollards',
  towerDataCentre: 'bollards bins pallets sign',
  bermedVaultDataCentre: 'bollards sign rocks lamp bins pallets',
  liquidCoolingPodDataCentre: 'bollards pallets bins sign',
};

export const COM_OFFICES_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  entry('terracottaRibbonMidrise', 'Terracotta Ribbon Mid-Rise', 'Interwar Ribbon-Window Office', buildTerracottaRibbon, ['office_tower'], 2),
  entry('brutalistSunshadeSlab', 'Brutalist Slab with Egg-Crate Sun-Shades', 'Late-Modernist Brutalism', buildBrutalistSlab, ['office_tower', 'business_park'], 3),
  entry('zigZagTerraceGlassTower', 'Zig-Zag Stepped Glass Tower', 'Stacked-Block Contemporary', buildZigZagGlass, ['office_tower'], 4),
  entry('twistingGlassTower', 'Twisting Glass Tower', 'Parametric Twisted Tower', buildTwistingTower, ['office_tower'], 5),
  entry('hexGridDiagridTower', 'Honeycomb Hex-Grid Tower', 'Hexagonal Diagrid Facade', buildHexGridTower, ['office_tower'], 5),
  entry('slopedAtriumCrownTower', 'Sloped Atrium-Crown Tower', 'Late-Modern Sheared Tower', buildSlopedTopTower, ['office_tower'], 3),
  entry('greenTerracedOffice', 'Green-Terraced Garden Office', 'Biophilic Stepped Terraces', buildGreenTerracedOffice, ['office_tower', 'business_park'], 4),
  entry('crossBracedExoTower', 'Cross-Braced Exoskeleton Tower', 'Structural Expressionist', buildCrossBracedTower, ['office_tower'], 3),
  entry('brickTimberLoftOffice', 'Brick-and-Timber Loft Office', 'Warehouse Conversion Creative Office', buildBrickTimberCreative, ['office_tower', 'business_park'], 2),
  entry('skyBridgeTwinTowers', 'Sky-Bridge Twin Towers', 'Linked Twin-Tower Corporate', buildBridgeTwinTowers, ['office_tower'], 4),
  entry('taperedStoneObelisk', 'Tapered Stone Obelisk Tower', 'Monumental Tapered Tower', buildTaperedObelisk, ['office_tower'], 3),
  entry('streamlineModerneOffice', 'Streamline Moderne Rounded Office', 'Streamline Moderne', buildStreamlineOffice, ['office_tower', 'business_park'], 2),
  entry('cantileverBoxTower', 'Cantilevered Box Tower', 'Cantilevered Core Tower', buildCantileverBoxTower, ['office_tower'], 4),
  entry('atriumCourtyardOffice', 'Glass-Vaulted Atrium Office', 'Atrium Courtyard Office', buildAtriumCourtyardOffice, ['office_tower', 'business_park'], 3),
  entry('sailCrownTower', 'Sail-Crown Glass Tower', 'Sculpted Crown Skyscraper', buildSailCrownTower, ['office_tower'], 5),
  entry('doubleSkinLouvreTower', 'Double-Skin Louvre Tower', 'Ventilated Double-Skin Facade', buildDoubleSkinTower, ['office_tower'], 5),
  entry('solarFinTower', 'Solar-Fin Eco Tower', 'Photovoltaic Louvre Tower', buildSolarFinTower, ['office_tower', 'business_park'], 5),
  entry('steppedZigguratOffice', 'Stepped Ziggurat Office', 'Terraced Monumental Office', buildSteppedZiggurat, ['office_tower', 'business_park'], 3),
  entry('glassLanternTower', 'Glass Lantern Tower', 'Lantern-Crowned Octagonal Tower', buildGlassLanternTower, ['office_tower'], 4),
  entry('postmodernGabledTower', 'Postmodern Gabled-Top Tower', 'Postmodern Classicism', buildPostmodernGabledTower, ['office_tower'], 3),
  entry('stackedDrumTower', 'Stacked-Drum Tower', 'Offset Cylinder Tower', buildStackedDrumTower, ['office_tower'], 3),
  entry('massTimberMidrise', 'Mass-Timber Mid-Rise', 'Engineered Timber Office', buildMassTimberMidrise, ['office_tower', 'business_park'], 5),
  entry('needleObservationTower', 'Needle Tower with Observation Pod', 'Space-Age Observation Tower', buildNeedleObservationTower, ['office_tower'], 3),
  entry('containerCreativeOffice', 'Shipping-Container Creative Office', 'Stacked Container Studios', buildContainerOffice, ['business_park', 'office_tower'], 3),
  entry('pinwheelWingTower', 'Pinwheel-Wing Glass Tower', 'Pinwheel Plan Tower', buildPinwheelTower, ['office_tower'], 3),
  entry('tiltUpConcreteCampus', 'Tilt-Up Concrete Business Campus', 'Tilt-Up Panel Campus', buildTiltUpCampus, ['business_park', 'data_center'], 3),
  entry('courtyardResearchCampus', 'Courtyard Research Campus', 'Cloister-Plan Research Campus', buildCourtyardResearchCampus, ['business_park'], 3),
  entry('lakesideBridgeCampus', 'Lakeside Pavilion Campus', 'Waterside Campus with Bridges', buildLakesideCampus, ['business_park'], 4),
  entry('hillsideTerraceStartup', 'Hillside Terraced Startup Campus', 'Terraced Timber Campus', buildHillsideStartup, ['business_park'], 4),
  entry('glassLoopCampus', 'Glass Loop Campus', 'Low-Rise Glass Ring Campus', buildGlassLoopCampus, ['business_park'], 5),
  entry('villageGreenCampus', 'Village-Green Office Campus', 'Village-Style Office Cottages', buildVillageCampus, ['business_park'], 2),
  entry('chillerYardColoShed', 'Chiller-Yard Colocation Shed', 'Precast Colocation Hall', buildChillerYardShed, ['data_center'], 3),
  entry('towerDataCentre', 'Multi-Storey Tower Data Centre', 'Vertical Data Hall', buildTowerDataCentre, ['data_center', 'office_tower'], 4),
  entry('bermedVaultDataCentre', 'Grass-Roofed Berm Data Centre', 'Earth-Sheltered Data Vault', buildBermDataCentre, ['data_center'], 4),
  entry('liquidCoolingPodDataCentre', 'Liquid-Cooling Pod Data Centre', 'Immersion-Cooled Modular Pods', buildLiquidCoolingPods, ['data_center'], 5),
], YARDS);
