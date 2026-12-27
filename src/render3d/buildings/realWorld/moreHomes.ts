/**
 * 14 additional real-world residential designs (houses, townhouses, villas, apartments) spanning 6 continents
 * and all 5 style eras. Massing, rooflines, domes, chimneys, and core window glow emit at every zoom; fine
 * trim, shutters, railings, flower boxes, rafters, lanterns, and garden props emit inside detail().
 * Randomness derives exclusively from lot.r(580) expanded via hash01(base, k, 581).
 * Unpowered, abandoned, or damaged lots emit strictly zero emissive.
 */
import type { GeoBatch } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  WIN_DAY,
  chimneyStack,
  detail,
  hash01,
  lawn,
  mix,
  pad,
  parapet,
  pitchedRoof,
  rgb,
  shade,
  weatherCol,
  windowRows,
} from '../kit.ts';
import { flowerPatch } from '../homeVariants.ts';
import type { RealWorldDesign } from './types.ts';

const Y0 = 0.008;
const BOARD = rgb('#5b4a3a');
const WARM: RGB[] = ['#ffcf7a', '#ffe9b8', '#ffb060'].map(rgb);

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  g: GeoBatch;
  e: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  /** 0 when dark, abandoned, or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  rnd: (k: number) => number;
  seed: number;
}

function ctx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const base = Math.floor(lot.r(580) * 1e6);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    g: lot.f.b.g,
    e: lot.f.b.e,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc,
    col: (hex: string): RGB => wc(rgb(hex)),
    rnd: (k: number): number => hash01(base, k, 581),
    seed: (base % 9973) + lot.tx * 13 + lot.ty * 7,
  };
}

/** Residential window pane strictly inside 0.44..0.86 warm tungsten band (midnight retention on high panes). */
function pane(
  c: Ctx,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  k: number,
  off = 0.005,
  day: RGB = WIN_DAY,
  alwaysLit = false
): void {
  if (t1 - t0 < 0.008 || y1 - y0 < 0.008) return;
  if (c.boarded) {
    c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(BOARD), 0, off);
  } else if (c.lit > 0 && (alwaysLit || c.rnd(k) < 0.25 + c.lit * 0.62)) {
    const warm = WARM[Math.abs(k) % WARM.length];
    const em = alwaysLit ? 0.82 : 0.46 + c.rnd(k + 5003) * 0.38;
    c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, mix(day, warm, 0.12), em, off);
  } else {
    c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, day, 0, off);
  }
}

/** Steady warm residential porch/courtyard lantern (2.78..2.86 avoids 0.90..1.99 neon flicker). */
function porchLantern(c: Ctx, u: number, y: number, v: number, sz = 0.018): void {
  if (c.lit > 0) {
    c.f.box(c.e, u, y, v, sz, sz * 1.25, sz, rgb('#ffe6a8'), { e: 2.82 });
  } else {
    c.f.box(c.m, u, y, v, sz, sz * 1.25, sz, c.col('#3a3e44'));
  }
}

/** Detached house capped body bounds so every house sits on a generous green lawn (35-45% grass visible). */
function houseBounds(hu: number, hv: number, maxW: number, maxD: number, frontMargin = 0.15): { u0: number; u1: number; v0: number; v1: number } {
  const bw = Math.min((hu - 0.10) * 2, maxW);
  const bd = Math.min((hv - 0.12) * 2, maxD);
  const u0 = -bw * 0.5;
  const u1 = bw * 0.5;
  const v1 = Math.min(hv - frontMargin, bd * 0.5);
  const v0 = Math.max(-hv + 0.09, v1 - bd);
  return { u0, u1, v0, v1 };
}

/** Low-poly garden shrub cluster strictly inside detail(). */
function shrub(c: Ctx, u: number, v: number, r = 0.036, bloom?: RGB): void {
  if (c.boarded) return;
  const h = c.col('#3c7a38');
  c.f.dome(c.s, u, Y0 + 0.002, v, r, h, 6, 3, 0.85);
  if (bloom) {
    c.f.box(c.s, u, Y0 + r * 0.72, v, r * 0.5, r * 0.25, r * 0.5, bloom);
  }
}

/** Simple Mediterranean cypress column tree. */
function cypress(c: Ctx, u: number, v: number, h = 0.28): void {
  if (c.boarded) return;
  c.f.cyl(c.s, u, Y0 + 0.002, v, 0.011, h * 0.22, c.col('#5a4332'), 5, 0.008);
  c.f.cyl(c.s, u, Y0 + h * 0.18, v, 0.034, h * 0.82, c.col('#2f5c35'), 6, 0.008);
}

/** Emit a clean horizontal ring polygon (walls + optional cap/ring roof). */
function ringWalls(
  f: Frame,
  bat: GeoBatch,
  r: number,
  segs: number,
  y0: number,
  y1: number,
  col: RGB,
  inward = false,
  cu = 0,
  cv = 0
): void {
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = cu + Math.cos(a0) * r, z0 = cv + Math.sin(a0) * r;
    const x1 = cu + Math.cos(a1) * r, z1 = cv + Math.sin(a1) * r;
    if (inward) {
      f.quad(bat, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], col);
    } else {
      f.quad(bat, [x1, y0, z1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z1], col);
    }
  }
}

function ringStrip(
  f: Frame,
  bat: GeoBatch,
  rIn: number,
  rOut: number,
  segs: number,
  yIn: number,
  yOut: number,
  col: RGB,
  cu = 0,
  cv = 0
): void {
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    f.quad(
      bat,
      [cu + c0 * rOut, yOut, cv + s0 * rOut],
      [cu + c0 * rIn, yIn, cv + s0 * rIn],
      [cu + c1 * rIn, yIn, cv + s1 * rIn],
      [cu + c1 * rOut, yOut, cv + s1 * rOut],
      col
    );
  }
}

