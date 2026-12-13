/**
 * Office towers (and one stock exchange) modelled on real buildings. Render-only.
 * Randomness comes from lot.r salts 500-519; nothing is emissive unless the lot is powered and in use.
 */
import type { GeoBatch, V3 } from '../../geoKit.ts';
import {
  Frame,
  Lot,
  P,
  RGB,
  bench,
  detail,
  farOnly,
  flagPole,
  hash01,
  lampPost,
  mix,
  pad,
  rgb,
  shade,
  weatherCol,
} from '../kit.ts';
import {
  COOL_LIT,
  Pt2,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  rectRing,
  regularRing,
} from '../world/shared.ts';
import type { RealWorldDesign } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared pieces                                                                               */
/* ------------------------------------------------------------------------------------------ */
/** Office window glow (materials3d office schedule band). */
const GLOW = 0.19;
/** Lit beams, ledges and rims: under 0.12 is a steady faint glow; window-strength white trim blooms. */
const TRIM_GLOW = 0.07;
/** Strongest steady glow: from 0.12 up the window schedule switches faces off and flickers them. */
const BRIGHT_TRIM = 0.115;
const PLYWOOD = rgb('#8a7350');
const MEMBRANE = rgb('#5d6268');

/**
 * Floodlighting (shared by the real-world files). `draw` adds geometry to the batch it is given; on a powered lot all of
 * it gets the same steady glow `e` (keep it under 0.12), otherwise it goes into `dead` unlit. The glow takes its hue
 * from the surface, so dark iron or brick lights up warm. Call it inside detail(), never the other way round.
 */
export function floodlight(f: Frame, on: boolean, e: number, draw: (bat: GeoBatch) => void, dead: GeoBatch = f.b.s): void {
  if (!on) {
    // floodlit parts skip the city colour grade when lit, so keep the same stone when dark
    const plain = f.plain;
    f.plain = true;
    draw(dead);
    f.plain = plain;
    return;
  }
  const into = f.b.e.sink ?? f.b.e;
  const from = into.emis.length;
  draw(f.b.e);
  for (let i = from; i < into.emis.length; i++) into.emis[i] = e;
  into.useEmis = true;
}

interface Ctx {
  boarded: boolean;
  on: boolean;
  seed: number;
  /** Height multiplier from level, footprint and a little per-lot variation. */
  k: number;
  /** Half width of the main shaft: towers stay slim and give the extra land to the plaza. */
  R: number;
  wc: (c: RGB) => RGB;
  /** Weathered glass; abandoned panes go dull and muddy. */
  glass: (c: RGB) => RGB;
}

function context(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const half = Math.min(lot.hu, lot.hv);
  const level = lot.level <= 1 ? 0.86 : lot.level === 2 ? 0.94 : 1;
  const foot = half > 1.2 ? 1.17 : half > 0.7 ? 1.09 : lot.w * lot.h > 1 ? 1.03 : 1;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  return {
    boarded,
    on: !boarded && lot.lit > 0,
    seed: Math.floor(lot.r(501) * 90000) + 17,
    k: level * foot * (0.95 + lot.r(500) * 0.08),
    R: half > 1.2 ? 0.72 : half > 0.7 ? 0.55 : 0.36,
    wc,
    glass: (c) => (boarded ? mix(wc(c), PLYWOOD, 0.22) : wc(c)),
  };
}

const square = (h: number): Pt2[] => rectRing(-h, -h, h, h);

/** Square with clipped corners, same winding as `rectRing`. */
function notched(w: number, c: number): Pt2[] {
  return [
    [w, w - c],
    [w, -w + c],
    [w - c, -w],
    [-w + c, -w],
    [-w, -w + c],
    [-w, w - c],
    [-w + c, w],
    [w - c, w],
  ];
}

/** Plywood sheets over a wall facing (nu, nv) at distance `d` from the lot centre. */
function boardUp(f: Frame, c: Ctx, nu: number, nv: number, d: number, halfW: number, y0: number, h: number): void {
  const n = 4;
  const step = (halfW * 2) / n;
  for (let i = 0; i < n; i++) {
    const t0 = -halfW + i * step + step * 0.1;
    const lift = hash01(c.seed, i, 503) * h * 0.3;
    f.face(f.b.s, nu * d, nv * d, nu, nv, t0, t0 + step * 0.78, y0 + 0.004, y0 + h * 0.65 + lift, c.wc(shade(PLYWOOD, 0.9 + 0.1 * (i % 2))), 0, 0.006);
  }
}

/** Glazed doors under a flat canopy on the street front (wall plane at v). */
function entrance(f: Frame, c: Ctx, v: number, halfW: number, y: number, h: number, canopy: RGB): void {
  if (c.boarded) {
    boardUp(f, c, 0, 1, v, halfW, y, h);
  } else {
    const col = dayGlassTint(rgb('#2f4254'), WARM_LIT, c.on, 0.15);
    f.face(c.on ? f.b.e : f.b.s, 0, v, 0, 1, -halfW, halfW, y + 0.002, y + h - 0.004, col, c.on ? GLOW : 0, 0.004);
    detail(f, () => {
      for (const t of [-halfW, 0, halfW]) f.box(f.b.m, t, y, v + 0.007, 0.006, h - 0.002, 0.004, c.wc(P.steelDark));
    });
  }
  f.rbox(f.b.s, -halfW - 0.012, v - 0.004, halfW + 0.012, v + 0.036, y + h, 0.011, canopy);
}

type Rect = [number, number, number, number];

/** Low side building on lots with spare land (beside the tower, or behind it). */
function annex(lot: Lot, c: Ctx, tu: number, tv: number, wall: RGB, glassCol: RGB): Rect[] {
  const { f, hu, hv } = lot;
  const rects: Rect[] = [];
  if (hu - tu > 0.34) rects.push([tu + 0.12, -tv * 0.85, Math.min(hu - 0.1, tu + 0.52), tv * 0.35]);
  if (hv - tv > 0.34) rects.push([-tu * 0.85, -Math.min(hv - 0.1, tv + 0.5), tu * 0.7, -tv - 0.12]);
  rects.forEach(([u0, v0, u1, v1], i) => {
    const top = emitCurtainRingStack(f, () => rectRing(u0, v0, u1, v1), 0.01, 0.2 + 0.05 * i, 2 + i, wall, glassCol, WARM_LIT, c.on, c.seed + 41 + i, c.wc(MEMBRANE));
    detail(f, () => {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      f.box(f.b.s, um, top, vm, (u1 - u0) * 0.45, 0.03, (v1 - v0) * 0.4, c.wc(P.hvac));
      f.box(f.b.s, um + (u1 - u0) * 0.1, top + 0.03, vm, (u1 - u0) * 0.14, 0.012, (v1 - v0) * 0.2, c.wc(P.steelDark));
    });
  });
  return rects;
}

/** Paved lot with trees, planters, lamps and benches wherever the tower leaves room. */
function plaza(lot: Lot, c: Ctx, tu: number, tv: number, paving: RGB, used: Rect[] = [], conifers = false): void {
  const { f, hu, hv } = lot;
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, c.wc(paving), 0, 0.01);
  const eu = hu - 0.14, ev = hv - 0.14;
  const spots: Pt2[] = [[-eu, -ev], [eu, -ev], [-eu, ev], [eu, ev]];
  if (hu - tu > 0.34) spots.push([-eu, 0], [-eu * 0.55, ev], [eu * 0.55, ev]);
  if (hv - tv > 0.34) spots.push([eu, ev * 0.45], [-eu, -ev * 0.45]);
  spots.forEach(([u, v], i) => {
    if (Math.abs(u) < tu + 0.09 && Math.abs(v) < tv + 0.09) return;
    if (used.some(([u0, v0, u1, v1]) => u > u0 - 0.09 && u < u1 + 0.09 && v > v0 - 0.09 && v < v1 + 0.09)) return;
    detail(f, () => f.box(f.b.s, u, 0.01, v, 0.1, 0.018, 0.1, c.wc(P.limestone[1]), { top: c.wc(P.hedge) }));
    if (!c.boarded) f.tree(u, v, 0.4 + hash01(c.seed, i, 504) * 0.1, hash01(c.seed, i, 505), conifers, 0.028);
  });
  if (hv - tv > 0.2 && !c.boarded) {
    lampPost(f, -tu * 0.8, hv - 0.065, 0.01, 0.09, c.on);
    lampPost(f, tu * 0.8, hv - 0.065, 0.01, 0.09, c.on);
    bench(f, -tu * 0.4, hv - 0.075, true, 0.01);
  }
}

