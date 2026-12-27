/**
 * 35 villas & estates ('villa'). Registered via this file's RES_VILLAS_CATALOG array.
 *
 * Builder 9 of the 700-design catalog wave. Eleven Age I looks (pre-industrial materials only: stone, brick, timber,
 * clay tile, thatch, whitewash; no plate glass, no concrete), twelve Age II looks and twelve Age III looks.
 *
 * Invariants (see tools/catalog700/BRIEF.md):
 *   - Merged vertex-colour batches only (`f.b.s / g / m / e`), every vertex inside the lot, y >= 0.
 *   - Footprints use `bu / bv` (the half extents clamped to 0.78) so a 3x3 lot keeps a villa-sized house and grows
 *     its grounds, walls and gardens instead of stretching the walls.
 *   - Powered lots glow through windows, lanterns and water only; boarded lots emit nothing (`lit === 0`).
 *   - Window glow stays in the residential band (windowRows 0.23-0.88); lanterns, pools and accents are 2.5+ (pools 2.6, steady).
 *   - Reserved random salt band: 3400-3449 (`lot.r(3400 + k)`); window seeds come from the tile position.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  arcadeFront,
  balconyRow,
  detail,
  fence,
  flagPole,
  fountain,
  lampPost,
  lawn,
  pad,
  parapet,
  mansard,
  pitchedRoof,
  plinth,
  portico,
  smokePuffs,
  steppedGable,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
} from '../kit.ts';
import { cropBed, flowerPatch, groundPath, groundRect, shrub, stepStones } from '../homeVariants.ts';
import { WARM_LIT, dayGlassTint } from '../world/shared.ts';
import { archFace } from '../heroKit.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, winTrim } from './resTrim.ts';

// ============================================================================
// Shared private helpers (small pieces, never whole buildings)
// ============================================================================

const SALT = 3400;
const Y0 = 0.008;
const LANTERN_GLOW = rgb('#ffd480');
const POOL_WATER = rgb('#38b6d4');
/** Pools and water basins are steady architectural accents (2.5+ band): never blink off with the window schedule. */
const POOL_E = 2.6;
const LEAF = rgb('#57903c');
const HEDGE = rgb('#3f7c35');
const GRAVEL = rgb('#d6cbb4');
const WOOD_DARK = rgb('#6b4a30');
const BLOOM_ROSE = rgb('#e0607a');
const BLOOM_GOLD = rgb('#f2c03c');
const BLOOM_WHITE = rgb('#f6f2e6');

interface C {
  lot: Lot;
  f: Frame;
  hu: number;
  hv: number;
  /** Building envelope half extents (clamped so big lots keep a house-sized villa and gain grounds). */
  bu: number;
  bv: number;
  boarded: boolean;
  /** 0 when boarded or unpowered: every emissive call is gated on it. */
  lit: number;
  on: boolean;
  wc: (c: RGB) => RGB;
  seed: number;
  rr: (k: number) => number;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    bu: Math.min(lot.hu, 0.78),
    bv: Math.min(lot.hv, 0.78),
    boarded,
    lit,
    on: lit > 0,
    wc: (col: RGB) => weatherCol(lot, col),
    seed: lot.tx * prime + lot.ty * 43,
    rr: (k: number) => lot.r(SALT + (k % 50)),
  };
}

function lawnAll(c: C, col: RGB): void {
  lawn(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col), 0);
}

function padAll(c: C, col: RGB): void {
  pad(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col), 0, 0.008);
}

/** Steady architectural lantern (never flickers; dull metal when dark). */
function lantern(c: C, u: number, v: number, y: number): void {
  if (c.on && !c.boarded) c.f.box(c.f.b.e, u, y, v, 0.018, 0.022, 0.018, LANTERN_GLOW, { e: 2.85 });
  else c.f.box(c.f.b.s, u, y, v, 0.018, 0.022, 0.018, rgb('#4d535c'));
}

/** Door slab proud of the front wall at v = vEdge. */
function door(c: C, u: number, vEdge: number, y: number, w: number, h: number, col: RGB): void {
  c.f.rbox(c.f.b.s, u - w / 2, vEdge + 0.005, u + w / 2, vEdge + 0.013, y, h, c.wc(col));
  doorTrimAt(c.f, u, vEdge, 0, 1, y, w, h, c.wc(col), 0.013);
}

/** Water basin with coping; glows steadily (2.5+ accent band, e = 2.6) only when lit & unboarded. */
function basin(c: C, u0: number, v0: number, u1: number, v1: number, y: number, coping: RGB, water: RGB = POOL_WATER): void {
  c.f.rbox(c.f.b.s, u0, v0, u1, v1, y, 0.012, c.wc(coping));
  const inset = Math.min(0.02, (u1 - u0) * 0.14, (v1 - v0) * 0.14);
  if (u1 - u0 > inset * 2.5 && v1 - v0 > inset * 2.5) {
    const litWater = c.on && !c.boarded;
    c.f.rbox(c.f.b.g, u0 + inset, v0 + inset, u1 - inset, v1 - inset, y + 0.014, 0.008, c.wc(water), { e: litWater ? POOL_E : 0 });
  }
}

/** Block of walls + window rows (no roof clutter, no auto door). Returns the Y of the block top. */
function blk(
  c: C,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  wall: RGB,
  trim: RGB,
  roof: RGB,
  k: number,
  extra: Partial<Parameters<typeof windowedBlock>[7]> = {}
): number {
  return windowedBlock(
    c.f,
    u0,
    v0,
    u1,
    v1,
    y,
    floors,
    {
      wall: c.wc(wall),
      trim: c.wc(trim),
      roof: c.wc(roof),
      lit: c.lit,
      boarded: c.boarded,
      parapet: false,
      clutter: false,
      entrance: false,
      cornice: false,
      winH: 0.05,
      ...extra,
    },
    c.seed + k * 17
  );
}

/** Hipped or gabled pitched roof wrapper. Returns the apex Y. */
function roofOn(
  c: C,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  col: RGB,
  kind: 'hip' | 'gable' | 'clipped_gable',
  trim?: RGB,
  o: { ridgeU?: boolean; overhang?: number; gableWall?: RGB; ridgeCap?: boolean; dormers?: number; thickness?: number } = {}
): number {
  return pitchedRoof(c.f, u0, v0, u1, v1, y, h, c.wc(col), {
    kind,
    overhang: o.overhang ?? 0.024,
    trim: trim ? c.wc(trim) : undefined,
    gableWall: o.gableWall ? c.wc(o.gableWall) : undefined,
    ridgeU: o.ridgeU,
    ridgeCap: o.ridgeCap ?? false,
    dormers: o.dormers,
    lit: c.lit,
    seed: c.seed,
    thickness: o.thickness,
  });
}

/** Daytime-reflective glass face on a wall plane (warm only at night via the emissive value). */
function glassFace(
  c: C,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  base: RGB,
  e = 0.55,
  off = 0.0075
): void {
  const on = c.on && !c.boarded;
  const col = dayGlassTint(c.wc(base), WARM_LIT, on, 0.15);
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, col, on ? e : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off);
}

/** Dark arched openings across a wall plane (n arches between tangential offsets t0..t1). */
function archRow(
  c: C,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  n: number,
  y0: number,
  y1: number,
  col: RGB,
  wFrac = 0.52
): void {
  const step = (t1 - t0) / n;
  for (let i = 0; i < n; i++) {
    archFace(c.f, c.f.b.s, cu, cv, nu, nv, t0 + step * (i + 0.5), (step * wFrac) / 2, y0, y1, col, 0, 0.0075, 5);
  }
}

/** Perimeter wall with a front gate gap (gap 0 = closed). Caps are a lighter, wider coping. */
function yardWall(c: C, h: number, th: number, col: RGB, cap: RGB, gap: number): void {
  const f = c.f;
  const wcol = c.wc(col), ccol = c.wc(cap);
  const u0 = -c.hu + 0.032, u1 = c.hu - 0.032, v0 = -c.hv + 0.032, v1 = c.hv - 0.032;
  const seg = (a0: number, b0: number, a1: number, b1: number): void => {
    if (a1 - a0 < 0.006 || b1 - b0 < 0.006) return;
    f.rbox(f.b.s, a0, b0, a1, b1, Y0, h, wcol);
    f.rbox(f.b.s, a0 - 0.004, b0 - 0.004, a1 + 0.004, b1 + 0.004, Y0 + h, 0.008, ccol);
  };
  seg(u0, v0, u0 + th, v1);
  seg(u1 - th, v0, u1, v1);
  seg(u0 + th, v0, u1 - th, v0 + th);
  if (gap > 0) {
    seg(u0 + th, v1 - th, -gap / 2, v1);
    seg(gap / 2, v1 - th, u1 - th, v1);
  } else seg(u0 + th, v1 - th, u1 - th, v1);
}

/** Pair of gate piers (with caps) flanking a gate opening of width `gap` at v. */
function gatePiers(c: C, u: number, v: number, gap: number, h: number, col: RGB, cap: RGB, ball = false): void {
  const f = c.f;
  for (const s of [-1, 1]) {
    const pu = u + s * (gap / 2 + 0.02);
    f.rbox(f.b.s, pu - 0.02, v - 0.02, pu + 0.02, v + 0.02, Y0, h, c.wc(col));
    f.rbox(f.b.s, pu - 0.026, v - 0.026, pu + 0.026, v + 0.026, Y0 + h, 0.012, c.wc(cap));
    if (ball) f.dome(f.b.s, pu, Y0 + h + 0.012, v, 0.018, c.wc(cap), 6, 2, 1);
  }
}

/** Row of columns along u at depth v (cylinders, capitals, a flat entablature slab on top). Returns top Y. */
function colonnade(c: C, u0: number, u1: number, v: number, y: number, h: number, n: number, r: number, col: RGB, beam = true): number {
  const f = c.f;
  const cc = c.wc(col);
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1);
    f.cyl(f.b.s, u, y, v, r, h, cc, 8);
    f.box(f.b.s, u, y + h - 0.006, v, r * 2.7, 0.01, r * 2.7, shade(cc, 1.05));
  }
  if (beam) f.rbox(f.b.s, u0 - r * 1.8, v - r * 1.8, u1 + r * 1.8, v + r * 1.8, y + h + 0.004, 0.018, shade(cc, 0.97));
  return y + h + 0.022;
}

/** Same as colonnade but along v at fixed u. */
function colonnadeV(c: C, v0: number, v1: number, u: number, y: number, h: number, n: number, r: number, col: RGB): number {
  const f = c.f;
  const cc = c.wc(col);
  for (let i = 0; i < n; i++) {
    const v = n === 1 ? (v0 + v1) / 2 : v0 + ((v1 - v0) * i) / (n - 1);
    f.cyl(f.b.s, u, y, v, r, h, cc, 8);
    f.box(f.b.s, u, y + h - 0.006, v, r * 2.7, 0.01, r * 2.7, shade(cc, 1.05));
  }
  f.rbox(f.b.s, u - r * 1.8, v0 - r * 1.8, u + r * 1.8, v1 + r * 1.8, y + h + 0.004, 0.018, shade(cc, 0.97));
  return y + h + 0.022;
}

function tint(u: number, v: number): number {
  const x = Math.sin(u * 12.9898 + v * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const TREE_SPOTS = new WeakMap<Frame, [number, number, number][]>();

/** Crowns never overlap each other (overlapping crowns share slanted facet planes and z-fight), so a tree that would touch an earlier one is skipped. */
function tree(c: C, u: number, v: number, s: number, conifer = false): void {
  const r = (conifer ? 0.125 : 0.145) * s + 0.03;
  const cu = Math.max(-c.hu + r, Math.min(c.hu - r, u + (tint(v * 3.1, u * 1.7) - 0.5) * 0.02));
  const cv = Math.max(-c.hv + r, Math.min(c.hv - r, v + (tint(u * 2.3, v * 4.1) - 0.5) * 0.02));
  const spots = TREE_SPOTS.get(c.f) ?? [];
  TREE_SPOTS.set(c.f, spots);
  for (const [pu, pv, pr] of spots) if (Math.hypot(cu - pu, cv - pv) < (r + pr) * 0.92) return;
  spots.push([cu, cv, r]);
  c.f.tree(cu, cv, s, tint(u, v), conifer, Y0);
}

/** A row of trees along v at fixed u, or along u at fixed v. */
function treeRowV(c: C, u: number, v0: number, v1: number, n: number, s: number, conifer = false): void {
  for (let i = 0; i < n; i++) tree(c, u, n === 1 ? (v0 + v1) / 2 : v0 + ((v1 - v0) * i) / (n - 1), s, conifer);
}
function treeRowU(c: C, v: number, u0: number, u1: number, n: number, s: number, conifer = false): void {
  for (let i = 0; i < n; i++) tree(c, n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1), v, s, conifer);
}

/** Palm: slim trunk plus a flattened frond crown (kept in the core so it survives the far LOD). */
function palm(c: C, u0: number, v0: number, h: number): void {
  const f = c.f;
  const u = Math.max(-c.hu + 0.1, Math.min(c.hu - 0.1, u0));
  const v = Math.max(-c.hv + 0.1, Math.min(c.hv - 0.1, v0));
  f.cyl(f.b.s, u, Y0, v, 0.009, h, c.wc(rgb('#8a6a48')), 5, 0.006);
  f.dome(f.b.s, u, Y0 + h - 0.008, v, 0.07, c.wc(rgb('#4c9a46')), 7, 2, 0.34);
  f.dome(f.b.s, u, Y0 + h + 0.004, v, 0.04, c.wc(rgb('#63ad54')), 6, 2, 0.5);
}

/** Near-only low boxwood hedge rectangle ring (or single bed). */
function hedge(c: C, u0: number, v0: number, u1: number, v1: number, h = 0.024, th = 0.02, y = Y0, col: RGB = HEDGE): void {
  const f = c.f;
  const hc = c.wc(col);
  f.rbox(f.b.s, u0, v0, u1, v0 + th, y, h, hc);
  f.rbox(f.b.s, u0, v1 - th, u1, v1, y, h, hc);
  f.rbox(f.b.s, u0, v0 + th, u0 + th, v1 - th, y, h, hc);
  f.rbox(f.b.s, u1 - th, v0 + th, u1, v1 - th, y, h, hc);
}

/** Cypress (conifer) pair or single spire. */
function cypress(c: C, u: number, v: number, s = 0.6): void {
  tree(c, u, v, s, true);
}

/** Flat circular-ish patch (octagon) used for round patios, threshing floors and ponds. */
function disc(c: C, u: number, v: number, r: number, y: number, col: RGB, bat: 's' | 'g' = 's', e = 0): void {
  c.f.cyl(c.f.b[bat], u, y, v, r, 0.006, col, 12, r, col, e);
}

/** Crenellation merlons along the four edges of a rectangle (near-only). */
function merlons(c: C, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, step = 0.05, h = 0.016): void {
  const cc = c.wc(col);
  detail(c.f, () => {
    const nU = Math.max(2, Math.floor((u1 - u0) / step));
    const nV = Math.max(2, Math.floor((v1 - v0) / step));
    for (let i = 0; i < nU; i++) {
      if (i % 2) continue;
      const u = u0 + 0.014 + ((u1 - u0 - 0.028) * i) / (nU - 1);
      c.f.box(c.f.b.s, u, y, v1 - 0.01, 0.022, h, 0.014, cc);
      c.f.box(c.f.b.s, u, y, v0 + 0.01, 0.022, h, 0.014, cc);
    }
    for (let i = 1; i < nV - 1; i++) {
      if (i % 2) continue;
      const v = v0 + 0.014 + ((v1 - v0 - 0.028) * i) / (nV - 1);
      c.f.box(c.f.b.s, u0 + 0.01, y, v, 0.014, h, 0.022, cc);
      c.f.box(c.f.b.s, u1 - 0.01, y, v, 0.014, h, 0.022, cc);
    }
  });
}

/** Round tower with conical (or domed) roof; returns the apex Y. Windows glow when powered. */
function roundTower(
  c: C,
  u: number,
  v: number,
  y: number,
  r: number,
  floors: number,
  wall: RGB,
  roof: RGB,
  k: number,
  cone = true
): number {
  const f = c.f;
  const h = floors * FLOOR_H;
  f.cyl(f.b.s, u, y, v, r, h, c.wc(wall), 10, r, shade(c.wc(wall), 0.92));
  for (let fl = 0; fl < floors; fl++) {
    const ya = y + fl * FLOOR_H + FLOOR_H * 0.3, yb = ya + FLOOR_H * 0.46;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4 + fl * 0.5;
      const nu = Math.cos(a), nv = Math.sin(a);
      const isLit = c.on && !c.boarded && tint(c.seed + k + i, fl) < 0.62;
      const col = dayGlassTint(rgb('#4a5a6a'), WARM_LIT, isLit, 0.15);
      f.face(f.b.g, u + nu * (r + 0.001), v + nv * (r + 0.001), nu, nv, -r * 0.2, r * 0.2, ya, yb, col, isLit ? 0.62 : 0, 0.003);
    }
  }
  f.cyl(f.b.s, u, y + h, v, r * 1.1, 0.014, shade(c.wc(wall), 1.1), 10, r * 1.1, shade(c.wc(wall), 1.12));
  const ry = y + h + 0.014;
  if (cone) {
    const ch = r * 2.6;
    f.cyl(f.b.s, u, ry, v, r * 1.12, ch, c.wc(roof), 10, 0);
    return ry + ch;
  }
  f.dome(f.b.s, u, ry, v, r * 1.05, c.wc(roof), 10, 4, 1);
  return ry + r * 1.05;
}

/** Flat decorative moon / porthole disc on a wall plane facing (nu, nv). */
function discFace(c: C, cu: number, cv: number, nu: number, nv: number, tc: number, r: number, yc: number, col: RGB, bat: 's' | 'g' = 's', e = 0): void {
  const tu = nv, tv = -nu;
  const bu = cu + nu * 0.0075, bv = cv + nv * 0.0075;
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const p = (a: number): [number, number, number] => [bu + tu * (tc + Math.cos(a) * r), yc + Math.sin(a) * r, bv + tv * (tc + Math.cos(a) * r)];
    c.f.tri(c.f.b[bat], [bu + tu * tc, yc, bv + tv * tc], p(a0), p(a1), col, e);
  }
}

/** Monopitch (shed) roof wedge over a rect, rising along v (to +v when highAtMax). Returns the top Y. */
function shedRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number, rise: number, highAtMax: boolean, roof: RGB, wall: RGB, ov = 0.02): number {
  const f = c.f;
  const s = f.b.s;
  const rc = c.wc(roof), wl = c.wc(wall);
  const yh = y + rise;
  const eu0 = u0 - ov, eu1 = u1 + ov;
  if (highAtMax) {
    f.quad(s, [eu1, y, v0 - ov], [eu0, y, v0 - ov], [eu0, yh + 0.008, v1 + ov * 0.4], [eu1, yh + 0.008, v1 + ov * 0.4], rc);
    f.quad(s, [u0, y, v1], [u1, y, v1], [u1, yh, v1], [u0, yh, v1], wl);
    f.tri(s, [u1, y, v1], [u1, y, v0], [u1, yh, v1], shade(wl, 0.9));
    f.tri(s, [u0, y, v0], [u0, y, v1], [u0, yh, v1], shade(wl, 0.86));
  } else {
    f.quad(s, [eu0, y, v1 + ov], [eu1, y, v1 + ov], [eu1, yh + 0.008, v0 - ov * 0.4], [eu0, yh + 0.008, v0 - ov * 0.4], rc);
    f.quad(s, [u1, y, v0], [u0, y, v0], [u0, yh, v0], [u1, yh, v0], wl);
    f.tri(s, [u1, y, v1], [u1, y, v0], [u1, yh, v0], shade(wl, 0.9));
    f.tri(s, [u0, y, v0], [u0, y, v1], [u0, yh, v0], shade(wl, 0.86));
  }
  return yh + 0.008;
}

/** Tall brick / stone chimney shaft with a corbelled cap, clay pot, and optional smoke when powered. */
function chimney(c: C, u: number, v: number, y: number, h: number, col: RGB, w = 0.04, smoke = false): void {
  const f = c.f;
  const cc = c.wc(col);
  f.box(f.b.s, u, y, v, w, h, w, cc, { top: shade(cc, 0.85) });
  f.box(f.b.s, u, y + h, v, w + 0.012, 0.012, w + 0.012, shade(cc, 1.12));
  detail(f, () => {
    f.cyl(f.b.s, u, y + h + 0.012, v, w * 0.24, 0.018, c.wc(rgb('#b86042')), 6);
    if (smoke && c.on && !c.boarded) smokePuffs(f, u, y + h + 0.032, v, 0.016, 3, rgb('#cfcdc8'), 6, 3);
  });
}

/** Near-only stone entry stoop with steps and slim rail posts clear of the wall plane. */
function villaStoop(c: C, u: number, vEdge: number, y = Y0, w = 0.088, col: RGB = rgb('#e6decb')): void {
  const f = c.f, sc = c.wc(col), rail = c.wc(rgb('#4f5862'));
  detail(f, () => {
    f.rbox(f.b.s, u - w / 2, vEdge + 0.006, u + w / 2, vEdge + 0.026, y, 0.01, sc, { top: shade(sc, 1.08) });
    f.rbox(f.b.s, u - w / 2, vEdge + 0.026, u + w / 2, vEdge + 0.046, y, 0.005, shade(sc, 0.94), { top: sc });
    for (const sgn of [-1, 1]) f.box(f.b.m, u + sgn * (w / 2 - 0.004), y + 0.005, vEdge + 0.034, 0.005, 0.024, 0.005, rail);
  });
}

/** Near-only hedged front garden strip (skipped when boarded). */
function villaHedge(c: C, u0: number, u1: number, v: number, d = 0.022): void {
  if (c.boarded || u1 - u0 < 0.06) return;
  const f = c.f;
  detail(f, () => {
    f.rbox(f.b.s, u0, v - d / 2, u1, v + d / 2, Y0, 0.022, c.wc(HEDGE), { top: c.wc(LEAF) });
    const n = Math.max(2, Math.floor((u1 - u0) / 0.09));
    for (let i = 0; i < n; i++) {
      const pu = u0 + ((i + 0.5) / n) * (u1 - u0);
      f.dome(f.b.s, pu, Y0 + 0.02, v, 0.013, c.wc(i % 2 ? LEAF : HEDGE), 5, 2, 0.9);
    }
  });
}

/** Near-only slim pergola on posts (height <= 0.045 to keep far LOD crown budget). */
function villaPergola(c: C, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, h = 0.036): void {
  const f = c.f, cc = c.wc(col);
  detail(f, () => {
    for (const pu of [u0 + 0.006, u1 - 0.006]) {
      for (const pv of [v0 + 0.006, v1 - 0.006]) f.box(f.b.m, pu, y, pv, 0.006, h, 0.006, c.wc(rgb('#4f5862')));
    }
    const n = Math.max(3, Math.round((u1 - u0) / 0.045));
    for (let i = 0; i < n; i++) {
      const pu = u0 + (i / (n - 1)) * (u1 - u0);
      f.rbox(f.b.s, pu - 0.004, v0, pu + 0.004, v1, y + h, 0.005, cc);
    }
  });
}

// ============================================================================
// AGE I (11): pre-industrial materials, minEra 1
// ============================================================================

/**
 * 1. Granada carmen: whitewashed house with a mirador tower, arcaded gallery and a walled garden with a tiled water
 * channel. Reference: Carmen de los Martires and Carmen Rodriguez-Acosta, Granada (proportions not checked on plan).
 */
