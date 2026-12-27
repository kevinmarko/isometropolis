/**
 * 35 logistics & light-industry buildings (salt band 3700-3749). Registered via IND_LOGISTICS_CATALOG at the
 * bottom of this file: Age I storehouses, granaries and craft shops, Age II depots, goods sheds and mills,
 * Age III automated hubs, microfactories and charging depots. Docks and shopfronts face +v.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  FLOOR_H,
  bench,
  cargoCrates,
  chimneyStack,
  container,
  detail,
  fence,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  weatherCol,
  windowsAround,
  barrelRibU,
  car,
  waterTank,
  type Lot,
  type WinOpts,
} from '../kit.ts';
import { bed, crateStack, doorTrim, drums, hangSign, rail, roofBits, sacks, wallKit, winTrim } from './civicTrim.ts';
import { archFace } from '../heroKit.ts';
import { lorry, propBollards, propCart, propForklift, propPallet } from '../industrial.ts';
import { dayGlassTint, COOL_LIT, WARM_LIT } from '../world/shared.ts';
import { paint, roofBox, signBoard } from '../civicKit.ts';
import type { ComIndVariantEntry } from '../commercialIndustrialVariants.ts';

/** Ground slab top; every building starts here. */
const Y0 = 0.008;
const STEEL = rgb('#8a939c');
const STEEL_DK = rgb('#5a636c');
const SAFETY = rgb('#e8b83a');
const AMBER = rgb('#ffb85a');

interface K {
  lot: Lot;
  f: Lot['f'];
  hu: number;
  hv: number;
  dead: boolean;
  lit: number;
  on: boolean;
  seed: number;
  wc: (c: RGB) => RGB;
  /** Blocks that already have their rain pipes. */
  kitted: Set<string>;
}

function mk(lot: Lot, prime: number): K {
  const dead = lot.abandoned || lot.damaged || lot.scorched;
  const lit = dead ? 0 : lot.lit;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    dead,
    lit,
    on: lit > 0,
    seed: lot.tx * prime + lot.ty * 41,
    wc: (c: RGB) => weatherCol(lot, c),
    kitted: new Set(),
  };
}

/** Coloured weathered paint from a hex string. */
function C(k: K, hex: string): RGB {
  return k.wc(rgb(hex));
}

/** Whole-lot ground slab (top at Y0). */
function ground(k: K, col: RGB): void {
  pad(k.f, -k.hu + 0.02, -k.hv + 0.02, k.hu - 0.02, k.hv - 0.02, col, 0, Y0);
}

/** Window rows around a rect on the given sides. Industrial / office schedule when `office`. */
function wins(k: K, r: [number, number, number, number], sides: number[], rows: number[], o: WinOpts = {}): void {
  const stone = C(k, '#dbd3bf');
  windowsAround(k.f, r[0], r[1], r[2], r[3], rows, k.seed, { lit: k.lit, sill: stone, lintel: stone, mullion: stone, ...o }, sides);
  const key = r.join();
  if (Math.min(...rows) < 0.12 && !k.kitted.has(key)) {
    k.kitted.add(key);
    wallKit(k.f, r[0], r[1], r[2], r[3], Y0, Math.max(...rows) + 0.09, { pipe: C(k, '#6d7379'), trim: stone, door: C(k, '#5c4c3c'), hu: k.hu, hv: k.hv });
  }
}

/** One window pane on a vertical face: glass batch, lit only when powered. */
function pane(k: K, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, office = false, off = 0.004): void {
  const on = k.on;
  const day = dayGlassTint(rgb('#4f6272'), office ? COOL_LIT : WARM_LIT, on, 0.15);
  k.f.face(k.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, k.wc(day), on ? (office ? 0.17 : 0.55) : 0, off);
  winTrim(k.f, cu, cv, nu, nv, t0, t1, y0, y1, off, C(k, '#dbd3bf'), { ext: 0.005 });
}

/**
 * Steady glowing accent that goes fully dark (plain solid) when unpowered. Small beacons and thin plates are enlarged
 * (1.6x on every dimension of 0.05 or less, never the thin axis of a plate) so they still read from the night view;
 * long strips keep their length.
 */
function glow(k: K, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, e = 2.9): void {
  const mn = Math.min(su, sy, sv);
  const big = (d: number): number => (d <= 0.05 && d > mn * 1.01 ? d * 1.6 : d);
  if (mn <= 0.02) {
    const cube = Math.max(su, sy, sv) <= 0.03;
    su = cube || su > mn ? big(su) : su;
    sy = cube || sy > mn ? big(sy) : sy;
    sv = cube || sv > mn ? big(sv) : sv;
    if (cube) {
      su = Math.max(su, mn * 1.6);
      sy = Math.max(sy, mn * 1.6);
      sv = Math.max(sv, mn * 1.6);
    }
  }
  if (k.on) k.f.box(k.f.b.e, u, y, v, su, sy, sv, col, { e });
  else k.f.box(k.f.b.s, u, y, v, su, sy, sv, shade(col, 0.55));
}

/** Warm light spilling from an open door or lit bay: a steady accent pane on a vertical face, dark when unpowered. */
function litDoor(k: K, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, e = 2.6, off = 0.012): void {
  if (!k.on) return;
  k.f.face(k.f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, rgb('#ffc979'), e, off);
}

/** Row of roller / dock doors on the +v wall plane `v`, with safety dock bumpers and corner bollards. */
function docks(k: K, v: number, u0: number, u1: number, n: number, y0: number, y1: number, col: RGB, trim: RGB): void {
  const f = k.f;
  const cell = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell + cell * 0.14;
    const b = u0 + (i + 1) * cell - cell * 0.14;
    f.face(f.b.s, 0, v, 0, 1, a, b, y0, y1, col, 0, 0.004);
    f.face(f.b.s, 0, v, 0, 1, a - 0.006, b + 0.006, y1, y1 + 0.01, trim, 0, 0.005);
    detail(f, () => {
      for (const t of [0.14, 0.28, 0.42]) f.face(f.b.s, 0, v, 0, 1, a + 0.003, b - 0.003, y0 + (y1 - y0) * t, y0 + (y1 - y0) * t + 0.004, shade(col, 0.7), 0, 0.0065);
      for (const [p, q] of [[a - 0.007, a], [b, b + 0.007]]) f.face(f.b.s, 0, v, 0, 1, p, q, y0, y1, trim, 0, 0.0065);
    });
    litDoor(k, 0, v, 0, 1, a + (b - a) * 0.12, b - (b - a) * 0.12, y0 + (y1 - y0) * 0.5, y1 - (y1 - y0) * 0.08, 2.5, 0.009);
  }
  dockBumpers(k, v, u0, u1, n, y0);
}

/** Rubber & hazard-yellow dock bumpers proud of +v wall plus safety bollards at dock ends (near-only). */
function dockBumpers(k: K, vWall: number, u0: number, u1: number, n: number, y0: number): void {
  const f = k.f;
  const cell = (u1 - u0) / n;
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const a = u0 + i * cell + cell * 0.14;
      const b = u0 + (i + 1) * cell - cell * 0.14;
      for (const bu of [a - 0.008, b + 0.008]) {
        f.box(f.b.s, bu, y0 - 0.004, vWall + 0.008, 0.009, 0.022, 0.01, rgb('#2c3036'), { top: SAFETY });
      }
    }
    if (vWall + 0.036 < k.hv - 0.03) {
      propBollards(f, [[u0 - 0.014, vWall + 0.032], [u1 + 0.014, vWall + 0.032]], Y0, STEEL_DK);
    }
  });
}

/** Projecting loading-dock canopy on +v wall with diagonal tie-rods and under-canopy bay lights (e = 2.75 when powered). */
function dockCanopy(k: K, u0: number, u1: number, vWall: number, depth: number, y: number, roofCol: RGB, trimCol: RGB): void {
  const f = k.f;
  const d = Math.min(depth, Math.max(0.03, k.hv - 0.035 - vWall));
  if (d < 0.025 || u1 - u0 < 0.08) return;
  f.rbox(f.b.s, u0, vWall + 0.003, u1, vWall + d, y, 0.009, trimCol, { top: roofCol });
  detail(f, () => {
    const nTies = Math.max(2, Math.min(5, Math.round((u1 - u0) / 0.25) + 1));
    for (let i = 0; i < nTies; i++) {
      const tu = nTies === 1 ? (u0 + u1) / 2 : u0 + 0.03 + (i / (nTies - 1)) * (u1 - u0 - 0.06);
      f.box(f.b.m, tu, y + 0.018, vWall + d * 0.56, 0.005, 0.026, d * 0.58, STEEL_DK);
    }
    const nLts = Math.max(1, Math.min(4, Math.round((u1 - u0) / 0.3)));
    for (let i = 0; i < nLts; i++) {
      const lu = u0 + ((i + 0.5) / nLts) * (u1 - u0);
      if (k.on) f.box(f.b.e, lu, y - 0.004, vWall + d * 0.55, 0.024, 0.004, 0.014, AMBER, { e: 2.75 });
      else f.box(f.b.s, lu, y - 0.004, vWall + d * 0.55, 0.024, 0.004, 0.014, rgb('#6a727a'));
    }
  });
}

/** Rooftop or yard cyclone dust collector with conical hopper, support frame & intake duct. */
function cycloneCollector(k: K, u: number, v: number, baseY: number, col: RGB, ductU: number, ductV: number, ductY: number): void {
  const f = k.f;
  f.cyl(f.b.s, u, baseY + 0.032, v, 0.028, 0.056, col, 10, 0.042, shade(col, 1.08));
  f.cyl(f.b.s, u, baseY + 0.088, v, 0.042, 0.05, shade(col, 0.96), 10, 0.042, shade(col, 1.1));
  f.cyl(f.b.m, u, baseY + 0.138, v, 0.016, 0.036, STEEL_DK, 8, 0.02, STEEL);
  detail(f, () => {
    for (const [du, dv] of [[-0.032, -0.032], [0.032, -0.032], [-0.032, 0.032], [0.032, 0.032]] as [number, number][]) {
      f.box(f.b.m, u + du, baseY, v + dv, 0.007, 0.088, 0.007, STEEL_DK);
    }
    const minU = Math.min(u, ductU), maxU = Math.max(u, ductU);
    const minV = Math.min(v, ductV), maxV = Math.max(v, ductV);
    if (maxU - minU > maxV - minV && maxU - minU > 0.02) {
      f.rbox(f.b.m, minU, v - 0.012, maxU, v + 0.012, ductY, 0.022, STEEL);
    } else if (maxV - minV > 0.02) {
      f.rbox(f.b.m, u - 0.012, minV, u + 0.012, maxV, ductY, 0.022, STEEL);
    }
  });
}

/** Sawtooth skylight monitors mounted on a flat roof (glazed north-facing strip in glass batch). */
function sawtoothSkylight(k: K, u0: number, u1: number, v0: number, v1: number, y: number, n: number, rise: number, roofCol: RGB, glassHex = '#6f9ab4'): void {
  const f = k.f;
  const s = f.b.s;
  const step = (v1 - v0) / n;
  const gl = dayGlassTint(rgb(glassHex), COOL_LIT, k.on, 0.15);
  for (let i = 0; i < n; i++) {
    const va = v0 + i * step + 0.004;
    const vb = v0 + (i + 1) * step - 0.004;
    if (vb - va < 0.04) continue;
    f.quad(s, [u1, y, va], [u0, y, va], [u0, y + rise, vb], [u1, y + rise, vb], shade(roofCol, i % 2 ? 0.96 : 1.03));
    f.face(f.b.g, (u0 + u1) / 2, vb, 0, 1, -(u1 - u0) / 2 + 0.006, (u1 - u0) / 2 - 0.006, y + 0.003, y + rise - 0.003, gl, k.on ? 0.18 : 0, 0.002);
    f.tri(s, [u1, y, va], [u1, y + rise, vb], [u1, y, vb], shade(roofCol, 0.8));
    f.tri(s, [u0, y, va], [u0, y, vb], [u0, y + rise, vb], shade(roofCol, 0.8));
  }
}

/** Overhead dual-pipe rack bridge spanning between (u0,v0) and (u1,v1) above yard lanes. */
function pipeBridge(k: K, u0: number, v0: number, u1: number, v1: number, baseY: number, h: number, col1: RGB, col2: RGB): void {
  const f = k.f;
  const alongU = Math.abs(u1 - u0) >= Math.abs(v1 - v0);
  if (alongU) {
    const a = Math.min(u0, u1), b = Math.max(u0, u1), vm = (v0 + v1) / 2;
    for (const pu of [a + 0.015, b - 0.015]) {
      for (const dv of [-0.022, 0.022]) f.box(f.b.m, pu, baseY, vm + dv, 0.009, h, 0.009, STEEL_DK);
      f.rbox(f.b.m, pu - 0.006, vm - 0.028, pu + 0.006, vm + 0.028, baseY + h - 0.008, 0.008, STEEL_DK);
    }
    f.hcylU(f.b.m, a, b, vm - 0.012, baseY + h + 0.008, 0.01, col1, 8, true);
    f.hcylU(f.b.m, a, b, vm + 0.012, baseY + h + 0.008, 0.01, col2, 8, true);
    detail(f, () => {
      f.rbox(f.b.m, a, vm - 0.024, b, vm + 0.024, baseY + h - 0.006, 0.005, STEEL);
    });
  } else {
    const a = Math.min(v0, v1), b = Math.max(v0, v1), um = (u0 + u1) / 2;
    for (const pv of [a + 0.015, b - 0.015]) {
      for (const du of [-0.022, 0.022]) f.box(f.b.m, um + du, baseY, pv, 0.009, h, 0.009, STEEL_DK);
      f.rbox(f.b.m, um - 0.028, pv - 0.006, um + 0.028, pv + 0.006, baseY + h - 0.008, 0.008, STEEL_DK);
    }
    f.rbox(f.b.m, um - 0.019, a, um - 0.005, b, baseY + h, 0.014, col1);
    f.rbox(f.b.m, um + 0.005, a, um + 0.019, b, baseY + h, 0.014, col2);
    detail(f, () => {
      f.rbox(f.b.m, um - 0.024, a, um + 0.024, b, baseY + h - 0.006, 0.005, STEEL);
    });
  }
}

/** Warm yard floodlight lamp post (e = 2.75 ONLY when powered & unboarded; mast outside detail for Far LOD). */
function yardFlood(k: K, u: number, v: number, h = 0.2): void {
  const f = k.f;
  const cu = Math.max(-k.hu + 0.04, Math.min(k.hu - 0.04, u));
  const cv = Math.max(-k.hv + 0.04, Math.min(k.hv - 0.04, v));
  f.cyl(f.b.m, cu, Y0, cv, 0.007, h, STEEL_DK, 6, 0.005, STEEL);
  f.box(f.b.s, cu, Y0 + h, cv, 0.034, 0.012, 0.022, STEEL_DK);
  if (k.dead) return;
  detail(f, () => {
    if (k.on) f.box(f.b.e, cu, Y0 + h - 0.006, cv, 0.028, 0.008, 0.018, rgb('#fef08a'), { e: 2.75 });
    else f.box(f.b.s, cu, Y0 + h - 0.006, cv, 0.028, 0.008, 0.018, rgb('#8b9096'));
  });
}

/** A near-only lamp pair at the front corners of the yard. */
function lamps(k: K, v: number): void {
  if (k.dead) return;
  lampPost(k.f, -k.hu * 0.82, v, Y0, 0.095, k.on);
  lampPost(k.f, k.hu * 0.82, v, Y0, 0.095, k.on);
}

/** Pale floor-high painted yard line (near only). */
function yardLine(k: K, u0: number, u1: number, v: number, col: RGB): void {
  paint(k.f, u0, v, u1, v + 0.012, Y0 + 0.003, col);
}

/** Stack of `rows` x `cols` containers with varied colours, long axis along u. */
function boxes(k: K, u: number, v: number, cols: number, rows: number, alongU: boolean, salt: number): void {
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const col = k.wc(P_CONT[Math.floor(k.lot.r(salt + r * 3 + c) * P_CONT.length) % P_CONT.length]);
      const du = alongU ? 0 : (c - (cols - 1) / 2) * 0.078;
      const dv = alongU ? (c - (cols - 1) / 2) * 0.078 : 0;
      container(k.f, u + du, Y0 + r * 0.07, v + dv, alongU, col);
    }
  }
}
const P_CONT: RGB[] = ['#b8442f', '#2f5f9c', '#d0822f', '#3d8a52', '#e0ddd5', '#2f8a8a', '#8c3a5a', '#c9b23a'].map((h) => rgb(h));

/** Log pile along v: `n` logs in the bottom row and `n-1` above (horizontal cylinders). */
function logPile(k: K, u: number, v: number, len: number, n: number, col: RGB): void {
  const r = 0.016;
  for (let row = 0; row < 3 && n - row > 0; row++) {
    for (let i = 0; i < n - row; i++) {
      const du = (i - (n - row - 1) / 2) * r * 2.1;
      k.f.hcylV(k.f.b.s, v - len / 2, v + len / 2, u + du, Y0 + r + row * r * 1.8, r, shade(col, 0.92 + 0.08 * ((i + row) % 3)), 6, true);
    }
  }
}

/* ========================================================================================== */
/* AGE I                                                                                       */
/* ========================================================================================== */

/** 1. Hanseatic storehouse (cf. the stepped-gable brick Speicher of Lubeck and Bergen's Bryggen): crow-stepped gable, hoist beam. */
function buildHanseaticStorehouse(lot: Lot): void {
  const k = mk(lot, 3701);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8d877a'));
  const u0 = -hu * 0.5, u1 = hu * 0.5, v0 = -hv * 0.86, v1 = hv * 0.42;
  const brick = C(k, '#a04c38'), tile = C(k, '#a8503a'), stone = C(k, '#d6cab0'), oak = C(k, '#6a4a30');
  const h = FLOOR_H * 3.2;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: tile });
  for (let i = 1; i <= 2; i++) f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FLOOR_H * i - 0.006, 0.012, stone);
  wins(k, [u0, v0, u1, v1], [1, 2, 3], [Y0 + FLOOR_H * 0.9, Y0 + FLOOR_H * 1.9, Y0 + FLOOR_H * 2.5], { winH: 0.04 });
  const top = Y0 + h;
  const rh = (u1 - u0) * 0.62;
  pitchedRoof(f, u0, v0, u1, v1, top, rh, tile, { kind: 'gable', ridgeU: false, overhang: 0.006, trim: stone, gableWall: brick });
  // crow steps in front of the gable end
  const N = 4, sh = rh / N, hw = (u1 - u0) / 2;
  for (let i = 0; i < N; i++) {
    const w = hw * (1 - (i + 0.5) / N) + 0.012;
    f.rbox(f.b.s, -w, v1 - 0.02, w, v1 + 0.01, top + i * sh, sh, brick, { top: stone });
  }
  // front: hoist hatches, a ground door and two small windows
  for (let i = 0; i < 3; i++) f.face(f.b.s, 0, v1, 0, 1, -0.04, 0.04, Y0 + FLOOR_H * (0.18 + i * 1.0), Y0 + FLOOR_H * (0.18 + i * 1.0) + 0.075, oak, 0, 0.005);
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) pane(k, s * hu * 0.3, v1, 0, 1, -0.022, 0.022, Y0 + FLOOR_H * (0.5 + i * 1.0), Y0 + FLOOR_H * (0.5 + i * 1.0) + 0.04);
  // hoist beam, rope and load
  const by = top + rh * 0.5;
  f.rbox(f.b.m, -0.007, v1 + 0.012, 0.007, v1 + 0.15, by, 0.014, oak);
  f.box(f.b.m, 0, by - 0.1, v1 + 0.14, 0.003, 0.1, 0.003, STEEL_DK);
  f.box(f.b.s, 0, by - 0.135, v1 + 0.14, 0.04, 0.036, 0.04, C(k, '#a8844f'), { top: C(k, '#bf9a62') });
  glow(k, 0, by - 0.012, v1 + 0.15, 0.014, 0.014, 0.014, AMBER);
  detail(f, () => {
    cargoCrates(f, -hu * 0.6, hv * 0.7, Y0, k.seed, { scale: 1.1 });
    propCart(f, hu * 0.58, hv * 0.74, Y0, oak, C(k, '#cdb98e'));
    lamps(k, hv * 0.9);
  });
  // merchant's mark, side windows with shutters, casks and sacks waiting for the hoist
  detail(f, () => {
    for (const s of [-1, 1]) for (const dv of [0.24, 0.6]) pane(k, s * hu * 0.5, v0 + (v1 - v0) * dv, s, 0, -0.016, 0.016, Y0 + FLOOR_H * 1.35, Y0 + FLOOR_H * 1.35 + 0.042);
    doorTrim(f, 0, v1, 0, 1, 0.04, Y0 + FLOOR_H * 0.18, Y0 + FLOOR_H * 0.18 + 0.075, 0.005, { trim: stone, leaf: oak, step: false });
    hangSign(f, -hu * 0.42, Y0 + FLOOR_H * 1.25, v1, 0, 1, C(k, '#2f5a4a'), STEEL_DK);
    drums(f, hu * 0.62, Y0, -hv * 0.5, 4, oak, false);
    drums(f, -hu * 0.7, Y0, -hv * 0.3, 3, shade(oak, 1.2), false);
    sacks(f, -hu * 0.78, Y0, hv * 0.24, 4, C(k, '#cdb98e'));
    crateStack(f, hu * 0.6, Y0, hv * 0.2, 3, C(k, '#a8844f'));
  });
}

