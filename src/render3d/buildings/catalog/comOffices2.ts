/**
 * 40 more offices, business parks & data centres (second catalog wave). Registered via COM_OFFICES2_CATALOG.
 *
 * Twenty towers with distinct crowns and massings, ten low campuses and ten data halls with cooling plant.
 * Curtain walls go through emitCurtainRingStack (mullions near, ribbons far); office windows glow in the
 * 0.12-0.228 band, beacons use 0.9-2.0, steady accents 2.5+; a dark (unpowered or boarded) lot emits nothing.
 * All randomness is lot.r(5600..5699).
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { AVIATION_BEACON_EMIS } from '../../materials3d.ts';
import {
  FLOOR_H,
  bench,
  car,
  clockFace,
  detail,
  farOnly,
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
  windowsAround,
  type Frame,
  type Lot,
  type RGB,
} from '../kit.ts';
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
  /** Usable half extents (campus layouts are written in fractions of these). */
  X: number;
  Z: number;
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
    seed: lot.tx * prime + lot.ty * 41 + prime,
    k: foot * lv,
    R: Math.min(a * 0.6, 0.72),
    X: lot.hu - 0.04,
    Z: lot.hv - 0.04,
  };
}

/** Floors for this lot: `base` floors at level 2 on a single tile, scaled by level and footprint. */
const floorsOf = (c: C, base: number, min = 3): number => Math.max(min, Math.round(base * c.k));
const col = (c: C, hex: string): RGB => c.wc(rgb(hex));
/** Weathered curtain glass with the faint lit-tint that keeps it reflective by day. */
const glassOf = (c: C, hex: string, tint: RGB = COOL_LIT): RGB => dayGlassTint(c.wc(rgb(hex)), tint, c.on, 0.15);

/**
 * Office-band glow for hand-built window number `i` (0 when the lot is dark). Every window needs its own value: the
 * night shader tosses its on/off coin per (tile, value, colour), so one shared value blacks out a whole building.
 * `late` is the share that keeps late-shift hours; the rest mostly switch off towards midnight.
 */
function winGlow(c: C, i: number, late = 0.4): number {
  if (!c.on) return 0;
  const h = (c.lot.r(5645) + i * 0.618034) % 1;
  const k = (i * 0.754878) % 1;
  return h < late ? 0.2 + k * 0.014 : 0.158 + k * 0.036;
}

/** Rectangle ring (decreasing-theta winding) centred at (cu, cv), optionally rotated about its centre. */
function rect(cu: number, cv: number, hw: number, hd: number, rot = 0): Pt2[] {
  const base: Pt2[] = [[hw, hd], [hw, -hd], [-hw, -hd], [-hw, hd]];
  const cs = Math.cos(rot), sn = Math.sin(rot);
  return base.map(([x, z]): Pt2 => [cu + x * cs - z * sn, cv + x * sn + z * cs]);
}

/** Paved lot pad (top at Y0). */
function ground(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, col(c, hex), 0, Y0);
}

interface ShaftOpts {
  tint?: RGB;
  top?: string;
  seed?: number;
  masonry?: boolean;
  floors?: number;
  mull?: number;
}

/** Curtain-wall shaft (one band per floor, wide panes so night windows read). Returns the roof top y. */
function shaft(c: C, ring: (t: number) => Pt2[], y: number, H: number, frameHex: string, glassHex: string, o: ShaftOpts = {}): number {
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
    o.masonry ?? false,
    o.mull ?? (o.masonry ? 0.22 : 0.09)
  );
}

/** Solid loft between two rings (walls + top cap). */
function loft(c: C, bot: Pt2[], top: Pt2[], y0: number, y1: number, hex: string, capHex?: string): void {
  emitLoft(c.f, c.f.b.s, bot, top, y0, y1, col(c, hex), capHex ? col(c, capHex) : undefined);
}

/** Wall box with window rows; returns the roof y. */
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
  o: { roofHex?: string; bays?: number; winH?: number; sides?: number[]; seed?: number; sill?: string; lintel?: string; wFrac?: number } = {}
): number {
  const { f } = c;
  const H = floors * FLOOR_H + 0.02;
  f.rbox(f.b.s, u0, v0, u1, v1, y, H, col(c, wallHex), { top: col(c, o.roofHex ?? '#8b8c8a') });
  windowsAround(
    f,
    u0,
    v0,
    u1,
    v1,
    rowYs(y + 0.008, floors, FLOOR_H, 0.024),
    c.seed + (o.seed ?? 0),
    {
      lit: c.on ? c.lot.lit : 0,
      winH: o.winH ?? 0.056,
      wFrac: o.wFrac ?? 0.68,
      col: col(c, glassHex),
      office: true,
      bays: o.bays,
      sill: o.sill ? col(c, o.sill) : null,
      lintel: o.lintel ? col(c, o.lintel) : null,
    },
    o.sides ?? [0, 1, 2, 3]
  );
  return y + H;
}

/** Glazed lobby on the front (+v) wall plane `v`, with a flat canopy. */
function lobby(c: C, v: number, halfW: number, y: number, h: number, canopyHex = '#9aa3ad', glassHex = '#4d6f86', cu = 0): void {
  const { f } = c;
  f.face(f.b.g, cu, v, 0, 1, -halfW, halfW, y + 0.004, y + h, glassOf(c, glassHex, WARM_LIT), c.on ? GLOW : 0, 0.008);
  f.rbox(f.b.m, cu - halfW - 0.02, v + 0.004, cu + halfW + 0.02, v + 0.06, y + h, 0.011, col(c, canopyHex));
  doorTrimAt(f, cu, v, 0, 1, y + 0.004, 0.07, Math.min(0.08, h - 0.014), rgb('#33414e'), 0.008, { trim: col(c, '#dfe2de'), hood: false, step: true });
  detail(f, () => {
    for (const t of [-halfW, 0, halfW]) f.box(f.b.m, cu + t, y + 0.004, v + 0.014, 0.006, h - 0.004, 0.0065, col(c, '#4c535b'));
  });
}

/** Flat-roof dressing: bright parapet, dark membrane, plant penthouse and a couple of units. Returns the plant top. */
function roofPlant(
  c: C,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  o: { par?: string; plant?: string; plantH?: number; units?: number; noParapet?: boolean } = {}
): number {
  const { f } = c;
  const w = u1 - u0, d = v1 - v0;
  if (!o.noParapet && w > 0.14 && d > 0.14) {
    parapet(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, y, 0.02, 0.014, col(c, o.par ?? '#e8e6e0'));
    f.flat(f.b.s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, y + 0.0035, col(c, '#464d56'));
  }
  const ph = o.plantH ?? 0.055;
  let top = y;
  if (w > 0.24 && d > 0.24) {
    const pw = w * 0.22, pd = d * 0.18;
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2 - d * 0.12;
    f.rbox(f.b.s, cu - pw, cv - pd, cu + pw, cv + pd, y + 0.0035, ph, col(c, o.plant ?? '#aeb4ba'), { top: col(c, '#d4d8dc') });
    detail(f, () => {
      for (let i = 0; i < 2; i++) {
        const ly = y + 0.016 + i * ph * 0.34;
        f.face(f.b.m, cu, cv + pd, 0, 1, -pw * 0.72, pw * 0.72, ly, ly + 0.006, col(c, '#5c646d'), 0, 0.004);
      }
    });
    top = y + 0.0035 + ph;
  }
  const n = o.units ?? 2;
  for (let i = 0; i < n; i++) {
    const uu = u0 + w * (0.2 + 0.6 * ((i + 0.5) / n));
    hvac(f, uu, v0 + d * 0.76, y + 0.0035, Math.min(0.08, w * 0.14), Math.min(0.06, d * 0.1), 0.03 + 0.008 * (i % 2), col(c, '#c4c8cb'));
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

/** Steady lit box (lantern, light strip); plain painted box when dark. */
function glowBar(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, hex: string, darkHex = '#c9ccce'): void {
  const { f } = c;
  if (c.on) f.rbox(f.b.e, u0, v0, u1, v1, y, h, rgb(hex), { e: ACCENT });
  else f.rbox(f.b.m, u0, v0, u1, v1, y, h, col(c, darkHex));
}

/** Small trees on the listed spots (skipped on a boarded lot). */
function trees(c: C, spots: Pt2[], s = 0.45, conifer = false, y = Y0): void {
  if (c.boarded) return;
  spots.forEach(([u, v], i) => c.f.tree(u, v, s + 0.04 * (i % 3), (i * 0.37 + 0.13) % 1, conifer, y));
}

/** Paved forecourt: trees in planters and lamps wherever the footprint half extents (ku, kv) leave room. */
function plaza(c: C, ku: number, kv: number, pavingHex = '#bdb6a8', conifer = false): void {
  const { f, hu, hv } = c;
  ground(c, pavingHex);
  const eu = hu - 0.13, ev = hv - 0.13;
  const spots: Pt2[] = [[-eu, ev], [eu, ev], [-eu, -ev], [eu, -ev]];
  if (hu > 0.8) spots.push([-eu * 0.5, ev], [eu * 0.5, ev], [-eu * 0.5, -ev], [eu * 0.5, -ev]);
  if (hv > 0.8) spots.push([-eu, 0], [eu, 0]);
  const free = spots.filter(([u, v]) => Math.abs(u) > ku + 0.08 || Math.abs(v) > kv + 0.08);
  for (const [u, v] of free) detail(f, () => f.box(f.b.s, u, Y0, v, 0.09, 0.016, 0.09, col(c, '#d5cdba'), { top: col(c, '#4c8a3c') }));
  trees(c, free, 0.42, conifer, Y0 + 0.016);
  if (!c.boarded && kv < hv - 0.16) {
    lampPost(f, -Math.min(ku, hu - 0.2), hv - 0.06, Y0, 0.09, c.on);
    lampPost(f, Math.min(ku, hu - 0.2), hv - 0.06, Y0, 0.09, c.on);
  }
}

/** A planted roof terrace framed by a white parapet. */
function gardenRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number): void {
  const { f } = c;
  if (u1 - u0 < 0.09 || v1 - v0 < 0.09) return;
  parapet(f, u0, v0, u1, v1, y, 0.018, 0.012, col(c, '#f1efe8'));
  f.rbox(f.b.s, u0 + 0.016, v0 + 0.016, u1 - 0.016, v1 - 0.016, y, 0.009, col(c, '#4f8a3e'), { top: col(c, '#69a84c') });
  detail(f, () => {
    const n = Math.max(1, Math.min(3, Math.floor((u1 - u0) / 0.09)));
    for (let i = 0; i < n; i++) {
      const uu = u0 + (u1 - u0) * ((i + 0.5) / n);
      f.dome(f.b.s, uu, y + 0.009, (v0 + v1) / 2, 0.024, col(c, i % 2 ? '#3f7c35' : '#5c9a42'), 6, 2, 1.1);
    }
  });
}

type V3 = [number, number, number];
/** Quad / triangle in local (u, y, v) coordinates, re-ordered if needed so its normal faces `out`. */
function oq(f: Frame, bat: Frame['b']['s'], pts: V3[], out: V3, colr: RGB, e = 0): void {
  const [a, b, c2, d] = pts;
  const last = pts.length === 3 ? c2 : d;
  const n: V3 = [
    (b[1] - a[1]) * (last[2] - a[2]) - (b[2] - a[2]) * (last[1] - a[1]),
    (b[2] - a[2]) * (last[0] - a[0]) - (b[0] - a[0]) * (last[2] - a[2]),
    (b[0] - a[0]) * (last[1] - a[1]) - (b[1] - a[1]) * (last[0] - a[0]),
  ];
  const fwd = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0;
  if (pts.length === 3) {
    if (fwd) f.tri(bat, a, b, c2, colr, e);
    else f.tri(bat, a, c2, b, colr, e);
  } else if (fwd) f.quad(bat, a, b, c2, d, colr, e);
  else f.quad(bat, a, d, c2, b, colr, e);
}

/** A still-water basin with a stone coping (four thin boxes, so the water is never covered). */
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

/* ------------------------------------------------------------------------------------------ */
/* Towers 1-10                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/** Pagoda-tiered office tower: glazed tiers separated by flaring green-tile eaves, gilt finial. */
function buildPagodaOffice(lot: Lot): void {
  const c = mk(lot, 211);
  const { f } = c;
  const R = Math.min(c.R * 0.86, c.a - 0.12);
  plaza(c, R * 1.3, R * 1.3, '#c9bfa8', true);
  f.rbox(f.b.s, -R * 1.18, -R * 1.18, R * 1.18, R * 1.18, Y0, 0.05, col(c, '#a39a88'), { top: col(c, '#cfc6b0') });
  const tiers = 4 + (lot.r(5600) > 0.5 ? 1 : 0);
  const per = Math.max(2, Math.round(c.k * 2.3));
  let y = Y0 + 0.05;
  let h = R * 0.94;
  for (let i = 0; i < tiers; i++) {
    const hw = h;
    y = shaft(c, () => rect(0, 0, hw, hw), y, per * 0.095, '#b5523c', '#41687c', { masonry: true, tint: WARM_LIT, seed: i * 7, top: '#8c3f2f' });
    const out = Math.min(hw * 1.34, c.a - 0.03);
    loft(c, rect(0, 0, out, out), rect(0, 0, out * 0.97, out * 0.97), y + 0.004, y + 0.018, '#e2b64a');
    loft(c, rect(0, 0, out * 0.97, out * 0.97), rect(0, 0, hw * 0.78, hw * 0.78), y + 0.018, y + 0.066, '#2f7d68', '#256352');
    const ey = y + 0.008;
    detail(f, () => {
      for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        emitStrut(f, f.b.m, [su * out * 0.93, ey, sv * out * 0.93], [su * out * 0.985, ey + 0.04, sv * out * 0.985], 0.006, col(c, '#f0c85a'));
      }
    });
    if (c.on && i % 2 === 0) {
      for (const su of [-1, 1]) f.box(f.b.e, su * out * 0.86, y - 0.024, out * 0.86, 0.018, 0.024, 0.018, rgb('#ffb04a'), { e: ACCENT });
    }
    y += 0.064;
    h *= 0.87;
  }
  f.cyl(f.b.m, 0, y, 0, h * 0.3, 0.04, col(c, '#d9a93a'), 8, h * 0.12);
  for (let i = 0; i < 4; i++) f.cyl(f.b.m, 0, y + 0.04 + i * 0.026, 0, 0.022 - i * 0.003, 0.011, col(c, '#f0c85a'), 8);
  beaconAt(c, 0, 0, y + 0.04, 0.12);
  lobby(c, R * 1.18, 0.07, Y0 + 0.05, 0.07, '#b5523c');
}

/** Top-heavy inverted pyramid: every two floors the concrete plate steps further out over the plaza. */
function buildInvertedPyramid(lot: Lot): void {
  const c = mk(lot, 223);
  const { f } = c;
  const R = Math.min(c.R * 1.1, c.a - 0.08);
  plaza(c, R, R, '#b7b0a2');
  const steps = Math.max(5, Math.round(5 * c.k));
  const h0 = R * 0.44, h1 = R;
  let y = shaft(c, () => rect(0, 0, h0 * 0.8, h0 * 0.8), Y0, 0.2, '#b9b2a2', '#3e5566', { seed: 3 });
  for (let i = 0; i < steps; i++) {
    const h = h0 + ((h1 - h0) * i) / (steps - 1);
    y = shaft(c, () => rect(0, 0, h, h), y, 0.2, '#e0d9c8', '#37586e', { seed: 11 + i * 5, top: '#cfc8b6', mull: 0.14 });
  }
  roofPlant(c, -h1, -h1, h1, h1, y, { par: '#f1ebdd', units: 3, plantH: 0.07 });
  flagPole(f, -h1 * 0.7, h1 * 0.6, y, 0.14, col(c, '#b8433a'));
  lobby(c, h0 * 0.8, h0 * 0.5, Y0, 0.13, '#8d877a');
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.box(f.b.s, s * h0 * 1.5, Y0, h1 * 0.55, 0.05, 0.02, 0.16, col(c, '#8d877a'), { top: col(c, '#4c8a3c') });
      bench(f, s * h0 * 1.5, h1 * 0.95, true, Y0);
    }
  });
}

/** Globe-crowned assurance tower: Edwardian stone block, corner turrets and a lit globe on a colonnaded drum. */
function buildGlobeAssurance(lot: Lot): void {
  const c = mk(lot, 227);
  const { f } = c;
  const w = Math.min(c.R * 1.2, c.hu - 0.08), d = Math.min(c.R * 0.95, c.hv - 0.1);
  plaza(c, w, d, '#c2b9a6');
  const n = floorsOf(c, 5, 4);
  const y1 = winBox(c, -w, -d, w, d, Y0, n, '#d9cbaa', '#40586c', { roofHex: '#8a8578', sill: '#b8a988', lintel: '#efe3c6' });
  parapet(f, -w, -d, w, d, y1, 0.028, 0.02, col(c, '#efe3c6'));
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const u = su * (w - 0.05), v = sv * (d - 0.05);
    f.cyl(f.b.s, u, y1, v, 0.04, 0.08, col(c, '#e6d9ba'), 8);
    f.dome(f.b.s, u, y1 + 0.08, v, 0.044, col(c, '#5d9c8a'), 8, 3, 1.1);
  }
  const tw = Math.min(w, d) * 0.55;
  const tn = floorsOf(c, 6, 4);
  const top = shaft(c, () => rect(0, 0, tw, tw), y1, tn * 0.1, '#d9cbaa', '#40586c', { masonry: true, tint: WARM_LIT, seed: 9, top: '#b8a988' });
  loft(c, rect(0, 0, tw * 1.12, tw * 1.12), rect(0, 0, tw * 1.12, tw * 1.12), top + 0.004, top + 0.026, '#efe3c6');
  const dy = top + 0.026;
  const r = tw * 0.82;
  f.cyl(f.b.s, 0, dy, 0, r * 0.55, 0.11, col(c, '#8a7a5c'), 10);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.cyl(f.b.s, Math.cos(a) * r * 0.8, dy, Math.sin(a) * r * 0.8, 0.012, 0.11, col(c, '#f4ead0'), 6);
  }
  f.cyl(f.b.s, 0, dy + 0.11, 0, r, 0.022, col(c, '#efe3c6'), 12);
  const gy = dy + 0.132 + r * 0.95;
  f.ellipsoid(f.b.s, 0, gy, 0, r, r, r, col(c, '#3d7fa8'), 14, 8);
  // gilt equator and meridians
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2, rr = r * 1.04;
    const gold = col(c, '#f0c04a');
    emitStrut(f, f.b.m, [Math.cos(a) * rr, gy, Math.sin(a) * rr], [Math.cos(b) * rr, gy, Math.sin(b) * rr], 0.006, gold);
    detail(f, () => {
      const p = (i / 16) * Math.PI * 2, q = ((i + 1) / 16) * Math.PI * 2;
      emitStrut(f, f.b.m, [Math.cos(p) * rr, gy + Math.sin(p) * rr, 0], [Math.cos(q) * rr, gy + Math.sin(q) * rr, 0], 0.0045, gold);
    });
  }
  if (c.on) f.cyl(f.b.e, 0, dy + 0.112 - 0.03, 0, r * 0.6, 0.02, rgb('#ffdc8a'), 10, r * 0.6, undefined, ACCENT);
  beaconAt(c, 0, 0, gy + r - 0.004, 0.06);
  lobby(c, d, 0.09, Y0, 0.12, '#8a7a5c');
}