/** Vertical windowed wall from ring point a to ring point b, drawn floor by floor between two floor numbers. */
function curtainFace(
  f: Frame,
  c: Ctx,
  a: Pt2,
  b: Pt2,
  base: number,
  floorH: number,
  from: number,
  to: number,
  frame: RGB,
  glassCol: RGB,
  solid: (floor: number) => boolean,
  seed: number
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const bays = Math.max(2, Math.min(6, Math.round(len / 0.082)));
  const at = (s: number, y: number): V3 => [a[0] + (b[0] - a[0]) * s, y, a[1] + (b[1] - a[1]) * s];
  const seg = (bat: Frame['b']['s'], s0: number, s1: number, y0: number, y1: number, col: RGB, e = 0): void =>
    f.quad(bat, at(s0, y0), at(s1, y0), at(s1, y1), at(s0, y1), col, e);
  const mul = 0.09 / bays;
  for (let fl = from; fl < to; fl++) {
    const y0 = base + fl * floorH, y1 = y0 + floorH, ys = y0 + floorH * 0.3;
    if (solid(fl)) {
      seg(f.b.s, 0, 1, y0, y1, shade(frame, 0.62));
      continue;
    }
    seg(f.b.s, 0, 1, y0, ys, frame);
    const busy = hash01(seed, fl, 506) < 0.65 ? 0.62 : 0.2;
    detail(f, () => {
      for (let i = 0; i <= bays; i++) {
        const s = i / bays;
        seg(f.b.s, Math.max(0, s - mul), Math.min(1, s + mul), ys, y1, frame);
      }
      for (let i = 0; i < bays; i++) {
        const h = hash01(seed + i * 29, fl, 507);
        const lit = c.on && h < busy;
        const col = lit ? mix(glassCol, h < 0.3 ? COOL_LIT : WARM_LIT, 0.14) : shade(glassCol, 0.88 + h * 0.2);
        seg(f.b.g, i / bays + mul, (i + 1) / bays - mul, ys, y1, col, lit ? 0.16 + hash01(seed, i + fl, 508) * 0.04 : 0);
      }
    });
    farOnly(f, () => {
      const lit = c.on && busy > 0.5;
      seg(f.b.g, 0, 1, ys, y1, mix(glassCol, frame, 0.2), lit ? 0.17 : 0);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 30 St Mary Axe: round tapering glass, six dark spirals, pale diagrid                         */
/* ------------------------------------------------------------------------------------------ */
function buildSpiralGlass(lot: Lot): void {
  const { f } = lot;
  const c = context(lot);
  const R = c.R * 0.92;
  const H = 1.7 * c.k;
  const lobby = 0.12;
  const N = 18, ROWS = 18, TOP_T = 0.93;
  const step = (Math.PI * 2) / N;
  const light = c.glass(rgb('#8dbac9'));
  const dark = c.glass(rgb('#33597a'));
  const floorCol = c.wc(rgb('#b9c6cd'));
  const grid = c.wc(rgb('#e9eef1'));

  plaza(lot, c, R, R, P.paving, annex(lot, c, R, R, c.wc(rgb('#d9dcd8')), light));

  // bulge a third of the way up, then a bullet-shaped taper
  const radius = (t: number): number => {
    if (t < 0.34) return R * (0.85 + 0.15 * Math.sin((t / 0.34) * (Math.PI / 2)));
    const q = Math.min(1, (t - 0.34) / 0.66);
    return R * Math.pow(Math.max(0, 1 - Math.pow(q, 2.3)), 0.62);
  };
  const yAt = (t: number): number => lobby + (H - lobby) * t;
  // node (row, column): each row is turned half a column, so columns climb as spirals
  const node = (row: number, col: number, out = 0): V3 => {
    const t = (row / ROWS) * TOP_T;
    const a = row * step * 0.5 - col * step;
    const r = radius(t) + out;
    return [Math.cos(a) * r, yAt(t), Math.sin(a) * r];
  };
  const lerp = (a: V3, b: V3, s: number): V3 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];

  detail(f, () => {
    for (let i = 0; i < ROWS; i++) {
      const busy = hash01(c.seed, i, 509) < 0.7 ? 0.55 : 0.2;
      for (let j = 0; j < N; j++) {
        const b0 = node(i, j), b1 = node(i, j + 1), t0 = node(i + 1, j), t1 = node(i + 1, j + 1);
        const m0 = lerp(b0, t0, 0.17), m1 = lerp(b1, t1, 0.17);
        const spiral = j % 3 === 0;
        f.quad(f.b.s, b0, b1, m1, m0, spiral ? shade(dark, 0.9) : floorCol);
        const h = hash01(c.seed + j * 31, i, 510);
        const lit = c.on && (h < busy || (i === 2 && j % 5 === 0));
        const base = spiral ? dark : shade(light, 0.93 + h * 0.12);
        f.quad(f.b.g, m0, m1, t1, t0, lit ? mix(base, COOL_LIT, 0.12) : base, lit ? 0.158 + h * 0.036 : 0);
      }
    }
  });
  farOnly(f, () => {
    for (let i = 0; i < ROWS; i += 2) {
      for (let j = 0; j < N; j++) {
        const h = hash01(c.seed + j * 31, i, 510);
        const base = j % 3 === 0 ? dark : mix(light, floorCol, 0.2);
        f.quad(f.b.g, node(i, j), node(i, j + 1), node(i + 2, j + 1), node(i + 2, j), base, c.on && h < 0.4 ? 0.17 : 0);
      }
    }
  });

  // diagrid: two opposite families of helices make the diamonds
  detail(f, () => {
    for (let j = 0; j < N; j += 3) {
      for (let i = 0; i < ROWS; i += 2) {
        floodlight(f, c.on, 0.05, (bat) => {
          emitStrut(f, bat, node(i, j, 0.01), node(i + 2, j, 0.01), 0.0045, grid);
          emitStrut(f, bat, node(i, j + i, 0.013), node(i + 2, j + i + 2, 0.013), 0.0045, grid);
        });
      }
    }
  });

  // domed glass cap with the round lens at the very top
  const cap = c.glass(rgb('#52809c'));
  const ringAt = (t: number, grow = 1): Pt2[] => regularRing(N, radius(t) * grow, radius(t) * grow, ROWS * step * 0.5);
  emitLoft(f, f.b.g, ringAt(TOP_T), ringAt(0.975), yAt(TOP_T), yAt(0.975), cap, undefined, c.on ? 0.09 : 0, false);
  const lens = ringAt(0.975);
  for (let j = 0; j < N; j++) {
    const a = lens[j], b = lens[(j + 1) % N];
    f.tri(f.b.g, [0, yAt(1), 0], [a[0], yAt(0.975), a[1]], [b[0], yAt(0.975), b[1]], shade(dark, j % 2 ? 1.0 : 1.15), c.on ? BRIGHT_TRIM : 0);
  }
  emitLoft(f, c.on ? f.b.e : f.b.m, ringAt(0.975, 1.08), ringAt(0.975, 1.05), yAt(0.975) - 0.004, yAt(0.975) + 0.008, grid, undefined, c.on ? BRIGHT_TRIM : 0, false);
  detail(f, () => f.cyl(f.b.m, 0, yAt(1), 0, 0.006, 0.04, grid, 5, 0.001));

  // recessed lobby behind slanted white legs
  const inner = radius(0) * 0.84;
  const lobbyCol = c.glass(rgb('#35506a'));
  emitLoft(f, c.on ? f.b.e : f.b.s, regularRing(N, inner, inner), regularRing(N, inner, inner), 0.01, lobby, dayGlassTint(lobbyCol, WARM_LIT, c.on), c.wc(MEMBRANE), c.on ? GLOW : 0);
  const foot = radius(0) * 1.02;
  for (let j = 0; j < 9; j++) {
    const a = (j / 9) * Math.PI * 2 + Math.PI / 2 + Math.PI / 9;
    for (const s of [-1, 1]) {
      const top = a + s * (Math.PI / 9) * 0.92;
      emitStrut(f, f.b.s, [Math.cos(a) * foot, 0.01, Math.sin(a) * foot], [Math.cos(top) * radius(0), lobby + 0.004, Math.sin(top) * radius(0)], 0.008, grid);
    }
  }
  entrance(f, c, inner * 0.985 + 0.012, inner * 0.28, 0.01, 0.075, grid);
  if (c.boarded) boardUp(f, c, 1, 0, foot, inner * 0.6, 0.01, 0.1);
}

/* ------------------------------------------------------------------------------------------ */
/* Transamerica Pyramid: white tapering shaft, two wings, aluminium spire                       */
/* ------------------------------------------------------------------------------------------ */
function buildWhitePyramid(lot: Lot): void {
  const { f } = lot;
  const c = context(lot);
  const B = c.R * 1.04;
  const H = 1.98 * c.k;
  const base = 0.13;
  const bodyH = (H - base) * 0.76;
  const topW = B * 0.3;
  const white = c.wc(rgb('#ece8dc'));
  const alu = c.wc(rgb('#c4ccd3'));
  const glassCol = c.glass(rgb('#4d6478'));
  const halfAt = (y: number): number => B + (topW - B) * Math.min(1, Math.max(0, (y - base) / bodyH));

  plaza(lot, c, B, B, P.concrete[2], annex(lot, c, B, B, white, glassCol), true);

  // ground floor: recessed lobby ringed by the tall zig-zag legs
  const inner = B * 0.8;
  emitLoft(f, c.on ? f.b.e : f.b.s, square(inner), square(inner), 0.01, base - 0.012, dayGlassTint(glassCol, WARM_LIT, c.on), c.wc(MEMBRANE), c.on ? GLOW : 0);
  const bays = 4;
  for (let side = 0; side < 4; side++) {
    const ring = square(B - 0.004);
    const a = ring[side], b = ring[(side + 1) % 4];
    const at = (s: number, y: number): V3 => [a[0] + (b[0] - a[0]) * s, y, a[1] + (b[1] - a[1]) * s];
    for (let i = 0; i < bays; i++) {
      const mid = (i + 0.5) / bays;
      floodlight(f, c.on, 0.07, (bat) => {
        emitStrut(f, bat, at(mid, 0.01), at(i / bays + 0.01, base - 0.01), 0.009, white);
        emitStrut(f, bat, at(mid, 0.01), at((i + 1) / bays - 0.01, base - 0.01), 0.009, white);
      });
    }
  }
  f.rbox(f.b.s, -B - 0.006, -B - 0.006, B + 0.006, B + 0.006, base - 0.014, 0.013, white);
  entrance(f, c, inner, B * 0.24, 0.01, 0.075, white);
  if (c.boarded) boardUp(f, c, 1, 0, B, B * 0.8, 0.01, 0.1);

  const roofTop = emitCurtainRingStack(f, (t) => square(B + (topW - B) * t), base, bodyH, Math.round(bodyH / 0.096), white, glassCol, WARM_LIT, c.on, c.seed, white);

  // corner ribs trace the pyramid (same slope as the faces); they stay softly lit at night
  const ribTop = B + ((topW - B) * (roofTop - base)) / bodyH + 0.002;
  for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    emitStrut(f, c.on ? f.b.e : f.b.s, [su * (B + 0.002), base, sv * (B + 0.002)], [su * ribTop, roofTop, sv * ribTop], 0.0065, white, c.on ? BRIGHT_TRIM : 0);
  }

  // the two windowless wings (lift shaft and stair) that break out of opposite faces
  const y0 = base + bodyH * 0.58;
  const y1 = roofTop + 0.05;
  const w0 = halfAt(y0) + 0.004;
  const wi = topW - 0.028;
  const d = topW * 0.62;
  for (const s of [1, -1]) {
    const q = (u: number, y: number, v: number): V3 => [s * u, y, v];
    const wing = shade(white, s > 0 ? 0.97 : 0.93);
    floodlight(f, c.on, 0.055, (bat) => {
      f.face(bat, s * w0, 0, s, 0, -d, d, y0, y1, wing);
      // side triangles; mirroring u flips the winding
      const side = (v: number, forward: boolean): void => {
        const p0 = q(w0, y0, v), p1 = q(w0, y1, v), p2 = q(wi, y1, v);
        if (forward === s > 0) f.tri(bat, p0, p1, p2, wing);
        else f.tri(bat, p0, p2, p1, wing);
      };
      side(d, true);
      side(-d, false);
    });
    f.flat(f.b.s, Math.min(s * wi, s * w0), -d, Math.max(s * wi, s * w0), d, y1, white);
    f.face(f.b.s, s * wi, 0, -s, 0, -d, d, roofTop, y1, wing);
    detail(f, () => {
      for (let y = y0 + 0.11; y < y1 - 0.03; y += 0.075) {
        f.face(f.b.s, s * w0, 0, s, 0, -d * 0.22, d * 0.22, y, y + 0.03, glassCol, 0, 0.002);
      }
    });
  }

  // aluminium-clad spire with louvre lines and the light at the tip
  const sw = topW * 0.86;
  const tip = H;
  floodlight(f, c.on, 0.095, (bat) => emitLoft(f, bat, square(sw), square(0.007), roofTop, tip, alu), f.b.m);
  detail(f, () => {
    for (const t of [0.2, 0.4, 0.6]) {
      const y = roofTop + (tip - roofTop) * t;
      const at = (h: number): Pt2[] => square(sw + ((0.007 - sw) * (h - roofTop)) / (tip - roofTop) + 0.004);
      emitLoft(f, f.b.m, at(y), at(y + 0.009), y, y + 0.009, c.wc(P.steelDark), undefined, 0, false);
    }
  });
  const lantern = roofTop + (tip - roofTop) * 0.8;
  const lw = sw + (0.007 - sw) * 0.8 + 0.006;
  f.rbox(c.on ? f.b.e : f.b.m, -lw, -lw, lw, lw, lantern, 0.022, c.on ? rgb('#fff1c9') : alu, { e: c.on ? GLOW : 0 });
  emitSpireBeacon(f, 0, 0, tip - 0.004, 0.009, 0.022, c.on);
}

/* ------------------------------------------------------------------------------------------ */
/* Bank of China Tower: four triangular shafts ending at different heights, white bracing       */
/* ------------------------------------------------------------------------------------------ */
function buildBracedPrisms(lot: Lot): void {
  const { f } = lot;
  const c = context(lot);
  const S = c.R * 0.98;
  const base = 0.095;
  const rise = Math.min(0.24, S * 0.55);
  const M = (1.88 * c.k - base - rise) / 4;
  const glassCol = c.glass(rgb('#5b8fae'));
  const frame = c.wc(rgb('#8fa3b4'));
  const white = c.wc(rgb('#f1f3f4'));
  const granite = c.wc(rgb('#b7b2a8'));
  const lineBat = c.on ? f.b.e : f.b.s;
  const lineE = c.on ? BRIGHT_TRIM : 0;

  plaza(lot, c, S + 0.04, S + 0.04, P.concrete[2], annex(lot, c, S + 0.03, S + 0.03, granite, glassCol));

  // granite base with the water cascades at its sides
  f.rbox(f.b.s, -S - 0.025, -S - 0.025, S + 0.025, S + 0.025, 0.01, base - 0.01, shade(granite, 0.92), { top: granite });
  entrance(f, c, S + 0.025, S * 0.22, 0.01, 0.065, white);
  if (c.boarded) boardUp(f, c, 1, 0, S + 0.025, S * 0.8, 0.01, 0.075);
  detail(f, () => {
    if (lot.hu - S < 0.09) return;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        f.rbox(f.b.s, Math.min(s * (S + 0.035), s * (S + 0.075)), -S + i * S * 0.62, Math.max(s * (S + 0.035), s * (S + 0.075)), -S + (i + 0.85) * S * 0.62, 0.01, 0.026 - i * 0.007, granite, { top: c.wc(P.water) });
      }
    }
  });

  // quadrants: outward normal (n), tangent (t), height in bracing modules
  const quads: { n: Pt2; t: Pt2; mods: number }[] = [
    { n: [0, 1], t: [1, 0], mods: 1 }, // street side, lowest
    { n: [1, 0], t: [0, -1], mods: 2 },
    { n: [-1, 0], t: [0, 1], mods: 3 },
    { n: [0, -1], t: [-1, 0], mods: 4 }, // back, tallest
  ];
  const modsAt = (u: number, v: number): number => quads.find((q) => q.n[0] === Math.sign(u) && q.n[1] === Math.sign(v))!.mods;
  const eave: number[] = [];

  quads.forEach((q, idx) => {
    const p1: Pt2 = [(q.n[0] + q.t[0]) * S, (q.n[1] + q.t[1]) * S];
    const p2: Pt2 = [(q.n[0] - q.t[0]) * S, (q.n[1] - q.t[1]) * S];
    const o: Pt2 = [0, 0];
    const h = M * q.mods - 0.02;
    const top = emitCurtainRingStack(f, () => [p1, o, p2], base, h, Math.round(h / 0.1), frame, glassCol, COOL_LIT, c.on, c.seed + idx * 13, frame);
    eave[q.mods] = top;

    // sloped glass roof rising to the middle
    const a: V3 = [p1[0], top, p1[1]], b: V3 = [p2[0], top, p2[1]], mid: V3 = [0, top, 0], peak: V3 = [0, top + rise, 0];
    const roofGlass = c.glass(rgb('#7fb0c9'));
    f.tri(f.b.g, peak, b, a, roofGlass, c.on ? 0.04 : 0);
    f.tri(f.b.g, a, mid, peak, shade(glassCol, 0.9));
    f.tri(f.b.g, mid, b, peak, shade(glassCol, 0.84));

    // white outline of the roof triangle
    const off = (p: Pt2, y: number): V3 => [p[0] + q.n[0] * 0.0015, y, p[1] + q.n[1] * 0.0015];
    emitStrut(f, lineBat, off(p2, top + 0.004), off(p1, top + 0.004), 0.0055, white, lineE);
    emitStrut(f, lineBat, [p1[0], top + 0.005, p1[1]], [0, top + rise + 0.005, 0], 0.0055, white, lineE);
    emitStrut(f, lineBat, [p2[0], top + 0.005, p2[1]], [0, top + rise + 0.005, 0], 0.0055, white, lineE);

    // outer face: one big X per module, stacking into diamonds
    for (let m = 0; m < q.mods; m++) {
      const ya = base + m * M;
      const yb = Math.min(top, ya + M);
      const at = (p: Pt2, y: number, out: number): V3 => [p[0] + q.n[0] * out, y, p[1] + q.n[1] * out];
      emitStrut(f, lineBat, at(p1, ya, 0.0045), at(p2, yb, 0.0045), 0.0055, white, lineE);
      emitStrut(f, lineBat, at(p2, ya, 0.007), at(p1, yb, 0.007), 0.0055, white, lineE);
    }

    // inner diagonal faces that stand above a shorter neighbour get braced too
    for (const corner of [p1, p2]) {
      const other: Pt2 = corner === p1 ? q.t : [-q.t[0], -q.t[1]];
      const nm = modsAt(other[0], other[1]);
      if (nm >= q.mods) continue;
      const nu = (other[0] - q.n[0]) * Math.SQRT1_2, nv = (other[1] - q.n[1]) * Math.SQRT1_2;
      for (let m = nm; m < q.mods; m++) {
        const ya = base + m * M;
        const yb = Math.min(top, ya + M);
        const at = (p: Pt2, y: number, out: number): V3 => [p[0] + nu * out, y, p[1] + nv * out];
        emitStrut(f, lineBat, at(corner, ya, 0.0085), at(o, yb, 0.0085), 0.0048, white, lineE);
        emitStrut(f, lineBat, at(o, ya, 0.011), at(corner, yb, 0.011), 0.0048, white, lineE);
      }
    }
  });

  // corner columns
  for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const mods = Math.max(modsAt(su, 0), modsAt(0, sv));
    emitStrut(f, lineBat, [su * (S + 0.008), base, sv * (S + 0.008)], [su * (S + 0.008), eave[mods] + 0.006, sv * (S + 0.008)], 0.0065, white, lineE);
  }
  emitStrut(f, lineBat, [0, eave[3], 0], [0, eave[4] + rise, 0], 0.006, white, lineE);

  // twin masts on the tallest shaft
  const mv = -S * 0.2;
  const roofAt = eave[4] + rise * (1 - 0.2);
  for (const s of [-1, 1]) {
    const mu = s * S * 0.12;
    f.cyl(f.b.m, mu, roofAt - 0.04, mv, 0.011, 0.16, white, 6, 0.007);
    f.cyl(f.b.m, mu, roofAt + 0.12, mv, 0.0065, 0.2, white, 5, 0.003);
    emitSpireBeacon(f, mu, mv, roofAt + 0.32, 0.007, 0.018, c.on);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Lloyd's Building: services on the outside, steel towers, glass vault, blue cranes            */
/* ------------------------------------------------------------------------------------------ */
function buildInsideOut(lot: Lot): void {
  const { f } = lot;
  const c = context(lot);
  const R = c.R * 1.04;
  const H = Math.max(1.02, 1.18 * c.k);
  const steel = c.wc(rgb('#c6ccd2'));
  const duct = c.wc(rgb('#e0e4e7'));
  const concrete = c.wc(rgb('#b3aca0'));
  const blue = c.wc(rgb('#2d74d6'));
  const glassCol = c.glass(rgb('#547b82'));
  const roofCol = c.wc(MEMBRANE);
  const cu = R * 0.68, back = -R * 0.7, split = R * 0.14, front = R * 0.68;

  plaza(lot, c, R, R, P.concrete[1], annex(lot, c, R, R, concrete, glassCol));

  // the atrium block, stepping down towards the street
  const hiTop = emitCurtainRingStack(f, () => rectRing(-cu, back, cu, split), 0.01, H, Math.round(H / 0.098), steel, glassCol, WARM_LIT, c.on, c.seed, roofCol);
  const loTop = emitCurtainRingStack(f, () => rectRing(-cu, split, cu, front), 0.01, H * 0.72, Math.round((H * 0.72) / 0.098), steel, glassCol, WARM_LIT, c.on, c.seed + 7, roofCol);

  // barrel-vaulted glass roof with white ribs
  const vw = cu * 0.6;
  const vb = back + 0.035, vf = split - 0.02;
  const spring = hiTop + 0.03;
  const rise = vw * 0.8;
  f.rbox(f.b.s, -vw - 0.012, vb - 0.012, vw + 0.012, vf + 0.012, hiTop, 0.029, steel);
  const vaultGlass = c.glass(rgb('#8cc3d2'));
  f.barrelV(f.b.g, -vw, vw, vb, vf, spring, rise, vaultGlass, 8, c.on ? GLOW : 0, shade(vaultGlass, 0.85));
  for (let r = 0; r < 4; r++) {
    const v = vb + 0.004 + ((vf - vb - 0.008) * r) / 3;
    const pt = (i: number): V3 => {
      const a = (i / 8) * Math.PI;
      return [Math.cos(a) * vw * 1.06, spring + Math.sin(a) * rise * 1.06, v];
    };
    for (let i = 0; i < 8; i++) emitStrut(f, f.b.s, pt(i), pt(i + 1), 0.0055, duct);
  }

  // roof plant and the front terrace rail
  detail(f, () => {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        f.box(f.b.s, s * (cu * 0.82), hiTop, back + 0.07 + i * R * 0.22, cu * 0.2, 0.026 + 0.008 * i, R * 0.14, c.wc(P.hvac));
      }
    }
    f.rbox(f.b.m, -cu + 0.01, front - 0.02, cu - 0.01, front - 0.01, loTop, 0.025, duct);
    for (let i = -2; i <= 2; i++) f.cyl(f.b.s, i * cu * 0.3, loTop, (split + front) / 2, 0.022, 0.035, c.wc(P.steel), 6);
  });

  // exposed ducts snaking up the faces
  for (const u of [-cu * 0.62, cu * 0.3, cu * 0.52]) {
    f.cyl(f.b.m, u, 0.01, front + 0.019, 0.016, loTop + 0.02, duct, 7);
    f.hcylV(f.b.m, front - 0.08, front + 0.035, u, loTop + 0.044, 0.016, duct, 7);
  }
  for (const s of [-1, 1]) {
    f.cyl(f.b.m, s * (cu + 0.019), 0.01, -R * 0.12, 0.017, hiTop - 0.04, duct, 7);
    detail(f, () => {
      for (const t of [0.3, 0.55, 0.8]) f.hcylV(f.b.m, back + 0.09, front - 0.06, s * (cu + 0.014), 0.01 + H * 0.72 * t, 0.012, shade(duct, 0.85), 6);
    });
  }
  detail(f, () => {
    // bare concrete columns standing proud of the glass
    for (const [u, v, h] of [[-cu, front, loTop], [0, front, loTop], [cu, front, loTop], [-cu * 0.5, back, hiTop], [cu * 0.76, back, hiTop]]) {
      f.cyl(f.b.s, u, 0.01, v, 0.016, h + 0.022, concrete, 6);
    }
  });

  // six service towers: lifts, stairs and washroom pods, each topped by a plant room
  const tw = R * 0.165;
  const towers: { u: number; v: number; nu: number; nv: number; h: number; pods: boolean; crane: boolean }[] = [
    { u: -R * 0.84, v: R * 0.42, nu: -1, nv: 0, h: 0.96, pods: true, crane: true },
    { u: R * 0.84, v: R * 0.3, nu: 1, nv: 0, h: 1.08, pods: false, crane: true },
    { u: -R * 0.84, v: -R * 0.5, nu: -1, nv: 0, h: 1.12, pods: false, crane: true },
    { u: R * 0.84, v: -R * 0.55, nu: 1, nv: 0, h: 0.98, pods: true, crane: false },
    { u: R * 0.2, v: -R * 0.85, nu: 0, nv: -1, h: 1.1, pods: true, crane: true },
    { u: -R * 0.28, v: R * 0.83, nu: 0, nv: 1, h: 0.82, pods: true, crane: false },
  ];
  towers.forEach((t, idx) => {
    const top = 0.01 + H * t.h;
    f.rbox(f.b.m, t.u - tw, t.v - tw, t.u + tw, t.v + tw, 0.01, top - 0.01, steel);
    const pw = tw * 1.22;
    f.rbox(f.b.s, t.u - pw, t.v - pw, t.u + pw, t.v + pw, top, 0.085, shade(steel, 0.86), { top: roofCol });
    if (c.on) f.rbox(f.b.e, t.u - pw - 0.003, t.v - pw - 0.003, t.u + pw + 0.003, t.v + pw + 0.003, top + 0.03, 0.012, rgb('#4f9dff'), { e: 0.21 });
    detail(f, () => {
      for (let y = 0.06; y < 0.075; y += 0.01) f.rbox(f.b.s, t.u - pw - 0.002, t.v - pw - 0.002, t.u + pw + 0.002, t.v + pw + 0.002, top + y, 0.005, roofCol);
      for (let y = 0.12; y < top - 0.1; y += 0.112) {
        if (t.pods) {
          // stacked steel pods with porthole windows
          const du = t.nu !== 0 ? 0.04 : tw * 1.55, dv = t.nv !== 0 ? 0.04 : tw * 1.55;
          const pu = t.u + t.nu * (tw + 0.004), pv = t.v + t.nv * (tw + 0.004);
          f.box(f.b.m, pu, y, pv, du, 0.07, dv, duct);
          const lit = c.on && hash01(c.seed + idx, Math.round(y * 100), 511) < 0.55;
          f.face(lit ? f.b.e : f.b.s, t.u + t.nu * (tw + 0.024), t.v + t.nv * (tw + 0.024), t.nu, t.nv, -0.016, 0.016, y + 0.022, y + 0.05, lit ? mix(glassCol, WARM_LIT, 0.2) : glassCol, lit ? GLOW : 0, 0.003);
        } else {
          // stair landings: slim bright bands round the shaft
          f.rbox(f.b.s, t.u - tw - 0.004, t.v - tw - 0.004, t.u + tw + 0.004, t.v + tw + 0.004, y, 0.012, duct);
        }
      }
    });
    if (t.crane) {
      // blue maintenance crane, jib swung back over the building
      const deck = top + 0.085;
      const du = -Math.sign(t.u) * (t.nu !== 0 ? 1 : 0.25), dv = t.nu !== 0 ? 0.35 : -Math.sign(t.v);
      const len = Math.hypot(du, dv);
      const ju = du / len, jv = dv / len;
      const arm = 0.1 + idx * 0.008;
      const y = deck + arm;
      f.box(f.b.s, t.u, deck, t.v, 0.03, 0.03, 0.03, blue);
      emitStrut(f, f.b.s, [t.u, deck + 0.02, t.v], [t.u, y + 0.03, t.v], 0.009, blue);
      emitStrut(f, f.b.s, [t.u - ju * 0.05, y, t.v - jv * 0.05], [t.u + ju * R * 0.55, y + 0.004, t.v + jv * R * 0.55], 0.008, blue);
      emitStrut(f, f.b.s, [t.u, y + 0.036, t.v], [t.u + ju * R * 0.5, y + 0.008, t.v + jv * R * 0.5], 0.003, blue);
      f.box(f.b.s, t.u - ju * 0.045, y - 0.028, t.v - jv * 0.045, 0.028, 0.022, 0.028, c.wc(P.steelDark));
      detail(f, () => emitStrut(f, f.b.m, [t.u + ju * R * 0.5, y, t.v + jv * R * 0.5], [t.u + ju * R * 0.5, y - 0.05, t.v + jv * R * 0.5], 0.0025, c.wc(P.steelDark)));
    }
  });

  // glass lift running up the outside of one tower
  const lift = towers[1];
  const lu = lift.u + tw + 0.014;
  f.rbox(f.b.g, lu - 0.013, lift.v - tw * 0.6, lu + 0.013, lift.v + tw * 0.6, 0.01, H * 0.98, glassCol);
  for (const t of [0.24 + lot.r(512) * 0.2, 0.62 + lot.r(513) * 0.25]) {
    f.rbox(c.on ? f.b.e : f.b.s, lu - 0.017, lift.v - tw * 0.72, lu + 0.017, lift.v + tw * 0.72, 0.01 + H * 0.9 * t, 0.045, c.on ? rgb('#ffe9b0') : duct, { e: c.on ? GLOW : 0 });
  }

  entrance(f, c, front, cu * 0.3, 0.01, 0.08, blue);
  if (c.boarded) boardUp(f, c, 0, 1, front, cu * 0.9, 0.1, 0.1);
}

