/**
 * Offshore wind farm, heliostat solar tower and grid battery park looks
 * (docs/plans/2026-12-19-clean-tech-megaprojects.md, Task A2; art-directed in round 1).
 *
 *  offshore wind     2x2 on open water: one big or two mid-size turbines on flared monopiles with a bright yellow
 *                    transition piece, a dark service deck with a yellow kerb, white rail, orange ladder and boat
 *                    landing, a white tapered tower with a grey splash zone, a two-tone nacelle and hub collar. No
 *                    blades in the chunk geometry: KineticInfra3D spins them (same pool as the land turbine, scaled
 *                    up), so the layout lives in `offshoreTurbineSites` and both sides read it. At night the deck
 *                    underside glows amber (steady 2.55), three chunky floodlights sit on the deck (2.8) and the
 *                    nacelle carries a red aviation beacon (1.0, flickers) plus a smaller mid-tower one.
 *  heliostat tower   4x4 desert plant: a ~1.9 tall banded concrete tower with a hot gold receiver (warm falloff from
 *                    white-hot core to orange shoulder, all steady 2.6-2.9 at night), 40-60 big deep-blue mirrors on
 *                    four concentric rings aimed at it (a few catch the sun), graded sand with ring tracks, a gate road,
 *                    molten-salt tanks and a power block in the corners and a perimeter of lamp posts that outlines the
 *                    field in the dark. Mirror tiles are near-only detail; far away the rings read as flat bands.
 *  battery park      3x2 yard: two rows of white container cabinets with teal / blue accent bands and a roof stripe on
 *                    a dark blacktop yard, inverter skids, a bunded transformer with a gantry, a control cabin with a
 *                    lit window and a fence with a gate. Cabinets carry a continuous cool LED strip and a state-of-charge
 *                    bar (0.80-0.88, the window band); only the yard lamp heads are steady 2.75.
 *
 * Rules every design keeps (cleanTechRender.test.ts): finite geometry inside the lot, no coplanar overlaps, nothing
 * emissive when the lot is unlit / abandoned / damaged / scorched, no window light in the neon band, < 12,000 triangles,
 * all variation from `lot.r` (never Math.random). The wrappers use `keepColours`: the colours here are the design.
 * Gameplay zoom is only ~30-40 px per tile, so anything below ~0.05 tiles is a pixel at most: lights and accents are
 * drawn chunky on purpose.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { BEACON, Frame, detail, farOnly, isWaterTile, keepColours, mix, pad, pick, rgb, shade, weatherCol } from '../kit.ts';
import type { Lot, RGB, V3 } from '../kit.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */
interface PCtx {
  lot: Lot;
  /** The frame the lot is drawn in: `lot.f`, or a 90-degree turned copy on a lot that is longer along v. */
  g: Frame;
  s: GeoBatch;
  m: GeoBatch;
  e: GeoBatch;
  /** 0 when the lot is dark, abandoned, damaged or burning. */
  lit: number;
  wc: (c: RGB) => RGB;
  /** True when `g` is the turned frame (the street is then on g's -u side). */
  tall: boolean;
  /** Half extents along the long (L) and short (S) axis. */
  L: number;
  S: number;
}

function ctxOf(lot: Lot): PCtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const tall = lot.hv > lot.hu + 1e-6;
  const f = lot.f;
  const g = tall ? new Frame(f.b, f.cx, f.cz, f.y0, f.rot + 1) : f;
  return {
    lot,
    g,
    s: g.b.s,
    m: g.b.m,
    e: g.b.e,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    tall,
    L: Math.max(lot.hu, lot.hv),
    S: Math.min(lot.hu, lot.hv),
  };
}

/**
 * A steady light that stays on at night (2.5+ band: no neon flicker, kept in the far view). Nothing when dark.
 * `sz` is chunky on purpose: at gameplay zoom a lamp is only a couple of pixels wide.
 */
function glowBox(c: PCtx, f: Frame, u: number, y: number, v: number, sz: number, col: RGB, e = 2.75): void {
  if (c.lit > 0) f.box(c.e, u, y, v, sz, sz * 0.8, sz, col, { e });
}

/** A lamp post: slim pole (near-only detail) and a lamp head that stays lit at night and is gone when dark. */
function lampPost(c: PCtx, f: Frame, u: number, v: number, y: number, h: number, head: number, col: RGB, poleCol: RGB): void {
  detail(f, () => f.box(c.m, u, y, v, 0.012, h, 0.012, poleCol));
  glowBox(c, f, u, y + h, v, head, col);
}

/** Square rod between two points. */
function strut(f: Frame, bat: GeoBatch, a: V3, b: V3, w0: number, w1: number, t: number, col: RGB): void {
  const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const norm = (p: V3): V3 => {
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const add = (p: V3, q: V3): V3 => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const mul = (p: V3, k: number): V3 => [p[0] * k, p[1] * k, p[2] * k];
  const d = norm(sub(b, a));
  let p: V3 = cross(d, [0, 1, 0]);
  if (Math.hypot(p[0], p[1], p[2]) < 1e-6) p = [1, 0, 0];
  p = norm(p);
  const q = norm(cross(p, d));
  const A = (i: number, j: number): V3 => add(add(a, mul(p, (i * w0) / 2)), mul(q, (j * t) / 2));
  const B = (i: number, j: number): V3 => add(add(b, mul(p, (i * w1) / 2)), mul(q, (j * t) / 2));
  f.quad(bat, A(-1, 1), A(1, 1), B(1, 1), B(-1, 1), col);
  f.quad(bat, A(-1, -1), B(-1, -1), B(1, -1), A(1, -1), col);
  f.quad(bat, A(1, -1), B(1, -1), B(1, 1), A(1, 1), shade(col, 0.9));
  f.quad(bat, A(-1, -1), A(-1, 1), B(-1, 1), B(-1, -1), shade(col, 0.9));
  f.quad(bat, B(-1, -1), B(-1, 1), B(1, 1), B(1, -1), col);
  f.quad(bat, A(-1, -1), A(1, -1), A(1, 1), A(-1, 1), col);
}

/** Open n-gon rim band (outer, inner and top faces): a deck rail. */
function ringBand(f: Frame, bat: GeoBatch, u: number, v: number, r: number, y: number, h: number, th: number, n: number, col: RGB): void {
  const ro = r + th / 2, ri = r - th / 2;
  const pt = (rr: number, a: number, yy: number): V3 => [u + Math.cos(a) * rr, yy, v + Math.sin(a) * rr];
  const top = shade(col, 1.08), inner = shade(col, 0.85);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    f.quad(bat, pt(ro, a0, y), pt(ro, a0, y + h), pt(ro, a1, y + h), pt(ro, a1, y), col);
    f.quad(bat, pt(ri, a1, y), pt(ri, a1, y + h), pt(ri, a0, y + h), pt(ri, a0, y), inner);
    f.quad(bat, pt(ri, a0, y + h), pt(ri, a1, y + h), pt(ro, a1, y + h), pt(ro, a0, y + h), top);
  }
}

