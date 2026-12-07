/**
 * 3D models for the utilities overhaul (docs/features/utilities-overhaul.md, workstream D): one dedicated design per
 * new structure, built from the same kit as powerVariants.ts (merged vertex-coloured geometry, fine props through
 * detail(), era-aware materials). Footprints follow getFixedMultiTileDims: wind / well / pump / tower / outfall 1x1,
 * gas 2x1, solar / treatment / sewage plant / incinerator 2x2, nuclear / landfill 3x3.
 *
 *  gas plant        turbine hall, heat-recovery boiler, twin banded stacks, transformer yard
 *  wind turbine     one tall tapered tower, nacelle and three static blades (hub faces the frame's +u)
 *  solar farm       rows of tilted PV tables on racks, inverter cabin, fenced corner
 *  nuclear plant    containment dome + turbine hall + two hyperboloid cooling towers with steam
 *  water well       stone well ring with a timber post-and-gable roof
 *  water pump       pump house with an intake pipe running to the shoreline side
 *  water tower      tank on splayed braced legs (timber and cone roof early, steel mushroom later)
 *  water treatment  round clarifier basins with scraper bridges, filter beds, plant building
 *  sewage outfall   headwall, discharge pipe toward the water and a small valve house
 *  sewage plant     round settling tanks, digester domes, control building
 *  landfill         a terraced mound whose height follows the tile's landfillFill (6 steps), gas flares, gate
 *  incinerator      tipping hall, boiler hall, flue house and one tall stack
 *
 * Rules every model keeps (utilVisual.test.ts): finite, non-degenerate geometry inside the lot, nothing emissive when
 * the lot is unlit / derelict / damaged, and a light (e >= 0.9, outside detail()) that survives the far LOD view when
 * powered.
 */
import type { GeoBatch } from '../geoKit.ts';
import { BEACON, Frame, P, detail, fence, pad, pick, pitchedRoof, rgb, shade, tintCol, weatherCol } from './kit.ts';
import type { Lot, RGB } from './kit.ts';
import {
  lorry,
  plume,
  propBarrel,
  propBollards,
  propCart,
  propHoop,
  propLadder,
  propRail,
  propStripes,
  propValve,
  propVent,
} from './industrial.ts';
import { LANDFILL_STEPS, landfillFillBucket } from '../../sim/utilities/waste.ts';

export type UtilityPlantStructureType =
  | 'gas_plant'
  | 'wind_turbine'
  | 'solar_farm'
  | 'nuclear_plant'
  | 'water_well'
  | 'water_pump'
  | 'water_tower'
  | 'water_treatment'
  | 'sewage_outfall'
  | 'sewage_plant'
  | 'landfill'
  | 'incinerator'
  | 'compost_yard'
  | 'plasma_gasifier';

// The fill buckets live with the sim (it marks a landfill dirty when its bucket changes); re-exported here.
export { LANDFILL_STEPS, landfillFillBucket };

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */
type V3 = [number, number, number];

interface Ctx {
  /** Frame with its long axis along u (a 90-degree turned copy of lot.f on tall lots). */
  g: Frame;
  s: GeoBatch;
  m: GeoBatch;
  e: GeoBatch;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  /** Half extents along the long (L) and short (S) axis of the lot. */
  L: number;
  S: number;
  lot: Lot;
}

function ctx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const tall = lot.hv > lot.hu + 1e-6;
  const f = lot.f;
  const g = tall ? new Frame(f.b, f.cx, f.cz, f.y0, f.rot + 1) : f;
  return {
    g,
    s: g.b.s,
    m: g.b.m,
    e: g.b.e,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    L: Math.max(lot.hu, lot.hv),
    S: Math.min(lot.hu, lot.hv),
    lot,
  };
}

const WIN = rgb('#ffe9a8');
const LAMP = rgb('#fff1c9');
const FLAME = rgb('#ff9a3c');
const WATER_DARK = rgb('#3f7f98');
const CONCRETE = rgb('#b9b3a6');
const GRAVEL = rgb('#b8b0a0');

/** A light that stays on at night (e = 1, kept in the far view). Nothing when the lot is dark. */
function glowBox(c: Ctx, u: number, y: number, v: number, sz = 0.03, col: RGB = LAMP): void {
  if (c.lit > 0) c.g.box(c.e, u, y, v, sz, sz * 0.8, sz, col, { e: 1 });
}

/** Yard floodlight: pole near-only, lamp always (when powered). */
function mast(c: Ctx, u: number, v: number, y: number, h: number): void {
  if (c.lit <= 0) return;
  detail(c.g, () => c.g.cyl(c.m, u, y, v, 0.006, h, P.steel, 5));
  glowBox(c, u, y + h, v, 0.032);
}

function beacon(c: Ctx, u: number, y: number, v: number, s = 0.02): void {
  if (c.lit > 0) c.g.box(c.e, u, y, v, s, s * 0.8, s, BEACON, { e: 1 });
}

/** Lit window band on a vertical face (normal (nu, nv) through (cu, cv)), t0..t1 along the face. */
function windowBand(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number): void {
  if (c.lit > 0) c.g.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, WIN, 0.95, 0.004);
}

function strut(f: Frame, bat: GeoBatch, a: V3, b: V3, w0: number, w1: number, t: number, col: RGB, side?: V3): void {
  const sub = (p: V3, q: V3): V3 => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const norm = (p: V3): V3 => {
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const add = (p: V3, q: V3): V3 => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
  const mul = (p: V3, k: number): V3 => [p[0] * k, p[1] * k, p[2] * k];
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

/** Surface of revolution through rings (ys[k], rs[k]); band k gets cols[k]. */
function lathe(f: Frame, bat: GeoBatch, u: number, v: number, ys: number[], rs: number[], cols: RGB[], seg: number): void {
  const pt = (r: number, a: number, y: number): V3 => [u + Math.cos(a) * r, y, v + Math.sin(a) * r];
  for (let k = 0; k + 1 < ys.length; k++) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      f.quad(bat, pt(rs[k], a0, ys[k]), pt(rs[k + 1], a0, ys[k + 1]), pt(rs[k + 1], a1, ys[k + 1]), pt(rs[k], a1, ys[k]), cols[k]);
    }
  }
}

function disc(f: Frame, bat: GeoBatch, u: number, v: number, y: number, r: number, col: RGB, seg: number): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    f.tri(bat, [u, y, v], [u + Math.cos(a1) * r, y, v + Math.sin(a1) * r], [u + Math.cos(a0) * r, y, v + Math.sin(a0) * r], col);
  }
}

/** Open n-gon rim band (outer, inner and top faces). */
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

/** Banded round chimney: bands of cols[k], tapering r0 -> r1 over height H; aviation light on top. */
function stack(c: Ctx, u: number, v: number, y: number, H: number, r0: number, r1: number, cols: RGB[]): void {
  const n = cols.length;
  for (let k = 0; k < n; k++) {
    const ra = r0 + (r1 - r0) * (k / n), rb = r0 + (r1 - r0) * ((k + 1) / n);
    c.g.cyl(c.s, u, y + (H * k) / n, v, ra, H / n, c.wc(cols[k]), 10, rb);
  }
  beacon(c, u, y + H + 0.004, v, 0.022);
}

function steamPlume(c: Ctx, u: number, y: number, v: number, r: number, n: number): void {
  if (!c.boarded) plume(c.g, u, y, v, r, n, rgb('#eceae4'));
}

/** Hyperboloid cooling tower with dark leg band and open top. */
function coolingTower(c: Ctx, u: number, v: number, R: number, y0: number, steam: boolean): void {
  const { g, s } = c;
  const seg = 14;
  const H = R * 2.3;
  const shell = c.wc(rgb('#cfcac0'));
  g.cyl(s, u, y0, v, R * 1.07, 0.012, c.wc(P.concrete[2]), seg, R * 1.07, shade(c.wc(P.concrete[2]), 0.92));
  const yb = y0 + 0.012;
  lathe(g, s, u, v, [yb, yb + 0.022], [R * 0.96, R * 0.94], [rgb('#3a3936')], seg);
  const ys = [0, 0.25, 0.5, 0.75, 1].map((t) => yb + 0.022 + t * (H - 0.022));
  const rs = [1, 0.84, 0.71, 0.64, 0.67].map((k) => k * R);
  lathe(g, s, u, v, ys, rs, [shade(shell, 0.97), shell, shade(shell, 1.03), shade(shell, 1.05)], seg);
  disc(g, s, u, v, ys[4], rs[4], rgb('#3f3e3b'), seg);
  if (steam) steamPlume(c, u, ys[4] + 0.01, v, Math.min(0.08, R * 0.26), 3);
}

/** Direction index (0=+v, 1=+u, 2=-v, 3=-u) of the first water side, else the street side 0. */
function shoreDir(lot: Lot): number {
  for (let i = 0; i < 4; i++) if (lot.waterSides[i]) return i;
  return 0;
}
const DIRS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/* Fine site props. Callers wrap them in detail(), so none of them shows in the far view; none of them glows. */
const SAFETY_YELLOW = rgb('#d8ac2e');
const TYRE = rgb('#23262b');

/** Guard rail along u: one top bar on flat posts. */
function handrail(f: Frame, u0: number, u1: number, v: number, y: number, col: RGB, h = 0.022): void {
  if (u1 - u0 < 0.04) return;
  f.box(f.b.m, (u0 + u1) / 2, y + h, v, u1 - u0, 0.004, 0.005, col);
  const n = Math.max(1, Math.min(8, Math.round((u1 - u0) / 0.14)));
  for (let i = 0; i <= n; i++) {
    const pu = u0 + 0.004 + ((u1 - u0 - 0.008) * i) / n;
    for (const side of [-1, 1]) f.face(f.b.m, pu, v, 0, side, -0.003, 0.003, y, y + h, col, 0, 0.001);
  }
}

