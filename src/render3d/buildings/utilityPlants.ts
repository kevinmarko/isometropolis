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
import { BEACON, Frame, P, detail, fence, keepColours, pad, pick, pitchedRoof, rgb, shade, tintCol, weatherCol } from './kit.ts';
import type { Lot, RGB } from './kit.ts';
import {
  lorry,
  plume,
  propBarrel,
  propBollards,
  propCart,
  propFenceRun,
  propHoop,
  propLadder,
  propRail,
  propStripes,
  propValve,
  propVent,
  yardShrub,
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

/** A steady warm light that stays on at night (2.75 band, zero neon flicker, kept in far view). Nothing when dark. */
function glowBox(c: Ctx, u: number, y: number, v: number, sz = 0.03, col: RGB = LAMP): void {
  if (c.lit > 0) c.g.box(c.e, u, y, v, sz, sz * 0.8, sz, col, { e: 2.75 });
}

/** Yard floodlight: pole near-only, lamp always (when powered). */
function mast(c: Ctx, u: number, v: number, y: number, h: number): void {
  if (c.lit <= 0) return;
  detail(c.g, () => c.g.cyl(c.m, u, y, v, 0.006, h, P.steel, 5));
  glowBox(c, u, y + h, v, 0.032);
}

function beacon(c: Ctx, u: number, y: number, v: number, s = 0.022): void {
  if (c.lit > 0) c.g.box(c.e, u, y, v, s, s * 0.8, s, BEACON, { e: 3.85 });
}

/** Lit window band on a vertical face (normal (nu, nv) through (cu, cv)), t0..t1 along the face. */
function windowBand(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number): void {
  if (c.lit > 0) c.g.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, WIN, 2.36, 0.004);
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

/** Hyperboloid cooling tower with cold-water basin, V-column air intake struts, crown ring & steam. */
function coolingTower(c: Ctx, u: number, v: number, R: number, y0: number, steam: boolean): void {
  const { g, s, m } = c;
  const seg = 14;
  const H = R * 2.35;
  const shell = c.wc(rgb('#d2cdc3'));
  const conc = c.wc(P.concrete[2]);
  // Cold-water collection basin ring + recessed dark-teal cooling pool (subtle 3.08 water sheen when powered)
  g.cyl(s, u, y0, v, R * 1.09, 0.018, conc, seg, R * 1.09, shade(conc, 0.9));
  const poolCol = c.boarded ? c.wc(WATER_DARK) : rgb('#348ca3');
  g.cyl(c.lit > 0 ? c.e : s, u, y0 + 0.018, v, R * 1.01, 0.004, poolCol, seg, R * 1.01, poolCol, c.lit > 0 ? 3.08 : 0);
  const yb = y0 + 0.022;
  // Dark shadowed air-intake throat core + near-LOD diagonal V-column support struts
  lathe(g, s, u, v, [yb, yb + 0.034], [R * 0.89, R * 0.92], [rgb('#343638')], seg);
  detail(g, () => {
    const nStruts = 12;
    const strutCol = shade(shell, 0.86);
    for (let i = 0; i < nStruts; i++) {
      const a0 = ((i + 0.06) / nStruts) * Math.PI * 2;
      const aMidA = ((i + 0.44) / nStruts) * Math.PI * 2;
      const aMidB = ((i + 0.56) / nStruts) * Math.PI * 2;
      const a1 = ((i + 0.94) / nStruts) * Math.PI * 2;
      const pBotA: V3 = [u + Math.cos(aMidA) * R * 1.02, yb + 0.001, v + Math.sin(aMidA) * R * 1.02];
      const pBotB: V3 = [u + Math.cos(aMidB) * R * 1.02, yb + 0.001, v + Math.sin(aMidB) * R * 1.02];
      const pTop0: V3 = [u + Math.cos(a0) * R * 0.98, yb + 0.036, v + Math.sin(a0) * R * 0.98];
      const pTop1: V3 = [u + Math.cos(a1) * R * 0.98, yb + 0.036, v + Math.sin(a1) * R * 0.98];
      strut(g, m, pBotA, pTop0, 0.011, 0.01, 0.011, strutCol);
      strut(g, m, pBotB, pTop1, 0.011, 0.01, 0.011, strutCol);
    }
  });
  // Hyperboloid concrete shell + crown stiffening collar + dark throat opening
  const ys = [0, 0.25, 0.5, 0.75, 1].map((t) => yb + 0.034 + t * (H - 0.034));
  const rs = [1, 0.84, 0.71, 0.64, 0.67].map((k) => k * R);
  lathe(g, s, u, v, ys, rs, [shade(shell, 0.96), shell, shade(shell, 1.03), shade(shell, 1.06)], seg);
  ringBand(g, s, u, v, rs[4] * 1.01, ys[4] - 0.008, 0.012, 0.016, seg, shade(shell, 1.08));
  disc(g, s, u, v, ys[4] - 0.002, rs[4] * 0.96, rgb('#393b3e'), seg);
  // Crisp ruby-red aircraft warning lights at rim opposite sides
  beacon(c, u + rs[4] * 0.98, ys[4] + 0.006, v, 0.022);
  beacon(c, u - rs[4] * 0.98, ys[4] + 0.006, v, 0.022);
  if (steam) steamPlume(c, u, ys[4] + 0.012, v, Math.min(0.085, R * 0.27), 3);
}

/** Direction index (0=+v, 1=+u, 2=-v, 3=-u) of the first water side, else the street side 0. */
function shoreDir(lot: Lot): number {
  for (let i = 0; i < 4; i++) if (lot.waterSides[i]) return i;
  return 0;
}
const DIRS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/* Fine site props. Callers wrap them in detail(), so none of them shows in the far view; none of them glows. */
const SAFETY_YELLOW = rgb('#d8ac2e');
const TYRE = rgb('#3c414a');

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
const CLAD: RGB[] = ['#b2bcc2', '#a6b2b8', '#beb9ae', '#99a8b0'].map(rgb);
const BRICK: RGB[] = ['#94402f', '#a65238', '#86402f', '#9c5a40'].map(rgb);

function buildGasPlant(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, m, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const wall = wc(lot.era <= 3 ? tintCol(lot, pick(BRICK, lot.r(701)), 702, 0.85) : pick(CLAD, lot.r(703)));
  const steel = wc(P.steel);
  const steelDark = wc(P.steelDark);
  const yellow = wc(SAFETY_YELLOW);

  // 1. Turbine hall with pitched roof monitor, clerestory ribbon & maintenance roll-up bay
  const h0 = -L + 0.16, h1 = 0.08, v0 = -S + 0.08, v1 = S - 0.18;
  g.rbox(s, h0, v0, h1, v1, y0, 0.22, wall, { top: wc(P.slateDark) });
  g.prismU(s, h0, h1, v0 + 0.02, v1 - 0.02, y0 + 0.22, 0.055, wc(P.slate));
  // Raised roof clerestory monitor running along ridge
  g.rbox(s, h0 + 0.08, (v0 + v1) * 0.5 - 0.045, h1 - 0.08, (v0 + v1) * 0.5 + 0.045, y0 + 0.265, 0.032, steelDark, { top: wc(P.slate) });
  windowBand(c, (h0 + h1) / 2, v1, 0, 1, -(h1 - h0) / 2 + 0.08, (h1 - h0) / 2 - 0.08, y0 + 0.115, y0 + 0.175);
  windowBand(c, (h0 + h1) / 2, (v0 + v1) * 0.5 + 0.045, 0, 1, -(h1 - h0) / 2 + 0.11, (h1 - h0) / 2 - 0.11, y0 + 0.273, y0 + 0.292);
  g.face(s, h0 + 0.09, v1, 0, 1, -0.046, 0.046, y0, y0 + 0.1, wc(P.door), 0, 0.004);

  // 2. Combustion air-intake louver house at the -u end with hooded inlet & circular transition duct
  const ih0 = -L + 0.04, ih1 = h0 - 0.015;
  g.rbox(s, ih0, v0 + 0.04, ih1, v1 - 0.04, y0, 0.17, shade(wall, 0.88), { top: steelDark });
  g.rbox(s, ih0 - 0.012, v0 + 0.06, ih0 + 0.012, v1 - 0.06, y0 + 0.145, 0.024, steel);
  g.hcylU(m, ih1, h0 + 0.005, (v0 + v1) * 0.5, y0 + 0.09, 0.042, steelDark, 8);

  // 3. Corrugated Heat-Recovery Steam Generator (HRSG) boiler on concrete pad + overhead steam drum & catwalk
  const b0 = h1 + 0.02, b1 = 0.37;
  g.rbox(s, b0 - 0.015, v0, b1 + 0.015, v1, y0, 0.005, wc(P.concrete[1]));
  g.rbox(s, b0, v0 + 0.02, b1, v1 - 0.02, y0 + 0.005, 0.345, steel, { top: steelDark });
  // Insulated horizontal high-pressure steam drum perched along boiler crown
  g.hcylV(s, v0 + 0.05, v1 - 0.05, (b0 + b1) * 0.5, y0 + 0.382, 0.036, wc(rgb('#e2e5e8')), 10);
  g.hcylU(m, h1 - 0.004, b0 + 0.004, (v0 + v1) * 0.5, y0 + 0.14, 0.036, steelDark, 8);

  // 4. Twin red/white banded exhaust stacks with breeching ducts & gentle steam wisps
  const su = b1 + 0.13;
  for (const sv of [v0 + 0.12, v1 - 0.12]) {
    stack(c, su, sv, y0, 0.63, 0.036, 0.025, [P.white, P.red, P.white, P.red]);
    g.hcylU(m, b1, su - 0.022, sv, y0 + 0.072, 0.022, steelDark, 8);
    steamPlume(c, su, y0 + 0.64, sv, 0.032, 2);
  }

  // 5. Spherical white pressurized natural-gas buffer tank in rear +u/-v corner
  const gu = L - 0.21, gv = -S + 0.2;
  if (gu - 0.12 > su + 0.04 && gv + 0.12 < 0.02) {
    const tankCol = wc(rgb('#e9edf0'));
    g.cyl(s, gu, y0, gv, 0.115, 0.012, wc(P.concrete[2]), 10);
    // 4 steel support legs + spherical tank (lower bowl + mid band + upper dome)
    for (const [du, dv] of [[-0.07, -0.07], [0.07, -0.07], [0.07, 0.07], [-0.07, 0.07]]) {
      g.box(m, gu + du, y0 + 0.012, gv + dv, 0.014, 0.09, 0.014, steelDark);
    }
    g.cyl(s, gu, y0 + 0.072, gv, 0.055, 0.044, shade(tankCol, 0.92), 12, 0.108, shade(tankCol, 0.96));
    g.cyl(s, gu, y0 + 0.116, gv, 0.108, 0.024, yellow, 12, 0.108);
    g.dome(s, gu, y0 + 0.14, gv, 0.108, tankCol, 12, 4, 0.85);
    g.cyl(m, gu, y0 + 0.232, gv, 0.008, 0.024, steelDark, 6);
  }

  // 6. Fenced step-up transformer yard on concrete pad & steel H-frame switchyard gantry in front +u/+v corner
  const tu0 = Math.max(su + 0.08, L - 0.36), tu1 = L - 0.05, tv0 = 0.02, tv1 = S - 0.05;
  if (tu1 - tu0 > 0.2) {
    g.rbox(s, tu0 + 0.01, tv0 + 0.01, tu1 - 0.01, tv1 - 0.01, y0, 0.005, wc(P.concrete[1]));
    fence(g, tu0, tv0, tu1, tv1, 0.032, steel, 0.08, y0);
    const tMidV = (tv0 + tv1) * 0.5;
    for (const frac of [0.3, 0.7]) {
      const tu = tu0 + (tu1 - tu0) * frac;
      g.box(s, tu, y0 + 0.005, tMidV, 0.068, 0.072, 0.078, wc(rgb('#5d6b62')), { top: shade(wc(rgb('#5d6b62')), 1.08) });
      // H-frame steel switchyard gantry standing cleanly behind the transformers
      g.box(m, tu, y0 + 0.005, tv0 + 0.035, 0.014, 0.18, 0.014, steel);
    }
    g.box(m, (tu0 + tu1) * 0.5, y0 + 0.175, tv0 + 0.035, (tu1 - tu0) * 0.65, 0.012, 0.014, steel);
  }

  mast(c, -L + 0.1, S - 0.08, y0, 0.16);
  mast(c, L - 0.08, -S + 0.08, y0, 0.16);
  // Warm catwalk work light mounted on HRSG inspection rail
  glowBox(c, (b0 + b1) * 0.5, y0 + 0.25, v1 + 0.02, 0.024, LAMP);

  detail(g, () => {
    // Turbine hall facade pilasters + louver slats on intake filter house
    for (let i = 0; i < 4; i++) {
      const pu = h0 + 0.14 + i * ((h1 - h0 - 0.22) / 3);
      g.box(s, pu, y0, v1 + 0.004, 0.016, 0.215, 0.008, shade(wall, 0.84));
    }
    for (let k = 0; k < 4; k++) {
      g.box(m, ih0 - 0.005, y0 + 0.032 + k * 0.028, (v0 + v1) * 0.5, 0.008, 0.009, (v1 - v0) * 0.65, steelDark);
    }
    // HRSG external stiffener ribs + upper steel inspection catwalk & safety handrail
    for (let i = 0; i < 4; i++) {
      g.rbox(m, b0 + 0.02 + i * 0.07, v0 + 0.01, b0 + 0.038 + i * 0.07, v1 - 0.01, y0 + 0.04, 0.29, steelDark);
    }
    g.rbox(m, b0 - 0.006, v1 - 0.015, b1 + 0.006, v1 + 0.026, y0 + 0.215, 0.008, steelDark);
    handrail(g, b0, b1, v1 + 0.024, y0 + 0.223, yellow);
    // Yellow gas main along front apron + feed manifold plumbing spherical gas tank into boiler yard
    const pv = S - 0.1;
    g.hcylU(m, h0 + 0.1, b1 - 0.02, pv, y0 + 0.032, 0.014, yellow, 6);
    if (gu - 0.12 > su + 0.04 && gv + 0.12 < 0.02) {
      g.hcylU(m, b1 + 0.01, gu - 0.05, gv, y0 + 0.032, 0.011, yellow, 6);
    }
    propValve(g, h1 - 0.02, pv, y0 + 0.045);
    g.box(m, h0 + 0.24, y0, pv, 0.014, 0.022, 0.024, steelDark);
    propLadder(g, su, v1 - 0.12, 0, 1, y0, y0 + 0.52, steelDark, 0.038);
    // Porcelain insulator bushings & hazard warning plate on transformer yard
    if (tu1 - tu0 > 0.2) {
      const tMidV = (tv0 + tv1) * 0.5;
      for (const frac of [0.3, 0.7]) {
        const tu = tu0 + (tu1 - tu0) * frac;
        for (const dv of [-0.02, 0, 0.02]) {
          g.cyl(m, tu, y0 + 0.074, tMidV + dv, 0.006, 0.034, wc(rgb('#9c5a40')), 6);
        }
      }
      propStripes(g, (tu0 + tu1) * 0.5, tv1, 0, 1, -0.033, 0.033, y0 + 0.008, y0 + 0.028);
    }
    // Hazard door posts + exhaust roof vents + service van
    for (const du of [-0.056, 0.056]) {
      g.face(s, h0 + 0.09 + du, v1, 0, 1, -0.008, 0.008, y0, y0 + 0.1, yellow, 0, 0.005);
    }
    if (!c.boarded) serviceVan(g, h0 + 0.34, S - 0.08, y0, wc(P.white));
  });
}

function buildWindTurbine(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc, lit, boarded } = c;
  const { hu, hv } = lot;
  const grass = wc(pick(['#5f8a38', '#6a923c', '#568234'].map(rgb), lot.r(711)));
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, grass, 0, 0.008);
  const y0 = 0.008;
  const white = wc(rgb('#eef0ee'));
  detail(f, () => {
    // ripening crop rows in the back field, a gravel crane pad under the tower and hedge bushes
    for (let i = 0; i < 4; i++) f.flat(s, -hu + 0.07, -hv + 0.07 + i * 0.07, -0.13, -hv + 0.11 + i * 0.07, y0 + 0.0022, wc(rgb('#d9b85a')));
    f.flat(s, -0.11, -0.11, 0.21, 0.11, y0 + 0.0026, wc(rgb('#b5aa92')));
    for (const [i, pu] of [-hu + 0.08, -hu + 0.15].entries()) yardShrub(f, pu, hv - 0.09, y0, 0.032 - i * 0.004, wc(rgb('#47803a')));
  });
  const Ht = 0.78 + lot.r(712) * 0.06;
  f.cyl(s, 0, y0, 0, 0.07, 0.012, wc(P.concrete[2]), 10);
  f.cyl(s, 0, y0 + 0.012, 0, 0.03, Ht, white, 10, 0.014, shade(white, 0.95));
  // service door and a transformer pad beside the base
  f.box(s, 0.16, y0, -0.12, 0.07, 0.06, 0.06, wc(rgb('#5d6b62')), { top: shade(wc(rgb('#5d6b62')), 1.08) });
  detail(f, () => f.rbox(c.m, 0.02, 0.0, 0.28, 0.03, y0, 0.003, wc(GRAVEL)));
  const top = y0 + 0.012 + Ht;
  // nacelle along u (rotor faces +u); sleek cylindrical hub collar joining conical spinner (animated by KineticInfra3D)
  f.box(s, -0.008, top - 0.004, 0, 0.125, 0.036, 0.036, white, { top: shade(white, 1.02) });
  const hubY = top - 0.004 + 0.018;
  f.hcylU(s, 0.052, 0.072, 0, hubY, 0.016, shade(white, 0.96), 10, true);
  if (lit > 0) f.box(c.e, -0.05, top + 0.032, 0, 0.018, 0.015, 0.018, BEACON, { e: 3.85 });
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
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#779748')), 0, 0.008);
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
  const { g, s, m, e, wc, L, S } = c;
  const y0 = 0.008;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#74914c')), 0, 0.008);
  const conc = wc(rgb('#dcd7cc'));
  const steel = wc(P.steel);
  const steelDark = wc(P.steelDark);
  const yellow = wc(SAFETY_YELLOW);

  // Subtle internal asphalt service lane leading from front security gate to reactor yard
  g.rbox(s, -0.14, 0.14, 0.14, S - 0.04, y0, 0.003, wc(P.asphalt));
  g.rbox(s, -L + 0.18, 0.14, 0.14, 0.38, y0, 0.003, wc(P.asphalt));

  // 1. Prestressed-concrete reactor containment dome with dark polar crane collar, sconces & equipment airlock
  const ru = -L * 0.52, rv = -S * 0.46, R = Math.min(0.36, S * 0.25);
  g.cyl(s, ru, y0, rv, R * 1.04, 0.024, shade(conc, 0.8), 16);
  g.cyl(s, ru, y0 + 0.024, rv, R, 0.39, conc, 16, R, shade(conc, 0.95));
  // Polar crane ring collar at springline (crisp value contrast)
  g.cyl(s, ru, y0 + 0.414, rv, R * 1.03, 0.02, shade(conc, 0.78), 16, R * 1.01);
  g.dome(s, ru, y0 + 0.434, rv, R, wc(rgb('#bfc4c7')), 16, 5, 0.56);
  beacon(c, ru, y0 + 0.434 + R * 0.56 + 0.004, rv, 0.026);
  // Circular heavy equipment airlock hatch protruding toward the service lane (+v)
  g.hcylV(s, rv + R * 0.88, rv + R + 0.085, ru, y0 + 0.11, 0.072, shade(conc, 0.84), 10);
  g.hcylV(m, rv + R + 0.085, rv + R + 0.095, ru, y0 + 0.11, 0.052, steelDark, 10);
  if (c.lit > 0) {
    // Steady warm base uplights + polar crane collar sconces + airlock header strip so containment reads heroically at night
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      g.box(e, ru + Math.cos(a) * (R + 0.016), y0 + 0.028, rv + Math.sin(a) * (R + 0.016), 0.024, 0.018, 0.024, LAMP, { e: 2.68 });
      g.box(e, ru + Math.cos(a) * (R * 1.035), y0 + 0.418, rv + Math.sin(a) * (R * 1.035), 0.022, 0.018, 0.022, LAMP, { e: 2.66 });
    }
    g.face(e, ru, rv + R + 0.095, 0, 1, -0.034, 0.034, y0 + 0.145, y0 + 0.162, WIN, 2.58, 0.002);
  }

  // 2. Auxiliary & fuel-handling building with steel-blue parapet trim + overhead steam-pipe trestle bridge
  const ax0 = ru + R + 0.06, ax1 = ru + R + 0.32, av0 = rv - 0.22, av1 = rv + 0.22;
  g.rbox(s, ax0, av0, ax1, av1, y0, 0.21, wc(rgb('#c0bab0')), { top: shade(wc(rgb('#c0bab0')), 0.86) });
  g.rbox(s, ax0 - 0.004, av0 - 0.004, ax1 + 0.004, av1 + 0.004, y0 + 0.21, 0.014, wc(rgb('#4d6a7c')));
  // Exhaust HEPA filter penthouse + stack on auxiliary roof
  g.rbox(s, ax0 + 0.05, av0 + 0.06, ax1 - 0.05, av0 + 0.18, y0 + 0.224, 0.046, steel, { top: steelDark });
  g.cyl(m, ax0 + 0.13, y0 + 0.27, av0 + 0.12, 0.022, 0.13, wc(P.white), 8, 0.018);

  // 3. Ribbed turbine generator hall with clerestory roof monitor & main step-up transformer bays
  const t0 = ax1 + 0.07, t1 = L - 0.12, tv0 = rv - 0.28, tv1 = rv + 0.28;
  g.rbox(s, t0, tv0, t1, tv1, y0, 0.26, wc(rgb('#adb5ba')), { top: wc(P.slateDark) });
  g.prismU(s, t0, t1, tv0 + 0.04, tv1 - 0.04, y0 + 0.26, 0.056, wc(P.slate));
  g.rbox(s, t0 + 0.08, (tv0 + tv1) * 0.5 - 0.045, t1 - 0.08, (tv0 + tv1) * 0.5 + 0.045, y0 + 0.305, 0.032, steelDark, { top: wc(P.slate) });
  windowBand(c, (t0 + t1) / 2, tv1, 0, 1, -(t1 - t0) / 2 + 0.08, (t1 - t0) / 2 - 0.08, y0 + 0.11, y0 + 0.185);
  windowBand(c, (t0 + t1) / 2, (tv0 + tv1) * 0.5 + 0.045, 0, 1, -(t1 - t0) / 2 + 0.12, (t1 - t0) / 2 - 0.12, y0 + 0.312, y0 + 0.33);
  // Overhead insulated high-pressure steam-pipe trestle bridge connecting containment -> aux -> turbine hall
  for (const pv of [rv - 0.055, rv + 0.055]) {
    g.hcylU(m, ru + R * 0.94, ax0 + 0.005, pv, y0 + 0.15, 0.02, wc(rgb('#dce2e6')), 8);
    g.hcylU(m, ax1 - 0.005, t0 + 0.005, pv, y0 + 0.16, 0.02, wc(rgb('#dce2e6')), 8);
  }

  // 4. Twin upgraded hyperboloid cooling towers in front yard
  const Rt = Math.min(0.28, S * 0.19);
  const ct1U = -0.22, ct1V = S - Rt - 0.15;
  const ct2U = 0.44, ct2V = S - Rt - 0.16;
  coolingTower(c, ct1U, ct1V, Rt, y0, true);
  coolingTower(c, ct2U, ct2V, Rt, y0, true);

  // 5. High-voltage switchyard compound (+u right wing) with step-up transformers & H-frame lattice gantries
  const sw0 = ct2U + Rt + 0.12, sw1 = L - 0.1, sv0 = tv1 + 0.14, sv1 = S - 0.16;
  if (sw1 - sw0 > 0.24 && sv1 - sv0 > 0.4) {
    g.rbox(s, sw0, sv0, sw1, sv1, y0, 0.006, wc(GRAVEL));
    const swMid = (sw0 + sw1) * 0.5;
    for (let k = 0; k < 3; k++) {
      const zv = sv0 + 0.14 + k * ((sv1 - sv0 - 0.28) / 2);
      g.box(s, swMid - 0.04, y0 + 0.006, zv, 0.08, 0.082, 0.088, wc(rgb('#5d6b62')), { top: shade(wc(rgb('#5d6b62')), 1.1) });
    }
    // Two tall steel H-frame dead-end transmission gantries spanning the switchyard
    for (const gv of [sv0 + 0.08, sv1 - 0.08]) {
      for (const gu of [sw0 + 0.04, sw1 - 0.04]) {
        g.box(m, gu, y0 + 0.006, gv, 0.016, 0.24, 0.016, steel);
      }
      g.box(m, swMid, y0 + 0.225, gv, sw1 - sw0 - 0.06, 0.014, 0.016, steel);
    }
  }

  // 6. Control & administration building + security gatehouse
  const cb0 = -L + 0.12, cb1 = -L + 0.62, cv0 = S - 0.58, cv1 = S - 0.22;
  g.rbox(s, cb0, cv0, cb1, cv1, y0, 0.115, wc(P.limestone[1]), { top: wc(P.slateDark) });
  g.rbox(s, cb0 - 0.01, cv1 - 0.04, cb0 + 0.18, cv1 + 0.03, y0 + 0.072, 0.012, steelDark);
  windowBand(c, (cb0 + cb1) / 2, cv1, 0, 1, -(cb1 - cb0) / 2 + 0.05, (cb1 - cb0) / 2 - 0.05, y0 + 0.042, y0 + 0.086);
  // Dedicated security guard kiosk beside the front gate
  g.box(s, -0.22, y0, S - 0.11, 0.072, 0.064, 0.062, wc(P.limestone[2]), { top: steelDark });
  if (c.lit > 0) g.face(e, -0.22, S - 0.079, 0, 1, -0.024, 0.024, y0 + 0.028, y0 + 0.052, LAMP, 2.68, 0.002);

  fence(g, -L + 0.06, -S + 0.06, L - 0.06, S - 0.06, 0.032, steel, 0.34, y0);
  mast(c, L - 0.1, S - 0.1, y0, 0.18);
  mast(c, -L + 0.1, -S + 0.1, y0, 0.18);
  mast(c, L - 0.1, -S + 0.1, y0, 0.18);

  detail(g, () => {
    // 8 high-contrast post-tensioned vertical concrete tendon ribs + 2 horizontal hoop rings on containment dome
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.box(s, ru + Math.cos(a) * (R + 0.008), y0 + 0.024, rv + Math.sin(a) * (R + 0.008), 0.024, 0.386, 0.024, shade(conc, 0.78), { rotY: -a });
    }
    for (const hh of [0.15, 0.29]) g.cyl(m, ru, y0 + hh, rv, R + 0.006, 0.012, shade(conc, 0.8), 16);
    propLadder(g, ru, rv, -1, 0, y0 + 0.024, y0 + 0.41, steelDark, R + 0.012);
    // Turbine hall structural pilasters + roof exhaust cowls
    for (let i = 0; i < 4; i++) {
      const pu = t0 + 0.08 + i * ((t1 - t0 - 0.16) / 3);
      g.box(s, pu, y0, tv1 + 0.004, 0.02, 0.255, 0.01, shade(wc(rgb('#adb5ba')), 0.84));
    }
    for (let i = 0; i < 3; i++) propVent(g, t0 + (t1 - t0) * (0.22 + i * 0.28), (tv0 + tv1) / 2, y0 + 0.338, steel);
    // Overhead busbar conductors & porcelain bushings in the switchyard
    if (sw1 - sw0 > 0.24 && sv1 - sv0 > 0.4) {
      const swMid = (sw0 + sw1) * 0.5;
      for (const bu of [swMid - 0.07, swMid, swMid + 0.07]) {
        g.hcylV(m, sv0 + 0.08, sv1 - 0.08, bu, y0 + 0.215, 0.004, steelDark, 5);
      }
      for (let k = 0; k < 3; k++) {
        const zv = sv0 + 0.14 + k * ((sv1 - sv0 - 0.28) / 2);
        for (const dv of [-0.022, 0, 0.022]) {
          g.cyl(m, swMid - 0.04, y0 + 0.088, zv + dv, 0.006, 0.036, wc(rgb('#9c5a40')), 6);
        }
      }
    }
    // Cooling-water circulation mains with red isolating wheel valves
    const pipes: [number, number, number][] = [
      [ax0 + 0.13, av1, ct1V - Rt - 0.04],
      [ct2U, tv1, ct2V - Rt - 0.04],
    ];
    for (const [pu, a, b] of pipes) {
      if (b - a < 0.12) continue;
      g.hcylV(m, a + 0.006, b - 0.006, pu, y0 + 0.038, 0.026, wc(rgb('#4f7f95')), 8);
      propValve(g, pu, (a + b) / 2, y0 + 0.062);
    }
    // Striped front security barrier arm & bollards + staff vans
    const gv = S - 0.04;
    for (const side of [-1, 1]) g.box(s, side * 0.17, y0, gv, 0.022, 0.044, 0.022, yellow, { top: wc(TYRE) });
    if (c.boarded) return;
    g.box(s, 0, y0 + 0.032, gv, 0.31, 0.009, 0.008, wc(P.white));
    for (const du of [-0.09, 0, 0.09]) g.face(s, du, gv + 0.004, 0, 1, -0.022, 0.022, y0 + 0.032, y0 + 0.041, wc(P.red), 0, 0.0015);
    serviceVan(g, cb0 + 0.14, S - 0.13, y0, wc(P.white));
    serviceVan(g, cb0 + 0.28, S - 0.13, y0, wc(rgb('#3f5a78')));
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
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(pick(['#648a3a', '#6d9240', '#5c8236'].map(rgb), lot.r(721))), 0, 0.008);
  const y0 = 0.008;
  const stone = wc(pick(P.limestone, lot.r(722)));
  detail(f, () => {
    // cobbled apron round the well and flower bushes at two corners
    const cob = wc(rgb('#c2b49a'));
    f.flat(s, -0.18, -0.13, 0.18, 0.13, y0 + 0.0024, cob);
    f.flat(s, -0.13, -0.18, 0.13, -0.13, y0 + 0.0024, cob);
    yardShrub(f, -hu + 0.1, -hv + 0.1, y0, 0.042, wc(rgb('#47803a')));
    yardShrub(f, hu - 0.1, -hv + 0.11, y0, 0.034, wc(rgb('#d96f62')));
  });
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
    // paling fence round the well plot and two filled pails waiting by the ring
    const rail = wc(P.woodLight), e = 0.04;
    propFenceRun(f, -hu + e, -hv + e, hu - e, -hv + e, y0, rail);
    propFenceRun(f, -hu + e, -hv + e, -hu + e, hv - e, y0, rail);
    propFenceRun(f, hu - e, -hv + e, hu - e, hv - e, y0, rail);
    for (const [pu, pv] of [[0.15, -0.09], [0.185, -0.05]] as const) {
      f.cyl(s, pu, y0, pv, 0.017, 0.03, wc(P.wood), 6, 0.02, wc(WATER_DARK));
    }
  });
}

