/**
 * 40 more factories and plants: water mills, climbing kilns, gravity breweries, thread and dye works, motor and tram
 * works, and clean medicine plants. Registered via this file's IND_WORKS2_CATALOG array.
 * Random salt band: 5200-5249. The first half of the file is the shared parts kit (walls, windows, roofs, yard
 * props), which `indDepots2.ts` also uses; every building below it is its own massing.
 *
 * Coordinates: `k.u(x)` / `k.v(x)` / `k.r(...)` turn lot shares (-1..1) into local metres just inside the lot line, so
 * one builder fits 1x1, 2x2, 3x3 and 2x1. Heights go through `k.h()`; yard props keep their real size and repeat.
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import {
  SIDE_N,
  barrelRibU,
  barrelRibV,
  car,
  clockFace,
  detail,
  hash01,
  keepColours,
  lampPost,
  parapet,
  pitchedRoof,
  weatherCol,
  type Frame,
  type Lot,
} from '../kit.ts';
import { crateStack, doorTrim, drums, rail, wallKit } from './civicTrim.ts';
import { archFace } from '../heroKit.ts';
import { lorry, propBarrel, propCart, propForklift, propPallet } from '../industrial.ts';
import { signBoard } from '../civicKit.ts';
import { COOL_LIT, dayGlassTint, emitLoft, emitStrut, rectRing, regularRing, type Pt2 } from '../world/shared.ts';
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';

/* ============================================================================================ */
/* Parts kit                                                                                    */
/* ============================================================================================ */

/** Yard slab top; every building starts here. */
export const Y0 = 0.008;
/** Local rect: u0, v0, u1, v1. */
export type R = [number, number, number, number];
/** 0 = +v (street), 1 = +u, 2 = -v, 3 = -u. */
export type Side = 0 | 1 | 2 | 3;

export interface K {
  f: Frame;
  hu: number;
  hv: number;
  /** Height scale: 1 on one tile, about 1.6 on a 3x3. */
  k: number;
  dead: boolean;
  on: boolean;
  seed: number;
  salt: number;
  u: (x: number) => number;
  v: (x: number) => number;
  h: (x: number) => number;
  r: (a: number, b: number, c: number, d: number) => R;
  c: (hex: string) => RGB;
}

export function mk(lot: Lot, salt: number): K {
  const dead = lot.abandoned || lot.damaged || lot.scorched;
  const { hu, hv } = lot;
  const kk = 0.7 + 0.6 * Math.min(hu, hv);
  const u = (x: number): number => x * (hu - 0.035);
  const v = (x: number): number => x * (hv - 0.035);
  return {
    f: lot.f, hu, hv, k: kk, dead, on: !dead && lot.lit > 0, seed: lot.tx * 31 + lot.ty * 57, salt,
    u, v,
    h: (x) => x * kk,
    r: (a, b, c, d) => [u(a), v(b), u(c), v(d)],
    c: (hex) => weatherCol(lot, rgb(hex)),
  };
}

/** Whole-lot slab. */
export function ground(k: K, hex: string): void {
  const col = k.c(hex);
  k.f.rbox(k.f.b.s, -k.hu + 0.02, -k.hv + 0.02, k.hu - 0.02, k.hv - 0.02, 0, Y0, shade(col, 0.85), { top: col });
}
/** Flat ground patch (lane, lawn, cobbles). `lv` stacks patches without z-fighting. */
export function zone(k: K, r: R, hex: string, lv = 1): void {
  k.f.flat(k.f.b.s, r[0], r[1], r[2], r[3], Y0 + 0.003 * lv, k.c(hex));
}
/** Evenly spaced positions between a0 and a1. */
export function along(a0: number, a1: number, spacing: number, fn: (a: number, i: number, n: number) => void): void {
  const n = Math.max(1, Math.round((a1 - a0) / spacing));
  for (let i = 0; i < n; i++) fn(a0 + ((i + 0.5) / n) * (a1 - a0), i, n);
}

/** Face quad on a wall, addressed by side, wall plane and absolute span along the wall. */
export function fc(k: K, bat: 's' | 'g' | 'm' | 'e', side: Side, w: number, a0: number, a1: number, y0: number, y1: number, col: RGB, off = 0.004, e = 0): void {
  const [nu, nv] = SIDE_N[side];
  const flip = side === 1 || side === 2;
  k.f.face(k.f.b[bat], side & 1 ? w : 0, side & 1 ? 0 : w, nu, nv, flip ? -a1 : a0, flip ? -a0 : a1, y0, y1, col, e, off);
}
/** Box standing proud of a wall. */
export function wb(k: K, side: Side, w: number, a0: number, a1: number, y0: number, y1: number, out: number, hex: string, top?: string): void {
  const s = k.f.b.s, o = { top: k.c(top ?? hex) };
  const lo = side === 0 || side === 1 ? w : w - out, hi = side === 0 || side === 1 ? w + out : w;
  if (side & 1) k.f.rbox(s, lo, a0, hi, a1, y0, y1 - y0, k.c(hex), o);
  else k.f.rbox(s, a0, lo, a1, hi, y0, y1 - y0, k.c(hex), o);
}
/** Wall plane and span of one side of a rect. */
export function edge(r: R, side: Side): [number, number, number] {
  return side === 0 ? [r[3], r[0], r[2]] : side === 1 ? [r[2], r[1], r[3]] : side === 2 ? [r[1], r[0], r[2]] : [r[0], r[1], r[3]];
}
export function box(k: K, r: R, y: number, h: number, hex: string, top?: string, metal = false): number {
  k.f.rbox(metal ? k.f.b.m : k.f.b.s, r[0], r[1], r[2], r[3], y, h, k.c(hex), top ? { top: k.c(top) } : {});
  return y + h;
}
export function inset(r: R, d: number): R {
  return [r[0] + d, r[1] + d, r[2] - d, r[3] - d];
}

/** Steady lamp / furnace accent; a dull housing on a dark lot. */
export function glow(k: K, u: number, y: number, v: number, su: number, sy: number, sv: number, hex: string, e = 2.8): void {
  if (k.on) k.f.box(k.f.b.e, u, y, v, su, sy, sv, rgb(hex), { e });
  else k.f.box(k.f.b.s, u, y, v, su, sy, sv, k.c('#77726a'));
}

/* ---- windows and doors ---- */
export interface WO {
  /** Bay width aimed for. */
  bw?: number;
  /** Glass share of the bay width and storey height. */
  wf?: number;
  hf?: number;
  hex?: string;
  frame?: string;
  arch?: boolean;
  /** Glazing bars per pane (near view). */
  bars?: number;
}
export function pane(k: K, side: Side, w: number, a0: number, a1: number, y0: number, y1: number, id: number, hex = '#5f88a3', off = 0.004): void {
  const lit = k.on && hash01(k.seed + id, id * 3 + side, k.salt) < 0.76;
  const g = dayGlassTint(k.c(hex), COOL_LIT, k.on, 0.15);
  fc(k, 'g', side, w, a0, a1, y0, y1, g, off, lit ? 0.13 + 0.09 * hash01(id, k.seed + side, k.salt) : 0);
}
/** Rows of windows on the given sides of a block. */
export function wins(k: K, r: R, sides: Side[], y: number, h: number, floors: number, o: WO = {}): void {
  const f = k.f, fh = h / floors, wf = o.wf ?? 0.56, hf = o.hf ?? 0.56, hex = o.hex ?? '#5f88a3';
  for (const side of sides) {
    const [w, a0, a1] = edge(r, side);
    const [nu, nv] = SIDE_N[side], flip = side === 1 || side === 2;
    const n = Math.max(1, Math.round((a1 - a0) / (o.bw ?? 0.12))), cell = (a1 - a0) / n;
    for (let j = 0; j < floors; j++) {
      const y0 = y + j * fh + fh * (1 - hf) * 0.55, y1 = y0 + fh * hf;
      for (let i = 0; i < n; i++) {
        const ac = a0 + (i + 0.5) * cell, hw = (cell * wf) / 2, id = i + j * 37 + side * 11;
        if (o.arch) {
          const lit = k.on && hash01(k.seed + id, id * 3 + side, k.salt) < 0.76;
          archFace(f, f.b.g, side & 1 ? w : 0, side & 1 ? 0 : w, nu, nv, flip ? -ac : ac, hw, y0, y1,
            dayGlassTint(k.c(hex), COOL_LIT, k.on, 0.15), lit ? 0.13 + 0.09 * hash01(id, k.seed + side, k.salt) : 0, 0.004, 5);
        } else pane(k, side, w, ac - hw, ac + hw, y0, y1, id, hex);
        detail(f, () => {
          const fr = k.c(o.frame ?? '#e6dcc6');
          fc(k, 's', side, w, ac - hw - 0.006, ac + hw + 0.006, y0 - 0.008, y0 - 0.0005, fr, 0.0065);
          if (!o.arch) fc(k, 's', side, w, ac - hw - 0.004, ac + hw + 0.004, y1 + 0.0005, y1 + 0.007, fr, 0.0065);
          const bars = o.bars ?? (hw > 0.022 && !o.arch ? 1 : 0);
          for (let b = 1; b <= bars; b++) {
            const ab = ac - hw + (b / (bars + 1)) * hw * 2;
            fc(k, 's', side, w, ab - 0.0018, ab + 0.0018, y0, y1, fr, 0.0065);
          }
          if ((o.bars ?? 0) > 1) fc(k, 's', side, w, ac - hw, ac + hw, (y0 + y1) / 2 - 0.0018, (y0 + y1) / 2 + 0.0018, fr, 0.0082);
        });
      }
    }
  }
}
/** Big door with a steady lamp bar over it. `open` shows a lit interior in the upper part. */
export function door(k: K, side: Side, w: number, a: number, wd: number, y: number, h: number, hex: string, open = true, off = 0.01): void {
  fc(k, 's', side, w, a - wd / 2, a + wd / 2, y, y + h, k.c(hex), off);
  if (open && k.on) fc(k, 'e', side, w, a - wd * 0.38, a + wd * 0.38, y + h * 0.5, y + h * 0.9, rgb('#ffc979'), off + 0.004, 2.6);
  detail(k.f, () => {
    const t = shade(k.c(hex), 0.62);
    fc(k, 's', side, w, a - wd / 2 - 0.008, a - wd / 2, y, y + h + 0.008, t, off + 0.002);
    fc(k, 's', side, w, a + wd / 2, a + wd / 2 + 0.008, y, y + h + 0.008, t, off + 0.002);
    fc(k, 's', side, w, a - wd / 2, a + wd / 2, y + h, y + h + 0.008, t, off + 0.002);
    if (!open || !k.on) fc(k, 's', side, w, a - 0.002, a + 0.002, y, y + h, t, off + 0.002);
  });
  const [nu, nv] = SIDE_N[side];
  doorTrim(k.f, side & 1 ? w : a, side & 1 ? a : w, nu, nv, wd / 2, y, y + h, off, { trim: k.c('#cfc6b2'), jambs: false, reach: 0.018 });
}
export function doors(k: K, side: Side, w: number, a0: number, a1: number, spacing: number, y: number, h: number, hex: string, wd = 0.075): void {
  along(a0, a1, spacing, (a, _i, n) => door(k, side, w, a, Math.min(wd, ((a1 - a0) / n) * 0.7), y, h, hex));
}
/** Slab canopy on posts, lit from below. */
export function canopy(k: K, side: Side, w: number, a0: number, a1: number, y: number, depth: number, hex: string, posts = 0.22): void {
  const f = k.f, lim = (side & 1 ? k.hu : k.hv) - 0.03;
  const d = side < 2 ? Math.min(depth, lim - w) : Math.min(depth, w + lim);
  if (d < 0.03) return;
  wb(k, side, w, a0, a1, y, y + 0.012, d, hex);
  const sg = side < 2 ? 1 : -1;
  along(a0 + 0.004, a1 - 0.004, posts, (a) => {
    const o = w + sg * (d - 0.012);
    f.box(f.b.m, side & 1 ? o : a, Y0, side & 1 ? a : o, 0.009, y - Y0, 0.009, k.c('#59626b'));
    const l = w + sg * d * 0.5;
    detail(f, () => glow(k, side & 1 ? l : a, y - 0.006, side & 1 ? a : l, 0.026, 0.006, 0.026, '#ffd48a', 2.7));
  });
}
export function sign(k: K, side: Side, w: number, a0: number, a1: number, y0: number, y1: number, board: string, ink: string, letters: number, off = 0.012): void {
  const [nu, nv] = SIDE_N[side], flip = side === 1 || side === 2;
  signBoard(k.f, side & 1 ? w : 0, side & 1 ? 0 : w, nu, nv, flip ? -a1 : a0, flip ? -a0 : a1, y0, y1, k.c(board), k.c(ink), letters, off);
}
export function clock(k: K, side: Side, w: number, a: number, y: number, r: number, off = 0.004): void {
  const [nu, nv] = SIDE_N[side];
  const p = w + (side < 2 ? off : -off);
  clockFace(k.f, side & 1 ? p : a, side & 1 ? a : p, nu, nv, y, r, k.on);
}

/* ---- walls ---- */
export interface BO extends WO {
  top?: string;
  floors?: number;
  sides?: Side[];
  /** No windows at all. */
  blind?: boolean;
  trim?: string;
  plinth?: string;
  bands?: boolean;
  corn?: boolean;
  /** Parapet height. */
  par?: number;
  /** Brick piers between bays (near view). */
  piers?: boolean;
}
/** Walled block with windows, plinth, string courses and parapet. Returns the roof deck y. */
export function block(k: K, r: R, y: number, h: number, hex: string, o: BO = {}): number {
  const f = k.f, s = f.b.s, trim = o.trim ?? '#dccfb0';
  f.rbox(s, r[0], r[1], r[2], r[3], y, h, k.c(hex), { top: k.c(o.top ?? '#8d8a80') });
  const floors = o.floors ?? Math.max(1, Math.round(h / 0.115));
  if (o.plinth) box(k, inset(r, -0.007), y, 0.022, o.plinth);
  if (o.bands) for (let i = 1; i < floors; i++) box(k, inset(r, -0.005), y + (h * i) / floors - 0.004, 0.009, trim);
  if (o.corn) box(k, inset(r, -0.013), y + h - 0.017, 0.015, trim);
  if (o.par) parapet(f, r[0] - 0.003, r[1] - 0.003, r[2] + 0.003, r[3] + 0.003, y + h - 0.002, o.par, 0.015, k.c(trim));
  const sides = o.sides ?? [0, 1, 2, 3];
  if (!o.blind) wins(k, r, sides, y + 0.012, h - 0.02, floors, o);
  if (y < 0.05 && h >= 0.09 && r[2] - r[0] >= 0.16 && r[3] - r[1] >= 0.12) {
    wallKit(f, r[0], r[1], r[2], r[3], y, y + h, { pipe: k.c('#6d7379'), trim: k.c(trim), door: o.sides ? undefined : k.c('#4f5a62'), hu: k.hu, hv: k.hv, front: !o.piers });
  }
  if (o.piers) {
    detail(f, () => {
      for (const side of sides) {
        const [w, a0, a1] = edge(r, side);
        const n = Math.max(1, Math.round((a1 - a0) / (o.bw ?? 0.12)));
        for (let i = 0; i <= n; i++) {
          const a = Math.min(a1 - 0.006, Math.max(a0 + 0.006, a0 + ((a1 - a0) * i) / n));
          wb(k, side, w, a - 0.006, a + 0.006, y, y + h - 0.02, 0.009, hex);
        }
      }
    });
  }
  return y + h;
}

/* ---- roofs ---- */
export function gable(k: K, r: R, y: number, h: number, hex: string, wall: string, alongU = true, ov = 0.018, trim?: string): number {
  return pitchedRoof(k.f, r[0], r[1], r[2], r[3], y, h, k.c(hex), { ridgeU: alongU, gableWall: k.c(wall), overhang: ov, trim: trim ? k.c(trim) : undefined });
}
export function hip(k: K, r: R, y: number, h: number, hex: string, ov = 0.018): number {
  return pitchedRoof(k.f, r[0], r[1], r[2], r[3], y, h, k.c(hex), { kind: 'hip', overhang: ov });
}
/** Slab with four free corner heights: front-left, front-right, back-right, back-left. */
export function slab4(k: K, p: [V3, V3, V3, V3], th: number, col: RGB, bat: 's' | 'm' | 'g' = 's'): void {
  const f = k.f, b = f.b[bat], dn = (q: V3): V3 => [q[0], q[1] - th, q[2]];
  f.quad(b, p[0], p[1], p[2], p[3], col);
  for (let i = 0; i < 4; i++) f.quad(b, dn(p[i]), dn(p[(i + 1) % 4]), p[(i + 1) % 4], p[i], shade(col, 0.8));
}
/** North-light roof. dir 0: glass faces the street; dir 1: glass faces +u. */
export function saw(k: K, r: R, y: number, n: number, rise: number, roof: string, end: string, dir: 0 | 1 = 0, glassHex = '#7fa9c4'): number {
  const f = k.f, s = f.b.s, [u0, v0, u1, v1] = r;
  for (let i = 0; i < n; i++) {
    const col = shade(k.c(roof), i % 2 ? 0.95 : 1.03), e = k.c(end);
    if (dir === 0) {
      const a = v0 + (i * (v1 - v0)) / n, b = v0 + ((i + 1) * (v1 - v0)) / n;
      f.quad(s, [u1, y, a], [u0, y, a], [u0, y + rise, b], [u1, y + rise, b], col);
      f.tri(s, [u1, y, b], [u1, y, a], [u1, y + rise, b], e);
      f.tri(s, [u0, y, a], [u0, y, b], [u0, y + rise, b], e);
      fc(k, 's', 0, b, u0, u1, y, y + rise, e, 0);
      along(u0 + 0.01, u1 - 0.01, 0.3, (m, j, c) => pane(k, 0, b, m - ((u1 - u0 - 0.02) / c) * 0.46, m + ((u1 - u0 - 0.02) / c) * 0.46, y + 0.01, y + rise - 0.01, i * 7 + j, glassHex, 0.003));
    } else {
      const a = u0 + (i * (u1 - u0)) / n, b = u0 + ((i + 1) * (u1 - u0)) / n;
      f.quad(s, [a, y, v1], [b, y + rise, v1], [b, y + rise, v0], [a, y, v0], col);
      f.tri(s, [a, y, v1], [b, y, v1], [b, y + rise, v1], e);
      f.tri(s, [b, y, v0], [a, y, v0], [b, y + rise, v0], e);
      fc(k, 's', 1, b, v0, v1, y, y + rise, e, 0);
      along(v0 + 0.01, v1 - 0.01, 0.3, (m, j, c) => pane(k, 1, b, m - ((v1 - v0 - 0.02) / c) * 0.46, m + ((v1 - v0 - 0.02) / c) * 0.46, y + 0.01, y + rise - 0.01, i * 7 + j, glassHex, 0.003));
    }
  }
  return y + rise;
}
/** Barrel vault with solid ends and ribs. */
export function vault(k: K, r: R, y: number, rise: number, hex: string, end: string, alongU: boolean, rib?: string, metal = true): number {
  const f = k.f, b = metal ? f.b.m : f.b.s, [u0, v0, u1, v1] = r;
  if (alongU) f.barrelU(b, u0, u1, v0, v1, y, rise, k.c(hex), 10, 0, k.c(end));
  else f.barrelV(b, u0, u1, v0, v1, y, rise, k.c(hex), 10, 0, k.c(end));
  if (rib) {
    along(alongU ? u0 : v0, alongU ? u1 : v1, 0.24, (a) => {
      if (alongU) barrelRibU(f, f.b.s, a - 0.006, a + 0.006, v0, v1, y, rise, k.c(rib));
      else barrelRibV(f, f.b.s, u0, u1, a - 0.006, a + 0.006, y, rise, k.c(rib));
    });
  }
  return y + rise;
}
/** Glazed ridge monitor: a small gabled clerestory sitting on a bigger roof. */
export function monitor(k: K, r: R, y: number, h: number, wall: string, roof: string, alongU: boolean): number {
  box(k, r, y, h, wall);
  wins(k, r, alongU ? [0, 2] : [1, 3], y + h * 0.1, h * 0.85, 1, { bw: 0.16, wf: 0.84, hf: 0.8 });
  return gable(k, r, y + h, h * 0.7, roof, wall, alongU, 0.012);
}
/** Stack of frusta: [radius, height] steps from the bottom up. */
export function lathe(k: K, u: number, v: number, y: number, steps: [number, number][], hex: string, seg = 12, metal = false): number {
  let yy = y;
  for (let i = 0; i < steps.length - 1; i++) {
    k.f.cyl(metal ? k.f.b.m : k.f.b.s, u, yy, v, steps[i][0], steps[i][1], k.c(hex), seg, steps[i + 1][0]);
    yy += steps[i][1];
  }
  return yy;
}
export function cone(k: K, u: number, v: number, y: number, r: number, h: number, hex: string, seg = 12): number {
  k.f.cyl(k.f.b.s, u, y, v, r, 0.008, shade(k.c(hex), 0.75), seg);
  k.f.cyl(k.f.b.s, u, y + 0.008, v, r, h, k.c(hex), seg, 0);
  return y + h + 0.008;
}

