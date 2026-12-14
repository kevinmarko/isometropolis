/**
 * 35 real-world homes & apartments (9 houses, 8 townhouses, 8 villas, 10 apartments) modelled on buildings from
 * Europe, Asia, the Americas, Africa and Australasia, spread across all three ages. Registered via this file's
 * GLOBAL_HOME_DESIGNS array. Salt band 3850-3899: lot.r(3850) seeds a per-lot hash, every sub-variant roll is
 * hash01(base, k, 3851). Unpowered, abandoned, damaged or scorched lots emit strictly zero emissive.
 * Windows: residential band 0.23-0.88 (small homes use glass-batch panes, towers use kit windowRows with LOD
 * ribbons); steady accents (lanterns, pools) use 2.5+; nothing but beacons or signs goes above 0.9.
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
  rowYs,
  shade,
  weatherCol,
  windowRows,
} from '../kit.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from '../world/shared.ts';
import { flowerPatch } from '../homeVariants.ts';
import type { RealWorldDesign } from './types.ts';

/* ========================================================================================== */
/* Shared private helpers                                                                      */
/* ========================================================================================== */
/** Top of the 0.008 lawn / pad slab every builder stands on. */
const G = 0.008;
const BOARD = rgb('#5b4a3a');
const GLASS = rgb('#3f566c');
const LANTERN = rgb('#ffe6a8');

interface C {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  g: GeoBatch;
  e: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  /** 0 when dark, abandoned, damaged or scorched. */
  lit: number;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  rnd: (k: number) => number;
  seed: number;
}

function mk(lot: Lot): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const base = Math.floor(lot.r(3850) * 1e6);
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
    rnd: (k: number): number => hash01(base, k, 3851),
    seed: (base % 9973) + lot.tx * 13 + lot.ty * 7,
  };
}

/** One window pane on a vertical plane. Lit panes glow in the residential band; dark ones stay glass. */
function win(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, k: number, off = 0.005, forceLit = false): void {
  if (t1 - t0 < 0.006 || y1 - y0 < 0.006) return;
  if (c.boarded) {
    c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(BOARD), 0, off);
    return;
  }
  const on = c.lit > 0 && (forceLit || c.rnd(k) < 0.28 + c.lit * 0.6);
  if (on) c.f.face(c.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(GLASS, WARM_LIT, true, 0.14), 0.32 + c.rnd(k + 4001) * 0.5, off);
  else c.f.face(c.g, cu, cv, nu, nv, t0, t1, y0, y1, GLASS, 0, off);
}

/** `n` equal panes across tangent range [t0, t1]. */
function winRow(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, n: number, y0: number, h: number, k: number, wf = 0.5, off = 0.005, force = false): void {
  const pitch = (t1 - t0) / n;
  for (let i = 0; i < n; i++) {
    const tc = t0 + (i + 0.5) * pitch;
    win(c, cu, cv, nu, nv, tc - pitch * wf * 0.5, tc + pitch * wf * 0.5, y0, y0 + h, k + i * 3, off, force);
  }
}

/** Plane through the wall of side 0 (+v) / 1 (+u) / 2 (-v) / 3 (-u) of a rect. */
function sideGeom(u0: number, v0: number, u1: number, v1: number, side: number): { cu: number; cv: number; nu: number; nv: number; w: number } {
  if (side === 0) return { cu: (u0 + u1) / 2, cv: v1, nu: 0, nv: 1, w: u1 - u0 };
  if (side === 1) return { cu: u1, cv: (v0 + v1) / 2, nu: 1, nv: 0, w: v1 - v0 };
  if (side === 2) return { cu: (u0 + u1) / 2, cv: v0, nu: 0, nv: -1, w: u1 - u0 };
  return { cu: u0, cv: (v0 + v1) / 2, nu: -1, nv: 0, w: v1 - v0 };
}

/** Floors of equal window rows on one side of a rect. */
function winGrid(c: C, u0: number, v0: number, u1: number, v1: number, side: number, y0: number, floors: number, floorH: number, n: number, h: number, k: number, wf = 0.5, off = 0.005, margin = 0.02): void {
  const g = sideGeom(u0, v0, u1, v1, side);
  for (let fl = 0; fl < floors; fl++) {
    winRow(c, g.cu, g.cv, g.nu, g.nv, -g.w / 2 + margin, g.w / 2 - margin, n, y0 + fl * floorH, h, k + fl * 41, wf, off);
  }
}

/** Solid door panel (with an optional glowing fanlight above) on a vertical plane. */
function doorAt(c: C, cu: number, cv: number, nu: number, nv: number, t: number, w: number, y0: number, h: number, col: RGB, k = 1, fan = false): void {
  c.f.face(c.s, cu, cv, nu, nv, t - w / 2, t + w / 2, y0, y0 + h, col, 0, 0.006);
  if (fan) win(c, cu, cv, nu, nv, t - w / 2, t + w / 2, y0 + h + 0.004, y0 + h + 0.018, k, 0.006, true);
}

/** Steady warm porch or courtyard lantern (2.8 avoids the 0.9-2.0 neon flicker band). Dark metal when unpowered. */
function lantern(c: C, u: number, y: number, v: number, sz = 0.016): void {
  if (c.lit > 0) c.f.box(c.e, u, y, v, sz, sz * 1.3, sz, LANTERN, { e: 2.8 });
  else c.f.box(c.m, u, y, v, sz, sz * 1.3, sz, c.col('#4a4e54'));
}

function groundLawn(c: C, col: RGB = P.lawn): void {
  lawn(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col));
}

function groundPad(c: C, col: RGB): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col), 0, 0.008);
}

/** Free-standing house footprint capped so a lawn always shows. */
function houseBox(hu: number, hv: number, maxW: number, maxD: number, front = 0.15): { u0: number; u1: number; v0: number; v1: number } {
  const bw = Math.min((hu - 0.1) * 2, maxW);
  const bd = Math.min((hv - 0.12) * 2, maxD);
  const v1 = Math.min(hv - front, bd * 0.5);
  return { u0: -bw / 2, u1: bw / 2, v0: Math.max(-hv + 0.09, v1 - bd), v1 };
}

function tree(c: C, u: number, v: number, s: number, k: number, conifer = false): void {
  if (c.boarded) return;
  c.f.tree(u, v, s, c.rnd(k), conifer, G);
}

function shrub(c: C, u: number, v: number, r = 0.034, bloom?: RGB): void {
  if (c.boarded) return;
  c.f.dome(c.s, u, G + 0.002, v, r, c.col('#3c7a38'), 6, 3, 0.85);
  if (bloom) c.f.box(c.s, u, G + r * 0.72, v, r * 0.5, r * 0.25, r * 0.5, bloom);
}

/** Vertical wall quad along a plan edge a -> b walked clockwise (u right, v up); its outward normal faces away. */
function wallCW(f: Frame, bat: GeoBatch, a: [number, number], b: [number, number], y0: number, y1: number, col: RGB, e = 0): void {
  f.quad(bat, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col, e);
}

/** A window pane on a plan edge a -> b (clockwise), between fractions t0 and t1, pushed `off` outward. */
function segWin(c: C, a: [number, number], b: [number, number], t0: number, t1: number, y0: number, y1: number, k: number, off = 0.005, forceLit = false): void {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  const nx = -dz / len, nz = dx / len;
  const pa: [number, number] = [a[0] + dx * t0 + nx * off, a[1] + dz * t0 + nz * off];
  const pb: [number, number] = [a[0] + dx * t1 + nx * off, a[1] + dz * t1 + nz * off];
  if (c.boarded) {
    wallCW(c.f, c.s, pa, pb, y0, y1, c.wc(BOARD));
    return;
  }
  const on = c.lit > 0 && (forceLit || c.rnd(k) < 0.28 + c.lit * 0.6);
  if (on) wallCW(c.f, c.g, pa, pb, y0, y1, dayGlassTint(GLASS, WARM_LIT, true, 0.14), 0.32 + c.rnd(k + 4001) * 0.5);
  else wallCW(c.f, c.g, pa, pb, y0, y1, GLASS);
}

/** Polygon wall ring from plan points listed clockwise. */
function ringCW(f: Frame, bat: GeoBatch, pts: Array<[number, number]>, y0: number, y1: number, col: RGB): void {
  for (let i = 0; i < pts.length; i++) wallCW(f, bat, pts[i], pts[(i + 1) % pts.length], y0, y1, col);
}

/** Wobbly freeform slab (top fan + outward side ring) around (cu, cv). */
function blob(f: Frame, bat: GeoBatch, cu: number, cv: number, rx: number, rz: number, y: number, th: number, col: RGB, w1: number, w2: number, ph: number, seg = 22, topCol?: RGB, e = 0): void {
  const pt = (i: number): [number, number] => {
    const a = (i / seg) * Math.PI * 2;
    const k = 1 + w1 * Math.sin(2 * a + ph) + w2 * Math.sin(3 * a + ph * 1.7);
    return [cu + Math.cos(a) * rx * k, cv + Math.sin(a) * rz * k];
  };
  for (let i = 0; i < seg; i++) {
    const p0 = pt(i), p1 = pt(i + 1);
    f.tri(bat, [cu, y + th, cv], [p1[0], y + th, p1[1]], [p0[0], y + th, p0[1]], topCol ?? col, e);
    f.quad(bat, [p1[0], y, p1[1]], [p0[0], y, p0[1]], [p0[0], y + th, p0[1]], [p1[0], y + th, p1[1]], col, e);
  }
}

/** Battered (inward-sloping) box: walls lean in by `inset` over height h, flat top. */
function frustum(f: Frame, bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, y: number, h: number, inset: number, col: RGB, top?: RGB): void {
  const i = inset;
  f.quad(bat, [u0, y, v1], [u1, y, v1], [u1 - i, y + h, v1 - i], [u0 + i, y + h, v1 - i], col);
  f.quad(bat, [u1, y, v1], [u1, y, v0], [u1 - i, y + h, v0 + i], [u1 - i, y + h, v1 - i], shade(col, 0.9));
  f.quad(bat, [u1, y, v0], [u0, y, v0], [u0 + i, y + h, v0 + i], [u1 - i, y + h, v0 + i], shade(col, 0.82));
  f.quad(bat, [u0, y, v0], [u0, y, v1], [u0 + i, y + h, v1 - i], [u0 + i, y + h, v0 + i], shade(col, 0.95));
  f.flat(bat, u0 + i, v0 + i, u1 - i, v1 - i, y + h, top ?? col);
}

/** Convex planar polygon whose winding is flipped so the normal points away from `inside`. */
function polyOut(f: Frame, bat: GeoBatch, pts: Array<[number, number, number]>, inside: [number, number, number], col: RGB, e = 0): void {
  const [a, b, d] = [pts[0], pts[1], pts[2]];
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  const dot = nx * (a[0] - inside[0]) + ny * (a[1] - inside[1]) + nz * (a[2] - inside[2]);
  const ordered = dot >= 0 ? pts : [...pts].reverse();
  f.quad(bat, ordered[0], ordered[1], ordered[2], ordered[3], col, e);
}

/** Tapered log-style tree trunk + crown stand-in used as a cypress / poplar column. */
function cypress(c: C, u: number, v: number, h = 0.28): void {
  if (c.boarded) return;
  c.f.cyl(c.s, u, G + 0.002, v, 0.011, h * 0.22, c.col('#5a4332'), 5, 0.008);
  c.f.cyl(c.s, u, G + h * 0.18, v, 0.034, h * 0.82, c.col('#2f5c35'), 6, 0.008);
}

/** Pick a palette colour per unit with a per-lot offset, so rows differ lot to lot without Math.random. */
function palPick(c: C, pal: readonly string[], i: number, salt = 0): RGB {
  const off = Math.floor(c.rnd(900 + salt) * pal.length);
  return c.col(pal[(i + off) % pal.length]);
}

/** Row of `n` units along u spanning [u0, u1]; returns the unit edges. */
function unitEdges(u0: number, u1: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push(u0 + ((u1 - u0) * i) / n);
  return out;
}

const HOME_PAL_DOORS = ['#b8322c', '#2f5d9b', '#2f7d4f', '#e0b030', '#7a3b8a', '#d9622b'];

/* ========================================================================================== */
/* HOUSES                                                                                      */
/* ========================================================================================== */

/**
 * Anne Hathaway's Cottage, Shottery (Stratford-upon-Avon). Verified via Wikipedia / Shakespeare Birthplace Trust
 * listings: a 12-room timber-framed Tudor farmhouse (15th century core) under a deep thatched roof, with a brick
 * and stone ground storey and large chimneys, set in a cottage garden. Not verified: exact room layout, chimney count.
 */
function buildHathawayCottage(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c);
  const { u0, u1, v0, v1 } = houseBox(hu, hv, 0.8, 0.3, 0.2);
  const plaster = c.col('#eadfc2');
  const timber = c.col('#4a3626');
  const stone = c.col('#a79a82');
  const thatch = c.col('#b89a58');
  const brick = c.col('#a8553f');
  const h1 = 0.1, h2 = 0.075;
  const y0 = G;
  // stone / brick ground storey plinth and plastered, timbered main range
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y0, 0.03, stone, { top: shade(stone, 1.05) });
  f.rbox(s, u0, v0, u1, v1, y0 + 0.03, h1 + h2 - 0.03, plaster);
  const yTop = y0 + h1 + h2;
  // cross-wing facing the street at the left end
  const wu1 = u0 + (u1 - u0) * 0.3;
  const wv1 = v1 + 0.1;
  f.rbox(s, u0 + 0.01, v1 - 0.02, wu1, wv1, y0 + 0.03, h1 + h2 - 0.03, shade(plaster, 0.97));
  f.rbox(s, u0 + 0.006, v1 - 0.02, wu1 + 0.004, wv1 + 0.004, y0, 0.03, stone);
  pitchedRoof(f, u0 + 0.01, v1 - 0.02, wu1, wv1, yTop, 0.15, thatch, { kind: 'gable', ridgeU: false, overhang: 0.034, gableWall: plaster, trim: shade(thatch, 0.82) });
  pitchedRoof(f, u0, v0, u1, v1 - 0.04, yTop, 0.2, thatch, { kind: 'gable', ridgeU: true, overhang: 0.05, gableWall: plaster, trim: shade(thatch, 0.82), dormers: 2, lit: c.lit, seed: c.seed });
  // chimneys through the thatch
  for (const cu of [u1 - 0.09, u0 + (u1 - u0) * 0.58]) {
    f.box(s, cu, yTop + 0.06, v0 + (v1 - v0) * 0.3, 0.07, 0.19, 0.06, brick, { top: shade(brick, 0.8) });
    f.box(s, cu, yTop + 0.25, v0 + (v1 - v0) * 0.3, 0.085, 0.012, 0.075, shade(stone, 1.05));
  }
  // windows and door
  const front = v1 - 0.0;
  winRow(c, (wu1 + u0) / 2, wv1, 0, 1, -0.06, 0.06, 2, y0 + 0.05, 0.04, 11, 0.5);
  winRow(c, (wu1 + u0) / 2, wv1, 0, 1, -0.06, 0.06, 2, y0 + 0.125, 0.032, 21, 0.5);
  winRow(c, (wu1 + u1) / 2 + 0.1, front, 0, 1, -0.16, 0.16, 3, y0 + 0.05, 0.04, 31, 0.5);
  winRow(c, (wu1 + u1) / 2 + 0.1, front, 0, 1, -0.16, 0.16, 3, y0 + 0.125, 0.032, 41, 0.5);
  doorAt(c, (wu1 + u1) / 2 - 0.06, front, 0, 1, 0, 0.04, y0 + 0.032, 0.066, c.col('#3b2c22'));
  winGrid(c, u0, v0, u1, v1, 2, y0 + 0.05, 2, 0.075, 5, 0.036, 51);
  winGrid(c, u0, v0, u1, v1, 1, y0 + 0.05, 2, 0.075, 2, 0.036, 61);
  detail(f, () => {
    // exposed close-studded timber frame
    const nS = Math.max(6, Math.round((u1 - u0) / 0.06));
    for (let i = 0; i <= nS; i++) {
      const cu = u0 + 0.012 + ((u1 - u0 - 0.024) * i) / nS;
      f.face(s, cu, front, 0, 1, -0.0035, 0.0035, y0 + 0.032, yTop - 0.004, timber, 0, 0.0035);
    }
    f.face(s, (u0 + u1) / 2, front, 0, 1, -(u1 - u0) / 2 + 0.01, (u1 - u0) / 2 - 0.01, y0 + 0.1, y0 + 0.108, timber, 0, 0.0045);
    f.face(s, (u0 + wu1) / 2, wv1, 0, 1, -(wu1 - u0) / 2 + 0.01, (wu1 - u0) / 2 - 0.01, y0 + 0.1, y0 + 0.108, timber, 0, 0.0045);
    lantern(c, wu1 + 0.03, y0 + 0.09, v1 + 0.012);
    // picket fence and cottage garden
    const fv = hv - 0.045;
    f.rbox(s, -hu + 0.05, fv, hu - 0.05, fv + 0.006, G, 0.02, c.col('#f4f0e4'));
    for (const [pu, col] of [[-hu * 0.62, '#e06a8a'], [hu * 0.1, '#f2c03c'], [hu * 0.58, '#9a6fd0']] as const) {
      if (!c.boarded) flowerPatch(f, pu, hv - 0.09, 0.05, c.col(col), c.col('#3f7c35'), G + 0.0015);
    }
    shrub(c, u1 + 0.05, v0 + 0.06, 0.04, c.col('#e8a0b0'));
  });
  tree(c, Math.max(-hu + 0.1, u0 - 0.06), -hv + 0.11, 0.5, 12);
  tree(c, Math.min(hu - 0.1, u1 + 0.06), hv - 0.12, 0.46, 13);
}

/**
 * Gassho-zukuri farmhouse, Ogimachi, Shirakawa-go (UNESCO, Gifu). Verified via Japan ministry (MLIT) and Wikipedia
 * listings: steep thatched roofs said to resemble hands in prayer (roughly 60 degrees so snow slides off), timber
 * frame tied without nails, several working floors under the roof. Not verified: exact storey count per house.
 */
function buildGasshoFarmhouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#6d9f47'));
  const { u0, u1, v0, v1 } = houseBox(hu, hv, 0.5, 0.56, 0.16);
  const wood = c.col('#6f5239');
  const woodDk = c.col('#43322a');
  const thatch = c.col('#b29552');
  const paper = c.col('#d8cba4');
  const stone = c.col('#8f8a80');
  const y0 = G;
  // stone footing and two timber storeys
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y0, 0.022, stone, { top: shade(stone, 1.06) });
  f.rbox(s, u0, v0, u1, v1, y0 + 0.022, 0.15, wood);
  const eave = y0 + 0.172;
  // giant steep A-roof, gable end (the "praying hands") facing the street
  pitchedRoof(f, u0, v0, u1, v1, eave, 0.34, thatch, { kind: 'gable', ridgeU: false, overhang: 0.045, gableWall: wood, trim: shade(thatch, 0.8) });
  // lean-to entrance porch roof and rear shed
  f.rbox(s, u0 + 0.05, v1, u1 - 0.12, v1 + 0.07, y0 + 0.02, 0.012, woodDk);
  f.quad(s, [u0 + 0.04, y0 + 0.125, v1 + 0.085], [u1 - 0.1, y0 + 0.125, v1 + 0.085], [u1 - 0.1, y0 + 0.158, v1 + 0.004], [u0 + 0.04, y0 + 0.158, v1 + 0.004], shade(thatch, 1.03));
  for (const pu of [u0 + 0.06, u1 - 0.13]) f.box(s, pu, y0 + 0.032, v1 + 0.07, 0.01, 0.094, 0.01, woodDk);
  // shoji windows: two rows on the long sides, stacked on the gable triangle
  winGrid(c, u0, v0, u1, v1, 1, y0 + 0.05, 2, 0.065, 3, 0.04, 5, 0.6);
  winGrid(c, u0, v0, u1, v1, 3, y0 + 0.05, 2, 0.065, 3, 0.04, 15, 0.6);
  const gf = sideGeom(u0, v0, u1, v1, 0);
  winRow(c, gf.cu, v1, 0, 1, -0.17, 0.17, 3, y0 + 0.06, 0.05, 25, 0.5);
  winRow(c, gf.cu, v1, 0, 1, -0.11, 0.11, 2, y0 + 0.22, 0.045, 35, 0.5);
  winRow(c, gf.cu, v1, 0, 1, -0.05, 0.05, 1, y0 + 0.31, 0.04, 45, 0.5);
  winRow(c, gf.cu, v0, 0, -1, -0.15, 0.15, 3, y0 + 0.06, 0.05, 55, 0.5);
  winRow(c, gf.cu, v0, 0, -1, -0.1, 0.1, 2, y0 + 0.22, 0.045, 65, 0.5);
  doorAt(c, gf.cu, v1, 0, 1, 0.02, 0.07, y0 + 0.022, 0.1, paper, 2);
  detail(f, () => {
    // exposed gable framing members, hearth-smoke vent ridge cap and a veg plot with a storehouse
    f.face(s, gf.cu, v1, 0, 1, -0.2, 0.2, y0 + 0.172, y0 + 0.18, woodDk, 0, 0.0045);
    f.face(s, gf.cu, v1, 0, 1, -0.0035, 0.0035, y0 + 0.022, y0 + 0.5, woodDk, 0, 0.0035);
    lantern(c, u1 - 0.1, y0 + 0.1, v1 + 0.02);
    for (const [pu, pv] of [[-hu + 0.12, hv - 0.12], [-hu + 0.12, hv - 0.2]] as const) {
      f.rbox(s, pu - 0.07, pv - 0.025, pu + 0.07, pv + 0.025, G, 0.012, c.col('#5a4332'), { top: c.col('#4c8a3c') });
    }
  });
  // small kura storehouse with its own thatched gable, opposite the house
  const ku = Math.min(hu - 0.1, u1 + 0.13);
  if (ku - 0.05 > u1 + 0.02) {
    f.rbox(s, ku - 0.05, v0 + 0.02, ku + 0.05, v0 + 0.12, y0, 0.08, c.col('#d9cfb4'));
    pitchedRoof(f, ku - 0.05, v0 + 0.02, ku + 0.05, v0 + 0.12, y0 + 0.08, 0.1, thatch, { kind: 'gable', ridgeU: false, overhang: 0.02, gableWall: c.col('#d9cfb4') });
  }
  tree(c, -hu + 0.1, -hv + 0.1, 0.55, 14, true);
}

/**
 * Icelandic turf farm after Glaumbaer (Skagafjordur). Verified via Iceland National Museum / UNESCO tentative listing
 * pages: a cluster of timber gable fronts joined by narrow turf-covered rooms and a long passage, stone-and-turf walls,
 * grass-covered roofs. Not verified: number of gables (Glaumbaer has six), exact plan.
 */
function buildTurfFarm(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#76a24c'));
  const turf = c.col('#3a6a2a');
  const turfHi = c.col('#5d9a3c');
  const tar = c.col('#d6bf8c');
  const gravel = c.col('#cdc2a6');
  const trim = c.col('#f1ece0');
  const stone = c.col('#8e887c');
  const y0 = G;
  const u0 = -hu + 0.1, u1 = hu - 0.1;
  const n = Math.max(3, Math.min(5, Math.round((u1 - u0) / 0.2)));
  const edges = unitEdges(u0, u1, n);
  const v1 = Math.min(hv - 0.17, 0.14), v0 = Math.max(-hv + 0.1, v1 - 0.46);
  // long turf-banked passage spine at the rear linking every gable room
  f.rbox(s, u0, v0, u1, v0 + 0.14, y0, 0.07, c.col('#6a553f'), { top: turf });
  pitchedRoof(f, u0 - 0.004, v0, u1 + 0.004, v0 + 0.14, y0 + 0.07, 0.07, turf, { kind: 'gable', ridgeU: true, overhang: 0.016, gableWall: tar, trim: turfHi, ridgeCap: false });
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.012, b = edges[i + 1] - 0.012;
    const hh = 0.075 + 0.02 * ((i + Math.floor(c.rnd(3) * 3)) % 3 === 0 ? 1 : 0);
    // stone footing, turf side walls, tarred timber gable front
    f.rbox(s, a - 0.004, v0 + 0.1, b + 0.004, v1 + 0.004, y0, 0.026, stone);
    f.rbox(s, a, v0 + 0.1, b, v1 - 0.03, y0 + 0.026, hh, c.col('#6a553f'));
    f.rbox(s, a + 0.012, v1 - 0.03, b - 0.012, v1, y0 + 0.026, hh, tar);
    // pale gravel forecourt strip in front of each timber gable
    f.rbox(s, a + 0.012, v1 + 0.012, b - 0.012, v1 + 0.075, G, 0.002, gravel);
    pitchedRoof(f, a, v0 + 0.1, b, v1, y0 + 0.026 + hh, 0.095, turf, { kind: 'gable', ridgeU: false, overhang: 0.014, gableWall: tar, trim: turfHi });
    const cu = (a + b) / 2;
    winRow(c, cu, v1, 0, 1, -(b - a) * 0.22, (b - a) * 0.22, 1, y0 + 0.046, 0.04, 20 + i * 7, 1, 0.005);
    f.face(s, cu, v1, 0, 1, -(b - a) * 0.28, (b - a) * 0.28, y0 + 0.088, y0 + 0.094, trim, 0, 0.0035);
    detail(f, () => {
      f.face(s, cu, v1, 0, 1, -0.0045, 0.0045, y0 + 0.026, y0 + 0.07, trim, 0, 0.0035);
      if (i % 2 === 0) lantern(c, b - 0.02, y0 + 0.07, v1 + 0.01, 0.012);
    });
  }
  // gravel path from the yard to the street edge so the long turf roofs have a frame
  f.rbox(s, -0.04, v1 + 0.075, 0.04, hv - 0.02, G, 0.002, gravel);
  detail(f, () => {
    // turf-and-stone yard wall and stepping stones
    f.rbox(s, u0, hv - 0.075, u0 + 0.22, hv - 0.06, G, 0.026, stone);
    f.rbox(s, u1 - 0.22, hv - 0.075, u1, hv - 0.06, G, 0.026, stone);
    for (let i = 0; i < 3; i++) f.box(s, (u0 + u1) / 2 + (i - 1) * 0.015, G, hv - 0.1 + i * 0.03, 0.04, 0.004, 0.026, shade(stone, 1.1));
  });
  tree(c, hu - 0.1, hv - 0.12, 0.34, 15, true);
}

/**
 * Robie House, Chicago (Frank Lloyd Wright, 1909-10). Verified via Wikipedia / Wright Trust listings: a Prairie
 * School house of long thin Roman bricks, strongly horizontal low-pitched hipped roofs with deep cantilevered
 * overhangs, bands of art-glass windows, staggered two-storey and one-storey masses and a walled terrace.
 * Not verified: exact dimensions and roof tile colour.
 */
function buildRobieHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c);
  const brick = c.col('#b86a45');
  const lime = c.col('#e4dcc6');
  const tile = c.col('#b9784f');
  const y0 = G;
  const bw = Math.min((hu - 0.06) * 2, 0.88);
  const u0 = -bw / 2, u1 = bw / 2;
  const v0 = -hv + 0.1, v1 = Math.min(hv - 0.14, v0 + 0.62);
  // low terrace wall with limestone coping along the street
  f.rbox(s, u0, v1 + 0.02, u1, v1 + 0.1, y0, 0.028, brick, { top: lime });
  // main two-storey living block (set back) with the garage wing and a lower entry block in front
  const mu0 = u0 + bw * 0.18, mu1 = u1;
  f.rbox(s, mu0, v0, mu1, v0 + 0.3, y0 + 0.003, 0.2, brick);
  f.rbox(s, mu0 - 0.004, v0 - 0.004, mu1 + 0.004, v0 + 0.304, y0 + 0.095, 0.008, lime);
  const lu1 = u0 + bw * 0.74;
  f.rbox(s, u0, v0 + 0.2, lu1, v1, y0 + 0.003, 0.098, brick);
  f.rbox(s, u0 - 0.004, v0 + 0.196, lu1 + 0.004, v1 + 0.004, y0 + 0.07, 0.008, lime);
  // hip roofs with huge overhangs
  pitchedRoof(f, mu0, v0, mu1, v0 + 0.3, y0 + 0.203, 0.05, tile, { kind: 'hip', overhang: 0.075, trim: lime });
  pitchedRoof(f, u0, v0 + 0.2, lu1, v1, y0 + 0.101, 0.04, shade(tile, 0.97), { kind: 'hip', overhang: 0.07, trim: lime });
  // art-glass ribbon windows
  winGrid(c, mu0, v0, mu1, v0 + 0.3, 0, y0 + 0.04, 1, 0.1, 9, 0.045, 71, 0.74);
  winGrid(c, mu0, v0, mu1, v0 + 0.3, 0, y0 + 0.125, 1, 0.1, 9, 0.05, 81, 0.74);
  winGrid(c, u0, v0 + 0.2, lu1, v1, 0, y0 + 0.032, 1, 0.1, 7, 0.042, 91, 0.7);
  winGrid(c, mu0, v0, mu1, v0 + 0.3, 1, y0 + 0.125, 1, 0.1, 3, 0.05, 101, 0.7);
  winGrid(c, u0, v0 + 0.2, lu1, v1, 3, y0 + 0.032, 1, 0.1, 2, 0.04, 111, 0.6);
  detail(f, () => {
    doorAt(c, u0 + bw * 0.4, v1, 0, 1, 0, 0.034, y0 + 0.003, 0.05, c.col('#4a3a2a'));
    lantern(c, u0 + bw * 0.4 + 0.035, y0 + 0.06, v1 + 0.012);
    for (const pu of [u0 + 0.06, u0 + bw * 0.5, u1 - 0.06]) {
      f.rbox(s, pu - 0.03, v1 + 0.03, pu + 0.03, v1 + 0.09, y0 + 0.028, 0.014, c.col('#4f8a3c'));
    }
  });
  tree(c, -hu + 0.1, hv - 0.1, 0.5, 16);
  tree(c, hu - 0.1, hv - 0.1, 0.46, 17);
}

/**
 * Rietveld Schroder House, Utrecht (1924). Verified via MoMA / Rietveld Schroder Huis listings: a De Stijl house of
 * flat white, grey and black planes with primary red, yellow and blue accents on frames and slabs, cantilevered
 * balconies, sliding glazed corners, built as the end of a brick terrace. Not verified: precise colour of each slab.
 */
function buildSchroderHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#74a64e'));
  const white = c.col('#f1efe8');
  const grey = c.col('#b9b8b4');
  const dark = c.col('#2f3236');
  const red = c.col('#c8342b');
  const blue = c.col('#2f56a6');
  const yellow = c.col('#e8bf2f');
  const brick = c.col('#a5604a');
  const y0 = G;
  const u0 = -hu + 0.14, u1 = Math.min(hu - 0.14, u0 + 0.74);
  const v0 = -hv + 0.12, v1 = Math.min(hv - 0.16, v0 + 0.56);
  const h1 = 0.15, h2 = 0.125;
  // end-of-terrace brick party wall and neighbour rowhouse stub
  f.rbox(s, u0 - 0.1, v0, u0 - 0.002, v1, y0, 0.38, brick, { top: shade(brick, 0.85) });
  winGrid(c, u0 - 0.1, v0, u0 - 0.002, v1, 2, y0 + 0.05, 3, 0.11, 2, 0.045, 131, 0.5);
  // ground floor and set-back upper floor as stacked white planes
  f.rbox(s, u0, v0, u1, v1, y0, h1, white, { top: grey });
  const um = u0 + (u1 - u0) * 0.12;
  f.rbox(s, um, v0 + 0.02, u1 - 0.03, v1 - 0.09, y0 + h1 + 0.004, h2, shade(white, 0.98), { top: grey });
  const slabY = y0 + h1 + 0.004 + h2;
  // slab planes (roof, balcony, canopy) and slender posts in primary colours
  f.rbox(s, um - 0.03, v0 - 0.01, u1 + 0.05, v1 - 0.04, slabY, 0.014, dark, { top: grey });
  f.rbox(s, u1 - 0.04, v1 - 0.16, u1 + 0.09, v1 + 0.05, y0 + h1 + 0.004, 0.012, blue, { top: shade(blue, 1.15) });
  f.rbox(s, u0 + 0.03, v1 - 0.01, u0 + 0.24, v1 + 0.09, y0 + h1 - 0.004, 0.012, grey, { top: shade(grey, 1.05) });
  f.box(s, u1 + 0.085, y0 + 0.003, v1 + 0.045, 0.008, h1 + 0.017, 0.008, red);
  f.box(s, u0 + 0.235, y0 + 0.003, v1 + 0.085, 0.008, h1 - 0.007, 0.008, yellow);
  // primary-colour planes standing on the roof slab, and a blue and a red panel on the street front
  f.rbox(s, u1 - 0.17, v0 + 0.03, u1 - 0.152, v1 - 0.07, slabY + 0.014, 0.1, red);
  f.rbox(s, um + 0.07, v0 + 0.05, um + 0.15, v0 + 0.066, slabY + 0.014, 0.06, yellow);
  f.rbox(s, u1 - 0.1, v1, u1 - 0.01, v1 + 0.014, y0, h1, blue);
  f.rbox(s, u0 + 0.005, v1, u0 + 0.05, v1 + 0.014, y0, h1, red);
  // glazed windows with black frames
  const g1 = sideGeom(u0, v0, u1, v1, 0);
  winRow(c, (u0 + 0.06 + u1 - 0.12) / 2, v1, 0, 1, -(u1 - u0 - 0.18) / 2, (u1 - u0 - 0.18) / 2, 4, y0 + 0.035, 0.08, 141, 0.6);
  winRow(c, (um + u1 - 0.03) / 2, v1 - 0.09, 0, 1, -0.24, 0.24, 3, y0 + h1 + 0.03, 0.07, 151, 0.6);
  winGrid(c, u0, v0, u1, v1, 1, y0 + 0.035, 1, 0.1, 3, 0.08, 161, 0.5);
  winGrid(c, u0, v0, u1, v1, 2, y0 + 0.035, 1, 0.1, 4, 0.08, 171, 0.5);
  winGrid(c, um, v0 + 0.02, u1 - 0.03, v1 - 0.09, 2, y0 + h1 + 0.03, 1, 0.1, 3, 0.07, 181, 0.5);
  detail(f, () => {
    f.face(s, g1.cu, v1, 0, 1, -0.3, 0.26, y0 + 0.118, y0 + 0.126, dark, 0, 0.0045);
    doorAt(c, u0 + 0.12, v1, 0, 1, 0, 0.034, y0, 0.08, dark);
    lantern(c, u0 + 0.17, y0 + 0.1, v1 + 0.012);
    f.rbox(s, um + 0.02, v1 - 0.095, u1 - 0.04, v1 - 0.086, slabY + 0.014, 0.01, dark);
  });
  tree(c, hu - 0.1, -hv + 0.1, 0.5, 18);
}

/**
 * Farnsworth House, Plano, Illinois (Mies van der Rohe, 1951). Verified via Wikipedia / NPS listings: a single-room
 * glass and white-painted steel pavilion (about 77 x 28 ft) lifted on eight I-beam columns above a flood plain, with
 * a lower travertine terrace and a central service core. Not verified: exact column spacing.
 */
function buildFarnsworthHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6ea84c'));
  const white = c.col('#f6f6f2');
  const stone = c.col('#e0d6c0');
  const wood = c.col('#9a6a45');
  const bw = Math.min((hu - 0.1) * 2, 0.84);
  const u0 = -bw / 2, u1 = bw / 2;
  const v0 = -0.2, v1 = Math.min(hv - 0.16, 0.2);
  const lift = 0.07;
  const fy = G + lift;
  const wallH = 0.118;
  // eight white columns, floor and roof slabs
  const cols = 4;
  for (let i = 0; i < cols; i++) {
    const cu = u0 + 0.03 + ((u1 - u0 - 0.06) * i) / (cols - 1);
    for (const cv of [v0 + 0.012, v1 - 0.012]) f.box(s, cu, G, cv, 0.014, lift + wallH, 0.014, white);
  }
  f.rbox(s, u0, v0, u1, v1, fy - 0.012, 0.012, white, { top: shade(white, 0.96) });
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, fy + wallH, 0.012, white, { top: c.col('#6c6e6c') });
  // lower travertine terrace on the street side with steps, and a smaller upper terrace
  const tu1 = u0 + bw * 0.62;
  f.rbox(s, u0 + bw * 0.04, v1 + 0.0, tu1, v1 + 0.18, G + 0.0, lift - 0.012, stone, { top: shade(stone, 1.04) });
  f.rbox(s, tu1, v1 + 0.0, tu1 + 0.1, v1 + 0.1, G, 0.034, shade(stone, 0.96), { top: shade(stone, 1.0) });
  // glass box with a wooden service core in the middle
  const glass = dayGlassTint(GLASS, COOL_LIT, c.lit > 0, 0.1);
  const gy = fy + 0.0, gh = wallH - 0.004;
  f.rbox(g, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, gy, gh, glass, { e: c.lit > 0 ? 0.3 : 0 });
  const cu0 = (u0 + u1) / 2 - 0.09, cu1 = (u0 + u1) / 2 + 0.08;
  f.rbox(s, cu0, v0 + 0.07, cu1, v1 - 0.07, fy, wallH - 0.012, wood, { top: shade(wood, 0.9) });
  if (c.lit > 0) {
    // warm interior glow in the open living area (residential band)
    f.flat(c.e, u0 + 0.02, v1 - 0.06, cu0 - 0.01, v1 - 0.02, fy + 0.035, mix(GLASS, WARM_LIT, 0.35), 0.42);
    f.flat(c.e, cu1 + 0.01, v1 - 0.06, u1 - 0.02, v1 - 0.02, fy + 0.035, mix(GLASS, WARM_LIT, 0.35), 0.5);
  }
  detail(f, () => {
    lantern(c, u0 + bw * 0.04 + 0.02, G + 0.04, v1 + 0.16);
    // glazing mullions in white steel
    for (let i = 0; i <= 8; i++) {
      const cu = u0 + 0.02 + ((u1 - u0 - 0.04) * i) / 8;
      f.box(s, cu, gy, v1 - 0.004, 0.004, gh, 0.005, white);
    }
  });
  tree(c, -hu + 0.1, hv - 0.11, 0.62, 19);
  tree(c, hu - 0.1, hv - 0.11, 0.6, 20);
  tree(c, -hu + 0.1, -hv + 0.1, 0.6, 21);
  tree(c, hu - 0.1, -hv + 0.1, 0.55, 22);
}