/** Small works vehicle running along u: body, cab and four wheels. */
function serviceVan(f: Frame, u: number, v: number, y: number, body: RGB): void {
  f.box(f.b.s, u - 0.012, y + 0.008, v, 0.05, 0.028, 0.036, body);
  f.box(f.b.s, u + 0.027, y + 0.008, v, 0.028, 0.022, 0.034, shade(body, 1.12));
  for (const du of [-0.024, 0.026]) {
    for (const side of [-1, 1]) f.face(f.b.s, u + du, v + side * 0.018, 0, side, -0.009, 0.009, y, y + 0.013, TYRE, 0, 0.0025);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Power                                                                                       */
/* ------------------------------------------------------------------------------------------ */
const CLAD: RGB[] = ['#9aa3a8', '#8c979e', '#a8a49a', '#7f8c94'].map(rgb);
const BRICK: RGB[] = ['#94402f', '#a65238', '#86402f', '#9c5a40'].map(rgb);

function buildGasPlant(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const wall = wc(lot.era <= 3 ? tintCol(lot, pick(BRICK, lot.r(701)), 702, 0.85) : pick(CLAD, lot.r(703)));
  // turbine hall: long box with a low shed roof and a glowing window band on the street side
  const h0 = -L + 0.1, h1 = 0.18, v0 = -S + 0.1, v1 = S - 0.2;
  g.rbox(s, h0, v0, h1, v1, y0, 0.22, wall, { top: wc(P.slateDark) });
  g.prismU(s, h0, h1, v0 + 0.03, v1 - 0.03, y0 + 0.22, 0.05, wc(P.slate));
  windowBand(c, (h0 + h1) / 2, v1, 0, 1, -(h1 - h0) / 2 + 0.06, (h1 - h0) / 2 - 0.06, y0 + 0.1, y0 + 0.17);
  g.face(s, h0 + 0.05, v1, 0, 1, -0.045, 0.045, y0, y0 + 0.13, wc(P.door), 0, 0.004);
  // intake filter house at the -u end and a heat-recovery boiler behind the hall
  g.rbox(s, -L + 0.03, v0 + 0.04, h0, v1 - 0.04, y0, 0.16, shade(wall, 0.9), { top: shade(wall, 0.8) });
  const b0 = h1 + 0.02, b1 = b0 + 0.28;
  g.rbox(s, b0, v0 + 0.02, b1, v1 - 0.02, y0, 0.36, wc(P.steel), { top: wc(P.steelDark) });
  detail(g, () => {
    for (let i = 0; i < 4; i++) g.rbox(c.m, b0 + 0.02 + i * 0.065, v0 + 0.01, b0 + 0.04 + i * 0.065, v1 - 0.01, y0 + 0.04, 0.28, wc(P.steelDark));
  });
  // twin stacks with red/white bands
  const su = b1 + 0.16;
  for (const sv of [v0 + 0.1, v1 - 0.1]) stack(c, su, sv, y0, 0.62, 0.036, 0.026, [P.white, P.red, P.white, P.red]);
  g.rbox(s, b1, v0 + 0.1, su - 0.04, v0 + 0.12, y0 + 0.05, 0.03, wc(P.steelDark));
  // transformer yard in the front corner
  const tu0 = L - 0.42, tu1 = L - 0.06, tv0 = S - 0.4, tv1 = S - 0.06;
  if (tu0 > b1 + 0.02) {
    fence(g, tu0, tv0, tu1, tv1, 0.03, wc(P.steel), 0, y0);
    for (const du of [0.08, 0.2, 0.3]) g.box(s, tu0 + du, y0, (tv0 + tv1) / 2, 0.06, 0.07, 0.07, wc(rgb('#5d6b62')), { top: shade(wc(rgb('#5d6b62')), 1.08) });
  }
  mast(c, -L + 0.12, S - 0.1, y0, 0.14);
  mast(c, L - 0.1, -S + 0.1, y0, 0.14);
  glowBox(c, h1 - 0.02, y0 + 0.23, v1 - 0.04, 0.03, FLAME);
  detail(g, () => {
    // Yellow gas main with its shut-off valve, a stack ladder, insulators on the transformers, hazard door posts
    const pv = S - 0.12;
    g.hcylU(c.m, h0 + 0.12, b1 - 0.02, pv, y0 + 0.032, 0.014, wc(SAFETY_YELLOW), 6);
    propValve(g, h1 - 0.02, pv, y0 + 0.044);
    g.box(c.m, h0 + 0.2, y0, pv, 0.014, 0.022, 0.024, wc(P.steelDark));
    propLadder(g, su, v1 - 0.1, 0, 1, y0, y0 + 0.5, wc(P.steelDark), 0.037);
    if (tu0 > b1 + 0.02) {
      for (const du of [0.08, 0.2, 0.3]) g.box(c.m, tu0 + du, y0 + 0.07, (tv0 + tv1) / 2, 0.012, 0.034, 0.012, wc(rgb('#9c5a40')));
      propStripes(g, (tu0 + tu1) / 2, tv1, 0, 1, -0.033, 0.033, y0 + 0.008, y0 + 0.028);
    }
    for (const du of [-0.058, 0.058]) g.face(s, h0 + 0.05 + du, v1, 0, 1, -0.008, 0.008, y0, y0 + 0.1, wc(SAFETY_YELLOW), 0, 0.005);
  });
}

function buildWindTurbine(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc, lit, boarded } = c;
  const { hu, hv } = lot;
  const grass = wc(pick(['#8fb065', '#9ab86c', '#86a860'].map(rgb), lot.r(711)));
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, grass, 0, 0.008);
  const y0 = 0.008;
  const white = wc(rgb('#eef0ee'));
  const Ht = 0.78 + lot.r(712) * 0.06;
  f.cyl(s, 0, y0, 0, 0.07, 0.012, wc(P.concrete[2]), 10);
  f.cyl(s, 0, y0 + 0.012, 0, 0.03, Ht, white, 10, 0.014, shade(white, 0.95));
  // service door and a transformer pad beside the base
  f.box(s, 0.16, y0, -0.12, 0.07, 0.06, 0.06, wc(rgb('#5d6b62')), { top: shade(wc(rgb('#5d6b62')), 1.08) });
  detail(f, () => f.rbox(c.m, 0.02, 0.0, 0.28, 0.03, y0, 0.003, wc(GRAVEL)));
  const top = y0 + 0.012 + Ht;
  // nacelle along u (rotor faces +u); hub, nose and three static blades in the u-y plane
  f.box(s, -0.02, top - 0.004, 0, 0.1, 0.036, 0.036, white, { top: shade(white, 1.02) });
  const hubY = top - 0.004 + 0.018;
  f.box(s, 0.055, hubY - 0.016, 0, 0.03, 0.032, 0.032, shade(white, 0.96));
  const blades = boarded ? 2 : 3;
  const phase = lot.r(713) * Math.PI * 2;
  for (let k = 0; k < blades; k++) {
    const a = phase + (k * Math.PI * 2) / 3;
    const dir: V3 = [Math.sin(a), Math.cos(a), 0];
    const root: V3 = [0.075, hubY, 0];
    const tip: V3 = [root[0] + dir[0] * 0.34, root[1] + dir[1] * 0.34, 0];
    const r0: V3 = [root[0] + dir[0] * 0.02, root[1] + dir[1] * 0.02, 0];
    // blade chord lies in the rotor plane, perpendicular to the blade; thin along v
    strut(f, s, r0, tip, 0.032, 0.008, 0.006, shade(white, 0.98), [dir[1], -dir[0], 0]);
  }
  if (lit > 0) f.box(c.e, -0.05, top + 0.032, 0, 0.018, 0.015, 0.018, BEACON, { e: 1 });
  glowBox(c, 0.16, y0 + 0.066, -0.12, 0.02);
  detail(f, () => {
    // Tower door, anemometer on the nacelle, warning plate on the transformer and the technician's van
    f.face(s, 0, 0, 0, 1, -0.012, 0.012, y0 + 0.012, y0 + 0.07, wc(P.steelDark), 0, 0.031);
    f.box(c.m, -0.055, top + 0.032, 0.012, 0.004, 0.034, 0.004, wc(P.steel));
    f.box(c.m, -0.055, top + 0.064, 0.012, 0.022, 0.004, 0.008, wc(P.steelDark));
    f.face(s, 0.16, -0.09, 0, 1, -0.016, 0.016, y0 + 0.018, y0 + 0.044, wc(SAFETY_YELLOW), 0, 0.002);
    if (!boarded) serviceVan(f, 0.2, 0.1, y0, wc(P.white));
  });
}

