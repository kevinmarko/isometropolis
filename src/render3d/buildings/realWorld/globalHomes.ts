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
import { dayGlassTint, emitStrut, WARM_LIT, COOL_LIT } from '../world/shared.ts';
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
 * Reference: Anne Hathaway's Cottage, Shottery (Stratford-upon-Avon).
 * Verified: Wikipedia ("a twelve-roomed former farmhouse", earliest part 1463, taller 17th-century section added
 * 1610-24, timber framing, thatched roof, several chimneys, cottage garden laid out with Ellen Willmott in 1920);
 * Historic England list entry 1298551 (timber frame with brick and plaster infill on a coursed limestone rubble
 * plinth, thatch, "single storey with attic", brick stacks with tapering caps, four dormers incl. one eyebrow, a
 * canted oriel in the left wing).
 * Not verified / simplified: the plan is a plain range plus one cross-wing (listing describes a through-passage
 * plan); the oriel and eyebrow dormer are not modelled (three plain dormers); thatch and plaster colours assumed.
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
  // Historic England: one storey plus attic, so the wall is low and the upper windows sit in the thatch dormers.
  const h1 = 0.1, h2 = 0.05;
  const y0 = G;
  // limestone rubble plinth and plastered, timbered main range
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y0, 0.03, stone, { top: shade(stone, 1.05) });
  f.rbox(s, u0, v0, u1, v1, y0 + 0.03, h1 + h2 - 0.03, plaster);
  const yTop = y0 + h1 + h2;
  // cross-wing facing the street at the left end
  const wu1 = u0 + (u1 - u0) * 0.3;
  const wv1 = v1 + 0.1;
  f.rbox(s, u0 + 0.01, v1 - 0.02, wu1, wv1, y0 + 0.03, h1 + h2 - 0.03, shade(plaster, 0.97));
  f.rbox(s, u0 + 0.006, v1 - 0.02, wu1 + 0.004, wv1 + 0.004, y0, 0.03, stone);
  pitchedRoof(f, u0 + 0.01, v1 - 0.02, wu1, wv1, yTop, 0.15, thatch, { kind: 'gable', ridgeU: false, overhang: 0.034, gableWall: plaster, trim: shade(thatch, 0.82) });
  pitchedRoof(f, u0, v0, u1, v1 - 0.04, yTop, 0.2, thatch, { kind: 'gable', ridgeU: true, overhang: 0.05, gableWall: plaster, trim: shade(thatch, 0.82), dormers: 3, lit: c.lit, seed: c.seed });
  // chimneys through the thatch
  for (const cu of [u1 - 0.09, u0 + (u1 - u0) * 0.58]) {
    f.box(s, cu, yTop + 0.06, v0 + (v1 - v0) * 0.3, 0.07, 0.19, 0.06, brick, { top: shade(brick, 0.8) });
    f.box(s, cu, yTop + 0.25, v0 + (v1 - v0) * 0.3, 0.085, 0.012, 0.075, shade(stone, 1.05));
  }
  // windows and door
  const front = v1 - 0.0;
  winRow(c, (wu1 + u0) / 2, wv1, 0, 1, -0.06, 0.06, 2, y0 + 0.05, 0.04, 11, 0.5);
  winRow(c, (wu1 + u1) / 2 + 0.1, front, 0, 1, -0.16, 0.16, 3, y0 + 0.05, 0.04, 31, 0.5);
  doorAt(c, (wu1 + u1) / 2 - 0.06, front, 0, 1, 0, 0.04, y0 + 0.032, 0.066, c.col('#4d3d32'));
  winGrid(c, u0, v0, u1, v1, 2, y0 + 0.05, 1, 0.075, 5, 0.036, 51);
  winGrid(c, u0, v0, u1, v1, 1, y0 + 0.05, 1, 0.075, 2, 0.036, 61);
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
 * Reference: Gassho-zukuri farmhouse, Ogimachi, Shirakawa-go (UNESCO, Gifu).
 * Verified: Agency for Cultural Affairs page (bunka.go.jp, Shirakawa-go outline): roof angle "almost 60 degrees",
 * steep gable roof, attic split into two or three working levels (up to four in the largest houses), large shoji
 * windows in the gable-end walls, truss tops lashed with witch-hazel rope and doweled; MLIT page: miscanthus thatch,
 * re-thatched every 20 to 30 years.
 * Not verified / simplified: roof rise is set so the slope is about 60 degrees; the real gable-end wall leans outward
 * toward the top in Shirakawa-go (drawn vertical here); kura storehouse and veg plots are generic; thatch colour assumed.
 */
function buildGasshoFarmhouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#6d9f47'));
  const { u0, u1, v0, v1 } = houseBox(hu, hv, 0.5, 0.56, 0.16);
  const wood = c.col('#6f5239');
  const woodDk = c.col('#4d3b32');
  const thatch = c.col('#b29552');
  const paper = c.col('#d8cba4');
  const stone = c.col('#8f8a80');
  const y0 = G;
  // stone footing and two timber storeys
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y0, 0.022, stone, { top: shade(stone, 1.06) });
  f.rbox(s, u0, v0, u1, v1, y0 + 0.022, 0.15, wood);
  const eave = y0 + 0.172;
  // giant steep A-roof, gable end (the "praying hands") facing the street
  pitchedRoof(f, u0, v0, u1, v1, eave, 0.5, thatch, { kind: 'gable', ridgeU: false, overhang: 0.045, gableWall: wood, trim: shade(thatch, 0.8) });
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
  winRow(c, gf.cu, v1, 0, 1, -0.04, 0.04, 1, y0 + 0.41, 0.04, 47, 0.5);
  winRow(c, gf.cu, v0, 0, -1, -0.15, 0.15, 3, y0 + 0.06, 0.05, 55, 0.5);
  winRow(c, gf.cu, v0, 0, -1, -0.1, 0.1, 2, y0 + 0.22, 0.045, 65, 0.5);
  winRow(c, gf.cu, v0, 0, -1, -0.05, 0.05, 1, y0 + 0.31, 0.04, 67, 0.5);
  doorAt(c, gf.cu, v1, 0, 1, 0.02, 0.07, y0 + 0.022, 0.1, paper, 2);
  detail(f, () => {
    // exposed gable framing members, hearth-smoke vent ridge cap and a veg plot with a storehouse
    f.face(s, gf.cu, v1, 0, 1, -0.2, 0.2, y0 + 0.172, y0 + 0.18, woodDk, 0, 0.0045);
    f.face(s, gf.cu, v1, 0, 1, -0.0035, 0.0035, y0 + 0.022, y0 + 0.62, woodDk, 0, 0.0035);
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
 * Reference: Glaumbaer turf farm, Skagafjordur (Iceland).
 * Verified: Wikipedia (Glaumbaer): the complex has thirteen turf houses, six with front-facing gables, and the walls
 * use "very small stones" unusual for the area; the Skagafjordur Folk Museum took the houses over in 1948 and opened
 * in 1952.
 * Not verified / simplified: the long rear passage, the tarred timber gable fronts, the colours and the yard wall are
 * from general knowledge of Icelandic turf farms, not a fetched source; gable count is 3 to 6 depending on lot width.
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
  const n = Math.max(3, Math.min(6, Math.round((u1 - u0) / 0.2)));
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
 * Reference: Frederick C. Robie House, Chicago (Frank Lloyd Wright, 1909-10).
 * Verified: Wikipedia (Robie House): custom 1 5/8 x 11 5/8 in bricks laid long and thin (violet, red and orange with
 * dark flecks), red Ludowici tile roofs, several shallow hip roofs with deep cantilevered eaves, three stories read as
 * a single storey plus attic, two offset rectangular "vessels" (about 60 x 155 ft), horizontal bands of art-glass
 * casements, a long second-floor balcony with a brick parapet, attached three-car garage.
 * Not verified / simplified: only two levels are drawn (the real house has three); the lot-limited plan is deeper
 * and shorter than the real 155 x 60 ft; the limestone coping and the planters are from general knowledge.
 */
function buildRobieHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c);
  const brick = c.col('#b86a45');
  const lime = c.col('#e4dcc6');
  const tile = c.col('#a9462f');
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
 * Reference: Rietveld Schroder House, Prins Hendriklaan 50, Utrecht (Gerrit Rietveld, 1924).
 * Verified: Wikipedia (Schroder house): two storeys; at the end of a terrace, sharing a wall with the last house;
 * surfaces white and shades of grey, window and door frames black, "some linear elements" in primary colours; detached
 * facade components allowing balconies; concrete only in foundations and balconies, walls brick and plaster; windows
 * open 90 degrees; the upper floor is one open zone divided by sliding and revolving panels.
 * Not verified / simplified: the exact placement of each primary-colour line (here thin red and blue strips, a
 * yellow post and a blue balcony rail); black window frames are not drawn; slab sizes are approximate.
 */
function buildSchroderHouse(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#74a64e'));
  const white = c.col('#f1efe8');
  const grey = c.col('#b9b8b4');
  const dark = c.col('#3e4247');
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
  f.rbox(s, u1 - 0.04, v1 - 0.16, u1 + 0.09, v1 + 0.05, y0 + h1 + 0.004, 0.012, grey, { top: shade(grey, 1.05) });
  f.rbox(s, u1 - 0.04, v1 + 0.044, u1 + 0.09, v1 + 0.05, y0 + h1 + 0.016, 0.006, blue);
  f.rbox(s, u0 + 0.03, v1 - 0.01, u0 + 0.24, v1 + 0.09, y0 + h1 - 0.004, 0.012, grey, { top: shade(grey, 1.05) });
  f.box(s, u1 + 0.085, y0 + 0.003, v1 + 0.045, 0.008, h1 + 0.017, 0.008, red);
  f.box(s, u0 + 0.235, y0 + 0.003, v1 + 0.085, 0.008, h1 - 0.007, 0.008, yellow);
  // primary-colour planes standing on the roof slab, and a blue and a red panel on the street front
  f.rbox(s, u1 - 0.17, v0 + 0.03, u1 - 0.152, v1 - 0.07, slabY + 0.014, 0.1, red);
  f.rbox(s, um + 0.07, v0 + 0.05, um + 0.15, v0 + 0.066, slabY + 0.014, 0.06, yellow);
  f.rbox(s, u1 - 0.04, v1, u1 - 0.02, v1 + 0.014, y0, h1, blue);
  f.rbox(s, u0 + 0.005, v1, u0 + 0.025, v1 + 0.014, y0, h1, red);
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
 * Reference: Farnsworth House, Plano, Illinois (Mies van der Rohe, completed 1951).
 * Verified: Wikipedia (Farnsworth House): floor slab about 77 1/4 x 28 2/3 ft; eight white-enamelled H-section steel
 * columns, four per long side at 22 ft spacing, so the slabs overhang the outer pair by about 5.5 ft; raised 5 ft 3 in
 * above the ground; a travertine terrace at an intermediate level with two travertine stair flights; a 13 x 25 ft
 * primavera-wood service core slightly north of centre in an otherwise open plan; precast-concrete roof on steel
 * girders; single glass panes wrapping the corners.
 * Not verified / simplified: terrace outline and stair position; the core is drawn as one box; the roof is a flat
 * slab (the real one slopes to a central drain spout); column section is a plain square post.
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
  // plan ratio 77:28.7 ft is about 2.7:1
  const v0 = -0.155, v1 = Math.min(hv - 0.16, 0.155);
  const lift = 0.07;
  const fy = G + lift;
  const wallH = 0.118;
  // eight white columns outside the long slab edges, set in about 7% from each end (5.5 ft of 77 ft), then slabs
  const cols = 4;
  const colIn = bw * 0.0725;
  for (let i = 0; i < cols; i++) {
    const cu = u0 + colIn + ((bw - 2 * colIn) * i) / (cols - 1);
    for (const cv of [v0 - 0.002, v1 + 0.002]) f.box(s, cu, G, cv, 0.014, lift + wallH, 0.014, white);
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
  // core is 25 x 13 ft: long along the house, set toward the back wall
  const cu0 = (u0 + u1) / 2 - bw * 0.16, cu1 = (u0 + u1) / 2 + bw * 0.16;
  f.rbox(s, cu0, v0 + 0.02, cu1, v0 + 0.02 + 0.14, fy, wallH - 0.012, wood, { top: shade(wood, 0.9) });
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
 * Reference: Casa das Canoas, Sao Conrado, Rio de Janeiro (Oscar Niemeyer's own house).
 * Verified: Architectuul entry: designed 1951 and used as the family house until 1965; a curved flat roof on light
 * steel columns over transparent glass walls; a curving pool; set in tropical forest so the house seems to
 * disappear into the landscape.
 * Not verified / simplified: the boulder passing through the living space, the kidney outline of the pool and the
 * roof slab outline (a wobbly ellipse here); the Iconic Houses page failed to load, so the 1953 completion date from
 * the earlier note is not confirmed; hillside terrain is not modelled.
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
 * Reference: Casa do Penedo ("Stone House"), Fafe, Portugal.
 * Verified: Wikipedia (Casa do Penedo): construction 1972 to 1974; "built from four large boulders that serve as the
 * foundation, walls and ceiling of the house" (that sentence carries a citation-needed tag); no mains electricity.
 * Not verified / simplified: which boulder does what (two side boulders, a bridging roof boulder and a garden rock
 * are drawn), the masonry infill, the door and windows, and the rock-cut pool and terrace are from memory of travel
 * photos, not a fetched source.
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
 * Reference: Cube Houses (Kubuswoningen), Overblaak, Rotterdam (Piet Blom; 1977 plan, built 1984).
 * Verified: Wikipedia (Cube house): 38 small cubes plus two "super-cubes", each cube tilted onto a corner on a
 * hexagonal concrete pylon, about 100 m2 per home, fibre-cement panel cladding on a timber frame; masterclass.com /
 * ArchDaily: the development bridges the Blaak road and carries a promenade of shops, each home has three levels with
 * the top floor a small pyramid, the pylon is the "trunk" holding the stair, a 1998 renovation added zinc roofs.
 * Not verified / simplified: cladding colours (sources do not say; ochre-yellow walls with darker top and bottom faces
 * assumed); the window layout (one small window per face); one to three cubes per lot, not the full cluster.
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
 * Reference: Bryggen, the old Hanseatic wharf, Bergen (UNESCO World Heritage).
 * Verified: UNESCO list entry 59: narrow rows of two- to three-storey wooden buildings ("gard") along passages
 * parallel to the docks, gabled facades facing the harbour, mainly log construction with column-and-beam galleries,
 * rebuilt after every fire so today's look dates from after 1702, about 62 buildings remain; Wikipedia: fires in 1702
 * and 1955, about a quarter of the buildings date from after 1702.
 * Not verified / simplified: the painted colours (ochre, red, cream assumed), the hoist beam over each loft hatch, the
 * brick-tile roof colour, and the stone fire-proof storerooms at the back (not modelled).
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
    const fl = 2 + ((i + Math.floor(c.rnd(4) * 3)) % 2); // UNESCO: two to three storeys
    const wall = palPick(c, pal, i);
    const hh = fl * 0.085;
    f.rbox(s, a, v0, b, v1, G, hh, wall);
    pitchedRoof(f, a, v0, b, v1, G + hh, 0.17 + (i % 2) * 0.03, roofCol, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: wall, trim: c.col('#f0ead8') });
    const cu = (a + b) / 2;
    for (let l = 0; l < fl; l++) winRow(c, cu, v1, 0, 1, -(b - a) * 0.34, (b - a) * 0.34, 2, G + 0.03 + l * 0.085, 0.036, 100 + i * 11 + l * 5, 0.55);
    // loading hatch in the gable with a hoist beam
    f.face(s, cu, v1, 0, 1, -0.014, 0.014, G + hh + 0.05, G + hh + 0.09, c.col('#4c3b2f'), 0, 0.006);
    detail(f, () => {
      f.box(c.m, cu, G + hh + 0.13, v1 + 0.03, 0.006, 0.006, 0.07, c.col('#3a3e44'));
      winGrid(c, a, v0, b, v1, 1, G + 0.03, fl, 0.085, 1, 0.036, 900 + i * 9, 0.5);
      if (i % 2 === 0) lantern(c, b - 0.02, G + 0.05, v1 + 0.012, 0.012);
    });
  }
  tree(c, -hu + 0.09, -hv + 0.09, 0.4, 28, true);
}

/**
 * Reference: Rainbow Row, 79-107 East Bay Street, Charleston, South Carolina.
 * Verified: Wikipedia (Rainbow Row): thirteen buildings between Tradd and Elliott Streets; the southernmost dates from
 * about 1845; most had shops on the ground floor and living space above; the pastel colours began with Dorothy
 * Legge's 1931 restoration of 99-101 East Bay (pink, from a colonial Caribbean scheme) and most houses were restored
 * by 1945; some of the houses are four storeys and 95 East Bay is a four-storey house with a "Flemish gable" roofline
 * (modelled here as the stepped gable on one house).
 * Not verified / simplified: which houses are three or four storeys, shutters (drawn as a generic dark green pair),
 * dormers and roof pitches, and the exact pastel set.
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
    const cu = (a + b) / 2;
    if (i === 2) {
      // the Flemish-gabled house (95 East Bay): street-facing gable hidden behind a three-step shaped parapet
      pitchedRoof(f, a, v0, b, v1 - 0.01, G + hh + 0.012, 0.07, c.col('#6c5a52'), { kind: 'gable', ridgeU: false, overhang: 0.008, gableWall: wall });
      const gw = b - a;
      f.rbox(f.b.s, a, v1 - 0.012, b, v1, G + hh, 0.03, wall);
      f.rbox(f.b.s, cu - gw * 0.3, v1 - 0.012, cu + gw * 0.3, v1, G + hh + 0.03, 0.03, wall);
      f.rbox(f.b.s, cu - gw * 0.14, v1 - 0.012, cu + gw * 0.14, v1, G + hh + 0.06, 0.04, wall, { top: c.col('#f6f2e6') });
    } else pitchedRoof(f, a, v0, b, v1 - 0.01, G + hh + 0.012, 0.08, c.col('#6c5a52'), { kind: 'hip', overhang: 0.008, dormers: i % 2, lit: c.lit, seed: c.seed + i });
    for (let l = 0; l < fl; l++) {
      if (l === 0) {
        doorAt(c, cu - (b - a) * 0.2, v1, 0, 1, 0, 0.034, G + 0.004, 0.058, c.col('#453e38'), 2, true);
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
 * Reference: Nyhavn, Copenhagen.
 * Verified: Wikipedia (Nyhavn): the 450 m canal was dug 1670-75 under Christian V; the north side has brightly coloured
 * townhouses of wood, brick and plaster, the south side has grander mansions and Charlottenborg Palace; No. 9 is the
 * oldest house (1681); the quay is lined with historic wooden ships (veteran-ship harbour since 1977) and was
 * pedestrianised in 1980.
 * Not verified / simplified: house storey counts (3 to 5 drawn), the colour set, roof forms, and the two moored boats,
 * which are generic. Only the colourful north-side row is drawn, not the south side.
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
 * Reference: "Painted Ladies" / Postcard Row, 710-722 Steiner Street, Alamo Square, San Francisco.
 * Verified: Wikipedia (Painted Ladies): built 1892-96 by developer Matthew Kavanaugh, the row is also called the
 * "Seven Sisters"; SF Planning Alamo Square walking tour: Queen Anne houses of 1892-95; Hooked on Houses: seven
 * houses, originally painted "chalky white", repainted in many colours from 1963; 714 Steiner has three storeys and
 * large bay windows.
 * Not verified / simplified: no fetched source says the Steiner houses have corner turrets (a generic Queen Anne trait),
 * so the one or two conical turrets are kept only for silhouette and are NOT a claim about the real row; the cross
 * gable over each bay, the stoop and the paint colours are stylised; 3 to 6 houses are drawn instead of seven.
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
 * Reference: Georgian terrace, Merrion Square, Dublin (c. 1762-1820).
 * Verified: National Inventory of Architectural Heritage (buildingsofireland.ie, 15 Merrion Square, c. 1765-70): three
 * bays wide, four storeys over a basement, brown Flemish-bond brick front, granite string course and brown brick
 * parapet with granite coping, upper-floor sash windows that get smaller toward the top, a round-headed door with a
 * fanlight, open pediment and granite platform with three steps, basement area enclosed by wrought-iron railings,
 * pitched slate roof behind the parapet.
 * Not verified / simplified: the bright door colour set is generic; the rusticated granite ground floor, Ionic door
 * columns and the slate roof are not drawn (flat brick ground floor, flat parapet roof with chimney stacks).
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
      f.rbox(s, a + 0.01, v1 + 0.06, b - 0.01, v1 + 0.066, G, 0.035, c.col('#3c4148'));
    });
  }
  winGrid(c, u0, v0, u1, v1, 2, G + 0.06, 4, 0.1, n * 2, 0.055, 1500, 0.5);
}

/**
 * Reference: Bo-Kaap (Malay Quarter), Signal Hill slope, Cape Town.
 * Verified: Wikipedia (Bo-Kaap): Jan de Waal began building rental houses (huurhuisjes) in 1763, with Cape Dutch and
 * Cape Georgian housing added 1790-1825 and rows of narrow deep houses after emancipation in 1834; houses have a front
 * terrace (voorstoep) with benches; Auwal Mosque (Dorp Street, 1794) was the first mosque, Nurul Islam followed in
 * 1844; streets are cobbled. The article says the bright colours are often attributed to freedom after emancipation but
 * flags that as unsupported and says the bright-colour tradition seems to date from the late 20th century.
 * Not verified / simplified: flat parapet roofs, the colour set, and the minaret (a generic white tower with a green
 * dome; the page does not say whether the Auwal Mosque has a minaret); the parked cars are filler.
 */
function buildBoKaap(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, c.col('#bfa98a'));
  const { u0, u1, v0, v1 } = rowBox(hu, hv, 0.46, 0.15);
  const n = Math.max(3, Math.round((u1 - u0) / 0.23));
  const edges = unitEdges(u0, u1, n);
  const pal = ['#2fa6a0', '#e8668f', '#f1d03a', '#7ccf4a', '#9b5ac8', '#f08a2e', '#4a82d6'];
  const white = c.col('#f6f2e8');
  const stoepCol = c.col('#d9ceb8');
  const mosque = n >= 3 ? n - 1 : -1;
  // Signal Hill sloped plinth step-up along the terrace
  for (let i = 0; i < n; i++) {
    const a = edges[i] + 0.003, b = edges[i + 1] - 0.003;
    const cu = (a + b) / 2, w = b - a;
    const wall = palPick(c, pal, i * 3);
    const stepY = G + (i % 4) * 0.006;
    if (stepY > G) f.rbox(s, a, v0, b, v1 + 0.055, G, stepY - G, c.col('#a89b84'));
    const hh = i === mosque ? 0.21 : [0.18, 0.23, 0.2, 0.24][i % 4];
    f.rbox(s, a, v0, b, v1, stepY, hh, wall, { top: shade(wall, 0.72) });
    // Crisp white Cape-Malay parapet coping + stepped center pediment on alternating houses
    f.rbox(s, a - 0.001, v0 - 0.001, b + 0.001, v1 + 0.002, stepY + hh, 0.016, white);
    if (i !== mosque && i % 2 === 0) {
      f.rbox(s, cu - w * 0.26, v1 - 0.014, cu + w * 0.26, v1 + 0.003, stepY + hh + 0.016, 0.022, wall, { top: white });
      f.rbox(s, cu - w * 0.13, v1 - 0.014, cu + w * 0.13, v1 + 0.003, stepY + hh + 0.038, 0.018, white);
    }
    // Raised front voorstoep with side steps & low balustrade piers
    f.rbox(s, a + 0.006, v1, b - 0.006, v1 + 0.054, stepY, 0.024, stoepCol, { top: shade(stoepCol, 1.05) });
    doorAt(c, cu - w * 0.22, v1, 0, 1, 0, 0.034, stepY + 0.024, 0.07, white, 2, true);
    winRow(c, cu + w * 0.2, v1, 0, 1, -0.03, 0.03, 1, stepY + 0.052, 0.052, 1100 + i, 1, 0.005, i % 2 === 0);
    if (hh > 0.19) winRow(c, cu, v1, 0, 1, -w * 0.3, w * 0.3, 2, stepY + 0.125, 0.05, 1120 + i * 3, 0.5, 0.005, i % 3 !== 1);
    detail(f, () => {
      // Corner quoins, white window frames, and front voorstoep balustrade
      f.rbox(s, a + 0.006, v1 + 0.046, b - 0.006, v1 + 0.054, stepY + 0.024, 0.02, shade(wall, 0.85));
      for (const pu of [a + 0.01, b - 0.01]) f.box(s, pu, stepY + 0.024, v1 + 0.05, 0.012, 0.03, 0.012, white);
      f.face(s, a, (v0 + v1) / 2, -1, 0, -(v1 - v0) * 0.04, (v1 - v0) * 0.04, stepY, stepY + hh, white, 0, 0.002);
      winGrid(c, a, v0, b, v1, 2, stepY + 0.06, hh > 0.19 ? 2 : 1, 0.07, 2, 0.05, 1200 + i * 5, 0.5);
    });
    if (i === mosque) {
      // Auwal Mosque corner pavilion: stepped octagonal drum, taller minaret with balcony & green onion dome
      const mv = (v0 + v1) / 2;
      f.rbox(s, a + 0.015, v0 + 0.02, b - 0.015, v1 - 0.02, stepY + hh + 0.016, 0.032, white);
      f.dome(s, cu - w * 0.14, stepY + hh + 0.048, mv, w * 0.24, c.col('#3c8a5e'), 8, 3, 0.9);
      const mu = cu + w * 0.18;
      f.cyl(s, mu, stepY + hh + 0.016, mv, 0.036, 0.24, white, 8);
      f.cyl(s, mu, stepY + hh + 0.19, mv, 0.046, 0.012, c.col('#2f8a5a'), 8);
      f.cyl(s, mu, stepY + hh + 0.256, mv, 0.046, 0.014, c.col('#2f8a5a'), 8);
      f.dome(s, mu, stepY + hh + 0.27, mv, 0.038, c.col('#2f8a5a'), 8, 3, 1.3);
      f.cyl(c.m, mu, stepY + hh + 0.315, mv, 0.004, 0.055, c.col('#c9a640'), 4);
      if (c.lit > 0 && !c.boarded) lantern(c, mu, stepY + hh + 0.21, mv + 0.038, 0.012);
    }
  }
  // Cobblestone lane pavers, street trees and parked cars
  detail(f, () => {
    for (let k = 0; k < 6; k++) f.rbox(s, u0 + 0.04 + k * ((u1 - u0 - 0.08) / 5), v1 + 0.08, u0 + 0.07 + k * ((u1 - u0 - 0.08) / 5), v1 + 0.11, G, 0.004, c.col('#9e9280'));
  });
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
 * Reference: Rue Mallet-Stevens, Paris 16e (Robert Mallet-Stevens, built from 1927).
 * Verified: Untapped Cities article: a narrow private street of heavy plain volumes in white and grey concrete, windows
 * at different heights, steps up to a small balcony, a recessed porch, yellow used sparingly (window blinds and above
 * the recessed entrance), a black door with a white nameplate, a central tower with decorative glasswork. (Wikipedia
 * page for the street could not be fetched, so the date is from the article's context only.)
 * Not verified / simplified: house count (five on the page; 2 to 3 are drawn), the tower is drawn as a boxy stair
 * tower with a glazed strip, though the article calls the tower round; the stepped massing is a composite, not a
 * copy of any one house.
 */
function buildMalletStevens(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundPad(c, c.col('#8f9298'));
  const white = c.col('#f6f5f0');
  const warm = c.col('#d9a98a');
  const grey = c.col('#a9aeb5');
  const dark = c.col('#3c424b');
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
    f.rbox(s, tu0, v1 - 0.12, tu1, v1 - 0.01, G, h1 + 0.2, shade(white, 0.97), { top: grey });
    f.rbox(g, tu0 + 0.008, v1 - 0.01, tu1 - 0.008, v1 - 0.006, G + 0.02, h1 + 0.17, dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12), { e: c.lit > 0 ? 0.42 : 0 });
    // round-ended balcony slab with a black rail
    f.rbox(s, a + 0.02, v1 - 0.02, a + 0.16, v1 + 0.05, G + h1 - 0.012, 0.012, dark, { top: grey });
    f.cyl(s, a + 0.16, G + h1 - 0.012, v1 + 0.015, 0.035, 0.012, dark, 10, 0.035, grey);
    winRow(c, (a + tu0) / 2, v1 - 0.02, 0, 1, -(tu0 - a) * 0.42, (tu0 - a) * 0.42, 2, G + 0.03, 0.06, 1300 + i * 9, 0.55);
    winRow(c, a + 0.1, v1 - 0.1, 0, 1, -0.05, 0.05, 1, G + h1 + 0.03, 0.06, 1310 + i * 9, 0.7);
    doorAt(c, cu - 0.02, v1 - 0.02, 0, 1, 0, 0.034, G, 0.065, dark);
    detail(f, () => {
      // sparing yellow band over the recessed entrance
      f.face(s, cu - 0.02, v1 - 0.02, 0, 1, -0.024, 0.024, G + 0.07, G + 0.08, c.col('#e2b830'), 0, 0.0045);
      f.face(s, cu, v1 - 0.02, 0, 1, -(b - a) * 0.4, (b - a) * 0.4, G + h1 - 0.02, G + h1 - 0.012, dark, 0, 0.0045);
      lantern(c, a + 0.03, G + 0.1, v1 + 0.0 - 0.008, 0.012);
      winGrid(c, a, v0, b, v1, 2, G + 0.04, 1, 0.1, 3, 0.05, 1330 + i * 7, 0.5);
    });
  }
  // street plane trees
  for (const k of [-1, 1]) tree(c, k * (hu - 0.1), hv - 0.07, 0.32, 32 + k);
}

