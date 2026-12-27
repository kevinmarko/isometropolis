/**
 * 35 retail stores, showrooms & banks. Registered via this file's COM_RETAIL_BANKS_CATALOG array.
 *
 * Salt band 3550-3599 (lot.r / hash01 / stratifiedPick). Every builder keeps its roofline outside detail(), puts fine props
 * (lamps, rails, bikes, bunting) inside detail(), emits nothing emissive on dark lots, and stays inside the lot.
 */
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';
import { rgb, shade, type GeoBatch, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  bench,
  car,
  clockFace,
  cornice,
  detail,
  farOnly,
  flagPole,
  lampPost,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  stripedAwning,
  weatherCol,
  windowRows,
  windowedBlock,
  type BlockStyle,
  type Lot,
} from '../kit.ts';
import { archFace } from '../heroKit.ts';
import { emitStrut, dayGlassTint, COOL_LIT, WARM_LIT } from '../world/shared.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import { dressed, wallWindows } from './resTrim.ts';

const Y0 = 0.008;

interface C {
  lot: Lot;
  f: Lot['f'];
  hu: number;
  hv: number;
  boarded: boolean;
  lit: number;
  wc: (c: RGB) => RGB;
  k: (hex: string) => RGB;
  seed: number;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc,
    k: (hex: string) => wc(rgb(hex)),
    seed: lot.tx * prime + lot.ty * 37,
  };
}

/** Whole-lot paving pad (top at Y0). */
function site(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.k(hex), 0, Y0);
}

/** Daytime glass tint that keeps reflective glass by day and lets the shader steer the night hue. */
function glz(c: C, hex: string, cool = true): RGB {
  return dayGlassTint(c.k(hex), cool ? COOL_LIT : WARM_LIT, c.lit > 0, 0.15);
}

/** Office-band window emissive (0.12-0.228). 0.2 maps to the shader's late-shift 'always lit' level; 0.22+ saturates to flat white, so never use it on big glass. Zero on dark lots. */
function winE(c: C, k = 0.2): number {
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

interface SideSpec {
  cu: number;
  cv: number;
  nu: number;
  nv: number;
  w: number;
}

/** Wall centre, outward normal and width of local side d (0 +v, 1 +u, 2 -v, 3 -u) of a rect. */
function sideSpec(d: number, u0: number, v0: number, u1: number, v1: number): SideSpec {
  if (d === 0) return { cu: (u0 + u1) / 2, cv: v1, nu: 0, nv: 1, w: u1 - u0 };
  if (d === 1) return { cu: u1, cv: (v0 + v1) / 2, nu: 1, nv: 0, w: v1 - v0 };
  if (d === 2) return { cu: (u0 + u1) / 2, cv: v0, nu: 0, nv: -1, w: u1 - u0 };
  return { cu: u0, cv: (v0 + v1) / 2, nu: -1, nv: 0, w: v1 - v0 };
}

/** Glass panes on one wall: a single ribbon in the far LOD, separate bays (core shows through as mullions) near. */
function glazing(c: C, d: number, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, bays: number, col: RGB, inset = 0.012, off = 0.003, eWin = 0.2): void {
  const f = c.f;
  const s = sideSpec(d, u0, v0, u1, v1);
  const half = s.w / 2 - inset;
  if (half <= 0.01 || y1 - y0 < 0.01) return;
  const e = winE(c, eWin);
  farOnly(f, () => f.face(f.b.g, s.cu, s.cv, s.nu, s.nv, -half, half, y0, y1, col, e, off));
  detail(f, () => {
    const w = (2 * half) / bays;
    for (let i = 0; i < bays; i++) {
      const a = -half + i * w + w * 0.07, b = -half + (i + 1) * w - w * 0.07;
      f.face(f.b.g, s.cu, s.cv, s.nu, s.nv, a, b, y0, y1, col, e, off);
      // transom bar across the bay, so tall glass reads as framed sashes up close
      if (y1 - y0 > 0.04) f.face(f.b.s, s.cu, s.cv, s.nu, s.nv, a, b, y0 + (y1 - y0) * 0.68 - 0.002, y0 + (y1 - y0) * 0.68 + 0.002, c.k('#d5dbd8'), 0, off + 0.004);
    }
  });
}

interface GlassBlockOpts {
  glass: RGB;
  core: RGB;
  slab: RGB;
  roof?: RGB;
  fh?: number;
  bayW?: number;
  sides?: number[];
  e?: number;
}

/** Floor-by-floor glass volume: solid core, proud slabs, recessed pane bands. Returns the top of the cap slab. */
function glassBlock(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, o: GlassBlockOpts): number {
  const f = c.f;
  const fh = o.fh ?? FLOOR_H * 1.02;
  const slabH = 0.014;
  const H = floors * fh;
  f.rbox(f.b.s, u0, v0, u1, v1, y, H, o.core, { top: o.roof ?? o.slab });
  const sides = o.sides ?? [0, 1, 2, 3];
  for (let i = 0; i < floors; i++) {
    const yb = y + i * fh;
    f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, yb, slabH, o.slab);
    for (const d of sides) {
      const s = sideSpec(d, u0, v0, u1, v1);
      const bays = Math.max(1, Math.round(s.w / (o.bayW ?? 0.11)));
      glazing(c, d, u0, v0, u1, v1, yb + slabH + 0.003, yb + fh - 0.003, bays, o.glass, 0.012, 0.003, o.e ?? 0.2);
    }
  }
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y + H, slabH, o.slab, { top: o.roof ?? shade(o.slab, 1.08) });
  return y + H + slabH;
}

/** Masonry block via windowedBlock with roof clutter off (callers add their own roofs). */
function blk(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, wall: RGB, trim: RGB, o: Partial<BlockStyle> & { cap?: string } = {}): number {
  const { cap, ...rest } = o;
  const top = windowedBlock(
    c.f,
    u0,
    v0,
    u1,
    v1,
    y,
    floors,
    { wall, trim, roof: c.k('#8d877d'), win: c.k('#46586a'), lit: c.lit, boarded: c.boarded, clutter: false, ...rest },
    c.seed
  );
  // roof membrane tone chosen per design (grey, sage or stone) instead of the generic varied flat roof
  if (u1 - u0 > 0.14 && v1 - v0 > 0.14) {
    c.f.flat(c.f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, top + 0.004, c.k(cap ?? stratifiedPick(['#8a929a', '#7d9870', '#a09a8c'], c.lot.tx, c.lot.ty, 3563)));
  }
  return top;
}

/** Row of round columns with square plinths and capitals. */
function columns(c: C, us: number[], v: number, y: number, h: number, r: number, col: RGB, seg = 8, flare = 0.92): void {
  const f = c.f;
  for (const u of us) {
    f.cyl(f.b.s, u, y, v, r, h, col, seg, r * flare);
    f.box(f.b.s, u, y, v, r * 2.5, 0.008, r * 2.5, shade(col, 0.92));
    f.box(f.b.s, u, y + h - 0.008, v, r * 2.7, 0.008, r * 2.7, shade(col, 1.05));
  }
}

/** Stack of steps rising toward the building, spanning u0..u1 and reaching from vWall out to vWall + n * run. */
function steps(c: C, u0: number, u1: number, vWall: number, y: number, n: number, rise: number, run: number, col: RGB): number {
  for (let i = 0; i < n; i++) {
    c.f.rbox(c.f.b.s, u0, vWall, u1, vWall + (n - i) * run, y + i * rise, rise, shade(col, 0.94 + i * 0.03), { top: shade(col, 1.04 + i * 0.02) });
  }
  return y + n * rise;
}

/** Flat disc on a wall face (vault doors, medallions, clock-like dials). */
function disc(c: C, bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, yc: number, r: number, col: RGB, e = 0, off = 0.006, seg = 14): void {
  const tu = nv;
  const tv = -nu;
  const bu = cu + nu * off;
  const bv = cv + nv * off;
  const p = (a: number): [number, number, number] => [bu + tu * Math.cos(a) * r, yc + Math.sin(a) * r, bv + tv * Math.cos(a) * r];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    c.f.tri(bat, [bu, yc, bv], p(a0), p(a1), col, e);
  }
}

/** Neon-band (0.9-2.0) sign face, only when powered. */
function neon(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, hex: string, e = 1.4, off = 0.008): void {
  if (c.lit > 0 && !c.boarded) c.f.face(c.f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, rgb(hex), e, off);
}

/** Steady 2.5+ accent box (lanterns, braziers, pool glints), only when powered. */
function glow(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, hex: string, e = 2.8): void {
  if (c.lit > 0 && !c.boarded) c.f.box(c.f.b.e, u, y, v, su, sy, sv, rgb(hex), { e });
}

/** Flat-sided tapered prism (walls lean in by `inset` over height h). */
function taper(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, inset: number, col: RGB, top: RGB): void {
  const f = c.f;
  const s = f.b.s;
  const a0 = u0 + inset, a1 = u1 - inset, b0 = v0 + inset, b1 = v1 - inset, yt = y + h;
  f.quad(s, [u0, y, v1], [u1, y, v1], [a1, yt, b1], [a0, yt, b1], col);
  f.quad(s, [u1, y, v0], [u0, y, v0], [a0, yt, b0], [a1, yt, b0], shade(col, 0.86));
  f.quad(s, [u1, y, v1], [u1, y, v0], [a1, yt, b0], [a1, yt, b1], shade(col, 0.94));
  f.quad(s, [u0, y, v0], [u0, y, v1], [a0, yt, b1], [a0, yt, b0], shade(col, 0.9));
  f.flat(s, a0, b0, a1, b1, yt, top);
}

// ============================================================================================================
// AGE I (minEra 1-2): 10 designs
// ============================================================================================================

/** 1. Greek Temple Bank: Doric peripteral temple on a stepped stylobate (after the Second Bank of the United States, Philadelphia, 1824, itself after the Parthenon). */
function buildGreekTempleBank(lot: Lot): void {
  const c = mk(lot, 311);
  const { f, hu, hv } = c;
  site(c, '#b9b3a4');
  const marble = c.k('#f2ede1'), stone = c.k('#dcd3bd'), terra = c.k('#d8d0c0'), bronze = c.k('#8f6e3c');
  const x0 = -hu * 0.8, x1 = hu * 0.8, z0 = -hv * 0.82, z1 = hv * 0.5;
  for (let i = 0; i < 3; i++) {
    f.rbox(f.b.s, x0 - 0.05 + i * 0.02, z0 - 0.05 + i * 0.02, x1 + 0.05 - i * 0.02, z1 + 0.05 - i * 0.02, Y0 + i * 0.012, 0.012, shade(marble, 0.9 + i * 0.04), { top: shade(marble, 0.98 + i * 0.02) });
  }
  const ys = Y0 + 0.036;
  const colH = FLOOR_H * 2.05;
  const pu0 = x0 + 0.02, pu1 = x1 - 0.02, pv0 = z0 + 0.02, pv1 = z1 - 0.02;
  const nFront = 6;
  const r = Math.min(0.02, ((pu1 - pu0) / (nFront - 1)) * 0.3);
  const us = line(pu0, pu1, nFront);
  columns(c, us, pv1, ys, colH, r, marble, 10);
  columns(c, us, pv0, ys, colH, r, marble, 10);
  const vs = line(pv0, pv1, 7).slice(1, -1);
  for (const sx of [pu0, pu1]) for (const v of vs) columns(c, [sx], v, ys, colH, r, marble, 10);
  // cella behind the colonnade, with a bronze door
  const cd = Math.max(0.06, r * 3);
  f.rbox(f.b.s, pu0 + cd, pv0 + cd, pu1 - cd, pv1 - cd, ys, colH, stone, { top: shade(stone, 0.9) });
  f.face(f.b.s, 0, pv1 - cd, 0, 1, -0.045, 0.045, ys + 0.012, ys + Math.min(0.17, colH * 0.75), bronze, 0, 0.004);
  const ent = ys + colH;
  f.rbox(f.b.s, pu0 - 0.012, pv0 - 0.012, pu1 + 0.012, pv1 + 0.012, ent, 0.034, shade(marble, 1.02));
  const ph = (pu1 - pu0) * 0.14;
  pitchedRoof(f, pu0, pv0, pu1, pv1, ent + 0.034, ph, terra, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: shade(marble, 0.96) });
  for (const au of [pu0, 0, pu1]) f.box(f.b.s, au, ent + 0.034, pv1 + 0.004, 0.022, au === 0 ? ph + 0.03 : 0.03, 0.01, marble);
  glow(c, -hu * 0.34, ys, z1 + 0.04, 0.016, 0.05, 0.016, '#ffc878');
  glow(c, hu * 0.34, ys, z1 + 0.04, 0.016, 0.05, 0.016, '#ffc878');
  if (c.lit > 0) {
    // floodlit tympanum and uplights at the foot of every front column
    // (a lit relief inset in the pediment, not the whole tympanum, so it never blows out to a flat cream triangle)
    const pc = (pu0 + pu1) / 2, pa = (pu1 - pu0) / 2;
    f.tri(f.b.e, [pc - pa * 0.42, ent + 0.034 + ph * 0.22, pv1 + 0.02], [pc + pa * 0.42, ent + 0.034 + ph * 0.22, pv1 + 0.02], [pc, ent + 0.034 + ph * 0.7, pv1 + 0.02], rgb('#d2b27e'), 2.5);
    for (const u of us) f.box(f.b.e, u, ys, pv1 + r + 0.016, 0.012, 0.016, 0.008, rgb('#ffd8a0'), { e: 2.8 });
  }
  detail(f, () => {
    lampPost(f, -hu * 0.62, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.62, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 2. Renaissance Palazzo Bank: rusticated base, arched piano nobile, quoins and a deep cornice (after the Palazzo Strozzi / Medici-Riccardi merchant banks of Florence). */
function buildPalazzoBank(lot: Lot): void {
  const c = mk(lot, 313);
  const { f, hu, hv } = c;
  site(c, '#b8b09c');
  const wall = c.k('#dcbb88'), trim = c.k('#f1e6cd'), rust = c.k('#b99c70'), terra = c.k('#b8603f');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.5;
  const baseH = FLOOR_H * 1.15;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, baseH, rust);
  for (let i = 0; i < 4; i++) f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + 0.02 + i * 0.026, 0.004, shade(rust, 0.8));
  const nArch = Math.max(3, Math.round((u1 - u0) / 0.2));
  for (const u of spread(u0, u1, nArch)) {
    if (Math.abs(u) < (u1 - u0) / nArch * 0.45) continue;
    archFace(f, f.b.g, u, v1, 0, 1, 0, 0.038, Y0 + 0.03, Y0 + baseH - 0.012, glz(c, '#4c6070'), winE(c), 0.006, 6);
  }
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.05, Y0 + 0.006, Y0 + baseH - 0.006, c.k('#3b2c24'), 0, 0.006, 8);
  const top = blk(c, u0, v0, u1, v1, Y0 + baseH, 2, wall, trim, { cornice: false, parapet: false, entrance: false, bayW: 0.14, wFrac: 0.5 });
  const ct = cornice(f, u0, v0, u1, v1, top, trim, 0.042, 0.05);
  pitchedRoof(f, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, ct, 0.075, terra, { kind: 'hip', overhang: 0.01 });
  const lw = Math.min(0.16, hu * 0.3);
  f.rbox(f.b.s, -lw / 2, -0.05, lw / 2, 0.05, ct + 0.07, 0.07, trim);
  f.rbox(f.b.s, -lw / 2 - 0.012, -0.062, lw / 2 + 0.012, 0.062, ct + 0.14, 0.01, shade(trim, 0.9));
  f.face(f.b.g, 0, 0.05, 0, 1, -lw * 0.35, lw * 0.35, ct + 0.085, ct + 0.125, glz(c, '#5a7384', false), winE(c), 0.004);
  for (const sx of [-1, 1]) {
    for (const sz of [v0, v1]) {
      for (let i = 0; i < 3; i++) {
        const len = i % 2 === 0 ? 0.04 : 0.026;
        const y = Y0 + baseH + 0.03 + i * FLOOR_H;
        f.rbox(f.b.s, sx > 0 ? u1 - len : u0 - 0.009, sz - 0.009, sx > 0 ? u1 + 0.009 : u0 + len, sz + 0.009, y, 0.05, trim);
      }
    }
  }
  glow(c, -hu * 0.2, Y0 + 0.1, v1 + 0.014, 0.014, 0.034, 0.014, '#ffd48a');
  glow(c, hu * 0.2, Y0 + 0.1, v1 + 0.014, 0.014, 0.034, 0.014, '#ffd48a');
  detail(f, () => {
    lampPost(f, -hu * 0.58, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.58, hv * 0.8, Y0, 0.1, c.lit > 0);
    bench(f, 0, hv * 0.82, true, Y0);
  });
}

