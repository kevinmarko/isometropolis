/**
 * 43 more schools, high schools, academies, universities and libraries. Registered via this file's CIVIC_LEARNING2_CATALOG array.
 * Random salt band: 5300-5349.
 *
 * The small drawing kit in the first half (block, roofs, drum, ring, glass box, towers, grounds) is also used by the
 * sibling file civicTown2.ts. Plans are written in lot units: x and y run from -1 to 1 across the buildable part of the
 * lot (y = 1 is the street side), so every design fills 1x1, 2x2 and 3x3 lots alike. Helpers from civicStyleCatalog.ts
 * are called only inside builder functions (that module imports this file while it is still loading).
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  bikeRack,
  mkC,
  roofChimney,
  schoolCourtYard,
  type CCtx,
  type CivicStyleEntry,
} from '../civicStyleCatalog.ts';
import { archFace } from '../heroKit.ts';
import { smallBoat } from '../civicKit.ts';
import {
  FLOOR_H,
  MARGIN,
  P,
  bench,
  car,
  clockFace,
  detail,
  domeOnDrum,
  farOnly,
  flagPole,
  gambrelRoof,
  groundPlaza,
  hash01,
  lampPost,
  lawn,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  type BlockStyle,
  type Lot,
} from '../kit.ts';
import { crateStack, doorTrim, drums, kitBlock, rail as fenceRun, roofBits, winTrim } from './civicTrim.ts';
import { dayGlassTint, emitStrut, WARM_LIT, COOL_LIT } from '../world/shared.ts';

// ============================================================================
// DRAWING KIT (shared with civicTown2.ts)
// ============================================================================

export const C = {
  glass: rgb('#5d8197'),
  teal: rgb('#4a838e'),
  glow: rgb('#ffd98a'),
  door: rgb('#5a4636'),
  iron: rgb('#535c66'),
  chalk: rgb('#ece8da'),
  slate: rgb('#667488'),
  copper: rgb('#6aa592'),
  gold: rgb('#d7b14a'),
  tile: rgb('#b9603f'),
  tar: rgb('#7c7770'),
  gravel: rgb('#a59d8d'),
  sedum: rgb('#7fa650'),
  stone: rgb('#d3c5a4'),
  cream: rgb('#ece2ca'),
  white: rgb('#e9e7e0'),
  brick: rgb('#a4503c'),
  timber: rgb('#a9764a'),
  concrete: rgb('#b3ada1'),
  lawn: rgb('#6fa64a'),
  sand: rgb('#cdb98c'),
  clay: rgb('#b5583e'),
  water: rgb('#4fa9c9'),
};

export interface K extends CCtx {
  /** lot unit (-1..1) to local u / v */
  X: (x: number) => number;
  Y: (y: number) => number;
  /** size class: 1 (one tile), 2 (2x2), 3 (3x3 and up) */
  n: 1 | 2 | 3;
  /** pick a number by size class */
  by: (a: number, b: number, c: number) => number;
  /** slightly larger towers and props on larger lots */
  t: (a: number) => number;
  /** top of the paved deck */
  py: number;
  /** dice in this file's salt band */
  r: (i: number) => number;
}

/** Sets out the lot: paving with a curb, and the context every helper below takes. `plain` = flat pad (fire aprons). */
export function setOut(lot: Lot, idx: number, pave: RGB, curb: RGB, salt0 = 5300, plain: boolean | 'none' = false): K {
  const c = mkC(lot, 1301 + idx * 14);
  const { f, hu, hv, wc } = c;
  f.plain = true; // palettes are authored per design: keep them out of the city-wide pale-wall tinting
  const n: 1 | 2 | 3 = hu < 0.75 ? 1 : hu < 1.25 ? 2 : 3;
  let py = 0.008;
  if (plain === 'none') py = 0.008; // stations lay their own ground and track
  else if (plain) pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(pave), 0, 0.008);
  else py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(pave), curb: wc(curb), h: 0.008 });
  return {
    ...c,
    X: (x) => x * (hu - MARGIN),
    Y: (y) => y * (hv - MARGIN),
    n,
    by: (a, b, d) => (n === 1 ? a : n === 2 ? b : d),
    t: (a) => a * (n === 1 ? 1 : n === 2 ? 1.25 : 1.5),
    py,
    r: (i) => lot.r(salt0 + (((idx + i * 7) % 50) + 50) % 50),
  };
}

export interface Bx {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  y: number;
  top: number;
  um: number;
  vm: number;
  w: number;
  d: number;
  wall: RGB;
  trim: RGB;
}
/** Pale stone for the sill and head courses. */
const STONE = rgb('#e2dac6');
type Rect = readonly [number, number, number, number];
type BlockOpts = Partial<BlockStyle> & { y?: number };

/** Windowed block on local coordinates [u0, v0, u1, v1]. */
export function blkR(k: K, q: Rect, floors: number, wallC: RGB, trimC: RGB, o: BlockOpts = {}): Bx {
  const { f, wc, activeLit, boarded, seed } = k;
  const wall = wc(wallC), trim = wc(trimC);
  const y = o.y ?? k.py;
  const [u0, v0, u1, v1] = q;
  const top = kitBlock(k, f, u0, v0, u1, v1, y, floors, {
    wall, trim, roof: wc(C.tar), bayW: k.by(0.105, 0.125, 0.16), winH: FLOOR_H * 0.6, wFrac: 0.54, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, entrance: false, office: true, ...o,
  }, seed + Math.round(u0 * 90 + v0 * 40));
  return { u0, v0, u1, v1, y, top, um: (u0 + u1) / 2, vm: (v0 + v1) / 2, w: u1 - u0, d: v1 - v0, wall, trim };
}
/** Windowed block on lot units [x0, y0, x1, y1]. */
export function blk(k: K, q: Rect, floors: number, wall: RGB, trim: RGB, o: BlockOpts = {}): Bx {
  return blkR(k, [k.X(q[0]), k.Y(q[1]), k.X(q[2]), k.Y(q[3])], floors, wall, trim, o);
}
/** Plain box in lot units with the same record as a block. */
export function box(k: K, q: Rect, y: number, h: number, col: RGB, top?: RGB): Bx {
  const u0 = k.X(q[0]), v0 = k.Y(q[1]), u1 = k.X(q[2]), v1 = k.Y(q[3]);
  const wall = k.wc(col);
  k.f.rbox(k.s, u0, v0, u1, v1, y, h, wall, top ? { top: k.wc(top) } : {});
  return { u0, v0, u1, v1, y, top: y + h, um: (u0 + u1) / 2, vm: (v0 + v1) / 2, w: u1 - u0, d: v1 - v0, wall, trim: wall };
}

interface RoofO { ridgeU?: boolean; ov?: number; dorm?: number; wall?: RGB }
export function gab(k: K, b: Bx, h: number, col: RGB, o: RoofO = {}): number {
  return pitchedRoof(k.f, b.u0, b.v0, b.u1, b.v1, b.top, h, k.wc(col), { kind: 'gable', ridgeU: o.ridgeU, overhang: o.ov ?? 0.016, dormers: o.dorm, lit: k.activeLit, seed: k.seed, trim: b.trim, gableWall: o.wall ? k.wc(o.wall) : b.wall });
}
export function hip(k: K, b: Bx, h: number, col: RGB, o: RoofO = {}): number {
  return pitchedRoof(k.f, b.u0, b.v0, b.u1, b.v1, b.top, h, k.wc(col), { kind: 'hip', ridgeU: o.ridgeU, overhang: o.ov ?? 0.016, dormers: o.dorm, lit: k.activeLit, seed: k.seed, trim: b.trim });
}
export function man(k: K, b: Bx, h: number, col: RGB): number {
  return mansard(k.f, b.u0, b.v0, b.u1, b.v1, b.top, h, k.wc(col), k.activeLit, k.seed);
}
/** Flat roof: bright parapet round an inset membrane. Returns the walking surface. */
export function flt(k: K, b: Bx, mem: RGB = C.tar, h = 0.02, col?: RGB): number {
  const th = 0.014;
  parapet(k.f, b.u0, b.v0, b.u1, b.v1, b.top, h, th, col ? k.wc(col) : b.trim);
  k.f.flat(k.s, b.u0 + th + 0.003, b.v0 + th + 0.003, b.u1 - th - 0.003, b.v1 - th - 0.003, b.top + 0.0036, k.wc(mem));
  roofBits(k.f, b.u0 + th + 0.003, b.v0 + th + 0.003, b.u1 - th - 0.003, b.v1 - th - 0.003, b.top + 0.0036, k.wc(rgb('#b9bcbd')));
  return b.top + 0.0036;
}
/** Rooftop plant: a louvred box and a row of units. */
export function plant(k: K, b: Bx, y: number, au = 0.3, av = 0): void {
  const { f, s, m, wc } = k;
  const u = b.um + b.w * 0.5 * au, v = b.vm + b.d * 0.5 * av;
  const su = Math.min(0.13, b.w * 0.3), sv = Math.min(0.09, b.d * 0.36);
  f.box(s, u, y, v, su, 0.042, sv, wc(rgb('#c2beb3')), { top: wc(rgb('#8f8b83')) });
  detail(f, () => {
    f.box(m, u, y + 0.012, v + sv / 2 + 0.003, su * 0.7, 0.02, 0.005, wc(C.iron));
    for (const i of [-1, 1]) f.box(m, b.um - b.w * 0.5 * au * 0.7 + i * 0.03, y, v, 0.036, 0.024, 0.04, P.hvac);
  });
}

/** Roof (or solid) whose height follows fn(0..1) along one axis. `th` = slab thickness, or filled down to y when 0. */
export function wave(k: K, q: Rect, y: number, fn: (t: number) => number, seg: number, col: RGB, sideC: RGB, o: { alongV?: boolean; th?: number; bat?: 'g'; e?: number; stripe?: RGB } = {}): void {
  const { f } = k;
  const bat = o.bat ? k.g : k.s;
  const e = o.e ?? 0;
  const [u0, v0, u1, v1] = q;
  const hs = Array.from({ length: seg + 1 }, (_, i) => y + Math.max(0.006, fn(i / seg)));
  const lo = (i: number): number => (o.th ? hs[i] - o.th : y);
  for (let i = 0; i < seg; i++) {
    const j = i + 1;
    const c = o.stripe && i % 2 ? o.stripe : col;
    if (!o.alongV) {
      const a = u0 + ((u1 - u0) * i) / seg, b = u0 + ((u1 - u0) * j) / seg;
      f.quad(bat, [a, hs[i], v1], [b, hs[j], v1], [b, hs[j], v0], [a, hs[i], v0], c, e);
      f.quad(k.s, [a, lo(i), v1], [b, lo(j), v1], [b, hs[j], v1], [a, hs[i], v1], sideC);
      f.quad(k.s, [b, lo(j), v0], [a, lo(i), v0], [a, hs[i], v0], [b, hs[j], v0], sideC);
    } else {
      const a = v0 + ((v1 - v0) * i) / seg, b = v0 + ((v1 - v0) * j) / seg;
      f.quad(bat, [u0, hs[j], b], [u1, hs[j], b], [u1, hs[i], a], [u0, hs[i], a], c, e);
      f.quad(k.s, [u1, lo(j), b], [u1, lo(i), a], [u1, hs[i], a], [u1, hs[j], b], sideC);
      f.quad(k.s, [u0, lo(i), a], [u0, lo(j), b], [u0, hs[j], b], [u0, hs[i], a], sideC);
    }
  }
  const L = lo(0), H = hs[0], L1 = lo(seg), H1 = hs[seg];
  if (!o.alongV) {
    f.quad(k.s, [u0, L, v0], [u0, L, v1], [u0, H, v1], [u0, H, v0], sideC);
    f.quad(k.s, [u1, L1, v1], [u1, L1, v0], [u1, H1, v0], [u1, H1, v1], sideC);
  } else {
    f.quad(k.s, [u1, L, v0], [u0, L, v0], [u0, H, v0], [u1, H, v0], sideC);
    f.quad(k.s, [u0, L1, v1], [u1, L1, v1], [u1, H1, v1], [u0, H1, v1], sideC);
  }
}
/** Single-pitch roof on a block, high side toward +v (hF) or -v (hB). */
export function shed(k: K, b: Bx, hF: number, hB: number, col: RGB, ov = 0.014, side?: RGB): void {
  wave(k, [b.u0 - ov, b.v0 - ov, b.u1 + ov, b.v1 + ov], b.top, (t) => hB + (hF - hB) * t, 1, k.wc(col), side ? k.wc(side) : b.trim, { alongV: true });
}
/** Saw-tooth roof with glazed steep faces toward +v (or +u when alongU). */
export function saw(k: K, b: Bx, teeth: number, h: number, col: RGB, alongU = false): void {
  const { f, s, on } = k;
  const gl = dayGlassTint(C.glass, COOL_LIT, on, 0.14), c = k.wc(col);
  for (let i = 0; i < teeth; i++) {
    if (alongU) {
      const a = b.u0 + (b.w * i) / teeth, e = b.u0 + (b.w * (i + 1)) / teeth - 0.004;
      f.quad(s, [a, b.top + 0.002, b.v1], [e, b.top + h, b.v1], [e, b.top + h, b.v0], [a, b.top + 0.002, b.v0], c);
      f.quad(s, [e, b.top, b.v1], [e, b.top, b.v0], [e, b.top + h, b.v0], [e, b.top + h, b.v1], b.trim);
      f.tri(s, [a, b.top, b.v1], [e, b.top, b.v1], [e, b.top + h, b.v1], b.wall);
      f.tri(s, [e, b.top, b.v0], [a, b.top, b.v0], [e, b.top + h, b.v0], b.wall);
      strip(k, e, b.vm, 1, 0, b.d - 0.03, b.top + h * 0.18, b.top + h * 0.86, Math.max(2, Math.round(b.d / 0.09)), gl, on ? 0.18 : 0, 0.004);
    } else {
      const a = b.v0 + (b.d * i) / teeth, e = b.v0 + (b.d * (i + 1)) / teeth - 0.004;
      f.quad(s, [b.u0, b.top + h, e], [b.u1, b.top + h, e], [b.u1, b.top + 0.002, a], [b.u0, b.top + 0.002, a], c);
      f.quad(s, [b.u0, b.top, e], [b.u1, b.top, e], [b.u1, b.top + h, e], [b.u0, b.top + h, e], b.trim);
      f.tri(s, [b.u1, b.top, e], [b.u1, b.top, a], [b.u1, b.top + h, e], b.wall);
      f.tri(s, [b.u0, b.top, a], [b.u0, b.top, e], [b.u0, b.top + h, e], b.wall);
      strip(k, b.um, e, 0, 1, b.w - 0.03, b.top + h * 0.18, b.top + h * 0.86, Math.max(2, Math.round(b.w / 0.09)), gl, on ? 0.18 : 0, 0.004);
    }
  }
}

/**
 * Row of n glass panes on a wall plane: separate panes near, one ribbon far. The night shader switches windows by glow
 * value, colour and map cell, so every pane gets its own tiny glow offset (from its bay, wall and height); without it a
 * whole facade goes on and off as one slab. Offices stay inside 0.12-0.23 and homes inside 0.23-0.88.
 */
export function strip(k: K, cu: number, cv: number, nu: number, nv: number, w: number, y0: number, y1: number, n: number, gl: RGB, e: number, off = 0.004, frac = 0.8, sills = true): void {
  const { f, g } = k;
  const home = e >= 0.23, row = Math.round(y0 * 90) * 4 + (nu ? 1 : 0) + (nu + nv < 0 ? 2 : 0);
  const glow = (i: number): number => {
    if (e <= 0) return 0;
    const base = (i * 5 + k.seed) % 7 === 3 ? Math.max(home ? 0.24 : 0.121, e * 0.72) : e;
    return Math.min(home ? base : 0.2215, base) + Math.floor(hash01(k.seed + i, row, 5340) * 24) * 0.0003;
  };
  detail(f, () => {
    const c = w / n;
    for (let i = 0; i < n; i++) {
      const m = -w / 2 + (i + 0.5) * c;
      f.face(g, cu, cv, nu, nv, m - (c * frac) / 2, m + (c * frac) / 2, y0, y1, gl, glow(i), off);
    }
    // a sill along the row, and a glazing bar in every pane wide enough to show one
    const sill = k.wc(STONE);
    winTrim(f, cu, cv, nu, nv, -w / 2 + 0.004, w / 2 - 0.004, y0, y1, off, sill, { bars: 0, ext: 0.002, lintel: false, sill: sills });
    if (c * frac > 0.034) for (let i = 0; i < n; i++) {
      const m = -w / 2 + (i + 0.5) * c;
      f.face(k.s, cu, cv, nu, nv, m - 0.002, m + 0.002, y0, y1, sill, 0, off + 0.0013);
    }
  });
  farOnly(f, () => f.face(g, cu, cv, nu, nv, -w / 2, w / 2, y0, y1, gl, e, off));
}
const SIDES: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** Centre and width of side 0 (+v), 1 (+u), 2 (-v), 3 (-u) of a block. */
export function sideOf(b: Bx, d: number): { cu: number; cv: number; nu: number; nv: number; w: number } {
  const [nu, nv] = SIDES[d];
  return { cu: d === 1 ? b.u1 : d === 3 ? b.u0 : b.um, cv: d === 0 ? b.v1 : d === 2 ? b.v0 : b.vm, nu, nv, w: d % 2 ? b.d : b.w };
}
/** Tall window strips (round-headed if arch) with pale surrounds on blind sides of a block. */
export function talls(k: K, b: Bx, sides: number[], y0: number, y1: number, pitch: number, o: { arch?: boolean; frac?: number; warm?: boolean; e?: number; skip?: number[]; trim?: RGB } = {}): void {
  const { f, s, g, on } = k;
  const gl = dayGlassTint(C.glass, o.warm ? WARM_LIT : COOL_LIT, on, 0.14);
  const e = on ? o.e ?? 0.2 : 0;
  const tr = o.trim ? k.wc(o.trim) : b.trim;
  for (const d of sides) {
    const q = sideOf(b, d);
    const n = Math.max(1, Math.round((q.w - 0.03) / pitch));
    const c = (q.w - 0.03) / n;
    for (let i = 0; i < n; i++) {
      if (d === 0 && o.skip?.includes(i)) continue;
      const m = -(q.w - 0.03) / 2 + (i + 0.5) * c, hw = (c * (o.frac ?? 0.5)) / 2;
      const ee = e > 0 && (i * 3 + d + k.seed) % 5 === 1 ? e * 0.75 : e;
      if (o.arch) {
        archFace(f, s, q.cu, q.cv, q.nu, q.nv, m, hw + 0.008, y0 - 0.004, y1 + 0.008, tr, 0, 0.0045);
        archFace(f, g, q.cu, q.cv, q.nu, q.nv, m, hw, y0, y1, gl, ee, 0.0065);
      } else {
        f.face(s, q.cu, q.cv, q.nu, q.nv, m - hw - 0.006, m + hw + 0.006, y0 - 0.005, y1 + 0.006, tr, 0, 0.0045);
        f.face(g, q.cu, q.cv, q.nu, q.nv, m - hw, m + hw, y0, y1, gl, ee, 0.0065);
      }
      winTrim(f, q.cu, q.cv, q.nu, q.nv, m - hw, m + hw, y0, y1, 0.0065, tr, { bars: 0, lintel: false, ext: 0.007 });
      detail(f, () => {
        f.face(s, q.cu, q.cv, q.nu, q.nv, m - 0.0018, m + 0.0018, y0, y1 - 0.002, tr, 0, 0.0085);
        if (y1 - y0 > 0.12) f.face(s, q.cu, q.cv, q.nu, q.nv, m - hw, m + hw, (y0 + y1) / 2 - 0.002, (y0 + y1) / 2 + 0.002, tr, 0, 0.0103);
      });
    }
  }
}
/** Glazed box: mullion-coloured core with rows of panes on all four sides and a slab roof. Returns the roof record. */
export function gbox(k: K, q: Rect, y: number, h: number, rows: number, mull: RGB, o: { warm?: boolean; base?: RGB; e?: number; pitch?: number; sides?: number[]; lot?: boolean; sills?: boolean } = {}): Bx {
  const { f, s, on } = k;
  const [u0, v0, u1, v1] = o.lot === false ? q : [k.X(q[0]), k.Y(q[1]), k.X(q[2]), k.Y(q[3])];
  const mc = k.wc(mull);
  f.rbox(s, u0, v0, u1, v1, y, h, mc);
  const b: Bx = { u0, v0, u1, v1, y, top: y + h, um: (u0 + u1) / 2, vm: (v0 + v1) / 2, w: u1 - u0, d: v1 - v0, wall: mc, trim: mc };
  const gl = dayGlassTint(o.base ?? C.glass, o.warm ? WARM_LIT : COOL_LIT, on, 0.14);
  const rh = h / rows;
  for (const d of o.sides ?? [0, 1, 2, 3]) {
    const w = sideOf(b, d);
    const n = Math.max(1, Math.round(w.w / (o.pitch ?? k.by(0.08, 0.1, 0.14))));
    for (let r = 0; r < rows; r++) strip(k, w.cu, w.cv, w.nu, w.nv, w.w - 0.012, y + r * rh + 0.008, y + (r + 1) * rh - 0.008, n, gl, on ? o.e ?? 0.206 : 0, 0.004, 0.88, o.sills ?? true);
  }
  return b;
}

/** Round (or many-sided) building with window rows. */
export function drum(k: K, u: number, v: number, r: number, y: number, h: number, wallC: RGB, trimC: RGB, o: { seg?: number; rows?: number; frac?: number; cap?: RGB; warm?: boolean; winH?: number; e?: number; band?: boolean; every?: number; sills?: boolean } = {}): number {
  const { f, s, g, on, wc } = k;
  const seg = o.seg ?? 16, wall = wc(wallC), trim = wc(trimC);
  f.cyl(s, u, y, v, r, h, wall, seg, r, wc(o.cap ?? C.gravel));
  f.cyl(s, u, y, v, r + 0.006, 0.022, shade(trim, 0.86), seg);
  if (o.band !== false) f.cyl(s, u, y + h - 0.012, v, r + 0.012, 0.018, trim, seg, r + 0.012, wc(o.cap ?? C.gravel));
  const rows = o.rows ?? Math.max(1, Math.round(h / FLOOR_H));
  const gl = dayGlassTint(C.glass, o.warm ? WARM_LIT : COOL_LIT, on, 0.14);
  const ap = r * Math.cos(Math.PI / seg), hw = r * Math.sin(Math.PI / seg) * (o.frac ?? 0.6);
  const rh = (h - 0.03) / rows, wh = rh * (o.winH ?? 0.58);
  for (let j = 0; j < rows; j++) {
    const yb = y + 0.024 + j * rh + (rh - wh) * 0.35;
    for (let i = 0; i < seg; i += o.every ?? 1) {
      const a = ((i + 0.5) / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      f.face(g, u + ca * ap, v + sa * ap, ca, sa, -hw, hw, yb, yb + wh, gl, on ? ((i * 3 + j * 5 + k.seed) % 7 === 2 ? 0.13 : o.e ?? 0.206) : 0, 0.004);
      if (o.sills !== false) winTrim(f, u + ca * ap, v + sa * ap, ca, sa, -hw, hw, yb, yb + wh, 0.004, trim, { bars: 0, ext: 0.001 });
    }
  }
  return y + h + (o.band !== false ? 0.006 : 0);
}
/** Curved building: ring sector between radii ri..ro and angles a0..a1 (0 = +u, 90 deg = street). */
export function ring(k: K, cu: number, cv: number, ri: number, ro: number, a0: number, a1: number, seg: number, y: number, h: number, wall: RGB, topC: RGB, o: { rows?: number; rise?: number; inRows?: number; frac?: number; warm?: boolean; per?: number; sv?: number; top?: (t: number) => number; e?: number; th?: number } = {}): void {
  const { f, s, g, on } = k;
  const sv = o.sv ?? 1;
  const full = !o.top && a1 - a0 > Math.PI * 2 - 1e-3; // a ramp that comes full circle still needs its step walls
  const pt = (r: number, i: number): [number, number] => {
    const a = a0 + ((a1 - a0) * i) / seg;
    return [cu + Math.cos(a) * r, cv + Math.sin(a) * r * sv];
  };
  const H = (i: number): number => y + (o.top ? o.top(i / seg) : h);
  const L = (i: number): number => (o.th ? H(i) - o.th : y);
  const rm = (ri + ro) / 2, rise = o.rise ?? 0;
  const gl = dayGlassTint(C.glass, o.warm ? WARM_LIT : COOL_LIT, on, 0.14);
  for (let i = 0; i < seg; i++) {
    const j = i + 1;
    const oi = pt(ro, i), oj = pt(ro, j), ii = pt(ri, i), ij = pt(ri, j), hi = H(i), hj = H(j);
    f.quad(s, [oj[0], L(j), oj[1]], [oi[0], L(i), oi[1]], [oi[0], hi, oi[1]], [oj[0], hj, oj[1]], wall);
    f.quad(s, [ii[0], L(i), ii[1]], [ij[0], L(j), ij[1]], [ij[0], hj, ij[1]], [ii[0], hi, ii[1]], wall);
    if (rise > 0) {
      const mi = pt(rm, i), mj = pt(rm, j);
      f.quad(s, [oj[0], hj, oj[1]], [oi[0], hi, oi[1]], [mi[0], hi + rise, mi[1]], [mj[0], hj + rise, mj[1]], topC);
      f.quad(s, [ii[0], hi, ii[1]], [ij[0], hj, ij[1]], [mj[0], hj + rise, mj[1]], [mi[0], hi + rise, mi[1]], shade(topC, 0.9));
    } else {
      f.quad(s, [oj[0], hj, oj[1]], [oi[0], hi, oi[1]], [ii[0], hi, ii[1]], [ij[0], hj, ij[1]], topC);
    }
    const face = (pa: [number, number], pb: [number, number], rows: number, sign: number): void => {
      const dx = pb[0] - pa[0], dz = pb[1] - pa[1], L = Math.hypot(dx, dz);
      let nu = dz / L, nv = -dx / L;
      const mu = (pa[0] + pb[0]) / 2, mv = (pa[1] + pb[1]) / 2;
      if ((nu * (mu - cu) + nv * (mv - cv)) * sign < 0) { nu = -nu; nv = -nv; }
      const hh = Math.min(hi, hj) - y, rh = (hh - 0.02) / rows, per = o.per ?? 1;
      for (let r = 0; r < rows; r++) {
        for (let p = 0; p < per; p++) {
          const m = -L / 2 + ((p + 0.5) * L) / per, hw = (L / per) * (o.frac ?? 0.7) * 0.5;
          const e = on ? ((i * 3 + r * 5 + p + k.seed) % 7 === 2 ? 0.13 : o.e ?? 0.206) : 0;
          f.face(g, mu, mv, nu, nv, m - hw, m + hw, y + 0.012 + r * rh + rh * 0.2, y + 0.012 + r * rh + rh * 0.82, gl, e, 0.004);
        }
      }
    };
    if ((o.rows ?? 1) > 0) face(oj, oi, o.rows ?? 1, 1);
    if ((o.inRows ?? o.rows ?? 1) > 0) face(ii, ij, o.inRows ?? o.rows ?? 1, -1);
  }
  if (!full) {
    for (const [i, d] of [[0, 1], [seg, -1]] as const) {
      const oo = pt(ro, i), ii = pt(ri, i), hh = H(i), A = d > 0 ? oo : ii, B = d > 0 ? ii : oo;
      f.quad(s, [A[0], L(i), A[1]], [B[0], L(i), B[1]], [B[0], hh, B[1]], [A[0], hh, A[1]], wall);
      if (rise > 0) {
        const mm = pt(rm, i);
        f.tri(s, [A[0], hh, A[1]], [B[0], hh, B[1]], [mm[0], hh + rise, mm[1]], wall);
      }
    }
  }
}

/** Square tower shaft with string courses and slit windows. Returns its top. */
export function tow(k: K, u: number, v: number, hw: number, y0: number, y1: number, wallC: RGB, trimC: RGB, o: { hd?: number; slits?: number; bands?: number } = {}): number {
  const { f, s, g, on, wc } = k;
  const wall = wc(wallC), trim = wc(trimC), hd = o.hd ?? hw;
  f.rbox(s, u - hw, v - hd, u + hw, v + hd, y0, y1 - y0, wall, { top: trim });
  const nb = o.bands ?? 2;
  for (let i = 1; i <= nb; i++) {
    const y = y0 + ((y1 - y0) * i) / nb - (i === nb ? 0.014 : 0.006);
    const p = i === nb ? 0.012 : 0.006;
    f.rbox(s, u - hw - p, v - hd - p, u + hw + p, v + hd + p, y, i === nb ? 0.018 : 0.01, trim);
  }
  const sl = o.slits ?? Math.max(1, Math.round((y1 - y0) / 0.14));
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  if (sl > 0) detail(f, () => {
    for (let i = 0; i < sl; i++) {
      const y = y0 + ((y1 - y0) * (i + 0.36)) / sl;
      for (const [nu, nv] of SIDES) f.face(g, u + nu * hw, v + nv * hd, nu, nv, -hw * 0.22, hw * 0.22, y, y + Math.min(0.05, ((y1 - y0) / sl) * 0.4), gl, on ? 0.2 : 0, 0.004);
    }
  });
  return y1 + 0.004;
}
/** Clock on the two street-visible faces of a square tower. */
export function clocks(k: K, u: number, v: number, hw: number, y: number, r: number, hd = hw): void {
  clockFace(k.f, u, v + hd, 0, 1, y, r, k.on);
  clockFace(k.f, u + hw, v, 1, 0, y, r, k.on);
}
/** Open belfry: four posts, a bell and a cap slab. Returns the slab top. */
export function belfry(k: K, u: number, v: number, hw: number, y: number, h: number, col: RGB): number {
  const { f, s, m, wc } = k;
  const c = wc(col);
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(s, u + a * hw * 0.82, y, v + b * hw * 0.82, hw * 0.34, h, hw * 0.34, c);
  f.cyl(m, u, y + h * 0.3, v, hw * 0.42, h * 0.5, wc(rgb('#a07c3c')), 8, hw * 0.2);
  if (k.on) f.box(k.e, u, y + 0.004, v, hw * 0.6, h * 0.2, hw * 0.6, C.glow, { e: 2.7 });
  f.box(s, u, y + h, v, hw * 2.3, 0.014, hw * 2.3, shade(c, 1.04));
  return y + h + 0.014;
}
/** Pyramid cap. */
export function pyr(k: K, u: number, y: number, v: number, hw: number, h: number, col: RGB, fin = true): void {
  k.f.hip(k.s, u, y, v, hw * 2, hw * 2, h, k.wc(col));
  if (fin) k.f.cyl(k.m, u, y + h - 0.006, v, 0.004, 0.045, P.gold, 4, 0.001);
}
/** Doorway (round-headed if arch) with a surround, warm fanlight and a step, on any wall plane. */
export function door(k: K, u: number, v: number, hw: number, h: number, trim: RGB, o: { arch?: boolean; nu?: number; nv?: number; y?: number; col?: RGB; step?: boolean } = {}): void {
  const { f, s, e, on, wc } = k;
  const nu = o.nu ?? 0, nv = o.nv ?? (nu ? 0 : 1), y = o.y ?? k.py;
  const t = wc(trim), d = wc(o.col ?? C.door);
  if (o.arch) {
    archFace(f, s, u, v, nu, nv, 0, hw + 0.012, y, y + h + 0.012, t, 0, 0.0145);
    archFace(f, s, u, v, nu, nv, 0, hw, y, y + h, d, 0, 0.0165);
  } else {
    f.face(s, u, v, nu, nv, -hw - 0.01, hw + 0.01, y, y + h + 0.012, t, 0, 0.0145);
    f.face(s, u, v, nu, nv, -hw, hw, y, y + h, d, 0, 0.0165);
  }
  if (on) f.face(e, u, v, nu, nv, -hw * 0.66, hw * 0.66, y + h * 0.5, y + h * 0.78, C.glow, 2.7, 0.0185);
  if (o.step !== false) f.box(s, u + nu * 0.03, y, v + nv * 0.03, nu ? 0.06 : hw * 2 + 0.05, 0.009, nu ? hw * 2 + 0.05 : 0.06, t);
  doorTrim(f, u, v, nu, nv, hw, y, y + h, 0.0165, { trim: t, jambs: false, step: false, leaf: d, hood: o.arch ? undefined : shade(t, 0.8) });
}
/** Free-standing colonnade with an entablature in front of a +v wall. Returns the entablature top. */
export function cols(k: K, u0: number, u1: number, v: number, depth: number, h: number, n: number, col: RGB, y = k.py): number {
  const { f, s, wc } = k;
  const c = wc(col), r = Math.min(k.t(0.018), ((u1 - u0) / n) * 0.2), vo = v + depth;
  f.rbox(s, u0 - 0.02, v + 0.004, u1 + 0.02, vo + 0.03, y, 0.01, shade(c, 0.88));
  f.rbox(s, u0 - 0.01, v + 0.004, u1 + 0.01, vo + 0.014, y + 0.01, 0.01, shade(c, 0.95));
  for (let i = 0; i < n; i++) {
    const u = u0 + r * 1.4 + ((u1 - u0 - r * 2.8) * i) / (n - 1);
    f.cyl(s, u, y + 0.02, vo - r, r, h - 0.004, c, 8, r * 0.88);
    f.box(s, u, y + 0.012 + h, vo - r, r * 2.6, 0.008, r * 2.6, shade(c, 1.05));
  }
  f.rbox(s, u0 - 0.008, v + 0.004, u1 + 0.008, vo + 0.01, y + 0.02 + h, 0.034, shade(c, 1.02));
  return y + 0.054 + h;
}
/** Pediment on a colonnade. */
export function pedi(k: K, u0: number, u1: number, v: number, depth: number, y: number, h: number, col: RGB, roofC: RGB): number {
  const { f, s, wc } = k;
  const um = (u0 + u1) / 2, vo = v + depth;
  f.gable(s, um, y, v + depth / 2 + 0.004, u1 - u0 + 0.02, depth + 0.015, h, wc(roofC), false, 0.006);
  f.tri(s, [u0 - 0.006, y, vo + 0.019], [u1 + 0.006, y, vo + 0.019], [um, y + h, vo + 0.019], shade(wc(col), 0.96));
  return y + h;
}
/** Arcade of round arches on piers in front of a +v wall, with a pent roof slab. Returns the slab top. */
export function arcade(k: K, u0: number, u1: number, v: number, depth: number, h: number, col: RGB, roofC: RGB, pitch = 0.1, y = k.py): number {
  const { f, s, wc } = k;
  const c = wc(col), n = Math.max(2, Math.round((u1 - u0) / pitch)), w = (u1 - u0) / n, vo = v + depth;
  for (let i = 0; i <= n; i++) f.box(s, u0 + 0.009 + ((u1 - u0 - 0.018) * i) / n, y, vo - 0.009, 0.018, h, 0.018, c);
  const dark = shade(c, 0.4);
  for (let i = 0; i < n; i++) archFace(f, s, u0 + (i + 0.5) * w, vo - 0.018, 0, 1, 0, w * 0.4, y, y + h * 0.92, dark, 0, 0.004);
  f.rbox(s, u0, vo - 0.018, u1, vo, y + h, 0.02, c);
  wave(k, [u0 - 0.006, v + 0.003, u1 + 0.006, vo + 0.012], y + h + 0.02, (t) => 0.034 - 0.028 * t, 1, wc(roofC), wc(roofC), { alongV: true });
  return y + h + 0.05;
}
/** Lamp-lit sign plate on a +v wall. */
export function sign(k: K, u: number, v: number, w: number, y: number, h: number, board: RGB, ink: RGB = C.glow): void {
  const { f, s, e, on, wc } = k;
  f.rbox(s, u - w / 2, v + 0.006, u + w / 2, v + 0.024, y, h, wc(board));
  if (on) f.face(e, u, v + 0.024, 0, 1, -w * 0.42, w * 0.42, y + h * 0.3, y + h * 0.7, ink, 2.7, 0.003);
  else f.face(s, u, v + 0.024, 0, 1, -w * 0.42, w * 0.42, y + h * 0.3, y + h * 0.7, wc(shade(ink, 0.6)), 0, 0.003);
}
/** Open-book sign: two cream pages on a coloured board, the mark the libraries here share. `v` is the wall it hangs on. */
function bookSign(k: K, u: number, v: number, y: number, w: number, board: RGB): void {
  const { f, s, e, on, wc } = k, h = w * 0.66, b = wc(board), z = v + 0.022;
  f.rbox(s, u - w / 2, v + 0.002, u + w / 2, v + 0.018, y, h, b);
  const page = on ? rgb('#fff0cc') : wc(rgb('#f6f0de'));
  for (const a of [-1, 1]) {
    const p: V3[] = [[u + a * w * 0.42, y + h * 0.24, z], [u + a * w * 0.018, y + h * 0.1, z], [u + a * w * 0.018, y + h * 0.76, z], [u + a * w * 0.42, y + h * 0.9, z]];
    if (a < 0) f.quad(on ? e : s, p[0], p[1], p[2], p[3], page, on ? 2.5 : 0); else f.quad(on ? e : s, p[1], p[0], p[3], p[2], page, on ? 2.5 : 0);
    detail(f, () => {
      for (const q of [0.3, 0.48, 0.66]) {
        const L: V3[] = [[u + a * w * 0.36, y + h * (q + 0.06), z + 0.003], [u + a * w * 0.07, y + h * (q - 0.04), z + 0.003], [u + a * w * 0.07, y + h * (q + 0.02), z + 0.003], [u + a * w * 0.36, y + h * (q + 0.12), z + 0.003]];
        if (a < 0) f.quad(s, L[0], L[1], L[2], L[3], b); else f.quad(s, L[1], L[0], L[3], L[2], b);
      }
    });
  }
}
/** Yellow school bus, long side to the street. */
function schoolBus(k: K, u: number, v: number, y: number): void {
  if (k.boarded) return;
  const { f, s, g, wc } = k, q = k.by(0.8, 1, 1.15), yel = wc(rgb('#f2b52a'));
  f.box(s, u, y + 0.01, v, 0.17 * q, 0.05 * q, 0.05 * q, yel, { top: wc(rgb('#f7dc8a')) });
  f.box(s, u + 0.1 * q, y + 0.01, v, 0.032 * q, 0.028 * q, 0.046 * q, yel);
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(g, u - 0.07 * q + i * 0.026 * q, y + 0.036 * q, v, 0.02 * q, 0.015 * q, 0.052 * q, dayGlassTint(C.glass, COOL_LIT, false, 0.14));
    f.box(s, u, y + 0.022 * q, v, 0.172 * q, 0.004, 0.0515 * q, C.iron);
    for (const a of [-0.055, 0.085]) f.box(s, u + a * q, y, v, 0.024 * q, 0.018, 0.052 * q, C.iron);
  });
}

