/**
 * 40 villas and grand houses ('villa'), second catalog wave. Registered via RES_VILLAS2_CATALOG.
 *
 * Eight Age I looks (timber, stone, earth, thatch and tile only), sixteen Age II looks (verandah houses, chateaux,
 * Arts-and-Crafts houses, lake lodges) and sixteen Age III looks (mid-century and contemporary estates).
 *
 * Invariants (see tools/catalog700/BRIEF.md):
 *   - Merged vertex-colour batches only (`f.b.s / g / m / e`), every vertex inside the lot, y >= 0.
 *   - Buildings use `bu / bv` (half extents clamped to 0.78) so a 3x3 lot keeps a house-sized house and grows grounds.
 *   - Ground surfaces sit on numbered layers (`ground`) so differently coloured faces never share a plane.
 *   - Powered lots glow through windows, lanterns and pools only; boarded lots emit nothing (`lit === 0`).
 *   - Random salt band: 5200-5299 (`lot.r(5200 + k)`); window seeds come from the tile position.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  detail,
  fence,
  lawn,
  mansard,
  pitchedRoof,
  steppedGable,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
} from '../kit.ts';
import { WARM_LIT, dayGlassTint } from '../world/shared.ts';
import { archFace } from '../heroKit.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, winTrim } from './resTrim.ts';

// ============================================================================
// Shared private helpers (small pieces, never whole buildings)
// ============================================================================

const SALT = 5200;
const Y0 = 0.008;
const LAYER = 0.0014;
const LANTERN_GLOW = rgb('#ffd480');
const POOL_WATER = rgb('#38b6d4');
const POND_WATER = rgb('#4a8ea0');
const POOL_E = 2.6;
const HEDGE = rgb('#3f7c35');
const LEAF = rgb('#57903c');
const GRAVEL = rgb('#d6cbb4');
const PAVING = rgb('#c9bda4');
const TIMBER = rgb('#6e4c33');
const GLASS = rgb('#5d7f96');
const IRON = rgb('#4f5862');

type UV = [number, number];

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
    seed: lot.tx * prime + lot.ty * 47,
    rr: (k: number) => lot.r(SALT + (k % 100)),
  };
}

function lawnAll(c: C, col: RGB): void {
  lawn(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, c.wc(col), 0);
}

/** Flat ground patch (kept in the far LOD). Overlapping patches must use different layers (1..8). */
function ground(c: C, u0: number, v0: number, u1: number, v1: number, col: RGB, layer = 1): void {
  if (u1 - u0 < 0.004 || v1 - v0 < 0.004) return;
  c.f.flat(c.f.b.s, u0, v0, u1, v1, Y0 + layer * LAYER, c.wc(col));
}

/** Solid box over a rect. */
function slab(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB): void {
  if (u1 - u0 < 0.003 || v1 - v0 < 0.003 || h <= 0) return;
  c.f.rbox(c.f.b.s, u0, v0, u1, v1, y, h, c.wc(col));
}

/** Oriented box between two plan points (walls on the diagonal, curved ranges, decks, beams). */
function bar(c: C, a: UV, b: UV, w: number, y: number, h: number, col: RGB, bat: 's' | 'g' | 'm' = 's', e = 0): void {
  const du = b[0] - a[0], dv = b[1] - a[1];
  const len = Math.hypot(du, dv);
  if (len < 0.004 || h <= 0.001) return;
  const nu = (-dv / len) * (w / 2), nv = (du / len) * (w / 2);
  const f = c.f, t = f.b[bat], cc = c.wc(col), y1 = y + h;
  const ap: UV = [a[0] + nu, a[1] + nv], bp: UV = [b[0] + nu, b[1] + nv];
  const am: UV = [a[0] - nu, a[1] - nv], bm: UV = [b[0] - nu, b[1] - nv];
  const side = (p: UV, q: UV, k: number): void => f.quad(t, [p[0], y, p[1]], [q[0], y, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], shade(cc, k), e);
  f.quad(t, [ap[0], y1, ap[1]], [bp[0], y1, bp[1]], [bm[0], y1, bm[1]], [am[0], y1, am[1]], cc, e);
  side(ap, bp, 0.96);
  side(bm, am, 0.88);
  side(bp, bm, 0.92);
  side(am, ap, 0.92);
}

/** Thin sloping member between two 3D points (struts, braces, blades, finials). */
function strut(c: C, a: [number, number, number], b: [number, number, number], w: number, col: RGB): void {
  const f = c.f, cc = c.wc(col);
  const du = b[0] - a[0], dv = b[2] - a[2];
  const len = Math.hypot(du, dv);
  const nu = len < 0.002 ? w / 2 : (-dv / len) * (w / 2), nv = len < 0.002 ? 0 : (du / len) * (w / 2);
  const p = (q: [number, number, number], s: number, dy: number): [number, number, number] => [q[0] + nu * s, q[1] + dy, q[2] + nv * s];
  f.quad(f.b.s, p(a, 1, 0), p(b, 1, 0), p(b, 1, w), p(a, 1, w), cc);
  f.quad(f.b.s, p(b, -1, 0), p(a, -1, 0), p(a, -1, w), p(b, -1, w), shade(cc, 0.88));
  f.quad(f.b.s, p(a, 1, w), p(b, 1, w), p(b, -1, w), p(a, -1, w), shade(cc, 1.06));
}

/** Steady architectural lantern (never flickers; dull metal when dark). */
function lantern(c: C, u: number, v: number, y: number, col: RGB = LANTERN_GLOW): void {
  if (c.on) c.f.box(c.f.b.e, u, y, v, 0.018, 0.022, 0.018, col, { e: 2.85 });
  else c.f.box(c.f.b.s, u, y, v, 0.018, 0.022, 0.018, c.wc(IRON));
}

/** Door slab proud of the front wall at v = vEdge. */
function door(c: C, u: number, vEdge: number, y: number, w: number, h: number, col: RGB): void {
  c.f.rbox(c.f.b.s, u - w / 2, vEdge + 0.005, u + w / 2, vEdge + 0.014, y, h, c.wc(col));
  doorTrimAt(c.f, u, vEdge, 0, 1, y, w, h, c.wc(col), 0.014);
}

/** Bronze-tinted glazing for rooms that should read warm after dark. */
const WARM_PANE = rgb('#8a7a62');

/**
 * Bright residential-band values, varied per opening: panes sharing one value and colour switch off together late
 * at night, and values above 0.78 mostly stay on.
 */
function homeGlow(i: number): number {
  return 0.8 + ((i * 3) % 8) * 0.01;
}

/** Standing lamp on a slim post, so the light sits in the open and not under an eave. */
function lampPost(c: C, u: number, v: number, h: number, col: RGB): void {
  slab(c, u - 0.008, v - 0.008, u + 0.008, v + 0.008, Y0, h, col);
  lantern(c, u, v, Y0 + h);
}

/** Small gabled roof dormer with a lit casement, facing front (+v) or, with `side`, facing +u. (u, v) is its face. */
function dormer(c: C, u: number, v: number, y: number, side: boolean, wall: RGB, roof: RGB, i: number): void {
  const w = 0.032, deep = 0.05;
  const u0 = side ? u - deep : u - w, u1 = side ? u : u + w;
  const v0 = side ? v - w : v - deep, v1 = side ? v + w : v;
  slab(c, u0, v0, u1, v1, y, 0.048, wall);
  roofOn(c, u0, v0, u1, v1, y + 0.048, 0.028, roof, 'gable', wall, { ridgeU: side, overhang: 0.006, gableWall: wall });
  pane(c, u, v, side ? 1 : 0, side ? 0 : 1, -0.022, 0.022, y + 0.01, y + 0.042, homeGlow(i), 0.004, WARM_PANE);
}

/** Glazed pane on a wall plane (daytime reflective, warm at night). */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, e = 0.52, off = 0.0075, base: RGB = GLASS): void {
  if (t1 - t0 < 0.004 || y1 - y0 < 0.004) return;
  const col = dayGlassTint(c.wc(base), WARM_LIT, c.on, 0.15);
  c.f.face(c.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, col, c.on ? e : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off);
}

/** Solid glazed volume with slim mullions on the front and right faces. */
function glassBox(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, frame: RGB, step = 0.08, e = 0.5): void {
  const col = dayGlassTint(c.wc(GLASS), WARM_LIT, c.on, 0.15);
  c.f.rbox(c.f.b.g, u0, v0, u1, v1, y, h, col, { e: c.on ? e : 0 });
  const fc = c.wc(frame);
  detail(c.f, () => {
    const nU = Math.max(1, Math.round((u1 - u0) / step));
    for (let i = 0; i <= nU; i++) {
      const u = u0 + 0.004 + ((u1 - u0 - 0.008) * i) / nU;
      c.f.rbox(c.f.b.m, u - 0.004, v1, u + 0.004, v1 + 0.005, y, h - 0.003, fc);
    }
    const nV = Math.max(1, Math.round((v1 - v0) / step));
    for (let i = 0; i <= nV; i++) {
      const v = v0 + 0.004 + ((v1 - v0 - 0.008) * i) / nV;
      c.f.rbox(c.f.b.m, u1, v - 0.004, u1 + 0.005, v + 0.004, y, h - 0.003, fc);
    }
  });
}

/** Swimming pool or basin with coping; glows steadily when powered. */
function pool(c: C, u0: number, v0: number, u1: number, v1: number, coping: RGB, y = Y0): void {
  slab(c, u0, v0, u1, v1, y, 0.012, coping);
  const k = Math.min(0.022, (u1 - u0) * 0.14, (v1 - v0) * 0.14);
  c.f.rbox(c.f.b.g, u0 + k, v0 + k, u1 - k, v1 - k, y + 0.0138, 0.004, c.wc(POOL_WATER), { e: c.on ? POOL_E : 0 });
}

/** Still natural water (pond, moat, lake): reflective, never glowing. */
function water(c: C, u0: number, v0: number, u1: number, v1: number, layer = 2, col: RGB = POND_WATER): void {
  if (u1 - u0 < 0.004 || v1 - v0 < 0.004) return;
  c.f.flat(c.f.b.g, u0, v0, u1, v1, Y0 + layer * LAYER, c.wc(col));
}

/**
 * Walls with window rows, no roof dressing. Ground-standing blocks are lifted by a hair per index `k` so the base
 * courses of touching wings never share a plane. Returns the top Y.
 */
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
  k: number,
  extra: Partial<Parameters<typeof windowedBlock>[7]> = {}
): number {
  const yy = y <= Y0 + 1e-6 ? y + (k % 6) * 0.0021 : y;
  return windowedBlock(
    c.f,
    u0,
    v0,
    u1,
    v1,
    yy,
    floors,
    {
      wall: c.wc(wall),
      trim: c.wc(trim),
      roof: c.wc(shade(wall, 0.8)),
      lit: c.lit,
      boarded: c.boarded,
      parapet: false,
      clutter: false,
      entrance: false,
      cornice: false,
      bands: false,
      winH: 0.05,
      ...extra,
    },
    c.seed + k * 17
  );
}

/** Hipped or gabled roof. Returns the apex Y. */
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
  o: { ridgeU?: boolean; overhang?: number; gableWall?: RGB; thickness?: number } = {}
): number {
  return pitchedRoof(c.f, u0, v0, u1, v1, y, h, c.wc(col), {
    kind,
    overhang: o.overhang ?? 0.024,
    trim: trim ? c.wc(trim) : undefined,
    gableWall: o.gableWall ? c.wc(o.gableWall) : undefined,
    ridgeU: o.ridgeU,
    ridgeCap: false,
    lit: c.lit,
    seed: c.seed,
    thickness: o.thickness,
  });
}

/** Sloping verandah roof skirting a wall rect: from yIn at the wall down to yOut at distance d. */
function skirt(c: C, u0: number, v0: number, u1: number, v1: number, yIn: number, yOut: number, d: number, col: RGB): void {
  const f = c.f, s = f.b.s, cc = c.wc(col);
  const a = u0 - d, b = v0 - d, e = u1 + d, g = v1 + d;
  f.quad(s, [a, yOut, g], [e, yOut, g], [u1, yIn, v1], [u0, yIn, v1], cc);
  f.quad(s, [e, yOut, b], [a, yOut, b], [u0, yIn, v0], [u1, yIn, v0], shade(cc, 0.9));
  f.quad(s, [e, yOut, g], [e, yOut, b], [u1, yIn, v0], [u1, yIn, v1], shade(cc, 0.95));
  f.quad(s, [a, yOut, b], [a, yOut, g], [u0, yIn, v1], [u0, yIn, v0], shade(cc, 0.88));
}

/** Slim posts round the perimeter of a rect (nU along front and back, nV along the sides). */
function posts(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, nU: number, nV: number, r: number, col: RGB): void {
  const f = c.f, cc = c.wc(col);
  for (let i = 0; i < nU; i++) {
    const u = u0 + ((u1 - u0) * i) / (nU - 1);
    f.box(f.b.s, u, y, v1, r, h, r, cc);
    f.box(f.b.s, u, y, v0, r, h, r, cc);
  }
  for (let i = 1; i < nV - 1; i++) {
    const v = v0 + ((v1 - v0) * i) / (nV - 1);
    f.box(f.b.s, u0, y, v, r, h, r, cc);
    f.box(f.b.s, u1, y, v, r, h, r, cc);
  }
}

/** Row of round columns along u at depth v. Returns the column top. */
function columns(c: C, u0: number, u1: number, v: number, y: number, h: number, n: number, r: number, col: RGB): number {
  const f = c.f, cc = c.wc(col);
  for (let i = 0; i < n; i++) {
    const u = u0 + ((u1 - u0) * i) / (n - 1);
    f.cyl(f.b.s, u, y, v, r, h, cc, 6);
    f.box(f.b.s, u, y + h - 0.007, v, r * 2.7, 0.009, r * 2.7, shade(cc, 1.05));
  }
  return y + h + 0.002;
}

const TREE_SPOTS = new WeakMap<Frame, [number, number, number][]>();