/* ---- tall things ---- */
/** Straight tiers stepping in (no tilted faces), so the pale bands never share a plane with the shaft. */
export function chimney(k: K, u: number, v: number, y: number, h: number, r: number, hex: string, band = '#e2d6bb', seg = 10): number {
  const f = k.f, s = f.b.s, tier = [1.4, 1, 0.88, 0.76, 0.66], at = [0, 0.12, 0.4, 0.66, 0.86, 1];
  for (let i = 0; i < 5; i++) {
    f.cyl(s, u, y + h * at[i], v, r * tier[i], h * (at[i + 1] - at[i]), shade(k.c(hex), i ? 1 : 0.88), seg, r * tier[i], k.c(i === 4 ? '#3f444a' : hex));
    if (i === 1 || i === 3) f.cyl(s, u, y + h * at[i + 1] - 0.012, v, r * tier[i] + 0.006, 0.016, k.c(band), seg);
  }
  f.cyl(s, u, y + h - 0.032, v, r * 0.66 + 0.008, 0.022, k.c(band), seg);
  return y + h;
}
export function squareChimney(k: K, u: number, v: number, y: number, h: number, w: number, hex: string, band = '#e2d6bb'): number {
  const f = k.f, s = f.b.s, tier = [2.7, 2, 1.76, 1.52], at = [0, 0.1, 0.45, 0.75, 1];
  for (let i = 0; i < 4; i++) f.box(s, u, y + h * at[i], v, w * tier[i], h * (at[i + 1] - at[i]), w * tier[i], shade(k.c(hex), i ? 1 : 0.9), { top: k.c(i === 3 ? '#3f444a' : hex) });
  f.box(s, u, y + h - 0.045, v, w * 1.52 + 0.014, 0.026, w * 1.52 + 0.014, k.c(band));
  return y + h;
}
export function tank(k: K, u: number, v: number, y: number, r: number, h: number, hex: string, o: { roof?: 'dome' | 'cone' | 'flat'; roofHex?: string; legs?: number; hoop?: string; metal?: boolean; seg?: number } = {}): number {
  const f = k.f, b = o.metal ? f.b.m : f.b.s, seg = o.seg ?? 12, rh = o.roofHex ?? hex;
  let yy = y;
  if (o.legs) {
    for (const [a, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(f.b.m, u + a * r * 0.62, y, v + b2 * r * 0.62, 0.009, o.legs + 0.01, 0.009, k.c('#59626b'));
    f.cyl(b, u, y + o.legs * 0.45, v, r * 0.25, o.legs * 0.55, shade(k.c(hex), 0.86), seg, r);
    yy += o.legs;
  }
  f.cyl(b, u, yy, v, r, h, k.c(hex), seg, r, k.c(rh));
  if (o.hoop) for (const t of [0.22, 0.75]) f.cyl(f.b.s, u, yy + h * t, v, r * 1.045, 0.011, k.c(o.hoop), seg);
  yy += h;
  if (o.roof === 'dome') { f.dome(b, u, yy + 0.001, v, r * 0.985, k.c(rh), seg, 3, 0.55); yy += r * 0.54; }
  if (o.roof === 'cone') { f.cyl(b, u, yy + 0.001, v, r * 1.03, r * 0.6, k.c(rh), seg, 0.004); yy += r * 0.6; }
  return yy;
}
/** Horizontal tank on two saddles. */
export function hTank(k: K, u: number, v: number, y: number, r: number, len: number, hex: string, alongU: boolean, metal = true): void {
  const f = k.f, b = metal ? f.b.m : f.b.s, y1 = y + r + 0.022;
  if (alongU) f.hcylU(b, u - len / 2, u + len / 2, v, y1, r, k.c(hex), 10);
  else f.hcylV(b, v - len / 2, v + len / 2, u, y1, r, k.c(hex), 10);
  for (const t of [-0.3, 0.3]) f.box(f.b.s, u + (alongU ? t * len : 0), y, v + (alongU ? 0 : t * len), alongU ? 0.016 : r * 1.5, 0.022 + r * 0.4, alongU ? r * 1.5 : 0.016, k.c('#8b8478'));
}
/** Copper brew kettle: drum, swept dome and vapour pipe. */
export function kettle(k: K, u: number, v: number, y: number, r: number): number {
  k.f.cyl(k.f.b.m, u, y, v, r, r * 0.7, k.c('#b9693a'), 12);
  return lathe(k, u, v, y + r * 0.7, [[r * 1.04, r * 0.32], [r * 0.78, r * 0.3], [r * 0.32, r * 0.3], [r * 0.16, r * 0.9], [r * 0.14, 0]], '#cf7a45', 12, true);
}
/** Round roof fan / cooling cell. */
export function fan(k: K, u: number, v: number, y: number, r: number, hex = '#b9c2ca'): void {
  k.f.cyl(k.f.b.m, u, y, v, r, r * 0.6, k.c(hex), 10, r * 0.9, k.c('#3c444d'));
  detail(k.f, () => {
    k.f.box(k.f.b.m, u, y + r * 0.6, v, r * 1.5, 0.004, r * 0.22, k.c('#dfe4e8'));
    k.f.box(k.f.b.m, u, y + r * 0.6 + 0.004, v, r * 0.22, 0.004, r * 1.5, k.c('#dfe4e8'));
  });
}
/** Strut in the metal batch. */
export function strut(k: K, a: V3, b: V3, half: number, hex: string, solid = false): void {
  emitStrut(k.f, solid ? k.f.b.s : k.f.b.m, a, b, half, k.c(hex));
}
/** Hoist beam with rope and a slung load, projecting from a wall. */
export function hoist(k: K, side: Side, w: number, a: number, y: number, load = '#b98a55', out = 0.06): void {
  const f = k.f, sg = side < 2 ? 1 : -1, o = w + sg * out * 0.5, t = w + sg * out * 0.85;
  f.box(f.b.s, side & 1 ? o : a, y, side & 1 ? a : o, side & 1 ? out : 0.012, 0.012, side & 1 ? 0.012 : out, k.c('#5a4433'));
  detail(f, () => {
    const h = (y - Y0) * 0.42;
    f.box(f.b.m, side & 1 ? t : a, y - h, side & 1 ? a : t, 0.0035, h, 0.0035, k.c('#4b4238'));
    f.box(f.b.s, side & 1 ? t : a, y - h - 0.026, side & 1 ? a : t, 0.03, 0.026, 0.03, k.c(load));
  });
}

/* ---- water ---- */
/** Water basin with a stone kerb. */
export function water(k: K, r: R, kerb = '#a59b88', hex = '#4a93ac'): void {
  const f = k.f;
  parapet(f, r[0], r[1], r[2], r[3], Y0, 0.012, 0.016, k.c(kerb));
  f.flat(f.b.g, r[0] + 0.015, r[1] + 0.015, r[2] - 0.015, r[3] - 0.015, Y0 + 0.005, k.c(hex));
}
/** Spoked waterwheel. axis 'u': the wheel turns in the v-y plane. */
export function wheel(k: K, u: number, v: number, yc: number, r: number, axis: 'u' | 'v', width = 0.05, hex = '#6b4a30'): void {
  const n = 12, p = (i: number, rr: number, d: number): V3 => {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a) * rr, y = Math.max(0.017, yc + Math.sin(a) * rr);
    return axis === 'u' ? [u + d, y, v + c] : [u + c, y, v + d];
  };
  for (const d of [-width / 2, width / 2]) {
    for (let i = 0; i < n; i++) strut(k, p(i, r, d), p(i + 1, r, d), 0.006, hex, true);
    detail(k.f, () => { for (let i = 0; i < n; i += 2) strut(k, p(i, 0.01, d), p(i, r, d), 0.004, hex, true); });
  }
  for (let i = 0; i < n; i++) strut(k, p(i, r * 0.96, -width / 2), p(i, r * 0.96, width / 2), 0.0075, '#8a6340', true);
}

/* ---- yard ---- */
export function tree(k: K, u: number, v: number, s = 0.5, conifer = false): void {
  k.f.tree(u, v, s, hash01(Math.round(u * 90), Math.round(v * 90) + k.seed, k.salt), conifer, Y0);
}
export function trees(k: K, side: Side, inset0 = 0.075, a0 = -1, a1 = 1, spacing = 0.26, s = 0.46, conifer = false): void {
  const L = side & 1 ? k.v : k.u, e = ((side & 1 ? k.hu : k.hv) - 0.02 - inset0) * (side < 2 ? 1 : -1);
  along(L(a0), L(a1), spacing, (a) => tree(k, side & 1 ? e : a, side & 1 ? a : e, s, conifer));
}
/** Low clipped hedge or planted bed. */
export function hedge(k: K, r: R, hex = '#4d8a3d', h = 0.026): void {
  k.f.rbox(k.f.b.s, r[0], r[1], r[2], r[3], Y0, h, shade(k.c(hex), 0.8), { top: k.c(hex) });
}
export function lamps(k: K, side: Side, a0 = -0.8, a1 = 0.8, spacing = 0.5, h = 0.15): void {
  const L = side & 1 ? k.v : k.u, e = (side & 1 ? k.hu - 0.05 : k.hv - 0.05) * (side < 2 ? 1 : -1);
  along(L(a0), L(a1), spacing, (a) => lampPost(k.f, side & 1 ? e : a, side & 1 ? a : e, Y0, h, k.on));
}
const LORRY: [string, string][] = [['#c9563d', '#e6dfcf'], ['#3f78a6', '#e9b23c'], ['#e4ddca', '#3a8a63'], ['#d79a35', '#34506e']];
/** Lorries side by side, nose to the street (or along u). */
export function lorries(k: K, a0: number, a1: number, v: number, spacing = 0.1, alongU = false): void {
  if (k.dead) return;
  detail(k.f, () => along(a0, a1, spacing, (a, i) => {
    if (hash01(i + k.seed, 7, k.salt) < 0.22) return;
    const [b, c] = LORRY[(i + k.seed) % 4];
    lorry(k.f, a, v, Y0, alongU, k.c(b), k.c(c));
  }));
}
const CARS = ['#c43a31', '#e8e6e0', '#2f5a8a', '#c9a23a', '#5f8a6b', '#6b7a8a'];
export function cars(k: K, a0: number, a1: number, v: number, spacing = 0.062, alongU = false): void {
  if (k.dead) return;
  detail(k.f, () => along(a0, a1, spacing, (a, i) => {
    k.f.box(k.f.b.s, a - spacing * 0.5, Y0 + 0.0002, v, 0.003, 0.0035, 0.082, k.c('#efe9da'));
    if (hash01(i + k.seed, 11, k.salt) < 0.7) car(k.f, a, v, alongU, k.c(CARS[(i * 5 + k.seed) % 6]), Y0);
  }));
}
/** Scatter of real-size yard goods over a rect: barrels, pallets, crates, a cart or fork-lift. */
export function goods(k: K, r: R, kind: 'barrels' | 'pallets' | 'crates' | 'carts' | 'forks', spacing = 0.11, hex = '#b98a55'): void {
  if (k.dead && kind !== 'crates') return;
  const f = k.f;
  detail(f, () => along(r[1], r[3], spacing, (v, j) => along(r[0], r[2], spacing, (u, i) => {
    const h = hash01(i * 3 + k.seed, j * 5 + 1, k.salt);
    if (h < 0.18) return;
    if (kind === 'barrels') {
      for (const [a, b] of [[-0.018, 0], [0.018, 0.004], [0, 0.03]]) propBarrel(f, u + a, v + b - 0.01, Y0, k.c(hex));
    } else if (kind === 'pallets') propPallet(f, u, v, Y0, shade(k.c(hex), 0.8 + h * 0.35), h > 0.55 ? 2 : 1);
    else if (kind === 'carts') propCart(f, u, v, Y0, k.c('#7a5a3c'), k.c(hex));
    else if (kind === 'forks') propForklift(f, u, v, Y0, h > 0.5 ? 1 : -1, k.c('#e2a52e'));
    else {
      f.box(f.b.s, u, Y0, v, 0.05, 0.034, 0.04, k.c(hex), { top: shade(k.c(hex), 1.15) });
      if (h > 0.5) f.box(f.b.s, u + 0.006, Y0 + 0.034, v - 0.003, 0.03, 0.026, 0.028, shade(k.c(hex), 0.85));
    }
  })));
}
/** Plank or log stack along u or v, visible at any zoom. */
export function stackOf(k: K, r: R, h: number, hex: string, alongU: boolean): void {
  const f = k.f;
  f.rbox(f.b.s, r[0], r[1], r[2], r[3], Y0, h, k.c(hex), { top: shade(k.c(hex), 1.12) });
  detail(f, () => {
    for (let y = Y0 + 0.012; y < Y0 + h - 0.004; y += 0.014) {
      if (alongU) { fc(k, 's', 0, r[3], r[0], r[2], y, y + 0.003, shade(k.c(hex), 0.6), 0.0015); fc(k, 's', 1, r[2], r[1], r[3], y, y + 0.003, shade(k.c(hex), 0.6), 0.0015); }
      else { fc(k, 's', 1, r[2], r[1], r[3], y, y + 0.003, shade(k.c(hex), 0.6), 0.0015); fc(k, 's', 0, r[3], r[0], r[2], y, y + 0.003, shade(k.c(hex), 0.6), 0.0015); }
    }
  });
}
/** Conical heap (coal, clay, beet, sand). */
export function heap(k: K, u: number, v: number, r: number, h: number, hex: string): void {
  k.f.cyl(k.f.b.s, u, Y0, v, r, h * 0.7, k.c(hex), 9, r * 0.42);
  k.f.cyl(k.f.b.s, u, Y0 + h * 0.7, v, r * 0.42, h * 0.3, shade(k.c(hex), 1.08), 9, 0.002);
}
/** Boundary wall or fence with a street gate. */
export function yardWall(k: K, h: number, hex: string, cap: string, gate0: number, gate1: number, sides: Side[] = [0, 1, 2, 3]): void {
  const e = k.r(-1, -1, 1, 1), t = 0.014;
  for (const side of sides) {
    const [w, a0, a1] = edge(e, side);
    const lo = side < 2 ? w - t : w, hi = side < 2 ? w : w + t;
    const seg = (b0: number, b1: number): void => {
      if (b1 - b0 < 0.02) return;
      box(k, side & 1 ? [lo, b0, hi, b1] : [b0, lo, b1, hi], Y0, h, hex, cap);
    };
    if (side === 0) { seg(a0, k.u(gate0)); seg(k.u(gate1), a1); } else if (side === 2) seg(a0, a1); else seg(a0 + t, a1 - t);
  }
}
/** Rail track with sleepers. */
export function track(k: K, a0: number, a1: number, b: number, alongU: boolean): void {
  const f = k.f, st = k.c('#98a2ac');
  const r = (o: number, hw: number): R => (alongU ? [a0, b + o - hw, a1, b + o + hw] : [b + o - hw, a0, b + o + hw, a1]);
  zone(k, r(0, 0.032), '#8a8274', 1);
  for (const o of [-0.014, 0.014]) box(k, r(o, 0.003), Y0 + 0.004, 0.007, '#98a2ac', undefined, true);
  detail(f, () => along(a0, a1, 0.05, (a) => f.box(f.b.s, alongU ? a : b, Y0 + 0.002, alongU ? b : a, alongU ? 0.009 : 0.046, 0.004, alongU ? 0.046 : 0.009, shade(st, 0.42))));
}
/** Goods wagon standing on a track. */
export function wagon(k: K, u: number, v: number, alongU: boolean, hex: string, kind: 'box' | 'open' | 'tank' = 'box'): void {
  const f = k.f, L = 0.17, W = 0.052, y = Y0 + 0.011;
  const bx = (l: number, w: number, y0: number, h: number, c: RGB, top?: RGB): void => f.box(f.b.s, u, y + y0, v, alongU ? l : w, h, alongU ? w : l, c, { top: top ?? c });
  bx(L * 0.92, W * 0.7, 0, 0.014, k.c('#3f444a'));
  if (kind === 'tank') { hTank(k, u, v, y + 0.004, 0.024, L * 0.9, hex, alongU); return; }
  bx(L, W, 0.014, kind === 'box' ? 0.052 : 0.026, k.c(hex), kind === 'box' ? k.c('#6f7780') : k.c('#4a4642'));
}
/** Row of tilted solar panels on a deck. */
export function solar(k: K, r: R, y: number, hex = '#27497c'): void {
  const f = k.f;
  along(r[1], r[3], 0.12, (v) => along(r[0], r[2], 0.26, (u, _i, n) => {
    const w = ((r[2] - r[0]) / n) * 0.44;
    slab4(k, [[u - w, y + 0.012, v + 0.04], [u + w, y + 0.012, v + 0.04], [u + w, y + 0.044, v - 0.036], [u - w, y + 0.044, v - 0.036]], 0.006, k.c(hex));
    detail(f, () => { for (const t of [-0.33, 0.33]) f.quad(f.b.s, [u + t * w * 2 - 0.0015, y + 0.0135, v + 0.04], [u + t * w * 2 + 0.0015, y + 0.0135, v + 0.04], [u + t * w * 2 + 0.0015, y + 0.0455, v - 0.036], [u + t * w * 2 - 0.0015, y + 0.0455, v - 0.036], k.c('#9fb6cf')); });
  }));
}
/** Windows on every facet of a round or polygonal drum. */
export function drumWins(k: K, u: number, v: number, r: number, seg: number, y: number, h: number, floors: number, wf = 0.6, hf = 0.55, hex = '#6a94ae', skip = 1): void {
  const ap = r * Math.cos(Math.PI / seg), half = r * Math.sin(Math.PI / seg) * wf, fh = h / floors;
  const g = dayGlassTint(k.c(hex), COOL_LIT, k.on, 0.15);
  for (let i = 0; i < seg; i += skip) {
    const a = ((i + 0.5) / seg) * Math.PI * 2, nu = Math.cos(a), nv = Math.sin(a);
    for (let j = 0; j < floors; j++) {
      const y0 = y + j * fh + (fh * (1 - hf)) / 2, lit = k.on && hash01(i + k.seed, j + 3, k.salt) < 0.76;
      k.f.face(k.f.b.g, u + nu * ap, v + nv * ap, nu, nv, -half, half, y0, y0 + fh * hf, g, lit ? 0.13 + 0.09 * hash01(j, i, k.salt) : 0, 0.004);
    }
  }
}
/** Prism on a free polygon ring (front-left first, running to +u then back). */
export function prism(k: K, ring: Pt2[], y: number, h: number, hex: string, top?: string, topRing?: Pt2[], bat: 's' | 'g' | 'm' = 's'): number {
  emitLoft(k.f, k.f.b[bat], ring, topRing ?? ring, y, y + h, k.c(hex), k.c(top ?? hex));
  return y + h;
}
export { regularRing, rectRing, keepColours, detail, hash01, rgb, shade, car, lorry, lampPost, propBarrel };
export type { Pt2, RGB, V3, Lot };

/** Ring-shaped hall: outer wall, courtyard wall and a flat annular roof. */
export function annulus(k: K, u: number, v: number, ro: [number, number], ri: [number, number], y: number, h: number, hex: string, top: string, seg = 24): number {
  const f = k.f, s = f.b.s, a = regularRing(seg, ro[0], ro[1], 0, u, v), b = regularRing(seg, ri[0], ri[1], 0, u, v), y1 = y + h;
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg, w = shade(k.c(hex), i % 2 ? 0.95 : 1);
    f.quad(s, [a[i][0], y, a[i][1]], [a[j][0], y, a[j][1]], [a[j][0], y1, a[j][1]], [a[i][0], y1, a[i][1]], w);
    f.quad(s, [b[j][0], y, b[j][1]], [b[i][0], y, b[i][1]], [b[i][0], y1, b[i][1]], [b[j][0], y1, b[j][1]], w);
    f.quad(s, [a[i][0], y1, a[i][1]], [a[j][0], y1, a[j][1]], [b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]], k.c(top));
  }
  return y1;
}
/** Upright ring (tyre, wheel) facing the street. */
export function torus(k: K, u: number, v: number, yc: number, rr: number, t: number, hex: string, seg = 18): void {
  const f = k.f, p = (i: number, j: number): V3 => {
    const a = (i / seg) * Math.PI * 2, b = (j / 6) * Math.PI * 2, q = rr + Math.cos(b) * t;
    return [u + Math.cos(a) * q, yc + Math.sin(a) * q, v + Math.sin(b) * t];
  };
  for (let i = 0; i < seg; i++) for (let j = 0; j < 6; j++) f.quad(f.b.s, p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1), shade(k.c(hex), j % 2 ? 0.88 : 1.05));
}
/** Small open workboat with a wheelhouse, pointing along +u or +v. */
export function boat(k: K, u: number, v: number, y: number, len: number, w: number, alongU: boolean, hex: string, cabin = true): void {
  const L = len / 2, W = w / 2, q = (a: number, b: number): Pt2 => (alongU ? [u + a, v + b] : [u - b, v + a]);
  const hull = (m: number): Pt2[] => [q(-L, W * m), q(L * 0.45, W * m), q(L * m, 0), q(L * 0.45, -W * m), q(-L, -W * m)];
  prism(k, hull(0.7), y, w * 0.42, hex, '#b98f60', hull(1));
  if (cabin) k.f.box(k.f.b.s, ...(((p: Pt2) => [p[0], y + w * 0.42, p[1]])(q(-L * 0.35, 0)) as V3), alongU ? len * 0.26 : w * 0.6, w * 0.45, alongU ? w * 0.6 : len * 0.26, k.c('#ece4d2'), { top: k.c('#b5473a') });
}
/** Stadium-shaped ring of points (long axis along u). */
export function stadium(u: number, v: number, ru: number, rv: number, n = 7): Pt2[] {
  const out: Pt2[] = [], c = Math.max(0.001, ru - rv);
  for (let i = 0; i <= n; i++) { const a = Math.PI / 2 - (i / n) * Math.PI; out.push([u + c + Math.cos(a) * rv, v + Math.sin(a) * rv]); }
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 - (i / n) * Math.PI; out.push([u - c + Math.cos(a) * rv, v + Math.sin(a) * rv]); }
  return out;
}
/** Sloped enclosed conveyor gallery on trestles. */
export function gallery(k: K, a: V3, b: V3, half: number, hex: string, legs = true): void {
  strut(k, a, b, half, hex, true);
  if (!legs) return;
  for (const t of [0.35, 0.7]) {
    const u = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, v = a[2] + (b[2] - a[2]) * t;
    if (y - half - Y0 > 0.04) k.f.box(k.f.b.m, u, Y0, v, 0.014, y - half - Y0, 0.014, k.c('#59626b'));
  }
}

/* ============================================================================================ */
/* Factories                                                                                    */
/* ============================================================================================ */

/** Stone rolling mill driven by a waterwheel on a leat, as on the metal-working rivers of northern England. */
function buildWeirRollingMill(lot: Lot): void {
  const k = mk(lot, 5200);
  ground(k, '#8f8a6e');
  zone(k, k.r(-0.98, -0.98, 0.98, -0.62), '#6d9a4c');
  zone(k, k.r(-0.98, 0.2, 0.3, 0.98), '#a08f74');
  const pond = k.r(0.4, -0.96, 0.96, -0.42);
  box(k, pond, Y0, k.h(0.13), '#8d8474', '#7a7266');
  k.f.flat(k.f.b.g, pond[0] + 0.02, pond[1] + 0.02, pond[2] - 0.02, pond[3] - 0.02, Y0 + k.h(0.13) + 0.004, k.c('#4a93ac'));
  water(k, k.r(0.42, -0.36, 0.74, 0.98), '#8d8474');
  const m = k.r(-0.86, -0.56, 0.3, 0.1), y = block(k, m, Y0, k.h(0.3), '#a8916c', { floors: 2, frame: '#e4d8bc', bars: 2, plinth: '#8a7a60', top: '#6a7480' });
  gable(k, m, y, k.h(0.15), '#5f707e', '#a8916c');
  const w = k.r(-0.86, 0.1, -0.4, 0.72), y2 = block(k, w, Y0, k.h(0.19), '#9c8562', { floors: 1, sides: [0, 1, 3], bars: 2 });
  gable(k, w, y2, k.h(0.12), '#6d7c88', '#9c8562', false);
  door(k, 0, w[3], (w[0] + w[2]) / 2, 0.09, Y0, 0.09, '#5b3f2b');
  door(k, 0, m[3], k.u(0), 0.1, Y0, 0.1, '#5b3f2b');
  const r = k.h(0.17);
  wheel(k, k.u(0.3) + 0.045, k.v(-0.12), Y0 + r * 0.92, r, 'u', 0.055);
  strut(k, [k.u(0.3) + 0.045, Y0 + k.h(0.15) + r * 0.8, k.v(-0.44)], [k.u(0.3) + 0.045, Y0 + r * 1.98, k.v(-0.1)], 0.02, '#7a5a3c', true);
  squareChimney(k, k.u(-0.7), k.v(-0.7), Y0, k.h(0.62), 0.034, '#97805e', '#cdbd9a');
  const h = k.r(0.78, 0.0, 0.98, 0.6);
  hedge(k, h);
  goods(k, k.r(-0.3, 0.3, 0.3, 0.86), 'carts', 0.17, '#7f868c');
  tree(k, k.u(-0.9), k.v(0.88), 0.5);
  lamps(k, 0, -0.5, 0.2, 0.45);
}

/** Oval Hoffmann ring kiln: arched wickets all round, an open firing loft and one stack through the middle. */
function buildRingKilnBrickworks(lot: Lot): void {
  const k = mk(lot, 5201);
  ground(k, '#9a8a78');
  const cu = 0, cv = k.v(0.02), ru = k.u(0.72), rv = k.v(0.44), h = k.h(0.15);
  const base = stadium(cu, cv, ru, rv), mid = stadium(cu, cv, ru * 0.93, rv * 0.9);
  prism(k, base, Y0, h, '#b5573a', '#8c4a35', mid);
  // wickets
  for (const [side, vw] of [[0, cv + rv * 0.96], [2, cv - rv * 0.96]] as [Side, number][]) {
    along(-ru + rv, ru - rv, 0.15, (a) => {
      const [nu, nv] = SIDE_N[side];
      archFace(k.f, k.f.b.s, 0, vw, nu, nv, side === 2 ? -a : a, 0.036, Y0, Y0 + h * 0.62, k.c('#4a3029'), 0, rv * 0.045 + 0.004);
      if (side === 0) glow(k, a, Y0 + 0.012, vw + rv * 0.045 + 0.006, 0.026, 0.02, 0.006, '#ff9440');
    });
  }
  // firing loft: posts and a big oval roof
  const y1 = Y0 + h, lh = k.h(0.09);
  for (const p of stadium(cu, cv, ru * 0.88, rv * 0.84, 5)) k.f.box(k.f.b.s, p[0], y1, p[1], 0.013, lh, 0.013, k.c('#6b4b34'));
  prism(k, stadium(cu, cv, ru * 0.98, rv * 0.98), y1 + lh, 0.012, '#d9c08c');
  prism(k, stadium(cu, cv, ru * 0.98, rv * 0.98), y1 + lh + 0.012, k.h(0.1), '#66757c', '#7d8b90', stadium(cu, cv, ru * 0.98 - rv * 0.68, rv * 0.3));
  chimney(k, cu, cv, y1 + lh, k.h(0.62), 0.055, '#a94f36', '#e3cfa8', 12);
  // hack rows of drying bricks under little roofs
  along(k.u(-0.9), k.u(0.9), 0.34, (u) => {
    const r: R = [u - 0.13, k.v(-0.92), u + 0.13, k.v(-0.74)];
    stackOf(k, r, 0.05, '#c98a62', true);
    slab4(k, [[r[0] - 0.012, 0.075, r[3] + 0.015], [r[2] + 0.012, 0.075, r[3] + 0.015], [r[2] + 0.012, 0.1, r[1] - 0.012], [r[0] - 0.012, 0.1, r[1] - 0.012]], 0.008, k.c('#7e8a8f'));
  });
  along(k.u(-0.9), k.u(0.3), 0.13, (u, i) => stackOf(k, [u - 0.045, k.v(0.72), u + 0.045, k.v(0.72) + 0.07], 0.04 + (i % 3) * 0.018, i % 2 ? '#b9563a' : '#c96f4c', true));
  heap(k, k.u(0.7), k.v(0.76), 0.085, k.h(0.09), '#a9663f');
  lamps(k, 0, -0.8, 0.5, 0.55);
  // barrows and fuel casks by the wickets, and a clay-yard fence
  detail(k.f, () => {
    drums(k.f, k.u(0.82), Y0, k.v(0.5), 4, k.c('#6f4e30'), false);
    for (let i = 0; i < 4; i++) {
      const u = k.u(-0.86) + i * 0.07, v = k.v(0.62);
      k.f.box(k.f.b.s, u, Y0 + 0.012, v, 0.046, 0.016, 0.028, k.c('#7a5a3c'));
      k.f.box(k.f.b.s, u, Y0 + 0.028, v, 0.038, 0.012, 0.022, k.c('#c96f4c'));
      k.f.box(k.f.b.m, u + 0.014, Y0, v, 0.008, 0.012, 0.038, k.c('#3f444a'));
    }
    rail(k.f, k.u(0.42), k.u(0.94), Y0, k.v(0.93), k.c('#6b4b34'));
  });
}

/** Japanese noborigama: linked kiln chambers stepping up a bank under an open timber roof, stoked from the side. */
function buildClimbingKiln(lot: Lot): void {
  const k = mk(lot, 5202), f = k.f;
  ground(k, '#8f7d55');
  zone(k, k.r(-0.98, -0.98, 0.98, -0.45), '#5f8f45');
  const n = 5, a0 = k.u(0.42), a1 = k.u(-0.92), step = (a0 - a1) / n, v0 = k.v(-0.42), v1 = k.v(0.12), rise = k.h(0.062);
  for (let i = 0; i < n; i++) {
    const ub = a0 - i * step, ua = ub - step, y = Y0 + rise * (i + 0.35);
    box(k, [ua, v0 - 0.03, ub, v1 + 0.03], Y0, y - Y0, '#8a6c48', '#9b7c55');
    f.barrelV(f.b.s, ua + 0.006, ub - 0.006, v0, v1, y - 0.002, k.h(0.1), k.c(i % 2 ? '#b8764c' : '#c2835a'), 8, 0, k.c('#a5653f'));
    glow(k, (ua + ub) / 2, y + 0.012, v1 + 0.005, 0.034, 0.03, 0.008, '#ff9440');
    // stepped roof section on posts
    const ry = y + k.h(0.17), vm = (v0 + v1) / 2, o = 0.05, rr = k.h(0.08), c = k.c('#667380');
    for (const uu of [ua + 0.012, ub - 0.012]) for (const vv of [v0 - 0.02, v1 + 0.02]) f.box(f.b.s, uu, y - 0.01, vv, 0.011, ry - y + 0.012, 0.011, k.c('#5f432f'));
    slab4(k, [[ua - 0.012, ry, v1 + o], [ub + 0.012, ry, v1 + o], [ub + 0.012, ry + rr, vm], [ua - 0.012, ry + rr, vm]], 0.01, c);
    slab4(k, [[ua - 0.012, ry + rr, vm], [ub + 0.012, ry + rr, vm], [ub + 0.012, ry, v0 - o], [ua - 0.012, ry, v0 - o]], 0.01, shade(c, 0.88));
    box(k, [ua - 0.008, vm - 0.012, ub + 0.008, vm + 0.012], ry + rr - 0.004, 0.018, '#4f5a66');
  }
  // firebox at the foot and a short clay stack at the head, just clear of the top roof
  const cr = 0.022 * k.k, cu = k.u(-0.97), cm = (v0 + v1) / 2, ct = Y0 + rise * (n - 0.65) + k.h(0.36);
  f.cyl(f.b.s, cu, Y0, cm, cr, ct - Y0, k.c('#b8764c'), 10, cr * 0.8);
  f.cyl(f.b.s, cu, ct, cm, cr * 0.98, 0.014, k.c('#d9a07a'), 10, cr * 0.98, k.c('#4a3a30'));
  box(k, [a0, v0 + 0.05, a0 + 0.08, v1 - 0.05], Y0, 0.06, '#a5653f');
  glow(k, a0 + 0.083, Y0 + 0.012, (v0 + v1) / 2, 0.008, 0.034, 0.06, '#ff8a33');
  // throwing shop: plaster and dark timber, tiled hip-and-ridge roof
  const s = k.r(0.02, 0.38, 0.86, 0.84), y = block(k, s, Y0, k.h(0.14), '#e6d6b4', { floors: 1, hex: '#7d8f94', wf: 0.72, frame: '#5a4030', bars: 3, plinth: '#5a4030' });
  hip(k, s, y, k.h(0.13), '#5f6c78', 0.045);
  // split red-pine stacks and pots drying on boards
  along(k.u(-0.9), k.u(-0.12), 0.17, (u) => stackOf(k, [u - 0.065, k.v(0.36), u + 0.065, k.v(0.36) + 0.06], 0.06, '#b07b4a', true));
  detail(f, () => along(k.v(0.6), k.v(0.9), 0.07, (v) => {
    box(k, [k.u(-0.88), v - 0.014, k.u(-0.14), v + 0.014], Y0 + 0.014, 0.006, '#9a7650');
    along(k.u(-0.86), k.u(-0.16), 0.045, (u, i) => f.cyl(f.b.s, u, Y0 + 0.02, v, 0.009, 0.02, k.c(['#7f9a86', '#c9b28a', '#6d5140'][i % 3]), 6, 0.013));
  }));
  trees(k, 2, 0.09, -0.9, 0.9, 0.3, 0.6, true);
  tree(k, k.u(0.88), k.v(-0.1), 0.6, true);
  lamps(k, 0, 0, 0.8, 0.8);
}

/** Quadrangle screw works: street range with a clock gate tower, north-light machine shop behind. */
function buildClockGateScrewWorks(lot: Lot): void {
  const k = mk(lot, 5203);
  ground(k, '#9d8f7c');
  const fr = k.r(-0.96, 0.3, 0.96, 0.74), y = block(k, fr, Y0, k.h(0.27), '#a9503a', { floors: 2, arch: true, bands: true, corn: true, plinth: '#6f4437', bars: 1, top: '#6c6f72' });
  gable(k, fr, y, k.h(0.1), '#66747f', '#a9503a');
  const mach = k.r(-0.96, -0.96, 0.52, -0.02), my = block(k, mach, Y0, k.h(0.16), '#b0573f', { floors: 1, sides: [1, 3], bars: 2 });
  saw(k, mach, my, Math.max(3, Math.round(k.hv * 5)), k.h(0.1), '#6f7f8c', '#b0573f');
  // gate tower astride the range
  const tw = Math.min(k.u(0.2), 0.17), t: R = [-tw, k.v(0.26), tw, k.v(0.8)], th = k.h(0.5);
  block(k, t, Y0, th, '#b8604a', { blind: true, corn: true, top: '#6c6f72' });
  box(k, inset(t, -0.008), Y0 + k.h(0.29), 0.012, '#e0d2ae');
  archFace(k.f, k.f.b.s, 0, t[3], 0, 1, 0, tw * 0.62, Y0, Y0 + k.h(0.2), k.c('#3f3430'), 0, 0.005);
  glow(k, 0, Y0 + k.h(0.21), t[3] + 0.012, 0.03, 0.026, 0.016, '#ffd48a');
  for (const [sd, w] of [[0, t[3]], [1, t[2]]] as [Side, number][]) clock(k, sd, w, sd ? (t[1] + t[3]) / 2 : 0, Y0 + th * 0.79, tw * 0.52);
  hip(k, t, Y0 + th, k.h(0.17), '#5a8f7e', 0.02);
  const eng = k.r(0.6, -0.96, 0.96, -0.3), ey = block(k, eng, Y0, k.h(0.24), '#a9503a', { arch: true, floors: 1, hf: 0.7, bars: 2 });
  hip(k, eng, ey, k.h(0.1), '#66747f');
  chimney(k, k.u(0.78), k.v(-0.1), Y0, k.h(0.85), 0.045, '#a34a35');
  goods(k, k.r(-0.6, 0.04, 0.5, 0.24), 'barrels', 0.12, '#7d868e');
  lamps(k, 0, -0.85, 0.85, 0.42);
  trees(k, 0, 0.07, -0.95, -0.3, 0.22, 0.4);
  trees(k, 0, 0.07, 0.3, 0.95, 0.22, 0.4);
}

/** Steel foundry whose crane runway sails out of the hall over an open pouring yard. */
function buildCastingCraneFoundry(lot: Lot): void {
  const k = mk(lot, 5204), f = k.f;
  ground(k, '#7f7a72');
  const hall = k.r(-0.96, -0.96, 0.96, -0.2), h = k.h(0.36), y = block(k, hall, Y0, h, '#58748a', { blind: true, top: '#66727c', plinth: '#b5573a' });
  wins(k, hall, [0, 1, 3], Y0 + h * 0.62, h * 0.32, 1, { bw: 0.17, wf: 0.86, hf: 0.8, bars: 3, frame: '#3f5262' });
  gable(k, hall, y, k.h(0.11), '#77848f', '#58748a');
  monitor(k, [k.u(-0.8), (hall[1] + hall[3]) / 2 - k.v(0.12), k.u(0.8), (hall[1] + hall[3]) / 2 + k.v(0.12)], y + k.h(0.07), k.h(0.09), '#4d687c', '#8a96a0', true);
  // open mouth with furnace light
  const m0 = k.u(-0.46), m1 = k.u(0.3);
  fc(k, 's', 0, hall[3], m0, m1, Y0, Y0 + h * 0.58, k.c('#33302f'), 0.008);
  glow(k, k.u(-0.24), Y0 + 0.01, hall[3] + 0.012, 0.09, 0.055, 0.008, '#ff8a2e', 3.2);
  glow(k, k.u(0.12), Y0 + 0.01, hall[3] + 0.012, 0.07, 0.04, 0.008, '#ffb347', 3);
  // runway: trestles, rails, crane bridge and ladle
  const ry = Y0 + h * 0.6, v1 = k.v(0.86);
  for (const u of [m0, m1]) {
    along(hall[3] + 0.04, v1 + 0.04, 0.24, (v) => {
      strut(k, [u - 0.035, Y0, v], [u, ry, v], 0.008, '#c98a2e');
      strut(k, [u + 0.035, Y0, v], [u, ry, v], 0.008, '#c98a2e');
    });
    box(k, [u - 0.012, hall[3] + 0.001, u + 0.012, v1], ry, 0.026, '#d99a32', undefined, true);
  }
  const cv = k.v(0.3);
  for (const d of [-0.032, 0.032]) box(k, [m0 - 0.02, cv + d - 0.012, m1 + 0.02, cv + d + 0.012], ry + 0.026, 0.034, '#e8b13a', undefined, true);
  const lu = k.u(0), ly = ry - k.h(0.12);
  box(k, [lu - 0.03, cv - 0.03, lu + 0.03, cv + 0.03], ry + 0.06, 0.02, '#3f464d');
  f.box(f.b.m, lu, ly + 0.05, cv, 0.006, ry - ly - 0.03, 0.006, k.c('#2f343a'));
  f.cyl(f.b.s, lu, ly, cv, 0.03, 0.05, k.c('#6a5a50'), 10, 0.038);
  glow(k, lu, ly + 0.05, cv, 0.045, 0.006, 0.045, '#ffa63d', 3.2);
  // mould rows on the pouring floor
  zone(k, [m0 + 0.05, hall[3] + 0.05, m1 - 0.05, v1], '#5d554c');
  along(k.v(0.42), k.v(0.84), 0.1, (v, j) => along(m0 + 0.08, m1 - 0.08, 0.12, (u, i) => {
    f.box(f.b.s, u, Y0 + 0.003, v, 0.07, 0.03, 0.055, k.c('#8f6f52'));
    if ((i + j) % 3 === 0) glow(k, u, Y0 + 0.033, v, 0.03, 0.004, 0.02, '#ff9a3a', 3);
  }));
  for (const [i, hex] of ['#8a5a44', '#6f7c86', '#a8723a'].entries()) {
    const v = k.v(-0.05 + i * 0.3);
    box(k, [k.u(0.52), v - 0.01, k.u(0.94), v + 0.004], Y0, 0.05, '#b9ad97');
    heap(k, k.u(0.73), v + k.v(0.13), Math.min(0.09, k.v(0.12)), 0.06, hex);
  }
  chimney(k, k.u(-0.74), k.v(-0.06), Y0, k.h(0.72), 0.05, '#8e98a1', '#c9563d');
  lorries(k, k.u(-0.92), k.u(-0.56), k.v(0.62), 0.11);
  lamps(k, 0, -0.8, 0.8, 0.6, 0.18);
}