/* ========================================================================================== */
/* 1. Gamble House, Pasadena (Greene & Greene): Redwood shingles, deep gables, river stone     */
/* ========================================================================================== */
function buildGambleHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const shingle = c.col('#a8704a');
  const darkTeak = c.col('#4e3628');
  const creamTrim = c.col('#ebe0cc');
  const stone = c.col('#8d867b');
  const roof = c.col('#748256');
  const lawnCol = c.wc(P.lawn);

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, lawnCol);
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.78, 0.62, 0.16);
  const bw = u1 - u0;
  const um = (u0 + u1) * 0.5;

  // River-stone entry walkway & low terrace plinth
  f.rbox(s, um - 0.042, v1 + 0.056, um + 0.042, hv - 0.03, Y0 + 0.002, 0.006, stone);
  const terraceTop = Y0 + 0.024;
  f.rbox(s, u0 - 0.02, v1 - 0.02, u1 + 0.02, v1 + 0.054, Y0 + 0.002, 0.022, stone, { top: c.col('#9e978b') });

  // Ground floor main shingle massing
  const h1 = FLOOR_H * 1.1;
  const y1 = Y0 + 0.002 + h1;
  f.rbox(s, u0, v0, u1, v1 - 0.022, Y0 + 0.002, h1, shingle, { top: roof });

  // Second floor slightly set back on front-right to create signature sleeping porch terrace!
  const h2 = FLOOR_H * 0.98;
  const y2 = y1 + 0.003 + h2;
  const u2a = u0 + 0.02, u2b = u1 - 0.02;
  const v2a = v0 + 0.02, v2b = v1 - 0.075;
  f.rbox(s, u2a, v2a, u2b, v2b, y1 + 0.003, h2, shade(shingle, 0.96), { top: roof });
  // Projecting left-front sleeping porch bay wing with timber balustrade
  const wingU1 = u0 + bw * 0.46;
  f.rbox(s, u0 + 0.015, v2b + 0.004, wingU1, v1 - 0.026, y1 + 0.003, h2 * 0.92, darkTeak, { top: roof });

  // Signature deep low-pitched intersecting Arts & Crafts gables (wide eaves!)
  pitchedRoof(f, u2a, v2a, u2b, v2b, y2, 0.105, roof, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.044,
    gableWall: shingle,
    trim: darkTeak,
    dormers: 0,
    chimney: { u: u2b - 0.07, v: v2a + 0.06, col: c.col('#9e4f3c') },
  });
  // Intersecting front cross-gable over the sleeping-porch wing
  pitchedRoof(f, u0 + 0.015, v2b + 0.004, wingU1, v1 - 0.026, y1 + 0.003 + h2 * 0.92, 0.088, shade(roof, 1.04), {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.036,
    gableWall: shingle,
    trim: darkTeak,
  });

  // Ground-floor wide shaded front veranda roof + Arroyo river-stone tapered piers
  const porchY = Y0 + FLOOR_H * 0.92;
  f.rbox(s, u0 - 0.024, v1 - 0.014, u1 + 0.024, v1 + 0.056, porchY, 0.016, darkTeak, { top: shade(roof, 1.08) });
  for (const pu of [u0 + 0.01, um - 0.06, um + 0.06, u1 - 0.01]) {
    f.box(s, pu, terraceTop + 0.002, v1 + 0.036, 0.028, 0.034, 0.028, stone);
    f.box(s, pu, terraceTop + 0.038, v1 + 0.036, 0.016, Math.max(0.02, porchY - terraceTop - 0.04), 0.016, darkTeak);
  }

  // Warm Craftsman art-glass entry door & banded leaded windows on all elevations
  f.face(s, um, v1 - 0.022, 0, 1, -0.026, 0.026, terraceTop + 0.002, terraceTop + 0.062, darkTeak, 0, 0.005);
  pane(c, um, v1 - 0.022, 0, 1, -0.016, 0.016, terraceTop + 0.026, terraceTop + 0.056, 1, 0.007, WIN_DAY, true);
  // Ground front flanking windows + upper sleeping-porch & bedroom windows
  pane(c, u0 + bw * 0.22, v1 - 0.022, 0, 1, -0.055, 0.055, terraceTop + 0.018, terraceTop + 0.062, 2);
  pane(c, u1 - bw * 0.22, v1 - 0.022, 0, 1, -0.055, 0.055, terraceTop + 0.018, terraceTop + 0.062, 3);
  pane(c, (u0 + 0.015 + wingU1) * 0.5, v1 - 0.026, 0, 1, -0.06, 0.06, y1 + 0.026, y1 + 0.074, 4, 0.005, WIN_DAY, true);
  pane(c, (wingU1 + u2b) * 0.5, v2b, 0, 1, -0.06, 0.06, y1 + 0.026, y1 + 0.074, 5);
  // Side and rear windows
  windowRows(f, u0, v0, u1, v1 - 0.022, 1, [Y0 + 0.032], c.seed + 3, { bays: 2, lit: c.lit, winH: 0.044, wFrac: 0.45 });
  windowRows(f, u0, v0, u1, v1 - 0.022, 3, [Y0 + 0.032], c.seed + 7, { bays: 2, lit: c.lit, winH: 0.044, wFrac: 0.45 });
  windowRows(f, u0, v0, u1, v1 - 0.022, 2, [Y0 + 0.032], c.seed + 11, { bays: 3, lit: c.lit, winH: 0.044, wFrac: 0.42 });

  detail(f, () => {
    // Exposed dark timber rafter tails along front eave & porch beam
    for (let i = 0; i < 6; i++) {
      const ru = u2a - 0.02 + ((u2b - u2a + 0.04) * i) / 5;
      f.box(s, ru, y2 - 0.006, v2b + 0.038, 0.010, 0.010, 0.026, darkTeak);
    }
    // Second-floor porch timber rail & entry amber lantern
    f.box(s, (wingU1 + u2b) * 0.5, y1 + 0.026, v1 - 0.032, Math.max(0.06, u2b - wingU1 - 0.02), 0.010, 0.008, creamTrim);
    porchLantern(c, um + 0.042, terraceTop + 0.046, v1 - 0.012, 0.015);
    // Lush Pasadena front shrubs & shade trees in open lawn
    shrub(c, u0 - 0.03, v1 + 0.068, 0.034, c.col('#e08a7a'));
    shrub(c, u1 + 0.03, v1 + 0.068, 0.034, c.col('#e6be6c'));
    if (!c.boarded) {
      f.tree(Math.max(-hu + 0.09, u0 - 0.06), hv - 0.10, 0.46, c.rnd(12));
      f.tree(Math.min(hu - 0.09, u1 + 0.06), -hv + 0.10, 0.48, c.rnd(13));
    }
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.62, hv - 0.075, '#f2c03c'], [hu * 0.62, hv - 0.075, '#e0607a'], [-hu * 0.4, hv - 0.075, '#f6f2e6']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 2. Stahl House / Case Study House #22, Los Angeles: L-shaped steel/glass + turquoise pool   */
/* ========================================================================================== */
function buildStahlHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const whiteSteel = c.col('#f2f0ea');
  const travertine = c.col('#ddd4c3');
  const warmTimber = c.col('#b58458');
  const poolCol = c.boarded ? c.col('#5a676c') : c.col('#44bfd6');
  const roofCol = c.col('#e4d4b4');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.80, 0.66, 0.12);
  const bw = u1 - u0;
  const bd = v1 - v0;

  // Raised travertine terrace deck anchoring the L-plan pavilion & pool
  const deckTop = Y0 + 0.020;
  f.rbox(s, u0 - 0.02, v0 - 0.01, u1 + 0.02, v1 + 0.02, Y0 + 0.002, 0.018, travertine, { top: shade(travertine, 1.05) });

  // Sparkling rectangular turquoise swimming pool tucked inside the L-courtyard (front-left)
  const pu0 = u0 + 0.02, pu1 = u0 + bw * 0.56;
  const pv0 = v0 + bd * 0.40, pv1 = v1 - 0.02;
  f.rbox(s, pu0, pv0, pu1, pv1, deckTop + 0.002, 0.006, c.col('#eef2f4'));
  f.rbox(c.lit > 0 ? c.e : s, pu0 + 0.012, pv0 + 0.012, pu1 - 0.012, pv1 - 0.012, deckTop + 0.009, 0.004, poolCol, { e: c.lit > 0 ? 0.36 : 0 });

  // L-shaped single-storey pavilion: Rear glass wing (full width) + Right cantilevered living pavilion
  const wingH = FLOOR_H * 1.18;
  const roofY = deckTop + 0.003 + wingH;
  const rearV1 = pv0 - 0.024;
  // Solid rear service core & walnut accent wall
  f.rbox(s, u0, v0, u1, rearV1, deckTop + 0.003, wingH, whiteSteel, { top: roofCol });
  // Cantilevered right living wing overlooking the pool
  const rightU0 = pu1 + 0.032;
  f.rbox(s, rightU0, rearV1 + 0.004, u1, v1, deckTop + 0.003, wingH, shade(whiteSteel, 0.97), { top: roofCol });

  // Crisp overhanging thin white steel flat roof fascia unifying the L-plan
  f.rbox(s, u0 - 0.032, v0 - 0.024, u1 + 0.032, rearV1 + 0.028, roofY + 0.002, 0.018, whiteSteel, { top: roofCol });
  f.rbox(s, rightU0 - 0.028, rearV1 + 0.032, u1 + 0.032, v1 + 0.032, roofY + 0.002, 0.018, whiteSteel, { top: roofCol });
  // Iconic mid-century central hearth chimney rising cleanly through the flat roof
  f.rbox(s, (rightU0 + u1) * 0.5 - 0.032, rearV1 - 0.03, (rightU0 + u1) * 0.5 + 0.032, rearV1 + 0.02, roofY + 0.022, 0.068, c.col('#928b80'));

  // Floor-to-ceiling panoramic glass walls wrapping the pool terrace (warm glowing interior at night!)
  const gy0 = deckTop + 0.012, gy1 = roofY - 0.010;
  pane(c, (u0 + rightU0) * 0.5, rearV1, 0, 1, -(rightU0 - u0) * 0.44, (rightU0 - u0) * 0.44, gy0, gy1, 1, 0.005, WIN_DAY, true);
  pane(c, rightU0, (rearV1 + v1) * 0.5, -1, 0, -(v1 - rearV1) * 0.42, (v1 - rearV1) * 0.42, gy0, gy1, 2, 0.005, WIN_DAY, true);
  pane(c, (rightU0 + u1) * 0.5, v1, 0, 1, -(u1 - rightU0) * 0.42, (u1 - rightU0) * 0.42, gy0, gy1, 3, 0.005, WIN_DAY, true);
  pane(c, u1, (v0 + v1) * 0.5, 1, 0, -(v1 - v0) * 0.40, (v1 - v0) * 0.40, gy0, gy1, 4);

  detail(f, () => {
    // Slender white steel I-beam columns under the deep roof overhang
    for (const [cu, cv] of [
      [u0 - 0.018, rearV1 + 0.016],
      [rightU0 - 0.016, v1 + 0.018],
      [u1 + 0.018, v1 + 0.018],
      [u1 + 0.018, rearV1 + 0.016],
    ]) {
      f.box(m, cu, deckTop + 0.002, cv, 0.010, wingH, 0.010, whiteSteel);
    }
    // Poolside teak loungers & entry stone steps
    if (!c.boarded) {
      f.rbox(s, pu0 + 0.01, pv1 + 0.012, pu0 + 0.09, pv1 + 0.036, deckTop + 0.003, 0.010, warmTimber);
      f.rbox(s, pu1 - 0.09, pv1 + 0.012, pu1 - 0.01, pv1 + 0.036, deckTop + 0.003, 0.010, warmTimber);
      f.tree(-hu + 0.09, -hv + 0.09, 0.44, c.rnd(8), true);
      f.tree(hu - 0.09, -hv + 0.09, 0.42, c.rnd(9));
    }
    porchLantern(c, rightU0 - 0.016, roofY - 0.016, v1 + 0.014, 0.014);
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.6, hv - 0.065, '#e8623c'], [hu * 0.6, hv - 0.065, '#a48ad8']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 3. Taos Pueblo, Taos (New Mexico): Stepped ochre adobe, cedar vigas, turquoise doors/horno  */
/* ========================================================================================== */
function buildTaosAdobe(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const adobe = c.col('#cfa072');
  const adobeWarm = c.col('#c49061');
  const roofEarth = c.col('#cc9a68');
  const cedar = c.col('#593d28');
  const turquoise = c.col('#339fa8');
  const plazaCol = c.col('#cbb18e');

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, plazaCol, 0, Y0);
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.78, 0.64, 0.16);
  const bw = u1 - u0;
  const bd = v1 - v0;

  // Tier 1: Ground adobe mass with low earth parapet
  const h1 = FLOOR_H * 1.12;
  const y1 = Y0 + 0.002 + h1;
  f.rbox(s, u0, v0, u1, v1, Y0 + 0.002, h1, adobe, { top: roofEarth });
  parapet(f, u0, v0, u1, v1, y1 + 0.001, 0.018, 0.016, shade(adobe, 1.04));

  // Tier 2: Stepped-back second adobe volume
  const u2a = u0 + bw * 0.12, u2b = u1 - bw * 0.08;
  const v2a = v0 + 0.02, v2b = v1 - bd * 0.28;
  const h2 = FLOOR_H * 1.04;
  const y2 = y1 + 0.004 + h2;
  f.rbox(s, u2a, v2a, u2b, v2b, y1 + 0.004, h2, adobeWarm, { top: roofEarth });
  parapet(f, u2a, v2a, u2b, v2b, y2 + 0.001, 0.018, 0.016, shade(adobeWarm, 1.04));

  // Tier 3 (on level >= 2 or larger lots): Third upper terraced room
  const hasT3 = lot.level >= 2 || hu > 0.6;
  const u3a = u2a + (u2b - u2a) * 0.20, u3b = u2b - (u2b - u2a) * 0.16;
  const v3a = v2a + 0.02, v3b = v2b - (v2b - v2a) * 0.30;
  const h3 = FLOOR_H * 0.92;
  if (hasT3) {
    f.rbox(s, u3a, v3a, u3b, v3b, y2 + 0.004, h3, shade(adobe, 0.98), { top: roofEarth });
    parapet(f, u3a, v3a, u3b, v3b, y2 + 0.005 + h3, 0.016, 0.014, adobe);
  }

  // Signature vibrant turquoise plank doorway & recessed pueblo windows
  const doorU = (u0 + u1) * 0.5 - bw * 0.10;
  f.face(s, doorU, v1, 0, 1, -0.028, 0.028, Y0 + 0.004, Y0 + 0.070, turquoise, 0, 0.005);
  // Turquoise-framed windows with warm glowing panes inside
  const framedWin = (cu: number, cv: number, nu: number, nv: number, y: number, k: number, always = false): void => {
    f.face(s, cu, cv, nu, nv, -0.026, 0.026, y, y + 0.042, turquoise, 0, 0.004);
    pane(c, cu, cv, nu, nv, -0.018, 0.018, y + 0.006, y + 0.036, k, 0.007, WIN_DAY, always);
  };
  framedWin(u0 + bw * 0.72, v1, 0, 1, Y0 + 0.034, 1, true);
  framedWin((u2a + u2b) * 0.5 - 0.06, v2b, 0, 1, y1 + 0.030, 2, true);
  framedWin((u2a + u2b) * 0.5 + 0.09, v2b, 0, 1, y1 + 0.030, 3);
  if (hasT3) framedWin((u3a + u3b) * 0.5, v3b, 0, 1, y2 + 0.026, 4);
  framedWin(u1, (v0 + v1) * 0.5, 1, 0, Y0 + 0.034, 5);
  framedWin(u0, (v0 + v1) * 0.5, -1, 0, Y0 + 0.034, 6);

  // Domed outdoor adobe horno bread oven on front plaza
  const fornoU = u1 - 0.05;
  const fornoV = v1 + 0.068;
  f.dome(s, fornoU, Y0 + 0.002, fornoV, 0.042, shade(adobe, 0.94), 8, 4, 1.25);
  f.box(s, fornoU, Y0 + 0.012, fornoV + 0.036, 0.020, 0.022, 0.012, c.col('#33261d'));

  detail(f, () => {
    // Protruding dark cedar viga roof beams along front & back eaves of Tiers 1 & 2
    for (let i = 0; i < 6; i++) {
      const vu = u0 + 0.04 + ((bw - 0.08) * i) / 5;
      f.box(s, vu, y1 - 0.014, v1 + 0.016, 0.011, 0.011, 0.034, cedar);
      f.box(s, vu, y1 - 0.014, v0 - 0.016, 0.011, 0.011, 0.034, cedar);
    }
    for (let i = 0; i < 4; i++) {
      const vu = u2a + 0.04 + ((u2b - u2a - 0.08) * i) / 3;
      f.box(s, vu, y2 - 0.014, v2b + 0.016, 0.011, 0.011, 0.034, cedar);
    }
    // Iconic leaning wooden roof ladder rising to Tier 2 terrace
    const lu = u0 + bw * 0.20;
    for (const du of [-0.014, 0.014]) {
      f.box(s, lu + du, y1 + 0.002, v2b + 0.032, 0.007, h2 + 0.055, 0.007, cedar);
    }
    for (let r = 0; r < 4; r++) {
      f.box(s, lu, y1 + 0.02 + r * 0.028, v2b + 0.032, 0.034, 0.005, 0.006, cedar);
    }
    porchLantern(c, doorU + 0.044, Y0 + 0.052, v1 + 0.008, 0.014);
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.6, hv - 0.08, '#d8583c'], [hu * 0.56, hv - 0.09, '#f2c03c'], [-hu * 0.3, hv - 0.075, '#a48ad8']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 4. Arlington Row, Bibury (Cotswolds, England): Honey limestone, steep twin gables, garden   */
/* ========================================================================================== */
function buildCotswoldCottage(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const honeyStone = c.col('#d4b98a');
  const warmStone = c.col('#c6a979');
  const stoneSlate = c.col('#a08a62');
  const oak = c.col('#574030');
  const cream = c.col('#eee8da');
  const doorCol = c.col('#335847');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.78, 0.56, 0.18);
  const bw = u1 - u0;
  const um = (u0 + u1) * 0.5;

  // Low Cotswold dry-stone front garden wall & gravel cottage path
  if (!c.boarded) {
    f.rbox(s, -hu + 0.03, hv - 0.054, um - 0.06, hv - 0.028, Y0 + 0.002, 0.034, warmStone, { top: honeyStone });
    f.rbox(s, um + 0.06, hv - 0.054, hu - 0.03, hv - 0.028, Y0 + 0.002, 0.034, warmStone, { top: honeyStone });
  }
  f.rbox(s, um - 0.044, v1 + 0.002, um + 0.044, hv - 0.024, Y0 + 0.002, 0.005, c.col('#c8bfad'));

  // Main 2-storey honey Cotswold limestone cottage body
  const h = FLOOR_H * (lot.level >= 3 ? 1.85 : 1.55);
  const yTop = Y0 + 0.002 + h;
  f.rbox(s, u0, v0, u1, v1, Y0 + 0.002, h, honeyStone, { top: stoneSlate });

  // Steep stone-slate gable roof + chunky Cotswold limestone end chimney (core LOD!)
  pitchedRoof(f, u0, v0, u1, v1, yTop, 0.175, stoneSlate, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.024,
    gableWall: honeyStone,
    trim: shade(stoneSlate, 0.86),
    dormers: 0,
  });
  // Twin iconic steep street-facing stone gables projecting cleanly from the front roof slope!
  const gHalf = Math.min(0.115, bw * 0.21);
  for (const gu of [u0 + bw * 0.27, u1 - bw * 0.27]) {
    const gv0 = (v0 + v1) * 0.5 - 0.02;
    const gv1 = v1 + 0.012;
    const gyBase = yTop - 0.048;
    const gyTop = yTop + 0.024;
    f.rbox(s, gu - gHalf, gv0, gu + gHalf, gv1, gyBase, gyTop - gyBase, honeyStone, { top: stoneSlate });
    pitchedRoof(f, gu - gHalf, gv0, gu + gHalf, gv1, gyTop, 0.115, shade(stoneSlate, 1.04), {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.016,
      gableWall: honeyStone,
      trim: shade(stoneSlate, 0.86),
    });
    pane(c, gu, gv1, 0, 1, -gHalf * 0.54, gHalf * 0.54, gyBase + 0.014, gyTop - 0.006, Math.round(gu * 100) + 10, 0.005, WIN_DAY, true);
  }

  // Proud end-wall limestone chimney stack rising cleanly above the ridge
  const chU0 = u1 + 0.003, chU1 = Math.min(hu - 0.03, u1 + 0.056);
  const chV0 = (v0 + v1) * 0.5 - 0.044, chV1 = (v0 + v1) * 0.5 + 0.044;
  f.rbox(s, chU0, chV0, chU1, chV1, Y0 + 0.002, h + 0.225, warmStone, { top: cream });

  // Ground-floor recessed oak-linteled doorway & leaded stone-mullioned casement windows
  f.face(s, um, v1, 0, 1, -0.024, 0.024, Y0 + 0.004, Y0 + 0.068, doorCol, 0, 0.005);
  pane(c, u0 + bw * 0.22, v1, 0, 1, -0.046, 0.046, Y0 + 0.026, Y0 + 0.068, 1, 0.005, WIN_DAY, true);
  pane(c, u1 - bw * 0.22, v1, 0, 1, -0.046, 0.046, Y0 + 0.026, Y0 + 0.068, 2);
  windowRows(f, u0, v0, u1, v1, 2, [Y0 + 0.028, Y0 + FLOOR_H + 0.018], c.seed + 5, { bays: 3, lit: c.lit, winH: 0.040, wFrac: 0.38 });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + 0.028], c.seed + 9, { bays: 2, lit: c.lit, winH: 0.040, wFrac: 0.40 });

  detail(f, () => {
    // Terracotta chimney pots & oak door lintel + stone hood
    const potY = Y0 + 0.002 + h + 0.227;
    const chMu = (chU0 + chU1) * 0.5;
    for (const pv of [chV0 + 0.024, chV1 - 0.024]) {
      f.cyl(s, chMu, potY, pv, 0.011, 0.032, c.col('#b85c3d'), 6, 0.009);
    }
    f.box(s, um, Y0 + 0.072, v1 + 0.016, 0.072, 0.012, 0.026, oak);
    porchLantern(c, um + 0.038, Y0 + 0.056, v1 + 0.008, 0.013);
    // Colorful English cottage flower beds flanking the gravel path
    shrub(c, u0 + 0.06, v1 + 0.055, 0.038, c.col('#d96888'));
    shrub(c, u1 - 0.06, v1 + 0.055, 0.038, c.col('#7c6ec9'));
    shrub(c, um - 0.085, hv - 0.082, 0.032, c.col('#e8c15a'));
    if (!c.boarded) {
      f.tree(-hu + 0.09, -hv + 0.09, 0.48, c.rnd(17));
      if (hu > 0.6) f.tree(hu - 0.09, hv - 0.11, 0.45, c.rnd(18));
    }
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.6, hv - 0.1, '#a48ad8'], [-hu * 0.36, hv - 0.1, '#e0607a'], [hu * 0.6, hv - 0.1, '#f2c03c']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 5. Bernese Oberland Chalet, Lauterbrunnen: Wide overhanging gable, honey larch, geraniums   */
/* ========================================================================================== */
function buildAlpineChalet(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const stonePlinth = c.col('#e4dfd4');
  const larch = c.col('#a66f3f');
  const darkTimber = c.col('#80522e');
  const shingleRoof = c.col('#9a6044');
  const geranium = c.col('#d9383a');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.72, 0.58, 0.16);
  const bw = u1 - u0;
  const um = (u0 + u1) * 0.5;

  // Stone entry walk
  f.rbox(s, um - 0.038, v1 + 0.002, um + 0.038, hv - 0.03, Y0 + 0.002, 0.005, c.col('#bdb5a6'));

  // Ground stone/whitewashed basement floor
  const h1 = FLOOR_H * 0.96;
  const y1 = Y0 + 0.002 + h1;
  f.rbox(s, u0, v0, u1, v1, Y0 + 0.002, h1, stonePlinth, { top: larch });

  // Honey-larch timber upper floor(s)
  const h2 = FLOOR_H * (lot.level >= 3 ? 1.48 : 1.08);
  const y2 = y1 + 0.002 + h2;
  f.rbox(s, u0 - 0.008, v0 - 0.006, u1 + 0.008, v1 + 0.006, y1 + 0.002, h2, larch, { top: shingleRoof });

  // Signature ultra-wide, low-pitched overhanging Bernese alpine gable roof facing street!
  pitchedRoof(f, u0 - 0.008, v0 - 0.006, u1 + 0.008, v1 + 0.006, y2, 0.145, shingleRoof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.056,
    gableWall: larch,
    trim: darkTimber,
    chimney: { u: u1 - 0.08, v: v0 + 0.09, col: stonePlinth },
  });

  // Full-width carved wooden front gallery balcony (+ attic gallery on level >= 2)
  const emitBalcony = (by: number, halfW: number): void => {
    f.rbox(s, um - halfW, v1 + 0.008, um + halfW, v1 + 0.052, by, 0.010, darkTimber);
    f.rbox(s, um - halfW, v1 + 0.044, um + halfW, v1 + 0.054, by + 0.011, 0.026, shade(larch, 1.08));
    if (!c.boarded) {
      // Cascading bright red alpine geranium window boxes!
      f.rbox(s, um - halfW + 0.02, v1 + 0.048, um + halfW - 0.02, v1 + 0.064, by + 0.032, 0.014, c.col('#336e36'), { top: geranium });
    }
  };
  emitBalcony(y1 + 0.004, bw * 0.50);
  if (lot.level >= 2) emitBalcony(y2 - 0.012, bw * 0.32);

  // Arched/timber front door & warm shuttered chalet windows
  f.face(s, um, v1, 0, 1, -0.022, 0.022, Y0 + 0.004, Y0 + 0.064, darkTimber, 0, 0.005);
  pane(c, u0 + bw * 0.22, v1, 0, 1, -0.042, 0.042, Y0 + 0.024, Y0 + 0.064, 1);
  pane(c, u1 - bw * 0.22, v1, 0, 1, -0.042, 0.042, Y0 + 0.024, Y0 + 0.064, 2);
  pane(c, u0 + bw * 0.26, v1 + 0.006, 0, 1, -0.048, 0.048, y1 + 0.034, y1 + 0.078, 3, 0.005, WIN_DAY, true);
  pane(c, u1 - bw * 0.26, v1 + 0.006, 0, 1, -0.048, 0.048, y1 + 0.034, y1 + 0.078, 4, 0.005, WIN_DAY, true);
  windowRows(f, u0 - 0.008, v0 - 0.006, u1 + 0.008, v1 + 0.006, 1, [y1 + 0.032], c.seed + 3, { bays: 2, lit: c.lit, winH: 0.042, wFrac: 0.42 });
  windowRows(f, u0 - 0.008, v0 - 0.006, u1 + 0.008, v1 + 0.006, 3, [y1 + 0.032], c.seed + 7, { bays: 2, lit: c.lit, winH: 0.042, wFrac: 0.42 });
  windowRows(f, u0 - 0.008, v0 - 0.006, u1 + 0.008, v1 + 0.006, 2, [y1 + 0.032], c.seed + 11, { bays: 3, lit: c.lit, winH: 0.042, wFrac: 0.40 });

  detail(f, () => {
    // Exposed roof purlin beams projecting from the front gable + stacked firewood under side eave
    for (const du of [-bw * 0.36, 0, bw * 0.36]) {
      const py = y2 + 0.132 - Math.abs(du) * 0.34;
      f.box(s, um + du, py, v1 + 0.046, 0.014, 0.014, 0.042, darkTimber);
    }
    f.rbox(s, u0 - 0.034, v0 + 0.08, u0 - 0.006, v1 - 0.08, Y0 + 0.002, 0.034, c.col('#926a44'));
    porchLantern(c, um + 0.034, Y0 + 0.052, v1 + 0.008, 0.014);
    if (!c.boarded) {
      f.tree(-hu + 0.09, hv - 0.10, 0.50, c.rnd(21), true);
      f.tree(hu - 0.09, -hv + 0.09, 0.52, c.rnd(22), true);
    }
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.62, hv - 0.075, '#e0607a'], [hu * 0.62, hv - 0.075, '#f6f2e6'], [hu * 0.4, hv - 0.075, '#a48ad8']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 6. Queenslander Veranda House, Brisbane: Raised stumps, white veranda, steep tin pyramid    */
/* ========================================================================================== */
function buildQueenslander(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const wallPalette = ['#f2eee4', '#dce6db', '#efe3c6', '#dae4ea'];
  const roofPalette = ['#b0483a', '#4c8068', '#5c8aa4', '#c05e3e'];
  const wall = c.col(wallPalette[Math.floor(c.rnd(1) * wallPalette.length)]);
  const tinRoof = c.col(roofPalette[Math.floor(c.rnd(2) * roofPalette.length)]);
  const white = c.col('#f6f4ee');
  const stumpCol = c.col('#4e3c2f');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.78, 0.66, 0.15);
  const um = (u0 + u1) * 0.5;
  const vm = (v0 + v1) * 0.5;

  // High-set timber stumps + crisp white slatted under-house batten screen
  const stiltH = 0.056;
  const floorY = Y0 + 0.002 + stiltH;
  const inU0 = u0 + 0.068, inU1 = u1 - 0.068;
  const inV0 = v0 + 0.052, inV1 = v1 - 0.072;
  // Recessed dark undercroft core + visible perimeter timber stumps
  f.rbox(s, inU0 + 0.01, inV0 + 0.01, inU1 - 0.01, inV1 - 0.01, Y0 + 0.002, stiltH - 0.002, c.col('#5a5047'));
  for (const su of [u0 + 0.014, um, u1 - 0.014]) {
    for (const sv of [v0 + 0.014, vm, v1 - 0.014]) {
      if (su === um && sv === vm) continue;
      f.box(s, su, Y0 + 0.002, sv, 0.018, stiltH, 0.018, stumpCol);
    }
  }

  // Wide wraparound elevated veranda deck platform
  f.rbox(s, u0, v0, u1, v1, floorY, 0.014, shade(white, 0.92), { top: c.col('#a88764') });

  // Inner weatherboard living core
  const bodyH = FLOOR_H * 1.18;
  const eaveY = floorY + 0.016 + bodyH;
  f.rbox(s, inU0, inV0, inU1, inV1, floorY + 0.016, bodyH, wall, { top: tinRoof });

  // Tall steep corrugated-iron pyramid/hip roof sweeping over the wraparound veranda!
  pitchedRoof(f, u0, v0, u1, v1, eaveY, 0.185, tinRoof, {
    kind: 'hip',
    overhang: 0.030,
    trim: white,
  });

  // Veranda posts around perimeter + crisp white balustrades (leaving front stair gap open)
  const postH = eaveY - (floorY + 0.016);
  const railY = floorY + 0.016;
  for (const pu of [u0 + 0.014, um - 0.065, um + 0.065, u1 - 0.014]) {
    f.box(s, pu, railY, v1 - 0.012, 0.013, postH, 0.013, white);
  }
  for (const pu of [u0 + 0.014, u1 - 0.014]) {
    f.box(s, pu, railY, v0 + 0.012, 0.013, postH, 0.013, white);
    f.box(s, pu, railY, vm, 0.013, postH, 0.013, white);
  }
  // White veranda railing panels
  f.rbox(s, u0 + 0.022, v1 - 0.018, um - 0.072, v1 - 0.008, railY + 0.006, 0.028, white);
  f.rbox(s, um + 0.072, v1 - 0.018, u1 - 0.022, v1 - 0.008, railY + 0.006, 0.028, white);
  f.rbox(s, u0 + 0.008, v0 + 0.022, u0 + 0.018, v1 - 0.022, railY + 0.006, 0.028, white);
  f.rbox(s, u1 - 0.018, v0 + 0.022, u1 - 0.008, v1 - 0.022, railY + 0.006, 0.028, white);

  // Central front wooden entry staircase descending to lawn
  for (let st = 0; st < 3; st++) {
    const sy = Y0 + 0.002 + st * 0.022;
    const sv = v1 + 0.056 - st * 0.020;
    f.rbox(s, um - 0.052, sv - 0.018, um + 0.052, sv, sy, 0.020, white);
  }

  // Tall French doors & warm windows under the shaded veranda
  pane(c, um, inV1, 0, 1, -0.028, 0.028, floorY + 0.024, floorY + 0.092, 1, 0.005, WIN_DAY, true);
  pane(c, (inU0 + um) * 0.5 - 0.01, inV1, 0, 1, -0.042, 0.042, floorY + 0.038, floorY + 0.088, 2, 0.005, WIN_DAY, true);
  pane(c, (um + inU1) * 0.5 + 0.01, inV1, 0, 1, -0.042, 0.042, floorY + 0.038, floorY + 0.088, 3);
  windowRows(f, inU0, inV0, inU1, inV1, 1, [floorY + 0.038], c.seed + 5, { bays: 2, lit: c.lit, winH: 0.046, wFrac: 0.42 });
  windowRows(f, inU0, inV0, inU1, inV1, 3, [floorY + 0.038], c.seed + 9, { bays: 2, lit: c.lit, winH: 0.046, wFrac: 0.42 });

  detail(f, () => {
    // Crisp white lattice batten skirting between stumps + front stair handrails + lantern
    for (let i = 0; i < 7; i++) {
      const bu = u0 + 0.035 + ((u1 - u0 - 0.07) * i) / 6;
      if (Math.abs(bu - um) < 0.058) continue;
      f.box(s, bu, Y0 + 0.004, v1 - 0.014, 0.008, stiltH - 0.006, 0.006, white);
    }
    // Small roof vent finial / gablet accent at apex
    f.box(s, um, eaveY + 0.186, vm, 0.024, 0.022, 0.024, white);
    porchLantern(c, um, eaveY - 0.018, v1 - 0.036, 0.015);
    if (!c.boarded) {
      shrub(c, u0 - 0.02, v1 + 0.045, 0.036, c.col('#e8688c'));
      shrub(c, u1 + 0.02, v1 + 0.045, 0.036, c.col('#f2b644'));
      f.tree(-hu + 0.09, hv - 0.10, 0.46, c.rnd(25));
      f.tree(hu - 0.09, -hv + 0.09, 0.50, c.rnd(26));
    }
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.6, hv - 0.075, '#e8623c'], [hu * 0.6, hv - 0.075, '#e0607a']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 7. Casa Luis Barragan, Mexico City: Sculptural pink/marigold/white rooftop terrace walls    */
/* ========================================================================================== */
function buildBarraganHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const stuccoGrey = c.col('#dad3c7');
  const volcanic = c.col('#5c5752');
  const rosaMex = c.col('#d95b84');
  const marigold = c.col('#e5a535');
  const crispWhite = c.col('#f4f1ea');
  const terracottaTile = c.col('#c27a56');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const { u0, u1, v0, v1 } = houseBounds(hu, hv, 0.78, 0.64, 0.14);
  const bw = u1 - u0;
  const bd = v1 - v0;

  // Enclosed walled garden court on the right/front edge + volcanic entry path
  f.rbox(s, u0 + 0.04, v1 + 0.002, u0 + 0.14, hv - 0.028, Y0 + 0.002, 0.006, volcanic);
  // Dark volcanic-stone foundation plinth
  const baseTop = Y0 + 0.022;
  f.rbox(s, u0, v0, u1, v1, Y0 + 0.002, 0.020, volcanic);

  // Asymmetric 2-storey sculptural stucco residence (left/rear main volume + right lower gallery)
  const hMain = FLOOR_H * (lot.level >= 3 ? 2.25 : 1.95);
  const splitU = u0 + bw * 0.66;
  const yMain = baseTop + 0.002 + hMain;
  f.rbox(s, u0, v0, splitU, v1, baseTop + 0.002, hMain, stuccoGrey, { top: terracottaTile });

  const hRight = FLOOR_H * 1.32;
  const yRight = baseTop + 0.002 + hRight;
  f.rbox(s, splitU + 0.004, v0 + bd * 0.12, u1, v1 - 0.02, baseTop + 0.002, hRight, crispWhite, { top: terracottaTile });

  // ICONIC BARRAGAN ROOFTOP TERRACE: tall windowless planes of Mexican pink, marigold yellow & white!
  const tY = yMain + 0.003;
  // Tall rose-pink back/left sculptural screen wall
  f.rbox(s, u0, v0, splitU, v0 + 0.032, tY, 0.115, rosaMex, { top: shade(rosaMex, 1.06) });
  f.rbox(s, u0, v0 + 0.035, u0 + 0.032, v1 - 0.04, tY, 0.095, crispWhite, { top: shade(crispWhite, 1.04) });
  // Bold marigold-yellow accent tower wall on the terrace corner
  f.rbox(s, splitU - 0.034, v0 + 0.035, splitU, v1 - 0.02, tY, 0.105, marigold, { top: shade(marigold, 1.06) });
  // Low front parapet framing the terracotta terrace floor
  f.rbox(s, u0 + 0.036, v1 - 0.030, splitU - 0.038, v1, tY, 0.042, shade(rosaMex, 0.94));

  // Lower right-wing marigold parapet framing a mini courtyard planter
  f.rbox(s, splitU + 0.008, v1 - 0.042, u1, v1 - 0.020, yRight + 0.003, 0.046, marigold);
  f.rbox(s, u1 - 0.024, v0 + bd * 0.12, u1, v1 - 0.046, yRight + 0.003, 0.056, rosaMex);

  // Iconic deep-set large studio picture windows glowing warm gold at night
  const mainUm = (u0 + splitU) * 0.5;
  f.face(s, u0 + 0.09, v1, 0, 1, -0.028, 0.028, baseTop + 0.002, baseTop + 0.068, marigold, 0, 0.005);
  pane(c, mainUm + 0.05, v1, 0, 1, -0.075, 0.075, baseTop + FLOOR_H + 0.014, baseTop + FLOOR_H + 0.088, 1, 0.005, WIN_DAY, true);
  pane(c, (splitU + u1) * 0.5, v1 - 0.02, 0, 1, -0.058, 0.058, baseTop + 0.022, baseTop + 0.095, 2, 0.005, WIN_DAY, true);
  pane(c, u0, (v0 + v1) * 0.5, -1, 0, -0.09, 0.09, baseTop + FLOOR_H + 0.016, baseTop + FLOOR_H + 0.084, 3);
  pane(c, mainUm, v0, 0, -1, -0.10, 0.10, baseTop + FLOOR_H + 0.016, baseTop + FLOOR_H + 0.086, 4);

  detail(f, () => {
    // Low terracotta garden wall & lush courtyard tree spilling over the terrace
    if (!c.boarded) {
      f.rbox(s, splitU + 0.02, v1 + 0.04, u1 + 0.02, v1 + 0.058, Y0 + 0.002, 0.042, rosaMex);
      f.tree(Math.min(hu - 0.09, u1 + 0.05), hv - 0.10, 0.50, c.rnd(31));
      f.tree(Math.max(-hu + 0.09, u0 - 0.05), -hv + 0.09, 0.46, c.rnd(32));
      shrub(c, u0 + 0.04, v1 + 0.045, 0.032, c.col('#df6a92'));
    }
    porchLantern(c, u0 + 0.132, baseTop + 0.056, v1 + 0.008, 0.014);
  });
}

/* ========================================================================================== */
/* 8. La Petite Venise, Colmar (Alsace): Colorful half-timbered gable row, clay-tile roofs     */
/* ========================================================================================== */
function buildColmarTimberRow(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const plasters = ['#e8c978', '#df9b8e', '#c7d9e0', '#efe4cc', '#d1d8be'];
  const timber = c.col('#4e3828');
  const clayTile = c.col('#b55537');
  const clayDark = c.col('#9c472f');
  const stone = c.col('#b8afa0');

  const v1 = hv - 0.11;
  const v0 = Math.max(-hv + 0.08, v1 - 0.62);
  const uStart = -hu + 0.05, uEnd = hu - 0.05;
  const totalW = uEnd - uStart;

  // Cobbled front strip + lush green rear garden
  pad(f, -hu + 0.02, v0 - 0.01, hu - 0.02, hv - 0.02, c.wc(P.paving), 0, Y0);
  if (v0 > -hv + 0.14) {
    lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, v0 - 0.016, c.wc(P.lawn));
  }

  const bays = Math.max(2, Math.min(5, Math.round(totalW / 0.34)));
  const bw = totalW / bays;
  const baseFl = Math.min(3, 1 + lot.level);

  for (let i = 0; i < bays; i++) {
    const bu0 = uStart + i * bw + (i > 0 ? 0.004 : 0);
    const bu1 = uStart + (i + 1) * bw - (i < bays - 1 ? 0.004 : 0);
    const bum = (bu0 + bu1) * 0.5;
    const bSpan = bu1 - bu0;
    const wall = c.col(plasters[(Math.floor(c.rnd(10 + i) * 17) + i) % plasters.length]);
    const roof = i % 2 === 0 ? clayTile : clayDark;
    const hGround = FLOOR_H * 1.05;
    const hUpper = FLOOR_H * (baseFl - 1 + (i % 2 === 0 ? 0.2 : 0));
    const y1 = Y0 + 0.002 + hGround;
    const y2 = y1 + 0.002 + hUpper;

    // Ground stone/plaster floor + slightly jettied upper timber-framed stories
    f.rbox(s, bu0, v0, bu1, v1 - 0.012, Y0 + 0.002, hGround, stone, { top: timber });
    f.rbox(s, bu0, v0 - 0.006, bu1, v1 + 0.004, y1 + 0.002, hUpper, wall, { top: roof });

    // Steep Alsatian front-facing clay-tile gable roof
    pitchedRoof(f, bu0, v0 - 0.006, bu1, v1 + 0.004, y2, 0.145 + (i % 2) * 0.022, roof, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.008,
      gableWall: wall,
      trim: timber,
      chimney: i === 0 ? { u: bu0 + 0.05, v: v0 + 0.08, col: c.col('#9c4a38') } : undefined,
    });

    // Arched stone doorway & warm shuttered windows
    f.face(s, bum, v1 - 0.012, 0, 1, -0.024, 0.024, Y0 + 0.004, Y0 + 0.068, timber, 0, 0.005);
    const winRowsN = Math.max(1, Math.round(hUpper / FLOOR_H));
    for (let fl = 0; fl < winRowsN; fl++) {
      const wy = y1 + 0.024 + fl * FLOOR_H;
      if (wy + 0.044 > y2 - 0.008) break;
      pane(c, bu0 + bSpan * 0.30, v1 + 0.004, 0, 1, -0.028, 0.028, wy, wy + 0.044, 20 + i * 7 + fl, 0.005, WIN_DAY, fl === 0 && i === 0);
      pane(c, bu0 + bSpan * 0.70, v1 + 0.004, 0, 1, -0.028, 0.028, wy, wy + 0.044, 25 + i * 7 + fl);
    }
    // Rear windows
    pane(c, bum, v0 - 0.006, 0, -1, -bSpan * 0.26, bSpan * 0.26, y1 + 0.026, y1 + 0.070, 60 + i);

    detail(f, () => {
      // Crisp dark oak half-timbering horizontal beams, corner posts & flowerboxes
      f.box(s, bum, y1 + 0.002, v1 + 0.009, bSpan - 0.008, 0.011, 0.008, timber);
      f.box(s, bum, y2 - 0.008, v1 + 0.009, bSpan - 0.008, 0.011, 0.008, timber);
      for (const pu of [bu0 + 0.010, bum, bu1 - 0.010]) {
        f.box(s, pu, y1 + 0.014, v1 + 0.009, 0.010, Math.max(0.02, hUpper - 0.022), 0.008, timber);
      }
      if (!c.boarded) {
        f.rbox(s, bum - bSpan * 0.32, v1 + 0.009, bum + bSpan * 0.32, v1 + 0.026, y1 + 0.015, 0.012, c.col('#346e36'), {
          top: c.col(i % 2 === 0 ? '#d94854' : '#e8b642'),
        });
      }
    });
  }

  detail(f, () => {
    porchLantern(c, uStart + bw * 0.5 + 0.036, Y0 + 0.056, v1, 0.013);
    if (!c.boarded && v0 > -hv + 0.16) {
      f.tree(0, (-hv + 0.05 + v0 - 0.04) * 0.5, 0.42, c.rnd(40));
    }
  });
}

