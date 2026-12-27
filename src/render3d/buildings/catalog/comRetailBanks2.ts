/**
 * 40 more retail stores, showrooms & banks (second wave). Registered via this file's COM_RETAIL_BANKS2_CATALOG array.
 *
 * Salt band 5500-5599. Solid boxes are emitted without bottom faces (the camera never sees them, and stacked
 * footprints would otherwise z-fight). Fine props sit in detail(); rooflines stay outside it; dark lots emit nothing.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { rgb, shade, type GeoBatch, type RGB, type V3 } from '../../geoKit.ts';
import {
  FLOOR_H,
  bench,
  car,
  clockFace,
  detail,
  farOnly,
  flagPole,
  fountain,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  stripedAwning,
  weatherCol,
  type Lot,
} from '../kit.ts';
import { archFace } from '../heroKit.ts';
import { emitStrut, dayGlassTint, COOL_LIT, WARM_LIT } from '../world/shared.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import { dressed, winTrim } from './resTrim.ts';

const Y0 = 0.008;
const FH = FLOOR_H;

interface C {
  lot: Lot;
  f: Lot['f'];
  hu: number;
  hv: number;
  lit: number;
  k: (hex: string) => RGB;
}

function mk(lot: Lot): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    lit: boarded ? 0 : lot.lit,
    k: (hex: string) => weatherCol(lot, rgb(hex)),
  };
}

/** Whole-lot paving pad (top at Y0). */
function site(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.k(hex), 0, Y0);
}

/** Solid box by footprint, without a bottom face. */
function bx(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, top?: RGB): void {
  c.f.box(c.f.b.s, (u0 + u1) / 2, y, (v0 + v1) / 2, u1 - u0, h, v1 - v0, col, { top, noBottom: true });
}

/** Metal box centred on (u, v), without a bottom face. */
function mx(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB): void {
  c.f.box(c.f.b.m, u, y, v, su, sy, sv, col, { noBottom: true });
}

/** Daytime glass tint that keeps reflective glass by day and lets the shader steer the night hue. */
function glz(c: C, hex: string, cool = false): RGB {
  return dayGlassTint(c.k(hex), cool ? COOL_LIT : WARM_LIT, c.lit > 0, 0.15);
}

/** Office-band window emissive (0.12-0.228); zero on dark lots. */
function winE(c: C, k = 0.18): number {
  return c.lit > 0 ? k : 0;
}

/** n evenly spaced cell centres from a to b. */
function spread(a: number, b: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(a + ((i + 0.5) / n) * (b - a));
  return out;
}

/** n points from a to b inclusive. */
function line(a: number, b: number, n: number): number[] {
  if (n <= 1) return [(a + b) / 2];
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(a + (i / (n - 1)) * (b - a));
  return out;
}

/** Bay count for a wall width. */
function bays(w: number, pitch: number, max = 14): number {
  return Math.max(2, Math.min(max, Math.round(w / pitch)));
}

interface Side {
  cu: number;
  cv: number;
  nu: number;
  nv: number;
  w: number;
}

/** Wall centre, outward normal and width of local side d (0 +v, 1 +u, 2 -v, 3 -u) of a rect. */
function side(d: number, u0: number, v0: number, u1: number, v1: number): Side {
  if (d === 0) return { cu: (u0 + u1) / 2, cv: v1, nu: 0, nv: 1, w: u1 - u0 };
  if (d === 1) return { cu: u1, cv: (v0 + v1) / 2, nu: 1, nv: 0, w: v1 - v0 };
  if (d === 2) return { cu: (u0 + u1) / 2, cv: v0, nu: 0, nv: -1, w: u1 - u0 };
  return { cu: u0, cv: (v0 + v1) / 2, nu: -1, nv: 0, w: v1 - v0 };
}

const ALL = [0, 1, 2, 3];

/** Punched windows on the walls of a rect: one ribbon per wall far, separate panes near. */
function panes(c: C, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, pitch: number, col: RGB, o: { sides?: number[]; frac?: number; e?: number; off?: number } = {}): void {
  const f = c.f;
  const e = winE(c, o.e ?? 0.18);
  const off = o.off ?? 0.003;
  const frac = o.frac ?? 0.56;
  for (const d of o.sides ?? ALL) {
    const s = side(d, u0, v0, u1, v1);
    const n = bays(s.w, pitch);
    const w = (s.w - 0.02) / n;
    farOnly(f, () => f.face(f.b.g, s.cu, s.cv, s.nu, s.nv, -s.w / 2 + 0.02, s.w / 2 - 0.02, y0, y1, col, e, off));
    detail(f, () => {
      for (let i = 0; i < n; i++) {
        const t = -s.w / 2 + 0.01 + (i + 0.5) * w;
        f.face(f.b.g, s.cu, s.cv, s.nu, s.nv, t - (w * frac) / 2, t + (w * frac) / 2, y0, y1, col, e, off);
        winTrim(f, s.cu, s.cv, s.nu, s.nv, t - (w * frac) / 2, t + (w * frac) / 2, y0, y1, off, { trim: c.k('#e9e2cf'), noJambs: true });
      }
    });
  }
}

/** A row of arched openings on one wall (frame ring behind the glass). */
function arches(c: C, d: number, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, n: number, col: RGB, frame: RGB | null, o: { frac?: number; off?: number; e?: number; skipMid?: boolean } = {}): void {
  const f = c.f;
  const s = side(d, u0, v0, u1, v1);
  const w = s.w / n;
  const hw = (w * (o.frac ?? 0.66)) / 2;
  const off = o.off ?? 0.004;
  for (let i = 0; i < n; i++) {
    if (o.skipMid && n % 2 === 1 && i === (n - 1) / 2) continue;
    const t = -s.w / 2 + (i + 0.5) * w;
    if (frame) archFace(f, f.b.s, s.cu, s.cv, s.nu, s.nv, t, hw + 0.008, y0, y1 + 0.008, frame, 0, off, 6);
    archFace(f, f.b.g, s.cu, s.cv, s.nu, s.nv, t, hw, y0, y1, col, winE(c, o.e ?? 0.18), off + 0.003, 6);
  }
}

/** Round columns with square bases and capitals. */
function columns(c: C, us: number[], v: number, y: number, h: number, r: number, col: RGB, seg = 8): void {
  const f = c.f;
  for (const u of us) {
    f.cyl(f.b.s, u, y, v, r, h, col, seg, r * 0.9);
    bx(c, u - r * 1.3, v - r * 1.3, u + r * 1.3, v + r * 1.3, y, 0.008, shade(col, 0.92));
    bx(c, u - r * 1.4, v - r * 1.4, u + r * 1.4, v + r * 1.4, y + h - 0.009, 0.008, shade(col, 1.05));
  }
}

/** Flat disc on a wall face. */
function disc(c: C, bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, yc: number, r: number, col: RGB, e = 0, off = 0.006, seg = 14): void {
  const tu = nv;
  const tv = -nu;
  const bu = cu + nu * off;
  const bv = cv + nv * off;
  const p = (a: number): V3 => [bu + tu * Math.cos(a) * r, yc + Math.sin(a) * r, bv + tv * Math.cos(a) * r];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    c.f.tri(bat, [bu, yc, bv], p(a0), p(a1), col, e);
  }
}

/** Neon-band (0.9-2.0) sign face, only when powered; a painted panel otherwise. */
function sign(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, hex: string, off = 0.008): void {
  const f = c.f;
  if (c.lit > 0) f.face(f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, rgb(hex), 1.35, off);
  else f.face(f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, shade(c.k(hex), 0.7), 0, off);
}

/** Steady 2.5+ accent box (lanterns, braziers, strip lights), only when powered. */
function glow(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, hex: string): void {
  if (c.lit > 0) c.f.box(c.f.b.e, u, y, v, su, sy, sv, rgb(hex), { e: 2.75, noBottom: true });
}

/** Two front-corner street lamps. */
function lamps(c: C, v = 0.84, u = 0.66): void {
  lampPost(c.f, -c.hu * u, c.hv * v, Y0, 0.1, c.lit > 0);
  lampPost(c.f, c.hu * u, c.hv * v, Y0, 0.1, c.lit > 0);
}

/** Little goods stall: counter, posts and a sloped cloth. */
function stall(c: C, u: number, v: number, cloth: RGB): void {
  const f = c.f;
  bx(c, u - 0.045, v - 0.022, u + 0.045, v + 0.022, Y0, 0.032, c.k('#8a6a44'), c.k('#c99a55'));
  for (const sx of [-1, 1]) mx(c, u + sx * 0.048, Y0, v - 0.026, 0.006, 0.084, 0.006, c.k('#6a5a44'));
  f.quad(f.b.s, [u - 0.055, Y0 + 0.07, v + 0.03], [u + 0.055, Y0 + 0.07, v + 0.03], [u + 0.055, Y0 + 0.09, v - 0.028], [u - 0.055, Y0 + 0.09, v - 0.028], cloth);
}

/** Conical or polygonal cap built from triangles (no degenerate top ring). */
function cone(c: C, bat: GeoBatch, u: number, y: number, v: number, r: number, h: number, col: RGB, seg = 8, alt?: RGB): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const cc = alt && i % 2 ? alt : col;
    c.f.tri(bat, [u + Math.cos(a1) * r, y, v + Math.sin(a1) * r], [u + Math.cos(a0) * r, y, v + Math.sin(a0) * r], [u, y + h, v], shade(cc, 0.92 + 0.08 * Math.sin(a0)));
  }
}

// ============================================================================================================
// BANKS (8)
// ============================================================================================================

/** 1. Guild Treasury: tall brick guild house with a stepped gable, gilded keys and an iron-barred ground floor (after the Flemish guild halls of Antwerp and Ghent). */
function buildGuildTreasury(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#aaa294');
  const brick = c.k(stratifiedPick(['#a9533c', '#8f4a3f', '#b4714a'], lot.tx, lot.ty, 5501));
  const stone = c.k('#e9dfc4'), slate = c.k('#56606c'), gold = c.k('#d9ac3c'), iron = c.k('#343c44');
  const u0 = -hu * 0.62, u1 = hu * 0.62, v0 = -hv * 0.8, v1 = hv * 0.5;
  const H = FH * 4;
  bx(c, u0, v0, u1, v1, Y0, H, brick);
  bx(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, FH * 0.95, stone);
  for (const k of [2, 3]) bx(c, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FH * k, 0.01, stone);
  const n = bays(u1 - u0, 0.16);
  arches(c, 0, u0, v0, u1, v1, Y0 + 0.012, Y0 + FH * 0.82, n, glz(c, '#3c4c5a'), iron, { off: 0.011, frac: 0.6 });
  for (const k of [1, 2, 3]) {
    panes(c, u0, v0, u1, v1, Y0 + FH * k + 0.022, Y0 + FH * k + 0.082, 0.14, glz(c, '#44586a'), { sides: [0, 1, 3], frac: 0.48 });
  }
  // steep roof running front to back, hidden behind the stepped gables
  const top = Y0 + H;
  const rh = Math.min(0.26, (u1 - u0) * 0.34);
  pitchedRoof(f, u0 + 0.01, v0 + 0.03, u1 - 0.01, v1 - 0.03, top, rh, slate, { kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: brick });
  const steps = 5;
  for (const [gv0, gv1] of [[v1 - 0.03, v1], [v0, v0 + 0.03]]) {
    for (let i = 0; i < steps; i++) {
      const half = ((u1 - u0) / 2) * (1 - (i / steps) * 0.84);
      const y = top + (i * (rh + 0.03)) / steps;
      const sh = (rh + 0.03) / steps;
      bx(c, -half, gv0, half, gv1, y, sh, brick, stone);
      bx(c, -half - 0.006, gv0 - 0.004, -half + 0.022, gv1 + 0.004, y + sh, 0.012, stone);
      bx(c, half - 0.022, gv0 - 0.004, half + 0.006, gv1 + 0.004, y + sh, 0.012, stone);
    }
  }
  const apex = top + rh + 0.03;
  mx(c, 0, apex, v1 - 0.015, 0.008, 0.06, 0.008, gold);
  f.ellipsoid(f.b.m, 0, apex + 0.072, v1 - 0.015, 0.018, 0.018, 0.018, gold, 8, 5);
  // gilded crossed keys over the door
  disc(c, f.b.m, 0, v1, 0, 1, Y0 + H - FH * 0.02 + rh * 0.3, 0.032, gold, 0, 0.004, 10);
  for (const s of [-1, 1]) emitStrut(f, f.b.m, [s * 0.06, Y0 + FH * 0.94, v1 + 0.016], [-s * 0.06, Y0 + FH * 1.02 + 0.05, v1 + 0.016], 0.006, gold);
  glow(c, -hu * 0.4, Y0 + FH * 0.62, v1 + 0.026, 0.018, 0.028, 0.018, '#ffc46a');
  glow(c, hu * 0.4, Y0 + FH * 0.62, v1 + 0.026, 0.018, 0.028, 0.018, '#ffc46a');
  detail(f, () => {
    for (const s of [-1, 1]) {
      bx(c, s * hu * 0.74 - 0.03, v1 + 0.02, s * hu * 0.74 + 0.03, v1 + 0.08, Y0, 0.05, c.k('#7a5a3c'), gold);
      bench(f, s * hu * 0.3, hv * 0.82, true, Y0);
    }
  });
}

/** 2. Round Keep Vault: a circular stone strongroom tower inside a low guard wall, iron gate and braziers. */
function buildRoundKeepVault(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b3a68c');
  const stone = c.k(stratifiedPick(['#c2b7a0', '#b9a98c', '#aeb0ac'], lot.tx, lot.ty, 5502));
  const dark = shade(stone, 0.82), roof = c.k('#a9503a'), iron = c.k('#30363d'), gold = c.k('#d8aa3a');
  const R = Math.min(hu, hv) * 0.5;
  const tv = -hv * 0.14;
  f.cyl(f.b.s, 0, Y0, tv, R * 1.14, 0.07, dark, 16, R * 1.05, dark);
  const H = 0.46;
  f.cyl(f.b.s, 0, Y0 + 0.07, tv, R, H, stone, 16, R * 0.94, dark);
  for (const y of [0.22, 0.38]) f.cyl(f.b.s, 0, Y0 + y, tv, R * 1.01, 0.014, shade(stone, 1.1), 16, R * 1.01);
  const top = Y0 + 0.07 + H;
  f.cyl(f.b.s, 0, top + 0.002, tv, R * 1.06, 0.036, shade(stone, 1.05), 14, R * 1.06, dark);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    bx(c, Math.cos(a) * R * 0.97 - 0.022, tv + Math.sin(a) * R * 0.97 - 0.022, Math.cos(a) * R * 0.97 + 0.022, tv + Math.sin(a) * R * 0.97 + 0.022, top + 0.038, 0.042, stone, shade(stone, 1.1));
  }
  cone(c, f.b.s, 0, top + 0.05, tv, R * 0.84, 0.24, roof, 14);
  mx(c, 0, top + 0.27, tv, 0.008, 0.07, 0.008, gold);
  // gate porch with round iron vault door
  const gv = tv + R;
  bx(c, -0.09, gv - 0.06, 0.09, gv + 0.045, Y0, 0.19, shade(stone, 1.08));
  pitchedRoof(f, -0.09, gv - 0.06, 0.09, gv + 0.045, Y0 + 0.19, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: shade(stone, 1.02) });
  disc(c, f.b.m, 0, gv + 0.045, 0, 1, Y0 + 0.085, 0.062, iron, 0, 0.004);
  disc(c, f.b.m, 0, gv + 0.045, 0, 1, Y0 + 0.085, 0.024, gold, 0, 0.007, 8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    emitStrut(f, f.b.m, [Math.cos(a) * 0.05, Y0 + 0.085 + Math.sin(a) * 0.05, gv + 0.056], [-Math.cos(a) * 0.05, Y0 + 0.085 - Math.sin(a) * 0.05, gv + 0.056], 0.004, gold);
  }
  const ww = Math.max(0.017, Math.min(0.04, R * 0.085));
  [0.12, 0.265, 0.42].forEach((y, j) => {
    const rr = R * (1 - 0.06 * ((y - 0.07) / H)) * Math.cos(Math.PI / 16);
    for (let i = 0; i < 8; i++) {
      const a = ((2 * i + (j % 2) + 0.5) / 16) * Math.PI * 2;
      f.face(f.b.g, Math.cos(a) * rr, tv + Math.sin(a) * rr, Math.cos(a), Math.sin(a), -ww, ww, Y0 + y, Y0 + y + 0.068, glz(c, '#7a6440'), winE(c, 0.2), 0.005);
    }
  });
  for (const s of [-1, 1]) glow(c, s * 0.078, Y0 + 0.11, gv + 0.055, 0.018, 0.03, 0.016, '#ffc066');
  // guard wall with corner piers
  const w0 = hu * 0.86, z0 = hv * 0.86;
  const wh = 0.075;
  bx(c, -w0, -z0, w0, -z0 + 0.028, Y0, wh, dark);
  bx(c, -w0, -z0 + 0.028, -w0 + 0.028, z0 - 0.028, Y0, wh, dark);
  bx(c, w0 - 0.028, -z0 + 0.028, w0, z0 - 0.028, Y0, wh, dark);
  bx(c, -w0, z0 - 0.028, -0.12, z0, Y0, wh, dark);
  bx(c, 0.12, z0 - 0.028, w0, z0, Y0, wh, dark);
  for (const [pu, pv] of [[-w0, -z0], [w0, -z0], [-w0, z0], [w0, z0], [-0.12, z0], [0.12, z0]]) {
    const cu = Math.max(-w0 + 0.025, Math.min(w0 - 0.025, pu)), cv = Math.max(-z0 + 0.025, Math.min(z0 - 0.025, pv));
    bx(c, cu - 0.029, cv - 0.029, cu + 0.029, cv + 0.029, Y0, wh + 0.04, stone, roof);
  }
  glow(c, -0.12, Y0 + wh + 0.04, z0 - 0.029, 0.022, 0.026, 0.022, '#ffb14a');
  glow(c, 0.12, Y0 + wh + 0.04, z0 - 0.029, 0.022, 0.026, 0.022, '#ffb14a');
}

/** 3. Cloister Lending House: four arcaded wings around a garden court with a well and a little bell gable (after the Italian monti di pieta charity banks). */
function buildCloisterLendingHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#c0ab88');
  const wall = c.k(stratifiedPick(['#e3b56f', '#d99a72', '#e9d3a3'], lot.tx, lot.ty, 5503));
  const trim = c.k('#f4ecd8'), tile = c.k('#b4573a'), green = c.k('#6f9a4a');
  const a = hu * 0.86, b = hv * 0.86;
  const d = Math.min(hu, hv) * 0.34;
  const H = FH * 1.9;
  // wings: back, left, right, front (front is split by a gateway)
  const wings: Array<[number, number, number, number, boolean]> = [
    [-a, -b, a, -b + d, true],
    [-a, -b + d + 0.02, -a + d, b - d - 0.02, false],
    [a - d, -b + d + 0.02, a, b - d - 0.02, false],
    [-a, b - d, -0.07, b, true],
    [0.07, b - d, a, b, true],
  ];
  for (const [u0, v0, u1, v1, alongU] of wings) {
    bx(c, u0, v0, u1, v1, Y0, H, wall);
    pitchedRoof(f, u0, v0, u1, v1, Y0 + H, 0.075, tile, { kind: 'hip', ridgeU: alongU, overhang: 0.012 });
  }
  arches(c, 0, -a, b - d, -0.07, b, Y0 + 0.008, Y0 + FH * 0.85, bays(a - 0.07, 0.11), glz(c, '#4a5560'), trim);
  arches(c, 0, 0.07, b - d, a, b, Y0 + 0.008, Y0 + FH * 0.85, bays(a - 0.07, 0.11), glz(c, '#4a5560'), trim);
  panes(c, -a, b - d, -0.07, b, Y0 + FH * 1.15, Y0 + FH * 1.65, 0.11, glz(c, '#4a5a68'), { sides: [0, 3], frac: 0.42 });
  panes(c, 0.07, b - d, a, b, Y0 + FH * 1.15, Y0 + FH * 1.65, 0.11, glz(c, '#4a5a68'), { sides: [0, 1], frac: 0.42 });
  panes(c, -a, -b, a, -b + d, Y0 + FH * 1.15, Y0 + FH * 1.65, 0.13, glz(c, '#4a5a68'), { sides: [0], frac: 0.42 });
  // gateway with a bell gable
  bx(c, -0.085, b - d * 0.45, 0.085, b - 0.004, Y0 + FH * 1.25, H + 0.1 - FH * 1.25, trim);
  pitchedRoof(f, -0.085, b - d * 0.45, 0.085, b - 0.004, Y0 + H + 0.1, 0.06, tile, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: trim });
  disc(c, f.b.m, 0, b - 0.004, 0, 1, Y0 + H + 0.045, 0.03, c.k('#b98a32'), 0, 0.004, 10);
  glow(c, 0, Y0 + FH * 1.15, b - d * 0.3, 0.02, 0.022, 0.02, '#ffc066');
  // court garden with a well
  const ci = a - d - 0.02, cj = b - d - 0.02;
  f.flat(f.b.s, -ci, -cj, ci, cj, Y0 + 0.002, green);
  detail(f, () => {
    for (const u of line(-ci + 0.02, ci - 0.02, bays(2 * ci, 0.09, 12))) f.cyl(f.b.s, u, Y0 + 0.002, -cj + 0.008, 0.007, FH * 0.8, trim, 6, 0.006);
    bx(c, -ci + 0.012, -cj + 0.002, ci - 0.012, -cj + 0.03, Y0 + FH * 0.8 + 0.002, 0.016, tile);
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      bx(c, su * ci * 0.3, sv * cj * 0.34, su * ci * 0.8, sv * cj * 0.66, Y0, 0.02, c.k('#4f8a3a'), c.k('#6aa448'));
      f.cyl(f.b.s, su * ci * 0.55, Y0 + 0.02, sv * cj * 0.5, 0.012, 0.014, c.k('#d8603f'), 6, 0.004);
    }
  });
  f.flat(f.b.s, -0.03, -cj + 0.01, 0.03, cj - 0.01, Y0 + 0.004, c.k('#d8c8a4'));
  f.cyl(f.b.s, 0, Y0, 0, 0.042, 0.05, trim, 8, 0.042, c.k('#3d5a66'));
  for (const s of [-1, 1]) mx(c, s * 0.048, Y0, 0, 0.007, 0.11, 0.007, c.k('#4a3a30'));
  cone(c, f.b.s, 0, Y0 + 0.11, 0, 0.062, 0.04, tile, 6);
  detail(f, () => {
    for (const s of [-1, 1]) f.tree(s * ci * 0.55, -cj * 0.5, 0.4, 0.3 + s * 0.1, true, Y0 + 0.02);
  });
}

/** 4. Courtyard Draft Bank: grey-brick Chinese exchange house with upturned tile roofs, red columns and lanterns (after the Rishengchang draft bank, Pingyao). */
function buildDraftBankCourt(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#aaa191');
  const brick = c.k('#9aa0a0'), tile = c.k('#4f6a66'), red = c.k('#b03a2e'), gold = c.k('#d9ad3f'), trim = c.k('#e8e0cc');
  const a = hu * 0.86, b = hv * 0.86;
  /** hall with a flared roof: low wide eave skirt under a steeper upper roof, ridge ends kicked up */
  const hall = (u0: number, v0: number, u1: number, v1: number, h: number, ridgeU: boolean): void => {
    bx(c, u0, v0, u1, v1, Y0, h, brick);
    bx(c, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + h - 0.028, 0.02, red);
    pitchedRoof(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h, 0.04, tile, { kind: 'hip', ridgeU, overhang: 0.012 });
    const iu = (u1 - u0) * 0.14, iv = (v1 - v0) * 0.14;
    bx(c, u0 + iu, v0 + iv, u1 - iu, v1 - iv, Y0 + h + 0.022, 0.032, red);
    const top = pitchedRoof(f, u0 + iu, v0 + iv, u1 - iu, v1 - iv, Y0 + h + 0.054, 0.07, tile, { kind: 'gable', ridgeU, overhang: 0.016, gableWall: brick });
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
    for (const s of [-1, 1]) {
      const pu = ridgeU ? um + s * ((u1 - u0) / 2 - iu) : um;
      const pv = ridgeU ? vm : vm + s * ((v1 - v0) / 2 - iv);
      mx(c, pu, top - 0.01, pv, 0.022, 0.042, 0.022, gold);
    }
  };
  const d = hv * 0.42;
  hall(-a + 0.02, -b + 0.02, a - 0.02, -b + d, FH * 2.2, true);
  const wd = hu * 0.3;
  hall(-a + 0.02, -b + d + 0.07, -a + wd, b - d * 0.8, FH * 1.15, false);
  hall(a - wd, -b + d + 0.07, a - 0.02, b - d * 0.8, FH * 1.15, false);
  // front gatehouse range with red columns
  const fv0 = b - d * 0.62, fv1 = b - 0.07;
  hall(-a + 0.02, fv0, a - 0.02, fv1, FH * 1.25, true);
  columns(c, line(-a * 0.82, a * 0.82, 6), fv1 + 0.035, Y0, FH * 1.05, 0.012, red, 8);
  f.face(f.b.s, 0, fv1, 0, 1, -0.07, 0.07, Y0, Y0 + FH * 0.9, c.k('#6e241d'), 0, 0.004);
  f.face(f.b.s, 0, fv1, 0, 1, -0.085, 0.085, Y0 + FH * 0.93, Y0 + FH * 1.1, gold, 0, 0.009);
  panes(c, -a + 0.02, -b + 0.02, a - 0.02, -b + d, Y0 + FH * 1.2, Y0 + FH * 1.75, 0.12, glz(c, '#7a5a40'), { sides: [0], e: 0.2 });
  panes(c, -a + 0.02, fv0, a - 0.02, fv1, Y0 + FH * 0.3, Y0 + FH * 0.82, 0.2, glz(c, '#7a5a40'), { sides: [2], e: 0.2 });
  f.flat(f.b.s, -a + wd + 0.02, -b + d + 0.03, a - wd - 0.02, fv0 - 0.03, Y0 + 0.002, c.k('#c7bda6'));
  bx(c, -0.04, -0.04, 0.04, 0.04, Y0, 0.05, trim, gold);
  for (const u of [-a * 0.5, -a * 0.18, a * 0.18, a * 0.5]) glow(c, u, Y0 + FH * 0.74, fv1 + 0.05, 0.022, 0.028, 0.022, '#ff7a45');
}