/** Four-quadrant stair tower: four square shafts that climb like a spiral staircase, each with a roof garden. */
function buildQuadrantStair(lot: Lot): void {
  const c = mk(lot, 229);
  const { f } = c;
  const R = Math.min(c.R * 1.04, c.a - 0.08);
  plaza(c, R, R, '#c3c5bf');
  const q = R / 2;
  const base = floorsOf(c, 8, 6);
  const order: Pt2[] = [[-1, 1], [-1, -1], [1, -1], [1, 1]];
  const heights = [base + 6, base + 3, base + 9, base];
  const shift = Math.floor(lot.r(5601) * 2);
  let tallest = 0;
  let tu = 0, tv = 0;
  order.forEach(([su, sv], i) => {
    const n = heights[(i + shift * 2) % 4];
    const cu = su * (q + 0.004), cv = sv * (q + 0.004), h = q - 0.006;
    const top = shaft(c, () => rect(cu, cv, h, h), Y0, n * 0.1, '#e7e5de', i % 2 ? '#3d7d8c' : '#35697f', { seed: i * 13, top: '#d9d6cc' });
    if (n === base + 9) {
      tallest = top; tu = cu; tv = cv;
      roofPlant(c, cu - h, cv - h, cu + h, cv + h, top, { par: '#f4f2ea', units: 1 });
    } else gardenRoof(c, cu - h + 0.006, cv - h + 0.006, cu + h - 0.006, cv + h - 0.006, top);
  });
  f.cyl(f.b.m, tu, tallest, tv, 0.008, 0.2, col(c, '#d8dcdf'), 6, 0.003);
  beaconAt(c, tu, tv, tallest + 0.2, 0.02);
  lobby(c, R, 0.1, Y0, 0.12, '#f1efe8', '#4d6f86', q);
}

/** Saw-tooth facade tower: bronze glass folded into angled bay windows on all four sides. */
function buildSawtoothBay(lot: Lot): void {
  const c = mk(lot, 233);
  const R = Math.min(c.R * 0.84, c.a - 0.1);
  plaza(c, R * 1.25, R * 1.25, '#bfb6a6');
  const teeth = R > 0.4 ? 3 : 2;
  const ringAt = (h: number): Pt2[] => {
    const corners: Pt2[] = [[h, h], [h, -h], [-h, -h], [-h, h]];
    const out: Pt2[] = [];
    const depth = h * 0.16;
    for (let i = 0; i < 4; i++) {
      const p = corners[i], q = corners[(i + 1) % 4];
      const nu = (p[0] + q[0]) / (2 * h), nv = (p[1] + q[1]) / (2 * h);
      for (let t = 0; t < teeth; t++) {
        const s0 = t / teeth, s1 = (t + 0.78) / teeth;
        out.push([p[0] + (q[0] - p[0]) * s0, p[1] + (q[1] - p[1]) * s0]);
        out.push([p[0] + (q[0] - p[0]) * s1 + nu * depth, p[1] + (q[1] - p[1]) * s1 + nv * depth]);
      }
    }
    return out;
  };
  const podTop = shaft(c, () => rect(0, 0, R * 1.24, R * 1.24), Y0, 0.2, '#4a3d33', '#7a6648', { tint: WARM_LIT, seed: 5 });
  const n = floorsOf(c, 14, 10) + Math.floor(lot.r(5602) * 3);
  const top = shaft(c, () => ringAt(R), podTop, n * 0.1, '#d9c7a2', '#8a6a3c', { tint: WARM_LIT, seed: 17, top: '#c8b48c' });
  const crown = shaft(c, () => ringAt(R * 0.72), top, 0.2, '#d9c7a2', '#8a6a3c', { tint: WARM_LIT, seed: 41, top: '#c8b48c' });
  roofPlant(c, -R * 0.62, -R * 0.62, R * 0.62, R * 0.62, crown, { units: 1, noParapet: true });
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    c.f.box(c.f.b.m, su * R * 0.92, top, sv * R * 0.92, 0.014, 0.12, 0.014, col(c, '#e8d4a6'));
  }
  beaconAt(c, R * 0.3, -R * 0.3, crown + 0.02, 0.1);
  lobby(c, R * 1.24, 0.1, Y0, 0.13, '#d9c7a2');
}

/** Floating-halo tower: an oval glass shaft threaded through thin white sun-shade rings, lit crown halo. */
function buildHaloRings(lot: Lot): void {
  const c = mk(lot, 239);
  const { f } = c;
  const ru = Math.min(c.R * 0.8, c.a - 0.1), rv = ru * 0.68;
  plaza(c, ru * 1.4, rv * 1.6, '#c6cacc');
  const n = floorsOf(c, 15, 11);
  const H = n * 0.1;
  pool(c, -ru * 1.2, -rv * 1.3, ru * 1.2, rv * 1.3, Y0, '#62aecb');
  const top = shaft(c, () => regularRing(14, ru, rv), Y0, H, '#eef1f3', '#3d8fae', { seed: 7, top: '#e4e8ea' });
  const marks = [0.18, 0.36, 0.55, 0.7, 0.84];
  marks.forEach((m, i) => {
    const grow = 1.2 + 0.1 * (i % 3);
    const oy = Math.sin(i * 2.1) * rv * 0.08;
    const ring = regularRing(18, Math.min(ru * grow, c.a - 0.04), rv * grow, 0, 0, oy);
    loft(c, ring, ring, Y0 + H * m, Y0 + H * m + 0.022, '#fbfbf8', '#dfe3e4');
  });
  for (const su of [-1, 1]) f.cyl(f.b.m, su * ru * 0.72, top, 0, 0.009, 0.14, col(c, '#e8ecee'), 6);
  const hy = top + 0.14;
  const halo = regularRing(18, ru * 1.05, rv * 1.15);
  halo.forEach((p, i) => {
    const q = halo[(i + 1) % halo.length];
    emitStrut(f, c.on ? f.b.e : f.b.m, [p[0], hy, p[1]], [q[0], hy, q[1]], 0.011, c.on ? rgb('#cdeeff') : col(c, '#eef1f3'), c.on ? ACCENT : 0);
  });
  f.cyl(f.b.s, 0, top, 0, rv * 0.5, 0.04, col(c, '#b9c0c6'), 10);
  lobby(c, rv, 0.08, Y0 + 0.012, 0.1, '#fbfbf8');
}

/** Four-leaf cylinder tower: four round glass drums of different heights huddled round a core. */
function buildCloverDrums(lot: Lot): void {
  const c = mk(lot, 241);
  const { f } = c;
  const R = Math.min(c.R * 1.08, c.a - 0.08);
  plaza(c, R, R, '#c7c0b0');
  const r = R * 0.45, d = R - r;
  const base = floorsOf(c, 12, 8);
  const lobes: Array<[number, number, number]> = [[0, d, base], [d, 0, base + 2], [0, -d, base + 5], [-d, 0, base + 3]];
  lobes.forEach(([cu, cv, n], i) => {
    const top = shaft(c, () => regularRing(10, r, r, Math.PI / 10, cu, cv), Y0, n * 0.1, '#efece4', '#2f6f8f', { seed: i * 11, top: '#e2ded2' });
    f.cyl(f.b.s, cu, top, cv, r * 0.82, 0.022, col(c, '#c4a46a'), 10);
    f.cyl(f.b.s, cu, top + 0.022, cv, r * 0.55, 0.018, col(c, '#e8e0cc'), 10);
    if (i === 2) beaconAt(c, cu, cv, top + 0.04, 0.12);
  });
  const coreTop = Y0 + (base + 6) * 0.1;
  f.rbox(f.b.s, -r * 0.36, -r * 0.36, r * 0.36, r * 0.36, Y0, coreTop - Y0 + 0.04, col(c, '#d8d2c2'), { top: col(c, '#b9b2a0') });
  glowBar(c, -r * 0.15, -r * 0.15, r * 0.15, r * 0.15, coreTop + 0.048, 0.016, '#ffd890'); // small lantern; a full-core slab bloomed into a bright square
  lobby(c, R, 0.08, Y0, 0.11, '#c4a46a');
}

/** Leaning gateway twins: two tilted glass towers that lean toward each other across a central plaza. */
function buildLeaningGate(lot: Lot): void {
  const c = mk(lot, 251);
  const { f } = c;
  const R = Math.min(c.R * 1.2, c.a - 0.06);
  const hw = R * 0.27, hd = R * 0.42, off = R - hw;
  const lean = off - hw - 0.035;
  plaza(c, R, hd + 0.05, '#c2bcae');
  const n = floorsOf(c, 13, 9);
  const H = n * 0.1;
  for (const s of [-1, 1]) {
    const top = shaft(c, (t) => rect(s * (off - lean * t), 0, hw, hd), Y0, H, s < 0 ? '#c9a24e' : '#d9dde0', '#35546e', { seed: s + 5, top: '#e2e4e4' });
    const cu = s * (off - lean);
    parapet(f, cu - hw + 0.004, -hd + 0.004, cu + hw - 0.004, hd - 0.004, top, 0.022, 0.014, col(c, '#f1f0ea'));
    f.cyl(f.b.s, cu, top, 0, hw * 0.6, 0.012, col(c, '#59636c'), 12);
    f.cyl(f.b.s, cu, top + 0.012, 0, hw * 0.34, 0.004, col(c, '#f2c84b'), 12);
    beaconAt(c, cu + s * hw * 0.6, -hd * 0.7, top + 0.02, 0.05);
    // bright leading edges make the lean read from the iso view
    for (const sv of [-1, 1]) {
      emitStrut(f, f.b.m, [s * (off + hw), Y0, sv * hd], [s * (off - lean + hw), Y0 + H, sv * hd], 0.009, col(c, '#f4f5f2'));
    }
  }
  fountain(f, 0, 0, Math.min(0.08, lean + 0.02), Y0, c.on);
  lobby(c, hd, hw * 0.6, Y0, 0.08, '#8d949a', '#4d6f86', -off + 0.01);
  lobby(c, hd, hw * 0.6, Y0, 0.08, '#8d949a', '#4d6f86', off - 0.01);
}

/** Hanging-floor mast tower: two stacks of office floors slung from a concrete core, open plaza underneath. */
function buildHungMast(lot: Lot): void {
  const c = mk(lot, 257);
  const { f } = c;
  const hw = Math.min(c.R * 1.0, c.hu - 0.1), hd = Math.min(c.R * 0.7, c.hv - 0.12);
  plaza(c, hw, hd, '#c4c2ba');
  const cw = hw * 0.22;
  const half = Math.max(3, Math.round(floorsOf(c, 12, 8) / 2));
  const y1 = 0.24;
  const y2 = y1 + half * 0.1 + 0.11;
  const core = y2 + half * 0.1 + 0.2;
  f.rbox(f.b.s, -cw, -hd * 0.55, cw, hd * 0.55, Y0, core - Y0, col(c, '#d9d5c9'), { top: col(c, '#b4afa1') });
  for (const [i, y] of [y1, y2].entries()) {
    const top = shaft(c, () => rect(0, 0, hw, hd), y, half * 0.1, '#e6e8e6', '#3c7590', { seed: 7 + i * 19, top: '#9aa1a6' });
    loft(c, rect(0, 0, hw * 1.04, hd * 1.04), rect(0, 0, hw * 1.04, hd * 1.04), y - 0.022, y - 0.004, '#c23b2e');
    if (i === 1) gardenRoof(c, cw + 0.012, -hd + 0.012, hw - 0.012, hd - 0.012, top);
    if (i === 1) roofPlant(c, -hw, -hd, -cw - 0.012, hd, top, { units: 2 });
  }
  const red = col(c, '#c23b2e');
  for (const sv of [-hd - 0.014, hd + 0.014]) {
    const bv = sv * 0.98;
    emitStrut(f, f.b.m, [-hw, y2 - 0.014, bv], [0, core - 0.03, sv * 0.6], 0.008, red);
    emitStrut(f, f.b.m, [hw, y2 - 0.014, bv], [0, core - 0.03, sv * 0.6], 0.008, red);
    emitStrut(f, f.b.m, [-hw, y1 - 0.014, bv], [0, y2 - 0.04, sv], 0.008, red);
    emitStrut(f, f.b.m, [hw, y1 - 0.014, bv], [0, y2 - 0.04, sv], 0.008, red);
    for (const su of [-hw, hw]) emitStrut(f, f.b.m, [su, y1 - 0.014, bv], [su, y2 + half * 0.1, bv], 0.0055, red);
  }
  f.rbox(f.b.m, -cw - 0.05, -hd * 0.6, cw + 0.05, hd * 0.6, core, 0.035, red);
  beaconAt(c, 0, 0, core + 0.035, 0.11);
  lobby(c, hd * 0.55, cw * 0.8, Y0, 0.11, '#c23b2e', '#6a93a8');
}

/** Inside-out services tower: glass floors wrapped in steel lift and stair towers, coloured ducts and roof cranes. */
function buildServicesExposed(lot: Lot): void {
  const c = mk(lot, 263);
  const { f } = c;
  const R = Math.min(c.R * 0.98, c.a - 0.08);
  const hw = R * 0.66;
  plaza(c, R, R, '#b9b7b0');
  const n = floorsOf(c, 12, 8);
  const top = shaft(c, () => rect(0, 0, hw, hw), Y0, n * 0.1, '#aab2b8', '#2f6784', { seed: 9, top: '#8f979d' });
  const tr = R * 0.17;
  const steel = col(c, '#d8dde0');
  const spots: Array<[number, number, number]> = [[-1, 1, 0.14], [1, 1, -0.16], [1, -1, 0.22], [-1, -1, 0.04]];
  for (const [su, sv, extra] of spots) {
    const u = su * (R - tr), v = sv * (R - tr);
    const h = top - Y0 + extra;
    f.cyl(f.b.m, u, Y0, v, tr, h, steel, 8);
    const collars = Math.floor(h / 0.14);
    for (let i = 1; i <= collars; i++) f.cyl(f.b.m, u, Y0 + i * 0.14 - 0.01, v, tr * 1.12, 0.014, col(c, '#8b949b'), 8);
    f.rbox(f.b.s, u - tr * 0.8, v - tr * 0.8, u + tr * 0.8, v + tr * 0.8, Y0 + h, 0.045, col(c, '#eef1f2'), { top: col(c, '#aab2b8') });
    glowBar(c, u - 0.006, v + sv * tr * 1.0 - 0.006, u + 0.006, v + sv * tr * 1.0 + 0.006, Y0 + 0.2, h - 0.3, '#8fe3ff');
  }
  const ducts = ['#2f74c4', '#f0b52e', '#3f9a58'];
  ducts.forEach((hex, i) => {
    const u = -hw * 0.45 + i * hw * 0.45;
    f.cyl(f.b.m, u, Y0, hw + 0.03, 0.022, top - Y0 + 0.03 + i * 0.02, col(c, hex), 6);
    f.cyl(f.b.m, u, top + 0.03 + i * 0.02, hw + 0.03, 0.03, 0.02, col(c, hex), 6);
  });
  roofPlant(c, -hw, -hw, hw, hw, top, { par: '#c9ced2', units: 2 });
  const yel = col(c, '#f2b32a');
  for (const [su, sv] of [[-1, -1], [1, 1]]) {
    const u = su * hw * 0.55, v = sv * hw * 0.2;
    f.box(f.b.m, u, top, v, 0.022, 0.18, 0.022, yel);
    emitStrut(f, f.b.m, [u - su * hw * 0.35, top + 0.18, v], [u + su * (R - hw * 0.55) * 0.9, top + 0.18, v], 0.008, yel);
  }
  beaconAt(c, -hw * 0.55, -hw * 0.2, top + 0.188, 0.03);
  lobby(c, hw, hw * 0.3, Y0, 0.11, '#2f74c4');
}