/** 2. Cruck-framed tithe barn (cf. Great Coxwell and Bradford-on-Avon tithe barns): tall timber walls on a stone plinth under a deep thatched hip, central cart porch. */
function buildTitheBarn(lot: Lot): void {
  const k = mk(lot, 3702);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8c8a6a'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.5, v1 = hv * 0.26;
  const stone = C(k, '#cbbfa4'), oak = C(k, '#b08a58'), thatch = C(k, '#8c7040');
  const h = 0.165;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.045, stone);
  f.rbox(f.b.s, u0 + 0.003, v0 + 0.003, u1 - 0.003, v1 - 0.003, Y0 + 0.045, h - 0.045, oak, { top: thatch });
  for (let i = 0; i <= 8; i++) {
    if (i === 4) continue;
    const u = u0 + 0.012 + (i / 8) * (u1 - u0 - 0.024);
    f.face(f.b.s, 0, v1 - 0.003, 0, 1, u - 0.005, u + 0.005, Y0 + 0.045, Y0 + h, shade(oak, 0.55), 0, 0.0035);
  }
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.42, thatch, { kind: 'hip', overhang: 0.016, trim: shade(thatch, 0.8), ridgeCap: true });
  // projecting cart porch with its own gable
  const pw = Math.max(0.1, hu * 0.2);
  f.rbox(f.b.s, -pw, v1 - 0.04, pw, v1 + 0.15, Y0, h - 0.008, oak, { top: thatch });
  pitchedRoof(f, -pw, v1 - 0.12, pw, v1 + 0.15, Y0 + h - 0.008, pw * 0.95, thatch, { kind: 'gable', ridgeU: false, overhang: 0.01, trim: shade(thatch, 0.8), gableWall: oak });
  f.face(f.b.s, 0, v1 + 0.15, 0, 1, -pw * 0.64, pw * 0.64, Y0 + 0.004, Y0 + h * 0.84, shade(oak, 0.45), 0, 0.005);
  litDoor(k, 0, v1 + 0.15, 0, 1, -pw * 0.4, pw * 0.4, Y0 + 0.03, Y0 + h * 0.62, 2.5, 0.0095);
  glow(k, -pw * 0.5, Y0 + h * 0.86, v1 + 0.158, 0.02, 0.016, 0.012, AMBER);
  glow(k, pw * 0.5, Y0 + h * 0.86, v1 + 0.158, 0.02, 0.016, 0.012, AMBER);
  pane(k, u1 * 0.56, v1, 0, 1, -0.012, 0.012, Y0 + 0.08, Y0 + 0.13);
  pane(k, u0 * 0.56, v1, 0, 1, -0.012, 0.012, Y0 + 0.08, Y0 + 0.13);
  detail(f, () => {
    cargoCrates(f, hu * 0.58, hv * 0.62, Y0, k.seed, { scale: 1.2 });
    for (let i = 0; i < 2; i++) f.cyl(f.b.s, -hu * 0.62 + i * 0.07, Y0, hv * 0.66, 0.026, 0.05, C(k, '#c4a45a'), 8, 0.004);
    propCart(f, -hu * 0.18, hv * 0.72, Y0, oak, C(k, '#d9c58e'));
  });
  // ventilation slits and lancets in the end walls, sheaves, sacks and a hurdle fence
  detail(f, () => {
    for (const s of [-1, 1]) {
      for (const dv of [0.3, 0.7]) f.face(f.b.s, s < 0 ? u0 + 0.003 : u1 - 0.003, v0 + (v1 - v0) * dv, s, 0, -0.0045, 0.0045, Y0 + 0.07, Y0 + 0.13, shade(oak, 0.42), 0, 0.0045);
      detail(f, () => f.face(f.b.s, s < 0 ? u0 + 0.003 : u1 - 0.003, (v0 + v1) / 2, s, 0, -0.026, 0.026, Y0 + 0.046, Y0 + 0.11, shade(oak, 0.62), 0, 0.0035));
    }
    doorTrim(f, 0, v1 + 0.15, 0, 1, pw * 0.64, Y0 + 0.004, Y0 + h * 0.84, 0.005, { trim: stone, step: false });
    sacks(f, hu * 0.28, Y0, hv * 0.52, 5, C(k, '#d8c9a0'));
    rail(f, -hu * 0.9, -hu * 0.44, Y0, hv * 0.86, oak);
    rail(f, hu * 0.36, hu * 0.9, Y0, hv * 0.86, oak);
    drums(f, -hu * 0.86, Y0, hv * 0.4, 3, shade(oak, 0.9));
  });
}

/** 3. Stone granary on staddle stones (cf. the National Trust granaries on mushroom-shaped staddles, rat-proof). */
function buildStaddleGranary(lot: Lot): void {
  const k = mk(lot, 3703);
  const { f, hu, hv } = k;
  ground(k, C(k, '#7f9a5c'));
  const u0 = -hu * 0.36, u1 = hu * 0.36, v0 = -hv * 0.4, v1 = hv * 0.26;
  const stone = C(k, '#dccfb2'), slate = C(k, '#66717f'), oak = C(k, '#7a5a3a');
  const baseY = Y0 + 0.056;
  const nu = 3, nv = 3;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = u0 + 0.03 + (i / (nu - 1)) * (u1 - u0 - 0.06), v = v0 + 0.03 + (j / (nv - 1)) * (v1 - v0 - 0.06);
    f.cyl(f.b.s, u, Y0, v, 0.013, 0.036, stone, 6, 0.01);
    f.cyl(f.b.s, u, Y0 + 0.036, v, 0.03, 0.02, shade(stone, 1.06), 8, 0.026);
  }
  const h = 0.13;
  f.rbox(f.b.s, u0, v0, u1, v1, baseY, h, stone, { top: slate });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, baseY - 0.004, 0.01, oak);
  pitchedRoof(f, u0, v0, u1, v1, baseY + h, (u1 - u0) * 0.6, slate, { kind: 'gable', ridgeU: false, overhang: 0.014, trim: shade(stone, 0.9), gableWall: stone });
  f.face(f.b.s, 0, v1, 0, 1, -0.024, 0.024, baseY + 0.01, baseY + 0.1, oak, 0, 0.005);
  pane(k, u1 * 0.66, v1, 0, 1, -0.008, 0.008, baseY + 0.06, baseY + 0.098);
  litDoor(k, 0, v1, 0, 1, -0.017, 0.017, baseY + 0.025, baseY + 0.09, 2.5, 0.0095);
  for (let i = 0; i < 4; i++) f.rbox(f.b.s, -0.036 - i * 0.0, v1 + 0.004 + (3 - i) * 0.014, 0.036, v1 + 0.004 + (4 - i) * 0.014, baseY - 0.056 + i * 0.014, 0.014, shade(stone, 0.95));
  glow(k, 0, baseY + 0.108, v1 + 0.006, 0.02, 0.012, 0.008, AMBER);
  f.box(f.b.s, u1 + 0.07, Y0, v1 + 0.02, 0.01, 0.1, 0.01, oak);
  glow(k, u1 + 0.07, Y0 + 0.1, v1 + 0.02, 0.022, 0.026, 0.022, AMBER);
  detail(f, () => {
    f.cyl(f.b.s, hu * 0.56, Y0, hv * 0.3, 0.07, 0.1, C(k, '#c9a95a'), 9, 0.006);
    f.cyl(f.b.s, hu * 0.56, Y0, -hv * 0.3, 0.05, 0.07, C(k, '#bf9f52'), 9, 0.005);
    fence(f, -hu * 0.78, -hv * 0.7, hu * 0.78, hv * 0.76, 0.022, oak, 0.3, Y0);
  });
  // corn stooks, sacks by the steps, side windows and a weathercock
  detail(f, () => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) f.cyl(f.b.s, -hu * 0.64 + j * 0.06, Y0, hv * 0.06 + i * 0.07, 0.022, 0.056, C(k, (i + j) % 2 ? '#d0ad54' : '#bf9a44'), 7, 0.005);
    for (const s2 of [-1, 1]) for (const dv of [0.3, 0.7]) pane(k, s2 < 0 ? u0 : u1, v0 + (v1 - v0) * dv, s2, 0, -0.012, 0.012, baseY + 0.05, baseY + 0.09);
    sacks(f, hu * 0.2, Y0, v1 + 0.085, 4, C(k, '#e6dcc2'));
    drums(f, -hu * 0.62, Y0, -hv * 0.46, 3, oak, true);
    f.cyl(f.b.m, 0, baseY + h + (u1 - u0) * 0.6, (v0 + v1) / 2, 0.0035, 0.05, STEEL_DK, 4);
    f.box(f.b.m, 0.012, baseY + h + (u1 - u0) * 0.6 + 0.036, (v0 + v1) / 2, 0.036, 0.012, 0.004, STEEL_DK);
  });
}

/** 4. Weatherboarded mill-pond granary: white clapboard block, lucam hoist hood, waterwheel and pond. */
function buildMillPondGranary(lot: Lot): void {
  const k = mk(lot, 3704);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8aa076'));
  const u0 = -hu * 0.8, u1 = hu * 0.1, v0 = -hv * 0.6, v1 = hv * 0.3;
  const board = C(k, '#e8e2d0'), tar = C(k, '#4b4f55'), slate = C(k, '#66707c'), oak = C(k, '#6e4f34');
  const h = FLOOR_H * 2.7;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.034, tar);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + 0.034, h - 0.034, board, { top: slate });
  for (let i = 1; i < 6; i++) f.rbox(f.b.s, u0 - 0.003, v0 - 0.003, u1 + 0.003, v1 + 0.003, Y0 + 0.034 + i * 0.046, 0.004, shade(board, 0.9));
  wins(k, [u0, v0, u1, v1], [0, 2, 3], [Y0 + FLOOR_H * 1.1, Y0 + FLOOR_H * 2.0], { winH: 0.04, bays: 3 });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.5, slate, { kind: 'gable', ridgeU: true, overhang: 0.016, trim: board, gableWall: board });
  // lucam: projecting hoist hood on the front
  const lu = (u0 + u1) / 2;
  f.rbox(f.b.s, lu - 0.034, v1, lu + 0.034, v1 + 0.04, Y0 + h * 0.58, 0.07, board, { top: slate });
  pitchedRoof(f, lu - 0.038, v1 - 0.01, lu + 0.038, v1 + 0.044, Y0 + h * 0.58 + 0.07, 0.04, slate, { kind: 'gable', ridgeU: false, overhang: 0.004, trim: board, gableWall: board });
  f.face(f.b.s, lu, v1 + 0.04, 0, 1, -0.022, 0.022, Y0 + h * 0.58 + 0.008, Y0 + h * 0.58 + 0.06, oak, 0, 0.004);
  // waterwheel on the +u end and the pond
  f.hcylU(f.b.s, u1 + 0.006, u1 + 0.06, -0.02, Y0 + 0.095, 0.085, oak, 10, true);
  f.hcylU(f.b.s, u1 + 0.062, u1 + 0.072, -0.02, Y0 + 0.095, 0.02, shade(oak, 0.7), 8, true);
  f.rbox(f.b.s, hu * 0.22, -hv * 0.74, hu * 0.88, hv * 0.4, Y0, 0.004, C(k, '#4f9fba'), { top: C(k, '#5eb0c8') });
  f.rbox(f.b.s, hu * 0.2, -hv * 0.76, hu * 0.9, -hv * 0.74, Y0, 0.012, C(k, '#a79a7d'));
  f.rbox(f.b.s, hu * 0.2, hv * 0.4, hu * 0.9, hv * 0.42, Y0, 0.012, C(k, '#a79a7d'));
  glow(k, lu, Y0 + h * 0.58 + 0.056, v1 + 0.047, 0.012, 0.012, 0.01, AMBER);
  detail(f, () => {
    cargoCrates(f, u0 * 0.5, hv * 0.55, Y0, k.seed, { scale: 1.1 });
    propCart(f, hu * 0.02, hv * 0.62, Y0, oak, C(k, '#f0e6c8'));
  });
  // loft door trim, sacks on the step, a plank footbridge and reeds round the pond
  detail(f, () => {
    doorTrim(f, lu, v1 + 0.04, 0, 1, 0.022, Y0 + h * 0.58 + 0.008, Y0 + h * 0.58 + 0.06, 0.004, { trim: board, step: false });
    f.face(f.b.s, u0 + 0.12, v1, 0, 1, -0.026, 0.026, Y0 + 0.004, Y0 + 0.086, oak, 0, 0.0075);
    doorTrim(f, u0 + 0.12, v1, 0, 1, 0.026, Y0 + 0.004, Y0 + 0.086, 0.0075, { trim: tar, hood: slate, leaf: oak });
    sacks(f, lu - 0.02, Y0, v1 + 0.075, 4, C(k, '#e0d2ac'));
    detail(f, () => {
      f.box(f.b.s, hu * 0.55, Y0 + 0.016, hv * 0.12, hu * 0.72, 0.0075, 0.06, shade(oak, 1.2));
      for (let i = 0; i < 9; i++) {
        const u = hu * (0.26 + (i % 5) * 0.13), v = i < 5 ? -hv * 0.69 : hv * 0.34;
        f.box(f.b.s, u, Y0 + 0.004, v + (i % 3) * 0.006, 0.007, 0.03 + (i % 3) * 0.009, 0.007, C(k, '#5f8a45'), { noBottom: true });
      }
    });
    rail(f, -hu * 0.86, -hu * 0.3, Y0, hv * 0.86, oak);
    drums(f, -hu * 0.9, Y0, -hv * 0.2, 3, oak, false);
  });
}

/** 5. Cotswold wool staple hall (cf. the arcaded wool halls of Chipping Campden and Lavenham): open arcade below, gabled dormers above. */
function buildWoolStapleHall(lot: Lot): void {
  const k = mk(lot, 3705);
  const { f, hu, hv } = k;
  ground(k, C(k, '#938e80'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.52, v1 = hv * 0.36;
  const honey = C(k, '#d7b97c'), stone = C(k, '#e2d6bb'), roofC = C(k, '#8f8672'), dark = C(k, '#3a3430');
  const gh = FLOOR_H * 1.05, uh = FLOOR_H * 1.35;
  f.rbox(f.b.s, u0, v0, u1, v1 - 0.09, Y0, gh, honey);
  for (let i = 0; i < 5; i++) {
    const a = u0 + 0.05 + (i / 4) * (u1 - u0 - 0.1);
    archFace(f, f.b.s, 0, v1 - 0.09, 0, 1, a, 0.034, Y0 + 0.004, Y0 + gh * 0.88, dark, 0, 0.004);
  }
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = u0 + 0.025 + (i / (n - 1)) * (u1 - u0 - 0.05);
    f.rbox(f.b.s, a - 0.016, v1 - 0.05, a + 0.016, v1 - 0.018, Y0, gh, stone);
  }
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + gh, uh, honey, { top: roofC });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + gh - 0.012, 0.014, stone);
  wins(k, [u0, v0, u1, v1], [0, 1, 2, 3], [Y0 + gh + 0.036], { winH: 0.04, bays: 7, mullion: stone });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + gh + uh, (v1 - v0) * 0.46, roofC, { kind: 'gable', ridgeU: true, overhang: 0.014, trim: stone, gableWall: honey, dormers: 3, lit: k.lit, seed: k.seed });
  f.face(f.b.s, 0, v1 - 0.09, 0, 1, -0.042, 0.042, Y0 + 0.004, Y0 + gh * 0.88, shade(dark, 1.2), 0, 0.009);
  glow(k, u1 * 0.5, Y0 + gh * 0.7, v1 - 0.082, 0.016, 0.02, 0.01, AMBER);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(f.b.s, u0 * 0.6 + i * 0.1, Y0, v1 + 0.07, 0.07, 0.044, 0.05, C(k, '#e9e3d2'), { top: C(k, '#f6f2e6') });
    propCart(f, hu * 0.4, hv * 0.72, Y0, C(k, '#6e4f34'), C(k, '#efe8d4'));
    lamps(k, hv * 0.9);
  });
  // wool packs under the arcade, a weigh beam and the staple's hanging sign
  detail(f, () => {
    sacks(f, u1 * 0.28, Y0, v1 + 0.075, 5, C(k, '#f0ead8'));
    sacks(f, -hu * 0.82, Y0, hv * 0.62, 4, C(k, '#e6dcc2'));
    hangSign(f, u0 + 0.08, Y0 + gh + 0.01, v1, 0, 1, C(k, '#7a2f2a'), dark);
    detail(f, () => {
      for (const du of [-0.04, 0.04]) f.box(f.b.s, hu * 0.72 + du, Y0, hv * 0.62, 0.01, 0.085, 0.01, C(k, '#6e4f34'));
      f.box(f.b.s, hu * 0.72, Y0 + 0.085, hv * 0.62, 0.11, 0.009, 0.012, C(k, '#6e4f34'));
      for (const du of [-0.03, 0.03]) f.box(f.b.m, hu * 0.72 + du, Y0 + 0.042, hv * 0.62, 0.026, 0.006, 0.026, STEEL_DK);
    });
  });
}

/** 6. Carpenter's shop with timber stacks: half-timbered workshop, plank piles and a sawing trestle. */
function buildCarpenterShop(lot: Lot): void {
  const k = mk(lot, 3706);
  const { f, hu, hv } = k;
  ground(k, C(k, '#a39a78'));
  const u0 = -hu * 0.82, u1 = hu * 0.14, v0 = -hv * 0.7, v1 = hv * 0.2;
  const plaster = C(k, '#e8dfc4'), oak = C(k, '#5a3f2a'), tile = C(k, '#a9593c');
  const h = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, plaster, { top: tile });
  for (let i = 0; i <= 4; i++) {
    if (i === 2) continue;
    const u = u0 + 0.012 + (i / 4) * (u1 - u0 - 0.024);
    f.face(f.b.s, 0, v1, 0, 1, u - 0.005, u + 0.005, Y0, Y0 + h, oak, 0, 0.004);
  }
  f.face(f.b.s, 0, v1, 0, 1, u0, u1, Y0 + FLOOR_H - 0.005, Y0 + FLOOR_H + 0.005, oak, 0, 0.0045);
  const du = (u1 - u0) / 2;
  const uc = (u0 + u1) / 2;
  f.face(f.b.s, uc, v1, 0, 1, -du * 0.36, du * 0.36, Y0 + 0.006, Y0 + FLOOR_H * 0.86, shade(oak, 0.8), 0, 0.0055);
  pane(k, uc - du * 0.66, v1, 0, 1, -0.014, 0.014, Y0 + 0.04, Y0 + 0.078, false, 0.006);
  pane(k, uc + du * 0.66, v1, 0, 1, -0.014, 0.014, Y0 + 0.04, Y0 + 0.078, false, 0.006);
  for (const dx of [-0.5, 0, 0.5]) pane(k, uc + dx * du * 1.2, v1, 0, 1, -0.014, 0.014, Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H + 0.068, false, 0.006);
  wins(k, [u0, v0, u1, v1], [1, 3], [Y0 + 0.04, Y0 + FLOOR_H + 0.03], { winH: 0.036, bays: 2 });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.38, tile, { kind: 'gable', ridgeU: true, overhang: 0.014, trim: oak, gableWall: plaster, chimney: { u: u0 + 0.05, v: v0 + 0.07 } });
  // timber piles: stickered stacks of planks in graded tones
  for (let p = 0; p < 3; p++) {
    const pu = hu * (0.34 + p * 0.19), pv = -hv * 0.34 + (p % 2) * hv * 0.5;
    for (let l = 0; l < 4; l++) f.rbox(f.b.s, pu - 0.034, pv - 0.1, pu + 0.034, pv + 0.1, Y0 + l * 0.015, 0.012, shade(C(k, '#c89b62'), 0.86 + 0.07 * ((l + p) % 3)), { top: C(k, '#d5ab70') });
  }
  glow(k, u0 + 0.05, Y0 + 0.07, v1 + 0.006, 0.012, 0.012, 0.01, AMBER);
  detail(f, () => {
    f.box(f.b.s, hu * 0.32, Y0 + 0.02, hv * 0.62, 0.11, 0.008, 0.026, C(k, '#d3b078'));
    for (const du2 of [-0.04, 0.04]) f.box(f.b.s, hu * 0.32 + du2, Y0, hv * 0.62, 0.008, 0.02, 0.026, oak);
    propBollards(k.f, [[-hu * 0.7, hv * 0.76], [hu * 0.18, hv * 0.76]], Y0, oak);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.86, hv * 0.82, 0.18);
  // workshop sign, finished doors leaning to dry, offcut crates and a yard rail
  detail(f, () => {
    doorTrim(f, uc, v1, 0, 1, du * 0.36, Y0 + 0.006, Y0 + FLOOR_H * 0.86, 0.0055, { trim: C(k, '#d3b078'), leaf: shade(oak, 0.8) });
    hangSign(f, u1 - 0.03, Y0 + FLOOR_H * 0.78, v1, 0, 1, C(k, '#2f5a4a'), STEEL_DK);
    detail(f, () => {
      for (let i = 0; i < 3; i++) f.box(f.b.s, u0 + 0.05 + i * 0.012, Y0, v1 + 0.04 + i * 0.012, 0.045, 0.082, 0.0065, shade(C(k, '#c89b62'), 0.9 + i * 0.1));
    });
    crateStack(f, hu * 0.3, Y0, -hv * 0.82, 4, C(k, '#b98e58'));
    drums(f, hu * 0.74, Y0, hv * 0.62, 3, oak);
    rail(f, hu * 0.3, hu * 0.86, Y0, hv * 0.88, oak);
  });
}