/** How far a beam's soft edge reaches past its bright middle. */
const BEAM_SOFTNESS = 2.6;
/** Brightness along a beam as [from, brightness, to, brightness]: strong at `a`, gone at `b`. */
const BEAM_FADE: ReadonlyArray<readonly [number, number, number, number]> = [[0, 0.62, 0.4, 0.26], [0.4, 0.26, 1, 0]];

/**
 * A see-through light beam from `a` (bright) to `b` (fades out): two crossed sheets so it reads from every camera turn.
 * Nothing when the lot is unpowered or the chunk has no beam batch (tests/tools); gone by day.
 */
function lightBeam(c: PCtx, a: V3, b: V3, wa: number, wb: number, col: RGB, e: number): void {
  const bat = c.lot.f.b.beam;
  if (c.lit <= 0 || !bat) return;
  const f = c.lot.f;
  const dim = (k: number): RGB => [col[0] * k * e, col[1] * k * e, col[2] * k * e];
  const off: RGB = [0, 0, 0];
  for (const [du, dv] of [[1, 0], [0, 1]]) {
    const at = (t: number, sd: number): V3 => {
      const w = (wa + (wb - wa) * t) * BEAM_SOFTNESS * sd;
      return f.p(a[0] + (b[0] - a[0]) * t + du * w, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t + dv * w);
    };
    for (const [t0, k0, t1, k1] of BEAM_FADE) {
      const lo = dim(k0), hi = dim(k1);
      bat.quadShade(at(t0, -1), at(t0, 0), at(t1, 0), at(t1, -1), off, lo, hi, off);
      bat.quadShade(at(t0, 0), at(t0, 1), at(t1, 1), at(t1, 0), lo, off, off, hi);
    }
  }
}

const TAU = Math.PI * 2;

/* ------------------------------------------------------------------------------------------ */
/* Offshore wind farm                                                                          */
/* ------------------------------------------------------------------------------------------ */
/** One turbine of an offshore farm, in lot-local coordinates (`u` faces the rotor, `v` is across). */
export interface OffshoreSite {
  /** Tower axis. */
  u: number;
  v: number;
  /** Scale of the whole turbine against the land `wind_turbine` (the rotor is the same blade geometry, scaled by k). */
  k: number;
  /** Height of the tower top (nacelle seat), above the lot base. */
  towerTop: number;
  /** Rotor centre: where `KineticInfra3D` mounts the spinning blades. */
  hubU: number;
  hubY: number;
  /** Where the blades start, radians. */
  phase: number;
}

/** Blade length of the shared turbine rotor at scale 1 (`buildWindTurbineRotorGeo` in kineticInfra.ts). */
export const TURBINE_BLADE = 0.34;
/** Top of the service deck: every tower stands on it. */
const DECK_TOP = 0.344;

/**
 * The turbines of an offshore farm for the lot dice `r` (a single big turbine or a staggered pair). Pure and cheap:
 * `buildOffshoreWind` draws the towers from it and `KineticInfra3D` mounts the spinning rotors on the same hubs.
 */
export function offshoreTurbineSites(r: (salt: number) => number): OffshoreSite[] {
  const site = (u: number, v: number, k: number, ht: number, phaseSalt: number): OffshoreSite => {
    const towerTop = DECK_TOP + ht;
    return { u, v, k, towerTop, hubU: u + 0.075 * k, hubY: towerTop + 0.014 * k, phase: r(phaseSalt) * TAU };
  };
  if (r(801) < 0.45) {
    return [site(-0.2 + (r(802) - 0.5) * 0.12, (r(803) - 0.5) * 0.16, 1.9, 1.04 + r(804) * 0.08, 805)];
  }
  const jv = (r(802) - 0.5) * 0.12;
  return [
    site(-0.58 + (r(803) - 0.5) * 0.08, -0.36 + jv, 1.5, 0.74 + r(804) * 0.06, 805),
    site(0.3 + (r(806) - 0.5) * 0.08, 0.36 + jv, 1.5, 0.74 + r(807) * 0.06, 808),
  ];
}

const SAFETY_YELLOWS = [rgb('#f0bf1c'), rgb('#f2b21a'), rgb('#e9c62a')];
const SAFETY_ORANGE = rgb('#ec7a1c');