// ---- grounds ---------------------------------------------------------------

/** Lawn in lot units. Its top is k.py + 0.008. */
export function grass(k: K, q: Rect, col: RGB = C.lawn): void {
  const [a, b, c, d] = [k.X(q[0]), k.Y(q[1]), k.X(q[2]), k.Y(q[3])];
  if (c - a > 0.03 && d - b > 0.03) lawn(k.f, a - 0.004, b - 0.004, c + 0.004, d + 0.004, k.wc(col), k.py);
}
/** Path or terrace over paving and lawn. */
export function path(k: K, q: Rect, col: RGB = C.sand, lift = 0.0112): void {
  k.f.rbox(k.s, k.X(q[0]) - 0.0065, k.Y(q[1]) - 0.0065, k.X(q[2]) + 0.0065, k.Y(q[3]) + 0.0065, k.py, lift, k.wc(col));
}
/** Trees in lot units: [x, y, size]. Conifers when `con`. */
export function trees(k: K, list: ReadonlyArray<readonly [number, number, number]>, con = false): void {
  if (k.boarded) return;
  list.forEach(([x, y, s], i) => {
    const r = k.t(s) * 0.135 + 0.025, mu = k.hu - r, mv = k.hv - r;
    k.f.tree(Math.max(-mu, Math.min(mu, k.X(x))), Math.max(-mv, Math.min(mv, k.Y(y))), k.t(s), k.r(i + 1), con, k.py);
  });
}
/** Clipped hedge in lot units. */
export function hedge(k: K, q: Rect, h = 0.028): void {
  k.f.rbox(k.s, k.X(q[0]), k.Y(q[1]), k.X(q[2]), k.Y(q[3]), k.py, h, k.wc(rgb('#4a7f38')), { top: k.wc(rgb('#5f9845')) });
}
/** Oval / round-cornered flat patch. */
export function oval(k: K, u: number, v: number, ru: number, rv: number, y: number, col: RGB, seg = 24, pow = 0.62): void {
  const p = (i: number): V3 => {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    return [u + Math.sign(c) * Math.pow(Math.abs(c), pow) * ru, y, v + Math.sign(s) * Math.pow(Math.abs(s), pow) * rv];
  };
  for (let i = 0; i < seg; i++) k.f.tri(k.s, [u, y, v], p(i + 1), p(i), k.wc(col));
}
/** Running track round a striped pitch with goals. */
export function track(k: K, u: number, v: number, ru: number, rv: number, y: number): void {
  const { f, s, m } = k;
  oval(k, u, v, ru, rv, y + 0.003, C.clay);
  detail(f, () => oval(k, u, v, ru * 0.93, rv * 0.88, y + 0.005, C.chalk));
  oval(k, u, v, ru * 0.925, rv * 0.87, y + 0.007, C.clay);
  oval(k, u, v, ru * 0.84, rv * 0.74, y + 0.009, rgb('#5f9a45'));
  const pu = ru * 0.66, pv = rv * 0.56, yl = y + 0.0125;
  for (let i = 0; i < 6; i += 2) f.flat(s, u - pu + (pu * 2 * i) / 6, v - pv, u - pu + (pu * 2 * (i + 1)) / 6, v + pv, y + 0.0108, k.wc(rgb('#76b258')));
  detail(f, () => {
    const w = 0.004;
    for (const a of [-1, 1]) {
      f.flat(s, u - pu, v + a * pv - w / 2, u + pu, v + a * pv + w / 2, yl, C.chalk);
      f.flat(s, u + a * pu - w / 2, v - pv + w, u + a * pu + w / 2, v + pv - w, yl, C.chalk);
      f.box(m, u + a * pu, yl, v, 0.005, 0.03, pv * 0.4, P.white);
    }
    f.flat(s, u - w / 2, v - pv + w, u + w / 2, v + pv - w, yl, C.chalk);
  });
}
/** Parking strip along u with stall lines and cars. */
export function parking(k: K, u0: number, u1: number, v: number, y = k.py, seed = 0): void {
  const { f, s, wc } = k;
  if (u1 - u0 < 0.12) return;
  f.flat(s, u0, v - 0.052, u1, v + 0.052, y + 0.003, wc(P.asphalt));
  const n = Math.max(2, Math.floor((u1 - u0) / 0.066)), w = (u1 - u0) / n;
  detail(f, () => {
    for (let i = 1; i < n; i++) f.flat(s, u0 + i * w - 0.0025, v - 0.046, u0 + i * w + 0.0025, v + 0.046, y + 0.0055, C.chalk);
  });
  if (!k.boarded) for (let i = 0; i < n; i++) if ((i * 7 + seed + k.seed) % 3 !== 0) car(f, u0 + (i + 0.5) * w, v, false, P.cars[(i * 3 + seed) % P.cars.length], y + 0.004);
}
/** Water in a stone-rimmed basin (lot units). */
export function basin(k: K, q: Rect, rim: RGB = C.stone, h = 0.014): void {
  const { f, s, g, wc } = k;
  const [a, b, c, d] = [k.X(q[0]), k.Y(q[1]), k.X(q[2]), k.Y(q[3])];
  f.rbox(s, a, b, c, d, k.py, h, wc(rim));
  f.flat(g, a + 0.014, b + 0.014, c - 0.014, d - 0.014, k.py + h + 0.003, P.water);
}
/** Playground: slide, swings and a climbing dome. */
export function playground(k: K, u: number, v: number, y: number): void {
  const { f, s, m, wc } = k;
  oval(k, u, v, 0.14, 0.09, y + 0.003, rgb('#d99a4e'), 14, 0.8);
  if (k.boarded) return;
  detail(f, () => {
    f.box(s, u - 0.07, y + 0.004, v, 0.03, 0.05, 0.03, wc(rgb('#d8432f')), { top: rgb('#f0c23c') });
    f.quad(s, [u - 0.055, y + 0.05, v + 0.011], [u - 0.004, y + 0.007, v + 0.011], [u - 0.004, y + 0.007, v - 0.011], [u - 0.055, y + 0.05, v - 0.011], rgb('#f0c23c'));
    f.gable(s, u - 0.07, y + 0.07, v, 0.034, 0.034, 0.022, rgb('#2f7fc4'), true, 0.004);
    for (const a of [-1, 1]) f.box(m, u + 0.055 + a * 0.034, y + 0.004, v + 0.03, 0.005, 0.056, 0.005, P.steel);
    f.box(m, u + 0.055, y + 0.06, v + 0.03, 0.074, 0.005, 0.005, P.steel);
    for (const a of [-0.016, 0.016]) f.box(s, u + 0.055 + a, y + 0.018, v + 0.03, 0.014, 0.004, 0.009, rgb('#2f7fc4'));
    f.dome(m, u + 0.05, y + 0.004, v - 0.035, 0.028, rgb('#3f9b5c'), 7, 2, 0.9);
  });
}
/** Low rail fence round three sides / front with a gate gap (local coords). */
export function rail(k: K, u0: number, u1: number, v: number, y: number, h: number, col: RGB, gap = 0): void {
  const { f, s } = k;
  const c = k.wc(col);
  detail(f, () => {
    for (const [a, b] of gap ? [[u0, -gap], [gap, u1]] : [[u0, u1]]) {
      if (b - a < 0.04) continue;
      f.rbox(s, a, v - 0.003, b, v + 0.003, y + h * 0.8, 0.006, c);
      f.rbox(s, a, v - 0.003, b, v + 0.003, y + h * 0.36, 0.005, c);
      const n = Math.max(2, Math.round((b - a) / 0.05));
      for (let i = 0; i <= n; i++) f.box(s, a + ((b - a) * i) / n, y, v, 0.006, h, 0.006, c);
    }
  });
}
/** Street edge: flag, two lamps, bench and bicycles. */
export function streetEdge(k: K, o: { flag?: number; lamps?: number; bench?: number; bikes?: number; v?: number } = {}): void {
  if (k.boarded) return;
  const v = o.v ?? k.hv - 0.05;
  const L = o.lamps ?? 0.5;
  for (const a of [-1, 1]) lampPost(k.f, k.X(a * L), v, k.py, 0.092, k.on);
  if (o.flag !== undefined) flagPole(k.f, k.X(o.flag), v - 0.02, k.py, k.t(0.2), k.lot.civCol);
  if (o.bench !== undefined) bench(k.f, k.X(o.bench), v, true, k.py);
  if (o.bikes !== undefined) bikeRack(k, k.X(o.bikes), v, k.py);
}
/** Strut between two local points. */
export function bar(k: K, a: V3, b: V3, r: number, col: RGB, metal = true): void {
  emitStrut(k.f, metal ? k.m : k.s, a, b, r, k.wc(col));
}
/** Catalogue entry. */
export function entry(structure: CivicStyleEntry['structure'], id: string, label: string, style: string, build: (lot: Lot) => void, minEra: number): CivicStyleEntry {
  return { id, label, style, fn: build, structure, minEra };
}

// ============================================================================
// LIBRARIES
// ============================================================================

/** Low reading halls at the foot of a tall, nearly windowless book tower with a glazed belvedere (after the interwar university book towers of the Low Countries). */
function libBookTower(lot: Lot): void {
  const k = setOut(lot, 0, rgb('#bdb49f'), C.stone);
  const { f, s, X, Y, py, on } = k;
  const wall = rgb('#cbb98f'), trim = rgb('#eadfc4');
  grass(k, [-1, 0.62, -0.2, 0.96]); grass(k, [0.2, 0.62, 1, 0.96]);
  const hall = blk(k, [-1, -0.2, 1, 0.5], 1, wall, trim, { blind: [0], floorH: 0.15 });
  talls(k, hall, [0], py + 0.035, hall.top - 0.06, k.by(0.075, 0.09, 0.12), { warm: true });
  flt(k, hall, rgb('#8c8579'));
  const back = blk(k, [-1, -1, 0.1, -0.22], 2, wall, trim);
  flt(k, back, rgb('#8c8579'));
  plant(k, back, back.top + 0.004, -0.3);
  const tu = X(0.55), tv = Y(-0.58), hw = k.by(0.12, 0.2, 0.27), th = k.by(0.92, 1.15, 1.35);
  f.rbox(s, tu - hw, tv - hw, tu + hw, tv + hw, py, th, k.wc(wall), { top: k.wc(trim) });
  // vertical book-stack slots
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14), nS = k.by(4, 5, 6);
  for (const [nu, nv] of SIDES) for (let i = 0; i < nS; i++) {
    const m = -hw + ((i + 0.5) * 2 * hw) / nS;
    const rows = 6;
    for (let r = 0; r < rows; r++) f.face(k.g, tu + nu * hw, tv + nv * hw, nu, nv, m - hw * 0.055, m + hw * 0.055, py + 0.22 + ((th - 0.28) * r) / rows, py + 0.21 + ((th - 0.28) * (r + 0.86)) / rows, gl, on ? 0.2 : 0, 0.004);
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(s, tu + a * hw * 0.96, py, tv + b * hw * 0.96, hw * 0.22, th + 0.03, hw * 0.22, k.wc(trim));
  const bv = gbox(k, [tu - hw * 0.76, tv - hw * 0.76, tu + hw * 0.76, tv + hw * 0.76], py + th, 0.1, 1, trim, { lot: false, warm: true, e: 0.22 });
  f.rbox(s, bv.u0 - 0.02, bv.v0 - 0.02, bv.u1 + 0.02, bv.v1 + 0.02, bv.top, 0.016, k.wc(trim));
  f.cyl(k.m, tu, bv.top + 0.016, tv, 0.006, 0.11, P.steel, 5, 0.002);
  door(k, 0, hall.v1, 0.045, 0.095, trim);
  bookSign(k, 0, hall.v1 + 0.004, py + 0.118, k.t(0.19), rgb('#b23a34'));
  // the street face of the tower is a shelf: tall coloured book spines between the window slots, with pale title bands
  ['#b23a34', '#2f7f86', '#e0a83a', '#4f6fa8', '#6f8f4a'].slice(0, nS - 1).forEach((c, i) => {
    const u = tu - hw + ((i + 1) * 2 * hw) / nS, w = hw * (0.1 + (i % 2) * 0.015), h = (th - 0.3) * [0.9, 0.78, 0.96, 0.84, 0.9][i], y = py + 0.2;
    f.rbox(s, u - w, tv + hw - 0.002, u + w, tv + hw + 0.012, y, h, k.wc(rgb(c)));
    for (const q of [0.12, 0.8]) f.rbox(s, u - w - 0.001, tv + hw + 0.002, u + w + 0.001, tv + hw + 0.0145, y + h * q, h * 0.045, k.wc(C.cream));
  });
  streetEdge(k, { flag: -0.12, lamps: 0.16, bikes: 0.62, bench: -0.6 });
  trees(k, [[-0.8, 0.78, 0.6], [0.82, 0.8, 0.55]]);
}

/** Hexagonal story huts on stilts among real trees, joined by plank bridges, with a slide down to the lawn. */
function libTreehouse(lot: Lot): void {
  const k = setOut(lot, 1, rgb('#b79a6c'), rgb('#8a6d49'));
  const { f, s, m, X, Y, py, on, wc } = k;
  grass(k, [-1, -1, 1, 0.97], rgb('#69a04a'));
  const gy = py + 0.008;
  const cols6 = [rgb('#c8583c'), rgb('#e0a33a'), rgb('#3f8f8a'), rgb('#7a5aa0')];
  const R = k.by(0.13, 0.24, 0.35);
  const huts: Array<[number, number, number, number]> = [[-0.5, 0.12, 0.2, 1], [0.5, 0.3, 0.14, 0.85], [0.42, -0.52, 0.28, 1.1], [-0.42, -0.6, 0.12, 0.8]];
  const wood = wc(rgb('#a8713f')), pale = wc(rgb('#e8d3a4'));
  huts.forEach(([x, y, lift, sc], i) => {
    const u = X(x), v = Y(y), r = R * sc, h = 0.13;
    for (let a = 0; a < 6; a++) {
      const an = (a / 6) * Math.PI * 2;
      f.cyl(s, u + Math.cos(an) * r * 0.82, gy, v + Math.sin(an) * r * 0.82, 0.009, lift, wood, 5);
    }
    f.cyl(s, u, gy + lift, v, r * 1.18, 0.014, pale, 6);
    drum(k, u, v, r, gy + lift + 0.014, h, rgb('#b67c48'), rgb('#e8d3a4'), { seg: 6, rows: 1, warm: true, frac: 0.55, band: false, e: 0.3 });
    f.cyl(s, u, gy + lift + 0.014 + h, v, r * 1.24, r * 0.95 + 0.04, wc(cols6[i]), 6, 0);
    f.cyl(m, u, gy + lift + h + r * 0.95 + 0.04, v, 0.004, 0.05, P.gold, 4, 0.001);
  });
  // plank bridges with rope rails
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
    const A = huts[a], B = huts[b];
    const p: V3 = [X(A[0]), gy + A[2] + 0.008, Y(A[1])], q: V3 = [X(B[0]), gy + B[2] + 0.008, Y(B[1])];
    bar(k, p, q, 0.016, rgb('#c79a62'), false);
    detail(f, () => {
      for (const d of [-0.016, 0.016]) bar(k, [p[0] + d, p[1] + 0.034, p[2] + d], [q[0] + d, q[1] + 0.034, q[2] + d], 0.0028, rgb('#e9dcbc'), false);
    });
  }
  // spiral slide substitute: a straight chute, the reading ring and book boxes
  const su = X(-0.52), sv = Y(0.12) + R * 1.1;
  f.quad(s, [su - 0.02, gy + 0.21, sv], [su - 0.02, gy + 0.004, sv + 0.2], [su + 0.02, gy + 0.004, sv + 0.2], [su + 0.02, gy + 0.21, sv], rgb('#f0c23c'));
  oval(k, X(0), Y(0.02), k.t(0.08), k.t(0.08), gy + 0.003, rgb('#d8b67c'), 14, 1);
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.cyl(s, X(0) + Math.cos(i) * k.t(0.06), gy + 0.004, Y(0.02) + Math.sin(i) * k.t(0.06), 0.012, 0.018, cols6[i % 4], 7);
  });
  if (on) f.box(k.e, X(0), gy + 0.004, Y(0.02), 0.026, 0.03, 0.026, C.glow, { e: 2.7 });
  path(k, [-0.1, 0.1, 0.1, 0.97], rgb('#d2b27c'));
  sign(k, X(0.3), Y(0.9), 0.2, py + 0.05, 0.04, rgb('#3f8f8a'));
  for (const a of [-1, 1]) f.box(s, X(0.3) + a * 0.08, py, Y(0.9) + 0.012, 0.01, 0.06, 0.01, wood);
  trees(k, [[-0.86, 0.72, 0.8], [0.9, 0.8, 0.7], [0.88, -0.1, 0.95], [-0.9, -0.3, 1], [0, -0.9, 0.95], [-0.05, -0.36, 0.8], [0.9, -0.92, 0.85], [-0.92, -0.92, 0.7]]);
  streetEdge(k, { lamps: 0.2 });
}

/** Village reading room: a thatched cross-plan cottage with deep eyebrow eaves, bay windows and a cottage garden (English village tradition). */
function libThatched(lot: Lot): void {
  const k = setOut(lot, 2, rgb('#c2ab7c'), rgb('#93805a'));
  const { f, s, X, Y, py, on, wc } = k;
  const wall = rgb('#e2d3ae'), trim = rgb('#7a5637'), thatch = rgb('#b08b4c');
  grass(k, [-1, -1, 1, 0.92]);
  const main = blk(k, [-0.9, -0.62, 0.9, 0.12], 1, wall, trim, { cornice: false, floorH: 0.13, winH: 0.055 });
  const h1 = k.by(0.17, 0.26, 0.32);
  const th = (b: Bx, h: number, ridgeU: boolean): void => {
    const ov = 0.034;
    pitchedRoof(f, b.u0, b.v0, b.u1, b.v1, b.top - 0.012, h, wc(thatch), { kind: 'hip', ridgeU, overhang: ov, thickness: 0.036, trim: wc(rgb('#94723a')), ridgeCap: false });
  };
  th(main, h1, true);
  const wing = blk(k, [-0.3, 0.13, 0.3, 0.52], 1, wall, trim, { cornice: false, floorH: 0.135, blind: [0, 2] });
  gab(k, wing, h1 * 0.86, thatch, { ridgeU: false, ov: 0.03 });
  // block-cut ridge rolls
  f.rbox(s, X(-0.52), main.vm - 0.016, X(0.52), main.vm + 0.016, main.top + h1 + 0.012, 0.022, wc(rgb('#caa765')));
  door(k, 0, wing.v1, 0.034, 0.088, trim, { arch: true, col: rgb('#3f6a4c') });
  for (const a of [-1, 1]) {
    // canted bay windows either side of the porch
    const bu = X(a * 0.6);
    const y1 = drum(k, bu, main.v1, k.t(0.062), py, 0.105, wall, trim, { seg: 8, rows: 1, frac: 0.74, warm: true, e: 0.32 });
    f.cyl(s, bu, y1, main.v1, k.t(0.075), 0.045, wc(thatch), 8, 0.006);
  }
  roofChimney(k, X(-0.62), main.vm, main.top + h1 * 0.6, 0.044, h1 * 0.4 + 0.09, wc(C.brick), wc(C.cream));
  path(k, [-0.09, 0.5, 0.09, 0.95], C.sand);
  // cottage beds and a low stone wall with a gate
  const bloom = [rgb('#c85a74'), rgb('#e3b23e'), rgb('#8a6ac0'), rgb('#dd7a45')];
  for (let i = 0; i < 6; i++) {
    const x = i < 3 ? -0.82 + i * 0.24 : 0.34 + (i - 3) * 0.24;
    f.rbox(s, X(x), Y(0.6), X(x + 0.18), Y(0.74), py + 0.004, 0.02, wc(rgb('#5b8f3f')), { top: wc(bloom[i % 4]) });
  }
  for (const [a, b] of [[-1, -0.13], [0.13, 1]]) f.rbox(s, X(a), Y(0.94), X(b), Y(0.94) + 0.022, py, 0.036, wc(rgb('#b3a588')));
  detail(f, () => {
    f.box(s, X(0.3), py + 0.008, Y(0.84), 0.05, 0.05, 0.02, wc(trim), { top: wc(thatch) });
    bench(f, X(-0.45), Y(0.85), true, py + 0.008);
  });
  if (on) for (const a of [-1, 1]) f.box(k.e, a * 0.07, py + 0.075, wing.v1 + 0.02, 0.014, 0.02, 0.014, C.glow, { e: 2.7 });
  trees(k, [[-0.88, -0.86, 0.9], [0.86, -0.84, 1], [0.9, 0.42, 0.6]]);
  streetEdge(k, { lamps: 0.2 });
}

/** Monastic library: an upper scriptorium with tall windows over a cloister walk, round a garth with a well (Romanesque abbey plan). */
function libScriptorium(lot: Lot): void {
  const k = setOut(lot, 3, rgb('#bba986'), rgb('#8d7d60'));
  const { f, s, X, Y, py, on, wc } = k;
  const wall = rgb('#c2aa7c'), trim = rgb('#e5d8b6'), tile = rgb('#a4553c');
  const H = 0.115;
  const script = blk(k, [-1, -1, 1, -0.42], 2, wall, trim, { blind: [0, 2, 3, 1], cornice: false, floorH: 0.14 });
  talls(k, script, [0, 1, 2, 3], script.y + 0.155, script.top - 0.02, k.by(0.085, 0.11, 0.15), { arch: true, warm: true, frac: 0.42 });
  const rt = gab(k, script, k.by(0.13, 0.2, 0.26), tile);
  // three single-storey ranges with lean-to roofs falling into the garth
  const w = blk(k, [-1, -0.41, -0.6, 0.86], 1, wall, trim, { cornice: false });
  const e = blk(k, [0.6, -0.41, 1, 0.86], 1, wall, trim, { cornice: false });
  gab(k, w, 0.09, tile, { ridgeU: false }); gab(k, e, 0.09, tile, { ridgeU: false });
  arcade(k, X(-0.58), X(0.58), script.v1, k.by(0.06, 0.09, 0.12), H, trim, tile, k.by(0.085, 0.11, 0.14));
  const gate = blk(k, [-0.58, 0.62, 0.58, 0.86], 1, wall, trim, { cornice: false, blind: [0], floorH: 0.095 });
  gab(k, gate, 0.06, tile);
  door(k, 0, gate.v1, 0.042, 0.08, trim, { arch: true });
  // round stair turret at the scriptorium corner
  const tu = X(0.6), tv = script.v1 + 0.01, tr = k.t(0.062);
  f.cyl(s, tu, py, tv, tr, rt - py, wc(wall), 12);
  f.cyl(s, tu, rt, tv, tr * 1.2, tr * 2.1, wc(tile), 12, 0);
  f.cyl(k.m, tu, rt + tr * 2.1 - 0.01, tv, 0.004, 0.05, P.gold, 4, 0.001);
  // garth: four beds, a well under a timber frame
  const gv0 = -0.12, gv1 = 0.58;
  for (const [a, b] of [[-0.54, -0.07], [0.07, 0.54]]) for (const [c, d] of [[gv0, 0.17], [0.29, gv1]]) grass(k, [a, c, b, d]);
  const wv = Y(0.23);
  f.cyl(s, 0, py, wv, 0.036, 0.034, wc(trim), 10);
  f.cyl(k.g, 0, py + 0.034, wv, 0.027, 0.002, P.water, 10);
  for (const a of [-1, 1]) f.box(s, a * 0.034, py, wv, 0.009, 0.1, 0.009, wc(C.timber));
  f.gable(s, 0, py + 0.1, wv, 0.09, 0.06, 0.034, wc(tile), true, 0.006);
  detail(f, () => {
    for (const a of [-1, 1]) for (let i = 0; i < 3; i++) f.rbox(s, X(a * 0.3) - 0.05, Y(0.36) + i * 0.022, X(a * 0.3) + 0.05, Y(0.36) + i * 0.022 + 0.011, py + 0.008, 0.012, wc(i % 2 ? rgb('#8aa84e') : rgb('#7a66a4')));
  });
  bookSign(k, 0, gate.v1 + 0.016, py + 0.098, k.t(0.17), rgb('#8a3a32'));
  if (on) for (const a of [-1, 1]) f.box(k.e, a * 0.07, py + 0.08, gate.v1 + 0.022, 0.014, 0.02, 0.014, C.glow, { e: 2.7 });
  if (k.n > 1) trees(k, [[-0.4, 0.02, 0.45], [0.4, 0.02, 0.45]]);
  streetEdge(k, { lamps: 0.7 });
}

/** Renaissance palazzo library: a double loggia of arches, a balustrade with obelisks and a low hipped roof (after the 16th-century Venetian civic libraries). */
function libPalazzo(lot: Lot): void {
  const k = setOut(lot, 4, rgb('#cfc0a0'), rgb('#a08f70'));
  const { f, s, X, Y, py, on, wc } = k;
  const wall = rgb('#dcc79c'), trim = rgb('#f0e6cd');
  const body = blk(k, [-0.96, -0.9, 0.96, 0.46], 2, wall, trim, { blind: [0, 1, 3], floorH: 0.175, cornice: false });
  const p = k.by(0.095, 0.12, 0.17), fy = [py, py + 0.178];
  talls(k, body, [0, 1, 3], fy[0] + 0.012, fy[0] + 0.135, p, { arch: true, warm: true, frac: 0.62, e: 0.22 });
  talls(k, body, [0, 1, 3], fy[1] + 0.03, fy[1] + 0.145, p, { arch: true, warm: true, frac: 0.52, e: 0.22 });
  // engaged half columns between the bays and a deep frieze per storey
  const n = Math.max(1, Math.round((body.w - 0.03) / p)), cw = (body.w - 0.03) / n;
  for (let i = 0; i <= n; i++) {
    const u = body.u0 + 0.015 + i * cw;
    for (const y of fy) f.cyl(s, u, y, body.v1 + 0.012, 0.0095, 0.158, wc(trim), 6);
  }
  for (const y of [fy[0] + 0.158, fy[1] + 0.16]) f.rbox(s, body.u0 - 0.024, body.v0 - 0.024, body.u1 + 0.024, body.v1 + 0.03, y, 0.024, wc(trim));
  const ry = fy[1] + 0.184;
  f.rbox(s, body.u0 - 0.004, body.v0 - 0.004, body.u1 + 0.004, body.v1 + 0.004, body.top, Math.max(0.006, ry - body.top), wc(wall));
  parapet(f, body.u0 - 0.02, body.v0 - 0.02, body.u1 + 0.02, body.v1 + 0.026, ry, 0.026, 0.012, wc(trim));
  f.hip(s, body.um, ry + 0.004, body.vm, body.w - 0.06, body.d - 0.06, k.by(0.09, 0.14, 0.18), wc(rgb('#b9683f')));
  const ob = k.by(3, 5, 7);
  for (let i = 0; i < ob; i++) {
    const u = body.u0 + ((body.u1 - body.u0) * i) / (ob - 1);
    f.box(s, u, ry + 0.026, body.v1 + 0.018, 0.018, 0.012, 0.018, wc(trim));
    f.cyl(s, u, ry + 0.038, body.v1 + 0.018, 0.009, 0.055, wc(trim), 4, 0.001);
  }
  door(k, body.um + (n % 2 ? 0 : cw / 2), body.v1 + 0.006, 0.034, 0.12, trim, { arch: true });
  bookSign(k, body.um + (n % 2 ? 0 : cw / 2), body.v1 + 0.022, fy[1] + 0.004, k.t(0.2), rgb('#a23a3a'));
  // piazza: chequered paving, a wellhead and banner masts
  detail(f, () => {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) f.flat(s, X(-0.96 + i * 0.24), Y(0.62 + j * 0.16), X(-0.72 + i * 0.24), Y(0.78 + j * 0.16), py + 0.0025, wc(rgb('#e6dbc0')));
  });
  f.cyl(s, X(0.5), py, Y(0.76), k.t(0.03), 0.034, wc(trim), 8, k.t(0.036));
  for (const x of [-0.8, 0.8]) flagPole(f, X(x), Y(0.86), py, k.t(0.24), x < 0 ? k.lot.civCol : rgb('#b8433a'));
  if (on) for (const a of [-1, 1]) f.box(k.e, X(a * 0.2), py + 0.1, body.v1 + 0.034, 0.014, 0.022, 0.014, C.glow, { e: 2.7 });
  streetEdge(k, { lamps: 0.36, bench: -0.1 });
}