/** 7. Blacksmith's stone forge: great chimney with a glowing hearth, lean-to cart bay, quench trough. */
function buildBlacksmithForge(lot: Lot): void {
  const k = mk(lot, 3707);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8b8680'));
  const u0 = -hu * 0.6, u1 = hu * 0.3, v0 = -hv * 0.62, v1 = hv * 0.22;
  const stone = C(k, '#9a958a'), soot = C(k, '#5d5a58'), roofC = C(k, '#8a5238'), oak = C(k, '#5a4130');
  const h = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, stone, { top: roofC });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (u1 - u0) * 0.38, roofC, { kind: 'gable', ridgeU: false, overhang: 0.016, trim: oak, gableWall: stone });
  // great chimney breast on the right side, hearth glow low on the front wall
  f.rbox(f.b.s, u1, v0 + 0.1, u1 + 0.07, v0 + 0.22, Y0, h * 1.05, shade(stone, 0.92), { top: soot });
  f.rbox(f.b.s, u1 + 0.012, v0 + 0.124, u1 + 0.058, v0 + 0.196, Y0 + h * 1.05, 0.12, shade(stone, 0.9), { top: soot });
  f.rbox(f.b.s, u1 + 0.006, v0 + 0.118, u1 + 0.064, v0 + 0.202, Y0 + h * 1.05 + 0.12, 0.012, soot);
  f.face(f.b.s, 0, v1, 0, 1, -0.07, 0.07, Y0 + 0.004, Y0 + 0.098, shade(oak, 0.7), 0, 0.005);
  glow(k, -0.0, Y0 + 0.012, v1 + 0.012, 0.07, 0.05, 0.01, rgb('#ff8a3c'), 2.9);
  glow(k, u1 * 0.6, Y0 + 0.06, v1 + 0.008, 0.02, 0.022, 0.008, rgb('#ff9e4a'), 2.9);
  pane(k, u0 * 0.62, v1, 0, 1, -0.016, 0.016, Y0 + 0.055, Y0 + 0.098, false, 0.006);
  // open lean-to bay on the left with posts
  f.rbox(f.b.s, u0 - 0.15, v0 + 0.03, u0, v1 - 0.02, Y0, 0.008, C(k, '#706a60'));
  for (const [pu, pv] of [[u0 - 0.15, v1 - 0.03], [u0 - 0.15, v0 + 0.05], [u0 - 0.02, v1 - 0.03]] as [number, number][]) f.box(f.b.s, pu + 0.006, Y0 + 0.008, pv, 0.012, 0.085, 0.012, oak);
  f.quad(f.b.s, [u0 - 0.15, Y0 + 0.093, v1 - 0.01], [u0, Y0 + 0.118, v1 - 0.01], [u0, Y0 + 0.118, v0 + 0.03], [u0 - 0.15, Y0 + 0.093, v0 + 0.03], roofC);
  detail(f, () => {
    f.box(f.b.m, -0.02, Y0 + 0.01, hv * 0.4, 0.04, 0.02, 0.022, STEEL_DK);
    f.box(f.b.s, hu * 0.42, Y0, hv * 0.4, 0.09, 0.024, 0.04, oak, { top: C(k, '#4f8fa6') });
    f.cyl(f.b.m, hu * 0.14, Y0, hv * 0.55, 0.026, 0.004, STEEL_DK, 8);
    propBollards(k.f, [[-hu * 0.7, hv * 0.8], [hu * 0.7, hv * 0.8]], Y0, oak);
    chimneyStack(f, u0 + 0.06, v0 + 0.06, Y0 + h * 1.1, 0.04, soot, 0.03);
  });
  // smithy: a door with a horseshoe board, coal heap, quench barrels, iron bar stock and a hitching rail
  detail(f, () => {
    doorTrim(f, 0, v1, 0, 1, 0.07, Y0 + 0.004, Y0 + 0.098, 0.005, { trim: shade(stone, 1.15), step: false });
    for (const dv of [0.3, 0.72]) pane(k, u1, v0 + (v1 - v0) * dv + 0.06, 1, 0, -0.014, 0.014, Y0 + 0.055, Y0 + 0.098);
    for (const du of [0.28, 0.68]) pane(k, u0 + (u1 - u0) * du, v0, 0, -1, -0.016, 0.016, Y0 + 0.055, Y0 + 0.098);
    hangSign(f, u1 - 0.05, Y0 + 0.085, v1, 0, 1, C(k, '#3a424a'), STEEL_DK);
    detail(f, () => {
      f.dome(f.b.s, hu * 0.66, Y0, -hv * 0.5, 0.065, C(k, '#33302e'), 7, 3, 0.62);
      f.dome(f.b.s, hu * 0.56, Y0, -hv * 0.34, 0.038, C(k, '#403c38'), 6, 2, 0.62);
      for (let i = 0; i < 5; i++) f.box(f.b.m, hu * 0.56 + i * 0.016, Y0 + 0.006 + (i % 2) * 0.006, hv * 0.02, 0.0065, 0.0065, 0.17, shade(STEEL_DK, 1 + i * 0.12));
      for (const dv of [-0.06, 0.06]) f.box(f.b.s, hu * 0.592, Y0, hv * 0.02 + dv, 0.085, 0.006, 0.012, oak);
    });
    drums(f, u0 - 0.05, Y0 + 0.008, v1 - 0.11, 2, shade(oak, 0.95));
    crateStack(f, u0 - 0.11, Y0 + 0.008, v0 + 0.09, 2, C(k, '#8a6a42'));
    rail(f, -hu * 0.6, -hu * 0.12, Y0, hv * 0.62, oak);
  });
}

/** 8. Wheelwright's open-fronted yard: rolled wheel rims on an iron-tyring plate, spoked wheels leaning on the wall. */
function buildWheelwrightYard(lot: Lot): void {
  const k = mk(lot, 3708);
  const { f, hu, hv } = k;
  ground(k, C(k, '#9c9272'));
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = -hv * 0.12;
  const oak = C(k, '#6f4e30'), board = C(k, '#a98a5a'), tile = C(k, '#8c4a34');
  // back shed: closed back wall, open front on posts
  f.rbox(f.b.s, u0, v0, u1, v0 + 0.03, Y0, 0.11, board);
  for (let i = 0; i < 5; i++) {
    const u = u0 + 0.02 + (i / 4) * (u1 - u0 - 0.04);
    f.box(f.b.s, u, Y0, v1 - 0.01, 0.014, 0.11, 0.014, oak);
  }
  f.rbox(f.b.s, u0, v1 - 0.02, u1, v1 + 0.004, Y0 + 0.11, 0.012, oak);
  f.quad(f.b.s, [u0 - 0.01, Y0 + 0.122, v1 + 0.016], [u1 + 0.01, Y0 + 0.122, v1 + 0.016], [u1 + 0.01, Y0 + 0.17, v0 - 0.01], [u0 - 0.01, Y0 + 0.17, v0 - 0.01], tile);
  f.tri(f.b.s, [u0 - 0.01, Y0 + 0.122, v1 + 0.016], [u0 - 0.01, Y0 + 0.17, v0 - 0.01], [u0 - 0.01, Y0 + 0.122, v0 - 0.01], shade(tile, 0.8));
  f.tri(f.b.s, [u1 + 0.01, Y0 + 0.122, v1 + 0.016], [u1 + 0.01, Y0 + 0.122, v0 - 0.01], [u1 + 0.01, Y0 + 0.17, v0 - 0.01], shade(tile, 0.8));
  // wheels leaning on the back wall (discs seen from the front)
  for (let i = 0; i < 4; i++) {
    const u = u0 + 0.09 + i * 0.12;
    f.hcylV(f.b.s, v0 + 0.034, v0 + 0.046, u, Y0 + 0.054, 0.05, i % 2 ? oak : shade(oak, 1.2), 10, true);
    f.hcylV(f.b.m, v0 + 0.031, v0 + 0.049, u, Y0 + 0.054, 0.0215, STEEL_DK, 8, true);
  }
  glow(k, hu * 0.5, Y0 + 0.07, v1 - 0.03, 0.03, 0.012, 0.018, AMBER);
  litDoor(k, 0, v0 + 0.03, 0, 1, u0 + 0.05, u1 - 0.05, Y0 + 0.104, Y0 + 0.109, 2.5, 0.006);
  // tyring plate in the yard
  f.cyl(f.b.s, hu * 0.36, Y0, hv * 0.34, 0.15, 0.008, C(k, '#5d5f62'), 14, 0.15, C(k, '#6e7074'));
  if (k.on) f.cyl(f.b.e, hu * 0.36, Y0 + 0.008, hv * 0.34, 0.11, 0.004, rgb('#ff9a48'), 14, 0.11, undefined, 2.9);
  else f.cyl(f.b.s, hu * 0.36, Y0 + 0.008, hv * 0.34, 0.11, 0.004, C(k, '#6a6460'), 14, 0.11);
  f.cyl(f.b.s, hu * 0.36, Y0 + 0.012, hv * 0.34, 0.08, 0.008, oak, 12, 0.08, shade(oak, 1.2));
  detail(f, () => {
    cargoCrates(f, -hu * 0.55, hv * 0.4, Y0, k.seed, { scale: 1.0, barrels: false });
    f.box(f.b.s, -hu * 0.12, Y0, hv * 0.46, 0.15, 0.03, 0.05, oak, { top: shade(oak, 1.2) });
    f.box(f.b.m, -hu * 0.12, Y0 + 0.03, hv * 0.46, 0.14, 0.006, 0.006, STEEL_DK);
    lamps(k, hv * 0.9);
  });
  // spoked wheels, a seasoning stack of planks and a yard rail
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const u = u0 + 0.09 + i * 0.12, sp = shade(oak, 1.55);
      f.face(f.b.s, u, v0 + 0.046, 0, 1, -0.046, 0.046, Y0 + 0.0505, Y0 + 0.0575, sp, 0, 0.0015);
      f.face(f.b.s, u, v0 + 0.046, 0, 1, -0.0035, 0.0035, Y0 + 0.008, Y0 + 0.1, sp, 0, 0.0015);
    }
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) f.box(f.b.s, -hu * 0.6, Y0 + r * 0.015, hv * 0.04 + i * 0.024 + r * 0.012, hu * 0.42, 0.012, 0.018, shade(board, 1.1 - 0.06 * ((i + r) % 3)), { noBottom: true });
    sacks(f, hu * 0.56, Y0, -hv * 0.04, 4, C(k, '#d9c89e'));
    rail(f, -hu * 0.9, -hu * 0.34, Y0, hv * 0.84, oak);
    rail(f, hu * 0.24, hu * 0.9, Y0, hv * 0.84, oak);
  });
}

/** 9. Chair-maker's mill and log yard: open pole-lathe shed, log piles and racks of seasoning chair legs. */
function buildChairmakerLogYard(lot: Lot): void {
  const k = mk(lot, 3709);
  const { f, hu, hv } = k;
  ground(k, C(k, '#948a66'));
  const u0 = -hu * 0.84, u1 = hu * 0.1, v0 = -hv * 0.8, v1 = hv * 0.04;
  const oak = C(k, '#6f4e2e'), batten = C(k, '#c8a46c'), shingle = C(k, '#7d4f3a');
  const h = FLOOR_H * 1.6;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, batten, { top: shingle });
  for (let i = 0; i < 7; i++) {
    const u = u0 + 0.02 + (i / 6) * (u1 - u0 - 0.04);
    if (u > u0 + 0.025 && u < u0 + 0.145) continue;
    f.face(f.b.s, 0, v1, 0, 1, u - 0.004, u + 0.004, Y0, Y0 + h, shade(batten, 0.66), 0, 0.0035);
  }
  f.face(f.b.s, 0, v1, 0, 1, u0 + 0.03, u0 + 0.14, Y0 + 0.004, Y0 + h * 0.8, shade(oak, 0.6), 0, 0.0055);
  litDoor(k, 0, v1, 0, 1, u0 + 0.05, u0 + 0.12, Y0 + 0.03, Y0 + h * 0.55, 2.5, 0.0095);
  pane(k, u1 - 0.05, v1, 0, 1, -0.02, 0.02, Y0 + 0.05, Y0 + 0.1, false, 0.0055);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.36, shingle, { kind: 'gable', ridgeU: true, overhang: 0.014, trim: oak, gableWall: batten, chimney: { u: u1 - 0.05, v: v0 + 0.1 }, dormers: 2, lit: k.lit, seed: k.seed });
  // log yard
  logPile(k, hu * 0.5, -hv * 0.3, hv * 0.56, 5, C(k, '#7a5436'));
  logPile(k, hu * 0.5 + 0.0, hv * 0.52, hv * 0.4, 4, C(k, '#8a6240'));
  // seasoning rack of chair legs
  for (let i = 0; i < 6; i++) f.box(f.b.s, u0 + 0.06 + i * 0.045, Y0, hv * 0.34, 0.008, 0.07 + (i % 2) * 0.01, 0.008, C(k, '#c49a5e'));
  f.rbox(f.b.s, u0 + 0.03, hv * 0.34 - 0.012, u0 + 0.3, hv * 0.34 + 0.012, Y0 + 0.07, 0.008, oak);
  glow(k, u0 + 0.085, Y0 + h * 0.84, v1 + 0.006, 0.02, 0.02, 0.008, AMBER);
  f.box(f.b.s, hu * 0.16, Y0, hv * 0.3, 0.01, 0.1, 0.01, oak);
  glow(k, hu * 0.16, Y0 + 0.1, hv * 0.3, 0.024, 0.026, 0.024, AMBER);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.s, u0 + 0.1 + i * 0.06, Y0, hv * 0.62, 0.026, 0.02, 0.026, C(k, '#d0aa6c'), { top: C(k, '#e0bf80') });
    propCart(f, -hu * 0.2, hv * 0.7, Y0, oak, C(k, '#c8a468'));
    propBollards(f, [[hu * 0.16, hv * 0.82], [hu * 0.82, hv * 0.82]], Y0, oak);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.86, hv * 0.82, 0.18);
}

/** 10. Treadwheel-crane quay warehouse (cf. the Gdansk Crane and Bruges' crane houses): stone store with a man-powered wheel crane. */
function buildTreadwheelQuayStore(lot: Lot): void {
  const k = mk(lot, 3710);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8f8b80'));
  const u0 = -hu * 0.84, u1 = hu * 0.12, v0 = -hv * 0.74, v1 = hv * 0.2;
  const stone = C(k, '#c4b698'), slate = C(k, '#5f6873'), oak = C(k, '#6b4a2e');
  const h = FLOOR_H * 2.2;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, stone, { top: slate });
  f.rbox(f.b.s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, Y0 + FLOOR_H * 1.1, 0.01, shade(stone, 1.08));
  wins(k, [u0, v0, u1, v1], [1, 2, 3], [Y0 + 0.04, Y0 + FLOOR_H * 1.3], { winH: 0.04, bays: 3 });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.36, slate, { kind: 'gable', ridgeU: true, overhang: 0.012, trim: shade(stone, 1.1), gableWall: stone });
  for (const du of [-1, 1]) archFace(f, f.b.s, 0, v1, 0, 1, du * (u1 - u0) * 0.22 + (u0 + u1) / 2, 0.04, Y0 + 0.004, Y0 + 0.095, shade(oak, 0.7), 0, 0.005);
  pane(k, (u0 + u1) / 2, v1, 0, 1, -0.02, 0.02, Y0 + FLOOR_H * 1.3, Y0 + FLOOR_H * 1.3 + 0.04);
  // the crane: timber tower, big wheel facing the quay, jib over the water
  const cu = hu * 0.5, cv = -hv * 0.08;
  f.rbox(f.b.s, cu - 0.075, cv - 0.07, cu + 0.075, cv + 0.07, Y0, 0.3, oak, { top: shade(oak, 0.8) });
  f.hip(f.b.s, cu, Y0 + 0.3, cv, 0.17, 0.16, 0.1, C(k, '#8a4a34'));
  f.hcylV(f.b.s, cv + 0.07, cv + 0.098, cu, Y0 + 0.15, 0.1, shade(oak, 1.15), 12, true);
  f.hcylV(f.b.m, cv + 0.1, cv + 0.106, cu, Y0 + 0.15, 0.022, STEEL_DK, 8, true);
  f.rbox(f.b.s, cu - 0.012, cv + 0.07, cu + 0.012, cv + 0.34, Y0 + 0.27, 0.016, oak);
  f.box(f.b.m, cu, Y0 + 0.17, cv + 0.33, 0.004, 0.1, 0.004, STEEL_DK);
  f.box(f.b.s, cu, Y0 + 0.136, cv + 0.33, 0.034, 0.034, 0.034, C(k, '#b08a52'), { top: C(k, '#c49c62') });
  glow(k, cu, Y0 + 0.2, cv + 0.071 + 0.03, 0.014, 0.014, 0.008, AMBER);
  // quay edge
  f.rbox(f.b.s, -hu + 0.03, hv * 0.8, hu - 0.03, hv - 0.03, Y0, 0.014, C(k, '#a7a090'), { top: C(k, '#bcb5a2') });
  detail(f, () => {
    propBollards(f, [[-hu * 0.6, hv * 0.72], [-hu * 0.1, hv * 0.72], [hu * 0.4, hv * 0.72], [hu * 0.8, hv * 0.72]], Y0, STEEL_DK);
    cargoCrates(f, -hu * 0.2, hv * 0.5, Y0, k.seed, { scale: 1.1 });
    for (let i = 0; i < 2; i++) f.cyl(f.b.s, hu * 0.62 + i * 0.06, Y0, hv * 0.52, 0.022, 0.04, C(k, '#8a6a42'), 7);
  });
  // door surrounds, mooring rail and goods off the boat
  detail(f, () => {
    for (const du of [-1, 1]) doorTrim(f, du * (u1 - u0) * 0.22 + (u0 + u1) / 2, v1, 0, 1, 0.04, Y0 + 0.004, Y0 + 0.07, 0.005, { trim: shade(stone, 1.15), jambs: false, leaf: oak });
    sacks(f, -hu * 0.66, Y0, hv * 0.46, 4, C(k, '#d9c89e'));
    drums(f, hu * 0.7, Y0, -hv * 0.62, 4, oak, false);
    crateStack(f, hu * 0.56, Y0, -hv * 0.78, 3, C(k, '#a8844f'));
    rail(f, -hu * 0.88, -hu * 0.36, Y0 + 0.014, hv * 0.88, oak);
    hangSign(f, u1 - 0.03, Y0 + FLOOR_H * 0.92, v1, 0, 1, C(k, '#2f4a6a'), STEEL_DK);
  });
}

/* ========================================================================================== */
/* AGE II                                                                                      */
/* ========================================================================================== */

/** North-light sawtooth roof along u: slopes rise toward +v, each tooth has a glazed +v face. Returns the top y. */
function teeth(k: K, u0: number, u1: number, v0: number, v1: number, y: number, n: number, h: number, col: RGB, glass: RGB): number {
  const f = k.f;
  const s = f.b.s;
  const dv = (v1 - v0) / n;
  for (let i = 0; i < n; i++) {
    const va = v0 + i * dv, vb = va + dv;
    f.quad(s, [u1, y, va], [u0, y, va], [u0, y + h, vb], [u1, y + h, vb], shade(col, i % 2 ? 0.96 : 1.03));
    f.face(k.on ? f.b.e : f.b.g, (u0 + u1) / 2, vb, 0, 1, -(u1 - u0) / 2 + 0.004, (u1 - u0) / 2 - 0.004, y, y + h, dayGlassTint(glass, COOL_LIT, k.on, 0.15), k.on ? 0.17 : 0, 0.0015);
    f.tri(s, [u1, y, va], [u1, y + h, vb], [u1, y, vb], shade(col, 0.8));
    f.tri(s, [u0, y, va], [u0, y, vb], [u0, y + h, vb], shade(col, 0.8));
  }
  return y + h;
}

/** A railway track along u at depth v: two rails and sleepers (metal batch rails, solid sleepers). */
function track(k: K, u0: number, u1: number, v: number, y: number): void {
  const f = k.f;
  const gauge = 0.026;
  for (const s of [-1, 1]) f.rbox(f.b.m, u0, v + s * gauge - 0.003, u1, v + s * gauge + 0.003, y, 0.007, STEEL);
  const n = Math.max(4, Math.round((u1 - u0) / 0.055));
  for (let i = 0; i <= n; i++) {
    const u = u0 + (i / n) * (u1 - u0);
    f.box(f.b.s, u, y - 0.002, v, 0.012, 0.004, 0.07, C(k, '#5a4636'));
  }
}

/** 11. Tobacco auction warehouse (cf. Virginia / Bremen tobacco stores): ochre stock brick, louvred ridge lantern, timber lean-to shed and hogsheads under a dock canopy. */
function buildTobaccoWarehouse(lot: Lot): void {
  const k = mk(lot, 3711);
  const { f, hu, hv } = k;
  ground(k, C(k, '#85807a'));
  const u0 = -hu * 0.84, u1 = hu * 0.58, v0 = -hv * 0.8, v1 = hv * 0.22;
  const brick = C(k, '#c9a461'), stone = C(k, '#e6dcc2'), slate = C(k, '#4f6a5a'), oak = C(k, '#6b4a30');
  const h = FLOOR_H * 3.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: slate });
  for (let i = 1; i <= 2; i++) f.rbox(f.b.s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, Y0 + FLOOR_H * i - 0.006, 0.01, stone);
  wins(k, [u0, v0, u1, v1], [1, 2, 3], [Y0 + 0.03, Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H * 2 + 0.03], { winH: 0.04, bays: 5 });
  wins(k, [u0, v0, u1, v1], [0], [Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H * 2 + 0.03], { winH: 0.04, bays: 5 });
  const ridge = pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.3, slate, { kind: 'gable', ridgeU: true, overhang: 0.012, trim: stone, gableWall: brick, ridgeCap: false });
  // louvred ventilation lantern on the ridge
  const lm = (v0 + v1) / 2;
  f.rbox(f.b.s, u0 + 0.1, lm - 0.036, u1 - 0.1, lm + 0.036, ridge - 0.02, 0.05, oak, { top: shade(slate, 1.1) });
  const nL = 8;
  for (let i = 0; i < nL; i++) {
    const a = u0 + 0.12 + (i / (nL - 1)) * (u1 - u0 - 0.26);
    const lc = shade(oak, i % 2 ? 0.6 : 1.3);
    f.face(f.b.s, 0, lm + 0.036, 0, 1, a, a + 0.02, ridge - 0.012, ridge + 0.026, lc, 0, 0.004);
    f.face(f.b.s, 0, lm - 0.036, 0, -1, -(a + 0.02), -a, ridge - 0.012, ridge + 0.026, lc, 0, 0.004);
  }
  pitchedRoof(f, u0 + 0.1, lm - 0.036, u1 - 0.1, lm + 0.036, ridge + 0.03, 0.025, slate, { kind: 'gable', ridgeU: true, overhang: 0.006, trim: stone, gableWall: oak });
  // timber lean-to curing shed on the +u side
  const lu1 = hu * 0.9, lv0 = v0 + 0.12, lv1 = v1 - 0.04;
  f.rbox(f.b.s, u1 + 0.012, lv0, lu1, lv1, Y0, 0.09, C(k, '#9a7a4e'), { top: oak });
  f.quad(f.b.s, [lu1 + 0.008, Y0 + 0.09, lv1 + 0.01], [lu1 + 0.008, Y0 + 0.09, lv0 - 0.01], [u1 + 0.004, Y0 + 0.13, lv0 - 0.01], [u1 + 0.004, Y0 + 0.13, lv1 + 0.01], C(k, '#6a7380'));
  for (let i = 0; i < 3; i++) pane(k, lu1, lv0 + (lv1 - lv0) * (0.2 + i * 0.3), 1, 0, -0.012, 0.012, Y0 + 0.03, Y0 + 0.07, false, 0.004);
  // front loading platform and timber canopy
  f.rbox(f.b.s, u0 + 0.02, v1 + 0.004, u1 - 0.02, v1 + 0.12, Y0, 0.026, C(k, '#8a6c48'), { top: C(k, '#a08258') });
  for (let i = 0; i < 5; i++) f.box(f.b.s, u0 + 0.05 + (i / 4) * (u1 - u0 - 0.1), Y0 + 0.026, v1 + 0.112, 0.012, 0.07, 0.012, oak);
  f.quad(f.b.s, [u0 + 0.02, Y0 + 0.096, v1 + 0.124], [u1 - 0.02, Y0 + 0.096, v1 + 0.124], [u1 - 0.02, Y0 + 0.118, v1 + 0.006], [u0 + 0.02, Y0 + 0.118, v1 + 0.006], C(k, '#6a7380'));
  glow(k, 0, Y0 + 0.09, v1 + 0.11, 0.02, 0.014, 0.02, AMBER);
  const dc = (u0 + u1) / 2;
  for (let i = 0; i < 3; i++) f.face(f.b.s, 0, v1, 0, 1, dc + (i - 1) * hu * 0.36 - 0.034, dc + (i - 1) * hu * 0.36 + 0.034, Y0 + 0.054, Y0 + 0.12, shade(oak, 0.7), 0, 0.009);
  dockBumpers(k, v1 + 0.12, u0 + 0.04, u1 - 0.04, 3, Y0 + 0.016);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.cyl(f.b.s, u0 + 0.08 + i * 0.06, Y0 + 0.026, v1 + 0.06, 0.022, 0.034, C(k, '#a8844f'), 8, 0.02, C(k, '#c4a266'));
    propCart(f, hu * 0.5, hv * 0.8, Y0, oak, C(k, '#a8844f'));
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.22);
}