function tint(u: number, v: number): number {
  const x = Math.sin(u * 12.9898 + v * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** A tree that skips itself when its crown would overlap an earlier one. */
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

/** Palm: slim trunk plus a flattened frond crown. */
function palm(c: C, u0: number, v0: number, h: number): void {
  const f = c.f;
  const u = Math.max(-c.hu + 0.095, Math.min(c.hu - 0.095, u0));
  const v = Math.max(-c.hv + 0.095, Math.min(c.hv - 0.095, v0));
  f.cyl(f.b.s, u, Y0, v, 0.009, h, c.wc(rgb('#8a6a48')), 5, 0.006);
  f.dome(f.b.s, u, Y0 + h - 0.008, v, 0.068, c.wc(rgb('#4c9a46')), 7, 2, 0.34);
  f.dome(f.b.s, u, Y0 + h + 0.006, v, 0.038, c.wc(rgb('#63ad54')), 6, 2, 0.5);
}

/** Larger lots: a planted belt round the grounds (broadleaf, conifer or palm). */
function belt(c: C, kind: 'oak' | 'pine' | 'palm', s = 0.6): void {
  if (c.hu < 0.9) return;
  const u = c.hu - 0.14, v = c.hv - 0.14;
  const n = Math.round(c.hu * 4);
  const plant = (a: number, b: number): void => {
    if (kind === 'palm') palm(c, a, b, 0.14 + s * 0.14 + tint(a, b) * 0.06);
    else tree(c, a, b, s * (0.86 + tint(a, b) * 0.3), kind === 'pine');
  };
  for (let i = 0; i < n; i++) {
    const t = -1 + (2 * i) / (n - 1);
    plant(t * u, -v);
    if (Math.abs(t) < 0.99) {
      plant(-u, t * v);
      plant(u, t * v);
    }
  }
  plant(-u, v);
  plant(u, v);
}

/** Near-only rounded shrubs / flower clumps along a line. */
function clumps(c: C, a: UV, b: UV, n: number, r: number, col: RGB, alt: RGB = col): void {
  detail(c.f, () => {
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      c.f.dome(c.f.b.s, a[0] + (b[0] - a[0]) * t, Y0, a[1] + (b[1] - a[1]) * t, r, c.wc(i % 2 ? alt : col), 5, 2, 0.95);
    }
  });
}

/** Perimeter wall with a front gate gap. */
function yardWall(c: C, u0: number, v0: number, u1: number, v1: number, h: number, th: number, col: RGB, cap: RGB, gap: number): void {
  const seg = (a0: number, b0: number, a1: number, b1: number): void => {
    if (a1 - a0 < 0.006 || b1 - b0 < 0.006) return;
    slab(c, a0, b0, a1, b1, Y0, h, col);
    slab(c, a0 - 0.004, b0 - 0.004, a1 + 0.004, b1 + 0.004, Y0 + h, 0.008, cap);
  };
  seg(u0, v0, u0 + th, v1);
  seg(u1 - th, v0, u1, v1);
  seg(u0 + th + 0.008, v0, u1 - th - 0.008, v0 + th);
  if (gap > 0) {
    seg(u0 + th + 0.008, v1 - th, -gap / 2, v1);
    seg(gap / 2, v1 - th, u1 - th - 0.008, v1);
  } else seg(u0 + th + 0.008, v1 - th, u1 - th - 0.008, v1);
}

/** Chimney shaft with a cap and pots. */
function chimney(c: C, u: number, v: number, y: number, h: number, col: RGB, w = 0.036): void {
  const f = c.f;
  const cc = c.wc(col);
  f.box(f.b.s, u, y, v, w, h, w, cc, { top: shade(cc, 0.85) });
  f.box(f.b.s, u, y + h, v, w + 0.012, 0.012, w + 0.012, shade(cc, 1.14));
  detail(f, () => f.cyl(f.b.s, u, y + h + 0.012, v, w * 0.24, 0.018, c.wc(rgb('#b86042')), 6));
}

/** Parked car seen from above (near-only). */
function coupe(c: C, u: number, v: number, col: RGB, alongV = true, y = Y0): void {
  const su = alongV ? 0.052 : 0.104, sv = alongV ? 0.104 : 0.052;
  detail(c.f, () => {
    c.f.box(c.f.b.s, u, y + 0.008, v, su, 0.02, sv, c.wc(col));
    c.f.box(c.f.b.g, u, y + 0.028, v, su * 0.82, 0.016, sv * (alongV ? 0.5 : 0.82), c.wc(rgb('#33485a')));
  });
}

// ============================================================================
// AGE I (8): timber, stone, earth, thatch and tile
// ============================================================================

/** Studs between the window bays of a half-timbered front. */
function studs(c: C, u0: number, u1: number, v: number, y0: number, y1: number, col: RGB): void {
  const bays = Math.max(1, Math.round((u1 - u0) / 0.1));
  detail(c.f, () => {
    for (let i = 0; i <= bays; i++) {
      const u = u0 + 0.006 + ((u1 - u0 - 0.012) * i) / bays;
      c.f.face(c.f.b.s, u, v, 0, 1, -0.0045, 0.0045, y0, y1, c.wc(col), 0, 0.0045);
    }
  });
}

/** Moated manor: stone-and-timber ranges round a court on an island, with a gate tower and a bridge (cf. Ightham Mote). */
function buildMoatedManor(lot: Lot): void {
  const c = mk(lot, 5201);
  const { f, bu, hu, hv, wc } = c;
  lawnAll(c, rgb('#668f48'));
  const stone = rgb('#b9ab8c'), cream = rgb('#f0e6cc'), beam = rgb('#5d4030'), tile = rgb('#a9553a');
  const m = Math.min(hu - 0.03, hv - 0.03, bu * 0.95);
  const i = m - 0.085;
  water(c, -m, i, m, m);
  water(c, -m, -m, m, -i);
  water(c, -m, -i, -i, i);
  water(c, i, -i, m, i);
  yardWall(c, -i - 0.004, -i - 0.004, i + 0.004, i + 0.004, 0.018, 0.012, shade(stone, 0.9), stone, 0.11);
  const a = i - 0.028;
  // two-storey ranges: stone below, jettied timber frame above
  const range = (u0: number, v0: number, u1: number, v1: number, k: number, ridgeU: boolean, front: boolean): void => {
    const t = blk(c, u0, v0, u1, v1, Y0, 1, stone, shade(stone, 1.1), k, { wFrac: 0.34 });
    const t2 = blk(c, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, t, 1, cream, beam, k + 1, { wFrac: 0.42 });
    if (front) studs(c, u0 - 0.01, u1 + 0.01, v1 + 0.01, t + 0.028, t2 - 0.004, beam);
    roofOn(c, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, t2 + 0.003, 0.07, tile, 'gable', beam, { ridgeU, overhang: 0.014, gableWall: cream });
  };
  range(-a, -a, a, -a + 0.14, 1, true, true);
  range(-a, -a + 0.19, -a + 0.12, a - 0.17, 2, false, false);
  range(a - 0.12, -a + 0.19, a, a - 0.17, 3, false, false);
  range(-a, a - 0.12, -0.092, a, 4, true, true);
  range(0.092, a - 0.12, a, a, 5, true, true);
  // gate tower and its pyramid roof
  const tw = 0.066;
  const tt = blk(c, -tw, a - 0.125, tw, a + 0.006, Y0, 3, stone, shade(stone, 1.15), 6, { wFrac: 0.34, cornice: true, corniceOut: 0.012 });
  roofOn(c, -tw, a - 0.125, tw, a + 0.006, tt + 0.003, 0.11, tile, 'hip', beam, { overhang: 0.02 });
  archFace(f, f.b.s, 0, a + 0.006, 0, 1, 0, 0.032, Y0 + 0.01, Y0 + 0.1, wc(rgb('#4a3020')), 0, 0.009, 6);
  lantern(c, -0.05, a + 0.02, Y0 + 0.1);
  chimney(c, -a * 0.6, -a + 0.035, Y0 + 0.26, 0.1, rgb('#a4593f'));
  chimney(c, a * 0.55, -a + 0.035, Y0 + 0.26, 0.1, rgb('#a4593f'));
  // stone bridge over the moat
  slab(c, -0.048, a + 0.016, 0.048, m + 0.008, Y0 + 0.006, 0.014, shade(stone, 1.04));
  detail(f, () => {
    for (const s of [-1, 1]) slab(c, s * 0.048 - 0.006, i, s * 0.048 + 0.006, m + 0.006, Y0 + 0.02, 0.022, stone);
  });
  belt(c, 'oak', 0.65);
}

/** Northern Chinese courtyard mansion: grey brick halls, vermilion columns and gate, a moon-gate screen. */
function buildMoonGateMansion(lot: Lot): void {
  const c = mk(lot, 5203);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#9a958a'));
  const brick = rgb('#a5a7a6'), white = rgb('#ece8dc'), tile = rgb('#5d6670'), red = rgb('#b23a2c'), gold = rgb('#d9ac3c');
  const u = bu * 0.9, v = bv * 0.9;
  ground(c, -u + 0.04, -v + 0.3, u - 0.04, v - 0.04, rgb('#c3bcab'), 1);
  yardWall(c, -u, -v, u, v, 0.09, 0.022, brick, tile, 0.14);
  // swallowtail ridge ornaments
  const horns = (u0: number, u1: number, vm: number, y: number): void => {
    for (const s of [-1, 1]) {
      const eu = s < 0 ? u0 : u1;
      strut(c, [eu - s * 0.035, y - 0.012, vm], [eu + s * 0.022, y + 0.022, vm], 0.012, shade(tile, 0.8));
    }
  };
  // main hall with a colonnaded front
  const mu = u * 0.62, mv0 = -v + 0.04, mv1 = -v + 0.24;
  slab(c, -mu - 0.02, mv0 - 0.01, mu + 0.02, mv1 + 0.06, Y0, 0.024, white);
  const t = blk(c, -mu, mv0, mu, mv1, Y0 + 0.024, 1, white, red, 1, { wFrac: 0.6, winH: 0.06 });
  columns(c, -mu + 0.02, mu - 0.02, mv1 + 0.042, Y0 + 0.024, t - Y0 - 0.03, 6, 0.009, red);
  slab(c, -mu, mv1 + 0.028, mu, mv1 + 0.056, t - 0.006, 0.014, red);
  const ry = roofOn(c, -mu, mv0, mu, mv1 + 0.04, t + 0.012, 0.11, tile, 'gable', shade(tile, 0.75), { ridgeU: true, overhang: 0.036, gableWall: brick });
  horns(-mu - 0.02, mu + 0.02, (mv0 + mv1 + 0.04) / 2, ry);
  // side wings
  for (const [s, k] of [[-1, 2], [1, 3]] as const) {
    const w0 = s < 0 ? -u + 0.045 : u - 0.165, w1 = w0 + 0.12;
    const tw = blk(c, w0, -v + 0.34, w1, v - 0.2, Y0, 1, brick, red, k, { wFrac: 0.5 });
    roofOn(c, w0, -v + 0.34, w1, v - 0.2, tw + 0.003, 0.065, tile, 'gable', shade(tile, 0.75), { ridgeU: false, overhang: 0.018, gableWall: brick });
  }
  // front gatehouse in the wall
  slab(c, -0.11, v - 0.09, -0.052, v + 0.008, Y0, 0.14, brick);
  slab(c, 0.052, v - 0.09, 0.11, v + 0.008, Y0, 0.14, brick);
  slab(c, -0.052, v - 0.05, 0.052, v - 0.036, Y0, 0.104, red);
  slab(c, -0.052, v - 0.07, 0.052, v - 0.004, Y0 + 0.11, 0.022, gold);
  const gy = roofOn(c, -0.11, v - 0.09, 0.11, v - 0.008, Y0 + 0.144, 0.055, tile, 'gable', shade(tile, 0.75), { ridgeU: true, overhang: 0.012, gableWall: brick });
  horns(-0.11, 0.11, v - 0.049, gy);
  lantern(c, -0.038, v - 0.018, Y0 + 0.078, rgb('#ff6a3a'));
  lantern(c, 0.038, v - 0.018, Y0 + 0.078, rgb('#ff6a3a'));
  // moon-gate spirit screen
  const sv = v - 0.2;
  slab(c, -0.11, sv - 0.014, 0.11, sv + 0.014, Y0, 0.13, white);
  slab(c, -0.122, sv - 0.022, 0.122, sv + 0.022, Y0 + 0.13, 0.016, tile);
  const ring = (r: number, col: RGB, off: number): void => {
    for (let n = 0; n < 12; n++) {
      const a0 = (n / 12) * Math.PI * 2, a1 = ((n + 1) / 12) * Math.PI * 2;
      const z = sv + 0.014 + off;
      f.tri(f.b.s, [0, Y0 + 0.068, z], [Math.cos(a0) * r, Y0 + 0.068 + Math.sin(a0) * r, z], [Math.cos(a1) * r, Y0 + 0.068 + Math.sin(a1) * r, z], wc(col));
    }
  };
  ring(0.052, tile, 0.002);
  ring(0.038, rgb('#3f6b3a'), 0.004);
  tree(c, -u * 0.34, v * 0.14, 0.45);
  tree(c, u * 0.34, v * 0.14, 0.45);
  clumps(c, [-hu + 0.06, hv - 0.035], [-0.18, hv - 0.035], 4, 0.014, HEDGE);
  clumps(c, [0.18, hv - 0.035], [hu - 0.06, hv - 0.035], 4, 0.014, HEDGE);
  belt(c, 'oak', 0.55);
}

/** Samurai residence: a long gatehouse with a black lattice skirt, a hip-and-gable house and a raked gravel garden. */
function buildSamuraiResidence(lot: Lot): void {
  const c = mk(lot, 5207);
  const { f, bu, bv, wc } = c;
  lawnAll(c, rgb('#77945a'));
  const plaster = rgb('#f1eee4'), black = rgb('#46505c'), tile = rgb('#59636d'), wood = rgb('#76543a');
  const u = bu * 0.92, v = bv * 0.92;
  ground(c, -u, -v, u, v, rgb('#d7d0bb'), 1);
  for (let i = 0; i < 6; i++) ground(c, u * 0.08, -0.1 + i * 0.045, u - 0.04, -0.086 + i * 0.045, rgb('#bdb59d'), 2);
  // nagayamon gatehouse across the front, open gate in the middle
  for (const [s, k] of [[-1, 1], [1, 2]] as const) {
    const a0 = s < 0 ? -u : 0.085, a1 = s < 0 ? -0.085 : u;
    const t = blk(c, a0, v - 0.11, a1, v, Y0, 1, plaster, black, k, { wFrac: 0.3, winH: 0.03 });
    slab(c, a0 - 0.008, v - 0.118, a1 + 0.008, v + 0.008, Y0 + 0.012, 0.042, black);
    detail(f, () => {
      const n = Math.max(3, Math.round((a1 - a0) / 0.05));
      for (let i = 0; i < n; i++) {
        const cu = a0 + ((i + 0.5) / n) * (a1 - a0);
        f.tri(f.b.s, [cu - 0.012, Y0 + 0.033, v + 0.0105], [cu, Y0 + 0.02, v + 0.0105], [cu + 0.012, Y0 + 0.033, v + 0.0105], wc(plaster));
        f.tri(f.b.s, [cu + 0.012, Y0 + 0.033, v + 0.0105], [cu, Y0 + 0.046, v + 0.0105], [cu - 0.012, Y0 + 0.033, v + 0.0105], wc(plaster));
      }
    });
    roofOn(c, a0, v - 0.11, a1, v, t + 0.004, 0.055, tile, 'hip', shade(tile, 0.78), { ridgeU: true, overhang: 0.02 });
  }
  slab(c, -0.085, v - 0.075, -0.068, v - 0.02, Y0, 0.15, wood);
  slab(c, 0.068, v - 0.075, 0.085, v - 0.02, Y0, 0.15, wood);
  slab(c, -0.062, v - 0.056, 0.062, v - 0.042, Y0, 0.095, shade(wood, 0.72));
  roofOn(c, -0.092, v - 0.095, 0.092, v - 0.006, Y0 + 0.152, 0.06, tile, 'gable', wood, { ridgeU: true, overhang: 0.014, gableWall: wood });
  // main house: raised timber floor, hip skirt and a small gable above (irimoya)
  const a0 = -u + 0.06, a1 = u * 0.36, b0 = -v + 0.05, b1 = -v + 0.36;
  slab(c, a0 - 0.036, b0 - 0.02, a1 + 0.036, b1 + 0.05, Y0, 0.024, wood);
  const t = blk(c, a0, b0, a1, b1, Y0 + 0.024, 1, plaster, wood, 3, { wFrac: 0.74, winH: 0.07 });
  posts(c, a0 - 0.024, b0, a1 + 0.024, b1 + 0.038, Y0 + 0.024, t - Y0 - 0.026, 6, 3, 0.01, wood);
  skirt(c, a0 + 0.04, b0 + 0.05, a1 - 0.04, b1 - 0.05, t + 0.07, t - 0.002, 0.09, tile);
  roofOn(c, a0 + 0.04, b0 + 0.05, a1 - 0.04, b1 - 0.05, t + 0.071, 0.075, tile, 'gable', shade(tile, 0.7), { ridgeU: true, overhang: 0.016, gableWall: plaster });
  lantern(c, a1 + 0.024, b1 + 0.038, t - 0.034);
  // stones, moss and a pine
  for (const [du, dv, r] of [[0.66, -0.34, 0.036], [0.58, -0.22, 0.022], [0.4, 0.3, 0.028]] as const) {
    f.dome(f.b.s, du * u, Y0 + 0.002, dv * v, r, wc(rgb('#7f7a70')), 6, 2, 0.8);
  }
  tree(c, u * 0.7, -v * 0.66, 0.62, true);
  tree(c, -u * 0.62, v * 0.28, 0.5, true);
  lantern(c, u * 0.22, v * 0.24, Y0 + 0.03);
  belt(c, 'pine', 0.62);
}

/** Maya palace house: a long stuccoed range on a stepped platform, corbel-arched doorways and a lattice roof comb. */
function buildMayaPalace(lot: Lot): void {
  const c = mk(lot, 5209);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5f8f46'));
  const lime = rgb('#e9dfc4'), stone = rgb('#b3a88c'), red = rgb('#a9402f'), dark = rgb('#3a2e28'), jade = rgb('#3f8a78');
  const s = f.b.s;
  const u = bu * 0.84, v0 = -bv * 0.78, v1 = -bv * 0.02;
  slab(c, -u, v0, u, v1, Y0, 0.05, stone);
  slab(c, -u + 0.04, v0 + 0.03, u - 0.04, v1 - 0.04, Y0 + 0.05, 0.045, shade(stone, 1.08));
  const y = Y0 + 0.095;
  // broad front stair
  for (let i = 0; i < 6; i++) slab(c, -bu * 0.24, v1 - 0.04 + 0.004 + i * 0.022, bu * 0.24, v1 - 0.018 + i * 0.022, Y0, 0.095 - i * 0.015, i % 2 ? lime : stone);
  // palace range with red dado, moulding and painted frieze
  const a = u - 0.1, b0 = v0 + 0.07, b1 = v1 - 0.12;
  slab(c, -a, b0, a, b1, y, 0.13, lime);
  slab(c, -a - 0.006, b0 - 0.006, a + 0.006, b1 + 0.006, y, 0.02, red);
  slab(c, -a - 0.018, b0 - 0.018, a + 0.018, b1 + 0.018, y + 0.13, 0.018, stone);
  slab(c, -a - 0.004, b0 - 0.004, a + 0.004, b1 + 0.004, y + 0.148, 0.05, red);
  slab(c, -a - 0.022, b0 - 0.022, a + 0.022, b1 + 0.022, y + 0.198, 0.018, lime);
  // firelit openings (dark recesses when unpowered)
  const door0 = c.on ? f.b.g : s;
  const doorCol = dayGlassTint(wc(dark), WARM_LIT, c.on, 0.15);
  [0.3, 0.7].forEach((k, i) => {
    const x = a + 0.008, z = b0 + (b1 - b0) * k;
    const e = c.on ? homeGlow(i + 5) : 0;
    f.quad(door0, [x, y + 0.022, z + 0.024], [x, y + 0.022, z - 0.024], [x, y + 0.08, z - 0.024], [x, y + 0.08, z + 0.024], doorCol, e);
    f.tri(door0, [x, y + 0.08, z + 0.024], [x, y + 0.08, z - 0.024], [x, y + 0.122, z], doorCol, e);
  });
  for (let i = 0; i < 5; i++) {
    const x = -a + ((i + 0.5) / 5) * a * 2;
    // corbel-arched doorway: straight jambs and a pointed top
    const z = b1 + 0.008;
    const e = c.on ? homeGlow(i) : 0;
    f.quad(door0, [x - 0.028, y + 0.022, z], [x + 0.028, y + 0.022, z], [x + 0.028, y + 0.08, z], [x - 0.028, y + 0.08, z], doorCol, e);
    f.tri(door0, [x - 0.028, y + 0.08, z], [x + 0.028, y + 0.08, z], [x, y + 0.122, z], doorCol, e);
    // mask blocks on the frieze
    slab(c, x - 0.024, b1 + 0.004, x + 0.024, b1 + 0.016, y + 0.157, 0.032, i % 2 ? jade : lime);
  }
  // lattice roof comb
  const cz = (b0 + b1) / 2 - 0.03;
  let yy = y + 0.216;
  for (let j = 0; j < 3; j++) {
    const w = a * (0.62 - j * 0.1);
    slab(c, -w, cz - 0.022, w, cz + 0.022, yy, 0.018, lime);
    const n = 6 - j;
    for (let i = 0; i < n; i++) {
      const x = -w + 0.016 + ((w * 2 - 0.032) * i) / (n - 1);
      slab(c, x - 0.012, cz - 0.016, x + 0.012, cz + 0.016, yy + 0.018, 0.048, j === 1 ? red : stone);
    }
    yy += 0.066;
  }
  slab(c, -a * 0.36, cz - 0.022, a * 0.36, cz + 0.022, yy, 0.02, lime);
  for (const k of [-1, 0, 1]) slab(c, k * a * 0.26 - 0.016, cz - 0.012, k * a * 0.26 + 0.016, cz + 0.012, yy + 0.02, k === 0 ? 0.052 : 0.032, jade);
  // braziers, stela and round altar
  for (const k of [-1, 1]) {
    slab(c, k * bu * 0.34 - 0.022, v1 - 0.03, k * bu * 0.34 + 0.022, v1 + 0.014, Y0, 0.105, stone);
    lantern(c, k * bu * 0.34, v1 - 0.008, Y0 + 0.105, rgb('#ff8a30'));
  }
  ground(c, -bu * 0.8, v1 + 0.12, bu * 0.8, bv * 0.72, rgb('#d8ccaa'), 1);
  slab(c, -bu * 0.55, bv * 0.38, -bu * 0.45, bv * 0.44, Y0, 0.17, stone);
  slab(c, -bu * 0.534, bv * 0.44, -bu * 0.466, bv * 0.452, Y0 + 0.03, 0.11, red);
  f.cyl(s, -bu * 0.5, Y0, bv * 0.6, 0.05, 0.03, wc(stone), 10, 0.05, wc(lime));
  f.cyl(s, bu * 0.5, Y0, bv * 0.5, 0.07, 0.022, wc(stone), 12, 0.07, wc(red));
  ground(c, -0.06, bv * 0.72, 0.06, hv - 0.03, rgb('#d8ccaa'), 2);
  for (const [du, dv, sz] of [[-0.86, -0.86, 0.8], [0.86, -0.86, 0.75], [-0.86, 0.3, 0.55], [0.86, 0.14, 0.6], [-0.78, 0.82, 0.5]] as const) tree(c, du * bu, dv * bv, sz);
  palm(c, bu * 0.76, bv * 0.72, 0.24);
  palm(c, bu * 0.4, bv * 0.82, 0.18);
  belt(c, 'oak', 0.9);
}

/** Scottish tower house: tall harled walls, corbelled corner turrets and crow-stepped gables (cf. Craigievar). */
function buildHarledTowerHouse(lot: Lot): void {
  const c = mk(lot, 5213);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5f8748'));
  const harl = rgb('#e7b59c'), dress = rgb('#f1e4d0'), slate = rgb('#6a7280');
  const u0 = -bu * 0.5, u1 = bu * 0.12, v0 = -bv * 0.6, v1 = -bv * 0.02;
  const top = blk(c, u0, v0, u1, v1, Y0, 4, harl, dress, 1, { wFrac: 0.3, winH: 0.042 });
  slab(c, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, top - 0.008, 0.02, dress);
  const ry = roofOn(c, u0, v0, u1, v1, top + 0.016, 0.14, slate, 'gable', dress, { ridgeU: false, overhang: 0.006, gableWall: harl });
  steppedGable(f, u0, u1, v1, top + 0.016, 0.145, wc(harl), wc(dress), 5);
  // lower jamb (the L wing)
  const j0 = u1, j1 = bu * 0.66, k0 = -bv * 0.56, k1 = -bv * 0.18;
  const jt = blk(c, j0 + 0.004, k0, j1, k1, Y0, 2, harl, dress, 2, { wFrac: 0.3, winH: 0.042 });
  roofOn(c, j0 + 0.004, k0, j1, k1, jt + 0.004, 0.11, slate, 'gable', dress, { ridgeU: true, overhang: 0.012, gableWall: harl });
  // corbelled turrets with candle-snuffer roofs
  for (const [tu, tv] of [[u0, v1], [u0, v0], [u1, v0]] as const) {
    const y = top - 0.11;
    f.cyl(f.b.s, tu, y - 0.05, tv, 0.02, 0.05, wc(dress), 8, 0.056);
    f.cyl(f.b.s, tu, y, tv, 0.054, 0.15, wc(harl), 8, 0.054);
    f.cyl(f.b.s, tu, y + 0.15, tv, 0.064, 0.016, wc(dress), 8, 0.064);
    f.cyl(f.b.s, tu, y + 0.166, tv, 0.064, 0.13, wc(slate), 8, 0.001);
    const r = 0.0535;
    pane(c, tu, tv + r, 0, 1, -0.012, 0.012, y + 0.05, y + 0.1, 0.55, 0.002);
  }
  chimney(c, u1 - 0.07, v0 + 0.05, ry - 0.06, 0.09, harl, 0.04);
  door(c, u1 - 0.07, v1, Y0 + 0.004, 0.056, 0.085, rgb('#4f3526'));
  lantern(c, u1 - 0.02, v1 + 0.016, Y0 + 0.09);
  // barmkin wall, cobbles and yews
  yardWall(c, -bu * 0.86, -bv * 0.8, bu * 0.86, bv * 0.5, 0.055, 0.02, shade(harl, 0.78), dress, 0.18);
  ground(c, -0.09, v1 + 0.02, 0.09, hv - 0.03, rgb('#a79c8a'), 1);
  for (const s of [-1, 1]) {
    tree(c, s * bu * 0.6, bv * 0.22, 0.45, true);
    clumps(c, [s * 0.14, bv * 0.66], [s * bu * 0.8, bv * 0.66], 5, 0.02, rgb('#8a5a8c'), rgb('#6f8a4a'));
  }
  belt(c, 'pine', 0.72);
}

/** Atlas kasbah: rammed-earth block with four tapering corner towers, stepped merlons and a palm grove. */
function buildAtlasKasbah(lot: Lot): void {
  const c = mk(lot, 5217);
  const { f, bu, bv, wc } = c;
  lawnAll(c, rgb('#d0a771'));
  const earth = rgb('#c4824f'), pale = rgb('#eccf9d'), dark = rgb('#5b3a26');
  const u = bu * 0.58, v0 = -bv * 0.74, v1 = bv * 0.2;
  const t = blk(c, -u + 0.05, v0 + 0.05, u - 0.05, v1 - 0.05, Y0, 2, earth, shade(earth, 0.9), 1, { wFrac: 0.2, winH: 0.038 });
  slab(c, -u + 0.038, v0 + 0.038, u - 0.038, v1 - 0.038, t, 0.02, pale);
  ground(c, -u + 0.1, v0 + 0.1, u - 0.1, v1 - 0.1, rgb('#d8a870'), 1);
  slab(c, -u * 0.34, v0 + 0.11, u * 0.34, (v0 + v1) / 2, t + 0.02, 0.07, earth);
  slab(c, -u * 0.34 - 0.01, v0 + 0.1, u * 0.34 + 0.01, (v0 + v1) / 2 + 0.01, t + 0.09, 0.014, pale);
  // four tapering towers with decorated crowns
  let k = 2;
  for (const su of [-1, 1]) {
    for (const vv of [v0 + 0.065, v1 - 0.065]) {
      const cu = su * (u - 0.065);
      const low = blk(c, cu - 0.075, vv - 0.075, cu + 0.075, vv + 0.075, Y0, 2, earth, shade(earth, 0.9), k, { wFrac: 0.18, winH: 0.034 });
      const hi = blk(c, cu - 0.064, vv - 0.064, cu + 0.064, vv + 0.064, low, 1, shade(earth, 1.05), pale, k + 1, { wFrac: 0.24, winH: 0.036 });
      slab(c, cu - 0.072, vv - 0.072, cu + 0.072, vv + 0.072, hi, 0.018, pale);
      for (const du of [-1, 1]) {
        for (const dv of [-1, 1]) {
          f.box(f.b.s, cu + du * 0.052, hi + 0.018, vv + dv * 0.052, 0.03, 0.028, 0.03, wc(earth));
          f.box(f.b.s, cu + du * 0.052, hi + 0.046, vv + dv * 0.052, 0.016, 0.022, 0.016, wc(pale));
        }
      }
      detail(f, () => {
        for (let i = -1; i <= 1; i++) {
          const x = cu + i * 0.038, z = vv + 0.0655;
          f.tri(f.b.s, [x - 0.015, hi - 0.03, z], [x, hi - 0.046, z], [x + 0.015, hi - 0.03, z], wc(dark));
          f.tri(f.b.s, [x + 0.015, hi - 0.03, z], [x, hi - 0.014, z], [x - 0.015, hi - 0.03, z], wc(dark));
        }
      });
      k += 2;
    }
  }
  // arched doorway
  slab(c, -0.075, v1 - 0.06, 0.075, v1 - 0.02, Y0, t - Y0 + 0.05, pale);
  archFace(f, f.b.s, 0, v1 - 0.02, 0, 1, 0, 0.04, Y0 + 0.004, Y0 + 0.13, wc(dark), 0, 0.004, 8);
  lantern(c, -0.062, v1 - 0.006, Y0 + 0.11);
  // irrigation channel and palms
  water(c, -bu * 0.86, bv * 0.42, bu * 0.86, bv * 0.47);
  water(c, -0.02, v1, 0.02, bv * 0.42);
  for (const [du, dv, h] of [[-0.66, 0.64, 0.2], [-0.3, 0.74, 0.16], [0.34, 0.66, 0.22], [0.72, 0.72, 0.17], [0.8, 0.12, 0.2]] as const) palm(c, du * bu, dv * bv, h);
  belt(c, 'palm', 0.6);
  clumps(c, [-bu * 0.8, bv * 0.54], [-0.1, bv * 0.54], 6, 0.018, rgb('#7b9a48'));
}

/** Minoan hill villa: stepped flat-roofed storeys, red columns that widen upward and stone horns along the roofs. */
function buildMinoanVilla(lot: Lot): void {
  const c = mk(lot, 5219);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#94a358'));
  const cream = rgb('#f0ddb4'), red = rgb('#b8402c'), black = rgb('#3f3a3c'), blue = rgb('#3f7fb0'), stone = rgb('#c2ae8a');
  const s = f.b.s;
  const base = Y0 + 0.03;
  slab(c, -bu * 0.88, -bv * 0.8, bu * 0.5, bv * 0.06, Y0, 0.03, stone);
  /** Storey with a painted frieze and an overhanging flat roof; returns the roof top. */
  const storey = (a0: number, b0: number, a1: number, b1: number, y: number, h: number, frieze: RGB): number => {
    slab(c, a0, b0, a1, b1, y, h, cream);
    slab(c, a0 - 0.006, b0 - 0.006, a1 + 0.006, b1 + 0.006, y + h - 0.028, 0.016, frieze);
    slab(c, a0 - 0.016, b0 - 0.016, a1 + 0.016, b1 + 0.016, y + h, 0.018, stone);
    const n = Math.max(2, Math.round((a1 - a0) / 0.11));
    for (let i = 0; i < n; i++) {
      const x = a0 + ((i + 0.5) / n) * (a1 - a0);
      pane(c, x, b1, 0, 1, -0.018, 0.018, y + 0.028, y + h - 0.04, 0.5);
    }
    return y + h + 0.018;
  };
  /** Columns that taper downward, with black cushion capitals. */
  const colonnade = (a0: number, a1: number, z: number, y: number, h: number, n: number): void => {
    for (let i = 0; i < n; i++) {
      const x = a0 + ((a1 - a0) * i) / (n - 1);
      f.cyl(s, x, y, z, 0.009, h - 0.016, wc(red), 8, 0.015);
      f.cyl(s, x, y + h - 0.016, z, 0.022, 0.009, wc(black), 8, 0.022);
      slab(c, x - 0.022, z - 0.022, x + 0.022, z + 0.022, y + h - 0.007, 0.007, black);
    }
  };
  /** Horns of consecration: a plinth with two upswept points. */
  const horns = (x: number, z: number, y: number): void => {
    slab(c, x - 0.036, z - 0.011, x + 0.036, z + 0.011, y, 0.014, cream);
    for (const k of [-1, 1]) {
      slab(c, x + k * 0.026 - 0.009, z - 0.008, x + k * 0.026 + 0.009, z + 0.008, y + 0.014, 0.018, cream);
      slab(c, x + k * 0.031 - 0.0045, z - 0.006, x + k * 0.031 + 0.0045, z + 0.006, y + 0.032, 0.018, cream);
    }
  };
  // ground storey and its porch
  const t1 = storey(-bu * 0.8, -bv * 0.74, bu * 0.44, -bv * 0.24, base, 0.14, red);
  colonnade(-bu * 0.74, bu * 0.38, -bv * 0.07, base, 0.14, 6);
  slab(c, -bu * 0.8, -bv * 0.24 + 0.018, bu * 0.44, -bv * 0.02, base + 0.14, 0.018, red);
  // upper storeys step back
  const t2 = storey(-bu * 0.74, -bv * 0.7, bu * 0.06, -bv * 0.44, t1, 0.13, blue);
  colonnade(-bu * 0.68, 0, -bv * 0.31, t1, 0.12, 4);
  slab(c, -bu * 0.74, -bv * 0.44 + 0.018, bu * 0.06, -bv * 0.27, t1 + 0.12, 0.016, red);
  const t3 = storey(-bu * 0.68, -bv * 0.66, -bu * 0.3, -bv * 0.5, t2, 0.1, red);
  horns(-bu * 0.49, -bv * 0.58, t3);
  horns(-bu * 0.1, -bv * 0.48, t2);
  horns(bu * 0.26, -bv * 0.3, t1);
  // storeroom wing with great clay jars in front
  const tw = storey(bu * 0.58, -bv * 0.74, bu * 0.86, bv * 0.2, Y0, 0.11, red);
  horns(bu * 0.72, bv * 0.14, tw);
  for (let i = 0; i < 4; i++) {
    const x = bu * 0.5, z = bv * (0.16 + i * 0.13);
    f.cyl(s, x, Y0, z, 0.016, 0.03, wc(rgb('#c4703c')), 8, 0.028);
    f.cyl(s, x, Y0 + 0.03, z, 0.028, 0.028, wc(rgb('#c4703c')), 8, 0.013);
    f.cyl(s, x, Y0 + 0.058, z, 0.017, 0.008, wc(rgb('#8f4a2a')), 8, 0.017);
  }
  // broad stair up to the porch, paved court and altar
  for (let i = 0; i < 3; i++) slab(c, -bu * 0.34, bv * 0.06 + 0.004 + i * 0.024, bu * 0.06, bv * 0.06 + 0.028 + i * 0.024, Y0, 0.024 - i * 0.007, cream);
  ground(c, -bu * 0.82, bv * 0.06, bu * 0.4, bv * 0.66, rgb('#d9c49c'), 1);
  ground(c, -bu * 0.19, bv * 0.26, -bu * 0.09, hv - 0.03, red, 2);
  slab(c, -bu * 0.62, bv * 0.34, -bu * 0.48, bv * 0.46, Y0, 0.036, stone);
  horns(-bu * 0.55, bv * 0.4, Y0 + 0.036);
  lantern(c, -bu * 0.42, -bv * 0.04, base);
  lantern(c, bu * 0.14, -bv * 0.04, base);
  lantern(c, -bu * 0.55, bv * 0.52, Y0);
  for (const [du, dv, sz] of [[-0.82, 0.76, 0.55], [-0.46, 0.82, 0.45], [0.24, 0.8, 0.5]] as const) tree(c, du * bu, dv * bv, sz);
  for (const dv of [-0.5, -0.1]) tree(c, -bu * 0.93, dv * bv, 0.5, true);
  tree(c, bu * 0.8, bv * 0.7, 0.6, true);
  belt(c, 'oak', 0.65);
}

/** Boyar terem mansion: arcaded stone base, painted chambers, barrel and tent roofs and a covered stair porch. */
function buildBoyarTerem(lot: Lot): void {
  const c = mk(lot, 5223);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#76985a'));
  const white = rgb('#f2ead8'), brick = rgb('#b6462f'), green = rgb('#3f8a66'), gold = rgb('#e3b23c'), copper = rgb('#5fa08a');
  const u0 = -bu * 0.68, u1 = bu * 0.2, v0 = -bv * 0.62, v1 = -bv * 0.04;
  const t1 = blk(c, u0, v0, u1, v1, Y0, 1, white, brick, 1, { wFrac: 0.34 });
  const t2 = blk(c, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, t1, 2, brick, white, 2, { wFrac: 0.46 });
  slab(c, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, t2 - 0.006, 0.02, white);
  const um = (u0 + u1) / 2;
  // keeled barrel roof (bochka) between two hipped caps
  const ry = t2 + 0.014;
  f.barrelV(f.b.s, um - 0.09, um + 0.09, v0 + 0.03, v1 - 0.012, ry, 0.13, wc(copper), 8, 0, wc(white));
  slab(c, um - 0.006, v0 + 0.05, um + 0.006, v1 - 0.03, ry + 0.128, 0.014, gold);
  for (const [a, b] of [[u0 + 0.02, um - 0.096], [um + 0.096, u1 - 0.02]] as const) {
    roofOn(c, a, v0 + 0.02, b, v1 - 0.02, ry + 0.002, 0.11, green, 'hip', gold, { overhang: 0.012 });
  }
  // octagonal stair tower with a tent roof and a little onion dome
  const tu = bu * 0.46, tv = -bv * 0.4, r = bu * 0.19;
  f.cyl(f.b.s, tu, Y0, tv, r, 0.36, wc(brick), 8, r);
  f.cyl(f.b.s, tu, Y0 + 0.36, tv, r + 0.018, 0.022, wc(white), 8, r + 0.018);
  for (const y of [0.12, 0.25]) pane(c, tu, tv + r * 0.924, 0, 1, -0.022, 0.022, Y0 + y, Y0 + y + 0.055, 0.55, 0.004);
  f.cyl(f.b.s, tu, Y0 + 0.382, tv, r + 0.012, 0.21, wc(green), 8, 0.016);
  f.cyl(f.b.s, tu, Y0 + 0.592, tv, 0.016, 0.025, wc(white), 8);
  f.dome(f.b.s, tu, Y0 + 0.617, tv, 0.034, wc(gold), 8, 3, 0.9);
  f.cyl(f.b.m, tu, Y0 + 0.643, tv, 0.012, 0.045, wc(gold), 6, 0.001);
  // covered red porch and stair
  const pu = u0 + 0.12;
  for (let i = 0; i < 5; i++) slab(c, pu - 0.05, v1 + 0.006 + i * 0.022, pu + 0.05, v1 + 0.028 + i * 0.022, Y0, 0.12 - i * 0.023, white);
  for (const du of [-0.055, 0.055]) f.cyl(f.b.s, pu + du, Y0, v1 + 0.12, 0.012, 0.19, wc(brick), 6);
  roofOn(c, pu - 0.058, v1 + 0.026, pu + 0.058, v1 + 0.128, Y0 + 0.19, 0.1, green, 'hip', gold, { overhang: 0.012 });
  door(c, pu, v1 - 0.02, t1 + 0.004, 0.05, 0.07, gold);
  lantern(c, pu + 0.075, v1 + 0.02, Y0 + 0.11);
  fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.052, wc(rgb('#8a5f3a')), 0.18, Y0);
  ground(c, -0.08, v1 + 0.14, 0.08, hv - 0.03, GRAVEL, 1);
  for (const [du, dv, s] of [[-0.64, 0.6, 0.55], [0.5, 0.56, 0.6], [0.72, 0.12, 0.45]] as const) tree(c, du * bu, dv * bv, s);
  belt(c, 'pine', 0.68);
}