/** Four corner towers folded like open books round a sunken pine garden, on a timber deck. */
function libOpenBooks(lot: Lot): void {
  const k = setOut(lot, 5, rgb('#b88f5f'), rgb('#8a6a46'));
  const { f, s, X, Y, py, on, wc } = k;
  detail(f, () => {
    for (let i = 1; i < 14; i++) f.flat(s, X(-0.99), Y(-1 + i / 7) - 0.003, X(0.99), Y(-1 + i / 7) + 0.003, py + 0.002, wc(rgb('#a37c50')));
  });
  // podium with a reading walk all round and the garden cut in the middle
  const g = 0.42;
  for (const q of [[-0.9, -0.9, 0.9, -g], [-0.9, g, 0.9, 0.74], [-0.9, -g, -g, g], [g, -g, 0.9, g]] as Rect[]) {
    const b = gbox(k, q, py, 0.1, 1, rgb('#c7c2b6'), { warm: true });
    f.rbox(s, b.u0, b.v0, b.u1, b.v1, b.top, 0.012, wc(rgb('#d9d4c8')), { top: wc(rgb('#c39a68')) });
  }
  grass(k, [-g, -g, g, g], rgb('#578c3f'));
  const T = k.by(0.075, 0.12, 0.17), h = k.by(0.5, 0.78, 1.02), base = py + 0.112;
  const tw = (x: number, y: number, dx: number, dy: number, spine: RGB): void => {
    const u = X(x), v = Y(y), L = k.by(0.17, 0.32, 0.46);
    const a: Rect = [Math.min(u, u + dx * L), Math.min(v, v + dy * T), Math.max(u, u + dx * L), Math.max(v, v + dy * T)];
    const c: Rect = [Math.min(u, u + dx * T), Math.min(v + dy * (T + 0.002), v + dy * L), Math.max(u, u + dx * T), Math.max(v + dy * (T + 0.002), v + dy * L)];
    const rows = k.by(5, 7, 9);
    for (const q of [a, c]) {
      const b = gbox(k, q, base, h, rows, rgb('#dcdad2'), { lot: false, warm: true, base: rgb('#6b8ea2'), pitch: k.by(0.06, 0.08, 0.11), e: 0.2 });
      f.rbox(s, b.u0 - 0.004, b.v0 - 0.004, b.u1 + 0.004, b.v1 + 0.004, b.top, 0.018, wc(rgb('#eceae3')), { top: wc(rgb('#a7a49b')) });
    }
    // coloured book spine wrapped round the outer corner, with pale title bands
    const S = T * 0.46, box4 = (o: number, yy: number, hh: number, c: RGB, I = S): void => f.rbox(s, Math.min(u - dx * o, u + dx * I), Math.min(v - dy * o, v + dy * I), Math.max(u - dx * o, u + dx * I), Math.max(v - dy * o, v + dy * I), yy, hh, wc(c));
    box4(0.012, base + 0.001, h + 0.034, spine);
    for (const q of [0.1, 0.76, 0.84]) box4(0.016, base + h * q, h * 0.035, C.cream, S - 0.004);
  };
  tw(-0.86, -0.86, 1, 1, rgb('#e0a83a')); tw(0.86, -0.86, -1, 1, rgb('#3f8f8a')); tw(-0.86, 0.7, 1, -1, rgb('#4f6fa8')); tw(0.86, 0.7, -1, -1, rgb('#c24a3a'));
  // open-book gateway at the head of the steps
  const bw = k.t(0.22), gz = Y(0.7), gy = base + k.by(0.075, 0.085, 0.095);
  bookSign(k, 0, gz, gy, bw, rgb('#c24a3a'));
  for (const a of [-1, 1]) f.box(s, a * bw * 0.44, base, gz + 0.01, 0.014, gy - base + 0.004, 0.014, wc(rgb('#8a6a46')));
  for (let i = 0; i < 3; i++) f.rbox(s, X(-0.4), Y(0.745) + i * 0.026, X(0.4), Y(0.745) + (i + 1) * 0.026 - 0.001, py, 0.056 - i * 0.017, wc(rgb('#c9a172')));
  trees(k, [[-0.2, -0.18, 0.95], [0.2, 0.16, 0.9], [0.18, -0.24, 0.8], [-0.2, 0.2, 0.8]], true);
  streetEdge(k, { lamps: 0.6, flag: 0.75, bikes: -0.72 });
  if (on) f.box(k.e, X(-0.5), py + 0.02, Y(0.78), 0.16, 0.01, 0.01, C.glow, { e: 2.7 });
}

/** One continuous ramp of reading rooms coiling up round a glass well, with a planted walkable roof. */
function libSpiral(lot: Lot): void {
  const k = setOut(lot, 6, rgb('#c3c6c2'), rgb('#94a09c'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const R = Math.min(k.hu, k.hv) - MARGIN - 0.04, ri = R * 0.42, cv = -0.02;
  const white = wc(rgb('#e8e8e2')), turf = wc(rgb('#7fae52'));
  const seg = 40, lo = 0.12, hi = k.by(0.5, 0.74, 0.92);
  const a0 = Math.PI * 0.1;
  const T = (t: number): number => lo + (hi - lo) * t;
  ring(k, 0, cv, ri, R, a0, a0 + Math.PI * 2, seg, py, hi, white, turf, { top: T, rows: 0, inRows: 0 });
  // glazed storeys: panes follow the ramp in steps of one floor
  const gl = dayGlassTint(C.glass, COOL_LIT, on, 0.14);
  for (let i = 0; i < seg; i++) {
    const a = a0 + ((i + 0.5) / seg) * Math.PI * 2, H = T(i / seg), ca = Math.cos(a), sa = Math.sin(a);
    const ap = R * Math.cos(Math.PI / seg), hw = R * Math.sin(Math.PI / seg) * 0.82;
    const n = Math.max(1, Math.floor((H - 0.01) / 0.115)), rh = (H - 0.012) / n;
    for (let r = 0; r < n; r++) f.face(k.g, ca * ap, cv + sa * ap, ca, sa, -hw, hw, py + r * rh + 0.022, py + (r + 1) * rh - 0.012, gl, on ? ((i + r * 3) % 6 === 1 ? 0.13 : 0.2) : 0, 0.004);
  }
  // bright kerbs on both ramp edges, a path and trees on the roof
  for (const [r0, r1] of [[R - 0.014, R + 0.01], [ri - 0.006, ri + 0.014]]) ring(k, 0, cv, r0, r1, a0, a0 + Math.PI * 2, seg, py + lo + 0.0, 0.02, white, white, { rows: 0, inRows: 0, top: (t) => (hi - lo) * t + 0.022, th: 0.034 });
  const pm = (ri + R) / 2;
  for (let i = 1; i < seg - 1; i++) {
    const A = (j: number, r: number): V3 => [Math.cos(a0 + (j / seg) * Math.PI * 2) * r, py + T(j / seg) + 0.004, cv + Math.sin(a0 + (j / seg) * Math.PI * 2) * r];
    f.quad(s, A(i + 1, pm + R * 0.07), A(i, pm + R * 0.07), A(i, pm - R * 0.07), A(i + 1, pm - R * 0.07), wc(rgb('#dcc79a')));
  }
  if (!k.boarded) for (let i = 3; i < seg - 1; i += k.by(8, 5, 4)) {
    const a = a0 + ((i + 0.5) / seg) * Math.PI * 2, r = pm + R * 0.17;
    f.tree(Math.cos(a) * r, cv + Math.sin(a) * r, k.by(0.3, 0.42, 0.55), k.r(i), false, py + T(i / seg));
  }
  // glass well with a shallow dome
  f.cyl(k.g, 0, py + 0.1, cv, ri * 0.9, 0.03, gl, 18, ri * 0.9, undefined, on ? 0.222 : 0);
  f.dome(k.g, 0, py + 0.13, cv, ri * 0.9, gl, 18, 4, 0.5, on ? 0.222 : 0);
  detail(f, () => { for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI; bar(k, [Math.cos(a) * ri * 0.88, py + 0.134, cv + Math.sin(a) * ri * 0.88], [0, py + 0.134 + ri * 0.45, cv], 0.004, rgb('#e8e8e2')); } });
  door(k, 0, cv + R * 0.985, 0.05, 0.085, rgb('#d9a441'), { step: false });
  for (const [x, y] of [[-0.86, 0.86], [0.86, 0.86], [-0.88, -0.88], [0.88, -0.88]]) { hedge(k, [x - 0.12, y - 0.1, x + 0.1, y + 0.1]); trees(k, [[x, y, 0.5]]); }
  f.box(m, X(0.62), py, Y(0.93), 0.06, 0.05, 0.012, wc(rgb('#d9a441')));
  streetEdge(k, { lamps: 0.42, bikes: -0.62 });
}

/** The street front is a shelf of building-high books: coloured spines with gilt bands, in front of plain stacks. */
function libBookshelf(lot: Lot): void {
  const k = setOut(lot, 7, rgb('#bcb7aa'), rgb('#8f8b80'));
  const { f, s, X, Y, py, on, wc } = k;
  const body = blk(k, [-0.96, -0.94, 0.96, 0.3], k.by(3, 3, 4), rgb('#c9beaa'), rgb('#e6dfcd'), { blind: [0], cornice: false });
  const ry = flt(k, body, rgb('#8a857b'), 0.02);
  plant(k, body, ry, 0.45, -0.3);
  const sk = gbox(k, [body.um - body.w * 0.3, body.vm - body.d * 0.14, body.um + body.w * 0.12, body.vm + body.d * 0.14], ry, 0.05, 1, rgb('#e6dfcd'), { lot: false });
  f.rbox(s, sk.u0, sk.v0, sk.u1, sk.v1, sk.top, 0.006, wc(rgb('#8fb0bf')));
  // the shelf: plank, spines of different heights and depths, one leaning book-end
  const cs = ['#b5382e', '#2f5d8c', '#dba637', '#3d7f57', '#6a4a86', '#e3d6b4', '#c96a2e', '#2f7f80', '#8c2f4a', '#4a5f9c', '#d9c06a', '#7c4a2e'].map(rgb);
  const n = k.by(9, 12, 15), H = body.top - py;
  f.rbox(s, body.u0 - 0.01, body.v1 + 0.004, body.u1 + 0.01, body.v1 + 0.13, py, 0.024, wc(rgb('#8f623c')));
  const u0 = body.u0, w = body.w / n;
  const du = Math.floor(n / 2);
  for (let i = 0; i < n; i++) {
    const h = H * (0.82 + 0.3 * k.r(20 + (i % 9))) + (i % 3) * 0.012, d = 0.075 + (i % 4) * 0.011;
    const a = u0 + i * w + 0.003, b = u0 + (i + 1) * w - 0.003, vF = body.v1 + 0.005 + d;
    const lift = i === du ? 0.135 : 0.024;
    f.rbox(s, a, body.v1 + 0.005, b, vF, py + lift, h - lift, wc(cs[i % cs.length]), { top: wc(rgb('#efe6cc')) });
    const gold = i % 3 === 1 ? rgb('#ece8da') : C.gold;
    for (const t of [0.84, 0.78]) f.face(s, (a + b) / 2, vF, 0, 1, -(b - a) / 2, (b - a) / 2, py + h * t, py + h * t + 0.01, wc(gold), 0, 0.003);
    detail(f, () => {
      f.face(s, (a + b) / 2, vF, 0, 1, -(b - a) * 0.2, (b - a) * 0.2, py + h * 0.42, py + h * 0.7, wc(gold), 0, 0.003);
      if (i !== du) f.face(s, (a + b) / 2, vF, 0, 1, -(b - a) / 2, (b - a) / 2, py + 0.07, py + 0.077, wc(gold), 0, 0.003);
    });
  }
  door(k, u0 + (du + 0.5) * w, body.v1 + 0.006, w * 0.36, 0.1, rgb('#e6dfcd'), { y: py + 0.024, step: false });
  if (on) f.box(k.e, u0 + (du + 0.5) * w, py + 0.126, body.v1 + 0.05, w * 0.7, 0.008, 0.03, C.glow, { e: 2.7 });
  // forecourt: bench "bookmarks", an outdoor reading lawn
  grass(k, [-0.96, 0.66, -0.2, 0.96]);
  for (let i = 0; i < k.by(2, 3, 4); i++) f.rbox(s, X(0.26 + i * 0.18), Y(0.66), X(0.26 + i * 0.18) + 0.03, Y(0.92), py, 0.02, wc(cs[(i * 5 + 1) % cs.length]));
  trees(k, [[-0.82, 0.8, 0.55], [-0.4, 0.82, 0.5]]);
  streetEdge(k, { lamps: 0.12, bikes: 0.9 });
}

/** A meadow tilts up from the ground to become the roof; a white cone of reading floors pierces it, glass wall behind. */
function libGrassCone(lot: Lot): void {
  const k = setOut(lot, 8, rgb('#b9b8b0'), rgb('#8b908c'));
  const { f, s, X, Y, py, on, wc } = k;
  const u0 = X(-0.98), u1 = X(0.98), v0 = Y(-0.96), v1 = Y(0.66), H = k.by(0.3, 0.42, 0.52);
  // wedge: high edge at the back-left, low edge meeting the street lawn
  wave(k, [u0, v0, u1, v1], py, (t) => H * Math.pow(1 - t, 1.15) + 0.012, 8, wc(rgb('#74a84a')), wc(rgb('#d8d6cd')), { alongV: true });
  const gl = dayGlassTint(C.teal, COOL_LIT, on, 0.14);
  // stepped glazing on both sloping flanks and the tall rear wall
  const nB = k.by(7, 11, 15);
  for (const sgn of [-1, 1]) for (let i = 0; i < nB - 1; i++) {
    const t = (i + 0.5) / nB, h = H * Math.pow(1 - (i + 1) / nB, 1.15) - 0.012;
    if (h < 0.03) continue;
    const cv = v0 + (v1 - v0) * t, hw = ((v1 - v0) / nB) * 0.42;
    f.face(k.g, sgn < 0 ? u0 : u1, cv, sgn, 0, -hw, hw, py + 0.014, py + h, gl, on ? 0.19 : 0, 0.004);
  }
  strip(k, 0, v0, 0, -1, u1 - u0 - 0.04, py + 0.014, py + H - 0.02, nB, gl, on ? 0.19 : 0);
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v0 + 0.02, py + H + 0.006, 0.02, wc(rgb('#eceae2')));
  for (const u of [u0, u1 - 0.016]) wave(k, [u, v0, u + 0.016, v1], py + 0.01, (t) => H * Math.pow(1 - t, 1.15) + 0.018, 8, wc(rgb('#eceae2')), wc(rgb('#eceae2')), { alongV: true, th: 0.012 });
  // mown paths up the slope
  detail(f, () => wave(k, [X(-0.62), v0, X(-0.52), v1], py + 0.0045, (t) => H * Math.pow(1 - t, 1.15) + 0.014, 8, wc(rgb('#d9cb9c')), wc(rgb('#d9cb9c')), { alongV: true, th: 0.004 }));
  // the cone, with a glazed tip
  const cu = X(0.26), cv = Y(-0.24), r = k.by(0.15, 0.28, 0.4), ch = k.by(0.52, 0.78, 1.0);
  f.cyl(s, cu, py, cv, r, ch * 0.72, wc(rgb('#e6e4dc')), 20, r * 0.36);
  f.cyl(k.g, cu, py + ch * 0.72, cv, r * 0.36, ch * 0.24, gl, 20, r * 0.05, undefined, on ? 0.21 : 0);
  f.cyl(s, cu, py + ch * 0.71, cv, r * 0.385, 0.012, wc(rgb('#c9c7be')), 20);
  f.cyl(k.m, cu, py + ch * 0.95, cv, 0.005, 0.07, P.steel, 4, 0.001);
  // entrance cut into the slope: steps, glass doors, plaza
  const ev = Y(0.4);
  f.rbox(s, X(-0.3), ev, X(0.02), v1 + 0.03, py, 0.12, wc(rgb('#d8d6cd')), { top: wc(rgb('#c6c4bb')) });
  strip(k, X(-0.14), v1 + 0.03, 0, 1, X(0.32) - 0.03, py + 0.012, py + 0.1, 3, gl, on ? 0.21 : 0, 0.005);
  if (on) f.box(k.e, X(-0.14), py + 0.106, v1 + 0.034, 0.14, 0.008, 0.008, C.glow, { e: 2.7 });
  grass(k, [0.12, 0.7, 0.98, 0.97], rgb('#74a84a')); grass(k, [-0.98, 0.7, -0.4, 0.97], rgb('#74a84a'));
  trees(k, [[0.84, 0.82, 0.55], [0.5, 0.84, 0.5], [-0.84, 0.82, 0.5]]);
  streetEdge(k, { lamps: 0.34, bikes: -0.12 });
  // reading benches and a book-drop on the entrance plaza
  detail(f, () => {
    bench(f, X(0.42), Y(0.79), true, py + 0.004);
    bench(f, X(-0.62), Y(0.8), true, py + 0.004);
    f.box(s, X(0.08), py, Y(0.82), 0.038, 0.056, 0.03, wc(rgb('#3569a8')), { top: wc(rgb('#eceae2')), noBottom: true });
    f.face(s, X(0.08), Y(0.82) + 0.015, 0, 1, -0.012, 0.012, py + 0.036, py + 0.043, wc(rgb('#1f2a36')), 0, 0.003);
    for (let i = 0; i < 5; i++) f.cyl(k.m, X(-0.34) + i * 0.022, py, Y(0.86), 0.004, 0.03, P.steel, 6);
  });
}

// ============================================================================
// SCHOOLS
// ============================================================================

/** Barrel vault running along v, with solid ends. */
export function vault(k: K, u0: number, u1: number, v0: number, v1: number, y: number, rise: number, col: RGB, endC: RGB, seg = 12): void {
  const { f, s } = k, um = (u0 + u1) / 2, r = (u1 - u0) / 2;
  const p = (i: number): [number, number] => { const a = Math.PI - (i / seg) * Math.PI; return [um + Math.cos(a) * r, y + Math.sin(a) * rise]; };
  for (let i = 0; i < seg; i++) {
    const [a, ya] = p(i), [b, yb] = p(i + 1);
    f.quad(s, [a, ya, v1], [b, yb, v1], [b, yb, v0], [a, ya, v0], shade(col, 0.94 + 0.06 * Math.sin(((i + 0.5) / seg) * Math.PI)));
    if (i > 0) f.tri(s, [u0, y, v1], [b, yb, v1], [a, ya, v1], endC);
    if (i > 0) f.tri(s, [b, yb, v0], [u0, y, v0], [a, ya, v0], endC);
  }
}
/** Ball court in lot units; `up` when it lies on a lawn. */
function court(k: K, q: Rect, col: RGB, up = 0): void {
  schoolCourtYard(k, k.X(q[0]), k.Y(q[1]), k.X(q[2]), k.Y(q[3]), k.py + up, col);
}
/** Crenellated parapet round a flat roof. */
export function crenels(k: K, b: Bx, y: number, col: RGB, h = 0.022): void {
  const { f, s, wc } = k;
  const c = wc(col), th = 0.016;
  parapet(f, b.u0 - 0.006, b.v0 - 0.006, b.u1 + 0.006, b.v1 + 0.006, y, 0.014, th, c);
  const run = (a: number, z: number, put: (t: number) => void): void => {
    const n = Math.max(2, Math.round((z - a) / k.by(0.044, 0.056, 0.075)));
    for (let i = 0; i <= n; i++) put(a + ((z - a) * i) / n);
  };
  run(b.u0 + 0.006, b.u1 - 0.006, (t) => { for (const v of [b.v0 + 0.002, b.v1 - 0.002]) f.box(s, t, y + 0.014, v, 0.022, h, 0.0162, c); });
  run(b.v0 + 0.04, b.v1 - 0.04, (t) => { for (const u of [b.u0 + 0.002, b.u1 - 0.002]) f.box(s, u, y + 0.014, t, 0.0162, h, 0.022, c); });
}

/** Village school in flint and brick: a tall schoolroom with a bellcote on its gable and the teacher's house on the side (English village tradition). */
function schVillage(lot: Lot): void {
  const k = setOut(lot, 9, rgb('#b7a785'), rgb('#8e8062'));
  const { f, s, X, Y, py, on, wc } = k;
  const flint = rgb('#a39c8c'), brick = rgb('#a9553c'), tile = rgb('#9b4f38');
  grass(k, [-1, -1, 1, 0.12]); grass(k, [0.36, 0.13, 1, 0.92]);
  const hall = blk(k, [-0.86, -0.8, -0.02, 0.2], 1, flint, brick, { floorH: 0.18, blind: [0, 1, 3], cornice: false });
  talls(k, hall, [1, 3], py + 0.05, py + 0.16, k.by(0.11, 0.15, 0.19), { warm: true, frac: 0.4, arch: true });
  const h = k.by(0.2, 0.32, 0.42);
  const rt = gab(k, hall, h, tile, { ridgeU: false });
  // three stepped lancets in the street gable
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  [-1, 0, 1].forEach((i) => {
    const u = hall.um + i * k.t(0.052), top = hall.top + (i === 0 ? 0.1 : 0.045);
    archFace(f, s, u, hall.v1, 0, 1, 0, k.t(0.022), py + 0.07, top + 0.012, wc(brick), 0, 0.005);
    archFace(f, k.g, u, hall.v1, 0, 1, 0, k.t(0.015), py + 0.078, top, gl, on ? 0.3 : 0, 0.0075);
  });
  // bellcote
  const bw = k.t(0.04), by0 = rt - 0.03;
  f.rbox(s, hall.um - bw, hall.v1 - 0.036, hall.um + bw, hall.v1 - 0.004, by0, 0.045, wc(flint));
  for (const a of [-1, 1]) f.box(s, hall.um + a * (bw - 0.008), by0 + 0.045, hall.v1 - 0.02, 0.016, 0.055, 0.032, wc(flint));
  f.cyl(k.m, hall.um, by0 + 0.056, hall.v1 - 0.02, 0.016, 0.03, wc(rgb('#a07c3c')), 8, 0.007);
  f.gable(s, hall.um, by0 + 0.1, hall.v1 - 0.02, bw * 2, 0.036, 0.04, wc(tile), false, 0.008);
  // porch and teacher's house
  const por = blk(k, [-0.02, -0.12, 0.2, 0.1], 1, flint, brick, { cornice: false, blind: [0, 3] });
  gab(k, por, 0.075, tile, { ridgeU: false });
  door(k, por.um, por.v1, 0.028, 0.08, brick, { arch: true, col: rgb('#3e5f73') });
  const ho = blk(k, [0.2, -0.86, 0.86, -0.14], 2, flint, brick, { cornice: false, floorH: 0.095 });
  gab(k, ho, h * 0.62, tile, { ridgeU: true });
  for (const x of [0.28, 0.78]) roofChimney(k, X(x), ho.vm, ho.top + h * 0.4, 0.036, h * 0.22 + 0.08, wc(brick), wc(C.cream));
  door(k, ho.um + ho.w * 0.14, ho.v1, 0.022, 0.07, brick, { col: rgb('#6e3b32') });
  court(k, [-0.86, 0.36, 0.24, 0.84], rgb('#9b8f78'));
  for (const [a, b] of [[-1, -0.14], [0.14, 1]]) f.rbox(s, X(a), Y(0.95), X(b), Y(0.95) + 0.02, py, 0.034, wc(flint), { top: wc(brick) });
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.rbox(s, X(0.5), Y(0.3 + i * 0.13), X(0.9), Y(0.3 + i * 0.13) + 0.026, py + 0.008, 0.014, wc(rgb('#6f5638')), { top: wc(i % 2 ? rgb('#5d9a3e') : rgb('#93b34e')) });
  });
  trees(k, [[0.9, 0.86, 0.6], [0.94, -0.94, 0.8], [-0.94, -0.94, 0.75]]);
  streetEdge(k, { lamps: 0.18, flag: 0.3, bench: -0.6 });
}

/** Raised verandah school: weatherboard classrooms on stumps under one big two-pitch roof, open verandahs all round (Queensland timber tradition). */
function schVerandah(lot: Lot): void {
  const k = setOut(lot, 10, rgb('#c1a578'), rgb('#94794f'));
  const { f, s, X, Y, py, on, wc } = k;
  grass(k, [-1, -1, 1, 0.95], rgb('#86a850'));
  const post = wc(rgb('#efeadb')), deckC = wc(rgb('#a3794c')), roofC = wc(rgb('#a8483a')), iron = wc(rgb('#c3cbc6'));
  const q: Rect = [X(-0.86), Y(-0.86), X(0.82), Y(0.16)];
  const lift = 0.07, dk = k.by(0.075, 0.12, 0.16);
  detail(f, () => {
    for (let i = 0; i <= 8; i++) for (const v of [q[1] + 0.02, (q[1] + q[3]) / 2, q[3] - 0.02]) f.box(s, q[0] + 0.02 + ((q[2] - q[0] - 0.04) * i) / 8, py + 0.004, v, 0.014, lift, 0.014, wc(rgb('#7c6650')));
  });
  farOnly(f, () => f.rbox(s, q[0] + 0.04, q[1] + 0.04, q[2] - 0.04, q[3] - 0.04, py, lift, wc(rgb('#7c6650'))));
  f.rbox(s, q[0], q[1], q[2], q[3], py + lift, 0.014, wc(rgb('#8a6640')), { top: deckC });
  const b = blkR(k, [q[0] + dk, q[1] + dk, q[2] - dk, q[3] - dk], 1, rgb('#e4d9a8'), rgb('#f2eee0'), { y: py + lift + 0.014, floorH: 0.12, cornice: false, winH: 0.074, bayW: k.by(0.09, 0.11, 0.14), office: false });
  detail(f, () => { for (let i = 1; i < 5; i++) for (const d of [0, 1, 3]) { const w = sideOf(b, d); f.face(s, w.cu, w.cv, w.nu, w.nv, -w.w / 2, w.w / 2, b.y + 0.024 * i, b.y + 0.024 * i + 0.002, wc(rgb('#c9bd8c')), 0, 0.0022); } });
  // skirt roof over the verandah, then the steep main hip
  const ye = b.top - 0.012, yi = b.top + 0.026, o = 0.012;
  const E: Rect = [q[0] - o, q[1] - o, q[2] + o, q[3] + o], I: Rect = [b.u0 - 0.004, b.v0 - 0.004, b.u1 + 0.004, b.v1 + 0.004];
  f.quad(s, [E[0], ye, E[3]], [E[2], ye, E[3]], [I[2], yi, I[3]], [I[0], yi, I[3]], iron);
  f.quad(s, [E[2], ye, E[1]], [E[0], ye, E[1]], [I[0], yi, I[1]], [I[2], yi, I[1]], shade(iron, 0.9));
  f.quad(s, [E[2], ye, E[3]], [E[2], ye, E[1]], [I[2], yi, I[1]], [I[2], yi, I[3]], shade(iron, 0.95));
  f.quad(s, [E[0], ye, E[1]], [E[0], ye, E[3]], [I[0], yi, I[3]], [I[0], yi, I[1]], shade(iron, 0.88));
  const h = k.by(0.13, 0.22, 0.3);
  const rt = pitchedRoof(f, I[0], I[1], I[2], I[3], yi, h, roofC, { kind: 'hip', overhang: 0.004, trim: post });
  // school bell in a white belfry on the ridge
  const bh = k.t(0.036);
  f.box(s, b.um, rt - 0.03, b.vm, bh * 2.5, 0.044, bh * 2.5, post);
  pyr(k, b.um, belfry(k, b.um, b.vm, bh, rt + 0.014, k.t(0.062), rgb('#efeadb')), b.vm, bh * 1.35, k.t(0.07), rgb('#a8483a'));
  // cross gable over the front stair with the school's name board
  const gw = k.by(0.12, 0.2, 0.27), gh = h * 0.62, gv = E[3] + 0.016;
  pitchedRoof(f, -gw, b.vm, gw, gv - 0.012, ye + 0.004, gh, roofC, { kind: 'gable', ridgeU: false, overhang: 0.014, trim: post, gableWall: wc(rgb('#e4d9a8')) });
  sign(k, 0, gv - 0.014, gw * 1.1, ye + 0.02, gh * 0.3, rgb('#2f7a5d'), rgb('#ffe9b0'));
  for (const a of [-1, 1]) f.box(s, a * (gw - 0.012), py + 0.004, gv - 0.02, 0.014, ye - py, 0.014, post);
  const nu = k.by(7, 10, 13);
  const posts = (u: number, v: number): void => f.box(s, u, py + lift + 0.014, v, 0.011, b.top - 0.012 - py - lift - 0.014, 0.011, post);
  for (let i = 0; i <= nu; i++) for (const v of [q[1] + 0.008, q[3] - 0.008]) posts(q[0] + 0.008 + ((q[2] - q[0] - 0.016) * i) / nu, v);
  for (let i = 1; i < k.by(4, 6, 8); i++) for (const u of [q[0] + 0.008, q[2] - 0.008]) posts(u, q[1] + ((q[3] - q[1]) * i) / k.by(4, 6, 8));
  rail(k, q[0] + 0.01, q[2] - 0.01, q[3] - 0.004, py + lift + 0.014, 0.036, rgb('#3f7a5d'), 0.07);
  // broad front stair, bell post, tank, shade tree
  for (let i = 0; i < 4; i++) f.rbox(s, -0.06, q[3] + 0.002 + i * 0.022, 0.06, q[3] + 0.0235 + i * 0.022, py + 0.004, lift + 0.004 - i * 0.018, deckC);
  door(k, 0, b.v1, 0.03, 0.09, rgb('#f2eee0'), { y: b.y, col: rgb('#3f7a5d'), step: false });
  f.cyl(k.m, X(0.96) - 0.05, py + 0.004, Y(-0.93) + 0.05, k.t(0.052), 0.12, wc(rgb('#8fa7ac')), 12);
  // lamps hung under the verandah eave, front and side
  if (on) {
    const nl = k.by(4, 6, 8);
    for (let i = 0; i < nl; i++) { const t = (i + 0.5) / nl; f.box(k.e, q[0] + (q[2] - q[0]) * t, ye - 0.026, q[3] + 0.002, 0.024, 0.018, 0.016, C.glow, { e: 2.75 }); f.box(k.e, q[2] + 0.002, ye - 0.026, q[1] + (q[3] - q[1]) * t, 0.016, 0.018, 0.024, C.glow, { e: 2.75 }); }
  }
  playground(k, X(-0.5), Y(0.62), py + 0.008);
  court(k, [0.2, 0.44, 0.92, 0.9], rgb('#b3673f'), 0.008);
  path(k, [-0.08, 0.36, 0.08, 0.95]);
  trees(k, [[-0.93, 0.34, 0.8], [-0.95, -0.95, 0.6], [0.94, 0.3, 0.5]]);
  streetEdge(k, { lamps: 0.16, flag: -0.2 });
}