/** 5. Jewel-Box Bank: a squat brick cube with a great half-round window in each face and a green terracotta frame (after Louis Sullivan's National Farmers' Bank, Owatonna, 1908). */
function buildJewelBoxBank(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b7ad9b');
  const brick = c.k('#b25b3a'), base = c.k('#9c5a48'), green = c.k('#4c8f6e'), gold = c.k('#d6a63e'), stone = c.k('#e6d7b4');
  const a = hu * 0.74, v0 = -hv * 0.74, v1 = hv * 0.62;
  const H = 0.52;
  bx(c, -a, v0, a, v1, Y0, H, brick);
  bx(c, -a - 0.012, v0 - 0.012, a + 0.012, v1 + 0.012, Y0, 0.12, base, stone);
  for (const d of [0, 1, 3]) {
    const s = side(d, -a, v0, a, v1);
    const r = Math.min(s.w * 0.32, 0.3);
    const y0 = Y0 + 0.14, y1 = Math.min(Y0 + 0.14 + r * 1.25, Y0 + H - 0.08);
    archFace(f, f.b.s, s.cu, s.cv, s.nu, s.nv, 0, r + 0.036, y0 - 0.018, y1 + 0.036, green, 0, 0.004, 12);
    archFace(f, f.b.s, s.cu, s.cv, s.nu, s.nv, 0, r + 0.014, y0 - 0.006, y1 + 0.014, gold, 0, 0.007, 12);
    archFace(f, f.b.g, s.cu, s.cv, s.nu, s.nv, 0, r, y0, y1, glz(c, '#4f8a86'), winE(c, 0.16), 0.01, 12);
    detail(f, () => {
      for (const t of [-0.5, 0, 0.5]) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, t * r - 0.006, t * r + 0.006, y0, y1 - Math.abs(t) * r * 0.5, green, 0, 0.014);
    });
    for (const t of [-s.w / 2 + 0.06, s.w / 2 - 0.06]) disc(c, f.b.s, s.cu + s.nv * t, s.cv - s.nu * t, s.nu, s.nv, Y0 + H - 0.075, 0.034, green, 0, 0.005, 8);
  }
  bx(c, -a - 0.008, v0 - 0.008, a + 0.008, v1 + 0.008, Y0 + H - 0.022, 0.03, green);
  bx(c, -a - 0.028, v0 - 0.028, a + 0.028, v1 + 0.028, Y0 + H + 0.008, 0.05, stone, brick);
  parapet(f, -a - 0.018, v0 - 0.018, a + 0.018, v1 + 0.018, Y0 + H + 0.058, 0.026, 0.024, green);
  bx(c, -a * 0.42, v0 * 0.4, a * 0.42, v1 * 0.4, Y0 + H + 0.058, 0.02, stone);
  for (const su of [-1, 1]) for (const [pv, sv] of [[v0, -1], [v1, 1]]) {
    const u = su * (a + 0.004), v = pv + sv * 0.004;
    bx(c, u - 0.024, v - 0.024, u + 0.024, v + 0.024, Y0 + 0.12, H - 0.142, shade(brick, 1.1));
    f.cyl(f.b.s, u, Y0 + H + 0.084, v, 0.018, 0.036, green, 6, 0.008);
  }
  detail(f, () => {
    for (let i = 0; i < 2; i++) bx(c, -0.12 + i * 0.016, v1 + 0.012, 0.12 - i * 0.016, v1 + 0.066 - i * 0.024, Y0 + i * 0.01, 0.01, stone);
    for (const u of spread(-a, a, 8)) if (Math.abs(u) > 0.13) {
      bx(c, u - 0.028, v1 + 0.026, u + 0.028, v1 + 0.058, Y0, 0.026, stone, c.k('#4f8a3a'));
    }
    for (const d of ALL) {
      const s = side(d, -a, v0, a, v1);
      for (const t of line(-s.w / 2 + 0.03, s.w / 2 - 0.03, bays(s.w, 0.06, 24))) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, t - 0.012, t + 0.012, Y0 + H - 0.05, Y0 + H - 0.028, stone, 0, 0.006);
    }
  });
  f.hip(f.b.g, 0, Y0 + H + 0.078, (v0 + v1) * 0.2, a * 0.8, (v1 - v0) * 0.34, 0.07, glz(c, '#7fb3ac'));
  // low office annex door and lanterns
  f.face(f.b.s, 0, v1 + 0.012, 0, 1, -0.05, 0.05, Y0, Y0 + 0.1, c.k('#4a2f26'), 0, 0.004);
  glow(c, -0.085, Y0 + 0.07, v1 + 0.026, 0.02, 0.03, 0.02, '#ffd28a');
  glow(c, 0.085, Y0 + 0.07, v1 + 0.026, 0.02, 0.03, 0.02, '#ffd28a');
  detail(f, () => {
    lamps(c);
    for (const s of [-1, 1]) f.tree(s * hu * 0.84, hv * 0.3, 0.36, 0.4 + s * 0.2, false, Y0);
  });
}

/** 6. Rotunda Trust: a tall domed drum ringed with columns, two low wings and a pedimented porch (after the Girard Trust building, Philadelphia). */
function buildRotundaTrust(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#bab3a2');
  const marble = c.k('#efe9da'), shadow = c.k('#d5ccb6'), dome = c.k('#8fb5a8'), bronze = c.k('#8a6a34');
  const R = Math.min(hu, hv) * 0.46;
  const vc = -hv * 0.16;
  bx(c, -hu * 0.88, vc - R * 0.7, -R * 0.8, vc + R * 0.7, Y0, FH * 2, shadow);
  bx(c, R * 0.8, vc - R * 0.7, hu * 0.88, vc + R * 0.7, Y0, FH * 2, shadow);
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? -hu * 0.88 : R * 0.8, u1 = s < 0 ? -R * 0.8 : hu * 0.88;
    parapet(f, u0, vc - R * 0.7, u1, vc + R * 0.7, Y0 + FH * 2, 0.022, 0.018, marble);
    panes(c, u0, vc - R * 0.7, u1, vc + R * 0.7, Y0 + 0.04, Y0 + FH * 1.6, 0.085, glz(c, '#46596a'), { sides: [0, s < 0 ? 3 : 1], frac: 0.42 });
  }
  f.cyl(f.b.s, 0, Y0, vc, R * 1.05, 0.05, shadow, 16, R * 1.05);
  const H = 0.36;
  f.cyl(f.b.s, 0, Y0 + 0.05, vc, R * 0.86, H, shadow, 16, R * 0.86);
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * Math.PI * 2;
    f.cyl(f.b.s, Math.cos(a) * R * 0.98, Y0 + 0.05, vc + Math.sin(a) * R * 0.98, 0.017, H, marble, 6, 0.015);
    if (i % 2 === 0) {
      const b = (i / 16) * Math.PI * 2;
      f.face(f.b.g, Math.cos(b) * R * 0.855, vc + Math.sin(b) * R * 0.855, Math.cos(b), Math.sin(b), -0.02, 0.02, Y0 + 0.12, Y0 + 0.33, glz(c, '#48606e'), winE(c), 0.008);
    }
  }
  const top = Y0 + 0.05 + H;
  f.cyl(f.b.s, 0, top, vc, R * 1.08, 0.04, marble, 16, R * 1.08, shadow);
  f.cyl(f.b.s, 0, top + 0.042, vc, R * 0.86, 0.07, marble, 16, R * 0.86, shadow);
  f.dome(f.b.s, 0, top + 0.112, vc, R * 0.82, dome, 16, 5, 0.82);
  const cap = top + 0.112 + R * 0.82 * 0.82;
  f.cyl(f.b.s, 0, cap - 0.016, vc, R * 0.18, 0.06, marble, 8, R * 0.18);
  glow(c, 0, cap + 0.044, vc, 0.03, 0.035, 0.03, '#ffdf9a');
  // pedimented porch
  const pv = vc + R * 0.9, pv1 = Math.min(hv * 0.74, pv + R * 0.6);
  bx(c, -R * 0.72, pv - 0.02, R * 0.72, pv1 + 0.02, Y0, 0.03, marble);
  columns(c, line(-R * 0.6, R * 0.6, 4), pv1 - 0.01, Y0 + 0.03, 0.24, 0.018, marble, 8);
  bx(c, -R * 0.7, pv - 0.04, R * 0.7, pv1 + 0.012, Y0 + 0.27, 0.035, marble);
  pitchedRoof(f, -R * 0.7, pv - 0.04, R * 0.7, pv1 + 0.012, Y0 + 0.305, 0.08, shadow, { kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: marble });
  f.face(f.b.s, 0, vc + R * 0.86, 0, 1, -0.045, 0.045, Y0 + 0.05, Y0 + 0.2, bronze, 0, 0.012);
  glow(c, -R * 0.84, Y0, pv1 + 0.02, 0.018, 0.045, 0.018, '#ffd9a0');
  glow(c, R * 0.84, Y0, pv1 + 0.02, 0.018, 0.045, 0.018, '#ffd9a0');
  detail(f, () => lamps(c, 0.86, 0.78));
}

/** 7. Coin-Stack Bank: round floors slipped off-centre like a pile of coins, gold rims and glass between. */
function buildCoinStackBank(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b8b6ae');
  const gold = c.k(stratifiedPick(['#d9ab3f', '#c5855a', '#b9c0c8'], lot.tx, lot.ty, 5504));
  const core = c.k('#e8e4da'), dark = shade(gold, 0.78);
  const R = Math.min(hu, hv) * 0.66;
  const n = hu > 0.9 ? 8 : 6;
  let y = Y0;
  for (let i = 0; i < n; i++) {
    const a = i * 2.1;
    const off = i === 0 ? 0 : R * 0.14;
    const cu = Math.cos(a) * off, cv = Math.sin(a) * off - hv * 0.06;
    const r = R * (i === 0 ? 0.84 : 1 - (i % 3) * 0.06);
    // shallow recess: a deeper one lets the coin rim hide the windows on big lots
    const rd = r - Math.min(r * 0.12, 0.022);
    f.cyl(f.b.g, cu, y, cv, rd, 0.082, glz(c, '#5d8a9c', true), 16, rd);
    const nw = Math.max(12, Math.min(28, Math.round((Math.PI * 2 * rd) / 0.13)));
    for (let k = 0; k < nw; k++) {
      const b = ((k + i * 0.5) / nw) * Math.PI * 2;
      const hw = (Math.PI * rd * 0.6) / nw;
      f.face(f.b.g, cu + Math.cos(b) * rd, cv + Math.sin(b) * rd, Math.cos(b), Math.sin(b), -hw, hw, y + 0.008, y + 0.072, glz(c, '#b89a66'), winE(c, 0.2), 0.004);
    }
    y += 0.082;
    f.cyl(f.b.m, cu, y, cv, r, 0.036, gold, 20, r, shade(gold, 1.1));
    f.cyl(f.b.m, cu, y + 0.012, cv, r * 1.006, 0.01, dark, 20, r * 1.006);
    y += 0.036;
  }
  // roof: skylight drum and a standing coin emblem
  const a = (n - 1) * 2.1;
  const cu = Math.cos(a) * R * 0.14, cv = Math.sin(a) * R * 0.14 - hv * 0.06;
  f.cyl(f.b.s, cu, y, cv, R * 0.44, 0.03, core, 14, R * 0.44);
  mx(c, cu, y + 0.03, cv, 0.016, 0.02, 0.016, dark);
  disc(c, f.b.m, cu, cv, 0, 1, y + 0.104, 0.062, gold, 0, 0.007, 16);
  disc(c, f.b.m, cu, cv, 0, -1, y + 0.104, 0.062, dark, 0, 0.007, 16);
  disc(c, f.b.m, cu, cv, 0, 1, y + 0.104, 0.03, shade(gold, 1.18), 0, 0.011, 10);
  glow(c, cu, y + 0.03, cv + R * 0.3, R * 0.5, 0.012, 0.014, '#ffe2a0');
  // entry canopy
  const ev = R * 0.84 - hv * 0.06;
  bx(c, -0.11, ev - 0.04, 0.11, Math.min(hv * 0.84, ev + 0.11), Y0 + 0.105, 0.018, gold);
  for (const s of [-1, 1]) mx(c, s * 0.095, Y0, Math.min(hv * 0.84, ev + 0.11) - 0.012, 0.012, 0.106, 0.012, dark);
  for (const s of [-1, 1]) glow(c, s * 0.095, Y0 + 0.062, Math.min(hv * 0.84, ev + 0.11) + 0.006, 0.022, 0.03, 0.016, '#ffc066');
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.cyl(f.b.m, s * hu * 0.68, Y0, hv * 0.72, 0.05, 0.016, gold, 12);
      f.cyl(f.b.m, s * hu * 0.68, Y0 + 0.017, hv * 0.72, 0.038, 0.016, dark, 12);
    }
  });
}

/** 8. Floating Gold Vault: a windowless gilded strongroom held on raking legs above a clear banking pavilion. */
function buildFloatingVaultBank(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a9adb2');
  const gold = c.k('#d6a83c'), pale = c.k('#f0cd6e'), steel = c.k('#e9ecee'), dark = c.k('#59616b');
  const a = hu * 0.78, b = hv * 0.62;
  // water court
  bx(c, -hu * 0.9, -hv * 0.9, hu * 0.9, hv * 0.56, Y0, 0.012, steel, c.k('#4f9fb8'));
  // glass lobby
  const l = 0.5;
  bx(c, -a * l - 0.012, -b * l - 0.012, a * l + 0.012, b * l + 0.012, Y0 + 0.012, 0.016, steel);
  f.box(f.b.g, 0, Y0 + 0.028, 0, a * 2 * l, 0.17, b * 2 * l, glz(c, '#79aebc', true), { e: winE(c, 0.19), noBottom: true });
  bx(c, -a * l - 0.02, -b * l - 0.02, a * l + 0.02, b * l + 0.02, Y0 + 0.198, 0.018, steel);
  detail(f, () => {
    for (const d of ALL) {
      const s = side(d, -a * l, -b * l, a * l, b * l);
      for (const t of line(-s.w / 2 + 0.005, s.w / 2 - 0.005, bays(s.w, 0.08, 14))) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, t - 0.004, t + 0.004, Y0 + 0.028, Y0 + 0.198, steel, 0, 0.004);
    }
    for (const v of line(b * l + 0.07, hv * 0.86, 4)) for (const su of [-1, 1]) f.cyl(f.b.m, su * 0.082, Y0 + 0.012, v, 0.008, 0.035, dark, 6, 0.008);
    for (const [u, v] of [[-0.72, -0.58], [0.7, -0.66], [-0.62, 0.3], [0.68, 0.24], [-0.3, -0.74], [0.24, -0.72]]) {
      f.cyl(f.b.s, u * hu, Y0 + 0.012, v * hv, 0.036, 0.008, c.k('#4f8f4a'), 8, 0.036);
      f.cyl(f.b.s, u * hu, Y0 + 0.021, v * hv, 0.01, 0.012, c.k('#f2c9d4'), 5, 0.004);
    }
  });
  // bridge to the street
  bx(c, -0.07, b * l, 0.07, hv * 0.92, Y0 + 0.012, 0.012, steel);
  // raking legs
  const yb = Y0 + 0.3;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      emitStrut(f, f.b.m, [su * hu * 0.86, Y0 + 0.028, sv * hv * 0.5], [su * a * 0.66, yb + 0.012, sv * b * 0.66], 0.022, dark);
    }
  }
  mx(c, 0, Y0 + 0.216, 0, 0.09, yb - Y0 - 0.216, 0.09, dark);
  // vault block
  const H = 0.34;
  f.box(f.b.m, 0, yb, 0, a * 2, H, b * 2, gold, { top: pale, noBottom: false });
  for (const d of ALL) {
    const s = side(d, -a, -b, a, b);
    const n = bays(s.w, 0.17, 8);
    const w = s.w / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 2; j++) {
        const t = -s.w / 2 + i * w;
        if ((i + j) % 2) {
          for (const q of [0.34, 0.66]) f.face(f.b.g, s.cu, s.cv, s.nu, s.nv, t + w * q - w * 0.11, t + w * q + w * 0.11, yb + 0.04 + j * (H / 2), yb + (j + 1) * (H / 2) - 0.035, glz(c, '#8a744a'), winE(c, 0.2), 0.005);
          continue;
        }
        f.face(f.b.m, s.cu, s.cv, s.nu, s.nv, t + 0.008, t + w - 0.008, yb + 0.012 + j * (H / 2), yb + (j + 1) * (H / 2) - 0.012, pale, 0, 0.004);
      }
    }
  }
  const top = yb + H;
  parapet(f, -a, -b, a, b, top, 0.028, 0.026, steel);
  detail(f, () => {
    for (const su of [-1, 1]) for (const v of spread(-b, b, 4)) mx(c, su * (a + 0.006), yb + 0.02, v, 0.008, H - 0.04, 0.01, steel);
  });
  f.cyl(f.b.m, 0, top + 0.002, 0, Math.min(a, b) * 0.48, 0.016, dark, 16);
  f.cyl(f.b.m, 0, top + 0.019, 0, Math.min(a, b) * 0.36, 0.012, pale, 16);
  for (const s of [-1, 1]) emitStrut(f, f.b.m, [-Math.min(a, b) * 0.3, top + 0.037, s * Math.min(a, b) * 0.3], [Math.min(a, b) * 0.3, top + 0.037, -s * Math.min(a, b) * 0.3], 0.008, dark);
  // vault-door emblem and slit light on the underside edge
  disc(c, f.b.m, 0, b, 0, 1, yb + H * 0.5, 0.075, dark, 0, 0.008);
  disc(c, f.b.m, 0, b, 0, 1, yb + H * 0.5, 0.034, steel, 0, 0.012, 10);
  glow(c, 0, yb - 0.008, b - 0.016, a * 1.8, 0.012, 0.016, '#ffd88a');
  // lamp standards at the door, far enough out to show past the vault overhang
  const lv = Math.max(b * l + 0.03, b - 0.1);
  for (const s of [-1, 1]) {
    mx(c, s * 0.096, Y0 + 0.012, lv, 0.01, 0.078, 0.01, dark);
    glow(c, s * 0.096, Y0 + 0.09, lv, 0.022, 0.03, 0.022, '#ffc066');
  }
  glow(c, -0.075, Y0 + 0.024, hv * 0.86, 0.012, 0.022, 0.012, '#bfe8ff');
  glow(c, 0.075, Y0 + 0.024, hv * 0.86, 0.012, 0.022, 0.012, '#bfe8ff');
}

// ============================================================================================================
// EMPORIUMS (8)
// ============================================================================================================

/** Four-sided frustum (walls lean from the lower rect to the upper one). */
function frustum(c: C, hu0: number, hv0: number, hu1: number, hv1: number, cv: number, y0: number, y1: number, col: RGB, top: RGB): void {
  const f = c.f, s = f.b.s;
  f.quad(s, [-hu0, y0, cv + hv0], [hu0, y0, cv + hv0], [hu1, y1, cv + hv1], [-hu1, y1, cv + hv1], col);
  f.quad(s, [hu0, y0, cv - hv0], [-hu0, y0, cv - hv0], [-hu1, y1, cv - hv1], [hu1, y1, cv - hv1], shade(col, 0.86));
  f.quad(s, [hu0, y0, cv + hv0], [hu0, y0, cv - hv0], [hu1, y1, cv - hv1], [hu1, y1, cv + hv1], shade(col, 0.94));
  f.quad(s, [-hu0, y0, cv - hv0], [-hu0, y0, cv + hv0], [-hu1, y1, cv + hv1], [-hu1, y1, cv - hv1], shade(col, 0.9));
  f.flat(s, -hu1, cv - hv1, hu1, cv + hv1, y1, top);
}

/** 9. Caravanserai: a walled square inn-market with domed corner towers, a tall iwan gate, bales and camels in the court (after the Silk Road khans of Persia and Anatolia). */
function buildCaravanserai(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#cbb487');
  const wall = c.k(stratifiedPick(['#d6ae76', '#c99a66', '#dcbd8a'], lot.tx, lot.ty, 5505));
  const trim = c.k('#efdfba'), tile = c.k('#2f8c96'), dark = c.k('#6a4a34');
  const a = hu * 0.82, b = hv * 0.82;
  const d = Math.min(hu, hv) * 0.22;
  const H = 0.2;
  const ranges: Array<[number, number, number, number]> = [
    [-a, -b, a, -b + d],
    [-a, -b + d + 0.004, -a + d, b - d - 0.004],
    [a - d, -b + d + 0.004, a, b - d - 0.004],
    [-a, b - d, -0.15, b],
    [0.15, b - d, a, b],
  ];
  for (const [u0, v0, u1, v1] of ranges) {
    bx(c, u0, v0, u1, v1, Y0, H, wall, shade(wall, 0.92));
    parapet(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, Y0 + H, 0.026, 0.016, trim);
  }
  // small roof domes over the stable bays
  for (const u of line(-a + d, a - d, 4)) f.dome(f.b.s, u, Y0 + H, -b + d / 2, d * 0.3, trim, 8, 3, 0.7);
  for (const v of line(-b * 0.45, b * 0.45, 3)) for (const u of [-a + d / 2, a - d / 2]) f.dome(f.b.s, u, Y0 + H, v, d * 0.3, trim, 8, 3, 0.7);
  // court-facing arches
  arches(c, 0, -a + d, -b, a - d, -b + d, Y0 + 0.008, Y0 + 0.14, bays(2 * (a - d), 0.13), dark, trim);
  arches(c, 1, -a, -b + d, -a + d, b - d, Y0 + 0.008, Y0 + 0.14, bays(2 * (b - d), 0.13), dark, trim);
  // outer shop niches
  arches(c, 0, -a, b - d, -0.15, b, Y0 + 0.008, Y0 + 0.14, bays(a - 0.15, 0.11), glz(c, '#46525c'), trim);
  arches(c, 0, 0.15, b - d, a, b, Y0 + 0.008, Y0 + 0.14, bays(a - 0.15, 0.11), glz(c, '#46525c'), trim);
  arches(c, 1, a - d, -b, a, b, Y0 + 0.008, Y0 + 0.14, bays(2 * b, 0.14), glz(c, '#46525c'), trim);
  // corner towers
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const u = su * (a - 0.02), v = sv * (b - 0.02);
      f.cyl(f.b.s, u, Y0, v, 0.072, 0.31, wall, 10, 0.064, shade(wall, 0.9));
      f.cyl(f.b.s, u, Y0 + 0.31, v, 0.077, 0.018, tile, 10, 0.077);
      f.dome(f.b.s, u, Y0 + 0.328, v, 0.064, trim, 10, 4, 1.1);
    }
  }
  // iwan gate
  const gH = 0.46;
  bx(c, -0.174, b - d - 0.01, -0.095, b + 0.012, Y0, gH, wall);
  bx(c, 0.095, b - d - 0.01, 0.174, b + 0.012, Y0, gH, wall);
  bx(c, -0.095, b - d - 0.01, 0.095, b + 0.012, Y0 + 0.3, gH - 0.3, wall);
  bx(c, -0.18, b - d - 0.02, 0.18, b + 0.016, Y0 + gH, 0.024, tile);
  f.face(f.b.s, 0, b + 0.012, 0, 1, -0.13, 0.13, Y0 + gH - 0.11, Y0 + gH - 0.035, tile, 0, 0.004);
  archFace(f, f.b.s, 0, b - d - 0.01, 0, 1, 0, 0.096, Y0, Y0 + 0.3, dark, 0, 0.004, 8);
  glow(c, 0, Y0 + 0.23, b - 0.04, 0.03, 0.04, 0.03, '#ffb866');
  for (const s of [-1, 1]) glow(c, s * 0.132, Y0 + 0.14, b + 0.022, 0.018, 0.03, 0.018, '#ffb866');
  // court: pool, bales, camels
  fountain(f, 0, 0, Math.min(hu, hv) * 0.13, Y0, c.lit > 0, true);
  detail(f, () => {
    const cloth = [c.k('#b8382f'), c.k('#2f6f8b'), c.k('#d79a2e'), c.k('#557a3a')];
    for (let i = 0; i < 8; i++) {
      const t = i * 0.83 + 0.4;
      const u = Math.cos(t) * (a - d) * 0.66, v = Math.sin(t) * (b - d) * 0.66;
      bx(c, u - 0.026, v - 0.02, u + 0.026, v + 0.02, Y0, 0.03 + (i % 3) * 0.008, cloth[i % 4]);
    }
    const hide = c.k('#a57c4c');
    for (const [u, v] of [[-(a - d) * 0.5, 0.02], [(a - d) * 0.45, (b - d) * 0.3]]) {
      for (const du of [-0.028, 0.028]) bx(c, u + du - 0.005, v - 0.012, u + du + 0.005, v + 0.012, Y0, 0.036, shade(hide, 0.85));
      bx(c, u - 0.038, v - 0.015, u + 0.038, v + 0.015, Y0 + 0.036, 0.028, hide);
      bx(c, u - 0.012, v - 0.012, u + 0.012, v + 0.012, Y0 + 0.064, 0.016, hide);
      bx(c, u + 0.038, v - 0.008, u + 0.052, v + 0.008, Y0 + 0.052, 0.046, hide);
      bx(c, u + 0.052, v - 0.009, u + 0.07, v + 0.009, Y0 + 0.084, 0.016, hide);
    }
  });
}

/** 10. Gothic Cloth Hall: long arcaded trading hall with a steep roof, pinnacled attic and a central belfry (after the Cloth Halls of Ypres and Krakow). */
function buildGothicClothHall(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b4ab98');
  const stone = c.k('#e0cfa8'), trim = c.k('#f3e9cf'), roof = c.k(stratifiedPick(['#4f6b72', '#9e4f3c', '#5d6470'], lot.tx, lot.ty, 5506));
  const gold = c.k('#d8ab3a');
  const a = hu * 0.86, v0 = -hv * 0.5, v1 = hv * 0.36;
  const H = 0.3;
  bx(c, -a, v0, a, v1, Y0, H, stone);
  // street arcade standing proud of the front
  const av = v1 + Math.min(0.11, hv * 0.2);
  const n = bays(2 * a, 0.14);
  columns(c, line(-a + 0.012, a - 0.012, n + 1), av - 0.012, Y0, 0.12, 0.012, trim, 6);
  bx(c, -a, v1, a, av, Y0 + 0.12, 0.03, trim, shade(stone, 0.9));
  arches(c, 0, -a, v0, a, v1, Y0 + 0.008, Y0 + 0.11, n, glz(c, '#48545e'), null);
  arches(c, 0, -a, v0, a, v1, Y0 + 0.17, Y0 + 0.27, n, glz(c, '#4a5c6c'), trim, { frac: 0.52 });
  arches(c, 2, -a, v0, a, v1, Y0 + 0.02, Y0 + 0.13, n, glz(c, '#48545e'), trim);
  panes(c, -a, v0, a, v1, Y0 + 0.17, Y0 + 0.26, 0.14, glz(c, '#4a5c6c'), { sides: [1, 2, 3], frac: 0.4 });
  bx(c, -a - 0.008, v0 - 0.008, a + 0.008, v1 + 0.008, Y0 + H, 0.026, trim);
  pitchedRoof(f, -a + 0.012, v0 + 0.012, a - 0.012, v1 - 0.012, Y0 + H + 0.026, 0.19, roof, { kind: 'hip', ridgeU: true, overhang: 0.004 });
  for (const u of line(-a + 0.014, a - 0.014, n + 1)) {
    bx(c, u - 0.011, v1 - 0.02, u + 0.011, v1 + 0.004, Y0 + H + 0.026, 0.05, stone);
    cone(c, f.b.s, u, Y0 + H + 0.076, v1 - 0.008, 0.017, 0.038, roof, 4);
  }
  // belfry
  const tw = Math.min(0.11, hu * 0.22);
  const tv = v1 - tw * 0.75;
  const th = 0.74;
  bx(c, -tw, tv - tw, tw, tv + tw, Y0 + H + 0.026, th - H - 0.026, stone);
  bx(c, -tw - 0.012, tv - tw - 0.012, tw + 0.012, tv + tw + 0.012, Y0 + th, 0.024, trim);
  clockFace(f, 0, tv + tw, 0, 1, Y0 + th - 0.08, tw * 0.5, c.lit > 0);
  clockFace(f, tw, tv, 1, 0, Y0 + th - 0.08, tw * 0.5, c.lit > 0);
  for (const s of [-1, 1]) for (const q of [-1, 1]) {
    mx(c, s * tw * 0.86, Y0 + th + 0.024, tv + q * tw * 0.86, 0.022, 0.07, 0.022, gold);
  }
  cone(c, f.b.s, 0, Y0 + th + 0.024, tv, tw * 1.08, 0.24, roof, 8);
  mx(c, 0, Y0 + th + 0.24, tv, 0.008, 0.08, 0.008, gold);
  for (const u of line(-a * 0.8, a * 0.8, 5)) glow(c, u, Y0 + 0.088, v1 + (av - v1) * 0.5, 0.016, 0.022, 0.016, '#ffc774');
  detail(f, () => {
    const cl = [c.k('#b23a30'), c.k('#2a6a8a'), c.k('#3b7a4f')];
    line(-a * 0.72, a * 0.72, hu > 0.9 ? 5 : 3).forEach((u, i) => stall(c, u, hv * 0.72, cl[i % 3]));
  });
}