function buildMoorishCarmen(lot: Lot): void {
  const c = mk(lot, 3407);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6e9a50'));
  const white = rgb('#f3eee2'), trim = rgb('#e2d2b0'), tile = rgb('#c0623f'), blue = rgb('#3d70b0');
  yardWall(c, 0.05, 0.016, white, trim, 0.17);
  gatePiers(c, 0, hv - 0.05, 0.17, 0.07, white, trim);
  // main house and mirador tower at the back
  const u0 = -bu * 0.8, u1 = bu * 0.22, v0 = -bv * 0.82, v1 = -bv * 0.26;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, white, trim, tile, 1);
  roofOn(c, u0, v0, u1, v1, top + 0.004, 0.05, tile, 'hip', rgb('#a8502f'));
  const tu0 = bu * 0.3, tu1 = bu * 0.72, tv0 = -bv * 0.86, tv1 = -bv * 0.44;
  const tTop = blk(c, tu0, tv0, tu1, tv1, Y0, 3, white, trim, tile, 2);
  archRow(c, (tu0 + tu1) / 2, tv1, 0, 1, -(tu1 - tu0) * 0.34, (tu1 - tu0) * 0.34, 2, tTop - FLOOR_H * 0.78, tTop - 0.012, rgb('#4c3c30'), 0.7);
  roofOn(c, tu0, tv0, tu1, tv1, tTop + 0.004, 0.07, tile, 'hip', rgb('#a8502f'));
  // arcaded gallery along the garden face
  arcadeFront(f, u0 + 0.05, u1 - 0.05, v1, Y0 + 0.004, 0.074, 0.07, 5, wc(white), wc(tile));
  door(c, 0, v1 + 0.07, Y0 + 0.004, 0.05, 0.07, rgb('#5a3a22'));
  lantern(c, u1 - 0.1, v1 + 0.066, Y0 + 0.07);
  // tiled water channel with a bubbling end basin
  const pu = bu * 0.1;
  basin(c, -pu, -bv * 0.1, pu, bv * 0.62, Y0, blue);
  basin(c, -pu * 2.2, bv * 0.62, pu * 2.2, bv * 0.62 + pu * 2.4, Y0, blue);
  groundRect(f, -pu * 3, -bv * 0.2, -pu * 1.4, bv * 0.7, wc(rgb('#d9b98a')), 2);
  groundRect(f, pu * 1.4, -bv * 0.2, pu * 3, bv * 0.7, wc(rgb('#d9b98a')), 2);
  for (const sg of [-1, 1]) {
    cypress(c, sg * bu * 0.52, -bv * 0.12, 0.62);
    cypress(c, sg * bu * 0.52, bv * 0.4, 0.5);
    tree(c, sg * bu * 0.28, bv * 0.74, 0.42);
    flowerPatch(f, sg * bu * 0.3, bv * 0.28, 0.05, sg > 0 ? BLOOM_ROSE : BLOOM_GOLD, LEAF);
  }
  detail(f, () => {
    for (const sg of [-1, 1]) shrub(f, sg * bu * 0.4, bv * 0.5, 0.03, wc(HEDGE));
    stepStones(f, 0, bv * 0.9, 0, hv - 0.07, 3, wc(rgb('#cbbf9f')), 0.026);
  });
}

/**
 * 2. Mughal char-bagh estate: sandstone baradari pavilion with chhatris and a white marble dome in a four-part garden
 * of water channels. Reference: Humayun's Tomb gardens and the Shalimar Bagh pavilions (garden layout simplified).
 */
function buildMughalGardenPavilion(lot: Lot): void {
  const c = mk(lot, 3413);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#74a050'));
  const red = rgb('#b9573e'), marble = rgb('#f4efe2'), trim = rgb('#e8dfc8');
  yardWall(c, 0.06, 0.018, red, marble, 0.14);
  gatePiers(c, 0, hv - 0.05, 0.14, 0.1, red, marble);
  // raised sandstone plinth with a central baradari pavilion
  const pu = bu * 0.6, pv0 = -bv * 0.74, pv1 = -bv * 0.1;
  plinth(f, -pu, pv0, pu, pv1, Y0, 0.036, wc(shade(red, 0.9)), 0.012);
  const y1 = Y0 + 0.04;
  const bx = pu * 0.62;
  const top = blk(c, -bx, pv0 + 0.06, bx, pv1 - 0.04, y1, 2, red, marble, marble, 3, { cornice: true, corniceOut: 0.014 });
  const vf = pv1 - 0.04;
  archRow(c, 0, vf, 0, 1, -bx * 0.8, bx * 0.8, 3, y1 + 0.03, y1 + FLOOR_H * 0.95, rgb('#573c2e'), 0.6);
  f.rbox(f.b.s, -bx - 0.012, pv0 + 0.048, bx + 0.012, vf + 0.012, top - 0.01, 0.016, wc(marble));
  const drumR = Math.min(bx * 0.5, 0.15);
  f.cyl(f.b.s, 0, top, (pv0 + vf) / 2, drumR, 0.045, wc(marble), 8, drumR, wc(trim));
  f.dome(f.b.s, 0, top + 0.045, (pv0 + vf) / 2, drumR * 1.02, wc(marble), 12, 5, 1.0);
  f.cyl(f.b.m, 0, top + 0.045 + drumR, (pv0 + vf) / 2, 0.006, 0.04, wc(rgb('#d7b14a')), 4, 0.002);
  // four corner chhatris (little columned domes)
  for (const su of [-1, 1]) {
    for (const sv of [pv0 + 0.1, vf - 0.05]) {
      const cu = su * (bx - 0.05);
      for (const du of [-0.02, 0.02]) for (const dv of [-0.02, 0.02]) f.cyl(f.b.s, cu + du, top, sv + dv, 0.005, 0.034, wc(marble), 4);
      f.dome(f.b.s, cu, top + 0.034, sv, 0.036, wc(marble), 8, 3, 0.9);
    }
  }
  // char-bagh: cross of lit water channels, quadrant lawns, cypress at the crossing
  const ch = 0.022;
  basin(c, -ch, pv1 + 0.02, ch, hv - 0.12, Y0, trim);
  basin(c, -bu * 0.78, bv * 0.3 - ch, bu * 0.78, bv * 0.3 + ch, Y0, trim);
  basin(c, -bu * 0.1, bv * 0.3 - bv * 0.1, bu * 0.1, bv * 0.3 + bv * 0.1, Y0 + 0.002, trim);
  for (const sg of [-1, 1]) {
    cypress(c, sg * bu * 0.5, bv * 0.08, 0.5);
    cypress(c, sg * bu * 0.5, bv * 0.56, 0.5);
    flowerPatch(f, sg * bu * 0.3, bv * 0.1, 0.05, sg > 0 ? BLOOM_ROSE : BLOOM_GOLD, LEAF);
    flowerPatch(f, sg * bu * 0.3, bv * 0.56, 0.05, sg > 0 ? BLOOM_GOLD : BLOOM_ROSE, LEAF);
  }
  merlons(c, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, Y0 + 0.06, marble, 0.06, 0.014);
  lantern(c, -bx + 0.01, vf + 0.02, y1 + 0.06);
  lantern(c, bx - 0.01, vf + 0.02, y1 + 0.06);
  villaStoop(c, 0, pv1, Y0, 0.09, marble);
  detail(f, () => {
    for (const sg of [-1, 1]) lampPost(f, sg * bu * 0.14, hv - 0.1, Y0, 0.075, c.on && !c.boarded);
  });
}

/**
 * 3. Norman manor: stone hall with a square keep, a forebuilding stair and a timber palisade bailey.
 * Reference: Norman stone halls such as Boothby Pagnell and Oakham Castle hall (generic; no single plan copied).
 */
function buildNormanManorKeep(lot: Lot): void {
  const c = mk(lot, 3419);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6b8f4a'));
  // warm sandstone and a brown stone-slate roof so the keep reads as honey-coloured masonry, not a grey block
  const stone = rgb('#cdb68a'), dress = rgb('#ece0bd'), slate = rgb('#7a5a46');
  // stone curtain wall with a gate gap flanked by two dressed piers
  yardWall(c, 0.075, 0.022, shade(stone, 0.96), dress, 0.16);
  gatePiers(c, 0, hv - 0.042, 0.18, 0.115, stone, dress);
  merlons(c, -hu + 0.032, -hv + 0.032, hu - 0.032, hv - 0.032, Y0 + 0.075 + 0.008, dress, 0.06, 0.016);
  // hall block (two storeys) with steep stone-slate gable
  const hu0 = -bu * 0.72, hu1 = bu * 0.2, hv0 = -bv * 0.7, hv1 = -bv * 0.08;
  const top = blk(c, hu0, hv0, hu1, hv1, Y0, 2, stone, dress, slate, 4, { wFrac: 0.4, winH: 0.052, cornice: false });
  roofOn(c, hu0, hv0, hu1, hv1, top + 0.004, 0.1, slate, 'gable', dress, { ridgeU: true, overhang: 0.018, gableWall: stone });
  // square keep, two storeys taller than the hall, crenellated
  const ku0 = bu * 0.24, ku1 = bu * 0.74, kv0 = -bv * 0.76, kv1 = -bv * 0.26;
  const kTop = blk(c, ku0, kv0, ku1, kv1, Y0, 4, stone, dress, stone, 5, { wFrac: 0.32, winH: 0.046 });
  parapet(f, ku0 - 0.008, kv0 - 0.008, ku1 + 0.008, kv1 + 0.008, kTop + 0.002, 0.03, 0.016, wc(dress));
  merlons(c, ku0 - 0.008, kv0 - 0.008, ku1 + 0.008, kv1 + 0.008, kTop + 0.032, dress, 0.052, 0.018);
  f.rbox(f.b.s, ku0 + 0.03, kv0 + 0.03, ku1 - 0.03, kv1 - 0.03, kTop + 0.002, 0.02, wc(shade(slate, 0.9)));
  flagPole(f, (ku0 + ku1) / 2, (kv0 + kv1) / 2, kTop + 0.02, 0.1, wc(rgb('#b8452f')));
  // forebuilding stair and door
  const sx = hu1 - 0.1;
  f.rbox(f.b.s, sx - 0.05, hv1, sx + 0.05, hv1 + 0.11, Y0, 0.06, wc(shade(stone, 0.92)));
  for (let i = 0; i < 4; i++) f.rbox(f.b.s, sx - 0.05, hv1 + 0.11 + i * 0.016, sx + 0.05, hv1 + 0.127 + i * 0.016, Y0, 0.06 - i * 0.014, wc(shade(stone, 0.88 + i * 0.02)));
  door(c, sx, hv1 + 0.0, Y0 + 0.062, 0.04, 0.05, rgb('#573c2b'));
  lantern(c, sx + 0.065, hv1 + 0.04, Y0 + 0.07);
  detail(f, () => {
    stepStones(f, 0, hv - 0.06, 0, hv1 + 0.18, 4, wc(rgb('#a79b84')), 0.03);
    f.rbox(f.b.s, -bu * 0.7, bv * 0.3, -bu * 0.45, bv * 0.5, Y0, 0.03, wc(rgb('#8a7458')));
    tree(c, -bu * 0.8, bv * 0.64, 0.55);
    tree(c, bu * 0.82, bv * 0.5, 0.6);
  });
}

/**
 * 4. Tuscan fattoria: stone farmhouse with a colombaia dovecote tower, a barn with open hay arches, cypress drive,
 * olive grove and vine rows. Reference: Chianti and Val d'Orcia farmsteads (generic).
 */
function buildTuscanFattoria(lot: Lot): void {
  const c = mk(lot, 3421);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#8aa65a'));
  const stone = rgb('#d6b27a'), trim = rgb('#efe0bc'), tile = rgb('#b9603f');
  // farmhouse
  const u0 = -bu * 0.66, u1 = bu * 0.12, v0 = -bv * 0.74, v1 = -bv * 0.1;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, stone, trim, tile, 6, { wFrac: 0.42 });
  roofOn(c, u0, v0, u1, v1, top + 0.004, 0.07, tile, 'gable', trim, { ridgeU: true, overhang: 0.03, gableWall: stone });
  // colombaia dovecote tower rising from the middle
  const cu = (u0 + u1) / 2 + 0.02, cv = (v0 + v1) / 2;
  const tTop = blk(c, cu - 0.07, cv - 0.07, cu + 0.07, cv + 0.07, top + 0.06, 1, stone, trim, tile, 7, { winH: 0.03, wFrac: 0.3, bands: false });
  for (let i = 0; i < 3; i++) f.box(f.b.s, cu - 0.03 + i * 0.03, top + 0.12, cv + 0.073, 0.014, 0.014, 0.004, wc(rgb('#4c3c30')));
  roofOn(c, cu - 0.07, cv - 0.07, cu + 0.07, cv + 0.07, tTop + 0.004, 0.06, tile, 'hip', trim, { overhang: 0.018 });
  door(c, u0 + 0.16, v1, Y0 + 0.004, 0.05, 0.07, rgb('#5a3a22'));
  lantern(c, u0 + 0.22, v1 + 0.016, Y0 + 0.07);
  // barn wing with open hay arches
  const bu0 = bu * 0.2, bu1 = bu * 0.76, bv0 = -bv * 0.6, bv1 = -bv * 0.1;
  const bTop = blk(c, bu0, bv0, bu1, bv1, Y0, 1, shade(stone, 0.94), trim, tile, 8, { winH: 0.03, wFrac: 0.3, entrance: false });
  roofOn(c, bu0, bv0, bu1, bv1, bTop + 0.004, 0.06, tile, 'gable', trim, { ridgeU: false, overhang: 0.028, gableWall: stone });
  archRow(c, (bu0 + bu1) / 2, bv1, 0, 1, -(bu1 - bu0) * 0.38, (bu1 - bu0) * 0.38, 2, Y0 + 0.03, Y0 + 0.1, rgb('#4a3626'), 0.7);
  // aia threshing floor and cypress avenue
  disc(c, bu * 0.5, bv * 0.2, 0.1, Y0, c.wc(rgb('#d9c79a')));
  padDrive(c, 0, bv * 0.02, hv - 0.03, 0.07);
  for (let i = 0; i < 5; i++) {
    const v = bv * 0.12 + (i / 4) * (hv - 0.2 - bv * 0.12);
    cypress(c, -0.12, v, 0.62);
    cypress(c, 0.12, v, 0.62);
  }
  // vines behind and olive grove at the side
  cropBed(f, -bu * 0.9, bv * 0.08, -bu * 0.3, bv * 0.2, wc(rgb('#7a5a38')), wc(rgb('#6a8a3a')), 3, Y0);
  cropBed(f, -hu + 0.06, bv * 0.3, -0.2, bv * 0.3 + 0.12, wc(rgb('#7a5a38')), wc(rgb('#7e9a44')), 4, Y0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) tree(c, bu * 0.34 + i * bu * 0.22, bv * 0.5 + j * bv * 0.3, 0.38);
  detail(f, () => {
    hedge(c, bu * 0.3, bv * 0.1, bu * 0.7, bv * 0.1 + 0.03, 0.02, 0.018, Y0, rgb('#6d8a3c'));
  });
}

/** Gravel drive strip along v centred at u (shared by several estates). */
function padDrive(c: C, u: number, v0: number, v1: number, w: number, col: RGB = GRAVEL): void {
  pad(c.f, u - w / 2, v0, u + w / 2, v1, c.wc(col), Y0, 0.006);
}

/**
 * 5. Persian garden pavilion: turquoise-domed brick pavilion with a tall iwan portal and a talar porch of slim columns
 * over a long pool, framed by cypress rows. Reference: Chehel Sotoun, Isfahan and the Fin Garden, Kashan (simplified).
 */
function buildPersianGardenPavilion(lot: Lot): void {
  const c = mk(lot, 3427);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7da557'));
  const brick = rgb('#c69a6a'), tile = rgb('#2fa3b0'), trim = rgb('#efe6cf'), wood = rgb('#a8794a');
  yardWall(c, 0.05, 0.016, brick, trim, 0.14);
  gatePiers(c, 0, hv - 0.05, 0.14, 0.08, brick, trim);
  // brick pavilion with central iwan and wings
  const u0 = -bu * 0.74, u1 = bu * 0.74, v0 = -bv * 0.8, v1 = -bv * 0.28;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, brick, trim, brick, 9, { wFrac: 0.36, cornice: true, corniceOut: 0.012 });
  const iw = bu * 0.26;
  f.rbox(f.b.s, -iw, v1, iw, v1 + 0.016, Y0, FLOOR_H * 2 + 0.028, wc(shade(brick, 1.06)));
  archFace(f, f.b.s, 0, v1 + 0.016, 0, 1, 0, iw * 0.78, Y0 + 0.01, Y0 + FLOOR_H * 2 + 0.02, wc(tile), 0, 0.004, 7);
  archFace(f, f.b.s, 0, v1 + 0.016, 0, 1, 0, iw * 0.5, Y0 + 0.02, Y0 + FLOOR_H * 1.6, wc(rgb('#21405a')), 0, 0.008, 7);
  // turquoise ribbed dome on a drum above the iwan
  const dm = Math.min(0.15, bu * 0.3);
  f.cyl(f.b.s, 0, top, (v0 + v1) / 2, dm, 0.05, wc(brick), 12, dm, wc(trim));
  f.dome(f.b.s, 0, top + 0.05, (v0 + v1) / 2, dm * 1.04, wc(tile), 14, 5, 1.12);
  f.cyl(f.b.m, 0, top + 0.05 + dm * 1.16, (v0 + v1) / 2, 0.006, 0.05, wc(rgb('#d7b14a')), 4, 0.002);
  for (const sg of [-1, 1]) f.dome(f.b.s, sg * bu * 0.52, top, (v0 + v1) / 2, 0.05, wc(tile), 8, 3, 0.9);
  // talar porch of slim timber columns with a flat roof
  const pv = v1 + 0.15;
  colonnade(c, -bu * 0.44, bu * 0.44, pv, Y0, FLOOR_H * 1.5, 6, 0.007, wood);
  f.rbox(f.b.s, -bu * 0.46, v1 + 0.004, bu * 0.46, pv + 0.012, Y0 + FLOOR_H * 1.5 + 0.024, 0.012, wc(shade(wood, 0.9)), { top: wc(shade(brick, 1.0)) });
  door(c, -bu * 0.6, v1, Y0 + 0.004, 0.044, 0.07, rgb('#4d6a8a'));
  lantern(c, bu * 0.6, v1 + 0.02, Y0 + 0.07);
  // long pool, cypress rows, rose beds
  basin(c, -bu * 0.16, pv + 0.04, bu * 0.16, hv - 0.14, Y0, trim, rgb('#2fb0c8'));
  for (const sg of [-1, 1]) {
    treeRowV(c, sg * bu * 0.46, pv + 0.04, hv - 0.16, 3, 0.52, true);
    flowerPatch(f, sg * bu * 0.28, pv + 0.1, 0.05, BLOOM_ROSE, LEAF);
    flowerPatch(f, sg * bu * 0.28, hv - 0.2, 0.05, BLOOM_WHITE, LEAF);
  }
  detail(f, () => {
    stepStones(f, 0, pv + 0.02, 0, pv + 0.02, 1, wc(trim), 0.02);
    for (const sg of [-1, 1]) lampPost(f, sg * bu * 0.22, hv - 0.1, Y0, 0.07, c.on);
  });
}

/**
 * 6. Chinese scholar's garden courtyard estate: whitewashed walls under grey tile, a moon gate, courtyard halls, a
 * pavilion over a pond with a zigzag bridge and a rockery. Reference: Suzhou scholar gardens, e.g. the Humble
 * Administrator's Garden and the Master of the Nets Garden (layout generic).
 */
function buildChineseScholarEstate(lot: Lot): void {
  const c = mk(lot, 3433);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7da25a'));
  const white = rgb('#f6f2e8'), grey = rgb('#8a939b'), wood = rgb('#b4724e'), stone = rgb('#b4b6ad');
  yardWall(c, 0.07, 0.014, white, rgb('#a9b0b5'), 0.0);
  // moon gate in the front wall
  discFace(c, 0, hv - 0.032, 0, 1, 0, 0.034, Y0 + 0.036, rgb('#3c424a'));
  // front hall and rear two-storey hall with upswept grey-tile roofs
  const fu0 = -bu * 0.6, fu1 = bu * 0.6, fv0 = bv * 0.28, fv1 = bv * 0.62;
  const ftop = blk(c, fu0, fv0, fu1, fv1, Y0, 1, white, wood, grey, 10, { wFrac: 0.5, entrance: false });
  eaveRoof(c, fu0, fv0, fu1, fv1, ftop + 0.004, 0.06, grey, 'gable');
  const ru0 = -bu * 0.56, ru1 = bu * 0.56, rv0 = -bv * 0.82, rv1 = -bv * 0.34;
  const rtop = blk(c, ru0, rv0, ru1, rv1, Y0, 2, white, wood, grey, 11, { wFrac: 0.5 });
  eaveRoof(c, ru0, rv0, ru1, rv1, rtop + 0.004, 0.075, grey, 'gable');
  balconyRow(f, ru0 + 0.06, ru1 - 0.06, rv1, Y0 + FLOOR_H + 0.03, 0.026, wc(wood), wc(wood), false);
  door(c, 0, fv1, Y0 + 0.004, 0.05, 0.065, rgb('#a0422f'));
  // pond with zigzag bridge and a four-post pavilion
  const pu0 = bu * 0.0, pu1 = bu * 0.72, pv0 = -bv * 0.24, pv1 = bv * 0.18;
  f.rbox(f.b.s, pu0 - 0.012, pv0 - 0.012, pu1 + 0.012, pv1 + 0.012, Y0, 0.012, wc(stone));
  f.rbox(f.b.g, pu0, pv0, pu1, pv1, Y0 + 0.014, 0.006, wc(rgb('#4f9db0')));
  for (let i = 0; i < 4; i++) {
    const a = pu0 + 0.03 + (i * (pu1 - pu0 - 0.06)) / 4;
    const b = a + (pu1 - pu0 - 0.06) / 4;
    const zv = i % 2 ? pv0 + (pv1 - pv0) * 0.62 : pv0 + (pv1 - pv0) * 0.36;
    f.rbox(f.b.s, a, zv - 0.012, b, zv + 0.012, Y0 + 0.02 + 0.002 * i, 0.008, wc(shade(stone, 1.06)));
  }
  const kx = bu * 0.5, kz = pv0 + 0.0;
  for (const du of [-0.034, 0.034]) for (const dv of [-0.034, 0.034]) f.cyl(f.b.s, kx + du, Y0, kz + dv - 0.12, 0.006, 0.07, wc(wood), 6);
  eaveRoof(c, kx - 0.05, kz - 0.17, kx + 0.05, kz - 0.07, Y0 + 0.074, 0.045, grey, 'hip');
  // rockery and bamboo
  f.dome(f.b.s, -bu * 0.62, Y0, bv * 0.02, 0.06, wc(rgb('#98998f')), 6, 3, 1.5);
  f.dome(f.b.s, -bu * 0.5, Y0, -bv * 0.1, 0.045, wc(shade(stone, 0.92)), 6, 3, 1.7);
  f.dome(f.b.s, -bu * 0.7, Y0, -bv * 0.12, 0.035, wc(shade(stone, 1.08)), 6, 3, 1.3);
  for (let i = 0; i < 4; i++) tree(c, -bu * 0.82 + i * 0.05, -bv * 0.04 + (i % 2) * 0.05, 0.36, true);
  // red lanterns
  if (c.on && !c.boarded) for (const u of [-0.12, 0.12]) f.box(f.b.e, u, Y0 + 0.06, fv1 + 0.02, 0.016, 0.026, 0.016, rgb('#e0382c'), { e: 2.8 });
  else for (const u of [-0.12, 0.12]) f.box(f.b.s, u, Y0 + 0.06, fv1 + 0.02, 0.016, 0.026, 0.016, rgb('#7a3a34'));
  groundPath(f, 0, fv1 + 0.02, 0, hv - 0.05, 0.05, wc(rgb('#b9b4a6')));
  villaStoop(c, 0, fv1, Y0, 0.08, stone);
  villaHedge(c, -bu * 0.6, -0.1, hv - 0.07);
  villaHedge(c, 0.1, bu * 0.6, hv - 0.07);
  void hu;
}