// ============================================================================
// AGE II (16): verandah houses, chateaux, Arts-and-Crafts houses, lake lodges
// ============================================================================

/** Hill-station bungalow: long whitewashed house, red iron roof, deep verandah and tea terraces. */
function buildHillStationBungalow(lot: Lot): void {
  const c = mk(lot, 5227);
  const { f, hu, hv, bu, bv } = c;
  lawnAll(c, rgb('#659a4c'));
  const white = rgb('#f4f1e6'), green = rgb('#2f6b4f'), red = rgb('#c2503c'), stone = rgb('#a59a87');
  const u = bu * 0.62, v0 = -bv * 0.6, v1 = -bv * 0.1, d = 0.085;
  slab(c, -u - d - 0.01, v0 - d - 0.01, u + d + 0.01, v1 + d + 0.01, Y0, 0.036, stone);
  const t = blk(c, -u, v0, u, v1, Y0 + 0.036, 1, white, green, 1, { wFrac: 0.5, winH: 0.064 });
  skirt(c, -u, v0, u, v1, t + 0.002, t - 0.014, d, red);
  posts(c, -u - d + 0.014, v0 - d + 0.014, u + d - 0.014, v1 + d - 0.014, Y0 + 0.036, t - Y0 - 0.054, 8, 4, 0.01, white);
  detail(f, () => {
    for (const s of [-1, 1]) slab(c, s < 0 ? -u - d + 0.02 : 0.07, v1 + d - 0.018, s < 0 ? -0.07 : u + d - 0.02, v1 + d - 0.01, Y0 + 0.062, 0.008, green);
  });
  const ry = roofOn(c, -u, v0, u, v1, t + 0.004, 0.13, red, 'hip', white, { overhang: 0.02 });
  chimney(c, -u * 0.55, (v0 + v1) / 2, ry - 0.07, 0.11, stone, 0.042);
  chimney(c, u * 0.55, (v0 + v1) / 2, ry - 0.07, 0.11, stone, 0.042);
  // gabled entrance bay
  const gy = roofOn(c, -0.085, v1 - 0.02, 0.085, v1 + d, t + 0.008, 0.08, red, 'gable', white, { ridgeU: false, overhang: 0.012, gableWall: white });
  pane(c, 0, v1 + d, 0, 1, -0.022, 0.022, t + 0.014, Math.min(gy - 0.03, t + 0.052), 0.55, 0.004);
  door(c, 0, v1, Y0 + 0.04, 0.054, 0.082, green);
  lantern(c, -0.056, v1 + 0.022, Y0 + 0.11);
  // lit French doors along the verandah, dormer rooms in the roof and lamps flanking the steps
  [-0.8, -0.45, 0.45, 0.8].forEach((k, i) => pane(c, 0, v1, 0, 1, k * u - 0.024, k * u + 0.024, Y0 + 0.042, t - 0.022, homeGlow(i), 0.0075, WARM_PANE));
  [-0.05, 0.05].forEach((k, i) => pane(c, u, (v0 + v1) / 2, 1, 0, k - 0.024, k + 0.024, Y0 + 0.042, t - 0.022, homeGlow(i + 4), 0.0075, WARM_PANE));
  for (const k of [-1, 1]) dormer(c, k * u * 0.6, v1 + 0.004, t + 0.02, false, white, red, k + 7);
  dormer(c, u + 0.004, (v0 + v1) / 2, t + 0.02, true, white, red, 3);
  for (const k of [-1, 1]) lampPost(c, k * 0.084, v1 + d + 0.04, 0.078, green);
  for (let i = 0; i < 3; i++) slab(c, -0.06, v1 + d + 0.012 + i * 0.022, 0.06, v1 + d + 0.034 + i * 0.022, Y0, 0.028 - i * 0.008, stone);
  // clipped tea rows stepping down the slope
  for (let i = 0; i < 4; i++) {
    const z = bv * 0.34 + i * bv * 0.14;
    if (z > hv - 0.06) break;
    slab(c, -hu + 0.07, z, -0.09, z + 0.038, Y0, 0.03, i % 2 ? HEDGE : rgb('#589a3e'));
    slab(c, 0.09, z, hu - 0.07, z + 0.038, Y0, 0.03, i % 2 ? HEDGE : rgb('#589a3e'));
  }
  ground(c, -0.065, v1 + d + 0.08, 0.065, hv - 0.03, rgb('#c8b498'), 1);
  for (const [du, dv, s] of [[-0.86, -0.72, 0.85], [0.86, -0.7, 0.95], [-0.88, -0.14, 0.62], [0.88, -0.1, 0.7]] as const) tree(c, du * bu, dv * bv, s, true);
  belt(c, 'pine', 0.8);
}

/** French chateau: three slate-roofed wings round a gravel forecourt, a domed centre and clipped parterres. */
function buildCourDhonneurChateau(lot: Lot): void {
  const c = mk(lot, 5231);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6c9a4c'));
  const lime = rgb('#ece0c2'), slate = rgb('#56687e'), trim = rgb('#fbf4e2'), gold = rgb('#d9ae45'), iron = rgb('#48515e');
  const u = bu * 0.84, v0 = -bv * 0.78, v1 = -bv * 0.36, wv = bv * 0.34, wd = 0.17;
  ground(c, -u + wd, v1, u - wd, wv, GRAVEL, 1);
  const main = blk(c, -u + 0.03, v0, u - 0.03, v1, Y0, 2, lime, trim, 1, { wFrac: 0.46, winH: 0.064, bands: true });
  mansard(f, -u + 0.03, v0, u - 0.03, v1, main + 0.003, 0.09, wc(slate), c.lit, c.seed);
  for (const [s, k] of [[-1, 2], [1, 3]] as const) {
    const a0 = s < 0 ? -u : u - wd, a1 = a0 + wd;
    const t = blk(c, a0, v1 + 0.016, a1, wv, Y0, 1, lime, trim, k, { wFrac: 0.5, winH: 0.064 });
    mansard(f, a0, v1 + 0.016, a1, wv, t + 0.003, 0.085, wc(slate), c.lit, c.seed + k);
  }
  // central pavilion with a square dome and lantern
  const pw = 0.11;
  const p = blk(c, -pw, v0 + 0.04, pw, v1 + 0.03, Y0, 3, lime, trim, 4, { wFrac: 0.5, winH: 0.064, cornice: true, corniceOut: 0.016 });
  const vm = (v0 + 0.04 + v1 + 0.03) / 2;
  f.dome(f.b.s, 0, p + 0.002, vm, pw * 1.02, wc(slate), 8, 4, 1.15);
  f.cyl(f.b.s, 0, p + pw * 1.12, vm, 0.028, 0.045, wc(trim), 8);
  f.dome(f.b.s, 0, p + pw * 1.12 + 0.045, vm, 0.032, wc(gold), 8, 3, 1);
  lantern(c, 0, vm + 0.03, p + pw * 1.12 + 0.006);
  archFace(f, f.b.s, 0, v1 + 0.03, 0, 1, 0, 0.035, Y0 + 0.012, Y0 + 0.11, wc(rgb('#5a4634')), 0, 0.009, 8);
  chimney(c, -u * 0.62, (v0 + v1) / 2, main + 0.06, 0.09, lime);
  chimney(c, u * 0.62, (v0 + v1) / 2, main + 0.06, 0.09, lime);
  // parterres with a round basin between
  pool(c, -0.055, bv * 0.02 - 0.055, 0.055, bv * 0.02 + 0.055, trim);
  for (const s of [-1, 1]) {
    for (const z of [v1 + 0.09, wv - 0.11]) {
      const x = s * (u - wd) * 0.55;
      slab(c, x - 0.06, z - 0.045, x + 0.06, z + 0.045, Y0, 0.012, HEDGE);
      slab(c, x - 0.036, z - 0.022, x + 0.036, z + 0.022, Y0, 0.02, s > 0 ? rgb('#c45a6a') : rgb('#d8b24a'));
    }
    // railings and gate piers across the court
    slab(c, s < 0 ? -u : 0.1, wv + 0.05, s < 0 ? -0.1 : u, wv + 0.058, Y0, 0.046, iron);
    slab(c, s * 0.1 - 0.018, wv + 0.036, s * 0.1 + 0.018, wv + 0.072, Y0, 0.095, lime);
    f.dome(f.b.s, s * 0.1, Y0 + 0.095, wv + 0.054, 0.018, wc(gold), 6, 2, 1);
    lantern(c, s * 0.1, wv + 0.054, Y0 + 0.113);
  }
  ground(c, -0.065, wv, 0.065, hv - 0.03, GRAVEL, 2);
  for (let i = 0; i < 3; i++) {
    for (const s of [-1, 1]) tree(c, s * (0.2 + i * 0.22), bv * 0.68, 0.45);
  }
  belt(c, 'oak', 0.7);
}

/** Palladian villa with curved colonnades sweeping forward to two small pedimented end pavilions. */
function buildQuadrantPalladian(lot: Lot): void {
  const c = mk(lot, 5233);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#74a356'));
  const stucco = rgb('#f2dfae'), white = rgb('#faf6ea'), tile = rgb('#b4674a');
  const w = bu * 0.34, v0 = -bv * 0.72, v1 = -bv * 0.26;
  slab(c, -w - 0.02, v0 - 0.02, w + 0.02, v1 + 0.1, Y0, 0.035, white);
  const t = blk(c, -w, v0, w, v1, Y0 + 0.035, 2, stucco, white, 1, { wFrac: 0.44, winH: 0.062, bands: true });
  slab(c, -w - 0.014, v0 - 0.014, w + 0.014, v1 + 0.014, t - 0.006, 0.02, white);
  roofOn(c, -w, v0, w, v1, t + 0.018, 0.085, tile, 'hip', white, { overhang: 0.016 });
  // portico: tall columns carrying a pediment
  const pw = w * 0.66, pz = v1 + 0.075;
  columns(c, -pw, pw, pz, Y0 + 0.035, t - Y0 - 0.055, 4, 0.012, white);
  slab(c, -pw - 0.022, v1 + 0.006, pw + 0.022, pz + 0.022, t - 0.018, 0.034, white);
  const py = t + 0.017;
  f.gable(f.b.s, 0, py, (v1 + pz + 0.022) / 2, pw * 2 + 0.05, pz + 0.022 - v1, 0.075, wc(tile), false, 0.008);
  f.tri(f.b.s, [-pw - 0.02, py, pz + 0.032], [pw + 0.02, py, pz + 0.032], [0, py + 0.072, pz + 0.032], wc(white));
  door(c, 0, v1, Y0 + 0.039, 0.05, 0.09, rgb('#5c4432'));
  lantern(c, -0.045, v1 + 0.022, Y0 + 0.13);
  // quadrant colonnades and end pavilions
  const reach = bu * 0.66 - w;
  for (const [s, k] of [[-1, 2], [1, 3]] as const) {
    let prev: UV = [s * (w + 0.012), v1 - 0.06];
    for (let i = 1; i <= 4; i++) {
      const a = (i / 4) * (Math.PI / 2);
      const next: UV = [s * (w + 0.012 + reach * Math.sin(a)), v1 - 0.06 + (bv * 0.34) * (1 - Math.cos(a))];
      bar(c, prev, next, 0.052, Y0 + 0.096, 0.024, white);
      f.cyl(f.b.s, next[0], Y0, next[1], 0.01, 0.096, wc(white), 6);
      f.cyl(f.b.s, (prev[0] + next[0]) / 2, Y0, (prev[1] + next[1]) / 2, 0.01, 0.096, wc(white), 6);
      prev = next;
    }
    const cu = prev[0], cz = prev[1] + 0.078;
    const pt = blk(c, cu - 0.078, cz - 0.078, cu + 0.078, cz + 0.078, Y0, 1, stucco, white, k, { wFrac: 0.5, winH: 0.064 });
    roofOn(c, cu - 0.078, cz - 0.078, cu + 0.078, cz + 0.078, pt + 0.004, 0.07, tile, 'gable', white, { ridgeU: false, overhang: 0.014, gableWall: stucco });
  }
  // oval lawn drive
  ground(c, -bu * 0.34, bv * 0.02, bu * 0.34, bv * 0.56, GRAVEL, 1);
  f.cyl(f.b.s, 0, Y0 + 0.002, bv * 0.29, bu * 0.17, 0.008, wc(rgb('#6f9c4c')), 14, bu * 0.17);
  f.cyl(f.b.s, 0, Y0 + 0.01, bv * 0.29, 0.022, 0.05, wc(white), 8, 0.012);
  ground(c, -0.06, bv * 0.56, 0.06, hv - 0.03, GRAVEL, 2);
  for (const s of [-1, 1]) {
    for (const dv of [0.56, 0.82]) tree(c, s * bu * 0.42, dv * bv, 0.42, true);
    tree(c, s * bu * 0.8, -bv * 0.62, 0.7);
  }
  belt(c, 'oak', 0.72);
}

/** Voysey-style Arts and Crafts house: white roughcast, a huge sweeping slate roof, buttresses, tall chimneys. */
function buildRoughcastGableHouse(lot: Lot): void {
  const c = mk(lot, 5237);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#72a052'));
  const rough = rgb('#f3efe2'), slate = rgb('#5f7a72'), green = rgb('#3d7a5c'), stone = rgb('#b4a688');
  const u = bu * 0.66, v0 = -bv * 0.62, v1 = -bv * 0.08;
  const t = blk(c, -u, v0, u, v1, Y0, 1, rough, green, 1, { wFrac: 0.6, winH: 0.052 });
  roofOn(c, -u, v0, u, v1, t + 0.002, 0.2, slate, 'gable', rough, { ridgeU: true, overhang: 0.052, gableWall: rough, thickness: 0.018 });
  // two front-facing gabled bays break the long eave
  for (const [a0, a1, k] of [[-u + 0.04, -u * 0.34, 2], [u * 0.34, u - 0.04, 3]] as const) {
    const bt = blk(c, a0, v1 - 0.04, a1, v1 + 0.07, Y0, 2, rough, green, k, { wFrac: 0.72, winH: 0.046 });
    const g = roofOn(c, a0, v1 - 0.04, a1, v1 + 0.07, bt + 0.004, 0.09, slate, 'gable', rough, { ridgeU: false, overhang: 0.022, gableWall: rough });
    f.cyl(f.b.s, (a0 + a1) / 2, g - 0.004, v1 + 0.085, 0.006, 0.026, wc(green), 4, 0.001);
  }
  // battered buttresses
  for (const x of [-u, -u * 0.18, u * 0.18, u]) {
    slab(c, x - 0.016, v1 + 0.004, x + 0.016, v1 + 0.048, Y0, 0.05, rough);
    slab(c, x - 0.013, v1 + 0.004, x + 0.013, v1 + 0.032, Y0 + 0.05, 0.048, rough);
  }
  chimney(c, -u * 0.62, v0 + 0.09, t + 0.07, 0.2, rough, 0.05);
  chimney(c, u * 0.7, v0 + 0.09, t + 0.07, 0.2, rough, 0.05);
  door(c, 0, v1, Y0 + 0.004, 0.062, 0.088, green);
  slab(c, -0.062, v1, 0.062, v1 + 0.052, Y0 + 0.104, 0.012, slate);
  lantern(c, 0.05, v1 + 0.02, Y0 + 0.062);
  fence(f, -hu + 0.035, -hv + 0.035, hu - 0.035, hv - 0.035, 0.042, wc(rough), 0.16, Y0);
  ground(c, -0.048, v1 + 0.04, 0.048, hv - 0.04, rgb('#b08a6c'), 1);
  for (const s of [-1, 1]) {
    ground(c, s < 0 ? -u : 0.08, bv * 0.3, s < 0 ? -0.08 : u, bv * 0.6, rgb('#7a5b40'), 2);
    for (let i = 0; i < 3; i++) clumps(c, [s * 0.1, bv * (0.34 + i * 0.1)], [s * u, bv * (0.34 + i * 0.1)], 5, 0.02, i === 1 ? rgb('#e8a0c0') : rgb('#8d7ac8'), LEAF);
    slab(c, s * 0.1 - 0.012, hv - 0.066, s * 0.1 + 0.012, hv - 0.042, Y0, 0.078, stone);
  }
  tree(c, -bu * 0.86, bv * 0.02, 0.6);
  tree(c, bu * 0.86, bv * 0.1, 0.55);
  tree(c, bu * 0.6, -bv * 0.84, 0.6);
  belt(c, 'oak', 0.6);
}

/** Red brick Arts and Crafts house: an L of steep tiled roofs round a well house (cf. Morris's Red House). */
function buildRedWellHouse(lot: Lot): void {
  const c = mk(lot, 5239);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#749a4a'));
  const brick = rgb('#b4533a'), tile = rgb('#9d3f30'), trim = rgb('#ead9bc'), dark = rgb('#4a2e22');
  const u0 = -bu * 0.72, u1 = bu * 0.54, v0 = -bv * 0.72, v1 = -bv * 0.3;
  const t = blk(c, u0, v0, u1, v1, Y0, 2, brick, trim, 1, { wFrac: 0.34, winH: 0.058 });
  roofOn(c, u0, v0, u1, v1, t + 0.003, 0.17, tile, 'gable', trim, { ridgeU: true, overhang: 0.018, gableWall: brick });
  const w1 = u0 + bu * 0.42;
  const w = blk(c, u0 + 0.008, v1 + 0.016, w1, bv * 0.36, Y0, 2, brick, trim, 2, { wFrac: 0.34, winH: 0.058 });
  roofOn(c, u0 + 0.008, v1 + 0.016, w1, bv * 0.36, w + 0.005, 0.15, tile, 'gable', trim, { ridgeU: false, overhang: 0.014, gableWall: brick });
  // round window in the wing gable, pointed porch arch
  const mu = (u0 + 0.008 + w1) / 2;
  archFace(f, f.b.s, mu, bv * 0.36, 0, 1, 0, 0.03, w + 0.026, w + 0.09, wc(trim), 0, 0.006, 8);
  archFace(f, f.b.g, mu, bv * 0.36, 0, 1, 0, 0.02, w + 0.036, w + 0.078, wc(rgb('#56748a')), c.on ? 0.55 : 0, 0.0085, 8);
  slab(c, w1 + 0.008, v1, w1 + 0.11, v1 + 0.052, Y0, 0.13, brick);
  archFace(f, f.b.s, w1 + 0.059, v1 + 0.052, 0, 1, 0, 0.032, Y0 + 0.004, Y0 + 0.112, wc(dark), 0, 0.004, 4);
  roofOn(c, w1 + 0.008, v1, w1 + 0.11, v1 + 0.052, Y0 + 0.134, 0.07, tile, 'gable', trim, { ridgeU: false, overhang: 0.008, gableWall: brick });
  lantern(c, w1 + 0.128, v1 + 0.018, Y0 + 0.09);
  chimney(c, -bu * 0.14, (v0 + v1) / 2, t + 0.12, 0.13, brick, 0.052);
  chimney(c, bu * 0.34, (v0 + v1) / 2, t + 0.12, 0.13, brick, 0.052);
  chimney(c, mu, -bv * 0.02, w + 0.11, 0.11, brick, 0.044);
  // conical well house
  const wu = bu * 0.2, wz = bv * 0.1;
  f.cyl(f.b.s, wu, Y0, wz, 0.075, 0.042, wc(brick), 10, 0.075, wc(trim));
  f.cyl(f.b.s, wu, Y0 + 0.042, wz, 0.05, 0.003, wc(rgb('#27404c')), 10, 0.05);
  for (const s of [-1, 1]) slab(c, wu + s * 0.066 - 0.007, wz - 0.007, wu + s * 0.066 + 0.007, wz + 0.007, Y0 + 0.042, 0.11, TIMBER);
  slab(c, wu - 0.08, wz - 0.006, wu + 0.08, wz + 0.006, Y0 + 0.152, 0.012, TIMBER);
  f.cyl(f.b.s, wu, Y0 + 0.166, wz, 0.105, 0.14, wc(tile), 10, 0.002);
  // orchard trellises
  for (let i = 0; i < 3; i++) {
    tree(c, -bu * 0.55 + i * bu * 0.28, bv * 0.7, 0.42);
    tree(c, bu * 0.74, -bv * 0.04 + i * bv * 0.3, 0.42);
  }
  fence(f, -bu * 0.9, -bv * 0.86, bu * 0.92, bv * 0.9, 0.03, wc(TIMBER), 0.16, Y0);
  ground(c, w1 + 0.02, v1 + 0.06, w1 + 0.1, hv - 0.03, rgb('#b99a78'), 1);
  clumps(c, [-bu * 0.7, bv * 0.46], [-bu * 0.2, bv * 0.46], 5, 0.022, rgb('#d8d8d0'), rgb('#c2414f'));
  belt(c, 'oak', 0.65);
}

/** Adirondack lake lodge: log courses, a great stone chimney, a porch over the water and a boat dock. */
function buildAdirondackLodge(lot: Lot): void {
  const c = mk(lot, 5243);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#54804a'));
  const log = rgb('#9a6b42'), logD = rgb('#7c5232'), roof = rgb('#3f6b52'), stone = rgb('#a9a293'), wood = rgb('#b98d5c');
  water(c, -hu + 0.04, bv * 0.4, hu - 0.04, hv - 0.04);
  ground(c, -hu + 0.04, bv * 0.34, hu - 0.04, bv * 0.4, rgb('#cdbb8c'), 1);
  const u = bu * 0.5, v0 = -bv * 0.6, v1 = -bv * 0.04;
  slab(c, -u - 0.02, v0 - 0.02, u + 0.02, v1 + 0.02, Y0, 0.038, stone);
  const t = blk(c, -u, v0, u, v1, Y0 + 0.038, 2, log, logD, 1, { wFrac: 0.5, winH: 0.056 });
  detail(f, () => {
    for (let y = Y0 + 0.052; y < t - 0.012; y += 0.031) {
      for (const s of [-1, 1]) slab(c, s * u - 0.01, v1 - 0.01, s * u + 0.01, v1 + 0.016, y, 0.019, logD);
    }
  });
  slab(c, -u - 0.008, v0 - 0.008, u + 0.008, v1 + 0.008, Y0 + 0.038 + 0.115, 0.012, logD);
  const ry = roofOn(c, -u, v0, u, v1, t + 0.003, 0.18, roof, 'gable', wood, { ridgeU: false, overhang: 0.045, gableWall: log });
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.062, t + 0.012, t + 0.104, wc(wood), 0, 0.007, 3);
  pane(c, 0, v1, 0, 1, -0.038, 0.038, t + 0.022, t + 0.07, 0.6, 0.0095);
  // side wing
  const s1 = u + bu * 0.34;
  const st = blk(c, u + 0.012, v0 + 0.06, s1, v1 - 0.08, Y0, 1, log, logD, 2, { wFrac: 0.5 });
  roofOn(c, u + 0.012, v0 + 0.06, s1, v1 - 0.08, st + 0.004, 0.09, roof, 'gable', wood, { ridgeU: true, overhang: 0.022, gableWall: log });
  // fieldstone chimney, tall on the west side
  slab(c, -u - 0.08, v0 + 0.14, -u - 0.012, v0 + 0.27, Y0, 0.17, stone);
  chimney(c, -u - 0.046, v0 + 0.205, Y0 + 0.17, ry - 0.12, stone, 0.062);
  // porch deck reaching out over the shore
  slab(c, -u - 0.01, v1 + 0.024, u + 0.01, bv * 0.3, Y0, 0.034, wood);
  posts(c, -u + 0.004, v1 + 0.035, u - 0.004, bv * 0.28, Y0 + 0.034, 0.1, 4, 2, 0.012, logD);
  skirt(c, -u + 0.03, v1 + 0.03, u - 0.03, bv * 0.2, Y0 + 0.165, Y0 + 0.134, 0.038, roof);
  slab(c, -u + 0.03, v1 + 0.03, u - 0.03, bv * 0.2, Y0 + 0.155, 0.008, roof);
  door(c, 0, v1, Y0 + 0.038, 0.06, 0.08, rgb('#8a2f24'));
  lantern(c, 0.055, v1 + 0.02, Y0 + 0.1);
  // dock, canoe and rowing boat
  slab(c, -0.035, bv * 0.3 + 0.004, 0.035, hv - 0.07, Y0 + 0.012, 0.012, wood);
  slab(c, -0.14, hv - 0.13, -0.037, hv - 0.07, Y0 + 0.012, 0.012, wood);
  bar(c, [0.07, hv - 0.1], [0.22, hv - 0.12], 0.036, Y0 + 0.008, 0.016, rgb('#b8442f'));
  bar(c, [-0.28, bv * 0.62], [-0.16, bv * 0.56], 0.04, Y0 + 0.008, 0.016, rgb('#e6dcc4'));
  lantern(c, -0.13, hv - 0.085, Y0 + 0.026);
  for (const [du, dv, s] of [[-0.86, -0.7, 0.9], [-0.8, -0.14, 0.72], [-0.36, -0.84, 0.7], [0.3, -0.84, 0.82], [0.84, -0.66, 0.95], [0.86, 0.12, 0.62], [-0.82, 0.22, 0.5]] as const) tree(c, du * bu, dv * bv, s, true);
  belt(c, 'pine', 0.9);
}