/** 11. Merchants' Fair Tents: a ring of striped pavilions with pennants around a great central marquee. */
function buildFairTents(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b9a374');
  const cream = c.k('#f4ead0');
  const pal = stratifiedPick([['#c0392b', '#2f6f9b', '#d99a2b'], ['#7a3b8f', '#2e7d4f', '#c0392b'], ['#1f7f86', '#c4542f', '#3b5fae']], lot.tx, lot.ty, 5507).map(c.k);
  const m = Math.min(hu, hv);
  const tent = (u: number, v: number, r: number, wallH: number, roofH: number, col: RGB, open: boolean): void => {
    const seg = 10;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const mid = (a0 + a1) / 2;
      if (open && Math.sin(mid) > 0.8) continue;
      f.quad(f.b.s, [u + Math.cos(a1) * r, Y0, v + Math.sin(a1) * r], [u + Math.cos(a0) * r, Y0, v + Math.sin(a0) * r], [u + Math.cos(a0) * r, Y0 + wallH, v + Math.sin(a0) * r], [u + Math.cos(a1) * r, Y0 + wallH, v + Math.sin(a1) * r], shade(i % 2 ? col : cream, 0.9));
    }
    cone(c, f.b.s, u, Y0 + wallH, v, r * 1.14, roofH, col, seg, cream);
    mx(c, u, Y0 + wallH + roofH - 0.02, v, 0.007, 0.09, 0.007, c.k('#5a4632'));
    f.tri(f.b.s, [u + 0.004, Y0 + wallH + roofH + 0.07, v], [u + 0.074, Y0 + wallH + roofH + 0.052, v], [u + 0.004, Y0 + wallH + roofH + 0.034, v], col);
    f.tri(f.b.s, [u + 0.004, Y0 + wallH + roofH + 0.034, v], [u + 0.074, Y0 + wallH + roofH + 0.052, v], [u + 0.004, Y0 + wallH + roofH + 0.07, v], col);
  };
  tent(0, -hv * 0.2, m * 0.4, 0.15, 0.3, pal[0], true);
  glow(c, 0, Y0 + 0.11, -hv * 0.2 + m * 0.2, 0.05, 0.03, 0.02, '#ffcd7a');
  if (c.lit > 0) disc(c, f.b.g, 0, -hv * 0.2 + m * 0.24, 0, 1, Y0 + 0.07, 0.05, glz(c, '#8a5a30'), 0.2, 0.004, 8);
  const small = m * 0.2;
  tent(-hu * 0.66, -hv * 0.6, small, 0.09, 0.15, pal[1], false);
  tent(hu * 0.66, -hv * 0.6, small, 0.09, 0.15, pal[2], false);
  tent(-hu * 0.66, hv * 0.3, small, 0.09, 0.15, pal[2], false);
  tent(hu * 0.66, hv * 0.3, small, 0.09, 0.15, pal[1], false);
  // strings of lanterns from the great tent to the front poles
  for (const s of [-1, 1]) {
    mx(c, s * hu * 0.5, Y0, hv * 0.8, 0.012, 0.22, 0.012, c.k('#5a4632'));
    emitStrut(f, f.b.m, [s * hu * 0.5, Y0 + 0.22, hv * 0.8], [s * m * 0.12, Y0 + 0.34, -hv * 0.2 + m * 0.34], 0.0025, c.k('#4a4038'));
    for (const t of [0.25, 0.5, 0.75]) {
      const u = s * (hu * 0.5 + (m * 0.12 - hu * 0.5) * t);
      const y = Y0 + 0.22 + 0.12 * t, v = hv * 0.8 + (-hv * 0.2 + m * 0.34 - hv * 0.8) * t;
      glow(c, u, y - 0.03, v, 0.018, 0.024, 0.018, '#ffb050');
    }
  }
  detail(f, () => {
    stall(c, -hu * 0.22, hv * 0.62, pal[0]);
    stall(c, hu * 0.22, hv * 0.62, pal[1]);
    for (let i = 0; i < 4; i++) f.cyl(f.b.s, -hu * 0.8 + i * 0.05, Y0, hv * 0.76, 0.022, 0.045, c.k('#8a5c34'), 8, 0.022);
  });
}

/** 12. Frontier Trading Post: clapboard store with a tall false front, long porch, water tower and a loaded wagon. */
function buildFrontierPost(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b59a70');
  const wall = c.k(stratifiedPick(['#b5563e', '#5f8a7a', '#c99a46', '#7f8fa8'], lot.tx, lot.ty, 5508));
  const trim = c.k('#f1e6c9'), wood = c.k('#8a6540'), tin = c.k('#8d99a1');
  const u0 = -hu * 0.8, u1 = hu * 0.36, v0 = -hv * 0.7, v1 = hv * 0.34;
  bx(c, u0, v0, u1, v1, Y0, 0.27, wall);
  for (let k = 1; k < 5; k++) bx(c, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 - 0.03, Y0 + k * 0.05, 0.006, shade(wall, 0.84));
  pitchedRoof(f, u0, v0, u1, v1 - 0.045, Y0 + 0.27, 0.13, tin, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: wall });
  // false front with cornice and sign board
  const um = (u0 + u1) / 2, half = (u1 - u0) / 2;
  bx(c, u0 - 0.012, v1 - 0.03, u1 + 0.012, v1 + 0.004, Y0 + 0.2, 0.28, wall);
  bx(c, um - half * 0.5, v1 - 0.03, um + half * 0.5, v1 + 0.004, Y0 + 0.48, 0.07, wall);
  bx(c, u0 - 0.026, v1 - 0.038, um - half * 0.5, v1 + 0.016, Y0 + 0.48, 0.022, trim);
  bx(c, um + half * 0.5, v1 - 0.038, u1 + 0.026, v1 + 0.016, Y0 + 0.48, 0.022, trim);
  bx(c, um - half * 0.56, v1 - 0.038, um + half * 0.56, v1 + 0.016, Y0 + 0.55, 0.022, trim);
  f.face(f.b.s, um, v1 + 0.004, 0, 1, -half * 0.78, half * 0.78, Y0 + 0.34, Y0 + 0.44, trim, 0, 0.004);
  for (let i = 0; i < 6; i++) f.face(f.b.s, um, v1 + 0.004, 0, 1, -half * 0.66 + i * half * 0.22, -half * 0.66 + i * half * 0.22 + half * 0.13, Y0 + 0.365, Y0 + 0.415, c.k('#6a3426'), 0, 0.007);
  for (const q of [-0.56, 0, 0.56]) {
    f.face(f.b.s, um + q * half, v1 + 0.004, 0, 1, -half * 0.17, half * 0.17, Y0 + 0.222, Y0 + 0.325, trim, 0, 0.003);
    f.face(f.b.g, um + q * half, v1 + 0.004, 0, 1, -half * 0.13, half * 0.13, Y0 + 0.232, Y0 + 0.315, glz(c, '#7a6440'), winE(c, 0.2), 0.006);
  }
  panes(c, u0, v0, u1, v1 - 0.04, Y0 + 0.165, Y0 + 0.235, 0.12, glz(c, '#7a6440'), { sides: [1, 3], frac: 0.55, off: 0.008, e: 0.2 });
  // porch
  const pv = v1 + Math.min(0.16, hv * 0.3);
  bx(c, u0, v1, u1, pv, Y0, 0.022, wood);
  f.quad(f.b.s, [u0 - 0.014, Y0 + 0.17, pv + 0.012], [u1 + 0.014, Y0 + 0.17, pv + 0.012], [u1 + 0.014, Y0 + 0.215, v1 + 0.004], [u0 - 0.014, Y0 + 0.215, v1 + 0.004], shade(tin, 1.06));
  for (const u of line(u0 + 0.012, u1 - 0.012, 4)) mx(c, u, Y0 + 0.022, pv - 0.012, 0.012, 0.15, 0.012, trim);
  panes(c, u0, v0, u1, v1, Y0 + 0.05, Y0 + 0.14, 0.14, glz(c, '#7a6440'), { sides: [0, 1, 3], frac: 0.55, off: 0.008, e: 0.2 });
  for (const u of line(u0 + 0.012, u1 - 0.012, 4)) glow(c, u, Y0 + 0.104, pv, 0.022, 0.03, 0.014, '#ffc066');
  // water tower
  const tu = hu * 0.66, tv = -hv * 0.5, tr = Math.min(hu, hv) * 0.17;
  for (const s of [-1, 1]) for (const q of [-1, 1]) emitStrut(f, f.b.m, [tu + s * tr * 0.95, Y0, tv + q * tr * 0.95], [tu + s * tr * 0.55, Y0 + 0.34, tv + q * tr * 0.55], 0.008, wood);
  f.cyl(f.b.s, tu, Y0 + 0.32, tv, tr, 0.15, wood, 12, tr, shade(wood, 0.8));
  for (const y of [0.35, 0.43]) f.cyl(f.b.m, tu, Y0 + y, tv, tr * 1.03, 0.008, c.k('#4c535b'), 12, tr * 1.03);
  cone(c, f.b.s, tu, Y0 + 0.47, tv, tr * 1.16, 0.09, tin, 12);
  detail(f, () => {
    // wagon loaded with sacks
    const wu = hu * 0.66, wv = hv * 0.42;
    bx(c, wu - 0.05, wv - 0.085, wu + 0.05, wv + 0.085, Y0 + 0.036, 0.03, wood);
    for (const s of [-1, 1]) for (const q of [-1, 1]) {
      disc(c, f.b.m, wu + s * 0.052, wv + q * 0.056, s, 0, Y0 + 0.032, 0.03, c.k('#4a3426'), 0, 0.006, 8);
      disc(c, f.b.m, wu + s * 0.052, wv + q * 0.056, -s, 0, Y0 + 0.032, 0.03, c.k('#4a3426'), 0, 0.001, 8);
    }
    for (let i = 0; i < 4; i++) bx(c, wu - 0.035 + (i % 2) * 0.036, wv - 0.07 + i * 0.038, wu + (i % 2) * 0.036, wv - 0.038 + i * 0.038, Y0 + 0.066, 0.03 + (i % 2) * 0.012, c.k('#d8c59a'));
    for (let i = 0; i < 4; i++) f.cyl(f.b.s, u0 + 0.05 + i * 0.05, Y0 + 0.022, pv - 0.045, 0.021, 0.05, c.k('#7a5030'), 8, 0.021);
  });
}

/** 13. Qilou Arcade Emporium: tiers of pastel balconies over a deep sidewalk arcade, crowned by an ornate baroque pediment (after the arcade houses of Guangzhou and Xiamen). */
function buildQilouEmporium(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#aeaaa0');
  const wall = c.k(stratifiedPick(['#e7b8a0', '#a9cbbd', '#ecd292', '#c3c7de'], lot.tx, lot.ty, 5509));
  const trim = c.k('#f6efdc'), jade = c.k('#2f7a66'), shut = c.k('#3f6f62');
  const a = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.42;
  const deep = Math.min(0.14, hv * 0.28);
  const gH = 0.16, H = 0.58;
  bx(c, -a, v0, a, v1, Y0, gH, shade(wall, 0.9));
  bx(c, -a, v0, a, v1 + deep, Y0 + gH, H - gH, wall);
  const n = bays(2 * a, 0.2, 9);
  for (const u of line(-a + 0.02, a - 0.02, n + 1)) bx(c, u - 0.018, v1 + deep - 0.04, u + 0.018, v1 + deep - 0.002, Y0, gH, trim);
  panes(c, -a, v0, a, v1, Y0 + 0.012, Y0 + 0.12, 0.15, glz(c, '#4a5c66'), { sides: [0], frac: 0.82, e: 0.2 });
  const fv = v1 + deep;
  for (let k = 0; k < 3; k++) {
    const y = Y0 + gH + k * 0.135;
    bx(c, -a - 0.008, v0 - 0.008, a + 0.008, fv + 0.008, y, 0.016, trim);
    panes(c, -a, v0, a, fv, y + 0.04, y + 0.112, 0.1, glz(c, '#4b5a66'), { sides: ALL, frac: 0.5 });
    for (const u of spread(-a, a, n)) {
      bx(c, u - a / n * 0.62, fv + 0.008, u + a / n * 0.62, fv + 0.042, y + 0.008, 0.008, trim);
      mx(c, u, y + 0.044, fv + 0.039, (a / n) * 1.24, 0.008, 0.007, jade);
      detail(f, () => {
        for (const t of [-0.5, 0, 0.5]) mx(c, u + t * (a / n) * 1.1, y + 0.016, fv + 0.039, 0.006, 0.028, 0.006, jade);
        for (const t of [-1, 1]) f.face(f.b.s, u + t * (a / n) * 0.5, fv, 0, 1, -0.01, 0.01, y + 0.04, y + 0.112, shut, 0, 0.006);
      });
    }
  }
  const top = Y0 + H;
  parapet(f, -a - 0.006, v0 - 0.006, a + 0.006, fv + 0.006, top, 0.05, 0.02, trim);
  f.flat(f.b.s, -a + 0.016, v0 + 0.016, a - 0.016, fv - 0.016, top + 0.002, c.k('#86807a'));
  // one tiled roof per shophouse across the back, split by white party walls
  const tiles = [c.k('#b4573a'), c.k('#9a4a36'), c.k('#c4714a')];
  const nr = hu > 1.2 ? 7 : hu > 0.9 ? 5 : 3;
  const rw = (2 * a - 0.06) / nr;
  const back = v0 + (fv - v0) * 0.56;
  for (let i = 0; i < nr; i++) {
    const u0 = -a + 0.03 + i * rw;
    pitchedRoof(f, u0 + 0.022, v0 + 0.04, u0 + rw - 0.022, back, top + 0.006, 0.07 + (i % 2) * 0.028, tiles[(i + lot.tx) % 3], { kind: 'gable', ridgeU: false, overhang: 0.005, gableWall: wall });
    if (i > 0) bx(c, u0 - 0.006, v0 + 0.022, u0 + 0.006, back + 0.012, top, 0.066, trim);
  }
  // glazed light well over the shop stairs
  const su = Math.min(a * 0.3, 0.34), sv0 = back + 0.048, sv1 = fv - 0.058;
  const sky = glz(c, '#6f9ea8', true);
  bx(c, -su - 0.012, sv0 - 0.012, su + 0.012, sv1 + 0.012, top, 0.028, trim);
  f.barrelV(f.b.g, -su, su, sv0, sv1, top + 0.03, 0.062, sky, 8, winE(c, 0.14), sky);
  for (const v of line(sv0 + 0.008, sv1 - 0.008, 4)) {
    for (let i = 0; i < 8; i++) {
      const t0 = (i / 8) * Math.PI, t1 = ((i + 1) / 8) * Math.PI;
      emitStrut(f, f.b.m, [Math.cos(t0) * su, top + 0.03 + Math.sin(t0) * 0.066, v], [Math.cos(t1) * su, top + 0.03 + Math.sin(t1) * 0.066, v], 0.0035, trim);
    }
  }
  // rooftop tea pavilion on one side
  const pu = -a * 0.66, ph = a * 0.17, pz = sv0 + (sv1 - sv0) * 0.72;
  bx(c, pu - ph, sv0, pu + ph, pz, top, 0.085, shade(wall, 1.1));
  pitchedRoof(f, pu - ph, sv0, pu + ph, pz, top + 0.085, 0.06, jade, { kind: 'hip', overhang: 0.014 });
  f.face(f.b.g, pu, pz, 0, 1, -ph * 0.55, ph * 0.55, top + 0.02, top + 0.064, glz(c, '#4b5a66'), winE(c, 0.2), 0.004);
  // terrace garden and pergola on the other
  const g0 = a * 0.48, g1 = a * 0.86;
  bx(c, g0, sv0 - 0.012, g1, sv1 + 0.012, top, 0.014, c.k('#4f8a3a'), c.k('#72a94c'));
  for (const u of [g0 + 0.012, g1 - 0.012]) for (const v of [sv0 + 0.004, sv1 - 0.004]) mx(c, u, top + 0.014, v, 0.01, 0.075, 0.01, trim);
  for (const v of line(sv0, sv1, 5)) bx(c, g0, v - 0.007, g1, v + 0.007, top + 0.089, 0.01, c.k('#a9764a'));
  detail(f, () => {
    for (const u of spread(-a * 0.44, a * 0.44, 4)) {
      f.cyl(f.b.s, u, top, fv - 0.036, 0.012, 0.022, tiles[1], 6, 0.016);
      f.ellipsoid(f.b.s, u, top + 0.032, fv - 0.036, 0.016, 0.014, 0.016, c.k('#4f8a3a'), 6, 4);
    }
  });
  // baroque pediment: stepped scrolls with a round window
  const pw = Math.min(a * 0.62, 0.42);
  bx(c, -pw, fv - 0.02, pw, fv + 0.002, top + 0.05, 0.05, wall);
  bx(c, -pw * 0.62, fv - 0.02, pw * 0.62, fv + 0.002, top + 0.1, 0.055, wall);
  disc(c, f.b.s, 0, fv + 0.002, 0, 1, top + 0.155, pw * 0.34, wall, 0, 0.002, 14);
  disc(c, f.b.s, 0, fv + 0.002, 0, 1, top + 0.135, 0.046, trim, 0, 0.007);
  disc(c, f.b.g, 0, fv + 0.002, 0, 1, top + 0.135, 0.03, glz(c, '#5a7a86'), winE(c, 0.2), 0.01, 10);
  for (const s of [-1, 1]) {
    f.cyl(f.b.s, s * pw, top + 0.1, fv - 0.009, 0.022, 0.05, jade, 6, 0.008);
    f.cyl(f.b.s, s * pw * 0.62, top + 0.155, fv - 0.009, 0.018, 0.045, jade, 6, 0.006);
    mx(c, s * a * 0.92, top + 0.05, fv - 0.01, 0.026, 0.08, 0.026, jade);
  }
  for (const u of line(-a * 0.82, a * 0.82, n)) glow(c, u, Y0 + 0.1, v1 + deep * 0.5, 0.022, 0.03, 0.022, '#ff7040');
  // vertical shop signs
  for (const s of [-1, 1]) {
    mx(c, s * a * 0.56, Y0 + gH + 0.03, fv + 0.06, 0.012, 0.24, 0.036, c.k('#8c2f28'));
    sign(c, s * a * 0.56 + 0.006, fv + 0.06, 1, 0, -0.012, 0.012, Y0 + gH + 0.05, Y0 + gH + 0.25, '#ffd257', 0.002);
    sign(c, s * a * 0.56 - 0.006, fv + 0.06, -1, 0, -0.012, 0.012, Y0 + gH + 0.05, Y0 + gH + 0.25, '#ffd257', 0.002);
  }
}

/** 14. Ring Exchange: a circular two-storey arcade of shops around an open court with a glass cupola stall at its heart. */
function buildRingExchange(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b6b0a2');
  const stone = c.k(stratifiedPick(['#d9c39a', '#d2a487', '#cfc9b8'], lot.tx, lot.ty, 5510));
  const trim = c.k('#f4ecd6'), roof = c.k('#a4513b'), iron = c.k('#355e55');
  const R = Math.min(hu, hv) * 0.88, r = R * 0.56;
  const H = 0.3, seg = 18;
  const gate = (mid: number): boolean => Math.sin(mid) > 0.93;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, mid = (a0 + a1) / 2;
    const P = (rad: number, a: number, y: number): V3 => [Math.cos(a) * rad, y, Math.sin(a) * rad];
    const open = gate(mid);
    const y0 = open ? Y0 + 0.17 : Y0;
    f.quad(f.b.s, P(R, a1, y0), P(R, a0, y0), P(R, a0, Y0 + H), P(R, a1, Y0 + H), shade(stone, 0.95 + 0.05 * Math.sin(a0)));
    f.quad(f.b.s, P(r, a0, y0), P(r, a1, y0), P(r, a1, Y0 + H), P(r, a0, Y0 + H), shade(stone, 0.86));
    // sloped tile roof in two pitches
    const rm = (R + r) / 2;
    f.quad(f.b.s, P(R + 0.014, a1, Y0 + H), P(R + 0.014, a0, Y0 + H), P(rm, a0, Y0 + H + 0.09), P(rm, a1, Y0 + H + 0.09), shade(roof, 0.95 + 0.07 * Math.sin(a0 + 1)));
    f.quad(f.b.s, P(rm, a1, Y0 + H + 0.09), P(rm, a0, Y0 + H + 0.09), P(r - 0.014, a0, Y0 + H), P(r - 0.014, a1, Y0 + H), shade(roof, 0.84));
    const nu = Math.cos(mid), nv = Math.sin(mid), d = R * Math.cos(Math.PI / seg), hw = R * Math.sin(Math.PI / seg);
    if (open) {
      for (const [aa, sg] of [[a0, 1], [a1, -1]]) {
        const tn: V3 = [-Math.sin(aa) * 0.002 * sg, 0, Math.cos(aa) * 0.002 * sg];
        const A = P(sg > 0 ? r : R, aa, Y0), B = P(sg > 0 ? R : r, aa, Y0);
        f.quad(f.b.s, [A[0] + tn[0], Y0, A[2] + tn[2]], [B[0] + tn[0], Y0, B[2] + tn[2]], [B[0] + tn[0], Y0 + 0.17, B[2] + tn[2]], [A[0] + tn[0], Y0 + 0.17, A[2] + tn[2]], shade(stone, 0.8));
      }
      continue;
    }
    archFace(f, f.b.g, nu * d, nv * d, nu, nv, 0, hw * 0.66, Y0 + 0.012, Y0 + 0.14, glz(c, '#4a5862'), winE(c, 0.2), 0.004, 6);
    f.face(f.b.g, nu * d, nv * d, nu, nv, -hw * 0.46, hw * 0.46, Y0 + 0.19, Y0 + 0.265, glz(c, '#48606e'), winE(c), 0.004);
  }
  f.cyl(f.b.s, 0, Y0, 0, r * 0.62, 0.008, c.k('#d8cdb0'), 16);
  // central cupola stall
  const cr = r * 0.36;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    mx(c, Math.cos(a) * cr, Y0 + 0.008, Math.sin(a) * cr, 0.012, 0.3, 0.012, iron);
  }
  f.cyl(f.b.s, 0, Y0 + 0.308, 0, cr * 1.12, 0.024, trim, 8, cr * 1.12);
  cone(c, f.b.g, 0, Y0 + 0.332, 0, cr * 1.04, 0.14, glz(c, '#6aa2ac', true), 8);
  mx(c, 0, Y0 + 0.45, 0, 0.008, 0.09, 0.008, iron);
  glow(c, 0, Y0 + 0.24, 0, 0.05, 0.05, 0.05, '#ffd48a');
  // gate pylons
  const gu = R * Math.sin(Math.PI * 0.12), gv = R * Math.cos(Math.PI * 0.12);
  for (const s of [-1, 1]) {
    bx(c, s * gu - 0.035, gv - 0.035, s * gu + 0.035, Math.min(hv - 0.03, gv + 0.035), Y0, H + 0.1, trim);
    cone(c, f.b.s, s * gu, Y0 + H + 0.1, gv - 0.005, 0.05, 0.07, roof, 4);
    glow(c, s * gu, Y0 + 0.15, Math.min(hv - 0.026, gv + 0.038), 0.022, 0.032, 0.012, '#ffc774');
  }
}

/** 15. Basket Emporium: an office store built as a giant woven market basket with two arched handles (after the Longaberger basket building, Newark, Ohio). */
function buildBasketEmporium(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b5b2a8');
  const cane = c.k(stratifiedPick(['#c98f4e', '#b9793f', '#d6a35c'], lot.tx, lot.ty, 5511));
  const weave = shade(cane, 0.74), rim = c.k('#8a5a30'), red = c.k('#a8362c'), deck = c.k('#e8dcbc');
  const a = hu * 0.66, b = hv * 0.46;
  const H = 0.52, y1 = Y0 + 0.06 + H;
  bx(c, -a * 0.82, -b * 0.8, a * 0.82, b * 0.8, Y0, 0.06, rim);
  frustum(c, a * 0.84, b * 0.82, a, b, 0, Y0 + 0.06, y1, cane, deck);
  const at = (t: number): number => (a * 0.84 + (a - a * 0.84) * t);
  const bt = (t: number): number => (b * 0.82 + (b - b * 0.82) * t);
  const slats = bays(2 * a, 0.15, 10);
  // the slats sample the flared wall at their own end heights, so they run parallel to it (no z-fight)
  const low = 0.01 / H, high = 1 - 0.02 / H;
  for (let i = 0; i <= slats; i++) {
    const s = -1 + (2 * i) / slats;
    for (const q of [-1, 1]) emitStrut(f, f.b.s, [s * at(low) * 0.98, Y0 + 0.07, q * (bt(low) + 0.012)], [s * at(high) * 0.98, y1 - 0.02, q * (bt(high) + 0.012)], 0.009, weave);
  }
  const vs = bays(2 * b, 0.15, 7);
  for (let i = 1; i < vs; i++) {
    const s = -1 + (2 * i) / vs;
    for (const q of [-1, 1]) emitStrut(f, f.b.s, [q * (at(low) + 0.012), Y0 + 0.07, s * bt(low) * 0.96], [q * (at(high) + 0.012), y1 - 0.02, s * bt(high) * 0.96], 0.009, weave);
  }
  // lit windows between the slats; each pane leans with the flared wall
  const pane = (nu: number, nv: number, s0: number, s1: number, t0: number, t1: number): void => {
    const tu = nv, tv = -nu;
    const p = (q: number, t: number): V3 => {
      const y = Y0 + 0.06 + H * t;
      return nu === 0 ? [tu * q, y, nv * (bt(t) + 0.006)] : [nu * (at(t) + 0.006), y, tv * q];
    };
    f.quad(f.b.g, p(s0, t0), p(s1, t0), p(s1, t1), p(s0, t1), glz(c, '#76664c'), winE(c, 0.2));
  };
  for (const [nu, nv, half, n] of [[0, 1, a, slats], [0, -1, a, slats], [1, 0, b, vs], [-1, 0, b, vs]]) {
    for (let i = 0; i < n; i++) {
      const mid = (-1 + (2 * i + 1) / n) * half * 0.9, w = (half / n) * 0.52;
      for (let k = 0; k < 4; k++) pane(nu, nv, mid - w, mid + w, 0.1 + k * 0.23, 0.23 + k * 0.23);
    }
  }
  // rim
  for (const q of [-1, 1]) {
    bx(c, -a - 0.03, q * b - 0.03, a + 0.03, q * b + 0.03, y1 - 0.014, 0.046, rim);
    bx(c, q * a - 0.03, -b + 0.03, q * a + 0.03, b - 0.03, y1 - 0.014, 0.044, rim);
  }
  // two handles
  for (const q of [-1, 1]) {
    const v = q * b * 0.42;
    const span = a * 0.8, rise = 0.34, seg = 12;
    for (let i = 0; i < seg; i++) {
      const t0 = (i / seg) * Math.PI, t1 = ((i + 1) / seg) * Math.PI;
      emitStrut(f, f.b.s, [Math.cos(t0) * span, y1 + Math.sin(t0) * rise, v], [Math.cos(t1) * span, y1 + Math.sin(t1) * rise, v], 0.022, rim);
    }
    for (const s of [-1, 1]) disc(c, f.b.s, s * span, q * (b + 0.03), 0, q, y1 + 0.006, 0.034, red, 0, 0.006, 10);
  }
  bx(c, -a * 0.34, -b * 0.3, a * 0.34, b * 0.3, y1, 0.05, red);
  // entrance
  const ev = bt(0) + 0.012;
  bx(c, -0.11, ev, 0.11, Math.min(hv * 0.86, ev + 0.12), Y0 + 0.12, 0.022, red);
  f.face(f.b.g, 0, bt(0.1), 0, 1, -0.075, 0.075, Y0 + 0.01, Y0 + 0.115, glz(c, '#4a6070'), winE(c, 0.2), 0.02);
  for (const s of [-1, 1]) mx(c, s * 0.096, Y0, Math.min(hv * 0.86, ev + 0.12) - 0.012, 0.012, 0.12, 0.012, rim);
  for (const s of [-1, 1]) glow(c, s * 0.096, Y0 + 0.075, Math.min(hv * 0.86, ev + 0.12) + 0.006, 0.022, 0.03, 0.016, '#ffc066');
  detail(f, () => {
    lamps(c, 0.82, 0.8);
    for (const s of [-1, 1]) f.tree(s * hu * 0.82, -hv * 0.2, 0.42, 0.3 + s * 0.2, false, Y0);
  });
}