/* ========================================================================================== */
/* 9. Royal Crescent, Bath (England): Honey Bath stone, giant Ionic columns, parapet & lawn    */
/* ========================================================================================== */
function buildGeorgianBathTerrace(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const bathStone = c.col('#e4d2ad');
  const bathTrim = c.col('#efe2c5');
  const bathRust = c.col('#d4c099');
  const slate = c.col('#68869c');
  const iron = c.col('#272b30');

  // Front manicured Bath emerald lawn strip + stone paving + leafy rear garden
  const v1 = hv - 0.15;
  const v0 = Math.max(-hv + 0.09, v1 - 0.58);
  const u0 = -hu + 0.05, u1 = hu - 0.05;
  const totalW = u1 - u0;

  pad(f, -hu + 0.02, v0 - 0.01, hu - 0.02, v1 + 0.055, c.wc(P.paving), 0, Y0);
  lawn(f, -hu + 0.02, v1 + 0.06, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  if (v0 > -hv + 0.14) {
    lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, v0 - 0.016, c.wc(P.lawn));
  }

  // Unified honey Bath-stone terrace: rusticated ground floor + tall 2-3 storey piano nobile
  const hGround = FLOOR_H * 1.04;
  const upperFl = Math.min(3, 1 + lot.level);
  const hUpper = FLOOR_H * upperFl;
  const y1 = Y0 + 0.002 + hGround;
  const yTop = y1 + 0.002 + hUpper;

  f.rbox(s, u0, v0, u1, v1, Y0 + 0.002, hGround, bathRust, { top: bathTrim });
  f.rbox(s, u0, v0, u1, v1, y1 + 0.002, hUpper, bathStone, { top: slate });

  // Classical entablature cornice & solid concealing Bath-stone parapet
  f.rbox(s, u0 - 0.012, v0 - 0.008, u1 + 0.012, v1 + 0.022, yTop + 0.003, 0.020, bathTrim);
  parapet(f, u0 - 0.006, v0 - 0.004, u1 + 0.006, v1 + 0.012, yTop + 0.025, 0.036, 0.016, bathStone);

  // Tucked dark slate hipped roof behind the parapet + paired Bath-stone chimney stacks (core LOD)
  pitchedRoof(f, u0 + 0.028, v0 + 0.028, u1 - 0.028, v1 - 0.028, yTop + 0.027, 0.095, slate, {
    kind: 'hip',
    overhang: 0.004,
    trim: bathTrim,
  });
  chimneyStack(f, u0 + totalW * 0.22, v0 + 0.07, yTop + 0.064, 0.075, bathRust, 0.036);
  chimneyStack(f, u1 - totalW * 0.22, v0 + 0.07, yTop + 0.064, 0.075, bathRust, 0.036);
  // the crescent's crown: urns along the parapet and a carved pediment over the middle house
  detail(f, () => {
    const pTop = yTop + 0.0615;
    for (let u = u0 + 0.02; u <= u1 - 0.02; u += 0.085) {
      if (Math.abs(u) < 0.15) continue;
      f.box(s, u, pTop, v1 + 0.004, 0.014, 0.014, 0.012, bathTrim);
      f.dome(s, u, pTop + 0.015, v1 + 0.004, 0.009, bathTrim, 5, 2, 1.2);
    }
    const a: [number, number, number] = [-0.13, pTop + 0.001, v1 + 0.013], b: [number, number, number] = [0.13, pTop + 0.001, v1 + 0.013], top: [number, number, number] = [0, pTop + 0.05, v1 + 0.013];
    f.tri(s, a, b, top, bathTrim);
    f.tri(s, [b[0], b[1], v1 - 0.004], [a[0], a[1], v1 - 0.004], [top[0], top[1], v1 - 0.004], bathStone);
    f.quad(s, a, top, [top[0], top[1], v1 - 0.004], [a[0], a[1], v1 - 0.004], bathRust);
    f.quad(s, top, b, [b[0], b[1], v1 - 0.004], [top[0], top[1], v1 - 0.004], bathRust);
    f.dome(s, 0, pTop + 0.012, v1 + 0.0165, 0.011, bathRust, 6, 2, 0.6);
  });

  // Rhythmic giant-order engaged Ionic columns spanning the upper facade (strictly clear of facade v1)!
  const cols = Math.max(4, Math.min(10, Math.round(totalW / 0.16) + 1));
  for (let i = 0; i < cols; i++) {
    const cu = u0 + 0.03 + ((totalW - 0.06) * i) / (cols - 1);
    f.cyl(s, cu, y1 + 0.003, v1 + 0.014, 0.012, hUpper - 0.014, bathTrim, 6, 0.011);
    // Ionic capital volute block (strictly proud of v1 and below entablature yTop + 0.003)
    f.box(s, cu, yTop - 0.011, v1 + 0.014, 0.030, 0.011, 0.020, bathTrim);
  }

  // Tall Georgian sash windows centered between columns & black panelled doors below
  const units = Math.max(2, Math.round(totalW / 0.36));
  const doorUs: number[] = [];
  for (let u = 0; u < units; u++) {
    const du = u0 + ((u + 0.5) / units) * totalW;
    doorUs.push(du);
    f.face(s, du, v1, 0, 1, -0.022, 0.022, Y0 + 0.006, Y0 + 0.066, iron, 0, 0.005);
    f.rbox(s, du - 0.036, v1 + 0.002, du + 0.036, v1 + 0.048, Y0 + 0.002, 0.012, bathTrim);
  }
  for (let i = 0; i < cols - 1; i++) {
    const wu = u0 + 0.03 + ((totalW - 0.06) * (i + 0.5)) / (cols - 1);
    const wHalf = Math.min(0.032, (totalW / (cols - 1)) * 0.26);
    for (let fl = 0; fl < upperFl; fl++) {
      const wy = y1 + 0.020 + fl * FLOOR_H;
      if (wy + 0.050 > yTop - 0.006) break;
      pane(c, wu, v1, 0, 1, -wHalf, wHalf, wy, wy + 0.050, 10 + i * 5 + fl, 0.005, WIN_DAY, fl === 0 && i % 2 === 0);
    }
    if (doorUs.every((du) => Math.abs(wu - du) > wHalf + 0.028)) {
      pane(c, wu, v1, 0, 1, -wHalf, wHalf, Y0 + 0.024, Y0 + 0.070, 70 + i);
    }
  }
  windowRows(f, u0, v0, u1, v1, 2, [y1 + 0.022], c.seed + 7, { bays: Math.max(2, units * 2), lit: c.lit, winH: 0.044, wFrac: 0.38 });

  detail(f, () => {
    // Crisp black wrought-iron Georgian lightwell railings along the front terrace edge
    f.box(m, 0, Y0 + 0.024, v1 + 0.052, totalW, 0.006, 0.006, iron);
    for (let i = 0; i < cols; i++) {
      const pu = u0 + 0.03 + ((totalW - 0.06) * i) / (cols - 1);
      f.box(m, pu, Y0 + 0.002, v1 + 0.052, 0.006, 0.026, 0.006, iron);
    }
    porchLantern(c, u0 + totalW * 0.25 + 0.034, Y0 + 0.056, v1 + 0.008, 0.013);
    if (!c.boarded && v0 > -hv + 0.16) {
      f.tree(0, (-hv + 0.05 + v0 - 0.04) * 0.5, 0.44, c.rnd(50));
    }
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu * 0.62, hv - 0.056, '#e0607a'], [-hu * 0.2, hv - 0.056, '#f6f2e6'], [hu * 0.2, hv - 0.056, '#a48ad8'], [hu * 0.62, hv - 0.056, '#f2c03c']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 10. French Quarter Creole Townhouse, New Orleans: Wrought-iron gallery, shutters, courtyard */
/* ========================================================================================== */
function buildFrenchQuarterCreole(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  const walls = ['#d99b6a', '#c96f56', '#e0b878', '#cf8972', '#d7be96'];
  const shutterCol = c.col('#27543e');
  const iron = c.col('#252a2e');
  const slateRoof = c.col('#4f7f80');
  const clayRoof = c.col('#a85038');

  const v1 = hv - 0.13;
  const v0 = Math.max(-hv + 0.09, v1 - 0.58);
  const uStart = -hu + 0.045, uEnd = hu - 0.045;
  const totalW = uEnd - uStart;

  pad(f, -hu + 0.02, v0 - 0.01, hu - 0.02, hv - 0.02, c.wc(P.paving), 0, Y0);
  if (v0 > -hv + 0.14) {
    lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, v0 - 0.016, c.wc(P.lawnDark));
  }

  const bays = Math.max(2, Math.min(4, Math.round(totalW / 0.40)));
  const bw = totalW / bays;
  const fl = Math.min(3, 2 + (lot.level >= 3 ? 1 : 0));

  for (let i = 0; i < bays; i++) {
    const bu0 = uStart + i * bw + (i > 0 ? 0.004 : 0);
    const bu1 = uStart + (i + 1) * bw - (i < bays - 1 ? 0.004 : 0);
    const bum = (bu0 + bu1) * 0.5;
    const bSpan = bu1 - bu0;
    const wall = c.col(walls[(Math.floor(c.rnd(20 + i) * 11) + i) % walls.length]);
    const roof = i % 2 === 0 ? clayRoof : slateRoof;
    const bodyH = FLOOR_H * (fl + (i % 2) * 0.15);
    const yTop = Y0 + 0.002 + bodyH;

    f.rbox(s, bu0, v0, bu1, v1, Y0 + 0.002, bodyH, wall, { top: roof });
    pitchedRoof(f, bu0, v0, bu1, v1, yTop, 0.115, roof, {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.016,
      gableWall: wall,
      trim: shade(wall, 0.85),
      dormers: bSpan > 0.34 ? 1 : 0,
      lit: c.lit,
      seed: c.seed + i,
      chimney: i === 0 ? { u: bu0 + 0.05, v: v0 + 0.06, col: c.col('#9e4c3a') } : undefined,
    });

    // Iconic full-width French Quarter second-floor cantilevered/columned gallery balcony!
    const galY = Y0 + 0.002 + FLOOR_H;
    const galV1 = v1 + 0.072;
    f.rbox(s, bu0 + 0.004, v1 + 0.002, bu1 - 0.004, galV1, galY, 0.012, iron, { top: c.col('#6b5342') });
    // Second-floor gallery canopy awning roof
    const canY = galY + FLOOR_H * 0.96;
    f.quad(s, [bu0 + 0.004, canY, galV1 + 0.006], [bu1 - 0.004, canY, galV1 + 0.006], [bu1 - 0.004, canY + 0.028, v1 + 0.004], [bu0 + 0.004, canY + 0.028, v1 + 0.004], roof);

    // Tall French doors with flanking heritage-green louvered shutters!
    const doors = bSpan > 0.34 ? 2 : 1;
    for (let d = 0; d < doors; d++) {
      const du = bu0 + ((d + 0.5) / doors) * bSpan;
      // Ground carriage/door opening
      pane(c, du, v1, 0, 1, -0.026, 0.026, Y0 + 0.012, Y0 + 0.078, 1 + i * 9 + d, 0.005, WIN_DAY, d === 0 && i === 0);
      // Upper gallery French doors
      pane(c, du, v1, 0, 1, -0.026, 0.026, galY + 0.014, galY + 0.082, 30 + i * 9 + d, 0.005, WIN_DAY, true);
      if (fl >= 3 && galY + FLOOR_H + 0.075 < yTop) {
        pane(c, du, v1, 0, 1, -0.024, 0.024, galY + FLOOR_H + 0.016, galY + FLOOR_H + 0.068, 50 + i * 9 + d);
      }
      detail(f, () => {
        // Louvered green shutters flanking upper French doors
        for (const sgn of [-1, 1]) {
          f.face(s, du + sgn * 0.036, v1, 0, 1, -0.010, 0.010, galY + 0.014, galY + 0.082, shutterCol, 0, 0.004);
        }
      });
    }
    pane(c, bum, v0, 0, -1, -bSpan * 0.24, bSpan * 0.24, galY + 0.018, galY + 0.066, 80 + i);

    detail(f, () => {
      // Slender iron sidewalk gallery columns + ornate wrought-iron balustrade + hanging ferns
      for (const cu of [bu0 + 0.016, bu1 - 0.016]) {
        f.box(m, cu, Y0 + 0.002, galV1 - 0.010, 0.009, canY - Y0 - 0.002, 0.009, iron);
      }
      f.box(m, bum, galY + 0.034, galV1 - 0.006, bSpan - 0.016, 0.007, 0.006, iron);
      for (let p = 0; p < 5; p++) {
        const pu = bu0 + 0.020 + ((bSpan - 0.040) * p) / 4;
        f.box(m, pu, galY + 0.012, galV1 - 0.006, 0.005, 0.024, 0.005, iron);
      }
      if (!c.boarded) {
        // Cascading lush New Orleans balcony ferns & flowers
        f.rbox(s, bum - bSpan * 0.34, galV1 - 0.010, bum + bSpan * 0.34, galV1 + 0.012, galY + 0.020, 0.016, c.col('#337338'), {
          top: c.col('#458a42'),
        });
      }
      porchLantern(c, bum, galY - 0.018, v1 + 0.040, 0.015);
    });
  }

  detail(f, () => {
    if (!c.boarded && v0 > -hv + 0.15) {
      f.tree(0, (-hv + 0.05 + v0 - 0.04) * 0.5, 0.44, c.rnd(62));
    }
  });
}

/* ========================================================================================== */
/* 11. Villa Capra "La Rotonda", Vicenza (Palladio): Saucer dome, 4 Ionic pediment porticoes   */
/* ========================================================================================== */
function buildVillaLaRotonda(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const stucco = c.col('#f2ead8');
  const stoneTrim = c.col('#e4dac2');
  const terracotta = c.col('#c26844');
  const domeCol = c.col('#cfc4ae');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const rad = Math.min(hu, hv);
  const coreHalf = Math.min(0.42, rad * 0.52);
  const portDepth = Math.min(0.16, rad * 0.21);
  const portHalf = coreHalf * 0.62;

  // Raised rusticated basement plinth + grand central square Palladian villa block
  const plinthH = 0.042;
  const bodyH = FLOOR_H * (lot.level >= 3 ? 2.2 : 1.85);
  const bodyBase = Y0 + 0.002 + plinthH;
  const eaveY = bodyBase + 0.002 + bodyH;
  f.rbox(s, -coreHalf, -coreHalf, coreHalf, coreHalf, Y0 + 0.002, plinthH, stoneTrim);
  f.rbox(s, -coreHalf, -coreHalf, coreHalf, coreHalf, bodyBase + 0.002, bodyH, stucco, { top: terracotta });

  // Terracotta hipped roof + stepped Roman saucer dome & lantern (core LOD crown!)
  const hipTop = pitchedRoof(f, -coreHalf, -coreHalf, coreHalf, coreHalf, eaveY, 0.115, terracotta, {
    kind: 'hip',
    overhang: 0.020,
    trim: stoneTrim,
  });
  const domeR = coreHalf * 0.52;
  const drumY = hipTop - 0.022;
  f.cyl(s, 0, drumY, 0, domeR * 1.06, 0.052, stoneTrim, 12, domeR * 1.04);
  f.dome(s, 0, drumY + 0.054, 0, domeR, domeCol, 12, 6, 0.54);
  // Crown lantern
  const lanY = drumY + 0.054 + domeR * 0.52;
  f.cyl(s, 0, lanY, 0, domeR * 0.24, 0.036, stucco, 8, domeR * 0.22);
  f.dome(s, 0, lanY + 0.038, 0, domeR * 0.26, terracotta, 8, 3, 0.55);

  // FOUR SYMMETRICAL CLASSICAL IONIC PORTICOES + BROAD STAIRCASES (all 4 elevations!)
  const portY = bodyBase + 0.002;
  const colH = bodyH * 0.84;
  const pedY = portY + colH + 0.003;
  const pedH = 0.068;

  const emitPortico = (dir: 0 | 1 | 2 | 3): void => {
    const alongV = dir === 0 || dir === 2;
    const sgn = dir === 0 || dir === 1 ? 1 : -1;
    const pIn = sgn * (coreHalf + 0.004);
    const pOut = sgn * (coreHalf + portDepth);
    const p0 = Math.min(pIn, pOut), p1 = Math.max(pIn, pOut);
    if (alongV) {
      // Porch podium + 3-step grand staircase (strictly disjoint along axis)
      f.rbox(s, -portHalf, p0, portHalf, p1, Y0 + 0.002, plinthH, stoneTrim);
      for (let st = 0; st < 3; st++) {
        const sIn = pOut + sgn * (st * 0.019 + 0.003);
        const sOut = pOut + sgn * ((st + 1) * 0.019);
        f.rbox(s, -portHalf * 0.86, Math.min(sIn, sOut), portHalf * 0.86, Math.max(sIn, sOut), Y0 + 0.002, Math.max(0.010, plinthH - (st + 1) * 0.011), shade(stoneTrim, 0.96));
      }
      // 4 Ionic columns across the front edge + entablature + triangular pediment roof
      const colPos = pOut - sgn * 0.020;
      for (let k = 0; k < 4; k++) {
        const u = -portHalf + 0.020 + ((portHalf * 2 - 0.040) * k) / 3;
        f.cyl(s, u, portY, colPos, 0.012, colH - 0.002, stucco, 6, 0.010);
      }
      f.rbox(s, -portHalf - 0.006, p0, portHalf + 0.006, p1, pedY, 0.016, stoneTrim);
      pitchedRoof(f, -portHalf + 0.002, p0 + 0.003, portHalf - 0.002, p1 - 0.003, pedY + 0.018, pedH, terracotta, {
        kind: 'gable',
        ridgeU: false,
        overhang: 0.010,
        gableWall: stucco,
        trim: stoneTrim,
      });
      pane(c, 0, sgn * coreHalf, 0, sgn, -0.026, 0.026, portY + 0.020, portY + 0.088, 1 + dir, 0.005, WIN_DAY, dir === 0);
    } else {
      f.rbox(s, p0, -portHalf, p1, portHalf, Y0 + 0.002, plinthH, stoneTrim);
      for (let st = 0; st < 3; st++) {
        const sIn = pOut + sgn * (st * 0.019 + 0.003);
        const sOut = pOut + sgn * ((st + 1) * 0.019);
        f.rbox(s, Math.min(sIn, sOut), -portHalf * 0.86, Math.max(sIn, sOut), portHalf * 0.86, Y0 + 0.002, Math.max(0.010, plinthH - (st + 1) * 0.011), shade(stoneTrim, 0.96));
      }
      const colPos = pOut - sgn * 0.020;
      for (let k = 0; k < 4; k++) {
        const v = -portHalf + 0.020 + ((portHalf * 2 - 0.040) * k) / 3;
        f.cyl(s, colPos, portY, v, 0.012, colH - 0.002, stucco, 6, 0.010);
      }
      f.rbox(s, p0, -portHalf - 0.006, p1, portHalf + 0.006, pedY, 0.016, stoneTrim);
      pitchedRoof(f, p0 + 0.003, -portHalf + 0.002, p1 - 0.003, portHalf - 0.002, pedY + 0.018, pedH, terracotta, {
        kind: 'gable',
        ridgeU: true,
        overhang: 0.010,
        gableWall: stucco,
        trim: stoneTrim,
      });
      pane(c, sgn * coreHalf, 0, sgn, 0, -0.026, 0.026, portY + 0.020, portY + 0.088, 1 + dir, 0.005, WIN_DAY, dir === 1);
    }
  };
  emitPortico(0);
  emitPortico(1);
  emitPortico(2);
  emitPortico(3);

  // Corner flanking piano-nobile windows on all 4 walls
  const wingOff = (coreHalf + portHalf) * 0.5;
  for (const sgn of [-1, 1]) {
    pane(c, sgn * wingOff, coreHalf, 0, 1, -0.022, 0.022, portY + 0.028, portY + 0.082, 10 + sgn);
    pane(c, sgn * wingOff, -coreHalf, 0, -1, -0.022, 0.022, portY + 0.028, portY + 0.082, 14 + sgn);
    pane(c, coreHalf, sgn * wingOff, 1, 0, -0.022, 0.022, portY + 0.028, portY + 0.082, 18 + sgn);
    pane(c, -coreHalf, sgn * wingOff, -1, 0, -0.022, 0.022, portY + 0.028, portY + 0.082, 22 + sgn);
  }

  detail(f, () => {
    // Iconic Veneto dark Mediterranean cypresses guarding the 4 estate corners + front lantern
    const cu = hu - 0.09, cv = hv - 0.09;
    cypress(c, -cu, -cv, 0.30);
    cypress(c, cu, -cv, 0.30);
    cypress(c, -cu, cv, 0.28);
    cypress(c, cu, cv, 0.28);
    porchLantern(c, 0, pedY - 0.016, coreHalf + portDepth * 0.5, 0.016);
  });
}

/* ========================================================================================== */
/* 12. Marrakech Courtyard Riad, Morocco: Terracotta walls, emerald eaves, turquoise pool      */
/* ========================================================================================== */
function buildMarrakechRiad(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const terra = c.col('#cc7a58');
  const terraDark = c.col('#b56647');
  const emeraldTile = c.col('#2b7856');
  const zelligePool = c.boarded ? c.col('#556668') : c.col('#33b5b0');
  const sand = c.col('#e3d3b8');
  const cedar = c.col('#61402b');

  // Outer sandy Moroccan garden border
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, sand, 0, Y0);
  const u0 = -hu + 0.06, u1 = hu - 0.06;
  const v0 = -hv + 0.06, v1 = hv - 0.06;
  const bw = u1 - u0, bd = v1 - v0;
  const wallT = Math.min(0.18, Math.min(bw, bd) * 0.24);
  const h = FLOOR_H * (lot.level >= 3 ? 2.15 : 1.75);
  const yTop = Y0 + 0.002 + h;

  // Four perimeter terracotta riad wings enclosing a sunlit open central courtyard!
  const iu0 = u0 + wallT, iu1 = u1 - wallT;
  const iv0 = v0 + wallT, iv1 = v1 - wallT;
  f.rbox(s, u0, v0, u1, iv0, Y0 + 0.002, h, terra, { top: shade(terra, 1.06) });
  f.rbox(s, u0, iv1, u1, v1, Y0 + 0.002, h, terra, { top: shade(terra, 1.06) });
  f.rbox(s, u0, iv0 + 0.003, iu0, iv1 - 0.003, Y0 + 0.002, h, terraDark, { top: shade(terra, 1.06) });
  f.rbox(s, iu1, iv0 + 0.003, u1, iv1 - 0.003, Y0 + 0.002, h, terraDark, { top: shade(terra, 1.06) });

  // Crenellated corner parapet turrets & signature emerald-green glazed roof-tile eaves!
  const pH = 0.032;
  parapet(f, u0, v0, u1, v1, yTop + 0.002, pH, 0.018, shade(terra, 1.05));
  for (const [tu, tv] of [[u0 + 0.036, v0 + 0.036], [u1 - 0.036, v0 + 0.036], [u0 + 0.036, v1 - 0.036], [u1 - 0.036, v1 - 0.036]]) {
    f.box(s, tu, yTop + pH + 0.004, tv, 0.068, 0.044, 0.068, terraDark, { top: emeraldTile });
  }
  // Emerald-green glazed tile pent-roof eaves overhanging the inner courtyard on all 4 sides!
  const ev = Math.min(0.055, (iu1 - iu0) * 0.18);
  const eYHi = yTop + 0.004, eYLo = yTop - 0.022;
  f.quad(s, [iu0, eYHi, iv0], [iu1, eYHi, iv0], [iu1 - ev, eYLo, iv0 + ev], [iu0 + ev, eYLo, iv0 + ev], emeraldTile);
  f.quad(s, [iu1, eYHi, iv1], [iu0, eYHi, iv1], [iu0 + ev, eYLo, iv1 - ev], [iu1 - ev, eYLo, iv1 - ev], emeraldTile);
  f.quad(s, [iu0, eYHi, iv1], [iu0, eYHi, iv0], [iu0 + ev, eYLo, iv0 + ev], [iu0 + ev, eYLo, iv1 - ev], shade(emeraldTile, 0.94));
  f.quad(s, [iu1, eYHi, iv0], [iu1, eYHi, iv1], [iu1 - ev, eYLo, iv1 - ev], [iu1 - ev, eYLo, iv0 + ev], shade(emeraldTile, 0.94));

  // Sunlit sunken central courtyard with shimmering turquoise zellige plunge pool!
  const cw = iu1 - iu0, cd = iv1 - iv0;
  const pW = Math.min(0.28, cw * 0.50), pD = Math.min(0.28, cd * 0.50);
  f.rbox(s, -pW * 0.5 - 0.014, -pD * 0.5 - 0.014, pW * 0.5 + 0.014, pD * 0.5 + 0.014, Y0 + 0.002, 0.012, c.col('#efe7d8'));
  f.rbox(c.lit > 0 ? c.e : s, -pW * 0.5, -pD * 0.5, pW * 0.5, pD * 0.5, Y0 + 0.015, 0.005, zelligePool, { e: c.lit > 0 ? 0.34 : 0 });

  // Carved cedar entry portal on outer front wall + glowing inner courtyard arches & upper windows
  f.face(s, 0, v1, 0, 1, -0.032, 0.032, Y0 + 0.004, Y0 + 0.084, cedar, 0, 0.005);
  pane(c, 0, iv0, 0, 1, -cw * 0.28, cw * 0.28, Y0 + 0.016, Y0 + 0.086, 1, 0.005, WIN_DAY, true);
  pane(c, 0, iv1, 0, -1, -cw * 0.28, cw * 0.28, Y0 + 0.016, Y0 + 0.086, 2, 0.005, WIN_DAY, true);
  pane(c, iu0, 0, 1, 0, -cd * 0.24, cd * 0.24, Y0 + 0.016, Y0 + 0.086, 3);
  pane(c, iu1, 0, -1, 0, -cd * 0.24, cd * 0.24, Y0 + 0.016, Y0 + 0.086, 4);
  // Subtle upper exterior Mashrabiya windows
  pane(c, -bw * 0.25, v1, 0, 1, -0.024, 0.024, Y0 + FLOOR_H + 0.022, Y0 + FLOOR_H + 0.064, 5);
  pane(c, bw * 0.25, v1, 0, 1, -0.024, 0.024, Y0 + FLOOR_H + 0.022, Y0 + FLOOR_H + 0.064, 6);

  detail(f, () => {
    // Four symmetrical courtyard citrus trees around the plunge pool
    if (!c.boarded && cw > 0.28 && cd > 0.28) {
      const txOff = cw * 0.36, tzOff = cd * 0.36;
      for (const [tu, tv] of [[-txOff, -tzOff], [txOff, -tzOff], [-txOff, tzOff], [txOff, tzOff]]) {
        f.cyl(s, tu, Y0 + 0.002, tv, 0.008, 0.048, cedar, 5, 0.006);
        f.dome(s, tu, Y0 + 0.044, tv, 0.036, c.col('#3d7c38'), 6, 3, 1.1);
      }
    }
    // Shaded cedar rooftop pergola on the back roof wing + warm brass courtyard lanterns
    const pgU0 = -bw * 0.24, pgU1 = bw * 0.24, pgV0 = v0 + 0.03, pgV1 = iv0 - 0.02;
    if (pgV1 - pgV0 > 0.05) {
      for (const pu of [pgU0, pgU1]) {
        for (const pv of [pgV0, pgV1]) {
          f.box(s, pu, yTop + 0.004, pv, 0.010, 0.055, 0.010, cedar);
        }
      }
      f.rbox(s, pgU0 - 0.006, pgV0 - 0.006, pgU1 + 0.006, pgV1 + 0.006, yTop + 0.060, 0.008, cedar);
    }
    porchLantern(c, 0.046, Y0 + 0.066, v1 + 0.009, 0.014);
    porchLantern(c, 0, Y0 + 0.072, iv0 + 0.012, 0.015);
  });
}

