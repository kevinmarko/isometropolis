/**
 * 40 more industrial works (second catalog wave): craft guild works, kilns, mills, drop depots, hangar sheds, car
 * towers, ring fabs and recycling-era craft yards, for every industry and logistics structure.
 * Registered via this file's INDUSTRY2_CATALOG array (salt band 5700-5799; all randomness comes from lot.r inside
 * that band). No smoke is modelled: chimneys are geometry only. Industrial lights are steady accents (e >= 2.5) or
 * window bands (office schedule, glass band 0.19). Nothing is emissive on an unpowered or boarded lot.
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  FLOOR_H,
  car,
  clockFace,
  container,
  detail,
  fence,
  lampPost,
  pad,
  rowYs,
  weatherCol,
  windowRows,
  type Frame,
  type Lot,
  type WinOpts,
} from '../kit.ts';
import { crateStack, doorTrim, drums, rail, wallKit, winTrim } from './civicTrim.ts';
import { lorry, propBarrel, propBollards, propCart, propForklift, propLadder, propPallet, propVent } from '../industrial.ts';
import { COOL_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import { roofEdge, signBoard, stripes } from '../civicKit.ts';
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';

const Y0 = 0.008;

interface C {
  lot: Lot;
  f: Frame;
  hu: number;
  hv: number;
  boarded: boolean;
  lit: number;
  on: boolean;
  /** Per-lot height scale (1.0 on a 1x1, ~1.3 on a 3x3) so stacks and towers keep their proportions. */
  k: number;
  seed: number;
  col: (hex: string) => RGB;
}

function mk(lot: Lot, salt: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit,
    on: lit > 0,
    k: 0.85 + 0.3 * lot.hu,
    seed: lot.tx * 131 + lot.ty * 57 + Math.floor(lot.r(salt) * 89),
    col: (hex: string) => weatherCol(lot, rgb(hex)),
  };
}

/** Paved or earth yard slab under the whole works (top at Y0). */
function ground(c: C, hex: string): void {
  pad(c.f, -c.hu + 0.025, -c.hv + 0.025, c.hu - 0.025, c.hv - 0.025, c.col(hex), 0, Y0);
}

/** Flat ground marking or water sheet `lift` above the yard. */
function mat(c: C, u0: number, v0: number, u1: number, v1: number, hex: string, lift = 0.0025): void {
  c.f.flat(c.f.b.s, u0, v0, u1, v1, Y0 + lift, c.col(hex));
}

/** Solid block with a top colour. */
function block(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, wall: string, top: string): void {
  c.f.rbox(c.f.b.s, u0, v0, u1, v1, y, h, c.col(wall), { top: c.col(top) });
  if (y < 0.05 && h >= 0.09 && u1 - u0 >= 0.16 && v1 - v0 >= 0.12) {
    wallKit(c.f, u0, v0, u1, v1, y, y + h, { pipe: c.col('#6d7379'), trim: c.col('#dbd3bf'), door: c.col('#4f5a62'), hu: c.hu, hv: c.hv });
  }
}

/** Steady lamp / furnace / indicator accent (e >= 2.5); a dull housing when the lot is dark. */
function glow(c: C, u: number, y: number, v: number, su: number, sy: number, sv: number, hex: string, e = 2.85): void {
  if (c.on) c.f.box(c.f.b.e, u, y, v, su, sy, sv, rgb(hex), { e });
  else c.f.box(c.f.b.s, u, y, v, su, sy, sv, c.col('#6f6962'));
}

/** Daytime-reflective glass pane (lit and unlit both go to the glass batch; night glow is the shader's job). */
function glass(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, hex = '#6f9bb8', off = 0.004): void {
  const g = dayGlassTint(rgb(hex), COOL_LIT, c.on, 0.15);
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, g, c.on ? 0.19 : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off, c.col('#dbd3bf'), { ext: 0.003 });
}

/** Window rows on the chosen sides of a block (office schedule, so never above e 0.228). */
function wins(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, sides: number[], o: WinOpts = {}, fh = FLOOR_H): void {
  const ys = rowYs(y, floors, fh, 0.03);
  const stone = c.col('#dbd3bf');
  for (const s of sides) windowRows(c.f, u0, v0, u1, v1, s, ys, c.seed + s * 7, { office: true, lit: c.lit, winH: fh * 0.55, sill: stone, lintel: stone, mullion: stone, ...o });
}

/** Round-headed opening on the wall plane through (cu, cv) with outward normal (nu, nv). `lamp` makes it glow. */
function arch(c: C, cu: number, cv: number, nu: number, nv: number, w: number, y: number, h: number, hex: string, off = 0.004, lamp = false): void {
  const f = c.f, r = w / 2, tu = nv, tv = -nu, bu = cu + nu * off, bv = cv + nv * off;
  const glows = lamp && c.on;
  const bat = glows ? f.b.e : f.b.s;
  const col = glows ? rgb(hex) : c.col(lamp ? '#4c4640' : hex);
  const e = glows ? 2.8 : 0;
  const p = (t: number, yy: number): V3 => [bu + tu * t, yy, bv + tv * t];
  f.tri(bat, p(-r, y), p(r, y), p(r, y + h), col, e);
  f.tri(bat, p(-r, y), p(r, y + h), p(-r, y + h), col, e);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI, b = ((i + 1) / 6) * Math.PI;
    f.tri(bat, p(0, y + h), p(Math.cos(a) * r, y + h + Math.sin(a) * r), p(Math.cos(b) * r, y + h + Math.sin(b) * r), col, e);
  }
}

/** Plain rectangular door proud of a wall. */
function door(c: C, cu: number, cv: number, nu: number, nv: number, w: number, y: number, h: number, hex = '#5a4a3c', off = 0.006): void {
  c.f.face(c.f.b.s, cu, cv, nu, nv, -w / 2, w / 2, y, y + h, c.col(hex), 0, off);
  doorTrim(c.f, cu, cv, nu, nv, w / 2, y, y + h, off, { trim: c.col('#dbd3bf'), leaf: c.col(hex), hood: h < 0.09 ? c.col('#7c848c') : undefined, reach: 0.02 });
}

/** Round drum or tapered tower section. */
function drum(c: C, u: number, y: number, v: number, r: number, h: number, wall: string, top = wall, seg = 12, topR = r): void {
  c.f.cyl(c.f.b.s, u, y, v, r, h, c.col(wall), seg, topR, c.col(top));
}

/** Glazed panes round a drum of radius r with `seg` sides (matching `drum`), on every `step`-th side. */
function drumPanes(c: C, u: number, v: number, r: number, y0: number, y1: number, seg: number, hex = '#6f9bb8', step = 1): void {
  const ap = r * Math.cos(Math.PI / seg), hw = r * Math.sin(Math.PI / seg) * 0.74;
  for (let i = 0; i < seg; i += step) {
    const a = ((i + 0.5) / seg) * Math.PI * 2;
    glass(c, u + Math.cos(a) * ap, v + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -hw, hw, y0, y1, hex, 0.003);
  }
}

/** Square brick chimney in stepped tiers with a pale cap; returns the top height. */
function stack(c: C, u: number, v: number, y: number, h: number, w: number, hex: string, trim = '#d9d0bb'): number {
  const f = c.f, s = f.b.s;
  for (let i = 0; i < 3; i++) {
    const ww = w * (1 - i * 0.14);
    f.box(s, u, y + (h * i) / 3, v, ww, h / 3, ww, c.col(hex), { top: c.col(trim) });
  }
  f.box(s, u, y + h - 0.004, v, w * 0.72 + 0.022, 0.02, w * 0.72 + 0.022, c.col(trim), { top: c.col('#4a4f55') });
  return y + h + 0.016;
}

/** Round chimney: three straight tiers stepping in, pale collar at the top. */
function roundStack(c: C, u: number, v: number, y: number, h: number, r: number, hex: string, trim = '#d9d0bb'): void {
  for (let i = 0; i < 3; i++) drum(c, u, y + (h * i) / 3, v, r * (1 - i * 0.14), h / 3, hex, '#4a4f55', 10);
  drum(c, u, y + h - 0.028, v, r * 0.72 + 0.008, 0.018, trim, '#4a4f55', 10);
}

/** Strut between two points (frames, masts, braces, conveyors). */
function beam(c: C, a: V3, b: V3, hex: string, half = 0.006): void {
  emitStrut(c.f, c.f.b.s, a, b, half, c.col(hex));
}

/** Straight rail track: two rails, with ballast and sleepers near-only. */
function track(c: C, a0: number, a1: number, at: number, alongU: boolean, y = Y0): void {
  const f = c.f, steel = c.col('#8e99a4');
  for (const d of [-0.014, 0.014]) {
    if (alongU) f.rbox(f.b.m, a0, at + d - 0.003, a1, at + d + 0.003, y + 0.0035, 0.006, steel);
    else f.rbox(f.b.m, at + d - 0.003, a0, at + d + 0.003, a1, y + 0.0035, 0.006, steel);
  }
  detail(f, () => {
    const n = Math.max(2, Math.min(36, Math.floor((a1 - a0) / 0.05)));
    for (let i = 0; i <= n; i++) {
      const a = a0 + 0.006 + ((a1 - a0 - 0.012) * i) / n;
      if (alongU) f.rbox(f.b.s, a - 0.005, at - 0.024, a + 0.005, at + 0.024, y, 0.0028, c.col('#6c5a46'));
      else f.rbox(f.b.s, at - 0.024, a - 0.005, at + 0.024, a + 0.005, y, 0.0028, c.col('#6c5a46'));
    }
  });
}

/** Row of bales, sacks or heaps (near-only). */
function sacks(c: C, u: number, v: number, n: number, hex: string, y = Y0): void {
  detail(c.f, () => {
    for (let i = 0; i < n; i++) {
      const up = i >= Math.ceil(n * 0.6) ? 1 : 0;
      const slot = up ? i - Math.ceil(n * 0.6) + 0.5 : i;
      c.f.box(c.f.b.s, u + slot * 0.034, y + up * 0.022, v, 0.03, 0.022, 0.038, c.col(hex), { top: shade(c.col(hex), 1.1) });
    }
  });
}

/** Warm yard lamp on a mast; the mast stays in the far LOD. */
function flood(c: C, u: number, v: number, h = 0.2): void {
  const f = c.f;
  const cu = Math.max(-c.hu + 0.05, Math.min(c.hu - 0.05, u));
  const cv = Math.max(-c.hv + 0.05, Math.min(c.hv - 0.05, v));
  f.cyl(f.b.m, cu, Y0, cv, 0.007, h, c.col('#5a636c'), 6, 0.005);
  f.box(f.b.s, cu, Y0 + h, cv, 0.034, 0.012, 0.022, c.col('#5a636c'));
  glow(c, cu, Y0 + h - 0.008, cv, 0.028, 0.007, 0.018, '#fef08a', 2.75);
}

/** Annular sector building: outer and inner walls, a roof sloping from yIn (inner edge) to yOut, and end walls. */
function annulus(c: C, cu: number, cv: number, r0: number, r1: number, from: number, to: number, seg: number, y: number, yIn: number, yOut: number, wall: string, roof: string): void {
  const f = c.f, s = f.b.s;
  const w = c.col(wall), rf = c.col(roof);
  const p = (a: number, r: number, yy: number): V3 => [cu + Math.cos(a) * r, yy, cv + Math.sin(a) * r];
  for (let i = 0; i < seg; i++) {
    const a0 = from + ((to - from) * i) / seg, a1 = from + ((to - from) * (i + 1)) / seg;
    f.quad(s, p(a1, r1, y), p(a0, r1, y), p(a0, r1, yOut), p(a1, r1, yOut), w);
    f.quad(s, p(a0, r0, y), p(a1, r0, y), p(a1, r0, yIn), p(a0, r0, yIn), shade(w, 0.92));
    f.quad(s, p(a0, r1, yOut), p(a0, r0, yIn), p(a1, r0, yIn), p(a1, r1, yOut), i % 2 ? shade(rf, 0.93) : rf);
  }
  if (to - from < Math.PI * 2 - 0.01) {
    f.quad(s, p(from, r1, y), p(from, r0, y), p(from, r0, yIn), p(from, r1, yOut), shade(w, 0.85));
    f.quad(s, p(to, r0, y), p(to, r1, y), p(to, r1, yOut), p(to, r0, yIn), shade(w, 0.85));
  }
}

/** Darker hex of a paint colour, for annexes and trim. */
function shadeHex(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const d = (x: number): string => Math.round(x * 0.86).toString(16).padStart(2, '0');
  return '#' + d(n >> 16) + d((n >> 8) & 255) + d(n & 255);
}

/** Horse or camel stand-in: body, neck, head and legs (near-only). */
function beast(c: C, u: number, v: number, dir: 1 | -1, hex: string, hump = false): void {
  detail(c.f, () => {
    const f = c.f, s = f.b.s, col = c.col(hex);
    f.box(s, u, Y0 + 0.022, v, 0.046, 0.022, 0.02, col);
    for (const du of [-0.016, 0.016]) f.box(s, u + du, Y0, v, 0.006, 0.022, 0.014, shade(col, 0.8));
    f.box(s, u + dir * 0.026, Y0 + 0.034, v, 0.011, 0.028, 0.012, col);
    f.box(s, u + dir * 0.036, Y0 + 0.052, v, 0.022, 0.012, 0.015, shade(col, 0.9));
    if (hump) f.box(s, u - dir * 0.004, Y0 + 0.044, v, 0.02, 0.014, 0.016, shade(col, 1.1));
  });
}

/* ============================================================================================ */
/* AGE I (minEra 1): guild works, kilns and mills                                               */
/* ============================================================================================ */

/** Village smithy and wheelwright's yard: hooded forge chimney, open forge lean-to and a timber wheel shop. */
function buildSmithyWheelwright(lot: Lot): void {
  const c = mk(lot, 5701);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#968b76');
  const h = FLOOR_H * 1.35;
  block(c, -hu * 0.86, -hv * 0.82, -hu * 0.08, -hv * 0.2, Y0, h, '#b9ae96', '#8f8a80');
  f.gable(s, -hu * 0.47, Y0 + h, -hv * 0.51, hu * 0.78, hv * 0.62, 0.09 * k, c.col('#6f7a86'), true, 0.012);
  wins(c, -hu * 0.86, -hv * 0.82, -hu * 0.08, -hv * 0.2, Y0, 1, [3], { bays: 2 });
  // forge chimney: broad brick hood narrowing to a tall flue
  block(c, -hu * 0.66, -hv * 0.66, -hu * 0.38, -hv * 0.36, Y0 + h, 0.12 * k, '#a9553f', '#c8b9a0');
  stack(c, -hu * 0.52, -hv * 0.51, Y0 + h + 0.12 * k, 0.2 * k, hu * 0.14, '#b25c44');
  // open forge lean-to with a glowing hearth and anvil
  const ly = Y0 + h - 0.01;
  f.quad(s, [-hu * 0.84, ly - 0.05, hv * 0.22], [-hu * 0.1, ly - 0.05, hv * 0.22], [-hu * 0.1, ly, -hv * 0.19], [-hu * 0.84, ly, -hv * 0.19], c.col('#a8523c'));
  for (const u of [-0.8, -0.47, -0.14]) f.box(s, hu * u, Y0, hv * 0.2, 0.016, h - 0.062, 0.016, c.col('#6c5138'));
  block(c, -hu * 0.68, -hv * 0.19, -hu * 0.44, -hv * 0.02, Y0, 0.045, '#8d5446', '#4f4a46');
  glow(c, -hu * 0.56, Y0 + 0.046, -hv * 0.1, hu * 0.13, 0.012, hv * 0.08, '#ff8a2a');
  detail(f, () => {
    f.box(s, -hu * 0.28, Y0, hv * 0.02, 0.022, 0.026, 0.022, c.col('#8a6a45'));
    f.box(s, -hu * 0.28, Y0 + 0.026, hv * 0.02, 0.05, 0.014, 0.022, c.col('#6d747d'));
  });
  // wheelwright's timber shop
  block(c, hu * 0.14, -hv * 0.74, hu * 0.82, hv * 0.08, Y0, FLOOR_H * 1.15, '#9a7450', '#7d5c3e');
  f.gable(s, hu * 0.48, Y0 + FLOOR_H * 1.15, -hv * 0.33, hu * 0.68, hv * 0.82, 0.12 * k, c.col('#a8523c'), false, 0.02);
  door(c, hu * 0.48, hv * 0.08, 0, 1, hu * 0.3, Y0, 0.075, '#4f3f31');
  wins(c, hu * 0.14, -hv * 0.74, hu * 0.82, hv * 0.08, Y0, 1, [1], { bays: 3 });
  glow(c, hu * 0.72, Y0 + 0.06, hv * 0.08 + 0.012, 0.018, 0.022, 0.014, '#ffb85a');
  // finished wheels, iron tyre platform and timber stacks
  for (let i = 0; i < 3; i++) {
    const u = hu * (0.2 + i * 0.24), v = hv * 0.36 + i * 0.012;
    f.hcylV(s, v, v + 0.012, u, Y0 + 0.042, 0.042, c.col('#7a5636'), 10);
    f.hcylV(s, v + 0.012, v + 0.018, u, Y0 + 0.042, 0.012, c.col('#4f545b'), 6);
  }
  drum(c, -hu * 0.42, Y0, hv * 0.62, hu * 0.2, 0.012, '#6d747d', '#8c929a', 14);
  drum(c, -hu * 0.42, Y0 + 0.012, hv * 0.62, hu * 0.13, 0.008, '#8d5446', '#8d5446', 14);
  for (let i = 0; i < 3; i++) block(c, hu * 0.2, hv * (0.6 + i * 0.08), hu * 0.8, hv * (0.65 + i * 0.08), Y0, 0.022 + (i % 2) * 0.016, '#b08a5c', '#c9a678');
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.02, hv * 0.8, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    propBarrel(f, -hu * 0.82, hv * 0.36, Y0, c.col('#8c6a44'));
    lampPost(f, -hu * 0.82, hv * 0.82, Y0, 0.1, c.on);
  });
}

/** Battered stone lime kilns built into a grassy bank, with arched draw holes and a charging ramp. */
function buildLimeKilnBank(lot: Lot): void {
  const c = mk(lot, 5702);
  const { f, hu, hv, k, boarded } = c;
  ground(c, '#a39b88');
  block(c, -hu * 0.92, -hv * 0.92, hu * 0.92, -hv * 0.56, Y0, 0.13 * k, '#8c7a58', '#6f9a48');
  block(c, -hu * 0.8, -hv * 0.9, hu * 0.5, -hv * 0.6, Y0 + 0.13 * k, 0.09 * k, '#86744f', '#7aa651');
  // kiln face: three battered courses
  const faces = [hv * 0.1, hv * 0.04, -hv * 0.02];
  for (let i = 0; i < 3; i++) block(c, -hu * (0.72 - i * 0.04), -hv * 0.55, hu * (0.46 - i * 0.04), faces[i], Y0 + i * 0.085 * k, 0.085 * k, i % 2 ? '#c0b69f' : '#aea48e', '#d3cab4');
  for (let i = 0; i < 3; i++) {
    const u = -hu * (0.5 - i * 0.37);
    arch(c, u, faces[0], 0, 1, hu * 0.22, Y0, 0.038 * k, '#e3dac4', 0.003);
    arch(c, u, faces[0], 0, 1, hu * 0.14, Y0, 0.032 * k, '#ff8a2a', 0.006, true);
  }
  const top = Y0 + 0.255 * k;
  for (let i = 0; i < 3; i++) {
    const u = -hu * (0.48 - i * 0.35);
    drum(c, u, top, -hv * 0.27, hu * 0.13, 0.055, '#9d6a52', '#4f4a46', 10, hu * 0.11);
    glow(c, u, top + 0.056, -hv * 0.27, hu * 0.08, 0.008, hv * 0.08, '#ff7a28');
  }
  // charging ramp up the side
  for (let i = 0; i < 5; i++) block(c, hu * 0.54, -hv * 0.5 + i * hv * 0.2, hu * 0.7, -hv * 0.3 + i * hv * 0.2, Y0, (0.24 - i * 0.046) * k, '#a5987c', '#8a7d63');
  // lime store with a red tile roof
  block(c, hu * 0.2, hv * 0.5, hu * 0.86, hv * 0.86, Y0, FLOOR_H, '#d8cfba', '#8f8a80');
  f.gable(f.b.s, hu * 0.53, Y0 + FLOOR_H, hv * 0.68, hu * 0.66, hv * 0.36, 0.08, c.col('#b4523c'), true, 0.016);
  wins(c, hu * 0.2, hv * 0.5, hu * 0.86, hv * 0.86, Y0, 1, [0], { bays: 3 });
  f.dome(f.b.s, -hu * 0.55, Y0, hv * 0.55, hu * 0.17, c.col('#e9e6da'), 10, 3, 0.55);
  f.dome(f.b.s, -hu * 0.2, Y0, hv * 0.7, hu * 0.13, c.col('#dedacc'), 9, 3, 0.55);
  sacks(c, -hu * 0.82, hv * 0.82, 5, '#cfc3a4');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.0, hv * 0.36, Y0, c.col('#7a5a3c'), c.col('#e4e0d2'));
    lampPost(f, hu * 0.84, hv * 0.3, Y0, 0.1, c.on);
  });
  // casks of slaked lime, a yard fence and pipes on the store
  detail(f, () => {
    drums(f, hu * 0.06, Y0, hv * 0.66, 4, c.col('#8c6a44'), false);
    crateStack(f, -hu * 0.02, Y0, hv * 0.86, 3, c.col('#a8844f'));
    rail(f, -hu * 0.9, -hu * 0.36, Y0, hv * 0.92, c.col('#7a5a3c'));
    rail(f, hu * 0.02, hu * 0.86, Y0, hv * 0.94, c.col('#7a5a3c'));
    doorTrim(f, hu * 0.36, hv * 0.86, 0, 1, 0.022, Y0, Y0 + 0.07, 0.006, { trim: c.col('#efe8d4'), step: false });
    f.face(f.b.s, hu * 0.36, hv * 0.86, 0, 1, -0.022, 0.022, Y0, Y0 + 0.07, c.col('#5a4636'), 0, 0.006);
  });
}