/**
 * Reference: Kranhaeuser (Crane Houses), Rheinauhafen, Cologne (Alfons Linster and Hadi Teherani / BRT Architekten).
 * Verified: Wikipedia (Kranhaus): construction began 16 October 2006 and the first building was completed in 2008; three
 * buildings about 62 m high shaped as an upside-down L to recall harbour cranes, each about 70 x 34 m, the south
 * and middle ones with 15 office levels and the north one with 18 levels and 133 apartments; world-architects.com
 * describes a 70 m horizontal boom; e-architect.com gives about 60 m and an inverted letter L.
 * Not verified / simplified: facade finish (pale stone with dark panels assumed), the struts under the arm, the floor
 * count (5 or 6 drawn, scaled down from 15-18), and how the arm meets the quay.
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
 * Reference: Katsura Imperial Villa, Kyoto (founded by Prince Toshihito, 17th century).
 * Verified: Wikipedia (Katsura Imperial Villa): the Old, Middle and New Shoin buildings, with the villa plan described
 * as "sprawling and pinwheel-like"; irimoya (hip-and-gable) roofs with kokerabuki (thin wooden shingle) covering;
 * floors raised on posts; a pond dug by 1624 and extended later; teahouses, of which the Shokin-tei has a thatched
 * roof, an unfloored loggia facing the pond and natural oak-log eave supports; shoji screens.
 * Not verified / simplified: the page does not use the word "staggered" (the stepped three-pavilion line is the usual
 * description of the plan but is not confirmed by a fetched source); irimoya roofs are drawn as plain hip roofs; the
 * shingle colour, pavilion sizes and the stone lantern and stepping stones are generic.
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
 * Reference: Villa d'Este, Tivoli (Cardinal Ippolito II d'Este; building began 1560, garden by Pirro Ligorio).
 * Verified: Wikipedia (Villa d'Este): the villa sits at the top of a steep slope with the garden descending below it
 * (visitors in the cardinal's day entered at the bottom and climbed); the 200 m Vialone terrace (1568-69) runs between
 * the villa and the gardens; a double loggia of travertine (1566-77) is attached to the garden facade in the centre of
 * that terrace, its upper level a terrace for the cardinal's apartments; garden laid out on a central axis with cross
 * axes; Oval Fountain 1565-70, Hundred Fountains (nearly 300 spouts in three canals) 1566-77, water organ 1571;
 * cypresses in the Rotonda.
 * Not verified / simplified: the palace colour (ochre assumed), its storey count (three drawn), the number of terraces
 * (three drawn, the real garden has many more), and the fountain positions and layout, which are stylised.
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
  // double travertine loggia attached to the centre of the garden facade; its upper level is the cardinal's terrace
  const trav = c.col('#ddd3b9');
  const archDk = c.col('#47403b');
  f.rbox(s, -0.17, pv1, 0.17, pv1 + 0.05, y0, 0.2, trav, { top: shade(trav, 0.92) });
  for (let tier = 0; tier < 2; tier++) {
    for (let k = 0; k < 3; k++) {
      const au = -0.11 + k * 0.11;
      f.face(s, 0, pv1 + 0.05, 0, 1, au - 0.03, au + 0.03, y0 + 0.015 + tier * 0.1, y0 + 0.085 + tier * 0.1, archDk, 0, 0.004);
    }
  }
  // stepped garden terraces down toward the street, each lower than the last, with a central stair
  const terr = [0.05, 0.036, 0.022];
  const t0 = pv1 + 0.075;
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
 * Reference: Chateau de Chenonceau, Chenonceaux, Loire (Indre-et-Loire).
 * Verified: Wikipedia (Chateau de Chenonceau): chateau built 1514-22 for Thomas Bohier on the foundations of an old
 * mill, extended to span the Cher; the bridge was built 1556-59 (Philibert de l'Orme) and the gallery on it 1570-76
 * (Jean Bullant), dedicated 1577; Bohier kept the 15th-century Marques keep; Bluffton University and Masterclass pages:
 * the keep is a round tower, the chateau is a rectangle with round angle-towers, the gallery is two storeys plus an
 * attic; archiseek: the gallery is 60 m long and 6 m wide.
 * Not verified / simplified: arch count (structurae lists a 7-span bridge, other sources say five; six piers are drawn,
 * so five arches), exact slate and stone colours, the keep is not drawn separately, and the river is a short slab
 * rather than a full-width Cher. The gallery crosses the river (river runs along v, gallery along u).
 */