function offshoreWind(lot: Lot): void {
  const c = ctxOf(lot);
  const { g: f, s, m, wc, lit } = c;
  const sea = isWaterTile(lot.t);
  const white = wc(rgb('#f4f6f5'));
  const whiteShade = wc(rgb('#d9dfe1'));
  const splash = wc(rgb('#aab3b9'));
  const yellow = wc(pick(SAFETY_YELLOWS, lot.r(820)));
  const orange = wc(SAFETY_ORANGE);
  const pile = wc(rgb('#7b848c'));
  const deckCol = wc(rgb('#4c545b'));
  const rail = wc(rgb('#f1f3f4'));
  const dark = wc(rgb('#2d3135'));
  const skirtCol = wc(SAFETY_ORANGE);
  // The pile reaches into the water; the generic land patch of the render tests must stay above the lot base
  const yBot = sea ? -0.13 : 0;

  for (const [idx, st] of offshoreTurbineSites(lot.r).entries()) {
    const { u, v, k, towerTop, hubY } = st;
    const kk = k / 1.9;
    const Rd = 0.12 * k;

    // Foundation: flared grey monopile, a fat yellow transition piece, then the service deck on top of it. The
    // underside of the deck is a safety-orange skirt that glows amber at night (steady 2.55, the faint platform light).
    f.cyl(s, u, yBot, v, 0.095 * kk, 0.1 - yBot, pile, 12, 0.082 * kk);
    f.cyl(s, u, 0.06, v, 0.124 * kk, 0.245, yellow, 14, 0.104 * kk, shade(yellow, 1.06));
    f.cyl(s, u, 0.2, v, 0.126 * kk, 0.012, shade(yellow, 0.8), 14, 0.126 * kk, shade(yellow, 0.86));
    if (lit > 0) f.cyl(c.e, u, 0.305, v, Rd * 0.94, 0.03, rgb('#ffb55a'), 16, Rd * 0.94, rgb('#ffcd86'), 2.55);
    else f.cyl(s, u, 0.305, v, Rd * 0.94, 0.03, skirtCol, 16);
    f.cyl(s, u, 0.335, v, Rd, 0.009, deckCol, 16, Rd, shade(deckCol, 1.18));

    // Tower: tapered white shaft on a grey splash zone, a two-tone nacelle along u and the hub collar the spinning
    // rotor mounts on
    const ht = towerTop - DECK_TOP;
    f.cyl(s, u, DECK_TOP, v, 0.036 * k, ht * 0.14, splash, 14, 0.0345 * k);
    f.cyl(s, u, DECK_TOP + ht * 0.14, v, 0.0345 * k, ht * 0.86, white, 14, 0.0175 * k, shade(white, 1.02));
    f.box(s, u - 0.004 * k, towerTop - 0.004 * k, v, 0.142 * k, 0.05 * k, 0.05 * k, white, { top: shade(white, 1.03) });
    f.box(s, u - 0.058 * k, towerTop - 0.012 * k, v, 0.03 * k, 0.034 * k, 0.04 * k, whiteShade);
    f.hcylU(s, u + 0.054 * k, u + 0.074 * k, v, hubY, 0.019 * k, shade(white, 0.94), 10, true);

    // Lights: red aviation beacon on a nacelle mast and a small one half way up the tower (both flicker, kept in the
    // far view), plus the deck floodlights and a lit tower door (steady, warm)
    if (lit > 0) {
      f.box(c.e, u - 0.058 * k, towerTop + 0.04 * k, v, 0.03 * k, 0.026 * k, 0.03 * k, BEACON, { e: 1 });
      f.box(c.e, u, DECK_TOP + ht * 0.55, v + 0.0225 * k, 0.026 * k, 0.026 * k, 0.026 * k, BEACON, { e: 1 });
    }
    const la = (idx * 0.9 + 1.96) % TAU;
    for (const [j, off] of [0, 2.1, 4.2].entries()) {
      const a = la + off;
      const lu = u + Math.cos(a) * Rd * 0.8, lv = v + Math.sin(a) * Rd * 0.8;
      detail(f, () => f.box(s, lu, DECK_TOP + 0.012, lv, 0.01, 0.045 * kk + 0.012, 0.01, dark));
      glowBox(c, f, lu, DECK_TOP + 0.057 * kk + 0.024, lv, 0.044 * kk + 0.008, rgb(j === 0 ? '#ffd27a' : '#ffe2a6'), 2.8);
    }
    if (lit > 0) f.box(c.e, u, DECK_TOP + 0.012, v - 0.0385 * k, 0.03 * k, 0.062 * k, 0.012, rgb('#ffd08a'), { e: 2.6 });
    else f.box(s, u, DECK_TOP + 0.012, v - 0.0385 * k, 0.03 * k, 0.062 * k, 0.012, dark);

    detail(f, () => {
      // Deck kerb in safety yellow, white rail, flanges on the tower, braces under the deck
      ringBand(f, m, u, v, Rd * 0.97, DECK_TOP, 0.014, 0.012, 16, yellow);
      for (let j = 1; j <= 3; j++) {
        const tt = j / 4;
        const rr = 0.0345 * k + (0.0175 * k - 0.0345 * k) * tt;
        f.cyl(s, u, DECK_TOP + ht * tt - 0.006, v, rr + 0.007 * k, 0.012, shade(white, 0.88), 14);
      }
      const postR = Rd * 0.9;
      for (let j = 0; j < 10; j++) {
        const a = (j / 10) * TAU;
        f.box(m, u + Math.cos(a) * postR, DECK_TOP + 0.014, v + Math.sin(a) * postR, 0.01, 0.06, 0.01, rail);
      }
      ringBand(f, m, u, v, postR, DECK_TOP + 0.068, 0.008, 0.009, 10, rail);
      for (let j = 0; j < 4; j++) {
        const a = (j / 4) * TAU + 0.39;
        const dx = Math.cos(a), dz = Math.sin(a);
        strut(f, m, [u + dx * 0.11 * kk, 0.2, v + dz * 0.11 * kk], [u + dx * Rd * 0.8, 0.305, v + dz * Rd * 0.8], 0.014, 0.014, 0.014, yellow);
      }
      // Boat landing on the +v side: two black rubber fenders, orange ladder rails and rungs
      const bv = v + 0.125 * kk;
      const yf = sea ? -0.06 : 0;
      for (const sd of [-1, 1]) {
        f.cyl(s, u + sd * 0.036 * kk, yf, bv, 0.014 * kk, 0.335 - yf, dark, 6);
        f.box(m, u + sd * 0.014 * kk, 0.02, bv + 0.016 * kk, 0.006, 0.325, 0.006, orange);
      }
      for (let j = 0; j < 6; j++) f.box(m, u, 0.04 + j * 0.05, bv + 0.016 * kk, 0.03 * kk, 0.005, 0.005, orange);
      // Davit crane in safety yellow, white equipment cabinet
      const ca = (idx * 0.9 + 3.6) % TAU;
      const cx = u + Math.cos(ca) * Rd * 0.7, cz = v + Math.sin(ca) * Rd * 0.7;
      f.cyl(s, cx, DECK_TOP + 0.014, cz, 0.009, 0.115, yellow, 6);
      strut(f, m, [cx, DECK_TOP + 0.12, cz], [cx + Math.cos(ca) * 0.08, DECK_TOP + 0.098, cz + Math.sin(ca) * 0.08], 0.012, 0.008, 0.012, yellow);
      const ka = (idx * 0.9 + 5.2) % TAU;
      f.box(s, u + Math.cos(ka) * Rd * 0.55, DECK_TOP + 0.014, v + Math.sin(ka) * Rd * 0.55, 0.06 * kk, 0.044 * kk, 0.044 * kk, wc(rgb('#dfe3e5')), { top: wc(rgb('#f2f4f5')) });
    });
  }

  // Yellow special-mark buoys at two corners of the lot (open water only): they mark the farm, and glow amber at night
  if (sea) {
    for (const [j, [bu, bv]] of ([[-0.9, 0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, -0.9]] as const).entries()) {
      if (lot.r(830 + j) > 0.5) continue;
      f.cyl(s, bu, -0.03, bv, 0.034, 0.07, yellow, 8, 0.026, shade(yellow, 1.05));
      f.box(s, bu, 0.04, bv, 0.012, 0.05, 0.012, dark);
      glowBox(c, f, bu, 0.09, bv, 0.036, rgb('#ffd27a'), 2.7);
      if (lit <= 0) f.box(s, bu, 0.09, bv, 0.03, 0.026, 0.03, shade(yellow, 0.7));
    }
  }
}

/** Offshore wind farm (2x2, water). */
export const buildOffshoreWind = keepColours(offshoreWind);

/* ------------------------------------------------------------------------------------------ */
/* Heliostat solar tower                                                                       */
/* ------------------------------------------------------------------------------------------ */
/** One mirror tile of the heliostat field, lot-local, on concentric ring `ring` at radius `R` and angle `ang`. */
export interface MirrorSite {
  u: number;
  v: number;
  ring: number;
  ang: number;
  R: number;
}