/* ------------------------------------------------------------------------------------------ */
/* Towers 11-20                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** Folded-facet tower: eight-point glass plan whose points swap in and out as it climbs, like creased paper. */
function buildFoldedOrigami(lot: Lot): void {
  const c = mk(lot, 269);
  const { f } = c;
  const R = Math.min(c.R * 0.96, c.a - 0.08);
  plaza(c, R, R, '#bcc1c6');
  const n = floorsOf(c, 15, 11);
  const folds = 3;
  const pts = (t: number, scale = 1): Pt2[] => {
    const s = Math.cos(t * folds * Math.PI);
    const k = (1 - 0.14 * t) * scale;
    const out: Pt2[] = [];
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 4 - (i / 8) * Math.PI * 2;
      const r = R * k * (i % 2 === 0 ? 0.87 + 0.13 * s : 0.87 - 0.13 * s);
      out.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return out;
  };
  const top = shaft(c, pts, Y0, n * 0.1, '#e9eef2', '#4a9bb5', { seed: 13, top: '#dfe5e9' });
  // crease lines: the eight folded arrises drawn bright
  const seg = folds * 2;
  for (let i = 0; i < 8; i += 2) {
    for (let j = 0; j < seg; j++) {
      const t0 = j / seg, t1 = (j + 1) / seg;
      const p = pts(t0, 1.035)[i], q = pts(t1, 1.035)[i];
      emitStrut(f, f.b.m, [p[0], Y0 + n * 0.1 * t0, p[1]], [q[0], Y0 + n * 0.1 * t1, q[1]], 0.006, col(c, '#ffffff'));
    }
  }
  const rim = pts(1);
  const apex: V3 = [0, top + 0.13, 0];
  rim.forEach((p, i) => {
    const q = rim[(i + 1) % 8];
    const lift = i % 2 === 0 ? 0.07 : 0.015;
    const nextLift = i % 2 === 0 ? 0.015 : 0.07;
    oq(f, f.b.s, [[p[0], top + lift, p[1]], [q[0], top + nextLift, q[1]], apex], [p[0] + q[0], R, p[1] + q[1]], col(c, i % 2 ? '#b9c7d1' : '#eef3f6'));
    oq(f, f.b.s, [[p[0], top, p[1]], [q[0], top, q[1]], [q[0], top + nextLift, q[1]], [p[0], top + lift, p[1]]], [p[0] + q[0], 0, p[1] + q[1]], col(c, '#8fa6b4'));
  });
  if (c.on) f.box(f.b.e, 0, apex[1] - 0.008, 0, 0.022, 0.03, 0.022, rgb('#bfeaff'), { e: ACCENT });
  else f.box(f.b.m, 0, apex[1] - 0.008, 0, 0.022, 0.03, 0.022, col(c, '#d7dde1'));
  lobby(c, R * 0.74, 0.08, Y0, 0.11, '#e9eef2');
}

/** Looped cantilever: two glass towers joined at the top by an L-shaped bridge that turns over the plaza. */
function buildLoopedCantilever(lot: Lot): void {
  const c = mk(lot, 271);
  const { f } = c;
  const R = Math.min(c.R * 1.08, c.a - 0.07);
  const hw = R * 0.3, off = R - hw;
  plaza(c, R, R, '#b8b4aa');
  const n = floorsOf(c, 12, 9);
  const H = n * 0.1;
  const glass = '#415a6e', frame = '#cfd3d6';
  const topA = shaft(c, () => rect(-off, -off, hw, hw), Y0, H, frame, glass, { seed: 3, top: '#b9bfc4' });
  const topB = shaft(c, () => rect(off, off, hw, hw), Y0, H, frame, glass, { seed: 29, top: '#b9bfc4' });
  const aw = hw * 0.86;
  const by = Y0 + H - 0.24;
  // arm from tower A to the corner, then from the corner down to tower B
  const t1 = shaft(c, () => rect((-off + hw * 0.4 + off + aw) / 2, -off, (off + aw + off - hw * 0.4) / 2, aw), by, 0.3, frame, glass, { seed: 47, top: '#e6e9eb' });
  shaft(c, () => rect(off, (-off + aw + off - hw * 0.4) / 2, aw, (off - hw * 0.4 + off - aw) / 2), by, 0.3, frame, glass, { seed: 59, top: '#e6e9eb' });
  // diagonal structure drawn across the faces, the signature of a braced loop
  const steel = col(c, '#f4f6f7');
  for (const [u, v] of [[-off, -off], [off, off]] as Pt2[]) {
    const s = hw + 0.008;
    for (let y = Y0; y + 0.3 <= by + 0.001; y += 0.3) {
      emitStrut(f, f.b.m, [u - s, y, v + s], [u + s, y + 0.3, v + s], 0.0055, steel);
      emitStrut(f, f.b.m, [u + s, y, v + s], [u + s, y + 0.3, v - s], 0.0055, steel);
    }
  }
  glowBar(c, -off + hw, -off + aw - 0.004, off + aw, -off + aw + 0.012, by - 0.02, 0.016, '#ffd27a');
  roofPlant(c, -off - hw, -off - hw, -off + hw, -off + hw, topA, { units: 1, noParapet: true });
  roofPlant(c, off - hw, off - hw, off + hw, off + hw, topB, { units: 1, noParapet: true });
  beaconAt(c, off, -off, t1, 0.09);
  lobby(c, off + hw, hw * 0.6, Y0, 0.1, '#cfd3d6', '#4d6f86', off);
  pool(c, -off - hw * 0.5, off - hw * 0.5, -off + hw * 0.7, off + hw * 0.5, Y0);
}

/** Waisted hyperboloid tower: straight white lattice members cross into a pinched waist round a glass core. */
function buildHyperboloid(lot: Lot): void {
  const c = mk(lot, 277);
  const { f } = c;
  const R0 = Math.min(c.R * 0.98, c.a - 0.08);
  plaza(c, R0, R0, '#c5c2ba');
  const n = floorsOf(c, 14, 10);
  const H = n * 0.1;
  const delta = 1.9;
  const rAt = (t: number): number => R0 * Math.sqrt((1 - t) * (1 - t) + t * t + 2 * t * (1 - t) * Math.cos(delta));
  const top = shaft(c, (t) => regularRing(12, rAt(t) * 0.93, rAt(t) * 0.93), Y0, H, '#c9d0d5', '#2e6c8c', { seed: 21, top: '#aab4bb' });
  const white = col(c, '#fafaf6');
  const members = 12;
  const rs = R0 * 1.01;
  for (let i = 0; i < members; i++) {
    const a = (i / members) * Math.PI * 2;
    for (const dir of [-1, 1]) {
      const b = a + dir * delta;
      emitStrut(f, f.b.m, [Math.cos(a) * rs, Y0, Math.sin(a) * rs], [Math.cos(b) * rs, Y0 + H, Math.sin(b) * rs], 0.0058, white);
    }
  }
  const rim = regularRing(18, rs * 1.02, rs * 1.02);
  rim.forEach((p, i) => {
    const q = rim[(i + 1) % rim.length];
    emitStrut(f, f.b.m, [p[0], Y0 + H + 0.012, p[1]], [q[0], Y0 + H + 0.012, q[1]], 0.01, white);
  });
  f.cyl(f.b.s, 0, top, 0, R0 * 0.46, 0.05, col(c, '#8e979d'), 10, R0 * 0.34, col(c, '#d5dade'));
  glowBar(c, -0.014, -0.014, 0.014, 0.014, top + 0.05, 0.05, '#ffe2a0');
  beaconAt(c, 0, 0, top + 0.1, 0.08);
  lobby(c, R0 * 0.9, 0.08, Y0, 0.1, '#fafaf6');
}

/** Tulip-bud tower: a slim glazed stem opening into a swelling bud clasped by four white petals. */
function buildTulipBud(lot: Lot): void {
  const c = mk(lot, 281);
  const { f } = c;
  const R = Math.min(c.R * 0.94, c.a - 0.09);
  plaza(c, R, R, '#c1cabc');
  const stemN = floorsOf(c, 9, 7);
  const budN = Math.max(5, Math.round(6 * c.k));
  const rs = R * 0.44;
  f.cyl(f.b.s, 0, Y0, 0, R * 0.86, 0.03, col(c, '#e7e3d8'), 18);
  const stemTop = shaft(c, () => regularRing(10, rs, rs), Y0 + 0.03, stemN * 0.1, '#dfe4e0', '#3f7f74', { seed: 5 });
  const bud = (t: number): number => rs + (R - rs) * Math.sin(Math.PI * (0.06 + t * 0.74));
  const top = shaft(c, (t) => regularRing(12, bud(t), bud(t)), stemTop, budN * 0.1, '#f3ece0', '#8a4f6e', { seed: 33, tint: WARM_LIT, top: '#d6c3b8' });
  const rTop = bud(1);
  f.dome(f.b.g, 0, top, 0, rTop * 0.8, glassOf(c, '#c58aa4', WARM_LIT), 12, 4, 0.9, c.on ? GLOW : 0);
  const petal = col(c, '#fbf7f2');
  const tip = top + 0.2;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const ca = Math.cos(a), sa = Math.sin(a), px = -sa, pz = ca;
    const path: Array<[number, number, number]> = [
      [stemTop - 0.08, rs * 1.04, 0.012],
      [stemTop + budN * 0.035, bud(0.35) * 1.05, rs * 0.55],
      [stemTop + budN * 0.075, bud(0.75) * 1.05, rs * 0.42],
      [tip, rTop * 1.08, 0.008],
    ];
    for (let j = 0; j < path.length - 1; j++) {
      const [y0, r0, w0] = path[j], [y1, r1, w1] = path[j + 1];
      const quad: V3[] = [
        [ca * r0 - px * w0, y0, sa * r0 - pz * w0],
        [ca * r0 + px * w0, y0, sa * r0 + pz * w0],
        [ca * r1 + px * w1, y1, sa * r1 + pz * w1],
        [ca * r1 - px * w1, y1, sa * r1 - pz * w1],
      ];
      oq(f, f.b.s, quad, [ca, 0.3, sa], petal);
      oq(f, f.b.s, quad, [-ca, -0.3, -sa], shade(petal, 0.86));
    }
  }
  beaconAt(c, 0, 0, top + rTop * 0.72 - 0.006, 0.09);
  lobby(c, rs, 0.06, Y0 + 0.03, 0.09, '#f3ece0');
}

/** Copper-dome trust building: a banking-hall block with a round corner tower, dome and lantern. */
function buildCopperDomeTrust(lot: Lot): void {
  const c = mk(lot, 283);
  const { f, hu, hv } = c;
  ground(c, '#b7ad9b');
  const X = Math.min(c.X - 0.05, 1.15), Z = Math.min(c.Z - 0.08, 1.0);
  const rr = Math.min(X, Z) * 0.4;
  const n = floorsOf(c, 6, 5);
  const t = Math.min(X, Z) * 0.62;
  // L-shaped wings along the back and right edge
  const y1 = winBox(c, -X, -Z, X - rr, -Z + t, Y0, n, '#c99a72', '#3b5064', { roofHex: '#7d7a72', sill: '#efe0c4', lintel: '#efe0c4' });
  winBox(c, X - t, -Z + t, X, Z - rr, Y0, n - 1, '#c99a72', '#3b5064', { roofHex: '#7d7a72', sill: '#efe0c4', lintel: '#efe0c4', sides: [0, 1, 3], seed: 4 });
  parapet(f, -X, -Z, X - rr, -Z + t, y1, 0.026, 0.018, col(c, '#efe0c4'));
  const y2 = Y0 + (n - 1) * FLOOR_H + 0.02;
  parapet(f, X - t + 0.004, -Z + t + 0.004, X - 0.004, Z - rr, y2, 0.026, 0.018, col(c, '#efe0c4'));
  const cu = X - rr, cv = Z - rr;
  const th = (n + 2) * 0.1;
  const top = shaft(c, () => regularRing(12, rr, rr, 0, cu, cv), Y0, th, '#e8d9bc', '#3b5064', { masonry: true, tint: WARM_LIT, seed: 23, top: '#b9a98a' });
  f.cyl(f.b.s, cu, top, cv, rr * 1.1, 0.024, col(c, '#f4e8cc'), 16);
  f.cyl(f.b.s, cu, top + 0.024, cv, rr * 0.86, 0.09, col(c, '#e8d9bc'), 12);
  const copper = col(c, '#57a58c');
  f.dome(f.b.s, cu, top + 0.114, cv, rr * 0.94, copper, 14, 5, 1.15);
  const ly = top + 0.114 + rr * 0.94 * 1.15 - 0.012;
  f.cyl(f.b.s, cu, ly, cv, rr * 0.18, 0.06, col(c, '#f4e8cc'), 8);
  f.cyl(f.b.m, cu, ly + 0.06, cv, rr * 0.22, 0.07, copper, 8, 0.004);
  if (c.on) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    f.box(f.b.e, cu + Math.cos(a) * rr * 0.9, top + 0.05, cv + Math.sin(a) * rr * 0.9, 0.016, 0.028, 0.016, rgb('#ffcf7a'), { e: ACCENT });
  }
  roofPlant(c, -X, -Z, X - rr - 0.02, -Z + t, y1, { noParapet: true, units: 2 });
  lobby(c, -Z + t, Math.min(0.1, (X - t) * 0.4), Y0, 0.13, '#57a58c', '#4d6f86', -X * 0.4);
  trees(c, [[-X * 0.75, Z - 0.1], [-X * 0.25, Z - 0.1]], 0.45);
  detail(f, () => {
    car(f, -X * 0.5, (Z - t * 0.2) * 0.35, true, col(c, '#2f4a3a'), Y0);
    lampPost(f, -hu + 0.09, hv - 0.09, Y0, 0.1, c.on);
  });
}

/** Iron-oriel chambers: tall stone offices whose facades bulge with full-height glazed bay windows. */
function buildOrielChambers(lot: Lot): void {
  const c = mk(lot, 293);
  const { f, hu, hv } = c;
  const w = Math.min(hu * 0.8, 0.9), d = Math.min(hv * 0.54, 0.62);
  plaza(c, w, d + 0.08, '#aaa396');
  const n = floorsOf(c, 6, 5);
  const H = n * 0.11;
  f.rbox(f.b.s, -w, -d, w, d, Y0, H, col(c, '#b98d6a'), { top: col(c, '#6d675e') });
  const bays = w > 0.6 ? 5 : 3;
  const bw = (2 * w) / bays;
  const iron = col(c, '#ece3d0');
  for (const sv of [-1, 1]) {
    for (let i = 0; i < bays; i++) {
      const cu = -w + (i + 0.5) * bw;
      const half = bw * 0.36, out = 0.06;
      const ring: Pt2[] = sv > 0
        ? [[cu + half * 0.55, d + out], [cu + half, d - 0.004], [cu - half, d - 0.004], [cu - half * 0.55, d + out]]
        : [[cu + half, -d + 0.004], [cu + half * 0.55, -d - out], [cu - half * 0.55, -d - out], [cu - half, -d + 0.004]];
      shaft(c, () => ring, Y0 + 0.11, H - 0.13, '#ece3d0', '#3f5f70', { floors: n - 1, seed: i * 7 + sv, tint: WARM_LIT, top: '#4f7a6b', mull: 0.08 });
    }
    // slim stone buttress piers between the oriels, rising into pinnacles
    for (let i = 0; i <= bays; i++) {
      const pu = Math.max(-w + 0.012, Math.min(w - 0.012, -w + i * bw));
      f.rbox(f.b.s, pu - 0.016, sv * d - 0.016, pu + 0.016, sv * d + 0.016, Y0, H + 0.05, col(c, '#d5b08a'));
      f.cyl(f.b.s, pu, Y0 + H + 0.05, sv * d, 0.02, 0.07, iron, 4, 0.002);
    }
  }
  windowsAround(f, -w, -d, w, d, rowYs(Y0 + 0.008, n, 0.11, 0.028), c.seed, {
    lit: c.on ? lot.lit : 0, winH: 0.064, wFrac: 0.62, col: col(c, '#3f5f70'), office: true, bays: Math.max(3, Math.round(d * 7)), sill: iron,
  }, [1, 3]);
  pitchedRoof(f, -w + 0.02, -d + 0.02, w - 0.02, d - 0.02, Y0 + H, 0.13, col(c, '#5a6a74'), { kind: 'gable', overhang: 0.012, ridgeU: true, gableWall: col(c, '#b98d6a'), trim: iron });
  for (const su of [-0.5, 0.5]) f.box(f.b.s, su * w, Y0 + H, -d * 0.3, 0.05, 0.19, 0.05, col(c, '#9c5a44'), { top: col(c, '#d5b08a') });
  lobby(c, d + 0.062, Math.min(0.08, bw * 0.4), Y0, 0.085, '#3b5247');
}

/** Gothic press tower: stone piers soaring to an octagonal lantern held by flying buttresses. */
function buildGothicPress(lot: Lot): void {
  const c = mk(lot, 307);
  const { f } = c;
  const R = Math.min(c.R * 0.86, c.a - 0.1);
  const hw = R * 0.8;
  plaza(c, R * 1.3, R * 1.1, '#b3ab9c');
  const podTop = winBox(c, -R * 1.24, -R, R * 1.24, R, Y0, 3, '#d8cfb8', '#3a4a5a', { roofHex: '#8a8476', lintel: '#efe8d6' });
  parapet(f, -R * 1.24, -R, R * 1.24, R, podTop, 0.024, 0.018, col(c, '#efe8d6'));
  const n = floorsOf(c, 11, 8);
  const top = shaft(c, () => rect(0, 0, hw, hw), podTop, n * 0.1, '#ddd4bd', '#34475a', { masonry: true, tint: WARM_LIT, seed: 27, top: '#b9b09a', mull: 0.18 });
  const stone = col(c, '#ece4cf');
  const spots: Pt2[] = [];
  for (const s of [-1, -0.34, 0.34, 1]) spots.push([s * hw, hw + 0.006], [s * hw, -hw - 0.006]);
  for (const s of [-0.34, 0.34]) spots.push([hw + 0.006, s * hw], [-hw - 0.006, s * hw]);
  for (const [u, v] of spots) {
    f.box(f.b.s, u, podTop, v, 0.022, top - podTop + 0.03, 0.022, stone);
    f.cyl(f.b.s, u, top + 0.03, v, 0.014, 0.06, stone, 4, 0.002);
  }
  const lr = hw * 0.55;
  const lTop = shaft(c, () => regularRing(8, lr, lr, Math.PI / 8), top, 0.3, '#e4dcc6', '#4a6275', { masonry: true, tint: WARM_LIT, seed: 51, top: '#b9b09a' });
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const u = su * hw * 0.9, v = sv * hw * 0.9;
    f.box(f.b.s, u, top, v, 0.04, 0.17, 0.04, stone);
    f.cyl(f.b.s, u, top + 0.17, v, 0.028, 0.08, col(c, '#f3ecd8'), 4, 0.002);
    emitStrut(f, f.b.s, [u * 0.96, top + 0.14, v * 0.96], [su * lr * 0.62, top + 0.27, sv * lr * 0.62], 0.011, stone);
    if (c.on) f.box(f.b.e, u * 0.72, top + 0.006, v * 0.72, 0.022, 0.022, 0.022, rgb('#ffe0a0'), { e: ACCENT });
  }
  f.cyl(f.b.s, 0, lTop, 0, lr * 0.9, 0.1, col(c, '#6f8f82'), 8, lr * 0.12);
  beaconAt(c, 0, 0, lTop + 0.1, 0.07);
  lobby(c, R, 0.09, Y0, 0.14, '#8a8476');
}