/** 16. Timber Gridshell Market: a rolling lattice roof of pale timber over a glass market floor, borne on tree columns. */
function buildGridshellMarket(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a7a59b');
  const timber = c.k(stratifiedPick(['#d9b27a', '#e3c598', '#c99a64'], lot.tx, lot.ty, 5512));
  const rib = shade(timber, 0.66), white = c.k('#eef0ea');
  const a = hu * 0.88, b = hv * 0.8;
  const nu = hu > 0.9 ? 14 : 10, nv = 8;
  const height = (i: number, j: number): number => {
    const x = i / nu, z = j / nv;
    return Y0 + 0.2 + 0.17 * Math.sin(x * Math.PI * 2.2 + 0.4) * Math.sin(z * Math.PI) + 0.1 * Math.sin(z * Math.PI) + 0.03 * Math.sin(x * Math.PI * 4);
  };
  const P = (i: number, j: number, dy = 0): V3 => [-a + (2 * a * i) / nu, height(i, j) + dy, -b + (2 * b * j) / nv];
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const lightPanel = (i + j) % 4 === 0;
      const col = lightPanel ? white : shade(timber, (i + j) % 2 ? 1 : 1.08);
      f.tri(f.b.s, P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), col);
      f.tri(f.b.s, P(i, j + 1), P(i + 1, j), P(i, j), col);
    }
  }
  for (let i = 0; i <= nu; i += 2) for (let j = 0; j < nv; j++) emitStrut(f, f.b.s, P(i, j, 0.008), P(i, j + 1, 0.008), 0.0065, rib);
  for (let j = 0; j <= nv; j += 2) for (let i = 0; i < nu; i++) emitStrut(f, f.b.s, P(i, j, 0.009), P(i + 1, j, 0.009), 0.0065, rib);
  // glass market hall below, held clear of the eaves
  const gu = a * 0.82, gv = b * 0.74;
  f.box(f.b.g, 0, Y0, 0, gu * 2, 0.15, gv * 2, glz(c, '#6a98a4', true), { e: winE(c, 0.18), noBottom: true });
  detail(f, () => {
    for (const d of ALL) {
      const s = side(d, -gu, -gv, gu, gv);
      for (const t of line(-s.w / 2 + 0.006, s.w / 2 - 0.006, bays(s.w, 0.17, 10))) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, t - 0.005, t + 0.005, Y0, Y0 + 0.148, white, 0, 0.004);
    }
  });
  // branching columns
  for (const i of line(1, nu - 1, 4).map(Math.round)) {
    for (const j of [0, nv]) {
      const top = P(i, j, -0.006);
      const fv = j === 0 ? -b + 0.02 : b - 0.02;
      mx(c, top[0], Y0, fv, 0.02, 0.1, 0.02, rib);
      for (const s of [-1, 1]) emitStrut(f, f.b.s, [top[0], Y0 + 0.095, fv], [top[0] + s * a / nu, height(i + s, j) - 0.008, fv], 0.008, rib);
    }
  }
  for (const u of line(-gu * 0.8, gu * 0.8, 4)) glow(c, u, Y0 + 0.125, gv + 0.02, 0.03, 0.016, 0.016, '#ffd690');
  detail(f, () => {
    const cl = [c.k('#c0442f'), c.k('#2f7f6a'), c.k('#d8952c')];
    line(-a * 0.6, a * 0.6, hu > 0.9 ? 5 : 3).forEach((u, i) => stall(c, u, hv * 0.9 - 0.03, cl[i % 3]));
  });
}

// ============================================================================================================
// BOUTIQUE ARCADES (8)
// ============================================================================================================

/** 17. Bridge of Shops: tiny pastel shops crowding a three-arched stone bridge over a canal (after the Ponte Vecchio, Florence). */
function buildShopBridge(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b9ae97');
  const stone = c.k('#cdb999'), dark = shade(stone, 0.72), trim = c.k('#efe3c6'), tile = c.k('#b4573a');
  const water = c.k('#438fa8');
  // canal running front to back under the bridge
  const cw = hv * 0.9;
  bx(c, -hu * 0.62, -cw, hu * 0.62, cw, Y0, 0.012, shade(water, 0.8), water);
  for (const s of [-1, 1]) {
    bx(c, s * hu * 0.66 - 0.03, -cw - 0.006, s * hu * 0.66 + 0.03, cw + 0.006, Y0, 0.05, stone, trim);
  }
  // bridge: piers, arches and deck
  const a = hu * 0.9, bd = Math.min(hv * 0.4, 0.34);
  const deck = 0.17;
  for (const u of [-a + 0.04, -a * 0.34, a * 0.34, a - 0.04]) bx(c, u - 0.035, -bd - 0.035, u + 0.035, bd + 0.035, Y0, deck - 0.02, dark, stone);
  bx(c, -a, -bd, a, bd, Y0 + deck - 0.035, 0.05, stone, trim);
  for (const [t0, t1] of [[-a + 0.075, -a * 0.34 - 0.035], [-a * 0.34 + 0.035, a * 0.34 - 0.035], [a * 0.34 + 0.035, a - 0.075]]) {
    const um = (t0 + t1) / 2, rw = (t1 - t0) / 2, seg = 8;
    for (const q of [-1, 1]) {
      for (let i = 0; i < seg; i++) {
        const p = (k: number): [number, number] => [um + Math.cos((k / seg) * Math.PI) * rw, Y0 + 0.02 + Math.sin((k / seg) * Math.PI) * (deck - 0.075)];
        const A = p(i), B = p(i + 1);
        emitStrut(f, f.b.s, [A[0], A[1], q * (bd - 0.004)], [B[0], B[1], q * (bd - 0.004)], 0.012, trim);
      }
    }
  }
  // shops on the deck, two rows with a passage between, jettied over the parapet
  const y = Y0 + deck + 0.015;
  const n = hu > 0.9 ? 9 : 6;
  const hues = ['#e3a85c', '#d97f5a', '#ecd089', '#c9664a', '#e8bd84', '#b9a06a'];
  const w = (2 * a - 0.04) / n;
  for (let i = 0; i < n; i++) {
    const u0 = -a + 0.02 + i * w, u1 = u0 + w - 0.006;
    const mid = Math.abs(i - (n - 1) / 2) < 1;
    for (const q of [-1, 1]) {
      const col = c.k(hues[(i * 2 + (q > 0 ? 1 : 4) + lot.tx) % hues.length]);
      const h = 0.14 + ((i * 3 + (q > 0 ? 1 : 0)) % 4) * 0.022;
      const out = bd + 0.016 + ((i + (q > 0 ? 1 : 0)) % 3) * 0.02;
      const v0 = q > 0 ? 0.05 : -out, v1 = q > 0 ? out : -0.05;
      if (mid) continue;
      bx(c, u0, v0, u1, v1, y, h, col);
      pitchedRoof(f, u0, v0, u1, v1, y + h, 0.05, tile, { kind: 'gable', ridgeU: true, overhang: 0.004, gableWall: col });
      panes(c, u0, v0, u1, v1, y + 0.03, y + 0.09, 0.07, glz(c, '#4b5a64'), { sides: q > 0 ? [0] : [2], frac: 0.6, e: 0.2 });
    }
  }
  // central open loggia with three arches and a belvedere roof
  const lw = w * (n % 2 ? 0.72 : 1.04);
  for (const q of [-1, 1]) {
    for (const u of line(-lw, lw, 4)) columns(c, [u], q * (bd - 0.02), y, 0.138, 0.011, trim, 6);
  }
  bx(c, -lw - 0.02, -bd - 0.008, lw + 0.02, bd + 0.008, y + 0.138, 0.037, trim);
  bx(c, -lw * 0.72, -bd * 0.62, lw * 0.72, bd * 0.62, y + 0.175, 0.09, stone);
  panes(c, -lw * 0.72, -bd * 0.62, lw * 0.72, bd * 0.62, y + 0.19, y + 0.245, 0.08, glz(c, '#4b5a64'), { sides: [0, 2], frac: 0.5 });
  pitchedRoof(f, -lw * 0.72, -bd * 0.62, lw * 0.72, bd * 0.62, y + 0.265, 0.07, tile, { kind: 'hip', overhang: 0.016 });
  for (const q of [-1, 1]) glow(c, 0, y + 0.1, q * (bd - 0.02), 0.026, 0.032, 0.026, '#ffc066');
  detail(f, () => {
    for (const [u, v] of [[-hu * 0.24, cw * 0.74], [hu * 0.3, -cw * 0.7]]) {
      bx(c, u - 0.022, v - 0.07, u + 0.022, v + 0.07, Y0 + 0.012, 0.018, c.k('#7a4a2c'), c.k('#a8743f'));
    }
    lamps(c, 0.86, 0.84);
  });
}

/** 18. Two-Tier Timber Rows: black-and-white gabled houses with a shopping gallery raised over the street shops (after the Chester Rows). */
function buildTimberRows(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a9a293');
  const white = c.k('#f0e8d5'), beam = c.k('#4a382d'), stone = c.k('#b8ab90');
  const roof = c.k(stratifiedPick(['#7b5448', '#5b6570', '#9a5a40'], lot.tx, lot.ty, 5513));
  const a = hu * 0.88, v0 = -hv * 0.74, v1 = hv * 0.42;
  const deep = Math.min(0.11, hv * 0.22);
  const vf = v1 + deep;
  bx(c, -a, v0, a, v1, Y0, 0.15, stone);
  bx(c, -a, v0, a, v1, Y0 + 0.15, 0.13, shade(beam, 1.5));
  bx(c, -a, v0, a, vf, Y0 + 0.28, 0.13, white);
  panes(c, -a, v0, a, v1, Y0 + 0.015, Y0 + 0.11, 0.13, glz(c, '#475662'), { sides: [0, 1, 3], frac: 0.7, e: 0.2 });
  panes(c, -a, v0, a, v1, Y0 + 0.175, Y0 + 0.25, 0.13, glz(c, '#5a5046'), { sides: [0], frac: 0.7, e: 0.2 });
  panes(c, -a, v0, a, vf, Y0 + 0.31, Y0 + 0.375, 0.1, glz(c, '#4a5a66'), { sides: ALL, frac: 0.6 });
  // gallery floor, posts and balustrade
  bx(c, -a - 0.006, v1, a + 0.006, vf + 0.006, Y0 + 0.135, 0.022, beam);
  const n = bays(2 * a, 0.14);
  for (const u of line(-a + 0.012, a - 0.012, n + 1)) {
    mx(c, u, Y0, vf - 0.012, 0.016, 0.135, 0.016, beam);
    mx(c, u, Y0 + 0.157, vf - 0.012, 0.014, 0.123, 0.014, beam);
  }
  mx(c, 0, Y0 + 0.198, vf - 0.012, 2 * a, 0.008, 0.008, beam);
  detail(f, () => {
    for (const u of spread(-a, a, n * 3)) mx(c, u, Y0 + 0.157, vf - 0.012, 0.006, 0.041, 0.006, white);
  });
  // half-timbering on the upper storey
  for (const u of line(-a + 0.005, a - 0.005, n + 1)) f.face(f.b.s, u, vf, 0, 1, -0.006, 0.006, Y0 + 0.285, Y0 + 0.408, beam, 0, 0.006);
  for (const y of [0.283, 0.393]) f.face(f.b.s, 0, vf, 0, 1, -a, a, Y0 + y, Y0 + y + 0.013, beam, 0, 0.008);
  // row of gables of different heights
  const g = hu > 0.9 ? 5 : 3;
  const gw = (2 * a) / g;
  for (let i = 0; i < g; i++) {
    const u0 = -a + i * gw, u1 = u0 + gw - 0.004;
    const h = 0.15 + ((i + lot.tx) % 2) * 0.055;
    pitchedRoof(f, u0 + 0.004, v0, u1 - 0.004, vf + 0.004, Y0 + 0.41, h, i % 2 ? shade(roof, 0.88) : roof, { kind: 'gable', ridgeU: false, overhang: 0.003, gableWall: white });
    const um = (u0 + u1) / 2, z = vf + 0.009;
    emitStrut(f, f.b.s, [u0 + 0.01, Y0 + 0.416, z], [um, Y0 + 0.41 + h - 0.008, z], 0.0065, beam);
    emitStrut(f, f.b.s, [u1 - 0.01, Y0 + 0.416, z], [um, Y0 + 0.41 + h - 0.008, z], 0.0065, beam);
    f.face(f.b.g, um, z - 0.003, 0, 1, -gw * 0.11, gw * 0.11, Y0 + 0.43, Y0 + 0.43 + h * 0.36, glz(c, '#4a5a66'), winE(c, 0.2), 0.004);
    glow(c, um, Y0 + 0.232, vf - 0.05, 0.022, 0.028, 0.022, '#ffbe5e');
  }
  // stairs up to the gallery
  for (let i = 0; i < 5; i++) {
    bx(c, -a * 0.12, vf + 0.006 + (4 - i) * 0.022, a * 0.12, vf + 0.006 + (5 - i) * 0.022, Y0, 0.027 * (i + 1), stone, shade(stone, 1.15));
  }
  detail(f, () => {
    const cl = [c.k('#2f5d45'), c.k('#7a2a2a'), c.k('#273a5c')];
    spread(-a, a, g).forEach((u, i) => mx(c, u, Y0 + 0.1, vf + 0.012, 0.075, 0.028, 0.006, cl[i % 3]));
  });
}

/** 19. Regency Crescent Arcade: a curved stucco colonnade of bow-fronted shops embracing a forecourt garden. */
function buildCrescentArcade(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b4ae9f');
  const stucco = c.k(stratifiedPick(['#f1e7cc', '#e9d5b2', '#dfe4dc'], lot.tx, lot.ty, 5514));
  const trim = c.k('#fbf7ea'), lead = c.k('#6f7b86'), gold = c.k('#c79a36');
  const R = Math.min(hu * 0.92, hv * 1.5);
  const vc = hv * 0.62;
  const depth = R * 0.3;
  const n = hu > 0.9 ? 13 : 9;
  const A0 = Math.PI * 1.04, A1 = Math.PI * 1.96;
  const sv = Math.min(1, (vc + hv * 0.88) / R);
  const P = (rad: number, a: number, y: number): V3 => [Math.cos(a) * rad, y, vc + Math.sin(a) * rad * sv];
  const H = 0.29;
  const quadOut = (A: V3, B: V3, y0: number, y1: number, col: RGB): void => f.quad(f.b.s, [A[0], y0, A[2]], [B[0], y0, B[2]], [B[0], y1, B[2]], [A[0], y1, A[2]], col);
  for (let i = 0; i < n; i++) {
    const a0 = A0 + ((A1 - A0) * i) / n, a1 = A0 + ((A1 - A0) * (i + 1)) / n, am = (a0 + a1) / 2;
    const ri = R - depth;
    // shop body set back behind the colonnade
    quadOut(P(ri + 0.05, a0, 0), P(ri + 0.05, a1, 0), Y0, Y0 + 0.14, shade(stucco, 0.8));
    quadOut(P(ri, a0, 0), P(ri, a1, 0), Y0 + 0.14, Y0 + H, stucco);
    quadOut(P(R, a1, 0), P(R, a0, 0), Y0, Y0 + H, shade(stucco, 0.88));
    f.quad(f.b.s, P(ri, a1, Y0 + H), P(R, a1, Y0 + H), P(R, a0, Y0 + H), P(ri, a0, Y0 + H), lead);
    f.quad(f.b.s, P(ri, a0, Y0 + 0.14), P(ri + 0.05, a0, Y0 + 0.14), P(ri + 0.05, a1, Y0 + 0.14), P(ri, a1, Y0 + 0.14), trim);
    // parapet blocking course
    emitStrut(f, f.b.s, P(ri + 0.006, a0, Y0 + H + 0.022), P(ri + 0.006, a1, Y0 + H + 0.022), 0.015, trim);
    emitStrut(f, f.b.s, P(R - 0.012, a0, Y0 + H + 0.016), P(R - 0.012, a1, Y0 + H + 0.016), 0.012, trim);
    // shop glass and upper window on the concave face
    const A = P(ri + 0.05, a0, 0), B = P(ri + 0.05, a1, 0);
    const lerp = (p: V3, q: V3, t: number, y: number): V3 => [p[0] + (q[0] - p[0]) * t, y, p[2] + (q[2] - p[2]) * t];
    const inward = (p: V3, d: number): V3 => [p[0] - Math.cos(am) * d, p[1], p[2] - Math.sin(am) * d];
    const pane = (p: V3, q: V3, t0: number, t1: number, y0: number, y1: number, col: RGB): void =>
      f.quad(f.b.g, inward(lerp(p, q, t0, y0), 0.004), inward(lerp(p, q, t1, y0), 0.004), inward(lerp(p, q, t1, y1), 0.004), inward(lerp(p, q, t0, y1), 0.004), col, winE(c, 0.2));
    pane(A, B, 0.12, 0.88, Y0 + 0.02, Y0 + 0.11, glz(c, '#4a5c68'));
    pane(P(ri, a0, 0), P(ri, a1, 0), 0.3, 0.7, Y0 + 0.17, Y0 + 0.26, glz(c, '#4c606e'));
    // column at each bay line
    const col = P(ri + 0.008, a0, 0);
    f.cyl(f.b.s, col[0], Y0, col[2], 0.012, 0.14, trim, 6, 0.01);
    if (i % 3 === 1) {
      const lamp = P(ri + 0.026, am, 0);
      glow(c, lamp[0], Y0 + 0.104, lamp[2], 0.016, 0.022, 0.016, '#ffc872');
    }
  }
  const last = P(R - depth + 0.008, A1, 0);
  f.cyl(f.b.s, last[0], Y0, last[2], 0.012, 0.14, trim, 6, 0.01);
  // end pavilions and centre temple front
  for (const a of [A0, A1]) {
    const p = P(R - depth / 2, a, 0);
    const w = depth * 0.42;
    const u = Math.max(-hu + 0.04 + w, Math.min(hu - 0.04 - w, p[0]));
    bx(c, u - w, p[2] - w, u + w, p[2] + w, Y0, H + 0.075, stucco);
    pitchedRoof(f, u - w, p[2] - w, u + w, p[2] + w, Y0 + H + 0.075, 0.08, lead, { kind: 'hip', overhang: 0.012 });
    f.face(f.b.g, u, p[2] + w, 0, 1, -w * 0.5, w * 0.5, Y0 + 0.02, Y0 + 0.13, glz(c, '#4a5c68'), winE(c, 0.2), 0.004);
  }
  const mid = P(R - depth, Math.PI * 1.5, 0)[2];
  bx(c, -0.1, mid - 0.1, 0.1, mid + 0.012, Y0 + H + 0.038, 0.05, stucco);
  f.dome(f.b.s, 0, Y0 + H + 0.088, mid - 0.045, 0.07, lead, 10, 4, 1);
  mx(c, 0, Y0 + H + 0.154, mid - 0.045, 0.008, 0.06, 0.008, gold);
  clockFace(f, 0, mid + 0.012, 0, 1, Y0 + H + 0.063, 0.022, c.lit > 0);
  // forecourt garden
  f.cyl(f.b.s, 0, Y0, hv * 0.34, Math.min(hu, hv) * 0.24, 0.01, c.k('#6f9a48'), 18);
  fountain(f, 0, hv * 0.34, Math.min(hu, hv) * 0.11, Y0 + 0.011, c.lit > 0, true);
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.tree(s * hu * 0.42, hv * 0.64, 0.45, 0.3 + s * 0.15, false, Y0);
      bench(f, s * hu * 0.18, hv * 0.76, true, Y0);
    }
  });
}

/** 20. Tiled Patio Arcade: two tiers of slender arches around a blue-tiled fountain court under green roofs (after the alcaiceria silk markets of Andalusia). */
function buildTiledPatioArcade(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#c3a987');
  const lime = c.k('#f4ead5'), red = c.k('#b7543c'), green = c.k('#3f8a6a'), blue = c.k('#2c6f9e'), ochre = c.k('#d9a441');
  const a = hu * 0.86, b = hv * 0.86;
  const d = Math.min(hu, hv) * 0.32;
  const H = 0.27;
  const wings: Array<[number, number, number, number, boolean, number]> = [
    [-a, -b, a, -b + d, true, H + 0.06],
    [-a, -b + d + 0.012, -a + d, b - 0.012, false, H],
    [a - d, -b + d + 0.012, a, b - 0.012, false, H],
  ];
  for (const [u0, v0, u1, v1, alongU, h] of wings) {
    bx(c, u0, v0, u1, v1, Y0, h, lime);
    bx(c, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, Y0 + 0.13, 0.014, red);
    pitchedRoof(f, u0, v0, u1, v1, Y0 + h, 0.07, green, { kind: 'hip', ridgeU: alongU, overhang: 0.014 });
  }
  const court = a - d;
  const nb = bays(2 * court, 0.1);
  arches(c, 0, -court, -b, court, -b + d, Y0 + 0.008, Y0 + 0.12, nb, glz(c, '#48606c'), red, { frac: 0.72, e: 0.2 });
  arches(c, 0, -court, -b, court, -b + d, Y0 + 0.165, Y0 + 0.27, nb, glz(c, '#48606c'), ochre, { frac: 0.6 });
  const ns = bays(b * 2 - d - 0.03, 0.1);
  for (const [s, u0, u1] of [[1, -a, -a + d], [3, a - d, a]]) {
    arches(c, s, u0, -b + d + 0.012, u1, b - 0.012, Y0 + 0.008, Y0 + 0.12, ns, glz(c, '#48606c'), red, { frac: 0.72, e: 0.2 });
    arches(c, s, u0, -b + d + 0.012, u1, b - 0.012, Y0 + 0.165, Y0 + 0.245, ns, glz(c, '#48606c'), ochre, { frac: 0.6 });
  }
  for (const [u0, u1] of [[-a, -a + d], [a - d, a]]) {
    arches(c, 0, u0, -b, u1, b - 0.012, Y0 + 0.008, Y0 + 0.12, 2, glz(c, '#48606c'), red);
  }
  // screen wall with the great horseshoe gate across the front
  for (const s of [-1, 1]) {
    bx(c, s * 0.08, b - 0.06, s * court, b - 0.02, Y0, 0.11, lime, red);
    bx(c, s * 0.08 - 0.03, b - 0.075, s * 0.08 + 0.03, b - 0.006, Y0, 0.25, lime);
    cone(c, f.b.s, s * 0.08, Y0 + 0.25, b - 0.04, 0.046, 0.06, green, 4);
    glow(c, s * 0.08, Y0 + 0.15, b + 0.002, 0.018, 0.028, 0.012, '#ffc46a');
  }
  bx(c, -0.05, b - 0.062, 0.05, b - 0.018, Y0 + 0.19, 0.05, ochre);
  disc(c, f.b.s, 0, b - 0.018, 0, 1, Y0 + 0.215, 0.018, blue, 0, 0.004, 8);
  // tiled court
  const ci = court - 0.015, cj0 = -b + d + 0.015, cj1 = b - 0.085;
  const tn = 6;
  for (let i = 0; i < tn; i++) {
    for (let j = 0; j < tn; j++) {
      const u0 = -ci + (2 * ci * i) / tn, v0 = cj0 + ((cj1 - cj0) * j) / tn;
      f.flat(f.b.s, u0, v0, u0 + (2 * ci) / tn, v0 + (cj1 - cj0) / tn, Y0 + 0.002, (i + j) % 2 ? blue : c.k('#e8e0cc'));
    }
  }
  fountain(f, 0, (cj0 + cj1) / 2, Math.min(ci, (cj1 - cj0) / 2) * 0.42, Y0 + 0.003, c.lit > 0, true);
  detail(f, () => {
    for (const s of [-1, 1]) {
      for (const t of [0.22, 0.78]) {
        const u = s * ci * 0.72, v = cj0 + (cj1 - cj0) * t;
        f.cyl(f.b.s, u, Y0 + 0.003, v, 0.02, 0.03, red, 6, 0.028);
        f.ellipsoid(f.b.s, u, Y0 + 0.056, v, 0.028, 0.03, 0.028, c.k('#4f8a3a'), 8, 4);
      }
    }
  });
}

