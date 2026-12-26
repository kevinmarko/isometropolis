/**
 * `dutch_canal` district theme (Dutch Canal & Rotterdam Skyline): 35 buildings (8 D1, 11 D2, 16 D3).
 * Registered in WORLD_STYLE_BUILDERS via this file's DUTCH_ENTRIES array.
 *
 *  - D1 (8): bell-gable canal house with hoist beam, Zaanse green timber house, Frisian farmhouse, Delft step-gable
 *    house, cheese weigh-house, brown cafe, Amsterdam School rowhouse, Wassenaar thatched villa.
 *  - D2 (11): Het Schip-style brick block, Kiefhoek white row, tilted cube houses, Silodam stacked colours, Haarlem
 *    hofje court, De Stijl villa, Markthal arch, Delft brewery tavern, Bijenkorf-style store, Groothandelsgebouw,
 *    Berlage-style exchange.
 *  - D3 (16): De Rotterdam, Maastoren, Delftse Poort, Rembrandt Tower, Mahler 4, A'DAM Tower, Hoftoren, Willemswerf,
 *    Timmerhuis, a leaning Wilhelminapier office, Red Apple, Montevideo, New Orleans, Zalmhaven, a glass-atrium
 *    department store and an ABN AMRO-style bank.
 *
 * The real references are loose, silhouette-level homages (see the one-line comment above each builder); detail such
 * as exact heights, cladding and floor counts was not verified against the real buildings.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, gambrelRoof, pad } from '../kit.ts';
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
  lotMetrics,
  rectRing,
} from './shared.ts';
import type { LotMetrics, Pt2 } from './shared.ts';
import { Face, Floor, arches, awningStripes, bays, bladeSign, bush, chimney, cone, door, floors, flowerBoxes, lamp, panel, parasol, plazaCorners } from './dressing.ts';

// ------------------------------------------------------------------ DUTCH PALETTE (all tones lifted well clear of black)

const BRICK = rgb('#c8705a');
const BRICK_DARK = rgb('#b6705c');
const BRICK_BROWN = rgb('#b87a5a');
const BRICK_PALE = rgb('#c98a66');
const YELLOW_BRICK = rgb('#d6b878');
const WHITE = rgb('#f4f1e7');
const STONE = rgb('#ddd5c2');
const TRAVERTINE = rgb('#e6dcc3');
const CONCRETE = rgb('#bdb9b0');
const CONCRETE_DARK = rgb('#8d9097');
const PANTILE = rgb('#d8785a');
const PANTILE_DARK = rgb('#b9807c');
const SLATE = rgb('#8794a8');
const THATCH = rgb('#bd9d60');
const THATCH_RIDGE = rgb('#876a3f');
const TIMBER_GREEN = rgb('#4a8a5e');
const TIMBER_BROWN = rgb('#a2704a');
const TIMBER_LIGHT = rgb('#b8895a');
const COPPER = rgb('#c27a4c');
const VERDIGRIS = rgb('#6fb39a');
const GLASS = rgb('#6f9bb5');
const BLUE_GLASS = rgb('#4f86b3');
const TEAL_GLASS = rgb('#4f9aa6');
const DELFT_BLUE = rgb('#2f5fa8');
const COBBLE = rgb('#aaa196');
const COBBLE_WARM = rgb('#b6a58c');
const GRASS = rgb('#78b25a');
const GRASS_DARK = rgb('#4f9440');
const WATER = rgb('#4a8da3');
const IRON = rgb('#3a4048');
const IRON_LIGHT = rgb('#7b848f');
const RED_PAINT = rgb('#d6382f');
const BLUE_PAINT = rgb('#2e5fb5');
const YELLOW_PAINT = rgb('#f0c030');
const GREEN_PAINT = rgb('#2f9a55');
const CHEESE = rgb('#e9b941');
const DOOR_COLS: readonly RGB[] = [rgb('#c4332f'), rgb('#2456a6'), rgb('#1f7a52'), rgb('#e0b12f'), rgb('#7a4a8f')];

const W_OUT = 0.003;
const OXBLOOD = rgb('#ad6a62');
const CHARCOAL = rgb('#9a95a2');
const BITUMEN = rgb('#a3a9b2'); // pale gravel ballast: dark roofs collapse to black under the blue night ambient
const ZAANS_GREEN = rgb('#63b86f');
const THATCH_DARK = rgb('#8c7040');
const BRICK_WARM = rgb('#ca806a');
const BRICK_CAFE = rgb('#b98062');
const HAY = rgb('#d9b45a');
const CLAY_POT = rgb('#b8653f');

// ------------------------------------------------------------------ SHARED PRIVATE HELPERS

type Ring = Pt2[];

/** Paved apron that every design stands on (top at y = 0.01). */
function ground(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/** Water surface lying just above the apron (never coplanar with it). */
function water(f: Frame, u0: number, v0: number, u1: number, v1: number): void {
  f.flat(f.b.s, u0, v0, u1, v1, 0.0135, WATER);
}

/** Lawn lying just above the apron. */
function lawn(f: Frame, u0: number, v0: number, u1: number, v1: number, col: RGB = GRASS): void {
  f.flat(f.b.s, u0, v0, u1, v1, 0.0125, col);
}

/** Quad whose winding is fixed up so its front faces `out`. */
function oquad(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, out: V3, col: RGB, e = 0): void {
  const nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
  const ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
  const nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) f.quad(bat, a, b, c, d, col, e);
  else f.quad(bat, a, d, c, b, col, e);
}

/** Triangle whose winding is fixed up so its front faces `out`. */
function otri(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, out: V3, col: RGB, e = 0): void {
  const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
  const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (nx * out[0] + ny * out[1] + nz * out[2] >= 0) f.tri(bat, a, b, c, col, e);
  else f.tri(bat, a, c, b, col, e);
}

function ringAt(cu: number, cv: number, hw: number, hd: number): Ring {
  return rectRing(cu - hw, cv - hd, cu + hw, cv + hd);
}

/** Rectangle ring rotated by `ang` about its centre (decreasing-theta order, like `rectRing`). */
function spunRing(cu: number, cv: number, hw: number, hd: number, ang: number): Ring {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return rectRing(-hw, -hd, hw, hd).map(([x, z]): [number, number] => [cu + x * c - z * s, cv + x * s + z * c]);
}

/** Rectangle with chamfered corners (eight sides, decreasing theta). */
function chamferRing(cu: number, cv: number, hw: number, hd: number, c: number): Ring {
  return [
    [cu + hw, cv + hd - c],
    [cu + hw, cv - hd + c],
    [cu + hw - c, cv - hd],
    [cu - hw + c, cv - hd],
    [cu - hw, cv - hd + c],
    [cu - hw, cv + hd - c],
    [cu - hw + c, cv + hd],
    [cu + hw - c, cv + hd],
  ];
}

interface BodyOpts {
  cu?: number;
  cv?: number;
  glass?: RGB;
  lit?: RGB;
  top?: RGB;
  seed?: number;
  office?: boolean;
  masonry?: boolean;
  /** Window-frame colour; `null` draws none. */
  trim?: RGB | null;
  cross?: boolean;
}

interface Body {
  top: number;
  rows: Floor[];
  fr: Face;
  rr: Face;
}

/** White window frames on one face; `tOff` shifts the bays when the block is off the lot centre. */
function frames(f: Frame, face: Face, rows: readonly Floor[], col: RGB, tOff: number, masonry: boolean, cross: boolean): void {
  const bs = bays(face.half, masonry);
  for (const row of rows) {
    for (const b of bs) {
      const t0 = tOff + b.t - b.w / 2;
      const t1 = tOff + b.t + b.w / 2;
      const bw = Math.min(0.008, b.w * 0.12);
      const bh = Math.min(0.008, row.h * 0.14);
      panel(f, face, t0, t1, row.y, row.y + bh, col, W_OUT);
      panel(f, face, t0, t1, row.y + row.h - bh, row.y + row.h, col, W_OUT);
      panel(f, face, t0, t0 + bw, row.y + bh, row.y + row.h - bh, col, W_OUT);
      panel(f, face, t1 - bw, t1, row.y + bh, row.y + row.h - bh, col, W_OUT);
      if (cross) panel(f, face, tOff + b.t - bw / 2, tOff + b.t + bw / 2, row.y + bh, row.y + row.h - bh, col, W_OUT);
    }
  }
}

/** Windowed masonry block (Dutch window glazing and white frames on the two street-side walls). */
function body(f: Frame, m: LotMetrics, hw: number, hd: number, y: number, h: number, bands: number, wall: RGB, o: BodyOpts = {}): Body {
  const cu = o.cu ?? 0;
  const cv = o.cv ?? 0;
  const masonry = o.masonry ?? true;
  const top = emitCurtainRingStack(
    f, () => ringAt(cu, cv, hw, hd), y, h, bands, m.wc(wall), o.glass ?? GLASS, o.lit ?? WARM_LIT, m.on,
    m.seed + (o.seed ?? 0), o.top ?? WHITE, o.office ?? false, masonry
  );
  const rows = floors(y, h, bands, masonry);
  const fr: Face = { side: 0, plane: cv + hd, half: hw };
  const rr: Face = { side: 1, plane: cu + hw, half: hd };
  if (o.trim !== null) {
    const c = m.wc(o.trim ?? WHITE);
    frames(f, fr, rows, c, cu, masonry, o.cross ?? false);
    frames(f, rr, rows, c, -cv, masonry, o.cross ?? false);
  }
  return { top, rows, fr, rr };
}

/** Stack of boxes forming a gable on the street wall: steps = [half width, height] from the bottom up. */
function gableStack(f: Frame, uc: number, vFront: number, depth: number, y: number, steps: ReadonlyArray<readonly [number, number]>, col: RGB, cap: RGB): number {
  let yy = y;
  for (const [hw, h] of steps) {
    f.box(f.b.s, uc, yy, vFront - depth / 2, hw * 2, h, depth, col, { top: cap });
    yy += h;
  }
  return yy;
}

/** Triangular pediment prism, front triangle at v1. */
function triPrism(f: Frame, uc: number, hw: number, y: number, h: number, v0: number, v1: number, col: RGB): void {
  const s = f.b.s;
  const l1: V3 = [uc - hw, y, v1];
  const r1: V3 = [uc + hw, y, v1];
  const t1: V3 = [uc, y + h, v1];
  const l0: V3 = [uc - hw, y, v0];
  const r0: V3 = [uc + hw, y, v0];
  const t0: V3 = [uc, y + h, v0];
  otri(f, s, l1, r1, t1, [0, 0, 1], col);
  otri(f, s, l0, r0, t0, [0, 0, -1], shade(col, 0.9));
  oquad(f, s, l0, l1, t1, t0, [-h, hw, 0], shade(col, 0.95));
  oquad(f, s, r0, r1, t1, t0, [h, hw, 0], shade(col, 1.04));
}

/** Gable-roof prism with its ridge along v (front gable), hip-free. Returns the ridge y. */
function frontGableRoof(f: Frame, cu: number, hw: number, v0: number, v1: number, y: number, h: number, col: RGB, endCol: RGB, courses = 0): number {
  const s = f.b.s;
  const l0: V3 = [cu - hw, y, v0];
  const l1: V3 = [cu - hw, y, v1];
  const r0: V3 = [cu + hw, y, v0];
  const r1: V3 = [cu + hw, y, v1];
  const t0: V3 = [cu, y + h, v0];
  const t1: V3 = [cu, y + h, v1];
  oquad(f, s, l0, l1, t1, t0, [-h, hw, 0], col);
  oquad(f, s, r0, r1, t1, t0, [h, hw, 0], shade(col, 0.9));
  otri(f, s, l1, r1, t1, [0, 0, 1], endCol);
  otri(f, s, l0, r0, t0, [0, 0, -1], shade(endCol, 0.9));
  // darker tile courses across each slope, floating 3 mm above it
  const nl = Math.hypot(h, hw) || 1;
  for (let i = 0; i < courses; i++) {
    const a = (i + 0.7) / (courses + 0.4);
    const b = a + 0.045;
    for (const sg of [-1, 1]) {
      const ox = (sg * h / nl) * 0.003;
      const oy = (hw / nl) * 0.003;
      const pa: V3 = [cu + sg * hw * (1 - a) + ox, y + h * a + oy, v0 + 0.004];
      const pb: V3 = [cu + sg * hw * (1 - b) + ox, y + h * b + oy, v0 + 0.004];
      const pc: V3 = [cu + sg * hw * (1 - b) + ox, y + h * b + oy, v1 - 0.004];
      const pd: V3 = [cu + sg * hw * (1 - a) + ox, y + h * a + oy, v1 - 0.004];
      oquad(f, s, pa, pb, pc, pd, [sg * h, hw, 0], shade(col, sg < 0 ? 0.78 : 0.7));
    }
  }
  return y + h;
}

/** Ridge-along-u gable roof with explicit extents (overhang in the extents). */
function sideGableRoof(f: Frame, u0: number, u1: number, v0: number, v1: number, y: number, h: number, col: RGB, endCol: RGB, courses = 0): number {
  const s = f.b.s;
  const vm = (v0 + v1) / 2;
  oquad(f, s, [u0, y, v1], [u1, y, v1], [u1, y + h, vm], [u0, y + h, vm], [0, 1, h], col);
  oquad(f, s, [u0, y, v0], [u1, y, v0], [u1, y + h, vm], [u0, y + h, vm], [0, 1, -h], shade(col, 0.88));
  otri(f, s, [u1, y, v1], [u1, y, v0], [u1, y + h, vm], [1, 0, 0], endCol);
  otri(f, s, [u0, y, v1], [u0, y, v0], [u0, y + h, vm], [-1, 0, 0], shade(endCol, 0.9));
  // darker tile courses along each slope, floating 3 mm above it
  const hs = (v1 - v0) / 2;
  const nl = Math.hypot(h, hs) || 1;
  for (let i = 0; i < courses; i++) {
    const a = (i + 0.7) / (courses + 0.4);
    const b = a + 0.045;
    for (const sg of [1, -1]) {
      const oy = (hs / nl) * 0.003;
      const oz = (sg * h / nl) * 0.003;
      const vz = (t: number): number => vm + sg * hs * (1 - t);
      const pa: V3 = [u0 + 0.004, y + h * a + oy, vz(a) + oz];
      const pb: V3 = [u1 - 0.004, y + h * a + oy, vz(a) + oz];
      const pc: V3 = [u1 - 0.004, y + h * b + oy, vz(b) + oz];
      const pd: V3 = [u0 + 0.004, y + h * b + oy, vz(b) + oz];
      oquad(f, s, pa, pb, pc, pd, [0, hs, sg * h], shade(col, sg > 0 ? 0.8 : 0.7));
    }
  }
  return y + h;
}

/** Timber hoisting beam with an iron pulley and hook beneath a gable apex (near only). */
function hoist(f: Frame, uc: number, y: number, v: number): void {
  detail(f, () => {
    f.box(f.b.s, uc, y, v + 0.036, 0.014, 0.014, 0.086, TIMBER_BROWN, { top: TIMBER_LIGHT });
    f.box(f.b.m, uc, y - 0.008, v + 0.068, 0.016, 0.014, 0.012, IRON_LIGHT);
    f.box(f.b.m, uc, y - 0.04, v + 0.068, 0.006, 0.032, 0.006, IRON);
    f.box(f.b.m, uc + 0.005, y - 0.042, v + 0.068, 0.012, 0.005, 0.006, IRON);
  });
}

/** Crisp white stone coping scrolls & shoulder finials along a step, bell or neck gable (near only). */
function gableCopingScrolls(f: Frame, uc: number, vFront: number, depth: number, y: number, steps: ReadonlyArray<readonly [number, number]>, col: RGB): void {
  detail(f, () => {
    let yy = y;
    const vf = vFront - depth * 0.5;
    for (let i = 0; i < steps.length; i++) {
      const [hw, h] = steps[i];
      const nextHw = i + 1 < steps.length ? steps[i + 1][0] : 0;
      const shoulder = hw - nextHw;
      if (shoulder > 0.01) {
        const cw = Math.min(0.028, shoulder + 0.008);
        for (const sg of [-1, 1]) {
          f.box(f.b.s, uc + sg * (hw - cw * 0.4), yy + h, vf, cw, 0.008, depth + 0.008, col, { top: shade(col, 1.06) });
        }
      }
      yy += h;
    }
    f.box(f.b.s, uc, yy, vf, steps[steps.length - 1][0] * 2.3, 0.01, depth + 0.008, col, { top: shade(col, 1.08) });
  });
}