function buildChenonceau(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6a9a4a'));
  const white = c.col('#efe7d0');
  const slate = c.col('#5d6a7a');
  const y0 = G;
  // gallery: long and narrow (60 x 6 m), carried on piers over the river; the chateau block is wider than the gallery
  const gv0 = -0.07, gv1 = 0.07;
  const gu0 = -hu * 0.2, gu1 = hu - 0.1;
  const npier = 6;
  const pierU = (i: number): number => gu0 + ((gu1 - gu0 - 0.04) * i) / (npier - 1) + 0.02;
  // river flows across the lot (along v), so the gallery bridges it
  f.rbox(g, pierU(0) + 0.018, -hv + 0.03, pierU(npier - 1) - 0.018, hv - 0.03, 0.0, G + 0.004, c.col('#4a86a0'), { top: c.col('#5a96b0') });
  for (let i = 0; i < npier; i++) {
    const pu = pierU(i);
    f.rbox(s, pu - 0.018, gv0, pu + 0.018, gv1, y0, 0.07, white, { top: shade(white, 0.9) });
  }
  f.rbox(s, gu0, gv0, gu1, gv1, y0 + 0.07, 0.16, white, { top: c.col('#9a9486') });
  pitchedRoof(f, gu0, gv0, gu1, gv1, y0 + 0.23, 0.08, slate, { kind: 'gable', ridgeU: true, overhang: 0.016, dormers: 2, lit: c.lit, seed: c.seed });
  for (let l = 0; l < 2; l++) winRow(c, (gu0 + gu1) / 2, gv1, 0, 1, -(gu1 - gu0) * 0.45, (gu1 - gu0) * 0.45, 6, y0 + 0.09 + l * 0.075, 0.045, 1800 + l * 29, 0.5);
  winRow(c, (gu0 + gu1) / 2, gv0, 0, -1, -(gu1 - gu0) * 0.45, (gu1 - gu0) * 0.45, 6, y0 + 0.09, 0.045, 1830, 0.5);
  // main chateau block (a rectangle on the old mill piers) with round angle-towers at its corners
  const mu0 = -hu + 0.1, mu1 = gu0 + 0.02;
  const mv0 = -0.15, mv1 = 0.15;
  f.rbox(s, mu0, mv0, mu1, mv1, y0, 0.24, white);
  pitchedRoof(f, mu0, mv0, mu1, mv1, y0 + 0.24, 0.17, slate, { kind: 'hip', overhang: 0.016, dormers: 1, lit: c.lit, seed: c.seed + 3, trim: shade(white, 0.9) });
  for (let l = 0; l < 3; l++) winRow(c, (mu0 + mu1) / 2, mv1, 0, 1, -(mu1 - mu0) * 0.34, (mu1 - mu0) * 0.34, 2, y0 + 0.03 + l * 0.075, 0.045, 1850 + l * 7, 0.5);
  winGrid(c, mu0, mv0, mu1, mv1, 3, y0 + 0.03, 3, 0.075, 2, 0.045, 1880, 0.5);
  for (const [tu, tv] of [[mu0 + 0.005, mv1 - 0.005], [mu1 - 0.005, mv1 - 0.005], [mu0 + 0.005, mv0 + 0.005], [mu1 - 0.005, mv0 + 0.005]] as const) {
    f.cyl(s, tu, y0, tv, 0.034, 0.27, shade(white, 1.02), 8);
    f.cyl(s, tu, y0 + 0.27, tv, 0.042, 0.1, slate, 8, 0);
  }
  detail(f, () => {
    lantern(c, (mu0 + mu1) / 2, y0 + 0.1, mv1 + 0.012);
    // formal parterre hedges on the lawn beside the chateau
    for (const [pu, pv] of [[-hu * 0.5, hv - 0.2], [-hu * 0.5, -hv + 0.2]] as const) f.rbox(s, pu - 0.1, pv - 0.06, pu + 0.1, pv + 0.06, G, 0.014, c.col('#3f7c35'), { top: c.col('#4f9040') });
  });
  tree(c, hu - 0.09, hv - 0.12, 0.5, 35);
}

/**
 * Reference: Monticello, Charlottesville, Virginia (Thomas Jefferson; begun 1768, remodelled from 1794, finished 1809).
 * Verified: Wikipedia (Monticello): neoclassical with Palladian influence; the main entrance is through the columned
 * portico of the East Front; the octagonal dome sits above the West Front, in place of a second-storey portico; the
 * West Front shows a modest villa with a lower floor set into the hillside; small outlying pavilions north and south;
 * monticello.org house FAQ: mostly red brick with limestone mortar, East Front columns are stone, North and South
 * Terraces built 1801-03, the North Pavilion finished 1808, the dome room is 44 ft 7 in high to the oculus.
 * Not verified / simplified: dome colour (pale grey-green assumed) and the column count and order (four plain columns
 * drawn); the roof balustrade is drawn as small posts; the terrace wings are simple boxes. The street front drawn here
 * is the East Front, so the dome is placed toward the rear.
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
  // octagonal dome on a drum, over the west (garden) front at the back of the house
  const dv = v0 + 0.13;
  f.cyl(s, 0, y0 + 0.266, dv, 0.1, 0.07, shade(brick, 1.03), 8);
  f.cyl(s, 0, y0 + 0.336, dv, 0.108, 0.012, white, 8);
  f.dome(s, 0, y0 + 0.348, dv, 0.095, c.col('#aab6a8'), 8, 4, 0.7);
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
  doorAt(c, 0, v1, 0, 1, 0, 0.04, y0, 0.08, c.col('#453e38'), 2);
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
 * Reference: Ennis House, Los Feliz hillside, Los Angeles (Frank Lloyd Wright, 1923-25).
 * Verified: Wikipedia (Ennis House): permits May 1924, garage wing done December 1924, main house essentially finished
 * August 1925; concrete textile blocks of decomposed site granite, sand, gravel and cement, buff in colour from the
 * site dirt, about 16 x 16 in; a main building and a garage wing separated by an enclosed motor court with a footbridge;
 * about 6,000 sq ft, main living floor upstairs over the entrance hall; large textile-block retaining walls on three
 * sides; offset blocks make the walls look battered and the masses step back like a Mayan temple; roof slabs on 14
 * levels with some ziggurat-like towers; pool terrace on the north side.
 * Not verified / simplified: the batter angle, the textile-block pattern (dark square insets), the number of terrace
 * steps and the garage wing (only on wide lots); the pool terrace is not drawn.
 */