/* ------------------------------------------------------------------------------------------ */
/* Taipei 101: tapered base, eight flaring segments, coins and a spire                          */
/* ------------------------------------------------------------------------------------------ */
/** Raised old-coin medallion (round with a square hole) on a wall facing (nu, nv). */
function coin(f: Frame, c: Ctx, nu: number, nv: number, dist: number, y: number, r: number): void {
  const gold = c.wc(P.gold);
  const tu = nv, tv = -nu;
  const at = (i: number, d: number): V3 => {
    const a = (i / 10) * Math.PI * 2;
    return [nu * d + tu * Math.cos(a) * r, y + Math.sin(a) * r, nv * d + tv * Math.cos(a) * r];
  };
  const bat = c.on ? f.b.e : f.b.m;
  const e = c.on ? BRIGHT_TRIM : 0;
  for (let i = 0; i < 10; i++) {
    f.tri(bat, [nu * dist, y, nv * dist], at(i, dist), at(i + 1, dist), gold, e);
    f.quad(bat, at(i, dist - 0.04), at(i + 1, dist - 0.04), at(i + 1, dist), at(i, dist), shade(gold, 0.75), e);
  }
  f.face(f.b.s, nu * dist, nv * dist, nu, nv, -r * 0.3, r * 0.3, y - r * 0.3, y + r * 0.3, c.wc(rgb('#4a3b18')), 0, 0.003);
}