/** 21. Lantern Shopping Street: two rows of narrow shops under a high arched canopy with a great entrance gate and paper lanterns (after Japanese shotengai arcades). */
function buildLanternShotengai(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#9d9a94');
  const frame = c.k('#e8ebee'), red = c.k('#c2392e');
  const hues = ['#e8d3a8', '#b9ccd4', '#e6b7a0', '#c7d3ac', '#d9c3dd', '#f0e4c4'];
  const a = hu * 0.88, v0 = -hv * 0.86, v1 = hv * 0.72;
  const pw = a * 0.36;
  const n = hv > 0.9 ? 7 : 4;
  const d = (v1 - v0) / n;
  for (let i = 0; i < n; i++) {
    for (const s of [-1, 1]) {
      const u0 = s < 0 ? -a : pw, u1 = s < 0 ? -pw : a;
      const vv0 = v0 + i * d, vv1 = vv0 + d - 0.008;
      const h = 0.21 + ((i * 2 + (s > 0 ? 1 : 0) + lot.ty) % 3) * 0.035;
      const col = c.k(hues[(i * 2 + (s > 0 ? 1 : 0) + lot.tx) % hues.length]);
      bx(c, u0, vv0, u1, vv1, Y0, h, col);
      parapet(f, u0 + 0.004, vv0 + 0.004, u1 - 0.004, vv1 - 0.004, Y0 + h, 0.022, 0.012, frame);
      panes(c, u0, vv0, u1, vv1, Y0 + 0.14, Y0 + 0.19, 0.09, glz(c, '#475866'), { sides: [s < 0 ? 3 : 1], frac: 0.6 });
      panes(c, u0, vv0, u1, vv1, Y0 + 0.015, Y0 + 0.095, 0.11, glz(c, '#4a5a64'), { sides: [s < 0 ? 1 : 3], frac: 0.75, e: 0.2 });
      detail(f, () => mx(c, (u0 + u1) / 2, Y0 + h, (vv0 + vv1) / 2, 0.06, 0.03, 0.045, c.k('#aeb6bd')));
    }
  }
  // end shopfronts on the street side
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? -a : pw, u1 = s < 0 ? -pw : a;
    panes(c, u0, v0, u1, v1 - 0.008, Y0 + 0.015, Y0 + 0.1, 0.13, glz(c, '#4a5a64'), { sides: [0], frac: 0.8, e: 0.2 });
    stripedAwning(f, 0, u0 + 0.012, u1 - 0.012, v1 - 0.008, Y0 + 0.125, 0.055, red, c.k('#f4ead4'), 0.022);
  }
  // high arched canopy
  const spring = 0.36, rise = pw * 0.6;
  f.barrelV(f.b.g, -pw - 0.012, pw + 0.012, v0 + 0.01, v1 - 0.03, Y0 + spring, rise, glz(c, '#8fb8c2', true), 10, winE(c, 0.14));
  for (const v of line(v0 + 0.015, v1 - 0.035, Math.max(4, Math.round((v1 - v0) / 0.2)))) {
    for (let i = 0; i < 10; i++) {
      const t0 = (i / 10) * Math.PI, t1 = ((i + 1) / 10) * Math.PI;
      const k = 1 + 0.009 / rise, rx = (pw + 0.012) * k, ry = rise * k;
      emitStrut(f, f.b.m, [Math.cos(t0) * rx, Y0 + spring + Math.sin(t0) * ry, v], [Math.cos(t1) * rx, Y0 + spring + Math.sin(t1) * ry, v], 0.0055, frame);
    }
    for (const s of [-1, 1]) mx(c, s * (pw - 0.012), Y0, v, 0.012, spring + 0.004, 0.012, frame);
  }
  // entrance gate
  for (const s of [-1, 1]) mx(c, s * (pw - 0.004), Y0, v1 + 0.008, 0.036, spring + 0.06, 0.036, red);
  mx(c, 0, Y0 + spring - 0.02, v1 + 0.008, 2 * pw + 0.08, 0.09, 0.03, red);
  sign(c, 0, v1 + 0.023, 0, 1, -pw * 0.82, pw * 0.82, Y0 + spring - 0.002, Y0 + spring + 0.052, '#ffd04a');
  disc(c, f.b.m, 0, v1 + 0.008, 0, 1, Y0 + spring + 0.1, 0.046, frame, 0, 0.006);
  disc(c, f.b.m, 0, v1 + 0.008, 0, 1, Y0 + spring + 0.1, 0.028, red, 0, 0.01, 10);
  for (const v of spread(v0 + 0.06, v1 - 0.06, hv > 0.9 ? 5 : 3)) {
    for (const s of [-1, 1]) glow(c, s * pw * 0.55, Y0 + 0.22, v, 0.028, 0.038, 0.028, '#ff6a3c');
  }
  detail(f, () => {
    for (const s of [-1, 1]) {
      mx(c, s * a * 0.64, Y0, hv * 0.82, 0.014, 0.19, 0.014, frame);
      mx(c, s * a * 0.64 + 0.028, Y0 + 0.07, hv * 0.82, 0.038, 0.11, 0.006, s < 0 ? red : c.k('#2b5f9c'));
    }
  });
}

/** 22. Spiral Walk Arcade: open shop galleries climbing in one continuous ramp around a sunken court (after Ssamziegil, Seoul). */
function buildSpiralWalk(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#aaa8a2');
  const wall = c.k(stratifiedPick(['#b9794f', '#8c9aa4', '#c9b07c'], lot.tx, lot.ty, 5515));
  const slab = c.k('#eeeae0'), rail = c.k('#3f4a52'), green = c.k('#6c9a48');
  const a = hu * 0.86, b = hv * 0.86;
  const d = Math.min(hu, hv) * 0.3;
  const lv = 0.13;
  // ramp: three turns of four runs, each run climbing a quarter level
  type Run = { u0: number; v0: number; u1: number; v1: number; side: number };
  const runs: Run[] = [
    { u0: -a, v0: -b, u1: a - d - 0.004, v1: -b + d, side: 0 },
    { u0: a - d, v0: -b, u1: a, v1: b - d - 0.004, side: 3 },
    { u0: -a + d + 0.004, v0: b - d, u1: a, v1: b, side: 2 },
    { u0: -a, v0: -b + d + 0.004, u1: -a + d, v1: b, side: 1 },
  ];
  const levels = [3, 3, 1, 2];
  runs.forEach((r, k) => {
    for (let i = 0; i < levels[k]; i++) {
      const y = Y0 + i * lv + k * 0.022;
      const base = i === 0 ? Y0 : y;
      // shop volume set back from the court behind its walkway
      const set = 0.045;
      const iu0 = r.u0 + (r.side === 3 ? set : 0), iu1 = r.u1 - (r.side === 1 ? set : 0);
      const iv0 = r.v0 + (r.side === 2 ? set : 0), iv1 = r.v1 - (r.side === 0 ? set : 0);
      bx(c, iu0, iv0, iu1, iv1, base, y + lv - 0.016 - base, i % 2 ? shade(wall, 1.12) : wall);
      bx(c, r.u0 - 0.004, r.v0 - 0.004, r.u1 + 0.004, r.v1 + 0.004, y + lv - 0.016, 0.018, slab);
      panes(c, iu0, iv0, iu1, iv1, y + 0.018, y + 0.09, 0.11, glz(c, '#4c5e6a'), { sides: [r.side], frac: 0.74, e: 0.2 });
      const s = side(r.side, r.u0, r.v0, r.u1, r.v1);
      const tu = s.nv, tv = -s.nu;
      emitStrut(f, f.b.m, [s.cu + tu * (s.w / 2 - 0.008), y + lv + 0.035, s.cv + tv * (s.w / 2 - 0.008)], [s.cu - tu * (s.w / 2 - 0.008), y + lv + 0.035, s.cv - tv * (s.w / 2 - 0.008)], 0.004, rail);
      detail(f, () => {
        for (const t of line(-s.w / 2 + 0.012, s.w / 2 - 0.012, bays(s.w, 0.14, 9))) mx(c, s.cu + tu * t, y + lv + 0.002, s.cv + tv * t, 0.006, 0.033, 0.006, rail);
      });
    }
    // outer faces get their own windows
    const out = (r.side + 2) % 4;
    for (let i = 0; i < levels[k]; i++) {
      panes(c, r.u0, r.v0, r.u1, r.v1, Y0 + i * lv + k * 0.022 + 0.022, Y0 + i * lv + k * 0.022 + 0.085, 0.15, glz(c, '#50606c'), { sides: [out], frac: 0.45, off: 0.006 });
    }
    const top = Y0 + levels[k] * lv + k * 0.022 + 0.002;
    if (levels[k] > 1) bx(c, r.u0 + 0.02, r.v0 + 0.02, r.u1 - 0.02, r.v1 - 0.02, top, 0.012, slab, green);
    glow(c, (r.u0 + r.u1) / 2 + (r.side === 3 ? -d / 2 - 0.006 : r.side === 1 ? d / 2 + 0.006 : 0), Y0 + 0.08, (r.v0 + r.v1) / 2 + (r.side === 2 ? -d / 2 - 0.006 : r.side === 0 ? d / 2 + 0.006 : 0), 0.02, 0.02, 0.02, '#ffc56e');
  });
  // court tree and seats
  const m = Math.min(a, b) - d - 0.06;
  f.cyl(f.b.s, 0, Y0, 0, m * 0.55, 0.026, c.k('#8a6a48'), 10, m * 0.55, green);
  f.tree(0, 0, 0.9, 0.55, false, Y0 + 0.026);
  detail(f, () => {
    for (const s of [-1, 1]) {
      bench(f, s * m * 0.7, 0, false, Y0);
      glow(c, s * m * 0.55, Y0, m * 0.6, 0.012, 0.03, 0.012, '#ffd890');
    }
  });
}

/** 23. Outlet Village Green: a horseshoe of little gabled shop units around a lawn with a clock pylon and flags. */
function buildOutletVillage(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#c4bcaa');
  const hues = ['#e8a79a', '#9fc3c9', '#f0d27c', '#b8cf9a', '#c6b0d8', '#f2e6cc', '#e9b877'];
  const roofs = ['#5b6773', '#a4503c', '#4f7266'].map(c.k);
  const trim = c.k('#fbf6e8');
  const a = hu * 0.88, b = hv * 0.88;
  const d = Math.min(hu, hv) * 0.3;
  let k = lot.tx + lot.ty * 2;
  const unit = (u0: number, v0: number, u1: number, v1: number, front: number): void => {
    const col = c.k(hues[k % hues.length]);
    const h = 0.14 + (k % 3) * 0.028;
    const rc = roofs[k % 3];
    k++;
    bx(c, u0, v0, u1, v1, Y0, h, col);
    const ridgeU = front === 1 || front === 3;
    pitchedRoof(f, u0, v0, u1, v1, Y0 + h, 0.085, rc, { kind: 'gable', ridgeU, overhang: 0.008, gableWall: col, trim });
    panes(c, u0, v0, u1, v1, Y0 + 0.012, Y0 + 0.085, 0.08, glz(c, '#48586a'), { sides: [front], frac: 0.72, e: 0.2 });
    const s = side(front, u0, v0, u1, v1);
    f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, -s.w * 0.4, s.w * 0.4, Y0 + 0.096, Y0 + 0.122, trim, 0, 0.006);
  };
  const back = bays(2 * a, 0.24, 7);
  for (let i = 0; i < back; i++) unit(-a + (2 * a * i) / back + 0.006, -b, -a + (2 * a * (i + 1)) / back - 0.006, -b + d, 0);
  const run = b * 2 - d - 0.02;
  const ns = bays(run, 0.24, 6);
  for (let i = 0; i < ns; i++) {
    const v0 = -b + d + 0.02 + (run * i) / ns, v1 = v0 + run / ns - 0.012;
    unit(-a, v0, -a + d, v1, 1);
    unit(a - d, v0, a, v1, 3);
  }
  const ci = a - d - 0.03;
  f.flat(f.b.s, -ci, -b + d + 0.03, ci, b - 0.05, Y0 + 0.002, c.k('#79a44e'));
  f.flat(f.b.s, -0.045, -b + d + 0.04, 0.045, b - 0.02, Y0 + 0.004, c.k('#e0d5bb'));
  // clock pylon
  const pv = -hv * 0.04;
  bx(c, -0.045, pv - 0.045, 0.045, pv + 0.045, Y0, 0.4, trim);
  bx(c, -0.06, pv - 0.06, 0.06, pv + 0.06, Y0 + 0.4, 0.09, c.k('#2f6f7e'));
  clockFace(f, 0, pv + 0.06, 0, 1, Y0 + 0.445, 0.033, c.lit > 0);
  clockFace(f, 0.06, pv, 1, 0, Y0 + 0.445, 0.033, c.lit > 0);
  cone(c, f.b.s, 0, Y0 + 0.49, pv, 0.09, 0.11, roofs[1], 4);
  glow(c, 0, Y0 + 0.385, pv + 0.052, 0.07, 0.01, 0.01, '#ffe0a0');
  for (const s of [-1, 1]) {
    flagPole(f, s * ci * 0.8, b - 0.06, Y0, 0.26, c.k(s < 0 ? '#c43d35' : '#2f66b0'));
    for (const t of [-0.35, 0.35]) glow(c, s * ci * 0.45, Y0 + 0.07, t * b, 0.018, 0.022, 0.018, '#ffd58a');
  }
  detail(f, () => {
    for (const s of [-1, 1]) {
      for (const t of [-0.35, 0.35]) mx(c, s * ci * 0.45, Y0, t * b, 0.008, 0.07, 0.008, c.k('#4a525a'));
      f.tree(s * ci * 0.62, b * 0.1, 0.45, 0.4 + s * 0.2, false, Y0);
      bench(f, s * 0.11, b * 0.5, false, Y0);
    }
  });
}

/** 24. Cloud-Cushion Arcade: two white curved shop wings under a canopy of inflated cushions on branching steel columns. */
function buildCushionArcade(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a6abae');
  const white = c.k('#f1f2ee'), steel = c.k('#7d8891');
  const tint = c.k(stratifiedPick(['#bfe4ee', '#d8eec8', '#f2dbe8'], lot.tx, lot.ty, 5516));
  const a = hu * 0.88, b = hv * 0.84;
  const w = a * 0.42;
  for (const s of [-1, 1]) {
    const u0 = s < 0 ? -a : a - w, u1 = s < 0 ? -a + w : a;
    for (let i = 0; i < 3; i++) {
      const inset = i * 0.028;
      const y = Y0 + i * 0.11;
      bx(c, u0 + inset * 0.4, -b + inset, u1 - inset * 0.4, b - inset, y, 0.092, c.k('#c9d2d6'));
      bx(c, u0 + inset * 0.4 - 0.008, -b + inset - 0.008, u1 - inset * 0.4 + 0.008, b - inset + 0.008, y + 0.092, 0.018, white);
      panes(c, u0 + inset * 0.4, -b + inset, u1 - inset * 0.4, b - inset, y + 0.012, y + 0.08, 0.12, glz(c, '#527486', true), { sides: [0, 2, s < 0 ? 1 : 3], frac: 0.84, e: 0.18 });
    }
  }
  // cushion canopy
  const nu = hu > 0.9 ? 6 : 4, nv = hv > 0.9 ? 6 : 4;
  const du = (2 * a) / nu, dv = (2 * b) / nv;
  const yb = Y0 + 0.43;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      if ((i === 0 || i === nu - 1) && (j === 0 || j === nv - 1)) continue;
      const u = -a + (i + 0.5) * du, v = -b + (j + 0.5) * dv;
      const y = yb + ((i + j) % 2) * 0.035 + Math.sin((i / (nu - 1)) * Math.PI) * 0.06;
      f.ellipsoid(f.b.g, u, y, v, du * 0.47, 0.04, dv * 0.47, (i + j) % 2 ? tint : white, 10, 4, winE(c, 0.14));
    }
  }
  for (let j = 1; j < nv; j += 2) {
    const v = -b + j * dv;
    mx(c, 0, Y0, v, 0.028, 0.24, 0.028, steel);
    for (const s of [-1, 1]) {
      emitStrut(f, f.b.m, [0, Y0 + 0.235, v], [s * du * 0.95, yb + 0.02, v - dv * 0.4], 0.008, steel);
      emitStrut(f, f.b.m, [0, Y0 + 0.235, v], [s * du * 0.95, yb + 0.02, v + dv * 0.4], 0.008, steel);
    }
  }
  for (const v of line(-b * 0.7, b * 0.7, 4)) {
    for (const s of [-1, 1]) glow(c, s * (a - w - 0.02), Y0 + 0.094, v, 0.016, 0.012, 0.06, '#c8f0ff');
  }
  detail(f, () => {
    for (const v of line(-b * 0.55, b * 0.55, 3)) {
      f.cyl(f.b.s, -a * 0.2, Y0, v, 0.035, 0.03, white, 8, 0.042);
      f.ellipsoid(f.b.s, -a * 0.2, Y0 + 0.055, v, 0.036, 0.032, 0.036, c.k('#5a9444'), 8, 4);
      bench(f, a * 0.22, v, false, Y0);
    }
  });
}

// ============================================================================================================
// DEPARTMENT STORES (8)
// ============================================================================================================

/** 25. Three-Gallery Trading Rows: long pale-stone halls under three glass barrel roofs with tent-roofed towers (after GUM, Moscow). */
function buildTradingRows(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a8a59e');
  const stone = c.k(stratifiedPick(['#e6d6b4', '#dcc3b2', '#d9d3c4'], lot.tx, lot.ty, 5517));
  const trim = c.k('#f6efdc'), roof = c.k('#8a4a3e'), iron = c.k('#e7ecee'), gold = c.k('#d8ab3a');
  const a = hu * 0.88, v0 = -hv * 0.76, v1 = hv * 0.52;
  const H = 0.31;
  bx(c, -a, v0, a, v1, Y0, H, stone);
  bx(c, -a - 0.008, v0 - 0.008, a + 0.008, v1 + 0.008, Y0, 0.02, shade(stone, 0.75));
  const n = bays(2 * a, 0.12);
  arches(c, 0, -a, v0, a, v1, Y0 + 0.022, Y0 + 0.125, n, glz(c, '#4a5866'), trim, { e: 0.2 });
  arches(c, 0, -a, v0, a, v1, Y0 + 0.16, Y0 + 0.265, n, glz(c, '#4e6070'), trim, { frac: 0.56 });
  for (const s of [1, 3, 2]) {
    arches(c, s, -a, v0, a, v1, Y0 + 0.16, Y0 + 0.265, bays(s === 2 ? 2 * a : v1 - v0, 0.14), glz(c, '#4e6070'), null, { frac: 0.56 });
    panes(c, -a, v0, a, v1, Y0 + 0.04, Y0 + 0.12, 0.14, glz(c, '#4a5866'), { sides: [s], frac: 0.55 });
  }
  bx(c, -a - 0.012, v0 - 0.012, a + 0.012, v1 + 0.012, Y0 + H, 0.026, trim, shade(stone, 0.85));
  // three parallel glass vaults
  const span = (v1 - v0 - 0.04) / 3;
  const top = Y0 + H + 0.028;
  for (let i = 0; i < 3; i++) {
    const za = v0 + 0.02 + i * span + 0.012, zb = za + span - 0.024;
    f.barrelU(f.b.g, -a * 0.9, a * 0.9, za, zb, top, 0.085, glz(c, '#8ab0bc', true), 8, winE(c, 0.14), glz(c, '#6f94a0', true));
    const vm = (za + zb) / 2, rv = (zb - za) / 2;
    for (const u of line(-a * 0.9, a * 0.9, Math.max(4, Math.round(a / 0.11)))) {
      for (let k = 0; k < 8; k++) {
        const t0 = (k / 8) * Math.PI, t1 = ((k + 1) / 8) * Math.PI;
        emitStrut(f, f.b.m, [u, top + Math.sin(t0) * 0.089, vm + Math.cos(t0) * rv], [u, top + Math.sin(t1) * 0.089, vm + Math.cos(t1) * rv], 0.0032, iron);
      }
    }
  }
  // tent-roofed towers: two over the centre gate and two at the ends
  const tower = (u: number, h: number, w: number, spire: number): void => {
    bx(c, u - w, v1 - w * 2, u + w, v1 + 0.02, Y0, h, stone);
    bx(c, u - w - 0.01, v1 - w * 2 - 0.01, u + w + 0.01, v1 + 0.03, Y0 + h, 0.02, trim);
    f.hip(f.b.s, u, Y0 + h + 0.02, v1 - w + 0.01, w * 2 + 0.01, w * 2 + 0.03, spire, roof);
    mx(c, u, Y0 + h + 0.02 + spire - 0.012, v1 - w + 0.01, 0.007, 0.065, 0.007, gold);
    f.face(f.b.g, u, v1 + 0.02, 0, 1, -w * 0.45, w * 0.45, Y0 + h - 0.085, Y0 + h - 0.025, glz(c, '#4e6070'), winE(c), 0.004);
  };
  const tw = Math.min(0.055, hu * 0.1);
  tower(-0.12, 0.45, tw, 0.2);
  tower(0.12, 0.45, tw, 0.2);
  tower(-a + tw, 0.38, tw, 0.13);
  tower(a - tw, 0.38, tw, 0.13);
  bx(c, -0.12 + tw, v1 - 0.03, 0.12 - tw, v1 + 0.01, Y0 + H + 0.026, 0.07, stone);
  pitchedRoof(f, -0.12 + tw, v1 - 0.035, 0.12 - tw, v1 + 0.014, Y0 + H + 0.096, 0.055, roof, { kind: 'gable', ridgeU: false, overhang: 0.004, gableWall: stone });
  archFace(f, f.b.g, 0, v1 + 0.01, 0, 1, 0, 0.048, Y0 + 0.022, Y0 + 0.2, glz(c, '#5a4a40'), winE(c, 0.2), 0.008, 8);
  // the strings of bulbs along the cornices that light up the front at night
  if (c.lit > 0) {
    for (const y of [0.142, 0.29]) {
      for (const u of line(-a + 0.02, a - 0.02, Math.round(a * 22))) {
        if (Math.abs(Math.abs(u) - 0.12) < tw + 0.01 || Math.abs(u) > a - tw * 2) continue;
        glow(c, u, Y0 + y, v1 + 0.016, 0.009, 0.009, 0.009, '#ffd47a');
      }
    }
  }
  detail(f, () => {
    lamps(c, 0.82, 0.55);
    for (const s of [-1, 1]) bench(f, s * hu * 0.3, hv * 0.8, true, Y0);
  });
}

/** 26. Terracotta Frame Store: a white steel-frame grid with broad windows, a rounded corner drum and an ornate cast-iron base (after Sullivan's Carson Pirie Scott store, Chicago). */
function buildFrameStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#aaa69c');
  const white = c.k('#ebe6d8'), iron = c.k('#3f5248'), glass = glz(c, '#48606e'), bronze = c.k('#8a7040');
  const a = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.6;
  const R = Math.min(hu, hv) * 0.3;
  const u1 = a - R, z1 = v1 - R;
  const gH = 0.15, fh = 0.108, floors = 4;
  // two rectangles plus a round corner
  bx(c, -a, v0, u1, v1, Y0, gH, iron);
  bx(c, u1, v0, a, z1, Y0, gH, iron);
  f.cyl(f.b.s, u1, Y0, z1, R, gH, iron, 20, R);
  for (let i = 0; i < floors; i++) {
    const y = Y0 + gH + i * fh;
    bx(c, -a, v0, u1, v1, y, fh, white);
    bx(c, u1, v0, a, z1, y, fh, white);
    f.cyl(f.b.s, u1, y, z1, R, fh, white, 20, R);
    panes(c, -a, v0, u1, v1, y + 0.026, y + 0.09, 0.14, glass, { sides: [0, 3, 2], frac: 0.76 });
    panes(c, u1, v0, a, z1, y + 0.026, y + 0.09, 0.14, glass, { sides: [1, 2], frac: 0.76 });
    for (let k = 0; k < 3; k++) {
      const t = ((k + 0.5) / 3) * (Math.PI / 2);
      const nu = Math.cos(t), nv = Math.sin(t);
      const d = R * Math.cos(Math.PI / 20);
      f.face(f.b.g, u1 + nu * d, z1 + nv * d, nu, nv, -R * 0.16, R * 0.16, y + 0.018, y + 0.094, glass, winE(c), 0.008);
    }
  }
  // proud piers on the flat fronts and slender colonnettes on the drum
  const n = bays(u1 + a, 0.14);
  for (const u of line(-a + 0.009, u1 - 0.009, n + 1)) mx(c, u, Y0 + gH, v1 + 0.004, 0.012, floors * fh - 0.004, 0.012, white);
  for (let k = 0; k <= 3; k++) {
    const t = (k / 3) * (Math.PI / 2);
    f.cyl(f.b.s, u1 + Math.cos(t) * (R + 0.004), Y0 + gH, z1 + Math.sin(t) * (R + 0.004), 0.008, floors * fh, white, 6, 0.008);
  }
  // ground floor show windows and ornate ironwork band
  panes(c, -a, v0, u1, v1, Y0 + 0.016, Y0 + 0.108, 0.14, glz(c, '#6a7a78'), { sides: [0], frac: 0.84, e: 0.2 });
  panes(c, u1, v0, a, z1, Y0 + 0.016, Y0 + 0.108, 0.14, glz(c, '#6a7a78'), { sides: [1], frac: 0.84, e: 0.2 });
  bx(c, -a - 0.01, v0 - 0.01, u1 + 0.003, v1 + 0.012, Y0 + gH - 0.026, 0.03, bronze);
  bx(c, u1 + 0.003, v0 - 0.01, a + 0.012, z1 + 0.004, Y0 + gH - 0.026, 0.03, bronze);
  f.cyl(f.b.s, u1, Y0 + gH - 0.026, z1, R + 0.012, 0.03, bronze, 20, R + 0.012);
  // flat roof with projecting cornice
  const top = Y0 + gH + floors * fh;
  bx(c, -a - 0.034, v0 - 0.034, u1, v1 + 0.034, top, 0.022, white, c.k('#9a968c'));
  bx(c, u1, v0 - 0.034, a + 0.034, z1, top, 0.022, white, c.k('#9a968c'));
  f.cyl(f.b.s, u1, top, z1, R + 0.034, 0.022, white, 20, R + 0.034, c.k('#9a968c'));
  f.cyl(f.b.s, u1, top + 0.022, z1, R * 0.86, 0.07, iron, 16, R * 0.86);
  f.cyl(f.b.s, u1, top + 0.092, z1, R * 0.96, 0.018, white, 16, R * 0.96);
  bx(c, -a * 0.6, v0 * 0.6, -a * 0.1, v1 * 0.1, top + 0.022, 0.06, c.k('#b7b3a8'));
  f.cyl(f.b.s, -a * 0.35 + 0.3 * hu, top + 0.022, v0 * 0.45, 0.055, 0.1, c.k('#8a6a48'), 10, 0.055);
  cone(c, f.b.s, -a * 0.35 + 0.3 * hu, top + 0.122, v0 * 0.45, 0.065, 0.04, iron, 10);
  // corner entrance canopy and light
  const e = Math.SQRT1_2;
  disc(c, f.b.m, u1 + e * R * 0.99, z1 + e * R * 0.99, e, e, Y0 + 0.075, 0.05, bronze, 0, 0.01, 10);
  glow(c, u1 + e * (R + 0.02), Y0 + gH + 0.006, z1 + e * (R + 0.02), 0.03, 0.02, 0.03, '#ffd690');
  for (const u of line(-a * 0.7, u1 - 0.14, 3)) glow(c, u, Y0 + 0.128, v1 + 0.026, 0.05, 0.01, 0.016, '#ffd690');
  detail(f, () => {
    lamps(c, 0.86, 0.6);
    for (const u of line(-a * 0.7, u1 * 0.6, 3)) f.cyl(f.b.s, u, Y0, v1 + hv * 0.16, 0.022, 0.04, c.k('#4f7a3c'), 8, 0.028);
  });
}