function buildEnnis(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#7ba35a'));
  const block = c.col('#b39b74');
  const blockDk = c.col('#8d7656');
  const y0 = G;
  const u0 = -hu + 0.1, u1 = hu - 0.1;
  // two stepped retaining terraces down to the street
  frustum(f, s, u0, hv - 0.32, u1, hv - 0.06, y0, 0.05, 0.018, shade(block, 0.95));
  frustum(f, s, u0 + 0.06, hv - 0.3, u1 - 0.06, hv - 0.2, y0 + 0.05, 0.05, 0.016, block);
  // main house: battered two-storey block, stepped tower and a flat roof deck
  const mu0 = u0 + 0.05, mu1 = Math.min(u1 - 0.05, mu0 + 0.7);
  const mv0 = -hv + 0.1, mv1 = Math.min(hv - 0.34, mv0 + 0.5);
  frustum(f, s, mu0, mv0, mu1, mv1, y0 + 0.098, 0.2, 0.026, block, c.col('#cdbb97'));
  frustum(f, s, mu0 + 0.1, mv0 + 0.08, mu0 + 0.32, mv1 - 0.1, y0 + 0.298, 0.13, 0.02, shade(block, 1.04), c.col('#cdbb97'));
  frustum(f, s, mu1 - 0.22, mv0 + 0.06, mu1 - 0.06, mv0 + 0.26, y0 + 0.298, 0.06, 0.014, block, c.col('#cdbb97'));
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
    frustum(f, s, gu0 - 0.02, mv0 + 0.1, u1, mv0 + 0.36, y0, 0.12, 0.016, block, c.col('#cdbb97'));
  }
  cypress(c, -hu + 0.09, hv - 0.1, 0.34);
  cypress(c, hu - 0.09, hv - 0.1, 0.34);
}

/**
 * Reference: Villa Tugendhat, Brno (Mies van der Rohe, built 1929-30).
 * Verified: Wikipedia (Villa Tugendhat): three storeys on a slope; the main entrance is from the street on the upper
 * (third) storey, which holds the entrance hall and bedrooms; the main living floor below it is a curtain wall of large
 * windows on the garden side with a terrace, two of the windows lower fully into the floor; a brown-gold onyx wall
 * from the Atlas Mountains divides the living room; reinforced concrete and an iron frame instead of load-bearing
 * walls; service level below. (The official tugendhat site's materials PDF could not be opened.)
 * Not verified / simplified: the cruciform chrome columns (drawn as slim round posts, the page does not mention
 * them); the roof (flat slab assumed); the white walls and the onyx wall are not drawn separately; stair positions.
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
 * Reference: Casa Malaparte (Villa Malaparte), Punta Massullo, Capri (conceived about 1937; Adalberto Libera, with
 * Curzio Malaparte and the stonemason Adolfo Amitrano).
 * Verified: Wikipedia (Casa Malaparte): a "red masonry box" on a cliff 32 m above the sea; "reverse pyramidal stairs
 * leading to the roof patio"; a "freestanding curving white wall of increasing height" on the roof; the original
 * entrance was carved through the outside staircase and moved to the side in 1940; reached by 99 steps from the sea.
 * Not verified / simplified: the stair is drawn flaring wider toward the top (my reading of "reverse pyramidal"; the
 * page does not say which end is wide); house dimensions, floor count and window layout are approximate; the cliff
 * base is a two-step rock block.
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
    const sw = 0.09 + i * 0.015; // reverse pyramid: narrow at the foot, wide at the roof
    f.rbox(s, -sw, v1 + 0.0 - 0.004, sw, v1 + 0.2 - i * 0.022, by + i * 0.03, 0.03, shade(red, 1.05), { top: c.col('#e8cdb0') });
  }
  // curved white wall on the terrace
  const wr = 0.1;
  const wy = by + 0.272;
  for (let i = 0; i < 8; i++) {
    const a0 = Math.PI * 0.1 + (i / 8) * Math.PI * 0.8, a1 = Math.PI * 0.1 + ((i + 1) / 8) * Math.PI * 0.8;
    const p0: [number, number] = [-bl * 0.2 + Math.cos(a0) * wr, v0 + bd * 0.5 + Math.sin(a0) * wr];
    const p1: [number, number] = [-bl * 0.2 + Math.cos(a1) * wr, v0 + bd * 0.5 + Math.sin(a1) * wr];
    // wall height grows along the arc (0.03 up to 0.11)
    const h0 = 0.03 + (i / 8) * 0.08, h1 = 0.03 + ((i + 1) / 8) * 0.08;
    f.quad(s, [p1[0], wy, p1[1]], [p0[0], wy, p0[1]], [p0[0], wy + h0, p0[1]], [p1[0], wy + h1, p1[1]], white);
    f.quad(s, [p1[0], wy + h1, p1[1]], [p0[0], wy + h0, p0[1]], [p0[0] - Math.cos(a0) * 0.008, wy + h0, p0[1] - Math.sin(a0) * 0.008], [p1[0] - Math.cos(a1) * 0.008, wy + h1, p1[1] - Math.sin(a1) * 0.008], white);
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
 * Reference: Villa dall'Ava, Saint-Cloud, Paris (OMA / Rem Koolhaas, 1985-91, completed 1991).
 * Verified: ArchDaily AD Classics: a street-level garage, the main volume and a garden along an east-west axis, rising
 * three storeys to a roof deck; communal spaces are a glass box in the garden; slender steel columns painted black and
 * grey carry the larger apartment over the street side; both apartments cantilever over the garden and are clad in
 * horizontally corrugated aluminium, one plain aluminium and the other red from a copper lacquer; the pool sits on the
 * roof with its water surface just below roof level and no guard rail.
 * Not verified / simplified: the exact stacking of the two apartments and the full-height poured concrete wall (not
 * drawn as a separate wall), the pool outline, and the 1,350 m2 floor area is not scaled to anything.
 */