/** Brick stoop with stone treads and iron handrails (near only, zero coplanar steps). */
function brickStoop(f: Frame, uc: number, vWall: number, w: number, n: number, brickCol: RGB, treadCol: RGB): void {
  detail(f, () => {
    const stepD = 0.018;
    for (let j = 0; j < n; j++) {
      const h = (n - j) * 0.009;
      const vc = vWall + (j + 0.5) * stepD;
      f.box(f.b.s, uc, 0.01, vc, w, h, stepD - 0.001, brickCol, { top: treadCol });
    }
    const totalD = n * stepD;
    const topH = n * 0.009;
    for (const sg of [-1, 1]) {
      const u = uc + sg * (w * 0.48);
      f.box(f.b.m, u, 0.01, vWall + totalD - 0.006, 0.006, 0.036, 0.006, IRON);
      f.box(f.b.m, u, 0.01 + topH, vWall + 0.006, 0.006, 0.036, 0.006, IRON);
      f.box(f.b.m, u, 0.01 + topH * 0.5 + 0.034, vWall + totalD * 0.5, 0.006, 0.006, totalD, IRON);
    }
  });
}

/** Rotterdam tower crown articulation: rooftop parapet frame, louver penthouse, and optional steady 2.65 trim accent (near only). */
function crownArticulation(f: Frame, cu: number, cv: number, hw: number, hd: number, y: number, trimCol: RGB, mechCol: RGB, on: boolean, accentCol?: RGB): void {
  detail(f, () => {
    const ph = 0.016;
    const th = 0.012;
    f.rbox(f.b.s, cu - hw, cv + hd - th, cu + hw, cv + hd, y, ph, trimCol, { top: shade(trimCol, 1.06) });
    f.rbox(f.b.s, cu - hw, cv - hd, cu + hw, cv - hd + th, y, ph, trimCol, { top: shade(trimCol, 1.06) });
    f.rbox(f.b.s, cu - hw, cv - hd + th, cu - hw + th, cv + hd - th, y, ph, trimCol, { top: shade(trimCol, 1.06) });
    f.rbox(f.b.s, cu + hw - th, cv - hd + th, cu + hw, cv + hd - th, y, ph, trimCol, { top: shade(trimCol, 1.06) });
    f.box(f.b.s, cu, y + 0.002, cv, hw * 0.85, 0.026, hd * 0.75, mechCol, { top: trimCol });
    if (accentCol && on) {
      f.box(f.b.e, cu, y + ph - 0.005, cv + hd + 0.003, hw * 1.8, 0.006, 0.004, accentCol, { e: 2.65 });
    }
  });
}

/** A bicycle parked along u or v (near only). */
function bike(f: Frame, u: number, v: number, alongU: boolean, col: RGB): void {
  detail(f, () => {
    const s = f.b.s;
    const at = (a: number, y: number, len: number, hgt: number, wid: number, c: RGB): void => {
      if (alongU) f.box(s, u + a, y, v, len, hgt, wid, c);
      else f.box(s, u, y, v + a, wid, hgt, len, c);
    };
    at(-0.021, 0.01, 0.016, 0.02, 0.0044, IRON);
    at(0.021, 0.01, 0.016, 0.02, 0.0044, IRON);
    at(0, 0.0205, 0.05, 0.004, 0.0032, col);
    at(0.0, 0.025, 0.004, 0.02, 0.0026, shade(col, 0.9));
    at(0.024, 0.0455, 0.008, 0.004, 0.012, IRON_LIGHT);
  });
}

function bikeRow(f: Frame, u0: number, u1: number, v: number, n: number, col: RGB, alt: RGB): void {
  for (let i = 0; i < n; i++) bike(f, u0 + ((u1 - u0) * (i + 0.5)) / n, v, true, i % 2 === 0 ? col : alt);
}

/** White picket fence along u. */
function picket(f: Frame, u0: number, u1: number, v: number, col: RGB = WHITE): void {
  detail(f, () => {
    const n = Math.max(2, Math.round((u1 - u0) / 0.042));
    f.box(f.b.s, (u0 + u1) / 2, 0.03, v, u1 - u0, 0.006, 0.005, col);
    for (let i = 0; i <= n; i++) f.box(f.b.s, u0 + ((u1 - u0) * i) / n, 0.01, v, 0.009, 0.034, 0.005, col);
  });
}

/** Low clipped hedge. */
function hedge(f: Frame, u0: number, v0: number, u1: number, v1: number, h = 0.04, col: RGB = GRASS_DARK): void {
  f.rbox(f.b.s, u0, v0, u1, v1, 0.01, h, col, { top: shade(col, 1.12) });
}

/** Round-crowned street tree. */
function tree(f: Frame, u: number, v: number, r: number, trunk = 0.05): void {
  bush(f, u, 0.01, v, r, GRASS_DARK, trunk);
}

/** Tall slim poplar. */
function poplar(f: Frame, u: number, v: number, h = 0.2): void {
  detail(f, () => {
    f.box(f.b.s, u, 0.01, v, 0.01, h * 0.22, 0.01, TIMBER_BROWN);
    cone(f, u, 0.01 + h * 0.18, v, 0.026, h * 0.8, GRASS_DARK);
  });
}

/** Stack of cheese wheels. */
function cheeses(f: Frame, u: number, y: number, v: number, n: number, r = 0.02): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) f.cyl(f.b.s, u, y + i * 0.012, v, r, 0.011, i % 2 === 0 ? CHEESE : shade(CHEESE, 0.88), 8, r, shade(CHEESE, 1.12));
  });
}


interface LitOpts {
  tOff?: number;
  masonry?: boolean;
  lit?: RGB;
  e?: number;
  /** Every window whose (bay, floor) hash is 0 modulo `mod` stays dark. */
  mod?: number;
  seed?: number;
}

/** Glazing laid over the window bays of the given floors; most glow when the lot is on (near only). */
function litWindows(f: Frame, face: Face, rows: readonly Floor[], on: boolean, o: LitOpts = {}): void {
  const bs = bays(face.half, o.masonry ?? true);
  const tOff = o.tOff ?? 0;
  const mod = o.mod ?? 4;
  const seed = o.seed ?? 0;
  rows.forEach((row, j) => {
    bs.forEach((b, i) => {
      if ((i * 5 + j * 3 + seed) % mod === 0) return;
      const bw = Math.min(0.008, b.w * 0.12) + 0.002;
      const bh = Math.min(0.008, row.h * 0.14) + 0.002;
      glassPanel(f, face, tOff + b.t - b.w / 2 + bw, tOff + b.t + b.w / 2 - bw, row.y + bh, row.y + row.h - bh, on, o.lit ?? WARM_LIT, 0.0043, o.e ?? 0.7);
    });
  });
}

/** Height of a ridge-along-u roof slope at depth `v` (ridge at `vm`, eave at `vm +- hs`). */
function slopeY(top: number, rise: number, vm: number, hs: number, v: number): number {
  return top + rise * Math.max(0, 1 - Math.abs(v - vm) / hs);
}

/** Small gabled dormer with a glowing window, standing on a roof slope that faces +u (near only). */
function sideDormer(f: Frame, u: number, yRoof: number, v: number, w: number, h: number, wall: RGB, roof: RGB, on: boolean, lit: RGB = WARM_LIT): void {
  detail(f, () => {
    f.box(f.b.s, u - 0.02, yRoof, v, 0.04, h, w, wall);
    f.box(f.b.s, u - 0.02, yRoof + h, v, 0.046, 0.014, w + 0.01, roof, { top: shade(roof, 1.1) });
  });
  glassPanel(f, { side: 1, plane: u, half: 0.5 }, -v - w * 0.3, -v + w * 0.3, yRoof + h * 0.2, yRoof + h * 0.85, on, lit, 0.003);
}
/** Small gabled dormer with a glowing window, standing on a roof slope that faces +v (near only). */
function dormer(f: Frame, u: number, yRoof: number, v: number, w: number, h: number, wall: RGB, roof: RGB, on: boolean, lit: RGB = WARM_LIT): void {
  detail(f, () => {
    f.box(f.b.s, u, yRoof, v - 0.02, w, h, 0.04, wall);
    triPrism(f, u, w / 2 + 0.006, yRoof + h, 0.022, v - 0.045, v + 0.008, roof);
  });
  glassPanel(f, { side: 0, plane: v, half: 0.5 }, u - w * 0.3, u + w * 0.3, yRoof + h * 0.2, yRoof + h * 0.85, on, lit, 0.003);
}

/** Shutters with white cross bars beside every window (near only). */
function stripedShutters(f: Frame, face: Face, rows: readonly Floor[], col: RGB, stripe: RGB = WHITE): void {
  const bs = bays(face.half);
  detail(f, () => {
    for (const row of rows) {
      for (const b of bs) {
        const sw = Math.max(0.008, Math.min(0.018, b.gap * 0.36, b.w * 0.36));
        for (const sg of [-1, 1]) {
          const t0 = sg < 0 ? b.t - b.w / 2 - sw : b.t + b.w / 2 + 0.001;
          const t1 = sg < 0 ? b.t - b.w / 2 - 0.001 : b.t + b.w / 2 + sw;
          panel(f, face, t0, t1, row.y, row.y + row.h, col, 0.0035);
          for (const q of [0.3, 0.62]) panel(f, face, t0, t1, row.y + row.h * q, row.y + row.h * q + 0.005, stripe, 0.0048);
        }
      }
    }
  });
}

/** Round-topped haystack. */
function haystack(f: Frame, u: number, v: number, r = 0.04): void {
  detail(f, () => {
    f.cyl(f.b.s, u, 0.01, v, r, r * 0.9, HAY, 8, r * 0.95);
    cone(f, u, 0.01 + r * 0.9, v, r * 1.02, r * 0.8, shade(HAY, 0.9));
  });
}

/** Lit slit on every facet of a pyramid roof: the crown glows in a pattern instead of one blown-out face. */
function crownGlow(f: Frame, bot: Ring, tip: Ring, y0: number, y1: number, on: boolean, e = 0.16): void {
  if (!on) return;
  const n = bot.length;
  let cx = 0;
  let cz = 0;
  for (const p of bot) {
    cx += p[0] / n;
    cz += p[1] / n;
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = bot[i];
    const b1 = bot[j];
    const mx = (b0[0] + b1[0]) / 2;
    const mz = (b0[1] + b1[1]) / 2;
    const tx = (tip[i][0] + tip[j][0]) / 2;
    const tz = (tip[i][1] + tip[j][1]) / 2;
    const ex = b1[0] - b0[0];
    const ez = b1[1] - b0[1];
    const el = Math.hypot(ex, ez) || 1;
    const sx = tx - mx;
    const sy = y1 - y0;
    const sz = tz - mz;
    // facet normal = edge x slope, flipped to point away from the roof centre
    let nx = -ez * sy / el;
    let ny = ez * sx / el - ex * sz / el;
    let nz = ex * sy / el;
    if (nx * (mx - cx) + nz * (mz - cz) < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const nl = Math.hypot(nx, ny, nz) || 1;
    const off = (p: V3): V3 => [p[0] + (nx / nl) * 0.0085, p[1] + (ny / nl) * 0.0085, p[2] + (nz / nl) * 0.0085];
    const at = (s: number, w: number): V3 => off([mx + sx * s + (ex / el) * w, y0 + sy * s, mz + sz * s + (ez / el) * w]);
    const hw0 = el * 0.12;
    oquad(f, f.b.g, at(0.08, -hw0), at(0.08, hw0), at(0.66, hw0 * 0.25), at(0.66, -hw0 * 0.25), [nx, ny, nz], dayGlassTint(GLASS, COOL_LIT, true, 0.15), e);
  }
}

/** Wooden beer barrel standing on end. */
function keg(f: Frame, u: number, y: number, v: number, r = 0.016): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, r, 0.03, TIMBER_LIGHT, 6, r, shade(TIMBER_LIGHT, 1.15));
    f.cyl(f.b.m, u, y + 0.008, v, r * 1.14, 0.004, IRON, 6);
  });
}

/** Flat Dutch tricolour on a pole, facing the street. */
function flag(f: Frame, u: number, v: number, h = 0.16): void {
  detail(f, () => {
    f.box(f.b.m, u, 0.01, v, 0.005, h, 0.005, IRON_LIGHT);
    const w = 0.05;
    const x0 = u + 0.003;
    const hh = 0.012;
    const y = 0.01 + h - hh * 3;
    f.quad(f.b.s, [x0, y + hh * 2, v + 0.003], [x0 + w, y + hh * 2, v + 0.003], [x0 + w, y + hh * 3, v + 0.003], [x0, y + hh * 3, v + 0.003], RED_PAINT);
    f.quad(f.b.s, [x0, y + hh, v + 0.003], [x0 + w, y + hh, v + 0.003], [x0 + w, y + hh * 2, v + 0.003], [x0, y + hh * 2, v + 0.003], WHITE);
    f.quad(f.b.s, [x0, y, v + 0.003], [x0 + w, y, v + 0.003], [x0 + w, y + hh, v + 0.003], [x0, y + hh, v + 0.003], BLUE_PAINT);
  });
}

/** Residential or shop glazing laid on a wall; glows only when the lot is on. */
function glassPanel(f: Frame, face: Face, t0: number, t1: number, y0: number, y1: number, on: boolean, lit: RGB = WARM_LIT, out = 0.004, e = 0.52): void {
  panel(f, face, t0, t1, y0, y1, dayGlassTint(GLASS, lit, on, 0.15), out, on ? e : 0, f.b.g);
}

/** Steady neon-free sign board: gold-lit letters band (accent glow band, never a window). */
function signBoard(f: Frame, face: Face, t0: number, t1: number, y0: number, y1: number, col: RGB, on: boolean, glow = 2.6): void {
  detail(f, () => {
    panel(f, face, t0, t1, y0, y1, on ? shade(col, 1.12) : col, 0.006, on ? glow : 0, on ? f.b.e : f.b.s);
  });
}

/** Windmill sails in the plane v = const, facing the street (both faces drawn). */
function sails(f: Frame, u: number, y: number, v: number, len: number, ang: number, col: RGB): void {
  detail(f, () => {
    for (const k of [0, 1]) {
      const a = ang + (k * Math.PI) / 2;
      const du = Math.cos(a);
      const dy = Math.sin(a);
      const pu = -dy * 0.011;
      const py = du * 0.011;
      const p0: V3 = [u - du * len - pu, y - dy * len - py, v];
      const p1: V3 = [u + du * len - pu, y + dy * len - py, v];
      const p2: V3 = [u + du * len + pu, y + dy * len + py, v];
      const p3: V3 = [u - du * len + pu, y - dy * len + py, v];
      oquad(f, f.b.s, p0, p1, p2, p3, [0, 0, 1], col);
      oquad(f, f.b.s, p0, p1, p2, p3, [0, 0, -1], shade(col, 0.85));
    }
    f.box(f.b.s, u, y - 0.008, v - 0.004, 0.02, 0.016, 0.02, TIMBER_BROWN);
  });
}

function windmill(f: Frame, u: number, v: number, h: number, r: number, bodyCol: RGB, capCol: RGB, sail = 0.62): void {
  f.cyl(f.b.s, u, 0.01, v, r, h, bodyCol, 8, r * 0.62, shade(bodyCol, 1.1));
  f.cyl(f.b.s, u, 0.01 + h, v, r * 0.66, 0.012, shade(bodyCol, 0.9), 8);
  f.cyl(f.b.s, u, 0.022 + h, v, r * 0.6, 0.034, capCol, 8, 0.01, capCol);
  sails(f, u, 0.01 + h * 0.8, v + r * 0.74, h * sail, 0.62, WHITE);
}

/** Tilted cube on a corner (a cube whose body diagonal stands vertical); returns the apex height. */
function tiltedCube(f: Frame, cu: number, yBase: number, cv: number, s: number, wall: RGB, glass: RGB, on: boolean): number {
  const a = s / 2;
  const ex: V3 = [1 / Math.SQRT2, 0, -1 / Math.SQRT2];
  const ey: V3 = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const ez: V3 = [-1 / Math.sqrt(6), 2 / Math.sqrt(6), -1 / Math.sqrt(6)];
  // rotate so the (1,1,1) diagonal is "up": axes of the cube in the new frame
  const rot = (x: number, y: number, z: number): V3 => {
    const p: V3 = [x, y, z];
    const dot = (e: V3): number => p[0] * e[0] + p[1] * e[1] + p[2] * e[2];
    const e3: V3 = [ey[1] * ex[2] - ey[2] * ex[1], ey[2] * ex[0] - ey[0] * ex[2], ey[0] * ex[1] - ey[1] * ex[0]];
    void ez;
    return [dot(ex), dot(ey), dot(e3)];
  };
  const corner = (sx: number, sy: number, sz: number): V3 => {
    const r = rot(sx * a, sy * a, sz * a);
    return [cu + r[0], yBase + a * Math.sqrt(3) + r[1], cv + r[2]];
  };
  const c = (i: number, j: number, k: number): V3 => corner(i, j, k);
  const center: V3 = [cu, yBase + a * Math.sqrt(3), cv];
  const faceDefs: Array<[V3, V3, V3, V3]> = [
    [c(1, -1, -1), c(1, 1, -1), c(1, 1, 1), c(1, -1, 1)],
    [c(-1, -1, -1), c(-1, 1, -1), c(-1, 1, 1), c(-1, -1, 1)],
    [c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1)],
    [c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1)],
    [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)],
    [c(-1, -1, -1), c(1, -1, -1), c(1, 1, -1), c(-1, 1, -1)],
  ];
  faceDefs.forEach((q, i) => {
    const mid: V3 = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2, (q[0][2] + q[2][2]) / 2];
    const out: V3 = [mid[0] - center[0], mid[1] - center[1], mid[2] - center[2]];
    const tone = shade(wall, 0.82 + 0.1 * (i % 3) + (out[1] > 0 ? 0.14 : 0));
    oquad(f, f.b.s, q[0], q[1], q[2], q[3], out, tone);
    // a glazed window panel on the faces that look outwards and up (inset toward the face centre)
    if (out[1] > -0.2) {
      const ol = Math.hypot(out[0], out[1], out[2]) || 1;
      const w: V3[] = q.map((p): V3 => [mid[0] + (p[0] - mid[0]) * 0.55 + (out[0] / ol) * 0.006, mid[1] + (p[1] - mid[1]) * 0.55 + (out[1] / ol) * 0.006, mid[2] + (p[2] - mid[2]) * 0.55 + (out[2] / ol) * 0.006]);
      oquad(f, f.b.g, w[0], w[1], w[2], w[3], out, glass, on ? 0.5 : 0);
    }
  });
  return yBase + a * Math.sqrt(3) * 2;
}