function buildSolarFarm(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#a8b58a')), 0, 0.008);
  const y0 = 0.008;
  const panel = wc(rgb('#2c4a73'));
  const frame = wc(rgb('#9aa0a8'));
  const rows = Math.max(2, Math.min(5, Math.round((2 * S - 0.5) / 0.3)));
  const tableD = 0.2, rise = 0.1;
  const pitch = (2 * S - 0.5) / rows;
  const tablesPerRow = L >= 0.9 ? 2 : 1;
  const span = (2 * L - 0.16 - (tablesPerRow - 1) * 0.08) / tablesPerRow;
  for (let r = 0; r < rows; r++) {
    const vFront = -S + 0.1 + (r + 1) * pitch - 0.04;
    const vBack = vFront - tableD;
    for (let t = 0; t < tablesPerRow; t++) {
      const u0 = -L + 0.08 + t * (span + 0.08), u1 = u0 + span;
      const cells = Math.max(3, Math.round(span / 0.14));
      const cw = (u1 - u0) / cells;
      for (let i = 0; i < cells; i++) {
        const a = u0 + i * cw + 0.004, b = u0 + (i + 1) * cw - 0.004;
        const col = i % 2 ? panel : shade(panel, 1.1);
        g.quad(s, [a, y0 + 0.03, vFront], [b, y0 + 0.03, vFront], [b, y0 + 0.03 + rise, vBack], [a, y0 + 0.03 + rise, vBack], col);
      }
      // frame rail along the low edge, back skirt and the two end triangles
      g.rbox(s, u0, vFront - 0.006, u1, vFront + 0.004, y0 + 0.026, 0.008, frame);
      g.quad(s, [u0, y0 + 0.03 + rise, vBack], [u1, y0 + 0.03 + rise, vBack], [u1, y0 + 0.02, vBack - 0.004], [u0, y0 + 0.02, vBack - 0.004], shade(frame, 0.7));
      g.tri(s, [u0, y0 + 0.03, vFront], [u0, y0 + 0.03 + rise, vBack], [u0, y0 + 0.03, vBack], shade(frame, 0.8));
      g.tri(s, [u1, y0 + 0.03, vFront], [u1, y0 + 0.03, vBack], [u1, y0 + 0.03 + rise, vBack], shade(frame, 0.8));
      detail(g, () => {
        for (const uu of [u0 + 0.03, u1 - 0.03]) {
          g.box(c.m, uu, y0, vFront - 0.005, 0.008, 0.026, 0.008, frame);
          g.box(c.m, uu, y0, vBack + 0.005, 0.008, 0.026 + rise * 0.9, 0.008, frame);
        }
      });
    }
  }
  // inverter cabin + fenced switchyard in the front corner, perimeter lights
  const cu1 = L - 0.06, cu0 = cu1 - 0.2, cv1 = S - 0.05, cv0 = cv1 - 0.12;
  g.rbox(s, cu0, cv0, cu1, cv1, y0, 0.1, wc(P.white), { top: wc(P.slateDark) });
  windowBand(c, (cu0 + cu1) / 2, cv1, 0, 1, -0.07, 0.07, y0 + 0.04, y0 + 0.075);
  fence(g, -L + 0.05, S - 0.17, -L + 0.3, S - 0.04, 0.025, wc(P.steel), 0, y0);
  g.box(s, -L + 0.17, y0, S - 0.1, 0.06, 0.06, 0.05, wc(rgb('#5d6b62')), { top: shade(wc(rgb('#5d6b62')), 1.08) });
  mast(c, -L + 0.06, -S + 0.06, y0, 0.12);
  mast(c, L - 0.06, -S + 0.06, y0, 0.12);
  glowBox(c, cu0 + 0.02, y0 + 0.1, cv1 - 0.02, 0.02, FLAME);
  detail(g, () => {
    // String combiner boxes and cable duct along the row ends, weather mast, switchyard plates and a service van
    g.flat(s, L - 0.056, -S + 0.12, L - 0.046, S - 0.18, y0 + 0.0015, wc(P.concrete[1]));
    for (let r = 0; r < rows; r++) {
      const vFront = -S + 0.1 + (r + 1) * pitch - 0.04;
      g.box(s, L - 0.05, y0, vFront - tableD * 0.5, 0.026, 0.034, 0.04, wc(P.modern[2]), { top: wc(P.steelDark) });
    }
    g.box(c.m, 0.12, y0, S - 0.12, 0.008, 0.11, 0.008, wc(P.steel));
    g.box(s, 0.12, y0 + 0.11, S - 0.12, 0.05, 0.008, 0.016, wc(P.white));
    propStripes(g, -L + 0.175, S - 0.04, 0, 1, -0.033, 0.033, y0 + 0.006, y0 + 0.024);
    for (const du of [-0.016, 0.016]) g.box(c.m, -L + 0.17 + du, y0 + 0.06, S - 0.1, 0.01, 0.028, 0.01, wc(rgb('#9c5a40')));
    if (c.boarded) return;
    serviceVan(g, cu0 - 0.12, S - 0.11, y0, wc(P.white));
    // Sheep grazing between the panel rows
    if (pitch - tableD >= 0.06) {
      for (let i = 0; i < 3; i++) {
        const su = -L + 0.25 + lot.r(650 + i) * (2 * L - 0.5);
        const sv = -S + 0.1 + (i + 1) * pitch - 0.04 + 0.038;
        g.box(s, su, y0 + 0.008, sv, 0.036, 0.022, 0.022, wc(rgb('#e8e2d2')));
        g.box(s, su + 0.023, y0 + 0.02, sv, 0.014, 0.014, 0.012, wc(rgb('#4a423a')));
      }
    }
  });
}

function buildNuclearPlant(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S } = c;
  const y0 = 0.008;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#a9a69a')), 0, 0.008);
  const conc = wc(rgb('#d4d0c6'));
  // containment building: cylinder + shallow dome
  const ru = -L * 0.5, rv = -S * 0.45, R = Math.min(0.36, S * 0.26);
  g.cyl(s, ru, y0, rv, R, 0.4, conc, 16, R, shade(conc, 0.95));
  g.dome(s, ru, y0 + 0.4, rv, R, wc(rgb('#c8c4ba')), 16, 4, 0.55);
  detail(g, () => {
    for (const hh of [0.12, 0.26]) g.cyl(c.m, ru, y0 + hh, rv, R + 0.004, 0.012, shade(conc, 0.8), 16);
  });
  beacon(c, ru, y0 + 0.4 + R * 0.55 + 0.004, rv, 0.026);
  // auxiliary building and turbine hall
  g.rbox(s, ru + R + 0.06, rv - 0.2, ru + R + 0.3, rv + 0.2, y0, 0.2, wc(rgb('#bdb7a8')), { top: shade(wc(rgb('#bdb7a8')), 0.85) });
  const t0 = ru + R + 0.38, t1 = L - 0.12, tv0 = rv - 0.26, tv1 = rv + 0.3;
  g.rbox(s, t0, tv0, t1, tv1, y0, 0.24, wc(rgb('#aab2b6')), { top: wc(P.slateDark) });
  g.prismU(s, t0, t1, tv0 + 0.04, tv1 - 0.04, y0 + 0.24, 0.05, wc(P.slate));
  windowBand(c, (t0 + t1) / 2, tv1, 0, 1, -(t1 - t0) / 2 + 0.08, (t1 - t0) / 2 - 0.08, y0 + 0.1, y0 + 0.17);
  // cooling towers in the front yard
  const Rt = Math.min(0.3, S * 0.2);
  coolingTower(c, -0.1, S - Rt - 0.1, Rt, y0, true);
  coolingTower(c, 0.2 + Rt * 2, S - Rt - 0.14, Rt, y0, true);
  // control building and fenced perimeter
  g.rbox(s, -L + 0.12, S - 0.5, -L + 0.5, S - 0.2, y0, 0.1, wc(P.limestone[1]), { top: wc(P.slateDark) });
  windowBand(c, -L + 0.31, S - 0.2, 0, 1, -0.15, 0.15, y0 + 0.04, y0 + 0.075);
  fence(g, -L + 0.06, -S + 0.06, L - 0.06, S - 0.06, 0.03, wc(P.steel), 0.3, y0);
  mast(c, L - 0.12, S - 0.12, y0, 0.16);
  mast(c, -L + 0.12, -S + 0.12, y0, 0.16);
  detail(g, () => {
    // Dome access ladder, cooling-water mains with valves, turbine roof vents, gate barrier and staff cars
    propLadder(g, ru, rv, 0, 1, y0, y0 + 0.39, wc(P.steelDark), R + 0.007);
    const pipes: [number, number, number][] = [
      [ru + R + 0.18, rv + 0.2, S - Rt * 2 - 0.08],
      [0.2 + Rt * 2, tv1, S - Rt * 2 - 0.12],
    ];
    for (const [pu, a, b] of pipes) {
      if (b - a < 0.12) continue;
      g.hcylV(c.m, a + 0.004, b - 0.004, pu, y0 + 0.036, 0.024, wc(rgb('#4f7f95')), 8);
      propValve(g, pu, (a + b) / 2, y0 + 0.058);
    }
    for (let i = 0; i < 3; i++) propVent(g, t0 + (t1 - t0) * (0.22 + i * 0.28), (tv0 + tv1) / 2, y0 + 0.29, wc(P.steel));
    const gv = S - 0.04;
    for (const side of [-1, 1]) g.box(s, side * 0.165, y0, gv, 0.022, 0.044, 0.022, wc(SAFETY_YELLOW), { top: wc(TYRE) });
    if (c.boarded) return;
    g.box(s, 0, y0 + 0.032, gv, 0.3, 0.009, 0.008, wc(P.white));
    for (const du of [-0.09, 0, 0.09]) g.face(s, du, gv + 0.004, 0, 1, -0.022, 0.022, y0 + 0.032, y0 + 0.041, wc(P.red), 0, 0.0015);
    serviceVan(g, -L + 0.22, S - 0.13, y0, wc(P.white));
    serviceVan(g, -L + 0.34, S - 0.13, y0, wc(rgb('#3f5a78')));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Water                                                                                       */
/* ------------------------------------------------------------------------------------------ */
function buildWaterWell(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc } = c;
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(pick(['#a9b583', '#b3b88a', '#9fb07c'].map(rgb), lot.r(721))), 0, 0.008);
  const y0 = 0.008;
  const stone = wc(pick(P.limestone, lot.r(722)));
  // stone well ring: wall, dark water, a rim
  f.cyl(s, 0, y0, 0, 0.115, 0.09, stone, 12, 0.115, wc(WATER_DARK));
  ringBand(f, s, 0, 0, 0.1, y0 + 0.09, 0.016, 0.034, 12, shade(stone, 1.05));
  // timber posts and a small gable roof (lot ridge along u)
  const wood = wc(P.wood);
  for (const du of [-0.105, 0.105]) f.box(s, du, y0 + 0.09, 0, 0.016, 0.2, 0.016, wood);
  f.box(s, 0, y0 + 0.16, 0, 0.21, 0.014, 0.014, shade(wood, 0.85)); // windlass beam
  const roofY = y0 + 0.29;
  f.gable(s, 0, roofY, 0, 0.28, 0.24, 0.1, wc(lot.era <= 1 ? P.thatch : P.terracotta), true, 0.02);
  detail(f, () => {
    f.cyl(c.m, 0.06, y0 + 0.1, 0, 0.012, 0.03, wc(P.woodLight), 6);
    f.box(c.m, 0.03, y0 + 0.2, 0.12, 0.05, 0.025, 0.02, wc(P.woodLight));
  });
  glowBox(c, 0, y0 + 0.265, 0.06, 0.022);
  detail(f, () => {
    // Windlass rope, drinking trough, a spare cask and the stepping stones to the street
    for (const side of [-1, 1]) f.face(s, 0.06, 0, 0, side, -0.003, 0.003, y0 + 0.13, y0 + 0.16, wc(P.thatch), 0, 0.001);
    f.box(s, -0.23, y0, 0.08, 0.07, 0.034, 0.15, shade(stone, 0.92), { top: wc(WATER_DARK) });
    propBarrel(f, 0.2, 0.1, y0, wc(P.wood));
    for (let i = 0; i < 3; i++) f.flat(s, -0.028, 0.16 + i * 0.07, 0.028, 0.205 + i * 0.07, y0 + 0.0015, shade(stone, 0.88));
  });
}

const PIPE_BLUE = rgb('#2f6fae');