/* ========================================================================================== */
/* 13. Chengqilou (Fujian Tulou), Yongding: Circular rammed-earth apartment ring & clay roof   */
/* ========================================================================================== */
function buildFujianTulou(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const rammedEarth = c.col('#c69d6d');
  const earthBase = c.col('#8d8174');
  const clayRoof = c.col('#7c6a62');
  const darkWood = c.col('#5a3d29');
  const redLantern = rgb('#ff8652');

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.lawn));
  const maxR = Math.min(hu, hv) - 0.05;
  const rOut = Math.min(0.86, maxR);
  const rIn = rOut * 0.56;
  const segs = 16;
  const h = FLOOR_H * (lot.level >= 3 ? 3.2 : 2.5);
  const yBase = Y0 + 0.028;
  const yTop = yBase + h;

  // Paved circular central courtyard + stone foundation ring
  f.cyl(s, 0, Y0 + 0.002, 0, rOut + 0.02, 0.026, earthBase, segs);
  // Outer thick tapered rammed-earth cylinder wall & inner timber-balconied courtyard wall
  ringWalls(f, s, rOut, segs, yBase, yTop, rammedEarth, false);
  ringWalls(f, s, rIn, segs, yBase, yTop - 0.012, darkWood, true);

  // Sweeping overhanging dark charcoal clay-tile ring roof (sloping out & in from a mid ridge!)
  const rMid = (rIn + rOut) * 0.5;
  const rRoofOut = Math.min(maxR + 0.03, rOut + 0.048);
  const rRoofIn = Math.max(0.10, rIn - 0.036);
  const yRidge = yTop + 0.095;
  const yEave = yTop - 0.008;
  ringStrip(f, s, rMid, rRoofOut, segs, yRidge, yEave, clayRoof);
  ringStrip(f, s, rRoofIn, rMid, segs, yEave, yRidge, shade(clayRoof, 0.92));

  // Inner concentric central ancestral hall pavilion inside the courtyard!
  const hallR = Math.max(0.075, rIn * 0.44);
  const hallH = FLOOR_H * 1.15;
  f.rbox(s, -hallR, -hallR, hallR, hallR, yBase + 0.002, hallH, c.col('#d9c7a8'), { top: clayRoof });
  pitchedRoof(f, -hallR, -hallR, hallR, hallR, yBase + 0.002 + hallH, 0.068, clayRoof, {
    kind: 'hip',
    overhang: 0.022,
    trim: darkWood,
  });

  // Single heavy defensive iron-plated timber entry portal on front (+v)
  f.face(s, 0, rOut, 0, 1, -0.038, 0.038, yBase + 0.002, yBase + 0.088, darkWood, 0, 0.008);
  // Classic Tulou layout: solid windowless lower earth walls, upper-floor clan windows around ring!
  const winY = yTop - 0.068;
  for (let i = 0; i < segs; i++) {
    const a = ((i + 0.5) / segs) * Math.PI * 2;
    const nu = Math.cos(a), nv = Math.sin(a);
    const cu = nu * rOut, cv = nv * rOut;
    pane(c, cu, cv, nu, nv, -0.024, 0.024, winY, winY + 0.038, 1 + i, 0.007, WIN_DAY, i % 4 === 0);
    // Warm inner courtyard gallery openings facing the ancestral hall
    const iu = nu * rIn, iv = nv * rIn;
    pane(c, iu, iv, -nu, -nv, -0.026, 0.026, yBase + FLOOR_H * 0.9, yBase + FLOOR_H * 1.45, 30 + i, 0.007, WIN_DAY, i % 3 === 0);
  }

  detail(f, () => {
    // Inner timber gallery handrail rings + hanging warm red courtyard lanterns
    const ringCount = lot.level >= 3 ? 2 : 1;
    for (let fl = 0; fl < ringCount; fl++) {
      const gy = yBase + FLOOR_H * (fl + 1);
      ringStrip(f, s, rIn - 0.022, rIn - 0.004, segs, gy, gy, shade(darkWood, 1.15));
    }
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
      const lu = Math.cos(a) * (rIn - 0.032), lv = Math.sin(a) * (rIn - 0.032);
      if (c.lit > 0) {
        f.box(c.e, lu, yTop - 0.032, lv, 0.018, 0.024, 0.018, redLantern, { e: 2.84 });
      } else {
        f.box(s, lu, yTop - 0.032, lv, 0.018, 0.024, 0.018, c.col('#8e362c'));
      }
    }
    // Corner trees outside the circular compound
    if (!c.boarded) {
      f.tree(-hu + 0.09, hv - 0.09, 0.44, c.rnd(71));
      f.tree(hu - 0.09, -hv + 0.09, 0.46, c.rnd(72));
    }
  });
  // front-yard colour
  if (!c.boarded) for (const [u, v, bloom] of [[-hu + 0.1, hv - 0.09, '#e0607a'], [hu - 0.1, hv - 0.09, '#f2c03c']] as const) flowerPatch(f, u, v, 0.046, c.col(bloom), c.col('#3f7c35'));
}