/** Street furniture at the foot of a tower: bikes, kerb trees, lamp, and an optional tram. */
function towerStreet(lot: Lot, m: LotMetrics, kind: 0 | 1 | 2 | 3): void {
  if (m.boarded) return;
  const f = lot.f;
  const { hu, hv } = lot;
  const big = hu >= 0.9;
  plazaCorners(f, hu, hv, STONE, GRASS_DARK);
  const vF = hv - 0.045;
  if (kind === 0) bikeRow(f, -hu + 0.07, -hu * 0.1, vF, big ? 5 : 3, RED_PAINT, BLUE_PAINT);
  if (kind === 1) {
    tree(f, -hu + 0.08, vF, big ? 0.045 : 0.032, 0.05);
    bikeRow(f, hu * 0.1, hu - 0.07, vF, big ? 4 : 2, YELLOW_PAINT, GREEN_PAINT);
  }
  if (kind === 2) {
    // tram stopped at the kerb: white body, blue stripe, lit windows
    if (big) {
      const u = -hu * 0.2;
      f.box(f.b.s, u, 0.012, vF, 0.46, 0.05, 0.07, WHITE, { top: STONE });
      f.box(f.b.s, u, 0.026, vF + 0.0355, 0.46, 0.012, 0.002, BLUE_PAINT);
      for (let i = 0; i < 6; i++) {
        const gu = u - 0.2 + i * 0.08;
        f.box(f.b.g, gu, 0.04, vF + 0.0355, 0.05, 0.02, 0.003, dayGlassTint(GLASS, WARM_LIT, m.on, 0.15), { e: m.on ? 0.5 : 0 });
      }
    } else {
      bikeRow(f, -hu + 0.07, hu * 0.2, vF, 3, BLUE_PAINT, RED_PAINT);
    }
  }
  if (kind === 3) {
    flag(f, -hu + 0.06, vF, 0.2);
    flag(f, hu - 0.07, vF, 0.2);
  }
  lamp(f, hu * 0.02, 0.01, vF - 0.005, m.on, 0.13);
}


// ------------------------------------------------------------------ D1: LOW DENSITY (8)

// Amsterdam canal house: narrow brick body, bell gable (klokgevel) and hoist beam (hijsbalk). Loose homage, no single address.
function buildBellGableHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.5);
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = Math.min(m.w * 0.3, 0.46);
  const hd = Math.min(m.d * 0.38, 0.64);
  const b = body(f, m, hw, hd, 0.012, 0.15 * k, 3, BRICK, { top: STONE, cross: true });
  const vf = hd + 0.003;
  // the bell gable is the hero: a tall scrolled profile in white-capped brick
  const gh = (0.32 * k) / 0.88;
  const prof: Array<[number, number]> = [[0.98, 0.1], [0.8, 0.08], [0.64, 0.08], [0.58, 0.08], [0.66, 0.08], [0.76, 0.08], [0.72, 0.08], [0.6, 0.08], [0.44, 0.08], [0.26, 0.08], [0.12, 0.06]];
  const gableSteps = prof.map(([w, h]): [number, number] => [hw * w, gh * h]);
  const topG = gableStack(f, 0, vf, 0.07, b.top, gableSteps, m.wc(BRICK), m.wc(WHITE));
  gableCopingScrolls(f, 0, vf, 0.07, b.top, gableSteps, m.wc(WHITE));
  const rh = 0.1 * k;
  frontGableRoof(f, 0, hw - 0.006, -hd + 0.01, vf - 0.055, b.top, rh, m.wc(OXBLOOD), m.wc(BRICK), 4);
  if (!m.boarded) {
    hoist(f, 0, topG - 0.01, vf);
    door(f, b.fr, 0, 0.012, 0.05, 0.08, DOOR_COLS[Math.floor(lot.r(3200) * DOOR_COLS.length)], WHITE, true);
    brickStoop(f, 0, hd + 0.004, 0.095, 3, m.wc(BRICK), m.wc(STONE));
    litWindows(f, b.fr, b.rows, m.on, { mod: 5 });
    litWindows(f, b.rr, b.rows, m.on, { seed: 2, mod: 4 });
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 1);
    flowerBoxes(f, b.rr, b.rows[1], m.seed + 1, 2);
    glassPanel(f, b.fr, -0.026, 0.026, topG - gh * 0.55, topG - gh * 0.3, m.on);
    glassPanel(f, b.fr, -0.02, 0.02, topG - gh * 0.84, topG - gh * 0.66, m.on);
    // white string course under the gable
    panel(f, b.fr, -hw * 0.96, hw * 0.96, b.top - 0.012, b.top - 0.005, m.wc(WHITE), 0.0052);
    sideDormer(f, hw * 0.52, b.top + rh * 0.45, -hd * 0.15, 0.05, 0.036, m.wc(WHITE), m.wc(OXBLOOD), m.on);
    chimney(f, hw * 0.6, b.top + 0.05, -hd * 0.5, 0.07, BRICK);
    tree(f, -lot.hu + 0.09, lot.hv - 0.09, 0.04, 0.06);
    bike(f, lot.hu - 0.1, lot.hv - 0.06, true, RED_PAINT);
    bike(f, lot.hu - 0.18, lot.hv - 0.06, true, BLUE_PAINT);
    lamp(f, -hw - 0.05, 0.01, lot.hv - 0.06, m.on, 0.12);
  }
}

// Zaanse Schans style: green weatherboard house with gambrel roof, picket fence and (on larger lots) a windmill.
function buildZaanseGreenHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.5);
  // paved plot edge with a lawn inset, so the house stands out from the surrounding grass
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  lawn(f, -lot.hu + 0.1, -lot.hv + 0.1, lot.hu - 0.1, lot.hv - 0.12, GRASS_DARK);
  const hw = m.w * 0.27;
  const hd = m.d * 0.27;
  const cv = -m.d * 0.06;
  const b = body(f, m, hw, hd, 0.012, 0.12 * k, 2, ZAANS_GREEN, { cv, top: WHITE, masonry: false, cross: true, lit: AMBER_LIT });
  const hh = 0.11 * k;
  gambrelRoof(f, -hw, cv - hd, hw, cv + hd, b.top, hh, m.wc(PANTILE_DARK), m.wc(ZAANS_GREEN));
  if (!m.boarded) {
    door(f, b.fr, 0, 0.012, 0.05, 0.07, WHITE, WHITE);
    brickStoop(f, 0, cv + hd + 0.004, 0.08, 2, m.wc(BRICK), m.wc(STONE));
    litWindows(f, b.fr, b.rows, m.on, { tOff: 0, masonry: false, lit: AMBER_LIT, mod: 4 });
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 1);
    dormer(f, -hw * 0.35, b.top + 0.055 * k, cv + hd * 0.48, 0.05, 0.036, m.wc(WHITE), m.wc(PANTILE_DARK), m.on);
    glassPanel(f, b.fr, -0.02, 0.02, b.top + 0.03, b.top + 0.07, m.on);
    chimney(f, hw * 0.5, b.top + 0.04, cv - hd * 0.3, 0.06, BRICK);
    picket(f, -lot.hu + 0.05, lot.hu - 0.05, lot.hv - 0.05);
    bush(f, -hw - 0.06, 0.01, cv + hd, 0.03, GRASS_DARK);
  }
  // the windmill always shows: tall and broad on big lots, a compact one on single lots
  if (lot.hu >= 0.9) {
    windmill(f, lot.hu * 0.74, -lot.hv * 0.55, 0.36, 0.09, WHITE, TIMBER_BROWN, 0.47);
    poplar(f, -lot.hu * 0.6, -lot.hv * 0.6, 0.24);
  } else {
    windmill(f, lot.hu * 0.7, -lot.hv * 0.7, 0.22, 0.05, WHITE, TIMBER_BROWN, 0.4);
  }
}

// Frisian stelp farm (kop-hals-romp): giant red-tile hip roof over the barn, brick house at the front.
function buildFrisianFarmhouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.35);
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.4;
  const hb = m.d * 0.26;
  const cvb = -m.d * 0.08;
  const yw = 0.012 + 0.075 * k;
  f.rbox(f.b.s, -hw, cvb - hb, hw, cvb + hb, 0.012, 0.075 * k, m.wc(BRICK_PALE), { top: m.wc(BRICK_PALE) });
  // the barn: one big dark-tile hip roof, with a front gable (kop) breaking the eave line
  f.hip(f.b.s, 0, yw, cvb, hw * 2 + 0.03, hb * 2 + 0.03, 0.15 * k, m.wc(PANTILE_DARK));
  f.box(f.b.s, 0, yw + 0.15 * k - 0.004, cvb, hw * 1.2, 0.01, 0.014, m.wc(THATCH_RIDGE));
  triPrism(f, -hw * 0.4, hw * 0.3, yw, 0.075 * k, cvb + hb - 0.05, cvb + hb + 0.012, m.wc(BRICK_PALE));
  // brick farmhouse head in front of the barn with its own bright-tile gable
  const hh = hw * 0.5;
  const dh = m.d * 0.17;
  const cvh = lot.hv * 0.46;
  const b = body(f, m, hh, dh, 0.012, 0.13 * k, 2, BRICK, { cu: hw * 0.4, cv: cvh, top: STONE });
  frontGableRoof(f, hw * 0.4, hh + 0.01, cvh - dh, cvh + dh - 0.02, b.top, 0.1 * k, m.wc(PANTILE), m.wc(BRICK), 4);
  if (!m.boarded) {
    const barn: Face = { side: 0, plane: cvb + hb, half: hw };
    panel(f, barn, -hw * 0.7, -hw * 0.1, 0.012, 0.012 + 0.06 * k, TIMBER_BROWN, 0.004);
    panel(f, barn, -hw * 0.43, -hw * 0.37, 0.012, 0.012 + 0.06 * k, shade(TIMBER_BROWN, 1.3), 0.007);
    glassPanel(f, { side: 0, plane: cvb + hb + 0.012, half: hw }, -hw * 0.4 - 0.03, -hw * 0.4 + 0.03, yw + 0.012, yw + 0.012 + 0.03 * k, m.on, WARM_LIT, 0.003);
    door(f, b.fr, hw * 0.4, 0.012, 0.045, 0.06, DOOR_COLS[1], WHITE);
    brickStoop(f, hw * 0.4, cvh + dh + 0.004, 0.075, 2, m.wc(BRICK), m.wc(STONE));
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 1);
    sideDormer(f, hw * 0.4 + hh * 0.55, b.top + 0.042 * k, cvh, 0.05, 0.036, m.wc(WHITE), m.wc(PANTILE), m.on);
    litWindows(f, b.fr, b.rows, m.on, { tOff: hw * 0.4, mod: 6 });
    litWindows(f, b.rr, b.rows, m.on, { tOff: -cvh, mod: 6, seed: 1 });
    detail(f, () => {
      for (let i = 0; i < 3; i++) f.hcylU(f.b.s, -hw + 0.02, -hw + 0.1, lot.hv * 0.3 + i * 0.05 - 0.05, 0.026, 0.016, THATCH, 6);
    });
    haystack(f, -hw * 0.8, -lot.hv + 0.13, 0.045);
    haystack(f, -hw * 0.55, -lot.hv + 0.09, 0.035);
    poplar(f, -hw * 0.9, lot.hv * 0.7, 0.22);
    poplar(f, hw * 0.95, -lot.hv * 0.7, 0.22);
    lawn(f, -hw, lot.hv * 0.55, -hw * 0.1, lot.hv - 0.05, GRASS);
    water(f, hw * 0.1, -lot.hv + 0.05, hw * 0.8, -lot.hv + 0.17);
  }
}

// Delft: wide brick house, crow-step (trap) gable, striped shutters and a blue tile panel. Loose homage.
function buildDelftStepGableHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.5);
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = Math.min(m.w * 0.4, 0.62);
  const hd = Math.min(m.d * 0.32, 0.58);
  const b = body(f, m, hw, hd, 0.012, 0.13 * k, 3, BRICK_BROWN, { top: WHITE });
  // grey slate roof (the bell-gable house keeps dark tile), with the crow-step gable stepping up to face the street
  frontGableRoof(f, 0, hw - 0.006, -hd + 0.01, hd - 0.01, b.top, 0.08 * k, m.wc(SLATE), m.wc(BRICK_BROWN), 5);
  const steps: Array<[number, number]> = [];
  const n = 7;
  for (let i = 0; i < n; i++) steps.push([hw * (1 - i / n) - 0.002, (0.2 * k) / n]);
  const topG = gableStack(f, 0, hd + 0.003, 0.05, b.top, steps, m.wc(BRICK_BROWN), m.wc(WHITE));
  gableCopingScrolls(f, 0, hd + 0.003, 0.05, b.top, steps, m.wc(WHITE));
  if (!m.boarded) {
    hoist(f, 0, topG - 0.01, hd + 0.003);
    stripedShutters(f, b.fr, b.rows, GREEN_PAINT);
    door(f, b.fr, 0, 0.012, 0.05, 0.075, DELFT_BLUE, WHITE, true);
    brickStoop(f, 0, hd + 0.004, 0.095, 3, m.wc(BRICK_BROWN), m.wc(STONE));
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 2);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      panel(f, b.fr, -0.03 + i * 0.02, -0.011 + i * 0.02, 0.095 + j * 0.02, 0.114 + j * 0.02, (i + j) % 2 === 0 ? DELFT_BLUE : WHITE, 0.005);
    }
    litWindows(f, b.fr, b.rows, m.on, { mod: 3 });
    litWindows(f, b.rr, b.rows, m.on, { mod: 4, seed: 1 });
    glassPanel(f, b.fr, -0.02, 0.02, b.top + 0.04 * k, b.top + 0.075 * k, m.on);
    tree(f, lot.hu - 0.08, lot.hv - 0.08, 0.035, 0.05);
    bike(f, -lot.hu + 0.1, lot.hv - 0.06, true, YELLOW_PAINT);
    chimney(f, -hw * 0.6, b.top + 0.04, -hd * 0.4, 0.07, BRICK);
  }
}

// Alkmaar/Gouda style cheese weigh-house: arcaded brick hall, step gable, belfry spire and cheese sleds.
function buildCheeseWeighHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.3);
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.42;
  const hd = m.d * 0.28;
  const cv = -m.d * 0.1;
  const b = body(f, m, hw, hd, 0.012, 0.11 * k, 2, BRICK, { cv, top: STONE });
  frontGableRoof(f, 0, hw - 0.006, cv - hd + 0.01, cv + hd - 0.05, b.top, 0.09 * k, m.wc(PANTILE_DARK), m.wc(BRICK));
  const steps: Array<[number, number]> = [[hw * 0.5, 0.035], [hw * 0.4, 0.03], [hw * 0.3, 0.03], [hw * 0.2, 0.03]];
  const scaledSteps = steps.map(([w, h]): [number, number] => [w, h * k]);
  const topG = gableStack(f, 0, cv + hd + 0.003, 0.05, b.top, scaledSteps, m.wc(BRICK), m.wc(WHITE));
  gableCopingScrolls(f, 0, cv + hd + 0.003, 0.05, b.top, scaledSteps, m.wc(WHITE));
  // belfry tower at the back with clock and copper spire
  const tw = Math.min(0.09, hw * 0.28);
  const ty = b.top;
  f.box(f.b.s, hw * 0.45, ty, cv - hd * 0.35, tw * 2, 0.11 * k, tw * 2, m.wc(BRICK), { top: WHITE });
  f.hip(f.b.s, hw * 0.45, ty + 0.11 * k, cv - hd * 0.35, tw * 2 + 0.02, tw * 2 + 0.02, 0.11 * k, m.wc(VERDIGRIS));
  if (!m.boarded) {
    hoist(f, 0, topG - 0.01, cv + hd + 0.003);
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 2);
    const tf: Face = { side: 0, plane: cv - hd * 0.35 + tw, half: tw };
    signBoard(f, tf, hw * 0.45 - tw * 0.45, hw * 0.45 + tw * 0.45, ty + 0.04 * k, ty + 0.09 * k, YELLOW_PAINT, m.on, 2.6);
    for (const t of [-0.5, 0, 0.5]) door(f, b.fr, t * hw * 1.2, 0.012, 0.05, 0.065 * k, shade(BRICK_DARK, 0.9), WHITE, true);
    awningStripes(f, b.fr, -hw * 0.9, -hw * 0.2, 0.09 * k, RED_PAINT, WHITE, 4, 0.05);
    for (let i = 0; i < 2; i++) {
      const u = -hw * 0.6 + i * hw * 0.8;
      f.box(f.b.s, u, 0.012, lot.hv - 0.1, 0.12, 0.008, 0.05, TIMBER_BROWN);
      cheeses(f, u - 0.02, 0.02, lot.hv - 0.1, 4);
      cheeses(f, u + 0.03, 0.02, lot.hv - 0.1, 3);
    }
    lamp(f, hw + 0.03, 0.01, lot.hv - 0.06, m.on, 0.12);
  }
}