/** 3. Moorish Horseshoe-Arch Bank: striped voussoir arcade, merlon parapet, domed corner tower (after the Moorish Revival banks and synagogues of 1880s Europe and North Africa). */
function buildMoorishBank(lot: Lot): void {
  const c = mk(lot, 317);
  const { f, hu, hv } = c;
  site(c, '#c9bda4');
  const wall = c.k('#eadcbc'), red = c.k('#b4472f'), cream = c.k('#f4ead2'), teal = c.k('#3c8a82');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.46;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, wall, red, { cornice: false, parapet: false, entrance: false, wFrac: 0.4, bayW: 0.14, piers: true });
  const n = Math.max(3, Math.round((u1 - u0) / 0.22));
  for (const u of spread(u0, u1, n)) {
    const hw = Math.min(0.05, ((u1 - u0) / n) * 0.34);
    archFace(f, f.b.s, u, v1, 0, 1, 0, hw + 0.012, Y0 + 0.03, Y0 + FLOOR_H * 1.05, red, 0, 0.016, 8);
    archFace(f, f.b.s, u, v1, 0, 1, 0, hw + 0.004, Y0 + 0.034, Y0 + FLOOR_H * 1.03, cream, 0, 0.018, 8);
    archFace(f, f.b.g, u, v1, 0, 1, 0, hw - 0.004, Y0 + 0.038, Y0 + FLOOR_H * 1.0, glz(c, '#3d5668'), winE(c), 0.02, 8);
  }
  // merlon parapet
  const m = 0.05;
  for (const sv of [v0 + 0.008, v1 - 0.008]) for (const u of line(u0 + 0.02, u1 - 0.02, Math.max(4, Math.round((u1 - u0) / m)))) f.box(f.b.s, u, top, sv, 0.026, 0.03, 0.016, cream, { top: shade(cream, 1.04) });
  for (const su of [u0 + 0.008, u1 - 0.008]) for (const v of line(v0 + 0.04, v1 - 0.04, Math.max(3, Math.round((v1 - v0) / m)))) f.box(f.b.s, su, top, v, 0.016, 0.03, 0.026, cream, { top: shade(cream, 1.04) });
  // central ribbed dome and a minaret-like corner tower with a teal cap
  const dr = Math.min(0.13, hu * 0.24);
  f.cyl(f.b.s, 0, top + 0.004, -hv * 0.12, dr * 1.1, 0.05, wall, 12);
  f.dome(f.b.s, 0, top + 0.054, -hv * 0.12, dr, teal, 12, 5, 0.95);
  f.cyl(f.b.m, 0, top + 0.054 + dr * 0.95, -hv * 0.12, 0.006, 0.05, c.k('#d2a944'), 5, 0.002);
  const tw = Math.min(0.09, hu * 0.16);
  const tu = u1 - tw / 2 - 0.02, tv = v1 - tw / 2 - 0.02;
  f.rbox(f.b.s, tu - tw / 2, tv - tw / 2, tu + tw / 2, tv + tw / 2, Y0, FLOOR_H * 3.3, wall, { top: shade(wall, 0.9) });
  f.rbox(f.b.s, tu - tw / 2 - 0.008, tv - tw / 2 - 0.008, tu + tw / 2 + 0.008, tv + tw / 2 + 0.008, Y0 + FLOOR_H * 3.3, 0.016, red);
  f.dome(f.b.s, tu, Y0 + FLOOR_H * 3.3 + 0.016, tv, tw * 0.62, teal, 10, 4, 1.35);
  f.face(f.b.g, tu, tv + tw / 2, 0, 1, -tw * 0.2, tw * 0.2, Y0 + FLOOR_H * 2.2, Y0 + FLOOR_H * 2.9, glz(c, '#3d5668'), winE(c), 0.004);
  glow(c, tu, Y0 + FLOOR_H * 3.3 + 0.016 + tw * 0.62 * 1.35 - 0.004, tv, 0.016, 0.026, 0.016, '#ffd27a');
  detail(f, () => {
    lampPost(f, -hu * 0.56, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.56, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 4. Egyptian Revival Bank: battered pylon towers, lotus columns, cavetto frieze and a winged sun disc (after the Egyptian Revival banks of the 1830s-1920s, e.g. the old Richmond and Philadelphia banks). */
function buildEgyptianBank(lot: Lot): void {
  const c = mk(lot, 319);
  const { f, hu, hv } = c;
  site(c, '#c2b595');
  const sand = c.k('#dcc490'), ochre = c.k('#c79a4e'), teal = c.k('#2f8c88'), gold = c.k('#d8ac3e');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.46;
  const topB = blk(c, u0 + 0.12, v0, u1 - 0.12, v1 - 0.12, Y0, 2, sand, ochre, { cornice: false, parapet: false, entrance: false, wFrac: 0.3, winH: 0.07, bayW: 0.13 });
  f.rbox(f.b.s, u0 + 0.11, v0 - 0.002, u1 - 0.11, v1 - 0.11, topB - 0.002, 0.012, teal);
  f.rbox(f.b.s, u0 + 0.09, v0 - 0.02, u1 - 0.09, v1 - 0.09, topB + 0.01, 0.024, ochre);
  f.quad(f.b.s, [u0 + 0.09, topB + 0.01, v1 - 0.09], [u1 - 0.09, topB + 0.01, v1 - 0.09], [u1 - 0.09, topB - 0.006, v1 - 0.11], [u0 + 0.09, topB - 0.006, v1 - 0.11], shade(ochre, 0.8));
  // two battered pylons flanking the entrance
  const pw = Math.min(0.2, hu * 0.34), pyH = FLOOR_H * 3.2;
  for (const sx of [-1, 1]) {
    const a = sx < 0 ? u0 : u1 - pw;
    taper(c, a, v0 + 0.1, a + pw, v1, Y0, pyH, 0.022, sand, shade(sand, 0.9));
    f.rbox(f.b.s, a - 0.008 + 0.012, v0 + 0.1 + 0.012, a + pw + 0.008 - 0.012, v1 + 0.004 - 0.012, Y0 + pyH - 0.002, 0.012, teal);
    // cavetto cap: slab flaring outward
    f.quad(f.b.s, [a + 0.002, Y0 + pyH + 0.01, v1 - 0.016], [a + pw - 0.002, Y0 + pyH + 0.01, v1 - 0.016], [a + pw + 0.012, Y0 + pyH + 0.04, v1 + 0.012], [a - 0.012, Y0 + pyH + 0.04, v1 + 0.012], ochre);
    f.rbox(f.b.s, a, v0 + 0.1, a + pw, v1 - 0.016, Y0 + pyH + 0.01, 0.03, ochre);
    for (let i = 0; i < 4; i++) {
      const uu = a + pw * (0.2 + i * 0.2);
      f.face(f.b.s, uu, v1 - 0.022, 0, 1, -0.008, 0.008, Y0 + FLOOR_H * 1.2 + (i % 2) * 0.05, Y0 + FLOOR_H * 2.4, i % 2 ? teal : ochre, 0, 0.001);
    }
  }
  // lintel gate with a winged sun disc and lotus columns
  const gu0 = u0 + pw, gu1 = u1 - pw;
  f.rbox(f.b.s, gu0, v1 - 0.12, gu1, v1 - 0.004, Y0 + FLOOR_H * 2.2, 0.05, ochre);
  disc(c, f.b.m, 0, v1 - 0.004, 0, 1, Y0 + FLOOR_H * 2.2 + 0.025, Math.min(0.03, (gu1 - gu0) * 0.12), gold, 0, 0.002, 10);
  for (const sg of [-1, 1]) f.quad(f.b.m, [sg * 0.03, Y0 + FLOOR_H * 2.2 + 0.015, v1 - 0.002], [sg * (gu1 - gu0) * 0.38, Y0 + FLOOR_H * 2.2 + 0.012, v1 - 0.002], [sg * (gu1 - gu0) * 0.34, Y0 + FLOOR_H * 2.2 + 0.034, v1 - 0.002], [sg * 0.03, Y0 + FLOOR_H * 2.2 + 0.03, v1 - 0.002], teal);
  // papyrus columns: slim shaft, flaring bud capital, abacus
  const lr = 0.016;
  for (const lu of line(gu0 + 0.04, gu1 - 0.04, 4)) {
    f.cyl(f.b.s, lu, Y0, v1 - 0.07, lr, FLOOR_H * 1.75, c.k('#e6d3a0'), 8, lr * 0.7);
    f.cyl(f.b.s, lu, Y0 + FLOOR_H * 1.75, v1 - 0.07, lr * 0.7, 0.032, teal, 8, lr * 1.9);
    f.box(f.b.s, lu, Y0 + FLOOR_H * 1.75 + 0.032, v1 - 0.07, lr * 4, 0.008, lr * 4, ochre);
    f.box(f.b.s, lu, Y0, v1 - 0.07, lr * 2.6, 0.01, lr * 2.6, ochre);
  }
  f.face(f.b.g, 0, v1 - 0.12, 0, 1, -(gu1 - gu0) * 0.22, (gu1 - gu0) * 0.22, Y0 + 0.01, Y0 + FLOOR_H * 2.05, glz(c, '#d8a860', false), winE(c), 0.022);
  glow(c, -(gu1 - gu0) * 0.24, Y0 + 0.01, v1 - 0.108, 0.01, FLOOR_H * 2.0, 0.006, '#ffc070');
  glow(c, (gu1 - gu0) * 0.24, Y0 + 0.01, v1 - 0.108, 0.01, FLOOR_H * 2.0, 0.006, '#ffc070');
  glow(c, gu0 - 0.01, Y0, v1 + 0.02, 0.014, 0.05, 0.014, '#ffb25a');
  glow(c, gu1 + 0.01, Y0, v1 + 0.02, 0.014, 0.05, 0.014, '#ffb25a');
  detail(f, () => {
    lampPost(f, -hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 5. Clock-Tower Savings Bank: brick banking hall with a corner clock tower and copper spire, dials lit at night. */
function buildClockTowerBank(lot: Lot): void {
  const c = mk(lot, 323);
  const { f, hu, hv } = c;
  site(c, '#b9ae9b');
  const brick = c.k('#a8553f'), stone = c.k('#e6dcc4'), slate = c.k('#5d6874'), copper = c.k('#5fa592');
  const tw = Math.min(0.2, hu * 0.36);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.42;
  const hallR = u1 - tw - 0.01;
  const top = blk(c, u0, v0, hallR, v1, Y0, 2, brick, stone, { cornice: false, parapet: false, bayW: 0.13, wFrac: 0.5, entrance: false });
  // classical column portico & pedimented entrance bay on the banking hall
  const entU = (u0 + hallR) / 2;
  const pw = Math.min(0.14, (hallR - u0) * 0.32);
  f.rbox(f.b.s, entU - pw, v1, entU + pw, v1 + 0.055, Y0, 0.012, stone);
  columns(c, line(entU - pw * 0.78, entU + pw * 0.78, 4), v1 + 0.04, Y0 + 0.012, FLOOR_H * 1.1, 0.01, stone, 8);
  f.rbox(f.b.s, entU - pw - 0.008, v1, entU + pw + 0.008, v1 + 0.055, Y0 + 0.012 + FLOOR_H * 1.1, 0.014, stone);
  f.gable(f.b.s, entU, Y0 + 0.026 + FLOOR_H * 1.1, v1 + 0.026, pw * 2.1, 0.055, 0.038, stone, false, 0.004);
  f.face(f.b.g, entU, v1, 0, 1, -pw * 0.45, pw * 0.45, Y0 + 0.012, Y0 + FLOOR_H * 1.0, glz(c, '#46586a'), winE(c), 0.005);
  pitchedRoof(f, u0, v0, hallR, v1, top, 0.1, slate, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: brick, chimney: true, seed: c.seed, trim: stone });
  f.rbox(f.b.s, entU - 0.07, (v0 + v1) / 2 - 0.04, entU + 0.07, (v0 + v1) / 2 + 0.04, top + 0.05, 0.026, stone);
  f.rbox(f.b.g, entU - 0.055, (v0 + v1) / 2 - 0.025, entU + 0.055, (v0 + v1) / 2 + 0.025, top + 0.076, 0.01, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
  // tower
  const tu0 = u1 - tw, tv0 = v1 - tw - 0.06, tv1 = v1 + 0.02;
  const th = FLOOR_H * 4.6;
  f.rbox(f.b.s, tu0, tv0, u1, tv1, Y0, th, brick, { top: stone });
  for (const y of [Y0 + FLOOR_H * 1.2, Y0 + FLOOR_H * 2.6]) f.rbox(f.b.s, tu0 - 0.005, tv0 - 0.005, u1 + 0.005, tv1 + 0.005, y, 0.012, stone);
  windowRows(f, tu0, tv0, u1, tv1, 0, [Y0 + FLOOR_H * 0.45, Y0 + FLOOR_H * 1.45], c.seed + 3, { bays: 1, wFrac: 0.4, winH: 0.06, lit: c.lit, col: c.k('#46586a') });
  windowRows(f, tu0, tv0, u1, tv1, 1, [Y0 + FLOOR_H * 0.45, Y0 + FLOOR_H * 1.45], c.seed + 4, { bays: 1, wFrac: 0.4, winH: 0.06, lit: c.lit, col: c.k('#46586a') });
  const dialY = Y0 + FLOOR_H * 3.5;
  const dr = Math.min(0.05, tw * 0.3);
  f.rbox(f.b.s, tu0 - 0.01, tv0 - 0.01, u1 + 0.01, tv1 + 0.01, Y0 + th, 0.016, stone);
  clockFace(f, (tu0 + u1) / 2, tv1, 0, 1, dialY, dr, c.lit > 0);
  clockFace(f, u1, (tv0 + tv1) / 2, 1, 0, dialY, dr, c.lit > 0);
  f.hip(f.b.s, (tu0 + u1) / 2, Y0 + th + 0.016, (tv0 + tv1) / 2, tw + 0.02, tv1 - tv0 + 0.02, FLOOR_H * 1.9, copper);
  f.cyl(f.b.m, (tu0 + u1) / 2, Y0 + th + 0.016 + FLOOR_H * 1.9, (tv0 + tv1) / 2, 0.004, 0.06, c.k('#d2a944'), 4, 0.001);
  detail(f, () => {
    lampPost(f, -hu * 0.5, hv * 0.78, Y0, 0.1, c.lit > 0);
    bench(f, -hu * 0.2, hv * 0.8, true);
  });
}

/** 6. Domed Bazaar Hall: low arched hall under a cluster of lead domes, striped awnings and market stalls out front. */
function buildBazaarDomeHall(lot: Lot): void {
  const c = mk(lot, 331);
  const { f, hu, hv } = c;
  site(c, '#c4b497');
  const palettes: RGB[][] = [
    [c.k('#c0392b'), c.k('#f3e7c9')],
    [c.k('#1f6f8b'), c.k('#f3e7c9')],
    [c.k('#2e7d4f'), c.k('#f0e2b6')],
  ];
  const [awA, awB] = stratifiedPick(palettes, lot.tx, lot.ty, 3551);
  const wall = c.k('#e2cfa6'), trim = c.k('#f2e6c8'), lead = c.k('#8f9aa4'), gold = c.k('#d2a944');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.82, v1 = hv * 0.36;
  const top = blk(c, u0, v0, u1, v1, Y0, 1, wall, trim, { shop: true, cornice: false, bayW: 0.18, wFrac: 0.5, entrance: false });
  const nx = hu > 0.9 ? 4 : 3;
  const nz = hv > 0.9 ? 3 : 2;
  const cell = ((u1 - u0) / nx);
  const cellV = ((v1 - v0) / nz);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const cu = u0 + (ix + 0.5) * cell, cv = v0 + (iz + 0.5) * cellV;
      const big = ix === Math.floor(nx / 2) && iz === Math.floor(nz / 2);
      const dr = Math.min(cell, cellV) * (big ? 0.42 : 0.33);
      const drum = big ? 0.06 : 0.034;
      f.cyl(f.b.s, cu, top + 0.004, cv, dr * 1.08, drum, trim, 12);
      f.dome(f.b.s, cu, top + 0.004 + drum, cv, dr, big ? shade(lead, 1.08) : lead, 12, 4, 0.9);
      f.cyl(f.b.m, cu, top + 0.004 + drum + dr * 0.9, cv, 0.005, big ? 0.07 : 0.04, gold, 4, 0.0015);
      if (big) glow(c, cu, top + 0.004 + drum + dr * 0.9 + 0.07, cv, 0.014, 0.014, 0.014, '#ffe08a');
    }
  }
  parapet(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, top + 0.0, 0.012, 0.012, trim);
  stripedAwning(f, 0, u0 + 0.03, u1 - 0.03, v1, Y0 + FLOOR_H * 0.9, 0.06, awA, awB, 0.024);
  detail(f, () => {
    for (const u of spread(u0 + 0.05, u1 - 0.05, Math.max(3, Math.round((u1 - u0) / 0.3)))) {
      f.box(f.b.s, u, Y0, v1 + 0.16 * hv, 0.1, 0.03, 0.05, c.k('#8a6a44'));
      f.box(f.b.s, u, Y0 + 0.03, v1 + 0.16 * hv, 0.11, 0.008, 0.06, u > 0 ? awA : awB, { top: shade(awA, 1.1) });
      for (const sx of [-1, 1]) f.box(f.b.m, u + sx * 0.05, Y0, v1 + 0.16 * hv - 0.024, 0.005, 0.07, 0.005, c.k('#6a5a44'));
    }
  });
}

/** 7. Covered Glass-Roof Passage: two shop rows flank a glazed barrel-vault arcade (after the Galerie Vivienne / Galleria Vittorio Emanuele type). */
function buildCoveredGlassPassage(lot: Lot): void {
  const c = mk(lot, 337);
  const { f, hu, hv } = c;
  site(c, '#b6aea0');
  const stone = c.k('#e3d3b0'), iron = c.k('#2f5d52');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = hv * 0.7;
  const pw = Math.min(0.3, hu * 0.34);
  const rowsF = 3;
  const topL = blk(c, u0, v0, -pw, v1, Y0, rowsF, stone, c.k('#f3ead4'), { shop: true, awning: stratifiedPick([c.k('#b23a30'), c.k('#2a6a8a'), c.k('#3b7a4f')], lot.tx, lot.ty, 3552), awningSides: [1], cornice: true, parapet: true, bayW: 0.13, blind: [] });
  const topR = blk(c, pw, v0, u1, v1, Y0, rowsF, stone, c.k('#f3ead4'), { shop: true, awning: stratifiedPick([c.k('#b23a30'), c.k('#2a6a8a'), c.k('#3b7a4f')], lot.tx, lot.ty, 3553), awningSides: [3], cornice: true, parapet: true, bayW: 0.13 });
  const spring = Math.min(topL, topR) - 0.03;
  // glazed barrel vault over the passage, iron ribs and a gabled glass portal
  const gl = glz(c, '#6a9aa8');
  f.barrelV(f.b.g, -pw + 0.006, pw - 0.006, v0 + 0.004, v1 - 0.004, spring, 0.11, gl, 10, winE(c));
  for (const v of line(v0 + 0.01, v1 - 0.01, Math.max(4, Math.round((v1 - v0) / 0.16)))) {
    const seg = 10;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
      emitStrut(f, f.b.m, [Math.cos(a0) * (pw - 0.006), spring + Math.sin(a0) * 0.114, v], [Math.cos(a1) * (pw - 0.006), spring + Math.sin(a1) * 0.114, v], 0.0035, iron);
    }
  }
  f.rbox(f.b.s, -pw, v0, pw, v1, Y0, 0.006, c.k('#a89a82'));
  archFace(f, f.b.g, 0, v1, 0, 1, 0, pw * 0.9, Y0 + 0.01, spring + 0.1, gl, winE(c), 0.004, 10);
  f.rbox(f.b.s, -pw * 0.98, v1 - 0.002, pw * 0.98, v1 + 0.006, spring + 0.1, 0.014, c.k('#b8873a'));
  // flanking classical column portico, stone pediment, clock medallion & wing skylights
  const trim = c.k('#f3ead4');
  columns(c, [-pw + 0.02, pw - 0.02], v1 + 0.036, Y0, FLOOR_H * 1.4, 0.012, trim, 8);
  f.rbox(f.b.s, -pw - 0.01, v1, pw + 0.01, v1 + 0.052, Y0 + FLOOR_H * 1.4, 0.016, trim);
  f.gable(f.b.s, 0, spring + 0.114, v1 - 0.014, pw * 2.04, 0.044, 0.06, trim, false, 0.004);
  clockFace(f, 0, v1 + 0.01, 0, 1, spring + 0.142, Math.min(0.024, pw * 0.16), c.lit > 0);
  neon(c, 0, v1, 0, 1, -pw * 0.5, pw * 0.5, spring + 0.116, spring + 0.14, '#ffcf6a', 2.7, 0.01);
  for (const sx of [-(u0 + pw) * 0.5 - pw, (u1 - pw) * 0.5 + pw]) {
    f.box(f.b.s, sx, topL + 0.004, (v0 + v1) * 0.5, 0.1, 0.022, 0.14, trim);
    f.box(f.b.g, sx, topL + 0.026, (v0 + v1) * 0.5, 0.075, 0.01, 0.11, gl, { e: winE(c, 0.14) });
  }
  detail(f, () => {
    for (const v of spread(v0 + 0.1, v1 - 0.1, 3)) lampPost(f, 0, v, Y0 + 0.006, 0.1, c.lit > 0);
  });
}

/** 8. Cast-Iron & Glass Store: slender iron piers and tall plate-glass bays under a zinc mansard (after the 1850s-70s cast-iron department stores, e.g. Le Bon Marche and the Cast Iron District, New York). */
function buildIronGlassStore(lot: Lot): void {
  const c = mk(lot, 347);
  const { f, hu, hv } = c;
  site(c, '#b4ad9f');
  const iron = c.k('#e2d8be'), core = c.k('#cfc6ac'), cream = c.k('#f2eada'), zinc = c.k('#78828c');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.82, v1 = hv * 0.5;
  const floors = 4;
  const fh = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, floors * fh, core, { top: cream });
  const bays = Math.max(4, Math.round((u1 - u0) / 0.13));
  for (let i = 0; i < floors; i++) {
    const yb = Y0 + i * fh;
    f.rbox(f.b.s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, yb, 0.012, cream);
    glazing(c, 0, u0, v0, u1, v1, yb + 0.016, yb + fh - 0.004, bays, glz(c, '#86aebc'), 0.01, 0.003);
    for (const d of [1, 3]) glazing(c, d, u0, v0, u1, v1, yb + 0.016, yb + fh - 0.004, Math.max(2, Math.round((v1 - v0) / 0.14)), glz(c, '#86aebc'), 0.01, 0.003);
    glazing(c, 2, u0, v0, u1, v1, yb + 0.016, yb + fh - 0.004, bays, glz(c, '#86aebc'), 0.01, 0.003);
  }
  for (const u of line(u0 + 0.008, u1 - 0.008, bays + 1)) f.box(f.b.m, u, Y0, v1 + 0.008, 0.01, floors * fh, 0.012, iron);
  const eave = Y0 + floors * fh;
  f.rbox(f.b.s, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, eave, 0.026, cream);
  const mh = 0.09;
  mansard(f, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, eave + 0.026, mh, zinc, c.lit, c.seed);
  // central glass lantern with a lit crown
  const lw = Math.min(0.2, hu * 0.3);
  const ly = eave + 0.026 + mh;
  f.rbox(f.b.s, -lw, -0.1, lw, 0.1, ly, 0.012, iron);
  f.barrelU(f.b.g, -lw + 0.006, lw - 0.006, -0.094, 0.094, ly + 0.012, 0.07, glz(c, '#7aa4b4'), 8, winE(c), shade(iron, 1.1));
  f.cyl(f.b.m, 0, ly + 0.082, 0, 0.004, 0.06, c.k('#c9a23a'), 4, 0.001);
  glow(c, 0, ly + 0.14, 0, 0.012, 0.012, 0.012, '#fff0c0');
  stripedAwning(f, 0, u0 + 0.03, u1 - 0.03, v1 + 0.016, Y0 + fh * 0.82, 0.05, stratifiedPick([c.k('#2f6a56'), c.k('#9a2f3a'), c.k('#26507a')], lot.tx, lot.ty, 3554), cream, 0.022);
  detail(f, () => {
    lampPost(f, -hu * 0.58, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.58, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 9. Antique Arcade Row: five narrow gabled shopfronts of mixed heights and pastel fronts with hanging trade signs. */
function buildAntiqueArcadeRow(lot: Lot): void {
  const c = mk(lot, 349);
  const { f, hu, hv } = c;
  site(c, '#b5ab98');
  const walls = [c.k('#d98f7e'), c.k('#e6cf8c'), c.k('#8fb0a2'), c.k('#c89ac0'), c.k('#9fb6d4'), c.k('#e3a766')];
  const roofs = [c.k('#8b4a3a'), c.k('#6a7684'), c.k('#9a5a40')];
  const n = Math.min(6, Math.max(3, Math.round((hu * 1.7) / 0.3)));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.72, v1 = hv * 0.38;
  const w = (u1 - u0) / n;
  const off = stratifiedPick([0, 1, 2, 3, 4, 5], lot.tx, lot.ty, 3555);
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w, b = a + w - 0.004;
    const floors = 2 + ((i + off) % 2);
    const wall = walls[(i + off) % walls.length];
    const top = blk(c, a, v0, b, v1, Y0, floors, wall, c.k('#f4ecd8'), { shop: true, awning: c.k(['#b23a30', '#2f6a56', '#26507a', '#c0802a'][(i + off) % 4]), cornice: false, parapet: false, blind: [1, 3], entrance: false, bayW: 0.12, wFrac: 0.5 });
    f.gable(f.b.s, (a + b) / 2, top, (v0 + v1) / 2 - 0.002, b - a + 0.012, v1 - v0 + 0.02, 0.06 + 0.012 * ((i + off) % 3), roofs[(i + off) % roofs.length], false, 0.01);
    f.tri(f.b.s, [a - 0.006, top, v1 + 0.0105], [b + 0.006, top, v1 + 0.0105], [(a + b) / 2, top + 0.06 + 0.012 * ((i + off) % 3), v1 + 0.0105], shade(wall, 0.94));
    // shopfront cornice trim, center clock medallion & rooftop skylight lantern
    f.rbox(f.b.s, a + 0.01, v1 + 0.004, b - 0.01, v1 + 0.016, Y0 + FLOOR_H * 0.98, 0.012, c.k('#f4ecd8'));
    if (i === Math.floor(n / 2)) clockFace(f, (a + b) / 2, v1 + 0.018, 0, 1, top + 0.028, 0.018, c.lit > 0);
    const skyY = top + 0.06 + 0.012 * ((i + off) % 3);
    f.box(f.b.s, (a + b) / 2, skyY - 0.008, (v0 + v1) / 2, (b - a) * 0.28, 0.016, 0.06, c.k('#f4ecd8'));
    f.box(f.b.g, (a + b) / 2, skyY + 0.008, (v0 + v1) / 2, (b - a) * 0.22, 0.008, 0.045, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
    detail(f, () => {
      f.box(f.b.m, a + w * 0.15, Y0 + FLOOR_H * 1.45, v1 + 0.026, 0.006, 0.004, 0.05, c.k('#3a3a3a'));
      f.box(f.b.s, a + w * 0.15, Y0 + FLOOR_H * 1.28, v1 + 0.05, 0.03, 0.028, 0.004, c.k(['#e8c24a', '#d96a4a', '#6aa0c8'][(i + off) % 3]));
    });
  }
  neon(c, 0, v1 + 0.012, 0, 1, -0.06, 0.06, Y0 + FLOOR_H * 1.52, Y0 + FLOOR_H * 1.68, '#ffcf6a', 1.2, 0.02);
}

/** 10. Bicycle Shop & Workshop: brick gabled shop with a roll-up glass front, a lean-to workshop and bikes lined at the kerb. */
function buildBicycleShop(lot: Lot): void {
  const c = mk(lot, 353);
  const { f, hu, hv } = c;
  site(c, '#bdb3a0');
  const brick = c.k('#b25f45'), cream = c.k('#f0e6d0'), teal = c.k('#2f8f8a'), slate = c.k('#6a7684');
  const u0 = -hu * 0.8, u1 = hu * 0.4, v0 = -hv * 0.78, v1 = hv * 0.32;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, brick, cream, { cornice: false, parapet: false, shop: true, awning: teal, bayW: 0.14, entrance: false, wFrac: 0.5 });
  pitchedRoof(f, u0, v0, u1, v1, top, 0.1, slate, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: brick, dormers: 1, lit: c.lit, seed: c.seed, chimney: true });
  // lean-to workshop wing with a sloping roof and roll-up door
  const wu0 = u1 + 0.004, wu1 = hu * 0.86;
  f.rbox(f.b.s, wu0, v0 + 0.06, wu1, v1 - 0.04, Y0, FLOOR_H * 1.1, c.k('#d8cdb6'), { top: c.k('#a8a090') });
  f.quad(f.b.s, [wu0, Y0 + FLOOR_H * 1.1, v1 - 0.04], [wu1, Y0 + FLOOR_H * 1.1, v1 - 0.04], [wu1, Y0 + FLOOR_H * 1.1 + 0.04, v0 + 0.06], [wu0, Y0 + FLOOR_H * 1.1 + 0.04, v0 + 0.06], c.k('#7a8794'));
  f.face(f.b.s, (wu0 + wu1) / 2, v1 - 0.04, 0, 1, -(wu1 - wu0) * 0.35, (wu1 - wu0) * 0.35, Y0 + 0.012, Y0 + FLOOR_H * 0.85, c.k('#7f8a94'), 0, 0.004);
  for (let i = 0; i < 4; i++) f.face(f.b.s, (wu0 + wu1) / 2, v1 - 0.04, 0, 1, -(wu1 - wu0) * 0.35, (wu1 - wu0) * 0.35, Y0 + 0.03 + i * 0.016, Y0 + 0.034 + i * 0.016, c.k('#5f6a74'), 0, 0.007);
  neon(c, (wu0 + wu1) / 2, v1 - 0.04, 0, 1, -0.03, 0.03, Y0 + FLOOR_H * 0.95, Y0 + FLOOR_H * 1.02, '#7af0d8', 1.3, 0.008);
  // round hanging sign + bikes on racks
  disc(c, f.b.s, u0 + 0.12, v1 + 0.03, 0, 1, Y0 + FLOOR_H * 1.55, 0.026, teal, 0, 0.006, 12);
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const bu = u0 + 0.06 + i * 0.07;
      const bv = v1 + hv * 0.2;
      for (const dv of [-0.016, 0.016]) f.box(f.b.m, bu, Y0, bv + dv, 0.006, 0.026, 0.026, c.k('#2a2a2a'));
      f.box(f.b.m, bu, Y0 + 0.012, bv, 0.004, 0.004, 0.04, c.k(['#d94a3a', '#e8c24a', '#3a82d8', '#4aa86a', '#e8e6e0'][i]));
    }
    f.rbox(f.b.m, u0 + 0.03, v1 + hv * 0.2 + 0.03, u0 + 0.06 + 4 * 0.07 + 0.03, v1 + hv * 0.2 + 0.036, Y0, 0.012, c.k('#4a5058'));
    lampPost(f, u1 - 0.02, hv * 0.8, Y0, 0.09, c.lit > 0);
  });
}

// ============================================================================================================
// AGE II (minEra 3): 12 designs
// ============================================================================================================

/** Sloped wedge (a raised lid, a ramp): low edge at vlo/ylo rising to the high edge at vhi/yhi, closed with ends and a back face. */
function wedge(c: C, u0: number, u1: number, vlo: number, vhi: number, ylo: number, yhi: number, col: RGB): void {
  const f = c.f;
  const s = f.b.s;
  f.quad(s, [u0, ylo, vlo], [u1, ylo, vlo], [u1, yhi, vhi], [u0, yhi, vhi], col);
  f.tri(s, [u1, ylo, vlo], [u1, ylo, vhi], [u1, yhi, vhi], shade(col, 0.86));
  f.tri(s, [u0, ylo, vhi], [u0, ylo, vlo], [u0, yhi, vhi], shade(col, 0.86));
  f.quad(s, [u1, ylo, vhi], [u0, ylo, vhi], [u0, yhi, vhi], [u1, yhi, vhi], shade(col, 0.8));
}

/** 11. Art Nouveau Department Store: sandstone front with whiplash-iron marquee, a glazed rotunda under a copper dome and a wave-crested parapet (after Horta's Magasins Waucquez and Paris's La Samaritaine). */
function buildArtNouveauStore(lot: Lot): void {
  const c = mk(lot, 359);
  const { f, hu, hv } = c;
  site(c, '#b9b2a2');
  const wall = c.k('#e5cb9c'), trim = c.k('#f5ecd2'), iron = c.k('#3f9a78'), copper = c.k('#5aa68e');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.82, v1 = hv * 0.42;
  const top = blk(c, u0, v0, u1, v1, Y0, 4, wall, trim, { shop: true, cornice: false, parapet: false, bayW: 0.12, wFrac: 0.68, winH: FLOOR_H * 0.74, entrance: false, awning: c.k('#2f7d62') });
  // wave-crested parapet in alternating stone and green iron
  const n = Math.max(9, Math.round((u1 - u0) / 0.07));
  const w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const h = 0.018 + 0.03 * (0.5 + 0.5 * Math.sin(i * 0.95));
    f.box(f.b.s, u0 + (i + 0.5) * w, top, v1 - 0.008, w * 0.92, h, 0.016, i % 2 ? iron : trim);
  }
  f.rbox(f.b.s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.016, top - 0.004, 0.006, c.k('#8a8478'));
  parapet(f, u0, v0, u1, v0 + 0.02, top + 0.0, 0.02, 0.02, trim);
  // rotunda bay under a glazed drum and copper dome
  const R = Math.min(0.2, hu * 0.3);
  const cv = v1 - R * 0.35;
  f.cyl(f.b.s, 0, Y0, cv, R, top - Y0 + 0.012, shade(wall, 1.02), 16);
  f.cyl(f.b.s, 0, top + 0.012, cv, R * 1.04, 0.016, trim, 16);
  f.cyl(f.b.g, 0, top + 0.03, cv, R * 0.94, 0.07, glz(c, '#8a9a7a', false), 16, R * 0.94, undefined, winE(c));
  f.cyl(f.b.s, 0, top + 0.09, cv, R * 1.0, 0.012, iron, 16);
  f.dome(f.b.s, 0, top + 0.102, cv, R * 0.96, copper, 16, 5, 0.8);
  f.cyl(f.b.m, 0, top + 0.102 + R * 0.96 * 0.8 - 0.004, cv, 0.006, 0.06, c.k('#d8b04a'), 5, 0.002);
  glow(c, 0, top + 0.102 + R * 0.96 * 0.8 + 0.05, cv, 0.014, 0.014, 0.014, '#ffe6a0');
  // sinuous marquee: sloped glass between green iron arches
  const mw = Math.min(0.2, hu * 0.34);
  const my = Y0 + FLOOR_H * 1.05;
  f.quad(f.b.g, [-mw, my, v1 + 0.004], [mw, my, v1 + 0.004], [mw, my - 0.03, v1 + 0.1], [-mw, my - 0.03, v1 + 0.1], glz(c, '#8fb0a0', false), winE(c));
  for (const s of [-mw, -mw / 2, 0, mw / 2, mw]) emitStrut(f, f.b.m, [s, my - 0.03, v1 + 0.1], [s, my, v1 + 0.004], 0.004, iron);
  f.rbox(f.b.m, -mw, v1 + 0.098, mw, v1 + 0.106, my - 0.034, 0.006, iron);
  archFace(f, f.b.g, 0, cv + R * 0.0 + 0.0, 0, 1, 0, 0.035, Y0 + 0.01, my - 0.02, glz(c, '#6a8a8a'), winE(c), R * 0.65 + 0.006, 8);
  detail(f, () => {
    for (const s of [-mw, mw]) lampPost(f, s, v1 + 0.1, Y0, 0.1, c.lit > 0);
  });
}

/** 12. Streamline Moderne Store: white banded volumes with chrome-edged eyebrows, a round corner tower of glass bands and a neon blade sign (after 1930s Streamline Moderne department stores such as Kress and Woolworth's flagships). */
function buildStreamlineStore(lot: Lot): void {
  const c = mk(lot, 367);
  const { f, hu, hv } = c;
  site(c, '#bdb8ac');
  const cream = c.k('#f1ebdb'), teal = c.k('#2f9a9a'), chrome = c.k('#c9d2d8');
  const R = Math.min(0.14, hu * 0.24);
  const u0 = -hu * 0.86, u1 = hu * 0.86 - R * 1.3, v0 = -hv * 0.8, v1 = hv * 0.4;
  const top = blk(c, u0, v0, u1, v1, Y0, 3, cream, chrome, { shop: true, cornice: false, parapet: false, bands: true, bayW: 0.18, wFrac: 0.82, winH: FLOOR_H * 0.5, entrance: false, awning: teal });
  for (const y of [Y0 + FLOOR_H * 1.5 + 0.02, Y0 + FLOOR_H * 2.5 + 0.02]) {
    f.rbox(f.b.s, u0 - 0.01, v1, u1 + 0.002, v1 + 0.032, y, 0.008, teal, { top: chrome });
  }
  for (const y of [Y0 + FLOOR_H * 1.9, Y0 + FLOOR_H * 2.9]) {
    f.rbox(f.b.s, u0 - 0.007, v0 - 0.007, u1 + 0.007, v1 + 0.007, y, 0.006, teal);
  }
  parapet(f, u0, v0, u1, v1, top, 0.03, 0.016, teal);
  // round corner tower: glass bands between white rings
  const tu = u1 + R * 0.35, tv = v1 - R * 0.6;
  const th = FLOOR_H * 4.2;
  const bands = 7;
  const bh = th / bands;
  for (let i = 0; i < bands; i++) {
    if (i % 2 === 0) f.cyl(f.b.s, tu, Y0 + i * bh, tv, R, bh, cream, 16);
    else f.cyl(f.b.g, tu, Y0 + i * bh, tv, R * 0.985, bh, glz(c, '#7fa8b8'), 16, R * 0.985, undefined, winE(c));
  }
  f.cyl(f.b.s, tu, Y0 + th, tv, R * 1.06, 0.012, chrome, 16, R * 1.06, teal);
  // vertical neon blade
  const bu = tu;
  f.box(f.b.s, bu, Y0 + th + 0.012, tv + R * 0.9, 0.034, 0.17, 0.01, teal);
  if (c.lit > 0 && !c.boarded) f.box(f.b.e, bu, Y0 + th + 0.02, tv + R * 0.9 + 0.008, 0.024, 0.15, 0.008, rgb('#7af0ff'), { e: 1.5 });
  // chrome pylon canopy over the entrance
  const cw = Math.min(0.16, hu * 0.24);
  f.rbox(f.b.m, -cw, v1 + 0.004, cw, v1 + 0.09, Y0 + FLOOR_H * 1.02, 0.012, chrome);
  for (const s of [-cw + 0.01, cw - 0.01]) f.cyl(f.b.m, s, Y0, v1 + 0.08, 0.006, FLOOR_H * 1.02, chrome, 6);
  detail(f, () => {
    lampPost(f, -hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
    flagPole(f, u0 + 0.06, v0 + 0.06, top, 0.09, teal);
  });
}

/** 13. Gilt Ziggurat Bank: three setback tiers of fluted limestone piers, a gilded portal and a gold stepped crown with a lit finial (Art Deco, after the Bank of Manhattan / Irving Trust Building massing). */
function buildGiltZigguratBank(lot: Lot): void {
  const c = mk(lot, 373);
  const { f, hu, hv } = c;
  site(c, '#b6afa0');
  const lime = c.k('#e3d8c0'), gold = c.k('#d9b24a'), navy = c.k('#3d4d66');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.44;
  const t1 = blk(c, u0, v0, u1, v1, Y0, 3, lime, gold, { cornice: false, parapet: false, piers: true, office: true, win: navy, wFrac: 0.5, bayW: 0.12, entrance: false });
  parapet(f, u0, v0, u1, v1, t1, 0.014, 0.016, gold);
  const a = 0.15, b2 = 0.12;
  const t2 = blk(c, u0 + hu * a, v0 + hv * b2, u1 - hu * a, v1 - hv * b2, t1 + 0.016, 2, lime, gold, { cornice: false, parapet: false, piers: true, office: true, win: navy, wFrac: 0.5, bayW: 0.11, entrance: false });
  parapet(f, u0 + hu * a, v0 + hv * b2, u1 - hu * a, v1 - hv * b2, t2, 0.014, 0.014, gold);
  const a3 = 0.32, b3 = 0.28;
  const t3 = blk(c, u0 + hu * a3, v0 + hv * b3, u1 - hu * a3, v1 - hv * b3, t2 + 0.016, 2, lime, gold, { cornice: false, parapet: false, piers: true, office: true, win: navy, wFrac: 0.45, bayW: 0.1, entrance: false });
  // stepped gold crown, spire and lit finial
  const cu = (u1 - u0) * 0.5 * (1 - a3) * 0.5;
  f.rbox(f.b.m, -cu, -(hv * (0.82 - b3 * 0.55)) * 0.5, cu, (hv * 0.1), t3 + 0.002, 0.03, gold);
  f.rbox(f.b.m, -cu * 0.6, -0.05, cu * 0.6, 0.05, t3 + 0.032, 0.03, shade(gold, 1.08));
  f.rbox(f.b.m, -cu * 0.3, -0.03, cu * 0.3, 0.03, t3 + 0.062, 0.03, gold);
  f.cyl(f.b.m, 0, t3 + 0.092, 0, 0.008, 0.1, gold, 4, 0.002);
  glow(c, 0, t3 + 0.192, 0, 0.014, 0.016, 0.014, '#ffe08a');
  // gilded triple-frame portal with a dark door
  const pw = Math.min(0.1, hu * 0.2);
  for (let i = 0; i < 3; i++) {
    const g = pw + 0.018 * (2 - i);
    f.rbox(f.b.m, -g, v1 + 0.003 + i * 0.003, g, v1 + 0.014 + i * 0.004, Y0 + 0.006, FLOOR_H * 1.28 - i * 0.012, i % 2 ? shade(gold, 0.92) : gold);
  }
  f.face(f.b.s, 0, v1, 0, 1, -pw * 0.82, pw * 0.82, Y0 + 0.01, Y0 + FLOOR_H * 1.1, c.k('#4a3a30'), 0, 0.03);
  neon(c, 0, v1, 0, 1, -pw * 0.7, pw * 0.7, Y0 + FLOOR_H * 1.12, Y0 + FLOOR_H * 1.2, '#ffd873', 2.7, 0.034);
  detail(f, () => {
    for (const s of [-1, 1]) lampPost(f, s * hu * 0.55, hv * 0.76, Y0, 0.1, c.lit > 0);
  });
}

/** 14. Vault-Door Bank: a blank granite strongroom block whose whole facade is a giant round steel vault door. */
function buildVaultDoorBank(lot: Lot): void {
  const c = mk(lot, 379);
  const { f, hu, hv } = c;
  site(c, '#aaa396');
  const granite = c.k('#b4aea2'), trim = c.k('#dcd5c2'), steel = c.k('#9aa6b2'), steelD = c.k('#6f7c8a');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.44;
  const top = blk(c, u0, v0, u1, v1, Y0, 3, granite, trim, { wFrac: 0.24, winH: FLOOR_H * 0.6, bayW: 0.2, entrance: false, parapet: false, cornice: true, cap: '#8a929a' });
  parapet(f, u0, v0, u1, v1, top, 0.02, 0.022, trim);
  const R = Math.min(0.12, hu * 0.23);
  const yc = Y0 + 0.014 + R * 1.1;
  f.rbox(f.b.s, -R * 1.3, v1, R * 1.3, v1 + 0.018, Y0 + 0.004, R * 2.5, shade(granite, 0.82), { top: trim });
  disc(c, f.b.m, 0, v1, 0, 1, yc, R * 1.12, steelD, 0, 0.022, 18);
  disc(c, f.b.m, 0, v1, 0, 1, yc, R * 0.96, steel, 0, 0.025, 18);
  disc(c, f.b.m, 0, v1, 0, 1, yc, R * 0.62, steelD, 0, 0.028, 14);
  disc(c, f.b.m, 0, v1, 0, 1, yc, R * 0.5, steel, 0, 0.031, 12);
  f.face(f.b.m, 0, v1, 0, 1, -R * 0.9, R * 0.9, yc - 0.008, yc + 0.008, steelD, 0, 0.034);
  f.face(f.b.m, 0, v1, 0, 1, -0.008, 0.008, yc - R * 0.9, yc + R * 0.9, steelD, 0, 0.037);
  // lit emblem: glowing hub and a ring of glowing bolts
  if (c.lit > 0) {
    disc(c, f.b.e, 0, v1, 0, 1, yc, R * 0.14, rgb('#ffe9a8'), 2.8, 0.042, 10);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(f.b.e, Math.cos(a) * R * 0.8, yc + Math.sin(a) * R * 0.8 - 0.005, v1 + 0.0265, 0.01, 0.01, 0.008, rgb('#ffd27a'), { e: 2.8 });
    }
  }
  // pediment and rooftop skylights
  f.gable(f.b.s, 0, top + 0.022, v1 - 0.03, R * 3.2, 0.06, R * 0.55, trim, false, 0.004);
  for (const u of [-hu * 0.5, hu * 0.5]) {
    f.box(f.b.s, u, top + 0.004, -hv * 0.15, 0.14, 0.03, 0.12, shade(granite, 0.9), { top: trim });
    f.box(f.b.g, u, top + 0.034, -hv * 0.15, 0.1, 0.012, 0.08, glz(c, '#8aa8b4'), { e: winE(c, 0.14) });
  }
  detail(f, () => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(f.b.m, Math.cos(a) * R * 1.0, yc + Math.sin(a) * R * 1.0 - 0.005, v1 + 0.0265, 0.01, 0.01, 0.008, shade(steel, 1.15));
    }
    lampPost(f, -hu * 0.62, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.62, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
  glow(c, -R * 1.18, yc + R * 1.05, v1 + 0.024, 0.012, 0.012, 0.008, '#ff5a3c');
  glow(c, R * 1.18, yc + R * 1.05, v1 + 0.024, 0.012, 0.012, 0.008, '#6aff9a');
  for (const sx of [-1, 1]) f.rbox(f.b.s, sx * hu * 0.72 - 0.014, v1, sx * hu * 0.72 + 0.014, v1 + 0.012, Y0 + 0.004, top - Y0 - 0.03, trim);
}

/** 15. Piano Showroom: lacquered hall with a keyboard parapet, a curved glass bow window and an open piano-lid roof. */
function buildPianoShowroom(lot: Lot): void {
  const c = mk(lot, 383);
  const { f, hu, hv } = c;
  site(c, '#b9b3a6');
  const lacquer = c.k('#565c6a'), ivory = c.k('#f3eee0'), ebony = c.k('#363a44'), brass = c.k('#c7a043');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.38;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, lacquer, ivory, { cornice: false, parapet: false, entrance: false, wFrac: 0.5, bayW: 0.15, win: c.k('#5a6e80') });
  // keyboard parapet along the front edge: ivory keys with raised ebony keys in 2-3 groups
  const nk = Math.max(10, Math.round((u1 - u0) / 0.045));
  const kw = (u1 - u0) / nk;
  for (let i = 0; i < nk; i++) f.box(f.b.s, u0 + (i + 0.5) * kw, top, v1 - 0.012, kw * 0.94, 0.036, 0.022, ivory, { top: shade(ivory, 1.04) });
  for (let i = 0; i < nk - 1; i++) {
    const m = i % 7;
    if (m === 2 || m === 6) continue;
    f.box(f.b.s, u0 + (i + 1) * kw, top, v1 - 0.016, kw * 0.55, 0.048, 0.012, ebony, { top: shade(ebony, 1.2) });
  }
  parapet(f, u0, v0, u1, v1 - 0.026, top, 0.02, 0.014, lacquer);
  // grand-piano lid propped open on the roof
  wedge(c, -hu * 0.5, hu * 0.4, -hv * 0.1, -hv * 0.52, top + 0.014, top + 0.12, shade(lacquer, 1.12));
  f.cyl(f.b.m, -hu * 0.05, top, -hv * 0.12, 0.004, 0.034, brass, 4, 0.003);
  // curved glass bow window
  const bR = Math.min(0.13, hu * 0.24);
  const bu = -hu * 0.38, bv = v1 - bR * 0.25;
  f.cyl(f.b.g, bu, Y0, bv, bR, FLOOR_H * 1.5, glz(c, '#7a98a8', false), 14, bR, undefined, winE(c));
  f.cyl(f.b.s, bu, Y0 + FLOOR_H * 1.5, bv, bR * 1.06, 0.014, ivory, 14, bR * 1.06);
  f.cyl(f.b.s, bu, Y0, bv, bR * 1.04, 0.01, ivory, 14, bR * 1.04);
  archFace(f, f.b.s, hu * 0.3, v1, 0, 1, 0, 0.04, Y0 + 0.01, Y0 + FLOOR_H * 1.15, c.k('#2e2a28'), 0, 0.009, 6);
  neon(c, hu * 0.3, v1, 0, 1, -0.06, 0.06, Y0 + FLOOR_H * 1.2, Y0 + FLOOR_H * 1.3, '#ffe2a0', 1.2, 0.016);
  detail(f, () => lampPost(f, hu * 0.7, hv * 0.8, Y0, 0.1, c.lit > 0));
}

/** 16. Toy Store with Giant Clock: stacked primary-colour toy-brick volumes with roof studs and a tall clock tower. */
function buildToyClockStore(lot: Lot): void {
  const c = mk(lot, 389);
  const { f, hu, hv } = c;
  site(c, '#c0b9aa');
  const [colA, colB, colC] = stratifiedPick(
    [
      [c.k('#dc4a34'), c.k('#2f74c8'), c.k('#3aa65e')],
      [c.k('#2f74c8'), c.k('#e5522f'), c.k('#f0c23a')],
      [c.k('#3aa65e'), c.k('#9a4fc0'), c.k('#e5522f')],
    ],
    lot.tx,
    lot.ty,
    3556
  );
  const yel = c.k('#f2c53c'), white = c.k('#f6f2e6');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.34;
  const tw = Math.min(0.28, hu * 0.46);
  const lTop = blk(c, u0, v0, -tw / 2 - 0.005, v1, Y0, 2, colA, white, { shop: true, cornice: false, parapet: false, bands: false, wFrac: 0.78, bayW: 0.16, entrance: false, awning: yel });
  const rTop = blk(c, tw / 2 + 0.005, v0, u1, v1, Y0, 3, colB, white, { shop: true, cornice: false, parapet: false, bands: false, wFrac: 0.78, bayW: 0.16, entrance: false, awning: colC });
  const tTop = blk(c, -tw / 2, v0, tw / 2, v1 + 0.03, Y0, 5, yel, white, { shop: true, cornice: false, parapet: false, bands: false, wFrac: 0.5, bayW: 0.16, entrance: false, awning: colA });
  // toy-brick studs on the roofs
  for (const [a, b, y, col] of [[u0 + 0.03, -tw / 2 - 0.035, lTop, colA], [tw / 2 + 0.035, u1 - 0.03, rTop, colB]] as Array<[number, number, number, RGB]>) {
    const ns = Math.max(2, Math.round((b - a) / 0.07));
    for (const u of spread(a, b, ns)) for (const v of spread(v0 + 0.05, v1 - 0.05, 2)) f.cyl(f.b.s, u, y, v, 0.017, 0.014, shade(col, 1.1), 8);
  }
  // giant clock and a figure balcony
  const cy = Y0 + FLOOR_H * 3.55;
  const cr = Math.min(0.085, tw * 0.32);
  disc(c, f.b.s, 0, v1 + 0.03, 0, 1, cy, cr * 1.18, colA, 0, 0.016, 14);
  clockFace(f, 0, v1 + 0.048, 0, 1, cy, cr, c.lit > 0);
  f.rbox(f.b.s, -tw / 2 + 0.01, v1 + 0.03, tw / 2 - 0.01, v1 + 0.065, Y0 + FLOOR_H * 2.5, 0.012, white);
  f.hip(f.b.s, 0, tTop, (v0 + v1 + 0.03) / 2, tw + 0.02, v1 - v0 + 0.05, 0.09, colA);
  f.cyl(f.b.m, 0, tTop + 0.09, (v0 + v1 + 0.03) / 2, 0.005, 0.05, c.k('#e8c24a'), 4, 0.0015);
  detail(f, () => {
    for (const [i, u] of line(-tw / 2 + 0.04, tw / 2 - 0.04, 4).entries()) {
      f.box(f.b.s, u, Y0 + FLOOR_H * 2.5 + 0.012, v1 + 0.05, 0.016, 0.034, 0.014, [colA, colB, colC, yel][i % 4]);
    }
    lampPost(f, u1 - 0.05, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 17. Neoclassical Mint: long wings with arched windows and a balustrade around a columned central pavilion crowned by a gilded coin (after the US Mint and Royal Mint buildings). */
function buildMintBuilding(lot: Lot): void {
  const c = mk(lot, 397);
  const { f, hu, hv } = c;
  site(c, '#b7b0a0');
  const stone = c.k('#e0d6bf'), trim = c.k('#f5eedc'), gold = c.k('#d9b24a'), roof = c.k('#7e8890');
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.3;
  const pw = Math.min(0.28, hu * 0.42);
  const wl = blk(c, u0, v0, -pw, v1, Y0, 2, stone, trim, { cornice: true, parapet: false, entrance: false, piers: true, wFrac: 0.5, bayW: 0.14 });
  const wr = blk(c, pw, v0, u1, v1, Y0, 2, stone, trim, { cornice: true, parapet: false, entrance: false, piers: true, wFrac: 0.5, bayW: 0.14 });
  const rail = (a: number, b: number): void => {
    f.rbox(f.b.s, a, v1 - 0.03, b, v1 - 0.02, wl + 0.026, 0.006, trim);
    f.rbox(f.b.s, a, v1 - 0.03, b, v1 - 0.02, wl + 0.052, 0.006, trim);
    detail(f, () => {
      for (const u of line(a + 0.01, b - 0.01, Math.max(3, Math.round((b - a) / 0.05)))) f.box(f.b.s, u, wl + 0.012, v1 - 0.025, 0.008, 0.04, 0.008, trim);
    });
  };
  rail(u0, -pw - 0.02);
  rail(pw + 0.02, u1);
  const pv1 = v1 + 0.08;
  const ptop = blk(c, -pw, v0, pw, v1, Y0, 3, stone, trim, { cornice: false, parapet: false, entrance: false, wFrac: 0.5, bayW: 0.14 });
  const topP = Y0 + 0.012;
  const ptTop = windowedPortico(c, -pw * 0.92, pw * 0.92, v1 + 0.004, Math.min(0.1, pv1 - v1 + 0.02), topP, FLOOR_H * 2.7, 4, trim, roof);
  disc(c, f.b.m, 0, v1 + 0.018, 0, 1, ptTop - 0.03, 0.026, gold, 0, 0.004, 14);
  f.hip(f.b.s, 0, ptop, (v0 + v1) / 2, pw * 2 - 0.02, v1 - v0 - 0.02, 0.06, roof);
  // smelter stack at the back
  const sh = 0.1;
  f.cyl(f.b.s, u1 - 0.06, wr, v0 + 0.07, 0.022, sh, c.k('#9a5a44'), 8, 0.017);
  f.cyl(f.b.s, u1 - 0.06, wr + sh, v0 + 0.07, 0.024, 0.012, c.k('#6a4a3c'), 8);
  detail(f, () => {
    lampPost(f, -pw - 0.12, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, pw + 0.12, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** Colonnaded entrance porch with steps and a pedimented gable. Returns the apex height. */
function windowedPortico(c: C, a: number, b: number, vWall: number, depth: number, y: number, colH: number, n: number, col: RGB, roofCol: RGB): number {
  const f = c.f;
  const base = steps(c, a - 0.02, b + 0.02, vWall + depth - 0.004, y, 2, 0.012, 0.014, shade(col, 0.92));
  const r = Math.min(0.02, ((b - a) / n) * 0.2);
  const vc = vWall + depth - 0.02;
  columns(c, line(a + r, b - r, n), vc, base, colH - 0.035, r, col, 10);
  const ey = base + colH - 0.035;
  f.rbox(f.b.s, a - 0.01, vWall, b + 0.01, vc + 0.026, ey, 0.035, shade(col, 1.02));
  const ph = (b - a) * 0.17;
  f.gable(f.b.s, (a + b) / 2, ey + 0.035, (vWall + vc + 0.026) / 2, b - a + 0.02, vc + 0.026 - vWall, ph, roofCol, false, 0.004);
  return ey + 0.035 + ph;
}

/** 18. Rolling-Ladder Bookshop: deep green book emporium under a mansard, library ladders on brass rails and a glazed reading lantern. */
function buildLadderBookshop(lot: Lot): void {
  const c = mk(lot, 401);
  const { f, hu, hv } = c;
  site(c, '#b4ac9a');
  const green = c.k('#3f7a5e'), cream = c.k('#f0e6cc'), brass = c.k('#c9a23c'), wood = c.k('#8a5a36'), slate = c.k('#5e6a78');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.78, v1 = hv * 0.4;
  const top = blk(c, u0, v0, u1, v1, Y0, 3, green, cream, { shop: true, awning: c.k('#2f5a46'), cornice: true, parapet: false, entrance: false, bayW: 0.16, wFrac: 0.62 });
  const mh = 0.08;
  mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, top, mh, slate, c.lit, c.seed);
  // glazed reading lantern with a copper dome
  const lw = Math.min(0.11, hu * 0.2);
  const ly = top + mh;
  f.cyl(f.b.s, 0, ly, -hv * 0.18, lw * 1.1, 0.012, cream, 10);
  f.cyl(f.b.g, 0, ly + 0.012, -hv * 0.18, lw, 0.05, glz(c, '#86a89a', false), 10, lw, undefined, winE(c));
  f.dome(f.b.s, 0, ly + 0.062, -hv * 0.18, lw * 1.04, c.k('#5aa68e'), 10, 4, 0.9);
  f.cyl(f.b.m, 0, ly + 0.062 + lw * 0.9, -hv * 0.18, 0.004, 0.04, brass, 4, 0.0015);
  // brass rail and two rolling ladders on the front
  detail(f, () => {
    const ry = Y0 + FLOOR_H * 2.35;
    f.rbox(f.b.m, u0 + 0.03, v1 + 0.02, u1 - 0.03, v1 + 0.026, ry, 0.006, brass);
    for (const su of [-0.3, 0.32]) {
      const lu = hu * su;
      for (const dx of [-0.014, 0.014]) f.box(f.b.s, lu + dx, Y0 + 0.03, v1 + 0.02, 0.005, ry - Y0 - 0.03, 0.006, wood);
      for (const y of spread(Y0 + 0.04, ry - 0.01, 7)) f.box(f.b.s, lu, y, v1 + 0.02, 0.026, 0.004, 0.006, shade(wood, 1.15));
    }
    for (const u of [-hu * 0.45, hu * 0.1]) {
      f.box(f.b.s, u, Y0, v1 + hv * 0.2, 0.09, 0.034, 0.05, wood, { top: c.k('#6a4428') });
      for (const k of [-1, 0, 1]) f.box(f.b.s, u + k * 0.026, Y0 + 0.034, v1 + hv * 0.2, 0.02, 0.016, 0.034, [c.k('#b8433a'), c.k('#e0b84a'), c.k('#3a6ea8')][k + 1]);
    }
    f.box(f.b.s, u1 - 0.03, Y0 + FLOOR_H * 1.1, v1 + 0.05, 0.034, 0.03, 0.004, c.k('#efe1b8'));
    f.box(f.b.m, u1 - 0.03, Y0 + FLOOR_H * 1.2, v1 + 0.03, 0.006, 0.004, 0.044, c.k('#3a3a3a'));
  });
  neon(c, 0, v1, 0, 1, -0.07, 0.07, Y0 + FLOOR_H * 1.38, Y0 + FLOOR_H * 1.46, '#ffe9b0', 1.2, 0.02);
}

/** 19. Glass-Cube Car Dealership: a floating-roof glass pavilion with a service shed behind, a ring-logo pylon and cars on display. */
function buildGlassCubeDealership(lot: Lot): void {
  const c = mk(lot, 409);
  const { f, hu, hv } = c;
  site(c, '#aeb0b0');
  const white = c.k('#eef0f0'), steel = c.k('#7e8a96');
  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.12, v1 = hv * 0.4;
  const top = glassBlock(c, u0, v0, u1, v1, Y0, 2, { glass: glz(c, '#8ab8cc'), core: c.k('#9aaebc'), slab: white, roof: white, bayW: 0.2, fh: FLOOR_H * 1.15 });
  f.rbox(f.b.s, u0 - 0.06, v0 - 0.04, u1 + 0.06, v1 + 0.08, top, 0.018, white, { top: shade(white, 0.96) });
  f.flat(f.b.s, u0 - 0.04, v0 - 0.02, u1 + 0.04, v1 + 0.06, top + 0.022, c.k('#9aa2aa'));
  for (const [pu, pv] of [[u0 - 0.04, v1 + 0.06], [u1 + 0.04, v1 + 0.06]]) f.cyl(f.b.m, pu, Y0, pv, 0.007, top - Y0, steel, 6);
  // lit showroom: glowing soffit under the roof slab and lit display plinths with cars
  if (c.lit > 0) {
    f.face(f.b.e, 0, v1 + 0.08, 0, 1, -(u1 - u0) * 0.5, (u1 - u0) * 0.5, top - 0.012, top - 0.002, rgb('#fff0c8'), 2.6, 0.004);
    for (const u of [-hu * 0.3, hu * 0.3]) f.rbox(f.b.e, u - 0.07, v1 + 0.02, u + 0.07, v1 + 0.14, Y0, 0.004, rgb('#fff0c8'), { e: 2.6 });
  }
  for (const u of [-hu * 0.3, hu * 0.3]) car(f, u, v1 + 0.08, false, stratifiedPick([c.k('#c43a31'), c.k('#2f4a7a'), c.k('#e8e6e0')], lot.tx + Math.round(u * 5), lot.ty, 3557), Y0 + 0.006);
  // service shed behind the cube
  const sTop = blk(c, u0, -hv * 0.82, u1, v0 - 0.02, Y0, 1, c.k('#c9c4b8'), white, { cornice: false, parapet: true, wFrac: 0.3, bayW: 0.22, entrance: false, cap: '#8a929a' });
  void sTop;
  for (const dv of [-0.1, 0.1]) f.face(f.b.s, u1, (v0 + -hv * 0.82) / 2 + dv * 0.3, 1, 0, -0.06, 0.06, Y0 + 0.012, Y0 + FLOOR_H * 0.8, shade(steel, 0.8), 0, 0.014);
  // ring-logo pylon
  const pyH = Math.min(0.46, FLOOR_H * 4);
  f.rbox(f.b.m, hu * 0.7 - 0.018, hv * 0.6 - 0.01, hu * 0.7 + 0.018, hv * 0.6 + 0.01, Y0, pyH, steel);
  disc(c, f.b.s, hu * 0.7, hv * 0.6 + 0.01, 0, 1, Y0 + pyH, 0.05, white, 0, 0.004, 16);
  if (c.lit > 0 && !c.boarded) disc(c, f.b.e, hu * 0.7, hv * 0.6 + 0.01, 0, 1, Y0 + pyH, 0.036, rgb('#8ad8ff'), 1.5, 0.008, 16);
  const cols = [c.k('#c43a31'), c.k('#e8e6e0'), c.k('#2f4a7a'), c.k('#3a3d42'), c.k('#c9a23a'), c.k('#6b7a8a')];
  const nc = Math.max(3, Math.round(hu * 3));
  for (const [i, u] of line(-hu * 0.7, hu * 0.4, nc).entries()) {
    car(f, u, hv * 0.76, false, stratifiedPick(cols, lot.tx + i, lot.ty, 3557), Y0);
  }
  detail(f, () => {
    for (const u of line(-hu * 0.7, hu * 0.5, 8)) f.tri(f.b.s, [u - 0.012, Y0 + 0.14, hv * 0.9], [u + 0.012, Y0 + 0.14, hv * 0.9], [u, Y0 + 0.118, hv * 0.9], u > 0 ? c.k('#e8c24a') : c.k('#d94a3a'));
    for (const s of [-1, 1]) f.cyl(f.b.m, s * hu * 0.76, Y0, hv * 0.9, 0.004, 0.14, steel, 4);
  });
}

/** 20. Drive-Up Credit Union: a low brick-and-glass branch with a flat roof, a drive-through canopy over two lanes and a time-and-temperature pylon. */
function buildDriveUpCreditUnion(lot: Lot): void {
  const c = mk(lot, 419);
  const { f, hu, hv } = c;
  site(c, '#a9aca8');
  const brick = c.k('#b8684c'), cream = c.k('#f0e8d6'), green = c.k('#2f8a5a'), steel = c.k('#7f8c98');
  const u0 = -hu * 0.84, u1 = hu * 0.1, v0 = -hv * 0.68, v1 = hv * 0.32;
  const top = blk(c, u0, v0, u1, v1, Y0, 1, brick, cream, { cornice: false, parapet: false, wFrac: 0.8, winH: FLOOR_H * 0.7, bayW: 0.18, entrance: false, cap: '#9aa2aa' });
  f.rbox(f.b.s, u0 - 0.04, v0 - 0.04, u1 + 0.04, v1 + 0.06, top + 0.006, 0.016, cream, { top: shade(cream, 0.92) });
  f.rbox(f.b.s, u0 - 0.04, v1 + 0.04, u1 + 0.04, v1 + 0.06, top + 0.022, 0.012, green);
  glazing(c, 0, u0 + 0.05, v0, u1 - 0.05, v1, Y0 + 0.03, Y0 + FLOOR_H * 0.95, 5, glz(c, '#6a96aa'), 0.02, 0.011);
  neon(c, (u0 + u1) / 2, v1 + 0.06, 0, 1, -(u1 - u0) * 0.35, (u1 - u0) * 0.35, top + 0.024, top + 0.032, '#ffffff', 2.75, 0.004);
  // drive-through canopy on posts, two marked lanes and a teller kiosk
  const cu0 = u1 + 0.08, cu1 = hu * 0.86, cv0 = -hv * 0.52, cv1 = hv * 0.74;
  const cy = Y0 + FLOOR_H * 1.35;
  f.rbox(f.b.s, cu0, cv0, cu1, cv1, cy, 0.018, cream, { top: c.k('#b8c0c6') });
  f.rbox(f.b.s, cu0 - 0.004, cv1, cu1 + 0.004, cv1 + 0.012, cy - 0.006, 0.03, green);
  for (const [pu, pv] of [[cu0 + 0.02, cv0 + 0.02], [cu1 - 0.02, cv0 + 0.02], [cu0 + 0.02, cv1 - 0.02], [cu1 - 0.02, cv1 - 0.02]]) f.cyl(f.b.m, pu, Y0, pv, 0.007, cy - Y0, steel, 6);
  const mu = (cu0 + cu1) / 2;
  const mv = (cv0 + cv1) / 2;
  const kw = Math.min(0.08, (cu1 - cu0) * 0.2);
  f.rbox(f.b.s, mu - kw, mv - 0.1, mu + kw, mv + 0.1, Y0, FLOOR_H * 1.1, brick, { top: cream });
  f.rbox(f.b.s, mu - kw - 0.008, mv - 0.108, mu + kw + 0.008, mv + 0.108, Y0 + FLOOR_H * 1.1, 0.012, green);
  for (const sg of [-1, 1]) {
    f.face(f.b.g, mu + sg * kw, mv, sg, 0, -0.07, 0.07, Y0 + 0.035, Y0 + FLOOR_H * 0.9, glz(c, '#e8c47a', false), winE(c), 0.004);
  }
  f.face(f.b.g, mu, mv + 0.1, 0, 1, -kw * 0.7, kw * 0.7, Y0 + 0.035, Y0 + FLOOR_H * 0.9, glz(c, '#e8c47a', false), winE(c), 0.004);
  for (const sg of [-1, 1]) {
    const lu = mu + sg * (cu1 - cu0) * 0.34;
    f.flat(f.b.s, lu - 0.012, cv0 + 0.03, lu + 0.012, cv1 - 0.03, Y0 + 0.003, c.k('#f2f0e6'));
    for (const v of line(cv0 + 0.1, cv1 - 0.1, 4)) f.flat(f.b.s, lu - 0.03, v - 0.01, lu + 0.03, v + 0.01, Y0 + 0.007, c.k('#e8c24a'));
  }
  glow(c, mu - (cu1 - cu0) * 0.3, cy - 0.006, mv, 0.012, 0.005, 0.2, '#fff2cc');
  glow(c, mu + (cu1 - cu0) * 0.3, cy - 0.006, mv, 0.012, 0.005, 0.2, '#fff2cc');
  // time-and-temperature pylon
  const px = u0 + 0.06, pv = hv * 0.7;
  f.rbox(f.b.m, px - 0.012, pv - 0.012, px + 0.012, pv + 0.012, Y0, FLOOR_H * 2.4, steel);
  f.box(f.b.s, px, Y0 + FLOOR_H * 2.4, pv, 0.1, 0.07, 0.026, green);
  neon(c, px, pv + 0.013, 0, 1, -0.04, 0.04, Y0 + FLOOR_H * 2.4 + 0.02, Y0 + FLOOR_H * 2.4 + 0.052, '#ffe066', 1.2, 0.006);
  detail(f, () => {
    car(f, mu - (cu1 - cu0) * 0.34, mv - 0.2, false, c.k('#2f4a7a'), Y0 + 0.004);
    car(f, mu + (cu1 - cu0) * 0.34, mv + 0.2, false, c.k('#c43a31'), Y0 + 0.004);
    lampPost(f, u0 + 0.05, hv * 0.3, Y0, 0.09, c.lit > 0);
  });
}

/** 21. Windowless Modernist Store: a blank precast slab with sculptural fins floating over a glass ground floor, with a parking deck on its roof. */
function buildWindowlessStore(lot: Lot): void {
  const c = mk(lot, 421);
  const { f, hu, hv } = c;
  site(c, '#b5b3ac');
  const panel = c.k('#e6e1d4'), terra = c.k('#c4694a'), steel = c.k('#8a96a2'), slate = c.k('#6a7886');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.46;
  const gH = FLOOR_H * 1.3;
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0, gH, c.k('#8896a4'), { top: panel });
  for (const d of [0, 1, 3]) glazing(c, d, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0 + 0.012, Y0 + gH - 0.01, Math.max(3, Math.round((d === 0 ? u1 - u0 : v1 - v0) / 0.22)), glz(c, '#7aa4b6'), 0.012, 0.004);
  const sy = Y0 + gH;
  const slabH = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, sy, slabH, panel, { top: c.k('#9a968c') });
  // patterned screen facade: a grid of raised terracotta and slate tiles
  const nx = Math.max(8, Math.round((u1 - u0) / 0.06));
  const ny = 6;
  const tw = (u1 - u0) / nx, th = (slabH - 0.04) / ny;
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const m = (ix * 2 + iy * 3) % 5;
      if (m === 4) continue;
      f.box(f.b.s, u0 + (ix + 0.5) * tw, sy + 0.02 + iy * th + 0.004, v1 + 0.008, tw * 0.8, th * 0.78, 0.012, m < 2 ? terra : m === 2 ? slate : shade(panel, 0.86));
    }
  }
  f.rbox(f.b.s, u0 - 0.01, v1 + 0.02, u1 + 0.01, v1 + 0.034, sy + slabH - 0.014, 0.014, terra);
  neon(c, 0, v1 + 0.034, 0, 1, -(u1 - u0) * 0.3, (u1 - u0) * 0.3, sy + slabH - 0.012, sy + slabH - 0.002, '#ffd66a', 2.7, 0.004);
  // rooftop parking deck with a planted corner and a lit sign
  const ry = sy + slabH;
  parapet(f, u0, v0, u1, v1, ry, 0.022, 0.012, c.k('#d0cabc'));
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u0 + (u1 - u0) * 0.3, v1 - 0.03, ry, 0.012, c.k('#5f9a46'), { top: c.k('#6aa84f') });
  wedge(c, u1 - 0.1, u1 - 0.03, v0 + 0.1, v1 - 0.1, ry + 0.004, ry + 0.05, c.k('#8a8678'));
  detail(f, () => {
    for (const [i, u] of line(u0 + (u1 - u0) * 0.4, u1 - 0.16, 3).entries()) car(f, u, v0 + 0.1, false, [c.k('#c43a31'), c.k('#e8e6e0'), c.k('#2f4a7a')][i], ry + 0.004);
    for (const u of [u0 + (u1 - u0) * 0.4, u1 - 0.2]) f.cyl(f.b.m, u, ry + 0.004, 0, 0.004, 0.06, steel, 4);
    lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 22. Neon Five-and-Dime: a two-storey variety store with a round neon-ringed corner entrance, stepped sign parapet and a vertical blade. */
function buildNeonFiveAndDime(lot: Lot): void {
  const c = mk(lot, 431);
  const { f, hu, hv } = c;
  site(c, '#b9b3a6');
  const tile = c.k('#f2e6bc'), red = c.k('#c8372d'), cream = c.k('#f8f1dc');
  const R = Math.min(0.14, hu * 0.25);
  const u0 = -hu * 0.86, u1 = hu * 0.86 - R * 1.2, v0 = -hv * 0.8, v1 = hv * 0.4;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, tile, red, { shop: true, awning: red, cornice: false, parapet: false, bands: true, wFrac: 0.7, bayW: 0.16, entrance: false });
  // stepped parapet and lettered sign band
  const sw = u1 - u0;
  for (const [i, k] of [0.5, 0.65, 0.82, 1].entries()) {
    f.rbox(f.b.s, u0 + (sw * (1 - k)) / 2 - 0.0, v1 - 0.03, u1 - (sw * (1 - k)) / 2, v1 - 0.006, top + i * 0.0 + (3 - i) * 0.0, 0.022 + (k < 0.8 ? 0.0 : 0), shade(red, 0.9 + i * 0.02));
  }
  f.rbox(f.b.s, u0, v1 - 0.034, u1, v1 - 0.006, top + 0.024, 0.016, red);
  parapet(f, u0, v0, u1, v1 - 0.034, top, 0.02, 0.014, cream);
  for (const [i, u] of spread(-sw * 0.3, sw * 0.3, 6).entries()) neon(c, u + (u0 + u1) / 2, v1 - 0.006, 0, 1, -0.012, 0.012, top + 0.028, top + 0.034 + (i % 2) * 0.006, '#ffe27a', 1.2, 0.004);
  // round corner drum entrance wearing glowing rings
  const tu = u1 + R * 0.45, tv = v1 - R * 0.55;
  const th = top - Y0 + 0.02;
  f.cyl(f.b.s, tu, Y0, tv, R, th, tile, 16);
  for (const y of [Y0 + FLOOR_H * 1.0, Y0 + FLOOR_H * 1.9]) f.cyl(f.b.s, tu, y, tv, R * 1.03, 0.012, red, 16);
  f.cyl(f.b.g, tu, Y0 + 0.02, tv, R * 0.985, FLOOR_H * 0.85, glz(c, '#8ab0c0', false), 16, R * 0.985, undefined, winE(c));
  f.cyl(f.b.g, tu, Y0 + FLOOR_H * 1.15, tv, R * 0.985, FLOOR_H * 0.65, glz(c, '#8ab0c0', false), 16, R * 0.985, undefined, winE(c));
  f.cyl(f.b.s, tu, Y0 + th, tv, R * 1.05, 0.014, cream, 16, R * 1.05, red);
  f.box(f.b.s, tu, Y0 + th + 0.014, tv + R * 0.95, 0.04, 0.2, 0.012, red);
  if (c.lit > 0 && !c.boarded) {
    f.box(f.b.e, tu, Y0 + th + 0.022, tv + R * 0.95 + 0.01, 0.026, 0.18, 0.008, rgb('#ff4a3a'), { e: 1.5 });
    f.cyl(f.b.e, tu, Y0 + FLOOR_H * 1.0 + 0.012, tv, R * 1.032, 0.006, rgb('#ffe27a'), 16, R * 1.032, undefined, 2.75);
  }
  detail(f, () => lampPost(f, -hu * 0.55, hv * 0.8, Y0, 0.1, c.lit > 0));
}

// ============================================================================================================
// AGE III (minEra 4-5): 13 designs
// ============================================================================================================

/** 23. Brutalist Bank: raw board-marked concrete, an upper volume cantilevered over heavy piers with deep slot windows and roof waffle lights. */
function buildBrutalistBank(lot: Lot): void {
  const c = mk(lot, 433);
  const { f, hu, hv } = c;
  site(c, '#aaa8a2');
  const conc = c.k('#c2beb2'), concD = c.k('#a29e92');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.46;
  const gH = FLOOR_H * 1.2;
  f.rbox(f.b.s, u0 + 0.08, v0 + 0.08, u1 - 0.08, v1 - 0.1, Y0, gH, concD, { top: conc });
  glazing(c, 0, u0 + 0.08, v0 + 0.08, u1 - 0.08, v1 - 0.1, Y0 + 0.02, Y0 + gH - 0.02, 4, glz(c, '#6a8c9c'), 0.03, 0.004);
  for (const u of line(u0 + 0.02, u1 - 0.02, 4)) f.box(f.b.s, u, Y0, v1 - 0.04, 0.05, gH, 0.05, conc);
  const sy = Y0 + gH;
  const H = FLOOR_H * 2.4;
  f.rbox(f.b.s, u0, v0, u1, v1, sy, H, conc, { top: shade(conc, 0.92) });
  const n = Math.max(4, Math.round((u1 - u0) / 0.2));
  const cw = (u1 - u0) / n;
  for (const u of spread(u0, u1, n)) f.box(f.b.s, u, sy + 0.01, v1 + 0.012, 0.03, H - 0.02, 0.024, concD);
  // deep slot windows in every bay, two floors, lit through the office schedule
  for (const u of spread(u0, u1, n)) {
    for (const y of [sy + 0.04, sy + 0.04 + FLOOR_H * 1.1]) {
      f.face(f.b.g, u + cw * 0.3, v1, 0, 1, -cw * 0.16, cw * 0.16, y, y + 0.06, glz(c, '#6a8c9c'), winE(c), 0.008);
    }
  }
  // heavy entrance canopy with a lit fascia and a lit door
  const cwid = Math.min(0.3, hu * 0.36);
  f.rbox(f.b.s, -cwid, v1 - 0.1, cwid, v1 + 0.1, sy - 0.03, 0.022, conc, { top: shade(conc, 0.9) });
  neon(c, 0, v1 + 0.1, 0, 1, -cwid * 0.9, cwid * 0.9, sy - 0.026, sy - 0.012, '#ffd98a', 2.7, 0.004);
  f.face(f.b.g, 0, v1 - 0.1, 0, 1, -0.05, 0.05, Y0 + 0.02, sy - 0.04, glz(c, '#d8b070', false), winE(c), 0.012);
  glow(c, -0.065, Y0 + 0.02, v1 - 0.09, 0.008, gH - 0.07, 0.008, '#ffd08a');
  glow(c, 0.065, Y0 + 0.02, v1 - 0.09, 0.008, gH - 0.07, 0.008, '#ffd08a');
  const ry = sy + H;
  f.flat(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, ry + 0.004, c.k('#9a9a96'));
  for (const u of spread(u0 + 0.1, u1 - 0.1, 3)) {
    f.box(f.b.s, u, ry + 0.004, -hv * 0.1, 0.14, 0.06, 0.14, conc, { top: concD });
    f.box(f.b.g, u, ry + 0.064, -hv * 0.1, 0.1, 0.014, 0.1, glz(c, '#8aa8b4'), { e: winE(c, 0.14) });
  }
  for (const y of [sy + 0.04, sy + 0.04 + FLOOR_H * 1.1]) {
    for (const [cu, nu] of [[u0, -1], [u1, 1]]) wallWindows(lot, cu, (v0 + v1) / 2, nu, 0, -(v1 - v0) / 2 + 0.03, (v1 - v0) / 2 - 0.03, 3, y, 0.036, 0.06, true, { bar: null, noSill: true, trim: concD });
    wallWindows(lot, 0, v0, 0, -1, -u1 + 0.03, -u0 - 0.03, 4, y, 0.036, 0.06, true, { bar: null, noSill: true, trim: concD });
  }
  detail(f, () => {
    // shutter-board lines in the raw concrete
    for (const y of [sy + 0.022, sy + H * 0.5, sy + H - 0.026]) {
      for (const [cu, cv, nu, nv, hw] of [[0, v1, 0, 1, u1], [0, v0, 0, -1, u1], [u1, (v0 + v1) / 2, 1, 0, (v1 - v0) / 2], [u0, (v0 + v1) / 2, -1, 0, (v1 - v0) / 2]]) {
        f.face(f.b.s, cu, cv, nu, nv, -hw + 0.004, hw - 0.004, y, y + 0.006, concD, 0, 0.0045);
      }
    }
    for (const u of [u0 + 0.07, u1 - 0.07]) f.box(f.b.s, u, ry + 0.004, v0 + 0.08, 0.07, 0.036, 0.06, c.k('#d6d8d6'), { top: c.k('#8d949a') });
    bench(f, -hu * 0.3, hv * 0.8, true);
  });
}

/** 24. Glass Atrium Bank: a trading-hall glass box with X-bracing, a stepped glass skylight crown and a lit name band. */
function buildGlassAtriumBank(lot: Lot): void {
  const c = mk(lot, 439);
  const { f, hu, hv } = c;
  site(c, '#b0b4b6');
  const steel = c.k('#7e8c98'), slab = c.k('#d6dade');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.45;
  const top = glassBlock(c, u0, v0, u1, v1, Y0, 4, { glass: glz(c, '#5f8ea6'), core: c.k('#46586a'), slab, roof: slab, bayW: 0.12, e: 0.14 });
  for (let i = 0; i < 2; i++) {
    const a = u0 + (u1 - u0) * (i * 0.5), b = a + (u1 - u0) * 0.5;
    emitStrut(f, f.b.m, [a + 0.01, Y0 + 0.02, v1 + 0.016], [b - 0.01, top - 0.03, v1 + 0.016], 0.005, steel);
    emitStrut(f, f.b.m, [b - 0.01, Y0 + 0.02, v1 + 0.016], [a + 0.01, top - 0.03, v1 + 0.016], 0.005, steel);
  }
  parapet(f, u0, v0, u1, v1, top, 0.016, 0.014, slab);
  const w = (u1 - u0) * 0.5;
  f.rbox(f.b.s, -w / 2, -hv * 0.3, w / 2, hv * 0.1, top, 0.012, steel);
  f.barrelV(f.b.g, -w / 2 + 0.006, w / 2 - 0.006, -hv * 0.3 + 0.006, hv * 0.1 - 0.006, top + 0.012, 0.09, glz(c, '#8ab4c6'), 8, winE(c), steel);
  // column portico, stone pediment, clock medallion & recessed entrance bay
  const pw = Math.min(0.18, hu * 0.3);
  columns(c, line(-pw * 0.8, pw * 0.8, 4), v1 + 0.05, Y0, FLOOR_H * 1.25, 0.01, slab, 8);
  f.rbox(f.b.s, -pw - 0.01, v1, pw + 0.01, v1 + 0.064, Y0 + FLOOR_H * 1.25, 0.014, slab);
  f.gable(f.b.s, 0, Y0 + FLOOR_H * 1.25 + 0.014, v1 + 0.032, pw * 2.08, 0.06, 0.038, slab, false, 0.004);
  clockFace(f, 0, v1 + 0.064, 0, 1, Y0 + FLOOR_H * 1.25 + 0.032, 0.016, c.lit > 0);
  f.face(f.b.g, 0, v1, 0, 1, -pw * 0.5, pw * 0.5, Y0 + 0.012, Y0 + FLOOR_H * 1.15, glz(c, '#6fa0b8'), winE(c), 0.005);
  neon(c, 0, v1 + 0.014, 0, 1, -(u1 - u0) * 0.3, (u1 - u0) * 0.3, Y0 + 0.02, Y0 + 0.05, '#9be0ff', 2.7, 0.004);
  f.rbox(f.b.s, u0 + 0.08, v0 + 0.08, u0 + 0.2, v0 + 0.2, top, 0.05, c.k('#b8c0c8'), { top: c.k('#d6dce0') });
  f.rbox(f.b.s, u1 - 0.2, v0 + 0.08, u1 - 0.08, v0 + 0.16, top, 0.036, c.k('#a8b2bc'), { top: c.k('#cfd6dc') });
  f.rbox(f.b.g, u1 - 0.18, v0 + 0.1, u1 - 0.1, v0 + 0.14, top + 0.036, 0.008, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
  f.flat(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, top + 0.004, c.k('#8a929a'));
  detail(f, () => {
    lampPost(f, -hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 25. Skylight Mall: a long low shopping mall with a row of glass pyramid skylights, two coloured anchor blocks and a parking lot with a pylon sign. */
function buildSkylightMall(lot: Lot): void {
  const c = mk(lot, 443);
  const { f, hu, hv } = c;
  site(c, '#8f9296');
  const wall = c.k('#d9d2c2'), anchorA = c.k('#c4553f'), anchorB = c.k('#3f6fa8'), white = c.k('#f0ede4');
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.08;
  const aw = Math.min(0.26, hu * 0.3);
  const mTop = blk(c, u0 + aw, v0, u1 - aw, v1, Y0, 2, wall, white, { shop: true, cornice: false, parapet: true, bayW: 0.14, wFrac: 0.7, entrance: false, awning: c.k('#7a8794') });
  blk(c, u0, v0, u0 + aw - 0.035, v1 + 0.04, Y0, 3, anchorA, white, { shop: true, cornice: false, parapet: true, bayW: 0.16, entrance: false, awning: white });
  blk(c, u1 - aw + 0.035, v0, u1, v1 + 0.04, Y0, 3, anchorB, white, { shop: true, cornice: false, parapet: true, bayW: 0.16, entrance: false, awning: white });
  const n = Math.max(3, Math.round((u1 - u0 - 2 * aw) / 0.2));
  const pw = Math.min(0.06, (u1 - u0 - 2 * aw) / n * 0.4);
  for (const u of spread(u0 + aw + 0.05, u1 - aw - 0.05, n)) {
    const ph = pw * 1.2;
    f.rbox(f.b.s, u - pw, v0 * 0.5 - pw, u + pw, v0 * 0.5 + pw, mTop + 0.012, 0.01, white);
    const y = mTop + 0.022;
    const g = glz(c, '#86b2c4'), e = winE(c);
    f.tri(f.b.g, [u - pw, y, v0 * 0.5 + pw], [u + pw, y, v0 * 0.5 + pw], [u, y + ph, v0 * 0.5], g, e);
    f.tri(f.b.g, [u + pw, y, v0 * 0.5 - pw], [u - pw, y, v0 * 0.5 - pw], [u, y + ph, v0 * 0.5], g, e);
    f.tri(f.b.g, [u + pw, y, v0 * 0.5 + pw], [u + pw, y, v0 * 0.5 - pw], [u, y + ph, v0 * 0.5], g, e);
    f.tri(f.b.g, [u - pw, y, v0 * 0.5 - pw], [u - pw, y, v0 * 0.5 + pw], [u, y + ph, v0 * 0.5], g, e);
  }
  // parking lot and pylon sign
  const px = hu * 0.6, pv = hv * 0.7;
  f.rbox(f.b.m, px - 0.012, pv - 0.012, px + 0.012, pv + 0.012, Y0, 0.3, c.k('#7e8a96'));
  f.box(f.b.s, px, Y0 + 0.3, pv, 0.12, 0.08, 0.02, white);
  neon(c, px, pv + 0.01, 0, 1, -0.05, 0.05, Y0 + 0.31, Y0 + 0.37, '#ff8a5a', 1.4, 0.004);
  detail(f, () => {
    for (const [i, u] of line(-hu * 0.7, hu * 0.3, Math.max(4, Math.round(hu * 6))).entries()) {
      for (const v of [hv * 0.3, hv * 0.52]) car(f, u, v, false, [c.k('#c43a31'), c.k('#e8e6e0'), c.k('#2f4a7a'), c.k('#3a3d42')][(i + (v > hv * 0.4 ? 1 : 0)) % 4], Y0);
    }
    for (const u of line(-hu * 0.75, hu * 0.4, 4)) lampPost(f, u, hv * 0.41, Y0, 0.09, c.lit > 0);
  });
}

/** 26. Designer Flagship: a folded white facade of alternately offset fins edged with vertical LED light lines, a floating logo ring and a mirror-glass plinth. */
function buildDesignerFlagship(lot: Lot): void {
  const c = mk(lot, 449);
  const { f, hu, hv } = c;
  site(c, '#bdbdbc');
  const white = c.k('#f4f4f2'), steel = c.k('#8794a0');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.3;
  const H = FLOOR_H * 3.4;
  const gH = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, H, c.k('#b4bec6'), { top: white });
  glazing(c, 0, u0, v0, u1, v1, Y0 + 0.012, Y0 + gH, 5, glz(c, '#9cb8c8'), 0.02, 0.004);
  const n = Math.max(8, Math.round((u1 - u0) / 0.08));
  const w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const out = i % 2 ? 0.044 : 0.01;
    const u = u0 + (i + 0.5) * w;
    f.box(f.b.s, u, Y0 + gH, v1 + out / 2, w * 0.98, H - gH, out, i % 2 ? white : shade(white, 0.93));
    if (c.lit > 0) {
      if (i % 2 === 0) f.box(f.b.e, u + w * 0.2, Y0 + gH + 0.01, v1 + out + 0.003, 0.006, H - gH - 0.02, 0.004, rgb('#cfe8ff'), { e: 2.6 });
      else f.box(f.b.e, u - w * 0.2, Y0 + gH + 0.01, v1 + out + 0.003, 0.006, H - gH - 0.02, 0.004, rgb('#ffd8f0'), { e: 2.6 });
    }
  }
  parapet(f, u0, v0, u1, v1, Y0 + H, 0.014, 0.012, steel);
  f.flat(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0 + H + 0.004, c.k('#8a929a'));
  const ry = Y0 + gH + (H - gH) * 0.55;
  disc(c, f.b.m, 0, v1 + 0.05, 0, 1, ry, 0.06, steel, 0, 0.0, 16);
  if (c.lit > 0) disc(c, f.b.e, 0, v1 + 0.05, 0, 1, ry, 0.04, rgb('#ffffff'), 2.6, 0.004, 16);
  detail(f, () => {
    for (const s of [-1, 1]) lampPost(f, s * hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 27. Pop-Up Container Mall: shipping containers stacked two high around an open courtyard hung with string lights. */
function buildContainerMall(lot: Lot): void {
  const c = mk(lot, 457);
  const { f, hu, hv } = c;
  site(c, '#9fa09a');
  const cols = [c.k('#d9573f'), c.k('#2f74c8'), c.k('#e8b83a'), c.k('#3aa65e'), c.k('#9a4fc0'), c.k('#e9e6dc'), c.k('#e08a3a')];
  const L = Math.min(0.4, hu * 0.7), W = 0.14, H = 0.1;
  const cont = (u: number, y: number, v: number, alongU: boolean, col: RGB): void => {
    f.box(f.b.m, u, y, v, alongU ? L : W, H, alongU ? W : L, col, { top: shade(col, 1.12) });
    if (alongU) {
      const fv = v + W / 2;
      // open shopfront: lit when powered, dark door panel otherwise
      if (c.lit > 0) f.face(f.b.e, u, fv, 0, 1, -L * 0.36, L * 0.36, y + 0.016, y + H - 0.016, rgb('#ffd890'), 0.7, 0.004);
      else f.face(f.b.s, u, fv, 0, 1, -L * 0.36, L * 0.36, y + 0.016, y + H - 0.016, shade(col, 0.6), 0, 0.004);
      f.rbox(f.b.s, u - L * 0.4, fv, u + L * 0.4, fv + 0.012, y + H - 0.014, 0.01, shade(col, 0.8));
    } else {
      detail(f, () => f.face(f.b.s, u, v + L / 2, 0, 1, -W * 0.35, W * 0.35, y + 0.016, y + H - 0.016, shade(col, 0.6), 0, 0.004));
    }
  };
  let k = 0;
  const row = (v: number): void => {
    const n = Math.max(2, Math.floor((hu * 1.7) / (L + 0.01)));
    const w = L + 0.012;
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * w;
      cont(u, Y0, v, true, stratifiedPick(cols, lot.tx + i + k, lot.ty + k, 3558));
      if ((i + k) % 3 !== 2) cont(u, Y0 + H + 0.002, v, true, stratifiedPick(cols, lot.tx + i, lot.ty + k + 5, 3559));
    }
    k++;
  };
  row(-hv * 0.74);
  row(hv * 0.1);
  if (hv >= 0.95) row(hv * 0.78);
  f.rbox(f.b.m, -hu * 0.1, hv * 0.1 - 0.05, hu * 0.0, hv * 0.1 + 0.05, Y0 + 2 * H + 0.004, 0.006, c.k('#5c6670'));
  detail(f, () => {
    for (const u of line(-hu * 0.7, hu * 0.7, 9)) {
      f.box(f.b.s, u, Y0 + 0.2, -hv * 0.34, 0.012, 0.012, 0.012, [c.k('#ffd36a'), c.k('#ff7a5a'), c.k('#7ad0ff')][Math.abs(Math.round(u * 10)) % 3]);
    }
    for (const s of [-1, 1]) f.cyl(f.b.m, s * hu * 0.72, Y0, -hv * 0.34, 0.004, 0.2, c.k('#6a7480'), 4);
  });
  if (c.lit > 0) for (const u of line(-hu * 0.7, hu * 0.7, 9)) f.box(f.b.e, u, Y0 + 0.14, -hv * 0.34, 0.012, 0.012, 0.012, rgb('#ffe08a'), { e: 2.8 });
}

/** 28. Tensile-Sail Gallery: a two-level shopping gallery whose forecourt is shaded by three white sail canopies on steel masts. */
function buildSailGallery(lot: Lot): void {
  const c = mk(lot, 461);
  const { f, hu, hv } = c;
  site(c, '#c0bdb4');
  const white = c.k('#f8f6f0'), steel = c.k('#8794a0'), warm = c.k('#d8c9a8');
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = -hv * 0.1;
  const top = glassBlock(c, u0, v0, u1, v1, Y0, 2, { glass: glz(c, '#7ea8b6'), core: warm, slab: white, roof: white, bayW: 0.15, fh: FLOOR_H * 1.1 });
  f.rbox(f.b.s, u0, v1 + 0.004, u1, v1 + 0.08, Y0 + FLOOR_H * 1.1, 0.01, white);
  f.flat(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, top + 0.004, c.k('#9aa2aa'));
  // lit shop strip under the gallery edge
  if (c.lit > 0) f.face(f.b.e, 0, v1 + 0.08, 0, 1, -(u1 - u0) * 0.45, (u1 - u0) * 0.45, Y0 + FLOOR_H * 1.1 - 0.012, Y0 + FLOOR_H * 1.1 - 0.002, rgb('#ffe0a0'), 0.7, 0.004);
  const nm = 3;
  for (const [i, mu] of spread(u0, u1, nm).entries()) {
    const mv = hv * 0.42;
    const mh = 0.36 + (i === 1 ? 0.05 : 0);
    const sp = Math.min(0.3, ((u1 - u0) / nm) * 0.5);
    f.cyl(f.b.m, mu, Y0, mv, 0.009, mh, steel, 6, 0.006);
    const lo = Y0 + 0.2;
    const apex: [number, number, number] = [mu, Y0 + mh, mv];
    const hi = (k: number): number => lo + (k % 2) * 0.03;
    const pts: Array<[number, number, number]> = [
      [mu - sp, hi(0), mv + sp],
      [mu + sp, hi(1), mv + sp],
      [mu + sp, hi(0), mv - sp],
      [mu - sp, hi(1), mv - sp],
    ];
    // four sail panels, wound to face up and out
    f.tri(f.b.s, pts[0], pts[1], apex, white);
    f.tri(f.b.s, pts[1], pts[2], apex, shade(white, 0.92));
    f.tri(f.b.s, pts[2], pts[3], apex, shade(white, 0.86));
    f.tri(f.b.s, pts[3], pts[0], apex, shade(white, 0.96));
    for (const p of pts) emitStrut(f, f.b.m, p, apex, 0.002, steel);
    for (const p of pts) f.cyl(f.b.m, p[0], Y0, p[2], 0.003, p[1] - Y0, steel, 4);
    glow(c, mu, Y0 + mh, mv, 0.014, 0.014, 0.014, '#fff0c0');
  }
  detail(f, () => {
    for (const u of spread(u0 + 0.05, u1 - 0.05, 4)) bench(f, u, hv * 0.8, true);
    lampPost(f, u0 + 0.04, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 29. Video-Wall Electronics Showroom: a black-and-glass box whose whole front is an LED screen of coloured tiles, with a rooftop dish. */
function buildVideoWallShowroom(lot: Lot): void {
  const c = mk(lot, 463);
  const { f, hu, hv } = c;
  site(c, '#aaaeb2');
  const body = c.k('#8896a6'), steel = c.k('#a6b2bc');
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.78, v1 = hv * 0.4;
  const H = FLOOR_H * 3;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, H, body, { top: c.k('#8a96a2') });
  glazing(c, 0, u0, v0, u1, v1, Y0 + 0.012, Y0 + FLOOR_H * 0.9, 4, glz(c, '#7aa6c0'), 0.02, 0.004);
  for (const d of [1, 3]) glazing(c, d, u0, v0, u1, v1, Y0 + 0.012, Y0 + FLOOR_H * 0.9, 3, glz(c, '#7aa6c0'), 0.04, 0.004);
  const cols = ['#ff4a6a', '#4ad0ff', '#ffd23a', '#7aff8a', '#b86aff', '#ffffff'];
  const nx = Math.max(6, Math.round((u1 - u0) / 0.09)), ny = 5;
  const wy0 = Y0 + FLOOR_H * 1.05, wy1 = Y0 + H - 0.03;
  const cw = (u1 - u0 - 0.04) / nx, ch = (wy1 - wy0) / ny;
  for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
    const hex = stratifiedPick(cols, lot.tx + ix, lot.ty + iy, 3561);
    const x = u0 + 0.02 + ix * cw;
    if (c.lit > 0) f.face(f.b.e, (u0 + u1) / 2, v1, 0, 1, x - (u0 + u1) / 2 + 0.002, x - (u0 + u1) / 2 + cw - 0.002, wy0 + iy * ch + 0.002, wy0 + (iy + 1) * ch - 0.002, rgb(hex), 1.3, 0.006);
    else f.face(f.b.s, (u0 + u1) / 2, v1, 0, 1, x - (u0 + u1) / 2 + 0.002, x - (u0 + u1) / 2 + cw - 0.002, wy0 + iy * ch + 0.002, wy0 + (iy + 1) * ch - 0.002, shade(body, 0.7 + 0.05 * ((ix + iy) % 3)), 0, 0.006);
  }
  parapet(f, u0, v0, u1, v1, Y0 + H, 0.02, 0.014, steel);
  f.flat(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0 + H + 0.004, c.k('#8a929a'));
  // recessed entrance bay with portico columns & skylight strips on the roof
  const pw = Math.min(0.16, hu * 0.28);
  columns(c, [-pw * 0.8, 0, pw * 0.8], v1 + 0.045, Y0, FLOOR_H * 0.95, 0.009, steel, 8);
  f.rbox(f.b.s, -pw - 0.01, v1, pw + 0.01, v1 + 0.058, Y0 + FLOOR_H * 0.95, 0.014, steel);
  clockFace(f, 0, v1 + 0.06, 0, 1, Y0 + FLOOR_H * 0.95 + 0.007, 0.016, c.lit > 0);
  for (const u of [u0 + 0.14, 0]) {
    f.box(f.b.s, u, Y0 + H + 0.004, (v0 + v1) * 0.5, 0.12, 0.02, 0.1, steel);
    f.box(f.b.g, u, Y0 + H + 0.024, (v0 + v1) * 0.5, 0.09, 0.008, 0.075, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
  }
  f.cyl(f.b.m, u1 - 0.14, Y0 + H, v0 + 0.14, 0.01, 0.05, steel, 6);
  f.dome(f.b.m, u1 - 0.14, Y0 + H + 0.05, v0 + 0.14, 0.06, shade(steel, 1.15), 10, 3, 0.4);
  detail(f, () => lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0));
}

/** 30. Car Silo Tower: twin glass-and-steel silos of stacked display cars beside a glass lobby cube (after Autostadt's Car Towers, Wolfsburg). */
function buildCarSiloTower(lot: Lot): void {
  const c = mk(lot, 467);
  const { f, hu, hv } = c;
  site(c, '#a8abae');
  const steel = c.k('#98a4b0'), slab = c.k('#e2e6ea');
  const R = Math.min(0.16, hu * 0.24), floors = 7, fh = 0.075;
  const cars = [c.k('#d94a3a'), c.k('#e8e6e0'), c.k('#2f4a7a'), c.k('#3a3d42'), c.k('#e8b83a'), c.k('#6b7a8a')];
  for (const [si, su] of [-hu * 0.46, hu * 0.46].entries()) {
    const sv = -hv * 0.3;
    for (let i = 0; i <= floors; i++) f.cyl(f.b.s, su, Y0 + i * fh, sv, R, 0.01, slab, 16, R, shade(slab, 1.04));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      f.cyl(f.b.m, su + Math.cos(a) * R, Y0 + 0.01, sv + Math.sin(a) * R, 0.004, floors * fh, steel, 4);
    }
    for (let i = 0; i < floors; i++) {
      const col = stratifiedPick(cars, lot.tx + i, lot.ty + si, 3562);
      f.box(f.b.m, su, Y0 + i * fh + 0.012, sv, 0.07, 0.024, 0.04, col);
    }
    const topY = Y0 + floors * fh + 0.01;
    f.cyl(f.b.g, su, topY, sv, R, 0.01, glz(c, '#8ab4c6'), 16, R, undefined, winE(c));
    glow(c, su, topY + 0.012, sv, 0.02, 0.012, 0.02, '#aee6ff');
  }
  const lu0 = -hu * 0.3, lu1 = hu * 0.3, lv0 = hv * 0.18, lv1 = hv * 0.64;
  const top = glassBlock(c, lu0, lv0, lu1, lv1, Y0, 2, { glass: glz(c, '#7eaec4'), core: c.k('#46586a'), slab, roof: slab, bayW: 0.16 });
  parapet(f, lu0, lv0, lu1, lv1, top, 0.018, 0.012, slab);
  f.box(f.b.g, 0, top + 0.004, (lv0 + lv1) / 2, (lu1 - lu0) * 0.5, 0.014, (lv1 - lv0) * 0.4, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
  columns(c, [lu0 + 0.04, lu1 - 0.04], lv1 + 0.04, Y0, FLOOR_H * 1.0, 0.009, slab, 8);
  f.rbox(f.b.s, lu0 + 0.02, lv1, lu1 - 0.02, lv1 + 0.052, Y0 + FLOOR_H * 1.0, 0.012, slab);
  clockFace(f, 0, lv1 + 0.054, 0, 1, Y0 + FLOOR_H * 1.0 + 0.006, 0.015, c.lit > 0);
  f.rbox(f.b.m, -hu * 0.46 - 0.012, -hv * 0.3, -hu * 0.46 + 0.012, lv0 + 0.01, Y0 + 0.06, 0.012, steel);
  neon(c, 0, lv1 + 0.006, 0, 1, -0.07, 0.07, top - 0.05, top - 0.03, '#9be0ff', 1.4, 0.008);
  detail(f, () => lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0));
}

/** 31. Green-Terrace Department Store: four stepped glass tiers whose roofs are planted gardens framed by bright parapets. */
function buildGreenTerraceStore(lot: Lot): void {
  const c = mk(lot, 479);
  const { f, hu, hv } = c;
  site(c, '#b8bab4');
  const white = c.k('#f4f6f2'), timber = c.k('#b88a5a'), core = c.k('#566a60');
  let y = Y0;
  let u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.46;
  const tiers = 4;
  for (let t = 0; t < tiers; t++) {
    const top = glassBlock(c, u0, v0, u1, v1, y, 1 + (t === 0 ? 1 : 0), { glass: glz(c, '#6fa0a4'), core, slab: white, roof: c.k('#6a9a4a'), bayW: 0.13, fh: FLOOR_H * 1.1 });
    const nu = u1 - u0 > 0.5 ? 0.12 : 0.06;
    const nv = 0.1;
    // planted roof framed by a bright parapet (sits just above the cap slab)
    parapet(f, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, top, 0.016, 0.012, white);
    f.rbox(f.b.s, u0 + 0.014, v0 + 0.014, u1 - 0.014, v1 - 0.014, top - 0.002, 0.006, c.k('#5f9a46'));
    if (t < tiers - 1) detail(f, () => {
      for (const [i, u] of spread(u0 + 0.04, u1 - 0.04, Math.max(2, Math.round((u1 - u0) / 0.2))).entries()) f.tree(u, v1 - 0.05, 0.5, 0.05 + (i % 2) * 0.02, false, top);
    });
    if (t === 0) for (const u of line(u0 + 0.02, u1 - 0.02, 8)) f.box(f.b.s, u, Y0 + 0.02, v1 + 0.016, 0.008, FLOOR_H * 2.0, 0.012, timber);
    if (t === tiers - 1) {
      f.box(f.b.s, 0, top + 0.004, (v0 + v1) / 2, (u1 - u0) * 0.42, 0.022, (v1 - v0) * 0.36, white);
      f.box(f.b.g, 0, top + 0.026, (v0 + v1) / 2, (u1 - u0) * 0.34, 0.01, (v1 - v0) * 0.28, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
    }
    y = top + 0.006;
    u0 += nu;
    u1 -= nu;
    v0 += nv * 0.0;
    v1 -= nv;
  }
  // ground-floor column portico, recessed entrance bay & fascia clock medallion
  const entW = Math.min(0.18, hu * 0.3);
  columns(c, line(-entW * 0.8, entW * 0.8, 4), hv * 0.46 + 0.052, Y0, FLOOR_H * 1.15, 0.009, white, 8);
  f.rbox(f.b.s, -entW - 0.01, hv * 0.46, entW + 0.01, hv * 0.46 + 0.064, Y0 + FLOOR_H * 1.15, 0.014, white);
  clockFace(f, 0, hv * 0.46 + 0.065, 0, 1, Y0 + FLOOR_H * 1.15 + 0.007, 0.016, c.lit > 0);
  detail(f, () => lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0));
}

/** 32. Digital Bank Pavilion: a dark glass cube cantilevered over a transparent lobby, ringed by an LED ticker, under a solar canopy and beside a reflecting pool. */
function buildDigitalBankPavilion(lot: Lot): void {
  const c = mk(lot, 487);
  const { f, hu, hv } = c;
  site(c, '#b4b8bc');
  const steel = c.k('#8a96a2'), white = c.k('#e8ecee');
  const u0 = -hu * 0.76, u1 = hu * 0.76, v0 = -hv * 0.7, v1 = hv * 0.3;
  const gH = FLOOR_H * 1.2;
  f.rbox(f.b.s, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, Y0, gH, c.k('#5a6a78'), { top: white });
  glazing(c, 0, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, Y0 + 0.012, Y0 + gH - 0.01, 4, glz(c, '#92bccc'), 0.02, 0.004);
  glazing(c, 1, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, Y0 + 0.012, Y0 + gH - 0.01, 3, glz(c, '#92bccc'), 0.02, 0.004);
  glazing(c, 3, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, Y0 + 0.012, Y0 + gH - 0.01, 3, glz(c, '#92bccc'), 0.02, 0.004);
  const top = glassBlock(c, u0, v0, u1, v1 + 0.06, Y0 + gH + 0.004, 3, { glass: glz(c, '#6f9bb2'), core: c.k('#46586a'), slab: c.k('#a8b4be'), roof: white, bayW: 0.15 });
  // bright signage band across the cube and a lit blade fin
  f.rbox(f.b.s, u0 + 0.02, v1 + 0.062, u1 - 0.02, v1 + 0.078, top - 0.05, 0.036, c.k('#2f3a44'));
  neon(c, 0, v1 + 0.078, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, top - 0.04, top - 0.02, '#7af0b8', 2.75, 0.004);
  neon(c, 0, v1 + 0.066, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + gH + FLOOR_H * 1.05, Y0 + gH + FLOOR_H * 1.15, '#7af0b8', 2.7, 0.01);
  for (const u of [u0 + 0.04, u1 - 0.04]) f.cyl(f.b.m, u, Y0, v1 + 0.04, 0.008, gH + 0.004, steel, 6);
  // light solar canopy: white frame, dark PV strips, bright parapet
  parapet(f, u0, v0, u1, v1 + 0.06, top, 0.016, 0.014, white);
  const cy = top + 0.05;
  f.rbox(f.b.s, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.02, cy, 0.008, white, { top: shade(white, 0.96) });
  const npv = 5;
  for (let i = 0; i < npv; i++) {
    const a = u0 + 0.08 + (i / npv) * (u1 - u0 - 0.16);
    f.flat(f.b.s, a, v0 + 0.08, a + (u1 - u0 - 0.16) / npv - 0.012, v1 - 0.04, cy + 0.012, c.k('#3a5a88'));
  }
  for (const u of [u0 + 0.1, u1 - 0.1]) for (const v of [v0 + 0.1, v1 - 0.06]) f.cyl(f.b.m, u, top + 0.004, v, 0.005, 0.046, steel, 4);
  f.rbox(f.b.s, -hu * 0.7, hv * 0.52, hu * 0.7, hv * 0.8, Y0, 0.004, shade(white, 0.9), { top: c.k('#5ab0cc') });
  glow(c, 0, Y0 + 0.006, hv * 0.52, hu * 1.2, 0.004, 0.006, '#9be8ff', 2.6);
  detail(f, () => lampPost(f, hu * 0.7, hv * 0.4, Y0, 0.1, c.lit > 0));
}

/** 33. Twin Banking Tower: a tall and a shorter glass slab joined by a skybridge over a shared podium hall. */
function buildTwinBankTower(lot: Lot): void {
  const c = mk(lot, 491);
  const { f, hu, hv } = c;
  site(c, '#b0b3b4');
  const slab = c.k('#dce0e4'), steel = c.k('#7e8c98');
  const pTop = glassBlock(c, -hu * 0.82, -hv * 0.8, hu * 0.82, hv * 0.4, Y0, 2, { glass: glz(c, '#6a98ae'), core: c.k('#4a5c6a'), slab, roof: slab, bayW: 0.14 });
  f.rbox(f.b.s, -hu * 0.78, -hv * 0.76, hu * 0.78, hv * 0.36, pTop, 0.008, c.k('#6a9a4a'), { top: c.k('#6fa650') });
  // classical/modern column portico, recessed entrance bay & podium clock medallion
  const pw = Math.min(0.2, hu * 0.34);
  columns(c, line(-pw * 0.82, pw * 0.82, 4), hv * 0.4 + 0.052, Y0, FLOOR_H * 1.2, 0.011, slab, 8);
  f.rbox(f.b.s, -pw - 0.012, hv * 0.4, pw + 0.012, hv * 0.4 + 0.066, Y0 + FLOOR_H * 1.2, 0.016, slab);
  f.gable(f.b.s, 0, Y0 + FLOOR_H * 1.2 + 0.016, hv * 0.4 + 0.032, pw * 2.1, 0.064, 0.04, slab, false, 0.004);
  clockFace(f, 0, hv * 0.4 + 0.066, 0, 1, Y0 + FLOOR_H * 1.2 + 0.032, 0.018, c.lit > 0);
  f.face(f.b.g, 0, hv * 0.4, 0, 1, -pw * 0.48, pw * 0.48, Y0 + 0.012, Y0 + FLOOR_H * 1.1, glz(c, '#5f8ea6'), winE(c), 0.005);
  const tw = hu * 0.34;
  const tallTop = glassBlock(c, -hu * 0.7, -hv * 0.62, -hu * 0.7 + tw, -hv * 0.62 + hv * 0.5, pTop, 7, { glass: glz(c, '#5a88a2'), core: c.k('#41546a'), slab, roof: slab, bayW: 0.1, e: 0.2 });
  const shortTop = glassBlock(c, hu * 0.7 - tw, -hv * 0.62, hu * 0.7, -hv * 0.62 + hv * 0.5, pTop, 4, { glass: glz(c, '#6a98ae'), core: c.k('#46586a'), slab, roof: slab, bayW: 0.1, e: 0.2 });
  parapet(f, -hu * 0.7, -hv * 0.62, -hu * 0.7 + tw, -hv * 0.62 + hv * 0.5, tallTop, 0.018, 0.012, slab);
  parapet(f, hu * 0.7 - tw, -hv * 0.62, hu * 0.7, -hv * 0.62 + hv * 0.5, shortTop, 0.018, 0.012, slab);
  f.box(f.b.g, hu * 0.7 - tw / 2, shortTop + 0.03, -hv * 0.62 + hv * 0.25, tw * 0.5, 0.01, hv * 0.24, glz(c, '#8ab4c6'), { e: winE(c, 0.14) });
  const by = pTop + FLOOR_H * 3.2;
  f.rbox(f.b.s, -hu * 0.7 + tw - 0.02, -hv * 0.5, hu * 0.7 - tw + 0.02, -hv * 0.5 + 0.06, by, 0.04, slab);
  f.rbox(f.b.g, -hu * 0.7 + tw - 0.01, -hv * 0.5 + 0.008, hu * 0.7 - tw + 0.01, -hv * 0.5 + 0.052, by + 0.008, 0.024, glz(c, '#8ab4c6'), { e: winE(c) });
  f.cyl(f.b.m, -hu * 0.7 + tw / 2, tallTop, -hv * 0.62 + hv * 0.25, 0.006, 0.12, steel, 4, 0.002);
  glow(c, -hu * 0.7 + tw / 2, tallTop + 0.12, -hv * 0.62 + hv * 0.25, 0.012, 0.014, 0.012, '#ffd8a0');
  f.rbox(f.b.s, hu * 0.7 - tw + 0.03, -hv * 0.62 + 0.03, hu * 0.7 - 0.03, -hv * 0.62 + hv * 0.5 - 0.03, shortTop, 0.03, steel);
  neon(c, 0, hv * 0.4 + 0.006, 0, 1, -0.1, 0.1, Y0 + 0.02, Y0 + 0.05, '#ffe2a0', 2.7, 0.01);
  detail(f, () => {
    lampPost(f, -hu * 0.45, hv * 0.8, Y0, 0.1, c.lit > 0);
    lampPost(f, hu * 0.45, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 34. Glass Pyramid Atrium Store: a mansard-roofed stone wing with a glass pyramid and corner pyramids rising from a reflecting basin (after the Louvre Pyramid, Paris, I. M. Pei, 1989). */
function buildPyramidAtriumStore(lot: Lot): void {
  const c = mk(lot, 499);
  const { f, hu, hv } = c;
  site(c, '#c4c0b4');
  const stone = c.k('#e2d8c0'), trim = c.k('#f2ead6'), zinc = c.k('#6e7a86'), steel = c.k('#8794a0');
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = -hv * 0.1;
  const top = blk(c, u0, v0, u1, v1, Y0, 3, stone, trim, { shop: true, cornice: true, parapet: false, bayW: 0.14, wFrac: 0.6, entrance: false, awning: c.k('#3a5a7a') });
  // classical column portico, stone pediment, clock medallion & rooftop skylights on the mansard wing
  const pw = Math.min(0.18, hu * 0.32);
  columns(c, line(-pw * 0.8, pw * 0.8, 4), v1 + 0.05, Y0, FLOOR_H * 1.25, 0.011, trim, 8);
  f.rbox(f.b.s, -pw - 0.012, v1, pw + 0.012, v1 + 0.064, Y0 + FLOOR_H * 1.25, 0.016, trim);
  f.gable(f.b.s, 0, Y0 + FLOOR_H * 1.25 + 0.016, v1 + 0.032, pw * 2.08, 0.064, 0.04, trim, false, 0.004);
  clockFace(f, 0, v1 + 0.065, 0, 1, Y0 + FLOOR_H * 1.25 + 0.034, 0.018, c.lit > 0);
  const mTop = mansard(f, u0, v0, u1, v1, top, 0.08, zinc, c.lit, c.seed);
  for (const su of [-hu * 0.4, hu * 0.4]) {
    f.box(f.b.s, su, mTop, (v0 + v1) / 2, 0.1, 0.018, 0.08, trim);
    f.box(f.b.g, su, mTop + 0.018, (v0 + v1) / 2, 0.08, 0.008, 0.06, glz(c, '#8cc0d4'), { e: winE(c, 0.14) });
  }
  // reflecting basin and pyramids
  const bu0 = -hu * 0.6, bu1 = hu * 0.6, bv0 = v1 + 0.08, bv1 = hv * 0.78;
  f.rbox(f.b.s, bu0, bv0, bu1, bv1, Y0, 0.012, trim, { top: c.k('#4fa0bc') });
  const g = glz(c, '#8cc0d4'), e = winE(c);
  const pyr = (u: number, v: number, r: number, h: number): void => {
    const y = Y0 + 0.012;
    f.tri(f.b.g, [u - r, y, v + r], [u + r, y, v + r], [u, y + h, v], g, e);
    f.tri(f.b.g, [u + r, y, v - r], [u - r, y, v - r], [u, y + h, v], g, e);
    f.tri(f.b.g, [u + r, y, v + r], [u + r, y, v - r], [u, y + h, v], g, e);
    f.tri(f.b.g, [u - r, y, v - r], [u - r, y, v + r], [u, y + h, v], g, e);
    for (const [a, b] of [[-r, r], [r, r], [r, -r], [-r, -r]]) emitStrut(f, f.b.m, [u + a, y, v + b], [u, y + h, v], 0.0025, steel);
  };
  const cv = (bv0 + bv1) / 2;
  const R = Math.min((bu1 - bu0) * 0.2, (bv1 - bv0) * 0.34);
  pyr(0, cv, R, R * 1.0);
  for (const s of [-1, 1]) pyr(s * (bu1 - bu0) * 0.38, cv, R * 0.38, R * 0.4);
  glow(c, 0, Y0 + 0.012 + R, cv, 0.012, 0.012, 0.012, '#ffffff');
  detail(f, () => {
    for (const s of [-1, 1]) lampPost(f, s * hu * 0.78, hv * 0.8, Y0, 0.1, c.lit > 0);
  });
}

/** 35. Heritage Bank with Glass Cube: an Edwardian stone banking hall with Roman arches that carries a cantilevered modern glass cube on its roof. */
function buildHeritageCubeBank(lot: Lot): void {
  const c = mk(lot, 503);
  const { f, hu, hv } = c;
  site(c, '#b8b1a0');
  const stone = c.k('#d8cdb0'), trim = c.k('#efe6ce');
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.8, v1 = hv * 0.44;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, stone, trim, { cornice: true, parapet: true, piers: true, bayW: 0.16, wFrac: 0.5, entrance: false });
  for (const u of spread(u0 + 0.05, u1 - 0.05, Math.max(3, Math.round((u1 - u0) / 0.24)))) {
    archFace(f, f.b.g, u, v1, 0, 1, 0, 0.034, Y0 + 0.03, Y0 + FLOOR_H * 1.2, glz(c, '#4c6070'), winE(c), 0.008, 6);
  }
  const cu1 = u1 + 0.0, cu0 = -hu * 0.1;
  const cTop = glassBlock(c, cu0, -hv * 0.5, cu1, v1 + 0.12, top + 0.016, 2, { glass: glz(c, '#4a86aa'), core: c.k('#2f4a62'), slab: c.k('#2c3640'), roof: c.k('#2c3640'), bayW: 0.14 });
  const pu = cu0 + 0.03;
  f.cyl(f.b.m, pu, top, v1 + 0.1, 0.008, 0.016 + 0.0, c.k('#8794a0'), 6);
  neon(c, (cu0 + cu1) / 2, v1 + 0.126, 0, 1, -0.08, 0.08, top + 0.03, top + 0.044, '#aee6ff', 2.7, 0.004);
  glow(c, -hu * 0.2, Y0 + 0.12, v1 + 0.014, 0.014, 0.034, 0.014, '#ffd48a');
  void cTop;
  detail(f, () => lampPost(f, hu * 0.6, hv * 0.8, Y0, 0.1, c.lit > 0));
}

// ============================================================================================================
// Registry
// ============================================================================================================

/** Forecourt props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  greekTempleBank: 'urn lamp bench topiary',
  renaissancePalazzoBank: 'lamp topiary bench bollards',
  moorishArchBank: 'urn planter bench',
  egyptianRevivalBank: 'urn lamp bench',
  clockTowerSavingsBank: 'bench lamp planter bike',
  domedBazaarHall: 'produce crates urn cart',
  coveredGlassPassage: 'cafe planter bench sign',
  castIronGlassStore: 'lamp planter sign bench',
  antiqueArcadeRow: 'sign crates bench pots',
  bicycleShopWorkshop: 'bike rack crates sign',
  artNouveauDeptStore: 'lamp planter cafe sign',
  streamlineModerneStore: 'lamp planter bench sign',
  giltZigguratBank: 'lamp topiary bollards',
  vaultDoorBank: 'bollards planter lamp bench',
  pianoKeyShowroom: 'planter lamp bench bike',
  toyClockStore: 'bench sign bike planter',
  neoclassicalMint: 'bollards lamp urn',
  rollingLadderBookshop: 'bench cafe sign bike',
  glassCubeDealership: 'bollards planter sign lamp',
  driveUpCreditUnion: 'planter bollards sign vending',
  windowlessModernistStore: 'planter bench rack bollards',
  neonFiveAndDime: 'vending bench sign bins',
  brutalistConcreteBank: 'bollards planter bench lamp rack',
  glassAtriumBankHall: 'planter bench bollards lamp',
  skylightMall: 'planter bench rack sign',
  designerFlagshipFolds: 'planter bench lamp bollards',
  popUpContainerMall: 'cafe pallets planter bike sign',
  tensileSailGallery: 'planter bench cafe',
  videoWallShowroom: 'bollards planter bench sign',
  carSiloTower: 'bollards sign lamp bins',
  greenTerraceStore: 'rack planter bench cafe',
  digitalBankPavilion: 'planter rack bench vending',
  twinBankingTower: 'bollards planter bench lamp',
  glassPyramidAtriumStore: 'planter bench cafe rack',
  heritageGlassCubeBank: 'bench lamp planter bollards',
};

export const COM_RETAIL_BANKS_CATALOG: readonly ComIndVariantEntry[] = dressed<ComIndVariantEntry>([
  { name: 'greekTempleBank', label: 'Greek Temple Bank', style: 'Doric Peripteral Temple', fn: buildGreekTempleBank, structures: ['bank'], minEra: 1 },
  { name: 'renaissancePalazzoBank', label: 'Renaissance Palazzo Bank', style: 'Florentine Palazzo', fn: buildPalazzoBank, structures: ['bank', 'emporium'], minEra: 1 },
  { name: 'moorishArchBank', label: 'Moorish Horseshoe-Arch Bank', style: 'Moorish Revival', fn: buildMoorishBank, structures: ['bank'], minEra: 1 },
  { name: 'egyptianRevivalBank', label: 'Egyptian Revival Bank', style: 'Egyptian Revival Pylon', fn: buildEgyptianBank, structures: ['bank'], minEra: 1 },
  { name: 'clockTowerSavingsBank', label: 'Clock-Tower Savings Bank', style: 'Victorian Brick Clock Tower', fn: buildClockTowerBank, structures: ['bank'], minEra: 1 },
  { name: 'domedBazaarHall', label: 'Domed Bazaar Hall', style: 'Domed Covered Bazaar', fn: buildBazaarDomeHall, structures: ['emporium'], minEra: 1 },
  { name: 'coveredGlassPassage', label: 'Covered Glass-Roof Passage', style: 'Victorian Shopping Passage', fn: buildCoveredGlassPassage, structures: ['boutique_arcade', 'emporium'], minEra: 2 },
  { name: 'castIronGlassStore', label: 'Cast-Iron & Glass Store', style: 'Cast-Iron Department Store', fn: buildIronGlassStore, structures: ['department_store', 'emporium'], minEra: 2 },
  { name: 'antiqueArcadeRow', label: 'Antique Arcade Row', style: 'Gabled Shop Row', fn: buildAntiqueArcadeRow, structures: ['boutique_arcade', 'emporium'], minEra: 2 },
  { name: 'bicycleShopWorkshop', label: 'Bicycle Shop & Workshop', style: 'Brick Cycle Shop', fn: buildBicycleShop, structures: ['showroom'], minEra: 2 },
  { name: 'artNouveauDeptStore', label: 'Art Nouveau Department Store', style: 'Art Nouveau Rotunda Store', fn: buildArtNouveauStore, structures: ['department_store'], minEra: 3 },
  { name: 'streamlineModerneStore', label: 'Streamline Moderne Store', style: 'Streamline Moderne', fn: buildStreamlineStore, structures: ['department_store', 'emporium'], minEra: 3 },
  { name: 'giltZigguratBank', label: 'Gilt Ziggurat Bank', style: 'Art Deco Setback Tower', fn: buildGiltZigguratBank, structures: ['bank'], minEra: 3 },
  { name: 'vaultDoorBank', label: 'Vault-Door Bank', style: 'Granite Strongroom', fn: buildVaultDoorBank, structures: ['bank'], minEra: 3 },
  { name: 'pianoKeyShowroom', label: 'Piano Showroom', style: 'Keyboard-Parapet Showroom', fn: buildPianoShowroom, structures: ['showroom', 'boutique_arcade'], minEra: 3 },
  { name: 'toyClockStore', label: 'Toy Store with Giant Clock', style: 'Toy-Brick Clock Tower', fn: buildToyClockStore, structures: ['emporium', 'boutique_arcade'], minEra: 3 },
  { name: 'neoclassicalMint', label: 'Neoclassical Mint', style: 'Neoclassical Pavilion Wings', fn: buildMintBuilding, structures: ['bank'], minEra: 3 },
  { name: 'rollingLadderBookshop', label: 'Rolling-Ladder Bookshop', style: 'Mansard Library Bookshop', fn: buildLadderBookshop, structures: ['emporium', 'boutique_arcade'], minEra: 3 },
  { name: 'glassCubeDealership', label: 'Glass-Cube Car Dealership', style: 'Mid-Century Glass Pavilion', fn: buildGlassCubeDealership, structures: ['showroom'], minEra: 3 },
  { name: 'driveUpCreditUnion', label: 'Drive-Up Credit Union', style: 'Mid-Century Drive-Through Branch', fn: buildDriveUpCreditUnion, structures: ['bank'], minEra: 3 },
  { name: 'windowlessModernistStore', label: 'Windowless Modernist Store', style: 'Precast Fin Slab', fn: buildWindowlessStore, structures: ['department_store', 'showroom'], minEra: 3 },
  { name: 'neonFiveAndDime', label: 'Neon Five-and-Dime', style: 'Corner Variety Store', fn: buildNeonFiveAndDime, structures: ['emporium', 'boutique_arcade'], minEra: 3 },
  { name: 'brutalistConcreteBank', label: 'Brutalist Concrete Bank', style: 'Brutalist Cantilever', fn: buildBrutalistBank, structures: ['bank'], minEra: 4 },
  { name: 'glassAtriumBankHall', label: 'Glass Atrium Bank', style: 'Braced Glass Trading Hall', fn: buildGlassAtriumBank, structures: ['bank'], minEra: 4 },
  { name: 'skylightMall', label: 'Skylight Mall', style: 'Pyramid-Skylight Shopping Mall', fn: buildSkylightMall, structures: ['department_store', 'emporium'], minEra: 4 },
  { name: 'designerFlagshipFolds', label: 'Designer Flagship with Facade Lights', style: 'Folded LED Facade', fn: buildDesignerFlagship, structures: ['boutique_arcade', 'department_store', 'showroom'], minEra: 5 },
  { name: 'popUpContainerMall', label: 'Pop-Up Container Mall', style: 'Shipping-Container Market', fn: buildContainerMall, structures: ['boutique_arcade', 'emporium', 'showroom'], minEra: 4 },
  { name: 'tensileSailGallery', label: 'Tensile-Sail Shopping Gallery', style: 'Sail-Canopy Gallery', fn: buildSailGallery, structures: ['boutique_arcade', 'showroom'], minEra: 4 },
  { name: 'videoWallShowroom', label: 'Video-Wall Electronics Showroom', style: 'LED Screen Box', fn: buildVideoWallShowroom, structures: ['showroom'], minEra: 4 },
  { name: 'carSiloTower', label: 'Car Silo Tower Showroom', style: 'Glass Car Towers', fn: buildCarSiloTower, structures: ['showroom'], minEra: 5 },
  { name: 'greenTerraceStore', label: 'Green-Terrace Department Store', style: 'Planted Stepped Terraces', fn: buildGreenTerraceStore, structures: ['department_store'], minEra: 5 },
  { name: 'digitalBankPavilion', label: 'Digital Bank Pavilion', style: 'Cantilevered Glass Cube', fn: buildDigitalBankPavilion, structures: ['bank'], minEra: 5 },
  { name: 'twinBankingTower', label: 'Twin Banking Tower', style: 'Skybridge Twin Slabs', fn: buildTwinBankTower, structures: ['bank'], minEra: 5 },
  { name: 'glassPyramidAtriumStore', label: 'Glass Pyramid Atrium Store', style: 'Pyramid Forecourt Store (after the Louvre)', fn: buildPyramidAtriumStore, structures: ['department_store', 'emporium'], minEra: 5 },
  { name: 'heritageGlassCubeBank', label: 'Heritage Bank with Glass Cube', style: 'Stone Hall with Rooftop Cube', fn: buildHeritageCubeBank, structures: ['bank'], minEra: 4 },
], YARDS);
