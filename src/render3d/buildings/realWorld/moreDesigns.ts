/**
 * Looks modelled on real buildings, mostly for homes, shops, industry and the early ages:
 * trulli (Alberobello), House of the Vettii (Pompeii), the Parthenon (Athens), the Great Mosque of Djenne, the
 * Grand Bazaar (Istanbul), the Fagus Factory (Alfeld), the Speicherstadt (Hamburg), Battersea Power Station and the
 * Petronas Towers, GUM, the Hofbrauhaus and Trellick Tower.
 *
 * Massing, roofs, chimneys and spires are drawn at every zoom; frames, ribs and props go through detail().
 * Randomness comes only from lot.r(570) (expanded with hash01(.., 571)). Nothing is emissive when the lot is dark or
 * boarded. Stacked faces are at least 0.002 apart.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { archFace } from '../heroKit.ts';
import {
  Frame,
  Lot,
  P,
  RGB,
  V3,
  barrelRibU,
  bench,
  detail,
  hash01,
  lampPost,
  mix,
  pad,
  parapet,
  rgb,
  shade,
  smokePuffs,
  steppedGable,
  weatherCol,
} from '../kit.ts';
import { Pt2, emitLoft, emitStrut, regularRing } from '../world/shared.ts';
import type { RealWorldDesign } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Top of the ground pad: everything stands on this. */
const Y = 0.008;
const BOARD = rgb('#5b4a3a');
const GLASS = rgb('#46586a');
const WARM = rgb('#ffd48a');
const DARK_DOOR = rgb('#3b2a1e');

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  area: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  col: (hex: string) => RGB;
  rnd: (k: number) => number;
}

function ctx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const base = Math.floor(lot.r(570) * 1e6);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    area: lot.w * lot.h,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc,
    col: (hex: string): RGB => wc(rgb(hex)),
    rnd: (k: number): number => hash01(base, k, 571),
  };
}

/** The same lot seen from its side, so a long building can be authored along one fixed axis. */
function turned(c: Ctx): Ctx {
  const o = c.f;
  return { ...c, f: new Frame(o.b, o.cx, o.cz, o.y0, o.rot + 1), hu: c.hv, hv: c.hu };
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

function ground(c: Ctx, col: RGB): void {
  pad(c.f, -c.hu + 0.015, -c.hv + 0.015, c.hu - 0.015, c.hv - 0.015, col);
}

/** One window pane on a vertical plane: glows on some lit lots, boarded on dead ones. `k` picks its night schedule. */
function pane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, k: number, off = 0.004, day: RGB = GLASS): void {
  if (c.boarded) c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(shade(BOARD, 0.85 + 0.3 * c.rnd(k))), 0, off);
  else if (c.lit > 0 && c.rnd(k) < c.lit * 0.7) c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, mix(day, WARM, 0.14), 0.34 + 0.36 * c.rnd(k + 7001), off);
  else c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, day, 0, off);
}

/** Round-headed window. */
function arch(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, k: number, off = 0.004, day: RGB = GLASS, seg = 4): void {
  if (c.boarded) archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, c.wc(shade(BOARD, 0.85 + 0.3 * c.rnd(k))), 0, off, seg);
  else if (c.lit > 0 && c.rnd(k) < c.lit * 0.7) archFace(c.f, c.e, cu, cv, nu, nv, t, hw, y0, y1, mix(day, WARM, 0.14), 0.34 + 0.36 * c.rnd(k + 7001), off, seg);
  else archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, day, 0, off, seg);
}

/** Doorway: a dim warm spill when the lot is powered, planked over when dead. */
function door(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, off = 0.005, round = true): void {
  const col = c.boarded ? c.wc(BOARD) : c.lit > 0 ? mix(DARK_DOOR, WARM, 0.35) : DARK_DOOR;
  const bat = !c.boarded && c.lit > 0 ? c.e : c.s;
  const e = !c.boarded && c.lit > 0 ? 0.34 : 0;
  if (round) archFace(c.f, bat, cu, cv, nu, nv, t, hw, y0, y1, col, e, off);
  else c.f.face(bat, cu, cv, nu, nv, t - hw, t + hw, y0, y1, col, e, off);
}

/** Small lamp: glows on powered lots, dull glass otherwise. */
function lantern(c: Ctx, u: number, y: number, v: number, sz = 0.016): void {
  if (c.lit > 0) c.f.box(c.e, u, y, v, sz, sz * 1.3, sz, rgb('#ffcf7a'), { e: 0.75 });
  else c.f.box(c.s, u, y, v, sz, sz * 1.3, sz, rgb('#76736c'));
}

interface Side {
  d: number;
  nu: number;
  nv: number;
  cu: number;
  cv: number;
  w: number;
}

/** The four wall planes of a rect: 0 front (+v), 1 right (+u), 2 back, 3 left. */
function sidesOf(u0: number, v0: number, u1: number, v1: number): Side[] {
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  return [
    { d: 0, nu: 0, nv: 1, cu: um, cv: v1, w: u1 - u0 },
    { d: 1, nu: 1, nv: 0, cu: u1, cv: vm, w: v1 - v0 },
    { d: 2, nu: 0, nv: -1, cu: um, cv: v0, w: u1 - u0 },
    { d: 3, nu: -1, nv: 0, cu: u0, cv: vm, w: v1 - v0 },
  ];
}

/** Box standing proud of a wall plane: tangent offset t, width w, projecting `depth`. */
function proud(c: Ctx, sd: Side, t: number, w: number, depth: number, y: number, h: number, col: RGB, top?: RGB, bat: GeoBatch = c.s): void {
  const u = sd.cu + sd.nv * t + (sd.nu * depth) / 2;
  const v = sd.cv - sd.nu * t + (sd.nv * depth) / 2;
  c.f.box(bat, u, y, v, sd.nu === 0 ? w : depth, h, sd.nu === 0 ? depth : w, col, top ? { top } : {});
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Sub-rect [s0,s1] x [t0,t1] of the planar facet a-b-cc-d (wound outwards), floated `off` along its normal. */
function onFacet(f: Frame, bat: GeoBatch, a: V3, b: V3, cc: V3, d: V3, s0: number, s1: number, t0: number, t1: number, col: RGB, e = 0, off = 0.003): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  const at = (s: number, t: number): V3 => {
    const p = lerp3(lerp3(a, b, s), lerp3(d, cc, s), t);
    return [p[0] + (nx / len) * off, p[1] + (ny / len) * off, p[2] + (nz / len) * off];
  };
  f.quad(bat, at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1), col, e);
}

/** Flat triangular gable end facing +v (dir 1) or -v (dir -1). */
function gableEndV(f: Frame, bat: GeoBatch, u0: number, u1: number, v: number, y: number, h: number, dir: 1 | -1, col: RGB): void {
  const um = (u0 + u1) / 2;
  if (dir > 0) f.tri(bat, [u0, y, v], [u1, y, v], [um, y + h, v], col);
  else f.tri(bat, [u1, y, v], [u0, y, v], [um, y + h, v], col);
}

/** Planks nailed across a front opening on dead lots. */
function planks(c: Ctx, v: number, halfW: number, y: number, n = 3): void {
  if (!c.boarded) return;
  for (let i = 0; i < n; i++) c.f.box(c.s, (c.rnd(900 + i) - 0.5) * 0.02, y + i * 0.032, v, halfW * 2, 0.012, 0.007, c.wc(BOARD));
}

/* ------------------------------------------------------------------------------------------ */
/* Trulli, Alberobello: whitewashed cells under dry-stone cones with white pinnacles           */
/* ------------------------------------------------------------------------------------------ */
function trullo(c: Ctx, u: number, v: number, a: number, k: number): void {
  const { f, s } = c;
  const white = c.col('#f2eee3');
  const stone = [c.col('#8f897b'), c.col('#807a6d'), c.col('#736e63')];
  const wallH = 0.085 + a * 0.12;
  const roofH = a * (0.8 + c.rnd(k) * 0.18);
  f.rbox(s, u - a / 2, v - a / 2, u + a / 2, v + a / 2, Y, wallH, white, { top: c.col('#aaa393') });
  const n = 10;
  const ring = (r: number): Pt2[] => regularRing(n, r, r, Math.PI / 2 + Math.PI / n, u, v);
  const R = a * 0.535;
  const courses: [number, number, number][] = [
    // each course is steeper-sided than the one above: a gently swelling cone, and no two faces share a plane
    [R, R * 0.8, 0.36],
    [R * 0.825, R * 0.5, 0.34],
    [R * 0.525, R * 0.17, 0.3],
  ];
  let y = Y + wallH;
  courses.forEach(([r0, r1, frac], i) => {
    emitLoft(f, s, ring(r0), ring(r1), y, y + roofH * frac, stone[i], undefined, 0, false);
    y += roofH * frac;
  });
  // limewashed collar and the carved stone pinnacle
  f.cyl(s, u, y - 0.008, v, R * 0.19, 0.03, white, 8);
  f.cyl(s, u, y + 0.022, v, 0.007, 0.016, c.col('#cfc8b6'), 6);
  f.ellipsoid(s, u, y + 0.047, v, 0.015, c.rnd(k + 1) < 0.5 ? 0.015 : 0.009, 0.015, white, 7, 4);
  door(c, u, v + a / 2, 0, 1, 0, a * 0.13, Y, Y + wallH * 0.86);
  pane(c, u + a / 2, v, 1, 0, -a * 0.09, a * 0.09, Y + wallH * 0.35, Y + wallH * 0.72, k + 2);
  if (c.rnd(k + 3) < 0.55) {
    f.box(s, u - a * 0.37, Y + wallH, v - a * 0.37, 0.036, roofH * 0.46, 0.036, white);
    f.box(s, u - a * 0.37, Y + wallH + roofH * 0.46, v - a * 0.37, 0.048, 0.012, 0.048, c.col('#8f897b'));
  }
  detail(f, () => {
    // whitewashed door surround and the painted roof symbol
    for (const side of [-1, 1]) f.box(s, u + side * a * 0.17, Y, v + a / 2 + 0.006, 0.014, wallH * 0.9, 0.012, white);
    if (c.rnd(k + 4) < 0.6 && !c.boarded) {
      const b = ring(R), t = ring(R * 0.8);
      const q: V3[] = [[b[0][0], Y + wallH, b[0][1]], [b[1][0], Y + wallH, b[1][1]], [t[1][0], Y + wallH + roofH * 0.36, t[1][1]], [t[0][0], Y + wallH + roofH * 0.36, t[0][1]]];
      onFacet(f, s, q[0], q[1], q[2], q[3], 0.43, 0.57, 0.16, 0.86, white);
      onFacet(f, s, q[0], q[1], q[2], q[3], 0.22, 0.78, 0.52, 0.66, white);
    }
  });
}