/**
 * Casa das Canoas, Rio de Janeiro (Oscar Niemeyer, 1953). Verified via Iconic Houses / Wikipedia listings: Niemeyer's
 * own house, a free-form concrete roof slab on thin pilotis over curved glass walls, a boulder left in place
 * passing through the living space, and a kidney-shaped pool. Not verified: slab outline (approximated).
 */
function buildCanoasHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6fa24c'));
  const white = c.col('#f3f1ea');
  const rock = c.col('#9a9486');
  const rx = Math.min(hu - 0.14, 0.42), rz = Math.min(hv - 0.18, 0.28);
  const cu = -0.04, cv = -0.04;
  const y0 = G;
  const floorY = y0 + 0.012;
  // terrace slab and boulder
  blob(f, s, cu, cv, rx * 1.0, rz * 1.0, y0, 0.012, c.col('#e2dccb'), 0.08, 0.05, 0.4, 20);
  f.ellipsoid(s, cu + rx * 0.2, 0.077, cv, 0.075, 0.075, 0.06, rock, 9, 5);
  // glass living space inside the roof footprint
  const gh = 0.11;
  const gl = dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12);
  const seg = 18;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const k0 = 1 + 0.08 * Math.sin(2 * a0 + 0.4) + 0.05 * Math.sin(3 * a0 + 0.68);
    const k1 = 1 + 0.08 * Math.sin(2 * a1 + 0.4) + 0.05 * Math.sin(3 * a1 + 0.68);
    const p0: [number, number] = [cu + Math.cos(a0) * rx * 0.74 * k0, cv + Math.sin(a0) * rz * 0.74 * k0];
    const p1: [number, number] = [cu + Math.cos(a1) * rx * 0.74 * k1, cv + Math.sin(a1) * rz * 0.74 * k1];
    const on = c.lit > 0 && i % 4 !== 1;
    f.quad(g, [p1[0], floorY, p1[1]], [p0[0], floorY, p0[1]], [p0[0], floorY + gh, p0[1]], [p1[0], floorY + gh, p1[1]], gl, on ? 0.5 + c.rnd(i + 3) * 0.32 : 0);
  }
  // free-form roof slab on thin pilotis
  const roofY = floorY + gh + 0.012;
  blob(f, s, cu, cv, rx, rz, roofY, 0.014, c.col('#6f7476'), 0.11, 0.07, 0.4, 24, c.col('#868b8d'));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    f.cyl(s, cu + Math.cos(a) * rx * 0.88, floorY, cv + Math.sin(a) * rz * 0.88, 0.006, gh + 0.012, white, 5);
  }
  // kidney pool beside the house
  const px = Math.min(hu - 0.2, cu + rx * 0.7), pz = Math.max(-hv + 0.12, cv - rz - 0.0);
  const poolCol = c.boarded ? c.col('#5a676c') : c.col('#2fd2ee');
  blob(f, s, px - 0.1, pz + 0.02, 0.18, 0.07, y0, 0.006, c.col('#eef2f4'), 0.12, 0.08, 1.1, 16);
  blob(f, c.lit > 0 ? c.e : s, px - 0.1, pz + 0.02, 0.15, 0.05, y0 + 0.0065, 0.003, poolCol, 0.12, 0.08, 1.1, 16, undefined, c.lit > 0 ? 2.55 : 0);
  detail(f, () => {
    lantern(c, cu + rx * 0.5, y0 + 0.04, cv + rz * 0.9);
    shrub(c, cu - rx * 0.9, cv + rz * 0.7, 0.04, c.col('#e0607a'));
  });
  tree(c, -hu + 0.1, hv - 0.1, 0.6, 23);
  tree(c, hu - 0.1, -hv + 0.1, 0.58, 24);
}

/**
 * Casa do Penedo ("Stone House"), Fafe, Portugal (built 1972-74). Verified via Wikipedia: four huge granite boulders
 * form its foundation, walls and ceiling. Other details (windows, rock-cut pool, wooden door) come from news and
 * travel articles. Not verified: exact boulder placement; the masonry infill and pool are approximated.
 */
function buildPenedoHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#6d9a4a'));
  const g1 = c.col('#c6bfb0'), g2 = c.col('#b4ad9d'), g3 = c.col('#d4cdbf');
  const y0 = G;
  const W = Math.min(hu - 0.12, 0.38);
  // two big boulders as the side walls, a third bridging as the roof, a fourth as the garden rock
  f.ellipsoid(s, -W * 0.72, 0.112, -0.02, W * 0.42, 0.11, 0.2, g1, 10, 6);
  f.ellipsoid(s, W * 0.72, 0.102, 0.0, W * 0.4, 0.1, 0.19, g2, 10, 6);
  f.ellipsoid(s, 0, y0 + 0.17, -0.03, W * 0.95, 0.075, 0.2, g3, 11, 6);
  f.ellipsoid(s, W * 1.0, 0.047, -hv + 0.17, 0.09, 0.045, 0.075, g2, 8, 4);
  // masonry infill with door and windows between the walls
  const mu0 = -W * 0.38, mu1 = W * 0.38;
  const mv = 0.15;
  f.rbox(s, mu0, mv - 0.07, mu1, mv, y0, 0.15, c.col('#b4a58a'));
  doorAt(c, 0, mv, 0, 1, 0.0, 0.04, y0 + 0.002, 0.07, c.col('#5a3d28'));
  win(c, (mu0 + 0.03), mv, 0, 1, -0.018, 0.018, y0 + 0.05, y0 + 0.09, 301, 0.005, true);
  win(c, -0.065, mv, 0, 1, -0.005, 0.005, y0 + 0.03, y0 + 0.105, 331, 0.005, true);
  win(c, 0.065, mv, 0, 1, -0.005, 0.005, y0 + 0.03, y0 + 0.105, 341, 0.005, true);
  win(c, (mu1 - 0.03), mv, 0, 1, -0.018, 0.018, y0 + 0.05, y0 + 0.09, 311, 0.005, true);
  win(c, 0, mv, 0, 1, -0.02, 0.02, y0 + 0.108, y0 + 0.14, 321, 0.005, true);
  // pool carved beside the rocks and a flat stone terrace
  f.rbox(s, -W * 0.8, mv + 0.025, W * 0.8, mv + 0.17, y0, 0.01, c.col('#cfc5b0'), { top: c.col('#d8cfbb') });
  if (hv > 0.7) {
    f.rbox(s, -W * 0.6, mv + 0.2, W * 0.15, mv + 0.28, y0, 0.006, c.col('#d8d4cc'));
    f.rbox(s, -W * 0.58, mv + 0.208, W * 0.13, mv + 0.272, y0 + 0.007, 0.003, c.boarded ? c.col('#5a676c') : c.col('#45bcd0'), { e: c.lit > 0 ? 2.55 : 0 });
  }
  detail(f, () => {
    lantern(c, mu1 + 0.04, y0 + 0.1, mv + 0.012);
    shrub(c, -W * 0.9, mv + 0.07, 0.04, c.col('#f0c040'));
    shrub(c, W * 0.9, mv + 0.07, 0.04, c.col('#e08a7a'));
  });
  tree(c, -hu + 0.1, -hv + 0.1, 0.6, 25);
  tree(c, hu - 0.1, hv - 0.1, 0.5, 26, true);
  tree(c, -hu + 0.1, hv - 0.1, 0.5, 27);
}

/**
 * Cube Houses (Kubuswoningen), Rotterdam (Piet Blom, 1984). Verified via Wikipedia / ArchDaily listings: cubes tilted
 * 45 degrees and set on hexagonal concrete pylons over a pedestrian bridge, forming a stylised forest of cube-trees,
 * with small windows on every face. Not verified: exact cladding colours (ochre-yellow cubes assumed).
 */
function buildCubeHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const wall = c.col('#e0b441');
  const wallDk = c.col('#b88b2c');
  const pylon = c.col('#9b9a96');
  const edge = Math.min(0.37, (Math.min(hu, hv) - 0.12) / 0.82);
  const R = edge * 0.8165;
  const nCubes = Math.max(1, Math.min(3, Math.floor((hu * 2 - 0.12) / (R * 2 + 0.05))));
  const diag = edge * 1.732;
  const py = 0.23;
  const y0 = G;
  for (let k = 0; k < nCubes; k++) {
    const cu = nCubes === 1 ? 0 : -hu + 0.06 + R + (k * (hu * 2 - 0.12 - 2 * R)) / (nCubes - 1);
    const cv = (k % 2 === 0 ? 1 : -1) * Math.min(0.1, hv - 0.14 - R) * (nCubes === 1 ? 0 : 1);
    // hexagonal concrete pylon + stair core
    f.cyl(s, cu, y0, cv, edge * 0.3, py, pylon, 6, edge * 0.26, shade(pylon, 1.1));
    const cy = y0 + py + diag / 2;
    // cube rotated so the body diagonal is vertical
    const up: [number, number, number] = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
    const e1: [number, number, number] = [1 / Math.SQRT2, -1 / Math.SQRT2, 0];
    const e2: [number, number, number] = [up[1] * e1[2] - up[2] * e1[1], up[2] * e1[0] - up[0] * e1[2], up[0] * e1[1] - up[1] * e1[0]];
    const h = edge / 2;
    const V = (sx: number, sy: number, sz: number): [number, number, number] => {
      const x = sx * h, y = sy * h, z = sz * h;
      return [
        cu + x * e1[0] + y * e1[1] + z * e1[2],
        cy + x * up[0] + y * up[1] + z * up[2],
        cv + x * e2[0] + y * e2[1] + z * e2[2],
      ];
    };
    const mid: [number, number, number] = [cu, cy, cv];
    const faces: Array<{ q: Array<[number, number, number]>; ctr: [number, number, number]; col: RGB }> = [
      { q: [V(1, 1, 1), V(1, -1, 1), V(1, -1, -1), V(1, 1, -1)], ctr: V(1, 0, 0), col: wall },
      { q: [V(-1, 1, 1), V(-1, -1, 1), V(-1, -1, -1), V(-1, 1, -1)], ctr: V(-1, 0, 0), col: shade(wall, 0.84) },
      { q: [V(1, 1, 1), V(-1, 1, 1), V(-1, 1, -1), V(1, 1, -1)], ctr: V(0, 1, 0), col: shade(wallDk, 1.12) },
      { q: [V(1, -1, 1), V(-1, -1, 1), V(-1, -1, -1), V(1, -1, -1)], ctr: V(0, -1, 0), col: shade(wallDk, 0.8) },
      { q: [V(1, 1, 1), V(-1, 1, 1), V(-1, -1, 1), V(1, -1, 1)], ctr: V(0, 0, 1), col: shade(wall, 0.92) },
      { q: [V(1, 1, -1), V(-1, 1, -1), V(-1, -1, -1), V(1, -1, -1)], ctr: V(0, 0, -1), col: shade(wall, 1.06) },
    ];
    faces.forEach((fc, fi) => {
      polyOut(f, s, fc.q, mid, fc.col);
      // a small square window set 0.004 proud of each face, glowing when lit
      const inw: Array<[number, number, number]> = fc.q.map((p) => [
        fc.ctr[0] + (p[0] - fc.ctr[0]) * 0.32 + (fc.ctr[0] - mid[0]) * 0.012,
        fc.ctr[1] + (p[1] - fc.ctr[1]) * 0.32 + (fc.ctr[1] - mid[1]) * 0.012,
        fc.ctr[2] + (p[2] - fc.ctr[2]) * 0.32 + (fc.ctr[2] - mid[2]) * 0.012,
      ]);
      const on = !c.boarded && c.lit > 0 && c.rnd(70 + fi + k * 7) < 0.3 + c.lit * 0.6;
      polyOut(f, c.boarded ? s : c.g, inw, mid, c.boarded ? c.wc(BOARD) : on ? dayGlassTint(GLASS, WARM_LIT, true, 0.14) : GLASS, on ? 0.4 + c.rnd(80 + fi) * 0.4 : 0);
    });
  }
  // street-level shops tucked between the pylons (the Blaak market side) and a raised concrete walkway in front
  const shopV1 = hv - 0.14;
  f.rbox(s, -hu + 0.12, shopV1 - 0.07, hu - 0.12, shopV1, y0, 0.07, c.col('#c9c2b4'), { top: c.col('#8f8a80') });
  for (let i = 0; i < 4; i++) {
    const wu = -hu + 0.2 + ((hu * 2 - 0.4) * i) / 3;
    win(c, wu, shopV1, 0, 1, -0.035, 0.035, y0 + 0.012, y0 + 0.055, 700 + i * 3, 0.005, i % 2 === 0);
  }
  f.rbox(s, -hu + 0.1, shopV1 + 0.012, hu - 0.1, hv - 0.06, y0, 0.012, c.col('#a7a39a'), { top: c.col('#b9b5ab') });
  tree(c, -hu + 0.09, hv - 0.1, 0.4, 29);
  tree(c, hu - 0.09, hv - 0.1, 0.4, 30);
  detail(f, () => {
    lantern(c, -hu + 0.1, y0 + 0.05, hv - 0.1);
    lantern(c, hu - 0.1, y0 + 0.05, hv - 0.1);
    for (const u of [-hu + 0.07, hu - 0.07]) f.rbox(s, u - 0.02, -hv + 0.04, u + 0.02, hv - 0.04, y0, 0.01, c.col('#5f8e48'), { top: c.col('#6aa04f') });
  });
}

/* ========================================================================================== */
/* TOWNHOUSES                                                                                  */
/* ========================================================================================== */

/** Row bounds shared by the terraces: full lot width, shallow depth toward the street. */
function rowBox(hu: number, hv: number, depth: number, front = 0.1): { u0: number; u1: number; v0: number; v1: number } {
  const v1 = hv - front;
  return { u0: -hu + 0.05, u1: hu - 0.05, v0: Math.max(-hv + 0.05, v1 - depth), v1 };
}

/**
 * Bryggen Hanseatic wharf, Bergen. Verified via UNESCO / Riksantikvaren listings: rows of narrow timber merchant
 * houses with gables to the harbour, rebuilt after fires (about a quarter date after 1702). Not verified: colours
 * (painted ochre, red and white assumed), storey counts, hoist-beam detail.
 */
function buildBryggen(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.gravel);
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.62, 0.2);
  const n = Math.max(3, Math.round((u1 - u0) / 0.27));
  const edges = unitEdges(u0, u1, n);
  const pal = ['#c9863a', '#b5463a', '#e4d9bd', '#d6b24a', '#9a4a3a', '#cfc0a0'];
  const roofCol = c.col('#6f4a38');
  // timber wharf deck in front
  f.rbox(s, u0, v1, u1, v1 + 0.1, G, 0.012, c.col('#8a6a48'), { top: c.col('#9b7a54') });
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.004, b = edges[i + 1] - 0.004;
    const fl = 3 + ((i + Math.floor(c.rnd(4) * 3)) % 2);
    const wall = palPick(c, pal, i);
    const hh = fl * 0.085;
    f.rbox(s, a, v0, b, v1, G, hh, wall);
    pitchedRoof(f, a, v0, b, v1, G + hh, 0.17 + (i % 2) * 0.03, roofCol, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: wall, trim: c.col('#f0ead8') });
    const cu = (a + b) / 2;
    for (let l = 0; l < fl; l++) winRow(c, cu, v1, 0, 1, -(b - a) * 0.34, (b - a) * 0.34, 2, G + 0.03 + l * 0.085, 0.036, 100 + i * 11 + l * 5, 0.55);
    // loading hatch in the gable with a hoist beam
    f.face(s, cu, v1, 0, 1, -0.014, 0.014, G + hh + 0.05, G + hh + 0.09, c.col('#3a2a20'), 0, 0.006);
    detail(f, () => {
      f.box(c.m, cu, G + hh + 0.13, v1 + 0.03, 0.006, 0.006, 0.07, c.col('#3a3e44'));
      winGrid(c, a, v0, b, v1, 1, G + 0.03, fl, 0.085, 1, 0.036, 900 + i * 9, 0.5);
      if (i % 2 === 0) lantern(c, b - 0.02, G + 0.05, v1 + 0.012, 0.012);
    });
  }
  tree(c, -hu + 0.09, -hv + 0.09, 0.4, 28, true);
}

/**
 * Rainbow Row, East Bay Street, Charleston (13 pastel houses, c.1741-1845). Verified via Wikipedia: thirteen buildings
 * with shared party walls, pastel colours from the 1930s-40s restoration, ground-floor shops under living floors, one
 * Flemish-gabled house. Not verified: shutters, per-house storey counts, dormer count.
 */
function buildRainbowRow(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.5, 0.12);
  const n = Math.max(3, Math.round((u1 - u0) / 0.24));
  const edges = unitEdges(u0, u1, n);
  const pal = ['#e9a3b4', '#f1d57a', '#8fb9d9', '#a9d6a0', '#f0b48a', '#c3a5d8', '#f3e6c0'];
  const shutter = c.col('#2d4a3a');
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.002, b = edges[i + 1] - 0.002;
    const fl = i % 3 === 1 ? 3 : 4;
    const wall = palPick(c, pal, i * 2);
    const hh = fl * 0.092;
    f.rbox(s, a, v0, b, v1, G, hh, wall);
    f.rbox(s, a - 0.001, v1 - 0.0, b + 0.001, v1 + 0.006, G + hh - 0.012, 0.012, c.col('#f6f2e6'));
    pitchedRoof(f, a, v0, b, v1 - 0.01, G + hh + 0.012, 0.08, c.col('#6c5a52'), { kind: 'hip', overhang: 0.008, dormers: i % 2, lit: c.lit, seed: c.seed + i });
    const cu = (a + b) / 2;
    for (let l = 0; l < fl; l++) {
      if (l === 0) {
        doorAt(c, cu - (b - a) * 0.2, v1, 0, 1, 0, 0.034, G + 0.004, 0.058, c.col('#2f2a26'), 2, true);
        winRow(c, cu + (b - a) * 0.22, v1, 0, 1, -0.02, 0.02, 1, G + 0.025, 0.04, 200 + i, 1);
      } else winRow(c, cu, v1, 0, 1, -(b - a) * 0.36, (b - a) * 0.36, 2, G + l * 0.092 + 0.025, 0.044, 300 + i * 13 + l * 3, 0.5);
    }
    detail(f, () => {
      for (let l = 1; l < fl; l++) for (const sd of [-1, 1]) {
        const su = cu + sd * ((b - a) * 0.36 + 0.016);
        f.face(s, su, v1, 0, 1, -0.006, 0.006, G + l * 0.092 + 0.022, G + l * 0.092 + 0.072, shutter, 0, 0.0045);
      }
      if (i === 0 || i === n - 1) lantern(c, i === 0 ? a + 0.02 : b - 0.02, G + 0.07, v1 + 0.012);
      winGrid(c, a, v0, b, v1, 2, G + 0.03, fl, 0.092, 2, 0.04, 700 + i * 5, 0.5);
    });
  }
  tree(c, hu - 0.09, hv - 0.06, 0.4, 29);
}

/**
 * Nyhavn, Copenhagen. Verified via Wikipedia / Visit Copenhagen listings: a 17th-century canal harbour lined by tall
 * brightly painted 17th-18th century townhouses with wooden ships moored in the canal. Not verified: colour set and
 * exact house heights; boats are generic wooden sailing boats.
 */