/** Hand paper mill: whitewashed vat house under a huge drying-loft roof with tiers of louvred dormers. */
function buildPaperMill(lot: Lot): void {
  const c = mk(lot, 5703);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#938a79');
  const u0 = -hu * 0.84, u1 = hu * 0.46, v0 = -hv * 0.74, v1 = hv * 0.14, h = FLOOR_H * 1.5;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, rise = 0.27 * k;
  block(c, u0, v0, u1, v1, Y0, h, '#e6dfcb', '#8f8a80');
  wins(c, u0, v0, u1, v1, Y0, 1, [0, 3], { bays: 6, winH: 0.085, lintel: c.col('#7a5a3c'), sill: c.col('#7a5a3c') });
  f.gable(s, um, Y0 + h, vm, u1 - u0, v1 - v0, rise, c.col('#a94f38'), true, 0.016);
  const half = (v1 - v0) / 2 + 0.016;
  for (let row = 0; row < 2; row++) {
    const t = 0.18 + row * 0.34;
    const dy = Y0 + h + rise * t, dv = vm + half * (1 - t);
    const n = row ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const u = u0 + ((i + 0.5) / n) * (u1 - u0);
      f.box(s, u, dy - 0.012, dv - 0.014, 0.06, 0.045, 0.052, c.col('#e6dfcb'), { top: c.col('#7d3c2c') });
      door(c, u, dv + 0.012, 0, 1, 0.042, dy - 0.002, 0.028, '#5a4a3c', 0.004);
    }
  }
  // boiling house and its chimney
  block(c, hu * 0.46, -hv * 0.66, hu * 0.84, -hv * 0.12, Y0, FLOOR_H * 1.05, '#b4624a', '#8f8a80');
  f.hip(s, hu * 0.65, Y0 + FLOOR_H * 1.05, -hv * 0.39, hu * 0.38, hv * 0.54, 0.07, c.col('#6f7a86'));
  roundStack(c, hu * 0.72, -hv * 0.8, Y0, 0.46 * k, 0.034, '#b4624a');
  door(c, hu * 0.65, -hv * 0.12, 0, 1, 0.07, Y0, 0.065);
  glow(c, hu * 0.65, Y0 + 0.075, -hv * 0.12 + 0.01, 0.02, 0.018, 0.012, '#ffb85a');
  // mill race with sluice and rag bales
  mat(c, -hu * 0.94, hv * 0.62, hu * 0.94, hv * 0.8, '#4f93b4');
  block(c, -hu * 0.94, hv * 0.58, hu * 0.94, hv * 0.62, Y0, 0.022, '#b9ae96', '#d3cab4');
  block(c, -hu * 0.94, hv * 0.8, hu * 0.94, hv * 0.84, Y0, 0.022, '#b9ae96', '#d3cab4');
  for (const u of [0.3, 0.46]) f.box(s, hu * u, Y0, hv * 0.71, 0.014, 0.07, hv * 0.22, c.col('#7a5a3c'));
  sacks(c, -hu * 0.72, hv * 0.36, 7, '#d9d2c0');
  sacks(c, hu * 0.1, hv * 0.34, 5, '#c7b58f');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.7, hv * 0.36, Y0, c.col('#7a5a3c'), c.col('#e4e0d2'));
    lampPost(f, -hu * 0.86, hv * 0.48, Y0, 0.1, c.on);
  });
}

/** Kentish oast houses: round brick hop kilns under tile cones with white wind cowls, and a stowage barn. */
function buildOastRoundels(lot: Lot): void {
  const c = mk(lot, 5704);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9c8e70');
  const r = hu * 0.2, kh = 0.2 * k;
  for (const [u, v] of [[-0.66, -0.52], [-0.22, -0.66], [-0.66, 0.04]] as [number, number][]) {
    drum(c, hu * u, Y0, hv * v, r, kh, '#b35a40', '#8f8a80', 12);
    drum(c, hu * u, Y0 + kh, hv * v, r * 1.07, 0.2 * k, '#c4673f', '#e8e4d8', 12, r * 0.22);
    const top = Y0 + kh + 0.2 * k;
    drum(c, hu * u, top, hv * v, r * 0.2, 0.045, '#eeebe0', '#eeebe0', 8, r * 0.3);
    f.quad(s, [hu * u, top + 0.046, hv * v], [hu * u + r * 0.7, top + 0.05, hv * v], [hu * u + r * 0.5, top + 0.09, hv * v], [hu * u, top + 0.075, hv * v], c.col('#f4f2ea'));
    f.quad(s, [hu * u, top + 0.075, hv * v], [hu * u + r * 0.5, top + 0.09, hv * v], [hu * u + r * 0.7, top + 0.05, hv * v], [hu * u, top + 0.046, hv * v], c.col('#f4f2ea'));
  }
  // stowage barn
  const bu0 = -hu * 0.34, bu1 = hu * 0.82, bv0 = -hv * 0.42, bv1 = hv * 0.14, bh = FLOOR_H * 1.7;
  block(c, bu0, bv0, bu1, bv1, Y0, bh, '#c1684a', '#8f8a80');
  f.gable(s, (bu0 + bu1) / 2, Y0 + bh, (bv0 + bv1) / 2, bu1 - bu0, bv1 - bv0, 0.12 * k, c.col('#8f4a38'), true, 0.018);
  wins(c, bu0, bv0, bu1, bv1, Y0, 2, [1], { bays: 3 }, FLOOR_H * 0.82);
  wins(c, hu * 0.3, bv0, bu1, bv1, Y0, 2, [0], { bays: 3 }, FLOOR_H * 0.82);
  door(c, hu * 0.06, bv1, 0, 1, hu * 0.2, Y0, 0.08);
  door(c, hu * 0.06, bv1, 0, 1, hu * 0.14, Y0 + 0.105, 0.055, '#efe9d8');
  glow(c, hu * 0.22, Y0 + 0.07, bv1 + 0.012, 0.018, 0.022, 0.012, '#ffc070');
  // hop garden: poles with climbing bines
  for (let i = 0; i < 4; i++) {
    const u = hu * (-0.62 + i * 0.4);
    for (const v of [0.5, 0.74]) {
      f.box(s, u, Y0, hv * v, 0.012, 0.15, 0.012, c.col('#8a6a45'));
      f.box(s, u, Y0 + 0.03, hv * v, 0.04, 0.09, 0.034, c.col(i % 2 ? '#5f8f3a' : '#77a845'), { top: c.col('#8fbc55') });
    }
    beam(c, [u, Y0 + 0.148, hv * 0.5], [u, Y0 + 0.148, hv * 0.74], '#8a6a45', 0.003);
  }
  sacks(c, hu * 0.46, hv * 0.3, 6, '#d8caa0');
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.2, hv * 0.3, Y0, c.col('#7a5a3c'), c.col('#8fae52'));
    lampPost(f, hu * 0.84, hv * 0.6, Y0, 0.1, c.on);
  });
}

/** Abbey brewhouse: stone ranges round a cloister garth with an arcade walk, well and pyramid vent tower. */
function buildAbbeyBrewhouse(lot: Lot): void {
  const c = mk(lot, 5705);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a1977f');
  const h = FLOOR_H * 1.25, roof = c.col('#a6543c');
  // rear and two side ranges
  block(c, -hu * 0.86, -hv * 0.86, hu * 0.86, -hv * 0.46, Y0, h, '#cabf9f', '#8f8a80');
  f.gable(s, 0, Y0 + h, -hv * 0.66, hu * 1.72, hv * 0.4, 0.09 * k, roof, true, 0.012);
  for (const [a, b] of [[-0.86, -0.5], [0.5, 0.86]] as [number, number][]) {
    block(c, hu * a, -hv * 0.46, hu * b, hv * 0.62, Y0, h * 0.94, '#c3b797', '#8f8a80');
    f.gable(s, (hu * (a + b)) / 2, Y0 + h * 0.94, hv * 0.08, hu * (b - a), hv * 1.08, 0.08 * k, c.col('#b36046'), false, 0.012);
    wins(c, hu * a, -hv * 0.46, hu * b, hv * 0.62, Y0, 1, [0], { bays: 2 });
  }
  wins(c, -hu * 0.86, -hv * 0.46, -hu * 0.5, hv * 0.62, Y0, 1, [3], { bays: 5 });
  wins(c, hu * 0.5, -hv * 0.46, hu * 0.86, hv * 0.62, Y0, 1, [1], { bays: 5 });
  // cloister arcade on the rear range
  for (let i = 0; i < 4; i++) arch(c, -hu * 0.36 + i * hu * 0.24, -hv * 0.46, 0, 1, hu * 0.16, Y0, 0.052, '#5c5246', 0.004);
  block(c, -hu * 0.46, -hv * 0.45, hu * 0.46, -hv * 0.28, Y0 + 0.092, 0.012, '#b36046', '#b36046');
  for (let i = 0; i < 5; i++) f.box(s, -hu * 0.44 + i * hu * 0.22, Y0, -hv * 0.3, 0.014, 0.092, 0.014, c.col('#ded5bb'));
  // garth with a stone well
  mat(c, -hu * 0.4, -hv * 0.14, hu * 0.4, hv * 0.5, '#6f9c4a');
  drum(c, 0, Y0 + 0.003, hv * 0.18, hu * 0.1, 0.035, '#bdb29a', '#3f6f8c', 10);
  for (const du of [-0.09, 0.09]) f.box(s, hu * du, Y0 + 0.038, hv * 0.18, 0.01, 0.05, 0.01, c.col('#7a5a3c'));
  f.gable(s, 0, Y0 + 0.088, hv * 0.18, hu * 0.24, hv * 0.12, 0.035, c.col('#7a5a3c'), true, 0.004);
  // brewhouse tower with louvred lantern and pyramid cap
  const tw = hu * 0.34, tu = -hu * 0.6, tv = -hv * 0.62;
  f.box(s, tu, Y0, tv, tw, 0.3 * k, hv * 0.34, c.col('#d3c8a8'), { top: c.col('#8f8a80') });
  f.hip(s, tu, Y0 + 0.3 * k, tv, tw + 0.03, hv * 0.34 + 0.03, 0.14 * k, c.col('#8f4a38'));
  drum(c, tu, Y0 + 0.4 * k, tv, hu * 0.07, 0.085 * k, '#7a5a3c', '#4a4f55', 8);
  drum(c, tu, Y0 + 0.485 * k, tv, hu * 0.1, 0.06 * k, '#8f4a38', '#8f4a38', 8, 0);
  glass(c, tu, tv + hv * 0.17, 0, 1, -tw * 0.22, tw * 0.22, Y0 + 0.2 * k, Y0 + 0.27 * k, '#8fb4c8');
  glow(c, hu * 0.46, Y0 + 0.07, hv * 0.3, 0.012, 0.024, 0.016, '#ffb85a');
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 4; i++) propBarrel(f, -hu * 0.36 + i * 0.06, hv * 0.76, Y0, c.col('#8c6a44'));
    propCart(f, hu * 0.24, hv * 0.78, Y0, c.col('#7a5a3c'), c.col('#8c6a44'));
    lampPost(f, -hu * 0.84, hv * 0.82, Y0, 0.1, c.on);
  });
}

/** Tarred net-loft smokehouses: a tight row of tall narrow black sheds with ridge louvres and fish racks. */
function buildSmokehouses(lot: Lot): void {
  const c = mk(lot, 5706);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b0a58c');
  const n = 4, cell = (hu * 1.76) / n;
  for (let i = 0; i < n; i++) {
    const um = -hu * 0.88 + cell * (i + 0.5), w = cell * 0.74;
    const h = (0.27 + ((i * 2) % 3) * 0.04) * k;
    const v0 = -hv * 0.74, v1 = -hv * 0.02;
    block(c, um - w / 2, v0, um + w / 2, v1, Y0, h, i % 2 ? '#4d4a4e' : '#57504c', '#4a4a50');
    f.gable(s, um, Y0 + h, (v0 + v1) / 2, w, v1 - v0, 0.09 * k, c.col(i % 2 ? '#a9503a' : '#7d838c'), false, 0.012);
    f.box(s, um, Y0 + h + 0.068 * k, (v0 + v1) / 2, w * 0.3, 0.045, (v1 - v0) * 0.55, c.col('#6a625a'), { top: c.col('#c9c4b6') });
    // white-painted doors up the gable end
    door(c, um, v1, 0, 1, w * 0.56, Y0, 0.07, '#e9e4d4');
    door(c, um, v1, 0, 1, w * 0.4, Y0 + h * 0.46, 0.055, '#e9e4d4');
    door(c, um, v1, 0, 1, w * 0.3, Y0 + h * 0.76, 0.038, '#e9e4d4');
    glow(c, um, Y0 + 0.08, v1 + 0.01, w * 0.3, 0.012, 0.01, '#ffb454');
    glass(c, um, v1, 0, 1, -w * 0.16, w * 0.16, Y0 + h * 0.46 + 0.012, Y0 + h * 0.46 + 0.044, '#8fb4c8', 0.009);
  }
  // fish drying racks and net posts
  for (const v of [0.3, 0.52]) {
    for (const u of [-0.8, -0.2]) f.box(s, hu * u, Y0, hv * v, 0.012, 0.1, 0.012, c.col('#8a6a45'));
    beam(c, [-hu * 0.8, Y0 + 0.096, hv * v], [-hu * 0.2, Y0 + 0.096, hv * v], '#8a6a45', 0.004);
    detail(f, () => {
      for (let i = 0; i < 8; i++) f.box(s, -hu * 0.75 + i * hu * 0.07, Y0 + 0.056, hv * v, 0.012, 0.036, 0.006, c.col('#b9c0c4'));
    });
  }
  // upturned clinker boat and salting barrels
  f.barrelU(s, hu * 0.22, hu * 0.78, hv * 0.52, hv * 0.72, Y0 + 0.004, 0.05, c.col('#3f6f8c'), 8, 0, c.col('#c9a678'));
  f.box(s, hu * 0.5, Y0 + 0.05, hv * 0.62, hu * 0.5, 0.012, 0.012, c.col('#c8442f'));
  detail(f, () => {
    if (boarded) return;
    for (let i = 0; i < 3; i++) propBarrel(f, hu * (0.2 + i * 0.13), hv * 0.28, Y0, c.col('#8c6a44'));
    lampPost(f, hu * 0.86, hv * 0.3, Y0, 0.1, c.on);
  });
}

/** Spa-town graduation tower: a tall timber frame stacked with blackthorn over brine troughs, plus a boiling house. */
function buildGraduationTower(lot: Lot): void {
  const c = mk(lot, 5707);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b6ae9a');
  const gu0 = -hu * 0.86, gu1 = hu * 0.86, gv = -hv * 0.5, H = 0.36 * k;
  mat(c, gu0 - hu * 0.04, gv - hv * 0.22, gu1 + hu * 0.04, gv + hv * 0.22, '#5d9cb8');
  block(c, gu0 + 0.03, gv - hv * 0.09, gu1 - 0.03, gv + hv * 0.09, Y0 + 0.003, H * 0.92, '#8b7456', '#a48b68');
  const n = Math.max(5, Math.round(hu * 11));
  for (let i = 0; i <= n; i++) {
    const u = gu0 + 0.03 + ((gu1 - gu0 - 0.06) * i) / n;
    for (const d of [-1, 1]) beam(c, [u, Y0, gv + d * hv * 0.19], [u, Y0 + H, gv + d * hv * 0.11], '#c2a06c', 0.007);
  }
  detail(f, () => {
    for (let j = 1; j < 5; j++) f.face(s, 0, gv + hv * 0.09, 0, 1, gu0 + 0.035, gu1 - 0.035, Y0 + (H * 0.92 * j) / 5, Y0 + (H * 0.92 * j) / 5 + 0.01, c.col('#5f4c38'), 0, 0.003);
  });
  block(c, gu0, gv - hv * 0.12, gu1, gv + hv * 0.12, Y0 + H, 0.014, '#c2a06c', '#d5b783');
  f.gable(s, 0, Y0 + H + 0.014, gv, gu1 - gu0 - 0.02, hv * 0.14, 0.04, c.col('#9a4a36'), true, 0.008);
  // boiling house with pan-steam louvre and chimney
  const bu0 = -hu * 0.8, bu1 = hu * 0.12, bv0 = hv * 0.14, bv1 = hv * 0.6, h = FLOOR_H * 1.2;
  block(c, bu0, bv0, bu1, bv1, Y0, h, '#e2dac4', '#8f8a80');
  f.gable(s, (bu0 + bu1) / 2, Y0 + h, (bv0 + bv1) / 2, bu1 - bu0, bv1 - bv0, 0.08 * k, c.col('#6f7a86'), true, 0.016);
  f.box(s, (bu0 + bu1) / 2, Y0 + h + 0.052 * k, (bv0 + bv1) / 2, (bu1 - bu0) * 0.6, 0.048, hv * 0.12, c.col('#8a6a45'), { top: c.col('#5c6670') });
  wins(c, bu0, bv0, bu1, bv1, Y0, 1, [0, 3], { bays: 5 });
  stack(c, hu * 0.24, hv * 0.24, Y0, 0.4 * k, 0.07, '#b4624a');
  glow(c, hu * 0.24, Y0 + 0.02, hv * 0.24 + 0.04, 0.03, 0.026, 0.01, '#ff9838');
  // white salt heaps and barrows
  for (const [u, v, r] of [[0.52, 0.3, 0.15], [0.76, 0.56, 0.11], [0.46, 0.68, 0.09]] as [number, number, number][]) drum(c, hu * u, Y0, hv * v, hu * r, r * 0.42, '#f1efe6', '#f1efe6', 10, 0);
  sacks(c, -hu * 0.6, hv * 0.78, 6, '#d9d2c0');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.1, hv * 0.76, Y0, c.col('#7a5a3c'), c.col('#f1efe6'));
    lampPost(f, hu * 0.86, hv * 0.8, Y0, 0.1, c.on);
  });
  // brine launders on posts, salt casks and windows at the back of the boiling house
  detail(f, () => {
    for (let i = 0; i < 4; i++) glass(c, bu0 + (bu1 - bu0) * (0.14 + i * 0.24), bv0, 0, -1, -0.018, 0.018, Y0 + 0.07, Y0 + 0.105, '#6f93a8', 0.004);
    for (let i = 0; i < 4; i++) f.box(s, gu0 + 0.05 + i * ((gu1 - gu0 - 0.1) / 3), Y0, gv + hv * 0.27, 0.009, 0.045, 0.009, c.col('#6b4f36'), { noBottom: true });
    f.box(s, (gu0 + gu1) / 2, Y0 + 0.045, gv + hv * 0.27, gu1 - gu0 - 0.08, 0.01, 0.022, c.col('#a48b68'));
    drums(f, hu * 0.2, Y0, hv * 0.9, 5, c.col('#8c6a44'), true);
    rail(f, -hu * 0.9, -hu * 0.2, Y0, hv * 0.93, c.col('#7a5a3c'));
  });
}

/** Whitewashed tower windmill with four lattice sails, a corn store with sack hoist and grain carts. */
function buildWindmillCornStore(lot: Lot): void {
  const c = mk(lot, 5708);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a69a78');
  const tu = -hu * 0.34, tv = -hv * 0.36, r = hu * 0.24, H = 0.46 * k;
  drum(c, tu, Y0, tv, r * 1.14, 0.07 * k, '#a99f8a', '#c9c1ae', 12, r * 1.04);
  drum(c, tu, Y0 + 0.07 * k, tv, r, H - 0.07 * k, '#eeebe0', '#eeebe0', 12, r * 0.66);
  drum(c, tu, Y0 + H, tv, r * 0.76, 0.03, '#7a5a3c', '#7a5a3c', 12);
  f.dome(s, tu, Y0 + H + 0.031, tv, r * 0.7, c.col('#8f4a38'), 12, 3, 0.9);
  // sails on the windshaft
  const hy = Y0 + H + 0.04, sv = tv + r + 0.028, L = Math.min(hu * 0.56, H - 0.02);
  f.rbox(s, tu - 0.02, tv + r * 0.4, tu + 0.02, sv - 0.008, hy - 0.018, 0.036, c.col('#5f4c38'));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const du = Math.cos(a), dy = Math.sin(a), nu = -dy, ny = du;
    const vv = sv + (i % 2) * 0.006;
    beam(c, [tu, hy, vv], [tu + du * L, hy + dy * L, vv], '#7a5a3c', 0.0055);
    const p = (t: number, w: number, z: number): V3 => [tu + du * t + nu * w, hy + dy * t + ny * w, vv + z];
    const w1 = L * 0.19, t0 = L * 0.28;
    const cloth = c.col('#e7dcc0');
    f.quad(s, p(t0, 0.008, 0.001), p(L, 0.008, 0.001), p(L, w1, 0.001), p(t0, w1, 0.001), cloth);
    f.quad(s, p(t0, w1, -0.001), p(L, w1, -0.001), p(L, 0.008, -0.001), p(t0, 0.008, -0.001), cloth);
    detail(f, () => {
      for (let j = 0; j < 4; j++) {
        const t = t0 + ((L - t0) * j) / 3;
        f.quad(s, p(t - 0.004, 0.009, 0.003), p(t + 0.004, 0.009, 0.003), p(t + 0.004, w1, 0.003), p(t - 0.004, w1, 0.003), c.col('#6c5a46'));
      }
    });
  }
  glow(c, tu, hy - 0.012, sv + 0.014, 0.024, 0.024, 0.01, '#ffcf80');
  door(c, tu + r * 0.2, tv + r * 1.12, 0, 1, 0.05, Y0, 0.075, '#3f6f8c', 0.004);
  glass(c, tu, tv + r * 0.9, 0, 1, -0.018, 0.018, Y0 + H * 0.45, Y0 + H * 0.45 + 0.04, '#6f9bb8', 0.008);
  // corn store
  const bu0 = hu * 0.12, bu1 = hu * 0.82, bv0 = -hv * 0.72, bv1 = hv * 0.04, h = FLOOR_H * 1.8;
  block(c, bu0, bv0, bu1, bv1, Y0, h, '#b4624a', '#8f8a80');
  f.gable(s, (bu0 + bu1) / 2, Y0 + h, (bv0 + bv1) / 2, bu1 - bu0, bv1 - bv0, 0.11 * k, c.col('#6f7a86'), false, 0.018);
  wins(c, bu0, bv0, bu1, bv1, Y0, 2, [1], { bays: 3 }, FLOOR_H * 0.85);
  door(c, (bu0 + bu1) / 2, bv1, 0, 1, hu * 0.2, Y0, 0.08);
  door(c, (bu0 + bu1) / 2, bv1, 0, 1, hu * 0.14, Y0 + 0.11, 0.06, '#7a5a3c');
  glow(c, (bu0 + bu1) / 2, Y0 + 0.185, bv1 + 0.012, 0.022, 0.018, 0.014, '#ffb85a');
  f.rbox(s, (bu0 + bu1) / 2 - 0.008, bv1, (bu0 + bu1) / 2 + 0.008, bv1 + 0.07, Y0 + h - 0.015, 0.012, c.col('#5f4c38'));
  detail(f, () => f.box(s, (bu0 + bu1) / 2, Y0 + 0.13, bv1 + 0.06, 0.028, 0.03, 0.028, c.col('#d8caa0')));
  sacks(c, hu * 0.2, hv * 0.2, 7, '#d8caa0');
  fence(f, -hu * 0.92, hv * 0.56, hu * 0.92, hv * 0.9, 0.035, c.col('#a98a62'), hu * 0.5);
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.34, hv * 0.34, Y0, c.col('#7a5a3c'), c.col('#d8b96a'));
    propCart(f, hu * 0.5, hv * 0.42, Y0, c.col('#7a5a3c'), c.col('#d8caa0'));
    lampPost(f, hu * 0.84, hv * 0.7, Y0, 0.1, c.on);
  });
}