function buildStackedPagoda(lot: Lot): void {
  const { f, hu, hv } = lot;
  const c = context(lot);
  const B = c.R * 0.8; // slender, like the original
  const k = c.k;
  const jade = c.glass(rgb('#459c89'));
  const frame = c.wc(rgb('#9fc4b8'));
  const silver = c.wc(rgb('#dbe6e2'));
  const roofCol = c.wc(rgb('#4d625d'));
  const ledgeTop = c.wc(rgb('#8fb3a8'));
  const chamfer = (w: number): number => Math.min(0.033, w * 0.12);
  const ringW = (w: number): Pt2[] => notched(w, chamfer(w));

  plaza(lot, c, B, B, P.paving, annex(lot, c, B, B, silver, jade));

  // tapering base
  const baseH = 0.4 * k;
  const baseTopW = B * 0.76;
  const baseTop = emitCurtainRingStack(f, (t) => ringW(B + (baseTopW - B) * t), 0.01, baseH, Math.round(baseH / 0.098), frame, jade, COOL_LIT, c.on, c.seed, roofCol);
  const wBase = (y: number): number => B + (baseTopW - B) * Math.min(1, (y - 0.01) / baseH);
  const coinR = B * 0.15;
  const coinY = baseTop - coinR * 1.25;
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) coin(f, c, nu, nv, wBase(coinY - coinR) + 0.004, coinY, coinR);

  // eight bamboo-like segments, each leaning outwards under a bright ledge
  const pitch = 0.148 * k;
  // a measured lean: much more and the faces turn edge-on to the isometric camera
  const lo = B * 0.74, hi = B * 0.86;
  let y = baseTop;
  for (let i = 0; i < 8; i++) {
    const top = emitCurtainRingStack(f, (t) => ringW(lo + (hi - lo) * t), y, pitch - 0.025, 2, frame, jade, COOL_LIT, c.on, c.seed + 19 * (i + 1), roofCol);
    emitLoft(f, c.on ? f.b.e : f.b.m, ringW(hi + 0.006), ringW(hi + 0.012), top + 0.001, top + 0.011, silver, undefined, c.on ? BRIGHT_TRIM : 0, false);
    // pale top to the ledge, unlit so only its edge draws the line at night
    const cap = ringW(hi + 0.012);
    for (let j = 0; j < cap.length; j++) {
      const a = cap[j], b = cap[(j + 1) % cap.length];
      f.tri(f.b.s, [0, top + 0.011, 0], [a[0], top + 0.011, a[1]], [b[0], top + 0.011, b[1]], ledgeTop);
    }
    // bright leaning corners draw the flare of every segment
    const cl = lo - chamfer(lo) / 2 + 0.003, ch = hi - chamfer(hi) / 2 + 0.003;
    for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      emitStrut(f, c.on ? f.b.e : f.b.s, [su * cl, y, sv * cl], [su * ch, top, sv * ch], 0.0085, silver, c.on ? TRIM_GLOW : 0);
    }
    const foot = y;
    detail(f, () => {
      for (const [su, sv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        f.box(f.b.m, su * (hi - 0.014), top + 0.011, sv * (hi - 0.014), 0.02, 0.022, 0.02, silver);
      }
      // curled "ruyi" emblem at the foot of each face
      for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const d = lo + 0.008;
        const w = nv !== 0 ? 0.052 : 0.016, dp = nv !== 0 ? 0.016 : 0.052;
        f.box(f.b.m, nu * d, foot + 0.006, nv * d, w, 0.016, dp, silver);
        f.box(f.b.m, nu * (d + 0.003), foot + 0.022, nv * (d + 0.003), w * (nv !== 0 ? 0.4 : 1), 0.012, dp * (nv !== 0 ? 1 : 0.4), silver);
      }
    });
    y = top + 0.011;
  }

  // crown: two shrinking tiers and the stepped spire
  const t1 = emitCurtainRingStack(f, () => ringW(B * 0.5), y, 0.085 * k, 2, frame, jade, COOL_LIT, c.on, c.seed + 211, roofCol);
  emitLoft(f, f.b.m, ringW(B * 0.55), ringW(B * 0.55), t1 + 0.001, t1 + 0.012, silver);
  const t2 = t1 + 0.012 + 0.065 * k;
  emitLoft(f, c.on ? f.b.e : f.b.g, ringW(B * 0.28), ringW(B * 0.34), t1 + 0.012, t2, dayGlassTint(jade, COOL_LIT, c.on), roofCol, c.on ? BRIGHT_TRIM : 0);
  const spire = 0.36 * k;
  floodlight(f, c.on, 0.1, (bat) => {
    f.cyl(bat, 0, t2, 0, B * 0.17, spire * 0.28, silver, 8, B * 0.11, silver);
    f.cyl(bat, 0, t2 + spire * 0.28, 0, 0.024, spire * 0.4, silver, 6, 0.016);
    f.cyl(bat, 0, t2 + spire * 0.68, 0, 0.012, spire * 0.38, silver, 5, 0.004);
    for (const t of [0.36, 0.48, 0.6]) f.cyl(bat, 0, t2 + spire * t, 0, 0.038 - t * 0.02, 0.012, shade(silver, 0.8), 8);
  }, f.b.m);
  emitSpireBeacon(f, 0, 0, t2 + spire * 1.06, 0.007, 0.022, c.on);

  entrance(f, c, B + 0.006, B * 0.3, 0.01, 0.08, c.wc(P.gold));
  if (c.boarded) boardUp(f, c, 1, 0, B, B * 0.75, 0.01, 0.12);
  detail(f, () => {
    // pair of stone guardians by the door
    if (hv - B < 0.08 || hu < B * 0.75) return;
    for (const s of [-1, 1]) f.box(f.b.s, s * B * 0.55, 0.01, B + 0.04, 0.035, 0.045, 0.035, c.wc(P.limestone[1]));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Willis (Sears) Tower: nine bundled square tubes stopping at four heights, twin antennas      */
/* ------------------------------------------------------------------------------------------ */
function buildBundledTubes(lot: Lot): void {
  const { f } = lot;
  const c = context(lot);
  const S = c.R * 1.01;
  const w = (S * 2) / 3;
  const base = 0.01;
  const H = 1.86 * c.k;
  const floors = Math.max(14, Math.round(H / 0.1));
  const floorH = H / floors;
  const metal = c.wc(rgb('#474b52'));
  const glassCol = c.glass(rgb('#7b6a57'));
  const trim = c.wc(rgb('#c3c8ce'));
  const roofCol = c.wc(rgb('#565b62'));

  plaza(lot, c, S, S, P.concrete[3], annex(lot, c, S, S, metal, glassCol));

  // rows are north (back) to south (street), columns west to east: 50 / 66 / 90 / 110 storeys
  const share = [
    [0.45, 0.82, 0.6],
    [1.0, 1.0, 0.82],
    [0.6, 0.82, 0.45],
  ];
  const tops = share.map((row) => row.map((s) => Math.round(floors * s)));
  const high = (i: number, j: number): number => (i < 0 || i > 2 || j < 0 || j > 2 ? 0 : tops[j][i]);
  const louvre = new Set([Math.round(floors * 0.28), tops[0][0] - 1, tops[0][2] - 1, tops[0][1] - 1, floors - 1, floors - 2]);

  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const u0 = -S + i * w, v0 = -S + j * w, u1 = u0 + w, v1 = v0 + w;
      const ring = rectRing(u0, v0, u1, v1);
      const next: [number, number][] = [[i + 1, j], [i, j - 1], [i - 1, j], [i, j + 1]];
      const own = tops[j][i];
      next.forEach(([ni, nj], side) => {
        const from = high(ni, nj);
        if (from >= own) return;
        curtainFace(f, c, ring[side], ring[(side + 1) % 4], base, floorH, from, own, side % 2 ? shade(metal, 0.92) : metal, glassCol, (fl) => louvre.has(fl), c.seed + i * 101 + j * 37 + side * 11);
      });
      const y = base + own * floorH;
      f.flat(f.b.s, u0, v0, u1, v1, y, roofCol);
      // bright rim so every setback reads, by night too; the highest two glow strongest
      const bat = c.on ? f.b.e : f.b.s;
      const e = c.on ? (own === floors ? BRIGHT_TRIM : 0.055) : 0;
      const a = 0.004, t = 0.014;
      f.rbox(bat, u0 + a, v0 + a, u1 - a, v0 + a + t, y, 0.016, trim, { e });
      f.rbox(bat, u0 + a, v1 - a - t, u1 - a, v1 - a, y, 0.016, trim, { e });
      f.rbox(bat, u0 + a, v0 + a + t, u0 + a + t, v1 - a - t, y, 0.016, trim, { e });
      f.rbox(bat, u1 - a - t, v0 + a + t, u1 - a, v1 - a - t, y, 0.016, trim, { e });
      if (own < floors) {
        detail(f, () => {
          const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
          f.box(f.b.s, um - w * 0.12, y, vm - w * 0.1, w * 0.34, 0.03, w * 0.28, c.wc(P.hvac));
          f.cyl(f.b.s, um + w * 0.2, y, vm + w * 0.16, w * 0.1, 0.022, c.wc(P.steel), 7);
        });
      }
    }
  }

  // penthouses and the twin antennas on the two tallest tubes
  const roof = base + floors * floorH;
  for (const [au, extra] of [[-w, 0.04], [0, 0.0]]) {
    f.box(f.b.s, au, roof, 0, w * 0.55, 0.05, w * 0.55, metal, { top: roofCol });
    const y = roof + 0.05;
    floodlight(f, c.on, 0.095, (bat) => {
      f.cyl(bat, au, y, 0, 0.02, 0.1, c.wc(P.white), 6, 0.016);
      f.cyl(bat, au, y + 0.1, 0, 0.012, 0.11 + extra, c.wc(P.white), 6, 0.009);
      f.cyl(bat, au, y + 0.21 + extra, 0, 0.006, 0.1 + extra, c.wc(P.white), 5, 0.003);
    }, f.b.m);
    detail(f, () => {
      for (const t of [0.05, 0.1, 0.21 + extra]) f.cyl(f.b.m, au, y + t, 0, 0.024 - t * 0.03, 0.008, c.wc(P.red), 7);
    });
    emitSpireBeacon(f, au, 0, y + 0.31 + extra * 2, 0.007, 0.02, c.on);
  }

  // glass "ledge" boxes hanging off the west side near the top
  detail(f, () => {
    const y = base + (floors - 3) * floorH;
    for (const v of [-w * 0.22, w * 0.22]) {
      f.box(f.b.g, -S - 0.018, y, v, 0.032, 0.036, w * 0.26, c.glass(rgb('#a9d4e0')));
      f.box(f.b.m, -S - 0.018, y + 0.036, v, 0.036, 0.006, w * 0.28, trim);
    }
  });

  // glass entrance pavilion on the street
  const lobby = c.glass(rgb('#7fa9bd'));
  f.rbox(c.on ? f.b.e : f.b.g, -w * 0.62, S, w * 0.62, S + 0.055, 0.01, 0.1, dayGlassTint(lobby, WARM_LIT, c.on), { top: trim, e: c.on ? GLOW : 0 });
  entrance(f, c, S + 0.055, w * 0.3, 0.01, 0.07, trim);
  if (c.boarded) boardUp(f, c, 1, 0, S, S * 0.85, 0.01, 0.12);
}