function buildNyhavn(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, P.paving);
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.42, 0.28);
  const n = Math.max(3, Math.round((u1 - u0) / 0.2));
  const edges = unitEdges(u0, u1, n);
  const pal = ['#d8b33a', '#c0392b', '#2f6ea5', '#e9e3d0', '#e07a2f', '#6aa08a', '#c9a98a'];
  // quay then canal with moored boats at the front edge
  f.rbox(s, -hu + 0.03, v1, hu - 0.03, v1 + 0.1, G, 0.014, c.col('#8d8a84'), { top: c.col('#a7a399') });
  f.rbox(g, -hu + 0.03, v1 + 0.1, hu - 0.03, hv - 0.03, 0.0, 0.016, c.col('#3f93b5'), { top: c.col('#4aa3c4') });
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.003, b = edges[i + 1] - 0.003;
    const fl = 3 + ((i * 2 + Math.floor(c.rnd(5) * 3)) % 3);
    const wall = palPick(c, pal, i, 1);
    const hh = fl * 0.09;
    f.rbox(s, a, v0, b, v1, G, hh, wall);
    const cu = (a + b) / 2;
    if (i % 2 === 0) pitchedRoof(f, a + 0.012, v0, b - 0.012, v1, G + hh, 0.1, c.col('#7a4a3a'), { kind: 'gable', ridgeU: false, overhang: 0.01, gableWall: wall, trim: c.col('#f4efe2') });
    else pitchedRoof(f, a + 0.012, v0, b - 0.012, v1, G + hh, 0.08, c.col('#4f5862'), { kind: 'hip', overhang: 0.01, dormers: 1, lit: c.lit, seed: c.seed + i });
    for (let l = 0; l < fl; l++) {
      if (l === 0) doorAt(c, cu, v1, 0, 1, 0, 0.032, G + 0.003, 0.055, c.col('#f4efe2'), 2);
      else winRow(c, cu, v1, 0, 1, -(b - a) * 0.34, (b - a) * 0.34, 2, G + l * 0.09 + 0.022, 0.045, 400 + i * 17 + l * 3, 0.5);
      detail(f, () => f.face(s, cu, v1, 0, 1, -(b - a) * 0.4, (b - a) * 0.4, G + (l + 1) * 0.09 - 0.012, G + (l + 1) * 0.09 - 0.005, c.col('#f4efe2'), 0, 0.0045));
    }
    detail(f, () => winGrid(c, a, v0, b, v1, 2, G + 0.03, fl, 0.09, 2, 0.04, 800 + i * 5, 0.5));
  }
  // two moored wooden boats
  for (let k = 0; k < 2; k++) {
    const bu = (k === 0 ? -0.3 : 0.28) * hu;
    const bv = v1 + 0.2 + (k === 0 ? 0 : 0.03);
    f.box(s, bu, G, bv, 0.2, 0.034, 0.07, k === 0 ? c.col('#8a2f28') : c.col('#2f4f7a'), { top: c.col('#8a6a48') });
    f.box(s, bu, G + 0.034, bv, 0.07, 0.03, 0.045, c.col('#f1ece0'));
    f.cyl(c.m, bu - 0.03, G + 0.034, bv, 0.004, 0.17, c.col('#6a5a46'), 5);
    if (c.lit > 0) lantern(c, bu + 0.07, G + 0.066, bv, 0.012);
  }
}

/**
 * Painted Ladies, Alamo Square, San Francisco (Queen Anne / Stick-Eastlake row, 1890s). Verified via Wikipedia and
 * SF Planning walking-tour listings: a row of colourful Victorians with bay windows, steep gables and decorative
 * trim. Not verified: which house carries the turret (a corner turret is added for silhouette) and exact colours.
 */
function buildPaintedLadies(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.5, 0.16);
  const n = Math.max(3, Math.min(6, Math.round((u1 - u0) / 0.25)));
  const edges = unitEdges(u0, u1, n);
  const bodies = ['#efe3c4', '#b7d1c8', '#e9b9b0', '#d7c27a', '#a9bdd6', '#f0d2a0'];
  const trims = ['#a8453a', '#2f6a73', '#f4efe2', '#7a4a8a', '#c8923a', '#3a5a8a'];
  const stoop = c.col('#bdb7ab');
  const slate = [c.col('#5a6068'), c.col('#6a4a40'), c.col('#4a5a5c')];
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.004, b = edges[i + 1] - 0.004;
    const body = palPick(c, bodies, i * 5);
    const trim = palPick(c, trims, i * 5 + 2, 2);
    const base = 0.04, bodyH = 0.2;
    const cu = (a + b) / 2, w = b - a;
    const vb = v1 - 0.012; // front wall plane of the main body
    const top = G + base + bodyH;
    const roofCol = slate[(i + Math.floor(c.rnd(5) * 3)) % 3];
    f.rbox(s, a, v0, b, v1, G, base, c.col('#8d867a'));
    f.rbox(s, a, v0, b, vb, G + base, bodyH, body);
    f.rbox(s, a - 0.004, vb - 0.003, b + 0.004, vb + 0.006, G + base + 0.1, 0.008, trim);
    // two-storey canted bay under its own steep front gable (the Queen Anne profile)
    const bu0 = cu - w * 0.34, bu1 = cu + w * 0.08;
    f.rbox(s, bu0, vb - 0.008, bu1, v1 + 0.032, G + base, bodyH + 0.012, shade(body, 0.95));
    winRow(c, (bu0 + bu1) / 2, v1 + 0.032, 0, 1, -(bu1 - bu0) * 0.4, (bu1 - bu0) * 0.4, 1, G + base + 0.03, 0.05, 500 + i * 9, 1);
    winRow(c, (bu0 + bu1) / 2, v1 + 0.032, 0, 1, -(bu1 - bu0) * 0.4, (bu1 - bu0) * 0.4, 1, G + base + 0.12, 0.05, 510 + i * 9, 1);
    const du = cu + w * 0.25;
    winRow(c, du, vb, 0, 1, -0.02, 0.02, 1, G + base + 0.13, 0.05, 520 + i * 9, 1);
    doorAt(c, du, vb, 0, 1, 0, 0.032, G + base + 0.005, 0.07, trim, 2);
    f.rbox(s, du - 0.026, vb + 0.002, du + 0.026, v1 + 0.05, G, base + 0.003, stoop);
    // roofs differ house to house: low hip, long street-parallel gable, or steep hip; each takes a cross-gable over the bay
    const kind = i % 3;
    if (kind === 0) pitchedRoof(f, a + 0.012, v0 + 0.01, b - 0.012, vb - 0.01, top, 0.075, roofCol, { kind: 'hip', overhang: 0.008, trim });
    else if (kind === 1) pitchedRoof(f, a + 0.012, v0 + 0.01, b - 0.012, vb - 0.01, top, 0.12, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.008, gableWall: shade(body, 1.04), trim });
    else pitchedRoof(f, a + 0.012, v0 + 0.01, b - 0.012, vb - 0.01, top, 0.15, roofCol, { kind: 'hip', overhang: 0.008, trim });
    pitchedRoof(f, bu0, vb - 0.03, bu1, v1 + 0.032, top + 0.012, 0.09 + (i % 2) * 0.03, roofCol, { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: shade(body, 1.04), trim });
    winRow(c, (bu0 + bu1) / 2, v1 + 0.032, 0, 1, -0.012, 0.012, 1, top + 0.026, 0.04, 530 + i * 9, 1);
    if (i === Math.floor(n / 3) || i === n - 1) {
      // corner turret with a conical roof; the second one is taller
      const th = i === n - 1 ? 0.34 : 0.28;
      const tx = i === n - 1 ? b - 0.045 : a + 0.045;
      f.cyl(s, tx, G + base, vb - 0.012, 0.04, th, shade(body, 1.03), 8);
      f.cyl(s, tx, G + base + th, vb - 0.012, 0.048, 0.08, c.col('#4f5a6a'), 8, 0);
    }
    detail(f, () => {
      for (let t = 0; t < 4; t++) f.face(s, cu, vb, 0, 1, -w / 2 + 0.01 + t * ((w - 0.02) / 3.0) - 0.002, -w / 2 + 0.01 + t * ((w - 0.02) / 3.0) + 0.002, G + base, G + base + bodyH, trim, 0, 0.0045);
      winGrid(c, a, v0, b, vb, 2, G + base + 0.03, 2, 0.1, 2, 0.045, 600 + i * 7, 0.5);
    });
  }
  tree(c, hu - 0.09, hv - 0.06, 0.38, 30);
}

/**
 * Georgian terrace, Merrion Square, Dublin. Verified via Buildings of Ireland / Dublin tourism listings: flat-fronted
 * red-brown brick terraces, windows shrinking floor by floor, fanlights over bright doors, stone steps and basement
 * railings. Not verified: the exact door colours (varied bright palette used).
 */
function buildDublinGeorgian(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.5, 0.12);
  const n = Math.max(3, Math.round((u1 - u0) / 0.23));
  const edges = unitEdges(u0, u1, n);
  const brick = c.col('#9b5240');
  const stone = c.col('#cfc6b2');
  const hh = 0.45;
  f.rbox(s, u0, v0, u1, v1, G, hh, brick, { top: shade(brick, 0.7) });
  f.rbox(s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, G + hh, 0.016, stone);
  f.rbox(s, u0 - 0.003, v1, u1 + 0.003, v1 + 0.004, G, 0.045, stone);
  for (let i = 0; i < n; i++) {
    const a = edges[i], b = edges[i + 1];
    const cu = (a + b) / 2;
    const doorCol = palPick(c, HOME_PAL_DOORS, i, 3);
    // party-wall chimney stack
    f.box(s, a, G + hh + 0.016, (v0 + v1) / 2, 0.026, 0.08, 0.1, shade(brick, 0.9));
    doorAt(c, cu, v1 + 0.004, 0, 1, 0, 0.044, G + 0.045, 0.075, doorCol, 2, true);
    f.rbox(s, cu - 0.034, v1 + 0.004, cu + 0.034, v1 + 0.05, G, 0.04, stone);
    for (let l = 0; l < 4; l++) {
      const wh = 0.07 - l * 0.011;
      const y = G + 0.045 + l * 0.095 + (l === 0 ? 0.0 : 0.02);
      if (l > 0) winRow(c, cu, v1, 0, 1, -(b - a) * 0.34, (b - a) * 0.34, 2, y + 0.01, wh * 0.8, 1000 + i * 31 + l * 5, 0.5);
      else win(c, cu + (b - a) * 0.3, v1, 0, 1, -0.018, 0.018, G + 0.05, G + 0.11, 1000 + i, 0.005);
      if (l > 0) detail(f, () => f.face(s, cu, v1, 0, 1, -(b - a) * 0.36, (b - a) * 0.36, y + 0.003, y + 0.008, stone, 0, 0.0045));
    }
    detail(f, () => {
      lantern(c, cu + 0.045, G + 0.12, v1 + 0.012, 0.012);
      f.rbox(s, a + 0.01, v1 + 0.06, b - 0.01, v1 + 0.066, G, 0.035, c.col('#2a2d32'));
    });
  }
  winGrid(c, u0, v0, u1, v1, 2, G + 0.06, 4, 0.1, n * 2, 0.055, 1500, 0.5);
}

/**
 * Bo-Kaap (Malay Quarter), Cape Town. Verified via Wikipedia / Cape Town Tourism listings: 18th-19th century small
 * terraced houses in strong painted colours, flat parapet roofs, raised stoeps, mosques with minarets. Not verified:
 * which colours sit together on a street; the minaret is a generic white mosque tower.
 */
function buildBoKaap(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, c.col('#bfa98a'));
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.46, 0.15);
  const n = Math.max(3, Math.round((u1 - u0) / 0.24));
  const edges = unitEdges(u0, u1, n);
  const pal = ['#2fa6a0', '#e8668f', '#f1d03a', '#7ccf4a', '#9b5ac8', '#f08a2e', '#4a82d6'];
  const mosque = n >= 3 ? n - 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.002, b = edges[i + 1] - 0.002;
    const cu = (a + b) / 2;
    const wall = palPick(c, pal, i * 3);
    const hh = i % 3 === 1 ? 0.17 : 0.2;
    f.rbox(s, a, v0, b, v1, G, hh, wall, { top: shade(wall, 0.7) });
    f.rbox(s, a - 0.001, v0, b + 0.001, v1 + 0.001, G + hh, 0.016, c.col('#f4f0e4'));
    // raised stoep with a step and a low rail
    f.rbox(s, a + 0.01, v1, b - 0.01, v1 + 0.05, G, 0.022, c.col('#d7cdb8'));
    doorAt(c, cu - (b - a) * 0.22, v1, 0, 1, 0, 0.034, G + 0.022, 0.07, c.col('#f4efe2'), 2);
    winRow(c, cu + (b - a) * 0.2, v1, 0, 1, -0.03, 0.03, 1, G + 0.05, 0.05, 1100 + i, 1, 0.005, i % 2 === 0);
    if (hh > 0.18) winRow(c, cu, v1, 0, 1, -(b - a) * 0.3, (b - a) * 0.3, 2, G + 0.12, 0.05, 1120 + i * 3, 0.5, 0.005, i % 3 !== 1);
    detail(f, () => {
      f.rbox(s, a + 0.01, v1 + 0.044, b - 0.01, v1 + 0.05, G + 0.022, 0.02, shade(wall, 0.85));
      winGrid(c, a, v0, b, v1, 2, G + 0.06, hh > 0.18 ? 2 : 1, 0.07, 2, 0.05, 1200 + i * 5, 0.5);
    });
    if (i === mosque) {
      f.cyl(s, cu, G + hh + 0.016, (v0 + v1) / 2, 0.035, 0.2, c.col('#f6f2e8'), 8);
      f.cyl(s, cu, G + hh + 0.216, (v0 + v1) / 2, 0.044, 0.014, c.col('#2f8a5a'), 8);
      f.dome(s, cu, G + hh + 0.23, (v0 + v1) / 2, 0.036, c.col('#2f8a5a'), 8, 3, 1.3);
      f.cyl(c.m, cu, G + hh + 0.27, (v0 + v1) / 2, 0.004, 0.05, c.col('#c9a640'), 4);
      if (c.lit > 0) lantern(c, cu, G + hh + 0.19, (v0 + v1) / 2 + 0.036, 0.012);
    }
  }
  // street trees and parked cars fill the lane in front of the stoeps, and a planted back court behind
  for (let i = 0; i < 3; i++) {
    const cu = u0 + 0.14 + i * ((u1 - u0 - 0.28) / 2);
    const carCol = c.col(['#d9d6cf', '#3a5f8a', '#b83a34'][(i + Math.floor(c.rnd(31) * 3)) % 3]);
    if (i !== 1) {
      f.box(s, cu, G + 0.004, hv - 0.065, 0.075, 0.016, 0.036, carCol);
      f.box(c.g, cu, G + 0.02, hv - 0.065, 0.04, 0.011, 0.03, GLASS);
    }
  }
  tree(c, 0, hv - 0.065, 0.34, 36);
  for (let i = 0; i < 3; i++) tree(c, -hu + 0.12 + i * ((hu * 2 - 0.24) / 2), -hv + 0.1, 0.34, 37 + i);
}

/**
 * Rue Mallet-Stevens, Paris 16e (1927). Verified via Wikipedia / Paris tourism listings: a private street of modernist
 * cubist houses by Robert Mallet-Stevens with interlocking white volumes, balconies and glazed stair towers. Not
 * verified: individual house massing (a stepped composite is modelled).
 */
function buildMalletStevens(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundPad(c, c.col('#8f9298'));
  const white = c.col('#f6f5f0');
  const warm = c.col('#d9a98a');
  const grey = c.col('#a9aeb5');
  const dark = c.col('#2c3138');
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.46, 0.16);
  const n = Math.max(2, Math.round((u1 - u0) / 0.34));
  const edges = unitEdges(u0, u1, n);
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.006, b = edges[i + 1] - 0.006;
    const cu = (a + b) / 2;
    const body = i % 2 === 0 ? white : warm;
    const h1 = 0.13 + (i % 2) * 0.03;
    f.rbox(s, a, v0, b, v1 - 0.02, G, h1, body, { top: grey });
    // stepped upper volume and a recessed top box
    f.rbox(s, a + 0.03, v0 + 0.03, b - 0.07, v1 - 0.1, G + h1 + 0.003, 0.11, shade(body, 0.98), { top: grey });
    f.rbox(s, a + 0.06, v0 + 0.06, a + 0.14, v1 - 0.16, G + h1 + 0.116, 0.06, body, { top: grey });
    // glazed stair tower rising beside the entrance
    const tu0 = b - 0.07, tu1 = b - 0.002;
    f.rbox(s, tu0, v1 - 0.12, tu1, v1 - 0.01, G, h1 + 0.2, grey);
    f.rbox(g, tu0 + 0.008, v1 - 0.01, tu1 - 0.008, v1 - 0.006, G + 0.02, h1 + 0.17, dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12), { e: c.lit > 0 ? 0.42 : 0 });
    // round-ended balcony slab with a black rail
    f.rbox(s, a + 0.02, v1 - 0.02, a + 0.16, v1 + 0.05, G + h1 - 0.012, 0.012, dark, { top: grey });
    f.cyl(s, a + 0.16, G + h1 - 0.012, v1 + 0.015, 0.035, 0.012, dark, 10, 0.035, grey);
    winRow(c, (a + tu0) / 2, v1 - 0.02, 0, 1, -(tu0 - a) * 0.42, (tu0 - a) * 0.42, 2, G + 0.03, 0.06, 1300 + i * 9, 0.55);
    winRow(c, a + 0.1, v1 - 0.1, 0, 1, -0.05, 0.05, 1, G + h1 + 0.03, 0.06, 1310 + i * 9, 0.7);
    doorAt(c, cu - 0.02, v1 - 0.02, 0, 1, 0, 0.034, G, 0.065, dark);
    detail(f, () => {
      f.face(s, cu, v1 - 0.02, 0, 1, -(b - a) * 0.4, (b - a) * 0.4, G + h1 - 0.02, G + h1 - 0.012, dark, 0, 0.0045);
      lantern(c, a + 0.03, G + 0.1, v1 + 0.0 - 0.008, 0.012);
      winGrid(c, a, v0, b, v1, 2, G + 0.04, 1, 0.1, 3, 0.05, 1330 + i * 7, 0.5);
    });
  }
  // street plane trees
  for (const k of [-1, 1]) tree(c, k * (hu - 0.1), hv - 0.07, 0.32, 32 + k);
}

/**
 * Kranhaeuser (Crane Houses), Rheinauhafen, Cologne (2006-2010, Linster and Teherani). Verified via Wikipedia:
 * three buildings shaped like upside-down L-shaped harbour cranes, about 62 m high, on the river quay. Not verified:
 * facade finish (pale stone and glass assumed); heights scaled down for a townhouse lot.
 */