// Bruin cafe: dark timber frontage, glowing windows, corner entrance, terrace with parasols and barrels.
function buildBrownCafe(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.3);
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = m.w * 0.36;
  const hd = m.d * 0.3;
  const cv = -m.d * 0.08;
  const gh = 0.085;
  f.rbox(f.b.s, -hw, cv - hd, hw, cv + hd, 0.012, gh, m.wc(TIMBER_BROWN), { top: m.wc(TIMBER_BROWN) });
  const wallH = 0.16 * k;
  const b = body(f, m, hw - 0.004, hd - 0.004, 0.012 + gh, wallH, 3, BRICK_CAFE, { cv, top: WHITE });
  const rh = 0.08 * k;
  sideGableRoof(f, -hw - 0.012, hw + 0.012, cv - hd - 0.012, cv + hd + 0.012, b.top, rh, m.wc(OXBLOOD), m.wc(BRICK_CAFE), 4);
  const front: Face = { side: 0, plane: cv + hd, half: hw };
  const rgt: Face = { side: 1, plane: hw, half: hd };
  // round corner turret with the entrance beside it
  const tr = Math.min(0.055, hd * 0.2);
  const tcx = hw - tr * 0.5;
  const tcz = cv + hd - tr * 0.5;
  f.cyl(f.b.s, tcx, 0.012, tcz, tr, gh + wallH + 0.004, m.wc(BRICK_CAFE), 12, tr, m.wc(WHITE));
  f.cyl(f.b.s, tcx, 0.012 + gh + wallH + 0.004, tcz, tr * 1.18, 0.012, m.wc(WHITE), 12);
  f.cyl(f.b.s, tcx, 0.03 + gh + wallH, tcz, tr * 1.1, 0.07 * k, m.wc(OXBLOOD), 12, 0.008, m.wc(OXBLOOD));
  if (!m.boarded) {
    for (let i = 0; i < 2; i++) glassPanel(f, front, -hw * 0.85 + i * hw * 0.55, -hw * 0.45 + i * hw * 0.55, 0.03, 0.09, m.on, AMBER_LIT, 0.004, 0.6);
    door(f, front, hw * 0.4, 0.012, 0.055, 0.075, TIMBER_BROWN, WHITE, true);
    brickStoop(f, hw * 0.4, cv + hd + 0.004, 0.085, 2, m.wc(BRICK_CAFE), m.wc(STONE));
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 2);
    glassPanel(f, rgt, -cv - hd * 0.7, -cv + hd * 0.2, 0.03, 0.09, m.on, AMBER_LIT, 0.004, 0.6);
    {
      // lit window on the turret, laid tangent to its diagonal
      const dx = Math.SQRT1_2;
      const px = tcx + dx * (tr + 0.004);
      const pz = tcz + dx * (tr + 0.004);
      const o: V3 = [dx, 0, dx];
      const wy0 = 0.03;
      const wy1 = 0.09;
      oquad(f, f.b.g, [px - dx * 0.02, wy0, pz + dx * 0.02], [px + dx * 0.02, wy0, pz - dx * 0.02], [px + dx * 0.02, wy1, pz - dx * 0.02], [px - dx * 0.02, wy1, pz + dx * 0.02], o, dayGlassTint(GLASS, AMBER_LIT, m.on, 0.15), m.on ? 0.6 : 0);
    }
    litWindows(f, b.fr, b.rows, m.on, { lit: AMBER_LIT, mod: 3, tOff: 0 });
    litWindows(f, b.rr, b.rows, m.on, { lit: AMBER_LIT, mod: 3, seed: 1, tOff: -cv });
    for (const t of [-0.55, -0.1]) {
      const dv = cv + hd * 0.5;
      dormer(f, t * hw, slopeY(b.top, rh, cv, hd + 0.012, dv), dv, 0.06 * k, 0.04 * k, m.wc(BRICK_CAFE), m.wc(OXBLOOD), m.on, AMBER_LIT);
    }
    awningStripes(f, front, -hw * 0.9, hw * 0.25, 0.1, GREEN_PAINT, shade(GREEN_PAINT, 0.8), 6, 0.05);
    signBoard(f, front, -hw * 0.6, hw * 0.1, 0.108, 0.128, GREEN_PAINT, m.on, 3.0);
    bladeSign(f, rgt, -cv + hd * 0.8, 0.12, 0.04, AMBER_LIT, m.on, 0.04);
    // pavement terrace on a low timber deck with parasols
    f.rbox(f.b.s, -hw * 0.8, lot.hv - 0.15, hw * 0.55, lot.hv - 0.03, 0.01, 0.006, TIMBER_LIGHT);
    for (let i = 0; i < 3; i++) {
      const u = -hw * 0.6 + i * hw * 0.5;
      detail(f, () => f.box(f.b.s, u, 0.016, lot.hv - 0.09, 0.03, 0.026, 0.03, shade(TIMBER_LIGHT, 0.85)));
      parasol(f, u, 0.042, lot.hv - 0.09, i === 1 ? YELLOW_PAINT : RED_PAINT, 0.05);
    }
    keg(f, hw + 0.03, 0.01, lot.hv - 0.07);
    keg(f, hw + 0.03, 0.01, lot.hv - 0.11);
    bike(f, -hw + 0.02, lot.hv - 0.025, true, BLUE_PAINT);
  }
}

// Amsterdam School rowhouse (Spaarndammerbuurt idiom): dark brick, round bay, wavy cornice and a needle stair tower.
function buildAmsterdamSchoolRow(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.35);
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.4;
  const hd = m.d * 0.3;
  const H = 0.2 * k;
  const b = body(f, m, hw, hd, 0.012, H, 4, BRICK_WARM, { top: YELLOW_BRICK, trim: YELLOW_BRICK });
  // dark glazed-tile roof, expressive brick bay and a round brick tower
  sideGableRoof(f, -hw - 0.015, hw + 0.015, -hd - 0.015, hd + 0.015, b.top, 0.07 * k, m.wc(CHARCOAL), m.wc(BRICK_WARM), 5);
  const rb = Math.min(0.07, hw * 0.22);
  f.cyl(f.b.s, -hw * 0.55, 0.012, hd - rb * 0.3, rb, H + 0.02, m.wc(BRICK_WARM), 10, rb, m.wc(YELLOW_BRICK));
  f.cyl(f.b.s, -hw * 0.55, 0.012 + H + 0.02, hd - rb * 0.3, rb * 1.12, 0.012, m.wc(YELLOW_BRICK), 10);
  f.cyl(f.b.s, -hw * 0.55, 0.012 + H * 0.5, hd - rb * 0.3, rb * 1.05, 0.01, m.wc(YELLOW_BRICK), 10);
  const tw = Math.min(0.06, hw * 0.16);
  const tcz = hd - tw - 0.01;
  f.cyl(f.b.s, hw * 0.62, b.top, tcz, tw * 1.05, 0.09 * k, m.wc(BRICK_WARM), 10, tw * 1.05, m.wc(YELLOW_BRICK));
  f.cyl(f.b.s, hw * 0.62, b.top + 0.09 * k, tcz, tw * 1.25, 0.012, m.wc(YELLOW_BRICK), 10);
  f.cyl(f.b.s, hw * 0.62, b.top + 0.102 * k, tcz, tw * 1.2, 0.1 * k, m.wc(VERDIGRIS), 10, 0.006, m.wc(VERDIGRIS));
  emitSpireBeacon(f, hw * 0.62, tcz, b.top + 0.202 * k, 0.004, 0.03, m.on, YELLOW_PAINT);
  detail(f, () => {
    for (let i = 0; i < 9; i++) {
      const u = -hw + 0.03 + (i * (hw * 2 - 0.06)) / 8;
      f.box(f.b.s, u, b.top, hd - 0.01, hw * 0.2, 0.012 + 0.012 * (i % 2), 0.02, m.wc(YELLOW_BRICK));
    }
  });
  if (!m.boarded) {
    door(f, b.fr, hw * 0.1, 0.012, 0.05, 0.075, DOOR_COLS[2], YELLOW_BRICK, true);
    door(f, b.fr, hw * 0.3, 0.012, 0.04, 0.06, DOOR_COLS[0], YELLOW_BRICK);
    brickStoop(f, hw * 0.1, hd + 0.004, 0.085, 2, m.wc(BRICK_WARM), m.wc(STONE));
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 2);
    litWindows(f, b.fr, b.rows, m.on, { mod: 4, lit: AMBER_LIT });
    litWindows(f, b.rr, b.rows, m.on, { mod: 4, seed: 1, lit: AMBER_LIT });
    for (const t of [-0.15, 0.3]) {
      const dv = hd * 0.5;
      dormer(f, t * hw, slopeY(b.top, 0.07 * k, 0, hd + 0.015, dv), dv, 0.06 * k, 0.04 * k, m.wc(YELLOW_BRICK), m.wc(CHARCOAL), m.on, AMBER_LIT);
    }
    bike(f, -hw * 0.1, lot.hv - 0.05, true, GREEN_PAINT);
    lamp(f, hw + 0.04, 0.01, lot.hv - 0.06, m.on, 0.13);
  }
}

// Wassenaar thatched villa: low white walls under a deep hipped thatch roof with eyebrow dormers, hedges and a pond.
function buildWassenaarThatchedVilla(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = Math.min(m.heightScale, 1.35);
  ground(f, lot.hu, lot.hv, GRASS);
  const hw = m.w * 0.36;
  const hd = m.d * 0.28;
  const cv = -m.d * 0.04;
  // taller white wall mass under a lower, darker thatch roof
  const b = body(f, m, hw, hd, 0.012, 0.21 * k, 3, WHITE, { cv, top: BRICK, trim: TIMBER_GREEN, lit: AMBER_LIT });
  const rh = 0.1 * k;
  f.hip(f.b.s, 0, b.top, cv, hw * 2 + 0.07, hd * 2 + 0.07, rh, m.wc(THATCH_DARK));
  f.box(f.b.s, 0, b.top + rh - 0.004, cv, hw * 0.9, 0.016, 0.02, m.wc(THATCH_RIDGE));
  if (!m.boarded) {
    for (const t of [-0.5, 0.45]) {
      detail(f, () => {
        const u = t * hw;
        f.barrelU(f.b.s, u - 0.045, u + 0.045, cv + hd * 0.5 + 0.01, cv + hd * 0.5 + 0.075, b.top + rh * 0.3, 0.03, m.wc(THATCH_DARK), 6);
      });
      glassPanel(f, { side: 0, plane: cv + hd * 0.5 + 0.076, half: hw }, t * hw - 0.028, t * hw + 0.028, b.top + rh * 0.3, b.top + rh * 0.3 + 0.026, m.on, WARM_LIT, 0.002);
    }
    door(f, b.fr, 0, 0.012, 0.05, 0.07, TIMBER_GREEN, WHITE, true);
    litWindows(f, b.fr, b.rows, m.on, { lit: AMBER_LIT, mod: 5 });
    litWindows(f, b.rr, b.rows, m.on, { lit: AMBER_LIT, mod: 4, seed: 1, tOff: -cv });
    chimney(f, hw * 0.55, b.top + rh * 0.4, cv - hd * 0.1, 0.12 * k, BRICK, CLAY_POT, 0.06);
    hedge(f, -lot.hu + 0.04, lot.hv - 0.06, -0.08, lot.hv - 0.04);
    hedge(f, 0.08, lot.hv - 0.06, lot.hu - 0.04, lot.hv - 0.04);
    water(f, hw * 0.35, -lot.hv + 0.04, lot.hu - 0.07, -lot.hv + 0.15);
    tree(f, -lot.hu + 0.09, -lot.hv + 0.1, 0.05, 0.07);
    tree(f, lot.hu - 0.08, lot.hv - 0.12, 0.04, 0.06);
  }
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (11)

// Het Schip (Amsterdam School, Spaarndammerbuurt): ship-shaped dark brick block with a rounded prow and needle tower.
function buildHetSchipBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hd = m.d * 0.25;
  const half = m.w * 0.46;
  const hb = half - hd;
  const H = 0.24 * k;
  const b = body(f, m, hb, hd, 0.012, H, 5, BRICK_WARM, { top: YELLOW_BRICK, trim: YELLOW_BRICK });
  const rh = 0.07 * k;
  sideGableRoof(f, -hb - 0.015, hb + 0.015, -hd - 0.015, hd + 0.015, b.top, rh, m.wc(PANTILE_DARK), m.wc(BRICK_WARM), 4);
  // rounded prow with cream string courses and a conical tile roof
  f.cyl(f.b.s, hb, 0.012, 0, hd, H + 0.012, m.wc(BRICK_WARM), 12, hd, m.wc(YELLOW_BRICK));
  for (let i = 1; i <= 3; i++) f.cyl(f.b.s, hb, 0.012 + (H * i) / 4, 0, hd + 0.006, 0.012, m.wc(YELLOW_BRICK), 12);
  f.cyl(f.b.s, hb, b.top + 0.002, 0, hd + 0.014, 0.05 * k, m.wc(PANTILE_DARK), 12, 0.012, m.wc(PANTILE_DARK));
  // the tower: slim brick shaft with a spire and a steel star
  const tw = 0.055;
  const tu = -hb * 0.7;
  f.box(f.b.s, tu, b.top, 0, tw * 2, 0.1 * k, tw * 2, m.wc(BRICK_WARM), { top: YELLOW_BRICK });
  f.hip(f.b.s, tu, b.top + 0.1 * k, 0, tw * 2 + 0.016, tw * 2 + 0.016, 0.09 * k, m.wc(VERDIGRIS));
  // two chimneys on the long roof
  chimney(f, hb * 0.1, b.top + rh * 0.25, -hd * 0.45, 0.06 * k, BRICK_WARM);
  chimney(f, hb * 0.5, b.top + rh * 0.25, -hd * 0.45, 0.06 * k, BRICK_WARM);
  if (!m.boarded) {
    detail(f, () => {
      for (const a of [0, Math.PI / 2]) f.box(f.b.m, tu, b.top + 0.2 * k, 0, 0.05, 0.004, 0.004, YELLOW_PAINT, { rotY: a });
      for (let i = 0; i < 7; i++) f.box(f.b.s, -hb + 0.05 + (i * (hb * 2 - 0.1)) / 6, 0.012, hd + 0.008, 0.014, H * 0.8, 0.012, m.wc(BRICK_PALE));
    });
    // dormers along the street slope of the roof
    const hs = hd + 0.015;
    for (const t of [-0.3, 0.1, 0.45]) {
      const dv = hd * 0.55;
      dormer(f, t * hb, slopeY(b.top, rh, 0, hs, dv), dv, 0.06 * k, 0.04 * k, m.wc(YELLOW_BRICK), m.wc(PANTILE_DARK), m.on);
    }
    litWindows(f, b.fr, b.rows, m.on, { mod: 5 });
    door(f, b.fr, hb * 0.2, 0.012, 0.055, 0.08, DOOR_COLS[3], YELLOW_BRICK, true);
    bike(f, -hb * 0.5, lot.hv - 0.05, true, RED_PAINT);
    flag(f, hb * 0.9, lot.hv - 0.05, 0.2);
  }
}