const MIRROR_RINGS = [0.78, 1.04, 1.3, 1.56];
/** Receiver height the mirrors are aimed at (the middle of the hot band). */
const RECEIVER_Y = 1.56;
/** Half width of the access road kept clear of mirrors through the gate (+v side). */
const GATE_CLEAR = 0.34;

/** The mirror tiles for the lot dice `r`: four rings of 9-18 tiles, a gate gap on the +v side (40-60 in all). */
export function heliostatMirrorSites(r: (salt: number) => number): MirrorSite[] {
  const out: MirrorSite[] = [];
  for (const [ring, base] of MIRROR_RINGS.entries()) {
    const R = base + (r(840 + ring) - 0.5) * 0.04;
    const n = Math.floor((TAU * R) / 0.52);
    const a0 = r(850 + ring) * (TAU / n);
    for (let i = 0; i < n; i++) {
      const ang = a0 + (i / n) * TAU;
      const u = Math.cos(ang) * R, v = Math.sin(ang) * R;
      if (v > 0 && Math.abs(u) < GATE_CLEAR) continue;
      out.push({ u, v, ring, ang, R });
    }
  }
  return out;
}

/**
 * A thin rectangular mirror slab centred at (cu, cy, cv), facing the receiver: `du, dv` is the unit radial direction
 * away from the tower, `tilt` the lean toward it (outer edge higher), `a` / `b` the half width / half depth, `h` the
 * half thickness. The top is two bands (inner half darker, outer half catching more sky) so each tile reads as glass,
 * plus a bottom and four edge quads (14 triangles), all wound outward.
 */
function mirrorSlab(f: Frame, bat: GeoBatch, cu: number, cy: number, cv: number, du: number, dv: number, tilt: number, a: number, b: number, h: number, topIn: RGB, topOut: RGB, edge: RGB): void {
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const t0 = -dv, t2 = du;
  const p0 = du * ct, p1 = st, p2 = dv * ct;
  const n0 = -du * st, n1 = ct, n2 = -dv * st;
  const pt = (sa: number, sb: number, sn: number): V3 => [
    cu + t0 * sa * a + p0 * sb * b + n0 * sn * h,
    cy + p1 * sb * b + n1 * sn * h,
    cv + t2 * sa * a + p2 * sb * b + n2 * sn * h,
  ];
  const cs: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const up = cs.map(([sa, sb]) => pt(sa, sb, 1));
  const dn = cs.map(([sa, sb]) => pt(sa, sb, -1));
  const mA = pt(-1, 0, 1), mB = pt(1, 0, 1);
  f.quad(bat, up[0], up[1], mB, mA, topIn);
  f.quad(bat, mA, mB, up[2], up[3], topOut);
  f.quad(bat, dn[0], dn[3], dn[2], dn[1], shade(edge, 0.8));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.quad(bat, dn[i], dn[j], up[j], up[i], edge);
  }
}

/** Flat upward-facing annulus sectors (a ring road or track) at height y; `skip` drops sectors by their mid angle. */
function annulus(f: Frame, bat: GeoBatch, r0: number, r1: number, y: number, n: number, col: RGB, skip?: (am: number, r: number) => boolean): void {
  const P = (r: number, a: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    if (skip?.((a0 + a1) / 2, (r0 + r1) / 2)) continue;
    f.quad(bat, P(r0, a0), P(r0, a1), P(r1, a1), P(r1, a0), col);
  }
}

/** True for a sector on the gate road (the +v axis, within the road width plus a margin). */
const inGate = (am: number, r: number): boolean => Math.sin(am) > 0 && Math.abs(Math.cos(am) * r) < GATE_CLEAR;