const PIPE_BLUE = rgb('#2f6fae');

function buildWaterPump(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, m, e, wc } = c;
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a89a7c')), 0, 0.008);
  const y0 = 0.008;
  const d = shoreDir(lot);
  const [du, dv] = DIRS[d];
  const k = Math.min(1.7, Math.min(hu, hv) * 2);
  const steelDark = wc(P.steelDark);
  const steel = wc(P.steel);
  const yellow = wc(SAFETY_YELLOW);
  // (a = towards the shore, b = across); every box is placed on these two axes
  const U = (a: number, b: number): number => du * a + dv * b;
  const V = (a: number, b: number): number => dv * a + du * b;
  const box = (a: number, b: number, y: number, la: number, h: number, lb: number, col: RGB, top?: RGB): void => {
    f.box(s, U(a, b), y, V(a, b), du !== 0 ? la : lb, h, du !== 0 ? lb : la, col, top ? { top } : {});
  };
  const mbox = (a: number, b: number, y: number, la: number, h: number, lb: number, col: RGB): void => {
    f.box(m, U(a, b), y, V(a, b), du !== 0 ? la : lb, h, du !== 0 ? lb : la, col);
  };

  // 1. Brick/limestone municipal Pump House with stone plinth, hipped water-blue roof & rooftop ventilation cupola
  const wall = wc(lot.era <= 2 ? tintCol(lot, pick(BRICK, lot.r(731)), 732, 0.85) : P.limestone[2]);
  const ha = -0.17 * k, halfA = 0.15 * k, halfB = 0.23 * k;
  const cu = U(ha, 0), cv = V(ha, 0);
  const hw = du !== 0 ? halfA : halfB, hd = du !== 0 ? halfB : halfA;
  f.box(s, cu, y0, cv, hw * 2 + 0.016, 0.024, hd * 2 + 0.016, shade(wc(P.concrete[2]), 0.9));
  f.box(s, cu, y0 + 0.024, cv, hw * 2, 0.155, hd * 2, wall, { top: wc(P.slateDark) });
  pitchedRoof(f, cu - hw, cv - hd, cu + hw, cv + hd, y0 + 0.179, 0.088, wc(rgb('#3b6d98')), { kind: 'hip', overhang: 0.014, gableWall: wall });
  // Rooftop ventilation lantern cupola on ridge
  f.box(s, cu, y0 + 0.242, cv, 0.068 * k, 0.036, 0.068 * k, shade(wall, 1.05), { top: steelDark });
  if (c.lit > 0) {
    f.box(e, cu, y0 + 0.252, cv, 0.072 * k, 0.016, 0.072 * k, WIN, { e: 2.42 });
  }
  // Steady warm clerestory windows on street-facing wall (replacing flickering 0.95!)
  if (c.lit > 0) {
    f.face(e, cu - du * hw, cv - dv * hd, -du, -dv, -0.09 * k, 0.09 * k, y0 + 0.095, y0 + 0.148, WIN, 2.38, 0.004);
  }
  f.face(s, cu - du * hw, cv - dv * hd, -du, -dv, -0.032, 0.032, y0 + 0.024, y0 + 0.088, wc(P.door), 0, 0.004);

  // 2. Granite-rimmed intake wet well with subtle deep-teal water sheen & overhead steel maintenance hoist gantry
  const wa = 0.23 * k, wr = 0.175 * k;
  f.cyl(s, U(wa, 0), y0, V(wa, 0), wr, 0.056, wc(P.concrete[1]), 14);
  ringBand(f, s, U(wa, 0), V(wa, 0), wr - 0.012, y0 + 0.056, 0.016, 0.024, 14, shade(wc(P.concrete[1]), 1.08));
  const poolCol = c.boarded ? wc(WATER_DARK) : rgb('#348ca3');
  f.cyl(c.lit > 0 ? e : s, U(wa, 0), y0 + 0.054, V(wa, 0), wr * 0.84, 0.004, poolCol, 14, wr * 0.84, poolCol, c.lit > 0 ? 3.08 : 0);
  // Overhead yellow/steel maintenance hoist gantry straddling the intake well
  for (const side of [-1, 1]) {
    mbox(wa, side * (wr + 0.016), y0, 0.014, 0.165, 0.014, steelDark);
  }
  mbox(wa, 0, y0 + 0.155, 0.018, 0.014, (wr + 0.025) * 2, yellow);

  // 3. Twin flanged blue suction risers plunging into intake basin, surge chambers & delivery main with red isolating valve
  const blue = wc(PIPE_BLUE);
  const reach = 0.2 * k;
  for (const side of [-1, 1]) {
    const b = side * 0.075 * k;
    box((ha + halfA + reach) / 2, b, y0 + 0.072, reach - ha - halfA, 0.042 * k, 0.042 * k, blue, shade(blue, 1.15));
    box(reach + 0.012, b, y0 + 0.042, 0.03 * k, 0.074 * k, 0.042 * k, blue);
    f.cyl(s, U(0.02 * k, b), y0, V(0.02 * k, b), 0.036 * k, 0.115, blue, 8, 0.036 * k, wc(P.red));
  }
  const mainB = 0.46 * k - halfB;
  box(ha, halfB + mainB / 2, y0, 0.07 * k, 0.065 * k, mainB, blue, shade(blue, 1.15));
  // Grounded cupola finial security lantern + twin downward gantry bulkhead lights flanking hoist trolley (visible in far LOD!)
  f.cyl(m, cu, y0 + 0.278, cv, 0.006, 0.012, steelDark, 5);
  glowBox(c, cu, y0 + 0.29, cv, 0.02, LAMP);
  if (c.lit > 0) {
    for (const side of [-1, 1]) {
      f.box(e, U(wa, side * wr * 0.55), y0 + 0.142, V(wa, side * wr * 0.55), 0.016, 0.012, 0.016, LAMP, { e: 2.68 });
    }
  }
  // Big red isolating wheel standing on the delivery main
  const vb = halfB + mainB * 0.3;
  f.cyl(m, U(ha, vb), y0 + 0.065 * k, V(ha, vb), 0.007 * k, 0.03 * k, steelDark, 5);
  f.cyl(m, U(ha, vb), y0 + 0.095 * k, V(ha, vb), 0.032 * k, 0.009 * k, wc(P.red), 8);

  detail(f, () => {
    // Intake trash-rack screen bars across wet well, bolted flanges, pressure gauge cabinet & perimeter fence
    for (let i = -2; i <= 2; i++) {
      mbox(wa + 0.03 * k, i * 0.028 * k, y0 + 0.06, 0.08 * k, 0.005, 0.005, steelDark);
    }
    fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.034, steelDark, 0.2, y0);
    box(ha, halfB + mainB * 0.6, y0, 0.09 * k, 0.082 * k, 0.018, steelDark);
    box(ha, -halfB - 0.06 * k, y0, 0.055, 0.066, 0.055, wc(rgb('#5d6b62')), yellow);
    // Hoist chain trolley hanging under gantry beam
    mbox(wa, 0, y0 + 0.135, 0.024, 0.02, 0.028, steel);
  });
}