function buildWaterPump(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc } = c;
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(CONCRETE), 0, 0.008);
  const y0 = 0.008;
  const d = shoreDir(lot);
  const [du, dv] = DIRS[d];
  const k = Math.min(1.7, Math.min(hu, hv) * 2);
  // (a = towards the shore, b = across); every box is placed on these two axes
  const U = (a: number, b: number): number => du * a + dv * b;
  const V = (a: number, b: number): number => dv * a + du * b;
  const box = (a: number, b: number, y: number, la: number, h: number, lb: number, col: RGB, top?: RGB): void => {
    f.box(s, U(a, b), y, V(a, b), du !== 0 ? la : lb, h, du !== 0 ? lb : la, col, top ? { top } : {});
  };
  // pump house on the land side, with a water-blue roof
  const wall = wc(lot.era <= 2 ? tintCol(lot, pick(BRICK, lot.r(731)), 732, 0.85) : P.limestone[2]);
  const ha = -0.17 * k, halfA = 0.15 * k, halfB = 0.23 * k;
  const cu = U(ha, 0), cv = V(ha, 0);
  const hw = du !== 0 ? halfA : halfB, hd = du !== 0 ? halfB : halfA;
  f.box(s, cu, y0, cv, hw * 2, 0.17, hd * 2, wall, { top: wc(P.slateDark) });
  pitchedRoof(f, cu - hw, cv - hd, cu + hw, cv + hd, y0 + 0.17, 0.09, wc(rgb('#3f6f9a')), { kind: 'hip', overhang: 0.014, gableWall: wall });
  // round intake well of open water on the shore side
  const wa = 0.23 * k, wr = 0.17 * k;
  f.cyl(s, U(wa, 0), y0, V(wa, 0), wr, 0.05, wc(P.concrete[1]), 12);
  disc(f, s, U(wa, 0), V(wa, 0), y0 + 0.0515, wr * 0.8, wc(WATER_DARK), 12);
  // two fat suction pipes over the rim and a delivery main running off to the side
  const blue = wc(PIPE_BLUE);
  const reach = 0.2 * k;
  for (const side of [-1, 1]) {
    const b = side * 0.075 * k;
    box((ha + halfA + reach) / 2, b, y0 + 0.062, reach - ha - halfA, 0.045 * k, 0.045 * k, blue, shade(blue, 1.15));
    box(reach + 0.012, b, y0 + 0.05, 0.03 * k, 0.062 * k, 0.045 * k, blue);
    f.cyl(s, U(0.02 * k, b), y0, V(0.02 * k, b), 0.036 * k, 0.1, blue, 8, 0.036 * k, wc(P.red));
  }
  const mainB = 0.47 * k - halfB;
  box(ha, halfB + mainB / 2, y0, 0.07 * k, 0.065 * k, mainB, blue, shade(blue, 1.15));
  glowBox(c, cu + dv * hw * 0.5, y0 + 0.27, cv + du * hd * 0.5, 0.024);
  if (c.lit > 0) {
    // a lit door panel on the house's street-facing wall
    f.face(c.e, cu - du * hw, cv - dv * hd, -du, -dv, -0.03, 0.03, y0 + 0.02, y0 + 0.09, WIN, 0.95, 0.004);
  }
  // big red isolating wheel standing on the delivery main
  const vb = halfB + mainB * 0.3;
  f.cyl(c.m, U(ha, vb), y0 + 0.065 * k, V(ha, vb), 0.007 * k, 0.03 * k, wc(P.steelDark), 5);
  f.cyl(c.m, U(ha, vb), y0 + 0.095 * k, V(ha, vb), 0.032 * k, 0.009 * k, wc(P.red), 8);
  detail(f, () => {
    // Security fence round the waterworks, gated on the street side
    fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.034, wc(P.steelDark), 0.2, y0);
    // Bolted flange on the delivery main and a pump control cabinet beside the house
    box(ha, halfB + mainB * 0.6, y0, 0.09 * k, 0.082 * k, 0.018, wc(P.steelDark));
    box(ha, -halfB - 0.06 * k, y0, 0.05, 0.062, 0.05, wc(rgb('#5d6b62')), wc(SAFETY_YELLOW));
  });
}

function buildWaterTower(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc, boarded } = c;
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a9b583')), 0, 0.008);
  const y0 = 0.008;
  const legCol = wc(era <= 2 ? P.timber : rgb('#6f7a80'));
  const legH = 0.42, b = 0.2, t = 0.13;
  const top = y0 + legH;
  const feet: [number, number][] = [[-b, -b], [b, -b], [b, b], [-b, b]];
  for (const [fu, fv] of feet) {
    const k = t / b;
    strut(f, s, [fu, y0, fv], [fu * k, top, fv * k], 0.024, 0.02, 0.024, legCol, [1, 0, 0]);
    f.box(s, fu, y0, fv, 0.05, 0.012, 0.05, wc(P.concrete[2]));
  }
  // cross braces on two levels (near-only detail) and a ladder on the front
  detail(f, () => {
    for (const yy of [0.34, 0.2]) {
      const k = (yy - y0) / legH, w = b + (t - b) * k;
      for (let i = 0; i < 4; i++) {
        const a: V3 = [feet[i][0] * (w / b), y0 + yy - 0.05, feet[i][1] * (w / b)];
        const bb: V3 = [feet[(i + 1) % 4][0] * (w / b), y0 + yy - 0.05, feet[(i + 1) % 4][1] * (w / b)];
        strut(f, c.m, a, bb, 0.008, 0.008, 0.008, legCol, [0, 1, 0]);
      }
    }
    f.box(c.m, 0.0, y0, b - 0.01, 0.02, legH, 0.006, wc(P.steelDark));
  });
  // catwalk ring and tank
  const tank = wc(era <= 2 ? P.woodLight : rgb('#d9e2e6'));
  f.cyl(s, 0, top, 0, t + 0.04, 0.012, wc(P.steelDark), 12);
  if (era <= 2) {
    f.cyl(s, 0, top + 0.012, 0, t, 0.14, tank, 12, t, shade(tank, 0.9));
    f.cyl(s, 0, top + 0.152, 0, t + 0.012, 0.07, wc(P.thatch), 12, 0.0001, wc(P.thatch));
    detail(f, () => {
      for (const hh of [0.04, 0.1]) f.cyl(c.m, 0, top + 0.012 + hh, 0, t + 0.006, 0.01, wc(P.steelDark), 12);
    });
    if (!boarded) glowBox(c, 0, top + 0.222, 0, 0.018, BEACON);
  } else {
    // steel mushroom: riser, wide drum, shallow dome, civ-coloured band
    f.cyl(s, 0, top + 0.012, 0, 0.03, 0.05, wc(P.steel), 8);
    f.cyl(s, 0, top + 0.062, 0, t * 0.7, 0.03, tank, 12, t + 0.02, shade(tank, 0.95));
    f.cyl(s, 0, top + 0.092, 0, t + 0.02, 0.1, tank, 12, t + 0.02, shade(tank, 1.03));
    f.dome(s, 0, top + 0.192, 0, t + 0.02, shade(tank, 0.92), 12, 3, 0.45);
    f.cyl(s, 0, top + 0.13, 0, t + 0.024, 0.026, c.lot.civCol, 12, t + 0.024);
    if (!boarded) glowBox(c, 0, top + 0.192 + (t + 0.02) * 0.45, 0, 0.018, BEACON);
  }
  detail(f, () => {
    // Ladder rungs, a catwalk guard rail and the riser main under the tank
    propLadder(f, 0, b - 0.007, 0, 1, y0, top, wc(P.steelDark), 0.004);
    for (const [pu, pv] of [[-0.115, -0.115], [0.115, -0.115], [0.115, 0.115], [-0.115, 0.115]]) {
      f.box(c.m, pu, top + 0.012, pv, 0.007, 0.032, 0.007, wc(P.steelDark));
    }
    propHoop(f, 0, 0, top + 0.044, t + 0.034, 0.005, wc(P.steelDark));
    f.box(c.m, 0, y0, 0, 0.026, top - y0, 0.026, wc(P.steel));
    if (era > 2) propValve(f, 0.04, 0, y0);
  });
}