/** Honeycomb of six-sided classrooms with bright pyramid roofs round a taller skylit hall. */
function schHoneycomb(lot: Lot): void {
  const k = setOut(lot, 11, rgb('#c4bfae'), rgb('#96917f'));
  const { f, s, X, Y, py, on, wc } = k;
  grass(k, [-1, -1, 1, 0.96], rgb('#77ad4d'));
  const r = Math.min(k.hu, k.hv) * 0.265, dx = r * 1.62, dy = r * 1.87;
  const hues = ['#e0672f', '#e8b43a', '#3f97a6', '#7fb04a', '#c8455c', '#5a71b8'].map(rgb);
  const cells: Array<[number, number]> = [[0, -1], [1, -0.5], [1, 0.5], [0, 1], [-1, 0.5], [-1, -0.5]];
  const cv = -0.06 * k.hv;
  const wall = rgb('#e9dfc6');
  cells.forEach(([a, b], i) => {
    const u = a * dx, v = cv + b * dy;
    if (i === 3) {
      // the street-side cell is an open play deck under a frame
      f.cyl(s, u, py + 0.004, v, r * 0.96, 0.01, wc(rgb('#dba84f')), 6);
      for (let j = 0; j < 6; j++) {
        const an = (j / 6) * Math.PI * 2, bn = ((j + 1) / 6) * Math.PI * 2, p = r * 0.84;
        f.cyl(s, u + Math.cos(an) * p, py + 0.01, v + Math.sin(an) * p, 0.008, 0.13, wc(hues[j]), 6);
        bar(k, [u + Math.cos(an) * p, py + 0.149, v + Math.sin(an) * p], [u + Math.cos(bn) * p, py + 0.149, v + Math.sin(bn) * p], 0.007, rgb('#efe9d8'), false);
      }
      return;
    }
    drum(k, u, v, r, py, 0.125, wall, hues[i], { seg: 6, rows: 1, frac: 0.66, winH: 0.66, warm: true, e: 0.2, sills: false });
    f.cyl(s, u, py + 0.131, v, r * 1.08, r * 0.52, wc(hues[i]), 6, r * 0.16, wc(rgb('#d9edf2')));
    f.cyl(k.g, u, py + 0.131 + r * 0.52, v, r * 0.15, 0.024, dayGlassTint(C.glass, WARM_LIT, on, 0.14), 6, r * 0.02, undefined, on ? 0.2 : 0);
  });
  // hall
  drum(k, 0, cv, r, py, 0.23, wall, rgb('#f2ecdb'), { seg: 6, rows: 2, frac: 0.66, warm: true, sills: false });
  f.cyl(s, 0, py + 0.236, cv, r * 1.1, r * 0.4, wc(rgb('#8a9aa3')), 6, r * 0.42);
  f.cyl(k.g, 0, py + 0.236 + r * 0.4, cv, r * 0.4, 0.05, dayGlassTint(C.glass, WARM_LIT, on, 0.14), 6, r * 0.4, undefined, on ? 0.22 : 0);
  f.cyl(s, 0, py + 0.286 + r * 0.4, cv, r * 0.48, 0.05, wc(rgb('#e0672f')), 6, 0.004);
  playground(k, X(-0.62), Y(0.8), py + 0.008);
  path(k, [-0.12, 0.84, 0.12, 0.95]);
  for (let i = 0; i < 6; i++) if (i !== 1 && i !== 4) detail(f, () => f.cyl(s, X(0.34 + (i % 3) * 0.16), py + 0.006, Y(0.78 + Math.floor(i / 3) * 0.12), 0.026, 0.02, wc(hues[i]), 6));
  trees(k, [[-0.92, -0.92, 0.7], [0.94, -0.9, 0.75], [0.92, 0.88, 0.55]]);
  streetEdge(k, { lamps: 0.2, flag: 0.3 });
}

/** City school that puts its playground on the roof: caged ball court up top and a covered slide down the side. */
function schRoofPlay(lot: Lot): void {
  const k = setOut(lot, 12, rgb('#b4b1a8'), rgb('#888680'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const wall = rgb('#d6b98c'), trim = rgb('#efe8d6');
  const a = blk(k, [-0.96, -0.94, 0.62, 0.22], k.by(3, 3, 4), wall, trim, { winH: 0.066, wFrac: 0.7, bayW: k.by(0.11, 0.14, 0.18) });
  const ry = flt(k, a, rgb('#477c9c'), 0.03);
  // coloured panels under the windows
  detail(f, () => {
    const cs = ['#e0672f', '#e8b43a', '#3f97a6', '#c8455c'].map(rgb);
    const n = k.by(5, 8, 10);
    for (let i = 0; i < n; i++) f.face(s, a.u0 + ((i + 0.5) * a.w) / n, a.v1, 0, 1, -a.w / n / 2 + 0.008, a.w / n / 2 - 0.008, py + FLOOR_H * (1 + (i % 2)) + 0.004, py + FLOOR_H * (1 + (i % 2)) + 0.022, wc(cs[i % 4]), 0, 0.0095);
  });
  // roof court with lines, hoops and a mesh cage
  schoolCourtYard(k, a.u0 + a.w * 0.07, a.v0 + a.d * 0.12, a.u0 + a.w * 0.68, a.v1 - a.d * 0.12, ry, rgb('#3f86ab'));
  const cH = 0.12, cg = [a.u0 + a.w * 0.04, a.v0 + a.d * 0.07, a.u0 + a.w * 0.71, a.v1 - a.d * 0.07];
  const nP = k.by(4, 6, 8);
  for (let i = 0; i <= nP; i++) for (const v of [cg[1], cg[3]]) f.box(m, cg[0] + ((cg[2] - cg[0]) * i) / nP, ry, v, 0.006, cH, 0.006, P.steel);
  for (let i = 1; i < nP; i++) for (const u of [cg[0], cg[2]]) f.box(m, u, ry, cg[1] + ((cg[3] - cg[1]) * i) / nP, 0.006, cH, 0.006, P.steel);
  for (const y of [0.045, 0.082, cH]) {
    for (const v of [cg[1], cg[3]]) f.rbox(m, cg[0], v - 0.002, cg[2], v + 0.002, ry + y, 0.004, P.steel);
    for (const u of [cg[0], cg[2]]) f.rbox(m, u - 0.002, cg[1], u + 0.002, cg[3], ry + y, 0.004, P.steel);
  }
  // stair head, climbing dome and planters share the rest of the roof
  const st = blkR(k, [a.u1 - a.w * 0.24, a.v0 + 0.02, a.u1 - 0.02, a.v0 + a.d * 0.36], 1, rgb('#e0672f'), trim, { y: ry, cornice: false });
  flt(k, st, C.tar, 0.014);
  f.dome(m, a.u1 - a.w * 0.13, ry, a.v0 + a.d * 0.66, k.t(0.05), rgb('#e8b43a'), 8, 3, 0.9);
  // covered slide: square chute zig-zag on the +u side; every other run is slimmer, so two runs that cross never share a face
  const su = a.u1 + k.t(0.055);
  const pts: V3[] = [[a.u1 - 0.01, ry + 0.04, a.v1 - 0.06], [su, ry - 0.02, a.v1 - 0.06], [su, ry * 0.62, a.v0 + a.d * 0.3], [su, ry * 0.36, a.v1 - 0.04], [su, py + 0.03, a.v0 + a.d * 0.34]];
  for (let i = 0; i < pts.length - 1; i++) bar(k, pts[i], pts[i + 1], k.t(i % 2 ? 0.0135 : 0.017), i % 2 ? rgb('#e8b43a') : rgb('#c8455c'), false);
  for (const v of [a.v1 - 0.05, a.v0 + a.d * 0.32]) f.cyl(m, su + 0.03, py, v, 0.006, ry * 0.7, P.steel, 6);
  playground(k, X(0.8) - 0.03, Y(0.5), py);
  door(k, a.um - a.w * 0.12, a.v1, 0.05, 0.085, trim, { col: rgb('#2f6f86') });
  sign(k, a.um - a.w * 0.12, a.v1, 0.22, py + 0.108, 0.03, rgb('#2f6f86'));
  grass(k, [-0.96, 0.44, -0.4, 0.96]); trees(k, [[-0.8, 0.7, 0.6], [-0.52, 0.82, 0.5]]);
  parking(k, X(-0.24), X(0.44), Y(0.72), py, 2);
  if (on) f.box(k.e, su, ry + 0.02, a.v1 - 0.06, 0.03, 0.012, 0.03, C.glow, { e: 2.7 });
  streetEdge(k, { lamps: 0.7, flag: -0.32, bikes: 0.62 });
}

/** One oval room without corners: a timber roof deck to run round, trees growing through it and a slide into the middle. */
function schRing(lot: Lot): void {
  const k = setOut(lot, 13, rgb('#cbbf9f'), rgb('#9a8d6e'));
  const { f, s, m, X, Y, py, on, wc } = k;
  grass(k, [-1, -1, 1, 0.96], rgb('#7bb04f'));
  const ro = k.hu - 0.1, sv = (k.hv - 0.13) / ro, ri = ro * 0.52, cv = -0.03;
  const N = 36, h = 0.12, y = py + 0.004;
  const wood = wc(rgb('#c08a52')), white = wc(rgb('#eeeae0'));
  ring(k, 0, cv, ri, ro, 0, Math.PI * 2, N, y, h, white, wood, { sv, rows: 1, inRows: 1, frac: 0.86, warm: true, e: 0.21 });
  ring(k, 0, cv, ri - 0.018, ro + 0.018, 0, Math.PI * 2, N, y + h, 0.014, white, wood, { sv, rows: 0, inRows: 0 });
  const ry = y + h + 0.014;
  // deck boards, rails on both edges
  detail(f, () => {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
      for (const [r, hh] of [[ro + 0.012, 0.042], [ri - 0.012, 0.042]]) {
        bar(k, [Math.cos(a) * r, ry + hh, cv + Math.sin(a) * r * sv], [Math.cos(b) * r, ry + hh, cv + Math.sin(b) * r * sv], 0.0028, rgb('#eeeae0'));
        f.box(m, Math.cos(a) * r, ry, cv + Math.sin(a) * r * sv, 0.005, hh, 0.005, white);
      }
      const p = (r: number, an: number): V3 => [Math.cos(an) * r, ry + 0.0025, cv + Math.sin(an) * r * sv];
      const d = 0.006;
      f.quad(s, p(ro, a + d), p(ro, a), p(ri, a), p(ri, a + d * 2), wc(rgb('#a37040')));
    }
  });
  const rm = (ri + ro) / 2;
  if (!k.boarded) for (const [a, z] of [[0.5, 0.75], [2.4, 0.85], [3.9, 0.7], [5.4, 0.8]]) {
    f.cyl(s, Math.cos(a) * rm, ry, cv + Math.sin(a) * rm * sv, k.t(0.05), 0.012, wc(rgb('#8a5f36')), 10);
    f.tree(Math.cos(a) * rm, cv + Math.sin(a) * rm * sv, k.t(z), k.r(Math.round(a * 3)), false, ry - 0.03);
  }
  // skylights
  for (let i = 0; i < 6; i++) {
    const a = 0.95 + i * 1.02;
    f.box(k.g, Math.cos(a) * rm, ry, cv + Math.sin(a) * rm * sv, k.t(0.05), 0.02, k.t(0.05), dayGlassTint(C.glass, WARM_LIT, on, 0.14), { e: on ? 0.2 : 0 });
  }
  // slide and stair mound into the court
  f.quad(s, [-0.026, ry, cv - ri * sv + 0.012], [-0.026, py + 0.012, cv - ri * sv + ri * 0.62], [0.026, py + 0.012, cv - ri * sv + ri * 0.62], [0.026, ry, cv - ri * sv + 0.012], rgb('#e8b43a'));
  for (let i = 0; i < 5; i++) f.rbox(s, ri * 0.35, cv + ri * sv * 0.93 - (i + 1) * 0.024, ri * 0.35 + 0.1, cv + ri * sv * 0.93 - i * 0.024 - 0.001, py + 0.006, h - i * 0.026, wc(rgb('#d3a469')));
  playground(k, -ri * 0.36, cv + 0.02, py + 0.008);
  door(k, 0, cv + ro * sv * 0.996, 0.05, 0.08, rgb('#e0672f'), { step: false, y: py + 0.006 });
  path(k, [-0.12, 0.92, 0.12, 0.96]);
  trees(k, [[-0.93, 0.93, 0.6], [0.93, 0.93, 0.6], [-0.94, -0.94, 0.7], [0.94, -0.94, 0.65]]);
  streetEdge(k, { lamps: 0.3 });
  void X; void Y;
}

/** Primary school guarded by a row of giant colour pencils, with toy-block letters on the lawn. */
function schPencils(lot: Lot): void {
  const k = setOut(lot, 14, rgb('#c5bda8'), rgb('#948c78'));
  const { f, s, X, Y, py, on, wc } = k;
  const hues = ['#d8432f', '#f0b93a', '#3f9b5c', '#2f7fc4', '#8a4fa8', '#e8762f', '#2fa3a0'].map(rgb);
  const b = blk(k, [-0.94, -0.92, 0.94, 0.06], 2, rgb('#eadcae'), rgb('#f4eedc'), { winH: 0.068, wFrac: 0.68, bayW: k.by(0.12, 0.15, 0.19), blind: [0] });
  strip(k, b.um, b.v1, 0, 1, b.w - 0.04, py + 0.045, py + 0.088, k.by(9, 14, 18), dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.2 : 0);
  strip(k, b.um, b.v1, 0, 1, b.w - 0.04, py + 0.135, py + 0.178, k.by(9, 14, 18), dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.2 : 0);
  const ry = flt(k, b, rgb('#7fae5a'), 0.022);
  // half-round music room on the roof like an eraser
  f.barrelU(s, X(-0.3), X(0.3), b.vm - b.d * 0.22, b.vm + b.d * 0.22, ry, k.by(0.07, 0.11, 0.14), wc(rgb('#e58aa0')), 10, 0, wc(rgb('#f4eedc')));
  const n = k.by(5, 7, 8), R = k.by(0.034, 0.05, 0.062);
  for (let i = 0; i < n; i++) {
    const u = b.u0 + R + 0.02 + ((b.w - 2 * R - 0.04) * i) / (n - 1), v = b.v1 + R + 0.012;
    if (Math.abs(i - (n - 1) / 2) < 0.6) continue;
    const h = 0.3 + 0.055 * ((i * 3) % 4) + k.by(0, 0.06, 0.12), c = wc(hues[i % 7]);
    f.cyl(s, u, py, v, R, 0.034, wc(rgb('#e58aa0')), 6);
    f.cyl(s, u, py + 0.034, v, R * 1.03, 0.026, wc(rgb('#b9bec4')), 6);
    f.cyl(s, u, py + 0.06, v, R, h - 0.06, c, 6);
    f.cyl(s, u, py + h, v, R, R * 1.9, wc(rgb('#e6c08a')), 6, R * 0.34);
    f.cyl(s, u, py + h + R * 1.9, v, R * 0.34, R * 0.75, c, 6, 0.001);
  }
  // pencil-box porch
  const pw = k.by(0.09, 0.13, 0.17);
  f.rbox(s, -pw, b.v1 + 0.004, pw, b.v1 + 0.1, py + 0.12, 0.05, wc(rgb('#2f7fc4')), { top: wc(rgb('#3f8fd0')) });
  for (const a of [-1, 1]) f.box(s, a * (pw - 0.012), py, b.v1 + 0.09, 0.018, 0.12, 0.018, wc(rgb('#f0b93a')));
  door(k, 0, b.v1, 0.046, 0.09, rgb('#f4eedc'), { col: rgb('#d8432f') });
  sign(k, 0, b.v1 + 0.096, pw * 1.5, py + 0.13, 0.03, rgb('#f0b93a'), rgb('#fff1c4'));
  // alphabet blocks and playground
  grass(k, [0.2, 0.42, 0.96, 0.95]);
  court(k, [-0.94, 0.44, -0.18, 0.9], rgb('#3f86ab'));
  const bs = k.by(0.04, 0.055, 0.07);
  [[0, 0.6, 0], [1.2, 0.6, 3], [0.6, 0.6, 1]].forEach(([x, y, c], i) => f.box(s, X(0.34) + bs * x, py + 0.008 + (i === 2 ? bs : 0), Y(y), bs, bs, bs, wc(hues[c]), { top: wc(rgb('#f4eedc')) }));
  playground(k, X(0.7), Y(0.76), py + 0.008);
  trees(k, [[0.94, 0.5, 0.55], [0.3, 0.94, 0.45]]);
  streetEdge(k, { lamps: 0.12, flag: -0.14 });
}

/** Tall H-plan city school: steep limestone-trimmed gables over four floors of classroom windows, courts open to both streets (New York's turn-of-the-century public schools). */
function schHPlan(lot: Lot): void {
  const k = setOut(lot, 15, rgb('#b2aca0'), rgb('#86827a'));
  const { f, X, Y, py, wc } = k;
  const brick = rgb('#c08a5c'), stone = rgb('#efe4c8'), slate = rgb('#8d9a9f'), fl = k.by(4, 4, 5);
  const o: BlockOpts = { winH: 0.066, wFrac: 0.6, office: false, bayW: k.by(0.095, 0.12, 0.15), cornice: false };
  const W: Bx[] = [];
  for (const a of [-1, 1]) {
    const w = blk(k, a < 0 ? [-0.98, -0.96, -0.42, 0.66] : [0.42, -0.96, 0.98, 0.66], fl, brick, stone, o);
    const rt = gab(k, w, k.by(0.18, 0.28, 0.36), slate, { ridgeU: false, wall: brick, dorm: k.by(2, 3, 4) });
    // stepped stone gable coping with a finial and a big lunette
    for (const v of [w.v1 + 0.012]) {
      archFace(f, k.s, w.um, v - 0.012, 0, 1, 0, w.w * 0.2, w.top + 0.02, w.top + w.w * 0.32, wc(stone), 0, 0.005);
      archFace(f, k.g, w.um, v - 0.012, 0, 1, 0, w.w * 0.165, w.top + 0.03, w.top + w.w * 0.29, dayGlassTint(C.glass, WARM_LIT, k.on, 0.14), k.on ? 0.3 : 0, 0.0075);
    }
    f.box(k.s, w.um, rt - 0.012, w.v1 + 0.002, 0.03, 0.05, 0.026, wc(stone));
    f.cyl(k.m, w.um, rt + 0.038, w.v1 + 0.002, 0.004, 0.05, P.gold, 4, 0.001);
    W.push(w);
  }
  const mid = blk(k, [-0.418, -0.48, 0.418, 0.1], fl, brick, stone, { ...o, blind: [1, 3] });
  const rt = gab(k, mid, k.by(0.12, 0.17, 0.22), slate, { ridgeU: true, dorm: 3 });
  // copper fleche on the crossing
  const r = k.t(0.036);
  f.cyl(k.s, 0, rt - 0.02, mid.vm, r, 0.08, wc(stone), 8);
  f.cyl(k.s, 0, rt + 0.06, mid.vm, r * 1.3, k.t(0.15), wc(C.copper), 8, 0);
  f.cyl(k.m, 0, rt + 0.055 + k.t(0.15), mid.vm, 0.003, 0.05, P.gold, 4, 0.001);
  for (const w of W) detail(f, () => {
    // cream string courses on both street-visible sides and pale piers between the long rows of windows
    for (const d of [0, 1]) { const q = sideOf(w, d); for (let i = 1; i < fl; i++) f.face(k.s, q.cu, q.cv, q.nu, q.nv, -q.w / 2, q.w / 2, py + i * FLOOR_H - 0.004, py + i * FLOOR_H + 0.011, wc(stone), 0, 0.0095); }
    const n = k.by(3, 4, 5);
    for (let i = 0; i <= n; i++) { const v = w.v0 + 0.012 + ((w.d - 0.024) * i) / n; f.rbox(k.s, w.u1, v - 0.011, w.u1 + 0.014, v + 0.011, py, w.top - py - 0.004, wc(stone)); }
  });
  door(k, 0, mid.v1, 0.05, 0.1, stone, { arch: true });
  court(k, [-0.38, 0.24, 0.38, 0.84], rgb('#4f8a72'));
  for (const a of [-1, 1]) { door(k, W[a < 0 ? 0 : 1].um, W[0].v1, 0.034, 0.086, stone, { arch: true }); }
  const iron = rgb('#4d5a52');
  rail(k, X(-0.98), X(0.98), Y(0.9), py, 0.05, iron, 0.07);
  trees(k, [[-0.72, 0.84, 0.42], [0.72, 0.84, 0.42]]);
  streetEdge(k, { lamps: 0.14, flag: 0.28, bikes: -0.5 });
}

/** Forest school: A-frame timber cabins in a ring of firs, with a fire circle, log seats and a mud kitchen. */
function schForest(lot: Lot): void {
  const k = setOut(lot, 16, rgb('#a98f63'), rgb('#7d6844'));
  const { f, s, X, Y, py, on, wc } = k;
  grass(k, [-1, -1, 1, 0.96], rgb('#5f9145'));
  const gy = py + 0.008, wood = rgb('#a56c3c'), pale = rgb('#e6cd9b');
  const cab = (x: number, y: number, w: number, d: number, h: number, roof: RGB, alongU: boolean): void => {
    const u = X(x), v = Y(y);
    const a = alongU ? d : w, b = alongU ? w : d;
    f.rbox(s, u - a / 2 - 0.02, v - b / 2 - 0.02, u + a / 2 + 0.02, v + b / 2 + 0.02, py, 0.022, wc(wood), { top: wc(rgb('#bd8a55')) });
    f.gable(s, u, py + 0.022, v, a, b, h, wc(roof), alongU, 0.012);
    // glazed gable end facing the clearing
    const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
    const n: [number, number] = alongU ? [Math.sign(-u) || 1, 0] : [0, Math.sign(Y(0.25) - v)];
    const cu = u + n[0] * (a / 2 + 0.014), cv = v + n[1] * (b / 2 + 0.014), tu = n[1], tv = -n[0], hw = w / 2;
    const T = (t: number, yy: number, o: number): V3 => [cu + tu * t + n[0] * o, py + 0.022 + yy, cv + tv * t + n[1] * o];
    f.tri(s, T(-hw, 0, 0), T(hw, 0, 0), T(0, h * 0.97, 0), wc(pale));
    f.tri(k.g, T(-hw * 0.78, 0.008, 0.004), T(hw * 0.78, 0.008, 0.004), T(0, h * 0.82, 0.004), gl, on ? 0.42 : 0);
    detail(f, () => {
      f.quad(s, T(-0.004, 0.004, 0.007), T(0.004, 0.004, 0.007), T(0.004, h * 0.8, 0.007), T(-0.004, h * 0.8, 0.007), wc(pale));
      f.quad(s, T(-hw * 0.52, h * 0.33, 0.0085), T(hw * 0.52, h * 0.33, 0.0085), T(hw * 0.52, h * 0.37, 0.0085), T(-hw * 0.52, h * 0.37, 0.0085), wc(pale));
    });
  };
  const w = k.by(0.2, 0.36, 0.5), d = k.by(0.26, 0.5, 0.72), h = k.by(0.24, 0.4, 0.54);
  cab(-0.02, -0.6, w * 1.25, d * 0.95, h * 1.2, rgb('#5f7f5a'), false);
  cab(-0.62, 0.0, w, d * 0.86, h, rgb('#a8543c'), true);
  cab(0.64, -0.04, w, d * 0.8, h * 0.92, rgb('#4f7488'), true);
  // fire circle
  const fv = Y(0.36);
  oval(k, 0, fv, k.t(0.11), k.t(0.1), gy + 0.003, rgb('#bfa474'), 16, 1);
  f.cyl(s, 0, gy + 0.002, fv, k.t(0.026), 0.012, wc(rgb('#8b867c')), 8);
  if (on) f.cyl(k.e, 0, gy + 0.014, fv, k.t(0.016), 0.03, rgb('#ff9a3c'), 6, 0.002, undefined, 2.7);
  else f.cyl(s, 0, gy + 0.014, fv, k.t(0.016), 0.012, wc(rgb('#5b4a3a')), 6, 0.004);
  detail(f, () => { for (let i = 0; i < 7; i++) { const a = i * 0.9; f.cyl(s, Math.cos(a) * k.t(0.082), gy + 0.003, fv + Math.sin(a) * k.t(0.075), 0.012, 0.018, wc(rgb('#8b5e38')), 7, 0.012, wc(rgb('#d9b27c'))); } });
  path(k, [-0.07, 0.5, 0.07, 0.95], rgb('#b99a66'));
  // gate of three logs with a big painted school board
  const gw = k.by(0.12, 0.17, 0.21), gh = k.by(0.17, 0.21, 0.24);
  for (const a of [-1, 1]) f.cyl(s, a * gw, py, Y(0.92), 0.012, gh, wc(wood), 7);
  f.box(s, 0, py + gh - 0.001, Y(0.92), gw * 2 + 0.06, 0.02, 0.018, wc(wood));
  sign(k, 0, Y(0.92) - 0.006, gw * 1.8, py + gh - 0.076, 0.066, rgb('#2f7fc4'), rgb('#fff0b8'));
  // covered deck walk joining the back cabin to the right-hand one
  const cu0 = X(-0.02) + w * 0.62, cu1 = X(0.72), cv0 = Y(-0.56), dw = k.t(0.042), roofY = py + k.by(0.1, 0.13, 0.15), cv1 = Y(-0.04) - w / 2;
  for (const [a, b, c, e, up] of [[cu0, cv0 - dw, cu1, cv0 + dw, 0], [cu1 - dw * 2, cv0 + dw + 0.001, cu1, cv1, 0.003]]) {
    f.rbox(s, a, b, c, e, py, 0.021 + up, wc(wood), { top: wc(rgb('#d3a26a')) });
    f.rbox(s, a - 0.008, b - 0.008, c + 0.008, e + 0.008, roofY + up * 2, 0.012, wc(pale), { top: wc(rgb('#e9b94a')) });
  }
  for (const [u, v] of [[cu0 + 0.02, cv0 + dw - 0.006], [(cu0 + cu1) / 2, cv0 + dw - 0.006], [cu1 - 0.006, cv0 - dw + 0.006], [cu1 - 0.006, (cv0 + cv1) / 2], [cu1 - dw * 2 + 0.006, cv1 - 0.01]]) f.box(s, u, py + 0.02, v, 0.01, roofY - py - 0.018, 0.01, wc(wood));
  if (on) f.box(k.e, (cu0 + cu1) / 2, roofY - 0.012, cv0 + dw + 0.002, 0.03, 0.01, 0.01, C.glow, { e: 2.7 });
  // playground, painted ball court and a number trail of bright squares beside the path
  playground(k, X(-0.56), Y(0.62), gy);
  court(k, [0.24, 0.5, 0.94, 0.92], rgb('#c9643f'), 0.008);
  const nt = k.by(5, 7, 8), t0 = Y(0.5), ts = (Y(0.86) - t0) / nt;
  for (let i = 0; i < nt; i++) f.flat(s, X(0.07) + 0.012, t0 + i * ts, X(0.07) + 0.012 + ts * 0.8, t0 + (i + 0.8) * ts, gy + 0.004, wc(rgb(['#e8c23a', '#e8623a', '#3f8fd0', '#f4efe0'][i % 4])));
  trees(k, [[-0.9, -0.9, 1.05], [-0.5, -0.94, 0.9], [0.5, -0.94, 1], [0.92, -0.86, 0.95], [-0.95, -0.44, 0.8], [-0.96, 0.46, 0.8]], true);
  streetEdge(k, { lamps: 0.24 });
  // stacked firewood, bike rails and porch posts beside the cabins
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.hcylU(s, X(-0.8), X(-0.64), Y(-0.46) + (i % 3) * 0.02, py + 0.011 + Math.floor(i / 3) * 0.018, 0.0095, wc(i % 2 ? wood : rgb('#8b5e38')), 7);
    drums(f, X(0.8), py + 0.008, Y(-0.5), 3, wc(rgb('#3f8fd0')), false);
    crateStack(f, X(-0.82), py + 0.008, Y(0.3), 3, wc(rgb('#bd8a55')));
    fenceRun(f, X(-0.92), X(-0.16), py + 0.008, Y(0.95), wc(wood));
    fenceRun(f, X(0.16), X(0.92), py + 0.008, Y(0.95), wc(wood));
  });
}

// ============================================================================
// HIGH SCHOOLS
// ============================================================================

/** Floodlight mast with a lamp head. */
export function flood(k: K, u: number, v: number, h: number, y = k.py): void {
  const { f, m, s, on } = k;
  f.cyl(m, u, y, v, 0.006, h, P.steel, 6, 0.004);
  f.box(m, u, y + h, v, 0.05, 0.026, 0.01, P.steelDark);
  if (on) f.box(k.e, u, y + h + 0.004, v + 0.007, 0.044, 0.018, 0.005, rgb('#fff3cf'), { e: 2.8 });
  else f.box(s, u, y + h + 0.004, v + 0.007, 0.044, 0.018, 0.005, k.wc(rgb('#9a9a94')));
}
/** Stepped bleachers along u, climbing toward -v from vFront. */
export function stands(k: K, u0: number, u1: number, vF: number, rows: number, col: RGB, seat: RGB, y = k.py): void {
  for (let i = 0; i < rows; i++) k.f.rbox(k.s, u0, vF - (i + 1) * 0.026, u1, vF - i * 0.026 - 0.0006, y, 0.02 + i * 0.02, k.wc(col), { top: k.wc(i % 2 ? seat : shade(seat, 0.86)) });
}

/** The field comes first: a floodlit running track with a grandstand, classrooms and a barrel-roofed gym along the back. */
function hsStadium(lot: Lot): void {
  const k = setOut(lot, 17, rgb('#b3ada0'), rgb('#87837a'));
  const { f, X, Y, py, on, wc } = k;
  const brick = rgb('#a34b3b'), trim = rgb('#ece4d0');
  grass(k, [-1, -0.2, 1, 0.97]);
  const cl = blk(k, [-0.2, -0.98, 0.98, -0.44], 3, brick, trim, { winH: 0.066, wFrac: 0.7, bayW: k.by(0.1, 0.13, 0.16) });
  const ry = flt(k, cl, C.gravel); plant(k, cl, ry, 0.5);
  const gym = blk(k, [-0.98, -0.98, -0.22, -0.4], 1, rgb('#d9c49a'), brick, { floorH: 0.2, blind: [0, 1, 2, 3], cornice: false });
  f.barrelU(k.s, gym.u0 - 0.008, gym.u1 + 0.008, gym.v0 - 0.006, gym.v1 + 0.006, gym.top, gym.d * 0.3, wc(rgb('#6f94a8')), 10, 0, wc(trim));
  strip(k, gym.um, gym.v1, 0, 1, gym.w - 0.05, py + 0.13, py + 0.185, k.by(4, 6, 8), dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.2 : 0, 0.005);
  strip(k, gym.u0, gym.vm, -1, 0, gym.d - 0.05, py + 0.13, py + 0.185, k.by(2, 4, 5), dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.2 : 0, 0.005);
  door(k, cl.um - cl.w * 0.2, cl.v1, 0.04, 0.085, trim);
  sign(k, cl.um - cl.w * 0.2, cl.v1, 0.2, py + 0.108, 0.028, rgb('#27487f'));
  const tv = Y(0.4), rv = Y(1) * 0.5, ru = X(1) * 0.93;
  track(k, 0, tv, ru, rv, py + 0.008);
  stands(k, X(-0.52), X(0.52), Y(-0.12), k.by(3, 5, 6), rgb('#bdb8ac'), rgb('#2f5d9c'));
  // press box
  if (k.n > 1) { const pb = box(k, [-0.16, -0.26, 0.16, -0.19], py + 0.1, 0.05, trim, brick); strip(k, 0, pb.v1, 0, 1, pb.w - 0.02, py + 0.112, py + 0.14, 4, dayGlassTint(C.glass, COOL_LIT, on, 0.14), on ? 0.2 : 0); }
  for (const x of [-0.95, 0.95]) for (const y of [-0.16, 0.94]) flood(k, X(x), Y(y), k.by(0.22, 0.32, 0.4));
  streetEdge(k, { flag: -0.1, lamps: 0.6, v: Y(-0.34) });
}

/** Technical high school: a brick front with a clock tower, workshop sheds with north-light roofs and a boiler stack behind. */
function hsTechnical(lot: Lot): void {
  const k = setOut(lot, 18, rgb('#a9a397'), rgb('#7d796f'));
  const { f, s, X, Y, py, wc } = k;
  const brick = rgb('#96483a'), trim = rgb('#dccaa2'), steel = rgb('#7b95a2');
  const fr = blk(k, [-0.96, 0.02, 0.96, 0.5], 2, brick, trim, { winH: 0.068, wFrac: 0.7, floorH: 0.12, bayW: k.by(0.1, 0.13, 0.17) });
  flt(k, fr, C.tar, 0.024);
  const sh = blk(k, [-0.96, -0.96, 0.44, -0.02], 1, rgb('#b0634a'), trim, { floorH: 0.14, cornice: false, blind: [0] });
  saw(k, sh, k.by(4, 5, 6), k.by(0.08, 0.11, 0.14), steel, true);
  // tower
  const tu = 0, hw = k.by(0.07, 0.1, 0.13), tv = fr.v1 - hw + 0.024, tt = py + k.by(0.46, 0.6, 0.72);
  const y1 = tow(k, tu, tv, hw, py, tt, brick, trim, { bands: 3 });
  clocks(k, tu, tv, hw, tt - hw * 0.75 - 0.012, hw * 0.52);
  const y2 = belfry(k, tu, tv, hw * 0.74, y1, 0.08, trim);
  pyr(k, tu, y2, tv, hw * 0.9, hw * 1.2, C.copper);
  door(k, tu, tv + hw, hw * 0.5, 0.095, trim, { arch: true });
  // second ball court beside the workshops
  court(k, [0.5, -0.95, 0.97, -0.04], rgb('#c9643f'));
  // bus bay by the gate, and the front court
  f.flat(s, X(-0.94), Y(0.7), X(-0.2), Y(0.92), py + 0.003, wc(P.asphalt));
  f.flat(s, X(-0.92), Y(0.72), X(-0.22), Y(0.72) + 0.006, py + 0.0055, wc(rgb('#eab308')));
  schoolBus(k, X(-0.56), Y(0.81), py + 0.003);
  court(k, [0.2, 0.58, 0.95, 0.95], rgb('#3f8fa8'));
  // wide painted name board across the tower and the front wall
  sign(k, tu, tv + hw, hw * 2 + k.by(0.2, 0.36, 0.5), py + 0.108, k.by(0.048, 0.058, 0.066), rgb('#2f6fb0'), rgb('#fff0c0'));
  streetEdge(k, { lamps: 0.14, bikes: -0.12 });
}