/** Walled court of tall domed mud-brick granaries with hatches and ladders beside a threshing floor. */
function buildDomedGrainCourt(lot: Lot): void {
  const c = mk(lot, 5709);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#c8ac7c');
  const wall = '#c4935f', cap = '#dcb17c';
  block(c, -hu * 0.92, -hv * 0.92, hu * 0.92, -hv * 0.85, Y0, 0.085, wall, cap);
  block(c, -hu * 0.92, -hv * 0.85, -hu * 0.85, hv * 0.85, Y0, 0.08, wall, cap);
  block(c, hu * 0.85, -hv * 0.85, hu * 0.92, hv * 0.85, Y0, 0.08, wall, cap);
  block(c, -hu * 0.92, hv * 0.85, -hu * 0.2, hv * 0.92, Y0, 0.075, wall, cap);
  block(c, hu * 0.2, hv * 0.85, hu * 0.92, hv * 0.92, Y0, 0.075, wall, cap);
  for (const d of [-1, 1]) {
    f.box(s, d * hu * 0.23, Y0, hv * 0.885, hu * 0.09, 0.14, hv * 0.11, c.col('#b88452'), { top: c.col(cap) });
    glow(c, d * hu * 0.23, Y0 + 0.142, hv * 0.885, 0.02, 0.016, 0.02, '#ffb85a');
  }
  const silos: [number, number, number, number, string][] = [
    [-0.58, -0.56, 0.21, 0.28, '#d09a62'],
    [-0.1, -0.6, 0.2, 0.34, '#c4895a'],
    [0.4, -0.55, 0.22, 0.25, '#d6a56c'],
    [-0.6, -0.08, 0.18, 0.22, '#bd8756'],
    [-0.18, -0.14, 0.16, 0.18, '#d09a62'],
  ];
  for (const [u, v, rr, hh, hex] of silos) {
    const r = hu * rr, h = hh * k;
    drum(c, hu * u, Y0, hv * v, r * 0.86, h * 0.45, hex, hex, 12, r);
    drum(c, hu * u, Y0 + h * 0.45, hv * v, r, h * 0.55, hex, hex, 12, r * 0.84);
    f.dome(s, hu * u, Y0 + h, hv * v, r * 0.84, c.col(hex), 12, 4, 1.05);
    drum(c, hu * u, Y0 + h + r * 0.84, hv * v, r * 0.24, 0.022, '#8a6a45', '#e8cf9a', 8);
    door(c, hu * u, hv * v + r * 0.99, 0, 1, r * 0.55, Y0 + h * 0.5, 0.045, '#5f4430', 0.006);
    detail(f, () => propLadder(f, hu * u + r * 0.42, hv * v + r, 0, 1, Y0, Y0 + h * 0.62, c.col('#7a5a3c'), 0.012));
  }
  // threshing floor, keeper's flat-roofed house and a palm
  drum(c, hu * 0.36, Y0, hv * 0.34, hu * 0.33, 0.008, '#a8895c', '#e3c98d', 16);
  block(c, -hu * 0.8, hv * 0.34, -hu * 0.34, hv * 0.72, Y0, FLOOR_H, '#e2c394', '#b98a5a');
  roofEdge(f, -hu * 0.8, hv * 0.34, -hu * 0.34, hv * 0.72, Y0 + FLOOR_H + 0.003, 0.016, c.col('#c4935f'));
  wins(c, -hu * 0.8, hv * 0.34, -hu * 0.34, hv * 0.72, Y0, 1, [0, 1], { bays: 3, winH: 0.05, wFrac: 0.4 });
  f.box(s, hu * 0.66, Y0, -hv * 0.1, 0.022, 0.2, 0.022, c.col('#8a6a45'));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    f.tri(s, [hu * 0.66, Y0 + 0.215, -hv * 0.1], [hu * 0.66 + Math.cos(a + 0.45) * 0.09, Y0 + 0.19, -hv * 0.1 + Math.sin(a + 0.45) * 0.09], [hu * 0.66 + Math.cos(a - 0.45) * 0.09, Y0 + 0.19, -hv * 0.1 + Math.sin(a - 0.45) * 0.09], c.col('#4f8a3c'));
  }
  sacks(c, hu * 0.24, hv * 0.36, 6, '#ead7a4', Y0 + 0.008);
  sacks(c, hu * 0.5, hv * 0.72, 4, '#d8b96a');
  detail(f, () => {
    if (!boarded) beast(c, -hu * 0.06, hv * 0.58, 1, '#8c6a4c');
  });
}

/** Desert ice house: a great terraced mud-brick cone, its long shade wall and shallow freezing pools. */
function buildIceHouseCone(lot: Lot): void {
  const c = mk(lot, 5710);
  const { f, hu, hv, k, boarded } = c;
  ground(c, '#cbb184');
  const cu = -hu * 0.3, cv = -hv * 0.12, R = hu * 0.5;
  const tiers = 8, H = 0.56 * k;
  let y = Y0;
  for (let i = 0; i < tiers; i++) {
    const r = R * (1 - (i / tiers) * 0.84), h = H / tiers;
    drum(c, cu, y, cv, r, h, i % 2 ? '#c89261' : '#d4a06c', '#e6c08c', 16, r * 0.92);
    y += h;
  }
  drum(c, cu, y, cv, R * 0.11, 0.03, '#8a6a45', '#e8cf9a', 10);
  // arched porch
  block(c, cu - hu * 0.14, cv + R * 0.82, cu + hu * 0.14, cv + R + hv * 0.08, Y0, 0.13 * k, '#dcae78', '#e6c08c');
  arch(c, cu, cv + R + hv * 0.08, 0, 1, hu * 0.16, Y0, 0.055, '#54402e', 0.004);
  glow(c, cu, Y0 + 0.112 * k, cv + R + hv * 0.08 + 0.007, 0.03, 0.016, 0.01, '#9fdcff');
  // shade wall behind the pools
  const wu = hu * 0.5;
  block(c, wu - hu * 0.04, -hv * 0.9, wu + hu * 0.04, hv * 0.88, Y0, 0.2 * k, '#c28b5a', '#e0b27e');
  for (let i = 0; i < 5; i++) f.box(f.b.s, wu, Y0, -hv * 0.78 + i * hv * 0.39, hu * 0.14, 0.14 * k, hv * 0.07, c.col('#b47f50'), { top: c.col('#e0b27e') });
  for (let i = 0; i < 3; i++) {
    const v0 = -hv * 0.82 + i * hv * 0.56;
    block(c, hu * 0.6, v0, hu * 0.92, v0 + hv * 0.46, Y0, 0.012, '#a8794c', '#a8794c');
    f.flat(f.b.s, hu * 0.63, v0 + hv * 0.03, hu * 0.89, v0 + hv * 0.43, Y0 + 0.0145, c.col(i === 1 ? '#d6eef4' : '#a9d5e6'));
  }
  // cut ice blocks under straw
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.s, -hu * 0.66 + i * 0.055, Y0, hv * 0.68, 0.042, 0.034, 0.042, c.col('#dff3fa'), { top: c.col('#f4fcff') });
    f.box(f.b.s, -hu * 0.5, Y0, hv * 0.84, 0.13, 0.026, 0.06, c.col('#d8b45a'));
  });
  sacks(c, hu * 0.02, hv * 0.76, 4, '#d8caa0');
  detail(f, () => {
    if (boarded) return;
    beast(c, hu * 0.2, hv * 0.56, -1, '#8c7258');
    lampPost(f, -hu * 0.86, hv * 0.82, Y0, 0.1, c.on);
  });
}

/** Caravan storehouse: domed vault bays round a court behind a tall pointed gate, with bales and camels. */
function buildCaravanStorehouse(lot: Lot): void {
  const c = mk(lot, 5711);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#bfa983');
  const h = FLOOR_H * 1.25, wall = '#cf9f6a', top = '#e3c090';
  block(c, -hu * 0.9, -hv * 0.9, hu * 0.9, -hv * 0.52, Y0, h, wall, top);
  block(c, -hu * 0.9, -hv * 0.52, -hu * 0.52, hv * 0.72, Y0, h * 0.96, '#c69562', top);
  block(c, hu * 0.52, -hv * 0.52, hu * 0.9, hv * 0.72, Y0, h * 0.96, '#c69562', top);
  for (let i = 0; i < 5; i++) f.dome(s, -hu * 0.71 + i * hu * 0.355, Y0 + h, -hv * 0.71, hu * 0.14, c.col('#e8cda0'), 10, 3, 0.75);
  for (let i = 0; i < 3; i++) for (const d of [-1, 1]) f.dome(s, d * hu * 0.71, Y0 + h * 0.96, -hv * 0.3 + i * hv * 0.38, hu * 0.14, c.col('#dfc194'), 10, 3, 0.75);
  for (let i = 0; i < 3; i++) arch(c, -hu * 0.34 + i * hu * 0.34, -hv * 0.52, 0, 1, hu * 0.22, Y0, 0.06, '#5f4632', 0.004);
  for (let i = 0; i < 4; i++) {
    const v = -hv * 0.34 + i * hv * 0.3;
    arch(c, -hu * 0.52, v, 1, 0, hv * 0.17, Y0, 0.055, '#5f4632', 0.004);
    arch(c, hu * 0.52, v, -1, 0, hv * 0.17, Y0, 0.055, '#5f4632', 0.004);
  }
  wins(c, hu * 0.52, -hv * 0.52, hu * 0.9, hv * 0.72, Y0 + 0.05, 1, [1], { bays: 5, winH: 0.038, wFrac: 0.3 });
  wins(c, -hu * 0.9, -hv * 0.52, -hu * 0.52, hv * 0.72, Y0 + 0.05, 1, [3], { bays: 5, winH: 0.038, wFrac: 0.3 });
  // front wall and gate tower
  block(c, -hu * 0.9, hv * 0.72, -hu * 0.26, hv * 0.88, Y0, h * 0.82, wall, top);
  block(c, hu * 0.26, hv * 0.72, hu * 0.9, hv * 0.88, Y0, h * 0.82, wall, top);
  block(c, -hu * 0.26, hv * 0.66, hu * 0.26, hv * 0.92, Y0, 0.26 * k, '#dcae76', top);
  arch(c, 0, hv * 0.92, 0, 1, hu * 0.34, Y0, 0.075 * k, '#2f7f8c', 0.003);
  arch(c, 0, hv * 0.92, 0, 1, hu * 0.24, Y0, 0.07 * k, '#54402e', 0.006);
  f.dome(s, 0, Y0 + 0.26 * k, hv * 0.79, hu * 0.16, c.col('#3f8f9c'), 12, 4, 1.1);
  for (const d of [-1, 1]) {
    drum(c, d * hu * 0.22, Y0 + 0.26 * k, hv * 0.79, hu * 0.035, 0.07 * k, '#dcae76', '#3f8f9c', 8);
    glow(c, d * hu * 0.21, Y0 + 0.14 * k, hv * 0.92 + 0.008, 0.022, 0.028, 0.012, '#ffb85a');
  }
  // court: trough, bales and camels
  block(c, -hu * 0.16, hv * 0.0, hu * 0.16, hv * 0.14, Y0, 0.024, '#b9ae96', '#4f93b4');
  sacks(c, -hu * 0.44, -hv * 0.34, 7, '#b4523c');
  sacks(c, hu * 0.14, -hv * 0.3, 6, '#d8caa0');
  sacks(c, -hu * 0.42, hv * 0.44, 4, '#5f7fa6');
  detail(f, () => {
    if (boarded) return;
    beast(c, hu * 0.24, hv * 0.3, -1, '#a98a5c', true);
    beast(c, -hu * 0.24, hv * 0.24, 1, '#b99a6c', true);
  });
}

/** Open sawpit yard: a tall thatch-and-timber saw shed with a frame saw, log ramps and stickered plank stacks. */
function buildSawpitYard(lot: Lot): void {
  const c = mk(lot, 5712);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a48d66');
  const u0 = -hu * 0.82, u1 = hu * 0.18, v0 = -hv * 0.72, v1 = -hv * 0.02, H = 0.17 * k;
  for (const u of [u0 + 0.02, (u0 + u1) / 2, u1 - 0.02]) for (const v of [v0 + 0.02, v1 - 0.02]) f.box(s, u, Y0, v, 0.022, H, 0.022, c.col('#7a5a3c'));
  block(c, u0, v0, u1, v0 + 0.014, Y0, H * 0.86, '#9a7450', '#b08a5c');
  f.gable(s, (u0 + u1) / 2, Y0 + H, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.16 * k, c.col('#c9a04e'), true, 0.02);
  // the frame saw over its pit
  mat(c, -hu * 0.56, -hv * 0.46, -hu * 0.08, -hv * 0.28, '#54402e');
  for (const u of [-0.42, -0.22]) f.box(s, hu * u, Y0, -hv * 0.3, 0.014, H * 0.82, 0.014, c.col('#c2a06c'));
  beam(c, [-hu * 0.42, Y0 + H * 0.8, -hv * 0.3], [-hu * 0.22, Y0 + H * 0.8, -hv * 0.3], '#c2a06c', 0.008);
  f.face(s, -hu * 0.32, -hv * 0.3, 0, 1, -0.006, 0.006, Y0 + 0.03, Y0 + H * 0.78, c.col('#c9d0d6'));
  f.hcylU(s, -hu * 0.56, -hu * 0.08, -hv * 0.38, Y0 + 0.036, 0.028, c.col('#9a6a40'), 8);
  glow(c, -hu * 0.64, Y0 + H * 0.66, v1 - 0.02, 0.02, 0.024, 0.016, '#ffc070');
  // joiner's cottage
  block(c, hu * 0.36, -hv * 0.8, hu * 0.84, -hv * 0.2, Y0, FLOOR_H * 1.1, '#e4dbc4', '#8f8a80');
  f.gable(s, hu * 0.6, Y0 + FLOOR_H * 1.1, -hv * 0.5, hu * 0.48, hv * 0.6, 0.12 * k, c.col('#8f4a38'), false, 0.02);
  wins(c, hu * 0.36, -hv * 0.8, hu * 0.84, -hv * 0.2, Y0, 1, [0, 1], { bays: 3, winH: 0.06 });
  stack(c, hu * 0.74, -hv * 0.66, Y0 + FLOOR_H * 1.1, 0.14 * k, 0.045, '#b4624a');
  // round log ramp
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 3 - row; i++) f.hcylU(s, -hu * 0.84, -hu * 0.18, hv * 0.4 + i * 0.066 + row * 0.033, Y0 + 0.03 + row * 0.052, 0.03, c.col(i % 2 ? '#8c6038' : '#9d6e44'), 8);
  }
  // stickered plank stacks
  for (let i = 0; i < 3; i++) {
    const u = hu * (0.08 + i * 0.3);
    for (let j = 0; j < 3 + (i % 2); j++) f.box(s, u, Y0 + j * 0.022, hv * 0.52, hu * 0.22, 0.016, hv * 0.42, c.col(j % 2 ? '#d9b478' : '#cfa668'), { top: c.col('#e6c58c') });
  }
  drum(c, hu * 0.5, Y0, hv * 0.08, hu * 0.08, 0.035, '#8c6038', '#e6c58c', 10);
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.16, hv * 0.14, Y0, c.col('#7a5a3c'), c.col('#c9a060'));
    lampPost(f, hu * 0.84, hv * 0.82, Y0, 0.1, c.on);
  });
}

/* ============================================================================================ */
/* AGE II (minEra 2): steam-age works and depots                                                */
/* ============================================================================================ */

/** Prairie country elevator: tall painted timber crib with a cupola headhouse, annex and rail loading spout. */
function buildPrairieElevator(lot: Lot): void {
  const c = mk(lot, 5713);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b5a67e');
  const paint = lot.r(5714) < 0.5 ? '#b4483a' : '#4f7f6c';
  const u0 = -hu * 0.62, u1 = -hu * 0.08, v0 = -hv * 0.66, v1 = -hv * 0.08, um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const H = 0.56 * k;
  block(c, u0, v0, u1, v1, Y0, H, paint, '#8f8a80');
  f.gable(s, um, Y0 + H, vm, u1 - u0, v1 - v0, 0.1 * k, c.col('#6f7a86'), false, 0.014);
  const cw = (u1 - u0) * 0.44, cy = Y0 + H + 0.045 * k;
  f.box(s, um, cy, vm, cw, 0.15 * k, (v1 - v0) * 0.8, c.col(paint), { top: c.col('#8f8a80') });
  f.gable(s, um, cy + 0.15 * k, vm, cw, (v1 - v0) * 0.8, 0.065 * k, c.col('#6f7a86'), false, 0.016);
  glass(c, um, vm + (v1 - v0) * 0.4, 0, 1, -cw * 0.3, cw * 0.3, cy + 0.082 * k, cy + 0.126 * k, '#8fb4c8');
  for (const t of [0.34, 0.66, 0.99]) f.face(s, um, v1, 0, 1, -(u1 - u0) / 2, (u1 - u0) / 2, Y0 + H * t - 0.012, Y0 + H * t, c.col('#f0ead8'), 0, 0.003);
  signBoard(f, um, v1, 0, 1, -(u1 - u0) * 0.38, (u1 - u0) * 0.38, Y0 + H * 0.46, Y0 + H * 0.6, c.col('#f0ead8'), c.col('#3b3f46'), 6, 0.006);
  // flat bin annex with sloped roof
  block(c, u1, v0 + hv * 0.04, hu * 0.74, v1 - hv * 0.08, Y0, 0.17 * k, shadeHex(paint), '#8f8a80');
  f.gable(s, (u1 + hu * 0.74) / 2, Y0 + 0.17 * k, (v0 + v1 - hv * 0.04) / 2, hu * 0.74 - u1, v1 - v0 - hv * 0.12, 0.06, c.col('#9aa3ab'), true, 0.006);
  wins(c, u1, v0 + hv * 0.04, hu * 0.74, v1 - hv * 0.08, Y0, 1, [1], { bays: 2 });
  // driveway shed where wagons tip
  block(c, u0 + hu * 0.04, v1, u1 - hu * 0.04, hv * 0.24, Y0, 0.12, '#e4dbc4', '#8f8a80');
  f.gable(s, um, Y0 + 0.12, (v1 + hv * 0.24) / 2, u1 - u0 - hu * 0.08, hv * 0.24 - v1, 0.05, c.col('#a94f38'), false, 0.012);
  door(c, um, hv * 0.24, 0, 1, hu * 0.24, Y0, 0.085, '#4f3f31');
  glow(c, um, Y0 + 0.104, hv * 0.24 + 0.012, 0.022, 0.014, 0.014, '#ffb85a');
  // office cottage
  block(c, hu * 0.42, hv * 0.04, hu * 0.82, hv * 0.34, Y0, FLOOR_H * 0.95, '#f0ead8', '#8f8a80');
  f.hip(s, hu * 0.62, Y0 + FLOOR_H * 0.95, hv * 0.19, hu * 0.42, hv * 0.32, 0.06, c.col('#6f7a86'));
  wins(c, hu * 0.42, hv * 0.04, hu * 0.82, hv * 0.34, Y0, 1, [0, 1], { bays: 3, winH: 0.05 });
  // rail siding, loading spout and boxcar
  track(c, -hu * 0.94, hu * 0.94, hv * 0.7, true);
  beam(c, [u1 - 0.01, Y0 + H * 0.74, v1], [hu * 0.14, Y0 + 0.14, hv * 0.66], '#9aa3ab', 0.009);
  f.box(s, hu * 0.16, Y0 + 0.02, hv * 0.7, hu * 0.36, 0.085, 0.06, c.col('#9d5b3c'), { top: c.col('#7d848c') });
  for (const du of [-0.12, 0.12]) f.box(s, hu * (0.16 + du), Y0 + 0.008, hv * 0.7, hu * 0.06, 0.012, 0.045, c.col('#4f545b'));
  sacks(c, -hu * 0.72, hv * 0.34, 6, '#d8b96a');
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.34, hv * 0.46, Y0, c.col('#7a5a3c'), c.col('#d8b96a'));
    lampPost(f, hu * 0.84, hv * 0.52, Y0, 0.1, c.on);
  });
}

/** Hoffmann ring kiln: a long round-ended brick kiln under an open drying loft with one tall central stack. */
function buildHoffmannKiln(lot: Lot): void {
  const c = mk(lot, 5715);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b5926c');
  const L = hu * 0.52, R = hv * 0.3, cv = -hv * 0.34, h = 0.11 * k;
  block(c, -L, cv - R, L, cv + R, Y0, h, '#b35a40', '#9d8270');
  for (const d of [-1, 1]) drum(c, d * L, Y0, cv, R, h - 0.002, '#b35a40', '#9d8270', 16);
  for (let i = 0; i < 5; i++) {
    const u = -L * 0.8 + i * L * 0.4;
    arch(c, u, cv + R, 0, 1, hu * 0.11, Y0, 0.038, '#e3dac4', 0.003);
    arch(c, u, cv + R, 0, 1, hu * 0.07, Y0, 0.032, '#ff8a2a', 0.006, i % 2 === 0);
  }
  // drying loft roof on posts
  const ly = Y0 + h + 0.075;
  for (let i = 0; i <= 4; i++) for (const d of [-0.8, 0.8]) f.box(s, -L + (i * L) / 2, Y0 + h, cv + d * R, 0.014, 0.076, 0.014, c.col('#6c5138'));
  f.gable(s, 0, ly, cv, L * 2.1, R * 1.9, 0.095 * k, c.col('#8f4a38'), true, 0.012);
  for (let i = 0; i < 3; i++) f.cyl(s, -L * 0.6 + i * L * 0.3, Y0 + h, cv, 0.016, 0.014, c.col('#5c6670'), 8);
  roundStack(c, L * 0.5, cv, Y0 + h, 0.55 * k, hu * 0.085, '#a9503a');
  glow(c, L * 0.5, Y0 + h + 0.55 * k + 0.004, cv, 0.014, 0.012, 0.014, '#ff5a3c', 2.9);
  // hacks: green bricks drying under long low roofs
  for (let i = 0; i < 3; i++) {
    const v = hv * (0.2 + i * 0.24);
    block(c, -hu * 0.84, v - 0.022, hu * 0.22, v + 0.022, Y0, 0.034, '#c58a5c', '#d8a070');
    for (let j = 0; j < 4; j++) f.box(s, -hu * 0.82 + j * hu * 0.34, Y0, v + 0.033, 0.01, 0.07, 0.01, c.col('#6c5138'));
    f.quad(s, [-hu * 0.86, Y0 + 0.066, v + 0.045], [hu * 0.24, Y0 + 0.066, v + 0.045], [hu * 0.24, Y0 + 0.082, v - 0.03], [-hu * 0.86, Y0 + 0.082, v - 0.03], c.col(i % 2 ? '#7d8791' : '#8a949e'));
  }
  // clay pit and fired stacks
  mat(c, hu * 0.42, hv * 0.3, hu * 0.9, hv * 0.88, '#8c5e40');
  mat(c, hu * 0.54, hv * 0.46, hu * 0.8, hv * 0.72, '#6f8f9c', 0.0045);
  for (let i = 0; i < 3; i++) block(c, hu * (0.36 + i * 0.18), hv * 0.08, hu * (0.5 + i * 0.18), hv * 0.22, Y0, 0.028 + (i % 2) * 0.022, '#b4503c', '#c8684c');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.36, hv * 0.62, Y0, c.col('#7a5a3c'), c.col('#b4503c'));
    lampPost(f, hu * 0.86, hv * 0.2, Y0, 0.1, c.on);
  });
}