function buildKranhaus(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const stone = c.col('#bdb8aa');
  const stoneLt = c.col('#ece8dc');
  const panel = c.col('#6f7780');
  const frame = c.col('#7e858c');
  const n = Math.max(1, Math.min(3, Math.round((hu * 2 - 0.1) / 0.5)));
  const edges = unitEdges(-hu + 0.06, hu - 0.06, n);
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.012, b = edges[i + 1] - 0.012;
    const fl = 5 + ((i + Math.floor(c.rnd(6) * 2)) % 2);
    const sh = 0.1 * fl;
    const v0 = -hv + 0.1, vm = Math.min(0.0, hv * 0.1), v1 = hv - 0.14;
    // tall shaft at the back, heavy cantilever block reaching over the quay
    f.rbox(s, a, v0, b, vm, G, sh, stone, { top: c.col('#9aa0a6') });
    const cy0 = G + sh * 0.5;
    f.rbox(s, a - 0.006, vm - 0.01, b + 0.006, v1, cy0, sh * 0.55, stoneLt, { top: c.col('#9aa0a6') });
    // dark vertical fins break the cantilever front, roof plant crowns both blocks
    const topY = cy0 + sh * 0.55;
    for (const fu of [a + 0.002, b - 0.014]) f.rbox(s, fu, v1, fu + 0.012, v1 + 0.012, cy0 + 0.004, sh * 0.55 - 0.008, panel);
    f.rbox(s, a + 0.04, vm + 0.06, b - 0.05, v1 - 0.12, topY, 0.035, frame, { top: c.col('#a6adb3') });
    f.rbox(s, a + 0.03, v0 + 0.04, a + 0.1, vm - 0.04, G + sh, 0.028, panel, { top: c.col('#a6adb3') });
    f.cyl(s, b - 0.05, topY + 0.035, (vm + v1) / 2 - 0.02, 0.016, 0.02, c.col('#a6adb3'), 8);
    // two slim struts under the cantilever
    for (const su of [a + 0.03, b - 0.03]) f.box(c.m, su, G, v1 - 0.03, 0.012, cy0 - G, 0.012, frame);
    const cu = (a + b) / 2;
    // tonal bands on the shaft sides
    for (const [sdu, nu] of [[a, -1], [b, 1]] as const) f.face(s, sdu, (v0 + vm) / 2, nu, 0, -(vm - v0) * 0.3, (vm - v0) * 0.3, G + 0.02, G + sh - 0.02, panel, 0, 0.0035);
    for (let l = 0; l < fl; l++) {
      const y = G + 0.03 + l * 0.1;
      if (y + 0.06 < cy0) winRow(c, cu, vm, 0, 1, -(b - a) * 0.4, (b - a) * 0.4, 3, y, 0.06, 1400 + i * 61 + l * 5, 0.6);
      winRow(c, cu, v1, 0, 1, -(b - a) * 0.4, (b - a) * 0.4, 3, y + sh * 0.5 - 0.0, 0.06, 1420 + i * 61 + l * 5, 0.7);
    }
    detail(f, () => {
      lantern(c, a + 0.02, G + 0.05, vm + 0.012, 0.012);
      parapet(f, a, v0, b, vm, G + sh, 0.012, 0.006, frame);
    });
  }
}

/* ========================================================================================== */
/* VILLAS                                                                                      */
/* ========================================================================================== */

/**
 * Katsura Imperial Villa, Kyoto (17th century). Verified via Wikipedia: three shoin-style buildings (Old Shoin, Middle
 * Shoin, New Palace) in a staggered plan, irimoya roofs, a pond with tea houses (Shokin-tei thatched). Not verified:
 * exact roof covering colour (shingle grey-brown assumed) and pavilion sizes.
 */
function buildKatsura(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6a9a48'));
  const wood = c.col('#8a6a48');
  const roof = c.col('#8f7a5e');
  const paper = c.col('#e6dcc0');
  const y0 = G;
  // pond in front with a stepping-stone path
  const pd = Math.min(0.2, hv * 0.4);
  f.rbox(g, -hu + 0.1, hv - 0.1 - pd, hu * 0.5, hv - 0.1, 0.0, G + 0.004, c.col('#4a8fa8'), { top: c.col('#5aa0b8') });
  // three staggered shoin pavilions raised on posts
  const n = 3;
  const w = Math.min(0.3, (hu * 2 - 0.2) / 2.2);
  for (let i = 0; i < n; i++) {
    const cu = -hu + 0.1 + w / 2 + i * w * 0.78;
    const cv = -hv * 0.3 + (n - 1 - i) * 0.07 - 0.05;
    const a = cu - w / 2, b = cu + w / 2, v0 = cv - 0.12, v1 = cv + 0.12;
    if (b > hu - 0.08 || v1 > hv - 0.12 - pd) continue;
    f.rbox(s, a, v0, b, v1, y0 + 0.03, 0.01, wood, { top: c.col('#a5865c') });
    f.rbox(s, a + 0.01, v0 + 0.01, b - 0.01, v1 - 0.01, y0 + 0.04, 0.085, paper);
    for (const pu of [a + 0.012, (a + b) / 2, b - 0.012]) for (const pv of [v0 + 0.012, v1 - 0.012]) f.box(s, pu, y0, pv, 0.012, 0.03, 0.012, c.col('#5a4332'));
    pitchedRoof(f, a, v0, b, v1, y0 + 0.125, 0.075 + 0.01 * i, roof, { kind: 'hip', overhang: 0.06, trim: shade(roof, 0.78) });
    winRow(c, cu, v1 - 0.01, 0, 1, -w * 0.4, w * 0.4, 3, y0 + 0.055, 0.055, 1600 + i * 13, 0.7, 0.005, true);
    winGrid(c, a + 0.01, v0 + 0.01, b - 0.01, v1 - 0.01, 1, y0 + 0.055, 1, 0.1, 2, 0.055, 1640 + i * 11, 0.7);
    lantern(c, a + 0.02, y0 + 0.012, v1 + 0.03, 0.014);
  }
  // thatched tea house by the water
  const tu = hu - 0.18, tv = -hv + 0.18;
  f.rbox(s, tu - 0.07, tv - 0.07, tu + 0.07, tv + 0.07, y0, 0.07, c.col('#d9cfb2'));
  pitchedRoof(f, tu - 0.07, tv - 0.07, tu + 0.07, tv + 0.07, y0 + 0.07, 0.08, c.col('#b79e5e'), { kind: 'hip', overhang: 0.03 });
  win(c, tu, tv + 0.07, 0, 1, -0.03, 0.03, y0 + 0.02, y0 + 0.06, 1660, 0.005, true);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.cyl(s, -hu * 0.4 + i * 0.1, G, hv - 0.1 - pd * 0.5, 0.025, 0.012, c.col('#9a968c'), 6);
    lantern(c, hu * 0.55, y0 + 0.04, hv - 0.2);
    f.cyl(s, hu * 0.55, y0, hv - 0.2, 0.012, 0.03, c.col('#9a968c'), 6);
  });
  tree(c, hu - 0.1, hv - 0.14, 0.5, 33, true);
  tree(c, -hu + 0.09, -hv + 0.1, 0.5, 34, true);
}

/**
 * Villa d'Este, Tivoli (Renaissance, 1560s-70s). Verified via Wikipedia: a palace crowning a steep hillside garden of
 * terraces, cypress alleys and many fountains (Hundred Fountains walk, Oval Fountain). Not verified: palace window
 * count; terrace and fountain layout is stylised.
 */
function buildVillaDEste(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#628f45'));
  const ochre = c.col('#d9b98a');
  const stone = c.col('#cfc7b4');
  const roof = c.col('#b9603f');
  const y0 = G;
  const pw = Math.min(hu * 2 - 0.16, 0.8);
  const pv0 = -hv + 0.08, pv1 = Math.min(-hv + 0.4, 0.0);
  // palace at the top of the hill (back), three storeys with a loggia arcade
  f.rbox(s, -pw / 2, pv0, pw / 2, pv1, y0, 0.3, ochre);
  f.rbox(s, -pw / 2 - 0.006, pv0 - 0.006, pw / 2 + 0.006, pv1 + 0.006, y0 + 0.3, 0.014, stone);
  pitchedRoof(f, -pw / 2, pv0, pw / 2, pv1, y0 + 0.314, 0.06, roof, { kind: 'hip', overhang: 0.02 });
  for (let l = 0; l < 3; l++) winRow(c, 0, pv1, 0, 1, -pw * 0.42, pw * 0.42, Math.max(3, Math.round(pw / 0.12)), y0 + 0.04 + l * 0.095, 0.052, 1700 + l * 31, 0.45);
  winGrid(c, -pw / 2, pv0, pw / 2, pv1, 1, y0 + 0.04, 3, 0.095, 3, 0.052, 1790, 0.5);
  doorAt(c, 0, pv1, 0, 1, 0, 0.05, y0, 0.08, c.col('#5a3d28'), 2);
  // stepped garden terraces down toward the street, each lower than the last, with a central stair
  const terr = [0.05, 0.036, 0.022];
  const t0 = pv1 + 0.04;
  const tl = (hv - 0.08 - t0) / terr.length;
  for (let i = 0; i < terr.length; i++) {
    const a = t0 + i * tl, b = a + tl - 0.01;
    f.rbox(s, -hu + 0.07, a, hu - 0.07, b, y0, terr[i], c.col('#a8b27a'), { top: c.col('#b9c28a') });
    f.rbox(s, -hu + 0.07, b - 0.016, hu - 0.07, b, y0 + terr[i], 0.012, stone);
    // fountain basin on the axis, glowing softly at night
    const bv = (a + b) / 2;
    f.cyl(s, 0, y0 + terr[i], bv, 0.06 - i * 0.012, 0.016, stone, 12);
    if (c.lit > 0) f.cyl(c.e, 0, y0 + terr[i] + 0.0165, bv, 0.05 - i * 0.012, 0.002, c.col('#6fd0e8'), 12, 0.05 - i * 0.012, c.col('#6fd0e8'), 2.55);
    else f.cyl(s, 0, y0 + terr[i] + 0.0165, bv, 0.05 - i * 0.012, 0.002, c.col('#6a8590'), 12);
    detail(f, () => {
      // clipped box-hedge parterres either side of the stair
      for (const sd of [-1, 1]) f.rbox(s, sd * 0.28 - 0.1, a + 0.02, sd * 0.28 + 0.1, b - 0.03, y0 + terr[i], 0.012, c.col('#3f7c35'));
      cypress(c, -hu + 0.1, bv, 0.3);
      cypress(c, hu - 0.1, bv, 0.3);
    });
  }
  // row of tiny jets along the top terrace wall
  detail(f, () => {
    if (c.lit > 0) for (let i = 0; i < 7; i++) f.box(c.e, -0.24 + i * 0.08, y0 + 0.06, pv1 + 0.06, 0.008, 0.02, 0.008, c.col('#8fe0f0'), { e: 2.6 });
  });
}

/**
 * Chateau de Chenonceau, Loire (1514-22, gallery bridge 1570s). Verified via Wikipedia / Masterclass listings: a
 * Renaissance chateau with a square tower, and a two-storey gallery carried on arches over the River Cher. Not
 * verified: arch count (five assumed), corner turret details.
 */
function buildChenonceau(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6a9a4a'));
  const white = c.col('#efe7d0');
  const slate = c.col('#5d6a7a');
  const y0 = G;
  // river across the lot with the gallery on arches
  const rv0 = -0.12, rv1 = 0.12;
  f.rbox(g, -hu + 0.03, rv0 - 0.04, hu - 0.03, rv1 + 0.04, 0.0, G + 0.004, c.col('#4a86a0'), { top: c.col('#5a96b0') });
  const gu0 = -hu * 0.2, gu1 = hu - 0.1;
  const npier = 6;
  for (let i = 0; i < npier; i++) {
    const pu = gu0 + ((gu1 - gu0 - 0.04) * i) / (npier - 1) + 0.02;
    f.rbox(s, pu - 0.018, rv0, pu + 0.018, rv1, y0, 0.07, white, { top: shade(white, 0.9) });
  }
  f.rbox(s, gu0, rv0, gu1, rv1, y0 + 0.07, 0.16, white, { top: c.col('#9a9486') });
  pitchedRoof(f, gu0, rv0, gu1, rv1, y0 + 0.23, 0.08, slate, { kind: 'gable', ridgeU: true, overhang: 0.016, dormers: 2, lit: c.lit, seed: c.seed });
  for (let l = 0; l < 2; l++) winRow(c, (gu0 + gu1) / 2, rv1, 0, 1, -(gu1 - gu0) * 0.45, (gu1 - gu0) * 0.45, 6, y0 + 0.09 + l * 0.075, 0.045, 1800 + l * 29, 0.5);
  winRow(c, (gu0 + gu1) / 2, rv0, 0, -1, -(gu1 - gu0) * 0.45, (gu1 - gu0) * 0.45, 6, y0 + 0.09, 0.045, 1830, 0.5);
  // main chateau block and the square Marques tower on the near bank
  const mu0 = -hu + 0.1, mu1 = gu0 + 0.02;
  const mv0 = rv0 - 0.02, mv1 = rv1 + 0.02;
  f.rbox(s, mu0, mv0, mu1, mv1, y0, 0.24, white);
  pitchedRoof(f, mu0, mv0, mu1, mv1, y0 + 0.24, 0.17, slate, { kind: 'hip', overhang: 0.016, dormers: 1, lit: c.lit, seed: c.seed + 3, trim: shade(white, 0.9) });
  for (let l = 0; l < 3; l++) winRow(c, (mu0 + mu1) / 2, mv1, 0, 1, -(mu1 - mu0) * 0.34, (mu1 - mu0) * 0.34, 2, y0 + 0.03 + l * 0.075, 0.045, 1850 + l * 7, 0.5);
  winGrid(c, mu0, mv0, mu1, mv1, 3, y0 + 0.03, 3, 0.075, 2, 0.045, 1880, 0.5);
  for (const [tu, tv] of [[mu0 + 0.005, mv1 - 0.005], [mu1 - 0.005, mv1 - 0.005]] as const) {
    f.cyl(s, tu, y0, tv, 0.034, 0.27, shade(white, 1.02), 8);
    f.cyl(s, tu, y0 + 0.27, tv, 0.042, 0.1, slate, 8, 0);
  }
  detail(f, () => {
    lantern(c, (mu0 + mu1) / 2, y0 + 0.1, mv1 + 0.012);
    // formal parterre hedges on the lawn
    for (const [pu, pv] of [[-hu * 0.5, hv - 0.2], [hu * 0.1, hv - 0.2], [hu * 0.1, -hv + 0.15]] as const) f.rbox(s, pu - 0.1, pv - 0.06, pu + 0.1, pv + 0.06, G, 0.014, c.col('#3f7c35'), { top: c.col('#4f9040') });
  });
  tree(c, hu - 0.1, hv - 0.12, 0.5, 35);
}

/**
 * Monticello, Charlottesville (Thomas Jefferson, 1768-1809). Verified via Monticello.org / Wikipedia: a red-brick
 * Palladian mansion with white Doric porticoes, an octagonal dome room, a balustraded roof and terrace outbuildings
 * set into the hillside. Not verified: exact dome colour (pale grey-green assumed) and portico column count (four).
 */
function buildMonticello(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c);
  const brick = c.col('#a9533f');
  const white = c.col('#f4f0e6');
  const y0 = G;
  const bw = Math.min(hu * 2 - 0.2, 0.62);
  const v0 = -0.2, v1 = Math.min(hv - 0.3, 0.14);
  f.rbox(s, -bw / 2, v0, bw / 2, v1, y0, 0.24, brick);
  f.rbox(s, -bw / 2 - 0.006, v0 - 0.006, bw / 2 + 0.006, v1 + 0.006, y0 + 0.24, 0.016, white);
  f.rbox(s, -bw / 2, v0, bw / 2, v1, y0 + 0.256, 0.01, c.col('#6a6a68'));
  detail(f, () => {
    for (let i = 0; i <= 12; i++) f.box(s, -bw / 2 + (bw * i) / 12, y0 + 0.266, v1 - 0.004, 0.005, 0.016, 0.005, white);
  });
  // octagonal dome on a drum, centred
  f.cyl(s, 0, y0 + 0.266, (v0 + v1) / 2, 0.1, 0.07, shade(brick, 1.03), 8);
  f.cyl(s, 0, y0 + 0.336, (v0 + v1) / 2, 0.108, 0.012, white, 8);
  f.dome(s, 0, y0 + 0.348, (v0 + v1) / 2, 0.095, c.col('#aab6a8'), 8, 4, 0.7);
  winRow(c, 0, v1, 0, 1, -bw * 0.4, bw * 0.4, 5, y0 + 0.03, 0.07, 1900, 0.45);
  winRow(c, 0, v1, 0, 1, -bw * 0.4, bw * 0.4, 5, y0 + 0.14, 0.06, 1920, 0.45);
  winGrid(c, -bw / 2, v0, bw / 2, v1, 1, y0 + 0.03, 2, 0.11, 2, 0.06, 1940, 0.5);
  // white Doric portico on the street front with a pediment
  const ptop = ((): number => {
    const sv = v1;
    f.rbox(s, -0.15, sv, 0.15, sv + 0.08, y0, 0.018, c.col('#d5cfc0'));
    for (const cu of [-0.12, -0.04, 0.04, 0.12]) f.cyl(s, cu, y0 + 0.018, sv + 0.065, 0.014, 0.18, white, 8);
    f.rbox(s, -0.16, sv, 0.16, sv + 0.08, y0 + 0.198, 0.02, white);
    f.gable(s, 0, y0 + 0.218, sv + 0.04, 0.32, 0.08, 0.06, white, false, 0.004);
    return y0 + 0.28;
  })();
  doorAt(c, 0, v1, 0, 1, 0, 0.04, y0, 0.08, c.col('#2f2a26'), 2);
  // terrace wings with end pavilions, low and brick
  for (const sd of [-1, 1]) {
    const a = sd * (bw / 2), b = sd * Math.min(hu - 0.08, bw / 2 + 0.2);
    f.rbox(s, Math.min(a, b), v0 + 0.1, Math.max(a, b), v0 + 0.19, y0, 0.05, white, { top: c.col('#c9c1ae') });
    f.rbox(s, b - sd * 0.06, v0 + 0.09, b + sd * 0.0, v0 + 0.2, y0 + 0.05, 0.05, brick);
  }
  detail(f, () => lantern(c, bw / 2 - 0.02, y0 + 0.1, v1 + 0.012));
  void ptop;
  tree(c, -hu + 0.1, hv - 0.1, 0.62, 36);
  tree(c, hu - 0.1, hv - 0.1, 0.62, 37);
  tree(c, hu - 0.1, -hv + 0.1, 0.58, 38);
}

/**
 * Ennis House, Los Angeles (Frank Lloyd Wright, 1924). Verified via Wikipedia: Mayan Revival house of patterned
 * concrete textile blocks made from site granite, stepped hillside terraces and retaining walls, a main house and
 * garage wing, flat roofs on many levels. Not verified: wall batter angle and block pattern (stylised).
 */