/** 27. Copper-Tower Store: tan stone setbacks around a soaring green-capped tower with fluted fins and a motor porch (after Bullocks Wilshire, Los Angeles, 1929). */
function buildCopperTowerStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a9a498');
  const tan = c.k(stratifiedPick(['#dcc39a', '#d8b9a4', '#cfc5aa'], lot.tx, lot.ty, 5518));
  const trim = c.k('#f0e4c8'), copper = c.k('#4f9e8a'), dark = c.k('#7a6a52');
  const a = hu * 0.86, v0 = -hv * 0.74, v1 = hv * 0.36;
  const tiers: Array<[number, number, number, number, number, number]> = [
    [-a, v0, a, v1, 0, 0.2],
    [-a * 0.78, v0 + 0.05, a * 0.62, v1 - 0.06, 0.2, 0.32],
    [-a * 0.5, v0 + 0.1, a * 0.26, v1 - 0.12, 0.32, 0.43],
  ];
  for (const [u0, w0, u1, w1, y0, y1] of tiers) {
    bx(c, u0, w0, u1, w1, Y0 + y0, y1 - y0, tan);
    bx(c, u0 - 0.007, w0 - 0.007, u1 + 0.007, w1 + 0.007, Y0 + y1 - 0.012, 0.022, trim, shade(tan, 0.86));
    panes(c, u0, w0, u1, w1, Y0 + y0 + 0.035, Y0 + y1 - 0.035, 0.085, glz(c, '#48565c'), { frac: 0.45 });
  }
  // tower rising through the tiers at the front right
  const tw = Math.min(0.1, hu * 0.2);
  const tu = a * 0.28, tv = v1 - tw - 0.01;
  const th = 0.82;
  bx(c, tu - tw, tv - tw, tu + tw, tv + tw, Y0, th, tan);
  for (const t of [-0.56, 0, 0.56]) {
    mx(c, tu + t * tw, Y0 + 0.2, tv + tw + 0.006, 0.018, th - 0.18, 0.018, copper);
    mx(c, tu + tw + 0.008, Y0 + 0.2, tv + t * tw, 0.018, th - 0.18, 0.018, copper);
  }
  for (const t of [-0.28, 0.28]) {
    f.face(f.b.g, tu + t * tw, tv + tw, 0, 1, -tw * 0.1, tw * 0.1, Y0 + 0.45, Y0 + th - 0.08, glz(c, '#3f545c'), winE(c, 0.2), 0.004);
    f.face(f.b.g, tu + tw, tv + t * tw, 1, 0, -tw * 0.1, tw * 0.1, Y0 + 0.45, Y0 + th - 0.08, glz(c, '#3f545c'), winE(c, 0.2), 0.004);
  }
  bx(c, tu - tw * 0.82, tv - tw * 0.82, tu + tw * 0.82, tv + tw * 0.82, Y0 + th, 0.085, copper);
  bx(c, tu - tw * 0.58, tv - tw * 0.58, tu + tw * 0.58, tv + tw * 0.58, Y0 + th + 0.085, 0.06, shade(copper, 1.14));
  f.hip(f.b.s, tu, Y0 + th + 0.145, tv, tw * 1.24, tw * 1.24, 0.11, copper);
  mx(c, tu, Y0 + th + 0.24, tv, 0.008, 0.07, 0.008, c.k('#d8ac3e'));
  for (const s of [-1, 1]) {
    glow(c, tu + s * tw * 0.9, Y0 + th + 0.004, tv + tw * 0.9, 0.016, 0.03, 0.016, '#a8ffe4');
  }
  detail(f, () => {
    for (const [u0, , u1, w1, , y1] of tiers) {
      for (const u of line(u0 + 0.02, u1 - 0.02, bays(u1 - u0, 0.11, 18))) mx(c, u, Y0 + y1 + 0.01, w1 - 0.012, 0.016, 0.026, 0.016, copper);
    }
    for (const [u0, w0, u1, w1, y0, y1] of tiers) {
      for (const d of [1, 3]) {
        const s = side(d, u0, w0, u1, w1);
        for (const t of line(-s.w / 2 + 0.02, s.w / 2 - 0.02, bays(s.w, 0.085, 16) + 1)) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, t - 0.006, t + 0.006, Y0 + y0 + 0.02, Y0 + y1 - 0.02, trim, 0, 0.005);
      }
    }
  });
  // porte-cochere over the motor court
  const pv = Math.min(hv * 0.78, v1 + 0.2);
  bx(c, -a * 0.72, v1, -a * 0.12, pv, Y0 + 0.13, 0.034, trim, copper);
  for (const u of [-a * 0.68, -a * 0.16]) bx(c, u - 0.018, pv - 0.04, u + 0.018, pv - 0.004, Y0, 0.13, dark);
  glow(c, -a * 0.42, Y0 + 0.118, (v1 + pv) / 2, a * 0.3, 0.01, 0.03, '#ffe2a8');
  arches(c, 0, -a, v0, a, v1, Y0 + 0.01, Y0 + 0.11, bays(2 * a, 0.17), glz(c, '#6a7468'), dark, { frac: 0.6, e: 0.2, off: 0.012 });
  detail(f, () => {
    car(f, -a * 0.42, v1 + 0.085, true, c.k('#7a2f36'), Y0);
    for (const s of [-1, 1]) f.tree(s * hu * 0.82, hv * 0.72, 0.45, 0.3 + s * 0.2, true, Y0);
  });
}

/** 28. Lion-Gate Mosaic Store: a banded palace store with bronze lions at the door and a little red shrine garden on the roof (after the old Japanese drapers turned department stores, Mitsukoshi and Takashimaya). */
function buildLionGateStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a6a39b');
  const cream = c.k('#ece3ca'), tile = c.k(stratifiedPick(['#3f6e8c', '#8c4a3a', '#4a7a5c'], lot.tx, lot.ty, 5519));
  const trim = c.k('#f8f2e0'), bronze = c.k('#6f7a54'), red = c.k('#c4362b'), lawnC = c.k('#6f9d46');
  const a = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.46;
  bx(c, -a, v0, a, v1, Y0, 0.17, c.k('#c9bc9c'));
  bx(c, -a, v0, a, v1, Y0 + 0.17, 0.3, cream);
  for (let i = 0; i < 3; i++) {
    const y = Y0 + 0.17 + i * 0.1;
    bx(c, -a - 0.006, v0 - 0.006, a + 0.006, v1 + 0.006, y, 0.026, tile);
    panes(c, -a, v0, a, v1, y + 0.038, y + 0.09, 0.09, glz(c, '#48586a'), { frac: 0.48 });
  }
  const top = Y0 + 0.47;
  bx(c, -a - 0.026, v0 - 0.026, a + 0.026, v1 + 0.026, top, 0.03, trim, c.k('#a8a294'));
  parapet(f, -a - 0.014, v0 - 0.014, a + 0.014, v1 + 0.014, top + 0.03, 0.034, 0.018, tile);
  // central projecting entrance bay with giant arch
  const pw = Math.min(0.2, a * 0.36);
  bx(c, -pw, v1, pw, v1 + 0.04, Y0, 0.56, cream);
  bx(c, -pw - 0.014, v1 - 0.02, pw + 0.014, v1 + 0.054, Y0 + 0.56, 0.028, trim);
  pitchedRoof(f, -pw, v1 - 0.02, pw, v1 + 0.04, Y0 + 0.588, 0.06, tile, { kind: 'hip', overhang: 0.012 });
  archFace(f, f.b.s, 0, v1 + 0.04, 0, 1, 0, pw * 0.72, Y0, Y0 + 0.3, tile, 0, 0.004, 10);
  archFace(f, f.b.g, 0, v1 + 0.04, 0, 1, 0, pw * 0.56, Y0 + 0.008, Y0 + 0.27, glz(c, '#6a5c46'), winE(c, 0.2), 0.008, 10);
  panes(c, -pw, v1, pw, v1 + 0.04, Y0 + 0.36, Y0 + 0.5, 0.11, glz(c, '#48586a'), { sides: [0], frac: 0.55 });
  arches(c, 0, -a, v0, -pw, v1, Y0 + 0.012, Y0 + 0.13, bays(a - pw, 0.13), glz(c, '#5a6660'), trim, { e: 0.2 });
  arches(c, 0, pw, v0, a, v1, Y0 + 0.012, Y0 + 0.13, bays(a - pw, 0.13), glz(c, '#5a6660'), trim, { e: 0.2 });
  // bronze lions on plinths
  const lv = Math.min(hv * 0.82, v1 + 0.12);
  for (const s of [-1, 1]) {
    const u = s * pw * 0.9;
    bx(c, u - 0.032, lv - 0.048, u + 0.032, lv + 0.04, Y0, 0.046, trim);
    bx(c, u - 0.017, lv - 0.038, u + 0.017, lv + 0.022, Y0 + 0.046, 0.026, bronze);
    bx(c, u - 0.015, lv - 0.002, u + 0.015, lv + 0.024, Y0 + 0.072, 0.02, bronze);
    f.ellipsoid(f.b.s, u, Y0 + 0.104, lv + 0.014, 0.022, 0.022, 0.02, bronze, 8, 4);
    glow(c, u + s * 0.05, Y0, lv, 0.014, 0.05, 0.014, '#ffc870');
  }
  // rooftop: shrine gate, tiny shrine and garden
  const ry = top + 0.03;
  bx(c, -a * 0.82, v0 + 0.05, -a * 0.18, v1 - 0.09, ry, 0.014, lawnC);
  const su = -a * 0.62, sv = (v0 + v1) / 2 - 0.04;
  for (const s of [-1, 1]) mx(c, su + s * 0.05, ry + 0.014, sv + 0.08, 0.012, 0.09, 0.012, red);
  mx(c, su, ry + 0.082, sv + 0.08, 0.116, 0.008, 0.008, red);
  mx(c, su, ry + 0.104, sv + 0.08, 0.14, 0.012, 0.018, red);
  bx(c, su - 0.04, sv - 0.05, su + 0.04, sv + 0.01, ry + 0.014, 0.05, red);
  pitchedRoof(f, su - 0.05, sv - 0.062, su + 0.05, sv + 0.022, ry + 0.064, 0.045, c.k('#4a5660'), { kind: 'gable', ridgeU: true, overhang: 0.008, gableWall: trim });
  bx(c, a * 0.15, v0 + 0.07, a * 0.72, v0 + 0.07 + (v1 - v0) * 0.36, ry, 0.09, c.k('#cfc4a8'));
  f.barrelU(f.b.g, a * 0.15, a * 0.72, v0 + 0.07, v0 + 0.07 + (v1 - v0) * 0.36, ry + 0.09, 0.05, glz(c, '#8ab0b4', true), 8, winE(c, 0.14), trim);
  detail(f, () => {
    for (const t of [0, 1]) f.tree(-a * 0.32, v0 + 0.12 + t * (v1 - v0) * 0.45, 0.4, 0.35 + t * 0.3, false, ry + 0.014);
    for (const s of [-1, 1]) flagPole(f, s * a * 0.9, v1 - 0.04, ry, 0.16, s < 0 ? tile : red);
  });
}

/** 29. Rooftop Fairground Store: a 1960s tiled department store with a Ferris wheel, kiddie train and balloon on the roof (after the Japanese okujo yuenchi). */
function buildRooftopFairStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a3a19b');
  const body = c.k(stratifiedPick(['#d8d3c6', '#d6c2a6', '#c4d0cc'], lot.tx, lot.ty, 5520));
  const band = c.k('#f5f2ea'), red = c.k('#cf3f34'), blue = c.k('#2f6fb4'), yellow = c.k('#efc23c'), steel = c.k('#e4e6e8');
  const a = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.56;
  bx(c, -a, v0, a, v1, Y0, 0.44, body);
  for (let i = 0; i < 3; i++) {
    const y = Y0 + 0.15 + i * 0.095;
    bx(c, -a - 0.008, v0 - 0.008, a + 0.008, v1 + 0.008, y, 0.018, band);
    panes(c, -a, v0, a, v1, y + 0.03, y + 0.078, 0.08, glz(c, '#4a5e70', true), { frac: 0.74 });
  }
  panes(c, -a, v0, a, v1, Y0 + 0.012, Y0 + 0.11, 0.14, glz(c, '#6a7470'), { sides: [0, 1], frac: 0.86, e: 0.2 });
  stripedAwning(f, 0, -a + 0.015, a - 0.015, v1, Y0 + 0.14, 0.06, red, band, 0.022);
  const top = Y0 + 0.44;
  parapet(f, -a - 0.006, v0 - 0.006, a + 0.006, v1 + 0.006, top, 0.04, 0.02, red);
  // vertical store sign
  mx(c, -a + 0.02, Y0 + 0.17, v1 + 0.03, 0.05, 0.36, 0.028, red);
  sign(c, -a + 0.02, v1 + 0.044, 0, 1, -0.016, 0.016, Y0 + 0.19, Y0 + 0.5, '#fff0b0', 0.003);
  // ferris wheel
  const wr = Math.min(0.2, hu * 0.36);
  const wu = a * 0.42, wv = (v0 + v1) / 2 - 0.02, wy = top + wr + 0.05;
  const seg = 12;
  for (const s of [-1, 1]) emitStrut(f, f.b.m, [wu + s * wr * 0.62, top, wv + 0.028], [wu, wy, wv + 0.028], 0.009, steel);
  for (const s of [-1, 1]) emitStrut(f, f.b.m, [wu + s * wr * 0.62, top, wv - 0.028], [wu, wy, wv - 0.028], 0.009, steel);
  mx(c, wu, wy - 0.014, wv, 0.028, 0.028, 0.07, yellow);
  for (let i = 0; i < seg; i++) {
    const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [wu + Math.cos(t0) * wr, wy + Math.sin(t0) * wr, wv];
    const p1: V3 = [wu + Math.cos(t1) * wr, wy + Math.sin(t1) * wr, wv];
    emitStrut(f, f.b.m, p0, p1, 0.006, steel);
    emitStrut(f, f.b.m, [wu, wy, wv], p0, 0.0028, steel);
    mx(c, p0[0], p0[1] - 0.034, wv, 0.036, 0.034, 0.042, [red, blue, yellow][i % 3]);
    glow(c, wu + Math.cos(t0) * wr * 0.62, wy + Math.sin(t0) * wr * 0.62, wv + 0.008, 0.01, 0.01, 0.01, i % 2 ? '#ffd04a' : '#ff6a5a');
  }
  // kiddie train loop, striped tent and balloon
  const tu = -a * 0.36, tv = (v0 + v1) / 2 + 0.02;
  const lr = Math.min(a * 0.36, (v1 - v0) * 0.32);
  for (let i = 0; i < 14; i++) {
    const t0 = (i / 14) * Math.PI * 2, t1 = ((i + 1) / 14) * Math.PI * 2;
    emitStrut(f, f.b.m, [tu + Math.cos(t0) * lr, top + 0.008, tv + Math.sin(t0) * lr], [tu + Math.cos(t1) * lr, top + 0.008, tv + Math.sin(t1) * lr], 0.006, c.k('#5a5e64'));
  }
  for (let i = 0; i < 3; i++) {
    const t = 0.9 + i * 0.42;
    bx(c, tu + Math.cos(t) * lr - 0.026, tv + Math.sin(t) * lr - 0.022, tu + Math.cos(t) * lr + 0.026, tv + Math.sin(t) * lr + 0.022, top + 0.014, 0.034, [red, blue, yellow][i]);
  }
  f.cyl(f.b.s, tu, top, tv, lr * 0.45, 0.055, band, 8, lr * 0.45);
  cone(c, f.b.s, tu, top + 0.055, tv, lr * 0.56, 0.075, red, 8, band);
  emitStrut(f, f.b.m, [tu - lr * 0.7, top, v0 + 0.07], [tu - lr * 0.5, top + 0.3, v0 + 0.09], 0.0025, steel);
  f.ellipsoid(f.b.s, tu - lr * 0.5, top + 0.35, v0 + 0.09, 0.055, 0.065, 0.055, yellow, 10, 6);
  detail(f, () => lamps(c, 0.86, 0.72));
}

/** 30. Honeycomb Screen Store: a windowless upper box wrapped in a pale hexagonal sunscreen over a recessed glass ground floor (after 1960s American precast-screen stores). */
function buildHoneycombStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#98968f');
  const screen = c.k('#f1ece0'), back = c.k(stratifiedPick(['#2f7c86', '#b4673c', '#5a5f98'], lot.tx, lot.ty, 5521)), dark = c.k('#59565a');
  const a = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.54;
  // recessed ground floor on stout piers
  f.box(f.b.g, 0, Y0, (v0 + v1) / 2, (a - 0.05) * 2, 0.13, v1 - v0 - 0.1, glz(c, '#5a7480', true), { e: winE(c, 0.18), noBottom: true });
  for (const u of line(-a + 0.025, a - 0.025, bays(2 * a, 0.24, 8))) {
    for (const v of [v0 + 0.025, v1 - 0.025]) bx(c, u - 0.018, v - 0.018, u + 0.018, v + 0.018, Y0, 0.13, dark);
  }
  const y0 = Y0 + 0.13, y1 = Y0 + 0.5;
  bx(c, -a, v0, a, v1, y0, y1 - y0, back);
  bx(c, -a - 0.022, v0 - 0.022, a + 0.022, v1 + 0.022, y0, 0.022, screen);
  bx(c, -a - 0.022, v0 - 0.022, a + 0.022, v1 + 0.022, y1 - 0.01, 0.034, screen, c.k('#b9b5aa'));
  for (const d of ALL) {
    const s = side(d, -a, v0, a, v1);
    const cols = bays(s.w, 0.14, 12);
    const w = s.w / cols;
    const hh = (y1 - y0 - 0.032) / 3;
    const tu = s.nv, tv = -s.nu;
    const P = (t: number, y: number): V3 => [s.cu + tu * t + s.nu * 0.013, y, s.cv + tv * t + s.nv * 0.013];
    for (let i = 0; i <= cols; i++) {
      const t = -s.w / 2 + i * w;
      const tc = Math.max(-s.w / 2 + 0.008, Math.min(s.w / 2 - 0.008, t));
      for (let j = 0; j < 3; j++) {
        const yb = y0 + 0.022 + j * hh;
        // zig-zag uprights whose joints touch make the hex cells
        const bend = (i + j) % 2 === 0 ? 1 : -1;
        const q = i === 0 || i === cols ? 0 : bend * w * 0.22;
        emitStrut(f, f.b.s, P(tc + q, yb), P(tc - q, yb + hh), 0.0075, screen);
        if (i < cols && (i + j) % 2 === 0) emitStrut(f, f.b.s, P(tc + (i === 0 ? 0 : w * 0.22), yb), P(tc + w - (i + 1 === cols ? 0 : w * 0.22), yb), 0.0055, screen);
      }
    }
    detail(f, () => {
      if (c.lit > 0) for (let i = 1; i < cols; i += 2) f.face(f.b.g, s.cu, s.cv, s.nu, s.nv, -s.w / 2 + i * w - w * 0.18, -s.w / 2 + i * w + w * 0.18, y0 + 0.05, y0 + 0.05 + hh * 0.8, glz(c, '#7a8a90'), 0.2, 0.003);
    });
  }
  const top = y1 + 0.024;
  parapet(f, -a - 0.016, v0 - 0.016, a + 0.016, v1 + 0.016, top, 0.034, 0.024, screen);
  f.flat(f.b.s, -a + 0.008, v0 + 0.008, a - 0.008, v1 - 0.008, top + 0.002, c.k('#77746e'));
  const mid = v0 + (v1 - v0) * 0.48;
  // penthouse with the store sign, back left
  bx(c, -a * 0.86, v0 + 0.05, -a * 0.04, mid - 0.03, top, 0.085, screen, c.k('#a8a498'));
  bx(c, -a * 0.72, v0 + 0.085, -a * 0.18, mid - 0.065, top + 0.085, 0.018, back);
  sign(c, -a * 0.45, mid - 0.03, 0, 1, -a * 0.32, a * 0.32, top + 0.022, top + 0.064, '#ffd458', 0.004);
  // rows of barrel skylights, back right
  const sky = glz(c, '#7fb0bc', true);
  const rows = Math.max(2, Math.min(5, Math.round((mid - v0) / 0.16)));
  for (const v of spread(v0 + 0.05, mid - 0.03, rows)) {
    bx(c, a * 0.12, v - 0.042, a * 0.88, v + 0.042, top, 0.022, screen);
    f.barrelU(f.b.g, a * 0.14, a * 0.86, v - 0.032, v + 0.032, top + 0.024, 0.04, sky, 6, winE(c, 0.14), sky);
  }
  // roof cafe garden inside a bright kerb, front left
  const g0 = -a * 0.86, g1 = -a * 0.02, h0 = mid + 0.03, h1 = v1 - 0.05;
  parapet(f, g0, h0, g1, h1, top, 0.028, 0.012, c.k('#fbf7ea'));
  bx(c, g0 + 0.014, h0 + 0.014, g1 - 0.014, h1 - 0.014, top, 0.018, c.k('#4f8a3a'), c.k('#72a94c'));
  detail(f, () => {
    const um = (g0 + g1) / 2, hm = (h0 + h1) / 2;
    for (const [u, col] of [[um - a * 0.2, back], [um + a * 0.18, c.k('#d8573c')]] as const) {
      mx(c, u, top + 0.018, hm, 0.006, 0.058, 0.006, dark);
      cone(c, f.b.s, u, top + 0.068, hm, 0.048, 0.026, col, 8, screen);
    }
    for (const u of [g0 + 0.045, g1 - 0.045]) f.tree(u, h0 + 0.045, 0.3, 0.45, false, top + 0.018);
  });
  // cooling plant and stair head, front right
  for (const u of [a * 0.3, a * 0.6]) {
    mx(c, u, top, mid + 0.09, a * 0.2, 0.042, 0.085, c.k('#aeb4ba'));
    f.cyl(f.b.m, u, top + 0.043, mid + 0.09, 0.028, 0.008, dark, 8);
  }
  bx(c, a * 0.62, v1 - 0.13, a * 0.86, v1 - 0.045, top, 0.07, back, screen);
  bx(c, -a * 0.3, v1, a * 0.3, Math.min(hv * 0.84, v1 + 0.13), Y0 + 0.118, 0.016, screen, back);
  glow(c, 0, Y0 + 0.108, v1 + 0.06, a * 0.5, 0.008, 0.014, '#ffe6ac');
  detail(f, () => {
    for (const s of [-1, 1]) {
      mx(c, s * a * 0.28, Y0, Math.min(hv * 0.84, v1 + 0.13) - 0.012, 0.01, 0.12, 0.01, screen);
      car(f, s * a * 0.62, hv * 0.76, true, c.k(s < 0 ? '#c4453a' : '#3a78b4'), Y0);
    }
  });
}

/** 31. Folded-Roof Pavilion Store: a low glass selling floor under a zigzag concrete roof that flies out over the pavement. */
function buildFoldedRoofStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a19f98');
  const roof = c.k(stratifiedPick(['#f2efe4', '#f3d98a', '#bfe0da'], lot.tx, lot.ty, 5522));
  const under = shade(roof, 0.72), stone = c.k('#b9865e'), frame = c.k('#eef0f0'), accent = c.k('#d8573c');
  const a = hu * 0.9, v0 = -hv * 0.8, v1 = hv * 0.56;
  const gu = a * 0.84;
  const H = 0.27;
  // stone back-of-house block and glazed front hall
  bx(c, -gu, v0 + 0.02, gu, v0 + (v1 - v0) * 0.34, Y0, H, stone);
  const gz0 = v0 + (v1 - v0) * 0.34;
  f.box(f.b.g, 0, Y0, (gz0 + v1 - 0.06) / 2, gu * 2 - 0.02, H, v1 - 0.06 - gz0, glz(c, '#668a96', true), { e: winE(c, 0.18), noBottom: true });
  const n = hu > 0.9 ? 8 : 5;
  const w = (2 * a) / n;
  for (let i = 0; i <= n * 2; i++) {
    const u = Math.max(-gu + 0.01, Math.min(gu - 0.01, -a + (i * w) / 2));
    mx(c, u, Y0, v1 - 0.057, 0.009, H, 0.009, frame);
  }
  mx(c, 0, Y0 + 0.13, v1 - 0.054, gu * 2 - 0.02, 0.012, 0.008, frame);
  detail(f, () => {
    for (const s of [-1, 1]) {
      for (const v of line(gz0 + 0.02, v1 - 0.08, 6)) mx(c, s * (gu - 0.006), Y0, v, 0.009, H, 0.009, frame);
      for (let j = 0; j < 4; j++) f.face(f.b.s, s * gu, (v0 + 0.02 + gz0) / 2, s, 0, -0.008, 0.008, Y0 + 0.04 + j * 0.055, Y0 + 0.07 + j * 0.055, shade(stone, 1.2), 0, 0.004);
    }
    for (const u of line(-gu * 0.8, gu * 0.8, n)) {
      bx(c, u - 0.032, v1 - 0.048, u + 0.032, v1 - 0.012, Y0, 0.028, frame, accent);
      f.ellipsoid(f.b.s, u, Y0 + 0.05, v1 - 0.03, 0.016, 0.022, 0.016, shade(roof, 0.9), 6, 4);
    }
    for (const u of line(-gu * 0.66, gu * 0.16, 3)) bench(f, u, hv * 0.84, true, Y0);
    for (const [u, v] of [[-0.62, 0.72], [-0.24, 0.72], [0.2, 0.72]]) car(f, u * hu, v * hv, false, c.k(u < -0.4 ? '#3a78b4' : u < 0 ? '#e4e0d4' : '#c4453a'), Y0);
  });
  // folded plates
  const y = Y0 + H, rise = 0.12, t = 0.014;
  const z0 = v0 - 0.0, z1 = v1 + 0.08 * Math.min(1, hv);
  for (let i = 0; i < n; i++) {
    const u0 = -a + i * w, um = u0 + w / 2, u1 = u0 + w;
    const lift = 0.05;
    for (const [ua, ya, ub, yb] of [[u0, y, um, y + rise], [um, y + rise, u1, y]]) {
      f.quad(f.b.s, [ua, ya + t, z1], [ub, yb + t, z1], [ub, yb + t - 0.0, z0], [ua, ya + t, z0], ya < yb ? roof : shade(roof, 0.86));
      f.quad(f.b.s, [ua, ya, z0], [ub, yb, z0], [ub, yb, z1], [ua, ya, z1], under);
      f.quad(f.b.s, [ua, ya, z1], [ub, yb, z1], [ub, yb + t, z1], [ua, ya + t, z1], accent);
      f.quad(f.b.s, [ub, yb, z0], [ua, ya, z0], [ua, ya + t, z0], [ub, yb + t, z0], accent);
    }
    // triangular clerestory under each fold
    f.tri(f.b.g, [u0 + 0.014, y + 0.004, v1 - 0.06], [u1 - 0.014, y + 0.004, v1 - 0.06], [um, y + rise - lift * 0.2, v1 - 0.06], glz(c, '#7aa0aa', true), winE(c, 0.14));
    f.tri(f.b.s, [-u0 - 0.004, y, v0 + 0.02], [-u1 + 0.004, y, v0 + 0.02], [-um, y + rise - 0.004, v0 + 0.02], stone);
  }
  for (const s of [-1, 1]) {
    f.face(f.b.s, s * a, (z0 + z1) / 2, s, 0, -0.012, 0.012, Y0, y, frame, 0, -0.012);
    mx(c, s * (a - 0.016), Y0, z1 - 0.05, 0.024, y - Y0 + 0.004, 0.024, frame);
  }
  // pylon sign
  const pu = a * 0.66, pv = hv * 0.82;
  mx(c, pu, Y0, pv, 0.018, 0.46, 0.018, frame);
  disc(c, f.b.m, pu, pv, 0, 1, Y0 + 0.5, 0.062, accent, 0, 0.012, 12);
  disc(c, f.b.m, pu, pv, 0, -1, Y0 + 0.5, 0.062, accent, 0, 0.012, 12);
  sign(c, pu, pv, 0, 1, -0.032, 0.032, Y0 + 0.487, Y0 + 0.513, '#fff0a8', 0.016);
  for (const u of line(-gu * 0.75, gu * 0.75, 4)) glow(c, u, Y0 + H - 0.014, v1 - 0.03, 0.06, 0.01, 0.02, '#fff0c8');
  detail(f, () => {
    for (const u of line(-gu * 0.7, gu * 0.2, 3)) bx(c, u - 0.04, v1 + 0.02, u + 0.04, v1 + 0.06, Y0, 0.03, stone, c.k('#5a9444'));
  });
}