/** Factory for modular timber homes: a tall glulam-arched hall with finished house units waiting in the yard. */
function buildTimberModularWorks(lot: Lot): void {
  const k = mk(lot, 5205), f = k.f;
  ground(k, '#b9a27c');
  zone(k, k.r(-0.98, 0.72, 0.98, 0.98), '#6d9d4a');
  const r = k.r(-0.96, -0.94, 0.4, 0.06), y = Y0 + 0.03;
  box(k, inset(r, -0.006), Y0, 0.03, '#a59a86');
  vault(k, r, y, k.h(0.42), '#e2cfa8', '#d8a566', true, '#c07a3a', false);
  // glazed street-side end wall on +u
  const [w, a0, a1] = edge(r, 1), vm = (a0 + a1) / 2, hw = (a1 - a0) / 2;
  along(a0 + 0.02, a1 - 0.02, 0.13, (a, i, n) => {
    const t = (a - vm) / hw, top = Math.sqrt(Math.max(0, 1 - (Math.abs(t) + 0.5 / n) ** 2)) * k.h(0.42), g = ((a1 - a0 - 0.04) / n) * 0.42;
    if (top > 0.07) pane(k, 1, w, a - g, a + g, y + 0.012, y + top * 0.9, i, '#7fb0bd', 0.006);
  });
  // long rooflight and solar strip
  const top = y + k.h(0.42);
  box(k, [r[0] + 0.06, (r[1] + r[3]) / 2 - 0.05, r[2] - 0.06, (r[1] + r[3]) / 2 + 0.05], top - 0.012, 0.03, '#d8c39a', '#8db8c4');
  // house units: some wrapped, some finished, one on a low-loader
  const cols = ['#d4694a', '#e0b34c', '#5a8ea6', '#8fae6a', '#c98d5a'];
  along(k.v(0.24), k.v(0.62), 0.24, (v, j) => along(k.u(-0.9), k.u(0.36), 0.25, (u, i) => {
    const q: R = [u - 0.09, v - 0.06, u + 0.09, v + 0.06], hh = 0.095, ci = (i * 2 + j * 3) % 5;
    box(k, q, Y0 + 0.012, hh, cols[ci], '#6f7a80');
    wins(k, q, [0, 1], Y0 + 0.012, hh, 1, { bw: 0.085, wf: 0.6, hf: 0.55 });
    if ((i + j) % 3 === 0) gable(k, q, Y0 + 0.012 + hh, 0.05, '#4f6270', cols[ci]);
  }));
  const off = k.r(0.5, -0.94, 0.94, -0.28), oy = block(k, off, Y0, k.h(0.27), '#c79257', { floors: 2, wf: 0.8, hf: 0.66, bars: 1, frame: '#8a5d36', top: '#7a9a55' });
  parapet(f, off[0] - 0.004, off[1] - 0.004, off[2] + 0.004, off[3] + 0.004, oy - 0.002, 0.026, 0.018, k.c('#e8d5ae'));
  solar(k, inset(off, 0.04), oy);
  // log and panel racks
  for (let i = 0; i < 3; i++) stackOf(k, k.r(0.52, -0.12 + i * 0.2, 0.92, 0.0 + i * 0.2), 0.04 + i * 0.016, ['#c9975a', '#d9b27a', '#b98247'][i], true);
  goods(k, k.r(0.5, 0.48, 0.9, 0.66), 'forks', 0.2);
  trees(k, 0, 0.09, -0.95, 0.95, 0.28, 0.5);
  lamps(k, 0, -0.7, 0.7, 0.7);
  // crated fittings, adhesive drums and a timber rail along the yard
  detail(f, () => {
    crateStack(f, k.u(-0.9), Y0, k.v(0.82), 4, k.c('#b98a55'));
    drums(f, k.u(-0.5), Y0, k.v(0.84), 3, k.c('#5a8ea6'), true);
    rail(f, k.u(0.1), k.u(0.9), Y0, k.v(0.9), k.c('#8a5d36'));
  });
}

/* ============================================================================================ */
/* Food plants                                                                                  */
/* ============================================================================================ */

/** Clapboard fish cannery standing over the water on timber piles, with a boat hoist. */
function buildPileCannery(lot: Lot): void {
  const k = mk(lot, 5206), f = k.f;
  ground(k, '#8f8a78');
  water(k, k.r(-0.98, -0.42, 0.98, 0.98), '#8a8068', '#3f8aa3');
  const dy = Y0 + k.h(0.07);
  const deck = (r: R): void => {
    box(k, r, dy, 0.016, '#7a6048', '#a58763');
    along(r[1] + 0.012, r[3] - 0.012, 0.15, (v) => along(r[0] + 0.012, r[2] - 0.012, 0.15, (u) => f.cyl(f.b.s, u, Y0 + 0.004, v, 0.009, dy - Y0, k.c('#5f4a38'), 6)));
  };
  deck(k.r(-0.94, -0.6, 0.4, 0.52));
  deck(k.r(0.4, -0.3, 0.6, 0.9));
  const a = k.r(-0.88, -0.52, 0.3, 0.0), h = k.h(0.2), y = block(k, a, dy + 0.016, h, '#b8483a', { floors: 1, bars: 2, frame: '#efe4cd', hf: 0.5 });
  const ty = gable(k, a, y, k.h(0.15), '#7b8790', '#b8483a');
  monitor(k, [a[0] + 0.08, (a[1] + a[3]) / 2 - 0.05, a[2] - 0.08, (a[1] + a[3]) / 2 + 0.05], ty - 0.05, 0.075, '#d9cdb2', '#66727c', true);
  const b = k.r(-0.86, 0.0, -0.3, 0.44), by = block(k, b, dy + 0.016, h * 0.86, '#d9b45e', { floors: 1, sides: [0, 1, 3], bars: 2, frame: '#f2ead6' });
  gable(k, b, by, k.h(0.12), '#8a959d', '#d9b45e', false);
  door(k, 0, b[3], (b[0] + b[2]) / 2, 0.09, dy + 0.016, 0.085, '#4f6b74');
  door(k, 0, a[3], k.u(0.02), 0.1, dy + 0.016, 0.09, '#5b3f2b');
  sign(k, 1, a[2], a[1] + 0.05, a[3] - 0.05, y - 0.05, y - 0.012, '#efe4cd', '#2f5f6f', 7);
  chimney(k, k.u(-0.7), k.v(-0.76), Y0, k.h(0.62), 0.038, '#6b737a', '#c9563d');
  const boiler = k.r(-0.6, -0.96, 0.3, -0.66);
  hip(k, boiler, block(k, boiler, Y0, k.h(0.13), '#a34f3c', { floors: 1 }), 0.06, '#7b8790');
  // boat hoist and boats
  strut(k, [k.u(0.5), dy, k.v(0.8)], [k.u(0.5), dy + k.h(0.26), k.v(0.8)], 0.012, '#6b4b34', true);
  strut(k, [k.u(0.42), dy + k.h(0.24), k.v(0.8)], [k.u(0.8), dy + k.h(0.3), k.v(0.8)], 0.009, '#6b4b34', true);
  boat(k, k.u(0.8), k.v(0.6), Y0 + 0.006, Math.min(0.3, k.v(0.5)), 0.085, false, '#2f6f8a');
  boat(k, k.u(-0.3), k.v(0.76), Y0 + 0.006, 0.24, 0.075, true, '#c9963a');
  if (k.hu > 0.8) boat(k, k.u(-0.76), k.v(0.8), Y0 + 0.006, 0.26, 0.08, true, '#4c8a62');
  goods(k, k.r(0.46, -0.9, 0.94, -0.5), 'crates', 0.09, '#c9a56a');
  detail(f, () => along(k.v(-0.2), k.v(0.6), 0.12, (v) => lampPost(f, k.u(0.57), v, dy + 0.014, 0.12, k.on)));
  lamps(k, 2, -0.8, 0.8, 0.6);
}

/** Banded red and cream biscuit factory: corner pavilions, mansards and a tall clock tower over the street range. */
function buildClockBiscuitWorks(lot: Lot): void {
  const k = mk(lot, 5207), f = k.f;
  ground(k, '#a9957c');
  const fr = k.r(-0.94, -0.16, 0.94, 0.4), h = k.h(0.34), y = block(k, fr, Y0, h, '#b5503c', { floors: 3, bands: true, corn: true, trim: '#ecd9ae', frame: '#ecd9ae', bars: 1, top: '#5d6a75', plinth: '#d8c497' });
  emitLoft(f, f.b.s, rectRing(fr[0], fr[1], fr[2], fr[3]), rectRing(fr[0] + 0.05, fr[1] + 0.05, fr[2] - 0.05, fr[3] - 0.05), y, y + k.h(0.09), k.c('#5a6976'), k.c('#77858f'));
  for (const s of [-1, 1]) {
    const p: R = s < 0 ? k.r(-0.97, -0.2, -0.64, 0.46) : k.r(0.64, -0.2, 0.97, 0.46), py = block(k, p, Y0, h * 1.12, '#bd5a44', { floors: 3, bands: true, corn: true, trim: '#ecd9ae', arch: true, bars: 1 });
    const ty = py + k.h(0.13);
    emitLoft(f, f.b.s, rectRing(p[0] - 0.008, p[1] - 0.008, p[2] + 0.008, p[3] + 0.008), rectRing(p[0] + 0.05, p[1] + 0.05, p[2] - 0.05, p[3] - 0.05), py, ty, k.c('#4f7f73'), k.c('#6a9a8c'));
    if (p[2] - p[0] > 0.12) parapet(f, p[0] + 0.05, p[1] + 0.05, p[2] - 0.05, p[3] - 0.05, ty - 0.001, 0.016, 0.006, k.c('#d8b04a'));
  }
  const tw = 0.075 * (0.7 + k.k * 0.4), tv = k.v(0.42), t: R = [-tw, tv - tw * 2, tw, tv], th = k.h(0.66);
  block(k, t, Y0, th, '#c05f48', { blind: true, corn: true, trim: '#ecd9ae' });
  for (let i = 1; i < 6; i++) box(k, inset(t, -0.004), Y0 + (th * i) / 6.6, 0.012, '#ecd9ae');
  for (const sd of [0, 1] as Side[]) clock(k, sd, sd ? t[2] : t[3], sd ? tv - tw : 0, Y0 + th - tw * 0.9, tw * 0.66);
  emitLoft(f, f.b.s, rectRing(t[0] - 0.012, t[1] - 0.012, t[2] + 0.012, t[3] + 0.012), rectRing(-0.012, tv - tw - 0.012, 0.012, tv - tw + 0.012), Y0 + th, Y0 + th + k.h(0.2), k.c('#4f7f73'), k.c('#d8b04a'));
  archFace(f, f.b.s, 0, tv, 0, 1, 0, tw * 0.6, Y0, Y0 + 0.11, k.c('#4a3328'), 0, 0.007);
  const bake = k.r(-0.94, -0.94, 0.7, -0.22), by = block(k, bake, Y0, k.h(0.17), '#a84a38', { floors: 1, sides: [1, 2, 3], bars: 2 });
  saw(k, bake, by, Math.max(3, Math.round(k.hu * 6)), k.h(0.09), '#7b8893', '#a84a38', 1);
  for (const v of [-0.8, -0.5]) chimney(k, k.u(0.84), k.v(v), Y0, k.h(0.5), 0.032, '#a84a38', '#ecd9ae');
  zone(k, k.r(-0.98, 0.52, 0.98, 0.8), '#7d7a74');
  lorries(k, k.u(-0.9), k.u(0.9), k.v(0.66), 0.13);
  hedge(k, k.r(-0.96, 0.86, -0.16, 0.96));
  hedge(k, k.r(0.16, 0.86, 0.96, 0.96));
  lamps(k, 0, -0.9, 0.9, 0.36);
}

/**
 * Iron-framed chocolate mill standing on stone piers across a river, its diagonal frame filled with patterned brick
 * (after the 1872 Saulnier mill at Noisiel, France).
 */
function buildRiverChocolateMill(lot: Lot): void {
  const k = mk(lot, 5208), f = k.f;
  ground(k, '#7aa050');
  water(k, k.r(-0.62, -0.98, 0.62, 0.98), '#b7ab92', '#4b97a8');
  const m = k.r(-0.78, -0.34, 0.78, 0.2), py = Y0 + k.h(0.1);
  for (const x of [-0.62, -0.21, 0.21, 0.62]) {
    const u = k.u(x), a = 0.032;
    prism(k, [[u + a, m[3] - 0.01], [u + a, m[1] + 0.01], [u, m[1] - 0.05], [u - a, m[1] + 0.01], [u - a, m[3] - 0.01], [u, m[3] + 0.05]], Y0 + 0.004, py - Y0, '#c3b59a', '#d6cab0');
  }
  const h = k.h(0.42), y = block(k, m, py, h, '#d99c58', { floors: 4, frame: '#8a3f30', hf: 0.5, wf: 0.44, top: '#6f4437', bw: 0.115 });
  box(k, inset(m, -0.012), py, 0.02, '#4f6a72');
  // exposed diagonal iron lattice
  for (const side of [0, 1] as Side[]) {
    const [w, a0, a1] = edge(m, side), n = Math.max(2, Math.round((a1 - a0) / 0.23)), c = (a1 - a0) / n;
    detail(f, () => {
      for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) for (const d of [0, 1]) {
        const p = (a: number, yy: number): V3 => (side ? [w + 0.004, yy, a] : [a, yy, w + 0.004]);
        strut(k, p(a0 + (i + d) * c, py + 0.02 + (j * (h - 0.03)) / 2), p(a0 + (i + 1 - d) * c, py + 0.02 + ((j + 1) * (h - 0.03)) / 2), 0.0035, '#7c3527', true);
      }
    });
  }
  const ty = pitchedRoof(f, m[0], m[1], m[2], m[3], y, k.h(0.13), k.c('#b5603f'), { ridgeU: true, gableWall: k.c('#d99c58'), dormers: 3, lit: 0, trim: k.c('#4f6a72') });
  const bt: R = [-0.045, (m[1] + m[3]) / 2 - 0.045, 0.045, (m[1] + m[3]) / 2 + 0.045];
  box(k, bt, ty - 0.03, 0.1, '#4f6a72');
  clock(k, 0, bt[3], 0, ty + 0.035, 0.03);
  hip(k, bt, ty + 0.07, 0.07, '#b5603f', 0.012);
  // bank buildings and footbridge
  const l = k.r(-0.97, -0.92, -0.7, -0.42), rr = k.r(0.7, 0.26, 0.97, 0.86);
  gable(k, l, block(k, l, Y0, k.h(0.2), '#c9844a', { bars: 1 }), k.h(0.1), '#b5603f', '#c9844a', false);
  gable(k, rr, block(k, rr, Y0, k.h(0.17), '#d3a567', { bars: 1, floors: 1 }), k.h(0.1), '#b5603f', '#d3a567', false);
  box(k, k.r(-0.7, 0.68, 0.7, 0.8), Y0 + 0.035, 0.012, '#8a6a4c');
  for (const v of [0.69, 0.79]) detail(f, () => along(k.u(-0.68), k.u(0.68), 0.09, (u) => f.box(f.b.s, u, Y0 + 0.047, k.v(v), 0.005, 0.024, 0.005, k.c('#7c3527'))));
  for (const [a, b] of [[-0.84, 0.0], [-0.84, 0.42], [-0.84, 0.88], [0.84, -0.86], [0.84, -0.5]]) tree(k, k.u(a), k.v(b), 0.55);
  wheel(k, 0, m[3] + 0.055, Y0 + k.h(0.09), k.h(0.085), 'v', 0.05);
  goods(k, k.r(-0.95, 0.1, -0.7, 0.3), 'barrels', 0.12, '#8c5a3a');
  lamps(k, 1, -0.8, 0.8, 0.5);
  glow(k, k.u(-0.66), Y0 + 0.05, k.v(0.66), 0.02, 0.022, 0.02, '#ffd48a');
}

/** Beet sugar campaign plant: giant white silos, a lime kiln and heaps of beet on a washed apron. */
function buildBeetSugarWorks(lot: Lot): void {
  const k = mk(lot, 5209), f = k.f;
  ground(k, '#9a9080');
  zone(k, k.r(0.02, 0.3, 0.98, 0.98), '#7d7568');
  const r = Math.min(k.u(0.26), k.v(0.3)), sh = k.h(0.5);
  for (const [u, v] of [[-0.66, -0.62], [-0.66, 0.06]]) {
    tank(k, k.u(u), k.v(v), Y0, r, sh, '#e9dcc0', { roof: 'dome', roofHex: '#d0dbe0', hoop: '#c9563d', seg: 18 });
    detail(f, () => { for (let i = 0; i < 18; i += 3) { const a = ((i + 0.5) / 18) * Math.PI * 2; f.box(f.b.s, k.u(u) + Math.cos(a) * r * 0.99, Y0, k.v(v) + Math.sin(a) * r * 0.99, 0.012, sh - 0.003, 0.012, k.c('#d3c4a4')); } });
  }
  const main = k.r(-0.22, -0.94, 0.62, -0.24), y = block(k, main, Y0, k.h(0.36), '#a8503b', { floors: 3, bars: 2, bands: true, trim: '#dcc79a', par: 0.02 });
  const up = k.r(-0.1, -0.86, 0.26, -0.36), uy = block(k, up, y - 0.004, k.h(0.17), '#b35c45', { floors: 1, bars: 3, hf: 0.7 });
  hip(k, up, uy, k.h(0.09), '#6b7a86');
  for (const x of [0.38, 0.52]) tank(k, k.u(x), k.v(-0.6), y - 0.004, 0.04, 0.08, '#cfd8de', { roof: 'cone', metal: true });
  // lime kiln: tapered steel shaft with a skip hoist
  const lu = k.u(0.8), lv = k.v(-0.62);
  lathe(k, lu, lv, Y0, [[0.075, k.h(0.14)], [0.062, k.h(0.28)], [0.07, 0.02], [0.05, k.h(0.07)], [0.02, 0]], '#8a6f5a', 12);
  strut(k, [lu, Y0 + 0.01, k.v(-0.16)], [lu, Y0 + k.h(0.44), lv + 0.05], 0.014, '#c98a2e');
  gallery(k, [k.u(-0.6), Y0 + sh + r * 0.35, k.v(-0.28)], [k.u(-0.02), Y0 + k.h(0.44), k.v(-0.5)], 0.022, '#7fa0b0', false);
  gallery(k, [k.u(-0.66), Y0 + sh + r * 0.42, k.v(-0.62)], [k.u(-0.66), Y0 + sh + r * 0.42, k.v(0.06)], 0.022, '#7fa0b0', false);
  chimney(k, k.u(0.84), k.v(-0.9), Y0, k.h(0.82), 0.036, '#d9cfba', '#c9563d');
  // beet heaps, flume and sampling cabin
  along(k.u(0.14), k.u(0.94), 0.24, (u, i) => along(k.v(0.36), k.v(0.94), 0.22, (v, j) => heap(k, u, v, 0.1, 0.075 + ((i + j) % 2) * 0.02, (i + j) % 2 ? '#b58d62' : '#a67c55')));
  water(k, k.r(0.02, 0.1, 0.94, 0.22), '#b9ad97', '#7f8f7a');
  gallery(k, [k.u(0.3), Y0 + 0.02, k.v(0.24)], [k.u(0.3), Y0 + k.h(0.22), k.v(-0.22)], 0.018, '#c98a2e', false);
  const cab = k.r(-0.4, 0.5, -0.12, 0.72);
  gable(k, cab, block(k, cab, Y0, 0.095, '#d8b56a', { floors: 1 }), 0.05, '#6b7a86', '#d8b56a');
  lorries(k, k.u(-0.92), k.u(-0.5), k.v(0.66), 0.12);
  lamps(k, 0, -0.85, 0.85, 0.5, 0.18);
}

/** Tomato cannery beside its own glasshouses: ridge-and-furrow glass, a red process hall and round pulp tanks. */
function buildGlasshouseCannery(lot: Lot): void {
  const k = mk(lot, 5210), f = k.f;
  ground(k, '#a8a08c');
  const g = k.r(-0.96, -0.94, 0.02, 0.94), gh = k.h(0.12), n = Math.max(4, Math.round((g[2] - g[0]) / 0.17));
  box(k, inset(g, -0.004), Y0, 0.018, '#d9d2bf', '#6d8a45');
  along(g[1] + 0.05, g[3] - 0.05, 0.075, (v) => hedge(k, [g[0] + 0.03, v - 0.016, g[2] - 0.03, v + 0.016], '#4f9138', 0.075));
  detail(f, () => along(g[1] + 0.05, g[3] - 0.05, 0.075, (v, j) => along(g[0] + 0.05, g[2] - 0.05, 0.07, (u, i) => { if ((i + j) % 2) f.box(f.b.s, u, Y0 + 0.074, v, 0.014, 0.012, 0.014, k.c('#d8432f')); })));
  const gl = dayGlassTint(k.c('#b4e0c4'), COOL_LIT, k.on, 0.15), w = (g[2] - g[0]) / n, y1 = Y0 + gh, rr = k.h(0.055), fr = '#eef0ea';
  // glazed eaves walls are left open above the beds; only frames and roof glass are drawn, so the crop shows through
  for (let i = 0; i <= n; i++) for (const v of [g[1], (g[1] + g[3]) / 2, g[3]]) f.box(f.b.s, g[0] + i * w, Y0 + 0.018, v, 0.009, gh - 0.018, 0.009, k.c(fr));
  for (let i = 0; i < n; i++) {
    const a = g[0] + i * w, b = a + w, m = (a + b) / 2;
    f.quad(f.b.g, [a, y1, g[1]], [a, y1, g[3]], [m, y1 + rr, g[3]], [m, y1 + rr, g[1]], gl, k.on && i % 2 ? 0.15 : 0);
    f.quad(f.b.g, [b, y1, g[3]], [b, y1, g[1]], [m, y1 + rr, g[1]], [m, y1 + rr, g[3]], shade(gl, 0.92), k.on && i % 3 ? 0.17 : 0);
    detail(f, () => along(g[1], g[3], 0.12, (v) => {
      strut(k, [a, y1 + 0.003, v], [m, y1 + rr + 0.002, v], 0.0025, fr, true);
      strut(k, [m, y1 + rr + 0.002, v], [b, y1 + 0.003, v], 0.0025, fr, true);
    }));
    // ridge vents propped open
    if (i % 2) along(g[1] + 0.1, g[3] - 0.1, 0.36, (v) => slab4(k, [[m + 0.004, y1 + rr + 0.008, v + 0.09], [m + w * 0.4, y1 + rr + 0.006, v + 0.09], [m + w * 0.4, y1 + rr + 0.006, v - 0.09], [m + 0.004, y1 + rr + 0.008, v - 0.09]], 0.005, k.c('#e6efe6')));
    box(k, [m - 0.005, g[1], m + 0.005, g[3]], y1 + rr - 0.003, 0.009, fr);
    box(k, [a - 0.005, g[1], a + 0.005, g[3]], y1 - 0.004, 0.01, '#d5dbd8');
    strut(k, [a, y1, g[3]], [m, y1 + rr, g[3]], 0.004, fr, true);
    strut(k, [m, y1 + rr, g[3]], [b, y1, g[3]], 0.004, fr, true);
  }
  const p = k.r(0.16, -0.94, 0.96, 0.02), y = block(k, p, Y0, k.h(0.27), '#c9452f', { blind: true, top: '#7f8a90', plinth: '#e8dcc2' });
  wins(k, p, [0, 1], Y0 + k.h(0.17), k.h(0.09), 1, { bw: 0.14, wf: 0.86, hf: 0.7 });
  saw(k, [p[0], p[1], p[2], p[3]], y, Math.max(3, Math.round(k.hv * 5)), k.h(0.08), '#dfe3df', '#b53d2a');
  sign(k, 1, p[2], p[1] + 0.06, p[3] - 0.06, Y0 + k.h(0.1), Y0 + k.h(0.155), '#e8dcc2', '#c9452f', 6);
  doors(k, 0, p[3], p[0] + 0.03, p[2] - 0.03, 0.15, Y0, 0.09, '#e8dcc2');
  canopy(k, 0, p[3], p[0], p[2], Y0 + 0.115, 0.1, '#5f9a48', 0.26);
  along(k.u(0.24), k.u(0.94), 0.2, (u, i) => tank(k, u, k.v(0.84), Y0, 0.07, k.h(0.13), i % 2 ? '#d8573c' : '#e2e4de', { roof: 'dome', legs: 0.035, seg: 12 }));
  lorries(k, k.u(0.2), k.u(0.94), k.v(0.42), 0.13);
  lamps(k, 1, 0.1, 0.9, 0.4);
}

/* ============================================================================================ */
/* Motor, tram and cycle works                                                                  */
/* ============================================================================================ */