/** Porthole tower: a white aluminium square shaft punched with hundreds of round windows. */
function buildPortholeTower(lot: Lot): void {
  const c = mk(lot, 311);
  const { f } = c;
  const hw = Math.min(c.R * 0.8, c.a - 0.12);
  plaza(c, hw * 1.4, hw * 1.4, '#bdb9b0');
  const podTop = shaft(c, () => rect(0, 0, hw * 1.3, hw * 1.3), Y0, 0.2, '#d8dcdd', '#3f6c84', { seed: 3 });
  const rows = floorsOf(c, 13, 10);
  const pitch = 0.105;
  const H = rows * pitch + 0.03;
  f.rbox(f.b.s, -hw, -hw, hw, hw, podTop, H, col(c, '#e4e7e6'), { top: col(c, '#a9afb2') });
  const cols = hw > 0.33 ? 5 : 3;
  const bw = (2 * hw) / cols;
  const r = Math.min(bw * 0.36, 0.042);
  const dayC = glassOf(c, '#2f4a60', COOL_LIT);
  const sides: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  detail(f, () => {
    sides.forEach(([nu, nv], s) => {
      const tu = nv, tv = -nu;
      for (let j = 0; j < rows; j++) {
        const cy = podTop + 0.015 + (j + 0.5) * pitch;
          for (let i = 0; i < cols; i++) {
          const t = -hw + (i + 0.5) * bw;
          const e = winGlow(c, (j * 4 + s) * cols + i);
          const off = hw + 0.005;
          const at = (dt: number, dy: number): V3 => [nu * off + tu * (t + dt), cy + dy, nv * off + tv * (t + dt)];
          const oct: V3[] = [];
          for (let k = 0; k < 8; k++) {
            const a = Math.PI / 8 + (k / 8) * Math.PI * 2;
            oct.push(at(Math.cos(a) * r, Math.sin(a) * r));
          }
          for (let k = 0; k < 8; k++) oq(f, f.b.g, [at(0, 0), oct[k], oct[(k + 1) % 8]], [nu, 0, nv], dayC, e);
        }
      }
    });
  });
  farOnly(f, () => {
    for (const [nu, nv] of sides) {
      for (let i = 0; i < cols; i++) {
        const t = -hw + (i + 0.5) * bw;
        f.face(f.b.g, 0, 0, nu, nv, t - r * 0.8, t + r * 0.8, podTop + 0.04, podTop + H - 0.04, dayC, winGlow(c, 900 + i + nu * 11 + nv * 23), hw + 0.005);
      }
    }
  });
  const top = podTop + H;
  parapet(f, -hw, -hw, hw, hw, top, 0.05, 0.02, col(c, '#c9ced0'));
  f.cyl(f.b.m, 0, top, 0, hw * 0.62, 0.075, col(c, '#b6bec3'), 14, hw * 0.55, col(c, '#e9ecee'));
  beaconAt(c, 0, 0, top + 0.075, 0.11);
  lobby(c, hw * 1.3, 0.09, Y0, 0.12, '#c9ced0');
}

/** Sky-portal slab: a tapering blade whose head is pierced by a great trapezoidal opening. */
function buildSkyPortal(lot: Lot): void {
  const c = mk(lot, 313);
  const { f } = c;
  const W = Math.min(c.R * 1.02, c.a - 0.08), D = W * 0.5;
  plaza(c, W, D * 1.5, '#b9bec2');
  const n = floorsOf(c, 16, 12);
  const H = n * 0.1;
  const halfAt = (y: number): number => W * (1 - 0.3 * (y / (H + 0.5)));
  const body = shaft(c, (t) => rect(0, 0, halfAt(H * t), D), Y0, H, '#c6d0d8', '#2f5f86', { seed: 37, top: '#9fb0bc' });
  // two inward-slanting piers and a lintel frame the opening
  const holeH = 0.34;
  const h1 = body + holeH;
  for (const s of [-1, 1]) {
    shaft(c, (t) => {
      const outer = halfAt(body + holeH * t);
      const inner = outer * (0.42 + 0.3 * t);
      return rect((s * (outer + inner)) / 2, 0, (outer - inner) / 2, D);
    }, body, holeH, '#c6d0d8', '#2f5f86', { seed: 41 + s * 3, top: '#9fb0bc' });
  }
  const cap = shaft(c, () => rect(0, 0, halfAt(h1) * 0.995, D * 0.995), h1, 0.14, '#e8eef2', '#3f74a0', { seed: 53, top: '#dfe6ea' });
  glowBar(c, -halfAt(h1) * 0.7, D * 0.996, halfAt(h1) * 0.7, D + 0.014, h1 - 0.004, 0.018, '#bfe4ff');
  glowBar(c, -halfAt(h1) * 0.7, -D - 0.014, halfAt(h1) * 0.7, -D * 0.996, h1 - 0.004, 0.018, '#bfe4ff');
  for (const s of [-1, 1]) {
    emitStrut(f, f.b.m, [s * (halfAt(0) + 0.006), Y0, D + 0.006], [s * (halfAt(h1) + 0.006), h1, D + 0.006], 0.008, col(c, '#f4f7f8'));
  }
  beaconAt(c, -halfAt(h1) * 0.8, 0, cap, 0.07);
  beaconAt(c, halfAt(h1) * 0.8, 0, cap, 0.07);
  lobby(c, D, W * 0.3, Y0, 0.12, '#e8eef2');
}

/** Twin crescent slabs: two curved office walls of different heights cupped round a domed pavilion. */
function buildCrescentSlabs(lot: Lot): void {
  const c = mk(lot, 317);
  const { f } = c;
  const R = Math.min(c.a - 0.07, 1.05);
  plaza(c, R, R * 0.9, '#c9c4b4');
  const inner = R * 0.68;
  const segs = 5;
  const nA = floorsOf(c, 10, 8);
  [[Math.PI, nA + 4], [0, nA]].forEach(([mid, n], side) => {
    let roof = 0;
    for (let i = 0; i < segs; i++) {
      const a0 = mid + 1.02 - (i / segs) * 2.04, a1 = mid + 1.02 - ((i + 1) / segs) * 2.04;
      const p = (r: number, a: number): Pt2 => [Math.cos(a) * r, Math.sin(a) * r];
      const ring: Pt2[] = [p(R, a0), p(R, a1), p(inner, a1), p(inner, a0)];
      roof = shaft(c, () => ring, Y0, n * 0.1, '#e9e2d0', side ? '#3a6a80' : '#2f5c74', { seed: side * 50 + i * 3, top: '#bdb49e' });
      f.cyl(f.b.s, ((ring[0][0] + ring[2][0]) / 2), roof, ((ring[0][1] + ring[2][1]) / 2), (R - inner) * 0.22, 0.03, col(c, '#d6d0c0'), 8);
    }
    beaconAt(c, Math.cos(mid) * (R + inner) / 2, Math.sin(mid) * (R + inner) / 2, roof + 0.028, 0.08);
  });
  const pr = inner * 0.56;
  f.cyl(f.b.g, 0, Y0, 0, pr, 0.09, glassOf(c, '#5d8ca6', WARM_LIT), 16, pr, col(c, '#e9e2d0'), 0);
  if (c.on) f.cyl(f.b.e, 0, Y0 + 0.094, 0, pr * 1.04, 0.014, rgb('#ffd88a'), 16, pr * 1.04, undefined, ACCENT);
  else f.cyl(f.b.m, 0, Y0 + 0.094, 0, pr * 1.04, 0.014, col(c, '#d8d2c0'), 16);
  f.dome(f.b.s, 0, Y0 + 0.108, 0, pr * 0.92, col(c, '#e4e0d4'), 16, 4, 0.6);
  lobby(c, pr, 0.05, Y0, 0.08, '#8d877a');
}

/* ------------------------------------------------------------------------------------------ */
/* Business parks                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** Honeycomb pod campus: hexagonal office pods of different heights with solar and meadow roofs. */
function buildHexPods(lot: Lot): void {
  const c = mk(lot, 331);
  const { f } = c;
  const M = Math.min(c.X, c.Z);
  const r = M / 3.05;
  ground(c, '#b7c2a4');
  const pitch = r * 1.9;
  const cells: Array<[number, number]> = [[0, 0]];
  for (let i = 0; i < 6; i++) if (i !== 1) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    cells.push([Math.cos(a) * pitch, Math.sin(a) * pitch]);
  }
  const shift = Math.floor(lot.r(5620) * 6);
  const floors = [3, 2, 4, 2, 3, 2];
  cells.forEach(([cu, cv], i) => {
    const n = i === 0 ? floorsOf(c, 5, 4) : floors[(i + shift) % 6] + (c.k > 1.1 ? 1 : 0);
    const top = shaft(c, () => regularRing(6, r, r, 0, cu, cv), Y0, n * 0.1, i % 2 ? '#f0ece0' : '#d9b98a', '#3d7288', { seed: i * 9, top: '#e8e4d8', tint: WARM_LIT });
    const rr = r * 0.78;
    f.cyl(f.b.s, cu, top, cv, rr, 0.012, col(c, i % 2 ? '#5f9a45' : '#d7d9d6'), 6);
    if (i % 2 === 0) {
      for (const dv of [-0.3, 0.12]) f.rbox(f.b.m, cu - rr * 0.55, cv + dv * rr, cu + rr * 0.55, cv + (dv + 0.24) * rr, top + 0.012, 0.012, col(c, '#2a3f66'), { top: col(c, '#3c5a8c') });
    } else {
      detail(f, () => f.dome(f.b.s, cu - rr * 0.25, top + 0.012, cv, rr * 0.22, col(c, '#3f7c35'), 7, 2, 1));
      f.cyl(f.b.g, cu + rr * 0.25, top + 0.012, cv - rr * 0.15, rr * 0.22, 0.026, glassOf(c, '#8fc4d8', WARM_LIT), 6, 0.004, undefined, c.on ? GLOW : 0);
    }
  });
  const a = Math.PI / 2;
  lobby(c, r * 0.866, r * 0.34, Y0, 0.09, '#d9b98a');
  trees(c, [[Math.cos(a) * pitch - r * 0.5, Math.sin(a) * pitch], [Math.cos(a) * pitch + r * 0.5, Math.sin(a) * pitch], [-M * 0.86, M * 0.05], [M * 0.86, M * 0.05]], 0.42);
}

/** Three-wing research star: a hexagonal hub with a commons lantern and three laboratory wings at 120 degrees. */
function buildStarWing(lot: Lot): void {
  const c = mk(lot, 337);
  const { f } = c;
  const M = Math.min(c.X, c.Z);
  ground(c, '#a9b896');
  const hub = M * 0.27, hw = M * 0.13, len = M * 0.62;
  const n = floorsOf(c, 3, 3);
  [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6].forEach((ang, i) => {
    const mid = hub * 0.82 + len / 2;
    const cu = Math.cos(ang) * mid, cv = Math.sin(ang) * mid;
    const floors = n + (i === 0 ? 1 : 0);
    const top = shaft(c, () => rect(cu, cv, len / 2, hw, ang), Y0, floors * 0.1, '#f2f1ec', '#336b86', { seed: i * 21, top: '#cfd2cc' });
    loft(c, rect(cu, cv, len * 0.34, hw * 0.45, ang), rect(cu, cv, len * 0.34, hw * 0.45, ang), top + 0.004, top + 0.03, '#b7bfc4', '#3a5578');
    const eu = Math.cos(ang) * (hub * 0.82 + len - 0.012), ev = Math.sin(ang) * (hub * 0.82 + len - 0.012);
    f.cyl(f.b.s, eu, Y0, ev, Math.min(0.035, hw * 0.5), floors * 0.1 + 0.07, col(c, '#d8874a'), 8);
  });
  const hubTop = shaft(c, () => regularRing(6, hub, hub), Y0, (n + 2) * 0.1, '#d8874a', '#2f5c74', { seed: 77, tint: WARM_LIT, top: '#b9652f' });
  f.cyl(f.b.g, 0, hubTop, 0, hub * 0.62, 0.09, glassOf(c, '#9fd0e0', WARM_LIT), 6, hub * 0.62, undefined, c.on ? GLOW : 0);
  f.cyl(f.b.s, 0, hubTop + 0.09, 0, hub * 0.75, 0.016, col(c, '#f2f1ec'), 6);
  beaconAt(c, 0, 0, hubTop + 0.106, 0.06);
  trees(c, [[-M * 0.62, -M * 0.55], [-M * 0.3, -M * 0.78], [M * 0.3, -M * 0.78], [M * 0.62, -M * 0.55], [-M * 0.34, M * 0.75], [M * 0.34, M * 0.75], [0, M * 0.72]], 0.45);
  if (!c.boarded) lampPost(f, M * 0.14, M * 0.9, Y0, 0.09, c.on);
}

/** Barrel-vault studios: a row of brick halls under curved zinc roofs, fanlit gable ends glowing at night. */
function buildBarrelStudios(lot: Lot): void {
  const c = mk(lot, 347);
  const { f, hv } = c;
  ground(c, '#a89f90');
  const X = c.X, Z = c.Z;
  const bays = X > 0.8 ? 4 : 3;
  const bw = (2 * X) / bays;
  const v0 = -Z + 0.04, v1 = Math.min(Z - 0.2, v0 + Math.max(0.5, Z * 1.3));
  const wallH = floorsOf(c, 2) * 0.085;
  const rise = bw * 0.34;
  for (let i = 0; i < bays; i++) {
    const u0 = -X + i * bw + 0.012, u1 = u0 + bw - 0.024;
    const y1 = winBox(c, u0, v0, u1, v1, Y0, floorsOf(c, 2), i % 2 ? '#a5543c' : '#b96a48', '#34495a', { roofHex: '#8d949a', sides: [1, 2, 3], lintel: '#e8d9bf', seed: i * 13 });
    f.face(f.b.g, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) * 0.38, (u1 - u0) * 0.38, Y0 + 0.006, Y0 + wallH * 0.95, glassOf(c, '#46687c', WARM_LIT), winGlow(c, i * 2, 0.8), 0.005);
    f.barrelV(f.b.m, u0, u1, v0, v1, y1, rise, col(c, i % 2 ? '#c3cbd0' : '#7fa89a'), 8);
    const um = (u0 + u1) / 2, ru = (u1 - u0) / 2;
    const fan = glassOf(c, '#5f8ea6', WARM_LIT);
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI, a1 = ((k + 1) / 8) * Math.PI;
      const p0: V3 = [um + Math.cos(a0) * ru, y1 + Math.sin(a0) * rise, v1];
      const p1: V3 = [um + Math.cos(a1) * ru, y1 + Math.sin(a1) * rise, v1];
      oq(f, f.b.g, [[um, y1, v1], p0, p1], [0, 0, 1], fan, winGlow(c, i * 2 + 1, 0.8));
      oq(f, f.b.s, [[um, y1, v0], [p0[0], p0[1], v0], [p1[0], p1[1], v0]], [0, 0, -1], col(c, '#96492f'));
      emitStrut(f, f.b.m, [p0[0], p0[1], v1 + 0.006], [p1[0], p1[1], v1 + 0.006], 0.006, col(c, '#f1ece0'));
    }
    detail(f, () => {
      for (const t of [-0.5, 0, 0.5]) f.box(f.b.m, um + t * ru, y1, v1 + 0.008, 0.006, rise * (t ? 0.8 : 0.95), 0.006, col(c, '#f1ece0'));
    });
    f.cyl(f.b.m, um, y1 + rise - 0.008, v0 + (v1 - v0) * 0.3, 0.022, 0.045, col(c, '#59636c'), 8);
  }
  if (!c.boarded) {
    for (let i = 0; i < bays; i++) {
      const um = -X + (i + 0.5) * bw;
      f.box(f.b.s, um, Y0, hv - 0.11, 0.09, 0.022, 0.07, col(c, '#8a6a48'), { top: col(c, '#4c8a3c') });
    }
    trees(c, [[-X + 0.09, hv - 0.11], [X - 0.09, hv - 0.11]], 0.45);
    detail(f, () => car(f, bw * 0.5, v1 + 0.1, true, col(c, '#d9a02c'), Y0));
  }
  lampPost(f, 0, hv - 0.06, Y0, 0.095, c.on);
}