function buildTrulli(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  ground(c, c.col('#b9ae96'));
  const U = hu - 0.035, V = hv - 0.035;
  const target = c.area > 4 ? 0.72 : 0.46;
  const nx = clamp(Math.round((2 * U) / target), 1, 5), nz = clamp(Math.round((2 * V) / target), 1, 5);
  const cw = (2 * U) / nx, cd = (2 * V) / nz;
  const cell = Math.min(cw, cd);
  const yard = nx * nz >= 4 ? Math.floor(c.rnd(1) * nx) : -1;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const k = 20 + iz * 61 + ix * 7;
      const u = -U + (ix + 0.5) * cw, v = -V + (iz + 0.5) * cd;
      if (iz === nz - 1 && ix === yard) {
        pad(f, u - cell * 0.4, v - cell * 0.4, u + cell * 0.4, v + cell * 0.4, c.col('#cfc5ac'), Y, 0.006);
        if (!c.boarded) f.tree(u - cell * 0.12, v - cell * 0.08, 0.36, c.rnd(2), false, Y + 0.006);
        f.rbox(s, u - cell * 0.4, v + cell * 0.405, u + cell * 0.1, v + cell * 0.45, Y, 0.045, c.col('#a49d8c'));
        detail(f, () => {
          f.cyl(s, u + cell * 0.22, Y + 0.006, v + cell * 0.1, 0.032, 0.04, c.col('#a49d8c'), 8, 0.032, c.col('#2d3a42'));
          bench(f, u - cell * 0.1, v + cell * 0.3, true, Y + 0.006);
        });
        continue;
      }
      const a = Math.min(0.5, cell * 0.82) * (0.84 + c.rnd(k + 5) * 0.16);
      trullo(c, u, v, a, k);
      if (iz === nz - 1) lantern(c, u + a * 0.3, Y + 0.075, v + a / 2 + 0.008);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* House of the Vettii, Pompeii: tiled atrium house with street shops and a colonnaded garden  */
/* ------------------------------------------------------------------------------------------ */
function buildDomus(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  ground(c, c.col('#b8a98c'));
  const U = hu - 0.05, V = hv - 0.055;
  const plaster = c.col('#e9ddc1');
  const red = c.col('#9c3b2a');
  const tile = c.col('#b65f3c');
  const marble = c.col('#e8e2d2');
  const H = Y + clamp(0.17 + 0.03 * (Math.min(hu, hv) - 0.5), 0.17, 0.23);
  const vm = -V + 2 * V * 0.48;
  const iu = U * 0.3, id = (V - vm) * 0.22, vc = (vm + V) / 2;
  const iv0 = vc - id, iv1 = vc + id;

  // atrium house: street walls, red dado, painted walls round the open court
  for (const sd of sidesOf(-U, vm, U, V)) {
    f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2, sd.w / 2, Y, H, plaster);
    f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.002, sd.w / 2 - 0.002, Y, Y + 0.055, red, 0, 0.003);
  }
  f.face(s, 0, iv1, 0, -1, -iu, iu, Y, H, red);
  f.face(s, 0, iv0, 0, 1, -iu, iu, Y, H, red);
  f.face(s, iu, vc, -1, 0, -id, id, Y, H, shade(red, 1.1));
  f.face(s, -iu, vc, 1, 0, -id, id, Y, H, shade(red, 1.1));
  // roof: up from the eaves to a ridge, then down into the open court
  const rise = clamp((V - vm) * 0.17, 0.06, 0.1);
  const rings: V3[][] = [
    [[-U - 0.012, H, V + 0.012], [U + 0.012, H, V + 0.012], [U + 0.012, H, vm - 0.012], [-U - 0.012, H, vm - 0.012]],
    [[-(U + iu) / 2, H + rise, (V + iv1) / 2], [(U + iu) / 2, H + rise, (V + iv1) / 2], [(U + iu) / 2, H + rise, (vm + iv0) / 2], [-(U + iu) / 2, H + rise, (vm + iv0) / 2]],
    [[-iu, H, iv1], [iu, H, iv1], [iu, H, iv0], [-iu, H, iv0]],
  ];
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const a = rings[r][i], b = rings[r][j], cc = rings[r + 1][j], d = rings[r + 1][i];
      f.quad(s, a, b, cc, d, shade(tile, (i % 2 ? 0.92 : 1) * (r ? 0.9 : 1)));
      detail(f, () => {
        const n = Math.max(4, Math.round((Math.abs(b[0] - a[0]) + Math.abs(b[2] - a[2])) / 0.07));
        for (let k = 1; k < n; k++) onFacet(f, s, a, b, cc, d, k / n - 0.07 / n, k / n + 0.07 / n, 0.02, 0.98, shade(tile, 0.74));
      });
    }
  }
  // floor and rain basin under the opening
  f.flat(s, -iu, iv0, iu, iv1, Y + 0.003, c.col('#6f6558'));
  f.rbox(s, -iu * 0.62, vc - id * 0.62, iu * 0.62, vc + id * 0.62, Y + 0.003, 0.016, marble);
  f.flat(s, -iu * 0.45, vc - id * 0.45, iu * 0.45, vc + id * 0.45, Y + 0.022, c.col('#4f8fa0'));
  if (c.lit > 0) {
    // oil lamps warm the painted walls round the atrium
    const glow = mix(red, WARM, 0.35);
    f.face(c.e, 0, iv1, 0, -1, -iu * 0.86, iu * 0.86, Y + 0.07, H - 0.012, glow, 0.36, 0.003);
    f.face(c.e, 0, iv0, 0, 1, -iu * 0.86, iu * 0.86, Y + 0.07, H - 0.012, glow, 0.36, 0.003);
    f.face(c.e, iu, vc, -1, 0, -id * 0.82, id * 0.82, Y + 0.07, H - 0.012, glow, 0.36, 0.003);
    f.face(c.e, -iu, vc, 1, 0, -id * 0.82, id * 0.82, Y + 0.07, H - 0.012, glow, 0.36, 0.003);
  }

  // street front: tall door between two pilasters, a shop either side
  door(c, 0, V, 0, 1, 0, 0.045, Y, Y + 0.135, 0.006, false);
  planks(c, V + 0.012, 0.05, Y + 0.03);
  for (const side of [-1, 1]) {
    f.box(s, side * 0.062, Y, V + 0.01, 0.022, 0.14, 0.018, marble);
    const t = side * (U * 0.58);
    door(c, 0, V, 0, 1, t, Math.min(0.075, U * 0.18), Y, Y + 0.095, 0.005, false);
    pane(c, 0, V, 0, 1, side * U * 0.3 - 0.016, side * U * 0.3 + 0.016, H - 0.06, H - 0.03, 40 + side);
    detail(f, () => {
      f.box(s, t, Y + 0.096, V + 0.012, Math.min(0.17, U * 0.4), 0.012, 0.022, c.col('#6b4a30'));
      for (let i = 0; i < 3; i++) f.cyl(s, t - 0.05 + i * 0.045, Y, V + 0.028, 0.014, 0.042, shade(tile, 0.85 + i * 0.07), 6, 0.006);
    });
  }
  f.box(s, 0, Y + 0.14, V + 0.012, 0.17, 0.018, 0.022, marble);
  lantern(c, 0.078, Y + 0.095, V + 0.026);
  for (const sd of sidesOf(-U, vm, U, V).slice(1)) {
    for (let i = 0; i < 3; i++) pane(c, sd.cu, sd.cv, sd.nu, sd.nv, (i - 1) * sd.w * 0.28 - 0.015, (i - 1) * sd.w * 0.28 + 0.015, H - 0.07, H - 0.04, 60 + sd.d * 5 + i);
  }

  // upper rooms over the service corner
  const side = c.rnd(3) < 0.5 ? -1 : 1;
  const ux = side * (U - U * 0.2);
  const uh = H + 0.12 + (c.area >= 4 ? 0.05 : 0);
  f.box(s, ux, H, vm + (V - vm) * 0.24, U * 0.4, uh - H, (V - vm) * 0.48, plaster);
  f.hip(s, ux, uh, vm + (V - vm) * 0.24, U * 0.4 + 0.02, (V - vm) * 0.48 + 0.02, 0.06, shade(tile, 1.06));
  pane(c, ux, vm + (V - vm) * 0.48, 0, 1, -0.022, 0.022, uh - 0.055, uh - 0.02, 71);

  // colonnaded garden behind
  const wt = 0.026, Hg = Y + (H - Y) * 0.82, pw = clamp(U * 0.2, 0.08, 0.2);
  f.rbox(s, -U, -V, -U + wt, vm, Y, Hg - Y, plaster, { top: tile });
  f.rbox(s, U - wt, -V, U, vm, Y, Hg - Y, plaster, { top: tile });
  f.rbox(s, -U + wt, -V, U - wt, -V + wt, Y, Hg - Y, plaster, { top: tile });
  const a = -U + wt, b = U - wt, bk = -V + wt, low = Hg - 0.045;
  f.quad(s, [a, Hg - 0.006, bk], [a + pw, low, bk + pw], [b - pw, low, bk + pw], [b, Hg - 0.006, bk], tile);
  f.quad(s, [a, Hg - 0.006, vm], [a + pw, low, vm], [a + pw, low, bk + pw], [a, Hg - 0.006, bk], shade(tile, 0.92));
  f.quad(s, [b, Hg - 0.006, bk], [b - pw, low, bk + pw], [b - pw, low, vm], [b, Hg - 0.006, vm], shade(tile, 0.92));
  const cr = clamp(U * 0.029, 0.013, 0.024);
  const column = (u: number, v: number): void => {
    f.cyl(s, u, Y, v, cr, 0.045, red, 6);
    f.cyl(s, u, Y + 0.045, v, cr * 0.92, low - Y - 0.045, marble, 6, cr * 0.77);
  };
  const nu = clamp(Math.round((b - a - 2 * pw) / 0.12) + 1, 3, 9), nv = clamp(Math.round((vm - bk - pw) / 0.12) + 1, 3, 9);
  for (let i = 0; i < nu; i++) column(a + pw + (i / (nu - 1)) * (b - a - 2 * pw), bk + pw);
  for (let i = 1; i < nv; i++) {
    const v = bk + pw + (i / nv) * (vm - bk - pw);
    column(a + pw, v);
    column(b - pw, v);
  }
  lawn2(c, a + pw + 0.03, bk + pw + 0.03, b - pw - 0.03, vm - 0.04);
  const gv = (bk + pw + vm) / 2;
  f.cyl(s, 0, Y, gv, 0.05, 0.03, marble, 10, 0.05, c.col('#4f8fa0'));
  f.cyl(s, 0, Y + 0.03, gv, 0.009, 0.045, marble, 6);
  detail(f, () => {
    if (c.boarded) return;
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        const u = x * (b - a - 2 * pw) * 0.3, v = gv + z * (vm - bk - pw) * 0.24;
        f.box(s, u, Y + 0.008, v, 0.05, 0.022, 0.03, c.col('#3f7a35'));
        f.box(s, u * 0.62, Y + 0.008, v, 0.014, 0.055, 0.014, marble);
      }
    }
  });
  lantern(c, 0, Y + 0.075, gv);
  // lamp standards at the corners of the garden walk
  for (const x of [-1, 1]) {
    for (const v of [bk + pw + 0.035, vm - 0.045]) {
      const u = x * (b - pw - 0.035);
      f.box(s, u, Y, v, 0.008, 0.062, 0.008, marble);
      lantern(c, u, Y + 0.062, v);
    }
  }
}

/** Garden bed a little above the ground pad. */
function lawn2(c: Ctx, u0: number, v0: number, u1: number, v1: number): void {
  if (u1 - u0 < 0.02 || v1 - v0 < 0.02) return;
  c.f.flat(c.s, u0, v0, u1, v1, Y + 0.008, c.col(c.boarded ? '#8a7f58' : '#5f9a45'));
}