// Kiefhoek (Rotterdam, J.J.P. Oud): two long white functionalist rows, flat slab roofs, primary-colour doors.
function buildKiefhoekRow(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = m.w * 0.46;
  const hd = m.d * 0.16;
  const H = 0.27 * k;
  const rows: Array<[number, number]> = [[m.d * 0.3, 0], [-m.d * 0.3, 7]];
  rows.forEach(([cv, sd], ri) => {
    const b = body(f, m, hw, hd, 0.012, H, 3, WHITE, { cv, top: STONE, masonry: false, trim: CONCRETE_DARK, seed: sd });
    f.rbox(f.b.s, -hw - 0.008, cv - hd - 0.008, hw + 0.008, cv + hd + 0.008, b.top, 0.012, m.wc(CONCRETE));
    if (!m.boarded) {
      const n = Math.max(3, Math.round((hw * 2) / 0.13));
      for (let i = 0; i < n; i++) {
        const u = -hw + ((i + 0.5) * hw * 2) / n;
        const c = [RED_PAINT, BLUE_PAINT, YELLOW_PAINT, GREEN_PAINT][(i + ri) % 4];
        door(f, { side: 0, plane: cv + hd, half: hw }, u, 0.012, 0.03, 0.065, c, WHITE);
        panel(f, { side: 0, plane: cv + hd, half: hw }, u + hw / n - 0.003, u + hw / n + 0.003, 0.012, H, CONCRETE_DARK, 0.002);
        detail(f, () => {
          f.box(f.b.s, u, 0.082, cv + hd + 0.014, 0.05, 0.008, 0.024, m.wc(WHITE));
        });
      }
      if (ri === 0) flowerBoxes(f, b.fr, b.rows[1], m.seed, 2);
      chimney(f, -hw * 0.6, b.top + 0.012, cv, 0.04, WHITE);
    }
  });
  if (!m.boarded) {
    lamp(f, 0, 0.01, 0, m.on, 0.2, IRON);
    tree(f, -hw + 0.05, 0, 0.032, 0.05);
    bikeRow(f, hw * 0.2, hw * 0.8, 0.0, 3, BLUE_PAINT, YELLOW_PAINT);
    // corner shop with a curved yellow canopy at the street end
    f.rbox(f.b.s, hw - 0.12, lot.hv - 0.09, hw, lot.hv - 0.03, 0.012, 0.07, m.wc(YELLOW_PAINT), { top: WHITE });
    glassPanel(f, { side: 0, plane: lot.hv - 0.03, half: hw }, hw - 0.1, hw - 0.02, 0.03, 0.065, m.on);
  }
}

// Kubuswoningen (Rotterdam, Piet Blom): cubes tilted onto a corner, each on a concrete stalk.
function buildCubeHouses(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  ground(f, lot.hu, lot.hv, STONE);
  const s = Math.min(0.32, Math.max(0.18, m.w * 0.18));
  const stalk = m.heightScale > 1.3 ? 0.12 : 0.06;
  const spots: Array<[number, number]> =
    lot.hu >= 0.9 ? [[-0.55, -0.4], [0.0, -0.45], [0.55, -0.4], [-0.3, 0.3], [0.35, 0.3]] : [[-0.25, -0.3], [0.25, -0.3], [0, 0.3]];
  spots.forEach(([a, b], i) => {
    const R = s * 0.74;
    const u = (a / 0.6) * (lot.hu - 0.03 - R);
    const v = (b / 0.6) * (lot.hv - 0.03 - R);
    f.cyl(f.b.s, u, 0.01, v, s * 0.17, stalk, m.wc(CONCRETE), 6, s * 0.14, m.wc(CONCRETE_DARK));
    detail(f, () => {
      f.box(f.b.s, u, 0.01 + stalk * 0.5, v, s * 0.42, 0.012, s * 0.42, m.wc(CONCRETE_DARK), { top: m.wc(STONE) });
    });
    tiltedCube(f, u, 0.01 + stalk, v, s, m.wc(i % 2 === 0 ? YELLOW_PAINT : rgb('#e3a53a')), BLUE_GLASS, m.on);
  });
  if (!m.boarded) {
    bikeRow(f, -lot.hu + 0.06, -lot.hu * 0.2, lot.hv - 0.05, 3, RED_PAINT, BLUE_PAINT);
    tree(f, lot.hu - 0.09, lot.hv - 0.09, 0.04, 0.05);
    lamp(f, 0, 0.01, lot.hv - 0.06, m.on, 0.12);
  }
}

// Silodam (Amsterdam, MVRDV): a stacked patchwork of differently coloured and clad housing boxes on a harbour pier.
function buildSilodamStack(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, rgb('#a58a68'));
  water(f, -lot.hu + 0.03, -lot.hv + 0.03, lot.hu - 0.03, -lot.hv + 0.14);
  const cols = [rgb('#d0463a'), rgb('#e4b236'), rgb('#3f8f84'), rgb('#4f6fb0'), rgb('#9a6a45'), rgb('#6aa05a'), rgb('#d27a3a'), rgb('#9b9ea6')];
  const n = 4;
  const hwAll = m.w * 0.46;
  const cw = (hwAll * 2) / n;
  const hd = m.d * 0.26;
  const h1 = 0.16 * k;
  for (let i = 0; i < n; i++) {
    const cu = -hwAll + cw * (i + 0.5);
    const jut = (i % 2 === 0 ? 0.02 : -0.012) * Math.min(k, 1.3);
    const c1 = cols[Math.floor(lot.r(3210 + i) * 8)];
    const b1 = body(f, m, cw / 2 - 0.008, hd + jut, 0.012, h1, 2, c1, { cu, cv: 0.02, top: WHITE, seed: i, masonry: false, trim: WHITE });
    const c2 = cols[(Math.floor(lot.r(3216 + i) * 8) + 3) % 8];
    const lift = i === 2 ? 0.035 : 0;
    const b2 = body(f, m, cw / 2 - 0.008 - 0.004 * i, hd - 0.012 + lift, b1.top, h1 * (i === 1 ? 0.62 : 1), 2, c2, { cu: cu + 0.006, cv: 0.02 + (i === 2 ? 0.03 : 0), top: STONE, seed: 10 + i, masonry: false, trim: WHITE });
    if (!m.boarded) detail(f, () => {
      const zv = 0.02 + (i === 2 ? 0.03 : 0) + hd - 0.012 + lift;
      f.box(f.b.s, cu + 0.006, b1.top + 0.02, zv + 0.012, cw * 0.56, 0.014, 0.012, GRASS_DARK);
      f.box(f.b.s, cu + 0.006, b1.top + 0.034, zv + 0.012, cw * 0.34, 0.008, 0.008, i % 2 === 0 ? RED_PAINT : YELLOW_PAINT);
    });
    if (i === 0) chimney(f, cu, b2.top, 0.02, 0.04, WHITE);
  }
  if (!m.boarded) {
    detail(f, () => {
      for (let i = 0; i < 8; i++) f.box(f.b.m, -hwAll + 0.03 + (i * (hwAll * 2 - 0.06)) / 7, 0.01, lot.hv - 0.06, 0.007, 0.03, 0.007, IRON_LIGHT);
      f.box(f.b.m, 0, 0.038, lot.hv - 0.06, hwAll * 2 - 0.05, 0.005, 0.005, IRON_LIGHT);
      // moored boat
      f.box(f.b.s, lot.hu * 0.4, 0.0145, -lot.hv + 0.085, 0.2, 0.02, 0.05, WHITE, { top: STONE });
      f.box(f.b.s, lot.hu * 0.4 - 0.02, 0.0345, -lot.hv + 0.085, 0.07, 0.025, 0.035, BLUE_PAINT, { top: WHITE });
    });
    bike(f, -hwAll * 0.4, lot.hv - 0.1, true, GREEN_PAINT);
  }
}

// Haarlem hofje: almshouse cottages around a walled garden court, with a gatehouse.
function buildHaarlemHofje(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.45;
  const hd = m.d * 0.43;
  const wing = Math.max(0.1, hw * 0.28);
  const H = 0.2 * k;
  lawn(f, -hw + wing * 2, -hd + wing * 2, hw - wing * 2, hd - wing * 2 - 0.02);
  const wings: Array<[number, number, number, number, number]> = [
    [-hw + wing, 0, wing, hd, 1],
    [hw - wing, 0, wing, hd, 2],
    [0, -hd + wing, hw - wing * 2, wing, 3],
  ];
  for (const [cu, cv, ww, wd, sd] of wings) {
    const b = body(f, m, ww, wd, 0.012, H, 2, BRICK, { cu, cv, top: WHITE, seed: sd });
    if (sd === 3) sideGableRoof(f, cu - ww - 0.012, cu + ww + 0.012, cv - wd - 0.012, cv + wd + 0.012, b.top, 0.06 * k, m.wc(PANTILE), m.wc(BRICK));
    else {
      sideGableRoof(f, cu - ww - 0.012, cu + ww + 0.012, cv - wd - 0.012, cv + wd + 0.012, b.top, 0.06 * k, m.wc(PANTILE), m.wc(BRICK));
    }
  }
  // gatehouse range at the front with an arched opening
  for (const s of [-1, 1]) {
    const ww = Math.max(0.05, (hw - wing * 2 + 0.0) * 0.5 - 0.035);
    const b = body(f, m, ww, wing, 0.012, H, 2, BRICK, { cu: s * (0.08 + ww), cv: hd - wing, top: WHITE, seed: 5 + s });
    sideGableRoof(f, s * (0.08 + ww) - ww - 0.01, s * (0.08 + ww) + ww + 0.01, hd - wing * 2 - 0.01, hd + 0.01, b.top, 0.05 * k, m.wc(PANTILE), m.wc(BRICK));
  }
  f.box(f.b.s, 0, 0.012 + H * 0.78, hd - wing, 0.16, H * 0.3, wing * 2, m.wc(BRICK), { top: WHITE });
  triPrism(f, 0, 0.1, 0.012 + H * 1.08, 0.06 * k, hd - wing * 2 + 0.008, hd + 0.008, m.wc(WHITE));
  if (!m.boarded) {
    for (const b of wings.map(([cu, cv, ww, wd, sd]) => ({ cu, cv, ww, wd, sd }))) {
      if (b.sd === 1) dormer(f, b.cu, 0.012 + H + 0.02 * k, b.cv + b.wd * 0.4, 0.05, 0.034, m.wc(WHITE), m.wc(PANTILE), m.on);
    }
    detail(f, () => {
      f.cyl(f.b.s, 0, 0.0135, 0, 0.022, 0.025, STONE, 8, 0.02, shade(STONE, 1.1));
      f.cyl(f.b.s, 0, 0.0385, 0, 0.026, 0.008, THATCH_RIDGE, 8, 0.004);
      for (const [a, b] of [[-0.3, -0.25], [0.3, -0.25], [-0.3, 0.15], [0.3, 0.15]]) f.box(f.b.s, a * hw, 0.0135, b * hd, 0.04, 0.02, 0.04, GRASS_DARK);
    });
    glassPanel(f, { side: 0, plane: hd - wing, half: hw }, -hw * 0.9, -hw * 0.6, 0.04, 0.09, m.on);
    lamp(f, 0.06, 0.01, hd + 0.02, m.on, 0.11);
  }
}

// De Stijl villa (after Rietveld's Schroder House, Utrecht): interlocking white and grey planes, primary-colour frames.
function buildDeStijlVilla(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, GRASS);
  const hw = m.w * 0.3;
  const hd = m.d * 0.28;
  const H = 0.17 * k;
  const bw = body(f, m, hw, hd, 0.012, H, 2, WHITE, { cu: -hw * 0.1, cv: -0.02, top: WHITE, masonry: false, trim: BLUE_PAINT, cross: true });
  // upper white volume offset to one corner
  const b2 = body(f, m, hw * 0.62, hd * 0.7, bw.top, H * 0.62, 2, rgb('#d3d6da'), { cu: hw * 0.28, cv: -0.04, top: WHITE, masonry: false, trim: BLUE_PAINT, seed: 4 });
  const roofY = b2.top;
  // cantilevered slab roofs and floating planes
  f.rbox(f.b.s, -hw * 1.35, -hd * 0.9, hw * 0.6, hd * 1.35, bw.top - 0.002 + 0.012, 0.012, m.wc(rgb('#8f949c')), { top: m.wc(rgb('#a4a9b1')) });
  f.rbox(f.b.s, hw * 0.0, -hd * 0.8, hw * 1.15, hd * 0.5, roofY + 0.005, 0.01, m.wc(RED_PAINT), { top: m.wc(shade(RED_PAINT, 1.1)) });
  f.rbox(f.b.s, -hw * 0.9, hd * 0.3, -hw * 0.1, hd * 1.2, roofY - 0.04, 0.01, m.wc(BLUE_PAINT));
  if (!m.boarded) {
    detail(f, () => {
      f.box(f.b.s, -hw * 1.3, 0.012, hd * 1.3, 0.012, bw.top - 0.012 - 0.004, 0.012, RED_PAINT);
      f.box(f.b.s, hw * 0.55, 0.012 + 0.02, hd * 1.3, 0.012, bw.top - 0.03, 0.012, YELLOW_PAINT);
      f.box(f.b.s, -hw * 0.95, bw.top + 0.025, hd * 1.15, 0.01, 0.1, 0.01, YELLOW_PAINT);
      f.box(f.b.s, -hw * 1.3, bw.top + 0.025, -hd * 0.85, 0.01, 0.07, 0.01, BLUE_PAINT);
    });
    door(f, bw.fr, -hw * 0.5, 0.012, 0.04, 0.08, YELLOW_PAINT, WHITE);
    hedge(f, -lot.hu + 0.05, lot.hv - 0.06, lot.hu - 0.05, lot.hv - 0.04, 0.03, GRASS_DARK);
  }
}

// Markthal (Rotterdam, MVRDV): an arched market hall wrapped in housing, glazed cable-net ends.
function buildMarkthalArch(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = m.w * 0.46;
  const hd = m.d * 0.42;
  const aw = hw * 0.5;
  const H = 0.27 * k;
  const wingW = (hw - aw) / 2;
  for (const s of [-1, 1]) body(f, m, wingW, hd, 0.012, H, 4, rgb('#8d8a84'), { cu: s * (aw + wingW), top: WHITE, seed: s + 3, masonry: false, trim: null });
  // arch shell
  const springY = 0.012 + H * 0.55;
  f.box(f.b.s, 0, 0.012, 0, aw * 2, H * 0.55, hd * 2, m.wc(rgb('#a7977f')));
  f.barrelV(f.b.s, -aw, aw, -hd, hd, springY, H * 0.55, m.wc(rgb('#c9ad7e')), 12);
  // glazed gable end with cable lines
  const R = aw;
  const ry = H * 0.55;
  const pts: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    pts.push([Math.cos(a) * R * 0.97, springY + Math.sin(a) * ry * 0.97, hd + 0.004]);
  }
  const mid: V3 = [0, springY - H * 0.5 + 0.002, hd + 0.004];
  for (let i = 0; i < 12; i++) otri(f, f.b.g, mid, pts[i + 1], pts[i], [0, 0, 1], dayGlassTint(BLUE_GLASS, WARM_LIT, m.on, 0.15), m.on ? 0.4 : 0);
  if (!m.boarded) {
    const fc: Face = { side: 0, plane: hd + 0.004, half: hw };
    for (let i = -3; i <= 3; i++) panel(f, fc, i * aw * 0.28 - 0.002, i * aw * 0.28 + 0.002, 0.016, springY + ry * Math.sqrt(Math.max(0, 1 - Math.pow((i * 0.28), 2))) * 0.95, IRON, 0.003);
    awningStripes(f, fc, -aw * 0.9, aw * 0.9, 0.07, RED_PAINT, YELLOW_PAINT, 8, 0.04);
    bikeRow(f, -hw, hw, lot.hv - 0.05, 5, RED_PAINT, BLUE_PAINT);
    glassPanel(f, { side: 0, plane: hd, half: hw }, -hw + 0.02, -aw - 0.02, 0.05, 0.07, m.on);
  }
}