/** Performing arts high school: a tall fly tower, a fan-shaped auditorium stepping down to a glass foyer, and an open-air stage. */
function hsArts(lot: Lot): void {
  const k = setOut(lot, 19, rgb('#b9b4a8'), rgb('#8c8880'));
  const { f, s, X, Y, py, on, wc } = k;
  const plum = rgb('#8a4a66'), pale = rgb('#e8e0d0'), cop = rgb('#c07a45');
  const cu = X(-0.24), cv = Y(-0.52);
  const R = k.by(0.36, 0.72, 1.06);
  // auditorium fan: roof falls away from the tower in three rings
  const hs = [k.by(0.3, 0.42, 0.52), k.by(0.24, 0.33, 0.4), 0.15];
  const a0 = Math.PI * 0.2, a1 = Math.PI * 0.8;
  for (let i = 0; i < 3; i++) {
    const r0 = R * (0.12 + i * 0.27) + (i ? 0.001 : 0), r1 = R * (0.12 + (i + 1) * 0.27);
    if (i < 2) ring(k, cu, cv, r0, r1, a0, a1, 12, py, hs[i], wc(i ? plum : shade(plum, 0.92)), wc(cop), { rows: 0, inRows: 0 });
    else {
      ring(k, cu, cv, r0, r1, a0, a1, 12, py, hs[2], wc(pale), wc(rgb('#d3cbbb')), { rows: 1, inRows: 0, frac: 0.9, warm: true, e: 0.22, per: k.by(1, 1, 2) });
      ring(k, cu, cv, r1 - 0.03, r1 + 0.03, a0 - 0.03, a1 + 0.03, 12, py + hs[2] + 0.001, 0.014, wc(pale), wc(pale), { rows: 0, inRows: 0 });
    }
  }
  // fly tower with vertical ribs and a lit crown line
  const tw = box(k, [-0.62, -0.96, 0.14, -0.5], py, k.by(0.5, 0.68, 0.84), plum, rgb('#8d868a'));
  detail(f, () => { for (const d of [0, 1, 3]) { const q = sideOf(tw, d); const n = Math.round(q.w / 0.05); for (let i = 1; i < n; i++) f.face(s, q.cu, q.cv, q.nu, q.nv, -q.w / 2 + (i * q.w) / n - 0.004, -q.w / 2 + (i * q.w) / n + 0.004, py, tw.top - 0.03, wc(shade(plum, 1.25)), 0, 0.004); } });
  parapet(f, tw.u0 - 0.006, tw.v0 - 0.006, tw.u1 + 0.006, tw.v1 + 0.006, tw.top - 0.02, 0.034, 0.014, wc(cop));
  // teaching wing
  const wing = blk(k, [0.4, -0.96, 0.96, 0.24], 3, pale, plum, { winH: 0.066, wFrac: 0.72, bayW: k.by(0.11, 0.14, 0.18) });
  const ry = flt(k, wing, C.gravel); plant(k, wing, ry, 0, -0.5);
  const lk = gbox(k, [0.15, -0.84, 0.39, -0.6], py, 0.2, 2, pale, {}); f.rbox(s, lk.u0, lk.v0, lk.u1, lk.v1, lk.top, 0.008, wc(cop));
  // marquee, poster drums, outdoor stage with bench arcs
  const mv = cv + R * 0.93 + 0.012;
  if (on) f.box(k.e, cu, py + 0.12, mv + 0.012, k.t(0.18), 0.014, 0.012, C.glow, { e: 2.75 });
  door(k, cu, mv - 0.012 - R * 0.004, 0.05, 0.09, cop, { step: false });
  const sv = Y(0.72), su = X(0.66);
  f.cyl(s, su, py, sv, k.t(0.07), 0.018, wc(rgb('#c39a68')), 16);
  for (let i = 0; i < 3; i++) ring(k, su, sv, k.t(0.09) + i * k.t(0.028), k.t(0.105) + i * k.t(0.028), Math.PI * 1.08, Math.PI * 1.92, 8, py, 0.014 + i * 0.012, wc(pale), wc(rgb('#c7bfae')), { rows: 0, inRows: 0 });
  detail(f, () => { for (const x of [-0.86, -0.72]) { f.cyl(s, X(x), py, Y(0.84), 0.018, 0.07, wc(x < -0.8 ? cop : plum), 10); f.cyl(s, X(x), py + 0.07, Y(0.84), 0.022, 0.012, wc(C.slate), 10, 0.004); } });
  grass(k, [-0.98, 0.34, -0.72, 0.68]); trees(k, [[-0.9, 0.5, 0.6], [0.94, 0.94, 0.45]]);
  streetEdge(k, { lamps: 0.42, flag: 0.16, bikes: -0.4 });
}

/** Collegiate Gothic high school: a long gabled range broken by a crenellated entrance tower with corner turrets. */
function hsGothic(lot: Lot): void {
  const k = setOut(lot, 20, rgb('#bbb09a'), rgb('#8e8571'));
  const { f, s, X, Y, py, on, wc } = k;
  const brick = rgb('#9a5140'), stone = rgb('#e0d3b2'), slate = rgb('#6a7f7c');
  grass(k, [-1, 0.3, 1, 0.96]);
  const body = blk(k, [-0.72, -0.7, 0.72, -0.06], 3, brick, stone, { cornice: false, wFrac: 0.7, winH: 0.068 });
  gab(k, body, k.by(0.12, 0.2, 0.26), slate, { dorm: 3 });
  for (const a of [-1, 1]) {
    const e = blk(k, a < 0 ? [-0.98, -0.86, -0.722, 0.22] : [0.722, -0.86, 0.98, 0.22], 3, brick, stone, { cornice: false, wFrac: 0.6 });
    gab(k, e, k.by(0.12, 0.17, 0.22), slate, { ridgeU: false, wall: brick });
    // two-storey oriel
    f.rbox(s, e.um - e.w * 0.3, e.v1 + 0.002, e.um + e.w * 0.3, e.v1 + 0.03, py + 0.1, 0.2, wc(stone), { top: wc(slate) });
    for (const y of [0.118, 0.212]) strip(k, e.um, e.v1 + 0.03, 0, 1, e.w * 0.54, py + y, py + y + 0.06, 3, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.2 : 0);
  }
  const hw = k.by(0.085, 0.13, 0.17), tv = body.v1 + 0.01, tt = py + k.by(0.52, 0.68, 0.82);
  const y1 = tow(k, 0, tv, hw, py, tt, brick, stone, { bands: 3, slits: 0 });
  crenels(k, { u0: -hw, u1: hw, v0: tv - hw, v1: tv + hw, y: py, top: tt, um: 0, vm: tv, w: hw * 2, d: hw * 2, wall: brick, trim: stone }, y1 - 0.003, stone, 0.026);
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    f.cyl(s, a * hw, py, tv + b * hw, k.t(0.019), tt - py + 0.05, wc(stone), 8);
    f.cyl(s, a * hw, tt + 0.05, tv + b * hw, k.t(0.023), k.t(0.06), wc(C.copper), 8, 0);
  }
  archFace(f, s, 0, tv + hw, 0, 1, 0, hw * 0.5, py + 0.17, tt - 0.09, wc(stone), 0, 0.005);
  archFace(f, k.g, 0, tv + hw, 0, 1, 0, hw * 0.4, py + 0.18, tt - 0.1, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.3 : 0, 0.0075);
  detail(f, () => { for (const t of [-0.13, 0.13]) f.face(s, t * hw, tv + hw, 0, 1, -0.0025, 0.0025, py + 0.18, tt - 0.12, wc(stone), 0, 0.0095); });
  door(k, 0, tv + hw, hw * 0.46, 0.12, stone, { arch: true });
  const gym = blk(k, [-0.5, -0.98, 0.5, -0.72], 1, brick, stone, { floorH: 0.19, cornice: false, blind: [0] });
  flt(k, gym, C.tar);
  path(k, [-0.1, 0.24, 0.1, 0.96]);
  for (const a of [-1, 1]) { hedge(k, a < 0 ? [-0.68, 0.32, -0.16, 0.38] : [0.16, 0.32, 0.68, 0.38]); }
  trees(k, [[-0.8, 0.7, 0.85], [0.8, 0.7, 0.8], [-0.4, 0.74, 0.65], [0.4, 0.74, 0.7]]);
  streetEdge(k, { lamps: 0.16, flag: 0.26, bench: -0.6, bikes: 0.62 });
  void X; void Y;
}

/** Swim school: a folded-plate roof over a glass pool hall, with an outdoor racing pool and diving tower in front. */
function hsNatatorium(lot: Lot): void {
  const k = setOut(lot, 21, rgb('#cfd0c6'), rgb('#95a3a3'));
  const { f, s, m, X, Y, py, wc } = k;
  const white = rgb('#e9eae4'), aqua = rgb('#2f8fa8');
  const cl = blk(k, [-0.98, -0.96, 0.98, -0.5], 3, white, aqua, { winH: 0.06, wFrac: 0.8, bayW: k.by(0.13, 0.17, 0.21), cornice: false });
  const ry = flt(k, cl, rgb('#86a0a4')); plant(k, cl, ry, -0.5);
  const hall = gbox(k, [-0.98, -0.44, 0.42, 0.24], py, k.by(0.17, 0.21, 0.25), 2, white, { base: rgb('#4f9db0'), e: 0.21 });
  const nf = k.by(8, 12, 16);
  wave(k, [hall.u0 - 0.02, hall.v0 - 0.02, hall.u1 + 0.02, hall.v1 + 0.03], hall.top, (t) => 0.012 + (Math.round(t * nf) % 2 ? k.by(0.055, 0.08, 0.1) : 0), nf, wc(rgb('#f0f1ec')), wc(rgb('#d5dbd8')), { stripe: wc(rgb('#dfe5e2')) });
  // outdoor pool with lanes
  const pq: Rect = [-0.94, 0.42, 0.36, 0.9];
  basin(k, pq, rgb('#eef0ea'), 0.012);
  detail(f, () => { for (let i = 1; i < 6; i++) { const v = Y(pq[1]) + 0.014 + ((Y(pq[3]) - Y(pq[1]) - 0.028) * i) / 6; for (let j = 0; j < 12; j++) f.rbox(s, X(pq[0]) + 0.02 + j * ((X(pq[2]) - X(pq[0]) - 0.04) / 12), v - 0.002, X(pq[0]) + 0.02 + (j + 0.8) * ((X(pq[2]) - X(pq[0]) - 0.04) / 12), v + 0.002, py + 0.0155, 0.004, j % 2 ? C.white : rgb('#d8432f')); } });
  // diving tower
  const du = X(0.5), dv = Y(0.66), dh = k.by(0.26, 0.36, 0.44);
  f.rbox(s, du - 0.014, dv - 0.05, du + 0.014, dv - 0.03, py, dh, wc(white));
  f.rbox(s, du - 0.014, dv + 0.03, du + 0.014, dv + 0.05, py, dh, wc(white));
  for (const [y, l] of [[0.5, 0.1], [0.98, 0.13]]) { f.rbox(s, du - k.t(l), dv - 0.034, du + 0.03, dv + 0.034, py + dh * y, 0.012, wc(aqua), { top: wc(rgb('#e8b43a')) }); detail(f, () => { for (const a of [-1, 1]) f.rbox(m, du - k.t(l) * 0.4, dv + a * 0.024 - 0.002, du + 0.03, dv + a * 0.024 + 0.002, py + dh * y + 0.04, 0.004, P.steel); }); }
  for (let i = 0; i < 8; i++) f.box(m, du + 0.03, py + (dh * i) / 8, dv, 0.012, 0.005, 0.05, P.steel);
  stands(k, X(0.6), X(0.98), Y(0.34), k.by(3, 4, 5), white, aqua);
  parking(k, X(0.62), X(0.98), Y(0.8), py, 3);
  // entrance link
  const en = gbox(k, [0.46, -0.44, 0.7, 0.02], py, 0.14, 1, aqua, { warm: true }); f.rbox(s, en.u0 - 0.01, en.v0, en.u1 + 0.01, en.v1 + 0.05, en.top, 0.014, wc(white));
  door(k, en.um, en.v1, 0.036, 0.085, white);
  sign(k, en.um, en.v1 + 0.03, 0.15, en.top + 0.016, 0.03, aqua);
  trees(k, [[0.9, -0.2, 0.6]]);
  streetEdge(k, { lamps: 0.58, flag: 0.86, bikes: 0.5 });
}

/** Farm high school: classrooms in a red gambrel barn with a silo, a greenhouse, crop rows and a pasture. */
function hsFarm(lot: Lot): void {
  const k = setOut(lot, 22, rgb('#bfa67a'), rgb('#8f7a54'));
  const { f, s, X, Y, py, on, wc } = k;
  const red = rgb('#a63f32'), white = rgb('#eee8d8'), tin = rgb('#8fa0a6');
  grass(k, [-1, -1, 1, 0.96], rgb('#84ab4e'));
  const barn = blk(k, [-0.94, -0.9, 0.2, -0.06], 2, red, white, { cornice: false, winH: 0.058, wFrac: 0.46 });
  const rt = gambrelRoof(f, barn.u0, barn.v0, barn.u1, barn.v1, barn.top, k.by(0.18, 0.28, 0.36), wc(tin), wc(red), 0.02);
  for (let i = 0; i < k.by(1, 2, 3); i++) { const n = k.by(1, 2, 3), u = barn.um + (i - (n - 1) / 2) * barn.w * 0.34; f.box(s, u, rt - 0.012, barn.vm, 0.052, 0.05, 0.052, wc(white)); f.hip(s, u, rt + 0.038, barn.vm, 0.076, 0.076, 0.036, wc(red)); }
  // hayloft gable window, big sliding door
  f.face(s, barn.u1, barn.vm, 1, 0, -k.t(0.05), k.t(0.05), py + 0.004, py + 0.12, wc(white), 0, 0.0095);
  detail(f, () => { for (const a of [-1, 1]) f.quad(s, [barn.u1 + 0.012, py + 0.01, barn.vm + a * k.t(0.045)], [barn.u1 + 0.012, py + 0.01, barn.vm + a * k.t(0.036)], [barn.u1 + 0.012, py + 0.114, barn.vm - a * k.t(0.045)], [barn.u1 + 0.012, py + 0.114, barn.vm - a * k.t(0.036)], wc(red)); });
  door(k, barn.um, barn.v1, 0.036, 0.085, white, { col: rgb('#3f6a4c') });
  // silos
  for (const [x, h] of [[0.36, 0.5]]) { const r = k.by(0.048, 0.08, 0.11), hh = h * k.by(1, 1.3, 1.5); f.cyl(s, X(x), py, Y(-0.74), r, hh, wc(rgb('#c9c4b4')), 14); detail(f, () => { for (let i = 1; i < 6; i++) f.cyl(k.m, X(x), py + (hh * i) / 6, Y(-0.74), r + 0.003, 0.005, P.steel, 14); }); f.dome(s, X(x), py + hh, Y(-0.74), r, wc(tin), 14, 4, 0.8); }
  // greenhouse
  const gh = gbox(k, [0.52, -0.92, 0.96, -0.58], py + 0.004, 0.07, 1, white, { warm: true, base: rgb('#86b3a8') });
  const gl = dayGlassTint(rgb('#9cc4b8'), WARM_LIT, on, 0.14);
  f.prismU(k.g, gh.u0, gh.u1, gh.v0, gh.v1, gh.top, k.by(0.06, 0.1, 0.13), gl, gl);
  detail(f, () => { const h = k.by(0.06, 0.1, 0.13); for (let i = 0; i <= 6; i++) { const u = gh.u0 + (gh.w * i) / 6; bar(k, [u, gh.top, gh.v1], [u, gh.top + h, gh.vm], 0.003, white); bar(k, [u, gh.top, gh.v0], [u, gh.top + h, gh.vm], 0.003, white); } });
  if (on) f.box(k.e, gh.um, gh.top + 0.004, gh.vm, gh.w * 0.6, 0.008, 0.01, rgb('#ffd0e0'), { e: 2.6 });
  // classroom wing: one storey, a long band of windows on both street sides, and the school's name on the roof edge
  const cw = box(k, [0.24, -0.46, 0.97, 0.06], py + 0.004, k.by(0.115, 0.14, 0.15), rgb('#efe6cf'));
  f.rbox(s, cw.u0 - 0.014, cw.v0 - 0.014, cw.u1 + 0.01, cw.v1 + 0.022, cw.top, 0.016, wc(white), { top: wc(rgb('#b9c3c2')) });
  const cg = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  strip(k, cw.um, cw.v1, 0, 1, cw.w - 0.04, py + 0.045, cw.top - 0.022, k.by(5, 8, 10), cg, on ? 0.32 : 0, 0.004, 0.86);
  strip(k, cw.u1, cw.vm, 1, 0, cw.d - 0.04, py + 0.045, cw.top - 0.022, k.by(3, 5, 7), cg, on ? 0.32 : 0, 0.004, 0.86);
  door(k, cw.u0 + k.t(0.06), cw.v1, 0.03, 0.086, white, { col: rgb('#3f6a4c') });
  sign(k, cw.um, cw.v1 + 0.002, cw.w * 0.72, cw.top + 0.012, k.by(0.05, 0.06, 0.07), rgb('#2f7a4a'), rgb('#fff0b8'));
  // crop rows and a fenced pasture with sheep
  const crops = ['#5f9a3c', '#c9b04a', '#7fae46', '#9c5a6a'].map(rgb), nr = k.by(6, 9, 12);
  for (let i = 0; i < nr; i++) f.rbox(s, X(-0.94), Y(0.1) + (i * Y(0.58)) / nr, X(-0.5), Y(0.1) + (i * Y(0.58)) / nr + Y(0.58) / nr * 0.55, py + 0.004, 0.016 + (i % 3) * 0.006, wc(rgb('#7b5b3a')), { top: wc(crops[Math.floor(i / 2) % 4]) });
  for (const v of [Y(0.12), Y(0.66)]) rail(k, X(-0.44), X(-0.02), v, py + 0.006, 0.034, white);
  if (!k.boarded) detail(f, () => { for (const [x, y] of [[-0.34, 0.3], [-0.14, 0.5], [-0.12, 0.24]]) { f.box(s, X(x), py + 0.016, Y(y), 0.024, 0.014, 0.014, rgb('#efeadd')); f.box(s, X(x) + 0.014, py + 0.022, Y(y), 0.008, 0.009, 0.008, rgb('#4b4640')); } });
  path(k, [0.02, 0.0, 0.2, 0.95], rgb('#c9ab74'));
  // ball court in front of the classrooms, and the bus bay on the street
  court(k, [0.27, 0.24, 0.95, 0.84], rgb('#3f8fa8'), 0.008);
  f.rbox(s, X(-0.95), Y(0.72), X(-0.03), Y(0.94), py, 0.0125, wc(P.asphalt));
  schoolBus(k, X(-0.5), Y(0.83), py + 0.0125);
  trees(k, [[0.92, -0.92, 0.7], [-0.95, -0.02, 0.45]]);
  streetEdge(k, { lamps: 0.32, bikes: 0.6, flag: 0.24 });
}

/** Finger-plan high school: four long single-storey classroom wings with clerestory roofs, garden strips between and one covered spine. */
function hsFingers(lot: Lot): void {
  const k = setOut(lot, 23, rgb('#c3b692'), rgb('#94896a'));
  const { f, s, X, Y, py, on, wc } = k;
  const block = rgb('#dcc48e'), trim = rgb('#f0ead8'), roofs = ['#b5583e', '#4f8d86', '#c99236', '#5d7fa0'].map(rgb);
  grass(k, [-1, -0.98, 1, 0.5]);
  const n = 4, w = 0.3, gap = (1.96 - n * w) / (n - 1);
  const gl = dayGlassTint(C.glass, COOL_LIT, on, 0.14);
  for (let i = 0; i < n; i++) {
    const x0 = -0.98 + i * (w + gap), xm = x0 + w * 0.56;
    // tall half with clerestory, low half with a lean-to
    const hi = blk(k, [x0, -0.96, xm, 0.26], 1, block, trim, { floorH: 0.135, cornice: false, winH: 0.05 });
    const lo = blk(k, [xm + 0.004, -0.96, x0 + w, 0.26], 1, block, trim, { floorH: 0.075, cornice: false, winH: 0.036, blind: [3] });
    wave(k, [hi.u0 - 0.012, hi.v0 - 0.014, hi.u1 + 0.012, hi.v1 + 0.03], hi.top, (t) => 0.014 + 0.036 * t, 1, wc(roofs[i]), wc(trim));
    wave(k, [lo.u0 + 0.0, lo.v0 - 0.014, lo.u1 + 0.014, lo.v1 + 0.03], lo.top, (t) => 0.026 - 0.018 * t, 1, wc(roofs[i]), wc(trim));
    strip(k, hi.u1, hi.vm, 1, 0, hi.d - 0.04, lo.top + 0.036, hi.top - 0.008, k.by(7, 11, 15), gl, on ? 0.2 : 0, 0.004);
    if (i < n - 1) trees(k, [[x0 + w + gap / 2, -0.7, 0.42], [x0 + w + gap / 2, -0.1, 0.4]]);
  }
  // covered spine along the front with slim posts
  const v0 = Y(0.32), v1 = Y(0.46);
  f.rbox(s, X(-0.98), v0, X(0.98), v1, py, 0.012, wc(rgb('#cbc2ac')));
  f.rbox(s, X(-1), v0 - 0.004, X(1), v1 + 0.004, py + 0.095, 0.012, wc(trim), { top: wc(rgb('#b9b4a4')) });
  for (let i = 0; i <= k.by(6, 9, 12); i++) f.box(s, X(-0.97) + (X(1.94) * i) / k.by(6, 9, 12), py + 0.012, v1 - 0.01, 0.009, 0.083, 0.009, wc(C.slate));
  // hall by the street with a butterfly roof, and a school sign pylon
  const hall = blk(k, [-0.44, 0.52, 0.2, 0.86], 1, rgb('#b5583e'), trim, { floorH: 0.16, cornice: false, blind: [1, 3], bayW: 0.09, winH: 0.09 });
  wave(k, [hall.u0 - 0.02, hall.v0 - 0.01, hall.u1 + 0.02, hall.v1 + 0.02], hall.top, (t) => 0.014 + k.by(0.05, 0.07, 0.09) * Math.abs(t - 0.45) * 2, 10, wc(rgb('#e6dfcd')), wc(trim));
  door(k, hall.um + hall.w * 0.3, hall.v1, 0.034, 0.09, trim);
  court(k, [0.32, 0.56, 0.96, 0.94], rgb('#4f8d86'));
  f.rbox(s, X(-0.56), Y(0.9), X(-0.56) + 0.022, Y(0.9) + 0.05, py, 0.2, wc(rgb('#c99236')));
  if (on) f.face(k.e, X(-0.56) + 0.022, Y(0.9) + 0.025, 1, 0, -0.018, 0.018, py + 0.1, py + 0.18, C.glow, 2.7, 0.004);
  parking(k, X(-0.98), X(-0.62), Y(0.72), py, 5);
  streetEdge(k, { lamps: 0.26, flag: -0.5, bikes: -0.8 });
}