/** Mission-arcade court: stucco office ranges with red tile roofs, arcades, a bell tower and a fountain patio. */
function buildMissionCourt(lot: Lot): void {
  const c = mk(lot, 349);
  const { f } = c;
  const X = c.X - 0.05, Z = c.Z - 0.05;
  ground(c, '#cdb48f');
  const t = Math.min(X, Z) * 0.4;
  const stucco = '#efe0c0', tile = col(c, '#b8532f');
  const wing = (u0: number, v0: number, u1: number, v1: number, floors: number, ridgeU: boolean, seed: number): number => {
    const y = winBox(c, u0, v0, u1, v1, Y0, floors, stucco, '#40586a', { roofHex: '#8a5a40', seed, sill: '#c9a97e', wFrac: 0.6 });
    return pitchedRoof(f, u0, v0, u1, v1, y, 0.085, tile, { kind: 'gable', ridgeU, overhang: 0.018, gableWall: col(c, stucco), trim: col(c, '#8c3f26') });
  };
  wing(-X, -Z, X, -Z + t, floorsOf(c, 3), true, 1);
  wing(-X, -Z + t + 0.05, -X + t, Z - 0.08, 2, false, 2);
  wing(X - t, -Z + t + 0.05, X, Z - 0.08, 2, false, 3);
  // arcades facing the patio
  const ah = 0.11;
  const post = col(c, '#f8eeda');
  const arches = X > 0.8 ? 7 : 4;
  const au0 = -X + t + 0.03, au1 = X - t - 0.03, av = -Z + t + 0.045;
  if (au1 - au0 > 0.12) {
    for (let i = 0; i <= arches; i++) f.box(f.b.s, au0 + ((au1 - au0) * i) / arches, Y0, av, 0.022, ah, 0.022, post);
    f.rbox(f.b.s, au0 - 0.014, -Z + t + 0.004, au1 + 0.014, av + 0.016, Y0 + ah, 0.026, post, { top: tile });
    detail(f, () => {
      const w = (au1 - au0) / arches;
      for (let i = 0; i < arches; i++) {
        const a = au0 + i * w, b = a + w;
        emitStrut(f, f.b.s, [a, Y0 + ah * 0.66, av], [a + w * 0.3, Y0 + ah, av], 0.006, post);
        emitStrut(f, f.b.s, [b, Y0 + ah * 0.66, av], [b - w * 0.3, Y0 + ah, av], 0.006, post);
      }
    });
    fountain(f, 0, (av + Z) / 2, Math.min(0.1, (au1 - au0) * 0.22), Y0, c.on, true);
    trees(c, [[au0 + 0.06, Z - 0.14], [au1 - 0.06, Z - 0.14]], 0.45, true);
  }
  const tw = Math.min(0.1, t * 0.34);
  const bu = -X + t * 0.5, bv = -Z + t * 0.5;
  const th = floorsOf(c, 6, 5) * 0.1;
  f.rbox(f.b.s, bu - tw, bv - tw, bu + tw, bv + tw, Y0, th, col(c, stucco));
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(f.b.s, bu + du * tw * 0.8, Y0 + th, bv + dv * tw * 0.8, tw * 0.36, 0.085, tw * 0.36, post);
  glowBar(c, bu - tw * 0.3, bv - tw * 0.3, bu + tw * 0.3, bv + tw * 0.3, Y0 + th, 0.05, '#ffcf6a', '#8a6a3c');
  loft(c, rect(bu, bv, tw * 1.25, tw * 1.25), rect(bu, bv, 0.012, 0.012), Y0 + th + 0.085, Y0 + th + 0.2, '#b8532f');
  lampPost(f, 0, Z - 0.02, Y0, 0.09, c.on);
}

/** Meadow landscraper: two wedge-shaped office bars whose grass roofs climb from the ground in opposite directions. */
function buildMeadowRamp(lot: Lot): void {
  const c = mk(lot, 353);
  const { f } = c;
  const X = c.X - 0.02, Z = c.Z - 0.03;
  ground(c, '#cbc8bc');
  const H = floorsOf(c, 5, 4) * 0.1;
  const glass = glassOf(c, '#336a80', COOL_LIT);
  const white = col(c, '#f5f4ee');
  const bars: Array<[number, number, number, number]> = [[-Z, -0.07, 1, H], [0.07, Z, -1, H * 0.72]];
  bars.forEach(([v0, v1, dir, h], bi) => {
    const lo = -dir * X, hi = dir * X;
    const yLo = Y0 + 0.012, yHi = Y0 + h;
    const at = (s: number): number => lo + (hi - lo) * s;
    const yAt = (s: number): number => yLo + (yHi - yLo) * s;
    oq(f, f.b.s, [[lo, yLo, v0], [hi, yHi, v0], [hi, yHi, v1], [lo, yLo, v1]], [0, 1, 0], col(c, bi ? '#6fae4a' : '#5c9c3f'));
    // side walls: banded glazing clipped under the sloping roof
    const floors = Math.ceil(h / 0.085);
    for (const [v, nv] of [[v0, -1], [v1, 1]] as const) {
      oq(f, f.b.s, [[lo, Y0, v], [hi, Y0, v], [hi, yHi, v], [lo, yLo, v]], [0, 0, nv], col(c, '#e4e2d8'));
      for (let k = 0; k < floors; k++) {
        const b0 = Y0 + 0.018 + k * 0.085, b1 = b0 + 0.05;
        const s0 = Math.max(0, (b1 + 0.012 - yLo) / (yHi - yLo));
        if (s0 > 0.93) continue;
        const bayN = Math.max(1, Math.round(((1 - s0) * 2 * X) / 0.17));
        for (let j = 0; j < bayN; j++) {
          const sa = s0 + ((0.985 - s0) * j) / bayN, sb = s0 + ((0.985 - s0) * (j + 1)) / bayN - 0.008;
          if (sb - sa < 0.01) continue;
          const vv = v + nv * 0.005;
          oq(f, f.b.g, [[at(sa), b0, vv], [at(sb), b0, vv], [at(sb), b1, vv], [at(sa), b1, vv]], [0, 0, nv], glass, winGlow(c, bi * 200 + (nv > 0 ? 100 : 0) + k * 12 + j));
        }
      }
      emitStrut(f, f.b.m, [lo, yLo + 0.006, v], [hi, yHi + 0.006, v], 0.009, white);
    }
    // tall glazed end wall
    oq(f, f.b.s, [[hi, Y0, v0], [hi, Y0, v1], [hi, yHi, v1], [hi, yHi, v0]], [dir, 0, 0], col(c, '#d9d6ca'));
    const endW = (v1 - v0) * 0.84, endH = yHi - 0.03 - (Y0 + 0.02);
    for (let row = 0; row < 4; row++) {
      for (let q = 0; q < 3; q++) {
        const t0 = -endW / 2 + (q * endW) / 3, y0 = Y0 + 0.02 + (row * endH) / 4;
        f.face(f.b.g, hi, (v0 + v1) / 2, dir, 0, t0 + 0.003, t0 + endW / 3 - 0.003, y0, y0 + endH / 4, glass, winGlow(c, bi * 200 + 160 + row * 3 + q), 0.005);
      }
    }
    detail(f, () => {
      for (let j = 1; j < 4; j++) f.face(f.b.m, hi, (v0 + v1) / 2, dir, 0, -(v1 - v0) * 0.42, (v1 - v0) * 0.42, Y0 + (h * j) / 4 - 0.004, Y0 + (h * j) / 4 + 0.004, white, 0, 0.009);
    });
    // path and shrubs climbing the meadow
    const vm = (v0 + v1) / 2;
    emitStrut(f, f.b.s, [at(0.04), yAt(0.04) + 0.002, vm - 0.04], [at(0.96), yAt(0.96) + 0.002, vm + 0.04], 0.008, col(c, '#e6d8b4'));
    if (!c.boarded) for (const s of [0.3, 0.55, 0.8]) f.tree(at(s), vm + (s > 0.5 ? -1 : 1) * (v1 - v0) * 0.24, 0.32, s, false, yAt(s) - 0.008);
    emitStrut(f, f.b.m, [hi, yHi + 0.006, v0], [hi, yHi + 0.006, v1], 0.009, white);
  });
  lampPost(f, -X * 0.4, 0, Y0, 0.09, c.on);
  lampPost(f, X * 0.4, 0, Y0, 0.09, c.on);
}

/** Tensile-canopy park: glass office pavilions round a plaza sheltered by white tented peaks on masts. */
function buildTentPark(lot: Lot): void {
  const c = mk(lot, 359);
  const { f } = c;
  const X = c.X, Z = c.Z;
  const M = Math.min(X, Z);
  ground(c, '#b5b9ae');
  const p = M * 0.24;
  const n = floorsOf(c, 3, 3);
  [[-1, -1, n + 1], [1, -1, n + 2], [-1, 1, n], [1, 1, n - 1]].forEach(([su, sv, floors], i) => {
    const cu = su * (X - p - 0.03), cv = sv * (Z - p - 0.03);
    const top = shaft(c, () => regularRing(8, p, p, Math.PI / 8, cu, cv), Y0, floors * 0.1, '#eef0ec', '#2e7f86', { seed: i * 17, top: '#c8cdc8' });
    f.cyl(f.b.s, cu, top, cv, p * 0.55, 0.026, col(c, '#8f979b'), 8);
  });
  const white = col(c, '#fbf9f2');
  const tent = (cu: number, cv: number, r: number, yEdge: number, peak: number): void => {
    const out = regularRing(8, r, r, 0, cu, cv);
    const mid = regularRing(8, r * 0.42, r * 0.42, 0, cu, cv);
    const tip = regularRing(8, 0.016, 0.016, 0, cu, cv);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const yi = yEdge + (i % 2 ? 0.075 : 0), yj = yEdge + (j % 2 ? 0.075 : 0);
      const nx = out[i][0] + out[j][0] - 2 * cu, nz = out[i][1] + out[j][1] - 2 * cv;
      const fc = shade(white, i % 2 ? 1 : 0.91);
      const ym = yEdge + (peak - yEdge) * 0.36;
      oq(f, f.b.s, [[out[i][0], yi, out[i][1]], [out[j][0], yj, out[j][1]], [mid[j][0], ym, mid[j][1]], [mid[i][0], ym, mid[i][1]]], [nx, r, nz], fc);
      oq(f, f.b.s, [[mid[i][0], ym, mid[i][1]], [mid[j][0], ym, mid[j][1]], [tip[j][0], peak, tip[j][1]], [tip[i][0], peak, tip[i][1]]], [nx, r * 0.6, nz], fc);
      if (i % 2) f.cyl(f.b.m, out[i][0], Y0, out[i][1], 0.006, yi - Y0, col(c, '#8e969c'), 5);
    }
    f.cyl(f.b.m, cu, Y0, cv, 0.01, peak - Y0 + 0.06, col(c, '#cfd4d8'), 6);
    beaconAt(c, cu, cv, peak + 0.055, 0.03);
    if (c.on) f.cyl(f.b.e, cu, Y0, cv, r * 0.16, 0.035, rgb('#ffd98a'), 8, r * 0.16, undefined, ACCENT);
    else f.cyl(f.b.s, cu, Y0, cv, r * 0.16, 0.035, col(c, '#b9a98a'), 8);
  };
  const big = Math.min(M * 0.46, Math.max(X, Z) - 2 * p - 0.06);
  tent(0, 0, Math.max(M * 0.34, big), 0.16, 0.16 + M * 0.3 + 0.14);
  if (X > 0.8) {
    tent(-X * 0.6, 0, M * 0.17, 0.11, 0.3);
    tent(X * 0.6, 0, M * 0.17, 0.11, 0.3);
  }
  trees(c, [[0, -Z + 0.09], [0, Z - 0.09]], 0.45);
}

/** Victorian counting-house yard: gabled brick office ranges behind a gate arch, clock cupola over the back range. */
function buildCountingYard(lot: Lot): void {
  const c = mk(lot, 367);
  const { f } = c;
  const X = c.X - 0.04, Z = c.Z - 0.05;
  ground(c, '#8f877a');
  const t = Math.min(X, Z) * 0.42;
  const brick = '#9d4a39', slate = col(c, '#4f5d68'), stone = col(c, '#e6dbc2');
  const n = floorsOf(c, 3);
  const range = (u0: number, v0: number, u1: number, v1: number, floors: number, ridgeU: boolean, seed: number): number => {
    const y = winBox(c, u0, v0, u1, v1, Y0, floors, brick, '#3a4a58', { roofHex: '#4f5d68', seed, sill: '#e6dbc2', lintel: '#e6dbc2', wFrac: 0.62 });
    pitchedRoof(f, u0, v0, u1, v1, y, 0.12, slate, { kind: 'gable', ridgeU, overhang: 0.014, gableWall: col(c, brick), trim: stone });
    return y;
  };
  const yb = range(-X, -Z, X, -Z + t, n + 1, true, 1);
  range(-X, -Z + t + 0.045, -X + t * 0.85, Z - 0.1, n, false, 2);
  range(X - t * 0.85, -Z + t + 0.045, X, Z - 0.1, n, false, 3);
  detail(f, () => {
    for (const su of [-0.7, -0.35, 0.35, 0.7]) f.box(f.b.s, su * X, yb + 0.05, -Z + t * 0.32, 0.034, 0.13, 0.034, col(c, '#7d3629'), { top: stone });
  });
  // clock cupola on the back range ridge
  const cw = Math.min(0.08, t * 0.3), cv = -Z + t / 2;
  f.rbox(f.b.s, -cw, cv - cw, cw, cv + cw, yb + 0.07, 0.17, stone);
  clockFace(f, 0, cv + cw + 0.005, 0, 1, yb + 0.165, cw * 0.62, c.on);
  f.cyl(f.b.s, 0, yb + 0.24, cv, cw * 0.95, 0.018, stone, 8);
  f.dome(f.b.s, 0, yb + 0.258, cv, cw * 0.82, col(c, '#5c9c88'), 8, 3, 1.25);
  f.cyl(f.b.m, 0, yb + 0.258 + cw * 1.0, cv, 0.006, 0.07, col(c, '#d9b24a'), 5, 0.002);
  // gate arch closing the yard
  const gu = X - t * 0.85 - 0.02;
  if (gu > 0.08) {
    const gv = Z - 0.11, gh = 0.15, gw = Math.min(0.09, gu * 0.45);
    for (const s of [-1, 1]) {
      f.rbox(f.b.s, s * gu - 0.01, gv - 0.012, s * gw + 0.004 * s, gv + 0.012, Y0, 0.08, col(c, brick), { top: stone });
      f.box(f.b.s, s * gw, Y0, gv, 0.038, gh, 0.038, col(c, '#b9624a'), { top: stone });
      lampPost(f, s * (gw + 0.045), gv + 0.05, Y0, 0.09, c.on);
    }
    f.rbox(f.b.s, -gw - 0.03, gv - 0.022, gw + 0.03, gv + 0.022, Y0 + gh, 0.045, stone);
    detail(f, () => car(f, 0, -Z + t + 0.14, false, col(c, '#3c3a36'), Y0));
  }
}

/** Geodesic glasshouse campus: faceted office domes over garden floors, joined by low glazed links. */
function buildDomeCampus(lot: Lot): void {
  const c = mk(lot, 373);
  const { f } = c;
  const M = Math.min(c.X, c.Z);
  ground(c, '#9db586');
  const rib = col(c, '#f4f6f4');
  const paneA = glassOf(c, '#3f93a8', COOL_LIT), paneB = glassOf(c, '#63b0bd', WARM_LIT);
  const dome = (cu: number, cv: number, r: number, seed: number): void => {
    const seg = 14, rings = 4, y0 = Y0 + 0.05, hs = 1.05;
    f.cyl(f.b.s, cu, Y0, cv, r * 1.09, 0.05, col(c, '#e3dfd2'), seg);
    const pt = (i: number, j: number): V3 => {
      const a = (i / seg) * Math.PI * 2, ph = (j / rings) * Math.PI * 0.46;
      return [cu + Math.cos(a) * Math.cos(ph) * r, y0 + Math.sin(ph) * r * hs, cv + Math.sin(a) * Math.cos(ph) * r];
    };
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = pt(i, j), b = pt(i + 1, j), d = pt(i + 1, j + 1), e = pt(i, j + 1);
        const out: V3 = [a[0] + b[0] - 2 * cu, r, a[2] + b[2] - 2 * cv];
        oq(f, f.b.g, [a, b, d, e], out, (i + j) % 2 ? paneA : paneB, winGlow(c, seed * 60 + j * seg + i));
        emitStrut(f, f.b.m, a, b, 0.0035, rib);
        if (i % 2 === 0) emitStrut(f, f.b.m, a, e, 0.0035, rib);
      }
    }
    const top = y0 + Math.sin(Math.PI * 0.46) * r * hs;
    f.cyl(f.b.s, cu, top, cv, r * Math.cos(Math.PI * 0.46) * 1.05, 0.022, rib, seg);
    f.cyl(f.b.m, cu, top + 0.022, cv, 0.028, 0.03, col(c, '#8b949b'), 8);
  };
  const big = M * 0.46, mid = M * 0.33, small = M * 0.25;
  const link = (u0: number, v0: number, u1: number, v1: number, seed: number): void => {
    const y = winBox(c, u0, v0, u1, v1, Y0, 1, '#e8e5da', '#2f5c74', { roofHex: '#cfccc0', seed, wFrac: 0.8 });
    gardenRoof(c, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, y);
  };
  const bu = -c.X + big * 1.09, bv = -c.Z + big * 1.09;
  const mu = c.X - mid * 1.09, mv = bv + mid * 0.2;
  const su = c.X * 0.16, sv = c.Z - small * 1.09;
  dome(bu, bv, big, 1);
  dome(mu, mv, mid, 5);
  dome(su, sv, small, 9);
  if (mu - mid - (bu + big) > 0.02) link(bu + big * 0.9, mv - 0.05, mu - mid * 0.9, mv + 0.05, 2);
  if (sv - small - mv > 0.04) link(su - 0.05, mv + 0.07, su + 0.05, sv - small * 0.88, 3);
  trees(c, [[-c.X + 0.1, c.Z - 0.1], [-c.X + 0.28, c.Z - 0.14], [c.X - 0.1, c.Z - 0.1], [-c.X + 0.1, c.Z * 0.35]], 0.45);
  pool(c, -c.X * 0.62, sv - 0.06, su - small - 0.08, sv + 0.06, Y0);
}

