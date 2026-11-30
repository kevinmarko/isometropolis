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
import { lorry, plume } from './industrial.ts';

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
  | 'incinerator';

/** Number of landfill mound heights (0..LANDFILL_STEPS); the chunk signature uses the same buckets. */
export const LANDFILL_STEPS = 5;
/** Landfill fill (0-100, may be missing) -> mound step 0..LANDFILL_STEPS. */
export function landfillFillBucket(fill: number | undefined): number {
  const f = Number.isFinite(fill) ? Math.max(0, Math.min(100, fill as number)) : 0;
  return Math.round((f / 100) * LANDFILL_STEPS);
}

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
}

function buildWaterPump(lot: Lot): void {
  const c = ctx(lot);
  const f = lot.f;
  const { s, wc } = c;
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(CONCRETE), 0, 0.008);
  const y0 = 0.008;
  const d = shoreDir(lot);
  const [du, dv] = DIRS[d];
  // pump house sits on the land side, the intake pipe runs to the shore side
  const cu = -du * 0.12, cv = -dv * 0.12;
  const wall = wc(lot.era <= 2 ? tintCol(lot, pick(BRICK, lot.r(731)), 732, 0.85) : P.limestone[2]);
  const hw = du !== 0 ? 0.13 : 0.19, hd = du !== 0 ? 0.19 : 0.13;
  f.box(s, cu, y0, cv, hw * 2, 0.17, hd * 2, wall, { top: wc(P.slateDark) });
  pitchedRoof(f, cu - hw, cv - hd, cu + hw, cv + hd, y0 + 0.17, 0.06, wc(P.slate), { kind: 'hip', overhang: 0.012, gableWall: wall });
  // intake pipe + valve and a discharge stub
  const pl = 0.3;
  const pcu = du * (0.1 + pl / 2) + (dv !== 0 ? 0.07 : 0), pcv = dv * (0.1 + pl / 2) + (du !== 0 ? 0.07 : 0);
  f.box(s, pcu, y0, pcv, du !== 0 ? pl : 0.045, 0.05, du !== 0 ? 0.045 : pl, wc(P.steel), { top: shade(wc(P.steel), 1.1) });
  f.cyl(s, pcu - du * 0.04, y0 + 0.05, pcv - dv * 0.04, 0.02, 0.025, wc(P.red), 6);
  glowBox(c, cu + dv * hw * 0.5, y0 + 0.2, cv + du * hd * 0.5, 0.024);
  if (c.lit > 0) {
    // a lit door panel on the house's street-facing wall
    f.face(c.e, cu - du * hw, cv - dv * hd, -du, -dv, -0.03, 0.03, y0 + 0.02, y0 + 0.09, WIN, 0.95, 0.004);
  }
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
}

/* ------------------------------------------------------------------------------------------ */
/* Trash                                                                                       */
/* ------------------------------------------------------------------------------------------ */
function buildLandfill(lot: Lot): void {
  const c = ctx(lot);
  const { g, s, wc, L, S, lit, boarded } = c;
  const steps = landfillFillBucket(lot.t?.landfillFill);
  pad(g, -L + 0.02, -S + 0.02, L - 0.02, S - 0.02, wc(rgb('#9a8f6e')), 0, 0.008);
  const y0 = 0.008;
  const R = Math.min(L, S) - 0.35;
  const cu = 0, cv = -0.18;
  const Hm = 0.05 + (steps / LANDFILL_STEPS) * 0.5;
  const soil = wc(rgb('#7a6a4c')), rubbish = wc(rgb('#8d8a7e')), cover = wc(rgb('#6d8a4a')), bales = wc(rgb('#a39b8a'));
  // terraced mound: soil toe, refuse bands, grass cap once nearly full
  const ys = [0, 0.3, 0.6, 0.85, 1].map((t) => y0 + t * Hm);
  const rs = [1, 0.86, 0.66, 0.46, 0.3].map((k) => k * R);
  const cols = [soil, steps >= 3 ? rubbish : bales, steps >= 4 ? cover : rubbish, steps >= 5 ? cover : bales];
  lathe(g, s, cu, cv, ys, rs, cols, 14);
  disc(g, s, cu, cv, ys[4], rs[4], steps >= 5 ? cover : wc(rgb('#7f7b6e')), 14);
  // working face: dozer-flattened ramp of fresh refuse on the front of the mound
  if (steps < 5 && !boarded) {
    g.box(s, cu + 0.1, y0 + Hm * 0.5, cv + R * 0.62, R * 0.7, 0.012, 0.16, wc(rgb('#a8a08f')));
  }
  // gas vents with flares (night light)
  const vents: [number, number][] = [[cu - R * 0.3, cv - R * 0.1], [cu + R * 0.25, cv - R * 0.3]];
  for (const [vu, vv] of vents) {
    g.cyl(s, vu, y0 + Hm, vv, 0.01, 0.07, wc(P.steel), 5);
    if (lit > 0 && steps >= 1) g.box(c.e, vu, y0 + Hm + 0.07, vv, 0.02, 0.026, 0.02, FLAME, { e: 1 });
  }
  // gate, weighbridge, site hut and a truck at the front
  const fz = S - 0.12;
  g.rbox(s, -0.35, fz - 0.14, 0.05, fz + 0.04, y0, 0.006, wc(P.asphalt));
  g.rbox(s, L - 0.5, fz - 0.14, L - 0.22, fz + 0.02, y0, 0.1, wc(P.white), { top: wc(P.slateDark) });
  windowBand(c, L - 0.36, fz + 0.02, 0, 1, -0.1, 0.1, y0 + 0.05, y0 + 0.085);
  fence(g, -L + 0.05, -S + 0.05, L - 0.05, S - 0.05, 0.03, wc(P.steel), 0.35, y0);
  if (!boarded) lorry(g, -0.15, fz - 0.05, y0, true, wc(rgb('#3f5a48')), wc(P.red));
  mast(c, -L + 0.08, S - 0.08, y0, 0.16);
  mast(c, L - 0.08, -S + 0.08, y0, 0.16);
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
};