/** Red-brick manor with a pediment and tall chimneys, looking out over a square hedge maze with a centre pavilion. */
function buildMazeManor(lot: Lot): void {
  const c = mk(lot, 5249);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7aa854'));
  const brick = rgb('#a94a37'), white = rgb('#f6f1e4'), slate = rgb('#5a6578'), yew = rgb('#2f6a34');
  const u = bu * 0.68, v0 = -bv * 0.82, v1 = -bv * 0.42;
  const t = blk(c, -u, v0, u, v1, Y0, 2, brick, white, 1, { wFrac: 0.44, winH: 0.068, bands: true, cornice: true, corniceOut: 0.014 });
  roofOn(c, -u, v0, u, v1, t + 0.004, 0.12, slate, 'hip', white, { overhang: 0.02 });
  // centre bay with pediment
  slab(c, -0.11, v1 - 0.01, 0.11, v1 + 0.03, Y0, t - Y0 + 0.012, brick);
  for (const x of [-0.1, -0.052, 0.052, 0.1]) slab(c, x - 0.008, v1 + 0.03, x + 0.008, v1 + 0.038, Y0, t - Y0, white);
  slab(c, -0.122, v1 - 0.016, 0.122, v1 + 0.046, t + 0.012, 0.02, white);
  f.gable(f.b.s, 0, t + 0.032, v1 + 0.012, 0.23, 0.056, 0.075, wc(slate), false, 0.006);
  f.tri(f.b.s, [-0.108, t + 0.032, v1 + 0.05], [0.108, t + 0.032, v1 + 0.05], [0, t + 0.098, v1 + 0.05], wc(white));
  pane(c, 0, v1 + 0.038, 0, 1, -0.026, 0.026, Y0 + 0.13, Y0 + 0.2, 0.55, 0.003);
  door(c, 0, v1 + 0.03, Y0 + 0.004, 0.056, 0.094, rgb('#2f4a5e'));
  lantern(c, -0.034, v1 + 0.052, Y0 + 0.096);
  lantern(c, 0.034, v1 + 0.052, Y0 + 0.096);
  for (const s of [-1, 1]) {
    chimney(c, s * u * 0.86, (v0 + v1) / 2, t + 0.02, 0.17, brick, 0.05);
    chimney(c, s * u * 0.44, v0 + 0.05, t + 0.03, 0.15, brick, 0.04);
  }
  // hedge maze: rings with alternating openings and a few blind spurs
  const mu = bu * 0.72, m0 = -bv * 0.18, m1 = bv * 0.84;
  ground(c, -mu - 0.02, m0 - 0.02, mu + 0.02, m1 + 0.02, rgb('#d9c9a2'), 1);
  const th = 0.022, h = 0.052, step = 0.062;
  const mz = (m0 + m1) / 2;
  for (let k = 0; k < 3; k++) {
    const a = mu - k * step, b0 = m0 + k * step, b1 = m1 - k * step;
    if (b1 - b0 < 0.1) break;
    const gapFront = k % 2 === 0;
    const full = (z0: number): void => slab(c, -a, z0, a, z0 + th, Y0, h, yew);
    const gapped = (z0: number): void => {
      const g = k === 0 ? 0 : (k % 2 ? 1 : -1) * a * 0.4;
      slab(c, -a, z0, g - 0.036, z0 + th, Y0, h, yew);
      slab(c, g + 0.036, z0, a, z0 + th, Y0, h, yew);
    };
    if (gapFront) {
      full(b0);
      gapped(b1 - th);
    } else {
      gapped(b0);
      full(b1 - th);
    }
    slab(c, -a, b0 + th, -a + th, b1 - th, Y0, h, yew);
    slab(c, a - th, b0 + th, a, b1 - th, Y0, h, yew);
    if (k < 2) {
      const side = k % 2 ? -1 : 1;
      slab(c, side < 0 ? -a + th : a - step, mz - th / 2, side < 0 ? -a + step : a - th, mz + th / 2, Y0, h, yew);
    }
  }
  // centre pavilion
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) slab(c, du * 0.032 - 0.006, mz + dv * 0.032 - 0.006, du * 0.032 + 0.006, mz + dv * 0.032 + 0.006, Y0, 0.1, white);
  slab(c, -0.046, mz - 0.046, 0.046, mz + 0.046, Y0 + 0.1, 0.012, white);
  f.dome(f.b.s, 0, Y0 + 0.112, mz, 0.044, wc(slate), 8, 3, 1);
  lantern(c, 0, mz, Y0 + 0.02);
  ground(c, -0.05, m1 + 0.02, 0.05, hv - 0.03, rgb('#d9c9a2'), 2);
  for (const s of [-1, 1]) {
    tree(c, s * bu * 0.88, -bv * 0.72, 0.7);
    tree(c, s * bu * 0.9, -bv * 0.12, 0.45, true);
    tree(c, s * bu * 0.9, bv * 0.56, 0.45, true);
  }
  belt(c, 'oak', 0.72);
}

/** Caribbean great house: coral walls on an arched basement, two white galleries and a widow's walk. */
function buildCaribbeanGreatHouse(lot: Lot): void {
  const c = mk(lot, 5251);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5da24e'));
  const coral = rgb('#e8957c'), white = rgb('#fbf7ec'), shingle = rgb('#76838c'), teal = rgb('#2f8d8a'), stone = rgb('#d9cbab');
  const u = bu * 0.46, v0 = -bv * 0.66, v1 = -bv * 0.2, d = 0.07;
  const y1 = Y0 + 0.08;
  slab(c, -u - d, v0 - d, u + d, v1 + d, Y0, 0.08, stone);
  for (let i = 0; i < 7; i++) {
    const cu = -u - d + ((i + 0.5) / 7) * (u + d) * 2;
    archFace(f, c.on ? f.b.g : f.b.s, cu, v1 + d, 0, 1, 0, 0.028, Y0 + 0.004, Y0 + 0.064, wc(rgb('#5b4d3f')), c.on ? homeGlow(i) : 0, 0.004, 6);
  }
  for (let i = 0; i < 3; i++) {
    const cv = v0 - d + ((i + 0.5) / 3) * (v1 - v0 + d * 2);
    archFace(f, c.on ? f.b.g : f.b.s, u + d, cv, 1, 0, 0, 0.028, Y0 + 0.004, Y0 + 0.064, wc(rgb('#5b4d3f')), c.on ? homeGlow(i + 2) : 0, 0.004, 6);
  }
  const t = blk(c, -u, v0, u, v1, y1, 2, coral, white, 1, { wFrac: 0.46, winH: 0.07 });
  const mid = y1 + 0.118;
  slab(c, -u - d, v0 - d, u + d, v1 + d, mid, 0.014, white);
  posts(c, -u - d + 0.01, v0 - d + 0.01, u + d - 0.01, v1 + d - 0.01, y1, mid - y1, 7, 4, 0.01, white);
  posts(c, -u - d + 0.01, v0 - d + 0.01, u + d - 0.01, v1 + d - 0.01, mid + 0.014, t - mid - 0.022, 7, 4, 0.01, white);
  detail(f, () => {
    fence(f, -u - d + 0.004, v0 - d + 0.004, u + d - 0.004, v1 + d - 0.004, 0.034, wc(white), 0, mid + 0.014);
  });
  skirt(c, -u, v0, u, v1, t + 0.004, t - 0.008, d + 0.008, shingle);
  const ry = roofOn(c, -u, v0, u, v1, t + 0.008, 0.11, shingle, 'hip', white, { overhang: 0.008 });
  // widow's walk with a small cupola
  const vm = (v0 + v1) / 2;
  slab(c, -0.075, vm - 0.05, 0.075, vm + 0.05, ry - 0.03, 0.042, white);
  detail(f, () => fence(f, -0.072, vm - 0.047, 0.072, vm + 0.047, 0.03, wc(white), 0, ry + 0.012));
  slab(c, -0.026, vm - 0.026, 0.026, vm + 0.026, ry + 0.012, 0.05, teal);
  roofOn(c, -0.026, vm - 0.026, 0.026, vm + 0.026, ry + 0.064, 0.04, shingle, 'hip', white, { overhang: 0.012 });
  lantern(c, 0, vm + 0.03, ry + 0.02);
  // lit cupola, dormer rooms and tall French doors opening on both galleries
  pane(c, 0, vm + 0.026, 0, 1, -0.018, 0.018, ry + 0.042, ry + 0.058, homeGlow(1), 0.004, WARM_PANE);
  pane(c, 0.026, vm, 1, 0, -0.018, 0.018, ry + 0.028, ry + 0.056, homeGlow(5), 0.004, WARM_PANE);
  for (const k of [-1, 1]) dormer(c, k * u * 0.55, v1 - 0.006, t + 0.02, false, white, shingle, k + 3);
  dormer(c, u - 0.006, vm, t + 0.02, true, white, shingle, 6);
  [-0.76, -0.38, 0.38, 0.76].forEach((k, i) => {
    pane(c, 0, v1, 0, 1, k * u - 0.019, k * u + 0.019, y1 + 0.004, mid - 0.016, homeGlow(i), 0.0075, WARM_PANE);
    pane(c, 0, v1, 0, 1, k * u - 0.019, k * u + 0.019, mid + 0.018, t - 0.02, homeGlow(i + 3), 0.0075, WARM_PANE);
  });
  [-0.045, 0.045].forEach((k, i) => {
    pane(c, u, vm, 1, 0, k - 0.019, k + 0.019, y1 + 0.004, mid - 0.016, homeGlow(i + 5), 0.0075, WARM_PANE);
    pane(c, u, vm, 1, 0, k - 0.019, k + 0.019, mid + 0.018, t - 0.02, homeGlow(i + 2), 0.0075, WARM_PANE);
  });
  // double entry stair
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) slab(c, s * (0.065 + i * 0.03) - 0.018, v1 + d + 0.006, s * (0.065 + i * 0.03) + 0.018, v1 + d + 0.066, Y0, 0.08 - i * 0.019, white);
  }
  slab(c, -0.046, v1 + d + 0.006, 0.046, v1 + d + 0.07, Y0, 0.092, stone);
  door(c, 0, v1, y1 + 0.004, 0.054, 0.09, teal);
  lantern(c, 0.052, v1 + 0.022, y1 + 0.07);
  for (const k of [-1, 1]) lampPost(c, k * 0.195, v1 + d + 0.09, 0.09, teal);
  ground(c, -0.08, v1 + d + 0.08, 0.08, hv - 0.03, rgb('#e6d3a8'), 1);
  for (const s of [-1, 1]) {
    palm(c, s * bu * 0.26, bv * 0.46, 0.27);
    palm(c, s * bu * 0.3, bv * 0.78, 0.23);
    clumps(c, [s * bu * 0.48, bv * 0.3], [s * bu * 0.86, bv * 0.3], 5, 0.03, rgb('#c93f86'), rgb('#3f8a3c'));
    tree(c, s * bu * 0.82, -bv * 0.72, 0.65);
    palm(c, s * bu * 0.82, bv * 0.02, 0.3);
  }
  belt(c, 'palm', 0.8);
}

/** Brazilian coffee fazenda: long white house with blue joinery, double stair, drying terraces and a water wheel. */
function buildCoffeeFazenda(lot: Lot): void {
  const c = mk(lot, 5257);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#7d9c48'));
  const white = rgb('#f7f2e4'), blue = rgb('#2f5f9e'), tile = rgb('#bc5f3b'), stone = rgb('#b59c80');
  const u0 = -bu * 0.82, u1 = bu * 0.48, v0 = -bv * 0.72, v1 = -bv * 0.36;
  slab(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, 0.064, stone);
  const t = blk(c, u0, v0, u1, v1, Y0 + 0.064, 1, white, blue, 1, { wFrac: 0.44, winH: 0.07 });
  detail(f, () => {
    const n = Math.round((u1 - u0) / 0.1);
    for (let i = 0; i < n; i++) {
      const cu = u0 + ((i + 0.5) / n) * (u1 - u0);
      f.face(f.b.s, cu, v1 + 0.008, 0, 1, -0.014, 0.014, Y0 + 0.014, Y0 + 0.046, wc(blue), 0, 0.003);
      slab(c, cu - 0.032, v1, cu + 0.032, v1 + 0.012, t - 0.022, 0.009, blue);
    }
  });
  roofOn(c, u0, v0, u1, v1, t + 0.003, 0.11, tile, 'hip', white, { overhang: 0.032 });
  // chapel at the east end
  const c0 = u1 + 0.022, c1 = bu * 0.82;
  const ct = blk(c, c0, v0 + 0.03, c1, v1 + 0.02, Y0, 2, white, blue, 2, { wFrac: 0.26, winH: 0.05 });
  const cg = roofOn(c, c0, v0 + 0.03, c1, v1 + 0.02, ct + 0.004, 0.1, tile, 'gable', white, { ridgeU: false, overhang: 0.012, gableWall: white });
  const cm = (c0 + c1) / 2;
  slab(c, cm - 0.006, v1 + 0.018, cm + 0.006, v1 + 0.03, cg - 0.01, 0.075, blue);
  slab(c, cm - 0.026, v1 + 0.02, cm + 0.026, v1 + 0.028, cg + 0.03, 0.01, blue);
  // central double stair to the front door
  const du = (u0 + u1) / 2;
  slab(c, du - 0.055, v1 + 0.012, du + 0.055, v1 + 0.082, Y0, 0.068, stone);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) slab(c, du + s * (0.07 + i * 0.028) - 0.014, v1 + 0.014, du + s * (0.07 + i * 0.028) + 0.014, v1 + 0.074, Y0, 0.056 - i * 0.013, stone);
  }
  door(c, du, v1, Y0 + 0.072, 0.056, 0.082, blue);
  lantern(c, du + 0.052, v1 + 0.02, Y0 + 0.14);
  // drying terraces with raked coffee
  const beans = [rgb('#8a3f2a'), rgb('#6b4228'), rgb('#a8643a')];
  for (let i = 0; i < 3; i++) {
    const a = -bu * 0.82 + i * bu * 0.44;
    ground(c, a, 0, a + bu * 0.4, bv * 0.74, rgb('#cf9f78'), 1);
    for (let j = 0; j < 4; j++) ground(c, a + 0.02, bv * (0.05 + j * 0.17), a + bu * 0.4 - 0.02, bv * (0.14 + j * 0.17), beans[(i + Math.floor(c.rr(2) * 3)) % 3], 2);
  }
  // water wheel
  const wu = bu * 0.7, wz = bv * 0.22, r = 0.11;
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
    strut(c, [wu, Y0 + r + Math.sin(a0) * r, wz + Math.cos(a0) * r], [wu, Y0 + r + Math.sin(a1) * r, wz + Math.cos(a1) * r], 0.016, TIMBER);
    if (i % 2 === 0) strut(c, [wu, Y0 + r, wz], [wu, Y0 + r + Math.sin(a0) * r, wz + Math.cos(a0) * r], 0.008, TIMBER);
  }
  slab(c, wu - 0.05, wz - 0.022, wu - 0.02, wz + 0.022, Y0, r, stone);
  water(c, wu - 0.015, -bv * 0.3, wu + 0.03, bv * 0.8);
  for (const [du2, dv, h] of [[-0.88, 0.86, 0.3], [-0.3, 0.88, 0.26], [0.34, 0.88, 0.3]] as const) palm(c, du2 * bu, dv * bv, h);
  if (hv > 0.9 || hu > 0.9) belt(c, 'oak', 0.6);
}

/** Straits merchant's mansion: indigo walls, green glazed roofs, a walled forecourt and red gate doors. */
function buildIndigoMansion(lot: Lot): void {
  const c = mk(lot, 5261);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#b7ab98'));
  const indigo = rgb('#3f5cae'), white = rgb('#f3efe4'), jade = rgb('#2e8a76'), red = rgb('#b73a30'), gold = rgb('#e2b23e');
  const u = bu * 0.7, v0 = -bv * 0.76, v1 = -bv * 0.3;
  const t = blk(c, -u, v0, u, v1, Y0, 2, indigo, white, 1, { wFrac: 0.42, winH: 0.064, bands: true });
  const ry = roofOn(c, -u, v0, u, v1, t + 0.003, 0.12, jade, 'hip', gold, { overhang: 0.035 });
  slab(c, -u * 0.55, (v0 + v1) / 2 - 0.008, u * 0.55, (v0 + v1) / 2 + 0.008, ry - 0.012, 0.022, white);
  for (const s of [-1, 1]) strut(c, [s * u * 0.55, ry, (v0 + v1) / 2], [s * (u * 0.55 + 0.06), ry + 0.04, (v0 + v1) / 2], 0.014, gold);
  // side wings embracing the forecourt
  for (const [s, k] of [[-1, 2], [1, 3]] as const) {
    const a0 = s < 0 ? -u : u - 0.14, a1 = a0 + 0.14;
    const w = blk(c, a0, v1 + 0.016, a1, bv * 0.3, Y0, 1, indigo, white, k, { wFrac: 0.5, winH: 0.064 });
    roofOn(c, a0, v1 + 0.016, a1, bv * 0.3, w + 0.004, 0.08, jade, 'gable', gold, { ridgeU: false, overhang: 0.02, gableWall: white });
  }
  // central gabled entrance
  slab(c, -0.1, v1, 0.1, v1 + 0.085, t - 0.11, 0.018, white);
  for (const s of [-1, 1]) f.cyl(f.b.s, s * 0.082, Y0, v1 + 0.07, 0.012, t - Y0 - 0.11, wc(white), 8);
  roofOn(c, -0.1, v1 - 0.03, 0.1, v1 + 0.07, t + 0.012, 0.09, jade, 'gable', gold, { ridgeU: false, overhang: 0.024, gableWall: white });
  door(c, -0.022, v1, Y0 + 0.004, 0.036, 0.09, red);
  door(c, 0.022, v1, Y0 + 0.004, 0.036, 0.09, red);
  slab(c, -0.048, v1 + 0.008, 0.048, v1 + 0.016, Y0 + 0.098, 0.016, gold);
  lantern(c, -0.066, v1 + 0.052, t - 0.14, rgb('#ff5a3a'));
  lantern(c, 0.066, v1 + 0.052, t - 0.14, rgb('#ff5a3a'));
  // forecourt tiles, pots and the front wall with a roofed gate
  for (let i = 0; i < 3; i++) ground(c, -0.14 + i * 0.1, v1 + 0.1, -0.06 + i * 0.1, bv * 0.5, rgb('#a9584a'), 1);
  const wz = bv * 0.62;
  yardWall(c, -u - 0.02, -bv * 0.84, u + 0.02, wz, 0.07, 0.022, white, jade, 0.18);
  for (const s of [-1, 1]) slab(c, s * 0.1 - 0.022, wz - 0.034, s * 0.1 + 0.022, wz + 0.01, Y0, 0.14, indigo);
  roofOn(c, -0.13, wz - 0.038, 0.13, wz + 0.014, Y0 + 0.144, 0.055, jade, 'gable', gold, { ridgeU: true, overhang: 0.01, gableWall: white });
  for (const s of [-1, 1]) {
    for (const dv of [0.02, 0.24]) {
      f.cyl(f.b.s, s * u * 0.46, Y0, dv * bv, 0.022, 0.032, wc(white), 8, 0.028);
      f.dome(f.b.s, s * u * 0.46, Y0 + 0.032, dv * bv, 0.03, wc(LEAF), 6, 2, 1);
    }
    palm(c, s * bu * 0.4, hv - 0.12, 0.2);
    tree(c, s * bu * 0.86, bv * 0.68, 0.45);
  }
  ground(c, -0.08, wz, 0.08, hv - 0.03, PAVING, 1);
  belt(c, 'palm', 0.7);
}

/** Norwegian dragon-style summer villa: oxblood timber, stacked crossing gables, dragon finials and a tower. */
function buildDragonVilla(lot: Lot): void {
  const c = mk(lot, 5263);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5c8a52'));
  const red = rgb('#9c3b30'), white = rgb('#f1ead8'), roof = rgb('#566069'), gold = rgb('#d9a83c'), rock = rgb('#98948a');
  const u0 = -bu * 0.6, u1 = bu * 0.3, v0 = -bv * 0.6, v1 = -bv * 0.1;
  slab(c, u0 - 0.04, v0 - 0.04, bu * 0.66, v1 + 0.1, Y0, 0.042, rock);
  const t = blk(c, u0, v0, u1, v1, Y0 + 0.042, 2, red, white, 1, { wFrac: 0.5, winH: 0.058, bands: true });
  // dragon heads rearing from gable apexes
  const dragon = (x: number, y: number, z: number, dx: number, dz: number): void => {
    strut(c, [x, y - 0.012, z], [x + dx * 0.045, y + 0.03, z + dz * 0.045], 0.012, gold);
    strut(c, [x + dx * 0.045, y + 0.03, z + dz * 0.045], [x + dx * 0.078, y + 0.028, z + dz * 0.078], 0.012, gold);
  };
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const r1 = roofOn(c, u0, v0, u1, v1, t + 0.003, 0.14, roof, 'gable', white, { ridgeU: true, overhang: 0.03, gableWall: red });
  dragon(u0 - 0.02, r1, vm, -1, 0);
  const r2 = roofOn(c, um - 0.1, vm, um + 0.1, v1 + 0.075, t + 0.02, 0.15, roof, 'gable', white, { ridgeU: false, overhang: 0.022, gableWall: red });
  dragon(um, r2, v1 + 0.086, 0, 1);
  slab(c, um - 0.1, v1 + 0.008, um + 0.1, v1 + 0.075, t - 0.006, 0.026, white);
  for (const s of [-1, 1]) slab(c, um + s * 0.088 - 0.008, v1 + 0.056, um + s * 0.088 + 0.008, v1 + 0.072, Y0 + 0.042, t - Y0 - 0.048, white);
  pane(c, um, v1 + 0.075, 0, 1, -0.04, 0.04, t + 0.036, t + 0.08, 0.6, 0.003);
  // corner tower with a tiered pyramid spire
  const tu0 = u1 + 0.006, tu1 = bu * 0.6, tv0 = -bv * 0.42, tv1 = -bv * 0.08;
  const tt = blk(c, tu0, tv0, tu1, tv1, Y0 + 0.042, 3, red, white, 2, { wFrac: 0.5, winH: 0.058 });
  slab(c, tu0 - 0.012, tv0 - 0.012, tu1 + 0.012, tv1 + 0.012, tt - 0.01, 0.022, white);
  const tm = (tu0 + tu1) / 2, tz = (tv0 + tv1) / 2;
  roofOn(c, tu0 + 0.008, tv0 + 0.008, tu1 - 0.008, tv1 - 0.008, tt + 0.014, 0.07, roof, 'hip', white, { overhang: 0.04 });
  slab(c, tm - 0.03, tz - 0.03, tm + 0.03, tz + 0.03, tt + 0.06, 0.05, red);
  roofOn(c, tm - 0.03, tz - 0.03, tm + 0.03, tz + 0.03, tt + 0.112, 0.11, roof, 'hip', white, { overhang: 0.02 });
  f.cyl(f.b.m, tm, tt + 0.22, tz, 0.006, 0.06, wc(gold), 4, 0.002);
  // gallery porch
  slab(c, u0, v1 + 0.008, um - 0.11, v1 + 0.07, Y0 + 0.148, 0.012, white);
  posts(c, u0 + 0.008, v1 + 0.012, um - 0.118, v1 + 0.062, Y0 + 0.042, 0.106, 3, 2, 0.011, white);
  detail(f, () => fence(f, u0 + 0.004, v1 + 0.012, um - 0.114, v1 + 0.066, 0.032, wc(red), 0, Y0 + 0.16));
  door(c, um, v1, Y0 + 0.046, 0.054, 0.086, white);
  lantern(c, um + 0.05, v1 + 0.022, Y0 + 0.12);
  chimney(c, u0 + 0.1, vm - 0.03, t + 0.08, 0.11, white);
  for (let i = 0; i < 4; i++) slab(c, um - 0.052, v1 + 0.106 + i * 0.022, um + 0.052, v1 + 0.128 + i * 0.022, Y0, 0.036 - i * 0.008, rock);
  ground(c, um - 0.05, v1 + 0.2, um + 0.05, hv - 0.03, GRAVEL, 1);
  for (const [du, dv, r] of [[-0.7, 0.34, 0.07], [-0.56, 0.42, 0.042], [0.66, 0.3, 0.085], [0.78, -0.02, 0.05]] as const) f.dome(f.b.s, du * bu, Y0, dv * bv, r, wc(rock), 7, 3, 0.6);
  for (const [du, dv, s] of [[-0.84, -0.66, 0.9], [-0.86, -0.1, 0.65], [0.84, -0.66, 1], [0.82, 0.62, 0.6], [-0.6, 0.74, 0.55], [0.4, 0.7, 0.45]] as const) tree(c, du * bu, dv * bv, s, true);
  belt(c, 'pine', 0.95);
}