function buildEnnis(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#7ba35a'));
  const block = c.col('#8d7556');
  const blockDk = c.col('#6a553e');
  const y0 = G;
  const u0 = -hu + 0.1, u1 = hu - 0.1;
  // two stepped retaining terraces down to the street
  frustum(f, s, u0, hv - 0.32, u1, hv - 0.06, y0, 0.05, 0.018, shade(block, 0.95));
  frustum(f, s, u0 + 0.06, hv - 0.3, u1 - 0.06, hv - 0.2, y0 + 0.05, 0.05, 0.016, block);
  // main house: battered two-storey block, stepped tower and a flat roof deck
  const mu0 = u0 + 0.05, mu1 = Math.min(u1 - 0.05, mu0 + 0.7);
  const mv0 = -hv + 0.1, mv1 = Math.min(hv - 0.34, mv0 + 0.5);
  frustum(f, s, mu0, mv0, mu1, mv1, y0 + 0.098, 0.2, 0.026, block, c.col('#a8957a'));
  frustum(f, s, mu0 + 0.1, mv0 + 0.08, mu0 + 0.32, mv1 - 0.1, y0 + 0.298, 0.13, 0.02, shade(block, 1.04), c.col('#a8957a'));
  frustum(f, s, mu1 - 0.22, mv0 + 0.06, mu1 - 0.06, mv0 + 0.26, y0 + 0.298, 0.06, 0.014, block, c.col('#a8957a'));
  const fw = mu1 - mu0;
  // battered plinth carrying the main block down to the lawn
  frustum(f, s, mu0 - 0.014, mv0 - 0.014, mu1 + 0.014, mv1 + 0.014, y0, 0.098, 0.014, blockDk);
  // loggia with dark windows and warm lit panes
  winRow(c, (mu0 + mu1) / 2, mv1 - 0.026, 0, 1, -fw * 0.36, fw * 0.36, 5, y0 + 0.14, 0.07, 2000, 0.4, 0.004);
  winRow(c, (mu0 + mu1) / 2, mv1 - 0.026, 0, 1, -fw * 0.3, fw * 0.3, 3, y0 + 0.235, 0.04, 2020, 0.35, 0.004);
  detail(f, () => {
    // textile-block pattern: rows of dark square insets on the front
    const nb = Math.max(6, Math.round(fw / 0.05));
    for (let i = 0; i < nb; i++) for (let r = 0; r < 2; r++) {
      const cu = mu0 + 0.035 + ((fw - 0.07) * i) / (nb - 1);
      const w = 0.011;
      const yy = y0 + 0.108 + r * 0.115;
      f.quad(f.b.s, [cu - w, yy, mv1 - 0.024], [cu + w, yy, mv1 - 0.024], [cu + w, yy + 0.022, mv1 - 0.024 - 0.0], [cu - w, yy + 0.022, mv1 - 0.024], blockDk);
    }
    lantern(c, mu0 + 0.06, y0 + 0.1, mv1 + 0.0);
  });
  // garage wing across a motor court
  const gu0 = Math.min(u1 - 0.0, mu1 + 0.0) - 0.0;
  if (hu > 0.7) {
    frustum(f, s, gu0 - 0.02, mv0 + 0.1, u1, mv0 + 0.36, y0, 0.12, 0.016, block, c.col('#a8957a'));
  }
  cypress(c, -hu + 0.09, hv - 0.1, 0.34);
  cypress(c, hu - 0.09, hv - 0.1, 0.34);
}

/**
 * Villa Tugendhat, Brno (Mies van der Rohe, 1930). Verified via the official Tugendhat site / Wikipedia: a flat-roofed
 * modernist villa, closed street-side upper floor, a fully glazed living floor stepping down the garden with an
 * onyx wall, terraces and exposed cruciform steel columns. Not verified: terrace stair positions.
 */
function buildTugendhat(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#76a850'));
  const white = c.col('#f1efe8');
  const steel = c.col('#bfc2c6');
  const y0 = G;
  const bw = Math.min(hu * 2 - 0.2, 0.74);
  const v0 = -hv + 0.3, v1 = Math.min(hv - 0.3, v0 + 0.5);
  // garden-side glazed living floor (back, -v) stepping down; upper floor sits behind a street-facing white wall
  const lowY = y0;
  f.rbox(s, -bw / 2, v0, bw / 2, v1, lowY, 0.04, c.col('#d9d0be'));
  const gl = dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12);
  f.rbox(c.g, -bw / 2 + 0.01, v0 + 0.01, bw / 2 - 0.01, v0 + 0.014, lowY + 0.04, 0.1, gl, { e: c.lit > 0 ? 0.5 : 0 });
  f.rbox(c.g, -bw / 2 + 0.01, v0 + 0.01, -bw / 2 + 0.014, v1 - 0.01, lowY + 0.04, 0.1, gl, { e: c.lit > 0 ? 0.3 : 0 });
  // upper floor: white box with ribbon windows and a roof slab, offset toward the street
  f.rbox(s, -bw / 2 + 0.02, v0 + 0.08, bw / 2 - 0.1, v1, lowY + 0.14, 0.11, white, { top: c.col('#c9c6bd') });
  f.rbox(s, -bw / 2, v0 + 0.06, bw / 2 - 0.08, v1 + 0.02, lowY + 0.25, 0.012, c.col('#54595d'), { top: c.col('#6a6f72') });
  if (c.lit > 0) f.flat(c.e, -bw / 2 + 0.02, v0 + 0.02, bw / 2 - 0.02, v0 + 0.078, lowY + 0.052, mix(GLASS, WARM_LIT, 0.4), 0.5);
  winRow(c, -0.04, v1, 0, 1, -bw * 0.38, bw * 0.38, 4, lowY + 0.17, 0.05, 2100, 0.6);
  winGrid(c, -bw / 2 + 0.02, v0 + 0.08, bw / 2 - 0.1, v1, 1, lowY + 0.17, 1, 0.1, 2, 0.05, 2120, 0.5);
  // garden terrace with slender steel columns
  f.rbox(s, -bw / 2, v0 - 0.12, bw / 2, v0, lowY, 0.03, c.col('#e0d8c4'), { top: c.col('#e8e0cc') });
  for (let i = 0; i < 4; i++) f.cyl(c.m, -bw / 2 + 0.05 + i * ((bw - 0.1) / 3), lowY + 0.04, v0 + 0.03, 0.006, 0.1, steel, 6);
  // front door, entrance canopy
  doorAt(c, 0.0, v1, 0, 1, bw * 0.28, 0.034, lowY + 0.14, 0.07, c.col('#3a3a3a'));
  f.rbox(s, bw * 0.28 - 0.05, v1, bw * 0.28 + 0.05, v1 + 0.05, lowY + 0.218, 0.01, white);
  detail(f, () => {
    lantern(c, bw * 0.28 + 0.06, lowY + 0.15, v1 + 0.012);
    for (let i = 0; i < 3; i++) f.rbox(s, -0.12 + i * 0.12, v0 - 0.2 - i * 0.0, 0.0 + i * 0.12, v0 - 0.12, G, 0.012, c.col('#cfc7b2'));
  });
  void g;
  tree(c, hu - 0.1, -hv + 0.1, 0.62, 39);
  tree(c, -hu + 0.1, -hv + 0.1, 0.62, 40);
  tree(c, hu - 0.1, hv - 0.1, 0.5, 41);
}

/**
 * Casa Malaparte, Capri (Adalberto Libera / Curzio Malaparte, 1938-42). Verified via Wikipedia / ArchDaily listings:
 * a long red-ochre block on a rocky promontory, with a wide wedge-shaped stair rising to a flat roof terrace that
 * carries a curved white freestanding wall. Not verified: exact window layout; heights approximated.
 */
function buildMalaparte(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#7b9a58'));
  const red = c.col('#c0553f');
  const rock = c.col('#9b8f7c');
  const white = c.col('#f2eee4');
  const y0 = G;
  const bl = Math.min(hu * 2 - 0.2, 0.84);
  const bd = 0.26;
  const v0 = -0.12, v1 = v0 + bd;
  // layered cliff base
  f.rbox(s, -bl / 2 - 0.06, v0 - 0.08, bl / 2 + 0.06, v1 + 0.07, y0, 0.05, rock, { top: shade(rock, 1.08) });
  f.rbox(s, -bl / 2 - 0.02, v0 - 0.04, bl / 2 + 0.02, v1 + 0.03, y0 + 0.05, 0.04, shade(rock, 0.92), { top: shade(rock, 1.1) });
  const by = y0 + 0.09;
  f.rbox(s, -bl / 2, v0, bl / 2, v1, by, 0.26, red);
  f.rbox(s, -bl / 2 - 0.004, v0 - 0.004, bl / 2 + 0.004, v1 + 0.004, by + 0.26, 0.012, c.col('#f0e0cc'));
  // wedge stair: stacked shrinking steps rising to the roof terrace from the street side
  const ns = 8;
  for (let i = 0; i < ns; i++) {
    const sw = 0.2 - i * 0.012;
    f.rbox(s, -sw, v1 + 0.0 - 0.004, sw, v1 + 0.2 - i * 0.022, by + i * 0.03, 0.03, shade(red, 1.05), { top: c.col('#e8cdb0') });
  }
  // curved white wall on the terrace
  const wr = 0.1;
  const wy = by + 0.272;
  for (let i = 0; i < 8; i++) {
    const a0 = Math.PI * 0.1 + (i / 8) * Math.PI * 0.8, a1 = Math.PI * 0.1 + ((i + 1) / 8) * Math.PI * 0.8;
    const p0: [number, number] = [-bl * 0.2 + Math.cos(a0) * wr, v0 + bd * 0.5 + Math.sin(a0) * wr];
    const p1: [number, number] = [-bl * 0.2 + Math.cos(a1) * wr, v0 + bd * 0.5 + Math.sin(a1) * wr];
    wallCW(f, s, p1, p0, wy, wy + 0.07, white);
    f.quad(s, [p1[0], wy + 0.07, p1[1]], [p0[0], wy + 0.07, p0[1]], [p0[0] - Math.cos(a0) * 0.008, wy + 0.07, p0[1] - Math.sin(a0) * 0.008], [p1[0] - Math.cos(a1) * 0.008, wy + 0.07, p1[1] - Math.sin(a1) * 0.008], white);
  }
  for (let l = 0; l < 3; l++) winRow(c, 0, v1, 0, 1, -bl * 0.4, bl * 0.4, 5, by + 0.04 + l * 0.075, 0.034, 2200 + l * 17, 0.35);
  winGrid(c, -bl / 2, v0, bl / 2, v1, 2, by + 0.04, 3, 0.075, 5, 0.034, 2260, 0.35);
  detail(f, () => {
    lantern(c, bl / 2 - 0.03, by + 0.28, v0 + bd / 2, 0.012);
    shrub(c, -bl / 2 - 0.0, v1 + 0.1, 0.04, c.col('#e0607a'));
  });
  cypress(c, hu - 0.1, -hv + 0.12, 0.3);
  cypress(c, -hu + 0.1, hv - 0.1, 0.3);
}

/**
 * Villa dall'Ava, Saint-Cloud, Paris (OMA / Rem Koolhaas, 1985-91). Verified via ArchDaily / Wikipedia listings: a
 * glass-walled lower storey on thin round pilotis, stacked upper volumes in corrugated metal and concrete, and a
 * rooftop swimming pool overlooking the city. Not verified: exact stacking and the cladding colours (silver-grey).
 */
function buildDallAva(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6fa24f'));
  const metal = c.col('#c3c8ce');
  const white = c.col('#f0f0ec');
  const y0 = G;
  const bw = Math.min(hu * 2 - 0.2, 0.72);
  const v0 = -0.2, v1 = Math.min(hv - 0.22, 0.2);
  const gl = dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12);
  // transparent ground floor with thin round columns
  f.rbox(g, -bw / 2 + 0.02, v0 + 0.02, bw / 2 - 0.02, v1 - 0.02, y0 + 0.004, 0.11, gl, { e: c.lit > 0 ? 0.34 : 0 });
  for (let i = 0; i < 5; i++) for (const cv of [v0 + 0.01, v1 - 0.01]) f.cyl(c.m, -bw / 2 + 0.03 + i * ((bw - 0.06) / 4), y0, cv, 0.007, 0.13, white, 6);
  // upper levels: corrugated metal box cantilevered toward the street, plus a rear concrete box
  f.rbox(s, -bw / 2, v0, bw / 2, v1 + 0.06, y0 + 0.12, 0.012, white);
  f.rbox(s, -bw / 2 + 0.02, v0 + 0.03, bw / 2 - 0.1, v1 + 0.05, y0 + 0.132, 0.1, metal, { top: c.col('#a9aeb4') });
  f.rbox(s, -bw / 2 + 0.1, v0 + 0.0, bw / 2, v0 + 0.2, y0 + 0.132, 0.13, white, { top: c.col('#c8c8c2') });
  // roof pool with a bright rim, glowing at night
  const pu0 = -bw / 2 + 0.04, pu1 = bw / 2 - 0.2;
  const py = y0 + 0.234;
  f.rbox(s, pu0 - 0.01, v0 + 0.04, pu1 + 0.01, v1 + 0.04, py, 0.012, white, { top: c.col('#d8d8d2') });
  f.rbox(s, pu0, v0 + 0.05, pu1, v1 + 0.03, py + 0.0125, 0.003, c.boarded ? c.col('#5a676c') : c.col('#4fc4da'), { e: c.lit > 0 ? 2.55 : 0 });
  winRow(c, 0, v1 + 0.05, 0, 1, -bw * 0.3, bw * 0.3, 4, y0 + 0.15, 0.055, 2300, 0.55);
  winRow(c, 0, v1 - 0.02, 0, 1, -bw * 0.4, bw * 0.4, 6, y0 + 0.03, 0.07, 2310, 0.35);
  detail(f, () => {
    for (let i = 0; i < 12; i++) f.face(s, -bw * 0.05, v1 + 0.05, 0, 1, -bw * 0.4 + i * 0.058, -bw * 0.4 + i * 0.058 + 0.003, y0 + 0.135, y0 + 0.23, shade(metal, 0.82), 0, 0.0045);
    lantern(c, bw / 2 - 0.05, y0 + 0.2, v0 + 0.21, 0.012);
  });
  tree(c, -hu + 0.1, hv - 0.1, 0.55, 42);
  tree(c, hu - 0.1, hv - 0.1, 0.5, 43);
}

/* ========================================================================================== */
/* APARTMENTS                                                                                  */
/* ========================================================================================== */

/** Kit window rows (LOD ribbons, night schedule) on chosen sides of a rect, starting at height y. */
function rows4(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, seed: number, o: { fh?: number; wf?: number; wh?: number; bayW?: number; col?: RGB; sill?: RGB; sides?: number[] } = {}): void {
  const fh = o.fh ?? FLOOR_H;
  for (const sd of o.sides ?? [0, 1, 2, 3]) {
    const w = sd === 0 || sd === 2 ? u1 - u0 : v1 - v0;
    windowRows(c.f, u0, v0, u1, v1, sd, rowYs(y, floors, fh, fh * 0.28), seed + sd * 17, {
      bays: Math.max(1, Math.round(w / (o.bayW ?? 0.1))),
      wFrac: o.wf ?? 0.55,
      winH: o.wh ?? fh * 0.5,
      lit: c.lit,
      col: o.col ?? WIN_DAY,
      sill: o.sill ?? null,
    });
  }
}

/**
 * Glasgow tenement, e.g. Victorian red-sandstone closes. Verified via Historic Environment Scotland listings and the
 * National Trust (Tenement House): four-storey blocks of red or blond sandstone with a common stair ("close") entry,
 * canted bay windows and slate roofs with chimney heads. Not verified: any single named street.
 */
function buildGlasgowTenement(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const sand = c.col('#b5573f');
  const trim = c.col('#e4d4b8');
  const slate = c.col('#566170');
  const u0 = -hu + 0.04, u1 = hu - 0.04;
  const v0 = -hv + 0.06, v1 = Math.min(hv - 0.1, v0 + 0.6);
  const fl = 4 + (hu > 0.8 ? 1 : 0);
  const hh = 0.04 + fl * FLOOR_H;
  f.rbox(s, u0, v0, u1, v1, G, hh, sand, { top: shade(sand, 0.7) });
  f.rbox(s, u0 - 0.006, v1 - 0.0, u1 + 0.006, v1 + 0.003, G, 0.05, shade(trim, 0.9));
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, G + hh, 0.02, trim);
  pitchedRoof(f, u0, v0, u1, v1, G + hh + 0.02, 0.1, slate, { kind: 'hip', overhang: 0.01, dormers: Math.min(3, Math.round((u1 - u0) / 0.3)), lit: c.lit, seed: c.seed });
  rows4(c, u0, v0, u1, v1, G + 0.07, fl - 1, c.seed, { sill: trim, bayW: 0.13, wf: 0.5 });
  // canted bays, three storeys, between the close entries
  const nb = Math.max(2, Math.round((u1 - u0) / 0.45));
  for (let i = 0; i < nb; i++) {
    const cu = u0 + ((u1 - u0) * (i + 0.5)) / nb;
    f.rbox(s, cu - 0.07, v1, cu + 0.07, v1 + 0.03, G + 0.05, 3 * FLOOR_H, shade(sand, 1.06), { top: trim });
    for (let l = 0; l < 3; l++) winRow(c, cu, v1 + 0.03, 0, 1, -0.05, 0.05, 2, G + 0.075 + l * FLOOR_H, 0.05, 2400 + i * 17 + l * 5, 0.6, 0.004);
  }
  // arched close entry with a lamp
  const eu = u0 + (u1 - u0) / (2 * nb) + (u1 - u0) / nb * 0.5;
  doorAt(c, eu, v1, 0, 1, 0, 0.05, G, 0.08, c.col('#2f2a26'), 2, true);
  f.rbox(s, eu - 0.04, v1, eu + 0.04, v1 + 0.012, G + 0.098, 0.014, trim);
  detail(f, () => {
    lantern(c, eu + 0.055, G + 0.1, v1 + 0.012);
    for (let i = 0; i < 4; i++) chimneyStack(f, u0 + 0.12 + ((u1 - u0 - 0.24) * i) / 3, v0 + 0.14, G + hh + 0.07, 0.1, c.col('#9a4a38'), 0.045);
  });
  tree(c, hu - 0.09, hv - 0.08, 0.36, 44);
}

/**
 * The Dakota, New York (Henry Hardenbergh, 1880-84). Verified via Wikipedia: German Renaissance apartment house of
 * buff brick and sandstone around an H-shaped central courtyard, about 56 m, with steep slate roofs, gables, dormers
 * and turrets and a central carriage arch. Not verified: gate detail (a dark arch is modelled).
 */