/* ------------------------------------------------------------------------------------------ */
/* Parthenon, Athens: Doric colonnade on a stepped base, painted frieze, two pediments         */
/* ------------------------------------------------------------------------------------------ */
function buildParthenon(lot: Lot): void {
  let c = ctx(lot);
  if (c.hu > c.hv * 1.1) c = turned(c);
  const { f, s, hu, hv } = c;
  ground(c, c.col('#a99c7e'));
  const marble = c.col('#e9e1cc');
  const shadeM = c.col('#d6ccb2');
  const rock = c.col('#a4947a');
  const roof = c.col('#d3cdbd'); // marble roof tiles, not terracotta
  const V = hv - 0.045;
  // the real temple is 30.9 by 69.5 m
  const U = Math.min(hu - 0.045, V * 0.47 + 0.012);
  // the Acropolis rock, then three marble steps
  f.rbox(s, -U - 0.02, -V - 0.02, U + 0.02, V + 0.02, Y, 0.035, shade(rock, 0.88));
  f.rbox(s, -U, -V, U, V, Y + 0.035, 0.03, rock, { top: c.col('#b9ac90') });
  const su = U - 0.052, sv = V - 0.052;
  let y = Y + 0.065;
  for (let k = 2; k >= 0; k--) {
    const o = 0.006 + k * 0.014;
    f.rbox(s, -su - o, -sv - o, su + o, sv + o, y, 0.015, k % 2 ? shadeM : marble);
    y += 0.015;
  }
  const colH = clamp(su * 0.9, 0.17, 0.5);
  const top = y + colH;
  const na = 8;
  const pitch = (2 * su) / (na - 0.4);
  const r = Math.min(0.04, pitch * 0.27);
  const nb = 17;
  const column = (u: number, v: number): void => {
    f.cyl(s, u, y, v, r, colH - 0.004, marble, 7, r * 0.78);
    f.box(s, u, top - 0.012, v, r * 2.35, 0.012, r * 2.35, shadeM);
  };
  const au = su - r * 1.3, bv = sv - r * 1.3;
  for (let i = 0; i < na; i++) {
    const u = -au + (i / (na - 1)) * 2 * au;
    column(u, bv);
    column(u, -bv);
  }
  for (let i = 1; i < nb - 1; i++) {
    const v = -bv + (i / (nb - 1)) * 2 * bv;
    column(au, v);
    column(-au, v);
  }
  // inner chamber with its great door
  const cu = su - pitch * 1.25, cv = sv - pitch * 1.7;
  f.rbox(s, -cu, -cv, cu, cv, y, colH - 0.003, c.col('#cdbf9f'));
  door(c, 0, cv, 0, 1, 0, cu * 0.32, y, y + colH * 0.76, 0.005, false);
  door(c, 0, -cv, 0, -1, 0, cu * 0.32, y, y + colH * 0.76, 0.005, false);
  planks(c, cv + 0.011, cu * 0.4, y + 0.025);
  for (const side of [-1, 1]) lantern(c, side * cu * 0.62, y + 0.002, cv + 0.026, 0.02);
  const eh = clamp(colH * 0.24, 0.045, 0.1);
  if (c.lit > 0) {
    // floodlit like the real thing: the chamber glows behind the columns, and a line of light under the frieze
    const warm = c.col('#e6c48a');
    for (const sd of sidesOf(-cu, -cv, cu, cv)) f.face(c.e, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.003, sd.w / 2 - 0.003, y + 0.004, top - 0.006, warm, 0.34, 0.0025);
    for (const sd of sidesOf(-su, -sv, su, sv)) f.face(c.e, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.004, sd.w / 2 - 0.004, top + 0.003, top + eh * 0.3, warm, 0.5, 0.003);
  }

  // architrave, frieze, cornice
  f.rbox(s, -su, -sv, su, sv, top, eh, marble);
  f.rbox(s, -su - 0.012, -sv - 0.012, su + 0.012, sv + 0.012, top + eh, 0.014, shadeM);
  detail(f, () => {
    const blue = c.col('#3f5f86'), red = c.col('#a2503a');
    for (const sd of sidesOf(-su, -sv, su, sv)) {
      const n = sd.d % 2 === 0 ? (na - 1) * 2 + 1 : (nb - 1) * 2 + 1;
      const span = sd.w - r * 2.6;
      const hw = Math.min(r * 0.34, (span / n) * 0.24);
      for (let i = 0; i < n; i++) {
        const t = -span / 2 + (i / (n - 1)) * span;
        f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, t - hw, t + hw, top + eh * 0.46, top + eh - 0.003, blue, 0, 0.003);
      }
      f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.004, sd.w / 2 - 0.004, top + eh * 0.36, top + eh * 0.43, red, 0, 0.003);
    }
  });

  // low marble roof and the two sculpted pediments
  const ry = top + eh + 0.014;
  const ru = su + 0.012, rv = sv + 0.012;
  const rise = ru * 0.34;
  f.gable(s, 0, ry, 0, 2 * ru, 2 * rv, rise, roof, false, 0);
  for (const dir of [1, -1] as const) {
    const v = dir * (rv + 0.003);
    gableEndV(f, s, -ru, ru, v, ry, rise, dir, marble);
    gableEndV(f, s, -ru * 0.82, ru * 0.82, v + dir * 0.003, ry + 0.007, rise * 0.76, dir, c.col('#5d7493'));
    if (c.lit > 0) f.face(c.e, 0, v + dir * 0.003, 0, dir, -ru * 0.94, ru * 0.94, ry + 0.001, ry + 0.006, c.col('#e6c48a'), 0.5, 0.004);
    detail(f, () => {
      for (let i = -3; i <= 3; i++) {
        const h = rise * 0.6 * (1 - Math.abs(i) / 4.2);
        f.box(s, i * ru * 0.17, ry + 0.01, v + dir * 0.007, ru * 0.07, h, 0.007, c.col(i % 2 ? '#e9e1cc' : '#d9b48a'));
      }
    });
    f.cyl(s, 0, ry + rise - 0.012, dir * (rv - 0.012), 0.012, 0.05, c.col('#d9c79c'), 5, 0);
    for (const side of [-1, 1]) f.cyl(s, side * (ru - 0.016), ry - 0.002, dir * (rv - 0.016), 0.012, 0.038, c.col('#d9c79c'), 5, 0);
  }
  // marble ridge and the rows of tiles running down both slopes
  f.box(s, 0, ry + rise - 0.005, 0, 0.022, 0.014, 2 * rv - 0.03, marble);
  detail(f, () => {
    const rows = clamp(Math.round((2 * rv) / 0.085), 8, 22);
    const slopes: [V3, V3, V3, V3][] = [
      [[ru, ry, rv], [ru, ry, -rv], [0, ry + rise, -rv], [0, ry + rise, rv]],
      [[-ru, ry, -rv], [-ru, ry, rv], [0, ry + rise, rv], [0, ry + rise, -rv]],
    ];
    for (const [a, b, cc, d] of slopes) {
      for (let k = 1; k < rows; k++) onFacet(f, s, a, b, cc, d, k / rows - 0.14 / rows, k / rows + 0.14 / rows, 0.02, 0.9, shade(roof, 0.86));
    }
    // altar and offering jars at the foot of the temple
    for (const side of [-1, 1]) f.cyl(s, side * (U - 0.03), Y + 0.065, V - 0.024, 0.016, 0.04, c.col('#a2503a'), 6, 0.009);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Great Mosque of Djenne: mud-brick towers, ribbed buttresses, palm-stick beams               */
/* ------------------------------------------------------------------------------------------ */
function buildMudMosque(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv } = c;
  ground(c, c.col('#c2a06f'));
  const mud = c.col('#b9854f');
  const mudHi = c.col('#c99a63');
  const mudLo = c.col('#a57544');
  const wood = c.col('#4e3623');
  const egg = c.col('#f3efe2');
  // the mosque stops growing at a certain size: the rest of a big lot is the market square in front
  const U = Math.min(hu - 0.085, 0.95);
  const vb = -(hv - 0.085);
  const V = Math.min(hv - 0.115, vb + 1.7);
  const k = clamp(Math.min(U, (V - vb) / 2) / 0.42, 1, 1.9);
  const base = Y + 0.05;
  const apron = Math.min(hv - 0.05, V + 0.065);
  f.rbox(s, -U - 0.05, -hv + 0.035, U + 0.05, apron, Y, 0.05, mudLo, { top: c.col('#c09263') });
  const H = base + 0.2 * (0.45 + 0.55 * k);
  // roofed prayer hall behind the towers, then the walled courtyard: not one great slab of roof
  const vm = vb + (V - vb) * 0.4;
  const wt = 0.034;
  f.rbox(s, -U, vm, U, V, base, H - base, mud, { top: mudLo });
  f.rbox(s, -U, vb, -U + wt, vm, base, H - base, mud, { top: mudLo });
  f.rbox(s, U - wt, vb, U, vm, base, H - base, mud, { top: mudLo });
  f.rbox(s, -U + wt, vb, U - wt, vb + wt, base, H - base, mud, { top: mudLo });
  parapet(f, -U, vb, U, V, H, 0.028, 0.022, mudHi);
  f.rbox(s, -U + 0.02, vm, U - 0.02, vm + 0.022, H, 0.026, mudHi);
  f.flat(s, -U + wt, vb + wt, U - wt, vm, base + 0.002, c.col('#dcbd8a'));
  const arches = clamp(Math.round((2 * U) / 0.13), 4, 12);
  for (let i = 0; i < arches; i++) {
    const t = -U + wt + ((i + 0.5) / arches) * 2 * (U - wt);
    // the colonnade opening onto the court, lamp-lit at night
    arch(c, 0, vm, 0, -1, -t, ((U - wt) / arches) * 0.6, base + 0.004, base + (H - base) * 0.68, 500 + i, 0.004, c.col('#4a3524'));
  }

  /** Buttress pier running up past the parapet into a pointed cap. */
  const buttress = (u: number, v: number, w: number, d: number, h: number): void => {
    f.box(s, u, base, v, w, h - base, d, mudHi);
    f.hip(s, u, h, v, w, d, 0.05 * k, mudHi);
  };
  const tw = U * 0.34;
  const towerU = U * 0.6;
  // pilasters between the towers on the street front, and round the other walls
  for (const side of [-1, 1]) {
    const from = tw / 2 + 0.02, to = towerU - tw / 2 - 0.02;
    const n = clamp(Math.floor((to - from) / (0.07 * k)) + 1, 1, 4);
    for (let i = 0; i < n; i++) buttress(side * (from + ((i + 0.5) / n) * (to - from)), V + 0.008, 0.03 * k, 0.02, H + 0.045 * k);
    buttress(side * (U - 0.018 * k), V + 0.004, 0.04 * k, 0.026, H + 0.085 * k);
  }
  const ns = clamp(Math.round((V - vb) / (0.15 * k)), 3, 9);
  for (let i = 0; i < ns; i++) {
    const v = vb + ((i + 0.5) / ns) * (V - vb) - 0.02;
    for (const side of [-1, 1]) buttress(side * (U + 0.006), v, 0.018, 0.034 * k, H + 0.045 * k);
  }
  const nbk = clamp(Math.round((2 * U) / (0.17 * k)), 3, 9);
  for (let i = 0; i < nbk; i++) buttress(-U + ((i + 0.5) / nbk) * 2 * U, vb - 0.006, 0.034 * k, 0.018, H + 0.045 * k);

  // the three towers of the prayer wall
  const td = clamp(tw * 0.95, 0.09, 0.32);
  const towers: [number, number][] = [
    [-towerU, H + (H - base) * 0.62],
    [0, H + (H - base) * 1.0],
    [towerU, H + (H - base) * 0.62],
  ];
  towers.forEach(([u, th], i) => {
    const front = V + 0.03;
    f.rbox(s, u - tw / 2, front - td, u + tw / 2, front, base, th - base, mud, { top: mudLo });
    for (const x of [-1, 1]) buttress(u + x * (tw / 2 - 0.012 * k + 0.003), front, 0.024 * k, 0.016, th + 0.02 * k);
    f.rbox(s, u - tw * 0.3, front - td * 0.8, u + tw * 0.3, front - td * 0.2, th, 0.035 * k, mudHi);
    for (const x of [-1, 1]) f.hip(s, u + x * (tw / 2 - 0.014 * k), th, front - td + 0.016 * k, 0.026 * k, 0.028 * k, 0.05 * k, mudHi);
    const apex = th + 0.11 * k;
    f.hip(s, u, th + 0.035 * k, front - td / 2, tw * 0.46, tw * 0.46, 0.075 * k, mudHi);
    f.ellipsoid(s, u, apex + 0.008 * k, front - td / 2, 0.014 * k, 0.019 * k, 0.014 * k, egg, 7, 4);
    door(c, u, front, 0, 1, 0, tw * 0.16, base, base + 0.1);
    pane(c, u, front, 0, 1, -0.012, 0.012, base + 0.14, base + 0.175, 20 + i);
    planks(c, front + 0.006, 0.001, base);
    // uplights wash the foot of each tower
    if (c.lit > 0) f.face(c.e, u, front, 0, 1, -tw * 0.4, tw * 0.4, base + 0.002, base + 0.125, mudHi, 0.3, 0.002);
    // toron: bundles of palm sticks left in the walls as scaffolding
    detail(f, () => {
      const rows = Math.min(9, Math.max(2, Math.floor((th - base - 0.2) / 0.06) + 1));
      for (let k = 0; k < rows; k++) {
        const y = base + 0.2 + k * 0.058;
        if (y > th - 0.02) break;
        for (let j = -1; j <= 1; j++) f.box(s, u + j * tw * 0.22, y, front + 0.018, 0.008, 0.008, 0.036, wood);
        for (const x of [-1, 1]) f.box(s, u + x * (tw / 2 + 0.014), y, front - td * 0.35, 0.028, 0.008, 0.008, wood);
      }
    });
  });
  for (const sd of sidesOf(-U, vb, U, V).slice(1)) {
    const n = clamp(Math.round(sd.w / 0.17), 3, 9);
    for (let i = 1; i < n; i++) {
      const t = -sd.w / 2 + (i / n) * sd.w;
      pane(c, sd.cu, sd.cv, sd.nu, sd.nv, t - 0.012, t + 0.012, base + 0.06, base + 0.11, 40 + sd.d * 11 + i, 0.004, c.col('#4a3524'));
    }
    detail(f, () => {
      for (let i = 0; i < n; i++) proud(c, sd, -sd.w / 2 + ((i + 0.5) / n) * sd.w + 0.032, 0.008, 0.03, H - 0.05, 0.008, wood);
    });
  }
  // roof over the aisles: raised mud ridges with rows of lidded clay vents between them
  const roofFront = V + 0.03 - td - 0.035;
  const aisles = clamp(Math.round((roofFront - vm) / 0.11), 2, 6);
  const step = (roofFront - vm - 0.03) / aisles;
  for (let j = 0; j <= aisles; j++) {
    const v = vm + 0.04 + j * step;
    if (v > roofFront) break;
    f.rbox(s, -U + 0.03, v - 0.009, U - 0.03, v + 0.009, H, 0.016, mudHi);
  }
  const vents = clamp(Math.round((2 * U) / 0.16), 4, 9);
  for (let j = 0; j < aisles; j++) {
    const v = vm + 0.04 + (j + 0.5) * step;
    for (let i = 0; i < vents; i++) {
      const u = -U + ((i + 0.5) / vents) * 2 * U;
      f.cyl(s, u, H, v, 0.021, 0.022, c.col('#8f4f32'), 6, 0.015, c.col('#e4c690'));
    }
  }
  // steps up from the market square
  f.rbox(s, -tw * 0.5, apron, tw * 0.5, apron + 0.02, Y, 0.03, mudHi);
  for (const side of [-1, 1]) lantern(c, side * (tw / 2 + 0.03), base + 0.002, apron - 0.016);
  for (const side of [-1, 1]) lantern(c, side * (U - wt - 0.04), base + 0.002, vb + wt + 0.04, 0.022);
  if (hv - apron > 0.25) {
    // market stalls under cloth on the square
    const cloth = ['#a8442f', '#2f5f86', '#d9b44a', '#e6ddc6'].map((h) => c.col(h));
    const rows = clamp(Math.floor((hv - apron - 0.08) / 0.24), 1, 3);
    const n = clamp(Math.floor((2 * hu - 0.2) / 0.3), 3, 8);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < n; i++) {
        const u = -hu + 0.1 + ((i + 0.5) / n) * (2 * hu - 0.2), v = apron + 0.17 + j * 0.24;
        if (c.boarded || c.rnd(300 + i + j * 17) < 0.2) continue;
        f.box(s, u, Y + 0.058, v, 0.11, 0.008, 0.08, cloth[(i + j * 2) % cloth.length]);
        detail(f, () => {
          for (const x of [-1, 1]) for (const z of [-1, 1]) f.box(s, u + x * 0.047, Y, v + z * 0.032, 0.007, 0.058, 0.007, wood);
          for (let p = -1; p <= 1; p++) f.cyl(s, u + p * 0.03, Y, v, 0.012, 0.026, mud, 6, 0.007);
        });
      }
    }
    for (const side of [-1, 1]) if (!c.boarded) f.tree(side * (hu - 0.16), hv - 0.16, 0.5, c.rnd(340 + side), false, Y);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Grand Bazaar, Istanbul: red-tiled roofs and domes, lead-domed bedesten, stone gate         */
/* ------------------------------------------------------------------------------------------ */
function buildBazaar(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, e, hu, hv } = c;
  ground(c, c.col('#b5aa94'));
  const stone = c.col('#cdb48d');
  const brick = c.col('#a8644a');
  const lead = c.col('#7f8a92');
  const leadDk = c.col('#6a747c');
  const tile = c.col('#b2603f');
  const tileDk = c.col('#955138');
  const trim = c.col('#e4d7b8');
  const U = hu - 0.06, V = hv - 0.085;
  const H = Y + 0.18;
  f.rbox(s, -U, -V, U, V, Y, H - Y, stone, { top: tileDk });
  f.rbox(s, -U - 0.01, -V - 0.01, U + 0.01, V + 0.01, H - 0.027, 0.022, brick);

  const sw = clamp(U * 0.17, 0.07, 0.15);
  // main covered lane: a tiled vault with lit skylights, front to back
  f.barrelV(s, -sw, sw, -V + 0.01, V - 0.07, H, sw * 0.85, tile, 8, 0, trim);
  const nl = clamp(Math.round((2 * V) / 0.17), 3, 8);
  for (let i = 0; i < nl; i++) {
    const v = -V + 0.1 + (i / nl) * (2 * V - 0.2);
    f.box(s, 0, H + sw * 0.85 - 0.008, v, 0.05, 0.028, 0.05, trim, { top: tileDk });
    pane(c, 0, v + 0.025, 0, 1, -0.017, 0.017, H + sw * 0.85, H + sw * 0.85 + 0.016, 30 + i, 0.003);
  }
  // domed bays either side; one side carries the taller bedesten hall
  const hall = c.rnd(2) < 0.5 ? -1 : 1;
  const bw = U - sw - 0.015;
  const nx = clamp(Math.round(bw / 0.2), 1, 4), nz = clamp(Math.round((2 * V) / 0.21), 2, 8);
  const cw = bw / nx, cd = (2 * V - 0.04) / nz;
  const rad = Math.min(cw, cd) * 0.4;
  const h0 = Math.floor(nz * 0.25), h1 = Math.max(h0 + 1, Math.ceil(nz * 0.72));
  /** Glazed lantern on a dome top: most of them shine at night, so the roof is alive from above. */
  const oculus = (u: number, y: number, v: number, r: number, k: number): void => {
    const on = c.lit > 0 && c.rnd(k) < 0.6;
    f.cyl(on ? e : s, u, y, v, r, 0.017, c.col('#ead39c'), 6, r * 0.7, undefined, on ? 0.36 : 0);
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        if (side === hall && j >= h0 && j < h1) continue;
        const u = side * (sw + 0.012 + (i + 0.5) * cw), v = -V + 0.02 + (j + 0.5) * cd;
        f.cyl(s, u, H, v, rad * 1.06, 0.014, trim, 8, rad * 1.06, tileDk);
        f.dome(s, u, H + 0.014, v, rad, (i + j) % 2 ? tile : shade(tile, 1.1), 8, 3, 0.82);
        oculus(u, H + 0.014 + rad * 0.76, v, rad * 0.24, 400 + i * 11 + j * 3 + side);
        detail(f, () => f.cyl(m, u, H + 0.014 + rad * 0.8, v, 0.005, 0.03, c.col('#c9a24a'), 4, 0));
      }
    }
  }
  const bv0 = -V + 0.02 + h0 * cd, bv1 = -V + 0.02 + h1 * cd;
  const bu0 = hall > 0 ? sw + 0.012 : -U + 0.015, bu1 = hall > 0 ? U - 0.015 : -sw - 0.012;
  const HB = H + 0.085;
  f.rbox(s, bu0, bv0, bu1, bv1, H, HB - H, brick, { top: leadDk });
  f.rbox(s, bu0 - 0.007, bv0 + 0.004, bu1 + 0.007, bv1 - 0.004, HB - 0.02, 0.015, trim);
  // the old bedesten carries three rows of five domes
  const mx = clamp(Math.round((bu1 - bu0) / 0.22), 1, 3), mz = clamp(Math.round((bv1 - bv0) / 0.17), 2, 5);
  const br = Math.min((bu1 - bu0) / mx, (bv1 - bv0) / mz) * 0.4;
  for (let i = 0; i < mx; i++) {
    for (let j = 0; j < mz; j++) {
      const u = bu0 + ((i + 0.5) / mx) * (bu1 - bu0), v = bv0 + ((j + 0.5) / mz) * (bv1 - bv0);
      f.cyl(s, u, HB, v, br * 1.05, 0.02, stone, 8, br * 1.05, leadDk);
      f.dome(s, u, HB + 0.02, v, br, lead, 10, 3, 0.92);
      oculus(u, HB + 0.02 + br * 0.86, v, br * 0.24, 480 + i * 5 + j);
      f.cyl(m, u, HB + 0.02 + br * 0.9, v, 0.006, 0.04, c.col('#c9a24a'), 4, 0);
    }
  }
  for (const sd of sidesOf(bu0, bv0, bu1, bv1)) arch(c, sd.cu, sd.cv, sd.nu, sd.nv, 0, 0.02, H + 0.015, H + 0.055, 80 + sd.d, 0.004);

  // the gate: a tall stone frame round a deep arch
  const gw = sw + 0.04;
  const gTop = H + 0.1;
  f.rbox(s, -gw, V - 0.06, gw, V + 0.028, Y, gTop - Y, trim);
  f.rbox(s, -gw - 0.012, V - 0.065, gw + 0.012, V + 0.036, gTop, 0.018, brick);
  f.gable(s, 0, gTop + 0.018, V - 0.015, gw * 1.3, 0.07, 0.05, stone, false, 0);
  archFace(f, s, 0, V + 0.028, 0, 1, 0, gw * 0.76, Y, Y + 0.215, brick, 0, 0.003, 8);
  door(c, 0, V + 0.028, 0, 1, 0, gw * 0.6, Y, Y + 0.19, 0.006);
  planks(c, V + 0.038, gw * 0.55, Y + 0.04);
  f.face(s, 0, V + 0.028, 0, 1, -gw * 0.6, gw * 0.6, gTop - 0.043, gTop - 0.016, c.col('#2f6a5e'), 0, 0.003);
  for (const side of [-1, 1]) lantern(c, side * gw * 0.85, Y + 0.1, V + 0.04);

  // shop arches along the walls, with carpets, awnings and sacks of spice
  const cloth = ['#a8322d', '#2f5d7a', '#c58a2a', '#3f6b4a'].map((h) => c.col(h));
  for (const sd of sidesOf(-U, -V, U, V)) {
    const n = clamp(Math.round(sd.w / 0.15), 3, 11);
    const bayW = sd.w / n;
    for (let i = 0; i < n; i++) {
      const t = -sd.w / 2 + (i + 0.5) * bayW;
      if (sd.d === 0 && Math.abs(t) < gw + bayW * 0.4) continue;
      arch(c, sd.cu, sd.cv, sd.nu, sd.nv, t, bayW * 0.33, Y, Y + 0.11, 100 + sd.d * 20 + i, 0.004, c.col('#4b3a2c'));
      detail(f, () => {
        if (c.boarded) return;
        const col = cloth[(i + sd.d) % cloth.length];
        if ((i + sd.d) % 2 === 0) f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, t - bayW * 0.22, t + bayW * 0.22, Y + 0.115, Y + 0.145, col, 0, 0.008);
        else if (sd.d === 0) {
          proud(c, sd, t, bayW * 0.7, 0.036, Y + 0.117, 0.01, col);
          f.cyl(s, sd.cu + t, Y, sd.cv + 0.027, 0.017, 0.028, col, 6, 0.004);
        }
      });
    }
  }
  if (c.lit > 0) f.box(e, 0, Y + 0.16, V + 0.042, 0.018, 0.022, 0.012, rgb('#ffcf7a'), { e: 0.7 });
}