/** 12. Cotton warehouse with loading gantry (cf. Liverpool's Albert Dock cotton stores): bale stack under a steel portal gantry. */
function buildCottonGantryStore(lot: Lot): void {
  const k = mk(lot, 3712);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a867c'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = -hv * 0.12;
  const brick = C(k, '#9a5036'), stone = C(k, '#cfc4aa'), roofC = C(k, '#586270');
  const h = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: roofC });
  f.rbox(f.b.s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, Y0 + FLOOR_H * 1.05 - 0.006, 0.01, stone);
  wins(k, [u0, v0, u1, v1], [0, 1, 2, 3], [Y0 + 0.034, Y0 + FLOOR_H * 1.1 + 0.03], { winH: 0.04, bays: 7 });
  const rY = Y0 + h;
  pitchedRoof(f, u0, v0, u1, v1, rY, (v1 - v0) * 0.3, roofC, { kind: 'gable', ridgeU: true, overhang: 0.01, trim: stone, gableWall: brick });
  // loading doors with a hoist hatch above
  for (let i = 0; i < 3; i++) {
    const uc = -hu * 0.5 + i * hu * 0.5;
    f.face(f.b.s, 0, v1, 0, 1, uc - 0.035, uc + 0.035, Y0 + 0.01, Y0 + 0.1, C(k, '#4e5660'), 0, 0.006);
  }
  // steel portal gantry over the yard bale stack, with runway beam and trolley
  const gv0 = hv * 0.18, gv1 = hv * 0.72;
  for (const gu of [-hu * 0.5, hu * 0.5]) {
    for (const gv of [gv0, gv1]) f.box(f.b.m, gu, Y0, gv, 0.016, 0.24, 0.016, STEEL);
    f.rbox(f.b.m, gu - 0.009, gv0 - 0.009, gu + 0.009, gv1 + 0.009, Y0 + 0.24, 0.014, SAFETY);
  }
  f.rbox(f.b.m, -hu * 0.5, gv0 + 0.1, hu * 0.5, gv0 + 0.12, Y0 + 0.254, 0.012, STEEL_DK);
  f.box(f.b.m, hu * 0.1, Y0 + 0.226, gv0 + 0.11, 0.04, 0.028, 0.04, SAFETY);
  f.box(f.b.m, hu * 0.1, Y0 + 0.16, gv0 + 0.11, 0.004, 0.066, 0.004, STEEL_DK);
  glow(k, hu * 0.1, Y0 + 0.258, gv0 + 0.11, 0.016, 0.012, 0.016, rgb('#ffd084'));
  // cotton bales: stacked cuboids with dark straps
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) {
    const bu = -hu * 0.34 + c * 0.075 + r * 0.037, bv = hv * 0.46;
    f.box(f.b.s, bu, Y0 + r * 0.03, bv, 0.07, 0.03, 0.05, C(k, r % 2 ? '#e4dcc0' : '#d6cdb0'), { top: C(k, '#efe8d2') });
  }
  dockCanopy(k, u0 + 0.06, u1 - 0.06, v1, 0.058, Y0 + 0.114, roofC, stone);
  dockBumpers(k, v1, u0 + 0.08, u1 - 0.08, 3, Y0 + 0.014);
  detail(f, () => {
    for (let i = 0; i < 4; i++) for (const sv of [-0.012, 0.012]) f.box(f.b.s, -hu * 0.34 + i * 0.075, Y0 + 0.018, hv * 0.46 + sv, 0.004, 0.004, 0.052, C(k, '#3c3a38'));
    propCart(f, hu * 0.62, hv * 0.46, Y0, C(k, '#6b4a30'), C(k, '#e0d6b8'));
    propBollards(f, [[-hu * 0.56, gv1 + 0.03], [hu * 0.56, gv1 + 0.03]], Y0, STEEL_DK);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.22);
}

/** 13. Rail-served goods shed: gabled shed under a timber platform canopy, goods wagons on a siding and a water crane. */
function buildRailGoodsShed(lot: Lot): void {
  const k = mk(lot, 3713);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8d8a80'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = -hv * 0.24;
  const brick = C(k, '#9b5a3f'), roofC = C(k, '#5f6872'), oak = C(k, '#6a4a30'), cream = C(k, '#ddd2b4');
  const h = FLOOR_H * 1.35;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: roofC });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.46, roofC, { kind: 'gable', ridgeU: true, overhang: 0.014, trim: cream, gableWall: brick });
  wins(k, [u0, v0, u1, v1], [1, 2, 3], [Y0 + 0.07], { winH: 0.04, bays: 5 });
  for (let i = 0; i < 4; i++) {
    const uc = u0 + (i + 0.5) * ((u1 - u0) / 4);
    f.face(f.b.s, 0, v1, 0, 1, uc - 0.04, uc + 0.04, Y0 + 0.052, Y0 + 0.13, C(k, '#4a5560'), 0, 0.005);
    litDoor(k, 0, v1, 0, 1, uc - 0.03, uc + 0.03, Y0 + 0.07, Y0 + 0.12, 2.5, 0.011);
  }
  // raised platform and canopy
  f.rbox(f.b.s, u0, v1 + 0.004, u1, v1 + 0.15, Y0, 0.036, C(k, '#a8a396'), { top: C(k, '#bdb8aa') });
  for (let i = 0; i < 6; i++) f.box(f.b.s, u0 + 0.04 + (i / 5) * (u1 - u0 - 0.08), Y0 + 0.036, v1 + 0.136, 0.012, 0.085, 0.012, oak);
  f.quad(f.b.s, [u0, Y0 + 0.118, v1 + 0.16], [u1, Y0 + 0.118, v1 + 0.16], [u1, Y0 + 0.146, v1 + 0.008], [u0, Y0 + 0.146, v1 + 0.008], C(k, '#4c6d52'));
  f.rbox(f.b.s, u0, v1 + 0.15, u1, v1 + 0.166, Y0 + 0.112, 0.008, cream);
  glow(k, 0, Y0 + 0.11, v1 + 0.1, 0.02, 0.012, 0.02, AMBER);
  // siding with wagons
  const tv = hv * 0.7;
  track(k, -hu + 0.04, hu - 0.04, tv, Y0 + 0.002);
  for (let i = 0; i < 2; i++) {
    const wu = -hu * 0.42 + i * hu * 0.78;
    f.box(f.b.s, wu, Y0 + 0.016, tv, 0.26, 0.05, 0.062, i ? C(k, '#8b3a2f') : C(k, '#556a86'), { top: C(k, '#4a4f55') });
    f.box(f.b.m, wu, Y0 + 0.008, tv, 0.28, 0.008, 0.05, STEEL_DK);
    f.face(f.b.s, wu, tv + 0.031, 0, 1, -0.05, 0.05, Y0 + 0.028, Y0 + 0.058, shade(C(k, '#c9c0a4'), 0.9), 0, 0.004);
  }
  // water crane at the end of the siding
  f.cyl(f.b.m, hu * 0.9, Y0, tv - 0.07, 0.01, 0.12, STEEL_DK, 6);
  f.rbox(f.b.m, hu * 0.9 - 0.06, tv - 0.075, hu * 0.9, tv - 0.065, Y0 + 0.11, 0.008, STEEL_DK);
  dockBumpers(k, v1 + 0.15, u0 + 0.04, u1 - 0.04, 4, Y0 + 0.022);
  detail(f, () => {
    cargoCrates(f, -hu * 0.1, v1 + 0.075, Y0 + 0.036, k.seed, { scale: 0.9 });
    propCart(f, hu * 0.4, v1 + 0.075, Y0 + 0.036, oak, cream);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.85, 0.2);
}

/** 14. Bus-and-coach depot: three barrel-vaulted garage bays with open fronts, parked buses and a dispatch office. */
function buildBusCoachDepot(lot: Lot): void {
  const k = mk(lot, 3714);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8d92'));
  const u0 = -hu * 0.86, u1 = hu * 0.3, v0 = -hv * 0.82, v1 = hv * 0.1;
  const wall = C(k, '#d6cfb8'), roofC = C(k, '#8d98a4'), dark = C(k, '#3d444c'), red = C(k, '#b8382f');
  const rise = 0.1, wallH = 0.1;
  const n = 3, bw = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * bw, b = a + bw;
    f.rbox(f.b.s, a, v0, b, v1, Y0, wallH, wall, { top: wall });
    f.barrelV(f.b.m, a, b, v0, v1, Y0 + wallH, rise, i % 2 ? shade(roofC, 0.82) : roofC, 10, 0, dark);
  }
  // front: dark bay openings
  for (let i = 0; i < n; i++) {
    const a = u0 + i * bw, b = a + bw;
    f.face(f.b.s, 0, v1, 0, 1, a + 0.02, b - 0.02, Y0 + 0.004, Y0 + wallH - 0.006, dark, 0, 0.005);
    litDoor(k, 0, v1, 0, 1, a + 0.05, b - 0.05, Y0 + 0.03, Y0 + wallH - 0.02, 2.5, 0.009);
  }
  // dispatch office with a flat roof and sign
  f.rbox(f.b.s, u1 + 0.02, v0 + 0.1, u1 + hu * 0.4, v1 - 0.05, Y0, 0.12, C(k, '#e8e3d6'), { top: C(k, '#9aa0a6') });
  parapet(f, u1 + 0.02, v0 + 0.1, u1 + hu * 0.4, v1 - 0.05, Y0 + 0.12, 0.016, 0.01, red);
  pane(k, u1 + hu * 0.2 + 0.01, v1 - 0.05, 0, 1, -hu * 0.12, hu * 0.12, Y0 + 0.03, Y0 + 0.09, true, 0.005);
  signBoard(f, u1 + hu * 0.2 + 0.01, v1 - 0.05, 0, 1, -hu * 0.12, hu * 0.12, Y0 + 0.096, Y0 + 0.116, red, C(k, '#f6f1e2'), 4);
  // parked buses on the apron
  for (let i = 0; i < 4; i++) {
    const bu = -hu * 0.74 + i * 0.13 + (i > 1 ? hu * 0.08 : 0), bv = hv * 0.52;
    const bc = k.wc(i % 2 ? rgb('#c9402f') : rgb('#e8e0c8'));
    f.box(f.b.m, bu, Y0 + 0.006, bv, 0.05, 0.05, 0.2, bc, { top: shade(bc, 1.1) });
    detail(f, () => f.face(f.b.g, bu + 0.0, bv + 0.1, 0, 1, -0.02, 0.02, Y0 + 0.03, Y0 + 0.052, C(k, '#44566a'), 0, 0.003));
  }
  glow(k, u0 + bw * 0.5, Y0 + wallH + 0.026, v1 + 0.004, 0.02, 0.012, 0.008, rgb('#ff6a4a'));
  dockCanopy(k, u0 + 0.02, u1 - 0.02, v1, 0.055, Y0 + wallH + 0.006, dark, red);
  yardLine(k, -hu * 0.8, hu * 0.8, hv * 0.28, C(k, '#e8e1c8'));
  detail(f, () => {
    propBollards(f, [[u0 + 0.02, v1 + 0.045], [u1 - 0.02, v1 + 0.045]], Y0, STEEL_DK);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, hu * 0.86, hv * 0.84, 0.2);
  // window bands and wheels on the coaches, a waiting shelter and roof units
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const bu = -hu * 0.74 + i * 0.13 + (i > 1 ? hu * 0.08 : 0), bv = hv * 0.52;
      for (const s2 of [-1, 1]) {
        f.face(f.b.s, bu + s2 * 0.025, bv, s2, 0, -0.086, 0.086, Y0 + 0.032, Y0 + 0.049, C(k, '#44566a'), 0, 0.0025);
        for (const dv of [-0.062, 0.062]) f.hcylU(f.b.s, bu + s2 * 0.02 - 0.006, bu + s2 * 0.02 + 0.006, bv + dv, Y0 + 0.012, 0.012, C(k, '#24262b'), 8, true);
      }
    }
    for (const du of [-0.05, 0.05]) f.box(f.b.m, hu * 0.56 + du, Y0, hv * 0.34, 0.006, 0.072, 0.006, dark, { noBottom: true });
    f.box(f.b.s, hu * 0.56, Y0 + 0.072, hv * 0.34, 0.13, 0.008, 0.06, red);
    bench(f, hu * 0.56, hv * 0.34, true, Y0);
    for (let i = 0; i < 2; i++) f.box(f.b.m, u1 + 0.02 + hu * (0.1 + i * 0.16), Y0 + 0.12, (v0 + v1) / 2, 0.04, 0.022, 0.04, C(k, '#aab4bc'), { noBottom: true });
  });
}

/** 15. Victorian tram depot: brick car shed with three gabled fronts, arched gateways, rails leading out and tram cars. */
function buildTramDepotShed(lot: Lot): void {
  const k = mk(lot, 3715);
  const { f, hu, hv } = k;
  ground(k, C(k, '#827e78'));
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.84, v1 = hv * 0.04;
  const brick = C(k, '#a04a38'), stone = C(k, '#d8cdb4'), roofC = C(k, '#58626e'), dark = C(k, '#343a42');
  const h = FLOOR_H * 1.25;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: roofC });
  f.rbox(f.b.s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, Y0 + h - 0.014, 0.012, stone);
  const n = 3, bw = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * bw, b = a + bw;
    pitchedRoof(f, a, v0, b, v1, Y0 + h, bw * 0.5, roofC, { kind: 'gable', ridgeU: false, overhang: 0.006, trim: stone, gableWall: brick });
    const uc = (a + b) / 2;
    archFace(f, f.b.s, 0, v1, 0, 1, uc, bw * 0.3, Y0 + 0.004, Y0 + h * 0.92, dark, 0, 0.009);
    f.face(f.b.s, 0, v1, 0, 1, uc - bw * 0.46, uc - bw * 0.34, Y0 + 0.004, Y0 + h * 0.9, stone, 0, 0.009);
    pane(k, uc, v1, 0, 1, -0.012, 0.012, Y0 + h + bw * 0.16, Y0 + h + bw * 0.16 + 0.03, false, 0.004);
  }
  f.face(f.b.s, 0, v1, 0, 1, u1 - 0.014, u1 - 0.002, Y0 + 0.004, Y0 + h * 0.9, stone, 0, 0.009);
  wins(k, [u0, v0, u1, v1], [1, 2, 3], [Y0 + 0.06], { winH: 0.04, bays: 4 });
  // power-house chimney turret behind
  f.rbox(f.b.s, u1 - 0.1, v0 + 0.02, u1 - 0.04, v0 + 0.08, Y0 + h, 0.14, brick, { top: stone });
  // rails running out of each gateway and tram cars
  for (let i = 0; i < n; i++) {
    const uc = u0 + (i + 0.5) * bw;
    for (const s of [-1, 1]) f.rbox(f.b.m, uc + s * 0.02 - 0.003, v1 + 0.004, uc + s * 0.02 + 0.003, hv - 0.04, Y0 + 0.001, 0.006, STEEL);
  }
  const tc = [C(k, '#2f6a4b'), C(k, '#c9402f'), C(k, '#2f5f9c')];
  for (let i = 0; i < 2; i++) {
    const uc = u0 + (i * 2 + 0.5) * bw, tv = hv * (0.34 + i * 0.1);
    f.box(f.b.s, uc, Y0 + 0.012, tv, 0.042, 0.052, 0.2, tc[i], { top: C(k, '#e6e0cc') });
    f.box(f.b.s, uc, Y0 + 0.064, tv, 0.036, 0.008, 0.18, C(k, '#e6e0cc'));
    f.face(f.b.g, uc + 0.021, tv, 1, 0, -0.085, 0.085, Y0 + 0.032, Y0 + 0.054, C(k, '#44566a'), 0, 0.002);
    f.box(f.b.m, uc, Y0 + 0.072, tv, 0.003, 0.022, 0.003, STEEL_DK);
  }
  glow(k, u0 + bw * 1.5, Y0 + h + 0.03, v1 + 0.006, 0.016, 0.01, 0.008, rgb('#ffd488'));
  detail(f, () => {
    propBollards(f, [[u0 + 0.04, v1 + 0.04], [u1 - 0.04, v1 + 0.04]], Y0, STEEL_DK);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.2);
}