// Delft brewery tavern: brick brewhouse with a malt tower, copper kettles, tall chimney and a barrel yard.
function buildDelftBreweryTavern(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = m.w * 0.4;
  const hd = m.d * 0.26;
  const cv = -m.d * 0.04;
  const b = body(f, m, hw, hd, 0.012, 0.2 * k, 3, BRICK, { cv, top: WHITE });
  // verdigris copper-patina roof with two brew-house lanterns carrying copper kettle domes on the ridge
  const rh = 0.1 * k;
  const ridge = frontGableRoof(f, hw * 0.0, hw - 0.006, cv - hd + 0.01, cv + hd - 0.05, b.top, rh, m.wc(shade(VERDIGRIS, 0.8)), m.wc(BRICK), 5);
  const brewSteps: Array<[number, number]> = [[hw * 0.9, 0.03 * k], [hw * 0.7, 0.03 * k], [hw * 0.5, 0.03 * k], [hw * 0.3, 0.03 * k]];
  const topG = gableStack(f, 0, cv + hd + 0.003, 0.05, b.top, brewSteps, m.wc(BRICK), m.wc(WHITE));
  gableCopingScrolls(f, 0, cv + hd + 0.003, 0.05, b.top, brewSteps, m.wc(WHITE));
  if (!m.boarded) hoist(f, 0, topG - 0.01, cv + hd + 0.003);
  for (const dv of [-0.45, 0.1]) {
    const lv = cv + hd * dv;
    f.box(f.b.s, 0, ridge - 0.02, lv, 0.07, 0.04, 0.07, m.wc(WHITE), { top: m.wc(WHITE) });
    f.dome(f.b.s, 0, ridge + 0.02, lv, 0.038, m.wc(COPPER), 8, 3, 0.95);
  }
  // malt tower and copper kettle domes
  const tw = Math.min(0.1, hw * 0.2);
  const tb = body(f, m, tw, tw, b.top - 0.002, 0.08 * k, 2, BRICK_DARK, { cu: -hw * 0.6, cv: cv - hd * 0.2, top: WHITE, seed: 8 });
  f.hip(f.b.s, -hw * 0.6, tb.top, cv - hd * 0.2, tw * 2 + 0.02, tw * 2 + 0.02, 0.07 * k, m.wc(SLATE));
  for (const s of [0, 1]) f.dome(f.b.s, hw * (0.35 + s * 0.35), 0.012 + 0.16 * k * 0.66, cv + hd + 0.065, 0.045, m.wc(COPPER), 8, 3, 0.9);
  // tall brick chimney stack with a white band
  f.cyl(f.b.s, hw * 0.78, 0.012, cv - hd * 0.5, 0.03, 0.26 * k + 0.12, m.wc(BRICK_DARK), 8, 0.02, m.wc(WHITE));
  f.cyl(f.b.s, hw * 0.78, 0.012 + 0.2 * k, cv - hd * 0.5, 0.032, 0.012, m.wc(WHITE), 8);
  if (!m.boarded) {
    detail(f, () => f.cyl(f.b.s, hw * 0.35, 0.012, cv + hd + 0.065, 0.03, 0.16 * k * 0.66, m.wc(COPPER), 8, 0.03));
    door(f, b.fr, -hw * 0.15, 0.012, 0.06, 0.075, TIMBER_BROWN, WHITE, true);
    brickStoop(f, -hw * 0.15, cv + hd + 0.004, 0.095, 2, m.wc(BRICK), m.wc(STONE));
    flowerBoxes(f, b.fr, b.rows[1], m.seed, 2);
    litWindows(f, b.fr, b.rows, m.on, { lit: AMBER_LIT, mod: 4 });
    litWindows(f, b.rr, b.rows, m.on, { lit: AMBER_LIT, mod: 4, seed: 2, tOff: -cv });
    arches(f, b.fr, b.rows[b.rows.length - 1], WHITE, 0.022);
    signBoard(f, b.fr, -hw * 0.45, hw * 0.15, 0.098, 0.12, DELFT_BLUE, m.on, 2.7);
    for (let i = 0; i < 4; i++) keg(f, -lot.hu + 0.09 + i * 0.045, 0.01, lot.hv - 0.07);
    for (let i = 0; i < 2; i++) keg(f, -lot.hu + 0.11 + i * 0.045, 0.04, lot.hv - 0.07);
    parasol(f, lot.hu - 0.12, 0.01, lot.hv - 0.08, WHITE, 0.05);
    bike(f, lot.hu - 0.2, lot.hv - 0.05, true, BLUE_PAINT);
  }
}

// De Bijenkorf (Rotterdam, Marcel Breuer): a windowless travertine fortress of a department store with a lit shop base.
function buildBijenkorfStore(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.44;
  const hd = m.d * 0.38;
  const gH = 0.1;
  // glazed shop base
  const g = body(f, m, hw, hd, 0.012, gH, 2, rgb('#8d8f96'), { top: STONE, office: true, masonry: false, glass: BLUE_GLASS, lit: WARM_LIT, trim: null });
  // blank travertine upper volume with vertical piers and dark reveal lines
  const upperH = 0.26 * k;
  const yU = g.top;
  const yT = yU + upperH;
  f.box(f.b.s, 0, yU, 0, hw * 2 + 0.02, upperH, hd * 2 + 0.02, m.wc(rgb('#d4bd92')), { top: m.wc(BITUMEN) });
  f.rbox(f.b.s, -hw * 0.5, -hd * 0.5, hw * 0.5, hd * 0.5, yT, 0.045 * k, m.wc(TRAVERTINE), { top: m.wc(CONCRETE_DARK) });
  // dark parapet round the roof edge
  const pc = m.wc(CONCRETE_DARK);
  f.rbox(f.b.s, -hw - 0.01, hd + 0.004, hw + 0.01, hd + 0.01, yT, 0.014, pc, { top: pc });
  f.rbox(f.b.s, -hw - 0.01, -hd - 0.01, hw + 0.01, -hd - 0.004, yT, 0.014, pc, { top: pc });
  f.rbox(f.b.s, -hw - 0.01, -hd - 0.004, -hw - 0.004, hd + 0.004, yT, 0.014, pc, { top: pc });
  f.rbox(f.b.s, hw + 0.004, -hd - 0.004, hw + 0.01, hd + 0.004, yT, 0.014, pc, { top: pc });
  // rooftop plant: two air handlers, a stair core and vents
  f.box(f.b.s, hw * 0.62, yT, hd * 0.2, 0.12, 0.03, 0.08, m.wc(IRON_LIGHT), { top: m.wc(CONCRETE) });
  f.box(f.b.s, -hw * 0.68, yT, -hd * 0.1, 0.09, 0.024, 0.07, m.wc(CONCRETE), { top: m.wc(STONE) });
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(f.b.m, hw * 0.3 + i * 0.04, yT, -hd * 0.6, 0.012, 0.03, IRON_LIGHT, 6, 0.012, IRON);
  });
  if (!m.boarded) {
    const fr: Face = { side: 0, plane: hd + 0.01, half: hw };
    const rr: Face = { side: 1, plane: hw + 0.01, half: hd };
    for (const face of [fr, rr]) {
      for (let j = 0; j < 6; j++) panel(f, face, -face.half + 0.015, face.half - 0.015, yU + 0.015 + (j * (upperH - 0.03)) / 5, yU + 0.019 + (j * (upperH - 0.03)) / 5, shade(CONCRETE_DARK, 0.8), 0.003);
      for (let i = 0; i < 9; i++) {
        const t = -face.half + 0.04 + (i * (face.half * 2 - 0.08)) / 8;
        panel(f, face, t - 0.006, t + 0.006, yU + 0.012, yT - 0.012, shade(TRAVERTINE, 0.72), 0.0045);
      }
    }
    signBoard(f, fr, -hw * 0.5, hw * 0.5, yU + upperH - 0.03, yU + upperH - 0.012, YELLOW_PAINT, m.on, 2.8);
    // warm shopfront glow band across the glazed base
    glassPanel(f, { side: 0, plane: hd, half: hw }, -hw * 0.94, hw * 0.94, 0.028, 0.074, m.on, WARM_LIT, 0.005, 0.7);
    awningStripes(f, { side: 0, plane: hd, half: hw }, -hw * 0.9, hw * 0.9, 0.082, rgb('#4b4f58'), rgb('#6a6f7a'), 8, 0.04);
    bikeRow(f, -hw, hw * 0.3, lot.hv - 0.05, 5, RED_PAINT, BLUE_PAINT);
    lamp(f, hw - 0.04, 0.01, lot.hv - 0.06, m.on, 0.12);
  }
}

// Groothandelsgebouw (Rotterdam, Maaskant and Van Tijen): a vast concrete wholesale hall with a rooftop road ramp.
function buildGroothandelsgebouw(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, CONCRETE);
  const hw = m.w * 0.47;
  const hd = m.d * 0.22;
  const H = 0.27 * k;
  const cvs = [-m.d * 0.22, m.d * 0.22];
  const bodies = cvs.map((cv, i) => body(f, m, hw, hd, 0.012, H, 3, CONCRETE, { cv, top: BITUMEN, masonry: false, office: true, glass: GLASS, trim: null, seed: i * 5, lit: COOL_LIT }));
  const top = bodies[0].top;
  // roof road deck joining the two ranges, in dark bitumen
  f.rbox(f.b.s, -hw, cvs[0] - hd, hw, cvs[1] + hd, top - 0.0, 0.0001 + 0.012, m.wc(CONCRETE_DARK), { top: m.wc(BITUMEN) });
  // long glazed skylight spine over the middle of the hall
  f.box(f.b.g, 0, top + 0.012, 0, hw * 1.7, 0.016, 0.07, dayGlassTint(GLASS, COOL_LIT, m.on, 0.1), { e: m.on ? 0.2 : 0, top: shade(GLASS, 0.8) });
  if (!m.boarded) {
    detail(f, () => {
      f.box(f.b.s, 0, top + 0.012, hd * 0.9, hw * 2 - 0.1, 0.006, 0.05, rgb('#6b6f77'));
      for (let i = 0; i < 12; i++) f.box(f.b.s, -hw + 0.08 + (i * (hw * 2 - 0.16)) / 11, top + 0.0185, hd * 0.9, 0.03, 0.001, 0.004, WHITE);
      for (const s of [-1, 1]) {
        f.box(f.b.s, s * (hw * 0.62), 0.012 + H * 0.8, 0, 0.06, H * 0.2, hd * 2 + 0.01, m.wc(CONCRETE_DARK), { top: WHITE });
      }
    });
    const ff: Face = { side: 0, plane: cvs[1] + hd, half: hw };
    for (let i = 0; i < 7; i++) {
      const u = -hw + 0.07 + (i * (hw * 2 - 0.14)) / 6;
      detail(f, () => f.box(f.b.s, u, 0.012, cvs[1] + hd + 0.012, 0.016, 0.07, 0.016, m.wc(CONCRETE_DARK)));
      // loading bay: dark roller door with a yellow hazard header between each pair of columns
      if (i < 6) {
        const ub = u + (hw * 2 - 0.14) / 12;
        panel(f, ff, ub - 0.034, ub + 0.034, 0.012, 0.04, IRON, 0.006);
        panel(f, ff, ub - 0.034, ub + 0.034, 0.04, 0.046, YELLOW_PAINT, 0.006);
      }
    }
    glassPanel(f, ff, -hw * 0.9, hw * 0.9, 0.05, 0.075, m.on, COOL_LIT);
    signBoard(f, ff, -hw * 0.35, hw * 0.35, 0.012 + H - 0.035, 0.012 + H - 0.015, RED_PAINT, m.on, 2.7);
    bikeRow(f, -hw, 0, lot.hv - 0.05, 4, YELLOW_PAINT, GREEN_PAINT);
  }
}

// Beurs van Berlage (Amsterdam): red brick exchange with a clock tower, round arches and a glazed hall roof.
function buildBerlageExchange(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.44;
  const hd = m.d * 0.34;
  const H = 0.17 * k;
  const b = body(f, m, hw, hd, 0.012, H, 3, BRICK, { top: STONE, trim: STONE, cross: false });
  // glazed hall roof between brick gables: a darker, dull vault (never a flat white lid at night) with iron ribs
  const vaultCol = m.wc(rgb('#5d7f98'));
  f.barrelU(f.b.s, -hw * 0.7, hw * 0.7, -hd * 0.55, hd * 0.55, b.top, 0.07 * k, vaultCol, 8, 0, m.wc(BRICK));
  for (let i = 0; i < 6; i++) {
    const u = -hw * 0.7 + 0.03 + (i * (hw * 1.4 - 0.06)) / 5;
    f.barrelU(f.b.m, u - 0.004, u + 0.004, -hd * 0.55 - 0.005, hd * 0.55 + 0.005, b.top - 0.002, 0.07 * k + 0.007, IRON_LIGHT, 8);
  }
  // slate lean-to roofs on the street and rear flanks of the hall
  const sl = m.wc(SLATE);
  oquad(f, f.b.s, [-hw * 0.9, b.top, hd - 0.012], [hw * 0.9, b.top, hd - 0.012], [hw * 0.9, b.top + 0.03 * k, hd * 0.62], [-hw * 0.9, b.top + 0.03 * k, hd * 0.62], [0, 1, 0.6], sl);
  oquad(f, f.b.s, [-hw * 0.9, b.top, -hd + 0.012], [hw * 0.9, b.top, -hd + 0.012], [hw * 0.9, b.top + 0.03 * k, -hd * 0.62], [-hw * 0.9, b.top + 0.03 * k, -hd * 0.62], [0, 1, -0.6], shade(sl, 0.9));
  // clock tower
  const tw = Math.min(0.075, hw * 0.16);
  const tu = -hw * 0.68;
  const tb = body(f, m, tw, tw, b.top - 0.002, 0.12 * k, 3, BRICK, { cu: tu, cv: hd - tw - 0.03, top: STONE, seed: 9, trim: STONE });
  f.hip(f.b.s, tu, tb.top, hd - tw - 0.03, tw * 2 + 0.02, tw * 2 + 0.02, 0.06 * k, m.wc(SLATE));
  emitSpireBeacon(f, tu, hd - tw - 0.03, tb.top + 0.06 * k, 0.004, 0.04, m.on, YELLOW_PAINT);
  if (!m.boarded) {
    const tf: Face = { side: 0, plane: hd - tw - 0.03 + tw, half: tw };
    signBoard(f, tf, tu - 0.026, tu + 0.026, tb.top - 0.065, tb.top - 0.02, YELLOW_PAINT, m.on, 3.0);
    litWindows(f, b.fr, b.rows, m.on, { mod: 4, lit: AMBER_LIT });
    for (const t of [-0.3, 0.1, 0.5]) {
      door(f, b.fr, t * hw, 0.012, 0.055, 0.085, shade(BRICK_DARK, 0.9), STONE, true);
      brickStoop(f, t * hw, hd + 0.004, 0.085, 2, m.wc(BRICK), m.wc(STONE));
    }
    flag(f, hw - 0.03, lot.hv - 0.06, 0.2);
    bikeRow(f, -hw * 0.4, hw * 0.4, lot.hv - 0.05, 4, BLUE_PAINT, RED_PAINT);
    lamp(f, -hw * 0.9, 0.01, lot.hv - 0.06, m.on, 0.12);
  }
}

// ------------------------------------------------------------------ D3: HIGH DENSITY (16)

interface Skin {
  wall: RGB;
  glass: RGB;
  lit: RGB;
  top?: RGB;
  office?: boolean;
  masonry?: boolean;
}

/** One curtain-wall stack over a ring function; returns the roof y. */
function stack(f: Frame, m: LotMetrics, ring: (t: number) => Ring, y: number, h: number, bands: number, sk: Skin, seed: number): number {
  return emitCurtainRingStack(f, ring, y, h, bands, m.wc(sk.wall), sk.glass, sk.lit, m.on, m.seed + seed, sk.top ?? WHITE, sk.office ?? true, sk.masonry ?? false);
}

/** Thin metal mast with a beacon. */
function mast(f: Frame, m: LotMetrics, u: number, v: number, y: number, h: number): void {
  f.cyl(f.b.m, u, y, v, 0.012, h, IRON_LIGHT, 6, 0.004);
  emitSpireBeacon(f, u, v, y + h, 0.012, 0.05, m.on, RED_BEACON);
}

// De Rotterdam (OMA): three adjoining towers, each a stack of blocks shifted against each other. Loose homage.
function buildDeRotterdam(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, STONE);
  const hwAll = m.w * 0.45;
  const cw = (hwAll * 2) / 3;
  const hd0 = m.d * 0.2;
  const heights = [0.62, 0.92, 0.76];
  const shifts = [[0, 0.07, -0.04], [0.06, -0.06, 0.05], [-0.05, 0.04, 0.0]];
  const sk: Skin = { wall: rgb('#c6c9cf'), glass: TEAL_GLASS, lit: COOL_LIT, top: WHITE };
  for (let i = 0; i < 3; i++) {
    const cu = -hwAll + cw * (i + 0.5);
    const hw = cw / 2 - 0.007;
    let y = 0.012;
    const split = [0.38, 0.32, 0.3];
    for (let j = 0; j < 3; j++) {
      const hh = heights[i] * k * split[j];
      const hd = hd0 * (1 + 0.07 * ((i + j) % 3) - 0.05 * j);
      const cv = shifts[i][j] * Math.min(1, m.w);
      y = stack(f, m, () => ringAt(cu, cv, hw - 0.003 * j, hd), y + (j > 0 ? 0.002 : 0), hh, Math.max(2, Math.round(hh / 0.1)), sk, i * 7 + j) ;
    }
    const lastShift = shifts[i][2] * Math.min(1, m.w);
    crownArticulation(f, cu, lastShift, hw - 0.006, hd0 * 0.88, y, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on, i === 1 ? COOL_LIT : undefined);
    if (i === 1) mast(f, m, cu, lastShift, y + 0.026, 0.12);
  }
  towerStreet(lot, m, 0);
}