/** Town gasworks: a telescopic holder in its ring of guide columns beside a retort house with glowing doors. */
function buildGasworks(lot: Lot): void {
  const c = mk(lot, 5716);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f887b');
  const gu = hu * 0.4, gv = -hv * 0.3, R = hu * 0.4;
  drum(c, gu, Y0, gv, R, 0.07, '#8d5446', '#b9ae96', 18);
  drum(c, gu, Y0 + 0.07, gv, R * 0.87, 0.13 * k, '#4f8a86', '#6fa8a2', 18);
  drum(c, gu, Y0 + 0.07 + 0.13 * k, gv, R * 0.77, 0.11 * k, '#5d9a94', '#74aea8', 18);
  f.dome(s, gu, Y0 + 0.072 + 0.24 * k, gv, R * 0.76, c.col('#6fa8a2'), 18, 3, 0.28);
  const top = Y0 + 0.44 * k, n = 10;
  const at = (i: number, y: number): V3 => [gu + Math.cos((i / n) * Math.PI * 2) * R * 0.94, y, gv + Math.sin((i / n) * Math.PI * 2) * R * 0.94];
  for (let i = 0; i < n; i++) {
    const p = at(i, Y0 + 0.07);
    f.box(s, p[0], p[1], p[2], 0.014, top - p[1], 0.014, c.col('#c8c3b4'));
    beam(c, at(i, top), at(i + 1, top), '#c8c3b4', 0.005);
    detail(f, () => beam(c, at(i, Y0 + 0.07 + (top - Y0 - 0.07) * 0.5), at(i + 1, Y0 + 0.07 + (top - Y0 - 0.07) * 0.5), '#c8c3b4', 0.0035));
  }
  // retort house with clerestory, retort doors and chimney
  const u0 = -hu * 0.88, u1 = -hu * 0.1, v0 = -hv * 0.8, v1 = hv * 0.12, h = FLOOR_H * 1.6;
  block(c, u0, v0, u1, v1, Y0, h, '#b4624a', '#8f8a80');
  f.gable(s, (u0 + u1) / 2, Y0 + h, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.1 * k, c.col('#5f6a76'), false, 0.012);
  f.box(s, (u0 + u1) / 2, Y0 + h + 0.065 * k, (v0 + v1) / 2, (u1 - u0) * 0.22, 0.06, (v1 - v0) * 0.6, c.col('#9aa3ab'), { top: c.col('#6c7783') });
  wins(c, u0, v0, u1, v1, Y0, 1, [3], { bays: 5, winH: 0.09, lintel: c.col('#e0d6bd') });
  for (let i = 0; i < 3; i++) {
    const u = u0 + ((i + 0.5) * (u1 - u0)) / 3;
    arch(c, u, v1, 0, 1, hu * 0.15, Y0, 0.05, '#3f3a36', 0.004);
    arch(c, u, v1, 0, 1, hu * 0.09, Y0, 0.038, '#ff8a2a', 0.007, true);
  }
  stack(c, -hu * 0.76, hv * 0.3, Y0, 0.52 * k, 0.08, '#b4624a');
  // coke heaps, purifier boxes and gas main
  for (const [u, v, r] of [[-0.36, 0.56, 0.16], [-0.06, 0.66, 0.12]] as [number, number, number][]) drum(c, hu * u, Y0, hv * v, hu * r, r * 0.4, '#666a72', '#666a72', 10, 0);
  for (let i = 0; i < 3; i++) block(c, hu * (0.14 + i * 0.24), hv * 0.34, hu * (0.32 + i * 0.24), hv * 0.6, Y0, 0.045, '#7f8b95', '#a8b2ba');
  f.hcylU(s, -hu * 0.1, hu * 0.8, hv * 0.26, Y0 + 0.028, 0.014, c.col('#d9a638'), 8);
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.62, hv * 0.72, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    lampPost(f, hu * 0.84, hv * 0.82, Y0, 0.11, c.on);
  });
}

/** Lead shot tower: a very tall slender brick drop tower with gallery and cap, over low casting shops. */
function buildShotTower(lot: Lot): void {
  const c = mk(lot, 5717);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9c9282');
  const tu = -hu * 0.34, tv = -hv * 0.32, R = hu * 0.2;
  drum(c, tu, Y0, tv, R * 1.4, 0.12 * k, '#a9553f', '#8f8a80', 12);
  drumPanes(c, tu, tv, R * 1.4, Y0 + 0.04, Y0 + 0.085 * k, 12, '#6f9bb8');
  let y = Y0 + 0.12 * k;
  for (let i = 0; i < 3; i++) {
    const r = R * (1 - i * 0.12), h = 0.24 * k;
    drum(c, tu, y, tv, r, h, i % 2 ? '#bd654c' : '#b35a40', '#e0d6bd', 12);
    drum(c, tu, y + h - 0.012, tv, r + 0.008, 0.016, '#e0d6bd', '#e0d6bd', 12);
    for (const seg of [1, 2]) {
      const a = ((seg + 0.5) / 12) * Math.PI * 2, ap = r * Math.cos(Math.PI / 12);
      const t = 0.3 + seg * 0.18;
      glass(c, tu + Math.cos(a) * ap, tv + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -r * 0.16, r * 0.16, y + h * t, y + h * t + 0.042, '#8fb4c8');
    }
    y += h + 0.004;
  }
  drum(c, tu, y, tv, R * 1.12, 0.018, '#6f7882', '#9aa3ab', 12);
  drum(c, tu, y + 0.018, tv, R * 0.68, 0.085 * k, '#e8e1cc', '#e8e1cc', 12);
  drumPanes(c, tu, tv, R * 0.68, y + 0.036, y + 0.075 * k, 12, '#8fb4c8', 2);
  drum(c, tu, y + 0.018 + 0.085 * k, tv, R * 0.86, 0.1 * k, '#8f4a38', '#8f4a38', 12, 0);
  glow(c, tu, y + 0.018 + 0.185 * k, tv, 0.014, 0.014, 0.014, '#ff5a3c', 2.9);
  // casting shed and finishing house
  const su0 = -hu * 0.04, su1 = hu * 0.84, sv0 = -hv * 0.76, sv1 = -hv * 0.14, h = FLOOR_H * 1.35;
  block(c, su0, sv0, su1, sv1, Y0, h, '#bd8a62', '#8f8a80');
  f.gable(s, (su0 + su1) / 2, Y0 + h, (sv0 + sv1) / 2, su1 - su0, sv1 - sv0, 0.09 * k, c.col('#6f7a86'), true, 0.014);
  wins(c, su0, sv0, su1, sv1, Y0, 1, [0, 1], { bays: 4, winH: 0.085 });
  block(c, -hu * 0.8, hv * 0.24, -hu * 0.08, hv * 0.62, Y0, FLOOR_H, '#b35a40', '#8f8a80');
  f.hip(s, -hu * 0.44, Y0 + FLOOR_H, hv * 0.43, hu * 0.74, hv * 0.4, 0.075, c.col('#5f6a76'));
  wins(c, -hu * 0.8, hv * 0.24, -hu * 0.08, hv * 0.62, Y0, 1, [0, 3], { bays: 4, winH: 0.06 });
  // water butt, lead pigs and crates of shot
  drum(c, hu * 0.24, Y0, hv * 0.2, hu * 0.12, 0.08, '#8c6a44', '#4f93b4', 10);
  detail(f, () => {
    for (let i = 0; i < 3; i++) propPallet(f, hu * (0.44 + i * 0.17), hv * 0.34, Y0, c.col('#8b96a2'), 1 + (i % 2));
    if (boarded) return;
    lorry(f, hu * 0.42, hv * 0.72, Y0, true, c.col('#7a6a4e'), c.col('#c8442f'));
    lampPost(f, -hu * 0.84, hv * 0.82, Y0, 0.1, c.on);
  });
}

/** Linen bleach green: long white webs pegged out on grass before a whitewashed bleach house and kier shed. */
function buildBleachGreen(lot: Lot): void {
  const c = mk(lot, 5718);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b0a68e');
  mat(c, -hu * 0.92, -hv * 0.14, hu * 0.5, hv * 0.92, '#6aa246');
  const n = 7;
  for (let i = 0; i < n; i++) {
    const u = -hu * 0.86 + i * hu * 0.19;
    mat(c, u, -hv * 0.06, u + hu * 0.11, hv * (0.84 - (i % 3) * 0.06), i % 4 === 2 ? '#ece3c6' : '#fbfaf4', 0.0048);
  }
  // bleach house
  const u0 = -hu * 0.86, u1 = hu * 0.3, v0 = -hv * 0.82, v1 = -hv * 0.36, h = FLOOR_H * 1.75;
  block(c, u0, v0, u1, v1, Y0, h, '#eeeade', '#8f8a80');
  f.gable(s, (u0 + u1) / 2, Y0 + h, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.1 * k, c.col('#5d7f94'), true, 0.016);
  wins(c, u0, v0, u1, v1, Y0, 2, [0, 3], { bays: 8, lintel: c.col('#5d7f94') }, FLOOR_H * 0.82);
  door(c, (u0 + u1) / 2, v1, 0, 1, 0.055, Y0, 0.07, '#5d7f94', 0.008);
  // kier boiling shed and chimney
  block(c, u1, v0 + hv * 0.04, hu * 0.82, v1 - hv * 0.02, Y0, FLOOR_H * 1.15, '#d8cdb0', '#8f8a80');
  f.hip(s, (u1 + hu * 0.82) / 2, Y0 + FLOOR_H * 1.15, (v0 + v1 + hv * 0.02) / 2, hu * 0.82 - u1, v1 - v0 - hv * 0.06, 0.07, c.col('#6f7a86'));
  wins(c, u1, v0 + hv * 0.04, hu * 0.82, v1 - hv * 0.02, Y0, 1, [1], { bays: 3 });
  roundStack(c, hu * 0.66, -hv * 0.22, Y0, 0.48 * k, 0.036, '#b4624a');
  glow(c, hu * 0.5, Y0 + 0.078, v1 - hv * 0.02 + 0.008, 0.026, 0.016, 0.012, '#ffc070');
  // water channel and drying frames on the right
  mat(c, hu * 0.58, -hv * 0.1, hu * 0.72, hv * 0.9, '#4f93b4');
  for (const u of [0.57, 0.73]) block(c, hu * u - 0.008, -hv * 0.1, hu * u + 0.008, hv * 0.9, Y0, 0.018, '#b9ae96', '#d3cab4');
  for (let i = 0; i < 3; i++) {
    const v = hv * (0.12 + i * 0.28);
    for (const u of [0.77, 0.9]) f.box(s, hu * u, Y0, v, 0.01, 0.11, 0.01, c.col('#8a6a45'));
    beam(c, [hu * 0.77, Y0 + 0.106, v], [hu * 0.9, Y0 + 0.106, v], '#8a6a45', 0.003);
    f.face(s, hu * 0.835, v + 0.006, 0, 1, -hu * 0.055, hu * 0.055, Y0 + 0.03, Y0 + 0.103, c.col('#fbfaf4'));
    f.face(s, hu * 0.835, v - 0.006, 0, -1, -hu * 0.055, hu * 0.055, Y0 + 0.03, Y0 + 0.103, c.col('#fbfaf4'));
  }
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.2, -hv * 0.24, Y0, c.col('#7a5a3c'), c.col('#fbfaf4'));
    lampPost(f, hu * 0.46, hv * 0.86, Y0, 0.1, c.on);
  });
}

/** West-of-England cloth mill: hipped brick mill with stair turret over a yard of tenter frames of dyed cloth. */
function buildTenterMill(lot: Lot): void {
  const c = mk(lot, 5719);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9ea170');
  const u0 = -hu * 0.86, u1 = hu * 0.36, v0 = -hv * 0.86, v1 = -hv * 0.36, h = FLOOR_H * 2.55;
  block(c, u0, v0, u1, v1, Y0, h, '#a8503c', '#8f8a80');
  f.hip(s, (u0 + u1) / 2, Y0 + h, (v0 + v1) / 2, u1 - u0 + 0.014, v1 - v0 + 0.014, 0.11 * k, c.col('#5f6a76'));
  wins(c, u0, v0, u1, v1, Y0, 3, [0, 3], { bays: 9, lintel: c.col('#e8dfc6') }, FLOOR_H * 0.82);
  // stair turret with cupola
  const tu = u1 + hu * 0.09;
  block(c, u1, v0 + hv * 0.06, u1 + hu * 0.18, v1 + hv * 0.03, Y0, h + 0.07, '#b35a40', '#e8dfc6');
  wins(c, u1, v0 + hv * 0.06, u1 + hu * 0.18, v1 + hv * 0.03, Y0, 3, [0], { bays: 1 }, FLOOR_H * 0.9);
  drum(c, tu, Y0 + h + 0.07, (v0 + v1) / 2, hu * 0.065, 0.055, '#e8dfc6', '#e8dfc6', 8);
  f.dome(s, tu, Y0 + h + 0.126, (v0 + v1) / 2, hu * 0.075, c.col('#4f8a7c'), 8, 3, 0.9);
  // dye house
  block(c, hu * 0.6, -hv * 0.8, hu * 0.9, -hv * 0.2, Y0, FLOOR_H * 1.1, '#c1684a', '#8f8a80');
  f.gable(s, hu * 0.75, Y0 + FLOOR_H * 1.1, -hv * 0.5, hu * 0.3, hv * 0.6, 0.07, c.col('#6f7a86'), false, 0.012);
  wins(c, hu * 0.6, -hv * 0.8, hu * 0.9, -hv * 0.2, Y0, 1, [1], { bays: 3 });
  roundStack(c, hu * 0.75, -hv * 0.06, Y0, 0.42 * k, 0.032, '#a8503c');
  // tenter frames
  const dyes = ['#2f5fa8', '#c23b32', '#d9a52f', '#3f8c62', '#7a4a94'];
  const rot = Math.floor(lot.r(5720) * 5);
  for (let i = 0; i < 4; i++) {
    const v = hv * (-0.08 + i * 0.27);
    const a = -hu * 0.84, b = hu * (0.6 - (i % 2) * 0.12);
    for (let j = 0; j <= 4; j++) f.box(s, a + ((b - a) * j) / 4, Y0, v, 0.012, 0.104, 0.012, c.col('#7a5a3c'));
    beam(c, [a, Y0 + 0.106, v], [b, Y0 + 0.106, v], '#8a6a45', 0.004);
    const col = c.col(dyes[(i + rot) % dyes.length]);
    const m = (a + b) / 2, hw = (b - a) / 2 - 0.01;
    f.face(s, m, v + 0.009, 0, 1, -hw, hw, Y0 + 0.028, Y0 + 0.098, col);
    f.face(s, m, v - 0.009, 0, -1, -hw, hw, Y0 + 0.028, Y0 + 0.098, col);
  }
  glow(c, -hu * 0.24, Y0 + 0.09, v1 + 0.012, 0.022, 0.018, 0.012, '#ffc070');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.74, hv * 0.34, Y0, c.col('#7a5a3c'), c.col('#c23b32'));
    lampPost(f, hu * 0.82, hv * 0.8, Y0, 0.1, c.on);
  });
}

/** Engine roundhouse: a half-ring of stalls facing a turntable, with a saddle-tank engine and water tower. */
function buildRoundhouseDepot(lot: Lot): void {
  const c = mk(lot, 5721);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8d8679');
  // the short side sizes the fan: from the long one, a 2x1 depot put the turntable on the next lot
  const R1 = Math.min(hu, hv) * 0.9, R0 = R1 * 0.54, cv = -hv * 0.94 + R1;
  const seg = 7, da = Math.PI / seg, h = 0.12 * k;
  annulus(c, 0, cv, R0, R1, Math.PI, Math.PI * 2, seg, Y0, Y0 + h, Y0 + h + 0.055, '#b4563e', '#66717d');
  for (let i = 0; i < seg; i++) {
    const a = Math.PI + (i + 0.5) * da, ca = Math.cos(a), sa = Math.sin(a);
    const ai = R0 * Math.cos(da / 2), ao = R1 * Math.cos(da / 2);
    const w = R0 * Math.sin(da / 2) * 1.4;
    arch(c, ca * ai, cv + sa * ai, -ca, -sa, w, Y0, h * 0.5, '#3f4a44', 0.004);
    glass(c, ca * ao, cv + sa * ao, ca, sa, -R1 * 0.06, R1 * 0.06, Y0 + 0.03, Y0 + h * 0.82, '#8fb4c8');
    const mr = (R0 + R1) / 2;
    f.box(s, ca * mr, Y0 + h + 0.014, cv + sa * mr, 0.036, 0.05, 0.036, c.col('#d8d2c2'), { top: c.col('#4a4f55') });
    if (i % 2 === 0) glow(c, ca * (ai - 0.008), Y0 + h * 0.86, cv + sa * (ai - 0.008), 0.018, 0.012, 0.018, '#ffc070');
  }
  // turntable, stall roads and the approach track
  const rt = R0 * 0.62;
  drum(c, 0, Y0, cv, rt * 1.12, 0.005, '#b9ae96', '#b9ae96', 20);
  drum(c, 0, Y0 + 0.005, cv, rt, 0.004, '#575d66', '#575d66', 20);
  f.box(s, 0, Y0 + 0.009, cv, 0.052, 0.012, rt * 1.96, c.col('#8a6a45'), { top: c.col('#a98a62') });
  for (const d of [-0.013, 0.013]) f.box(f.b.m, d, Y0 + 0.021, cv, 0.006, 0.006, rt * 1.9, c.col('#c3ccd4'));
  for (let i = 0; i < seg; i++) {
    if (i === 3) continue;
    const a = Math.PI + (i + 0.5) * da;
    beam(c, [Math.cos(a) * rt * 1.16, Y0 + 0.004, cv + Math.sin(a) * rt * 1.16], [Math.cos(a) * R0 * 0.92, Y0 + 0.004, cv + Math.sin(a) * R0 * 0.92], '#aeb8c2', 0.0035);
  }
  track(c, cv + rt * 1.16, hv * 0.94, 0, false);
  // saddle-tank engine on the bridge
  f.hcylV(s, cv - rt * 0.5, cv + rt * 0.24, 0, Y0 + 0.056, 0.026, c.col('#2f7a52'), 10);
  f.box(s, 0, Y0 + 0.027, cv - rt * 0.06, 0.04, 0.012, rt * 1.2, c.col('#3f444a'));
  f.box(s, 0, Y0 + 0.039, cv + rt * 0.44, 0.052, 0.062, rt * 0.34, c.col('#c23b32'), { top: c.col('#3f444a') });
  f.cyl(s, 0, Y0 + 0.078, cv - rt * 0.38, 0.009, 0.03, c.col('#3f444a'), 8, 0.012);
  // water tower and coal stage
  const wu = -hu * 0.62, wv = hv * 0.55;
  for (const du of [-1, 1]) for (const dv of [-1, 1]) f.box(s, wu + du * 0.04, Y0, wv + dv * 0.04, 0.012, 0.15 * k, 0.012, c.col('#5c6670'));
  drum(c, wu, Y0 + 0.15 * k, wv, hu * 0.15, 0.09, '#8c5a44', '#b9ae96', 12);
  drum(c, wu, Y0 + 0.15 * k + 0.09, wv, hu * 0.16, 0.035, '#5f6a76', '#5f6a76', 12, 0);
  block(c, hu * 0.42, hv * 0.4, hu * 0.86, hv * 0.8, Y0, 0.05, '#7a5a3c', '#4f545b');
  drum(c, hu * 0.64, Y0 + 0.05, hv * 0.6, hu * 0.16, 0.055, '#5c616a', '#5c616a', 10, 0);
  detail(f, () => {
    if (boarded) return;
    propBarrel(f, hu * 0.3, hv * 0.72, Y0, c.col('#8c6a44'));
    lampPost(f, -hu * 0.24, hv * 0.82, Y0, 0.11, c.on);
  });
}

/** Coal drops: an arcaded brick viaduct carrying hopper wagons that discharge through chutes to the carts below. */
function buildCoalDrops(lot: Lot): void {
  const c = mk(lot, 5722);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f877a');
  const v0 = -hv * 0.66, v1 = -hv * 0.08, H = 0.19 * k;
  block(c, -hu * 0.9, v0, hu * 0.9, v1, Y0, H, '#c9a05e', '#8f8a80');
  block(c, -hu * 0.92, v0 - hv * 0.02, hu * 0.92, v1 + hv * 0.02, Y0 + H, 0.018, '#e0d6bd', '#a49d8e');
  for (let i = 0; i < 5; i++) {
    const u = -hu * 0.72 + i * hu * 0.36;
    arch(c, u, v1, 0, 1, hu * 0.27, Y0, H * 0.36, '#e8dfc6', 0.003);
    arch(c, u, v1, 0, 1, hu * 0.21, Y0, H * 0.33, '#3f3a36', 0.006);
    if (i % 2 === 0) glow(c, u, Y0 + H * 0.5, v1 + 0.012, 0.018, 0.016, 0.01, '#ffb454');
    // timber chute out of every other arch
    if (i % 2 === 1) {
      f.quad(s, [u - 0.03, Y0 + 0.04, v1 + 0.11], [u + 0.03, Y0 + 0.04, v1 + 0.11], [u + 0.03, Y0 + H * 0.66, v1 + 0.01], [u - 0.03, Y0 + H * 0.66, v1 + 0.01], c.col('#8a6a45'));
      f.box(s, u, Y0, v1 + 0.1, 0.012, 0.04, 0.012, c.col('#6c5138'));
    }
  }
  const dy = Y0 + H + 0.018, tv = (v0 + v1) / 2;
  track(c, -hu * 0.9, hu * 0.9, tv, true, dy);
  // drop shed roof over the western half
  for (const u of [-0.84, -0.46, -0.08]) for (const v of [v0 + 0.02, v1 - 0.02]) f.box(s, hu * u, dy, v, 0.014, 0.12 * k, 0.014, c.col('#5c6670'));
  f.gable(s, -hu * 0.46, dy + 0.12 * k, tv, hu * 0.84, v1 - v0, 0.085 * k, c.col('#6c7783'), true, 0.012);
  for (let i = 0; i < 3; i++) {
    const u = hu * (0.14 + i * 0.27);
    f.box(s, u, dy + 0.018, tv, hu * 0.2, 0.05, 0.055, c.col(i === 1 ? '#a94f38' : '#4f7a94'));
    f.box(s, u, dy + 0.068, tv, hu * 0.16, 0.014, 0.042, c.col('#53575f'));
    f.box(s, u, dy + 0.008, tv, hu * 0.16, 0.01, 0.04, c.col('#3f444a'));
  }
  // coal bays in front and weigh office
  for (let i = 0; i < 4; i++) block(c, -hu * 0.84 + i * hu * 0.34, hv * 0.34, -hu * 0.82 + i * hu * 0.34, hv * 0.72, Y0, 0.05, '#a9815a', '#c9a678');
  for (let i = 0; i < 3; i++) drum(c, -hu * 0.66 + i * hu * 0.34, Y0, hv * 0.53, hu * 0.13, 0.06, i % 2 ? '#646870' : '#575b63', '#575b63', 10, 0);
  block(c, hu * 0.52, hv * 0.42, hu * 0.86, hv * 0.78, Y0, FLOOR_H, '#b4624a', '#8f8a80');
  f.hip(s, hu * 0.69, Y0 + FLOOR_H, hv * 0.6, hu * 0.36, hv * 0.38, 0.07, c.col('#5f6a76'));
  wins(c, hu * 0.52, hv * 0.42, hu * 0.86, hv * 0.78, Y0, 1, [0, 1], { bays: 2 });
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.36, hv * 0.16, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    propCart(f, hu * 0.36, hv * 0.14, Y0, c.col('#7a5a3c'), c.col('#4f5359'));
    lampPost(f, -hu * 0.86, hv * 0.84, Y0, 0.1, c.on);
  });
  flood(c, hu * 0.9, hv * 0.16, 0.24);
}