/* ------------------------------------------------------------------------------------------ */
/* New York Stock Exchange: six Corinthian columns, sculpted pediment, window wall              */
/* ------------------------------------------------------------------------------------------ */
function buildColumnedExchange(lot: Lot): void {
  const { f, hu, hv } = lot;
  const c = context(lot);
  const half = Math.min(hu, hv);
  const k = half > 1.2 ? 1.65 : half > 0.7 ? 1.35 : 1;
  const marble = c.wc(rgb('#e8e2d2'));
  const stone = c.wc(rgb('#cfc6b1'));
  const shadow = c.wc(rgb('#a59c88'));
  const glassCol = c.glass(rgb('#435a6e'));
  const roofCol = c.wc(MEMBRANE);

  const W = hu - 0.075;
  const back = -hv + 0.06;
  const face = hv - 0.2; // wall behind the columns
  const porch = face + 0.1;
  const baseH = 0.125 * k;
  const colH = 0.3 * k;
  const entH = 0.062 * k;
  const yBase = 0.01 + baseH;
  const yEnt = yBase + colH;
  const yTop = yEnt + entH;

  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, c.wc(P.concrete[1]), 0, 0.01);

  // rusticated ground floor with its row of doorways, and the front steps
  floodlight(f, c.on, 0.03, (bat) => f.rbox(bat, -W, back, W, porch, 0.01, baseH, stone, { top: marble }));
  const doors = 7;
  const dw = (W * 2) / doors;
  for (let i = 0; i < doors; i++) {
    const u = -W + (i + 0.5) * dw;
    if (c.boarded) {
      f.face(f.b.s, 0, porch, 0, 1, u - dw * 0.28, u + dw * 0.28, 0.014, 0.01 + baseH * 0.68, c.wc(PLYWOOD), 0, 0.005);
    } else {
      const lit = c.on && i > 0 && i < doors - 1;
      f.face(lit ? f.b.e : f.b.s, 0, porch, 0, 1, u - dw * 0.26, u + dw * 0.26, 0.012, 0.01 + baseH * 0.68, lit ? mix(glassCol, WARM_LIT, 0.16) : glassCol, lit ? GLOW : 0, 0.003);
      f.tri(f.b.s, [u - dw * 0.26, 0.01 + baseH * 0.68, porch + 0.003], [u + dw * 0.26, 0.01 + baseH * 0.68, porch + 0.003], [u, 0.01 + baseH * 0.86, porch + 0.003], shadow);
    }
  }
  detail(f, () => {
    for (const t of [0.34, 0.9]) f.face(f.b.s, 0, porch, 0, 1, -W, W, 0.01 + baseH * t, 0.01 + baseH * t + 0.006, shadow, 0, 0.006);
  });
  for (let i = 0; i < 3; i++) f.rbox(f.b.s, -W * 0.55 - (2 - i) * 0.012, porch, W * 0.55 + (2 - i) * 0.012, porch + 0.05 - i * 0.014, 0.01, 0.008 * (i + 1), marble);

  // main hall behind the colonnade, with the tall window wall between the columns
  f.rbox(f.b.s, -W, back, W, face, yBase, colH + 0.003, stone);
  const pw = W * 0.15;
  const span = (W - pw) * 2;
  const bay = span / 5;
  const rows = 4;
  for (let i = 0; i < 5; i++) {
    const u0 = -W + pw + i * bay;
    for (let r = 0; r < rows; r++) {
      const y0 = yBase + 0.02 + (r * (colH - 0.03)) / rows;
      const y1 = y0 + ((colH - 0.03) / rows) * 0.82;
      const h = hash01(c.seed + i, r, 514);
      if (c.boarded) {
        f.face(f.b.s, 0, face, 0, 1, u0 + bay * 0.14, u0 + bay * 0.86, y0, y1, c.wc(h < 0.5 ? PLYWOOD : P.winDay), 0, 0.004);
        continue;
      }
      const lit = c.on && (h < 0.65 || (i === 2 && r === 0));
      f.face(f.b.g, 0, face, 0, 1, u0 + bay * 0.08, u0 + bay * 0.92, y0, y1, lit ? mix(glassCol, WARM_LIT, 0.16) : glassCol, lit ? 0.16 + h * 0.04 : 0, 0.004);
      detail(f, () => f.face(f.b.s, 0, face, 0, 1, u0 + bay * 0.485, u0 + bay * 0.515, y0, y1, marble, 0, 0.007));
    }
  }

  // two square end piers and six Corinthian columns
  for (const s of [-1, 1]) {
    floodlight(f, c.on, 0.05, (bat) => f.rbox(bat, Math.min(s * W, s * (W - pw)), face, Math.max(s * W, s * (W - pw)), porch - 0.012, yBase, colH, marble));
    detail(f, () => f.face(f.b.s, s * (W - pw / 2), porch - 0.012, 0, 1, -pw * 0.22, pw * 0.22, yBase + colH * 0.1, yBase + colH * 0.82, stone, 0, 0.003));
  }
  const r = Math.min(0.026 * k, bay * 0.2);
  const cv = porch - 0.042;
  for (let i = 0; i < 6; i++) {
    // the outer two stand just clear of the end piers
    const inset = r * 1.7;
    const u = -W + pw + inset + (i * (span - inset * 2)) / 5;
    floodlight(f, c.on, 0.08, (bat) => {
      f.box(bat, u, yBase, cv, r * 2.7, 0.016, r * 2.7, stone);
      f.cyl(bat, u, yBase + 0.016, cv, r, colH - 0.062, marble, 9, r * 0.86);
      f.cyl(bat, u, yEnt - 0.046, cv, r * 0.9, 0.032, shade(marble, 0.92), 9, r * 1.45);
      f.box(bat, u, yEnt - 0.014, cv, r * 2.9, 0.014, r * 2.9, marble);
    });
    if (c.on) detail(f, () => f.box(f.b.e, u, yBase + 0.002, porch - 0.012, 0.016, 0.008, 0.012, rgb('#ffe2a6'), { e: 0.21 }));
  }

  // entablature with the lettered frieze
  floodlight(f, c.on, 0.045, (bat) => f.rbox(bat, -W - 0.008, back - 0.008, W + 0.008, porch, yEnt, entH, marble, { top: stone }));
  f.face(f.b.s, 0, porch, 0, 1, -W * 0.8, W * 0.8, yEnt + entH * 0.24, yEnt + entH * 0.72, stone, 0, 0.003);
  detail(f, () => {
    const n = 22;
    for (let i = 0; i < n; i++) {
      if (i === 3 || i === 7 || i === 13) continue; // gaps between the words
      const u = -W * 0.74 + (i * W * 1.48) / n;
      f.face(c.on ? f.b.e : f.b.m, 0, porch, 0, 1, u, u + (W * 1.48) / n - 0.008, yEnt + entH * 0.34, yEnt + entH * 0.62, c.wc(P.gold), c.on ? BRIGHT_TRIM : 0, 0.006);
    }
  });

  // pediment with its sculpted figures
  const ph = Math.min(0.17 * k, W * 0.36);
  const pb = face - 0.04, tym = porch - 0.032;
  const L: V3 = [-W, yTop, porch], Rr: V3 = [W, yTop, porch], A: V3 = [0, yTop + ph, porch];
  f.tri(f.b.s, [-W, yTop, tym], [W, yTop, tym], [0, yTop + ph, tym], shadow);
  const slopeCol = c.wc(rgb('#bdb5a2'));
  f.quad(f.b.s, [W, yTop, porch], [W, yTop, pb], [0, yTop + ph, pb], A, slopeCol);
  f.quad(f.b.s, [-W, yTop, pb], [-W, yTop, porch], A, [0, yTop + ph, pb], shade(slopeCol, 0.9));
  f.tri(f.b.s, [W, yTop, pb], [-W, yTop, pb], [0, yTop + ph, pb], stone);
  floodlight(f, c.on, 0.085, (bat) => {
    emitStrut(f, bat, [L[0] + 0.012, L[1] + 0.006, porch - 0.006], [0, yTop + ph, porch - 0.006], 0.009, marble);
    emitStrut(f, bat, [0, yTop + ph, porch - 0.01], [Rr[0] - 0.012, Rr[1] + 0.006, porch - 0.01], 0.009, marble);
  });
  const figure = c.wc(rgb('#f6f3ea'));
  detail(f, () => floodlight(f, c.on, 0.09, (bat) => {
    // eleven figures, tallest in the middle
    for (let i = -5; i <= 5; i++) {
      const u = (i / 6) * W * 0.82;
      const room = ph * (1 - Math.abs(u) / W);
      const h = room * (i === 0 ? 0.76 : 0.58) * (i % 2 === 0 ? 1 : 0.84);
      f.box(bat, u, yTop + 0.003, tym + 0.012, W * 0.065, h * 0.72, 0.018, figure);
      f.box(bat, u, yTop + 0.003 + h * 0.72, tym + 0.012, W * 0.038, h * 0.26, 0.016, figure);
      if (i === 0) f.box(bat, u, yTop + h * 0.98, tym + 0.012, W * 0.1, 0.008, 0.01, figure);
    }
  }));
  farOnly(f, () => floodlight(f, c.on, 0.09, (bat) => f.tri(bat, [-W * 0.55, yTop + 0.004, tym + 0.004], [W * 0.55, yTop + 0.004, tym + 0.004], [0, yTop + ph * 0.6, tym + 0.004], figure)));

  // attic roof behind the pediment, with balustrade and plant
  const atticV = pb - 0.03;
  f.rbox(f.b.s, -W + 0.03, back + 0.03, W - 0.03, atticV, yTop, 0.055 * k, stone, { top: roofCol });
  const deck = yTop + 0.055 * k;
  detail(f, () => {
    for (let i = 0; i <= 10; i++) f.box(f.b.s, -W + 0.045 + (i * (W * 2 - 0.09)) / 10, deck, atticV - 0.012, 0.014, 0.024, 0.014, marble);
    f.rbox(f.b.s, -W + 0.036, atticV - 0.022, W - 0.036, atticV - 0.002, deck + 0.024, 0.008, marble);
    for (const s of [-1, 1]) f.box(f.b.s, s * W * 0.55, deck, back + 0.1, W * 0.28, 0.035, 0.08, c.wc(P.hvac));
  });
  // the office annex: a tower on roomy lots, a small set-back storey otherwise
  const tall = half > 0.7;
  const au = tall ? W * 0.5 : W * 0.38;
  const av1 = tall ? back + 0.06 + (atticV - back) * 0.45 : back + 0.2;
  const annexH = tall ? 0.55 * k * (0.85 + 0.1 * Math.min(3, lot.level)) : 0.1;
  emitCurtainRingStack(f, () => rectRing(-au, back + 0.045, au, Math.min(av1, atticV - 0.03)), deck, annexH, Math.round(annexH / 0.1), marble, glassCol, WARM_LIT, c.on, c.seed + 5, roofCol);

  // ridged glass roof over the trading floor, so the flat deck never reads as a blank slab or a pool
  const sv0 = Math.min(av1, atticV - 0.03) + 0.06, sv1 = atticV - 0.07;
  if (sv1 - sv0 > 0.12) {
    const half = W * (tall ? 0.52 : 0.62);
    f.rbox(f.b.s, -half, sv0, half, sv1, deck, 0.022, marble);
    const ridges = tall ? 7 : 4;
    const rw = (half * 2 - 0.03) / ridges;
    for (let i = 0; i < ridges; i++) {
      const u = -half + 0.015 + (i + 0.5) * rw;
      floodlight(f, c.on, 0.06, (bat) => f.gable(bat, u, deck + 0.023, (sv0 + sv1) / 2, rw * 0.82, sv1 - sv0 - 0.03, 0.036 * k, c.glass(rgb(i % 2 ? '#6f93a6' : '#7fa3b4')), false, 0), f.b.g);
      detail(f, () => f.box(f.b.s, u, deck + 0.023 + 0.036 * k, (sv0 + sv1) / 2, 0.006, 0.006, sv1 - sv0 - 0.018, marble));
    }
  }
  // stone coping round the other three sides, and rows of vents beside the glass
  f.rbox(f.b.s, -W + 0.03, back + 0.03, -W + 0.042, atticV - 0.03, deck, 0.016, marble);
  f.rbox(f.b.s, W - 0.042, back + 0.03, W - 0.03, atticV - 0.03, deck, 0.016, marble);
  f.rbox(f.b.s, -W + 0.042, back + 0.03, W - 0.042, back + 0.042, deck, 0.016, marble);
  if (tall) {
    detail(f, () => {
      const run = Math.max(0.1, sv1 - sv0);
      for (const s of [-1, 1]) {
        f.box(f.b.s, s * W * 0.74, deck, sv0 + run * 0.3, W * 0.2, 0.045, run * 0.34, c.wc(P.hvac), { top: c.wc(P.steelDark) });
        for (const t of [0.68, 0.88]) f.cyl(f.b.s, s * W * 0.74, deck, sv0 + run * t, 0.032, 0.05, c.wc(P.steel), 8);
      }
    });
  }

  // side windows down both long walls
  for (const s of [-1, 1]) {
    const n = Math.max(3, Math.round((face - back) / 0.13));
    const step = (face - back) / n;
    for (let i = 0; i < n; i++) {
      const v = back + (i + 0.5) * step;
      const lit = c.on && hash01(c.seed + i, s + 2, 515) < 0.55;
      const col = c.boarded ? c.wc(PLYWOOD) : lit ? mix(glassCol, WARM_LIT, 0.16) : glassCol;
      f.face(f.b.g, s * W, v, s, 0, -step * 0.24, step * 0.24, yBase + colH * 0.1, yBase + colH * 0.86, col, lit ? 0.175 : 0, 0.004);
    }
  }
  const rear = Math.max(3, Math.round((W * 2) / 0.13));
  for (let i = 0; i < rear; i++) {
    const step = (W * 2) / rear;
    const u = -W + (i + 0.5) * step;
    const lit = c.on && hash01(c.seed + i, 9, 515) < 0.55;
    const col = c.boarded ? c.wc(PLYWOOD) : lit ? mix(glassCol, WARM_LIT, 0.16) : glassCol;
    f.face(f.b.g, u, back, 0, -1, -step * 0.24, step * 0.24, yBase + colH * 0.1, yBase + colH * 0.86, col, lit ? 0.175 : 0, 0.004);
  }

  if (!c.boarded) {
    for (const u of [-W * 0.72, W * 0.62]) flagPole(f, u, hv - 0.065, 0.01, 0.2 * k, lot.civCol);
    detail(f, () => {
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        f.cyl(f.b.m, i * W * 0.2, 0.01, hv - 0.045, 0.009, 0.028, c.wc(P.steelDark), 5);
      }
    });
  }
}