function buildWaterTreatment(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(CONCRETE), 0, 0.008);
  const y0 = 0.008;
  const conc = wc(rgb('#cfcabd'));
  const water = wc(P.water);
  // plant building along the back
  const bu0 = -L + 0.08, bu1 = L * 0.15, bv0 = -S + 0.08, bv1 = -S + 0.5;
  g.rbox(s, bu0, bv0, bu1, bv1, y0, 0.2, wc(lot.era >= 4 ? P.modern[0] : P.limestone[1]), { top: wc(P.slateDark) });
  pitchedRoof(g, bu0, bv0, bu1, bv1, y0 + 0.2, 0.06, wc(P.copper), { kind: 'gable', ridgeU: true, overhang: 0.012 });
  windowBand(c, (bu0 + bu1) / 2, bv1, 0, 1, -(bu1 - bu0) / 2 + 0.07, (bu1 - bu0) / 2 - 0.07, y0 + 0.08, y0 + 0.15);
  // clarifier basins with a scraper bridge
  const R = Math.min(0.3, (S - 0.55) / 1.1, L * 0.3);
  const cvv = S - R - 0.08;
  [-L * 0.45, L * 0.18].forEach((cu, i) => {
    g.cyl(s, cu, y0, cvv, R, 0.07, conc, 14, R, water);
    ringBand(g, s, cu, cvv, R - 0.005, y0 + 0.07, 0.014, 0.022, 14, shade(conc, 1.05));
    g.box(s, cu, y0 + 0.074, cvv, 2 * R - 0.02, 0.012, 0.022, wc(P.steelDark));
    g.cyl(s, cu, y0 + 0.07, cvv, 0.02, 0.026, wc(P.steel), 8);
    if (i === 0) detail(g, () => g.box(c.m, cu + R * 0.35, y0 + 0.086, cvv, 0.01, 0.01, 0.02, wc(P.red)));
  });
  // filter beds along the +u end
  const fu0 = L * 0.5, fu1 = L - 0.08;
  const nBeds = 3;
  const fvLen = 2 * S - 0.2;
  for (let k = 0; k < nBeds; k++) {
    const a = -S + 0.1 + (k * fvLen) / nBeds + 0.01, b = -S + 0.1 + ((k + 1) * fvLen) / nBeds - 0.01;
    g.rbox(s, fu0, a, fu1, b, y0, 0.05, conc, { top: water });
  }
  mast(c, L - 0.06, S - 0.06, y0, 0.14);
  mast(c, -L + 0.06, -S + 0.06, y0, 0.14);
  glowBox(c, bu1 - 0.02, y0 + 0.265, (bv0 + bv1) / 2, 0.02, BEACON);
  detail(g, () => {
    // Guard rails on the scraper bridges, the feed main to the filter beds and chlorine drums by the plant house
    for (const cu of [-L * 0.45, L * 0.18]) handrail(g, cu - R + 0.03, cu + R - 0.03, cvv - 0.012, y0 + 0.086, wc(P.steel));
    const pv = -S + 0.2;
    g.hcylU(c.m, bu1, fu0, pv, y0 + 0.048, 0.022, wc(rgb('#4f7f95')), 6);
    for (const k of [0.3, 0.7]) g.box(c.m, bu1 + (fu0 - bu1) * k, y0, pv, 0.016, 0.032, 0.03, wc(P.steelDark));
    propValve(g, (bu1 + fu0) / 2, pv, y0 + 0.068);
    propBarrel(g, -L + 0.16, bv1 + 0.05, y0, wc(rgb('#3f7d57')));
    propBarrel(g, -L + 0.2, bv1 + 0.05, y0, wc(rgb('#3f7d57')));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Sewage                                                                                      */
/* ------------------------------------------------------------------------------------------ */
function buildSewageOutfall(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc } = c;
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a9a48e')), 0, 0.008);
  const y0 = 0.008;
  const d = shoreDir(lot);
  const [du, dv] = DIRS[d];
  const conc = wc(rgb('#a8a79f'));
  // valve house inland, pipe and headwall toward the shore
  const hcu = -du * 0.15, hcv = -dv * 0.15;
  const wall = wc(tintCol(lot, pick(BRICK, lot.r(741)), 742, 0.8));
  const hw = du !== 0 ? 0.1 : 0.15, hd = du !== 0 ? 0.15 : 0.1;
  f.box(s, hcu, y0, hcv, hw * 2, 0.12, hd * 2, wall, { top: wc(P.slateDark) });
  pitchedRoof(f, hcu - hw, hcv - hd, hcu + hw, hcv + hd, y0 + 0.12, 0.05, wc(P.slate), { kind: 'gable', ridgeU: du === 0, overhang: 0.01, gableWall: wall });
  // pipe: big box run to the headwall, with an access chamber (manhole) on top
  const pl = 0.24;
  const pcu = du * (0.0 + pl / 2 + 0.02), pcv = dv * (0.0 + pl / 2 + 0.02);
  f.box(s, pcu, y0, pcv, du !== 0 ? pl : 0.07, 0.07, du !== 0 ? 0.07 : pl, conc, { top: shade(conc, 1.08) });
  f.cyl(s, pcu - du * 0.04, y0 + 0.07, pcv - dv * 0.04, 0.026, 0.012, wc(P.steelDark), 8);
  f.box(s, du * 0.43, y0, dv * 0.43, du !== 0 ? 0.04 : 0.16, 0.1, du !== 0 ? 0.16 : 0.04, shade(conc, 0.9), { top: shade(conc, 1.0) });
  // stained discharge mouth
  f.face(s, du * 0.43 + du * 0.02, dv * 0.43 + dv * 0.02, du, dv, -0.025, 0.025, y0 + 0.02, y0 + 0.07, rgb('#3b3a2c'), 0, 0.002);
  glowBox(c, hcu + dv * 0.09, y0 + 0.17, hcv + du * 0.09, 0.022);
  detail(f, () => {
    // Guard rail on the headwall and a warning plate on the valve house
    const ax = Math.abs(dv) * 0.05, az = Math.abs(du) * 0.05;
    propRail(f, du * 0.43 - ax, dv * 0.43 - az, du * 0.43 + ax, dv * 0.43 + az, y0 + 0.1, wc(SAFETY_YELLOW));
    f.face(s, hcu - du * hw, hcv - dv * hd, -du, -dv, -0.024, 0.024, y0 + 0.04, y0 + 0.08, wc(SAFETY_YELLOW), 0, 0.003);
  });
}

function buildSewagePlant(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(CONCRETE), 0, 0.008);
  const y0 = 0.008;
  const conc = wc(rgb('#cbc6b8'));
  const sludge = wc(rgb('#6b5f42'));
  const R = Math.min(0.28, (S - 0.1) / 2);
  // settling tanks in two rows with scraper bridges
  const tanks: [number, number][] = [[-L + R + 0.1, S - R - 0.08], [-L + R * 3 + 0.2, S - R - 0.08], [-L + R + 0.1, S - R * 3 - 0.18]];
  tanks.forEach(([tu, tv], i) => {
    g.cyl(s, tu, y0, tv, R, 0.06, conc, 14, R, i === 2 ? sludge : wc(rgb('#7a8f84')));
    ringBand(g, s, tu, tv, R - 0.004, y0 + 0.06, 0.012, 0.02, 14, shade(conc, 1.05));
    g.box(s, tu, y0 + 0.064, tv, 2 * R - 0.02, 0.01, 0.018, wc(P.steelDark));
    g.cyl(s, tu, y0 + 0.06, tv, 0.018, 0.024, wc(P.steel), 8);
  });
  // digester domes
  const du = L - 0.2;
  for (const [dvv, Rd] of [[-S + 0.22, 0.17], [S - 0.24, 0.15]] as [number, number][]) {
    g.cyl(s, du, y0, dvv, Rd, 0.16, wc(rgb('#d8d4c8')), 12, Rd, wc(rgb('#d8d4c8')));
    g.dome(s, du, y0 + 0.16, dvv, Rd, wc(rgb('#b6b2a6')), 12, 3, 0.6);
    detail(g, () => g.cyl(c.m, du, y0 + 0.16 + Rd * 0.6, dvv, 0.012, 0.03, wc(P.steelDark), 6));
  }
  // control building between the tank rows and the digesters
  const bu0 = L * 0.15, bu1 = bu0 + 0.5, bv0 = -0.12, bv1 = 0.1;
  if (bu1 < L - 0.45) {
    g.rbox(s, bu0, bv0, bu1, bv1, y0, 0.12, wc(P.limestone[2]), { top: wc(P.slateDark) });
    windowBand(c, (bu0 + bu1) / 2, bv1, 0, 1, -(bu1 - bu0) / 2 + 0.06, (bu1 - bu0) / 2 - 0.06, y0 + 0.05, y0 + 0.095);
  } else {
    g.rbox(s, L - 0.5, -0.06, L - 0.34, 0.06, y0, 0.1, wc(P.limestone[2]), { top: wc(P.slateDark) });
    windowBand(c, L - 0.42, 0.06, 0, 1, -0.05, 0.05, y0 + 0.04, y0 + 0.08);
  }
  mast(c, L - 0.06, 0.0, y0, 0.14);
  mast(c, -L + 0.06, -S + 0.06, y0, 0.14);
  detail(g, () => {
    // Bridge guard rails, the yellow biogas main between the digesters, digester ladders and sludge drying beds
    for (const [tu, tv] of tanks) handrail(g, tu - R + 0.03, tu + R - 0.03, tv - 0.01, y0 + 0.074, wc(P.steel));
    const a = -S + 0.38, b = S - 0.38;
    g.hcylV(c.m, a, b, du, y0 + 0.036, 0.016, wc(SAFETY_YELLOW), 6);
    propValve(g, du, 0.12, y0 + 0.05);
    for (const [dvv, Rd] of [[-S + 0.22, 0.17], [S - 0.24, 0.15]] as [number, number][]) {
      propLadder(g, du - 0.04, dvv, 0, 1, y0, y0 + 0.16, wc(P.steelDark), Rd + 0.006);
    }
    const tankEdge = -L + R * 3 + 0.2 + R;
    g.hcylU(c.m, tankEdge + 0.005, du - 0.14, S - R - 0.08, y0 + 0.03, 0.018, wc(rgb('#4f7f95')), 6);
    const su0 = -L + R * 2 + 0.22, su1 = du - 0.27;
    if (su1 - su0 > 0.2) {
      for (const k of [0, 1]) {
        const v = -S + 0.14 + k * 0.2;
        g.rbox(s, su0, v, su1, v + 0.15, y0, 0.016, wc(P.concrete[1]), { top: sludge });
      }
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Trash & Circular Economy                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Stepped rectangular sanitary berm spanning [u0..u1] x [v0..v1] from y0 to y0 + Hm with 4 layered bands. */
function rectBerm(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y0: number,
  Hm: number,
  cols: RGB[],
  capCol: RGB
): { cu: number; cv: number; topRu: number; topRv: number } {
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  const ru = Math.max(0.08, (u1 - u0) / 2);
  const rv = Math.max(0.08, (v1 - v0) / 2);
  const ts = [0, 0.28, 0.56, 0.82, 1.0];
  const ks = [1.0, 0.86, 0.70, 0.54, 0.38];
  for (let k = 0; k < 4; k++) {
    const ya = y0 + ts[k] * Hm;
    const yb = y0 + ts[k + 1] * Hm;
    const au0 = cu - ru * ks[k], au1 = cu + ru * ks[k];
    const av0 = cv - rv * ks[k], av1 = cv + rv * ks[k];
    const bu0 = cu - ru * ks[k + 1], bu1 = cu + ru * ks[k + 1];
    const bv0 = cv - rv * ks[k + 1], bv1 = cv + rv * ks[k + 1];
    const col = cols[k];
    f.quad(bat, [au0, ya, av1], [au1, ya, av1], [bu1, yb, bv1], [bu0, yb, bv1], col);
    f.quad(bat, [au1, ya, av0], [au0, ya, av0], [bu0, yb, bv0], [bu1, yb, bv0], shade(col, 0.92));
    f.quad(bat, [au1, ya, av1], [au1, ya, av0], [bu1, yb, bv0], [bu1, yb, bv1], shade(col, 0.96));
    f.quad(bat, [au0, ya, av0], [au0, ya, av1], [bu0, yb, bv1], [bu0, yb, bv0], shade(col, 0.88));
  }
  const topRu = ru * ks[4];
  const topRv = rv * ks[4];
  f.flat(bat, cu - topRu, cv - topRv, cu + topRu, cv + topRv, y0 + Hm, capCol);
  return { cu, cv, topRu, topRv };
}

function buildLandfill(lot: Lot): void {
  const f = lot.f;
  const { hu, hv } = lot;
  const boarded = lot.abandoned || lot.damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (col: RGB): RGB => weatherCol(lot, col);
  const s = f.b.s;
  const steps = landfillFillBucket(lot.t?.landfillFill);
  const soil = wc(rgb('#7a6a4c'));
  const rubbish = wc(rgb('#8d8a7e'));
  const cover = wc(rgb('#6d8a4a'));
  const bales = wc(rgb('#a39b8a'));
  const cols: RGB[] = [soil, steps >= 3 ? rubbish : bales, steps >= 4 ? cover : rubbish, steps >= 5 ? cover : bales];
  const capCol = steps >= 5 ? cover : wc(rgb('#7f7b6e'));

  // Compact 1x1 or 1xN sanitary trench/berm (strictly inside [-hu+0.03, hu-0.03] x [-hv+0.03, hv-0.03])
  if (Math.min(hu, hv) < 0.9) {
    pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(rgb('#9a8f6e')), 0, 0.008);
    const y0 = 0.008;
    const gateW = Math.min(0.2, Math.max(0.12, hu * 0.36));
    fence(f, -hu + 0.045, -hv + 0.045, hu - 0.045, hv - 0.045, 0.025, wc(P.steel), gateW, y0);
    f.rbox(s, -gateW * 0.42, hv - 0.145, gateW * 0.42, hv - 0.055, y0, 0.005, wc(P.asphalt));
    const bu0 = hu - 0.205, bu1 = hu - 0.068, bv0 = hv - 0.155, bv1 = hv - 0.068;
    f.rbox(s, bu0, bv0, bu1, bv1, y0, 0.072, wc(P.white), { top: wc(P.slateDark) });
    if (lit > 0) {
      f.face(f.b.e, (bu0 + bu1) / 2, bv1, 0, 1, -0.042, 0.042, y0 + 0.032, y0 + 0.058, WIN, 0.95, 0.004);
      detail(f, () => f.cyl(f.b.m, -hu + 0.075, y0, hv - 0.075, 0.005, 0.082, P.steel, 5));
      f.box(f.b.e, -hu + 0.075, y0 + 0.082, hv - 0.075, 0.022, 0.018, 0.022, LAMP, { e: 1 });
    }
    const Hm = 0.045 + (steps / LANDFILL_STEPS) * 0.28;
    const crown = rectBerm(f, s, -hu + 0.09, -hv + 0.09, hu - 0.09, hv - 0.175, y0, Hm, cols, capCol);
    f.cyl(s, crown.cu, y0 + Hm, crown.cv, 0.009, 0.055, wc(P.steel), 6);
    if (lit > 0 && steps >= 1) {
      f.box(f.b.e, crown.cu, y0 + Hm + 0.055, crown.cv, 0.018, 0.022, 0.018, FLAME, { e: 1 });
    }
    detail(f, () => {
      // Baled recyclables, a skip and the site sign by the gate (all kept lower than the mound)
      f.box(s, -0.17, y0, hv - 0.11, 0.05, 0.028, 0.044, bales, { top: shade(bales, 1.12) });
      f.box(s, -0.17, y0 + 0.028, hv - 0.11, 0.036, 0.016, 0.036, rubbish);
      f.box(s, -0.28, y0, hv - 0.11, 0.07, 0.03, 0.046, wc(rgb('#3f5a78')), { top: rubbish });
      f.box(s, 0.13, y0, hv - 0.09, 0.008, 0.03, 0.008, wc(P.steelDark));
      f.box(s, 0.13, y0 + 0.03, hv - 0.09, 0.046, 0.024, 0.008, wc(SAFETY_YELLOW));
    });
    return;
  }

  // 2x2..6x6 terraced rectangular sanitary berm spanning [-hu+0.28, hu-0.28] x [-hv+0.28, hv-0.38]
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9a8f6e')), 0, 0.008);
  const y0 = 0.008;
  const mu0 = -hu + 0.28, mu1 = hu - 0.28, mv0 = -hv + 0.28, mv1 = hv - 0.38;
  const Hm = 0.05 + (steps / LANDFILL_STEPS) * 0.52;
  const crown = rectBerm(f, s, mu0, mv0, mu1, mv1, y0, Hm, cols, capCol);

  // Working face: dozer-compacted bench of fresh refuse protruding cleanly from the front slope
  if (steps < 5 && !boarded) {
    const wfW = Math.min(0.95, (mu1 - mu0) * 0.46);
    const wfV = mv1 - (mv1 - mv0) * 0.09;
    f.box(s, 0.06, y0 + Hm * 0.34, wfV, wfW, 0.026, 0.16, wc(rgb('#a8a08f')), {
      top: shade(wc(rgb('#a8a08f')), 1.06),
    });
  }

  // Methane gas-flare vents across the crown plateau
  const wide = Math.max(hu, hv) >= 1.9;
  const vents: [number, number][] = wide
    ? [
        [crown.cu - crown.topRu * 0.55, crown.cv - crown.topRv * 0.45],
        [crown.cu + crown.topRu * 0.55, crown.cv - crown.topRv * 0.45],
        [crown.cu - crown.topRu * 0.45, crown.cv + crown.topRv * 0.45],
        [crown.cu + crown.topRu * 0.45, crown.cv + crown.topRv * 0.45],
      ]
    : [
        [crown.cu - crown.topRu * 0.48, crown.cv - crown.topRv * 0.28],
        [crown.cu + crown.topRu * 0.48, crown.cv + crown.topRv * 0.28],
      ];
  for (const [vu, vv] of vents) {
    f.cyl(s, vu, y0 + Hm, vv, 0.01, 0.07, wc(P.steel), 6);
    if (lit > 0 && steps >= 1) {
      f.box(f.b.e, vu, y0 + Hm + 0.07, vv, 0.022, 0.026, 0.022, FLAME, { e: 1 });
    }
  }

  // Front weighbridge, site hut, perimeter fence, lorry, and floodlight masts
  const fz = hv - 0.14;
  f.rbox(s, -0.34, fz - 0.13, 0.06, fz + 0.05, y0, 0.006, wc(P.asphalt));
  const htu1 = Math.min(hu - 0.16, 0.64);
  const htu0 = htu1 - 0.28;
  f.rbox(s, htu0, fz - 0.13, htu1, fz + 0.03, y0, 0.095, wc(P.white), { top: wc(P.slateDark) });
  if (lit > 0) {
    f.face(f.b.e, (htu0 + htu1) / 2, fz + 0.03, 0, 1, -0.095, 0.095, y0 + 0.045, y0 + 0.08, WIN, 0.95, 0.004);
  }
  fence(f, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, 0.03, wc(P.steel), 0.36, y0);
  if (!boarded) lorry(f, -0.14, fz - 0.04, y0 + 0.006, true, wc(rgb('#3f5a48')), wc(P.red));
  if (lit > 0) {
    detail(f, () => {
      f.cyl(f.b.m, -hu + 0.09, y0, hv - 0.09, 0.006, 0.15, P.steel, 5);
      f.cyl(f.b.m, hu - 0.09, y0, -hv + 0.09, 0.006, 0.15, P.steel, 5);
    });
    f.box(f.b.e, -hu + 0.09, y0 + 0.15, hv - 0.09, 0.03, 0.024, 0.03, LAMP, { e: 1 });
    f.box(f.b.e, hu - 0.09, y0 + 0.15, -hv + 0.09, 0.03, 0.024, 0.03, LAMP, { e: 1 });
  }
  detail(f, () => {
    // Bulldozer, stacked bales and striped gate posts (ground level, so the mound still shows how full it is)
    for (const side of [-1, 1]) {
      f.box(s, side * 0.2, y0, hv - 0.06, 0.024, 0.05, 0.024, wc(SAFETY_YELLOW), { top: wc(TYRE) });
    }
    for (const [du, y] of [[0, 0], [0.062, 0], [0.03, 0.032]]) {
      f.box(s, hu - 0.26 + du, y0 + y, hv - 0.2, 0.056, 0.032, 0.05, y > 0 ? rubbish : bales, { top: shade(bales, 1.12) });
    }
    if (boarded) return;
    const zu = -hu + 0.34, zv = hv - 0.19;
    f.box(s, zu, y0, zv, 0.09, 0.022, 0.07, wc(TYRE));
    f.box(s, zu - 0.008, y0 + 0.022, zv, 0.06, 0.03, 0.05, wc(SAFETY_YELLOW));
    f.box(s, zu + 0.06, y0 + 0.002, zv, 0.012, 0.032, 0.09, wc(P.steelDark));
  });
}

function buildCompostYard(lot: Lot): void {
  const f = lot.f;
  const { hu, hv } = lot;
  const boarded = lot.abandoned || lot.damaged;
  const lit = boarded ? 0 : lot.lit;
  const wc = (col: RGB): RGB => weatherCol(lot, col);
  const s = f.b.s;

  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, wc(rgb('#8b7d5b')), 0, 0.008);
  const y0 = 0.008;

  // Stone & timber perimeter retaining bays with front gate
  const gateW = Math.min(0.3, Math.max(0.16, hu * 0.42));
  fence(f, -hu + 0.045, -hv + 0.045, hu - 0.045, hv - 0.045, 0.026, wc(P.limestone[3]), gateW, y0);
  detail(f, () => {
    const postCol = wc(P.timber);
    for (const [pu, pv] of [
      [-hu + 0.048, -hv + 0.048],
      [hu - 0.048, -hv + 0.048],
      [-hu + 0.048, hv - 0.048],
      [hu - 0.048, hv - 0.048],
    ] as [number, number][]) {
      f.box(s, pu, y0, pv, 0.02, 0.042, 0.02, postCol);
    }
  });

  // Timber sorting / turner shed with pitched roof in back-left bay
  const shedW = Math.min(0.64, Math.max(0.25, (2 * hu - 0.18) * 0.42));
  const shedD = Math.min(0.44, Math.max(0.21, (2 * hv - 0.18) * 0.34));
  const shedH = 0.125 + Math.min(0.045, Math.max(0, hu + hv - 1) * 0.018);
  const su0 = -hu + 0.075, su1 = su0 + shedW, sv0 = -hv + 0.075, sv1 = sv0 + shedD;
  const woodWall = wc(P.wood);
  f.rbox(s, su0, sv0, su1, sv1, y0, shedH, woodWall, { top: wc(P.timber) });
  pitchedRoof(
    f,
    su0,
    sv0,
    su1,
    sv1,
    y0 + shedH,
    0.052,
    wc(lot.era <= 1 ? P.thatch : P.terracotta),
    { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: wc(P.woodLight) }
  );
  f.face(s, su0 + shedW * 0.26, sv1, 0, 1, -0.026, 0.026, y0 + 0.002, y0 + shedH * 0.72, wc(P.door), 0, 0.004);
  if (lit > 0) {
    f.face(
      f.b.e,
      su0 + shedW * 0.68,
      sv1,
      0,
      1,
      -0.032,
      0.032,
      y0 + shedH * 0.42,
      y0 + shedH * 0.76,
      WIN,
      0.95,
      0.004
    );
  }

  // Warm yard lantern post beside the sorting shed (kept in far LOD when lit > 0)
  const lu = su1 + 0.036, lv = sv1 + 0.016;
  detail(f, () => f.box(s, lu, y0, lv, 0.012, shedH + 0.016, 0.012, wc(P.timber)));
  if (lit > 0) {
    f.box(f.b.e, lu, y0 + shedH + 0.016, lv, 0.024, 0.022, 0.024, LAMP, { e: 1 });
  } else {
    f.box(s, lu, y0 + shedH + 0.016, lv, 0.02, 0.018, 0.02, wc(P.steelDark));
  }

  // Rotary compost sifter drum & stacked humus sack pallets in back-right bay
  const brU0 = su1 + 0.085, brU1 = hu - 0.075;
  if (brU1 - brU0 > 0.14) {
    const sifterU0 = brU0 + 0.02;
    const sifterU1 = Math.min(brU1 - 0.02, brU0 + Math.max(0.14, (brU1 - brU0) * 0.56));
    const sifterV = sv0 + shedD * 0.42;
    f.rbox(s, sifterU0, sifterV - 0.034, sifterU1, sifterV + 0.034, y0, 0.028, wc(P.steelDark));
    f.hcylU(f.b.m, sifterU0 + 0.008, sifterU1 - 0.008, sifterV, y0 + 0.062, 0.028, wc(rgb('#4d7c43')), 8);

    // Finished compost sack pallets
    detail(f, () => {
      const palU = (brU0 + brU1) / 2;
      const palV = sv1 - 0.045;
      const palW = Math.min(0.18, (brU1 - brU0) * 0.62);
      if (palV - 0.03 > sifterV + 0.04) {
        f.box(s, palU, y0, palV, palW, 0.01, 0.065, wc(P.woodLight));
        f.box(s, palU, y0 + 0.01, palV, palW - 0.016, 0.028, 0.05, wc(rgb('#cbb88d')), {
          top: shade(wc(rgb('#cbb88d')), 1.06),
        });
      }
    });
  }

  // Parallel dark-brown / humus windrow compost prisms across the main bay
  const wu0 = -hu + 0.075, wu1 = hu - 0.075;
  const wv0 = sv1 + 0.055, wv1 = hv - 0.085;
  const humusPalette: RGB[] = [
    wc(rgb('#4a3723')),
    wc(rgb('#5b442b')),
    wc(rgb('#684f32')),
    wc(rgb('#3f2f1e')),
  ];
  const nRows = Math.max(2, Math.min(6, Math.floor((wv1 - wv0) / 0.115)));
  const rowPitch = (wv1 - wv0) / nRows;
  const windrowH = Math.min(0.068, Math.max(0.034, rowPitch * 0.44));
  for (let i = 0; i < nRows; i++) {
    const rv0 = wv0 + i * rowPitch + 0.012;
    const rv1 = wv0 + (i + 1) * rowPitch - 0.012;
    if (rv1 - rv0 < 0.03) continue;
    const humus = humusPalette[(i + Math.floor(lot.r(761) * 4)) % humusPalette.length];
    f.rbox(s, wu0, rv0, wu1, rv1, y0, 0.007, shade(humus, 0.8));
    f.prismU(s, wu0 + 0.014, wu1 - 0.014, rv0 + 0.006, rv1 - 0.006, y0 + 0.007, windrowH, humus);
  }

  // Extra corner lantern on multi-tile compost yards
  if (Math.min(hu, hv) >= 0.9) {
    const cu = hu - 0.085, cv = hv - 0.085;
    detail(f, () => f.box(s, cu, y0, cv, 0.012, 0.11, 0.012, wc(P.timber)));
    if (lit > 0) {
      f.box(f.b.e, cu, y0 + 0.11, cv, 0.024, 0.02, 0.024, LAMP, { e: 1 });
    } else {
      f.box(s, cu, y0 + 0.11, cv, 0.018, 0.016, 0.018, wc(P.steelDark));
    }
  }
  detail(f, () => {
    // Wheelbarrow and water butt in front of the shed, temperature probes stuck in the windrows
    if (!boarded) propCart(f, su0 + shedW * 0.56, sv1 + 0.028, y0, wc(P.wood), wc(rgb('#4a3723')));
    propBarrel(f, su0 + 0.024, sv1 + 0.028, y0, wc(rgb('#3f5a78')));
    for (const [i, k] of [0.3, 0.72].entries()) {
      const pv = wv0 + (i + 0.5) * rowPitch;
      const pu = wu0 + (wu1 - wu0) * k;
      f.box(f.b.m, pu, y0 + 0.007 + windrowH * 0.6, pv, 0.005, 0.044, 0.005, wc(P.steel));
      for (const side of [-1, 1]) f.face(s, pu, pv, 0, side, -0.007, 0.007, y0 + 0.049 + windrowH * 0.6, y0 + 0.062 + windrowH * 0.6, wc(P.red), 0, 0.003);
    }
  });
}

function buildPlasmaGasifier(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S, lit } = c;

  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#c5c2b8')), 0, 0.008);
  const y0 = 0.008;

  const hallWall = wc(rgb('#eaedea'));
  const subWall = wc(rgb('#d5dce0'));
  const steelTrim = wc(rgb('#78858f'));
  const darkSteel = wc(rgb('#465058'));
  const copperCol = wc(rgb('#b87344'));
  const glassCol = wc(rgb('#5c86a6'));
  const amberGlow = rgb('#ffd58a');

  // 1. Brushed-steel / white-clad vitrification hall (back-left)
  const hu0 = -L + 0.08, hu1 = -0.02, hv0 = -S + 0.08, hv1 = S * 0.18;
  const hallH = 0.27 + Math.min(0.1, Math.max(0, S - 0.5) * 0.06);
  g.rbox(s, hu0, hv0, hu1, hv1, y0, hallH, hallWall, { top: darkSteel });
  const mu0 = hu0 + 0.045, mu1 = hu1 - 0.045, mv0 = hv0 + 0.045, mv1 = hv1 - 0.045;
  if (mu1 - mu0 > 0.08 && mv1 - mv0 > 0.06) {
    g.rbox(c.m, mu0, mv0, mu1, mv1, y0 + hallH, 0.042, steelTrim, { top: shade(steelTrim, 1.08) });
    if (lit > 0) {
      g.face(
        c.e,
        (mu0 + mu1) / 2,
        mv1,
        0,
        1,
        -(mu1 - mu0) * 0.38,
        (mu1 - mu0) * 0.38,
        y0 + hallH + 0.01,
        y0 + hallH + 0.034,
        amberGlow,
        0.96,
        0.004
      );
    }
  }
  g.face(
    s,
    hu0,
    (hv0 + hv1) / 2,
    -1,
    0,
    -Math.min(0.09, (hv1 - hv0) * 0.28),
    Math.min(0.09, (hv1 - hv0) * 0.28),
    y0 + 0.004,
    y0 + hallH * 0.55,
    darkSteel,
    0,
    0.004
  );

  // 2. Glazed control atrium (front-left, stepped clear of hall)
  const au0 = hu0 + 0.03, au1 = hu1 - 0.03, av0 = hv1 + 0.03, av1 = S - 0.09;
  const atriumH = 0.155;
  if (au1 - au0 > 0.1 && av1 - av0 > 0.08) {
    g.rbox(s, au0, av0, au1, av1, y0, 0.032, darkSteel, { top: darkSteel });
    g.rbox(
      g.b.g,
      au0 + 0.012,
      av0 + 0.012,
      au1 - 0.012,
      av1 - 0.012,
      y0 + 0.032,
      atriumH - 0.054,
      glassCol,
      { top: steelTrim }
    );
    g.rbox(s, au0, av0, au1, av1, y0 + atriumH - 0.022, 0.022, hallWall, { top: steelTrim });
    if (lit > 0) {
      g.face(
        c.e,
        (au0 + au1) / 2,
        av1 - 0.012,
        0,
        1,
        -(au1 - au0 - 0.05) * 0.4,
        (au1 - au0 - 0.05) * 0.4,
        y0 + 0.048,
        y0 + atriumH - 0.036,
        WIN,
        0.95,
        0.004
      );
    }
  }

  // 3. Cylindrical plasma-torch reactor vessel with cooling ribs & copper/steel manifolds
  const ru = L * 0.46;
  const rv = -S * 0.22;
  const Rr = Math.min(0.28, Math.max(0.11, S * 0.23));
  const Hr = 0.36 + Math.min(0.12, Math.max(0, S - 0.5) * 0.07);
  g.cyl(s, ru, y0, rv, Rr * 1.14, 0.028, wc(P.concrete[2]), 14, Rr * 1.14, darkSteel);
  g.cyl(c.m, ru, y0 + 0.028, rv, Rr, Hr, wc(rgb('#b8c2c8')), 14, Rr * 0.94, steelTrim);
  g.cyl(c.m, ru, y0 + 0.028 + Hr * 0.24, rv, Rr * 1.05, 0.022, copperCol, 14, Rr * 1.05, shade(copperCol, 1.1));
  g.cyl(c.m, ru, y0 + 0.028 + Hr * 0.56, rv, Rr * 1.04, 0.022, copperCol, 14, Rr * 1.04, shade(copperCol, 1.1));
  detail(g, () => {
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.26;
      const fu = ru + Math.cos(a) * Rr * 1.04;
      const fv = rv + Math.sin(a) * Rr * 1.04;
      g.box(c.m, fu, y0 + 0.036, fv, 0.014, Hr * 0.17, 0.014, darkSteel);
      g.box(c.m, fu, y0 + 0.028 + Hr * 0.64, fv, 0.014, Hr * 0.26, 0.014, darkSteel);
    }
  });
  const domeBaseY = y0 + 0.028 + Hr;
  g.dome(c.m, ru, domeBaseY, rv, Rr * 0.94, subWall, 14, 4, 0.52);
  glowBox(c, ru, domeBaseY + Rr * 0.94 * 0.52 + 0.005, rv, 0.024, amberGlow);

  if (ru - Rr * 0.86 > hu1 + 0.03) {
    g.hcylU(c.m, hu1 + 0.006, ru - Rr * 0.86, rv, y0 + Hr * 0.66, 0.026, steelTrim, 8);
    g.hcylU(c.m, hu1 + 0.006, ru - Rr * 0.86, rv + Rr * 0.36, y0 + Hr * 0.44, 0.018, copperCol, 8);
  }

  // 4. Twin clean-tech scrubber condensers (zero dirty smoke!)
  const svS = S * 0.48;
  const Rs = Math.min(0.13, Math.max(0.06, S * 0.115));
  const Hs = 0.26 + Math.min(0.08, Math.max(0, S - 0.5) * 0.05);
  const suA = Math.max(0.12, L * 0.22);
  const suB = Math.min(L - Rs - 0.09, suA + Rs * 2.55);
  for (const su of suB - suA > Rs * 1.8 ? [suA, suB] : [suA]) {
    g.cyl(s, su, y0, svS, Rs * 1.1, 0.018, darkSteel, 12);
    g.cyl(s, su, y0 + 0.018, svS, Rs, Hs, hallWall, 12, Rs * 0.92, steelTrim);
    g.cyl(c.m, su, y0 + 0.018 + Hs, svS, Rs * 0.66, 0.028, darkSteel, 10, Rs * 0.62, shade(steelTrim, 1.1));
  }
  if (suB - suA > Rs * 2.1) {
    g.hcylU(c.m, suA + Rs * 0.86, suB - Rs * 0.86, svS, y0 + Hs * 0.72, 0.015, copperCol, 8);
  }

  // 5. Perimeter safety rail & warm-amber/cream architectural safety lighting
  fence(g, -L + 0.045, -S + 0.045, L - 0.045, S - 0.045, 0.026, steelTrim, Math.min(0.36, L * 0.35), y0);
  mast(c, L - 0.085, S - 0.085, y0, 0.14);
  mast(c, -L + 0.085, -S + 0.085, y0, 0.14);
  detail(g, () => {
    // Reactor ladder, hall roof guard rail, hazard door frame, manifold valves and gate bollards
    propLadder(g, ru, rv, 0, 1, y0 + 0.028, y0 + 0.028 + Hr, wc(P.steelDark), Rr * 1.07);
    handrail(g, hu0 + 0.012, hu1 - 0.012, hv1 - 0.012, y0 + hallH, wc(SAFETY_YELLOW));
    const doorHalf = Math.min(0.09, (hv1 - hv0) * 0.28);
    for (const side of [-1, 1]) {
      propStripes(g, hu0, (hv0 + hv1) / 2 + side * (doorHalf + 0.014), -1, 0, -0.011, 0.011, y0 + 0.004, y0 + hallH * 0.4, 0.004);
    }
    if (ru - Rr * 0.86 > hu1 + 0.03) {
      propValve(g, (hu1 + ru - Rr * 0.86) / 2, rv, y0 + Hr * 0.66 + 0.024);
    }
    const gateHalf = Math.min(0.36, L * 0.35) / 2;
    propBollards(g, [[-gateHalf - 0.03, S - 0.09], [gateHalf + 0.03, S - 0.09]], y0, wc(P.steelDark));
  });
}