/** Upswept East Asian roof: a wide shallow skirt plus a steeper upper roof with small corner flicks. */
function eaveRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, kind: 'hip' | 'gable'): void {
  const f = c.f;
  const o = 0.028;
  pitchedRoof(f, u0, v0, u1, v1, y, h * 0.62, c.wc(col), { kind, overhang: o + 0.014, ridgeCap: false, trim: c.wc(shade(col, 1.18)), ridgeU: u1 - u0 >= v1 - v0 });
  // curled eave tips at the four corners (core: they sharpen the roof outline)
  for (const su of [u0 - o - 0.014, u1 + o + 0.014]) {
    for (const sv of [v0 - o - 0.014, v1 + o + 0.014]) {
      f.box(f.b.s, su, y + 0.006, sv, 0.016, 0.02, 0.016, c.wc(shade(col, 1.2)));
    }
  }
  const ridgeY = y + h * 0.62 + 0.012;
  if (kind === 'gable') {
    const rU0 = u0 + (u1 - u0) * 0.06, rU1 = u1 - (u1 - u0) * 0.06;
    const vm = (v0 + v1) / 2;
    if (u1 - u0 >= v1 - v0) {
      f.rbox(f.b.s, rU0, vm - 0.012, rU1, vm + 0.012, ridgeY - 0.004, 0.022 + h * 0.2, c.wc(shade(col, 0.92)));
      for (const su of [rU0, rU1]) f.box(f.b.s, su, ridgeY, vm, 0.02, 0.03 + h * 0.2, 0.02, c.wc(shade(col, 1.14)));
    } else {
      const um = (u0 + u1) / 2;
      f.rbox(f.b.s, um - 0.012, v0 + (v1 - v0) * 0.06, um + 0.012, v1 - (v1 - v0) * 0.06, ridgeY - 0.004, 0.022 + h * 0.2, c.wc(shade(col, 0.92)));
    }
  } else {
    f.box(f.b.s, (u0 + u1) / 2, ridgeY - 0.004, (v0 + v1) / 2, 0.02, 0.05 + h * 0.2, 0.02, c.wc(shade(col, 1.1)));
  }
}

/**
 * 7. Javanese joglo estate: open pendopo pavilion under a three-tier joglo roof of teak and clay tile, a closed
 * dalem house behind it, a paduraksa gate and a fish pond. Reference: Yogyakarta and Surakarta kraton-style joglo
 * houses (tier proportions approximated).
 */
function buildJavaneseJogloEstate(lot: Lot): void {
  const c = mk(lot, 3439);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6f9a4a'));
  const teak = rgb('#9a6a42'), clay = rgb('#b0603c'), wall = rgb('#efe6d0'), stone = rgb('#b9b2a2');
  // pendopo on a low stone floor
  const pu = bu * 0.5, pv0 = -bv * 0.18, pv1 = bv * 0.52;
  plinth(f, -pu, pv0, pu, pv1, Y0, 0.024, wc(stone), 0.014);
  const yb = Y0 + 0.028;
  for (const su of [-1, 1]) for (let i = 0; i < 3; i++) {
    const v = pv0 + 0.04 + ((pv1 - pv0 - 0.08) * i) / 2;
    f.cyl(f.b.s, su * (pu - 0.03), yb, v, 0.009, FLOOR_H * 1.25, wc(teak), 6);
  }
  for (const du of [-0.05, 0.05]) for (const dv of [-0.05, 0.05]) f.cyl(f.b.s, du, yb, (pv0 + pv1) / 2 + dv, 0.014, FLOOR_H * 1.55, wc(shade(teak, 0.86)), 6);
  const ry = yb + FLOOR_H * 1.25;
  tierRoof(c, -pu - 0.02, pv0 - 0.02, pu + 0.02, pv1 + 0.02, ry, [0.05, 0.075, 0.07], clay);
  // closed dalem house behind with a smaller joglo roof
  const du0 = -bu * 0.44, du1 = bu * 0.44, dv0 = -bv * 0.8, dv1 = -bv * 0.34;
  const dTop = blk(c, du0, dv0, du1, dv1, Y0, 1, wall, teak, clay, 12, { wFrac: 0.38, bands: false });
  tierRoof(c, du0 - 0.01, dv0 - 0.01, du1 + 0.01, dv1 + 0.01, dTop + 0.002, [0.04, 0.06, 0.05], clay);
  door(c, 0, dv1, Y0 + 0.004, 0.05, 0.065, teak);
  lantern(c, bu * 0.3, dv1 + 0.02, Y0 + 0.07);
  // warm carved-screen openings either side of the dalem door (glass panes that glow at night)
  for (const sg of [-1, 1]) glassFace(c, 0, dv1, 0, 1, sg * bu * 0.2 - 0.05, sg * bu * 0.2 + 0.05, Y0 + 0.04, Y0 + 0.095, rgb('#c89a5a'), 0.6);
  // open pendopo back screen and a row of hanging lanterns under the front eave
  glassFace(c, 0, pv0 + 0.02, 0, 1, -pu + 0.045, pu - 0.045, yb + 0.012, yb + FLOOR_H * 1.05, rgb('#c08a52'), 0.55);
  for (let i = 0; i < 5; i++) lantern(c, -pu * 0.7 + (i * pu * 1.4) / 4, pv1 - 0.004, ry - 0.04);
  f.rbox(f.b.s, -0.05, dv1 + 0.01, 0.05, pv0, Y0, 0.012, wc(stone));
  // paduraksa gate, pond, frangipani and rice plot
  gatePiers(c, 0, hv - 0.06, 0.1, 0.1, stone, shade(stone, 1.1));
  f.rbox(f.b.s, -0.06, hv - 0.075, 0.06, hv - 0.045, Y0 + 0.095, 0.028, wc(shade(stone, 0.96)));
  basin(c, bu * 0.58, bv * 0.5, bu * 0.88, bv * 0.82, Y0, stone, rgb('#4a9a8c'));
  cropBed(f, -bu * 0.92, bv * 0.3, -bu * 0.58, bv * 0.84, wc(rgb('#5a6a3a')), wc(rgb('#8cc04a')), 5, Y0);
  tree(c, -bu * 0.5, bv * 0.2, 0.5);
  tree(c, bu * 0.7, -bv * 0.1, 0.55);
  for (const sg of [-1, 1]) palm(c, sg * bu * 0.74, -bv * 0.56, 0.2);
  detail(f, () => {
    flowerPatch(f, bu * 0.52, bv * 0.9, 0.05, BLOOM_WHITE, LEAF);
    lampPost(f, -0.09, hv - 0.1, Y0, 0.07, c.on);
  });
  void hu;
}

/** Stepped joglo roof: wide shallow skirt, steeper middle tier, small pyramidal crown. Returns apex Y. */
function tierRoof(c: C, u0: number, v0: number, u1: number, v1: number, y: number, hs: number[], col: RGB): number {
  const f = c.f;
  let yy = y;
  let a0 = u0, b0 = v0, a1 = u1, b1 = v1;
  const cc = c.wc(col);
  for (let i = 0; i < hs.length; i++) {
    const w = a1 - a0, d = b1 - b0;
    f.hip(f.b.s, (a0 + a1) / 2, yy, (b0 + b1) / 2, w, d, hs[i], i % 2 ? shade(cc, 1.07) : cc);
    yy += hs[i] * 0.86;
    const k = i === 0 ? 0.52 : 0.55;
    const cu = (a0 + a1) / 2, cv = (b0 + b1) / 2;
    a0 = cu - (w * k) / 2; a1 = cu + (w * k) / 2;
    b0 = cv - (d * k) / 2; b1 = cv + (d * k) / 2;
  }
  f.cyl(f.b.m, (a0 + a1) / 2, yy + hs[hs.length - 1] * 0.2, (b0 + b1) / 2, 0.006, 0.04, c.wc(rgb('#cfa84a')), 4, 0.002);
  return yy + hs[hs.length - 1] * 0.2 + 0.04;
}

/**
 * 8. Portuguese quinta: whitewashed manor with granite quoins, an azulejo panel, a baroque double stair, a chapel with a
 * bell gable and terraced vineyards. Reference: Douro and Minho quintas (e.g. Quinta da Aveleda; generic).
 */
function buildPortugueseQuinta(lot: Lot): void {
  const c = mk(lot, 3443);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7a9f55'));
  const white = rgb('#f4f0e6'), granite = rgb('#a9a79f'), tile = rgb('#b4573a'), azulejo = rgb('#3f6fae');
  const u0 = -bu * 0.62, u1 = bu * 0.34, v0 = -bv * 0.76, v1 = -bv * 0.14;
  const top = blk(c, u0, v0, u1, v1, Y0 + 0.03, 2, white, granite, tile, 13, { wFrac: 0.44 });
  plinth(f, u0, v0, u1, v1, Y0, 0.03, wc(granite), 0.008);
  roofOn(c, u0, v0, u1, v1, top + 0.004, 0.075, tile, 'hip', granite, { overhang: 0.026 });
  // granite quoins on the front corners and a blue azulejo panel
  for (const u of [u0 + 0.014, u1 - 0.014]) {
    for (let i = 0; i < 6; i++) f.rbox(f.b.s, u - 0.016, v1, u + 0.016, v1 + 0.008, Y0 + 0.034 + i * 0.03, 0.02, wc(i % 2 ? granite : shade(granite, 1.1)));
  }
  f.rbox(f.b.s, -0.07, v1 + 0.004, 0.07, v1 + 0.0085, Y0 + FLOOR_H + 0.07, 0.04, wc(azulejo));
  // baroque double stair to the piano nobile door
  const sx = (u0 + u1) / 2 - 0.02;
  f.rbox(f.b.s, sx - 0.06, v1 + 0.004, sx + 0.06, v1 + 0.07, Y0, 0.07, wc(shade(white, 0.94)));
  for (const sg of [-1, 1]) for (let i = 0; i < 4; i++) {
    f.rbox(f.b.s, sx + sg * (0.076 + i * 0.016) - 0.008, v1 + 0.004, sx + sg * (0.076 + i * 0.016) + 0.008, v1 + 0.07, Y0, 0.07 - i * 0.017, wc(granite));
  }
  door(c, sx, v1 + 0.07 - 0.07 + 0.0, Y0 + 0.07, 0.042, 0.062, rgb('#3f5a42'));
  lantern(c, sx + 0.05, v1 + 0.03, Y0 + 0.12);
  // chapel with a bell gable
  const cu0 = bu * 0.46, cu1 = bu * 0.8, cv0 = -bv * 0.62, cv1 = -bv * 0.16;
  const cTop = blk(c, cu0, cv0, cu1, cv1, Y0, 1, white, granite, tile, 14, { wFrac: 0.3, bands: false });
  roofOn(c, cu0, cv0, cu1, cv1, cTop + 0.004, 0.05, tile, 'gable', granite, { ridgeU: false, overhang: 0.02, gableWall: white });
  const cm = (cu0 + cu1) / 2;
  f.rbox(f.b.s, cm - 0.034, cv1 - 0.004, cm + 0.034, cv1 + 0.008, cTop + 0.0, 0.1, wc(white), { top: wc(granite) });
  archFace(f, f.b.s, cm, cv1 + 0.008, 0, 1, 0, 0.012, cTop + 0.06, cTop + 0.098, wc(rgb('#4c3c30')), 0, 0.0075, 5);
  f.cyl(f.b.s, cm, cTop + 0.1, cv1 + 0.002, 0.004, 0.026, wc(granite), 4);
  // terraced vineyard stepping down to the side
  for (let t = 0; t < 3; t++) {
    const tv0 = bv * (0.1 + t * 0.26), tv1 = tv0 + bv * 0.2;
    f.rbox(f.b.s, -hu + 0.05, tv0, hu * 0.9, tv1, Y0, 0.012 + t * 0.012, wc(shade(rgb('#7a6a50'), 1 - t * 0.04)), { top: wc(rgb('#6f9246')) });
    cropBed(f, -hu + 0.08, tv0 + 0.02, hu * 0.86, tv1 - 0.02, wc(rgb('#6f5638')), wc(rgb('#6d9c3c')), 2, Y0 + 0.012 + t * 0.012 + 0.0);
  }
  tree(c, bu * 0.7, bv * 0.0, 0.55);
  tree(c, -bu * 0.8, -bv * 0.84, 0.5);
  gatePiers(c, bu * 0.2, hv - 0.06, 0.12, 0.08, white, granite, true);
  padDrive(c, bu * 0.2, bv * 0.02, hv - 0.04, 0.06, rgb('#cfc4ac'));
  detail(f, () => {
    for (let i = 0; i <= 4; i++) f.box(f.b.m, sx - 0.05 + (i * 0.1) / 4, Y0 + 0.07, v1 + 0.066, 0.004, 0.024, 0.004, wc(rgb('#4f5862')));
    lampPost(f, bu * 0.1, hv - 0.1, Y0, 0.075, c.on && !c.boarded);
  });
}

/**
 * 9. Korean yangban hanok estate: four tile-roofed halls around a paved courtyard, a raised gate hall, stone footings
 * and a persimmon tree. Reference: Unhyeongung and Namsangol Hanok Village (courtyard plan simplified).
 */
function buildHanokEstate(lot: Lot): void {
  const c = mk(lot, 3449);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7aa05a'));
  const plaster = rgb('#efe9da'), wood = rgb('#7a4f34'), roof = rgb('#6c747c'), stone = rgb('#a9a89f');
  yardWall(c, 0.045, 0.014, rgb('#d9cdb4'), roof, 0.0);
  // courtyard paving
  pad(f, -bu * 0.48, -bv * 0.36, bu * 0.48, bv * 0.42, wc(rgb('#cfc7b4')), Y0, 0.006);
  const hall = (u0: number, v0: number, u1: number, v1: number, k: number, ridgeU: boolean, tall = 1): void => {
    plinth(f, u0, v0, u1, v1, Y0, 0.022, wc(stone), 0.008);
    const t = blk(c, u0, v0, u1, v1, Y0 + 0.024, 1, plaster, wood, roof, k, { wFrac: 0.5, winH: 0.05, bands: false, floorH: FLOOR_H * tall });
    eaveRoof(c, u0, v0, u1, v1, t + 0.004, 0.06, roof, 'gable');
    void ridgeU;
  };
  hall(-bu * 0.74, -bv * 0.86, bu * 0.74, -bv * 0.5, 15, true, 1.05); // anchae (main hall)
  hall(-bu * 0.86, -bv * 0.46, -bu * 0.56, bv * 0.3, 16, false);
  hall(bu * 0.56, -bv * 0.46, bu * 0.86, bv * 0.3, 17, false);
  hall(-bu * 0.74, bv * 0.46, -bu * 0.16, bv * 0.7, 18, true);
  hall(bu * 0.16, bv * 0.46, bu * 0.74, bv * 0.7, 19, true);
  // raised gate hall (soseul daemun) between the two front halls
  f.rbox(f.b.s, -bu * 0.14, bv * 0.5, bu * 0.14, bv * 0.7, Y0, FLOOR_H * 1.0, wc(shade(wood, 0.9)));
  f.rbox(f.b.s, -bu * 0.1, bv * 0.7 - 0.004, bu * 0.1, bv * 0.7 + 0.008, Y0 + 0.01, FLOOR_H * 0.8, wc(rgb('#4c3c30')));
  eaveRoof(c, -bu * 0.18, bv * 0.46, bu * 0.18, bv * 0.74, Y0 + FLOOR_H * 1.0 + 0.004, 0.07, roof, 'gable');
  // courtyard life: persimmon tree, jars, stepping stones and ondol chimney
  tree(c, bu * 0.2, bv * 0.0, 0.46);
  f.dome(f.b.s, bu * 0.2, Y0 + 0.2, bv * 0.0, 0.012, wc(rgb('#f08a2a')), 5, 2, 1);
  for (let i = 0; i < 3; i++) f.cyl(f.b.s, -bu * 0.4 + i * 0.03, Y0, -bv * 0.4, 0.01, 0.022, wc(rgb('#8a6a4a')), 6, 0.007);
  f.rbox(f.b.s, bu * 0.6, -bv * 0.9, bu * 0.66, -bv * 0.84, Y0, 0.11, wc(rgb('#8a7e70')));
  if (c.on) detail(f, () => smokePuffs(f, bu * 0.63, Y0 + 0.14, -bv * 0.87, 0.014, 3, rgb('#d0cdc8'), 6, 3));
  lantern(c, -bu * 0.2, -bv * 0.5 + 0.02, Y0 + 0.06);
  treeRowU(c, hv - 0.14, -hu + 0.14, -bu * 0.4, 2, 0.46);
  treeRowU(c, hv - 0.14, bu * 0.4, hu - 0.14, 2, 0.46);
  void hv;
}

/**
 * 10. Swahili coral-stone house: whitewashed two-storey block with a carved teak door and its frame, a baraza bench
 * along the street, zidaka niches, mangrove-pole beam ends and a courtyard mango. Reference: Lamu and Stone Town
 * (Zanzibar) merchant houses (carving simplified).
 */
function buildSwahiliCoralHouse(lot: Lot): void {
  const c = mk(lot, 3451);
  const { f, hu, hv, bu, bv, wc } = c;
  padAll(c, rgb('#dccdaa'));
  lawn(f, -hu + 0.1, -hv + 0.1, hu - 0.1, -bv * 0.2, wc(rgb('#8fa862')), Y0);
  const coral = rgb('#efe6d2'), trim = rgb('#d9ccb0'), teak = rgb('#6e4426'), thatch = rgb('#b8964f');
  const u0 = -bu * 0.8, u1 = bu * 0.8, v0 = -bv * 0.1, v1 = bv * 0.58;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, coral, trim, coral, 20, { wFrac: 0.3, winH: 0.052, cornice: true, corniceOut: 0.012, bands: true });
  parapet(f, u0, v0, u1, v1, top, 0.026, 0.018, wc(shade(coral, 1.04)));
  // mangrove pole ends poking through the parapet line
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.box(f.b.s, u0 + 0.05 + ((u1 - u0 - 0.1) * i) / 8, top - 0.04, v1 + 0.012, 0.012, 0.012, 0.03, wc(teak));
  });
  // carved teak door with its projecting frame and brass-stud band
  const du = -bu * 0.1;
  f.rbox(f.b.s, du - 0.044, v1 + 0.004, du + 0.044, v1 + 0.02, Y0 + 0.002, 0.092, wc(shade(trim, 1.05)));
  f.rbox(f.b.s, du - 0.03, v1 + 0.02, du + 0.03, v1 + 0.026, Y0 + 0.002, 0.08, wc(teak));
  f.rbox(f.b.s, du - 0.052, v1 + 0.004, du + 0.052, v1 + 0.024, Y0 + 0.094, 0.012, wc(teak));
  lantern(c, du + 0.062, v1 + 0.02, Y0 + 0.07);
  // baraza benches and a Zanzibar balcony
  for (const sg of [-1, 1]) f.rbox(f.b.s, sg > 0 ? du + 0.07 : u0 + 0.02, v1 + 0.004, sg > 0 ? u1 - 0.02 : du - 0.07, v1 + 0.04, Y0, 0.026, wc(trim), { top: wc(shade(trim, 1.05)) });
  balconyRow(f, du - 0.07, du + 0.12, v1, Y0 + FLOOR_H + 0.03, 0.034, wc(teak), wc(teak), true);
  // makuti thatch annex at the back
  const au0 = bu * 0.1, au1 = bu * 0.78, av0 = -bv * 0.72, av1 = -bv * 0.3;
  const aTop = blk(c, au0, av0, au1, av1, Y0, 1, coral, trim, thatch, 21, { wFrac: 0.3, bands: false });
  roofOn(c, au0, av0, au1, av1, aTop + 0.004, 0.07, thatch, 'hip', rgb('#8a6a38'), { overhang: 0.032 });
  tree(c, -bu * 0.4, -bv * 0.5, 0.7);
  tree(c, -bu * 0.78, -bv * 0.62, 0.5);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(f.b.s, u0 + 0.12 + i * 0.1, Y0 + 0.07, v1 + 0.0, 0.026, 0.03, 0.004, wc(shade(trim, 0.8)));
    groundRect(f, -hu + 0.1, v1 + 0.05, hu - 0.1, hv - 0.06, wc(rgb('#d6c8a4')), 1);
  });
}

/**
 * 11. Venetian Gothic palazzetto: pink-and-white diamond brick facade with an ogee-arched loggia, a battlement
 * cornice, a water gate with striped mooring poles on a canal, and flared funnel chimneys. Reference: Ca' d'Oro and Ca'
 * Dario on the Grand Canal (arcade count and pattern simplified; not verified storey by storey).
 */
function buildVenetianPalazzetto(lot: Lot): void {
  const c = mk(lot, 3457);
  const { f, hu, hv, bu, bv, wc } = c;
  padAll(c, rgb('#cfc6b4'));
  // canal along the front with a stone quay
  const qv = hv - 0.2;
  f.rbox(f.b.s, -hu + 0.03, qv, hu - 0.03, qv + 0.024, 0, 0.012, wc(rgb('#bdb5a4')));
  f.rbox(f.b.g, -hu + 0.03, qv + 0.024, hu - 0.03, hv - 0.03, 0, 0.012, wc(rgb('#3f7f94')));
  const pink = rgb('#e8b4a4'), white = rgb('#f2ece0'), stone = rgb('#ded6c4');
  const u0 = -bu * 0.8, u1 = bu * 0.8, v0 = -bv * 0.7, v1 = bv * 0.34;
  const top = blk(c, u0, v0, u1, v1, Y0 + 0.01, 3, pink, white, rgb('#c4745a'), 22, { wFrac: 0.28, winH: 0.05, cornice: true, corniceOut: 0.012, blind: [] });
  // diamond-pattern bands (alternating pink / white courses) and the loggia across the middle storeys
  for (let i = 0; i < 5; i++) f.rbox(f.b.s, u0 - 0.003, v1, u1 + 0.003, v1 + 0.0035, Y0 + 0.03 + i * 0.06, 0.012, wc(i % 2 ? white : shade(pink, 0.9)));
  const lg0 = -bu * 0.36, lg1 = bu * 0.36;
  f.rbox(f.b.s, lg0, v1 + 0.0035, lg1, v1 + 0.05, Y0 + FLOOR_H + 0.02, 0.01, wc(stone));
  f.rbox(f.b.s, lg0, v1 + 0.0035, lg1, v1 + 0.05, Y0 + FLOOR_H * 2 + 0.02, 0.01, wc(stone));
  for (const lv of [Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H * 2 + 0.03]) {
    for (let i = 0; i < 6; i++) {
      const u = lg0 + 0.02 + ((lg1 - lg0 - 0.04) * i) / 5;
      f.cyl(f.b.s, u, lv, v1 + 0.044, 0.005, FLOOR_H - 0.04, wc(white), 6);
    }
    f.rbox(f.b.s, lg0, v1 + 0.036, lg1, v1 + 0.05, lv + FLOOR_H - 0.04, 0.012, wc(white));
  }
  // pointed Gothic openings behind the two loggia colonnades
  for (const ly of [Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H * 2 + 0.03]) {
    for (const t of [-0.2, 0, 0.2]) {
      const hw = 0.032, tcu = t * bu * 1.1;
      f.face(f.b.s, 0, v1, 0, 1, tcu - hw, tcu + hw, ly + 0.004, ly + FLOOR_H - 0.075, wc(rgb('#4a3a34')), 0, 0.0075);
      f.tri(f.b.s, [tcu - hw, ly + FLOOR_H - 0.075, v1 + 0.0075], [tcu + hw, ly + FLOOR_H - 0.075, v1 + 0.0075], [tcu, ly + FLOOR_H - 0.075 + hw * 1.5, v1 + 0.0075], wc(rgb('#4a3a34')));
    }
  }
  // water gate with a pair of striped poles
  archFace(f, f.b.s, 0, v1 + 0.0035, 0, 1, 0, 0.05, Y0 + 0.012, Y0 + 0.092, wc(rgb('#4c3e34')), 0, 0.0075, 6);
  const pole = (u: number, i: number): void => {
    f.cyl(f.b.s, u, 0, qv + 0.07, 0.008, 0.13, wc(i % 2 ? rgb('#2f5f9c') : rgb('#f2f0ea')), 6);
    f.cyl(f.b.s, u, 0.085, qv + 0.07, 0.0105, 0.035, wc(rgb('#d8b040')), 6);
  };
  [-0.16, 0.16].forEach((u, i) => pole(u, i));
  f.rbox(f.b.s, -0.06, v1 + 0.004, 0.06, qv, Y0 - 0.002, 0.018, wc(rgb('#cfc7b4')));
  // flat roof with an altana, funnel chimneys and a crenellated cornice
  parapet(f, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, top + 0.002, 0.026, 0.014, wc(white));
  merlons(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, top + 0.028, white, 0.05, 0.02);
  f.rbox(f.b.s, bu * 0.2, v0 + 0.1, bu * 0.64, v0 + 0.22, top, 0.05, wc(rgb('#9a7a52')), { top: wc(rgb('#8a6a42')) });
  for (const u of [-bu * 0.5, -bu * 0.2, bu * 0.05]) {
    f.cyl(f.b.s, u, top, v0 + 0.1, 0.012, 0.075, wc(rgb('#d8a890')), 8, 0.022, wc(rgb('#d8a890')));
  }
  lantern(c, 0.1, v1 + 0.056, Y0 + 0.11);
  lantern(c, -0.1, v1 + 0.056, Y0 + 0.11);
  hedge(c, -bu * 0.7, -bv * 0.84, -bu * 0.5, -bv * 0.76, 0.02, 0.012);
  detail(f, () => {
    for (let i = 0; i <= 6; i++) f.box(f.b.m, lg0 + ((lg1 - lg0) * i) / 6, Y0 + FLOOR_H + 0.03, v1 + 0.048, 0.004, 0.022, 0.004, wc(rgb('#4f5862')));
    lampPost(f, -bu * 0.45, qv - 0.04, Y0 + 0.008, 0.075, c.on && !c.boarded);
  });
  void hu;
}