/** 16. Truck stop with canopy: fuel canopy over pumps, diner box with a price pylon, rigs parked in a row. */
function buildTruckStopCanopy(lot: Lot): void {
  const k = mk(lot, 3716);
  const { f, hu, hv } = k;
  ground(k, C(k, '#5f6368'));
  const white = C(k, '#f0eee6'), red = C(k, '#c8362d'), steel = C(k, '#7e868e');
  // fuel canopy at the front
  const cu0 = -hu * 0.8, cu1 = hu * 0.4, cv0 = hv * 0.3, cv1 = hv * 0.82;
  for (const [pu, pv] of [[cu0 + 0.04, cv0 + 0.04], [cu1 - 0.04, cv0 + 0.04], [cu0 + 0.04, cv1 - 0.04], [cu1 - 0.04, cv1 - 0.04]] as [number, number][]) f.box(f.b.m, pu, Y0, pv, 0.02, 0.152, 0.02, steel);
  f.rbox(f.b.s, cu0, cv0, cu1, cv1, Y0 + 0.15, 0.02, white, { top: C(k, '#d6d3ca') });
  f.rbox(f.b.s, cu0 - 0.003, cv0 - 0.003, cu1 + 0.003, cv1 + 0.003, Y0 + 0.158, 0.006, red);
  f.rbox(f.b.s, cu0 + 0.02, cv0 + 0.02, cu1 - 0.02, cv1 - 0.02, Y0 + 0.17, 0.004, C(k, '#bbb8ae'));
  glow(k, (cu0 + cu1) / 2, Y0 + 0.146, (cv0 + cv1) / 2, cu1 - cu0 - 0.08, 0.004, cv1 - cv0 - 0.08, rgb('#fff2cc'), 2.6);
  for (let i = 0; i < 3; i++) for (const pv of [cv0 + (cv1 - cv0) * 0.34, cv0 + (cv1 - cv0) * 0.66]) {
    const pu = cu0 + 0.1 + i * ((cu1 - cu0 - 0.2) / 2);
    f.box(f.b.m, pu, Y0, pv, 0.03, 0.06, 0.016, red, { top: C(k, '#2d3138') });
    glow(k, pu, Y0 + 0.06, pv, 0.022, 0.012, 0.01, rgb('#9cf0c0'), 2.6);
    f.box(f.b.s, pu, Y0, pv + 0.07, 0.05, 0.01, 0.03, C(k, '#e8e1c8'));
    glow(k, pu, Y0 + 0.01, pv + 0.07, 0.036, 0.006, 0.01, rgb('#fff2cc'), 2.6);
  }
  glow(k, (cu0 + cu1) / 2, Y0 + 0.164, cv1 + 0.006, cu1 - cu0 - 0.06, 0.006, 0.006, rgb('#ff6a4a'), 2.6);
  // diner / shop block behind with a glazed front
  const du0 = -hu * 0.8, du1 = hu * 0.2, dv0 = -hv * 0.1, dv1 = hv * 0.16;
  f.rbox(f.b.s, du0, dv0, du1, dv1, Y0, 0.095, C(k, '#e1dccd'), { top: C(k, '#9aa0a6') });
  parapet(f, du0, dv0, du1, dv1, Y0 + 0.095, 0.014, 0.01, red);
  pane(k, (du0 + du1) / 2, dv1, 0, 1, -(du1 - du0) * 0.42, (du1 - du0) * 0.42, Y0 + 0.02, Y0 + 0.07, false, 0.004);
  signBoard(f, (du0 + du1) / 2, dv1, 0, 1, -(du1 - du0) * 0.3, (du1 - du0) * 0.3, Y0 + 0.074, Y0 + 0.092, red, white, 6);
  // price pylon with a neon band
  f.box(f.b.m, hu * 0.7, Y0, hv * 0.4, 0.016, 0.34, 0.016, steel);
  f.box(f.b.s, hu * 0.7, Y0 + 0.28, hv * 0.4, 0.09, 0.1, 0.014, red);
  glow(k, hu * 0.7, Y0 + 0.31, hv * 0.4 + 0.009, 0.07, 0.034, 0.004, rgb('#fff3d0'), 1.4);
  glow(k, hu * 0.7, Y0 + 0.283, hv * 0.4 + 0.009, 0.07, 0.014, 0.004, rgb('#ff6a4a'), 1.4);
  // rigs parked at the back
  for (let i = 0; i < 3; i++) lorry(f, -hu * 0.62 + i * hu * 0.5, -hv * 0.62, Y0, false, k.wc(P_CONT[(i * 3 + 1) % 8]), C(k, '#e8e2d2'));
  detail(f, () => {
    yardLine(k, -hu * 0.8, hu * 0.8, -hv * 0.34, C(k, '#e8e1c8'));
    propBollards(f, [[cu0 + 0.02, cv1 + 0.03], [cu1 - 0.02, cv1 + 0.03], [hu * 0.62, hv * 0.44]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, -hv * 0.82, 0.22);
  // picnic tables, diner side windows, roof units and pump hoses
  detail(f, () => {
    for (let i = 0; i < 2; i++) {
      const u = hu * 0.42 + i * hu * 0.24, v = hv * 0.02;
      f.box(f.b.s, u, Y0 + 0.022, v, 0.06, 0.006, 0.036, C(k, '#a5744a'), { noBottom: true });
      f.box(f.b.s, u, Y0, v, 0.008, 0.022, 0.008, steel, { noBottom: true });
      for (const dv of [-0.032, 0.032]) f.box(f.b.s, u, Y0 + 0.01, v + dv, 0.06, 0.005, 0.013, C(k, '#8a5d36'));
    }
    for (const s2 of [-1, 1]) pane(k, s2 < 0 ? du0 : du1, (dv0 + dv1) / 2, s2, 0, -0.022, 0.022, Y0 + 0.02, Y0 + 0.07, false, 0.004);
    for (let i = 0; i < 3; i++) pane(k, du0 + (du1 - du0) * (0.2 + i * 0.3), dv0, 0, -1, -0.02, 0.02, Y0 + 0.04, Y0 + 0.07, false, 0.004);
    for (let i = 0; i < 3; i++) f.box(f.b.m, du0 + (du1 - du0) * (0.22 + i * 0.26), Y0 + 0.095, (dv0 + dv1) / 2, 0.045, 0.02, 0.034, C(k, '#aab4bc'), { noBottom: true });
    for (let i = 0; i < 3; i++) for (const pv of [cv0 + (cv1 - cv0) * 0.34, cv0 + (cv1 - cv0) * 0.66]) {
      const pu = cu0 + 0.1 + i * ((cu1 - cu0 - 0.2) / 2);
      f.box(f.b.m, pu + 0.021, Y0 + 0.012, pv, 0.005, 0.038, 0.005, C(k, '#2d3138'));
    }
    drums(f, hu * 0.86, Y0, -hv * 0.2, 4, C(k, '#2f5f9c'), false);
  });
}

/** 17. Rubber-tyred gantry container yard: stacked boxes between portal cranes, a gate lodge and light masts. */
function buildRtgContainerYard(lot: Lot): void {
  const k = mk(lot, 3717);
  const { f, hu, hv } = k;
  ground(k, C(k, '#767a7e'));
  // gate lodge with a barrier canopy at the front
  f.rbox(f.b.s, -hu * 0.8, hv * 0.62, -hu * 0.3, hv * 0.86, Y0, 0.07, C(k, '#e0dccf'), { top: C(k, '#8a9096') });
  pane(k, -hu * 0.55, hv * 0.86, 0, 1, -hu * 0.18, hu * 0.18, Y0 + 0.02, Y0 + 0.056, true, 0.004);
  f.rbox(f.b.s, -hu * 0.84, hv * 0.58, -hu * 0.26, hv * 0.9, Y0 + 0.07, 0.01, C(k, '#d03a2e'));
  f.rbox(f.b.m, hu * 0.1, hv * 0.74 - 0.008, hu * 0.6, hv * 0.74 + 0.008, Y0 + 0.05, 0.01, C(k, '#e8d040'));
  f.box(f.b.m, hu * 0.1, Y0, hv * 0.74, 0.016, 0.05, 0.02, STEEL_DK);
  // container blocks
  boxes(k, -hu * 0.5, -hv * 0.5, 4, 3, true, 3720);
  boxes(k, hu * 0.46, -hv * 0.5, 4, 2, true, 3730);
  boxes(k, hu * 0.4, hv * 0.1, 3, 3, true, 3740);
  boxes(k, -hu * 0.5, hv * 0.04, 3, 2, true, 3745);
  // rubber-tyred gantry crane straddling the right-hand stack
  const gu = hu * 0.4, gv0 = -hv * 0.1, gv1 = hv * 0.34;
  for (const gv of [gv0, gv1]) for (const du of [-0.14, 0.14]) {
    f.box(f.b.m, gu + du, Y0, gv, 0.016, 0.3, 0.016, SAFETY);
    f.box(f.b.s, gu + du, Y0, gv, 0.026, 0.02, 0.03, C(k, '#2c3036'));
  }
  f.rbox(f.b.m, gu - 0.16, gv0 - 0.01, gu - 0.12, gv1 + 0.01, Y0 + 0.3, 0.014, SAFETY);
  f.rbox(f.b.m, gu + 0.12, gv0 - 0.01, gu + 0.16, gv1 + 0.01, Y0 + 0.3, 0.014, SAFETY);
  f.rbox(f.b.m, gu - 0.15, (gv0 + gv1) / 2 - 0.01, gu + 0.15, (gv0 + gv1) / 2 + 0.01, Y0 + 0.31, 0.014, STEEL);
  f.box(f.b.m, gu + 0.04, Y0 + 0.285, (gv0 + gv1) / 2, 0.05, 0.024, 0.03, C(k, '#2f6a9c'));
  glow(k, gu - 0.14, Y0 + 0.314, gv0, 0.014, 0.014, 0.014, rgb('#ff4a3a'), 2.9);
  glow(k, gu + 0.12, Y0 + 0.314, gv1, 0.014, 0.014, 0.014, rgb('#ff4a3a'), 2.9);
  // driver cab under the beam with a lit window, and floodlight bars on the legs
  f.box(f.b.s, gu + 0.1, Y0 + 0.262, (gv0 + gv1) / 2, 0.04, 0.04, 0.05, C(k, '#e8e4d8'), { top: C(k, '#2f6a9c') });
  glow(k, gu + 0.1 + 0.021, Y0 + 0.272, (gv0 + gv1) / 2, 0.004, 0.02, 0.034, rgb('#ffe6a8'), 0.9);
  for (const gv of [gv0, gv1]) glow(k, gu + 0.14 + 0.012, Y0 + 0.24, gv, 0.008, 0.03, 0.03, rgb('#fff4d6'), 2.9);
  for (let i = 0; i < 3; i++) glow(k, -hu * 0.8 + i * hu * 0.25, Y0 + 0.075, hv * 0.9, 0.03, 0.006, 0.006, rgb('#fff4d6'), 2.9);
  // tall light mast
  f.cyl(f.b.m, -hu * 0.05, Y0, -hv * 0.06, 0.008, 0.42, STEEL, 6, 0.006);
  f.box(f.b.s, -hu * 0.05, Y0 + 0.41, -hv * 0.06, 0.05, 0.016, 0.034, STEEL_DK);
  glow(k, -hu * 0.05, Y0 + 0.395, -hv * 0.06, 0.044, 0.012, 0.026, rgb('#fff4d6'), 2.9);
  detail(f, () => {
    lorry(f, -hu * 0.2, hv * 0.4, Y0, true, C(k, '#e8e4d8'), C(k, '#c8362d'));
    propForklift(f, hu * 0.72, hv * 0.66, Y0, -1, C(k, '#e8a428'));
    propBollards(f, [[-hu * 0.24, hv * 0.76], [hu * 0.04, hv * 0.76]], Y0, SAFETY);
    yardLine(k, -hu * 0.9, hu * 0.9, hv * 0.52, C(k, '#e8e1c8'));
  });
  yardFlood(k, hu * 0.86, hv * 0.82, 0.24);
}

/** 18. Dual-apron cross-dock terminal: a long narrow dock with doors and trailers on both long sides, roof skylights. */
function buildDualApronCrossDock(lot: Lot): void {
  const k = mk(lot, 3718);
  const { f, hu, hv } = k;
  ground(k, C(k, '#63676c'));
  const u0 = -hu * 0.9, u1 = hu * 0.9, v0 = -hv * 0.3, v1 = hv * 0.3;
  const wall = C(k, '#cfd2d0'), band = C(k, '#2f6f92'), steel = C(k, '#4c5560');
  const h = FLOOR_H * 1.6;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: C(k, '#8f949a') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + h - 0.04, 0.03, band);
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.016, 0.012, C(k, '#e6e8e6'));
  const n = 6;
  // dock doors on both long faces (+v front, -v back)
  docks(k, v1, u0 + 0.05, u1 - 0.05, n, Y0 + 0.014, Y0 + 0.1, steel, band);
  const cell = (u1 - u0 - 0.1) / n;
  for (let i = 0; i < n; i++) {
    const a = -(u1 - 0.05) + i * cell + cell * 0.14, b = -(u1 - 0.05) + (i + 1) * cell - cell * 0.14;
    f.face(f.b.s, 0, v0, 0, -1, a, b, Y0 + 0.014, Y0 + 0.1, steel, 0, 0.004);
  }
  // dock pits and trailers on both aprons
  for (let i = 0; i < n; i += 2) {
    const uc = u0 + 0.05 + (i + 0.5) * cell;
    f.box(f.b.s, uc, Y0, v1 + 0.1, 0.08, 0.075, 0.2, C(k, i % 4 ? '#e4e2da' : '#d8dde0'), { top: C(k, '#c8cbcc') });
    f.box(f.b.s, -uc, Y0, v0 - 0.1, 0.08, 0.075, 0.2, C(k, i % 4 ? '#e8e2d2' : '#cfd9e0'), { top: C(k, '#c8cbcc') });
  }
  dockCanopy(k, u0 + 0.05, u1 - 0.05, v1, 0.055, Y0 + 0.118, band, C(k, '#e6e8e6'));
  // roof skylight monitor run and a rooftop office pavilion
  sawtoothSkylight(k, u0 + 0.08, u1 - 0.28, v0 + 0.06, v1 - 0.06, Y0 + h + 0.002, 2, 0.032, C(k, '#8f949a'));
  roofBox(f, u1 - 0.12, 0, Y0 + h, 0.14, 0.11, 0.05, C(k, '#dfe2e0'));
  for (let i = 0; i < n; i++) {
    const uc = u0 + 0.05 + (i + 0.5) * cell;
    glow(k, uc, Y0 + 0.112, v1 + 0.012, 0.03, 0.01, 0.012, rgb('#ffd488'), 2.9);
    glow(k, -uc, Y0 + 0.112, v0 - 0.012, 0.03, 0.01, 0.012, rgb('#ffd488'), 2.9);
  }
  detail(f, () => {
    yardLine(k, -hu * 0.9, hu * 0.9, hv * 0.62, C(k, '#e8e1c8'));
    yardLine(k, -hu * 0.9, hu * 0.9, -hv * 0.66, C(k, '#e8e1c8'));
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.82, 0.22);
}

/** 19. Repair garage with ramps (cf. 1930s Streamline Moderne garages): tiled workshop, side ramp up to a service deck. */
function buildRampRepairGarage(lot: Lot): void {
  const k = mk(lot, 3719);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8d92'));
  const u0 = -hu * 0.8, u1 = hu * 0.2, v0 = -hv * 0.7, v1 = hv * 0.3;
  const tile = C(k, '#e0dac6'), green = C(k, '#2f7a5e'), dark = C(k, '#3f4650');
  const h = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, tile, { top: C(k, '#8f9498') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + FLOOR_H * 1.05, 0.02, green);
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.02, 0.012, tile);
  for (let i = 0; i < 2; i++) {
    const uc = u0 + (u1 - u0) * (0.28 + i * 0.44);
    f.face(f.b.s, 0, v1, 0, 1, uc - 0.07, uc + 0.07, Y0 + 0.004, Y0 + 0.098, dark, 0, 0.005);
    litDoor(k, 0, v1, 0, 1, uc - 0.055, uc + 0.055, Y0 + 0.03, Y0 + 0.09, 2.5, 0.0095);
    f.face(f.b.s, 0, v1, 0, 1, uc - 0.07, uc + 0.07, Y0 + 0.098, Y0 + 0.108, green, 0, 0.0055);
  }
  wins(k, [u0, v0, u1, v1], [0], [Y0 + FLOOR_H * 1.25], { winH: 0.055, bays: 4, office: true });
  wins(k, [u0, v0, u1, v1], [1, 2, 3], [Y0 + 0.04, Y0 + FLOOR_H * 1.25], { winH: 0.045, bays: 3, office: true });
  // side ramp rising along +u to a deck on a second block
  const dk = hu * 0.9;
  f.rbox(f.b.s, u1 + 0.02, v0, dk, v0 + 0.3, Y0, FLOOR_H * 1.1, shade(tile, 0.95), { top: C(k, '#8f9498') });
  const rp0 = v0 + 0.3, rp1 = v1 + 0.16;
  f.quad(f.b.s, [u1 + 0.03, Y0 + 0.006, rp1], [dk, Y0 + 0.006, rp1], [dk, Y0 + FLOOR_H * 1.1, rp0], [u1 + 0.03, Y0 + FLOOR_H * 1.1, rp0], C(k, '#7b7f84'));
  f.tri(f.b.s, [u1 + 0.03, Y0 + 0.006, rp1], [u1 + 0.03, Y0 + FLOOR_H * 1.1, rp0], [u1 + 0.03, Y0 + 0.006, rp0], shade(tile, 0.8));
  f.tri(f.b.s, [dk, Y0 + 0.006, rp1], [dk, Y0 + 0.006, rp0], [dk, Y0 + FLOOR_H * 1.1, rp0], shade(tile, 0.8));
  parapet(f, u1 + 0.02, v0, dk, v0 + 0.3, Y0 + FLOOR_H * 1.1, 0.014, 0.01, green);
  glow(k, (u0 + u1) / 2, Y0 + FLOOR_H * 1.1 + 0.008, v1 + 0.01, 0.1, 0.02, 0.006, rgb('#ff7a52'), 1.3);
  dockCanopy(k, u0 + 0.05, u1 - 0.05, v1, 0.05, Y0 + 0.116, green, tile);
  dockBumpers(k, v1, u0 + 0.06, u1 - 0.06, 2, Y0 + 0.014);
  sawtoothSkylight(k, u0 + 0.06, u1 - 0.06, v0 + 0.06, v1 - 0.06, Y0 + h + 0.002, 2, 0.034, green);
  detail(f, () => {
    car(f, hu * 0.55, (rp0 + rp1) / 2, false, C(k, '#2f4a7a'), Y0 + FLOOR_H * 0.52);
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, -hu * 0.7 + i * 0.03, Y0, hv * 0.52, 0.014, 0.012 + i * 0.012, C(k, '#2a2d31'), 8);
    f.cyl(f.b.m, hu * 0.02, Y0, hv * 0.66, 0.01, 0.08, C(k, '#b8382f'), 6);
    propBollards(f, [[u1 + 0.01, rp1 + 0.02], [dk - 0.01, rp1 + 0.02]], Y0, SAFETY);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.86, hv * 0.84, 0.2);
}

/** 20. Sawtooth maker space: north-light workshop bays with colourful roller doors, a container annex and festoon lights. */
function buildSawtoothMakerSpace(lot: Lot): void {
  const k = mk(lot, 3720);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8b86'));
  const u0 = -hu * 0.86, u1 = hu * 0.4, v0 = -hv * 0.8, v1 = hv * 0.12;
  const wall = C(k, '#e2ded0'), roofC = C(k, '#7c858e');
  const h = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: roofC });
  teeth(k, u0, u1, v0, v1, Y0 + h, 4, 0.07, roofC, rgb('#78a4c2'));
  const cols = [C(k, '#e8742c'), C(k, '#2c9a96'), C(k, '#e0b82c')];
  for (let i = 0; i < 3; i++) {
    const uc = u0 + (u1 - u0) * (0.2 + i * 0.3);
    f.face(f.b.s, 0, v1, 0, 1, uc - 0.06, uc + 0.06, Y0 + 0.004, Y0 + 0.09, cols[i], 0, 0.005);
  }
  f.face(f.b.s, 0, v1, 0, 1, u0 + 0.01, u1 - 0.01, Y0 + 0.1, Y0 + 0.118, C(k, '#3b4048'), 0, 0.005);
  wins(k, [u0, v0, u1, v1], [1, 3], [Y0 + 0.05], { winH: 0.05, bays: 3, office: true });
  // container annex with a stair
  const cu = hu * 0.62;
  container(f, cu, Y0, -hv * 0.3, false, cols[1]);
  container(f, cu, Y0, hv * 0.1, false, cols[0]);
  container(f, cu, Y0 + 0.07, -hv * 0.1, false, cols[2]);
  f.rbox(f.b.s, cu - 0.05, hv * 0.3, cu + 0.05, hv * 0.44, Y0, 0.012, C(k, '#a58a64'), { top: C(k, '#bda27a') });
  for (let i = 0; i < 5; i++) glow(k, u0 + 0.05 + i * ((u1 - u0 - 0.1) / 4), Y0 + h - 0.012, v1 + 0.012, 0.014, 0.014, 0.014, rgb('#ffcf80'));
  cycloneCollector(k, u1 + 0.08, v0 + 0.1, Y0, C(k, '#c8ccd0'), u1, v0 + 0.1, Y0 + h * 0.72);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.m, u0 + 0.06 + i * 0.03, Y0, hv * 0.3, 0.006, 0.026, 0.05, STEEL_DK);
    propPallet(f, -hu * 0.1, hv * 0.4, Y0, C(k, '#c49a64'), 2);
    propBollards(f, [[cu - 0.06, hv * 0.48], [cu + 0.06, hv * 0.48]], Y0, SAFETY);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.88, hv * 0.82, 0.2);
  // trimmed workshop doors, rear windows, planters and a work table out front
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const uc = u0 + (u1 - u0) * (0.2 + i * 0.3);
      doorTrim(f, uc, v1, 0, 1, 0.06, Y0 + 0.004, Y0 + 0.09, 0.005, { trim: C(k, '#3b4048'), step: false, hood: cols[(i + 1) % 3] });
    }
    for (let i = 0; i < 5; i++) pane(k, u0 + 0.08 + i * ((u1 - u0 - 0.16) / 4), v0, 0, -1, -0.024, 0.024, Y0 + 0.05, Y0 + 0.1, true, 0.004);
    bed(f, -hu * 0.82, hv * 0.56, -hu * 0.42, hv * 0.66, Y0, C(k, '#d9d3c2'), C(k, '#5f9a4a'));
    f.box(f.b.s, hu * 0.14, Y0 + 0.03, hv * 0.46, 0.11, 0.008, 0.05, C(k, '#c49a64'));
    for (const du of [-0.045, 0.045]) f.box(f.b.m, hu * 0.14 + du, Y0, hv * 0.46, 0.007, 0.03, 0.038, STEEL_DK, { noBottom: true });
    crateStack(f, -hu * 0.34, Y0, hv * 0.4, 4, C(k, '#b98a55'));
    drums(f, u1 + 0.05, Y0, -hv * 0.2, 4, cols[1], false);
  });
}

/** 21. Upholstery works: brick loft with a skylit roof lantern, stair tower with a tank, fabric bolts and spring coils at the dock. */
function buildUpholsteryWorks(lot: Lot): void {
  const k = mk(lot, 3721);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a857c'));
  const u0 = -hu * 0.74, u1 = hu * 0.5, v0 = -hv * 0.8, v1 = hv * 0.14;
  const brick = C(k, '#a85a3e'), stone = C(k, '#e0d6bc');
  const h = FLOOR_H * 3.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: C(k, '#8c9096') });
  for (let i = 1; i <= 2; i++) f.rbox(f.b.s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, Y0 + FLOOR_H * i - 0.006, 0.01, stone);
  wins(k, [u0, v0, u1, v1], [0, 1, 2, 3], [Y0 + 0.03, Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H * 2 + 0.03], { winH: 0.052, bays: 5, office: true, lintel: stone });
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.02, 0.012, stone);
  // skylit lantern along the roof
  const ry = Y0 + h;
  const lm = (v0 + v1) / 2;
  f.rbox(f.b.s, u0 + 0.1, lm - 0.05, u1 - 0.1, lm + 0.05, ry, 0.04, C(k, '#d8d4c8'));
  f.flat(f.b.g, u0 + 0.12, lm - 0.036, u1 - 0.12, lm + 0.036, ry + 0.044, dayGlassTint(rgb('#78a4c2'), COOL_LIT, k.on, 0.15), k.on ? 0.18 : 0);
  // stair tower with a water tank at the left front corner
  f.rbox(f.b.s, u0 + 0.03, v1 - 0.16, u0 + 0.15, v1 - 0.04, Y0 + h, FLOOR_H * 0.9, brick, { top: stone });
  detail(f, () => waterTank(f, u0 + 0.06, v0 + 0.1, ry, 0.9));
  // dock: fabric bolts and spring coils
  const bc = ['#c8362d', '#2f6a9c', '#d8a82c', '#3d8a52', '#8c3a5a'];
  for (let i = 0; i < 5; i++) f.box(f.b.s, u0 + 0.06 + i * 0.045, Y0, v1 + 0.08, 0.04, 0.05 + (i % 2) * 0.02, 0.05, C(k, bc[i]), { top: shade(C(k, bc[i]), 1.15) });
  for (let i = 0; i < 3; i++) f.cyl(f.b.m, hu * 0.64, Y0 + i * 0.03, hv * 0.34, 0.026, 0.028, STEEL_DK, 8, 0.026, STEEL);
  f.face(f.b.s, 0, v1, 0, 1, hu * 0.1 - 0.05, hu * 0.1 + 0.05, Y0 + 0.004, Y0 + 0.09, C(k, '#4a5058'), 0, 0.005);
  glow(k, hu * 0.1, Y0 + 0.1, v1 + 0.01, 0.07, 0.012, 0.012, rgb('#ffc880'));
  dockCanopy(k, hu * 0.1 - 0.08, hu * 0.1 + 0.08, v1, 0.05, Y0 + 0.112, C(k, '#5a646e'), stone);
  dockBumpers(k, v1, hu * 0.1 - 0.06, hu * 0.1 + 0.06, 1, Y0 + 0.012);
  cycloneCollector(k, u1 - 0.07, v0 + 0.08, ry, C(k, '#d0d4d8'), u1 - 0.15, v0 + 0.08, ry + 0.02);
  detail(f, () => {
    propCart(f, hu * 0.3, hv * 0.62, Y0, C(k, '#6a4a30'), C(k, '#cdb98e'));
    propBollards(f, [[hu * 0.56, hv * 0.42], [hu * 0.72, hv * 0.42]], Y0, STEEL_DK);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.22);
}

