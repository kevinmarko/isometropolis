/**
 * AD5 round 6 (docs/features/building-variety.md): alternative designs for the power_plant StructureType. Lives in
 * its own file so industrial.ts keeps its era-branched base buildPowerPlant; registry.ts picks a design per lot with
 * a stable hash and keeps the base design part of the time so cities differ.
 *
 *  gasworks      (era 2–3): brick retort house with glowing stoking doors, column-guided telescopic gasholders,
 *                           round brick chimney, coke heaps and coal wagons on bigger lots
 *  coal station  (era 3–4): turbine hall + taller boiler house, twin slender chimneys, coal stockyard with a
 *                           conveyor gallery up into the boiler house, hyperbolic cooling towers on 2-tile lots
 *  gas peaker    (era 4–5): 2–4 gas-turbine units in clad enclosures with intake filter houses and exhaust stacks,
 *                           transformer bay, control building; on deep lots HRSGs and an air-cooled condenser deck
 *  solar farm    (era 4–5): rows of tilted PV tables on racking, inverter cabins on a service spine, substation
 *                           corner, perimeter fence
 *  wind farm     (era 5):   1–4 three-blade turbines (static rotors facing world +X), gravel service tracks, switch
 *                           house, hedged pasture
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0 or
 * the lot is abandoned / damaged; every design keeps an e >= 1 light outside detail() (aviation beacons, yard
 * floodlights, furnace doors) so it still reads at far zoom at night.
 */
import type { GeoBatch } from '../geoKit.ts';
import {
  BEACON,
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  container,
  detail,
  fence,
  hvac,
  lampPost,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  rgb,
  rowYs,
  shade,
  tintCol,
  weatherCol,
  windowRows,
} from './kit.ts';
import { lorry, plume, propFenceRun, wallDownpipe, wallPipe, wallRef } from './industrial.ts';

interface Ctx {
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 31,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Local geometry helpers (all in frame-local u, y, v so they survive the 4 lot rotations)     */
/* ------------------------------------------------------------------------------------------ */
type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/**
 * Box along the segment a→b (local u, y, v): cross-section `w` along `side` (default: horizontal, perpendicular to
 * the segment) tapering w0→w1, and `t` along the third axis. Used for conveyor galleries, braces and blades.
 */
function strut(f: Frame, bat: GeoBatch, a: V3, b: V3, w0: number, w1: number, t: number, col: RGB, side?: V3): void {
  const d = norm(sub(b, a));
  let p: V3 = side ?? cross(d, [0, 1, 0]);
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

/** Surface of revolution through rings (ys[k], rs[k]); band k gets cols[k]. Open at both ends. */
function lathe(f: Frame, bat: GeoBatch, u: number, v: number, ys: number[], rs: number[], cols: RGB[], seg: number): void {
  const pt = (r: number, a: number, y: number): V3 => [u + Math.cos(a) * r, y, v + Math.sin(a) * r];
  for (let k = 0; k + 1 < ys.length; k++) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      f.quad(bat, pt(rs[k], a0, ys[k]), pt(rs[k + 1], a0, ys[k + 1]), pt(rs[k + 1], a1, ys[k + 1]), pt(rs[k], a1, ys[k]), cols[k]);
    }
  }
}

/** Upward-facing disc (triangle fan) at height y. */
function disc(f: Frame, bat: GeoBatch, u: number, v: number, y: number, r: number, col: RGB, seg: number): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    f.tri(bat, [u, y, v], [u + Math.cos(a1) * r, y, v + Math.sin(a1) * r], [u + Math.cos(a0) * r, y, v + Math.sin(a0) * r], col);
  }
}

/** Open n-gon girder band (outer, inner and top faces) with its vertices at angles 2πk/n. */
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

/** Stockpile with a ridge along its long axis and hipped ends (2 slopes + 2 end triangles). */
function pile(f: Frame, bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB): void {
  const lit = shade(col, 1.18), dim = shade(col, 0.82);
  if (u1 - u0 >= v1 - v0) {
    const vm = (v0 + v1) / 2;
    const ins = Math.min((v1 - v0) / 2, (u1 - u0) / 2 - 0.015);
    const ra: V3 = [u0 + ins, y + h, vm], rb: V3 = [u1 - ins, y + h, vm];
    f.quad(bat, [u0, y, v1], [u1, y, v1], rb, ra, lit);
    f.quad(bat, [u1, y, v0], [u0, y, v0], ra, rb, dim);
    f.tri(bat, [u1, y, v1], [u1, y, v0], rb, col);
    f.tri(bat, [u0, y, v0], [u0, y, v1], ra, col);
  } else {
    const um = (u0 + u1) / 2;
    const ins = Math.min((u1 - u0) / 2, (v1 - v0) / 2 - 0.015);
    const ra: V3 = [um, y + h, v0 + ins], rb: V3 = [um, y + h, v1 - ins];
    f.quad(bat, [u1, y, v1], [u1, y, v0], ra, rb, col);
    f.quad(bat, [u0, y, v0], [u0, y, v1], rb, ra, dim);
    f.tri(bat, [u0, y, v1], [u1, y, v1], rb, lit);
    f.tri(bat, [u1, y, v0], [u0, y, v0], ra, col);
  }
}

/** Yard floodlight mast: thin pole (near-only) and a steady industrial lamp (e = 2.78). */
function yardMast(f: Frame, u: number, v: number, y: number, h: number, lit: number): void {
  if (lit <= 0) return;
  detail(f, () => f.cyl(f.b.m, u, y, v, 0.006, h, P.steel, 5));
  f.box(f.b.e, u, y + h, v, 0.03, 0.012, 0.03, rgb('#fff1c9'), { e: 2.78 });
}

/** Red aviation light (pure red e = 3.85, kept in the far view) on top of a stack, tower or nacelle. */
function aviationLight(f: Frame, u: number, v: number, y: number, lit: number, s = 0.016): void {
  if (lit > 0) f.box(f.b.e, u, y, v, s, s * 0.8, s, BEACON, { e: 3.85 });
}

const GRAVEL = rgb('#b8b0a0');

/* ------------------------------------------------------------------------------------------ */
/* Gasworks                                                                                    */
/* ------------------------------------------------------------------------------------------ */
const GAS_BRICK: RGB[] = ['#94402f', '#a65238', '#86402f', '#9c5a40'].map(rgb);
const HOLDER_TANK: RGB[] = ['#4f6b55', '#6e3a2c', '#5a6470', '#7a6a4a'].map(rgb);
const HOLDER_FRAME: RGB[] = ['#2f3a40', '#4a2e2a', '#3c4a3c'].map(rgb);
const CINDER = rgb('#6d6860');
const COKE = rgb('#3b3a39');
const FURNACE = rgb('#ff9a3c');

/**
 * Column-guided telescopic gasholder: brick water-tank ring, two telescoping lifts (height = how full it is) with a
 * shallow crown, inside an octagonal guide frame of iron columns tied by two girder rings, lattice braces near-only.
 */