// ============================================================================
// AGE II (12): minEra 2-3
// ============================================================================

/** Classical pediment (gable on columns' entablature) with a tympanum face, facing +v at v. */
function pediment(c: C, u0: number, u1: number, v: number, depth: number, y: number, col: RGB, roofCol: RGB): number {
  const f = c.f;
  const ph = Math.min(0.09, (u1 - u0) * 0.2);
  f.gable(f.b.s, (u0 + u1) / 2, y, v - depth / 2, u1 - u0 + 0.02, depth + 0.015, ph, c.wc(roofCol), false, 0.006);
  f.tri(f.b.s, [u0 - 0.006, y, v + 0.014], [u1 + 0.006, y, v + 0.014], [(u0 + u1) / 2, y + ph, v + 0.014], c.wc(shade(col, 0.97)));
  return y + ph;
}

/** Mission-style curvilinear parapet: stacked tiers narrowing to a rounded top, in the wall plane at vEdge. */
function shapedGable(c: C, cu: number, vEdge: number, w: number, y: number, h: number, col: RGB, cap: RGB): number {
  const f = c.f;
  const tiers: Array<[number, number]> = [[1, 0.2], [0.86, 0.18], [0.62, 0.2], [0.42, 0.2], [0.26, 0.22]];
  let yy = y;
  tiers.forEach(([k, hk], i) => {
    f.rbox(f.b.s, cu - (w * k) / 2, vEdge - 0.016, cu + (w * k) / 2, vEdge + 0.004, yy, h * hk, c.wc(i % 2 ? shade(col, 0.97) : col), { top: c.wc(cap) });
    yy += h * hk;
  });
  f.dome(f.b.s, cu, yy, vEdge - 0.006, w * 0.13, c.wc(cap), 8, 3, 0.9);
  return yy + w * 0.12;
}

/**
 * 12. Italianate villa with campanile: cream stucco, low hip roofs on deep eaves, a belvedere tower, an arcaded loggia
 * and a balustraded fountain terrace. Reference: Osborne House, Isle of Wight (massing only; not checked on plan).
 */
function buildItalianateVilla(lot: Lot): void {
  const c = mk(lot, 3461);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6fa04c'));
  const cream = rgb('#eadfc2'), trim = rgb('#f6efdc'), tile = rgb('#c4764f');
  const u0 = -bu * 0.8, u1 = bu * 0.26, v0 = -bv * 0.8, v1 = -bv * 0.22;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, cream, trim, tile, 30, { cornice: true, corniceOut: 0.018, wFrac: 0.4 });
  roofOn(c, u0, v0, u1, v1, top + 0.004, 0.04, tile, 'hip', trim, { overhang: 0.04 });
  const tu0 = bu * 0.34, tu1 = bu * 0.7, tv0 = -bv * 0.7, tv1 = -bv * 0.3;
  const tTop = blk(c, tu0, tv0, tu1, tv1, Y0, 3, cream, trim, tile, 31, { cornice: true, corniceOut: 0.014, wFrac: 0.3 });
  const bel = blk(c, tu0 + 0.02, tv0 + 0.02, tu1 - 0.02, tv1 - 0.02, tTop + 0.003, 1, cream, trim, tile, 32, { winH: 0.02, wFrac: 0.1, bands: false, cornice: false });
  for (const [cu, cv, nu, nv] of [[(tu0 + tu1) / 2, tv1 - 0.02, 0, 1], [tu1 - 0.02, (tv0 + tv1) / 2, 1, 0], [(tu0 + tu1) / 2, tv0 + 0.02, 0, -1], [tu0 + 0.02, (tv0 + tv1) / 2, -1, 0]] as const) {
    archRow(c, cu, cv, nu, nv, -0.06, 0.06, 2, tTop + 0.012, bel - 0.022, rgb('#4c3e34'), 0.6);
  }
  roofOn(c, tu0 + 0.02, tv0 + 0.02, tu1 - 0.02, tv1 - 0.02, bel + 0.004, 0.06, tile, 'hip', trim, { overhang: 0.034 });
  arcadeFront(f, u0 + 0.06, tu0 - 0.04, v1, Y0 + 0.004, 0.074, 0.07, 4, wc(trim), wc(cream));
  door(c, (u0 + u1) / 2 - 0.1, v1 + 0.07, Y0 + 0.004, 0.05, 0.07, rgb('#4a3626'));
  lantern(c, (u0 + u1) / 2 + 0.06, v1 + 0.066, Y0 + 0.07);
  // terrace with balustrade, fountain, parterres
  const ty = bv * 0.36;
  f.rbox(f.b.s, -bu * 0.84, ty, bu * 0.84, ty + 0.014, Y0, 0.05, wc(shade(trim, 0.92)));
  fountain(f, 0, bv * 0.02, 0.07, Y0, c.on, true);
  for (const sg of [-1, 1]) {
    hedge(c, sg > 0 ? bu * 0.2 : -bu * 0.4, -bv * 0.08, sg > 0 ? bu * 0.4 : -bu * 0.2, bv * 0.2, 0.02, 0.014);
    flowerPatch(f, sg * bu * 0.5, bv * 0.1, 0.05, sg > 0 ? BLOOM_ROSE : BLOOM_GOLD, LEAF);
    tree(c, sg * bu * 0.74, bv * 0.62, 0.55);
  }
  detail(f, () => {
    for (let i = 0; i <= 8; i++) f.box(f.b.s, -bu * 0.82 + (i * bu * 1.64) / 8, Y0 + 0.05, ty + 0.007, 0.012, 0.022, 0.012, wc(trim));
    lampPost(f, -0.1, hv - 0.1, Y0, 0.08, c.on);
    lampPost(f, 0.1, hv - 0.1, Y0, 0.08, c.on);
  });
  padDrive(c, 0, bv * 0.4, hv - 0.03, 0.08);
  void hu;
}

/**
 * 13. Gilded Age shingle cottage: stone ground floor under shingled upper floors, cross gables, a conical turret, a
 * wraparound veranda and a porte-cochere. Reference: Newport and Bar Harbor "cottages" (generic).
 */
function buildGildedShingleCottage(lot: Lot): void {
  const c = mk(lot, 3463);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#70a24e'));
  const stone = rgb('#a9a597'), shingle = rgb('#a8825a'), trim = rgb('#f2ecdc'), roof = rgb('#6a6f6a'), brick = rgb('#a3523c');
  const u0 = -bu * 0.62, u1 = bu * 0.46, v0 = -bv * 0.72, v1 = -bv * 0.1;
  const t1 = blk(c, u0, v0, u1, v1, Y0, 1, stone, trim, stone, 33, { bands: false, wFrac: 0.4 });
  const t2 = blk(c, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, t1 + 0.001, 1, shingle, trim, shingle, 34, { bands: false, wFrac: 0.4 });
  roofOn(c, u0, v0, u1, v1, t2 + 0.004, 0.1, roof, 'gable', trim, { ridgeU: true, overhang: 0.03, gableWall: shingle });
  // cross gables front and side
  const gx = bu * 0.16;
  blk(c, gx - 0.1, v1 - 0.03, gx + 0.1, v1 + 0.08, Y0, 1, stone, trim, stone, 35, { bands: false, blind: [2], winH: 0.04 });
  const g2 = blk(c, gx - 0.11, v1 - 0.02, gx + 0.11, v1 + 0.09, t1 + 0.001, 1, shingle, trim, shingle, 36, { bands: false, blind: [2], winH: 0.04 });
  roofOn(c, gx - 0.11, v1 - 0.06, gx + 0.11, v1 + 0.09, g2 + 0.004, 0.07, roof, 'gable', trim, { ridgeU: false, overhang: 0.02, gableWall: shingle });
  // conical turret
  roundTower(c, u0 + 0.02, v1 - 0.02, Y0, 0.075, 3, stone, roof, 37, true);
  // wraparound veranda
  const vy = Y0 + FLOOR_H * 0.95;
  f.rbox(f.b.s, u0 + 0.12, v1 + 0.004, gx - 0.12, v1 + 0.09, Y0, 0.012, wc(rgb('#b79a74')));
  f.rbox(f.b.s, gx + 0.12, v1 + 0.004, u1 + 0.07, v1 + 0.09, Y0, 0.012, wc(rgb('#b79a74')));
  f.rbox(f.b.s, u1 + 0.004, v0 + 0.1, u1 + 0.07, v1 + 0.09, Y0, 0.012, wc(rgb('#b79a74')));
  for (let i = 0; i < 5; i++) {
    const u = u0 + 0.14 + ((u1 + 0.06 - u0 - 0.14) * i) / 4;
    if (Math.abs(u - gx) > 0.15) f.cyl(f.b.s, u, Y0 + 0.012, v1 + 0.085, 0.006, FLOOR_H * 0.9, wc(trim), 6);
  }
  for (let i = 0; i < 4; i++) f.cyl(f.b.s, u1 + 0.065, Y0 + 0.012, v1 - ((v1 - v0 - 0.2) * i) / 3 - 0.02, 0.006, FLOOR_H * 0.9, wc(trim), 6);
  f.rbox(f.b.s, u0 + 0.12, v1 + 0.0, u1 + 0.075, v1 + 0.092, vy, 0.012, wc(roof), { top: wc(shade(roof, 1.1)) });
  // porte-cochere on the right with its own gable
  const pu0 = u1 + 0.074, pu1 = Math.min(hu - 0.08, u1 + 0.22);
  if (pu1 - pu0 > 0.06) {
    for (const du of [pu0 + 0.01, pu1 - 0.01]) for (const dv of [v0 + 0.14, v0 + 0.3]) f.cyl(f.b.s, du, Y0, dv, 0.007, FLOOR_H * 1.0, wc(trim), 6);
    roofOn(c, pu0, v0 + 0.1, pu1, v0 + 0.34, Y0 + FLOOR_H * 1.0 + 0.004, 0.05, roof, 'gable', trim, { ridgeU: false, overhang: 0.012, gableWall: shingle });
  }
  chimney(c, u0 + 0.16, v0 + 0.1, t2 - 0.06, 0.2, brick, 0.04, true);
  chimney(c, u1 - 0.1, v0 + 0.14, t2 - 0.06, 0.18, brick, 0.04);
  door(c, gx, v1 + 0.09, Y0 + 0.013, 0.05, 0.07, rgb('#573c2b'));
  lantern(c, gx + 0.06, v1 + 0.094, Y0 + 0.07);
  padDrive(c, gx, bv * 0.0, hv - 0.03, 0.07);
  for (const [u, col] of [[-bu * 0.4, BLOOM_ROSE], [bu * 0.6, BLOOM_WHITE], [-bu * 0.7, BLOOM_GOLD]] as const) flowerPatch(f, u, bv * 0.3, 0.05, col, LEAF);
  tree(c, -bu * 0.74, bv * 0.5, 0.65);
  tree(c, bu * 0.7, bv * 0.56, 0.6);
  tree(c, -bu * 0.8, -bv * 0.84, 0.6);
}

/**
 * 14. Beaux-Arts country house: rusticated limestone block with a giant-order portico, mansard end pavilions, a
 * balustraded roofline, a carriage circle with fountain and a clipped parterre. Reference: The Elms and The Breakers,
 * Newport (massing generalised).
 */
function buildBeauxArtsHouse(lot: Lot): void {
  const c = mk(lot, 3467);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6ea24c'));
  const lime = rgb('#e8dfc9'), trim = rgb('#f7f2e4'), slate = rgb('#5d6670');
  const u0 = -bu * 0.8, u1 = bu * 0.8, v0 = -bv * 0.8, v1 = -bv * 0.3;
  plinth(f, u0, v0, u1, v1, Y0, 0.036, wc(shade(lime, 0.86)), 0.006);
  const top = blk(c, u0 + 0.0, v0, u1, v1, Y0 + 0.038, 3, lime, trim, lime, 38, { cornice: true, corniceOut: 0.02, wFrac: 0.42 });
  // end pavilions with mansards
  for (const sg of [-1, 1]) {
    const pu0 = sg > 0 ? u1 - bu * 0.32 : u0, pu1 = sg > 0 ? u1 : u0 + bu * 0.32;
    const pt = blk(c, pu0, v1 - 0.0, pu1, v1 + 0.07, Y0 + 0.038, 3, lime, trim, lime, 39 + (sg > 0 ? 1 : 0), { cornice: true, corniceOut: 0.014, blind: [2], wFrac: 0.4 });
    mansard(f, pu0 - 0.01, v1 - 0.06, pu1 + 0.01, v1 + 0.08, pt + 0.004, 0.06, wc(slate), c.lit, c.seed);
  }
  // roof balustrade with corner urns
  parapet(f, u0 + 0.06, v0 + 0.02, u1 - bu * 0.32 - 0.02, v1 - 0.02, top + 0.004, 0.026, 0.014, wc(trim));
  for (const [u, v] of [[u0 + 0.06, v0 + 0.02], [u1 - bu * 0.32 - 0.02, v0 + 0.02]] as const) f.dome(f.b.s, u, top + 0.03, v, 0.016, wc(trim), 6, 2, 1.2);
  f.rbox(f.b.s, -bu * 0.3, v0 + 0.1, bu * 0.3, v1 - 0.1, top + 0.004, 0.03, wc(shade(slate, 1.0)));
  // giant-order portico
  const pw = bu * 0.5;
  portico(f, -pw / 2, pw / 2, v1 + 0.1, 0.1, Y0 + 0.038, FLOOR_H * 1.9, 4, wc(trim), true, wc(shade(lime, 0.9)));
  door(c, 0, v1, Y0 + 0.04, 0.05, 0.08, rgb('#4c3c30'));
  lantern(c, pw / 2 - 0.04, v1 + 0.02, Y0 + 0.12);
  // carriage circle and parterre
  const cv = bv * 0.52;
  disc(c, 0, cv, 0.16, Y0, wc(GRAVEL));
  fountain(f, 0, cv, 0.07, Y0 + 0.006, c.on, true);
  padDrive(c, 0, cv + 0.15, hv - 0.03, 0.08);
  for (const sg of [-1, 1]) {
    hedge(c, sg * bu * 0.62 - 0.1, bv * 0.3, sg * bu * 0.62 + 0.1, bv * 0.75, 0.02, 0.014);
    flowerPatch(f, sg * bu * 0.62, bv * 0.52, 0.05, sg > 0 ? BLOOM_ROSE : BLOOM_GOLD, LEAF);
    cypress(c, sg * bu * 0.9, bv * 0.1, 0.5);
  }
  yardWall(c, 0.04, 0.012, lime, trim, 0.2);
  gatePiers(c, 0, hv - 0.05, 0.2, 0.09, lime, trim, true);
  villaStoop(c, 0, v1 + 0.1, Y0, 0.12, trim);
  void hu;
}

/**
 * 15. Greek Revival plantation house: white block ringed by a two-storey peristyle, hip roof with a belvedere,
 * detached brick kitchen pavilions and an oak avenue. Reference: Southern antebellum houses such as Rosedown and
 * Belle Meade (column counts simplified).
 */
function buildGreekRevivalPlantation(lot: Lot): void {
  const c = mk(lot, 3469);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#709f4e'));
  const white = rgb('#f5f2ea'), brick = rgb('#a65a42'), roof = rgb('#62696f');
  const u0 = -bu * 0.4, u1 = bu * 0.4, v0 = -bv * 0.7, v1 = -bv * 0.08;
  const top = blk(c, u0, v0, u1, v1, Y0 + 0.012, 2, white, white, roof, 41, { cornice: false, wFrac: 0.4 });
  plinth(f, u0, v0, u1, v1, Y0, 0.012, wc(shade(white, 0.85)), 0.1);
  const pu0 = u0 - 0.09, pu1 = u1 + 0.09, pv0 = v0 - 0.09, pv1 = v1 + 0.1;
  const ch = FLOOR_H * 2 + 0.03;
  const cc = wc(white);
  const col = (u: number, v: number): void => {
    f.cyl(f.b.s, u, Y0 + 0.012, v, 0.012, ch, cc, 8);
    f.box(f.b.s, u, Y0 + 0.012 + ch - 0.006, v, 0.032, 0.01, 0.032, shade(cc, 1.04));
  };
  for (let i = 0; i < 6; i++) { const u = pu0 + ((pu1 - pu0) * i) / 5; col(u, pv1); col(u, pv0); }
  for (let i = 1; i < 4; i++) { const v = pv0 + ((pv1 - pv0) * i) / 4 * 1.0; col(pu0, pv0 + ((pv1 - pv0) * i) / 4); col(pu1, v); }
  const ey = Y0 + 0.012 + ch;
  f.rbox(f.b.s, pu0 - 0.02, pv0 - 0.02, pu1 + 0.02, pv0 + 0.02, ey, 0.03, wc(shade(white, 0.96)));
  f.rbox(f.b.s, pu0 - 0.02, pv1 - 0.02, pu1 + 0.02, pv1 + 0.02, ey, 0.03, wc(shade(white, 0.96)));
  f.rbox(f.b.s, pu0 - 0.02, pv0 + 0.02, pu0 + 0.02, pv1 - 0.02, ey, 0.03, wc(shade(white, 0.96)));
  f.rbox(f.b.s, pu1 - 0.02, pv0 + 0.02, pu1 + 0.02, pv1 - 0.02, ey, 0.03, wc(shade(white, 0.96)));
  const rt = roofOn(c, pu0, pv0, pu1, pv1, ey + 0.03, 0.09, roof, 'hip', white, { overhang: 0.012 });
  pediment(c, pu0 + 0.02, pu1 - 0.02, pv1 + 0.02, 0.05, ey + 0.03, white, roof);
  f.cyl(f.b.s, 0, rt - 0.012, (pv0 + pv1) / 2, 0.04, 0.05, wc(white), 8);
  f.dome(f.b.s, 0, rt + 0.038, (pv0 + pv1) / 2, 0.044, wc(roof), 8, 3, 0.8);
  void top;
  door(c, 0, v1, Y0 + 0.014, 0.05, 0.08, rgb('#2f4a38'));
  lantern(c, 0.07, v1 + 0.02, Y0 + 0.09);
  // brick kitchen pavilions
  for (const sg of [-1, 1]) {
    const ku0 = sg > 0 ? bu * 0.66 : -bu * 0.86, ku1 = ku0 + bu * 0.2;
    const kt = blk(c, ku0, -bv * 0.5, ku1, -bv * 0.2, Y0, 1, brick, white, roof, 42 + (sg > 0 ? 1 : 0), { winH: 0.04, bands: false });
    roofOn(c, ku0, -bv * 0.5, ku1, -bv * 0.2, kt + 0.004, 0.05, roof, 'hip', white, { overhang: 0.014 });
    chimney(c, (ku0 + ku1) / 2, -bv * 0.35, kt - 0.01, 0.1, brick, 0.03, sg > 0);
  }
  // live-oak avenue and drive
  padDrive(c, 0, bv * 0.1, hv - 0.03, 0.07);
  for (let i = 0; i < 2; i++) { const v = bv * 0.3 + i * (hv - 0.24 - bv * 0.3); tree(c, -0.2, v, 0.72); tree(c, 0.2, v, 0.72); }
  cropBed(f, -hu + 0.06, -bv * 0.5, -bu * 0.9, bv * 0.3, wc(rgb('#7a5a38')), wc(rgb('#cfd6c0')), 4, Y0);
  gatePiers(c, 0, hv - 0.05, 0.1, 0.08, white, white);
  villaStoop(c, 0, pv1, Y0, 0.12, white);
  villaHedge(c, -bu * 0.72, -0.14, hv - 0.1);
  villaHedge(c, 0.14, bu * 0.72, hv - 0.1);
}

/**
 * 16. English Baroque house: honey-stone block under a pedimented centre and lead dome, with forward wings joined by
 * quadrant-style colonnades around a gravel forecourt. Reference: Castle Howard and Chatsworth (plan simplified).
 */
function buildEnglishBaroque(lot: Lot): void {
  const c = mk(lot, 3473);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6b9d4a'));
  const stone = rgb('#d9c496'), trim = rgb('#f1e8d0'), slate = rgb('#5b6570'), copper = rgb('#6fa08e');
  const cu0 = -bu * 0.4, cu1 = bu * 0.4, cv0 = -bv * 0.84, cv1 = -bv * 0.3;
  const top = blk(c, cu0, cv0, cu1, cv1, Y0, 3, stone, trim, stone, 45, { cornice: true, corniceOut: 0.02, wFrac: 0.4 });
  // giant pilasters and pediment on the centre
  for (let i = 0; i < 4; i++) f.rbox(f.b.s, cu0 + 0.06 + ((cu1 - cu0 - 0.12 - 0.026) * i) / 3, cv1, cu0 + 0.086 + ((cu1 - cu0 - 0.12 - 0.026) * i) / 3, cv1 + 0.014, Y0 + 0.03, FLOOR_H * 2.1, wc(trim));
  pediment(c, cu0 + 0.04, cu1 - 0.04, cv1 + 0.014, 0.014, top + 0.0, stone, slate);
  parapet(f, cu0, cv0, cu1, cv1, top + 0.004, 0.022, 0.014, wc(trim));
  domeOn(c, 0, top, (cv0 + cv1) / 2 - 0.02, 0.1, stone, copper);
  door(c, 0, cv1 + 0.014, Y0 + 0.03, 0.05, 0.08, rgb('#4c3c30'));
  // forward wings with hipped slate roofs and chimneys
  for (const sg of [-1, 1]) {
    const wu0 = sg > 0 ? bu * 0.6 : -bu * 0.88, wu1 = sg > 0 ? bu * 0.88 : -bu * 0.6;
    const wt = blk(c, wu0, -bv * 0.84, wu1, bv * 0.12, Y0, 2, stone, trim, slate, 46 + (sg > 0 ? 1 : 0), { cornice: true, corniceOut: 0.014, wFrac: 0.4 });
    roofOn(c, wu0, -bv * 0.84, wu1, bv * 0.12, wt + 0.004, 0.07, slate, 'hip', trim, { overhang: 0.016 });
    chimney(c, (wu0 + wu1) / 2, -bv * 0.4, wt - 0.01, 0.1, stone, 0.034, sg > 0);
    // colonnade hyphen linking wing and centre
    colonnade(c, sg > 0 ? cu1 + 0.01 : wu1 + 0.01, sg > 0 ? wu0 - 0.01 : cu0 - 0.01, -bv * 0.4, Y0, FLOOR_H * 0.9, 3, 0.008, trim);
    for (const lv of [bv * 0.12 - 0.02]) f.dome(f.b.s, (wu0 + wu1) / 2, wt + 0.01, lv - 0.2, 0.014, wc(trim), 6, 2, 1.3);
  }
  // forecourt
  pad(f, -bu * 0.56, -bv * 0.28, bu * 0.56, bv * 0.5, wc(GRAVEL), Y0, 0.006);
  fountain(f, 0, bv * 0.1, 0.06, Y0 + 0.006, c.on, true);
  padDrive(c, 0, bv * 0.5, hv - 0.03, 0.08);
  treeRowV(c, -bu * 0.96 + 0.1, bv * 0.2, hv - 0.15, 3, 0.55);
  treeRowV(c, bu * 0.96 - 0.1, bv * 0.2, hv - 0.15, 3, 0.55);
  gatePiers(c, 0, hv - 0.05, 0.1, 0.09, stone, trim, true);
  lantern(c, -0.08, cv1 + 0.03, Y0 + 0.12);
  villaStoop(c, 0, cv1 + 0.014, Y0, 0.1, trim);
  villaHedge(c, -bu * 0.52, -0.12, bv * 0.46);
  villaHedge(c, 0.12, bu * 0.52, bv * 0.46);
  void hu;
}