function buildDakota(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const brick = c.col('#c7a574');
  const trim = c.col('#d8c8a6');
  const slate = c.col('#4f5a66');
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = hv - 0.07;
  const fl = 5 + (hu > 0.8 ? 2 : 0);
  const hh = fl * FLOOR_H + 0.03;
  const t = Math.min(0.27, (u1 - u0) * 0.3);
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, G, 0.035, c.col('#a89c88'));
  // four wings around an open courtyard
  const wings: Array<[number, number, number, number]> = [
    [u0, v1 - t, u1, v1],
    [u0, v0, u1, v0 + t],
    [u0, v0 + t, u0 + t, v1 - t],
    [u1 - t, v0 + t, u1, v1 - t],
  ];
  wings.forEach(([a, b, d, e], i) => {
    f.rbox(s, a, b, d, e, G + 0.035, hh - 0.035, brick, { top: shade(slate, 0.8) });
    pitchedRoof(f, a, b, d, e, G + hh, 0.1, slate, { kind: 'hip', overhang: 0.008, dormers: i < 2 ? 2 : 1, lit: c.lit, seed: c.seed + i, trim });
  });
  f.rbox(s, u0 - 0.006, v1 - 0.004, u1 + 0.006, v1 + 0.006, G + 0.035 + FLOOR_H * 1.6, 0.012, trim);
  // outside faces and courtyard faces
  rows4(c, u0, v0, u1, v1, G + 0.05, fl - 1, c.seed, { bayW: 0.1, wf: 0.5, sill: trim });
  rows4(c, u0 + t, v1 - t, u1 - t, v1, G + 0.05, fl - 1, c.seed + 91, { bayW: 0.12, wf: 0.5, sides: [2] });
  rows4(c, u0 + t, v0, u1 - t, v0 + t, G + 0.05, fl - 1, c.seed + 92, { bayW: 0.12, wf: 0.5, sides: [0] });
  rows4(c, u0, v0 + t, u0 + t, v1 - t, G + 0.05, fl - 1, c.seed + 93, { bayW: 0.12, wf: 0.5, sides: [1] });
  rows4(c, u1 - t, v0 + t, u1, v1 - t, G + 0.05, fl - 1, c.seed + 94, { bayW: 0.12, wf: 0.5, sides: [3] });
  // carriage arch at the centre of the front wing, with corner gable turrets
  const au = 0;
  f.rbox(s, au - 0.05, v1, au + 0.05, v1 + 0.006, G + 0.035, 0.1, c.col('#2a2724'));
  f.rbox(s, au - 0.06, v1 + 0.0, au + 0.06, v1 + 0.012, G + 0.135, 0.016, trim);
  for (const cu of [u0 + 0.02, u1 - 0.02]) {
    f.cyl(s, cu, G + hh - 0.04, v1 - 0.02, 0.03, 0.1, shade(brick, 1.03), 8);
    f.cyl(s, cu, G + hh + 0.06, v1 - 0.02, 0.038, 0.1, slate, 8, 0);
  }
  detail(f, () => {
    lantern(c, au + 0.07, G + 0.12, v1 + 0.012);
    lantern(c, au - 0.07, G + 0.12, v1 + 0.012);
    f.rbox(s, -t * 0.35, v0 + t + 0.02, t * 0.35, v1 - t - 0.02, G + 0.036, 0.012, c.col('#6fa24f'));
  });
}

/**
 * Karl-Marx-Hof, Vienna (Karl Ehn, 1927-30). Verified via Wikipedia: a municipal housing block about 1,100 m long
 * in Red Vienna, with large central arches, towers and landscaped courtyards. Not verified: floor count, exact
 * colours (ochre-salmon walls and cream trim assumed), flagpole detail.
 */
function buildKarlMarxHof(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#6fa24f'));
  const wall = c.col('#d98a62');
  const cream = c.col('#efdcae');
  const red = c.col('#a8453a');
  const u0 = -hu + 0.04, u1 = hu - 0.04;
  const v0 = -hv + 0.08, v1 = Math.min(hv - 0.16, v0 + 0.32);
  const fl = 5;
  const hh = 0.03 + fl * FLOOR_H;
  f.rbox(s, u0, v0, u1, v1, G, hh, wall, { top: c.col('#8a6a58') });
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, G + hh, 0.016, cream);
  rows4(c, u0, v0, u1, v1, G + 0.05, fl - 1, c.seed, { bayW: 0.1, wf: 0.5, sill: cream });
  // central gate block: taller, with three tall arches, and flanking towers
  const gw = Math.min(0.5, (u1 - u0) * 0.4);
  f.rbox(s, -gw / 2, v0 - 0.0, gw / 2, v1 + 0.04, G, hh + 0.1, shade(wall, 1.05), { top: c.col('#8a6a58') });
  f.rbox(s, -gw / 2 - 0.006, v0 - 0.006, gw / 2 + 0.006, v1 + 0.046, G + hh + 0.1, 0.016, cream);
  for (let i = 0; i < 3; i++) {
    const au = -gw / 2 + gw * ((i + 0.5) / 3);
    f.rbox(s, au - 0.045, v1 + 0.04, au + 0.045, v1 + 0.044, G, 0.2, c.col('#2f2a28'));
    f.cyl(s, au, G + 0.2, v1 + 0.04, 0.045, 0.004, c.col('#2f2a28'), 8);
    f.rbox(s, au - 0.05, v1 + 0.036, au + 0.05, v1 + 0.047, G + 0.198, 0.014, cream);
  }
  winRow(c, 0, v1 + 0.04, 0, 1, -gw * 0.4, gw * 0.4, 6, G + 0.26, 0.05, 2500, 0.5);
  winRow(c, 0, v1 + 0.04, 0, 1, -gw * 0.4, gw * 0.4, 6, G + 0.36, 0.05, 2520, 0.5);
  // balcony strips on the main run, red banner band
  for (let l = 1; l < fl - 1; l += 2) f.face(s, 0, v1, 0, 1, -(u1 - u0) / 2 + 0.01, (u1 - u0) / 2 - 0.01, G + 0.03 + l * FLOOR_H, G + 0.036 + l * FLOOR_H, red, 0, 0.0055);
  detail(f, () => {
    for (const sd of [-1, 1]) {
      if (c.lit > 0) lantern(c, sd * gw * 0.5 + sd * 0.03, G + 0.1, v1 + 0.05, 0.012);
    }
    for (const pu of [-hu * 0.7, hu * 0.7]) shrub(c, pu, hv - 0.08, 0.04, c.col('#e8a0b0'));
  });
  for (const sd of [-1, 1]) f.cyl(c.m, sd * gw * 0.42, G + hh + 0.116, v1, 0.004, 0.14, c.col('#7a7e84'), 4);
  tree(c, -hu + 0.1, hv - 0.09, 0.4, 45);
  tree(c, hu - 0.1, hv - 0.09, 0.4, 46);
}

/**
 * Kavanagh Building, Buenos Aires (Sanchez, Lagos and de la Torre, 1934-36). Verified via Wikipedia: 120 m, 31
 * floors, a reinforced-concrete rationalist/Art Deco tower with symmetrical setbacks (a ziggurat profile following
 * the 1916 New York zoning pattern). Not verified: tier proportions, balcony rounding; scaled down.
 */
function buildKavanagh(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const conc = c.col('#e0d8c8');
  const trim = c.col('#f2eee2');
  const tiers: Array<[number, number, number]> = [[0.94, 3, 0], [0.74, 4, 0], [0.54, 3, 0], [0.36, 3, 0]];
  const sc = hu > 0.8 ? 1.2 : 1;
  let y = G;
  const bu = hu - 0.05, bv = hv - 0.08;
  tiers.forEach(([k, base, _x], ti) => {
    const fl = Math.round(base * sc) + (ti === 0 ? 0 : 1);
    const a = bu * k, b = bv * k;
    f.rbox(s, -a, -b, a, b, y, fl * FLOOR_H, conc, { top: shade(trim, 0.8) });
    rows4(c, -a, -b, a, b, y + 0.03, fl, c.seed + ti * 13, { bayW: 0.09, wf: 0.55, sill: trim });
    // rounded balcony bands at the top of each floor group, then a setback ledge
    f.rbox(s, -a - 0.012, -b - 0.012, a + 0.012, b + 0.012, y + fl * FLOOR_H, 0.014, trim);
    detail(f, () => {
      for (let l = 1; l < fl; l += 2) f.rbox(s, -a - 0.008, -b - 0.008, a + 0.008, b + 0.008, y + l * FLOOR_H - 0.006, 0.008, trim);
    });
    y += fl * FLOOR_H + 0.014;
  });
  f.rbox(s, -0.05, -0.05, 0.05, 0.05, y, 0.07, trim, { top: shade(trim, 0.85) });
  f.cyl(c.m, 0, y + 0.07, 0, 0.005, 0.14, c.col('#8a9098'), 5, 0.002);
  if (c.lit > 0) f.box(c.e, 0, y + 0.21, 0, 0.014, 0.014, 0.014, rgb('#ff5a4a'), { e: 1.2 });
  doorAt(c, 0, bv * 0.94, 0, 1, 0, 0.06, G, 0.075, c.col('#2f2a26'), 2, true);
  detail(f, () => lantern(c, 0.09, G + 0.1, bv * 0.94 + 0.012));
}

/**
 * Narkomfin Building, Moscow (Ginzburg and Milinis, 1928-32). Verified via Wikipedia: a constructivist "transitional"
 * communal house, five inhabited floors on pilotis, a roof garden, a glazed communal block joined by a covered
 * bridge, colour scheme by Hinnerk Scheper. Not verified: ribbon-window proportions, exact colours.
 */
function buildNarkomfin(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#74a64e'));
  const white = c.col('#efece4');
  const accent = c.col('#d1823a');
  const grey = c.col('#a9acae');
  const y0 = G;
  const u0 = -hu + 0.06, u1 = hu - 0.06;
  const v0 = -0.14, v1 = 0.12;
  const lift = 0.08;
  const fl = 5;
  const hh = fl * 0.092;
  // pilotis, long ribbon-windowed slab, roof garden framed by a pale parapet
  for (let i = 0; i < 7; i++) for (const cv of [v0 + 0.03, v1 - 0.03]) f.cyl(s, u0 + 0.03 + i * ((u1 - u0 - 0.06) / 6), y0, cv, 0.009, lift, grey, 6);
  f.rbox(s, u0, v0, u1, v1, y0 + lift, hh, white, { top: shade(white, 0.75) });
  for (let l = 0; l < fl; l++) {
    const y = y0 + lift + 0.025 + l * 0.092;
    winRow(c, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) * 0.47, (u1 - u0) * 0.47, Math.max(4, Math.round((u1 - u0) / 0.2)), y, 0.045, 2600 + l * 41, 0.9);
    winRow(c, (u0 + u1) / 2, v0, 0, -1, -(u1 - u0) * 0.47, (u1 - u0) * 0.47, Math.max(4, Math.round((u1 - u0) / 0.2)), y, 0.045, 2650 + l * 41, 0.9);
  }
  winGrid(c, u0, v0, u1, v1, 1, y0 + lift + 0.025, fl, 0.092, 2, 0.045, 2700, 0.4);
  const ry = y0 + lift + hh;
  parapet(f, u0, v0, u1, v1, ry, 0.016, 0.008, c.col('#f6f3ea'));
  f.rbox(s, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, ry - 0.002, 0.004, c.col('#6a9a4a'), { top: c.col('#78aa56') });
  f.rbox(s, u1 - 0.14, v0 + 0.04, u1 - 0.02, v1 - 0.04, ry + 0.002, 0.05, accent);
  f.rbox(s, u0 + 0.02, v0 + 0.03, u0 + 0.08, v1 - 0.03, y0 + lift - 0.004, 0.01, accent);
  // lower glazed communal block with the covered bridge
  const cu0 = u0 - 0.0, cu1 = Math.min(u0 + 0.3, u1);
  const cv0 = v1 + 0.06, cv1 = Math.min(hv - 0.07, cv0 + 0.22);
  f.rbox(s, cu0, cv0, cu1, cv1, y0, 0.14, c.col('#dcd8cc'), { top: grey });
  f.rbox(g, cu0 + 0.01, cv1, cu1 - 0.01, cv1 + 0.004, y0 + 0.015, 0.1, dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12), { e: c.lit > 0 ? 0.34 : 0 });
  f.rbox(s, cu0 + 0.06, v1, cu0 + 0.12, cv0, y0 + lift + 0.01, 0.045, white);
  detail(f, () => {
    lantern(c, u1 - 0.04, y0 + 0.06, v1 + 0.012);
    f.rbox(s, u0 + 0.1, v1 + 0.0, u1 - 0.1, v1 + 0.006, y0 + lift - 0.012, 0.012, c.col('#c8c4b8'));
  });
  tree(c, hu - 0.1, hv - 0.1, 0.5, 47);
}

/**
 * Unite d'Habitation, Marseille (Le Corbusier, 1947-52). From memory (the Wikipedia fetch failed): about 140 m long,
 * 56 m tall, 18 storeys on massive pilotis, deep loggias with coloured side walls, a rooftop terrace with ventilation
 * stack, running track and nursery. Not verified: floor count and dimensions; scaled and simplified here.
 */
function buildUnite(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#76a24e'));
  const conc = c.col('#b5aea0');
  const concDk = c.col('#8f897c');
  const cols = ['#d9433a', '#e8c030', '#3a68b0', '#3a9a5a'];
  const y0 = G;
  const u0 = -hu + 0.05, u1 = hu - 0.05;
  const v0 = -0.14, v1 = 0.14;
  const lift = 0.1;
  const fl = 8 + (hu > 0.8 ? 2 : 0);
  const hh = fl * FLOOR_H * 0.9;
  const n = Math.max(3, Math.min(8, Math.round((u1 - u0) / 0.12)));
  for (let i = 0; i <= 4; i++) {
    const pu = u0 + 0.04 + ((u1 - u0 - 0.08) * i) / 4;
    for (const cv of [v0 + 0.05, v1 - 0.05]) frustum(f, s, pu - 0.025, cv - 0.03, pu + 0.025, cv + 0.03, y0, lift, 0.008, concDk);
  }
  f.rbox(s, u0, v0, u1, v1, y0 + lift, hh, conc, { top: concDk });
  // loggia grid: window panes in each bay, coloured side fins on alternating bays
  for (let sd = 0; sd < 4; sd += 2) {
    windowRows(f, u0, v0, u1, v1, sd, rowYs(y0 + lift + 0.01, fl, FLOOR_H * 0.9, 0.02), c.seed + sd, { bays: n, wFrac: 0.58, winH: FLOOR_H * 0.5, lit: c.lit, col: WIN_DAY, sill: concDk });
  }
  windowRows(f, u0, v0, u1, v1, 1, rowYs(y0 + lift + 0.01, fl, FLOOR_H * 0.9, 0.02), c.seed + 3, { bays: 2, wFrac: 0.5, winH: FLOOR_H * 0.5, lit: c.lit });
  windowRows(f, u0, v0, u1, v1, 3, rowYs(y0 + lift + 0.01, fl, FLOOR_H * 0.9, 0.02), c.seed + 5, { bays: 2, wFrac: 0.5, winH: FLOOR_H * 0.5, lit: c.lit });
  const bwid = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const col = c.col(cols[(i + Math.floor(c.rnd(7) * 4)) % 4]);
    for (let l = 0; l < fl; l += 2) {
      const cu = u0 + (i + 0.5) * bwid;
      f.face(s, cu, v1, 0, 1, -bwid * 0.5 + 0.004, -bwid * 0.5 + 0.014, y0 + lift + l * FLOOR_H * 0.9 + 0.01, y0 + lift + (l + 2) * FLOOR_H * 0.9, col, 0, 0.0095);
    }
  }
  // roof terrace: parapet, curved gym vault, ventilation stack, nursery block
  const ry = y0 + lift + hh;
  parapet(f, u0, v0, u1, v1, ry, 0.018, 0.01, c.col('#d7d1c4'));
  f.barrelU(s, u0 + 0.2, u0 + 0.46, v0 + 0.06, v0 + 0.2, ry, 0.045, c.col('#cfc8b8'), 8, 0, concDk);
  f.cyl(s, u1 - 0.18, ry, 0.0, 0.032, 0.09, conc, 8, 0.026, concDk);
  f.rbox(s, u1 - 0.3, v0 + 0.05, u1 - 0.1, v0 + 0.14, ry, 0.03, c.col('#e8d9b0'), { top: concDk });
  detail(f, () => {
    doorAt(c, 0, v1, 0, 1, 0, 0.05, y0 + lift - 0.0, 0.0001 + 0.04, c.col('#2f2a26'));
    lantern(c, u1 - 0.1, y0 + lift - 0.03, v1 - 0.02);
  });
  tree(c, hu - 0.1, hv - 0.1, 0.5, 48);
  tree(c, -hu + 0.1, hv - 0.1, 0.5, 49);
}

/**
 * Barbican Estate, London (Chamberlin, Powell and Bon, 1965-76). Verified via Wikipedia: three 123 m / 42-storey
 * towers (Cromwell, Lauderdale, Shakespeare) and terrace blocks up to seven floors above a raised podium around a
 * lake, in exposed concrete. Not verified: tower balcony outline (pointed, triangular plan assumed), barrel roofs.
 */
function buildBarbican(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, c.col('#9a968c'));
  const conc = c.col('#9e9a90');
  const concLt = c.col('#cfcabd');
  const towerCol = c.col('#b4b0a4');
  const y0 = G;
  const fl = 11 + (hu > 0.8 ? 4 : 0);
  const R = Math.min(0.29, hu * 0.58, hv * 0.58);
  const cu = hu > 0.8 ? -hu * 0.45 : -hu * 0.3;
  const cv = -hv * 0.25;
  // triangular tower, walked clockwise
  const P3: Array<[number, number]> = [0, 1, 2].map((i) => {
    const a = Math.PI / 2 - (i * Math.PI * 2) / 3;
    return [cu + Math.cos(a) * R, cv + Math.sin(a) * R] as [number, number];
  });
  const hh = fl * 0.1;
  ringCW(f, s, P3, y0, y0 + hh, towerCol);
  // top cap
  f.tri(s, [P3[0][0], y0 + hh, P3[0][1]], [P3[2][0], y0 + hh, P3[2][1]], [P3[1][0], y0 + hh, P3[1][1]], concLt);
  // pale balcony slab bands wrapping the tower every third floor
  const bandPts = P3.map((p): [number, number] => [cu + (p[0] - cu) * (R + 0.012) / R, cv + (p[1] - cv) * (R + 0.012) / R]);
  for (let l = 2; l < fl; l += 3) ringCW(f, s, bandPts, y0 + l * 0.1 - 0.004, y0 + l * 0.1 + 0.008, c.col('#d8d3c6'));
  for (let e = 0; e < 3; e++) {
    const a = P3[e], b = P3[(e + 1) % 3];
    for (let l = 0; l < fl; l++) {
      const y = y0 + 0.03 + l * 0.1;
      segWin(c, a, b, 0.2, 0.4, y, y + 0.05, 2800 + e * 97 + l * 7, 0.004);
      segWin(c, a, b, 0.6, 0.8, y, y + 0.05, 2900 + e * 97 + l * 7, 0.004);
    }
    // pointed balcony wedges at every third floor
    detail(f, () => {
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      const nx = -dz / len, nz = dx / len;
      for (let l = 1; l < fl; l += 3) {
        const y = y0 + l * 0.1;
        const t0: [number, number] = [mx - dx * 0.2, mz - dz * 0.2], t1: [number, number] = [mx + dx * 0.2, mz + dz * 0.2];
        const tip: [number, number] = [mx + nx * 0.05, mz + nz * 0.05];
        f.tri(s, [t0[0], y + 0.01, t0[1]], [t1[0], y + 0.01, t1[1]], [tip[0], y + 0.01, tip[1]], concLt);
        f.quad(s, [t0[0], y, t0[1]], [tip[0], y, tip[1]], [tip[0], y + 0.01, tip[1]], [t0[0], y + 0.01, t0[1]], conc);
        f.quad(s, [tip[0], y, tip[1]], [t1[0], y, t1[1]], [t1[0], y + 0.01, t1[1]], [tip[0], y + 0.01, tip[1]], conc);
      }
    });
  }
  // terrace block with barrel-vaulted roofs and the lake in front
  const bu0 = Math.max(cu + R + 0.08, -hu + 0.1), bu1 = hu - 0.06;
  const bv0 = -hv + 0.08, bv1 = bv0 + 0.26;
  if (bu1 - bu0 > 0.2) {
    const tfl = 5;
    f.rbox(s, bu0, bv0, bu1, bv1, y0, tfl * 0.095, conc, { top: concLt });
    rows4(c, bu0, bv0, bu1, bv1, y0 + 0.03, tfl, c.seed + 3, { bayW: 0.1, wf: 0.6, fh: 0.095, sill: concLt, sides: [0, 2, 1] });
    f.barrelU(s, bu0 + 0.01, bu1 - 0.01, bv0 + 0.02, bv1 - 0.02, y0 + tfl * 0.095, 0.05, c.col('#8f8c84'), 8, 0, concLt);
  }
  const lv0 = Math.min(bv1 + 0.1, hv - 0.2), lv1 = hv - 0.06;
  if (lv1 - lv0 > 0.06) {
    f.rbox(c.g, -hu + 0.08, lv0, hu - 0.08, lv1, 0.0, G + 0.003, c.col('#4a7f98'), { top: c.col('#5a8fa8') });
    if (c.lit > 0) f.cyl(c.e, hu * 0.3, G + 0.004, (lv0 + lv1) / 2, 0.02, 0.003, c.col('#cfe8f0'), 8, 0.02, c.col('#cfe8f0'), 2.6);
  }
  detail(f, () => lantern(c, -hu + 0.1, y0 + 0.04, hv - 0.2));
}