/** Over-water transhipment shed: a warehouse straddling a canal arm on two wings so boats unload indoors. */
function buildOverWaterShed(lot: Lot): void {
  const c = mk(lot, 5723);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9b9384');
  mat(c, -hu * 0.26, -hv * 0.94, hu * 0.26, hv * 0.94, '#3f86a8');
  for (const d of [-1, 1]) block(c, d * hu * 0.26 - 0.012, -hv * 0.94, d * hu * 0.26 + 0.012, hv * 0.94, Y0, 0.022, '#c9c1ae', '#e0d8c4');
  const v0 = -hv * 0.78, v1 = hv * 0.16, lh = 0.13 * k, uh = 0.13 * k;
  for (const [a, b] of [[-0.78, -0.29], [0.29, 0.78]] as [number, number][]) {
    block(c, hu * a, v0, hu * b, v1, Y0, lh, '#a9553f', '#8f8a80');
    arch(c, (hu * (a + b)) / 2, v1, 0, 1, hu * 0.24, Y0, lh * 0.42, '#3f4a50', 0.004);
    glow(c, (hu * (a + b)) / 2, Y0 + lh * 0.82, v1 + 0.009, 0.02, 0.012, 0.012, '#ffc070');
  }
  block(c, -hu * 0.8, v0 - hv * 0.015, hu * 0.8, v1 + hv * 0.015, Y0 + lh, uh, '#bd654c', '#8f8a80');
  wins(c, -hu * 0.8, v0 - hv * 0.015, hu * 0.8, v1 + hv * 0.015, Y0 + lh, 1, [1, 3], { bays: 7, lintel: c.col('#e0d6bd') }, uh);
  wins(c, hu * 0.24, v0 - hv * 0.015, hu * 0.8, v1 + hv * 0.015, Y0 + lh, 1, [0], { bays: 3, lintel: c.col('#e0d6bd') }, uh);
  wins(c, -hu * 0.8, v0 - hv * 0.015, -hu * 0.24, v1 + hv * 0.015, Y0 + lh, 1, [0], { bays: 3, lintel: c.col('#e0d6bd') }, uh);
  const top = Y0 + lh + uh;
  f.gable(s, 0, top, (v0 + v1) / 2, hu * 1.6, v1 - v0 + hv * 0.03, 0.14 * k, c.col('#5f6a76'), false, 0.016);
  // hoist gable over the water
  door(c, 0, v1 + hv * 0.015, 0, 1, hu * 0.2, Y0 + lh + 0.012, uh * 0.7, '#4f7f6c', 0.006);
  f.rbox(s, -0.009, v1 + hv * 0.015, 0.009, v1 + hv * 0.15, top + 0.012, 0.014, c.col('#4f3f31'));
  detail(f, () => f.box(f.b.m, 0, Y0 + 0.08, v1 + hv * 0.13, 0.004, top + 0.012 - Y0 - 0.08, 0.004, c.col('#4f545b')));
  // narrowboat with cargo
  f.rbox(s, -hu * 0.11, hv * 0.24, hu * 0.11, hv * 0.76, Y0 + 0.003, 0.028, c.col('#2f4f6c'), { top: c.col('#c8442f') });
  f.tri(s, [-hu * 0.11, Y0 + 0.031, hv * 0.76], [hu * 0.11, Y0 + 0.031, hv * 0.76], [0, Y0 + 0.031, hv * 0.9], c.col('#c8442f'));
  for (let i = 0; i < 3; i++) f.box(s, 0, Y0 + 0.031, hv * (0.34 + i * 0.13), hu * 0.15, 0.022, hv * 0.09, c.col(i === 1 ? '#d8b96a' : '#b08a5c'));
  f.box(s, 0, Y0 + 0.031, hv * 0.72, hu * 0.14, 0.04, hv * 0.06, c.col('#e8dfc6'), { top: c.col('#2f4f6c') });
  // quay crane and goods
  f.cyl(s, hu * 0.46, Y0, hv * 0.56, 0.022, 0.05, c.col('#4f545b'), 8);
  f.box(s, hu * 0.46, Y0 + 0.05, hv * 0.56, 0.016, 0.12, 0.016, c.col('#c8442f'));
  beam(c, [hu * 0.46, Y0 + 0.17, hv * 0.56], [hu * 0.2, Y0 + 0.2, hv * 0.56], '#c8442f', 0.006);
  sacks(c, -hu * 0.68, hv * 0.4, 7, '#d8caa0');
  detail(f, () => {
    for (let i = 0; i < 3; i++) propBarrel(f, hu * (0.6 + i * 0.1), hv * 0.34, Y0, c.col('#8c6a44'));
    propBollards(f, [[-hu * 0.33, hv * 0.5], [-hu * 0.33, hv * 0.8], [hu * 0.33, hv * 0.8]], Y0, c.col('#4f545b'));
    if (boarded) return;
    propCart(f, -hu * 0.56, hv * 0.7, Y0, c.col('#7a5a3c'), c.col('#b08a5c'));
    lampPost(f, hu * 0.84, hv * 0.8, Y0, 0.11, c.on);
  });
}

/** Carriers' wagon yard: stable ranges and hay lofts round a court with a clock tower and canvas-tilt wagons. */
function buildCarriersYard(lot: Lot): void {
  const c = mk(lot, 5724);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#968d7c');
  const h = FLOOR_H * 1.55, roof = '#8f4a38';
  block(c, -hu * 0.9, -hv * 0.9, hu * 0.9, -hv * 0.52, Y0, h, '#c9b184', '#8f8a80');
  f.gable(s, 0, Y0 + h, -hv * 0.71, hu * 1.8, hv * 0.38, 0.085 * k, c.col(roof), true, 0.01);
  for (const [a, b] of [[-0.9, -0.54], [0.54, 0.9]] as [number, number][]) {
    block(c, hu * a, -hv * 0.52, hu * b, hv * 0.38, Y0, h * 0.82, '#bfa678', '#8f8a80');
    f.gable(s, (hu * (a + b)) / 2, Y0 + h * 0.82, -hv * 0.07, hu * (b - a), hv * 0.9, 0.075 * k, c.col('#a3563e'), false, 0.01);
  }
  wins(c, -hu * 0.9, -hv * 0.52, -hu * 0.54, hv * 0.38, Y0, 1, [3], { bays: 4 });
  wins(c, hu * 0.54, -hv * 0.52, hu * 0.9, hv * 0.38, Y0, 1, [1], { bays: 4 });
  for (let i = 0; i < 3; i++) {
    const v = -hv * 0.36 + i * hv * 0.27;
    arch(c, -hu * 0.54, v, 1, 0, hv * 0.15, Y0, 0.045, '#4f6f54', 0.004);
    arch(c, hu * 0.54, v, -1, 0, hv * 0.15, Y0, 0.045, '#4f6f54', 0.004);
  }
  for (const u of [-0.4, -0.24, 0.24, 0.4]) {
    arch(c, hu * u, -hv * 0.52, 0, 1, Math.min(0.1, hu * 0.12), Y0, 0.05, '#4f6f54', 0.004);
    door(c, hu * u, -hv * 0.52, 0, 1, hu * 0.08, Y0 + 0.11, 0.038, '#5a4a3c', 0.004);
  }
  // clock tower over the back range
  const tw = hu * 0.24, ty = 0.38 * k;
  f.box(s, 0, Y0, -hv * 0.64, tw, ty, hv * 0.3, c.col('#d8c398'), { top: c.col('#e8dfc6') });
  arch(c, 0, -hv * 0.49, 0, 1, hu * 0.13, Y0, 0.07, '#3f3a36', 0.004);
  clockFace(f, 0, -hv * 0.49, 0, 1, Y0 + ty - 0.065, hu * 0.065, c.on);
  f.hip(s, 0, Y0 + ty, -hv * 0.64, tw + 0.026, hv * 0.3 + 0.026, 0.13 * k, c.col('#5d7f94'));
  drum(c, 0, Y0 + ty + 0.11 * k, -hv * 0.64, 0.006, 0.06, '#d9a638', '#d9a638', 6);
  // tilt wagons and horses in the court
  for (const [u, v] of [[-0.22, 0.02], [0.2, -0.16]] as [number, number][]) {
    f.box(s, hu * u, Y0 + 0.026, hv * v, hu * 0.3, 0.022, 0.064, c.col('#a8442f'));
    f.barrelU(s, hu * u - hu * 0.13, hu * u + hu * 0.13, hv * v - 0.032, hv * v + 0.032, Y0 + 0.048, 0.045, c.col('#e8e1cc'), 8, 0, c.col('#8a6a45'));
    for (const du of [-0.1, 0.1]) for (const dv of [-0.042, 0.035]) f.hcylV(s, hv * v + dv, hv * v + dv + 0.006, hu * u + hu * du, Y0 + 0.022, 0.022, c.col('#5a4030'), 8);
    beast(c, hu * u + hu * 0.24, hv * v, 1, '#6c4a34');
  }
  // front wall, gate piers and lamps
  for (const d of [-1, 1]) {
    block(c, d > 0 ? hu * 0.3 : -hu * 0.9, hv * 0.76, d > 0 ? hu * 0.9 : -hu * 0.3, hv * 0.84, Y0, 0.07, '#c9b184', '#e0d6bd');
    f.box(s, d * hu * 0.3, Y0, hv * 0.8, hu * 0.08, 0.13, hv * 0.12, c.col('#d8c398'), { top: c.col('#8f4a38') });
    glow(c, d * hu * 0.3, Y0 + 0.132, hv * 0.8, 0.018, 0.02, 0.018, '#ffb85a');
  }
  sacks(c, -hu * 0.36, hv * 0.52, 7, '#d8b96a');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.26, hv * 0.48, Y0, c.col('#7a5a3c'), c.col('#d8b96a'));
    for (let i = 0; i < 3; i++) propBarrel(f, hu * (-0.02 + i * 0.09), hv * 0.62, Y0, c.col('#8c6a44'));
  });
}

/** Car body works: two ranges of gabled erecting bays facing a sunken transfer table that shuttles tram bodies. */
function buildTransferTableWorks(lot: Lot): void {
  const c = mk(lot, 5725);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9a9488');
  const v0 = -hv * 0.84, v1 = hv * 0.7, bays4 = 4, step = (v1 - v0) / bays4;
  const h = 0.14 * k;
  for (const [a, b, side] of [[-0.9, -0.34, 1], [0.34, 0.9, 3]] as [number, number, number][]) {
    const um = (hu * (a + b)) / 2;
    block(c, hu * a, v0, hu * b, v1, Y0, h, '#b86048', '#8f8a80');
    for (let i = 0; i < bays4; i++) {
      const vm = v0 + (i + 0.5) * step;
      f.gable(s, um, Y0 + h, vm, hu * (b - a), step - 0.006, 0.075 * k, c.col('#66717d'), true, 0.002);
      door(c, hu * (side === 1 ? b : a), vm, side === 1 ? 1 : -1, 0, step * 0.55, Y0, h * 0.7, '#3f5a50', 0.004);
    }
    wins(c, hu * a, v0, hu * b, v1, Y0, 1, [0, side === 1 ? 3 : 1], { bays: side === 1 ? 8 : 8, winH: 0.075, lintel: c.col('#e0d6bd') });
    glow(c, um, Y0 + h * 0.86, v1 + 0.009, 0.024, 0.014, 0.012, '#ffc070');
  }
  // transfer pit, rails and table with a tram body
  mat(c, -hu * 0.26, v0, hu * 0.26, v1, '#5f646c');
  for (const u of [-0.18, 0, 0.18]) track(c, v0 + 0.01, v1 - 0.01, hu * u, false, Y0 + 0.003);
  const tv = v0 + step * (1 + Math.floor(lot.r(5726) * 3));
  block(c, -hu * 0.24, tv - 0.05, hu * 0.24, tv + 0.05, Y0 + 0.014, 0.016, '#d9a638', '#e8bd52');
  f.rbox(s, -hu * 0.19, tv - 0.032, hu * 0.19, tv + 0.032, Y0 + 0.03, 0.062, c.col('#2f7a52'), { top: c.col('#e8e1cc') });
  f.rbox(s, -hu * 0.15, tv - 0.024, hu * 0.15, tv + 0.024, Y0 + 0.092, 0.012, c.col('#e8e1cc'));
  glass(c, 0, tv + 0.032, 0, 1, -hu * 0.16, hu * 0.16, Y0 + 0.058, Y0 + 0.084, '#9cc4dc', 0.003);
  // boiler house and stack at the back, wheel sets in the yard
  block(c, -hu * 0.2, -hv * 0.94, hu * 0.2, v0 - 0.01, Y0, h * 0.8, '#a9553f', '#8f8a80');
  roundStack(c, 0, -hv * 0.9, Y0 + h * 0.8, 0.34 * k, 0.026, '#b86048');
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const u = -hu * 0.62 + i * hu * 0.14;
      f.hcylV(s, hv * 0.8, hv * 0.806, u, Y0 + 0.022, 0.022, c.col('#575d66'), 8);
      f.hcylV(s, hv * 0.86, hv * 0.866, u, Y0 + 0.022, 0.022, c.col('#575d66'), 8);
    }
    if (boarded) return;
    lorry(f, hu * 0.5, hv * 0.83, Y0, true, c.col('#7a6a4e'), c.col('#2f7a52'));
    lampPost(f, hu * 0.14, hv * 0.84, Y0, 0.11, c.on);
  });
}

/** Airship works: a great parabolic ribbed hangar with its doors rolled back on an airship nose, and a mast. */
function buildAirshipHangar(lot: Lot): void {
  const c = mk(lot, 5727);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#9b978c');
  const u0 = -hu * 0.86, u1 = hu * 0.4, v0 = -hv * 0.9, v1 = hv * 0.3, um = (u0 + u1) / 2, rise = 0.4 * k;
  const sy = Y0 + 0.035;
  block(c, u0, v0, u1, v1, Y0, sy - Y0, '#8d5446', '#8f8a80');
  f.barrelV(s, u0, u1, v0, v1, sy, rise, c.col('#aab4bd'), 14, 0, c.col('#c9bfa6'));
  for (let i = 0; i < 4; i++) {
    const a = v0 + hv * 0.03 + (i * (v1 - v0 - hv * 0.1)) / 3;
    f.barrelV(s, u0 - 0.011, u1 + 0.011, a, a + 0.018, sy, rise * (1 + 0.022 / (u1 - u0)), c.col('#6f7a86'), 14);
  }
  // open doorway with the nose of an airship
  const rw = (u1 - u0) * 0.36;
  const p = (a: number): V3 => [um + Math.cos(a) * rw, sy + Math.sin(a) * rise * 0.82, v1 + 0.004];
  for (let i = 0; i < 10; i++) f.tri(s, [um, sy, v1 + 0.004], p((i / 10) * Math.PI), p(((i + 1) / 10) * Math.PI), c.col('#3f4650'));
  f.face(s, um, v1, 0, 1, -rw, rw, Y0, sy, c.col('#3f4650'), 0, 0.004);
  f.ellipsoid(s, um, Y0 + 0.17 * k, v1 + hv * 0.03, rw * 0.72, 0.11 * k, hv * 0.3, c.col('#e4e6e2'), 14, 8);
  glow(c, um, Y0 + 0.17 * k, v1 + hv * 0.33 + 0.004, 0.022, 0.022, 0.012, '#ffd27a');
  for (const d of [-1, 1]) {
    f.box(s, um + d * (rw + hu * 0.09), Y0, v1 + 0.022, hu * 0.14, 0.2 * k, 0.018, c.col('#7d8a96'), { top: c.col('#d9a638') });
    glow(c, um + d * (rw + hu * 0.09), Y0 + 0.2 * k + 0.002, v1 + 0.022, 0.016, 0.014, 0.016, '#ffc070');
  }
  // gas shop annex, mooring mast and ground handling
  block(c, hu * 0.5, -hv * 0.8, hu * 0.88, -hv * 0.06, Y0, FLOOR_H * 1.3, '#b4624a', '#8f8a80');
  roofEdge(f, hu * 0.5, -hv * 0.8, hu * 0.88, -hv * 0.06, Y0 + FLOOR_H * 1.3 + 0.003, 0.018, c.col('#e0d6bd'));
  wins(c, hu * 0.5, -hv * 0.8, hu * 0.88, -hv * 0.06, Y0, 1, [0, 1], { bays: 4, winH: 0.085 });
  for (let i = 0; i < 3; i++) f.hcylV(s, -hv * 0.72, -hv * 0.2, hu * (0.57 + i * 0.12), Y0 + FLOOR_H * 1.3 + 0.026, 0.022, c.col('#c8ccd0'), 8);
  const mu = hu * 0.7, mv = hv * 0.56, mh = 0.46 * k;
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) beam(c, [mu + du * 0.045, Y0, mv + dv * 0.045], [mu + du * 0.008, Y0 + mh, mv + dv * 0.008], '#c8442f', 0.005);
  drum(c, mu, Y0 + mh * 0.5, mv, 0.032, 0.01, '#e8e4d8', '#e8e4d8', 8);
  drum(c, mu, Y0 + mh, mv, 0.026, 0.022, '#e8e4d8', '#c8442f', 8);
  glow(c, mu, Y0 + mh + 0.024, mv, 0.014, 0.014, 0.014, '#ff5a3c', 2.9);
  mat(c, -hu * 0.74, hv * 0.62, hu * 0.36, hv * 0.68, '#e8e1cc');
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.52, hv * 0.8, Y0, true, c.col('#6f7f5a'), c.col('#5a6a4a'));
    propCart(f, hu * 0.16, hv * 0.82, Y0, c.col('#7a5a3c'), c.col('#c8ccd0'));
    lampPost(f, -hu * 0.88, hv * 0.52, Y0, 0.11, c.on);
  });
}

/** Streamline soda works: rounded-end bottling hall with speed stripes and a giant soda bottle on the roof. */
function buildGiantBottleWorks(lot: Lot): void {
  const c = mk(lot, 5728);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a8a296');
  const accent = lot.r(5729) < 0.5 ? '#c8382f' : '#2f8a7a';
  const u0 = -hu * 0.82, u1 = hu * 0.36, v0 = -hv * 0.62, v1 = hv * 0.14, vm = (v0 + v1) / 2, h = FLOOR_H * 2;
  const R = (v1 - v0) / 2;
  const rr = Math.min(R, hu * 0.88 - u1);
  block(c, u0, v0, u1, v1, Y0, h, '#f0ead8', '#a49d8e');
  drum(c, u1, Y0, vm, rr, h + 0.028, '#f0ead8', '#a49d8e', 16);
  drumPanes(c, u1, vm, rr, Y0 + 0.04, Y0 + h * 0.4, 16, '#6f9bb8');
  drumPanes(c, u1, vm, rr, Y0 + h * 0.62, Y0 + h * 0.9, 16, '#6f9bb8');
  const fe = u1 - 0.012, m = (u0 + fe) / 2, hw = (fe - u0) / 2;
  glass(c, m, v1, 0, 1, -hw + 0.03, hw, Y0 + 0.04, Y0 + h * 0.4, '#6f9bb8');
  glass(c, m, v1, 0, 1, -hw + 0.03, hw, Y0 + h * 0.62, Y0 + h * 0.9, '#6f9bb8');
  for (const t of [0.46, 0.52, 0.96]) f.face(s, m, v1, 0, 1, -hw, hw, Y0 + h * t, Y0 + h * t + 0.008, c.col(accent), 0, 0.006);
  wins(c, u0, v0, u1, v1, Y0, 2, [3], { bays: 4 }, h / 2);
  // the bottle
  const bu = -hu * 0.34, br = hu * 0.13, by = Y0 + h;
  drum(c, bu, by, vm, br * 1.3, 0.025, '#d8d2c2', '#d8d2c2', 14);
  drum(c, bu, by + 0.025, vm, br, 0.14 * k, '#3f8c62', '#3f8c62', 14);
  drum(c, bu, by + 0.025 + 0.045 * k, vm, br + 0.006, 0.055 * k, '#f6f2e6', accent, 14);
  drum(c, bu, by + 0.025 + 0.14 * k, vm, br, 0.065 * k, '#3f8c62', '#3f8c62', 14, br * 0.36);
  drum(c, bu, by + 0.025 + 0.205 * k, vm, br * 0.36, 0.06 * k, '#57a878', '#57a878', 10, br * 0.32);
  drum(c, bu, by + 0.025 + 0.265 * k, vm, br * 0.44, 0.022, accent, accent, 10);
  glow(c, bu, by + 0.048 + 0.265 * k, vm, 0.012, 0.012, 0.012, '#ffd27a');
  // water tower block, sign and loading canopy
  block(c, hu * 0.02, v0 - hv * 0.2, hu * 0.34, v0 + hv * 0.06, Y0, h * 1.35, '#e4dbc4', accent);
  signBoard(f, u0 + hu * 0.34, v1, 0, 1, -hu * 0.24, hu * 0.24, Y0 + h * 0.66 + 0.072, Y0 + h * 0.66 + 0.122, c.col(accent), c.col('#f6f2e6'), 4, 0.008);
  block(c, -hu * 0.76, v1, hu * 0.02, v1 + hv * 0.16, Y0 + h * 0.43, 0.01, accent, '#f0ead8');
  for (const u of [-0.56, -0.28]) glow(c, hu * u, Y0 + h * 0.43 - 0.008, v1 + hv * 0.09, 0.026, 0.006, 0.02, '#ffd8a0', 2.75);
  // crate stacks and delivery lorries
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 1 + (i % 3); j++) f.box(s, hu * (0.44 + i * 0.12), Y0 + j * 0.028, hv * 0.34, hu * 0.09, 0.025, hv * 0.1, c.col(j % 2 ? '#d9a638' : accent), { top: c.col('#8c6a44') });
  }
  stripes(f, -hu * 0.8, hu * 0.2, hv * 0.5, hv * 0.9, Y0 + 0.002, 5, 0.008, c.col('#e8e1cc'));
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.5, hv * 0.7, Y0, false, c.col(accent), c.col('#f0ead8'));
    lorry(f, -hu * 0.08, hv * 0.7, Y0, false, c.col(accent), c.col('#f0ead8'));
    lampPost(f, hu * 0.82, hv * 0.8, Y0, 0.11, c.on);
  });
}

/** Radio valve works: cream deco frontage with a stepped centre tower and two lattice aerial masts on the roof. */
function buildRadioValveWorks(lot: Lot): void {
  const c = mk(lot, 5730);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a29c8e');
  const h = FLOOR_H * 2.1, v0 = -hv * 0.7, v1 = hv * 0.06;
  for (const d of [-1, 1]) {
    const a = d > 0 ? hu * 0.2 : -hu * 0.88, b = d > 0 ? hu * 0.88 : -hu * 0.2;
    block(c, a, v0, b, v1, Y0, h, '#eadfc2', '#98928a');
    roofEdge(f, a + 0.004, v0 + 0.004, b - 0.004, v1 - 0.004, Y0 + h + 0.003, 0.018, c.col('#3f7f86'));
    wins(c, a, v0, b, v1, Y0, 2, [0, d > 0 ? 1 : 3], { bays: 6, lintel: c.col('#3f7f86') }, h / 2);
  }
  block(c, -hu * 0.2, v0 + hv * 0.04, hu * 0.2, v1 + hv * 0.08, Y0, h + 0.09 * k, '#f4ead0', '#98928a');
  block(c, -hu * 0.13, v0 + hv * 0.16, hu * 0.13, v1 - hv * 0.02, Y0 + h + 0.09 * k, 0.07 * k, '#eadfc2', '#3f7f86');
  block(c, -hu * 0.065, v0 + hv * 0.26, hu * 0.065, v1 - hv * 0.12, Y0 + h + 0.16 * k, 0.06 * k, '#f4ead0', '#3f7f86');
  const fv = v1 + hv * 0.08;
  for (const u of [-0.11, 0, 0.11]) glass(c, hu * u, fv, 0, 1, -hu * 0.028, hu * 0.028, Y0 + 0.1, Y0 + h + 0.06 * k, '#6fa3b8');
  door(c, 0, fv, 0, 1, hu * 0.18, Y0, 0.07, '#2f4f56');
  block(c, -hu * 0.16, fv, hu * 0.16, fv + hv * 0.08, Y0 + 0.078, 0.012, '#3f7f86', '#eadfc2');
  glow(c, 0, Y0 + 0.071, fv + hv * 0.05, hu * 0.1, 0.006, 0.016, '#ffd8a0');
  // glass valve finial on the tower
  drum(c, 0, Y0 + h + 0.22 * k, (v0 + v1) / 2 + hv * 0.04, hu * 0.035, 0.02, '#575d66', '#575d66', 10);
  f.dome(f.b.s, 0, Y0 + h + 0.22 * k + 0.021, (v0 + v1) / 2 + hv * 0.04, hu * 0.033, c.col('#9fd0dc'), 10, 4, 2.2);
  // lattice masts with a wire between them
  const top = Y0 + 0.74 * k, mv = (v0 + v1) / 2 - hv * 0.08;
  for (const d of [-1, 1]) {
    const mu = d * hu * 0.62;
    for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) beam(c, [mu + du * 0.04, Y0 + h, mv + dv * 0.04], [mu + du * 0.007, top, mv + dv * 0.007], '#c8442f', 0.004);
    for (let i = 1; i < 4; i++) {
      const t = i / 4, w = 0.04 - 0.033 * t, y = Y0 + h + (top - Y0 - h) * t;
      f.box(s, mu, y, mv, w * 2 + 0.008, 0.007, w * 2 + 0.008, c.col(i % 2 ? '#e8e4d8' : '#c8442f'));
    }
    glow(c, mu, top, mv, 0.014, 0.016, 0.014, '#ff5a3c', 2.9);
  }
  beam(c, [-hu * 0.62, top - 0.02, mv], [hu * 0.62, top - 0.02, mv], '#6f7882', 0.0022);
  // goods shed behind the forecourt and staff cars
  mat(c, -hu * 0.86, hv * 0.5, hu * 0.86, hv * 0.9, '#77767a');
  detail(f, () => {
    stripes(f, -hu * 0.8, hu * 0.8, hv * 0.56, hv * 0.78, Y0 + 0.0045, 9, 0.006, c.col('#e4e1d6'));
    for (let i = 0; i < 4; i++) propPallet(f, -hu * 0.64 + i * hu * 0.11, hv * 0.3, Y0, c.col('#b08a5c'), 1 + (i % 2));
    if (boarded) return;
    car(f, -hu * 0.55, hv * 0.68, false, c.col('#2f5f8a'), Y0);
    car(f, hu * 0.1, hv * 0.68, false, c.col('#8a2f2f'), Y0);
    lorry(f, hu * 0.54, hv * 0.3, Y0, true, c.col('#eadfc2'), c.col('#3f7f86'));
  });
}