/** 22. Bentwood chair factory (cf. Thonet's Vienna and Bystrice works): long block, boiler house with a tall brick chimney, steam-box monitors. */
function buildBentwoodChairFactory(lot: Lot): void {
  const k = mk(lot, 3722);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8478'));
  const u0 = -hu * 0.86, u1 = hu * 0.3, v0 = -hv * 0.74, v1 = hv * 0.1;
  const brick = C(k, '#94422f'), cream = C(k, '#ddd2b6'), slate = C(k, '#5a626d');
  const h = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: slate });
  wins(k, [u0, v0, u1, v1], [0, 1, 2, 3], [Y0 + 0.04, Y0 + FLOOR_H + 0.04], { winH: 0.05, bays: 6, lintel: cream });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, (v1 - v0) * 0.3, slate, { kind: 'gable', ridgeU: true, overhang: 0.01, trim: cream, gableWall: brick });
  // two steam-box monitors
  for (const du of [-0.25, 0.2]) f.rbox(f.b.s, (u0 + u1) / 2 + du * hu - 0.05, (v0 + v1) / 2 - 0.02, (u0 + u1) / 2 + du * hu + 0.05, (v0 + v1) / 2 + 0.02, Y0 + h + (v1 - v0) * 0.3 - 0.012, 0.04, cream, { top: shade(slate, 1.1) });
  // boiler house and tall chimney
  const bu0 = u1 + 0.02, bu1 = u1 + hu * 0.4;
  f.rbox(f.b.s, bu0, v0 + 0.1, bu1, v0 + 0.34, Y0, FLOOR_H * 1.6, brick, { top: slate });
  archFace(f, f.b.s, 0, v0 + 0.34, 0, 1, (bu0 + bu1) / 2, 0.03, Y0 + 0.004, Y0 + 0.1, shade(slate, 0.7), 0, 0.005);
  const cu = (bu0 + bu1) / 2, cv = v0 + 0.16;
  f.rbox(f.b.s, cu - 0.028, cv - 0.028, cu + 0.028, cv + 0.028, Y0 + FLOOR_H * 1.6, 0.26, brick, { top: cream });
  f.rbox(f.b.s, cu - 0.02, cv - 0.02, cu + 0.02, cv + 0.02, Y0 + FLOOR_H * 1.6 + 0.26, 0.12, shade(brick, 1.05), { top: cream });
  f.rbox(f.b.s, cu - 0.026, cv - 0.026, cu + 0.026, cv + 0.026, Y0 + FLOOR_H * 1.6 + 0.38, 0.012, cream);
  glow(k, cu, Y0 + 0.08, v0 + 0.342, 0.036, 0.04, 0.008, rgb('#ff8a3c'));
  // finished chairs lined up at the front
  for (let i = 0; i < 8; i++) {
    const cuu = u0 + 0.05 + i * 0.05;
    f.box(f.b.s, cuu, Y0, hv * 0.4, 0.026, 0.03, 0.026, C(k, '#8a5a38'));
    f.box(f.b.s, cuu, Y0 + 0.03, hv * 0.4 - 0.011, 0.026, 0.03, 0.004, C(k, '#a8764a'));
  }
  f.face(f.b.s, 0, v1, 0, 1, u0 + 0.1, u0 + 0.19, Y0 + 0.004, Y0 + 0.1, C(k, '#4a3c30'), 0, 0.005);
  dockCanopy(k, u0 + 0.08, u0 + 0.21, v1, 0.048, Y0 + 0.108, slate, cream);
  cycloneCollector(k, u1 + 0.08, v1 + 0.04, Y0, C(k, '#c8ccd0'), u1, v1 + 0.04, Y0 + h * 0.68);
  detail(f, () => {
    cargoCrates(f, hu * 0.5, hv * 0.55, Y0, k.seed, { scale: 1.1 });
    propBollards(f, [[u0 + 0.06, v1 + 0.06], [u0 + 0.23, v1 + 0.06]], Y0, STEEL_DK);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.2);
}

/** 23. Ammonia-era cold store: tall windowless insulated brick block, pipe racks, roof condenser and a boiler chimney. */
function buildAmmoniaColdStore(lot: Lot): void {
  const k = mk(lot, 3723);
  const { f, hu, hv } = k;
  ground(k, C(k, '#84888c'));
  const u0 = -hu * 0.6, u1 = hu * 0.6, v0 = -hv * 0.7, v1 = hv * 0.2;
  const wall = C(k, '#cfcbbc'), steel = C(k, '#5a646e'), ice = C(k, '#cfe6f0');
  const h = FLOOR_H * 4.2;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: C(k, '#8f949a') });
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.036, C(k, '#8a7e6a'));
  for (let i = 1; i < 4; i++) f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + FLOOR_H * i * 1.05, 0.008, shade(wall, 0.86));
  for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) pane(k, -hu * 0.3 + i * hu * 0.3, v1, 0, 1, -0.008, 0.008, Y0 + 0.14 + r * 0.12, Y0 + 0.2 + r * 0.12, true, 0.004);
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.022, 0.014, C(k, '#e6e4dc'));
  // ammonia pipe rack running up the +u side, roof condenser tanks
  for (let i = 0; i < 3; i++) f.box(f.b.m, u1 + 0.014 + i * 0.012, Y0 + 0.04, (v0 + v1) / 2 + (i - 1) * 0.03, 0.008, h - 0.02, 0.008, i ? steel : SAFETY);
  f.hcylU(f.b.m, -hu * 0.3, hu * 0.3, (v0 + v1) / 2, Y0 + h + 0.05, 0.036, C(k, '#c8ccd0'), 10, true);
  f.cyl(f.b.m, hu * 0.42, Y0 + h, v0 + 0.1, 0.04, 0.07, C(k, '#a8b0b8'), 8, 0.04, C(k, '#b8c0c8'));
  // boiler chimney
  f.rbox(f.b.s, u0 - 0.1, v0 + 0.04, u0 - 0.04, v0 + 0.1, Y0, 0.52, C(k, '#8c4535'), { top: C(k, '#d6cab0') });
  f.rbox(f.b.s, u0 - 0.106, v0 + 0.034, u0 - 0.034, v0 + 0.106, Y0 + 0.52, 0.012, C(k, '#d6cab0'));
  // insulated dock door under a canopy, ice blocks
  f.face(f.b.s, 0, v1, 0, 1, hu * 0.1 - 0.06, hu * 0.1 + 0.06, Y0 + 0.004, Y0 + 0.1, C(k, '#f2f4f4'), 0, 0.005);
  litDoor(k, 0, v1, 0, 1, hu * 0.1 - 0.04, hu * 0.1 + 0.04, Y0 + 0.03, Y0 + 0.095, 2.5, 0.0095);
  f.rbox(f.b.s, hu * 0.1 - 0.1, v1, hu * 0.1 + 0.1, v1 + 0.1, Y0 + 0.12, 0.012, C(k, '#4a6a86'));
  glow(k, hu * 0.1, Y0 + 0.114, v1 + 0.05, 0.06, 0.006, 0.04, ice, 2.6);
  for (let i = 0; i < 6; i++) f.box(f.b.s, -hu * 0.6 + (i % 3) * 0.05, Y0 + (i / 3 | 0) * 0.03, hv * 0.5, 0.045, 0.03, 0.04, ice, { top: C(k, '#eef7fb') });
  pipeBridge(k, u1 + 0.04, -hv * 0.36, hu - 0.06, -hv * 0.36, Y0, 0.22, steel, SAFETY);
  dockBumpers(k, v1, hu * 0.1 - 0.07, hu * 0.1 + 0.07, 1, Y0 + 0.014);
  detail(f, () => {
    propForklift(f, hu * 0.5, hv * 0.55, Y0, -1, C(k, '#e8a428'));
    propBollards(f, [[hu * 0.1 - 0.09, v1 + 0.12], [hu * 0.1 + 0.09, v1 + 0.12]], Y0, SAFETY);
    lamps(k, hv * 0.9);
  });
  yardFlood(k, -hu * 0.86, hv * 0.84, 0.24);
}

/* ========================================================================================== */
/* AGE III                                                                                     */
/* ========================================================================================== */

/** 24. Racking-glass warehouse: a glazed upper front shows rows of orange pallet racking behind the curtain. */
function buildRackingGlassWarehouse(lot: Lot): void {
  const k = mk(lot, 3724);
  const { f, hu, hv } = k;
  ground(k, C(k, '#6a6e72'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.3;
  const wall = C(k, '#dcdedc'), rack = C(k, '#d8742c'), beam = C(k, '#2f5f9c');
  const h = FLOOR_H * 2.6;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: C(k, '#aab0b4') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + FLOOR_H * 1.07, 0.012, C(k, '#3a7a8c'));
  // glazed upper front: dark back panel, racking, glass
  const gy0 = Y0 + FLOOR_H * 1.25, gy1 = Y0 + h - 0.03;
  const ga = u0 + 0.05, gb = u1 - 0.05;
  f.face(f.b.s, 0, v1, 0, 1, ga, gb, gy0, gy1, C(k, '#3c4650'), 0, 0.004);
  const nu = 9;
  for (let i = 0; i <= nu; i++) {
    const uu = ga + 0.01 + (i / nu) * (gb - ga - 0.02);
    f.box(f.b.s, uu, gy0, v1 + 0.012, 0.008, gy1 - gy0, 0.012, rack);
  }
  for (let r = 0; r < 4; r++) {
    const yy = gy0 + 0.02 + r * ((gy1 - gy0 - 0.03) / 3);
    f.box(f.b.s, (ga + gb) / 2, yy, v1 + 0.012, gb - ga, 0.008, 0.014, beam);
    for (let i = 0; i < 7; i++) f.box(f.b.s, ga + 0.03 + i * ((gb - ga - 0.06) / 6), yy + 0.008, v1 + 0.012, 0.03, 0.026, 0.02, C(k, i % 2 ? '#c8a26a' : '#d8b880'));
  }
  f.face(f.b.g, 0, v1, 0, 1, ga, gb, gy0, gy1, dayGlassTint(k.wc(rgb('#6f9ab4')), COOL_LIT, k.on, 0.15), k.on ? 0.19 : 0, 0.03);
  docks(k, v1, u0 + 0.06, u1 - 0.06, 6, Y0 + 0.014, Y0 + 0.1, C(k, '#4c5560'), C(k, '#3a7a8c'));
  wins(k, [u0, v0, u1, v1], [1, 3], [Y0 + FLOOR_H * 1.4], { winH: 0.06, bays: 4, office: true });
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.02, 0.012, C(k, '#eceeec'));
  dockCanopy(k, u0 + 0.06, u1 - 0.06, v1, 0.055, Y0 + 0.114, C(k, '#3a7a8c'), C(k, '#eceeec'));
  sawtoothSkylight(k, u0 + 0.08, u1 - 0.08, v0 + 0.08, v1 - 0.18, Y0 + h + 0.002, 3, 0.036, C(k, '#8f949a'));
  if (hu >= 0.8) {
    container(f, -hu * 0.72, Y0, hv * 0.64, true, k.wc(P_CONT[1]));
    container(f, -hu * 0.72, Y0 + 0.07, hv * 0.64, true, k.wc(P_CONT[2]));
  }
  detail(f, () => {
    lorry(f, -hu * 0.3, hv * 0.62, Y0, false, C(k, '#e4e2da'), C(k, '#2f5f9c'));
    lorry(f, hu * 0.3, hv * 0.62, Y0, false, C(k, '#d8dde0'), C(k, '#d8742c'));
    lamps(k, hv * 0.92);
  });
  yardFlood(k, hu * 0.88, hv * 0.84, 0.22);
}

/** 25. Drone-hub tower: slim lit mast with three landing rings, cargo lockers and charging pods at its foot. */
function buildDroneHubTower(lot: Lot): void {
  const k = mk(lot, 3725);
  const { f, hu, hv } = k;
  ground(k, C(k, '#70757a'));
  const white = C(k, '#e8ecee'), teal = C(k, '#1f8a8c');
  // podium of lockers
  f.rbox(f.b.s, -hu * 0.8, -hv * 0.5, hu * 0.8, hv * 0.4, Y0, 0.07, white, { top: C(k, '#2a6f78') });
  for (let i = 0; i < 8; i++) for (let r = 0; r < 2; r++) f.face(f.b.s, 0, hv * 0.4, 0, 1, -hu * 0.76 + i * (hu * 1.52 / 8) + 0.004, -hu * 0.76 + (i + 1) * (hu * 1.52 / 8) - 0.004, Y0 + 0.008 + r * 0.03, Y0 + 0.034 + r * 0.03, [teal, C(k, '#e8a428'), C(k, '#2f5f9c'), C(k, '#c8362d')][(i + r) % 4], 0, 0.004);
  pane(k, 0, -hv * 0.5, 0, -1, -hu * 0.5, hu * 0.5, Y0 + 0.02, Y0 + 0.056, true, 0.004);
  // tower
  const tu = 0, tv = -hv * 0.05;
  f.cyl(f.b.s, tu, Y0 + 0.07, tv, 0.09, 0.62, white, 10, 0.075, C(k, '#cfd6da'));
  for (let i = 0; i < 3; i++) {
    const y = Y0 + 0.22 + i * 0.18;
    f.cyl(f.b.s, tu, y, tv, 0.2, 0.014, C(k, '#5a646e'), 12, 0.2, C(k, '#707a84'));
    f.cyl(f.b.s, tu, y + 0.014, tv, 0.11, 0.004, teal, 10, 0.11, teal);
    if (k.on) f.cyl(f.b.e, tu, y + 0.003, tv, 0.208, 0.008, rgb('#7cf2d0'), 12, 0.208, undefined, 2.9);
    else f.cyl(f.b.s, tu, y + 0.003, tv, 0.208, 0.008, C(k, '#6a7680'), 12, 0.208);
    f.box(f.b.m, tu + 0.16, y + 0.014, tv, 0.02, 0.014, 0.02, C(k, '#e8a428'));
  }
  f.cyl(f.b.m, tu, Y0 + 0.69, tv, 0.008, 0.16, STEEL, 6, 0.004);
  glow(k, tu, Y0 + 0.85, tv, 0.03, 0.03, 0.03, rgb('#ff4a3a'), 2.9);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(f.b.m, -hu * 0.5 + i * hu * 0.5, Y0 + 0.07, hv * 0.1, 0.04, 0.02, 0.04, teal);
    lamps(k, hv * 0.9);
  });
  // delivery drones parked on the landing rings and parcels on the roof
  detail(f, () => {
    const drone = (a: number, y: number, col: RGB): void => {
      const u = tu + Math.cos(a) * 0.156, v = tv + Math.sin(a) * 0.156;
      f.box(f.b.m, u, y, v, 0.012, 0.01, 0.012, STEEL_DK, { noBottom: true });
      f.box(f.b.s, u, y + 0.01, v, 0.05, 0.005, 0.007, col);
      f.box(f.b.s, u, y + 0.0105, v, 0.007, 0.005, 0.05, col);
      for (const [du, dv] of [[-0.025, 0], [0.025, 0], [0, -0.025], [0, 0.025]] as [number, number][]) f.cyl(f.b.s, u + du, y + 0.017, v + dv, 0.011, 0.003, C(k, '#2d3138'), 7);
    };
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) drone(Math.PI / 2 + j * 2.1 + i * 0.7, Y0 + 0.22 + i * 0.18 + 0.014, C(k, j % 2 ? '#e8a428' : '#f4f4ee'));
    for (let i = 0; i < 5; i++) f.box(f.b.s, -hu * 0.68 + i * 0.036, Y0 + 0.07, -hv * 0.34 + (i % 2) * 0.012, 0.028, 0.022 + (i % 3) * 0.006, 0.028, C(k, '#c49a64'), { noBottom: true });
    for (const s2 of [-1, 1]) for (let i = 0; i < 5; i++) f.face(f.b.s, s2 * hu * 0.8, -hv * 0.5 + (i + 0.5) * (hv * 0.9 / 5), s2, 0, -hv * 0.07, hv * 0.07, Y0 + 0.012, Y0 + 0.058, i % 2 ? teal : C(k, '#2f5f9c'), 0, 0.004);
  });
}

/** 26. Parcel sorting hall: wide solar-roofed hall with a glazed conveyor bridge to the inbound dock block. */
function buildParcelSortingHall(lot: Lot): void {
  const k = mk(lot, 3726);
  const { f, hu, hv } = k;
  ground(k, C(k, '#64686c'));
  const wall = C(k, '#e2e0d8'), accent = C(k, '#e87a2c'), teal = C(k, '#1f7a86');
  // sorter hall at the back
  const u0 = -hu * 0.88, u1 = hu * 0.5, v0 = -hv * 0.84, v1 = -hv * 0.1;
  const h = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: C(k, '#9aa0a6') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + h - 0.04, 0.03, teal);
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.016, 0.012, C(k, '#eceae2'));
  for (let i = 0; i < 5; i++) f.flat(f.b.g, u0 + 0.06 + i * ((u1 - u0 - 0.1) / 5), v0 + 0.08, u0 + 0.06 + (i + 0.8) * ((u1 - u0 - 0.1) / 5), v1 - 0.08, Y0 + h + 0.004, C(k, '#2a4670'));
  wins(k, [u0, v0, u1, v1], [1, 3], [Y0 + FLOOR_H * 1.1], { winH: 0.05, bays: 5, office: true });
  // dock block at the front
  const du0 = -hu * 0.7, du1 = hu * 0.8, dv0 = hv * 0.3, dv1 = hv * 0.62;
  f.rbox(f.b.s, du0, dv0, du1, dv1, Y0, FLOOR_H * 1.1, C(k, '#d4d6d4'), { top: C(k, '#9aa0a6') });
  docks(k, dv1, du0 + 0.04, du1 - 0.04, 7, Y0 + 0.012, Y0 + 0.08, C(k, '#4c5560'), accent);
  dockCanopy(k, du0 + 0.04, du1 - 0.04, dv1, 0.052, Y0 + 0.094, accent, wall);
  sawtoothSkylight(k, u0 + 0.08, u1 - 0.08, v0 + 0.08, v1 - 0.08, Y0 + h + 0.006, 2, 0.032, teal);
  if (hu >= 0.8) {
    container(f, hu * 0.72, Y0, -hv * 0.45, false, k.wc(P_CONT[0]));
    container(f, hu * 0.72, Y0 + 0.07, -hv * 0.45, false, k.wc(P_CONT[3]));
  }
  parapet(f, du0, dv0, du1, dv1, Y0 + FLOOR_H * 1.1, 0.014, 0.01, accent);
  // elevated glazed conveyor bridge between the blocks
  const bu = u1 * 0.4;
  f.rbox(f.b.s, bu - 0.04, v1, bu + 0.04, dv0, Y0 + 0.11, 0.012, C(k, '#8a9096'));
  f.rbox(f.b.g, bu - 0.036, v1, bu + 0.036, dv0, Y0 + 0.122, 0.032, dayGlassTint(rgb('#78a4c2'), COOL_LIT, k.on, 0.15), { top: C(k, '#aab0b6'), e: k.on ? 0.18 : 0 });
  for (const su of [-0.036, 0.036]) f.box(f.b.m, bu + su, Y0, (v1 + dv0) / 2, 0.01, 0.11, 0.01, STEEL);
  glow(k, bu, Y0 + 0.16, (v1 + dv0) / 2, 0.02, 0.008, 0.02, rgb('#7cf2d0'));
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.box(f.b.m, -hu * 0.6 + i * 0.12, Y0, hv * 0.8, 0.05, 0.04, 0.1, C(k, i % 2 ? '#e8e4da' : '#e87a2c'));
    lamps(k, hv * 0.92);
  });
  yardFlood(k, hu * 0.86, hv * 0.84, 0.22);
}