/** 32. Crystal-Loop Store: a mottled stone cliff of a store wrapped by a faceted glass walkway that spirals to the roof (after OMA's Galleria Gwanggyo, Suwon). */
function buildCrystalLoopStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#9fa1a0');
  const tones = stratifiedPick([['#b99a78', '#a8876a', '#cbb090'], ['#a7a39a', '#8f8d86', '#bdb8ac'], ['#b58472', '#9d6f62', '#c99a86']], lot.tx, lot.ty, 5523).map(c.k);
  const a = hu * 0.8, v0 = -hv * 0.76, v1 = hv * 0.6;
  const H = 0.62;
  bx(c, -a, v0, a, v1, Y0, H, tones[0]);
  const top = Y0 + H;
  // pixel-like stone facets
  for (const d of ALL) {
    const s = side(d, -a, v0, a, v1);
    const cols = bays(s.w, 0.13, 10);
    const w = s.w / cols;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < 6; j++) {
        const h = (i * 7 + j * 5 + d * 3) % 4;
        if (h > 1) continue;
        detail(f, () => f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, -s.w / 2 + i * w + 0.004, -s.w / 2 + (i + 1) * w - 0.004, Y0 + 0.01 + j * 0.1, Y0 + 0.1 + j * 0.1, tones[1 + h], 0, 0.004));
      }
    }
  }
  bx(c, -a - 0.006, v0 - 0.006, a + 0.006, v1 + 0.006, top, 0.022, c.k('#e2ded2'), c.k('#8f8e88'));
  // spiralling glass loop: one rising segment per wall, proud of the stone
  const out = 0.034, bh = 0.095;
  const corners: Array<[number, number]> = [[-a - out, v1 + out], [a + out, v1 + out], [a + out, v0 - out], [-a - out, v0 - out], [-a - out, v1 + out]];
  const rise = [0.02, 0.15, 0.28, 0.41, 0.53];
  const glass = glz(c, '#8fd0d8', true);
  for (let k = 0; k < 4; k++) {
    const [au, av] = corners[k], [bu, bv] = corners[k + 1];
    const n = bays(Math.hypot(bu - au, bv - av), 0.11, 14);
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const nrm = side(k, -a, v0, a, v1);
      const p = (t: number, dy: number, off: number): V3 => {
        const u = au + (bu - au) * t, v = av + (bv - av) * t;
        return [u + nrm.nu * off, Y0 + rise[k] + (rise[k + 1] - rise[k]) * t + dy, v + nrm.nv * off];
      };
      const jag = i % 2 ? 0 : 0.02;
      f.quad(f.b.g, p(t0, jag * 0.3, 0), p(t1, 0.02 - jag, 0), p(t1, bh + jag, 0), p(t0, bh + 0.02 - jag, 0), i % 2 ? glass : glz(c, '#bce8ea', true), winE(c, 0.18));
      emitStrut(f, f.b.m, p(t0, jag * 0.3, 0.001), p(t0, bh + 0.02 - jag, 0.001), 0.004, c.k('#eef2f2'));
      emitStrut(f, f.b.s, p(t0, bh + 0.022 - jag, -0.006), p(t1, bh + 0.002 + jag, -0.006), 0.014, c.k('#e2ded2'));
    }
  }
  // roof garden and glass crown where the loop arrives
  bx(c, -a * 0.72, v0 * 0.66, a * 0.3, v1 * 0.6, top + 0.022, 0.014, c.k('#6a9a48'), c.k('#78a850'));
  f.box(f.b.g, -a * 0.5, top + 0.02, v1 * 0.52, a * 0.56, 0.12, hv * 0.3, glass, { e: winE(c, 0.16), noBottom: true });
  bx(c, -a * 0.8, v1 * 0.52 - hv * 0.17, -a * 0.2, v1 * 0.52 + hv * 0.17, top + 0.14, 0.016, c.k('#eef2f2'));
  for (const s of [-1, 1]) glow(c, s * a * 0.55, Y0 + 0.012, v1 + 0.06, 0.1, 0.012, 0.016, '#bff6ff');
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.tree(-a * 0.55 + i * a * 0.24, v0 * 0.35, 0.4, 0.2 + i * 0.2, false, top + 0.036);
    lamps(c, 0.9, 0.82);
  });
}

// ============================================================================================================
// SHOWROOMS (8)
// ============================================================================================================

/** Spoked wheel on a wall-parallel plane (faces +v). */
function wheel(c: C, u: number, y: number, v: number, r: number, col: RGB): void {
  const f = c.f;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    emitStrut(f, f.b.m, [u + Math.cos(a0) * r, y + Math.sin(a0) * r, v], [u + Math.cos(a1) * r, y + Math.sin(a1) * r, v], 0.0045, col);
    if (i % 2 === 0) emitStrut(f, f.b.m, [u, y, v], [u + Math.cos(a0) * r, y + Math.sin(a0) * r, v], 0.0025, col);
  }
}

/** 33. Carriage Works Showroom: brick coach-builder's hall with great arched doors, a hoist loft and new carriages in the yard. */
function buildCarriageWorks(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#ad9f86');
  const brick = c.k(stratifiedPick(['#a65a3e', '#8c5446', '#b9824c'], lot.tx, lot.ty, 5524));
  const stone = c.k('#e8dcc0'), slate = c.k('#515c66'), wood = c.k('#5a3a28'), green = c.k('#2f5a48');
  const a = hu * 0.86, v0 = -hv * 0.82, v1 = hv * 0.18;
  const H = 0.31;
  bx(c, -a, v0, a, v1, Y0, H, brick);
  bx(c, -a - 0.008, v0 - 0.008, a + 0.008, v1 + 0.008, Y0 + 0.175, 0.016, stone);
  const n = hu > 0.9 ? 5 : 3;
  arches(c, 0, -a, v0, a, v1, Y0 + 0.008, Y0 + 0.155, n, glz(c, '#57544a'), stone, { frac: 0.74, e: 0.2 });
  detail(f, () => {
    for (const u of spread(-a, a, n)) {
      for (const t of [-0.5, 0, 0.5]) mx(c, u + t * ((2 * a) / n) * 0.42, Y0, v1 + 0.012, 0.008, 0.13, 0.006, green);
    }
  });
  panes(c, -a, v0, a, v1, Y0 + 0.215, Y0 + 0.28, 0.12, glz(c, '#465460'), { frac: 0.5 });
  pitchedRoof(f, -a, v0, a, v1, Y0 + H, 0.14, slate, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: brick });
  // central hoist gable
  const gw = Math.min(0.13, a * 0.3);
  bx(c, -gw, v1 - 0.09, gw, v1 + 0.01, Y0 + H, 0.13, brick);
  pitchedRoof(f, -gw, v1 - 0.12, gw, v1 + 0.012, Y0 + H + 0.13, 0.11, slate, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: brick });
  f.face(f.b.s, 0, v1 + 0.01, 0, 1, -gw * 0.45, gw * 0.45, Y0 + H + 0.015, Y0 + H + 0.115, wood, 0, 0.004);
  emitStrut(f, f.b.m, [0, Y0 + H + 0.15, v1], [0, Y0 + H + 0.15, v1 + 0.075], 0.008, wood);
  mx(c, 0, Y0 + H + 0.085, v1 + 0.066, 0.004, 0.06, 0.004, c.k('#3a3a3a'));
  // great wheel trade sign
  wheel(c, -a * 0.66, Y0 + H + 0.06, v1 + 0.022, 0.072, c.k('#d8a93c'));
  for (const s of [-1, 1]) glow(c, s * a * 0.97, Y0 + 0.12, v1 + 0.02, 0.018, 0.03, 0.018, '#ffc066');
  // carriages in the cobbled yard
  const cv = Math.min(hv * 0.62, v1 + 0.3);
  const bodies = [c.k('#7a1f2a'), c.k('#1f3f66'), c.k('#2e5a3a')];
  const k = hu > 0.9 ? 3 : 2;
  spread(-a * 0.86, a * 0.86, k).forEach((u, i) => {
    bx(c, u - 0.055, cv - 0.03, u + 0.055, cv + 0.03, Y0 + 0.052, 0.05, bodies[i % 3]);
    bx(c, u - 0.038, cv - 0.032, u + 0.038, cv + 0.032, Y0 + 0.102, 0.036, wood, bodies[i % 3]);
    detail(f, () => {
      for (const s of [-1, 1]) f.face(f.b.g, u, cv + 0.032 * s, 0, s, -0.022, 0.022, Y0 + 0.11, Y0 + 0.132, glz(c, '#8aa0a8'), 0, 0.003);
    });
    for (const s of [-1, 1]) {
      wheel(c, u + s * 0.062, Y0 + 0.04, cv + 0.04, 0.034, c.k('#3a2a20'));
      wheel(c, u + s * 0.062, Y0 + 0.04, cv - 0.04, 0.034, c.k('#3a2a20'));
    }
    mx(c, u, Y0 + 0.04, cv, 0.13, 0.008, 0.008, wood);
  });
  detail(f, () => lamps(c, 0.86, 0.86));
}

const brickOf = (c: C): RGB => c.k('#a4533c');
const chairWood = (c: C): RGB => c.k('#c29056');

/** 34. Giant-Chair Furniture Hall: a timber-framed joiners' showroom beside an enormous chair you can spot across town. */
function buildGiantChairHall(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b3a88f');
  const plaster = c.k('#eadfc4'), timber = c.k('#5c402c'), stone = c.k('#a99c84');
  const roof = c.k(stratifiedPick(['#a4503a', '#6a5a4a', '#4d6458'], lot.tx, lot.ty, 5525));
  const chair = c.k(stratifiedPick(['#d8442f', '#2f78b0', '#e0a626'], lot.tx, lot.ty, 5526));
  const u0 = -hu * 0.88, u1 = hu * 0.14, v0 = -hv * 0.8, v1 = hv * 0.46;
  bx(c, u0, v0, u1, v1, Y0, 0.16, stone);
  bx(c, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, Y0 + 0.16, 0.17, plaster);
  const n = bays(u1 - u0, 0.16);
  panes(c, u0, v0, u1, v1, Y0 + 0.022, Y0 + 0.125, 0.18, glz(c, '#5a685e'), { sides: [0, 1], frac: 0.8, e: 0.2 });
  panes(c, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, Y0 + 0.21, Y0 + 0.28, 0.14, glz(c, '#465460'), { frac: 0.4, off: 0.005 });
  for (const u of line(u0 - 0.008, u1 + 0.008, n + 1)) f.face(f.b.s, u, v1 + 0.014, 0, 1, -0.006, 0.006, Y0 + 0.165, Y0 + 0.328, timber, 0, 0.007);
  for (const y of [0.163, 0.315]) f.face(f.b.s, (u0 + u1) / 2, v1 + 0.014, 0, 1, -(u1 - u0) / 2 - 0.014, (u1 - u0) / 2 + 0.014, Y0 + y, Y0 + y + 0.014, timber, 0, 0.009);
  pitchedRoof(f, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, Y0 + 0.33, 0.2, roof, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: plaster });
  const um = (u0 + u1) / 2;
  disc(c, f.b.g, um, v1 + 0.014, 0, 1, Y0 + 0.39, 0.038, glz(c, '#5a7480'), winE(c, 0.2), 0.006, 10);
  for (const v of [v0 + 0.08, v1 - 0.14]) {
    bx(c, u0 + 0.05, v, u0 + 0.1, v + 0.05, Y0 + 0.33, 0.21, brickOf(c), timber);
  }
  detail(f, () => {
    for (const u of line(u0 + 0.04, u1 - 0.04, n + 1)) {
      emitStrut(f, f.b.s, [u - 0.03, Y0 + 0.178, v1 + 0.026], [u + 0.03, Y0 + 0.21, v1 + 0.026], 0.004, timber);
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4 - i; j++) bx(c, hu * 0.3 + j * 0.05 + i * 0.025, -hv * 0.78, hu * 0.3 + j * 0.05 + i * 0.025 + 0.042, -hv * 0.56, Y0 + i * 0.026, 0.022, shade(chairWood(c), 1 + (j % 2) * 0.14));
  });
  // the giant chair on a podium
  const cu = hu * 0.56, cv = -hv * 0.08;
  const w = Math.min(hu, hv) * 0.29;
  bx(c, cu - w - 0.03, cv - w - 0.03, cu + w + 0.03, cv + w + 0.03, Y0, 0.04, stone, c.k('#cfc3a8'));
  for (const s of [-1, 1]) for (const q of [-1, 1]) bx(c, cu + s * w - 0.022, cv + q * w - 0.022, cu + s * w + 0.022, cv + q * w + 0.022, Y0 + 0.04, 0.3, chair);
  bx(c, cu - w - 0.03, cv - w - 0.03, cu + w + 0.03, cv + w + 0.03, Y0 + 0.34, 0.052, chair, shade(chair, 1.2));
  for (const s of [-1, 1]) bx(c, cu + s * w - 0.022, cv - w - 0.022, cu + s * w + 0.022, cv - w + 0.022, Y0 + 0.392, 0.36, chair);
  for (const y of [0.52, 0.66]) bx(c, cu - w + 0.022, cv - w - 0.012, cu + w - 0.022, cv - w + 0.012, Y0 + y, 0.075, shade(chair, 1.12));
  for (const s of [-1, 1]) bx(c, cu + s * w - 0.012, cv - w + 0.02, cu + s * w + 0.012, cv + w - 0.02, Y0 + 0.11, 0.02, shade(chair, 0.9));
  for (const s of [-1, 1]) glow(c, cu + s * (w + 0.015), Y0 + 0.04, cv + w + 0.015, 0.018, 0.022, 0.018, '#ffdc90');
  detail(f, () => {
    // sample furniture on the pavement
    for (let i = 0; i < 3; i++) {
      const u = u0 + 0.1 + i * ((u1 - u0 - 0.2) / 2), v = Math.min(hv * 0.78, v1 + 0.14);
      bx(c, u - 0.04, v - 0.025, u + 0.04, v + 0.025, Y0 + 0.028, 0.008, c.k('#9a6a40'));
      for (const s of [-1, 1]) mx(c, u + s * 0.032, Y0, v, 0.008, 0.028, 0.03, timber);
      bx(c, u + 0.05, v - 0.018, u + 0.078, v + 0.018, Y0, 0.024, chair);
      bx(c, u + 0.072, v - 0.018, u + 0.08, v + 0.018, Y0 + 0.024, 0.036, chair);
    }
    lamps(c, 0.86, 0.86);
  });
}

/** 35. Bottle-Kiln Pottery Showroom: tall bottle-shaped brick kilns beside a long porcelain sales room with blue displays (after the Stoke-on-Trent potteries). */
function buildKilnShowroom(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#aa9c88');
  const brick = c.k(stratifiedPick(['#a9583c', '#96533f', '#b56a43'], lot.tx, lot.ty, 5527));
  const soot = shade(brick, 0.74), stone = c.k('#e9e0c8'), slate = c.k('#596470'), porcelain = c.k('#f4f6f2'), blue = c.k('#2b5f9e');
  const R = Math.min(hu, hv) * 0.3;
  const kiln = (u: number, v: number, r: number, h: number): void => {
    f.cyl(f.b.s, u, Y0, v, r, h * 0.36, brick, 14, r * 0.96, soot);
    f.cyl(f.b.s, u, Y0 + h * 0.36, v, r * 0.96, h * 0.3, brick, 14, r * 0.46, soot);
    f.cyl(f.b.s, u, Y0 + h * 0.66, v, r * 0.46, h * 0.34, brick, 14, r * 0.36, c.k('#2a2624'));
    for (const t of [0.14, 0.36]) f.cyl(f.b.m, u, Y0 + h * t, v, r * 1.02, 0.01, c.k('#4a4a4e'), 14, r * 1.0);
    f.cyl(f.b.s, u, Y0 + h - 0.028, v, r * 0.4, 0.028, soot, 14, r * 0.4, c.k('#2a2624'));
    archFace(f, f.b.s, u, v + r * 0.99, 0, 1, 0, r * 0.24, Y0, Y0 + h * 0.15, c.k('#32241e'), 0, 0.006, 6);
    if (c.lit > 0) archFace(f, f.b.e, u, v + r * 0.99, 0, 1, 0, r * 0.13, Y0, Y0 + h * 0.09, rgb('#ff8a3a'), 2.6, 0.01, 6);
  };
  kiln(-hu * 0.52, -hv * 0.44, R, 0.72);
  kiln(hu * 0.02, -hv * 0.56, R * 0.78, 0.58);
  // back workshop
  bx(c, hu * 0.36, -hv * 0.82, hu * 0.86, -hv * 0.16, Y0, 0.2, brick);
  pitchedRoof(f, hu * 0.36, -hv * 0.82, hu * 0.86, -hv * 0.16, Y0 + 0.2, 0.09, slate, { kind: 'gable', ridgeU: false, overhang: 0.01, gableWall: brick });
  // front showroom
  const a = hu * 0.86, v0 = hv * 0.04, v1 = hv * 0.52;
  bx(c, -a, v0, a, v1, Y0, 0.19, stone);
  bx(c, -a - 0.008, v0 - 0.008, a + 0.008, v1 + 0.008, Y0 + 0.145, 0.03, blue);
  arches(c, 0, -a, v0, a, v1, Y0 + 0.012, Y0 + 0.128, bays(2 * a, 0.17), glz(c, '#5c7480'), porcelain, { frac: 0.72, e: 0.2 });
  pitchedRoof(f, -a, v0, a, v1, Y0 + 0.19, 0.085, slate, { kind: 'hip', ridgeU: true, overhang: 0.014 });
  detail(f, () => {
    // giant blue-and-white jars on plinths
    const pv = Math.min(hv * 0.8, v1 + 0.12);
    for (const u of line(-a * 0.82, a * 0.82, hu > 0.9 ? 5 : 3)) {
      bx(c, u - 0.028, pv - 0.028, u + 0.028, pv + 0.028, Y0, 0.024, stone);
      f.ellipsoid(f.b.s, u, Y0 + 0.064, pv, 0.033, 0.04, 0.033, porcelain, 10, 6);
      f.cyl(f.b.s, u, Y0 + 0.053, pv, 0.0335, 0.018, blue, 10, 0.0335);
      f.cyl(f.b.s, u, Y0 + 0.1, pv, 0.012, 0.022, porcelain, 8, 0.017, blue);
    }
  });
  for (const s of [-1, 1]) glow(c, s * a * 0.98, Y0 + 0.1, v1 + 0.02, 0.018, 0.03, 0.018, '#ffc870');
}

/** 36. Motor Palace: an Art Deco car salon with a curved glass prow, stacked speed bands, a neon fin and a roof display turntable. */
function buildMotorPalace(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#93928e');
  const cream = c.k(stratifiedPick(['#f0e6cc', '#dfe8e2', '#f1d9c4'], lot.tx, lot.ty, 5528));
  const red = c.k('#a93a32'), black = c.k('#454a50'), chrome = c.k('#dde1e4'), glass = glz(c, '#5c8494');
  const a = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.2;
  const R = Math.min(a * 0.72, hv * 0.5);
  // rear hall
  bx(c, -a, v0, a, v1, Y0, 0.3, cream);
  panes(c, -a, v0, a, v1, Y0 + 0.19, Y0 + 0.245, 0.11, glz(c, '#48586a'), { sides: [1, 2, 3], frac: 0.82 });
  // half-round glass prow
  const seg = 12;
  const P = (rad: number, i: number, y: number): V3 => [Math.cos((i / seg) * Math.PI) * rad, y, v1 + Math.sin((i / seg) * Math.PI) * rad];
  const quad = (rad: number, i: number, y0: number, y1: number, bat: GeoBatch, col: RGB, e = 0): void => f.quad(bat, P(rad, i + 1, y0), P(rad, i, y0), P(rad, i, y1), P(rad, i + 1, y1), col, e);
  const ring = (rad: number, y0: number, y1: number, col: RGB, top: RGB): void => {
    for (let i = 0; i < seg; i++) {
      quad(rad, i, y0, y1, f.b.s, col);
      f.tri(f.b.s, [0, y1, v1], P(rad, i + 1, y1), P(rad, i, y1), top);
    }
  };
  ring(R, Y0, Y0 + 0.028, black, black);
  for (let i = 0; i < seg; i++) {
    quad(R - 0.02, i, Y0 + 0.028, Y0 + 0.16, f.b.g, glass, winE(c, 0.2));
    const p = P(R - 0.014, i, 0);
    mx(c, p[0], Y0 + 0.028, p[2], 0.009, 0.132, 0.009, chrome);
  }
  ring(R + 0.014, Y0 + 0.16, Y0 + 0.215, cream, shade(cream, 0.9));
  ring(R + 0.022, Y0 + 0.215, Y0 + 0.232, red, shade(red, 1.1));
  ring(R * 0.84, Y0 + 0.232, Y0 + 0.3, cream, c.k('#9d9a92'));
  for (const y of [0.25, 0.272]) {
    for (let i = 0; i < seg; i++) emitStrut(f, f.b.m, P(R * 0.85, i, Y0 + y), P(R * 0.85, i + 1, Y0 + y), 0.0045, red);
  }
  bx(c, -a - 0.012, v0 - 0.012, a + 0.012, v1 - 0.001, Y0 + 0.3, 0.02, red, c.k('#a9a59b'));
  // stepped central tower with neon fin
  bx(c, -0.11, v1 - 0.12, 0.11, v1 - 0.004, Y0 + 0.32, 0.12, cream);
  bx(c, -0.075, v1 - 0.1, 0.075, v1 - 0.016, Y0 + 0.44, 0.07, cream);
  mx(c, 0, Y0 + 0.3, v1 + 0.002, 0.03, 0.34, 0.012, black);
  for (const s of [-1, 1]) sign(c, 0.015 * s, v1 + 0.002, s, 0, -0.005, 0.005, Y0 + 0.36, Y0 + 0.62, '#ff5a4a', 0.002);
  sign(c, 0, v1 + 0.008, 0, 1, -0.008, 0.008, Y0 + 0.45, Y0 + 0.625, '#ffe06a', 0.004);
  // roof display turntables with cars
  const cars = [c.k('#2f6fb4'), c.k('#d8a32c')];
  const du = a * 0.58, dv = (v0 + v1) / 2 - 0.02, dr = Math.min(0.09, a * 0.24);
  [-1, 1].forEach((s, i) => {
    f.cyl(f.b.m, s * du, Y0 + 0.32, dv, dr, 0.018, chrome, 14);
    car(f, s * du, dv, i === 0, cars[i], Y0 + 0.334);
    glow(c, s * du, Y0 + 0.32, dv + dr + 0.012, 0.06, 0.012, 0.012, '#fff0c0');
  });
  detail(f, () => {
    car(f, -a * 0.4, v1 + R * 0.34, true, c.k('#8c2f39'), Y0);
    car(f, a * 0.36, v1 + R * 0.3, true, c.k('#2e6a52'), Y0);
    for (const s of [-1, 1]) flagPole(f, s * a * 0.94, hv * 0.78, Y0, 0.3, red);
  });
}

/** 37. Farm Machinery Barn: a silvery half-round steel hall with bright tractors lined up and a grain-leg style sign tower. */
function buildMachineryBarn(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#b09b74');
  const steel = c.k('#c3ccd2'), rib = c.k('#8d99a3'), red = c.k('#b63a2c'), white = c.k('#f2efe4'), tyre = c.k('#33353a');
  const paint = stratifiedPick([['#3d8b3d', '#e8c32e'], ['#c8402e', '#e9e4d4'], ['#2d6cb0', '#f0b632']], lot.tx, lot.ty, 5529).map(c.k);
  const u0 = -hu * 0.88, u1 = hu * 0.4, v0 = -hv * 0.84, v1 = hv * 0.18;
  const um = (u0 + u1) / 2, ru = (u1 - u0) / 2;
  const base = Y0 + 0.07;
  bx(c, u0, v0, u1, v1, Y0, 0.07, red);
  const rise = Math.min(0.34, ru * 0.8);
  f.barrelV(f.b.m, u0, u1, v0, v1, base, rise, steel, 12, 0, white);
  for (const v of line(v0 + 0.012, v1 - 0.012, Math.max(4, Math.round((v1 - v0) / 0.13)))) {
    for (let i = 0; i < 12; i++) {
      const t0 = (i / 12) * Math.PI, t1 = ((i + 1) / 12) * Math.PI;
      const k = 1 + 0.009 / rise, rx = ru * k, ry = rise * k;
      emitStrut(f, f.b.m, [um + Math.cos(t0) * rx, base + Math.sin(t0) * ry, v], [um + Math.cos(t1) * rx, base + Math.sin(t1) * ry, v], 0.0055, rib);
    }
  }
  // glazed end wall and big sliding door
  f.face(f.b.g, um, v1, 0, 1, -ru * 0.66, ru * 0.66, base + 0.004, base + rise * 0.56, glz(c, '#5c747c'), winE(c, 0.2), 0.006);
  for (const t of line(-ru * 0.66, ru * 0.66, 6)) f.face(f.b.s, um, v1, 0, 1, t - 0.005, t + 0.005, base, base + rise * 0.58, red, 0, 0.01);
  f.face(f.b.s, um, v1, 0, 1, -ru * 0.72, ru * 0.72, base + rise * 0.58, base + rise * 0.68, red, 0, 0.012);
  // parts office
  bx(c, u1 + 0.004, v0 + 0.02, hu * 0.88, v0 + (v1 - v0) * 0.55, Y0, 0.15, white);
  pitchedRoof(f, u1 + 0.012, v0 + 0.02, hu * 0.88, v0 + (v1 - v0) * 0.55, Y0 + 0.15, 0.06, red, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: white });
  panes(c, u1 + 0.004, v0 + 0.02, hu * 0.88, v0 + (v1 - v0) * 0.55, Y0 + 0.045, Y0 + 0.11, 0.1, glz(c, '#48586a'), { sides: [0, 1], frac: 0.6, off: 0.012 });
  // lattice sign tower
  const su = hu * 0.68, sv = v1 - 0.01;
  for (const s of [-1, 1]) for (const q of [-1, 1]) emitStrut(f, f.b.m, [su + s * 0.05, Y0, sv + q * 0.05], [su + s * 0.022, Y0 + 0.56, sv + q * 0.022], 0.006, rib);
  for (const y of [0.14, 0.28, 0.42]) for (const q of [-1, 1]) emitStrut(f, f.b.m, [su - 0.042, Y0 + y, sv + q * 0.038], [su + 0.036, Y0 + y + 0.11, sv + q * 0.03], 0.0035, rib);
  bx(c, su - 0.07, sv - 0.03, su + 0.07, sv + 0.03, Y0 + 0.55, 0.1, red);
  sign(c, su, sv + 0.03, 0, 1, -0.052, 0.052, Y0 + 0.575, Y0 + 0.625, '#ffe46a', 0.004);
  // tractors
  const tv = Math.min(hv * 0.64, v1 + 0.3);
  const k = hu > 0.9 ? 5 : 3;
  spread(-hu * 0.84, hu * 0.84, k).forEach((u, i) => {
    const col = paint[i % 2];
    bx(c, u - 0.026, tv - 0.02, u + 0.026, tv + 0.085, Y0 + 0.038, 0.038, col);
    bx(c, u - 0.032, tv - 0.066, u + 0.032, tv - 0.014, Y0 + 0.052, 0.02, col);
    bx(c, u - 0.028, tv - 0.064, u + 0.028, tv - 0.022, Y0 + 0.122, 0.012, paint[1]);
    for (const s of [-1, 1]) {
      disc(c, f.b.m, u + s * 0.036, tv - 0.036, s, 0, Y0 + 0.046, 0.044, tyre, 0, 0.008, 10);
      disc(c, f.b.m, u + s * 0.036, tv - 0.036, -s, 0, Y0 + 0.046, 0.044, tyre, 0, 0.001, 10);
      disc(c, f.b.m, u + s * 0.036, tv - 0.036, s, 0, Y0 + 0.046, 0.018, paint[1], 0, 0.011, 8);
      disc(c, f.b.m, u + s * 0.03, tv + 0.062, s, 0, Y0 + 0.026, 0.026, tyre, 0, 0.006, 8);
      disc(c, f.b.m, u + s * 0.03, tv + 0.062, -s, 0, Y0 + 0.026, 0.026, tyre, 0, 0.001, 8);
      mx(c, u + s * 0.022, Y0 + 0.072, tv - 0.058, 0.005, 0.05, 0.005, tyre);
    }
    mx(c, u + 0.01, Y0 + 0.076, tv + 0.04, 0.008, 0.045, 0.008, tyre);
    glow(c, u, Y0 + 0.048, tv + 0.089, 0.03, 0.012, 0.008, '#fff0c0');
  });
}