export const OFFICE_DESIGNS: RealWorldDesign[] = [
  { id: 'gherkin_spiral_tower', structure: 'office_tower', label: 'Spiral glass tower', inspiredBy: '30 St Mary Axe (the Gherkin), London', minEra: 4, build: buildSpiralGlass },
  { id: 'transamerica_white_pyramid', structure: 'office_tower', label: 'White pyramid tower', inspiredBy: 'Transamerica Pyramid, San Francisco', minEra: 4, build: buildWhitePyramid },
  { id: 'bank_of_china_braced_tower', structure: 'office_tower', label: 'Cross-braced triangle tower', inspiredBy: 'Bank of China Tower, Hong Kong', minEra: 4, build: buildBracedPrisms },
  { id: 'lloyds_inside_out_offices', structure: 'office_tower', label: 'Inside-out steel offices', inspiredBy: "Lloyd's Building, London", minEra: 4, build: buildInsideOut },
  { id: 'taipei_101_stacked_tower', structure: 'office_tower', label: 'Stacked jade tower', inspiredBy: 'Taipei 101, Taipei', minEra: 4, build: buildStackedPagoda },
  { id: 'willis_bundled_tubes', structure: 'office_tower', label: 'Bundled dark towers', inspiredBy: 'Willis (Sears) Tower, Chicago', minEra: 4, build: buildBundledTubes },
  { id: 'nyse_columned_exchange', structure: 'stock_exchange', label: 'Columned stock exchange', inspiredBy: 'New York Stock Exchange, New York', minEra: 4, build: buildColumnedExchange },
];