/** 27. Rail-mounted gantry terminal: a portal gantry spanning three tracks, a container train and stacks either side. */
function buildRmgRailTerminal(lot: Lot): void {
  const k = mk(lot, 3727);
  const { f, hu, hv } = k;
  ground(k, C(k, '#77797a'));
  for (let i = 0; i < 3; i++) track(k, -hu + 0.04, hu - 0.04, -hv * 0.1 + i * hv * 0.22, Y0 + 0.002);
  // container train on the middle track
  const tv = -hv * 0.1 + hv * 0.22;
  for (let i = 0; i < 3; i++) {
    const uu = -hu * 0.66 + i * 0.22;
    f.box(f.b.m, uu, Y0 + 0.006, tv, 0.2, 0.01, 0.05, STEEL_DK);
    container(f, uu, Y0 + 0.016, tv, true, k.wc(P_CONT[(i * 2 + 1) % 8]));
  }
  f.box(f.b.m, hu * 0.72, Y0 + 0.006, tv, 0.18, 0.05, 0.05, C(k, '#2f5f9c'), { top: C(k, '#e8e4d8') });
  // portal gantry across the tracks
  const gu = hu * 0.1, gv0 = -hv * 0.3, gv1 = hv * 0.52;
  for (const gv of [gv0, gv1]) for (const du of [-0.05, 0.05]) f.box(f.b.m, gu + du, Y0, gv, 0.016, 0.3, 0.016, C(k, '#2f6a9c'));
  f.rbox(f.b.m, gu - 0.06, gv0 - 0.012, gu + 0.06, gv1 + 0.012, Y0 + 0.3, 0.02, C(k, '#2f6a9c'));
  f.box(f.b.m, gu, Y0 + 0.27, (gv0 + gv1) / 2, 0.04, 0.03, 0.04, SAFETY);
  f.box(f.b.m, gu, Y0 + 0.2, (gv0 + gv1) / 2, 0.004, 0.07, 0.004, STEEL_DK);
  glow(k, gu, Y0 + 0.32, gv0, 0.016, 0.014, 0.016, rgb('#ff4a3a'));
  glow(k, gu, Y0 + 0.32, gv1, 0.016, 0.014, 0.016, rgb('#ff4a3a'));
  f.box(f.b.s, gu + 0.075, Y0 + 0.262, gv1 - 0.05, 0.04, 0.04, 0.05, C(k, '#e8e4d8'), { top: C(k, '#2f6a9c') });
  glow(k, gu + 0.075 + 0.021, Y0 + 0.272, gv1 - 0.05, 0.004, 0.02, 0.034, rgb('#ffe6a8'), 0.9);
  for (const [lu2, lv2] of [[-hu * 0.9, -hv * 0.6], [hu * 0.9, -hv * 0.6], [-hu * 0.9, hv * 0.2], [hu * 0.9, hv * 0.2]] as [number, number][]) {
    f.box(f.b.m, lu2, Y0, lv2, 0.008, 0.2, 0.008, STEEL);
    glow(k, lu2, Y0 + 0.2, lv2, 0.03, 0.01, 0.03, rgb('#fff4d6'), 2.9);
  }
  // stacks beside the tracks and an office at the front
  boxes(k, -hu * 0.5, -hv * 0.64, 4, 2, true, 3731);
  boxes(k, hu * 0.4, -hv * 0.64, 4, 3, true, 3735);
  f.rbox(f.b.s, -hu * 0.8, hv * 0.62, -hu * 0.2, hv * 0.84, Y0, 0.07, C(k, '#e4e2da'), { top: C(k, '#8a9096') });
  pane(k, -hu * 0.5, hv * 0.84, 0, 1, -hu * 0.22, hu * 0.22, Y0 + 0.02, Y0 + 0.056, true, 0.004);
  glow(k, hu * 0.4, Y0 + 0.01, hv * 0.8, 0.1, 0.01, 0.01, rgb('#fff2cc'));
  detail(f, () => {
    propForklift(f, hu * 0.3, hv * 0.7, Y0, 1, C(k, '#e8a428'));
    propBollards(f, [[-hu * 0.16, hv * 0.78], [hu * 0.04, hv * 0.78]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, hu * 0.86, hv * 0.84, 0.24);
}

/** 28. Dark-store micro-fulfilment hub: a sleek three-storey block with cargo-bike bays, locker wall and a framed green roof. */
function buildDarkStoreHub(lot: Lot): void {
  const k = mk(lot, 3728);
  const { f, hu, hv } = k;
  ground(k, C(k, '#7a7e80'));
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.74, v1 = hv * 0.3;
  const wall = C(k, '#5c6670'), lime = C(k, '#9ac83a');
  const h = FLOOR_H * 3.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: C(k, '#8a9096') });
  for (const y of [FLOOR_H, FLOOR_H * 2]) f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + y - 0.006, 0.01, lime);
  wins(k, [u0, v0, u1, v1], [0, 1, 2, 3], [Y0 + 0.04, Y0 + FLOOR_H + 0.03, Y0 + FLOOR_H * 2 + 0.03], { winH: 0.05, bays: 8, office: true, wFrac: 0.8 });
  // framed green roof and solar canopy
  const ry = Y0 + h;
  parapet(f, u0, v0, u1, v1, ry, 0.026, 0.016, C(k, '#f0f2ee'));
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, 0, ry, 0.008, C(k, '#5f9a47'), { top: C(k, '#6aa84e') });
  f.quad(f.b.g, [u0 + 0.06, ry + 0.09, v1 - 0.06], [u1 - 0.06, ry + 0.09, v1 - 0.06], [u1 - 0.06, ry + 0.13, 0.02], [u0 + 0.06, ry + 0.13, 0.02], C(k, '#2a4670'));
  for (const [pu, pv] of [[u0 + 0.08, v1 - 0.08], [u1 - 0.08, v1 - 0.08], [u0 + 0.08, 0.04], [u1 - 0.08, 0.04]] as [number, number][]) f.box(f.b.m, pu, ry, pv, 0.01, 0.1 + (pv < 0.1 ? 0.04 : 0), 0.01, STEEL);
  // bike bays and locker wall on the front
  f.face(f.b.s, 0, v1, 0, 1, u0 + 0.05, u0 + 0.5 * (u1 - u0), Y0 + 0.004, Y0 + 0.09, C(k, '#2c3238'), 0, 0.005);
  glow(k, u0 + 0.28 * (u1 - u0) + 0.0, Y0 + 0.092, v1 + 0.008, 0.2 * (u1 - u0), 0.008, 0.006, rgb('#c8f05a'), 2.6);
  for (let i = 0; i < 6; i++) f.face(f.b.s, 0, v1, 0, 1, u0 + 0.6 * (u1 - u0) + i * 0.034, u0 + 0.6 * (u1 - u0) + i * 0.034 + 0.03, Y0 + 0.01, Y0 + 0.09, [lime, C(k, '#e8e4da'), C(k, '#2f9aa6')][i % 3], 0, 0.005);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.m, u0 + 0.1 + i * 0.05, Y0, v1 + 0.07, 0.01, 0.026, 0.06, lime);
    propBollards(f, [[u0 + 0.04, v1 + 0.06], [u1 - 0.04, v1 + 0.06]], Y0, STEEL_DK);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.86, hv * 0.84, 0.22);
}

/** 29. Circuit-board plant: green-clad hall with a roof of HEPA fan-filter modules and scrubber stacks. */
function buildCircuitBoardPlant(lot: Lot): void {
  const k = mk(lot, 3729);
  const { f, hu, hv } = k;
  ground(k, C(k, '#767a7c'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.2;
  const pcb = C(k, '#2f7a52'), gold = C(k, '#d8b04a'), white = C(k, '#eceeec');
  const h = FLOOR_H * 1.8;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, pcb, { top: C(k, '#a8aeb2') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + h - 0.03, 0.02, gold);
  for (let i = 0; i < 9; i++) f.face(f.b.s, 0, v1, 0, 1, u0 + 0.04 + i * ((u1 - u0 - 0.08) / 9), u0 + 0.04 + i * ((u1 - u0 - 0.08) / 9) + 0.01, Y0 + 0.004, Y0 + 0.02, gold, 0, 0.005);
  pane(k, 0, v1, 0, 1, -(u1 - u0) * 0.38, (u1 - u0) * 0.38, Y0 + 0.05, Y0 + 0.1, true, 0.004);
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.02, 0.012, white);
  // HEPA module grid on the clean-room roof
  const ry = Y0 + h;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
    const mu = u0 + 0.1 + i * ((u1 - u0 - 0.2) / 5), mv = v0 + 0.12 + j * ((v1 - v0 - 0.3) / 2);
    f.box(f.b.s, mu, ry, mv, 0.06, 0.03, 0.06, white, { top: C(k, '#b8d6e8') });
  }
  // scrubber stacks
  for (let i = 0; i < 2; i++) f.cyl(f.b.m, u1 - 0.08 - i * 0.1, ry, v0 + 0.08, 0.026, 0.2, C(k, '#c8ccd0'), 8, 0.022, C(k, '#d8dcde'));
  glow(k, u1 - 0.08, ry + 0.2, v0 + 0.08, 0.012, 0.012, 0.012, rgb('#ff4a3a'));
  pipeBridge(k, -hu * 0.52, v1, -hu * 0.52, hv * 0.42, Y0, 0.13, white, pcb);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, -hu * 0.6 + i * 0.1, Y0, hv * 0.46, 0.03, 0.1, C(k, '#d8dcde'), 8, 0.03, C(k, '#e8ecee'));
    propBollards(f, [[-hu * 0.68, hv * 0.56], [-hu * 0.34, hv * 0.56]], Y0, SAFETY);
    lorry(f, hu * 0.5, hv * 0.62, Y0, true, C(k, '#e4e2da'), C(k, '#2f7a52'));
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.22);
  // gold circuit traces down the sides, rear windows and gas bottles
  detail(f, () => {
    for (const s2 of [-1, 1]) for (let i = 0; i < 4; i++) {
      const at = v0 + (v1 - v0) * (0.16 + i * 0.22), x = s2 < 0 ? u0 : u1;
      f.face(f.b.s, x, at, s2, 0, -0.005, 0.005, Y0 + 0.004, Y0 + 0.05 + (i % 2) * 0.03, gold, 0, 0.005);
      f.face(f.b.s, x, at, s2, 0, -0.014, 0.014, Y0 + 0.05 + (i % 2) * 0.03, Y0 + 0.068 + (i % 2) * 0.03, gold, 0, 0.005);
    }
    for (let i = 0; i < 6; i++) pane(k, u0 + 0.08 + i * ((u1 - u0 - 0.16) / 5), v0, 0, -1, -0.024, 0.024, Y0 + 0.05, Y0 + 0.1, true, 0.004);
    drums(f, hu * 0.04, Y0, hv * 0.42, 5, C(k, '#3f8fd0'), true);
    crateStack(f, -hu * 0.16, Y0, hv * 0.58, 3, C(k, '#d8d4c4'));
  });
}