/** Small drum + dome crown (stone drum, coloured dome and a gold finial). */
function domeOn(c: C, u: number, y: number, v: number, r: number, wall: RGB, domeCol: RGB): number {
  const f = c.f;
  f.cyl(f.b.s, u, y, v, r, 0.05, c.wc(wall), 12, r, c.wc(shade(wall, 1.08)));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.78;
    const isLit = c.on && !c.boarded;
    f.face(f.b.g, u + Math.cos(a) * r, v + Math.sin(a) * r, Math.cos(a), Math.sin(a), -0.012, 0.012, y + 0.014, y + 0.04, dayGlassTint(rgb('#4a5a6a'), WARM_LIT, isLit, 0.15), isLit ? 0.55 : 0, 0.003);
  }
  f.dome(f.b.s, u, y + 0.05, v, r * 1.02, c.wc(domeCol), 12, 5, 1.1);
  f.cyl(f.b.m, u, y + 0.05 + r * 1.1, v, 0.006, 0.05, c.wc(rgb('#d7b14a')), 4, 0.002);
  return y + 0.05 + r * 1.1 + 0.05;
}

/**
 * 17. Jacobean strapwork house: E-plan red brick with stone-dressed shaped gables, a two-storey porch, mullioned
 * windows, clustered chimneys and a knot garden. Reference: Hatfield House and Charlton House (details generalised).
 */
function buildJacobeanHouse(lot: Lot): void {
  const c = mk(lot, 3477);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6a9b48'));
  const brick = rgb('#a95a44'), stone = rgb('#e2d6b8'), slate = rgb('#5e6670');
  const u0 = -bu * 0.8, u1 = bu * 0.8, v0 = -bv * 0.78, v1 = -bv * 0.36;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, brick, stone, slate, 48, { wFrac: 0.5, bands: true });
  roofOn(c, u0, v0, u1, v1, top + 0.004, 0.09, slate, 'gable', stone, { ridgeU: true, overhang: 0.016, gableWall: brick });
  for (const sg of [-1, 1]) {
    const wu0 = sg > 0 ? u1 - 0.2 : u0, wu1 = sg > 0 ? u1 : u0 + 0.2;
    const wt = blk(c, wu0, v1 - 0.0, wu1, bv * 0.0, Y0, 2, brick, stone, slate, 49 + (sg > 0 ? 1 : 0), { wFrac: 0.5, blind: [2] });
    roofOn(c, wu0, v1 - 0.04, wu1, bv * 0.0, wt + 0.004, 0.08, slate, 'gable', stone, { ridgeU: false, overhang: 0.012, gableWall: brick });
    steppedGable(f, wu0, wu1, bv * 0.0 + 0.004, wt + 0.002, 0.07, wc(brick), wc(stone), 4);
    chimney(c, (wu0 + wu1) / 2, v1 - 0.02, wt + 0.01, 0.12, brick, 0.03);
  }
  // porch
  const pu = 0.1;
  const pt = blk(c, -pu, v1, pu, v1 + 0.1, Y0, 2, stone, stone, slate, 51, { winH: 0.04, blind: [2], bands: false });
  roofOn(c, -pu, v1 - 0.02, pu, v1 + 0.1, pt + 0.004, 0.07, slate, 'gable', stone, { ridgeU: false, overhang: 0.01, gableWall: stone });
  archFace(f, f.b.s, 0, v1 + 0.1, 0, 1, 0, 0.026, Y0 + 0.01, Y0 + 0.1, wc(rgb('#4c3c30')), 0, 0.0075, 5);
  lantern(c, pu + 0.014, v1 + 0.11, Y0 + 0.09);
  for (const k of [-0.04, 0, 0.04]) chimney(c, -bu * 0.3 + k, v0 + 0.1, top + 0.03, 0.12 + Math.abs(k), brick, 0.026);
  // knot garden
  const kv0 = bv * 0.1, kv1 = bv * 0.72;
  for (const sg of [-1, 1]) {
    const k0 = sg > 0 ? 0.06 : -bu * 0.74, k1 = sg > 0 ? bu * 0.74 : -0.06;
    hedge(c, k0, kv0, k1, kv1, 0.02, 0.014);
    hedge(c, k0 + 0.07, kv0 + 0.07, k1 - 0.07, kv1 - 0.07, 0.016, 0.012, Y0, rgb('#4b8a3c'));
    flowerPatch(f, (k0 + k1) / 2, (kv0 + kv1) / 2, 0.05, sg > 0 ? BLOOM_ROSE : BLOOM_GOLD, LEAF);
  }
  groundPath(f, 0, v1 + 0.11, 0, hv - 0.04, 0.05, wc(GRAVEL));
  yardWall(c, 0.05, 0.016, brick, stone, 0.1);
  gatePiers(c, 0, hv - 0.05, 0.1, 0.09, brick, stone, true);
  void hu;
}

/**
 * 18. Swiss grand chalet villa: stone base under two carved timber storeys, a huge overhanging gable with exposed
 * rafters, wrap balconies, a stable annex and a fenced alpine meadow. Reference: Bernese Oberland and Grisons
 * grand chalets (carving and shutters simplified).
 */
function buildSwissGrandChalet(lot: Lot): void {
  const c = mk(lot, 3479);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7cae58'));
  const stone = rgb('#f0eadb'), timber = rgb('#b98a54'), dark = rgb('#7a4e2c'), slab = rgb('#a35f3f'), carved = rgb('#f1e6c8');
  const u0 = -bu * 0.58, u1 = bu * 0.5, v0 = -bv * 0.72, v1 = -bv * 0.06;
  const t0 = blk(c, u0, v0, u1, v1, Y0, 1, stone, rgb('#bdb59f'), stone, 52, { bands: false, wFrac: 0.36 });
  const t1 = blk(c, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, t0 + 0.001, 2, timber, dark, timber, 53, { bands: true, wFrac: 0.4, winH: 0.05 });
  roofOn(c, u0, v0, u1, v1, t1 + 0.004, 0.075, slab, 'gable', dark, { ridgeU: false, overhang: 0.09, gableWall: timber, ridgeCap: true });
  balconyRow(f, u0 + 0.04, u1 - 0.04, v1, t0 + 0.02, 0.05, wc(dark), wc(carved), false);
  balconyRow(f, u0 + 0.04, u1 - 0.04, v1, t0 + 0.02 + FLOOR_H, 0.05, wc(dark), wc(carved), false);
  balconyRow(f, v0 + 0.04, v1 - 0.04, u1, t0 + 0.02 + FLOOR_H, 0.04, wc(dark), wc(carved), false, 1);
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.box(f.b.s, u0 - 0.04 + ((u1 - u0 + 0.08) * i) / 8, t1 - 0.012, v1 + 0.062, 0.01, 0.014, 0.02, wc(dark));
  });
  door(c, (u0 + u1) / 2, v1, Y0 + 0.004, 0.05, 0.07, rgb('#573a25'));
  lantern(c, (u0 + u1) / 2 + 0.06, v1 + 0.02, Y0 + 0.07);
  chimney(c, u1 - 0.1, v0 + 0.14, t1 - 0.02, 0.17, stone, 0.04, true);
  // stable annex
  const au0 = u1 + 0.06, au1 = Math.min(hu - 0.08, bu * 0.9);
  if (au1 - au0 > 0.1) {
    const at = blk(c, au0, -bv * 0.6, au1, -bv * 0.2, Y0, 1, timber, dark, slab, 54, { winH: 0.03, wFrac: 0.3, bands: false });
    roofOn(c, au0, -bv * 0.6, au1, -bv * 0.2, at + 0.004, 0.06, slab, 'gable', dark, { ridgeU: false, overhang: 0.03, gableWall: timber });
  }
  // woodpile, paddock fence, pines
  f.rbox(f.b.s, u0 + 0.04, v0 - 0.05, u0 + 0.14, v0 - 0.01, Y0, 0.04, wc(rgb('#a8794a')));
  fence(f, -hu + 0.1, bv * 0.2, -bu * 0.1, hv - 0.1, 0.03, wc(rgb('#a8794a')), 0, Y0);
  for (const [u, v] of [[-bu * 0.8, -bv * 0.8], [bu * 0.7, -bv * 0.8], [-bu * 0.9, -bv * 0.3], [bu * 0.84, bv * 0.5]] as const) tree(c, u, v, 0.72, true);
  for (const [u, col] of [[bu * 0.1, BLOOM_GOLD], [bu * 0.42, BLOOM_WHITE], [bu * 0.74, BLOOM_ROSE]] as const) flowerPatch(f, u, bv * 0.5, 0.05, col, LEAF);
  groundPath(f, (u0 + u1) / 2, v1 + 0.06, bu * 0.1, hv - 0.04, 0.05, wc(rgb('#cfc4ac')));
}

/**
 * 19. Louisiana raised plantation house: brick-arched ground floor, a full-width gallery of slim colonnettes under a
 * flaring hip roof with dormers, a double curved stair, a garconniere and an oak allee. Reference: Destrehan and
 * Madewood style raised Creole houses (counts simplified).
 */
function buildLouisianaRaised(lot: Lot): void {
  const c = mk(lot, 3481);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6c9d4a'));
  const brick = rgb('#b0674c'), white = rgb('#f2ecdc'), roof = rgb('#9a4a38'), green = rgb('#3f6a4a'), creole = rgb('#ecd6a0');
  const u0 = -bu * 0.55, u1 = bu * 0.55, v0 = -bv * 0.72, v1 = -bv * 0.12;
  const base = Y0 + 0.095;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.095, wc(brick));
  archRow(c, 0, v1, 0, 1, u0 + 0.04, u1 - 0.04, 5, Y0 + 0.012, Y0 + 0.08, rgb('#4c3c30'), 0.5);
  const top = blk(c, u0, v0, u1, v1, base, 1, creole, white, roof, 55, { bands: false, wFrac: 0.34, winH: 0.058 });
  // gallery
  const g0 = u0 - 0.07, g1 = u1 + 0.07, gv = v1 + 0.08;
  f.rbox(f.b.s, g0, v0 + 0.03, g1, gv, base - 0.004, 0.01, wc(rgb('#b9a07c')));
  for (let i = 0; i < 8; i++) f.cyl(f.b.s, g0 + 0.01 + ((g1 - g0 - 0.02) * i) / 7, base + 0.006, gv - 0.008, 0.0055, FLOOR_H * 0.95, wc(white), 6);
  f.rbox(f.b.s, g0, gv - 0.012, g1, gv, base + 0.006, 0.02, wc(white));
  // ground-floor gallery piers (the two-level gallery is what marks a Creole raised house) and lit French windows above
  for (let i = 0; i < 8; i++) f.box(f.b.s, g0 + 0.014 + ((g1 - g0 - 0.028) * i) / 7, Y0, gv - 0.008, 0.016, base - 0.004 - Y0, 0.016, wc(rgb('#d9a07c')));
  for (const t of [-0.4, -0.2, 0.2, 0.4]) glassFace(c, 0, v1, 0, 1, t * bu - 0.03, t * bu + 0.03, base + 0.018, base + 0.1, rgb('#d8b878'), 0.6);
  const rt = roofOn(c, g0, v0 - 0.02, g1, gv + 0.02, base + FLOOR_H * 0.95 + 0.008, 0.1, roof, 'hip', white, { overhang: 0.03 });
  void top;
  // double curved stair
  for (const sg of [-1, 1]) for (let i = 0; i < 5; i++) {
    const su = sg * (0.02 + i * 0.026) + (sg > 0 ? 0.01 : -0.01);
    f.rbox(f.b.s, su - 0.012, gv, su + 0.012, gv + 0.12 - i * 0.012, Y0, 0.02 + i * 0.018, wc(shade(brick, 1.1)));
  }
  door(c, 0, v1, base + 0.004, 0.05, 0.08, green);
  lantern(c, 0.07, gv + 0.006, base + 0.09);
  chimney(c, u0 + 0.04, v0 + 0.14, rt - 0.09, 0.12, brick, 0.04);
  chimney(c, u1 - 0.04, v0 + 0.14, rt - 0.09, 0.12, brick, 0.04);
  // garconniere
  const gu0 = bu * 0.66, gu1 = Math.min(hu - 0.08, bu * 0.9);
  if (gu1 - gu0 > 0.08 && hu > 0.8) {
    const gt = blk(c, gu0, -bv * 0.4, gu1, -bv * 0.1, Y0, 2, brick, white, roof, 56, { winH: 0.04, bands: false });
    roofOn(c, gu0, -bv * 0.4, gu1, -bv * 0.1, gt + 0.004, 0.06, roof, 'hip', white, { overhang: 0.016 });
  }
  padDrive(c, 0, gv + 0.12, hv - 0.03, 0.07);
  // one great oak off to the side keeps the two-level gallery in view
  tree(c, -bu * 0.8, bv * 0.5, 0.8);
  if (hv > 0.8) tree(c, bu * 0.8, bv * 0.6, 0.8);
  flowerPatch(f, -bu * 0.6, bv * 0.2, 0.05, BLOOM_ROSE, LEAF);
  flowerPatch(f, bu * 0.6, bv * 0.2, 0.05, BLOOM_WHITE, LEAF);
  detail(f, () => {
    for (let i = 0; i <= 7; i++) f.box(f.b.m, g0 + 0.014 + ((g1 - g0 - 0.028) * i) / 7, base + 0.006, gv - 0.006, 0.004, 0.022, 0.004, wc(white));
    lampPost(f, -0.09, hv - 0.12, Y0, 0.075, c.on && !c.boarded);
  });
}

/**
 * 20. Art Deco seaside villa: streamlined white stucco with a rounded corner drum, speed-line bands, porthole windows,
 * a lit entrance pylon, a sun deck with pool and palms. Reference: Streamline Moderne villas of the 1930s (Eileen
 * Gray's E-1027 for the terrace-and-rail vocabulary; not a copy).
 */
function buildDecoSeasideVilla(lot: Lot): void {
  const c = mk(lot, 3487);
  const { f, hu, hv, bu, bv, wc } = c;
  padAll(c, rgb('#e6dcc0'));
  const white = rgb('#f6f2ea'), band = rgb('#2d6f93'), roofc = rgb('#d8d4c8');
  const u0 = -bu * 0.7, u1 = bu * 0.3, v0 = -bv * 0.76, v1 = -bv * 0.16;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, white, white, roofc, 57, { cornice: false, wFrac: 0.6, winH: 0.04, bands: false });
  for (const y of [Y0 + FLOOR_H - 0.01, top - 0.02]) f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y, 0.012, wc(band));
  parapet(f, u0, v0, u1, v1, top, 0.022, 0.014, wc(white));
  // rounded corner drum with speed lines
  const dr = 0.14, du = u1 + 0.02, dv = v1 - 0.04;
  f.cyl(f.b.s, du, Y0, dv, dr, FLOOR_H * 2 + 0.04, wc(white), 14, dr, wc(roofc));
  for (const y of [Y0 + FLOOR_H - 0.01, Y0 + FLOOR_H * 2 - 0.02]) f.cyl(f.b.s, du, y, dv, dr + 0.005, 0.012, wc(band), 14);
  for (let i = 0; i < 5; i++) {
    const a = 0.2 + (i / 4) * 1.15;
    const isLit = c.on && !c.boarded && i % 2 === 0;
    f.face(f.b.g, du + Math.cos(a) * dr, dv + Math.sin(a) * dr, Math.cos(a), Math.sin(a), -0.016, 0.016, Y0 + 0.05, Y0 + 0.09, dayGlassTint(rgb('#4a5a6a'), WARM_LIT, isLit, 0.15), isLit ? 0.6 : 0, 0.004);
  }
  // portholes on the front and a pylon
  for (const k of [0.2, 0.5, 0.8]) discFace(c, 0, v1, 0, 1, u0 + (u1 - u0) * k, 0.015, Y0 + 0.07, rgb('#27465e'));
  const px = u0 + 0.1;
  f.rbox(f.b.s, px - 0.02, v1 + 0.002, px + 0.02, v1 + 0.03, Y0, FLOOR_H * 2.5, wc(white));
  if (c.on && !c.boarded) f.rbox(f.b.e, px - 0.006, v1 + 0.03, px + 0.006, v1 + 0.034, Y0 + 0.02, FLOOR_H * 2.3, rgb('#9ee8ff'), { e: 2.7 });
  else f.rbox(f.b.s, px - 0.006, v1 + 0.03, px + 0.006, v1 + 0.034, Y0 + 0.02, FLOOR_H * 2.3, wc(rgb('#8fb0c0')));
  door(c, px + 0.07, v1, Y0 + 0.004, 0.044, 0.07, rgb('#27465e'));
  f.rbox(f.b.s, px + 0.04, v1 + 0.002, px + 0.12, v1 + 0.07, Y0 + 0.078, 0.008, wc(white));
  // sun deck, pool, palms
  pad(f, -bu * 0.8, -bv * 0.1, bu * 0.4, bv * 0.7, wc(rgb('#efe6cf')), Y0, 0.006);
  basin(c, -bu * 0.6, bv * 0.15, bu * 0.2, bv * 0.55, Y0 + 0.006, white, rgb('#35c0d8'));
  palm(c, -bu * 0.74, bv * 0.64, 0.24);
  palm(c, bu * 0.52, bv * 0.3, 0.2);
  palm(c, bu * 0.7, -bv * 0.5, 0.26);
  f.rbox(f.b.s, -hu + 0.05, hv - 0.09, hu - 0.05, hv - 0.06, Y0, 0.03, wc(rgb('#d6d0c0')));
  lantern(c, u1 - 0.02, v1 + 0.02, Y0 + 0.07);
  detail(f, () => {
    for (let i = 0; i < 7; i++) f.box(f.b.m, u0 + 0.02 + ((u1 - u0 - 0.04) * i) / 6, top + 0.022, v1 - 0.01, 0.004, 0.026, 0.004, wc(rgb('#8a9098')));
    lampPost(f, bu * 0.3, hv - 0.12, Y0, 0.07, c.on);
  });
}

/**
 * 21. Mission Revival hacienda: whitewashed arcaded range with a curvilinear Mission parapet, a bell tower, a side wing
 * and a fountain courtyard. Reference: California Mission Revival (e.g. the Mission Inn, Riverside; simplified).
 */
function buildMissionRevival(lot: Lot): void {
  const c = mk(lot, 3491);
  const { f, hu, hv, bu, bv, wc } = c;
  padAll(c, rgb('#d9c79e'));
  lawn(f, -hu + 0.1, bv * 0.4, hu - 0.1, hv - 0.1, wc(rgb('#7ea45a')), Y0);
  const white = rgb('#f6f0e2'), tile = rgb('#c0623f'), trim = rgb('#e6d9bc');
  const u0 = -bu * 0.76, u1 = bu * 0.76, v0 = -bv * 0.86, v1 = -bv * 0.4;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, white, trim, tile, 58, { wFrac: 0.34, bands: false });
  roofOn(c, u0, v0, u1, v1, top + 0.004, 0.06, tile, 'gable', trim, { ridgeU: true, overhang: 0.03, gableWall: white });
  arcadeFront(f, u0 + 0.12, u1 - 0.0, v1, Y0 + 0.004, 0.074, 0.07, 6, wc(white), wc(tile));
  shapedGable(c, bu * 0.1, v1 + 0.07, 0.2, top - 0.05, 0.12, white, trim);
  // bell tower
  const tu0 = -bu * 0.76 - 0.045, tu1 = -bu * 0.5;
  const tt = blk(c, tu0, v0 - 0.012, tu1, v1 + 0.02, Y0, 3, white, trim, white, 59, { winH: 0.04, wFrac: 0.3, bands: false });
  archFace(f, f.b.s, (tu0 + tu1) / 2, v1 + 0.02, 0, 1, 0, 0.026, tt - 0.07, tt - 0.01, wc(rgb('#4c3c30')), 0, 0.0075, 5);
  f.hip(f.b.s, (tu0 + tu1) / 2, tt + 0.003, (v0 - 0.012 + v1 + 0.02) / 2, tu1 - tu0 + 0.02, v1 - v0 + 0.044, 0.07, wc(tile));
  f.cyl(f.b.m, (tu0 + tu1) / 2, tt + 0.07, (v0 + v1) / 2, 0.004, 0.04, wc(rgb('#8a8f96')), 4, 0.002);
  // side wing with posts
  const wu0 = bu * 0.5, wu1 = bu * 0.76;
  const wt = blk(c, wu0, v1, wu1, bv * 0.42, Y0, 1, white, trim, tile, 60, { winH: 0.04, bands: false, blind: [2], wFrac: 0.3 });
  roofOn(c, wu0, v1 - 0.02, wu1, bv * 0.42, wt + 0.004, 0.05, tile, 'gable', trim, { ridgeU: false, overhang: 0.024, gableWall: white });
  colonnadeV(c, v1 + 0.02, bv * 0.4, wu0 - 0.05, Y0, 0.075, 4, 0.007, white);
  door(c, bu * 0.1, v1 + 0.07, Y0 + 0.004, 0.05, 0.07, rgb('#5a3a22'));
  lantern(c, bu * 0.1 + 0.06, v1 + 0.066, Y0 + 0.07);
  fountain(f, -bu * 0.1, -bv * 0.02, 0.07, Y0, c.on, true);
  palm(c, -bu * 0.55, bv * 0.1, 0.24);
  palm(c, bu * 0.2, bv * 0.7, 0.22);
  flowerPatch(f, -bu * 0.6, bv * 0.6, 0.05, rgb('#c2307a'), LEAF);
  flowerPatch(f, bu * 0.1, bv * 0.2, 0.05, rgb('#c2307a'), LEAF);
  yardWall(c, 0.04, 0.012, white, trim, 0.16);
  villaStoop(c, bu * 0.1, v1 + 0.07, Y0, 0.085, trim);
  villaHedge(c, -bu * 0.52, -0.14, hv - 0.08);
}

/**
 * 22. Neo-Gothic castle villa: crenellated keep block, a tall conical-roofed round tower, a spired square tower, a
 * gatehouse and a bridge over a dry moat. Reference: Eastnor Castle and Neuschwanstein-era revival castles
 * (silhouette only).
 */