/* ------------------------------------------------------------------------------------------ */
/* Fagus Factory, Alfeld: glass walls with unsupported corners, yellow brick, brown plinth     */
/* ------------------------------------------------------------------------------------------ */
function buildGlassWorks(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, e, g, m, hu, hv } = c;
  ground(c, c.col('#a5a29a'));
  const yellow = c.col('#cfa85c');
  const brown = c.col('#5a3d30');
  const frame = c.col('#2f383d');
  const U = hu - 0.065, V = hv - 0.065;
  const vb = -V + 2 * V * 0.46;
  const fh = clamp(0.086 + 0.035 * (Math.min(hu, hv) - 0.5), 0.086, 0.13);
  const gy = Y + 0.036;
  const coreTop = gy + fh * 3;
  const eu = U - clamp(U * 0.46, 0.18, 0.44);
  const v1 = V - 0.022;

  // glazed office block: the glass stands in front of recessed brick piers, and the corners have no pier at all
  const gd = 0.012; // how far the glazing stands out from the piers
  f.rbox(s, -U, vb, eu, v1, Y, coreTop - Y, frame);
  f.rbox(s, -U - 0.015, vb - 0.015, eu + 0.007, v1 + 0.015, Y, gy - Y, brown);
  const faces = sidesOf(-U, vb, eu, v1).filter((sd) => sd.d !== 1);
  for (const sd of faces) {
    const bays = clamp(Math.round(sd.w / 0.15), 2, 9);
    const bw = sd.w / bays;
    for (let i = 0; i < bays; i++) {
      // the front and back glazing run on past the free corners to meet the side wall's glass
      const t0 = -sd.w / 2 + i * bw + (i === 0 ? (sd.d === 0 ? -gd : 0) : 0.012);
      const t1 = -sd.w / 2 + (i + 1) * bw + (i === bays - 1 ? (sd.d === 2 ? gd : 0) : -0.012);
      const tm = (t0 + t1) / 2;
      proud(c, sd, tm, t1 - t0, gd, gy + 0.002, coreTop - gy - 0.004, frame);
      for (let k = 0; k < 3; k++) {
        const y = gy + k * fh;
        pane(c, sd.cu, sd.cv, sd.nu, sd.nv, t0 + 0.003, t1 - 0.003, y + 0.024, y + fh - 0.005, 10 + sd.d * 41 + i * 3 + k, gd + 0.003, c.col('#5d7f8f'));
        f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, t0 + 0.003, t1 - 0.003, y + 0.005, y + 0.02, c.col('#46535a'), 0, gd + 0.003);
        detail(f, () => {
          if (c.boarded) return;
          for (const x of [-1, 0, 1]) f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, tm + x * bw * 0.2 - 0.002, tm + x * bw * 0.2 + 0.002, y + 0.024, y + fh - 0.005, frame, 0, gd + 0.0054);
          f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, t0 + 0.003, t1 - 0.003, y + fh * 0.6, y + fh * 0.6 + 0.004, frame, 0, gd + 0.0078);
        });
      }
      if (i > 0) {
        const t = -sd.w / 2 + i * bw;
        f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, t - 0.012, t + 0.012, gy, coreTop, yellow, 0, 0.003);
      }
    }
  }
  const attic = coreTop + 0.05;
  f.rbox(s, -U - 0.016, vb - 0.016, eu + 0.011, v1 + 0.016, coreTop, 0.05, yellow, { top: c.col('#6b6f72') });
  // flat roof: brick coping, long glazed roof lights front to back, plant along the rear edge
  parapet(f, -U - 0.016, vb - 0.016, eu - 0.003, v1 + 0.016, attic, 0.018, 0.016, brown);
  const lights = clamp(Math.round((eu + U - 0.08) / 0.15), 2, 7);
  const lw = (eu + U - 0.08) / lights;
  const lz0 = vb + 0.075, lz1 = v1 - 0.04;
  const skyOn = c.lit > 0;
  const sky = skyOn ? c.e : g;
  const skyCol = c.col(c.boarded ? '#5d6a70' : '#a9cbd6');
  for (let i = 0; i < lights; i++) {
    const um0 = -U + 0.04 + (i + 0.5) * lw;
    const x0 = um0 - lw * 0.3, x1 = um0 + lw * 0.3, y0 = attic + 0.012, y1 = y0 + 0.032;
    const em = skyOn && c.rnd(600 + i) < 0.65 ? 0.26 : 0;
    f.rbox(s, x0 - 0.005, lz0 - 0.005, x1 + 0.005, lz1 + 0.005, attic, 0.012, frame);
    f.quad(sky, [x1, y0, lz1], [x1, y0, lz0], [um0, y1, lz0], [um0, y1, lz1], skyCol, em);
    f.quad(sky, [x0, y0, lz0], [x0, y0, lz1], [um0, y1, lz1], [um0, y1, lz0], shade(skyCol, 0.88), em);
    f.tri(sky, [x0, y0, lz1], [x1, y0, lz1], [um0, y1, lz1], skyCol, em);
    f.tri(sky, [x1, y0, lz0], [x0, y0, lz0], [um0, y1, lz0], skyCol, em);
    f.box(s, um0, y1 - 0.003, (lz0 + lz1) / 2, 0.009, 0.008, lz1 - lz0, frame);
  }
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const u = -U + 0.08 + (i / 3) * (eu + U - 0.1);
      f.box(s, u, attic, vb + 0.035, 0.05, 0.022, 0.034, c.wc(P.hvac), { top: c.wc(P.steelDark) });
    }
  });

  // entrance block: banded brick, tall door and the works clock
  const top = coreTop + 0.095;
  f.rbox(s, eu, vb, U, V, Y, top - Y, yellow, { top: c.col('#6b6f72') });
  f.rbox(s, eu - 0.006, vb - 0.006, U + 0.006, V + 0.006, top - 0.022, 0.016, brown);
  for (const sd of sidesOf(eu, vb, U, V).slice(0, 3)) {
    for (let y = Y + 0.035; y < top - 0.06; y += 0.036) f.face(s, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.002, sd.w / 2 - 0.002, y, y + 0.008, brown, 0, 0.003);
  }
  const um = (eu + U) / 2, ew = U - eu;
  parapet(f, eu, vb, U, V, top, 0.018, 0.016, brown);
  f.box(s, um, top, vb + (V - vb) * 0.28, ew * 0.5, 0.05, (V - vb) * 0.24, yellow, { top: brown });
  f.rbox(s, um - ew * 0.24, vb + (V - vb) * 0.56, um + ew * 0.24, vb + (V - vb) * 0.82, top, 0.012, frame);
  f.flat(sky, um - ew * 0.2, vb + (V - vb) * 0.59, um + ew * 0.2, vb + (V - vb) * 0.79, top + 0.0145, skyCol, skyOn ? 0.3 : 0);
  door(c, um, V, 0, 1, 0, ew * 0.24, Y, Y + 0.13, 0.006, false);
  planks(c, V + 0.012, ew * 0.28, Y + 0.03);
  pane(c, um, V, 0, 1, -ew * 0.24, ew * 0.24, Y + 0.145, Y + 0.225, 5, 0.006);
  f.rbox(s, um - ew * 0.33, V - 0.004, um + ew * 0.33, V + 0.034, Y + 0.133, 0.01, frame);
  const cy = top - 0.062, cr = clamp(ew * 0.17, 0.028, 0.045);
  const lit = c.lit > 0;
  const centre: V3 = [um, cy, V + 0.007];
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2;
    f.tri(lit ? e : s, centre, [um + Math.cos(a0) * cr, cy + Math.sin(a0) * cr, V + 0.007], [um + Math.cos(a1) * cr, cy + Math.sin(a1) * cr, V + 0.007], lit ? rgb('#efe6c8') : c.col('#cfc8ae'), lit ? 0.5 : 0);
  }
  detail(f, () => {
    f.face(s, um, V, 0, 1, -0.003, 0.003, cy, cy + cr * 0.8, frame, 0, 0.01);
    f.face(s, um, V, 0, 1, 0.003, cr * 0.55, cy - 0.003, cy + 0.003, frame, 0, 0.01);
  });

  // workshop sheds with north lights behind, and the boiler chimney
  const sv1 = vb - 0.035, shed = Y + 0.15;
  f.rbox(s, -U, -V, U, sv1, Y, shed - Y, c.col('#b98f52'), { top: c.col('#6b6f72') });
  const n = clamp(Math.round((sv1 + V) / 0.14), 2, 8);
  const dv = (sv1 + V) / n;
  const roof = c.col('#596066');
  for (let i = 0; i < n; i++) {
    const va = -V + i * dv, vn = va + dv;
    f.quad(s, [U, shed, va], [-U, shed, va], [-U, shed + 0.065, vn], [U, shed + 0.065, vn], shade(roof, i % 2 ? 0.94 : 1.04));
    f.face(lit ? e : g, 0, vn, 0, 1, -U, U, shed, shed + 0.065, c.col('#7fa0ae'), lit ? 0.3 : 0, -0.0015);
    f.tri(s, [U, shed, va], [U, shed + 0.065, vn], [U, shed, vn], yellow);
    f.tri(s, [-U, shed, va], [-U, shed, vn], [-U, shed + 0.065, vn], yellow);
  }
  for (const sd of sidesOf(-U, -V, U, sv1).slice(1)) {
    const k = clamp(Math.round(sd.w / 0.14), 2, 10);
    for (let i = 0; i < k; i++) {
      const t = -sd.w / 2 + ((i + 0.5) / k) * sd.w;
      pane(c, sd.cu, sd.cv, sd.nu, sd.nv, t - 0.03, t + 0.03, Y + 0.045, Y + 0.115, 200 + sd.d * 23 + i);
    }
  }
  const chu = -U + 0.065, chv = -V + 0.065, chH = c.area >= 4 ? 0.9 : 0.68;
  const chr = c.area >= 4 ? 0.058 : 0.045;
  f.cyl(s, chu, Y, chv, chr, chH, yellow, 8, chr * 0.67, brown);
  f.cyl(s, chu, Y + chH - 0.04, chv, chr * 0.84, 0.02, brown, 8);
  if (lit) smokePuffs(f, chu, Y + chH, chv, chr * 0.76, 4, rgb('#a29f99'), 6, 3);

  // beech logs for the shoe lasts, and a pair of lamps
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.hcylU(s, -U + 0.02, -U + 0.18, v1 + 0.03 + 0.02 * (i % 2), Y + 0.011 + 0.012 * (i === 2 ? 1 : 0), 0.011, c.col('#9a6e42'), 6);
    f.box(m, um + ew * 0.4, Y, V + 0.03, 0.006, 0.1, 0.006, c.wc(P.steelDark));
  });
  lantern(c, um + ew * 0.4, Y + 0.1, V + 0.03);
}