/* ========================================================================================== */
/* 14. Hundertwasserhaus, Vienna: Polychrome terraced modules, golden onion domes, roof forest */
/* ========================================================================================== */
function buildHundertwasserhaus(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  const palette = ['#e4b64c', '#c6543e', '#4b78a8', '#f0e7d5', '#df7e46', '#f4f1ea'];
  const gold = c.col('#e3b43b');
  const goldDark = c.col('#b88924');
  const roofGrass = c.col('#558f42');
  const mosaicTrim = c.col('#335e8c');

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(P.paving), 0, Y0);
  const u0 = -hu + 0.06, u1 = hu - 0.06;
  const v0 = -hv + 0.06, v1 = hv - 0.06;
  const bw = u1 - u0, bd = v1 - v0;

  // Polychrome staggered vertical apartment modules (scales cleanly from 1x1 to 4x4!)
  const cols = Math.max(2, Math.min(4, Math.round(bw / 0.36)));
  const rows = Math.max(1, Math.min(2, Math.round(bd / 0.65)));
  const cw = bw / cols;
  const cd = bd / rows;
  const baseFl = Math.min(6, 3 + lot.level + (hu > 0.8 ? 1 : 0));

  let maxCrownY = Y0;
  const domeSpots: Array<{ u: number; v: number; y: number; r: number }> = [];

  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const idx = r * cols + k;
      const mu0 = u0 + k * cw + (k > 0 ? 0.005 : 0);
      const mu1 = u0 + (k + 1) * cw - (k < cols - 1 ? 0.005 : 0);
      const mv0 = v0 + r * cd + (r > 0 ? 0.005 : 0);
      const mv1 = v0 + (r + 1) * cd - (r < rows - 1 ? 0.005 : 0);
      const mum = (mu0 + mu1) * 0.5;
      const mvm = (mv0 + mv1) * 0.5;
      const mw = mu1 - mu0;
      const md = mv1 - mv0;

      // Stepped irregular heights (back/center taller, front terrace lower!)
      const fl = Math.max(2, baseFl - (r === rows - 1 && k % 2 === 1 ? 1 : 0) + (k === 0 && r === 0 ? 1 : 0));
      const h = FLOOR_H * fl;
      const yTop = Y0 + 0.002 + h;
      const colA = c.col(palette[(idx * 2 + Math.floor(c.rnd(5) * 6)) % palette.length]);
      const colB = c.col(palette[(idx * 2 + 3 + Math.floor(c.rnd(6) * 6)) % palette.length]);

      // Lower colorful block & upper differently-colored stepped block for Hundertwasser patchwork!
      const hLo = h * 0.52;
      const hHi = h - hLo - 0.003;
      const yMid = Y0 + 0.002 + hLo;
      f.rbox(s, mu0, mv0, mu1, mv1, Y0 + 0.002, hLo, colA, { top: roofGrass });
      f.rbox(s, mu0 + 0.004, mv0 + 0.004, mu1 - 0.004, mv1 - 0.004, yMid + 0.003, hHi, colB, { top: roofGrass });

      // Crisp white parapet framing the living green grass roof!
      parapet(f, mu0 + 0.004, mv0 + 0.004, mu1 - 0.004, mv1 - 0.004, yTop + 0.002, 0.022, 0.014, c.col('#f2efe8'));

      // Playful mismatched colorful window frames + warm glowing panes on exposed exterior faces
      const winCount = Math.max(1, Math.min(3, Math.round(mw / 0.14)));
      for (let fIdx = 0; fIdx < fl; fIdx++) {
        const wy = Y0 + 0.026 + fIdx * FLOOR_H;
        if (wy + 0.048 > yTop - 0.010) break;
        const wOff = fIdx < fl * 0.52 ? 0.005 : 0.009;
        for (let w = 0; w < winCount; w++) {
          const wu = mu0 + 0.02 + ((mw - 0.04) * (w + 0.5)) / winCount;
          if (r === rows - 1) {
            pane(c, wu, mv1, 0, 1, -0.024, 0.024, wy, wy + 0.046, 10 + idx * 17 + fIdx * 3 + w, wOff, WIN_DAY, fIdx === 1 && w === 0);
          }
          if (r === 0) {
            pane(c, wu, mv0, 0, -1, -0.024, 0.024, wy, wy + 0.046, 80 + idx * 17 + fIdx * 3 + w, wOff);
          }
        }
        if (k === 0) {
          pane(c, mu0, mvm, -1, 0, -Math.min(0.06, md * 0.25), Math.min(0.06, md * 0.25), wy, wy + 0.044, 150 + idx * 11 + fIdx, wOff);
        }
        if (k === cols - 1) {
          pane(c, mu1, mvm, 1, 0, -Math.min(0.06, md * 0.25), Math.min(0.06, md * 0.25), wy, wy + 0.044, 210 + idx * 11 + fIdx, wOff);
        }
      }

      if (yTop > maxCrownY) maxCrownY = yTop;
      if ((k === 0 && r === 0) || (k === cols - 1 && r === rows - 1)) {
        domeSpots.push({ u: mum, v: mvm, y: yTop + 0.003, r: Math.min(0.082, Math.min(mw, md) * 0.28) });
      } else if (!c.boarded) {
        // Lush Hundertwasser rooftop "tree tenants" sprouting from green grass roofs!
        f.tree(mum, mvm, 0.36 + (idx % 2) * 0.06, c.rnd(40 + idx), false, yTop + 0.003);
      }
    }
  }

  // Signature gilded GOLDEN ONION DOMES crowning the corner towers (in core geometry for far-LOD silhouette!)
  for (const d of domeSpots) {
    f.cyl(s, d.u, d.y, d.v, d.r * 0.85, 0.056, c.col('#f2ede0'), 8, d.r * 0.88);
    f.dome(s, d.u, d.y + 0.058, d.v, d.r * 1.12, gold, 10, 5, 1.05);
    f.cyl(s, d.u, d.y + 0.058 + d.r * 1.02, d.v, d.r * 0.34, d.r * 0.78, goldDark, 8, 0.005);
  }

  detail(f, () => {
    // Playful colorful ceramic mosaic accent bands & rooftop shrub planters
    f.rbox(s, u0 + 0.02, v1 + 0.002, u1 - 0.02, v1 + 0.012, Y0 + FLOOR_H * 0.96, 0.018, mosaicTrim);
    f.rbox(s, u0 + 0.02, v1 + 0.002, u1 - 0.02, v1 + 0.012, Y0 + FLOOR_H * 1.98, 0.016, c.col('#d9663c'));
    porchLantern(c, 0, Y0 + 0.072, v1 + 0.010, 0.016);
    if (!c.boarded) {
      shrub(c, u0 + 0.04, v1 + 0.032, 0.028, c.col('#e4b64c'));
      shrub(c, u1 - 0.04, v1 + 0.032, 0.028, c.col('#4b78a8'));
    }
  });
}