/** Criss-cross bars: two-storey office bars stacked at right angles, their cantilevered ends lit underneath. */
function buildCrissCross(lot: Lot): void {
  const c = mk(lot, 379);
  const M = Math.min(c.X, c.Z, 1.15);
  ground(c, '#c3beb0');
  const L = M * 0.92, w = M * 0.15, q = M * 0.48;
  const bar = (cu: number, cv: number, alongU: boolean, y: number, frame: string, seed: number, len = L): number =>
    shaft(c, () => rect(cu, cv, alongU ? len : w, alongU ? w : len), y, 0.2, frame, '#2b556c', { seed, top: '#cfccc2' });
  const y1 = bar(0, -q, true, Y0, '#f3f1ea', 1);
  bar(0, q, true, Y0, '#3f4a52', 5);
  const u1 = y1 + 0.004;
  const y2 = bar(-q, 0, false, u1, '#d9793f', 9);
  bar(q, 0, false, u1, '#f3f1ea', 13);
  const u2 = y2 + 0.004;
  const y3 = bar(0, -q * 0.35, true, u2, '#3f4a52', 17, L * 0.9);
  const top = bar(q * 0.3, 0, false, y3 + 0.004, '#d9793f', 21, L * 0.66);
  // garden ends on the lower decks
  for (const s of [-1, 1]) {
    gardenRoof(c, s * L * 0.99 - (s > 0 ? M * 0.3 : 0), q - w + 0.01, s * L * 0.99 + (s < 0 ? M * 0.3 : 0), q + w - 0.01, y1);
    glowBar(c, s * q - w * 0.7, s * L - 0.006, s * q + w * 0.7, s * L + 0.006, u1 - 0.02, 0.014, '#ffd27a');
  }
  roofPlant(c, q * 0.3 - w, -L * 0.6, q * 0.3 + w, L * 0.6, top, { units: 2, noParapet: true });
  lobby(c, q + w, L * 0.24, Y0, 0.11, '#d9793f');
  trees(c, [[-L * 0.95, 0], [L * 0.95, 0], [0, 0]], 0.4);
}

/** Mirror-glass office park: two chamfered reflective blocks of the 1980s beside a fountain pond and car park. */
function buildMirrorPark(lot: Lot): void {
  const c = mk(lot, 383);
  const { f, hv } = c;
  const X = c.X, Z = c.Z;
  ground(c, '#8d9197');
  const oct = (cu: number, cv: number, h: number, ch: number): Pt2[] => [
    [cu + h - ch, cv + h], [cu + h, cv + h - ch], [cu + h, cv - h + ch], [cu + h - ch, cv - h],
    [cu - h + ch, cv - h], [cu - h, cv - h + ch], [cu - h, cv + h - ch], [cu - h + ch, cv + h],
  ];
  const M = Math.min(X, Z);
  const a = M * 0.4, b = M * 0.3;
  const au = -X + a + 0.04, av = -Z + a + 0.04;
  const bu = X - b - 0.04, bv = -Z + b + 0.1;
  const n = floorsOf(c, 6, 5);
  const ta = shaft(c, () => oct(au, av, a, a * 0.34), Y0, n * 0.1, '#c79a4a', '#8a6a2e', { tint: WARM_LIT, seed: 3, top: '#d9c48c', mull: 0.05 });
  const tb = shaft(c, () => oct(bu, bv, b, b * 0.34), Y0, (n - 2) * 0.1, '#3f8f8a', '#1f5f68', { seed: 31, top: '#a9c9c4', mull: 0.05 });
  roofPlant(c, au - a * 0.6, av - a * 0.6, au + a * 0.6, av + a * 0.6, ta, { units: 2, par: '#f1e8cc' });
  roofPlant(c, bu - b * 0.6, bv - b * 0.6, bu + b * 0.6, bv + b * 0.6, tb, { units: 1, par: '#dceeea' });
  beaconAt(c, au - a * 0.4, av - a * 0.4, ta + 0.02, 0.09);
  pool(c, -X + 0.08, av + a + 0.09, au + a * 0.9, Z - 0.1, Y0);
  if (c.on) f.cyl(f.b.g, au, Y0 + 0.012, (av + a + Z) / 2, 0.012, 0.12, rgb('#dff4ff'), 6, 0.002);
  // striped car park
  const rows = hv > 0.8 ? 3 : 1;
  const paint = col(c, '#f2f2ea');
  for (let r = 0; r < rows; r++) {
    const rv = Z - 0.1 - r * 0.2;
    const slots = Math.max(3, Math.floor((X * 0.95) / 0.09));
    for (let i = 0; i < slots; i++) {
      const su = 0.08 + (i / slots) * (X - 0.14);
      f.flat(f.b.s, su, rv - 0.055, su + 0.008, rv + 0.055, Y0 + 0.002, paint);
      if (!c.boarded && lot.r(5660 + ((i + r * 7) % 18)) < 0.6) {
        car(f, su + 0.045, rv, false, col(c, ['#d8423a', '#f0f0ea', '#2f5f9e', '#e8b33a', '#3a3f46'][(i + r) % 5]), Y0);
      }
    }
  }
  lampPost(f, 0.04, Z - 0.02, Y0, 0.12, c.on);
  lobby(c, av + a, a * 0.3, Y0, 0.1, '#c79a4a', '#4d6f86', au);
  trees(c, [[bu, bv + b + 0.14], [bu - b - 0.1, -Z + 0.1], [-X + 0.09, Z - 0.09]], 0.45, true);
}

/* ------------------------------------------------------------------------------------------ */
/* Data centres                                                                                */
/* ------------------------------------------------------------------------------------------ */

/** A rooftop or yard cooling unit: louvred box with a round fan (kept in both LODs). */
function chiller(c: C, u: number, v: number, y: number, s: number, hex = '#d6dadd'): void {
  const { f } = c;
  f.box(f.b.s, u, y, v, s * 1.5, s * 0.62, s * 1.1, col(c, hex), { top: col(c, '#eef0f1') });
  f.cyl(f.b.m, u, y + s * 0.62, v, s * 0.42, s * 0.16, col(c, '#8d959c'), 8, s * 0.42, col(c, '#2e353c'));
  detail(f, () => {
    for (let i = 0; i < 2; i++) {
      f.face(f.b.m, u, v + s * 0.55, 0, 1, -s * 0.6, s * 0.6, y + s * (0.14 + i * 0.2), y + s * (0.22 + i * 0.2), col(c, '#59636c'), 0, 0.004);
    }
  });
}

/** Status lamps in a row along a front wall (lit dots when powered). */
function statusDots(c: C, u0: number, u1: number, v: number, y: number, n: number, hex: string): void {
  const { f } = c;
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * (i + 0.5)) / n;
    f.face(c.on ? f.b.e : f.b.s, u, v, 0, 1, -0.012, 0.012, y, y + 0.018, c.on ? rgb(hex) : col(c, '#5c646d'), c.on ? ACCENT : 0, 0.007);
  }
}

/** 1960s computer centre: white mainframe hall on a plinth, punched-card frieze and two great tape reels. */
function buildMainframeCentre(lot: Lot): void {
  const c = mk(lot, 389);
  const { f } = c;
  ground(c, '#b9b4a7');
  const w = c.X - 0.08, d = Math.min(c.Z * 0.55, 0.7);
  const vb = -c.Z + 0.05, vf = vb + d * 2;
  f.rbox(f.b.s, -w - 0.03, vb - 0.03, w + 0.03, vf + 0.03, Y0, 0.05, col(c, '#8a857a'), { top: col(c, '#b7b2a6') });
  const y0 = Y0 + 0.05;
  const top = winBox(c, -w, vb, w, vf, y0, floorsOf(c, 3), '#eeebe0', '#2c4658', { roofHex: '#9a9d9e', winH: 0.066, wFrac: 0.82, bays: Math.max(6, Math.round(w * 11)), sill: '#c9c3b2' });
  // punched-card frieze
  f.rbox(f.b.s, -w - 0.014, vb - 0.014, w + 0.014, vf + 0.014, top, 0.11, col(c, '#e8d9a8'), { top: col(c, '#8d9294') });
  const cardCols = Math.max(12, Math.round(w * 24));
  detail(f, () => {
    for (let i = 0; i < cardCols; i++) {
      for (let j = 0; j < 4; j++) {
        if (((lot.r(5670 + ((i * 3 + j * 5) % 11)) * 7) % 1 > 0.55) !== ((i + j) % 3 === 0)) continue;
        const t = -w + ((i + 0.5) / cardCols) * 2 * w;
        f.face(f.b.s, t, vf + 0.014, 0, 1, -0.01, 0.01, top + 0.012 + j * 0.023, top + 0.028 + j * 0.023, col(c, '#3a3428'), 0, 0.004);
      }
    }
  });
  const roof = top + 0.11;
  parapet(f, -w - 0.014, vb - 0.014, w + 0.014, vf + 0.014, roof, 0.018, 0.016, col(c, '#f6f3e8'));
  const units = Math.max(3, Math.round(w * 4));
  for (let i = 0; i < units; i++) chiller(c, -w + ((i + 0.5) / units) * 2 * w, vb + d * 0.55, roof, Math.min(0.09, w / units));
  // two tape reels on a sign plinth in the forecourt
  const rr = Math.min(0.105, (c.Z - vf) * 0.45, w * 0.3);
  const gv = Math.min(c.Z - 0.08, vf + 0.14);
  if (rr > 0.04) {
    for (const s of [-1, 1]) {
      const u = s * rr * 1.25;
      f.box(f.b.s, u, Y0, gv, 0.03, 0.04, 0.04, col(c, '#59636c'));
      f.hcylV(f.b.m, gv - 0.014, gv + 0.014, u, Y0 + 0.04 + rr * 0.96, rr, col(c, '#d4d8da'), 14);
      f.hcylV(f.b.m, gv + 0.018, gv + 0.028, u, Y0 + 0.04 + rr * 0.96, rr * 0.58, col(c, s > 0 ? '#c9532f' : '#2f6f9e'), 12);
      f.hcylV(f.b.m, gv + 0.032, gv + 0.04, u, Y0 + 0.04 + rr * 0.96, rr * 0.18, col(c, '#eef0f1'), 8);
    }
  }
  statusDots(c, -w * 0.95, -w * 0.45, vf + 0.03, Y0 + 0.012, 4, '#7dffb0');
  lampPost(f, c.X - 0.05, c.Z - 0.05, Y0, 0.1, c.on);
  trees(c, [[-c.X + 0.09, c.Z - 0.09]], 0.42, true);
}

/** Switching-exchange conversion: a tall arched brick hall refitted for servers, chillers and a radio mast on top. */
function buildSwitchExchange(lot: Lot): void {
  const c = mk(lot, 397);
  const { f } = c;
  ground(c, '#8e8a82');
  const w = Math.min(c.X - 0.1, 1.05), d = Math.min(c.Z - 0.16, 0.75);
  const cv = -0.06;
  const H = floorsOf(c, 6, 5) * 0.1;
  const brick = col(c, '#8d4434'), stone = col(c, '#dccfb2');
  f.rbox(f.b.s, -w, cv - d, w, cv + d, Y0, H, brick, { top: col(c, '#6b6862') });
  const bays = w > 0.7 ? 6 : 4;
  const bw = (2 * w) / bays;
  const glass = glassOf(c, '#2f4656', COOL_LIT);
  const faces: Array<[number, number, number, number, number]> = [
    [0, cv + d, 0, 1, bays], [0, cv - d, 0, -1, bays], [w, cv, 1, 0, 0], [-w, cv, -1, 0, 0],
  ];
  faces.forEach(([fu, fv, nu, nv, count], s) => {
    const n = count || Math.max(2, Math.round((2 * d) / bw));
    const step = count ? bw : (2 * d) / n;
    const half = step * 0.3;
    for (let i = 0; i < n; i++) {
      const t = -((n * step) / 2) + (i + 0.5) * step;
      const tu = nv, tv = -nu;
      const u = fu + tu * t, v = fv + tv * t;
      const spring = Y0 + H - half - 0.075;
      const win = s * 100 + i * 7;
      const lightH = (spring - Y0 - 0.06) / 5;
      for (let k = 0; k < 5; k++) {
        f.face(f.b.g, u, v, nu, nv, -half, half, Y0 + 0.06 + k * lightH, Y0 + 0.06 + (k + 1) * lightH, glass, winGlow(c, win + k), 0.005);
      }
      const head = winGlow(c, win + 5);
      const off = 0.005;
      const at = (dt: number, dy: number): V3 => [u + nu * off + tu * dt, spring + dy, v + nv * off + tv * dt];
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI, a1 = ((k + 1) / 6) * Math.PI;
        oq(f, f.b.g, [at(0, 0), at(Math.cos(a0) * half, Math.sin(a0) * half), at(Math.cos(a1) * half, Math.sin(a1) * half)], [nu, 0, nv], glass, head);
        emitStrut(f, f.b.s, at(Math.cos(a0) * half * 1.06, Math.sin(a0) * half * 1.06), at(Math.cos(a1) * half * 1.06, Math.sin(a1) * half * 1.06), 0.007, stone);
      }
      detail(f, () => {
        for (let k = 1; k < 5; k++) {
          const y = Y0 + 0.06 + ((spring - Y0 - 0.06) * k) / 5;
          f.face(f.b.m, u, v, nu, nv, -half, half, y - 0.005, y + 0.005, col(c, '#cfc6ae'), 0, 0.01);
        }
      });
    }
    for (let i = 0; i <= n; i++) {
      const t = -((n * step) / 2) + i * step;
      const tu = nv, tv = -nu;
      const clampU = Math.max(-w + 0.012, Math.min(w - 0.012, fu + tu * t));
      const clampV = Math.max(cv - d + 0.012, Math.min(cv + d - 0.012, fv + tv * t));
      f.box(f.b.s, nu ? fu + nu * 0.001 : clampU, Y0, nv ? fv + nv * 0.001 : clampV, 0.03, H - 0.035, 0.03, col(c, '#a5574a'), { top: stone });
    }
  });
  const top = Y0 + H;
  parapet(f, -w, cv - d, w, cv + d, top, 0.04, 0.026, stone);
  const units = Math.max(2, Math.round(w * 3));
  for (let i = 0; i < units; i++) {
    const u = -w + ((i + 0.5) / units) * 2 * w;
    chiller(c, u, cv + d * 0.4, top, Math.min(0.11, (w / units) * 1.1), '#c9ced2');
  }
  const mu = -w * 0.55, mv = cv - d * 0.45, mh = 0.34;
  const steel = col(c, '#d9534a');
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) emitStrut(f, f.b.m, [mu + su * 0.06, top, mv + sv * 0.06], [mu + su * 0.012, top + mh, mv + sv * 0.012], 0.006, steel);
  for (const [y, s] of [[top + mh * 0.35, 0.044], [top + mh * 0.7, 0.027]]) {
    f.rbox(f.b.m, mu - s, mv - s, mu + s, mv + s, y, 0.008, col(c, '#eceeef'));
  }
  f.hcylV(f.b.m, mv + 0.03, mv + 0.045, mu + 0.03, top + mh * 0.82, 0.04, col(c, '#eef0f1'), 10);
  beaconAt(c, mu, mv, top + mh, 0.05);
  lobby(c, cv + d + 0.018, Math.min(0.09, bw * 0.35), Y0, 0.12, '#3f4a52');
  statusDots(c, w * 0.35, w * 0.95, c.Z - 0.08, Y0 + 0.006, 3, '#8fd8ff');
  fence(f, -c.X, -c.Z, c.X, c.Z, 0.035, col(c, '#59636c'), 0.3, Y0);
}

/** Cooling-tower compute farm: two server halls fed by a row of concrete hyperbolic cooling towers. */
function buildCoolingTowerFarm(lot: Lot): void {
  const c = mk(lot, 401);
  const { f } = c;
  ground(c, '#9a9d93');
  const X = c.X, Z = c.Z;
  const tr = Math.min(X / 3.4, Z * 0.36);
  const tv = Z - tr - 0.035;
  const th = Math.min(0.72, 0.42 * c.k + tr * 0.6);
  const prof: Array<[number, number]> = [[0, 1], [0.28, 0.76], [0.55, 0.62], [0.78, 0.63], [1, 0.73]];
  for (const i of [-1, 0, 1]) {
    const cu = i * tr * 2.18;
    const h = th * (i === 0 ? 1.12 : 1);
    for (let k = 0; k < prof.length - 1; k++) {
      const [t0, r0] = prof[k], [t1, r1] = prof[k + 1];
      const last = k === prof.length - 2;
      emitLoft(f, f.b.s, regularRing(14, tr * r0, tr * r0, 0, cu, tv), regularRing(14, tr * r1, tr * r1, 0, cu, tv), Y0 + h * t0, Y0 + h * t1, col(c, k % 2 ? '#cfccc3' : '#d9d6cd'), col(c, '#3d454b'), 0, last);
    }
    const rimR = tr * 0.75;
    const rim = regularRing(14, rimR, rimR, 0, cu, tv);
    rim.forEach((p, k) => {
      const q = rim[(k + 1) % rim.length];
      emitStrut(f, f.b.m, [p[0], Y0 + h + 0.006, p[1]], [q[0], Y0 + h + 0.006, q[1]], 0.008, col(c, '#c4453a'));
    });
    if (i === 0) beaconAt(c, cu + rimR, tv, Y0 + h + 0.012, 0.035);
  }
  const hb = -Z + 0.05, hf = tv - tr - 0.09;
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? -X + 0.03 : 0.04, u1 = s < 0 ? -0.04 : X - 0.03;
    const y = winBox(c, u0, hb, u1, hf, Y0, floorsOf(c, 3), s < 0 ? '#e3e5e2' : '#cdd4d8', '#22506a', { roofHex: '#8f9599', winH: 0.05, wFrac: 0.8, seed: s + 3 });
    f.rbox(f.b.s, u0 - 0.006, hf - 0.004, u1 + 0.006, hf + 0.008, y - 0.05, 0.035, col(c, s < 0 ? '#2f86a8' : '#d9842f'));
    parapet(f, u0, hb, u1, hf, y, 0.022, 0.016, col(c, '#f4f5f3'));
    for (let i = 0; i < 2; i++) chiller(c, u0 + (u1 - u0) * (0.28 + 0.44 * i), (hb + hf) / 2, y, Math.min(0.085, (u1 - u0) * 0.16));
  }
  for (const s of [-0.5, 0.5]) f.hcylV(f.b.m, hf + 0.012, tv - tr * 0.9, s * tr * 2.2, Y0 + 0.035, 0.022, col(c, s < 0 ? '#2f74c4' : '#c4453a'), 8);
  statusDots(c, -X + 0.06, -0.08, hf + 0.004, Y0 + 0.012, 4, '#7dffb0');
}