/** Baroque hunting lodge: a tall octagonal hall under a copper dome with four low wings. */
function buildHuntingLodge(lot: Lot): void {
  const c = mk(lot, 5267);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5f8c46'));
  const ochre = rgb('#e5b153'), white = rgb('#f8f3e2'), copper = rgb('#57a68e'), slate = rgb('#6c6f7a');
  const r = bu * 0.26, z = -bv * 0.14;
  f.cyl(f.b.s, 0, Y0, z, bu * 0.82, 0.008, wc(GRAVEL), 16, bu * 0.82);
  const H = 0.3;
  f.cyl(f.b.s, 0, Y0, z, r, H, wc(ochre), 8, r);
  f.cyl(f.b.s, 0, Y0 + H, z, r * 1.1, 0.024, wc(white), 8, r * 1.1);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const nu = Math.cos(a), nv = Math.sin(a), ap = r * Math.cos(Math.PI / 8);
    pane(c, nu * ap, z + nv * ap, nu, nv, -r * 0.2, r * 0.2, Y0 + 0.17, Y0 + 0.26, 0.55, 0.004);
    f.face(f.b.s, nu * ap, z + nv * ap, nu, nv, -r * 0.26, r * 0.26, Y0 + 0.262, Y0 + 0.274, wc(white), 0, 0.006);
  }
  f.dome(f.b.s, 0, Y0 + H + 0.024, z, r * 1.02, wc(copper), 8, 4, 0.9);
  const dy = Y0 + H + 0.024 + r * 0.9;
  f.cyl(f.b.s, 0, dy - 0.012, z, 0.032, 0.056, wc(white), 8);
  f.dome(f.b.s, 0, dy + 0.044, z, 0.036, wc(copper), 8, 3, 1);
  lantern(c, 0, z + 0.034, dy + 0.012);
  // four wings
  const w = 0.075, len = bu * 0.36, q = r * 0.86;
  const wings: Array<[number, number, number, number, boolean]> = [
    [-q - len, z - w, -q, z + w, true],
    [q, z - w, q + len, z + w, true],
    [-w, z - q - len, w, z - q, false],
    [-w, z + q, w, z + q + len, false],
  ];
  wings.forEach(([a0, b0, a1, b1, ridgeU], i) => {
    const t = blk(c, a0, b0, a1, b1, Y0, 1, ochre, white, i + 1, { wFrac: 0.5, winH: 0.064 });
    roofOn(c, a0, b0, a1, b1, t + 0.004, 0.08, slate, 'hip', white, { ridgeU, overhang: 0.018 });
  });
  const front = z + q + len;
  door(c, 0, front, Y0 + 0.014, 0.056, 0.09, rgb('#5a3b28'));
  f.gable(f.b.s, 0, Y0 + 0.135, front + 0.011, 0.09, 0.02, 0.04, wc(white), false, 0.002);
  detail(f, () => {
    for (const s of [-1, 1]) {
      strut(c, [0, Y0 + 0.15, front + 0.028], [s * 0.04, Y0 + 0.192, front + 0.028], 0.007, rgb('#efe2c4'));
      strut(c, [s * 0.022, Y0 + 0.172, front + 0.028], [s * 0.02, Y0 + 0.2, front + 0.028], 0.006, rgb('#efe2c4'));
    }
  });
  lantern(c, -0.046, front + 0.02, Y0 + 0.08);
  lantern(c, 0.046, front + 0.02, Y0 + 0.08);
  ground(c, -0.06, front, 0.06, hv - 0.03, GRAVEL, 3);
  // kennel yard and a ring of forest
  fence(f, bu * 0.44, bv * 0.26, bu * 0.8, bv * 0.56, 0.042, wc(TIMBER), 0, Y0);
  slab(c, bu * 0.5, bv * 0.3, bu * 0.64, bv * 0.4, Y0, 0.05, TIMBER);
  roofOn(c, bu * 0.5, bv * 0.3, bu * 0.64, bv * 0.4, Y0 + 0.054, 0.035, slate, 'gable', white, { ridgeU: true, overhang: 0.008, gableWall: TIMBER });
  for (const [du, dv, s] of [[-0.72, -0.76, 0.75], [-0.34, -0.86, 0.6], [0.36, -0.86, 0.68], [0.74, -0.72, 0.8], [-0.86, 0.42, 0.66], [-0.56, 0.72, 0.6], [0.46, 0.76, 0.55], [0.86, -0.14, 0.5]] as const) tree(c, du * bu, dv * bv, s, du < 0);
  if (hu > 0.9) belt(c, 'oak', 0.9);
}

/** Summer palace: a long yellow single-storey house with a domed centre, on vine terraces split by a great stair. */
function buildTerracePalace(lot: Lot): void {
  const c = mk(lot, 5269);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6d9a4a'));
  const yellow = rgb('#eec35a'), white = rgb('#faf5e6'), green = rgb('#5c9c86'), stone = rgb('#c4a982'), vine = rgb('#4f7f30');
  const s = f.b.s;
  const u = bu * 0.86, gap = 0.062;
  const top = 0.17;
  // top terrace
  slab(c, -u, -bv * 0.86, u, -bv * 0.36, Y0, top, stone);
  // lower vine terraces either side of the stair
  const bands: Array<[number, number, number]> = [[-0.36, -0.1, 0.126], [-0.1, 0.16, 0.084], [0.16, 0.42, 0.042]];
  for (const [b0, b1, h] of bands) {
    for (const k of [-1, 1]) {
      const a0 = k < 0 ? -u : gap, a1 = k < 0 ? -gap : u;
      slab(c, a0, b0 * bv, a1, b1 * bv, Y0, h, stone);
      slab(c, a0 + 0.02, b0 * bv + 0.028, a1 - 0.02, b1 * bv - 0.028, Y0 + h, 0.022, vine);
      const n = Math.max(3, Math.round((a1 - a0) / 0.08));
      for (let i = 0; i < n; i++) {
        const x = a0 + ((i + 0.5) / n) * (a1 - a0);
        archFace(f, s, x, b1 * bv, 0, 1, 0, 0.018, Y0 + 0.006, Y0 + h - 0.006, wc(rgb('#3c5c34')), 0, 0.003, 6);
      }
    }
  }
  // great stair
  const run = bv * 0.78, n = 12;
  for (let i = 0; i < n; i++) slab(c, -gap + 0.004, -bv * 0.36 + (i * run) / n, gap - 0.004, -bv * 0.36 + ((i + 1) * run) / n, Y0, top * (1 - (i + 0.5) / n), i % 2 ? white : shade(white, 0.88));
  // palace: low range, end pavilions and bowed centre
  const y = Y0 + top, p0 = -bv * 0.78, p1 = -bv * 0.52;
  const a = u - 0.06;
  slab(c, -a, p0, a, p1, y, 0.115, yellow);
  slab(c, -a - 0.012, p0 - 0.012, a + 0.012, p1 + 0.012, y + 0.115, 0.018, white);
  slab(c, -a + 0.02, p0 + 0.02, a - 0.02, p1 - 0.02, y + 0.133, 0.022, green);
  for (let i = 0; i < 10; i++) {
    const x = -a + ((i + 0.5) / 10) * a * 2;
    if (Math.abs(x) < 0.11) continue;
    archFace(f, f.b.g, x, p1, 0, 1, 0, 0.02, y + 0.008, y + 0.09, dayGlassTint(wc(GLASS), WARM_LIT, c.on, 0.15), c.on ? 0.55 : 0, 0.004, 6);
    f.cyl(s, x, y + 0.133, p1 - 0.004, 0.006, 0.026, wc(white), 6, 0.012);
  }
  const cz = (p0 + p1) / 2 + 0.022;
  f.cyl(s, 0, y, cz, 0.11, 0.15, wc(yellow), 12, 0.11);
  f.cyl(s, 0, y + 0.15, cz, 0.122, 0.02, wc(white), 12, 0.122);
  f.dome(s, 0, y + 0.17, cz, 0.108, wc(green), 12, 5, 0.85);
  f.cyl(s, 0, y + 0.25, cz, 0.022, 0.04, wc(white), 8);
  f.dome(s, 0, y + 0.29, cz, 0.026, wc(rgb('#d9ae45')), 8, 3, 1);
  for (const x of [-0.052, 0, 0.052]) {
    const zz = cz + Math.sqrt(0.11 * 0.11 - x * x) * 0.985;
    pane(c, x, zz, 0, 1, -0.016, 0.016, y + 0.018, y + 0.11, 0.55, 0.004);
  }
  for (const k of [-1, 1]) {
    slab(c, k * a - 0.05, p0 - 0.02, k * a + 0.05, p1 + 0.04, y, 0.15, yellow);
    roofOn(c, k * a - 0.05, p0 - 0.02, k * a + 0.05, p1 + 0.04, y + 0.154, 0.07, green, 'hip', white, { overhang: 0.012 });
    pane(c, k * a, p1 + 0.04, 0, 1, -0.022, 0.022, y + 0.02, y + 0.11, 0.55, 0.004);
    lantern(c, k * (gap + 0.012), -bv * 0.37, y);
  }
  // fountain and parterres at the foot
  pool(c, -0.11, bv * 0.54, 0.11, bv * 0.76, white);
  f.cyl(s, 0, Y0 + 0.02, bv * 0.65, 0.014, 0.075, wc(white), 8, 0.006);
  for (const k of [-1, 1]) {
    const a0 = k < 0 ? -u * 0.86 : 0.18, a1 = k < 0 ? -0.18 : u * 0.86;
    slab(c, a0, bv * 0.52, a1, bv * 0.76, Y0, 0.012, HEDGE);
    slab(c, a0 + 0.035, bv * 0.57, a1 - 0.035, bv * 0.71, Y0, 0.02, k < 0 ? rgb('#c4536a') : rgb('#e4b040'));
    tree(c, k * bu * 0.9, bv * 0.86, 0.42, true);
  }
  ground(c, -0.05, bv * 0.78, 0.05, hv - 0.03, GRAVEL, 1);
  belt(c, 'oak', 0.66);
}

/** Botanist's villa: a red brick house joined to a great curved glass palm house. */
function buildPalmHouseVilla(lot: Lot): void {
  const c = mk(lot, 5273);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#68984c'));
  const brick = rgb('#ab5540'), cream = rgb('#f0e8d2'), slate = rgb('#5d6c80'), rib = rgb('#f4f6f2'), glass = rgb('#8fc2c0');
  const u0 = -bu * 0.82, u1 = -bu * 0.1, v0 = -bv * 0.7, v1 = -bv * 0.04;
  const t = blk(c, u0, v0, u1, v1, Y0, 3, brick, cream, 1, { wFrac: 0.44, winH: 0.06, bands: true, cornice: true, corniceOut: 0.016 });
  roofOn(c, u0, v0, u1, v1, t + 0.004, 0.11, slate, 'hip', cream, { overhang: 0.018 });
  chimney(c, u0 + 0.07, v0 + 0.08, t + 0.02, 0.15, brick, 0.046);
  chimney(c, u1 - 0.07, v0 + 0.08, t + 0.02, 0.15, brick, 0.046);
  const um = (u0 + u1) / 2;
  slab(c, um - 0.07, v1, um + 0.07, v1 + 0.08, Y0 + 0.116, 0.018, cream);
  for (const s of [-1, 1]) f.cyl(f.b.s, um + s * 0.058, Y0, v1 + 0.066, 0.011, 0.116, wc(cream), 8);
  door(c, um, v1, Y0 + 0.008, 0.056, 0.092, rgb('#3c5c48'));
  lantern(c, um + 0.05, v1 + 0.022, Y0 + 0.074);
  // palm house: low glazed walls, barrel vault, raised clerestory
  const g0 = u1 + 0.016, g1 = bu * 0.82, h0 = -bv * 0.6, h1 = bv * 0.06;
  slab(c, g0, h0 - 0.008, g1 + 0.008, h1 + 0.008, Y0, 0.034, cream);
  const col = dayGlassTint(wc(glass), WARM_LIT, c.on, 0.15);
  f.rbox(f.b.g, g0 + 0.004, h0, g1, h1, Y0 + 0.034, 0.09, col, { e: c.on ? 0.4 : 0 });
  const spring = Y0 + 0.124;
  f.barrelU(f.b.g, g0 + 0.004, g1, h0, h1, spring, 0.16, col, 10, c.on ? 0.4 : 0, col);
  detail(f, () => {
    // ribs are the vault scaled by 1.05 both ways: proud of the glass and parallel to its facets (no z-fight)
    const hm = (h0 + h1) / 2, rv = ((h1 - h0) / 2) * 1.05;
    for (let i = 0; i <= 6; i++) {
      const x = g0 + 0.008 + ((g1 - g0 - 0.012) * i) / 6;
      let prev: [number, number, number] = [x, spring, hm + rv];
      for (let k = 1; k <= 10; k++) {
        const a = (k / 10) * Math.PI;
        const next: [number, number, number] = [x, spring + Math.sin(a) * 0.16 * 1.05, hm + Math.cos(a) * rv];
        strut(c, prev, next, 0.006, rib);
        prev = next;
      }
      slab(c, x - 0.004, h1, x + 0.004, h1 + 0.005, Y0 + 0.034, 0.09, rib);
    }
    slab(c, g0 + 0.004, h1, g1, h1 + 0.007, spring - 0.006, 0.01, rib);
  });
  const hm = (h0 + h1) / 2;
  const mu = (g0 + g1) / 2;
  slab(c, mu - 0.09, hm - 0.045, mu + 0.09, hm + 0.045, spring + 0.14, 0.05, rib);
  f.barrelU(f.b.g, mu - 0.09, mu + 0.09, hm - 0.045, hm + 0.045, spring + 0.19, 0.05, col, 6, c.on ? 0.4 : 0, col);
  f.cyl(f.b.m, mu, spring + 0.238, hm, 0.006, 0.045, wc(rib), 4, 0.002);
  // specimen beds and a lily basin
  pool(c, bu * 0.16, bv * 0.34, bu * 0.56, bv * 0.66, cream);
  ground(c, um - 0.05, v1 + 0.08, um + 0.05, hv - 0.03, GRAVEL, 1);
  palm(c, bu * 0.72, bv * 0.3, 0.2);
  palm(c, bu * 0.74, bv * 0.72, 0.24);
  clumps(c, [bu * 0.08, bv * 0.8], [bu * 0.6, bv * 0.8], 6, 0.024, rgb('#d9557a'), LEAF);
  for (const [du, dv] of [[-0.78, 0.4], [-0.3, 0.72], [-0.82, 0.8], [0.6, -0.84]] as const) tree(c, du * bu, dv * bv, 0.5);
  belt(c, 'oak', 0.7);
}

/** Damascene courtyard house: striped stone ranges round a fountain court with a tall pointed iwan. */
function buildDamasceneHouse(lot: Lot): void {
  const c = mk(lot, 5279);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#c9b794'));
  const cream = rgb('#ead9b4'), black = rgb('#545058'), rose = rgb('#c4766a'), teal = rgb('#3f8f93');
  const u = bu * 0.86, v0 = -bv * 0.86, v1 = bv * 0.74, w = 0.17;
  ground(c, -u + w, v0 + w, u - w, v1 - w, rgb('#e6d8bc'), 1);
  for (let i = 0; i < 4; i++) ground(c, -u + w, v0 + w + 0.06 + i * ((v1 - v0 - 2 * w) / 4), u - w, v0 + w + 0.09 + i * ((v1 - v0 - 2 * w) / 4), rose, 2);
  // banded ranges: courses of dark and pale stone, the back one taller
  const range = (a0: number, b0: number, a1: number, b1: number, courses: number, lift: number): number => {
    let y = Y0 + lift;
    for (let i = 0; i < courses; i++) {
      slab(c, a0, b0, a1, b1, y, 0.036, i % 2 ? black : cream);
      y += 0.036;
    }
    slab(c, a0 - 0.008, b0 - 0.008, a1 + 0.008, b1 + 0.008, y, 0.018, cream);
    return y + 0.018;
  };
  const back = range(-u, v0, u, v0 + w, 8, 0);
  range(-u, v0 + w + 0.012, -u + w, v1 - w - 0.012, 4, 0.0016);
  range(u - w, v0 + w + 0.012, u, v1 - w - 0.012, 4, 0.0016);
  const front = range(-u, v1 - w, u, v1, 5, 0.0032);
  // windows
  for (const x of [-u * 0.68, -u * 0.42, u * 0.42, u * 0.68]) {
    pane(c, x, v0 + w, 0, 1, -0.022, 0.022, Y0 + 0.17, Y0 + 0.248, 0.55);
    pane(c, x, v1, 0, 1, -0.022, 0.022, Y0 + 0.075, Y0 + 0.145, 0.55);
  }
  for (const s of [-1, 1]) for (const z of [-0.12, 0.08]) pane(c, s * u, z, s, 0, -0.022, 0.022, Y0 + 0.06, Y0 + 0.122, 0.55);
  // tall iwan on the back range, facing the court
  slab(c, -0.13, v0 + w - 0.02, 0.13, v0 + w + 0.026, Y0, back - Y0 + 0.07, cream);
  archFace(f, f.b.s, 0, v0 + w + 0.026, 0, 1, 0, 0.092, Y0 + 0.004, back + 0.034, wc(black), 0, 0.003, 8);
  archFace(f, f.b.s, 0, v0 + w + 0.026, 0, 1, 0, 0.074, Y0 + 0.004, back + 0.012, wc(teal), 0, 0.0055, 8);
  lantern(c, 0, v0 + w + 0.044, Y0 + 0.16);
  f.dome(f.b.s, -u + 0.11, back, v0 + w / 2, 0.072, wc(rose), 10, 4, 0.9);
  f.dome(f.b.s, u - 0.11, back, v0 + w / 2, 0.072, wc(rose), 10, 4, 0.9);
  // gate on the street front
  slab(c, -0.085, v1 - 0.02, 0.085, v1 + 0.016, Y0, front - Y0 + 0.04, cream);
  archFace(f, f.b.s, 0, v1 + 0.016, 0, 1, 0, 0.05, Y0 + 0.004, Y0 + 0.17, wc(rgb('#4f3424')), 0, 0.004, 8);
  lantern(c, -0.068, v1 + 0.03, Y0 + 0.12);
  // octagonal fountain and lemon trees
  const cz = (v0 + v1) / 2 + 0.02;
  f.cyl(f.b.s, 0, Y0, cz, 0.1, 0.028, wc(cream), 8, 0.1, wc(black));
  f.cyl(f.b.g, 0, Y0 + 0.03, cz, 0.074, 0.002, wc(POOL_WATER), 8, 0.074, wc(POOL_WATER), c.on ? POOL_E : 0);
  f.cyl(f.b.s, 0, Y0 + 0.028, cz, 0.014, 0.05, wc(cream), 8);
  f.cyl(f.b.s, 0, Y0 + 0.078, cz, 0.036, 0.012, wc(rose), 8);
  for (const s of [-1, 1]) for (const t of [-1, 1]) tree(c, s * (u - w - 0.1), cz + t * 0.14, 0.4);
  ground(c, -0.08, v1, 0.08, hv - 0.03, PAVING, 1);
  belt(c, 'palm', 0.7);
}

/** Steamboat Gothic house: white double galleries trimmed with gingerbread, twin cupolas and an oak alley. */
function buildSteamboatHouse(lot: Lot): void {
  const c = mk(lot, 5281);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#66964a'));
  const white = rgb('#fbf8ee'), butter = rgb('#f2d98a'), roof = rgb('#8a4a42'), green = rgb('#41705a');
  const u = bu * 0.56, v0 = -bv * 0.74, v1 = -bv * 0.36, d = 0.1;
  slab(c, -u - 0.02, v0 - 0.02, u + 0.02, v1 + d + 0.016, Y0, 0.032, rgb('#b96f55'));
  const t = blk(c, -u, v0, u, v1, Y0 + 0.032, 2, butter, white, 1, { wFrac: 0.4, winH: 0.072 });
  const mid = Y0 + 0.032 + 0.118;
  slab(c, -u - 0.006, v1, u + 0.006, v1 + d, mid, 0.014, white);
  slab(c, -u - 0.01, v1, u + 0.01, v1 + d + 0.006, t - 0.004, 0.02, white);
  posts(c, -u + 0.008, v1 + 0.012, u - 0.008, v1 + d - 0.008, Y0 + 0.032, mid - Y0 - 0.032, 8, 2, 0.01, white);
  posts(c, -u + 0.008, v1 + 0.012, u - 0.008, v1 + d - 0.008, mid + 0.014, t - mid - 0.018, 8, 2, 0.01, white);
  detail(f, () => {
    slab(c, -u + 0.008, v1 + d - 0.012, u - 0.008, v1 + d - 0.004, mid + 0.044, 0.008, white);
    const n = 14;
    for (let i = 0; i < n; i++) {
      const x = -u + ((i + 0.5) / n) * u * 2;
      for (const y of [mid, t - 0.004]) f.tri(f.b.s, [x - 0.022, y, v1 + d + 0.009], [x, y - 0.024, v1 + d + 0.009], [x + 0.022, y, v1 + d + 0.009], wc(white));
    }
  });
  roofOn(c, -u, v0, u, v1 + d - 0.02, t + 0.02, 0.1, roof, 'hip', white, { overhang: 0.026 });
  for (const s of [-1, 1]) {
    const cu = s * u * 0.52, cz = (v0 + v1) / 2;
    f.cyl(f.b.s, cu, t + 0.05, cz, 0.052, 0.1, wc(white), 8);
    pane(c, cu, cz + 0.048, 0, 1, -0.012, 0.012, t + 0.092, t + 0.132, 0.6, 0.003);
    f.cyl(f.b.s, cu, t + 0.15, cz, 0.066, 0.012, wc(butter), 8);
    f.dome(f.b.s, cu, t + 0.162, cz, 0.054, wc(green), 8, 4, 1.2);
    f.cyl(f.b.m, cu, t + 0.222, cz, 0.006, 0.04, wc(butter), 4, 0.002);
  }
  // front dormer gable with a sunburst window
  roofOn(c, -0.09, v1 - 0.05, 0.09, v1 + d - 0.006, t + 0.028, 0.11, roof, 'gable', white, { ridgeU: false, overhang: 0.014, gableWall: white });
  archFace(f, f.b.g, 0, v1 + d - 0.006, 0, 1, 0, 0.032, t + 0.036, t + 0.09, wc(rgb('#56748a')), c.on ? 0.55 : 0, 0.004, 8);
  door(c, 0, v1, Y0 + 0.036, 0.056, 0.09, green);
  lantern(c, 0.052, v1 + 0.022, Y0 + 0.11);
  // picket fence and the oak alley
  fence(f, -bu * 0.9, -bv * 0.88, bu * 0.9, bv * 0.9, 0.04, wc(white), 0.18, Y0);
  ground(c, -0.085, v1 + d + 0.016, 0.085, hv - 0.03, rgb('#d8c6a0'), 1);
  for (const s of [-1, 1]) {
    for (const dv of [0.06, 0.52]) tree(c, s * bu * 0.46, dv * bv, 0.92);
    tree(c, s * bu * 0.78, -bv * 0.58, 0.55);
    clumps(c, [s * 0.12, v1 + d + 0.05], [s * u, v1 + d + 0.05], 6, 0.02, rgb('#e8e4f0'), rgb('#d86a8a'));
  }
  belt(c, 'oak', 0.95);
}

// ============================================================================
// AGE III (16): mid-century and contemporary estates
// ============================================================================

/** Great A-frame retreat: two roof planes to the ground, a fully glazed gable, deck and hot tub. */
function buildGreatAFrame(lot: Lot): void {
  const c = mk(lot, 5283);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5d8a4a'));
  const shingle = rgb('#a2533a'), wood = rgb('#c9975f'), trim = rgb('#f3ead6'), stone = rgb('#9d978b');
  const w = bu * 0.46, v0 = -bv * 0.66, v1 = bv * 0.04, apex = 0.56, y = Y0 + 0.03;
  slab(c, -w - 0.03, v0 - 0.02, w + 0.03, v1 + 0.012, Y0, 0.03, stone);
  const s = f.b.s;
  // roof planes (front and back overhang the gables)
  const a = v0 - 0.03, b = v1 + 0.045;
  f.quad(s, [w + 0.02, y, b], [w + 0.02, y, a], [0, y + apex, a], [0, y + apex, b], wc(shingle));
  f.quad(s, [-w - 0.02, y, a], [-w - 0.02, y, b], [0, y + apex, b], [0, y + apex, a], wc(shade(shingle, 0.86)));
  detail(f, () => {
    for (let i = 1; i < 6; i++) {
      const k = i / 6, x = (w + 0.02) * (1 - k);
      for (const sg of [-1, 1]) slab(c, sg * x - 0.006, a, sg * x + 0.012 * sg + 0.006, b, y + apex * k, 0.008, shade(shingle, 0.78));
    }
  });
  slab(c, -0.012, a - 0.004, 0.012, b + 0.004, y + apex - 0.008, 0.022, trim);
  // gable walls
  f.tri(s, [-w, y, v1], [w, y, v1], [0, y + apex - 0.012, v1], wc(wood));
  f.tri(s, [w, y, v0], [-w, y, v0], [0, y + apex - 0.012, v0], wc(shade(wood, 0.85)));
  // barge boards
  for (const sg of [-1, 1]) strut(c, [sg * (w + 0.018), y, b], [0, y + apex - 0.012, b], 0.018, trim);
  // glazing: three tiers narrowing with the roof
  for (const [y0, y1] of [[0.012, 0.13], [0.15, 0.27], [0.29, 0.37]] as const) {
    const half = w * (1 - (y1 + 0.02) / apex) - 0.012;
    const n = half > 0.14 ? 4 : half > 0.07 ? 2 : 1;
    for (let i = 0; i < n; i++) pane(c, 0, v1, 0, 1, -half + (i * 2 * half) / n + 0.006, -half + ((i + 1) * 2 * half) / n - 0.006, y + y0, y + y1, 0.6, 0.004);
  }
  chimney(c, -w * 0.5, v0 + 0.14, y + 0.2, 0.28, stone, 0.055);
  // deck, stair and hot tub
  slab(c, -w - 0.08, v1 + 0.016, w + 0.08, bv * 0.46, Y0, 0.045, wood);
  detail(f, () => fence(f, -w - 0.076, v1 + 0.02, w + 0.076, bv * 0.455, 0.036, wc(trim), 0.16, Y0 + 0.045));
  for (let i = 0; i < 3; i++) slab(c, -0.075, bv * 0.46 + 0.004 + i * 0.024, 0.075, bv * 0.46 + 0.028 + i * 0.024, Y0, 0.034 - i * 0.01, wood);
  f.cyl(s, w * 0.56, Y0 + 0.045, bv * 0.26, 0.062, 0.036, wc(shade(wood, 0.7)), 10, 0.062, wc(trim));
  f.cyl(f.b.g, w * 0.56, Y0 + 0.083, bv * 0.26, 0.048, 0.002, wc(POOL_WATER), 10, 0.048, wc(POOL_WATER), c.on ? POOL_E : 0);
  lantern(c, -w * 0.62, v1 + 0.03, Y0 + 0.08);
  ground(c, -0.06, bv * 0.46 + 0.08, 0.06, hv - 0.03, GRAVEL, 1);
  for (const [du, dv, sz] of [[-0.82, -0.66, 1], [-0.8, 0.06, 0.78], [-0.72, 0.66, 0.6], [0.82, -0.6, 0.9], [0.8, -0.06, 0.66], [0.66, 0.74, 0.55]] as const) tree(c, du * bu, dv * bv, sz, true);
  belt(c, 'pine', 0.95);
}