// Maastoren (Rotterdam, Zuid): blue-glass slab with a sheared top and a white corner fin. Heights and cladding loosely recalled.
function buildMaastoren(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, STONE);
  const hw = m.w * 0.3;
  const hd = m.d * 0.2;
  const sk: Skin = { wall: rgb('#5a7ba0'), glass: BLUE_GLASS, lit: COOL_LIT, top: WHITE };
  const y1 = stack(f, m, (t) => ringAt(0, 0, hw * (1 - 0.06 * t), hd), 0.012, 0.86 * k, 11, sk, 1);
  const y2 = stack(f, m, (t) => rectRing(-hw * 0.94, -hd, hw * 0.94, hd * (1 - 0.92 * t)), y1 + 0.002, 0.14 * k, 2, { ...sk, wall: WHITE }, 2);
  f.rbox(f.b.s, hw * 0.94 - 0.004, hd - 0.01, hw * 0.94 + 0.016, hd + 0.014, 0.012, y1 - 0.016, m.wc(WHITE));
  detail(f, () => {
    for (let i = -2; i <= 2; i++) {
      f.box(f.b.m, i * hw * 0.34, y1 + 0.002, -hd * 0.65, 0.01, 0.14 * k, 0.01, IRON_LIGHT);
    }
    f.box(f.b.s, 0, y2, -hd * 0.45, hw * 1.4, 0.018, hd * 0.6, m.wc(CONCRETE_DARK), { top: m.wc(WHITE) });
    if (m.on) f.box(f.b.e, 0, y1 - 0.01, hd + 0.003, hw * 1.6, 0.006, 0.004, COOL_LIT, { e: 2.65 });
  });
  mast(f, m, -hw * 0.4, -hd * 0.5, y2 + 0.018, 0.2 * k);
  towerStreet(lot, m, 1);
}

// Delftse Poort (Rotterdam): two glass towers of different height with sawn-off sloping tops, joined by a low atrium.
function buildDelftsePoort(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, STONE);
  const sk: Skin = { wall: rgb('#9aa6b4'), glass: GLASS, lit: COOL_LIT, top: WHITE };
  const hwA = m.w * 0.17;
  const hwB = m.w * 0.15;
  const hd = m.d * 0.24;
  const uA = -m.w * 0.24;
  const uB = m.w * 0.26;
  // low glazed atrium between the towers
  stack(f, m, () => ringAt((uA + uB) / 2, 0, (uB - uA) / 2 - hwA * 0.5, hd * 0.8), 0.012, 0.2 * k, 3, { ...sk, glass: TEAL_GLASS }, 3);
  const a1 = stack(f, m, () => ringAt(uA, 0, hwA, hd), 0.012, 0.78 * k, 10, sk, 4);
  const a2 = stack(f, m, (t) => rectRing(uA - hwA, -hd, uA + hwA, hd * (1 - 1.7 * t)), a1 + 0.002, 0.2 * k, 3, { ...sk, wall: WHITE }, 5);
  const b1 = stack(f, m, () => ringAt(uB, 0, hwB, hd * 0.95), 0.012, 0.48 * k, 7, { ...sk, glass: BLUE_GLASS }, 6);
  const b2 = stack(f, m, (t) => rectRing(uB - hwB, -hd * 0.95, uB + hwB * (1 - 1.7 * t), hd * 0.95), b1 + 0.002, 0.16 * k, 3, { ...sk, wall: WHITE }, 7);
  detail(f, () => {
    for (let i = -1; i <= 1; i++) {
      f.box(f.b.m, uA + i * hwA * 0.55, a2, -hd * 0.35, 0.01, 0.028, hd * 0.45, IRON_LIGHT);
      f.box(f.b.m, uB - hwB * 0.35, b2, i * hd * 0.45, hwB * 0.45, 0.024, 0.01, IRON_LIGHT);
    }
    if (m.on) f.box(f.b.e, (uA + uB) / 2, 0.012 + 0.2 * k, hd * 0.8 + 0.004, (uB - uA) - hwA, 0.006, 0.004, COOL_LIT, { e: 2.65 });
  });
  towerStreet(lot, m, 2);
}

// Rembrandt Tower (Amsterdam, Amstel): slim silver tower, corner-cut crown and a tall antenna.
function buildRembrandtTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.27;
  const hd = m.d * 0.22;
  const sk: Skin = { wall: rgb('#aab4c2'), glass: rgb('#7f9fbc'), lit: COOL_LIT, top: WHITE };
  const y1 = stack(f, m, () => ringAt(0, 0, hw, hd), 0.012, 0.74 * k, 11, sk, 1);
  const y2 = stack(f, m, (t) => chamferRing(0, 0, hw * (1 - 0.1 * t), hd * (1 - 0.1 * t), 0.02 + 0.07 * t), y1 + 0.002, 0.2 * k, 3, { ...sk, wall: rgb('#c8cfd9') }, 2);
  f.rbox(f.b.s, -hw * 0.5, -hd * 0.5, hw * 0.5, hd * 0.5, y2, 0.05 * k, m.wc(rgb('#9aa2ae')), { top: m.wc(WHITE) });
  crownArticulation(f, 0, 0, hw * 0.86, hd * 0.86, y2, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on, COOL_LIT);
  mast(f, m, 0, 0, y2 + 0.05 * k, 0.16 * k);
  towerStreet(lot, m, 3);
}

// Mahler 4 (Amsterdam, Zuidas): a row of three white-banded towers stepping down in height from a shared podium.
function buildMahler4(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, CONCRETE);
  const hwAll = m.w * 0.46;
  const pod = stack(f, m, () => ringAt(0, 0, hwAll, m.d * 0.3), 0.012, 0.12 * k, 2, { wall: STONE, glass: TEAL_GLASS, lit: COOL_LIT, top: GRASS_DARK }, 1);
  const specs: Array<[number, number, number, number]> = [[-0.62, 0.12, 0.2, 0.95], [0, 0.13, 0.18, 0.7], [0.62, 0.12, 0.22, 0.5]];
  specs.forEach(([ku, w, d, h], i) => {
    const sk: Skin = { wall: WHITE, glass: TEAL_GLASS, lit: COOL_LIT, top: WHITE };
    const y = stack(f, m, () => ringAt(ku * hwAll * 0.9, 0, m.w * w, m.d * d), pod, h * k, 6 + (2 - i) * 2, sk, 10 + i);
    f.rbox(f.b.s, ku * hwAll * 0.9 - m.w * w * 0.7, -m.d * d * 0.7, ku * hwAll * 0.9 + m.w * w * 0.7, m.d * d * 0.7, y, 0.02, m.wc(rgb('#9aa2ae')), { top: m.wc(WHITE) });
    crownArticulation(f, ku * hwAll * 0.9, 0, m.w * w, m.d * d, y, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on, i === 0 ? COOL_LIT : undefined);
    if (i === 0) mast(f, m, ku * hwAll * 0.9, 0, y + 0.02, 0.1);
  });
  towerStreet(lot, m, 0);
}

// A'DAM Toren (Amsterdam Noord): two offset blocks, a cantilevered lookout deck with a swing, and an antenna.
function buildAdamTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, STONE);
  const sk: Skin = { wall: rgb('#d3d9e0'), glass: BLUE_GLASS, lit: COOL_LIT, top: WHITE };
  const hw = m.w * 0.19;
  const hd = m.d * 0.2;
  const uT = -m.w * 0.12;
  const yT = stack(f, m, () => ringAt(uT, -0.02, hw, hd), 0.012, 0.86 * k, 11, sk, 1);
  const yS = stack(f, m, () => ringAt(m.w * 0.26, 0.04, hw * 0.8, hd * 0.9), 0.012, 0.66 * k, 8, { ...sk, glass: TEAL_GLASS }, 2);
  // sky bridge between the blocks
  f.box(f.b.g, (uT + m.w * 0.26) / 2, 0.012 + 0.5 * k, 0.0, (m.w * 0.26 - hw * 0.8) - (uT + hw) + 0.01, 0.09 * k, hd * 1.1, dayGlassTint(GLASS, COOL_LIT, m.on, 0.15), { e: m.on ? 0.19 : 0 });
  // lookout deck cantilevered over the front, with swing frame
  f.rbox(f.b.s, uT - hw - 0.02, -0.02 - hd - 0.02, uT + hw + 0.02, -0.02 + hd + 0.1, yT, 0.016, m.wc(WHITE), { top: m.wc(rgb('#8c96a3')) });
  f.rbox(f.b.s, uT - hw * 0.6, -0.02 - hd * 0.6, uT + hw * 0.6, -0.02 + hd * 0.6, yT + 0.016, 0.05 * k, m.wc(rgb('#aeb7c2')), { top: m.wc(WHITE) });
  if (!m.boarded) {
    detail(f, () => {
      for (const s of [-1, 1]) f.box(f.b.m, uT + s * hw * 0.5, yT + 0.016, -0.02 + hd + 0.085, 0.006, 0.07, 0.006, IRON_LIGHT);
      f.box(f.b.m, uT, yT + 0.082, -0.02 + hd + 0.085, hw, 0.006, 0.006, IRON_LIGHT);
      f.box(f.b.s, uT, yT + 0.03, -0.02 + hd + 0.085, 0.03, 0.006, 0.012, RED_PAINT);
    });
  }
  mast(f, m, uT, -0.02, yT + 0.016 + 0.05 * k, 0.16 * k);
  void yS;
  towerStreet(lot, m, 2);
}

// Hoftoren (The Hague, ministries quarter): slim grey-blue tower under a four-sided glass pyramid.
function buildHoftoren(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.22;
  const hd = m.d * 0.22;
  const sk: Skin = { wall: rgb('#8f9bab'), glass: rgb('#6f93ad'), lit: COOL_LIT, top: WHITE };
  stack(f, m, () => ringAt(0, 0, hw * 1.5, hd * 1.2), 0.012, 0.2 * k, 3, { ...sk, wall: STONE, glass: GLASS }, 1);
  const y1 = stack(f, m, () => ringAt(0, 0, hw, hd), 0.2 * k + 0.014, 0.72 * k, 11, sk, 2);
  const bot = ringAt(0, 0, hw * 0.96, hd * 0.96);
  const tip = ringAt(0, 0, 0.012, 0.012);
  // dull blue-steel pyramid on the solid batch (no mirror-white facet at night), with a lit slit on every facet
  emitLoft(f, f.b.s, bot, tip, y1 + 0.002, y1 + 0.3 * k, rgb('#587791'), rgb('#6a8aa4'), 0, false);
  crownGlow(f, bot, tip, y1 + 0.002, y1 + 0.3 * k, m.on);
  detail(f, () => {
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      f.box(f.b.m, sx * hw * 0.48, y1 + 0.004, sz * hd * 0.48, 0.012, 0.14 * k, 0.012, IRON_LIGHT);
    }
    f.rbox(f.b.s, -hw * 1.48, -hd * 1.18, hw * 1.48, hd * 1.18, 0.2 * k + 0.012, 0.014, m.wc(WHITE));
  });
  emitSpireBeacon(f, 0, 0, y1 + 0.3 * k, 0.012, 0.06, m.on, RED_BEACON);
  towerStreet(lot, m, 3);
}

// Willemswerf (Rotterdam, Boompjes): white tower with a ship-prow plan and a stepped top slice. Loose homage.
function buildWillemswerf(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE);
  const hw = m.w * 0.33;
  const hd = m.d * 0.19;
  const prow = (sc: number, hh: number): Ring => [[hw * sc, 0], [hw * sc * 0.35, -hh], [-hw * sc, -hh], [-hw * sc, hh], [hw * sc * 0.35, hh]];
  const sk: Skin = { wall: WHITE, glass: BLUE_GLASS, lit: COOL_LIT, top: WHITE, masonry: true, office: true };
  const y1 = stack(f, m, () => prow(1, hd), 0.012, 0.74 * k, 10, sk, 1);
  const y2 = stack(f, m, () => [[hw * 0.7, 0], [hw * 0.35, -hd * 0.8], [-hw * 0.9, -hd * 0.8], [-hw * 0.9, hd * 0.8], [hw * 0.35, hd * 0.8]], y1 + 0.002, 0.2 * k, 3, sk, 2);
  f.rbox(f.b.s, -hw * 0.9, -hd * 0.78, hw * 0.1, hd * 0.78, y2, 0.02, m.wc(rgb('#9aa2ae')), { top: m.wc(WHITE) });
  crownArticulation(f, -hw * 0.4, 0, hw * 0.46, hd * 0.74, y2 + 0.02, m.wc(WHITE), m.wc(IRON_LIGHT), m.on, COOL_LIT);
  mast(f, m, -hw * 0.5, 0, y2 + 0.046, 0.1);
  towerStreet(lot, m, 1);
}

// Timmerhuis (Rotterdam, OMA): a stack of pixel-stepped blocks with planted terraces.
function buildTimmerhuis(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hwAll = m.w * 0.44;
  const cw = (hwAll * 2) / 3;
  const hdAll = m.d * 0.36;
  const dd = (hdAll * 2) / 3;
  const hs = [[0.45, 0.78, 0.55], [0.95, 0.62, 0.9], [0.5, 0.7, 0.38]];
  const walls = [BRICK_PALE, STONE, rgb('#a9a190'), TRAVERTINE, rgb('#cf9a74')];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const h = hs[j][i] * k;
      const low = h < 0.6 * k;
      const cu = -hwAll + cw * (i + 0.5);
      const cv = -hdAll + dd * (j + 0.5);
      const y = stack(f, m, () => ringAt(cu, cv, cw / 2 - 0.007 - 0.002 * j, dd / 2 - 0.007 - 0.002 * i), 0.012, h, Math.min(8, Math.max(2, Math.round(h / 0.1))),
        { wall: walls[(i * 2 + j) % walls.length], glass: GLASS, lit: WARM_LIT, top: low ? GRASS : WHITE, office: false, masonry: true }, i * 3 + j);
      if (low && !m.boarded) {
        detail(f, () => {
          bush(f, cu - 0.02, y, cv, 0.02, GRASS_DARK, 0.01);
          bush(f, cu + 0.03, y, cv + 0.01, 0.025, rgb('#5fa04a'), 0.01);
        });
      }
    }
  }
  towerStreet(lot, m, 0);
}

// Wilhelminapier leaning office (after the KPN tower, Renzo Piano): a slab whose front face leans out over the quay on struts.
function buildLeaningPierTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, CONCRETE);
  const hw = m.w * 0.3;
  const hd = m.d * 0.16;
  const lean = Math.min(0.2, lot.hv - 0.06 - hd - 0.04);
  const sk: Skin = { wall: rgb('#8493a6'), glass: BLUE_GLASS, lit: COOL_LIT, top: WHITE };
  const H = 0.84 * k;
  const y1 = stack(f, m, (t) => rectRing(-hw, -hd, hw, hd + lean * t), 0.012, H, 12, sk, 1);
  if (!m.boarded) {
    for (const s of [-1, 1]) {
      const x = s * hw * 0.55;
      emitStrutLocal(f, [x, 0.012, hd + lean + 0.02], [x, 0.012 + H * 0.55, hd + lean * 0.55 + 0.014]);
      // pier foot block under each brace
      f.box(f.b.s, x, 0.012, hd + lean + 0.02, 0.06, 0.03, 0.06, m.wc(CONCRETE_DARK), { top: m.wc(CONCRETE) });
    }
    // tie beam across the two braces and a lit window grid on the side wall
    f.box(f.b.m, 0, 0.05, hd + lean + 0.005, hw * 1.1 + 0.034, 0.024, 0.036, IRON_LIGHT);
    litWindows(f, { side: 1, plane: hw, half: hd }, floors(0.012, H, 12, false), m.on, { masonry: false, lit: COOL_LIT, e: 0.2, mod: 3 });
  }
  f.rbox(f.b.s, -hw * 0.6, -hd * 0.6, hw * 0.6, hd * 0.6, y1, 0.04 * k, m.wc(rgb('#9aa2ae')), { top: m.wc(WHITE) });
  crownArticulation(f, 0, lean * 0.5, hw, hd + lean * 0.5, y1, m.wc(WHITE), m.wc(IRON_LIGHT), m.on);
  mast(f, m, hw * 0.3, 0, y1 + 0.04 * k, 0.18 * k);
  towerStreet(lot, m, 2);
}

/** Square-section strut between two local points (box-built so it stays inside the lot). */
function emitStrutLocal(f: Frame, a: V3, b: V3): void {
  const dy = b[1] - a[1];
  const dv = b[2] - a[2];
  const len = Math.hypot(dy, dv);
  if (len < 1e-3) return;
  // overlapping thick blocks so the brace reads as one solid member that meets the wall
  const n = 12;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    f.box(f.b.m, a[0], a[1] + dy * (i / n), a[2] + dv * t, 0.034, Math.max(0.01, (dy / n) * 1.6), 0.036, IRON_LIGHT);
  }
}