/** Micro-reactor data campus: a domed containment vessel powering twin halls through a small switchyard. */
function buildReactorDataCampus(lot: Lot): void {
  const c = mk(lot, 409);
  const { f } = c;
  ground(c, '#adb0a5');
  const X = c.X, Z = c.Z;
  const M = Math.min(X, Z);
  const r = M * 0.3;
  const du = -X + r + 0.06, dv = -Z + r + 0.06;
  const dh = floorsOf(c, 3) * 0.1;
  f.cyl(f.b.s, du, Y0, dv, r, dh, col(c, '#e9e7de'), 18);
  f.cyl(f.b.s, du, Y0 + dh * 0.72, dv, r * 1.05, 0.028, col(c, '#2f8aa0'), 18);
  f.dome(f.b.s, du, Y0 + dh, dv, r, col(c, '#f2f0e8'), 18, 5, 0.8);
  f.cyl(f.b.m, du, Y0 + dh + r * 0.8 - 0.01, dv, 0.03, 0.05, col(c, '#8b949b'), 8);
  beaconAt(c, du, dv, Y0 + dh + r * 0.8 + 0.04, 0.05);
  const halls: Array<[number, number, number, number]> = [
    [du + r + 0.07, -Z + 0.04, X - 0.03, -Z + M * 0.62],
    [-X + 0.06, Z - M * 0.72, X - 0.03, Z - M * 0.24],
  ];
  halls.forEach(([u0, v0, u1, v1], i) => {
    if (u1 - u0 < 0.08) return;
    const y = winBox(c, u0, v0, u1, v1, Y0, floorsOf(c, 2) + i, '#3f4c5a', '#1f4a66', { roofHex: '#c9cdd0', winH: 0.04, wFrac: 0.86, seed: i * 7 });
    glowBar(c, u0 + 0.02, v1 + 0.001, u1 - 0.02, v1 + 0.009, y - 0.03, 0.016, '#59d8ff', '#8fa6b4');
    parapet(f, u0, v0, u1, v1, y, 0.02, 0.014, col(c, '#eef0f1'));
    const n = Math.max(1, Math.floor((u1 - u0) / 0.2));
    for (let k = 0; k < n; k++) chiller(c, u0 + ((k + 0.5) * (u1 - u0)) / n, (v0 + v1) / 2, y, Math.min(0.085, (u1 - u0) * 0.3));
  });
  // switchyard: gantries, transformers and lines back to the reactor
  const sv = Z - M * 0.1;
  const steel = col(c, '#8b949b');
  for (const su of [-0.6, 0, 0.6]) {
    const u = su * X;
    f.box(f.b.s, u, Y0, sv, 0.07, 0.055, 0.06, col(c, '#6f7a82'), { top: col(c, '#b9c0c6') });
    for (const o of [-0.022, 0.022]) f.cyl(f.b.m, u + o, Y0 + 0.055, sv, 0.007, 0.04, col(c, '#c4754a'), 5);
    f.box(f.b.m, u + 0.11, Y0, sv, 0.012, 0.19, 0.012, steel);
  }
  emitStrut(f, f.b.m, [-0.6 * X + 0.11, Y0 + 0.185, sv], [0.6 * X + 0.11, Y0 + 0.185, sv], 0.0042, steel);
  fence(f, -X + 0.01, -Z + 0.01, X - 0.01, Z - 0.01, 0.035, col(c, '#4c535b'), 0.24, Y0);
}

/** One tilted photovoltaic table, high at the back, on two legs. */
function pvTable(c: C, u0: number, u1: number, v0: number, v1: number, y: number): void {
  const { f } = c;
  const hi = y + (v1 - v0) * 0.4;
  const top = col(c, '#24437a'), under = col(c, '#9aa3ab');
  oq(f, f.b.m, [[u0, hi, v0], [u1, hi, v0], [u1, y, v1], [u0, y, v1]], [0, 1, 0.4], top);
  oq(f, f.b.s, [[u0, hi - 0.008, v0], [u1, hi - 0.008, v0], [u1, y - 0.008, v1], [u0, y - 0.008, v1]], [0, -1, -0.4], under);
  emitStrut(f, f.b.m, [u0, hi + 0.001, v0], [u1, hi + 0.001, v0], 0.005, col(c, '#e6eaed'));
  emitStrut(f, f.b.m, [u0, y + 0.001, v1], [u1, y + 0.001, v1], 0.005, col(c, '#e6eaed'));
  detail(f, () => {
    const n = Math.max(2, Math.round((u1 - u0) / 0.11));
    for (let i = 1; i < n; i++) {
      const u = u0 + ((u1 - u0) * i) / n;
      emitStrut(f, f.b.m, [u, hi + 0.003, v0], [u, y + 0.003, v1], 0.0028, col(c, '#cfd6dc'));
    }
  });
}

/** Solar-canopy data yard: a server hall with a photovoltaic roof, panel rows and grid-battery containers. */
function buildSolarDataYard(lot: Lot): void {
  const c = mk(lot, 419);
  const { f } = c;
  ground(c, '#c2b595');
  const X = c.X, Z = c.Z;
  const hf = -Z + Z * 0.78;
  const y = winBox(c, -X + 0.05, -Z + 0.05, X * 0.5, hf, Y0, floorsOf(c, 4, 3), '#d8d3c4', '#2f5266', { roofHex: '#8d8a80', winH: 0.058, wFrac: 0.76, sill: '#a9a393' });
  parapet(f, -X + 0.05, -Z + 0.05, X * 0.5, hf, y, 0.022, 0.016, col(c, '#f2eee0'));
  const rows = Z > 0.8 ? 3 : 2;
  const span = (hf - (-Z + 0.05)) / rows;
  for (let i = 0; i < rows; i++) {
    const v0 = -Z + 0.08 + i * span;
    pvTable(c, -X + 0.08, X * 0.47, v0, v0 + span * 0.66, y + 0.035);
    for (const u of [-X + 0.12, X * 0.43]) f.box(f.b.m, u, y, v0 + span * 0.33, 0.01, 0.035 + span * 0.12, 0.01, col(c, '#8b949b'));
  }
  // battery containers down the right-hand side
  const bx = X * 0.76;
  const cnt = Z > 0.8 ? 4 : 3;
  const step = (Z * 2 - 0.1) / cnt;
  for (let i = 0; i < cnt; i++) {
    const v = -Z + 0.05 + (i + 0.5) * step;
    f.box(f.b.m, bx, Y0, v, X * 0.36, 0.085, step * 0.68, col(c, i % 2 ? '#f0f1ee' : '#dfe3df'), { top: col(c, '#c4c9c6') });
    f.box(f.b.s, bx, Y0 + 0.085, v, X * 0.2, 0.022, step * 0.3, col(c, '#59636c'));
    statusDots(c, bx - X * 0.14, bx + X * 0.14, v + step * 0.34, Y0 + 0.05, 3, '#7dffb0');
  }
  // ground-mounted arrays in front of the hall
  for (let i = 0; i < 2; i++) {
    const v0 = hf + 0.1 + i * ((Z - hf - 0.14) / 2);
    const depth = (Z - hf - 0.14) / 2 - 0.05;
    if (depth < 0.05) continue;
    pvTable(c, -X + 0.06, X * 0.46, v0, v0 + depth, Y0 + 0.055);
    for (const u of [-X + 0.12, -X * 0.25, X * 0.4]) f.box(f.b.m, u, Y0, v0 + depth * 0.5, 0.012, 0.05 + depth * 0.2, 0.012, col(c, '#8b949b'));
  }
  lampPost(f, X * 0.52, Z - 0.03, Y0, 0.1, c.on);
}

/** Rotunda data hall: a drum of server floors behind tall radial louvre blades, great fans on the roof. */
function buildDrumHall(lot: Lot): void {
  const c = mk(lot, 421);
  const { f } = c;
  const r = Math.min(c.a - 0.1, 1.0) * 0.92;
  plaza(c, r, r, '#b6b9b4');
  f.cyl(f.b.s, 0, Y0, 0, r * 1.08, 0.03, col(c, '#7d8488'), 24);
  const n = floorsOf(c, 5, 4);
  const top = shaft(c, () => regularRing(16, r * 0.9, r * 0.9), Y0 + 0.03, n * 0.1, '#56636e', '#1f5572', { seed: 61, top: '#8d959b' });
  const fins = 24;
  const fin = col(c, '#f0ede4'), accent = col(c, '#d9793f');
  for (let i = 0; i < fins; i++) {
    const a = (i / fins) * Math.PI * 2 + 0.06;
    const hi = top + 0.025 + 0.045 * (i % 3);
    emitStrut(f, f.b.s, [Math.cos(a) * r, Y0 + 0.03, Math.sin(a) * r], [Math.cos(a) * r, hi, Math.sin(a) * r], 0.013, i % 6 === 0 ? accent : fin);
  }
  f.cyl(f.b.s, 0, top, 0, r * 0.8, 0.022, col(c, '#c9ced0'), 20);
  const fr = r * 0.24;
  const spots: Pt2[] = [[0, 0], [r * 0.48, 0], [-r * 0.48, 0], [0, r * 0.48], [0, -r * 0.48]];
  spots.forEach(([u, v]) => {
    f.cyl(f.b.m, u, top + 0.022, v, fr * 0.9, 0.05, col(c, '#dfe3e5'), 12, fr * 0.82, col(c, '#2e353c'));
    f.cyl(f.b.m, u, top + 0.072, v, fr * 0.14, 0.012, col(c, '#aeb6bc'), 6);
    detail(f, () => {
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + 0.4;
        emitStrut(f, f.b.m, [u, top + 0.077, v], [u + Math.cos(a) * fr * 0.72, top + 0.077, v + Math.sin(a) * fr * 0.72], 0.0045, col(c, '#aeb6bc'));
      }
    });
  });
  if (c.on) {
    const ring = regularRing(24, r * 1.04, r * 1.04);
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      emitStrut(f, f.b.e, [p[0], Y0 + 0.037, p[1]], [q[0], Y0 + 0.037, q[1]], 0.006, rgb('#59d8ff'), ACCENT);
    });
  }
  lobby(c, r * 1.0, r * 0.16, Y0 + 0.03, 0.09, '#d9793f');
}

/** Chapel supercomputer hall: a stone chapel with lancet windows aglow over the racks, plant yard alongside.
 *  After the Torre Girona chapel that houses MareNostrum in Barcelona; the massing is not surveyed. */
function buildChapelCompute(lot: Lot): void {
  const c = mk(lot, 431);
  const { f } = c;
  ground(c, '#b3ac9b');
  const X = c.X, Z = c.Z;
  const w = Math.min(X - 0.09, 0.95), d = Math.min(Z * 0.36, 0.42);
  const cv = -Z + d + 0.1;
  const H = floorsOf(c, 4, 4) * 0.1;
  const stone = col(c, '#d6c29a'), trim = col(c, '#efe3c4'), slate = col(c, '#596873');
  f.rbox(f.b.s, -w, cv - d, w, cv + d, Y0, H, stone, { top: col(c, '#8a8272') });
  const glass = glassOf(c, '#245a78', COOL_LIT);
  const bays = w > 0.6 ? 6 : 4;
  const bw = (2 * w) / bays;
  for (const s of [-1, 1]) {
    for (let i = 0; i < bays; i++) {
      const u = -w + (i + 0.5) * bw, v = cv + s * d;
      const half = bw * 0.24, spring = Y0 + H - 0.11;
      const glow = winGlow(c, (s > 0 ? 40 : 0) + i, 0.75);
      f.face(f.b.g, u, v, 0, s, -half, half, Y0 + 0.07, spring, glass, glow, 0.005);
      const vv = v + s * 0.005;
      oq(f, f.b.g, [[u - half, spring, vv], [u + half, spring, vv], [u, spring + half * 1.6, vv]], [0, 0, s], glass, glow);
      emitStrut(f, f.b.s, [u - half, spring, vv + s * 0.004], [u, spring + half * 1.6, vv + s * 0.004], 0.0065, trim);
      emitStrut(f, f.b.s, [u + half, spring, vv + s * 0.004], [u, spring + half * 1.6, vv + s * 0.004], 0.0065, trim);
      detail(f, () => {
        for (let k = 1; k < 4; k++) f.face(f.b.m, u, v, 0, s, -half, half, Y0 + 0.07 + k * ((spring - Y0 - 0.07) / 4) - 0.004, Y0 + 0.07 + k * ((spring - Y0 - 0.07) / 4) + 0.004, col(c, '#3a4148'), 0, 0.01);
      });
    }
    for (let i = 0; i <= bays; i++) {
      const u = Math.max(-w + 0.013, Math.min(w - 0.013, -w + i * bw));
      f.rbox(f.b.s, u - 0.018, s > 0 ? cv + d - 0.004 : cv - d - 0.052, u + 0.018, s > 0 ? cv + d + 0.052 : cv - d + 0.004, Y0, H * 0.72, trim, { top: slate });
    }
  }
  const roofTop = pitchedRoof(f, -w, cv - d, w, cv + d, Y0 + H, d * 0.72, slate, { kind: 'gable', ridgeU: true, overhang: 0.016, gableWall: stone, trim });
  // rose window in the street gable and a bell gable over it
  const ry = Y0 + H + d * 0.26, rr = d * 0.2;
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
    const x = w + 0.022;
    oq(f, f.b.g, [[x, ry, cv], [x, ry + Math.sin(a0) * rr, cv + Math.cos(a0) * rr], [x, ry + Math.sin(a1) * rr, cv + Math.cos(a1) * rr]], [1, 0, 0], glassOf(c, i % 2 ? '#3f6fa8' : '#6a4f9a', WARM_LIT), winGlow(c, 90 + i, 0.75));
    emitStrut(f, f.b.s, [x + 0.003, ry + Math.sin(a0) * rr * 1.1, cv + Math.cos(a0) * rr * 1.1], [x + 0.003, ry + Math.sin(a1) * rr * 1.1, cv + Math.cos(a1) * rr * 1.1], 0.0065, trim);
  }
  const by = Y0 + H + d * 0.72;
  for (const s of [-1, 1]) f.box(f.b.s, w - 0.03, by - 0.03, cv + s * 0.045, 0.045, 0.16, 0.028, trim);
  f.rbox(f.b.s, w - 0.058, cv - 0.07, w - 0.002, cv + 0.07, by + 0.13, 0.03, slate);
  f.cyl(f.b.m, w - 0.03, by + 0.06, cv, 0.024, 0.04, col(c, '#c4964a'), 8, 0.01);
  f.box(f.b.m, w - 0.03, Math.max(roofTop, by + 0.16), cv, 0.008, 0.07, 0.008, col(c, '#59636c'));
  // cooling plant screened in the front yard
  const pv = Math.min(Z - 0.14, cv + d + 0.22);
  const units = Math.max(2, Math.round(X * 4));
  for (let i = 0; i < units; i++) chiller(c, -X + 0.1 + ((i + 0.5) / units) * X * 1.2, pv, Y0, Math.min(0.09, (X * 0.7) / units));
  f.hcylU(f.b.m, -X + 0.1, X * 0.3, cv + d + 0.085, Y0 + 0.028, 0.02, col(c, '#2f86a8'), 8);
  statusDots(c, X * 0.45, X * 0.9, Z - 0.06, Y0 + 0.006, 3, '#7dffb0');
  trees(c, [[X - 0.1, Z - 0.16], [X - 0.1, pv - 0.1]], 0.42, true);
}

/** Rock-portal vault: servers tunnelled into a granite crag, blast doors under a lit concrete portal. */
function buildRockVault(lot: Lot): void {
  const c = mk(lot, 433);
  const { f } = c;
  ground(c, '#8f9a78');
  const X = c.X - 0.05, Z = c.Z - 0.05;
  const M = Math.min(X, Z);
  const H = Math.min(0.85, 0.3 + M * 0.3) * (0.9 + 0.1 * c.k);
  const bumps = Array.from({ length: 11 }, (_, i) => 0.84 + 0.16 * lot.r(5690 + (i % 10)));
  const crag = (s: number, dv: number, rot: number): Pt2[] => {
    const out: Pt2[] = [];
    for (let i = 0; i < 11; i++) {
      const a = rot - (i / 11) * Math.PI * 2;
      const b = bumps[(i + Math.round(rot * 7) + 11) % 11];
      out.push([Math.cos(a) * X * s * b, dv + Math.sin(a) * Z * 0.66 * s * b]);
    }
    return out;
  };
  const back = -Z * 0.3;
  const l0 = crag(1, back, 0.2), l1 = crag(0.82, back - Z * 0.04, 0.34), l2 = crag(0.55, back - Z * 0.06, 0.2), l3 = crag(0.24, back - Z * 0.02, 0.45);
  loft(c, l0, l1, Y0, Y0 + H * 0.38, '#8d877c', '#7f8a62');
  loft(c, l1, l2, Y0 + H * 0.38, Y0 + H * 0.74, '#9d978c', '#7f8a62');
  loft(c, l2, l3, Y0 + H * 0.74, Y0 + H, '#b0aba1', '#e8ebe8');
  // portal cut into the face
  const pw = M * 0.32, ph = Math.min(0.26, H * 0.5);
  const vf = back + Z * 0.66 + 0.02;
  const concrete = col(c, '#cfccc2');
  f.rbox(f.b.s, -pw, vf - Z * 0.3, pw, vf, Y0, ph, concrete, { top: col(c, '#a9a69c') });
  f.rbox(f.b.s, -pw * 1.18, vf - 0.03, pw * 1.18, vf + 0.035, Y0 + ph, 0.045, col(c, '#e4e1d6'));
  f.face(f.b.s, 0, vf, 0, 1, -pw * 0.6, pw * 0.6, Y0 + 0.004, Y0 + ph * 0.78, col(c, '#3f474e'), 0, 0.005);
  for (let i = 0; i < 4; i++) {
    f.face(f.b.s, -pw * 0.45 + i * pw * 0.3, vf, 0, 1, -pw * 0.07, pw * 0.07, Y0 + ph * 0.1, Y0 + ph * 0.18, col(c, '#f0c030'), 0, 0.009);
  }
  glowBar(c, -pw * 0.66, vf + 0.001, pw * 0.66, vf + 0.014, Y0 + ph * 0.82, 0.022, '#8fe3ff');
  statusDots(c, -pw * 0.98, -pw * 0.66, vf, Y0 + ph * 0.4, 1, '#ff9a3c');
  statusDots(c, pw * 0.66, pw * 0.98, vf, Y0 + ph * 0.4, 1, '#7dffb0');
  // vent stacks and antenna on the crag
  for (const [su, sv, extra] of [[-0.34, -0.1, 0.02], [0.3, 0.05, -0.04]]) {
    const u = su * X, v = back + sv * Z;
    f.cyl(f.b.s, u, Y0 + H * 0.45, v, 0.042, H * 0.55 + 0.07 + extra, concrete, 10, 0.042, col(c, '#3d454b'));
    f.cyl(f.b.m, u, Y0 + H + 0.04 + extra, v, 0.052, 0.016, col(c, '#c4453a'), 10);
  }
  beaconAt(c, 0, back, Y0 + H - 0.004, 0.16);
  f.flat(f.b.s, -pw, vf + 0.04, pw, Z, Y0 + 0.003, col(c, '#59606a'));
  fence(f, -X, vf + 0.04, X, Z, 0.04, col(c, '#4c535b'), pw * 1.8, Y0 + 0.004);
  f.rbox(f.b.s, pw + 0.05, Z - 0.12, pw + 0.13, Z - 0.05, Y0, 0.07, col(c, '#e4e1d6'), { top: col(c, '#c4453a') });
  trees(c, [[-X + 0.08, Z - 0.1], [-X * 0.62, Z - 0.14], [X - 0.08, Z - 0.1]], 0.45, true);
}