/** 30. Microfactory cell: two-high container cells with open glazed fronts, robot arms, a conveyor and an AGV, under a PV roof of tilted panels. */
function buildMicrofactoryCell(lot: Lot): void {
  const k = mk(lot, 3730);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8d8a'));
  const cols = [C(k, '#e87a2c'), C(k, '#2c9a96'), C(k, '#e8e4da'), C(k, '#2f6a9c')];
  const vA = -hv * 0.2;
  const cw = 0.22, nC = 3;
  const u00 = -hu * 0.62;
  // ground row: cells facing +v with glazed fronts; first-floor row stacked above
  for (let i = 0; i < nC; i++) {
    const uu = u00 + i * cw;
    container(f, uu, Y0, vA, true, cols[i % 4]);
    container(f, uu, Y0 + 0.07, vA, true, cols[(i + 2) % 4]);
    pane(k, uu, vA + 0.035, 0, 1, -0.085, 0.085, Y0 + 0.014, Y0 + 0.056, true, 0.004);
    glow(k, uu, Y0 + 0.058, vA + 0.044, 0.15, 0.004, 0.014, rgb('#7cf2d0'), 2.6);
    // robot arm standing in front of each cell
    f.box(f.b.m, uu, Y0, vA + 0.075, 0.03, 0.02, 0.03, C(k, '#3a424a'));
    f.box(f.b.m, uu, Y0 + 0.02, vA + 0.075, 0.01, 0.07, 0.01, C(k, '#e8742c'));
    f.box(f.b.m, uu, Y0 + 0.09, vA + 0.06, 0.01, 0.01, 0.04, C(k, '#e8742c'));
    glow(k, uu, Y0 + 0.088, vA + 0.044, 0.012, 0.02, 0.012, rgb('#7cf2d0'), 2.9);
  }
  // tilted PV roof over the top row
  const ry = Y0 + 0.14;
  for (let i = 0; i < nC; i++) {
    const uu = u00 + i * cw;
    f.quad(f.b.g, [uu - 0.095, ry + 0.004, vA + 0.034], [uu + 0.095, ry + 0.004, vA + 0.034], [uu + 0.095, ry + 0.05, vA - 0.034], [uu - 0.095, ry + 0.05, vA - 0.034], C(k, '#1f3a5c'));
  }
  // conveyor belt along the cell fronts with an AGV and a pallet
  f.rbox(f.b.s, u00 - 0.11, vA + 0.115, u00 + (nC - 1) * cw + 0.11, vA + 0.14, Y0, 0.012, C(k, '#4a5058'), { top: C(k, '#6c747c') });
  glow(k, (u00 + u00 + (nC - 1) * cw) / 2, Y0 + 0.013, vA + 0.1275, (nC - 1) * cw + 0.18, 0.003, 0.004, rgb('#ffd488'), 2.6);
  f.box(f.b.m, u00 + cw * 0.5, Y0 + 0.014, vA + 0.2, 0.05, 0.02, 0.036, C(k, '#e8a428'));
  glow(k, u00 + cw * 0.5, Y0 + 0.034, vA + 0.2, 0.012, 0.008, 0.012, rgb('#ff4a3a'), 2.9);
  // raw-material cage and a charging kiosk on the right
  f.rbox(f.b.s, hu * 0.5, -hv * 0.5, hu * 0.8, -hv * 0.1, Y0, 0.07, C(k, '#dfe3e2'), { top: C(k, '#8a9096') });
  pane(k, hu * 0.65, -hv * 0.1, 0, 1, -hu * 0.12, hu * 0.12, Y0 + 0.02, Y0 + 0.056, true, 0.004);
  detail(f, () => {
    propPallet(f, hu * 0.7, hv * 0.3, Y0, C(k, '#c49a64'), 2);
    propBollards(f, [[u00 - 0.12, vA + 0.16], [hu * 0.64, vA + 0.16]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.2);
  // cell numbers, parts bins, an extractor duct and a planting strip on the street side
  detail(f, () => {
    for (let i = 0; i < nC; i++) f.face(f.b.s, u00 + i * cw, vA + 0.035, 0, 1, -0.085, 0.085, Y0 + 0.127, Y0 + 0.137, cols[(i + 1) % 4], 0, 0.0075);
    detail(f, () => {
      for (let i = 0; i < 6; i++) f.box(f.b.s, -hu * 0.78 + i * 0.052, Y0, hv * 0.56, 0.038, 0.026, 0.034, cols[i % 4], { top: C(k, '#d9dcda') });
      for (let i = 0; i < nC; i++) {
        f.cyl(f.b.m, u00 + i * cw + 0.055, Y0 + 0.14, vA - 0.052, 0.014, 0.07, C(k, '#aab0b4'), 6, 0.014);
        f.cyl(f.b.m, u00 + i * cw + 0.055, Y0 + 0.21, vA - 0.052, 0.022, 0.009, C(k, '#8a9096'), 6, 0.014);
      }
      f.box(f.b.s, hu * 0.65, Y0 + 0.07, -hv * 0.3, hu * 0.16, 0.024, 0.06, C(k, '#b9bfc2'), { top: C(k, '#d9dcda') });
    });
    bed(f, -hu * 0.8, hv * 0.72, -hu * 0.2, hv * 0.84, Y0, C(k, '#dfe3e2'), C(k, '#5f9a4a'));
    bed(f, hu * 0.14, hv * 0.72, hu * 0.56, hv * 0.84, Y0, C(k, '#dfe3e2'), C(k, '#5f9a4a'));
  });
}

/** 31. Electric freight charging depot: big solar canopy over charge bays, charger posts, battery containers and e-trucks. */
function buildEvFreightDepot(lot: Lot): void {
  const k = mk(lot, 3731);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a9096'));
  const cu0 = -hu * 0.86, cu1 = hu * 0.86, cv0 = -hv * 0.1, cv1 = hv * 0.7;
  const cy = Y0 + 0.22;
  for (let i = 0; i < 4; i++) for (const pv of [cv0 + 0.04, cv1 - 0.04]) f.box(f.b.m, cu0 + 0.05 + i * ((cu1 - cu0 - 0.1) / 3), Y0, pv, 0.014, 0.22, 0.014, STEEL);
  f.quad(f.b.g, [cu0, cy + 0.01, cv1], [cu1, cy + 0.01, cv1], [cu1, cy + 0.05, cv0], [cu0, cy + 0.05, cv0], C(k, '#4a72a8'));
  f.rbox(f.b.s, cu0 - 0.006, cv1 - 0.006, cu1 + 0.006, cv1 + 0.01, cy - 0.004, 0.02, C(k, '#e8ecee'));
  for (let i = 0; i < 4; i++) {
    const uu = cu0 + 0.12 + i * ((cu1 - cu0 - 0.24) / 3);
    f.box(f.b.m, uu, Y0, cv0 + 0.1, 0.014, 0.05, 0.014, C(k, '#e8ecee'));
    glow(k, uu, Y0 + 0.03, cv0 + 0.1 + 0.009, 0.01, 0.03, 0.004, rgb('#7cf2d0'));
    glow(k, uu, Y0, cv0 + 0.3, 0.008, 0.004, 0.3, rgb('#7cf2d0'), 2.6);
    if (i % 2 === 0) lorry(f, uu + 0.07, cv0 + 0.4, Y0, false, k.wc(i ? rgb('#e4e2da') : rgb('#2f7a52')), C(k, '#f0f0ea'));
  }
  glow(k, 0, cy - 0.006, cv1 - 0.03, cu1 - cu0 - 0.1, 0.004, 0.012, rgb('#7cf2d0'), 2.9);
  glow(k, 0, cy - 0.006 + 0.04, cv0 + 0.02, cu1 - cu0 - 0.1, 0.004, 0.012, rgb('#7cf2d0'), 2.9);
  // battery storage containers and an operations pod
  for (let i = 0; i < 3; i++) {
    container(f, -hu * 0.6 + i * 0.22, Y0, -hv * 0.6, true, C(k, '#e8ecee'));
    f.face(f.b.s, -hu * 0.6 + i * 0.22, -hv * 0.6 + 0.036, 0, 1, -0.09, 0.09, Y0 + 0.024, Y0 + 0.034, C(k, '#3d9a5a'), 0, 0.004);
  }
  f.rbox(f.b.s, hu * 0.3, -hv * 0.7, hu * 0.8, -hv * 0.3, Y0, 0.09, C(k, '#dfe3e2'), { top: C(k, '#8a9096') });
  pane(k, hu * 0.55, -hv * 0.3, 0, 1, -hu * 0.2, hu * 0.2, Y0 + 0.03, Y0 + 0.074, true, 0.004);
  litDoor(k, hu * 0.55, -hv * 0.3, 0, 1, hu * 0.22, hu * 0.25, Y0 + 0.012, Y0 + 0.07, 2.5, 0.009);
  f.box(f.b.s, hu * 0.1, Y0, -hv * 0.5, 0.05, 0.04, 0.04, C(k, '#a8b0b8'), { top: C(k, '#c8ced4') });
  pipeBridge(k, -hu * 0.35, -hv * 0.55, -hu * 0.35, cv0 + 0.03, Y0, 0.15, C(k, '#e8ecee'), C(k, '#3d9a5a'));
  detail(f, () => {
    propBollards(f, [[-hu * 0.74, -hv * 0.5], [hu * 0.1, -hv * 0.5]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.22);
  // panel seams on the solar canopy, wheel stops, inverter fins and charging leads
  detail(f, () => {
    for (let i = 1; i < 8; i++) {
      const x = cu0 + ((cu1 - cu0) * i) / 8;
      f.quad(f.b.s, [x - 0.003, cy + 0.0125, cv1], [x + 0.003, cy + 0.0125, cv1], [x + 0.003, cy + 0.0525, cv0], [x - 0.003, cy + 0.0525, cv0], C(k, '#c8d4e0'));
    }
    for (let i = 0; i < 4; i++) {
      const uu = cu0 + 0.12 + i * ((cu1 - cu0 - 0.24) / 3);
      f.box(f.b.s, uu + 0.07, Y0, cv0 + 0.1, 0.08, 0.012, 0.018, SAFETY, { noBottom: true });
      f.box(f.b.s, uu + 0.014, Y0 + 0.008, cv0 + 0.13, 0.006, 0.006, 0.06, C(k, '#24262b'));
    }
    for (let i = 0; i < 7; i++) f.box(f.b.m, hu * 0.34 + i * hu * 0.07, Y0 + 0.09, -hv * 0.5, 0.008, 0.018, hv * 0.28, C(k, '#aab4bc'), { noBottom: true });
    rail(f, -hu * 0.88, hu * 0.1, Y0, -hv * 0.86, STEEL);
  });
}

/** 32. Flat-pack panel furniture plant: timber-banded hall with a cyclone dust silo, ducts and stacked cartons at the dock. */
function buildFlatPackPlant(lot: Lot): void {
  const k = mk(lot, 3732);
  const { f, hu, hv } = k;
  ground(k, C(k, '#767a78'));
  const u0 = -hu * 0.88, u1 = hu * 0.3, v0 = -hv * 0.8, v1 = hv * 0.16;
  const white = C(k, '#e8ecea'), timber = C(k, '#b8844c');
  const h = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: C(k, '#a8aeb2') });
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + 0.02, 0.05, timber);
  f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + h - 0.05, 0.03, timber);
  docks(k, v1, u0 + 0.05, u1 - 0.05, 4, Y0 + 0.08, Y0 + 0.14, C(k, '#4c5560'), C(k, '#3a7a8c'));
  wins(k, [u0, v0, u1, v1], [1, 3], [Y0 + 0.088], { winH: 0.06, bays: 4, office: true });
  dockCanopy(k, u0 + 0.05, u1 - 0.05, v1, 0.05, Y0 + 0.154, C(k, '#3a7a8c'), white);
  parapet(f, u0, v0, u1, v1, Y0 + h, 0.016, 0.01, white);
  sawtoothSkylight(k, u0 + 0.08, u1 - 0.08, v0 + 0.08, v1 - 0.08, Y0 + h + 0.002, 3, 0.036, timber);
  // dust cyclone silo with ducting
  const su = hu * 0.62, sv = -hv * 0.3;
  f.cyl(f.b.s, su, Y0 + 0.12, sv, 0.07, 0.24, C(k, '#d8dcdc'), 10, 0.07, C(k, '#e8ecec'));
  f.cyl(f.b.s, su, Y0, sv, 0.015, 0.12, C(k, '#a0a6aa'), 8, 0.07);
  f.rbox(f.b.m, u1, sv - 0.012, su - 0.07, sv + 0.012, Y0 + h * 0.8, 0.024, C(k, '#9aa2a8'));
  f.cyl(f.b.m, su, Y0 + 0.36, sv, 0.012, 0.1, STEEL, 6, 0.012);
  glow(k, su, Y0 + 0.47, sv, 0.016, 0.016, 0.016, rgb('#ff4a3a'));
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) f.box(f.b.s, hu * 0.46 + c * 0.075, Y0 + r * 0.04, hv * 0.46, 0.07, 0.04, 0.05, C(k, '#c49a64'), { top: C(k, '#d6ae78') });
  detail(f, () => {
    lorry(f, -hu * 0.4, hv * 0.62, Y0, false, C(k, '#e4e2da'), C(k, '#3a7a8c'));
    propBollards(f, [[su - 0.09, sv + 0.09], [su + 0.09, sv + 0.09]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.88, hv * 0.84, 0.22);
}

/** 33. Grain bunker store: long barrel-roofed flat store with an overhead conveyor gallery and a bucket-elevator tower. */
function buildGrainBunkerStore(lot: Lot): void {
  const k = mk(lot, 3733);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8a7a'));
  const u0 = -hu * 0.88, u1 = hu * 0.34, v0 = -hv * 0.74, v1 = hv * 0.04;
  const conc = C(k, '#c4c0b0'), roofC = C(k, '#9aa4ac'), red = C(k, '#a8432f');
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.09, conc, { top: conc });
  f.barrelU(f.b.m, u0, u1, v0, v1, Y0 + 0.09, 0.12, roofC, 10, 0, shade(conc, 0.92));
  for (let i = 0; i < 5; i++) {
    const uu = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 4);
    barrelRibU(f, f.b.m, uu - 0.006, uu + 0.006, v0, v1, Y0 + 0.09, 0.12, shade(roofC, 0.75), 10, 0.006, -0.002);
  }
  for (let i = 0; i < 3; i++) {
    f.face(f.b.s, 0, v1, 0, 1, u0 + 0.1 + i * 0.18, u0 + 0.2 + i * 0.18, Y0 + 0.004, Y0 + 0.08, C(k, '#4c5560'), 0, 0.005);
    litDoor(k, 0, v1, 0, 1, u0 + 0.11 + i * 0.18, u0 + 0.19 + i * 0.18, Y0 + 0.03, Y0 + 0.076, 2.5, 0.009);
  }
  // bucket elevator tower and inclined conveyor gallery
  const tu = u1 + 0.1, tv = -hv * 0.3;
  f.rbox(f.b.s, tu - 0.05, tv - 0.05, tu + 0.05, tv + 0.05, Y0, 0.42, red, { top: shade(red, 0.8) });
  f.rbox(f.b.s, tu - 0.06, tv - 0.06, tu + 0.06, tv + 0.06, Y0 + 0.42, 0.06, C(k, '#d8d4c4'));
  pane(k, tu, tv + 0.05, 0, 1, -0.02, 0.02, Y0 + 0.2, Y0 + 0.3, true, 0.004);
  f.quad(f.b.m, [tu - 0.018, Y0 + 0.38, tv + 0.05], [tu - 0.018, Y0 + 0.04, hv * 0.4], [tu + 0.018, Y0 + 0.04, hv * 0.4], [tu + 0.018, Y0 + 0.38, tv + 0.05], C(k, '#8a929a'));
  f.rbox(f.b.s, tu - 0.03, hv * 0.4, tu + 0.03, hv * 0.52, Y0, 0.03, C(k, '#8a8478'), { top: C(k, '#6a665c') });
  glow(k, tu, Y0 + 0.49, tv, 0.024, 0.024, 0.024, rgb('#ff4a3a'));
  for (let i = 0; i < 3; i++) glow(k, u0 + 0.15 + i * 0.18, Y0 + 0.088, v1 + 0.012, 0.07, 0.008, 0.01, AMBER);
  glow(k, tu + 0.022, Y0 + 0.2, (tv + 0.05 + hv * 0.4) / 2, 0.008, 0.02, 0.02, rgb('#ffe6a8'), 2.9);
  glow(k, tu + 0.022, Y0 + 0.3, tv + 0.1, 0.008, 0.02, 0.02, rgb('#ffe6a8'), 2.9);
  detail(f, () => {
    lorry(f, -hu * 0.3, hv * 0.5, Y0, true, C(k, '#d8b050'), C(k, '#a8432f'));
    propBollards(f, [[tu - 0.05, hv * 0.56], [tu + 0.05, hv * 0.56]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.86, hv * 0.84, 0.22);
  // a weigh hut, spilt grain, conveyor trestles and filled sacks
  detail(f, () => {
    const hx = -hu * 0.78, hz = hv * 0.26;
    f.rbox(f.b.s, hx - 0.045, hz - 0.035, hx + 0.045, hz + 0.035, Y0, 0.064, C(k, '#e4dcc4'));
    f.gable(f.b.s, hx, Y0 + 0.064, hz, 0.09, 0.07, 0.032, red, true, 0.008);
    pane(k, hx, hz + 0.035, 0, 1, -0.022, 0.022, Y0 + 0.024, Y0 + 0.05, true, 0.004);
    const za = tv + 0.05, zb = hv * 0.4;
    for (const t of [0.3, 0.62]) for (const du of [-0.016, 0.016]) f.box(f.b.m, tu + du, Y0, za + (zb - za) * t, 0.007, 0.34 - 0.34 * t + 0.03, 0.007, STEEL_DK, { noBottom: true });
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, hu * 0.68 + (i % 2) * 0.05, Y0, hv * 0.16 + i * 0.075, 0.042 - i * 0.006, 0.036 - i * 0.005, C(k, '#d9b45a'), 9, 0.003);
    sacks(f, u0 + 0.14, Y0, v1 + 0.07, 5, C(k, '#e6dcc2'));
    sacks(f, u0 + 0.38, Y0, v1 + 0.07, 3, C(k, '#d9c89e'));
  });
}

/** 34. Battery-swap service station: tilted canopy over a glazed robotic bay, stocked pack racks and a green charge wall. */
function buildBatterySwapStation(lot: Lot): void {
  const k = mk(lot, 3734);
  const { f, hu, hv } = k;
  ground(k, C(k, '#868a8e'));
  const u0 = -hu * 0.7, u1 = hu * 0.7, v0 = -hv * 0.7, v1 = hv * 0.1;
  const white = C(k, '#ecefee'), green = C(k, '#2fae6a');
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.14, white, { top: C(k, '#aab0b4') });
  pane(k, 0, v1, 0, 1, -(u1 - u0) * 0.3, (u1 - u0) * 0.3, Y0 + 0.02, Y0 + 0.12, true, 0.004);
  for (let i = 0; i < 4; i++) f.box(f.b.s, -(u1 - u0) * 0.22 + i * (u1 - u0) * 0.15, Y0 + 0.03, v1 + 0.012, 0.05, 0.012, 0.018, green, { top: shade(green, 1.2) });
  glow(k, 0, Y0 + 0.14 - 0.012, v1 + 0.01, (u1 - u0) * 0.62, 0.006, 0.006, rgb('#7cf2d0'), 2.6);
  f.rbox(f.b.s, u1 - 0.1, v0 + 0.1, u1 + 0.0, v1 - 0.1, Y0 + 0.14, 0.06, green, { top: shade(green, 1.15) });
  // tilted canopy over the entry lane
  const cy = Y0 + 0.22;
  for (const pu of [-hu * 0.6, hu * 0.6]) f.box(f.b.m, pu, Y0, hv * 0.62, 0.012, 0.22, 0.012, STEEL);
  f.quad(f.b.s, [-hu * 0.7, cy, hv * 0.7], [hu * 0.7, cy, hv * 0.7], [hu * 0.7, cy + 0.06, v1], [-hu * 0.7, cy + 0.06, v1], white);
  f.rbox(f.b.s, -hu * 0.7, hv * 0.7 - 0.01, hu * 0.7, hv * 0.7 + 0.01, cy - 0.012, 0.012, green);
  glow(k, 0, cy - 0.014, hv * 0.4, hu * 1.2, 0.004, 0.02, rgb('#fff2cc'), 2.6);
  // robot arm and glowing lane lines in the swap bay
  const ra = hu * 0.32, rv = hv * 0.42;
  f.box(f.b.m, ra, Y0, rv, 0.034, 0.03, 0.034, C(k, '#3a424a'));
  f.box(f.b.m, ra, Y0 + 0.03, rv, 0.012, 0.09, 0.012, C(k, '#e8742c'));
  f.box(f.b.m, ra - 0.04, Y0 + 0.12, rv, 0.09, 0.012, 0.012, C(k, '#e8742c'));
  glow(k, ra - 0.09, Y0 + 0.112, rv, 0.014, 0.028, 0.014, rgb('#7cf2d0'), 2.9);
  for (const sx of [-1, 1]) glow(k, sx * hu * 0.24, Y0, hv * 0.4, 0.008, 0.004, hv * 0.5, rgb('#7cf2d0'), 2.6);
  detail(f, () => {
    car(f, 0, hv * 0.4, false, C(k, '#2f4a7a'));
    for (let i = 0; i < 3; i++) f.box(f.b.s, -hu * 0.4 + i * 0.07, Y0, hv * 0.8, 0.05, 0.03, 0.04, C(k, '#d4d8da'));
    propBollards(f, [[-hu * 0.66, hv * 0.72], [hu * 0.66, hv * 0.72]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, -hu * 0.84, hv * 0.84, 0.2);
  // side service doors, battery cabinets with status lamps, a price post and planting
  detail(f, () => {
    for (const s of [-1, 1]) {
      const x = s < 0 ? u0 : u1;
      for (const dv of [0.3, 0.68]) f.face(f.b.s, x, v0 + (v1 - v0) * dv, s, 0, -0.045, 0.045, Y0, Y0 + 0.085, C(k, '#9aa2a8'), 0, 0.004);
      for (const dv of [0.3, 0.68]) doorTrim(f, x, v0 + (v1 - v0) * dv, s, 0, 0.045, Y0, Y0 + 0.085, 0.004, { trim: green, step: false });
      pane(k, x, v0 + (v1 - v0) * 0.49, s, 0, -0.014, 0.014, Y0 + 0.095, Y0 + 0.125, true);
    }
    detail(f, () => {
      for (let i = 0; i < 4; i++) {
        f.box(f.b.s, -hu * 0.82, Y0, -hv * 0.3 + i * 0.075, 0.05, 0.072, 0.055, C(k, '#dfe3e2'), { top: C(k, '#8a9096') });
        f.face(f.b.s, -hu * 0.82 + 0.025, -hv * 0.3 + i * 0.075, 1, 0, -0.018, 0.018, Y0 + 0.048, Y0 + 0.058, green, 0, 0.0035);
      }
      f.box(f.b.m, hu * 0.82, Y0, hv * 0.62, 0.012, 0.11, 0.012, STEEL);
      f.box(f.b.s, hu * 0.82, Y0 + 0.11, hv * 0.62, 0.07, 0.055, 0.018, green, { top: shade(green, 1.25) });
      f.face(f.b.s, hu * 0.82, hv * 0.62 + 0.009, 0, 1, -0.024, 0.024, Y0 + 0.13, Y0 + 0.148, C(k, '#f2f6f4'), 0, 0.0035);
    });
    roofBits(f, u0, v0, u1 - 0.12, v1, Y0 + 0.14, C(k, '#c4cacd'));
    bed(f, -hu * 0.86, v0 - 0.09, hu * 0.3, v0 - 0.035, Y0, C(k, '#d9dcda'), C(k, '#5f9a4a'));
  });
}

/** 35. Stacked-container pop-up warehouse: a ring of 1-3 high containers around a timber deck, a half-open tarp awning and dock lights. */
function buildContainerPopupStore(lot: Lot): void {
  const k = mk(lot, 3735);
  const { f, hu, hv } = k;
  ground(k, C(k, '#8a8478'));
  const pk = (i: number): RGB => k.wc(P_CONT[(i * 5 + 2) % 8]);
  // back row 3 high, side rows 2 high, front row 1 high with gaps for doors
  for (let i = 0; i < 4; i++) for (let r = 0; r < 3; r++) container(f, -hu * 0.62 + i * 0.22, Y0 + r * 0.07, -hv * 0.62, true, pk(i + r));
  for (let i = 0; i < 2; i++) for (let r = 0; r < 2; r++) {
    container(f, -hu * 0.8, Y0 + r * 0.07, -hv * 0.3 + i * 0.22, false, pk(i + r + 3));
    container(f, hu * 0.46, Y0 + r * 0.07, -hv * 0.3 + i * 0.22, false, pk(i + r + 5));
  }
  for (const i of [0, 2]) container(f, -hu * 0.62 + i * 0.22 + 0.1, Y0, hv * 0.46, true, pk(i + 7));
  // deck inside the ring
  f.rbox(f.b.s, -hu * 0.7, -hv * 0.5, hu * 0.36, hv * 0.28, Y0, 0.012, C(k, '#a58a64'), { top: C(k, '#bda27a') });
  // half-open canvas awning over the front half only, sloping down to the front
  const ty = Y0 + 0.17;
  for (const [pu, pv] of [[-hu * 0.66, hv * 0.24], [hu * 0.32, hv * 0.24], [-hu * 0.66, -hv * 0.12], [hu * 0.32, -hv * 0.12]] as [number, number][]) f.box(f.b.m, pu, Y0 + 0.012, pv, 0.012, pv > 0 ? 0.14 : 0.17, 0.012, STEEL);
  f.quad(f.b.s, [-hu * 0.7, ty - 0.03, hv * 0.28], [hu * 0.36, ty - 0.03, hv * 0.28], [hu * 0.36, ty, -hv * 0.14], [-hu * 0.7, ty, -hv * 0.14], C(k, '#d9a050'));
  for (let i = 0; i < 6; i++) glow(k, -hu * 0.62 + i * ((hu * 0.9) / 5), ty - 0.03 - 0.014, hv * 0.2, 0.012, 0.012, 0.012, rgb('#ffcf80'));
  // dock lights on the container fronts and a lit office door
  for (const i of [0, 2]) glow(k, -hu * 0.62 + i * 0.22 + 0.1, Y0 + 0.076, hv * 0.46 + 0.04, 0.05, 0.008, 0.008, rgb('#ffcf80'), 2.9);
  glow(k, -hu * 0.62 + 0.33, Y0 + 0.215, -hv * 0.62 + 0.04, 0.12, 0.008, 0.008, rgb('#ffcf80'), 2.9);
  detail(f, () => {
    propPallet(f, -hu * 0.2, -hv * 0.3, Y0 + 0.012, C(k, '#c49a64'), 2);
    propForklift(f, hu * 0.1, -hv * 0.4, Y0 + 0.012, 1, C(k, '#e8a428'));
    propBollards(f, [[-hu * 0.14, hv * 0.66], [hu * 0.14, hv * 0.66]], Y0, SAFETY);
    lamps(k, hv * 0.92);
  });
  yardFlood(k, hu * 0.84, hv * 0.84, 0.2);
  // cafe tables on the deck, planters and stacked goods: a shop made of containers
  detail(f, () => {
    for (const [u, v] of [[-hu * 0.46, hv * 0.08], [hu * 0.08, hv * 0.12]] as [number, number][]) {
      f.cyl(f.b.m, u, Y0 + 0.012, v, 0.004, 0.03, STEEL, 6);
      f.cyl(f.b.s, u, Y0 + 0.042, v, 0.026, 0.006, C(k, '#f2ead6'), 9);
      for (const du of [-0.042, 0.042]) f.box(f.b.s, u + du, Y0 + 0.012, v, 0.018, 0.022, 0.018, C(k, '#c8553a'), { noBottom: true });
    }
    bed(f, -hu * 0.72, hv * 0.68, -hu * 0.3, hv * 0.76, Y0, C(k, '#d9d3c2'), C(k, '#5f9a4a'));
    bed(f, hu * 0.28, hv * 0.68, hu * 0.68, hv * 0.76, Y0, C(k, '#d9d3c2'), C(k, '#5f9a4a'));
    crateStack(f, -hu * 0.56, Y0 + 0.012, -hv * 0.36, 4, C(k, '#b98a55'));
    drums(f, hu * 0.82, Y0, -hv * 0.62, 4, C(k, '#2f7a8c'), false);
  });
}

/* ========================================================================================== */

export const IND_LOGISTICS_CATALOG: readonly ComIndVariantEntry[] = [
  // Age I (10)
  { name: 'hanseaticHoistStorehouse', label: 'Hanseatic Crow-Step Hoist Storehouse', style: 'Hanseatic Merchant Store', fn: buildHanseaticStorehouse, structures: ['warehouse', 'granary'], minEra: 1 },
  { name: 'cruckTitheBarn', label: 'Thatched Cruck-Frame Tithe Barn', style: 'Medieval Tithe Barn', fn: buildTitheBarn, structures: ['warehouse', 'granary'], minEra: 1 },
  { name: 'staddleStoneGranary', label: 'Stone Granary on Staddle Stones', style: 'Rat-Proof Farm Granary', fn: buildStaddleGranary, structures: ['granary'], minEra: 1 },
  { name: 'millPondClapboardGranary', label: 'Mill-Pond Clapboard Granary', style: 'Weatherboard Water-Mill Store', fn: buildMillPondGranary, structures: ['granary', 'warehouse'], minEra: 1 },
  { name: 'woolStapleArcadeHall', label: 'Cotswold Wool Staple Arcade Hall', style: 'Wool-Trade Staple Hall', fn: buildWoolStapleHall, structures: ['warehouse'], minEra: 1 },
  { name: 'carpenterTimberStackShop', label: "Carpenter's Shop with Timber Stacks", style: 'Half-Timbered Joinery', fn: buildCarpenterShop, structures: ['workshop'], minEra: 1 },
  { name: 'blacksmithStoneForge', label: "Blacksmith's Stone Forge", style: 'Village Smithy', fn: buildBlacksmithForge, structures: ['workshop'], minEra: 1 },
  { name: 'wheelwrightOpenYard', label: "Wheelwright's Open-Fronted Yard", style: 'Cartwright Shed', fn: buildWheelwrightYard, structures: ['workshop', 'furniture_mill'], minEra: 1 },
  { name: 'chairmakerLogYardMill', label: "Chair-Maker's Mill & Log Yard", style: 'Pole-Lathe Timber Mill', fn: buildChairmakerLogYard, structures: ['furniture_mill', 'workshop'], minEra: 1 },
  { name: 'treadwheelQuayStore', label: 'Treadwheel-Crane Quay Warehouse', style: 'Medieval Quayside Store', fn: buildTreadwheelQuayStore, structures: ['warehouse'], minEra: 1 },
  // Age II (13)
  { name: 'tobaccoAuctionWarehouse', label: 'Louvred Tobacco Auction Warehouse', style: 'Tobacco Trade Store', fn: buildTobaccoWarehouse, structures: ['warehouse'], minEra: 2 },
  { name: 'cottonGantryWarehouse', label: 'Cotton Bale Warehouse with Gantry', style: 'Cotton Exchange Store', fn: buildCottonGantryStore, structures: ['warehouse', 'freight_depot'], minEra: 2 },
  { name: 'railGoodsShedSiding', label: 'Rail-Served Goods Shed & Siding', style: 'Railway Goods Yard', fn: buildRailGoodsShed, structures: ['freight_depot', 'warehouse'], minEra: 2 },
  { name: 'busCoachVaultDepot', label: 'Barrel-Vault Bus & Coach Depot', style: 'Motor Bus Garage', fn: buildBusCoachDepot, structures: ['logistics_hub', 'freight_depot'], minEra: 3 },
  { name: 'victorianTramCarShed', label: 'Victorian Tram Car Shed', style: 'Tramway Depot', fn: buildTramDepotShed, structures: ['freight_depot', 'logistics_hub'], minEra: 2 },
  { name: 'truckStopFuelCanopy', label: 'Truck Stop with Fuel Canopy', style: 'Highway Truck Stop', fn: buildTruckStopCanopy, structures: ['logistics_hub', 'freight_depot'], minEra: 3 },
  { name: 'rtgContainerStackYard', label: 'Rubber-Tyred Gantry Container Yard', style: 'Container Stack Yard', fn: buildRtgContainerYard, structures: ['logistics_hub', 'freight_depot'], minEra: 3 },
  { name: 'dualApronCrossDock', label: 'Dual-Apron Cross-Dock Terminal', style: 'Two-Sided Dock Terminal', fn: buildDualApronCrossDock, structures: ['logistics_hub'], minEra: 3 },
  { name: 'rampRepairGarage', label: 'Tiled Repair Garage with Service Ramp', style: 'Streamline Garage', fn: buildRampRepairGarage, structures: ['workshop'], minEra: 3 },
  { name: 'sawtoothMakerSpace', label: 'Sawtooth Maker Space with Container Annex', style: 'North-Light Maker Hall', fn: buildSawtoothMakerSpace, structures: ['workshop', 'furniture_mill'], minEra: 3 },
  { name: 'upholsteryLoftWorks', label: 'Brick Upholstery Loft Works', style: 'Furniture Trade Loft', fn: buildUpholsteryWorks, structures: ['furniture_mill'], minEra: 2 },
  { name: 'bentwoodChairFactory', label: 'Bentwood Chair Factory with Chimney', style: 'Steam-Bent Furniture Works', fn: buildBentwoodChairFactory, structures: ['furniture_mill', 'workshop'], minEra: 2 },
  { name: 'ammoniaColdStore', label: 'Ammonia-Era Brick Cold Store', style: 'Insulated Cold Store', fn: buildAmmoniaColdStore, structures: ['warehouse', 'logistics_hub'], minEra: 3 },
  // Age III (12)
  { name: 'rackingGlassWarehouse', label: 'Racking-Glass Distribution Warehouse', style: 'Showcase Rack Warehouse', fn: buildRackingGlassWarehouse, structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'droneHubTower', label: 'Drone Hub Landing Tower', style: 'Aerial Delivery Hub', fn: buildDroneHubTower, structures: ['logistics_hub'], minEra: 5 },
  { name: 'parcelSortingBridgeHall', label: 'Parcel Sorting Hall with Conveyor Bridge', style: 'Parcel Sort Centre', fn: buildParcelSortingHall, structures: ['logistics_hub', 'warehouse'], minEra: 4 },
  { name: 'rmgRailTerminal', label: 'Rail-Mounted Gantry Intermodal Terminal', style: 'Intermodal Rail Terminal', fn: buildRmgRailTerminal, structures: ['freight_depot', 'logistics_hub'], minEra: 4 },
  { name: 'darkStoreCargoBikeHub', label: 'Dark-Store Cargo-Bike Micro Hub', style: 'Urban Micro-Fulfilment', fn: buildDarkStoreHub, structures: ['logistics_hub', 'warehouse'], minEra: 5 },
  { name: 'circuitBoardCleanPlant', label: 'Circuit-Board Plant with Clean-Room Roof', style: 'PCB Assembly Plant', fn: buildCircuitBoardPlant, structures: ['electronics_plant'], minEra: 4 },
  { name: 'microfactoryContainerCell', label: 'Container Microfactory Robot Cell', style: 'Modular Microfactory', fn: buildMicrofactoryCell, structures: ['workshop', 'electronics_plant'], minEra: 5 },
  { name: 'evFreightChargingDepot', label: 'Electric Freight Charging Depot', style: 'E-Truck Charging Yard', fn: buildEvFreightDepot, structures: ['freight_depot', 'logistics_hub'], minEra: 5 },
  { name: 'flatPackPanelPlant', label: 'Flat-Pack Panel Furniture Plant', style: 'Panel Furniture Factory', fn: buildFlatPackPlant, structures: ['furniture_mill'], minEra: 4 },
  { name: 'grainBunkerGalleryStore', label: 'Grain Bunker Store with Conveyor Gallery', style: 'Bulk Grain Store', fn: buildGrainBunkerStore, structures: ['granary'], minEra: 4 },
  { name: 'batterySwapStation', label: 'Battery-Swap Robotic Service Station', style: 'EV Swap Workshop', fn: buildBatterySwapStation, structures: ['workshop'], minEra: 5 },
  { name: 'containerPopupWarehouse', label: 'Stacked-Container Pop-Up Warehouse', style: 'Container Village Store', fn: buildContainerPopupStore, structures: ['warehouse', 'workshop'], minEra: 4 },
];