function buildNeoGothicCastleVilla(lot: Lot): void {
  const c = mk(lot, 3493);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6a9a4a'));
  const stone = rgb('#b6b4a8'), dress = rgb('#e2ddc8'), slate = rgb('#5c6676');
  const u0 = -bu * 0.62, u1 = bu * 0.4, v0 = -bv * 0.8, v1 = -bv * 0.24;
  const top = blk(c, u0, v0, u1, v1, Y0, 3, stone, dress, stone, 61, { wFrac: 0.26, winH: 0.06, bands: true });
  parapet(f, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, top + 0.002, 0.03, 0.016, wc(dress));
  merlons(c, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, top + 0.032, dress, 0.05, 0.018);
  const rt = roundTower(c, u0 + 0.01, v1 - 0.01, Y0, 0.1, 5, stone, slate, 62, true);
  void rt;
  const sq0 = u1 - 0.12, sq1 = u1 + 0.12;
  const sTop = blk(c, sq0, v0 - 0.02, sq1 + 0.0, v0 + 0.24, Y0, 4, stone, dress, slate, 63, { wFrac: 0.24, winH: 0.05 });
  roofOn(c, sq0, v0 - 0.02, sq1, v0 + 0.24, sTop + 0.004, 0.16, slate, 'hip', dress, { overhang: 0.016 });
  flagPole(f, (sq0 + sq1) / 2, v0 + 0.1, sTop + 0.16, 0.1, wc(c.lot.civCol));
  // gatehouse with portal and bridge
  const gu0 = bu * 0.5, gu1 = bu * 0.8;
  const gt = blk(c, gu0, -bv * 0.2, gu1, bv * 0.08, Y0, 2, stone, dress, stone, 64, { wFrac: 0.2, blind: [] });
  parapet(f, gu0, -bv * 0.2, gu1, bv * 0.08, gt + 0.002, 0.026, 0.014, wc(dress));
  archFace(f, f.b.s, (gu0 + gu1) / 2, bv * 0.08, 0, 1, 0, 0.034, Y0 + 0.01, Y0 + 0.1, wc(rgb('#3c4048')), 0, 0.0075, 6);
  lantern(c, gu0 + 0.01, bv * 0.08 + 0.02, Y0 + 0.11);
  const mu = (gu0 + gu1) / 2;
  f.rbox(f.b.s, mu - 0.06, bv * 0.1, mu + 0.06, bv * 0.5, Y0 - 0.0, 0.004, wc(rgb('#3c4a42')));
  f.rbox(f.b.s, mu - 0.05, bv * 0.1, mu + 0.05, bv * 0.5, Y0 + 0.004, 0.012, wc(rgb('#9a7a54')));
  for (const sg of [-1, 1]) f.rbox(f.b.s, mu + sg * 0.06 - 0.008, bv * 0.1 - 0.004, mu + sg * 0.06 + 0.008, bv * 0.5 + 0.004, Y0, 0.016, wc(stone));
  padDrive(c, mu, bv * 0.5, hv - 0.03, 0.07);
  // curtain wall with merlons
  yardWall(c, 0.07, 0.02, stone, dress, 0.0);
  merlons(c, -hu + 0.032, -hv + 0.032, hu - 0.032, hv - 0.032, Y0 + 0.07 + 0.008, dress, 0.06, 0.016);
  tree(c, -bu * 0.7, bv * 0.5, 0.6, true);
  tree(c, bu * 0.2, bv * 0.6, 0.6, true);
  tree(c, -bu * 0.2, bv * 0.3, 0.5);
  villaHedge(c, -bu * 0.6, -bu * 0.25, bv * 0.78);
}

/**
 * 23. Russian dacha estate: honey-log house with white carved window frames, a glazed veranda, a green-roofed
 * mezzanine, a smoking banya, a well, birch trees and kitchen beds. Reference: wooden dachas of Peredelkino and Zelenogorsk
 * (carving generalised).
 */
function buildDachaEstate(lot: Lot): void {
  const c = mk(lot, 3499);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#74a652'));
  const log = rgb('#c99a5e'), white = rgb('#f6f1e4'), green = rgb('#4f8a64');
  const u0 = -bu * 0.6, u1 = bu * 0.3, v0 = -bv * 0.7, v1 = -bv * 0.16;
  const t0 = blk(c, u0, v0, u1, v1, Y0, 1, log, white, log, 65, { bands: false, wFrac: 0.4, winH: 0.052 });
  const t1 = blk(c, u0 + 0.12, v0 + 0.04, u1 - 0.1, v1 - 0.06, t0 + 0.001, 1, log, white, log, 66, { bands: false, wFrac: 0.4, winH: 0.05 });
  roofOn(c, u0 + 0.12, v0 + 0.04, u1 - 0.1, v1 - 0.06, t1 + 0.004, 0.09, green, 'gable', white, { ridgeU: false, overhang: 0.03, gableWall: log });
  f.rbox(f.b.s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, t0 - 0.004, 0.014, wc(green), { top: wc(shade(green, 1.1)) });
  // log courses on the front
  for (let i = 0; i < 4; i++) f.rbox(f.b.s, u0, v1, u1, v1 + 0.003, Y0 + 0.03 + i * 0.022, 0.006, wc(shade(log, 0.84)));
  // glazed veranda
  const vu0 = u1 - 0.02, vu1 = Math.min(hu - 0.1, u1 + 0.2);
  f.rbox(f.b.s, vu0, v0 + 0.1, vu1, v1 + 0.1, Y0, 0.01, wc(rgb('#b79a74')));
  f.rbox(f.b.s, vu0, v0 + 0.1, vu1, v1 + 0.1, Y0 + 0.01, 0.01, wc(log));
  glassFace(c, 0, v1 + 0.1, 0, 1, vu0, vu1, Y0 + 0.024, Y0 + FLOOR_H * 0.9, rgb('#7fb0b4'), 0.55);
  glassFace(c, vu1, 0, 1, 0, v0 + 0.1, v1 + 0.1, Y0 + 0.024, Y0 + FLOOR_H * 0.9, rgb('#7fb0b4'), 0.5);
  f.rbox(f.b.s, vu0 - 0.01, v0 + 0.09, vu1 + 0.01, v1 + 0.11, Y0 + FLOOR_H * 0.9 + 0.004, 0.012, wc(green), { top: wc(shade(green, 1.1)) });
  door(c, u0 + 0.14, v1, Y0 + 0.004, 0.044, 0.07, rgb('#6b3a26'));
  lantern(c, u0 + 0.2, v1 + 0.016, Y0 + 0.07);
  chimney(c, u0 + 0.12, v0 + 0.1, t1 - 0.02, 0.1, rgb('#9a4a38'), 0.034, true);
  // banya bathhouse
  const bu0 = bu * 0.52, bu1 = bu * 0.8;
  const bt = blk(c, bu0, -bv * 0.6, bu1, -bv * 0.3, Y0, 1, log, white, green, 67, { winH: 0.03, wFrac: 0.26, bands: false });
  roofOn(c, bu0, -bv * 0.6, bu1, -bv * 0.3, bt + 0.004, 0.06, green, 'gable', white, { ridgeU: false, overhang: 0.02, gableWall: log });
  chimney(c, bu1 - 0.04, -bv * 0.52, bt - 0.01, 0.1, rgb('#8a4a3a'), 0.026, true);
  // well, fence, beds, birches
  f.cyl(f.b.s, -bu * 0.5, Y0, bv * 0.3, 0.025, 0.03, wc(rgb('#8a8478')), 8);
  f.box(f.b.s, -bu * 0.5, Y0 + 0.03, bv * 0.3, 0.05, 0.03, 0.026, wc(shade(log, 0.8)));
  fence(f, -hu + 0.07, bv * 0.1, hu - 0.07, hv - 0.07, 0.025, wc(white), 0.1, Y0);
  cropBed(f, bu * 0.2, bv * 0.3, bu * 0.7, bv * 0.7, wc(rgb('#6a4a30')), wc(rgb('#6aa044')), 4, Y0);
  flowerPatch(f, -bu * 0.2, bv * 0.5, 0.05, BLOOM_GOLD, LEAF);
  for (const [u, v] of [[-bu * 0.8, -bv * 0.8], [-bu * 0.7, bv * 0.5], [bu * 0.1, -bv * 0.88], [bu * 0.84, bv * 0.2]] as const) tree(c, u, v, 0.62);
  groundPath(f, u0 + 0.14, v1 + 0.04, 0, hv - 0.04, 0.045, wc(rgb('#b8a888')));
  villaStoop(c, u0 + 0.14, v1, Y0, 0.08, white);
}

// ============================================================================
// AGE III (12): minEra 4-5
// ============================================================================

/** Steel post (metal batch) from ground-ish y to y + h. */
function post(c: C, u: number, v: number, y: number, h: number, col: RGB = rgb('#e8e6e0'), w = 0.01): void {
  c.f.box(c.f.b.m, u, y, v, w, h, w, c.wc(col));
}

/** Boulder: low grey dome. */
function rock(c: C, u: number, v: number, r: number, col: RGB = rgb('#a2a49c')): void {
  c.f.dome(c.f.b.s, u, Y0, v, r, c.wc(col), 6, 2, 0.7);
}

/**
 * 24. Case Study glass house: an L-plan steel-and-glass pavilion under a thin flat roof with white fascia, a rectangular
 * pool terrace, a cantilevered carport and eucalyptus. Reference: the Los Angeles Case Study House programme
 * (Stahl House and CSH 8 vocabulary; plan not copied).
 */
function buildCaseStudyGlassHouse(lot: Lot): void {
  const c = mk(lot, 3503);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#8aa866'));
  const white = rgb('#fbf9f2'), steel = rgb('#a2a9b0'), pave = rgb('#cdc8bc');
  const h = FLOOR_H * 1.02;
  const au0 = -bu * 0.8, au1 = bu * 0.5, av0 = -bv * 0.72, av1 = -bv * 0.3;
  const bu0 = -bu * 0.8, bu1 = -bu * 0.4, bv0 = -bv * 0.3, bv1 = bv * 0.2;
  pad(f, au0 - 0.04, av0 - 0.04, au1 + 0.04, av1 + 0.04, wc(pave), Y0, 0.006);
  pad(f, bu0 - 0.04, bv0, bu1 + 0.04, bv1 + 0.04, wc(pave), Y0, 0.006);
  pad(f, -bu * 0.4, -bv * 0.3, bu * 0.7, bv * 0.5, wc(pave), Y0, 0.006);
  const fy = Y0 + 0.006;
  // glass walls, solid white back wall
  f.rbox(f.b.s, au0, av0, au1, av0 + 0.012, fy, h, wc(white));
  f.rbox(f.b.s, bu0, bv0, bu0 + 0.012, bv1, fy, h, wc(white));
  glassFace(c, 0, av1, 0, 1, au0 + 0.03, au1 - 0.0, fy + 0.012, fy + h - 0.004, rgb('#6f9bb0'), 0.45, 0.0075);
  glassFace(c, au1, 0, 1, 0, av0 + 0.02, av1, fy + 0.012, fy + h - 0.004, rgb('#6f9bb0'), 0.45, 0.0075);
  glassFace(c, bu1, 0, 1, 0, bv0, bv1, fy + 0.012, fy + h - 0.004, rgb('#6f9bb0'), 0.45, 0.0075);
  glassFace(c, 0, bv1, 0, 1, bu0 + 0.02, bu1, fy + 0.012, fy + h - 0.004, rgb('#6f9bb0'), 0.45, 0.0075);
  for (let i = 1; i <= 8; i++) post(c, au0 + ((au1 - au0) * i) / 8, av1 + 0.008, fy, h);
  for (let i = 0; i <= 3; i++) post(c, bu1 + 0.008, bv0 + ((bv1 - bv0) * i) / 3, fy, h);
  // roof slabs (dark steel top, bright white fascia)
  f.rbox(f.b.s, au0 - 0.02, av0 - 0.02, au1 + 0.03, av1 + 0.04, fy + h, 0.016, wc(white), { top: wc(steel) });
  f.rbox(f.b.s, bu0 - 0.02, bv0 + 0.04, bu1 + 0.04, bv1 + 0.04, fy + h, 0.016, wc(white), { top: wc(steel) });
  door(c, au0 + 0.1, av1 + 0.01, fy + 0.012, 0.04, h - 0.016, rgb('#c2402f'));
  lantern(c, au0 + 0.2, av1 + 0.02, fy + 0.08);
  // pool terrace
  basin(c, -bu * 0.3, -bv * 0.14, bu * 0.56, bv * 0.3, fy, white, rgb('#32bcd6'));
  // cantilevered carport
  const cu0 = bu * 0.58, cu1 = Math.min(hu - 0.06, bu * 0.82);
  f.rbox(f.b.s, cu0, av0, cu1, av1 + 0.1, fy + h * 0.9, 0.012, wc(white), { top: wc(steel) });
  for (const [u, v] of [[cu1 - 0.01, av0 + 0.02], [cu1 - 0.01, av1 + 0.08]] as const) post(c, u, v, fy, h * 0.9, white, 0.008);
  car(f, (cu0 + cu1) / 2, (av0 + av1) / 2, false, rgb('#b8392f'), fy);
  tree(c, bu * 0.7, bv * 0.3, 0.8, true);
  tree(c, -bu * 0.7, bv * 0.5, 0.7, true);
  rock(c, bu * 0.3, bv * 0.6, 0.05);
  rock(c, bu * 0.4, bv * 0.64, 0.035);
  flowerPatch(f, -bu * 0.2, bv * 0.62, 0.05, BLOOM_GOLD, LEAF);
  void hv;
}
function car(f: Frame, u: number, v: number, alongU: boolean, col: RGB, y: number): void {
  const L = 0.08, W = 0.036;
  f.box(f.b.m, u, y + 0.006, v, alongU ? L : W, 0.018, alongU ? W : L, col);
  detail(f, () => f.box(f.b.g, u, y + 0.024, v, alongU ? L * 0.55 : W * 0.9, 0.013, alongU ? W * 0.9 : L * 0.55, rgb('#34404f')));
}

/**
 * 25. Brutalist hillside villa: board-formed concrete volumes stacked and cantilevered on pilotis, slot windows, a
 * monolithic stair tower, planted roof beds and stepped terraces. Reference: Paulo Mendes da Rocha and Marcel Breuer
 * hillside houses (vocabulary only).
 */
function buildBrutalistHillsideVilla(lot: Lot): void {
  const c = mk(lot, 3509);
  const { f, hu, bu, bv, wc } = c;
  lawnAll(c, rgb('#7e9e5e'));
  const conc = rgb('#cbc8bf'), dark = rgb('#8f8c84');
  // stepped terraces falling to the street
  for (let i = 0; i < 3; i++) f.rbox(f.b.s, -bu * 0.84, bv * (0.04 + i * 0.24), bu * 0.84, bv * (0.28 + i * 0.24), Y0, 0.045 - i * 0.015, wc(shade(conc, 0.96 - i * 0.03)), { top: wc(shade(conc, 1.06)) });
  const u0 = -bu * 0.74, u1 = bu * 0.4, v0 = -bv * 0.8, v1 = -bv * 0.26;
  const t0 = blk(c, u0, v0, u1, v1, Y0 + 0.045, 2, conc, dark, conc, 68, { wFrac: 0.2, winH: 0.05, bands: false, cornice: false });
  for (let i = 0; i < 6; i++) f.rbox(f.b.s, u0, v1, u1, v1 + 0.003, Y0 + 0.07 + i * 0.03, 0.005, wc(dark));
  // cantilevered upper volume on two pilotis
  const du0 = -bu * 0.2, du1 = bu * 0.78, dv0 = -bv * 0.6, dv1 = bv * 0.06;
  const uy = t0 + 0.04;
  for (const u of [du0 + 0.06, du1 - 0.06]) f.rbox(f.b.s, u - 0.03, dv1 - 0.08, u + 0.03, dv1 - 0.02, t0 - 0.0, 0.04, wc(shade(conc, 0.9)));
  f.rbox(f.b.s, du0, dv0, du1, dv1, uy - 0.012, 0.018, wc(dark));
  const t1 = blk(c, du0, dv0, du1, dv1, uy + 0.006, 1, conc, dark, conc, 69, { wFrac: 0.16, winH: 0.05, bands: false, cornice: false });
  parapet(f, du0, dv0, du1, dv1, t1, 0.03, 0.03, wc(shade(conc, 1.12)));
  f.rbox(f.b.s, du0 + 0.03, dv0 + 0.03, du1 - 0.03, dv1 - 0.03, t1 - 0.004, 0.012, wc(rgb('#6f9a4a')));
  shrub(f, du0 + 0.1, dv1 - 0.1, 0.03, wc(HEDGE), 0.04, t1 + 0.008);
  shrub(f, du1 - 0.12, dv0 + 0.1, 0.03, wc(HEDGE), 0.04, t1 + 0.008);
  // stair tower monolith
  const sx = u0 + 0.03;
  const st = blk(c, sx, v0 + 0.04, sx + 0.14, v0 + 0.2, t0 + 0.0, 1, shade(conc, 0.96), dark, conc, 70, { wFrac: 0.12, winH: 0.07, bands: false, cornice: false });
  f.rbox(f.b.s, sx - 0.006, v0 + 0.034, sx + 0.146, v0 + 0.206, st, 0.014, wc(dark));
  // warm glass slots cut into the board-marked concrete (they glow when the house is powered)
  for (let i = 0; i < 5; i++) {
    const tu = u0 + (u1 - u0) * (0.14 + i * 0.18);
    glassFace(c, 0, v1, 0, 1, tu - 0.011, tu + 0.011, Y0 + 0.045 + 0.03, Y0 + 0.045 + 0.2, rgb('#8a7a5e'), 0.78);
  }
  for (let i = 0; i < 4; i++) {
    const tu = du0 + (du1 - du0) * (0.14 + i * 0.24);
    glassFace(c, 0, dv1, 0, 1, tu - 0.011, tu + 0.011, uy + 0.036, uy + 0.12, rgb('#8a7a5e'), 0.78);
  }
  door(c, (u0 + u1) / 2 - 0.1, v1, Y0 + 0.049, 0.05, 0.075, rgb('#c07a2f'));
  lantern(c, (u0 + u1) / 2 - 0.04, v1 + 0.02, Y0 + 0.12);
  for (const [u, v] of [[-bu * 0.9, bv * 0.7], [bu * 0.84, bv * 0.7]] as const) shrub(f, u, v, 0.05, wc(HEDGE), 0.1);
  tree(c, bu * 0.7, bv * 0.74, 0.55);
  tree(c, -bu * 0.8, bv * 0.74, 0.55, true);
  rock(c, -bu * 0.4, bv * 0.64, 0.05);
  villaPergola(c, du0 + 0.04, dv0 + 0.04, du1 - 0.04, dv1 - 0.04, t1 + 0.008, conc, 0.036);
  villaStoop(c, (u0 + u1) / 2 - 0.1, v1, Y0 + 0.045, 0.09, conc);
  void hu;
}

/**
 * 26. Desert modern courtyard house: a ring of rammed-earth rooms around a glazed pool courtyard with a louvred shade
 * pergola, cacti and boulders. Reference: Sonoran desert modernism (Rick Joy and Judd-style courtyard houses; generic).
 */
function buildDesertCourtyardHouse(lot: Lot): void {
  const c = mk(lot, 3511);
  const { f, hu, hv, bu, bv, wc } = c;
  padAll(c, rgb('#d8c196'));
  const earth = rgb('#ecd5b0'), dark = rgb('#4f565e'), white = rgb('#f6f2e6'), roofSlab = rgb('#c9c4b6');
  const h = FLOOR_H * 1.05;
  const ring = [
    [-bu * 0.78, -bv * 0.76, bu * 0.78, -bv * 0.4],
    [-bu * 0.78, -bv * 0.4, -bu * 0.4, bv * 0.3],
    [bu * 0.4, -bv * 0.4, bu * 0.78, bv * 0.3],
  ];
  ring.forEach(([a, b, d, e], i) => {
    const t = blk(c, a, b, d, e, Y0, 1, earth, white, white, 71 + i, { winH: 0.05, wFrac: 0.26, bands: false, blind: i === 0 ? [] : i === 1 ? [0, 2] : [0, 2], floorH: h });
    f.rbox(f.b.s, a - 0.012, b - 0.012, d + 0.012, e + 0.012, t - 0.008, 0.016, wc(roofSlab));
  });
  // glass onto the courtyard
  glassFace(c, -bu * 0.4, 0, 1, 0, -bv * 0.4 + 0.0, bv * 0.26, Y0 + 0.02, Y0 + h - 0.008, rgb('#78a0b0'), 0.45);
  glassFace(c, bu * 0.4, 0, -1, 0, -bv * 0.26, bv * 0.4, Y0 + 0.02, Y0 + h - 0.008, rgb('#78a0b0'), 0.45);
  glassFace(c, 0, -bv * 0.4, 0, 1, -bu * 0.36, bu * 0.36, Y0 + 0.02, Y0 + h - 0.008, rgb('#78a0b0'), 0.45);
  basin(c, -bu * 0.26, -bv * 0.3, bu * 0.26, bv * 0.0, Y0, white, rgb('#34bcd6'));
  door(c, bu * 0.58, bv * 0.3, Y0 + 0.004, 0.05, 0.08, rgb('#4c3e34'));
  lantern(c, bu * 0.5, bv * 0.3 + 0.016, Y0 + 0.08);
  // low front garden wall, louvred pergola, plants
  yardWall(c, 0.05, 0.02, earth, white, 0.14);
  const gu0 = -bu * 0.3, gu1 = bu * 0.3, gv0 = bv * 0.28, gv1 = bv * 0.62;
  for (const [u, v] of [[gu0, gv0], [gu1, gv0], [gu0, gv1], [gu1, gv1]] as const) post(c, u, v, Y0, 0.1, dark, 0.012);
  for (let i = 0; i < 7; i++) f.rbox(f.b.s, gu0, gv0 + ((gv1 - gv0) * i) / 6 - 0.006, gu1, gv0 + ((gv1 - gv0) * i) / 6 + 0.006, Y0 + 0.1, 0.012, wc(dark));
  for (const [u, v, k] of [[-bu * 0.6, bv * 0.5, 0], [bu * 0.62, bv * 0.56, 1], [-bu * 0.4, bv * 0.8, 1]] as const) {
    f.cyl(f.b.s, u, Y0, v, 0.012, 0.07 + k * 0.03, wc(rgb('#5a8a4a')), 6, 0.01);
    f.cyl(f.b.s, u + 0.02, Y0 + 0.03, v, 0.007, 0.03, wc(rgb('#5a8a4a')), 5, 0.006);
  }
  for (const [u, v] of [[bu * 0.2, bv * 0.8], [-bu * 0.7, bv * 0.2], [bu * 0.7, bv * 0.8]] as const) rock(c, u, v, 0.05, rgb('#b09a80'));
  palm(c, -bu * 0.14, -bv * 0.18, 0.2);
  groundRect(f, -bu * 0.5, bv * 0.64, bu * 0.5, bv * 0.74, wc(rgb('#c9b289')), 2);
  villaStoop(c, bu * 0.58, bv * 0.3, Y0, 0.085, white);
  void hu; void hv;
}

/**
 * 27. Scandinavian lakeside modern: two black-timber shed-roof volumes with a glazed gable, a sauna cabin with smoke
 * and a timber jetty to a boathouse on piles. Reference: Norwegian and Swedish lake cabins (Snohetta and Jensen &
 * Skodvin vocabulary; generic).
 */