/** Serum institute: a pedimented laboratory with a white cupola between two stable wings and a horse paddock. */
function buildSerumInstitute(lot: Lot): void {
  const c = mk(lot, 5731);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b2a78e');
  const u0 = -hu * 0.44, u1 = hu * 0.44, v0 = -hv * 0.86, v1 = -hv * 0.32, h = FLOOR_H * 2.3;
  block(c, u0, v0, u1, v1, Y0, h, '#b0503e', '#8f8a80');
  f.hip(s, 0, Y0 + h, (v0 + v1) / 2, u1 - u0 + 0.016, v1 - v0 + 0.016, 0.1 * k, c.col('#4f6f7c'));
  wins(c, u0, v0, u1, v1, Y0, 3, [1, 3], { bays: 4, lintel: c.col('#eee8d8') }, h / 3);
  block(c, -hu * 0.17, v1 - hv * 0.02, hu * 0.17, v1 + hv * 0.07, Y0, h + 0.012, '#eee8d8', '#d8d0bc');
  f.gable(s, 0, Y0 + h + 0.012, v1 + hv * 0.025, hu * 0.34, hv * 0.09, 0.055 * k, c.col('#eee8d8'), false, 0.008);
  for (const d of [-1, 1]) wins(c, d > 0 ? hu * 0.17 : u0, v0, d > 0 ? u1 : -hu * 0.17, v1, Y0, 3, [0], { bays: 3, lintel: c.col('#eee8d8') }, h / 3);
  for (let i = 0; i < 3; i++) glass(c, -hu * 0.1 + i * hu * 0.1, v1 + hv * 0.07, 0, 1, -hu * 0.028, hu * 0.028, Y0 + 0.09, Y0 + h - 0.02, '#7fa9c4');
  door(c, 0, v1 + hv * 0.07, 0, 1, hu * 0.11, Y0, 0.07, '#2f4a54');
  const cy = Y0 + h + 0.09 * k, cv = (v0 + v1) / 2 - hv * 0.05;
  drum(c, 0, cy, cv, hu * 0.1, 0.08 * k, '#eee8d8', '#eee8d8', 8);
  drumPanes(c, 0, cv, hu * 0.1, cy + 0.02, cy + 0.065 * k, 8, '#8fb4c8');
  f.dome(s, 0, cy + 0.08 * k + 0.002, cv, hu * 0.11, c.col('#4f8a7c'), 12, 4, 0.9);
  glow(c, 0, cy + 0.082 * k + hu * 0.1, cv, 0.012, 0.022, 0.012, '#ffd27a');
  // stable wings with half doors
  for (const d of [-1, 1]) {
    const a = d > 0 ? hu * 0.56 : -hu * 0.9, b = d > 0 ? hu * 0.9 : -hu * 0.56;
    block(c, a, -hv * 0.62, b, hv * 0.4, Y0, FLOOR_H * 0.95, '#d8c9a4', '#8f8a80');
    f.gable(s, (a + b) / 2, Y0 + FLOOR_H * 0.95, -hv * 0.11, b - a, hv * 1.02, 0.07 * k, c.col('#a3503e'), false, 0.012);
    const face = d > 0 ? a : b;
    for (let i = 0; i < 4; i++) {
      const v = -hv * 0.48 + i * hv * 0.25;
      door(c, face, v, -d, 0, hv * 0.12, Y0, 0.038, '#2f5a46', 0.004);
      door(c, face, v, -d, 0, hv * 0.12, Y0 + 0.044, 0.03, '#2b2f34', 0.004);
    }
    wins(c, a, -hv * 0.62, b, hv * 0.4, Y0, 1, [0, d > 0 ? 1 : 3], { bays: 3, winH: 0.05 });
  }
  // paddock
  mat(c, -hu * 0.42, hv * 0.02, hu * 0.42, hv * 0.6, '#76a350');
  fence(f, -hu * 0.46, -hv * 0.02, hu * 0.46, hv * 0.64, 0.034, c.col('#e8e4d8'), hu * 0.22);
  beast(c, -hu * 0.2, hv * 0.2, 1, '#8c5a3a');
  beast(c, hu * 0.14, hv * 0.4, -1, '#d8cbb0');
  signBoard(f, 0, hv * 0.8, 0, 1, -hu * 0.22, hu * 0.22, Y0 + 0.03, Y0 + 0.085, c.col('#eee8d8'), c.col('#2f4a54'), 5, 0.006);
  block(c, -hu * 0.24, hv * 0.76, hu * 0.24, hv * 0.8, Y0, 0.09, '#b0503e', '#d8d0bc');
  detail(f, () => {
    if (boarded) return;
    propCart(f, hu * 0.64, hv * 0.66, Y0, c.col('#7a5a3c'), c.col('#d8b96a'));
    lampPost(f, -hu * 0.8, hv * 0.72, Y0, 0.1, c.on);
  });
}

/** Quonset fabrication shops: corrugated half-round huts with big roller doors, steel racks and a yard gantry. */
function buildQuonsetShops(lot: Lot): void {
  const c = mk(lot, 5732);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#96907f');
  const huts: [number, number, number, number, string][] = [
    [-0.9, -0.36, -0.86, 0.3, '#9fb0b8'],
    [-0.28, 0.26, -0.86, 0.06, '#8fa68a'],
    [0.34, 0.88, -0.86, -0.18, '#b8a890'],
  ];
  for (const [a, b, va, vb, hex] of huts) {
    const u0 = hu * a, u1 = hu * b, v0 = hv * va, v1 = hv * vb, um = (u0 + u1) / 2;
    const rise = (u1 - u0) * 0.52 * (0.8 + 0.2 * k);
    f.barrelV(s, u0, u1, v0, v1, Y0, rise, c.col(hex), 12, 0, c.col('#d8d2c2'));
    const n = Math.max(3, Math.round((v1 - v0) / 0.14));
    for (let i = 0; i < n; i++) {
      const a0 = v0 + 0.02 + (i * (v1 - v0 - 0.052)) / Math.max(1, n - 1);
      f.barrelV(s, u0 - 0.005, u1 + 0.005, a0, a0 + 0.012, Y0, rise * (1 + 0.01 / (u1 - u0)), shade(c.col(hex), 0.82), 12);
    }
    door(c, um, v1, 0, 1, (u1 - u0) * 0.5, Y0, rise * 0.6, '#4f5a66', 0.004);
    glass(c, um, v1, 0, 1, -(u1 - u0) * 0.14, (u1 - u0) * 0.14, Y0 + rise * 0.66, Y0 + rise * 0.8, '#8fb4c8', 0.006);
    glow(c, um, Y0 + rise * 0.62, v1 + 0.012, 0.022, 0.01, 0.012, '#ffc070');
    propVent(f, um, (v0 + v1) / 2, Y0 + rise + 0.004, c.col('#c8ccd0'));
  }
  // yard gantry over the steel stock
  const gu0 = -hu * 0.2, gu1 = hu * 0.84, gv = hv * 0.46, gh = 0.2 * k;
  for (const u of [gu0, gu1]) for (const d of [-1, 1]) beam(c, [u, Y0, gv + d * hv * 0.16], [u, Y0 + gh, gv], '#d9a638', 0.007);
  block(c, gu0 - 0.01, gv - 0.012, gu1 + 0.01, gv + 0.012, Y0 + gh, 0.022, '#d9a638', '#e8bd52');
  const tu = gu0 + (gu1 - gu0) * (0.25 + 0.5 * lot.r(5733));
  f.box(s, tu, Y0 + 0.09, gv, 0.008, gh - 0.09, 0.008, c.col('#575d66'));
  block(c, tu - hu * 0.13, gv - 0.012, tu + hu * 0.13, gv + 0.012, Y0 + 0.07, 0.02, '#9d5b3c', '#b8714c');
  for (let i = 0; i < 4; i++) f.hcylU(f.b.m, hu * 0.02, hu * 0.66, hv * (0.68 + i * 0.05), Y0 + 0.014, 0.011, c.col(i % 2 ? '#8a949e' : '#9d6e52'), 8);
  for (let i = 0; i < 3; i++) block(c, hu * (-0.82 + i * 0.16), hv * 0.56, hu * (-0.7 + i * 0.16), hv * 0.76, Y0, 0.012 + i * 0.012, '#7d8a96', '#aab4bd');
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.cyl(f.b.m, -hu * 0.82 + i * 0.026, Y0, hv * 0.42, 0.01, 0.06, c.col(i % 2 ? '#c8442f' : '#2f6fb0'), 8);
    if (boarded) return;
    propForklift(f, -hu * 0.34, hv * 0.62, Y0, 1, c.col('#d9a638'));
    lampPost(f, -hu * 0.86, hv * 0.84, Y0, 0.11, c.on);
  });
}

/** Road-salt domes: two shingled timber cones on concrete ring walls, with loading mouths and a gritter. */
function buildSaltDomes(lot: Lot): void {
  const c = mk(lot, 5734);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8c8a84');
  for (const [u, v, rr] of [[-0.42, -0.34, 0.44], [0.46, -0.52, 0.34]] as [number, number, number][]) {
    const du = hu * u, dv = hv * v, R = hu * rr, wh = 0.075 * k, ch = R * 0.95;
    drum(c, du, Y0, dv, R, wh, '#c8c4b8', '#b0aca0', 16);
    drum(c, du, Y0 + wh, dv, R * 1.04, ch * 0.34, '#9a7048', '#9a7048', 16, R * 0.72);
    drum(c, du, Y0 + wh + ch * 0.34, dv, R * 0.72, ch * 0.33, '#b0845a', '#b0845a', 16, R * 0.4);
    drum(c, du, Y0 + wh + ch * 0.67, dv, R * 0.4, ch * 0.33, '#9a7048', '#9a7048', 16, R * 0.08);
    drum(c, du, Y0 + wh + ch, dv, R * 0.12, 0.03, '#575d66', '#575d66', 8);
    glow(c, du, Y0 + wh + ch + 0.031, dv, 0.012, 0.012, 0.012, '#ffc070');
    // loading mouth
    block(c, du - R * 0.36, dv + R * 0.7, du + R * 0.36, dv + R * 1.1, Y0, wh + ch * 0.26, '#9a7048', '#5f6a76');
    door(c, du, dv + R * 1.1, 0, 1, R * 0.5, Y0, wh + ch * 0.17, '#3f3a36', 0.004);
    drum(c, du, Y0, dv + R * 1.1 + R * 0.22, R * 0.2, R * 0.14, '#e8e6e0', '#e8e6e0', 10, 0);
    glow(c, du + R * 0.3, Y0 + wh + ch * 0.2, dv + R * 1.1 + 0.008, 0.016, 0.014, 0.012, '#ffd27a');
  }
  // weigh office and salt blade rack
  block(c, hu * 0.54, hv * 0.3, hu * 0.88, hv * 0.62, Y0, FLOOR_H, '#e8e1cc', '#98928a');
  roofEdge(f, hu * 0.54, hv * 0.3, hu * 0.88, hv * 0.62, Y0 + FLOOR_H + 0.003, 0.016, c.col('#d9822f'));
  wins(c, hu * 0.54, hv * 0.3, hu * 0.88, hv * 0.62, Y0, 1, [0, 1], { bays: 3 });
  mat(c, hu * 0.04, hv * 0.4, hu * 0.42, hv * 0.9, '#55585e');
  for (let i = 0; i < 3; i++) f.box(s, hu * (-0.8 + i * 0.2), Y0, hv * 0.8, hu * 0.14, 0.035, 0.014, c.col('#d9822f'), { top: c.col('#3f444a') });
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.22, hv * 0.64, Y0, false, c.col('#d9822f'), c.col('#e8a04a'));
    f.quad(s, [hu * 0.14, Y0 + 0.006, hv * 0.86], [hu * 0.3, Y0 + 0.006, hv * 0.84], [hu * 0.3, Y0 + 0.042, hv * 0.83], [hu * 0.14, Y0 + 0.042, hv * 0.85], c.col('#e8c23a'));
    lampPost(f, -hu * 0.86, hv * 0.62, Y0, 0.11, c.on);
  });
  flood(c, hu * 0.02, -hv * 0.06, 0.26);
}

/* ============================================================================================ */
/* AGE III (minEra 4-5): automated, clean and recycling-era works                               */
/* ============================================================================================ */

/** Car works with two open delivery towers, new cars parked round every floor, beside a curved assembly hall. */
function buildDeliveryTowers(lot: Lot): void {
  const c = mk(lot, 5735);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b4b8ba');
  const paints = ['#c23b32', '#2f6fb0', '#e8e6e0', '#d9a638', '#3f8c62', '#575d66'];
  const rot = Math.floor(lot.r(5736) * 6);
  [[-0.54, 0.14, 8], [0.02, 0.36, 6]].forEach(([u, v, floors], t) => {
    const tu = hu * u, tv = hv * v, R = hu * 0.24, fh = 0.084 * k;
    drum(c, tu, Y0, tv, R * 1.1, 0.02, '#e4e6e8', '#e4e6e8', 12);
    drum(c, tu, Y0 + 0.02, tv, R * 0.2, floors * fh - 0.004, '#7d8a96', '#7d8a96', 8);
    for (let i = 0; i < floors; i++) {
      const y = Y0 + 0.02 + (i + 1) * fh;
      drum(c, tu, y - 0.01, tv, R, 0.01, '#eef0f2', '#c8ccd0', 12);
      for (let j = 0; j < 5; j++) {
        const a = (j / 5) * Math.PI * 2 + i * 0.5;
        if ((i + j + t) % 4 === 3) continue;
        f.box(s, tu + Math.cos(a) * R * 0.64, y - fh, tv + Math.sin(a) * R * 0.64, R * 0.3, 0.024, R * 0.3, c.col(paints[(i + j + rot) % paints.length]), { top: c.col('#dfe6ec') });
      }
    }
    const top = Y0 + 0.02 + floors * fh;
    for (let j = 0; j < 6; j++) {
      const a = ((j + 0.5) / 6) * Math.PI * 2;
      f.box(s, tu + Math.cos(a) * R * 0.98, Y0 + 0.02, tv + Math.sin(a) * R * 0.98, 0.01, top - Y0 - 0.02 + 0.03, 0.01, c.col('#8a949e'));
    }
    drum(c, tu, top + 0.028, tv, R * 1.06, 0.022, '#575d66', '#c8ccd0', 12);
    glow(c, tu, top + 0.051, tv, R * 0.5, 0.012, R * 0.5, '#8fe0ff', 2.7);
  });
  // assembly hall with a curved roof behind the towers
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.9, v1 = -hv * 0.3, h = 0.12 * k;
  block(c, u0, v0, u1, v1, Y0, h, '#d8dde2', '#aab4bd');
  f.barrelU(s, u0, u1, v0, v1, Y0 + h, 0.1 * k, c.col('#9fb4c4'), 10, 0, c.col('#c8ccd0'));
  for (let i = 0; i < 4; i++) f.barrelU(s, u0 + hu * 0.2 + i * hu * 0.44, u0 + hu * 0.2 + i * hu * 0.44 + 0.022, v0 - 0.004, v1 + 0.004, Y0 + h, 0.1 * k + 0.006, c.col('#eef0f2'), 10);
  glass(c, 0, v1, 0, 1, -hu * 0.82, hu * 0.82, Y0 + 0.026, Y0 + h - 0.02, '#6f9bb8');
  wins(c, u0, v0, u1, v1, Y0, 1, [1, 3], { bays: 3 });
  // collection lane
  mat(c, hu * 0.36, -hv * 0.22, hu * 0.88, hv * 0.9, '#6a6e74');
  detail(f, () => {
    stripes(f, hu * 0.42, hu * 0.82, -hv * 0.1, hv * 0.8, Y0 + 0.0045, 6, 0.006, c.col('#e8e6e0'));
    if (boarded) return;
    car(f, hu * 0.52, hv * 0.16, false, c.col(paints[rot]), Y0 + 0.002);
    car(f, hu * 0.72, hv * 0.56, false, c.col(paints[(rot + 2) % 6]), Y0 + 0.002);
    lampPost(f, hu * 0.8, hv * 0.84, Y0, 0.11, c.on);
  });
}

/** Ring chip fab: a white annular cleanroom with rooftop plant around a garden court and reflecting pool. */
function buildRingFab(lot: Lot): void {
  const c = mk(lot, 5737);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a9b0a4');
  const cv = -hv * 0.06, R1 = hu * 0.84, R0 = hu * 0.44, seg = 20, h = 0.15 * k;
  annulus(c, 0, cv, R0, R1, 0, Math.PI * 2, seg, Y0, Y0 + h, Y0 + h, '#e9edf0', '#c4ccd2');
  for (let i = 0; i < seg; i++) {
    const a = ((i + 0.5) / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const half = Math.PI / seg;
    const ao = R1 * Math.cos(half), ai = R0 * Math.cos(half);
    glass(c, ca * ao, cv + sa * ao, ca, sa, -R1 * Math.sin(half) * 0.84, R1 * Math.sin(half) * 0.84, Y0 + h * 0.3, Y0 + h * 0.66, '#5f94b4');
    glass(c, ca * ai, cv + sa * ai, -ca, -sa, -R0 * Math.sin(half) * 0.8, R0 * Math.sin(half) * 0.8, Y0 + h * 0.2, Y0 + h * 0.8, '#5f94b4');
    const mr = (R0 + R1) / 2;
    if (i % 2) f.box(s, ca * mr, Y0 + h, cv + sa * mr, hu * 0.08, 0.034, hu * 0.08, c.col('#9aa6b0'), { top: c.col('#dfe4e8') });
    else drum(c, ca * mr, Y0 + h, cv + sa * mr, hu * 0.045, 0.05, '#cfd6dc', '#575d66', 8);
    if (i % 4 === 1) glow(c, ca * (R1 - 0.02), Y0 + h + 0.004, cv + sa * (R1 - 0.02), 0.016, 0.01, 0.016, '#8fe0ff', 2.7);
  }
  // exhaust towers at the back
  for (const u of [-0.16, 0.02, 0.2]) roundStack(c, hu * u, cv - (R0 + R1) * 0.47, Y0 + h, (0.24 + Math.abs(u) * 0.3) * k, 0.022, '#cfd6dc', '#7d8a96');
  // court garden and pool
  drum(c, 0, Y0, cv, R0 * 0.86, 0.008, '#6fa04c', '#6fa04c', 20);
  drum(c, 0, Y0 + 0.008, cv, R0 * 0.46, 0.006, '#3f8fb4', '#3f8fb4', 16);
  glow(c, 0, Y0 + 0.014, cv, R0 * 0.14, 0.008, R0 * 0.14, '#8fe8ff', 2.6);
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.6;
      f.tree(Math.cos(a) * R0 * 0.64, cv + Math.sin(a) * R0 * 0.64, 0.1, ((i * 37) % 10) / 10, false, Y0 + 0.008);
    }
  });
  // entrance canopy
  const fv = cv + R1;
  block(c, -hu * 0.22, fv - 0.02, hu * 0.22, Math.min(hv * 0.92, fv + hv * 0.14), Y0 + h * 0.58, 0.012, '#575d66', '#eef0f2');
  for (const d of [-1, 1]) f.box(s, d * hu * 0.19, Y0, Math.min(hv * 0.9, fv + hv * 0.11), 0.012, h * 0.58, 0.012, c.col('#8a949e'));
  glow(c, 0, Y0 + h * 0.56, fv + hv * 0.06, hu * 0.16, 0.006, 0.016, '#e8f6ff', 2.75);
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.64, hv * 0.86, Y0, true, c.col('#e9edf0'), c.col('#3f7fa8'));
    lampPost(f, hu * 0.82, hv * 0.82, Y0, 0.11, c.on);
  });
}