/* ------------------------------------------------------------------------------------------ */
/* Speicherstadt, Hamburg: tall red-brick stores, gables, copper turrets, hoists, canal        */
/* ------------------------------------------------------------------------------------------ */
function buildCanalStores(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  ground(c, c.col('#8d877d'));
  const brick = c.col('#9e4632');
  const brickLo = c.col('#7e3728');
  const sand = c.col('#d8c9a6');
  const copper = c.col('#67ab92');
  const slate = c.col('#59616d');
  const hatch = c.col('#2f5244');
  const U = hu - 0.065, V = hv - 0.035;
  const vf = V - 0.13;
  const floors = 5, fh = c.area >= 4 ? 0.095 : 0.083;
  const base = Y + 0.035;
  const H = base + floors * fh + 0.015;
  const rise = 0.13;

  const rows: [number, number][] = [];
  const depth = vf + V;
  if (depth > 1.3) {
    const mid = (vf - V) / 2;
    rows.push([-V, mid - 0.09], [mid + 0.09, vf]);
    f.flat(s, -hu + 0.03, mid - 0.05, hu - 0.03, mid + 0.05, Y + 0.002, c.col('#3d5f6e'));
  } else rows.push([-V, vf]);

  const n = clamp(Math.round((2 * U) / 0.29), 2, 9);
  const bw = (2 * U) / n;
  rows.forEach(([rv0, rv1], row) => {
    f.rbox(s, -U, rv0, U, rv1, Y, H - Y, brick);
    f.rbox(s, -U - 0.006, rv0 - 0.006, U + 0.006, rv1 + 0.006, Y, base - Y, brickLo);
    for (let i = 0; i < n; i++) {
      const um = -U + (i + 0.5) * bw;
      f.gable(s, um, H, (rv0 + rv1) / 2, bw, rv1 - rv0, rise, i % 2 ? slate : copper, false, 0);
      f.box(s, um, H + rise - 0.006, (rv0 + rv1) / 2, 0.016, 0.012, rv1 - rv0 - 0.03, sand);
      // loft dormers down both slopes
      const dormers = clamp(Math.round((rv1 - rv0) / 0.26), 1, 3);
      for (const side of [-1, 1]) {
        for (let j = 0; j < dormers; j++) {
          const du = um + side * bw * 0.24, dv = rv0 + ((j + 0.5) / dormers) * (rv1 - rv0);
          f.box(s, du, H + rise * 0.3, dv, bw * 0.18, rise * 0.32, 0.042, brick);
          pane(c, du + side * bw * 0.09, dv, side, 0, -0.013, 0.013, H + rise * 0.39, H + rise * 0.57, 3000 + row * 400 + i * 19 + j * 5 + side, 0.003);
          detail(f, () => f.box(s, du + side * 0.003, H + rise * 0.62, dv, bw * 0.2, 0.008, 0.052, sand));
        }
      }
      for (const dir of [1, -1] as const) {
        const v = dir > 0 ? rv1 : rv0;
        gableEndV(f, s, um - bw / 2, um + bw / 2, v + dir * 0.003, H, rise, dir, brick);
        // hoist bay up the middle, small windows either side
        for (let k = 0; k < floors; k++) {
          const y = base + k * fh + 0.016;
          const key = 100 + row * 500 + i * 37 + k * 3 + (dir > 0 ? 0 : 1000);
          arch(c, um, v, 0, dir, 0, bw * 0.13, y - 0.006, y + fh * 0.74, key, 0.005, hatch);
          for (const side of [-1, 1]) arch(c, um, v, 0, dir, side * bw * 0.3, bw * 0.085, y + 0.004, y + fh * 0.66, key + side + 7, 0.004);
        }
        arch(c, um, v, 0, dir, 0, bw * 0.09, H + 0.012, H + 0.062, 900 + row * 50 + i + (dir > 0 ? 0 : 25), 0.007);
        detail(f, () => {
          for (const side of [-1, 1]) emitStrut(f, s, [um + side * (bw / 2 - 0.005), H, v + dir * 0.008], [um, H + rise, v + dir * 0.008], 0.0045, sand);
          for (let k = 1; k < floors; k++) f.face(s, um, v, 0, dir, -bw / 2 + 0.018, bw / 2 - 0.018, base + k * fh, base + k * fh + 0.007, sand, 0, 0.0065);
        });
      }
      // winch roof and boom over the hoist bay, with a sack on the rope
      f.gable(s, um, H + rise * 0.72, rv1 + 0.022, 0.06, 0.044, 0.04, shade(copper, 0.8), false, 0);
      detail(f, () => {
        f.box(m, um, H + rise * 0.66, rv1 + 0.028, 0.012, 0.012, 0.05, c.wc(P.steelDark));
        if (!c.boarded) {
          const drop = base + (1 + Math.floor(c.rnd(50 + row * 11 + i) * 3)) * fh;
          f.box(m, um, drop, rv1 + 0.046, 0.003, H + rise * 0.66 - drop, 0.003, c.col('#3a332b'));
          f.box(s, um, drop - 0.03, rv1 + 0.043, 0.032, 0.03, 0.026, c.col('#b49264'));
        }
      });
    }
    for (let i = 1; i < n; i++) {
      const u = -U + i * bw;
      for (const dir of [1, -1]) {
        const v = dir > 0 ? rv1 + 0.007 : rv0 - 0.007;
        f.box(s, u, base, v, 0.024, H - base + 0.055, 0.014, brickLo);
        f.hip(s, u, H + 0.055, v, 0.024, 0.014, 0.034, sand);
      }
    }
    for (const side of [-1, 1]) {
      const u = side * (U - 0.008), v = rv1 - 0.008;
      f.cyl(s, u, Y, v, 0.044, H - Y + 0.11, brick, 8, 0.044, brickLo);
      f.cyl(s, u, H + 0.11, v, 0.052, 0.014, sand, 8);
      f.cyl(s, u, H + 0.124, v, 0.05, 0.13, copper, 8, 0);
      f.cyl(m, u, H + 0.245, v, 0.004, 0.04, c.col('#c9a24a'), 4);
    }
    for (const sd of sidesOf(-U, rv0, U, rv1)) {
      if (sd.d % 2 === 0) continue;
      const k = clamp(Math.round(sd.w / 0.13), 2, 9);
      for (let i = 0; i < k; i++) {
        const t = -sd.w / 2 + ((i + 0.5) / k) * sd.w;
        for (let j = 0; j < floors; j++) arch(c, sd.cu, sd.cv, sd.nu, sd.nv, t, 0.025, base + j * fh + 0.02, base + j * fh + fh * 0.76, 2000 + row * 300 + sd.d * 90 + i * 7 + j, 0.004);
      }
    }
  });

  // quay wall and the canal the stores load from
  f.flat(s, -hu + 0.03, vf + 0.065, hu - 0.03, hv - 0.025, Y + 0.002, c.col('#3d5f6e'));
  f.rbox(s, -hu + 0.03, vf + 0.045, hu - 0.03, vf + 0.065, Y, 0.022, c.col('#6f675c'), { top: sand });
  for (let i = 0; i < n; i += 2) lantern(c, -U + (i + 0.5) * bw, Y + 0.022, vf + 0.054, 0.014);
  detail(f, () => {
    // flat barge moored below the hoists
    const u = (c.rnd(9) - 0.5) * U;
    f.rbox(s, u - 0.11, vf + 0.072, u + 0.11, V - 0.004, Y + 0.002, 0.022, c.col('#3b3430'), { top: c.col('#8a6a45') });
    for (let i = 0; i < 3; i++) f.box(s, u - 0.06 + i * 0.055, Y + 0.024, vf + 0.094, 0.034, 0.024, 0.028, c.col('#b49264'));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Battersea Power Station, London: brick boiler house, four fluted cream chimneys             */
/* ------------------------------------------------------------------------------------------ */
function buildBattersea(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, e, g, hu, hv } = c;
  ground(c, c.col('#7f7b74'));
  const brick = c.col('#a05a3c');
  const brickHi = c.col('#b36a47');
  const stone = c.col('#dccfae');
  const cream = c.col('#eee7d2');
  const roof = c.col('#55585c');
  const U = hu - 0.05, V = hv - 0.05;
  const yardD = V > 0.7 ? Math.min(0.5, V * 0.4) : 0;
  const z0 = -V + yardD, z1 = V;
  const zm = (z0 + z1) / 2, zh = (z1 - z0) / 2;
  const k = clamp(Math.min(U, zh) / 0.45, 1, 1.18);
  const bu = U * 0.68;
  const tw = clamp(Math.min(U, zh) * 0.37, 0.16, 0.34);
  const H = Y + 0.37 * k;
  const fz0 = z0 + 0.035, fz1 = z1 - 0.035;

  // central boiler house
  f.rbox(s, -bu, fz0, bu, fz1, Y, H - Y, brick, { top: roof });
  parapet(f, -bu, fz0, bu, fz1, H, 0.028, 0.018, brickHi);
  f.rbox(s, -bu - 0.009, fz0 - 0.009, bu + 0.009, fz1 + 0.009, H - 0.035, 0.018, stone);
  f.rbox(s, -bu * 0.55, zm - zh * 0.5, bu * 0.55, zm + zh * 0.5, H, 0.07 * k, brickHi, { top: roof });
  for (const dir of [1, -1] as const) {
    const v = dir > 0 ? fz1 : fz0;
    const span = 2 * (bu - tw / 2) - 0.02;
    const n = clamp(Math.round(span / 0.085), 3, 12);
    const sd: Side = { d: dir > 0 ? 0 : 2, nu: 0, nv: dir, cu: 0, cv: v, w: span };
    for (let i = 0; i < n; i++) {
      const t = -span / 2 + ((i + 0.5) / n) * span;
      pane(c, 0, v, 0, dir, t - (span / n) * 0.17, t + (span / n) * 0.17, Y + 0.11, H - 0.062, 10 + i + (dir > 0 ? 0 : 40));
    }
    for (let i = 0; i <= n; i++) {
      const t = -span / 2 + (i / n) * span;
      proud(c, sd, t, (span / n) * 0.3, 0.012, Y, H - 0.075 - Y, brickHi, stone);
    }
    door(c, 0, v, 0, dir, 0, 0.034, Y, Y + 0.095, 0.0145, false);
    planks(c, v + dir * 0.021, 0.04, Y + 0.025);
    detail(f, () => {
      for (let y = Y + 0.15; y < H - 0.08; y += 0.055) f.face(s, 0, v, 0, dir, -span / 2, span / 2, y, y + 0.004, roof, 0, 0.0062);
    });
  }
  // lower turbine halls either side, with long roof lights
  const th = Y + 0.23 * k;
  const tz = zh - tw - 0.015;
  for (const side of [-1, 1]) {
    const u0 = side > 0 ? bu : -U, u1 = side > 0 ? U : -bu;
    f.rbox(s, u0, zm - tz, u1, zm + tz, Y, th - Y, brick, { top: roof });
    f.rbox(s, u0 - 0.007, zm - tz - 0.007, u1 + 0.007, zm + tz + 0.007, th - 0.028, 0.016, stone);
    const um = (u0 + u1) / 2;
    f.gable(s, um, th, zm, (u1 - u0) * 0.55, 2 * tz - 0.04, 0.045, c.col('#77848c'), false, 0);
    const n = clamp(Math.round((2 * tz) / 0.09), 3, 12);
    const face = side > 0 ? U : -U;
    for (let i = 0; i < n; i++) {
      const t = -tz + ((i + 0.5) / n) * 2 * tz;
      arch(c, face, zm, side, 0, t, (tz / n) * 0.42, Y + 0.05, th - 0.05, 90 + i + (side > 0 ? 0 : 20));
    }
    for (const dir of [1, -1] as const) pane(c, um, zm + dir * tz, 0, dir, -0.02, 0.02, Y + 0.05, th - 0.055, 130 + side + dir * 3);
  }
  // corner towers and their chimneys
  const TH = Y + 0.49 * k;
  const CH = 0.38 * k;
  const cr = tw * 0.31;
  const nr = 12;
  for (const su of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const u = su * bu, v = zm + sz * (zh - tw / 2);
      f.box(s, u, Y, v, tw, TH * 0.86 - Y, tw, brick);
      f.box(s, u, TH * 0.86, v, tw * 0.84, TH * 0.14, tw * 0.84, brickHi);
      f.box(s, u, TH, v, tw * 0.7, 0.036, tw * 0.7, stone);
      for (const t of [-1, 0, 1]) {
        pane(c, u, v + (sz * tw) / 2, 0, sz, t * tw * 0.24 - tw * 0.05, t * tw * 0.24 + tw * 0.05, TH * 0.5, TH * 0.8, 150 + t + su * 5 + sz * 17, 0.004);
        pane(c, u + (su * tw) / 2, v, su, 0, t * tw * 0.24 - tw * 0.05, t * tw * 0.24 + tw * 0.05, TH * 0.5, TH * 0.8, 180 + t + su * 5 + sz * 17, 0.004);
      }
      const base = TH + 0.036;
      const ring = (r: number): Pt2[] => regularRing(nr, r, r, Math.PI / nr, u, v);
      const a = ring(cr * 1.07), b = ring(cr * 0.87);
      for (let i = 0; i < nr; i++) {
        const j = (i + 1) % nr;
        f.quad(s, [a[i][0], base, a[i][1]], [a[j][0], base, a[j][1]], [b[j][0], base + CH, b[j][1]], [b[i][0], base + CH, b[i][1]], i % 2 ? cream : shade(cream, 0.86));
      }
      emitLoft(f, s, ring(cr * 0.97), ring(cr * 0.97), base + CH, base + CH + 0.022, stone, c.col('#2b2724'));
      detail(f, () => emitLoft(f, s, ring(cr * 1.2), ring(cr * 1.17), base + 0.002, base + 0.03, stone, undefined, 0, false));
      if (c.lit > 0) smokePuffs(f, u, base + CH + 0.022, v, cr * 0.82, 4, rgb('#a29f99'), 6, 3);
    }
  }
  for (const side of [-1, 1]) lantern(c, side * 0.055, Y + 0.075, fz1 + 0.022);
  // coal yard and conveyor behind on bigger sites
  if (yardD > 0) {
    const vy = -V + yardD * 0.45;
    const r = Math.min(0.17, yardD * 0.42);
    for (let i = 0; i < 3; i++) {
      const u = -U * 0.6 + i * U * 0.42;
      emitLoft(f, s, regularRing(9, r, r * 0.9, i, u, vy), regularRing(9, r * 0.12, r * 0.1, i, u, vy), Y, Y + r * 0.75, c.col('#26242a'), c.col('#33303a'));
    }
    emitStrut(f, c.m, [U * 0.55, Y + 0.02, vy], [bu * 0.4, H + 0.04, fz0 + 0.06], 0.022, c.col('#6f7a80'));
    f.box(s, U * 0.55, Y, vy, 0.08, 0.07, 0.08, c.col('#8a8f94'));
    detail(f, () => {
      for (let i = 0; i < 4; i++) f.box(g, -U * 0.75 + i * 0.13, Y, -V + 0.03, 0.1, 0.04, 0.045, c.col('#40464c'));
    });
  }
  if (c.lit > 0) f.box(e, 0, H + 0.07 * k, zm, 0.02, 0.016, 0.02, rgb('#ff5a3c'), { e: 0.8 });
}

/* ------------------------------------------------------------------------------------------ */
/* Petronas Towers, Kuala Lumpur: lobed star-plan shafts, setbacks, pinnacles, skybridge       */
/* ------------------------------------------------------------------------------------------ */
/** One eighth of the plan as [degrees, radius]: a sharp point, then a blunter rounded lobe in the inner corner. */
const STAR_SECTOR: [number, number][] = [[0, 1], [14, 0.82], [22.5, 0.9], [31, 0.82]];

/** Two interlocked squares (eight points) with eight lobes between them. */
function starRing(cu: number, r: number): Pt2[] {
  const out: Pt2[] = [];
  for (let k = 0; k < 8; k++) {
    for (const [deg, rr] of STAR_SECTOR) {
      const a = Math.PI / 2 - ((k * 45 + deg) * Math.PI) / 180;
      out.push([cu + Math.cos(a) * r * rr, Math.sin(a) * r * rr]);
    }
  }
  return out;
}

function buildTwinTowers(lot: Lot): void {
  let c = ctx(lot);
  if (c.hv > c.hu * 1.25) c = turned(c);
  const { f, s, e, g, m, hu, hv } = c;
  ground(c, c.col('#b9b4aa'));
  const steel = c.col('#dbe2e6');
  const steelDk = c.col('#abb7c0');
  const glass = c.col('#5e8a82');
  // slender towers about one tower-width apart, each with a round annex on its outer side
  const R = Math.min((hu - 0.03) / 3.15, (hv - 0.05) * 0.7, 0.25);
  const cu = R * 1.8;
  const level = lot.level <= 1 ? 0.9 : lot.level === 2 ? 0.96 : 1.02;
  const T = (1.92 + clamp((R - 0.15) / 0.1, 0, 1) * 0.45) * level;
  /** Height as a share of the real 452 m: skybridge 0.376, setbacks 0.56 to 0.8, top floor 0.83. */
  const at = (share: number): number => Y + T * share;
  const base = Y + 0.1;
  const podU = cu + R * 1.35 + 0.008, podV = Math.min(hv - 0.05, R + 0.03);
  f.rbox(s, -podU, -podV, podU, podV, Y, 0.1, c.col('#cfc7b6'), { top: c.col('#8f969c') });
  for (const sd of sidesOf(-podU, -podV, podU, podV)) {
    const n = clamp(Math.round(sd.w / 0.11), 3, 12);
    for (let i = 0; i < n; i++) {
      const t = -sd.w / 2 + ((i + 0.5) / n) * sd.w;
      pane(c, sd.cu, sd.cv, sd.nu, sd.nv, t - (sd.w / n) * 0.36, t + (sd.w / n) * 0.36, Y + 0.012, Y + 0.07, 10 + sd.d * 19 + i);
    }
  }
  const lit = c.lit > 0;
  /** One band of a plan outline: glass under a steel sunshade, floodlit when `flood` is set. */
  const storey = (lo: Pt2[], mid: Pt2[], hi: Pt2[], y: number, h: number, key: number, flood = 0): void => {
    const gh = h * 0.54;
    for (let i = 0; i < lo.length; i++) {
      const j = (i + 1) % lo.length;
      const q: [V3, V3, V3, V3] = [[lo[i][0], y, lo[i][1]], [lo[j][0], y, lo[j][1]], [mid[j][0], y + gh, mid[j][1]], [mid[i][0], y + gh, mid[i][1]]];
      const tone = i % 2 ? 0.88 : 1;
      if (c.boarded) f.quad(s, q[0], q[1], q[2], q[3], c.wc(shade(c.rnd(key + i) < 0.3 ? BOARD : GLASS, tone)));
      else if (lit && c.rnd(key + i) < c.lit * 0.5) f.quad(e, q[0], q[1], q[2], q[3], mix(glass, rgb('#e8f2ff'), 0.2), 0.2 + 0.14 * c.rnd(key + i + 5000));
      else f.quad(g, q[0], q[1], q[2], q[3], shade(glass, tone));
      const wash = lit ? flood : 0;
      f.quad(wash > 0 ? e : s, [mid[i][0], y + gh, mid[i][1]], [mid[j][0], y + gh, mid[j][1]], [hi[j][0], y + h, hi[j][1]], [hi[i][0], y + h, hi[i][1]], i % 2 ? steelDk : steel, wash);
    }
  };
  const roofCap = (u: number, ring: Pt2[], y: number): void => {
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      f.tri(s, [u, y, 0], [ring[i][0], y, ring[i][1]], [ring[j][0], y, ring[j][1]], steelDk);
    }
  };
  /** Shaft or setback tier from y0 to y1, its walls leaning in from radius r0 to r1. */
  const tier = (u: number, r0: number, r1: number, y0: number, y1: number, key: number, flood: (k: number) => number): void => {
    const n = Math.max(1, Math.round((y1 - y0) / 0.1));
    const h = (y1 - y0) / n;
    const ring = (t: number): Pt2[] => starRing(u, r0 + (r1 - r0) * t);
    for (let k = 0; k < n; k++) storey(ring(k / n), ring((k + 0.54) / n), ring((k + 1) / n), y0 + k * h, h, key + k * 37, flood(k));
    roofCap(u, ring(1), y1);
  };
  /** Setbacks as [from, to, radius at the foot, radius at the head]. */
  const setbacks: [number, number, number, number][] = [
    [0.56, 0.685, 0.9, 0.88],
    [0.685, 0.772, 0.79, 0.75],
    [0.772, 0.801, 0.68, 0.65],
    [0.801, 0.83, 0.55, 0.45],
  ];
  for (const side of [-1, 1]) {
    const u = side * cu;
    tier(u, R, R, base, at(0.56), 100 + side * 3, (k) => (k % 3 === 2 ? 0.32 : 0));
    setbacks.forEach(([from, to, r0, r1], t) => tier(u, R * r0, R * r1, at(from), at(to), 900 + t * 131 + side, () => 0.46));
    // round annex, half the height of the tower
    const annex = regularRing(10, R * 0.45, R * 0.45, 0, side * (cu + R * 0.9), 0);
    const bands = Math.max(2, Math.round((at(0.4) - base) / 0.1));
    const bh = (at(0.4) - base) / bands;
    for (let k = 0; k < bands; k++) storey(annex, annex, annex, base + k * bh, bh, 2000 + side * 7 + k * 13);
    roofCap(side * (cu + R * 0.9), annex, at(0.4));
    // pinnacle: tapered cap, mast, ring ball and spire ball
    const y = at(0.83), p = T * 0.17;
    emitLoft(f, lit ? e : s, regularRing(8, R * 0.3, R * 0.3, 0, u, 0), regularRing(8, 0.012, 0.012, 0, u, 0), y, y + p * 0.3, steel, undefined, lit ? 0.5 : 0, false);
    if (lit) f.cyl(e, u, y + p * 0.3, 0, 0.012, p * 0.13, steel, 6, 0.009, steel, 0.7);
    f.cyl(m, u, y + p * 0.25, 0, 0.008, p * 0.72, steel, 6, 0.004);
    f.ellipsoid(m, u, y + p * 0.5, 0, 0.022, 0.018, 0.022, steel, 8, 4);
    f.ellipsoid(m, u, y + p * 0.84, 0, 0.012, 0.01, 0.012, steel, 6, 4);
    if (lit) f.cyl(e, u, y + p * 0.95, 0, 0.006, p * 0.05, rgb('#ff4a3c'), 5, 0.005, rgb('#ff4a3c'), 0.85);
    detail(f, () => {
      const ring = starRing(u, R + 0.003);
      for (let i = 0; i < ring.length; i += STAR_SECTOR.length) emitStrut(f, m, [ring[i][0], base, ring[i][1]], [ring[i][0], at(0.56), ring[i][1]], 0.004, steel);
    });
  }
  // two-deck skybridge at floors 41-42, on inverted-V legs that spring from floor 29
  const by = at(0.376);
  const half = cu - R * 0.72;
  const bd = clamp(R * 0.17, 0.028, 0.06);
  f.rbox(s, -half, -bd, half, bd, by, 0.062, steel, { top: steelDk });
  if (lit) for (const dir of [1, -1] as const) f.face(e, 0, dir * bd, 0, dir, -(cu - R), cu - R, by + 0.001, by + 0.006, steel, 0.6, 0.004);
  for (const dir of [1, -1] as const) {
    for (const y of [by + 0.008, by + 0.036]) pane(c, 0, dir * bd, 0, dir, -(cu - R), cu - R, y, y + 0.018, 700 + dir + Math.round(y * 100), 0.004);
  }
  for (const side of [-1, 1]) emitStrut(f, m, [0, by, 0], [side * (cu - R * 0.74), at(0.268), 0], 0.008, steelDk);
  // entrance and forecourt
  door(c, 0, podV, 0, 1, 0, 0.05, Y, Y + 0.075, 0.007, false);
  f.rbox(s, -0.07, podV - 0.004, 0.07, Math.min(hv - 0.02, podV + 0.035), Y + 0.078, 0.01, steel);
  for (const side of [-1, 1]) lampPost(f, side * (hu - 0.045), hv - 0.04, Y, 0.09, lit);
  detail(f, () => {
    f.box(s, 0, Y + 0.1, 0, R * 0.4, 0.014, podV * 0.8, c.wc(P.hvac));
    if (hv - podV > 0.16) {
      for (const side of [-1, 1]) bench(f, side * podU * 0.5, podV + 0.09, true, Y);
      f.cyl(s, 0, Y, podV + (hv - podV) * 0.55, 0.07, 0.022, c.col('#d8d2c4'), 12, 0.07, c.col('#5c93a8'));
    }
  });
  if (hv - podV > 0.3 && !c.boarded) for (let i = -2; i <= 2; i += 1) if (i) f.tree(i * hu * 0.36, podV + (hv - podV) * 0.55, 0.45, c.rnd(40 + i), false, Y);
}