function buildScandiLakesideModern(lot: Lot): void {
  const c = mk(lot, 3517);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6f9a58'));
  const black = rgb('#dcc49a'), birch = rgb('#7a5c3c'), roof = rgb('#37414c');
  // lake across the front with stone shore
  const lv = bv * 0.5;
  f.rbox(f.b.g, -hu + 0.03, lv, hu - 0.03, hv - 0.03, 0, 0.012, wc(rgb('#3f7f98')));
  f.rbox(f.b.s, -hu + 0.03, lv - 0.02, hu - 0.03, lv, Y0 * 0.5, 0.016, wc(rgb('#8f9088')));
  const a0 = -bu * 0.78, a1 = -bu * 0.06, av0 = -bv * 0.78, av1 = -bv * 0.28;
  const at = blk(c, a0, av0, a1, av1, Y0, 1, black, birch, roof, 74, { wFrac: 0.3, bands: false, floorH: FLOOR_H * 1.1 });
  shedRoof(c, a0, av0, a1, av1, at, 0.09, true, roof, black, 0.03);
  const b0 = bu * 0.0, b1 = bu * 0.7, bv0 = -bv * 0.5, bv1 = bv * 0.08;
  const bt = blk(c, b0, bv0, b1, bv1, Y0, 1, black, birch, roof, 75, { wFrac: 0.3, bands: false, floorH: FLOOR_H * 1.1, winH: 0.04 });
  shedRoof(c, b0, bv0, b1, bv1, bt, 0.1, false, roof, black, 0.03);
  glassFace(c, 0, bv1, 0, 1, b0 + 0.04, b1 - 0.04, Y0 + 0.016, bt - 0.012, rgb('#6f9bb0'), 0.45);
  glassFace(c, 0, av1, 0, 1, a0 + 0.07, a1 - 0.07, Y0 + 0.022, at - 0.02, rgb('#6f9bb0'), 0.45);
  f.rbox(f.b.s, b0 - 0.02, bv1, b1 + 0.04, bv1 + 0.1, Y0, 0.014, wc(birch), { top: wc(shade(birch, 1.06)) });
  door(c, a1 - 0.05, av1, Y0 + 0.004, 0.04, 0.08, rgb('#4c3c30'));
  lantern(c, a1 - 0.04, av1 + 0.016, Y0 + 0.08);
  // sauna cabin with smoke
  const sa0 = -bu * 0.8, sa1 = -bu * 0.5;
  const sat = blk(c, sa0, bv * 0.1, sa1, bv * 0.34, Y0, 1, shade(black, 1.05), birch, roof, 76, { winH: 0.03, wFrac: 0.2, bands: false });
  shedRoof(c, sa0, bv * 0.1, sa1, bv * 0.34, sat, 0.05, false, roof, black, 0.016);
  chimney(c, sa1 - 0.04, bv * 0.16, sat + 0.02, 0.08, rgb('#6a6a70'), 0.02, true);
  // jetty and boathouse on piles
  const ju = bu * 0.5;
  f.rbox(f.b.s, ju - 0.03, lv - 0.012, ju + 0.03, hv - 0.14, Y0 + 0.004, 0.012, wc(rgb('#b79a74')));
  for (let i = 0; i < 4; i++) for (const sg of [-1, 1]) f.cyl(f.b.s, ju + sg * 0.03, 0, lv + 0.04 + i * 0.07, 0.006, Y0 + 0.01, wc(WOOD_DARK), 5);
  const hb = blk(c, ju - 0.07, hv - 0.14, ju + 0.07, hv - 0.04, Y0 + 0.012, 1, black, birch, roof, 77, { winH: 0.03, wFrac: 0.2, bands: false, floorH: FLOOR_H * 0.9 });
  shedRoof(c, ju - 0.07, hv - 0.14, ju + 0.07, hv - 0.04, hb, 0.04, true, roof, black, 0.014);
  for (const [u, v] of [[-bu * 0.9, -bv * 0.9], [-bu * 0.3, -bv * 0.92], [bu * 0.4, -bv * 0.9], [bu * 0.84, -bv * 0.5]] as const) tree(c, u, v, 0.7, true);
  tree(c, -bu * 0.4, bv * 0.2, 0.5);
  rock(c, bu * 0.2, bv * 0.4, 0.04);
  detail(f, () => {
    for (let i = 0; i <= 4; i++) f.box(f.b.m, b0 + ((b1 - b0) * i) / 4, Y0 + 0.014, bv1 + 0.095, 0.004, 0.024, 0.004, wc(birch));
    lampPost(f, ju - 0.045, lv - 0.02, Y0, 0.07, c.on && !c.boarded);
  });
}

/**
 * 28. Bauhaus white villa: cubic white volumes with ribbon windows, a glazed cylindrical stair tower, a cantilevered
 * balcony, a roof terrace with pipe rail and primary-colour door. Reference: the Dessau Masters' Houses and Haus
 * Schminke (vocabulary; not a copy).
 */
function buildBauhausWhiteVilla(lot: Lot): void {
  const c = mk(lot, 3519);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7ba45a'));
  const white = rgb('#fffefa'), grey = rgb('#7d848b'), roofc = rgb('#e6e3da'), glass = rgb('#2f4552');
  const u0 = -bu * 0.64, u1 = bu * 0.2, v0 = -bv * 0.76, v1 = -bv * 0.24;
  // three-storey white cube with a dark ribbon-glass band under a flat cantilevered roof slab
  const t0 = blk(c, u0, v0, u1, v1, Y0, 3, white, grey, roofc, 78, { wFrac: 0.84, winH: 0.046, bands: false, bayW: 0.28, win: glass });
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.03, u1 + 0.1, v1 + 0.08, t0 + 0.002, 0.018, wc(white), { top: wc(roofc) });
  const wu0 = u1 + 0.0, wu1 = bu * 0.76, wv0 = -bv * 0.62, wv1 = -bv * 0.14;
  const t1 = blk(c, wu0, wv0, wu1, wv1, Y0, 2, white, grey, roofc, 79, { wFrac: 0.8, winH: 0.048, bands: false, bayW: 0.3, blind: [3], win: glass });
  // roof terrace on the low wing with pipe rail and pergola
  f.rbox(f.b.s, wu0 + 0.01, wv0 + 0.01, wu1 - 0.01, wv1 - 0.01, t1 + 0.002, 0.008, wc(rgb('#c9b08a')));
  detail(f, () => {
    for (let i = 0; i <= 6; i++) post(c, wu0 + 0.02 + ((wu1 - wu0 - 0.04) * i) / 6, wv1 - 0.012, t1 + 0.01, 0.028, grey, 0.004);
    f.rbox(f.b.m, wu0 + 0.02, wv1 - 0.014, wu1 - 0.02, wv1 - 0.01, t1 + 0.036, 0.004, wc(grey));
  });
  // cylindrical glazed stair tower
  const tr = 0.07, tu = u0 + 0.03, tv = v1 - 0.0;
  f.cyl(f.b.s, tu, Y0, tv, tr, FLOOR_H * 3 + 0.06, wc(white), 12, tr, wc(roofc));
  for (let i = 0; i < 5; i++) {
    const a = 0.2 + (i / 4) * 1.3;
    glassFace(c, tu + Math.cos(a) * tr, tv + Math.sin(a) * tr, Math.cos(a), Math.sin(a), -0.012, 0.012, Y0 + 0.02, Y0 + FLOOR_H * 3 + 0.03, rgb('#7aa6b6'), 0.45, 0.003);
  }
  // cantilevered balcony and canopy
  f.rbox(f.b.s, u0 + 0.16, v1 + 0.003, u1 - 0.02, v1 + 0.09, Y0 + FLOOR_H + 0.01, 0.01, wc(white));
  f.rbox(f.b.s, u0 + 0.16, v1 + 0.09, u1 - 0.02, v1 + 0.094, Y0 + FLOOR_H + 0.02, 0.026, wc(grey));
  door(c, (u0 + u1) / 2 + 0.06, v1, Y0 + 0.004, 0.044, 0.07, rgb('#c8352a'));
  f.rbox(f.b.s, (u0 + u1) / 2 + 0.0, v1 + 0.003, (u0 + u1) / 2 + 0.12, v1 + 0.06, Y0 + 0.082, 0.008, wc(white));
  lantern(c, (u0 + u1) / 2 + 0.13, v1 + 0.02, Y0 + 0.06);
  hedge(c, -bu * 0.7, bv * 0.1, -bu * 0.1, bv * 0.5, 0.022, 0.016);
  hedge(c, bu * 0.1, bv * 0.1, bu * 0.7, bv * 0.5, 0.022, 0.016);
  groundPath(f, (u0 + u1) / 2 + 0.06, v1 + 0.04, (u0 + u1) / 2 + 0.06, hv - 0.04, 0.05, wc(rgb('#bdbab0')));
  tree(c, bu * 0.7, bv * 0.74, 0.55);
  tree(c, -bu * 0.74, bv * 0.74, 0.5);
  void hu;
}

/**
 * 29. Miami Modern resort villa: pink stucco box under a sweeping flat eyebrow roof, a breeze-block screen wall, a
 * floating stair, a kidney pool and palms. Reference: Morris Lapidus and Norman Giller MiMo (generic; no single
 * building).
 */
function buildMiamiModernVilla(lot: Lot): void {
  const c = mk(lot, 3523);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#79a858'));
  const pink = rgb('#f1b9ae'), turq = rgb('#4fc0bd'), white = rgb('#f8f5ee');
  const u0 = -bu * 0.72, u1 = bu * 0.3, v0 = -bv * 0.76, v1 = -bv * 0.26;
  const t = blk(c, u0, v0, u1, v1, Y0, 2, pink, white, white, 80, { wFrac: 0.5, winH: 0.05, bands: false, cornice: false });
  f.rbox(f.b.s, u0 - 0.04, v0 - 0.04, u1 + 0.1, v1 + 0.1, t - 0.002, 0.014, wc(white), { top: wc(shade(white, 0.92)) });
  f.rbox(f.b.s, u0 - 0.044, v1 + 0.1 - 0.012, u1 + 0.104, v1 + 0.1 + 0.006, t + 0.008, 0.02, wc(turq));
  // breeze-block screen
  const su0 = u1 + 0.0, su1 = bu * 0.78;
  f.rbox(f.b.s, su0, v0 + 0.1, su1, v0 + 0.13, Y0, FLOOR_H * 1.6, wc(white));
  f.rbox(f.b.s, su0, v0 + 0.1, su0 + 0.03, v1 + 0.0, Y0, FLOOR_H * 1.6, wc(white));
  detail(f, () => {
    for (let i = 0; i < 7; i++) for (let j = 0; j < 4; j++) {
      f.face(f.b.s, 0, v0 + 0.13, 0, 1, su0 + 0.03 + ((su1 - su0 - 0.06) * i) / 6 + 0.0 - 0.0, su0 + 0.03 + ((su1 - su0 - 0.06) * i) / 6 + 0.016, Y0 + 0.02 + j * 0.036, Y0 + 0.036 + j * 0.036, wc(rgb('#d89a90')), 0, 0.003);
    }
  });
  // floating stair and door
  for (let i = 0; i < 5; i++) f.rbox(f.b.s, u0 + 0.06 + i * 0.03, v1 + 0.003, u0 + 0.09 + i * 0.03, v1 + 0.07, Y0 + 0.01 + i * 0.016, 0.012, wc(turq));
  door(c, u1 - 0.1, v1, Y0 + 0.004, 0.044, 0.07, rgb('#2f9d9a'));
  lantern(c, u1 - 0.04, v1 + 0.016, Y0 + 0.07);
  // kidney pool
  const py = Y0;
  pad(f, -bu * 0.7, bv * 0.0, bu * 0.7, bv * 0.62, wc(rgb('#efe3d0')), Y0, 0.006);
  for (const [u, v, r, k] of [[-bu * 0.3, bv * 0.3, 0.13, 0], [bu * 0.0, bv * 0.26, 0.15, 1], [bu * 0.3, bv * 0.34, 0.12, 2]] as const) {
    f.cyl(f.b.g, u, py + 0.014 + k * 0.002, v, r, 0.006, wc(rgb('#34c8dc')), 12, r, wc(rgb('#34c8dc')), c.on && !c.boarded ? POOL_E : 0);
  }
  for (const [u, v] of [[-bu * 0.8, bv * 0.1], [bu * 0.8, bv * 0.2], [-bu * 0.5, bv * 0.74], [bu * 0.5, bv * 0.76]] as const) palm(c, u, v, 0.24);
  flowerPatch(f, bu * 0.1, bv * 0.8, 0.05, rgb('#e84a8a'), LEAF);
  void hu; void hv;
}

/**
 * 30. Tropical brise-soleil villa: a long three-storey glass house behind a concrete grid of fins and slabs, an
 * infinity pool, palms and broadleaf planting. Reference: tropical modernism (Geoffrey Bawa and Oscar Niemeyer's sun
 * screens; generic).
 */
function buildBriseSoleilVilla(lot: Lot): void {
  const c = mk(lot, 3527);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5f9a48'));
  const conc = rgb('#e2ded3'), core = rgb('#56777e'), timber = rgb('#9a6a42');
  // one volume of the house: glass core behind a concrete frame of floor slabs and vertical fins
  const wing = (u0: number, v0: number, u1: number, v1: number, floors: number, out: number): number => {
    const H = floors * FLOOR_H;
    f.rbox(f.b.s, u0, v0, u1, v1, Y0, H, wc(core));
    for (let fl = 0; fl < floors; fl++) {
      glassFace(c, 0, v1, 0, 1, u0 + 0.02, u1 - 0.02, Y0 + fl * FLOOR_H + 0.024, Y0 + fl * FLOOR_H + FLOOR_H - 0.016, rgb('#6f9ea6'), 0.5);
    }
    for (let fl = 0; fl <= floors; fl++) {
      f.rbox(f.b.s, u0 - 0.01, v1 + 0.006, u1 + 0.01, v1 + out + 0.012, Y0 + fl * FLOOR_H - (fl === floors ? 0.012 : 0), 0.014, wc(conc), { top: wc(shade(conc, 1.06)) });
    }
    const n = Math.max(3, Math.round((u1 - u0) / 0.075));
    for (let i = 0; i <= n; i++) {
      const x = u0 + ((u1 - u0 - 0.014) * i) / n;
      f.rbox(f.b.s, x, v1 + 0.002, x + 0.014, v1 + out, Y0 + 0.014, H - 0.026, wc(shade(conc, 0.92)));
    }
    return Y0 + H;
  };
  // tall two-storey volume at the back left, lower stepped volume forward on the right with a roof garden
  const a0 = -bu * 0.84, a1 = bu * 0.0, av0 = -bv * 0.7, av1 = -bv * 0.3;
  const b0 = bu * 0.06, b1 = bu * 0.84, bv0 = -bv * 0.5, bv1 = -bv * 0.04;
  const ta = wing(a0, av0, a1, av1, 2, 0.05);
  const tb = wing(b0, bv0, b1, bv1, 1, 0.06);
  // louvred canopy on posts over the tall volume
  const cy = ta + 0.014;
  for (const [u, v] of [[a0 + 0.02, av0 + 0.02], [a1 - 0.02, av0 + 0.02], [a0 + 0.02, av1 + 0.03], [a1 - 0.02, av1 + 0.03]] as const) post(c, u, v, cy, 0.07, conc, 0.012);
  for (let i = 0; i < 6; i++) {
    const v = av0 + 0.03 + ((av1 - av0 - 0.03) * i) / 5;
    f.rbox(f.b.s, a0 - 0.01, v - 0.008, a1 + 0.01, v + 0.008, cy + 0.07, 0.012, wc(timber));
  }
  // roof garden on the lower volume
  f.rbox(f.b.s, b0 + 0.02, bv0 + 0.02, b1 - 0.02, bv1 + 0.04, tb + 0.004, 0.01, wc(rgb('#6aa04a')), { top: wc(rgb('#7ab458')) });
  shrub(f, b0 + 0.1, bv0 + 0.12, 0.03, wc(HEDGE), 0.04, tb + 0.016);
  shrub(f, b1 - 0.1, bv1 - 0.04, 0.03, wc(HEDGE), 0.04, tb + 0.016);
  // lit veranda lanterns and the door under the lower volume
  for (let i = 0; i < 4; i++) lantern(c, b0 + 0.08 + ((b1 - b0 - 0.16) * i) / 3, bv1 + 0.05, Y0 + FLOOR_H - 0.03);
  door(c, (b0 + b1) / 2, bv1 + 0.06, Y0 + 0.004, 0.05, 0.075, timber);
  // infinity pool with a lower glass edge
  pad(f, -bu * 0.8, bv * 0.12, bu * 0.8, bv * 0.78, wc(rgb('#cdbf9f')), Y0, 0.006);
  basin(c, -bu * 0.6, bv * 0.24, bu * 0.6, bv * 0.54, Y0 + 0.006, conc, rgb('#2fc4d8'));
  for (const [u, v, s] of [[-bu * 0.86, bv * 0.3, 0.26], [bu * 0.88, bv * 0.3, 0.22], [-bu * 0.7, bv * 0.84, 0.2], [bu * 0.6, bv * 0.84, 0.24]] as const) palm(c, u, v, s);
  tree(c, -bu * 0.9, -bv * 0.88, 0.7);
  tree(c, bu * 0.7, -bv * 0.88, 0.7);
  villaHedge(c, -bu * 0.72, -bu * 0.18, hv - 0.1);
  villaStoop(c, (b0 + b1) / 2, bv1 + 0.06, Y0, 0.09, conc);
  void hu; void hv;
}

/**
 * 31. Green-roof earth-sheltered villa: a low house tucked into a stepped grass berm, a glazed drum entrance, a planted
 * roof framed by a pale stone coping, skylight domes and a reflecting pond. Reference: earth-sheltered homes such as
 * Vals' Villa Vals and the Dutch "Villa Vals" berm houses (generic).
 */
function buildEarthShelteredVilla(lot: Lot): void {
  const c = mk(lot, 3529);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#74a452'));
  const conc = rgb('#eae6da'), grass = rgb('#6fa44c'), stone = rgb('#fbf8ee'), sedum = rgb('#b4b672');
  const u0 = -bu * 0.56, u1 = bu * 0.56, v0 = -bv * 0.7, v1 = -bv * 0.14;
  const h = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wc(conc));
  // stepped berm banks on three sides
  for (let i = 0; i < 3; i++) {
    const o = 0.06 + i * 0.06, hh = h - 0.03 * (i + 1) + 0.02;
    const lo = Math.max(-hu + 0.01, u0 - o - 0.06), hi = Math.min(hu - 0.01, u1 + o + 0.06);
    const bz0 = Math.max(-hv + 0.01, v0 - 0.06 * (3 - i) * 0.5);
    f.rbox(f.b.s, lo, bz0, Math.max(lo + 0.02, u0 - o + 0.06), v1 - 0.0, Y0, Math.max(0.02, hh - 0.0), wc(shade(grass, 0.9)), { top: wc(grass) });
    f.rbox(f.b.s, Math.min(hi - 0.02, u1 + o - 0.06), bz0, hi, v1 - 0.0, Y0, Math.max(0.02, hh - 0.0), wc(shade(grass, 0.9)), { top: wc(grass) });
  }
  // planted roof framed by coping
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.034, 0.022, wc(stone));
  f.rbox(f.b.s, u0 + 0.022, v0 + 0.022, u1 - 0.022, v1 - 0.022, Y0 + h - 0.004, 0.01, wc(sedum));
  // pale glazed front either side of the entrance drum
  glassFace(c, 0, v1, 0, 1, u0 + 0.03, -0.2, Y0 + 0.024, Y0 + h - 0.02, rgb('#9cc4cc'), 0.5);
  glassFace(c, 0, v1, 0, 1, 0.2, u1 - 0.03, Y0 + 0.024, Y0 + h - 0.02, rgb('#9cc4cc'), 0.5);
  for (const [u, v] of [[-bu * 0.3, -bv * 0.4], [bu * 0.3, -bv * 0.5]] as const) {
    f.dome(f.b.g, u, Y0 + h + 0.01, v, 0.05, dayGlassTint(wc(rgb('#7fb0b8')), WARM_LIT, c.on && !c.boarded, 0.15), 8, 3, 0.7, c.on && !c.boarded ? 0.55 : 0);
  }
  tree(c, bu * 0.1, -bv * 0.3, 0.3);
  shrub(f, -bu * 0.1, -bv * 0.2, 0.03, wc(HEDGE), 0.05, Y0 + h + 0.008);
  // glazed drum entrance
  const dr = 0.16, dv = v1 + 0.02;
  f.cyl(f.b.g, 0, Y0, dv, dr, h - 0.012, dayGlassTint(wc(rgb('#79a9b4')), WARM_LIT, c.on && !c.boarded, 0.15), 14, dr, wc(conc), c.on && !c.boarded ? 0.8 : 0);
  f.cyl(f.b.s, 0, Y0 + h - 0.012, dv, dr + 0.012, 0.016, wc(stone), 14, dr + 0.012, wc(stone));
  // bright concrete entry portal over the door
  f.rbox(f.b.s, -0.1, v1 + 0.02 + dr - 0.01, 0.1, v1 + 0.02 + dr + 0.07, Y0 + 0.088, 0.014, wc(stone));
  for (const sg of [-1, 1]) f.rbox(f.b.s, sg * 0.1 - 0.01, v1 + 0.02 + dr + 0.05, sg * 0.1 + 0.01, v1 + 0.02 + dr + 0.07, Y0, 0.088, wc(stone));
  door(c, 0, v1 + 0.02 + dr, Y0 + 0.004, 0.04, 0.07, rgb('#6b4a30'));
  lantern(c, 0.07, v1 + 0.02 + dr + 0.014, Y0 + 0.07);
  // reflecting pond and path
  basin(c, -bu * 0.5, bv * 0.5, bu * 0.5, bv * 0.7, Y0, stone, rgb('#4aa0b8'));
  groundPath(f, 0, v1 + dr + 0.04, 0, bv * 0.4, 0.05, wc(rgb('#cbc3b0')));
  tree(c, -bu * 0.8, -bv * 0.84, 0.6);
  tree(c, bu * 0.82, bv * 0.2, 0.55);
  villaStoop(c, 0, v1 + 0.02 + dr, Y0, 0.08, stone);
  villaHedge(c, -bu * 0.56, -0.16, bv * 0.36);
  void hu; void hv;
}

/**
 * 32. Rammed-earth winery villa: striated earth walls under a cantilevered corten roof, a glazed tasting room, a barrel
 * vault cellar with stacked barrels, a steel tank and vineyard rows. Reference: Napa and Margaret River rammed-earth
 * wineries (e.g. Dominus Estate's gabion walls and Cullen Wines; generic).
 */
function buildRammedEarthWinery(lot: Lot): void {
  const c = mk(lot, 3533);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#9aae62'));
  const tones = [rgb('#d6ad7c'), rgb('#c4915f'), rgb('#e2bd90'), rgb('#b4825a')];
  const corten = rgb('#b4663f');
  const layer = (u0: number, v0: number, u1: number, v1: number, y: number, n: number, lh: number): number => {
    for (let i = 0; i < n; i++) f.rbox(f.b.s, u0, v0, u1, v1, y + i * lh, lh, wc(tones[i % 4]), { top: wc(tones[i % 4]) });
    return y + n * lh;
  };
  // two-storey rammed-earth house with striated banding and lit windows
  const hu0 = -bu * 0.86, hu1 = -bu * 0.4, hv0 = -bv * 0.8, hv1 = -bv * 0.26;
  const hTop = layer(hu0, hv0, hu1, hv1, Y0, 8, (FLOOR_H * 2.1) / 8);
  f.rbox(f.b.s, hu0 - 0.02, hv0 - 0.02, hu1 + 0.02, hv1 + 0.03, hTop, 0.014, wc(corten), { top: wc(shade(corten, 1.12)) });
  for (const fl of [0, 1]) {
    for (const t of [0.28, 0.72]) {
      const tu = hu0 + (hu1 - hu0) * t;
      glassFace(c, 0, hv1, 0, 1, tu - 0.026, tu + 0.026, Y0 + 0.03 + fl * FLOOR_H, Y0 + 0.03 + fl * FLOOR_H + 0.07, rgb('#7fa6ae'), 0.78);
    }
  }
  glassFace(c, hu1, 0, 1, 0, (hv0 + hv1) / 2 - 0.05, (hv0 + hv1) / 2 + 0.05, Y0 + 0.04 + FLOOR_H, Y0 + 0.11 + FLOOR_H, rgb('#7fa6ae'), 0.75);
  door(c, hu1 - 0.07, hv1, Y0 + 0.004, 0.04, 0.07, rgb('#4c3e34'));
  lantern(c, hu1 - 0.13, hv1 + 0.016, Y0 + 0.07);
  // low tasting room with a stepped roof and a clerestory band
  const u0 = -bu * 0.32, u1 = bu * 0.2, v0 = -bv * 0.78, v1 = -bv * 0.3;
  const top = layer(u0, v0, u1, v1, Y0, 5, (FLOOR_H * 1.2) / 5);
  glassFace(c, 0, v1, 0, 1, u0 + 0.04, u1 - 0.04, Y0 + 0.014, top - 0.014, rgb('#7fa6ae'), 0.5);
  for (let i = 0; i <= 3; i++) post(c, u0 + 0.04 + ((u1 - u0 - 0.08) * i) / 3, v1 + 0.012, Y0 + 0.014, top - Y0 - 0.028, rgb('#3e444b'), 0.008);
  const vm = (v0 + v1) / 2, step = 0.05;
  f.rbox(f.b.s, u0 - 0.03, vm, u1 + 0.03, v1 + 0.12, top, 0.016, wc(corten), { top: wc(shade(corten, 1.12)) });
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.04, u1 + 0.03, vm - 0.004, top + step, 0.016, wc(corten), { top: wc(shade(corten, 1.12)) });
  glassFace(c, 0, vm - 0.004, 0, 1, u0 - 0.02, u1 + 0.02, top + 0.018, top + step - 0.002, rgb('#9cc4cc'), 0.5);
  door(c, u0 + 0.06, v1, Y0 + 0.004, 0.04, 0.07, rgb('#4c3e34'));
  // barrel-vault cellar with end walls
  const cu0 = bu * 0.34, cu1 = bu * 0.8, cv0 = -bv * 0.7, cv1 = -bv * 0.2;
  f.rbox(f.b.s, cu0, cv0, cu1, cv1, Y0, 0.05, wc(tones[2]));
  f.barrelU(f.b.s, cu0, cu1, cv0, cv1, Y0 + 0.05, 0.1, wc(shade(rgb('#9a9a92'), 1.1)), 8, 0, wc(tones[0]));
  for (let i = 0; i < 4; i++) f.cyl(f.b.s, cu0 + 0.06 + i * 0.06, Y0, cv1 + 0.04, 0.02, 0.034, wc(rgb('#8a5a36')), 7);
  f.cyl(f.b.m, bu * 0.5, Y0, bv * 0.0, 0.05, 0.14, wc(rgb('#b8bcc0')), 10, 0.05, wc(rgb('#d0d4d8')));
  // vineyard rows across the front, olive trees
  cropBed(f, -hu + 0.06, bv * 0.05, hu - 0.06, bv * 0.5, wc(rgb('#7a5a38')), wc(rgb('#5f9a3c')), 6, Y0);
  cropBed(f, -hu + 0.06, bv * 0.56, hu - 0.06, hv - 0.1, wc(rgb('#7a5a38')), wc(rgb('#6aa044')), 6, Y0);
  for (const [u, v] of [[-bu * 0.9, -bv * 0.1], [bu * 0.4, bv * 0.02]] as const) tree(c, u, v, 0.45);
  padDrive(c, bu * 0.35, bv * 0.0, hv - 0.03, 0.05, rgb('#c9b894'));
  villaStoop(c, u0 + 0.06, v1, Y0, 0.08, tones[2]);
}