/** Bicycle works: a gable with a giant spoked-wheel window and a banked timber test track in front. */
function buildWheelGableCycleWorks(lot: Lot): void {
  const k = mk(lot, 5211), f = k.f;
  ground(k, '#8f9a6a');
  const a = k.r(-0.96, -0.94, 0.0, 0.02), h = k.h(0.22), y = block(k, a, Y0, h, '#b4573c', { floors: 2, sides: [0, 1, 3], bars: 1, trim: '#ead9b0', bands: true, plinth: '#6b4a3c' });
  const gh = k.h(0.24);
  gable(k, a, y, gh, '#5f7f86', '#b4573c', false);
  // wheel window in the street gable
  const cu = (a[0] + a[2]) / 2, cy = y + gh * 0.4, wr = Math.min(gh * 0.42, (a[2] - a[0]) * 0.22), w = a[3];
  f.hcylV(f.b.s, w - 0.008, w + 0.012, cu, cy, wr * 1.14, k.c('#ead9b0'), 20);
  const g = dayGlassTint(k.c('#6fa3ad'), COOL_LIT, k.on, 0.15);
  for (let i = 0; i < 20; i++) {
    const p = (j: number): V3 => [cu + Math.cos((j / 20) * Math.PI * 2) * wr, cy + Math.sin((j / 20) * Math.PI * 2) * wr, w + 0.0145];
    f.tri(f.b.g, [cu, cy, w + 0.0145], p(i), p(i + 1), g, k.on ? 0.17 : 0);
    if (i % 2 === 0) strut(k, [cu, cy, w + 0.018], [p(i)[0], p(i)[1], w + 0.018], 0.0028, '#3f4a4e', true);
  }
  f.hcylV(f.b.s, w + 0.015, w + 0.024, cu, cy, wr * 0.16, k.c('#d8a83c'), 10);
  door(k, 0, w, cu, 0.1, Y0, 0.1, '#2f5f5a', true, 0.013);
  const b = k.r(0.0, -0.94, 0.96, -0.24), by = block(k, b, Y0, k.h(0.16), '#c0694a', { floors: 1, sides: [0, 1, 2], bars: 2 });
  saw(k, b, by, Math.max(3, Math.round(k.hu * 5)), k.h(0.09), '#6f8a8c', '#c0694a', 1);
  // banked oval: boards, inner lawn, start line
  const cx = k.u(0.24), cv = k.v(0.48), ru = k.u(0.7), rv = k.v(0.4);
  prism(k, stadium(cx, cv, ru, rv), Y0, 0.03, '#a8703c', '#c98a4c', stadium(cx, cv, ru * 0.985, rv * 0.97));
  prism(k, stadium(cx, cv, ru * 0.82, rv * 0.62), Y0 + 0.02, 0.014, '#ead9b0', '#6aa048');
  box(k, [cx - 0.006, cv + rv * 0.64, cx + 0.006, cv + rv * 0.94], Y0 + 0.0305, 0.003, '#f0e8d4');
  detail(f, () => along(cx - ru * 0.5, cx + ru * 0.5, 0.09, (u, i) => {
    if (k.dead) return;
    for (const d of [-0.012, 0.012]) f.cyl(f.b.m, u + d, Y0 + 0.031, cv + rv * 0.8, 0.0065, 0.013, k.c('#2f343a'), 6);
    f.box(f.b.s, u, Y0 + 0.04, cv + rv * 0.8, 0.018, 0.02, 0.008, k.c(['#d64b3c', '#e3b23c', '#3f86b0'][i % 3]));
  }));
  // small timber stand
  for (let i = 0; i < 3; i++) box(k, [cx - ru * 0.3, cv - rv * 0.3 - i * 0.022, cx + ru * 0.3, cv - rv * 0.3 - i * 0.022 + 0.022], Y0 + 0.033, 0.014 + i * 0.016, i % 2 ? '#b98c58' : '#cfa36c');
  chimney(k, k.u(0.86), k.v(-0.12), Y0, k.h(0.62), 0.036, '#b4573c');
  tree(k, k.u(-0.84), k.v(0.3), 0.55);
  tree(k, k.u(-0.84), k.v(0.84), 0.5);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Tramcar works: triple-gabled erecting shed, traverser pit and finished trams on the exit tracks. */
function buildTraverserTramWorks(lot: Lot): void {
  const k = mk(lot, 5212), f = k.f;
  ground(k, '#8c8478');
  const n = 3, h = k.h(0.2), v0 = k.v(-0.96), v1 = k.v(-0.14), u0 = k.u(-0.96), u1 = k.u(0.6), w = (u1 - u0) / n;
  const tram = (u: number, v: number, hex: string): void => {
    f.box(f.b.s, u, Y0 + 0.012, v, 0.056, 0.03, 0.19, k.c(hex));
    f.box(f.b.s, u, Y0 + 0.042, v, 0.054, 0.028, 0.18, k.c('#efe2c0'), { top: k.c('#5d6a70') });
    f.box(f.b.s, u, Y0 + 0.07, v, 0.03, 0.01, 0.14, k.c('#efe2c0'), { top: k.c('#6f7c82') });
    detail(f, () => { along(v - 0.085, v + 0.085, 0.03, (a, i) => pane(k, 1, u + 0.027, a - 0.01, a + 0.01, Y0 + 0.046, Y0 + 0.064, i + 90, '#4f7f92', 0.0015)); });
  };
  const cols = ['#a8382e', '#2f6b4f', '#c98f2e'];
  for (let i = 0; i < n; i++) {
    const r: R = [u0 + i * w, v0, u0 + (i + 1) * w, v1], y = block(k, r, Y0, h, '#a8553d', { blind: true, top: '#5d6a75' });
    if (i === 0) wins(k, r, [3], Y0 + 0.02, h - 0.03, 1, { arch: true, hf: 0.75 });
    if (i === n - 1) wins(k, r, [1], Y0 + 0.02, h - 0.03, 1, { arch: true, hf: 0.75, bars: 1 });
    const t = gable(k, r, y, k.h(0.12), '#61717d', '#a8553d', false, 0.008);
    monitor(k, [(r[0] + r[2]) / 2 - 0.035, v0 + 0.05, (r[0] + r[2]) / 2 + 0.035, v1 - 0.05], t - 0.035, 0.05, '#d9cba6', '#61717d', false);
    const m = (r[0] + r[2]) / 2;
    f.face(f.b.s, m, v1, 0, 1, -w * 0.36, w * 0.36, Y0, Y0 + h * 0.78, k.c('#3a3633'), 0, 0.005);
    for (const s of [-1, 1]) box(k, [m + s * w * 0.4 - 0.012, v1, m + s * w * 0.4 + 0.012, v1 + 0.012], Y0, h, '#e0cfa4');
    glow(k, m, Y0 + h * 0.8, v1 + 0.008, w * 0.5, 0.012, 0.012, '#ffd48a');
    const hf = k.on ? 1 : 0;
    if (hf) fc(k, 'e', 0, v1, m - w * 0.3, m + w * 0.3, Y0 + h * 0.4, Y0 + h * 0.7, rgb('#ffc979'), 0.008, 2.55);
    const tv = k.v(0.62);
    track(k, k.v(0.12), k.v(0.98), m, false);
    tram(m, tv, cols[i]);
    if (k.hv > 0.8) tram(m, tv - 0.26, cols[(i + 1) % 3]);
  }
  // traverser pit with a car on the table
  const pit: R = [u0, k.v(-0.12), u1 + 0.02, k.v(0.1)];
  zone(k, pit, '#5c564e', 2);
  for (const d of [0.25, 0.75]) box(k, [pit[0], pit[1] + (pit[3] - pit[1]) * d - 0.004, pit[2], pit[1] + (pit[3] - pit[1]) * d + 0.004], Y0 + 0.007, 0.006, '#98a2ac', undefined, true);
  box(k, [k.u(-0.24), pit[1] + 0.008, k.u(-0.24) + 0.1, pit[3] - 0.008], Y0 + 0.013, 0.012, '#c98a2e', '#6f7780');
  // power house and offices
  const o = k.r(0.68, -0.96, 0.96, -0.3), oy = block(k, o, Y0, k.h(0.27), '#b9634a', { floors: 2, arch: true, bands: true, corn: true, bars: 1 });
  hip(k, o, oy, k.h(0.09), '#61717d');
  chimney(k, k.u(0.82), k.v(-0.12), Y0, k.h(0.74), 0.042, '#a8553d');
  for (const v of [0.24, 0.52, 0.8]) goods(k, [k.u(0.7), k.v(v) - 0.04, k.u(0.96), k.v(v) + 0.04], v > 0.5 ? 'pallets' : 'barrels', 0.09, '#7f8a92');
  // overhead wire masts
  for (const u of [u0 + 0.01, u1 + 0.02]) for (const v of [0.24, 0.92]) f.cyl(f.b.m, u, Y0, k.v(v), 0.006, 0.2, k.c('#3f4a4e'), 6);
  for (const v of [0.24, 0.92]) box(k, [u0 + 0.01, k.v(v) - 0.002, u1 + 0.02, k.v(v) + 0.002], Y0 + 0.19, 0.005, '#3f4a4e', undefined, true);
  lamps(k, 1, 0.1, 0.9, 0.4);
}

/** Streamlined tyre works: a stepped Deco entrance tower between long ribbon-window wings, with a giant tyre gate. */
function buildDecoTyreWorks(lot: Lot): void {
  const k = mk(lot, 5213), f = k.f;
  ground(k, '#a39885');
  const h = k.h(0.2);
  for (const s of [-1, 1]) {
    const w = s < 0 ? k.r(-0.96, -0.3, -0.2, 0.24) : k.r(0.2, -0.3, 0.96, 0.24), y = block(k, w, Y0, h, '#d8c08a', { floors: 2, wf: 0.94, hf: 0.42, bw: 0.17, sides: s < 0 ? [0, 3] : [0, 1], frame: '#a34a38', top: '#8a7f6e', plinth: '#a34a38' });
    box(k, inset(w, -0.006), Y0 + h * 0.5 - 0.004, 0.01, '#a34a38');
    parapet(f, w[0] - 0.006, w[1] - 0.006, w[2] + 0.006, w[3] + 0.006, y - 0.003, 0.03, 0.02, k.c('#e9d9b2'));
    // rounded end bay
    const eu = s < 0 ? w[0] + 0.03 : w[2] - 0.03;
    f.cyl(f.b.s, eu, Y0, w[3] - 0.012, 0.05, h + 0.05, k.c('#e2cb95'), 14, 0.05, k.c('#a34a38'));
  }
  const steps: [number, number][] = [[0.24, 0.36], [0.17, 0.47], [0.1, 0.57]];
  steps.forEach(([w, th], i) => {
    const r = k.r(-w, -0.34 + i * 0.07, w, 0.34 - i * 0.05);
    box(k, r, Y0, k.h(th), i % 2 ? '#cfb478' : '#e2cb95', '#a34a38');
    for (const x of [-0.6, -0.2, 0.2, 0.6]) {
      const c = ((r[2] - r[0]) / 2) * x;
      pane(k, 0, r[3], c - 0.008, c + 0.008, Y0 + (i ? k.h(steps[i - 1][1]) + 0.012 : 0.13), Y0 + k.h(th) - 0.02, i * 5 + Math.round(x * 5), '#5f97a0');
    }
  });
  glow(k, 0, Y0 + k.h(0.57), k.v(0.0), 0.05, 0.02, 0.05, '#ffdf9a');
  // the great tyre over the entrance path
  const tr = k.h(0.135), tv = k.v(0.56);
  torus(k, 0, tv, Y0 + tr * 1.3, tr, tr * 0.3, '#4a4d52');
  f.hcylV(f.b.m, tv - 0.012, tv + 0.012, 0, Y0 + tr * 1.3, tr * 0.72, k.c('#d8b45a'), 16);
  f.hcylV(f.b.m, tv - 0.02, tv + 0.02, 0, Y0 + tr * 1.3, tr * 0.24, k.c('#a34a38'), 12);
  box(k, [-tr * 0.95, tv - 0.05, tr * 0.95, tv + 0.05], Y0, tr * 0.16, '#e2cb95');
  for (const s of [-1, 1]) { hedge(k, s < 0 ? k.r(-0.96, 0.72, -0.2, 0.92) : k.r(0.2, 0.72, 0.96, 0.92), '#5a9a45', 0.014); cars(k, k.u(s < 0 ? -0.9 : 0.26), k.u(s < 0 ? -0.26 : 0.9), k.v(0.48)); }
  // curing hall behind: three long vaults, vents and stack
  const b = k.r(-0.96, -0.96, 0.7, -0.34);
  box(k, b, Y0, k.h(0.15), '#b9a274', '#8a7f6e');
  const c = (b[2] - b[0]) / 3;
  for (let i = 0; i < 3; i++) vault(k, [b[0] + i * c + 0.006, b[1] + 0.006, b[0] + (i + 1) * c - 0.006, b[3] - 0.006], Y0 + k.h(0.15) - 0.002, k.h(0.09), '#8fa0a8', '#c9b27e', false, '#dfe4e2');
  chimney(k, k.u(0.84), k.v(-0.7), Y0, k.h(0.78), 0.042, '#d8c08a', '#a34a38');
  lamps(k, 0, -0.9, 0.9, 0.45);
}

/** Bus and fire-engine body works: a row of parabolic hangars with bright vehicles drawn up on a chequered apron. */
function buildFireEngineBodyWorks(lot: Lot): void {
  const k = mk(lot, 5214), f = k.f;
  ground(k, '#9c958a');
  const n = Math.max(3, Math.round(k.hu * 3)), u0 = k.u(-0.96), u1 = k.u(0.62), w = (u1 - u0) / n, v0 = k.v(-0.94), v1 = k.v(0.12), h = k.h(0.26);
  const cols = ['#c8402f', '#e2b23a', '#3f86a8', '#c8402f', '#5a9a5f', '#e2b23a'];
  const bus = (u: number, v: number, hex: string, ladder: boolean): void => {
    f.box(f.b.s, u, Y0 + 0.01, v, 0.06, 0.045, 0.17, k.c(hex), { top: shade(k.c(hex), 1.1) });
    if (ladder) {
      f.box(f.b.s, u, Y0 + 0.01, v + 0.095, 0.056, 0.05, 0.04, k.c('#efe6d2'), { top: k.c(hex) });
      f.box(f.b.m, u, Y0 + 0.06, v - 0.01, 0.022, 0.01, 0.17, k.c('#dfe4e8'));
      glow(k, u, Y0 + 0.06, v + 0.09, 0.03, 0.008, 0.012, '#7fc4ff');
    } else f.box(f.b.s, u, Y0 + 0.055, v, 0.058, 0.03, 0.165, k.c('#efe6d2'), { top: shade(k.c(hex), 0.95) });
    detail(f, () => { along(v - 0.08, v + 0.08, 0.036, (a, i) => fc(k, 'g', 1, u + (ladder ? 0.03 : 0.029), a - 0.012, a + 0.012, Y0 + (ladder ? 0.032 : 0.06), Y0 + (ladder ? 0.048 : 0.078), k.c('#4a7284'), 0.0015 + i * 0)); });
  };
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w, b = a + w, m = (a + b) / 2;
    vault(k, [a + 0.008, v0, b - 0.008, v1], Y0, h, i % 2 ? '#9fb0b8' : '#b4c2c6', '#d9a94a', false, '#e8dcc0');
    f.face(f.b.s, m, v1, 0, 1, -w * 0.3, w * 0.3, Y0, Y0 + h * 0.6, k.c('#4a4d50'), 0, 0.01);
    if (k.on) fc(k, 'e', 0, v1, m - w * 0.26, m + w * 0.26, Y0 + h * 0.3, Y0 + h * 0.56, rgb('#ffd08a'), 0.013, 2.6);
    glow(k, m, Y0 + h * 0.66, v1 + 0.014, 0.03, 0.026, 0.01, i % 2 ? '#ffcf6a' : '#ff7a5a');
    detail(f, () => fan(k, m, v0 + (v1 - v0) * 0.5, Y0 + h - 0.004, 0.024));
    for (let r = 0; r < (k.hv > 0.8 ? 2 : 1); r++) bus(m, k.v(0.44) + r * 0.29, cols[(i + r * 2) % 6], (i + r) % 2 === 0);
  }
  detail(f, () => along(k.v(0.86), k.v(0.98), 0.03, (v, j) => along(u0, u1, 0.03, (u, i) => { if ((i + j) % 2) f.flat(f.b.s, u - 0.015, v - 0.015, u + 0.015, v + 0.015, Y0 + 0.003, k.c('#efe6d2')); })));
  // drill tower / hose-drying tower and offices
  const t = k.r(0.72, -0.9, 0.94, -0.66), th = k.h(0.66);
  block(k, t, Y0, th, '#b9553f', { floors: 5, bands: true, trim: '#ead9b0', wf: 0.4 });
  box(k, inset(t, -0.016), Y0 + th, 0.014, '#ead9b0');
  hip(k, inset(t, -0.004), Y0 + th + 0.014, 0.06, '#5f8a80');
  const o = k.r(0.72, -0.58, 0.96, 0.12), oy = block(k, o, Y0, k.h(0.2), '#c8644a', { floors: 2, wf: 0.8, frame: '#ead9b0', par: 0.022, top: '#7f8a82' });
  fan(k, (o[0] + o[2]) / 2, o[1] + 0.07, oy, 0.03);
  goods(k, k.r(0.7, 0.28, 0.96, 0.6), 'forks', 0.13);
  tree(k, k.u(0.86), k.v(0.84), 0.5);
  lamps(k, 1, 0.2, 0.9, 0.5);
}

/** Doughnut-shaped assembly hall feeding round glass towers where finished cars are stored on turntable floors. */
function buildGlassCarTowerWorks(lot: Lot): void {
  const k = mk(lot, 5215), f = k.f;
  ground(k, '#7da05a');
  zone(k, k.r(-0.98, 0.52, 0.98, 0.94), '#6f7478');
  const cu = k.u(-0.22), cv = k.v(-0.26), ru = k.u(0.74), rv = k.v(0.68), h = k.h(0.17);
  annulus(k, cu, cv, [ru, rv], [ru * 0.48, rv * 0.48], Y0, h, '#5f7f94', '#d7dde0', 28);
  // ribbon glazing round the hall and roof plant
  const seg = 28;
  for (let i = 0; i < seg; i++) {
    const a = regularRing(seg, ru * 1.004, rv * 1.004, 0, cu, cv), p = a[i], q = a[(i + 1) % seg], lit = k.on && i % 4 !== 0;
    f.quad(f.b.g, [p[0], Y0 + h * 0.36, p[1]], [q[0], Y0 + h * 0.36, q[1]], [q[0], Y0 + h * 0.8, q[1]], [p[0], Y0 + h * 0.8, p[1]], dayGlassTint(k.c('#86b4c6'), COOL_LIT, k.on, 0.15), lit ? 0.14 + (i % 5) * 0.015 : 0);
    if (i % 2 === 0) {
      const m = ((i + 0.5) / seg) * Math.PI * 2, uu = cu + Math.cos(m) * ru * 0.75, vv = cv - Math.sin(m) * rv * 0.75;
      if (i % 4) fan(k, uu, vv, Y0 + h, 0.026 * k.k); else f.box(f.b.s, uu, Y0 + h, vv, 0.09, 0.02, 0.09, k.c('#7fb2c4'), { top: k.c('#8fc4d4') });
    }
  }
  prism(k, regularRing(20, ru * 0.44, rv * 0.44, 0, cu, cv), Y0, 0.012, '#5f9a45', '#6aa84c');
  tree(k, cu, cv, 0.7);
  // glass car towers with cars on every floor
  const tower = (u: number, v: number, r: number, floors: number): void => {
    const fh = 0.062, top = Y0 + 0.03 + floors * fh;
    f.cyl(f.b.s, u, Y0, v, r * 1.12, 0.03, k.c('#c9cfd2'), 16);
    f.cyl(f.b.m, u, Y0 + 0.03, v, r * 0.24, floors * fh, k.c('#9fb0ba'), 8);
    for (let j = 0; j < floors; j++) {
      const y = Y0 + 0.03 + j * fh;
      f.cyl(f.b.s, u, y, v, r, 0.008, k.c('#dfe5e7'), 16);
      for (let i = 0; i < 6; i++) {
        const a = ((i + (j % 2) * 0.5) / 6) * Math.PI * 2;
        if ((i * 3 + j) % 7 === 0) continue;
        f.box(f.b.m, u + Math.cos(a) * r * 0.66, y + 0.009, v + Math.sin(a) * r * 0.66, 0.042, 0.02, 0.042, k.c(CARS[(i + j * 2) % 6]));
      }
      if (j % 2 === 0) glow(k, u, y + fh - 0.012, v, r * 0.7, 0.006, r * 0.7, '#e6f4ff', 2.6);
    }
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2; f.box(f.b.m, u + Math.cos(a) * r, Y0 + 0.03, v + Math.sin(a) * r, 0.008, floors * fh, 0.008, k.c('#e9eef0')); }
    f.cyl(f.b.s, u, top, v, r * 1.06, 0.022, k.c('#c8472f'), 16);
    f.cyl(f.b.s, u, top + 0.022, v, r * 0.5, 0.03, k.c('#e9eef0'), 12);
  };
  const tr = Math.min(0.17, k.u(0.17) + 0.02);
  tower(k.u(0.76), k.v(-0.68), tr, Math.round(6 * k.k) + 1);
  tower(k.u(0.76), k.v(0.08), tr, Math.round(4 * k.k) + 1);
  gallery(k, [cu + ru * 0.6, Y0 + h * 0.7, k.v(-0.62)], [k.u(0.76), Y0 + h * 0.9, k.v(-0.64)], 0.03, '#8fb4c4', false);
  cars(k, k.u(-0.92), k.u(0.92), k.v(0.62));
  if (k.hv > 0.8) cars(k, k.u(-0.92), k.u(0.92), k.v(0.82));
  lamps(k, 0, -0.85, 0.85, 0.5, 0.18);
}

/* ============================================================================================ */
/* Breweries                                                                                    */
/* ============================================================================================ */

/** Hop poles and strings with green bines. */
export function hopRows(k: K, r: R, h: number): void {
  const f = k.f;
  along(r[1], r[3], 0.15, (v) => {
    along(r[0], r[2], 0.2, (u) => f.box(f.b.s, u, Y0, v, 0.008, h, 0.008, k.c('#7a5a3c')));
    box(k, [r[0], v - 0.003, r[2], v + 0.003], Y0 + h, 0.005, '#8a6a4a');
    along(r[0] + 0.03, r[2] - 0.03, 0.055, (u, i) => {
      f.cyl(f.b.s, u, Y0, v, 0.021, h * (0.86 + (i % 3) * 0.05), shade(k.c('#5c9a3c'), i % 2 ? 0.9 : 1.08), 5, 0.011);
    });
  });
}

/** Kentish oast houses: round hop kilns with cone roofs and white wind cowls beside a weatherboarded brewhouse. */
function buildOastBrewery(lot: Lot): void {
  const k = mk(lot, 5216), f = k.f;
  ground(k, '#86984f');
  zone(k, k.r(-0.1, 0.0, 0.98, 0.98), '#a8906a');
  const n = k.hu > 1.2 ? 4 : 3, r = Math.min(k.u(0.3), k.v(0.3)) * (n === 4 ? 0.82 : 0.92), h = k.h(0.21);
  for (let i = 0; i < n; i++) {
    const u = k.u(-0.96) + r + (i * (k.u(0.94) - k.u(-0.96) - 2 * r)) / (n - 1), v = k.v(-0.62) + (r - k.v(0.34)) * 0;
    f.cyl(f.b.s, u, Y0, v, r, h, k.c('#b0593c'), 18);
    f.cyl(f.b.s, u, Y0 + h - 0.018, v, r + 0.008, 0.014, k.c('#d9b98a'), 18);
    drumWins(k, u, v, r, 18, Y0 + 0.03, h * 0.55, 1, 0.42, 0.6, '#6d8f9a', 4);
    const ch = r * 1.75, ty = Y0 + h + ch;
    f.cyl(f.b.s, u, Y0 + h, v, r * 1.07, ch, k.c('#b9603f'), 18, r * 0.2);
    // cowl: white cone cut open on the lee side, with a wind vane arm
    f.cyl(f.b.s, u, ty - 0.004, v, r * 0.23, 0.016, k.c('#f4efe2'), 12);
    f.cyl(f.b.s, u, ty + 0.012, v, r * 0.21, r * 0.62, k.c('#f4efe2'), 12, r * 0.05);
    f.box(f.b.s, u + r * 0.13, ty + 0.014, v, r * 0.14, r * 0.34, r * 0.18, k.c('#4a4038'));
    f.box(f.b.s, u - r * 0.24, ty + r * 0.3, v, r * 0.44, 0.007, 0.007, k.c('#f4efe2'));
  }
  // stowage barn joined to the kilns
  const b = k.r(-0.9, -0.42, 0.9, -0.02), y = block(k, b, Y0, k.h(0.18), '#a9553b', { floors: 1, bars: 2, frame: '#efe6d2', plinth: '#7b4a38' });
  const up = inset(b, 0.004);
  box(k, up, y, k.h(0.07), '#e9e0ca');
  detail(f, () => { for (let i = 1; i < 5; i++) fc(k, 's', 0, up[3], up[0], up[2], y + (k.h(0.07) * i) / 5, y + (k.h(0.07) * i) / 5 + 0.002, k.c('#b8ae98'), 0.002); });
  gable(k, up, y + k.h(0.07), k.h(0.14), '#a85a3e', '#e9e0ca');
  hoist(k, 1, up[2], (up[1] + up[3]) / 2, y + k.h(0.09), '#c9b27a');
  door(k, 0, b[3], k.u(0.3), 0.1, Y0, 0.1, '#3f6a55');
  hopRows(k, k.r(-0.94, 0.12, -0.2, 0.92), k.h(0.17));
  // open kettle shelter in the yard
  const s = k.r(0.1, 0.4, 0.56, 0.8);
  for (const u of [s[0] + 0.01, s[2] - 0.01]) for (const v of [s[1] + 0.01, s[3] - 0.01]) f.box(f.b.s, u, Y0, v, 0.014, k.h(0.13), 0.014, k.c('#6b4b34'));
  hip(k, s, Y0 + k.h(0.13), k.h(0.09), '#a85a3e', 0.03);
  f.cyl(f.b.m, (s[0] + s[2]) / 2, Y0, (s[1] + s[3]) / 2, 0.05, 0.075, k.c('#c5733f'), 12, 0.046);
  glow(k, (s[0] + s[2]) / 2, Y0 + 0.004, s[3] - 0.03, 0.036, 0.02, 0.01, '#ff9440');
  goods(k, k.r(0.64, 0.2, 0.94, 0.9), 'barrels', 0.12, '#8c6440');
  lamps(k, 0, -0.1, 0.9, 0.45);
}

/** Gravity tower brewery: six storeys that step down so the beer runs by its own weight from malt loft to dray yard. */
function buildGravityTowerBrewery(lot: Lot): void {
  const k = mk(lot, 5217), f = k.f;
  ground(k, '#8d7f70');
  const O: BO = { arch: true, bands: true, corn: true, trim: '#e8cf98', bars: 1, plinth: '#5f463b', top: '#6a6f73' };
  const c = k.r(-0.42, -0.86, 0.26, 0.1), l = k.r(0.26, -0.8, 0.94, 0.0), a = k.r(-0.94, -0.78, -0.42, 0.36);
  const cy = block(k, c, Y0, k.h(0.62), '#b0523b', { ...O, floors: 5 });
  const ly = block(k, l, Y0, k.h(0.36), '#b95d44', { ...O, floors: 3, sides: [0, 1, 2] });
  const ay = block(k, a, Y0, k.h(0.23), '#a94c37', { ...O, floors: 2, sides: [0, 2, 3] });
  // slated mansard, iron cresting and louvred lantern over the tower
  const m = 0.05 * k.k, my = cy + k.h(0.1);
  emitLoft(f, f.b.s, rectRing(c[0] - 0.01, c[1] - 0.01, c[2] + 0.01, c[3] + 0.01), rectRing(c[0] + m, c[1] + m, c[2] - m, c[3] - m), cy, my, k.c('#5b7480'), k.c('#7c939b'));
  parapet(f, c[0] + m, c[1] + m, c[2] - m, c[3] - m, my - 0.001, 0.02, 0.005, k.c('#d9b04a'));
  const cu = (c[0] + c[2]) / 2, cv = (c[1] + c[3]) / 2, lw = 0.06 * k.k;
  box(k, [cu - lw, cv - lw, cu + lw, cv + lw], my - 0.002, k.h(0.07), '#8a5a3c');
  detail(f, () => { for (let i = 0; i < 4; i++) for (const s of [0, 1] as Side[]) fc(k, 's', s, s ? cu + lw : cv + lw, (s ? cv : cu) - lw * 0.8, (s ? cv : cu) + lw * 0.8, my + 0.01 + i * k.h(0.015), my + 0.016 + i * k.h(0.015), k.c('#4a3328'), 0.003); });
  hip(k, [cu - lw, cv - lw, cu + lw, cv + lw], my - 0.002 + k.h(0.07), k.h(0.09), '#5b7480', 0.012);
  hip(k, l, ly, k.h(0.12), '#5b7480');
  gable(k, a, ay, k.h(0.12), '#5b7480', '#a94c37', false);
  // cantilevered hoist cabin (lucam) high on the street face
  const lu = cu, wv = c[3], ly0 = Y0 + k.h(0.435);
  box(k, [lu - 0.045, wv, lu + 0.045, wv + 0.07], ly0, k.h(0.1), '#5f8f7c');
  gable(k, [lu - 0.045, wv + 0.001, lu + 0.045, wv + 0.07], ly0 + k.h(0.1), 0.045, '#5b7480', '#5f8f7c', false, 0.008);
  detail(f, () => { f.box(f.b.m, lu, Y0 + 0.1, wv + 0.045, 0.003, ly0 - Y0 - 0.1, 0.003, k.c('#4b4238')); f.box(f.b.s, lu, Y0 + 0.075, wv + 0.045, 0.034, 0.03, 0.03, k.c('#c9b27a')); });
  chimney(k, k.u(0.62), k.v(-0.9) + 0.03, Y0, k.h(0.98), 0.045, '#b0523b', '#e8cf98', 12);
  // copper seen through an open ground-floor arcade
  along(l[0] + 0.03, l[2] - 0.03, 0.2, (u) => { archFace(f, f.b.s, 0, l[3], 0, 1, u, 0.06, Y0, Y0 + k.h(0.115), k.c('#3c2f2a'), 0, 0.006); });
  along(l[0] + 0.05, l[2] - 0.05, 0.26, (u) => kettle(k, u, l[3] + 0.1, Y0 + 0.004, 0.055));
  canopy(k, 0, a[3], a[0], a[2], Y0 + k.h(0.13), 0.1, '#5f8f7c');
  goods(k, k.r(-0.92, 0.62, 0.2, 0.92), 'barrels', 0.12, '#8c6440');
  lorries(k, k.u(0.34), k.u(0.92), k.v(0.66), 0.13);
  lamps(k, 0, -0.9, 0.9, 0.45);
}

/** Sake brewery in the kura tradition: white plaster over charred boards, tiled roofs, brick stack, drying cedar vats. */
function buildSakeKura(lot: Lot): void {
  const k = mk(lot, 5218), f = k.f;
  ground(k, '#a89a80');
  const kura = (r: R, h: number, rh: number, alongU: boolean): number => {
    box(k, r, Y0, h, '#efe6d3', '#5f6b76');
    box(k, inset(r, -0.006), Y0, h * 0.52, '#5b4a3f', '#6a574a');
    detail(f, () => { for (const s of [0, 1] as Side[]) { const [w, a0, a1] = edge(r, s); along(a0, a1, 0.04, (a) => fc(k, 's', s, w, a - 0.0015, a + 0.0015, Y0 + 0.004, Y0 + h * 0.5, k.c('#7d6655'), 0.008)); } });
    along(edge(r, 0)[1] + 0.03, edge(r, 0)[2] - 0.03, 0.2, (a, i) => pane(k, 0, r[3], a - 0.026, a + 0.026, Y0 + h * 0.62, Y0 + h * 0.86, i, '#6f8288'));
    along(r[1] + 0.03, r[3] - 0.03, 0.2, (a, i) => pane(k, 1, r[2], a - 0.026, a + 0.026, Y0 + h * 0.62, Y0 + h * 0.86, i + 20, '#6f8288'));
    return gable(k, r, Y0 + h, rh, '#66737f', '#efe6d3', alongU, 0.032);
  };
  // three storehouses gable-on to the yard, a long street house in front
  const n = Math.max(3, Math.round(k.hu * 3)), w = (k.u(0.6) - k.u(-0.96)) / n;
  for (let i = 0; i < n; i++) kura([k.u(-0.96) + i * w + 0.014, k.v(-0.94), k.u(-0.96) + (i + 1) * w - 0.014, k.v(-0.12 - (i % 2) * 0.08)], k.h(0.23 + (i % 2) * 0.03), k.h(0.11), false);
  const s = k.r(-0.96, 0.42, 0.38, 0.86), sh = k.h(0.15);
  box(k, s, Y0, sh, '#e6d9be', '#5f6b76');
  detail(f, () => along(s[0] + 0.02, s[2] - 0.02, 0.022, (u) => fc(k, 's', 0, s[3], u - 0.0035, u + 0.0035, Y0 + 0.008, Y0 + sh * 0.72, k.c('#6b4a34'), 0.007)));
  along(s[0] + 0.02, s[2] - 0.02, 0.2, (u, i, m) => pane(k, 0, s[3], u - ((s[2] - s[0]) / m) * 0.42, u + ((s[2] - s[0]) / m) * 0.42, Y0 + 0.012, Y0 + sh * 0.7, i + 40, '#8a8a78'));
  slab4(k, [[s[0] - 0.02, Y0 + sh * 0.74, s[3] + 0.055], [s[2] + 0.02, Y0 + sh * 0.74, s[3] + 0.055], [s[2] + 0.02, Y0 + sh * 0.92, s[3] + 0.002], [s[0] - 0.02, Y0 + sh * 0.92, s[3] + 0.002]], 0.01, k.c('#66737f'));
  gable(k, s, Y0 + sh, k.h(0.14), '#5f6c78', '#e6d9be', true, 0.034);
  // the brewer's ball of cedar sprigs under the eave
  f.dome(f.b.s, k.u(-0.28), Y0 + sh * 0.56, s[3] + 0.034, 0.02, k.c('#7a6a3a'), 8, 3, 0.9);
  f.cyl(f.b.s, k.u(-0.28), Y0 + sh * 0.56 - 0.014, s[3] + 0.034, 0.01, 0.014, k.c('#6d5f36'), 8, 0.02);
  glow(k, k.u(-0.62), Y0 + sh * 0.42, s[3] + 0.03, 0.02, 0.03, 0.02, '#ffd9a0');
  glow(k, k.u(0.12), Y0 + sh * 0.42, s[3] + 0.03, 0.02, 0.03, 0.02, '#ffd9a0');
  squareChimney(k, k.u(0.78), k.v(-0.7), Y0, k.h(0.72), 0.042, '#a8573e', '#a8573e');
  const bh = k.r(0.64, -0.5, 0.94, -0.04);
  hip(k, bh, block(k, bh, Y0, k.h(0.15), '#e0cfa9', { floors: 1, frame: '#6b4a34', bars: 3, plinth: '#5b4a3f' }), k.h(0.1), '#66737f', 0.026);
  // big cedar vats, some tipped on their sides to air
  along(k.v(0.06), k.v(0.32), 0.13, (v) => along(k.u(-0.88), k.u(0.52), 0.17, (u, i) => {
    if (i % 4 === 3) { f.hcylV(f.b.s, v - 0.045, v + 0.045, u, Y0 + 0.05, 0.05, k.c('#c08a54'), 12); return; }
    f.cyl(f.b.s, u, Y0, v, 0.046, 0.085, k.c('#b98350'), 12, 0.053, k.c('#7a5a3c'));
    detail(f, () => { f.cyl(f.b.s, u, Y0 + 0.022, v, 0.051, 0.007, k.c('#d9b98a'), 12); f.cyl(f.b.s, u, Y0 + 0.06, v, 0.0555, 0.007, k.c('#d9b98a'), 12); });
  }));
  for (const [a, b] of [[0.72, 0.24], [0.88, 0.6], [0.6, 0.84]]) tree(k, k.u(a), k.v(b), 0.56, true);
  yardWall(k, 0.055, '#efe6d3', '#66737f', -1, 0.42, [0, 1]);
  lamps(k, 0, 0.45, 0.6, 0.4);
}