function buildDallAva(lot: Lot): void {
  const c = mk(lot);
  const { f, s, g, hu, hv } = c;
  groundLawn(c, c.col('#6fa24f'));
  const metal = c.col('#c3c8ce');
  const red = c.col('#b5442f');
  const white = c.col('#f0f0ec');
  const colDk = c.col('#3b3e43');
  const colGr = c.col('#7f858b');
  const y0 = G;
  const bw = Math.min(hu * 2 - 0.2, 0.72);
  const v0 = -0.2, v1 = Math.min(hv - 0.22, 0.2);
  const gl = dayGlassTint(GLASS, WARM_LIT, c.lit > 0, 0.12);
  // transparent ground floor with thin round columns
  f.rbox(g, -bw / 2 + 0.02, v0 + 0.02, bw / 2 - 0.02, v1 - 0.02, y0 + 0.004, 0.11, gl, { e: c.lit > 0 ? 0.34 : 0 });
  for (let i = 0; i < 5; i++) for (const cv of [v0 + 0.01, v1 - 0.01]) f.cyl(c.m, -bw / 2 + 0.03 + i * ((bw - 0.06) / 4), y0, cv, 0.007, 0.13, (i + (cv < 0 ? 0 : 1)) % 2 === 0 ? colDk : colGr, 6);
  // upper levels: corrugated metal box cantilevered toward the street, plus a rear concrete box
  f.rbox(s, -bw / 2, v0, bw / 2, v1 + 0.06, y0 + 0.12, 0.012, white);
  f.rbox(s, -bw / 2 + 0.02, v0 + 0.03, bw / 2 - 0.1, v1 + 0.05, y0 + 0.132, 0.1, metal, { top: c.col('#a9aeb4') });
  f.rbox(s, -bw / 2 + 0.1, v0 + 0.0, bw / 2, v0 + 0.2, y0 + 0.132, 0.13, red, { top: shade(red, 0.9) });
  // roof pool with a bright rim, glowing at night
  const pu0 = -bw / 2 + 0.04, pu1 = bw / 2 - 0.2;
  const py = y0 + 0.234;
  f.rbox(s, pu0 - 0.01, v0 + 0.04, pu1 + 0.01, v1 + 0.04, py, 0.012, white, { top: c.col('#d8d8d2') });
  f.rbox(s, pu0, v0 + 0.05, pu1, v1 + 0.03, py + 0.0125, 0.003, c.boarded ? c.col('#5a676c') : c.col('#4fc4da'), { e: c.lit > 0 ? 2.55 : 0 });
  winRow(c, 0, v1 + 0.05, 0, 1, -bw * 0.3, bw * 0.3, 4, y0 + 0.15, 0.055, 2300, 0.55);
  winRow(c, 0, v1 - 0.02, 0, 1, -bw * 0.4, bw * 0.4, 6, y0 + 0.03, 0.07, 2310, 0.35);
  detail(f, () => {
    // horizontal corrugation ribs on the aluminium box front, kept clear of the window row (0.15 to 0.205)
    const cuM = (-bw / 2 + 0.02 + bw / 2 - 0.1) / 2, hwM = (bw - 0.12) / 2 - 0.01;
    for (const yy of [0.138, 0.144, 0.212, 0.218, 0.224]) f.face(s, cuM, v1 + 0.05, 0, 1, -hwM, hwM, y0 + yy, y0 + yy + 0.003, shade(metal, 0.78), 0, 0.0045);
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
 * Reference: Glasgow tenement (generic Victorian red-sandstone block, not a single named street).
 * Verified: Wikipedia (Tenement): Glasgow tenements are generally three to five storeys, usually no taller than the
 * street is wide, and "virtually all" were built in red or blonde sandstone in the 19th and early 20th centuries.
 * Not verified / simplified: the common stair "close" entry with its lamp, the canted bay windows, the slate hip
 * roof with dormers and the chimney stacks are from general knowledge (no Historic Environment Scotland or National
 * Trust page was fetched, despite what an earlier version of this note claimed); the tile-lined close is not modelled.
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
  doorAt(c, eu, v1, 0, 1, 0, 0.05, G, 0.08, c.col('#453e38'), 2, true);
  f.rbox(s, eu - 0.04, v1, eu + 0.04, v1 + 0.012, G + 0.098, 0.014, trim);
  detail(f, () => {
    lantern(c, eu + 0.055, G + 0.1, v1 + 0.012);
    for (let i = 0; i < 4; i++) chimneyStack(f, u0 + 0.12 + ((u1 - u0 - 0.24) * i) / 3, v0 + 0.14, G + hh + 0.07, 0.1, c.col('#9a4a38'), 0.045);
  });
  tree(c, hu - 0.09, hv - 0.08, 0.36, 44);
}

/**
 * Reference: The Dakota, Central Park West at 72nd Street, New York (Henry J. Hardenbergh, 1880-84).
 * Verified: Wikipedia (The Dakota): nine storeys (most of the building is seven, with two-storey gables and garrets
 * rising to four), 185 ft (56 m); buff brick on the main facades (red on the west elevation), sandstone raised
 * basement with Nova Scotia sandstone trim and terracotta; a largely square plan around a central H-shaped courtyard
 * about 90 ft long; slate roofs with gables at each corner and over the 72nd Street entrance, a hip roof on the
 * central Central Park West section, dormers, turrets, finials, flagpoles; the main entrance is a double-height arch
 * about 16 ft wide and 20 ft tall (a porte-cochere).
 * Not verified / simplified: floors drawn are 5 (7 on large lots), so the proportions are squat; the H-shaped court is
 * drawn as an open court with two short wings projecting in from the sides; the arch is a dark panel on the front.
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
  // H-shaped court: two lower side wings reach into the court from the east and west ranges
  const cw = u1 - u0 - 2 * t, cd = v1 - v0 - 2 * t;
  const st = Math.min(t * 0.5, cw * 0.28);
  const sv = cd * 0.2;
  const vc = (v0 + v1) / 2;
  const shh = hh - 0.07;
  const stubs: Array<[number, number, number, number, number[]]> = [
    [u0 + t - 0.01, vc - sv, u0 + t + st, vc + sv, [0, 2, 1]],
    [u1 - t - st, vc - sv, u1 - t + 0.01, vc + sv, [0, 2, 3]],
  ];
  stubs.forEach(([a, b, d, e, sides], k) => {
    f.rbox(s, a, b, d, e, G + 0.035, shh - 0.035, brick, { top: shade(slate, 0.8) });
    rows4(c, a, b, d, e, G + 0.05, fl - 2, c.seed + 95 + k, { bayW: 0.12, wf: 0.5, sill: trim, sides });
  });
  // outside faces and courtyard faces
  rows4(c, u0, v0, u1, v1, G + 0.05, fl - 1, c.seed, { bayW: 0.1, wf: 0.5, sill: trim });
  rows4(c, u0 + t, v1 - t, u1 - t, v1, G + 0.05, fl - 1, c.seed + 91, { bayW: 0.12, wf: 0.5, sides: [2] });
  rows4(c, u0 + t, v0, u1 - t, v0 + t, G + 0.05, fl - 1, c.seed + 92, { bayW: 0.12, wf: 0.5, sides: [0] });
  rows4(c, u0, v0 + t, u0 + t, v1 - t, G + 0.05, fl - 1, c.seed + 93, { bayW: 0.12, wf: 0.5, sides: [1] });
  rows4(c, u1 - t, v0 + t, u1, v1 - t, G + 0.05, fl - 1, c.seed + 94, { bayW: 0.12, wf: 0.5, sides: [3] });
  // carriage arch at the centre of the front wing, with corner gable turrets
  const au = 0;
  f.rbox(s, au - 0.05, v1, au + 0.05, v1 + 0.006, G + 0.035, 0.1, c.col('#443f3a'));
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
 * Reference: Karl-Marx-Hof, Heiligenstadt, Vienna (Karl Ehn, 1927-30; renovated 1989-92).
 * Verified: Wikipedia (Karl-Marx-Hof): 1,100 m long, 1,382 apartments of 30-60 m2, built on only 18.5% of a
 * 156,000 m2 site with the rest as play areas and gardens, shared laundries, baths, kindergartens, a library and
 * doctors' offices; Ehn was a follower of Otto Wagner.
 * Not verified / simplified: the page says nothing about the facade, so the salmon walls with cream trim, the taller
 * central gate block with three big arches and towers, the red banding and the five floors are from memory; one 3x3
 * lot only holds a short stretch of the 1.1 km block.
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
    f.rbox(s, au - 0.045, v1 + 0.04, au + 0.045, v1 + 0.044, G, 0.2, c.col('#453f3c'));
    f.cyl(s, au, G + 0.2, v1 + 0.04, 0.045, 0.004, c.col('#453f3c'), 8);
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
 * Reference: Edificio Kavanagh, Retiro, Buenos Aires (Gregorio Sanchez, Ernesto Lagos and Luis Maria de la Torre,
 * designed 1934, opened 2 January 1936).
 * Verified: Wikipedia (Kavanagh Building): 120 m and 31 floors, 105 apartments; International Style / rationalism with
 * Art Deco touches; a reinforced-concrete frame; large prismatic volumes with symmetrical setbacks in a ziggurat-like
 * stepping required by a municipal zoning rule, and no external ornament; footprint about 2,400 m2; upper apartments
 * have terrace gardens; billed in 1936 as the tallest reinforced-concrete building in the world.
 * Not verified / simplified: the cream concrete colour, the rounded balcony bands, the tier proportions (four setbacks
 * are drawn) and the lobby door; floors are scaled down to about 14 to 16 and an earlier claim that the stepping
 * "follows the 1916 New York zoning pattern" is dropped, because the page only mentions a municipal rule.
 */
function buildKavanagh(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const conc = c.col('#e4dccb');
  const trim = c.col('#f3efe4');
  const rib = c.col('#c8bfad');
  const garden = c.col('#689a4c');
  const sc = hu > 0.8 ? 1.2 : 1;
  const bu = hu - 0.06, bv = hv - 0.08;
  // Asymmetric Art Deco prow-and-wings massing: broad lower base, stepped side wings, slender tall central spine
  const baseFl = Math.round(3 * sc);
  const baseH = baseFl * FLOOR_H;
  f.rbox(s, -bu, -bv * 0.92, bu, bv * 0.92, G, baseH, conc, { top: shade(trim, 0.82) });
  rows4(c, -bu, -bv * 0.92, bu, bv * 0.92, G + 0.03, baseFl, c.seed, { bayW: 0.09, wf: 0.54, sill: trim });
  f.rbox(s, -bu - 0.01, -bv * 0.92 - 0.01, bu + 0.01, bv * 0.92 + 0.01, G + baseH, 0.014, trim);
  const wingFl = Math.round(4 * sc);
  const wingH = wingFl * FLOOR_H;
  const wu = bu * 0.78, wv = bv * 0.74;
  const wy = G + baseH + 0.014;
  f.rbox(s, -wu, -wv, wu, wv, wy, wingH, conc, { top: shade(trim, 0.84) });
  rows4(c, -wu, -wv, wu, wv, wy + 0.03, wingFl, c.seed + 13, { bayW: 0.09, wf: 0.54, sill: trim });
  f.rbox(s, -wu - 0.01, -wv - 0.01, wu + 0.01, wv + 0.01, wy + wingH, 0.014, trim);
  // Terrace gardens on the lateral setback roofs
  for (const sg of [-1, 1]) {
    f.rbox(s, sg * wu * 0.55 - 0.05, -wv * 0.65, sg * wu * 0.55 + 0.05, wv * 0.65, wy + wingH + 0.014, 0.014, garden);
  }
  // Tall slender central spine + forward prow step-back
  const sy = wy + wingH + 0.014;
  const spFl1 = Math.round(4 * sc), spFl2 = Math.round(3 * sc);
  const su1 = bu * 0.44, sv1 = bv * 0.68;
  f.rbox(s, -su1, -sv1, su1, sv1, sy, spFl1 * FLOOR_H, shade(conc, 1.02), { top: shade(trim, 0.85) });
  rows4(c, -su1, -sv1, su1, sv1, sy + 0.03, spFl1, c.seed + 29, { bayW: 0.085, wf: 0.56, sill: trim });
  f.rbox(s, -su1 - 0.01, -sv1 - 0.01, su1 + 0.01, sv1 + 0.01, sy + spFl1 * FLOOR_H, 0.014, trim);
  const sy2 = sy + spFl1 * FLOOR_H + 0.014;
  const su2 = bu * 0.28, sv2 = bv * 0.48;
  f.rbox(s, -su2, -sv2, su2, sv2, sy2, spFl2 * FLOOR_H, trim, { top: shade(trim, 0.86) });
  rows4(c, -su2, -sv2, su2, sv2, sy2 + 0.03, spFl2, c.seed + 41, { bayW: 0.08, wf: 0.56, sill: rib });
  const y = sy2 + spFl2 * FLOOR_H;
  // Stepped Deco penthouse + mast + steady aviation beacon
  f.rbox(s, -su2 * 0.72, -sv2 * 0.72, su2 * 0.72, sv2 * 0.72, y, 0.05, trim, { top: shade(trim, 0.85) });
  f.rbox(s, -0.04, -0.04, 0.04, 0.04, y + 0.05, 0.045, rib);
  f.cyl(c.m, 0, y + 0.095, 0, 0.005, 0.14, c.col('#8a9098'), 5, 0.002);
  if (c.lit > 0 && !c.boarded) f.box(c.e, 0, y + 0.235, 0, 0.014, 0.014, 0.014, rgb('#ff4a38'), { e: 2.8 });
  doorAt(c, 0, bv * 0.92, 0, 1, 0, 0.06, G, 0.075, c.col('#453e38'), 2, true);
  detail(f, () => {
    for (const du of [-su1 * 0.55, su1 * 0.55]) f.box(s, du, sy, sv1 + 0.006, 0.012, spFl1 * FLOOR_H, 0.012, rib);
    for (const [pu, pv] of [[-bu * 0.88, bv * 0.5], [bu * 0.88, bv * 0.5]]) f.rbox(s, pu - 0.04, pv - 0.08, pu + 0.04, pv + 0.08, wy, 0.016, garden);
    lantern(c, 0.09, G + 0.1, bv * 0.92 + 0.012);
  });
}

/**
 * Reference: Narkomfin Building, Novinsky Boulevard, Moscow (Moisei Ginzburg and Ignaty Milinis; designed 1928, finished
 * 1932).
 * Verified: Wikipedia (Narkomfin Building): the residential block has five inhabited floors and 54 units, raised on
 * pilotis (the ground floor was later infilled with flats), with a penthouse and roof garden; an enclosed bridge joins
 * it to a smaller glazed block of communal facilities (kitchens, creche, laundry, library, gym); colour scheme by
 * Bauhaus student Hinnerk Scheper; renovation finished July 2020.
 * Not verified / simplified: the ribbon-window proportions (the page does not mention them), the actual Scheper
 * colours (white, cream and one orange accent assumed), the exact length, and the rooftop garden layout.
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
 * Reference: Unite d'Habitation (Cite Radieuse), Marseille (Le Corbusier, 1947-52).
 * Verified: Irish Times "vital statistics": 137 m long, 24 m wide, 56 m high, 18 floors, 337 apartments in 23 types,
 * about 1,600 residents, with a nursery school, hotel, shops, offices and a gymnasium; Wikipedia (Unite d'habitation,
 * the general article, which lists 12 storeys in its infobox and so disagrees with the 18 above): pilotis carrying
 * the whole building, two-level apartments with wide "streets in the sky" corridors every third floor, bare
 * board-marked concrete (beton brut), and a roof terrace with sculptural ventilation stacks, a running track, a
 * paddling pool and a children's art school.
 * Not verified / simplified: the coloured loggia side walls (four colours, from memory), the roof gym vault, and the
 * pilotis count (five pairs drawn); only 8 to 10 floors are drawn, so the slab is squatter than the real 2.4:1.
 */
function buildUnite(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundLawn(c, c.col('#76a24e'));
  const conc = c.col('#b5aea0');
  const concDk = c.col('#8f897c');
  const concLt = c.col('#d7d1c4');
  const cols = ['#d9433a', '#e8c030', '#3a68b0', '#3a9a5a'];
  const y0 = G;
  const u0 = -hu + 0.06, u1 = hu - 0.06;
  const v0 = -0.15, v1 = 0.15;
  const lift = 0.11;
  const fl = 8 + (hu > 0.8 ? 2 : 0);
  const fh = FLOOR_H * 0.9;
  const hh = fl * fh;
  const n = Math.max(4, Math.min(8, Math.round((u1 - u0) / 0.12)));
  // Heavy flared sculptural paired pilotis + thick soffit table
  for (let i = 0; i <= 4; i++) {
    const pu = u0 + 0.05 + ((u1 - u0 - 0.1) * i) / 4;
    for (const cv of [v0 + 0.05, v1 - 0.05]) frustum(f, s, pu - 0.032, cv - 0.032, pu + 0.032, cv + 0.032, y0, lift - 0.012, 0.012, concDk);
  }
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, y0 + lift - 0.012, 0.012, concLt);
  f.rbox(s, u0, v0, u1, v1, y0 + lift, hh, conc, { top: concDk });
  for (let sd = 0; sd < 4; sd += 2) {
    windowRows(f, u0, v0, u1, v1, sd, rowYs(y0 + lift + 0.01, fl, fh, 0.02), c.seed + sd, { bays: n, wFrac: 0.58, winH: FLOOR_H * 0.5, lit: c.lit, col: WIN_DAY, sill: concDk });
  }
  windowRows(f, u0, v0, u1, v1, 1, rowYs(y0 + lift + 0.01, fl, fh, 0.02), c.seed + 3, { bays: 2, wFrac: 0.5, winH: FLOOR_H * 0.5, lit: c.lit });
  windowRows(f, u0, v0, u1, v1, 3, rowYs(y0 + lift + 0.01, fl, fh, 0.02), c.seed + 5, { bays: 2, wFrac: 0.5, winH: FLOOR_H * 0.5, lit: c.lit });
  // 3D projecting polychrome brise-soleil loggia fins + mid-height rue interieure belt
  const bwid = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const col = c.col(cols[(i + Math.floor(c.rnd(7) * 4)) % 4]);
    const fu = u0 + (i + 0.14) * bwid;
    for (let l = 0; l < fl; l += 2) {
      f.box(s, fu, y0 + lift + l * fh + 0.01, v1 + 0.008, 0.012, fh * 1.9, 0.018, col);
      f.box(s, fu, y0 + lift + l * fh + 0.01, v0 - 0.008, 0.012, fh * 1.9, 0.018, col);
    }
  }
  const midY = y0 + lift + Math.floor(fl / 2) * fh - 0.006;
  f.rbox(s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, midY, 0.014, concLt);
  // Sculptural Corbusian roof landscape: continuous running-track parapet, barrel-vault gym, twin flared vent stacks & paddling pool
  const ry = y0 + lift + hh;
  parapet(f, u0, v0, u1, v1, ry, 0.022, 0.01, concLt);
  f.barrelU(s, u0 + 0.14, u0 + 0.42, v0 + 0.05, v0 + 0.22, ry, 0.065, c.col('#cfc8b8'), 8, 0, concDk);
  for (const vu of [u1 - 0.16, u1 - 0.34]) {
    f.cyl(s, vu, ry, 0.02, 0.022, 0.05, conc, 8, 0.018);
    f.cyl(s, vu, ry + 0.05, 0.02, 0.018, 0.055, concLt, 8, 0.032, concDk);
  }
  f.rbox(s, u0 + 0.46, v0 + 0.06, u0 + 0.62, v0 + 0.2, ry, 0.014, c.col('#e8d9b0'));
  if (c.lit > 0 && !c.boarded) f.flat(c.e, u0 + 0.47, v0 + 0.07, u0 + 0.61, v0 + 0.19, ry + 0.0155, c.col('#68c8e0'), 2.55);
  else f.flat(s, u0 + 0.47, v0 + 0.07, u0 + 0.61, v0 + 0.19, ry + 0.0155, c.col('#4a8fa8'));
  detail(f, () => {
    doorAt(c, 0, v1, 0, 1, 0, 0.05, y0 + lift, 0.04, c.col('#453e38'));
    lantern(c, u1 - 0.1, y0 + lift - 0.03, v1 - 0.02);
    for (let i = 0; i < 4; i++) f.box(s, u0 + 0.16 + i * 0.07, ry + 0.055, v0 + 0.135, 0.008, 0.016, 0.16, concDk);
  });
  tree(c, hu - 0.1, hv - 0.1, 0.5, 48);
  tree(c, -hu + 0.1, hv - 0.1, 0.5, 49);
}