/* ------------------------------------------------------------------------------------------ */
/* GUM, Moscow: long arched facade, tent-roofed towers, glass vaults and dome, lamp outlines   */
/* ------------------------------------------------------------------------------------------ */
function buildArcadeStore(lot: Lot): void {
  let c = ctx(lot);
  if (c.hv > c.hu * 1.25) c = turned(c);
  const { f, s, e, g, m, hu, hv } = c;
  ground(c, c.col('#8f8780'));
  const cream = c.col('#dfcba2');
  const white = c.col('#efe6d0');
  const granite = c.col('#94564a');
  const green = c.col('#5f8574');
  const lit = c.lit > 0;
  const U = hu - 0.06, V = hv - 0.085;
  const base = Y + 0.028;
  const fh = c.area >= 4 ? 0.115 : 0.095;
  const H = base + fh * 3 + 0.02;
  f.rbox(s, -U, -V, U, V, Y, H - Y, cream, { top: c.col('#7c8a86') });
  f.rbox(s, -U - 0.005, -V - 0.005, U + 0.005, V + 0.005, Y, base - Y, granite);
  for (const y of [base + fh, base + 3 * fh]) f.rbox(s, -U - 0.007, -V - 0.007, U + 0.007, V + 0.007, y - 0.004, 0.012, white);
  parapet(f, -U, -V, U, V, H, 0.025, 0.016, white);

  const pw = clamp(U * 0.2, 0.08, 0.2);
  for (const sd of sidesOf(-U, -V, U, V)) {
    const n = clamp(Math.round(sd.w / 0.1), 4, 20);
    const bw = sd.w / n;
    for (let i = 0; i < n; i++) {
      const t = -sd.w / 2 + (i + 0.5) * bw;
      if (sd.d === 0 && (Math.abs(t) < pw + 0.1 || Math.abs(t) > U - 0.09)) continue;
      const key = 20 + sd.d * 97 + i * 5;
      arch(c, sd.cu, sd.cv, sd.nu, sd.nv, t, bw * 0.36, base + 0.006, base + fh - 0.018, key, 0.004);
      arch(c, sd.cu, sd.cv, sd.nu, sd.nv, t, bw * 0.28, base + fh + 0.02, base + 2 * fh - 0.008, key + 1, 0.004);
      arch(c, sd.cu, sd.cv, sd.nu, sd.nv, t, bw * 0.28, base + 2 * fh + 0.012, base + 3 * fh - 0.012, key + 2, 0.004);
      detail(f, () => proud(c, sd, t - bw / 2, 0.012, 0.006, base + fh + 0.008, 2 * fh - 0.012, white));
    }
    // strings of lamps tracing the cornices
    detail(f, () => {
      for (const y of [base + fh - 0.002, base + 3 * fh - 0.002]) {
        f.face(lit ? e : s, sd.cu, sd.cv, sd.nu, sd.nv, -sd.w / 2 + 0.004, sd.w / 2 - 0.004, y, y + 0.006, lit ? rgb('#ffd890') : white, lit ? 0.5 : 0, 0.0095);
      }
    });
  }
  // glass roof: three long vaults parallel to the front, three cross vaults, and a dome over the central fountain
  const D = 2 * V;
  const vr = D * 0.095;
  const rise = Math.min(0.11, vr);
  const glazing = c.boarded ? c.col('#6d7a7c') : c.col('#9cc3cf');
  const roofBat = lit ? e : g;
  const roofCol = lit ? mix(glazing, WARM, 0.2) : glazing;
  const roofE = lit ? 0.14 : 0;
  const lane = (i: number): number => -V + D * (0.2 + 0.28 * i);
  for (let i = 0; i < 3; i++) {
    const vc = lane(i);
    f.barrelU(roofBat, -U + 0.05, U - 0.05, vc - vr, vc + vr, H, rise, roofCol, 8, roofE, glazing);
    detail(f, () => {
      const n = clamp(Math.round((2 * U - 0.1) / 0.14), 3, 9);
      for (let k = 0; k <= n; k++) {
        const u = -U + 0.056 + (k / n) * (2 * U - 0.12);
        barrelRibU(f, m, u, u + 0.008, vc - vr, vc + vr, H, rise, c.col('#58666a'), 8);
      }
    });
  }
  const cw = Math.min(vr * 0.8, U * 0.14);
  for (const u of [-U * 0.56, 0, U * 0.56]) f.barrelV(roofBat, u - cw, u + cw, lane(0), lane(2), H, rise * 0.84, roofCol, 8, roofE, glazing);
  const dr = Math.min(vr * 1.2, U * 0.24);
  const dome = (r: number): Pt2[] => regularRing(10, r, r, Math.PI / 10, 0, lane(1));
  const domeY = H + rise * 0.75;
  emitLoft(f, s, dome(dr), dome(dr), H, domeY, white, undefined, 0, false);
  const profile: [number, number][] = [[1.04, 0], [0.86, 0.45], [0.52, 0.78], [0.08, 0.94]];
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1], [r1, y1] = profile[i];
    emitLoft(f, roofBat, dome(dr * r0), dome(dr * r1), domeY + dr * y0, domeY + dr * y1, roofCol, undefined, roofE, false);
  }
  f.cyl(m, 0, domeY + dr * 0.92, lane(1), 0.006, 0.045, c.col('#58666a'), 5, 0);
  // central gate pavilion with its rounded gable, flanked by twin tent towers
  const pv0 = V - 0.09, pv1 = V + 0.028;
  const pTop = H + 0.085;
  f.rbox(s, -pw, pv0, pw, pv1, Y, pTop - Y, cream);
  f.rbox(s, -pw - 0.008, pv0 - 0.008, pw + 0.008, pv1 + 0.008, pTop - 0.016, 0.012, white);
  f.barrelV(s, -pw, pw, pv0, pv1, pTop, pw * 0.8, green, 10, 0, white);
  arch(c, 0, pv1, 0, 1, 0, pw * 0.62, base + fh + 0.02, pTop - 0.03, 600, 0.004, GLASS, 8);
  door(c, 0, pv1, 0, 1, 0, pw * 0.55, Y, base + fh - 0.01, 0.006);
  planks(c, pv1 + 0.012, pw * 0.6, Y + 0.03);
  arch(c, 0, pv1, 0, 1, 0, pw * 0.34, pTop + 0.008, pTop + pw * 0.55, 601, 0.004, GLASS, 6);
  const tower = (u: number, w: number, th: number, tent: number): void => {
    const v = V - 0.022;
    f.box(s, u, Y, v, w, th - Y, w, cream);
    f.box(s, u, th - 0.02, v, w + 0.012, 0.012, w + 0.012, white);
    f.box(s, u, th, v, w * 0.76, 0.036, w * 0.76, white);
    emitLoft(f, s, regularRing(8, w * 0.52, w * 0.52, Math.PI / 8, u, v), regularRing(8, 0.006, 0.006, Math.PI / 8, u, v), th + 0.036, th + 0.036 + tent, green, undefined, 0, false);
    f.cyl(m, u, th + 0.028 + tent, v, 0.004, 0.05, c.col('#d4af37'), 4);
    f.ellipsoid(m, u, th + 0.07 + tent, v, 0.009, 0.009, 0.009, c.col('#d4af37'), 6, 4);
    for (const y of [base + fh + 0.02, base + 2 * fh + 0.012, H + 0.012]) {
      if (y + 0.05 > th) continue;
      arch(c, u, v + w / 2, 0, 1, 0, w * 0.2, y, y + 0.05, 620 + Math.round(u * 100) + Math.round(y * 50), 0.004);
    }
    door(c, u, v + w / 2, 0, 1, 0, w * 0.26, Y, base + fh - 0.03, 0.006);
    detail(f, () => {
      for (const x of [-1, 1]) f.face(lit ? e : s, u + (x * w) / 2, v + w / 2, 0, 1, x > 0 ? -0.007 : 0.001, x > 0 ? -0.001 : 0.007, base + fh, th - 0.025, lit ? rgb('#ffd890') : white, lit ? 0.5 : 0, 0.003);
    });
  };
  for (const side of [-1, 1]) {
    tower(side * (pw + 0.045), 0.08, H + 0.13, 0.17);
    tower(side * (U - 0.036), 0.076, H + 0.07, 0.11);
    lantern(c, side * (pw + 0.045), base + fh - 0.01, V + 0.032);
  }
  detail(f, () => {
    if (c.boarded) return;
    for (const side of [-1, 1]) {
      lampPost(f, side * U * 0.55, hv - 0.032, Y, 0.09, lit);
      bench(f, side * U * 0.75, hv - 0.04, true, Y);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Hofbrauhaus, Munich: cream beer hall, shaped gable, steep red roof, oriel, blue-white flags */
/* ------------------------------------------------------------------------------------------ */
function buildBeerHall(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, m, hu, hv } = c;
  ground(c, c.col('#9d978c'));
  const wall = c.col('#e6d3a8');
  const trim = c.col('#f3ecd8');
  const stone = c.col('#aaa397');
  const tile = c.col('#a84a34');
  const lit = c.lit > 0;
  const U = hu - 0.065;
  const V = hv - 0.045;
  const v0 = -V;
  const v1 = V > 0.7 ? -V + Math.max(0.8, V) : V - 0.145;
  const gH = Y + 0.135;
  const fh = 0.098;
  const H = gH + 2 * fh + 0.012;
  const rise = clamp((v1 - v0) * 0.26, 0.15, 0.22);
  f.rbox(s, -U, v0, U, v1, Y, H - Y, wall);
  f.rbox(s, -U - 0.006, v0 - 0.006, U + 0.006, v1 + 0.006, Y, 0.032, stone);
  f.rbox(s, -U - 0.008, v0 - 0.008, U + 0.008, v1 + 0.008, gH - 0.006, 0.014, trim);
  f.rbox(s, -U - 0.012, v0 - 0.012, U + 0.012, v1 + 0.012, H - 0.019, 0.015, trim);
  const vm = (v0 + v1) / 2;
  f.gable(s, 0, H, vm, 2 * U, v1 - v0, rise, tile, true, 0);
  for (const x of [-1, 1]) {
    const u = x * (U + 0.003);
    if (x > 0) f.tri(s, [u, H, v1], [u, H, v0], [u, H + rise, vm], wall);
    else f.tri(s, [u, H, v0], [u, H, v1], [u, H + rise, vm], wall);
    pane(c, u, vm, x, 0, -0.022, 0.022, H + 0.025, H + 0.068, 5 + x, 0.004);
  }
  // chimneys on the ridge
  for (const x of [-1, 1]) {
    f.box(s, x * U * 0.66, H + rise * 0.55, vm, 0.04, rise * 0.7, 0.04, wall);
    f.box(s, x * U * 0.66, H + rise * 1.25, vm, 0.054, 0.014, 0.054, stone);
  }

  // middle bay with three vaulted doorways and the scrolled gable
  const gw = clamp(U * 0.42, 0.15, 0.36);
  const fz = v1 + 0.016;
  f.rbox(s, -gw, v1 - 0.05, gw, fz, Y, H - Y - 0.02, wall);
  f.gable(s, 0, H, (vm + fz - 0.004) / 2, gw * 1.8, fz - 0.004 - vm, rise * 0.94, shade(tile, 0.92), false, 0);
  const gTop = steppedGable(f, -gw * 0.92, gw * 0.92, v1 + 0.016, H - 0.02, rise + 0.07, wall, trim, 4);
  f.cyl(m, 0, gTop - 0.004, v1 + 0.008, 0.007, 0.05, c.col('#c9a24a'), 5, 0);
  arch(c, 0, v1 + 0.02, 0, 1, 0, 0.028, H + 0.004, H + 0.056, 31, 0.004, GLASS, 6);
  // the crowned HB badge on the gable
  f.face(s, 0, v1 + 0.02, 0, 1, -0.022, 0.022, H + 0.068, H + 0.106, c.col('#2f5f9e'), 0, 0.004);
  f.face(s, 0, v1 + 0.02, 0, 1, -0.016, 0.016, H + 0.109, H + 0.123, c.col('#c9a24a'), 0, 0.004);
  for (let i = -1; i <= 1; i++) {
    const t = i * gw * 0.62;
    archFace(f, s, 0, fz, 0, 1, t, gw * 0.27, Y, gH - 0.014, stone, 0, 0.003, 8);
    door(c, 0, fz, 0, 1, t, gw * 0.2, Y, gH - 0.03, 0.006);
    for (let k = 0; k < 2; k++) arch(c, 0, fz, 0, 1, t, gw * 0.17, gH + k * fh + 0.022, gH + k * fh + 0.075, 40 + i * 3 + k, 0.004);
    if (i < 1) lantern(c, t + gw * 0.31, Y + 0.088, fz + 0.012);
  }
  planks(c, fz + 0.012, gw * 0.8, Y + 0.025);

  // windows round the hall
  for (const sd of sidesOf(-U, v0, U, v1)) {
    const n = clamp(Math.round(sd.w / 0.13), 3, 14);
    const bw = sd.w / n;
    for (let i = 0; i < n; i++) {
      const t = -sd.w / 2 + (i + 0.5) * bw;
      if (sd.d === 0 && Math.abs(t) < gw + bw * 0.3) continue;
      arch(c, sd.cu, sd.cv, sd.nu, sd.nv, t, bw * 0.31, Y + 0.04, gH - 0.02, 100 + sd.d * 53 + i, 0.004);
      for (let k = 0; k < 2; k++) {
        const y = gH + k * fh + 0.022;
        pane(c, sd.cu, sd.cv, sd.nu, sd.nv, t - bw * 0.22, t + bw * 0.22, y, y + 0.054, 120 + sd.d * 53 + i * 3 + k, 0.004);
        detail(f, () => {
          proud(c, sd, t, bw * 0.56, 0.009, y + 0.056, 0.009, trim);
          proud(c, sd, t, bw * 0.54, 0.011, y - 0.009, 0.007, stone);
        });
      }
    }
  }
  // little dormers
  detail(f, () => {
    const half = (v1 - v0) / 2;
    for (const x of [-1, 1]) {
      const u = x * (gw + (U - gw) * 0.5);
      const y = H + rise * 0.3, v = vm + half * 0.7;
      f.box(s, u, y - 0.012, v - 0.012, 0.052, 0.052, 0.05, wall);
      f.gable(s, u, y + 0.04, v - 0.012, 0.062, 0.06, 0.028, tile, false, 0);
      pane(c, u, v + 0.013, 0, 1, -0.015, 0.015, y + 0.004, y + 0.032, 300 + x, 0.003);
    }
  });
  // oriel on the corner with its pointed cap
  const side = c.rnd(2) < 0.5 ? -1 : 1;
  const ou = side * (U - 0.012), ov = v1 - 0.012;
  const ring = (r: number): Pt2[] => regularRing(8, r, r, Math.PI / 2 + Math.PI / 8, ou, ov);
  const r = 0.056;
  emitLoft(f, s, ring(0.014), ring(r), gH - 0.045, gH + 0.008, stone, undefined, 0, false);
  emitLoft(f, s, ring(r), ring(r), gH + 0.008, H + 0.045, wall, undefined, 0, false);
  const o = ring(r);
  for (let k = 0; k < 2; k++) {
    const y0 = gH + 0.03 + k * fh, y1 = y0 + 0.05;
    for (const i of [7, 0, 1]) {
      const a = o[i], b = o[(i + 1) % 8];
      const lamp = lit && c.rnd(330 + i + k * 9) < c.lit;
      onFacet(f, lamp ? c.e : s, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], 0.2, 0.8, 0, 1, c.boarded ? c.wc(BOARD) : lamp ? mix(GLASS, WARM, 0.14) : GLASS, lamp ? 0.5 : 0);
    }
  }
  emitLoft(f, s, ring(r + 0.01), ring(0.004), H + 0.045, H + 0.19, shade(tile, 0.86), undefined, 0, false);
  f.cyl(m, ou, H + 0.17, ov, 0.004, 0.05, c.col('#c9a24a'), 4);

  // blue and white flags over the doors
  for (const x of [-1, 1]) {
    const u = x * gw * 0.31;
    f.box(m, u, gH + fh + 0.02, fz + 0.024, 0.005, 0.005, 0.048, c.wc(P.steelDark));
    if (c.boarded) continue;
    for (let k = 0; k < 4; k++) {
      f.box(s, u, gH + fh + 0.02 - (k + 1) * 0.018, fz + 0.034, 0.005, 0.018, 0.026, c.col(k % 2 === (x > 0 ? 0 : 1) ? '#f4f5f2' : '#3f7fc4'));
    }
  }
  // beer garden in front: chestnuts, barrels and trestle tables
  const front = v1 + 0.05;
  const gd = V - front;
  const rowsN = gd > 0.35 ? 2 : 1;
  const nt = clamp(Math.round((2 * U) / 0.24), 3, 8);
  detail(f, () => {
    for (let j = 0; j < rowsN; j++) {
      for (let i = 0; i < nt; i++) {
        const u = -U + ((i + 0.5) / nt) * 2 * U;
        if (j === 0 && Math.abs(u) < 0.07) continue;
        const v = front + ((j + 0.55) / rowsN) * gd;
        f.box(s, u, Y, v, 0.012, 0.022, 0.012, c.col('#5d4027'));
        f.box(s, u, Y + 0.022, v, 0.08, 0.007, 0.034, c.col('#9a6e42'));
        for (const x of [-1, 1]) f.box(s, u, Y, v + x * 0.031, 0.08, 0.016, 0.011, c.col('#7a5434'));
      }
    }
    for (const x of [-1, 1]) {
      f.hcylV(s, v1 + 0.012, v1 + 0.052, x * (U - 0.1), Y + 0.024, 0.024, c.col('#8a5a30'), 8);
    }
  });
  if (!c.boarded && gd > 0.3) for (const x of [-1, 1]) for (let j = 0; j < 2; j++) f.tree(x * (U - 0.1), front + gd * (0.3 + 0.45 * j), 0.5, c.rnd(60 + x + j * 3), false, Y);
}

/* ------------------------------------------------------------------------------------------ */
/* Trellick Tower, London: concrete slab, detached lift tower, bridges every third floor       */
/* ------------------------------------------------------------------------------------------ */
function buildTrellick(lot: Lot): void {
  let c = ctx(lot);
  if (c.hv > c.hu * 1.25) c = turned(c);
  const { f, s, m, hu, hv } = c;
  ground(c, c.col('#9a968c'));
  const concrete = c.col('#b4ada0');
  const concreteDk = c.col('#968f83');
  const dark = c.col('#4d4a45');
  const U = hu - 0.045, V = hv - 0.045;
  // kept narrow on big lots: the real slab reads as a tower, much taller than it is long
  const total = Math.min(2 * U, 1.1);
  const left = -total / 2, right = total / 2;
  const tw = 0.105, gap = 0.075;
  const tu1 = right - 0.018, tu0 = tu1 - tw;
  const su0 = left, su1 = tu0 - gap;
  const sd = clamp(V * 0.3, 0.13, 0.17);
  const deep = V > 0.7;
  const vc = deep ? -V * 0.45 : 0;
  const fh = 0.068;
  const floors = 14 + clamp(lot.level, 1, 3) + (c.area >= 4 ? 2 : 0);
  const base = Y + 0.06;
  const H = base + floors * fh;

  f.rbox(s, su0, vc - sd, su1, vc + sd, Y, H - Y, concrete, { top: concreteDk });
  parapet(f, su0, vc - sd, su1, vc + sd, H, 0.026, 0.016, concreteDk);
  const um = (su0 + su1) / 2, sw = su1 - su0;
  const bays = clamp(Math.round(sw / 0.092), 5, 16);
  const bw = sw / bays;
  const panel = ['#b5552f', '#2f6d78', '#c99a2e', '#e4ddcc'].map((h) => c.col(h));
  for (const dir of [1, -1] as const) {
    const face = vc + dir * sd;
    for (let i = 0; i < bays; i++) pane(c, um, face, 0, dir, -sw / 2 + i * bw + 0.008, -sw / 2 + (i + 1) * bw - 0.008, Y + 0.006, base - 0.016, 5 + i + (dir > 0 ? 0 : 20), 0.004, dark);
    for (let k = 0; k < floors; k++) {
      const y = base + k * fh;
      // a deep concrete balcony front under each strip of windows
      f.box(s, um, y, face + dir * 0.009, sw - 0.012, 0.025, 0.018, k % 2 ? concrete : shade(concrete, 1.06));
      for (let i = 0; i < bays; i++) {
        const t = -sw / 2 + (i + 0.5) * bw;
        pane(c, um, face, 0, dir, t - bw * 0.4, t + bw * 0.4, y + 0.029, y + fh - 0.006, 100 + k * 23 + i + (dir > 0 ? 0 : 600));
      }
      detail(f, () => {
        const i = Math.floor(c.rnd(2000 + k * 3 + dir) * bays);
        f.face(s, um, face, 0, dir, -sw / 2 + i * bw + 0.012, -sw / 2 + (i + 1) * bw - 0.012, y + 0.004, y + 0.022, panel[(k + i) % panel.length], 0, 0.021);
      });
    }
    // upright fins dividing the flats
    detail(f, () => {
      for (let i = 1; i < bays; i += 2) f.box(s, su0 + i * bw, base, face + dir * 0.022, 0.007, H - base, 0.008, concreteDk);
    });
  }
  for (const x of [-1, 1]) {
    const u = x > 0 ? su1 : su0;
    for (let k = 0; k < floors; k++) pane(c, u, vc, x, 0, -sd * 0.18, sd * 0.18, base + k * fh + 0.02, base + k * fh + fh - 0.012, 1300 + k + x * 40);
  }
  // rooftop plant on the slab
  f.rbox(s, um - sw * 0.28, vc - sd * 0.5, um + sw * 0.05, vc + sd * 0.4, H, 0.055, concreteDk);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(m, um + sw * (0.14 + i * 0.1), H, vc, 0.014, 0.032, c.col('#6c7278'), 6);
  });

  // lift and stair tower, its slit windows, the bridges and the jutting boiler house
  const TH = H + 0.07;
  const td = 0.062;
  f.rbox(s, tu0, vc - td, tu1, vc + td, Y, TH - Y, concrete);
  const tm = (tu0 + tu1) / 2;
  for (let k = 0; k < floors; k++) {
    const y = base + k * fh;
    for (const dir of [1, -1] as const) pane(c, tm, vc + dir * td, 0, dir, -0.008, 0.008, y + 0.012, y + 0.05, 1500 + k + dir * 50);
    if (k % 3 === 2) {
      f.rbox(s, su1 - 0.006, vc - 0.03, tu0 + 0.006, vc + 0.03, y - 0.006, 0.052, concreteDk);
      for (const dir of [1, -1] as const) pane(c, (su1 + tu0) / 2, vc + dir * 0.03, 0, dir, -gap / 2 + 0.01, gap / 2 - 0.01, y + 0.008, y + 0.032, 1700 + k + dir * 50);
    }
  }
  f.rbox(s, tu0 - 0.04, vc - 0.1, right, vc + 0.1, TH, 0.11, concrete, { top: concreteDk });
  f.rbox(s, tu0 - 0.026, vc - 0.086, right - 0.01, vc + 0.086, TH + 0.11, 0.018, dark);
  const hm = (tu0 - 0.04 + right) / 2, hw = (right - tu0 + 0.04) / 2;
  for (const dir of [1, -1] as const) pane(c, hm, vc + dir * 0.1, 0, dir, -hw + 0.012, hw - 0.012, TH + 0.048, TH + 0.074, 1900 + dir, 0.004);
  pane(c, right, vc, 1, 0, -0.082, 0.082, TH + 0.048, TH + 0.074, 1905, 0.004);
  for (const x of [-1, 1]) f.cyl(m, tm + x * 0.028, TH + 0.128, vc, 0.01, 0.07, c.col('#5c6166'), 6);

  door(c, um, vc + sd, 0, 1, 0, 0.04, Y, base - 0.014, 0.0065, false);
  planks(c, vc + sd + 0.012, 0.045, Y + 0.012, 2);
  f.rbox(s, um - 0.07, vc + sd, um + 0.07, vc + sd + 0.05, base - 0.012, 0.01, dark);
  lantern(c, um + 0.058, Y + 0.03, vc + sd + 0.024);

  if (deep) {
    // low maisonettes closing the estate in front of the tower
    const z0 = V * 0.22, z1 = V * 0.62, lh = Y + 0.23;
    f.rbox(s, -total / 2, z0, total / 2, z1, Y, lh - Y, concreteDk, { top: dark });
    // roof of the low block: coping, then planted terraces and roof lights turn about, and stair heads
    parapet(f, -total / 2, z0, total / 2, z1, lh, 0.018, 0.016, concrete);
    const plots = clamp(Math.round(total / 0.17), 4, 10);
    const pw = (total - 0.05) / plots;
    const za = z0 + 0.035, zb = z1 - 0.035;
    for (let i = 0; i < plots; i++) {
      const u0 = -total / 2 + 0.025 + i * pw + 0.012, u1 = u0 + pw - 0.024;
      if (i % 2 === 0) {
        f.rbox(s, u0, za, u1, zb, lh, 0.014, concrete, { top: c.col(c.boarded ? '#76704f' : '#678f48') });
      } else {
        f.rbox(s, u0, (za + zb) / 2, u1, zb, lh, 0.012, concrete);
        const on = c.lit > 0 && c.rnd(2600 + i) < 0.7;
        f.flat(on ? c.e : s, u0 + 0.01, (za + zb) / 2 + 0.01, u1 - 0.01, zb - 0.01, lh + 0.0145, on ? c.col('#e8d3a2') : GLASS, on ? 0.34 : 0);
        f.rbox(s, u0 + 0.01, za, u1 - 0.01, (za + zb) / 2 - 0.02, lh, 0.038, concrete, { top: concreteDk });
      }
    }
    for (const face of sidesOf(-total / 2, z0, total / 2, z1)) {
      const n = clamp(Math.round(face.w / 0.1), 4, 16);
      for (let i = 0; i < n; i++) {
        const t = -face.w / 2 + ((i + 0.5) / n) * face.w;
        for (let k = 0; k < 2; k++) pane(c, face.cu, face.cv, face.nu, face.nv, t - (face.w / n) * 0.34, t + (face.w / n) * 0.34, Y + 0.04 + k * 0.095, Y + 0.095 + k * 0.095, 2200 + face.d * 80 + i * 2 + k);
      }
    }
  }
  if (hv - sd > 0.2) {
    for (const x of [-1, 1]) {
      if (!c.boarded) f.tree(x * (hu - 0.14), hv - 0.14, 0.42, c.rnd(80 + x), false, Y);
      lampPost(f, x * total * 0.2, hv - 0.05, Y, 0.09, c.lit > 0);
    }
    detail(f, () => bench(f, 0, hv - 0.06, true, Y));
  }
}