/** Norman farm cidery: half-timbered barn, horse-driven round apple mill under a cone roof, and a working orchard. */
function buildOrchardCiderHouse(lot: Lot): void {
  const k = mk(lot, 5219), f = k.f;
  ground(k, '#6f9a45');
  zone(k, k.r(-0.98, -0.02, 0.3, 0.98), '#b09a70');
  const b = k.r(-0.94, -0.92, 0.34, -0.3), h = k.h(0.2);
  const studs = (r: R, y: number, hh: number): void => detail(f, () => {
    for (const s of [0, 1, 3] as Side[]) {
      const [w, a0, a1] = edge(r, s);
      along(a0, a1, 0.045, (a) => fc(k, 's', s, w, a - 0.006, a + 0.006, y, y + hh, k.c('#6b452e'), 0.003));
      fc(k, 's', s, w, a0, a1, y + hh * 0.5, y + hh * 0.5 + 0.01, k.c('#6b452e'), 0.0055);
    }
  });
  box(k, b, Y0, h, '#ead8ae', '#8a6a4c');
  box(k, inset(b, -0.007), Y0, h * 0.24, '#a39378');
  studs(b, Y0 + h * 0.26, h * 0.72);
  const t = pitchedRoof(f, b[0], b[1], b[2], b[3], Y0 + h, k.h(0.27), k.c('#a8623f'), { ridgeU: true, kind: 'clipped_gable', gableWall: k.c('#ead8ae'), dormers: 2, overhang: 0.03 });
  detail(f, () => along(b[0] + 0.1, b[2] - 0.1, 0.4, (u) => f.box(f.b.s, u, t - 0.05, (b[1] + b[3]) / 2, 0.036, 0.09, 0.036, k.c('#b5674a'))));
  for (const [x, o] of [[-0.62, 0], [-0.1, 1]]) door(k, 0, b[3], k.u(x), 0.1, Y0, h * 0.7, o ? '#7b4c30' : '#4f7a5a', true, 0.011);
  // round apple mill: stone trough, wheel and a cone roof on posts
  const cu = k.u(-0.5), cv = k.v(0.3), r = Math.min(k.u(0.34), k.v(0.3)), py = k.h(0.15);
  annulus(k, cu, cv, [r * 0.76, r * 0.76], [r * 0.52, r * 0.52], Y0, 0.034, '#a8a08c', '#8a5f3c', 16);
  for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2; f.box(f.b.s, cu + Math.cos(a) * r * 0.94, Y0, cv + Math.sin(a) * r * 0.94, 0.014, py, 0.014, k.c('#6b452e')); }
  f.hcylU(f.b.s, cu + r * 0.56, cu + r * 0.72, cv, Y0 + 0.06, 0.05, k.c('#b8b09c'), 12);
  box(k, [cu, cv - 0.006, cu + r * 0.56, cv + 0.006], Y0 + 0.056, 0.01, '#6b452e');
  f.cyl(f.b.s, cu, Y0, cv, 0.014, py + r * 0.3, k.c('#6b452e'), 6);
  f.cyl(f.b.s, cu, Y0 + py, cv, r * 1.08, 0.012, k.c('#8a5236'), 16);
  f.cyl(f.b.s, cu, Y0 + py + 0.012, cv, r * 1.08, r * 0.78, k.c('#b06a45'), 16, 0.012);
  glow(k, cu, Y0 + py - 0.03, cv + r * 0.9, 0.018, 0.022, 0.018, '#ffd48a');
  // press house
  const p = k.r(0.44, -0.92, 0.94, -0.42), y = block(k, p, Y0, k.h(0.15), '#b8a98a', { floors: 1, frame: '#8a5236', bars: 2 });
  gable(k, p, y, k.h(0.17), '#a8623f', '#ead8ae', false, 0.026);
  door(k, 0, p[3], (p[0] + p[2]) / 2, 0.11, Y0, 0.1, '#7b4c30');
  // orchard with apples in the grass
  along(k.v(-0.2), k.v(0.9), 0.24, (v, j) => along(k.u(0.38), k.u(0.94), 0.24, (u, i) => {
    tree(k, u, v, 0.56);
    detail(f, () => { for (let q = 0; q < 4; q++) f.box(f.b.s, u - 0.05 + 0.1 * hash01(i * 4 + q, j, k.salt), Y0, v + 0.03 + 0.05 * hash01(q, i + j * 7, k.salt), 0.009, 0.007 + q * 0.0014, 0.009, k.c(q % 2 ? '#d8432f' : '#e2b83a')); });
  }));
  goods(k, k.r(-0.92, 0.68, 0.2, 0.92), 'barrels', 0.12, '#93683f');
  fence14(k, k.r(0.32, -0.32, 0.98, 0.98), '#8a6a4a');
  lamps(k, 0, -0.7, 0.1, 0.5);
}
/** Low post-and-rail fence round a rect (near view only). */
export function fence14(k: K, r: R, hex: string, h = 0.045): void {
  const f = k.f;
  detail(f, () => {
    for (const s of [0, 1, 2, 3] as Side[]) {
      const [w, a0, a1] = edge(inset(r, 0.004), s);
      along(a0, a1, 0.1, (a) => f.box(f.b.s, s & 1 ? w : a, Y0, s & 1 ? a : w, 0.007, h, 0.007, k.c(hex)));
      for (const y of [0.45, 0.85]) box(k, s & 1 ? [w - 0.002, a0, w + 0.002, a1] : [a0, w - 0.002, a1, w + 0.002], Y0 + h * y, 0.005, hex);
    }
  });
}

/** Art Deco brewhouse that shows its coppers off to the street in a giant lit proscenium. */
function buildShowcaseBrewhouse(lot: Lot): void {
  const k = mk(lot, 5220), f = k.f;
  ground(k, '#8f897e');
  const h = k.h(0.46), a = k.r(-0.62, -0.7, 0.62, -0.14);
  box(k, a, Y0, h, '#3f7f7a', '#2f6560');
  // proscenium: stepped side fins, thick lintel, lit back wall
  const v0 = a[3], v1 = k.v(0.3);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const u0 = k.u(0.62 - i * 0.055), u1 = k.u(0.68 - i * 0.055), r: R = s > 0 ? [u0, v0 - i * 0.005, u1, v1 - i * 0.035] : [-u1, v0 - i * 0.005, -u0, v1 - i * 0.035];
    box(k, r, Y0, h * (1.1 - i * 0.043), i % 2 ? '#e6c06a' : '#4a938c', '#e6c06a');
  }
  box(k, [k.u(-0.51), v0, k.u(0.51), v1 - 0.09], h * 0.84, h * 0.2, '#4a938c', '#2f6560');
  box(k, [k.u(-0.51), v1 - 0.09, k.u(0.51), v1 - 0.075], h * 0.84, 0.014, '#e6c06a');
  if (k.on) fc(k, 'e', 0, v0, k.u(-0.49), k.u(0.49), Y0 + 0.05, h * 0.8, rgb('#d99a4c'), 0.004, 2.5);
  else fc(k, 's', 0, v0, k.u(-0.49), k.u(0.49), Y0 + 0.05, h * 0.8, k.c('#7a6a52'), 0.004);
  detail(f, () => { along(k.u(-0.49), k.u(0.49), 0.11, (u) => fc(k, 's', 0, v0, u - 0.003, u + 0.003, Y0 + 0.05, h * 0.8, k.c('#2f4a48'), 0.007)); for (const t of [0.35, 0.62]) fc(k, 's', 0, v0, k.u(-0.49), k.u(0.49), h * t, h * t + 0.006, k.c('#2f4a48'), 0.0095); });
  box(k, [k.u(-0.51), v0, k.u(0.51), v1 - 0.04], Y0, 0.05, '#e2d3ac', '#d9c798');
  const kr = Math.min(0.1 * k.k, k.v(0.17));
  along(k.u(-0.48), k.u(0.48), 0.32 * k.k * 0.8, (u) => kettle(k, u, v0 + (v1 - v0) * 0.44, Y0 + 0.05, kr * 0.82));
  // name mast with a steady amber hop cone on top
  const mu = k.u(-0.8), mv = k.v(-0.02), mh = k.h(0.78);
  box(k, [mu - 0.03, mv - 0.05, mu + 0.03, mv + 0.05], Y0, mh, '#e6c06a', '#4a938c');
  for (let i = 0; i < 6; i++) glow(k, mu + 0.034, Y0 + mh * (0.32 + i * 0.1), mv, 0.008, mh * 0.06, 0.06, '#ffb45a', 2.7);
  lathe(k, mu, mv, Y0 + mh, [[0.02, 0.02], [0.045, 0.035], [0.035, 0.04], [0.004, 0]], '#7fae4a', 10);
  // side wings: ribbon-windowed fermenting block with curved corner and a bottling shed
  const w = k.r(0.68, -0.8, 0.96, 0.16), wy = block(k, w, Y0, k.h(0.27), '#d9c48c', { floors: 2, wf: 0.95, hf: 0.42, bw: 0.18, sides: [0, 1], frame: '#3f7f7a', par: 0.022, trim: '#3f7f7a', top: '#7f8f86' });
  for (const v of [-0.6, -0.2]) tank(k, (w[0] + w[2]) / 2, k.v(v), wy, Math.min(0.06, (w[2] - w[0]) * 0.32), 0.09, '#cfd8dc', { roof: 'dome', metal: true });
  const b = k.r(-0.96, -0.96, 0.6, -0.72), by = block(k, b, Y0, k.h(0.2), '#d9c48c', { floors: 1, sides: [2, 3], wf: 0.9 });
  vault(k, inset(b, 0.004), by, k.h(0.07), '#7f9a98', '#d9c48c', true);
  // forecourt: pool strip, planters, parked wagons
  water(k, k.r(-0.42, 0.52, 0.42, 0.68), '#e2d3ac');
  for (const s of [-1, 1]) { hedge(k, s < 0 ? k.r(-0.94, 0.74, -0.5, 0.92) : k.r(0.5, 0.74, 0.94, 0.92)); lorries(k, k.u(s < 0 ? -0.94 : 0.56), k.u(s < 0 ? -0.56 : 0.94), k.v(0.46), 0.12); }
  trees(k, 0, 0.08, -0.4, 0.4, 0.26, 0.42);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Bohemian-style lager brewery behind a twin-arched triumphal gate, with a lantern-topped round water tower. */
function buildGateLagerBrewery(lot: Lot): void {
  const k = mk(lot, 5221), f = k.f;
  ground(k, '#9f917a');
  // gate
  const g = k.r(-0.34, 0.72, 0.34, 0.9), gh = k.h(0.25);
  box(k, g, Y0, gh, '#d9c08c', '#b5a071');
  box(k, inset(g, -0.012), Y0 + gh - 0.02, 0.016, '#f0e2bc');
  box(k, [g[0] + 0.05, g[1] + 0.012, g[2] - 0.05, g[3] - 0.012], Y0 + gh, k.h(0.06), '#d9c08c', '#f0e2bc');
  for (const s of [-1, 1]) {
    const u = (g[2] - g[0]) * 0.23 * s;
    for (const [nv, w] of [[1, g[3]], [-1, g[1]]]) archFace(f, f.b.s, 0, w, 0, nv, u * nv, (g[2] - g[0]) * 0.17, Y0, Y0 + gh * 0.74, k.c('#5a4a3c'), 0, 0.005, 8);
    glow(k, u, Y0 + gh * 0.78, g[3] + 0.012, 0.022, 0.026, 0.02, '#ffd48a');
  }
  for (const u of [g[0] + 0.02, 0, g[2] - 0.02]) { box(k, [u - 0.016, g[3], u + 0.016, g[3] + 0.014], Y0, gh - 0.02, '#efe0b8'); f.cyl(f.b.s, u, Y0 + gh, g[3] - 0.012, 0.012, 0.04, k.c('#f0e2bc'), 6, 0.004); }
  yardWall(k, k.h(0.09), '#cbb181', '#b5603f', -0.36, 0.36, [0]);
  // water tower
  const tu = k.u(-0.68), tv = k.v(0.1), tr = 0.075 * k.k, th = k.h(0.56);
  f.cyl(f.b.s, tu, Y0, tv, tr * 1.25, 0.05, k.c('#b9a274'), 14);
  f.cyl(f.b.s, tu, Y0, tv, tr, th, k.c('#dcc48f'), 14);
  drumWins(k, tu, tv, tr, 14, Y0 + 0.08, th - 0.1, 4, 0.4, 0.5, '#6d8f9a', 3);
  f.cyl(f.b.s, tu, Y0 + th - 0.03, tv, tr, 0.034, k.c('#b9a274'), 14, tr * 1.45);
  f.cyl(f.b.s, tu, Y0 + th + 0.004, tv, tr * 1.45, k.h(0.1), k.c('#b5603f'), 14);
  drumWins(k, tu, tv, tr * 1.45, 14, Y0 + th + 0.01, k.h(0.09), 1, 0.4, 0.55, '#6d8f9a');
  f.cyl(f.b.s, tu, Y0 + th + 0.004 + k.h(0.1), tv, tr * 1.6, tr * 0.9, k.c('#5f8f80'), 14, tr * 0.42);
  f.cyl(f.b.s, tu, Y0 + th + 0.004 + k.h(0.1) + tr * 0.9, tv, tr * 0.36, 0.05, k.c('#f0e2bc'), 8);
  if (k.on) drumLamp(k, tu, tv, tr * 0.38, Y0 + th + 0.014 + k.h(0.1) + tr * 0.9, 0.028);
  cone(k, tu, tv, Y0 + th + 0.054 + k.h(0.1) + tr * 0.9, tr * 0.5, tr * 0.7, '#5f8f80', 8);
  // brewhouse with a segmental gable and long lager halls
  const b = k.r(-0.36, -0.9, 0.24, 0.12), y = block(k, b, Y0, k.h(0.32), '#d9c08c', { floors: 2, arch: true, hf: 0.7, corn: true, bars: 1, trim: '#f0e2bc', frame: '#f0e2bc', plinth: '#a08c66' });
  gable(k, b, y, k.h(0.15), '#b5603f', '#d9c08c', false);
  const steps = 4, gw = (b[2] - b[0]) / 2, gm = (b[0] + b[2]) / 2;
  for (let i = 0; i < steps; i++) box(k, [gm - gw * (1 - i / steps) - 0.003, b[3] - 0.012, gm + gw * (1 - i / steps) + 0.003, b[3] + 0.012 + i * 0.001], y - 0.004 + (i * k.h(0.17)) / steps, k.h(0.17) / steps + 0.016, '#e6d2a0', '#b5603f');
  door(k, 0, b[3] + 0.012, gm, 0.1, Y0, 0.11, '#4f7a5a');
  chimney(k, k.u(-0.62), k.v(-0.6), Y0, k.h(0.8), 0.046, '#b5603f', '#f0e2bc');
  const n = 3, x0 = k.v(-0.92), w = (k.v(0.5) - x0) / n;
  for (let i = 0; i < n; i++) {
    const r: R = [k.u(0.34), x0 + i * w, k.u(0.96), x0 + (i + 1) * w - 0.012], ry = block(k, r, Y0, k.h(0.17), i % 2 ? '#cdb27c' : '#d9c08c', { floors: 1, sides: [1], arch: true, frame: '#f0e2bc', hf: 0.7 });
    gable(k, r, ry, k.h(0.11), '#b5603f', i % 2 ? '#cdb27c' : '#d9c08c');
    detail(f, () => fan(k, k.u(0.65), (r[1] + r[3]) / 2, ry + k.h(0.11) + 0.012, 0.02));
  }
  goods(k, k.r(-0.94, 0.36, -0.1, 0.64), 'barrels', 0.115, '#93683f');
  goods(k, k.r(0.0, 0.3, 0.3, 0.64), 'carts', 0.17, '#93683f');
  tree(k, k.u(0.84), k.v(0.7), 0.55);
  tree(k, k.u(-0.86), k.v(-0.88), 0.55);
  lamps(k, 0, -0.9, 0.9, 0.6);
}
/** Lit lantern band round a small drum. */
function drumLamp(k: K, u: number, v: number, r: number, y: number, h: number): void {
  if (!k.on) return;
  for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2, ap = r * Math.cos(Math.PI / 8); k.f.face(k.f.b.e, u + Math.cos(a) * ap, v + Math.sin(a) * ap, Math.cos(a), Math.sin(a), -r * 0.28, r * 0.28, y, y + h, rgb('#ffe2a0'), 2.7, 0.004); }
}

/** Microbrewery in old railway arches: steel tanks out front, a train overhead and a beer garden under strings of lamps. */
function buildRailwayArchBrewery(lot: Lot): void {
  const k = mk(lot, 5222), f = k.f;
  ground(k, '#938a7c');
  const v0 = k.v(-0.62), v1 = k.v(-0.06), h = k.h(0.28), u0 = -k.hu + 0.022, u1 = k.hu - 0.022;
  box(k, [u0, v0, u1, v1], Y0, h, '#a8573e', '#6e675e');
  box(k, [u0 + 0.0005, v0 - 0.012, u1 - 0.0005, v1 + 0.012], Y0 + h - 0.03, 0.02, '#d9c497');
  for (const v of [v0 + 0.008, v1 - 0.008]) box(k, [u0 + 0.0005, v - 0.008, u1 - 0.0005, v + 0.008], Y0 + h, 0.035, '#b56148', '#d9c497');
  const n = Math.max(3, Math.round(k.hu * 5)), w = (u1 - u0) / n, fronts = ['#2f6f7a', '#d8a03a', '#5a8f5a', '#c2583f', '#4a6a94'];
  for (let i = 0; i < n; i++) {
    const m = u0 + (i + 0.5) * w, hw = w * 0.38, top = Y0 + h * 0.84;
    archFace(f, f.b.s, 0, v1, 0, 1, m, hw, Y0, top, k.c('#e0cda0'), 0, 0.004, 10);
    archFace(f, f.b.g, 0, v1, 0, 1, m, hw * 0.88, Y0 + 0.004, top - hw * 0.12, dayGlassTint(k.c('#6f9aa6'), COOL_LIT, k.on, 0.15), k.on ? 0.33 + (i % 6) * 0.009 : 0, 0.008, 10);
    fc(k, 's', 0, v1, m - hw * 0.88, m + hw * 0.88, Y0 + 0.095, Y0 + 0.125, k.c(fronts[i % 5]), 0.012);
    fc(k, 's', 0, v1, m - 0.03, m + 0.03, Y0, Y0 + 0.09, k.c(fronts[(i + 2) % 5]), 0.012);
    archFace(f, f.b.s, 0, v0, 0, -1, -m, hw, Y0, top, k.c('#6b4032'), 0, 0.004, 8);
    glow(k, m, Y0 + 0.13, v1 + 0.02, 0.05, 0.012, 0.012, '#ffc56a');
    if (i) box(k, [u0 + i * w - 0.018, v1, u0 + i * w + 0.018, v1 + 0.016], Y0, h - 0.032, '#b56148');
  }
  // two-car train on the viaduct
  const ty = Y0 + h, tv = (v0 + v1) / 2;
  for (const d of [-0.016, 0.016]) box(k, [u0 + 0.002, tv + d - 0.003, u1 - 0.002, tv + d + 0.003], ty, 0.007, '#98a2ac', undefined, true);
  const L = Math.min(0.42, k.hu * 0.62);
  for (const s of [-0.52, 0.52]) {
    const c = s * L + k.u(0.1), r: R = [c - L * 0.49, tv - 0.036, c + L * 0.49, tv + 0.036];
    box(k, r, ty + 0.009, 0.066, '#e0dac8', '#8a969c');
    box(k, inset(r, -0.002), ty + 0.012, 0.018, '#2f6f7a');
    along(r[0] + 0.01, r[2] - 0.01, 0.05, (u, i) => pane(k, 0, r[3], u - 0.018, u + 0.018, ty + 0.04, ty + 0.062, i + 60, '#476c7c', 0.003));
  }
  // fermenters between the arches and garden
  along(k.u(-0.9), k.u(0.9), w, (u, i) => { if (i % 2 === 0) tank(k, u + w * 0.5 * (n > i + 1 ? 1 : -1), v1 + 0.075, Y0, 0.045, k.h(0.13), '#ccd6da', { roof: 'cone', legs: 0.04, metal: true }); });
  // beer garden
  const gy = k.v(0.36);
  zone(k, k.r(-0.94, 0.3, 0.94, 0.94), '#b48a5c');
  along(gy + 0.03, k.v(0.88), 0.17, (v, j) => along(k.u(-0.88), k.u(0.88), 0.21, (u, i) => {
    detail(f, () => { f.box(f.b.s, u, Y0 + 0.022, v, 0.1, 0.006, 0.03, k.c('#d9a866')); f.box(f.b.s, u, Y0, v, 0.05, 0.022, 0.01, k.c('#8a5f3c')); for (const d of [-0.03, 0.03]) f.box(f.b.s, u, Y0 + 0.003, v + d, 0.1, 0.012, 0.012, k.c('#c08f54')); });
    if ((i + j) % 2 === 0) { f.box(f.b.m, u, Y0 + 0.028, v, 0.005, 0.065, 0.005, k.c('#e8e2d2')); f.cyl(f.b.s, u, Y0 + 0.088, v, 0.066, 0.024, k.c(fronts[(i + j) % 5]), 8, 0.006); }
  }));
  for (const u of [-0.94, 0, 0.94]) f.box(f.b.m, k.u(u), Y0, k.v(0.92), 0.008, 0.16, 0.008, k.c('#59626b'));
  detail(f, () => along(k.u(-0.9), k.u(0.9), 0.07, (u, i, m) => { const t = (((i / m) * 2) % 1) - 0.5; glow(k, u, Y0 + 0.135 + t * t * 0.08, k.v(0.92), 0.01, 0.01, 0.01, '#ffd98a', 2.7); }));
  // malt silos and bins behind
  for (const [i, x] of [-0.82, -0.6].entries()) tank(k, k.u(x), k.v(-0.82), Y0, Math.min(0.06, k.v(0.095)), k.h(0.36 - i * 0.04), i ? '#e2ddcf' : '#d8a03a', { roof: 'cone', legs: 0.05, hoop: '#8a969c' });
  goods(k, k.r(-0.4, -0.95, 0.4, -0.72), 'barrels', 0.1, '#b8c2c8');
  trees(k, 2, 0.09, 0.45, 0.95, 0.24, 0.5);
}

/** Timber-framed eco brewery with a planted butterfly roof over a glazed line of tanks, hops climbing the side. */
function buildButterflyEcoBrewery(lot: Lot): void {
  const k = mk(lot, 5223), f = k.f;
  ground(k, '#a9a184');
  zone(k, k.r(-0.98, 0.5, 0.98, 0.98), '#6fa04c');
  const r = k.r(-0.86, -0.82, 0.62, 0.22), lo = k.h(0.24), hi = k.h(0.42), um = r[0] + (r[2] - r[0]) * 0.42;
  box(k, r, Y0, 0.03, '#c9b48a', '#d9c69c');
  // tank hall: cores at the back, tanks lined up behind an open glazed front
  box(k, [r[0] + 0.02, r[1] + 0.02, r[2] - 0.02, r[1] + (r[3] - r[1]) * 0.36], Y0 + 0.03, lo - 0.05, '#c28a50', '#b07a44');
  wins(k, [r[0] + 0.02, r[1] + 0.02, r[2] - 0.02, r[1] + (r[3] - r[1]) * 0.36], [1, 2, 3], Y0 + 0.04, lo - 0.07, 2, { wf: 0.7, hf: 0.6, frame: '#8a5d36' });
  along(r[0] + 0.05, r[2] - 0.05, 0.17, (u, i) => tank(k, u, r[1] + (r[3] - r[1]) * 0.68, Y0 + 0.03, 0.055, lo * 0.5, i % 3 === 1 ? '#c5733f' : '#d3dce0', { roof: 'dome', legs: 0.03, metal: true }));
  if (k.on) box2glow(k, [r[0] + 0.03, r[1] + (r[3] - r[1]) * 0.361, r[2] - 0.03, r[1] + (r[3] - r[1]) * 0.375], Y0 + lo * 0.6, 0.02);
  // splayed columns
  for (const v of [r[3] - 0.012, r[1] + 0.012]) along(r[0], r[2], 0.3, (u) => {
    const yt = (x: number): number => (x < um ? hi + ((lo - hi) * (x - r[0])) / (um - r[0]) : lo + ((hi * 0.94 - lo) * (x - um)) / (r[2] - um));
    for (const d of [-0.07, 0.07]) strut(k, [u, Y0 + 0.03, v], [u + d, yt(u + d) - 0.012, v], 0.0075, '#b9793f', true);
  });
  // two planted roof planes falling to a bright valley gutter
  const ov = 0.05, e0 = r[0] - ov, e1 = r[2] + ov, a = r[1] - ov, b = r[3] + ov, H = hi * 0.94;
  slab4(k, [[e0, hi, b], [um, lo, b], [um, lo, a], [e0, hi, a]], 0.026, k.c('#e9dcc0'));
  slab4(k, [[um, lo, b], [e1, H, b], [e1, H, a], [um, lo, a]], 0.026, k.c('#e0d2b2'));
  // broken sedum strips inside a wide pale margin, with a row of rooflights along each plane
  const sed = ['#9a9a4e', '#b8683f', '#b3a552', '#7f8a45', '#c98a4a'], g0 = 0.09, nq = Math.max(3, Math.round((b - a) / 0.22));
  for (const [i, [ua, ya, ub, yb2]] of ([[e0, hi, um, lo], [um, lo, e1, H]] as const).entries()) {
    const at = (t: number): [number, number] => [ua + (ub - ua) * t, ya + (yb2 - ya) * t], m = 0.09 / (ub - ua), light = i ? 2 : 1;
    for (let c = 0; c < 4; c++) {
      const w = (1 - 2 * m) / 4, [x0, y0] = at(m + c * w + 0.012), [x1, y1] = at(m + (c + 1) * w - 0.012), glassRow = c === light;
      for (let q = 0; q < nq; q++) {
        const d = (b - a - 2 * g0) / nq, z1 = b - g0 - q * d - 0.008, z0 = z1 - d + 0.016, up = glassRow ? 0.016 : 0.012;
        if (!glassRow && (c * 3 + q * 2 + i) % 7 === 3) continue;
        slab4(k, [[x0, y0 + up, z1], [x1, y1 + up, z1], [x1, y1 + up, z0], [x0, y0 + up, z0]], 0.014, k.c(glassRow ? '#f4eddb' : sed[(c + q * 2 + i) % 5]));
        if (glassRow) { const [p0, r0] = at(m + c * w + 0.045), [p1, r1] = at(m + (c + 1) * w - 0.045); f.quad(f.b.g, [p0, r0 + up + 0.004, z1 - 0.014], [p1, r1 + up + 0.004, z1 - 0.014], [p1, r1 + up + 0.004, z0 + 0.014], [p0, r0 + up + 0.004, z0 + 0.014], dayGlassTint(k.c('#6fa3b8'), COOL_LIT, k.on, 0.15), k.on ? 0.3 + q * 0.007 + i * 0.003 : 0); }
      }
    }
  }
  box(k, [um - 0.012, a + 0.002, um + 0.012, b - 0.002], lo - 0.004, 0.012, '#5f8fa0');
  // rain tank where the valley spills
  tank(k, um, Math.min(b + 0.07, k.v(0.44)), Y0, 0.05, lo * 0.55, '#b9793f', { hoop: '#e0d2b2', seg: 12 });
  // hop screen, malt silos, round tasting deck
  hopRows(k, k.r(-0.94, 0.56, -0.1, 0.92), k.h(0.14));
  for (const v of [-0.76, -0.46, -0.16]) tank(k, k.u(0.84), k.v(v), Y0, Math.min(0.075, k.u(0.14)), k.h(0.32), v < -0.6 ? '#d9b25a' : '#e6dfca', { roof: 'cone', roofHex: '#7a8a8e', legs: 0.04 });
  const du = k.u(0.42), dv = k.v(0.68), dr = Math.min(k.u(0.34), k.v(0.26));
  f.cyl(f.b.s, du, Y0, dv, dr, 0.02, k.c('#c08a50'), 18);
  detail(f, () => { for (let i = 0; i < 6; i++) { const q = (i / 6) * Math.PI * 2; f.cyl(f.b.s, du + Math.cos(q) * dr * 0.62, Y0 + 0.02, dv + Math.sin(q) * dr * 0.62, 0.016, 0.024, k.c('#8a5d36'), 8); } });
  f.box(f.b.s, du, Y0 + 0.02, dv, 0.012, 0.12, 0.012, k.c('#8a5d36'));
  f.cyl(f.b.s, du, Y0 + 0.13, dv, dr * 0.72, 0.03, k.c('#e8b04a'), 12, 0.01);
  tree(k, k.u(0.88), k.v(0.34), 0.5);
  lamps(k, 0, -0.8, 0.8, 0.5);
}
/** Long steady light strip. */
function box2glow(k: K, r: R, y: number, h: number): void {
  k.f.rbox(k.f.b.e, r[0], r[1], r[2], r[3], y, h, rgb('#ffe0a0'), { e: 2.6 });
}