// Red Apple (Rotterdam, Kop van Zuid): red-and-white residential slab with a cantilevered block and a planted base.
function buildRedApple(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.3;
  const hd = m.d * 0.19;
  const red = rgb('#cc4a3c');
  const y1 = stack(f, m, () => ringAt(0, -0.04, hw, hd), 0.012, 0.9 * k, 12, { wall: red, glass: GLASS, lit: WARM_LIT, top: WHITE, office: false, masonry: true }, 1);
  // cantilevered white block that reaches out over the street
  const cy = 0.012 + 0.45 * k;
  stack(f, m, () => ringAt(hw * 0.55, -0.04 + hd * 0.6, hw * 0.5, hd * 0.75), cy, 0.18 * k, 3, { wall: WHITE, glass: GLASS, lit: WARM_LIT, top: STONE, office: false, masonry: true }, 2);
  // low planted wing at the back
  const yw = stack(f, m, () => ringAt(-hw * 0.2, -0.04 - hd - 0.14, hw * 1.1, 0.1), 0.012, 0.22 * k, 3, { wall: BRICK_PALE, glass: GLASS, lit: WARM_LIT, top: GRASS_DARK, office: false, masonry: true }, 3);
  void yw;
  f.rbox(f.b.s, -hw * 0.7, -0.04 - hd * 0.7, hw * 0.7, -0.04 + hd * 0.7, y1, 0.04 * k, m.wc(WHITE), { top: m.wc(STONE) });
  crownArticulation(f, 0, -0.04, hw, hd, y1, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on, WARM_LIT);
  mast(f, m, 0, -0.04, y1 + 0.04 * k, 0.1);
  towerStreet(lot, m, 1);
}

// Montevideo (Rotterdam, Mecanoo): a tall tower flanked by stepped blocks in brick, concrete and colour panels.
function buildMontevideo(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE);
  const R = { office: false, masonry: true } as const;
  const ya = stack(f, m, () => ringAt(-m.w * 0.12, -0.03, m.w * 0.16, m.d * 0.2), 0.012, 1.0 * k, 13, { wall: rgb('#a65a43'), glass: GLASS, lit: WARM_LIT, top: STONE, ...R }, 1);
  const yb = stack(f, m, () => ringAt(m.w * 0.24, 0.0, m.w * 0.15, m.d * 0.17), 0.012, 0.66 * k, 9, { wall: rgb('#b7b3a8'), glass: BLUE_GLASS, lit: WARM_LIT, top: WHITE, ...R }, 2);
  stack(f, m, () => ringAt(0.02, m.d * 0.22, m.w * 0.3, m.d * 0.1), 0.012, 0.3 * k, 4, { wall: rgb('#e0a13a'), glass: GLASS, lit: WARM_LIT, top: WHITE, ...R }, 3);
  f.rbox(f.b.s, m.w * 0.14, -m.d * 0.12, m.w * 0.34, m.d * 0.12, yb, 0.03 * k, m.wc(rgb('#8f8a80')), { top: m.wc(WHITE) });
  crownArticulation(f, m.w * 0.24, 0, m.w * 0.15, m.d * 0.17, yb, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on);
  f.hip(f.b.s, -m.w * 0.12, ya, -0.03, m.w * 0.22, m.d * 0.26, 0.09 * k, m.wc(SLATE));
  mast(f, m, -m.w * 0.12, -0.03, ya + 0.09 * k, 0.08);
  towerStreet(lot, m, 3);
}

// New Orleans (Rotterdam, Alvaro Siza): slim cream tower with punched windows over a brick base wing.
function buildNewOrleansTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hw = m.w * 0.2;
  const hd = m.d * 0.17;
  const cream = rgb('#e9e2d0');
  const R = { office: false, masonry: true } as const;
  stack(f, m, () => ringAt(0, m.d * 0.1, m.w * 0.4, m.d * 0.14), 0.012, 0.28 * k, 4, { wall: BRICK, glass: GLASS, lit: WARM_LIT, top: STONE, ...R }, 1);
  const y1 = stack(f, m, () => ringAt(0, -0.05, hw, hd), 0.012, 0.96 * k, 14, { wall: cream, glass: GLASS, lit: WARM_LIT, top: WHITE, ...R }, 2);
  const y2 = stack(f, m, () => ringAt(0, -0.05, hw * 0.7, hd * 0.7), y1 + 0.002, 0.16 * k, 2, { wall: cream, glass: BLUE_GLASS, lit: WARM_LIT, top: WHITE, ...R }, 3);
  f.rbox(f.b.s, -hw * 0.95, -0.05 - hd * 0.95, -hw * 0.72, -0.05 + hd * 0.95, y1 - 0.0, 0.01, m.wc(BRICK), { top: m.wc(BRICK) });
  crownArticulation(f, 0, -0.05, hw * 0.7, hd * 0.7, y2, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on, WARM_LIT);
  mast(f, m, 0, -0.05, y2, 0.1);
  towerStreet(lot, m, 0);
}

// Zalmhaven (Rotterdam): a trio of residential towers, the tallest twisting as it rises.
function buildZalmhaven(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, STONE);
  const R = { office: false, masonry: true } as const;
  const hw = m.w * 0.12;
  const cu = -m.w * 0.22;
  const y1 = stack(f, m, (t) => spunRing(cu, -0.04, hw * (1 - 0.15 * t), hw * (1 - 0.15 * t), t * 0.55), 0.012, 1.1 * k, 15, { wall: rgb('#e4e1d8'), glass: GLASS, lit: WARM_LIT, top: WHITE, ...R }, 1);
  const y2 = stack(f, m, (t) => ringAt(m.w * 0.12, 0.02, m.w * 0.13 * (1 - 0.3 * t), m.d * 0.16 * (1 - 0.3 * t)), 0.012, 0.74 * k, 10, { wall: rgb('#c7ccd2'), glass: BLUE_GLASS, lit: WARM_LIT, top: WHITE, ...R }, 2);
  const y3 = stack(f, m, () => ringAt(m.w * 0.3, -0.02, m.w * 0.1, m.d * 0.15), 0.012, 0.4 * k, 5, { wall: BRICK, glass: GLASS, lit: WARM_LIT, top: GRASS_DARK, ...R }, 3);
  f.rbox(f.b.s, cu - hw * 0.5, -0.04 - hw * 0.5, cu + hw * 0.5, -0.04 + hw * 0.5, y1, 0.03 * k, m.wc(WHITE), { top: m.wc(STONE) });
  crownArticulation(f, m.w * 0.12, 0.02, m.w * 0.09, m.d * 0.11, y2, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on, WARM_LIT);
  mast(f, m, cu, -0.04, y1 + 0.03 * k, 0.1);
  void y2;
  void y3;
  towerStreet(lot, m, 1);
}

// Glass-atrium department store: brick shoulders around a tall glazed atrium with a pyramid lantern and rooftop sign.
function buildAtriumEmporium(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, COBBLE_WARM);
  const hwAll = m.w * 0.46;
  const hd = m.d * 0.3;
  const aw = hwAll * 0.36;
  for (const s of [-1, 1]) {
    const ww = (hwAll - aw) / 2;
    stack(f, m, () => ringAt(s * (aw + ww + 0.004), 0, ww, hd), 0.012, 0.66 * k, 7, { wall: BRICK, glass: GLASS, lit: WARM_LIT, top: STONE, office: false, masonry: true }, s + 2);
  }
  const ya = stack(f, m, () => ringAt(0, 0, aw, hd * 1.02), 0.012, 0.82 * k, 8, { wall: rgb('#d0d6dc'), glass: BLUE_GLASS, lit: WARM_LIT, top: WHITE }, 5);
  // atrium roof on the solid batch (no white blow-out at night), iron mullion rings and a lit slit on each facet
  const rb = ringAt(0, 0, aw * 0.96, hd * 0.98);
  const rt = ringAt(0, 0, aw * 0.28, hd * 0.12);
  const ry0 = ya + 0.002;
  const ry1 = ya + 0.14 * k;
  emitLoft(f, f.b.s, rb, rt, ry0, ry1, rgb('#5a7f9c'), rgb('#6d8fa8'), 0, false);
  const ringLerp = (t: number, grow: number): Ring => ringAt(0, 0, aw * (0.96 + (0.28 - 0.96) * t) + grow, hd * (0.98 + (0.12 - 0.98) * t) + grow);
  for (const t of [0.22, 0.48, 0.74]) {
    emitLoft(f, f.b.m, ringLerp(t, 0.006), ringLerp(t + 0.04, 0.006), ry0 + (ry1 - ry0) * t, ry0 + (ry1 - ry0) * (t + 0.04), IRON_LIGHT, undefined, 0, false);
  }
  crownGlow(f, rb, rt, ry0, ry1, m.on, 0.18);
  if (!m.boarded) {
    const fc: Face = { side: 0, plane: hd * 1.02 + 0.004, half: aw };
    signBoard(f, fc, -aw * 0.8, aw * 0.8, ya - 0.06, ya - 0.03, RED_PAINT, m.on, 2.8);
    awningStripes(f, { side: 0, plane: hd, half: hwAll }, -hwAll * 0.9, -aw * 1.05, 0.085, RED_PAINT, WHITE, 6, 0.05);
    awningStripes(f, { side: 0, plane: hd, half: hwAll }, aw * 1.05, hwAll * 0.9, 0.085, RED_PAINT, WHITE, 6, 0.05);
    flag(f, -hwAll * 0.9, lot.hv - 0.06, 0.24);
  }
  towerStreet(lot, m, 0);
}

// ABN AMRO-style bank (Amsterdam, Zuidas): stacked, shifted horizontal layers under a lit green-and-yellow sign band.
function buildAbnBankTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  const k = m.heightScale;
  ground(f, lot.hu, lot.hv, CONCRETE);
  const hw = m.w * 0.3;
  const hd = m.d * 0.2;
  let y = 0.012;
  const offs = [[0, 0], [0.07, 0.03], [-0.06, -0.04], [0.05, 0.05]];
  const hs = [0.28, 0.26, 0.24, 0.18];
  offs.forEach(([du, dv], i) => {
    const sk: Skin = { wall: i % 2 === 0 ? rgb('#cfd3d9') : rgb('#7c8fa4'), glass: i % 2 === 0 ? BLUE_GLASS : TEAL_GLASS, lit: COOL_LIT, top: WHITE };
    y = stack(f, m, () => ringAt(du * m.w, dv * m.w, hw * (1 - 0.06 * i), hd * (1 + 0.04 * (i % 2))), y + (i > 0 ? 0.002 : 0), hs[i] * k, 5, sk, i);
  });
  f.rbox(f.b.s, -hw * 0.5, -hd * 0.5, hw * 0.5, hd * 0.5, y, 0.03 * k, m.wc(rgb('#9aa2ae')), { top: m.wc(WHITE) });
  crownArticulation(f, offs[3][0] * m.w, offs[3][1] * m.w, hw * 0.82, hd * 1.04, y, m.wc(WHITE), m.wc(CONCRETE_DARK), m.on);
  if (!m.boarded) {
    const topOff = offs[3];
    const fc: Face = { side: 0, plane: topOff[1] * m.w + hd * 1.0 + 0.012, half: hw };
    signBoard(f, fc, topOff[0] * m.w - hw * 0.55, topOff[0] * m.w, y - 0.07, y - 0.03, GREEN_PAINT, m.on, 2.9);
    signBoard(f, fc, topOff[0] * m.w, topOff[0] * m.w + hw * 0.3, y - 0.07, y - 0.03, YELLOW_PAINT, m.on, 2.9);
    flag(f, hw + 0.04, lot.hv - 0.06, 0.24);
  }
  mast(f, m, 0, 0, y + 0.03 * k, 0.14);
  towerStreet(lot, m, 3);
}

export const DUTCH_ENTRIES: readonly WorldStyleBuilderEntry[] = [
  // D1
  { name: 'dutchBellGableHouse', label: 'Amsterdam Bell-Gable Canal House & Hoist Beam', city: 'Amsterdam', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildBellGableHouse, st: 'house' },
  { name: 'dutchZaanseGreenHouse', label: 'Zaanse Green Timber House & Windmill', city: 'Zaandam', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildZaanseGreenHouse, st: 'house' },
  { name: 'dutchFrisianFarm', label: 'Frisian Stelp Farmhouse', city: 'Utrecht', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildFrisianFarmhouse, st: 'house' },
  { name: 'dutchDelftStepGable', label: 'Delft Step-Gable House with Striped Shutters', city: 'Delft', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildDelftStepGableHouse, st: 'house' },
  { name: 'dutchCheeseWeighHouse', label: 'Cheese Weigh-House Market (Waag)', city: 'Utrecht', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildCheeseWeighHouse, st: 'market' },
  { name: 'dutchBrownCafe', label: 'Amsterdam Brown Cafe (Bruin Cafe)', city: 'Amsterdam', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildBrownCafe, st: 'tavern' },
  { name: 'dutchAmsterdamSchoolRow', label: 'Amsterdam School Brick Rowhouse', city: 'Amsterdam', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildAmsterdamSchoolRow, st: 'townhouse' },
  { name: 'dutchWassenaarThatchedVilla', label: 'Wassenaar Thatched Villa', city: 'The Hague', density: 1, skyscraper: false, theme: 'dutch_canal', fn: buildWassenaarThatchedVilla, st: 'villa' },
  // D2
  { name: 'dutchHetSchipBlock', label: 'Het Schip-Style Amsterdam School Brick Block', city: 'Amsterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildHetSchipBlock, st: 'apartment' },
  { name: 'dutchKiefhoekRow', label: 'Kiefhoek White Functionalist Housing Rows', city: 'Rotterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildKiefhoekRow, st: 'apartment' },
  { name: 'dutchCubeHouses', label: 'Tilted Cube Houses Cluster', city: 'Rotterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildCubeHouses, st: 'apartment' },
  { name: 'dutchSilodamStack', label: 'Silodam Stacked-Colour Harbour Housing', city: 'Amsterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildSilodamStack, st: 'apartment' },
  { name: 'dutchHaarlemHofje', label: 'Haarlem Hofje Almshouse Court', city: 'Haarlem', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildHaarlemHofje, st: 'townhouse' },
  { name: 'dutchDeStijlVilla', label: 'De Stijl Planes Villa (Rietveld-Style)', city: 'Utrecht', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildDeStijlVilla, st: 'villa' },
  { name: 'dutchMarkthalArch', label: 'Markthal Arched Market Hall', city: 'Rotterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildMarkthalArch, st: 'market' },
  { name: 'dutchDelftBrewery', label: 'Delft Brewery Tavern with Copper Kettles', city: 'Delft', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildDelftBreweryTavern, st: 'tavern' },
  { name: 'dutchBijenkorfStore', label: 'Bijenkorf-Style Travertine Department Store', city: 'Rotterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildBijenkorfStore, st: 'emporium' },
  { name: 'dutchGroothandelsgebouw', label: 'Groothandelsgebouw Wholesale Hall', city: 'Rotterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildGroothandelsgebouw, st: 'emporium' },
  { name: 'dutchBerlageExchange', label: 'Berlage-Style Brick Exchange', city: 'Amsterdam', density: 2, skyscraper: false, theme: 'dutch_canal', fn: buildBerlageExchange, st: 'bank' },
  // D3
  { name: 'dutchDeRotterdam', label: 'De Rotterdam Stacked Shifted Towers', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildDeRotterdam, st: 'office_tower' },
  { name: 'dutchMaastoren', label: 'Maastoren Blue Glass Slab', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildMaastoren, st: 'office_tower' },
  { name: 'dutchDelftsePoort', label: 'Delftse Poort Sawn Twin Towers', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildDelftsePoort, st: 'office_tower' },
  { name: 'dutchRembrandtTower', label: 'Rembrandt Tower Silver Antenna Slab', city: 'Amsterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildRembrandtTower, st: 'office_tower' },
  { name: 'dutchMahler4', label: 'Mahler 4 Stepped White Tower Row', city: 'Amsterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildMahler4, st: 'office_tower' },
  { name: 'dutchAdamTower', label: "A'DAM Tower Lookout & Swing", city: 'Amsterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildAdamTower, st: 'office_tower' },
  { name: 'dutchHoftoren', label: 'Hoftoren Glass Pyramid Tower', city: 'The Hague', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildHoftoren, st: 'office_tower' },
  { name: 'dutchWillemswerf', label: 'Willemswerf White Prow Tower', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildWillemswerf, st: 'office_tower' },
  { name: 'dutchTimmerhuis', label: 'Timmerhuis Pixel-Stepped Stack', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildTimmerhuis, st: 'office_tower' },
  { name: 'dutchLeaningPierTower', label: 'Wilhelminapier Leaning Office Tower', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildLeaningPierTower, st: 'office_tower' },
  { name: 'dutchRedApple', label: 'Red Apple Cantilevered Residence', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildRedApple, st: 'apartment' },
  { name: 'dutchMontevideo', label: 'Montevideo Stepped Brick & Colour Tower', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildMontevideo, st: 'apartment' },
  { name: 'dutchNewOrleansTower', label: 'New Orleans Slim Cream Residence', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildNewOrleansTower, st: 'apartment' },
  { name: 'dutchZalmhaven', label: 'Zalmhaven Twisting Tower Trio', city: 'Rotterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildZalmhaven, st: 'apartment' },
  { name: 'dutchAtriumEmporium', label: 'Glass-Atrium Department Store', city: 'Utrecht', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildAtriumEmporium, st: 'emporium' },
  { name: 'dutchAbnBankTower', label: 'ABN AMRO-Style Stacked Bank Tower', city: 'Amsterdam', density: 3, skyscraper: true, theme: 'dutch_canal', fn: buildAbnBankTower, st: 'bank' },
];