function buildWaterTower(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, m, e, wc, boarded } = c;
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#83a35a')), 0, 0.008);
  const y0 = 0.008;
  // Concrete utility apron + gravel service access track to street
  f.rbox(s, -0.27, -0.27, 0.27, 0.27, y0, 0.004, wc(P.concrete[1]));
  f.rbox(s, -0.06, 0.27, 0.06, hv - 0.03, y0, 0.003, wc(GRAVEL));
  const yPad = y0 + 0.004;
  const steel = wc(P.steel);
  const steelDark = wc(P.steelDark);
  const classic = era <= 2;
  const legCol = wc(classic ? P.timber : rgb('#6e7c85'));
  const legH = 0.44;
  const top = yPad + legH;

  if (classic) {
    // Classic Heavy-Timber Trestle: 4 splayed corner posts + full X-braced timber frame + frost-boxed riser
    const b = 0.2, t = 0.135;
    const feet: [number, number][] = [[-b, -b], [b, -b], [b, b], [-b, b]];
    for (const [fu, fv] of feet) {
      const k = t / b;
      strut(f, s, [fu, yPad, fv], [fu * k, top, fv * k], 0.025, 0.021, 0.025, legCol, [1, 0, 0]);
      f.box(s, fu, yPad, fv, 0.052, 0.014, 0.052, wc(P.concrete[2]));
    }
    f.box(s, 0, yPad, 0, 0.056, legH, 0.056, shade(legCol, 0.9));
    // Timber catwalk + stave tank + conical shingled/copper roof + finial
    const tank = wc(P.woodLight);
    f.cyl(s, 0, top, 0, t + 0.044, 0.014, shade(legCol, 0.82), 12);
    f.cyl(s, 0, top + 0.014, 0, t, 0.155, tank, 12, t, shade(tank, 0.9));
    f.cyl(s, 0, top + 0.169, 0, t + 0.018, 0.08, wc(era <= 1 ? P.thatch : P.copper), 12, 0.001, wc(P.copper));
    f.cyl(m, 0, top + 0.249, 0, 0.006, 0.032, wc(P.gold), 6, 0.002);
    if (!boarded && c.lit > 0) {
      f.box(e, 0, top + 0.28, 0, 0.022, 0.018, 0.022, BEACON, { e: 3.85 });
      for (const a of [0, Math.PI]) {
        f.box(e, Math.cos(a) * (t + 0.026), top - 0.01, Math.sin(a) * (t + 0.026), 0.022, 0.016, 0.022, LAMP, { e: 2.68 });
      }
    }
    detail(f, () => {
      // Two tiers of X-bracing + horizontal girts + steel tension hoops on barrel staves
      const lvls = [0.02, 0.22, 0.40];
      for (let lv = 0; lv < 2; lv++) {
        const yA = yPad + lvls[lv], yB = yPad + lvls[lv + 1];
        const wA = b + (t - b) * (lvls[lv] / legH);
        const wB = b + (t - b) * (lvls[lv + 1] / legH);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          const a0: V3 = [feet[i][0] * (wA / b), yA, feet[i][1] * (wA / b)];
          const a1: V3 = [feet[j][0] * (wA / b), yA, feet[j][1] * (wA / b)];
          const b0: V3 = [feet[i][0] * (wB / b), yB, feet[i][1] * (wB / b)];
          const b1: V3 = [feet[j][0] * (wB / b), yB, feet[j][1] * (wB / b)];
          strut(f, m, b0, b1, 0.009, 0.009, 0.009, legCol, [0, 1, 0]);
          strut(f, m, a0, b1, 0.006, 0.006, 0.006, shade(legCol, 0.85));
          strut(f, m, a1, b0, 0.006, 0.006, 0.006, shade(legCol, 0.85));
        }
      }
      for (const hh of [0.035, 0.08, 0.125]) f.cyl(m, 0, top + 0.014 + hh, 0, t + 0.005, 0.009, steelDark, 12);
      propLadder(f, 0, b - 0.012, 0, 1, yPad, top + 0.014, steelDark, 0.004);
      propHoop(f, 0, 0, top + 0.044, t + 0.038, 0.005, steelDark);
    });
  } else {
    // Modern Municipal Steel Tower: 6 hexagonal splayed legs + flanged central riser + elliptical tank + civ stripe
    const rBot = 0.225, rTop = 0.145;
    const pts = (rad: number): [number, number][] =>
      Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        return [Math.cos(a) * rad, Math.sin(a) * rad];
      });
    const botPts = pts(rBot), topPts = pts(rTop);
    for (let i = 0; i < 6; i++) {
      strut(f, s, [botPts[i][0], yPad, botPts[i][1]], [topPts[i][0], top, topPts[i][1]], 0.02, 0.018, 0.02, legCol);
      f.cyl(s, botPts[i][0], yPad, botPts[i][1], 0.026, 0.014, wc(P.concrete[2]), 6);
    }
    // Insulated central municipal standpipe riser
    f.cyl(s, 0, yPad, 0, 0.036, legH + 0.055, wc(rgb('#ced8dd')), 10);
    // Steel catwalk ring + fuller sculpted ellipsoidal municipal tank + subtly uplighted civ-color belly band
    const tank = wc(rgb('#dce5ea'));
    f.cyl(s, 0, top, 0, rTop + 0.048, 0.012, steelDark, 14);
    f.cyl(s, 0, top + 0.012, 0, rTop * 0.72, 0.042, shade(tank, 0.93), 14, rTop + 0.032);
    f.cyl(s, 0, top + 0.054, 0, rTop + 0.032, 0.115, tank, 14, rTop + 0.032, shade(tank, 1.03));
    f.cyl(!boarded && c.lit > 0 ? e : s, 0, top + 0.095, 0, rTop + 0.036, 0.03, c.lot.civCol, 14, rTop + 0.036, undefined, !boarded && c.lit > 0 ? 3.14 : 0);
    f.dome(s, 0, top + 0.169, 0, rTop + 0.032, shade(tank, 0.95), 14, 4, 0.48);
    const crownY = top + 0.169 + (rTop + 0.032) * 0.48;
    f.cyl(m, 0, crownY - 0.002, 0, 0.012, 0.036, steel, 6, 0.004);
    if (!boarded && c.lit > 0) {
      f.box(e, 0, crownY + 0.034, 0, 0.022, 0.018, 0.022, BEACON, { e: 3.85 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        f.box(e, Math.cos(a) * (rTop + 0.026), top - 0.01, Math.sin(a) * (rTop + 0.026), 0.022, 0.016, 0.022, LAMP, { e: 2.68 });
      }
    }
    detail(f, () => {
      // Two rings of horizontal hex tie-struts + X-bracing diagonals on front/back faces
      for (const frac of [0.36, 0.70]) {
        const yL = yPad + legH * frac;
        const pL = pts(rBot + (rTop - rBot) * frac);
        for (let i = 0; i < 6; i++) {
          const j = (i + 1) % 6;
          strut(f, m, [pL[i][0], yL, pL[i][1]], [pL[j][0], yL, pL[j][1]], 0.007, 0.007, 0.007, legCol, [0, 1, 0]);
        }
      }
      // Bolted flange collars on central standpipe + roof access hatch + circular catwalk railing + safety ladder
      for (const hy of [0.14, 0.28]) f.cyl(m, 0, yPad + hy, 0, 0.044, 0.008, steelDark, 10);
      f.box(m, 0.055, crownY - 0.018, 0.03, 0.028, 0.016, 0.028, steelDark);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(m, Math.cos(a) * (rTop + 0.042), top + 0.012, Math.sin(a) * (rTop + 0.042), 0.006, 0.032, 0.006, steelDark);
      }
      propHoop(f, 0, 0, top + 0.044, rTop + 0.042, 0.005, steelDark);
      propLadder(f, 0, rBot - 0.01, 0, 1, yPad, top + 0.012, steelDark, 0.004);
    });
  }

  // Ground booster-pump valve kiosk tucked cleanly inside the utility compound + warm control window & sconce
  f.box(s, 0.34, y0, -0.22, 0.11, 0.072, 0.11, wc(classic ? P.bricks[1] : P.limestone[2]), { top: steelDark });
  if (c.lit > 0) f.face(e, 0.34, -0.165, 0, 1, -0.026, 0.026, y0 + 0.024, y0 + 0.056, WIN, 2.48, 0.003);
  glowBox(c, 0.34, y0 + 0.074, -0.165, 0.02, LAMP);

  detail(f, () => {
    // Blue booster discharge pipe from pump kiosk into central riser + red isolating wheel valve + compound fence
    f.hcylU(m, 0.032, 0.285, -0.22, yPad + 0.026, 0.014, wc(PIPE_BLUE), 6);
    f.hcylV(m, -0.22, -0.02, 0.042, yPad + 0.026, 0.014, wc(PIPE_BLUE), 6);
    propValve(f, 0.16, -0.22, yPad + 0.04);
    fence(f, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, 0.03, steelDark, 0.18, y0);
  });
}