/**
 * 33. Solar sawtooth eco-estate: timber-and-white studio under a sawtooth roof of photovoltaic panels with glazed
 * clerestories, a wind turbine, a rain tank, a greenhouse and terraced kitchen gardens. Reference: passive-solar eco
 * homes and sawtooth-roof studios (generic).
 */
function buildSolarSawtoothEstate(lot: Lot): void {
  const c = mk(lot, 3537);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#78a856'));
  const timber = rgb('#b88a58'), white = rgb('#f0eee6'), pv = rgb('#3f5f88');
  const u0 = -bu * 0.74, u1 = bu * 0.52, v0 = -bv * 0.8, v1 = -bv * 0.26;
  const top = blk(c, u0, v0, u1, v1, Y0, 2, timber, white, white, 81, { wFrac: 0.4, bands: false, floorH: FLOOR_H * 1.0 });
  const teeth = 4, toothH = 0.07, dv = (v1 - v0) / teeth;
  for (let i = 0; i < teeth; i++) {
    const va = v0 + i * dv, vb = va + dv;
    f.quad(f.b.s, [u1 + 0.01, top, va], [u0 - 0.01, top, va], [u0 - 0.01, top + toothH, vb], [u1 + 0.01, top + toothH, vb], wc(i % 2 ? shade(pv, 1.08) : pv));
    glassFace(c, 0, vb, 0, 1, u0 + 0.01, u1 - 0.01, top, top + toothH, rgb('#8fb8c2'), 0, 0.0015);
    f.tri(f.b.s, [u1 + 0.01, top, va], [u1 + 0.01, top + toothH, vb], [u1 + 0.01, top, vb], wc(shade(white, 0.88)));
    f.tri(f.b.s, [u0 - 0.01, top, va], [u0 - 0.01, top, vb], [u0 - 0.01, top + toothH, vb], wc(shade(white, 0.84)));
  }
  door(c, u0 + 0.1, v1, Y0 + 0.004, 0.044, 0.075, rgb('#3f8a5a'));
  lantern(c, u0 + 0.17, v1 + 0.016, Y0 + 0.08);
  // wind turbine (mast, hub and three blades)
  const mu = bu * 0.7, mv = -bv * 0.5, mh = 0.46;
  f.cyl(f.b.m, mu, Y0, mv, 0.012, mh, wc(white), 8, 0.006);
  f.dome(f.b.m, mu, Y0 + mh, mv, 0.014, wc(white), 6, 2, 1);
  for (let k = 0; k < 3; k++) {
    const a = k * 2.094 + 0.6;
    emitStrutPair(c, mu, Y0 + mh + 0.01, mv + 0.012, mu + Math.cos(a) * 0.012, Y0 + mh + 0.01 + Math.sin(a) * 0.14, mv + 0.012);
  }
  // rain tank, greenhouse, terraced beds and reed pond
  f.cyl(f.b.m, -bu * 0.84, Y0, bv * 0.0, 0.05, 0.1, wc(rgb('#7e9a9a')), 10, 0.05, wc(rgb('#a8bcbc')));
  const gv0 = bv * 0.02, gv1 = bv * 0.3;
  f.rbox(f.b.s, bu * 0.1, gv0, bu * 0.62, gv1, Y0, 0.012, wc(rgb('#cfd2cc')));
  glassFace(c, 0, gv1, 0, 1, bu * 0.1, bu * 0.62, Y0 + 0.012, Y0 + 0.08, rgb('#9cc4b8'), 0.45, 0.004);
  f.rbox(f.b.g, bu * 0.1, gv0, bu * 0.62, gv1, Y0 + 0.08, 0.008, dayGlassTint(wc(rgb('#9cc4b8')), WARM_LIT, c.on && !c.boarded, 0.15), { e: c.on && !c.boarded ? 0.4 : 0 });
  for (let t = 0; t < 3; t++) cropBed(f, -bu * 0.8, bv * (0.2 + t * 0.2), -bu * 0.1, bv * (0.34 + t * 0.2), wc(rgb('#6a4a30')), wc(rgb('#6aa844')), 3, Y0);
  f.rbox(f.b.g, bu * 0.2, bv * 0.5, bu * 0.7, bv * 0.74, Y0 + 0.002, 0.006, wc(rgb('#4f9a8c')));
  shrub(f, bu * 0.3, bv * 0.76, 0.03, wc(rgb('#5f8a3a')), 0.07);
  tree(c, bu * 0.8, bv * 0.6, 0.5);
  villaStoop(c, u0 + 0.1, v1, Y0, 0.08, white);
  void hu; void hv;
}
function emitStrutPair(c: C, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const f = c.f;
  // blade as a thin vertical-ish box between two points (a to b), built from a slim rotated stack of boxes
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    f.box(f.b.m, ax + (bx - ax) * t, ay + (by - ay) * t - 0.014, az + (bz - az) * t, 0.008, 0.028, 0.006, c.wc(rgb('#ecebe5')));
  }
}

/**
 * 34. Eichler atrium house: low post-and-beam gabled pavilions around an open glazed atrium, deep eaves with exposed
 * beams, vertical siding, an open carport and a courtyard screen. Reference: Joseph Eichler tract homes in California
 * (Jones & Emmons atrium plan; generic).
 */
function buildEichlerAtriumHouse(lot: Lot): void {
  const c = mk(lot, 3541);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#80aa5c'));
  const siding = rgb('#b88a5a'), white = rgb('#f3efe4'), roof = rgb('#6a7078');
  const h = FLOOR_H * 0.98;
  const back = [-bu * 0.74, -bv * 0.78, bu * 0.74, -bv * 0.36];
  const lw = [-bu * 0.74, -bv * 0.36, -bu * 0.32, bv * 0.12];
  const rw = [bu * 0.32, -bv * 0.36, bu * 0.74, bv * 0.12];
  [back, lw, rw].forEach(([a, b, d, e], i) => {
    const t = blk(c, a, b, d, e, Y0, 1, siding, white, roof, 82 + i, { wFrac: 0.3, winH: 0.05, bands: false, floorH: h, blind: i === 0 ? [] : [i === 1 ? 0 : 0] });
    roofOn(c, a, b, d, e, t + 0.002, 0.034, roof, 'gable', white, { ridgeU: i === 0, overhang: 0.05, gableWall: siding });
  });
  // glass onto the atrium and the atrium itself
  glassFace(c, 0, -bv * 0.36, 0, 1, -bu * 0.32, bu * 0.32, Y0 + 0.014, Y0 + h - 0.01, rgb('#7fa8b2'), 0.55);
  glassFace(c, -bu * 0.32, 0, 1, 0, -bv * 0.36, bv * 0.1, Y0 + 0.014, Y0 + h - 0.01, rgb('#7fa8b2'), 0.55);
  glassFace(c, bu * 0.32, 0, -1, 0, -bv * 0.1, bv * 0.36, Y0 + 0.014, Y0 + h - 0.01, rgb('#7fa8b2'), 0.55);
  pad(f, -bu * 0.3, -bv * 0.34, bu * 0.3, bv * 0.1, wc(rgb('#cfc9ba')), Y0, 0.006);
  basin(c, -bu * 0.12, -bv * 0.2, bu * 0.12, -bv * 0.04, Y0 + 0.006, white, rgb('#3ac0d4'));
  tree(c, bu * 0.14, -bv * 0.14, 0.4);
  f.rbox(f.b.s, -bu * 0.3, bv * 0.1, bu * 0.3, bv * 0.1 + 0.02, Y0, 0.07, wc(siding));
  door(c, -bu * 0.58, bv * 0.12, Y0 + 0.004, 0.044, 0.07, rgb('#d98a2f'));
  lantern(c, -bu * 0.5, bv * 0.12 + 0.016, Y0 + 0.07);
  // carport
  const cu0 = bu * 0.34, cu1 = bu * 0.74, cv0 = bv * 0.18, cv1 = bv * 0.62;
  for (const [u, v] of [[cu0, cv0], [cu1, cv0], [cu0, cv1], [cu1, cv1]] as const) post(c, u, v, Y0, FLOOR_H * 0.9, white, 0.01);
  f.rbox(f.b.s, cu0 - 0.02, cv0 - 0.02, cu1 + 0.02, cv1 + 0.02, Y0 + FLOOR_H * 0.9, 0.014, wc(white), { top: wc(roof) });
  car(f, (cu0 + cu1) / 2, (cv0 + cv1) / 2, false, rgb('#3f7fa6'), Y0);
  padDrive(c, (cu0 + cu1) / 2, cv0 - 0.0, hv - 0.03, 0.12);
  detail(f, () => {
    for (let i = 0; i < 7; i++) f.box(f.b.s, -bu * 0.74 + (i * bu * 1.48) / 6, Y0 + h - 0.0, -bv * 0.78 - 0.04, 0.012, 0.012, 0.02, wc(white));
  });
  tree(c, -bu * 0.7, bv * 0.5, 0.6);
  flowerPatch(f, -bu * 0.3, bv * 0.5, 0.05, BLOOM_GOLD, LEAF);
  void hu;
}

/**
 * 35. Modern mountain lodge estate: a stone-and-timber lodge under a steep dark standing-seam gable with a fully
 * glazed front gable, a massive stone chimney, a deck with a hot tub, a guest cabin and spruce forest. Reference: Rocky
 * Mountain and Alpine contemporary lodges (generic).
 */
function buildMountainLodgeEstate(lot: Lot): void {
  const c = mk(lot, 3547);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6e9a56'));
  const stone = rgb('#a29c8e'), timber = rgb('#a06c42'), roof = rgb('#5b6268'), dark = rgb('#5a3a22');
  const u0 = -bu * 0.62, u1 = bu * 0.4, v0 = -bv * 0.8, v1 = -bv * 0.2;
  const s0 = blk(c, u0, v0, u1, v1, Y0, 1, stone, rgb('#d8d0be'), stone, 85, { wFrac: 0.3, bands: false, cornice: false });
  const t1 = blk(c, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, s0 + 0.001, 1, timber, dark, timber, 86, { wFrac: 0.3, bands: false, cornice: false });
  const rt = roofOn(c, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, t1 + 0.004, 0.16, roof, 'gable', dark, { ridgeU: false, overhang: 0.05, gableWall: timber });
  // glazed front gable in a timber frame
  const gw = (u1 - u0) * 0.4;
  f.tri(f.b.g, [-gw + (u0 + u1) / 2, t1 + 0.014, v1 + 0.0], [gw + (u0 + u1) / 2, t1 + 0.014, v1 + 0.0], [(u0 + u1) / 2, t1 + 0.16 * 0.78, v1 + 0.0], dayGlassTint(wc(rgb('#7ba4b4')), WARM_LIT, c.on && !c.boarded, 0.15), c.on && !c.boarded ? 0.6 : 0);
  for (const k of [-0.6, 0, 0.6]) f.box(f.b.s, (u0 + u1) / 2 + gw * k, Y0 + 0.02, v1 + 0.012, 0.012, t1 - Y0 + 0.02, 0.012, wc(dark));
  // chimney
  chimney(c, u1 - 0.04, v0 + 0.2, t1 - 0.04, 0.3, stone, 0.07, true);
  door(c, u0 + 0.12, v1, Y0 + 0.004, 0.05, 0.075, dark);
  lantern(c, u0 + 0.2, v1 + 0.016, Y0 + 0.08);
  // deck with hot tub
  f.rbox(f.b.s, u0, v1 + 0.004, u1, v1 + 0.14, Y0, 0.016, wc(rgb('#a98258')), { top: wc(rgb('#b8905e')) });
  basin(c, u1 - 0.14, v1 + 0.03, u1 - 0.04, v1 + 0.12, Y0 + 0.016, dark, rgb('#5ec8d8'));
  // guest cabin
  const gu0 = bu * 0.5, gu1 = Math.min(hu - 0.08, bu * 0.82);
  if (gu1 - gu0 > 0.1) {
    const gt = blk(c, gu0, -bv * 0.5, gu1, -bv * 0.12, Y0, 1, timber, dark, timber, 87, { winH: 0.04, wFrac: 0.3, bands: false });
    roofOn(c, gu0, -bv * 0.5, gu1, -bv * 0.12, gt + 0.004, 0.08, roof, 'gable', dark, { ridgeU: false, overhang: 0.03, gableWall: timber });
    chimney(c, gu1 - 0.03, -bv * 0.4, gt - 0.01, 0.1, stone, 0.03, true);
  }
  for (const [u, v] of [[-bu * 0.86, -bv * 0.9], [-bu * 0.4, -bv * 0.92], [bu * 0.1, -bv * 0.92], [bu * 0.6, -bv * 0.9], [-bu * 0.9, bv * 0.1], [bu * 0.86, bv * 0.4], [-bu * 0.8, bv * 0.6]] as const) tree(c, u, v, 0.78, true);
  rock(c, bu * 0.1, bv * 0.5, 0.06);
  rock(c, bu * 0.24, bv * 0.54, 0.04);
  f.rbox(f.b.s, -bu * 0.4, bv * 0.3, bu * 0.1, bv * 0.3 + 0.03, Y0, 0.03, wc(stone));
  padDrive(c, bu * 0.1, bv * 0.2, hv - 0.03, 0.07, rgb('#b8b0a0'));
  detail(f, () => {
    for (let i = 0; i <= 5; i++) f.box(f.b.m, u0 + ((u1 - u0) * i) / 5, Y0 + 0.016, v1 + 0.135, 0.005, 0.026, 0.005, wc(dark));
    lampPost(f, bu * 0.16, hv - 0.1, Y0, 0.075, c.on && !c.boarded);
  });
  void rt;
  void hv;
}

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  moorish_carmen_garden: 'urn pots birdbath bench',
  mughal_garden_pavilion: 'urn topiary bench rocks',
  norman_manor_keep: 'well cart barrel hay wood',
  tuscan_fattoria_farmstead: 'cart hay veg barrel urn coop',
  persian_garden_pavilion: 'urn pots bench topiary',
  chinese_scholar_estate: 'rocks urn bench topiary',
  javanese_joglo_estate: 'urn coop pots cart',
  portuguese_quinta_manor: 'urn well bench veg',
  hanok_yangban_estate: 'urn urn veg wood',
  swahili_coral_house: 'urn pots bench crates well',
  venetian_gothic_palazzetto: 'urn lamp bench topiary',
  italianate_campanile_villa: 'birdbath urn topiary bench',
  gilded_age_shingle_cottage: 'parasol bench birdbath flowers',
  beaux_arts_country_house: 'urn topiary lamp bench birdbath',
  greek_revival_plantation: 'urn bench swing veg',
  english_baroque_house: 'topiary urn birdbath bench lamp',
  jacobean_strapwork_house: 'topiary birdbath bench flowers',
  swiss_grand_chalet: 'wood veg bench butt hay',
  louisiana_raised_plantation: 'bench swing veg barrel',
  deco_seaside_villa: 'parasol planter bench lamp',
  mission_revival_hacienda: 'urn well pots bench',
  neo_gothic_castle_villa: 'well topiary lamp bench',
  dacha_estate: 'veg veg wood bbq swing picnic',
  case_study_glass_house: 'parasol planter bbq rocks bench',
  brutalist_hillside_villa: 'rocks planter parasol bench',
  desert_modern_courtyard: 'rocks bbq parasol planter',
  scandi_lakeside_modern: 'picnic wood bbq bike',
  bauhaus_white_villa: 'parasol planter bike bench',
  miami_modern_villa: 'parasol planter bbq lamp',
  brise_soleil_tropical_villa: 'parasol planter rocks urn',
  earth_sheltered_green_villa: 'veg coop butt bench',
  rammed_earth_winery_villa: 'barrel crates cart picnic',
  solar_sawtooth_eco_estate: 'veg butt bike picnic coop',
  eichler_atrium_house: 'bbq swing mail planter parasol',
  mountain_lodge_estate: 'wood firewood picnic bench barrel',
};

export const RES_VILLAS_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  // Age I (11)
  { id: 'moorish_carmen_garden', label: 'Granada Carmen Garden House', style: 'Moorish Andalusian', fn: buildMoorishCarmen, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'mughal_garden_pavilion', label: 'Mughal Char-Bagh Pavilion Estate', style: 'Mughal Garden', fn: buildMughalGardenPavilion, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'norman_manor_keep', label: 'Norman Stone Manor with Keep', style: 'Norman Romanesque', fn: buildNormanManorKeep, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'tuscan_fattoria_farmstead', label: 'Tuscan Fattoria with Dovecote Tower', style: 'Tuscan Farmstead', fn: buildTuscanFattoria, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'persian_garden_pavilion', label: 'Persian Iwan Garden Pavilion', style: 'Safavid Persian', fn: buildPersianGardenPavilion, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'chinese_scholar_estate', label: "Chinese Scholar's Courtyard Garden Estate", style: 'Jiangnan Scholar Garden', fn: buildChineseScholarEstate, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'javanese_joglo_estate', label: 'Javanese Joglo Pendopo Estate', style: 'Javanese Joglo', fn: buildJavaneseJogloEstate, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'portuguese_quinta_manor', label: 'Portuguese Quinta with Azulejo Stair', style: 'Portuguese Baroque Quinta', fn: buildPortugueseQuinta, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'hanok_yangban_estate', label: 'Korean Yangban Hanok Courtyard', style: 'Joseon Hanok', fn: buildHanokEstate, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'swahili_coral_house', label: 'Swahili Coral-Stone Merchant House', style: 'Swahili Coast', fn: buildSwahiliCoralHouse, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'venetian_gothic_palazzetto', label: 'Venetian Gothic Canal Palazzetto', style: 'Venetian Gothic', fn: buildVenetianPalazzetto, structures: ['villa'], minEra: 1, maxEra: 3 },
  // Age II (12)
  { id: 'italianate_campanile_villa', label: 'Italianate Villa with Campanile', style: 'Victorian Italianate', fn: buildItalianateVilla, structures: ['villa'], minEra: 2 },
  { id: 'gilded_age_shingle_cottage', label: 'Gilded Age Shingle Cottage Mansion', style: 'Newport Shingle Style', fn: buildGildedShingleCottage, structures: ['villa'], minEra: 2 },
  { id: 'beaux_arts_country_house', label: 'Beaux-Arts Limestone Country House', style: 'Beaux-Arts Estate', fn: buildBeauxArtsHouse, structures: ['villa'], minEra: 3 },
  { id: 'greek_revival_plantation', label: 'Greek Revival Peristyle Plantation House', style: 'Antebellum Greek Revival', fn: buildGreekRevivalPlantation, structures: ['villa'], minEra: 2 },
  { id: 'english_baroque_house', label: 'English Baroque Domed Country House', style: 'English Baroque', fn: buildEnglishBaroque, structures: ['villa'], minEra: 2 },
  { id: 'jacobean_strapwork_house', label: 'Jacobean E-Plan Brick Manor', style: 'Jacobean Manor', fn: buildJacobeanHouse, structures: ['villa'], minEra: 2 },
  { id: 'swiss_grand_chalet', label: 'Swiss Grand Chalet Villa', style: 'Alpine Chalet', fn: buildSwissGrandChalet, structures: ['villa'], minEra: 3 },
  { id: 'louisiana_raised_plantation', label: 'Louisiana Raised Gallery Plantation House', style: 'Creole Plantation', fn: buildLouisianaRaised, structures: ['villa'], minEra: 2 },
  { id: 'deco_seaside_villa', label: 'Art Deco Seaside Villa', style: 'Streamline Moderne', fn: buildDecoSeasideVilla, structures: ['villa'], minEra: 3 },
  { id: 'mission_revival_hacienda', label: 'Mission Revival Bell-Tower Hacienda', style: 'Mission Revival', fn: buildMissionRevival, structures: ['villa'], minEra: 3 },
  { id: 'neo_gothic_castle_villa', label: 'Neo-Gothic Castle Villa', style: 'Gothic Revival Castle', fn: buildNeoGothicCastleVilla, structures: ['villa'], minEra: 3 },
  { id: 'dacha_estate', label: 'Russian Log Dacha Estate', style: 'Russian Dacha', fn: buildDachaEstate, structures: ['villa'], minEra: 2 },
  // Age III (12)
  { id: 'case_study_glass_house', label: 'Case Study Steel-and-Glass House', style: 'Case Study Modernism', fn: buildCaseStudyGlassHouse, structures: ['villa'], minEra: 4 },
  { id: 'brutalist_hillside_villa', label: 'Brutalist Hillside Concrete Villa', style: 'Brutalist Estate', fn: buildBrutalistHillsideVilla, structures: ['villa'], minEra: 4 },
  { id: 'desert_modern_courtyard', label: 'Desert Modern Courtyard Estate', style: 'Desert Modernism', fn: buildDesertCourtyardHouse, structures: ['villa'], minEra: 4 },
  { id: 'scandi_lakeside_modern', label: 'Scandinavian Lakeside Boathouse Villa', style: 'Nordic Modern', fn: buildScandiLakesideModern, structures: ['villa'], minEra: 4 },
  { id: 'bauhaus_white_villa', label: 'Bauhaus White Cubic Villa', style: 'Bauhaus', fn: buildBauhausWhiteVilla, structures: ['villa'], minEra: 4 },
  { id: 'miami_modern_villa', label: 'Miami Modern Breeze-Block Villa', style: 'MiMo Resort', fn: buildMiamiModernVilla, structures: ['villa'], minEra: 4 },
  { id: 'brise_soleil_tropical_villa', label: 'Tropical Brise-Soleil Villa', style: 'Tropical Modernism', fn: buildBriseSoleilVilla, structures: ['villa'], minEra: 4 },
  { id: 'earth_sheltered_green_villa', label: 'Earth-Sheltered Green-Roof Villa', style: 'Earth-Sheltered Eco', fn: buildEarthShelteredVilla, structures: ['villa'], minEra: 5 },
  { id: 'rammed_earth_winery_villa', label: 'Rammed-Earth Winery Villa', style: 'Vineyard Modern', fn: buildRammedEarthWinery, structures: ['villa'], minEra: 5 },
  { id: 'solar_sawtooth_eco_estate', label: 'Solar Sawtooth Eco-Estate', style: 'Solar Eco Estate', fn: buildSolarSawtoothEstate, structures: ['villa'], minEra: 5 },
  { id: 'eichler_atrium_house', label: 'Mid-Century Atrium Post-and-Beam House', style: 'Mid-Century Atrium', fn: buildEichlerAtriumHouse, structures: ['villa'], minEra: 4 },
  { id: 'mountain_lodge_estate', label: 'Modern Mountain Lodge Estate', style: 'Mountain Contemporary', fn: buildMountainLodgeEstate, structures: ['villa'], minEra: 4 },
], YARDS);