/** River-cooled hall: blue and red mains run from an intake pond through a pump house into the server floors. */
function buildWaterCooledHall(lot: Lot): void {
  const c = mk(lot, 439);
  const { f } = c;
  ground(c, '#a7ab9c');
  const X = c.X, Z = c.Z;
  const vf = Z * 0.02;
  const H = floorsOf(c, 4, 3);
  const y = winBox(c, -X + 0.05, -Z + 0.05, X - 0.05, vf, Y0, H, '#35515c', '#2a6f8a', { roofHex: '#7d8a90', winH: 0.06, wFrac: 0.84, bays: Math.max(6, Math.round(X * 10)) });
  // folded sawtooth roof screens
  const teeth = X > 0.8 ? 5 : 3;
  const tw = (2 * X - 0.14) / teeth;
  const vb = -Z + 0.08, vt = vf - 0.03;
  for (let i = 0; i < teeth; i++) {
    const u0 = -X + 0.07 + i * tw, u1 = u0 + tw * 0.9;
    const h = 0.09;
    oq(f, f.b.m, [[u0, y, vb], [u1, y + h, vb], [u1, y + h, vt], [u0, y, vt]], [-0.5, 1, 0], col(c, '#d9dee0'));
    oq(f, f.b.s, [[u1, y, vb], [u1, y, vt], [u1, y + h, vt], [u1, y + h, vb]], [1, 0, 0], col(c, '#2f86a8'));
    for (const [v, nv] of [[vb, -1], [vt, 1]] as const) oq(f, f.b.s, [[u0, y, v], [u1, y, v], [u1, y + h, v]], [0, 0, nv], col(c, '#9fb0b8'));
  }
  // intake pond with three supply / return mains
  const pv0 = Z * 0.5, pv1 = Z - 0.05;
  pool(c, -X + 0.06, pv0, X * 0.45, pv1, Y0, '#3f8fb0');
  const hexes = ['#2f74c4', '#2f74c4', '#d0503c'];
  hexes.forEach((hex, i) => {
    const u = -X * 0.62 + i * X * 0.36;
    const r = Math.min(0.038, X * 0.07);
    const yc = Y0 + 0.075;
    f.hcylV(f.b.m, vf - 0.012, pv0 + 0.06, u, yc, r, col(c, hex), 8);
    f.cyl(f.b.m, u, Y0, pv0 + 0.06, r * 1.15, 0.075 + r * 1.2, col(c, hex), 8);
    detail(f, () => {
      for (const t of [0.25, 0.75]) f.box(f.b.s, u, Y0, vf + (pv0 - vf) * t, r * 1.6, 0.075 - r * 0.7, 0.022, col(c, '#8b9096'));
      f.hcylV(f.b.m, vf + (pv0 - vf) * 0.48, vf + (pv0 - vf) * 0.56, u, yc, r * 1.25, col(c, '#d9dee0'), 8);
    });
  });
  const pr = Math.min(0.16, X * 0.2);
  const pu = X - pr - 0.05, pv = Z - pr - 0.05;
  f.cyl(f.b.s, pu, Y0, pv, pr, 0.15, col(c, '#b4593d'), 12);
  f.cyl(f.b.s, pu, Y0 + 0.15, pv, pr * 1.12, 0.1, col(c, '#4f5d68'), 12, 0.012);
  statusDots(c, pu - pr * 0.6, pu + pr * 0.6, pv + pr, Y0 + 0.05, 2, '#ffd27a');
  statusDots(c, X * 0.36, X * 0.9, vf, Y0 + 0.016, 4, '#7dffb0');
}

/** Perforated compute cube: a dark monolith speckled with little lit openings, ringed by a moat and roof fans. */
function buildPixelCube(lot: Lot): void {
  const c = mk(lot, 443);
  const { f } = c;
  const hw = Math.min(c.a - 0.14, 0.9) * 0.94;
  plaza(c, hw + 0.08, hw + 0.08, '#c6c8c4');
  const m = hw + 0.07;
  f.rbox(f.b.s, -m, -m, m, m, Y0, 0.014, col(c, '#3d93ad'));
  f.rbox(f.b.s, -hw - 0.012, -hw - 0.012, hw + 0.012, hw + 0.012, Y0, 0.045, col(c, '#d8d6cc'));
  const H = Math.max(0.55, floorsOf(c, 8, 7) * 0.09);
  const y0 = Y0 + 0.045;
  f.rbox(f.b.s, -hw, -hw, hw, hw, y0, H, col(c, '#465364'), { top: col(c, '#8b949e') });
  const cols = Math.max(6, Math.round(hw * 20));
  const rows = Math.max(6, Math.round(H / 0.085));
  const sides: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const dark = col(c, '#232b36');
  const lights = ['#6fe0ff', '#bdf4ff', '#ffb45a'];
  sides.forEach(([nu, nv], s) => {
    const tu = nv, tv = -nu;
    const step = (2 * hw - 0.03) / cols;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const h = (lot.r(5600 + ((i * 7 + j * 13 + s * 5) % 97)) * 3 + i * 0.137 + j * 0.311) % 1;
        if (h < 0.42) continue;
        const t = -hw + 0.015 + (i + 0.5) * step;
        const yb = y0 + 0.02 + (j * (H - 0.05)) / rows;
        const big = h > 0.86;
        const lit = c.on && h > 0.6;
        const hex = lights[(i + j * 2 + s) % 3];
        f.face(lit ? f.b.g : f.b.s, nu * hw + tu * t, nv * hw + tv * t, nu, nv, -step * (big ? 0.42 : 0.28), step * (big ? 0.42 : 0.28), yb, yb + ((H - 0.05) / rows) * (big ? 0.66 : 0.5), lit ? dayGlassTint(dark, col(c, hex), true, 0.15) : dark, lit ? winGlow(c, (s * rows + j) * cols + i, 0.8) : 0, 0.005);
      }
    }
  });
  const top = y0 + H;
  parapet(f, -hw, -hw, hw, hw, top, 0.03, 0.022, col(c, '#eef0ee'));
  const n = hw > 0.5 ? 3 : 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const u = -hw + ((i + 0.5) / n) * 2 * hw, v = -hw + ((j + 0.5) / n) * 2 * hw;
    f.cyl(f.b.m, u, top, v, (hw / n) * 0.62, 0.045, col(c, '#cfd4d8'), 10, (hw / n) * 0.55, col(c, '#2e353c'));
  }
  glowBar(c, -hw, hw - 0.008, hw, hw + 0.008, top + 0.03, 0.014, '#6fe0ff', '#8fa6b4');
  glowBar(c, hw - 0.008, -hw, hw + 0.008, hw - 0.012, top + 0.03, 0.014, '#6fe0ff', '#8fa6b4');
  lobby(c, hw + 0.012, hw * 0.2, y0, 0.09, '#eef0ee');
}

/* ------------------------------------------------------------------------------------------ */
/* Registry                                                                                    */
/* ------------------------------------------------------------------------------------------ */
const entry = (
  name: string,
  label: string,
  style: string,
  fn: (lot: Lot) => void,
  structures: ComIndVariantEntry['structures'],
  minEra: number
): ComIndVariantEntry => ({ name, label, style, fn, structures, minEra });

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  of2_pagoda_office_tower: 'urn lamp bench planter',
  of2_inverted_pyramid: 'planter bench bollards',
  of2_globe_assurance: 'bollards planter bench lamp',
  of2_quadrant_stair: 'planter bench rack',
  of2_sawtooth_bay_tower: 'planter bench bollards',
  of2_halo_ring_tower: 'planter bench bollards',
  of2_clover_drums: 'planter bench rack',
  of2_leaning_gate_twins: 'bollards planter bench',
  of2_hung_floor_mast: 'planter bench bollards',
  of2_exposed_services: 'rack bollards bench bins',
  of2_folded_origami: 'planter bench bollards',
  of2_looped_cantilever: 'planter bench cafe',
  of2_hyperboloid_waist: 'planter bench bollards',
  of2_tulip_bud: 'planter bench topiary',
  of2_copper_dome_trust: 'topiary lamp bench bollards',
  of2_iron_oriel_chambers: 'lamp bench rack sign',
  of2_gothic_press_tower: 'lamp bench sign pallets',
  of2_porthole_tower: 'planter bench rack',
  of2_sky_portal_blade: 'planter bench bollards',
  of2_twin_crescents: 'planter bench cafe rack',
  of2_honeycomb_pods: 'planter bench rack',
  of2_three_wing_star: 'planter bench bollards rack',
  of2_barrel_studios: 'rack cafe bench planter',
  of2_mission_arcade_court: 'urn pots bench',
  of2_meadow_landscraper: 'rack picnic bench rocks',
  of2_tensile_canopy_park: 'cafe rack planter bench',
  of2_counting_house_yard: 'cart barrel crates bench',
  of2_geodesic_domes: 'rack picnic planter bench',
  of2_crisscross_bars: 'rack planter bench bollards',
  of2_mirror_glass_park: 'planter bench bollards',
  of2_mainframe_centre: 'bollards sign bench bins',
  of2_switch_exchange_hall: 'bollards bins pallets lamp',
  of2_cooling_tower_farm: 'bollards pallets bins sign',
  of2_reactor_data_campus: 'bollards sign rack bins',
  of2_solar_data_yard: 'bollards sign pallets bins',
  of2_louvre_rotunda_hall: 'planter bollards bench sign',
  of2_chapel_supercomputer: 'bench lamp bollards topiary',
  of2_rock_portal_vault: 'bollards sign rocks lamp pallets bins',
  of2_river_cooled_hall: 'bollards bench sign pallets',
  of2_pixel_compute_cube: 'planter bollards bench sign',
};

export const COM_OFFICES2_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  entry('of2_pagoda_office_tower', 'Pagoda-Tiered Office Tower', 'Tiled-Eave Pagoda Modern', buildPagodaOffice, ['office_tower'], 2),
  entry('of2_inverted_pyramid', 'Top-Heavy Inverted Pyramid Offices', 'Inverted-Ziggurat Brutalism', buildInvertedPyramid, ['office_tower'], 3),
  entry('of2_globe_assurance', 'Globe-Crowned Assurance Building', 'Edwardian Commercial Baroque', buildGlobeAssurance, ['office_tower'], 2),
  entry('of2_quadrant_stair', 'Stair-Step Quadrant Tower', 'Spiralling Quadrant Massing', buildQuadrantStair, ['office_tower', 'business_park'], 3),
  entry('of2_sawtooth_bay_tower', 'Bronze Saw-Tooth Bay Tower', 'Faceted Bay-Window Modern', buildSawtoothBay, ['office_tower'], 3),
  entry('of2_halo_ring_tower', 'Floating-Halo Oval Tower', 'Ringed Sun-Shade Skyscraper', buildHaloRings, ['office_tower'], 4),
  entry('of2_clover_drums', 'Four-Leaf Drum Tower', 'Clustered Cylinder Modern', buildCloverDrums, ['office_tower'], 3),
  entry('of2_leaning_gate_twins', 'Leaning Gateway Twins', 'Inclined Twin-Tower Gate', buildLeaningGate, ['office_tower'], 4),
  entry('of2_hung_floor_mast', 'Hanging-Floor Mast Tower', 'Suspended Structure High-Tech', buildHungMast, ['office_tower'], 3),
  entry('of2_exposed_services', 'Inside-Out Services Tower', 'High-Tech Exposed Services', buildServicesExposed, ['office_tower'], 4),
  entry('of2_folded_origami', 'Folded-Paper Crease Tower', 'Faceted Origami Skyscraper', buildFoldedOrigami, ['office_tower'], 5),
  entry('of2_looped_cantilever', 'Looped Cantilever Headquarters', 'Braced Continuous Loop', buildLoopedCantilever, ['office_tower'], 5),
  entry('of2_hyperboloid_waist', 'Pinched-Waist Lattice Tower', 'Hyperboloid Gridshell', buildHyperboloid, ['office_tower'], 4),
  entry('of2_tulip_bud', 'Tulip-Bud Crown Tower', 'Organic Bloom Skyscraper', buildTulipBud, ['office_tower'], 5),
  entry('of2_copper_dome_trust', 'Copper-Dome Trust Building', 'Victorian Corner Rotunda', buildCopperDomeTrust, ['office_tower', 'business_park'], 2),
  entry('of2_iron_oriel_chambers', 'Iron-Oriel Chambers', 'Victorian Oriel-Bay Offices', buildOrielChambers, ['office_tower', 'business_park'], 2),
  entry('of2_gothic_press_tower', 'Buttressed Gothic Press Tower', 'Neo-Gothic Commercial Tower', buildGothicPress, ['office_tower'], 2),
  entry('of2_porthole_tower', 'Round-Window Aluminium Tower', 'Porthole Curtain Wall', buildPortholeTower, ['office_tower'], 3),
  entry('of2_sky_portal_blade', 'Sky-Portal Blade Tower', 'Pierced-Crown Supertall', buildSkyPortal, ['office_tower'], 5),
  entry('of2_twin_crescents', 'Twin Crescent Offices', 'Curved-Slab Civic Modern', buildCrescentSlabs, ['office_tower', 'business_park'], 3),
  entry('of2_honeycomb_pods', 'Honeycomb Pod Campus', 'Hexagonal Pavilion Cluster', buildHexPods, ['business_park'], 4),
  entry('of2_three_wing_star', 'Three-Wing Research Star', 'Radial Laboratory Campus', buildStarWing, ['business_park'], 3),
  entry('of2_barrel_studios', 'Barrel-Vault Studio Row', 'Curved-Roof Workshop Offices', buildBarrelStudios, ['business_park'], 3),
  entry('of2_mission_arcade_court', 'Mission-Arcade Business Court', 'Spanish Colonial Patio Offices', buildMissionCourt, ['business_park'], 2),
  entry('of2_meadow_landscraper', 'Rooftop-Meadow Landscraper', 'Sloped Green-Roof Wedges', buildMeadowRamp, ['business_park'], 5),
  entry('of2_tensile_canopy_park', 'Tented-Plaza Innovation Park', 'Tensile Canopy Campus', buildTentPark, ['business_park'], 4),
  entry('of2_counting_house_yard', 'Counting-House Yard Offices', 'Victorian Brick Courtyard', buildCountingYard, ['business_park', 'office_tower'], 2),
  entry('of2_geodesic_domes', 'Glasshouse Dome Campus', 'Geodesic Garden Offices', buildDomeCampus, ['business_park'], 5),
  entry('of2_crisscross_bars', 'Criss-Cross Stacked-Bar Offices', 'Stacked Cantilever Bars', buildCrissCross, ['business_park', 'office_tower'], 4),
  entry('of2_mirror_glass_park', 'Mirror-Glass Office Park', '1980s Suburban Reflective', buildMirrorPark, ['business_park'], 3),
  entry('of2_mainframe_centre', 'Punch-Card Mainframe Centre', 'Mid-Century Computer Hall', buildMainframeCentre, ['data_center'], 3),
  entry('of2_switch_exchange_hall', 'Brick Switching-Exchange Data Hall', 'Converted Telephone Exchange', buildSwitchExchange, ['data_center', 'office_tower'], 3),
  entry('of2_cooling_tower_farm', 'Cooling-Tower Compute Farm', 'Evaporative-Cooled Halls', buildCoolingTowerFarm, ['data_center'], 4),
  entry('of2_reactor_data_campus', 'Micro-Reactor Data Campus', 'Nuclear-Powered Compute', buildReactorDataCampus, ['data_center'], 5),
  entry('of2_solar_data_yard', 'Solar-Canopy Data Yard', 'Photovoltaic and Battery Compute', buildSolarDataYard, ['data_center', 'business_park'], 4),
  entry('of2_louvre_rotunda_hall', 'Louvred Rotunda Data Hall', 'Radial Free-Air Cooling', buildDrumHall, ['data_center'], 4),
  entry('of2_chapel_supercomputer', 'Chapel Supercomputer Hall', 'Adapted Stone Chapel', buildChapelCompute, ['data_center'], 3),
  entry('of2_rock_portal_vault', 'Granite Rock-Portal Vault', 'Tunnelled Mountain Bunker', buildRockVault, ['data_center'], 3),
  entry('of2_river_cooled_hall', 'River-Cooled Pipe Gallery Hall', 'Water-Cooled Compute', buildWaterCooledHall, ['data_center'], 4),
  entry('of2_pixel_compute_cube', 'Perforated Compute Cube', 'Pixel-Pierced Monolith', buildPixelCube, ['data_center'], 5),
], YARDS);