/* ============================================================================================ */
/* Textile mills                                                                                */
/* ============================================================================================ */

/** Early water-powered spinning mill: tall, narrow and many-windowed, with a bowed stair bay and bell cupola. */
function buildBellSpinningMill(lot: Lot): void {
  const k = mk(lot, 5224), f = k.f;
  ground(k, '#7f9a56');
  zone(k, k.r(-0.98, 0.0, 0.5, 0.5), '#ab9672');
  const m = k.r(-0.94, -0.72, 0.44, -0.18), h = k.h(0.5), y = block(k, m, Y0, h, '#a9543f', { floors: 5, bw: 0.095, wf: 0.46, hf: 0.56, bars: 1, frame: '#efe2c4', plinth: '#a59678', corn: true, trim: '#e2d3ae' });
  const ty = hip(k, m, y, k.h(0.1), '#64757f');
  const cu = (m[0] + m[2]) / 2, w = m[3], br = 0.1 * k.k;
  // bowed centre bay with Venetian windows
  prism(k, [[cu + br * 0.72, w + br * 0.5], [cu + br, w - 0.01], [cu - br, w - 0.01], [cu - br * 0.72, w + br * 0.5]], Y0, h + 0.012, '#c9785a', '#64757f');
  for (let j = 0; j < 5; j++) {
    const y0 = Y0 + 0.02 + (j * h) / 5;
    pane(k, 0, w + br * 0.5, cu - br * 0.3, cu + br * 0.3, y0 + 0.012, y0 + h / 5 - 0.03, j + 300, '#6a94a6');
    for (const s of [-1, 1]) pane(k, 0, w + br * 0.5, cu + s * br * 0.52 - br * 0.12, cu + s * br * 0.52 + br * 0.12, y0 + 0.012, y0 + h / 5 - 0.045, j * 3 + s + 320, '#6a94a6');
  }
  // cupola with a bell
  f.cyl(f.b.s, cu, ty - 0.03, (m[1] + m[3]) / 2, 0.045 * k.k, 0.04, k.c('#efe2c4'), 8);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; f.box(f.b.s, cu + Math.cos(a) * 0.036 * k.k, ty + 0.01, (m[1] + m[3]) / 2 + Math.sin(a) * 0.036 * k.k, 0.008, 0.05, 0.008, k.c('#efe2c4')); }
  f.cyl(f.b.m, cu, ty + 0.025, (m[1] + m[3]) / 2, 0.018, 0.024, k.c('#c5923a'), 8, 0.008);
  f.cyl(f.b.s, cu, ty + 0.06, (m[1] + m[3]) / 2, 0.05 * k.k, 0.008, k.c('#efe2c4'), 10);
  f.dome(f.b.s, cu, ty + 0.068, (m[1] + m[3]) / 2, 0.044 * k.k, k.c('#5a9484'), 10, 3, 0.9);
  // wheelhouse, race and tail pond
  const wh = k.r(0.44, -0.66, 0.595, -0.2);
  water(k, k.r(0.64, -0.98, 0.94, 0.98), '#a59678');
  gable(k, wh, block(k, wh, Y0, k.h(0.2), '#b8a27c', { floors: 1, sides: [0, 1] }), k.h(0.09), '#64757f', '#b8a27c', false);
  const r = k.h(0.15);
  wheel(k, wh[2] + 0.05, k.v(-0.42), Y0 + r * 0.9, r, 'u', 0.06);
  box(k, [k.u(0.6), k.v(-0.98), k.u(0.98), k.v(-0.8)], Y0 + 0.016, 0.05, '#a59678', '#c2b491');
  for (const s of [0.66, 0.78, 0.9]) box(k, [k.u(s) - 0.01, k.v(-0.8), k.u(s) + 0.01, k.v(-0.76)], Y0 + 0.016, 0.085, '#7a5a3c');
  // workers' row and carts
  const c = k.r(-0.94, 0.56, 0.36, 0.84), n = Math.max(3, Math.round(k.hu * 5)), cw = (c[2] - c[0]) / n;
  const cy = block(k, c, Y0, k.h(0.14), '#bda681', { blind: true });
  for (let i = 0; i < n; i++) {
    const u = c[0] + (i + 0.5) * cw;
    door(k, 0, c[3], u - cw * 0.22, 0.034, Y0, 0.062, ['#3f6a7a', '#8a3f30', '#5a7f4a'][i % 3], false);
    pane(k, 0, c[3], u + 0.004, u + cw * 0.36, Y0 + 0.028, Y0 + 0.064, i + 400);
    pane(k, 0, c[3], u - cw * 0.3, u + cw * 0.3, Y0 + k.h(0.14) - 0.045, Y0 + k.h(0.14) - 0.014, i + 420);
    box(k, [c[0] + i * cw + cw * 0.08, (c[1] + c[3]) / 2 - 0.016, c[0] + i * cw + cw * 0.08 + 0.03, (c[1] + c[3]) / 2 + 0.016], cy + k.h(0.06), 0.068, '#a9543f');
  }
  gable(k, c, cy, k.h(0.09), '#64757f', '#bda681');
  goods(k, k.r(-0.8, 0.06, 0.3, 0.4), 'carts', 0.2, '#efe6d2');
  tree(k, k.u(-0.82), k.v(-0.9), 0.6);
  tree(k, k.u(0.0), k.v(-0.88), 0.6);
  tree(k, k.u(0.5), k.v(0.2), 0.5);
  lamps(k, 0, -0.9, 0.3, 0.4);
}

/** Lace mill: long five-storey brick ranges turning a corner at an octagonal stair turret, lace on tenter frames. */
function buildTurretLaceMill(lot: Lot): void {
  const k = mk(lot, 5225), f = k.f;
  ground(k, '#a3977f');
  zone(k, k.r(-0.98, 0.0, 0.36, 0.98), '#74a24e');
  const O: BO = { floors: 4, bw: 0.105, wf: 0.72, hf: 0.62, bars: 2, frame: '#f0e4c8', piers: true, corn: true, bands: false, trim: '#e6d2a2', plinth: '#7a4a3c', top: '#7c8680' };
  const h = k.h(0.4), a = k.r(-0.96, -0.94, 0.56, -0.42), b = k.r(0.56, -0.42, 0.96, 0.92);
  const y = block(k, a, Y0, h, '#c06a4a', { ...O, sides: [0, 2, 3] });
  block(k, b, Y0, h - 0.004, '#c06a4a', { ...O, sides: [0, 1, 3] });
  parapet(f, a[0] - 0.004, a[1] - 0.004, a[2] + 0.004, a[3] + 0.004, y - 0.001, 0.02, 0.016, k.c('#e6d2a2'));
  parapet(f, b[0] - 0.004, b[1] + 0.006, b[2] + 0.004, b[3] + 0.004, y - 0.005, 0.02, 0.016, k.c('#e6d2a2'));
  // north-light top floor on each wing
  saw(k, inset(a, 0.06), y - 0.002, Math.max(4, Math.round((a[2] - a[0]) / 0.17)), 0.06 * k.k, '#7f929c', '#c06a4a', 1);
  saw(k, inset(b, 0.06), y - 0.006, Math.max(4, Math.round((b[3] - b[1]) / 0.17)), 0.06 * k.k, '#7f929c', '#c06a4a', 0);
  // octagonal turret at the outer corner
  const tu = k.u(0.76), tv = k.v(-0.7), tr = Math.min(k.u(0.2), k.v(0.22)), th = k.h(0.58);
  f.cyl(f.b.s, tu, Y0, tv, tr, th, k.c('#b55f42'), 8);
  for (const t of [0.2, 0.42, 0.64, 0.86]) f.cyl(f.b.s, tu, Y0 + th * t, tv, tr + 0.006, 0.012, k.c('#e6d2a2'), 8);
  drumWins(k, tu, tv, tr, 8, Y0 + 0.03, th - 0.04, 5, 0.34, 0.6, '#6a94a6');
  f.cyl(f.b.s, tu, Y0 + th, tv, tr + 0.014, 0.018, k.c('#e6d2a2'), 8);
  f.dome(f.b.s, tu, Y0 + th + 0.018, tv, tr * 0.98, k.c('#5f9c8a'), 8, 4, 1.05);
  f.cyl(f.b.s, tu, Y0 + th + 0.01 + tr * 1.02, tv, tr * 0.2, 0.05, k.c('#e6d2a2'), 8);
  cone(k, tu, tv, Y0 + th + 0.06 + tr * 1.02, tr * 0.28, 0.06, '#5f9c8a', 8);
  // lace panels drying on frames across the green
  along(k.v(0.12), k.v(0.84), 0.15, (v, j) => along(k.u(-0.88), k.u(0.26), 0.25, (u, i) => {
    const w = 0.095;
    for (const d of [-w, w]) f.box(f.b.s, u + d, Y0, v, 0.007, 0.085, 0.007, k.c('#8a6a4a'));
    box(k, [u - w, v - 0.003, u + w, v + 0.003], Y0 + 0.082, 0.006, '#8a6a4a');
    slab4(k, [[u - w + 0.008, Y0 + 0.03, v + 0.028], [u + w - 0.008, Y0 + 0.03, v + 0.028], [u + w - 0.008, Y0 + 0.084, v + 0.004], [u - w + 0.008, Y0 + 0.084, v + 0.004]], 0.003, k.c(['#fbf3df', '#f3dcc0', '#e8c9c4', '#cfe0dc'][(i + j) % 4]));
  }));
  chimney(k, k.u(0.42), k.v(-0.24), Y0, k.h(0.8), 0.045, '#c06a4a', '#e6d2a2', 8);
  door(k, 3, b[0], k.v(0.4), 0.1, Y0, 0.1, '#3f6a5f');
  lamps(k, 0, -0.9, 0.4, 0.45);
}

/** Courtyard dye house: rows of round stone vats full of colour, arcaded lofts and cloth hung from the roof rails. */
function buildColouredVatDyeCourt(lot: Lot): void {
  const k = mk(lot, 5226), f = k.f;
  ground(k, '#b79a72');
  const h = k.h(0.22), wall = '#d9a866', O: BO = { floors: 2, arch: true, wf: 0.5, hf: 0.6, frame: '#a8653f', top: '#c78a5a' };
  const back = k.r(-0.96, -0.96, 0.96, -0.6), l = k.r(-0.96, -0.6, -0.62, 0.6), rr = k.r(0.68, -0.6, 0.96, 0.24);
  const y = block(k, back, Y0, h * 1.15, wall, { ...O, plinth: '#a8764a' });
  const yl = block(k, l, Y0, h, '#d39c5c', { ...O, sides: [0, 1, 3] });
  const y3 = block(k, rr, Y0, h * 0.72, '#dcae70', { ...O, floors: 1, sides: [0, 1, 3] });
  parapet(f, back[0] - 0.004, back[1] - 0.004, back[2] + 0.004, back[3] + 0.004, y - 0.002, 0.024, 0.016, k.c('#e8c68c'));
  parapet(f, l[0] - 0.004, l[1] + 0.006, l[2] + 0.004, l[3] + 0.004, yl - 0.002, 0.024, 0.016, k.c('#e8c68c'));
  hip(k, rr, y3, k.h(0.08), '#b5603f');
  // cloth on roof rails
  const dye = ['#c8402f', '#e2a52e', '#2f6fa0', '#3f8f6a', '#8a4a94', '#d9713a', '#2f9aa0'];
  const line = (u0: number, u1: number, v: number, yb: number): void => {
    for (const u of [u0, u1]) f.box(f.b.s, u, yb, v, 0.008, 0.13, 0.008, k.c('#7a5a3c'));
    box(k, [u0, v - 0.003, u1, v + 0.003], yb + 0.124, 0.006, '#7a5a3c');
    along(u0 + 0.01, u1 - 0.01, 0.085, (u, i, n) => { const w = ((u1 - u0 - 0.02) / n) * 0.46; box(k, [u - w, v - 0.0045, u + w, v + 0.0045], yb + 0.022 + (i % 3) * 0.008, 0.106 - (i % 3) * 0.008, dye[(i * 3 + Math.round(v * 9) + 70) % 7]); });
  };
  line(back[0] + 0.05, back[2] - 0.05, (back[1] + back[3]) / 2 - 0.03, y - 0.002);
  line(back[0] + 0.05, back[2] - 0.05, (back[1] + back[3]) / 2 + 0.05, y - 0.002);
  if (k.hu > 0.8) along(l[1] + 0.12, l[3] - 0.08, 0.2, (v) => line(l[0] + 0.04, l[2] - 0.04, v, yl - 0.002));
  // vat field on a raised stone deck
  const d = k.r(-0.5, -0.46, 0.56, 0.74);
  box(k, d, Y0, 0.024, '#c9b48c', '#cdb58a');
  const q = Math.max(1, k.k * 0.84);
  along(d[1] + 0.015, d[3] - 0.015, 0.128 * q, (v, j) => along(d[0] + 0.015, d[2] - 0.015, 0.128 * q, (u, i) => {
    const c = dye[(Math.floor(i / 2) + j * 2) % 7];
    f.cyl(f.b.s, u, Y0 + 0.024, v, 0.055 * q, 0.026, k.c('#e6d3ab'), 10, 0.052 * q, k.c('#e6d3ab'));
    f.cyl(f.b.s, u, Y0 + 0.046, v, 0.041 * q, 0.0065, k.c(c), 10);
  }));
  // timber drying frame at the front, bales, drain channel
  for (const s of [-0.3, 0.36]) line(k.u(s) - 0.13, k.u(s) + 0.13, k.v(0.86), Y0);
  water(k, k.r(0.68, 0.36, 0.94, 0.9), '#c9b48c', '#3f7f9a');
  goods(k, k.r(-0.94, 0.68, -0.56, 0.92), 'crates', 0.1, '#e6d3ab');
  door(k, 1, l[2], k.v(-0.1), 0.08, Y0, 0.09, '#6b4630');
  door(k, 0, back[3], k.u(0.1), 0.1, Y0, 0.1, '#6b4630');
  lamps(k, 0, -0.9, 0.9, 0.7);
}

/** Meiji-era silk filature: timber posts with brick panels, tiled roofs, two cocoon stores and a long reeling hall. */
function buildSilkFilature(lot: Lot): void {
  const k = mk(lot, 5227), f = k.f;
  ground(k, '#a8977a');
  zone(k, k.r(-0.42, 0.1, 0.42, 0.98), '#74a04e');
  const hall = (r: R, h: number, fl: number, rh: number, alongU: boolean, sides: Side[]): number => {
    block(k, r, Y0, h, '#b4614a', { floors: fl, sides, wf: 0.42, hf: 0.5, bw: 0.13, frame: '#f0e8d4', hex: '#8fa6a4', bars: 1, plinth: '#c2b59a' });
    detail(f, () => {
      for (const s of sides) {
        const [w, a0, a1] = edge(r, s), n = Math.max(1, Math.round((a1 - a0) / 0.13));
        for (let i = 0; i <= n; i++) { const a = Math.min(a1 - 0.005, Math.max(a0 + 0.005, a0 + ((a1 - a0) * i) / n)); fc(k, 's', s, w, a - 0.005, a + 0.005, Y0 + 0.022, Y0 + h, k.c('#e9dfc6'), 0.0095); }
        for (let j = 1; j < fl; j++) fc(k, 's', s, w, a0, a1, Y0 + (h * j) / fl - 0.005, Y0 + (h * j) / fl + 0.005, k.c('#e9dfc6'), 0.011);
      }
    });
    return gable(k, r, Y0 + h, rh, '#6b7883', '#e9dfc6', alongU, 0.035);
  };
  const h = k.h(0.27), e = k.r(-0.94, -0.46, -0.56, 0.92), w = k.r(0.56, -0.46, 0.94, 0.92), b = k.r(-0.94, -0.94, 0.94, -0.56);
  hall(e, h, 2, k.h(0.12), false, [0, 1, 3]);
  hall(w, h, 2, k.h(0.12), false, [0, 1, 3]);
  const ty = hall(b, k.h(0.2), 1, k.h(0.13), true, [0, 1, 2, 3]);
  monitor(k, [b[0] + 0.1, (b[1] + b[3]) / 2 - 0.035, b[2] - 0.1, (b[1] + b[3]) / 2 + 0.035], ty - 0.035, 0.055, '#e9dfc6', '#6b7883', true);
  // verandas on the court side of the cocoon stores
  for (const [r, sd] of [[e, 1], [w, 3]] as [R, Side][]) {
    const x = sd === 1 ? r[2] : r[0], o = sd === 1 ? 0.075 : -0.075;
    box(k, sd === 1 ? [x, r[1] + 0.02, x + 0.07, r[3] - 0.02] : [x - 0.07, r[1] + 0.02, x, r[3] - 0.02], Y0 + h * 0.5 - 0.006, 0.01, '#b98f60');
    along(r[1] + 0.02, r[3] - 0.02, 0.15, (v) => f.box(f.b.s, x + o * 0.88, Y0, v, 0.009, h * 0.94, 0.009, k.c('#e9dfc6')));
    box(k, [Math.min(x + o * 0.88 - 0.003, x + o * 0.88 + 0.003), r[1] + 0.02, x + o * 0.88 + 0.003, r[3] - 0.02], Y0 + h * 0.5 + 0.024, 0.006, '#e9dfc6');
  }
  // iron stack, boiler tank, mulberry rows and cocoon trays
  chimney(k, k.u(0.34), k.v(-0.38), Y0, k.h(0.78), 0.036, '#6f7a80', '#a8b2b6');
  f.cyl(f.b.m, k.u(-0.24), Y0 + 0.03, k.v(-0.32), k.v(0.13), 0.05, k.c('#8a6a55'), 16);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; f.box(f.b.s, k.u(-0.24) + Math.cos(a) * k.v(0.11), Y0, k.v(-0.32) + Math.sin(a) * k.v(0.11), 0.018, 0.03, 0.018, k.c('#b4614a')); }
  along(k.v(0.2), k.v(0.88), 0.17, (v) => along(k.u(-0.32), k.u(0.32), 0.16, (u) => tree(k, u, v, 0.38)));
  detail(f, () => along(k.u(-0.36), k.u(0.36), 0.1, (u) => { f.box(f.b.s, u, Y0 + 0.012, k.v(-0.02), 0.075, 0.008, 0.055, k.c('#c9a266'), { top: k.c('#f6efdc') }); }));
  glow(k, k.u(-0.44), Y0 + h * 0.4, k.v(0.6), 0.018, 0.026, 0.018, '#ffd9a0');
  glow(k, k.u(0.44), Y0 + h * 0.4, k.v(0.6), 0.018, 0.026, 0.018, '#ffd9a0');
  lamps(k, 0, -0.9, 0.9, 0.6);
}

/** Carpet works in polychrome Venetian Gothic: diapered brick, pointed windows, round turrets and swallow-tail merlons. */
function buildVenetianCarpetWorks(lot: Lot): void {
  const k = mk(lot, 5228), f = k.f;
  ground(k, '#8f8576');
  zone(k, k.r(-0.98, 0.42, 0.98, 0.98), '#77a552');
  zone(k, k.r(-0.14, 0.42, 0.14, 0.98), '#c9b48c', 2);
  const m = k.r(-0.84, -0.3, 0.84, 0.24), h = k.h(0.42);
  box(k, m, Y0, h, '#c4573a', '#8a8378');
  box(k, inset(m, -0.01), Y0, k.h(0.05), '#d9c08c');
  const tiers = [0.07, 0.19, 0.31];
  for (const side of [0, 1, 3] as Side[]) {
    const [w, a0, a1] = edge(m, side), [nu, nv] = SIDE_N[side], n = Math.max(2, Math.round((a1 - a0) / 0.16)), c = (a1 - a0) / n;
    for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) {
      const a = a0 + (i + 0.5) * c, y0 = Y0 + k.h(tiers[j]), y1 = y0 + k.h(0.09), t = side === 1 ? -a : a, lit = k.on && hash01(i, j + side, k.salt) < 0.75;
      archFace(f, f.b.s, side & 1 ? w : 0, side & 1 ? 0 : w, nu, nv, t, c * 0.3, y0 - 0.006, y1 + c * 0.06, k.c(j % 2 ? '#3f8f8a' : '#e8c866'), 0, 0.004, 4);
      archFace(f, f.b.g, side & 1 ? w : 0, side & 1 ? 0 : w, nu, nv, t, c * 0.21, y0, y1, dayGlassTint(k.c('#5f8ba0'), COOL_LIT, k.on, 0.15), lit ? 0.14 + 0.07 * hash01(j, i, k.salt) : 0, 0.007, 4);
      // glazed diaper lozenges between storeys
      detail(f, () => {
        const yc = y1 + k.h(0.018), q = 0.016;
        if (i < n - 1) {
          const x = a + 0.5 * c, o = w + (side === 3 ? -0.005 : 0.005), P = (da: number, dy: number): V3 => (side & 1 ? [o, yc + dy, x + da * (side === 1 ? -1 : 1)] : [x + da, yc + dy, o]);
          f.quad(f.b.s, P(0, -q * 0.8), P(q, 0), P(0, q * 0.8), P(-q, 0), k.c((i + j) % 2 ? '#e8c866' : '#3f8f8a'));
        }
      });
    }
    for (const t of [0.18, 0.3]) { const b = Y0 + k.h(t) - 0.004; fc(k, 's', side, w, a0, a1, b - 0.008, b, k.c('#f0dfb0'), 0.0055); }
  }
  // corbel table and merlons
  box(k, inset(m, -0.016), Y0 + h - 0.03, 0.032, '#f0dfb0', '#c4573a');
  for (const side of [0, 1, 3] as Side[]) {
    const [w, a0, a1] = edge(inset(m, -0.012), side);
    along(a0, a1, 0.062, (a) => { for (const d of [-0.0125, 0.0125]) f.box(f.b.s, side & 1 ? w - (side === 1 ? 0.008 : -0.008) : a + d, Y0 + h + 0.002, side & 1 ? a + d : w - 0.008, side & 1 ? 0.014 : 0.011, 0.042, side & 1 ? 0.011 : 0.014, k.c('#d9694a'), { top: k.c('#f0dfb0') }); });
  }
  // slated roof behind the battlements with a long glazed ridge
  const rf = inset(m, 0.045), rt = hip(k, rf, Y0 + h + 0.002, k.h(0.1), '#5f8a86', 0);
  monitor(k, [rf[0] + 0.2 * k.k, (rf[1] + rf[3]) / 2 - 0.03, rf[2] - 0.2 * k.k, (rf[1] + rf[3]) / 2 + 0.03], rt - 0.035, 0.05, '#f0dfb0', '#5f8a86', true);
  // round corner turrets
  for (const s of [-1, 1]) {
    const u = s * k.u(0.84), v = m[3], r = Math.min(0.055 * k.k, k.u(0.12)), th = h * 1.22;
    f.cyl(f.b.s, u, Y0, v, r, th, k.c('#d8b465'), 12);
    for (const t of [0.15, 0.4, 0.65, 0.9]) f.cyl(f.b.s, u, Y0 + th * t, v, r + 0.005, 0.016, k.c('#3f8f8a'), 12);
    f.cyl(f.b.s, u, Y0 + th, v, r * 1.22, 0.022, k.c('#f0dfb0'), 12);
    cone(k, u, v, Y0 + th + 0.02, r * 1.1, r * 2.1, '#3f8f8a', 12);
  }
  // pointed portal
  archFace(f, f.b.s, 0, m[3], 0, 1, 0, 0.075, Y0, Y0 + k.h(0.17), k.c('#f0dfb0'), 0, 0.012, 4);
  archFace(f, f.b.s, 0, m[3], 0, 1, 0, 0.055, Y0, Y0 + k.h(0.15), k.c('#4a3a30'), 0, 0.016, 4);
  glow(k, 0, Y0 + k.h(0.17), m[3] + 0.024, 0.026, 0.026, 0.02, '#ffd48a');
  // weaving sheds behind and stack, carpets airing on the lawn
  const b = k.r(-0.96, -0.96, 0.66, -0.34), by = block(k, b, Y0, k.h(0.17), '#b4553c', { floors: 1, sides: [1, 2, 3] });
  saw(k, b, by, Math.max(3, Math.round(k.hv * 4)), k.h(0.08), '#7f8c94', '#b4553c');
  chimney(k, k.u(0.82), k.v(-0.66), Y0, k.h(0.88), 0.044, '#c4573a', '#e8c866', 8);
  along(k.u(-0.82), k.u(0.82), 0.27, (u, i) => {
    if (Math.abs(u) < k.u(0.14) + 0.08) return;
    const c = ['#a8382e', '#2f5f8a', '#3f7f5a', '#b8763a'][i % 4], r: R = [u - 0.075, k.v(0.64), u + 0.075, k.v(0.64) + 0.13];
    zone(k, r, c, 2);
    detail(f, () => { zone(k, inset(r, 0.014), '#ecd9a8', 3); zone(k, inset(r, 0.022), c, 4); zone(k, inset(r, 0.05), '#ecd9a8', 5); });
  });
  hedge(k, k.r(-0.94, 0.88, -0.2, 0.96));
  hedge(k, k.r(0.2, 0.88, 0.94, 0.96));
  lamps(k, 0, -0.9, 0.9, 0.45);
}

/** Knitwear factory under rippling thin concrete shells, with giant spools of yarn marking the gate. */
function buildShellRoofKnitworks(lot: Lot): void {
  const k = mk(lot, 5229), f = k.f;
  ground(k, '#9d968a');
  const r = k.r(-0.94, -0.92, 0.94, 0.2), h = k.h(0.19), n = Math.max(3, Math.round(k.hu * 4)), w = (r[2] - r[0]) / n;
  const hues = ['#d8573f', '#e2ab3a', '#3f8f96', '#7a5a9a', '#5f9a55', '#d98a5a'];
  box(k, r, Y0, h, '#d9c9a4', '#8a8578');
  for (let i = 0; i < n; i++) {
    const a = r[0] + i * w, c = k.c('#cdd3cf'), v0 = r[1] - 0.025, v1 = r[3] + 0.075, seg = 8, sh = k.h(0.12);
    // each shell rises toward the street: a cone-like vault, thin edge visible
    const p = (j: number, front: boolean, dy = 0): V3 => {
      const t = (j / seg) * Math.PI;
      return [a + w / 2 - Math.cos(t) * (w / 2 - 0.004), Y0 + h + 0.004 + dy + Math.sin(t) * (front ? sh : sh * 0.5), front ? v1 : v0];
    };
    for (let j = 0; j < seg; j++) {
      f.quad(f.b.s, p(j, true), p(j + 1, true), p(j + 1, false), p(j, false), shade(c, 0.9 + 0.12 * Math.sin((j / seg) * Math.PI)));
      f.quad(f.b.s, p(j, true, -0.014), p(j + 1, true, -0.014), p(j + 1, true), p(j, true), k.c('#f1ead6'));
    }
    // fan-shaped glazing under the shell, coloured panels below
    const m = a + w / 2, vv = r[3] + 0.003;
    for (let j = 0; j < 6; j++) {
      const t0 = (j / 6) * Math.PI, t1 = ((j + 1) / 6) * Math.PI, q = (t: number): V3 => [m - Math.cos(t) * w * 0.44, Y0 + h + 0.006 + Math.sin(t) * sh * 0.84, vv];
      f.tri(f.b.g, [m, Y0 + h - 0.0, vv], [q(t1)[0], q(t1)[1], vv], [q(t0)[0], q(t0)[1], vv], dayGlassTint(k.c('#86b4c0'), COOL_LIT, k.on, 0.15), k.on ? 0.14 + (i % 4) * 0.02 : 0);
    }
    for (let j = 0; j < 4; j++) { const x0 = a + 0.012 + (j * (w - 0.024)) / 4, x1 = x0 + (w - 0.024) / 4 - 0.006; if (j % 2) pane(k, 0, r[3], x0, x1, Y0 + 0.02, Y0 + h - 0.02, i * 9 + j, '#7fabb8'); else fc(k, 's', 0, r[3], x0, x1, Y0 + 0.02, Y0 + h - 0.02, k.c(hues[(i + j) % 6]), 0.004); }
    f.box(f.b.s, a + (i ? 0 : 0.012), Y0, r[3] + 0.055, 0.016, h + 0.006, 0.016, k.c('#f1ead6'));
  }
  f.box(f.b.s, r[2] - 0.012, Y0, r[3] + 0.055, 0.016, h + 0.006, 0.016, k.c('#f1ead6'));
  wins(k, r, [1, 3], Y0 + 0.02, h - 0.03, 1, { bw: 0.16, wf: 0.84, hf: 0.6 });
  // giant yarn spools
  const spool = (u: number, v: number, s: number, hex: string): void => {
    f.cyl(f.b.s, u, Y0, v, s, s * 0.16, k.c('#e8d2a0'), 14);
    f.cyl(f.b.s, u, Y0 + s * 0.16, v, s * 0.78, s * 1.5, k.c(hex), 14);
    detail(f, () => { for (let i = 1; i < 6; i++) f.cyl(f.b.s, u, Y0 + s * (0.16 + i * 0.25), v, s * 0.8, s * 0.05, shade(k.c(hex), 0.78), 14); });
    f.cyl(f.b.s, u, Y0 + s * 1.66, v, s, s * 0.16, k.c('#e8d2a0'), 14);
    f.cyl(f.b.s, u, Y0 + s * 1.82, v, s * 0.24, s * 0.1, k.c('#7a5a3c'), 10);
  };
  const s = 0.072 * k.k;
  spool(k.u(-0.78), k.v(0.72), s, '#d8573f');
  spool(k.u(-0.42), k.v(0.78), s * 0.82, '#e2ab3a');
  spool(k.u(-0.1), k.v(0.72), s * 0.66, '#3f8f96');
  hedge(k, k.r(-0.94, 0.42, 0.1, 0.5));
  zone(k, k.r(0.2, 0.4, 0.96, 0.96), '#74777a');
  lorries(k, k.u(0.28), k.u(0.92), k.v(0.7), 0.13);
  trees(k, 0, 0.07, 0.3, 0.95, 0.24, 0.4);
  lamps(k, 0, -0.95, 0.2, 0.42);
}