/** 38. Boomerang Car Lot: a glass sales hut under an upswept Googie roof, a starburst sign and rows of cars under bunting. */
function buildBoomerangCarLot(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#6f7176');
  const teal = c.k(stratifiedPick(['#38b0a4', '#e8694a', '#e9b830'], lot.tx, lot.ty, 5530));
  const white = c.k('#f5f3ea'), dark = c.k('#484c54');
  const a = hu * 0.82, v0 = -hv * 0.82, v1 = -hv * 0.14;
  // glass office
  bx(c, -a * 0.84, v0, -a * 0.56, v1 - 0.02, Y0, 0.19, c.k('#b9764e'));
  f.box(f.b.g, a * 0.04, Y0, (v0 + v1) / 2, a * 1.16, 0.19, v1 - v0 - 0.06, glz(c, '#70a0ac', true), { e: winE(c, 0.2), noBottom: true });
  for (const u of line(-a * 0.52, a * 0.6, 7)) mx(c, u, Y0, v1 - 0.027, 0.009, 0.19, 0.009, white);
  // upswept boomerang roof, two planes dipping to a valley
  const z0 = v0 - 0.0, z1 = v1 + 0.08;
  const roofPlane = (ua: number, ya: number, ub: number, yb: number): void => {
    const t = 0.028;
    f.quad(f.b.s, [ua, ya + t, z1], [ub, yb + t, z1], [ub, yb + t, z0], [ua, ya + t, z0], white);
    f.quad(f.b.s, [ua, ya, z1], [ub, yb, z1], [ub, yb + t, z1], [ua, ya + t, z1], teal);
    f.quad(f.b.s, [ub, yb, z0], [ua, ya, z0], [ua, ya + t, z0], [ub, yb + t, z0], teal);
    f.quad(f.b.s, [ua, ya, z0], [ub, yb, z0], [ub, yb, z1], [ua, ya, z1], shade(teal, 0.8));
  };
  roofPlane(-a, Y0 + 0.28, -a * 0.34, Y0 + 0.19);
  roofPlane(-a * 0.34, Y0 + 0.19, a, Y0 + 0.43);
  f.face(f.b.s, a, (z0 + z1) / 2, 1, 0, -(z1 - z0) / 2, (z1 - z0) / 2, Y0 + 0.43, Y0 + 0.458, teal, 0, 0);
  f.face(f.b.s, -a, (z0 + z1) / 2, -1, 0, -(z1 - z0) / 2, (z1 - z0) / 2, Y0 + 0.28, Y0 + 0.308, teal, 0, 0);
  mx(c, a * 0.78, Y0, v1 + 0.04, 0.018, 0.37, 0.018, dark);
  glow(c, a * 0.2, Y0 + 0.19, v1 + 0.03, a * 0.6, 0.008, 0.016, '#fff2c4');
  detail(f, () => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - (i % 2); j++) f.cyl(f.b.m, -a * 0.7 + i * 0.052, Y0 + j * 0.017, v1 + 0.045, 0.022, 0.015, c.k('#2c2e33'), 8, 0.022);
    for (const u of spread(-a * 0.5, a * 0.9, 5)) {
      mx(c, u, Y0, hv * 0.08, 0.006, 0.04, 0.006, dark);
      mx(c, u, Y0 + 0.04, hv * 0.08, 0.042, 0.026, 0.006, c.k('#ffd83c'));
    }
    for (const u of line(a * 0.2, a * 0.5, 2)) bench(f, u, v1 + 0.025, true, Y0);
  });
  // starburst sign
  const su = -a * 0.88, sv = hv * 0.76;
  for (const du of [-0.018, 0.018]) mx(c, su + du, Y0, sv, 0.012, 0.46, 0.012, dark);
  bx(c, su - 0.055, sv - 0.016, su + 0.055, sv + 0.016, Y0 + 0.3, 0.09, teal);
  sign(c, su, sv + 0.016, 0, 1, -0.042, 0.042, Y0 + 0.325, Y0 + 0.365, '#ffe35a', 0.004);
  const cy = Y0 + 0.52;
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    const len = i % 2 ? 0.045 : 0.08;
    emitStrut(f, f.b.m, [su, cy, sv], [su + Math.cos(t) * len, cy + Math.sin(t) * len, sv], 0.0055, c.k('#ffd23c'));
  }
  glow(c, su, cy - 0.016, sv, 0.032, 0.032, 0.032, '#ffe88a');
  // car rows
  const cols = ['#c4453a', '#3a78b4', '#efe9da', '#e2a52e', '#3f8a5a', '#7a4a8c'].map(c.k);
  const k = Math.max(3, Math.min(9, Math.round(hu * 7)));
  [hv * 0.24, hv * 0.58].forEach((v, row) => {
    spread(-a * 0.72, a * 0.92, k).forEach((u, i) => car(f, u, v, false, cols[(i + row * 2 + lot.tx) % cols.length], Y0));
  });
  // bunting strung between poles
  detail(f, () => {
    for (const s of [-1, 1]) {
      mx(c, s * a * 0.96 + (s < 0 ? 0.06 : 0), Y0, hv * 0.42, 0.01, 0.2, 0.01, white);
    }
    const p0 = -a * 0.96 + 0.06, p1 = a * 0.96;
    mx(c, (p0 + p1) / 2, Y0 + 0.194, hv * 0.42, p1 - p0, 0.004, 0.004, dark);
    const m = Math.round((p1 - p0) / 0.07);
    for (let i = 0; i < m; i++) {
      const u = p0 + ((i + 0.5) / m) * (p1 - p0);
      const col = cols[i % cols.length];
      f.tri(f.b.s, [u - 0.022, Y0 + 0.193, hv * 0.424], [u, Y0 + 0.158, hv * 0.424], [u + 0.022, Y0 + 0.193, hv * 0.424], col);
      f.tri(f.b.s, [u + 0.022, Y0 + 0.193, hv * 0.416], [u, Y0 + 0.158, hv * 0.416], [u - 0.022, Y0 + 0.193, hv * 0.416], col);
    }
  });
}

/** 39. Flat-Pack Furniture Megastore: a huge ribbed metal shed in one loud colour, a glass entry tower with a stair, flags and a trolley park. */
function buildFlatPackStore(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#77797d');
  const [body, accent] = stratifiedPick([['#2b5c9e', '#f2c230'], ['#2f7a5a', '#f08a2c'], ['#c0453a', '#f4ecd4']], lot.tx, lot.ty, 5531).map(c.k);
  const white = c.k('#eef0ee'), dark = c.k('#4a4e55');
  const a = hu * 0.9, v0 = -hv * 0.86, v1 = hv * 0.24;
  const H = 0.36;
  bx(c, -a, v0, a, v1, Y0, H, body, c.k('#c4c8c8'));
  detail(f, () => {
    for (const d of ALL) {
      const s = side(d, -a, v0, a, v1);
      for (const t of line(-s.w / 2 + 0.02, s.w / 2 - 0.02, bays(s.w, 0.085, 20))) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, t - 0.006, t + 0.006, Y0 + 0.01, Y0 + H - 0.014, shade(body, 1.16), 0, 0.004);
    }
  });
  parapet(f, -a - 0.006, v0 - 0.006, a + 0.006, v1 + 0.006, Y0 + H - 0.006, 0.04, 0.022, accent);
  // rows of rooflights and plant
  const rows = hv > 0.9 ? 4 : 2;
  for (const v of spread(v0 + 0.04, v1 - 0.04, rows)) {
    for (const u of spread(-a + 0.04, a - 0.04, 3)) f.barrelU(f.b.g, u - a * 0.2, u + a * 0.2, v - 0.035, v + 0.035, Y0 + H + 0.002, 0.03, glz(c, '#a8ccd4', true), 6, winE(c, 0.14), white);
  }
  // glass entry tower projecting from the front
  const tu0 = a * 0.3, tu1 = a * 0.86, tv1 = v1 + Math.min(0.22, hv * 0.3);
  f.box(f.b.g, (tu0 + tu1) / 2, Y0, (v1 + tv1) / 2, tu1 - tu0, 0.43, tv1 - v1 - 0.004, glz(c, '#78aab8', true), { e: winE(c, 0.18), noBottom: true });
  for (const u of line(tu0, tu1, 4)) mx(c, u, Y0, tv1 + 0.002, 0.012, 0.426, 0.012, white);
  for (const y of [0.14, 0.28]) mx(c, (tu0 + tu1) / 2, Y0 + y, tv1 + 0.004, tu1 - tu0, 0.01, 0.008, white);
  emitStrut(f, f.b.m, [tu0 + 0.03, Y0 + 0.02, tv1 + 0.014], [tu1 - 0.03, Y0 + 0.27, tv1 + 0.014], 0.009, accent);
  bx(c, tu0 - 0.022, v1 - 0.012, tu1 + 0.022, tv1 + 0.03, Y0 + 0.43, 0.034, accent);
  // oval roof sign on the wall
  const su = -a * 0.38, sw = Math.min(0.24, a * 0.42);
  f.face(f.b.s, su, v1, 0, 1, -sw, sw, Y0 + 0.19, Y0 + 0.31, accent, 0, 0.008);
  sign(c, su, v1, 0, 1, -sw * 0.82, sw * 0.82, Y0 + 0.215, Y0 + 0.285, '#fff3b8', 0.012);
  panes(c, -a, v0, tu0 - 0.03, v1, Y0 + 0.012, Y0 + 0.1, 0.14, glz(c, '#5a7480'), { sides: [0], frac: 0.86, e: 0.2, off: 0.008 });
  // car park with flags
  const pv = hv * 0.66;
  const k = Math.max(3, Math.min(10, Math.round(hu * 7)));
  spread(-a * 0.92, a * 0.92, k).forEach((u, i) => {
    f.flat(f.b.s, u - 0.055, pv - 0.08, u - 0.047, pv + 0.08, Y0 + 0.002, white);
    if (i % 3 !== 1) car(f, u, pv, false, c.k(['#e4e4e0', '#c4453a', '#3a6ea8', '#53575e'][(i + lot.tx) % 4]), Y0);
  });
  for (const u of line(-a * 0.92, -a * 0.56, 3)) flagPole(f, u, hv * 0.88 - 0.02, Y0, 0.34, body);
  detail(f, () => {
    for (const u of line(-a * 0.2, a * 0.14, 4)) {
      mx(c, u, Y0 + 0.02, v1 + 0.07, 0.034, 0.024, 0.048, c.k('#b9bec4'));
      mx(c, u, Y0, v1 + 0.07, 0.008, 0.02, 0.04, dark);
    }
  });
}

/** 40. Helix Motor Gallery: cars parked along a continuous spiral ramp that winds round a glass lift drum. */
function buildHelixMotors(lot: Lot): void {
  const c = mk(lot);
  const { f, hu, hv } = c;
  site(c, '#a4a7ab');
  const white = c.k('#f0f1ee'), edge = c.k(stratifiedPick(['#e2533f', '#2f86c4', '#e5a72c'], lot.tx, lot.ty, 5532)), steel = c.k('#7f8993');
  const R = Math.min(hu, hv) * 0.82, r = R * 0.58;
  const turns = 3, per = 16, climb = 0.17;
  const P = (rad: number, i: number, y: number): V3 => {
    const t = (i / per) * Math.PI * 2 + Math.PI / 2;
    return [Math.cos(t) * rad, y, Math.sin(t) * rad];
  };
  const yAt = (i: number): number => Y0 + 0.012 + (i / per) * climb;
  for (let i = 0; i < turns * per; i++) {
    const y0 = yAt(i), y1 = yAt(i + 1), t = 0.02;
    f.quad(f.b.s, P(R, i, y0 + t), P(r, i, y0 + t), P(r, i + 1, y1 + t), P(R, i + 1, y1 + t), c.k('#b4b8bc'));
    f.quad(f.b.s, P(r, i, y0), P(R, i, y0), P(R, i + 1, y1), P(r, i + 1, y1), steel);
    f.quad(f.b.s, P(R, i + 1, y1), P(R, i, y0), P(R, i, y0 + t), P(R, i + 1, y1 + t), white);
    emitStrut(f, f.b.s, P(R - 0.006, i, y0 + 0.05), P(R - 0.006, i + 1, y1 + 0.05), 0.006, edge);
    if (i % 2 === 0) {
      const p = P(R - 0.006, i, 0);
      mx(c, p[0], y0 + t, p[2], 0.006, 0.03, 0.006, steel);
    }
    if (i % 4 === 2) {
      const p = P((R + r) / 2, i + 0.5, 0);
      const t2 = ((i + 0.5) / per) * Math.PI * 2 + Math.PI / 2;
      car(f, p[0], p[2], Math.abs(Math.sin(t2)) > 0.7, c.k(['#c4453a', '#2d5f9e', '#e8e6de', '#d9a12c', '#3b7d58'][(i + lot.ty) % 5]), yAt(i + 0.5) + t);
      glow(c, p[0], yAt(i + 0.5) + t, p[2] + 0.05, 0.012, 0.01, 0.012, '#fff0c8');
    }
  }
  for (let i = 0; i < 8; i++) {
    const p = P(r + 0.012, i * 2 + 1, 0);
    mx(c, p[0], Y0, p[2], 0.022, turns * climb + 0.02, 0.022, white);
  }
  // glass lift drum and canopy disc
  const H = turns * climb + 0.14;
  f.cyl(f.b.g, 0, Y0, 0, r * 0.68, H, glz(c, '#7ab0c0', true), 16, r * 0.68);
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * Math.PI * 2;
    mx(c, Math.cos(t) * r * 0.69, Y0, Math.sin(t) * r * 0.69, 0.01, H, 0.01, white);
    if (c.lit > 0) {
      const m = t + Math.PI / 8;
      const d = r * 0.68 * Math.cos(Math.PI / 16);
      f.face(f.b.g, Math.cos(m) * d, Math.sin(m) * d, Math.cos(m), Math.sin(m), -r * 0.12, r * 0.12, Y0 + 0.02, Y0 + H - 0.03, glz(c, '#b4dce6', true), 0.18, 0.01);
    }
  }
  for (let k = 1; k <= 3; k++) f.cyl(f.b.s, 0, Y0 + k * climb, 0, r * 0.72, 0.014, white, 16, r * 0.72);
  f.cyl(f.b.s, 0, Y0 + H, 0, r * 0.98, 0.034, white, 20, r * 0.98, c.k('#d4d6d2'));
  f.cyl(f.b.s, 0, Y0 + H + 0.036, 0, r * 0.62, 0.012, edge, 20, r * 0.62);
  car(f, 0, 0, true, c.k('#d8d8d4'), Y0 + H + 0.048);
  glow(c, 0, Y0 + H + 0.048, r * 0.4, r * 0.7, 0.01, 0.014, '#fff0c8');
  detail(f, () => {
    for (const s of [-1, 1]) {
      for (const q of [-1, 1]) {
        const u = s * (hu - 0.09), v = q * (hv - 0.09);
        f.tree(u, v, 0.4, 0.35 + s * 0.1 + q * 0.2, false, Y0);
      }
    }
  });
}

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  rb2_guildTreasury: 'lamp bench urn',
  rb2_roundKeepVault: 'barrel cart lamp',
  rb2_cloisterLending: 'urn bench birdbath',
  rb2_draftBankCourt: 'bollards bench lamp',
  rb2_jewelBoxBank: 'topiary lamp bench',
  rb2_rotundaTrust: 'topiary bollards lamp bench',
  rb2_coinStackBank: 'bollards planter bench',
  rb2_floatingVaultBank: 'bollards bench planter lamp',
  rb2_caravanserai: 'urn crates cart pots',
  rb2_clothHall: 'crates cart sign bench',
  rb2_fairTents: 'crates produce cart barrel',
  rb2_frontierPost: 'barrel crates cart sign',
  rb2_qilouEmporium: 'crates pots sign bike',
  rb2_ringExchange: 'bench crates lamp sign',
  rb2_basketEmporium: 'produce crates cart pots',
  rb2_gridshellMarket: 'produce crates cafe bike',
  rb2_shopBridge: 'barrel crates lamp sign',
  rb2_timberRows: 'barrel sign bench crates',
  rb2_crescentArcade: 'lamp bench planter cafe',
  rb2_tiledPatio: 'urn pots bench',
  rb2_lanternStreet: 'crates sign pots bench',
  rb2_spiralWalk: 'planter bench sign',
  rb2_outletVillage: 'bench planter rack bins',
  rb2_cushionArcade: 'cafe planter bench',
  rb2_tradingRows: 'crates pallets cart produce',
  rb2_frameStore: 'planter rack bench',
  rb2_copperTowerStore: 'lamp planter bench sign',
  rb2_lionGateStore: 'urn lamp planter bench',
  rb2_rooftopFairStore: 'parasol planter rack sign',
  rb2_honeycombStore: 'planter bench rack bollards',
  rb2_foldedRoofStore: 'planter rack bench sign',
  rb2_crystalLoopStore: 'planter bench bollards',
  rb2_carriageWorks: 'cart barrel pallets sign',
  rb2_giantChairHall: 'pallets sign planter bench',
  rb2_kilnShowroom: 'pots urn pallets sign',
  rb2_motorPalace: 'bollards lamp sign bench',
  rb2_machineryBarn: 'pallets barrel cart sign',
  rb2_boomerangCarLot: 'bollards sign lamp bins',
  rb2_flatPackStore: 'pallets rack bins sign',
  rb2_helixMotors: 'bollards planter sign lamp',
};

export const COM_RETAIL_BANKS2_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  { name: 'rb2_guildTreasury', label: 'Stepped-Gable Guild Treasury', style: 'Flemish Guild House', fn: buildGuildTreasury, structures: ['bank', 'emporium'], minEra: 1 },
  { name: 'rb2_roundKeepVault', label: 'Round Tower Strongroom', style: 'Walled Stone Keep', fn: buildRoundKeepVault, structures: ['bank'], minEra: 1 },
  { name: 'rb2_cloisterLending', label: 'Cloister Lending House', style: 'Italian Charity Bank Court', fn: buildCloisterLendingHouse, structures: ['bank'], minEra: 1 },
  { name: 'rb2_draftBankCourt', label: 'Lantern Courtyard Draft Bank', style: 'Shanxi Draft-Bank Courtyard', fn: buildDraftBankCourt, structures: ['bank'], minEra: 1 },
  { name: 'rb2_jewelBoxBank', label: 'Jewel-Box Arch Bank', style: 'Prairie Terracotta Jewel Box', fn: buildJewelBoxBank, structures: ['bank'], minEra: 3 },
  { name: 'rb2_rotundaTrust', label: 'Domed Rotunda Trust', style: 'Marble Rotunda Trust', fn: buildRotundaTrust, structures: ['bank'], minEra: 3 },
  { name: 'rb2_coinStackBank', label: 'Coin-Stack Bank', style: 'Slipped Disc Tower', fn: buildCoinStackBank, structures: ['bank'], minEra: 5 },
  { name: 'rb2_floatingVaultBank', label: 'Floating Gold Vault Bank', style: 'Raised Gilded Strongroom', fn: buildFloatingVaultBank, structures: ['bank'], minEra: 4 },
  { name: 'rb2_caravanserai', label: 'Caravanserai Trade Court', style: 'Silk Road Caravanserai', fn: buildCaravanserai, structures: ['emporium'], minEra: 1 },
  { name: 'rb2_clothHall', label: 'Belfry Cloth Hall', style: 'Gothic Cloth Hall', fn: buildGothicClothHall, structures: ['emporium'], minEra: 1 },
  { name: 'rb2_fairTents', label: "Merchants' Fair Tents", style: 'Striped Fair Pavilions', fn: buildFairTents, structures: ['emporium'], minEra: 1 },
  { name: 'rb2_frontierPost', label: 'Frontier Trading Post', style: 'False-Front Clapboard', fn: buildFrontierPost, structures: ['emporium'], minEra: 2 },
  { name: 'rb2_qilouEmporium', label: 'Balcony Arcade Emporium', style: 'Qilou Arcade House', fn: buildQilouEmporium, structures: ['emporium', 'boutique_arcade'], minEra: 3 },
  { name: 'rb2_ringExchange', label: 'Ring-Court Exchange', style: 'Circular Arcade Market', fn: buildRingExchange, structures: ['emporium'], minEra: 3 },
  { name: 'rb2_basketEmporium', label: 'Giant Basket Emporium', style: 'Programmatic Basket Architecture', fn: buildBasketEmporium, structures: ['emporium'], minEra: 4 },
  { name: 'rb2_gridshellMarket', label: 'Timber Wave-Roof Market', style: 'Timber Gridshell', fn: buildGridshellMarket, structures: ['emporium'], minEra: 5 },
  { name: 'rb2_shopBridge', label: 'Bridge of Little Shops', style: 'Canal Shop Bridge', fn: buildShopBridge, structures: ['boutique_arcade'], minEra: 2 },
  { name: 'rb2_timberRows', label: 'Two-Tier Timber Rows', style: 'Raised Half-Timber Gallery', fn: buildTimberRows, structures: ['boutique_arcade', 'emporium'], minEra: 2 },
  { name: 'rb2_crescentArcade', label: 'Crescent Colonnade Shops', style: 'Regency Crescent', fn: buildCrescentArcade, structures: ['boutique_arcade'], minEra: 2 },
  { name: 'rb2_tiledPatio', label: 'Tiled Patio Silk Arcade', style: 'Andalusian Patio Market', fn: buildTiledPatioArcade, structures: ['boutique_arcade'], minEra: 2 },
  { name: 'rb2_lanternStreet', label: 'Lantern Shopping Street', style: 'Canopied Shotengai', fn: buildLanternShotengai, structures: ['boutique_arcade'], minEra: 3 },
  { name: 'rb2_spiralWalk', label: 'Spiral Walk Arcade', style: 'Ramped Courtyard Galleries', fn: buildSpiralWalk, structures: ['boutique_arcade'], minEra: 4 },
  { name: 'rb2_outletVillage', label: 'Outlet Village Green', style: 'Gabled Outlet Court', fn: buildOutletVillage, structures: ['boutique_arcade'], minEra: 4 },
  { name: 'rb2_cushionArcade', label: 'Cloud-Cushion Arcade', style: 'Inflated Canopy Court', fn: buildCushionArcade, structures: ['boutique_arcade'], minEra: 5 },
  { name: 'rb2_tradingRows', label: 'Three-Gallery Trading Rows', style: 'Russian Revival Arcade Store', fn: buildTradingRows, structures: ['department_store', 'emporium'], minEra: 2 },
  { name: 'rb2_frameStore', label: 'Round-Corner Terracotta Store', style: 'Chicago School Frame', fn: buildFrameStore, structures: ['department_store'], minEra: 3 },
  { name: 'rb2_copperTowerStore', label: 'Copper-Tower Department Store', style: 'Art Deco Tower Store', fn: buildCopperTowerStore, structures: ['department_store'], minEra: 3 },
  { name: 'rb2_lionGateStore', label: 'Lion-Gate Store with Roof Shrine', style: 'Japanese Palace Store', fn: buildLionGateStore, structures: ['department_store'], minEra: 3 },
  { name: 'rb2_rooftopFairStore', label: 'Rooftop Ferris Wheel Store', style: 'Mid-Century Rooftop Fairground', fn: buildRooftopFairStore, structures: ['department_store'], minEra: 4 },
  { name: 'rb2_honeycombStore', label: 'Honeycomb Screen Store', style: 'Precast Sunscreen Box', fn: buildHoneycombStore, structures: ['department_store'], minEra: 4 },
  { name: 'rb2_foldedRoofStore', label: 'Zigzag-Roof Pavilion Store', style: 'Folded-Plate Modern', fn: buildFoldedRoofStore, structures: ['department_store', 'showroom'], minEra: 4 },
  { name: 'rb2_crystalLoopStore', label: 'Crystal-Loop Stone Store', style: 'Faceted Glass Spiral', fn: buildCrystalLoopStore, structures: ['department_store'], minEra: 5 },
  { name: 'rb2_carriageWorks', label: 'Carriage Works Showroom', style: 'Coach-Builder Yard', fn: buildCarriageWorks, structures: ['showroom'], minEra: 2 },
  { name: 'rb2_giantChairHall', label: 'Giant-Chair Furniture Hall', style: 'Joiners Guild Showroom', fn: buildGiantChairHall, structures: ['showroom'], minEra: 2 },
  { name: 'rb2_kilnShowroom', label: 'Bottle-Kiln Pottery Showroom', style: 'Potbank Sales Room', fn: buildKilnShowroom, structures: ['showroom'], minEra: 2 },
  { name: 'rb2_motorPalace', label: 'Curved-Glass Motor Palace', style: 'Art Deco Car Salon', fn: buildMotorPalace, structures: ['showroom'], minEra: 3 },
  { name: 'rb2_machineryBarn', label: 'Farm Machinery Barn', style: 'Steel Quonset Dealership', fn: buildMachineryBarn, structures: ['showroom'], minEra: 3 },
  { name: 'rb2_boomerangCarLot', label: 'Boomerang-Roof Car Lot', style: 'Googie Car Lot', fn: buildBoomerangCarLot, structures: ['showroom'], minEra: 4 },
  { name: 'rb2_flatPackStore', label: 'Flat-Pack Furniture Megastore', style: 'Big-Box Showroom', fn: buildFlatPackStore, structures: ['showroom', 'department_store'], minEra: 4 },
  { name: 'rb2_helixMotors', label: 'Spiral-Ramp Motor Gallery', style: 'Helix Display Ramp', fn: buildHelixMotors, structures: ['showroom'], minEra: 5 },
], YARDS);