/** Vertical high school: classroom boxes stacked off-centre, each step a planted or netted terrace. */
function hsVertical(lot: Lot): void {
  const k = setOut(lot, 24, rgb('#b6b7b2'), rgb('#858b89'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const hues = ['#e2dccb', '#d5813a', '#4d8c9a', '#e6e1d2', '#b8443f'].map(rgb);
  const qs: Rect[] = [[-0.94, -0.92, 0.8, 0.36], [-0.7, -0.94, 0.96, 0.12], [-0.96, -0.86, 0.5, 0.26], [-0.5, -0.94, 0.92, 0.0], [-0.72, -0.8, 0.44, 0.14]];
  const fh = k.by(0.13, 0.17, 0.2), rows = k.by(1, 1, 2);
  let y = py;
  qs.forEach((q, i) => {
    const b = gbox(k, q, y, fh, rows, hues[i], { pitch: k.by(0.1, 0.13, 0.17), e: 0.18 + (i % 2) * 0.02, warm: i % 2 === 0 });
    f.rbox(s, b.u0 - 0.008, b.v0 - 0.008, b.u1 + 0.008, b.v1 + 0.008, b.top, 0.014, wc(shade(hues[i], 1.05)), { top: wc(i % 2 ? rgb('#7fae52') : rgb('#c39a68')) });
    y = b.top + 0.014;
    // terrace rail along the street edge
    detail(f, () => { f.rbox(m, b.u0, b.v1 - 0.002, b.u1, b.v1 + 0.002, y + 0.028, 0.004, P.steel); for (let j = 0; j <= 8; j++) f.box(m, b.u0 + (b.w * j) / 8, y, b.v1, 0.004, 0.028, 0.004, P.steel); });
    if (!k.boarded && i < 4) {
      const nx = qs[i + 1];
      const x = i % 2 === 0 ? (q[0] + nx[0]) / 2 : (nx[2] + q[2]) / 2;
      if (Math.abs(nx[i % 2 ? 2 : 0] - q[i % 2 ? 2 : 0]) > 0.15) for (const yy of [-0.4, -0.1]) f.tree(X(x), Y(yy), k.by(0.22, 0.4, 0.55), k.r(i + 3), false, y - 0.004);
    }
  });
  // netted ball court on the top box
  const t = qs[4], cq = [X(t[0]) + 0.03, Y(t[1]) + 0.03, X(t[2]) - 0.03, Y(t[3]) - 0.03];
  schoolCourtYard(k, cq[0], cq[1], cq[2], cq[3], y, rgb('#4d8c9a'));
  for (const u of [cq[0], (cq[0] + cq[2]) / 2, cq[2]]) for (const v of [cq[1], cq[3]]) f.box(m, u, y, v, 0.006, 0.12, 0.006, P.steel);
  for (const v of [cq[1], cq[3]]) f.rbox(m, cq[0], v - 0.003, cq[2], v + 0.003, y + 0.12, 0.005, P.steel);
  for (const u of [cq[0], cq[2]]) f.rbox(m, u - 0.003, cq[1], u + 0.003, cq[3], y + 0.12, 0.005, P.steel);
  // glazed stair tower
  const st = gbox(k, [0.82, -0.3, 0.98, 0.3], py, y - py - 0.1, 5, rgb('#e6e1d2'), { warm: true, base: C.teal }); f.rbox(s, st.u0 - 0.006, st.v0 - 0.006, st.u1 + 0.006, st.v1 + 0.006, st.top, 0.02, wc(hues[1]));
  for (let i = 0; i < 5; i++) f.rbox(s, X(-0.5), Y(0.38) + i * 0.024, X(0.2), Y(0.38) + (i + 1) * 0.024 - 0.001, py, 0.044 - i * 0.008, wc(i % 2 ? hues[1] : rgb('#c9c4b6')));
  door(k, X(0.5), Y(0.36), 0.045, 0.09, hues[1]);
  if (on) f.box(k.e, X(0.5), py + 0.108, Y(0.36) + 0.02, 0.1, 0.008, 0.01, C.glow, { e: 2.7 });
  grass(k, [-0.96, 0.72, -0.1, 0.96]); trees(k, [[-0.8, 0.84, 0.55], [-0.4, 0.84, 0.5]]);
  streetEdge(k, { lamps: 0.3, bikes: 0.6, flag: 0.84 });
}

/** Mission-style high school: white stucco ranges with red tile round a palm patio, arcades inside and a domed bell tower (Spanish Colonial Revival, southern California). */
function hsMission(lot: Lot): void {
  const k = setOut(lot, 25, rgb('#cfae82'), rgb('#a07c54'));
  const { f, s, X, Y, py, on, wc } = k;
  const stucco = rgb('#eadfc6'), trim = rgb('#d9c199'), tile = rgb('#b9603f');
  const o: BlockOpts = { cornice: false, wFrac: 0.42, winH: 0.064 };
  const rh = k.by(0.07, 0.1, 0.13);
  const back = blk(k, [-0.98, -0.96, 0.98, -0.5], 2, stucco, trim, o); gab(k, back, rh, tile, { ov: 0.022 });
  const l = blk(k, [-0.98, -0.498, -0.58, 0.66], 1, stucco, trim, { ...o, floorH: 0.125 }); gab(k, l, rh * 0.8, tile, { ridgeU: false, ov: 0.02 });
  const r = blk(k, [0.58, -0.498, 0.98, 0.66], 1, stucco, trim, { ...o, floorH: 0.125 }); gab(k, r, rh * 0.8, tile, { ridgeU: false, ov: 0.02 });
  arcade(k, X(-0.56), X(0.56), back.v1, k.by(0.05, 0.08, 0.1), 0.095, stucco, tile, k.by(0.085, 0.11, 0.14));
  // street screen: low arcade wall with a curved espadana over the gate
  const gv = Y(0.6);
  arcade(k, X(-0.56), X(-0.16), gv - k.by(0.04, 0.06, 0.08), k.by(0.04, 0.06, 0.08), 0.085, stucco, tile, k.by(0.085, 0.11, 0.14));
  arcade(k, X(0.16), X(0.56), gv - k.by(0.04, 0.06, 0.08), k.by(0.04, 0.06, 0.08), 0.085, stucco, tile, k.by(0.085, 0.11, 0.14));
  const gw = X(0.155);
  f.rbox(s, -gw, gv - 0.03, gw, gv + 0.017, py, 0.17, wc(stucco));
  archFace(f, s, 0, gv + 0.017, 0, 1, 0, gw * 0.98, py + 0.17, py + 0.17 + gw * 0.98, wc(stucco), 0, 0.0);
  archFace(f, s, 0, gv - 0.03, 0, -1, 0, gw * 0.98, py + 0.17, py + 0.17 + gw * 0.98, wc(stucco), 0, 0.0);
  door(k, 0, gv + 0.017, gw * 0.5, 0.11, trim, { arch: true });
  // bell tower with dome
  const hw = k.by(0.062, 0.09, 0.115), tu = X(0.62), tv = back.v1 - 0.004, tt = py + k.by(0.42, 0.56, 0.68);
  const y1 = tow(k, tu, tv, hw, py, tt, stucco, trim);
  const y2 = belfry(k, tu, tv, hw * 0.84, y1, k.t(0.085), stucco);
  f.cyl(s, tu, y2, tv, hw * 0.8, 0.024, wc(stucco), 12);
  f.dome(s, tu, y2 + 0.024, tv, hw * 0.78, wc(rgb('#3f8f97')), 12, 4, 1.05);
  f.cyl(k.m, tu, y2 + 0.02 + hw * 0.8, tv, 0.004, 0.06, P.gold, 4, 0.001);
  // patio: tiled fountain, quartered beds, palms
  const pv = Y(-0.02), R = k.t(0.045);
  for (const a of [-1, 1]) for (const b of [-1, 1]) grass(k, [a < 0 ? -0.5 : 0.1, b < 0 ? -0.26 : 0.06, a < 0 ? -0.1 : 0.5, b < 0 ? -0.1 : 0.4], rgb('#7ba14c'));
  f.cyl(s, 0, py, pv, R, 0.022, wc(rgb('#3f8f97')), 8); f.cyl(k.g, 0, py + 0.022, pv, R * 0.8, 0.003, P.water, 8); f.cyl(s, 0, py + 0.02, pv, R * 0.2, 0.04, wc(trim), 8); f.cyl(s, 0, py + 0.06, pv, R * 0.5, 0.008, wc(trim), 8);
  if (!k.boarded) for (const [x, y] of [[-0.36, 0.26], [0.36, 0.26], [-0.78, 0.84], [0.78, 0.84], [-0.36, -0.2]]) {
    const u = X(x), v = Y(y), h = k.by(0.16, 0.24, 0.3);
    f.cyl(s, u, py, v, 0.008, h, wc(rgb('#8f6f4a')), 6, 0.006);
    for (let i = 0; i < 7; i++) { const a = i * 0.898, L = k.by(0.05, 0.075, 0.095), c = Math.cos(a), q = Math.sin(a), g = rgb(i % 2 ? '#4f8f3c' : '#63a548'); f.tri(s, [u, py + h, v], [u + c * L - q * 0.014, py + h - 0.012, v + q * L + c * 0.014], [u + c * L * 1.05 + q * 0.014, py + h - 0.026, v + q * L * 1.05 - c * 0.014], g); f.tri(s, [u, py + h, v], [u + c * L * 1.05 + q * 0.014, py + h - 0.026, v + q * L * 1.05 - c * 0.014], [u + c * L - q * 0.014, py + h - 0.012, v + q * L + c * 0.014], shade(g, 0.8)); }
  }
  if (on) for (const a of [-1, 1]) f.box(k.e, a * gw * 0.76, py + 0.1, gv + 0.022, 0.014, 0.022, 0.014, C.glow, { e: 2.7 });
  streetEdge(k, { lamps: 0.34, flag: -0.24, bikes: 0.5 });
}

// ============================================================================
// ACADEMIES
// ============================================================================

/** Naval academy: a long granite hall with a domed centre, parade lawn with a rigged signal mast, and a boat basin along the street. */
function acaNaval(lot: Lot): void {
  const k = setOut(lot, 26, rgb('#bdb9ad'), rgb('#8a877e'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const stone = rgb('#d8d3c2'), trim = rgb('#f0ece0'), roof = rgb('#5d7f86'), navy = rgb('#24406b');
  const hall = blk(k, [-0.94, -0.94, 0.94, -0.42], 3, stone, trim, { winH: 0.066, wFrac: 0.56 });
  const mh0 = k.by(0.07, 0.1, 0.13);
  man(k, hall, mh0, roof);
  const mid = blk(k, [-0.26, -0.418, 0.26, -0.3], 3, trim, stone, { wFrac: 0.4, floorH: 0.108, y: py + 0.003 });
  const at = box(k, [-0.23, -0.9, 0.23, -0.44], hall.top + 0.012, mh0 + 0.03, trim, stone);
  const cT = cols(k, mid.u0 + 0.01, mid.u1 - 0.01, mid.v1, k.by(0.04, 0.06, 0.08), k.by(0.2, 0.23, 0.26), k.by(4, 4, 6), trim);
  pedi(k, mid.u0, mid.u1, mid.v1, k.by(0.04, 0.06, 0.08), cT, k.by(0.04, 0.06, 0.08), trim, roof);
  domeOnDrum(f, at.um, at.vm, at.top + 0.001, Math.min(at.w, at.d) * 0.4, k.by(0.07, 0.1, 0.13), wc(trim), wc(rgb('#c9a23f')), true, on ? 0.67 : 0);
  door(k, mid.um, mid.v1, 0.034, 0.1, trim, { arch: true, step: false });
  // parade lawn and mast with yards and signal flags
  grass(k, [-0.96, -0.14, 0.96, 0.3]);
  path(k, [-0.1, -0.14, 0.1, 0.3], rgb('#cdbf9d'));
  const mv = Y(0.08), mh = k.by(0.44, 0.58, 0.7), mu = X(-0.46);
  f.cyl(s, mu, py + 0.006, mv, k.t(0.05), 0.016, wc(trim), 12);
  f.cyl(s, mu, py + 0.02, mv, 0.01, mh, wc(C.white), 8, 0.005);
  for (const [y, w] of [[0.62, 0.11], [0.84, 0.075]]) f.rbox(s, mu - k.t(w), mv - 0.004, mu + k.t(w), mv + 0.004, py + mh * y, 0.008, wc(C.white));
  bar(k, [mu, py + mh * 0.97, mv], [mu - k.t(0.15), py + 0.02, mv + 0.03], 0.0018, C.iron);
  bar(k, [mu, py + mh * 0.97, mv], [mu + k.t(0.15), py + 0.02, mv + 0.03], 0.0018, C.iron);
  if (!k.boarded) ['#d8432f', '#f0c23a', '#2f6fb0', '#f3f1ea', '#d8432f', '#2f6fb0'].forEach((h, i) => { const t = 0.12 + i * 0.13, u = mu + k.t(0.15) * (1 - t) + 0.002, y = py + 0.02 + mh * 0.95 * t; f.rbox(s, u + 0.003, mv + 0.03 * (1 - t) - 0.001, u + 0.032, mv + 0.03 * (1 - t) + 0.001, y, 0.022, rgb(h)); });
  // two old anchors flank the walk
  for (const a of [-1, 1]) { const u = a * X(0.2), v = Y(0.22); f.box(m, u, py + 0.01, v, 0.01, 0.07, 0.01, wc(navy)); f.box(m, u, py + 0.066, v, 0.05, 0.008, 0.012, wc(navy)); bar(k, [u, py + 0.016, v], [u - 0.032, py + 0.036, v], 0.005, navy); bar(k, [u, py + 0.016, v], [u + 0.032, py + 0.036, v], 0.005, navy); }
  // basin with a timber jetty
  basin(k, [-0.98, 0.42, 0.98, 0.86], rgb('#c9c3b2'), 0.014);
  const bv = Y(0.62), jv = k.by(0.018, 0.028, 0.036);
  f.rbox(s, X(-0.04) - jv, Y(0.4), X(-0.04) + jv, Y(0.8), py + 0.022, 0.012, wc(rgb('#8f6b45')));
  if (!k.boarded) {
    const L = k.by(0.15, 0.24, 0.3);
    smallBoat(f, X(-0.52), bv, py + 0.017, L, k.by(0.045, 0.07, 0.09), 1, 'sail');
    smallBoat(f, X(0.34), bv, py + 0.017, L * 0.9, k.by(0.045, 0.07, 0.09), -1, 'cruiser');
    if (k.n > 1) smallBoat(f, X(0.78), bv + 0.03, py + 0.017, L * 0.5, 0.05, -1, 'runabout');
  }
  const bh = blk(k, [0.62, -0.1, 0.94, 0.38], 1, rgb('#7f9aa3'), trim, { cornice: false, floorH: 0.12, wFrac: 0.4 });
  gab(k, bh, k.by(0.06, 0.09, 0.11), navy, { ridgeU: false });
  f.face(s, bh.um, bh.v1, 0, 1, -bh.w * 0.3, bh.w * 0.3, py + 0.004, py + 0.09, wc(trim), 0, 0.0095);
  trees(k, [[-0.86, 0.14, 0.6], [0.44, -0.02, 0.55]]);
  streetEdge(k, { lamps: 0.3, flag: 0.12 });
}

/** Music conservatory: a horseshoe recital hall under a ribbed copper roof, practice wings on both sides and a bandstand in the garden. */
function acaMusic(lot: Lot): void {
  const k = setOut(lot, 27, rgb('#c7b594'), rgb('#93815f'));
  const { f, s, X, Y, py, on, wc } = k;
  const ochre = rgb('#d9a85a'), trim = rgb('#f3e9d0'), cop = rgb('#5fa08c'), red = rgb('#8f3b35');
  const R = Math.min(k.hu, k.hv) * 0.44, cv = Y(-0.36);
  for (const a of [-1, 1]) { const w = blk(k, a < 0 ? [-0.98, -0.94, -0.34, -0.42] : [0.34, -0.94, 0.98, -0.42], 2, ochre, trim, { floorH: 0.125, winH: 0.08, wFrac: 0.46 }); man(k, w, k.by(0.08, 0.11, 0.14), rgb('#5b6b78')); }
  const st = box(k, [-0.4, -0.97, 0.4, -0.37], py, k.by(0.38, 0.5, 0.6), ochre, C.tar);
  f.rbox(s, st.u0 - 0.01, st.v0 - 0.004, st.u1 + 0.01, st.v1 + 0.01, st.top - 0.03, 0.02, wc(trim));
  hip(k, st, k.by(0.05, 0.08, 0.1), cop);
  const y1 = drum(k, 0, cv, R, py, k.by(0.25, 0.29, 0.34), ochre, trim, { seg: 20, rows: 2, frac: 0.52, warm: true, winH: 0.7 });
  f.cyl(s, 0, y1, cv, R + 0.01, k.by(0.1, 0.15, 0.2), wc(cop), 20, R * 0.42);
  f.cyl(s, 0, y1 + k.by(0.1, 0.15, 0.2), cv, R * 0.42, 0.045, wc(trim), 16);
  f.cyl(s, 0, y1 + k.by(0.1, 0.15, 0.2) + 0.045, cv, R * 0.46, k.t(0.05), wc(cop), 16, 0.006);
  detail(f, () => { for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; bar(k, [Math.cos(a) * (R + 0.008), y1 + 0.004, cv + Math.sin(a) * (R + 0.008)], [Math.cos(a) * R * 0.43, y1 + k.by(0.1, 0.15, 0.2), cv + Math.sin(a) * R * 0.43], 0.004, trim, false); } });
  // gilded lyre over the door
  const dv = cv + R;
  f.rbox(s, -k.t(0.1), dv - 0.02, k.t(0.1), dv + 0.05, py + 0.125, 0.014, wc(trim));
  for (const a of [-1, 1]) f.cyl(s, a * k.t(0.085), py, dv + 0.04, 0.009, 0.125, wc(trim), 8);
  door(k, 0, dv - 0.002, 0.04, 0.1, trim, { arch: true, col: red });
  const ly = py + 0.14, L = k.t(0.03);
  for (const a of [-1, 1]) { bar(k, [a * L * 0.4, ly, dv + 0.03], [a * L, ly + L, dv + 0.03], 0.005, C.gold); bar(k, [a * L, ly + L, dv + 0.03], [a * L * 0.7, ly + L * 2.2, dv + 0.03], 0.005, C.gold); }
  bar(k, [-L * 0.8, ly + L * 1.9, dv + 0.03], [L * 0.8, ly + L * 1.9, dv + 0.03], 0.004, C.gold);
  detail(f, () => { for (const t of [-0.35, 0, 0.35]) f.box(k.m, t * L, ly + 0.004, dv + 0.03, 0.002, L * 1.9, 0.002, C.gold); });
  // garden with bandstand
  grass(k, [-1, 0.2, -0.16, 0.95]); grass(k, [0.16, 0.2, 1, 0.95]);
  const bu = X(0.58), bv = Y(0.58), br = k.t(0.085);
  f.cyl(s, bu, py, bv, br * 1.12, 0.03, wc(trim), 8);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; f.cyl(s, bu + Math.cos(a) * br * 0.9, py + 0.03, bv + Math.sin(a) * br * 0.9, 0.006, 0.1, wc(trim), 6); }
  f.cyl(s, bu, py + 0.13, bv, br * 1.16, k.t(0.055), wc(red), 8, br * 0.3); f.cyl(s, bu, py + 0.13 + k.t(0.055), bv, br * 0.3, 0.04, wc(red), 8, 0.002);
  if (on) f.cyl(k.e, bu, py + 0.112, bv, 0.014, 0.014, C.glow, 8, 0.014, undefined, 2.7);
  detail(f, () => { for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) f.box(s, X(-0.8 + j * 0.15), py + 0.008, Y(0.4 + i * 0.14), 0.05, 0.016, 0.016, wc(rgb('#8a6240'))); });
  hedge(k, [-0.96, 0.24, -0.2, 0.29]);
  trees(k, [[-0.92, 0.84, 0.75], [0.92, 0.3, 0.6], [-0.92, 0.04, 0.5], [0.92, 0.04, 0.5]]);
  streetEdge(k, { lamps: 0.13, bench: 0.4 });
}

/** Three observatory domes stepping up planted terraces to one large telescope. */
function acaObservatory(lot: Lot): void {
  const k = setOut(lot, 28, rgb('#b8ab90'), rgb('#857a61'));
  const { f, s, X, Y, py, on, wc } = k;
  const wall = rgb('#e6dcc4'), rock = rgb('#a89a7e'), dome = rgb('#e9ebe8');
  grass(k, [-1, -1, 1, 0.96]);
  const h1 = k.by(0.06, 0.09, 0.12);
  f.rbox(s, X(-0.92), Y(-0.94), X(0.92), Y(0.3), py, h1, wc(rock), { top: wc(rgb('#7fa552')) });
  f.rbox(s, X(-0.74), Y(-0.92), X(0.7), Y(-0.1), py + h1, h1, wc(rock), { top: wc(rgb('#8cb05a')) });
  const y1 = py + h1, y2 = py + h1 * 2;
  // central stair up both levels
  const sw = k.by(0.05, 0.075, 0.1), ns = 5;
  for (const [vf, yb] of [[Y(0.3), py], [Y(-0.1), y1]]) for (let i = 0; i < ns; i++) f.rbox(s, -sw, vf + i * 0.022, sw, vf + (i + 1) * 0.022 - 0.001, yb + 0.004, h1 * (1 - i / ns) - 0.002, wc(rgb('#d6caad')));
  const obs = (x: number, yy: number, r: number, yb: number, h: number, az: number): void => {
    const u = X(x), v = Y(yy);
    const t = drum(k, u, v, r, yb, h, wall, rgb('#c9b98f'), { seg: 16, warm: true, frac: 0.46, every: 2 });
    f.dome(s, u, t, v, r * 0.97, wc(dome), 16, 6, 1);
    const c = Math.cos(az), q = Math.sin(az);
    // open shutter: dark slot with the telescope leaning out
    const ring3 = (a: number, w: number, o: number): V3 => [u + c * Math.cos(a) * (r + o) - q * w, t + Math.sin(a) * (r + o), v + q * Math.cos(a) * (r + o) + c * w];
    for (let i = 0; i < 4; i++) { const a = 0.35 + i * 0.27, b = a + 0.27, w = r * 0.17; f.quad(s, ring3(a, w, 0.005), ring3(a, -w, 0.005), ring3(b, -w, 0.005), ring3(b, w, 0.005), wc(rgb('#25303c'))); }
    bar(k, [u + c * r * 0.4, t + r * 0.55, v + q * r * 0.4], [u + c * r * 0.98, t + r * 1.12, v + q * r * 0.98], r * 0.12, rgb('#c9a23f'));
    if (on) f.box(k.e, u + c * r * 0.72, t + r * 0.83 - 0.02, v + q * r * 0.72, 0.012, 0.012, 0.012, rgb('#ffb347'), { e: 2.6 });
  };
  const S = Math.min(k.hu, k.hv);
  obs(0, -0.56, S * 0.31, y2, k.by(0.12, 0.17, 0.21), 0.7);
  obs(-0.66, 0.02, S * 0.17, y1, k.by(0.083, 0.117, 0.147), 1.9);
  obs(0.68, 0.04, S * 0.145, y1, k.by(0.073, 0.097, 0.127), 0.3);
  // lecture wing linking the big dome
  const w = blk(k, [-0.72, -0.86, 0.68, -0.52], 1, wall, rgb('#c9b98f'), { y: y2, floorH: 0.12, blind: [0] });
  flt(k, w, rgb('#b9ab8a'));
  door(k, 0, Y(-0.56) + S * 0.31 * 0.985, 0.03, 0.082, wall, { y: y2, arch: true, step: false });
  // garden: big armillary sundial and star-path
  const su = X(0.5), sv = Y(0.64), sr = k.t(0.055);
  f.cyl(s, su, py, sv, sr * 1.3, 0.016, wc(wall), 12); f.cyl(s, su, py + 0.016, sv, 0.012, 0.05, wc(wall), 8);
  detail(f, () => { for (const p of [0, 1]) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2, cy = py + 0.066 + sr; const q = (t: number): V3 => p ? [su + Math.cos(t) * sr, cy + Math.sin(t) * sr, sv] : [su + Math.cos(t) * sr, cy + Math.cos(t) * sr * 0.4, sv + Math.sin(t) * sr]; bar(k, q(a), q(b), 0.004, C.gold); } bar(k, [su - sr, py + 0.066 + sr * 0.3, sv], [su + sr, py + 0.066 + sr * 1.7, sv], 0.003, C.gold); });
  path(k, [-0.1, 0.52, 0.1, 0.95], rgb('#d8cba6'));
  trees(k, [[-0.84, 0.72, 0.8], [-0.48, 0.8, 0.6], [0.88, 0.8, 0.65]], true);
  streetEdge(k, { lamps: 0.14, bench: -0.4 });
}

/** Riding academy: a great timber riding hall, a stable court with half-doors and a fenced arena with jumps. */
function acaRiding(lot: Lot): void {
  const k = setOut(lot, 29, rgb('#b99e74'), rgb('#86704b'));
  const { f, s, X, Y, py, on, wc } = k;
  const wall = rgb('#ddd0ae'), beam = rgb('#5d4632'), roof = rgb('#7b5240'), green = rgb('#3c5f49');
  grass(k, [-1, -1, 1, 0.96], rgb('#7fa84c'));
  const hall = blk(k, [-0.96, -0.94, 0.22, -0.2], 1, wall, beam, { floorH: 0.15, cornice: false, blind: [0, 2, 3] });
  const h = k.by(0.2, 0.3, 0.38), rt = gab(k, hall, h, roof, { ridgeU: true, ov: 0.026 });
  // braced frame on the long wall, clerestory lantern on the ridge
  detail(f, () => { const n = k.by(4, 6, 8); for (let i = 0; i <= n; i++) f.box(s, hall.u0 + 0.008 + ((hall.w - 0.016) * i) / n, py, hall.v1 + 0.004, 0.012, 0.15, 0.016, wc(beam)); f.rbox(s, hall.u0, hall.v1 + 0.003, hall.u1, hall.v1 + 0.0105, py + 0.07, 0.008, wc(beam)); });
  strip(k, hall.um, hall.v1, 0, 1, hall.w - 0.03, py + 0.09, py + 0.136, k.by(8, 12, 16), dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.24 : 0, 0.0025);
  f.rbox(s, hall.u0 + hall.w * 0.2, hall.vm - 0.036, hall.u1 - hall.w * 0.2, hall.vm + 0.036, rt - 0.03, 0.05, wc(wall));
  f.gable(s, hall.um, rt + 0.02, hall.vm, hall.w * 0.6 + 0.024, 0.1, 0.036, wc(roof), true, 0.008);
  f.face(s, hall.u1, hall.vm, 1, 0, -k.t(0.056), k.t(0.056), py + 0.004, py + 0.13, wc(green), 0, 0.0095);
  // stables: two low ranges round a yard
  const stab = (q: Rect, face: 0 | 1): void => {
    const b = blk(k, q, 1, wall, beam, { floorH: 0.095, cornice: false, blind: [0, 1, 2, 3] });
    gab(k, b, k.by(0.05, 0.075, 0.095), roof, { ridgeU: face === 0 });
    const L = face === 0 ? b.w : b.d, n = Math.max(3, Math.round(L / k.by(0.075, 0.1, 0.12)));
    for (let i = 0; i < n; i++) { const t = -L / 2 + ((i + 0.5) * L) / n; const cu = face === 0 ? b.um : b.u0, cv = face === 0 ? b.v1 : b.vm, nu = face === 0 ? 0 : -1, nv = face === 0 ? 1 : 0; f.face(s, cu, cv, nu, nv, t - 0.02, t + 0.02, py + 0.004, py + 0.042, wc(green), 0, 0.0095); f.face(s, cu, cv, nu, nv, t - 0.02, t + 0.02, py + 0.044, py + 0.076, wc(rgb('#2d2620')), 0, 0.0095); }
  };
  path(k, [0.3, -0.7, 0.72, 0.2], rgb('#cbb289'));
  stab([0.28, -0.96, 0.98, -0.7], 0);
  const sb = blk(k, [0.72, -0.66, 0.98, 0.2], 1, wall, beam, { floorH: 0.095, cornice: false, wFrac: 0.3 }); gab(k, sb, k.by(0.05, 0.075, 0.095), roof, { ridgeU: false });
  // clock cupola over the stable range
  const cu = X(0.5), cy = py + 0.095 + k.by(0.04, 0.06, 0.08);
  f.box(s, cu, cy, Y(-0.83), 0.056, 0.07, 0.056, wc(C.white)); clockFace(f, cu, Y(-0.83) + 0.028, 0, 1, cy + 0.045, 0.02, on); f.hip(s, cu, cy + 0.07, Y(-0.83), 0.078, 0.078, 0.05, wc(rgb('#4f7f73')));
  // arena
  const au0 = X(-0.94), au1 = X(0.6), av0 = Y(0.06), av1 = Y(0.86);
  f.rbox(s, au0, av0, au1, av1, py + 0.002, 0.012, wc(rgb('#d9bd88')));
  for (const v of [av0, av1]) rail(k, au0, au1, v, py + 0.013, 0.042, C.white);
  detail(f, () => {
    for (const u of [au0, au1]) for (const y of [0.022, 0.05]) f.rbox(s, u - 0.0025, av0 + 0.004, u + 0.0025, av1 - 0.004, py + y, 0.005, wc(C.white));
    ['#d8432f', '#2f6fb0', '#e8b43a'].forEach((c, i) => { const u = au0 + (au1 - au0) * (0.22 + i * 0.28), v = (av0 + av1) / 2 + (i % 2 ? 0.08 : -0.06) * k.hv; for (const a of [-1, 1]) f.box(s, u, py + 0.014, v + a * k.t(0.045), 0.008, 0.05, 0.008, wc(C.white)); for (const y of [0.028, 0.046]) f.rbox(s, u - 0.003, v - k.t(0.041), u + 0.003, v + k.t(0.041), py + y, 0.007, wc(rgb(c))); });
  });
  if (!k.boarded) detail(f, () => {
    for (const [t, w, c] of [[0.36, 0.3, '#7a4a2c'], [0.68, 0.72, '#3a2f28'], [0.86, 0.3, '#b98a5a']] as const) {
      const u = au0 + (au1 - au0) * t, v = av0 + (av1 - av0) * w, col = rgb(c);
      f.box(s, u, py + 0.036, v, 0.05, 0.022, 0.018, col); for (const a of [-1, 1]) for (const b of [-1, 1]) f.box(s, u + a * 0.02, py + 0.014, v + b * 0.006, 0.006, 0.022, 0.005, col);
      f.quad(s, [u + 0.018, py + 0.05, v + 0.005], [u + 0.027, py + 0.05, v + 0.005], [u + 0.038, py + 0.078, v + 0.005], [u + 0.03, py + 0.078, v + 0.005], col); f.box(s, u + 0.032, py + 0.052, v, 0.01, 0.026, 0.009, col); f.box(s, u + 0.042, py + 0.068, v, 0.02, 0.011, 0.009, col);
    }
  });
  if (on) f.box(k.e, hall.u1 + 0.014, py + 0.14, hall.vm, 0.01, 0.016, 0.02, C.glow, { e: 2.7 });
  trees(k, [[0.84, 0.5, 0.85], [0.84, 0.84, 0.7]]);
  streetEdge(k, { lamps: 0.66 });
}

/** Art academy: stepped studio blocks with huge raked north windows, a sculpture court and a mural wall. */
function acaArt(lot: Lot): void {
  const k = setOut(lot, 30, rgb('#c4beb0'), rgb('#8f8a7e'));
  const { f, s, X, Y, py, on, wc } = k;
  const trim = rgb('#36424c');
  const gl = dayGlassTint(C.glass, COOL_LIT, on, 0.14);
  const xs = [[-0.98, -0.36], [-0.34, 0.28], [0.3, 0.92]];
  const cs = ['#e9e3d4', '#d5653c', '#e3b54a'].map(rgb);
  xs.forEach(([x0, x1], i) => {
    const y1 = [-0.02, 0.18, -0.14][i], fl = [2, 3, 2][i];
    const b = blk(k, [x0, -0.94, x1, y1], fl, cs[i], trim, { cornice: false, blind: [0, 1, 3], wFrac: 0.7 });
    const h = k.by(0.12, 0.18, 0.23);
    // raked studio light: glass slope facing the street, solid back
    const vk = b.v0 + b.d * 0.42;
    f.quad(s, [b.u0, b.top, b.v1], [b.u1, b.top, b.v1], [b.u1, b.top + h, vk], [b.u0, b.top + h, vk], wc(trim));
    f.quad(s, [b.u1, b.top, b.v0], [b.u0, b.top, b.v0], [b.u0, b.top + h, vk], [b.u1, b.top + h, vk], wc(rgb('#7d8b90')));
    f.tri(s, [b.u1, b.top, b.v1], [b.u1, b.top, b.v0], [b.u1, b.top + h, vk], wc(cs[i]));
    f.tri(s, [b.u0, b.top, b.v0], [b.u0, b.top, b.v1], [b.u0, b.top + h, vk], wc(cs[i]));
    const n = k.by(3, 4, 5), L = Math.hypot(h, b.v1 - vk), nv = h / L, ny = (b.v1 - vk) / L;
    for (let c = 0; c < n; c++) for (let r = 0; r < 2; r++) {
      const a = b.u0 + 0.008 + ((b.w - 0.016) * c) / n + 0.004, z = b.u0 + 0.008 + ((b.w - 0.016) * (c + 1)) / n - 0.004;
      const P2 = (u: number, t: number): V3 => [u, b.top + h * t + ny * 0.005, b.v1 + (vk - b.v1) * t + nv * 0.005];
      f.quad(k.g, P2(a, 0.05 + r * 0.47), P2(z, 0.05 + r * 0.47), P2(z, 0.47 + r * 0.47), P2(a, 0.47 + r * 0.47), gl, on ? 0.2 + 0.02 * ((c + r) % 2) : 0);
    }
    if (i === 1) {
      door(k, b.um, b.v1, 0.045, 0.09, trim);
      if (on) f.box(k.e, b.um, py + 0.112, b.v1 + 0.02, 0.12, 0.008, 0.01, C.glow, { e: 2.7 });
      // painted mural on the visible flank
      ['#2f7fa8', '#e8b43a', '#f1ead8', '#3f9b6c'].forEach((c, j) => f.face(s, b.u1, b.v1 - 0.16 * k.hv, 1, 0, -0.12 * k.hv + j * 0.06 * k.hv, -0.12 * k.hv + (j + 1) * 0.06 * k.hv - 0.002, py + 0.05 + (j % 2) * 0.03, py + 0.24 + (j % 3) * 0.02, wc(rgb(c)), 0, 0.0095));
    }
  });
  // sculpture court: abstract pieces on plinths
  grass(k, [-0.98, 0.24, -0.44, 0.94]);
  const pl = (x: number, y: number): [number, number, number] => { const u = X(x), v = Y(y); f.box(s, u, py, v, k.t(0.07), 0.034, k.t(0.07), wc(rgb('#f2eee4'))); return [u, py + 0.034, v]; };
  let [u, y, v] = pl(-0.7, 0.56);
  const q = k.t(0.045);
  for (let i = 0; i < 4; i++) f.box(s, u + (i % 2 ? 0.006 : -0.006), y + i * q, v, q * (1 - i * 0.12), q - 0.002, q * (1 - i * 0.12), wc(cs[(i + 1) % 3]), { rotY: i * 0.5 });
  [u, y, v] = pl(0.16, 0.62);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, b = ((i + 1) / 10) * Math.PI * 2, r = k.t(0.06); bar(k, [u + Math.cos(a) * r, y + r + Math.sin(a) * r, v], [u + Math.cos(b) * r, y + r + Math.sin(b) * r, v], 0.01, rgb('#2f7fa8'), false); }
  [u, y, v] = pl(0.64, 0.4);
  f.cyl(s, u, y, v, k.t(0.022), k.t(0.06), wc(rgb('#8a6d4a')), 8, k.t(0.012)); f.cyl(s, u, y + k.t(0.06), v, k.t(0.012), k.t(0.05), wc(rgb('#8a6d4a')), 8, k.t(0.03)); f.dome(s, u, y + k.t(0.11), v, k.t(0.03), wc(rgb('#8a6d4a')), 8, 3, 0.8);
  detail(f, () => { for (let i = 0; i < 3; i++) { const eu = X(-0.24 + i * 0.12), ev = Y(0.84); bar(k, [eu - 0.014, py, ev], [eu, py + 0.07, ev - 0.006], 0.0025, rgb('#8a6240'), false); bar(k, [eu + 0.014, py, ev], [eu, py + 0.07, ev - 0.006], 0.0025, rgb('#8a6240'), false); f.rbox(s, eu - 0.018, ev - 0.004, eu + 0.018, ev, py + 0.03, 0.032, wc(cs[i])); } });
  trees(k, [[-0.88, 0.82, 0.65], [0.9, 0.84, 0.6]]);
  streetEdge(k, { lamps: 0.34, bench: 0.5, bikes: -0.36 });
}