/**
 * Reference: Barbican Estate, City of London (Chamberlin, Powell and Bon; built 1965-76).
 * Verified: Wikipedia (Barbican Estate): three towers (Cromwell 1973, Lauderdale 1974, Shakespeare 1976) of 42 storeys
 * and 123 m, 14 terrace blocks rising up to seven floors above the podium, a raised podium walkway level, a lake with
 * green squares, exposed concrete; barbicanliving.co.uk: the towers look triangular (strictly polygonal) with
 * triangular projecting balconies of curved form, and three flats per floor, one on each side.
 * Not verified / simplified: barrel-vaulted roofs on the terrace blocks (not confirmed by a fetched source, kept as a
 * stylised cue), the concrete colours, the pointed balcony wedges (drawn straight, not curved), and the arrangement of
 * blocks around the lake. The barbican.org.uk facts page was not opened (permission not granted).
 */
function buildBarbican(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, c.col('#9a968c'));
  const conc = c.col('#9e9a90');
  const concDk = c.col('#7c7870');
  const concLt = c.col('#d4cfc2');
  const towerCol = c.col('#b4b0a4');
  const y0 = G;
  // Build one tall triangular tower on 1x1, or a staggered pair of Brutalist triangle towers on 2x2+ lots
  const specs: Array<{ cu: number; cv: number; R: number; fl: number; rot: number }> = hu > 0.75
    ? [
        { cu: -hu * 0.44, cv: -hv * 0.24, R: Math.min(0.28, hu * 0.36), fl: 14, rot: Math.PI / 2 },
        { cu: hu * 0.4, cv: -hv * 0.3, R: Math.min(0.24, hu * 0.32), fl: 11, rot: -Math.PI / 2 },
      ]
    : [{ cu: -hu * 0.28, cv: -hv * 0.24, R: Math.min(0.27, hu * 0.54, hv * 0.54), fl: 11, rot: Math.PI / 2 }];
  // Raised highwalk podium linking the towers above ground
  const podH = 0.055;
  f.rbox(s, -hu + 0.06, -hv + 0.06, hu - 0.06, 0.04, y0, podH, concDk, { top: concLt });
  specs.forEach(({ cu, cv, R, fl, rot }, ti) => {
    const P3: Array<[number, number]> = [0, 1, 2].map((i) => {
      const a = rot - (i * Math.PI * 2) / 3;
      return [cu + Math.cos(a) * R, cv + Math.sin(a) * R] as [number, number];
    });
    const hh = fl * 0.1;
    ringCW(f, s, P3, y0 + podH, y0 + podH + hh, towerCol);
    f.tri(s, [P3[0][0], y0 + podH + hh, P3[0][1]], [P3[2][0], y0 + podH + hh, P3[2][1]], [P3[1][0], y0 + podH + hh, P3[1][1]], concLt);
    // Iconic twin Barbican penthouse roof crescent fins
    for (const sgn of [-1, 1]) f.rbox(s, cu - R * 0.42, cv + sgn * 0.04 - 0.012, cu + R * 0.42, cv + sgn * 0.04 + 0.012, y0 + podH + hh, 0.05, concLt);
    const bandPts = P3.map((p): [number, number] => [cu + (p[0] - cu) * (R + 0.014) / R, cv + (p[1] - cv) * (R + 0.014) / R]);
    for (let l = 2; l < fl; l += 2) ringCW(f, s, bandPts, y0 + podH + l * 0.1 - 0.004, y0 + podH + l * 0.1 + 0.008, concLt);
    for (let e = 0; e < 3; e++) {
      const a = P3[e], b = P3[(e + 1) % 3];
      for (let l = 0; l < fl; l++) {
        const y = y0 + podH + 0.03 + l * 0.1;
        segWin(c, a, b, 0.2, 0.4, y, y + 0.05, 2800 + ti * 300 + e * 97 + l * 7, 0.004);
        segWin(c, a, b, 0.6, 0.8, y, y + 0.05, 2900 + ti * 300 + e * 97 + l * 7, 0.004);
      }
      detail(f, () => {
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        const nx = -dz / len, nz = dx / len;
        for (let l = 1; l < fl; l += 2) {
          const y = y0 + podH + l * 0.1;
          const t0: [number, number] = [mx - dx * 0.22, mz - dz * 0.22], t1: [number, number] = [mx + dx * 0.22, mz + dz * 0.22];
          const tip: [number, number] = [mx + nx * 0.054, mz + nz * 0.054];
          f.tri(s, [t0[0], y + 0.01, t0[1]], [t1[0], y + 0.01, t1[1]], [tip[0], y + 0.01, tip[1]], concLt);
          f.quad(s, [t0[0], y, t0[1]], [tip[0], y, tip[1]], [tip[0], y + 0.01, tip[1]], [t0[0], y + 0.01, t0[1]], conc);
          f.quad(s, [tip[0], y, tip[1]], [t1[0], y, t1[1]], [t1[0], y + 0.01, t1[1]], [tip[0], y + 0.01, tip[1]], conc);
        }
      });
    }
  });
  // Barrel-vaulted terrace block + Barbican lake & stepped lakeside terrace
  const bu0 = -hu + 0.08, bu1 = Math.min(hu - 0.08, 0.2);
  const bv0 = 0.06, bv1 = Math.min(hv - 0.26, 0.34);
  if (bv1 - bv0 > 0.12 && bu1 - bu0 > 0.16) {
    const tfl = 4;
    f.rbox(s, bu0, bv0, bu1, bv1, y0, tfl * 0.095, conc, { top: concLt });
    rows4(c, bu0, bv0, bu1, bv1, y0 + 0.03, tfl, c.seed + 3, { bayW: 0.1, wf: 0.6, fh: 0.095, sill: concLt, sides: [0, 1] });
    f.barrelU(s, bu0 + 0.01, bu1 - 0.01, bv0 + 0.02, bv1 - 0.02, y0 + tfl * 0.095, 0.048, c.col('#8f8c84'), 8, 0, concLt);
  }
  const lv0 = Math.max(bv1 + 0.04, hv * 0.25), lv1 = hv - 0.06;
  if (lv1 - lv0 > 0.06) {
    f.rbox(c.g, -hu + 0.08, lv0, hu - 0.08, lv1, 0.0, G + 0.003, c.col('#447c94'), { top: c.col('#568ea6') });
    if (c.lit > 0 && !c.boarded) f.cyl(c.e, hu * 0.3, G + 0.004, (lv0 + lv1) / 2, 0.024, 0.003, c.col('#cfe8f0'), 8, 0.024, c.col('#cfe8f0'), 2.6);
  }
  detail(f, () => lantern(c, -hu + 0.1, y0 + podH + 0.03, 0.04));
}