/** Horse stud: a long gambrel-roofed stable with twin cupolas, the owner's house and white-railed paddocks. */
function buildHorseStud(lot: Lot): void {
  const c = mk(lot, 5285);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6fa348'));
  const white = rgb('#f6f4ec'), roof = rgb('#35664c'), green = rgb('#2f5a44'), sand = rgb('#d3ad77');
  const s = f.b.s;
  const a0 = -bu * 0.84, a1 = bu * 0.3, b0 = -bv * 0.82, b1 = -bv * 0.44;
  slab(c, a0, b0, a1, b1, Y0, 0.11, white);
  // gambrel roof with white gable ends
  const t = Y0 + 0.11, d = b1 - b0, ov = 0.022;
  const prof: Array<[number, number]> = [[b0 - ov, t], [b0 + d * 0.18, t + 0.095], [b0 + d * 0.5, t + 0.14], [b1 - d * 0.18, t + 0.095], [b1 + ov, t]];
  for (let i = 0; i < prof.length - 1; i++) {
    const [v0, y0] = prof[i], [v1, y1] = prof[i + 1];
    f.quad(s, [a0 - ov, y0, v0], [a0 - ov, y1, v1], [a1 + ov, y1, v1], [a1 + ov, y0, v0], wc(i % 2 ? roof : shade(roof, 1.12)));
  }
  for (let i = 1; i < prof.length - 2; i++) {
    const [v0, y0] = prof[i], [v1, y1] = prof[i + 1];
    f.tri(s, [a1, t, b0], [a1, y0, v0], [a1, y1, v1], wc(white));
    f.tri(s, [a0, t, b0], [a0, y1, v1], [a0, y0, v0], wc(white));
  }
  const [, yl] = prof[3];
  f.tri(s, [a1, t, b0], [a1, yl, prof[3][0]], [a1, t, b1], wc(white));
  f.tri(s, [a0, t, b1], [a0, yl, prof[3][0]], [a0, t, b0], wc(white));
  const vm = b0 + d * 0.5;
  for (const k of [0.28, 0.72]) {
    const x = a0 + (a1 - a0) * k;
    slab(c, x - 0.036, vm - 0.036, x + 0.036, vm + 0.036, t + 0.12, 0.07, white);
    roofOn(c, x - 0.036, vm - 0.036, x + 0.036, vm + 0.036, t + 0.194, 0.06, roof, 'hip', white, { overhang: 0.014 });
    f.cyl(f.b.m, x, t + 0.25, vm, 0.004, 0.038, wc(IRON), 4, 0.002);
  }
  // stable half doors
  for (let i = 0; i < 5; i++) {
    const x = a0 + ((i + 0.5) / 5) * (a1 - a0);
    f.face(s, x, b1, 0, 1, -0.028, 0.028, Y0 + 0.004, Y0 + 0.052, wc(green), 0, 0.006);
    f.face(s, x, b1, 0, 1, -0.028, 0.028, Y0 + 0.056, Y0 + 0.092, wc(rgb('#2c2622')), 0, 0.006);
    detail(f, () => {
      strut(c, [x - 0.026, Y0 + 0.008, b1 + 0.01], [x + 0.026, Y0 + 0.044, b1 + 0.01], 0.006, white);
      strut(c, [x + 0.026, Y0 + 0.008, b1 + 0.012], [x - 0.026, Y0 + 0.044, b1 + 0.012], 0.006, white);
    });
    if (i % 2 === 0) lantern(c, x + 0.044, b1 + 0.014, Y0 + 0.07);
  }
  // house
  const h0 = bu * 0.42, h1 = bu * 0.84, k0 = -bv * 0.8, k1 = -bv * 0.2;
  const ht = blk(c, h0, k0, h1, k1, Y0, 2, rgb('#b8624a'), white, 1, { wFrac: 0.48, winH: 0.06 });
  roofOn(c, h0, k0, h1, k1, ht + 0.004, 0.1, rgb('#5d6674'), 'gable', white, { ridgeU: false, overhang: 0.02, gableWall: rgb('#b8624a') });
  chimney(c, h0 + 0.05, k0 + 0.07, ht + 0.02, 0.12, rgb('#b8624a'), 0.042);
  door(c, (h0 + h1) / 2, k1, Y0 + 0.004, 0.05, 0.086, green);
  // post-and-rail paddocks
  const rail = (p0: number, q0: number, p1: number, q1: number): void => {
    const run = (x0: number, z0: number, x1: number, z1: number): void => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.085));
      for (let i = 0; i < n; i++) {
        const x = x0 + ((x1 - x0) * i) / n, z = z0 + ((z1 - z0) * i) / n;
        slab(c, x - 0.005, z - 0.005, x + 0.005, z + 0.005, Y0, 0.052, white);
      }
      for (const y of [0.022, 0.04]) bar(c, [x0, z0], [x1, z1], 0.006, Y0 + y, 0.007, white);
    };
    run(p0, q0, p1, q0);
    run(p1, q0, p1, q1);
    run(p1, q1, p0, q1);
    run(p0, q1, p0, q0);
  };
  rail(-bu * 0.86, -bv * 0.14, -bu * 0.04, bv * 0.84);
  rail(bu * 0.12, bv * 0.06, bu * 0.86, bv * 0.84);
  f.cyl(s, bu * 0.49, Y0, bv * 0.45, Math.min(bu, bv) * 0.3, 0.006, wc(sand), 18);
  // horses: body, legs, neck and head
  const horse = (x: number, z: number, dir: number, col: RGB): void => {
    for (const du of [-0.026, 0.026]) for (const dv of [-0.01, 0.01]) slab(c, x + du - 0.004, z + dv - 0.004, x + du + 0.004, z + dv + 0.004, Y0, 0.036, shade(col, 0.7));
    slab(c, x - 0.036, z - 0.016, x + 0.036, z + 0.016, Y0 + 0.036, 0.03, col);
    strut(c, [x + dir * 0.028, Y0 + 0.052, z], [x + dir * 0.052, Y0 + 0.088, z], 0.016, col);
    slab(c, x + dir * 0.062 - 0.018, z - 0.009, x + dir * 0.062 + 0.018, z + 0.009, Y0 + 0.088, 0.02, col);
    strut(c, [x - dir * 0.036, Y0 + 0.062, z], [x - dir * 0.056, Y0 + 0.03, z], 0.01, rgb('#2e2420'));
  };
  horse(-bu * 0.6, bv * 0.14, 1, rgb('#8a4a2a'));
  horse(-bu * 0.3, bv * 0.54, -1, rgb('#3c2e28'));
  horse(bu * 0.49, bv * 0.45, 1, rgb('#d9c7a4'));
  ground(c, -bu * 0.84, -bv * 0.42, bu * 0.36, -bv * 0.18, sand, 1);
  ground(c, -bu * 0.02, -bv * 0.18, bu * 0.1, hv - 0.03, GRAVEL, 2);
  slab(c, -bu * 0.78, bv * 0.66, -bu * 0.64, bv * 0.74, Y0, 0.028, rgb('#8aa0ac'));
  for (const [du, dv, sz] of [[-0.92, -0.32, 0.5], [0.92, -0.04, 0.45]] as const) tree(c, du * bu, dv * bv, sz);
  belt(c, 'oak', 0.82);
}

/** Folded-plate pavilion: a zig-zag white roof over glass walls with a long lap pool. */
function buildFoldedPlateHouse(lot: Lot): void {
  const c = mk(lot, 5287);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#70a552'));
  const white = rgb('#f7f5ee'), coral = rgb('#e2694c'), stone = rgb('#cfc4ae');
  const u0 = -bu * 0.78, u1 = bu * 0.78, v0 = -bv * 0.66, v1 = -bv * 0.16;
  slab(c, u0 - 0.02, v0 - 0.03, u1 + 0.02, v1 + 0.09, Y0, 0.03, stone);
  const y = Y0 + 0.03, H = 0.135, rise = 0.085;
  glassBox(c, u0 + 0.03, v0 + 0.02, u1 - 0.03, v1 - 0.01, y, H, white, 0.1);
  for (const x of [u0 + 0.012, -bu * 0.14, u1 - 0.012]) slab(c, x - 0.012, v0, x + 0.012, v1, y, H + 0.001, coral);
  // accordion roof: gable folds running front to back
  const n = 6, dw = (u1 - u0 + 0.04) / n;
  const a = v0 - 0.035, b = v1 + 0.075, s = f.b.s;
  const yl = y + H + 0.004, yh = yl + rise;
  for (let i = 0; i < n; i++) {
    const x0 = u0 - 0.02 + i * dw, xm = x0 + dw / 2, x1 = x0 + dw;
    f.quad(s, [x0, yl, b], [xm, yh, b], [xm, yh, a], [x0, yl, a], wc(white));
    f.quad(s, [xm, yh, b], [x1, yl, b], [x1, yl, a], [xm, yh, a], wc(shade(white, 0.84)));
    f.tri(s, [x0, yl, v1 - 0.01], [x1, yl, v1 - 0.01], [xm, yh - 0.004, v1 - 0.01], wc(coral));
    f.tri(s, [x1, yl, v0 + 0.02], [x0, yl, v0 + 0.02], [xm, yh - 0.004, v0 + 0.02], wc(coral));
    f.quad(s, [x0, yl - 0.008, b + 0.001], [xm, yh - 0.008, b + 0.001], [xm, yh + 0.006, b + 0.001], [x0, yl + 0.006, b + 0.001], wc(coral));
    f.quad(s, [xm, yh - 0.008, b + 0.001], [x1, yl - 0.008, b + 0.001], [x1, yl + 0.006, b + 0.001], [xm, yh + 0.006, b + 0.001], wc(coral));
  }
  // lap pool, loungers and planting
  pool(c, -bu * 0.66, bv * 0.2, bu * 0.34, bv * 0.56, white);
  ground(c, -bu * 0.74, v1 + 0.1, bu * 0.82, bv * 0.19, stone, 1);
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const x = -bu * 0.5 + i * bu * 0.32;
      slab(c, x - 0.022, bv * 0.06, x + 0.022, bv * 0.16, Y0 + 0.004, 0.012, i % 2 ? rgb('#3f8fb0') : coral);
    }
  });
  f.cyl(f.b.s, bu * 0.6, Y0, bv * 0.36, 0.008, 0.11, wc(white), 5);
  f.cyl(f.b.s, bu * 0.6, Y0 + 0.11, bv * 0.36, 0.09, 0.028, wc(rgb('#efb93b')), 8, 0.006);
  lantern(c, u1 - 0.06, v1 + 0.04, y + 0.004);
  ground(c, bu * 0.46, v1 + 0.1, bu * 0.62, hv - 0.03, GRAVEL, 2);
  for (const [du, dv] of [[-0.8, 0.82], [-0.3, 0.82], [0.2, 0.82], [0.84, 0.72]] as const) palm(c, du * bu, dv * bv, 0.19);
  tree(c, -bu * 0.84, -bv * 0.86, 0.6);
  tree(c, bu * 0.84, -bv * 0.86, 0.6);
  belt(c, 'palm', 0.7);
}

/** Three brick-and-concrete barrel vaults side by side, with planted gutters and a walled vegetable garden. */
function buildTripleVaultHouse(lot: Lot): void {
  const c = mk(lot, 5289);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#779c4e'));
  const brick = rgb('#b9664a'), conc = rgb('#d6cfc0'), wood = rgb('#8d6040'), turf = rgb('#5f8f3e');
  const u = bu * 0.72, v0 = -bv * 0.66, v1 = -bv * 0.02;
  const bay = (u * 2) / 3;
  const s = f.b.s;
  for (let i = 0; i < 3; i++) {
    const a0 = -u + i * bay + 0.008, a1 = -u + (i + 1) * bay - 0.008;
    const back = i === 1 ? -0.07 : 0, front = i === 1 ? -0.075 : 0;
    const h = i === 1 ? 0.2 : 0.15;
    slab(c, a0, v0 + back, a1, v1 + front, Y0, h, brick);
    slab(c, a0 - 0.008, v0 + back - 0.008, a1 + 0.008, v1 + front + 0.008, Y0 + h, 0.026, conc);
    const z = v1 + front;
    f.barrelV(s, a0, a1, v0 + back, z, Y0 + h + 0.026, 0.09, wc(i === 1 ? shade(turf, 1.08) : conc), 8, 0, wc(wood));
    // glazed tympanum and timber infill front
    archFace(f, f.b.g, (a0 + a1) / 2, z, 0, 1, 0, (a1 - a0) * 0.3, Y0 + h + 0.03, Y0 + h + 0.096, dayGlassTint(wc(WARM_PANE), WARM_LIT, c.on, 0.15), c.on ? homeGlow(i + 2) : 0, 0.004, 8);
    slab(c, a0 + 0.02, z, a1 - 0.02, z + 0.008, Y0, h - 0.022, wood);
    pane(c, (a0 + a1) / 2, z + 0.008, 0, 1, -(a1 - a0) * 0.3, -0.008, Y0 + 0.02, Y0 + h - 0.04, homeGlow(i * 2), 0.003, WARM_PANE);
    pane(c, (a0 + a1) / 2, z + 0.008, 0, 1, 0.008, (a1 - a0) * 0.3, Y0 + 0.02, Y0 + h - 0.04, homeGlow(i * 2 + 1), 0.003, WARM_PANE);
  }
  chimney(c, -u + bay, v0 + 0.08, Y0 + 0.17, 0.2, brick, 0.05);
  chimney(c, u - bay, v0 + 0.16, Y0 + 0.17, 0.17, brick, 0.04);
  lantern(c, -0.04, v1 - 0.058, Y0 + 0.12);
  // side windows of the east vault and two lamps in the entry court
  [0.3, 0.68].forEach((k, i) => pane(c, u - 0.008, v0 + (v1 - v0) * k, 1, 0, -0.045, 0.045, Y0 + 0.026, Y0 + 0.112, homeGlow(i + 6), 0.0075, WARM_PANE));
  for (const sg of [-1, 1]) lampPost(c, sg * 0.105, bv * 0.22, 0.09, wood);
  // entry court with a round table, and vegetable beds behind a low wall
  ground(c, -u, v1 + 0.02, u, bv * 0.3, rgb('#c9b294'), 1);
  f.cyl(s, -u * 0.62, Y0, bv * 0.16, 0.048, 0.03, wc(conc), 10);
  yardWall(c, -bu * 0.9, -bv * 0.9, bu * 0.9, bv * 0.88, 0.05, 0.022, brick, conc, 0.18);
  for (const sg of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = bv * (0.38 + i * 0.11);
      ground(c, sg < 0 ? -u : 0.12, z, sg < 0 ? -0.12 : u, z + bv * 0.07, i % 2 ? rgb('#7d5c3c') : rgb('#6a9a3c'), 2);
    }
  }
  ground(c, -0.08, bv * 0.3, 0.08, hv - 0.03, GRAVEL, 3);
  tree(c, -bu * 0.64, -bv * 0.78, 0.4);
  tree(c, bu * 0.7, bv * 0.14, 0.45);
  if (hu > 0.9) belt(c, 'oak', 0.75);
}

/** Pinwheel house: four flat-roofed wings turning round a tall hearth, each sheltering its own court. */
function buildPinwheelHouse(lot: Lot): void {
  const c = mk(lot, 5291);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6f9a4e'));
  const stone = rgb('#c6a77c'), white = rgb('#f5f0e3'), cedar = rgb('#a5653e');
  const k = Math.min(bu, bv);
  const q = 0.1, len = k * 0.8, w = k * 0.34;
  const wings: Array<[number, number, number, number, number, number]> = [
    // u0, v0, u1, v1, height, window face (0 front/back, 1 sides)
    [-q, -len, -q + w, -q - 0.012, 0.13, 1],
    [q + 0.012, -q, len, -q + w, 0.165, 0],
    [q - w, q + 0.012, q, len, 0.145, 1],
    [-len, q - w, -q - 0.012, q, 0.115, 0],
  ];
  slab(c, -q, -q, q, q, Y0, 0.19, cedar);
  slab(c, -q - 0.012, -q - 0.012, q + 0.012, q + 0.012, Y0 + 0.19, 0.022, white);
  wings.forEach(([a0, b0, a1, b1, h, side], i) => {
    slab(c, a0, b0, a1, b1, Y0, h, i % 2 ? white : cedar);
    slab(c, a0 - 0.022, b0 - 0.022, a1 + 0.022, b1 + 0.022, Y0 + h, 0.02, white);
    slab(c, a0 + 0.012, b0 + 0.012, a1 - 0.012, b1 - 0.012, Y0 + h + 0.02, 0.006, rgb('#8f9296'));
    if (side === 1) {
      const eu = i === 0 ? a1 : a1;
      pane(c, eu, (b0 + b1) / 2, 1, 0, -(b1 - b0) * 0.4, -0.006, Y0 + 0.018, Y0 + h - 0.022, 0.55);
      pane(c, eu, (b0 + b1) / 2, 1, 0, 0.006, (b1 - b0) * 0.4, Y0 + 0.018, Y0 + h - 0.022, 0.55);
    } else {
      for (let j = 0; j < 3; j++) {
        const x = a0 + ((j + 0.5) / 3) * (a1 - a0);
        pane(c, x, b1, 0, 1, -(a1 - a0) * 0.12, (a1 - a0) * 0.12, Y0 + 0.018, Y0 + h - 0.022, 0.55);
      }
    }
  });
  pane(c, (q - w / 2), len, 0, 1, -w * 0.34, w * 0.34, Y0 + 0.018, Y0 + 0.12, 0.55);
  pane(c, len, -q + w / 2, 1, 0, -w * 0.34, w * 0.34, Y0 + 0.018, Y0 + 0.14, 0.55);
  // stone hearth rising through the middle
  chimney(c, 0, 0, Y0 + 0.212, 0.19, stone, 0.085);
  lantern(c, q + 0.03, -q + w + 0.012, Y0 + 0.08);
  // four courts: pool, gravel, moss garden and a fire pit
  pool(c, q + 0.07, -q + w + 0.06, k * 0.82, k * 0.62, white);
  ground(c, -k * 0.84, -k * 0.84, -q - 0.04, q - w - 0.04, GRAVEL, 1);
  ground(c, -k * 0.84, q + 0.04, q - w - 0.04, k * 0.84, rgb('#cfb590'), 1);
  f.cyl(f.b.s, -k * 0.56, Y0, k * 0.5, 0.048, 0.022, wc(stone), 10, 0.048, wc(rgb('#3d332c')));
  lantern(c, -k * 0.56, k * 0.5, Y0 + 0.024, rgb('#ff8a30'));
  tree(c, -k * 0.54, -k * 0.54, 0.62);
  tree(c, k * 0.56, -k * 0.6, 0.55);
  clumps(c, [q + 0.08, k * 0.76], [k * 0.82, k * 0.76], 6, 0.022, rgb('#b06ab8'), LEAF);
  ground(c, q + 0.02, k * 0.82, q + 0.14, hv - 0.03, PAVING, 1);
  if (hu > 0.9) belt(c, 'oak', 0.85);
}

/** Bridge house: a long glass gallery spanning a garden stream between two stone piers. */
function buildStreamBridgeHouse(lot: Lot): void {
  const c = mk(lot, 5293);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#5f9148'));
  const stone = rgb('#b7ab95'), white = rgb('#f6f4ee'), bronze = rgb('#a77b4f'), rock = rgb('#8f8b80');
  // stream running front to back under the house
  const sw = bu * 0.24;
  ground(c, -sw - 0.035, -bv * 0.94, sw + 0.035, Math.min(hv - 0.04, bv * 0.94), rgb('#cbbd92'), 1);
  water(c, -sw, -bv * 0.94, sw, Math.min(hv - 0.04, bv * 0.94), 2, rgb('#52a3b8'));
  const u = bu * 0.84, v0 = -bv * 0.4, v1 = -bv * 0.02;
  for (const s of [-1, 1]) {
    slab(c, s * (sw + 0.045), v0 - 0.02, s * (sw + 0.19), v1 + 0.02, Y0, 0.13, stone);
    detail(f, () => {
      for (let i = 0; i < 3; i++) slab(c, s * (sw + 0.052 + i * 0.044), v1 + 0.02, s * (sw + 0.09 + i * 0.044), v1 + 0.027, Y0 + 0.02 + (i % 2) * 0.04, 0.03, shade(stone, 0.86));
    });
  }
  slab(c, -u, v0 - 0.012, u, v1 + 0.012, Y0 + 0.13, 0.028, white);
  glassBox(c, -u + 0.02, v0 + 0.012, u - 0.02, v1 - 0.012, Y0 + 0.158, 0.125, bronze, 0.085, 0.55);
  slab(c, -u - 0.025, v0 - 0.035, u + 0.025, v1 + 0.035, Y0 + 0.283, 0.03, white);
  slab(c, -u * 0.55, v0 + 0.03, -u * 0.12, v1 - 0.03, Y0 + 0.313, 0.05, bronze);
  slab(c, u * 0.3, v0 + 0.03, u * 0.62, v1 - 0.03, Y0 + 0.313, 0.012, rgb('#66903f'));
  chimney(c, u * 0.78, (v0 + v1) / 2, Y0 + 0.313, 0.1, stone, 0.055);
  // stair on the west pier and a deck by the water
  for (let i = 0; i < 6; i++) slab(c, -u + 0.01, v1 + 0.04 + i * 0.026, -u + 0.11, v1 + 0.066 + i * 0.026, Y0, 0.14 - i * 0.022, stone);
  slab(c, sw + 0.05, v1 + 0.05, u * 0.82, bv * 0.4, Y0, 0.028, bronze);
  detail(f, () => {
    for (let i = 0; i < 2; i++) slab(c, sw + 0.1 + i * 0.09, bv * 0.2, sw + 0.14 + i * 0.09, bv * 0.32, Y0 + 0.028, 0.012, white);
  });
  lantern(c, sw + 0.065, bv * 0.37, Y0 + 0.028);
  for (const [du, dv, r] of [[-0.3, 0.3, 0.045], [-0.26, 0.56, 0.03], [0.3, 0.64, 0.052], [0.28, -0.66, 0.04], [-0.3, -0.76, 0.05]] as const) f.dome(f.b.s, du * bu, Y0, dv * bv, r, wc(rock), 6, 2, 0.65);
  for (const [du, dv, s, con] of [[-0.74, -0.74, 0.8, true], [-0.52, 0.72, 0.6, false], [0.66, -0.72, 0.9, true], [0.62, 0.68, 0.7, false], [0.86, 0.16, 0.5, true]] as const) tree(c, du * bu, dv * bv, s, con);
  belt(c, 'pine', 0.85);
}

/** Courtyard house of intense pink, magenta and yellow walls with a water trough and a jacaranda (cf. Barragan). */
function buildPinkWallHouse(lot: Lot): void {
  const c = mk(lot, 5295);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#c8a583'));
  const pink = rgb('#e8558c'), magenta = rgb('#b8307a'), yellow = rgb('#f1bd2f'), orange = rgb('#e9783a'), white = rgb('#f7efe4');
  const u = bu * 0.82;
  slab(c, -u, -bv * 0.82, -u * 0.04, -bv * 0.3, Y0, 0.27, pink);
  slab(c, -u - 0.004, -bv * 0.82 - 0.004, -u * 0.04 + 0.004, -bv * 0.3 + 0.004, Y0 + 0.27, 0.012, white);
  slab(c, -u * 0.04 + 0.012, -bv * 0.72, u * 0.5, -bv * 0.36, Y0, 0.19, white);
  slab(c, -u * 0.04 + 0.006, -bv * 0.73, u * 0.5 + 0.006, -bv * 0.35, Y0 + 0.19, 0.014, orange);
  slab(c, u * 0.54, -bv * 0.86, u * 0.82, -bv * 0.56, Y0, 0.38, yellow);
  slab(c, -u, -bv * 0.29, -u + 0.19, bv * 0.3, Y0, 0.15, orange);
  // tall free-standing screen walls
  slab(c, u * 0.86, -bv * 0.6, u * 0.92, bv * 0.54, Y0, 0.2, magenta);
  slab(c, -u * 0.36, bv * 0.66, u * 0.3, bv * 0.72, Y0, 0.12, pink);
  // windows: one great square and clerestory slots
  pane(c, -u * 0.52, -bv * 0.3, 0, 1, -0.085, 0.085, Y0 + 0.03, Y0 + 0.19, 0.55);
  detail(f, () => {
    slab(c, -u * 0.52 - 0.005, -bv * 0.3 + 0.008, -u * 0.52 + 0.005, -bv * 0.3 + 0.014, Y0 + 0.03, 0.16, white);
    slab(c, -u * 0.52 - 0.085, -bv * 0.3 + 0.0145, -u * 0.52 + 0.085, -bv * 0.3 + 0.019, Y0 + 0.105, 0.01, white);
  });
  pane(c, u * 0.23, -bv * 0.36, 0, 1, -u * 0.22, u * 0.22, Y0 + 0.12, Y0 + 0.165, 0.55);
  pane(c, u * 0.68, -bv * 0.56, 0, 1, -0.02, 0.02, Y0 + 0.27, Y0 + 0.33, 0.55);
  pane(c, -u + 0.19, -bv * 0.02, 1, 0, -0.1, 0.1, Y0 + 0.05, Y0 + 0.1, 0.55);
  door(c, u * 0.23, -bv * 0.36, Y0, 0.06, 0.1, magenta);
  // water trough fed by a spout slab
  pool(c, u * 0.1, -bv * 0.12, u * 0.72, bv * 0.12, pink);
  slab(c, u * 0.72 + 0.006, -bv * 0.03, u * 0.86 - 0.006, bv * 0.03, Y0 + 0.1, 0.022, white);
  detail(f, () => slab(c, u * 0.7, -bv * 0.012, u * 0.716, bv * 0.012, Y0 + 0.04, 0.066, rgb('#cfeaf5')));
  ground(c, -u + 0.2, -bv * 0.28, u * 0.05, bv * 0.5, rgb('#a86a50'), 1);
  lantern(c, -u * 0.2, -bv * 0.29, Y0 + 0.12);
  // jacaranda, cacti and stable yard
  const ju = -u * 0.26, jz = bv * 0.2;
  f.cyl(f.b.s, ju, Y0, jz, 0.012, 0.12, wc(TIMBER), 6, 0.008);
  for (const [du, dv, dy, r] of [[0, 0, 0.12, 0.09], [0.07, 0.03, 0.105, 0.052], [-0.06, -0.035, 0.11, 0.058]] as const) f.dome(f.b.s, ju + du, Y0 + dy, jz + dv, r, wc(dy > 0.115 ? rgb('#8d6fd0') : rgb('#a685e0')), 8, 3, 0.75);
  for (const [du, h] of [[0.44, 0.1], [0.56, 0.14], [0.66, 0.08]] as const) f.cyl(f.b.s, du * u, Y0, bv * 0.42, 0.016, h, wc(rgb('#4f8a58')), 6, 0.014);
  ground(c, u * 0.34, bv * 0.56, u * 0.8, hv - 0.04, white, 1);
  coupe(c, u * 0.58, Math.min(hv - 0.1, bv * 0.74), rgb('#f4f1e8'), false, Y0 + 0.004);
  belt(c, 'palm', 0.6);
}