function heliostatTower(lot: Lot): void {
  const c = ctxOf(lot);
  const { g: f, s, m, e, wc, lit } = c;
  const hu = lot.hu, hv = lot.hv;
  const y0 = 0.008;
  // Graded sand: a warm tan pad (darker than the old pale sand so the field and the tower separate from it), lighter
  // gravel aprons, darker compacted tracks
  const sand = wc(mix(rgb('#d2b985'), rgb('#c7ad78'), lot.r(870)));
  const apron = wc(rgb('#bfb18b'));
  const track = wc(mix(rgb('#a8916a'), rgb('#9d875f'), lot.r(871)));
  const roadCol = wc(rgb('#8d806a'));
  const steel = wc(rgb('#8c9399'));
  const concrete = wc(rgb('#dad5c8'));
  const concreteDark = wc(rgb('#b8b1a2'));
  const paint = wc(rgb('#f1ede2'));
  const redPaint = wc(rgb('#d4472e'));
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, sand, 0, 0.008);

  // Ground treatment: a perimeter service road inside the fence, compacted tracks between the mirror rings (they are
  // what makes the circular layout read from far away) and the gravel gate road to the tower with painted edge lines
  const yT = y0 + 0.0025, yG = y0 + 0.0055, yM = y0 + 0.0085;
  f.flat(s, -hu + 0.1, -hv + 0.1, hu - 0.1, -hv + 0.19, yT, apron);
  f.flat(s, -hu + 0.1, -hv + 0.19, -hu + 0.19, hv - 0.1, yT, apron);
  f.flat(s, hu - 0.19, -hv + 0.19, hu - 0.1, hv - 0.1, yT, apron);
  f.flat(s, -hu + 0.19, hv - 0.19, -0.3, hv - 0.1, yT, apron);
  f.flat(s, 0.3, hv - 0.19, hu - 0.19, hv - 0.1, yT, apron);
  const gap = (MIRROR_RINGS[1] - MIRROR_RINGS[0]) / 2;
  for (const [ring, base] of MIRROR_RINGS.entries()) {
    annulus(f, s, base + gap - 0.035, base + gap + 0.035, yT, 36, track, inGate);
    void ring;
  }
  annulus(f, s, MIRROR_RINGS[0] - gap - 0.035, MIRROR_RINGS[0] - gap + 0.035, yT, 24, track, inGate);

  // Yard fence with the gate on the street side
  const fu0 = -hu + 0.07, fv0 = -hv + 0.07, fu1 = hu - 0.07, fv1 = hv - 0.07, fh = 0.055, th = 0.007;
  f.rbox(s, fu0, fv0, fu1, fv0 + th, y0, fh, steel);
  f.rbox(s, fu0, fv0, fu0 + th, fv1, y0, fh, steel);
  f.rbox(s, fu1 - th, fv0, fu1, fv1, y0, fh, steel);
  f.rbox(s, fu0, fv1 - th, -0.28, fv1, y0, fh, steel);
  f.rbox(s, 0.28, fv1 - th, fu1, fv1, y0, fh, steel);
  f.flat(s, -0.15, 0.3, 0.15, fv1 - 0.01, yG, roadCol);
  for (const sd of [-1, 1]) f.flat(s, sd * 0.13 - 0.008, 0.3, sd * 0.13 + 0.008, fv1 - 0.01, yM, paint);
  f.flat(s, -0.11, fv1 - 0.2, 0.11, fv1 - 0.185, yM, paint);

  // Tower: plinth, three tapering concrete sections (the top one in aviation red and white), receiver platform, the
  // hot receiver drum with warm falloff and a white cap with a beacon
  const ys = [0.058, 0.5, 0.94, 1.36];
  const rs = [0.2, 0.172, 0.145, 0.118];
  const rAt = (y: number): number => {
    for (let k = 0; k < 3; k++) if (y <= ys[k + 1] + 1e-9) return rs[k] + ((rs[k + 1] - rs[k]) * (y - ys[k])) / (ys[k + 1] - ys[k]);
    return rs[3];
  };
  f.cyl(s, 0, y0, 0, 0.29, 0.05, concreteDark, 16, 0.285, shade(concreteDark, 1.06));
  for (let k = 0; k < 2; k++) {
    const col = k % 2 ? shade(concrete, 0.95) : concrete;
    f.cyl(s, 0, ys[k], 0, rs[k], ys[k + 1] - ys[k], col, 16, rs[k + 1], shade(col, 1.04));
  }
  // top section: white, red, white, red bands (obstruction marking), each a taper segment
  const bands = [0.94, 1.08, 1.165, 1.25, 1.36];
  for (let k = 0; k < 4; k++) {
    const col = k % 2 ? redPaint : paint;
    f.cyl(s, 0, bands[k], 0, rAt(bands[k]), bands[k + 1] - bands[k], col, 16, rAt(bands[k + 1]), shade(col, 1.05));
  }
  f.cyl(s, 0, 1.36, 0, 0.118, 0.03, concreteDark, 16, 0.175, shade(concreteDark, 0.9));
  if (lit > 0) {
    // warm falloff: orange shoulder, white-hot core, pale gold crown (all steady: 2.6 .. 2.9, no flicker)
    f.cyl(e, 0, 1.39, 0, 0.14, 0.06, wc(rgb('#3a3d42')), 16, 0.14, wc(rgb('#4a4f55')));
    f.cyl(e, 0, 1.45, 0, 0.14, 0.07, rgb('#ff8f3c'), 16, 0.14, rgb('#ffa75a'), 2.62);
    f.cyl(e, 0, 1.52, 0, 0.14, 0.12, rgb('#fff1cc'), 16, 0.14, rgb('#fff8e2'), 2.92);
    f.cyl(e, 0, 1.64, 0, 0.14, 0.07, rgb('#ffd986'), 16, 0.14, rgb('#ffe5a6'), 2.8);
    f.box(e, 0, 1.97, 0, 0.05, 0.045, 0.05, BEACON, { e: 1 });
  } else {
    f.cyl(s, 0, 1.39, 0, 0.14, 0.06, wc(rgb('#3a3d42')), 16, 0.14, wc(rgb('#4a4f55')));
    f.cyl(s, 0, 1.45, 0, 0.14, 0.07, wc(rgb('#9a6a46')), 16, 0.14, wc(rgb('#a8764f')));
    f.cyl(s, 0, 1.52, 0, 0.14, 0.12, wc(rgb('#8e8a7c')), 16, 0.14, wc(rgb('#a09b8c')));
    f.cyl(s, 0, 1.64, 0, 0.14, 0.07, wc(rgb('#7e786a')), 16, 0.14, wc(rgb('#8e8878')));
  }
  f.cyl(s, 0, 1.71, 0, 0.14, 0.075, wc(rgb('#eceae2')), 16, 0.03, wc(rgb('#f6f4ee')));
  detail(f, () => f.cyl(m, 0, 1.785, 0, 0.006, 0.185, steel, 5));

  // Molten-salt storage in the north-west corner: a tall hot tank with a warm band and a smaller cold tank, on a slab
  const tankCol = wc(rgb('#cdd2d6'));
  const roofCol = wc(rgb('#8f979d'));
  const slab = wc(rgb('#bdb7a8'));
  f.flat(s, -1.9, -1.9, -1.25, -1.28, yG, slab);
  f.cyl(s, -1.56, y0, -1.52, 0.17, 0.34, tankCol, 16, 0.17, shade(tankCol, 1.08));
  f.cyl(s, -1.56, y0 + 0.34, -1.52, 0.17, 0.04, roofCol, 16, 0.03);
  f.cyl(s, -1.4, y0, -1.79, 0.12, 0.26, tankCol, 14, 0.12, shade(tankCol, 1.08));
  f.cyl(s, -1.4, y0 + 0.26, -1.79, 0.12, 0.035, roofCol, 14, 0.022);
  if (lit > 0) f.cyl(e, -1.56, y0 + 0.285, -1.52, 0.176, 0.03, rgb('#ff9c4a'), 16, 0.176, rgb('#ffb468'), 2.6);
  else f.cyl(s, -1.56, y0 + 0.285, -1.52, 0.176, 0.03, wc(rgb('#a9825f')), 16);
  // pipe run between the tanks
  f.rbox(s, -1.52, -1.78, -1.4, -1.74, y0 + 0.04, 0.022, wc(rgb('#6f777d')));

  // Power block in the north-east corner: turbine hall, two cooling cells, a banded stack
  const wall = wc(rgb('#e6e2d6'));
  const roofHall = wc(rgb('#cfd3d4'));
  f.flat(s, 1.28, -1.9, 1.9, -1.28, yG, slab);
  f.box(s, 1.62, y0, -1.62, 0.4, 0.2, 0.28, wall, { top: roofHall });
  f.box(s, 1.62, y0 + 0.2, -1.62, 0.3, 0.035, 0.1, shade(roofHall, 0.92), { top: shade(roofHall, 1.05) });
  for (const cu of [1.4, 1.68]) {
    f.cyl(s, cu, y0, -1.36, 0.065, 0.15, wc(rgb('#d4d6d2')), 12, 0.075, wc(rgb('#3a3f44')));
  }
  f.cyl(s, 1.78, y0, -1.8, 0.028, 0.46, paint, 10, 0.02, shade(paint, 0.9));
  f.cyl(s, 1.78, y0 + 0.31, -1.8, 0.026, 0.07, redPaint, 10, 0.0235);

  // Control cabin and a transformer in the south-west corner, a water tank and a shed in the south-east
  f.flat(s, -1.9, 1.28, -1.28, 1.9, yG, slab);
  f.flat(s, 1.2, 1.28, 1.9, 1.9, yG, slab);
  f.box(s, -1.62, y0, 1.56, 0.34, 0.14, 0.2, wc(rgb('#e4e0d4')), { top: wc(rgb('#f1efe8')) });
  if (lit > 0) for (const nv of [-1, 1]) f.face(c.e, -1.62, 1.56 + nv * 0.1, 0, nv, -0.12, 0.12, y0 + 0.07, y0 + 0.11, rgb('#ffd9a0'), 0.78, 0.003);
  f.box(s, -1.62, y0, 1.82, 0.2, 0.11, 0.1, wc(rgb('#8da0a6')), { top: wc(rgb('#a7b8bd')) });
  f.cyl(s, 1.62, y0, 1.5, 0.12, 0.2, tankCol, 14, 0.12, shade(tankCol, 1.1));
  f.cyl(s, 1.62, y0 + 0.2, 1.5, 0.12, 0.03, roofCol, 14, 0.03);
  f.box(s, 1.34, y0, 1.78, 0.26, 0.1, 0.16, wc(rgb('#d7d3c6')), { top: wc(rgb('#e9e6dc')) });

  // Pump house by the tower base, with a riser pipe up the shaft
  const pipe = wc(rgb('#6f777d'));
  f.box(s, 0.3, y0, -0.3, 0.2, 0.1, 0.16, wc(rgb('#d9d5c9')), { top: wc(rgb('#ece9e0')) });

  // Lamp posts: the gate pair and a ring of eight that outlines the field in the dark (heads steady at night)
  const lamps: Array<[number, number]> = [[-0.36, hv - 0.2], [0.36, hv - 0.2], [fu0 + 0.13, fv0 + 0.13], [fu1 - 0.13, fv0 + 0.13], [fu0 + 0.13, fv1 - 0.13], [fu1 - 0.13, fv1 - 0.13], [0, fv0 + 0.1], [fu0 + 0.1, 0], [fu1 - 0.1, 0]];
  for (const [lu, lv] of lamps) lampPost(c, f, lu, lv, y0, 0.17, 0.052, rgb('#ffe9b8'), steel);

  const sites = heliostatMirrorSites(lot.r);
  const glass = [wc(rgb('#3a6f99')), wc(rgb('#4a82ab')), wc(rgb('#33658c'))];
  const edgeCol = wc(rgb('#c4ccd2'));
  detail(f, () => {
    // The field: each mirror on a post, leaning toward the receiver (outer rings lean more). A few catch the sun.
    for (const [i, mi] of sites.entries()) {
      const du = Math.cos(mi.ang), dv = Math.sin(mi.ang);
      const ym = y0 + 0.08;
      const tilt = 0.5 * Math.atan2(mi.R, RECEIVER_Y - ym);
      const k = 0.92 + lot.r(900 + mi.ring * 32 + i) * 0.16;
      const glint = lot.r(960 + i) < 0.14;
      const base = glint ? wc(rgb('#cfe8f8')) : shade(pick(glass, lot.r(990 + i)), k);
      f.box(s, mi.u, y0, mi.v, 0.018, ym - y0, 0.018, steel);
      mirrorSlab(f, m, mi.u, ym, mi.v, du, dv, tilt, 0.19, 0.11, 0.005, shade(base, glint ? 0.94 : 0.84), shade(base, glint ? 1.04 : 1.14), edgeCol);
    }
    // Tower details: flange rings, service door, riser pipe, tank bands and ladder
    for (let j = 1; j <= 2; j++) f.cyl(s, 0, ys[j] - 0.01, 0, rs[j] + 0.012, 0.02, concreteDark, 16);
    f.face(s, 0, 0, 0, 1, -0.035, 0.035, 0.058, 0.14, wc(rgb('#3b3f44')), 0, 0.2);
    strut(f, m, [0.215, 0.06, 0.03], [0.13, 1.37, 0.03], 0.016, 0.014, 0.016, pipe);
    for (const [tu, tv, r] of [[-1.56, -1.52, 0.17], [-1.4, -1.79, 0.12]] as const) f.cyl(s, tu, y0 + 0.13, tv, r + 0.006, 0.014, wc(rgb('#8f979d')), 16);
    // Power block louvres, a transformer radiator and fence posts
    for (let j = 0; j < 4; j++) f.box(s, 1.5 + j * 0.07, y0 + 0.2, -1.62, 0.04, 0.02, 0.1, wc(rgb('#a8a396')));
    for (const [pu, pv] of [[fu0, fv0], [fu1, fv0], [fu0, fv1], [fu1, fv1]] as const) f.box(m, pu, y0, pv, 0.02, 0.08, 0.02, steel);
  });

  // Far view: each ring of mirrors reads as one flat deep-blue band, glinting at the edges
  farOnly(f, () => {
    const bandCol = wc(rgb('#3f78a6'));
    const glintCol = wc(rgb('#8fc3e6'));
    for (const [ring, base] of MIRROR_RINGS.entries()) {
      const R = base + (lot.r(840 + ring) - 0.5) * 0.04;
      annulus(f, s, R - 0.1, R + 0.1, y0 + 0.075, 28, bandCol, inGate);
      annulus(f, s, R + 0.04, R + 0.1, y0 + 0.079, 28, glintCol, inGate);
    }
  });

  // Beams: two mirrors from each outer ring visibly throw light up to the receiver
  for (let ring = 1; ring <= 3; ring++) {
    const onRing = sites.filter((q) => q.ring === ring);
    if (!onRing.length) continue;
    for (let j = 0; j < (ring === 3 ? 2 : 1); j++) {
      const q = onRing[Math.floor(lot.r(880 + ring * 4 + j) * onRing.length) % onRing.length];
      const du = Math.cos(q.ang), dv = Math.sin(q.ang);
      lightBeam(c, [du * 0.15, RECEIVER_Y, dv * 0.15], [q.u, y0 + 0.13, q.v], 0.012, 0.008, rgb('#fff0c4'), 0.7);
    }
  }
}