/** Expressionist hat factory: long gabled halls and a dye house under a tall folded ventilation hood (after Luckenwalde, 1923). */
function buildAngularHatWorks(lot: Lot): void {
  const k = mk(lot, 5230), f = k.f;
  ground(k, '#9a8f7e');
  const n = 3, b = k.r(-0.96, -0.94, 0.3, 0.3), w = (b[2] - b[0]) / n, h = k.h(0.15);
  for (let i = 0; i < n; i++) {
    const r: R = [b[0] + i * w + 0.004, b[1], b[0] + (i + 1) * w - 0.004, b[3]];
    box(k, r, Y0, h, i % 2 ? '#b8694a' : '#c0714f');
    const t = gable(k, r, Y0 + h, k.h(0.17), '#6a7b84', '#c98058', false, 0.012);
    // long roof lights folded into the slopes, tall lancet glazing in the gable
    const m = (r[0] + r[2]) / 2;
    box(k, [m - 0.022, r[1] + 0.06, m + 0.022, r[3] - 0.06], t - 0.02, 0.034, '#d9e2df', '#8fbcc8');
    for (const d of [-0.32, -0.16, 0, 0.16, 0.32]) pane(k, 0, r[3], m + d * w * 0.9 - w * 0.052, m + d * w * 0.9 + w * 0.052, Y0 + 0.03, Y0 + h + k.h(0.14) * (1 - Math.abs(d) * 2.1), i * 7 + Math.round(d * 10) + 5, '#6f9fae');
    detail(f, () => { for (const q of [0.35, 0.65]) fc(k, 's', 0, r[3], r[0] + 0.008, r[2] - 0.008, Y0 + h * q * 1.4, Y0 + h * q * 1.4 + 0.005, k.c('#7a4432'), 0.0075); });
  }
  // the hood
  const d = k.r(0.42, -0.9, 0.94, 0.06), y = block(k, d, Y0, k.h(0.17), '#c0714f', { floors: 1, bw: 0.12, wf: 0.66, hf: 0.6, plinth: '#7a4432' });
  const cu = (d[0] + d[2]) / 2, half = (d[2] - d[0]) / 2, y2 = y + k.h(0.12), y3 = y + k.h(0.46);
  emitLoft(f, f.b.s, rectRing(d[0] - 0.012, d[1] - 0.012, d[2] + 0.012, d[3] + 0.012), rectRing(cu - half * 0.56, d[1] + 0.03, cu + half * 0.56, d[3] - 0.03), y, y2, k.c('#6d8791'), k.c('#6d8791'), 0, false);
  emitLoft(f, f.b.s, rectRing(cu - half * 0.56, d[1] + 0.03, cu + half * 0.56, d[3] - 0.03), rectRing(cu - half * 0.26, d[1] + 0.075, cu + half * 0.26, d[3] - 0.075), y2, y3, k.c('#84a0a8'), k.c('#3f4d54'));
  box(k, [cu - half * 0.34, d[1] + 0.06, cu + half * 0.34, d[3] - 0.06], y3 - 0.012, 0.018, '#d9a24a');
  for (const v of [0.22, 0.5, 0.78]) glow(k, cu, y3 + 0.004, d[1] + (d[3] - d[1]) * v, half * 0.3, 0.008, 0.03, '#ffc27a');
  // power house, gate lodges and hat boxes
  const p = k.r(0.5, 0.22, 0.94, 0.58), py = block(k, p, Y0, k.h(0.21), '#b8694a', { floors: 2, wf: 0.8, hf: 0.5 });
  slab4(k, [[p[0] - 0.015, py + 0.012, p[3] + 0.015], [p[2] + 0.015, py + 0.055, p[3] + 0.015], [p[2] + 0.015, py + 0.055, p[1] - 0.015], [p[0] - 0.015, py + 0.012, p[1] - 0.015]], 0.012, k.c('#6a7b84'));
  slab4(k, [[p[0] + 0.004, py + 0.004, p[3] - 0.004], [p[2] - 0.004, py + 0.046, p[3] - 0.004], [p[2] - 0.004, py + 0.046, p[1] + 0.004], [p[0] + 0.004, py + 0.004, p[1] + 0.004]], 0.046, k.c('#b8694a'));
  for (const s of [-0.3, 0.3]) { const g: R = [k.u(s) - 0.07, k.v(0.72), k.u(s) + 0.07, k.v(0.72) + 0.09]; box(k, g, Y0, 0.075, '#c0714f'); emitLoft(f, f.b.s, rectRing(g[0] - 0.01, g[1] - 0.01, g[2] + 0.01, g[3] + 0.01), rectRing(g[0] + 0.045, g[1] + 0.02, g[2] - 0.045, g[3] - 0.02), Y0 + 0.075, Y0 + 0.13, k.c('#6a7b84'), k.c('#84a0a8')); wins(k, g, [0], Y0 + 0.01, 0.06, 1, { bw: 0.05 }); }
  detail(f, () => along(k.u(-0.88), k.u(0.2), 0.1, (u, i) => { f.cyl(f.b.s, u, Y0, k.v(0.5), 0.03, 0.03, k.c(['#d8a83c', '#8f4a5a', '#3f7f8a'][i % 3]), 12); f.cyl(f.b.s, u, Y0 + 0.03, k.v(0.5), 0.032, 0.008, k.c('#efe2c4'), 12); }));
  hedge(k, k.r(-0.94, 0.76, -0.5, 0.94));
  hedge(k, k.r(0.5, 0.76, 0.94, 0.94));
  trees(k, 3, 0.07, 0.4, 0.75, 0.24, 0.4);
  lamps(k, 0, -0.85, 0.85, 0.5);
}

/** Digital fabric lab wrapped in an over-and-under weave of coloured ribbons around a planted atrium. */
function buildWovenFacadeLab(lot: Lot): void {
  const k = mk(lot, 5231), f = k.f;
  ground(k, '#a8a294');
  zone(k, k.r(-0.98, 0.62, 0.98, 0.98), '#79a856');
  const r = k.r(-0.86, -0.86, 0.6, 0.4), h = k.h(0.4);
  box(k, r, Y0, h, '#5c7f8c', '#cfc4a8');
  wins(k, r, [0, 1, 2, 3], Y0 + 0.01, h - 0.02, Math.round(4 * k.k), { bw: 0.14, wf: 0.9, hf: 0.72, hex: '#7fb0c0', frame: '#3f5a66' });
  // the weave: horizontal ribbons bow out over every other upright ribbon
  const cols = ['#e2553f', '#f0b23c', '#2f9a96', '#e98f6a', '#7a5fa8'], rows = Math.round(5 * k.k), rh = (h - 0.06) / rows;
  for (const side of [0, 1, 2, 3] as Side[]) {
    const [w, a0, a1] = edge(r, side), sg = side < 2 ? 1 : -1, n = Math.max(4, 2 * Math.round((a1 - a0) / 0.26)), c = (a1 - a0) / n;
    const q = (a: number, y0: number, y1: number, b: number, o0: number, o1: number, col: RGB): void => {
      const P = (x: number, y: number, o: number): V3 => (side & 1 ? [w + sg * o, y, x] : [x, y, w + sg * o]);
      if (side === 0 || side === 3) f.quad(f.b.s, P(a, y0, o0), P(b, y0, o1), P(b, y1, o1), P(a, y1, o0), col);
      else f.quad(f.b.s, P(b, y0, o1), P(a, y0, o0), P(a, y1, o0), P(b, y1, o1), col);
    };
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
      const y0 = Y0 + 0.05 + j * rh, up = (i + j) % 2 === 0, col = k.c(cols[(j + side) % 5]);
      const o = (t: number): number => (up ? 0.016 + 0.02 * Math.sin(t * Math.PI) : 0.016 - 0.01 * Math.sin(t * Math.PI));
      for (const t of [0, 0.5]) q(a0 + (i + t) * c, y0, y0 + rh * 0.46, a0 + (i + t + 0.5) * c, o(t), o(t + 0.5), shade(col, up ? 1.05 : 0.86));
    }
    for (let i = 0; i < n; i++) {
      const a = a0 + (i + 0.5) * c;
      wb(k, side, w, a - 0.009, a + 0.009, Y0 + 0.03, Y0 + h + 0.03, 0.02, '#f1e6c8');
    }
  }
  // roof: bright rim, sunk green atrium and a sawtooth of skylights
  parapet(f, r[0] - 0.002, r[1] - 0.002, r[2] + 0.002, r[3] + 0.002, Y0 + h - 0.001, 0.03, 0.022, k.c('#f1e6c8'));
  const at: R = [r[0] + (r[2] - r[0]) * 0.5, r[1] + (r[3] - r[1]) * 0.42, r[2] - 0.09, r[3] - 0.09];
  parapet(f, at[0], at[1], at[2], at[3], Y0 + h, 0.022, 0.014, k.c('#f1e6c8'));
  f.flat(f.b.s, at[0] + 0.014, at[1] + 0.014, at[2] - 0.014, at[3] - 0.014, Y0 + h + 0.006, k.c('#5f9a48'));
  along(at[0] + 0.03, at[2] - 0.03, 0.17, (u) => along(at[1] + 0.03, at[3] - 0.03, 0.17, (v, j) => f.tree(u, v, 0.42, 0.2 + j * 0.2, false, Y0 + h + 0.006)));
  saw(k, [r[0] + 0.07, r[1] + 0.07, r[0] + (r[2] - r[0]) * 0.44, r[3] - 0.07], Y0 + h, 4, 0.05 * k.k, '#e6dfcc', '#d9cba8');
  // glass showroom loop and yarn-cone sculptures
  const s = k.r(0.66, -0.86, 0.94, 0.4), sy = block(k, s, Y0, k.h(0.16), '#d9cba8', { floors: 1, wf: 0.9, hf: 0.74, bw: 0.16, hex: '#8fbac6', top: '#5f8a94' });
  solar(k, inset(s, 0.025), sy);
  gallery(k, [r[2] + 0.02, Y0 + k.h(0.24), k.v(-0.3)], [s[0] + 0.05, Y0 + k.h(0.18), k.v(-0.3)], 0.024, '#f0b23c', false);
  door(k, 0, r[3], k.u(-0.13), 0.12, Y0, 0.09, '#3f5a66', true, 0.042);
  along(k.u(-0.8), k.u(0.86), 0.32, (u, i) => { lathe(k, u, k.v(0.78), Y0, [[0.04, 0.016], [0.036, 0.09], [0.014, 0.016], [0.01, 0]], cols[i % 5], 12); });
  cars(k, k.u(-0.84), k.u(0.9), k.v(0.54));
  lamps(k, 0, -0.95, 0.95, 0.5);
}

/* ============================================================================================ */
/* Medicine plants                                                                              */
/* ============================================================================================ */

/** Streamline medicine works: stacked rounded decks of glass block with a green-cross fin. */
function buildStreamlineMedicineWorks(lot: Lot): void {
  keepColours(raiseStreamlineMedicineWorks)(lot);
}
function raiseStreamlineMedicineWorks(lot: Lot): void {
  const k = mk(lot, 5232), f = k.f;
  ground(k, '#b9ae98');
  zone(k, k.r(-0.98, 0.46, 0.98, 0.98), '#78a657');
  zone(k, k.r(-0.1, 0.4, 0.5, 0.98), '#c9beaa', 2);
  const cv = k.v(-0.16), tiers: [number, number, number][] = [[0.94, 0.5, 0.17], [0.76, 0.42, 0.13], [0.5, 0.3, 0.11]];
  let y = Y0;
  tiers.forEach(([a, b, hh], i) => {
    const cu = k.u(i * -0.08), ru = k.u(a) - (i ? 0 : 0.002), rv = Math.min(k.v(b), ru * 0.98), h = k.h(hh), ring = stadium(cu, cv, ru, rv, 9), out = stadium(cu, cv, ru + 0.012, rv + 0.012, 9);
    prism(k, ring, y, h, '#f0e7d2', '#dfe6e2');
    const n = ring.length, m = 0.004;
    for (let j = 0; j < n; j++) {
      const p = ring[j], q = ring[(j + 1) % n], du = q[0] - p[0], dv = q[1] - p[1], L = Math.hypot(du, dv);
      if (L < 0.01) continue;
      const nu = -dv / L, nv = du / L, parts = Math.max(1, Math.round(L / 0.2)), sg = nv * (p[1] - cv) + nu * (p[0] - cu) > 0 ? 1 : -1;
      for (let g = 0; g < parts; g++) {
        const P = (t: number, yy: number): V3 => [p[0] + du * t + nu * sg * m, yy, p[1] + dv * t + nv * sg * m];
        const lit = k.on && (j + g + i) % 5 !== 0;
        f.quad(f.b.g, P((g + 0.03) / parts, y + h * 0.3), P((g + 0.97) / parts, y + h * 0.3), P((g + 0.97) / parts, y + h * 0.78), P((g + 0.03) / parts, y + h * 0.78), dayGlassTint(k.c('#8fc2c4'), COOL_LIT, k.on, 0.15), lit ? 0.14 + ((j + g) % 4) * 0.02 : 0);
      }
    }
    prism(k, out, y + h - 0.014, 0.02, '#2f8f78', '#dfe6e2');
    y += h + 0.006;
  });
  // fin with green crosses
  const fu = k.u(0.46), fv = cv + Math.min(k.v(0.5), k.u(0.9)) - 0.03, fh = k.h(0.62);
  box(k, [fu - 0.022, fv - 0.09, fu + 0.022, fv + 0.05], Y0, fh, '#f0e7d2', '#2f8f78');
  for (const x of [fu - 0.028, fu + 0.028]) box(k, [x - 0.005, fv - 0.06, x + 0.005, fv + 0.056], Y0, fh + 0.02, '#2f8f78');
  const cy = Y0 + fh * 0.84, q = 0.05;
  for (const s of [1, -1]) { glow(k, fu + s * 0.037, cy - q, fv, 0.007, q * 2, q * 0.7, '#4fe0a0', 2.7); glow(k, fu + s * 0.0375, cy - q * 0.35, fv, 0.007, q * 0.7, q * 2, '#4fe0a0', 2.7); }
  // solvent tanks, service wing
  const sv = k.r(-0.94, -0.96, 0.94, -0.72), sy = block(k, sv, Y0, k.h(0.13), '#e3d9c0', { floors: 1, sides: [1, 2, 3], par: 0.018, trim: '#2f8f78', top: '#c9cfc8' });
  along(sv[0] + 0.08, sv[2] - 0.08, 0.3, (u, i) => { if (i % 2) fan(k, u, (sv[1] + sv[3]) / 2, sy, 0.03); else tank(k, u, (sv[1] + sv[3]) / 2, sy, 0.036, 0.07, '#dfe6ea', { roof: 'dome', metal: true }); });
  for (const s of [-0.7, -0.44, 0.74]) { f.cyl(f.b.s, k.u(s), Y0, k.v(0.72), 0.07, 0.022, k.c('#f0e7d2'), 14, 0.07, k.c('#4f9a4a')); tree(k, k.u(s), k.v(0.72), 0.5); }
  cars(k, k.u(-0.06), k.u(0.46), k.v(0.76));
  lamps(k, 0, -0.95, 0.95, 0.45);
}

/** Fully glazed medicine works on flared concrete columns with cantilevered docks (after the all-glass packing halls of early 1930s England). */
function buildMushroomSlabWorks(lot: Lot): void {
  keepColours(raiseMushroomSlabWorks)(lot);
}
function raiseMushroomSlabWorks(lot: Lot): void {
  const k = mk(lot, 5233), f = k.f;
  ground(k, '#aba596');
  zone(k, k.r(-0.98, 0.56, 0.98, 0.98), '#7d8184');
  const fl = Math.round(4 * k.k) - 1, fh = k.h(0.42) / fl;
  const glassBox = (r: R, y: number, floors: number, sides: Side[]): number => {
    box(k, inset(r, 0.006), y, floors * fh - 0.004, '#7f9ea6', '#d8d4c6');
    for (let j = 0; j < floors; j++) {
      const c = shade(k.c('#f2eee2'), j % 2 ? 0.97 : 1);
      f.rbox(f.b.s, r[0] - 0.012, r[1] - 0.012, r[2] + 0.012, r[3] + 0.012, y + (j + 1) * fh - 0.014, 0.014, c);
      for (const side of sides) {
        const [w, a0, a1] = edge(r, side);
        along(a0 + 0.004, a1 - 0.004, 0.12, (a, i, n) => {
          const g = ((a1 - a0 - 0.008) / n) * 0.47;
          pane(k, side, w, a - g, a + g, y + j * fh + 0.004, y + (j + 1) * fh - 0.016, j * 31 + i, i % 5 === 3 ? '#a9d0cc' : '#93c0c6', 0.002);
          detail(f, () => fc(k, 's', side, w, a - 0.0018, a + 0.0018, y + j * fh + 0.004, y + (j + 1) * fh - 0.016, k.c('#4f6a70'), 0.005));
        });
      }
    }
    return y + floors * fh;
  };
  const lowF = Math.max(2, fl - 2), a = k.r(-0.94, -0.92, 0.94, 0.1), y1 = glassBox(a, Y0 + 0.02, lowF, [0, 1, 2, 3]);
  const y2 = glassBox(k.r(-0.94 + 0.12, -0.8, 0.5, -0.12), y1, fl - lowF + 1, [0, 1, 2, 3]);
  // rooflights: long glass-lens strips over the packing atria
  const up = k.r(-0.82, -0.8, 0.5, -0.12);
  along(up[0] + 0.05, up[2] - 0.05, 0.3, (u) => { box(k, [u - 0.09, up[1] + 0.06, u + 0.09, up[3] - 0.06], y2, 0.028, '#f2eee2', '#8fc0c8'); detail(f, () => { for (let i = 1; i < 6; i++) box(k, [u - 0.088, up[1] + 0.06 + ((up[3] - up[1] - 0.12) * i) / 6 - 0.002, u + 0.088, up[1] + 0.06 + ((up[3] - up[1] - 0.12) * i) / 6 + 0.002], y2 + 0.026, 0.005, '#f2eee2'); }); });
  // cantilevered dock slab on mushroom columns
  const dv = a[3], de = Math.min(k.v(0.44), dv + 0.3), dy = Y0 + k.h(0.15);
  along(a[0] + 0.03, a[2] - 0.03, 0.27, (u) => { const v = dv + (de - dv) * 0.55; f.cyl(f.b.s, u, Y0, v, 0.017, dy - Y0 - 0.034, k.c('#ece7da'), 8); f.cyl(f.b.s, u, dy - 0.034, v, 0.018, 0.034, k.c('#ece7da'), 8, 0.06); });
  box(k, [a[0], dv + 0.013, a[2], de], dy, 0.018, '#f2eee2', '#dcd8cb');
  along(a[0] + 0.06, a[2] - 0.06, 0.3, (u) => glow(k, u, dy - 0.009, dv + 0.05, 0.06, 0.006, 0.02, '#fff0c8', 2.7));
  sign(k, 0, de, k.u(-0.4), k.u(0.4), dy + 0.001, dy + 0.017, '#2f6fa0', '#f2eee2', 9, 0.002);
  lorries(k, k.u(-0.9), k.u(0.9), k.v(0.7), 0.12);
  for (const [i, u] of [0.62, 0.8].entries()) tank(k, k.u(u), k.v(-0.6 + i * 0.3), y1, 0.045, k.h(0.09), '#dfe6ea', { roof: 'dome', metal: true });
  trees(k, 0, 0.07, -0.95, 0.95, 0.3, 0.4);
  lamps(k, 0, -0.8, 0.8, 0.6);
}

/** Medicinal-plant works: stepped glass pyramids over the herb beds, extraction lab with a planted roof behind. */
function buildHerbPyramidWorks(lot: Lot): void {
  const k = mk(lot, 5234), f = k.f;
  ground(k, '#b3a88c');
  const lab = k.r(-0.94, -0.94, 0.94, -0.5), y = block(k, lab, Y0, k.h(0.29), '#c9a06a', { floors: 3, wf: 0.86, hf: 0.56, bw: 0.15, frame: '#8a6238', bars: 1, hex: '#83b0b4', top: '#6c9f4a' });
  parapet(f, lab[0] - 0.006, lab[1] - 0.006, lab[2] + 0.006, lab[3] + 0.006, y - 0.004, 0.03, 0.02, k.c('#f0e4c4'));
  along(lab[0] + 0.1, lab[2] - 0.1, 0.26, (u, i) => { if (i % 2) { f.cyl(f.b.m, u, y, (lab[1] + lab[3]) / 2, 0.016, 0.075, k.c('#cfd8d4'), 8); f.cyl(f.b.m, u, y + 0.075, (lab[1] + lab[3]) / 2, 0.024, 0.014, k.c('#8fa09c'), 8, 0.01); } else f.tree(u, (lab[1] + lab[3]) / 2, 0.34, 0.3, false, y); });
  // glass pyramids
  const pyr = (u: number, v: number, s: number, h: number, id: number): void => {
    box(k, [u - s - 0.012, v - s - 0.012, u + s + 0.012, v + s + 0.012], Y0, 0.026, '#f0e4c4', '#6f9f48');
    const n = 4, at = (i: number, j: number): [number, number] => [s * (1 - j / n) * (i ? 1 : -1), Y0 + 0.026 + (h * j) / n];
    const gc = dayGlassTint(k.c('#a6d6c2'), COOL_LIT, k.on, 0.15);
    for (let j = 0; j < n; j++) {
      const [a0, y0] = at(1, j), [a1, y1] = at(1, j + 1);
      const L = [[[-a0, y0, a0], [a0, y0, a0], [a1, y1, a1], [-a1, y1, a1]], [[a0, y0, a0], [a0, y0, -a0], [a1, y1, -a1], [a1, y1, a1]], [[a0, y0, -a0], [-a0, y0, -a0], [-a1, y1, -a1], [a1, y1, -a1]], [[-a0, y0, -a0], [-a0, y0, a0], [-a1, y1, a1], [-a1, y1, -a1]]] as [V3, V3, V3, V3][];
      L.forEach((q, i) => {
        const m = q.map((p) => [u + p[0], p[1], v + p[2]] as V3), c = shade(gc, (i + j + id) % 3 ? 1 : 0.84), e = k.on && (i + j + id) % 4 ? 0.14 + ((i + j) % 4) * 0.02 : 0;
        if (j === n - 1) f.tri(f.b.g, m[0], m[1], m[2], c, e); else f.quad(f.b.g, m[0], m[1], m[2], m[3], c, e);
      });
      if (j) detail(f, () => { for (const p of [[-a0, a0, a0, a0], [a0, a0, a0, -a0]]) strut(k, [u + p[0], y0, v + p[1]], [u + p[2], y0, v + p[3]], 0.003, '#f0e4c4', true); });
    }
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) strut(k, [u + a * s, Y0 + 0.026, v + b * s], [u, Y0 + 0.026 + h, v], 0.0055, '#f0e4c4', true);
    glow(k, u, Y0 + 0.024 + h, v, 0.018, 0.014, 0.018, '#eaffcf');
  };
  const s = Math.min(k.u(0.3), k.v(0.32));
  pyr(k.u(-0.6), k.v(-0.06), s, s * 1.5, 0);
  pyr(k.u(0.14), k.v(-0.06), s, s * 1.95, 1);
  pyr(k.u(0.72), k.v(0.02), s * 0.72, s * 1.05, 2);
  // herb beds in physic-garden strips
  const herbs = ['#8f6fb0', '#e2b84a', '#5f9a48', '#d9778f', '#7fb06a', '#e8e0cc'];
  along(k.u(-0.94), k.u(0.94), 0.115, (u, i) => { box(k, [u - 0.045, k.v(0.46), u + 0.045, k.v(0.9)], Y0, 0.016, '#8a6a48', '#6b4f38'); detail(f, () => along(k.v(0.46), k.v(0.9), 0.055 * k.k, (v) => { for (const d of [-0.022, 0.018]) f.cyl(f.b.s, u + d, Y0 + 0.016, v, 0.017, 0.02, k.c(herbs[(i * 5) % 6]), 5, 0.006); })); hedge(k, [u - 0.036, k.v(0.47), u + 0.036, k.v(0.89)], herbs[(i * 5) % 6] === '#e8e0cc' ? '#a9c48a' : herbs[(i * 5) % 6], 0.018); });
  door(k, 0, lab[3], k.u(-0.24), 0.09, Y0, 0.09, '#5f7f5a');
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Research towers with brick service shafts: square glass labs in a pinwheel, flanked by tall windowless air stacks (after Kahn's Richards labs). */
function buildAirTowerLabs(lot: Lot): void {
  const k = mk(lot, 5235), f = k.f;
  ground(k, '#9fa07a');
  zone(k, k.r(-0.98, 0.6, 0.98, 0.98), '#74a352');
  const s = Math.min(k.u(0.27), k.v(0.27)), fh = 0.1;
  const lab = (cu: number, cv: number, fl: number, id: number): void => {
    const r: R = [cu - s, cv - s, cu + s, cv + s];
    for (let j = 0; j < fl; j++) {
      const y = Y0 + j * fh, g = inset(r, 0.012);
      box(k, g, y, fh - 0.02, '#8a6a58');
      for (const side of [0, 1, 2, 3] as Side[]) { const [w, a0, a1] = edge(g, side); along(a0 + 0.005, a1 - 0.005, 0.105, (a, i, n) => { const q = ((a1 - a0 - 0.01) / n) * 0.46; pane(k, side, w, a - q, a + q, y + 0.026, y + fh - 0.022, id * 50 + j * 9 + i, '#7fadb8'); }); }
      box(k, r, y + fh - 0.021, 0.021, '#dcd2ba', '#c5bca6');
    }
    const top = Y0 + fl * fh;
    parapet(f, r[0], r[1], r[2], r[3], top, 0.024, 0.014, k.c('#b56a4c'));
    fan(k, cu, cv, top, 0.036 * k.k, '#c9c2b0');
    // blind brick air towers on the middle of each outer face
    const w = s * 0.24, d = s * 0.34;
    for (const [i, [a, b]] of ([[0, 1], [1, 0], [0, -1], [-1, 0]] as Pt2[]).entries()) {
      if ((i + id) % 4 === 3) continue;
      const cx = cu + a * (s + d * 0.42), cz = cv + b * (s + d * 0.42), hw = a ? d / 2 : w, hd = b ? d / 2 : w, th = top + 0.07 + ((i * 7 + id * 3) % 4) * 0.036;
      box(k, [cx - hw, cz - hd, cx + hw, cz + hd], Y0, th - Y0, i % 2 ? '#b4644a' : '#ab5c43', '#54403a');
      box(k, [cx - hw - 0.005, cz - hd - 0.005, cx + hw + 0.005, cz + hd + 0.005], th - 0.03, 0.02, '#dcd2ba');
    }
  };
  const F = (n: number): number => Math.round(n * k.k);
  lab(k.u(-0.58), k.v(-0.56), F(5), 0);
  lab(k.u(0.3), k.v(-0.54), F(6), 1);
  lab(k.u(-0.24), k.v(0.18), F(4), 2);
  if (k.hu > 0.6) lab(k.u(0.62), k.v(0.18), F(3), 3);
  else tank(k, k.u(0.62), k.v(0.18), Y0, 0.07, 0.16, '#d9d2c0', { roof: 'dome', legs: 0.03 });
  box(k, [k.u(-0.5), k.v(-0.62), k.u(0.2), k.v(-0.44)], Y0, k.h(0.19), '#8a6a58', '#c5bca6');
  box(k, [k.u(-0.42), k.v(-0.44), k.u(-0.3), k.v(0.06)], Y0, k.h(0.17), '#8a6a58', '#c5bca6');
  glow(k, k.u(-0.24), Y0 + 0.085, k.v(0.18) + s * 1.36, 0.05, 0.01, 0.012, '#ffe0a0');
  along(k.u(-0.9), k.u(0.9), 0.26, (u, i) => tree(k, u, k.v(0.78) + (i % 2 ? 0.03 : -0.02), 0.58));
  for (const v of [-0.1, 0.4]) tree(k, k.u(-0.86), k.v(v), 0.6);
  lamps(k, 0, -0.9, 0.9, 0.45);
}

/** Fill-and-finish plant shaped like a giant two-tone capsule, with tablet-shaped stores alongside. */
function buildCapsuleFillPlant(lot: Lot): void {
  keepColours(raiseCapsuleFillPlant)(lot);
}
function raiseCapsuleFillPlant(lot: Lot): void {
  const k = mk(lot, 5236), f = k.f;
  ground(k, '#bdb8ac');
  zone(k, k.r(-0.98, 0.42, 0.98, 0.98), '#7cab5a');
  const cv = k.v(-0.34), r = Math.min(k.v(0.42), k.u(0.42)), L = k.u(0.94) - r, yb = Y0 + 0.055, s = f.b.s;
  prism(k, stadium(0, cv, k.u(0.94), r * 0.9, 9), Y0, 0.05, '#7d8f9a', '#c9d2d6');
  const ry = r * 0.86, seg = 9, prof = (i: number): [number, number] => { const a = (i / seg) * Math.PI; return [cv + Math.cos(a) * r, yb + Math.sin(a) * ry]; };
  const half = (u0: number, u1: number, m: number, hex: string): void => {
    for (let i = 0; i < seg; i++) {
      const [va, ya] = prof(i), [vb, y2] = prof(i + 1), V = (v: number): number => cv + (v - cv) * m, Y = (y: number): number => yb + (y - yb) * m;
      f.quad(s, [u0, Y(ya), V(va)], [u1, Y(ya), V(va)], [u1, Y(y2), V(vb)], [u0, Y(y2), V(vb)], shade(k.c(hex), 0.94 + 0.08 * Math.sin((i / seg) * Math.PI)));
    }
  };
  const cap = (u: number, dir: 1 | -1, m: number, hex: string): void => {
    const R = 5, P = (i: number, j: number): V3 => { const a = (i / seg) * Math.PI, b = (j / R) * Math.PI * 0.5; return [u + dir * Math.sin(b) * r * m, yb + Math.sin(a) * Math.cos(b) * ry * m, cv + Math.cos(a) * Math.cos(b) * r * m]; };
    for (let j = 0; j < R; j++) for (let i = 0; i < seg; i++) {
      const c = k.c(hex);
      if (j === R - 1) { if (dir > 0) f.tri(s, P(i, j), P(i, R), P(i + 1, j), c); else f.tri(s, P(i, j), P(i + 1, j), P(i, R), c); }
      else if (dir > 0) f.quad(s, P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), c); else f.quad(s, P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), c);
    }
  };
  half(0.0, L, 1, '#f4f1e8'); cap(L, 1, 1, '#f4f1e8');
  half(-L, 0.05, 1.03, '#e2573f'); cap(-L, -1, 1.03, '#e2573f');
  // seam rim, window ribbon and rooflights
  for (let i = 0; i < seg; i++) { const [va, ya] = prof(i), [vb, y2] = prof(i + 1), m = 1.03, V = (v: number): number => cv + (v - cv) * m, Y = (y: number): number => yb + (y - yb) * m; f.quad(s, [0.05, Y(ya), V(va)], [0.05, ya, va], [0.05, y2, vb], [0.05, Y(y2), V(vb)], k.c('#b8402c')); }
  // the seam is a steady band of light
  if (k.on) for (let i = 0; i < seg; i++) { const [va, ya] = prof(i), [vb, y2] = prof(i + 1), m = 1.042, V = (v: number): number => cv + (v - cv) * m, Y = (y: number): number => yb + (y - yb) * m; f.quad(f.b.e, [0.028, Y(ya), V(va)], [0.054, Y(ya), V(va)], [0.054, Y(y2), V(vb)], [0.028, Y(y2), V(vb)], rgb('#fff0cc'), 2.7); f.quad(f.b.e, [0.054, Y(ya), V(va)], [0.054, ya, va], [0.054, y2, vb], [0.054, Y(y2), V(vb)], rgb('#fff0cc'), 2.7); }
  along(-L, L, 0.16, (u, i, n) => {
    const w = ((2 * L) / n) * 0.42, m = u < 0.05 ? 1.03 : 1, a0 = 0.2, a1 = 0.52, P = (a: number, uu: number): V3 => [uu, yb + Math.sin(a) * ry * m + 0.004, cv + Math.cos(a) * r * m + 0.006];
    if (Math.abs(u - 0.05) < w + 0.01) return;
    f.quad(f.b.g, P(a0, u - w), P(a0, u + w), P(a1, u + w), P(a1, u - w), dayGlassTint(k.c('#6fa3b8'), COOL_LIT, k.on, 0.15), k.on ? (i % 7 === 4 ? 0.24 : 0.36) + i * 0.004 : 0);
  });
  // glazed entrance slot under the seam
  box(k, [-0.1 * k.k, cv + r * 0.6, 0.1 * k.k, cv + r * 1.12], Y0, k.h(0.14), '#5f7f8c', '#f4f1e8');
  pane(k, 0, cv + r * 1.12, -0.085 * k.k, 0.085 * k.k, Y0 + 0.012, Y0 + k.h(0.125), 77, '#8fc0cc');
  glow(k, 0, Y0 + k.h(0.14), cv + r * 1.12 - 0.012, 0.16 * k.k, 0.012, 0.014, '#fff2d0');
  // tablet stores and buffer tanks
  const tb = (u: number, v: number, q: number, hex: string): void => { const h = q * 0.62; f.cyl(s, u, Y0, v, q * 0.9, h * 0.22, k.c(hex), 18, q); f.cyl(s, u, Y0 + h * 0.22, v, q, h * 0.56, k.c(hex), 18); f.cyl(s, u, Y0 + h * 0.78, v, q, h * 0.22, k.c(hex), 18, q * 0.86); box(k, [u - q * 0.7, v - 0.004, u + q * 0.7, v + 0.004], Y0 + h - 0.001, 0.006, '#9fb0b8'); };
  const q = Math.min(k.u(0.17), k.v(0.17));
  tb(k.u(-0.72), k.v(0.44), q, '#f0b84a');
  tb(k.u(-0.36), k.v(0.56), q * 0.8, '#6fb7b0');
  tb(k.u(0.4), k.v(0.5), q * 0.86, '#f4f1e8');
  tb(k.u(0.76), k.v(0.42), q, '#e98a9a');
  zone(k, k.r(-0.94, 0.76, 0.94, 0.94), '#83888b', 2);
  cars(k, k.u(-0.9), k.u(0.9), k.v(0.85));
  along(k.u(-0.8), k.u(0.8), 0.2, (u, i) => { if (Math.abs(u) > 0.12) tank(k, u, k.v(-0.9), Y0, Math.min(0.036, k.v(0.075)), k.h(0.15), i % 2 ? '#dfe6ea' : '#cfd9de', { roof: 'dome', metal: true }); });
  trees(k, 1, 0.075, 0.1, 0.7, 0.3, 0.42);
  lamps(k, 0, -0.95, 0.95, 0.5);
}