/** Tropical courtyard house: long terracotta roofs, white loggias, a lily pond and frangipani (cf. Bawa). */
function buildTropicalCourtHouse(lot: Lot): void {
  const c = mk(lot, 5297);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#4f9a48'));
  const white = rgb('#f5f1e6'), tile = rgb('#b65f42'), wood = rgb('#6f4b34'), stone = rgb('#b9b2a0');
  const u = bu * 0.84, v0 = -bv * 0.82;
  // back range, west range, garden room
  slab(c, -u, v0, u, v0 + 0.19, Y0, 0.125, white);
  roofOn(c, -u, v0, u, v0 + 0.19, Y0 + 0.129, 0.1, tile, 'hip', wood, { ridgeU: true, overhang: 0.035 });
  slab(c, -u, v0 + 0.25, -u + 0.17, bv * 0.56, Y0, 0.11, white);
  roofOn(c, -u, v0 + 0.25, -u + 0.17, bv * 0.56, Y0 + 0.116, 0.09, shade(tile, 1.08), 'hip', wood, { ridgeU: false, overhang: 0.022 });
  slab(c, u - 0.22, bv * 0.16, u, bv * 0.56, Y0, 0.1, white);
  roofOn(c, u - 0.22, bv * 0.16, u, bv * 0.56, Y0 + 0.108, 0.085, tile, 'hip', wood, { overhang: 0.03 });
  for (let i = 0; i < 6; i++) pane(c, -u + 0.07 + (i * (u * 2 - 0.14)) / 5, v0 + 0.19, 0, 1, -0.028, 0.028, Y0 + 0.016, Y0 + 0.1, homeGlow(i), 0.0075, WARM_PANE);
  [-0.12, 0.08, 0.3].forEach((dv, i) => pane(c, -u + 0.17, dv * bv, 1, 0, -0.038, 0.038, Y0 + 0.016, Y0 + 0.096, homeGlow(i + 3), 0.0075, WARM_PANE));
  pane(c, u - 0.11, bv * 0.56, 0, 1, -0.072, 0.072, Y0 + 0.014, Y0 + 0.084, homeGlow(6), 0.0075, WARM_PANE);
  [0.26, 0.46].forEach((dv, i) => pane(c, u, dv * bv, 1, 0, -0.032, 0.032, Y0 + 0.016, Y0 + 0.086, homeGlow(i + 1), 0.0075, WARM_PANE));
  // loggia along the back range
  posts(c, -u + 0.21, v0 + 0.21, u - 0.02, v0 + 0.236, Y0, 0.108, 7, 2, 0.012, wood);
  slab(c, -u + 0.19, v0 + 0.2, u, v0 + 0.248, Y0 + 0.108, 0.012, tile);
  // lily pond with stepping stones
  const p0 = -u + 0.23, p1 = u - 0.28;
  slab(c, p0, -bv * 0.18, p1, bv * 0.34, Y0, 0.012, stone);
  water(c, p0 + 0.018, -bv * 0.18 + 0.018, p1 - 0.018, bv * 0.34 - 0.018, 10, rgb('#3f8676'));
  detail(f, () => {
    for (const [du, dv] of [[0.2, 0.3], [0.32, 0.55], [0.7, 0.24], [0.8, 0.7], [0.55, 0.78]] as const) {
      const x = p0 + (p1 - p0) * du, z = -bv * 0.18 + bv * 0.52 * dv;
      f.cyl(f.b.s, x, Y0 + 0.0145, z, 0.022, 0.003, wc(rgb('#5aa64c')), 7);
      if (du > 0.5) f.dome(f.b.s, x, Y0 + 0.0175, z, 0.009, wc(rgb('#f4b8d0')), 5, 2, 1);
    }
  });
  lampPost(c, p1 - 0.03, -bv * 0.18 + 0.03, 0.07, stone);
  lampPost(c, p0 + 0.03, bv * 0.34 - 0.03, 0.07, stone);
  lampPost(c, p1 + 0.04, bv * 0.02, 0.085, wood);
  // frangipani: forked grey trunks with white blossom
  for (const [du, dv] of [[0.62, -0.08], [-0.2, 0.62]] as const) {
    const x = du * bu, z = dv * bv;
    for (const s of [-1, 1]) {
      strut(c, [x, Y0, z], [x + s * 0.045, Y0 + 0.11, z + s * 0.015], 0.012, rgb('#a59a8c'));
      f.dome(f.b.s, x + s * 0.052, Y0 + 0.11, z + s * 0.018, 0.044, wc(rgb('#56924a')), 7, 3, 0.7);
      f.dome(f.b.s, x + s * 0.052, Y0 + 0.142, z + s * 0.018, 0.014, wc(rgb('#fff4c8')), 5, 2, 1);
    }
  }
  // entrance wall and gate pavilion
  yardWall(c, -u - 0.028, bv * 0.62, u + 0.028, bv * 0.9, 0.06, 0.02, white, tile, 0.16);
  for (const s of [-1, 1]) slab(c, s * 0.08 - 0.012, bv * 0.9 - 0.05, s * 0.08 + 0.012, bv * 0.9 + 0.006, Y0, 0.11, wood);
  roofOn(c, -0.1, bv * 0.9 - 0.058, 0.1, bv * 0.9 + 0.006, Y0 + 0.114, 0.05, tile, 'gable', wood, { ridgeU: true, overhang: 0.008, gableWall: white });
  ground(c, -0.07, bv * 0.36, 0.07, hv - 0.03, stone, 1);
  for (const s of [-1, 1]) palm(c, s * bu * 0.66, bv * 0.74, 0.26);
  belt(c, 'palm', 0.85);
}

/** Hilltop villa with a helipad: a cantilevered glass floor beside a garage whose roof carries a parked helicopter. */
function buildHelipadVilla(lot: Lot): void {
  const c = mk(lot, 5299);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#769c4c'));
  const white = rgb('#f5f4ee'), stone = rgb('#a69c8a'), deck = rgb('#5e646d'), yellow = rgb('#f0c030'), red = rgb('#cc3a30');
  const s = f.b.s;
  // stone ground floor with the glass living floor reaching out over the terrace
  slab(c, -bu * 0.8, -bv * 0.76, bu * 0.1, -bv * 0.34, Y0, 0.14, stone);
  for (const du of [-0.62, -0.38, -0.14]) pane(c, du * bu, -bv * 0.34, 0, 1, -bu * 0.08, bu * 0.08, Y0 + 0.02, Y0 + 0.11, 0.55);
  slab(c, -bu * 0.86, -bv * 0.8, bu * 0.16, -bv * 0.02, Y0 + 0.14, 0.024, white);
  glassBox(c, -bu * 0.74, -bv * 0.66, bu * 0.08, -bv * 0.12, Y0 + 0.164, 0.12, deck, 0.085);
  slab(c, -bu * 0.86, -bv * 0.8, bu * 0.16, -bv * 0.02, Y0 + 0.284, 0.026, white);
  slab(c, -bu * 0.62, -bv * 0.62, -bu * 0.22, -bv * 0.3, Y0 + 0.31, 0.05, stone);
  for (const du of [-0.8, 0.1]) f.cyl(s, du * bu, Y0, -bv * 0.08, 0.012, 0.14, wc(white), 8);
  // garage block carrying the pad
  const g0 = bu * 0.22, g1 = bu * 0.9, h0 = -bv * 0.56, h1 = bv * 0.12;
  slab(c, g0, h0, g1, h1, Y0, 0.1, white);
  for (const k of [0.28, 0.72]) slab(c, g0 + (g1 - g0) * k - bu * 0.11, h1, g0 + (g1 - g0) * k + bu * 0.11, h1 + 0.008, Y0, 0.074, deck);
  slab(c, g0 - 0.008, h0 - 0.008, g1 + 0.008, h1 + 0.012, Y0 + 0.1, 0.022, deck);
  const cu = (g0 + g1) / 2, cz = (h0 + h1) / 2, y = Y0 + 0.122;
  const r = Math.min(g1 - g0, h1 - h0) * 0.47;
  f.cyl(s, cu, y, cz, r, 0.004, wc(yellow), 20);
  f.cyl(s, cu, y + 0.004, cz, r * 0.84, 0.003, wc(deck), 20);
  const mark = y + 0.007;
  for (const k of [-1, 1]) slab(c, cu + k * r * 0.46 - 0.01, cz - r * 0.55, cu + k * r * 0.46 + 0.01, cz + r * 0.55, mark, 0.003, white);
  slab(c, cu - r * 0.46 + 0.01, cz - 0.01, cu + r * 0.46 - 0.01, cz + 0.01, mark, 0.003, white);
  for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) lantern(c, cu + du * ((g1 - g0) / 2 - 0.012), cz + dv * ((h1 - h0) / 2 - 0.012), y);
  // helicopter: skids, cabin, tail boom and crossed rotor
  const hy = mark + 0.003;
  for (const k of [-1, 1]) {
    bar(c, [cu + k * 0.035, cz - 0.04], [cu + k * 0.035, cz + 0.065], 0.008, hy, 0.008, IRON);
    slab(c, cu + k * 0.028 - 0.003, cz + 0.008, cu + k * 0.028 + 0.003, cz + 0.014, hy + 0.008, 0.02, IRON);
  }
  slab(c, cu - 0.036, cz - 0.03, cu + 0.036, cz + 0.05, hy + 0.024, 0.042, red);
  f.dome(s, cu, hy + 0.066, cz + 0.008, 0.035, wc(red), 8, 3, 0.55);
  pane(c, cu, cz + 0.05, 0, 1, -0.028, 0.028, hy + 0.036, hy + 0.06, 0.55, 0.003);
  bar(c, [cu, cz - 0.125], [cu, cz - 0.032], 0.016, hy + 0.044, 0.014, red);
  slab(c, cu - 0.004, cz - 0.14, cu + 0.004, cz - 0.116, hy + 0.044, 0.048, white);
  f.cyl(f.b.m, cu, hy + 0.082, cz + 0.008, 0.006, 0.028, wc(IRON), 6);
  const ry = hy + 0.11;
  for (const a of [0.5, 0.5 + Math.PI / 2]) {
    const du = Math.cos(a) * r * 0.82, dv = Math.sin(a) * r * 0.82;
    bar(c, [cu - du, cz + 0.008 - dv], [cu + du, cz + 0.008 + dv], 0.014, ry, 0.005, deck);
  }
  // windsock, terrace pool and drive
  f.cyl(f.b.m, g1 - 0.02, Y0, bv * 0.34, 0.005, 0.2, wc(white), 5);
  strut(c, [g1 - 0.02, Y0 + 0.18, bv * 0.34], [g1 - 0.09, Y0 + 0.16, bv * 0.37], 0.022, rgb('#f07a28'));
  ground(c, -bu * 0.84, bv * 0.06, bu * 0.14, bv * 0.7, rgb('#d9d2c0'), 1);
  pool(c, -bu * 0.74, bv * 0.2, -bu * 0.04, bv * 0.56, white, Y0 + 0.003);
  ground(c, bu * 0.3, h1 + 0.012, bu * 0.66, hv - 0.03, rgb('#b9b4a8'), 2);
  lantern(c, -bu * 0.8, bv * 0.64, Y0 + 0.003);
  clumps(c, [-bu * 0.8, bv * 0.82], [bu * 0.1, bv * 0.82], 7, 0.028, HEDGE, LEAF);
  for (const [du, dv, sz] of [[-0.84, -0.9, 0.55], [0.46, -0.84, 0.7], [0.82, -0.8, 0.6], [0.82, 0.74, 0.45]] as const) tree(c, du * bu, dv * bv, sz, true);
  belt(c, 'pine', 0.75);
}

/** Ring house: a single circular storey glazed both ways around a garden with one great tree. */
function buildRingHouse(lot: Lot): void {
  const c = mk(lot, 5204);
  const { f, hu, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#6aa04c'));
  const white = rgb('#f8f7f2'), wood = rgb('#c08d5c'), turf = rgb('#78a84a');
  const R = Math.min(bu, bv) * 0.76, W = 0.14, cz = -bv * 0.08;
  const N = 20;
  const at = (i: number, r: number): UV => {
    const a = (i / N) * Math.PI * 2 + Math.PI / 2;
    return [Math.cos(a) * r, cz + Math.sin(a) * r];
  };
  const col = dayGlassTint(wc(GLASS), WARM_LIT, c.on, 0.15);
  for (let i = 0; i < N; i++) {
    // the two segments at the front are left open as the way in
    const open = i === 0 || i === N - 1;
    const h = 0.135;
    if (!open) {
      bar(c, at(i, R - W / 2), at(i + 1, R - W / 2), W * 0.86, Y0, 0.022, wood);
      for (const rr of [R - W + 0.022, R - 0.022]) {
        const p = at(i, rr), q = at(i + 1, rr);
        if (i % 5 === 2) bar(c, p, q, 0.024, Y0 + 0.022, h - 0.022, wood);
        else bar(c, p, q, 0.016, Y0 + 0.022, h - 0.022, col, 'g', c.on ? 0.5 : 0);
      }
    }
    bar(c, at(i, R - W / 2), at(i + 1, R - W / 2), W + 0.03, Y0 + h, 0.03, white);
    if (i % 4 !== 3) bar(c, at(i, R - W / 2), at(i + 1, R - W / 2), W * 0.44, Y0 + h + 0.03, 0.008, turf);
  }
  detail(f, () => {
    for (let i = 1; i < N; i++) {
      const [x, z] = at(i, R - 0.006);
      f.cyl(f.b.s, x, Y0, z, 0.007, 0.135, wc(white), 5);
    }
  });
  // central court: tree, moss ring and pool
  f.cyl(f.b.s, 0, Y0, cz, R - W - 0.02, 0.006, wc(rgb('#d9d2bd')), 20);
  f.cyl(f.b.s, -0.02, Y0 + 0.006, cz - 0.02, (R - W) * 0.56, 0.008, wc(rgb('#5f9440')), 14);
  tree(c, -0.02, cz - 0.02, Math.min(1.1, (R - W) * 3.2));
  pool(c, R * 0.1, cz + R * 0.12, R * 0.4, cz + R * 0.4, white, Y0 + 0.016);
  lantern(c, -0.07, cz + R + 0.012, Y0);
  lantern(c, 0.07, cz + R + 0.012, Y0);
  ground(c, -0.055, cz + R - W, 0.055, hv - 0.03, rgb('#e3ddca'), 8);
  for (const s of [-1, 1]) {
    clumps(c, [s * 0.14, bv * 0.84], [s * bu * 0.82, bv * 0.84], 6, 0.026, rgb('#d8d86a'), rgb('#9a7ac4'));
    tree(c, s * bu * 0.82, -bv * 0.82, 0.62);
    tree(c, s * bu * 0.82, bv * 0.62, 0.5);
  }
  if (hu > 0.9) belt(c, 'oak', 0.7);
}

/** Flowing villa: three curved white floor bands slid past one another over glass, above a rounded pool. */
function buildRibbonVilla(lot: Lot): void {
  const c = mk(lot, 5206);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#67a04e'));
  const white = rgb('#f9f8f4'), stone = rgb('#c9c0ae'), turf = rgb('#6d9c45'), bronze = rgb('#b08456');
  const N = 24;
  /** Oval prism (top and sides), emissive when `e` is above zero. */
  const oval = (cu: number, cz: number, rx: number, rz: number, y: number, h: number, col: RGB, bat: 's' | 'g' = 's', e = 0): void => {
    const t = f.b[bat], y1 = y + h;
    for (let i = 0; i < N; i++) {
      const p = (k: number): UV => {
        const a = (k / N) * Math.PI * 2;
        return [cu + Math.cos(a) * rx, cz + Math.sin(a) * rz];
      };
      const [x0, z0] = p(i), [x1, z1] = p(i + 1);
      f.tri(t, [cu, y1, cz], [x1, y1, z1], [x0, y1, z0], col, e);
      f.quad(t, [x1, y, z1], [x0, y, z0], [x0, y1, z0], [x1, y1, z1], bat === 's' ? shade(col, 0.9 + 0.08 * Math.sin((i / N) * Math.PI * 2)) : col, e);
    }
  };
  const glass = dayGlassTint(wc(GLASS), WARM_LIT, c.on, 0.15);
  const storey = (cu: number, cz: number, rx: number, rz: number, y: number, h: number): void => {
    oval(cu, cz, rx, rz, y, h, glass, 'g', c.on ? 0.5 : 0);
    detail(f, () => {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        f.box(f.b.m, cu + Math.cos(a) * rx, y, cz + Math.sin(a) * rz, 0.008, h - 0.003, 0.008, wc(white));
      }
    });
  };
  const cz = -bv * 0.34;
  oval(-bu * 0.04, cz, bu * 0.78, bv * 0.46, Y0, 0.022, wc(stone));
  storey(-bu * 0.08, cz - bv * 0.02, bu * 0.56, bv * 0.3, Y0 + 0.022, 0.1);
  oval(bu * 0.06, cz, bu * 0.72, bv * 0.42, Y0 + 0.122, 0.03, wc(white));
  storey(bu * 0.02, cz - bv * 0.04, bu * 0.46, bv * 0.27, Y0 + 0.152, 0.098);
  oval(-bu * 0.14, cz - bv * 0.02, bu * 0.62, bv * 0.37, Y0 + 0.25, 0.03, wc(white));
  storey(-bu * 0.12, cz - bv * 0.06, bu * 0.3, bv * 0.2, Y0 + 0.28, 0.086);
  oval(bu * 0.02, cz - bv * 0.06, bu * 0.45, bv * 0.28, Y0 + 0.366, 0.03, wc(white));
  oval(bu * 0.08, cz - bv * 0.08, bu * 0.24, bv * 0.15, Y0 + 0.396, 0.014, wc(turf));
  // slim columns under the big overhang, curved lift core
  for (const [du, dv] of [[0.66, 0.06], [0.44, 0.24], [0.66, -0.18]] as const) f.cyl(f.b.s, du * bu, Y0 + 0.022, cz + dv * bv, 0.009, 0.1, wc(bronze), 6);
  f.cyl(f.b.s, -bu * 0.6, Y0 + 0.022, cz - bv * 0.1, bu * 0.09, 0.228, wc(bronze), 12);
  lantern(c, bu * 0.56, cz + bv * 0.26, Y0 + 0.022);
  lantern(c, -bu * 0.4, cz + bv * 0.36, Y0 + 0.022);
  // rounded pool and sweeping path
  oval(-bu * 0.3, bv * 0.46, bu * 0.46, bv * 0.24, Y0, 0.012, wc(white));
  oval(-bu * 0.3, bv * 0.46, bu * 0.41, bv * 0.2, Y0 + 0.012, 0.0024, wc(POOL_WATER), 'g', c.on ? POOL_E : 0);
  ground(c, bu * 0.22, bv * 0.1, bu * 0.42, bv * 0.5, stone, 1);
  ground(c, bu * 0.3, bv * 0.42, bu * 0.54, hv - 0.03, stone, 2);
  clumps(c, [-bu * 0.74, bv * 0.82], [bu * 0.12, bv * 0.82], 7, 0.026, rgb('#4f9a44'), rgb('#e8e4f0'));
  for (const [du, dv, h] of [[0.7, 0.36, 0.26], [0.8, 0.7, 0.2], [-0.86, 0.24, 0.23]] as const) palm(c, du * bu, dv * bv, h);
  for (const [du, dv, sz] of [[-0.82, -0.82, 0.6], [0.82, -0.82, 0.65], [0.86, -0.04, 0.45]] as const) tree(c, du * bu, dv * bv, sz);
  belt(c, 'palm', 0.8);
}

/** Two charred-timber barns joined by a glass link, standing in a wildflower meadow. */
function buildTwinBarns(lot: Lot): void {
  const c = mk(lot, 5208);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#9aae5c'));
  const char = rgb('#585a60'), zinc = rgb('#9aa3ab'), cedar = rgb('#c98e55'), white = rgb('#f0ede4');
  const barn = (a0: number, a1: number, v0: number, v1: number, h: number, k: number): void => {
    const t = blk(c, a0, v0, a1, v1, Y0, 1, char, cedar, k, { wFrac: 0.3, winH: 0.074, floorH: h });
    roofOn(c, a0, v0, a1, v1, t + 0.002, 0.15, zinc, 'gable', char, { ridgeU: false, overhang: 0.008, gableWall: char, thickness: 0.012 });
    const um = (a0 + a1) / 2, half = (a1 - a0) / 2;
    slab(c, um - half * 0.72, v1, um + half * 0.72, v1 + 0.012, Y0, h + 0.022, cedar);
    pane(c, um, v1 + 0.012, 0, 1, -half * 0.62, -0.006, Y0 + 0.012, Y0 + h + 0.008, 0.6, 0.003);
    pane(c, um, v1 + 0.012, 0, 1, 0.006, half * 0.62, Y0 + 0.012, Y0 + h + 0.008, 0.6, 0.003);
    detail(f, () => {
      for (let i = 0; i <= 6; i++) {
        const z = v0 + 0.01 + ((v1 - v0 - 0.02) * i) / 6;
        for (const s of [-1, 1]) strut(c, [um + s * (half + 0.008), t + 0.014, z], [um, t + 0.166, z], 0.006, shade(zinc, 1.15));
      }
    });
    for (let i = 0; i < 3; i++) {
      const z = v0 + ((i + 0.5) / 3) * (v1 - v0);
      pane(c, a1, z, 1, 0, -0.016, 0.016, Y0 + 0.022, Y0 + h - 0.008, 0.55, 0.009);
    }
  };
  barn(-bu * 0.78, -bu * 0.26, -bv * 0.72, bv * 0.1, 0.11, 1);
  barn(bu * 0.18, bu * 0.66, -bv * 0.56, bv * 0.3, 0.13, 2);
  glassBox(c, -bu * 0.26 + 0.018, -bv * 0.4, bu * 0.18 - 0.018, -bv * 0.14, Y0, 0.11, white, 0.07);
  slab(c, -bu * 0.26 + 0.01, -bv * 0.43, bu * 0.18 - 0.01, -bv * 0.11, Y0 + 0.11, 0.02, white);
  chimney(c, -bu * 0.62, -bv * 0.54, Y0 + 0.18, 0.15, char, 0.042);
  lantern(c, bu * 0.14, -bv * 0.08, Y0 + 0.07);
  // fire court and meadow
  f.cyl(f.b.s, -bu * 0.08, Y0, bv * 0.34, bu * 0.2, 0.01, wc(GRAVEL), 14);
  f.cyl(f.b.s, -bu * 0.08, Y0 + 0.01, bv * 0.34, 0.042, 0.024, wc(IRON), 10, 0.042, wc(rgb('#2e2622')));
  lantern(c, -bu * 0.08, bv * 0.34, Y0 + 0.036, rgb('#ff8a30'));
  detail(f, () => {
    const cols = [rgb('#e86a8a'), rgb('#f2c73c'), rgb('#7f8ee0'), white];
    for (let i = 0; i < 30; i++) {
      const x = -c.hu + 0.07 + tint(i, 3) * (c.hu * 2 - 0.14);
      const z = bv * 0.56 + tint(7, i) * Math.max(0.02, hv - 0.06 - bv * 0.56);
      f.box(f.b.s, x, Y0, z, 0.014, 0.012 + i * 0.0011, 0.014, wc(cols[(i + Math.floor(c.rr(3) * 4)) % 4]));
    }
  });
  ground(c, bu * 0.34, bv * 0.32, bu * 0.5, hv - 0.03, GRAVEL, 1);
  for (const [du, dv, s] of [[-0.84, 0.36, 0.55], [0.84, -0.76, 0.8], [0.84, 0.06, 0.6], [-0.1, -0.82, 0.7]] as const) tree(c, du * bu, dv * bv, s);
  belt(c, 'oak', 0.75);
}