function gasholder(c: Ctx, u: number, v: number, Rf: number, y0: number, fill: number, tank: RGB, frameCol: RGB, baseCol: RGB): void {
  const { f, s, m } = c;
  const R = Rf / 1.13;
  const Hf = Rf * 1.45 + 0.08;
  const seg = 12, n = 8;
  f.cyl(s, u, y0, v, R * 1.05, 0.03, baseCol, seg, R * 1.05, shade(baseCol, 0.8));
  const yb = y0 + 0.03;
  const tH = Math.max(0.06, (Hf - 0.06) * fill);
  const h1 = tH * 0.55, h2 = tH - h1;
  f.cyl(s, u, yb, v, R, h1, tank, seg, R, shade(tank, 0.85));
  detail(f, () => f.cyl(m, u, yb + h1 - 0.008, v, R * 1.02, 0.012, shade(tank, 0.7), seg));
  const t2 = shade(tank, 1.06);
  f.cyl(s, u, yb + h1, v, R * 0.93, h2, t2, seg, R * 0.93, t2);
  f.dome(s, u, yb + tH, v, R * 0.93, shade(tank, 0.92), seg, 2, 0.12);
  // guide frame: 8 columns, top and middle girder rings (columns poke above the top ring)
  const yTop = y0 + Hf;
  const yMid = y0 + Hf * 0.52;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    f.box(m, u + Math.cos(a) * Rf, y0, v + Math.sin(a) * Rf, 0.016, Hf + 0.008, 0.016, frameCol);
  }
  ringBand(f, m, u, v, Rf, yTop - 0.014, 0.014, 0.01, n, frameCol);
  ringBand(f, m, u, v, Rf, yMid, 0.012, 0.01, n, frameCol);
  detail(f, () => {
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
      const P0 = (a: number, y: number): V3 => [u + Math.cos(a) * Rf, y, v + Math.sin(a) * Rf];
      const up = k % 2 === 0;
      strut(f, m, P0(a0, up ? y0 + 0.035 : yMid), P0(a1, up ? yMid : y0 + 0.035), 0.005, 0.005, 0.005, frameCol);
      strut(f, m, P0(a0, up ? yMid + 0.012 : yTop - 0.014), P0(a1, up ? yTop - 0.014 : yMid + 0.012), 0.005, 0.005, 0.005, frameCol);
    }
  });
}

/**
 * Town gasworks: a long brick retort house on the street with tall windows, a louvred ridge lantern and a row of
 * stoking doors that glow at night, a round brick chimney at its end, and one or two column-guided gasholders in
 * the back yard (risen or sunk by a per-lot fill level; sunk when derelict). Wide lots add an exhauster house and
 * coke heaps; deep lots a second holder, or a coal siding with wagons.
 */