/** Medical isotope works: a ribbed concrete dome in an earth ring, with radial lab wings, a cluster of short vents and a green-cross sign. */
function buildIsotopeDomeLab(lot: Lot): void {
  const k = mk(lot, 5237), f = k.f;
  ground(k, '#a7a08e');
  const cu = k.u(-0.14), cv = k.v(-0.2), R0 = Math.min(k.u(0.46), k.v(0.46));
  zone(k, k.r(-0.98, -0.98, 0.98, 0.7), '#86a75c');
  // grass berm ring
  const a = regularRing(20, R0 * 1.42, R0 * 1.42, 0, cu, cv), b = regularRing(20, R0 * 1.16, R0 * 1.16, 0, cu, cv);
  prism(k, a, Y0 + 0.003, k.h(0.06), '#6a9a48', '#c9c0a8', b);
  // drum, ribs, dome
  const dh = k.h(0.2);
  f.cyl(f.b.s, cu, Y0, cv, R0, dh, k.c('#e0d3b4'), 20);
  drumWins(k, cu, cv, R0, 20, Y0 + k.h(0.085), k.h(0.1), 1, 0.62, 0.62, '#7fb0b6');
  f.cyl(f.b.s, cu, Y0 + dh, cv, R0 * 1.05, 0.024, k.c('#3f9aa0'), 20);
  f.dome(f.b.s, cu, Y0 + dh + 0.02, cv, R0 * 0.98, k.c('#f1f0ea'), 20, 5, 0.62);
  for (let i = 0; i < 10; i++) {
    const t = (i / 10) * Math.PI * 2;
    let p: V3 | null = null;
    for (let j = 0; j <= 5; j++) { const e = (j / 5) * Math.PI * 0.46, n: V3 = [cu + Math.cos(t) * Math.cos(e) * R0, Y0 + dh + 0.022 + Math.sin(e) * R0 * 0.63, cv + Math.sin(t) * Math.cos(e) * R0]; if (p) strut(k, p, n, 0.008, '#f4ead0', true); p = n; }
    f.box(f.b.s, cu + Math.cos(t) * R0 * 1.03, Y0, cv + Math.sin(t) * R0 * 1.03, 0.022, dh + 0.004, 0.022, k.c('#f4ead0'));
  }
  f.cyl(f.b.s, cu, Y0 + dh + R0 * 0.6, cv, R0 * 0.2, 0.045, k.c('#f4ead0'), 12);
  drumLamp(k, cu, cv, R0 * 0.21, Y0 + dh + R0 * 0.6 + 0.012, 0.022);
  // radial wings
  const w1 = k.r(0.34, -0.42, 0.96, 0.0), w2 = k.r(-0.36, 0.26, 0.08, 0.76);
  for (const [i, r] of [w1, w2].entries()) {
    const y = block(k, r, Y0, k.h(0.18 - i * 0.02), '#c99a5a', { floors: 2 - i, wf: 0.88, hf: 0.54, bw: 0.15, frame: '#7a5a3c', par: 0.022, trim: '#f0e4c8', top: '#b9b4a4' });
    along(i ? r[1] + 0.05 : r[0] + 0.05, i ? r[3] - 0.05 : r[2] - 0.05, 0.16, (t) => fan(k, i ? (r[0] + r[2]) / 2 : t, i ? t : (r[1] + r[3]) / 2, y, 0.026));
  }
  door(k, 0, w2[3], (w2[0] + w2[2]) / 2, 0.09, Y0, 0.085, '#3f6a72');
  // cluster of short plain vents on one plinth
  const su = k.u(0.72), sv = k.v(-0.74), vr = 0.022 * k.k;
  box(k, [su - vr * 4.4, sv - vr * 3, su + vr * 4.4, sv + vr * 3], Y0, 0.05, '#e6e2d6', '#c9c8c0');
  for (const [i, [a, b]] of ([[-2.8, -1.3], [0, -1.3], [2.8, -1.3], [-1.4, 1.3], [1.4, 1.3]] as const).entries()) {
    const h = k.h(0.2 - (i % 3) * 0.025);
    f.cyl(f.b.m, su + a * vr, Y0 + 0.05, sv + b * vr, vr, h, k.c('#cfd8da'), 10);
    f.cyl(f.b.s, su + a * vr, Y0 + 0.05 + h, sv + b * vr, vr * 1.5, vr * 0.9, k.c('#3f9aa0'), 10, vr * 0.3);
  }
  // pharmacy sign over the entrance: a green cross on a white board, a two-tone capsule beside it
  const gu = (w2[0] + w2[2]) / 2, gz = w2[3], gs = Math.min(k.h(0.15), (w2[2] - w2[0]) * 0.42), gy = Y0 + k.h(0.16) - 0.02 + gs * 0.62, gx = gu - gs * 0.42;
  box(k, [gu - gs * 1.16, gz + 0.004, gu + gs * 1.16, gz + 0.022], gy - gs * 0.62, gs * 1.24, '#f7f7f2');
  const gb = k.on ? 'e' : 's', ge = k.on ? 3.8 : 0, gc = k.on ? rgb('#1fae62') : k.c('#2a9a5a');
  fc(k, gb, 0, gz + 0.022, gx - gs * 0.16, gx + gs * 0.16, gy - gs * 0.48, gy + gs * 0.48, gc, 0.004, ge);
  for (const d of [-1, 1]) fc(k, gb, 0, gz + 0.022, gx + (d > 0 ? gs * 0.16 : -gs * 0.48), gx + (d > 0 ? gs * 0.48 : -gs * 0.16), gy - gs * 0.16, gy + gs * 0.16, gc, 0.004, ge);
  const px = gu + gs * 0.66, pr = gs * 0.17;
  f.cyl(f.b.s, px, gy - gs * 0.3, gz + 0.022, pr, gs * 0.3, k.c('#f0b84a'), 10); f.cyl(f.b.s, px, gy, gz + 0.022, pr, gs * 0.3, k.c('#e2573f'), 10);
  f.dome(f.b.s, px, gy + gs * 0.3, gz + 0.022, pr, k.c('#e2573f'), 10, 3, 1); f.cyl(f.b.s, px, gy - gs * 0.42, gz + 0.022, pr * 0.55, gs * 0.12, k.c('#f0b84a'), 10, pr);
  // shielded casks on low-loaders, delivery bay
  zone(k, k.r(0.2, 0.16, 0.96, 0.94), '#7f8486', 2);
  detail(f, () => along(k.u(0.3), k.u(0.9), 0.16, (u) => { f.box(f.b.m, u, Y0 + 0.012, k.v(0.36), 0.056, 0.01, 0.15, k.c('#3f464c')); f.hcylV(f.b.m, k.v(0.36) - 0.05, k.v(0.36) + 0.03, u, Y0 + 0.046, 0.024, k.c('#e2b23a'), 10); f.box(f.b.s, u, Y0 + 0.012, k.v(0.36) + 0.056, 0.05, 0.04, 0.03, k.c('#efe8d6')); }));
  cars(k, k.u(0.26), k.u(0.92), k.v(0.76));
  trees(k, 0, 0.09, -0.95, -0.42, 0.25, 0.5);
  trees(k, 3, 0.08, 0.3, 0.8, 0.27, 0.46);
  lamps(k, 0, -0.3, 0.9, 0.45);
}

/** Cell-therapy lab of turned, stacked floor plates with planting spilling along every terrace. */
function buildTurnedTerraceLab(lot: Lot): void {
  const k = mk(lot, 5238), f = k.f;
  ground(k, '#bcb5a2');
  const cu = k.u(-0.1), cv = k.v(-0.14), s0 = Math.min(k.u(0.6), k.v(0.6)), fl = Math.round(5 * k.k), fh = k.h(0.6) / fl;
  zone(k, k.r(-0.98, 0.72, 0.98, 0.98), '#74a352');
  const sq = (s: number, rot: number): Pt2[] => { const o: Pt2[] = []; for (let i = 0; i < 4; i++) for (const d of [0.17, -0.17]) { const a = rot + Math.PI / 4 - (i * Math.PI) / 2 + d; o.push([cu + Math.cos(a) * s * 1.36, cv + Math.sin(a) * s * 1.36]); } return o; };
  for (let j = 0; j < fl; j++) {
    const s = s0 * (1 - j * (0.42 / fl)), rot = j * 0.2, y = Y0 + j * fh, core = sq(s * 0.82, rot), slab = sq(s, rot);
    prism(k, core, y, fh - 0.018, '#a9805a');
    for (let i = 0; i < 8; i++) {
      const p = core[i], q = core[(i + 1) % 8], du = q[0] - p[0], dv = q[1] - p[1], L = Math.hypot(du, dv), nu = -dv / L, nv = du / L, sg = nu * (p[0] - cu) + nv * (p[1] - cv) > 0 ? 1 : -1, n = Math.max(1, Math.round(L / 0.12));
      for (let g = 0; g < n; g++) { const P = (t: number, yy: number): V3 => [p[0] + du * t + nu * sg * 0.004, yy, p[1] + dv * t + nv * sg * 0.004], lit = k.on && hash01(i * 5 + g, j, k.salt) < 0.75; f.quad(f.b.g, P((g + 0.06) / n, y + 0.012), P((g + 0.94) / n, y + 0.012), P((g + 0.94) / n, y + fh - 0.024), P((g + 0.06) / n, y + fh - 0.024), dayGlassTint(k.c('#8fbfc4'), COOL_LIT, k.on, 0.15), lit ? 0.14 + 0.07 * hash01(g, i + j, k.salt) : 0); }
    }
    prism(k, slab, y + fh - 0.018, 0.018, '#f3ead4', '#e2d6ba');
    // planters along the slab edge
    const inn = sq(s * 0.95, rot);
    if (j < fl - 1) detail(f, () => { for (let i = 0; i < 8; i++) {
      const p = inn[i], q = inn[(i + 1) % 8], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.12) continue;
      along(0.06, 0.94, 0.05 / L, (t, m) => { if ((m + i + j) % 5 === 0) return; f.cyl(f.b.s, p[0] + (q[0] - p[0]) * t, y + fh - 0.001, p[1] + (q[1] - p[1]) * t, 0.022, 0.022 + (m % 3) * 0.008, k.c(['#5f9a42', '#7bb04e', '#4d8a3f'][(m + j) % 3]), 5, 0.01); });
    } });
  }
  const top = Y0 + fl * fh, ts = s0 * 0.58;
  f.cyl(f.b.s, cu, top, cv, ts * 0.62, 0.03, k.c('#f3ead4'), 16);
  f.cyl(f.b.s, cu, top + 0.03, cv, ts * 0.52, 0.005, k.c('#6fa84c'), 16);
  f.tree(cu, cv, 0.5, 0.4, false, top + 0.034);
  glow(k, cu + ts * 0.7, top, cv + ts * 0.2, 0.02, 0.03, 0.02, '#ffe6b0');
  // incubator pods and freeze store in the grounds
  for (const [u, v, h] of [[0.78, -0.72, 0.17], [0.8, -0.38, 0.13], [0.8, -0.06, 0.1]] as [number, number, number][]) { const q = Math.min(k.u(0.14), 0.1); f.cyl(f.b.s, k.u(u), Y0, k.v(v), q, k.h(h) * 0.6, k.c('#f3ead4'), 14); drumWins(k, k.u(u), k.v(v), q, 14, Y0 + 0.02, k.h(h) * 0.56, 1, 0.6, 0.5, '#8fbfc4', 2); f.dome(f.b.s, k.u(u), Y0 + k.h(h) * 0.6, k.v(v), q, k.c('#d98a4a'), 14, 3, 0.6); }
  water(k, k.r(0.36, 0.36, 0.94, 0.62), '#e2d6ba');
  cars(k, k.u(-0.92), k.u(0.2), k.v(0.62));
  trees(k, 0, 0.08, -0.95, 0.95, 0.24, 0.5);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

/** Serum institute of the antitoxin era: a domed classical lab, timber stables and a paddock of working horses. */
function buildSerumInstitute(lot: Lot): void {
  const k = mk(lot, 5239), f = k.f;
  ground(k, '#a89c82');
  zone(k, k.r(-0.98, 0.12, 0.44, 0.98), '#76a550');
  const h = k.h(0.24), w = k.r(-0.94, -0.84, 0.5, -0.3), O: BO = { floors: 2, frame: '#f6ecd2', bars: 1, corn: true, trim: '#f0e2bc', plinth: '#b8a67e', wf: 0.44 };
  hip(k, w, block(k, w, Y0, h, '#dca75e', O), k.h(0.09), '#667f86');
  const cu = (w[0] + w[2]) / 2, c: R = [cu - k.u(0.24), w[1] - 0.012, cu + k.u(0.24), w[3] + 0.05], cy = block(k, c, Y0, h * 1.22, '#e4b56c', { ...O, arch: true, sides: [0, 1, 3] });
  const cr = Math.min((c[2] - c[0]) * 0.36, (c[3] - c[1]) * 0.36), cm = (c[1] + c[3]) / 2;
  f.cyl(f.b.s, cu, cy, cm, cr, k.h(0.075), k.c('#f0e2bc'), 16);
  drumWins(k, cu, cm, cr, 16, cy + 0.006, k.h(0.066), 1, 0.45, 0.7, '#7fa9b0', 2);
  f.cyl(f.b.s, cu, cy + k.h(0.075), cm, cr * 1.07, 0.012, k.c('#dca75e'), 16);
  f.dome(f.b.s, cu, cy + k.h(0.075) + 0.012, cm, cr, k.c('#5f9486'), 16, 4, 0.8);
  f.cyl(f.b.s, cu, cy + k.h(0.075) + cr * 0.78, cm, cr * 0.18, 0.04, k.c('#f0e2bc'), 8);
  cone(k, cu, cm, cy + k.h(0.075) + cr * 0.78 + 0.04, cr * 0.24, 0.035, '#5f9486', 8);
  // portico
  const pv = c[3], pd = Math.min(0.075 * k.k, k.v(0.12)), ph = h * 0.86;
  box(k, [c[0] + 0.03, pv, c[2] - 0.03, pv + pd], Y0, 0.02, '#f0e2bc');
  along(c[0] + 0.03, c[2] - 0.03, 0.075, (u) => f.cyl(f.b.s, u, Y0 + 0.02, pv + pd * 0.8, 0.0105, ph - 0.02, k.c('#f6ecd2'), 8, 0.009));
  box(k, [c[0] + 0.024, pv, c[2] - 0.024, pv + pd], Y0 + ph, 0.018, '#f0e2bc');
  f.gable(f.b.s, cu, Y0 + ph + 0.018, pv + pd / 2, c[2] - c[0] - 0.05, pd, 0.05, k.c('#667f86'), false, 0.002);
  door(k, 0, pv, cu, 0.05, Y0 + 0.02, 0.085, '#4f6a5a');
  // stables round the paddock end
  const st = k.r(0.58, -0.84, 0.94, 0.62), sy = block(k, st, Y0, k.h(0.14), '#c98a56', { floors: 1, sides: [1], bw: 0.16, wf: 0.4, hf: 0.42, frame: '#f4ecd8', plinth: '#a89a7c' });
  gable(k, st, sy, k.h(0.11), '#8f7a5f', '#e0bd86', false);
  along(st[1] + 0.03, st[3] - 0.03, 0.12, (v) => { door(k, 3, st[0], v, 0.056, Y0, 0.075, '#4f7a62', false); });
  for (const v of [0.3, 0.7]) { const q: R = [(st[0] + st[2]) / 2 - 0.03, st[1] + (st[3] - st[1]) * v - 0.03, (st[0] + st[2]) / 2 + 0.03, st[1] + (st[3] - st[1]) * v + 0.03]; box(k, q, sy + k.h(0.09), 0.055, '#e9dcc0'); hip(k, q, sy + k.h(0.09) + 0.055, 0.035, '#7f6a55', 0.01); }
  fence14(k, k.r(-0.92, 0.22, 0.4, 0.92), '#f4ecd8', 0.05);
  const horse = (u: number, v: number, hex: string, d: 1 | -1): void => {
    f.box(f.b.s, u, Y0 + 0.026, v, 0.05, 0.022, 0.017, k.c(hex));
    for (const a of [-0.018, 0.018]) for (const b of [-0.005, 0.005]) f.box(f.b.s, u + a, Y0, v + b, 0.005, 0.027, 0.005, shade(k.c(hex), 0.75));
    strut(k, [u + d * 0.021, Y0 + 0.04, v], [u + d * 0.035, Y0 + 0.064, v], 0.006, hex, true);
    f.box(f.b.s, u + d * 0.042, Y0 + 0.058, v, 0.022, 0.009, 0.009, k.c(hex));
    f.box(f.b.s, u - d * 0.027, Y0 + 0.022, v, 0.005, 0.022, 0.005, k.c('#3a2c24'));
  };
  if (!k.dead) detail(f, () => along(k.v(0.32), k.v(0.84), 0.17, (v, j) => along(k.u(-0.82), k.u(0.3), 0.22, (u, i) => { if ((i * 3 + j) % 4 === 3) return; horse(u + 0.03 * hash01(i, j, k.salt), v, ['#8a5a38', '#4f3a2c', '#c9a878', '#e6dccb'][(i + j * 2) % 4], (i + j) % 2 ? 1 : -1); })));
  tree(k, k.u(-0.72), k.v(0.1), 0.6);
  tree(k, k.u(0.76), k.v(0.82), 0.6);
  lamps(k, 0, -0.9, 0.9, 0.5);
}

export const IND_WORKS2_CATALOG: readonly ComIndVariantEntry[] = [
  // Factories
  { name: 'weirRollingMill', label: 'Weir-Side Rolling Mill', style: 'Stone Water-Powered Metal Mill', fn: buildWeirRollingMill, structures: ['factory'], minEra: 1 },
  { name: 'ringKilnBrickworks', label: 'Hoffmann Ring-Kiln Brickworks', style: 'Oval Continuous Brick Kiln', fn: buildRingKilnBrickworks, structures: ['factory'], minEra: 2 },
  { name: 'climbingKilnPottery', label: 'Climbing-Kiln Pottery', style: 'Japanese Noborigama Pottery', fn: buildClimbingKiln, structures: ['factory'], minEra: 1 },
  { name: 'clockGateScrewWorks', label: 'Clock-Gate Screw Works', style: 'Brick Quadrangle Works', fn: buildClockGateScrewWorks, structures: ['factory'], minEra: 2 },
  { name: 'castingCraneFoundry', label: 'Pouring-Yard Steel Foundry', style: 'Open Crane-Runway Foundry', fn: buildCastingCraneFoundry, structures: ['factory'], minEra: 3 },
  { name: 'timberModularWorks', label: 'Timber-Arch Modular Homes Factory', style: 'Glulam Arch Hall', fn: buildTimberModularWorks, structures: ['factory'], minEra: 5 },
  // Food plants
  { name: 'pileCannery', label: 'Cannery on Piles', style: 'Clapboard Waterfront Cannery', fn: buildPileCannery, structures: ['food_plant'], minEra: 1 },
  { name: 'clockBiscuitWorks', label: 'Clock-Tower Biscuit Factory', style: 'Banded Brick Biscuit Works', fn: buildClockBiscuitWorks, structures: ['food_plant'], minEra: 2 },
  { name: 'riverChocolateMill', label: 'River-Spanning Chocolate Mill', style: 'French Iron-Frame Mill', fn: buildRiverChocolateMill, structures: ['food_plant'], minEra: 2 },
  { name: 'beetSugarWorks', label: 'Beet Sugar Works', style: 'Domed-Silo Sugar Plant', fn: buildBeetSugarWorks, structures: ['food_plant'], minEra: 3 },
  { name: 'glasshouseCannery', label: 'Glasshouse Tomato Cannery', style: 'Farm-to-Can Greenhouse Plant', fn: buildGlasshouseCannery, structures: ['food_plant'], minEra: 4 },
  // Motor, tram and cycle works
  { name: 'wheelGableCycleWorks', label: 'Wheel-Window Bicycle Works', style: 'Brick Cycle Works & Test Track', fn: buildWheelGableCycleWorks, structures: ['auto_plant'], minEra: 2 },
  { name: 'traverserTramWorks', label: 'Tramcar Works & Traverser', style: 'Triple-Gabled Tram Works', fn: buildTraverserTramWorks, structures: ['auto_plant'], minEra: 2 },
  { name: 'decoTyreWorks', label: 'Giant-Tyre Deco Works', style: 'Streamline Tyre Factory', fn: buildDecoTyreWorks, structures: ['auto_plant'], minEra: 3 },
  { name: 'fireEngineBodyWorks', label: 'Bus & Fire-Engine Body Works', style: 'Parabolic Hangar Row', fn: buildFireEngineBodyWorks, structures: ['auto_plant'], minEra: 3 },
  { name: 'glassCarTowerWorks', label: 'Ring Plant with Glass Car Towers', style: 'Circular Assembly Campus', fn: buildGlassCarTowerWorks, structures: ['auto_plant'], minEra: 4 },
  // Breweries
  { name: 'oastHopBrewery', label: 'Oast-House Hop Brewery', style: 'Kentish Oast Houses', fn: buildOastBrewery, structures: ['brewery'], minEra: 1 },
  { name: 'gravityTowerBrewery', label: 'Gravity Tower Brewery', style: 'Stepped Victorian Tower Brewery', fn: buildGravityTowerBrewery, structures: ['brewery'], minEra: 2 },
  { name: 'sakeKuraBrewery', label: 'Sake Brewery & Cedar Vats', style: 'Japanese Sakagura Storehouses', fn: buildSakeKura, structures: ['brewery'], minEra: 1 },
  { name: 'orchardCiderHouse', label: 'Orchard Cider House', style: 'Norman Half-Timbered Cidery', fn: buildOrchardCiderHouse, structures: ['brewery'], minEra: 1 },
  { name: 'showcaseBrewhouse', label: 'Showcase Copper Brewhouse', style: 'Art Deco Brewery', fn: buildShowcaseBrewhouse, structures: ['brewery'], minEra: 3 },
  { name: 'gateLagerBrewery', label: 'Twin-Gate Lager Brewery', style: 'Bohemian Lager Brewery', fn: buildGateLagerBrewery, structures: ['brewery'], minEra: 2 },
  { name: 'railwayArchBrewery', label: 'Railway-Arch Microbrewery', style: 'Viaduct Taproom & Beer Garden', fn: buildRailwayArchBrewery, structures: ['brewery'], minEra: 4 },
  { name: 'butterflyEcoBrewery', label: 'Butterfly-Roof Eco Brewery', style: 'Planted Timber Brewhouse', fn: buildButterflyEcoBrewery, structures: ['brewery'], minEra: 5 },
  // Textile mills
  { name: 'bellSpinningMill', label: 'Bell-Cupola Spinning Mill', style: 'Early Water-Powered Cotton Mill', fn: buildBellSpinningMill, structures: ['textile_plant'], minEra: 2 },
  { name: 'turretLaceMill', label: 'Turreted Lace Mill', style: 'Brick Lace Works', fn: buildTurretLaceMill, structures: ['textile_plant'], minEra: 2 },
  { name: 'colouredVatDyeCourt', label: 'Coloured-Vat Dye Court', style: 'Courtyard Dye House', fn: buildColouredVatDyeCourt, structures: ['textile_plant'], minEra: 2 },
  { name: 'silkFilature', label: 'Timber-Framed Silk Filature', style: 'Meiji Brick-and-Timber Silk Mill', fn: buildSilkFilature, structures: ['textile_plant'], minEra: 2 },
  { name: 'venetianCarpetWorks', label: 'Polychrome Carpet Works', style: 'Venetian Gothic Factory', fn: buildVenetianCarpetWorks, structures: ['textile_plant'], minEra: 2 },
  { name: 'shellRoofKnitworks', label: 'Shell-Roof Knitwear Factory', style: 'Thin-Shell Concrete Works', fn: buildShellRoofKnitworks, structures: ['textile_plant'], minEra: 3 },
  { name: 'angularHatWorks', label: 'Hat Factory with Folded Hood', style: 'Expressionist Hat Works', fn: buildAngularHatWorks, structures: ['textile_plant'], minEra: 3 },
  { name: 'wovenFacadeLab', label: 'Woven-Ribbon Fabric Lab', style: 'Digital Knitting Studio', fn: buildWovenFacadeLab, structures: ['textile_plant'], minEra: 5 },
  // Medicine plants
  { name: 'streamlineMedicineWorks', label: 'Streamline Medicine Works', style: 'Moderne Pharmacy Plant', fn: buildStreamlineMedicineWorks, structures: ['pharma_lab'], minEra: 3 },
  { name: 'mushroomSlabWorks', label: 'All-Glass Medicine Works', style: 'Mushroom-Column Concrete Works', fn: buildMushroomSlabWorks, structures: ['pharma_lab'], minEra: 3 },
  { name: 'serumInstitute', label: 'Serum Institute & Paddock', style: 'Classical Antitoxin Institute', fn: buildSerumInstitute, structures: ['pharma_lab'], minEra: 3 },
  { name: 'airTowerLabs', label: 'Brick Air-Tower Laboratories', style: 'Servant-Tower Research Labs', fn: buildAirTowerLabs, structures: ['pharma_lab'], minEra: 3 },
  { name: 'herbPyramidWorks', label: 'Glass-Pyramid Herbal Medicine Works', style: 'Medicinal-Plant Greenhouses', fn: buildHerbPyramidWorks, structures: ['pharma_lab'], minEra: 4 },
  { name: 'isotopeDomeLab', label: 'Medical Isotope Dome', style: 'Ribbed Concrete Dome Lab', fn: buildIsotopeDomeLab, structures: ['pharma_lab'], minEra: 4 },
  { name: 'capsuleFillPlant', label: 'Giant Capsule Fill Plant', style: 'Two-Tone Capsule Hall', fn: buildCapsuleFillPlant, structures: ['pharma_lab'], minEra: 5 },
  { name: 'turnedTerraceLab', label: 'Turning-Terrace Cell Therapy Lab', style: 'Planted Stacked-Plate Lab', fn: buildTurnedTerraceLab, structures: ['pharma_lab'], minEra: 5 },
];