/** Heliostat solar tower (4x4, arid land). */
export const buildHeliostatTower = keepColours(heliostatTower);

/* ------------------------------------------------------------------------------------------ */
/* Grid battery park                                                                           */
/* ------------------------------------------------------------------------------------------ */
const LED_GREEN = rgb('#7dffa8');
const LED_AMBER = rgb('#ffc766');
const LED_RED = rgb('#ff7a66');
/** The continuous cool-white edge light of a cabinet (blue-ish so the glow stays cool after the shader's warm mix). */
const LED_COOL = rgb('#7ab8ff');
const ACCENTS = ['#16b3a2', '#2f86e0', '#35c07a'].map(rgb);

function batteryPark(lot: Lot): void {
  const c = ctxOf(lot);
  const { g, s, m, e, wc, lit, tall, L, S } = c;
  const y0 = 0.008;
  // Value structure: light gravel apron and a pale concrete slab under the cabinets against a dark blacktop yard, so
  // the white cabinets and their coloured bands pop from the grass, the apron and the yard
  const gravel = wc(rgb('#a9a79d'));
  const slabCol = wc(rgb('#d2cfc4'));
  const blacktop = wc(rgb('#3a3d42'));
  const lane = wc(rgb('#4a4e53'));
  const fenceCol = wc(rgb('#8a9197'));
  const lineWhite = wc(rgb('#eceae0'));
  pad(g, -L + 0.03, -S + 0.03, L - 0.03, S - 0.03, gravel, 0, 0.008);

  // Perimeter fence; the gate is on the street side (g's -u end when the frame is turned, else the +v long wall)
  const fu0 = -L + 0.07, fu1 = L - 0.07, fv0 = -S + 0.07, fv1 = S - 0.07, fh = 0.055, th = 0.006;
  g.rbox(s, fu0, fv0, fu1, fv0 + th, y0, fh, fenceCol);
  g.rbox(s, fu1 - th, fv0, fu1, fv1, y0, fh, fenceCol);
  const ug = -1.27, gw = 0.13;
  if (tall) {
    g.rbox(s, fu0, fv1 - th, fu1, fv1, y0, fh, fenceCol);
    g.rbox(s, fu0, fv0, fu0 + th, -0.2, y0, fh, fenceCol);
    g.rbox(s, fu0, 0.2, fu0 + th, fv1, y0, fh, fenceCol);
  } else {
    g.rbox(s, fu0, fv1 - th, ug - gw, fv1, y0, fh, fenceCol);
    g.rbox(s, ug + gw, fv1 - th, fu1, fv1, y0, fh, fenceCol);
    g.rbox(s, fu0, fv0, fu0 + th, fv1, y0, fh, fenceCol);
  }

  // Dark blacktop yard inside the fence, a slightly lighter service aisle down the middle (with a lane to the gate when
  // it sits in the long wall), painted centre dashes and a stop line at the gate
  const yB = y0 + 0.0025, yL = y0 + 0.0055, yP = y0 + 0.0085;
  g.flat(s, fu0 + 0.012, fv0 + 0.012, fu1 - 0.012, fv1 - 0.012, yB, blacktop);
  g.flat(s, fu0 + 0.02, -0.2, 1.12, 0.2, yL, lane);
  if (!tall) g.flat(s, ug - 0.11, 0.2, ug + 0.11, fv1 - 0.012, yL, lane);
  else g.flat(s, fu0 + 0.012, -0.2, fu0 + 0.02, 0.2, yL, lane);
  detail(g, () => {
    for (let j = 0; j < 8; j++) g.flat(s, -0.95 + j * 0.27, -0.008, -0.95 + j * 0.27 + 0.14, 0.008, yP, lineWhite);
    if (!tall) g.flat(s, ug - 0.1, fv1 - 0.2, ug + 0.1, fv1 - 0.185, yP, lineWhite);
  });

  // Two rows of battery cabinets on concrete slabs, an inverter skid behind each, a cable trench between
  const whites = ['#f3f6f7', '#e9eff1', '#dfe8ec', '#eef1ee'].map(rgb);
  const accentRaw = pick(ACCENTS, lot.r(1090));
  const accent = wc(accentRaw);
  const stripe = wc(shade(accentRaw, 0.92));
  const skidCol = wc(rgb('#cfd5d8'));
  const dark = wc(rgb('#33373c'));
  const plinthCol = wc(rgb('#586068'));
  const slabTop = y0 + 0.006;
  const hvac = wc(rgb('#aeb3b7'));
  const trench = wc(rgb('#858a91'));
  const cw = 0.38, chh = 0.23, cd = 0.21;
  for (const sv of [-1, 1]) {
    g.rbox(s, -1.12, sv * 0.42 - 0.175, 1.12, sv * 0.42 + 0.175, y0, 0.006, slabCol);
    g.flat(s, -1.12, sv * 0.62 - 0.021, 1.12, sv * 0.62 + 0.021, yL, trench);
    detail(g, () => {
      for (let j = 0; j < 14; j++) g.flat(s, -1.1 + j * 0.17, sv * 0.62 - 0.021, -1.1 + j * 0.17 + 0.008, sv * 0.62 + 0.021, yP, dark);
    });
    for (let i = 0; i < 5; i++) {
      const idx = i + (sv > 0 ? 5 : 0);
      const cu = -0.88 + i * 0.44;
      const cv = sv * 0.42;
      const body = wc(pick(whites, lot.r(1000 + idx)));
      g.box(m, cu, slabTop, cv, cw, chh, cd, body, { top: shade(body, 1.06) });
      g.box(s, cu, slabTop, cv, cw + 0.006, 0.022, cd + 0.006, plinthCol);
      // Accent band on both long faces, a state-of-charge bar and a continuous edge light under the roof
      const charge = 1 + Math.floor(lot.r(1300 + idx) * 5);
      for (const nv of [-1, 1]) {
        const fvv = cv + nv * (cd / 2);
        g.face(s, cu, fvv, 0, nv, -cw / 2, cw / 2, slabTop + 0.06, slabTop + 0.13, accent, 0, 0.003);
        g.face(s, cu, fvv, 0, nv, -cw / 2, cw / 2, slabTop + 0.13, slabTop + 0.137, stripe, 0, 0.003);
        if (lit > 0) {
          g.face(e, cu, fvv, 0, nv, -0.16, 0.16, slabTop + 0.19, slabTop + 0.218, LED_COOL, 0.84, 0.003);
          for (let j = 0; j < 5; j++) {
            const d = lot.r(1100 + idx * 6 + j + (nv > 0 ? 3 : 0));
            const on = j < charge;
            const led = !on ? LED_GREEN : d < 0.8 ? LED_GREEN : d < 0.94 ? LED_AMBER : LED_RED;
            const tc = (j - 2) * 0.062;
            // charged cells are bright, empty ones dark (still part of the cabinet, never glowing)
            if (on) g.face(e, cu, fvv, 0, nv, tc - 0.024, tc + 0.024, slabTop + 0.147, slabTop + 0.178, led, 0.86, 0.003);
          }
        } else {
          g.face(s, cu, fvv, 0, nv, -0.16, 0.16, slabTop + 0.19, slabTop + 0.218, shade(body, 0.72), 0, 0.003);
        }
      }
      g.box(m, cu, slabTop + chh, cv, cw * 0.8, 0.008, 0.07, stripe);
      detail(g, () => {
        for (const ho of [-0.1, 0.1]) g.box(m, cu + ho, slabTop + chh + 0.007, cv + sv * 0.05, 0.07, 0.03, 0.08, hvac);
        // door seams
        for (const nv of [-1, 1]) for (const tt of [-0.06, 0.06]) g.face(s, cu, cv + nv * (cd / 2), 0, nv, tt - 0.003, tt + 0.003, slabTop + 0.025, slabTop + 0.185, shade(body, 0.7), 0, 0.004);
      });
      // Inverter skid behind the cabinet: louvre slats and a cooling fan on top
      const sk = sv * 0.72;
      g.box(m, cu, y0, sk, 0.3, 0.14, 0.12, skidCol, { top: shade(skidCol, 1.06) });
      if (lit > 0) g.face(e, cu, sk - sv * 0.06, 0, -sv, -0.025, 0.025, y0 + 0.095, y0 + 0.122, LED_GREEN, 0.86, 0.003);
      detail(g, () => {
        for (let j = 0; j < 3; j++) g.face(s, cu, sk + sv * 0.06, 0, sv, -0.11, 0.11, y0 + 0.035 + j * 0.03, y0 + 0.047 + j * 0.03, dark, 0, 0.003);
        g.cyl(s, cu, y0 + 0.14, sk, 0.042, 0.012, dark, 8);
      });
    }
  }

  // Far view: each row's roofs read as one white block with a teal / blue / green stripe down it
  farOnly(g, () => {
    for (const sv of [-1, 1]) g.flat(s, -1.07, sv * 0.42 - 0.025, 1.07, sv * 0.42 + 0.025, slabTop + chh + 0.009, accent);
  });

  // Transformer at the east end in a concrete bund (gravel bed inside the kerb): tank, conservator, three bushings,
  // radiator fins; switchgear beside it. A steel H-frame gantry stands over it with three insulator strings: the
  // tallest thing in the yard.
  const tc = wc(rgb('#9aaab3'));
  const bund = wc(rgb('#cdc9bd'));
  const bed = wc(rgb('#6d716f'));
  const tu = 1.26;
  g.flat(s, tu - 0.125, -0.595, tu + 0.125, -0.175, yL, bed);
  for (const [bu0, bv0, bu1, bv1] of [[tu - 0.14, -0.61, tu + 0.14, -0.595], [tu - 0.14, -0.175, tu + 0.14, -0.16], [tu - 0.14, -0.61, tu - 0.125, -0.16], [tu + 0.125, -0.61, tu + 0.14, -0.16]] as const) {
    g.rbox(s, bu0, bv0, bu1, bv1, y0, 0.03, bund, { top: shade(bund, 1.08) });
  }
  g.box(m, tu, yL, -0.38, 0.2, 0.15, 0.16, tc, { top: wc(rgb('#b4c3cb')) });
  g.hcylU(s, tu - 0.09, tu + 0.09, -0.38, yL + 0.15 + 0.03, 0.026, wc(rgb('#7c8a92')), 8, true);
  for (const bv of [-0.05, 0, 0.05]) g.cyl(s, tu, yL + 0.15, -0.38 + bv, 0.011, 0.075, wc(rgb('#efe6d2')), 6, 0.007);
  g.box(m, tu, y0, 0.42, 0.2, 0.14, 0.18, wc(rgb('#b9c2c6')), { top: wc(rgb('#d2d9dc')) });
  if (lit > 0) g.box(e, tu, y0 + 0.085, 0.42 - 0.09 - 0.003, 0.05, 0.02, 0.006, LED_GREEN, { e: 0.86 });
  const steelCol = wc(rgb('#8f969c'));
  for (const gu of [tu - 0.11, tu + 0.11]) {
    g.box(m, gu, y0, -0.64, 0.028, 0.46, 0.028, steelCol);
    detail(g, () => strut(g, m, [gu, y0 + 0.02, -0.64], [gu + (gu < tu ? 0.06 : -0.06), y0 + 0.4, -0.64], 0.01, 0.01, 0.01, steelCol));
  }
  g.box(m, tu, y0 + 0.44, -0.64, 0.28, 0.022, 0.026, steelCol);
  for (const iu of [tu - 0.08, tu, tu + 0.08]) {
    g.cyl(m, iu, y0 + 0.37, -0.64, 0.012, 0.073, wc(rgb('#e8e2d2')), 6, 0.01);
    detail(g, () => strut(g, m, [iu, y0 + 0.37, -0.64], [tu, yL + 0.225, -0.38 + (iu - tu) * 0.625], 0.006, 0.006, 0.006, wc(rgb('#444a50'))));
  }
  detail(g, () => {
    for (let j = 0; j < 4; j++) g.box(m, tu + 0.115, y0 + 0.02, -0.38 + (j - 1.5) * 0.034, 0.014, 0.1, 0.014, wc(rgb('#64737b')));
    g.box(m, tu, y0 + 0.14, 0.42, 0.06, 0.03, 0.06, hvac);
  });

  // Control cabin at the west end with a lit window band, a roof unit and a mast
  const cab = wc(rgb('#e0dccf'));
  g.box(m, -1.26, y0, -0.56, 0.3, 0.17, 0.3, cab, { top: shade(cab, 1.06) });
  g.box(s, -1.26, y0 + 0.17, -0.56, 0.32, 0.012, 0.32, wc(rgb('#7f858b')));
  if (lit > 0) {
    for (const [wu, wv, nu, nv] of [[-1.26, -0.56 + 0.15, 0, 1], [-1.26, -0.56 - 0.15, 0, -1], [-1.26 + 0.15, -0.56, 1, 0]] as const) {
      g.face(e, wu, wv, nu, nv, -0.11, 0.11, y0 + 0.085, y0 + 0.135, rgb('#ffd7a0'), 0.72, 0.003);
    }
  }
  detail(g, () => {
    g.face(s, -1.26, -0.56 + 0.15, 0, 1, -0.05, 0.05, y0, y0 + 0.09, dark, 0, 0.003);
    g.box(m, -1.3, y0 + 0.182, -0.56, 0.07, 0.03, 0.09, hvac);
    g.cyl(m, -1.18, y0 + 0.182, -0.66, 0.004, 0.16, steelCol, 5);
    // parking bays in front of the cabin
    for (let j = 0; j < 3; j++) g.flat(s, -1.4 + j * 0.1 - 0.004, -0.4, -1.4 + j * 0.1 + 0.004, -0.2, yP, lineWhite);
    // corner fence posts
    const corners: ReadonlyArray<readonly [number, number]> = [[fu0, fv0], [fu1, fv0], [fu1, fv1], [fu0, fv1]];
    for (const [pu, pv] of corners) g.box(m, pu, y0, pv, 0.016, 0.085, 0.016, fenceCol);
  });

  // Yard lamps: corners and the middle of both long walls. The heads glow cool white at night (steady 2.75) and are what
  // outlines the park in the dark.
  const lampCol = rgb('#dbeaff');
  const lampSpots: Array<[number, number]> = [[fu0 + 0.1, fv0 + 0.1], [fu1 - 0.1, fv0 + 0.1], [fu0 + 0.1, fv1 - 0.1], [fu1 - 0.1, fv1 - 0.1], [0, fv0 + 0.1], [0, fv1 - 0.1]];
  for (const [lu, lv] of lampSpots) lampPost(c, g, lu, lv, y0, 0.27, 0.046, lampCol, fenceCol);
}

/** Grid battery park (3x2). */
export const buildBatteryPark = keepColours(batteryPark);