/** Lagoon villa: thatch-roofed pavilions on stilts over clear water, linked by a boardwalk. */
function buildLagoonVilla(lot: Lot): void {
  const c = mk(lot, 5210);
  const { f, hu, hv, bu, bv } = c;
  lawnAll(c, rgb('#e6d3a2'));
  const wood = rgb('#b9854f'), dark = rgb('#7b5436'), thatch = rgb('#c4a35c'), white = rgb('#f6f1e2');
  water(c, -hu + 0.04, -hv + 0.04, hu - 0.04, bv * 0.48, 1, rgb('#3fb6bc'));
  water(c, -hu + 0.06, -hv + 0.06, -bu * 0.3, -bv * 0.5, 2, rgb('#2f98ac'));
  const y = Y0 + 0.07;
  const stilts = (a0: number, b0: number, a1: number, b1: number): void => {
    posts(c, a0 + 0.016, b0 + 0.016, a1 - 0.016, b1 - 0.016, Y0, y - Y0, 3, 3, 0.016, dark);
    slab(c, a0, b0, a1, b1, y, 0.02, wood);
  };
  // main pavilion
  const u0 = -bu * 0.6, u1 = bu * 0.24, v0 = -bv * 0.68, v1 = -bv * 0.04;
  stilts(u0, v0, u1, v1);
  const a0 = u0 + 0.05, a1 = u1 - 0.05, b0 = v0 + 0.05, b1 = v1 - 0.08;
  glassBox(c, a0, b0, a1, b1, y + 0.02, 0.115, white, 0.09);
  roofOn(c, a0 - 0.02, b0 - 0.02, a1 + 0.02, b1 + 0.02, y + 0.138, 0.18, thatch, 'hip', dark, { overhang: 0.055, thickness: 0.02 });
  // bedroom hut
  const h0 = bu * 0.4, h1 = bu * 0.82, k0 = -bv * 0.52, k1 = -bv * 0.08;
  stilts(h0, k0, h1, k1);
  glassBox(c, h0 + 0.045, k0 + 0.045, h1 - 0.045, k1 - 0.045, y + 0.02, 0.09, white, 0.08);
  roofOn(c, h0 + 0.03, k0 + 0.03, h1 - 0.03, k1 - 0.03, y + 0.113, 0.13, thatch, 'hip', dark, { overhang: 0.04, thickness: 0.018 });
  // boardwalk, plunge deck and ladder
  slab(c, u1 + 0.004, -bv * 0.32, h0 - 0.004, -bv * 0.22, y + 0.002, 0.014, dark);
  slab(c, -0.05, v1 + 0.004, 0.03, bv * 0.62, y - 0.006, 0.016, wood);
  for (let i = 0; i < 4; i++) slab(c, -0.04, bv * 0.62 + 0.004 + i * 0.026, 0.02, bv * 0.62 + 0.028 + i * 0.026, Y0, y - 0.022 - i * 0.014, wood);
  detail(f, () => {
    for (const z of [bv * 0.16, bv * 0.4]) for (const x of [-0.042, 0.022]) slab(c, x - 0.006, z, x + 0.006, z + 0.012, Y0, y - 0.012, dark);
  });
  lantern(c, u1 - 0.03, v1 - 0.03, y + 0.02);
  lantern(c, u0 + 0.03, v1 - 0.03, y + 0.02);
  // moored boat, palms on the beach
  bar(c, [-bu * 0.6, bv * 0.24], [-bu * 0.3, bv * 0.34], 0.052, Y0 + 0.008, 0.022, white);
  bar(c, [-bu * 0.52, bv * 0.267], [-bu * 0.4, bv * 0.307], 0.03, Y0 + 0.03, 0.012, rgb('#d8563f'));
  for (const [du, dv, h] of [[-0.82, 0.74, 0.28], [-0.46, 0.84, 0.21], [0.4, 0.72, 0.3], [0.78, 0.84, 0.23]] as const) palm(c, du * bu, dv * bv, h);
  clumps(c, [bu * 0.16, bv * 0.9], [bu * 0.66, bv * 0.9], 5, 0.026, rgb('#3f8a3c'), rgb('#e26a7a'));
  if (hu > 0.9) {
    for (let i = 0; i < 5; i++) palm(c, -hu + 0.16 + (i * (hu * 2 - 0.32)) / 4, hv - 0.14, 0.2 + (i % 2) * 0.06);
  }
}

/** Faceted villa: an angular copper roof folding over glass walls, set in a rock and grass garden. */
function buildFacetedCopperHouse(lot: Lot): void {
  const c = mk(lot, 5212);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#77a15a'));
  const copper = rgb('#c77a4a'), verdi = rgb('#5fa890'), white = rgb('#f3f1ea'), stone = rgb('#a8a296');
  const u0 = -bu * 0.68, u1 = bu * 0.68, v0 = -bv * 0.62, v1 = -bv * 0.04;
  slab(c, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.06, Y0, 0.028, stone);
  const y = Y0 + 0.028, H = 0.11;
  glassBox(c, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.02, y, H, white, 0.09);
  const e = y + H;
  // roof: four corners and two off-centre peaks
  type P3 = [number, number, number];
  const A: P3 = [u0 - 0.02, e + 0.05, v1 + 0.05], B: P3 = [u1 + 0.02, e + 0.004, v1 + 0.05];
  const C2: P3 = [u1 + 0.02, e + 0.09, v0 - 0.02], D: P3 = [u0 - 0.02, e + 0.004, v0 - 0.02];
  const P: P3 = [-bu * 0.26, e + 0.27, -bv * 0.36], Q: P3 = [bu * 0.3, e + 0.17, -bv * 0.26];
  const M: P3 = [0, e + 0.012, v1 + 0.05];
  const tri = (a: P3, b: P3, d: P3, col: RGB): void => f.tri(f.b.s, a, b, d, wc(col));
  tri(A, M, P, copper);
  tri(M, Q, P, shade(verdi, 1.06));
  tri(M, B, Q, shade(copper, 0.9));
  tri(B, C2, Q, shade(copper, 1.08));
  tri(C2, P, Q, shade(verdi, 0.94));
  tri(C2, D, P, shade(copper, 0.82));
  tri(D, A, P, shade(verdi, 0.86));
  // eaves infill
  const low = (p: P3): P3 => [p[0], e, p[2]];
  const edges: Array<[P3, P3]> = [[A, M], [M, B], [B, C2], [C2, D], [D, A]];
  for (const [a, b] of edges) {
    f.quad(f.b.s, low(a), low(b), b, a, wc(white));
  }
  f.flat(f.b.s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.05, e + 0.0016, wc(shade(white, 0.85)));
  // copper entry blade and door
  slab(c, bu * 0.14, v1 - 0.034, bu * 0.2, v1 + 0.11, y, H + 0.09, copper);
  door(c, bu * 0.28, v1 - 0.02, y, 0.07, 0.092, verdi);
  lantern(c, bu * 0.36, v1 + 0.02, y + 0.06);
  // reflecting pool, boulders and grasses
  pool(c, -bu * 0.7, bv * 0.2, -bu * 0.08, bv * 0.52, stone);
  ground(c, bu * 0.14, v1 + 0.08, bu * 0.42, hv - 0.03, rgb('#d3cbb8'), 1);
  for (const [du, dv, r] of [[0.6, 0.24, 0.07], [0.7, 0.42, 0.042], [-0.78, 0.66, 0.05], [-0.1, 0.68, 0.034]] as const) f.dome(f.b.s, du * bu, Y0, dv * bv, r, wc(rgb('#8d8a82')), 6, 2, 0.7);
  clumps(c, [-bu * 0.66, bv * 0.68], [-bu * 0.2, bv * 0.68], 6, 0.022, rgb('#c9b25a'), rgb('#9ab05a'));
  clumps(c, [bu * 0.52, bv * 0.64], [bu * 0.86, bv * 0.64], 5, 0.022, rgb('#c9b25a'), rgb('#b08ac0'));
  for (const [du, dv, s, con] of [[-0.8, -0.8, 0.7, true], [0.8, -0.82, 0.8, true], [0.84, -0.12, 0.55, false], [-0.86, 0.02, 0.5, false], [0.72, 0.84, 0.45, false]] as const) tree(c, du * bu, dv * bv, s, con);
  belt(c, 'pine', 0.8);
}

/** Collector's villa: a white L-shaped house over a glass car gallery, with a tiled motor court. */
function buildCarGalleryVilla(lot: Lot): void {
  const c = mk(lot, 5214);
  const { f, hv, bu, bv, wc } = c;
  lawnAll(c, rgb('#679c4e'));
  const white = rgb('#f7f6f1'), dark = rgb('#626a75'), wood = rgb('#b87c4c'), paving = rgb('#c2bfb6');
  const u0 = -bu * 0.78, u1 = bu * 0.5, v0 = -bv * 0.78, v1 = -bv * 0.3;
  // gallery: open floor slab, cars behind a glazed front, roof slab above
  slab(c, u0, v0, u1, v1 + 0.04, Y0, 0.012, paving);
  slab(c, u0, v0, u1, v0 + 0.05, Y0 + 0.012, 0.128, dark);
  slab(c, u0, v0 + 0.052, u0 + 0.05, v1, Y0 + 0.012, 0.128, dark);
  const colors = [rgb('#d33b2f'), rgb('#f0b429'), rgb('#2f74c0')];
  for (let i = 0; i < 3; i++) {
    const x = u0 + 0.16 + i * ((u1 - u0 - 0.24) / 2);
    coupe(c, x, (v0 + v1) / 2 + 0.02, colors[(i + Math.floor(c.rr(4) * 3)) % 3], true, Y0 + 0.012);
    lantern(c, x, v0 + 0.064, Y0 + 0.11);
  }
  for (let i = 0; i <= 3; i++) slab(c, u0 + (i * (u1 - u0 - 0.014)) / 3, v1 + 0.014, u0 + (i * (u1 - u0 - 0.014)) / 3 + 0.014, v1 + 0.028, Y0 + 0.012, 0.128, white);
  slab(c, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.064, Y0 + 0.14, 0.03, white);
  // upper floor, wing and roof terrace
  glassBox(c, u0 + 0.03, v0 + 0.03, u1 * 0.4, v1 - 0.02, Y0 + 0.17, 0.11, dark, 0.085);
  slab(c, u0 - 0.004, v0 - 0.004, u1 * 0.4 + 0.04, v1 + 0.03, Y0 + 0.28, 0.026, white);
  const w0 = u1 + 0.028, w1 = bu * 0.84;
  slab(c, w0, v0, w1, bv * 0.24, Y0, 0.25, white);
  slab(c, w0 - 0.008, v0 - 0.008, w1 + 0.008, bv * 0.24 + 0.008, Y0 + 0.25, 0.022, dark);
  slab(c, w0 + 0.02, bv * 0.24, w1 - 0.02, bv * 0.24 + 0.008, Y0, 0.232, wood);
  for (const y of [0.04, 0.155]) pane(c, (w0 + w1) / 2, bv * 0.24 + 0.008, 0, 1, -(w1 - w0) * 0.3, (w1 - w0) * 0.3, Y0 + y, Y0 + y + 0.062, 0.55, 0.003);
  detail(f, () => fence(f, u1 * 0.4 + 0.044, v0 + 0.02, u1 - 0.004, v1 + 0.056, 0.03, wc(dark), 0, Y0 + 0.17));
  f.cyl(f.b.s, u1 * 0.72, Y0 + 0.17, v1 - 0.04, 0.004, 0.08, wc(dark), 4);
  f.cyl(f.b.s, u1 * 0.72, Y0 + 0.25, v1 - 0.04, 0.062, 0.022, wc(rgb('#e8a23a')), 8, 0.005);
  // motor court with a turntable and a parked coupe
  ground(c, u0, v1 + 0.066, u1 + 0.02, bv * 0.66, paving, 1);
  f.cyl(f.b.s, -bu * 0.2, Y0 + 0.002, bv * 0.22, bu * 0.2, 0.007, wc(dark), 18);
  f.cyl(f.b.s, -bu * 0.2, Y0 + 0.009, bv * 0.22, bu * 0.14, 0.004, wc(white), 18);
  coupe(c, -bu * 0.2, bv * 0.22, rgb('#3fae8a'), false, Y0 + 0.008);
  lantern(c, u0 + 0.02, bv * 0.62, Y0);
  lantern(c, u1 - 0.02, bv * 0.62, Y0);
  ground(c, -bu * 0.34, bv * 0.66, -bu * 0.06, hv - 0.03, paving, 2);
  clumps(c, [bu * 0.04, bv * 0.78], [bu * 0.82, bv * 0.78], 8, 0.028, HEDGE, LEAF);
  for (const [du, dv, s] of [[-0.82, 0.8, 0.55], [0.72, 0.52, 0.5], [-0.86, 0.04, 0.45]] as const) tree(c, du * bu, dv * bv, s);
  belt(c, 'oak', 0.65);
}

/** Tennis estate: a clay court with its net and floodlights beside a low pavilion house with a plunge pool. */
function buildTennisEstate(lot: Lot): void {
  const c = mk(lot, 5216);
  const { f, bu, bv, wc } = c;
  lawnAll(c, rgb('#5c9c48'));
  const clay = rgb('#c8673c'), white = rgb('#f8f6ef'), timber = rgb('#a8754a'), green = rgb('#2f6a46');
  // court running front to back on the east side
  const a0 = bu * 0.04, a1 = bu * 0.82, b0 = -bv * 0.72, b1 = bv * 0.74;
  ground(c, a0, b0, a1, b1, green, 1);
  const i0 = a0 + 0.05, i1 = a1 - 0.05, j0 = b0 + 0.09, j1 = b1 - 0.09;
  ground(c, i0, j0, i1, j1, clay, 2);
  const line = (p0: number, q0: number, p1: number, q1: number): void => ground(c, p0, q0, p1, q1, white, 3);
  line(i0, j0, i0 + 0.008, j1);
  line(i1 - 0.008, j0, i1, j1);
  line(i0 + 0.008, j0, i1 - 0.008, j0 + 0.008);
  line(i0 + 0.008, j1 - 0.008, i1 - 0.008, j1);
  const im = (i0 + i1) / 2, jm = (j0 + j1) / 2;
  const sv = (j1 - j0) * 0.24;
  line(i0 + 0.008, jm - sv, i1 - 0.008, jm - sv + 0.007);
  line(i0 + 0.008, jm + sv, i1 - 0.008, jm + sv + 0.007);
  line(im - 0.0035, jm - sv + 0.007, im + 0.0035, jm + sv);
  slab(c, a0 + 0.02, jm - 0.003, a1 - 0.02, jm + 0.003, Y0 + 0.01, 0.034, white);
  for (const x of [a0 + 0.014, a1 - 0.014]) slab(c, x - 0.006, jm - 0.006, x + 0.006, jm + 0.006, Y0, 0.052, IRON);
  detail(f, () => fence(f, a0 - 0.008, b0 - 0.008, a1 + 0.008, b1 + 0.008, 0.02, wc(IRON), 0, Y0));
  for (const [x, z] of [[a0, b0], [a1, b0], [a0, b1], [a1, b1]] as const) {
    slab(c, x - 0.006, z - 0.006, x + 0.006, z + 0.006, Y0 + 0.02, 0.2, IRON);
    lantern(c, x, z, Y0 + 0.22, rgb('#fff1c8'));
  }
  // pavilion house with a butterfly roof
  const u0 = -bu * 0.82, u1 = -bu * 0.14, v0 = -bv * 0.7, v1 = -bv * 0.08;
  slab(c, u0, v0, u1, v0 + (v1 - v0) * 0.45, Y0, 0.15, timber);
  glassBox(c, u0 + 0.012, v0 + (v1 - v0) * 0.45 + 0.004, u1 - 0.012, v1, Y0, 0.13, white, 0.08);
  const um = (u0 + u1) / 2, s = f.b.s;
  const lo = Y0 + 0.156, hi = Y0 + 0.246;
  f.quad(s, [u0 - 0.035, hi, v1 + 0.055], [um, lo, v1 + 0.055], [um, lo, v0 - 0.025], [u0 - 0.035, hi, v0 - 0.025], wc(white));
  f.quad(s, [um, lo, v1 + 0.055], [u1 + 0.035, hi, v1 + 0.055], [u1 + 0.035, hi, v0 - 0.025], [um, lo, v0 - 0.025], wc(shade(white, 0.86)));
  for (const [x0, x1, y0, y1] of [[u0 - 0.035, um, hi, lo], [um, u1 + 0.035, lo, hi]] as const) {
    f.quad(s, [x0, y0 - 0.02, v1 + 0.056], [x1, y1 - 0.02, v1 + 0.056], [x1, y1, v1 + 0.056], [x0, y0, v1 + 0.056], wc(timber));
  }
  slab(c, um - 0.018, v0, um + 0.018, v0 + 0.06, Y0 + 0.15, 0.012, IRON);
  for (const x of [u0 + 0.02, u1 - 0.02]) slab(c, x - 0.007, v1 + 0.028, x + 0.007, v1 + 0.042, Y0, 0.2, timber);
  lantern(c, um, v1 + 0.02, Y0 + 0.006);
  // plunge pool and terrace
  ground(c, u0, v1 + 0.07, u1 + 0.04, bv * 0.66, rgb('#d8cdb4'), 1);
  pool(c, u0 + 0.06, bv * 0.14, u1 - 0.06, bv * 0.48, white, Y0 + 0.004);
  detail(f, () => {
    for (let i = 0; i < 2; i++) slab(c, u0 + 0.1 + i * 0.1, bv * 0.54, u0 + 0.14 + i * 0.1, bv * 0.64, Y0 + 0.004, 0.012, i ? rgb('#3f8fb0') : rgb('#e8a23a'));
  });
  clumps(c, [u0, bv * 0.78], [u1, bv * 0.78], 6, 0.028, rgb('#3f8a3c'), rgb('#d8507a'));
  tree(c, -bu * 0.84, -bv * 0.86, 0.6);
  tree(c, -bu * 0.3, -bv * 0.86, 0.55);
  tree(c, -bu * 0.86, bv * 0.82, 0.45);
  belt(c, 'oak', 0.7);
}

// ---- registry ----

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  v2_moated_manor: 'well cart barrel hay',
  v2_moon_gate_mansion: 'urn rocks bench topiary',
  v2_samurai_residence: 'rocks urn bench well',
  v2_maya_palace: 'urn rocks crates',
  v2_harled_tower_house: 'well wood hay cart',
  v2_atlas_kasbah: 'urn well crates veg',
  v2_minoan_villa: 'urn urn crates bench',
  v2_boyar_terem: 'well wood barrel cart veg',
  v2_hill_station_bungalow: 'bench parasol birdbath flowers',
  v2_cour_dhonneur_chateau: 'topiary urn lamp bench',
  v2_quadrant_palladian: 'topiary birdbath bench urn',
  v2_roughcast_gable_house: 'birdbath bench veg butt',
  v2_red_well_house: 'veg bench swing flowers',
  v2_adirondack_lodge: 'wood firewood picnic bench',
  v2_maze_manor: 'topiary birdbath urn bench',
  v2_caribbean_great_house: 'parasol bench urn barrel',
  v2_coffee_fazenda: 'crates cart barrel coop veg',
  v2_indigo_mansion: 'urn pots bench lamp',
  v2_dragon_villa: 'rocks urn bench lamp',
  v2_hunting_lodge: 'wood firewood doghouse bench',
  v2_terrace_palace: 'urn topiary lamp bench',
  v2_palm_house_villa: 'birdbath planter bench parasol',
  v2_damascene_house: 'urn pots bench',
  v2_steamboat_house: 'bench barrel parasol planter',
  v2_great_a_frame: 'wood firewood picnic bbq',
  v2_horse_stud: 'hay cart barrel wood crates',
  v2_folded_plate_house: 'parasol bbq planter rocks',
  v2_triple_vault_house: 'planter parasol rocks bike',
  v2_pinwheel_house: 'bbq picnic planter bike swing',
  v2_stream_bridge_house: 'rocks bench planter picnic',
  v2_pink_wall_house: 'urn parasol planter rocks bench',
  v2_tropical_court_house: 'parasol urn planter rocks',
  v2_helipad_villa: 'parasol lamp planter bbq',
  v2_ring_house: 'planter rocks bench bike',
  v2_ribbon_villa: 'parasol planter rocks bbq',
  v2_twin_barns: 'hay wood picnic veg',
  v2_lagoon_villa: 'parasol planter bbq rocks',
  v2_faceted_copper_house: 'planter rocks bench lamp',
  v2_car_gallery_villa: 'lamp planter bollards bike',
  v2_tennis_estate: 'bench parasol planter bbq',
};

export const RES_VILLAS2_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  { id: 'v2_moated_manor', label: 'Moated Timber Manor with Gate Tower', style: 'English Moated Manor', fn: buildMoatedManor, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_moon_gate_mansion', label: 'Moon-Gate Courtyard Mansion', style: 'Chinese Courtyard House', fn: buildMoonGateMansion, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_samurai_residence', label: 'Samurai Residence with Long Gatehouse', style: 'Japanese Buke-Zukuri', fn: buildSamuraiResidence, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_maya_palace', label: 'Jungle Palace House with Roof Comb', style: 'Maya', fn: buildMayaPalace, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_harled_tower_house', label: 'Turreted Scottish Tower House', style: 'Scots Baronial Tower', fn: buildHarledTowerHouse, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_atlas_kasbah', label: 'Atlas Mud-Brick Kasbah', style: 'Amazigh Earth Architecture', fn: buildAtlasKasbah, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_minoan_villa', label: 'Red-Column Terraced Cretan Villa', style: 'Minoan', fn: buildMinoanVilla, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_boyar_terem', label: 'Painted Boyar Terem Mansion', style: 'Muscovite Terem', fn: buildBoyarTerem, structures: ['villa'], minEra: 1, maxEra: 3 },
  { id: 'v2_hill_station_bungalow', label: 'Red-Roof Hill-Station Bungalow', style: 'Colonial Hill Station', fn: buildHillStationBungalow, structures: ['villa'], minEra: 2 },
  { id: 'v2_cour_dhonneur_chateau', label: 'Forecourt Château with Domed Pavilion', style: 'French Classical Château', fn: buildCourDhonneurChateau, structures: ['villa'], minEra: 2 },
  { id: 'v2_quadrant_palladian', label: 'Palladian House with Curved Wings', style: 'Anglo-Palladian', fn: buildQuadrantPalladian, structures: ['villa'], minEra: 2 },
  { id: 'v2_roughcast_gable_house', label: 'White Roughcast House with Sweeping Roof', style: 'Arts and Crafts', fn: buildRoughcastGableHouse, structures: ['villa'], minEra: 3 },
  { id: 'v2_red_well_house', label: 'Red-Brick House with Cone Well', style: 'Arts and Crafts', fn: buildRedWellHouse, structures: ['villa'], minEra: 3 },
  { id: 'v2_adirondack_lodge', label: 'Log Lake Lodge with Boat Dock', style: 'Adirondack Great Camp', fn: buildAdirondackLodge, structures: ['villa'], minEra: 2 },
  { id: 'v2_maze_manor', label: 'Brick Manor with Hedge Maze', style: 'Queen Anne Garden', fn: buildMazeManor, structures: ['villa'], minEra: 2 },
  { id: 'v2_caribbean_great_house', label: 'Coral Great House with Galleries', style: 'Caribbean Colonial', fn: buildCaribbeanGreatHouse, structures: ['villa'], minEra: 2 },
  { id: 'v2_coffee_fazenda', label: 'Coffee Estate House with Drying Yards', style: 'Brazilian Fazenda', fn: buildCoffeeFazenda, structures: ['villa'], minEra: 2 },
  { id: 'v2_indigo_mansion', label: 'Indigo Merchant Mansion', style: 'Straits Eclectic', fn: buildIndigoMansion, structures: ['villa'], minEra: 2 },
  { id: 'v2_dragon_villa', label: 'Dragon-Gable Timber Summer House', style: 'Norwegian Dragon Style', fn: buildDragonVilla, structures: ['villa'], minEra: 3 },
  { id: 'v2_hunting_lodge', label: 'Copper-Dome Hunting Lodge', style: 'Baroque Hunting Lodge', fn: buildHuntingLodge, structures: ['villa'], minEra: 2 },
  { id: 'v2_terrace_palace', label: 'Summer Palace on Vine Terraces', style: 'Rococo', fn: buildTerracePalace, structures: ['villa'], minEra: 2 },
  { id: 'v2_palm_house_villa', label: 'Botanist’s Villa with Glass Palm House', style: 'Victorian Glasshouse', fn: buildPalmHouseVilla, structures: ['villa'], minEra: 3 },
  { id: 'v2_damascene_house', label: 'Striped-Stone Fountain Court House', style: 'Damascene Courtyard', fn: buildDamasceneHouse, structures: ['villa'], minEra: 2 },
  { id: 'v2_steamboat_house', label: 'Gingerbread Gallery House with Twin Cupolas', style: 'Steamboat Gothic', fn: buildSteamboatHouse, structures: ['villa'], minEra: 2 },
  { id: 'v2_great_a_frame', label: 'Great A-Frame Forest Retreat', style: 'Mid-Century A-Frame', fn: buildGreatAFrame, structures: ['villa'], minEra: 4 },
  { id: 'v2_horse_stud', label: 'Horse Stud with Stables and Paddocks', style: 'Country Stud', fn: buildHorseStud, structures: ['villa'], minEra: 4 },
  { id: 'v2_folded_plate_house', label: 'Zig-Zag Roof Pool Pavilion', style: 'Folded-Plate Modern', fn: buildFoldedPlateHouse, structures: ['villa'], minEra: 4 },
  { id: 'v2_triple_vault_house', label: 'Triple-Vault Brick Garden House', style: 'Vaulted Modernism', fn: buildTripleVaultHouse, structures: ['villa'], minEra: 4 },
  { id: 'v2_pinwheel_house', label: 'Pinwheel House of Four Courts', style: 'Organic Modern', fn: buildPinwheelHouse, structures: ['villa'], minEra: 4 },
  { id: 'v2_stream_bridge_house', label: 'Glass Bridge House over a Stream', style: 'Landscape Modern', fn: buildStreamBridgeHouse, structures: ['villa'], minEra: 4 },
  { id: 'v2_pink_wall_house', label: 'Bright Pink-Walled Courtyard House', style: 'Mexican Modernism', fn: buildPinkWallHouse, structures: ['villa'], minEra: 4 },
  { id: 'v2_tropical_court_house', label: 'Lily-Pond Tropical Courtyard House', style: 'Tropical Modernism', fn: buildTropicalCourtHouse, structures: ['villa'], minEra: 4 },
  { id: 'v2_helipad_villa', label: 'Hilltop Villa with Helicopter Pad', style: 'Jet-Age Modern', fn: buildHelipadVilla, structures: ['villa'], minEra: 4 },
  { id: 'v2_ring_house', label: 'Ring House around a Great Tree', style: 'Contemporary Circular', fn: buildRingHouse, structures: ['villa'], minEra: 5 },
  { id: 'v2_ribbon_villa', label: 'Flowing White Ribbon Villa', style: 'Fluid Contemporary', fn: buildRibbonVilla, structures: ['villa'], minEra: 5 },
  { id: 'v2_twin_barns', label: 'Charred-Timber Twin Barn House', style: 'Contemporary Barn', fn: buildTwinBarns, structures: ['villa'], minEra: 5 },
  { id: 'v2_lagoon_villa', label: 'Stilted Lagoon Villa', style: 'Overwater Resort', fn: buildLagoonVilla, structures: ['villa'], minEra: 5 },
  { id: 'v2_faceted_copper_house', label: 'Folded Copper-Roof Villa', style: 'Faceted Contemporary', fn: buildFacetedCopperHouse, structures: ['villa'], minEra: 5 },
  { id: 'v2_car_gallery_villa', label: 'Glass Car-Gallery Villa', style: 'Contemporary Estate', fn: buildCarGalleryVilla, structures: ['villa'], minEra: 5 },
  { id: 'v2_tennis_estate', label: 'Tennis Court Estate with Pavilion', style: 'Contemporary Estate', fn: buildTennisEstate, structures: ['villa'], minEra: 5 },
], YARDS);