/** Flight academy: an arched hangar with its doors open, a glazed control tower, and training planes on a marked apron. */
function acaFlight(lot: Lot): void {
  const k = setOut(lot, 31, rgb('#9c9e9b'), rgb('#74777a'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const wall = rgb('#d9d4c4'), blue = rgb('#2f6fa3'), tin = rgb('#a9b4b8');
  // hangar, open front
  const hu0 = X(-0.98), hu1 = X(0.22), hv0 = Y(-0.96), hv1 = Y(-0.06), hh = k.by(0.09, 0.13, 0.16), ar = k.by(0.17, 0.25, 0.32);
  f.rbox(s, hu0, hv0, hu1, hv1, py, hh, wc(wall));
  vault(k, hu0 - 0.008, hu1 + 0.008, hv0 - 0.004, hv1 + 0.02, py + hh, ar, wc(tin), wc(wall));
  detail(f, () => { for (let i = 1; i < 5; i++) { const v = hv0 + ((hv1 - hv0) * i) / 5; for (let j = 0; j < 12; j++) { const a = Math.PI - (j / 12) * Math.PI, b = Math.PI - ((j + 1) / 12) * Math.PI, um = (hu0 + hu1) / 2, r = (hu1 - hu0) / 2 + 0.012; bar(k, [um + Math.cos(a) * r, py + hh + Math.sin(a) * (ar + 0.004), v], [um + Math.cos(b) * r, py + hh + Math.sin(b) * (ar + 0.004), v], 0.005, blue); } } });
  const hw = (hu1 - hu0) / 2, hm = (hu0 + hu1) / 2;
  const mouth = hh + ar * 0.42;
  f.face(s, hm, hv1 + 0.02, 0, 1, -hw * 0.72, hw * 0.72, py + 0.004, py + mouth, wc(rgb('#39434a')), 0, 0.004);
  if (on) f.face(k.e, hm, hv1 + 0.02, 0, 1, -hw * 0.6, hw * 0.6, py + mouth - 0.022, py + mouth - 0.012, C.glow, 2.7, 0.0065);
  for (const a of [-1, 1]) for (const j of [0, 1]) f.rbox(s, hm + a * hw * (0.74 + j * 0.1) - hw * 0.08, hv1 + 0.022 + j * 0.008, hm + a * hw * (0.74 + j * 0.1) + hw * 0.08, hv1 + 0.029 + j * 0.008, py, mouth, wc(blue));
  sign(k, hm, hv1 + 0.02, hw * 1.0, py + mouth + 0.014, k.by(0.026, 0.036, 0.044), blue);
  // classrooms and control tower
  const cl = blk(k, [0.28, -0.96, 0.98, -0.36], 2, wall, blue, { winH: 0.06, wFrac: 0.76 }); flt(k, cl, C.gravel);
  const tu = X(0.62), tv = Y(-0.24), th = k.by(0.4, 0.54, 0.66), tr = k.t(0.055);
  f.cyl(s, tu, py, tv, tr, th, wc(wall), 8);
  for (let i = 1; i < 4; i++) f.cyl(s, tu, py + (th * i) / 4, tv, tr + 0.008, 0.014, wc(blue), 8);
  f.cyl(s, tu, py + th, tv, tr * 1.0, 0.03, wc(wall), 8, tr * 1.55);
  f.cyl(k.g, tu, py + th + 0.03, tv, tr * 1.4, k.t(0.05), dayGlassTint(C.glass, COOL_LIT, on, 0.14), 8, tr * 1.62, undefined, on ? 0.21 : 0);
  f.cyl(s, tu, py + th + 0.03 + k.t(0.05), tv, tr * 1.75, 0.016, wc(rgb('#e8edea')), 8);
  f.cyl(m, tu, py + th + 0.046 + k.t(0.05), tv, 0.004, 0.09, P.steel, 6); f.box(s, tu, py + th + 0.05 + k.t(0.05), tv + tr * 0.6, 0.05, 0.018, 0.012, wc(rgb('#d8432f')));
  // apron markings
  detail(f, () => { f.rbox(s, X(-0.94), Y(0.86), X(0.94), Y(0.86) + 0.008, py, 0.0045, rgb('#e8c53a')); for (const x of [-0.6, 0, 0.6]) f.rbox(s, X(x) - 0.003, Y(0.3), X(x) + 0.003, Y(0.855), py, 0.004, rgb('#e8c53a')); });
  // training planes, nose to the street
  const plane = (x: number, yv: number, c: RGB, sc: number): void => {
    const u = X(x), v = Y(yv), L = k.by(0.1, 0.17, 0.21) * sc, y = py + 0.03 * sc + 0.008;
    f.rbox(s, u - L * 0.09, v - L * 0.42, u + L * 0.09, v + L * 0.42, y, L * 0.17, wc(C.white));
    f.quad(s, [u - L * 0.09, y + L * 0.17, v - L * 0.42], [u - L * 0.09, y, v - L * 0.42], [u - L * 0.03, y + L * 0.13, v - L * 0.86], [u - L * 0.03, y + L * 0.17, v - L * 0.86], wc(C.white));
    f.quad(s, [u + L * 0.09, y, v - L * 0.42], [u + L * 0.09, y + L * 0.17, v - L * 0.42], [u + L * 0.03, y + L * 0.17, v - L * 0.86], [u + L * 0.03, y + L * 0.13, v - L * 0.86], wc(C.white));
    f.quad(s, [u - L * 0.09, y + L * 0.17, v - L * 0.42], [u - L * 0.03, y + L * 0.17, v - L * 0.86], [u + L * 0.03, y + L * 0.17, v - L * 0.86], [u + L * 0.09, y + L * 0.17, v - L * 0.42], wc(c));
    f.rbox(k.g, u - L * 0.075, v - L * 0.2, u + L * 0.075, v + L * 0.16, y + L * 0.17, L * 0.085, dayGlassTint(C.glass, COOL_LIT, on, 0.14));
    f.rbox(s, u - L * 0.82, v - L * 0.13, u + L * 0.82, v + L * 0.13, y + L * 0.255, L * 0.035, wc(c));
    f.rbox(s, u - L * 0.3, v - L * 0.88, u + L * 0.3, v - L * 0.72, y + L * 0.135, L * 0.025, wc(c));
    f.rbox(s, u - L * 0.014, v - L * 0.9, u + L * 0.014, v - L * 0.7, y + L * 0.172, L * 0.2, wc(c));
    f.cyl(s, u, y + L * 0.02, v + L * 0.425, L * 0.022, L * 0.1, wc(P.steelDark), 6);
    f.rbox(m, u - L * 0.2, v + L * 0.45, u + L * 0.2, v + L * 0.462, y + L * 0.06, L * 0.03, P.steelDark);
    for (const a of [-1, 1]) f.box(s, u + a * L * 0.12, py, v + L * 0.1, L * 0.035, 0.03 * sc + 0.01, L * 0.05, P.steelDark);
    f.box(s, u, py, v + L * 0.34, L * 0.03, 0.03 * sc + 0.009, L * 0.04, P.steelDark);
  };
  if (!k.boarded) { plane(-0.6, 0.48, rgb('#d8432f'), 1); plane(0, 0.48, rgb('#e8b43a'), 1); plane(0.6, 0.48, blue, 1); }
  // windsock and fuel tank
  f.cyl(m, X(0.94), py, Y(0.16), 0.005, 0.2, P.steel, 6);
  bar(k, [X(0.94), py + 0.196, Y(0.16)], [X(0.94) - 0.07, py + 0.182, Y(0.16)], 0.012, rgb('#ef7a2a'), false);
  grass(k, [0.28, -0.1, 0.44, 0.1]);
  streetEdge(k, { lamps: 0.32 });
}

/** Science academy as a cluster of leaning crystal shards round an atrium. */
function acaCrystal(lot: Lot): void {
  const k = setOut(lot, 32, rgb('#bcc0c0'), rgb('#7e8b90'));
  const { f, s, X, Y, py, on, wc } = k;
  const frame = wc(rgb('#e8eef0'));
  // a shard: irregular prism, base polygon up to a smaller shifted top, cut by a slanted cap
  const shard = (x: number, yv: number, r: number, h: number, du: number, dv: number, tint: RGB, seg = 5, rot = 0): void => {
    const u = X(x), v = Y(yv), gl = dayGlassTint(tint, COOL_LIT, on, 0.14);
    const B: V3[] = [], T: V3[] = [];
    for (let i = 0; i < seg; i++) {
      const a = rot + (i / seg) * Math.PI * 2, rr = r * (0.86 + 0.14 * ((i * 2) % 3));
      B.push([u + Math.cos(a) * rr, py + 0.004, v + Math.sin(a) * rr]);
      T.push([u + du + Math.cos(a) * rr * 0.62, py + h * (0.84 + 0.16 * Math.cos(a - 1)), v + dv + Math.sin(a) * rr * 0.62]);
    }
    const ap: V3 = [u + du * 1.12, py + h * 1.14, v + dv * 1.12];
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg, mid = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      const nb = k.by(3, 4, 5);
      for (let b = 0; b < nb; b++) {
        const p0 = mid(B[i], T[i], b / nb), q0 = mid(B[j], T[j], b / nb), p1 = mid(B[i], T[i], (b + 1) / nb), q1 = mid(B[j], T[j], (b + 1) / nb);
        const c = shade(gl, 0.92 + 0.08 * ((i + b) % 3)), ee = on ? ((i * 2 + b) % 4 === 1 ? 0.15 : 0.222) : 0;
        f.tri(k.g, q0, p0, p1, c, ee); f.tri(k.g, q0, p1, q1, shade(c, 1.08), ee);
      }
      f.tri(k.g, T[j], T[i], ap, shade(gl, 1.12), on ? 0.222 : 0);
      bar(k, B[i], T[i], 0.005, rgb('#e8eef0')); bar(k, T[i], T[j], 0.0056, rgb('#e8eef0')); bar(k, T[i], ap, 0.0047, rgb('#e8eef0'));
    }
  };
  const S = Math.min(k.hu, k.hv), H = k.by(0.5, 0.72, 0.9);
  shard(-0.12, -0.42, S * 0.36, H, S * 0.05, S * 0.04, rgb('#7fb4c4'), 6, 0.3);
  shard(0.56, -0.5, S * 0.27, H * 0.72, S * 0.09, -S * 0.02, rgb('#8fa8d0'), 5, 0.1);
  shard(-0.64, -0.6, S * 0.24, H * 0.6, -S * 0.07, -S * 0.03, rgb('#86c0b0'), 5, 0.8);
  shard(-0.52, 0.16, S * 0.22, H * 0.42, -S * 0.05, S * 0.05, rgb('#9a9fd0'), 5, 0.4);
  shard(0.42, 0.1, S * 0.24, H * 0.36, S * 0.06, S * 0.05, rgb('#7fb4c4'), 5, 1.1);
  // entrance slit and reflecting pool
  const dv = Y(-0.42) + S * 0.36;
  f.rbox(s, -k.t(0.05), dv - 0.03, k.t(0.05), dv + 0.03, py, 0.12, frame);
  door(k, 0, dv + 0.03, 0.034, 0.09, rgb('#e8eef0'));
  if (on) f.box(k.e, 0, py + 0.12, dv + 0.02, k.t(0.09), 0.008, 0.014, rgb('#9fe6ff'), { e: 2.8 });
  basin(k, [-0.96, 0.6, -0.2, 0.92], rgb('#dfe4e4'), 0.012);
  detail(f, () => { for (let i = 0; i < 4; i++) { const u = X(-0.84 + i * 0.17), h = 0.04 + 0.02 * (i % 3); f.cyl(s, u, py + 0.014, Y(0.76), 0.012, h, wc(rgb('#a9c6d2')), 5, 0.004); } });
  grass(k, [0.24, 0.56, 0.96, 0.94]);
  trees(k, [[0.38, 0.76, 0.55], [0.62, 0.8, 0.65], [0.86, 0.74, 0.55], [0.92, 0.3, 0.5]]);
  streetEdge(k, { lamps: 0.12, bikes: 0.5 });
}

/** Grove academy: three stoas round an old olive grove, with a semicircular teaching bench and a small round pavilion (ancient Greek gymnasium tradition). */
function acaGrove(lot: Lot): void {
  const k = setOut(lot, 33, rgb('#d3bf94'), rgb('#a08a5e'));
  const { f, s, X, Y, py, on, wc } = k;
  const marble = rgb('#eee4cb'), tile = rgb('#bb6a42'), ochre = rgb('#d8ab62'), blue = rgb('#3d6d94');
  grass(k, [-0.62, -0.52, 0.62, 0.42], rgb('#93a955'));
  const ch = k.by(0.14, 0.18, 0.21), dp = k.by(0.07, 0.12, 0.16);
  // back stoa: two storeys of columns
  const bk = box(k, [-0.98, -0.98, 0.98, -0.72], py, ch + 0.054, ochre);
  const v1 = bk.v1 + dp;
  cols(k, bk.u0 + 0.012, bk.u1 - 0.012, bk.v1, dp, ch, k.by(8, 11, 14), marble);
  const by = py + ch + 0.054;
  f.rbox(s, bk.u0 + 0.004, v1 - 0.004, bk.u1 - 0.004, v1 + 0.0125, by, 0.02, wc(blue));
  const rf: Bx = { ...bk, v1: v1 + 0.012, top: by + 0.02, vm: (bk.v0 + v1 + 0.012) / 2, d: v1 + 0.012 - bk.v0 };
  f.rbox(s, bk.u0 - 0.004, bk.v0 - 0.004, bk.u1 + 0.004, v1 - 0.0045, by + 0.0005, 0.0195, wc(marble));
  gab(k, rf, k.by(0.07, 0.11, 0.14), tile, { ridgeU: true, wall: marble });
  // side stoas: colonnade facing the grove
  for (const a of [-1, 1]) {
    const o = X(0.98), i = X(0.98) - k.by(0.11, 0.2, 0.28), z0 = v1 + 0.038, z1 = Y(0.5);
    const u0 = a < 0 ? -o : i, u1 = a < 0 ? -i : o, hh = ch * 0.8;
    const bw = (o - i) * 0.45;
    f.rbox(s, a < 0 ? -o + 0.006 : o - bw, z0 + 0.003, a < 0 ? -o + bw : o - 0.006, z1 - 0.003, py + 0.0105, hh + 0.01, wc(ochre));
    f.rbox(s, u0, z0 - 0.004, u1, z1 + 0.004, py, 0.01, wc(rgb('#cdbd97')));
    const n = k.by(5, 7, 9), r = k.t(0.013), cu = a < 0 ? -i - r * 1.4 : i + r * 1.4;
    for (let j = 0; j < n; j++) f.cyl(s, cu, py + 0.01, z0 + r * 1.4 + ((z1 - z0 - r * 2.8) * j) / (n - 1), r, hh - 0.004, wc(marble), 8, r * 0.86);
    f.rbox(s, u0 - 0.004, z0 - 0.006, u1 + 0.004, z1 + 0.006, py + hh + 0.006, 0.026, wc(marble));
    const B: Bx = { u0, v0: z0, u1, v1: z1, y: py, top: py + hh + 0.032, um: (u0 + u1) / 2, vm: (z0 + z1) / 2, w: u1 - u0, d: z1 - z0, wall: wc(marble), trim: wc(marble) };
    gab(k, B, k.by(0.05, 0.08, 0.1), tile, { ridgeU: false, wall: marble });
  }
  // exedra bench, olive trees, sand path
  const ev = Y(-0.06), er = k.by(0.1, 0.17, 0.23);
  oval(k, 0, ev, er * 0.98, er * 0.98, py + 0.01, rgb('#e2d0a2'), 20, 1);
  ring(k, 0, ev, er, er + k.t(0.024), Math.PI * 1.02, Math.PI * 1.98, 12, py + 0.002, 0.03, wc(marble), wc(marble), { rows: 0, inRows: 0 });
  ring(k, 0, ev, er + k.t(0.024) + 0.001, er + k.t(0.034), Math.PI * 1.02, Math.PI * 1.98, 12, py + 0.002, 0.066, wc(marble), wc(marble), { rows: 0, inRows: 0 });
  if (!k.boarded) for (const [x, y, z] of [[-0.44, -0.3, 1], [0.44, -0.32, 0.9], [-0.46, 0.2, 0.85], [0.46, 0.18, 1]]) {
    const u = X(x), v = Y(y), q = k.t(z * 0.05);
    f.cyl(s, u, py + 0.006, v, q * 0.2, q * 1.5, wc(rgb('#7c6a50')), 6, q * 0.14);
    for (const [a, b, c, w] of [[0, 1.3, 0, 1], [0.6, 1.1, 0.2, 0.7], [-0.5, 1.2, -0.4, 0.75]]) f.dome(s, u + a * q, py + b * q, v + c * q, q * w, rgb(w === 1 ? '#8fa27a' : '#7d9468'), w === 1 ? 7 : w === 0.7 ? 6 : 5, 3, w);
  }
  // round pavilion by the gate
  const pu = X(-0.6), pv = Y(0.74), pr = k.t(0.06);
  f.cyl(s, pu, py, pv, pr * 1.3, 0.012, wc(marble), 14); f.cyl(s, pu, py + 0.012, pv, pr * 0.55, 0.1, wc(ochre), 10);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; f.cyl(s, pu + Math.cos(a) * pr, py + 0.012, pv + Math.sin(a) * pr, 0.008, 0.1, wc(marble), 6); }
  f.cyl(s, pu, py + 0.112, pv, pr * 1.22, 0.02, wc(marble), 14); f.cyl(s, pu, py + 0.132, pv, pr * 1.26, k.t(0.045), wc(tile), 14, 0.006);
  path(k, [-0.08, 0.3, 0.08, 0.96], rgb('#e2d0a2'), 0.0115);
  // wrestling ground / palaestra sand and standing lamps
  f.rbox(s, X(0.3), Y(0.6), X(0.94), Y(0.9), py, 0.007, wc(rgb('#e7d4a4')));
  for (const a of [-1, 1]) { const u = a * X(0.14), v = Y(0.62); f.cyl(s, u, py, v, 0.008, 0.1, wc(rgb('#8a6d3b')), 6, 0.005); f.cyl(s, u, py + 0.1, v, 0.008, 0.016, wc(rgb('#8a6d3b')), 8, 0.02); if (on) f.cyl(k.e, u, py + 0.116, v, 0.012, 0.026, rgb('#ffa23c'), 6, 0.002, undefined, 2.7); }
}

/** Robotics academy: a glass test arena under a yellow gantry with a giant robot arm, beside a dark lab block. */
function acaRobotics(lot: Lot): void {
  const k = setOut(lot, 34, rgb('#a9adae'), rgb('#6e767b'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const dark = rgb('#4a545d'), pale = rgb('#e4e7e6'), org = rgb('#ef7d22'), yel = rgb('#f0c02f');
  // lab: stacked trays with cantilevers
  const a = gbox(k, [-0.96, -0.94, 0.94, -0.46], py, 0.14, 1, pale, { base: C.teal });
  const b = gbox(k, [-0.98, -0.96, 0.6, -0.3], a.top + 0.012, 0.13, 1, dark, {}); f.rbox(s, b.u0, b.v0, b.u1, b.v1, a.top, 0.012, wc(org));
  const c = gbox(k, [-0.5, -0.94, 0.96, -0.4], b.top + 0.012, 0.13, 1, pale, { base: C.teal }); f.rbox(s, c.u0, c.v0, c.u1, c.v1, b.top, 0.012, wc(org));
  const ry = flt(k, c, rgb('#5f6a70')); plant(k, c, ry, -0.4);
  for (const x of [0.2, 0.44, 0.68]) f.rbox(s, X(x), c.v0 + 0.05, X(x) + k.t(0.05), c.v1 - 0.05, ry, 0.012, wc(rgb('#27405f')));
  // arena floor with maze and obstacle course
  const u0 = X(-0.94), u1 = X(0.5), v0 = Y(-0.18), v1 = Y(0.72);
  f.rbox(s, u0, v0, u1, v1, py, 0.012, wc(rgb('#5c666d')), { top: wc(rgb('#7e888d')) });
  detail(f, () => {
    const g = k.by(0.045, 0.075, 0.1);
    for (let i = 0; i * g < u1 - u0 - 0.02; i++) f.rbox(s, u0 + 0.01 + i * g, v0 + 0.01, u0 + 0.013 + i * g, v1 - 0.01, py + 0.012, 0.0035, wc(rgb('#a9b4b8')));
    for (const [x, y, w, d, h] of [[-0.8, 0.5, 0.2, 0.02, 0.03], [-0.7, 0.3, 0.02, 0.16, 0.03], [-0.5, 0.54, 0.16, 0.02, 0.03], [0.16, 0.46, 0.12, 0.12, 0.02], [0.2, 0.5, 0.06, 0.06, 0.045]]) f.rbox(s, X(x), Y(y), X(x + w), Y(y + d), py + 0.0165, h, wc(yel));
  });
  // small rovers
  if (!k.boarded) for (const [x, y, cl] of [[-0.62, 0.62, 0], [-0.16, 0.56, 1], [0.3, 0.2, 0]]) { const u = X(x), v = Y(y); f.box(s, u, py + 0.022, v, 0.036, 0.014, 0.026, cl ? org : C.white); f.box(s, u, py + 0.0165, v, 0.04, 0.012, 0.03, C.iron); f.box(m, u, py + 0.036, v, 0.004, 0.018, 0.004, P.steel); f.box(s, u, py + 0.052, v, 0.014, 0.008, 0.01, C.iron); }
  // gantry frame
  const gh = k.by(0.26, 0.36, 0.44), gw = k.by(0.012, 0.018, 0.022);
  for (const u of [u0 + gw, u1 - gw]) for (const v of [v0 + gw, v1 - gw]) f.box(s, u, py + 0.012, v, gw * 2, gh, gw * 2, wc(yel));
  for (const v of [v0 + gw, v1 - gw]) f.rbox(s, u0 - 0.004, v - gw * 1.12, u1 + 0.004, v + gw * 1.12, py + 0.012 + gh, gw * 1.6, wc(yel));
  const bx = u0 + (u1 - u0) * 0.62;
  f.rbox(s, bx - gw * 1.4, v0 - 0.002, bx + gw * 1.4, v1 + 0.002, py + 0.0125 + gh + gw * 1.6, gw * 1.7, wc(rgb('#d99a20')));
  f.box(s, bx, py + gh - 0.02, (v0 + v1) / 2 + 0.05, k.t(0.05), 0.05, k.t(0.05), wc(dark));
  bar(k, [bx, py + gh - 0.02, (v0 + v1) / 2 + 0.05], [bx, py + gh * 0.55, (v0 + v1) / 2 + 0.05], 0.003, C.iron);
  // robot arm on a turntable
  const au = u0 + (u1 - u0) * 0.3, av = v0 + (v1 - v0) * 0.36, q = k.by(0.6, 1, 1.25);
  f.cyl(s, au, py + 0.012, av, 0.07 * q, 0.03 * q, wc(dark), 12); f.cyl(s, au, py + 0.012 + 0.03 * q, av, 0.05 * q, 0.06 * q, wc(org), 12);
  const j0: V3 = [au, py + 0.012 + 0.1 * q, av], j1: V3 = [au - 0.05 * q, py + 0.012 + 0.29 * q, av], j2: V3 = [au + 0.15 * q, py + 0.012 + 0.25 * q, av + 0.06 * q], j3: V3 = [au + 0.18 * q, py + 0.012 + 0.16 * q, av + 0.07 * q];
  bar(k, j0, j1, 0.026 * q, org, false); bar(k, j1, j2, 0.02 * q, org, false); bar(k, j2, j3, 0.012 * q, dark, false);
  for (const [j, r] of [[j0, 0.036], [j1, 0.034], [j2, 0.026]] as Array<[V3, number]>) f.box(s, j[0], j[1] - r * q, j[2], r * 2 * q, r * 2 * q, r * 2.3 * q, wc(dark));
  if (on) { f.box(k.e, j3[0], j3[1] - 0.018 * q, j3[2], 0.02 * q, 0.012, 0.02 * q, rgb('#7fe8ff'), { e: 2.8 }); for (const v of [v0 + gw, v1 - gw]) f.box(k.e, (u0 + u1) / 2, py + gh, v, (u1 - u0) * 0.5, 0.008, 0.008, rgb('#fff1cf'), { e: 2.7 }); }
  door(k, X(0.74), a.v1, 0.04, 0.09, org);
  // charging lawn and yard
  grass(k, [0.62, -0.1, 0.96, 0.6]); trees(k, [[0.8, 0.06, 0.6], [0.8, 0.42, 0.65]]);
  parking(k, X(-0.6), X(0.1), Y(0.88), py, 4);
  streetEdge(k, { lamps: 0.72, bikes: 0.5, flag: 0.62 });
}

// ============================================================================
// UNIVERSITIES
// ============================================================================

/** Twin cloister courts with a tall chapel-style hall between them, its spire over the gate range (English collegiate Gothic). */
function uniCloister(lot: Lot): void {
  const k = setOut(lot, 35, rgb('#c5b48e'), rgb('#94855f'));
  const { f, s, X, Y, py, on, wc } = k;
  const stone = rgb('#d9c596'), trim = rgb('#efe3c0'), slate = rgb('#6b7680');
  const o: BlockOpts = { cornice: false, wFrac: 0.44, winH: 0.07 }, rh = k.by(0.07, 0.1, 0.13);
  const R = (q: Rect, ridgeU: boolean, h = rh, fl = 2): Bx => { const b = blk(k, q, fl, stone, trim, o); gab(k, b, h, slate, { ridgeU }); return b; };
  R([-0.98, -0.98, 0.98, -0.72], true);
  R([-0.98, -0.718, -0.76, 0.418], false); R([0.76, -0.718, 0.98, 0.418], false);
  const fr = R([-0.98, 0.42, 0.98, 0.7], true);
  // great hall down the middle, taller, with buttresses and lancets
  const h = blk(k, [-0.17, -0.716, 0.17, 0.418], 2, stone, trim, { ...o, floorH: 0.15, blind: [0, 1, 2, 3] });
  gab(k, h, k.by(0.13, 0.2, 0.26), slate, { ridgeU: false });
  talls(k, h, [1, 3], py + 0.06, py + 0.27, k.by(0.1, 0.13, 0.17), { arch: true, warm: true, frac: 0.42, trim });
  detail(f, () => { const n = Math.max(3, Math.round(h.d / k.by(0.1, 0.13, 0.17))); for (const a of [-1, 1]) for (let i = 0; i <= n; i++) f.box(s, a < 0 ? h.u0 - 0.012 : h.u1 + 0.012, py, h.v0 + 0.012 + ((h.d - 0.024) * i) / n, 0.024, 0.24, 0.018, wc(trim)); });
  // courts
  for (const a of [-1, 1]) { const q: Rect = a < 0 ? [-0.68, -0.62, -0.27, 0.32] : [0.27, -0.62, 0.68, 0.32]; grass(k, q); const cu = X((q[0] + q[2]) / 2), cv = Y(-0.15); if (a < 0) { f.cyl(s, cu, py, cv, k.t(0.03), 0.024, wc(trim), 8); f.cyl(k.g, cu, py + 0.024, cv, k.t(0.024), 0.002, P.water, 8); } else if (!k.boarded) f.tree(cu, cv, k.t(0.62), 0.4, false, py); }
  // spire tower over the gate
  const hw = k.by(0.07, 0.105, 0.135), tv = fr.v1 - hw * 0.8, tt = py + k.by(0.44, 0.58, 0.7);
  const y1 = tow(k, 0, tv, hw, py, tt, stone, trim, { bands: 3, slits: 3 });
  crenels(k, { u0: -hw, u1: hw, v0: tv - hw, v1: tv + hw, y: py, top: tt, um: 0, vm: tv, w: hw * 2, d: hw * 2, wall: stone, trim }, y1, trim, 0.02);
  f.cyl(s, 0, y1, tv, hw * 0.8, 0.05, wc(stone), 8); f.cyl(s, 0, y1 + 0.05, tv, hw * 0.86, k.by(0.3, 0.42, 0.52), wc(slate), 8, 0.003);
  f.cyl(k.m, 0, y1 + 0.04 + k.by(0.3, 0.42, 0.52), tv, 0.003, 0.05, P.gold, 4, 0.001);
  for (const a of [-1, 1]) for (const b of [-1, 1]) f.cyl(s, a * hw * 0.86, y1 + 0.03, tv + b * hw * 0.86, 0.013, k.t(0.08), wc(trim), 4, 0);
  door(k, 0, tv + hw, hw * 0.52, 0.12, trim, { arch: true });
  if (on) for (const a of [-1, 1]) f.box(k.e, a * hw * 0.78, py + 0.1, tv + hw + 0.01, 0.014, 0.024, 0.014, C.glow, { e: 2.7 });
  // front walks and garden
  grass(k, [-0.98, 0.76, -0.14, 0.94]); grass(k, [0.14, 0.76, 0.98, 0.94]);
  trees(k, [[-0.84, 0.85, 0.42], [-0.44, 0.85, 0.4], [0.44, 0.85, 0.4], [0.84, 0.85, 0.42]]);
  for (const x of [-0.6, 0.6]) roofChimney(k, X(x), fr.vm, fr.top + rh * 0.5, 0.034, rh * 0.5 + 0.06, wc(stone), wc(trim));
  streetEdge(k, { lamps: 0.12, bikes: 0.6 });
}

/** Red-brick quadrangle with a striped free-standing campanile and a green crossed by diagonal paths. */
function uniBrickQuad(lot: Lot): void {
  const k = setOut(lot, 36, rgb('#c3ab8c'), rgb('#917a5c'));
  const { f, s, X, Y, py, on, wc } = k;
  const brick = rgb('#a54a34'), trim = rgb('#ecdcb6'), roof = rgb('#6f8f84');
  const o: BlockOpts = { wFrac: 0.5, winH: 0.068 };
  const back = blk(k, [-0.98, -0.98, 0.98, -0.62], 3, brick, trim, o); man(k, back, k.by(0.07, 0.1, 0.12), roof);
  const l = blk(k, [-0.98, -0.618, -0.66, 0.5], 2, brick, trim, o); hip(k, l, k.by(0.07, 0.1, 0.13), roof);
  const r = blk(k, [0.66, -0.618, 0.98, 0.1], 2, brick, trim, o); hip(k, r, k.by(0.07, 0.1, 0.13), roof);
  // rounded lecture theatre at the end of the right wing
  const dr = k.by(0.1, 0.18, 0.25), du = X(0.98) - dr, dv = Y(0.12) + dr * 0.7;
  const dt = drum(k, du, dv, dr, py, k.by(0.18, 0.2, 0.22), brick, trim, { seg: 16, rows: 1, warm: true, winH: 0.7, frac: 0.5 });
  f.cyl(s, du, dt, dv, dr * 1.04, k.by(0.05, 0.08, 0.1), wc(roof), 16, dr * 0.2);
  // central gable with rose window
  const c = blk(k, [-0.24, -0.96, 0.24, -0.52], 3, brick, trim, { y: py - 0.003, cornice: false, blind: [1, 3] }); gab(k, c, k.by(0.12, 0.18, 0.23), roof, { ridgeU: false, wall: brick });
  const rr = c.w * 0.17, ry = c.top + c.w * 0.18;
  const gl = dayGlassTint(C.glass, WARM_LIT, on, 0.14);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2, p = (t: number, q: number, z: number): V3 => [c.um + Math.cos(t) * q, ry + Math.sin(t) * q, c.v1 + z]; f.tri(s, p(0, 0, 0.0045), p(a, rr * 1.25, 0.0045), p(b, rr * 1.25, 0.0045), wc(trim)); f.tri(k.g, p(0, 0, 0.0085), p(a, rr, 0.0085), p(b, rr, 0.0085), gl, on ? 0.3 : 0); }
  arcade(k, c.u0, c.u1, c.v1, k.by(0.045, 0.07, 0.09), 0.1, trim, roof, k.by(0.08, 0.11, 0.14));
  // green with diagonal walks
  grass(k, [-0.58, -0.36, 0.58, 0.9]);
  const px = X(0.5), y0 = Y(-0.3), y1 = Y(0.84), w = k.t(0.016), yy = py + 0.0125;
  for (const a of [-1, 1]) { const A: V3 = [-a * px, yy + (a > 0 ? 0 : 0.003), y1], B: V3 = [a * px, yy + (a > 0 ? 0 : 0.003), y0]; const L = Math.hypot(B[0] - A[0], B[2] - A[2]), nx = (-(B[2] - A[2]) / L) * w, nz = ((B[0] - A[0]) / L) * w; const q: V3[] = [[A[0] + nx, A[1], A[2] + nz], [B[0] + nx, B[1], B[2] + nz], [B[0] - nx, B[1], B[2] - nz], [A[0] - nx, A[1], A[2] - nz]]; if (a > 0) f.quad(s, q[0], q[1], q[2], q[3], wc(rgb('#d9c59c'))); else f.quad(s, q[0], q[1], q[2], q[3], wc(rgb('#d9c59c'))); }
  // campanile, banded brick and stone
  const hw = k.by(0.052, 0.075, 0.095), tu = X(-0.36), tv = Y(0.66), th = k.by(0.6, 0.86, 1.05);
  f.rbox(s, tu - hw * 1.3, tv - hw * 1.3, tu + hw * 1.3, tv + hw * 1.3, py, 0.03, wc(trim));
  const nb = 9;
  for (let i = 0; i < nb; i++) f.rbox(s, tu - hw + (i % 2 ? 0.002 : 0), tv - hw + (i % 2 ? 0.002 : 0), tu + hw - (i % 2 ? 0.002 : 0), tv + hw - (i % 2 ? 0.002 : 0), py + 0.03 + (th * i) / nb, th / nb, wc(i % 2 ? trim : brick));
  const ty = py + 0.03 + th;
  clocks(k, tu, tv, hw, ty - hw * 0.9, hw * 0.6);
  f.box(s, tu, ty, tv, hw * 2.5, 0.016, hw * 2.5, wc(trim));
  const b2 = belfry(k, tu, tv, hw * 0.94, ty + 0.016, k.t(0.09), brick); pyr(k, tu, b2, tv, hw * 1.2, k.t(0.12), roof);
  trees(k, [[0.1, 0.72, 0.6], [0.44, 0.34, 0.65], [-0.42, 0.06, 0.6], [0.84, 0.82, 0.7]]);
  streetEdge(k, { lamps: 0.5, bench: 0.2, bikes: 0.7, flag: -0.8 });
}

/** Brutalist campus: board-marked concrete terraces stepping up like a ziggurat, joined by raised walkways to round stair towers. */
function uniZiggurat(lot: Lot): void {
  const k = setOut(lot, 37, rgb('#aba89f'), rgb('#7b7970'));
  const { f, s, X, Y, py, on, wc } = k;
  const con = rgb('#bdb7a8'), dk = rgb('#8f897b');
  grass(k, [-1, 0.42, 1, 0.96]);
  const n = k.by(4, 5, 6), h = k.by(0.1, 0.115, 0.125), y1 = 0.32, y0 = -0.94;
  for (let i = 0; i < n; i++) {
    const t = i / n, v1 = y1 - (y1 - y0) * t * 0.8, x = 0.94 - i * 0.03;
    const b = gbox(k, [-x, y0, 0.62 - i * 0.02, v1], py + i * h, h - 0.024, 1, dk, { warm: true, pitch: k.by(0.07, 0.1, 0.13), e: 0.2, sides: [0, 1, 2, 3] });
    f.rbox(s, b.u0 - 0.012, b.v0 - 0.006, b.u1 + 0.012, b.v1 + 0.024, b.top, 0.024, wc(con), { top: wc(rgb('#cbc5b6')) });
    // planted parapet and vertical fins
    f.rbox(s, b.u0, b.v1 + 0.008, b.u1, b.v1 + 0.0225, b.top + 0.024, 0.02, wc(con), { top: wc(rgb('#6f9a4a')) });
    detail(f, () => { const m = k.by(5, 7, 9); for (let j = 0; j <= m; j++) f.box(s, b.u0 + 0.01 + ((b.w - 0.02) * j) / m, b.y + 0.001, b.v1 + 0.008, 0.012, h - 0.026, 0.02, wc(con)); });
  }
  const top = py + n * h;
  // round stair towers on the right with walkways back to the terraces
  for (const [x, y, e, r] of [[0.84, -0.7, 0.2, 0.05], [0.84, 0.1, -0.12, 0.05]]) {
    const u = X(x), v = Y(y), rr = k.t(r), th = top - py + e;
    f.cyl(s, u, py, v, rr, th, wc(con), 12); f.cyl(s, u, py + th, v, rr * 1.12, 0.02, wc(dk), 12);
    f.face(k.g, u + rr * 0.97, v, 1, 0, -rr * 0.2, rr * 0.2, py + 0.04, py + th - 0.04, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.222 : 0, 0.004);
    const lv = y < 0 ? n - 2 : 1, wy = py + lv * h + 0.004;
    f.rbox(s, X(0.5), v - 0.026, u - rr * 0.6, v + 0.026, wy - 0.002, 0.02, wc(con)); f.rbox(s, X(0.62), v + 0.02, u - rr * 0.6, v + 0.0255, wy + 0.018, 0.028, wc(dk));
  }
  // service shafts at the top
  for (const x of [-0.5, 0.1]) f.rbox(s, X(x), Y(-0.92), X(x) + k.t(0.07), Y(-0.92) + k.t(0.06), top + 0.0, k.t(0.11), wc(con));
  door(k, X(-0.16), Y(0.32), 0.056, 0.072, con, { col: rgb('#c9582c') });
  if (on) f.box(k.e, X(-0.16), py + 0.079, Y(0.32) + 0.024, 0.14, 0.006, 0.01, C.glow, { e: 2.7 });
  // sunken forum: concentric square steps
  for (let i = 0; i < 3; i++) { const q = 0.24 - i * 0.07; f.rbox(s, X(0.54 - q), Y(0.7 - q), X(0.54 + q), Y(0.7 + q), py + 0.004, 0.034 - i * 0.0 + (i ? -0.0 : 0) - (2 - i) * 0.01, wc(i % 2 ? dk : con)); }
  f.box(s, X(0.54), py + 0.03, Y(0.7), k.t(0.03), k.t(0.11), k.t(0.03), wc(rgb('#c9582c')), { rotY: 0.5 });
  path(k, [-0.24, 0.38, -0.08, 0.96], rgb('#c7c1b1'));
  trees(k, [[-0.84, 0.7, 0.75], [-0.5, 0.8, 0.65], [0.12, 0.78, 0.5], [0.92, 0.9, 0.55]]);
  streetEdge(k, { lamps: 0.34, bikes: -0.4 });
}

/** Research ring: a floating glass ring of laboratories on slim legs, with a round lecture hall in the wooded middle. */
function uniRing(lot: Lot): void {
  const k = setOut(lot, 38, rgb('#c3c6c2'), rgb('#8b9292'));
  const { f, s, X, Y, py, on, wc } = k;
  const white = rgb('#eef0ec'), S = Math.min(k.hu, k.hv);
  grass(k, [-1, -1, 1, 0.96], rgb('#74a84c'));
  const ro = S * 0.86, ri = S * 0.58, cv = -0.03 * k.hv, y0 = py + k.by(0.08, 0.1, 0.12), N = 32, h = k.by(0.2, 0.24, 0.28);
  ring(k, 0, cv, ri, ro, 0, Math.PI * 2, N, y0, h, wc(white), wc(rgb('#6d93a8')), { rows: 2, inRows: 2, frac: 0.92, e: 0.2 });
  for (const [r, y] of [[ro, 0], [ro, h / 2], [ro, h]]) ring(k, 0, cv, r - 0.02, r + 0.014, 0, Math.PI * 2, N, y0 + y - 0.006, 0.012, wc(white), wc(white), { rows: 0, inRows: 0 });
  f.cyl(s, 0, y0 - 0.0005, cv, 0.001, 0.001, wc(white), 3);
  // solar roof wedges
  detail(f, () => { for (let i = 0; i < N; i += 2) { const a = ((i + 0.12) / N) * Math.PI * 2, b = ((i + 0.88) / N) * Math.PI * 2, p = (r: number, t: number): V3 => [Math.cos(t) * r, y0 + h + 0.0045, cv + Math.sin(t) * r]; f.quad(s, p(ro - 0.035, b), p(ro - 0.035, a), p(ri + 0.02, a), p(ri + 0.02, b), wc(rgb('#27466b'))); } });
  for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * Math.PI * 2; for (const r of [ro - 0.03, ri + 0.03]) f.cyl(s, Math.cos(a) * r, py + 0.004, cv + Math.sin(a) * r, 0.009, y0 - py, wc(white), 6); }
  // two glazed entrance cores under the ring
  for (const a of [Math.PI / 2, Math.PI * 1.5, 0]) { const r = (ro + ri) / 2; f.box(k.g, Math.cos(a) * r, py + 0.004, cv + Math.sin(a) * r, k.t(0.11), y0 - py - 0.006, k.t(0.11), dayGlassTint(C.teal, WARM_LIT, on, 0.14), { e: on ? 0.22 : 0 }); }
  if (on) f.box(k.e, 0, y0 - 0.012, cv + ro - 0.04, k.t(0.12), 0.008, 0.01, C.glow, { e: 2.7 });
  // lecture drum with a tilted copper lid, trees round it
  const lr = S * 0.24, lh = k.by(0.17, 0.22, 0.26);
  const t = drum(k, 0, cv, lr, py, lh, rgb('#c08a52'), white, { seg: 18, rows: 1, frac: 0.6, winH: 0.75, warm: true });
  f.cyl(s, 0, t, cv, lr * 1.12, 0.02, wc(white), 18); f.cyl(s, 0, t + 0.02, cv, lr * 1.0, k.t(0.045), wc(rgb('#c77a45')), 18, lr * 0.5); f.cyl(k.g, 0, t + 0.02 + k.t(0.045), cv, lr * 0.44, 0.016, dayGlassTint(C.glass, WARM_LIT, on, 0.14), 12, lr * 0.3, undefined, on ? 0.222 : 0);
  if (!k.boarded) for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.4; f.tree(Math.cos(a) * S * 0.42, cv + Math.sin(a) * S * 0.42, k.by(0.32, 0.52, 0.7), k.r(i), i % 2 === 0, py); }
  path(k, [-0.08, 0.3, 0.08, 0.95]);
  trees(k, [[-0.9, -0.9, 0.7], [0.92, -0.9, 0.7], [-0.9, 0.86, 0.55], [0.9, 0.86, 0.55]]);
  streetEdge(k, { lamps: 0.16, bikes: 0.5 });
  void X; void Y;
}