/**
 * Reference: Torre Velasca, Milan (BBPR: Banfi, Belgiojoso, Peressutti, Rogers; built 1956-58).
 * Verified: Wikipedia (Torre Velasca): 26 storeys, reinforced concrete, with the cantilevered upper section carried on
 * exposed diagonal trusses, "mushroom-like" in outline (height quoted as 106 m in the text but 98 m in the infobox);
 * Architectural Record: the facade is plaster over a reinforced-concrete frame, originally pink and later weathered
 * grey, renewed in a pink mineral plaster; a ring of three-storey diagonal struts springs from the 15th floor of the
 * narrower lower volume to carry the wider upper block; the top is a copper-covered mansard roof.
 * Not verified / simplified: the exact pink (dusty pink drawn), the strut count (two per face), the upper-to-lower
 * floor split (four over seven here, real is roughly eight over eighteen), and the roof is drawn as a plain hip roof in
 * copper brown, not a true mansard.
 */
function buildTorreVelasca(lot: Lot): void {
  const c = mk(lot);
  const { f, s, hu, hv } = c;
  groundPad(c, P.paving);
  const wall = c.col('#d6a496'); // rose-mineral plaster
  const strut = c.col('#b88a7c');
  const rib = c.col('#e8c2b4');
  const roofCol = c.col('#7c5642');
  const y0 = G;
  const a = Math.min(hu - 0.15, 0.28), b = Math.min(hv - 0.15, 0.28);
  const fl = 7 + (hu > 0.8 ? 3 : 0);
  const fh = FLOOR_H * 0.95;
  const sh = fl * fh;
  const ov = 0.105;
  // Narrow lower shaft with dense vertical precast piers
  f.rbox(s, -a, -b, a, b, y0, sh - 0.005, wall, { top: shade(wall, 0.8) });
  rows4(c, -a, -b, a, b, y0 + 0.03, fl, c.seed, { fh, bayW: 0.09, wf: 0.5, sill: strut });
  // 3D structural diagonal struts supporting the overhanging mushroom head
  const sy = y0 + sh - 0.26;
  for (const t of [-0.58, 0.58]) {
    emitStrut(f, s, [t * a, sy, b], [t * (a + ov), y0 + sh, b + ov], 0.018, strut);
    emitStrut(f, s, [t * a, sy, -b], [t * (a + ov), y0 + sh, -b - ov], 0.018, shade(strut, 0.88));
    emitStrut(f, s, [a, sy, t * b], [a + ov, y0 + sh, t * (b + ov)], 0.018, shade(strut, 0.94));
    emitStrut(f, s, [-a, sy, t * b], [-a - ov, y0 + sh, t * (b + ov)], 0.018, shade(strut, 0.84));
  }
  // Overhanging upper block with chamfered soffit collar & vertical ribs
  const ufl = 4;
  const uy = y0 + sh;
  f.rbox(s, -a - ov * 0.72, -b - ov * 0.72, a + ov * 0.72, b + ov * 0.72, uy - 0.028, 0.025, shade(strut, 0.9));
  f.rbox(s, -a - ov, -b - ov, a + ov, b + ov, uy, ufl * fh, shade(wall, 1.03), { top: shade(wall, 0.8) });
  rows4(c, -a - ov, -b - ov, a + ov, b + ov, uy + 0.03, ufl, c.seed + 5, { fh, bayW: 0.09, wf: 0.5, sill: strut });
  // Steep stepped mansard roof + corner penthouse chimney shafts + steady aviation beacon
  const ry = uy + ufl * fh;
  f.rbox(s, -a - ov - 0.01, -b - ov - 0.01, a + ov + 0.01, b + ov + 0.01, ry + 0.002, 0.012, rib);
  pitchedRoof(f, -a - ov, -b - ov, a + ov, b + ov, ry + 0.016, 0.11, roofCol, { kind: 'hip', overhang: 0.012, trim: strut });
  const cw = (a + ov) * 0.52, cd = (b + ov) * 0.52;
  f.rbox(s, -cw, -cd, cw, cd, ry + 0.07, 0.08, shade(roofCol, 1.08), { top: rib });
  f.cyl(c.m, 0, ry + 0.15, 0, 0.004, 0.1, c.col('#8a9098'), 4, 0.002);
  if (c.lit > 0 && !c.boarded) f.box(c.e, 0, ry + 0.25, 0, 0.012, 0.012, 0.012, rgb('#ff4a38'), { e: 2.8 });
  doorAt(c, 0, b, 0, 1, 0, 0.06, y0, 0.08, c.col('#453e38'), 2, true);
  detail(f, () => {
    for (const q of [-0.55, 0, 0.55]) {
      f.box(s, q * a, y0, b + 0.006, 0.012, sh, 0.01, rib);
      f.box(s, q * (a + ov), uy, b + ov + 0.006, 0.012, ufl * fh, 0.01, rib);
      f.box(s, a + ov + 0.006, uy, q * (b + ov), 0.01, ufl * fh, 0.012, rib);
    }
    lantern(c, 0.1, y0 + 0.1, b + 0.012);
  });
}

/**
 * Reference: Walden 7, Sant Just Desvern, Barcelona (Ricardo Bofill and Anna Bofill, Taller de Arquitectura; built
 * 1972-75, refurbished 1993-95).
 * Verified: Wikipedia (Walden 7): 18 towers displaced from their base so they curve and touch each other, 16 floors,
 * seven interconnecting courtyards ("vertical labyrinth"), small uniform windows, originally covered in small red
 * ceramic tiles that fell off, most replaced by red paint in 1995 (tiles remain only on the small balconies), interior
 * colours blue, purple and yellow, 446 original flats built from 28 m2 modules.
 * Not verified / simplified: the tower layout (a 2x2 or 3x3 grid of blocks with a courtyard here, not 18 curved
 * towers), the exact red tone, and the painted courtyard panels.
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
 * Reference: Bosco Verticale, Porta Nuova, Milan (Stefano Boeri Architetti; built from 2009, opened October 2014).
 * Verified: Wikipedia (Bosco Verticale): two residential towers (116 m and 84 m in the intro, 110 m and 76 m with 26 and
 * 18 floors in a later section, which the page does not reconcile), reinforced-concrete balconies about 3.3 m deep
 * protruding on all four sides in a staggered, asymmetric pattern, large-format matte gunmetal-grey porcelain stoneware
 * cladding, planted with roughly 730-800 trees plus thousands of shrubs, the two towers joined by an L-shaped base.
 * Not verified / simplified: tree species and the per-floor planting pattern, the L-shaped base (not drawn), the
 * balcony depth ratio and the rooftop planting; tower heights are drawn at about 1.4:1, in line with 26 to 18 floors.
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
    { cu: hu * 0.42, cv: hv * 0.05, a: Math.min(0.17, hu * 0.32), fl: 8 + (hu > 0.8 ? 3 : 0) },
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