/** Timber gridshell furniture mill: one undulating lattice roof over the machine floor, with a log yard. */
function buildGridshellMill(lot: Lot): void {
  const c = mk(lot, 5738);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a89c80');
  const u0 = -hu * 0.88, u1 = hu * 0.44, v0 = -hv * 0.84, v1 = hv * 0.32, nu = 12, nv = 6;
  const U = (i: number): number => u0 + ((u1 - u0) * i) / nu;
  const V = (j: number): number => v0 + ((v1 - v0) * j) / nv;
  const H = (i: number, j: number): number => Y0 + 0.09 * k + 0.13 * k * Math.sin((i / nu) * Math.PI * 2.1 + 0.25) ** 2 * (0.45 + 0.55 * Math.sin((j / nv) * Math.PI)) + 0.05 * k * Math.sin((j / nv) * Math.PI);
  const timber = c.col('#c99a62'), wall = c.col('#8a6446');
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      f.quad(s, [U(i), H(i, j + 1), V(j + 1)], [U(i + 1), H(i + 1, j + 1), V(j + 1)], [U(i + 1), H(i + 1, j), V(j)], [U(i), H(i, j), V(j)], (i + j) % 2 ? shade(timber, 0.92) : timber);
    }
    f.quad(s, [U(i), Y0, v1], [U(i + 1), Y0, v1], [U(i + 1), H(i + 1, nv), v1], [U(i), H(i, nv), v1], wall);
    f.quad(s, [U(i + 1), Y0, v0], [U(i), Y0, v0], [U(i), H(i, 0), v0], [U(i + 1), H(i + 1, 0), v0], wall);
    glass(c, (U(i) + U(i + 1)) / 2, v1, 0, 1, -(u1 - u0) / nu * 0.4, (u1 - u0) / nu * 0.4, Y0 + 0.014, Y0 + 0.068 * k, '#8fbccc');
  }
  for (let j = 0; j < nv; j++) {
    f.quad(s, [u1, Y0, V(j + 1)], [u1, Y0, V(j)], [u1, H(nu, j), V(j)], [u1, H(nu, j + 1), V(j + 1)], shade(wall, 0.9));
    f.quad(s, [u0, Y0, V(j)], [u0, Y0, V(j + 1)], [u0, H(0, j + 1), V(j + 1)], [u0, H(0, j), V(j)], shade(wall, 0.9));
    glass(c, u1, (V(j) + V(j + 1)) / 2, 1, 0, -(v1 - v0) / nv * 0.36, (v1 - v0) / nv * 0.36, Y0 + 0.014, Y0 + 0.068 * k, '#8fbccc');
  }
  detail(f, () => {
    for (let i = 0; i <= nu; i += 2) for (let j = 0; j < nv; j++) beam(c, [U(i), H(i, j) + 0.005, V(j)], [U(i), H(i, j + 1) + 0.005, V(j + 1)], '#f0d9a8', 0.0035);
    for (let j = 0; j <= nv; j += 3) for (let i = 0; i < nu; i++) beam(c, [U(i), H(i, j) + 0.011, V(j)], [U(i + 1), H(i + 1, j) + 0.011, V(j)], '#f0d9a8', 0.0035);
  });
  glow(c, (u0 + u1) / 2, Y0 + 0.08 * k, v1 + 0.008, 0.03, 0.01, 0.012, '#ffc070');
  // log yard, plank racks and a sawdust cyclone
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 3 - row; i++) f.hcylV(s, -hv * 0.06, hv * 0.66, hu * (0.56 + i * 0.11 + row * 0.055), Y0 + 0.028 + row * 0.048, 0.028, c.col(i % 2 ? '#8c6038' : '#a0714a'), 8);
  }
  const cu = hu * 0.7, cyv = -hv * 0.56;
  for (const d of [-1, 1]) f.box(s, cu + d * 0.038, Y0, cyv, 0.012, 0.09, 0.012, c.col('#575d66'));
  drum(c, cu, Y0 + 0.07, cyv, hu * 0.035, 0.07, '#aab4bd', '#aab4bd', 10, hu * 0.12);
  drum(c, cu, Y0 + 0.14, cyv, hu * 0.12, 0.11 * k, '#c4ccd2', '#8a949e', 10);
  f.hcylU(s, u1 - 0.01, cu, cyv, Y0 + 0.14 + 0.05 * k, 0.018, c.col('#8a949e'), 8);
  for (let i = 0; i < 4; i++) block(c, -hu * 0.8 + i * hu * 0.32, hv * 0.52, -hu * 0.58 + i * hu * 0.32, hv * 0.82, Y0, 0.03 + (i % 3) * 0.018, '#d2a76e', '#e8c794');
  detail(f, () => {
    if (boarded) return;
    propForklift(f, hu * 0.56, hv * 0.82, Y0, -1, c.col('#d9a638'));
    lampPost(f, hu * 0.86, hv * 0.82, Y0, 0.11, c.on);
  });
}

/** Molecular-farming pharma works: three glazed grow houses with steady ridge grow-lights and a lab tower. */
function buildMolecularGlasshouses(lot: Lot): void {
  const c = mk(lot, 5739);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b9bcb4');
  const tint = dayGlassTint(rgb('#8fc4c0'), COOL_LIT, c.on, 0.15), e = c.on ? 0.19 : 0;
  const v0 = -hv * 0.42, v1 = hv * 0.72, vm = (v0 + v1) / 2, h = 0.09 * k, ridge = Y0 + h + 0.07 * k;
  for (let i = 0; i < 3; i++) {
    const ua = -hu * 0.88 + i * hu * 0.46, ub = ua + hu * 0.4, um = (ua + ub) / 2, hw = (ub - ua) / 2;
    const y = Y0 + h;
    block(c, ua, v0, ub, v1, Y0, 0.022, '#eef0f2', '#c8ccd0');
    for (const [cu, cv, nx, ny, half] of [[um, v1 - 0.004, 0, 1, hw - 0.004], [um, v0 + 0.004, 0, -1, hw - 0.004], [ub - 0.004, vm, 1, 0, (v1 - v0) / 2 - 0.004], [ua + 0.004, vm, -1, 0, (v1 - v0) / 2 - 0.004]]) {
      f.face(f.b.g, cu, cv, nx, ny, -half, half, Y0 + 0.022, y, tint, e);
    }
    f.quad(f.b.g, [ub, y, v1], [ub, y, v0], [um, ridge, v0], [um, ridge, v1], tint, e);
    f.quad(f.b.g, [ua, y, v0], [ua, y, v1], [um, ridge, v1], [um, ridge, v0], shade(tint, 0.92), e);
    f.tri(f.b.g, [ua, y, v1], [ub, y, v1], [um, ridge, v1], tint, e);
    f.tri(f.b.g, [ub, y, v0], [ua, y, v0], [um, ridge, v0], tint, e);
    f.box(s, um, ridge - 0.004, vm, 0.016, 0.012, v1 - v0 + 0.01, c.col('#f4f6f8'));
    glow(c, um, ridge + 0.009, vm, 0.008, 0.008, (v1 - v0) * 0.82, '#ff7ad0', 2.6);
    detail(f, () => {
      for (let j = 0; j <= 4; j++) {
        const v = v0 + 0.006 + ((v1 - v0 - 0.012) * j) / 4;
        beam(c, [ub, y + 0.003, v], [um, ridge + 0.003, v], '#f4f6f8', 0.0035);
        beam(c, [ua, y + 0.003, v], [um, ridge + 0.003, v], '#f4f6f8', 0.0035);
        for (const u of [ua, ub]) f.box(s, u, Y0 + 0.022, v, 0.009, h - 0.02, 0.009, c.col('#f4f6f8'));
      }
    });
  }
  // extraction lab and tower at the back
  block(c, -hu * 0.88, -hv * 0.9, hu * 0.48, -hv * 0.52, Y0, FLOOR_H * 1.6, '#eef0f2', '#aab4bd');
  wins(c, -hu * 0.88, -hv * 0.9, hu * 0.48, -hv * 0.52, Y0, 2, [0, 3], { bays: 9 }, FLOOR_H * 0.78);
  block(c, hu * 0.54, -hv * 0.88, hu * 0.86, -hv * 0.5, Y0, 0.34 * k, '#3f7f86', '#d8dde2');
  wins(c, hu * 0.54, -hv * 0.88, hu * 0.86, -hv * 0.5, Y0, 4, [0, 1], { bays: 3 }, 0.08 * k);
  for (let i = 0; i < 2; i++) propVent(f, hu * (0.62 + i * 0.14), -hv * 0.7, Y0 + 0.34 * k, c.col('#c8ccd0'));
  // planting beds and nutrient tanks
  for (let i = 0; i < 3; i++) block(c, hu * 0.56, hv * (-0.3 + i * 0.22), hu * 0.88, hv * (-0.16 + i * 0.22), Y0, 0.022, '#c8c4b8', i % 2 ? '#4f9a44' : '#77b04c');
  for (let i = 0; i < 2; i++) drum(c, hu * (0.62 + i * 0.18), Y0, hv * 0.52, hu * 0.07, 0.1, '#dfe4e8', '#7d8a96', 10);
  detail(f, () => {
    if (boarded) return;
    lorry(f, -hu * 0.4, hv * 0.84, Y0, true, c.col('#eef0f2'), c.col('#3f7f86'));
    lampPost(f, hu * 0.82, hv * 0.82, Y0, 0.11, c.on);
  });
}

/** Air-taxi assembly rotunda: a glazed drum with a lit landing deck on its roof and finished craft outside. */
function buildAirTaxiRotunda(lot: Lot): void {
  const c = mk(lot, 5740);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a4a9ac');
  const cu = -hu * 0.22, cv = -hv * 0.2, R = hu * 0.6, h = 0.17 * k;
  drum(c, cu, Y0, cv, R, h, '#dfe4e8', '#c4ccd2', 20);
  drumPanes(c, cu, cv, R, Y0 + 0.028, Y0 + h - 0.026, 20, '#5f94b4');
  drum(c, cu, Y0 + h, cv, R * 1.06, 0.022, '#3f7fa8', '#c4ccd2', 20);
  const top = Y0 + h + 0.022;
  drum(c, cu, top, cv, R * 0.74, 0.008, '#555a62', '#555a62', 20);
  const craft = (u: number, y: number, v: number, sc: number, body: string): void => {
    const L = hu * 0.3 * sc;
    f.ellipsoid(s, u, y + L * 0.34, v, L * 0.62, L * 0.2, L * 0.26, c.col(body), 10, 6);
    f.ellipsoid(f.b.g, u + L * 0.3, y + L * 0.4, v, L * 0.28, L * 0.15, L * 0.18, dayGlassTint(rgb('#5f94b4'), COOL_LIT, c.on, 0.14), 8, 5);
    for (const du of [-1, 1]) {
      for (const dv of [-1, 1]) {
        beam(c, [u, y + L * 0.42, v], [u + du * L * 0.46, y + L * 0.56, v + dv * L * 0.5], '#575d66', 0.004);
        drum(c, u + du * L * 0.46, y + L * 0.57 + (du > 0 ? 0.003 : 0), v + dv * L * 0.5, L * 0.24, 0.005, '#3f444a', '#6f7882', 10);
      }
      beam(c, [u - L * 0.3, y, v + du * L * 0.18], [u + L * 0.3, y, v + du * L * 0.18], '#575d66', 0.004);
    }
  };
  // landing marks and edge lights
  for (const d of [-1, 1]) f.flat(s, cu + d * R * 0.34 - 0.012, cv - R * 0.36, cu + d * R * 0.34 + 0.012, cv + R * 0.36, top + 0.0105, c.col('#e8e6e0'));
  f.flat(s, cu - R * 0.34 + 0.012, cv - 0.012, cu + R * 0.34 - 0.012, cv + 0.012, top + 0.0105, c.col('#e8e6e0'));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    glow(c, cu + Math.cos(a) * R * 0.9, top, cv + Math.sin(a) * R * 0.9, 0.018, 0.014, 0.018, i % 2 ? '#8fe0ff' : '#ffd27a', 2.75);
  }
  if (!boarded) craft(cu, top + 0.014, cv, 1, '#f2f4f6');
  // side hangar with a curved roof and its apron
  block(c, hu * 0.44, -hv * 0.88, hu * 0.88, -hv * 0.16, Y0, 0.09 * k, '#8a98a6', '#aab4bd');
  f.barrelV(s, hu * 0.44, hu * 0.88, -hv * 0.88, -hv * 0.16, Y0 + 0.09 * k, 0.09 * k, c.col('#c8d2da'), 10, 0, c.col('#dfe4e8'));
  door(c, hu * 0.66, -hv * 0.16, 0, 1, hu * 0.3, Y0, 0.075 * k, '#3f4a56', 0.004);
  glow(c, hu * 0.66, Y0 + 0.08 * k, -hv * 0.16 + 0.009, hu * 0.14, 0.008, 0.012, '#e8f6ff', 2.7);
  mat(c, hu * 0.2, hv * 0.34, hu * 0.86, hv * 0.9, '#6a6e74');
  detail(f, () => {
    stripes(f, hu * 0.26, hu * 0.8, hv * 0.84, hv * 0.87, Y0 + 0.0045, 6, 0.014, c.col('#e8c23a'));
    if (boarded) return;
    car(f, -hu * 0.72, hv * 0.72, true, c.col('#e8e6e0'), Y0);
    car(f, -hu * 0.42, hv * 0.72, true, c.col('#3f7fa8'), Y0);
    lampPost(f, hu * 0.84, hv * 0.1, Y0, 0.11, c.on);
  });
  if (!boarded) craft(hu * 0.53, Y0 + 0.012, hv * 0.6, 0.9, '#f0c24a');
}

/** Cargo airship depot: a freight airship moored to a mast above the container apron with a pod on its cables. */
function buildCargoAirshipDepot(lot: Lot): void {
  const c = mk(lot, 5741);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#8f949a');
  const au = -hu * 0.04, av = -hv * 0.1, ay = Y0 + 0.58 * k, ru = hu * 0.82, ry = 0.14 * k, rv = hv * 0.27;
  const hull = c.col('#e6e8e4'), band = c.col(lot.r(5742) < 0.5 ? '#d9822f' : '#3f7fa8');
  f.ellipsoid(s, au, ay, av, ru, ry, rv, hull, 18, 10);
  f.box(s, au - ru * 0.04, ay - ry - 0.026, av, ru * 0.62, 0.05, rv * 0.56, band, { top: hull });
  glass(c, au - ru * 0.04, av + rv * 0.28, 0, 1, -ru * 0.26, ru * 0.26, ay - ry - 0.012, ay - ry + 0.012, '#5f94b4');
  // tail fins
  const tu = au - ru * 0.72;
  for (const [dy, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const root: V3 = [tu, ay + dy * ry * 0.5, av + dv * rv * 0.5];
    const rear: V3 = [au - ru * 1.04, ay + dy * ry * 0.3, av + dv * rv * 0.3];
    const tip: V3 = [au - ru * 1.04, ay + dy * ry * 1.25, av + dv * rv * 1.25];
    const fore: V3 = [tu + ru * 0.1, ay + dy * ry * 0.62, av + dv * rv * 0.62];
    f.quad(s, root, rear, tip, fore, band);
    f.quad(s, fore, tip, rear, root, band);
  }
  // mooring mast at the nose
  const mu = hu * 0.86;
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) beam(c, [mu + du * 0.038, Y0, av + dv * 0.05], [mu + du * 0.008, ay, av + dv * 0.008], '#c8442f', 0.006);
  beam(c, [au + ru * 0.99, ay, av], [mu, ay, av], '#575d66', 0.009);
  glow(c, mu, ay + 0.012, av, 0.018, 0.018, 0.018, '#ff5a3c', 2.9);
  // cargo pod on cables
  const py = Y0 + 0.19 * k;
  container(f, au, py, av, true, c.col('#3f8c62'));
  for (const d of [-1, 1]) beam(c, [au + d * 0.08, py + 0.068, av], [au + d * ru * 0.24, ay - ry - 0.02, av], '#575d66', 0.0025);
  // apron, containers and control block
  mat(c, au - hu * 0.34, av - hv * 0.2, au + hu * 0.34, av + hv * 0.2, '#5c6068');
  detail(f, () => {
    stripes(f, au - hu * 0.3, au + hu * 0.3, av + hv * 0.15, av + hv * 0.18, Y0 + 0.0045, 7, 0.012, c.col('#e8c23a'));
  });
  const hues = ['#c23b32', '#2f6fb0', '#d9a638', '#7d848c'];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 1 + ((i + 1) % 3); j++) container(f, -hu * 0.56, Y0 + j * 0.071, hv * (0.4 + i * 0.19), true, c.col(hues[(i + j) % 4]));
  }
  block(c, hu * 0.3, hv * 0.44, hu * 0.84, hv * 0.82, Y0, FLOOR_H * 1.2, '#dfe4e8', '#8a949e');
  wins(c, hu * 0.3, hv * 0.44, hu * 0.84, hv * 0.82, Y0, 1, [0, 1], { bays: 4 });
  block(c, hu * 0.42, hv * 0.5, hu * 0.68, hv * 0.72, Y0 + FLOOR_H * 1.2, 0.07, '#3f7fa8', '#dfe4e8');
  glass(c, hu * 0.55, hv * 0.72, 0, 1, -hu * 0.11, hu * 0.11, Y0 + FLOOR_H * 1.2 + 0.016, Y0 + FLOOR_H * 1.2 + 0.056, '#5f94b4');
  detail(f, () => {
    if (boarded) return;
    propForklift(f, -hu * 0.08, hv * 0.64, Y0, -1, c.col('#d9a638'));
  });
  flood(c, -hu * 0.88, -hv * 0.8, 0.24);
  flood(c, hu * 0.86, -hv * 0.82, 0.24);
}

/** Pod-tube freight portal: an elevated cargo tube dipping into a lit tunnel mouth beside a wave-roofed terminal. */
function buildPodTubePortal(lot: Lot): void {
  const c = mk(lot, 5743);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a7aba6');
  const tv = -hv * 0.66, ty = Y0 + 0.23 * k, r = 0.055;
  f.hcylU(s, -hu * 0.94, hu * 0.42, tv, ty, r, c.col('#cfe0e8'), 10);
  const n = Math.max(4, Math.round(hu * 7));
  for (let i = 0; i < n; i++) {
    const u = -hu * 0.88 + (i * hu * 1.24) / (n - 1);
    f.hcylU(s, u - 0.008, u + 0.008, tv, ty, r + 0.009, c.col('#575d66'), 10);
    if (i % 2 === 0) {
      f.box(s, u, Y0, tv, 0.024, ty - Y0 - r, 0.04, c.col('#8a949e'));
      glow(c, u, ty + r + 0.009, tv, 0.014, 0.01, 0.014, '#8fe8ff', 2.7);
    }
  }
  // descent into the portal
  const pu = hu * 0.62, pv = hv * 0.04;
  emitStrut(f, s, [hu * 0.4, ty, tv], [pu, ty - 0.02, -hv * 0.42], r * 0.78, c.col('#cfe0e8'));
  emitStrut(f, s, [pu, ty - 0.02, -hv * 0.42], [pu, Y0 + 0.11, pv - hv * 0.12], r * 0.72, c.col('#b8ccd6'));
  block(c, pu - hu * 0.24, pv - hv * 0.16, pu + hu * 0.24, pv + hv * 0.14, Y0, 0.14 * k, '#6f7a86', '#c4ccd2');
  block(c, pu - hu * 0.19, pv - hv * 0.1, pu + hu * 0.19, pv + hv * 0.08, Y0 + 0.14 * k, 0.045, '#575d66', '#8fb46c');
  const fv = pv + hv * 0.14;
  arch(c, pu, fv, 0, 1, hu * 0.34, Y0, 0.035 * k, '#ffd27a', 0.003, false);
  arch(c, pu, fv, 0, 1, hu * 0.27, Y0, 0.03 * k, '#2b3038', 0.006);
  for (const d of [-1, 1]) glow(c, pu + d * hu * 0.21, Y0 + 0.02, fv + 0.012, 0.012, 0.07 * k, 0.01, '#8fe8ff', 2.7);
  track(c, fv + 0.012, hv * 0.94, pu, false);
  // wave-roofed sorting terminal
  const u0 = -hu * 0.86, u1 = hu * 0.14, v0 = -hv * 0.34, v1 = hv * 0.34, h = 0.11 * k;
  block(c, u0, v0, u1, v1, Y0, h, '#eef0f2', '#8a949e');
  for (let i = 0; i < 3; i++) {
    const a = u0 + (i * (u1 - u0)) / 3, b = u0 + ((i + 1) * (u1 - u0)) / 3;
    f.barrelV(s, a, b, v0 - 0.004, v1 + 0.004, Y0 + h, (0.05 + (i % 2) * 0.02) * k, c.col(i % 2 ? '#3f8c8a' : '#54a6a2'), 8, 0, c.col('#dfe4e8'));
  }
  glass(c, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2 + 0.02, (u1 - u0) / 2 - 0.02, Y0 + 0.05, Y0 + h - 0.014, '#5f94b4');
  wins(c, u0, v0, u1, v1, Y0, 1, [3], { bays: 4 });
  for (let i = 0; i < 4; i++) {
    const u = u0 + ((i + 0.5) * (u1 - u0)) / 4;
    door(c, u, v1, 0, 1, hu * 0.13, Y0, 0.04, '#4f5a66', 0.006);
    detail(f, () => f.box(s, u, Y0, v1 + 0.05, hu * 0.1, 0.028, 0.05, c.col('#d9a638'), { top: c.col('#eef0f2') }));
  }
  // pods queued on their cradles
  for (let i = 0; i < 3; i++) {
    const u = -hu * 0.68 + i * hu * 0.36;
    block(c, u - hu * 0.12, hv * 0.66, u + hu * 0.12, hv * 0.76, Y0, 0.016, '#575d66', '#7d848c');
    f.ellipsoid(s, u, Y0 + 0.046, hv * 0.71, hu * 0.14, 0.03, hv * 0.065, c.col(i % 2 ? '#d9822f' : '#f2f4f6'), 10, 6);
  }
  detail(f, () => {
    if (boarded) return;
    lampPost(f, hu * 0.84, hv * 0.84, Y0, 0.11, c.on);
    propForklift(f, hu * 0.24, hv * 0.56, Y0, 1, c.col('#d9a638'));
  });
}

/** Seed vault: a concrete wedge portal with a glowing art panel cut into a snow mound, beside hex silos. */
function buildSeedVault(lot: Lot): void {
  const c = mk(lot, 5744);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#aeb6ba');
  const mu = -hu * 0.32, mv = -hv * 0.32, R = hu * 0.58;
  f.dome(s, mu, Y0, mv, R, c.col('#e8eef2'), 9, 4, 0.5 * k);
  f.dome(s, mu - R * 0.42, Y0, mv + R * 0.32, R * 0.46, c.col('#d4dde2'), 8, 3, 0.55 * k);
  // the wedge portal
  const a = mu - hu * 0.08, b = mu + hu * 0.1, back = mv + hv * 0.1, front = hv * 0.46;
  const yb = Y0 + 0.36 * k, yf = Y0 + 0.24 * k, wall = c.col('#8f9498'), roof = c.col('#b4babd');
  f.quad(s, [a, Y0, front], [b, Y0, front], [b, yf, front], [a, yf, front], wall);
  f.quad(s, [b, Y0, back], [a, Y0, back], [a, yb, back], [b, yb, back], wall);
  f.quad(s, [b, Y0, front], [b, Y0, back], [b, yb, back], [b, yf, front], shade(wall, 0.9));
  f.quad(s, [a, Y0, back], [a, Y0, front], [a, yf, front], [a, yb, back], shade(wall, 0.9));
  f.quad(s, [a, yf, front], [b, yf, front], [b, yb, back], [a, yb, back], roof);
  const um = (a + b) / 2, hw = (b - a) / 2;
  door(c, um, front, 0, 1, hw * 1.1, Y0, 0.075, '#4f5a66', 0.004);
  for (let i = 0; i < 4; i++) {
    const t = -hw * 0.78 + i * hw * 0.42;
    const y0 = Y0 + 0.11 * k + (i % 2) * 0.02;
    if (c.on) f.face(f.b.e, um, front, 0, 1, t, t + hw * 0.3, y0, yf - 0.02, rgb(i % 2 ? '#6fe8e0' : '#a8f4ff'), 2.7, 0.005);
    else f.face(s, um, front, 0, 1, t, t + hw * 0.3, y0, yf - 0.02, c.col('#5c7a80'), 0, 0.005);
  }
  // access bridge
  block(c, um - hw * 0.8, front, um + hw * 0.8, hv * 0.9, Y0, 0.016, '#7d848c', '#9aa2a8');
  detail(f, () => {
    for (const d of [-1, 1]) for (let i = 0; i < 4; i++) f.box(s, um + d * hw * 0.74, Y0 + 0.016, front + 0.02 + i * (hv * 0.9 - front - 0.04) / 3, 0.008, 0.035, 0.008, c.col('#575d66'));
  });
  // hex silos with solar caps
  for (const [u, v, hh, rr] of [[0.46, -0.54, 0.36, 0.2], [0.68, -0.12, 0.28, 0.18], [0.4, 0.12, 0.22, 0.17]] as [number, number, number, number][]) {
    const su = hu * u, sv = hv * v, rad = hu * rr, H = hh * k;
    drum(c, su, Y0, sv, rad, H, '#c8d0d4', '#8a949e', 6);
    drum(c, su, Y0 + H * 0.5, sv, rad * 1.05, 0.014, '#3f7f86', '#3f7f86', 6);
    drum(c, su, Y0 + H, sv, rad * 1.02, 0.028, '#575d66', '#575d66', 6);
    drum(c, su, Y0 + H + 0.028, sv, rad * 0.8, 0.01, '#2f4a78', '#3a5c94', 6);
    glow(c, su, Y0 + H * 0.24, sv + rad * 0.9, 0.018, 0.018, 0.012, '#8fe8ff', 2.7);
  }
  // tilted PV row
  for (let i = 0; i < 3; i++) {
    const u = -hu * 0.88 + i * hu * 0.3;
    f.quad(s, [u, Y0 + 0.012, hv * 0.8], [u + hu * 0.24, Y0 + 0.012, hv * 0.8], [u + hu * 0.24, Y0 + 0.07, hv * 0.62], [u, Y0 + 0.07, hv * 0.62], c.col('#2f4a78'));
    f.box(s, u + hu * 0.12, Y0, hv * 0.68, 0.012, 0.044, 0.012, c.col('#8a949e'));
  }
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.56, hv * 0.62, Y0, true, c.col('#eef2f4'), c.col('#d9822f'));
    lampPost(f, hu * 0.84, hv * 0.84, Y0, 0.11, c.on);
  });
  // instrument cabinets, marker posts and frost-grey boulders round the vault
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(s, -hu * 0.86 + i * 0.05, Y0, hv * 0.24, 0.034, 0.048, 0.03, c.col('#dfe4e6'), { top: c.col('#3f7f86'), noBottom: true });
    for (let i = 0; i < 6; i++) f.dome(s, -hu * 0.84 + (i % 3) * 0.075, Y0, hv * (0.36 + (i >> 1) * 0.07), 0.016 + (i % 3) * 0.007, c.col(i % 2 ? '#8d959a' : '#a4acb0'), 6, 2, 0.7);
    for (let i = 0; i < 4; i++) {
      const u = -hu * 0.12 + (i % 2) * hu * 0.36, v = hv * (0.6 + (i >> 1) * 0.2);
      f.box(s, u, Y0, v, 0.0085, 0.05, 0.0085, c.col('#575d66'), { noBottom: true });
      f.box(s, u, Y0 + 0.05, v, 0.013, 0.009, 0.013, c.col('#d9822f'));
    }
  });
}