export function buildGasworks(lot: Lot): void {
  const c = ctx(lot, 97);
  const { f, s, m, boarded, lit, wc, seed } = c;
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? CINDER : P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const brick = wc(tintCol(lot, pick(GAS_BRICK, r(601)), 602, 0.85));
  const stone = wc(P.limestone[2]);
  const slate = wc(P.slate);

  // retort house along the street, chimney beside its -u gable
  const rv1 = hv - 0.12, rv0 = rv1 - 0.28;
  const ru0 = -hu + 0.17, ru1 = Math.min(hu - 0.07, ru0 + 0.95);
  const H = 0.15 + (lot.level >= 3 ? 0.03 : 0);
  const base = plinth(f, ru0, rv0, ru1, rv1, y0, 0.02, shade(stone, 0.85), 0.005);
  f.rbox(s, ru0, rv0, ru1, rv1, base, H - 0.02, brick);
  const wy = base + 0.045;
  const bays = Math.max(4, Math.round((ru1 - ru0) / 0.1));
  for (const d of [0, 2]) {
    windowRows(f, ru0, rv0, ru1, rv1, d, [wy], seed + d, { bays, wFrac: 0.4, winH: H * 0.5, lit: lit * 0.5, sill: stone, noFloors: true });
  }
  // stoking doors under the street windows: steady furnace glow at night (e = 2.75, kept in the far view)
  const bw = (ru1 - ru0) / bays;
  for (let i = 0; i < bays; i++) {
    const t = -(ru1 - ru0) / 2 + (i + 0.5) * bw;
    const on = lit > 0;
    f.face(on ? f.b.e : s, (ru0 + ru1) / 2, rv1, 0, 1, t - bw * 0.16, t + bw * 0.16, base + 0.004, base + 0.03, on ? FURNACE : wc(P.steelDark), on ? 2.75 : 0, 0.005);
  }
  // cart door in the +u gable
  f.face(s, ru1, (rv0 + rv1) / 2, 1, 0, -0.04, 0.04, y0, base + 0.085, wc(P.timber), 0, 0.004);
  const ridge = pitchedRoof(f, ru0, rv0, ru1, rv1, base + H - 0.02, 0.085, slate, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: brick, trim: shade(brick, 0.75) });
  // louvred ridge lantern
  const vm = (rv0 + rv1) / 2;
  const lu0 = ru0 + 0.08, lu1 = ru1 - 0.08;
  if (lu1 - lu0 > 0.12) {
    const ly = ridge - 0.03;
    f.rbox(s, lu0, vm - 0.026, lu1, vm + 0.026, ly, 0.045, wc(rgb('#6a625a')));
    pitchedRoof(f, lu0, vm - 0.026, lu1, vm + 0.026, ly + 0.045, 0.022, slate, { kind: 'gable', ridgeU: true, overhang: 0.008 });
    detail(f, () => {
      for (const d of [0, 2]) {
        const nv = d === 0 ? 1 : -1;
        for (const yy of [0.012, 0.026]) f.face(s, (lu0 + lu1) / 2, vm + nv * 0.026, 0, nv, -(lu1 - lu0) / 2 + 0.01, (lu1 - lu0) / 2 - 0.01, ly + yy, ly + yy + 0.006, rgb('#3a3632'), 0, 0.003);
      }
    });
  }

  // round brick chimney beside the -u gable, smoking while the works runs
  const cu = -hu + 0.1, cvv = vm;
  const chimH = 0.46 + (era >= 3 ? 0.06 : 0);
  f.box(s, cu, y0, cvv, 0.08, 0.05, 0.08, shade(stone, 0.95), { top: shade(stone, 1.05) });
  f.cyl(s, cu, y0 + 0.05, cvv, 0.034, chimH, brick, 10, 0.022);
  detail(f, () => f.cyl(s, cu, y0 + 0.05 + chimH, cvv, 0.027, 0.012, shade(brick, 0.7), 10));
  if (!boarded) plume(f, cu, y0 + 0.062 + chimH, cvv, 0.035, 3, rgb('#bdb8ae'));

  // gasholders in the back yard
  const bv0 = -hv + 0.05, bv1 = rv0 - 0.03;
  const W = 2 * hu - 0.1, D = bv1 - bv0;
  const cols = hu >= 0.9 ? 2 : 1;
  const rows = cols === 1 && D >= 1.1 ? 2 : 1;
  const Rf = Math.min(0.34, W / cols / 2, D / rows / 2) - 0.015;
  const tank = wc(pick(HOLDER_TANK, r(603)));
  const frameCol = wc(pick(HOLDER_FRAME, r(604)));
  const baseCol = wc(shade(brick, 0.9));
  let k = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const sc = k === 0 ? 1 : 0.78 + r(605) * 0.12;
      const R = Rf * sc;
      const gu = -hu + 0.05 + (j + 0.5) * (W / cols);
      const gv = rows === 1 ? bv0 + Rf + 0.012 : bv0 + (i + 0.5) * (D / rows);
      const fill = boarded ? 0.22 : 0.45 + r(606 + k) * 0.45;
      gasholder(c, gu, gv, R, y0, fill, k === 0 ? tank : shade(tank, 0.92), frameCol, baseCol);
      // elevated gas main linking holder back to the retort house + vertical condenser scrubber
      detail(f, () => {
        f.hcylV(m, gv + R * 0.9, rv0, gu, y0 + 0.085, 0.011, frameCol, 6, false);
        f.cyl(m, gu + R * 0.25, y0, rv0 - 0.025, 0.018, 0.13, P.steelDark, 6);
      });
      k++;
    }
  }
  // spare middle yard on deep single-row lots: coal siding with wagons, coke heaps
  const midV0 = bv0 + 2 * Rf + 0.06, midV1 = bv1;
  if (rows === 1 && midV1 - midV0 > 0.2) {
    const sv = (midV0 + midV1) / 2;
    detail(f, () => {
      for (const dv of [-0.012, 0.012]) f.box(m, 0, y0, sv + dv, 2 * hu - 0.14, 0.004, 0.005, P.steel);
    });
    if (!boarded) {
      for (let i = 0; i < 3; i++) {
        const wu = -hu + 0.2 + i * 0.16;
        const col = wc(pick([rgb('#4a3a2e'), rgb('#5a4a3a'), rgb('#3f3a36')], r(607 + i)));
        f.box(s, wu, y0 + 0.01, sv, 0.13, 0.045, 0.05, col, { top: wc(COKE) });
      }
    }
    for (let i = 0; i < 2; i++) f.cyl(s, hu - 0.2 - i * 0.2, y0, sv + (i ? 0.06 : -0.04), 0.075, 0.06, wc(COKE), 7, 0);
  }
  // wide lots: exhauster house and coke heaps in front of the gasholders, beside the retort house
  if (hu - 0.07 - ru1 > 0.3) {
    const eu0 = ru1 + 0.1, eu1 = Math.min(hu - 0.08, eu0 + 0.26), ev0 = rv0 + 0.05, ev1 = rv1 - 0.03;
    f.rbox(s, eu0, ev0, eu1, ev1, y0, 0.1, brick);
    windowRows(f, eu0, ev0, eu1, ev1, 0, [y0 + 0.03], seed + 5, { bays: 2, wFrac: 0.45, winH: 0.05, lit: lit * 0.6, sill: stone, noFloors: true });
    pitchedRoof(f, eu0, ev0, eu1, ev1, y0 + 0.1, 0.05, slate, { kind: 'gable', ridgeU: false, overhang: 0.01, gableWall: brick });
    if (hu - 0.08 - eu1 > 0.14) f.cyl(s, (eu1 + hu - 0.08) / 2, y0, (ev0 + ev1) / 2, 0.065, 0.055, wc(COKE), 7, 0);
  }

  // yard: lorry (motor age) or barrels, gate lamp
  if (!boarded) {
    if (era >= 3) lorry(f, hu - 0.16, hv - 0.07, y0, true, wc(rgb('#3f5a48')), wc(P.red));
    else detail(f, () => {
      for (let i = 0; i < 3; i++) f.cyl(s, hu - 0.12 - i * 0.03, y0, hv - 0.07, 0.012, 0.03, wc(P.wood), 6);
    });
  }
  yardMast(f, -hu + 0.05, hv - 0.05, y0, 0.11, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Coal-fired power station                                                                    */
/* ------------------------------------------------------------------------------------------ */
const COAL_BRICK: RGB[] = ['#8e4a36', '#9a5a42', '#7f4434', '#a0644a'].map(rgb);
const STATION_CLAD: RGB[] = ['#a8b4ba', '#b98a6a', '#c2b6a0', '#8ea2b0'].map(rgb);
const COAL = rgb('#2b2a2b');
const COOLING = rgb('#cfcac0');

/** Hyperbolic cooling tower: dark leg gap at the base, curved shell, dark open top; optional steam plume. */
function coolingTower(c: Ctx, u: number, v: number, R: number, y0: number, steam: boolean, puffs = 3): void {
  const { f, s, wc } = c;
  const seg = 14;
  const H = R * 2.3;
  const shell = wc(COOLING);
  f.cyl(s, u, y0, v, R * 1.07, 0.012, wc(P.concrete[2]), seg, R * 1.07, shade(wc(P.concrete[2]), 0.92));
  const yb = y0 + 0.012;
  lathe(f, s, u, v, [yb, yb + 0.022], [R * 0.96, R * 0.94], [rgb('#3a3936')], seg);
  const ts = [0, 0.25, 0.5, 0.75, 1];
  const rs = [1, 0.84, 0.71, 0.64, 0.67].map((k) => k * R);
  const ys = ts.map((t) => yb + 0.022 + t * (H - 0.022));
  lathe(f, s, u, v, ys, rs, [shade(shell, 0.97), shell, shade(shell, 1.03), shade(shell, 1.05)], seg);
  disc(f, s, u, v, ys[4], rs[4], rgb('#3f3e3b'), seg);
  if (steam) plume(f, u, ys[4] + 0.01, v, Math.min(0.07, R * 0.26), puffs, rgb('#eceae4'));
}

/**
 * Coal-fired station: a long turbine hall on the street (brick with tall windows and a barrel roof up to era 3,
 * grey cladding with ribbon windows after), a taller boiler house behind it, two slender chimneys with aviation
 * lights, a coal stockyard on the side with a conveyor gallery climbing into the boiler house, and hyperbolic
 * cooling towers when the lot is two tiles long.
 */
export function buildCoalStation(lot: Lot): void {
  const c = ctx(lot, 101);
  const { f, s, m, boarded, lit, wc, seed } = c;
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a99f8b')), 0, 0.008);
  const y0 = 0.008;
  const wide = hu >= 0.9, deep = hv >= 0.9;
  const brickEra = era <= 3;
  const wall = brickEra ? wc(tintCol(lot, pick(COAL_BRICK, r(611)), 612, 0.85)) : wc(pick(STATION_CLAD, r(611)));
  const trim = brickEra ? wc(P.limestone[1]) : wc(shade(P.concrete[2], 1.05));
  const roofCol = wc(brickEra ? P.slate : P.flatRoof[0]);

  // turbine hall (street) + boiler house (behind, taller)
  const u0 = -hu + 0.07, u1 = u0 + (wide ? 0.86 : 0.54);
  const v1 = hv - 0.14, tv0 = v1 - (deep ? 0.36 : 0.26), bv0 = tv0 - (deep ? 0.34 : 0.26);
  const Ht = 0.17, Hb = wide || deep ? 0.42 : 0.36;
  f.rbox(s, u0, tv0, u1, v1, y0, Ht, wall, { top: roofCol });
  const tw = u1 - u0;
  if (brickEra) {
    for (const d of [0, 1, 3]) {
      const width = d === 0 ? tw : v1 - tv0;
      windowRows(f, u0, tv0, u1, v1, d, [y0 + 0.035], seed + d, { bays: Math.max(2, Math.round(width / 0.085)), wFrac: 0.5, winH: Ht * 0.62, lit: lit * 0.6, sill: trim, noFloors: true });
    }
    f.barrelU(s, u0, u1, tv0, v1, y0 + Ht, 0.045, roofCol, 8, 0, shade(wall, 0.92));
  } else {
    for (const d of [0, 1, 3]) {
      const width = d === 0 ? tw : v1 - tv0;
      windowRows(f, u0, tv0, u1, v1, d, [y0 + Ht * 0.55], seed + d, { bays: Math.max(2, Math.round(width / 0.06)), wFrac: 0.9, winH: Ht * 0.22, lit: lit * 0.6, office: true, noFloors: true });
    }
    parapet(f, u0, tv0, u1, v1, y0 + Ht, 0.014, 0.01, trim);
  }
  // entrance and control-room bay on the street face
  f.face(s, u0 + tw * 0.2, v1, 0, 1, -0.03, 0.03, y0, y0 + 0.07, wc(P.door), 0, 0.006);

  const bu0 = u0 + 0.015, bu1 = u1 - 0.015;
  f.rbox(s, bu0, bv0, bu1, tv0, y0, Hb, shade(wall, 0.95), { top: roofCol });
  const bwid = bu1 - bu0;
  for (const d of [1, 2, 3]) {
    const width = d === 2 ? bwid : tv0 - bv0;
    windowRows(f, bu0, bv0, bu1, tv0, d, [y0 + 0.05], seed + 10 + d, { bays: Math.max(2, Math.round(width / 0.075)), wFrac: 0.28, winH: Hb - 0.11, lit: lit * 0.5, col: brickEra ? undefined : rgb('#5c6b78'), noFloors: true });
  }
  windowRows(f, bu0, bv0, bu1, tv0, 0, [y0 + Ht + 0.07], seed + 10, { bays: Math.max(2, Math.round(bwid / 0.075)), wFrac: 0.28, winH: Hb - Ht - 0.11, lit: lit * 0.5, noFloors: true });
  parapet(f, bu0, bv0, bu1, tv0, y0 + Hb, 0.014, 0.01, trim);
  hvac(f, bu0 + bwid * 0.3, (bv0 + tv0) / 2, y0 + Hb, 0.07, 0.06, 0.03);
  detail(f, () => {
    // boiler-house roof penthouse & de-aerator drum + turbine-hall roof monitor
    f.rbox(s, bu0 + bwid * 0.56, bv0 + 0.04, bu1 - 0.04, tv0 - 0.04, y0 + Hb, 0.048, shade(wall, 0.9), { top: roofCol });
    f.hcylU(m, bu0 + 0.04, bu0 + bwid * 0.45, tv0 - 0.05, y0 + Hb + 0.022, 0.016, P.steel, 7, true);
    if (!brickEra) {
      f.rbox(s, u0 + 0.08, (tv0 + v1) * 0.5 - 0.026, u1 - 0.08, (tv0 + v1) * 0.5 + 0.026, y0 + Ht, 0.026, shade(wall, 0.88), { top: trim });
    }
  });

  // twin chimneys behind the boiler house, flue ducts, aviation lights
  const cv = bv0 - 0.085;
  const Hc = wide || deep ? 0.84 : 0.72;
  const stackCol = brickEra ? shade(wall, 0.92) : wc(P.concrete[0]);
  for (const k of [0.28, 0.72]) {
    const cu = u0 + tw * k;
    f.box(s, cu, y0, cv, 0.075, 0.04, 0.075, wc(P.concrete[2]));
    f.cyl(s, cu, y0 + 0.04, cv, 0.034, Hc, stackCol, 10, 0.024);
    f.cyl(s, cu, y0 + 0.04 + Hc - 0.035, cv, 0.0262, 0.036, wc(rgb('#3a3634')), 10, 0.0255, rgb('#24221f'));
    f.rbox(s, cu - 0.018, cv + 0.02, cu + 0.018, bv0 + 0.006, y0 + 0.18, 0.04, wc(shade(P.steelDark, 1.1)));
    detail(f, () => f.cyl(m, cu, y0 + 0.04 + Hc * 0.6, cv, 0.031, 0.008, P.steelDark, 10));
    aviationLight(f, cu, cv, y0 + 0.04 + Hc + 0.001, lit);
    if (!boarded) plume(f, cu, y0 + 0.05 + Hc, cv, 0.04, 3, rgb('#d6d3cc'));
  }

  // cooling towers: at the +u end on wide-only lots, in the back yard on deep lots
  const towers: [number, number, number][] = [];
  if (deep) {
    const tv = (-hv + 0.04 + cv - 0.1) / 2;
    const R = Math.min(0.3, (cv - 0.1 - (-hv + 0.04)) / 2 / 1.07, (wide ? hu / 2 : hu) - 0.08);
    if (wide) towers.push([-hu / 2, tv, R], [hu / 2, tv, R * 0.94]);
    else towers.push([0, tv, R]);
  } else if (wide) {
    const R = Math.min(0.27, hv - 0.08);
    towers.push([hu - 0.34, 0, R]);
  }
  for (const [tu, tv, R] of towers) coolingTower(c, tu, tv, R, y0, !boarded, wide && deep ? 2 : 3);

  // coal stockyard on the +u side with a conveyor gallery into the boiler house
  const yu0 = u1 + 0.07;
  const yu1 = wide && !deep ? hu - 0.7 : hu - 0.06;
  const yv0 = deep ? cv - 0.06 : -hv + 0.07, yv1 = v1;
  if (yu1 - yu0 > 0.16) {
    const coal = wc(COAL);
    const along = yv1 - yv0 >= yu1 - yu0;
    const cross0 = along ? yu0 : yv0, cross1 = along ? yu1 : yv1;
    const n = Math.max(1, Math.floor((cross1 - cross0) / 0.26));
    const step = (cross1 - cross0) / n;
    for (let i = 0; i < n; i++) {
      const a = cross0 + i * step + 0.03, b = cross0 + (i + 1) * step - 0.03;
      const h = Math.min(0.11, (b - a) * 0.45);
      if (along) pile(f, s, a, yv0 + 0.03, b, yv1 - 0.03, y0, h, coal);
      else pile(f, s, yu0 + 0.03, a, yu1 - 0.03, b, y0, h, coal);
    }
    // conveyor: transfer house at the far side of the yard, gallery rising into the boiler house side wall
    const vC = (bv0 + tv0) / 2;
    const th = yu1 - 0.035;
    f.rbox(s, th - 0.03, vC - 0.03, th + 0.03, vC + 0.03, y0, 0.14, wc(brickEra ? shade(wall, 0.9) : P.steel), { top: roofCol });
    const a: V3 = [th - 0.03, y0 + 0.11, vC], b: V3 = [bu1 - 0.02, y0 + Math.min(Hb - 0.06, 0.11 + (th - bu1) * 0.42), vC];
    strut(f, s, a, b, 0.034, 0.034, 0.03, wc(brickEra ? rgb('#6a5a4a') : rgb('#8d969c')));
    const mu = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - 0.015;
    f.box(m, mu, y0, vC, 0.012, my - y0, 0.03, wc(P.steelDark));
    if (!boarded) detail(f, () => f.box(s, (yu0 + yu1) / 2, y0, along ? yv0 + 0.07 : (yv0 + yv1) / 2, 0.04, 0.025, 0.028, P.yellow));
  }

  detail(f, () => {
    // works fence, downpipes and a steam main on the halls, and a gate kiosk on the street side
    const iron = wc(P.steelDark);
    const e = 0.036;
    propFenceRun(f, -hu + e, -hv + e, hu - e, -hv + e, y0, iron);
    propFenceRun(f, -hu + e, -hv + e, -hu + e, hv - e, y0, iron);
    propFenceRun(f, hu - e, -hv + e, hu - e, hv - e, y0, iron);
    const hall = wallRef(u0, tv0, u1, v1, 3), boiler = wallRef(bu0, bv0, bu1, tv0, 1);
    for (const t of [-hall.w / 2 + 0.012, hall.w / 2 - 0.012]) wallDownpipe(f, hall, t, y0, y0 + Ht, iron);
    wallPipe(f, boiler, -boiler.w * 0.4, boiler.w * 0.4, y0 + Hb * 0.62, wc(P.copperDark));
    wallDownpipe(f, boiler, boiler.w / 2 - 0.012, y0, y0 + Hb, iron);
    if (yu1 - yu0 > 0.16) {
      // coal hopper wagons drawn up in front of the stockyard
      const rv = hv - 0.07;
      for (const dv of [-0.016, 0.016]) f.box(m, (yu0 + yu1) / 2, y0, rv + dv, yu1 - yu0, 0.004, 0.005, P.steel);
      if (!boarded) {
        for (let wu = yu0 + 0.05; wu < yu1 - 0.04 && wu < yu0 + 0.32; wu += 0.095) {
          f.box(m, wu, y0 + 0.004, rv, 0.07, 0.01, 0.036, iron);
          f.box(s, wu, y0 + 0.014, rv, 0.082, 0.032, 0.048, wc(rgb('#6b3a2c')), { top: wc(COAL) });
        }
      }
    }
  });
  // yard: lorry, lamp
  if (!boarded) {
    if (era >= 4) lorry(f, u1 + 0.02, hv - 0.075, y0, true, wc(P.white), wc(rgb('#2f4a7a')));
    lampPost(f, u0 + 0.02, hv - 0.06, y0, 0.085, lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Gas-turbine peaking / combined-cycle station                                                */
/* ------------------------------------------------------------------------------------------ */
const GT_CLAD: RGB[] = ['#d9dcdc', '#cfd6d9', '#e2e0d8', '#c4ccc8'].map(rgb);
const GT_ACCENT: RGB[] = ['#2f6b8a', '#3d7a52', '#7a3a3a', '#4a5a7a'].map(rgb);
const TRANSFORMER = rgb('#5d6b62');

/**
 * Gas-turbine station: 2–4 generating units in a row, each a clad acoustic enclosure with a taller air-intake
 * filter house on the street side and a steel exhaust stack (aviation light) behind; transformers on a gravel bay in
 * front; a two-storey control building on the corner. Deep lots become combined-cycle: heat-recovery boilers before
 * taller stacks and an air-cooled condenser deck on legs at the back. Era 5 adds battery-storage containers.
 */
export function buildGasPeaker(lot: Lot): void {
  const c = ctx(lot, 107);
  const { f, s, m, boarded, lit, wc, seed } = c;
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.03, wc(P.steel), 0.14, 0.008);
  const y0 = 0.008;
  const deep = hv >= 0.9;
  const clad = wc(pick(GT_CLAD, r(621)));
  const accent = wc(pick(GT_ACCENT, r(622)));

  // control building on the front -u corner
  const cu0 = -hu + 0.06, cu1 = cu0 + 0.2, cv1 = hv - 0.08, cv0 = cv1 - 0.18;
  const cH = FLOOR_H * 2 + 0.01;
  f.rbox(s, cu0, cv0, cu1, cv1, y0, cH, wc(P.modern[1]), { top: wc(P.flatRoof[1]) });
  for (const d of [0, 1]) {
    windowRows(f, cu0, cv0, cu1, cv1, d, rowYs(y0, 2, FLOOR_H, 0.03), seed + d, { bays: 3, wFrac: 0.88, winH: FLOOR_H * 0.5, lit, office: true, glass: true });
  }
  f.face(s, (cu0 + cu1) / 2, cv1, 0, 1, -0.1, 0.1, y0 + cH - 0.022, y0 + cH - 0.008, accent, 0, 0.004);
  parapet(f, cu0, cv0, cu1, cv1, y0 + cH, 0.012, 0.008, wc(P.modern[2]));
  hvac(f, (cu0 + cu1) / 2, (cv0 + cv1) / 2, y0 + cH, 0.06, 0.05, 0.025);

  // generating units
  const gu0 = cu1 + 0.06, gu1 = hu - 0.06;
  const n = Math.max(1, Math.min(4, Math.floor((gu1 - gu0) / 0.3)));
  const pitch = (gu1 - gu0) / n;
  const wU = Math.min(0.16, pitch - 0.08);
  const front = hv - 0.24;
  const iv0 = front - 0.1, ev0 = front - 0.4;
  const stackV = deep ? front - 0.82 : front - 0.48;
  const stackH = deep ? 0.52 : 0.36, stackR = deep ? 0.04 : 0.034;
  const louvre = wc(rgb('#7d868c'));
  // transformer bay gravel strip
  f.rbox(s, gu0, hv - 0.19, gu1, hv - 0.11, y0, 0.003, wc(GRAVEL));
  for (let i = 0; i < n; i++) {
    const uc = gu0 + (i + 0.5) * pitch;
    const iw = wU + 0.02;
    // intake filter house with louvre panel
    f.rbox(s, uc - iw / 2, iv0, uc + iw / 2, front, y0, 0.17, clad, { top: shade(clad, 0.92) });
    f.face(s, uc, front, 0, 1, -iw / 2 + 0.01, iw / 2 - 0.01, y0 + 0.04, y0 + 0.155, louvre, 0, 0.004);
    detail(f, () => {
      for (let k = 0; k < 5; k++) f.face(s, uc, front, 0, 1, -iw / 2 + 0.012, iw / 2 - 0.012, y0 + 0.05 + k * 0.021, y0 + 0.056 + k * 0.021, rgb('#4f565c'), 0, 0.006);
    });
    // acoustic enclosure with an accent stripe and roof vents
    f.rbox(s, uc - wU / 2, ev0, uc + wU / 2, iv0, y0, 0.1, clad, { top: wc(P.flatRoof[2]) });
    for (const d of [1, 3]) {
      const nu = d === 1 ? 1 : -1;
      f.face(s, uc + nu * (wU / 2), (ev0 + iv0) / 2, nu, 0, -(iv0 - ev0) / 2 + 0.01, (iv0 - ev0) / 2 - 0.01, y0 + 0.07, y0 + 0.08, accent, 0, 0.004);
    }
    detail(f, () => {
      for (const t of [0.3, 0.6]) f.box(m, uc, y0 + 0.1, ev0 + (iv0 - ev0) * t, 0.05, 0.02, 0.04, P.steelDark);
    });
    if (deep) {
      // heat-recovery steam generator, transition duct, tall stack
      const hw = wU / 2 + 0.02;
      f.rbox(s, uc - hw, front - 0.74, uc + hw, front - 0.42, y0, 0.3, wc(shade(clad, 0.88)), { top: wc(P.flatRoof[0]) });
      f.rbox(s, uc - 0.045, front - 0.43, uc + 0.045, ev0 + 0.01, y0 + 0.02, 0.07, wc(P.steel));
      detail(f, () => f.box(m, uc, y0 + 0.3, front - 0.58, wU * 0.6, 0.03, 0.08, P.steelDark));
    } else {
      f.rbox(s, uc - 0.03, stackV + 0.01, uc + 0.03, ev0 + 0.01, y0 + 0.025, 0.06, wc(P.steel));
    }
    f.cyl(m, uc, y0, stackV, stackR, stackH, wc(P.steel), 10, stackR * 0.92);
    f.cyl(m, uc, y0 + stackH - 0.03, stackV, stackR * 0.96, 0.03, wc(shade(P.steelDark, 0.9)), 10, stackR * 0.94, rgb('#2a2c2e'));
    detail(f, () => f.cyl(m, uc, y0 + stackH * 0.72, stackV, stackR + 0.012, 0.006, P.steelDark, 10));
    aviationLight(f, uc, stackV, y0 + stackH + 0.001, lit);
    if (!boarded && lit > 0) plume(f, uc, y0 + stackH + 0.012, stackV, stackR * 1.1, 3, rgb('#e2e0da'));
    // unit transformer with radiators and bushings
    const tv = hv - 0.15;
    f.box(s, uc, y0 + 0.003, tv, 0.07, 0.055, 0.05, wc(TRANSFORMER), { top: shade(wc(TRANSFORMER), 1.08) });
    detail(f, () => {
      for (const du of [-0.044, 0.044]) f.box(m, uc + du, y0 + 0.008, tv, 0.016, 0.044, 0.04, shade(TRANSFORMER, 0.85));
      for (const du of [-0.02, 0, 0.02]) f.cyl(m, uc + du, y0 + 0.058, tv, 0.005, 0.03, rgb('#c9b89a'), 5);
    });
  }

  // air-cooled condenser deck on legs (combined-cycle, deep lots)
  if (deep) {
    const au0 = -hu + 0.08, au1 = hu - 0.08, av0 = -hv + 0.1, av1 = stackV - 0.12;
    if (av1 - av0 > 0.25) {
      const ay = y0 + 0.14;
      f.rbox(s, au0, av0, au1, av1, ay, 0.07, wc(shade(clad, 0.92)), { top: wc(rgb('#8f9599')) });
      const nl = Math.max(2, Math.round((au1 - au0) / 0.4) + 1);
      for (let i = 0; i < nl; i++) {
        const lu = au0 + 0.02 + (i * (au1 - au0 - 0.04)) / (nl - 1);
        for (const lv of [av0 + 0.02, av1 - 0.02]) f.box(m, lu, y0, lv, 0.016, 0.14, 0.016, wc(P.steelDark));
      }
      detail(f, () => {
        const sp = Math.max(0.16, Math.sqrt(((au1 - au0) * (av1 - av0)) / 12));
        const nu = Math.max(1, Math.floor((au1 - au0) / sp)), nv = Math.max(1, Math.floor((av1 - av0) / sp));
        for (let i = 0; i < nu; i++) {
          for (let j = 0; j < nv; j++) {
            const fu = au0 + ((i + 0.5) * (au1 - au0)) / nu, fv = av0 + ((j + 0.5) * (av1 - av0)) / nv;
            f.cyl(m, fu, ay + 0.07, fv, Math.min(0.06, sp * 0.38), 0.008, rgb('#3c4246'), 6, Math.min(0.06, sp * 0.38), rgb('#2c3134'));
          }
        }
      });
    }
  }

  // behind the control building: battery storage (era 5) or a fuel-gas skid
  const bv1 = cv0 - 0.06;
  const bv0 = deep ? stackV - 0.04 : -hv + 0.08;
  if (bv1 - bv0 > 0.22) {
    const um = (cu0 + cu1) / 2;
    if (era >= 5) {
      const nC = Math.min(3, Math.floor((bv1 - bv0) / 0.24));
      for (let i = 0; i < nC; i++) container(f, um, y0, bv1 - 0.11 - i * 0.24, false, wc(P.white));
    } else {
      for (const du of [-0.04, 0.04]) {
        f.hcylV(s, bv0 + 0.04, Math.min(bv1, bv0 + 0.24), um + du, y0 + 0.04, 0.026, wc(P.white), 8);
        detail(f, () => f.box(m, um + du, y0, bv0 + 0.08, 0.04, 0.016, 0.012, P.steelDark));
      }
    }
  }
  yardMast(f, -hu + 0.045, -hv + 0.045, y0, 0.24, lit);
  if (!boarded) lampPost(f, cu1 + 0.03, hv - 0.06, y0, 0.085, lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Solar farm                                                                                  */
/* ------------------------------------------------------------------------------------------ */
const SOLAR_GRASS: RGB[] = ['#8fa860', '#9aa866', '#86a05a', '#a3a86e'].map(rgb);
const PV: RGB[] = ['#24365a', '#1f3150', '#2a3d63'].map(rgb);
const PV_DEAD = rgb('#3c4250');

/**
 * Utility solar farm: rows of tilted PV tables on steel racking (facing the street side), split by a gravel
 * service spine with inverter cabins, a fenced substation with transformer and switch house on the front corner
 * (floodlight on at night), sheep grazing between rows. Derelict farms lose some tables and go dull.
 */
export function buildSolarFarm(lot: Lot): void {
  const c = ctx(lot, 113);
  const { f, s, m, boarded, lit, wc } = c;
  const { hu, hv, r } = lot;
  const grass = wc(pick(SOLAR_GRASS, r(631)));
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, grass, 0, 0.008);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.026, wc(P.steel), 0.1, 0.008);
  const y0 = 0.008;
  const gravel = wc(GRAVEL);
  // service spine (through the front gate) and the front track
  f.rbox(s, -0.025, -hv + 0.06, 0.025, hv - 0.03, y0, 0.003, gravel);
  f.rbox(s, -hu + 0.06, hv - 0.27, hu - 0.06, hv - 0.22, y0, 0.003, gravel);

  // PV rows
  const fv0 = -hv + 0.06, fv1 = hv - 0.3;
  const Lp = 0.098, tilt = 0.44;
  const run = Lp * Math.cos(tilt), rise = Lp * Math.sin(tilt);
  // rows every 0.135 up to 12 (every 1x1 and 2x2 lot); deeper lots keep 12 rows and spread them, so the near-LOD
  // triangle count stops growing with lot depth (PR #24 review, finding 4), like cropRows caps its strips
  const SOLAR_MAX_ROWS = 12;
  const rowsFit = Math.max(1, Math.floor((fv1 - fv0) / 0.135));
  const nRows = Math.min(SOLAR_MAX_ROWS, rowsFit);
  const pitchV = rowsFit > SOLAR_MAX_ROWS ? (fv1 - fv0) / SOLAR_MAX_ROWS : 0.135;
  const pvCol = boarded ? wc(PV_DEAD) : pick(PV, r(632));
  const under = wc(rgb('#8a9096'));
  const blocks: [number, number][] = [[-hu + 0.06, -0.04], [0.04, hu - 0.06]];
  let k = 0;
  for (let i = 0; i < nRows; i++) {
    const vLow = fv1 - i * pitchV - 0.01, vHigh = vLow - run;
    const yL = y0 + 0.022, yH = yL + rise;
    for (const [b0, b1] of blocks) {
      // at most 2 tables a block (what 2x2 lots already get): wider merged lots get longer strings, not more of them
      const tables = Math.min(2, Math.max(1, Math.round((b1 - b0) / (hu >= 0.9 ? 0.45 : 0.3))));
      const tl = (b1 - b0) / tables;
      for (let j = 0; j < tables; j++) {
        k++;
        if (boarded && r(640 + k) < 0.3) continue;
        const ua = b0 + j * tl + 0.01, ub = b0 + (j + 1) * tl - 0.01;
        // glass top facing up and toward +v; steel underside 0.005 below
        f.quad(f.b.g, [ua, yL, vLow], [ub, yL, vLow], [ub, yH, vHigh], [ua, yH, vHigh], pvCol);
        f.quad(m, [ua, yH - 0.005, vHigh], [ub, yH - 0.005, vHigh], [ub, yL - 0.005, vLow], [ua, yL - 0.005, vLow], under);
        detail(f, () => {
          // one support frame mid-table (front and back legs), two cell-string lines just proud of the glass
          const pu = (ua + ub) / 2;
          f.box(m, pu, y0, vHigh + 0.012, 0.006, yH - y0 - 0.008, 0.006, P.steelDark);
          f.box(m, pu, y0, vLow - 0.012, 0.006, yL - y0 - 0.004, 0.006, P.steelDark);
          const cs = Math.cos(tilt), sn = Math.sin(tilt), hw = 0.0015;
          for (const t of [1 / 3, 2 / 3]) {
            const yy = yL + rise * t + cs * 0.002, vv = vLow - run * t + sn * 0.002;
            f.quad(f.b.g, [ua, yy - sn * hw, vv + cs * hw], [ub, yy - sn * hw, vv + cs * hw], [ub, yy + sn * hw, vv - cs * hw], [ua, yy + sn * hw, vv - cs * hw], shade(pvCol, 1.5));
          }
        });
      }
    }
  }
  // inverter cabins along the spine
  const nInv = Math.max(1, Math.round(nRows / 3));
  for (let i = 0; i < nInv; i++) {
    const iv = fv1 - ((i + 0.5) * (fv1 - fv0)) / nInv;
    f.box(s, 0.0, y0 + 0.003, iv, 0.04, 0.04, 0.06, wc(rgb('#e8e6de')), { top: wc(rgb('#9aa0a4')) });
    detail(f, () => f.face(s, 0.02, iv, 1, 0, -0.014, 0.014, y0 + 0.006, y0 + 0.036, rgb('#4f6a5a'), 0, 0.003));
  }

  // substation on the front +u corner: gravel compound, transformer, gantry, switch house, floodlight
  const su0 = 0.08, su1 = hu - 0.06, sv0 = hv - 0.2, sv1 = hv - 0.045;
  f.rbox(s, su0, sv0, su1, sv1, y0, 0.005, wc(rgb('#a8a194')));
  const tu = su0 + 0.06;
  f.box(s, tu, y0 + 0.005, (sv0 + sv1) / 2, 0.06, 0.05, 0.05, wc(TRANSFORMER), { top: shade(wc(TRANSFORMER), 1.08) });
  detail(f, () => {
    for (const du of [-0.02, 0, 0.02]) f.cyl(m, tu + du, y0 + 0.055, (sv0 + sv1) / 2, 0.004, 0.028, rgb('#c9b89a'), 5);
    for (const pv of [sv0 + 0.02, sv1 - 0.02]) f.box(m, tu + 0.07, y0 + 0.005, pv, 0.008, 0.1, 0.008, P.steelDark);
    f.box(m, tu + 0.07, y0 + 0.1, (sv0 + sv1) / 2, 0.008, 0.008, sv1 - sv0 - 0.03, P.steelDark);
  });
  const hu0 = Math.max(tu + 0.12, su1 - 0.14), hu1 = su1 - 0.01;
  if (hu1 - hu0 > 0.06) {
    const hv0 = sv0 + 0.02, hv1 = sv1 - 0.02;
    f.rbox(s, hu0, hv0, hu1, hv1, y0 + 0.005, 0.07, wc(rgb('#d8d2c2')), { top: wc(P.flatRoof[1]) });
    f.face(s, hu0, (hv0 + hv1) / 2, -1, 0, -0.016, 0.016, y0 + 0.005, y0 + 0.055, wc(P.door), 0, 0.004);
  }
  yardMast(f, su1 - 0.02, sv0 + 0.012, y0 + 0.005, 0.16, lit);

  // inverter / O&M cabin and BESS on the front -u corner
  const ou1 = -0.06, ou0 = Math.max(-hu + 0.07, ou1 - 0.22);
  f.rbox(s, ou0, hv - 0.18, ou0 + 0.11, hv - 0.07, y0, 0.06, wc(rgb('#e8e6de')), { top: wc(rgb('#9aa0a4')) });
  if (!boarded) {
    if (ou1 - (ou0 + 0.11) > 0.08) detail(f, () => f.box(m, (ou0 + 0.11 + ou1) / 2, y0, hv - 0.12, 0.03, 0.018, 0.06, wc(pick(P.cars, r(633)))));
    // a few sheep grazing between rows
    detail(f, () => {
      for (let i = 0; i < 3; i++) {
        const shu = -hu + 0.15 + r(634 + i) * (2 * hu - 0.3), shv = fv1 - (Math.floor(r(637 + i) * nRows) + 0.82) * pitchV;
        if (Math.abs(shu) < 0.06 || shv < fv0) continue;
        f.box(s, shu, y0, shv, 0.022, 0.014, 0.012, rgb('#ece8dc'), { top: rgb('#f4f1e8') });
      }
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Wind farm                                                                                   */
/* ------------------------------------------------------------------------------------------ */
const PASTURE: RGB[] = ['#7fa55a', '#86ad5e', '#78a050', '#8fae64'].map(rgb);
const TURBINE_WHITE = rgb('#eef0ee');

/**
 * Three-blade wind turbine on a foundation: tapered tower, nacelle along the wind direction (world +X, so every
 * rotor in a city faces the same way), nose cone and three static blades at 120° in the rotor plane, aviation
 * light on the nacelle. A derelict turbine has lost a blade.
 */
function windTurbine(c: Ctx, u: number, v: number, y0: number, Ht: number, Lb: number, phase: number): void {
  const { f, s, boarded, lit, wc } = c;
  // wind direction in local (u, v): world +X expressed in the frame's axes
  const du = f.Ux, dv = f.Vx;
  const D: V3 = [du, 0, dv];
  const pS: V3 = [-dv, 0, du];
  const white = wc(TURBINE_WHITE);
  f.cyl(s, u, y0, v, 0.045, 0.008, wc(P.concrete[2]), 10);
  f.cyl(s, u, y0 + 0.008, v, 0.021, Ht, white, 10, 0.0125, shade(white, 0.95));
  detail(f, () => {
    f.box(s, u - pS[0] * 0.04, y0 + 0.008, v - pS[2] * 0.04, 0.026, 0.026, 0.026, wc(rgb('#8f9a92')));
    f.face(s, u + du * 0.0205, v + dv * 0.0205, du, dv, -0.006, 0.006, y0 + 0.008, y0 + 0.03, rgb('#6f7a80'), 0, 0.002);
  });
  const top = y0 + 0.008 + Ht;
  // nacelle (axis-aligned in local space because the wind direction is one of ±u / ±v)
  const nl = 0.075, nw = 0.03, nh = 0.03;
  const ncu = u - du * 0.012, ncv = v - dv * 0.012;
  f.box(s, ncu, top - 0.004, ncv, du !== 0 ? nl : nw, nh, du !== 0 ? nw : nl, white, { top: shade(white, 1.02) });
  const hubY = top - 0.004 + nh / 2;
  const hub: V3 = [u + D[0] * 0.03, hubY, v + D[2] * 0.03];
  strut(f, s, hub, add(hub, mul(D, 0.03)), 0.026, 0.008, 0.026, white, pS);
  aviationLight(f, ncu - du * 0.02, ncv - dv * 0.02, top - 0.004 + nh, lit, 0.012);
  // blades in the rotor plane (spanned by up and pS), just in front of the hub face
  const root = add(hub, mul(D, 0.012));
  const blades = boarded ? 2 : 3;
  for (let k = 0; k < blades; k++) {
    const a = phase + (k * Math.PI * 2) / 3;
    const dir: V3 = add(mul([0, 1, 0], Math.cos(a)), mul(pS, Math.sin(a)));
    const side = cross(D, dir);
    strut(f, s, add(root, mul(dir, 0.012)), add(root, mul(dir, Lb)), 0.024, 0.006, 0.005, shade(white, 0.98), side);
  }
}

/**
 * Onshore wind farm: 1–4 turbines on hedged pasture (count and hub height scale with the lot), gravel service
 * tracks with crane pads from the front gate to every turbine, and a small switch house with a transformer
 * compound and a lamp over the door.
 */
export function buildWindFarm(lot: Lot): void {
  const c = ctx(lot, 127);
  const { f, s, boarded, lit, wc } = c;
  const { hu, hv, r } = lot;
  const grass = wc(pick(PASTURE, r(651)));
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, grass, 0, 0.008);
  const y0 = 0.008;
  // hedgerows on the back and side edges
  const hedge = wc(P.hedge);
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, -hv + 0.05, y0, 0.022, hedge);
  f.rbox(s, -hu + 0.03, -hv + 0.05, -hu + 0.05, hv - 0.12, y0, 0.02, shade(hedge, 0.95));
  f.rbox(s, hu - 0.05, -hv + 0.05, hu - 0.03, hv - 0.12, y0, 0.02, shade(hedge, 0.95));

  // turbine sites
  const wide = hu >= 0.9, deep = hv >= 0.9;
  let sites: [number, number][];
  if (wide && deep) {
    sites = [[-0.5, -0.5], [0.5, -0.32], [-0.32, 0.42]];
    if (r(652) < 0.6) sites.push([0.5, 0.5]);
  } else if (wide) sites = [[-0.48, -0.06], [0.48, 0.04]];
  else if (deep) sites = [[0.03, -0.48], [-0.03, 0.42]];
  else sites = [[0, -0.04]];
  const big = wide || deep;
  const Lb = big ? 0.3 : 0.28;

  // gravel tracks: spine from the gate at the front +u side, a branch to every turbine
  const gravel = wc(GRAVEL);
  const tu = big ? 0.2 : hu - 0.2;
  const minV = Math.min(...sites.map((p) => p[1]));
  f.rbox(s, tu - 0.02, minV - 0.02, tu + 0.02, hv - 0.03, y0, 0.003, gravel);
  for (const [su, sv] of sites) {
    const a = Math.min(su, tu), b = Math.max(su, tu);
    if (b - a > 0.03) f.rbox(s, a - 0.02, sv - 0.02, b + 0.02, sv + 0.02, y0, 0.003, gravel);
    f.rbox(s, su - 0.07, sv - 0.07, su - 0.02, sv + 0.07, y0, 0.003, gravel);
  }
  sites.forEach(([su, sv], i) => {
    const Ht = (big ? 0.62 : 0.58) + r(653 + i) * 0.08;
    windTurbine(c, su, sv, y0, Ht, Lb, r(660 + i) * Math.PI * 2);
  });

  // switch house with a fenced transformer compound near the gate
  const hu1 = hu - 0.07, hu0 = hu1 - 0.13, hv1 = hv - 0.06, hv0 = hv1 - 0.1;
  const brick = wc(tintCol(lot, P.bricks[3], 654, 0.8));
  f.rbox(s, hu0, hv0, hu1, hv1, y0, 0.075, brick);
  pitchedRoof(f, hu0, hv0, hu1, hv1, y0 + 0.075, 0.035, wc(P.slate), { kind: 'gable', ridgeU: true, overhang: 0.008, gableWall: brick });
  f.face(s, (hu0 + hu1) / 2, hv1, 0, 1, -0.014, 0.014, y0, y0 + 0.055, wc(P.door), 0, 0.004);
  if (lit > 0) f.box(f.b.e, (hu0 + hu1) / 2, y0 + 0.06, hv1 + 0.006, 0.02, 0.008, 0.01, rgb('#fff1c9'), { e: 2.82 });
  const ku1 = hu0 - 0.03, ku0 = ku1 - 0.1;
  if (ku0 > tu + 0.05) {
    fence(f, ku0, hv0, ku1, hv1, 0.022, wc(P.steel), 0, y0);
    f.box(s, (ku0 + ku1) / 2, y0, (hv0 + hv1) / 2, 0.04, 0.04, 0.035, wc(TRANSFORMER));
  }
  if (!boarded) {
    detail(f, () => f.box(f.b.m, tu, y0 + 0.004, hv - 0.16, 0.03, 0.018, 0.06, wc(pick(P.cars, r(655)))));
    // a pair of field trees in the hedge corners
    f.tree(-hu + 0.13, -hv + 0.13, 0.85, r(656));
    if (big) f.tree(hu - 0.13, -hv + 0.14, 0.8, r(657));
  }
}