function buildWaterTreatment(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, m, e, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#a39c8b')), 0, 0.008);
  const y0 = 0.008;
  const conc = wc(rgb('#d4cfc4'));
  const steelDark = wc(P.steelDark);
  const yellow = wc(SAFETY_YELLOW);
  const aqua = c.boarded ? wc(WATER_DARK) : rgb('#348ca3');
  const filterWater = c.boarded ? wc(WATER_DARK) : rgb('#42a6bf');

  // 1. Filter & Operations Headhouse with pitched copper roof, raised clerestory skylight monitor & entry canopy
  const bu0 = -L + 0.08, bu1 = L * 0.14, bv0 = -S + 0.08, bv1 = -S + 0.5;
  const hWall = wc(lot.era >= 4 ? P.modern[0] : P.limestone[1]);
  g.rbox(s, bu0, bv0, bu1, bv1, y0, 0.21, hWall, { top: wc(P.slateDark) });
  pitchedRoof(g, bu0, bv0, bu1, bv1, y0 + 0.21, 0.064, wc(P.copper), { kind: 'gable', ridgeU: true, overhang: 0.012 });
  // Raised clerestory daylight monitor riding the roof ridge
  const bMidV = (bv0 + bv1) * 0.5;
  g.rbox(s, bu0 + 0.12, bMidV - 0.045, bu1 - 0.12, bMidV + 0.045, y0 + 0.26, 0.036, steelDark, { top: wc(P.copper) });
  windowBand(c, (bu0 + bu1) / 2, bv1, 0, 1, -(bu1 - bu0) / 2 + 0.08, (bu1 - bu0) / 2 - 0.08, y0 + 0.095, y0 + 0.165);
  windowBand(c, (bu0 + bu1) / 2, bMidV + 0.045, 0, 1, -(bu1 - bu0) / 2 + 0.15, (bu1 - bu0) / 2 - 0.15, y0 + 0.268, y0 + 0.29);
  // Recessed entrance canopy on headhouse front
  g.rbox(s, bu0 + 0.07, bv1 + 0.002, bu0 + 0.24, bv1 + 0.042, y0 + 0.078, 0.012, steelDark);
  g.face(s, bu0 + 0.155, bv1, 0, 1, -0.042, 0.042, y0, y0 + 0.074, wc(P.door), 0, 0.004);

  // 2. Twin white chemical/lime dosing silos between headhouse and filter gallery
  const siloV = -S + 0.24;
  const s1u = bu1 + 0.11, s2u = bu1 + 0.24;
  if (s2u + 0.06 < L * 0.48) {
    for (const su of [s1u, s2u]) {
      g.cyl(m, su, y0, siloV, 0.046, 0.05, steelDark, 8);
      g.cyl(s, su, y0 + 0.05, siloV, 0.05, 0.19, wc(rgb('#eaedf0')), 10, 0.05, wc(P.white));
      g.cyl(s, su, y0 + 0.19, siloV, 0.053, 0.018, wc(PIPE_BLUE), 10);
      g.dome(s, su, y0 + 0.24, siloV, 0.05, wc(rgb('#dde2e6')), 10, 3, 0.45);
    }
  }

  // 3. Twin luminous turquoise circular clarifier basins with sawtooth weir ring & trussed scraper bridges
  const R = Math.min(0.295, (S - 0.55) / 1.1, L * 0.295);
  const cvv = S - R - 0.1;
  [-L * 0.46, L * 0.15].forEach((cu) => {
    g.cyl(s, cu, y0, cvv, R, 0.074, conc, 16, R, shade(conc, 0.85));
    // Subtle moonlit clarified settling water surface (3.08 gentle sheen — realistic, non-neon!)
    g.cyl(c.lit > 0 ? e : s, cu, y0 + 0.068, cvv, R - 0.018, 0.008, aqua, 16, R - 0.018, aqua, c.lit > 0 ? 3.08 : 0);
    // Outer concrete wall rim + inner sawtooth weir launder ring
    ringBand(g, s, cu, cvv, R - 0.008, y0 + 0.074, 0.018, 0.022, 16, shade(conc, 1.06));
    ringBand(g, s, cu, cvv, R - 0.048, y0 + 0.076, 0.009, 0.009, 16, shade(conc, 0.94));
    // Central flocculation baffle drum + steel scraper bridge + central drive motor housing + warm industrial globe
    g.cyl(s, cu, y0 + 0.076, cvv, 0.056, 0.014, shade(conc, 0.92), 10);
    g.box(s, cu, y0 + 0.088, cvv, 2 * R - 0.024, 0.012, 0.028, steelDark);
    g.cyl(m, cu, y0 + 0.1, cvv, 0.024, 0.032, wc(PIPE_BLUE), 8);
    g.box(m, cu, y0 + 0.132, cvv, 0.022, 0.014, 0.022, yellow);
    if (c.lit > 0) g.box(e, cu, y0 + 0.146, cvv, 0.022, 0.018, 0.022, LAMP, { e: 2.68 });
  });

  // 4. 4-Bay Rapid Sand Filter Gallery along the +u side with central dividing channel & lit inspection catwalk
  const fu0 = L * 0.49, fu1 = L - 0.08;
  const fMidU = (fu0 + fu1) * 0.5;
  const nBeds = 4;
  const fvLen = 2 * S - 0.22;
  for (let k = 0; k < nBeds; k++) {
    const a = -S + 0.11 + (k * fvLen) / nBeds + 0.012;
    const b = -S + 0.11 + ((k + 1) * fvLen) / nBeds - 0.012;
    g.rbox(s, fu0, a, fu1, b, y0, 0.056, conc, { top: shade(conc, 0.92) });
    g.rbox(c.lit > 0 ? e : s, fu0 + 0.018, a + 0.018, fu1 - 0.018, b - 0.018, y0 + 0.056, 0.005, filterWater, { e: c.lit > 0 ? 3.07 : 0 });
  }
  // Elevated inspection walkway running down the center of the filter gallery + 2 warm walkway bollard lights
  g.rbox(m, fMidU - 0.022, -S + 0.1, fMidU + 0.022, S - 0.11, y0 + 0.068, 0.008, steelDark);
  if (c.lit > 0) {
    for (const bv of [-S * 0.45, S * 0.45]) {
      g.box(e, fMidU, y0 + 0.078, bv, 0.02, 0.018, 0.02, LAMP, { e: 2.68 });
    }
  }

  mast(c, L - 0.06, S - 0.06, y0, 0.15);
  mast(c, -L + 0.06, -S + 0.06, y0, 0.15);
  beacon(c, bu1 - 0.03, y0 + 0.298, bMidV, 0.02);

  detail(g, () => {
    // Headhouse vertical facade mullions
    for (let i = 0; i < 4; i++) {
      const pu = bu0 + 0.12 + i * ((bu1 - bu0 - 0.24) / 3);
      g.box(s, pu, y0, bv1 + 0.004, 0.016, 0.205, 0.008, shade(hWall, 0.86));
    }
    // Safety-yellow double handrails on both clarifier scraper bridges + rim stair pad
    for (const cu of [-L * 0.46, L * 0.15]) {
      handrail(g, cu - R + 0.03, cu + R - 0.03, cvv - 0.013, y0 + 0.1, yellow);
      handrail(g, cu - R + 0.03, cu + R - 0.03, cvv + 0.013, y0 + 0.1, yellow);
    }
    // Blue dosing & filter feed manifold pipe with supports & isolating wheel valve
    const pv = -S + 0.42;
    g.hcylU(m, bu1, fu0, pv, y0 + 0.048, 0.022, wc(PIPE_BLUE), 8);
    for (const k of [0.28, 0.72]) g.box(m, bu1 + (fu0 - bu1) * k, y0, pv, 0.016, 0.032, 0.03, steelDark);
    propValve(g, (bu1 + fu0) / 2, pv, y0 + 0.068);
    // Longitudinal backwash header pipe along the filter gallery
    g.hcylV(m, -S + 0.14, S - 0.14, fu0 - 0.026, y0 + 0.036, 0.016, wc(PIPE_BLUE), 6);
    // Security fence with a striped gateway, valve chambers in the yard and the raw-water main to the clarifiers
    const e2 = 0.035;
    propFenceRun(g, -L + e2, -S + e2, L - e2, -S + e2, y0, steelDark);
    propFenceRun(g, -L + e2, -S + e2, -L + e2, S - e2, y0, steelDark);
    propFenceRun(g, L - e2, -S + e2, L - e2, S - e2, y0, steelDark);
    propFenceRun(g, -L + e2, S - 0.026, -0.14, S - 0.026, y0, steelDark);
    propFenceRun(g, 0.06, S - 0.026, L - e2, S - 0.026, y0, steelDark);
    for (const gu of [-0.14, 0.06]) {
      g.box(s, gu, y0, S - 0.03, 0.022, 0.03, 0.022, yellow);
      g.box(s, gu, y0 + 0.03, S - 0.03, 0.022, 0.012, 0.022, steelDark);
      g.box(s, gu, y0 + 0.042, S - 0.03, 0.022, 0.014, 0.022, yellow);
    }
    const mainV = cvv - R - 0.035;
    if (mainV > bv1 + 0.02) {
      g.hcylU(m, -L * 0.46, fu0 - 0.04, mainV, y0 + 0.026, 0.018, wc(PIPE_BLUE), 6);
      for (const cu of [-L * 0.46, L * 0.15]) {
        g.box(s, cu, y0, mainV, 0.05, 0.05, 0.05, shade(conc, 0.9), { top: steelDark });
        propValve(g, cu, mainV, y0 + 0.06);
      }
    }
    // Chlorine drums + neat perimeter hedge accents + utility van
    propBarrel(g, -L + 0.16, bv1 + 0.06, y0, wc(rgb('#3f7d57')));
    propBarrel(g, -L + 0.21, bv1 + 0.06, y0, wc(rgb('#3f7d57')));
    if (!c.boarded) {
      g.rbox(s, -L + 0.05, S - 0.08, -L + 0.28, S - 0.04, y0, 0.028, wc(P.hedge));
      serviceVan(g, bu0 + 0.44, bv1 + 0.1, y0, wc(P.white));
    }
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
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f8444')), 0, 0.008);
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
  const rust = wc(rgb('#9a6446'));
  f.box(s, pcu, y0, pcv, du !== 0 ? pl : 0.07, 0.07, du !== 0 ? 0.07 : pl, rust, { top: shade(rust, 1.14) });
  f.cyl(s, pcu - du * 0.04, y0 + 0.07, pcv - dv * 0.04, 0.026, 0.012, wc(P.steelDark), 8);
  f.box(s, du * 0.43, y0, dv * 0.43, du !== 0 ? 0.04 : 0.16, 0.1, du !== 0 ? 0.16 : 0.04, shade(conc, 0.9), { top: shade(conc, 1.0) });
  // stained discharge mouth
  f.face(s, du * 0.43 + du * 0.02, dv * 0.43 + dv * 0.02, du, dv, -0.025, 0.025, y0 + 0.02, y0 + 0.07, rgb('#3b3a2c'), 0, 0.002);
  detail(f, () => {
    // reed clumps either side of the pipe run
    const side = du !== 0 ? 1 : -1;
    for (const k of [-1, 1]) {
      const a = 0.27, b = k * 0.24 * side;
      yardShrub(f, du * a + dv * b, dv * a + du * b, y0, 0.036, wc(rgb('#5f7f3c')));
    }
  });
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
  const { g, s, m, e, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#7d9754')), 0, 0.008);
  const y0 = 0.008;
  const conc = wc(rgb('#d1ccc0'));
  const steelDark = wc(P.steelDark);
  const yellow = wc(SAFETY_YELLOW);
  const sludge = wc(rgb('#5d6852'));
  const aerated = c.boarded ? wc(rgb('#4d5a54')) : rgb('#3d7e7a');
  const R = Math.min(0.275, (S - 0.12) / 2);

  // 1. Three upgraded biological settling & aeration basins with sawtooth weirs, trussed scraper bridges & task globes
  const tanks: [number, number][] = [
    [-L + R + 0.1, S - R - 0.09],
    [-L + R * 3 + 0.2, S - R - 0.09],
    [-L + R + 0.1, S - R * 3 - 0.19],
  ];
  tanks.forEach(([tu, tv], i) => {
    const basinCol = i === 2 ? sludge : aerated;
    g.cyl(s, tu, y0, tv, R, 0.066, conc, 14, R, shade(conc, 0.88));
    // Recessed liquid surface (subtle 3.07 moonlit teal sheen on clarified/aerated tanks, matte on primary sludge tank)
    const sheen = i < 2 && c.lit > 0;
    g.cyl(sheen ? e : s, tu, y0 + 0.062, tv, R - 0.016, 0.006, basinCol, 14, R - 0.016, basinCol, sheen ? 3.07 : 0);
    ringBand(g, s, tu, tv, R - 0.007, y0 + 0.066, 0.015, 0.02, 14, shade(conc, 1.06));
    ringBand(g, s, tu, tv, R - 0.042, y0 + 0.068, 0.008, 0.008, 14, shade(conc, 0.94));
    // Central flocculation drum + scraper bridge + blue drive housing + warm task globe
    g.cyl(s, tu, y0 + 0.068, tv, 0.048, 0.012, shade(conc, 0.92), 8);
    g.box(s, tu, y0 + 0.08, tv, 2 * R - 0.024, 0.012, 0.024, steelDark);
    g.cyl(m, tu, y0 + 0.092, tv, 0.022, 0.028, wc(PIPE_BLUE), 8);
    if (c.lit > 0) g.box(e, tu, y0 + 0.12, tv, 0.02, 0.016, 0.02, LAMP, { e: 2.66 });
  });

  // 2. Twin insulated anaerobic biogas digester domes + elevated catwalk bridge + biogas flare stack
  const du = L - 0.22;
  const digesters: [number, number][] = [[-S + 0.24, 0.175], [S - 0.25, 0.155]];
  for (const [dvv, Rd] of digesters) {
    g.cyl(s, du, y0, dvv, Rd * 1.05, 0.02, shade(conc, 0.88), 12);
    g.cyl(s, du, y0 + 0.02, dvv, Rd, 0.165, wc(rgb('#dad6ca')), 12, Rd, wc(rgb('#dad6ca')));
    g.cyl(m, du, y0 + 0.11, dvv, Rd + 0.005, 0.014, wc(rgb('#4d6f82')), 12);
    g.dome(s, du, y0 + 0.185, dvv, Rd, wc(rgb('#b8bfc4')), 12, 4, 0.62);
    g.cyl(m, du, y0 + 0.185 + Rd * 0.62 - 0.004, dvv, 0.016, 0.032, steelDark, 6);
  }
  // Elevated steel catwalk linking the twin digester crowns + twin warm catwalk bulkhead sconces (`2.60`)
  g.rbox(m, du - 0.025, -S + 0.41, du + 0.025, S - 0.4, y0 + 0.18, 0.008, steelDark);
  if (c.lit > 0) {
    for (const sv of [-0.16, 0.16]) {
      g.box(m, du - 0.02, y0 + 0.188, sv, 0.014, 0.01, 0.014, steelDark);
      g.box(e, du - 0.02, y0 + 0.198, sv, 0.016, 0.014, 0.016, LAMP, { e: 2.6 });
    }
  }
  // Biogas waste-gas flare stack standing cleanly between the twin digesters with pure-hue sculpted orange flame (`3.65`)
  g.cyl(m, du + 0.06, y0, 0.0, 0.012, 0.34, steelDark, 6, 0.009);
  g.cyl(m, du + 0.06, y0 + 0.34, 0.0, 0.018, 0.022, wc(P.steel), 6);
  if (c.lit > 0) {
    g.cyl(e, du + 0.06, y0 + 0.362, 0.0, 0.019, 0.014, rgb('#ffd970'), 6, 0.015, undefined, 2.85);
    g.cyl(e, du + 0.06, y0 + 0.376, 0.0, 0.015, 0.038, rgb('#ff6e1a'), 8, 0.002, undefined, 3.65);
  }

  // 3. Operations, Lab & Grit-Screen Headhouse with pitched roof, clerestory monitor & intake channels
  const hu0 = -L + R * 2 + 0.24, hu1 = du - 0.24, hv0 = -S + 0.1, hv1 = -S + 0.44;
  if (hu1 - hu0 > 0.28) {
    const hWall = wc(P.limestone[1]);
    g.rbox(s, hu0, hv0, hu1, hv1, y0, 0.155, hWall, { top: wc(P.slateDark) });
    pitchedRoof(g, hu0, hv0, hu1, hv1, y0 + 0.155, 0.052, wc(rgb('#526a75')), { kind: 'gable', ridgeU: true, overhang: 0.01 });
    windowBand(c, (hu0 + hu1) / 2, hv1, 0, 1, -(hu1 - hu0) / 2 + 0.05, (hu1 - hu0) / 2 - 0.05, y0 + 0.075, y0 + 0.125);
    g.face(s, hu0 + 0.07, hv1, 0, 1, -0.036, 0.036, y0, y0 + 0.066, wc(P.door), 0, 0.004);
  }
  // Secondary dewatering & grit-screen channels in the middle-right bay
  const dw0 = hu0, dw1 = Math.min(hu1, L - 0.44), dv0 = -0.04;
  if (dw1 - dw0 > 0.2) {
    for (let k = 0; k < 2; k++) {
      const a = dv0 + k * 0.135;
      g.rbox(s, dw0, a, dw1, a + 0.115, y0, 0.026, conc, { top: sludge });
    }
  }

  mast(c, L - 0.06, 0.0, y0, 0.16);
  mast(c, -L + 0.06, -S + 0.06, y0, 0.16);
  mast(c, -L + 0.06, S - 0.06, y0, 0.16);

  detail(g, () => {
    // Safety-yellow double handrails on all 3 clarifier scraper bridges
    for (const [tu, tv] of tanks) {
      handrail(g, tu - R + 0.03, tu + R - 0.03, tv - 0.012, y0 + 0.092, yellow);
      handrail(g, tu - R + 0.03, tu + R - 0.03, tv + 0.012, y0 + 0.092, yellow);
    }
    // Yellow biogas collector main + safety-yellow digester catwalk handrail & centered shell access ladders
    const a = -S + 0.4, b = S - 0.39;
    g.hcylV(m, a, b, du - 0.04, y0 + 0.042, 0.016, yellow, 6);
    g.rbox(m, du - 0.024, -S + 0.42, du - 0.018, S - 0.41, y0 + 0.214, 0.006, yellow);
    for (const pv of [-S + 0.44, -0.22, 0.0, 0.22, S - 0.43]) {
      g.box(m, du - 0.021, y0 + 0.188, pv, 0.005, 0.026, 0.005, yellow);
    }
    propValve(g, du - 0.04, 0.08, y0 + 0.056);
    for (const [dvv, Rd] of digesters) {
      propLadder(g, du, dvv, -1, 0, y0 + 0.02, y0 + 0.18, steelDark, Rd + 0.006);
    }
    // Blue effluent transfer main solidly entering Digester 2 + perimeter fence + service van
    const tankEdge = -L + R * 3 + 0.2 + R;
    g.hcylU(m, tankEdge + 0.008, du - 0.06, S - R - 0.09, y0 + 0.034, 0.02, wc(PIPE_BLUE), 6);
    fence(g, -L + 0.04, -S + 0.04, L - 0.04, S - 0.04, 0.03, steelDark, 0.24, y0);
    if (!c.boarded) serviceVan(g, Math.min(L - 0.46, hu0 + 0.14), hv1 + 0.08, y0, wc(P.white));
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
  const soil = wc(rgb('#8a623f'));
  const rubbish = wc(rgb('#8f9296'));
  const cover = wc(rgb('#5f8c42'));
  const bales = wc(rgb('#b9a374'));
  const cols: RGB[] = [cover, steps >= 3 ? rubbish : soil, steps >= 4 ? cover : bales, steps >= 5 ? cover : soil];
  const capCol = steps >= 5 ? cover : wc(rgb('#a39478'));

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
      f.face(f.b.e, (bu0 + bu1) / 2, bv1, 0, 1, -0.042, 0.042, y0 + 0.032, y0 + 0.058, WIN, 2.36, 0.004);
      detail(f, () => f.cyl(f.b.m, -hu + 0.075, y0, hv - 0.075, 0.005, 0.082, P.steel, 5));
      f.box(f.b.e, -hu + 0.075, y0 + 0.082, hv - 0.075, 0.022, 0.018, 0.022, LAMP, { e: 2.75 });
    }
    const Hm = 0.045 + (steps / LANDFILL_STEPS) * 0.28;
    const crown = rectBerm(f, s, -hu + 0.09, -hv + 0.09, hu - 0.09, hv - 0.175, y0, Hm, cols, capCol);
    f.cyl(s, crown.cu, y0 + Hm, crown.cv, 0.009, 0.055, wc(P.steel), 6);
    if (lit > 0 && steps >= 1) {
      f.box(f.b.e, crown.cu, y0 + Hm + 0.055, crown.cv, 0.018, 0.022, 0.018, FLAME, { e: 2.85 });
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
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a58a62')), 0, 0.008);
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

  detail(f, () => {
    // wind-blown litter on the open tip and screening bushes along the back fence
    if (steps < 5) {
      const litter = [rgb('#e8e4da'), rgb('#4d82b8'), rgb('#c8564a'), rgb('#e0b840')];
      for (let i = 0; i < 5; i++) {
        const pu = crown.cu + (lot.r(970 + i) - 0.5) * crown.topRu * 1.7;
        const pv = crown.cv + (lot.r(980 + i) - 0.5) * crown.topRv * 1.7;
        f.flat(s, pu, pv, pu + 0.045, pv + 0.035, y0 + Hm + 0.0022 + i * 0.0002, wc(litter[i % 4]));
      }
      // The tip face still being filled (AD11): fresh refuse heaps in grey, tarp blue, brown and bag white, and a
      // dozer working them, so the flat crown reads as a rubbish tip and not as a bare stepped plinth.
      if (!boarded) {
        const heapCols = [rgb('#565a61'), rgb('#3f6fa8'), rgb('#6b4a33'), rgb('#d9d6cc'), rgb('#565a61')];
        const top = y0 + Hm;
        for (let i = 0; i < 5; i++) {
          const hu2 = 0.075 + lot.r(1010 + i) * 0.07;
          const hv2 = 0.06 + lot.r(1020 + i) * 0.06;
          const hh = 0.022 + lot.r(1030 + i) * 0.022;
          const pu = crown.cu + (lot.r(1040 + i) - 0.5) * (crown.topRu * 1.5 - hu2);
          const pv = crown.cv + (lot.r(1050 + i) - 0.5) * (crown.topRv * 1.5 - hv2);
          const hc = wc(heapCols[i]);
          f.box(s, pu, top, pv, hu2, hh, hv2, shade(hc, 0.9), { top: hc });
        }
        const du = crown.cu + crown.topRu * 0.2, dv = crown.cv - crown.topRv * 0.1;
        f.box(s, du, top, dv - 0.032, 0.1, 0.014, 0.022, wc(TYRE));
        f.box(s, du, top, dv + 0.032, 0.1, 0.014, 0.022, wc(TYRE));
        f.box(s, du, top + 0.012, dv, 0.08, 0.026, 0.05, wc(SAFETY_YELLOW));
        f.box(s, du - 0.01, top + 0.038, dv, 0.036, 0.022, 0.04, wc(SAFETY_YELLOW), { top: wc(P.slateDark) });
        f.box(s, du + 0.058, top + 0.006, dv, 0.012, 0.028, 0.1, wc(P.steelDark));
      }
    }
    // haul road climbing the front face to the crown
    if (!boarded) {
      const ts = [0, 0.28, 0.56, 0.82, 1], ks = [1, 0.86, 0.7, 0.54, 0.38];
      const mid = (mv0 + mv1) / 2, half = (mv1 - mv0) / 2;
      const road = wc(rgb('#d2b98c'));
      const at = (k: number, du: number): [number, number, number] => [mu1 - (mu1 - mu0) * (0.2 + k * 0.08) + du, y0 + Hm * ts[k] + 0.0035, mid + half * ks[k]];
      for (let k = 0; k < 4; k++) f.quad(s, at(k, 0), at(k, 0.11), at(k + 1, 0.11), at(k + 1, 0), road);
    }
    for (let i = 0; i < 4; i++) yardShrub(f, -hu + 0.16, -hv + 0.3 + i * ((2 * hv - 0.7) / 3), y0, 0.065, wc(rgb('#3f7436')));
  });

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
      f.box(f.b.e, vu, y0 + Hm + 0.07, vv, 0.022, 0.026, 0.022, FLAME, { e: 2.85 });
    }
  }

  // Front weighbridge, site hut, perimeter fence, lorry, and floodlight masts
  const fz = hv - 0.14;
  f.rbox(s, -0.34, fz - 0.13, 0.06, fz + 0.05, y0, 0.006, wc(P.asphalt));
  const htu1 = Math.min(hu - 0.16, 0.64);
  const htu0 = htu1 - 0.28;
  f.rbox(s, htu0, fz - 0.13, htu1, fz + 0.03, y0, 0.095, wc(P.white), { top: wc(P.slateDark) });
  if (lit > 0) {
    f.face(f.b.e, (htu0 + htu1) / 2, fz + 0.03, 0, 1, -0.095, 0.095, y0 + 0.045, y0 + 0.08, WIN, 2.36, 0.004);
  }
  fence(f, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, 0.03, wc(P.steel), 0.36, y0);
  if (!boarded) lorry(f, -0.14, fz - 0.04, y0 + 0.006, true, wc(rgb('#3f5a48')), wc(P.red));
  if (lit > 0) {
    detail(f, () => {
      f.cyl(f.b.m, -hu + 0.09, y0, hv - 0.09, 0.006, 0.15, P.steel, 5);
      f.cyl(f.b.m, hu - 0.09, y0, -hv + 0.09, 0.006, 0.15, P.steel, 5);
    });
    f.box(f.b.e, -hu + 0.09, y0 + 0.15, hv - 0.09, 0.03, 0.024, 0.03, LAMP, { e: 2.75 });
    f.box(f.b.e, hu - 0.09, y0 + 0.15, -hv + 0.09, 0.03, 0.024, 0.03, LAMP, { e: 2.75 });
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
    // Weighbridge barrier gate arm & parked yellow tipper dump truck + rear leachate retention basin
    const gateV = hv - 0.095;
    f.box(s, -0.22, y0, gateV, 0.018, 0.036, 0.018, wc(SAFETY_YELLOW));
    f.box(s, -0.04, y0 + 0.036, gateV, 0.34, 0.01, 0.01, wc(P.red));
    f.box(s, -0.04, y0 + 0.0365, gateV, 0.10, 0.011, 0.011, wc(rgb('#f8fafc')));
    if (lit > 0) {
      f.box(f.b.e, -0.22, y0 + 0.036, gateV, 0.016, 0.012, 0.016, LAMP, { e: 2.65 });
    }
    lorry(f, 0.18, fz - 0.04, y0 + 0.006, false, wc(SAFETY_YELLOW), wc(P.slateDark));
    if (hu >= 0.9 && hv >= 0.9) {
      const pu0 = -hu + 0.08, pu1 = -hu + 0.24, pv0 = -hv + 0.08, pv1 = -hv + 0.24;
      f.rbox(s, pu0, pv0, pu1, pv1, y0, 0.012, wc(P.concrete[1]));
      f.flat(s, pu0 + 0.018, pv0 + 0.018, pu1 - 0.018, pv1 - 0.018, y0 + 0.015, wc(rgb('#2c5268')));
    }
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
    f.box(f.b.e, lu, y0 + shedH + 0.016, lv, 0.024, 0.022, 0.024, LAMP, { e: 2.75 });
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
      f.box(f.b.e, cu, y0 + 0.11, cv, 0.024, 0.02, 0.024, LAMP, { e: 2.75 });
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

  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#b3b7a0')), 0, 0.008);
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
  const { g, s, m, e, wc, L, S } = c;
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const steel = wc(P.steel);
  const steelDark = wc(P.steelDark);
  const yellow = wc(SAFETY_YELLOW);
  const wall = wc(lot.era >= 4 ? rgb('#bcc4c9') : tintCol(lot, pick(BRICK, lot.r(751)), 752, 0.85));

  // 1. Waste-to-Energy Boiler Hall (tall back) with architectural accent band, condenser fan deck & furnace glow gallery
  const u0 = -L + 0.08, u1 = L * 0.28;
  g.rbox(s, u0, -S + 0.08, u1, -0.05, y0, 0.43, wall, { top: wc(P.slateDark) });
  // Crisp industrial steel-teal fascia belt framing the upper boiler house
  g.rbox(s, u0 - 0.005, -S + 0.075, u1 + 0.005, -0.045, y0 + 0.372, 0.026, wc(rgb('#476574')));
  // Warm orange-amber furnace viewing gallery ribbon cleanly above the tipping-hall gable ridge (`y0 + 0.32`)
  if (c.lit > 0) {
    g.face(e, (u0 + u1) / 2, -0.05, 0, 1, -(u1 - u0) * 0.36, (u1 - u0) * 0.36, y0 + 0.326, y0 + 0.362, rgb('#ffae4d'), 2.52, 0.004);
  }
  // Tipping hall (front) with green pitched roof & skylight clerestory
  g.rbox(s, u0, -0.03, u1 - 0.08, S - 0.1, y0, 0.22, shade(wall, 1.05), { top: wc(P.slate) });
  windowBand(c, (u0 + u1 - 0.08) / 2, S - 0.1, 0, 1, -(u1 - u0 - 0.08) / 2 + 0.07, (u1 - u0 - 0.08) / 2 - 0.07, y0 + 0.15, y0 + 0.198);
  pitchedRoof(g, u0, -0.028, u1 - 0.08, S - 0.1, y0 + 0.22, 0.1, wc(rgb('#537a5b')), { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: shade(wall, 1.05) });

  // Roof monitor & 3 shrouded steam-condenser cooling fan drums on boiler hall roof
  const roofV = (-S + 0.08 - 0.05) / 2, roofD = S - 0.13;
  g.rbox(s, u0 + 0.08, roofV - roofD * 0.35, u1 - 0.08, roofV - roofD * 0.05, y0 + 0.43, 0.072, shade(wall, 1.05), { top: steel });
  for (let i = 0; i < 3; i++) {
    const fu = u0 + (u1 - u0) * (0.22 + i * 0.28);
    g.cyl(s, fu, y0 + 0.43, roofV + roofD * 0.22, Math.min(0.085, roofD * 0.16), 0.038, wc(P.hvac), 10, Math.min(0.085, roofD * 0.16), steelDark);
    ringBand(g, m, fu, roofV + roofD * 0.22, Math.min(0.082, roofD * 0.155), y0 + 0.468, 0.012, 0.014, 10, steel);
  }

  // 2. Sheltered Refuse Bunker with concrete retaining walls, mixed waste heap & overhead yellow grab-crane gantry
  const bu0 = u1 - 0.02, bu1 = L - 0.08, bv0 = 0.04, bv1 = S * 0.62;
  if (bu1 - bu0 > 0.2 && bv1 - bv0 > 0.16) {
    const conc = wc(CONCRETE);
    g.rbox(s, bu0, bv0, bu1, bv0 + 0.03, y0, 0.115, conc);
    for (const su of [bu0, bu1 - 0.03]) g.rbox(s, su, bv0 + 0.03, su + 0.03, bv1, y0, 0.115, conc);
    const heap = [rgb('#7a6248'), rgb('#8d8a82'), rgb('#4f6f8a'), rgb('#b08a3e'), rgb('#6f7b4a'), rgb('#9a5a48')];
    const iw = bu1 - bu0 - 0.06, iv = bv1 - bv0 - 0.03;
    for (let i = 0; i < 6; i++) {
      const pu = bu0 + 0.03 + iw * (0.18 + 0.32 * (i % 3) + (i > 2 ? 0.04 : 0));
      const pv = bv0 + 0.03 + iv * (i < 3 ? 0.3 : 0.68);
      g.hip(s, pu, y0, pv, iw * 0.34, iv * 0.42, 0.07 + lot.r(753 + i) * 0.05, wc(heap[i]));
    }
    // Overhead yellow grab-crane rail gantry spanning above the waste pit
    for (const cu of [bu0 + 0.015, bu1 - 0.015]) {
      for (const cv of [bv0 + 0.04, bv1 - 0.04]) {
        g.box(m, cu, y0 + 0.115, cv, 0.016, 0.135, 0.016, steelDark);
      }
      g.box(m, cu, y0 + 0.242, (bv0 + bv1) * 0.5, 0.018, 0.014, bv1 - bv0 - 0.04, yellow);
    }
    const craneV = bv0 + (bv1 - bv0) * 0.46;
    g.box(m, (bu0 + bu1) * 0.5, y0 + 0.256, craneV, bu1 - bu0, 0.018, 0.024, yellow);
    g.box(m, (bu0 + bu1) * 0.5, y0 + 0.23, craneV, 0.038, 0.026, 0.036, steelDark);
    if (c.lit > 0) {
      for (const lu of [bu0 + 0.08, bu1 - 0.08]) {
        g.box(e, lu, y0 + 0.242, craneV, 0.018, 0.012, 0.018, LAMP, { e: 2.68 });
      }
    }
  }

  // 3. Flue-Gas Scrubber House, Baghouse Cyclones & Tall Banded Stack with Observation Gallery & Rim Beacons
  const fh0 = u1 + 0.04, fh1 = u1 + 0.36;
  g.rbox(s, fh0, -S + 0.12, fh1, -0.08, y0, 0.28, steel, { top: steelDark });
  for (const dv of [-S + 0.28, -S + 0.54]) {
    if (dv < -0.16) {
      g.cyl(m, fh0 + 0.1, y0 + 0.28, dv, 0.072, 0.12, wc(P.hvac), 10, 0.072, steel);
      g.cyl(m, fh0 + 0.1, y0 + 0.4, dv, 0.032, 0.04, steelDark, 8);
    }
  }
  const su = Math.min(L - 0.14, fh1 + 0.18);
  stack(c, su, -S + 0.3, y0, 0.96, 0.078, 0.052, [P.concrete[1], P.concrete[2], P.concrete[1], P.concrete[2], P.red]);
  // Stack sampling/observation ring balcony at 65% height + gallery lamp & twin ruby rim aviation beacons (`3.85`)
  g.cyl(m, su, y0 + 0.62, -S + 0.3, 0.088, 0.01, steelDark, 12);
  if (c.lit > 0) {
    g.box(e, su, y0 + 0.631, -S + 0.3 + 0.078, 0.016, 0.014, 0.016, LAMP, { e: 2.64 });
    for (const sgn of [-1, 1]) {
      g.box(e, su + sgn * 0.056, y0 + 0.955, -S + 0.3, 0.018, 0.018, 0.018, BEACON, { e: 3.85 });
    }
  }
  steamPlume(c, su, y0 + 0.97, -S + 0.3, 0.052, 3);

  // 4. Weighbridge Gatehouse Kiosk at front-right entrance + tipping bay doors + refuse lorry
  g.face(s, u0 + 0.12, S - 0.1, 0, 1, -0.07, 0.07, y0, y0 + 0.12, wc(P.door), 0, 0.004);
  g.box(s, L - 0.16, y0, S - 0.16, 0.095, 0.072, 0.085, wc(P.limestone[2]), { top: steelDark });
  if (c.lit > 0) g.face(e, L - 0.16, S - 0.117, 0, 1, -0.032, 0.032, y0 + 0.03, y0 + 0.058, WIN, 2.52, 0.003);
  if (!c.boarded) lorry(g, L - 0.34, S - 0.2, y0, true, wc(rgb('#3f5a48')), wc(P.red));

  mast(c, L - 0.08, S - 0.08, y0, 0.16);
  mast(c, -L + 0.08, S - 0.08, y0, 0.16);
  mast(c, -L + 0.08, -S + 0.08, y0, 0.16);

  detail(g, () => {
    // Boiler hall facade vertical pilasters + safety handrails on condenser roof deck
    for (let i = 0; i < 4; i++) {
      const pu = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 3);
      g.box(s, pu, y0, -S + 0.076, 0.018, 0.42, 0.01, shade(wall, 0.84));
    }
    handrail(g, u0 + 0.05, u1 - 0.05, -0.06, y0 + 0.43, yellow);
    // Stack ladder, insulated flue duct breeching cleanly from scrubber house into stack, hazard-striped tipping bay & bollards
    propLadder(g, su, -S + 0.3, 0, 1, y0, y0 + 0.62, steelDark, 0.078);
    if (su - 0.06 > fh1) g.hcylU(m, fh1 - 0.01, su - 0.04, -S + 0.3, y0 + 0.18, 0.036, steelDark, 8);
    for (const du of [-0.083, 0.083]) propStripes(g, u0 + 0.12 + du, S - 0.1, 0, 1, -0.011, 0.011, y0, y0 + 0.09, 0.005);
    g.face(s, u0 + 0.34, S - 0.1, 0, 1, -0.06, 0.06, y0, y0 + 0.1, steelDark, 0, 0.004);
    if (u0 + 0.46 < u1 - 0.08) propBollards(g, [[u0 + 0.22, S - 0.06], [u0 + 0.42, S - 0.06]], y0, steelDark);
  });
}

export const UTILITY_PLANT_BUILDERS: Record<UtilityPlantStructureType, (lot: Lot) => void> = {
  gas_plant: keepColours(buildGasPlant),
  wind_turbine: keepColours(buildWindTurbine),
  solar_farm: keepColours(buildSolarFarm),
  nuclear_plant: keepColours(buildNuclearPlant),
  water_well: buildWaterWell,
  water_pump: keepColours(buildWaterPump),
  water_tower: keepColours(buildWaterTower),
  water_treatment: keepColours(buildWaterTreatment),
  sewage_outfall: keepColours(buildSewageOutfall),
  sewage_plant: keepColours(buildSewagePlant),
  // authored earth palette: the city grade would turn the grey tip surface into a terracotta "roof" (AD11)
  landfill: keepColours(buildLandfill),
  incinerator: keepColours(buildIncinerator),
  compost_yard: keepColours(buildCompostYard),
  plasma_gasifier: keepColours(buildPlasmaGasifier),
};