/** One skyscraper of learning: a Gothic limestone tower stepping back floor by floor, with low halls at its feet (1920s American setback Gothic). */
function uniTower(lot: Lot): void {
  const k = setOut(lot, 39, rgb('#bcb29b'), rgb('#8b826c'));
  const { f, s, Y, py, on, wc } = k;
  const st = rgb('#d6c8a4'), trim = rgb('#efe5c8'), slate = rgb('#6c7c80');
  grass(k, [-1, 0.34, 1, 0.95]);
  // low halls
  for (const a of [-1, 1]) { const b = blk(k, a < 0 ? [-0.98, -0.86, -0.42, 0.2] : [0.42, -0.86, 0.98, 0.2], 2, st, trim, { cornice: false, wFrac: 0.46 }); gab(k, b, k.by(0.09, 0.14, 0.18), slate, { ridgeU: false, wall: st }); }
  // stepped tower with full-height piers
  const T = [[0.44, 0.62, k.by(4, 5, 5)], [0.35, 0.5, k.by(3, 4, 4)], [0.26, 0.38, k.by(2, 3, 4)]] as const;
  const cy = -0.32; let y = py;
  const S = Math.min(k.hu, k.hv) - 0.06;
  T.forEach(([hx, hy, fl], i) => {
    const hu = hx * S, hv = hy * S * 0.86, vm = Y(cy);
    const b = blkR(k, [-hu, vm - hv, hu, vm + hv], fl, st, trim, { y, cornice: false, wFrac: 0.42, winH: 0.074, bayW: k.by(0.075, 0.1, 0.12) });
    const pr = (u: number, v: number, w: number, e: number): void => { f.box(s, u, b.y, v, w, b.top - b.y + e, w, wc(trim)); f.hip(s, u, b.top + e, v, w * 1.15, w * 1.15, w * 2.4, wc(i === 2 ? C.copper : trim)); };
    for (const a of [-1, 1]) for (const c of [-1, 1]) pr(a * hu, vm + c * hv, k.t(0.034), 0.03);
    const m = k.by(1, 2, 2);
    for (let j = 1; j <= m; j++) for (const c of [-1, 1]) { pr(-hu + (2 * hu * j) / (m + 1), vm + c * hv, k.t(0.02), 0.02); pr(c * hu, vm - hv + (2 * hv * j) / (m + 1), k.t(0.0202), 0.02); }
    parapet(f, b.u0 + 0.004, b.v0 + 0.004, b.u1 - 0.004, b.v1 - 0.004, b.top, 0.018, 0.012, wc(trim));
    y = b.top;
  });
  // crown lantern and spire
  const r = S * 0.15, vm = Y(cy);
  const t = drum(k, 0, vm, r, y, k.by(0.1, 0.15, 0.18), st, trim, { seg: 8, rows: 1, warm: true, winH: 0.78, frac: 0.5, e: 0.22 });
  f.cyl(s, 0, t, vm, r * 1.05, k.by(0.16, 0.24, 0.3), wc(C.copper), 8, 0.004);
  if (on) f.box(k.e, 0, t + k.by(0.16, 0.24, 0.3) - 0.004, vm, 0.016, 0.02, 0.016, rgb('#ffd98a'), { e: 2.8 });
  f.cyl(k.m, 0, t + k.by(0.16, 0.24, 0.3) + 0.01, vm, 0.003, 0.05, P.gold, 4, 0.001);
  // tall entrance arch in a projecting porch
  const pv = vm + 0.62 * S * 0.86, ph = k.by(0.2, 0.26, 0.3), pw = k.by(0.075, 0.12, 0.15);
  f.rbox(s, -pw, pv - 0.01, pw, pv + 0.05, py, ph, wc(trim)); f.gable(s, 0, py + ph, pv + 0.02, pw * 2, 0.06, pw * 0.9, wc(trim), false, 0.004);
  archFace(f, k.g, 0, pv + 0.05, 0, 1, 0, pw * 0.56, py + 0.1, py + ph + 0.01, dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.3 : 0, 0.005);
  door(k, 0, pv + 0.05, pw * 0.4, 0.085, st);
  path(k, [-0.1, 0.32, 0.1, 0.95]);
  trees(k, [[-0.84, 0.6, 0.7], [-0.5, 0.72, 0.6], [0.5, 0.72, 0.6], [0.84, 0.6, 0.75], [-0.26, 0.8, 0.4], [0.26, 0.8, 0.4]]);
  streetEdge(k, { lamps: 0.16, flag: 0.3, bench: -0.6 });
}

/** Engineering school: a slim lab tower in an exposed white space-frame, a raked lecture theatre and a structures-testing yard. */
function uniEngineering(lot: Lot): void {
  const k = setOut(lot, 40, rgb('#b3b5b0'), rgb('#7e8380'));
  const { f, s, m, X, Y, py, on, wc } = k;
  const brick = rgb('#b4522f'), white = rgb('#e9ebe6');
  // red-tile podium with raked theatre cantilevered to the street
  const p = blk(k, [-0.96, -0.94, 0.5, 0.1], 2, brick, white, { wFrac: 0.7, winH: 0.05, blind: [0] }); const ry = flt(k, p, rgb('#a24a2c'), 0.016);
  // patent-glazed diagonal skylights on the podium
  const wv = p.v1 - p.d * 0.36;
  for (let i = 0; i < k.by(3, 5, 6); i++) { const n = k.by(3, 5, 6), w = (p.w * 0.6) / n, u = p.u0 + p.w * 0.36 + (i + 0.5) * w; f.gable(k.g, u, ry, (p.v0 + p.d * 0.1 + wv) / 2, w * 0.92, wv - p.v0 - p.d * 0.1, w * 0.5, dayGlassTint(C.glass, COOL_LIT, on, 0.14), false, 0); }
  // lecture theatre wedge
  const tq = [X(-0.24), p.v1 + 0.001, X(0.3), Y(0.42)], y0 = py + 0.1, yb = py + 0.21, th = 0.11;
  const pr = (u: number): V3[] => [[u, y0, tq[1]], [u, yb, tq[3]], [u, yb + th, tq[3]], [u, y0 + th + 0.03, tq[1]]];
  const A = pr(tq[0]), B = pr(tq[2]);
  f.quad(s, A[0], A[1], A[2], A[3], wc(brick)); f.quad(s, B[1], B[0], B[3], B[2], wc(brick)); f.quad(s, A[1], B[1], B[2], A[2], wc(brick)); f.quad(s, A[3], A[2], B[2], B[3], wc(rgb('#c9643f'))); f.quad(s, A[0], B[0], B[1], A[1], shade(wc(brick), 0.7));
  strip(k, (tq[0] + tq[2]) / 2, tq[3], 0, 1, (tq[2] - tq[0]) * 0.86, yb + 0.03, yb + 0.085, k.by(3, 5, 6), dayGlassTint(C.glass, WARM_LIT, on, 0.14), on ? 0.22 : 0);
  for (const u of [tq[0] + 0.02, tq[2] - 0.02]) f.cyl(s, u, py, tq[3] - 0.03, 0.01, 0.2, wc(white), 8);
  // lab tower with exoskeleton
  const q: Rect = [-0.92, -0.9, -0.42, -0.34], fl = k.by(5, 6, 7), fh = k.by(0.105, 0.12, 0.13);
  const tb = gbox(k, q, ry, fl * fh, fl, white, { base: rgb('#5f8fa0'), e: 0.212 });
  f.rbox(s, tb.u0 - 0.012, tb.v0 - 0.012, tb.u1 + 0.012, tb.v1 + 0.012, tb.top, 0.016, wc(white));
  const e = 0.016;
  for (let i = 0; i < fl; i += 1) {
    const a = ry + i * fh, b = ry + (i + 1) * fh, d = i % 2 ? 1 : -1;
    bar(k, [tb.um - (d * tb.w) / 2, a, tb.v1 + e], [tb.um + (d * tb.w) / 2, b, tb.v1 + e], 0.006, brick, false);
    bar(k, [tb.u1 + e, a, tb.vm - (d * tb.d) / 2], [tb.u1 + e, b, tb.vm + (d * tb.d) / 2], 0.006, brick, false);
  }
  for (const a of [-1, 1]) f.box(s, a < 0 ? tb.u0 : tb.u1 + e, ry, tb.v1 + e, 0.018, fl * fh + 0.05, 0.018, wc(white)); f.box(s, tb.u1 + e, ry, tb.v0, 0.018, fl * fh + 0.05, 0.018, wc(white));
  f.rbox(s, tb.u0 + tb.w * 0.2, tb.v0 + tb.d * 0.2, tb.u1 - tb.w * 0.3, tb.v1 - tb.d * 0.3, tb.top + 0.016, 0.07, wc(brick)); f.cyl(m, tb.um, tb.top + 0.086, tb.vm - tb.d * 0.05, 0.005, 0.14, P.steel, 6);
  if (on) f.box(k.e, tb.um, tb.top + 0.226, tb.vm - tb.d * 0.05, 0.014, 0.014, 0.014, rgb('#ff5a3c'), { e: 2.8 });
  // structures yard: a test truss bridge, wind turbine blade and pipe rack
  const yu0 = X(0.58), yu1 = X(0.98);
  f.rbox(s, yu0, Y(-0.94), yu1, Y(0.3), py, 0.006, wc(rgb('#8f9693')));
  const bv = Y(-0.34), L = (yu1 - yu0) * 0.9, u0 = yu0 + (yu1 - yu0) * 0.05, hh = k.by(0.05, 0.08, 0.1);
  for (const v of [bv - k.t(0.03), bv + k.t(0.03)]) { bar(k, [u0, py + 0.05, v], [u0 + L, py + 0.05, v], 0.005, rgb('#e8b43a'), false); bar(k, [u0 + L * 0.12, py + 0.05 + hh, v], [u0 + L * 0.88, py + 0.05 + hh, v], 0.005, rgb('#e8b43a'), false); for (let i = 0; i < 6; i++) bar(k, [u0 + (L * i) / 6, py + 0.05 + (i % 2 ? hh : 0), v], [u0 + (L * (i + 1)) / 6, py + 0.05 + (i % 2 ? 0 : hh), v], 0.0035, rgb('#e8b43a'), false); }
  for (const u of [u0, u0 + L]) f.box(s, u, py + 0.006, bv, 0.022, 0.04, k.t(0.08), wc(rgb('#a9a79c')));
  const wu = X(0.8), wv2 = Y(-0.76), wh = k.by(0.34, 0.46, 0.56); f.cyl(s, wu, py + 0.006, wv2, 0.01, wh, wc(white), 8, 0.006); f.box(s, wu, py + wh, wv2 + 0.006, 0.018, 0.018, 0.034, wc(white));
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5, R = k.t(0.09); bar(k, [wu, py + wh + 0.009, wv2 + 0.026], [wu + Math.cos(a) * R, py + wh + 0.009 + Math.sin(a) * R, wv2 + 0.026], 0.005, white, false); }
  detail(f, () => { for (let i = 0; i < 5; i++) f.rbox(s, yu0 + 0.02, Y(0.06) + i * 0.016, yu1 - 0.02, Y(0.06) + i * 0.016 + 0.012, py + 0.006, 0.012, wc(i % 2 ? rgb('#5f8fa0') : rgb('#c9ccc6'))); });
  door(k, X(-0.6), p.v1, 0.045, 0.085, white);
  grass(k, [-0.98, 0.5, -0.3, 0.95]); trees(k, [[-0.82, 0.72, 0.7], [-0.46, 0.76, 0.6], [0.88, 0.84, 0.55]]);
  parking(k, X(-0.16), X(0.6), Y(0.72), py, 2);
  streetEdge(k, { lamps: 0.7, bikes: -0.2 });
}

/** Botanical university: a great domed palm house in iron and glass, brick faculty wings and ordered planting beds (Victorian glasshouse tradition). */
function uniBotanical(lot: Lot): void {
  const k = setOut(lot, 41, rgb('#cdbd98'), rgb('#998a66'));
  const { f, s, X, Y, py, on, wc } = k;
  const brick = rgb('#a65c40'), trim = rgb('#f0e8d2'), iron = rgb('#eef2ec'), gc = rgb('#8fc0b0');
  const gl = dayGlassTint(gc, WARM_LIT, on, 0.14);
  for (const a of [-1, 1]) { const b = blk(k, a < 0 ? [-0.98, -0.98, -0.5, -0.3] : [0.5, -0.98, 0.98, -0.3], 2, brick, trim, { wFrac: 0.5 }); hip(k, b, k.by(0.08, 0.12, 0.15), rgb('#6d7f86')); door(k, b.um, b.v1, 0.028, 0.08, trim, { arch: true }); }
  const S = Math.min(k.hu, k.hv), R = S * 0.4, cv = Y(-0.46), bh = k.by(0.09, 0.12, 0.15);
  // low barrel wings of the palm house, then the big dome
  const wz: Rect = [X(-0.47), cv - R * 0.4, X(0.47), cv + R * 0.4];
  f.cyl(s, 0, py, cv, R * 1.03, 0.026, wc(trim), 20);
  f.cyl(k.g, 0, py + 0.026, cv, R, bh, gl, 20, R, undefined, on ? 0.26 : 0);
  f.cyl(s, 0, py + 0.026 + bh, cv, R * 1.03, 0.014, wc(iron), 20);
  f.dome(k.g, 0, py + 0.04 + bh, cv, R * 0.98, gl, 20, 6, 0.86, on ? 0.28 : 0);
  const DY = py + 0.04 + bh, dome = (t: number, a: number, o = 0.004): V3 => [Math.cos(a) * Math.cos(t) * (R * 0.98 + o), DY + Math.sin(t) * (R * 0.98 * 0.86 + o), cv + Math.sin(a) * Math.cos(t) * (R * 0.98 + o)];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; for (let j = 0; j < 4; j++) bar(k, dome(j * 0.36, a), dome((j + 1) * 0.36, a), 0.005, iron); bar(k, [Math.cos(a) * (R + 0.003), py + 0.026, cv + Math.sin(a) * (R + 0.003)], [Math.cos(a) * (R + 0.003), DY, cv + Math.sin(a) * (R + 0.003)], 0.005, iron); }
  detail(f, () => { for (const t of [0.4, 0.85]) for (let i = 0; i < 20; i++) bar(k, dome(t, (i / 20) * Math.PI * 2), dome(t, ((i + 1) / 20) * Math.PI * 2), 0.003, iron); });
  const dt = DY + R * 0.98 * 0.86;
  f.cyl(k.g, 0, dt - 0.012, cv, R * 0.2, 0.05, gl, 10, R * 0.2, undefined, on ? 0.28 : 0); f.dome(s, 0, dt + 0.038, cv, R * 0.23, wc(iron), 10, 3, 0.8); f.cyl(k.m, 0, dt + 0.038 + R * 0.17, cv, 0.004, 0.05, P.gold, 4, 0.001);
  void wz;
  // porch
  const pv = cv + R;
  f.rbox(k.g, -k.t(0.05), pv - 0.02, k.t(0.05), pv + 0.05, py + 0.004, 0.11, gl, { e: on ? 0.24 : 0 }); f.gable(k.g, 0, py + 0.114, pv + 0.015, k.t(0.1), 0.07, 0.04, gl, false, 0.004);
  door(k, 0, pv + 0.05, 0.03, 0.09, iron, { col: rgb('#3f6f58') });
  if (on) for (const a of [-1, 1]) f.box(k.e, a * k.t(0.062), py + 0.09, pv + 0.055, 0.012, 0.02, 0.012, C.glow, { e: 2.7 });
  // order beds: rows of coloured planting round a lily pond
  const hues = ['#c8455c', '#e8b43a', '#8a5fb0', '#e8762f', '#f0ead8', '#5f9a3c'].map(rgb);
  const nx = k.by(3, 4, 5);
  for (const a of [-1, 1]) for (let i = 0; i < nx; i++) for (let j = 0; j < 3; j++) {
    const w = 0.68 / nx, x0 = a < 0 ? -0.96 + i * w : 0.28 + i * w, y0 = 0.08 + j * 0.27;
    f.rbox(s, X(x0), Y(y0), X(x0 + w * 0.8), Y(y0 + 0.2), py, 0.014, wc(rgb('#6d8f45')), { top: wc(rgb('#6fa047')) });
    f.rbox(s, X(x0 + w * 0.14), Y(y0 + 0.045), X(x0 + w * 0.66), Y(y0 + 0.155), py + 0.014, 0.014, wc(shade(hues[(i + j * 2 + (a > 0 ? 3 : 0)) % 6], 0.8)), { top: wc(hues[(i + j * 2 + (a > 0 ? 3 : 0)) % 6]) });
  }
  basin(k, [-0.16, 0.42, 0.16, 0.76], trim, 0.014);
  detail(f, () => { for (const [x, y] of [[-0.08, 0.5], [0.06, 0.58], [-0.03, 0.68], [0.09, 0.7]]) f.cyl(s, X(x), py + 0.0165, Y(y), k.t(0.012), 0.003, rgb('#5f9a46'), 7); });
  trees(k, [[-0.72, -0.12, 0.6], [0.72, -0.12, 0.6]]);
  streetEdge(k, { lamps: 0.2, bench: 0.5, bikes: -0.6 });
}

/** Solar campus: teaching pavilions of different heights sheltered by one enormous photovoltaic canopy on tree-shaped columns. */
function uniSolar(lot: Lot): void {
  const k = setOut(lot, 42, rgb('#cfc8b6'), rgb('#989180'));
  const { f, s, X, Y, py, on, wc } = k;
  const cs = ['#c9703c', '#e4dcc6', '#6f9a8a', '#d9b04a', '#e4dcc6'].map(rgb);
  const ch = k.by(0.4, 0.54, 0.64), y = py;
  ([[-0.9, -0.88, -0.3, -0.24, 0.6], [-0.18, -0.9, 0.3, -0.36, 0.8], [0.42, -0.86, 0.9, -0.1, 0.5], [-0.88, -0.08, -0.34, 0.34, 0.42], [0.36, 0.04, 0.86, 0.36, 0.3]] as const).forEach(([a, b, c, d, h], i) => {
    const r = Math.max(1, Math.round((h * ch) / 0.12)), g = gbox(k, [a, b, c, d], y, h * ch, r, cs[i], { warm: i % 2 === 0, e: 0.212, pitch: k.by(0.07, 0.1, 0.13) });
    f.rbox(s, g.u0 - 0.008, g.v0 - 0.008, g.u1 + 0.008, g.v1 + 0.008, g.top, 0.014, wc(shade(cs[i], 1.04)), { top: wc(i % 2 ? C.sedum : rgb('#d8d0bc')) });
    if (i !== 1) f.rbox(s, g.u0 + g.w * 0.3, g.v0 + g.d * 0.3, g.u1 - g.w * 0.3, g.v1 - g.d * 0.3, g.top + 0.014, 0.02, wc(rgb('#6f9a4a')));
  });
  // canopy: open lattice with panel bays, gaps let light through
  const cq = [X(-0.98), Y(-0.98), X(0.98), Y(0.5)], nx = k.by(5, 7, 9), nz = k.by(4, 6, 7), cy = py + ch;
  const dx = (cq[2] - cq[0]) / nx, dz = (cq[3] - cq[1]) / nz;
  for (let i = 0; i <= nx; i++) f.rbox(s, cq[0] + i * dx - 0.006, cq[1] - 0.006, cq[0] + i * dx + 0.006, cq[3] + 0.006, cy, 0.022, wc(C.white));
  for (let j = 0; j <= nz; j++) f.rbox(s, cq[0] - 0.007, cq[1] + j * dz - 0.006, cq[2] + 0.007, cq[1] + j * dz + 0.006, cy + 0.003, 0.0165, wc(C.white));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if ((i * 5 + j * 3) % 7 === 2 || (i === Math.floor(nx / 2) && j > nz - 3)) continue;
    const a = cq[0] + i * dx + 0.012, b = cq[1] + j * dz + 0.012;
    f.rbox(s, a, b, a + dx - 0.024, b + dz - 0.024, cy + 0.0225, 0.007, wc(rgb('#3c5c86')), { top: wc((i + j) % 2 ? rgb('#234270') : rgb('#2b4d7f')) });
  }
  // branching columns
  for (const x of [-0.94, -0.24, 0.36, 0.94]) for (const v of [0.42]) {
    const u = X(x), w = Y(v), hy = py + ch * 0.5;
    f.cyl(s, u, py, w, 0.013, ch * 0.5, wc(C.white), 8, 0.01);
    for (const [a, b] of [[-1, -1], [1, -1], [0, 1]]) { const tu = Math.max(cq[0], Math.min(cq[2], u + a * k.t(0.09))); bar(k, [u, hy, w], [tu, cy + 0.002, Math.min(cq[3], w + b * k.t(0.05))], 0.006, C.white, false); }
  }
  for (const x of [-0.94, 0.94]) f.cyl(s, X(x), py, Y(-0.94), 0.013, ch, wc(C.white), 8);
  door(k, X(0.06), Y(-0.36), 0.04, 0.09, cs[0]);
  if (on) for (const x of [-0.24, 0.36]) f.cyl(k.e, X(x), py + ch * 0.42, Y(0.42), 0.019, 0.012, C.glow, 8, 0.019, undefined, 2.75);
  // forum steps, rain garden
  grass(k, [-0.98, 0.6, -0.2, 0.95]); basin(k, [0.3, 0.62, 0.9, 0.84], rgb('#d9d2bf'), 0.012);
  detail(f, () => { for (let i = 0; i < 6; i++) f.cyl(s, X(0.36 + i * 0.09), py + 0.014, Y(0.67 + (i % 2) * 0.1), 0.008, 0.03 + (i % 3) * 0.01, wc(rgb('#6f9a4a')), 5, 0.002); });
  for (let i = 0; i < 3; i++) f.rbox(s, X(-0.16), Y(-0.02) + i * 0.03, X(0.2), Y(-0.02) + (i + 1) * 0.03 - 0.001, py, 0.036 - i * 0.012, wc(cs[1]));
  trees(k, [[-0.84, 0.78, 0.65], [-0.54, 0.82, 0.55], [-0.3, 0.76, 0.5]]);
  streetEdge(k, { lamps: 0.12, bikes: 0.6 });
}

export const CIVIC_LEARNING2_CATALOG: readonly CivicStyleEntry[] = [
  entry('library', 'lib2_book_tower', 'Book-Stack Tower Library', 'Interwar Book Tower', libBookTower, 3),
  entry('library', 'lib2_treehouse', "Treehouse Children's Library", 'Timber Stilt Huts', libTreehouse, 3),
  entry('library', 'lib2_thatched_reading_room', 'Thatched Village Reading Room', 'English Thatched Cottage', libThatched, 1),
  entry('library', 'lib2_scriptorium', 'Abbey Scriptorium Library', 'Romanesque Cloister', libScriptorium, 1),
  entry('library', 'lib2_palazzo', 'Double-Loggia Palazzo Library', 'Venetian Renaissance', libPalazzo, 2),
  entry('library', 'lib2_open_books', 'Four Open Books Library', 'Late Modern Glass Towers', libOpenBooks, 4),
  entry('library', 'lib2_spiral_ramp', 'Spiral Ramp Library', 'Green-Roof Helix', libSpiral, 5),
  entry('library', 'lib2_giant_bookshelf', 'Book-Spine Wall Library', 'Playful Postmodern', libBookshelf, 4),
  entry('library', 'lib2_grass_cone', 'Grass Slope Library with Cone', 'Earth-Sheltered Modern', libGrassCone, 4),
  entry('school', 'sch2_flint_village', 'Flint Village School with Bellcote', 'English Village Flintwork', schVillage, 1),
  entry('school', 'sch2_verandah', 'Raised Verandah School', 'Queensland Timber', schVerandah, 2),
  entry('school', 'sch2_honeycomb', 'Honeycomb Classroom School', 'Hexagonal Cluster', schHoneycomb, 4),
  entry('school', 'sch2_roof_playground', 'Rooftop Playground School', 'Contemporary City School', schRoofPlay, 4),
  entry('school', 'sch2_ring_deck', 'Ring School with Roof Deck', 'Timber Oval', schRing, 5),
  entry('school', 'sch2_pencils', 'Giant Pencil Primary School', 'Playful Postmodern', schPencils, 4),
  entry('school', 'sch2_h_plan', 'Tall-Gabled City School', 'H-Plan Collegiate Brick', schHPlan, 2),
  entry('school', 'sch2_forest', 'Forest School Cabins', 'Timber A-Frame', schForest, 3),
  entry('high_school', 'hs2_stadium', 'Track and Field High School', 'Mid-Century Brick Campus', hsStadium, 3),
  entry('high_school', 'hs2_technical', 'Technical High School', 'Industrial Brick with North Lights', hsTechnical, 2),
  entry('high_school', 'hs2_performing_arts', 'Performing Arts High School', 'Fan-Shaped Theatre Modern', hsArts, 4),
  entry('high_school', 'hs2_collegiate_gothic', 'Castle-Tower High School', 'Collegiate Gothic', hsGothic, 2),
  entry('high_school', 'hs2_swim_hall', 'Swim Hall High School', 'Folded-Plate Modern', hsNatatorium, 4),
  entry('high_school', 'hs2_farm', 'Red Barn Farm High School', 'Gambrel Barn', hsFarm, 2),
  entry('high_school', 'hs2_finger_plan', 'Finger-Plan High School', 'Mid-Century Clerestory', hsFingers, 3),
  entry('high_school', 'hs2_vertical', 'Stacked Terrace High School', 'Vertical Campus', hsVertical, 5),
  entry('high_school', 'hs2_mission_patio', 'Palm Patio High School', 'Spanish Colonial Revival', hsMission, 2),
  entry('academy', 'ac2_naval', 'Naval Academy', 'Beaux-Arts Waterfront', acaNaval, 2),
  entry('academy', 'ac2_music', 'Music Conservatory', 'Copper-Roofed Recital Hall', acaMusic, 2),
  entry('academy', 'ac2_three_domes', 'Three-Dome Observatory Academy', 'Terraced Observatory', acaObservatory, 2),
  entry('academy', 'ac2_riding', 'Riding Academy', 'Timber Riding Hall', acaRiding, 1),
  entry('academy', 'ac2_art', 'Art Academy with Studio Skylights', 'North-Light Studios', acaArt, 3),
  entry('academy', 'ac2_flight', 'Flight Academy', 'Arched Hangar', acaFlight, 3),
  entry('academy', 'ac2_crystal', 'Crystal Science Academy', 'Faceted Glass', acaCrystal, 5),
  entry('academy', 'ac2_grove', 'Olive Grove Academy', 'Ancient Greek Stoa', acaGrove, 1),
  entry('academy', 'ac2_robotics', 'Robotics Academy', 'High-Tech Test Arena', acaRobotics, 5),
  entry('university', 'uni2_twin_cloister', 'Twin-Cloister University', 'English Collegiate Gothic', uniCloister, 2),
  entry('university', 'uni2_brick_quad', 'Brick Quad with Campanile', 'Red-Brick University', uniBrickQuad, 2),
  entry('university', 'uni2_ziggurat', 'Concrete Terrace Campus', 'Brutalist Ziggurat', uniZiggurat, 4),
  entry('university', 'uni2_research_ring', 'Research Ring University', 'Floating Ring', uniRing, 5),
  entry('university', 'uni2_tower', 'Tower of Learning', 'Setback Gothic Skyscraper', uniTower, 3),
  entry('university', 'uni2_engineering', 'Engineering School with Lab Tower', 'Exposed-Frame Modern', uniEngineering, 4),
  entry('university', 'uni2_botanical', 'Botanical University with Palm House', 'Victorian Glasshouse', uniBotanical, 2),
  entry('university', 'uni2_solar', 'Solar Canopy Campus', 'Net-Zero Canopy', uniSolar, 5),
];