function buildIncinerator(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const wall = wc(lot.era >= 4 ? rgb('#aeb7bd') : tintCol(lot, pick(BRICK, lot.r(751)), 752, 0.85));
  // boiler hall (tall, back) and tipping hall (low, front)
  const u0 = -L + 0.08, u1 = L * 0.3;
  g.rbox(s, u0, -S + 0.08, u1, -0.05, y0, 0.42, wall, { top: wc(P.slateDark) });
  g.rbox(s, u0, -0.03, u1 - 0.1, S - 0.1, y0, 0.22, shade(wall, 1.06), { top: wc(P.slate) });
  windowBand(c, (u0 + u1 - 0.1) / 2, S - 0.1, 0, 1, -(u1 - u0 - 0.1) / 2 + 0.07, (u1 - u0 - 0.1) / 2 - 0.07, y0 + 0.15, y0 + 0.2);
  // green pitched roof on the tipping hall; roof monitor and big draught fans on the boiler hall
  pitchedRoof(g, u0, -0.028, u1 - 0.1, S - 0.1, y0 + 0.22, 0.1, wc(rgb('#5f7f62')), { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: shade(wall, 1.06) });
  const roofV = (-S + 0.08 - 0.05) / 2, roofD = S - 0.13;
  g.rbox(s, u0 + 0.08, roofV - roofD * 0.34, u1 - 0.08, roofV - roofD * 0.06, y0 + 0.42, 0.07, shade(wall, 1.06), { top: wc(P.steel) });
  for (let i = 0; i < 3; i++) {
    const fu = u0 + (u1 - u0) * (0.22 + i * 0.28);
    g.cyl(s, fu, y0 + 0.42, roofV + roofD * 0.22, Math.min(0.085, roofD * 0.16), 0.03, wc(P.hvac), 8, Math.min(0.085, roofD * 0.16), wc(P.steelDark));
  }
  // open waste bunker beside the tipping hall: three low walls and a heap of mixed rubbish
  const bu0 = u1 - 0.04, bu1 = L - 0.07, bv0 = 0.04, bv1 = S * 0.62;
  if (bu1 - bu0 > 0.2 && bv1 - bv0 > 0.16) {
    const conc = wc(CONCRETE);
    g.rbox(s, bu0, bv0, bu1, bv0 + 0.03, y0, 0.11, conc);
    for (const su of [bu0, bu1 - 0.03]) g.rbox(s, su, bv0 + 0.03, su + 0.03, bv1, y0, 0.11, conc);
    const heap = [rgb('#7a6248'), rgb('#8d8a82'), rgb('#4f6f8a'), rgb('#b08a3e'), rgb('#6f7b4a'), rgb('#9a5a48')];
    const iw = bu1 - bu0 - 0.06, iv = bv1 - bv0 - 0.03;
    for (let i = 0; i < 6; i++) {
      const pu = bu0 + 0.03 + iw * (0.18 + 0.32 * (i % 3) + (i > 2 ? 0.04 : 0));
      const pv = bv0 + 0.03 + iv * (i < 3 ? 0.3 : 0.68);
      g.hip(s, pu, y0, pv, iw * 0.34, iv * 0.42, 0.07 + lot.r(753 + i) * 0.05, wc(heap[i]));
    }
  }
  // flue-gas filter drums standing on the treatment house
  for (const dv of [-S + 0.3, -S + 0.56]) {
    if (dv < -0.18) g.cyl(c.m, u1 + 0.13, y0 + 0.28, dv, 0.07, 0.11, wc(P.hvac), 8, 0.07, wc(P.steel));
  }
  // furnace glow strip on the boiler hall's front face
  windowBand(c, (u0 + u1) / 2, -0.05, 0, 1, -0.2, 0.2, y0 + 0.3, y0 + 0.34);
  g.face(s, u0 + 0.12, S - 0.1, 0, 1, -0.07, 0.07, y0, y0 + 0.12, wc(P.door), 0, 0.004);
  // flue-gas treatment house and the one tall stack
  g.rbox(s, u1 + 0.04, -S + 0.14, u1 + 0.34, -0.1, y0, 0.28, wc(P.steel), { top: wc(P.steelDark) });
  const su = u1 + 0.2 + (L - u1 - 0.2 > 0.3 ? 0.18 : 0);
  stack(c, Math.min(su, L - 0.14), -S + 0.3, y0, 0.95, 0.075, 0.05, [P.concrete[1], P.concrete[2], P.concrete[1], P.concrete[2], P.red]);
  steamPlume(c, Math.min(su, L - 0.14), y0 + 0.96, -S + 0.3, 0.05, 3);
  if (!c.boarded) lorry(g, L - 0.3, S - 0.2, y0, true, wc(rgb('#3f5a48')), wc(P.red));
  mast(c, L - 0.08, S - 0.08, y0, 0.15);
  mast(c, -L + 0.08, S - 0.08, y0, 0.15);
  detail(g, () => {
    // Stack ladder, flue duct into the stack, hazard-striped tipping door, a second bay and a refuse skip
    const cu = Math.min(su, L - 0.14);
    propLadder(g, cu, -S + 0.3, 0, 1, y0, y0 + 0.55, wc(P.steelDark), 0.074);
    if (cu - 0.075 > u1 + 0.35) g.hcylU(c.m, u1 + 0.34, cu - 0.05, -S + 0.3, y0 + 0.18, 0.03, wc(P.steelDark), 6);
    for (const du of [-0.083, 0.083]) propStripes(g, u0 + 0.12 + du, S - 0.1, 0, 1, -0.011, 0.011, y0, y0 + 0.09, 0.005);
    g.face(s, u0 + 0.34, S - 0.1, 0, 1, -0.06, 0.06, y0, y0 + 0.1, wc(P.steelDark), 0, 0.004);
    if (u0 + 0.46 < u1 - 0.1) propBollards(g, [[u0 + 0.22, S - 0.06], [u0 + 0.42, S - 0.06]], y0, wc(P.steelDark));
  });
}

export const UTILITY_PLANT_BUILDERS: Record<UtilityPlantStructureType, (lot: Lot) => void> = {
  gas_plant: buildGasPlant,
  wind_turbine: buildWindTurbine,
  solar_farm: buildSolarFarm,
  nuclear_plant: buildNuclearPlant,
  water_well: buildWaterWell,
  water_pump: buildWaterPump,
  water_tower: buildWaterTower,
  water_treatment: buildWaterTreatment,
  sewage_outfall: buildSewageOutfall,
  sewage_plant: buildSewagePlant,
  landfill: buildLandfill,
  incinerator: buildIncinerator,
  compost_yard: buildCompostYard,
  plasma_gasifier: buildPlasmaGasifier,
};