/** Algae protein farm: racks of green photobioreactor tubes feeding a domed harvest hall and dryers. */
function buildAlgaeTubeFarm(lot: Lot): void {
  const c = mk(lot, 5745);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#c0beb2');
  const u0 = -hu * 0.88, u1 = hu * 0.2;
  const greens = ['#5fae4a', '#7ac652', '#4f9c5c', '#92c848'];
  const rot = Math.floor(lot.r(5746) * 4);
  for (let row = 0; row < 3; row++) {
    const v = -hv * 0.66 + row * hv * 0.5;
    const tiers = 5 - row;
    const top = Y0 + 0.04 + tiers * 0.045 * k;
    for (const u of [u0 + 0.01, (u0 + u1) / 2, u1 - 0.01]) f.box(s, u, Y0, v, 0.016, top - Y0, 0.03, c.col('#eef0f2'));
    for (let t = 0; t < tiers; t++) f.hcylU(s, u0 + 0.02, u1 - 0.02, v, Y0 + 0.042 + t * 0.045 * k, 0.017, c.col(greens[(t + row + rot) % 4]), 8);
    block(c, u0, v - 0.022, u1, v + 0.022, top, 0.012, '#aab4bd', '#dfe4e8');
    for (const u of [u0, u1]) f.hcylV(s, v - 0.01, v + 0.01, u + (u === u0 ? 0.012 : -0.012), top - 0.03, 0.012, c.col('#3f7f86'), 8);
    glow(c, u1 + 0.008, Y0 + 0.07, v, 0.012, 0.03, 0.02, '#c8ff8a', 2.7);
    glow(c, (u0 + u1) / 2, top + 0.016, v, 0.05, 0.006, 0.016, '#ff7ad0', 2.6);
    mat(c, u0, v + hv * 0.07, u1, v + hv * 0.17, '#7fa9b0');
  }
  // harvest dome and spray dryers
  const du = hu * 0.58, dv = -hv * 0.42;
  drum(c, du, Y0, dv, hu * 0.28, 0.1 * k, '#eef0f2', '#c8ccd0', 16);
  drumPanes(c, du, dv, hu * 0.28, Y0 + 0.028, Y0 + 0.075 * k, 16, '#5f94b4');
  f.dome(s, du, Y0 + 0.1 * k + 0.002, dv, hu * 0.27, c.col('#8fc46a'), 14, 4, 0.7 * k);
  for (let i = 0; i < 2; i++) {
    const su = hu * (0.44 + i * 0.3), sv = hv * 0.16;
    for (const d of [-1, 1]) f.box(s, su + d * hu * 0.07, Y0, sv, 0.012, 0.1, 0.012, c.col('#7d848c'));
    drum(c, su, Y0 + 0.07, sv, hu * 0.03, 0.08, '#c4ccd2', '#c4ccd2', 12, hu * 0.11);
    drum(c, su, Y0 + 0.15, sv, hu * 0.11, (0.12 + i * 0.05) * k, '#dfe4e8', '#8a949e', 12);
  }
  f.hcylU(f.b.m, u1, hu * 0.74, hv * 0.3, Y0 + 0.03, 0.013, c.col('#3f8c8a'), 8);
  // packing shed
  block(c, hu * 0.36, hv * 0.46, hu * 0.86, hv * 0.82, Y0, FLOOR_H, '#3f7f86', '#dfe4e8');
  roofEdge(f, hu * 0.36, hv * 0.46, hu * 0.86, hv * 0.82, Y0 + FLOOR_H + 0.003, 0.016, c.col('#eef0f2'));
  wins(c, hu * 0.36, hv * 0.46, hu * 0.86, hv * 0.82, Y0, 1, [0, 1], { bays: 4 });
  detail(f, () => {
    for (let i = 0; i < 4; i++) propPallet(f, -hu * 0.72 + i * hu * 0.13, hv * 0.8, Y0, c.col('#8fae52'), 1 + (i % 2));
    if (boarded) return;
    lorry(f, -hu * 0.02, hv * 0.8, Y0, true, c.col('#eef0f2'), c.col('#4f9c5c'));
    lampPost(f, hu * 0.24, hv * 0.62, Y0, 0.11, c.on);
  });
}

/** Tensile-tent fibre hall: three white membrane peaks on masts over low glazed rings, with bales of fibre. */
function buildTensileFibreHall(lot: Lot): void {
  const c = mk(lot, 5747);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#b4ae9e');
  const trims = ['#d9573f', '#2f8a9c', '#d9a638'];
  [[-0.48, -0.36, 0.38, 0.34], [0.3, -0.45, 0.34, 0.27], [-0.05, 0.2, 0.3, 0.22]].forEach(([u, v, rr, hh], i) => {
    const pu = hu * u, pv = hv * v, R = hu * rr, H = hh * k, wh = 0.065;
    drum(c, pu, Y0, pv, R * 0.9, wh, '#8a949e', '#8a949e', 16);
    drumPanes(c, pu, pv, R * 0.9, Y0 + 0.012, Y0 + wh - 0.008, 16, '#5f94b4');
    drum(c, pu, Y0 + wh, pv, R, 0.012, trims[i], trims[i], 16);
    const y1 = Y0 + wh + 0.012;
    drum(c, pu, y1, pv, R * 0.98, H * 0.24, '#f6f4ee', '#f6f4ee', 16, R * 0.54);
    drum(c, pu, y1 + H * 0.24, pv, R * 0.54, H * 0.3, '#eceae2', '#eceae2', 16, R * 0.24);
    drum(c, pu, y1 + H * 0.54, pv, R * 0.24, H * 0.42, '#f6f4ee', '#f6f4ee', 16, R * 0.05);
    f.box(s, pu, y1 + H * 0.9, pv, 0.012, H * 0.24, 0.012, c.col('#575d66'));
    glow(c, pu, y1 + H * 1.14, pv, 0.02, 0.018, 0.02, '#ffd27a', 2.75);
    detail(f, () => {
      for (let j = 0; j < 6; j++) {
        const a = (j / 6) * Math.PI * 2 + i;
        beam(c, [pu, y1 + H * 1.04, pv], [pu + Math.cos(a) * R * 0.98, y1, pv + Math.sin(a) * R * 0.98], '#7d848c', 0.0022);
      }
    });
  });
  // loading spine and fibre bales
  block(c, hu * 0.56, -hv * 0.1, hu * 0.88, hv * 0.52, Y0, FLOOR_H * 1.1, '#2f8a9c', '#dfe4e8');
  roofEdge(f, hu * 0.56, -hv * 0.1, hu * 0.88, hv * 0.52, Y0 + FLOOR_H * 1.1 + 0.003, 0.016, c.col('#f6f4ee'));
  wins(c, hu * 0.56, -hv * 0.1, hu * 0.88, hv * 0.52, Y0, 1, [0, 1], { bays: 3 });
  const bales = ['#d9573f', '#2f8a9c', '#d9a638', '#7a4a94', '#e8e1cc'];
  const rot = Math.floor(lot.r(5748) * 5);
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 1 + (i % 2); j++) f.box(s, -hu * 0.84 + i * hu * 0.14, Y0 + j * 0.042, hv * 0.72, hu * 0.11, 0.038, hv * 0.14, c.col(bales[(i + j + rot) % 5]));
  }
  mat(c, hu * 0.12, hv * 0.56, hu * 0.9, hv * 0.92, '#6a6e74');
  detail(f, () => {
    if (boarded) return;
    lorry(f, hu * 0.44, hv * 0.72, Y0, true, c.col('#f6f4ee'), c.col('#d9573f'));
    propForklift(f, -hu * 0.08, hv * 0.76, Y0, -1, c.col('#d9a638'));
    lampPost(f, -hu * 0.86, hv * 0.48, Y0, 0.11, c.on);
  });
}

/** Recycling-era craft yard: a geodesic glazed workshop dome, reused containers and racks of salvaged doors. */
function buildSalvageCraftYard(lot: Lot): void {
  const c = mk(lot, 5749);
  const { f, hu, hv, k, boarded } = c;
  const s = f.b.s;
  ground(c, '#a89a7c');
  const du = -hu * 0.4, dv = -hv * 0.34, R = hu * 0.46, sq = 0.8 * k, seg = 10, rings = 3, base = Y0 + 0.035;
  drum(c, du, Y0, dv, R * 1.08, 0.035, '#9d6e52', '#c8a678', 10);
  f.dome(f.b.g, du, base, dv, R, dayGlassTint(rgb('#86b8b4'), COOL_LIT, c.on, 0.15), seg, rings, sq, c.on ? 0.19 : 0);
  const node = (i: number, j: number): V3 => {
    const a = (i / seg) * Math.PI * 2, p = (j / rings) * Math.PI * 0.5;
    return [du + Math.cos(a) * Math.cos(p) * R * 1.012, base + Math.sin(p) * R * sq * 1.012, dv + Math.sin(a) * Math.cos(p) * R * 1.012];
  };
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < seg; i++) {
      beam(c, node(i, j), node(i, j + 1), '#e8dcc0', 0.0055);
      beam(c, node(i, j), node(i + 1, j), '#e8dcc0', 0.0055);
      if (j < rings - 1) detail(f, () => beam(c, node(i, j), node(i + 1, j + 1), '#e8dcc0', 0.004));
    }
  }
  block(c, du - hu * 0.11, dv + R * 0.8, du + hu * 0.11, dv + R * 1.14, Y0, 0.088, '#b07a58', '#e8dcc0');
  door(c, du, dv + R * 1.14, 0, 1, hu * 0.13, Y0, 0.062, '#3f6f5a', 0.004);
  glow(c, du, Y0 + 0.068, dv + R * 1.14 + 0.008, 0.022, 0.012, 0.012, '#ffc070');
  // reused containers, stacked and offset
  const paints = ['#c8552f', '#2f7f8c', '#c99a2e', '#5f7f55'];
  const rot = Math.floor(lot.r(5750) * 4);
  const boxes: [number, number, number][] = [[0.46, -0.66, 0], [0.46, -0.44, 0], [0.56, -0.62, 1], [0.64, -0.36, 1], [0.6, -0.56, 2]];
  const cw = Math.max(1, hu / 0.5);
  boxes.forEach(([u, v, level], i) => {
    const y = Y0 + level * 0.085 * cw;
    f.box(s, hu * u, y, hv * v, hu * 0.62, 0.084 * cw, hv * 0.2, c.col(paints[(i + rot) % 4]), { top: c.col(i === 4 ? '#2f4a78' : '#d8d2c2') });
    door(c, hu * u - hu * 0.14, hv * v + hv * 0.1, 0, 1, hu * 0.1, y + 0.006, 0.058 * cw, '#3f3a36', 0.004);
    glass(c, hu * u + hu * 0.12, hv * v + hv * 0.1, 0, 1, -hu * 0.1, hu * 0.1, y + 0.028 * cw, y + 0.064 * cw, '#8fb4c8', 0.006);
  });
  // wind rotor
  const wu = hu * 0.14, wv = -hv * 0.76, wh = 0.46 * k;
  f.box(s, wu, Y0, wv, 0.016, wh, 0.016, c.col('#7d848c'));
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
    beam(c, [wu, Y0 + wh, wv + 0.014], [wu + Math.cos(a) * 0.11, Y0 + wh + Math.sin(a) * 0.11, wv + 0.014], '#f2f4f6', 0.006);
  }
  // salvaged door racks, tyre stacks and planters
  const doors = ['#b4503c', '#3f7f86', '#e8e1cc', '#d9a638', '#5f7f55'];
  for (let i = 0; i < 9; i++) {
    const u = hu * (0.06 + i * 0.09);
    f.box(s, u, Y0, hv * 0.12, hu * 0.065, 0.08 + ((i * 3) % 4) * 0.008, 0.016, c.col(doors[(i + rot) % 5]));
  }
  block(c, hu * 0.02, hv * 0.16, hu * 0.86, hv * 0.19, Y0, 0.024, '#7a5a3c', '#8a6a45');
  for (let i = 0; i < 3; i++) for (let j = 0; j <= i; j++) drum(c, hu * (0.56 + i * 0.13), Y0 + j * 0.02, hv * 0.4, hu * 0.052, 0.018, '#4a4d52', '#6a6e74', 10);
  for (let i = 0; i < 3; i++) block(c, -hu * 0.86 + i * hu * 0.34, hv * 0.6, -hu * 0.6 + i * hu * 0.34, hv * 0.76, Y0, 0.028, '#9d6e52', i % 2 ? '#4f9a44' : '#86ae4c');
  for (let i = 0; i < 4; i++) f.hcylU(s, hu * 0.16, hu * 0.6, hv * (0.6 + i * 0.055), Y0 + 0.014, 0.012, c.col(i % 2 ? '#a0714a' : '#8a949e'), 8);
  detail(f, () => {
    if (boarded) return;
    propCart(f, -hu * 0.2, hv * 0.38, Y0, c.col('#7a5a3c'), c.col('#3f7f86'));
    lampPost(f, -hu * 0.84, hv * 0.34, Y0, 0.11, c.on);
  });
  flood(c, hu * 0.86, hv * 0.8, 0.22);
}

/* ============================================================================================ */
/* Registry                                                                                     */
/* ============================================================================================ */

export const INDUSTRY2_CATALOG: readonly ComIndVariantEntry[] = [
  // Age I
  { name: 'in2_smithyWheelwright', label: 'Wheelwright Smithy Yard', style: 'Guild Smithy', fn: buildSmithyWheelwright, structures: ['workshop'], minEra: 1 },
  { name: 'in2_limeKilnBank', label: 'Arched Lime Kiln Bank', style: 'Draw-Kiln Lime Works', fn: buildLimeKilnBank, structures: ['factory'], minEra: 1 },
  { name: 'in2_paperMill', label: 'Dormer-Loft Paper Mill', style: 'Vat Paper Mill', fn: buildPaperMill, structures: ['factory'], minEra: 1 },
  { name: 'in2_oastRoundels', label: 'Cowled Oast House Roundels', style: 'Kentish Oast', fn: buildOastRoundels, structures: ['brewery', 'food_plant'], minEra: 1 },
  { name: 'in2_abbeyBrewhouse', label: 'Abbey Cloister Brewhouse', style: 'Monastic Brewery', fn: buildAbbeyBrewhouse, structures: ['brewery'], minEra: 1 },
  { name: 'in2_herringSmokehouses', label: 'Tarred Herring Smokehouses', style: 'Harbour Smokery', fn: buildSmokehouses, structures: ['food_plant'], minEra: 1 },
  { name: 'in2_graduationTower', label: 'Brine Graduation-Tower Saltworks', style: 'Spa Saltworks', fn: buildGraduationTower, structures: ['food_plant', 'factory'], minEra: 1 },
  { name: 'in2_windmillCornStore', label: 'Tower Windmill & Corn Store', style: 'Windmill Granary', fn: buildWindmillCornStore, structures: ['granary', 'food_plant'], minEra: 1 },
  { name: 'in2_domedGrainCourt', label: 'Domed Mud-Brick Grain Court', style: 'Beehive Granaries', fn: buildDomedGrainCourt, structures: ['granary'], minEra: 1 },
  { name: 'in2_iceHouseCone', label: 'Terraced Desert Ice House', style: 'Cone Ice House', fn: buildIceHouseCone, structures: ['warehouse', 'food_plant'], minEra: 1 },
  { name: 'in2_caravanStorehouse', label: 'Caravan Court Storehouse', style: 'Caravanserai Store', fn: buildCaravanStorehouse, structures: ['warehouse'], minEra: 1 },
  { name: 'in2_sawpitYard', label: 'Open Sawpit Timber Yard', style: 'Sawyers\' Yard', fn: buildSawpitYard, structures: ['furniture_mill'], minEra: 1 },
  // Age II
  { name: 'in2_prairieElevator', label: 'Painted Prairie Grain Elevator', style: 'Country Elevator', fn: buildPrairieElevator, structures: ['granary'], minEra: 2 },
  { name: 'in2_hoffmannKiln', label: 'Ring-Kiln Brickworks', style: 'Hoffmann Kiln', fn: buildHoffmannKiln, structures: ['factory'], minEra: 2 },
  { name: 'in2_gasworks', label: 'Gasworks & Telescopic Holder', style: 'Town Gas Retorts', fn: buildGasworks, structures: ['factory'], minEra: 2 },
  { name: 'in2_shotTower', label: 'Lead Shot Drop Tower', style: 'Shot Tower Works', fn: buildShotTower, structures: ['factory'], minEra: 2 },
  { name: 'in2_bleachGreen', label: 'Linen Bleach-Green Works', style: 'Bleachfield', fn: buildBleachGreen, structures: ['textile_plant'], minEra: 2 },
  { name: 'in2_tenterMill', label: 'Cloth Mill & Tenter Yard', style: 'Tenter-Field Mill', fn: buildTenterMill, structures: ['textile_plant'], minEra: 2 },
  { name: 'in2_roundhouseDepot', label: 'Engine Roundhouse & Turntable', style: 'Railway Roundhouse', fn: buildRoundhouseDepot, structures: ['freight_depot'], minEra: 2 },
  { name: 'in2_coalDrops', label: 'Arcaded Coal Drops', style: 'Viaduct Coal Depot', fn: buildCoalDrops, structures: ['freight_depot'], minEra: 2 },
  { name: 'in2_overWaterShed', label: 'Over-Water Transhipment Shed', style: 'Canal Arm Interchange', fn: buildOverWaterShed, structures: ['logistics_hub', 'warehouse'], minEra: 2 },
  { name: 'in2_carriersYard', label: 'Carriers\' Wagon Yard & Clock Tower', style: 'Carriers\' Stables', fn: buildCarriersYard, structures: ['logistics_hub'], minEra: 2 },
  { name: 'in2_transferTableWorks', label: 'Transfer-Table Car Body Works', style: 'Tramcar Works', fn: buildTransferTableWorks, structures: ['auto_plant'], minEra: 2 },
  { name: 'in2_airshipHangar', label: 'Parabolic Airship Hangar Works', style: 'Airship Works', fn: buildAirshipHangar, structures: ['factory', 'auto_plant'], minEra: 3 },
  { name: 'in2_giantBottleWorks', label: 'Giant-Bottle Soda Works', style: 'Streamline Bottler', fn: buildGiantBottleWorks, structures: ['brewery'], minEra: 3 },
  { name: 'in2_radioValveWorks', label: 'Radio Valve Works & Aerials', style: 'Deco Wireless Works', fn: buildRadioValveWorks, structures: ['electronics_plant'], minEra: 3 },
  { name: 'in2_serumInstitute', label: 'Serum Institute & Stable Court', style: 'Serum Laboratory', fn: buildSerumInstitute, structures: ['pharma_lab'], minEra: 3 },
  { name: 'in2_quonsetShops', label: 'Quonset Fabrication Shops', style: 'Half-Round Hut Works', fn: buildQuonsetShops, structures: ['workshop'], minEra: 3 },
  { name: 'in2_saltDomes', label: 'Timber Road-Salt Domes', style: 'Salt Dome Depot', fn: buildSaltDomes, structures: ['warehouse'], minEra: 3 },
  // Age III
  { name: 'in2_deliveryTowers', label: 'Delivery-Tower Car Works', style: 'Car Tower Factory', fn: buildDeliveryTowers, structures: ['auto_plant'], minEra: 4 },
  { name: 'in2_ringFab', label: 'Ring Chip Fab & Garden Court', style: 'Annular Cleanroom', fn: buildRingFab, structures: ['electronics_plant'], minEra: 4 },
  { name: 'in2_gridshellMill', label: 'Timber Gridshell Furniture Mill', style: 'Gridshell Mill', fn: buildGridshellMill, structures: ['furniture_mill'], minEra: 4 },
  { name: 'in2_molecularGlasshouses', label: 'Molecular-Farming Glasshouses', style: 'Grow-House Pharma', fn: buildMolecularGlasshouses, structures: ['pharma_lab'], minEra: 4 },
  { name: 'in2_airTaxiRotunda', label: 'Air-Taxi Assembly Rotunda', style: 'Skyport Assembly', fn: buildAirTaxiRotunda, structures: ['auto_plant'], minEra: 5 },
  { name: 'in2_cargoAirshipDepot', label: 'Cargo Airship Mooring Depot', style: 'Airship Freight', fn: buildCargoAirshipDepot, structures: ['freight_depot', 'logistics_hub'], minEra: 5 },
  { name: 'in2_podTubePortal', label: 'Pod-Tube Freight Portal', style: 'Tube Cargo Terminal', fn: buildPodTubePortal, structures: ['logistics_hub'], minEra: 5 },
  { name: 'in2_seedVault', label: 'Seed Vault & Hex Silos', style: 'Permafrost Seed Store', fn: buildSeedVault, structures: ['granary', 'warehouse'], minEra: 5 },
  { name: 'in2_algaeTubeFarm', label: 'Algae-Tube Protein Farm', style: 'Photobioreactor Farm', fn: buildAlgaeTubeFarm, structures: ['food_plant'], minEra: 5 },
  { name: 'in2_tensileFibreHall', label: 'Tensile-Tent Fibre Hall', style: 'Membrane Fibre Works', fn: buildTensileFibreHall, structures: ['textile_plant'], minEra: 5 },
  { name: 'in2_salvageCraftYard', label: 'Salvage Craft Yard & Geodome', style: 'Recycling-Era Craft Yard', fn: buildSalvageCraftYard, structures: ['workshop'], minEra: 5 },
];