/**
 * Torre Velasca, Milan (BBPR, 1950-58). Verified via Wikipedia: a 26-storey (about 106 m) tower of reinforced concrete
 * with stone cladding whose upper volume overhangs the shaft on exposed diagonal struts, evoking Lombard medieval
 * towers. Not verified: cladding colour (warm sand assumed), strut count; heights scaled down.
 */
function buildTorreVelasca(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const wall = c.col('#c9a984');
  const strut = c.col('#a98c6a');
  const y0 = G;
  const a = Math.min(hu - 0.14, 0.3), b = Math.min(hv - 0.14, 0.3);
  const fl = 7 + (hu > 0.8 ? 3 : 0);
  const fh = FLOOR_H * 0.95;
  const sh = fl * fh;
  const ov = 0.1;
  // narrow shaft
  f.rbox(s, -a, -b, a, b, y0, sh, wall, { top: shade(wall, 0.8) });
  rows4(c, -a, -b, a, b, y0 + 0.03, fl, c.seed, { fh, bayW: 0.09, wf: 0.5, sill: strut });
  // diagonal struts: two per face from the shaft up to the overhanging upper volume
  const sy = y0 + sh - 0.28;
  for (const t of [-0.55, 0.55]) {
    f.quad(s, [t * a - 0.025, sy, b], [t * a + 0.025, sy, b], [t * (a + ov) + 0.03, y0 + sh, b + ov], [t * (a + ov) - 0.03, y0 + sh, b + ov], strut);
    f.quad(s, [t * a + 0.025, sy, -b], [t * a - 0.025, sy, -b], [t * (a + ov) - 0.03, y0 + sh, -b - ov], [t * (a + ov) + 0.03, y0 + sh, -b - ov], shade(strut, 0.85));
    f.quad(s, [a, sy, t * b + 0.025], [a, sy, t * b - 0.025], [a + ov, y0 + sh, t * (b + ov) - 0.03], [a + ov, y0 + sh, t * (b + ov) + 0.03], shade(strut, 0.92));
    f.quad(s, [-a, sy, t * b - 0.025], [-a, sy, t * b + 0.025], [-a - ov, y0 + sh, t * (b + ov) + 0.03], [-a - ov, y0 + sh, t * (b + ov) - 0.03], shade(strut, 0.8));
  }
  // overhanging upper block and steep hipped roof
  const ufl = 4;
  const uy = y0 + sh;
  f.rbox(s, -a - ov, -b - ov, a + ov, b + ov, uy, ufl * fh, shade(wall, 1.03), { top: shade(wall, 0.8) });
  rows4(c, -a - ov, -b - ov, a + ov, b + ov, uy + 0.03, ufl, c.seed + 5, { fh, bayW: 0.09, wf: 0.5, sill: strut });
  pitchedRoof(f, -a - ov, -b - ov, a + ov, b + ov, uy + ufl * fh, 0.12, c.col('#7a6a5c'), { kind: 'hip', overhang: 0.01, trim: strut });
  f.cyl(c.m, 0, uy + ufl * fh + 0.12, 0, 0.004, 0.1, c.col('#8a9098'), 4, 0.002);
  if (c.lit > 0) f.box(c.e, 0, uy + ufl * fh + 0.22, 0, 0.012, 0.012, 0.012, rgb('#ff5a4a'), { e: 1.2 });
  doorAt(c, 0, b, 0, 1, 0, 0.06, y0, 0.08, c.col('#2f2a26'), 2, true);
  detail(f, () => lantern(c, 0.1, y0 + 0.1, b + 0.012));
}

/**
 * Walden 7, Sant Just Desvern, Barcelona (Ricardo Bofill, 1970-75). Verified via Wikipedia: 18 towers up to 16 floors,
 * seven interlocking courtyards ("vertical labyrinth"), small uniform windows, exterior of red ceramic tile (mostly
 * repainted in 1995), interiors blue, purple and yellow. Not verified: tower layout here is a simplified ring.
 */
function buildWalden7(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#72a350'));
  const red = c.col('#b6735f');
  const inner = ['#3f6fc0', '#e2b02e', '#8a54b0'];
  const y0 = G;
  const n = hu > 0.8 ? 3 : 2;
  const cw = (hu * 2 - 0.12) / n, cd = (hv * 2 - 0.16) / n;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
    if (n === 3 && r === 1 && k === 1) continue;
    const u0 = -hu + 0.06 + k * cw + 0.006, u1 = -hu + 0.06 + (k + 1) * cw - 0.006;
    const v0 = -hv + 0.08 + r * cd + 0.006, v1 = -hv + 0.08 + (r + 1) * cd - 0.006;
    const fl = 5 + ((k * 2 + r * 3 + Math.floor(c.rnd(8) * 3)) % 5);
    const hh = fl * FLOOR_H;
    f.rbox(s, u0, v0, u1, v1, y0, hh, red, { top: c.col('#5d4b46') });
    rows4(c, u0, v0, u1, v1, y0 + 0.03, fl, c.seed + r * 7 + k * 3, { bayW: 0.075, wf: 0.4, wh: FLOOR_H * 0.4 });
    // painted inner courtyard face and a notched balcony cut-out near the top
    const col = c.col(inner[(r + k) % 3]);
    const side = n === 3 ? (r === 0 ? 0 : r === 2 ? 2 : k === 0 ? 3 : 1) : (r === 0 ? 0 : 2);
    f.face(s, side === 1 ? u1 : side === 3 ? u0 : (u0 + u1) / 2, side === 0 ? v1 : side === 2 ? v0 : (v0 + v1) / 2, side === 1 ? 1 : side === 3 ? -1 : 0, side === 0 ? 1 : side === 2 ? -1 : 0, -(Math.min(cw, cd)) * 0.3, Math.min(cw, cd) * 0.3, y0 + hh * 0.3, y0 + hh * 0.95, col, 0, 0.0058);
    f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y0 + hh, 0.012, c.col('#d9c8b8'));
  }
  detail(f, () => {
    if (n === 3) {
      f.cyl(s, 0, G, 0, 0.1, 0.012, c.col('#cfc7b4'), 12);
      if (c.lit > 0) f.cyl(c.e, 0, G + 0.0125, 0, 0.085, 0.002, c.col('#6fd0e8'), 12, 0.085, c.col('#6fd0e8'), 2.55);
    }
    lantern(c, 0, y0 + 0.05, hv - 0.06);
  });
}

/**
 * Bosco Verticale, Milan (Stefano Boeri Architetti, 2014). Verified via Wikipedia: two towers (116 m and 84 m)
 * with deep staggered concrete balconies planted with about 800 trees, gunmetal grey porcelain-stoneware facade.
 * Not verified: tree species and per-floor planting pattern (stylised).
 */
function buildBoscoVerticale(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, c.col('#9a9a92'));
  const wall = c.col('#6f757b');
  const slab = c.col('#c9c8c2');
  const y0 = G;
  const towers: Array<{ cu: number; cv: number; a: number; fl: number }> = [
    { cu: -hu * 0.38, cv: 0, a: Math.min(0.2, hu * 0.36), fl: 11 + (hu > 0.8 ? 4 : 0) },
    { cu: hu * 0.42, cv: hv * 0.05, a: Math.min(0.17, hu * 0.32), fl: 7 + (hu > 0.8 ? 3 : 0) },
  ];
  towers.forEach((t, ti) => {
    const a = t.a, b = a * 0.9;
    const hh = t.fl * 0.1;
    f.rbox(s, t.cu - a, t.cv - b, t.cu + a, t.cv + b, y0, hh, wall, { top: c.col('#d2d0c8') });
    rows4(c, t.cu - a, t.cv - b, t.cu + a, t.cv + b, y0 + 0.02, t.fl, c.seed + ti * 31, { fh: 0.1, bayW: 0.1, wf: 0.7, wh: 0.06, col: COOL_LIT });
    // staggered planted balconies on all four faces
    for (let l = 1; l < t.fl; l++) {
      const y = y0 + l * 0.1 - 0.006;
      for (let sd = 0; sd < 4; sd++) {
        if ((l + sd + ti) % 2 === 0) continue;
        const along = sd === 0 || sd === 2 ? a : b;
        const w = along * 0.7;
        const off = ((l * 3 + sd) % 3 - 1) * along * 0.18;
        const dep = 0.05;
        const bu0 = sd === 1 ? t.cu + a : sd === 3 ? t.cu - a - dep : t.cu + off - w;
        const bu1 = sd === 1 ? t.cu + a + dep : sd === 3 ? t.cu - a : t.cu + off + w;
        const bv0 = sd === 0 ? t.cv + b : sd === 2 ? t.cv - b - dep : t.cv + off - w;
        const bv1 = sd === 0 ? t.cv + b + dep : sd === 2 ? t.cv - b : t.cv + off + w;
        f.rbox(s, bu0, bv0, bu1, bv1, y, 0.008, slab, { top: shade(slab, 0.95) });
        if (!c.boarded) {
          const tu = (bu0 + bu1) / 2, tv = (bv0 + bv1) / 2;
          f.dome(s, tu, y + 0.008, tv, 0.032 + 0.008 * ((l + sd) % 2), c.col(['#3f7c35', '#4f8f3f', '#2f6a30'][(l + sd + ti) % 3]), 5, 2, 1.2);
        }
      }
    }
    parapet(f, t.cu - a, t.cv - b, t.cu + a, t.cv + b, y0 + hh, 0.016, 0.008, slab);
    if (!c.boarded) f.dome(s, t.cu, y0 + hh + 0.016, t.cv, a * 0.5, c.col('#4a8f3c'), 6, 2, 0.9);
  });
  detail(f, () => lantern(c, 0, y0 + 0.05, hv - 0.06));
  tree(c, hu - 0.1, hv - 0.1, 0.4, 50);
}

export const GLOBAL_HOME_DESIGNS: readonly RealWorldDesign[] = [
  // Houses
  { id: 'hathaway_thatched_cottage', structure: 'house', label: 'Thatched timber-framed farmhouse', inspiredBy: "Anne Hathaway's Cottage, Shottery", minEra: 1, maxEra: 3, maxArea: 4, build: buildHathawayCottage },
  { id: 'shirakawa_gassho_farmhouse', structure: 'house', label: 'Steep thatched prayer-hands farmhouse', inspiredBy: 'Gassho-zukuri farmhouses, Shirakawa-go', minEra: 1, maxEra: 3, maxArea: 4, build: buildGasshoFarmhouse },
  { id: 'glaumbaer_turf_farm', structure: 'house', label: 'Grass-roofed turf farm', inspiredBy: 'Glaumbaer turf farm, Skagafjordur', minEra: 1, maxEra: 3, maxArea: 4, build: buildTurfFarm },
  { id: 'robie_prairie_house', structure: 'house', label: 'Low-roofed prairie brick house', inspiredBy: 'Robie House, Chicago', minEra: 3, maxEra: 5, maxArea: 4, build: buildRobieHouse },
  { id: 'schroder_de_stijl_house', structure: 'house', label: 'Primary-colour plane house', inspiredBy: 'Rietveld Schroder House, Utrecht', minEra: 4, maxEra: 5, maxArea: 4, build: buildSchroderHouse },
  { id: 'farnsworth_glass_pavilion', structure: 'house', label: 'Floating glass pavilion', inspiredBy: 'Farnsworth House, Plano', minEra: 4, maxEra: 5, maxArea: 4, build: buildFarnsworthHouse },
  { id: 'canoas_free_form_house', structure: 'house', label: 'Free-form roof house with kidney pool', inspiredBy: 'Casa das Canoas, Rio de Janeiro', minEra: 4, maxEra: 5, maxArea: 4, build: buildCanoasHouse },
  { id: 'penedo_boulder_house', structure: 'house', label: 'Granite boulder cottage', inspiredBy: 'Casa do Penedo, Fafe', minEra: 4, maxEra: 5, maxArea: 4, build: buildPenedoHouse },
  { id: 'rotterdam_cube_house', structure: 'house', label: 'Tilted cube houses on pylons', inspiredBy: 'Cube Houses, Rotterdam', minEra: 5, maxEra: 5, maxArea: 4, build: buildCubeHouse },
  // Townhouses
  { id: 'bryggen_hanseatic_row', structure: 'townhouse', label: 'Gabled timber wharf row', inspiredBy: 'Bryggen, Bergen', minEra: 1, maxEra: 3, maxArea: 4, build: buildBryggen },
  { id: 'rainbow_row_charleston', structure: 'townhouse', label: 'Pastel shuttered row', inspiredBy: 'Rainbow Row, Charleston', minEra: 2, maxEra: 4, maxArea: 4, build: buildRainbowRow },
  { id: 'nyhavn_waterfront_row', structure: 'townhouse', label: 'Bright canal-front houses with boats', inspiredBy: 'Nyhavn, Copenhagen', minEra: 2, maxEra: 4, maxArea: 4, build: buildNyhavn },
  { id: 'painted_ladies_alamo', structure: 'townhouse', label: 'Polychrome bay-window Victorians', inspiredBy: 'Painted Ladies, San Francisco', minEra: 3, maxEra: 5, maxArea: 4, build: buildPaintedLadies },
  { id: 'dublin_georgian_doors', structure: 'townhouse', label: 'Brick terrace with bright doors', inspiredBy: 'Georgian terraces, Merrion Square, Dublin', minEra: 3, maxEra: 5, maxArea: 4, build: buildDublinGeorgian },
  { id: 'bokaap_malay_quarter', structure: 'townhouse', label: 'Vivid flat-roofed row with minaret', inspiredBy: 'Bo-Kaap, Cape Town', minEra: 2, maxEra: 4, maxArea: 4, build: buildBoKaap },
  { id: 'mallet_stevens_street', structure: 'townhouse', label: 'Cubist white stepped houses', inspiredBy: 'Rue Mallet-Stevens, Paris', minEra: 4, maxEra: 5, maxArea: 4, build: buildMalletStevens },
  { id: 'cologne_crane_houses', structure: 'townhouse', label: 'Cantilevered crane-shaped blocks', inspiredBy: 'Kranhaeuser, Rheinauhafen, Cologne', minEra: 5, maxEra: 5, maxArea: 4, build: buildKranhaus },
  // Villas
  { id: 'katsura_shoin_villa', structure: 'villa', label: 'Staggered pavilion villa on a pond', inspiredBy: 'Katsura Imperial Villa, Kyoto', minEra: 1, maxEra: 3, maxArea: 4, build: buildKatsura },
  { id: 'villa_d_este_terraces', structure: 'villa', label: 'Hillside palace with fountain terraces', inspiredBy: "Villa d'Este, Tivoli", minEra: 2, maxEra: 4, maxArea: 4, build: buildVillaDEste },
  { id: 'chenonceau_gallery_chateau', structure: 'villa', label: 'Chateau gallery bridging a river', inspiredBy: 'Chateau de Chenonceau, Loire', minEra: 2, maxEra: 4, maxArea: 4, build: buildChenonceau },
  { id: 'monticello_domed_house', structure: 'villa', label: 'Red-brick dome and portico house', inspiredBy: 'Monticello, Charlottesville', minEra: 2, maxEra: 4, maxArea: 4, build: buildMonticello },
  { id: 'ennis_textile_block_house', structure: 'villa', label: 'Stepped Mayan-revival block house', inspiredBy: 'Ennis House, Los Angeles', minEra: 3, maxEra: 5, maxArea: 4, build: buildEnnis },
  { id: 'tugendhat_glass_villa', structure: 'villa', label: 'Flat-roofed glass-floor villa', inspiredBy: 'Villa Tugendhat, Brno', minEra: 4, maxEra: 5, maxArea: 4, build: buildTugendhat },
  { id: 'malaparte_cliff_villa', structure: 'villa', label: 'Red cliff villa with stair roof', inspiredBy: 'Casa Malaparte, Capri', minEra: 4, maxEra: 5, maxArea: 4, build: buildMalaparte },
  { id: 'dall_ava_rooftop_pool_villa', structure: 'villa', label: 'Glass-floor villa with roof pool', inspiredBy: "Villa dall'Ava, Saint-Cloud", minEra: 5, maxEra: 5, maxArea: 4, build: buildDallAva },
  // Apartments
  { id: 'glasgow_sandstone_tenement', structure: 'apartment', label: 'Red sandstone bay-window tenement', inspiredBy: 'Glasgow tenements, Glasgow', minEra: 2, maxEra: 4, maxArea: 4, build: buildGlasgowTenement },
  { id: 'dakota_courtyard_flats', structure: 'apartment', label: 'Gabled courtyard apartment house', inspiredBy: 'The Dakota, New York', minEra: 3, maxEra: 5, maxArea: 4, build: buildDakota },
  { id: 'karl_marx_hof_arches', structure: 'apartment', label: 'Long arched municipal housing block', inspiredBy: 'Karl-Marx-Hof, Vienna', minEra: 3, maxEra: 5, build: buildKarlMarxHof },
  { id: 'kavanagh_setback_tower', structure: 'apartment', label: 'Stepped concrete deco tower', inspiredBy: 'Edificio Kavanagh, Buenos Aires', minEra: 4, maxEra: 5, maxArea: 4, build: buildKavanagh },
  { id: 'narkomfin_stilt_block', structure: 'apartment', label: 'Ribbon-window block on pilotis', inspiredBy: 'Narkomfin Building, Moscow', minEra: 4, maxEra: 5, maxArea: 4, build: buildNarkomfin },
  { id: 'unite_habitation_slab', structure: 'apartment', label: 'Pilotis slab with coloured loggias', inspiredBy: "Unite d'Habitation, Marseille", minEra: 4, maxEra: 5, build: buildUnite },
  { id: 'barbican_towers_lake', structure: 'apartment', label: 'Concrete triangle towers by a lake', inspiredBy: 'Barbican Estate, London', minEra: 4, maxEra: 5, build: buildBarbican },
  { id: 'torre_velasca_mushroom', structure: 'apartment', label: 'Strutted overhanging mushroom tower', inspiredBy: 'Torre Velasca, Milan', minEra: 4, maxEra: 5, maxArea: 4, build: buildTorreVelasca },
  { id: 'walden7_red_towers', structure: 'apartment', label: 'Red labyrinth of small-window towers', inspiredBy: 'Walden 7, Barcelona', minEra: 4, maxEra: 5, build: buildWalden7 },
  { id: 'bosco_verticale_towers', structure: 'apartment', label: 'Twin towers with planted balconies', inspiredBy: 'Bosco Verticale, Milan', minEra: 5, maxEra: 5, maxArea: 4, build: buildBoscoVerticale },
];