/* ========================================================================================== */
/* Registry Export                                                                             */
/* ========================================================================================== */
export const MORE_HOME_DESIGNS: readonly RealWorldDesign[] = [
  // Houses (7 new designs -> total 9 real-world houses across Era 1..5!)
  { id: 'gamble_house_pasadena', structure: 'house', label: 'Craftsman shingle bungalow', inspiredBy: 'Gamble House, Pasadena', minEra: 3, maxEra: 5, maxArea: 4, build: buildGambleHouse },
  { id: 'stahl_house_case_study', structure: 'house', label: 'Cantilevered pool pavilion', inspiredBy: 'Stahl House (Case Study #22), Los Angeles', minEra: 4, maxEra: 5, maxArea: 4, build: buildStahlHouse },
  { id: 'taos_adobe_house', structure: 'house', label: 'Stepped adobe house', inspiredBy: 'Taos Pueblo, Taos', minEra: 1, maxEra: 3, maxArea: 4, build: buildTaosAdobe },
  { id: 'cotswold_stone_cottage', structure: 'house', label: 'Honey-stone gable cottage', inspiredBy: 'Arlington Row, Bibury', minEra: 2, maxEra: 4, maxArea: 4, build: buildCotswoldCottage },
  { id: 'alpine_timber_chalet', structure: 'house', label: 'Overhanging alpine chalet', inspiredBy: 'Bernese Oberland chalets, Lauterbrunnen', minEra: 2, maxEra: 5, maxArea: 4, build: buildAlpineChalet },
  { id: 'queenslander_veranda_house', structure: 'house', label: 'Stilted veranda timber house', inspiredBy: 'Queenslander veranda houses, Brisbane', minEra: 3, maxEra: 5, maxArea: 4, build: buildQueenslander },
  { id: 'barragan_courtyard_house', structure: 'house', label: 'Pink-and-ochre courtyard house', inspiredBy: 'Casa Luis Barragan, Mexico City', minEra: 4, maxEra: 5, maxArea: 4, build: buildBarraganHouse },

  // Townhouses (3 new designs -> total 5 real-world townhouses!)
  { id: 'colmar_timber_row', structure: 'townhouse', label: 'Half-timbered gable row', inspiredBy: 'La Petite Venise timber houses, Colmar', minEra: 2, maxEra: 4, maxArea: 4, build: buildColmarTimberRow },
  { id: 'georgian_bath_terrace', structure: 'townhouse', label: 'Columned limestone terrace', inspiredBy: 'Royal Crescent, Bath', minEra: 3, maxEra: 5, maxArea: 4, build: buildGeorgianBathTerrace },
  { id: 'french_quarter_creole', structure: 'townhouse', label: 'Wrought-iron gallery row', inspiredBy: 'Creole townhouses, French Quarter, New Orleans', minEra: 3, maxEra: 5, maxArea: 4, build: buildFrenchQuarterCreole },

  // Villas (2 new designs -> total 5 real-world villas!)
  { id: 'villa_la_rotonda', structure: 'villa', label: 'Domed four-portico villa', inspiredBy: 'Villa Capra "La Rotonda", Vicenza', minEra: 2, maxEra: 5, maxArea: 4, build: buildVillaLaRotonda },
  { id: 'marrakech_courtyard_riad', structure: 'villa', label: 'Emerald-tiled courtyard riad', inspiredBy: 'Courtyard riads, Marrakech', minEra: 2, maxEra: 5, maxArea: 4, build: buildMarrakechRiad },

  // Apartments (2 new designs -> total 6 real-world apartments!)
  { id: 'fujian_tulou', structure: 'apartment', label: 'Circular earth apartment ring', inspiredBy: 'Chengqilou (Fujian Tulou), Yongding', minEra: 1, maxEra: 3, maxArea: 4, build: buildFujianTulou },
  { id: 'hundertwasserhaus', structure: 'apartment', label: 'Colorful onion-dome apartments', inspiredBy: 'Hundertwasserhaus, Vienna', minEra: 4, maxEra: 5, build: buildHundertwasserhaus },
];