/* ------------------------------------------------------------------------------------------ */
export const MORE_DESIGNS: RealWorldDesign[] = [
  { id: 'trulli_cottages', structure: 'house', label: 'Cone-roofed stone cottages', inspiredBy: 'Trulli, Alberobello', minEra: 1, maxEra: 3, build: buildTrulli },
  { id: 'roman_courtyard_house', structure: 'villa', label: 'Roman courtyard house', inspiredBy: 'House of the Vettii, Pompeii', minEra: 1, maxEra: 3, build: buildDomus },
  { id: 'parthenon_temple', structure: 'shrine', label: 'Columned marble temple', inspiredBy: 'Parthenon, Athens', minEra: 1, maxEra: 3, build: buildParthenon },
  { id: 'djenne_mud_mosque', structure: 'shrine', label: 'Mud-brick great mosque', inspiredBy: 'Great Mosque, Djenne', minEra: 1, maxEra: 3, build: buildMudMosque },
  { id: 'istanbul_covered_bazaar', structure: 'market', label: 'Domed covered bazaar', inspiredBy: 'Grand Bazaar, Istanbul', minEra: 1, maxEra: 3, build: buildBazaar },
  { id: 'fagus_glass_works', structure: 'factory', label: 'Glass-walled works', inspiredBy: 'Fagus Factory, Alfeld', minEra: 3, build: buildGlassWorks },
  { id: 'speicherstadt_stores', structure: 'warehouse', label: 'Gabled brick canal warehouses', inspiredBy: 'Speicherstadt, Hamburg', minEra: 3, build: buildCanalStores },
  { id: 'battersea_power', structure: 'power_plant', label: 'Four-chimney brick coal plant', inspiredBy: 'Battersea Power Station, London', minEra: 3, build: buildBattersea },
  { id: 'petronas_twin_towers', structure: 'office_tower', label: 'Linked twin towers', inspiredBy: 'Petronas Towers, Kuala Lumpur', minEra: 5, build: buildTwinTowers },
  { id: 'gum_arcades', structure: 'emporium', label: 'Glass-roofed arcade store', inspiredBy: 'GUM, Moscow', minEra: 3, build: buildArcadeStore },
  { id: 'hofbrauhaus_beer_hall', structure: 'tavern', label: 'Gabled beer hall', inspiredBy: 'Hofbrauhaus, Munich', minEra: 3, build: buildBeerHall },
  { id: 'trellick_flats', structure: 'apartment', label: 'Concrete flats with a lift tower', inspiredBy: 'Trellick Tower, London', minEra: 4, build: buildTrellick },
];
